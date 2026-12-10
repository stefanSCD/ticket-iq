import type { AgentClient } from "../api/client";
import type { Assessment, Message, SessionView } from "../api/generated/contract";
import { EvidenceGroup } from "./Evidence";

export const VERDICT_LABEL: Record<Assessment["verdict"], string> = {
  ready: "Ready",
  needs_clarification: "Needs clarification",
  insufficient_evidence: "Insufficient evidence",
};

const VERDICT_EXPLANATION: Record<Assessment["verdict"], string> = {
  ready: "Nothing known blocks implementation: no decision is open and the evidence the agent needed was available. Ready is not approval, and nothing is saved to the ticket unless you approve a proposal.",
  needs_clarification:
    "The agent found a specific decision that the ticket and the sources do not settle, and it will not guess. Answer the open questions below. An answer is recorded in the conversation; it does not approve or save anything.",
  insufficient_evidence:
    "The agent could not reach context it needs to judge this ticket. This is a gap in the available evidence, not a question you have to answer. You can add a comment, for example a decision or a note that access was restored, or re-run the analysis.",
};

const REASONS: Record<Assessment["blocking_reasons"][number], { title: string; text: string }> = {
  missing_required_context: {
    title: "Missing required context",
    text: "Information the assessment depends on could not be found or read, such as a specification the ticket refers to. Searching and finding nothing is not proof that it exists nowhere.",
  },
  open_decision: {
    title: "Unresolved product decision",
    text: "A choice has to be made by a person, and no source or earlier answer makes it. Questions about it are listed below.",
  },
  conflicting_evidence: {
    title: "Conflicting documentation",
    text: "Two sources say incompatible things. The agent cannot tell which one governs this ticket, so it shows both.",
  },
};

/**
 * The verdict, why it was reached, and what kind of problem blocks it. A missing piece of context
 * (the agent cannot assess) is deliberately worded differently from an open decision (the agent
 * can assess, and a person must choose).
 */
export function AssessmentPanel({ client, session, messages }: { client: AgentClient; session: SessionView; messages: Message[] }) {
  const { assessment, ticket } = session;
  if (!assessment) return null;

  const reasons = assessment.blocking_reasons;
  const conflicting = reasons.includes("conflicting_evidence");
  const inQuestions = new Set(assessment.questions.flatMap((q) => q.citation_ids));
  const unattached = assessment.citation_ids.filter((id) => !inQuestions.has(id));
  const decisions = assessment.author_message_ids.map((id) => ({ id, message: messages.find((m) => m.message_id === id) ?? null }));
  const reviewedOther = !!ticket && ticket.version !== assessment.ticket_version;

  return (
    <section aria-labelledby="assessment-heading" className="card">
      <h2 id="assessment-heading">Assessment: {VERDICT_LABEL[assessment.verdict]}</h2>
      <p>{assessment.summary}</p>
      <p className="muted">{VERDICT_EXPLANATION[assessment.verdict]}</p>

      {reviewedOther && (
        <p role="note" className="notice">
          This assessment was made on an earlier version of the ticket than the one shown above.
        </p>
      )}

      {reasons.length > 0 && (
        <>
          <h3>Why this is not ready</h3>
          <ul className="reasons">
            {reasons.map((r) => (
              <li key={r} data-reason={r}>
                <strong>{REASONS[r].title}.</strong> {REASONS[r].text}
              </li>
            ))}
          </ul>
        </>
      )}

      {decisions.length > 0 && (
        <>
          <h3>Your decisions used in this assessment</h3>
          <ul className="decisions">
            {decisions.map(({ id, message }) => (
              <li key={id}>
                {message ? (
                  <>
                    <q className="exact-text">{message.text}</q>{" "}
                    <span className="muted">(your {message.kind === "comment" ? "comment" : "answer"}; it informs the assessment and does not approve a save)</span>
                  </>
                ) : (
                  <span className="muted">A message of yours is used here but is not in the loaded transcript yet.</span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {unattached.length > 0 && (
        <>
          <h3>Evidence behind this assessment</h3>
          <EvidenceGroup client={client} sessionId={session.session_id} citationIds={unattached} conflicting={conflicting} />
        </>
      )}
      {assessment.citation_ids.length === 0 && (
        <p className="muted evidence-empty">
          This assessment cites no documentation. Either the ticket itself settles the facts, or the open decision has no documentary evidence. A missing citation is never filled
          in.
        </p>
      )}
    </section>
  );
}
