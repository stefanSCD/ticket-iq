import type { ErrorInfo } from "./generated/contract";

/** A failure from the Agent API, or a client-side failure expressed in the same shape. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly info: ErrorInfo | { code: "NETWORK_ERROR" | "CONTRACT_VIOLATION"; message: string; retryable: boolean },
  ) {
    super(info.message);
    this.name = "ApiError";
  }
  get code(): string {
    return this.info.code;
  }
  get retryable(): boolean {
    return this.info.retryable;
  }
  get retryAfterSeconds(): number | undefined {
    return "retry_after_seconds" in this.info ? this.info.retry_after_seconds : undefined;
  }
}
