import { emptySync, syncSession } from "../session/sync";
import { apiError, FakeBackend, networkError, awaiting, event } from "./helpers";

const ID = "session-001";

async function opened(be: FakeBackend) {
  return syncSession(be.client, ID, emptySync);
}

describe("syncSession", () => {
  it("loads the snapshot, the transcript and starts events from the snapshot's cursor", async () => {
    const be = new FakeBackend();
    be.addMessage();
    be.addMessage();
    const state = await opened(be);
    expect(state.session?.version).toBe(be.session.version);
    expect(state.messages.map((m) => m.sequence)).toEqual([1, 2]);
    expect(state.eventCursor).toBe(be.session.last_event_sequence);
  });

  it("does nothing more when there are no new events", async () => {
    const be = new FakeBackend();
    let state = await opened(be);
    const before = be.calls.getSession;
    state = await syncSession(be.client, ID, state);
    expect(be.calls.getSession).toBe(before);
  });

  it("re-reads the snapshot and fetches only new messages after a new event", async () => {
    const be = new FakeBackend();
    be.addMessage();
    let state = await opened(be);
    be.addMessage();
    be.commit({ state: "awaiting_clarification" });
    state = await syncSession(be.client, ID, state);
    expect(state.session?.state).toBe("awaiting_clarification");
    expect(state.messages.map((m) => m.sequence)).toEqual([1, 2]);
    expect(state.eventCursor).toBe(be.session.last_event_sequence);
  });

  it("ignores duplicate and out-of-order events", async () => {
    const be = new FakeBackend();
    let state = await opened(be);
    be.commit();
    be.commit();
    const [a, b] = be.events as [typeof be.events[0], typeof be.events[0]];
    // The backend (or a proxy) repeats and shuffles events inside one page.
    const real = be.client.getEvents;
    be.client.getEvents = async (id, after, limit) => ({ ...(await real(id, after, limit)), events: [b, a, b, a] });
    state = await syncSession(be.client, ID, state);
    expect(state.activity.map((x) => x.sequence)).toEqual([a.sequence, b.sequence]);
    expect(state.eventCursor).toBe(b.sequence);
  });

  it("does not apply an event twice when polled again", async () => {
    const be = new FakeBackend();
    let state = await opened(be);
    be.commit();
    state = await syncSession(be.client, ID, state);
    const seen = state.activity.length;
    state = await syncSession(be.client, ID, state);
    expect(state.activity).toHaveLength(seen);
  });

  it("drops events of another session", async () => {
    const be = new FakeBackend();
    let state = await opened(be);
    const real = be.client.getEvents;
    be.client.getEvents = async (id, after, limit) => ({ ...(await real(id, after, limit)), events: [{ ...event(99, 99), session_id: "other" }], next_after: after ?? 0 });
    state = await syncSession(be.client, ID, state);
    expect(state.activity).toHaveLength(0);
  });

  it("pages through long event logs", async () => {
    const be = new FakeBackend();
    let state = await opened(be);
    for (let i = 0; i < 250; i++) be.commit();
    state = await syncSession(be.client, ID, state);
    expect(state.eventCursor).toBe(250);
    expect(state.session?.version).toBe(be.session.version);
  });

  it("never lets an older snapshot replace a newer one", async () => {
    const be = new FakeBackend();
    be.commit();
    be.commit();
    let state = await opened(be);
    const newest = state.session!;
    const stale = { ...newest, version: newest.version - 1, state: "analyzing" as const };
    be.commit();
    be.client.getSession = async () => ({ ok: true, session: stale }); // a lagging replica
    state = await syncSession(be.client, ID, state);
    expect(state.session?.version).toBe(newest.version);
    expect(state.session?.state).toBe(newest.state);
  });

  it("keeps the transcript append-only and deduplicated on resync", async () => {
    const be = new FakeBackend();
    be.addMessage("first");
    let state = await opened(be);
    be.messages[0] = { ...be.messages[0]!, text: "rewritten" }; // must never replace what the author saw
    be.addMessage("second");
    state = await syncSession(be.client, ID, state);
    expect(state.messages.map((m) => m.text)).toEqual(["first", "second"]);
  });
});

describe("lost responses and reconnect", () => {
  it("leaves the cursor and last good state untouched when a poll fails, then catches up", async () => {
    const be = new FakeBackend();
    let state = await opened(be);
    be.commit({ state: "awaiting_clarification" });
    be.failNext.getEvents = [networkError()];
    await expect(syncSession(be.client, ID, state)).rejects.toMatchObject({ code: "NETWORK_ERROR" });
    state = await syncSession(be.client, ID, state);
    expect(state.session?.state).toBe("awaiting_clarification");
  });

  it("recovers when the snapshot read is lost after the events were read", async () => {
    const be = new FakeBackend();
    const first = await opened(be);
    be.commit({ state: "awaiting_clarification" });
    be.failNext.getSession = [networkError()];
    await expect(syncSession(be.client, ID, first)).rejects.toBeDefined();
    // The failed round returned nothing, so the caller still holds `first` and re-reads the same events.
    const second = await syncSession(be.client, ID, first);
    expect(second.session?.state).toBe("awaiting_clarification");
  });

  it("falls back to a snapshot resync when the server rejects the cursor", async () => {
    const be = new FakeBackend();
    be.commit();
    be.commit();
    const state = await opened(be);
    // The log was rebuilt on the server and is now shorter than our cursor.
    be.events = be.events.slice(0, 1);
    be.session = { ...be.session, version: state.session!.version + 1, last_event_sequence: 1 };
    const next = await syncSession(be.client, ID, state);
    expect(next.session?.version).toBe(state.session!.version + 1);
    expect(next.eventCursor).toBe(1);
  });

  it("resyncs when the log reports a cursor that moved backwards", async () => {
    const be = new FakeBackend();
    be.commit();
    be.commit();
    const state = await opened(be);
    const real = be.client.getEvents;
    be.client.getEvents = async (id, after, limit) => ({ ...(await real(id, after, limit)), next_after: 0 });
    const next = await syncSession(be.client, ID, state);
    expect(be.calls.getSession).toBe(2);
    expect(next.eventCursor).toBe(be.session.last_event_sequence);
  });

  it("a fresh browser starts from the snapshot and the whole transcript", async () => {
    const be = new FakeBackend();
    be.session = { ...awaiting.session, last_event_sequence: 0, last_message_sequence: 0 };
    be.messages = [];
    be.addMessage();
    be.addMessage();
    const state = await opened(be);
    expect(state.messages).toHaveLength(2);
    expect(state.activity).toHaveLength(0); // history before the snapshot is not replayed
  });

  it("propagates errors that polling cannot fix", async () => {
    const be = new FakeBackend();
    const state = await opened(be);
    be.failNext.getEvents = [apiError(401, "UNAUTHENTICATED")];
    await expect(syncSession(be.client, ID, state)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  });
});
