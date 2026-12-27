import { startTransition, useEffect, useState } from "react";

/**
 * Uma lista grande aparece aos poucos: os primeiros cartões já, os outros nas pausas a seguir.
 * Assim trocar de página responde logo, em vez de esperar por oitenta cartões.
 */
export function useAosPoucos(total: number, first = 10, step = 10): number {
  const [shown, setShown] = useState(first);
  useEffect(() => {
    if (shown >= total) return;
    const timer = window.setTimeout(() => startTransition(() => setShown((n) => n + step)), 60);
    return () => window.clearTimeout(timer);
  }, [shown, total, step]);
  return Math.min(shown, total);
}
