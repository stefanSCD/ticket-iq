import { useEffect, useRef } from "react";
import type { AgentClient } from "../api/client";
import { describeError } from "../api/errorText";
import type { SessionView } from "../api/generated/contract";
import { navigate } from "../router";
import { useSession } from "../session/useSession";
import { useCommandApi } from "../session/useCommandApi";
import { ActionAvailability } from "./ActionAvailability";
import { ActionControlsView } from "./ActionControls";
import { AssessmentPanel } from "./AssessmentPanel";
import { MessageForm } from "./MessageForm";
import { ProposalReview } from "./ProposalReview";
import { SaveStatus } from "./SaveStatus";
import { QuestionsPanel, sendBlockedReason } from "./QuestionsPanel";
import { Transcript } from "./Transcript";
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

const startOver = () => navigate("/");

export function SessionPage({ client, sessionId, reloadKey }: { client: AgentClient; sessionId: string; reloadKey: number }) {
  const { state, messages, refresh, activity } = useSession(client, sessionId, reloadKey);
  const command = useCommandApi(client, sessionId, refresh);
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

      <ProgressPanel session={session} activity={activity} saveShownElsewhere />
      <SaveStatus session={session} command={command} uncertain={!!refreshError} />

      {session.ticket ? (
        <TicketDetails ticket={session.ticket} />
      ) : (
        <LoadingState label="Loading the ticket…" />
      )}

      <AssessmentPanel client={client} session={session} messages={messages} />
      <ProposalReview client={client} session={session} messages={messages} command={command} uncertain={!!refreshError} />
      <QuestionsPanel client={client} session={session} messages={messages} command={command} uncertain={!!refreshError} />
      <Transcript messages={messages} assessment={session.assessment} />

      {session.ticket && (
        <section aria-labelledby="comment-heading" className="card">
          <h2 id="comment-heading">Add a comment</h2>
          <MessageForm
            originKey="comment"
            sessionVersion={session.version}
            label="Comment"
            help="Record a decision or add context in your own words. A comment such as “approved” or “go ahead” is only a message; it never approves a save."
            submitLabel="Send comment"
            makeDraft={(text) => ({
              action: "send_message",
              sessionId: session.session_id,
              expectedVersion: session.version,
              message: { kind: "comment", text },
            })}
            command={command}
            allowed={session.actions.can_send_message}
            blockedReason={sendBlockedReason(session)}
            uncertain={!!refreshError}
          />
        </section>
      )}

      <ActionControlsView command={command} session={session} uncertain={!!refreshError} />
      <ActionAvailability actions={session.actions} />
    </>
  );
}
