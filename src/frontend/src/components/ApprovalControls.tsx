import { describeError } from "../api/errorText";
import type { ProposalResponse, SessionView } from "../api/generated/contract";
import type { Approvability } from "../session/proposal";
import type { CommandApi } from "./MessageForm";

/**
 * The one place an approval is sent. It names the exact proposal and ticket, sends only the
 * proposal ID and the session version (the backend loads the immutable proposal itself), and is
 * enabled only for a proposal `assessApprovability` accepts. Answers, comments and revisions
 * never reach this code. The command is persisted with its ID before sending, so a double click,
 * a retry or a refresh replays the same command instead of starting another save.
 */
export function ApprovalControls({
  session,
  response,
  approvability,
  command,
  uncertain,
}: {
  session: SessionView;
  response: ProposalResponse;
  approvability: Approvability;
  command: CommandApi;
  uncertain: boolean;
}) {
  const p = response.proposal;
  const mine = command.origin === "approve";
  const status = command.state;
  const enabled = approvability.approvable && session.current_proposal_id === p.proposal_id && !uncertain && !command.pending && !command.alreadyAccepted(session.version);
  const reason = !approvability.approvable
    ? approvability.checking && approvability.reasons.length === 0
      ? "Checking the sources before approval can be offered."
      : "Approval is not available. The reasons are listed above."
    : uncertain
      ? "Approval is paused until the connection to the server is back."
      : command.pending
        ? "Waiting for an earlier action to be confirmed."
        : null;

  return (
    <section aria-labelledby="approve-heading" className="approval">
      <h3 id="approve-heading">Approve and save</h3>
      <p>
        Approving saves exactly the changes shown above to <strong>{session.ticket?.key ?? session.ticket_selector}</strong> in Jira. You are approving proposal{" "}
        <span className="code">{p.proposal_id}</span>, written {new Date(p.created_at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}. Only this button approves: answers, comments and
        revision requests never do.
      </p>
      <button
        type="button"
        disabled={!enabled}
        aria-describedby={reason ? "approve-reason" : undefined}
        onClick={() => command.run("approve", { action: "approve", sessionId: session.session_id, expectedVersion: session.version, proposalId: p.proposal_id })}
      >
        Approve and save
      </button>
      {reason && (
        <p id="approve-reason" className="muted">
          {reason}
        </p>
      )}
      {mine && status.status === "sending" && <p role="status">Sending your approval…</p>}
      {mine && status.status === "unconfirmed" && (
        <p role="alert">
          We could not confirm that your approval reached the server. It will not be applied twice: checking again repeats the same approval, not a new one.{" "}
          <button type="button" onClick={() => void command.retry()}>
            Check again
          </button>
        </p>
      )}
      {mine && status.status === "rejected" && (
        <p role="alert" className="field-error">
          {describeError(status.error, "approval").message} {describeError(status.error, "approval").hint}
        </p>
      )}
      {mine && status.status === "accepted" && <p role="status">Approval received. The save is queued and nothing has been written yet; the status above shows its progress.</p>}
    </section>
  );
}
