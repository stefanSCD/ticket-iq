import bundle from "../../../contracts/frontend-agent/examples.json";
import type { AgentClient, SessionCommandSpec } from "../api/client";
import { ApiError } from "../api/errors";
import type { CommandReceipt, Event as SessionEvent, EventPage, Message, MessagePage, SessionResponse, SessionView } from "../api/generated/contract";

const all = bundle.examples as { scenario?: string; schema: string; payload: unknown }[];
const refinement = all.filter((e) => e.scenario === "refinement" && e.schema === "SessionResponse").map((e) => e.payload as SessionResponse);

export const analyzing = refinement[0]!;
export const awaiting = refinement[1]!;

export const snapshot = (base: SessionResponse, patch: Partial<SessionView>): SessionResponse => ({
  ok: true,
  session: { ...base.session, ...patch },
});

export const networkError = () => new ApiError(0, { code: "NETWORK_ERROR", message: "Could not reach the server.", retryable: true });
export const apiError = (status: number, code: ApiError["code"], retryable = false) =>
  new ApiError(status, { code, message: code, retryable } as never);

export const event = (sequence: number, version: number, type: SessionEvent["type"] = "session.changed"): SessionEvent => ({
  sequence,
  session_id: "session-001",
  session_version: version,
  occurred_at: "2026-11-09T10:00:00Z",
  type,
  resource_id: "session-001",
});

export const message = (sequence: number, text = `m${sequence}`): Message => ({
  message_id: `message-${sequence}`,
  sequence,
  role: "assistant",
  kind: "status",
  text,
  question_id: null,
  created_at: "2026-11-09T10:00:00Z",
});

/**
 * A small durable backend behind the AgentClient interface: an append-only event log and
 * transcript, one current snapshot, and idempotent command receipts. Tests script its failures.
 */
export class FakeBackend {
  session: SessionView = { ...analyzing.session, last_event_sequence: 0, last_message_sequence: 0 };
  events: SessionEvent[] = [];
  messages: Message[] = [];
  receipts = new Map<string, { fingerprint: string; version: number }>();
  accepted: SessionCommandSpec[] = [];
  /** Responses to fail, consumed in order, per method. */
  failNext: Record<string, unknown[]> = {};
  calls: Record<string, number> = {};
  /** Process the command but lose its response. */
  dropCommandResponse = 0;

  private hit(name: string) {
    this.calls[name] = (this.calls[name] ?? 0) + 1;
    const err = this.failNext[name]?.shift();
    if (err) throw err;
  }

  /** Commit a state change: bumps version, appends an event, updates cursors. */
  commit(patch: Partial<SessionView> = {}, type: SessionEvent["type"] = "session.changed") {
    const version = this.session.version + 1;
    const sequence = (this.events.at(-1)?.sequence ?? 0) + 1;
    this.events.push(event(sequence, version, type));
    this.session = { ...this.session, ...patch, version, last_event_sequence: sequence, last_message_sequence: this.messages.at(-1)?.sequence ?? 0 };
  }
  addMessage(text?: string) {
    this.messages.push(message((this.messages.at(-1)?.sequence ?? 0) + 1, text));
    this.commit({}, "message.created");
  }

  client: AgentClient = {
    bootstrap: async () => {
      throw new Error("unused");
    },
    createSession: async () => {
      throw new Error("unused");
    },
    getSession: async () => {
      this.hit("getSession");
      return { ok: true, session: this.session };
    },
    getEvents: async (_id, after = 0, limit = 100): Promise<EventPage> => {
      this.hit("getEvents");
      const top = this.events.at(-1)?.sequence ?? 0;
      if (after > top) throw apiError(400, "INVALID_REQUEST");
      const rows = this.events.filter((e) => e.sequence > after);
      const events = rows.slice(0, limit);
      return { ok: true, session_id: "session-001", events, next_after: events.at(-1)?.sequence ?? after, has_more: rows.length > events.length };
    },
    getMessages: async (_id, after = 0, limit = 50): Promise<MessagePage> => {
      this.hit("getMessages");
      const rows = this.messages.filter((m) => m.sequence > after);
      const messages = rows.slice(0, limit);
      return { ok: true, session_id: "session-001", messages, next_after: messages.at(-1)?.sequence ?? after, has_more: rows.length > messages.length };
    },
    getProposal: async () => {
      throw new Error("unused");
    },
    getCitation: async () => {
      throw new Error("unused");
    },
    sendCommand: async (cmd): Promise<CommandReceipt> => {
      this.hit("sendCommand");
      const { commandId, ...rest } = cmd;
      const fingerprint = JSON.stringify(rest, Object.keys(rest).sort());
      const receipt = (version: number, replayed: boolean): CommandReceipt => ({
        ok: true, command_id: commandId, session_id: cmd.sessionId, accepted_version: version, action: cmd.action, replayed,
      });
      const known = this.receipts.get(commandId);
      if (known) {
        if (known.fingerprint !== fingerprint) throw apiError(409, "COMMAND_CONFLICT");
        if (this.dropCommandResponse-- > 0) throw networkError();
        return receipt(known.version, true); // checked before the version, as the contract requires
      }
      if (cmd.expectedVersion !== this.session.version) throw apiError(409, "SESSION_VERSION_CONFLICT");
      this.receipts.set(commandId, { fingerprint, version: this.session.version });
      this.accepted.push(cmd);
      this.commit({ state: "analyzing" });
      if (this.dropCommandResponse-- > 0) throw networkError();
      return receipt(this.session.version - 1, false);
    },
  };
}
