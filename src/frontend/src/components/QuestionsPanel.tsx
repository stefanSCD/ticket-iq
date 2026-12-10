import type { AgentClient } from "../api/client";
import type { Message, SessionView } from "../api/generated/contract";
import { buildQuestionModel, type QuestionView } from "../session/questions";
import { EvidenceGroup } from "./Evidence";
import { MessageForm, type CommandApi } from "./MessageForm";

const STATUS_LABEL = { open: "Open", answered: "Answered", superseded: "Superseded" } as const;

/** Why sending is unavailable, from what the server says. The flag itself is the only authority. */
export function sendBlockedReason(session: SessionView): string {
  switch (session.state) {
    case "analyzing":
      return "The agent is working. You can answer again when it has finished.";
    case "saving":
      return "A save is in progress, so the conversation is paused.";
    case "updated":
    case "complete":
      return "This review is finished.";
    default:
      return "Messages are not accepted right now. This session is paused or an operation is unresolved.";
  }
}

function Exact({ message }: { message: Message }) {
  return <q className="exact-text">{message.text}</q>;
}

function QuestionCard({
  q,
  client,
  session,
  command,
  conflicting,
  uncertain,
}: {
  q: QuestionView;
  client: AgentClient;
  session: SessionView;
  command: CommandApi;
  conflicting: boolean;
  uncertain: boolean;
}) {
  const sessionId = session.session_id;
  return (
    <li className="question" data-status={q.status} data-follow-up={q.followUp}>
      <h3 id={`q-${q.id}`}>
        <span className={`badge badge-q-${q.status}`}>{STATUS_LABEL[q.status]}</span>
        {q.followUp && <span className="badge badge-followup">New follow-up</span>} {q.text}
      </h3>

      {q.followUp && (
        <p className="muted">The agent asked this after your earlier answer, to settle what that answer left open.</p>
      )}

      {q.status === "superseded" ? (
        <p className="muted">Replaced by a newer assessment. It can no longer be answered.</p>
      ) : (
        <>
          <h4>Evidence for this question</h4>
          <EvidenceGroup client={client} sessionId={sessionId} citationIds={q.citationIds} conflicting={conflicting} />
        </>
      )}

      {q.answers.length > 0 && (
        <div className="answers">
          <h4>{q.answers.length > 1 ? "Your recorded answers" : "Your recorded answer"}</h4>
          <ul>
            {q.answers.map((a) => (
              <li key={a.message_id}>
                <Exact message={a} />
              </li>
            ))}
          </ul>
          {q.status === "answered" && (
            <p className="muted">Recorded, not necessarily resolved: the agent decides whether it settles the question.</p>
          )}
        </div>
      )}
      {q.status === "answered" && q.answers.length === 0 && (
        <p className="muted">Your answer was recorded but is not in the loaded transcript yet.</p>
      )}

      {q.status === "open" && (
        <MessageForm
          originKey={`answer:${q.id}`}
          sessionVersion={session.version}
          label={`Your answer to: ${q.text}`}
          submitLabel="Send answer"
          help="Sent exactly as written. This records your answer; it does not approve or save anything."
          makeDraft={(text) => ({
            action: "send_message",
            sessionId,
            expectedVersion: session.version,
            message: { kind: "clarification_answer", questionId: q.id, text },
          })}
          command={command}
          allowed={session.actions.can_send_message}
          blockedReason={sendBlockedReason(session)}
          uncertain={uncertain}
        />
      )}
    </li>
  );
}

/** The questions of the current assessment, with their evidence and answer forms, and the ones it replaced. */
export function QuestionsPanel({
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
  const { assessment } = session;
  if (!assessment) return null;
  const { current, superseded } = buildQuestionModel(assessment, messages);
  if (current.length === 0 && superseded.length === 0) return null;
  const conflicting = assessment.blocking_reasons.includes("conflicting_evidence");

  return (
    <section aria-labelledby="questions-heading" className="card">
      <h2 id="questions-heading">Questions</h2>
      {current.length === 0 ? (
        <p className="muted">There are no open questions in the current assessment.</p>
      ) : (
        <ol className="questions">
          {current.map((q) => (
            <QuestionCard key={q.id} q={q} client={client} session={session} command={command} conflicting={conflicting} uncertain={uncertain} />
          ))}
        </ol>
      )}
      {superseded.length > 0 && (
        <details className="superseded">
          <summary>Earlier questions that were replaced ({superseded.length})</summary>
          <ol className="questions">
            {superseded.map((q) => (
              <QuestionCard key={q.id} q={q} client={client} session={session} command={command} conflicting={false} uncertain={uncertain} />
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
