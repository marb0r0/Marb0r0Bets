import { useEffect, useState } from "react";

const SLOW_MS = 5000;
/** Aparece quando a espera já é longa, para ninguém pensar que a app parou. */
export function SlowNotice() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return <p className="muted-inline slow-notice" role="status">{slow ? "Está a demorar mais do que o normal: são muitos campeonatos. Os jogos aparecem assim que chegarem." : ""}</p>;
}
