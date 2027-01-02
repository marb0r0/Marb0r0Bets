/** Recolhe os números dos jogadores e publica as escolhas dos mercados especiais. Corre dentro de recolher.ts. */
import { chooseSpecials, isOpenSpecial, reserveSpecials, SOURCE_NAME, learnPlayers, learnTeams, CARD_STATS, PLAYER_STATS, playerCandidates, playerSeen, proven, settleSpecial, teamCandidates, teamSeen, type NextGame, type PlayerFile, type PlayerGame, type SpecialFile, type SpecialPick, type TeamRow } from "../src/lib/especiais.ts";
import { APP_URL } from "../src/lib/app-url.ts";
import { packHistory, type MonthGame } from "../src/lib/espn-month.ts";
import { BREAK_PROOF, type NbaGame, type NbaLive } from "../src/lib/conversa-nba.ts";
import type { Learning } from "../src/lib/learning.ts";
import { learnShotPace } from "../src/lib/remates-vivo.ts";
import { learnBreaks } from "../src/lib/nba-vivo.ts";
import type { MatchView } from "../src/lib/football.ts";
import type { PriceRow } from "../src/lib/market-strength.ts";
import { PRIORITY_LEAGUE_IDS } from "../src/lib/priority-leagues.ts";
import { plainName } from "../src/lib/nome-equipa.ts";
import { collectNfl, teamCode, type NflSaved } from "./nfl-jogadores.ts";
import { readPeriods, readQuarters, type QuarterGame } from "../src/lib/ritmo-nba.ts";
import { EARLY, earlyCandidates, learnPace, meansOf, timedCornerLeagues, type Known } from "../src/lib/cantos-vivo.ts";
import { PACE_PROOF, type PaceModel } from "../src/lib/conversa-cantos.ts";
import { playKinds, readPace, type Pace } from "../src/lib/ritmo.ts";
import { readBox, readRosters } from "../src/lib/especiais-leitura.ts";
import type { CardRow } from "./cartoes.ts";
import { learnReferees, refereeOf, type RefGame } from "../src/lib/arbitros.ts";
import type { SportRow } from "./recolher-modalidades.ts";

const DAY = 86_400_000, KEEP = 60, SOON = 26 * 3_600_000;
/** Pedidos por volta: o histórico enche-se aos poucos, primeiro os jogos com escolhas por fechar e os mais recentes. */
const BUDGET = { nba: 160, nhl: 160, futebol: 300 } as const;
const FOOTBALL_DAYS = 150, /** Jogos antigos por volta. */ OLDER = 250;
type Tools = {
  read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: number; log: (line: string) => void; pause: () => Promise<unknown>; fetcher?: typeof fetch;
  leagues: readonly string[]; /** Jogos de futebol acabados nos últimos meses. */ ended: readonly MonthGame[]; /** Jogos de futebol por começar. */ next: readonly MatchView[]; paused?: boolean;
};
type Event = { id?: string; date?: string; season?: { type?: number }; status?: { type?: { state?: string } }; competitions?: Array<{ competitors?: Array<{ homeAway?: string; team?: { id?: string; displayName?: string; abbreviation?: string; logo?: string } }> }> };
export function readNext(raw: unknown, liga: string, now: number): NextGame[] {
  return ((raw as { events?: Event[] } | null)?.events ?? []).flatMap((e): NextGame[] => {
    const pair = (["home", "away"] as const).map((s) => e.competitions?.[0]?.competitors?.find((c) => c.homeAway === s)?.team), at = Date.parse(e.date ?? ""), [h, a] = pair;
    return e.id && h?.id && a?.id && h.displayName && a.displayName && e.status?.type?.state === "pre" && at > now && at - now < SOON && (e.season?.type === 2 || e.season?.type === 3 || e.season?.type === 5) ? [{ id: e.id, inicio: new Date(at).toISOString(), casa: h.displayName, fora: a.displayName, casaId: liga === "NFL" ? teamCode(h.abbreviation ?? "") : h.id, foraId: liga === "NFL" ? teamCode(a.abbreviation ?? "") : a.id, liga, logos: [h.logo ?? null, a.logo ?? null] }] : [];
  });
}

const isSwap = (p: SpecialPick): boolean => typeof p?.troca === "string" && p.fonte in SOURCE_NAME && /^\d+$/.test(p.matchId) && typeof p.market === "string" && typeof p.title === "string" && p.title.length < 120 && Number.isFinite(Date.parse(p.kickoff)) && p.probability > 0 && p.probability < 1;
type Box = { keys?: string[] };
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
    if (added) for (const g of blank) if (now - g.at > 2 * DAY && !Object.hasOwn(kept, g.id)) kept[g.id] = { at: g.at, vazio: true };
    if (!added && blank.length > 3) log(`jogadores ${name}: ${blank.length} jogos sem números. ${shape}`);
    if (added || !Object.keys(kept).length) write(`jogadores/${name}.json`, kept);
    const games = Object.fromEntries(Object.entries(kept).filter((e): e is [string, PlayerGame] => "lados" in e[1]));
    log(`jogadores ${name}: ${Object.keys(games).length} jogos, ${added} novos${failed ? `, ${failed} falhas` : ""}`);
    return games;
  };
  const files: Partial<Record<"nba" | "nhl" | "nfl" | "futebol", PlayerFile>> = {}, pool: ReturnType<typeof playerCandidates> = [], prova: SpecialFile["prova"] = {}, jogos: SpecialFile["jogos"] = {};
  for (const sport of ["nba", "nhl"] as const) try {
    const slug = sport === "nba" ? "basketball/nba" : "hockey/nhl", rows = read<SportRow[]>(`modalidades/${sport}.json`, []), season = rows.at(-1)?.[6];
    const quarters = Object.fromEntries(Object.entries(read<Record<string, QuarterGame | { at: number; vazio: true }>>(`jogadores/${sport}-ritmo.json`, {})).filter(([, g]) => now - g.at < 330 * DAY));
    let timedGames = 0, asked = false;
    const file = await fill(sport, rows.filter((r) => r[6] === season).map(([id, at]) => ({ id, at, path: `${slug}/summary?event=${id}`, parse: (raw: unknown) => {
      const box = readBox(sport, raw, at);
      if (box) { asked = true; const q = sport === "nba" ? readQuarters(raw, box) : readPeriods(raw, box); quarters[id] = q ?? { at, vazio: true }; if (q) timedGames += 1; }
      return box;
    } })), BUDGET[sport], now - 330 * DAY, (id) => !quarters[id]);
    if (asked) write(`jogadores/${sport}-ritmo.json`, quarters);
    log(`${sport} por período: ${Object.values(quarters).filter((g) => "j" in g).length} de ${Object.keys(quarters).length} jogos com relato certo`);
    const { model, prova: own } = learnPlayers(sport, file), games = new Map<string, NextGame>();
    files[sport] = file; jogos[sport] = Object.keys(file).length; Object.assign(prova, own);
    for (const d of [-1, 0, 1]) { for (const g of readNext(await get(`${slug}/scoreboard?dates=${new Date(now + d * DAY).toISOString().slice(0, 10).replace(/-/g, "")}&limit=100`), sport.toUpperCase(), now)) games.set(g.id, g); await pause(); }
    pool.push(...playerCandidates(model, [...games.values()], own));
    {
      // Os jogos já começados ficam com as contas de antes: a recolha corre a meio deles.
      const live = learnBreaks(file, Object.fromEntries(Object.entries(quarters).filter((e): e is [string, QuarterGame] => "j" in e[1])), sport), going = Object.fromEntries(Object.entries(read<NbaLive | null>(`${sport}-vivo.json`, null)?.medias ?? {}).filter(([, g]) => g.inicio <= now && now - g.inicio < 5 * 3_600_000));
      const medias = Object.fromEntries([...games.values()].map((g): [string, NbaGame] => [g.id, { inicio: Date.parse(g.inicio), j: Object.fromEntries([...model.pessoas].filter(([id, p]) => (p.eq === g.casaId || p.eq === g.foraId) && model.steady(id)).map(([id, p]) => [id, [p.nome, PLAYER_STATS[sport].map((_, s) => { const mean = model.mean(id, s, p.eq === g.casaId ? g.foraId : g.casaId); return mean === null ? null : Number(mean.toFixed(2)); })]])) }]));
      write(`${sport}-vivo.json`, { em: new Date(now).toISOString(), ...live, medias: { ...medias, ...going } } satisfies NbaLive);
      log(`${sport} ao vivo: ${live.jogos} jogos de prova, ${Object.values(live.prova).filter((c) => c.n >= BREAK_PROOF && proven(c)).length} tipos provados, ${Object.keys(medias).length} jogos por vir`);
    }
  } catch (error) { log(`jogadores ${sport}: ${error instanceof Error ? error.message : error}`); }
  try {
    const before_ = read<NflSaved | null>("jogadores/nfl.json", null), saved = await collectNfl(before_, now, fetcher).catch((error) => { if (!before_) throw error; log(`nfl: ${error instanceof Error ? error.message : error}. Fica o que já havia.`); return before_; }), out = new Set(saved.fora);
    if (saved !== before_) write("jogadores/nfl.json", saved);
    const { model, prova: own } = learnPlayers("nfl", saved.jogos), games = new Map<string, NextGame>();
    files.nfl = saved.jogos; jogos.nfl = Object.keys(saved.jogos).length; Object.assign(prova, own);
    for (const d of [0, 1]) { for (const g of readNext(await get(`football/nfl/scoreboard?dates=${new Date(now + d * DAY).toISOString().slice(0, 10).replace(/-/g, "")}`), "NFL", now)) games.set(g.id, g); await pause(); }
    pool.push(...playerCandidates(model, [...games.values()], own).filter((c) => { const p = model.pessoas.get(c.quem); return !(p && out.has(`${p.eq}|${plainName(p.nome)}`)); }));
    log(`jogadores nfl: ${jogos.nfl} jogos, ${games.size} por jogar, ${out.size} jogadores de fora`);
  } catch (error) { log(`jogadores nfl: ${error instanceof Error ? error.message : error}`); }
  const main = (id: string) => PRIORITY_LEAGUE_IDS.includes(id) || id.startsWith("por.");
  const soon = next.filter((m) => m.phase === "pre" && Date.parse(m.kickoff) > now && Date.parse(m.kickoff) - now < SOON).map((m): NextGame => ({
    id: m.id, inicio: m.kickoff, casa: m.home, fora: m.away, casaId: m.homeTeam?.id ?? "", foraId: m.awayTeam?.id ?? "", liga: m.league, ligaId: m.leagueId, logos: [m.homeTeam?.logo ?? null, m.awayTeam?.logo ?? null], ...(m.odds ? { dif: m.homeXg - m.awayXg } : {}),
  })), leagueOf = new Map(next.map((m) => [m.id, m.leagueId]));
  let known: Pace[] = [];
  const refs = read<Record<string, [liga: string, nome: string]>>("jogadores/arbitros.json", {});
  try {
    const since = now - 400 * DAY, paces = Object.fromEntries(Object.entries(read<Record<string, Pace | { at: number; vazio: true }>>("jogadores/ritmo.json", {})).filter(([, g]) => g.at >= since)), odd: string[] = [];
    const none = new Map<string, [tried: number, named: number]>();
    for (const [liga, nome] of Object.values(refs)) { const n = none.get(liga) ?? [0, 0]; none.set(liga, [n[0] + 1, n[1] + (nome ? 1 : 0)]); }
    /** Há campeonatos em que a fonte nunca diz o árbitro: ao fim de 25 jogos deixa de se perguntar. */
    const named = (liga: string) => { const n = none.get(liga); return !n || n[0] < 25 || n[1] / n[0] > 0.3; };
    let timed = 0;
    const file = await fill("futebol", ended.filter((g) => main(g.leagueId) && !g.prolongamento).map((g) => ({ id: g.id, at: Date.parse(g.kickoff), path: `soccer/${g.leagueId}/summary?event=${g.id}`, parse: (raw: unknown) => {
      const at = Date.parse(g.kickoff), pace = readPace(raw, { casa: g.home, fora: g.away, liga: g.leagueId }, at);
      refs[g.id] = [g.leagueId, refereeOf(raw)];
      if (pace) { paces[g.id] = pace; timed += 1; if ((!pace.cantos || !pace.alvo || !pace.remates) && odd.length < 2) odd.push(playKinds(raw)); } else if (now - at > 2 * DAY) paces[g.id] = { at, vazio: true };
      return readRosters(raw, g, at);
    } })), BUDGET.futebol, now - FOOTBALL_DAYS * DAY, (id) => !paces[id]);
    // Jogos mais antigos, aos poucos: dão a prova que falta aos jogos com expulsões.
    const older = leagues.flatMap((liga) => read<CardRow[]>(`cartoes/${liga}.json`, []).flatMap(([kickoff, home, away, , id]) => { const at = Date.parse(kickoff); return id && at >= since && at < now - 2 * DAY && (!paces[id] || (main(liga) && !refs[id] && named(liga))) ? [{ id, at, liga, home, away }] : []; }))
      // Primeiro o árbitro dos campeonatos principais: são os únicos que entram na prova dos amarelos.
      .sort((a, b) => Number(main(b.liga) && !refs[b.id]) - Number(main(a.liga) && !refs[a.id]) || Number(Boolean(paces[a.id])) - Number(Boolean(paces[b.id])) || b.at - a.at).slice(0, OLDER);
    let back = 0, failed = 0;
    for (const g of older) {
      if (failed >= 6) break;
      try { const raw = await get(`soccer/${g.liga}/summary?event=${g.id}`); refs[g.id] = [g.liga, refereeOf(raw)]; if (!paces[g.id]) { const pace = readPace(raw, { casa: g.home, fora: g.away, liga: g.liga }, g.at); paces[g.id] = pace ?? { at: g.at, vazio: true }; if (pace) back += 1; } } catch { failed += 1; }
      await pause();
    }
    if (older.length) log(`ritmo antigo: ${back} de ${older.length} jogos`);
    if (timed || back) write("jogadores/ritmo.json", paces);
    write("jogadores/arbitros.json", refs);
    known = Object.values(paces).filter((p): p is Pace => "casa" in p);
    const whole = (k: "cantos" | "remates" | "alvo") => known.filter((p) => p[k]).length;
    log(`ritmo: ${known.length} jogos com relato, ${timed} novos; cantos certos em ${whole("cantos")}, remates em ${whole("remates")}, à baliza em ${whole("alvo")}${odd.length ? `. ${odd.join(" / ")}` : ""}`);
    const { model, prova: own } = learnPlayers("futebol", file);
    files.futebol = file; jogos.futebol = Object.keys(file).length; Object.assign(prova, own);
    pool.push(...playerCandidates(model, soon.filter((g) => g.casaId && g.foraId && main(leagueOf.get(g.id) ?? "")), own));
  } catch (error) { log(`jogadores de futebol: ${error instanceof Error ? error.message : error}`); }
  const paced = known.filter((p) => main(p.liga));
  const history = new Map(leagues.map((id) => [id, read<TeamRow[]>(`historico/${id}.json`, [])])), difs = new Map<string, number>();
  for (const id of leagues) for (const r of read<PriceRow[]>(`mercado/${id}.json`, [])) if (typeof r[3] === "number") difs.set(`${r[0]}|${r[1]}|${r[2]}`, r[3]);
  // O ritmo dentro do jogo: junta o que se esperava antes de cada jogo ao minuto de cada lance.
  const stamp = (at: number, casa: string, fora: string) => `${at}|${casa}|${fora}`, timedBy = new Map(paced.map((p) => [stamp(p.at, p.casa, p.fora), p])), goals = new Map<string, Known["golos"]>(), sentOff = new Map<string, Known["golos"]>(), seenPaces: Known[] = [];
  for (const id of new Set(known.map((p) => p.liga))) for (const r of read<Array<[string, string, string, Array<[number, 0 | 1]>, Array<[number, 0 | 1]>?]>>(`minutos/${id}.json`, [])) { const key = stamp(Date.parse(r[0]), r[1], r[2]); goals.set(key, r[3]); sentOff.set(key, r[4] ?? []); }
  const teams = learnTeams(history, difs, (_liga, row, model, dif) => {
    const key = stamp(Date.parse(row[0]), row[1], row[2]), pace = timedBy.get(key);
    if (pace) {
      const scored = goals.get(key), blank = Number(row[3]) + Number(row[4]) === 0;
      // Sem o minuto dos golos e das expulsões não se sabe como estava o jogo: o jogo só ensina o ritmo, não entra na prova.
      seenPaces.push({ pace, golos: scored ?? [], vermelhos: sentOff.get(key) ?? [], means: scored && (scored.length || blank) ? meansOf(model, row[1], row[2], dif) : {} });
    }
  }), pace = learnPace(seenPaces), withPace = new Set(paced.map((p) => p.liga));
  // Remates e golos que faltam: todos os campeonatos com odds e com o minuto de cada golo.
  try {
    const finals = new Map([...history.values()].flatMap((list) => list.map((r) => [stamp(Date.parse(r[0]), r[1], r[2]), r] as const))), rows = new Map(leagues.flatMap((id) => read<PriceRow[]>(`mercado/${id}.json`, []).map((r) => [stamp(Date.parse(r[0]), r[1], r[2]), r] as const))), shots = learnShotPace(known.flatMap((p) => { const key = stamp(p.at, p.casa, p.fora), row = rows.get(key), scored = goals.get(key), off = sentOff.get(key), end = finals.get(key), whole = end && ([0, 1] as const).every((s) => scored?.filter(([, side]) => side === s).length === end[3 + s]);
      // Um golo sem minuto parecia um golo que não houve.
      return whole && p.remates && row && scored && off && typeof row[3] === "number" && typeof row[4] === "number" ? [{ at: p.at, prior: [Math.max(0.2, (row[4] + row[3]) / 2), Math.max(0.2, (row[4] - row[3]) / 2)] as [number, number], golos: scored, vermelhos: off, remates: p.remates }] : []; })), lessons = read<Learning | null>("aprendizagem.json", null);
    if (shots && lessons) write("aprendizagem.json", { ...lessons, remates: shots } satisfies Learning);
    if (shots) log(`remates ao vivo: ganho ${shots.ganho} ± ${shots.margem} por mil em ${shots.jogos} jogos, ${shots.ligado ? "em uso" : shots.pronto ? "PRONTO para medir nas apostas" : "ainda sem prova"}`);
  } catch (error) { log(`remates ao vivo: ${error instanceof Error ? error.message : error}`); }
  Object.assign(prova, Object.fromEntries(Object.entries(pace.prova).filter(([k]) => k.startsWith("equipas|"))));
  Object.assign(prova, teams.prova); jogos.equipas = teams.jogos;
  // Só jogos com odds: a força relativa das equipas vem delas.
  pool.push(...teamCandidates(teams.models, soon.filter((g) => g.dif !== undefined), teams.prova, (g) => leagueOf.get(g.id) ?? ""));
  // Amarelos: outra recolha, os mesmos cálculos.
  const cards = new Map(leagues.filter(main).map((id) => [id, read<CardRow[]>(`cartoes/${id}.json`, []).map(([at, h, a, marks]): TeamRow => { const own = marks.filter((m) => m % 2 === 0).length; return [at, h, a, own, marks.length - own]; })])), judged: RefGame[] = [], who = new Map(leagues.filter(main).flatMap((id) => read<CardRow[]>(`cartoes/${id}.json`, []).flatMap(([at, h, a, , game]) => (game && refs[game]?.[1] ? [[stamp(Date.parse(at), h, a), refs[game][1]] as const] : [])))), booked = learnTeams(cards, difs, (_liga, row, model, dif) => {
    const arbitro = who.get(stamp(Date.parse(row[0]), row[1], row[2])), means = arbitro ? model.means(0, row[1], row[2], dif) : null;
    if (arbitro && means) judged.push({ at: Date.parse(row[0]), arbitro, vistos: Number(row[3]) + Number(row[4]), esperados: means[0] + means[1] });
  }, CARD_STATS), judges = learnReferees(judged);
  log(`árbitros: ${Object.values(refs).filter(([, nome]) => nome).length} de ${Object.keys(refs).length} jogos com nome; ganho ${judges.ganho} ± ${judges.margem} por mil em ${judges.jogos}${judges.prova ? ", com prova" : ""}`);
  write("arbitros.json", judges);
  Object.assign(prova, booked.prova);
  pool.push(...teamCandidates(booked.models, soon.filter((g) => g.dif !== undefined), booked.prova, (g) => leagueOf.get(g.id) ?? ""));
  log(`amarelos: ${booked.jogos} jogos de prova, ${Object.values(booked.prova).filter(proven).length} de ${Object.keys(booked.prova).length} tipos com prova`);
  const priced = soon.filter((g) => g.dif !== undefined && withPace.has(leagueOf.get(g.id) ?? "")).flatMap((g) => { const model = teams.models.get(leagueOf.get(g.id) ?? ""), means = model ? meansOf(model, g.casa, g.fora, g.dif) : {}; return means.cantos || means.alvo || means.remates ? [{ g, means }] : []; });
  const timedCorners = timedCornerLeagues(known, now);
  pool.push(...priced.flatMap(({ g, means }) => (means.cantos && timedCorners.has(leagueOf.get(g.id) ?? "") ? earlyCandidates(g, means.cantos, pace.curvas.cantos, pace.prova) : [])));
  // Os jogos já começados ficam com as médias de antes: a recolha corre a meio deles e não as pode perder nem refazer.
  const older = read<PaceModel | null>("ritmo.json", null)?.medias ?? {}, going = Object.fromEntries(Object.entries(older).filter(([, m]) => m.inicio !== undefined && m.inicio <= now && now - m.inicio < 3 * 3_600_000));
  write("ritmo.json", { em: new Date(now).toISOString(), curvas: pace.curvas, folgas: pace.folgas, prova: pace.prova, jogos: pace.jogos, medias: { ...going, ...Object.fromEntries(priced.map(({ g, means }) => [g.id, { ...means, inicio: Date.parse(g.inicio) }])) } } satisfies PaceModel);
  log(`cantos ao vivo: ${pace.jogos} jogos de prova, ${Object.entries(pace.prova).filter(([k, c]) => k.startsWith("vivo|") && c.n >= PACE_PROOF && proven(c)).length} tipos provados, ${priced.length} jogos por vir`);

  const done = new Map(ended.map((g) => [g.id, g])), seen = (p: SpecialPick): number | "fora" | null => {
    if (p.estat === "cedo") { const own = known.find((x) => x.at === Date.parse(p.kickoff) && `${x.casa} – ${x.fora}` === p.match)?.cantos; return own ? own.filter((v) => v >> 1 <= EARLY && (p.quem === "jogo" || v % 2 === (p.quem === "casa" ? 0 : 1))).length : null; }
    if (p.fonte !== "equipas") return files[p.fonte] ? playerSeen(files[p.fonte]!, p) : null;
    const g = done.get(p.matchId);
    if (p.estat === "amarelos") { if (!g?.lances || g.prolongamento) return null; const own = g.amarelos.filter(([, side]) => side === 0).length; return p.quem === "casa" ? own : p.quem === "fora" ? g.amarelos.length - own : g.amarelos.length; }
    return g && !g.prolongamento ? teamSeen(packHistory(g), p.estat, p.quem) : null;
  };
  // As trocas de última hora são feitas no servidor: aqui passam para o registo e fecham como as outras.
  const had = new Set((before?.escolhas ?? []).map((p) => `${p.matchId}|${p.quem}`)), swaps: SpecialPick[] = await fetcher(`${APP_URL}/api/dados/especiais?em=${now}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) }).then((r) => (r.ok ? r.json() : null)).then((body) => ((body as { especiais?: SpecialFile } | null)?.especiais?.escolhas ?? []).filter((p) => isSwap(p) && !had.has(`${p.matchId}|${p.quem}`)), () => []);
  const kept = [...(before?.escolhas ?? []), ...swaps].filter((p) => now - Date.parse(p.kickoff) < KEEP * DAY).map((p) => settleSpecial(p, seen(p), now));
  const big = new Set(next.filter((m) => main(m.leagueId)).map((m) => m.league)), fresh = paused ? [] : chooseSpecials(kept, pool, now, (liga) => big.has(liga)), em = new Date(now).toISOString(), escolhas = [...kept, ...fresh];
  write("especiais.json", { em, desde: before?.desde ?? em, escolhas, reservas: reserveSpecials(escolhas, pool, now), prova, jogos } satisfies SpecialFile);
  const cells = Object.values(prova), closed = escolhas.filter((p) => p.won !== undefined);
  log(`especiais: ${cells.filter(proven).length} de ${cells.length} tipos com prova, ${fresh.length} escolhas novas, ${closed.filter((p) => p.won).length} certas em ${closed.length}`);
  return escolhas;
}
