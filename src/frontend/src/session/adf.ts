import type { AdfDocument } from "../api/generated/contract";

export interface AdfNode {
  type?: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
  marks?: { type?: string; attrs?: Record<string, unknown> }[];
}

/**
 * Node types the reviewer can show without losing meaning. A proposal containing anything else
 * (media, extensions, expands, ...) cannot be shown faithfully, so it must not be approvable:
 * the author must never approve content they could not see.
 */
export const SUPPORTED_NODES = new Set([
  "paragraph", "heading", "bulletList", "orderedList", "listItem", "blockquote", "codeBlock", "hardBreak", "rule",
  "panel", "table", "tableRow", "tableHeader", "tableCell", "taskList", "taskItem", "text", "mention", "emoji", "status", "inlineCard",
]);

/** Distinct node types in the document that the renderer does not support, in first-seen order. */
export function unsupportedNodes(doc: AdfDocument | null): string[] {
  const found = new Set<string>();
  const walk = (nodes: AdfNode[] | undefined) => {
    for (const n of nodes ?? []) {
      if (!n.type || !SUPPORTED_NODES.has(n.type)) found.add(n.type ?? "(untyped)");
      walk(n.content);
    }
  };
  walk(doc?.content as AdfNode[] | undefined);
  return [...found];
}

/** Structural equality, independent of object key order. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}
export const sameValue = (a: unknown, b: unknown) => canonical(a) === canonical(b);
