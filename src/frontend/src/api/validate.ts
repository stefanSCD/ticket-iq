import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";

// All contract schemas, because the Frontend schema $refs the Jira and RAG ones by relative path.
const modules = import.meta.glob("../../../contracts/*/contract.schema.json", {
  eager: true,
  import: "default",
}) as Record<string, object>;

const BASE = "https://ticketiq.invalid/contracts/";

function schemaId(contract: string): string {
  return `${BASE}${contract}/contract.schema.json`;
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
for (const [path, schema] of Object.entries(modules)) {
  const contract = /contracts\/([^/]+)\/contract\.schema\.json$/.exec(path)?.[1];
  if (contract) ajv.addSchema({ ...schema, $id: schemaId(contract) });
}

export class ContractViolation extends Error {
  constructor(
    public readonly definition: string,
    public readonly details: string,
  ) {
    super(`Payload does not match ${definition}: ${details}`);
    this.name = "ContractViolation";
  }
}

/** Validate `data` against a `$defs` entry of the Frontend-Agent contract and return it typed. */
export function parseAs<T>(definition: string, data: unknown): T {
  const validate = ajv.getSchema(`${schemaId("frontend-agent")}#/$defs/${definition}`);
  if (!validate) throw new ContractViolation(definition, "unknown definition");
  if (!validate(data)) {
    const details = (validate.errors ?? [])
      .slice(0, 5)
      .map((e) => `${e.instancePath || "/"} ${e.message ?? ""}`.trim())
      .join("; ");
    throw new ContractViolation(definition, details);
  }
  return data as T;
}
