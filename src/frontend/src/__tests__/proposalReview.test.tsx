import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "../api/errors";
import { createMockClient, type MockClient } from "../api/mock/mockClient";
import { SessionPage } from "../components/SessionPage";
import { AdfView } from "../components/AdfView";

const REFINEMENT_PROPOSAL = 2; // index of the proposal_ready snapshot in the contract's refinement scenario

function show(scenario: string, index = 0): MockClient {
  window.sessionStorage.setItem(`ticketiq.mock.index.${scenario}`, String(index));
  const client = createMockClient(scenario, 0);
  render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
  return client;
}
const field = (name: string) => screen.getByRole("region", { name: new RegExp(`^${name}`) });

beforeEach(() => window.sessionStorage.clear());

describe("exact review", () => {
  it("shows original and replacement for each changed field, and unchanged ones as unchanged", async () => {
    show("refinement", REFINEMENT_PROPOSAL);
    expect(await screen.findByRole("heading", { name: "Proposed changes" })).toBeInTheDocument();
    const desc = await screen.findByRole("region", { name: /^Description/ });
    expect(desc).toHaveAttribute("data-kind", "changed");
    expect(within(desc).getByText("Add the ability to cancel a reservation.")).toBeInTheDocument(); // original
    expect(within(desc).getByText(/email the person who made the reservation\.$/)).toBeInTheDocument(); // replacement
    const criteria = field("Acceptance criteria");
    expect(criteria).toHaveAttribute("data-kind", "added");
    expect(within(criteria).getByText("Empty")).toBeInTheDocument();
    expect(within(criteria).getByText("3. After a successful cancellation, email the person who made the reservation.")).toBeInTheDocument();
    expect(field("Title")).toHaveAttribute("data-kind", "unchanged");
  });

  it("links every requirement to its retrieved source or to the author's exact stored message", async () => {
    show("refinement", REFINEMENT_PROPOSAL);
    const third = await screen.findByText("After successful cancellation, email the person who made the reservation.");
    const item = third.closest("li")!;
    expect(item.querySelector("q")!.textContent).toBe("Yes. Send an email to the person who made the reservation.");
    expect(within(item).getByText("Your answer")).toBeInTheDocument();
    const first = screen.getByText("Reservations that have not been collected can be cancelled.").closest("li")!;
    expect(within(first).getByRole("button", { name: "Retrieved source 1" })).toBeInTheDocument();
    expect(await screen.findByRole("figure", { name: /Source 1/ })).toBeInTheDocument();
  });

  it("a source link moves focus to the cited excerpt (keyboard)", async () => {
    const user = userEvent.setup();
    show("refinement", REFINEMENT_PROPOSAL);
    const first = (await screen.findByText("Reservations that have not been collected can be cancelled.")).closest("li")!;
    await screen.findByRole("figure", { name: /Source 1/ });
    const link = within(first).getByRole("button", { name: "Retrieved source 1" });
    link.focus();
    await user.keyboard("{Enter}");
    expect(document.activeElement).toHaveClass("source-anchor");
    expect(document.activeElement!.querySelector("figure")).not.toBeNull();
  });

  it("presents an eligible proposal as eligible, and says that approving is a separate action", async () => {
    show("refinement", REFINEMENT_PROPOSAL);
    const note = await screen.findByText("Eligible for approval.");
    expect(note.closest("div")).toHaveTextContent("Nothing has been approved or saved yet");
    expect(screen.getByRole("button", { name: "Approve and save" })).toBeEnabled();
  });

  it("shows a citation found by a document read like a search citation", async () => {
    show("document_read_proposal");
    const second = (await screen.findByText("The original booking remains visible after cancellation.", { selector: "strong" })).closest("li")!;
    expect(within(second).getByRole("button", { name: "Retrieved source 2" })).toBeInTheDocument();
    const card = await screen.findByRole("figure", { name: /Source 2/ });
    expect(card).toHaveTextContent("The original booking remains visible after cancellation.");
    expect(card).toHaveTextContent("EX-CANCEL-01");
    expect(await screen.findByText("Eligible for approval.")).toBeInTheDocument();
  });
});

describe("rich text", () => {
  it("keeps headings, lists, tables, code, links, panels and marks, and shows a cleared field and a new title", async () => {
    show("rich_text_proposal");
    const desc = await screen.findByRole("region", { name: /^Description/ });
    const replacement = desc.querySelector(".diff-replacement") as HTMLElement;
    expect(within(replacement).getByRole("heading", { name: "Cancellation" })).toBeInTheDocument();
    expect(replacement.querySelector("strong")).toHaveTextContent("not");
    expect(replacement.querySelector("code")).toHaveTextContent("the cancel action");
    expect(replacement).toHaveTextContent("the policy (https://example.com/policy)"); // the address is kept, as text
    expect(replacement.querySelector("a")).toBeNull();
    expect(within(replacement).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Eligible: reservations not yet collected", "Not eligible: collected reservations", "Open the reservation", "Choose Cancel",
    ]);
    expect(within(replacement).getByRole("table")).toHaveTextContent("Not collected");
    expect(within(replacement).getByRole("group", { name: "note panel" })).toHaveTextContent("Notifications are covered by a separate ticket.");
    expect(replacement.querySelector("pre")).toHaveTextContent("POST /reservations/{id}/cancel");

    const title = field("Title");
    expect(within(title).getByText("Allow reservation cancellation")).toBeInTheDocument();
    expect(within(title).getByText("Allow cancellation of uncollected reservations")).toBeInTheDocument();
    const criteria = field("Acceptance criteria");
    expect(criteria).toHaveAttribute("data-kind", "cleared");
    expect(within(criteria).getByText("Old criteria that the author wants removed.")).toBeInTheDocument();
    expect(within(criteria).getByText(/This field will be cleared/)).toBeInTheDocument();
    expect(await screen.findByText("Eligible for approval.")).toBeInTheDocument();
  });

  it("renders document text as text, never as markup", () => {
    const evil = '<img src=x onerror="alert(1)">';
    const { container } = render(<AdfView doc={{ type: "doc", version: 1, content: [{ type: "paragraph", content: [{ type: "text", text: evil, marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }] }} />);
    expect(container.querySelector("img, a")).toBeNull();
    expect(container).toHaveTextContent(evil);
  });
});

describe("what is never presented as approvable", () => {
  it("content the page cannot show", async () => {
    show("unsupported_proposal");
    expect(await screen.findByText("Not approvable.")).toBeInTheDocument();
    expect(screen.getAllByText(/cannot show faithfully \(mediaSingle, media\)/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Parts of this content cannot be shown here \(mediaSingle, media\)/)).toBeInTheDocument();
    expect(screen.queryByText("Eligible for approval.")).not.toBeInTheDocument();
  });

  it("a draft under an assessment that is not ready", async () => {
    show("non_ready_proposal");
    expect(await screen.findByText("Not approvable.")).toBeInTheDocument();
    expect(screen.getByText("The assessment is not ready, so any proposal is only a draft.")).toBeInTheDocument();
    expect(screen.getByText("The session is not waiting for a proposal review.")).toBeInTheDocument();
    expect(screen.queryByText("Eligible for approval.")).not.toBeInTheDocument();
  });

  it("a proposal whose source cannot be read", async () => {
    const client = createMockClient("refinement", 0);
    window.sessionStorage.setItem("ticketiq.mock.index.refinement", String(REFINEMENT_PROPOSAL));
    client.getCitation = async () => {
      throw new ApiError(404, { code: "NOT_FOUND_OR_INACCESSIBLE", message: "gone", retryable: false });
    };
    render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
    expect(await screen.findByText("Not approvable.")).toBeInTheDocument();
    expect(screen.getByText("A cited source is no longer available.")).toBeInTheDocument();
  });
});

describe("revision", () => {
  it("sends the author's exact words bound to the proposal, and approves nothing", async () => {
    const user = userEvent.setup();
    const client = show("changed_decision");
    const send = vi.spyOn(client, "sendCommand");
    await screen.findByText("Eligible for approval.");
    const box = screen.getByLabelText("What should change?");
    await user.click(box);
    await user.paste("  Use SMS instead of email.\n  Thanks  ");
    await user.click(screen.getByRole("button", { name: "Request revision" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0]).toMatchObject({ action: "request_revision", proposalId: "proposal-001", text: "  Use SMS instead of email.\n  Thanks  ", expectedVersion: 4 });
    expect(send.mock.calls.every(([c]) => c.action !== "approve")).toBe(true);
  });

  it("a revised proposal cites the replacing message, and the earlier one is visibly obsolete", async () => {
    const user = userEvent.setup();
    show("changed_decision");
    await screen.findByText("Eligible for approval.");
    await user.click(screen.getByLabelText("What should change?"));
    await user.paste("Use SMS instead of email for the cancellation notification.");
    await user.click(screen.getByRole("button", { name: "Request revision" }));

    // New proposal: SMS, supported by the revision request, not by the earlier email answer.
    const sms = await screen.findByText("After successful cancellation, send an SMS to the person who made the reservation.");
    const item = sms.closest("li")!;
    expect(item.querySelector("q")!.textContent).toBe("Use SMS instead of email for the cancellation notification.");
    expect(within(item).getByText("Your revision request")).toBeInTheDocument();
    expect(within(item).queryByText("Your answer")).not.toBeInTheDocument();
    const current = document.querySelector('[data-proposal="proposal-002"]') as HTMLElement;
    expect(current).not.toHaveClass("proposal-obsolete");
    expect(within(current).getByRole("region", { name: /^Description/ })).toHaveTextContent("send an SMS to the person who made the reservation.");

    // The previous proposal is kept, marked obsolete and not approvable.
    const earlier = await screen.findByText(/Earlier proposals, now obsolete \(1\)/);
    expect(earlier).toBeInTheDocument();
    const old = document.querySelector('[data-proposal="proposal-001"]') as HTMLElement;
    expect(old).toHaveClass("proposal-obsolete");
    expect(within(old).getByText(/Obsolete\./)).toBeInTheDocument();
    expect(within(old).getByText(/Superseded: replaced by a newer proposal/)).toBeInTheDocument();
    expect(within(old).queryByText("Eligible for approval.")).not.toBeInTheDocument();
    expect(old.querySelector("q")!.textContent).toBe("Yes. Send an email to the person who made the reservation."); // the old decision stays with the old proposal
    expect(screen.getAllByRole("button", { name: "Request revision" })).toHaveLength(1);
  });

  it("while the new proposal is being prepared, the old one is obsolete and cannot be revised again", async () => {
    const client = createMockClient("changed_decision", 0);
    window.sessionStorage.setItem("ticketiq.mock.index.changed_decision", "0");
    const real = client.getSession.bind(client);
    let working = false;
    client.getSession = async (id) => {
      const res = await real(id);
      return working
        ? { ...res, session: { ...res.session, version: 5, state: "analyzing", current_proposal_id: null, actions: { can_send_message: false, can_request_revision: false, can_approve: false, can_revoke: false, can_reanalyze: false } } }
        : res;
    };
    const user = userEvent.setup();
    render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
    await screen.findByText("Eligible for approval.");
    working = true;
    await user.click(screen.getByLabelText("What should change?"));
    await user.paste("Please use SMS.");
    await user.click(screen.getByRole("button", { name: "Request revision" }));
    expect(await screen.findByText(/A new proposal is being prepared/)).toBeInTheDocument();
    expect(screen.queryByText("Eligible for approval.")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("What should change?")).not.toBeInTheDocument();
    const old = document.querySelector('[data-proposal="proposal-001"]') as HTMLElement;
    expect(old).toHaveClass("proposal-obsolete");
    expect(within(old).getByText(/Obsolete\./)).toBeInTheDocument();
  });

  it("is disabled, with the reason, when the server does not allow revisions", async () => {
    const client = createMockClient("refinement", 0);
    window.sessionStorage.setItem("ticketiq.mock.index.refinement", String(REFINEMENT_PROPOSAL));
    const real = client.getSession.bind(client);
    client.getSession = async (id) => {
      const res = await real(id);
      return { ...res, session: { ...res.session, actions: { ...res.session.actions, can_request_revision: false } } };
    };
    render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
    const box = await screen.findByLabelText("What should change?");
    expect(box).toBeDisabled();
    expect(screen.getByRole("button", { name: "Request revision" })).toBeDisabled();
    expect(box).toHaveAccessibleDescription(/cannot be requested right now/);
  });
});
