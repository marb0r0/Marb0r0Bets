import { useEffect } from "react";
import { copySettings, syncCopy } from "../lib/copia";

const RETURN = 10 * 60_000, AFTER_CHANGE = 60_000, GAP = 5 * 60_000;
/** Mantém a cópia em dia: ao abrir, ao voltar à app e um pouco depois de mexer em apostas. */
export function useCopia(ready: boolean): void {
  useEffect(() => {
    if (!ready) return;
    let last = 0, timer = 0, stopped = false;
    const sync = async (refresh: boolean) => {
      const own = copySettings(window.localStorage);
      if (!own || stopped) return;
      last = Date.now();
      const { mudou } = await syncCopy(window.localStorage, own.codigo);
      // Só ao abrir ou voltar: recarregar a meio do uso fazia perder o que a pessoa está a escrever.
      if (mudou && refresh && !stopped) window.location.reload();
    };
    const back = () => { if (document.visibilityState === "visible" && Date.now() - last > RETURN) void sync(true); };
    const changed = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void sync(false), Math.max(AFTER_CHANGE, last + GAP - Date.now())); };
    void sync(true);
    document.addEventListener("visibilitychange", back);
    window.addEventListener("marb0ro:state-updated", changed);
    return () => { stopped = true; window.clearTimeout(timer); document.removeEventListener("visibilitychange", back); window.removeEventListener("marb0ro:state-updated", changed); };
  }, [ready]);
}
