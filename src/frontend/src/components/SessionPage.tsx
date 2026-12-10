import { useEffect, useRef } from "react";
import type { AgentClient } from "../api/client";
import { describeError } from "../api/errorText";
import type { SessionView } from "../api/generated/contract";
import { navigate } from "../router";
import { useSession } from "../session/useSession";
import { ActionAvailability } from "./ActionAvailability";
import { ActionControls } from "./ActionControls";
import { ProgressPanel } from "./ProgressPanel";
import { ErrorState, LoadingState } from "./StateViews";
import { TicketDetails } from "./TicketDetails";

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

const VERDICT_LABEL = {
  ready: "Ready",
  needs_clarification: "Needs clarification",
  insufficient_evidence: "Insufficient evidence",
} as const;

const startOver = () => navigate("/");

export function SessionPage({ client, sessionId, reloadKey }: { client: AgentClient; sessionId: string; reloadKey: number }) {
  const { state, refresh, activity } = useSession(client, sessionId, reloadKey);
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = state.status === "ready";
  useEffect(() => {
    if (ready) heading.current?.focus();
  }, [ready]);

  if (state.status === "loading") return <LoadingState label="Restoring your session…" />;
  if (state.status === "error") {
    return (
      <ErrorState error={state.error} context="session-load" onRetry={refresh}>
        <p>
          <button type="button" className="link" onClick={startOver}>
            Review a different ticket
          </button>
        </p>
      </ErrorState>
    );
  }

  const { session, refreshError } = state;
  const { assessment } = session;
  const refreshText = refreshError ? describeError(refreshError, "session-load") : null;

  return (
    <>
      <p>
        <button type="button" className="link" onClick={startOver}>
          ← Review a different ticket
        </button>
      </p>
      <section aria-labelledby="session-heading" className="card">
        <p className="muted">
          {session.project.label} · {session.ticket_selector}
        </p>
        <h2 id="session-heading" tabIndex={-1} ref={heading}>
          Review session
        </h2>
        <p>
          <span className={`badge badge-${session.state}`}>{STATE_LABEL[session.state]}</span>{" "}
          <span className="muted">session version {session.version}</span>
        </p>
        {session.state === "analyzing" && (
          <p role="status" className="muted">
            The agent is reading the ticket and the project documentation.
          </p>
        )}
        {refreshText && (
          <p role="alert" className="field-error">
            {refreshText.message} {refreshText.hint} Showing the last known state.
          </p>
        )}
      </section>

      <ProgressPanel session={session} activity={activity} />

      {session.ticket ? (
        <TicketDetails ticket={session.ticket} />
      ) : (
        <LoadingState label="Loading the ticket…" />
      )}

      {assessment && (
        <section aria-labelledby="assessment-heading" className="card">
          <h2 id="assessment-heading">Assessment: {VERDICT_LABEL[assessment.verdict]}</h2>
          <p>{assessment.summary}</p>
        </section>
      )}

      <ActionControls client={client} session={session} uncertain={!!refreshError} onSettled={refresh} />
      <ActionAvailability actions={session.actions} />
    </>
  );
}
