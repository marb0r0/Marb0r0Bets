import { useEffect, useRef, useState } from "react";

/** Resultado de uma equipa. Quando sobe, o número salta e mostra por instantes quanto marcou. */
export default function Pontos({ value, className = "coupon-score" }: { value: number | string | null | undefined; className?: string }) {
  const now = value === null || value === undefined || value === "" ? NaN : Number(value), before = useRef(now), [gain, setGain] = useState(0);
  useEffect(() => {
    const delta = now - before.current;
    before.current = now;
    if (!(delta > 0)) return;
    setGain(delta);
    const timer = window.setTimeout(() => setGain(0), 6000);
    return () => window.clearTimeout(timer);
  }, [now]);
  return <b className={`${className}${gain ? " subiu" : ""}`}>{gain > 0 && <em key={now}>+{gain}</em>}{value ?? "–"}</b>;
}
