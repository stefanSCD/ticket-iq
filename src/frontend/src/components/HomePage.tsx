import { useEffect, useRef, useState } from "react";
import type { AgentClient } from "../api/client";
import { describeError } from "../api/errorText";
import { ApiError } from "../api/errors";
import type { ProjectOption } from "../api/generated/contract";
import { navigate, sessionPath } from "../router";
import { createOrResume, InvalidSelection, resumePending } from "../session/createSession";
import { LoadingState } from "./StateViews";
import { TicketPicker } from "./TicketPicker";

type Failure = { message: string; hint?: string };

function toFailure(e: unknown): Failure {
  if (e instanceof InvalidSelection) return { message: e.message };
  return describeError(e, "ticket-selection");
}

export function HomePage({ client, projects, onLoadScenario }: {
  client: AgentClient;
  projects: ProjectOption[];
  /** Mock mode only: open the scenario's own session directly. */
  onLoadScenario?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [resuming, setResuming] = useState(false);
  const [error, setError] = useState<Failure | null>(null);
  const resumed = useRef(false);

  // After a refresh mid-request, replay the same command instead of starting a second analysis.
  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    const pending = resumePending(client);
    if (!pending) return;
    setResuming(true);
    pending
      .then((r) => navigate(sessionPath(r.session_id), { replace: true }))
      .catch((e) => setError(toFailure(e)))
      .finally(() => setResuming(false));
  }, [client]);

  const open = async (projectRef: string, ticket: string) => {
    setBusy(true);
    setError(null);
    try {
      const receipt = await createOrResume(client, projectRef, ticket);
      navigate(sessionPath(receipt.session_id));
    } catch (e) {
      const failure = toFailure(e);
      // The unresolved command is kept, so trying again replays it rather than starting a second analysis.
      const note = e instanceof ApiError && e.retryable ? "Trying again will not start a second analysis." : "";
      setError({ message: failure.message, hint: [failure.hint, note].filter(Boolean).join(" ") || undefined });
    } finally {
      setBusy(false);
    }
  };

  if (resuming) return <LoadingState label="Resuming your earlier request…" />;

  return (
    <>
      <TicketPicker projects={projects} busy={busy} error={error} onOpen={open} onEdit={() => setError(null)} />
      {onLoadScenario ? (
        <p className="muted">
          Mock mode: open any ticket key (keys starting with MISSING- are reported as not found), or{" "}
          <button type="button" className="link" onClick={onLoadScenario}>
            load the scenario session
          </button>
          .
        </p>
      ) : (
        <p className="muted">Enter a ticket key to start a review, or reopen a session from its link.</p>
      )}
    </>
  );
}
