#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const root = path.resolve(__dirname, "..");
const partsDir = path.join(root, "scripts", "scanner-backup");
const files = ["part0.b64", "part1.b64", "part2.b64", "part3.b64"];
const b64 = files.map((f) => fs.readFileSync(path.join(partsDir, f), "utf8").trim()).join("");
const out = zlib.inflateSync(Buffer.from(b64, "base64"));
const target = path.join(root, "src", "components", "DecisionScanner.tsx");
fs.writeFileSync(target, out);
console.log("Restored DecisionScanner.tsx (" + out.length + " bytes) -> " + target);
