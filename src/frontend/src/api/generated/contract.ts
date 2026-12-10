/* AUTO-GENERATED from src/contracts/frontend-agent/contract.schema.json.
 * Run `npm run gen:types`. Do not edit by hand. */

/**
 * Application HTTP payloads. Routes, auth, idempotency, lifecycle and polling are specified in README.md.
 */
export type TicketIQFrontendToAgentV1 =
  | BootstrapResponse
  | CreateSessionRequest
  | SessionCommand
  | MessageRequest
  | RevisionRequest
  | ApproveRequest
  | CommandReceipt
  | SessionResponse
  | MessagePage
  | ProposalResponse
  | CitationResponse
  | EventPage
  | ErrorResponse;
export type Id = string;
export type MessageRequest =
  | {
      contract_version: "1.0";
      command_id: Id;
      expected_session_version: number;
      kind: "clarification_answer";
      question_id: Id;
      text: Text;
    }
  | {
      contract_version: "1.0";
      command_id: Id;
      expected_session_version: number;
      kind: "comment";
      text: Text;
    };
export type Text = string;
export type SessionView = {
  session_id: Id;
  version: number;
  created_at: string;
  updated_at: string;
  project: ProjectOption;
  ticket_selector: Id;
  state:
    | "analyzing"
    | "awaiting_clarification"
    | "proposal_ready"
    | "saving"
    | "updated"
    | "complete"
    | "blocked"
    | "failed";
  ticket: TicketView | null;
  assessment: Assessment | null;
  current_proposal_id: Id | null;
  save: SaveSummary | null;
  actions: Actions;
  last_error: ErrorInfo | null;
  last_event_sequence: number;
  last_message_sequence: number;
};
export type Label = string[];
export type Assessment = {
  verdict: "ready" | "needs_clarification" | "insufficient_evidence";
  summary: Text;
  ticket_version: string;
  /**
   * @maxItems 20
   */
  questions:
    | []
    | [Question]
    | [Question, Question]
    | [Question, Question, Question]
    | [Question, Question, Question, Question]
    | [Question, Question, Question, Question, Question]
    | [Question, Question, Question, Question, Question, Question]
    | [Question, Question, Question, Question, Question, Question, Question]
    | [Question, Question, Question, Question, Question, Question, Question, Question]
    | [Question, Question, Question, Question, Question, Question, Question, Question, Question]
    | [Question, Question, Question, Question, Question, Question, Question, Question, Question, Question]
    | [Question, Question, Question, Question, Question, Question, Question, Question, Question, Question, Question]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ]
    | [
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question,
        Question
      ];
  citation_ids: Id[];
  author_message_ids: Id[];
  blocking_reasons: ("open_decision" | "conflicting_evidence" | "missing_required_context")[];
};
export type Question = {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
} & {
  question_id: Id;
  text: Text;
  state: "open" | "answered";
  answer_message_id: Id | null;
  citation_ids: Id[];
};
export type SaveSummary = {
  approval_id: Id;
  operation_id: Id;
  stage: "queued" | "in_progress" | "reporting_pending" | "succeeded" | "failed" | "unknown" | "revoked" | "expired";
  expires_at: string;
  verified_update: UpdateSummary | null;
  error: ErrorInfo | null;
};
export type ErrorInfo = {
  code:
    | "INVALID_REQUEST"
    | "UNAUTHENTICATED"
    | "CSRF_INVALID"
    | "NOT_FOUND_OR_INACCESSIBLE"
    | "SESSION_VERSION_CONFLICT"
    | "COMMAND_CONFLICT"
    | "INVALID_STATE"
    | "QUESTION_NOT_OPEN"
    | "PROPOSAL_STALE"
    | "APPROVAL_IN_PROGRESS"
    | "TARGET_BLOCKED"
    | "PROPOSAL_NOT_APPROVABLE"
    | "RATE_LIMITED"
    | "SERVICE_UNAVAILABLE"
    | "DEPENDENCY_UNAVAILABLE"
    | "TICKET_CHANGED"
    | "SAVE_REJECTED"
    | "SAVE_OUTCOME_UNKNOWN"
    | "EVIDENCE_REFRESH_REQUIRED"
    | "RECOVERY_PENDING";
  message: string;
  retryable: boolean;
  retry_after_seconds?: number;
};
export type Message = {
  message_id: Id;
  sequence: number;
  role: "user" | "assistant";
  kind:
    "clarification_answer" | "comment" | "revision_request" | "question" | "assessment" | "proposal_notice" | "status";
  text: Text;
  question_id: Id | null;
  created_at: string;
};
export type ProvenanceSource =
  | {
      kind: "citation";
      citation_id: Id;
    }
  | {
      kind: "author_message";
      message_id: Id;
    };
export type Availability = {
  known_available_at: string | null;
  complete: boolean;
};

export interface BootstrapResponse {
  ok: true;
  user: {
    user_id: Id;
    display_name: string;
  };
  csrf_token: string;
  /**
   * @maxItems 100
   */
  projects: ProjectOption[];
}
export interface ProjectOption {
  project_ref: Id;
  label: string;
}
export interface CreateSessionRequest {
  contract_version: "1.0";
  command_id: Id;
  project_ref: Id;
  ticket_selector: Id;
}
export interface SessionCommand {
  contract_version: "1.0";
  command_id: Id;
  expected_session_version: number;
}
export interface RevisionRequest {
  contract_version: "1.0";
  command_id: Id;
  expected_session_version: number;
  proposal_id: Id;
  text: Text;
}
export interface ApproveRequest {
  contract_version: "1.0";
  command_id: Id;
  expected_session_version: number;
  proposal_id: Id;
}
export interface CommandReceipt {
  ok: true;
  command_id: Id;
  session_id: Id;
  accepted_version: number;
  action: "create_session" | "send_message" | "request_revision" | "approve" | "revoke" | "reanalyze";
  replayed: boolean;
}
export interface SessionResponse {
  ok: true;
  session: SessionView;
}
export interface TicketView {
  ticket_id: string;
  key: string;
  title: string;
  description: AdfDocument | null;
  acceptance_criteria: AdfDocument | null;
  acceptance_criteria_state: "available" | "unconfigured" | "unavailable";
  status: Status;
  label: Label;
  updated_at: string;
  version: string;
}
/**
 * Envelope only. Preserve original nodes and marks on read; validate supported ADF nodes before write.
 */
export interface AdfDocument {
  type: "doc";
  version: 1;
  content: {}[];
}
export interface Status {
  id: string;
  name: string;
}
export interface UpdateSummary {
  ticket_id: Id;
  key: Id;
  version: string;
  /**
   * @minItems 1
   */
  changed_fields: [
    "title" | "description" | "acceptance_criteria",
    ...("title" | "description" | "acceptance_criteria")[]
  ];
}
export interface Actions {
  can_send_message: boolean;
  can_request_revision: boolean;
  can_approve: boolean;
  can_revoke: boolean;
  can_reanalyze: boolean;
}
export interface MessagePage {
  ok: true;
  session_id: Id;
  /**
   * @maxItems 100
   */
  messages: Message[];
  next_after: number;
  has_more: boolean;
}
export interface ProposalResponse {
  ok: true;
  status: "current" | "superseded" | "approved" | "applied" | "invalidated";
  proposal: Proposal;
}
export interface Proposal {
  proposal_id: Id;
  created_at: string;
  ticket_version: string;
  base: EditableFields;
  changes: Changes;
  preview: EditableFields;
  /**
   * @minItems 1
   */
  requirements: [Requirement, ...Requirement[]];
}
export interface EditableFields {
  title: string;
  description: AdfDocument | null;
  acceptance_criteria: AdfDocument | null;
}
export interface Changes {
  title?: string;
  description?: AdfDocument | null;
  acceptance_criteria?: AdfDocument | null;
}
export interface Requirement {
  requirement_id: Id;
  text: Text;
  /**
   * @minItems 1
   */
  affected_fields: [
    "title" | "description" | "acceptance_criteria",
    ...("title" | "description" | "acceptance_criteria")[]
  ];
  /**
   * @minItems 1
   */
  sources: [ProvenanceSource, ...ProvenanceSource[]];
}
export interface CitationResponse {
  ok: true;
  citation: Citation;
}
export interface Citation {
  citation_id: string;
  source: DocumentRef | HistoryTicketRef;
  excerpt: string;
  span: Span;
  metadata: SourceMetadata;
  index_revision: Id;
  temporal_filter:
    | {
        mode: "none";
        snapshot_at: null;
      }
    | {
        mode: "strict" | "best_effort";
        snapshot_at: string;
      };
  temporal_status: "not_checked" | "verified" | "unknown";
  retrieval_profile_id: Id;
}
export interface DocumentRef {
  scope: Scope;
  kind: "document";
  doc_id: string;
  source_version: string;
}
export interface Scope {
  corpus_id: string;
  dataset_id: string;
  project_id: string;
}
export interface HistoryTicketRef {
  scope: Scope;
  kind: "history_ticket";
  ticket_id: string;
  source_version: string;
}
export interface Span {
  start: number;
  end: number;
}
export interface SourceMetadata {
  title: string;
  source_path: string | null;
  url: string | null;
  document_type: string | null;
  status: string | null;
  availability: Availability;
}
export interface EventPage {
  ok: true;
  session_id: Id;
  /**
   * @maxItems 100
   */
  events: Event[];
  next_after: number;
  has_more: boolean;
}
export interface Event {
  sequence: number;
  session_id: Id;
  session_version: number;
  occurred_at: string;
  type:
    | "session.changed"
    | "message.created"
    | "assessment.changed"
    | "proposal.created"
    | "approval.changed"
    | "save.changed";
  resource_id: Id;
}
export interface ErrorResponse {
  ok: false;
  error: ErrorInfo;
}
