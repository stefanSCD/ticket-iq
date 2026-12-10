import { deliver, PendingCommandError, prepareCommand, resumeCommand, submitCommand } from "../session/commands";
import { loadPendingCommand } from "../session/pendingCommands";
import { apiError, FakeBackend, networkError } from "./helpers";

const answer = (text = "Cancel up to 24h before.", version = 2) =>
  ({
    action: "send_message", sessionId: "session-001", expectedVersion: version,
    message: { kind: "clarification_answer", questionId: "q1", text },
  }) as const;
const approve = (version = 4) => ({ action: "approve", sessionId: "session-001", expectedVersion: version, proposalId: "p1" }) as const;

let n = 0;
const ids = () => `cmd-${++n}`;

function backend(version = 2) {
  const be = new FakeBackend();
  be.session = { ...be.session, version, state: "awaiting_clarification" };
  return be;
}

beforeEach(() => {
  window.sessionStorage.clear();
  n = 0;
});

describe("command identity", () => {
  it("gives a repeated action (double click) the same command_id", () => {
    const a = prepareCommand(answer(), ids);
    const b = prepareCommand(answer(), ids);
    expect(b.commandId).toBe(a.commandId);
  });

  it("refuses a different action while one is unresolved instead of risking a duplicate", () => {
    prepareCommand(answer(), ids);
    expect(() => prepareCommand(approve(), ids)).toThrow(PendingCommandError);
    expect(() => prepareCommand(answer("edited text"), ids)).toThrow(PendingCommandError);
  });

  it("persists the command so a refreshed page finds it", () => {
    const c = prepareCommand(approve(), ids);
    expect(loadPendingCommand("session-001")).toEqual(c);
  });
});

describe("lost responses", () => {
  it("retries the same approval after a lost response without saving twice", async () => {
    const be = backend(4);
    be.dropCommandResponse = 1;
    const first = await submitCommand(be.client, approve(), ids);
    expect(first.status).toBe("unconfirmed");
    expect(loadPendingCommand("session-001")).not.toBeNull();

    // Page refresh: nothing in memory, only sessionStorage. Replay the stored command.
    const second = await resumeCommand(be.client, "session-001")!;
    expect(second).toMatchObject({ status: "accepted", receipt: { replayed: true } });
    expect(be.accepted).toHaveLength(1);
    expect(loadPendingCommand("session-001")).toBeNull();
  });

  it("an accepted retry still succeeds after the session version moved on", async () => {
    const be = backend(2);
    be.dropCommandResponse = 1;
    await submitCommand(be.client, answer(), ids);
    be.commit(); // the agent keeps working; the version no longer matches the command
    const retried = await resumeCommand(be.client, "session-001")!;
    expect(retried).toMatchObject({ status: "accepted", receipt: { replayed: true, accepted_version: 2 } });
    expect(be.accepted).toHaveLength(1);
  });

  it("keeps the command after 5xx, 429 and 401 (outcome unknown)", async () => {
    for (const err of [apiError(503, "SERVICE_UNAVAILABLE", true), apiError(429, "RATE_LIMITED", true), apiError(401, "UNAUTHENTICATED"), networkError()]) {
      window.sessionStorage.clear();
      const be = backend();
      be.failNext.sendCommand = [err];
      const o = await submitCommand(be.client, answer(), ids);
      expect(o.status).toBe("unconfirmed");
      expect(loadPendingCommand("session-001")).not.toBeNull();
    }
  });

  it("sends the identical body and id on every retry", async () => {
    const be = backend();
    const seen: unknown[] = [];
    const real = be.client.sendCommand;
    be.client.sendCommand = async (c) => (seen.push(structuredClone(c)), real(c));
    be.failNext.sendCommand = [networkError(), networkError()];
    await submitCommand(be.client, answer(), ids);
    await resumeCommand(be.client, "session-001");
    await resumeCommand(be.client, "session-001");
    expect(seen).toHaveLength(3);
    expect(new Set(seen.map((s) => JSON.stringify(s))).size).toBe(1);
  });
});

describe("stale state", () => {
  it("a version conflict is a definite refusal: forgotten, flagged stale, never silently resent", async () => {
    const be = backend(2);
    be.commit(); // another tab or the agent moved the session to version 3
    const o = await submitCommand(be.client, answer(), ids);
    expect(o).toMatchObject({ status: "rejected", stale: true });
    expect(loadPendingCommand("session-001")).toBeNull();
    expect(be.accepted).toHaveLength(0);
    expect(be.calls.sendCommand).toBe(1); // no automatic resend with the new version
  });

  it("after review, a new deliberate action gets a new command_id and the fresh version", async () => {
    const be = backend(2);
    be.commit();
    const stale = await submitCommand(be.client, answer(), ids);
    const fresh = await submitCommand(be.client, answer("Cancel up to 24h before.", be.session.version), ids);
    expect(fresh).toMatchObject({ status: "accepted" });
    expect(fresh.command.commandId).not.toBe(stale.command.commandId);
  });

  it.each(["PROPOSAL_STALE", "QUESTION_NOT_OPEN", "INVALID_STATE", "APPROVAL_IN_PROGRESS", "TARGET_BLOCKED"] as const)("%s means refresh and review", async (code) => {
    const be = backend();
    be.failNext.sendCommand = [apiError(409, code)];
    expect(await submitCommand(be.client, approve(), ids)).toMatchObject({ status: "rejected", stale: true });
  });

  it("COMMAND_CONFLICT and validation errors are refusals but not stale-state conflicts", async () => {
    const be = backend();
    be.failNext.sendCommand = [apiError(400, "INVALID_REQUEST")];
    expect(await submitCommand(be.client, answer(), ids)).toMatchObject({ status: "rejected", stale: false });
    expect(loadPendingCommand("session-001")).toBeNull();
  });

  it("deliver reports a non-API failure as unconfirmed rather than losing the command", async () => {
    const be = backend();
    const c = prepareCommand(answer(), ids);
    be.client.sendCommand = async () => {
      throw new Error("boom");
    };
    expect(await deliver(be.client, c)).toMatchObject({ status: "unconfirmed" });
    expect(loadPendingCommand("session-001")).not.toBeNull();
  });
});
