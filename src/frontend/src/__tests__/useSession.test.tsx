import { act, renderHook, waitFor } from "@testing-library/react";
import bundle from "../../../contracts/frontend-agent/examples.json";
import type { AgentClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { SessionResponse } from "../api/generated/contract";
import { POLL_MS, useSession } from "../session/useSession";

const snaps = (bundle.examples as { scenario?: string; schema: string; payload: unknown }[])
  .filter((e) => e.scenario === "refinement" && e.schema === "SessionResponse")
  .map((e) => e.payload as SessionResponse);
const [analyzing, awaiting] = snaps as [SessionResponse, SessionResponse];

const clientReturning = (...results: (SessionResponse | Error)[]) => {
  const getSession = vi.fn(async () => {
    const next = results.length > 1 ? results.shift()! : results[0]!;
    if (next instanceof Error) throw next;
    return next;
  });
  return { client: { getSession } as unknown as AgentClient, getSession };
};

afterEach(() => vi.useRealTimers());

describe("useSession", () => {
  it("loads the session from the backend by ID", async () => {
    const { client, getSession } = clientReturning(awaiting);
    const { result } = renderHook(() => useSession(client, "session-001"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    expect(getSession).toHaveBeenCalledWith("session-001");
  });

  it("polls while analyzing and stops once the session settles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { client, getSession } = clientReturning(analyzing, awaiting);
    const { result } = renderHook(() => useSession(client, "session-001"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    await waitFor(() => expect(result.current.state).toMatchObject({ session: { state: "awaiting_clarification" } }));
    const calls = getSession.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS * 3));
    expect(getSession.mock.calls.length).toBe(calls);
  });

  it("never replaces a newer snapshot with an older one", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const newer = { ...analyzing, session: { ...analyzing.session, version: 9 } };
    const older = { ...analyzing, session: { ...analyzing.session, version: 3 } };
    const { client } = clientReturning(newer, older);
    const { result } = renderHook(() => useSession(client, "session-001"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    expect(result.current.state).toMatchObject({ session: { version: 9 } });
  });

  it("keeps the last good snapshot when a refresh fails", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const down = new ApiError(503, { code: "SERVICE_UNAVAILABLE", message: "down", retryable: true });
    const { client } = clientReturning(analyzing, down);
    const { result } = renderHook(() => useSession(client, "session-001"));
    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    await act(() => vi.advanceTimersByTimeAsync(POLL_MS + 50));
    expect(result.current.state).toMatchObject({ status: "ready", refreshError: down, session: { version: 1 } });
  });

  it("reports a failed first load as an error", async () => {
    const gone = new ApiError(404, { code: "NOT_FOUND_OR_INACCESSIBLE", message: "x", retryable: false });
    const { client } = clientReturning(gone);
    const { result } = renderHook(() => useSession(client, "nope"));
    await waitFor(() => expect(result.current.state).toMatchObject({ status: "error", error: gone }));
  });
});
