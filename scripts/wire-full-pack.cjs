#!/usr/bin/env node
/** Wire DecisionScanner consensus notify + BetPerformance persist CLV / equityCurve. */
const fs = require("fs");
const path = require("path");
const root = path.resolve(__dirname, "..");

function patchScanner() {
  const file = path.join(root, "src", "components", "DecisionScanner.tsx");
  let src = fs.readFileSync(file, "utf8");
  let changed = false;

  if (!src.includes("notifyStrongConsensus") && !src.includes("notifyScannerStrongConsensus")) {
    if (src.includes('import { notifyActionableTips } from "../lib/app-notifications";')) {
      src = src.replace(
        'import { notifyActionableTips } from "../lib/app-notifications";',
        'import { notifyActionableTips, notifyStrongConsensus } from "../lib/app-notifications";'
      );
      changed = true;
    }
  }

  // After derivedConsensus is computed, notify strong consensus once per sessionTick cycle
  if (!src.includes("notifyStrongConsensus(") && !src.includes("notifyScannerStrongConsensus(")) {
    const anchor =
      "  const consensusMap = derivedConsensus;\n  const lineAlerts = derivedAlerts;";
    if (!src.includes(anchor)) throw new Error("consensusMap anchor not found");
    const effect = `
  useEffect(() => {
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
  }, [agentReports, consensusMap, sessionTick]);
`;
    // Fix: consensusMap is defined after - need to place effect after consensusMap
    src = src.replace(
      anchor,
      anchor + effect
    );
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(file, src);
    console.log("Patched DecisionScanner consensus notify");
  } else console.log("DecisionScanner already has consensus notify");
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

  if (!src.includes("buildBacktestReport")) {
    src = src.replace(
      'import { settleBankrollBet } from "../lib/bankroll";',
      'import { settleBankrollBet } from "../lib/bankroll";\nimport { buildBacktestReport } from "../lib/backtest";'
    );
    changed = true;
  }

  // persist CLV after load / bus refresh
  if (!src.includes("persistLocalClvToLedger(window.localStorage)")) {
    const old = 'const refreshFromBus = () => setRecords(loadBetLedger(window.localStorage));';
    const neu = `const refreshFromBus = () => {
      try { persistLocalClvToLedger(window.localStorage); } catch { /* */ }
      setRecords(loadBetLedger(window.localStorage));
    };`;
    if (!src.includes(old)) throw new Error("refreshFromBus not found");
    src = src.replace(old, neu);
    changed = true;
  }

  // equityCurve
  if (src.includes("const settled = records\n      .filter((r) => r.status === \"won\"")) {
    src = src.replace(
      "const settled = records\n      .filter((r) => r.status === \"won\" || r.status === \"lost\")",
      "const settled = enrichedRecords\n      .filter((r) => r.status === \"won\" || r.status === \"lost\")"
    );
    src = src.replace(
      "}, [records]);\n\n  const submit",
      "}, [enrichedRecords]);\n\n  const submit"
    );
    changed = true;
  }

  // backtest memo
  if (!src.includes("buildBacktestReport(")) {
    const anchor =
      "  const clvReport = useMemo(() => buildClvReport(enrichedRecords), [enrichedRecords]);";
    if (!src.includes(anchor)) {
      // try without enriched
      const a2 = "  const clvReport = useMemo(() => buildClvReport(records), [records]);";
      if (src.includes(a2)) {
        src = src.replace(
          a2,
          a2 +
            "\n  const backtest = useMemo(() => buildBacktestReport(enrichedRecords ?? records), [enrichedRecords, records]);"
        );
      } else throw new Error("clvReport anchor not found");
    } else {
      src = src.replace(
        anchor,
        anchor +
          "\n  const backtest = useMemo(() => buildBacktestReport(enrichedRecords), [enrichedRecords]);"
      );
    }
    changed = true;
  }

  // simple backtest KPI block after CLV kpi if not present
  if (!src.includes("Backtest holdout") && src.includes("CLV médio")) {
    // insert a small holdout line in the CLV card small text is too invasive; skip UI for safety
    console.log("skip UI backtest panel (metrics available via backtest memo)");
  }

  if (changed) {
    fs.writeFileSync(file, src);
    console.log("Patched BetPerformance");
  } else console.log("BetPerformance already patched");
}

patchScanner();
patchBetPerformance();
console.log("wire-full-pack done");
