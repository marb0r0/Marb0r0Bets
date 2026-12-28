import { useState } from "react";
import type { CountFile, CountSport, Span } from "../lib/contagem";
import { periods, sportsIn } from "../lib/contagem";
import type { AnySport } from "../lib/multi-sport-types";
import { SPORT_NAME } from "../lib/sport-names";
import SportIcon from "./SportIcon";

const ROWS: ReadonlyArray<{ id: CountSport; name: string }> = [{ id: "f", name: "Futebol, antes do jogo" }, { id: "m", name: "Outras modalidades, antes do jogo" }, { id: "v", name: "Ao vivo" }, { id: "e", name: "Jogadores e cantos" }, { id: "x", name: "Múltiplas" }];
const VIEWS = [["tipo", "Por tipo"], ["desporto", "Por desporto"], ["vivo", "Ao vivo"]] as const;
type Row = { id: string; name: string; sport?: AnySport; launched: number; won: number; lost: number };
const nameOf = (sport: AnySport) => (sport === "football" ? "Futebol" : SPORT_NAME[sport]);
/** Quantas saíram, certas e erradas, por tipo e por desporto, no período escolhido. */
export default function TabelaContagem({ file, span, period, label, today }: { file: CountFile; span: Span; /** Chave do período. */ period: string; label: string; today: string }) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("tipo");
  const rows: Row[] = view === "tipo" ? ROWS.flatMap(({ id, name }) => { const c = periods(file, span, id, today, span === "dia" ? period : today).find((p) => p.key === period); return c?.launched ? [{ id, name, launched: c.launched, won: c.won, lost: c.lost }] : []; })
    : sportsIn(file, span, period, view === "vivo" ? "vd" : "d").map((s) => ({ id: s.sport, name: nameOf(s.sport), ...s }));
  const total = rows.reduce((s, r) => ({ launched: s.launched + r.launched, won: s.won + r.won, lost: s.lost + r.lost }), { launched: 0, won: 0, lost: 0 });
  const line = (r: Omit<Row, "id">) => { const done = r.won + r.lost; return <><td>{r.launched}</td><td>{r.won}</td><td>{r.lost}</td><td>{done ? `${Math.round((r.won / done) * 100)}%` : "–"}</td></>; };
  return (
    <section className="tabela-contagem" aria-labelledby="tabela-contagem">
      <header><h2 id="tabela-contagem">{label}</h2><div className="escolha-vista" role="group" aria-label="Ver a contagem">{VIEWS.map(([id, name]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{name}</button>)}</div></header>
      {rows.length ? <table>
        <thead><tr><th scope="col"><span className="sr-only">Grupo</span></th><th scope="col">Saíram</th><th scope="col">Certas</th><th scope="col">Erradas</th><th scope="col">Acerto</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.id}><th scope="row">{r.sport && <SportIcon sport={r.sport} size={17} />}{r.name}</th>{line(r)}</tr>)}<tr className="is-total"><th scope="row">Total</th>{line({ ...total, name: "" })}</tr></tbody>
      </table> : <p className="muted-inline">Sem apostas neste período.</p>}
      {view === "desporto" && <p className="fine-print">As múltiplas juntam desportos e ficam fora desta conta.</p>}
    </section>
  );
}
