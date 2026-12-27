import { useMemo, useState } from "react";
import { MARKET_RHO, scoreMatrix, summarize, type MatchView } from "../lib/football";
import { percentText } from "../lib/percentagem";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const readOdd = (raw: string): number | null => { const n = Number(raw.replace(",", ".")); return Number.isFinite(n) && n >= 1.01 && n <= 200 ? n : null; };
const GOALS = [0, 1, 2, 3, 4];

/** Mexe nos golos esperados e vê o que muda nas percentagens, nos resultados e nas odds que compensam. */
export default function SimulatorPanel({ matches }: { matches: MatchView[] }) {
  const [matchId, setMatchId] = useState(""), [home, setHome] = useState(1.65), [away, setAway] = useState(1.05);
  const [odds, setOdds] = useState<Record<string, string>>({});
  const next = useMemo(() => matches.filter((m) => m.phase === "pre").slice(0, 60), [matches]), game = matches.find((m) => m.id === matchId) ?? null;
  const { matrix, chances, scores } = useMemo(() => {
    const cells = scoreMatrix(home, away, MARKET_RHO, 8), s = summarize(cells);
    const list = [0, 1, 2, 3, 4, 5].flatMap((h) => [0, 1, 2, 3, 4, 5].map((a) => ({ name: `${h}–${a}`, p: cells[h][a] }))).sort((x, y) => y.p - x.p).slice(0, 6);
    return { matrix: cells, scores: list, chances: { "1": s.home, X: s.draw, "2": s.away, over: s.over25, btts: s.btts } };
  }, [home, away]);
  const names = { home: game?.home ?? "Casa", away: game?.away ?? "Fora" };
  const rows = [["1", `${names.home} vence`], ["X", "Empate"], ["2", `${names.away} vence`], ["over", "Mais de 2,5 golos"], ["btts", "Ambas marcam"]] as const;
  const load = (id: string) => {
    setMatchId(id);
    const found = matches.find((m) => m.id === id);
    if (!found) return;
    setHome(Number(Math.min(3.5, Math.max(0.2, found.homeXg)).toFixed(2))); setAway(Number(Math.min(3.5, Math.max(0.2, found.awayXg)).toFixed(2)));
    setOdds({});
  };
  return (
    <div className="simulador">
      <header><h2>Simulador</h2><p className="muted-inline">Escolhe um jogo ou mexe nos golos esperados. As percentagens mudam logo.</p></header>
      <section className="simulador-golos" aria-label="Golos esperados">
        {next.length > 0 && <label className="simulador-jogo">Jogo<select value={matchId} onChange={(e) => load(e.target.value)}><option value="">Sem jogo escolhido</option>{next.map((m) => <option key={m.id} value={m.id}>{m.home} – {m.away}</option>)}</select></label>}
        {([[names.home, home, setHome], [names.away, away, setAway]] as const).map(([name, value, set], i) => (
          <label key={i}><span>Golos esperados, {name}<b>{two(value)}</b></span><input type="range" min="0.2" max="3.5" step="0.05" value={value} onChange={(e) => set(Number(e.target.value))} /></label>
        ))}
      </section>
      <section aria-labelledby="sim-hipoteses">
        <h3 id="sim-hipoteses">O que compensa</h3>
        <p className="muted-inline">Escreve a odd da tua casa. Só compensa a partir da odd mínima.</p>
        <ul className="simulador-lista">
          {rows.map(([key, name]) => {
            const p = chances[key], odd = readOdd(odds[key] ?? ""), minimum = Math.ceil(100 / p - 1e-6) / 100;
            return (
              <li key={key}>
                <span><b>{name}</b><small>{percentText(p)}, odd mínima {two(minimum)}</small></span>
                <input type="text" inputMode="decimal" value={odds[key] ?? ""} placeholder="odd" onChange={(e) => setOdds((v) => ({ ...v, [key]: e.target.value }))} aria-label={`Odd da tua casa: ${name}`} />
                <strong className={odd ? (odd >= minimum ? "text-positive" : "text-danger") : "muted-inline"}>{odd ? (odd >= minimum ? "Compensa" : "Não compensa") : "–"}</strong>
              </li>
            );
          })}
        </ul>
      </section>
      <div className="simulador-par">
        <section aria-labelledby="sim-resultados">
          <h3 id="sim-resultados">Resultados mais prováveis</h3>
          <ul className="simulador-barras">{scores.map((s) => <li key={s.name}><span>{s.name}</span><i aria-hidden="true"><b style={{ width: `${(s.p / scores[0].p) * 100}%` }} /></i><strong>{percentText(s.p)}</strong></li>)}</ul>
        </section>
        <section aria-labelledby="sim-tabela">
          <h3 id="sim-tabela">Todos os resultados até 4 golos</h3>
          <table className="simulador-tabela">
            <thead><tr><td /><th colSpan={5} scope="colgroup">{names.away}</th></tr><tr><th scope="col">{names.home}</th>{GOALS.map((a) => <th key={a} scope="col">{a}</th>)}</tr></thead>
            <tbody>{GOALS.map((h) => <tr key={h}><th scope="row">{h}</th>{GOALS.map((a) => <td key={a} style={{ background: `color-mix(in srgb, var(--accent) ${Math.round((matrix[h][a] / scores[0].p) * 45)}%, transparent)` }}>{percentText(matrix[h][a])}</td>)}</tr>)}</tbody>
          </table>
        </section>
      </div>
      <p className="muted-inline">São contas de probabilidade, não garantias.</p>
    </div>
  );
}
