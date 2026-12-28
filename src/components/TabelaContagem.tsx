import type { CountFile, CountSport, Span } from "../lib/contagem";
import { periods } from "../lib/contagem";

const ROWS: ReadonlyArray<{ id: CountSport; name: string }> = [{ id: "f", name: "Futebol" }, { id: "m", name: "Outras modalidades" }, { id: "v", name: "Ao vivo" }, { id: "e", name: "Jogadores e cantos" }, { id: "x", name: "Múltiplas" }, { id: "tudo", name: "Total" }];
/** Quantas saíram, certas e erradas de cada tipo, no período escolhido. */
export default function TabelaContagem({ file, span, period, label, today }: { file: CountFile; span: Span; /** Chave do período. */ period: string; label: string; today: string }) {
  const rows = ROWS.map(({ id, name }) => ({ id, name, c: periods(file, span, id, today, span === "dia" ? period : today).find((p) => p.key === period) })).filter((r) => r.id === "tudo" || (r.c?.launched ?? 0) > 0);
  return (
    <section className="tabela-contagem"><h2>Por tipo: {label[0].toLowerCase() + label.slice(1)}</h2><table>
      <thead><tr><th scope="col">Tipo</th><th scope="col">Saíram</th><th scope="col">Certas</th><th scope="col">Erradas</th><th scope="col">Acerto</th></tr></thead>
      <tbody>{rows.map(({ id, name, c }) => { const done = (c?.won ?? 0) + (c?.lost ?? 0); return <tr key={id} className={id === "tudo" ? "is-total" : undefined}><th scope="row">{name}</th><td>{c?.launched ?? 0}</td><td>{c?.won ?? 0}</td><td>{c?.lost ?? 0}</td><td>{done ? `${Math.round((c!.won / done) * 100)}%` : "–"}</td></tr>; })}</tbody>
    </table></section>
  );
}
