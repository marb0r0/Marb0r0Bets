/** Nomes das apostas de cantos e remates, iguais antes do jogo e ao vivo. */
export type PaceSide = "casa" | "fora" | "jogo";
const WORD: Record<string, [one: string, many: string]> = { cantos: ["canto", "cantos"], remates: ["remate", "remates"], alvo: ["remate à baliza", "remates à baliza"], cedo: ["canto", "cantos"], amarelos: ["cartão amarelo", "cartões amarelos"] };
export function paceTitle(casa: string, fora: string, { estat, quem, lado, meta }: { estat: string; quem: PaceSide; lado: "mais" | "menos"; meta: number }): string {
  const [one, many] = WORD[estat], who = quem === "casa" ? casa : fora, does = estat === "amarelos" ? "vê" : "faz";
  if (estat === "cedo") {
    const when = "antes do minuto 10";
    if (lado === "menos") return meta === 0 ? (quem === "jogo" ? `Nenhum canto ${when}` : `${who} sem cantos ${when}`) : `${quem === "jogo" ? "No" : `${who}: no`} máximo ${meta} ${meta === 1 ? one : many} ${when}`;
    const many_ = meta === 1 ? `pelo menos 1 ${one}` : `${meta} ou mais ${many}`;
    return quem === "jogo" ? `${many_[0].toUpperCase()}${many_.slice(1)} ${when}` : `${who} tem ${many_} ${when}`;
  }
  if (quem === "jogo") return `${lado === "mais" ? "Mais" : "Menos"} de ${lado === "mais" ? meta - 1 : meta},5 ${many} no jogo`;
  return lado === "mais" ? `${who} ${does} ${meta === 1 ? `pelo menos 1 ${one}` : `${meta} ou mais ${many}`}` : `${who} ${does} no máximo ${meta} ${meta === 1 ? one : many}`;
}
const MARKET = /^LC (cantos|remates|alvo) (casa|fora|jogo) (mais|menos) (\d+)$/;
export type PaceMarket = { estat: "cantos" | "remates" | "alvo"; quem: PaceSide; lado: "mais" | "menos"; meta: number };
export function readPaceMarket(market: string): PaceMarket | null {
  const m = MARKET.exec(market);
  return m ? { estat: m[1] as PaceMarket["estat"], quem: m[2] as PaceSide, lado: m[3] as "mais" | "menos", meta: Number(m[4]) } : null;
}
