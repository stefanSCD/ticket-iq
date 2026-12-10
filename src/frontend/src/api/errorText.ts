import { ApiError } from "./errors";

export interface ErrorText {
  message: string;
  hint?: string;
}

export type ErrorContext = "general" | "ticket-selection" | "session-load" | "approval" | "revocation";

/**
 * User-facing, actionable wording. Unknown and inaccessible resources share one message, so
 * nothing reveals whether another user's session or ticket exists.
 */
export function describeError(error: unknown, context: ErrorContext = "general"): ErrorText {
  if (!(error instanceof ApiError)) return { message: "Something went wrong.", hint: "Reload the page and try again." };
  if (context === "approval" || context === "revocation") {
    const special = approvalText(error, context);
    if (special) return special;
  }
  switch (error.code) {
    case "UNAUTHENTICATED":
      return {
        message: "Your sign-in has expired.",
        hint: "Sign in again, then reload this page. Your session is kept on the server.",
      };
    case "NOT_FOUND_OR_INACCESSIBLE":
      return context === "ticket-selection"
        ? {
            message: "That ticket was not found, or you do not have access to it.",
            hint: "Check the key and the selected project, or ask a project admin for access.",
          }
        : {
            message: "This session was not found, or you do not have access to it.",
            hint: "Check the link, or start a new review from the ticket selection page.",
          };
    case "INVALID_REQUEST":
      return { message: "That ticket key is not valid.", hint: "Enter a key such as TN-123 and try again." };
    case "COMMAND_CONFLICT":
      return { message: "That request conflicts with an earlier one.", hint: "Reload the page to see the current state." };
    case "SESSION_VERSION_CONFLICT":
    case "PROPOSAL_STALE":
    case "INVALID_STATE":
    case "QUESTION_NOT_OPEN":
      return {
        message: "This session changed since you last saw it, so your action was not applied.",
        hint: "The latest state has been loaded. Review it, then repeat the action if it still applies.",
      };
    case "APPROVAL_IN_PROGRESS":
    case "TARGET_BLOCKED":
      return { message: "A save is already in progress or being reconciled for this ticket.", hint: "Nothing was changed. This page shows its progress." };
    case "RATE_LIMITED":
      return { message: "Too many requests.", hint: "Wait a moment before retrying." };
    case "SERVICE_UNAVAILABLE":
    case "DEPENDENCY_UNAVAILABLE":
      return { message: "The service could not complete the request right now.", hint: "Try again shortly." };
    case "NETWORK_ERROR":
      return { message: "Could not reach the server.", hint: "Check your connection and try again." };
    case "CONTRACT_VIOLATION":
      return { message: "The server response was not in the expected format.", hint: "Retrying will not help; report this to the team." };
    default:
      return { message: error.message };
  }
}

/** Wording for refusals of Approve and save and Revoke: what was and was not done, and what to do next. */
function approvalText(error: ApiError, context: "approval" | "revocation"): ErrorText | null {
  const revoking = context === "revocation";
  switch (error.code) {
    case "SESSION_VERSION_CONFLICT":
      return {
        message: `The session changed after you opened this page, so your ${revoking ? "revocation" : "approval"} was not recorded.`,
        hint: revoking ? "The latest state is loaded. Check whether the save has already started." : "The latest state is loaded. Review the proposal again, then approve it if it still applies.",
      };
    case "PROPOSAL_STALE":
      return { message: "This proposal is no longer the current one, so nothing was approved.", hint: "Review the current proposal, and approve that one if it is right." };
    case "PROPOSAL_NOT_APPROVABLE":
      return {
        message: "The server will not accept this proposal for saving, for example because a field cannot be edited or the content is not supported. Nothing was saved.",
        hint: "Ask for a revision, or re-run the analysis.",
      };
    case "INVALID_STATE":
      return { message: `${revoking ? "Revoking" : "Approving"} is not available in the current state. Nothing was ${revoking ? "revoked" : "approved"}.`, hint: "The latest state is loaded." };
    case "APPROVAL_IN_PROGRESS":
      return revoking
        ? { message: "The save attempt is already authorized, so cancelling it is not confirmed. Do not assume it was cancelled.", hint: "This page shows the final result of the save." }
        : { message: "A save for this proposal is already in progress. No second save was started.", hint: "This page shows its progress." };
    case "TARGET_BLOCKED":
      return {
        message: "Another save for this ticket is in progress or waiting for recovery, possibly in another session. Nothing was approved.",
        hint: "Try again after it has finished. This page shows when approval is available.",
      };
    case "CSRF_INVALID":
      return { message: "Your browser's security token was rejected, so the request was not accepted.", hint: "Reload the page and try again." };
    default:
      return null;
  }
}
