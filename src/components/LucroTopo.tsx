import { useEffect, useRef, useState } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import { useContagem } from "../hooks/useContagem";
import CurvaLucro from "./CurvaLucro";
import { SPORT_NAME } from "../lib/sport-names";
import { profitBySport, profitCurve, profitOf, spanKey, type Part, type Profit, type Span } from "../lib/contagem";

const signed = (rate: number) => `${rate > 0 ? "+" : rate < 0 ? "−" : ""}${(Math.abs(rate) * 100).toFixed(1).replace(".", ",")}%`;
const tone = (rate: number | null) => (rate === null || Math.abs(rate) < 0.0005 ? "" : rate > 0 ? "is-lucro" : "is-perda");
const SPAN_ROWS: ReadonlyArray<[Span, string]> = [["dia", "Hoje"], ["mes", "Este mês"], ["sempre", "Desde o início"]];
const PART_ROWS: ReadonlyArray<[Part, string]> = [["f", "Futebol, antes do jogo"], ["m", "Outras modalidades"], ["v", "Ao vivo"], ["e", "Jogadores e cantos"], ["x", "Múltiplas"]];
const Linha = ({ name, p }: { name: string; p: Profit }) => <tr><th scope="row">{name}</th><td>{p.n}</td><td className={tone(p.taxa)}>{p.taxa === null ? "–" : signed(p.taxa)}</td></tr>;

/** Lucro ou perda de todas as apostas da app, com o mesmo valor em cada uma. Diz sempre a que odd foi feita a conta. */
export default function LucroTopo() {
  const { file, today } = useContagem(), [open, setOpen] = useState(false), [view, setView] = useState<"tipo" | "desporto">("tipo"), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", outside); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", key); };
  }, [open]);
  const all = profitOf(file, "sempre", "sempre");
  if (all.taxa === null) return null;
  const sports = open && view === "desporto" ? profitBySport(file, "sempre", "sempre") : null;
  const word = all.taxa < 0 ? "Perda" : "Lucro", Icon = all.taxa < 0 ? TrendingDown : TrendingUp;
  return (
    <div className="lucro-topo" ref={box}>
      <button type="button" className={tone(all.taxa)} aria-expanded={open} aria-controls="lucro-quadro" onClick={() => setOpen(!open)} aria-label={`${word} de todas as apostas: ${signed(all.taxa)}, à odd mínima. Ver a conta`}>
        <Icon size={20} aria-hidden="true" /><span><small>{word}<i>, à odd mínima</i></small><b>{signed(all.taxa)}</b></span>
      </button>
      {open && <section id="lucro-quadro" className="lucro-quadro" aria-label="Como se fez esta conta">
        <table><thead><tr><th scope="col">Período</th><th scope="col">Apostas</th><th scope="col">Resultado</th></tr></thead><tbody>{SPAN_ROWS.map(([span, name]) => <Linha key={span} name={name} p={profitOf(file, span, spanKey(today, span))} />)}</tbody></table>
        <CurvaLucro days={profitCurve(file)} />
        <div className="escolha-vista" role="group" aria-label="Repartir o resultado"><button type="button" aria-pressed={view === "tipo"} onClick={() => setView("tipo")}>Por tipo</button><button type="button" aria-pressed={view === "desporto"} onClick={() => setView("desporto")}>Por desporto</button></div>
        <table><thead><tr><th scope="col">Desde o início</th><th scope="col">Apostas</th><th scope="col">Resultado</th></tr></thead><tbody>{sports ? <>{sports.linhas.map((s) => <Linha key={s.sport} name={s.sport === "football" ? "Futebol" : SPORT_NAME[s.sport]} p={s} />)}<Linha name="Múltiplas, vários desportos" p={profitOf(file, "sempre", "sempre", "x")} /></> : PART_ROWS.map(([part, name]) => <Linha key={part} name={name} p={profitOf(file, "sempre", "sempre", part)} />)}</tbody></table>
        {sports && sports.faltam > 0 && <p>{sports.faltam === 1 ? "Falta 1 aposta antiga" : `Faltam ${sports.faltam} apostas antigas`}: nesses dias só se guardou o total.</p>}
        {sports && sports.linhas.some((s) => s.n < 100) && <p>Com menos de 100 apostas, a percentagem de um desporto ainda é sobretudo sorte.</p>}
        <p>É o que se ganhava ou perdia por cada 100 € apostados, com o mesmo valor em todas. A conta usa a odd mínima que indicamos. Se a tua casa pagar menos, o resultado é pior.</p>
        <p><b>{all.casa.taxa === null ? "Ainda não há apostas decididas com o preço real de uma casa." : `Só com o preço real de uma casa: ${signed(all.casa.taxa)} em ${all.casa.n} ${all.casa.n === 1 ? "aposta" : "apostas"}.`}</b>{all.casa.n > 0 && all.casa.n < 200 && " São poucas para provar que dá lucro."} O passado não garante o futuro.</p>
      </section>}
    </div>
  );
}
