import AcertoEspeciais from "./AcertoEspeciais";
import ApostasDoDia from "./ApostasDoDia";
import PublicResults from "./PublicResults";
import ResultadosEmFalta from "./ResultadosEmFalta";
import { isAdmin } from "../lib/role";
import ResumoSemana from "./ResumoSemana";
import TipCounter from "./TipCounter";
import { DataAge } from "./DataAge";
import { useRegisto } from "../hooks/useRegisto";

export type ResultsView = "geral" | "numeros" | "resumo";
const VIEWS: ReadonlyArray<{ id: ResultsView; name: string }> = [{ id: "geral", name: "Dia a dia" }, { id: "numeros", name: "Estatísticas" }, { id: "resumo", name: "Semana e mês" }];
/** O dia escolhido em cima manda no contador e na lista; a semana, o mês e o ano ficam como estão. */
export default function Resultados({ view, onView, day, onDay }: { view: ResultsView; onView: (view: ResultsView) => void; /** AAAA-MM-DD */ day: string; onDay: (day: string) => void }) {
  const registry = useRegisto();
  return (
    <div className="resultados">
      <div className="sport-chips" role="tablist" aria-label="Resultados">
        {VIEWS.map((v) => <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => onView(v.id)}>{v.name}</button>)}
        <DataAge at={registry.em || undefined} />
      </div>
      {view === "resumo" ? <ResumoSemana /> : view === "numeros" ? <><PublicResults /><AcertoEspeciais /></> : <>
        {isAdmin() && <ResultadosEmFalta />}
        <TipCounter day={day} onDay={onDay} />
        <ApostasDoDia day={day} />
      </>}
    </div>
  );
}
