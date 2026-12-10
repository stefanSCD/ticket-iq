import type { ReactNode } from "react";
import type { AdfDocument } from "../api/generated/contract";
import type { AdfNode } from "../session/adf";

const httpUrl = (raw: unknown): string | null => {
  if (typeof raw !== "string") return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
};

/**
 * Renders Atlassian Document Format as React elements. Source text is untrusted, so it only
 * ever becomes text content: no HTML parsing, no clickable links, no attributes copied from the
 * document. A link shows its text and, so nothing meaningful is lost, its address as plain text.
 * Unknown nodes still show their text instead of disappearing (proposal review additionally
 * refuses to treat such content as approvable; see `unsupportedNodes`).
 */
function renderNode(node: AdfNode, key: number): ReactNode {
  const children = (node.content ?? []).map(renderNode);
  switch (node.type) {
    case "text": {
      let out: ReactNode = node.text ?? "";
      for (const m of node.marks ?? []) {
        if (m.type === "strong") out = <strong>{out}</strong>;
        else if (m.type === "em") out = <em>{out}</em>;
        else if (m.type === "code") out = <code>{out}</code>;
        else if (m.type === "strike") out = <s>{out}</s>;
        else if (m.type === "underline") out = <u>{out}</u>;
        else if (m.type === "subsup") out = m.attrs?.type === "sup" ? <sup>{out}</sup> : <sub>{out}</sub>;
        else if (m.type === "link") {
          const href = httpUrl(m.attrs?.href) ?? (typeof m.attrs?.href === "string" ? m.attrs.href : null);
          out = (
            <span className="adf-link">
              {out}
              {href && <span className="muted"> ({href})</span>}
            </span>
          );
        }
      }
      return <span key={key}>{out}</span>;
    }
    case "paragraph":
      return <p key={key}>{children}</p>;
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 3, 1), 6);
      const Tag = `h${Math.min(level + 3, 6)}` as "h4" | "h5" | "h6"; // below the page's own headings
      return <Tag key={key}>{children}</Tag>;
    }
    case "bulletList":
      return <ul key={key}>{children}</ul>;
    case "orderedList":
      return <ol key={key} start={Number(node.attrs?.order) || undefined}>{children}</ol>;
    case "listItem":
      return <li key={key}>{children}</li>;
    case "taskList":
      return <ul key={key} className="adf-tasks">{children}</ul>;
    case "taskItem":
      return (
        <li key={key}>
          <span aria-hidden="true">{node.attrs?.state === "DONE" ? "☑ " : "☐ "}</span>
          <span className="visually-hidden">{node.attrs?.state === "DONE" ? "Done: " : "To do: "}</span>
          {children}
        </li>
      );
    case "blockquote":
      return <blockquote key={key}>{children}</blockquote>;
    case "codeBlock":
      return <pre key={key}>{children}</pre>;
    case "hardBreak":
      return <br key={key} />;
    case "rule":
      return <hr key={key} />;
    case "panel":
      return (
        <div key={key} className="adf-panel" role="group" aria-label={`${String(node.attrs?.panelType ?? "info")} panel`}>
          {children}
        </div>
      );
    case "table":
      return (
        <table key={key} className="adf-table">
          <tbody>{children}</tbody>
        </table>
      );
    case "tableRow":
      return <tr key={key}>{children}</tr>;
    case "tableHeader":
      return <th key={key} scope="col">{children}</th>;
    case "tableCell":
      return <td key={key}>{children}</td>;
    case "mention":
      return <span key={key}>{String(node.attrs?.text ?? "@mention")}</span>;
    case "emoji":
      return <span key={key}>{String(node.attrs?.text ?? node.attrs?.shortName ?? "")}</span>;
    case "status":
      return <span key={key} className="badge">{String(node.attrs?.text ?? "")}</span>;
    case "inlineCard":
      return <span key={key} className="adf-link">{String(node.attrs?.url ?? "")}</span>;
    default:
      return <span key={key}>{children}</span>;
  }
}

export function AdfView({ doc }: { doc: AdfDocument }) {
  return <div className="adf">{(doc.content as AdfNode[]).map(renderNode)}</div>;
}
