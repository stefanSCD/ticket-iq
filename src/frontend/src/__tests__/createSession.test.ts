import { ApiError } from "../api/errors";
import type { AgentClient } from "../api/client";
import { createOrResume, InvalidSelection, normalizeSelection, resumePending } from "../session/createSession";
import { loadPending } from "../session/pendingCreate";

const receipt = {
  ok: true as const, command_id: "c", session_id: "session-001", accepted_version: 1, action: "create_session" as const, replayed: false,
};
const clientWith = (createSession: AgentClient["createSession"]) => ({ createSession }) as unknown as AgentClient;
const err = (status: number, code: string, retryable: boolean) =>
  new ApiError(status, { code, message: "x", retryable } as never);

beforeEach(() => window.sessionStorage.clear());

describe("normalizeSelection", () => {
  it("trims and accepts a valid key", () => {
    expect(normalizeSelection("p", "  TN-1 ")).toEqual({ projectRef: "p", ticketSelector: "TN-1" });
  });
  it.each([["p", "   "], ["", "TN-1"], ["p", "x".repeat(257)]])("rejects %j / %j", (p, t) => {
    expect(() => normalizeSelection(p, t)).toThrow(InvalidSelection);
  });
});

describe("createOrResume", () => {
  it("clears the pending command once a receipt arrives", async () => {
    const create = vi.fn().mockResolvedValue(receipt);
    await createOrResume(clientWith(create), "p", "TN-1", () => "id-1");
    expect(create).toHaveBeenCalledWith("p", "TN-1", "id-1");
    expect(loadPending()).toBeNull();
  });

  it("reuses the command_id after an unknown outcome, so a retry cannot duplicate the analysis", async () => {
    const create = vi.fn().mockRejectedValueOnce(err(0, "NETWORK_ERROR", true)).mockResolvedValue(receipt);
    const ids = ["id-1", "id-2"];
    const client = clientWith(create);
    await expect(createOrResume(client, "p", "TN-1", () => ids.shift()!)).rejects.toBeInstanceOf(ApiError);
    expect(loadPending()?.commandId).toBe("id-1");
    await createOrResume(client, "p", "TN-1", () => ids.shift()!);
    expect(create.mock.calls.map((c) => c[2])).toEqual(["id-1", "id-1"]);
  });

  it("uses a new command for a different selection", async () => {
    const create = vi.fn().mockRejectedValueOnce(err(503, "SERVICE_UNAVAILABLE", true)).mockResolvedValue(receipt);
    const ids = ["id-1", "id-2"];
    const client = clientWith(create);
    await createOrResume(client, "p", "TN-1", () => ids.shift()!).catch(() => undefined);
    await createOrResume(client, "p", "TN-2", () => ids.shift()!);
    expect(create.mock.calls.map((c) => c[2])).toEqual(["id-1", "id-2"]);
  });

  it("drops the command when the server definitively rejects it", async () => {
    const create = vi.fn().mockRejectedValue(err(404, "NOT_FOUND_OR_INACCESSIBLE", false));
    await createOrResume(clientWith(create), "p", "TN-1", () => "id-1").catch(() => undefined);
    expect(loadPending()).toBeNull();
  });

  it("keeps the command when authentication expired, so it can be replayed after sign-in", async () => {
    const create = vi.fn().mockRejectedValue(err(401, "UNAUTHENTICATED", false));
    await createOrResume(clientWith(create), "p", "TN-1", () => "id-1").catch(() => undefined);
    expect(loadPending()?.commandId).toBe("id-1");
  });
});

describe("resumePending", () => {
  it("returns null when nothing is pending", () => {
    expect(resumePending(clientWith(vi.fn()))).toBeNull();
  });
});
