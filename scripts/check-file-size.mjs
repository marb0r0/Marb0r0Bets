import fs from "node:fs";
import path from "node:path";

const TARGET_DIRS = ["src", "server", "api"];
const WARN_LINES = 2500;
const HARD_LIMIT_LINES = 8000;

function walk(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      walk(full, results);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const files = TARGET_DIRS.flatMap((d) => walk(path.resolve(process.cwd(), d)));
const oversized = [];
let failed = false;

for (const file of files) {
  const rel = path.relative(process.cwd(), file);
  const lines = fs.readFileSync(file, "utf-8").split(/\r?\n/).length;
  if (lines > HARD_LIMIT_LINES) {
    console.error(`FAIL ${rel}: ${lines} lines (hard limit ${HARD_LIMIT_LINES})`);
    failed = true;
  } else if (lines > WARN_LINES) {
    oversized.push({ rel, lines });
  }
}

oversized.sort((a, b) => b.lines - a.lines);
for (const item of oversized) {
  console.warn(`WARN ${item.rel}: ${item.lines} lines (refactoring target <= ${WARN_LINES})`);
}
console.log(`INFO Checked ${files.length} TS/TSX files (${oversized.length} above warning target).`);

if (failed) process.exit(1);
