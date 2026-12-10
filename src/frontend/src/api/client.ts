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

/** What the UI needs from the Agent API. Live and mock modes both implement it. */
export interface AgentClient {
  bootstrap(): Promise<BootstrapResponse>;
  createSession(projectRef: string, ticketSelector: string): Promise<CommandReceipt>;
  getSession(sessionId: string): Promise<SessionResponse>;
  getMessages(sessionId: string, after?: number, limit?: number): Promise<MessagePage>;
  getEvents(sessionId: string, after?: number, limit?: number): Promise<EventPage>;
  getProposal(sessionId: string, proposalId: string): Promise<ProposalResponse>;
  getCitation(sessionId: string, citationId: string): Promise<CitationResponse>;
}

export type { CreateSessionRequest };
