import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { groupTypes, typeName, type TypeGroup, type TypeState } from "../lib/tipos";

/** O teste de um tipo em pausa, em poucas palavras. */
export const pauseText = ({ pausa }: TypeState): string => (pausa ? `Em pausa. ${pausa.teste.n ? `Em teste: ${pausa.teste.certas} ${pausa.teste.certas === 1 ? "certa" : "certas"} em ${pausa.teste.n}.` : "O teste começou agora."}` : "");

const Conta = ({ certas, n }: { certas: number; n: number }) => <strong><small>{certas} em {n}</small>{n > 0 && <b>{Math.round((100 * certas) / n)}%</b>}</strong>;
/** Um grupo de tipos parecidos. Com mais de um, abre-se para ver cada um. */
function Grupo({ g }: { g: TypeGroup }) {
  const paused = g.partes.filter((t) => t.pausa), [only] = g.partes;
  if (g.partes.length === 1) return <li className={only.pausa ? "is-pausa" : undefined}><div><span>{only.tipo.endsWith("+") ? typeName(only.tipo) : g.nome}{only.pausa && <small>{pauseText(only)}</small>}</span><Conta certas={g.certas} n={g.n} /></div></li>;
  return (
    <li><details>
      <summary><span>{g.nome}<ChevronDown size={15} aria-hidden="true" />{paused.length > 0 && <small>{paused.length === 1 ? `Em pausa: ${typeName(paused[0].tipo).toLowerCase()}` : `${paused.length} em pausa`}</small>}</span><Conta certas={g.certas} n={g.n} /></summary>
      <ul>{g.partes.map((t) => <li key={t.tipo} className={t.pausa ? "is-pausa" : undefined}><div><span>{typeName(t.tipo)}{t.pausa && <small>{pauseText(t)}</small>}</span><Conta certas={t.total.certas} n={t.total.n} /></div></li>)}</ul>
    </details></li>
  );
}
/** Os que se veem sem abrir a lista. Em ecrãs estreitos ficam só os três primeiros, por cima das apostas. */
const FIRST = 5;
/** Onde se acerta e onde se erra ao vivo, e o que deixou de se enviar até o teste melhorar. */
export default function TiposAposta({ tipos }: { tipos: readonly TypeState[] }) {
  const [open, setOpen] = useState(false);
  if (!tipos.length) return null;
  // Primeiro os que têm mais apostas: são os números em que se pode confiar.
  const list = groupTypes(tipos), shown = open ? list : list.slice(0, FIRST);
  return (
    <section className={`lado-tipos${open ? " is-aberta" : ""}`}>
      <h2>Onde acertamos</h2>
      <ul className="conversa-tipos" id="conversa-tipos">{shown.map((g) => <Grupo key={g.nome} g={g} />)}</ul>
      {list.length > 3 && <button type="button" className={`link-btn${list.length <= FIRST ? " so-estreito" : ""}`} aria-expanded={open} aria-controls="conversa-tipos" onClick={() => setOpen(!open)}>{open ? "Mostrar menos" : `Ver os ${list.length} tipos`} <ChevronDown size={15} /></button>}
      {shown.some((g) => g.partes.some((t) => t.pausa)) && <p className="muted-inline">Um tipo em pausa só volta a ser enviado quando acertar o prometido no teste.</p>}
    </section>
  );
}
