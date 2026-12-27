import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { dayName } from "./ApostasDoDia";

const money = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const signed = (v: number) => `${v > 0 ? "+" : ""}${money.format(v)}`;
/** A banca, ou o ganho acumulado, dia a dia. */
export default function Curva({ chart, bank }: { chart: Array<{ dia: string; total: number }>; bank: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={220} minWidth={0} debounce={80}>
      <AreaChart data={chart} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
        <XAxis dataKey="dia" tickFormatter={(d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`} height={28} minTickGap={36} stroke="var(--text-muted)" fontSize={13} tickLine={false} axisLine={false} />
        <YAxis width={62} domain={bank ? ["auto", "auto"] : undefined} stroke="var(--text-muted)" fontSize={13} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${v} €`} />
        <ReferenceLine y={bank ? chart[0].total : 0} stroke="var(--line-strong)" />
        <Tooltip labelFormatter={(d) => dayName(String(d))} formatter={(v) => [bank ? money.format(Number(v)) : signed(Number(v)), bank ? "Banca" : "Até este dia"]} contentStyle={{ background: "var(--surface-raised)", border: "1px solid var(--line-strong)", borderRadius: 10, color: "var(--text)", fontSize: 14 }} />
        <Area type="monotone" dataKey="total" stroke="var(--accent)" strokeWidth={2} fill="color-mix(in srgb, var(--accent) 14%, transparent)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
