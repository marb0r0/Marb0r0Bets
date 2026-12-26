import PublicResults from "./PublicResults";
import ResumoSemana from "./ResumoSemana";
import TipCounter from "./TipCounter";

export type ResultsView = "geral" | "resumo" | "dias";
const VIEWS: ReadonlyArray<{ id: ResultsView; name: string }> = [{ id: "geral", name: "Acerto" }, { id: "resumo", name: "Semana e mês" }, { id: "dias", name: "Dia a dia" }];
/** Os resultados em três partes, cada uma com uma pergunta: quanto acertámos, o que correu bem ou mal, e aposta a aposta. */
export default function Resultados({ view, onView }: { view: ResultsView; onView: (view: ResultsView) => void }) {
  return (
    <div className="resultados">
      <div className="sport-chips" role="tablist" aria-label="Resultados">
        {VIEWS.map((v) => <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => onView(v.id)}>{v.name}</button>)}
      </div>
      {view === "geral" ? <><TipCounter /><PublicResults view="geral" /></> : view === "resumo" ? <ResumoSemana /> : <PublicResults view="dias" />}
    </div>
  );
}
