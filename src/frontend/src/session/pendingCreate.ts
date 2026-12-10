/**
 * A create-session command that has been sent but whose outcome the browser may not know
 * (refresh, timeout, lost response). The contract requires retrying with the same command_id
 * and an identical body, so the backend returns the original receipt instead of starting a
 * second analysis. Only identifiers are stored: no ticket content and no credentials.
 */
export interface PendingCreate {
  commandId: string;
  projectRef: string;
  ticketSelector: string;
}

const KEY = "ticketiq.pendingCreate";

export function loadPending(storage: Storage = window.sessionStorage): PendingCreate | null {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<PendingCreate>;
    return typeof v.commandId === "string" && typeof v.projectRef === "string" && typeof v.ticketSelector === "string"
      ? { commandId: v.commandId, projectRef: v.projectRef, ticketSelector: v.ticketSelector }
      : null;
  } catch {
    return null;
  }
}

export function savePending(p: PendingCreate, storage: Storage = window.sessionStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable: retries then fall back to a fresh command */
  }
}

export function clearPending(storage: Storage = window.sessionStorage) {
  try {
    storage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
