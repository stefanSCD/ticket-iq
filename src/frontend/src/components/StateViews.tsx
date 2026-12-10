import { useEffect, useRef, type ReactNode } from "react";
import { ApiError } from "../api/errors";
import { describeError, type ErrorContext } from "../api/errorText";

export function LoadingState({ label }: { label: string }) {
  return (
    <div className="state" role="status" aria-live="polite" aria-busy="true">
      <span className="spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state" role="status">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  context = "general",
  children,
}: {
  error: unknown;
  onRetry?: () => void;
  context?: ErrorContext;
  children?: ReactNode;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), [error]);

  const api = error instanceof ApiError ? error : null;
  const { message, hint } = describeError(error, context);
  const wait = api?.retryAfterSeconds;
  // Never offer a retry the contract says is pointless, except when the user can fix the cause
  // outside the app (sign in again).
  const canRetry = !!onRetry && (api ? api.retryable || api.code === "UNAUTHENTICATED" : true);

  return (
    <div className="state state-error" role="alert">
      <h2 tabIndex={-1} ref={headingRef}>
        Something went wrong
      </h2>
      <p>{message}</p>
      {hint && <p className="muted">{hint}</p>}
      {wait !== undefined && <p className="muted">Retry in about {Math.ceil(wait)} seconds.</p>}
      {api && <p className="muted code">Code: {api.code}</p>}
      {children}
      {canRetry && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
