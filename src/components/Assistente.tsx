import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, SendHorizontal } from "lucide-react";
import { FREQUENTES, PARA_ADMIN, type Destino, type Resposta } from "../lib/assistente";
import { askAssistant } from "../lib/duvidas-client";
import { BrandSymbol } from "./Brand";

type Linha = { de: "eu"; texto: string } | { de: "assistente"; r: Resposta };
const KEEP = "marb0ro-assistente";
const read = (): Linha[] => { try { const v = JSON.parse(window.sessionStorage.getItem(KEEP) ?? "[]") as unknown; return Array.isArray(v) ? (v as Linha[]).filter((l) => l && (l.de === "eu" ? typeof l.texto === "string" : typeof l.r?.texto === "string")) : []; } catch { return []; } };

/** Conversa com o assistente. Fica só neste separador: fechá-lo apaga-a. */
export default function Assistente({ onGo, onAdmin }: { onGo: (page: Destino) => void; /** Passa as perguntas feitas até aqui. Sem isto, é o administrador a experimentar. */ onAdmin?: (perguntas: string[]) => void }) {
  const [lines, setLines] = useState(read), [text, setText] = useState(""), [busy, setBusy] = useState(false), end = useRef<HTMLDivElement>(null);
  useEffect(() => { try { window.sessionStorage.setItem(KEEP, JSON.stringify(lines.slice(-40))); } catch { /* sem espaço */ } const box = end.current?.parentElement; if (box && lines.length) box.scrollTop = box.scrollHeight; }, [lines, busy]);
  const ask = async (question: string) => {
    const texto = question.trim();
    if (!texto || busy) return;
    setText(""); setBusy(true); setLines((l) => [...l, { de: "eu", texto }]);
    const r = await askAssistant(texto);
    setLines((l) => [...l, { de: "assistente", r }]); setBusy(false);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void ask(text); }, asked = lines.flatMap((l) => (l.de === "eu" ? [l.texto] : []));
  return (
    <section className="duvidas-janela" aria-label="Conversa com o assistente">
      <header><BrandSymbol /><div><h2>Assistente</h2><p>Responde na hora, a qualquer hora</p></div>{lines.length > 0 && <button type="button" className="secondary-btn" onClick={() => setLines([])}>Limpar</button>}</header>
      <div className="duvidas-mensagens" role="log" tabIndex={0} aria-label="Mensagens do assistente">
        <div className="balao"><p>Olá. Sou um programa, não uma pessoa. Conheço a app e vejo o estado dela agora. Escreve a tua dúvida ou escolhe uma.</p></div>
        {!lines.length && <div className="duvidas-sugestoes">{FREQUENTES.map((q) => <button key={q} type="button" onClick={() => void ask(q)}>{q}</button>)}</div>}
        {lines.map((l, i) => l.de === "eu" ? <div key={i} className="balao is-meu"><p>{l.texto}</p></div> : (
          <div key={i} className="balao">
            <p>{l.r.texto}</p>
            {l.r.ia && <small>Resposta de uma IA externa. Pode ter erros.</small>}
            {l.r.ir && <button type="button" className="duvidas-ir" onClick={() => onGo(l.r.ir!.pagina)}>{l.r.ir.nome} <ArrowRight size={16} aria-hidden="true" /></button>}
            {i === lines.length - 1 && !busy && <>
              {l.r.sugestoes.length > 0 && <div className="duvidas-sugestoes">{l.r.sugestoes.map((q) => <button key={q} type="button" onClick={() => void ask(q)}>{q}</button>)}</div>}
              {onAdmin && (l.r.admin ? <button type="button" className="primary-btn" onClick={() => onAdmin(asked)}>{PARA_ADMIN}</button> : l.r.tema !== "ola" && l.r.tema !== "fim" && l.r.tema !== "vazio" && <button type="button" className="duvidas-nao" onClick={() => onAdmin(asked)}>Não resolveu? {PARA_ADMIN}</button>)}
            </>}
          </div>
        ))}
        {busy && <div className="balao is-espera" role="status"><p>A procurar a resposta…</p></div>}
        <div ref={end} />
      </div>
      <form onSubmit={submit}><input type="text" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} placeholder="Escreve a tua dúvida" aria-label="A tua dúvida" autoComplete="off" enterKeyHint="send" /><button type="submit" className="primary-btn" disabled={busy || !text.trim()} aria-label="Enviar"><SendHorizontal size={18} aria-hidden="true" /></button></form>
    </section>
  );
}
