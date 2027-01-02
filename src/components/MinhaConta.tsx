import { useEffect, useState, type FormEvent } from "react";
import { rememberSession } from "../lib/role";
import { postConta } from "../lib/conta-client";
import { isStrong } from "../lib/senha-forte";
import CampoSenha from "./CampoSenha";
import Textos from "./Textos";

type Conta = { nome: string; pessoa: string; email: string; criada: number };
/** Os dados de quem entrou com conta própria. Com a palavra-passe comum, ou como administrador, só aparece a privacidade. */
export default function MinhaConta() {
  const [conta, setConta] = useState<Conta | null>(null), [pessoa, setPessoa] = useState(""), [atual, setAtual] = useState(""), [nova, setNova] = useState(""), [open, setOpen] = useState<"" | "senha" | "apagar">(""), [busy, setBusy] = useState(false), [note, setNote] = useState<{ bad: boolean; text: string } | null>(null);
  useEffect(() => { let on = true; void fetch("/api/auth/conta", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d: { conta?: Conta | null } | null) => { if (on && d?.conta) { setConta(d.conta); setPessoa(d.conta.pessoa); } }).catch(() => undefined); return () => { on = false; }; }, []);
  const send = async (body: object, done: string) => { setBusy(true); setNote(null); const r = await postConta("conta", body); setBusy(false); setNote(r.ok ? { bad: false, text: done } : { bad: true, text: r.texto }); return r.ok; };
  const show = (next: typeof open) => { setOpen(next); setAtual(""); setNova(""); setNote(null); };
  const saveName = (event: FormEvent) => { event.preventDefault(); void send({ acao: "nome", pessoa }, "Nome guardado.").then((ok) => { if (ok && conta) setConta({ ...conta, pessoa }); }); };
  const savePassword = (event: FormEvent) => { event.preventDefault(); void send({ acao: "senha", atual, nova }, "Palavra-passe mudada. Saíste dos outros aparelhos.").then((ok) => { if (ok) { setOpen(""); setAtual(""); setNova(""); } }); };
  const drop = (event: FormEvent) => { event.preventDefault(); void send({ acao: "apagar", atual }, "Conta apagada.").then((ok) => { if (ok) { rememberSession(window.localStorage, null); window.location.reload(); } }); };
  return (
    <section className="pref-block minha-conta">
      <h3>{conta ? "A minha conta" : "Regras da app"}</h3>
      {conta && <>
        <dl><div><dt>Username</dt><dd>{conta.nome}</dd></div>{conta.email && <div><dt>Email</dt><dd>{conta.email}</dd></div>}</dl>
        <form className="minha-linha" onSubmit={saveName}><label htmlFor="minha-nome">Nome</label><input id="minha-nome" value={pessoa} maxLength={60} autoComplete="name" onChange={(e) => setPessoa(e.target.value)} /><button type="submit" className="secondary-btn" disabled={busy || !pessoa.trim() || pessoa.trim() === conta.pessoa}>Guardar</button></form>
        {open === "" ? <div className="pref-chips"><button type="button" className="secondary-btn" onClick={() => show("senha")}>Mudar a palavra-passe</button><button type="button" className="secondary-btn" onClick={() => show("apagar")}>Apagar a conta</button></div> : (
          <form className="entrada-caixa" onSubmit={open === "senha" ? savePassword : drop}>
            {open === "apagar" && <p>Apaga o teu username, nome e email. Não dá para voltar atrás. As apostas guardadas neste aparelho ficam.</p>}
            <input type="text" name="username" autoComplete="username" value={conta.nome} readOnly hidden />
            <label htmlFor="minha-atual">Palavra-passe atual</label><CampoSenha id="minha-atual" value={atual} onChange={setAtual} />
            {open === "senha" && <><label htmlFor="minha-nova">Palavra-passe nova</label><CampoSenha id="minha-nova" fresh pessoal={[conta.nome, conta.pessoa, conta.email]} value={nova} onChange={setNova} /></>}
            <div className="pref-chips"><button type="submit" className={open === "senha" ? "primary-btn" : "secondary-btn is-perigo"} disabled={busy || !atual || (open === "senha" && !isStrong(nova, [conta.nome, conta.pessoa, conta.email]))}>{open === "senha" ? "Guardar" : "Apagar a conta"}</button><button type="button" className="secondary-btn" onClick={() => show("")}>Cancelar</button></div>
          </form>)}
        {note && <p className={note.bad ? "entrada-erro" : ""} role={note.bad ? "alert" : "status"}>{note.text}</p>}
      </>}
      <p className="minha-textos"><Textos /></p>
    </section>
  );
}
