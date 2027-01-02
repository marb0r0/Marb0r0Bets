import { useMemo } from "react";
import { lacksProfit, updateCounts, type CountFile } from "../lib/contagem";
import { lisbonDay } from "../lib/hora";
import { countsAs } from "../lib/lista-prognosticos";
import { useMultiplas } from "./useConversa";
import { useEspeciais } from "./useEspeciais";
import { useRegisto } from "./useRegisto";
import { useTodasMultiplas } from "./useTodasMultiplas";

/**
 * A contagem que todas as páginas mostram. O ficheiro guarda os dias antigos; os que ainda têm jogos contam-se com o
 * marcador de agora. Nenhuma página faz contas suas: assim o mesmo dia dá o mesmo número em todo o lado.
 */
export function useContagem(): { file: CountFile | null; /** AAAA-MM-DD, em Portugal. */ today: string } {
  const registry = useRegisto(), especiais = useEspeciais(), multis = useMultiplas(), today = lisbonDay(Date.now());
  // O lucro das múltiplas antigas vem no ficheiro da contagem; enquanto lá não estiver, lê-se a lista inteira.
  const all = useTodasMultiplas(lacksProfit(registry.contagem, "x"));
  const file = useMemo(() => (registry.pronto && (registry.contagem || registry.futebol.length || registry.outras.length || registry.vivo.length)
    ? updateCounts(registry.contagem, registry.futebol, registry.outras, Date.now(), undefined, registry.vivo, all ?? countsAs(multis, today), especiais) : null), [registry, especiais, multis, all, today]);
  return { file, today };
}
