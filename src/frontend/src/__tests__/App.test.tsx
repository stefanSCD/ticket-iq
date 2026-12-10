import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";

function openAt(path: string) {
  window.history.replaceState(null, "", path);
}
const commands = () => JSON.parse(window.sessionStorage.getItem("ticketiq.mock.commands") ?? "{}") as Record<string, string>;

beforeEach(() => {
  vi.stubEnv("VITE_API_MODE", "mock");
  window.sessionStorage.clear();
});
afterEach(() => vi.unstubAllEnvs());

/** The first snapshot is `analyzing` with no ticket yet; step the mock backend to the reviewed ticket. */
async function reviewTicket(user: ReturnType<typeof userEvent.setup>) {
  expect(await screen.findByText("Analyzing")).toBeInTheDocument();
  expect(screen.getByText("Loading the ticket…")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /Next snapshot/ }));
  return screen.findByRole("heading", { name: /TN-123: Allow reservation cancellation/ });
}

async function selectTicket(user: ReturnType<typeof userEvent.setup>, key: string) {
  await user.type(await screen.findByLabelText("Ticket key"), key);
  await user.click(screen.getByRole("button", { name: "Open ticket" }));
}

describe("initial loading", () => {
  it("shows a loading state, then the ticket selection form", async () => {
    openAt("/?scenario=refinement");
    render(<App />);
    expect(screen.getByRole("status")).toHaveTextContent("Connecting");
    expect(await screen.findByRole("button", { name: "Open ticket" })).toBeEnabled();
  });

  it("shows an empty state when the user has no projects", async () => {
    openAt("/?scenario=no_projects");
    render(<App />);
    expect(await screen.findByText("No projects available")).toBeInTheDocument();
  });
});

describe("ticket selection", () => {
  it("submits the identifiers, then shows the reviewed ticket fields and version", async () => {
    openAt("/?scenario=refinement");
    const user = userEvent.setup();
    render(<App />);
    await selectTicket(user, "TN-123");
    await reviewTicket(user);

    expect(window.location.pathname).toBe("/sessions/session-001");
    expect(screen.getByText("To Do")).toBeInTheDocument();
    expect(screen.getByText("reservations")).toBeInTheDocument();
    expect(screen.getByText("Add the ability to cancel a reservation.")).toBeInTheDocument();
    expect(screen.getByText(/^snapshot-v1:/)).toBeInTheDocument(); // reviewed ticket version
    expect(Object.values(commands())).toEqual(["project-toolnest-demo|TN-123"]);
  });

  it("works with the keyboard alone", async () => {
    openAt("/?scenario=refinement");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByLabelText("Ticket key");
    await user.tab(); // skip link
    await user.tab(); // scenario select
    await user.tab(); // next snapshot
    await user.tab(); // project
    await user.tab(); // ticket key
    await user.keyboard("TN-123{Enter}");
    expect(await screen.findByRole("heading", { name: "Review session" })).toHaveFocus(); // focus moves to the new page
  });

  it("rejects an empty or oversized key before sending anything", async () => {
    openAt("/?scenario=refinement");
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Open ticket" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a ticket key");
    await user.type(screen.getByLabelText("Ticket key"), "A".repeat(257));
    await user.click(screen.getByRole("button", { name: "Open ticket" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("too long");
    expect(commands()).toEqual({});
    expect(window.location.pathname).toBe("/");
  });

  it("explains an unknown or inaccessible ticket and lets the user fix it", async () => {
    openAt("/?scenario=refinement");
    const user = userEvent.setup();
    render(<App />);
    await selectTicket(user, "MISSING-1");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("not found, or you do not have access");
    expect(alert).toHaveTextContent("Check the key");
    expect(window.location.pathname).toBe("/");
    expect(commands()).toEqual({});
    await user.type(screen.getByLabelText("Ticket key"), "x"); // editing clears the stale message
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("session restoration", () => {
  it("restores the same session after a refresh without starting another analysis", async () => {
    openAt("/?scenario=refinement");
    const user = userEvent.setup();
    const first = render(<App />);
    await selectTicket(user, "TN-123");
    await reviewTicket(user);
    const before = commands();
    first.unmount(); // a refresh: new app instance, same URL and same backend state

    render(<App />);
    expect(await screen.findByRole("heading", { name: /TN-123: Allow reservation cancellation/ })).toBeInTheDocument();
    expect(screen.getByText(/session version 2/)).toBeInTheDocument(); // the backend's state, not a fresh one
    expect(commands()).toEqual(before);
  });

  it("restores the snapshot the backend is at, not the first one", async () => {
    openAt("/?scenario=refinement");
    const user = userEvent.setup();
    const first = render(<App />);
    await selectTicket(user, "TN-123");
    await reviewTicket(user);
    expect(await screen.findByText("Waiting for your answer")).toBeInTheDocument();
    first.unmount();

    render(<App />);
    expect(await screen.findByText("Waiting for your answer")).toBeInTheDocument();
  });

  it("replays an unresolved create command after a refresh instead of starting a duplicate", async () => {
    openAt("/?scenario=refinement");
    window.sessionStorage.setItem(
      "ticketiq.pendingCreate",
      JSON.stringify({ commandId: "cmd-inflight", projectRef: "project-toolnest-demo", ticketSelector: "TN-123" }),
    );
    window.sessionStorage.setItem("ticketiq.mock.commands", JSON.stringify({ "cmd-inflight": "project-toolnest-demo|TN-123" }));
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Review session" })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/sessions/session-001");
    expect(Object.keys(commands())).toEqual(["cmd-inflight"]); // replayed, nothing new created
    expect(window.sessionStorage.getItem("ticketiq.pendingCreate")).toBeNull();
  });

  it("does not reveal whether another session exists", async () => {
    openAt("/sessions/someone-elses-session?scenario=refinement");
    render(<App />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("not found, or you do not have access");
    expect(alert).not.toHaveTextContent("someone-elses-session");
    expect(screen.queryByRole("heading", { name: /TN-123/ })).not.toBeInTheDocument();
    await userEvent.click(within(alert).getByRole("button", { name: "Review a different ticket" }));
    expect(await screen.findByRole("button", { name: "Open ticket" })).toBeInTheDocument();
  });
});

describe("action availability", () => {
  it("shows exactly what the server allows", async () => {
    openAt("/sessions/session-001?scenario=conflicting_evidence");
    render(<App />);
    const items = await screen.findAllByRole("listitem");
    const text = (label: string) => items.find((li) => li.textContent?.startsWith(label))?.textContent;
    expect(text("Send an answer or comment")).toContain("available");
    expect(text("Send an answer or comment")).not.toContain("not available");
    expect(text("Approve and save")).toContain("not available now");
    expect(text("Re-run the analysis")).not.toContain("not available");
  });

  it("offers approval only in the snapshot where the server allows it", async () => {
    openAt("/sessions/session-001?scenario=revision");
    render(<App />);
    await waitFor(() => expect(screen.getAllByRole("listitem").length).toBeGreaterThan(0));
    const approve = screen.getAllByRole("listitem").find((li) => li.textContent?.startsWith("Approve and save"));
    expect(approve).toHaveTextContent(/: available/);
  });
});

describe("expired authentication and errors", () => {
  it("tells the user to sign in again when the session has expired", async () => {
    openAt("/sessions/session-001?scenario=expired_auth");
    render(<App />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your sign-in has expired");
    expect(alert).toHaveTextContent("Sign in again");
    expect(screen.queryByRole("button", { name: "Open ticket" })).not.toBeInTheDocument(); // no mutating controls
  });

  it("shows a retryable service error with a working retry", async () => {
    openAt("/sessions/session-001?scenario=errors");
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("sign-in has expired"); // first fixture: 401
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("could not complete the request"));
  });
});

describe("progress and command retry in the application", () => {
  const sessionReady = async (user: ReturnType<typeof userEvent.setup>, scenario = "refinement") => {
    openAt(`/sessions/session-001?scenario=${scenario}`);
    render(<App />);
    await screen.findByText("Analyzing");
    await user.click(screen.getByRole("button", { name: /Next snapshot/ }));
    await screen.findByText("Waiting for your answer");
  };
  const receipts = () => JSON.parse(window.sessionStorage.getItem("ticketiq.mock.receipts") ?? "{}") as Record<string, unknown>;
  const pending = () => JSON.parse(window.sessionStorage.getItem("ticketiq.pendingCommands") ?? "{}") as Record<string, unknown>;

  it("shows analysis progress while the backend works", async () => {
    openAt("/sessions/session-001?scenario=refinement");
    render(<App />);
    expect(await screen.findByText(/Analysis is running/)).toBeInTheDocument();
  });

  it("enables re-analysis only from the server's flag", async () => {
    openAt("/sessions/session-001?scenario=refinement");
    render(<App />);
    await screen.findByText("Analyzing");
    expect(screen.getByRole("button", { name: "Re-run the analysis" })).toBeDisabled();
  });

  it("stale tab: an action based on an old version is refused, the server state is reloaded, nothing is resent", async () => {
    const user = userEvent.setup();
    await sessionReady(user);
    // Another tab (or the agent) moves the backend on while this tab still shows version 2.
    // The mock keeps its position in sessionStorage; the event poll is idle, so this tab is stale.
    window.sessionStorage.setItem("ticketiq.mock.index.refinement", "2");
    await user.click(screen.getByRole("button", { name: "Re-run the analysis" }));
    expect(await screen.findByText(/changed since you last saw it/)).toBeInTheDocument();
    expect(await screen.findByText("Proposal ready for review")).toBeInTheDocument(); // fresh state loaded
    expect(Object.keys(receipts())).toHaveLength(0); // the refused action was not repeated with the new version
    expect(Object.keys(pending())).toHaveLength(0);
  });

  it("accepts re-analysis once and shows the new state", async () => {
    const user = userEvent.setup();
    await sessionReady(user);
    await user.click(screen.getByRole("button", { name: "Re-run the analysis" }));
    await waitFor(() => expect(Object.keys(receipts())).toHaveLength(1));
    expect(Object.keys(pending())).toHaveLength(0);
  });
});
