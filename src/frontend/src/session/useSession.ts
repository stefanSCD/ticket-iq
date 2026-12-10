import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { SessionView } from "../api/generated/contract";

export type SessionLoad =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; session: SessionView; refreshError: unknown | null };

/** Snapshot polling interval while the backend is working. Durable event polling comes later. */
export const POLL_MS = 2000;
const ACTIVE = new Set<SessionView["state"]>(["analyzing", "saving"]);

/**
 * Loads the session from the backend (this is what restores it after a refresh) and, while it is
 * being analyzed, re-reads it. Older snapshots never replace a newer displayed version.
 */
export function useSession(client: AgentClient, sessionId: string, reloadKey = 0) {
  const [state, setState] = useState<SessionLoad>({ status: "loading" });
  const latest = useRef<SessionView | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    latest.current = null;
    setState({ status: "loading" });
  }, [client, sessionId]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      try {
        const { session } = await client.getSession(sessionId);
        if (cancelled) return;
        const current = latest.current;
        const next = current && session.version < current.version ? current : session;
        latest.current = next;
        setState({ status: "ready", session: next, refreshError: null });
        if (ACTIVE.has(next.state)) timer = setTimeout(load, POLL_MS);
      } catch (error) {
        if (cancelled) return;
        const current = latest.current;
        if (!current) return setState({ status: "error", error });
        // Keep showing the last good snapshot; retry only transient failures.
        setState({ status: "ready", session: current, refreshError: error });
        if (error instanceof ApiError && error.retryable && ACTIVE.has(current.state)) timer = setTimeout(load, POLL_MS * 2);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [client, sessionId, reloadKey, tick]);

  return { state, refresh };
}
