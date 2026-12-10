import type { ErrorInfo, SessionView, UpdateSummary } from "../api/generated/contract";

/**
 * The distinct situations of the save lifecycle. Each one has its own wording and its own allowed
 * next step, because the user's safe response differs: wait, review, re-analyze, or leave it to an
 * operator. None of them is inferred from a pending request; all come from the backend snapshot.
 */
export type SaveKind =
  | "queued"
  | "in_progress"
  /** Jira reports success, but the audit record is not final yet. Not a success. */
  | "reporting_pending"
  | "saved"
  | "saved_after_recovery"
  | "not_saved"
  | "not_applied_after_recovery"
  /** The write may or may not have happened; an operator reconciles it. */
  | "unknown_outcome"
  /** Recovery found the result and is synchronizing both services; saving stays blocked. */
  | "recovery_pending"
  | "revoked"
  | "expired"
  /** No save involved: the index kept changing, so analysis stopped until the user re-runs it. */
  | "evidence_refresh";

export type Tone = "info" | "success" | "warning" | "danger";

export interface SaveView {
  kind: SaveKind;
  tone: Tone;
  title: string;
  /** Paragraphs, in order. */
  body: string[];
  /** Nothing further will happen on its own. Only a final state may say "saved". */
  final: boolean;
  /** Present only when the backend durably verified an update. Labeled according to `final`. */
  verified: UpdateSummary | null;
  /** The session owning an unresolved save cannot change its conversation. */
  frozen: boolean;
  error: ErrorInfo | null;
}

const FIELD_LABEL = { title: "Title", description: "Description", acceptance_criteria: "Acceptance criteria" } as const;
export const changedFieldsText = (u: UpdateSummary) => u.changed_fields.map((f) => FIELD_LABEL[f]).join(", ");

/** What a failed save's error code means for the user. The server's own message is shown next to it. */
export function saveErrorHint(code: ErrorInfo["code"]): string | null {
  switch (code) {
    case "TICKET_CHANGED":
      return "The ticket was changed in Jira after this proposal was written, so nothing was saved. Re-run the analysis to review the current ticket.";
    case "SAVE_REJECTED":
      return "Jira or the backend refused the update, so nothing was saved.";
    case "DEPENDENCY_UNAVAILABLE":
      return "A service the save depends on was unavailable, so nothing was saved.";
    default:
      return null;
  }
}

const NO_RETRY = "The earlier save is never retried. A new save needs a new proposal and a new, explicit approval.";

/**
 * Describes the save lifecycle for the current snapshot, or null when there is nothing to say.
 * `sawUnknown`: this browser tab saw this operation as unresolved earlier, which is how a
 * recovered result is told apart from an ordinary one (the snapshot itself does not say).
 */
export function describeSave(session: SessionView, sawUnknown: boolean): SaveView | null {
  const { save, state, last_error: lastError, actions } = session;

  if (!save) {
    if (lastError?.code === "EVIDENCE_REFRESH_REQUIRED") {
      return {
        kind: "evidence_refresh",
        tone: "warning",
        title: "Evidence needs another look",
        body: [
          "The documentation index kept changing while the agent was working, so it could not settle on stable evidence. This is not an error in your ticket, and it is not a save problem: nothing was written.",
          "No earlier proposal can be approved. " + (actions.can_reanalyze ? "Re-run the analysis when you are ready." : "Re-running is not available right now; this page keeps checking."),
        ],
        final: false,
        verified: null,
        frozen: false,
        error: lastError,
      };
    }
    return null;
  }

  const verified = save.verified_update;
  const base = { verified: null, frozen: false, error: save.error } as const;
  switch (save.stage) {
    case "queued":
      return {
        ...base,
        kind: "queued",
        tone: "info",
        title: "Approval recorded: save queued",
        body: ["Nothing has been written to Jira yet. You can still revoke this approval until the save starts."],
        final: false,
      };
    case "in_progress":
      return {
        ...base,
        kind: "in_progress",
        tone: "info",
        title: "Saving to Jira",
        body: ["A write attempt is authorized. Revoking can no longer promise to cancel it. Success is shown only after the backend confirms it."],
        final: false,
      };
    case "reporting_pending":
      return {
        ...base,
        kind: "reporting_pending",
        tone: "info",
        title: "Jira confirmed the update; finishing the audit record",
        body: [
          "This is not final yet. The update is verified in Jira, but recording the approval result is still pending. The ticket is marked as updated only when both are confirmed.",
          "Do not save again: nothing more is needed from you.",
        ],
        final: false,
        verified,
      };
    case "succeeded":
      if (state !== "updated") {
        return {
          ...base,
          kind: "reporting_pending",
          tone: "info",
          title: "Waiting for the final confirmation",
          body: ["The save reports success, but the session has not confirmed it as updated yet."],
          final: false,
          verified,
        };
      }
      return sawUnknown
        ? {
            ...base,
            kind: "saved_after_recovery",
            tone: "success",
            title: "Saved: confirmed after recovery",
            body: [
              "This save was unresolved. Recovery verified that the update reached Jira and both services have recorded it, so it is now final.",
              "Your approval was used once; nothing was saved twice.",
            ],
            final: true,
            verified,
          }
        : { ...base, kind: "saved", tone: "success", title: "Saved to the ticket", body: ["Jira confirmed the update and the approval result is recorded. This is final."], final: true, verified };
    case "failed":
      return sawUnknown
        ? {
            ...base,
            kind: "not_applied_after_recovery",
            tone: "danger",
            title: "Not saved: recovery verified that nothing was written",
            body: [
              "The earlier save was unresolved. Recovery proved that no write reached Jira, so the ticket is unchanged.",
              NO_RETRY,
              actions.can_reanalyze ? "Re-run the analysis below to get a fresh proposal." : "Re-running the analysis is not available right now.",
            ],
            final: true,
            verified: null,
          }
        : {
            ...base,
            kind: "not_saved",
            tone: "danger",
            title: "Not saved",
            body: [
              saveErrorHint(save.error?.code ?? "SAVE_REJECTED") ?? "The save did not complete, and the ticket was not changed.",
              NO_RETRY,
              actions.can_reanalyze ? "Re-run the analysis below to get a fresh proposal." : "Re-running the analysis is not available right now.",
            ],
            final: true,
            verified: null,
          };
    case "unknown":
      if (save.error?.code === "RECOVERY_PENDING" || lastError?.code === "RECOVERY_PENDING") {
        return {
          ...base,
          kind: "recovery_pending",
          tone: "warning",
          title: "Recovery in progress: records are being synchronized",
          body: [
            "An operator has verified what happened, and the two services are synchronizing that result. Saving stays blocked, and no result is shown as final until both have recorded it.",
            "Nothing is needed from you. This page updates by itself.",
          ],
          final: false,
          verified: null,
          frozen: true,
        };
      }
      return {
        ...base,
        kind: "unknown_outcome",
        tone: "warning",
        title: "Outcome unknown: waiting for an operator",
        body: [
          "The update may or may not have reached Jira. It is not shown as saved and not shown as failed. Do not try again: a repeat could change the ticket twice.",
          "An operator reconciles this save using the audit records. This page updates when they finish.",
        ],
        final: false,
        verified: null,
        frozen: true,
      };
    case "revoked":
      return {
        ...base,
        kind: "revoked",
        tone: "info",
        title: "Approval revoked before saving",
        body: ["Nothing was written to Jira. Saving later needs another explicit approval of a proposal you have reviewed."],
        final: true,
        verified: null,
      };
    case "expired":
      return {
        ...base,
        kind: "expired",
        tone: "warning",
        title: "Approval expired before saving",
        body: ["The approval ran out before the save started, so nothing was written. If you still want the change, review the proposal again and approve it again."],
        final: true,
        verified: null,
      };
  }
}

const KEY = "ticketiq.unresolvedSaves";

/** Operations this tab saw unresolved (identifiers only), so a later recovered result can be labeled as such. */
export function rememberUnresolved(sessionId: string, operationId: string, storage: Storage = window.sessionStorage) {
  try {
    const all = JSON.parse(storage.getItem(KEY) ?? "{}") as Record<string, string[]>;
    const list = all[sessionId] ?? [];
    if (!list.includes(operationId)) storage.setItem(KEY, JSON.stringify({ ...all, [sessionId]: [...list, operationId].slice(-10) }));
  } catch {
    /* storage unavailable: recovered results then look like ordinary ones */
  }
}

export function wasUnresolved(sessionId: string, operationId: string, storage: Storage = window.sessionStorage): boolean {
  try {
    const all = JSON.parse(storage.getItem(KEY) ?? "{}") as Record<string, string[]>;
    return !!all[sessionId]?.includes(operationId);
  } catch {
    return false;
  }
}
