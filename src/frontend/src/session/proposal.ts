import type { AdfDocument, EditableFields, Message, Proposal, ProposalResponse, ProvenanceSource, SessionView } from "../api/generated/contract";
import { sameValue, unsupportedNodes } from "./adf";
import type { CitationOutcome } from "./useCitation";

export type Field = keyof EditableFields;
export const FIELDS: Field[] = ["title", "description", "acceptance_criteria"];
export const FIELD_LABEL: Record<Field, string> = { title: "Title", description: "Description", acceptance_criteria: "Acceptance criteria" };

export type ChangeKind =
  /** Not in `changes`: stays exactly as it is. */
  | "unchanged"
  | "changed"
  /** The replacement is empty: the field will be cleared. */
  | "cleared"
  /** The field was empty and now has content. */
  | "added"
  /** Named in `changes` but identical to the original: no effect. */
  | "no_effect";

export interface FieldChange {
  field: Field;
  kind: ChangeKind;
  original: string | AdfDocument | null;
  replacement: string | AdfDocument | null;
}

/** What each field was and what it will be, from the stored proposal, never reconstructed from chat text. */
export function fieldChanges(p: Proposal): FieldChange[] {
  return FIELDS.map((field) => {
    const original = p.base[field];
    const touched = Object.prototype.hasOwnProperty.call(p.changes, field);
    const replacement = touched ? (p.changes as Record<string, string | AdfDocument | null>)[field]! : original;
    let kind: ChangeKind = "unchanged";
    if (touched) {
      if (sameValue(original, replacement)) kind = "no_effect";
      else if (replacement === null) kind = "cleared";
      else if (original === null) kind = "added";
      else kind = "changed";
    }
    return { field, kind, original, replacement: replacement ?? null };
  });
}

/** Fields whose `preview` is not `base` with only `changes` replaced, which the contract requires. */
export function previewMismatches(p: Proposal): Field[] {
  return FIELDS.filter((field) => {
    const touched = Object.prototype.hasOwnProperty.call(p.changes, field);
    const expected = touched ? (p.changes as Record<string, unknown>)[field] : p.base[field];
    return !sameValue(p.preview[field], expected);
  });
}

export const AUTHOR_SOURCE_KINDS = new Set<Message["kind"]>(["clarification_answer", "revision_request", "comment"]);

export type ResolvedSource =
  | { kind: "citation"; id: string; outcome: CitationOutcome | null }
  | { kind: "author_message"; id: string; message: Message | null; valid: boolean };

/** Resolves one provenance reference against what the page has loaded. Nothing is assumed. */
export function resolveSource(source: ProvenanceSource, messages: Message[], citations: Record<string, CitationOutcome>): ResolvedSource {
  if (source.kind === "citation") return { kind: "citation", id: source.citation_id, outcome: citations[source.citation_id] ?? null };
  const message = messages.find((m) => m.message_id === source.message_id) ?? null;
  return { kind: "author_message", id: source.message_id, message, valid: !!message && message.role === "user" && AUTHOR_SOURCE_KINDS.has(message.kind) };
}

export const citationIdsOf = (p: Proposal) => [...new Set(p.requirements.flatMap((r) => r.sources.flatMap((s) => (s.kind === "citation" ? [s.citation_id] : []))))];

export interface Approvability {
  approvable: boolean;
  /** Sources are still loading; the answer may change. */
  checking: boolean;
  /** Plain-language reasons the proposal must not be presented as approvable. Empty when approvable. */
  reasons: string[];
}

/**
 * Whether this proposal may be presented as approvable. It is deliberately stricter than the
 * server's `can_approve` flag: the flag is necessary but never sufficient. A partial, non-ready,
 * superseded, unsupported or unverifiable proposal is never shown as approvable, and nothing here
 * approves anything. The approval action itself is separate and always explicit.
 */
export function assessApprovability(input: {
  session: SessionView;
  proposal: ProposalResponse | null;
  messages: Message[];
  citations: Record<string, CitationOutcome>;
}): Approvability {
  const { session, proposal: res, messages, citations } = input;
  if (!res) return { approvable: false, checking: false, reasons: ["The proposal could not be loaded."] };
  const { proposal: p, status } = res;
  const reasons: string[] = [];
  let checking = false;

  if (status !== "current") reasons.push(`This proposal is ${status}, so it can no longer be approved.`);
  if (session.current_proposal_id !== p.proposal_id) reasons.push("This is not the session's current proposal.");
  if (session.state !== "proposal_ready") reasons.push("The session is not waiting for a proposal review.");

  const a = session.assessment;
  if (!a || a.verdict !== "ready") reasons.push("The assessment is not ready, so any proposal is only a draft.");
  else {
    if (a.questions.some((q) => q.state === "open")) reasons.push("Questions are still open.");
    if (a.blocking_reasons.length > 0) reasons.push("The assessment still lists blocking reasons.");
  }
  if (!session.actions.can_approve) reasons.push("The server does not allow approval right now. A save on the same ticket may be in progress or waiting for recovery in another session; this page enables approval again when that is over.");
  if (session.ticket && session.ticket.version !== p.ticket_version) reasons.push("The ticket has changed since this proposal was written.");

  const mismatched = previewMismatches(p);
  if (mismatched.length) reasons.push(`The preview does not match the original plus the changes (${mismatched.map((f) => FIELD_LABEL[f]).join(", ")}).`);

  const unsupported = [...new Set([p.base, p.preview, p.changes as Partial<EditableFields>].flatMap((v) => Object.values(v).flatMap((x) => (x && typeof x === "object" ? unsupportedNodes(x as AdfDocument) : []))))];
  if (unsupported.length) reasons.push(`It contains content this page cannot show faithfully (${unsupported.join(", ")}). You must not approve what you cannot see.`);

  const changes = fieldChanges(p).filter((c) => c.kind !== "unchanged" && c.kind !== "no_effect");
  if (changes.length === 0) reasons.push("This proposal changes nothing.");
  for (const c of changes) {
    if (!p.requirements.some((r) => r.affected_fields.includes(c.field))) reasons.push(`The change to ${FIELD_LABEL[c.field]} has no requirement or source behind it.`);
  }

  for (const r of p.requirements) {
    for (const s of r.sources) {
      const src = resolveSource(s, messages, citations);
      if (src.kind === "citation") {
        if (!src.outcome) checking = true;
        else if (src.outcome.status === "unavailable") reasons.push("A cited source is no longer available.");
        else if (src.outcome.status === "error") reasons.push("A cited source could not be loaded.");
      } else if (!src.message) {
        reasons.push("A requirement relies on a message that is not in the loaded transcript.");
      } else if (!src.valid) {
        reasons.push("A requirement relies on a message that cannot serve as an author decision.");
      }
    }
  }

  const unique = [...new Set(reasons)];
  return { approvable: unique.length === 0 && !checking, checking, reasons: unique };
}
