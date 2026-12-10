import type { AgentClient } from "../api/client";
import { describeError } from "../api/errorText";
import type { SessionView } from "../api/generated/contract";
import { useCommand } from "../session/useCommand";

/**
 * Buttons for commands that need no further input. Enablement comes only from the backend's action
 * flags, and everything is disabled while a command is unconfirmed or the page cannot reach the
 * server (state uncertain). Answer, revision and approval forms arrive with their own tickets and
 * reuse `useCommand`.
 */
export function ActionControls({
  client,
  session,
  uncertain,
  onSettled,
}: {
  client: AgentClient;
  session: SessionView;
  /** True while the last refresh failed: the shown flags may be out of date. */
  uncertain: boolean;
  onSettled: () => void;
}) {
  const { state, run, retry, pending } = useCommand(client, session.session_id, onSettled);
  const canReanalyze = session.actions.can_reanalyze && !uncertain && !pending;

  return (
    <section aria-labelledby="controls-heading" className="card">
      <h2 id="controls-heading">Actions</h2>
      <button
        type="button"
        disabled={!canReanalyze}
        onClick={() => run({ action: "reanalyze", sessionId: session.session_id, expectedVersion: session.version })}
      >
        Re-run the analysis
      </button>
      {uncertain && <p className="muted">Actions are paused until the connection to the server is back.</p>}
      {state.status === "sending" && <p role="status">Sending…</p>}
      {state.status === "unconfirmed" && (
        <p role="alert">
          We could not confirm that your last action reached the server. It will not be applied twice.{" "}
          <button type="button" onClick={retry}>
            Check again
          </button>
        </p>
      )}
      {state.status === "rejected" && (
        <p role="alert">
          {describeError(state.error, "general").message} {describeError(state.error, "general").hint}
        </p>
      )}
      {state.status === "accepted" && <p role="status">Request received. This page shows the result when it is ready.</p>}
    </section>
  );
}
