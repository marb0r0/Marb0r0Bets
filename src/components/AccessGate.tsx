import { useEffect, useRef, useState, type FormEvent } from "react";
import { periodOf, type CountFile } from "../lib/contagem";
import { setControls, useControls } from "../lib/controlos";
import { fetchCounts } from "../lib/dados-client";
import { lisbonDay } from "../lib/hora";
import type { Role } from "../lib/role";
import Anel from "./Anel";
import { BrandName, BrandSymbol } from "./Brand";
import CampoSenha from "./CampoSenha";
import CriarConta, { signupWaiting } from "./CriarConta";
import FundoDesportos from "./FundoDesportos";
import RecuperarSenha from "./RecuperarSenha";
import Textos from "./Textos";

type Props = { status: "checking" | "locked" | "unconfigured"; /** Porque é que a sessão acabou, quando não foi a pessoa a sair. */ note?: string; onAuthenticated: (role: Role) => void };

const ERRORS: Record<string, string> = {
  invalid_credentials: "Palavra-passe errada. Confirma e tenta outra vez.",
  invalid_account: "O username ou a palavra-passe não estão certos. Confirma e tenta outra vez.",
  account_pending: "A tua conta ainda espera aprovação. Tenta outra vez mais tarde.",
  account_off: "A tua conta está desligada. Fala com quem ta deu.",
  account_required: "A palavra-passe comum já não serve. Entra com o username da tua conta, ou cria uma.",
  invalid_code: "Esse código não serve. Espera pelo próximo e escreve-o aqui.",
  users_closed: "A entrada dos utilizadores está fechada por agora. Tenta mais tarde.",
  user_login_not_configured: "A entrada dos utilizadores ainda não foi ligada.",
  second_step_invalid: "A chave do segundo passo está mal escrita na Vercel (APP_ADMIN_TOTP_SECRET). Corrige-a e volta a publicar.",
  auth_not_configured: "A entrada ainda não está pronta no servidor. Faltam as variáveis indicadas no README.",
};
const errorText = (code: string, status: number, wait: number): string => ERRORS[code]
  ?? (status === 429 ? `Demasiadas tentativas. Tenta outra vez daqui a ${Math.max(1, Math.ceil(wait / 60))} min.`
    : status === 403 ? "O pedido foi recusado por segurança. Atualiza a página e tenta outra vez."
      : "A entrada não está a responder. Tenta outra vez daqui a pouco.");

/** O lado verde da entrada: a marca e a percentagem de apostas certas. */
function Registo() {
  const [file, setFile] = useState<CountFile | null>(null);
  useEffect(() => { let on = true; void fetchCounts().then((f) => { if (on) setFile(f); }).catch(() => undefined); return () => { on = false; }; }, []);
  const all = periodOf(file, "sempre", "sempre", "tudo", lisbonDay(Date.now())), decided = all.won + all.lost;
  return (
    <aside className="entrada-registo">
      <FundoDesportos />
      <div className="entrada-marca"><BrandSymbol size={40} /><BrandName /></div>
      {decided > 0 && <div className="entrada-acerto"><Anel value={all.won / decided} size={184} real label={`${Math.round((all.won / decided) * 100)}%`} /><span>das apostas certas até hoje</span></div>}
      <p className="entrada-nota">São estimativas, nunca garantias.</p>
    </aside>
  );
}

export default function AccessGate({ status, note, onAuthenticated }: Props) {
  const [nome, setNome] = useState(""), [password, setPassword] = useState(""), [code, setCode] = useState(""), [step, setStep] = useState<"senha" | "codigo">("senha");
  const [keep, setKeep] = useState(true), [help, setHelp] = useState(false), [signup, setSignup] = useState<boolean | null>(() => signupWaiting() || null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const controls = useControls(), shared = controls.geral === true, canSign = controls.registo === true;
  const codeField = useRef<HTMLInputElement>(null);
  useEffect(() => { if (step === "codigo") codeField.current?.focus(); }, [step]);
  const restart = () => { setStep("senha"); setPassword(""); setCode(""); setError(""); };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password, ...(nome.trim() ? { nome: nome.trim() } : {}), manter: keep, ...(step === "codigo" ? { codigo: code } : {}) }) });
      const data = (await response.json().catch(() => ({}))) as { error?: string; retryAfter?: number; role?: string; controlos?: unknown };
      if (response.ok) { setPassword(""); setCode(""); setControls(data.controlos); return onAuthenticated(data.role === "user" ? "user" : "admin"); }
      if (data.error === "code_required") return setStep("codigo");
      if (data.error === "invalid_code") { setCode(""); codeField.current?.focus(); }
      setError(errorText(data.error ?? "", response.status, Number(data.retryAfter) || 0));
    } catch { setError("Sem ligação ao servidor. Confirma a internet e tenta outra vez."); } finally { setBusy(false); }
  };

  return (
    <main className="entrada">
      <Registo />
      <section className="entrada-lado">
        {status === "checking" ? <p className="entrada-espera" role="status">A confirmar a tua sessão…</p> : status === "unconfigured" ? (
          <div className="entrada-caixa"><h1>A app ainda não está pronta</h1><p>{ERRORS.auth_not_configured} Se já as puseste, a base de dados pode estar parada.</p><button type="button" className="secondary-btn" onClick={() => window.location.reload()}>Tentar outra vez</button></div>
        ) : (
          <form className="entrada-caixa" onSubmit={submit}>
            <h1>{step === "codigo" ? "Escreve o código" : "Entrar"}</h1>
            {note && step === "senha" && !error && <p className="entrada-aviso" role="status">{note}</p>}
            {step === "senha" ? <>
              <label htmlFor="entrada-nome">Username ou email</label>
              <input id="entrada-nome" name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={nome} onChange={(e) => setNome(e.target.value)} required={!shared} maxLength={254} aria-describedby={shared ? "entrada-nome-dica" : undefined} />
              {shared && <p id="entrada-nome-dica" className="entrada-dica">Entras com a palavra-passe comum? Deixa este campo vazio.</p>}
              <label htmlFor="entrada-senha">Palavra-passe</label>
              <CampoSenha id="entrada-senha" value={password} onChange={setPassword} invalid={Boolean(error)} describedBy={error ? "entrada-erro" : undefined} />
              <label className="entrada-manter"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Continuar ligado durante 7 dias</label>
            </> : <>
              <label htmlFor="entrada-codigo">Código de 6 algarismos da tua app de códigos</label>
              <input ref={codeField} id="entrada-codigo" className="entrada-codigo" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} required aria-invalid={Boolean(error)} aria-describedby={error ? "entrada-erro" : undefined} />
            </>}
            {error && <p id="entrada-erro" className="entrada-erro" role="alert">{error}</p>}
            <button className="primary-btn" type="submit" disabled={busy || !password || (step === "codigo" && code.length !== 6)}>{busy ? "A entrar…" : "Entrar"}</button>
            {step === "codigo" ? <button type="button" className="link-btn entrada-troca" disabled={busy} onClick={restart}>Voltar atrás</button> : <>
              {controls.recuperar && <button type="button" className="link-btn entrada-troca" onClick={() => setHelp(true)}>Esqueci-me da palavra-passe</button>}
              {!controls.recuperar && canSign && <p className="entrada-dica">Esqueceste-te da palavra-passe? Pede uma nova a quem gere a app.</p>}
              {canSign && <p className="entrada-criar">Ainda não tens conta? <button type="button" className="link-btn" onClick={() => setSignup(true)}>Criar conta</button></p>}
            </>}
          </form>
        )}
        {status === "locked" && signup !== null && <CriarConta open={signup && canSign} onClose={() => setSignup(false)} onDone={() => onAuthenticated("user")} />}
        {help && <RecuperarSenha onClose={() => setHelp(false)} onDone={() => onAuthenticated("user")} />}
        <p className="entrada-pe">Só para maiores de 18 anos. Joga com moderação. Ajuda gratuita: <a href="tel:1414">Linha Vida 1414</a>. <Textos />.</p>
      </section>
    </main>
  );
}
