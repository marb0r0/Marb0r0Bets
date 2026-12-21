/** Leitura de CSV históricos e percurso walk-forward partilhados pelos backtests. */
import fs from "node:fs";
import path from "node:path";
import { applyHistoricalStrengthToMatch, type MatchView } from "../../src/lib/football.ts";
import type { HistoricalMatchResult } from "../../src/lib/team-strength.ts";

export type Prices = [number, number, number];
export type Fixture = HistoricalMatchResult & {
  day: string;
  odds: Prices | null;
  best: Prices | null;
  over25: number | null;
  under25: number | null;
};

const DAY_MS = 86_400_000;
export const option = (name: string): string | null =>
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
    const count = (...names: string[]): number | undefined => {
      const value = num(...names);
      return Number.isInteger(value) ? value : undefined;
    };
    const price = (...names: string[]): number | null => {
      const value = num(...names);
      return value > 1 ? value : null;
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
      homeCorners: count("HomeCorners", "HC"),
      awayCorners: count("AwayCorners", "AC"),
      homeYellowCards: count("HomeYellow", "HY"),
      awayYellowCards: count("AwayYellow", "AY"),
      homeRedCards: count("HomeRed", "HR"),
      awayRedCards: count("AwayRed", "AR"),
      homeShotsOnTarget: count("HomeTarget", "HST"),
      awayShotsOnTarget: count("AwayTarget", "AST"),
      homeTotalShots: count("HomeShots", "HS"),
      awayTotalShots: count("AwayShots", "AS"),
      over25: price("Over25", "B365>2.5"),
      under25: price("Under25", "B365<2.5"),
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
    marketTotal: f.over25 && f.under25 && option("goals-odds") !== "no" ? { line: 2.5, over: f.over25, under: f.under25 } : null,
  };
}

/** Forma dos últimos cinco jogos, do mais recente para o mais antigo. */
function form(history: Fixture[], team: string): string {
  return history
    .filter((f) => f.home === team || f.away === team)
    .slice(-5)
    .reverse()
    .map((f) => (f.homeGoals === f.awayGoals ? "D" : (f.home === team) === f.homeGoals > f.awayGoals ? "W" : "L"))
    .join("");
}

/** Percorre os jogos por ordem; `visit` recebe cada jogo com o modelo calculado só com dias anteriores. */
export function walkForward(
  visit: (fixture: Fixture, match: MatchView, history: Fixture[]) => void,
  progress: (league: string, fixtures: number) => void
): void {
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
          const base = { ...toMatch(f, f.odds), formHome: form(history, f.home), formAway: form(history, f.away) };
          const match = applyHistoricalStrengthToMatch(base, history);
          if (match.modelSource === "historical-strength") visit(f, match, history);
        }
      }
      i = j;
    }
    progress(league, fixtures.length);
  }
}
