import fs from "node:fs";
import path from "node:path";

const DIST_ASSETS = path.resolve(process.cwd(), "dist", "assets");

// Regression guardrails based on current baseline (entry index-*.js ~453 KB).
const MAX_ENTRY_CHUNK_BYTES = 540 * 1024;
const MAX_AGENT_ENGINE_BYTES = 450 * 1024;
const MAX_INTELLIGENCE_HUB_BYTES = 280 * 1024;

if (!fs.existsSync(DIST_ASSETS)) {
  console.error("dist/assets not found. Run npm run build first.");
  process.exit(1);
}

const files = fs
  .readdirSync(DIST_ASSETS)
  .filter((name) => name.endsWith(".js"))
  .map((name) => ({
    name,
    bytes: fs.statSync(path.join(DIST_ASSETS, name)).size,
  }));

const checks = [
  { label: "Entry chunk (index-*.js)", match: /^index-.*\.js$/, max: MAX_ENTRY_CHUNK_BYTES },
  { label: "Agent engine chunk", match: /^agent-engine-.*\.js$/, max: MAX_AGENT_ENGINE_BYTES },
  { label: "IntelligenceHub chunk", match: /^IntelligenceHub-.*\.js$/, max: MAX_INTELLIGENCE_HUB_BYTES },
];

let failed = false;
for (const check of checks) {
  const found = files.find((f) => check.match.test(f.name));
  if (!found) continue;
  const kb = (found.bytes / 1024).toFixed(1);
  const maxKb = (check.max / 1024).toFixed(0);
  if (found.bytes > check.max) {
    console.error(`FAIL ${check.label}: ${found.name} is ${kb} KB (limit ${maxKb} KB)`);
    failed = true;
  } else {
    console.log(`OK   ${check.label}: ${found.name} is ${kb} KB (limit ${maxKb} KB)`);
  }
}

const totalBytes = files.reduce((sum, f) => sum + f.bytes, 0);
console.log(`INFO Total JS chunks (${files.length} files): ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);

if (failed) {
  process.exit(1);
}
