// Generates TypeScript types from the Frontend <-> Agent JSON Schema.
// The schema in src/contracts is the single source of truth; do not edit the output.
// Usage: node scripts/gen-types.mjs [--check]
import { compile } from "json-schema-to-typescript";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const schemaPath = resolve(here, "../../contracts/frontend-agent/contract.schema.json");
const outPath = resolve(here, "../src/api/generated/contract.ts");

const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
// Compile every definition, not only those reachable from the root union.
const ts = await compile(schema, "FrontendAgentContract", {
  cwd: dirname(schemaPath) + "/",
  unreachableDefinitions: true,
  additionalProperties: false,
  bannerComment:
    "/* AUTO-GENERATED from src/contracts/frontend-agent/contract.schema.json.\n * Run `npm run gen:types`. Do not edit by hand. */",
});

if (process.argv.includes("--check")) {
  const current = existsSync(outPath) ? readFileSync(outPath, "utf8") : "";
  if (current !== ts) {
    console.error("Generated contract types are out of date. Run `npm run gen:types`.");
    process.exit(1);
  }
  console.log("Contract types are up to date.");
} else {
  writeFileSync(outPath, ts);
  console.log(`Wrote ${outPath}`);
}
