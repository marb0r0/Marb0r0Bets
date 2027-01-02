/** Resultados das outras modalidades e o Elo de cada equipa ou tenista. Corre dentro de recolher.ts. */
import { buildEloLeague, isOwnSingles, isTennis, tennisSurface, type EloFile, type EloGame } from "../src/lib/elo.ts";
import { groupOfLeague, HISTORY_LEAGUES, leaguesOf, seasonOf, sportLeague, type SportLeague } from "../src/lib/ligas-modalidades.ts";

const DAY = 86_400_000;
/** Pedidos por volta: os das provas lidas dia a dia têm parte própria, para não atrasarem as outras. */
const REQUESTS_PER_RUN = 90, DAILY_REQUESTS = 60;
/** Seis épocas nas equipas: com mais jogos os especialistas distinguem um sinal do acaso. No ténis há jogos que cheguem em três anos. */
const monthsBack = (league: SportLeague) => (league.diario ? 26 : league.sport === "tennis" ? 38 : 74);
const MONTHS_BACK = Math.max(...HISTORY_LEAGUES.map(monthsBack));

/** Uma linha por jogo: id, início, casa, fora, pontos da casa, pontos de fora, época, campo neutro (1) ou torneio, sets e no ténis e no voleibol, jogos ou pontos somados de todos os sets e, no basebol, quem começou a lançar e as batidas. */
export type SportRow = [id: string, at: number, home: string, away: string, hs: number, as: number, season: string, extra: 0 | 1 | string, sets?: [number, number] | null, parciais?: [number, number] | null, basebol?: Starters];
/** Basebol: o lançador inicial de cada equipa e as batidas de cada uma. */
export type Starters = { l: [home: string, away: string]; b?: [home: number, away: number] };

type Competitor = { homeAway?: string; score?: string; winner?: boolean; team?: { displayName?: string }; athlete?: { displayName?: string }; linescores?: Array<{ winner?: boolean; value?: number }>; probables?: Array<{ athlete?: { id?: string } }>; statistics?: Array<{ abbreviation?: string; displayValue?: string }> };
function starters(sides: Array<Competitor | undefined>): Starters | null {
  const [h, a] = sides.map((c) => c?.probables?.[0]?.athlete?.id), [hb, ab] = sides.map((c) => Number(c?.statistics?.find((s) => s.abbreviation === "H")?.displayValue ?? NaN));
  return h && a ? { l: [h, a], ...(Number.isInteger(hb) && Number.isInteger(ab) ? { b: [hb, ab] } : {}) } : null;
}
/** Soma dos jogos ou pontos de todos os sets. `null` se faltar algum. */
function sumSets(sides: Array<Competitor | undefined>, played: number): [number, number] | null {
  const lines = sides.map((p) => (p?.linescores ?? []).map((x) => Number(x.value ?? NaN)));
  return lines.every((l) => l.length === played && l.every((v) => Number.isInteger(v) && v >= 0)) ? [lines[0].reduce((s, v) => s + v, 0), lines[1].reduce((s, v) => s + v, 0)] : null;
}
type Competition = { id?: string; date?: string; neutralSite?: boolean; competitors?: Competitor[]; status?: { type?: { completed?: boolean; name?: string } } };
type Event = Competition & { name?: string; season?: { year?: number; type?: number }; competitions?: Competition[]; groupings?: Array<{ grouping?: { slug?: string }; competitions?: Competition[] }> };

export function readSportRows(league: string, payload: unknown): SportRow[] {
  const events = (payload as { events?: Event[] } | null)?.events ?? [];
  const unplayed = /postpon|cancel|abandon|suspend|walkover|forfeit/i;
  const pair = (c: Competition) => [c.competitors?.find((x) => x.homeAway === "home"), c.competitors?.find((x) => x.homeAway === "away")] as const;
  if (isTennis(league)) {
    return events.flatMap((event) => (event.groupings ?? []).filter((g) => isOwnSingles(league, g.grouping?.slug)).flatMap((g) => g.competitions ?? []).flatMap((c): SportRow[] => {
      const [h, a] = pair(c), at = Date.parse(c.date ?? "");
      const hn = h?.athlete?.displayName, an = a?.athlete?.displayName;
      // Vence quem a ESPN marca; numa desistência os sets podem enganar.
      if (!c.id || !hn || !an || !Number.isFinite(at) || !c.status?.type?.completed || unplayed.test(c.status.type.name ?? "") || Boolean(h?.winner) === Boolean(a?.winner)) return [];
      const sets = [h, a].map((p) => (p?.linescores ?? []).filter((x) => x.winner).length) as [number, number];
      // Uma desistência deixa os sets a meio: o vencedor conta, os sets não.
      const complete = Math.max(...sets) >= 2 && sets[h?.winner ? 0 : 1] > sets[h?.winner ? 1 : 0] && !/retired/i.test(c.status.type.name ?? "");
      const games = complete ? sumSets([h, a], sets[0] + sets[1]) : null;
      const row: SportRow = [c.id, at, hn, an, h?.winner ? 1 : 0, a?.winner ? 1 : 0, "", event.name ?? ""];
      if (complete) row.push(sets, ...(games ? [games] : []));
      return [row];
    }));
  }
  const conf = sportLeague(league);
  return events.flatMap((event): SportRow[] => {
    const c = event.competitions?.[0], at = Date.parse(event.date ?? "");
    if (!c || !event.id || !Number.isFinite(at)) return [];
    const status = event.status?.type ?? c.status?.type;
    const [h, a] = pair(c);
    const hs = Number(h?.score), as = Number(a?.score), hn = h?.team?.displayName, an = a?.team?.displayName;
    // Época 1 é a pré-época e 4 em diante são jogos de exibição. No râguebi a ESPN usa os números para outra coisa.
    const type = event.season?.type ?? 2;
    if (!status?.completed || unplayed.test(status.name ?? "") || !hn || !an || !h?.score || !a?.score || !Number.isFinite(hs) || !Number.isFinite(as) || (!conf?.epoca && type !== 2 && type !== 3 && type !== 5)) return [];
    const season = String(event.season?.year ?? ""), points = conf?.sport === "volleyball" ? sumSets([h, a], hs + as) : null;
    const row: SportRow = [event.id, at, hn, an, hs, as, conf ? seasonOf(conf, at, season) : season, c.neutralSite ? 1 : 0];
    if (points) row.push([hs, as], points);
    const pitchers = conf?.sport === "baseball" ? starters([h, a]) : null;
    if (pitchers) row.push(null, null, pitchers);
    return [row];
  });
}

/** Jogos ou pontos de cada set, pela ordem em que se jogaram. */
export function readSetLines(league: string, payload: unknown): Array<[id: string, home: number[], away: number[]]> {
  const events = (payload as { events?: Event[] } | null)?.events ?? [];
  const games = isTennis(league) ? events.flatMap((e) => (e.groupings ?? []).filter((g) => isOwnSingles(league, g.grouping?.slug)).flatMap((g) => g.competitions ?? [])) : events.map((e): Competition => ({ ...e.competitions?.[0], id: e.id, status: e.status ?? e.competitions?.[0]?.status }));
  return games.flatMap((c) => {
    const line = (side: string) => (c.competitors?.find((x) => x.homeAway === side)?.linescores ?? []).map((x) => Number(x.value ?? NaN)), h = line("home"), a = line("away");
    return c.id && c.status?.type?.completed && !/retired|walkover|forfeit/i.test(c.status.type.name ?? "") && h.length >= 2 && h.length === a.length && [...h, ...a].every((v) => Number.isInteger(v) && v >= 0) ? [[c.id, h, a]] : [];
  });
}

type Progress = Record<string, string>;
const HOUR = 3_600_000;
/** Campeonatos com apostas em jogadores por fechar em jogos que já devem ter acabado. */
export function waitingLeagues(picks: ReadonlyArray<{ fonte?: string; kickoff: string; won?: boolean; nula?: boolean }>, now: number): Set<string> {
  return new Set(picks.flatMap((p) => ((p.fonte === "nba" || p.fonte === "nhl") && p.won === undefined && !p.nula && now - Date.parse(p.kickoff) > 2.5 * HOUR ? [p.fonte] : [])));
}
/** O mês atual volta a ler-se de seis em seis horas; com apostas à espera do resultado, de hora a hora. */
export const readAgainAfter = (slug: string, current: boolean, waiting: ReadonlySet<string>): number => (current && waiting.has(slug) ? 50 / 60 : 6) * HOUR;
type Tools = {
  read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void;
  now: Date; wait: number; log: (line: string) => void;
};

export async function collectSports({ read, write, now, wait, log }: Tools): Promise<void> {
  const nowMs = now.getTime(), since = (months: number) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1);
  const progress = read<Progress>("modalidades/estado.json", {});
  // A versão 3 junta os sets do ténis: lê esses meses de novo, sem deitar fora o que já havia.
  const fresh = !["3", "4", "5", "6"].includes(progress.versao);
  if (fresh) for (const key of Object.keys(progress)) if (/^(atp|wta):/.test(key)) delete progress[key];
  // A versão 5 junta os jogos de cada set no ténis e os pontos no voleibol.
  if (!["5", "6"].includes(progress.versao)) for (const key of Object.keys(progress)) if (/^(atp|wta|(wo)?mens-college-volleyball):/.test(key)) delete progress[key];
  // A versão 6 junta os lançadores do basebol.
  if (progress.versao !== "6") for (const key of Object.keys(progress)) if (key.startsWith("mlb:")) delete progress[key];
  progress.versao = "6";
  const elo = read<EloFile>("elo.json", { em: "", ligas: {} });
  const rows = new Map(HISTORY_LEAGUES.map(({ slug: l }) => [l, new Map(read<SportRow[]>(`modalidades/${l}.json`, []).map((r) => [r[0], r]))]));
  const changed = new Set<string>(), waiting = waitingLeagues(read<{ escolhas?: Parameters<typeof waitingLeagues>[0] } | null>("especiais.json", null)?.escolhas ?? [], nowMs);
  let requests = 0, daily = 0, failures = 0;
  // Mês a mês, do mais recente para o mais antigo: a ESPN recusa intervalos de datas, mas aceita um mês inteiro.
  const monthStart = (back: number) => Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1);
  const load = async ({ espnSport, slug, extra, limite }: SportLeague, month: string): Promise<unknown> => {
    for (const limit of limite ? [limite, 400] : [1000, 400]) {
      requests += 1;
      const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${espnSport}/${slug}/scoreboard?dates=${month}&limit=${limit}${extra ? `&${extra}` : ""}`, {
        headers: { accept: "application/json" }, signal: AbortSignal.timeout(30_000),
      });
      if (response.ok) return response.json();
      if (response.status !== 400 || limit === 400) throw new Error(`HTTP ${response.status}`);
    }
    return null;
  };
  for (let back = 0; back < MONTHS_BACK; back++) {
    const start = monthStart(back), closes = monthStart(back - 1) + 2 * DAY;
    const month = new Date(start).toISOString().slice(0, 7);
    for (const conf of HISTORY_LEAGUES) {
      const league = conf.slug;
      if (back >= monthsBack(conf)) continue;
      const key = `${league}:${month}`;
      const readAt = Date.parse(progress[key] ?? "");
      // Um mês fica fechado quando foi lido dois dias depois de acabar; o atual volta a ser lido de seis em seis horas.
      if (!conf.meses.includes(Number(month.slice(5))) || readAt > closes || nowMs - readAt < readAgainAfter(league, back === 0, waiting) || requests - daily >= REQUESTS_PER_RUN || failures >= 8) continue;
      if (conf.diario) {
        // Um dia fecha dia e meio depois; o de hoje e o de ontem voltam a ser lidos de seis em seis horas.
        for (let at = Math.min(nowMs, monthStart(back - 1) - DAY); at >= start && daily < DAILY_REQUESTS && failures < 8; at -= DAY) {
          const day = new Date(at).toISOString().slice(0, 10), own = `${league}:${day}`, seen = Date.parse(progress[own] ?? "");
          if (seen > Date.parse(day) + 2.5 * DAY || nowMs - seen < 6 * 3_600_000) continue;
          daily += 1;
          try {
            for (const row of readSportRows(league, await load(conf, day.replace(/-/g, "")))) rows.get(league)!.set(row[0], row);
            progress[own] = now.toISOString(); changed.add(league);
          } catch (error) { failures += 1; if (failures <= 3) log(`modalidades ${own}: ${error instanceof Error ? error.message : error}`); }
          await new Promise((resolve) => setTimeout(resolve, wait));
        }
        continue;
      }
      try {
        for (const row of readSportRows(league, await load(conf, month.replace("-", "")))) rows.get(league)!.set(row[0], row);
        progress[key] = now.toISOString();
        changed.add(league);
      } catch (error) {
        failures += 1;
        if (failures <= 3) log(`modalidades ${key}: ${error instanceof Error ? error.message : error}`);
      }
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  for (const league of changed) {
    const list = [...rows.get(league)!.values()].filter((r) => r[1] >= since(monthsBack(sportLeague(league)!))).sort((a, b) => a[1] - b[1]);
    log(`modalidades ${sportLeague(league)!.name}: ${list.length} jogos guardados`);
    if (list.length) write(`modalidades/${league}.json`, list);
  }
  for (const group of new Set([...changed].map(groupOfLeague))) {
    const list = leaguesOf(group).flatMap((l) => [...rows.get(l.slug)!.values()]).sort((a, b) => a[1] - b[1]);
    if (!list.length) continue;
    const games = list.map(([, at, home, away, homeScore, awayScore, season, extra]): EloGame => ({
      at, home, away, homeScore, awayScore, season,
      ...(typeof extra === "string" ? { surface: tennisSurface(extra, at) } : extra ? { neutral: true } : {}),
    }));
    elo.ligas[group] = buildEloLeague(group, games);
    const t = elo.ligas[group].teste;
    log(`elo ${group}: ${list.length} jogos${t ? `, erro ${t.perda} contra ${t.perdaAnterior} [${t.intervalo.join(" a ")}] em ${t.n}${t.provado ? ", em uso" : ""}` : ", ainda sem teste"}`);
  }
  if (changed.size) {
    elo.em = now.toISOString();
    write("elo.json", elo);
    write("modalidades/estado.json", Object.fromEntries(Object.entries(progress).filter(([k]) => k === "versao" || Date.parse(`${k.split(":")[1].slice(0, 7)}-01`) >= since(MONTHS_BACK))));
  }
  log(`modalidades: ${requests} pedidos, ${failures} falhas`);
}
