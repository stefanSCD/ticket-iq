import type { Assessment, Message } from "../api/generated/contract";
import { buildQuestionModel } from "../session/questions";

const KIND_LABEL: Record<Message["kind"], string> = {
  clarification_answer: "Answer",
  comment: "Comment",
  revision_request: "Revision request",
  question: "Question",
  assessment: "Assessment",
  proposal_notice: "Proposal notice",
  status: "Status",
};

const time = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });
};

/**
 * The conversation in order, exactly as recorded. It is append-only: a newer assessment can mark
 * an older question as superseded, but it never rewrites what the author wrote. Text is shown as
 * plain text with its line breaks and spacing kept.
 */
export function Transcript({ messages, assessment }: { messages: Message[]; assessment: Assessment | null }) {
  if (messages.length === 0) return null;
  const model = buildQuestionModel(assessment, messages);
  const status = new Map([...model.current, ...model.superseded].map((q) => [q.id, q]));
  const decisions = new Set(assessment?.author_message_ids ?? []);

  return (
    <section aria-labelledby="transcript-heading" className="card">
      <h2 id="transcript-heading">Conversation</h2>
      <p className="muted">Your messages are recorded as written. Writing “approved” or “go ahead” here does not approve a save; only the separate approval action does.</p>
      <ol className="transcript">
        {messages.map((m) => {
          const q = m.kind === "question" && m.question_id ? status.get(m.question_id) : undefined;
          return (
            <li key={m.message_id} className={`msg msg-${m.role}`} data-kind={m.kind}>
              <p className="msg-head">
                <strong>{m.role === "user" ? "You" : "Agent"}</strong> · {KIND_LABEL[m.kind]}
                {q?.status === "superseded" && <span className="badge badge-q-superseded">Superseded</span>}
                {q?.status === "answered" && <span className="badge badge-q-answered">Answered</span>}
                {q?.status === "open" && <span className="badge badge-q-open">{q.followUp ? "New follow-up" : "Open"}</span>}
                {decisions.has(m.message_id) && <span className="badge">Used as a decision</span>}{" "}
                <span className="muted">
                  <time dateTime={m.created_at}>{time(m.created_at)}</time>
                </span>
              </p>
              <p className="exact-text msg-text">{m.text}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
