import { Fragment } from "react";
import type { Mensagem } from "../lib/duvidas-client";

const DAY = new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "long" }), TIME = new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" });
/** As mensagens de uma conversa, separadas por dia. `eu`: quem está a ver. */
export function Baloes({ list, eu }: { list: readonly Mensagem[]; eu: Mensagem["de"] }) {
  return <>{list.map((m, i) => { const day = DAY.format(m.em); return (
    <Fragment key={m.id}>
      {(!i || DAY.format(list[i - 1].em) !== day) && <p className="duvidas-dia">{day}</p>}
      <div className={m.de === eu ? "balao is-meu" : "balao"}>
        {m.antes?.length ? <details><summary>O que perguntou antes ao assistente</summary><ul>{m.antes.map((q, n) => <li key={n}>{q}</li>)}</ul></details> : null}
        <p>{m.texto}</p><time dateTime={new Date(m.em).toISOString()}>{TIME.format(m.em)}</time>
      </div>
    </Fragment>
  ); })}</>;
}
