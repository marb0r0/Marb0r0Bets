import { useEffect, useState } from "react";

const OLD_MINUTES = 6;
/** A que horas são os jogos no ecrã. Muda de tom quando já não são recentes. */
export function DataAge({ at }: { at?: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [at]);
  const time = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(time)) return null;
  const old = now - time > OLD_MINUTES * 60_000;
  const sameDay = new Date(time).toDateString() === new Date(now).toDateString();
  const text = new Date(time).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit", ...(sameDay ? {} : { day: "numeric", month: "short" }) });
  return <p className={old ? "data-age is-old" : "data-age"}>{old ? `Dados guardados, das ${text}. A tentar atualizar.` : `Atualizado às ${text}`}</p>;
}
