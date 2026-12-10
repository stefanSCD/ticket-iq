import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "../api/errors";
import type { ErrorInfo } from "../api/generated/contract";
import { createMockClient, type MockClient } from "../api/mock/mockClient";
import { SessionPage } from "../components/SessionPage";
import { describeSave, rememberUnresolved } from "../session/saveStatus";
import bundle from "../../../contracts/frontend-agent/examples.json";
import type { SessionResponse, SessionView } from "../api/generated/contract";

const PROPOSAL_READY = 2; // the proposal_ready snapshot of the contract's refinement scenario

function show(scenario: string, index = 0): MockClient {
  window.sessionStorage.setItem(`ticketiq.mock.index.${scenario}`, String(index));
  const client = createMockClient(scenario, 0);
  render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
  return client;
}
const saveRegion = () => document.querySelector("section.save") as HTMLElement;
const approveButton = () => screen.getByRole("button", { name: "Approve and save" });
const snapshots = (scenario: string) =>
  (bundle.examples as { scenario?: string; schema: string; payload: SessionResponse }[]).filter((e) => e.scenario === scenario && e.schema === "SessionResponse").map((e) => e.payload.session);

beforeEach(() => window.sessionStorage.clear());

describe("explicit approval", () => {
  it("names the proposal and ticket, and sends only the proposal ID and the session version", async () => {
    const user = userEvent.setup();
    const client = show("refinement", PROPOSAL_READY);
    const send = vi.spyOn(client, "sendCommand");
    await screen.findByText("Eligible for approval.");
    const area = screen.getByRole("region", { name: "Approve and save" });
    expect(area).toHaveTextContent("TN-123");
    expect(area).toHaveTextContent("proposal-001");
    expect(area).toHaveTextContent("answers, comments and revision requests never do");
    await user.click(approveButton());
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0]).toMatchObject({ action: "approve", proposalId: "proposal-001", expectedVersion: 4, sessionId: "session-001" });
    expect(Object.keys(send.mock.calls[0]![0]).sort()).toEqual(["action", "commandId", "expectedVersion", "proposalId", "sessionId"]); // no changes, no approval ID
  });

  it("a double click creates one command, and the queued save is not reported as saved", async () => {
    const user = userEvent.setup();
    const client = show("refinement", PROPOSAL_READY);
    const send = vi.spyOn(client, "sendCommand");
    await screen.findByText("Eligible for approval.");
    await user.dblClick(approveButton());
    await screen.findByText("Approval recorded: save queued");
    expect(send).toHaveBeenCalledTimes(1);
    expect(saveRegion()).toHaveTextContent("Nothing has been written to Jira yet");
    expect(screen.queryByText(/Saved to the ticket/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve and save" })).not.toBeInTheDocument(); // an approved proposal cannot be approved again
    expect(screen.queryByLabelText("What should change?")).not.toBeInTheDocument();
  });

  it("a lost response keeps one command: checking again repeats the same approval, not a new one", async () => {
    const user = userEvent.setup();
    const client = show("refinement", PROPOSAL_READY);
    client.dropNextCommandResponse();
    const send = vi.spyOn(client, "sendCommand");
    await screen.findByText("Eligible for approval.");
    await user.click(approveButton());
    expect(await screen.findByText(/checking again repeats the same approval, not a new one/)).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText("Approval recorded: save queued");
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0].commandId).toBe(send.mock.calls[0]![0].commandId);
    expect(Object.keys(JSON.parse(window.sessionStorage.getItem("ticketiq.mock.receipts")!))).toHaveLength(1);
  });

  it("after a refresh the unresolved approval is replayed once, with its original ID", async () => {
    const user = userEvent.setup();
    const client = show("refinement", PROPOSAL_READY);
    client.dropNextCommandResponse();
    await screen.findByText("Eligible for approval.");
    await user.click(approveButton());
    await screen.findByText(/could not confirm/);
    const firstId = Object.keys(JSON.parse(window.sessionStorage.getItem("ticketiq.mock.receipts")!))[0];
    document.body.innerHTML = "";
    const again = createMockClient("refinement", 0);
    const send = vi.spyOn(again, "sendCommand");
    render(<SessionPage client={again} sessionId="session-001" reloadKey={0} />);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0].commandId).toBe(firstId);
    expect(Object.keys(JSON.parse(window.sessionStorage.getItem("ticketiq.mock.receipts")!))).toHaveLength(1);
  });

  it("answers and comments never approve", async () => {
    const user = userEvent.setup();
    const client = show("refinement", PROPOSAL_READY);
    const send = vi.spyOn(client, "sendCommand");
    await screen.findByText("Eligible for approval.");
    await user.click(screen.getByLabelText("Comment"));
    await user.paste("Approved. Go ahead and save it.");
    await user.click(screen.getByRole("button", { name: "Send comment" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0]).toMatchObject({ action: "send_message", message: { kind: "comment", text: "Approved. Go ahead and save it." } });
    expect(send.mock.calls.some(([c]) => c.action === "approve")).toBe(false);
  });

  it("works with the keyboard alone", async () => {
    const user = userEvent.setup();
    const client = show("refinement", PROPOSAL_READY);
    const send = vi.spyOn(client, "sendCommand");
    await screen.findByText("Eligible for approval.");
    approveButton().focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["SESSION_VERSION_CONFLICT", 409, /session changed after you opened this page, so your approval was not recorded/],
    ["PROPOSAL_STALE", 409, /no longer the current one, so nothing was approved/],
    ["PROPOSAL_NOT_APPROVABLE", 422, /will not accept this proposal for saving.*Nothing was saved/],
    ["TARGET_BLOCKED", 409, /Another save for this ticket is in progress or waiting for recovery/],
    ["INVALID_STATE", 409, /not available in the current state\. Nothing was approved/],
  ] as const)("a %s refusal says what was and was not done, and the page reloads", async (code, status, text) => {
    const user = userEvent.setup();
    const client = show("refinement", PROPOSAL_READY);
    const polled = vi.spyOn(client, "getEvents");
    vi.spyOn(client, "sendCommand").mockRejectedValue(new ApiError(status, { code, message: code, retryable: false } as ErrorInfo));
    await screen.findByText("Eligible for approval.");
    const before = polled.mock.calls.length;
    await user.click(approveButton());
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(text);
    await waitFor(() => expect(polled.mock.calls.length).toBeGreaterThan(before)); // it asks the server for what changed
    expect(approveButton()).toBeEnabled(); // refused for good, so the user may decide again (a new command)
  });
});

describe("approval is never offered when it should not be", () => {
  it("is disabled, with the reason, when the server turned approval off because of a save elsewhere", async () => {
    show("other_session_guard");
    expect(await screen.findByText("Not approvable.")).toBeInTheDocument();
    expect(screen.getByText(/in another session; this page enables approval again when that is over/)).toBeInTheDocument();
    expect(approveButton()).toBeDisabled();
    expect(approveButton()).toHaveAccessibleDescription(/reasons are listed above/);
  });

  it("is not offered for a draft under a non-ready assessment", async () => {
    show("non_ready_proposal");
    await screen.findByText("Not approvable.");
    expect(screen.queryByRole("button", { name: "Approve and save" })).not.toBeInTheDocument();
  });

  it("is disabled for content the page cannot show", async () => {
    show("unsupported_proposal");
    await screen.findByText("Not approvable.");
    expect(approveButton()).toBeDisabled();
  });

  it("is paused while the connection is uncertain", async () => {
    const client = createMockClient("refinement", 0);
    window.sessionStorage.setItem("ticketiq.mock.index.refinement", String(PROPOSAL_READY));
    const real = client.getEvents.bind(client);
    let fail = false;
    client.getEvents = async (id, after, limit) => {
      if (fail) throw new ApiError(0, { code: "NETWORK_ERROR", message: "x", retryable: true });
      return real(id, after, limit);
    };
    render(<SessionPage client={client} sessionId="session-001" reloadKey={0} />);
    await screen.findByText("Eligible for approval.");
    fail = true;
    window.dispatchEvent(new Event("online"));
    await screen.findByText(/Showing the last known state/);
    expect(approveButton()).toBeDisabled();
    expect(approveButton()).toHaveAccessibleDescription(/paused until the connection/);
  });
});

describe("the save lifecycle", () => {
  it("does not claim success while the audit record is pending, then shows the verified result as final", async () => {
    show("refinement", 4);
    expect(await screen.findByText("Jira confirmed the update; finishing the audit record")).toBeInTheDocument();
    expect(saveRegion()).toHaveAttribute("data-final", "false");
    expect(saveRegion()).toHaveTextContent("This is not final yet");
    expect(within(saveRegion()).getByRole("heading", { name: "Verified in Jira (not final yet)" })).toBeInTheDocument();
    expect(screen.queryByText(/Saved to the ticket/)).not.toBeInTheDocument();
  });

  it("shows the verified saved result only for the confirmed final state", async () => {
    show("refinement", 5);
    expect(await screen.findByText("Saved to the ticket")).toBeInTheDocument();
    expect(saveRegion()).toHaveAttribute("data-final", "true");
    expect(within(saveRegion()).getByRole("heading", { name: "Verified in Jira" })).toBeInTheDocument();
    expect(saveRegion()).toHaveTextContent("TN-123");
    expect(saveRegion()).toHaveTextContent("Description, Acceptance criteria");
    expect(saveRegion()).toHaveTextContent("snapshot-v1:bbbb");
  });

  it("an unknown outcome is neither saved nor failed: it freezes the session and offers no retry", async () => {
    show("unknown_outcome");
    expect(await screen.findByText("Outcome unknown: waiting for an operator")).toBeInTheDocument();
    expect(saveRegion()).toHaveTextContent("Do not try again");
    expect(within(saveRegion()).getByRole("note")).toHaveTextContent("This session is frozen");
    expect(screen.queryByRole("button", { name: "Approve and save" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Comment")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send comment" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Re-run the analysis" })).toBeDisabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(); // one explanation, not a second error box
  });

  it("recovery pending, recovered success and recovered non-application are distinct states", async () => {
    show("recovery_success", 0);
    expect(await screen.findByText("Recovery in progress: records are being synchronized")).toBeInTheDocument();
    expect(saveRegion()).toHaveAttribute("data-save-kind", "recovery_pending");
    expect(saveRegion()).toHaveTextContent("no result is shown as final until both have recorded it");
    expect(saveRegion()).not.toHaveTextContent("operator reconciles");
    expect(within(saveRegion()).getByRole("note")).toHaveTextContent("frozen");
  });

  it("a result confirmed after recovery says so; an ordinary one does not", async () => {
    // This tab saw the save unresolved first, as it would while following the page.
    rememberUnresolved("session-001", "save-001");
    const { unmount } = render(<SessionPage client={createMockClient("recovery_success", 0)} sessionId="session-001" reloadKey={0} />);
    unmount();
    window.sessionStorage.setItem("ticketiq.mock.index.recovery_success", "1");
    show("recovery_success", 1);
    expect(await screen.findByText("Saved: confirmed after recovery")).toBeInTheDocument();
    expect(saveRegion()).toHaveAttribute("data-save-kind", "saved_after_recovery");
    expect(saveRegion()).toHaveAttribute("data-final", "true");
    expect(saveRegion()).toHaveTextContent("nothing was saved twice");
  });

  it("recovered non-application requires reanalysis and a new proposal and approval, never a retry", async () => {
    rememberUnresolved("session-001", "save-001");
    show("recovery_not_applied");
    expect(await screen.findByText("Not saved: recovery verified that nothing was written")).toBeInTheDocument();
    expect(saveRegion()).toHaveTextContent("never retried");
    expect(saveRegion()).toHaveTextContent("needs a new proposal and a new, explicit approval");
    expect(screen.queryByRole("button", { name: /Approve and save|retry|Revoke/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Re-run the analysis" })).toBeEnabled();
    expect(screen.queryByText("Proposed changes")).not.toBeInTheDocument(); // the old proposal is gone
  });

  it("a definite failure is shown as not saved, with the same way forward", async () => {
    show("recovery_not_applied");
    expect(await screen.findByText("Not saved")).toBeInTheDocument();
    expect(saveRegion()).toHaveAttribute("data-save-kind", "not_saved");
    expect(saveRegion()).toHaveTextContent("Recovery proved no write occurred");
  });

  it("evidence refresh is its own state, not a save problem or an operator matter", async () => {
    show("evidence_refresh");
    expect(await screen.findByText("Evidence needs another look")).toBeInTheDocument();
    expect(saveRegion()).toHaveAttribute("data-save-kind", "evidence_refresh");
    expect(saveRegion()).toHaveTextContent("not a save problem: nothing was written");
    expect(saveRegion()).not.toHaveTextContent(/operator/);
    expect(screen.getByRole("button", { name: "Re-run the analysis" })).toBeEnabled();
  });
});

describe("revocation", () => {
  it("revokes a queued approval; nothing was written, and approving again is a separate explicit action", async () => {
    const user = userEvent.setup();
    const client = show("revocation_flow");
    const send = vi.spyOn(client, "sendCommand");
    await screen.findByText("Eligible for approval.");
    await user.click(approveButton());
    await screen.findByText("Approval recorded: save queued");
    await user.click(screen.getByRole("button", { name: "Revoke approval" }));
    await screen.findByText("Approval revoked before saving");
    expect(send.mock.calls[1]![0]).toMatchObject({ action: "revoke", approvalId: "approval-001", expectedVersion: 5 });
    expect(saveRegion()).toHaveTextContent("Nothing was written to Jira");
    expect(approveButton()).toBeEnabled();
    expect(send).toHaveBeenCalledTimes(2); // no automatic second approval
  });

  it("does not claim a revocation took effect when the write is already authorized", async () => {
    const user = userEvent.setup();
    show("save_in_progress");
    expect(await screen.findByText("Saving to Jira")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Revoke approval" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("cancelling it is not confirmed. Do not assume it was cancelled");
    expect(screen.getByText("Saving to Jira")).toBeInTheDocument();
    expect(screen.queryByText(/revoked/i)).not.toBeInTheDocument();
  });

  it("offers revoking only when the server allows it", async () => {
    show("refinement", 4); // reporting_pending: can_revoke is false
    await screen.findByText(/finishing the audit record/);
    expect(screen.queryByRole("button", { name: "Revoke approval" })).not.toBeInTheDocument();
  });
});

describe("describeSave", () => {
  const snap = (scenario: string, i: number): SessionView => snapshots(scenario)[i]!;
  const kind = (s: SessionView, unresolved = false) => describeSave(s, unresolved)?.kind;

  it("maps every lifecycle stage to its own state", () => {
    expect(kind(snap("refinement", 3))).toBe("queued");
    expect(kind(snap("refinement", 4))).toBe("reporting_pending");
    expect(kind(snap("refinement", 5))).toBe("saved");
    expect(kind(snap("unknown_outcome", 0))).toBe("unknown_outcome");
    expect(kind(snap("recovery_success", 0))).toBe("recovery_pending");
    expect(kind(snap("recovery_success", 1), true)).toBe("saved_after_recovery");
    expect(kind(snap("recovery_not_applied", 0))).toBe("not_saved");
    expect(kind(snap("recovery_not_applied", 0), true)).toBe("not_applied_after_recovery");
    expect(kind(snap("evidence_refresh", 0))).toBe("evidence_refresh");
    expect(kind(snap("refinement", 2))).toBeUndefined();
  });

  it("only the confirmed final states are final", () => {
    const finals = ["saved", "saved_after_recovery", "not_saved", "not_applied_after_recovery", "revoked", "expired"];
    for (const [s, u] of [[snap("refinement", 3), false], [snap("refinement", 4), false], [snap("unknown_outcome", 0), false], [snap("recovery_success", 0), false]] as const) {
      expect(describeSave(s, u)!.final).toBe(false);
      expect(finals).not.toContain(describeSave(s, u)!.kind);
    }
  });

  it("never says saved for a succeeded save the session has not confirmed as updated", () => {
    const s = { ...snap("refinement", 5), state: "saving" as const };
    expect(describeSave(s, false)).toMatchObject({ kind: "reporting_pending", final: false });
  });

  it("an expired approval says nothing was written", () => {
    const s = { ...snap("refinement", 3), save: { ...snap("refinement", 3).save!, stage: "expired" as const } };
    expect(describeSave(s, false)!.body.join(" ")).toMatch(/nothing was written/);
  });
});
