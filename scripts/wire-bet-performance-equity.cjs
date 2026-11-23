#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "src", "components", "BetPerformance.tsx");
let src = fs.readFileSync(file, "utf8");
if (src.includes("const settled = enrichedRecords")) {
  console.log("already fixed");
  process.exit(0);
}
const old = `  const equityCurve = useMemo(() => {
    const settled = records
      .filter((r) => r.status === "won" || r.status === "lost")`;
const neu = `  const equityCurve = useMemo(() => {
    const settled = enrichedRecords
      .filter((r) => r.status === "won" || r.status === "lost")`;
if (!src.includes(old)) {
  console.error("anchor not found");
  process.exit(1);
}
src = src.replace(old, neu);
src = src.replace(
  `    });
  }, [records]);

  const submit`,
  `    });
  }, [enrichedRecords]);

  const submit`
);
fs.writeFileSync(file, src);
console.log("equityCurve fixed");
