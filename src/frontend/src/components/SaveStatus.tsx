import { useEffect } from "react";
import { describeError } from "../api/errorText";
import type { SessionView } from "../api/generated/contract";
import { changedFieldsText, describeSave, rememberUnresolved, wasUnresolved } from "../session/saveStatus";
import type { CommandApi } from "./MessageForm";

/**
 * What happened to the approved change, from the backend's save summary and nothing else. "Saved"
 * is shown only for a final, confirmed state; a verified update whose audit record is still
 * pending is labeled as not final. The only action offered here is revoking, and only while the
 * server's `can_revoke` flag is on.
 */
export function SaveStatus({ session, command, uncertain }: { session: SessionView; command: CommandApi; uncertain: boolean }) {
  const opId = session.save?.operation_id;
  const unresolvedNow = session.save?.stage === "unknown";
  useEffect(() => {
    if (opId && unresolvedNow) rememberUnresolved(session.session_id, opId);
  }, [session.session_id, opId, unresolvedNow]);

  const view = describeSave(session, !!opId && (unresolvedNow || wasUnresolved(session.session_id, opId)));
  if (!view) return null;

  const { save } = session;
  const canRevoke = !!save && session.actions.can_revoke && !uncertain && !command.pending && !command.alreadyAccepted(session.version);
  const mine = command.origin === "revoke";
  const status = command.state;

  return (
    <section aria-labelledby="save-heading" className={`card save save-${view.tone}`} data-save-kind={view.kind} data-final={view.final}>
      <h2 id="save-heading">Save status</h2>
      <div role="status">
        <p>
          <strong>{view.title}</strong>
        </p>
        {view.body.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>

      {view.verified && (
        <>
          <h3>{view.final ? "Verified in Jira" : "Verified in Jira (not final yet)"}</h3>
          <dl className="facts">
            <dt>Ticket</dt>
            <dd>{view.verified.key}</dd>
            <dt>Fields changed</dt>
            <dd>{changedFieldsText(view.verified)}</dd>
            <dt>New ticket version</dt>
            <dd className="code">{view.verified.version}</dd>
          </dl>
        </>
      )}

      {view.error && (
        <p className="muted">
          Backend message: {view.error.message} <span className="code">({view.error.code})</span>
        </p>
      )}

      {view.frozen && (
        <p role="note" className="notice">
          This session is frozen. Messages, revisions, re-analysis, approval and revocation are disabled until recovery finishes. You can still read everything here. Other sessions can draft changes to
          this ticket, but cannot approve while this save is unresolved.
        </p>
      )}

      {save && (view.kind === "queued" || session.actions.can_revoke) && (
        <div>
          <button
            type="button"
            disabled={!canRevoke}
            aria-describedby="revoke-note"
            onClick={() => command.run("revoke", { action: "revoke", sessionId: session.session_id, expectedVersion: session.version, approvalId: save.approval_id })}
          >
            Revoke approval
          </button>
          <p id="revoke-note" className="muted">
            {session.actions.can_revoke ? "Only possible while the save has not started. If it has, you will be told and the save continues." : "Revoking is not available now."}
          </p>
          {mine && status.status === "sending" && <p role="status">Sending…</p>}
          {mine && status.status === "unconfirmed" && (
            <p role="alert">
              We could not confirm that your revocation reached the server. It will not be applied twice.{" "}
              <button type="button" onClick={() => void command.retry()}>
                Check again
              </button>
            </p>
          )}
          {mine && status.status === "rejected" && (
            <p role="alert" className="field-error">
              {describeError(status.error, "revocation").message} {describeError(status.error, "revocation").hint}
            </p>
          )}
          {mine && status.status === "accepted" && <p role="status">Revocation received. This page shows whether it took effect.</p>}
        </div>
      )}
    </section>
  );
}
