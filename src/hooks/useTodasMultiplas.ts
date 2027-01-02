import { useEffect, useMemo, useState } from "react";
import { fetchMultis } from "../lib/dados-client";
import type { Multi } from "../lib/multiplas";
import { useMultiplas } from "./useConversa";

/** Todas as múltiplas guardadas, com as dos últimos dias como estão agora. `null`: o ficheiro ainda não chegou. */
export function useTodasMultiplas(wanted = true): Multi[] | null {
  const recent = useMultiplas(), [old, setOld] = useState<Multi[] | null>(null);
  useEffect(() => { let on = true; if (wanted) void fetchMultis().then((file) => { if (on && file) setOld(file.lista); }); return () => { on = false; }; }, [wanted]);
  return useMemo(() => (old ? [...new Map([...old, ...recent].map((m) => [m.id, m])).values()] : null), [old, recent]);
}
