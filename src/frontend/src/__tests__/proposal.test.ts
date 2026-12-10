import bundle from "../../../contracts/frontend-agent/examples.json";
import type { EditableFields, Message, ProposalResponse, SessionResponse, SessionView } from "../api/generated/contract";
import { unsupportedNodes } from "../session/adf";
import { assessApprovability, fieldChanges, previewMismatches } from "../session/proposal";
import type { CitationOutcome } from "../session/useCitation";

type Ex = { scenario?: string; schema: string; payload: unknown; route?: string };
const all = bundle.examples as Ex[];
const proposalOf = (id: string) => structuredClone(all.find((e) => e.schema === "ProposalResponse" && e.route?.endsWith(`/${id}`))!.payload as ProposalResponse);
const sessionWith = (id: string) =>
  structuredClone(all.find((e) => e.schema === "SessionResponse" && (e.payload as SessionResponse).session.current_proposal_id === id && (e.payload as SessionResponse).session.state === "proposal_ready")!.payload as SessionResponse).session;

const doc = (t: string) => ({ type: "doc" as const, version: 1 as const, content: [{ type: "paragraph", content: [{ type: "text", text: t }] }] });
const msg = (id: string, role: Message["role"], kind: Message["kind"]): Message => ({ message_id: id, sequence: 1, role, kind, text: "t", question_id: null, created_at: "2026-11-09T10:00:00Z" });
const answer = msg("message-answer-001", "user", "clarification_answer");
const rule = "citation-v1:3218d96d9c641973220551237c48b2deec98774d89067bff73f0edb52ffaeecf";
const okCitations: Record<string, CitationOutcome> = { [rule]: { status: "unavailable" } };

const check = (session: SessionView, proposal: ProposalResponse | null, messages: Message[] = [answer], citations: Record<string, CitationOutcome> = {}) =>
  assessApprovability({ session, proposal, messages, citations: { ...citationsReady(), ...citations } });
function citationsReady(): Record<string, CitationOutcome> {
  const c = all.find((e) => e.schema === "CitationResponse" && JSON.stringify(e.payload).includes(rule))!.payload as { citation: never };
  return { [rule]: { status: "ready", citation: c.citation } };
}

describe("fieldChanges", () => {
  it("shows original and replacement for every changed field and leaves the rest unchanged", () => {
    const p = proposalOf("proposal-001").proposal;
    const byField = Object.fromEntries(fieldChanges(p).map((c) => [c.field, c]));
    expect(byField.title!.kind).toBe("unchanged");
    expect(byField.description!.kind).toBe("changed");
    expect(byField.description!.original).toEqual(p.base.description);
    expect(byField.description!.replacement).toEqual(p.preview.description);
    expect(byField.acceptance_criteria!.kind).toBe("added"); // the ticket had none
  });

  it("tells a cleared field from an unchanged one, and notices a change that changes nothing", () => {
    const p = proposalOf("proposal-001").proposal;
    const base: EditableFields = { title: "T", description: doc("old"), acceptance_criteria: doc("keep") };
    const cleared = { ...p, base, changes: { description: null, acceptance_criteria: doc("keep"), title: "T2" }, preview: { title: "T2", description: null, acceptance_criteria: doc("keep") } };
    const kinds = Object.fromEntries(fieldChanges(cleared).map((c) => [c.field, c.kind]));
    expect(kinds).toEqual({ title: "changed", description: "cleared", acceptance_criteria: "no_effect" });
  });

  it("compares documents regardless of key order", () => {
    const p = proposalOf("proposal-001").proposal;
    const a = { type: "doc" as const, version: 1 as const, content: [{ type: "text", text: "x", marks: [] }] };
    const reordered = JSON.parse('{"content":[{"marks":[],"text":"x","type":"text"}],"version":1,"type":"doc"}');
    const q = { ...p, base: { ...p.base, description: a }, changes: { description: reordered }, preview: { ...p.preview, description: reordered } };
    expect(fieldChanges(q).find((c) => c.field === "description")!.kind).toBe("no_effect");
  });
});

describe("previewMismatches", () => {
  it("accepts the contract's proposals and flags a preview that differs from base plus changes", () => {
    const p = proposalOf("proposal-002").proposal;
    expect(previewMismatches(p)).toEqual([]);
    expect(previewMismatches({ ...p, preview: { ...p.preview, title: "Something else" } })).toEqual(["title"]);
    expect(previewMismatches({ ...p, preview: { ...p.preview, description: doc("not the change") } })).toEqual(["description"]);
  });
});

describe("unsupportedNodes", () => {
  it("names node types the page cannot show, anywhere in the tree", () => {
    const d = { type: "doc" as const, version: 1 as const, content: [{ type: "paragraph", content: [{ type: "text", text: "ok" }] }, { type: "bulletList", content: [{ type: "listItem", content: [{ type: "mediaSingle" }] }] }, { type: "extension" }] };
    expect(unsupportedNodes(d)).toEqual(["mediaSingle", "extension"]);
    expect(unsupportedNodes(null)).toEqual([]);
    expect(unsupportedNodes(proposalOf("proposal-001").proposal.preview.description)).toEqual([]);
  });
});

describe("assessApprovability", () => {
  it("accepts a current, ready, fully grounded proposal", () => {
    const r = check(sessionWith("proposal-001"), proposalOf("proposal-001"));
    expect(r).toEqual({ approvable: true, checking: false, reasons: [] });
  });

  it("waits for sources to load instead of guessing", () => {
    const r = assessApprovability({ session: sessionWith("proposal-001"), proposal: proposalOf("proposal-001"), messages: [answer], citations: {} });
    expect(r).toMatchObject({ approvable: false, checking: true });
  });

  it("never trusts the server flag alone", () => {
    const s = sessionWith("proposal-001");
    expect(check({ ...s, actions: { ...s.actions, can_approve: false } }, proposalOf("proposal-001")).reasons.join(" ")).toMatch(/The server does not allow approval right now/);
    expect(check({ ...s, assessment: { ...s.assessment!, verdict: "needs_clarification" } }, proposalOf("proposal-001")).reasons.join(" ")).toMatch(/not ready/);
    const open = { ...s.assessment!, questions: [{ question_id: "q", text: "t", state: "open", answer_message_id: null, citation_ids: [] }] } as never;
    expect(check({ ...s, assessment: open }, proposalOf("proposal-001")).reasons).toContain("Questions are still open.");
    expect(check({ ...s, assessment: { ...s.assessment!, blocking_reasons: ["open_decision"] } }, proposalOf("proposal-001")).reasons).toContain("The assessment still lists blocking reasons.");
    expect(check({ ...s, state: "analyzing" }, proposalOf("proposal-001")).approvable).toBe(false);
  });

  it("refuses a superseded proposal, one that is not the session's current one, and a changed ticket", () => {
    const s = sessionWith("proposal-001");
    expect(check(s, { ...proposalOf("proposal-001"), status: "superseded" }).reasons[0]).toMatch(/superseded/);
    expect(check({ ...s, current_proposal_id: "proposal-002" }, proposalOf("proposal-001")).reasons).toContain("This is not the session's current proposal.");
    expect(check({ ...s, ticket: { ...s.ticket!, version: "snapshot-v1:other" } }, proposalOf("proposal-001")).reasons).toContain("The ticket has changed since this proposal was written.");
  });

  it("refuses a preview that is not the original plus the changes, and content it cannot show", () => {
    const s = sessionWith("proposal-001");
    const p = proposalOf("proposal-001");
    expect(check(s, { ...p, proposal: { ...p.proposal, preview: { ...p.proposal.preview, title: "Different" } } }).reasons.join(" ")).toMatch(/preview does not match/);
    const media = { type: "doc" as const, version: 1 as const, content: [{ type: "mediaSingle" }] };
    const q = { ...p, proposal: { ...p.proposal, changes: { description: media }, preview: { ...p.proposal.preview, description: media } } };
    expect(check(s, q).reasons.join(" ")).toMatch(/cannot show faithfully \(mediaSingle\)/);
  });

  it("refuses a proposal that changes nothing, or a change with no requirement behind it", () => {
    const s = sessionWith("proposal-001");
    const p = proposalOf("proposal-001");
    expect(check(s, { ...p, proposal: { ...p.proposal, changes: {}, preview: p.proposal.base } }).reasons).toContain("This proposal changes nothing.");
    const noReq = { ...p, proposal: { ...p.proposal, requirements: [{ ...p.proposal.requirements[0], affected_fields: ["title"] }] } } as ProposalResponse;
    expect(check(s, noReq).reasons.join(" ")).toMatch(/has no requirement or source/);
  });

  it("refuses unresolvable or invalid provenance", () => {
    const s = sessionWith("proposal-001");
    const p = proposalOf("proposal-001");
    expect(check(s, p, [answer], { [rule]: okCitations[rule]! }).reasons).toContain("A cited source is no longer available.");
    expect(check(s, p, []).reasons).toContain("A requirement relies on a message that is not in the loaded transcript.");
    expect(check(s, p, [msg("message-answer-001", "assistant", "question")]).reasons).toContain("A requirement relies on a message that cannot serve as an author decision.");
    expect(check(s, p, [msg("message-answer-001", "user", "status")]).reasons).toContain("A requirement relies on a message that cannot serve as an author decision.");
    for (const kind of ["clarification_answer", "revision_request", "comment"] as const) expect(check(s, p, [msg("message-answer-001", "user", kind)]).approvable).toBe(true);
  });
});
