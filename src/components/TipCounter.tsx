import { lisbonDay } from "../lib/hora";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRegisto } from "../hooks/useRegisto";
import { useEspeciais } from "../hooks/useEspeciais";
import { useMultiplas } from "../hooks/useConversa";
import { countsAs } from "../lib/lista-prognosticos";
import TabelaContagem from "./TabelaContagem";
import { periods, SPANS, updateCounts, type CountSport, type Span } from "../lib/contagem";

const SPORTS: ReadonlyArray<{ id: CountSport; name: string }> = [{ id: "tudo", name: "Tudo" }, { id: "f", name: "Futebol" }, { id: "m", name: "Outras modalidades" }, { id: "v", name: "Ao vivo" }, { id: "e", name: "Jogadores e cantos" }, { id: "x", name: "Múltiplas" }];
const today = () => lisbonDay(Date.now());

const AROUND = 2 * Math.PI * 74;
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** Etiqueta curta por baixo de cada anel pequeno. */
const tick = (key: string, span: Span) => (span === "ano" ? key : span === "mes" ? MONTHS[Number(key.slice(5)) - 1] : `${Number(key.slice(8))}/${Number(key.slice(5, 7))}`);

/** Tips lançadas, certas e erradas em cada dia, semana, mês e ano. O dia é o que está escolhido na página. */
export default function TipCounter({ day, onDay }: { day: string; onDay: (day: string) => void }) {
  const registry = useRegisto(), especiais = useEspeciais(), multis = useMultiplas(), now = today();
  const [span, setSpan] = useState<Span>("dia"), [sport, setSport] = useState<CountSport>("tudo"), [key, setKey] = useState<string | null>(null);
  // O ficheiro guarda os dias antigos; os que ainda têm jogos contam-se com o marcador de agora.
  const file = useMemo(() => (registry.pronto && (registry.contagem || registry.futebol.length || registry.outras.length || registry.vivo.length) ? updateCounts(registry.contagem, registry.futebol, registry.outras, Date.now(), undefined, registry.vivo, countsAs(multis, now), especiais) : null), [registry, especiais, multis, now]);
  // Semana, mês e ano não mudam com o dia escolhido.
  const list = useMemo(() => periods(file, span, sport, now, span === "dia" ? day : now), [file, span, sport, now, day]);
  if (!file) return null;
  const present = list.findIndex((p) => /^(Hoje|Est[ea])/.test(p.label)), wanted = span === "dia" ? day : key;
  const found = wanted ? list.findIndex((p) => p.key === wanted) : present, index = found < 0 ? present : found, period = list[index];
  const choose = (next: string | undefined) => { if (!next) return; if (span === "dia") onDay(next); else setKey(next); };
  const decided = period.won + period.lost, move = (step: number) => choose(list[index + step]?.key);
  // Os sete períodos à volta do escolhido, do mais antigo para o mais recente.
  const first = Math.max(0, Math.min(index - 3, list.length - 7)), strip = list.slice(first, first + 7).reverse();
  return (
    <>
    <section className="tip-counter" aria-labelledby="tip-counter">
      <div className="tip-counter-head">
        <h2 id="tip-counter">Contagem</h2>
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
            <div><dt>Saíram</dt><dd>{period.launched}</dd></div>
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
                  <button type="button" aria-pressed={p.key === period.key} onClick={() => choose(p.key)} aria-label={`${p.label}: ${p.won} certas, ${p.lost} erradas`}>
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
    <TabelaContagem file={file} span={span} period={period.key} label={period.label} today={now} />
    </>
  );
}
