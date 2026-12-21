/**
 * Backtest das picks: passa jogos passados pelo motor real (modelo → ensemble → buildDecisionScan)
 * e compara o acerto previsto com o real, o ROI e o intervalo de confiança.
 *
 * Uso:
 *   npm run backtest:picks -- Matches.csv [outro.csv ...] [--leagues=P1,E0] [--from=2023-07-01] [--history-days=730] [--out=picks.csv]
 *
 * Aceita CSV do football-data.co.uk (Date, HomeTeam, FTHG, B365H, MaxH...) e o Matches.csv agregado de
 * github.com/xgabora/Club-Football-Match-Data-2000-2025 (MatchDate, FTHome, OddHome, MaxHome...).
 *
 * Cada jogo só vê resultados de dias anteriores. Os agentes, lesões e regras diárias não são simulados,
 * porque não existe histórico pré-jogo desses dados.
 */
import fs from "node:fs";
import path from "node:path";
import { buildDecisionScan } from "../src/lib/decision-engine.ts";
import { applyHistoricalStrengthToMatch, type MatchView } from "../src/lib/football.ts";
import { pairedBootstrapMeanDiff } from "../src/lib/forecast-metrics.ts";
import type { HistoricalMatchResult } from "../src/lib/team-strength.ts";

type Prices = [number, number, number];
type Fixture = HistoricalMatchResult & { day: string; odds: Prices | null; best: Prices | null };
type Pick = { day: string; league: string; won: boolean; odds: number; bestOdds: number; predicted: number; market: number };

const DAY_MS = 86_400_000;
const option = (name: string): string | null =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;

function isoDay(value: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(value);
  if (!m) return null;
  return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

function load(file: string): Fixture[] {
  const lines = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
  const header = (lines.shift() ?? "").split(",").map((h) => h.trim());
  const out: Fixture[] = [];
  for (const line of lines) {
    const cells = line.split(",");
    const text = (...names: string[]): string => {
      for (const name of names) {
        const value = cells[header.indexOf(name)]?.trim();
        if (value) return value;
      }
      return "";
    };
    const num = (...names: string[]): number => {
      const value = text(...names);
      return value === "" ? NaN : Number(value);
    };
    const prices = (h: string[], d: string[], a: string[]): Prices | null => {
      const row: Prices = [num(...h), num(...d), num(...a)];
      return row.every((v) => Number.isFinite(v) && v > 1) ? row : null;
    };
    const day = isoDay(text("MatchDate", "Date"));
    const homeGoals = num("FTHome", "FTHG");
    const awayGoals = num("FTAway", "FTAG");
    if (!day || !Number.isInteger(homeGoals) || !Number.isInteger(awayGoals)) continue;
    out.push({
      day,
      leagueId: text("Division", "Div") || path.basename(file, ".csv"),
      kickoff: `${day}T15:00:00.000Z`,
      home: text("HomeTeam"),
      away: text("AwayTeam"),
      homeGoals,
      awayGoals,
      odds: prices(["OddHome", "B365H"], ["OddDraw", "B365D"], ["OddAway", "B365A"]),
      best: prices(["MaxHome", "MaxH"], ["MaxDraw", "MaxD"], ["MaxAway", "MaxA"]),
    });
  }
  return out;
}

function toMatch(f: Fixture, odds: Prices): MatchView {
  return {
    id: `${f.leagueId}|${f.day}|${f.home}`, league: f.leagueId, leagueId: f.leagueId,
    home: f.home, away: f.away, kickoff: f.kickoff, phase: "pre", detail: "",
    homeScore: null, awayScore: null, formHome: "", formAway: "",
    model: { home: 0.4, draw: 0.3, away: 0.3, over25: 0.5, btts: 0.5 },
    modelRaw: { home: 0.4, draw: 0.3, away: 0.3 }, markets: [], homeXg: 1.4, awayXg: 1.1,
    odds: { home: odds[0], draw: odds[1], away: odds[2] }, book: "backtest",
    modelSource: "recent-form", historicalMatches: 0,
  };
}

function report(picks: Pick[]): void {
  const mean = (get: (p: Pick) => number) => picks.reduce((s, p) => s + get(p), 0) / picks.length;
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  console.log(`Picks: ${picks.length}`);
  if (picks.length < 2) return;
  console.log(`Acerto previsto: ${pct(mean((p) => p.predicted))} | real: ${pct(mean((p) => (p.won ? 1 : 0)))} | esperado pelo mercado: ${pct(mean((p) => p.market))}`);
  const roi = pairedBootstrapMeanDiff(picks.map((p) => (p.won ? p.odds - 1 : -1)));
  const best = pairedBootstrapMeanDiff(picks.map((p) => (p.won ? p.bestOdds - 1 : -1)));
  if (!roi || !best) return;
  console.log(`ROI, stake fixa: ${pct(roi.mean)} IC95% [${pct(roi.low)}, ${pct(roi.high)}]`);
  console.log(`ROI à melhor odd disponível: ${pct(best.mean)} IC95% [${pct(best.low)}, ${pct(best.high)}]`);
  console.log(roi.low > 0 ? "→ Vantagem comprovada nesta amostra." : "→ Sem vantagem comprovada: manter MODEL_EVIDENCE.validated = false.");
}

const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!files.length) {
  console.error("Indica pelo menos um CSV com resultados e odds.");
  process.exit(1);
}
const leagues = option("leagues")?.split(",") ?? null;
const from = option("from") ?? "2020-07-01";
const historyDays = Number(option("history-days") ?? 730);
if (!isoDay(from) || !(historyDays > 0)) {
  console.error("--from deve ser AAAA-MM-DD e --history-days um número positivo.");
  process.exit(1);
}

const earliest = new Date(Date.parse(from) - historyDays * DAY_MS).toISOString().slice(0, 10);
const byLeague = new Map<string, Fixture[]>();
for (const f of files.flatMap(load)) {
  if (f.day < earliest || (leagues && !leagues.includes(f.leagueId))) continue;
  byLeague.set(f.leagueId, [...(byLeague.get(f.leagueId) ?? []), f]);
}

const picks: Pick[] = [];
const SIDE = { "1": 0, X: 1, "2": 2 } as const;
for (const [league, fixtures] of byLeague) {
  fixtures.sort((a, b) => a.day.localeCompare(b.day));
  for (let i = 0; i < fixtures.length; ) {
    let j = i;
    while (j < fixtures.length && fixtures[j].day === fixtures[i].day) j++;
    if (fixtures[i].day >= from) {
      const cutoff = new Date(Date.parse(fixtures[i].day) - historyDays * DAY_MS).toISOString().slice(0, 10);
      const history = fixtures.slice(0, i).filter((f) => f.day >= cutoff);
      for (const f of fixtures.slice(i, j)) {
        if (!f.odds) continue;
        const match = applyHistoricalStrengthToMatch(toMatch(f, f.odds), history);
        if (match.modelSource !== "historical-strength") continue;
        const scan = buildDecisionScan([match], { now: Date.parse(`${f.day}T06:00:00Z`), modelEdgeValidated: true });
        for (const c of scan.candidates) {
          if (c.action !== "apostar" && c.action !== "stake_reduzido") continue;
          const side = SIDE[c.market];
          const result = f.homeGoals > f.awayGoals ? 0 : f.homeGoals === f.awayGoals ? 1 : 2;
          picks.push({
            day: f.day, league: f.leagueId, won: result === side, odds: c.odds, bestOdds: Math.max(c.odds, f.best?.[side] ?? 0),
            predicted: c.probability, market: c.fairMarketProbability,
          });
        }
      }
    }
    i = j;
  }
  console.log(`${league}: ${fixtures.length} jogos carregados, ${picks.length} picks acumuladas`);
}
report(picks);

const out = option("out");
if (out) {
  const columns = ["day", "league", "won", "odds", "bestOdds", "predicted", "market"] as const;
  fs.writeFileSync(out, [columns.join(","), ...picks.map((p) => columns.map((c) => p[c]).join(","))].join("\n") + "\n");
}
