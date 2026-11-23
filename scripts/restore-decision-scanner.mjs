#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const root = path.resolve(__dirname, "..");
const partsDir = path.join(root, "scripts", "scanner-backup");
const files = fs.readdirSync(partsDir).filter((f) => f.endsWith(".b64")).sort();
if (!files.length) {
  console.error("No .b64 parts found in", partsDir);
  process.exit(1);
}
const b64 = files.map((f) => fs.readFileSync(path.join(partsDir, f), "utf8").replace(/\s+/g, "")).join("");
const out = zlib.inflateSync(Buffer.from(b64, "base64"));
const target = path.join(root, "src", "components", "DecisionScanner.tsx");
fs.writeFileSync(target, out);
console.log("Restored DecisionScanner.tsx (" + out.length + " bytes)");
console.log("Next: git add src/components/DecisionScanner.tsx && git commit && git push");
