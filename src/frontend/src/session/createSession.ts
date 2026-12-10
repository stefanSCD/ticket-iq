import type { AgentClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { CommandReceipt } from "../api/generated/contract";
import { parseAs } from "../api/validate";
import { clearPending, loadPending, savePending, type PendingCreate } from "./pendingCreate";

/** Thrown before any request when the selection cannot be valid. */
export class InvalidSelection extends Error {
  constructor(public readonly field: "project" | "ticket", message: string) {
    super(message);
  }
}

export function normalizeSelection(projectRef: string, ticket: string) {
  const ticketSelector = ticket.trim();
  if (!projectRef) throw new InvalidSelection("project", "Choose a project.");
  if (!ticketSelector) throw new InvalidSelection("ticket", "Enter a ticket key, for example TN-123.");
  try {
    parseAs("Id", ticketSelector); // the contract's identifier rule (1-256 characters)
  } catch {
    throw new InvalidSelection("ticket", "That ticket key is too long. Enter a key such as TN-123.");
  }
  return { projectRef, ticketSelector };
}

/** Whether the failure proves the backend did not accept the command (so a new attempt may use a new ID). */
const definitelyRejected = (e: ApiError) => e.status >= 400 && e.status < 500 && e.status !== 429 && e.code !== "UNAUTHENTICATED";

/**
 * Create (or resume) a session. An unresolved earlier attempt for the same selection reuses its
 * command_id, so a refresh or retry cannot start a second analysis.
 */
export async function createOrResume(
  client: AgentClient,
  projectRef: string,
  ticket: string,
  makeId: () => string = () => crypto.randomUUID(),
): Promise<CommandReceipt> {
  const sel = normalizeSelection(projectRef, ticket);
  const earlier = loadPending();
  const same = earlier && earlier.projectRef === sel.projectRef && earlier.ticketSelector === sel.ticketSelector;
  const pending: PendingCreate = same ? earlier : { commandId: makeId(), ...sel };
  savePending(pending);
  return send(client, pending);
}

/** Replay an unresolved attempt found at start-up (e.g. after a refresh). */
export function resumePending(client: AgentClient): Promise<CommandReceipt> | null {
  const pending = loadPending();
  return pending ? send(client, pending) : null;
}

async function send(client: AgentClient, p: PendingCreate): Promise<CommandReceipt> {
  try {
    const receipt = await client.createSession(p.projectRef, p.ticketSelector, p.commandId);
    clearPending();
    return receipt;
  } catch (e) {
    // Keep the command when the outcome is unknown; drop it only when the server refused it.
    if (e instanceof ApiError && definitelyRejected(e)) clearPending();
    throw e;
  }
}
