import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { SendHorizontal, Trash2 } from "lucide-react";
import { cancelLine, eraseMessage, writeMessage } from "../lib/conversa-client";
import { cleanMessage, MESSAGE_MAX, type OwnerMessage } from "../lib/mensagens";
import { generateUniqueId } from "../lib/prng";
import { isAdmin } from "../lib/role";

/** O que o administrador escreveu. Só ele vê o botão de apagar, e o servidor confirma quem é. */
export function Mensagem({ mensagem }: { mensagem: OwnerMessage }) {
  const [state, setState] = useState<"" | "pergunta" | "a apagar" | "falhou">("");
  return (
    <article className="vivo-mensagem">
      <h3>Marb0r0Bets</h3>
      <p>{mensagem.texto}</p>
      {isAdmin() && (state === "pergunta" ? (
        <footer><span>Apagar na app e no Telegram?</span><button type="button" onClick={() => { setState("a apagar"); void eraseMessage(mensagem.id).then((ok) => { if (!ok) setState("falhou"); }); }}>Apagar</button><button type="button" onClick={() => setState("")}>Cancelar</button></footer>
      ) : <footer><button type="button" disabled={state === "a apagar"} onClick={() => setState("pergunta")}><Trash2 size={15} aria-hidden="true" /> {state === "a apagar" ? "A apagar…" : state === "falhou" ? "Não consegui. Tentar outra vez" : "Apagar"}</button></footer>)}
    </article>
  );
}

/** Cancela qualquer outra linha da conversa. Uma aposta sai daqui e do Telegram, mas continua nos resultados: tirá-la falseava a conta. */
export function Cancelar({ linha, aposta }: { linha: string; aposta: boolean }) {
  const [state, setState] = useState<"" | "pergunta" | "a cancelar" | "falhou" | "ficou">("");
  if (state === "pergunta") return (
    <span className="mensagem-cancelar is-aberta" role="group" aria-label="Cancelar mensagem">
      <span>Tirar daqui e do Telegram?{aposta ? " A aposta continua a contar nos resultados." : ""}</span>
      <button type="button" className="is-sim" onClick={() => { setState("a cancelar"); void cancelLine(linha).then((r) => setState(r ? (r.falhou ? "ficou" : "a cancelar") : "falhou")); }}>Cancelar mensagem</button>
      <button type="button" onClick={() => setState("")}>Voltar</button>
    </span>
  );
  if (state === "ficou") return <span className="mensagem-cancelar" role="status">Saiu da app. No Telegram já não deixa apagar todas.</span>;
  return <button type="button" className="mensagem-cancelar" disabled={state === "a cancelar"} onClick={() => setState("pergunta")}><Trash2 size={14} aria-hidden="true" /> {state === "a cancelar" ? "A cancelar…" : state === "falhou" ? "Não consegui. Tentar outra vez" : "Cancelar"}</button>;
}

/** Caixa de escrita no fundo da conversa. */
export function Escrever({ onSent }: { onSent: () => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  // O mesmo número enquanto o texto não sair: repetir depois de uma falha de rede não publica duas vezes.
  const id = useRef(""), ready = cleanMessage(text) !== null;
  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (busy || !ready) return;
    id.current ||= generateUniqueId("msg");
    setBusy(true); setNote("");
    const result = await writeMessage(id.current, text);
    setBusy(false);
    if ("erro" in result) { setNote(result.erro); return; }
    id.current = ""; setText("");
    setNote(result.telegram ? `Publicada na app e em ${result.telegram} ${result.telegram === 1 ? "conversa" : "conversas"} do Telegram.` : "Publicada na app. No Telegram não chegou a ninguém.");
    onSent();
  };
  const onKey = (event: KeyboardEvent) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) { event.preventDefault(); void send(); } };
  return (
    <form className="conversa-escrever" onSubmit={(event) => void send(event)}>
      <textarea rows={1} aria-label="Mensagem para a app e para o Telegram" value={text} disabled={busy} placeholder="Escrever a todos" onChange={(event) => { if (event.target.value !== text) id.current = ""; setText(event.target.value); setNote(""); }} onKeyDown={onKey} />
      <button type="submit" disabled={busy || !ready} aria-label="Enviar mensagem"><SendHorizontal size={20} /></button>
      <p role="status">{busy ? "A enviar…" : text.trim().length > MESSAGE_MAX ? `Passa ${text.trim().length - MESSAGE_MAX} letras do limite.` : note}</p>
    </form>
  );
}
