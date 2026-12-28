/** Quanto pesa o árbitro nos cartões amarelos. Mede-se em cada recolha; só se usa se melhorar em jogos que não conhecia. */
export type RefGame = { at: number; arbitro: string; /** Amarelos do jogo. */ vistos: number; /** O que se esperava só pelas equipas. */ esperados: number };
export type RefProof = { jogos: number; arbitros: number; /** Erro a menos por mil, e a margem de 95%. */ ganho: number; margem: number; prova: boolean; fatores: Record<string, number> };
/** Cartões imaginários na média: um árbitro com poucos jogos quase não conta. */
const PULL = 40, MIN_SEEN = 5, MIN_GAMES = 600, SURE = 2.3;
const nameOf = (name: string) => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
/** Inicial e apelido: as fontes escrevem "Michael Oliver" e "M. Oliver". */
export const refKey = (name: string): string => { const words = nameOf(name.split(",")[0]).split(" ").filter(Boolean); return words.length > 1 ? `${words[0][0]} ${words[words.length - 1]}` : ""; };
export function refereeOf(raw: unknown): string {
  const list = (raw as { gameInfo?: { officials?: Array<{ displayName?: string; fullName?: string; position?: { name?: string; displayName?: string } }> } } | null)?.gameInfo?.officials ?? [];
  const main = list.find((o) => /^(center |main )?referee$/i.test(o.position?.displayName ?? o.position?.name ?? "")) ?? (list.length === 1 ? list[0] : undefined);
  return main?.fullName ?? main?.displayName ?? "";
}
export function learnReferees(games: readonly RefGame[]): RefProof {
  const seen = new Map<string, [cards: number, said: number, games: number]>(), gains: number[] = [], factor = (r: readonly [number, number, number]) => (r[0] + PULL) / (r[1] + PULL);
  for (const g of [...games].sort((a, b) => a.at - b.at)) {
    const key = refKey(g.arbitro), own = seen.get(key);
    if (!key || !(g.esperados > 0)) continue;
    if (own && own[2] >= MIN_SEEN) { const f = factor(own); gains.push(g.vistos * Math.log(f) - g.esperados * (f - 1)); }
    seen.set(key, [(own?.[0] ?? 0) + g.vistos, (own?.[1] ?? 0) + g.esperados, (own?.[2] ?? 0) + 1]);
  }
  const n = gains.length, mean = n ? gains.reduce((s, v) => s + v, 0) / n : 0, error = n > 1 ? Math.sqrt(gains.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) / n) : 0;
  return { jogos: n, arbitros: seen.size, ganho: Number((mean * 1000).toFixed(2)), margem: Number((1960 * error).toFixed(2)), prova: n >= MIN_GAMES && mean > SURE * error, fatores: Object.fromEntries([...seen].filter(([, r]) => r[2] >= MIN_SEEN).map(([k, r]) => [k, Number(factor(r).toFixed(3))])) };
}
