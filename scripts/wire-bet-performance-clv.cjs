#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "src", "components", "BetPerformance.tsx");
let src = fs.readFileSync(file, "utf8");
let changed = false;

if (!src.includes("enrichBetsWithLocalClv")) {
  const imp = 'import { buildClvReport, buildPerformanceExportRows } from "../lib/bet-ledger-clv";';
  if (!src.includes(imp)) throw new Error("import bet-ledger-clv not found");
  src = src.replace(
    imp,
    'import { buildClvReport, buildPerformanceExportRows, enrichBetsWithLocalClv } from "../lib/bet-ledger-clv";'
  );
  changed = true;
}

if (!src.includes("enrichedRecords")) {
  const block = `  const metrics = useMemo(() => calculateBetMetrics(records), [records]);\n  const clvReport = useMemo(() => buildClvReport(records), [records]);\n  const ordered = useMemo(\n    () => [...records].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)),\n    [records]\n  );`;
  const next = `  const enrichedRecords = useMemo(() => {\n    if (typeof window === "undefined") return records;\n    return enrichBetsWithLocalClv(window.localStorage, records);\n  }, [records]);\n\n  const metrics = useMemo(() => calculateBetMetrics(enrichedRecords), [enrichedRecords]);\n  const clvReport = useMemo(() => buildClvReport(enrichedRecords), [enrichedRecords]);\n  const ordered = useMemo(\n    () => [...enrichedRecords].sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt)),\n    [enrichedRecords]\n  );`;
  if (!src.includes(block)) throw new Error("metrics/clv/ordered block not found");
  src = src.replace(block, next);
  changed = true;
}

if (changed) {
  fs.writeFileSync(file, src);
  console.log("Patched BetPerformance.tsx");
} else {
  console.log("BetPerformance already wired");
}
