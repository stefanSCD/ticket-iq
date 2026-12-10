import { useEffect, useState } from "react";
import { createClient, type AppClient } from "./api";
import type { BootstrapResponse } from "./api/generated/contract";
import { HomePage } from "./components/HomePage";
import { ScenarioBar } from "./components/ScenarioBar";
import { SessionPage } from "./components/SessionPage";
import { EmptyState, ErrorState, LoadingState } from "./components/StateViews";
import { navigate, sessionPath, useRoute } from "./router";

type Boot =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; client: AppClient; data: BootstrapResponse };

const scenarioParam = () => new URLSearchParams(window.location.search).get("scenario");

export function App() {
  const [boot, setBoot] = useState<Boot>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const route = useRoute();

  useEffect(() => {
    let cancelled = false;
    setBoot({ status: "loading" });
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

  const selectScenario = (name: string) => {
    window.history.replaceState(null, "", `/?scenario=${encodeURIComponent(name)}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
    setAttempt((n) => n + 1);
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="header">
        <h1>TicketIQ</h1>
        {boot.status === "ready" && <span className="muted">Signed in as {boot.data.user.display_name}</span>}
      </header>
      {boot.status === "ready" && boot.client.mock && (
        <ScenarioBar
          scenarios={boot.client.mock.scenarios}
          current={boot.client.mock.scenario}
          mock={boot.client.mock}
          onSelect={selectScenario}
          onStep={() => {
            boot.client.mock?.step();
            setReloadKey((n) => n + 1);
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
        {boot.status === "ready" && boot.data.projects.length > 0 && route.name === "home" && (
          <HomePage
            client={boot.client}
            projects={boot.data.projects}
            onLoadScenario={boot.client.mock ? () => navigate(sessionPath(boot.client.mock!.sessionId)) : undefined}
          />
        )}
        {boot.status === "ready" && boot.data.projects.length > 0 && route.name === "session" && (
          <SessionPage client={boot.client} sessionId={route.sessionId} reloadKey={reloadKey} />
        )}
      </main>
    </div>
  );
}
