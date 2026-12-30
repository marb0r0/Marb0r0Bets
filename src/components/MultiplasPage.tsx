import { useState } from "react";
import { useConversa, useConversaFalhou } from "../hooks/useConversa";
import { dayOf } from "../lib/day-picks";
import { isBig, isHigh, isOpenMulti, type Multi } from "../lib/multiplas";
import type { SlipPick } from "../types";
import Multipla, { LinhaMultipla } from "./Multipla";

const KINDS = [
  { id: "seguras", name: "Seguras", about: "Odd de 1,25 a 1,55. Acertam cerca de duas em cada três.", own: (m: Multi) => !isBig(m) && !isHigh(m) },
  { id: "altas", name: "Altas", about: "Odd de cerca de 5 até cerca de 20. Falham quase sempre: a de 5 acerta cerca de uma em cada cinco, a de 20 uma em cada vinte. Só com valores pequenos.", own: isHigh },
  { id: "grandes", name: "Grandes", about: "De 7 a 10 jogos seguros. Acertam cerca de metade ou menos.", own: isBig },
] as const;
type Kind = (typeof KINDS)[number]["id"];

/** As múltiplas de hoje por tipo, quantas acertámos em cada um e as dos dias anteriores numa linha. */
export default function MultiplasPage({ slip, togglePick }: { slip: SlipPick[]; togglePick: (pick: SlipPick) => void }) {
  const feed = useConversa(), failed = useConversaFalhou(), today = dayOf(new Date().toISOString()), [kind, setKind] = useState<Kind>("seguras");
  const { about, own } = KINDS.find((k) => k.id === kind)!, all = feed?.multiplas ?? [], now = (m: Multi) => m.day === today || isOpenMulti(m), list = all.filter(own), mine = list.filter(now), old = list.filter((m) => !now(m)).reverse();
  const count = feed?.multiplasConta, tally = kind === "seguras" ? count : count?.[kind];
  return (
    <div className="day-picks multiplas">
      <div className="sport-chips" role="tablist" aria-label="Tipo de múltipla">{KINDS.map((k) => <button key={k.id} type="button" role="tab" aria-selected={k.id === kind} onClick={() => setKind(k.id)}>{k.name} <span className="tab-num">{all.filter((m) => k.own(m) && now(m)).length}</span></button>)}</div>
      <p className="muted-inline">{about}{tally && tally.n > 0 && <> <b>Até agora, {tally.certas} em {tally.n}.</b></>}</p>
      {mine.length ? <div className="multiplas-lista">{mine.map((m) => <Multipla key={m.id} multi={m} slip={slip} togglePick={togglePick} />)}</div>
        : <div className="empty-box">{!feed ? (failed ? "Não consegui ler as múltiplas. Volto a tentar daqui a pouco." : "A carregar…") : "Hoje ainda não há nenhuma. São feitas a partir das 8 da manhã, quando há jogos que cheguem."}</div>}
      {old.length > 0 && <section><h2>Dias anteriores</h2><div className="prog-multiplas">{old.map((m) => <LinhaMultipla key={m.id} m={m} slip={slip} togglePick={togglePick} />)}</div></section>}
    </div>
  );
}
