import { EXTRA_SCENARIOS, extraFixtures, REVOKED_CITATION } from "../api/mock/extraScenarios";
import { listScenarios } from "../api/mock/mockClient";
import { parseAs } from "../api/validate";
import type { SessionResponse } from "../api/generated/contract";

describe("mock scenarios for the assessment views", () => {
  it.each(extraFixtures.map((f) => [f.name, f] as const))("%s validates against the contract schema", (_name, f) => {
    expect(() => parseAs(f.schema, f.payload)).not.toThrow();
  });

  it("is offered by the scenario picker", () => {
    const names = listScenarios().map((s) => s.name);
    for (const s of EXTRA_SCENARIOS) expect(names).toContain(s);
  });

  it("every question and decision reference resolves inside its own scenario's transcript", () => {
    for (const scenario of EXTRA_SCENARIOS) {
      const messages = extraFixtures
        .filter((f) => f.scenario === scenario && f.schema === "MessagePage")
        .flatMap((f) => (f.payload as { messages: { message_id: string; sequence: number }[] }).messages);
      const ids = new Set(messages.map((m) => m.message_id));
      for (const f of extraFixtures.filter((x) => x.scenario === scenario && x.schema === "SessionResponse")) {
        const { assessment, last_message_sequence } = (f.payload as SessionResponse).session;
        for (const id of [...assessment!.author_message_ids, ...assessment!.questions.flatMap((q) => (q.answer_message_id ? [q.answer_message_id] : []))]) {
          expect(ids.has(id)).toBe(true);
        }
        expect(messages.some((m) => m.sequence === last_message_sequence)).toBe(true);
      }
    }
  });

  it("question citations always belong to the assessment's citation list (as the contract requires)", () => {
    for (const f of extraFixtures.filter((x) => x.schema === "SessionResponse")) {
      const a = (f.payload as SessionResponse).session.assessment!;
      const all = new Set(a.citation_ids);
      for (const q of a.questions) for (const c of q.citation_ids) expect(all.has(c)).toBe(true);
      expect(new Set(a.citation_ids).size).toBe(a.citation_ids.length);
    }
  });

  it("includes an unreadable citation and an empty-citation assessment", () => {
    const sessions = extraFixtures.filter((f) => f.schema === "SessionResponse").map((f) => (f.payload as SessionResponse).session.assessment!);
    expect(sessions.some((a) => a.citation_ids.includes(REVOKED_CITATION))).toBe(true);
    expect(sessions.some((a) => a.citation_ids.length === 0 && a.questions.length > 0)).toBe(true);
  });
});
