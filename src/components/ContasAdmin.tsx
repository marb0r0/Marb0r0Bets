import { useState, type FormEvent } from "react";
import { Copy, UserPlus } from "lucide-react";

export type Conta = { id: string; nome: string; criada: number; ativa: boolean; /** Só de quem criou a própria conta. */ pessoa?: string; email?: string; /** À espera de aprovação. */ espera?: boolean; /** Criada sem código no email. */ porConfirmar?: boolean };
export type Resposta = { ok: boolean; nome?: string; senha?: string; error?: string; /** Se o email a dizer que já pode entrar seguiu. */ avisada?: boolean };
const ERRORS: Record<string, string> = { invalid_name: "O nome tem de ter 2 a 30 letras ou números.", name_taken: "Já existe uma conta com esse nome.", too_many_accounts: "Chegaste ao limite de 1000 contas. Apaga as que já não servem." };

/** As contas pessoais: criar, dar uma palavra-passe nova, desligar e apagar. A palavra-passe só aparece uma vez. */
export default function ContasAdmin({ contas, vistos, busy, when, onSend }: { contas: Conta[]; /** Última vez que cada conta foi vista, nas sessões abertas. */ vistos: ReadonlyMap<string, number>; busy: boolean; when: (at: number) => string; onSend: (body: object) => Promise<Resposta> }) {
  const [nome, setNome] = useState(""), [fresh, setFresh] = useState<{ nome: string; senha: string } | null>(null), [error, setError] = useState(""), [copied, setCopied] = useState(""), [ask, setAsk] = useState(""), [told, setTold] = useState("");
  const send = async (body: object) => {
    setError(""); setTold(""); setAsk(""); setCopied("");
    const done = await onSend(body);
    if (!done.ok) setError(ERRORS[done.error ?? ""] ?? "Não ficou guardado. Tenta outra vez daqui a pouco.");
    setFresh(done.ok && done.senha ? { nome: done.nome ?? "", senha: done.senha } : null);
    if (done.ok && done.avisada !== undefined) setTold(done.avisada ? `${done.nome} já pode entrar e recebeu um email.` : `${done.nome} já pode entrar. Avisa tu a pessoa: não seguiu email.`);
    return done.ok;
  };
  const waiting = contas.filter((c) => c.espera), ready = contas.filter((c) => !c.espera);
  const create = (event: FormEvent) => { event.preventDefault(); void send({ acao: "conta-criar", nome }).then((ok) => { if (ok) setNome(""); }); };
  const copy = () => void Promise.resolve().then(() => navigator.clipboard.writeText(`Marb0r0Bets\n${window.location.origin}\nUsername: ${fresh?.nome}\nPalavra-passe: ${fresh?.senha}`)).then(() => setCopied("Copiado"), () => setCopied("Não deu para copiar. Seleciona o texto à mão."));
  return (
    <>
      {waiting.length > 0 && <div className="contas-espera"><h3>À espera de aprovação ({waiting.length})</h3><ul className="admin-lista is-contas">{waiting.map((c) => (
        <li key={c.id}><span><b>{c.nome}</b><small>{c.pessoa}, {c.email}</small><small>{c.porConfirmar ? `Pediu a ${when(c.criada)}. Email por confirmar` : `Email confirmado a ${when(c.criada)}`}</small></span>
          <span className="admin-acoes"><button type="button" className="primary-btn" disabled={busy} aria-label={`Aprovar ${c.nome}`} onClick={() => void send({ acao: "conta-aprovar", id: c.id })}>Aprovar</button><button type="button" className="secondary-btn" disabled={busy} aria-label={`Recusar ${c.nome}`} onClick={() => void send({ acao: "conta-apagar", id: c.id })}>Recusar</button></span></li>))}</ul></div>}
      {told && <p className="admin-feito" role="status">{told}</p>}
      <form className="conta-nova" onSubmit={create}>
        <label htmlFor="conta-nome">Nome da pessoa</label>
        <div className="admin-acoes"><input id="conta-nome" value={nome} maxLength={30} autoComplete="off" onChange={(e) => setNome(e.target.value)} aria-invalid={Boolean(error)} /><button type="submit" className="primary-btn" disabled={busy || nome.trim().length < 2}><UserPlus size={17} aria-hidden="true" /> Criar conta</button></div>
      </form>
      {error && <p className="is-errado" role="alert">{error}</p>}
      {fresh && <div className="conta-senha" role="status">
        <p>Envia isto a <b>{fresh.nome}</b>. A palavra-passe só aparece agora.</p>
        <dl><div><dt>Username</dt><dd>{fresh.nome}</dd></div><div><dt>Palavra-passe</dt><dd><code>{fresh.senha}</code></dd></div></dl>
        <div className="admin-acoes"><button type="button" className="secondary-btn" onClick={copy}><Copy size={16} aria-hidden="true" /> Copiar para enviar</button><button type="button" className="secondary-btn" onClick={() => setFresh(null)}>Já guardei</button>{copied && <span>{copied}</span>}</div>
      </div>}
      {ready.length === 0 ? <p>Ainda não há contas. Cria uma e envia o nome e a palavra-passe à pessoa.</p> : <ul className="admin-lista is-contas">{ready.map((c) => (
        <li key={c.id} className={c.ativa ? "" : "is-desligada"}>
          <span><b>{c.nome}</b>{c.email && <small>{c.pessoa}, {c.email}</small>}<small>{!c.ativa ? "Desligada: não entra" : vistos.has(c.id) ? `Visto a ${when(vistos.get(c.id)!)}` : "Sem sessão aberta"}</small></span>
          {ask === c.id ? <span className="admin-confirmar"><span>Apagar a conta de {c.nome}?</span><button type="button" className="secondary-btn is-perigo" disabled={busy} onClick={() => void send({ acao: "conta-apagar", id: c.id })}>Apagar</button><button type="button" className="secondary-btn" onClick={() => setAsk("")}>Cancelar</button></span>
            : <span className="admin-acoes">
              <button type="button" className="secondary-btn" disabled={busy} aria-label={`Nova palavra-passe para ${c.nome}`} onClick={() => void send({ acao: "conta-senha", id: c.id })}>Nova palavra-passe</button>
              <button type="button" className="secondary-btn" disabled={busy} aria-label={`${c.ativa ? "Desligar" : "Ligar"} a conta de ${c.nome}`} onClick={() => void send({ acao: c.ativa ? "conta-desligar" : "conta-ligar", id: c.id })}>{c.ativa ? "Desligar" : "Ligar"}</button>
              <button type="button" className="secondary-btn" disabled={busy} aria-label={`Apagar a conta de ${c.nome}`} onClick={() => setAsk(c.id)}>Apagar</button>
            </span>}
        </li>))}</ul>}
      <p className="muted-inline">Uma palavra-passe nova, desligar ou apagar tiram logo a pessoa da app.</p>
    </>
  );
}
