#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "src", "components", "DecisionScanner.tsx");
let src = fs.readFileSync(file, "utf8");
const bad = `  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];
      for (const r of agentReports) {
        const pct = consensusMap[r.matchId];
        if (typeof pct !== "number" || pct < 0.75) continue;
        const side = r.agentConsensus?.side;
        const selection =
          side === "home" ? r.home ?? "Casa" : side === "away" ? r.away ?? "Fora" : side === "draw" ? "Empate" : "Consenso";
        items.push({
          matchId: r.matchId,
          match: r.match ?? \`\${r.home ?? "?"} vs \${r.away ?? "?"}\`,
          selection: String(selection),
          consensusPct: pct > 1 ? pct / 100 : pct,
        });
      }
      if (items.length) notifyStrongConsensus(items, window.localStorage);
    } catch {
      /* optional */
    }
  }, [agentReports, consensusMap, sessionTick]);`;

const good = `  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];
      for (const r of agentReports) {
        const pct = consensusMap[r.matchId];
        if (typeof pct !== "number" || pct < 0.75) continue;
        const m = matches.find((x) => x.id === r.matchId);
        const side = r.agentConsensus?.side;
        const selection =
          side === "home"
            ? m?.home ?? "Casa"
            : side === "away"
              ? m?.away ?? "Fora"
              : side === "draw"
                ? "Empate"
                : "Consenso";
        items.push({
          matchId: r.matchId,
          match: m ? \`\${m.home} vs \${m.away}\` : r.matchId,
          selection: String(selection),
          consensusPct: pct > 1 ? pct / 100 : pct,
        });
      }
      if (items.length) notifyStrongConsensus(items, window.localStorage);
    } catch {
      /* optional */
    }
  }, [agentReports, consensusMap, sessionTick, matches]);`;

if (src.includes("m?.home ?? \"Casa\"")) {
  console.log("already fixed");
  process.exit(0);
}
if (!src.includes("notifyStrongConsensus(items")) {
  console.error("block not found");
  process.exit(1);
}
// replace by finding start/end
const start = src.indexOf("  useEffect(() => {\n    if (typeof window === \"undefined\") return;\n    try {\n      const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];");
if (start < 0) {
  console.error("start not found");
  process.exit(1);
}
const endMarker = "  }, [agentReports, consensusMap, sessionTick]);";
const end = src.indexOf(endMarker, start);
if (end < 0) {
  console.error("end not found");
  process.exit(1);
}
src = src.slice(0, start) + good + src.slice(end + endMarker.length);
fs.writeFileSync(file, src);
console.log("fixed consensus notify");
