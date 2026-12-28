/** Recolhe os números dos jogadores e publica as escolhas dos mercados especiais. Corre dentro de recolher.ts. */
import { chooseSpecials, isOpenSpecial, learnPlayers, learnTeams, playerCandidates, playerSeen, proven, settleSpecial, teamCandidates, teamSeen, type NextGame, type PlayerFile, type PlayerGame, type PlayerLine, type SpecialFile, type SpecialPick, type TeamRow } from "../src/lib/especiais.ts";
import { packHistory, type MonthGame } from "../src/lib/espn-month.ts";
import type { MatchView } from "../src/lib/football.ts";
import type { PriceRow } from "../src/lib/market-strength.ts";
import { PRIORITY_LEAGUE_IDS } from "../src/lib/priority-leagues.ts";
import { collectNfl, plainName, teamCode, type NflSaved } from "./nfl-jogadores.ts";
import { playKinds, readPace, type Pace } from "../src/lib/ritmo.ts";
import type { SportRow } from "./recolher-modalidades.ts";

const DAY = 86_400_000, KEEP = 60, SOON = 26 * 3_600_000;
/** Pedidos por volta: o histórico enche-se aos poucos, primeiro os jogos com escolhas por fechar e os mais recentes. */
const BUDGET = { nba: 90, nhl: 60, futebol: 300 } as const;
const FOOTBALL_DAYS = 150;
type Tools = {
  read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: number; log: (line: string) => void; pause: () => Promise<unknown>; fetcher?: typeof fetch;
  leagues: readonly string[]; /** Jogos de futebol acabados nos últimos meses. */ ended: readonly MonthGame[]; /** Jogos de futebol por começar. */ next: readonly MatchView[]; paused?: boolean;
};
type Team = { team?: { id?: string }; homeAway?: string };
type Box = { keys?: string[]; athletes?: Array<{ athlete?: { id?: string; displayName?: string }; starter?: boolean; didNotPlay?: boolean; stats?: string[] }> };
const made = (text: string | undefined) => Number(String(text ?? "").split(/[-/]/)[0]), clock = (text: string | undefined) => { const [m, s = "0"] = String(text ?? "").split(":"); return Number(m) + Number(s) / 60; };
const KEYS = { nba: { minutos: "minutes", stats: ["points", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "rebounds", "assists"] }, nhl: { minutos: "timeOnIce", stats: ["shotsTotal"] } } as const;

/** Basquetebol e hóquei: a tabela de cada jogador vem no resumo do jogo. */
export function readBox(sport: "nba" | "nhl", raw: unknown, at: number): PlayerGame | null {
  const box = (raw as { boxscore?: { teams?: Team[]; players?: Array<Team & { statistics?: Box[] }> } } | null)?.boxscore, want = KEYS[sport];
  const side = (which: "home" | "away") => {
    const eq = box?.teams?.find((t) => t.homeAway === which)?.team?.id, own = eq && box?.players?.find((p) => p.team?.id === eq);
    if (!eq || !own) return null;
    const j = (own.statistics ?? []).flatMap((g): PlayerLine[] => {
      const keys = g.keys ?? [], min = keys.indexOf(want.minutos), cols = want.stats.map((k) => keys.indexOf(k));
      if (min < 0 || cols.some((c) => c < 0)) return [];
      return (g.athletes ?? []).flatMap((a): PlayerLine[] => {
        const v = cols.map((c) => made(a.stats?.[c])), minutos = clock(a.stats?.[min]);
        return a.athlete?.id && a.athlete.displayName && !a.didNotPlay && a.stats?.length && v.every((x) => Number.isInteger(x) && x >= 0) && minutos > 0 ? [[a.athlete.id, a.athlete.displayName, sport === "nhl" || a.starter ? 1 : 0, Math.round(minutos), v]] : [];
      });
    });
    return j.length ? { eq, j } : null;
  };
  const home = side("home"), away = side("away");
  return home && away ? { at, liga: sport, lados: [home, away] } : null;
}
/** Futebol: remates e remates à baliza de quem entrou em campo. */
export function readRosters(raw: unknown, game: Pick<MonthGame, "homeId" | "awayId" | "leagueId">, at: number): PlayerGame | null {
  type Player = { starter?: boolean; subbedIn?: boolean | { didSub?: boolean }; athlete?: { id?: string; displayName?: string }; stats?: Array<{ name?: string; value?: number; displayValue?: string }> };
  const lists = (raw as { rosters?: Array<Team & { roster?: Player[] }> } | null)?.rosters ?? [];
  let numbers = false;
  const side = (eq: string) => ({ eq, j: (lists.find((r) => r.team?.id === eq)?.roster ?? []).flatMap((p): PlayerLine[] => {
    const get = (name: string) => { const s = p.stats?.find((x) => x.name === name); if (s) numbers = true; return Math.round(Number(s?.value ?? s?.displayValue ?? 0)) || 0; };
    const came = p.starter || p.subbedIn === true || (typeof p.subbedIn === "object" && p.subbedIn?.didSub === true);
    return came && p.athlete?.id && p.athlete.displayName ? [[p.athlete.id, p.athlete.displayName, p.starter ? 1 : 0, 1, [get("totalShots"), get("shotsOnTarget")]]] : [];
  }) });
  const lados: PlayerGame["lados"] = [side(game.homeId), side(game.awayId)];
  return numbers && lados.every((s) => s.j.length >= 11) ? { at, liga: game.leagueId, lados } : null;
}
type Event = { id?: string; date?: string; season?: { type?: number }; status?: { type?: { state?: string } }; competitions?: Array<{ competitors?: Array<{ homeAway?: string; team?: { id?: string; displayName?: string; abbreviation?: string; logo?: string } }> }> };
export function readNext(raw: unknown, liga: string, now: number): NextGame[] {
  return ((raw as { events?: Event[] } | null)?.events ?? []).flatMap((e): NextGame[] => {
    const pair = (["home", "away"] as const).map((s) => e.competitions?.[0]?.competitors?.find((c) => c.homeAway === s)?.team), at = Date.parse(e.date ?? ""), [h, a] = pair;
    return e.id && h?.id && a?.id && h.displayName && a.displayName && e.status?.type?.state === "pre" && at > now && at - now < SOON && (e.season?.type === 2 || e.season?.type === 3 || e.season?.type === 5) ? [{ id: e.id, inicio: new Date(at).toISOString(), casa: h.displayName, fora: a.displayName, casaId: liga === "NFL" ? teamCode(h.abbreviation ?? "") : h.id, foraId: liga === "NFL" ? teamCode(a.abbreviation ?? "") : a.id, liga, logos: [h.logo ?? null, a.logo ?? null] }] : [];
  });
}

/** Os nomes dos campos que vieram, para se perceber no registo o que mudou. */
function shapeOf(raw: unknown): string {
  const d = raw as { boxscore?: { players?: Array<{ statistics?: Box[] }> }; rosters?: Array<{ roster?: Array<{ stats?: Array<{ name?: string }> }> }> } | null;
  return `tabela: ${(d?.boxscore?.players?.[0]?.statistics ?? []).map((s) => (s.keys ?? []).join(",")).join(" | ") || "-"}; onze: ${(d?.rosters?.[0]?.roster?.[0]?.stats ?? []).map((s) => s.name).join(",") || "-"}`.slice(0, 700);
}
export async function collectSpecials(tools: Tools): Promise<SpecialPick[]> {
  const { read, write, now, log, pause, leagues, ended, next, paused = false, fetcher = fetch } = tools, before = read<SpecialFile | null>("especiais.json", null);
  const get = async (path: string): Promise<unknown> => {
    const response = await fetcher(`https://site.api.espn.com/apis/site/v2/sports/${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };
  const open = new Set((before?.escolhas ?? []).filter(isOpenSpecial).map((p) => p.matchId)), first = <T extends { id: string; at: number }>(list: T[], most: number) => list.sort((a, b) => Number(open.has(b.id)) - Number(open.has(a.id)) || b.at - a.at).slice(0, most);
  /** Enche o ficheiro de um desporto com os jogos que faltam. Um jogo sem números fica marcado, para não se pedir sempre. */
  const fill = async (name: string, wanted: Array<{ id: string; at: number; path: string; parse: (raw: unknown) => PlayerGame | null }>, most: number, since: number, extra: (id: string) => boolean = () => false): Promise<PlayerFile> => {
    type Kept = Record<string, PlayerGame | { at: number; vazio: true }>;
    const kept = Object.fromEntries(Object.entries(read<Kept>(`jogadores/${name}.json`, {})).filter(([, g]) => g.at >= since)) as Kept;
    const blank: Array<{ id: string; at: number }> = [];
    let added = 0, failed = 0, shape = "";
    for (const game of first(wanted.filter((g) => g.at >= since && g.at < now - 2.5 * 3_600_000 && (!Object.hasOwn(kept, g.id) || extra(g.id))), most)) {
      if (failed >= 6) break;
      try {
        const raw = await get(game.path), read_ = game.parse(raw);
        // Os números podem chegar umas horas depois do fim.
        if (read_) { kept[game.id] = read_; added += 1; } else { blank.push(game); shape ||= shapeOf(raw); }
      } catch { failed += 1; }
      await pause();
    }
    // Se nenhum jogo deu números, o formato pode ter mudado: não se risca nenhum e fica o aviso.
    if (added) for (const g of blank) if (now - g.at > 2 * DAY) kept[g.id] = { at: g.at, vazio: true };
    if (!added && blank.length > 3) log(`jogadores ${name}: ${blank.length} jogos sem números. ${shape}`);
    if (added || !Object.keys(kept).length) write(`jogadores/${name}.json`, kept);
    const games = Object.fromEntries(Object.entries(kept).filter((e): e is [string, PlayerGame] => "lados" in e[1]));
    log(`jogadores ${name}: ${Object.keys(games).length} jogos, ${added} novos${failed ? `, ${failed} falhas` : ""}`);
    return games;
  };
  const files: Partial<Record<"nba" | "nhl" | "nfl" | "futebol", PlayerFile>> = {}, pool: ReturnType<typeof playerCandidates> = [], prova: SpecialFile["prova"] = {}, jogos: SpecialFile["jogos"] = {};
  for (const sport of ["nba", "nhl"] as const) try {
    const slug = sport === "nba" ? "basketball/nba" : "hockey/nhl", rows = read<SportRow[]>(`modalidades/${sport}.json`, []), season = rows.at(-1)?.[6];
    const file = await fill(sport, rows.filter((r) => r[6] === season).map(([id, at]) => ({ id, at, path: `${slug}/summary?event=${id}`, parse: (raw: unknown) => readBox(sport, raw, at) })), BUDGET[sport], now - 330 * DAY);
    const { model, prova: own } = learnPlayers(sport, file), games = new Map<string, NextGame>();
    files[sport] = file; jogos[sport] = Object.keys(file).length; Object.assign(prova, own);
    for (const d of [-1, 0, 1]) { for (const g of readNext(await get(`${slug}/scoreboard?dates=${new Date(now + d * DAY).toISOString().slice(0, 10).replace(/-/g, "")}&limit=100`), sport.toUpperCase(), now)) games.set(g.id, g); await pause(); }
    pool.push(...playerCandidates(model, [...games.values()], own));
  } catch (error) { log(`jogadores ${sport}: ${error instanceof Error ? error.message : error}`); }
  try {
    const before_ = read<NflSaved | null>("jogadores/nfl.json", null), saved = await collectNfl(before_, now, fetcher), out = new Set(saved.fora);
    if (saved !== before_) write("jogadores/nfl.json", saved);
    const { model, prova: own } = learnPlayers("nfl", saved.jogos), games = new Map<string, NextGame>();
    files.nfl = saved.jogos; jogos.nfl = Object.keys(saved.jogos).length; Object.assign(prova, own);
    for (const d of [0, 1]) { for (const g of readNext(await get(`football/nfl/scoreboard?dates=${new Date(now + d * DAY).toISOString().slice(0, 10).replace(/-/g, "")}`), "NFL", now)) games.set(g.id, g); await pause(); }
    pool.push(...playerCandidates(model, [...games.values()], own).filter((c) => { const p = model.pessoas.get(c.quem); return !(p && out.has(`${p.eq}|${plainName(p.nome)}`)); }));
    log(`jogadores nfl: ${jogos.nfl} jogos, ${games.size} por jogar, ${out.size} jogadores de fora`);
  } catch (error) { log(`jogadores nfl: ${error instanceof Error ? error.message : error}`); }
  const main = (id: string) => PRIORITY_LEAGUE_IDS.includes(id) || id.startsWith("por.");
  const soon = next.filter((m) => m.phase === "pre" && Date.parse(m.kickoff) > now && Date.parse(m.kickoff) - now < SOON).map((m): NextGame => ({
    id: m.id, inicio: m.kickoff, casa: m.home, fora: m.away, casaId: m.homeTeam?.id ?? "", foraId: m.awayTeam?.id ?? "", liga: m.league, logos: [m.homeTeam?.logo ?? null, m.awayTeam?.logo ?? null], ...(m.odds ? { dif: m.homeXg - m.awayXg } : {}),
  })), leagueOf = new Map(next.map((m) => [m.id, m.leagueId]));
  try {
    const since = now - 400 * DAY, paces = Object.fromEntries(Object.entries(read<Record<string, Pace | { at: number; vazio: true }>>("jogadores/ritmo.json", {})).filter(([, g]) => g.at >= since)), odd: string[] = [];
    let timed = 0;
    const file = await fill("futebol", ended.filter((g) => main(g.leagueId) && !g.prolongamento).map((g) => ({ id: g.id, at: Date.parse(g.kickoff), path: `soccer/${g.leagueId}/summary?event=${g.id}`, parse: (raw: unknown) => {
      const at = Date.parse(g.kickoff), pace = readPace(raw, { casa: g.home, fora: g.away, liga: g.leagueId }, at);
      if (pace) { paces[g.id] = pace; timed += 1; if ((!pace.cantos || !pace.alvo || !pace.remates) && odd.length < 2) odd.push(playKinds(raw)); } else if (now - at > 2 * DAY) paces[g.id] = { at, vazio: true };
      return readRosters(raw, g, at);
    } })), BUDGET.futebol, now - FOOTBALL_DAYS * DAY, (id) => !paces[id]);
    if (timed) write("jogadores/ritmo.json", paces);
    const known = Object.values(paces).filter((p): p is Pace => "casa" in p), whole = (k: "cantos" | "remates" | "alvo") => known.filter((p) => p[k]).length;
    log(`ritmo: ${known.length} jogos com relato, ${timed} novos; cantos certos em ${whole("cantos")}, remates em ${whole("remates")}, à baliza em ${whole("alvo")}${odd.length ? `. ${odd.join(" / ")}` : ""}`);
    const { model, prova: own } = learnPlayers("futebol", file);
    files.futebol = file; jogos.futebol = Object.keys(file).length; Object.assign(prova, own);
    pool.push(...playerCandidates(model, soon.filter((g) => g.casaId && g.foraId && main(leagueOf.get(g.id) ?? "")), own));
  } catch (error) { log(`jogadores de futebol: ${error instanceof Error ? error.message : error}`); }
  const history = new Map(leagues.map((id) => [id, read<TeamRow[]>(`historico/${id}.json`, [])])), difs = new Map<string, number>();
  for (const id of leagues) for (const r of read<PriceRow[]>(`mercado/${id}.json`, [])) if (typeof r[3] === "number") difs.set(`${r[0]}|${r[1]}|${r[2]}`, r[3]);
  const teams = learnTeams(history, difs);
  Object.assign(prova, teams.prova); jogos.equipas = teams.jogos;
  // Só jogos com odds: a força relativa das equipas vem delas.
  pool.push(...teamCandidates(teams.models, soon.filter((g) => g.dif !== undefined), teams.prova, (g) => leagueOf.get(g.id) ?? ""));

  const done = new Map(ended.map((g) => [g.id, g])), seen = (p: SpecialPick): number | "fora" | null => {
    if (p.fonte !== "equipas") return files[p.fonte] ? playerSeen(files[p.fonte]!, p) : null;
    const g = done.get(p.matchId);
    return g && !g.prolongamento ? teamSeen(packHistory(g), p.estat, p.quem) : null;
  };
  const kept = (before?.escolhas ?? []).filter((p) => now - Date.parse(p.kickoff) < KEEP * DAY).map((p) => settleSpecial(p, seen(p), now));
  const big = new Set(next.filter((m) => main(m.leagueId)).map((m) => m.league)), fresh = paused ? [] : chooseSpecials(kept, pool, now, (liga) => big.has(liga)), em = new Date(now).toISOString(), escolhas = [...kept, ...fresh];
  write("especiais.json", { em, desde: before?.desde ?? em, escolhas, prova, jogos } satisfies SpecialFile);
  const cells = Object.values(prova), closed = escolhas.filter((p) => p.won !== undefined);
  log(`especiais: ${cells.filter(proven).length} de ${cells.length} tipos com prova, ${fresh.length} escolhas novas, ${closed.filter((p) => p.won).length} certas em ${closed.length}`);
  return escolhas;
}
