import { useEffect, useState, type PointerEvent } from "react";
import type { TitleRace } from "../lib/epoca";

const WIDE = { W: 640, H: 260, LEFT: 44, RIGHT: 150 }, NARROW = { W: 350, H: 230, LEFT: 40, RIGHT: 16 }, TOP = 14, BOTTOM = 30;
const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("pt-PT", { day: "numeric", month: "short", timeZone: "UTC" });
const pct = (value: number) => (value < 0.01 ? "<1%" : value > 0.99 ? ">99%" : `${Math.round(value * 100)}%`);

/** Como mudaram as hipóteses de título, semana a semana. */
export function TitleRaceChart({ race }: { race: TitleRace }) {
  const [at, setAt] = useState<number | null>(null);
  // No telemóvel os nomes ficam só na legenda, para o texto se ler sem zoom.
  const [narrow, setNarrow] = useState(() => window.matchMedia("(max-width: 640px)").matches);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)"), changed = () => setNarrow(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  const { W, H, LEFT, RIGHT } = narrow ? NARROW : WIDE;
  const n = race.datas.length, x = (i: number) => LEFT + (i / (n - 1)) * (W - LEFT - RIGHT), y = (v: number) => TOP + (1 - v) * (H - TOP - BOTTOM);
  // Afasta as etiquetas finais que ficariam em cima umas das outras.
  const labels = race.equipas.map((t, i) => ({ i, nome: t.nome, value: t.valores[n - 1], y: y(t.valores[n - 1]) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < labels.length; k++) labels[k].y = Math.max(labels[k].y, labels[k - 1].y + 19);
  for (let k = labels.length - 1, floor = H - BOTTOM + 6; k >= 0; k--, floor -= 19) labels[k].y = Math.min(labels[k].y, floor);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect(), px = ((e.clientX - box.left) / box.width) * W;
    setAt(Math.max(0, Math.min(n - 1, Math.round(((px - LEFT) / (W - LEFT - RIGHT)) * (n - 1)))));
  };
  const ticks = n < 6 ? race.datas.map((_, i) => i) : [0, Math.round((n - 1) / 3), Math.round((2 * (n - 1)) / 3), n - 1];
  const shown = at ?? n - 1;
  return (
    <figure className="race-chart">
      <figcaption>Hipóteses de título ao longo da época</figcaption>
      <p className="race-readout" aria-live="polite">
        <b>{at === null ? "Agora" : day(race.datas[shown])}</b>
        {race.equipas.map((t, i) => <span key={t.nome}><i className={`serie-${i + 1}`} />{t.nome} {pct(t.valores[shown])}</span>)}
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") setAt(Math.max(0, shown - 1)); if (e.key === "ArrowRight") setAt(Math.min(n - 1, shown + 1)); }}
        aria-label={`Hipóteses de título: ${race.equipas.map((t) => `${t.nome} passou de ${pct(t.valores[0])} para ${pct(t.valores[n - 1])}`).join("; ")}`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((v) => <g key={v} className="race-grid"><line x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} /><text x={LEFT - 6} y={y(v) + 4} textAnchor="end">{v * 100}%</text></g>)}
        {ticks.map((i) => <text key={i} className="race-axis" x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === n - 1 && narrow ? "end" : "middle"}>{day(race.datas[i])}</text>)}
        {at !== null && <line className="race-cursor" x1={x(at)} x2={x(at)} y1={TOP} y2={H - BOTTOM} />}
        {race.equipas.map((t, i) => <polyline key={t.nome} className={`serie-${i + 1}`} points={t.valores.map((v, k) => `${x(k)},${y(v)}`).join(" ")} />)}
        {race.equipas.map((t, i) => <circle key={t.nome} className={`serie-${i + 1}`} cx={x(shown)} cy={y(t.valores[shown])} r={4.5} />)}
        {!narrow && labels.map((l) => <text key={l.nome} className="race-label" x={W - RIGHT + 12} y={l.y + 4}>{l.nome.length > 17 ? `${l.nome.slice(0, 16)}…` : l.nome}</text>)}
      </svg>
      <p className="fine-print">Cada ponto foi calculado só com os jogos que já tinham acabado nessa segunda-feira.</p>
    </figure>
  );
}
