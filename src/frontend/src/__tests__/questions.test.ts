import type { Assessment, Message } from "../api/generated/contract";
import { buildQuestionModel, codePoints, messageProblem } from "../session/questions";

const msg = (sequence: number, role: Message["role"], kind: Message["kind"], question_id: string | null, text = `m${sequence}`): Message => ({
  message_id: `m-${sequence}`, sequence, role, kind, text, question_id, created_at: "2026-11-09T10:00:00Z",
});
const assessment = (questions: Assessment["questions"]): Assessment => ({
  verdict: "needs_clarification", summary: "s", ticket_version: "v", questions, citation_ids: [], author_message_ids: [], blocking_reasons: ["open_decision"],
});
const q = (id: string, state: "open" | "answered", answer: string | null = null) =>
  ({ question_id: id, text: `text ${id}`, state, answer_message_id: answer, citation_ids: [] }) as Assessment["questions"][number];

describe("buildQuestionModel", () => {
  it("an open question that nobody has answered yet is not a follow-up", () => {
    const m = buildQuestionModel(assessment([q("q1", "open")]), [msg(1, "assistant", "question", "q1")]);
    expect(m.current[0]).toMatchObject({ status: "open", followUp: false });
    expect(m.superseded).toEqual([]);
  });

  it("a question asked after the author answered something is a new follow-up", () => {
    const messages = [msg(1, "assistant", "question", "q1"), msg(2, "user", "clarification_answer", "q1", "Maybe"), msg(3, "assistant", "question", "q2")];
    const m = buildQuestionModel(assessment([q("q1", "answered", "m-2"), q("q2", "open")]), messages);
    expect(m.current.map((x) => [x.id, x.status, x.followUp])).toEqual([["q1", "answered", false], ["q2", "open", true]]);
    expect(m.current[0]!.answer?.text).toBe("Maybe");
  });

  it("a question the current assessment no longer lists is superseded, with its answers kept", () => {
    const messages = [msg(1, "assistant", "question", "q1"), msg(2, "user", "clarification_answer", "q1", "Maybe"), msg(3, "assistant", "question", "q2")];
    const m = buildQuestionModel(assessment([q("q2", "open")]), messages);
    expect(m.current.map((x) => x.id)).toEqual(["q2"]);
    expect(m.superseded).toHaveLength(1);
    expect(m.superseded[0]).toMatchObject({ id: "q1", status: "superseded", text: "m1" });
    expect(m.superseded[0]!.answers.map((a) => a.text)).toEqual(["Maybe"]);
  });

  it("keeps every answer to the same question, in order, without rewriting them", () => {
    const messages = [msg(1, "assistant", "question", "q1"), msg(2, "user", "clarification_answer", "q1", "first"), msg(3, "user", "clarification_answer", "q1", "second")];
    const m = buildQuestionModel(assessment([q("q1", "answered", "m-3")]), messages);
    expect(m.current[0]!.answers.map((a) => a.text)).toEqual(["first", "second"]);
  });

  it("an answer reference that is not in the loaded transcript yields no answer, not a crash", () => {
    const m = buildQuestionModel(assessment([q("q1", "answered", "m-99")]), []);
    expect(m.current[0]).toMatchObject({ status: "answered", answer: null, answers: [] });
  });

  it("comments are never treated as answers", () => {
    const messages = [msg(1, "assistant", "question", "q1"), msg(2, "user", "comment", null, "Use SMS")];
    expect(buildQuestionModel(assessment([q("q1", "open")]), messages).current[0]!.answers).toEqual([]);
  });

  it("works without an assessment", () => {
    expect(buildQuestionModel(null, [])).toEqual({ current: [], superseded: [] });
  });
});

describe("message validation", () => {
  it("rejects empty and whitespace-only text, and text over 8,000 code points", () => {
    expect(messageProblem("")).toMatch(/Write something/);
    expect(messageProblem(" \n\t ")).toMatch(/Write something/);
    expect(messageProblem("a".repeat(8001))).toMatch(/under/);
    expect(messageProblem("a".repeat(8000))).toBeNull();
  });
  it("counts code points, not UTF-16 units", () => {
    expect(codePoints("😀😀")).toBe(2);
    expect(messageProblem("😀".repeat(8000))).toBeNull();
  });
  it("accepts text with surrounding spaces; it is never trimmed", () => {
    expect(messageProblem("  yes  ")).toBeNull();
  });
});
