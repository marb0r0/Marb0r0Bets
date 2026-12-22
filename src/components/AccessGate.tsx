import type { Role } from "../lib/role";
import { BrandName, BrandSymbol } from "./Brand";
import { useState, type FormEvent } from "react";
import { Activity, LockKeyhole } from "lucide-react";

type Props = {
  status: "checking" | "locked" | "unconfigured";
  onAuthenticated: (role: Role) => void;
};

export default function AccessGate({ status, onAuthenticated }: Props) {
  const [role, setRole] = useState<Role>("user");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, role }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const errCode = typeof data?.error === "string" ? data.error : "";
        if (errCode === "login_temporarily_unavailable") {
          setError("O serviço de login está temporariamente indisponível. Tenta novamente dentro de instantes.");
        } else if (errCode === "user_login_not_configured") {
          setError("O acesso dos utilizadores ainda não foi ativado.");
        } else if (response.status === 503 || errCode === "auth_not_configured") {
          setError("A autenticação ainda não está configurada no servidor (verifica APP_ACCESS_PASSWORD, APP_SESSION_SECRET e DATABASE_URL).");
        } else if (response.status === 429 || errCode === "too_many_login_attempts") {
          const secs = Number(data?.retryAfter) || 0;
          setError(
            secs > 0
              ? `Demasiadas tentativas. Tenta novamente em ${Math.ceil(secs / 60)} min.`
              : "Demasiadas tentativas. Tenta novamente mais tarde."
          );
        } else if (response.status === 403) {
          setError("Pedido bloqueado pela validação de origem. Atualiza a página e tenta novamente.");
        } else {
          setError("Palavra-passe incorreta. Tenta novamente.");
        }
        return;
      }
      setPassword("");
      onAuthenticated(data.role === "user" ? "user" : "admin");
    } catch {
      setError("Não foi possível contactar o servidor.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="access-gate">
      <section className="access-card">
        <div className="access-brand"><BrandSymbol size={44} /><BrandName /></div>
        {status === "checking" ? (
          <p className="access-muted">A verificar sessão segura…</p>
        ) : status === "unconfigured" ? (
          <>
            <div className="access-icon"><LockKeyhole size={22} /></div>
            <h1>Configuração necessária</h1>
            <p className="access-muted">A autenticação ou a base de dados ainda não está configurada no servidor. Define as variáveis de ambiente indicadas na documentação e volta a publicar a aplicação.</p>
          </>
        ) : (
          <>
            <div className="access-icon"><LockKeyhole size={22} /></div>
            <h1>Entrar</h1>
            <div className="segmented-tabs access-roles" role="tablist" aria-label="Tipo de acesso">
              {(["user", "admin"] as const).map((item) => (
                <button key={item} type="button" role="tab" aria-selected={role === item} className={role === item ? "active" : ""} disabled={busy} onClick={() => { setRole(item); setPassword(""); setError(""); }}>
                  {item === "user" ? "Utilizador" : "Administrador"}
                </button>
              ))}
            </div>
            <p className="access-muted">{role === "user" ? "Jogos, prognósticos e o teu boletim." : "Gestão da app, bot do Telegram, IA e análise avançada."}</p>
            <form className="access-form" onSubmit={submit}>
              <input type="text" name="username" autoComplete="username" value={role === "user" ? "utilizador" : "admin"} readOnly hidden />
              <label htmlFor="workspace-password">Palavra-passe</label>
              <input id="workspace-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={256} />
              {error && <p className="access-error" role="alert">{error}</p>}
              <button className="primary-btn" type="submit" disabled={busy || !password}>{busy ? "A validar…" : "Entrar"}</button>
            </form>
            {role === "user" && <p className="access-help">+18. Joga com moderação. Apoio gratuito: <a href="tel:1414">Linha Vida 1414</a></p>}
          </>
        )}
      </section>
    </main>
  );
}
