import bundle from "../../../contracts/frontend-agent/examples.json";
import { parseAs } from "../api/validate";

interface Fixture { name: string; schema: string; payload: unknown }

describe("contract fixtures", () => {
  const examples = (bundle as { examples: Fixture[] }).examples;

  it("has fixtures", () => {
    expect(examples.length).toBeGreaterThan(40);
  });

  it.each(examples.map((e) => [e.name, e] as const))("%s validates against its schema", (_name, fixture) => {
    expect(() => parseAs(fixture.schema, fixture.payload)).not.toThrow();
  });

  it("rejects a payload that breaks the contract", () => {
    const boot = examples.find((e) => e.schema === "BootstrapResponse")!;
    expect(() => parseAs("BootstrapResponse", { ...(boot.payload as object), csrf_token: "" })).toThrow();
    expect(() => parseAs("BootstrapResponse", { ...(boot.payload as object), extra: 1 })).toThrow();
  });
});
