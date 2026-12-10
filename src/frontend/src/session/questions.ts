import type { Assessment, Message } from "../api/generated/contract";

/**
 * How a question relates to the current assessment.
 * - `open`: waiting for the author.
 * - `answered`: a response was recorded. This does not mean the decision is resolved.
 * - `superseded`: asked earlier, but the current assessment no longer lists it. It cannot take
 *   answers any more; its text and any answers stay in the transcript.
 */
export type QuestionStatus = "open" | "answered" | "superseded";

export interface QuestionView {
  id: string;
  text: string;
  status: QuestionStatus;
  /** An open question the agent asked after the author had already answered something. */
  followUp: boolean;
  citationIds: string[];
  /** The recorded answer the assessment points at (answered questions), when it is in the transcript. */
  answer: Message | null;
  /** Every answer the author recorded for this question, in order (the transcript is append-only). */
  answers: Message[];
}

export interface QuestionModel {
  current: QuestionView[];
  superseded: QuestionView[];
}

/**
 * Combines the assessment's questions with the append-only transcript. The assessment is the only
 * source of what is open now; the transcript supplies the exact answer text and the questions that
 * were replaced by later assessments.
 */
export function buildQuestionModel(assessment: Assessment | null, messages: Message[]): QuestionModel {
  const answersFor = (id: string) => messages.filter((m) => m.role === "user" && m.kind === "clarification_answer" && m.question_id === id);
  const askedAt = (id: string) => messages.find((m) => m.role === "assistant" && m.kind === "question" && m.question_id === id)?.sequence;
  const firstAnswerSeq = Math.min(...messages.filter((m) => m.role === "user" && m.kind === "clarification_answer").map((m) => m.sequence));

  const listed = new Set(assessment?.questions.map((q) => q.question_id));
  const current = (assessment?.questions ?? []).map<QuestionView>((q) => {
    const asked = askedAt(q.question_id);
    const answer = q.answer_message_id ? (messages.find((m) => m.message_id === q.answer_message_id) ?? null) : null;
    const answers = answersFor(q.question_id);
    if (answer && !answers.some((a) => a.message_id === answer.message_id)) answers.push(answer);
    return {
      id: q.question_id,
      text: q.text,
      status: q.state,
      followUp: q.state === "open" && asked !== undefined && asked > firstAnswerSeq,
      citationIds: q.citation_ids,
      answer,
      answers: answers.sort((a, b) => a.sequence - b.sequence),
    };
  });

  const superseded = messages
    .filter((m) => m.role === "assistant" && m.kind === "question" && m.question_id && !listed.has(m.question_id))
    .map<QuestionView>((m) => ({
      id: m.question_id!,
      text: m.text,
      status: "superseded",
      followUp: false,
      citationIds: [],
      answer: null,
      answers: answersFor(m.question_id!),
    }));

  return { current, superseded };
}

/** Unicode code points, the unit the contract uses for message length (1 to 8,000). */
export const codePoints = (text: string) => [...text].length;
export const MAX_MESSAGE_CODE_POINTS = 8000;

/** Whitespace-only text is refused by the backend; so is anything over the limit. The text itself is never altered. */
export function messageProblem(text: string): string | null {
  if (text.trim() === "") return "Write something before sending.";
  if (codePoints(text) > MAX_MESSAGE_CODE_POINTS) return `Keep it under ${MAX_MESSAGE_CODE_POINTS.toLocaleString("en")} characters.`;
  return null;
}
