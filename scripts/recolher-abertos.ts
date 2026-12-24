/** Campeonatos que a ESPN não tem, lidos do repositório aberto open-matchday. Corre dentro de recolher.ts. */
import type { HistoryRow } from "../src/lib/espn-month.ts";
import { seasonXg } from "../src/lib/season-strength.ts";
import { OPEN_COMPETITIONS, OPEN_SOURCE, OPEN_VERSION, type OpenFile, type OpenGame } from "../src/lib/open-leagues.ts";

const RAW = "https://raw.githubusercontent.com/oladeeayo/open-matchday/HEAD";
const HOUR = 3_600_000, DAY = 24 * HOUR;
const BEFORE = 4 * DAY, AHEAD = 15 * DAY, MIN_BOOKS = 3;

type Row = Record<string, string>;
/** CSV com aspas; as linhas são dados de terceiros e nunca se executam nem se escrevem como texto livre noutro sítio. */
export function readCsv(text: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const [head, ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((name, i) => [name.replace(/^\uFEFF/, ""), r[i]])));
}

const ACCENTS: Record<string, string> = {
  Academica: "Académica", Leiria: "União de Leiria", Leixoes: "Leixões", "SC Farense": "Farense", Covilha: "Sporting da Covilhã", Leca: "Leça",
  "Pacos Ferreira": "Paços de Ferreira", "Sao Joao Ver": "São João de Ver", Santarem: "União de Santarém", "Vitoria Guimaraes B": "Vitória SC B", "Atletico CP": "Atlético CP",
  "Vitoria Sernache": "Vitória de Sernache", "Vitoria Setubal": "Vitória de Setúbal", "GD Braganca": "GD Bragança", "Vila Mea": "Vila Meã", Cinfaes: "Cinfães", Fatima: "Fátima",
  Mortagua: "Mortágua", "Uniao Lamas": "União de Lamas", "Uniao Da Serra": "União da Serra", "Juv. Evora": "Juventude de Évora", "Oliveira Hospital": "Oliveira do Hospital", "Beira Mar": "Beira-Mar",
};
const team = (league: string, name: string) => ((league.startsWith("por.") && ACCENTS[name]) || name).trim().slice(0, 60);
/** A fonte escreve a hora sempre em UTC+1, no verão e no inverno. */
const kickoff = (row: Row) => (/^\d{4}-\d{2}-\d{2}$/.test(row.date) && /^\d{2}:\d{2}$/.test(row.time) ? Date.parse(`${row.date}T${row.time}:00Z`) - HOUR : NaN);
const slug = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");
const median = (list: number[]) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const count = (value: string | undefined) => (/^\d{1,3}$/.test(value ?? "") ? Number(value) : null);

export type OpenTables = { results: Row[]; fixtures: Row[]; oddsFixtures: Row[]; odds: Row[]; goals?: Row[] };

export function buildOpenLeague(league: string, tables: OpenTables, nowMs: number): { games: OpenGame[]; history: HistoryRow[] } {
  const key = (at: number, home: string, away: string) => `${new Date(at).toISOString().slice(0, 10)}|${home}|${away}`;
  const played = tables.results.flatMap((row) => {
    const at = kickoff(row), hg = count(row.ft_home), ag = count(row.ft_away), home = team(league, row.home ?? ""), away = team(league, row.away ?? "");
    return Number.isFinite(at) && at < nowMs && hg !== null && ag !== null && home && away && home !== away ? [{ at, home, away, hg, ag, row }] : [];
  }).sort((a, b) => a.at - b.at);
  const form = (name: string, at: number) => played.filter((g) => g.at < at && (g.home === name || g.away === name)).slice(-5)
    .map((g) => { const diff = g.home === name ? g.hg - g.ag : g.ag - g.hg; return diff > 0 ? "W" : diff < 0 ? "L" : "D"; }).reverse().join("");

  const books = new Map<string, number[][]>();
  for (const row of tables.odds) {
    const prices = [row.home, row.draw, row.away].map(Number);
    if (prices.every((p) => p > 1 && p < 1000)) books.set(row.match_id, [...(books.get(row.match_id) ?? []), prices]);
  }
  // Mais/menos 2,5 golos de cada casa, só com os dois lados.
  const goalBooks = new Map<string, Map<string, number[]>>();
  for (const row of tables.goals ?? []) {
    const price = Number(row.odds), side = row.selection === "over" ? 0 : row.selection === "under" ? 1 : -1;
    if (row.market !== "over_under" || row.scope !== "full_time" || Number(row.line) !== 2.5 || side < 0 || !(price > 1 && price < 100)) continue;
    const match = goalBooks.get(row.match_id) ?? new Map<string, number[]>(), pair = match.get(row.bookmaker) ?? [];
    pair[side] = price;
    goalBooks.set(row.match_id, match.set(row.bookmaker, pair));
  }
  const goalsOf = (id: string): Pick<OpenGame, "golos"> => {
    const pairs = [...(goalBooks.get(id)?.values() ?? [])].filter((p) => p[0] && p[1]);
    if (pairs.length < MIN_BOOKS) return {};
    const [over, under] = [0, 1].map((i) => Number(median(pairs.map((p) => p[i])).toFixed(2)));
    const margin = 1 / over + 1 / under;
    return margin > 1 && margin < 1.18 ? { golos: [over, under] } : {};
  };
  const prices = new Map(tables.oddsFixtures.flatMap((row) => {
    const list = books.get(row.match_id) ?? [], at = kickoff(row);
    if (list.length < MIN_BOOKS || !Number.isFinite(at)) return [];
    const odds = [0, 1, 2].map((i) => Number(median(list.map((p) => p[i])).toFixed(2))) as [number, number, number];
    const margin = odds.reduce((sum, o) => sum + 1 / o, 0);
    return margin > 0.98 && margin < 1.25 ? [[key(at, team(league, row.home), team(league, row.away)), { odds, casas: list.length, ...goalsOf(row.match_id) }] as const] : [];
  }));

  const games = new Map<string, OpenGame>();
  const strength = (at: number, home: string, away: string): Pick<OpenGame, "xg" | "base"> => {
    const past = played.filter((g) => g.at < at), of = (name: string) => past.reduce((n, g) => n + Number(g.home === name || g.away === name), 0);
    return past.length ? { xg: seasonXg(past, home, away), base: [past.length, of(home), of(away)] } : {};
  };
  const add = (at: number, home: string, away: string, resultado?: [number, number]) => {
    if (!Number.isFinite(at) || at < nowMs - BEFORE || at > nowMs + AHEAD || !home || !away || home === away) return;
    const id = key(at, home, away);
    games.set(id, {
      id: `om-${slug(league)}-${id.slice(0, 10)}-${slug(home)}-${slug(away)}`, liga: league, inicio: new Date(at).toISOString(), casa: home, fora: away,
      formaCasa: form(home, at), formaFora: form(away, at), ...(prices.get(id) ?? {}), ...(resultado ? { resultado } : strength(at, home, away)),
    });
  };
  for (const row of tables.fixtures) add(kickoff(row), team(league, row.home ?? ""), team(league, row.away ?? ""));
  for (const g of played) add(g.at, g.home, g.away, [g.hg, g.ag]);
  const history = played.map((g): HistoryRow => [
    new Date(g.at).toISOString(), g.home, g.away, g.hg, g.ag, count(g.row.home_target), count(g.row.away_target), count(g.row.home_shots), count(g.row.away_shots), count(g.row.home_corners), count(g.row.away_corners),
  ]);
  return { games: [...games.values()], history };
}

export async function collectOpen(options: { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void; fetcher?: typeof fetch }) {
  const { read, write, now, log } = options;
  const fetcher = options.fetcher ?? fetch;
  const text = async (path: string): Promise<string | null> => {
    const response = await fetcher(`${RAW}/${path}`, { signal: AbortSignal.timeout(20_000) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status} em ${path}`);
    return response.text();
  };
  const before = read<OpenFile | null>("abertos/jogos.json", null);
  const summary = JSON.parse(await text("build_summary.json") ?? "{}") as { season?: string; generated_utc?: string };
  const { season = "", generated_utc: generated = "" } = summary;
  if (!/^\d{4}$/.test(season) || !Number.isFinite(Date.parse(generated))) throw new Error("resumo da fonte ilegível");
  // A fonte publica uma vez por dia; mesmo parada, a janela de jogos tem de avançar.
  if (before?.v === OPEN_VERSION && before.gerado === generated && now.getTime() - Date.parse(before.em) < 3 * DAY) return log("campeonatos abertos: sem novidades");
  const games: OpenGame[] = [];
  let failed = 0;
  const queue = [...OPEN_COMPETITIONS];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let league = queue.shift(); league; league = queue.shift()) {
      const { id, folder } = league;
      try {
        const [results, fixtures, oddsFixtures, odds, goals] = await Promise.all(["results", "fixtures", "odds_fixtures", "odds_1x2", "odds_markets"].map(async (name) => readCsv(await text(`data/${folder}/${name}_${season}.csv`) ?? "")));
        const built = buildOpenLeague(id, { results, fixtures, oddsFixtures, odds, goals }, now.getTime());
        games.push(...built.games);
        // Guarda também as épocas anteriores já recolhidas.
        const rows = new Map(read<HistoryRow[]>(`historico/${id}.json`, []).map((r) => [`${r[0]}|${r[1]}|${r[2]}`, r]));
        for (const r of built.history) rows.set(`${r[0]}|${r[1]}|${r[2]}`, r);
        if (rows.size) write(`historico/${id}.json`, [...rows.values()].sort((a, b) => a[0].localeCompare(b[0])).slice(-900));
      } catch {
        failed += 1;
        games.push(...(before?.jogos ?? []).filter((g) => g.liga === id));
      }
    }
  }));
  if (failed > OPEN_COMPETITIONS.length / 2) throw new Error(`${failed} campeonatos falharam`);
  games.sort((a, b) => a.inicio.localeCompare(b.inicio) || a.id.localeCompare(b.id));
  write("abertos/jogos.json", { v: OPEN_VERSION, em: now.toISOString(), gerado: failed ? "" : generated, credito: OPEN_SOURCE.url, jogos: games } satisfies OpenFile);
  log(`campeonatos abertos: ${games.length} jogos, ${games.filter((g) => g.odds).length} com odds, ${games.filter((g) => g.golos).length} com odds de golos, ${failed} falhas`);
}
