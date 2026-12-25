import { useEffect, useMemo, useState } from "react";
import { fetchPublicPicks } from "../lib/dados-client";
import type { SavedPick } from "../lib/day-picks";
import { qualityReport, type PickQuality } from "../lib/qualidade";

const pct = (value: number, digits = 0) => `${(value * 100).toFixed(digits).replace(".", ",")}%`;
const signed = (part: { casos: number; valor: number } | null) => (part ? `${part.valor > 0 ? "+" : ""}${pct(part.valor, 1)} (${part.casos})` : "Sem odds");
const three = (value: number) => value.toFixed(3).replace(".", ",");

function Rows({ list }: { list: PickQuality[] }) {
  return list.map((q) => (
    <tr key={q.nome}><td>{q.nome}</td><td>{q.casos}</td><td>{pct(q.previstas / q.casos)}</td><td>{pct(q.certas / q.casos)}</td><td>{three(q.brier)}</td><td>{three(q.perda)}</td><td>{signed(q.retorno)}</td><td>{signed(q.fecho)}</td></tr>
  ));
}

/** Relatório do administrador sobre as escolhas gravadas. */
export function QualityReport() {
  const [picks, setPicks] = useState<SavedPick[] | null>(null);
  useEffect(() => {
    let active = true;
    void fetchPublicPicks().then((file) => { if (active) setPicks(file?.escolhas ?? []); });
    return () => { active = false; };
  }, []);
  const report = useMemo(() => qualityReport(picks ?? []), [picks]);
  if (!picks) return null;
  return (
    <div className="shot-table">
      <h4>Qualidade das escolhas do dia</h4>
      {report.categorias.length === 0 ? <p className="muted-inline">Ainda não há escolhas com resultado.</p> : (
        <>
          {report.avisos.length > 0
            ? <ul className="quality-alerts">{report.avisos.map((text) => <li key={text}>{text}</li>)}</ul>
            : <p className="muted-inline">Sem avisos. Um aviso precisa de 60 casos e de uma falha que o acaso raramente explica.</p>}
          <div className="table-scroll">
            <table>
              <thead><tr><th>Escolhas</th><th>Casos</th><th>Previsto</th><th>Aconteceu</th><th>Brier</th><th>Erro logarítmico</th><th>Retorno</th><th>Face ao fecho</th></tr></thead>
              <tbody><Rows list={[...report.categorias, ...(report.recentes ? [report.recentes] : []), ...report.mercados]} /></tbody>
            </table>
          </div>
          <p className="fine-print">No Brier e no erro logarítmico, menos é melhor. O retorno e a comparação com o fecho só contam escolhas com odd de casa; entre parênteses, quantas foram.</p>
        </>
      )}
    </div>
  );
}
