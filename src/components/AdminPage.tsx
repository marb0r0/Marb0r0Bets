import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Copy, Monitor, RefreshCw, Smartphone } from "lucide-react";
import { codeWorks, grouped, newKey, setupLink } from "../lib/chave-codigo";
import AgentesAprender from "./AgentesAprender";
import { HIDEABLE, setControls, type PublicControls } from "../lib/controlos";
import AlertaAdmin from "./AlertaAdmin";
import ContasAdmin, { type Conta, type Resposta } from "./ContasAdmin";
import { PAGE_LABELS } from "../types";

type Role = "admin" | "user";
type Session = { id: string; papel: Role; conta?: string; nome?: string; aparelho: string; pais: string; criada: number; visto: number; minha: boolean };
type LogRow = { em: number; acao: "entrou" | "falhou" | "codigo" | "bloqueado" | "saiu" | "terminou" | "controlo" | "conta"; papel: Role; aparelho: string; pais: string; nota?: string; nome?: string };
type Controls = PublicControls & { fechado: boolean; geral: boolean; registo: boolean; aprovar: boolean; pausa: boolean };
type Data = { controlos: Controls; sessoes: Session[]; contas: Conta[]; registo: LogRow[]; seguranca: { codigo: boolean; cifrada: boolean; base: boolean; alertas: number; /** Parada pela variável da Vercel: o botão não a desfaz. */ pausaFixa: boolean; /** Há uma palavra-passe comum na Vercel. */ comum: boolean; /** O envio de emails está ligado na Vercel. */ email: boolean; /** Já se entra só com o email do dono. */ dono: boolean } };

const when = (at: number) => new Date(at).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const regions = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames("pt-PT", { type: "region" }) : null;
const place = (s: { aparelho: string; pais: string }) => [s.aparelho, s.pais && (regions?.of(s.pais) ?? s.pais)].filter(Boolean).join(", ");
const WHO: Record<Role, string> = { admin: "Administrador", user: "Utilizador" };
const lower: Record<Role, string> = { admin: "administrador", user: "utilizador" };
const BAD = new Set<LogRow["acao"]>(["falhou", "codigo", "bloqueado"]);
function action(r: LogRow): string {
  switch (r.acao) {
    case "entrou": return r.nome ? `Entrou ${r.nome}` : `Entrou um ${lower[r.papel]}`;
    case "falhou": return `Palavra-passe errada, ${r.nome ? `conta de ${r.nome}` : `entrada de ${lower[r.papel]}`}`;
    case "codigo": return "Código errado no segundo passo";
    case "bloqueado": return `Bloqueado 15 minutos, entrada de ${lower[r.papel]}`;
    case "conta": return `${r.nome}: ${r.nota}`;
    case "saiu": return r.nome ? `Saiu ${r.nome}` : `Saiu um ${lower[r.papel]}`;
    case "terminou": return r.nota?.startsWith("todas") ? (r.papel === "user" ? "Terminaste as sessões dos utilizadores" : "Terminaste todas as outras sessões") : `Terminaste a sessão de ${r.nome ?? `um ${lower[r.papel]}`}${r.nota ? ` (${r.nota})` : ""}`;
    case "controlo": return `Mudaste: ${r.nota ?? "controlos"}`;
  }
}

const Interruptor = ({ name, hint, on, busy, onChange }: { name: string; hint: string; on: boolean; busy: boolean; onChange: (on: boolean) => void }) => (
  <label className="interruptor"><span><b>{name}</b><small>{hint}</small></span><input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => onChange(e.target.checked)} /></label>
);
const Bloco = ({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) => <section className="admin-bloco"><header><h2>{title}</h2>{side}</header>{children}</section>;

/** Liga o segundo passo. A chave faz-se aqui, experimenta-se aqui e é o administrador que a guarda na Vercel. */
function SegundoPasso({ on }: { on: boolean }) {
  const [key, setKey] = useState(""), [code, setCode] = useState(""), [state, setState] = useState<"" | "certo" | "errado">(""), [copied, setCopied] = useState("");
  const copy = (text: string, what: string) => void Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => setCopied(what), () => setCopied("falhou"));
  const check = async (event: FormEvent) => { event.preventDefault(); setState((await codeWorks(key, code)) ? "certo" : "errado"); };
  if (on) return <p>Ligado. Para entrares é preciso a palavra-passe e o código do teu telemóvel. Para desligar, apaga <code>APP_ADMIN_TOTP_SECRET</code> na Vercel e volta a publicar.</p>;
  if (!key) return <><p>Desligado. Com ele, quem descobrir a tua palavra-passe não entra sem o teu telemóvel.</p><button type="button" className="secondary-btn" onClick={() => setKey(newKey())}>Ligar o segundo passo</button></>;
  return (
    <ol className="admin-passos">
      <li><p>Abre uma app de códigos no telemóvel (Google Authenticator, por exemplo), escolhe “Introduzir chave” e escreve esta:</p><p className="admin-chave"><code>{grouped(key)}</code></p>
        <div className="admin-acoes"><button type="button" className="secondary-btn" onClick={() => copy(key, "chave")}><Copy size={16} aria-hidden="true" /> {copied === "chave" ? "Copiada" : "Copiar chave"}</button><a className="secondary-btn so-telemovel" href={setupLink(key)}>Abrir na app de códigos</a></div>
        {copied === "falhou" && <p role="status">Não deu para copiar. Seleciona o texto e copia à mão.</p>}</li>
      <li><form onSubmit={(e) => void check(e)}><label htmlFor="admin-experimentar">Escreve o código que a app mostra, para confirmar que funciona:</label><div className="admin-acoes"><input id="admin-experimentar" inputMode="numeric" autoComplete="off" value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 6)); setState(""); }} /><button type="submit" className="secondary-btn" disabled={code.length !== 6}>Experimentar</button></div></form>
        {state && <p role="status" className={state === "certo" ? "is-certo" : "is-errado"}>{state === "certo" ? "Funciona. Falta só o último passo." : "Não bate certo. Confirma a chave e a hora do telemóvel."}</p>}</li>
      <li><p>Na Vercel, em Settings, Environment Variables, cria <code>APP_ADMIN_TOTP_SECRET</code> com a mesma chave e volta a publicar. Vais ter de entrar outra vez.</p></li>
    </ol>
  );
}

/** Página do administrador: quem está dentro, o que os utilizadores veem e o que aconteceu. */
export default function AdminPage({ onDatabase }: { onDatabase: () => void }) {
  const [data, setData] = useState<Data | null>(null), [failed, setFailed] = useState(""), [busy, setBusy] = useState(false), [done, setDone] = useState(""), [notice, setNotice] = useState<string | null>(null), [ask, setAsk] = useState(""), [onlyBad, setOnlyBad] = useState(false), [all, setAll] = useState(false);
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin", { cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "A tua sessão de administrador acabou. Termina a sessão e entra outra vez." : "A base de dados não está a responder. Os controlos voltam quando ela voltar.");
      const next = (await response.json()) as Data;
      setData(next); setControls(next.controlos); setFailed("");
    } catch (error) { setFailed(error instanceof TypeError ? "Sem ligação ao servidor." : (error as Error).message); }
  }, []);
  useEffect(() => { void load(); const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000); return () => window.clearInterval(timer); }, [load]);
  const send = async (body: object, ok: string) => {
    setBusy(true); setDone(""); setAsk("");
    try {
      const response = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setDone(response.ok ? ok : "Não ficou guardado. Tenta outra vez daqui a pouco."); await load();
      return response.ok;
    } catch { setDone("Não ficou guardado: sem ligação ao servidor."); return false; } finally { setBusy(false); }
  };
  /** As contas precisam da resposta: é nela que vem a palavra-passe nova. */
  const sendAccount = async (body: object): Promise<Resposta> => {
    setBusy(true); setDone("");
    try {
      const response = await fetch("/api/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), answer = (await response.json().catch(() => ({}))) as Resposta;
      await load();
      return { ...answer, ok: response.ok };
    } catch { return { ok: false }; } finally { setBusy(false); }
  };
  if (!data) return failed ? <div className="admin-bloco" role="alert"><p>{failed}</p><button type="button" className="secondary-btn" onClick={() => void load()}>Tentar outra vez</button></div> : <p role="status">A carregar…</p>;
  const { controlos: c, sessoes, contas, registo, seguranca } = data, stopped = c.pausa || seguranca.pausaFixa, change = (part: Partial<Controls>, ok = "Guardado.") => {
    // Muda logo ao toque; se não ficar guardado, volta ao que estava.
    setData({ ...data, controlos: { ...c, ...part } });
    void send({ acao: "controlos", controlos: part }, ok).then((saved) => { if (!saved) setData((now) => now && { ...now, controlos: c }); });
  };
  const since = Date.now() - 86_400_000, bad = registo.filter((r) => BAD.has(r.acao)), recentBad = bad.filter((r) => r.em > since).length, users = sessoes.filter((s) => s.papel === "user").length, rows = onlyBad ? bad : registo;
  const seen = new Map<string, number>();
  for (const s of sessoes) if (s.conta) seen.set(s.conta, Math.max(seen.get(s.conta) ?? 0, s.visto));
  const Perigo = ({ id, name, question, body, ok }: { id: string; name: string; question: string; body: object; ok: string }) => ask === id
    ? <span className="admin-confirmar"><span>{question}</span><button type="button" className="secondary-btn is-perigo" disabled={busy} onClick={() => void send(body, ok)}>Terminar</button><button type="button" className="secondary-btn" onClick={() => setAsk("")}>Cancelar</button></span>
    : <button type="button" className="secondary-btn" disabled={busy} onClick={() => setAsk(id)}>{name}</button>;
  return (
    <div className="admin">
      <dl className="admin-resumo">
        <div><dt>Entrada dos utilizadores</dt><dd className={c.fechado ? "is-errado" : "is-certo"}>{c.fechado ? "Fechada" : "Aberta"}</dd></div>
        <div><dt>Apostas novas</dt><dd className={stopped ? "is-errado" : "is-certo"}>{stopped ? "Em pausa" : "A sair"}</dd></div>
        <div><dt>Entradas falhadas, 24 horas</dt><dd className={recentBad >= 5 ? "is-errado" : ""}>{recentBad}</dd></div>
        <div><dt>Segundo passo</dt><dd className={seguranca.codigo ? "is-certo" : "is-errado"}>{seguranca.codigo ? "Ligado" : "Desligado"}</dd></div>
      </dl>
      <p className="admin-feito" role="status">{failed || done}</p>
      <div className="admin-colunas">
        <div className="admin-coluna">
        <Bloco title="Apostas">
          <Interruptor name="Deixar sair apostas novas" hint={seguranca.pausaFixa ? "Paradas na Vercel, em RECOMMENDATIONS_PAUSED. Só lá se voltam a ligar." : "Desligado, não sai nada de novo na app nem no Telegram, e as que estão por jogar ficam escondidas."} on={!stopped} busy={busy || seguranca.pausaFixa} onChange={(on) => change({ pausa: !on }, on ? "As apostas voltaram a sair." : "As apostas estão em pausa.")} />
          <p className="muted-inline">As apostas ao vivo que já saíram seguem até ao fim. Os resultados ficam sempre à vista. Pode demorar 2 minutos a chegar a toda a gente.</p>
        </Bloco>
        <Bloco title="Aviso para toda a gente">
          <form className="admin-aviso" onSubmit={(e) => { e.preventDefault(); void send({ acao: "controlos", controlos: { aviso: notice ?? c.aviso } }, (notice ?? c.aviso).trim() ? "O aviso está à vista." : "O aviso saiu.").then((ok) => { if (ok) setNotice(null); }); }}>
            <label htmlFor="admin-aviso">Aparece no topo de todas as páginas da app. Não vai para o Telegram.</label>
            <textarea id="admin-aviso" rows={3} maxLength={240} value={notice ?? c.aviso} onChange={(e) => setNotice(e.target.value)} placeholder="Por exemplo: amanhã não há apostas." />
            <div className="admin-acoes"><button type="submit" className="primary-btn" disabled={busy || notice === null || notice.trim() === c.aviso}>Guardar aviso</button>{c.aviso && <button type="button" className="secondary-btn" disabled={busy} onClick={() => { setNotice(null); change({ aviso: "" }, "O aviso saiu."); }}>Tirar aviso</button>}</div>
          </form>
        </Bloco>
        </div>
        <Bloco title="Utilizadores">
          <Interruptor name="Deixar entrar" hint="Desligado, ninguém entra e quem está dentro sai." on={!c.fechado} busy={busy} onChange={(on) => change({ fechado: !on }, on ? "A entrada está aberta." : "A entrada está fechada.")} />
          <Interruptor name="Mostrar o lucro" hint="O quadro ao lado do boletim. Tu vês sempre." on={c.lucro} busy={busy} onChange={(on) => change({ lucro: on })} />
          <Interruptor name="Mostrar a publicidade" hint="O código da Betclic no menu, para toda a gente." on={c.publicidade} busy={busy} onChange={(on) => change({ publicidade: on })} />
          <fieldset className="admin-paginas"><legend>Páginas que eles veem</legend>{HIDEABLE.map((h) => { const on = !c.esconder.includes(h.id); return <label key={h.id}><input type="checkbox" checked={on} disabled={busy} onChange={() => change({ esconder: on ? [...c.esconder, h.id] : c.esconder.filter((id) => id !== h.id) })} /> {PAGE_LABELS[h.page]}</label>; })}</fieldset>
        </Bloco>
        <Bloco title="Segurança da tua entrada">
          <h3>Segundo passo no telemóvel</h3><SegundoPasso on={seguranca.codigo} />
          <h3>Alerta de entradas</h3><AlertaAdmin aparelhos={seguranca.alertas} onDone={() => void load()} />
          <h3>Como entras</h3><p>{seguranca.dono ? "Só com o teu email e a tua palavra-passe, na entrada normal." : "Com a palavra admin no lugar do email. Para ser só com o teu email, junta APP_ADMIN_EMAIL na Vercel."}</p>
          <h3>Palavra-passe</h3><p>{seguranca.cifrada ? "Está guardada cifrada na Vercel." : "Está guardada em texto na Vercel. Fica mais segura cifrada, em APP_ACCESS_PASSWORD_HASH."} Muda-se na Vercel, e mudá-la fecha as sessões antigas.</p>
          <h3>Base de dados</h3><p>{seguranca.base ? "Ligada." : "Não está ligada: as sessões e o registo perdem-se quando o servidor reinicia."}</p><button type="button" className="secondary-btn" onClick={onDatabase}>Ver o estado</button>
        </Bloco>
      </div>
      <Bloco title="Aprendizagem dos agentes"><AgentesAprender /></Bloco>
      <Bloco title={contas.length ? `Contas (${contas.length})` : "Contas"}>
        <ContasAdmin contas={contas} vistos={seen} busy={busy} when={when} onSend={sendAccount} />
        <Interruptor name="Deixar criar conta" hint={seguranca.email ? "Mostra o link na entrada. Cada pessoa confirma o email com um código, e só depois entra." : "Mostra o link na entrada. O código por email está desligado, por isso confirma tu quem é cada pessoa."} on={c.registo} busy={busy} onChange={(on) => change({ registo: on }, on ? "Já se pode criar conta." : "O link para criar conta desapareceu.")} />
        <Interruptor name="Aprovar cada conta nova" hint={seguranca.email ? "A pessoa confirma o email e fica à espera do teu sim. Recebes um alerta no telemóvel e ela recebe um email quando aprovas." : "A pessoa fica à espera do teu sim e tu recebes um alerta no telemóvel. Não desligues isto enquanto não houver código por email: entrava qualquer um."} on={c.aprovar} busy={busy} onChange={(on) => change({ aprovar: on }, on ? "As contas novas esperam por ti." : seguranca.email ? "Quem confirmar o email entra logo." : "Quem criar conta entra logo.")} />
        {seguranca.comum && <Interruptor name="Aceitar também a palavra-passe comum" hint="É a antiga, igual para todos. Desligada, só entra quem tem conta. Ao desligares, quem entrou com ela sai." on={c.geral} busy={busy} onChange={(on) => change({ geral: on }, on ? "A palavra-passe comum voltou a servir." : "Agora só se entra com conta própria.")} />}
      </Bloco>
      <Bloco title={`Sessões abertas (${sessoes.length})`} side={<div className="admin-acoes">{users > 0 && <Perigo id="utilizadores" name="Terminar as dos utilizadores" question={users === 1 ? "Sai 1 utilizador. Continuar?" : `Saem ${users} utilizadores. Continuar?`} body={{ acao: "terminar-utilizadores" }} ok="As sessões dos utilizadores acabaram." />}{sessoes.length > 1 && <Perigo id="outras" name="Terminar todas menos a minha" question="Sai toda a gente menos tu. Continuar?" body={{ acao: "terminar-outras" }} ok="Só ficou a tua sessão." />}</div>}>
        <ul className="admin-lista">{sessoes.map((s) => { const Icon = /iPhone|iPad|Android/.test(s.aparelho) ? Smartphone : Monitor; return (
          <li key={s.id}><Icon size={20} aria-hidden="true" /><span><b>{s.nome ?? WHO[s.papel]}{s.minha && " (és tu)"}</b><small>{place(s)}</small></span><span className="admin-hora"><small>Entrou a {when(s.criada)}</small><small>Visto a {when(s.visto)}</small></span>{!s.minha && <button type="button" className="secondary-btn" disabled={busy} aria-label={`Terminar a sessão de ${s.nome ?? WHO[s.papel]}, ${place(s)}`} onClick={() => void send({ acao: "terminar", id: s.id }, "A sessão acabou.")}>Terminar</button>}</li>); })}</ul>
        <p className="muted-inline">Quem entra com a palavra-passe comum aparece só como “Utilizador”. Com conta própria, aparece o nome.</p>
      </Bloco>
      <Bloco title="O que aconteceu" side={<div className="admin-acoes"><button type="button" className="secondary-btn" aria-pressed={onlyBad} onClick={() => setOnlyBad(!onlyBad)}>Só entradas falhadas</button><button type="button" className="secondary-btn" onClick={() => void load()}><RefreshCw size={16} aria-hidden="true" /> Atualizar</button></div>}>
        {rows.length === 0 ? <p>{onlyBad ? "Nenhuma entrada falhada." : "Ainda não aconteceu nada."}</p> : <ul className="admin-lista is-registo">{rows.slice(0, all ? 200 : 12).map((r, i) => <li key={`${r.em}-${i}`} className={BAD.has(r.acao) ? "is-mau" : ""}><span><b>{action(r)}</b><small>{place(r)}</small></span><time dateTime={new Date(r.em).toISOString()}>{when(r.em)}</time></li>)}</ul>}
        {rows.length > 12 && !all && <button type="button" className="link-btn" onClick={() => setAll(true)}>Ver tudo ({rows.length})</button>}
        <p className="muted-inline">Guarda-se durante 90 dias: o navegador, o sistema e o país. O endereço de internet não.</p>
      </Bloco>
    </div>
  );
}
