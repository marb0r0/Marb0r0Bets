import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useContagem } from "../hooks/useContagem";
import { firstDay, periods, SPANS, spanKey, spanRange, type CountSport, type Span } from "../lib/contagem";
import { READING, readingOf } from "../lib/resumo-semanal";
import ApostasDoDia from "./ApostasDoDia";
import PorquePeriodo from "./PorquePeriodo";
import TabelaContagem from "./TabelaContagem";

const SPORTS: ReadonlyArray<{ id: CountSport; name: string }> = [{ id: "tudo", name: "Tudo" }, { id: "f", name: "Futebol" }, { id: "m", name: "Outras modalidades" }, { id: "v", name: "Ao vivo" }, { id: "e", name: "Jogadores e cantos" }, { id: "x", name: "Múltiplas" }];
const AROUND = 2 * Math.PI * 74;
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** Etiqueta curta por baixo de cada anel pequeno. */
const tick = (key: string, span: Span) => (span === "ano" ? key : span === "mes" ? MONTHS[Number(key.slice(5)) - 1] : `${Number(key.slice(8))}/${Number(key.slice(5, 7))}`);
const longDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * Os totais aparecem uma só vez, no painel. Por baixo vem a mesma conta repartida, o porquê e, num dia, a lista das apostas.
 * O dia escolhido manda em tudo: a semana, o mês e o ano são os desse dia.
 */
export default function Contagem({ day, onDay, span, onSpan }: { /** AAAA-MM-DD */ day: string; onDay: (day: string) => void; span: Span; onSpan: (span: Span) => void }) {
  const { file, today } = useContagem(), [sport, setSport] = useState<CountSport>("tudo"), key = spanKey(day, span);
  const list = useMemo(() => periods(file, span, sport, today, day), [file, span, sport, today, day]);
  if (!file) return <><div className="empty-box">A carregar a contagem…</div><ApostasDoDia day={day} /></>;
  const index = Math.max(0, list.findIndex((p) => p.key === key)), period = list[index], decided = period.won + period.lost, share = decided ? period.won / decided : 0, [from, to] = spanRange(key, span);
  const choose = (next: string | undefined) => { if (!next) return; const [a, b] = spanRange(next, span); onDay(today >= a && today <= b ? today : b); };
  // Os sete períodos à volta do escolhido, do mais antigo para o mais recente.
  const first = Math.max(0, Math.min(index - 3, list.length - 7)), strip = list.slice(first, first + 7).reverse(), since = span === "sempre" ? firstDay(file) : null;
  return (
    <>
      <section className="tip-counter" aria-labelledby="tip-counter">
        <div className="tip-counter-head">
          <div className="tip-counter-spans" role="group" aria-label="Período">
            {SPANS.map((s) => <button key={s.id} type="button" aria-pressed={span === s.id} onClick={() => onSpan(s.id)}>{s.name}</button>)}
          </div>
          <select value={sport} onChange={(e) => setSport(e.target.value as CountSport)} aria-label="O que contar">
            {SPORTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div className="tip-counter-body">
          <div className="tip-counter-ring" role="img" aria-label={decided ? `${Math.round(share * 100)}% de acerto` : "Ainda sem resultados"}>
            <svg viewBox="0 0 180 180" aria-hidden="true">
              <circle className="is-track" cx="90" cy="90" r="74" />
              {decided > 0 && <circle className="is-fill" cx="90" cy="90" r="74" strokeDasharray={`${AROUND * share} ${AROUND}`} transform="rotate(-90 90 90)" />}
            </svg>
            <span aria-hidden="true">{decided > 0 ? <><b>{Math.round(share * 100)}%</b><small>de acerto</small></> : <><i /><small>{period.open > 0 ? "a decorrer" : "sem apostas"}</small></>}</span>
          </div>
          <div className="tip-counter-main">
            <h2 id="tip-counter" aria-live="polite">{since ? `Desde ${longDay(since)}` : period.label}</h2>
            <dl>
              <div><dt>Saíram</dt><dd>{period.launched}</dd></div>
              <div><dt>Certas</dt><dd>{period.won}</dd></div>
              <div><dt>Erradas</dt><dd>{period.lost}</dd></div>
              <div><dt>Por decidir</dt><dd>{period.open}</dd></div>
            </dl>
            {period.expected !== null && <p className="tip-counter-note">Esperávamos {Math.round(period.expected)} {Math.round(period.expected) === 1 ? "certa" : "certas"} em {decided}. {READING[readingOf(period.won, decided, period.expected)]}</p>}
          </div>
        </div>
        {list.length > 1 && (
          <div className="tip-counter-strip">
            <button type="button" className="is-arrow" onClick={() => choose(list[index + 1]?.key)} disabled={index >= list.length - 1} aria-label="Período anterior"><ChevronLeft size={18} /></button>
            <ol>
              {strip.map((p) => {
                const total = p.won + p.lost;
                return (
                  <li key={p.key}>
                    <button type="button" aria-pressed={p.key === key} onClick={() => choose(p.key)} aria-label={`${p.label}: ${p.won} certas, ${p.lost} erradas`}>
                      <svg viewBox="0 0 62 62" aria-hidden="true"><circle className="is-track" cx="31" cy="31" r="24" />{total > 0 && <circle className="is-fill" cx="31" cy="31" r="24" strokeDasharray={`${(150.8 * p.won) / total} 150.8`} transform="rotate(-90 31 31)" />}</svg>
                      <small>{tick(p.key, span)}</small>
                    </button>
                  </li>
                );
              })}
            </ol>
            <button type="button" className="is-arrow" onClick={() => choose(list[index - 1]?.key)} disabled={index <= 0} aria-label="Período seguinte"><ChevronRight size={18} /></button>
          </div>
        )}
      </section>
      <TabelaContagem file={file} span={span} period={key} sport={sport} today={today} />
      {span !== "ano" && span !== "sempre" && sport !== "x" && <PorquePeriodo from={from} to={to} sport={sport} />}
      {span === "dia" && <ApostasDoDia day={day} />}
    </>
  );
}
