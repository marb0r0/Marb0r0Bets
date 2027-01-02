import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useEspeciais } from "../hooks/useEspeciais";
import { useRegisto } from "../hooks/useRegisto";
import { addDays } from "../lib/calendar-month";
import type { CountSport } from "../lib/contagem";
import { fetchArchive } from "../lib/dados-client";
import { allFootball, PUBLIC_DAYS, type SavedPick } from "../lib/day-picks";
import { lisbonDay } from "../lib/hora";
import { missReason, periodReport, type GroupLine } from "../lib/resumo-semanal";

const against = (g: GroupLine) => `${g.certas} em ${g.total}, esperavam-se ${Math.round(g.previsto)}`;
const SHOWN = 12;
/** O registo só guarda os últimos dias: os períodos mais antigos vêm do arquivo de cada mês. */
function useAntigas(from: string, to: string): { futebol: SavedPick[]; outras: SavedPick[]; vivo: SavedPick[] } | null {
  const oldest = addDays(lisbonDay(Date.now()).replace(/-/g, ""), 2 - PUBLIC_DAYS), needs = from.replace(/-/g, "") < oldest, months = needs ? [...new Set([from.slice(0, 7), to.slice(0, 7)])].join() : "";
  const [old, setOld] = useState<ReturnType<typeof useAntigas>>(null);
  useEffect(() => {
    setOld(null);
    if (!months) return;
    let on = true;
    void Promise.all(months.split(",").map((m) => fetchArchive(m))).then((files) => { if (on) setOld({ futebol: files.flatMap((f) => (f ? allFootball(f) : [])), outras: files.flatMap((f) => f?.modalidades ?? []), vivo: files.flatMap((f) => f?.vivo ?? []) }); });
    return () => { on = false; };
  }, [months]);
  return old;
}
/** O que correu melhor e pior do que o previsto, e porque falharam as erradas. Só explica: os totais estão no painel. */
export default function PorquePeriodo({ from, to, sport }: { /** AAAA-MM-DD */ from: string; to: string; sport: CountSport }) {
  const registry = useRegisto(), especiais = useEspeciais(), old = useAntigas(from, to);
  const report = useMemo(() => {
    const on = (id: CountSport) => sport === "tudo" || sport === id, base = old ?? registry;
    return periodReport([...(on("f") ? base.futebol : []), ...(on("m") ? base.outras : []), ...(on("v") ? base.vivo : []), ...(on("e") ? especiais.filter((p) => !p.nula) as unknown as SavedPick[] : [])], from, to);
  }, [registry, especiais, old, from, to, sport]);
  if (!report || (!report.melhor && !report.pior && !report.falhas.length)) return null;
  const n = report.falhas.length;
  return (
    <section className="semana" aria-label="O que correu bem e o que falhou">
      {(report.melhor || report.pior) && <div className="semana-lados">
        {report.melhor && <div><h3>O que correu melhor</h3><p><b>{report.melhor.nome}</b>: {against(report.melhor)}.</p></div>}
        {report.pior && <div><h3>O que correu pior</h3><p><b>{report.pior.nome}</b>: {against(report.pior)}.</p></div>}
      </div>}
      {n > 0 && (
        <details><summary>{n === 1 ? "Porque falhou 1 aposta simples" : `Porque falharam ${n} apostas simples`}<ChevronDown size={18} aria-hidden="true" /></summary>
          {report.porPouco > 0 && <p>{report.porPouco === 1 ? "Uma falhou" : `${report.porPouco} falharam`} por um só golo, ponto ou set.</p>}
          <ul className="semana-falhas">{report.falhas.slice(0, SHOWN).map((f) => <li key={`${f.pick.matchId}|${f.pick.tier}|${f.pick.market}|${f.pick.title}`}><strong>{f.pick.title}</strong> <small>{f.pick.match}{f.pick.score ? `, ${f.pick.score}` : ""}. Dávamos {Math.round(f.pick.probability * 100)}%.</small><span>{missReason(f)}</span></li>)}</ul>
          {n > SHOWN && <p className="fine-print">As {SHOWN} em que tínhamos mais confiança.</p>}
        </details>
      )}
    </section>
  );
}
