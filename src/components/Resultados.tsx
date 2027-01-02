import AcertoEspeciais from "./AcertoEspeciais";
import Contagem from "./Contagem";
import { DataAge } from "./DataAge";
import PublicResults from "./PublicResults";
import ResultadosEmFalta from "./ResultadosEmFalta";
import { useRegisto } from "../hooks/useRegisto";
import type { Span } from "../lib/contagem";
import { isAdmin } from "../lib/role";

/** `contagem`: quantas saíram e como acabaram. `qualidade`: se as percentagens que damos são de confiança. */
export type ResultsView = "contagem" | "qualidade";
const VIEWS: ReadonlyArray<{ id: ResultsView; name: string }> = [{ id: "contagem", name: "Contagem" }, { id: "qualidade", name: "Estatísticas" }];
export default function Resultados({ view, onView, day, onDay, span, onSpan }: { view: ResultsView; onView: (view: ResultsView) => void; /** AAAA-MM-DD */ day: string; onDay: (day: string) => void; span: Span; onSpan: (span: Span) => void }) {
  const registry = useRegisto();
  return (
    <div className="resultados">
      <div className="sport-chips" role="tablist" aria-label="Resultados">
        {VIEWS.map((v) => <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => onView(v.id)}>{v.name}</button>)}
        <DataAge at={registry.em || undefined} />
      </div>
      {view === "qualidade" ? <><PublicResults /><AcertoEspeciais /></> : <>
        {isAdmin() && <ResultadosEmFalta />}
        <Contagem day={day} onDay={onDay} span={span} onSpan={onSpan} />
      </>}
    </div>
  );
}
