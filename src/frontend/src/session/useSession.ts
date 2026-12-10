import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { Message, SessionView } from "../api/generated/contract";
import { emptySync, syncSession, type ActivityItem, type SyncState } from "./sync";

export type SessionLoad =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; session: SessionView; refreshError: unknown | null };

/** Event polling interval while the backend is working (contract: about 1 to 2 seconds). */
export const POLL_MS = 2000;
/** Slower interval while waiting for the author, or when the session cannot change on its own. */
export const IDLE_POLL_MS = 10_000;
export const FINISHED_POLL_MS = 30_000;
const MAX_BACKOFF_MS = 30_000;
const ACTIVE = new Set<SessionView["state"]>(["analyzing", "saving"]);
const FINISHED = new Set<SessionView["state"]>(["updated", "complete"]);

export const intervalFor = (state: SessionView["state"]) =>
  ACTIVE.has(state) ? POLL_MS : FINISHED.has(state) ? FINISHED_POLL_MS : IDLE_POLL_MS;

/** Wait after a failed round: the server's retry_after if given, otherwise exponential backoff. */
export const backoffFor = (error: unknown, failures: number) => {
  const hinted = error instanceof ApiError ? error.retryAfterSeconds : undefined;
  return hinted !== undefined ? hinted * 1000 : Math.min(POLL_MS * 2 ** failures, MAX_BACKOFF_MS);
};

/** Failures that polling again cannot fix (sign-in expired, session gone, malformed contract). */
const permanent = (error: unknown) => error instanceof ApiError && !error.retryable;

/**
 * Loads the session (this is what restores it after a refresh) and keeps it reconciled with the
 * backend by polling durable events from the snapshot's cursor. Events and messages are
 * deduplicated by sequence, an older snapshot never replaces a newer one, and a failed round keeps
 * the last good state while backing off. A tab that regains focus or connectivity syncs at once.
 */
export function useSession(client: AgentClient, sessionId: string, reloadKey = 0) {
  const [state, setState] = useState<SessionLoad>({ status: "loading" });
  const [messages, setMessages] = useState<Message[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const synced = useRef<SyncState>(emptySync);
  const trigger = useRef<() => void>(() => {});

  const refresh = useCallback(() => trigger.current(), []);

  useEffect(() => {
    synced.current = emptySync;
    setMessages([]);
    setActivity([]);
    setState({ status: "loading" });
  }, [client, sessionId]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let again = false;
    let failures = 0;

    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = cancelled ? undefined : setTimeout(run, ms);
    };

    async function run() {
      if (running) {
        again = true; // a trigger during a request: sync once more right after it
        return;
      }
      running = true;
      if (timer) clearTimeout(timer);
      let delay: number | null = null;
      try {
        const next = await syncSession(client, sessionId, synced.current);
        if (cancelled) return;
        failures = 0;
        synced.current = next;
        const session = next.session!;
        setMessages(next.messages);
        setActivity(next.activity);
        setState({ status: "ready", session, refreshError: null });
        delay = intervalFor(session.state);
      } catch (error) {
        if (cancelled) return;
        const current = synced.current.session;
        if (!current) {
          setState({ status: "error", error });
        } else {
          setState({ status: "ready", session: current, refreshError: error });
          if (!permanent(error)) delay = backoffFor(error, failures++);
        }
      } finally {
        running = false;
      }
      if (cancelled) return;
      if (again) {
        again = false;
        void run();
      } else if (delay !== null) {
        schedule(delay);
      }
    }

    trigger.current = () => void run();
    const wake = () => {
      if (document.visibilityState !== "hidden") trigger.current();
    };
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    void run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      trigger.current = () => {};
    };
  }, [client, sessionId, reloadKey]);

  return { state, messages, activity, refresh };
}
