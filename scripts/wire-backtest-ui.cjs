#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "..", "src", "components", "BetPerformance.tsx");
let src = fs.readFileSync(file, "utf8");
let changed = false;

if (!src.includes('from "../lib/backtest"')) {
  src = src.replace(
    'import { settleBankrollBet } from "../lib/bankroll";',
    'import { settleBankrollBet } from "../lib/bankroll";\nimport { buildBacktestReport } from "../lib/backtest";'
  );
  changed = true;
}

if (!src.includes("buildBacktestReport(")) {
  const anchor =
    "  const clvReport = useMemo(() => buildClvReport(enrichedRecords), [enrichedRecords]);";
  if (!src.includes(anchor)) throw new Error("clvReport anchor missing");
  src = src.replace(
    anchor,
    anchor +
      "\n  const backtest = useMemo(() => buildBacktestReport(enrichedRecords), [enrichedRecords]);"
  );
  changed = true;
}

if (!src.includes("Holdout 30d")) {
  const kpiEnd =
    `          <div className="kpi-card">\n            <div className="kpi-head"><span>CLV médio</span><Clock3 size={17} /></div>`;
  // insert a fifth kpi after the 4th by finding status-text and kpi-grid end is hard;
  // inject a compact holdout card after the kpi-grid closing of the first block
  const marker =
    "            </small>\n          </div>\n        </div>\n\n        {clvReport.totalWithClv > 0 && (";
  if (!src.includes(marker)) {
    console.log("UI marker not found, skip panel");
  } else {
    const card = `
          <div className="kpi-card">
            <div className="kpi-head"><span>Holdout 30d</span><ChartNoAxesCombined size={17} /></div>
            <strong className={(backtest.holdout.roi ?? 0) >= 0 ? "text-positive" : "text-danger"}>
              {backtest.holdout.roi === null ? "—" : (backtest.holdout.roi * 100).toFixed(1) + "%"}
            </strong>
            <small>
              {backtest.holdout.n} liquidadas · {backtest.holdout.won}W {backtest.holdout.lost}L
            </small>
          </div>`;
    // insert before closing kpi-grid of first section — use CLV card end
    const clvCardEnd =
      "                : \"Sem closing lines ainda\"}\n            </small>\n          </div>\n        </div>";
    if (src.includes(clvCardEnd)) {
      src = src.replace(
        clvCardEnd,
        "                : \"Sem closing lines ainda\"}\n            </small>\n          </div>" +
          card +
          "\n        </div>"
      );
      changed = true;
    }
  }
}

if (changed) {
  fs.writeFileSync(file, src);
  console.log("backtest UI wired");
} else console.log("no changes");
