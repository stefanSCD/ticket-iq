import type { AgentClient } from "../api/client";
import { describeError } from "../api/errorText";
import type { SessionView } from "../api/generated/contract";
import { useCommandApi } from "../session/useCommandApi";
import type { CommandApi } from "./MessageForm";

/**
 * Buttons for commands that need no further input. Enablement comes only from the backend's action
 * flags, and everything is disabled while a command is unconfirmed or the page cannot reach the
 * server (state uncertain). The status shown here covers this control's own commands, and any
 * unresolved command found after a refresh (whichever control started it).
 */
export function ActionControlsView({ command, session, uncertain }: { command: CommandApi; session: SessionView; uncertain: boolean }) {
  const { state, run, retry, pending, origin } = command;
  const canReanalyze = session.actions.can_reanalyze && !uncertain && !pending && !command.alreadyAccepted(session.version);
  const showStatus = origin === null || origin === "controls";

  return (
    <section aria-labelledby="controls-heading" className="card">
      <h2 id="controls-heading">Actions</h2>
      <button
        type="button"
        disabled={!canReanalyze}
        aria-describedby={uncertain ? "controls-paused" : undefined}
        onClick={() => run("controls", { action: "reanalyze", sessionId: session.session_id, expectedVersion: session.version })}
      >
        Re-run the analysis
      </button>
      {uncertain && (
        <p id="controls-paused" className="muted">
          Actions are paused until the connection to the server is back.
        </p>
      )}
      {showStatus && state.status === "sending" && <p role="status">Sending…</p>}
      {showStatus && state.status === "unconfirmed" && (
        <p role="alert">
          We could not confirm that your last action reached the server. It will not be applied twice.{" "}
          <button type="button" onClick={retry}>
            Check again
          </button>
        </p>
      )}
      {showStatus && state.status === "rejected" && (
        <p role="alert">
          {describeError(state.error, "general").message} {describeError(state.error, "general").hint}
        </p>
      )}
      {showStatus && state.status === "accepted" && <p role="status">Request received. This page shows the result when it is ready.</p>}
    </section>
  );
}

/** Self-contained version: owns its own command runner. */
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
  const command = useCommandApi(client, session.session_id, onSettled);
  return <ActionControlsView command={command} session={session} uncertain={uncertain} />;
}
