#!/usr/bin/env node
/** Corrige erros TS conhecidos que quebram o build Vercel. */
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");

function fixDecisionScanner() {
  const file = path.join(root, "src", "components", "DecisionScanner.tsx");
  let src = fs.readFileSync(file, "utf8");
  if (!src.includes("notifyStrongConsensus")) {
    console.log("scanner: no consensus notify block");
    return;
  }

  // Remove the entire consensus notify useEffect (fragile) and replace with type-safe version
  const start = src.indexOf(
    "  useEffect(() => {\n    if (typeof window === \"undefined\") return;\n    try {\n      const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];"
  );
  if (start < 0) {
    console.log("scanner: notify effect not found by marker");
    // fallback simple replaces
    if (src.includes("agentConsensus?.side")) {
      src = src.replace(/r\.agentConsensus\?\.side/g, "r.agentConsensus?.topOutcome");
      src = src.replace(/const side = /g, "const outcome = ");
      src = src.replace(/side === "home"/g, 'outcome === "1"');
      src = src.replace(/side === "away"/g, 'outcome === "2"');
      src = src.replace(/side === "draw"/g, 'outcome === "X"');
      fs.writeFileSync(file, src);
      console.log("scanner: fallback replace applied");
    }
    return;
  }

  // Find matching end of this useEffect — look for dependency array after start
  const endCandidates = [
    "  }, [agentReports, consensusMap, sessionTick, matches]);",
    "  }, [agentReports, consensusMap, sessionTick]);",
  ];
  let end = -1;
  let endLen = 0;
  for (const c of endCandidates) {
    const i = src.indexOf(c, start);
    if (i >= 0 && (end < 0 || i < end)) {
      end = i;
      endLen = c.length;
    }
  }
  if (end < 0) {
    console.error("scanner: could not find end of notify effect");
    process.exit(1);
  }

  const replacement = `  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const items: Array<{ match: string; selection: string; consensusPct: number; matchId: string }> = [];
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
      if (items.length) notifyStrongConsensus(items, window.localStorage);
    } catch {
      /* optional */
    }
  }, [agentReports, consensusMap, sessionTick, matches]);
`;

  src = src.slice(0, start) + replacement + src.slice(end + endLen);
  fs.writeFileSync(file, src);
  console.log("scanner: consensus notify fixed (topOutcome)");
}

function stripTsExtensionsInSrc() {
  // Some bundlers/ts configs choke on .ts in imports from non-test files
  // Only strip in our recently added lib files if needed — keep as-is if project uses allowImportingTsExtensions
  const files = [
    "src/lib/bet-ledger-clv.ts",
    "src/lib/backtest.ts",
    "src/lib/multi-sport-gates.ts",
    "src/lib/scanner-side-effects.ts",
    "src/lib/live-side-effects.ts",
    "src/lib/agent-family-stats.ts",
  ];
  for (const rel of files) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) continue;
    let src = fs.readFileSync(file, "utf8");
    const next = src.replace(/from "(\.\.?\/[^"\n]+)\.ts"/g, 'from "$1"');
    if (next !== src) {
      fs.writeFileSync(file, next);
      console.log("stripped .ts extensions:", rel);
    }
  }
}

fixDecisionScanner();
stripTsExtensionsInSrc();
console.log("fix-vercel-build-v2 done");
