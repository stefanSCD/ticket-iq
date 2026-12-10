import type { SessionCommandSpec } from "../api/client";

/**
 * Commands on an existing session (answer, revision, approval, revoke, re-analysis) whose outcome
 * the browser may not know. One per session: while it is unresolved the only safe move is to
 * retry it unchanged. Stored in sessionStorage, so it survives a refresh of this tab. It holds the
 * exact body (including the author's own text) because a retry must be identical.
 */
const KEY = "ticketiq.pendingCommands";
type Table = Record<string, SessionCommandSpec>;

function read(storage: Storage): Table {
  try {
    const raw = JSON.parse(storage.getItem(KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? (raw as Table) : {};
  } catch {
    return {};
  }
}

const valid = (c: unknown): c is SessionCommandSpec =>
  !!c && typeof c === "object" && typeof (c as SessionCommandSpec).commandId === "string" &&
  typeof (c as SessionCommandSpec).expectedVersion === "number" && typeof (c as SessionCommandSpec).action === "string";

export function loadPendingCommand(sessionId: string, storage: Storage = window.sessionStorage): SessionCommandSpec | null {
  const c = read(storage)[sessionId];
  return valid(c) ? c : null;
}

export function savePendingCommand(cmd: SessionCommandSpec, storage: Storage = window.sessionStorage) {
  try {
    storage.setItem(KEY, JSON.stringify({ ...read(storage), [cmd.sessionId]: cmd }));
  } catch {
    /* storage unavailable: a refresh cannot resume this command, in-memory retry still works */
  }
}

export function clearPendingCommand(sessionId: string, storage: Storage = window.sessionStorage) {
  try {
    const table = read(storage);
    delete table[sessionId];
    storage.setItem(KEY, JSON.stringify(table));
  } catch {
    /* ignore */
  }
}

/** Same deliberate action: same type, target, text and the version it was based on (the ID is ignored). */
export function sameAction(a: SessionCommandSpec, b: SessionCommandSpec): boolean {
  const strip = ({ commandId, ...rest }: SessionCommandSpec) => (void commandId, rest);
  return canonical(strip(a)) === canonical(strip(b));
}

const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(",")}}`
      : JSON.stringify(v);
