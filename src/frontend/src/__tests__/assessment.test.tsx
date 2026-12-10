import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import bundle from "../../../contracts/frontend-agent/examples.json";
import { ApiError } from "../api/errors";
import { createMockClient, type MockClient } from "../api/mock/mockClient";
import { SessionPage } from "../components/SessionPage";

const excerptOf = (idPart: string) =>
  (bundle.examples as { schema: string; payload: { citation?: { citation_id: string; excerpt: string } } }[]).find(
    (e) => e.schema === "CitationResponse" && e.payload.citation?.citation_id.includes(idPart),
  )!.payload.citation!.excerpt;

function show(scenario: string, index = 0): MockClient {
  window.sessionStorage.setItem(`ticketiq.mock.index.${scenario}`, String(index));
  const client = createMockClient(scenario, 0);
  render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
  return client;
}

beforeEach(() => window.sessionStorage.clear());

describe("verdicts", () => {
  it("explains needs_clarification and says an answer does not approve anything", async () => {
    show("refinement", 1);
    expect(await screen.findByRole("heading", { name: "Assessment: Needs clarification" })).toBeInTheDocument();
    expect(screen.getByText(/An answer is recorded in the conversation; it does not approve or save anything/)).toBeInTheDocument();
    expect(screen.getByText("Unresolved product decision.", { exact: false })).toBeInTheDocument();
    expect(screen.queryByText(/Missing required context/)).not.toBeInTheDocument();
  });

  it("explains insufficient_evidence as a gap in context, distinct from an open decision", async () => {
    show("insufficient_evidence");
    expect(await screen.findByRole("heading", { name: "Assessment: Insufficient evidence" })).toBeInTheDocument();
    expect(screen.getByText(/not a question you have to answer/)).toBeInTheDocument();
    expect(screen.getByText(/Missing required context\./)).toBeInTheDocument();
    expect(screen.queryByText(/Unresolved product decision/)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Questions" })).not.toBeInTheDocument();
  });

  it("explains ready as not an approval", async () => {
    window.sessionStorage.setItem("ticketiq.mock.index.refinement", "1");
    const client = createMockClient("refinement", 0);
    const real = client.getSession.bind(client);
    client.getSession = async (id) => {
      const res = await real(id);
      return { ...res, session: { ...res.session, assessment: { ...res.session.assessment!, verdict: "ready", questions: [], blocking_reasons: [] } } };
    };
    render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
    expect(await screen.findByRole("heading", { name: "Assessment: Ready" })).toBeInTheDocument();
    expect(screen.getByText(/Ready is not approval/)).toBeInTheDocument();
    expect(screen.queryByText("Why this is not ready")).not.toBeInTheDocument();
  });
});

describe("evidence", () => {
  it("shows both sides of conflicting documentation with exact excerpts and source details", async () => {
    show("conflicting_evidence");
    expect(await screen.findByText("These sources disagree.")).toBeInTheDocument();
    expect(screen.getByText("Conflicting documentation.", { exact: false })).toBeInTheDocument();
    const left = await screen.findByRole("figure", { name: /Source 1 of 2/ });
    const right = await screen.findByRole("figure", { name: /Source 2 of 2/ });
    expect(left).toHaveTextContent(excerptOf("3218"));
    expect(right).toHaveTextContent("Collected reservations can also be cancelled.");
    expect(right).toHaveTextContent("Conflicting cancellation FAQ");
    expect(right).toHaveTextContent("EX-CANCEL-CONFLICT");
    expect(right).toHaveTextContent("sha256:eeee");
    expect(right).toHaveTextContent("characters 0 to 45");
    expect(right).toHaveTextContent("Verified as available");
  });

  it("shows a citation from a document read the same way as a search citation", async () => {
    const client = createMockClient("document_read", 0);
    const { CitationCard } = await import("../components/Evidence");
    render(<CitationCard client={client} sessionId="session-001" citationId={"citation-v1:598928770581460a54cebd068be3a44d33f4ad27cd04f1db75a4e88fac56d10e"} />);
    expect(await screen.findByText("The original booking remains visible after cancellation.")).toBeInTheDocument();
    expect(screen.getByText("EX-CANCEL-01")).toBeInTheDocument();
  });

  it("says plainly that an empty citation list is not proof of absence, and invents nothing", async () => {
    show("empty_citations");
    expect(await screen.findByRole("heading", { name: "Assessment: Needs clarification" })).toBeInTheDocument();
    expect(screen.getAllByText(/does not prove/).length).toBeGreaterThan(0);
    expect(screen.getByText(/This assessment cites no documentation/)).toBeInTheDocument();
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  });

  it("shows revoked or missing evidence as unavailable, never as an uncited assertion", async () => {
    show("missing_evidence");
    expect(await screen.findByText(/Source unavailable\./)).toBeInTheDocument();
    expect(screen.getByText(/nothing here confirms what the original source says/)).toBeInTheDocument();
    expect(screen.getByText("Missing required context.", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("Unresolved product decision.", { exact: false })).toBeInTheDocument(); // both kinds can coexist
  });

  it("a failed citation read is readable and can be retried", async () => {
    const client = createMockClient("refinement", 0);
    window.sessionStorage.setItem("ticketiq.mock.index.refinement", "1");
    const real = client.getCitation.bind(client);
    const spy = vi.spyOn(client, "getCitation").mockRejectedValueOnce(new ApiError(503, { code: "SERVICE_UNAVAILABLE", message: "x", retryable: true }));
    render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
    const alert = await screen.findByText(/Could not load this source/);
    expect(alert.closest("[role=alert]")).toHaveTextContent("Try again shortly");
    spy.mockImplementation(real);
    await userEvent.click(screen.getByRole("button", { name: "Try loading it again" }));
    expect(await screen.findByRole("figure")).toBeInTheDocument();
  });
});

describe("answers and the transcript", () => {
  it("sends the author's text exactly as typed, with its spaces and line breaks", async () => {
    const user = userEvent.setup();
    const client = show("ambiguous_answer");
    const send = vi.spyOn(client, "sendCommand");
    const box = await screen.findByLabelText(/Your answer to: When a reservation is cancelled/);
    await user.click(box);
    await user.paste("  Maybe.\n  It depends,  I think.  ");
    await user.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0]).toMatchObject({
      action: "send_message",
      message: { kind: "clarification_answer", questionId: "question-001", text: "  Maybe.\n  It depends,  I think.  " },
    });
  });

  it("renders an ambiguous answer, the retained question and a new follow-up, then a superseded set", async () => {
    const user = userEvent.setup();
    const client = show("ambiguous_answer");
    await user.click(await screen.findByLabelText(/Your answer to/));
    await user.paste("whatever");
    await user.click(screen.getByRole("button", { name: "Send answer" }));

    // The backend moved on: answered question kept, a focused follow-up asked.
    const followUp = await screen.findByText(/Your answer depends on who cancels/, { selector: "h3" });
    const items = followUp.closest("li")!;
    expect(items).toHaveAttribute("data-follow-up", "true");
    expect(within(items).getByText("New follow-up")).toBeInTheDocument();
    const answered = document.querySelector('[data-status="answered"]')!;
    expect(within(answered as HTMLElement).getByText(/Recorded, not necessarily resolved/)).toBeInTheDocument();
    expect(answered.querySelector("q")!.textContent).toBe("Maybe.\nIt depends on  who cancels, I think.");

    // The follow-up is answerable; the answered question is not.
    expect(screen.getAllByRole("button", { name: "Send answer" })).toHaveLength(1);

    // The transcript keeps the exact text, line break and double space included.
    const entry = [...document.querySelectorAll(".msg-user .msg-text")].find((p) => p.textContent?.startsWith("Maybe"));
    expect(entry!.textContent).toBe("Maybe.\nIt depends on  who cancels, I think.");
    expect(client.position().index).toBe(1);
  });

  it("shows superseded questions with their answers and refuses new answers to them", async () => {
    show("ambiguous_answer", 2);
    expect(await screen.findByText(/Earlier questions that were replaced \(2\)/)).toBeInTheDocument();
    const old = document.querySelector('[data-status="superseded"]')!;
    expect(within(old as HTMLElement).getByText("Superseded")).toBeInTheDocument();
    expect(within(old as HTMLElement).getByText(/can no longer be answered/)).toBeInTheDocument();
    expect(within(old as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Send answer" })).toHaveLength(1); // only the current question
    const transcriptBadges = within(screen.getByRole("region", { name: "Conversation" })).getAllByText("Superseded");
    expect(transcriptBadges).toHaveLength(2);
  });

  it("records an author decision made in a comment and shows it was used, without approving", async () => {
    const user = userEvent.setup();
    const client = show("author_decision_comment");
    const send = vi.spyOn(client, "sendCommand");
    await user.click(await screen.findByLabelText("Comment"));
    await user.paste("Use SMS instead of email for the cancellation notification.");
    await user.click(screen.getByRole("button", { name: "Send comment" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0]).toMatchObject({ action: "send_message", message: { kind: "comment", text: "Use SMS instead of email for the cancellation notification." } });

    const used = await screen.findByRole("heading", { name: "Your decisions used in this assessment" });
    expect(used.parentElement).toHaveTextContent("Use SMS instead of email for the cancellation notification.");
    expect(used.parentElement).toHaveTextContent("does not approve a save");
    expect(within(screen.getByRole("region", { name: "Conversation" })).getByText("Used as a decision")).toBeInTheDocument();
    expect(send.mock.calls.every(([c]) => c.action !== "approve")).toBe(true);
    await waitFor(() => expect(screen.getByLabelText("Comment")).toHaveValue("")); // cleared after acceptance
  });
});

describe("unavailable actions, errors and keyboard", () => {
  it("disables answering and commenting when the server says messages are not allowed, with the reason", async () => {
    const client = createMockClient("ambiguous_answer", 0);
    const real = client.getSession.bind(client);
    client.getSession = async (id) => {
      const res = await real(id);
      return { ...res, session: { ...res.session, state: "analyzing", actions: { ...res.session.actions, can_send_message: false, can_reanalyze: false } } };
    };
    render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
    const box = await screen.findByLabelText(/Your answer to/);
    expect(box).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send answer" })).toBeDisabled();
    expect(screen.getByLabelText("Comment")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send comment" })).toBeDisabled();
    expect(screen.getAllByText(/The agent is working/).length).toBeGreaterThan(0);
    expect(box).toHaveAccessibleDescription(/The agent is working/);
  });

  it("refuses empty or whitespace-only text with a readable, announced message and sends nothing", async () => {
    const user = userEvent.setup();
    const client = show("ambiguous_answer");
    const send = vi.spyOn(client, "sendCommand");
    const box = await screen.findByLabelText(/Your answer to/);
    await user.click(box);
    await user.paste("   \n ");
    await user.click(screen.getByRole("button", { name: "Send answer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Write something before sending.");
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(box).toHaveAccessibleDescription(/Write something before sending/);
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps the author's text when the backend refuses a stale answer, and explains what happened", async () => {
    const user = userEvent.setup();
    const client = show("ambiguous_answer");
    vi.spyOn(client, "sendCommand").mockRejectedValue(new ApiError(409, { code: "QUESTION_NOT_OPEN", message: "closed", retryable: false }));
    const box = await screen.findByLabelText(/Your answer to/);
    await user.click(box);
    await user.paste("my careful answer");
    await user.click(screen.getByRole("button", { name: "Send answer" }));
    const alert = await screen.findByText(/changed since you last saw it/);
    expect(alert.closest("[role=alert]")).toHaveTextContent("Your text is still here.");
    expect(box).toHaveValue("my careful answer");
  });

  it("an unconfirmed answer is reported once and cannot be sent twice", async () => {
    const user = userEvent.setup();
    const client = show("ambiguous_answer");
    client.dropNextCommandResponse();
    const send = vi.spyOn(client, "sendCommand");
    await user.click(await screen.findByLabelText(/Your answer to/));
    await user.paste("yes");
    await user.click(screen.getByRole("button", { name: "Send answer" }));
    expect(await screen.findByText(/will not be recorded twice/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send answer" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send comment" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[1]![0].commandId).toBe(send.mock.calls[0]![0].commandId);
  });

  it("can be answered with the keyboard alone, and every control has a name", async () => {
    const user = userEvent.setup();
    const client = show("ambiguous_answer");
    const send = vi.spyOn(client, "sendCommand");
    const box = await screen.findByLabelText(/Your answer to/);
    box.focus();
    await user.keyboard("Both.");
    await user.tab();
    expect(screen.getByRole("button", { name: "Send answer" })).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    for (const control of [...document.querySelectorAll("textarea, button, a[href]")]) {
      expect((control as HTMLElement).getAttribute("aria-label") || control.textContent || document.querySelector(`label[for="${control.id}"]`)).toBeTruthy();
    }
  });
});
