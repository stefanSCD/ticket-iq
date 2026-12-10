import { useCallback, useEffect, useState } from "react";
import type { AgentClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { Citation } from "../api/generated/contract";

export type CitationLoad =
  | { status: "loading" }
  | { status: "ready"; citation: Citation }
  /** The stored evidence is gone or no longer visible to this user. It is never shown as an uncited assertion. */
  | { status: "unavailable" }
  | { status: "error"; error: unknown };

/** Stored evidence records are immutable, so a successful read is kept for the life of the client. */
const cache = new WeakMap<AgentClient, Map<string, Citation>>();
const keyOf = (sessionId: string, citationId: string) => `${sessionId}\u0000${citationId}`;

const cached = (client: AgentClient, sessionId: string, citationId: string) => cache.get(client)?.get(keyOf(sessionId, citationId));

function remember(client: AgentClient, sessionId: string, citation: Citation) {
  const table = cache.get(client) ?? new Map<string, Citation>();
  table.set(keyOf(sessionId, citation.citation_id), citation);
  cache.set(client, table);
}

/** Loads one stored citation through `GET /citations/{id}`. 404 means unavailable; other failures can be retried. */
export function useCitation(client: AgentClient, sessionId: string, citationId: string) {
  const [state, setState] = useState<CitationLoad>(() => {
    const hit = cached(client, sessionId, citationId);
    return hit ? { status: "ready", citation: hit } : { status: "loading" };
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const hit = cached(client, sessionId, citationId);
    if (hit) {
      setState({ status: "ready", citation: hit });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    client.getCitation(sessionId, citationId).then(
      (res) => {
        if (cancelled) return;
        remember(client, sessionId, res.citation);
        setState({ status: "ready", citation: res.citation });
      },
      (error: unknown) => {
        if (cancelled) return;
        setState(error instanceof ApiError && error.code === "NOT_FOUND_OR_INACCESSIBLE" ? { status: "unavailable" } : { status: "error", error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [client, sessionId, citationId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
