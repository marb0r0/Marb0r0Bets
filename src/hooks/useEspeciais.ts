import { useEffect, useState } from "react";
import { fetchSpecials } from "../lib/dados-client";
import type { SpecialPick } from "../lib/especiais";

const NONE: SpecialPick[] = [];
/** Cantos, remates, cartões e jogadores. Volta a perguntar enquanto a página está aberta. */
export function useEspeciais(): SpecialPick[] {
  const [list, setList] = useState<SpecialPick[]>(NONE);
  useEffect(() => {
    let on = true;
    const read = () => void fetchSpecials().then((f) => { if (on && f) setList(f.escolhas); });
    read();
    const timer = window.setInterval(() => { if (!document.hidden) read(); }, 60_000);
    return () => { on = false; window.clearInterval(timer); };
  }, []);
  return list;
}
