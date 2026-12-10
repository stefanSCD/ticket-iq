// Build-time, non-secret configuration. Credentials never belong here: the browser
// authenticates with the backend session cookie and a per-session CSRF token that
// GET /bootstrap returns at runtime.
export type ApiMode = "live" | "mock";

export const config = {
  mode: (import.meta.env.VITE_API_MODE === "mock" ? "mock" : "live") as ApiMode,
  apiBase: (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api/v1",
} as const;
