import type { AgentClient, SessionCommandSpec } from "../api/client";
import { ApiError } from "../api/errors";
import type { CommandReceipt } from "../api/generated/contract";
import { isDefinitiveRefusal, isStaleStateConflict } from "./outcome";
import { clearPendingCommand, loadPendingCommand, sameAction, savePendingCommand } from "./pendingCommands";

/** The action without an ID; `prepareCommand` decides which ID it gets. */
export type CommandDraft = SessionCommandSpec extends infer T ? (T extends unknown ? Omit<T, "commandId"> : never) : never;

/** A different action was attempted while an earlier one on the same session is still unconfirmed. */
export class PendingCommandError extends Error {
  constructor(public readonly pending: SessionCommandSpec) {
    super("An earlier action on this session has not been confirmed yet.");
    this.name = "PendingCommandError";
  }
}

export type CommandOutcome =
  /** The backend accepted it (or replayed its earlier acceptance). */
  | { status: "accepted"; receipt: CommandReceipt; command: SessionCommandSpec }
  /** The backend refused it for good. The command is forgotten. `stale`: reload server state and review again. */
  | { status: "rejected"; error: ApiError; stale: boolean; command: SessionCommandSpec }
  /** Outcome unknown (lost response, 5xx, 429, 401). The command is kept and must be retried unchanged. */
  | { status: "unconfirmed"; error: unknown; command: SessionCommandSpec };

/**
 * Gives a deliberate user action its durable identity. Repeating the same action (double click,
 * retry after a timeout, resubmit after a refresh) returns the stored command with its original
 * command_id; a different action while one is unresolved is refused rather than risking a duplicate.
 */
export function prepareCommand(
  draft: CommandDraft,
  makeId: () => string = () => crypto.randomUUID(),
  storage: Storage = window.sessionStorage,
): SessionCommandSpec {
  const fresh = { ...draft, commandId: makeId() } as SessionCommandSpec;
  const earlier = loadPendingCommand(fresh.sessionId, storage);
  if (earlier) {
    if (sameAction(earlier, fresh)) return earlier;
    throw new PendingCommandError(earlier);
  }
  savePendingCommand(fresh, storage);
  return fresh;
}

/** Sends a prepared (stored) command and records what is known about its outcome. */
export async function deliver(client: AgentClient, command: SessionCommandSpec, storage: Storage = window.sessionStorage): Promise<CommandOutcome> {
  try {
    const receipt = await client.sendCommand(command);
    clearPendingCommand(command.sessionId, storage);
    return { status: "accepted", receipt, command };
  } catch (error) {
    if (error instanceof ApiError && isDefinitiveRefusal(error)) {
      clearPendingCommand(command.sessionId, storage);
      return { status: "rejected", error, stale: isStaleStateConflict(error), command };
    }
    return { status: "unconfirmed", error, command };
  }
}

export const submitCommand = (client: AgentClient, draft: CommandDraft, makeId?: () => string, storage?: Storage) =>
  deliver(client, prepareCommand(draft, makeId, storage), storage);

/** Replays whatever this session left unresolved (after a refresh or reconnect); null if nothing. */
export function resumeCommand(client: AgentClient, sessionId: string, storage: Storage = window.sessionStorage) {
  const pending = loadPendingCommand(sessionId, storage);
  return pending ? deliver(client, pending, storage) : null;
}
