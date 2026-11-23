#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "src", "components", "DecisionScanner.tsx");
let src = fs.readFileSync(file, "utf8");

if (src.includes("agentConsensus?.topOutcome")) {
  console.log("already fixed");
  process.exit(0);
}

if (!src.includes("agentConsensus?.side")) {
  console.error("expected agentConsensus?.side not found");
  process.exit(1);
}

// Surgical replacements
src = src.replace(
  /const side = r\.agentConsensus\?\.side;\s*\n\s*const selection =\s*\n\s*side === "home"\s*\n\s*\? m\?\.home \?\? "Casa"\s*\n\s*: side === "away"\s*\n\s*\? m\?\.away \?\? "Fora"\s*\n\s*: side === "draw"\s*\n\s*\? "Empate"\s*\n\s*: "Consenso";/,
  `const outcome = r.agentConsensus?.topOutcome;
        const selection =
          outcome === "1"
            ? m?.home ?? "Casa"
            : outcome === "2"
              ? m?.away ?? "Fora"
              : outcome === "X"
                ? "Empate"
                : r.agentConsensus?.topSelection ?? "Consenso";`
);

if (src.includes("agentConsensus?.side")) {
  // fallback line-by-line style replace
  src = src.replace(/r\.agentConsensus\?\.side/g, "r.agentConsensus?.topOutcome");
  src = src.replace(/side === "home"/g, 'outcome === "1"');
  src = src.replace(/side === "away"/g, 'outcome === "2"');
  src = src.replace(/side === "draw"/g, 'outcome === "X"');
  src = src.replace(/const side = r\.agentConsensus\?\.topOutcome;/, "const outcome = r.agentConsensus?.topOutcome;");
}

if (src.includes("agentConsensus?.side") || /\bside ===/.test(src) && src.includes("notifyStrongConsensus")) {
  // last resort: replace the notify effect body completely via markers
  const a = src.indexOf("const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];");
  const b = src.indexOf("if (items.length) notifyStrongConsensus(items, window.localStorage);");
  if (a < 0 || b < 0) {
    console.error("markers missing after partial fix");
    process.exit(1);
  }
  const body = `const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];
      for (const r of agentReports) {
        const pct = consensusMap[r.matchId];
        if (typeof pct !== "number" || pct < 0.75) continue;
        const m = matches.find((x) => x.id === r.matchId);
        const outcome = r.agentConsensus?.topOutcome;
        const selection =
          outcome === "1"
            ? m?.home ?? "Casa"
            : outcome === "2"
              ? m?.away ?? "Fora"
              : outcome === "X"
                ? "Empate"
                : r.agentConsensus?.topSelection ?? "Consenso";
        items.push({
          matchId: r.matchId,
          match: m ? \`\${m.home} vs \${m.away}\` : r.match || r.matchId,
          selection: String(selection),
          consensusPct: pct > 1 ? pct / 100 : pct,
        });
      }
      `;
  src = src.slice(0, a) + body + src.slice(b);
}

fs.writeFileSync(file, src);
if (src.includes("agentConsensus?.side")) {
  console.error("still has side");
  process.exit(1);
}
console.log("fixed");
