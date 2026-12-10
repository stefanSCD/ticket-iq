import type { TicketView } from "../api/generated/contract";
import { AdfView } from "./AdfView";

function Criteria({ ticket }: { ticket: TicketView }) {
  if (ticket.acceptance_criteria_state === "unconfigured") {
    return <p className="muted">This project has no acceptance criteria field configured.</p>;
  }
  if (ticket.acceptance_criteria_state === "unavailable") {
    return <p className="muted">The acceptance criteria could not be read from the ticket.</p>;
  }
  return ticket.acceptance_criteria ? (
    <AdfView doc={ticket.acceptance_criteria} />
  ) : (
    <p className="muted">Not specified.</p>
  );
}

/** The ticket exactly as the agent reviewed it, including the version the review is bound to. */
export function TicketDetails({ ticket }: { ticket: TicketView }) {
  const updated = new Date(ticket.updated_at);
  return (
    <section aria-labelledby="ticket-heading" className="card">
      <h2 id="ticket-heading">
        {ticket.key}: {ticket.title}
      </h2>
      <dl className="facts">
        <dt>Status</dt>
        <dd>{ticket.status.name}</dd>
        <dt>Labels</dt>
        <dd>{ticket.label.length ? ticket.label.join(", ") : "None"}</dd>
        <dt>Last updated</dt>
        <dd>
          <time dateTime={ticket.updated_at}>{Number.isNaN(updated.getTime()) ? ticket.updated_at : updated.toLocaleString()}</time>
        </dd>
        <dt>Reviewed version</dt>
        <dd className="code" title="Opaque version identifier of the ticket snapshot this review is based on">
          {ticket.version}
        </dd>
      </dl>
      <h3>Description</h3>
      {ticket.description ? <AdfView doc={ticket.description} /> : <p className="muted">Not specified.</p>}
      <h3>Acceptance criteria</h3>
      <Criteria ticket={ticket} />
    </section>
  );
}
