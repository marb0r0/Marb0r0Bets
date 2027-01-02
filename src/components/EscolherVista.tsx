import { MessagesSquare, Table2 } from "lucide-react";
import type { LiveView } from "../lib/preferencias";

const VIEWS = [["conversa", "Conversa", "Como no Telegram: apostas, golos e resultados, um a seguir ao outro.", MessagesSquare], ["tabela", "Tabela", "Só as apostas, uma por linha, com a odd, o marcador e o resultado.", Table2]] as const;
/** Pergunta-se uma vez; depois troca-se nos botões do topo. */
export function PerguntarVista({ onChoose }: { onChoose: (view: LiveView) => void }) {
  return (
    <section className="vivo-pergunta" aria-labelledby="vivo-pergunta">
      <h2 id="vivo-pergunta">Como queres ver as apostas ao vivo?</h2>
      <div>{VIEWS.map(([id, name, text, Icon]) => <button key={id} type="button" onClick={() => onChoose(id)}><Icon size={28} aria-hidden="true" /><b>{name}</b><span>{text}</span></button>)}</div>
      <p>Podes mudar quando quiseres.</p>
    </section>
  );
}
export function TrocarVista({ view, onChoose }: { view: LiveView; onChoose: (view: LiveView) => void }) {
  return <div className="vivo-vistas" role="group" aria-label="Ver como">{VIEWS.map(([id, name, , Icon]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => onChoose(id)}><Icon size={17} aria-hidden="true" /><span>{name}</span></button>)}</div>;
}
