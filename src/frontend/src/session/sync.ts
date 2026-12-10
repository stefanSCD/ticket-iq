import type { AgentClient } from "../api/client";
import { ApiError } from "../api/errors";
import type { Event as SessionEvent, Message, SessionView } from "../api/generated/contract";

export interface ActivityItem {
  sequence: number;
  type: SessionEvent["type"];
  sessionVersion: number;
  occurredAt: string;
}

/** What the browser has applied so far. Cursors only ever move forward within one snapshot lineage. */
export interface SyncState {
  session: SessionView | null;
  messages: Message[];
  eventCursor: number;
  messageCursor: number;
  /** Most recent durable events, oldest first, for the progress display. */
  activity: ActivityItem[];
}

export const emptySync: SyncState = { session: null, messages: [], eventCursor: 0, messageCursor: 0, activity: [] };

const PAGE = 100;
const MAX_ACTIVITY = 20;
const MAX_PAGES = 50; // guards against a backend that keeps answering has_more

/** Keep the newer snapshot; an older response (slow request, stale replica) never rolls the UI back. */
export const newerSnapshot = (current: SessionView | null, incoming: SessionView): SessionView =>
  current && incoming.version < current.version ? current : incoming;

function mergeMessages(have: Message[], incoming: Message[]): Message[] {
  const bySeq = new Map(have.map((m) => [m.sequence, m]));
  for (const m of incoming) if (!bySeq.has(m.sequence)) bySeq.set(m.sequence, m); // transcript is append-only
  return [...bySeq.values()].sort((a, b) => a.sequence - b.sequence);
}

async function loadMessages(client: AgentClient, sessionId: string, state: SyncState): Promise<SyncState> {
  let { messages, messageCursor } = state;
  for (let i = 0; i < MAX_PAGES; i++) {
    const page = await client.getMessages(sessionId, messageCursor, PAGE);
    messages = mergeMessages(messages, page.messages);
    const top = Math.max(messageCursor, page.next_after, ...page.messages.map((m) => m.sequence));
    if (!page.has_more || top === messageCursor) {
      messageCursor = top;
      break;
    }
    messageCursor = top;
  }
  return { ...state, messages, messageCursor };
}

/**
 * Reconnect / first load: snapshot first, then transcript, then events from the snapshot's cursor
 * (contract section 7). The snapshot's cursors come from one consistent committed view.
 */
export async function resync(client: AgentClient, sessionId: string, prev: SyncState): Promise<SyncState> {
  const { session: incoming } = await client.getSession(sessionId);
  const session = newerSnapshot(prev.session, incoming);
  let next: SyncState = { ...prev, session, eventCursor: session.last_event_sequence };
  if (session.last_message_sequence > next.messageCursor) {
    next = await loadMessages(client, sessionId, next);
  }
  return next;
}

/**
 * One reconciliation round. Reads events after the cursor; any new event invalidates the snapshot,
 * which is then re-read (and transcript pages are fetched when messages are involved). Duplicate
 * and out-of-order events are dropped by sequence. A cursor the backend rejects, or one that moves
 * backwards, falls back to a full snapshot resync.
 */
export async function syncSession(client: AgentClient, sessionId: string, prev: SyncState): Promise<SyncState> {
  if (!prev.session) return resync(client, sessionId, prev);

  let cursor = prev.eventCursor;
  let sawNew = false;
  let sawMessage = false;
  const fresh: ActivityItem[] = [];
  try {
    for (let i = 0; i < MAX_PAGES; i++) {
      const page = await client.getEvents(sessionId, cursor, PAGE);
      if (page.next_after < cursor) return resync(client, sessionId, prev); // log went backwards
      const events = page.events
        .filter((e) => e.session_id === sessionId && e.sequence > cursor) // duplicates and foreign events
        .sort((a, b) => a.sequence - b.sequence);
      for (const e of events) {
        if (e.sequence <= cursor) continue; // duplicate inside the same page
        cursor = e.sequence;
        sawNew = true;
        if (e.type === "message.created") sawMessage = true;
        fresh.push({ sequence: e.sequence, type: e.type, sessionVersion: e.session_version, occurredAt: e.occurred_at });
      }
      cursor = Math.max(cursor, page.next_after);
      if (!page.has_more) break;
    }
  } catch (e) {
    // "Cursors beyond the current high-water mark are invalid": our cursor is ahead of the server's log.
    if (e instanceof ApiError && e.code === "INVALID_REQUEST") return resync(client, sessionId, prev);
    throw e;
  }

  let next: SyncState = { ...prev, eventCursor: cursor, activity: [...prev.activity, ...fresh].slice(-MAX_ACTIVITY) };
  if (sawNew) {
    const { session: incoming } = await client.getSession(sessionId);
    const session = newerSnapshot(next.session, incoming);
    next = { ...next, session, eventCursor: Math.max(next.eventCursor, session === incoming ? incoming.last_event_sequence : 0) };
  }
  if (sawMessage || (next.session && next.session.last_message_sequence > next.messageCursor)) {
    next = await loadMessages(client, sessionId, next);
  }
  return next;
}
