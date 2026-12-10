import type {
  BootstrapResponse,
  CitationResponse,
  CommandReceipt,
  CreateSessionRequest,
  EventPage,
  MessagePage,
  ProposalResponse,
  SessionResponse,
} from "./generated/contract";

/**
 * A command on an existing session. The whole object, including `commandId` and
 * `expectedVersion`, is persisted before sending, so a retry after a timeout or refresh is
 * byte-identical and the backend replays its receipt instead of acting twice.
 */
export type SessionCommandSpec = { commandId: string; sessionId: string; expectedVersion: number } & (
  | { action: "send_message"; message: { kind: "clarification_answer"; questionId: string; text: string } | { kind: "comment"; text: string } }
  | { action: "request_revision"; proposalId: string; text: string }
  | { action: "approve"; proposalId: string }
  | { action: "revoke"; approvalId: string }
  | { action: "reanalyze" }
);

/** What the UI needs from the Agent API. Live and mock modes both implement it. */
export interface AgentClient {
  bootstrap(): Promise<BootstrapResponse>;
  /** Retries of the same action must pass the same `commandId` so the backend replays its receipt. */
  createSession(projectRef: string, ticketSelector: string, commandId: string): Promise<CommandReceipt>;
  /** Sends one persisted command. Retry with the identical spec until an outcome is known. */
  sendCommand(command: SessionCommandSpec): Promise<CommandReceipt>;
  getSession(sessionId: string): Promise<SessionResponse>;
  getMessages(sessionId: string, after?: number, limit?: number): Promise<MessagePage>;
  getEvents(sessionId: string, after?: number, limit?: number): Promise<EventPage>;
  getProposal(sessionId: string, proposalId: string): Promise<ProposalResponse>;
  getCitation(sessionId: string, citationId: string): Promise<CitationResponse>;
}

export type { CreateSessionRequest };
