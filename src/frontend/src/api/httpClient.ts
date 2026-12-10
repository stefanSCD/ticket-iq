import { config } from "../config";
import { ApiError } from "./errors";
import type { AgentClient } from "./client";
import type { CreateSessionRequest, ErrorResponse } from "./generated/contract";
import { ContractViolation, parseAs } from "./validate";

/**
 * Live client. Authentication is the backend's browser session (HttpOnly cookie, sent
 * automatically on same-origin requests). The CSRF token comes from GET /bootstrap, is held
 * in memory only, and is sent on POSTs as X-CSRF-Token. No credential is read from the build.
 */
export function createHttpClient(base: string = config.apiBase, fetchImpl: typeof fetch = fetch): AgentClient {
  let csrfToken: string | null = null;

  async function request<T>(definition: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (method === "POST") {
      headers["Content-Type"] = "application/json";
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
    }
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, {
        method,
        headers,
        credentials: "same-origin",
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, { code: "NETWORK_ERROR", message: "Could not reach the server.", retryable: true });
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new ApiError(response.status, {
        code: "CONTRACT_VIOLATION",
        message: "The server returned an unreadable response.",
        retryable: response.status >= 500,
      });
    }
    if (!response.ok) {
      try {
        const err = parseAs<ErrorResponse>("ErrorResponse", payload);
        throw new ApiError(response.status, err.error);
      } catch (e) {
        if (e instanceof ApiError) throw e;
        throw new ApiError(response.status, {
          code: "CONTRACT_VIOLATION",
          message: `Request failed (HTTP ${response.status}).`,
          retryable: response.status >= 500,
        });
      }
    }
    try {
      return parseAs<T>(definition, payload);
    } catch (e) {
      if (e instanceof ContractViolation) {
        throw new ApiError(response.status, { code: "CONTRACT_VIOLATION", message: e.message, retryable: false });
      }
      throw e;
    }
  }

  const enc = encodeURIComponent;
  const page = (after?: number, limit?: number) => {
    const q = new URLSearchParams();
    if (after !== undefined) q.set("after", String(after));
    if (limit !== undefined) q.set("limit", String(limit));
    const s = q.toString();
    return s ? `?${s}` : "";
  };

  return {
    async bootstrap() {
      const result = await request<import("./generated/contract").BootstrapResponse>("BootstrapResponse", "GET", "/bootstrap");
      csrfToken = result.csrf_token;
      return result;
    },
    createSession(projectRef, ticketSelector, commandId) {
      const body: CreateSessionRequest = {
        contract_version: "1.0",
        command_id: commandId,
        project_ref: projectRef,
        ticket_selector: ticketSelector,
      };
      return request("CommandReceipt", "POST", "/sessions", body);
    },
    sendCommand(cmd) {
      const base = { contract_version: "1.0" as const, command_id: cmd.commandId, expected_session_version: cmd.expectedVersion };
      const root = `/sessions/${enc(cmd.sessionId)}`;
      switch (cmd.action) {
        case "send_message":
          return request("CommandReceipt", "POST", `${root}/messages`, {
            ...base,
            kind: cmd.message.kind,
            ...(cmd.message.kind === "clarification_answer" ? { question_id: cmd.message.questionId } : {}),
            text: cmd.message.text,
          });
        case "request_revision":
          return request("CommandReceipt", "POST", `${root}/revisions`, { ...base, proposal_id: cmd.proposalId, text: cmd.text });
        case "approve":
          return request("CommandReceipt", "POST", `${root}/approvals`, { ...base, proposal_id: cmd.proposalId });
        case "revoke":
          return request("CommandReceipt", "POST", `${root}/approvals/${enc(cmd.approvalId)}/revoke`, base);
        case "reanalyze":
          return request("CommandReceipt", "POST", `${root}/reanalyze`, base);
      }
    },
    getSession: (id) => request("SessionResponse", "GET", `/sessions/${enc(id)}`),
    getMessages: (id, after, limit) => request("MessagePage", "GET", `/sessions/${enc(id)}/messages${page(after, limit)}`),
    getEvents: (id, after, limit) => request("EventPage", "GET", `/sessions/${enc(id)}/events${page(after, limit)}`),
    getProposal: (id, proposalId) => request("ProposalResponse", "GET", `/sessions/${enc(id)}/proposals/${enc(proposalId)}`),
    getCitation: (id, citationId) => request("CitationResponse", "GET", `/sessions/${enc(id)}/citations/${enc(citationId)}`),
  };
}
