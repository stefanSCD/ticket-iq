import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentClient } from "../api/client";
import { loadPendingCommand } from "./pendingCommands";
import { deliver, prepareCommand, resumeCommand, PendingCommandError, type CommandDraft, type CommandOutcome } from "./commands";

export type CommandState =
  | { status: "idle" }
  | { status: "sending" }
  | { status: "accepted" }
  /** Refused for good. `stale`: the server state changed under the user, who must review it again. */
  | { status: "rejected"; error: unknown; stale: boolean }
  /** Outcome unknown: the same command will be retried; nothing new can be started meanwhile. */
  | { status: "unconfirmed"; error: unknown }
  | { status: "blocked"; reason: "pending" };

/**
 * Runs commands for one session with durable identity. On mount it replays any command a previous
 * page load left unresolved. After any definite outcome it asks for a fresh server snapshot; it
 * never repeats a refused action with a new version on its own.
 */
export function useCommand(client: AgentClient, sessionId: string, onSettled: () => void) {
  const [state, setState] = useState<CommandState>(() =>
    loadPendingCommand(sessionId) ? { status: "unconfirmed", error: null } : { status: "idle" },
  );
  const busy = useRef(false);
  const settled = useRef(onSettled);
  settled.current = onSettled;

  const apply = useCallback((o: CommandOutcome) => {
    if (o.status === "accepted") setState({ status: "accepted" });
    else if (o.status === "rejected") setState({ status: "rejected", error: o.error, stale: o.stale });
    else setState({ status: "unconfirmed", error: o.error });
    if (o.status !== "unconfirmed") settled.current();
  }, []);

  const track = useCallback(
    async (p: Promise<CommandOutcome>) => {
      busy.current = true;
      setState({ status: "sending" });
      try {
        const outcome = await p;
        apply(outcome);
        return outcome;
      } finally {
        busy.current = false;
      }
    },
    [apply],
  );

  /** Start a deliberate action. A double click or re-submit reuses the stored command_id. */
  const run = useCallback(
    async (draft: CommandDraft) => {
      if (busy.current) return undefined;
      let command;
      try {
        command = prepareCommand(draft);
      } catch (e) {
        if (e instanceof PendingCommandError) {
          setState({ status: "unconfirmed", error: null });
          return undefined;
        }
        throw e;
      }
      return track(deliver(client, command));
    },
    [client, track],
  );

  /** Retry the stored command, unchanged. */
  const retry = useCallback(async () => {
    if (busy.current) return undefined;
    const p = resumeCommand(client, sessionId);
    if (p) return track(p);
    setState({ status: "idle" });
    return undefined;
  }, [client, sessionId, track]);

  useEffect(() => {
    if (loadPendingCommand(sessionId)) void retry();
  }, [sessionId, retry]);

  return { state, run, retry, pending: state.status === "unconfirmed" || state.status === "sending" };
}
