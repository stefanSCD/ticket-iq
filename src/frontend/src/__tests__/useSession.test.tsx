import { act, renderHook, waitFor } from "@testing-library/react";
import { ApiError } from "../api/errors";
import { backoffFor, FINISHED_POLL_MS, IDLE_POLL_MS, POLL_MS, useSession } from "../session/useSession";
import { apiError, FakeBackend, networkError } from "./helpers";

afterEach(() => vi.useRealTimers());

const open = (be: FakeBackend) => renderHook(() => useSession(be.client, "session-001"));
const ready = (r: ReturnType<typeof open>) => waitFor(() => expect(r.result.current.state.status).toBe("ready"));
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("useSession", () => {
  it("loads the session from the backend by ID", async () => {
    const be = new FakeBackend();
    const r = open(be);
    await ready(r);
    expect(r.result.current.state).toMatchObject({ session: { session_id: "session-001" } });
  });

  it("polls events while analyzing and picks up the change", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const be = new FakeBackend();
    const r = open(be);
    await ready(r);
    be.commit({ state: "awaiting_clarification" });
    await advance(POLL_MS + 50);
    await waitFor(() => expect(r.result.current.state).toMatchObject({ session: { state: "awaiting_clarification" } }));
    expect(r.result.current.activity.length).toBe(1);
  });

  it("slows down while waiting for the author and when finished", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const be = new FakeBackend();
    be.session = { ...be.session, state: "awaiting_clarification" };
    const r = open(be);
    await ready(r);
    const calls = be.calls.getEvents ?? 0;
    await advance(POLL_MS * 3);
    expect(be.calls.getEvents ?? 0).toBe(calls); // not at the active rate
    await advance(IDLE_POLL_MS);
    expect(be.calls.getEvents).toBe(calls + 1);
    expect(FINISHED_POLL_MS).toBeGreaterThan(IDLE_POLL_MS);
  });

  it("keeps the last good state and backs off when polling fails, then recovers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const be = new FakeBackend();
    const r = open(be);
    await ready(r);
    const down = new ApiError(503, { code: "SERVICE_UNAVAILABLE", message: "down", retryable: true });
    be.failNext.getEvents = [down, down];
    await advance(POLL_MS + 50);
    expect(r.result.current.state).toMatchObject({ status: "ready", refreshError: down, session: { version: 1 } });
    const failed = be.calls.getEvents;
    await advance(POLL_MS / 2); // backing off: the retry is not due yet
    expect(be.calls.getEvents).toBe(failed);
    be.commit({ state: "awaiting_clarification" });
    await advance(POLL_MS * 8);
    await waitFor(() => expect(r.result.current.state).toMatchObject({ refreshError: null, session: { state: "awaiting_clarification" } }));
  });

  it("stops polling on an error that retrying cannot fix, until the user refreshes", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const be = new FakeBackend();
    const r = open(be);
    await ready(r);
    be.failNext.getEvents = [apiError(401, "UNAUTHENTICATED")];
    await advance(POLL_MS + 50);
    const n = be.calls.getEvents;
    await advance(POLL_MS * 10);
    expect(be.calls.getEvents).toBe(n);
    await act(async () => r.result.current.refresh());
    await waitFor(() => expect(be.calls.getEvents).toBe((n ?? 0) + 1));
  });

  it("syncs immediately when the browser comes back online (reconnect)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const be = new FakeBackend();
    be.session = { ...be.session, state: "awaiting_clarification" };
    const r = open(be);
    await ready(r);
    be.commit({ state: "proposal_ready" });
    await act(async () => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(r.result.current.state).toMatchObject({ session: { state: "proposal_ready" } }));
  });

  it("reports a failed first load as an error", async () => {
    const be = new FakeBackend();
    const gone = apiError(404, "NOT_FOUND_OR_INACCESSIBLE");
    be.failNext.getSession = [gone];
    const r = open(be);
    await waitFor(() => expect(r.result.current.state).toMatchObject({ status: "error", error: gone }));
  });

  it("does not run two syncs at once", async () => {
    const be = new FakeBackend();
    const r = open(be);
    await ready(r);
    const before = be.calls.getEvents ?? 0;
    await act(async () => {
      r.result.current.refresh();
      r.result.current.refresh();
      r.result.current.refresh();
    });
    await waitFor(() => expect(be.calls.getEvents).toBeGreaterThan(before));
    expect((be.calls.getEvents ?? 0) - before).toBeLessThanOrEqual(2);
  });
});

describe("backoffFor", () => {
  it("honours retry_after_seconds and otherwise grows to a cap", () => {
    const limited = new ApiError(429, { code: "RATE_LIMITED", message: "slow", retryable: true, retry_after_seconds: 7 });
    expect(backoffFor(limited, 0)).toBe(7000);
    expect(backoffFor(networkError(), 0)).toBe(POLL_MS);
    expect(backoffFor(networkError(), 2)).toBe(POLL_MS * 4);
    expect(backoffFor(networkError(), 20)).toBe(30_000);
  });
});
