import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { periods, SPANS, type CountFile, type CountSport, type Span } from "../lib/contagem";
import { fetchCounts } from "../lib/dados-client";

const SPORTS: ReadonlyArray<{ id: CountSport; name: string }> = [{ id: "tudo", name: "Tudo" }, { id: "f", name: "Futebol" }, { id: "m", name: "Outras modalidades" }];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });

/** Tips lançadas, certas e erradas em cada dia, semana, mês e ano. */
export default function TipCounter() {
  const [file, setFile] = useState<CountFile | null>(null);
  const [span, setSpan] = useState<Span>("dia");
  const [sport, setSport] = useState<CountSport>("tudo");
  const [key, setKey] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const read = () => void fetchCounts().then((value) => { if (active && value) setFile(value); });
    read();
    const timer = window.setInterval(read, 5 * 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  const now = today(), list = useMemo(() => periods(file, span, sport, now), [file, span, sport, now]);
  if (!file) return null;
  const own = periods(file, span, sport, now), present = own.findIndex((p) => /^(Hoje|Est[ea])/.test(p.label));
  const found = key ? list.findIndex((p) => p.key === key) : present, index = found < 0 ? present : found, period = list[index];
  const decided = period.won + period.lost, move = (step: number) => setKey(list[index + step]?.key ?? null);
  return (
    <section className="tip-counter" aria-labelledby="tip-counter">
      <div className="tip-counter-head">
        <h2 id="tip-counter">Contagem de tips</h2>
        <select value={sport} onChange={(e) => setSport(e.target.value as CountSport)} aria-label="Desporto da contagem">
          {SPORTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <div className="tip-counter-spans" role="group" aria-label="Período">
        {SPANS.map((s) => <button key={s.id} type="button" aria-pressed={span === s.id} onClick={() => { setSpan(s.id); setKey(null); }}>{s.name}</button>)}
      </div>
      <div className="tip-counter-when">
        <button type="button" onClick={() => move(1)} disabled={index >= list.length - 1} aria-label="Período anterior"><ChevronLeft size={18} /></button>
        <strong aria-live="polite">{period.label}</strong>
        <button type="button" onClick={() => move(-1)} disabled={index <= 0} aria-label="Período seguinte"><ChevronRight size={18} /></button>
      </div>
      <dl>
        <div><dt>Lançadas</dt><dd>{period.launched}</dd></div>
        <div className="is-won"><dt>Certas</dt><dd>{period.won}</dd></div>
        <div className="is-lost"><dt>Erradas</dt><dd>{period.lost}</dd></div>
      </dl>
      <p>{period.launched === 0 ? "Ainda sem tips neste período." : <>{decided > 0 && <b>{Math.round((period.won / decided) * 100)}% de acerto</b>}{decided > 0 && period.open > 0 && ", "}{period.open > 0 && `${period.open} por decidir`}</>}</p>
    </section>
  );
}
