import type { SessionView } from "../api/generated/contract";
import type { ActivityItem } from "../session/sync";

const EVENT_LABEL: Record<ActivityItem["type"], string> = {
  "session.changed": "Session updated",
  "message.created": "New message",
  "assessment.changed": "Assessment updated",
  "proposal.created": "Proposal created",
  "approval.changed": "Approval changed",
  "save.changed": "Save progress changed",
};

const BLOCKER_LABEL: Record<string, string> = {
  open_decision: "A decision is still open.",
  conflicting_evidence: "The documentation conflicts with itself.",
  missing_required_context: "Required context is missing.",
};

const STAGE_LABEL: Record<NonNullable<SessionView["save"]>["stage"], string> = {
  queued: "Queued",
  in_progress: "In progress",
  reporting_pending: "Saved in Jira, finishing bookkeeping",
  succeeded: "Succeeded",
  failed: "Failed",
  unknown: "Outcome unknown, being reconciled",
  revoked: "Revoked before saving",
  expired: "Approval expired",
};

/**
 * Progress of the analysis or save, and any failed run. Everything comes from the backend snapshot
 * and its durable events; nothing here is inferred from a pending request.
 */
export function ProgressPanel({ session, activity, saveShownElsewhere = false }: { session: SessionView; activity: ActivityItem[]; saveShownElsewhere?: boolean }) {
  const { state, save, last_error: failure, assessment } = session;
  const working = state === "analyzing" || state === "saving";
  const failed = state === "failed" || state === "blocked" || !!failure || save?.stage === "failed" || save?.stage === "unknown";
  if (!working && !failed && !save && activity.length === 0) return null;

  const blockers = assessment?.blocking_reasons ?? [];
  return (
    <section aria-labelledby="progress-heading" className="card">
      <h2 id="progress-heading">Progress</h2>
      {working && (
        <p role="status" className="muted">
          {state === "analyzing"
            ? "Analysis is running. This page updates by itself."
            : "The change is being saved. Success is shown only once the backend confirms it."}
        </p>
      )}
      {save && !saveShownElsewhere && (
        <p>
          Save: <strong>{STAGE_LABEL[save.stage]}</strong>
          {save.stage === "unknown" && " — do not retry; an operator reconciles this save."}
        </p>
      )}
      {(failure || save?.error) && !(saveShownElsewhere && (save || failure?.code === "EVIDENCE_REFRESH_REQUIRED")) && (
        <div role="alert" className="field-error">
          <p>
            {state === "failed" ? "The run failed. " : ""}
            {(failure ?? save!.error!).message}
          </p>
          <p className="muted code">Code: {(failure ?? save!.error!).code}</p>
        </div>
      )}
      {state === "failed" && !failure && <p role="alert">The run failed. No further detail was reported.</p>}
      {blockers.length > 0 && (
        <ul aria-label="Blocking reasons">
          {blockers.map((b, i) => (
            <li key={i}>{BLOCKER_LABEL[b] ?? b}</li>
          ))}
        </ul>
      )}
      {failed && (
        <p className="muted">
          {session.actions.can_reanalyze
            ? "You can re-run the analysis below."
            : "No recovery action is available right now; this page keeps checking for changes."}
        </p>
      )}
      {activity.length > 0 && (
        <details>
          <summary>Recent activity</summary>
          <ol aria-label="Recent activity" className="muted">
            {activity.slice(-8).map((a) => (
              <li key={a.sequence}>
                {EVENT_LABEL[a.type]} · version {a.sessionVersion}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
