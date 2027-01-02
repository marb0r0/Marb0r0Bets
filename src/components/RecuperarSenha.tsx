import { useEffect, useRef, useState, type FormEvent } from "react";
import { setControls } from "../lib/controlos";
import { postConta } from "../lib/conta-client";
import { isStrong } from "../lib/senha-forte";
import CampoSenha from "./CampoSenha";
import Janela from "./Janela";

/** Esqueceu-se da palavra-passe: pede o email, e depois o código e a palavra-passe nova. */
export default function RecuperarSenha({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [email, setEmail] = useState(""), [pedido, setPedido] = useState(""), [code, setCode] = useState(""), [password, setPassword] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [waiting, setWaiting] = useState(false);
  const codeField = useRef<HTMLInputElement>(null);
  useEffect(() => { if (pedido) codeField.current?.focus(); }, [pedido]);
  const send = async (step: string, body: object) => { setBusy(true); setError(""); const done = await postConta(step, body); setBusy(false); if (!done.ok) setError(done.texto); return done; };
  const ask = async (event: FormEvent) => { event.preventDefault(); const done = await send("senha", { email }); if (done.ok) { setPedido(String(done.data.pedido)); setCode(""); } };
  const change = async (event: FormEvent) => {
    event.preventDefault();
    const done = await send("senha-codigo", { pedido, codigo: code, password });
    if (!done.ok) return;
    if (done.data.espera) return setWaiting(true);
    setControls(done.data.controlos); onDone();
  };
  return (
    <Janela open titleId="senha-titulo" onClose={onClose}>
      {waiting ? <div className="entrada-caixa"><h2 id="senha-titulo">Palavra-passe mudada</h2><p>A tua conta ainda espera aprovação. Recebes um email quando puderes entrar.</p><button type="button" className="primary-btn" onClick={onClose}>Fechar</button></div>
        : pedido ? (
          <form className="entrada-caixa" onSubmit={change}>
            <h2 id="senha-titulo">Escolhe outra palavra-passe</h2>
            <p>Se <b>{email.trim()}</b> tiver conta, o código já vai a caminho. Vê também no spam.</p>
            <label htmlFor="senha-codigo">Código de 6 algarismos</label>
            <input ref={codeField} id="senha-codigo" className="entrada-codigo" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required />
            <label htmlFor="senha-nova">Palavra-passe nova</label>
            <CampoSenha id="senha-nova" fresh pessoal={[email]} value={password} onChange={setPassword} describedBy={error ? "senha-erro" : "senha-dica"} />
            <p id="senha-dica" className="entrada-dica">Sais dos outros aparelhos onde tens a conta aberta.</p>
            {error && <p id="senha-erro" className="entrada-erro" role="alert">{error}</p>}
            <button type="submit" className="primary-btn" disabled={busy || code.length !== 6 || !isStrong(password, [email])}>{busy ? "A guardar…" : "Guardar e entrar"}</button>
            <div className="conta-opcoes"><button type="button" className="link-btn" disabled={busy} onClick={() => { setPedido(""); setError(""); }}>Usar outro email</button></div>
          </form>
        ) : (
          <form className="entrada-caixa" onSubmit={ask} noValidate>
            <h2 id="senha-titulo">Recuperar a palavra-passe</h2>
            <p>Escreve o email da tua conta. Enviamos-te um código para escolheres outra.</p>
            <label htmlFor="senha-email">Email</label>
            <input id="senha-email" name="email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} required aria-invalid={Boolean(error)} aria-describedby={error ? "senha-erro" : undefined} />
            {error && <p id="senha-erro" className="entrada-erro" role="alert">{error}</p>}
            <button type="submit" className="primary-btn" disabled={busy || !email.trim()}>{busy ? "A enviar…" : "Enviar o código"}</button>
            <p className="entrada-dica">A tua conta não tem email? Pede uma palavra-passe nova a quem gere a app.</p>
          </form>
        )}
    </Janela>
  );
}
