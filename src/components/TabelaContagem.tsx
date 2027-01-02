import { useState } from "react";
import { periodOf, sportsIn, type CountFile, type CountSport, type Span, type Totals } from "../lib/contagem";
import type { AnySport } from "../lib/multi-sport-types";
import { SPORT_NAME } from "../lib/sport-names";
import SportIcon from "./SportIcon";

const ROWS: ReadonlyArray<{ id: CountSport; name: string }> = [{ id: "f", name: "Futebol, antes do jogo" }, { id: "m", name: "Outras modalidades, antes do jogo" }, { id: "v", name: "Ao vivo" }, { id: "e", name: "Jogadores e cantos" }, { id: "x", name: "Múltiplas" }];
const VIEWS = [["tipo", "Por tipo"], ["desporto", "Por desporto"]] as const;
type Row = Totals & { id: string; name: string; sport?: AnySport };
const nameOf = (sport: AnySport) => (sport === "football" ? "Futebol" : SPORT_NAME[sport]);
const share = (part: number, all: number) => (all ? `${Math.round((part / all) * 100)}%` : "–");
/** A conta do painel repartida. As linhas somam sempre o total de cima: por isso as múltiplas têm linha própria. */
export default function TabelaContagem({ file, span, period, sport, today }: { file: CountFile; span: Span; /** Chave do período. */ period: string; sport: CountSport; today: string }) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("tipo");
  // Um só tipo escolhido já está todo no painel; só o ao vivo ainda se reparte por desporto.
  if (sport !== "tudo" && sport !== "v") return null;
  const kind = ({ id, name }: (typeof ROWS)[number]): Row[] => { const c = periodOf(file, span, period, id, today); return c.launched ? [{ ...c, id, name }] : []; };
  const sports = (part: "d" | "vd"): Row[] => sportsIn(file, span, period, part).map((s) => ({ ...s, id: s.sport, name: nameOf(s.sport) }));
  const rows = sport === "v" ? sports("vd") : view === "tipo" ? ROWS.flatMap(kind) : [...sports("d"), ...kind(ROWS[4])];
  if (!rows.length) return null;
  return (
    <section className="tabela-contagem" aria-labelledby="tabela-contagem">
      <header><h2 id="tabela-contagem">{sport === "v" ? "Ao vivo, por desporto" : "De onde vêm"}</h2>{sport === "tudo" && <div className="escolha-vista" role="group" aria-label="Repartir a contagem">{VIEWS.map(([id, name]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{name}</button>)}</div>}</header>
      <table>
        <thead><tr><th scope="col"><span className="sr-only">Grupo</span></th><th scope="col">Saíram</th><th scope="col">Certas</th><th scope="col">Erradas</th><th scope="col" className="is-extra">Por decidir</th><th scope="col">Previsto</th><th scope="col">Acerto</th></tr></thead>
        <tbody>{rows.map((r) => { const done = r.won + r.lost; return (
          <tr key={r.id}><th scope="row">{r.sport && <SportIcon sport={r.sport} size={17} />}{r.name}</th><td>{r.launched}</td><td>{r.won}</td><td>{r.lost}</td><td className="is-extra">{r.open}</td><td>{r.expected === null ? "–" : share(r.expected, done)}</td><td><b>{share(r.won, done)}</b></td></tr>
        ); })}</tbody>
      </table>
    </section>
  );
}
