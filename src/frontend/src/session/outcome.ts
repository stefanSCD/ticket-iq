import { ApiError } from "../api/errors";

/**
 * Whether the failure proves the backend did not accept the command, so it can be forgotten.
 * Network errors, 5xx, 429 and 401 prove nothing: the command may have been committed before the
 * response was lost, so it must be retried with the same ID.
 */
export const isDefinitiveRefusal = (e: ApiError) =>
  e.status >= 400 && e.status < 500 && e.status !== 429 && e.code !== "UNAUTHENTICATED";

/** Refusals that mean "the state you acted on is no longer current": reload and let the user decide again. */
const STALE_CODES = new Set([
  "SESSION_VERSION_CONFLICT",
  "PROPOSAL_STALE",
  "INVALID_STATE",
  "QUESTION_NOT_OPEN",
  "APPROVAL_IN_PROGRESS",
  "TARGET_BLOCKED",
]);
export const isStaleStateConflict = (e: ApiError) => e.status === 409 && STALE_CODES.has(e.code);
