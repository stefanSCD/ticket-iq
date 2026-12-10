import { useEffect, useState } from "react";
import type { AgentClient } from "../api/client";
import type { ProposalResponse, SessionView } from "../api/generated/contract";

export type ProposalLoad = { status: "loading" } | { status: "ready"; response: ProposalResponse } | { status: "error"; error: unknown };

const KEY = "ticketiq.proposalIds";

/** Proposal IDs this tab has seen for a session (identifiers only), so an obsolete one can still be shown after a refresh. */
function readIds(sessionId: string): string[] {
  try {
    const all = JSON.parse(window.sessionStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const ids = all[sessionId];
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function writeIds(sessionId: string, ids: string[]) {
  try {
    const all = JSON.parse(window.sessionStorage.getItem(KEY) ?? "{}") as Record<string, string[]>;
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...all, [sessionId]: ids.slice(-10) }));
  } catch {
    /* storage unavailable: obsolete proposals are simply not remembered */
  }
}

/**
 * Loads the session's current proposal and any earlier ones this tab has seen. Proposal content is
 * immutable but its status is not (current, superseded, invalidated, approved, applied), so every
 * known proposal is read again whenever the session version changes. The backend decides the
 * status; the browser never marks a proposal obsolete on its own.
 */
export function useProposals(client: AgentClient, session: SessionView) {
  const sessionId = session.session_id;
  const currentId = session.current_proposal_id;
  const [ids, setIds] = useState<string[]>(() => readIds(sessionId));
  const [loads, setLoads] = useState<Record<string, ProposalLoad>>({});

  useEffect(() => {
    setIds(readIds(sessionId));
    setLoads({});
  }, [client, sessionId]);

  useEffect(() => {
    if (currentId && !ids.includes(currentId)) {
      const next = [...ids, currentId];
      writeIds(sessionId, next);
      setIds(next);
    }
  }, [currentId, ids, sessionId]);

  const wanted = currentId && !ids.includes(currentId) ? [...ids, currentId] : ids;
  const key = wanted.join("\u0000");
  useEffect(() => {
    let cancelled = false;
    for (const id of wanted) {
      client.getProposal(sessionId, id).then(
        (response) => !cancelled && setLoads((prev) => ({ ...prev, [id]: { status: "ready", response } })),
        (error: unknown) => !cancelled && setLoads((prev) => ({ ...prev, [id]: prev[id]?.status === "ready" ? prev[id]! : { status: "error", error } })),
      );
    }
    return () => {
      cancelled = true;
    };
    // Re-read statuses whenever the session moves on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, sessionId, session.version, key]);

  const current: ProposalLoad | null = currentId ? (loads[currentId] ?? { status: "loading" }) : null;
  const earlier = wanted
    .filter((id) => id !== currentId)
    .map((id) => loads[id])
    .filter((l): l is Extract<ProposalLoad, { status: "ready" }> => l?.status === "ready")
    .map((l) => l.response)
    .sort((a, b) => b.proposal.created_at.localeCompare(a.proposal.created_at));
  return { current, earlier };
}
