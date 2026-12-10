import { useId } from "react";
import type { AgentClient } from "../api/client";
import { describeError } from "../api/errorText";
import type { AdfDocument, Message, ProposalResponse, Requirement, SessionView } from "../api/generated/contract";
import { assessApprovability, citationIdsOf, FIELD_LABEL, fieldChanges, resolveSource, type Approvability, type ChangeKind, type FieldChange } from "../session/proposal";
import { unsupportedNodes } from "../session/adf";
import { useCitationOutcomes, type CitationOutcome } from "../session/useCitation";
import { useProposals } from "../session/useProposals";
import { AdfView } from "./AdfView";
import { ApprovalControls } from "./ApprovalControls";
import { CitationCard } from "./Evidence";
import { MessageForm, type CommandApi } from "./MessageForm";
import { LoadingState } from "./StateViews";

const KIND_BADGE: Record<ChangeKind, string> = {
  unchanged: "Unchanged",
  changed: "Changed",
  cleared: "Will be cleared",
  added: "Added",
  no_effect: "Listed, but identical to the original",
};

const STATUS_NOTE: Record<ProposalResponse["status"], string> = {
  current: "Current",
  superseded: "Superseded: replaced by a newer proposal",
  invalidated: "Invalidated: no longer valid",
  approved: "Approved",
  applied: "Saved to the ticket",
};

const SOURCE_LABEL: Partial<Record<Message["kind"], string>> = {
  clarification_answer: "Your answer",
  revision_request: "Your revision request",
  comment: "Your comment",
};

function Value({ value, empty }: { value: string | AdfDocument | null; empty: string }) {
  if (value === null || value === "") return <p className="muted">{empty}</p>;
  if (typeof value === "string") return <p className="exact-text">{value}</p>;
  const missing = unsupportedNodes(value);
  return (
    <>
      <AdfView doc={value} />
      {missing.length > 0 && (
        <p role="note" className="notice">
          Parts of this content cannot be shown here ({missing.join(", ")}). What you see is not the whole field.
        </p>
      )}
    </>
  );
}

function FieldDiff({ change }: { change: FieldChange }) {
  const id = useId();
  const label = FIELD_LABEL[change.field];
  const touched = change.kind !== "unchanged";
  return (
    <section aria-labelledby={id} className={`field-diff field-${change.kind}`} data-field={change.field} data-kind={change.kind}>
      <h3 id={id}>
        {label} <span className={`badge badge-change-${change.kind}`}>{KIND_BADGE[change.kind]}</span>
      </h3>
      {touched ? (
        <div className="diff-sides">
          <div className="diff-original">
            <h4>Original</h4>
            <Value value={change.original} empty="Empty" />
          </div>
          <div className="diff-replacement">
            <h4>Replacement</h4>
            {change.kind === "cleared" ? <p><strong>This field will be cleared.</strong> It will be empty after saving.</p> : <Value value={change.replacement} empty="Empty" />}
          </div>
        </div>
      ) : (
        <details>
          <summary>Shown as it is now (no change proposed)</summary>
          <Value value={change.original} empty="Empty" />
        </details>
      )}
    </section>
  );
}

function SourceItem({
  source,
  messages,
  citations,
  jump,
  numberOf,
}: {
  source: Requirement["sources"][number];
  messages: Message[];
  citations: Record<string, CitationOutcome>;
  jump: (n: number) => void;
  numberOf: (citationId: string) => number;
}) {
  const r = resolveSource(source, messages, citations);
  if (r.kind === "citation") {
    const n = numberOf(r.id);
    return (
      <li data-source="citation">
        <button type="button" className="link" onClick={() => jump(n)}>
          Retrieved source {n}
        </button>
        {r.outcome?.status === "unavailable" && <span className="field-error"> (no longer available)</span>}
        {r.outcome?.status === "error" && <span className="field-error"> (could not be loaded)</span>}
      </li>
    );
  }
  if (!r.message) {
    return (
      <li data-source="author_message" className="field-error">
        A message of yours is cited here but is not in the loaded transcript, so it cannot be checked.
      </li>
    );
  }
  return (
    <li data-source="author_message">
      <span className="badge">{SOURCE_LABEL[r.message.kind] ?? r.message.kind}</span> <q className="exact-text">{r.message.text}</q>{" "}
      <span className="muted">(message {r.message.sequence})</span>
      {!r.valid && <span className="field-error"> This message cannot serve as an author decision.</span>}
    </li>
  );
}

function ProposalView({
  client,
  session,
  response,
  messages,
  citations,
  approvability,
  obsolete,
}: {
  client: AgentClient;
  session: SessionView;
  response: ProposalResponse;
  messages: Message[];
  citations: Record<string, CitationOutcome>;
  approvability: Approvability | null;
  obsolete: boolean;
}) {
  const p = response.proposal;
  const prefix = useId();
  const ids = citationIdsOf(p);
  const numberOf = (id: string) => ids.indexOf(id) + 1;
  const jump = (n: number) => {
    const el = document.getElementById(`${prefix}-src-${n}`);
    el?.focus();
    el?.scrollIntoView?.({ block: "nearest" });
  };
  const changes = fieldChanges(p);

  return (
    <div className={obsolete ? "proposal proposal-obsolete" : "proposal"} data-proposal={p.proposal_id}>
      {obsolete && (
        <p role="note" className="notice">
          <strong>Obsolete.</strong> {STATUS_NOTE[response.status]}. This is kept for the record and cannot be approved.
        </p>
      )}
      <p className="muted">
        Proposal <span className="code">{p.proposal_id}</span> · written {new Date(p.created_at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })} · reviewed ticket version{" "}
        <span className="code">{p.ticket_version}</span>
      </p>

      {approvability && !obsolete && (
        <div className={approvability.approvable ? "approvability ok" : "approvability blocked"} role="status">
          {approvability.approvable ? (
            <p>
              <strong>Eligible for approval.</strong> Everything below is exactly what would be saved. Nothing has been approved or saved yet; approving is a separate, explicit action.
            </p>
          ) : (
            <>
              <p>
                <strong>{approvability.checking && approvability.reasons.length === 0 ? "Checking the sources…" : "Not approvable."}</strong>
              </p>
              {approvability.reasons.length > 0 && (
                <ul>
                  {approvability.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      {changes.map((c) => (
        <FieldDiff key={c.field} change={c} />
      ))}

      <section aria-labelledby={`${prefix}-req`}>
        <h3 id={`${prefix}-req`}>Why each requirement is there</h3>
        <ol className="requirements">
          {p.requirements.map((r) => (
            <li key={r.requirement_id} data-requirement={r.requirement_id}>
              <p>
                <strong>{r.text}</strong>
              </p>
              <p className="muted">Affects: {r.affected_fields.map((f) => FIELD_LABEL[f]).join(", ")}</p>
              <ul className="sources">
                {r.sources.map((s, i) => (
                  <SourceItem key={i} source={s} messages={messages} citations={citations} jump={jump} numberOf={numberOf} />
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>

      {ids.length > 0 && (
        <section aria-labelledby={`${prefix}-srcs`}>
          <h3 id={`${prefix}-srcs`}>Retrieved sources</h3>
          {ids.map((id, i) => (
            <div key={id} id={`${prefix}-src-${i + 1}`} tabIndex={-1} className="source-anchor">
              <CitationCard client={client} sessionId={session.session_id} citationId={id} label={`Source ${i + 1}`} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function revisionBlockedReason(session: SessionView) {
  if (session.state === "analyzing") return "The agent is working on the last change. You can request a revision when it has finished.";
  if (session.state === "saving") return "A save is in progress, so the proposal cannot be revised.";
  return "A revision cannot be requested right now.";
}

/**
 * Exact review of the stored proposal: for every field the original beside the replacement, why
 * each requirement exists (retrieved sources or the author's own stored messages), and a revision
 * request. The proposal is read from the backend, never rebuilt from chat text. Whether it may be
 * presented as approvable is decided by `assessApprovability`, which is stricter than the server's
 * flag. Approving is not done here.
 */
export function ProposalReview({
  client,
  session,
  messages,
  command,
  uncertain,
}: {
  client: AgentClient;
  session: SessionView;
  messages: Message[];
  command: CommandApi;
  uncertain: boolean;
}) {
  const { current, earlier } = useProposals(client, session);
  const currentReady = current?.status === "ready" ? current.response : null;
  const citations = useCitationOutcomes(client, session.session_id, currentReady ? citationIdsOf(currentReady.proposal) : []);

  if (!current && earlier.length === 0) return null;
  const approvability = current ? assessApprovability({ session, proposal: currentReady, messages, citations }) : null;
  const revising = !current && session.state === "analyzing";
  // Once an approval exists the proposal is no longer being reviewed: "Save status" is the authority.
  const stage = session.save?.stage;
  const approved = session.state === "saving" || session.state === "updated" || session.state === "complete" || stage === "queued" || stage === "in_progress" || stage === "reporting_pending" || stage === "unknown" || stage === "succeeded";

  return (
    <section aria-labelledby="proposal-heading" className="card">
      <h2 id="proposal-heading">Proposed changes</h2>

      {revising && (
        <p role="status" className="notice">
          A new proposal is being prepared. The earlier proposal below is obsolete and cannot be approved.
        </p>
      )}
      {!current && !revising && earlier.length > 0 && <p className="muted">There is no current proposal. Earlier proposals are kept below for the record.</p>}

      {current?.status === "loading" && <LoadingState label="Loading the proposal…" />}
      {current?.status === "error" && (
        <p role="alert" className="field-error">
          {describeError(current.error, "general").message} {describeError(current.error, "general").hint} The proposal is not shown, so it cannot be reviewed.
        </p>
      )}
      {currentReady && (
        <>
          <ProposalView client={client} session={session} response={currentReady} messages={messages} citations={citations} approvability={approved ? null : approvability} obsolete={currentReady.status !== "current"} />
          {approved ? (
            <p className="muted">This proposal was approved. What happened to it is shown under "Save status"; it cannot be revised or approved again from here.</p>
          ) : (
            <>
              {session.state === "proposal_ready" && approvability && (
                <ApprovalControls session={session} response={currentReady} approvability={approvability} command={command} uncertain={uncertain} />
              )}
              <h3>Request a revision</h3>
              <MessageForm
                originKey="revision"
                sessionVersion={session.version}
                label="What should change?"
                help="Describe the change in your own words. The agent writes a new proposal and this one becomes obsolete. This does not approve or save anything."
                submitLabel="Request revision"
                makeDraft={(text) => ({
                  action: "request_revision",
                  sessionId: session.session_id,
                  expectedVersion: session.version,
                  proposalId: currentReady.proposal.proposal_id,
                  text,
                })}
                command={command}
                allowed={session.actions.can_request_revision && currentReady.status === "current"}
                blockedReason={revisionBlockedReason(session)}
                uncertain={uncertain}
              />
            </>
          )}
        </>
      )}

      {earlier.length > 0 && (
        <details className="superseded">
          <summary>Earlier proposals, now obsolete ({earlier.length})</summary>
          {earlier.map((r) => (
            <section key={r.proposal.proposal_id} aria-label={`Obsolete proposal ${r.proposal.proposal_id}`}>
              <ProposalView client={client} session={session} response={r} messages={messages} citations={{}} approvability={null} obsolete />
            </section>
          ))}
        </details>
      )}
    </section>
  );
}
