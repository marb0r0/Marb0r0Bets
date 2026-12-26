/**
 * Enquanto a base de dados está parada, o que é da pessoa (apostas, banca, boletim, desafio) fica na memória partilhada
 * e volta para a base de dados quando ela responder. Os registos grandes, que se refazem sozinhos, ficam de fora para
 * não gastar a quota gratuita.
 */
import { DAY, pack, sharedStore, unpack, type Store } from "./memoria.ts";

type Dict = Record<string, unknown>;
export const OWN_KEYS = ["betLedger", "tipJournal", "bankrollBets", "bankroll", "challengeHistory", "challengeState", "tipsterDiscipline", "betclicOdds", "slip", "slipUpdatedAt", "stake", "stakeUpdatedAt",
  "slotSessions", "slotSessionsResetAt", "slotSessionsDeletedAt", "slotFavorites", "slotFavoritesUpdatedAt", "slotRtpOverrides", "slotRtpOverridesUpdatedAt"] as const;
type Kept = { rev: number; dados: string };
const KEY = "estado", MAX = 1_500_000;
const store = () => sharedStore("reserva-v1");
export const ownPart = (payload: Dict): Dict => Object.fromEntries(OWN_KEYS.filter((k) => payload[k] !== undefined && payload[k] !== null).map((k) => [k, payload[k]]));

export async function readReserve(at: Store = store()): Promise<{ rev: number; payload: Dict } | null> {
  const kept = await at.get<Kept>(KEY), payload = unpack<Dict>(kept?.dados);
  return kept && payload ? { rev: kept.rev, payload } : null;
}
/** Junta o que chega ao que já lá estava. `null` se não couber ou se a memória não responder. */
export async function writeReserve(body: Dict, merge: (current: Dict, body: Dict) => Dict, same: (a: Dict, b: Dict) => boolean, at: Store = store()): Promise<{ rev: number; previous: number; payload: Dict } | null> {
  const before = await readReserve(at), current = before?.payload ?? {}, next = merge(current, ownPart(body)), own = ownPart(next), previous = before?.rev ?? 0;
  if (before && same(current, own)) return { rev: previous, previous, payload: next };
  const dados = pack(own);
  if (dados.length > MAX) return null;
  await at.set(KEY, { rev: previous + 1, dados } satisfies Kept, 90 * DAY);
  // Confirma que ficou lá: dizer que está guardado sem estar era pior do que um erro.
  const check = await at.get<Kept>(KEY);
  return check?.dados === dados ? { rev: previous + 1, previous, payload: next } : null;
}
export const clearReserve = (at: Store = store()): Promise<void> => at.set(KEY, { rev: 0, dados: "" } satisfies Kept, 60);
export const reserveEtag = (rev: number): string => `"e${rev}"`;
