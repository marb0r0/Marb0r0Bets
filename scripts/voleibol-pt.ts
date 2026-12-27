/**
 * Voleibol português: os resultados da época vêm da página de jogos da federação. Cada equipa ganha uma força medida em
 * sets; só se publica se, em jogos que o modelo não conhecia, acertar claramente mais do que uma moeda ao ar.
 */
import { normalCdf } from "../src/lib/distribuicoes.ts";
import { eloKey } from "../src/lib/elo.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";
import { deviations, learnGame, MIN_TEAM_GAMES, newPointsModel, publishModel, VOLLEY_PT, type PointsFile, type PointsLeague } from "../src/lib/pontos.ts";
import type { SportRow } from "./recolher-modalidades.ts";
import { findPlace, type Row } from "./tabelas-pavilhao.ts";

const DAY = 86_400_000, K = 0.12, CARRY = 0.6, MIN_TESTED = 20, MAX_LOSS = 0.62;
export type VolleyGroup = keyof typeof VOLLEY_PT;

const word = (t: string) => /\p{L}{2}/u.test(t);
/** Junta o que a página parte aos bocados: "3", "-", "1" é um resultado e a data também pode vir separada da hora. */
function whole(raw: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const [a, b, c] = [raw[i], raw[i + 1], raw[i + 2]];
    if (b === "-" && c && ((/^[0-3]$/.test(a) && /^[0-3]$/.test(c)) || (/^\d{2}\/\d{2}\/\d{4}$/.test(a) && /^\d{2}:\d{2}/.test(c)))) { out.push(`${a} - ${c}`); i += 2; } else out.push(a);
  }
  return out;
}
/**
 * A página repete cada resultado para os telemóveis, já sem a ordem certa: o segundo trazia o árbitro como equipa ou as
 * equipas trocadas. Fica só o primeiro de cada jogo.
 */
export function onlyReal(rows: readonly SportRow[]): SportRow[] {
  const seen = new Set<string>();
  return rows.filter(([, at, home, away]) => {
    if (/\(#\s*\d+\)/.test(home + away)) return false;
    const key = `${at}|${[eloKey(home), eloKey(away)].sort().join("|")}`;
    return !seen.has(key) && Boolean(seen.add(key));
  });
}
/** Os jogos acabados, dos textos da página: data e hora, pavilhão, visitada, sets e visitante. */
export function volleyGames(raw: readonly string[], group: string): SportRow[] {
  const list = whole(raw), out = new Map<string, SportRow>();
  for (let i = 2; i + 1 < list.length; i++) {
    const score = /^([0-3])\s*-\s*([0-3])$/.exec(list[i]), hs = Number(score?.[1]), as = Number(score?.[2]);
    if (!score || Math.max(hs, as) !== 3 || hs === as) continue;
    const when = list.slice(Math.max(0, i - 12), i).map((t) => /^(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2}):(\d{2})/.exec(t)).filter(Boolean).at(-1), home = (list.slice(Math.max(0, i - 3), i).filter(word).at(-1) ?? "").trim(), away = (list.slice(i + 1, i + 4).find(word) ?? "").trim();
    if (!when || !home || !away || home === away) continue;
    const [day, month, year, hour, minute] = when.slice(1).map(Number), id = `fpv-${group}-${year}${when[2]}${when[1]}-${eloKey(home)}-${eloKey(away)}`.replace(/\s+/g, "-");
    out.set(id, [id, Date.UTC(year, month - 1, day, hour, minute), home, away, hs, as, String(month < 7 ? year - 1 : year), 0]);
  }
  return onlyReal([...out.values()]);
}

/** O modelo e a prova dele: quantos jogos previu sem os conhecer, quantos acertou e quanto errou. */
export function buildVolleyPt(rows: readonly SportRow[], league: string, sets: PointsLeague["sets"], names: Record<string, string> = {}): { liga: PointsLeague; prova: { n: number; certos: number; perda: number } } {
  const model = newPointsModel(K, CARRY), sorted = [...rows].sort((a, b) => a[1] - b[1]), prova = { n: 0, certos: 0, perda: 0 };
  for (const [, at, home, away, hs, as, season] of sorted) {
    const sd = deviations(model), tested = model.erros.n, seen = learnGame(model, { league, at, home, away, hs, as, season });
    if (!seen || seen.games < MIN_TEAM_GAMES || tested < 8) continue;
    const p = Math.min(0.97, Math.max(0.03, normalCdf((seen.home - seen.away) / sd.margem))), won = hs > as;
    prova.n += 1; prova.certos += p > 0.5 === won ? 1 : 0; prova.perda -= Math.log(won ? p : 1 - p);
  }
  if (prova.n) prova.perda /= prova.n;
  const liga = publishModel(model, {}, (sorted.at(-1)?.[1] ?? 0) - 300 * DAY);
  for (const [app, official] of Object.entries(names)) if (liga.equipas[official]) liga.equipas[app] = liga.equipas[official];
  return { liga: { ...liga, sets, nomes: names }, prova };
}

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown, kept?: unknown) => void; log: (line: string) => void; events: readonly MultiSportEvent[] };
export function updateVolleyPt({ read, write, log, events }: Tools, fresh: Readonly<Partial<Record<VolleyGroup, readonly SportRow[]>>>): void {
  for (const group of Object.keys(VOLLEY_PT) as VolleyGroup[]) {
    const { liga: league, irma } = VOLLEY_PT[group], file = `modalidades/${league}.json`, stored = read<SportRow[]>(file, []), saved = onlyReal(stored), rows = new Map(saved.map((r) => [r[0], r]));
    for (const row of fresh[group] ?? []) rows.set(row[0], row);
    if (rows.size !== stored.length) write(file, [...rows.values()].sort((a, b) => a[1] - b[1]), saved);
    const points = read<PointsFile | null>("pontos.json", null), before = points?.ligas[league], shape = points?.ligas[irma]?.sets;
    if (!points || !shape || !rows.size) continue;
    const teams = [...new Set([...rows.values()].flatMap((r) => [r[2], r[3]]))], table = teams.map((name, i): Row => [i + 1, name]), names = { ...before?.nomes };
    for (const e of events) if (e.leagueKey === group && /, Portugal$/.test(e.competition)) for (const name of [e.home, e.away]) { const at = findPlace(name, table); if (at) names[eloKey(name)] = eloKey(teams[at - 1]); }
    if (before && rows.size === stored.length && Object.keys(names).length === Object.keys(before.nomes ?? {}).length) continue;
    const { liga, prova } = buildVolleyPt([...rows.values()], league, shape, names), good = prova.n >= MIN_TESTED && prova.perda <= MAX_LOSS, ligas = { ...points.ligas };
    if (good) ligas[league] = liga; else delete ligas[league];
    write("pontos.json", { ...points, ligas });
    log(`${league}: ${rows.size} jogos, ${prova.certos} certos em ${prova.n}, perda ${prova.perda.toFixed(3)}${good ? ", em uso" : ", ainda não chega"}`);
  }
}
