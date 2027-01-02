import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft } from "lucide-react";
import type { Destino } from "../lib/assistente";
import { loadBox, loadThread, markSeen, sendDuvida, type Caixa, type Falta, type Fio, type Mensagem } from "../lib/duvidas-client";
import Assistente from "./Assistente";
import { Baloes } from "./Baloes";

const relativeTime = (at: number): string => { const min = Math.max(0, Math.round((Date.now() - at) / 60_000)); return min < 1 ? "agora" : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} ${min < 2160 ? "dia" : "dias"}`; };
const STATE: Record<Fio["estado"], string> = { aberta: "Por responder", respondida: "Respondida", fechada: "Fechada" };

function Conversa({ id, onBack, onChange }: { id: string; onBack: () => void; onChange: () => void }) {
  const [data, setData] = useState<{ fio: Fio; mensagens: Mensagem[] } | null>(null), [text, setText] = useState(""), [teach, setTeach] = useState<string | null>(null), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [ask, setAsk] = useState(false), box = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => { const r = await loadThread(id); if (r.ok) setData(r.data); else setNote(r.texto); }, [id]);
  useEffect(() => { void load().then(onChange); const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000); return () => window.clearInterval(timer); }, [load, onChange]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [data?.mensagens.length]);
  const act = async (body: object, ok: string): Promise<boolean> => { setBusy(true); setNote(""); const r = await sendDuvida(body); setNote(r.ok ? ok : r.texto); setBusy(false); return r.ok; };
  const reply = async (event: FormEvent) => {
    event.preventDefault();
    const lesson = teach?.trim() ?? "", answer = text;
    if (!(await act({ acao: "responder", fio: id, texto: answer }, "Resposta enviada."))) return;
    setText("");
    if (lesson && await act({ acao: "ensinar", pergunta: lesson, texto: answer }, "Resposta enviada, e o assistente já a sabe.")) setTeach(null);
    await load(); onChange();
  };
  const last = data?.mensagens.filter((m) => m.de === "pessoa").slice(-1)[0]?.texto ?? "";
  return (
    <section className="duvidas-janela" aria-label="Conversa aberta">
      <header><button type="button" className="secondary-btn duvidas-voltar" onClick={onBack} aria-label="Voltar às conversas"><ArrowLeft size={18} aria-hidden="true" /></button><div><h2>{data?.fio.nome ?? "…"}</h2><p>{data ? STATE[data.fio.estado] : "A carregar…"}</p></div>
        {ask ? <span className="duvidas-confirmar">Apagar tudo? <button type="button" className="secondary-btn" disabled={busy} onClick={() => void act({ acao: "apagar", fio: id }, "").then((ok) => { if (ok) { onChange(); onBack(); } })}>Sim</button><button type="button" className="secondary-btn" onClick={() => setAsk(false)}>Não</button></span>
          : <span className="duvidas-confirmar">{data && data.fio.estado !== "fechada" && <button type="button" className="secondary-btn" disabled={busy} onClick={() => void act({ acao: "fechar", fio: id }, "Assunto fechado.").then(() => load()).then(onChange)}>Fechar assunto</button>}<button type="button" className="secondary-btn" onClick={() => setAsk(true)}>Apagar</button></span>}</header>
      <div ref={box} className="duvidas-mensagens" role="log" tabIndex={0} aria-label="Mensagens desta conversa"><Baloes list={data?.mensagens ?? []} eu="admin" /></div>
      <form className="is-longa" onSubmit={(e) => void reply(e)}>
        <textarea value={text} maxLength={1000} rows={2} onChange={(e) => setText(e.target.value)} placeholder="Escreve a resposta" aria-label="Resposta" />
        <button type="submit" className="primary-btn" disabled={busy || text.trim().length < 2 || (teach !== null && teach.trim().length < 5)}>{busy ? "A enviar…" : "Responder"}</button>
        <label className="pref-check"><input type="checkbox" checked={teach !== null} onChange={(e) => setTeach(e.target.checked ? last.replace(/\s+/g, " ").slice(0, 160) : null)} /> Ensinar esta resposta ao assistente</label>
        {teach !== null && <input type="text" value={teach} maxLength={160} onChange={(e) => setTeach(e.target.value)} aria-label="Pergunta a que esta resposta serve" aria-describedby="duvidas-licao-dica" />}
        {teach !== null && <small id="duvidas-licao-dica">Toda a gente a pode receber: escreve a pergunta de forma geral e sem nomes.</small>}
        <p role="status">{note}</p>
      </form>
    </section>
  );
}

/** Uma pergunta a que o assistente não soube responder: o administrador ensina ou deita fora. */
function SemResposta({ f, onDone }: { f: Falta; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false), [pergunta, setPergunta] = useState(f.pergunta), [texto, setTexto] = useState(""), [note, setNote] = useState(""), [busy, setBusy] = useState(false);
  const send = async (body: object) => { setBusy(true); setNote(""); const r = await sendDuvida(body); if (r.ok) await onDone(); else setNote(r.texto); setBusy(false); };
  return (
    <li>
      <b>{f.pergunta}</b><p>{f.vezes > 1 ? `${f.vezes} vezes` : "1 vez"}, {relativeTime(f.em)}</p>
      {open ? (
        <form className="duvidas-ensinar" onSubmit={(e) => { e.preventDefault(); void send({ acao: "ensinar", pergunta, texto, falta: f.id }); }}>
          <input type="text" value={pergunta} maxLength={160} onChange={(e) => setPergunta(e.target.value)} aria-label="Pergunta, sem nomes" />
          <textarea value={texto} maxLength={1000} rows={3} onChange={(e) => setTexto(e.target.value)} placeholder="Escreve a resposta" aria-label="Resposta do assistente" />
          <span className="duvidas-confirmar"><button type="submit" className="primary-btn" disabled={busy || pergunta.trim().length < 5 || texto.trim().length < 5}>Guardar</button> <button type="button" className="secondary-btn" onClick={() => setOpen(false)}>Cancelar</button></span>
        </form>
      ) : <span className="duvidas-confirmar"><button type="button" className="secondary-btn" onClick={() => setOpen(true)}>Ensinar</button> <button type="button" className="secondary-btn" disabled={busy} onClick={() => void send({ acao: "ignorar", id: f.id })}>Ignorar</button></span>}
      {note && <p role="alert">{note}</p>}
    </li>
  );
}

/** O lado do administrador: as conversas recebidas, e o que o assistente sabe. */
export default function DuvidasAdmin({ novas, onGo }: { novas: boolean; onGo: (page: Destino) => void }) {
  const [view, setView] = useState<"recebidas" | "assistente">("recebidas"), [data, setData] = useState<Caixa | null>(null), [open, setOpen] = useState(""), [note, setNote] = useState("");
  const load = useCallback(async () => { const r = await loadBox(); if (r.ok) { setData(r.data); setNote(""); if (!r.data.fios.some((f) => f.novoAdmin)) markSeen(); } else setNote(r.texto); }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000); return () => window.clearInterval(timer); }, [load, novas]);
  const waiting = data?.fios.filter((f) => f.estado === "aberta").length ?? 0;
  return (
    <div className="duvidas is-admin">
      <div className="segmented-tabs" role="group" aria-label="O que queres ver">
        <button type="button" className={view === "recebidas" ? "seg-tab active" : "seg-tab"} aria-pressed={view === "recebidas"} onClick={() => setView("recebidas")}>Recebidas{waiting ? ` (${waiting})` : ""}</button>
        <button type="button" className={view === "assistente" ? "seg-tab active" : "seg-tab"} aria-pressed={view === "assistente"} onClick={() => setView("assistente")}>Assistente{data?.faltas?.length ? ` (${data.faltas.length})` : ""}</button>
      </div>
      {view === "recebidas" ? (
        <div className={open ? "duvidas-caixa is-aberta" : "duvidas-caixa"}>
          <div className="duvidas-lista">
            {note && <p role="alert">{note}</p>}
            {!data && !note && <p role="status">A carregar…</p>}
            {data && !data.fios.length && <p className="duvidas-vazio">Ninguém te escreveu ainda. Quando o assistente não chega, a conversa aparece aqui e recebes um alerta no telemóvel.</p>}
            <ul>{data?.fios.map((f) => <li key={f.id}><button type="button" aria-current={open === f.id ? "true" : undefined} onClick={() => setOpen(f.id)}><b>{f.nome}{f.novoAdmin && <i className="duvidas-ponto" role="img" aria-label="Por ler" />}</b><small>{relativeTime(f.em)}</small><span>{f.ultima}</span><em className={`is-${f.estado}`}>{STATE[f.estado]}</em></button></li>)}</ul>
          </div>
          {open ? <Conversa key={open} id={open} onBack={() => setOpen("")} onChange={load} /> : <p className="duvidas-vazio duvidas-escolhe">{data?.fios.length ? "Escolhe uma conversa." : ""}</p>}
        </div>
      ) : (
        <div className="duvidas-caixa is-assistente">
          <Assistente onGo={onGo} />
          <section className="duvidas-licoes"><h2>Não soube responder</h2>
            {data?.faltas?.length ? <ul>{data.faltas.map((f) => <SemResposta key={f.id} f={f} onDone={load} />)}</ul> : <p>Nenhuma pergunta à espera.</p>}
            <h2>O que lhe ensinaste</h2>
            {data?.licoes.length ? <ul>{data.licoes.map((l) => <li key={l.id}><b>{l.pergunta}</b><p>{l.resposta}</p><button type="button" className="secondary-btn" onClick={() => void sendDuvida({ acao: "esquecer", id: l.id }).then(load)}>Apagar</button></li>)}</ul> : <p className="muted-inline">Ainda nada. Ao responderes a uma dúvida, marca “Ensinar esta resposta ao assistente” e ele passa a responder sozinho.</p>}
          </section>
        </div>
      )}
    </div>
  );
}
