import { ApiError } from "./errors";

export interface ErrorText {
  message: string;
  hint?: string;
}

export type ErrorContext = "general" | "ticket-selection" | "session-load";

/**
 * User-facing, actionable wording. Unknown and inaccessible resources share one message, so
 * nothing reveals whether another user's session or ticket exists.
 */
export function describeError(error: unknown, context: ErrorContext = "general"): ErrorText {
  if (!(error instanceof ApiError)) return { message: "Something went wrong.", hint: "Reload the page and try again." };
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
