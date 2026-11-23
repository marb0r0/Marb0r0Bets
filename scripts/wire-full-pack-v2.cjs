#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");

function patchScanner() {
  const file = path.join(root, "src", "components", "DecisionScanner.tsx");
  let src = fs.readFileSync(file, "utf8");
  let changed = false;

  if (!src.includes("notifyStrongConsensus")) {
    if (!src.includes('import { notifyActionableTips } from "../lib/app-notifications";')) {
      throw new Error("notifyActionableTips import missing");
    }
    src = src.replace(
      'import { notifyActionableTips } from "../lib/app-notifications";',
      'import { notifyActionableTips, notifyStrongConsensus } from "../lib/app-notifications";'
    );
    changed = true;
  }

  if (!src.includes("notifyStrongConsensus(items")) {
    const anchor = "  const consensusMap = derivedConsensus;\n  const lineAlerts = derivedAlerts;";
    if (!src.includes(anchor)) throw new Error("consensus anchor missing");
    const effect = `
  useEffect(() => {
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
  }, [agentReports, consensusMap, sessionTick, matches]);
`;
    src = src.replace(anchor, anchor + effect);
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(file, src);
    console.log("scanner patched");
  } else console.log("scanner ok");
}

function patchBetPerformance() {
  const file = path.join(root, "src", "components", "BetPerformance.tsx");
  let src = fs.readFileSync(file, "utf8");
  let changed = false;

  if (!src.includes("persistLocalClvToLedger")) {
    src = src.replace(
      'import { buildClvReport, buildPerformanceExportRows, enrichBetsWithLocalClv } from "../lib/bet-ledger-clv";',
      'import { buildClvReport, buildPerformanceExportRows, enrichBetsWithLocalClv, persistLocalClvToLedger } from "../lib/bet-ledger-clv";'
    );
    changed = true;
  }

  if (!src.includes("persistLocalClvToLedger(window.localStorage)")) {
    const old = "const refreshFromBus = () => setRecords(loadBetLedger(window.localStorage));";
    const neu = `const refreshFromBus = () => {
      try { persistLocalClvToLedger(window.localStorage); } catch { /* */ }
      setRecords(loadBetLedger(window.localStorage));
    };`;
    if (!src.includes(old)) throw new Error("refreshFromBus missing");
    src = src.replace(old, neu);
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(file, src);
    console.log("BetPerformance patched");
  } else console.log("BetPerformance ok");
}

patchScanner();
patchBetPerformance();
console.log("done");
