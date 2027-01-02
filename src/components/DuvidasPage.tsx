import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Destino } from "../lib/assistente";
import { loadMine, markSeen, sendDuvida, type MinhaConversa } from "../lib/duvidas-client";
import { isAdmin } from "../lib/role";
import Assistente from "./Assistente";
import { Baloes } from "./Baloes";

const DuvidasAdmin = lazy(() => import("./DuvidasAdmin"));

/** A conversa da própria pessoa com o administrador. */
function ComAdministrador({ antes, onSent }: { antes: string[]; onSent: () => void }) {
  const [data, setData] = useState<MinhaConversa | null>(null), [text, setText] = useState(antes[antes.length - 1] ?? ""), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [ask, setAsk] = useState(false), box = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => { const r = await loadMine(); if (r.ok) { setData(r.data); markSeen(); } else setNote(r.texto); }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 30_000); return () => window.clearInterval(timer); }, [load]);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [data?.mensagens.length]);
  const send = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setNote("");
    const r = await sendDuvida({ acao: "administrador", texto: text, antes });
    if (r.ok) { setText(""); setNote("Enviada. O administrador recebeu um aviso."); onSent(); await load(); } else setNote(r.texto);
    setBusy(false);
  };
  const drop = async () => { setBusy(true); const r = await sendDuvida({ acao: "apagar" }); setAsk(false); setNote(r.ok ? "Conversa apagada." : r.texto); if (r.ok) await load(); setBusy(false); };
  const list = data?.mensagens ?? [];
  return (
    <section className="duvidas-janela" aria-label="Conversa com o administrador">
      <header><div><h2>Administrador</h2><p>{data?.fio?.estado === "aberta" ? "À espera de resposta" : data?.fio?.estado === "respondida" ? "Respondeu" : data?.fio?.estado === "fechada" ? "Assunto fechado. Escreve para o reabrir" : "Uma pessoa, responde quando puder"}</p></div>
        {list.length > 0 && (ask ? <span className="duvidas-confirmar">Apagar tudo? <button type="button" className="secondary-btn" disabled={busy} onClick={() => void drop()}>Sim</button><button type="button" className="secondary-btn" onClick={() => setAsk(false)}>Não</button></span> : <button type="button" className="secondary-btn" onClick={() => setAsk(true)}>Apagar</button>)}</header>
      <div ref={box} className="duvidas-mensagens" role="log" tabIndex={0} aria-label="Mensagens com o administrador">
        {!data && !note && <p className="duvidas-vazio" role="status">A carregar…</p>}
        {data && !list.length && <p className="duvidas-vazio">Conta o que se passa: em que página foi e o que esperavas ver. Não escrevas a tua palavra-passe.</p>}
        <Baloes list={list} eu="pessoa" />
      </div>
      <form className="is-longa" onSubmit={(e) => void send(e)}>
        <textarea value={text} maxLength={1000} rows={2} onChange={(e) => setText(e.target.value)} placeholder="Escreve ao administrador" aria-label="Mensagem para o administrador" />
        <button type="submit" className="primary-btn" disabled={busy || text.trim().length < 3}>{busy ? "A enviar…" : "Enviar"}</button>
        {antes.length > 0 && <small>Seguem também as tuas últimas perguntas ao assistente.</small>}
        <p role="status">{note}</p>
      </form>
    </section>
  );
}

/** Dúvidas: primeiro o assistente, e o administrador quando ele não chega. */
export default function DuvidasPage({ novas, onGo }: { novas: boolean; onGo: (page: Destino) => void }) {
  const [view, setView] = useState<"assistente" | "admin">(novas ? "admin" : "assistente"), [antes, setAntes] = useState<string[]>([]);
  if (isAdmin()) return <Suspense fallback={<p role="status">A carregar…</p>}><DuvidasAdmin novas={novas} onGo={onGo} /></Suspense>;
  return (
    <div className="duvidas">
      <div className="segmented-tabs" role="group" aria-label="Com quem queres falar">
        <button type="button" className={view === "assistente" ? "seg-tab active" : "seg-tab"} aria-pressed={view === "assistente"} onClick={() => setView("assistente")}>Assistente</button>
        <button type="button" className={view === "admin" ? "seg-tab active" : "seg-tab"} aria-pressed={view === "admin"} onClick={() => setView("admin")}>Administrador{novas && view !== "admin" && <i className="duvidas-ponto" role="img" aria-label="Tens uma resposta" />}</button>
      </div>
      {view === "assistente" ? <Assistente onGo={onGo} onAdmin={(asked) => { setAntes(asked.slice(-5)); setView("admin"); }} /> : <ComAdministrador antes={antes} onSent={() => setAntes([])} />}
    </div>
  );
}
