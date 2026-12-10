import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ActionControls } from "../components/ActionControls";
import { ProgressPanel } from "../components/ProgressPanel";
import { loadPendingCommand } from "../session/pendingCommands";
import { apiError, awaiting, FakeBackend, snapshot } from "./helpers";

beforeEach(() => window.sessionStorage.clear());

function setup(be: FakeBackend, over: Partial<Parameters<typeof ActionControls>[0]> = {}) {
  const onSettled = vi.fn();
  const props = { client: be.client, session: be.session, uncertain: false, onSettled, ...over };
  const view = render(<ActionControls {...props} />);
  return { onSettled, view, props };
}
const backend = () => {
  const be = new FakeBackend();
  be.session = { ...awaiting.session, last_event_sequence: 0, last_message_sequence: 0 };
  return be;
};

describe("ActionControls", () => {
  it("follows the backend's action flag", () => {
    const be = backend();
    be.session = { ...be.session, actions: { ...be.session.actions, can_reanalyze: false } };
    setup(be);
    expect(screen.getByRole("button", { name: "Re-run the analysis" })).toBeDisabled();
  });

  it("is disabled while the connection is uncertain", () => {
    setup(backend(), { uncertain: true });
    expect(screen.getByRole("button", { name: "Re-run the analysis" })).toBeDisabled();
    expect(screen.getByText(/paused/)).toBeInTheDocument();
  });

  it("a lost response leaves the command pending; checking again replays the same one", async () => {
    const be = backend();
    be.dropCommandResponse = 1;
    const user = userEvent.setup();
    const { onSettled } = setup(be);
    await user.click(screen.getByRole("button", { name: "Re-run the analysis" }));
    expect(await screen.findByText(/could not confirm/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Re-run the analysis" })).toBeDisabled(); // no second deliberate action
    expect(onSettled).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText(/Request received/)).toBeInTheDocument();
    expect(be.accepted).toHaveLength(1);
    expect(be.receipts.size).toBe(1);
    expect(onSettled).toHaveBeenCalled();
  });

  it("after a refresh the unresolved command is replayed automatically, once", async () => {
    const be = backend();
    be.dropCommandResponse = 1;
    const user = userEvent.setup();
    const first = setup(be);
    await user.click(screen.getByRole("button", { name: "Re-run the analysis" }));
    await screen.findByText(/could not confirm/);
    first.view.unmount(); // refresh: component state gone, sessionStorage stays
    expect(loadPendingCommand(be.session.session_id)).not.toBeNull();

    setup(be);
    await waitFor(() => expect(screen.getByText(/Request received/)).toBeInTheDocument());
    expect(be.accepted).toHaveLength(1);
  });

  it("a stale conflict explains itself, clears the command and asks for fresh server state", async () => {
    const be = backend();
    be.failNext.sendCommand = [apiError(409, "SESSION_VERSION_CONFLICT")];
    const user = userEvent.setup();
    const { onSettled } = setup(be);
    await user.click(screen.getByRole("button", { name: "Re-run the analysis" }));
    expect(await screen.findByText(/changed since you last saw it/)).toBeInTheDocument();
    expect(onSettled).toHaveBeenCalledTimes(1);
    expect(loadPendingCommand(be.session.session_id)).toBeNull();
    expect(be.calls.sendCommand).toBe(1);
  });
});

describe("ProgressPanel", () => {
  const base = awaiting.session;

  it("shows a failed run with its error and the recovery that the server allows", () => {
    const failed = snapshot(awaiting, {
      state: "failed",
      last_error: { code: "DEPENDENCY_UNAVAILABLE", message: "The documentation service did not answer.", retryable: true },
      actions: { ...base.actions, can_reanalyze: true },
    }).session;
    render(<ProgressPanel session={failed} activity={[]} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The run failed. The documentation service did not answer.");
    expect(screen.getByText("Code: DEPENDENCY_UNAVAILABLE")).toBeInTheDocument();
    expect(screen.getByText(/re-run the analysis below/)).toBeInTheDocument();
  });

  it("does not offer recovery that the server does not allow", () => {
    const failed = snapshot(awaiting, { state: "failed", last_error: null, actions: { ...base.actions, can_reanalyze: false } }).session;
    render(<ProgressPanel session={failed} activity={[]} />);
    expect(screen.getByText(/No recovery action is available/)).toBeInTheDocument();
  });

  it("shows an unknown save as being reconciled, not as failed or retryable", () => {
    const s = snapshot(awaiting, {
      state: "blocked",
      save: { approval_id: "a", operation_id: "o", stage: "unknown", expires_at: "2026-11-09T11:00:00Z", verified_update: null, error: null },
    }).session;
    render(<ProgressPanel session={s} activity={[]} />);
    expect(screen.getByText(/do not retry/)).toBeInTheDocument();
  });

  it("lists recent durable events", () => {
    const s = snapshot(awaiting, { state: "analyzing" }).session;
    render(<ProgressPanel session={s} activity={[{ sequence: 3, type: "assessment.changed", sessionVersion: 3, occurredAt: "t" }]} />);
    expect(screen.getByText(/Assessment updated · version 3/)).toBeInTheDocument();
  });
});
