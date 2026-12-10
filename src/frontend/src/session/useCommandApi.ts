import { useCallback, useRef, useState } from "react";
import type { AgentClient } from "../api/client";
import type { CommandApi } from "../components/MessageForm";
import type { CommandDraft } from "./commands";
import { useCommand } from "./useCommand";

/**
 * `useCommand` plus two things the controls share:
 * - the name of the control that started the current command, so each shows only its own status;
 * - a record of session versions that already had a command accepted. Once the backend accepted
 *   a command based on version N, the session has moved past N, so any further command based on N
 *   is stale by definition. Ignoring it closes the window between the acceptance and the arrival
 *   of the new snapshot, in which a second click would otherwise create a second command.
 */
export function useCommandApi(client: AgentClient, sessionId: string, onSettled: () => void): CommandApi {
  const { state, run, retry, pending } = useCommand(client, sessionId, onSettled);
  const [origin, setOrigin] = useState<string | null>(null);
  const accepted = useRef(new Set<number>());

  const runFrom = useCallback(
    async (originKey: string, draft: CommandDraft) => {
      if (accepted.current.has(draft.expectedVersion)) return;
      setOrigin(originKey);
      const outcome = await run(draft);
      if (outcome?.status === "accepted") accepted.current.add(draft.expectedVersion);
    },
    [run],
  );
  const retryAndRecord = useCallback(async () => {
    const outcome = await retry();
    if (outcome?.status === "accepted") accepted.current.add(outcome.command.expectedVersion);
  }, [retry]);
  const alreadyAccepted = useCallback((version: number) => accepted.current.has(version), []);

  return { state, run: runFrom, retry: retryAndRecord, pending, origin, alreadyAccepted };
}
