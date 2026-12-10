import type { AgentClient } from "./client";
import { createHttpClient } from "./httpClient";
import type { MockClient } from "./mock/mockClient";

export type AppClient = AgentClient & { mock?: MockClient };

/**
 * The mock module and its fixtures are bundled only when VITE_API_MODE=mock;
 * production builds use the live client and contain no fixture data.
 */
export async function createClient(scenario: string | null): Promise<AppClient> {
  if (import.meta.env.VITE_API_MODE === "mock") {
    const { createMockClient, listScenarios } = await import("./mock/mockClient");
    const valid = listScenarios().some((s) => s.name === scenario);
    const client = createMockClient(valid && scenario ? scenario : "refinement");
    return Object.assign(client, { mock: client });
  }
  return createHttpClient();
}
