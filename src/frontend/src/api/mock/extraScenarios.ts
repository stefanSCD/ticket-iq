import bundle from "../../../../contracts/frontend-agent/examples.json";
import type { Message, SessionResponse, SessionView } from "../generated/contract";

/**
 * Mock-only scenarios for the assessment, evidence and clarification views. The contract's own
 * examples cover conflicting documentation, an evidence gap and an author decision, but they have
 * no multi-step conversations. These are built from the contract's refinement snapshot, so they
 * keep its ticket and identifiers, and every payload is validated against the contract schema
 * (in the fixture tests and again by the mock client when served).
 */
export interface MockFixture {
  name: string;
  scenario?: string;
  method: string;
  route?: string;
  schema: string;
  http_status?: number;
  payload: unknown;
}

const examples = (bundle as { examples: MockFixture[] }).examples;
const base = (examples.find((f) => f.scenario === "refinement" && f.schema === "SessionResponse" && (f.payload as SessionResponse).session.state === "awaiting_clarification")!
  .payload as SessionResponse).session;

/** An evidence record from the contract examples, used where a scenario needs a real citation. */
const RULE_CITATION = "citation-v1:3218d96d9c641973220551237c48b2deec98774d89067bff73f0edb52ffaeecf";
/** Referenced by a scenario but with no stored record: the mock answers 404, as for revoked evidence. */
export const REVOKED_CITATION = "citation-v1:0000000000000000000000000000000000000000000000000000000000000000";

const ROUTE = "/api/v1/sessions/session-001";
const T = (n: number) => `2026-11-09T10:0${n}:00Z`;

const msg = (sequence: number, role: Message["role"], kind: Message["kind"], text: string, question_id: string | null = null): Message => ({
  message_id: `message-${sequence}`,
  sequence,
  role,
  kind,
  text,
  question_id,
  created_at: T(sequence),
});

type Assessment = NonNullable<SessionView["assessment"]>;
type Q = Assessment["questions"][number];

const question = (question_id: string, text: string, state: Q["state"], citation_ids: string[] = [], answer_message_id: string | null = null): Q =>
  ({ question_id, text, state, answer_message_id, citation_ids }) as Q;

const snapshot = (scenario: string, name: string, patch: Partial<SessionView>, assessment: Partial<Assessment>): MockFixture => ({
  name,
  scenario,
  method: "GET",
  route: ROUTE,
  schema: "SessionResponse",
  http_status: 200,
  payload: {
    ok: true,
    session: {
      ...base,
      ...patch,
      assessment: { ...base.assessment!, ...assessment },
    },
  },
});

const page = (scenario: string, messages: Message[]): MockFixture => ({
  name: `${scenario}: transcript`,
  scenario,
  method: "GET",
  route: `${ROUTE}/messages?after=0&limit=50`,
  schema: "MessagePage",
  http_status: 200,
  payload: { ok: true, session_id: "session-001", messages, next_after: messages.at(-1)!.sequence, has_more: false },
});

const open = { can_send_message: true, can_request_revision: false, can_approve: false, can_revoke: false, can_reanalyze: true };

// 1. An ambiguous answer: the agent keeps it, asks a focused follow-up, then replaces the question set.
const AMB = "ambiguous_answer";
const ambiguous: MockFixture[] = [
  snapshot(AMB, "Initial question", { version: 2, last_message_sequence: 1 }, {
    questions: [question("question-001", "When a reservation is cancelled, should a notification be sent? If so, to whom and through which channel?", "open", [RULE_CITATION])],
    citation_ids: [RULE_CITATION],
    blocking_reasons: ["open_decision"],
  }),
  snapshot(AMB, "Ambiguous answer, focused follow-up", { version: 4, last_message_sequence: 3, actions: open }, {
    questions: [
      question("question-001", "When a reservation is cancelled, should a notification be sent? If so, to whom and through which channel?", "answered", [RULE_CITATION], "message-2"),
      question("question-002", "Your answer depends on who cancels. Should the notification be sent when the customer cancels, when staff cancel, or both?", "open"),
    ],
    citation_ids: [RULE_CITATION],
    author_message_ids: [],
    blocking_reasons: ["open_decision"],
  }),
  snapshot(AMB, "Question set replaced", { version: 6, last_message_sequence: 5, actions: open }, {
    questions: [question("question-003", "Customers and staff both trigger the email to the customer. Should staff also receive a copy?", "open")],
    citation_ids: [RULE_CITATION],
    blocking_reasons: ["open_decision"],
  }),
  page(AMB, [
    msg(1, "assistant", "question", "When a reservation is cancelled, should a notification be sent? If so, to whom and through which channel?", "question-001"),
    msg(2, "user", "clarification_answer", "Maybe.\nIt depends on  who cancels, I think.", "question-001"),
    msg(3, "assistant", "question", "Your answer depends on who cancels. Should the notification be sent when the customer cancels, when staff cancel, or both?", "question-002"),
    msg(4, "user", "clarification_answer", "Both, but only by email.", "question-002"),
    msg(5, "assistant", "question", "Customers and staff both trigger the email to the customer. Should staff also receive a copy?", "question-003"),
  ]),
];

// 2. Required context cannot be read: an evidence gap, with a retained question and revoked evidence.
const MISSING = "missing_evidence";
const missing: MockFixture[] = [
  snapshot(
    MISSING,
    "Required specification is unreadable",
    { version: 2, state: "blocked", last_message_sequence: 1, actions: open },
    {
      verdict: "insufficient_evidence",
      summary: "The ticket depends on the Cancellation Policy v2 specification, which could not be read.",
      questions: [question("question-001", "Is the Cancellation Policy v2 specification the one that applies to this ticket?", "open", [REVOKED_CITATION])],
      citation_ids: [REVOKED_CITATION],
      blocking_reasons: ["missing_required_context", "open_decision"],
    },
  ),
  page(MISSING, [msg(1, "assistant", "question", "Is the Cancellation Policy v2 specification the one that applies to this ticket?", "question-001")]),
];

// 3. A decision with no documentary evidence at all: empty citation lists are valid and must say so.
const EMPTY = "empty_citations";
const empty: MockFixture[] = [
  snapshot(EMPTY, "Undocumented decision", { version: 2, last_message_sequence: 1 }, {
    summary: "Nothing in the available documentation says what happens to a deposit when a reservation is cancelled.",
    questions: [question("question-001", "Is the deposit refunded when a reservation is cancelled?", "open")],
    citation_ids: [],
    blocking_reasons: ["open_decision"],
  }),
  page(EMPTY, [msg(1, "assistant", "question", "Is the deposit refunded when a reservation is cancelled?", "question-001")]),
];

// 4. The author states a decision as a free comment; it informs the assessment and is not an approval.
const DECISION = "author_decision_comment";
const decision: MockFixture[] = [
  snapshot(DECISION, "Open notification question", { version: 2, last_message_sequence: 1 }, {
    questions: [question("question-001", "Should a notification be sent, and through which channel?", "open", [RULE_CITATION])],
    citation_ids: [RULE_CITATION],
    blocking_reasons: ["open_decision"],
  }),
  snapshot(DECISION, "Decision recorded from a comment", { version: 4, last_message_sequence: 3, actions: open }, {
    summary: "The channel is decided. One related decision is still open.",
    questions: [question("question-002", "Should shop staff also receive the SMS?", "open")],
    citation_ids: [RULE_CITATION],
    author_message_ids: ["message-2"],
    blocking_reasons: ["open_decision"],
  }),
  page(DECISION, [
    msg(1, "assistant", "question", "Should a notification be sent, and through which channel?", "question-001"),
    msg(2, "user", "comment", "Use SMS instead of email for the cancellation notification."),
    msg(3, "assistant", "question", "Should shop staff also receive the SMS?", "question-002"),
  ]),
];

export const extraFixtures: MockFixture[] = [...ambiguous, ...missing, ...empty, ...decision];
export const EXTRA_SCENARIOS = [AMB, MISSING, EMPTY, DECISION];
