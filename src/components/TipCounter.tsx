import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { periods, SPANS, type CountFile, type CountSport, type Span } from "../lib/contagem";
import { fetchCounts } from "../lib/dados-client";

const SPORTS: ReadonlyArray<{ id: CountSport; name: string }> = [{ id: "tudo", name: "Tudo" }, { id: "f", name: "Futebol" }, { id: "m", name: "Outras modalidades" }];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });

const AROUND = 2 * Math.PI * 74;
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** Etiqueta curta por baixo de cada anel pequeno. */
const tick = (key: string, span: Span) => (span === "ano" ? key : span === "mes" ? MONTHS[Number(key.slice(5)) - 1] : `${Number(key.slice(8))}/${Number(key.slice(5, 7))}`);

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
  // Os sete períodos à volta do escolhido, do mais antigo para o mais recente.
  const first = Math.max(0, Math.min(index - 3, list.length - 7)), strip = list.slice(first, first + 7).reverse();
  return (
    <section className="tip-counter" aria-labelledby="tip-counter">
      <div className="tip-counter-head">
        <h2 id="tip-counter">Contagem de tips</h2>
        <select value={sport} onChange={(e) => setSport(e.target.value as CountSport)} aria-label="Desporto da contagem">
          {SPORTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>
      <div className="tip-counter-body">
        <div className="tip-counter-ring" role="img" aria-label={decided ? `${Math.round((period.won / decided) * 100)}% de acerto` : "Ainda sem resultados"}>
          <svg viewBox="0 0 180 180" aria-hidden="true">
            <circle className="is-track" cx="90" cy="90" r="74" />
            {decided > 0 && <circle className="is-fill" cx="90" cy="90" r="74" strokeDasharray={`${(AROUND * period.won) / decided} ${AROUND}`} transform="rotate(-90 90 90)" />}
          </svg>
          <span aria-hidden="true">{decided > 0 ? <><b>{Math.round((period.won / decided) * 100)}%</b><small>de acerto</small></> : <><i /><small>{period.open > 0 ? "a decorrer" : "sem tips"}</small></>}</span>
        </div>
        <div className="tip-counter-main">
          <p aria-live="polite">{period.label}</p>
          <dl>
            <div><dt>Lançadas</dt><dd>{period.launched}</dd></div>
            <div><dt>Certas</dt><dd>{period.won}</dd></div>
            <div><dt>Erradas</dt><dd>{period.lost}</dd></div>
            <div><dt>Por decidir</dt><dd>{period.open}</dd></div>
          </dl>
        </div>
      </div>
      <div className="tip-counter-spans" role="group" aria-label="Período">
        {SPANS.map((s) => <button key={s.id} type="button" aria-pressed={span === s.id} onClick={() => { setSpan(s.id); setKey(null); }}>{s.name}</button>)}
      </div>
      {list.length > 1 && (
        <div className="tip-counter-strip">
          <button type="button" className="is-arrow" onClick={() => move(1)} disabled={index >= list.length - 1} aria-label="Período anterior"><ChevronLeft size={18} /></button>
          <ol>
            {strip.map((p) => {
              const total = p.won + p.lost;
              return (
                <li key={p.key}>
                  <button type="button" aria-pressed={p.key === period.key} onClick={() => setKey(p.key)} aria-label={`${p.label}: ${p.won} certas, ${p.lost} erradas`}>
                    <svg viewBox="0 0 62 62" aria-hidden="true"><circle className="is-track" cx="31" cy="31" r="24" />{total > 0 && <circle className="is-fill" cx="31" cy="31" r="24" strokeDasharray={`${(150.8 * p.won) / total} 150.8`} transform="rotate(-90 31 31)" />}</svg>
                    <small>{tick(p.key, span)}</small>
                  </button>
                </li>
              );
            })}
          </ol>
          <button type="button" className="is-arrow" onClick={() => move(-1)} disabled={index <= 0} aria-label="Período seguinte"><ChevronRight size={18} /></button>
        </div>
      )}
    </section>
  );
}
