import bundle from "../../../../contracts/frontend-agent/examples.json";
import type { AgentClient, SessionCommandSpec } from "../client";
import { ApiError } from "../errors";
import type {
  BootstrapResponse,
  CommandReceipt,
  ErrorInfo,
  ErrorResponse,
  Message,
  ProposalResponse,
  SessionResponse,
} from "../generated/contract";
import { parseAs } from "../validate";
import { extraFixtures, type MockFixture as Fixture } from "./extraScenarios";

// The contract's examples plus mock-only conversations for the assessment and clarification views.
const fixtures: Fixture[] = [...(bundle as { examples: Fixture[] }).examples, ...extraFixtures];

/** Scenario that is not a contract fixture group: bootstrap succeeds with no projects. */
export const EMPTY_SCENARIO = "no_projects";
/** Contract scenario whose fixtures are error responses. */
export const ERRORS_SCENARIO = "errors";
/** Synthetic: the browser's session has expired, so every request is rejected with 401. */
export const EXPIRED_SCENARIO = "expired_auth";

/** Tickets whose key starts with this are reported as unknown/inaccessible (404), like the real backend. */
const UNKNOWN_TICKET = /^MISSING-/i;

export interface ScenarioInfo {
  name: string;
  /** Session snapshots available to step through (0 for synthetic scenarios). */
  snapshots: number;
}

const snapshotsOf = (scenario: string) =>
  fixtures.filter((f) => f.scenario === scenario && f.schema === "SessionResponse");

/** Scenarios that can drive the application shell: those with session snapshots, plus error/empty. */
export function listScenarios(): ScenarioInfo[] {
  const names = [...new Set(fixtures.map((f) => f.scenario).filter((s): s is string => !!s))];
  const usable = names
    .map((name) => ({ name, snapshots: snapshotsOf(name).length }))
    .filter((s) => s.snapshots > 0 || s.name === ERRORS_SCENARIO);
  return [...usable, { name: EMPTY_SCENARIO, snapshots: 0 }, { name: EXPIRED_SCENARIO, snapshots: 0 }];
}

export interface MockClient extends AgentClient {
  readonly scenario: string;
  readonly scenarios: ScenarioInfo[];
  /** ID of the session this scenario serves. */
  readonly sessionId: string;
  /** Advance to the next session snapshot (also done by every simulated POST). */
  step(): void;
  position(): { index: number; total: number };
  /** Test hook: the next command is processed by the "server" but its response is lost (network error). */
  dropNextCommandResponse(): void;
}

// The mock stands in for a durable backend, so its state survives a page refresh.
const store = {
  get(key: string): string | null {
    try { return window.sessionStorage.getItem(key); } catch { return null; }
  },
  set(key: string, value: string) {
    try { window.sessionStorage.setItem(key, value); } catch { /* ignore */ }
  },
};
const COMMANDS_KEY = "ticketiq.mock.commands";
const readCommands = (): Record<string, string> => {
  try { return JSON.parse(store.get(COMMANDS_KEY) ?? "{}") as Record<string, string>; } catch { return {}; }
};

interface Receipt {
  fingerprint: string;
  version: number;
}
const RECEIPTS_KEY = "ticketiq.mock.receipts";
const readReceipts = (): Record<string, Receipt> => {
  try { return JSON.parse(store.get(RECEIPTS_KEY) ?? "{}") as Record<string, Receipt>; } catch { return {}; }
};
const ACTION_FLAG = {
  send_message: "can_send_message",
  request_revision: "can_request_revision",
  approve: "can_approve",
  revoke: "can_revoke",
  reanalyze: "can_reanalyze",
} as const;

const errorFixture = (match: (f: Fixture) => boolean) => fixtures.find((f) => f.schema === "ErrorResponse" && match(f));
const codeOf = (f: Fixture) => (f.payload as ErrorResponse).error.code;

const pathOf = (route: string) => route.replace(/^\/api\/v1/, "").split("?")[0];

export function createMockClient(scenario: string, delayMs = 250): MockClient {
  const snapshots = snapshotsOf(scenario);
  const errors = fixtures.filter((f) => f.method === "GET" && f.schema === "ErrorResponse");
  const indexKey = `ticketiq.mock.index.${scenario}`;
  let index = Math.min(Number(store.get(indexKey) ?? 0) || 0, Math.max(snapshots.length - 1, 0));
  let errorCursor = 0;
  const sessionId = (fixtures.find((f) => f.schema === "SessionResponse")?.payload as SessionResponse | undefined)
    ?.session.session_id;

  // Durable event log: one invalidation event per snapshot change, strictly increasing like the real log.
  const highWater: number[] = [];
  snapshots.forEach((f, i) => {
    const own = (f.payload as SessionResponse).session.last_event_sequence;
    highWater.push(Math.max(own, (highWater[i - 1] ?? -1) + (i === 0 ? 0 : 1)));
  });
  const messageFixtures = fixtures.filter((f) => f.schema === "MessagePage" && (f.scenario === scenario || f.scenario === undefined));
  let dropNext = false;

  // The backend position is shared state: another tab (or a test) may have moved it since our last call.
  const wait = async () => {
    await new Promise<void>((r) => setTimeout(r, delayMs));
    index = Math.min(Number(store.get(indexKey) ?? index) || 0, Math.max(snapshots.length - 1, 0));
  };

  const find = (schema: string, path: string): Fixture => {
    const matches = fixtures.filter((f) => f.schema === schema && f.route && pathOf(f.route) === path);
    const hit = matches.find((f) => f.scenario === scenario) ?? matches[0];
    if (!hit) {
      throw new ApiError(404, {
        code: "NOT_FOUND_OR_INACCESSIBLE",
        message: `The mock scenario "${scenario}" has no fixture for ${path}.`,
        retryable: false,
      });
    }
    return hit;
  };

  const fail = (fixture: Fixture): never => {
    const err = parseAs<ErrorResponse>("ErrorResponse", fixture.payload);
    throw new ApiError(fixture.http_status ?? 500, err.error);
  };

  const reject = (status: number, code: "INVALID_REQUEST" | "NOT_FOUND_OR_INACCESSIBLE", message: string): never => {
    const err = parseAs<ErrorResponse>("ErrorResponse", { ok: false, error: { code, message, retryable: false } });
    throw new ApiError(status, err.error);
  };

  const step = () => {
    index = Math.min(index + 1, Math.max(snapshots.length - 1, 0));
    store.set(indexKey, String(index));
  };

  return {
    scenario,
    scenarios: listScenarios(),
    sessionId: sessionId ?? "session-001",
    step,
    position: () => ({ index, total: snapshots.length }),
    dropNextCommandResponse: () => { dropNext = true; },

    async bootstrap() {
      await wait();
      if (scenario === EXPIRED_SCENARIO) {
        const expired = errorFixture((f) => f.http_status === 401);
        if (expired) fail(expired);
      }
      const base = fixtures.find((f) => f.schema === "BootstrapResponse");
      const payload = parseAs<BootstrapResponse>("BootstrapResponse", base?.payload);
      return scenario === EMPTY_SCENARIO ? parseAs("BootstrapResponse", { ...payload, projects: [] }) : payload;
    },

    async createSession(projectRef, ticketSelector, commandId) {
      await wait();
      if (!ticketSelector.trim() || ticketSelector.length > 256) reject(400, "INVALID_REQUEST", "The ticket selector is not valid.");
      if (UNKNOWN_TICKET.test(ticketSelector)) reject(404, "NOT_FOUND_OR_INACCESSIBLE", "Ticket not found or not accessible.");

      // Durable receipts keyed by command_id: the same command replays, a changed body conflicts.
      const commands = readCommands();
      const body = `${projectRef}|${ticketSelector}`;
      const known = commands[commandId];
      if (known !== undefined && known !== body) {
        const conflict = errorFixture((f) => codeOf(f) === "COMMAND_CONFLICT");
        if (conflict) fail(conflict);
      }
      const replayed = known !== undefined;
      if (!replayed) {
        commands[commandId] = body;
        store.set(COMMANDS_KEY, JSON.stringify(commands));
        index = 0; // a new analysis starts from the first snapshot
        store.set(indexKey, "0");
      }
      const receipt = fixtures.find(
        (f) => f.schema === "CommandReceipt" && (f.payload as CommandReceipt).action === "create_session",
      );
      return parseAs<CommandReceipt>("CommandReceipt", { ...(receipt?.payload as object), replayed });
    },

    async getSession(requestedId) {
      await wait();
      if (scenario === EXPIRED_SCENARIO) {
        const expired = errorFixture((f) => f.http_status === 401);
        if (expired) fail(expired);
      }
      // Unknown and inaccessible sessions are indistinguishable, as the contract requires.
      if (scenario !== ERRORS_SCENARIO && requestedId !== sessionId) {
        reject(404, "NOT_FOUND_OR_INACCESSIBLE", "Session not found or not accessible.");
      }
      if (scenario === ERRORS_SCENARIO) {
        const fixture = errors[errorCursor++ % errors.length];
        return fixture ? fail(fixture) : Promise.reject(new Error("no error fixtures"));
      }
      const fixture = snapshots[index];
      if (!fixture) {
        throw new ApiError(404, {
          code: "NOT_FOUND_OR_INACCESSIBLE",
          message: `The mock scenario "${scenario}" has no session snapshot.`,
          retryable: false,
        });
      }
      const parsed = parseAs<SessionResponse>("SessionResponse", fixture.payload);
      return { ...parsed, session: { ...parsed.session, last_event_sequence: highWater[index] ?? parsed.session.last_event_sequence } };
    },

    async sendCommand(cmd: SessionCommandSpec) {
      await wait();
      if (scenario === EXPIRED_SCENARIO) {
        const expired = errorFixture((f) => f.http_status === 401);
        if (expired) fail(expired);
      }
      if (cmd.sessionId !== sessionId) reject(404, "NOT_FOUND_OR_INACCESSIBLE", "Session not found or not accessible.");
      const current = snapshots[index]?.payload as SessionResponse | undefined;
      if (!current) reject(404, "NOT_FOUND_OR_INACCESSIBLE", "Session not found or not accessible.");
      const session = current!.session;

      // Receipts are checked before the version, so an accepted retry still succeeds after the session moved on.
      const receipts = readReceipts();
      const { commandId, ...rest } = cmd;
      const fingerprint = JSON.stringify(rest, Object.keys(rest).sort());
      const known = receipts[commandId];
      const receipt = (version: number, replayed: boolean) =>
        parseAs<CommandReceipt>("CommandReceipt", {
          ok: true, command_id: commandId, session_id: cmd.sessionId, accepted_version: version, action: cmd.action, replayed,
        });
      const refuse = (status: number, code: ErrorInfo["code"], message: string): never => {
        throw new ApiError(status, parseAs<ErrorResponse>("ErrorResponse", { ok: false, error: { code, message, retryable: false } }).error);
      };
      if (known) {
        if (known.fingerprint !== fingerprint) refuse(409, "COMMAND_CONFLICT", "This command ID was used for a different request.");
        if (dropNext) { dropNext = false; throw new ApiError(0, { code: "NETWORK_ERROR", message: "Could not reach the server.", retryable: true }); }
        return receipt(known.version, true);
      }
      if (cmd.expectedVersion !== session.version) refuse(409, "SESSION_VERSION_CONFLICT", "The session changed since you last loaded it.");
      if (!session.actions[ACTION_FLAG[cmd.action]]) refuse(409, "INVALID_STATE", "That action is not available in the current state.");
      // Once a write attempt is authorized, revoking cannot promise to cancel it.
      if (cmd.action === "revoke" && session.save?.stage === "in_progress") {
        refuse(409, "APPROVAL_IN_PROGRESS", "The save attempt is already authorized; cancellation is not confirmed.");
      }

      receipts[commandId] = { fingerprint, version: session.version };
      store.set(RECEIPTS_KEY, JSON.stringify(receipts));
      step(); // the backend moves on once it accepts a command
      if (dropNext) { dropNext = false; throw new ApiError(0, { code: "NETWORK_ERROR", message: "Could not reach the server.", retryable: true }); }
      return receipt(session.version, false);
    },

    async getMessages(id, after = 0, limit = 50) {
      await wait();
      void id;
      const upTo = (snapshots[index]?.payload as SessionResponse | undefined)?.session.last_message_sequence ?? 0;
      const all = new Map<number, Message>();
      for (const f of messageFixtures) for (const m of (f.payload as { messages: Message[] }).messages) all.set(m.sequence, m);
      const rows = [...all.values()].filter((m) => m.sequence > after && m.sequence <= upTo).sort((a, b) => a.sequence - b.sequence);
      const messages = rows.slice(0, limit);
      return parseAs("MessagePage", {
        ok: true, session_id: sessionId, messages,
        next_after: messages.at(-1)?.sequence ?? after, has_more: rows.length > messages.length,
      });
    },
    async getEvents(id, after = 0) {
      await wait();
      const top = highWater[index] ?? 0;
      if (after > top) reject(400, "INVALID_REQUEST", "The cursor is beyond the end of the event log.");
      const snap = (snapshots[index]?.payload as SessionResponse | undefined)?.session;
      const events = snap && after < top
        ? [{ sequence: top, session_id: id, session_version: snap.version, occurred_at: snap.updated_at, type: "session.changed", resource_id: id }]
        : [];
      return parseAs("EventPage", { ok: true, session_id: id, events, next_after: top, has_more: false });
    },
    async getProposal(id, proposalId) {
      await wait();
      const stored = parseAs<ProposalResponse>("ProposalResponse", find("ProposalResponse", `/sessions/${id}/proposals/${proposalId}`).payload);
      // A proposal's content is immutable but its status follows the session: once the session moved
      // on to another proposal (or none), a stored "current" proposal is no longer current.
      const live = (snapshots[index]?.payload as SessionResponse | undefined)?.session.current_proposal_id ?? null;
      if (stored.status === "current" && live !== proposalId) return { ...stored, status: live ? "superseded" : "invalidated" };
      return stored;
    },
    async getCitation(id, citationId) {
      await wait();
      return parseAs("CitationResponse", find("CitationResponse", `/sessions/${id}/citations/${citationId}`).payload);
    },
  };
}
