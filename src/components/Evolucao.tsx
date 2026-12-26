import { useEffect, useMemo, useState } from "react";
import { fetchEvolution } from "../lib/dados-client";
import { buckets, bySport, type Bucket, type Evolution, type Step } from "../lib/evolucao";
import type { AnySport } from "../lib/multi-sport-types";
import { SPORT_NAME } from "../lib/sport-names";
import SportIcon from "./SportIcon";

const pct = (v: number) => Math.round(v * 100);
const nameOf = (sport: AnySport) => (sport === "football" ? "Futebol" : SPORT_NAME[sport]);
const W = 640, H = 220, LEFT = 54, TOP = 14, BOTTOM = 26, MAX = 12;
/** Abaixo disto uma coluna mostra mais sorte do que acerto. */
const FEW = 30;

function Chart({ rows }: { rows: Bucket[] }) {
  const [on, setOn] = useState<number | null>(null);
  const step = (W - LEFT) / Math.max(rows.length, 4), bar = Math.min(38, step * 0.6), y = (v: number) => TOP + (1 - v) * (H - TOP - BOTTOM), shown = on === null ? null : rows[on];
  return (
    <figure className="evo-chart">
      <figcaption>
        <span className="evo-key is-bar">Acertámos</span><span className="evo-key is-mark">Previsto</span>
        <output aria-live="polite">{shown ? `${shown.label}: ${pct(shown.won / shown.done)}% certas em ${shown.done}, previsto ${pct(shown.expected / shown.done)}%` : ""}</output>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Acerto por período. ${rows.map((r) => `${r.label}: ${pct(r.won / r.done)}% em ${r.done}`).join("; ")}`} onMouseLeave={() => setOn(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((v) => <g key={v}><line x1={LEFT} x2={W} y1={y(v)} y2={y(v)} className="evo-grid" /><text x={LEFT - 6} y={y(v) + 4} textAnchor="end">{pct(v)}%</text></g>)}
        {rows.map((r, i) => {
          const real = r.won / r.done, x = LEFT + step * (i + 0.5), top = Math.min(y(real), y(0) - 1), radius = Math.min(4, (y(0) - top) / 2);
          return (
            <g key={r.key} className={`evo-col${on === i ? " is-on" : ""}${r.done < FEW ? " is-few" : ""}`} onMouseEnter={() => setOn(i)} onClick={() => setOn(i)}>
              <rect x={x - step / 2} y={0} width={step} height={H} fill="transparent" />
              <path d={`M${x - bar / 2} ${y(0)}V${top + radius}q0-${radius} ${radius}-${radius}h${bar - 2 * radius}q${radius} 0 ${radius} ${radius}V${y(0)}z`} />
              <line x1={x - bar / 2 - 4} x2={x + bar / 2 + 4} y1={y(r.expected / r.done)} y2={y(r.expected / r.done)} className="evo-mark" />
              <text x={x} y={H - 8} textAnchor="middle">{r.label}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

/** Acerto ao longo do tempo e em cada desporto, com todas as escolhas desde o primeiro dia. */
export default function Evolucao() {
  const [file, setFile] = useState<Evolution | null>(null), [step, setStep] = useState<Step>("semana"), [sport, setSport] = useState<AnySport | "tudo">("tudo");
  useEffect(() => { let active = true; void fetchEvolution().then((value) => { if (active) setFile(value); }); return () => { active = false; }; }, []);
  const rows = useMemo(() => buckets(file, step, sport).slice(-MAX), [file, step, sport]), sports = useMemo(() => bySport(file), [file]);
  if (!sports.length) return null;
  return (
    <section aria-labelledby="results-evo">
      <div className="results-head">
        <h2 id="results-evo">Evolução</h2>
        <div className="results-filters">
          <select value={step} onChange={(e) => setStep(e.target.value as Step)} aria-label="Agrupar por"><option value="semana">Por semana</option><option value="mes">Por mês</option></select>
          <select value={sport} onChange={(e) => setSport(e.target.value as AnySport | "tudo")} aria-label="Desporto do gráfico"><option value="tudo">Todos os desportos</option>{sports.map((s) => <option key={s.sport} value={s.sport}>{nameOf(s.sport)}</option>)}</select>
        </div>
      </div>
      {rows.length > 0 && <Chart rows={rows} />}
      {rows.some((r) => r.done < FEW) && <p className="fine-print">As colunas mais claras têm menos de {FEW} apostas: ainda dizem pouco.</p>}
      <table className="lesson-table evo-sports">
        <thead><tr><th>Desporto</th><th>Certas</th><th>Acerto</th><th>Previsto</th></tr></thead>
        <tbody>{sports.map((s) => <tr key={s.sport}><td><span><SportIcon sport={s.sport} size={18} /> {nameOf(s.sport)}</span></td><td>{s.won} em {s.done}</td><td>{pct(s.won / s.done)}%</td><td>{pct(s.expected / s.done)}%</td></tr>)}</tbody>
      </table>
    </section>
  );
}
