import { useCallback, useEffect, useState } from "react";
import { createClient, type AppClient } from "./api";
import type { BootstrapResponse, SessionView } from "./api/generated/contract";
import { ScenarioBar } from "./components/ScenarioBar";
import { SessionSummary } from "./components/SessionSummary";
import { EmptyState, ErrorState, LoadingState } from "./components/StateViews";
import { TicketPicker } from "./components/TicketPicker";

type Boot =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; client: AppClient; data: BootstrapResponse };

type Open =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; session: SessionView };

const scenarioParam = () => new URLSearchParams(window.location.search).get("scenario");

export function App() {
  const [boot, setBoot] = useState<Boot>({ status: "loading" });
  const [open, setOpen] = useState<Open>({ status: "idle" });
  const [attempt, setAttempt] = useState(0);
  const [, rerender] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setBoot({ status: "loading" });
    setOpen({ status: "idle" });
    (async () => {
      try {
        const client = await createClient(scenarioParam());
        const data = await client.bootstrap();
        if (!cancelled) setBoot({ status: "ready", client, data });
      } catch (error) {
        if (!cancelled) setBoot({ status: "error", error });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const load = useCallback(async (client: AppClient, projectRef?: string, ticket?: string) => {
    setOpen({ status: "loading" });
    try {
      let sessionId = "session-001";
      if (projectRef && ticket) sessionId = (await client.createSession(projectRef, ticket)).session_id;
      const { session } = await client.getSession(sessionId);
      setOpen({ status: "ready", session });
    } catch (error) {
      setOpen({ status: "error", error });
    }
  }, []);

  const selectScenario = (name: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set("scenario", name);
    window.history.replaceState(null, "", url);
    setAttempt((n) => n + 1);
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="header">
        <h1>TicketIQ</h1>
        {boot.status === "ready" && <span className="muted">{boot.data.user.display_name}</span>}
      </header>
      {boot.status === "ready" && boot.client.mock && (
        <ScenarioBar
          scenarios={boot.client.mock.scenarios}
          current={boot.client.mock.scenario}
          mock={boot.client.mock}
          onSelect={selectScenario}
          onStep={() => {
            boot.client.mock?.step();
            void load(boot.client);
            rerender((n) => n + 1);
          }}
        />
      )}
      <main id="main" tabIndex={-1}>
        {boot.status === "loading" && <LoadingState label="Connecting…" />}
        {boot.status === "error" && <ErrorState error={boot.error} onRetry={() => setAttempt((n) => n + 1)} />}
        {boot.status === "ready" && boot.data.projects.length === 0 && (
          <EmptyState title="No projects available">
            Your account has no authorized projects. Ask an administrator for access.
          </EmptyState>
        )}
        {boot.status === "ready" && boot.data.projects.length > 0 && (
          <>
            <TicketPicker
              projects={boot.data.projects}
              busy={open.status === "loading"}
              onOpen={(p, t) => void load(boot.client, p, t)}
            />
            {boot.client.mock && open.status === "idle" && (
              <p className="muted">
                Mock mode: open any ticket key, or{" "}
                <button type="button" className="link" onClick={() => void load(boot.client)}>
                  load the scenario session
                </button>
                .
              </p>
            )}
            {open.status === "idle" && !boot.client.mock && (
              <EmptyState title="No ticket selected">Choose a project and enter a ticket key to begin.</EmptyState>
            )}
            {open.status === "loading" && <LoadingState label="Opening ticket…" />}
            {open.status === "error" && <ErrorState error={open.error} onRetry={() => void load(boot.client)} />}
            {open.status === "ready" && <SessionSummary session={open.session} />}
          </>
        )}
      </main>
    </div>
  );
}
