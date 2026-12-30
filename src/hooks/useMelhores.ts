import { API_SPORTS_LIGADA } from "../lib/fontes";
import { useEffect, useState } from "react";
import { timeoutSignal } from "../lib/timeout-signal";

export type Best = { casa: string; odd: number; licenca: boolean };
type Table = Record<string, Best>;
let known: Table = {}, at = 0, task: Promise<void> | null = null;
const listeners = new Set<(table: Table) => void>();
/** Como o servidor lê poucos jogos de cada vez, volta-se a perguntar de dois em dois minutos. */
const EVERY = 2 * 60_000;
function read(): void {
  if (!API_SPORTS_LIGADA || task || Date.now() - at < EVERY / 2) return;
  at = Date.now();
  task = fetch("/api/casas?melhores=1", { signal: timeoutSignal(45_000) })
    .then(async (r) => { const table = r.ok ? ((await r.json()) as { melhores?: Table }).melhores : null; if (table) { known = table; for (const tell of listeners) tell(table); } })
    .catch(() => undefined).finally(() => { task = null; });
}
/** O melhor preço das casas para cada escolha do dia, por `jogo|aposta`. */
export function useMelhores(): Table {
  const [table, setTable] = useState(known);
  useEffect(() => {
    listeners.add(setTable);
    setTable(known);
    read();
    const timer = window.setInterval(() => { if (!document.hidden) read(); }, EVERY);
    return () => { listeners.delete(setTable); window.clearInterval(timer); };
  }, []);
  return table;
}
