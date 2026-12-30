import { useEffect, useMemo, useState } from "react";
import { fetchSpecials } from "../lib/dados-client";
import { isOpenSpecial, type SpecialPick } from "../lib/especiais";
import type { Now } from "../lib/registo-vivo";
import { useRegisto } from "./useRegisto";

const NONE: SpecialPick[] = [];
/** Cantos, remates, cartões e jogadores, com o marcador do jogo enquanto decorre. Volta a perguntar enquanto a página está aberta. */
export function useEspeciais(): SpecialPick[] {
  const [list, setList] = useState<SpecialPick[]>(NONE);
  useEffect(() => {
    let on = true;
    const read = () => void fetchSpecials().then((f) => { if (on && f) setList(f.escolhas); });
    read();
    const timer = window.setInterval(() => { if (!document.hidden) read(); }, 60_000);
    return () => { on = false; window.clearInterval(timer); };
  }, []);
  const { jogos } = useRegisto();
  return useMemo(() => list.map((p): SpecialPick & { agora?: Now } => { const g = isOpenSpecial(p) ? jogos.get(p.matchId) : undefined; return g?.fase === "in" ? { ...p, agora: { marcador: g.marcador, detalhe: g.detalhe, decidida: null } } : p; }), [list, jogos]);
}
