import type { SessionView } from "../api/generated/contract";

const STATE_LABEL: Record<SessionView["state"], string> = {
  analyzing: "Analyzing",
  awaiting_clarification: "Waiting for your answer",
  proposal_ready: "Proposal ready for review",
  saving: "Saving",
  updated: "Ticket updated",
  complete: "Complete",
  blocked: "Blocked",
  failed: "Failed",
};

/** Placeholder read-only view; later tickets replace it with the assessment/proposal screens. */
export function SessionSummary({ session }: { session: SessionView }) {
  const { ticket, assessment } = session;
  return (
    <article aria-labelledby="session-title" className="card">
      <p className="muted">
        {session.project.label} · {session.ticket_selector}
      </p>
      <h2 id="session-title">{ticket ? `${ticket.key}: ${ticket.title}` : "Loading ticket…"}</h2>
      <p>
        <span className={`badge badge-${session.state}`}>{STATE_LABEL[session.state]}</span>
      </p>
      {assessment && (
        <>
          <h3>Assessment: {assessment.verdict.replace(/_/g, " ")}</h3>
          <p>{assessment.summary}</p>
        </>
      )}
      {session.last_error && <p role="alert">{session.last_error.message}</p>}
    </article>
  );
}
