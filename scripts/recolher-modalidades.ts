/** Resultados das outras modalidades e o Elo de cada equipa ou tenista. Corre dentro de recolher.ts. */
import { buildEloLeague, isTennis, tennisSurface, type EloFile, type EloGame } from "../src/lib/elo.ts";

const DAY = 86_400_000;
const REQUESTS_PER_RUN = 90, SEASONS_BACK_DAYS = 3 * 365, WINDOW_DAYS = 10;
const SPORTS: Record<string, { path: string; months: number[] }> = {
  nba: { path: "basketball/nba", months: [10, 11, 12, 1, 2, 3, 4, 5, 6] },
  nhl: { path: "hockey/nhl", months: [10, 11, 12, 1, 2, 3, 4, 5, 6] },
  nfl: { path: "football/nfl", months: [9, 10, 11, 12, 1, 2] },
  mlb: { path: "baseball/mlb", months: [3, 4, 5, 6, 7, 8, 9, 10, 11] },
  wnba: { path: "basketball/wnba", months: [5, 6, 7, 8, 9, 10] },
  atp: { path: "tennis/atp", months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  wta: { path: "tennis/wta", months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
};

/** Uma linha por jogo: id, início, casa, fora, pontos da casa, pontos de fora, época, campo neutro (1) ou torneio. */
export type SportRow = [id: string, at: number, home: string, away: string, hs: number, as: number, season: string, extra: 0 | 1 | string];

type Competitor = { homeAway?: string; score?: string; winner?: boolean; team?: { displayName?: string }; athlete?: { displayName?: string }; linescores?: Array<{ winner?: boolean }> };
type Competition = { id?: string; date?: string; neutralSite?: boolean; competitors?: Competitor[]; status?: { type?: { completed?: boolean; name?: string } } };
type Event = Competition & { name?: string; season?: { year?: number; type?: number }; competitions?: Competition[]; groupings?: Array<{ grouping?: { slug?: string }; competitions?: Competition[] }> };

export function readSportRows(league: string, payload: unknown): SportRow[] {
  const events = (payload as { events?: Event[] } | null)?.events ?? [];
  const unplayed = /postpon|cancel|abandon|suspend|walkover|forfeit/i;
  const pair = (c: Competition) => [c.competitors?.find((x) => x.homeAway === "home"), c.competitors?.find((x) => x.homeAway === "away")] as const;
  if (isTennis(league)) {
    return events.flatMap((event) => (event.groupings ?? []).filter((g) => /singles/.test(g.grouping?.slug ?? "")).flatMap((g) => g.competitions ?? []).flatMap((c): SportRow[] => {
      const [h, a] = pair(c), at = Date.parse(c.date ?? "");
      const hn = h?.athlete?.displayName, an = a?.athlete?.displayName;
      // Vence quem a ESPN marca; numa desistência os sets podem enganar.
      if (!c.id || !hn || !an || !Number.isFinite(at) || !c.status?.type?.completed || unplayed.test(c.status.type.name ?? "") || Boolean(h?.winner) === Boolean(a?.winner)) return [];
      return [[c.id, at, hn, an, h?.winner ? 1 : 0, a?.winner ? 1 : 0, "", event.name ?? ""]];
    }));
  }
  return events.flatMap((event): SportRow[] => {
    const c = event.competitions?.[0], at = Date.parse(event.date ?? "");
    if (!c || !event.id || !Number.isFinite(at)) return [];
    const status = event.status?.type ?? c.status?.type;
    const [h, a] = pair(c);
    const hs = Number(h?.score), as = Number(a?.score), hn = h?.team?.displayName, an = a?.team?.displayName;
    // Época 1 é a pré-época e 4 em diante são jogos de exibição.
    const type = event.season?.type ?? 2;
    if (!status?.completed || unplayed.test(status.name ?? "") || !hn || !an || !h?.score || !a?.score || !Number.isFinite(hs) || !Number.isFinite(as) || (type !== 2 && type !== 3 && type !== 5)) return [];
    return [[event.id, at, hn, an, hs, as, String(event.season?.year ?? ""), c.neutralSite ? 1 : 0]];
  });
}

type Progress = Record<string, string>;
type Tools = {
  read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void;
  now: Date; wait: number; log: (line: string) => void;
};

export async function collectSports({ read, write, now, wait, log }: Tools): Promise<void> {
  const nowMs = now.getTime(), today = Math.floor(nowMs / DAY);
  const progress = read<Progress>("modalidades/estado.json", {});
  const elo = read<EloFile>("elo.json", { em: "", ligas: {} });
  const rows = new Map(Object.keys(SPORTS).map((l) => [l, new Map(read<SportRow[]>(`modalidades/${l}.json`, []).map((r) => [r[0], r]))]));
  const changed = new Set<string>();
  let requests = 0, failures = 0;
  const day = (n: number) => new Date(n * DAY).toISOString().slice(0, 10).replace(/-/g, "");
  // Janelas fixas de dez dias, das mais recentes para as mais antigas e uma liga de cada vez em cada passo.
  const last = Math.floor(today / WINDOW_DAYS);
  for (let back = 0; back <= SEASONS_BACK_DAYS / WINDOW_DAYS; back++) {
    const from = (last - back) * WINDOW_DAYS, to = Math.min(today, from + WINDOW_DAYS - 1);
    for (const [league, { path, months }] of Object.entries(SPORTS)) {
      const key = `${league}:${from}`;
      const active = [from, from + WINDOW_DAYS - 1].some((d) => months.includes(new Date(d * DAY).getUTCMonth() + 1));
      const readAt = Date.parse(progress[key] ?? "");
      // A janela fica fechada quando foi lida dois dias depois de acabar; a atual volta a ser lida de seis em seis horas.
      const closed = readAt > (from + WINDOW_DAYS + 2) * DAY;
      if (!active || closed || nowMs - readAt < 6 * 3_600_000 || requests >= REQUESTS_PER_RUN || failures >= 8) continue;
      try {
        // Um torneio de ténis vem inteiro em qualquer um dos seus dias: dois dias por janela apanham todos.
        const dates = isTennis(league) ? [...new Set([Math.min(to, from + 2), Math.min(to, from + 7)])].map(day) : [`${day(from)}-${day(to)}`];
        for (const date of dates) {
          requests += 1;
          const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${path}/scoreboard?dates=${date}&limit=1000`, {
            headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          for (const row of readSportRows(league, await response.json())) rows.get(league)!.set(row[0], row);
        }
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
    const list = [...rows.get(league)!.values()].filter((r) => nowMs - r[1] < (SEASONS_BACK_DAYS + 60) * DAY).sort((a, b) => a[1] - b[1]);
    if (!list.length) continue;
    write(`modalidades/${league}.json`, list);
    const games = list.map(([, at, home, away, homeScore, awayScore, season, extra]): EloGame => ({
      at, home, away, homeScore, awayScore, season,
      ...(typeof extra === "string" ? { surface: tennisSurface(extra, at) } : extra ? { neutral: true } : {}),
    }));
    elo.ligas[league] = buildEloLeague(league, games);
    const t = elo.ligas[league].teste;
    log(`elo ${league}: ${list.length} jogos${t ? `, erro ${t.perda} contra ${t.perdaAnterior} [${t.intervalo.join(" a ")}] em ${t.n}${t.provado ? ", em uso" : ""}` : ", ainda sem teste"}`);
  }
  if (changed.size) {
    elo.em = now.toISOString();
    write("elo.json", elo);
    write("modalidades/estado.json", Object.fromEntries(Object.entries(progress).filter(([k]) => Number(k.split(":")[1]) * DAY > nowMs - (SEASONS_BACK_DAYS + 60) * DAY)));
  }
  log(`modalidades: ${requests} pedidos, ${failures} falhas`);
}
