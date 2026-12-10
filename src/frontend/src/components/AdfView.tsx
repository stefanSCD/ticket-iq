import type { ReactNode } from "react";
import type { AdfDocument } from "../api/generated/contract";

interface Node {
  type?: string;
  text?: string;
  content?: Node[];
  attrs?: { level?: number };
  marks?: { type?: string }[];
}

/**
 * Renders Atlassian Document Format as React elements. Source text is untrusted, so it only
 * ever becomes text content: no HTML parsing, no links, no attributes copied from the document.
 * Unknown nodes still show their text instead of disappearing.
 */
function renderNode(node: Node, key: number): ReactNode {
  const children = (node.content ?? []).map(renderNode);
  switch (node.type) {
    case "text": {
      let out: ReactNode = node.text ?? "";
      for (const m of node.marks ?? []) {
        if (m.type === "strong") out = <strong>{out}</strong>;
        else if (m.type === "em") out = <em>{out}</em>;
        else if (m.type === "code") out = <code>{out}</code>;
      }
      return <span key={key}>{out}</span>;
    }
    case "paragraph":
      return <p key={key}>{children}</p>;
    case "heading": {
      const level = Math.min(Math.max(node.attrs?.level ?? 3, 1), 6);
      const Tag = `h${Math.min(level + 3, 6)}` as "h4" | "h5" | "h6"; // below the page's own headings
      return <Tag key={key}>{children}</Tag>;
    }
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList":
      return <ol key={key}>{children}</ol>;
    case "listItem":
      return <li key={key}>{children}</li>;
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "codeBlock":
      return <pre key={key}>{children}</pre>;
    case "hardBreak":
      return <br key={key} />;
    default:
      return <span key={key}>{children}</span>;
  }
}

export function AdfView({ doc }: { doc: AdfDocument }) {
  return <div className="adf">{(doc.content as Node[]).map(renderNode)}</div>;
}
