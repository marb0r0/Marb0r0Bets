import type { ReactNode } from "react";
import { useConversa, useConversaFalhou } from "../hooks/useConversa";
import { dayOf } from "../lib/day-picks";
import { isOpenMulti } from "../lib/multiplas";
import type { SlipPick } from "../types";
import Multipla from "./Multipla";

/** As múltiplas de hoje, as que já se decidiram e quantas acertámos. */
export default function MultiplasPage({ head, slip, togglePick }: { head: ReactNode; slip: SlipPick[]; togglePick: (pick: SlipPick) => void }) {
  const feed = useConversa(), failed = useConversaFalhou(), today = dayOf(new Date().toISOString()), list = feed?.multiplas ?? [], mine = list.filter((m) => m.day === today || isOpenMulti(m)), old = list.filter((m) => !mine.includes(m)).reverse(), tally = feed?.multiplasConta;
  return (
    <div className="day-picks multiplas">
      {head}
      <p className="muted-inline">Juntam jogos diferentes em que os agentes têm mais confiança. As normais saem com 65% de hipótese ou mais. As grandes, de 7 a 10 jogos, pagam mais e falham cerca de metade das vezes.</p>
      {mine.length ? <div className="multiplas-lista">{mine.map((m) => <Multipla key={m.id} multi={m} slip={slip} togglePick={togglePick} />)}</div>
        : <div className="empty-box">{!feed ? (failed ? "Não consegui ler as múltiplas. Volto a tentar daqui a pouco." : "A carregar…") : "Hoje ainda não há múltiplas. São feitas a partir das 8 da manhã, quando há jogos seguros que cheguem."}</div>}
      {tally && tally.n > 0 && <p className="multiplas-conta"><b>{tally.certas} {tally.certas === 1 ? "certa" : "certas"} em {tally.n}</b> Contávamos com {Math.round(tally.previstas)}.</p>}
      {tally?.grandes && <p className="multiplas-conta"><b>Grandes: {tally.grandes.certas} {tally.grandes.certas === 1 ? "certa" : "certas"} em {tally.grandes.n}</b> Contávamos com {Math.round(tally.grandes.previstas)}.</p>}
      {old.length > 0 && <section><h2>Dias anteriores</h2><div className="multiplas-lista">{old.map((m) => <Multipla key={m.id} multi={m} slip={slip} togglePick={togglePick} />)}</div></section>}
    </div>
  );
}
