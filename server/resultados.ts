/** Resultados em falta: guarda os que o administrador põe e procura os outros numa segunda fonte. */
import { betOutcome } from "../src/lib/apostas-modalidades.ts";
import { resolveBinaryMarketOutcome } from "../src/lib/calibration.ts";
import { PRICE_SPORTS, type PriceSport } from "../src/lib/casas.ts";
import { isManual, manualKey, mergeManual, missingResults, type Manual } from "../src/lib/resultado-manual.ts";
import { forgetManual } from "./dados.ts";
import { nameLikeness } from "./ao-vivo.ts";
import { askApi, type Reach } from "./api-sports.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";

const KEEP = 60 * DAY, MINUTE = 60_000;
export const manualStore = (): Store => sharedStore("resultados-v1");
export const readManual = async (store: Store = manualStore()): Promise<Manual[]> => { const list = await store.get<Manual[]>("lista").catch(() => null); return Array.isArray(list) ? list.filter(isManual) : []; };
/** `null` quando o pedido não serve ou não ficou guardado. */
export async function saveManual(raw: Record<string, unknown>, de: Manual["de"], { store = manualStore(), now = Date.now() }: { store?: Store; now?: number } = {}): Promise<Manual | null> {
  const score = typeof raw.score === "string" ? raw.score.trim().replace(/\s*[-–]\s*/g, "–") : "";
  const next = { chave: raw.chave, ...(raw.nula === true ? { nula: true } : { won: raw.won }), ...(score ? { score } : {}), em: new Date(now).toISOString(), ...(raw.corrige === true && de === "dono" ? { corrige: true } : {}), de };
  if (!isManual(next)) return null;
  // Uma leitura falhada não é uma lista vazia: gravar por cima apagava os outros.
  const before = await store.get<Manual[]>("lista");
  const lista = mergeManual((Array.isArray(before) ? before : []).filter(isManual), [next]);
  await store.set("lista", lista, KEEP);
  forgetManual();
  return (await readManual(store)).some((m) => m.chave === next.chave && m.em === next.em) ? next : null;
}

type Side = number | null | { total?: number | null };
type Row = { date?: string; fixture?: { date?: string; status?: { short?: string } }; game?: { date?: { timestamp?: number }; status?: { short?: string } }; status?: { short?: string }; teams?: { home?: { name?: string }; away?: { name?: string } }; score?: { fulltime?: { home?: number | null; away?: number | null } }; scores?: { home?: Side; away?: Side } };
const points = (v: Side | undefined): number | null => { const n = v && typeof v === "object" ? v.total : v; return typeof n === "number" ? n : null; };
export type Found = { hs: number; as: number } | "nula" | null;
/** O resultado deste jogo na lista do dia da segunda fonte. No futebol valem os 90 minutos. */
export function resultIn(rows: readonly Row[], sport: PriceSport, home: string, away: string, at: number): Found {
  const own = rows.flatMap((r) => {
    const raw = r.fixture?.date ?? r.date, when = raw ? Date.parse(raw) : Number(r.game?.date?.timestamp) * 1000, x = nameLikeness(home, r.teams?.home?.name ?? ""), y = nameLikeness(away, r.teams?.away?.name ?? "");
    return Math.abs(when - at) <= 90 * MINUTE && Math.min(x, y) >= 0.6 ? [{ r, sum: x + y }] : [];
  }).sort((a, b) => b.sum - a.sum);
  // Dois jogos igualmente parecidos: mais vale ficar por saber.
  if (!own.length || (own[1] && own[0].sum - own[1].sum < 0.15)) return null;
  const { r } = own[0], code = r.fixture?.status?.short ?? r.game?.status?.short ?? r.status?.short ?? "";
  if (/^(PST|POST|CANC|ABD)$/.test(code)) return "nula";
  if (!/^(FT|AET|PEN|AOT|AP)$/.test(code)) return null;
  const hs = sport === "football" ? r.score?.fulltime?.home ?? null : points(r.scores?.home), as = sport === "football" ? r.score?.fulltime?.away ?? null : points(r.scores?.away);
  return hs === null || as === null ? null : { hs, as };
}
type Bet = { matchId: string; match: string; title: string; market: string; kickoff: string; sport?: string; selection?: string; won?: boolean; nula?: boolean };
/** Um pedido por desporto e por dia, no máximo dois por volta, e só para o que já devia ter acabado. Cada dia volta a perguntar-se de duas em duas horas. */
export async function searchMissing(bets: readonly Bet[], reach: Reach & { manual?: Store }): Promise<Manual[]> {
  const now = reach.now ?? Date.now(), store = reach.manual ?? manualStore(), known = new Set((await readManual(store)).map((m) => m.chave)), byKey = new Map(bets.map((b) => [manualKey(b), b]));
  const open = missingResults(bets, now).filter((m) => !known.has(m.chave) && now - Date.parse(m.kickoff) < 40 * 60 * MINUTE), groups = new Map<string, Bet[]>();
  for (const m of open) {
    const bet = byKey.get(m.chave)!, sport = bet.sport ?? "football";
    if (!(PRICE_SPORTS as readonly string[]).includes(sport)) continue;
    const key = `${sport}|${bet.kickoff.slice(0, 10)}`;
    groups.set(key, [...(groups.get(key) ?? []), bet]);
  }
  const asked = (await store.get<Record<string, number>>("perguntas").catch(() => null)) ?? {}, out: Manual[] = [];
  const due = [...groups].filter(([key]) => now - (asked[key] ?? 0) > 120 * MINUTE).slice(0, 2);
  if (!due.length) return out;
  await store.set("perguntas", { ...Object.fromEntries(Object.entries(asked).filter(([, at]) => now - at < 3 * DAY * 1000)), ...Object.fromEntries(due.map(([key]) => [key, now])) }, 3 * DAY).catch(() => undefined);
  for (const [key, list] of due) {
    const [sport, day] = key.split("|") as [PriceSport, string], reply = await askApi<Row>(sport, `${sport === "football" ? "fixtures" : "games"}?date=${day}`, 80, reach);
    if ("error" in reply) continue;
    for (const bet of list) {
      const [home = "", away = ""] = bet.match.split(" – "), found = resultIn(reply.rows, sport, home, away, Date.parse(bet.kickoff));
      if (!found) continue;
      const won = found === "nula" ? null : sport === "football" ? resolveBinaryMarketOutcome(bet.market, found.hs, found.as) : betOutcome({ market: bet.market, selection: bet.selection ?? bet.title }, { home, away, ...found });
      if (found !== "nula" && won === null) continue;
      const saved = await saveManual({ chave: manualKey(bet), ...(found === "nula" ? { nula: true } : { won, score: `${found.hs}–${found.as}` }) }, "fonte", { store, now }).catch(() => null);
      if (saved) out.push(saved);
    }
  }
  return out;
}
