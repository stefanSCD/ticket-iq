// Fails when a live production bundle contains fixture data or credential-like strings.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dist = resolve(dirname(fileURLToPath(import.meta.url)), "../dist");
const forbidden = [/csrf-fixture-token/, /user-author-001/, /api[_-]?key/i, /Bearer\s+[A-Za-z0-9._-]{16,}/];
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
let bad = 0;
for (const f of walk(dist).filter((f) => /\.(js|html|css)$/.test(f))) {
  const text = readFileSync(f, "utf8");
  for (const re of forbidden) if (re.test(text)) { console.error(`${f}: matches ${re}`); bad++; }
}
if (bad) process.exit(1);
console.log("Bundle check passed: no fixtures or credential-like strings.");
