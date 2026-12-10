import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { App } from "../App";

function openScenario(name: string) {
  window.history.replaceState(null, "", `/?scenario=${name}`);
}

beforeEach(() => vi.stubEnv("VITE_API_MODE", "mock"));
afterEach(() => vi.unstubAllEnvs());

describe("application shell (mock mode)", () => {
  it("shows a loading state, then the ticket picker", async () => {
    openScenario("refinement");
    render(<App />);
    expect(screen.getByRole("status")).toHaveTextContent("Connecting");
    expect(await screen.findByRole("button", { name: "Open ticket" })).toBeDisabled();
  });

  it("loads a named scenario session without any running service", async () => {
    openScenario("conflicting_evidence");
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "load the scenario session" }));
    expect(await screen.findByRole("article")).toHaveTextContent(/needs clarification/i);
  });

  it("opens a ticket by key with the keyboard only", async () => {
    openScenario("refinement");
    const user = userEvent.setup();
    render(<App />);
    await screen.findByLabelText("Ticket key");
    await user.tab(); // skip link
    await user.tab(); // scenario select
    await user.tab(); // next snapshot
    await user.tab(); // project
    await user.tab(); // ticket key
    await user.keyboard("TN-123{Enter}");
    expect(await screen.findByRole("article")).toBeInTheDocument();
  });

  it("shows an empty state when the user has no projects", async () => {
    openScenario("no_projects");
    render(<App />);
    expect(await screen.findByText("No projects available")).toBeInTheDocument();
  });

  it("shows an error state with a working retry", async () => {
    openScenario("errors");
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "load the scenario session" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/authentication|session|sign/i);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/unavailable|try|moment|service/i));
  });
});
