import bundle from "../../../../contracts/frontend-agent/examples.json";
import type { AdfDocument, EditableFields, Message, ProposalResponse, Requirement, SessionResponse, SessionView } from "../generated/contract";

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

// ---- Proposal review (FE-05) -------------------------------------------------------------------

const snapshotOf = (scenario: string, state: SessionView["state"], proposalId: string) =>
  (examples.find(
    (f) => f.scenario === scenario && f.schema === "SessionResponse" && (f.payload as SessionResponse).session.state === state && (f.payload as SessionResponse).session.current_proposal_id === proposalId,
  )!.payload as SessionResponse).session;

/** The contract's own proposal_ready snapshots: proposal-001 (email) and proposal-002 (the author's SMS revision). */
const ready = snapshotOf("refinement", "proposal_ready", "proposal-001");
const revised = snapshotOf("revision", "proposal_ready", "proposal-002");

const para = (...runs: (string | object)[]) => ({ type: "paragraph", content: runs.map((r) => (typeof r === "string" ? { type: "text", text: r } : r)) });
const doc = (...content: object[]): AdfDocument => ({ type: "doc", version: 1, content });
const txt = (text: string, ...marks: object[]) => ({ type: "text", text, ...(marks.length ? { marks } : {}) });

const FIRST: EditableFields = {
  title: ready.ticket!.title,
  description: ready.ticket!.description,
  acceptance_criteria: ready.ticket!.acceptance_criteria,
};

/** A stored proposal whose preview is, as the contract requires, the base with only the changes replaced. */
function proposalOf(scenario: string, id: string, changes: Partial<EditableFields>, requirements: Requirement[], base: EditableFields = FIRST, status: ProposalResponse["status"] = "current"): MockFixture {
  const payload: ProposalResponse = {
    ok: true,
    status,
    proposal: { proposal_id: id, created_at: "2026-11-09T10:03:00Z", ticket_version: ready.ticket!.version, base, changes, preview: { ...base, ...changes }, requirements: requirements as ProposalResponse["proposal"]["requirements"] },
  };
  return { name: `${scenario}: ${id}`, scenario, method: "GET", route: `${ROUTE}/proposals/${id}`, schema: "ProposalResponse", http_status: 200, payload };
}

const readySnapshot = (scenario: string, name: string, proposalId: string, patch: Partial<SessionView> = {}, ticketPatch: Partial<NonNullable<SessionView["ticket"]>> = {}): MockFixture => ({
  name,
  scenario,
  method: "GET",
  route: ROUTE,
  schema: "SessionResponse",
  http_status: 200,
  payload: { ok: true, session: { ...ready, current_proposal_id: proposalId, ...patch, ticket: { ...ready.ticket!, ...ticketPatch } } },
});

const cite = (id: string) => ({ kind: "citation" as const, citation_id: id });
const author = (id: string) => ({ kind: "author_message" as const, message_id: id });
const req = (requirement_id: string, text: string, affected_fields: Requirement["affected_fields"], sources: Requirement["sources"]): Requirement => ({ requirement_id, text, affected_fields, sources });
const DOC_READ_CITATION = "citation-v1:598928770581460a54cebd068be3a44d33f4ad27cd04f1db75a4e88fac56d10e";

const trail = (n: number): Message[] => [
  { ...msg(1, "assistant", "question", "When a reservation is cancelled, should a notification be sent? If so, to whom and through which channel?", "question-001"), message_id: "message-question-001" },
  { ...msg(2, "user", "clarification_answer", "Yes. Send an email to the person who made the reservation.", "question-001"), message_id: "message-answer-001" },
  { ...msg(3, "assistant", "proposal_notice", "Review the proposed description and acceptance criteria before approving the save."), message_id: "message-proposal-001" },
  { ...msg(4, "user", "revision_request", "Use SMS instead of email for the cancellation notification."), message_id: "message-revision-001" },
].slice(0, n);

// 5. The author changes an earlier decision through a revision: a new proposal cites the replacing message.
const CHANGED = "changed_decision";
const changed: MockFixture[] = [
  { name: "Proposal with the email decision", scenario: CHANGED, method: "GET", route: ROUTE, schema: "SessionResponse", http_status: 200, payload: { ok: true, session: ready } },
  { name: "Revised proposal with the SMS decision", scenario: CHANGED, method: "GET", route: ROUTE, schema: "SessionResponse", http_status: 200, payload: { ok: true, session: revised } },
  page(CHANGED, trail(4)),
];

// 6. A requirement supported by evidence found through a document read, next to a search hit.
const DOCREAD = "document_read_proposal";
const docRead: MockFixture[] = [
  readySnapshot(DOCREAD, "Proposal citing a document read", "proposal-docread-001"),
  proposalOf(
    DOCREAD,
    "proposal-docread-001",
    {
      description: doc(para("Allow cancellation of reservations that have not yet been collected. The original booking stays visible after cancellation.")),
      acceptance_criteria: doc(para("1. A reservation that has not been collected can be cancelled."), para("2. After cancellation the original booking remains visible.")),
    },
    [
      req("requirement-001", "Reservations that have not been collected can be cancelled.", ["description", "acceptance_criteria"], [cite("citation-v1:3218d96d9c641973220551237c48b2deec98774d89067bff73f0edb52ffaeecf")]),
      req("requirement-002", "The original booking remains visible after cancellation.", ["description", "acceptance_criteria"], [cite(DOC_READ_CITATION)]),
    ],
  ),
  page(DOCREAD, trail(3)),
];

// 7. Supported rich text, a cleared field and a changed title, so nothing meaningful is dropped.
const RICH = "rich_text_proposal";
const richBase: EditableFields = {
  title: "Allow reservation cancellation",
  description: doc(para("Add the ability to cancel a reservation.")),
  acceptance_criteria: doc(para("Old criteria that the author wants removed.")),
};
const rich: MockFixture[] = [
  readySnapshot(RICH, "Rich text proposal", "proposal-rich-001", {}, { acceptance_criteria: richBase.acceptance_criteria, acceptance_criteria_state: "available" }),
  proposalOf(
    RICH,
    "proposal-rich-001",
    {
      title: "Allow cancellation of uncollected reservations",
      description: doc(
        { type: "heading", attrs: { level: 2 }, content: [txt("Cancellation")] },
        para("Customers can cancel a reservation that has ", txt("not", { type: "strong" }), " been collected, using ", txt("the cancel action", { type: "code" }), ". See ", txt("the policy", { type: "link", attrs: { href: "https://example.com/policy" } }), "."),
        { type: "bulletList", content: [{ type: "listItem", content: [para("Eligible: reservations not yet collected")] }, { type: "listItem", content: [para("Not eligible: collected reservations")] }] },
        { type: "orderedList", attrs: { order: 1 }, content: [{ type: "listItem", content: [para("Open the reservation")] }, { type: "listItem", content: [para("Choose ", txt("Cancel", { type: "em" }))] }] },
        { type: "panel", attrs: { panelType: "note" }, content: [para("Notifications are covered by a separate ticket.")] },
        { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [para("State")] }, { type: "tableHeader", content: [para("Cancellable")] }] }, { type: "tableRow", content: [{ type: "tableCell", content: [para("Not collected")] }, { type: "tableCell", content: [para("Yes")] }] }] },
        { type: "codeBlock", content: [txt("POST /reservations/{id}/cancel")] },
      ),
      acceptance_criteria: null,
    },
    [
      req("requirement-001", "Only reservations that have not been collected can be cancelled.", ["title", "description"], [cite("citation-v1:3218d96d9c641973220551237c48b2deec98774d89067bff73f0edb52ffaeecf")]),
      req("requirement-002", "Remove the old acceptance criteria.", ["acceptance_criteria"], [author("message-answer-001")]),
    ],
    richBase,
  ),
  page(RICH, trail(3)),
];

// 8. Content this page cannot show (an embedded image): the proposal must not look approvable.
const UNSUPPORTED = "unsupported_proposal";
const unsupported: MockFixture[] = [
  readySnapshot(UNSUPPORTED, "Proposal with unsupported content", "proposal-media-001"),
  proposalOf(
    UNSUPPORTED,
    "proposal-media-001",
    { description: doc(para("Allow cancellation of reservations that have not yet been collected."), { type: "mediaSingle", attrs: { layout: "center" }, content: [{ type: "media", attrs: { id: "m1", type: "file", collection: "c" } }] }) },
    [req("requirement-001", "Reservations that have not been collected can be cancelled.", ["description"], [cite("citation-v1:3218d96d9c641973220551237c48b2deec98774d89067bff73f0edb52ffaeecf")])],
  ),
  page(UNSUPPORTED, trail(3)),
];

// 9. A draft attached to an assessment that is not ready (the schema forbids approvable flags here): never approvable.
const NOTREADY = "non_ready_proposal";
const notReady: MockFixture[] = [
  readySnapshot(NOTREADY, "Draft under a non-ready assessment", "proposal-draft-001", {
    state: "awaiting_clarification",
    actions: { can_send_message: true, can_request_revision: false, can_approve: false, can_revoke: false, can_reanalyze: true },
    assessment: {
      ...ready.assessment!,
      verdict: "needs_clarification",
      summary: "A decision is still open, so any proposal is only a draft.",
      questions: [{ question_id: "question-002", text: "Should staff also be notified?", state: "open", answer_message_id: null, citation_ids: [] }] as never,
      blocking_reasons: ["open_decision"],
    },
  }),
  proposalOf(NOTREADY, "proposal-draft-001", { description: doc(para("Allow cancellation of reservations that have not yet been collected.")) }, [
    req("requirement-001", "Reservations that have not been collected can be cancelled.", ["description"], [cite("citation-v1:3218d96d9c641973220551237c48b2deec98774d89067bff73f0edb52ffaeecf")]),
  ]),
  page(NOTREADY, trail(3)),
];

// ---- Approval, save results and blocked states (FE-06) ------------------------------------------

const saveOf = (stage: NonNullable<SessionView["save"]>["stage"]): NonNullable<SessionView["save"]> => ({
  approval_id: "approval-001",
  operation_id: "save-001",
  stage,
  expires_at: "2026-11-09T10:34:00Z",
  verified_update: null,
  error: null,
});
const none = { can_send_message: false, can_request_revision: false, can_approve: false, can_revoke: false, can_reanalyze: false };
const PROPOSAL_ID = "proposal-001";

// 10. The same ticket is being saved or reconciled by another session: the backend turns approval off here.
const GUARD = "other_session_guard";
const guard: MockFixture[] = [
  readySnapshot(GUARD, "Approval disabled by a save guard held elsewhere", PROPOSAL_ID, { actions: { ...ready.actions, can_approve: false } }),
  page(GUARD, trail(3)),
];

// 11. Approve, then revoke before the worker starts: nothing is written and approving again is a new, explicit act.
const REVOKE = "revocation_flow";
const revocation: MockFixture[] = [
  readySnapshot(REVOKE, "Ready to approve", PROPOSAL_ID),
  readySnapshot(REVOKE, "Approval queued", PROPOSAL_ID, { version: 5, state: "saving", save: saveOf("queued"), actions: { ...none, can_revoke: true } }),
  readySnapshot(REVOKE, "Revoked before dispatch", PROPOSAL_ID, { version: 6, state: "proposal_ready", save: saveOf("revoked"), actions: { ...ready.actions, can_revoke: false } }),
  page(REVOKE, trail(3)),
];

// 12. The write is already authorized: revoking cannot cancel it, and the page must not claim it did.
const INPROGRESS = "save_in_progress";
const inProgress: MockFixture[] = [
  readySnapshot(INPROGRESS, "Save in progress", PROPOSAL_ID, { version: 6, state: "saving", save: saveOf("in_progress"), actions: { ...none, can_revoke: true } }),
  page(INPROGRESS, trail(3)),
];

export const extraFixtures: MockFixture[] = [...ambiguous, ...missing, ...empty, ...decision, ...changed, ...docRead, ...rich, ...unsupported, ...notReady, ...guard, ...revocation, ...inProgress];
export const EXTRA_SCENARIOS = [AMB, MISSING, EMPTY, DECISION, CHANGED, DOCREAD, RICH, UNSUPPORTED, NOTREADY, GUARD, REVOKE, INPROGRESS];
