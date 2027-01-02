import type { ProfitDay } from "../lib/contagem";

const W = 380, H = 92, PAD = 6;
const percent = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${(Math.abs(v) * 100).toFixed(1).replace(".", ",")}%`;
const short = (day: string) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;
/** Como o resultado chegou ao número de hoje. O último ponto é o número que está no topo. */
export default function CurvaLucro({ days }: { days: ProfitDay[] }) {
  if (days.length < 3) return null;
  const rates = days.map((d) => d.taxa), top = Math.max(0, ...rates), low = Math.min(0, ...rates), span = top - low || 1;
  const x = (i: number) => PAD + (i / (days.length - 1)) * (W - 2 * PAD), y = (v: number) => PAD + ((top - v) / span) * (H - 2 * PAD), last = days[days.length - 1];
  return (
    <figure className="curva-lucro">
      <figcaption>Resultado acumulado, dia a dia</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`De ${short(days[0].dia)} a ${short(last.dia)}: começou em ${percent(rates[0])}, o máximo foi ${percent(Math.max(...rates))}, o mínimo ${percent(Math.min(...rates))} e está em ${percent(last.taxa)}.`}>
        <line className="curva-zero" x1={PAD} x2={W - PAD} y1={y(0)} y2={y(0)} />
        <polyline className={last.taxa < 0 ? "is-perda" : "is-lucro"} points={days.map((d, i) => `${x(i).toFixed(1)},${y(d.taxa).toFixed(1)}`).join(" ")} />
        <circle className={last.taxa < 0 ? "is-perda" : "is-lucro"} cx={x(days.length - 1)} cy={y(last.taxa)} r="4" />
        {days.map((d, i) => <rect key={d.dia} x={x(i) - (W / days.length) / 2} y="0" width={W / days.length} height={H} fill="transparent"><title>{`${short(d.dia)}: ${percent(d.taxa)} em ${d.n} apostas`}</title></rect>)}
      </svg>
      <p><span>{short(days[0].dia)}</span><span>A linha é o zero</span><span>{short(last.dia)}</span></p>
    </figure>
  );
}
