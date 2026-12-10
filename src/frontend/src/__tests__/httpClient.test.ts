import bundle from "../../../contracts/frontend-agent/examples.json";
import { ApiError } from "../api/errors";
import { createHttpClient } from "../api/httpClient";

interface Fixture { schema: string; payload: unknown; http_status?: number; name: string }
const examples = (bundle as { examples: Fixture[] }).examples;
const payloadOf = (schema: string, status?: number) =>
  examples.find((e) => e.schema === schema && (status === undefined || e.http_status === status))!.payload;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("http client", () => {
  it("uses the session cookie, keeps the CSRF token in memory and sends it on POST only", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(payloadOf("BootstrapResponse")))
      .mockResolvedValueOnce(json(payloadOf("CommandReceipt"), 202));
    const client = createHttpClient("/api/v1", fetchMock);

    await client.bootstrap();
    await client.createSession("project-toolnest-demo", "TN-123", "cmd-1");

    const [getUrl, getInit] = fetchMock.mock.calls[0]!;
    const [postUrl, postInit] = fetchMock.mock.calls[1]!;
    expect(getUrl).toBe("/api/v1/bootstrap");
    expect(getInit?.credentials).toBe("same-origin");
    expect((getInit?.headers as Record<string, string>)["X-CSRF-Token"]).toBeUndefined();
    expect(postUrl).toBe("/api/v1/sessions");
    expect((postInit?.headers as Record<string, string>)["X-CSRF-Token"]).toBe("csrf-fixture-token");
    expect(JSON.parse(postInit?.body as string)).toMatchObject({
      contract_version: "1.0",
      project_ref: "project-toolnest-demo",
      ticket_selector: "TN-123",
    });
    expect(Object.keys(postInit?.headers as object)).not.toContain("Authorization");
  });

  it("sends the caller's command_id unchanged so a retry is a replay", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => json(payloadOf("CommandReceipt"), 202));
    const client = createHttpClient("/api/v1", fetchMock);
    await client.createSession("p", "A-1", "cmd-7");
    await client.createSession("p", "A-1", "cmd-7");
    const bodies = fetchMock.mock.calls.map((c) => c[1]?.body as string);
    expect(bodies[0]).toBe(bodies[1]);
    expect(JSON.parse(bodies[0]!).command_id).toBe("cmd-7");
  });

  it("maps contract error responses to ApiError", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json(payloadOf("ErrorResponse", 503), 503));
    const client = createHttpClient("/api/v1", fetchMock);
    const err = await client.getSession("session-001").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("SERVICE_UNAVAILABLE");
    expect(err.retryable).toBe(true);
  });

  it("flags a 200 response that violates the contract", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(json({ ok: true }));
    const err = await createHttpClient("/api/v1", fetchMock).getSession("s").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("CONTRACT_VIOLATION");
  });

  it("reports network failures as retryable", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("offline"));
    const err = await createHttpClient("/api/v1", fetchMock).bootstrap().catch((e) => e);
    expect(err.code).toBe("NETWORK_ERROR");
    expect(err.retryable).toBe(true);
  });
});
