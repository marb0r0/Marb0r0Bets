/** Junta às tabelas da ESPN as dos campeonatos que ela não tem: os abertos do futebol e o basquetebol europeu. */
import { WORLD_LEAGUES, worldTeam } from "../src/lib/basquete-mundo.ts";
import { isDomesticLeague, type Place, type PlacesFile } from "../src/lib/lugares.ts";
import { nameLikeness, shortNameOf, tableOf, type SourceSport, type SourceTable } from "./ao-vivo.ts";
import { apiSportsPlaces, type ApiPlace } from "./api-sports.ts";
import { apiFootballKey } from "./env.ts";
import { loadFinals, loadOpenGames, loadPlaces } from "./dados.ts";
import { sharedStore, type Store } from "./memoria.ts";

/** Taças e provas em grupos não têm uma tabela só. */
const NO_TABLE = new Set(["portugal-basketball-cup", "portugal-lpb-cup", "eurocup-basketball", "basketball-champions-league", "fiba-europe-cup", "europe-cup"]);
const FRESH = 3 * 3_600_000, KEEP = 7 * 86_400, PER_CALL = 8, NEAR = 2 * 86_400_000;
type Kept = { em: number; linhas: Array<[name: string, pos: number, total: number]> };

/** Nome e lugar de cada equipa. Uma tabela em grupos fica de fora: o mesmo lugar repetia-se em equipas diferentes. */
export function readTable(raw: SourceTable | null): Kept["linhas"] {
  const tables = (raw?.tables ?? []).filter((t) => t.rows?.length), rows = tables.length === 1 ? tables[0].rows! : [];
  return rows.flatMap((r): Kept["linhas"] => (r.team && Number.isInteger(r.pos) && r.pos! > 0 && (r.p ?? 0) > 0 ? [[r.team.replace(/\s*\([^)]*\)\s*$/, ""), r.pos!, rows.length]] : []));
}
/** Equipas que a fonte das tabelas chama por outro nome. */
const ALSO: Record<string, readonly string[]> = {
  "Raja Casablanca": ["Raja Club Athletic", "Raja CA", "Raja"], "Wydad AC": ["Wydad Casablanca", "Wydad Athletic Club"], "IR Tanger": ["Ittihad Tanger", "Ittihad Riadi Tanger", "IRT Tanger"], "Widad Temara": ["Wydad Temara", "Wydad de Temara"],
  "National Bank Egypt": ["National Bank of Egypt", "National Bank", "NBE"], "Al Khalidiyah": ["Al Khaldiya", "Khaldiya", "Al Khalidiya"],
};
/** A equipa da tabela com o nome que a app usa. Na dúvida entre duas, nenhuma. */
export function placeByName(lines: Kept["linhas"], name: string): [pos: number, total: number] | null {
  let best: Kept["linhas"][number] | null = null, top = 0, tied = false;
  for (const line of lines) {
    const like = nameLikeness(line[0], name);
    if (!(like >= 0.75 || (like >= 0.45 && shortNameOf(line[0], name))) || like < top) continue;
    tied = like === top; top = like; best = line;
  }
  return best && !tied ? [best[1], best[2]] : null;
}

export async function allPlaces(options: { store?: Store; fetcher?: typeof fetch; now?: number } = {}): Promise<{ file: PlacesFile | null; completo: boolean }> {
  const now = options.now ?? Date.now(), store = options.store ?? sharedStore("lugares-v1");
  const [base, open, finals] = await Promise.all([loadPlaces(options.fetcher).catch(() => null), loadOpenGames(options.fetcher).catch(() => null), loadFinals(options.fetcher).catch(() => null)]);
  const names = new Map<string, Set<string>>();
  for (const g of open?.jogos ?? []) if (isDomesticLeague(g.liga) && Math.abs(Date.parse(g.inicio) - now) < NEAR) { const own = names.get(g.liga) ?? new Set<string>(); own.add(g.casa).add(g.fora); names.set(g.liga, own); }
  const wanted: Array<{ id: string; sport: SourceSport; slug: string }> = [
    ...[...names.keys()].flatMap((id) => (finals?.ligas && Object.hasOwn(finals.ligas, id) ? [{ id, sport: "football" as const, slug: finals.ligas[id] }] : [])),
    ...WORLD_LEAGUES.filter((l) => !NO_TABLE.has(l.id)).map((l) => ({ id: l.id, sport: "basketball" as const, slug: l.id })),
  ];
  const kept = new Map(await Promise.all(wanted.map(async (w) => [w.id, await store.get<Kept>(w.id).catch(() => null)] as const)));
  const old = wanted.filter((w) => !(now - (kept.get(w.id)?.em ?? 0) < FRESH));
  await Promise.all(old.slice(0, PER_CALL).map(async (w) => {
    const raw = await tableOf(w.sport, w.slug, options.fetcher);
    if (!raw) return;
    const next: Kept = { em: now, linhas: readTable(raw) };
    kept.set(w.id, next);
    await store.set(w.id, next, KEEP).catch(() => undefined);
  }));
  const equipas: Record<string, Place> = { ...base?.equipas };
  for (const w of wanted) {
    const lines = kept.get(w.id)?.linhas ?? [];
    if (w.sport === "basketball") for (const [name, pos, total] of lines) equipas[`${w.id}|${worldTeam(name)}`] = [pos, total, w.id];
    else for (const name of names.get(w.id) ?? []) { const place = [name, ...(Object.hasOwn(ALSO, name) ? ALSO[name] : [])].reduce<ReturnType<typeof placeByName>>((found, own) => found ?? placeByName(lines, own), null); if (place) equipas[`${w.id}|${name}`] = [...place, w.id]; }
  }
  const halls = await Promise.all((["handball", "volleyball"] as const).map((sport) => apiSportsPlaces(sport, { key: apiFootballKey(), fetcher: options.fetcher, now, ...(options.store ? { store: options.store } : {}) }).catch((): ApiPlace[] => [])));
  for (const [name, pos, total, key] of halls.flat()) equipas[`${key}|${name}`] = [pos, total, key];
  const file = Object.keys(equipas).length ? { em: base?.em ?? new Date(now).toISOString(), equipas, lidas: {} } : null;
  return { file, completo: old.length <= PER_CALL };
}
