import { render, screen } from "@testing-library/react";
import { AdfView } from "../components/AdfView";
import type { AdfDocument } from "../api/generated/contract";

const doc = (content: object[]): AdfDocument => ({ type: "doc", version: 1, content });
const text = (t: string, marks?: object[]) => ({ type: "text", text: t, ...(marks ? { marks } : {}) });

describe("AdfView", () => {
  it("renders paragraphs, lists and marks", () => {
    const { container } = render(
      <AdfView
        doc={doc([
          { type: "paragraph", content: [text("Hello "), text("bold", [{ type: "strong" }])] },
          { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [text("one")] }] }] },
        ])}
      />,
    );
    expect(container.querySelector("strong")).toHaveTextContent("bold");
    expect(screen.getByRole("listitem")).toHaveTextContent("one");
  });

  it("treats document text as text, never as markup", () => {
    const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    const { container } = render(<AdfView doc={doc([{ type: "paragraph", content: [text(evil)] }])} />);
    expect(container.querySelector("img, script")).toBeNull();
    expect(container).toHaveTextContent(evil);
  });

  it("keeps the text of unknown nodes and ignores link marks", () => {
    const { container } = render(
      <AdfView
        doc={doc([
          { type: "panel", attrs: { panelType: "info" }, content: [{ type: "paragraph", content: [text("inside panel")] }] },
          { type: "paragraph", content: [text("click", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])] },
        ])}
      />,
    );
    expect(container).toHaveTextContent("inside panel");
    expect(container.querySelector("a")).toBeNull();
  });
});
