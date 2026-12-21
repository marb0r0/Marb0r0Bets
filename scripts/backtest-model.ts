/**
 * Backtest walk-forward do modelo de futebol contra o mercado sem margem.
 *
 * Uso:
 *   npm run backtest:model -- ficheiro1.csv [ficheiro2.csv ...] [--warmup=150] [--weight-split=0.5]
 *
 * Formato esperado: CSV do football-data.co.uk (colunas Date, HomeTeam, AwayTeam, FTHG, FTAG,
 * e odds de fecho PSCH/PSCD/PSCA, ou B365CH/CD/CA, ou odds B365H/D/A como último recurso).
 *
 * Para cada jogo, o modelo só vê jogos anteriores à data (sem fuga de informação).
 * O peso do blend é ajustado na primeira parte das previsões e avaliado na segunda.
 */
import fs from "node:fs";
import path from "node:path";
import { estimateHistoricalTeamStrength, type HistoricalMatchResult } from "../src/lib/team-strength.ts";
import { scoreMatrix, summarize } from "../src/lib/football.ts";
import { FOOTBALL_STRENGTH_PARAMS } from "../src/lib/model-evidence.ts";
import { shinFairProbabilities } from "../src/lib/evolution-agents.ts";
import {
  fitBlendWeight,
  logLossTriple,
  logPool,
  pairedBootstrapMeanDiff,
  scoreForecasts,
  type OutcomeIndex,
  type ScoredForecast,
  type Triple,
} from "../src/lib/forecast-metrics.ts";

type Row = Record<string, string>;

function parseCsv(text: string): Row[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const header = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cells = line.split(",");
    const row: Row = {};
    header.forEach((h, i) => (row[h] = (cells[i] ?? "").trim()));
    return row;
  });
}

function parseDate(value: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(value);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const d = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[1]), 12));
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

function pickOdds(row: Row): [number, number, number] | null {
  const sets = [
    ["PSCH", "PSCD", "PSCA"],
    ["B365CH", "B365CD", "B365CA"],
    ["AvgCH", "AvgCD", "AvgCA"],
    ["B365H", "B365D", "B365A"],
  ];
  for (const set of sets) {
    const v = set.map((k) => Number(row[k]));
    if (v.every((x) => Number.isFinite(x) && x > 1)) return [v[0], v[1], v[2]];
  }
  return null;
}

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  const v = hit ? Number(hit.split("=")[1]) : fallback;
  return Number.isFinite(v) ? v : fallback;
}

type Fixture = HistoricalMatchResult & { odds: [number, number, number] | null };

function loadFixtures(files: string[]): Fixture[] {
  const out: Fixture[] = [];
  for (const file of files) {
    const league = path.basename(file).split(/[._-]/)[0] || "liga";
    for (const row of parseCsv(fs.readFileSync(file, "utf8"))) {
      const kickoff = parseDate(row.Date ?? "");
      const hg = Number(row.FTHG);
      const ag = Number(row.FTAG);
      if (!kickoff || !row.HomeTeam || !row.AwayTeam || !Number.isInteger(hg) || !Number.isInteger(ag)) continue;
      out.push({ leagueId: league, kickoff, home: row.HomeTeam, away: row.AwayTeam, homeGoals: hg, awayGoals: ag, odds: pickOdds(row) });
    }
  }
  return out.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
}

function fmt(n: number | undefined, d = 4): string {
  return n === undefined ? "-" : n.toFixed(d);
}

function main(): void {
  const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (files.length === 0) {
    console.error("Indica pelo menos um CSV do football-data.co.uk.");
    process.exit(1);
  }
  const warmup = arg("warmup", 150);
  const split = Math.min(0.9, Math.max(0.2, arg("weight-split", 0.5)));
  const fixtures = loadFixtures(files);
  console.log(`Jogos carregados: ${fixtures.length}`);

  const history: HistoricalMatchResult[] = [];
  const scored: ScoredForecast[] = [];
  let i = 0;
  while (i < fixtures.length) {
    // Jogos no mesmo dia partilham o mesmo histórico (sem fuga entre eles).
    let j = i;
    while (j < fixtures.length && fixtures[j].kickoff === fixtures[i].kickoff) j++;
    for (let k = i; k < j; k++) {
      const f = fixtures[k];
      if (history.length < warmup || !f.odds) continue;
      const est = estimateHistoricalTeamStrength(history, f, { halfLifeDays: arg("half-life", FOOTBALL_STRENGTH_PARAMS.halfLifeDays), priorWeight: arg("prior", FOOTBALL_STRENGTH_PARAMS.priorWeight) });
      if (!est.eligible || est.homeXg === null || est.awayXg === null) continue;
      const result = summarize(scoreMatrix(est.homeXg, est.awayXg, est.empiricalRho ?? -0.1));
      const model: Triple = { home: result.home, draw: result.draw, away: result.away };
      const fair = shinFairProbabilities(f.odds);
      const market: Triple = { home: fair.home, draw: fair.draw, away: fair.away };
      const outcome: OutcomeIndex = f.homeGoals > f.awayGoals ? 0 : f.homeGoals === f.awayGoals ? 1 : 2;
      scored.push({ model, market, outcome });
    }
    for (let k = i; k < j; k++) history.push(fixtures[k]);
    i = j;
  }

  if (scored.length < 100) {
    console.error(`Apenas ${scored.length} previsões comparáveis; são necessárias pelo menos 100.`);
    process.exit(2);
  }

  const cut = Math.floor(scored.length * split);
  const fitSet = scored.slice(0, cut);
  const testSet = scored.slice(cut);
  const fit = fitBlendWeight(fitSet);
  const weight = fit?.weight ?? 0;
  console.log(`Peso do modelo ajustado (jogos 1-${cut}): ${weight}`);

  const rows = {
    modelo: testSet.map((r) => ({ p: r.model, outcome: r.outcome })),
    mercado: testSet.map((r) => ({ p: r.market, outcome: r.outcome })),
    blend: testSet.map((r) => ({ p: logPool(r.model, r.market, weight), outcome: r.outcome })),
  };
  console.log(`\nAvaliação fora da amostra (n=${testSet.length})`);
  console.log("fonte    | Brier  | LogLoss | RPS");
  for (const [name, r] of Object.entries(rows)) {
    const s = scoreForecasts(r)!;
    console.log(`${name.padEnd(8)} | ${fmt(s.brier)} | ${fmt(s.logLoss)}  | ${fmt(s.rps)}`);
  }

  for (const [label, key] of [["modelo", "modelo"], ["blend", "blend"]] as const) {
    const diffs = testSet.map((r, idx) => logLossTriple(rows[key][idx].p, r.outcome) - logLossTriple(r.market, r.outcome));
    const ci = pairedBootstrapMeanDiff(diffs);
    if (ci) {
      const verdict = ci.high < 0 ? "MELHOR que o mercado" : ci.low > 0 ? "PIOR que o mercado" : "sem diferença significativa";
      console.log(`LogLoss ${label} - mercado: ${fmt(ci.mean, 5)} IC95% [${fmt(ci.low, 5)}, ${fmt(ci.high, 5)}] → ${verdict}`);
    }
  }
}

main();
