import { useEffect, useMemo, useState } from "react";
import { fetchSpecials } from "../lib/dados-client";
import { specialRecord, type SpecialPick } from "../lib/especiais";

const pct = (value: number) => Math.round(value * 100);
/** O acerto dos cantos, remates e jogadores, tipo a tipo. Só aparece quando já há alguma decidida. */
export default function AcertoEspeciais() {
  const [picks, setPicks] = useState<SpecialPick[]>([]);
  useEffect(() => { let on = true; void fetchSpecials().then((f) => { if (on) setPicks(f?.escolhas ?? []); }); return () => { on = false; }; }, []);
  const rows = useMemo(() => specialRecord(picks), [picks]);
  if (!rows.length) return null;
  return (
    <section className="public-results" aria-labelledby="acerto-especiais">
      <div className="results-head"><div><h2 id="acerto-especiais">Jogadores e cantos</h2><p>O traço marca o que estava previsto.</p></div></div>
      <ul className="hit-bars">{rows.map((r) => <li key={r.id}>
        <p><b>{r.nome}</b> <span>{r.certas} em {r.n} ({pct(r.certas / r.n)}%)</span></p>
        <div className="hit-bar" role="img" aria-label={`${r.nome}: acertaram ${pct(r.certas / r.n)}%, estava previsto ${pct(r.previstas / r.n)}%`}><span style={{ width: `${(100 * r.certas) / r.n}%` }} /><i style={{ left: `${(100 * r.previstas) / r.n}%` }} /></div>
      </li>)}</ul>
    </section>
  );
}
