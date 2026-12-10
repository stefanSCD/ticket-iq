import bundle from "../../../../contracts/frontend-agent/examples.json";
import type { AgentClient } from "../client";
import { ApiError } from "../errors";
import type {
  BootstrapResponse,
  CommandReceipt,
  ErrorResponse,
  SessionResponse,
} from "../generated/contract";
import { parseAs } from "../validate";

interface Fixture {
  name: string;
  scenario?: string;
  method: string;
  route?: string;
  schema: string;
  http_status?: number;
  payload: unknown;
}

const fixtures = (bundle as { examples: Fixture[] }).examples;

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

  const wait = () => new Promise<void>((r) => setTimeout(r, delayMs));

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
      return parseAs<SessionResponse>("SessionResponse", fixture.payload);
    },

    async getMessages(id, after = 0, limit = 50) {
      await wait();
      void after;
      void limit;
      return parseAs("MessagePage", find("MessagePage", `/sessions/${id}/messages`).payload);
    },
    async getEvents(id) {
      await wait();
      return parseAs("EventPage", find("EventPage", `/sessions/${id}/events`).payload);
    },
    async getProposal(id, proposalId) {
      await wait();
      return parseAs("ProposalResponse", find("ProposalResponse", `/sessions/${id}/proposals/${proposalId}`).payload);
    },
    async getCitation(id, citationId) {
      await wait();
      return parseAs("CitationResponse", find("CitationResponse", `/sessions/${id}/citations/${citationId}`).payload);
    },
  };
}
