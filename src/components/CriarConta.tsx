import { useEffect, useRef, useState, type FormEvent } from "react";
import { setControls, useControls } from "../lib/controlos";
import { postConta, type Field } from "../lib/conta-client";
import CampoSenha from "./CampoSenha";
import Janela from "./Janela";
import Textos from "./Textos";

const EMPTY: Record<Field, string> = { username: "", nome: "", idade: "", email: "", password: "" };
type Pending = { pedido: string; email: string; ate: number };
const KEY = "marb0r0_registo";
// No telemóvel, ir ao email pode recarregar a app: o passo do código tem de estar cá à volta. A palavra-passe não se guarda.
const readPending = (): Pending | null => { try { const p = JSON.parse(window.sessionStorage.getItem(KEY) ?? "null") as Pending | null; return p && typeof p.pedido === "string" && p.ate > Date.now() ? p : null; } catch { return null; } };
const savePending = (p: Pending | null) => { try { if (p) window.sessionStorage.setItem(KEY, JSON.stringify(p)); else window.sessionStorage.removeItem(KEY); } catch { /* fica só enquanto a página estiver aberta */ } };
export const signupWaiting = (): boolean => readPending() !== null;
const VALID = 15 * 60_000, AGAIN = 60_000;

export default function CriarConta({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState(EMPTY), [pending, setPending] = useState<Pending | null>(readPending), [code, setCode] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState<[Field | null, string] | null>(null), [note, setNote] = useState("");
  const [again, setAgain] = useState(0), [now, setNow] = useState(Date.now);
  const [waiting, setWaiting] = useState(false), codes = useControls().recuperar === true;
  const codeField = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open && pending) codeField.current?.focus(); }, [open, pending]);
  const wait = Math.max(0, Math.ceil((again - now) / 1000));
  useEffect(() => { if (!wait) return; const timer = window.setTimeout(() => setNow(Date.now()), 1000); return () => window.clearTimeout(timer); }, [wait, now]);
  const hold = (next: Pending | null) => { savePending(next); setPending(next); setCode(""); setError(null); setNote(""); };
  const pause = (ms: number) => { const at = Date.now(); setNow(at); setAgain(at + ms); };

  const send = async (step: string, body: object): Promise<Record<string, unknown> | null> => {
    setBusy(true); setError(null); setNote("");
    const done = await postConta(step, body);
    setBusy(false);
    if (done.ok) return done.data;
    if (done.erro === "wait_to_resend") { pause(done.espera * 1000); return null; }
    setError([done.campo, done.texto]);
    if (done.campo) document.getElementById(`conta-${done.campo}`)?.focus();
    if (done.erro === "invalid_code") { setCode(""); codeField.current?.focus(); }
    return null;
  };
  const finish = (data: Record<string, unknown>) => {
    hold(null); setForm(EMPTY);
    if (data.espera) return setWaiting(true);
    setControls(data.controlos); onDone();
  };
  const ask = async (event: FormEvent) => {
    event.preventDefault();
    const data = await send("registo", form);
    if (!data) return;
    if (!data.pedido) return finish(data);
    hold({ pedido: String(data.pedido), email: form.email.trim(), ate: Date.now() + VALID }); setForm((f) => ({ ...f, password: "" })); pause(AGAIN);
  };
  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    const data = await send("registo-codigo", { pedido: pending?.pedido, codigo: code });
    if (data) finish(data);
  };
  const resend = async () => { if (pending && await send("registo-reenviar", { pedido: pending.pedido })) { hold({ ...pending, ate: Date.now() + VALID }); setNote("Enviámos um código novo. O anterior já não serve."); pause(AGAIN); } };
  const field = (name: Field, hint?: boolean) => ({ id: `conta-${name}`, value: form[name], "aria-invalid": error?.[0] === name, "aria-describedby": error?.[0] === name ? "conta-erro" : hint ? `conta-${name}-dica` : undefined });
  const set = (name: Field) => (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value });
  const Wrong = ({ at }: { at: Field | null }) => error && error[0] === at ? <p id="conta-erro" className="entrada-erro" role="alert">{error[1]}</p> : null;

  return (
    <Janela open={open} titleId="conta-titulo" onClose={onClose}>
      {waiting ? <div className="entrada-caixa"><h2 id="conta-titulo">Conta criada</h2><p>Falta só ser aprovada por quem gere a app.</p><p>{codes ? "Recebes um email quando puderes entrar." : "Depois entras com o teu username e a tua palavra-passe."}</p><button type="button" className="primary-btn" onClick={onClose}>Fechar</button></div> : pending ? (
        <form className="entrada-caixa" onSubmit={confirm}>
          <h2 id="conta-titulo">Confirma o teu email</h2>
          <p>Enviámos uma mensagem para <b>{pending.email}</b>. Vê também no spam.</p>
          <label htmlFor="conta-codigo">Código de 6 algarismos</label>
          <input ref={codeField} id="conta-codigo" className="entrada-codigo" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required aria-invalid={Boolean(error)} aria-describedby={error ? "conta-erro" : undefined} />
          {error && <p id="conta-erro" className="entrada-erro" role="alert">{error[1]}</p>}
          {note && <p role="status">{note}</p>}
          <button type="submit" className="primary-btn" disabled={busy || code.length !== 6}>{busy ? "A confirmar…" : "Confirmar e entrar"}</button>
          <div className="conta-opcoes">
            <button type="button" className="link-btn" disabled={busy || wait > 0} onClick={() => void resend()}>{wait > 0 ? `Novo código daqui a ${wait} s` : "Enviar um código novo"}</button>
            <button type="button" className="link-btn" disabled={busy} onClick={() => hold(null)}>Corrigir os dados</button>
          </div>
        </form>
      ) : (
        <form className="entrada-caixa" onSubmit={ask} noValidate>
          <h2 id="conta-titulo">Criar conta</h2>
          <label htmlFor="conta-username">Username</label>
          <input {...field("username")} name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={20} required onChange={set("username")} />
          <Wrong at="username" />
          <div className="conta-par">
            <div><label htmlFor="conta-nome">Nome</label><input {...field("nome")} name="name" type="text" autoComplete="name" maxLength={60} required onChange={set("nome")} /></div>
            <div><label htmlFor="conta-idade">Idade</label><input {...field("idade")} name="idade" type="text" inputMode="numeric" autoComplete="off" maxLength={3} required onChange={(e) => setForm({ ...form, idade: e.target.value.replace(/\D/g, "") })} /></div>
          </div>
          <Wrong at="nome" /><Wrong at="idade" />
          <label htmlFor="conta-email">Email</label>
          <input {...field("email")} name="email" type="email" autoComplete="email" maxLength={254} required onChange={set("email")} />
          <Wrong at="email" />
          <label htmlFor="conta-password">Palavra-passe</label>
          <CampoSenha id="conta-password" fresh pessoal={[form.username, form.nome, form.email]} value={form.password} onChange={(password) => setForm({ ...form, password })} invalid={error?.[0] === "password"} describedBy={error?.[0] === "password" ? "conta-erro" : undefined} />
          <Wrong at="password" />
          <Wrong at={null} />
          <button type="submit" className="primary-btn" disabled={busy || Object.values(form).some((v) => !v.trim())}>{busy ? codes ? "A enviar o código…" : "A criar…" : codes ? "Continuar" : "Criar conta"}</button>
          <p className="entrada-dica">Guardamos o username, o nome e o email. A idade só serve para confirmar que tens 18 anos.</p>
          <p className="entrada-dica">Ao continuares, aceitas os <Textos />.</p>
        </form>
      )}
    </Janela>
  );
}
