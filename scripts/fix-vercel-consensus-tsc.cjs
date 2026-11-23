#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "src", "components", "DecisionScanner.tsx");
let src = fs.readFileSync(file, "utf8");

if (src.includes("topOutcome") && src.includes("notifyStrongConsensus") && !src.includes("agentConsensus?.side")) {
  console.log("already fixed");
  process.exit(0);
}

const badSide = "r.agentConsensus?.side";
if (!src.includes(badSide) && !src.includes("agentConsensus?.side")) {
  // maybe different pattern
  console.log("side property not found; scanning for notify block");
}

// Replace the whole consensus notify effect with a type-safe version
const startMarker = "  useEffect(() => {\n    if (typeof window === \"undefined\") return;\n    try {\n      const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];";
const idx = src.indexOf(startMarker);
if (idx < 0) {
  console.error("notify effect start not found");
  process.exit(1);
}
const endMarker = "  }, [agentReports, consensusMap, sessionTick, matches]);";
let end = src.indexOf(endMarker, idx);
if (end < 0) {
  // try without matches
  const alt = "  }, [agentReports, consensusMap, sessionTick]);";
  end = src.indexOf(alt, idx);
  if (end < 0) {
    console.error("notify effect end not found");
    process.exit(1);
  }
  const good = `  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];
      for (const r of agentReports) {
        const pct = consensusMap[r.matchId];
        if (typeof pct !== "number" || pct < 0.75) continue;
        const outcome = r.agentConsensus?.topOutcome;
        const selection =
          outcome === "1"
            ? "Casa"
            : outcome === "2"
              ? "Fora"
              : outcome === "X"
                ? "Empate"
                : r.agentConsensus?.topSelection ?? "Consenso";
        items.push({
          matchId: r.matchId,
          match: r.match || r.matchId,
          selection: String(selection),
          consensusPct: pct > 1 ? pct / 100 : pct,
        });
      }
      if (items.length) notifyStrongConsensus(items, window.localStorage);
    } catch {
      /* optional */
    }
  }, [agentReports, consensusMap, sessionTick]);
`;
  src = src.slice(0, idx) + good + src.slice(end + alt.length);
} else {
  const good = `  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];
      for (const r of agentReports) {
        const pct = consensusMap[r.matchId];
        if (typeof pct !== "number" || pct < 0.75) continue;
        const outcome = r.agentConsensus?.topOutcome;
        const selection =
          outcome === "1"
            ? "Casa"
            : outcome === "2"
              ? "Fora"
              : outcome === "X"
                ? "Empate"
                : r.agentConsensus?.topSelection ?? "Consenso";
        items.push({
          matchId: r.matchId,
          match: r.match || r.matchId,
          selection: String(selection),
          consensusPct: pct > 1 ? pct / 100 : pct,
        });
      }
      if (items.length) notifyStrongConsensus(items, window.localStorage);
    } catch {
      /* optional */
    }
  }, [agentReports, consensusMap, sessionTick]);
`;
  src = src.slice(0, idx) + good + src.slice(end + endMarker.length);
}

fs.writeFileSync(file, src);
console.log("fixed DecisionScanner consensus types");
