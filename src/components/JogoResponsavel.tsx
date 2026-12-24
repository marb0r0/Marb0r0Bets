import { useEffect, useRef, useState } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { loadLimits } from "../lib/limites";
import { loadPrefs, PREFS_EVENT } from "../lib/preferencias";
import { addUsage } from "../lib/tempo-uso";
import { BrandSymbol } from "./Brand";

/** Fim da pausa em curso, ou `null`. Volta a ver as horas a cada 30 segundos. */
export function usePause(): [string | null, () => void] {
  const read = () => loadLimits(window.localStorage).pauseUntil ?? null;
  const [until, setUntil] = useState<string | null>(read);
  useEffect(() => {
    const timer = window.setInterval(() => setUntil(read()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  return [until, () => setUntil(read())];
}

export function PauseScreen({ until }: { until: string }) {
  return (
    <main className="pause-screen">
      <BrandSymbol />
      <h1>Estás em pausa</h1>
      <p>A app volta a abrir a {new Date(until).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.</p>
      <p>Se precisares de falar com alguém, a Linha Vida é gratuita: <a href="tel:1414">1414</a>.</p>
    </main>
  );
}

function Reminder({ minutes, onContinue, onPreferences }: { minutes: number; onContinue: () => void; onPreferences: () => void }) {
  const box = useFocusTrap<HTMLDivElement>(true);
  const time = minutes < 60 ? `${minutes} minutos` : `${Math.floor(minutes / 60)} ${minutes < 120 ? "hora" : "horas"}${minutes % 60 ? ` e ${minutes % 60} minutos` : ""}`;
  return (
    <div className="xray-overlay" role="dialog" aria-modal="true" aria-label="Aviso de tempo">
      <div className="xray-backdrop" />
      <div className="xray-modal time-modal" ref={box}>
        <h2>Já estás aqui há {time}</h2>
        <p>Boa altura para fazer um intervalo.</p>
        <div className="toolbar-actions">
          <button type="button" className="primary-btn" onClick={onContinue}>Continuar</button>
          <button type="button" className="secondary-btn" onClick={onPreferences}>Limites e pausas</button>
        </div>
      </div>
    </div>
  );
}

/** Conta só o tempo com a app à vista. */
export function TimeReminder({ onPreferences }: { onPreferences: () => void }) {
  const seconds = useRef(0);
  const [every, setEvery] = useState(() => loadPrefs().reminder);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    const changed = () => setEvery(loadPrefs().reminder);
    window.addEventListener(PREFS_EVENT, changed);
    return () => window.removeEventListener(PREFS_EVENT, changed);
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!document.hidden) addUsage(window.localStorage, 30); }, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!every) return;
    let last = Math.floor(seconds.current / 60 / every);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      seconds.current += 10;
      const now = Math.floor(seconds.current / 60 / every);
      if (now > last) { last = now; setShown(now * every); }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [every]);
  if (shown === null) return null;
  return <Reminder minutes={shown} onContinue={() => setShown(null)} onPreferences={() => { setShown(null); onPreferences(); }} />;
}
