import { useCallback, useState } from "react";
import type { AgentClient } from "../api/client";
import type { CommandApi } from "../components/MessageForm";
import type { CommandDraft } from "./commands";
import { useCommand } from "./useCommand";

/** `useCommand` plus the name of the control that started the current command, so each control shows only its own status. */
export function useCommandApi(client: AgentClient, sessionId: string, onSettled: () => void): CommandApi {
  const { state, run, retry, pending } = useCommand(client, sessionId, onSettled);
  const [origin, setOrigin] = useState<string | null>(null);
  const runFrom = useCallback(
    (originKey: string, draft: CommandDraft) => {
      setOrigin(originKey);
      return run(draft);
    },
    [run],
  );
  return { state, run: runFrom, retry, pending, origin };
}
