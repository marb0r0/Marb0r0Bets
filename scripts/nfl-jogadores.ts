/** Jogadores da NFL: jardas, receções e touchdowns, com quem esteve em campo. Dados nflverse (CC BY 4.0). */
import { plainName } from "../src/lib/nome-equipa.ts";
import type { PlayerFile, PlayerLine } from "../src/lib/especiais.ts";

const BASE = "https://github.com/nflverse/nflverse-data/releases/download/", SKILL = new Set(["QB", "RB", "WR", "TE", "FB", "HB"]);
type Row = Record<string, string>;
export function readCsv(text: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head = [], ...body] = rows;
  return body.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
}
/** A ESPN e a nflverse só diferem em duas siglas. */
export const teamCode = (code: string): string => ({ WSH: "WAS", LAR: "LA" })[code] ?? code;
const num = (v: string | undefined) => Math.max(0, Math.round(Number(v) || 0));
/** Junta a estatística à presença em campo: quem jogou e não fez nada conta como zero, que é o que faltava na ESPN. */
export function buildNfl(schedule: readonly Row[], stats: readonly Row[], snaps: readonly Row[]): PlayerFile {
  const key = (r: Row, name: string) => `${r.game_id}|${r.team}|${plainName(name)}`, known = new Map(stats.map((r) => [key(r, r.player_display_name), r])), out: PlayerFile = {}, teams = new Map<string, Map<string, PlayerLine[]>>();
  const paired = new Set(snaps.map((r) => key(r, r.player)));
  // O mesmo jogador escrito de outra maneira nas duas tabelas: não se sabe o que fez, e não pode contar como zero.
  const loose = new Set(stats.filter((r) => SKILL.has(r.position) && !paired.has(key(r, r.player_display_name))).map((r) => `${r.game_id}|${r.team}|${plainName(r.player_display_name.split(" ").slice(1).join(" "))}`));
  for (const r of snaps) {
    if (!SKILL.has(r.position) || !(Number(r.offense_snaps) > 0)) continue;
    const s = known.get(key(r, r.player));
    if (!s && loose.has(`${r.game_id}|${r.team}|${plainName(r.player.split(" ").slice(1).join(" "))}`)) continue;
    const game = teams.get(r.game_id) ?? new Map<string, PlayerLine[]>(), share = Number(r.offense_pct);
    game.set(r.team, [...(game.get(r.team) ?? []), [r.pfr_player_id, r.player, share >= 0.4 ? 1 : 0, Math.max(1, Math.round(share * 60)), [num(s?.passing_yards), num(s?.rushing_yards), num(s?.receiving_yards), num(s?.receptions), num(s?.rushing_tds) + num(s?.receiving_tds)]]]);
    teams.set(r.game_id, game);
  }
  // A presença em campo pode chegar antes da estatística: sem ela, todos pareciam ter feito zero.
  const counted = new Set(stats.map((r) => `${r.game_id}|${r.team}`));
  for (const g of schedule) {
    if (!counted.has(`${g.game_id}|${g.home_team}`) || !counted.has(`${g.game_id}|${g.away_team}`)) continue;
    const game = teams.get(g.game_id), home = game?.get(g.home_team), away = game?.get(g.away_team);
    // As horas vêm da costa leste dos Estados Unidos; uma hora a mais ou a menos não muda a ordem dos jogos.
    if (home && away && g.espn) out[g.espn] = { at: Date.parse(`${g.gameday}T${g.gametime || "13:00"}:00-05:00`), liga: "nfl", lados: [{ eq: g.home_team, j: home }, { eq: g.away_team, j: away }] };
  }
  return out;
}
/** A época tem o nome do ano em que começa. */
export const nflSeason = (now: number): number => { const d = new Date(now); return d.getUTCFullYear() - (d.getUTCMonth() < 7 ? 1 : 0); };
export type NflSaved = { em: number; jogos: PlayerFile; /** Quem não deve jogar esta semana: "sigla|nome". */ fora: string[] };
const FRESH = 6 * 3_600_000;
export async function collectNfl(before: NflSaved | null, now: number, fetcher: typeof fetch = fetch): Promise<NflSaved> {
  if (before && now - before.em < FRESH) return before;
  const get = async (path: string) => { const r = await fetcher(BASE + path, { signal: AbortSignal.timeout(60_000) }); if (!r.ok) throw new Error(`nflverse ${path}: HTTP ${r.status}`); return readCsv(await r.text()); };
  const season = nflSeason(now), schedule = (await get("schedules/games.csv")).filter((g) => Number(g.season) >= season - 1), jogos: PlayerFile = {};
  // A época passada não muda: só se lê na primeira vez.
  const had = Object.values(before?.jogos ?? {}).some((g) => nflSeason(g.at) === season - 1);
  if (had) for (const [id, g] of Object.entries(before!.jogos)) if (nflSeason(g.at) === season - 1) jogos[id] = g;
  for (const year of had ? [season] : [season - 1, season]) Object.assign(jogos, buildNfl(schedule, await get(`stats_player/stats_player_week_${year}.csv`), await get(`snap_counts/snap_counts_${year}.csv`)));
  const injured = await get(`injuries/injuries_${season}.csv`).catch(() => null), week = Math.max(0, ...(injured ?? []).map((r) => Number(r.week) || 0));
  // Uma resposta cortada não pode apagar o que já se sabia.
  const count = (file: PlayerFile) => Object.values(file).filter((g) => nflSeason(g.at) === season).length;
  if (before && count(jogos) < count(before.jogos)) throw new Error(`nflverse: vieram ${count(jogos)} jogos desta época e já havia ${count(before.jogos)}`);
  return { em: now, jogos, fora: !injured ? before?.fora ?? [] : injured.filter((r) => Number(r.week) === week && /out|doubtful/i.test(r.report_status)).map((r) => `${r.team}|${plainName(r.full_name)}`) };
}
