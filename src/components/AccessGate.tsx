import { useState, type FormEvent } from "react";
import { Activity, LockKeyhole } from "lucide-react";

type Props = {
  status: "checking" | "locked" | "unconfigured";
  onAuthenticated: () => void;
};

export default function AccessGate({ status, onAuthenticated }: Props) {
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
        body: JSON.stringify({ password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(response.status === 503
          ? "A autenticação ainda não está configurada no servidor."
          : "Palavra-passe incorreta. Tenta novamente.");
        return;
      }
      setPassword("");
      onAuthenticated();
    } catch {
      setError("Não foi possível contactar o servidor.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="access-gate">
      <section className="access-card">
        <div className="access-brand"><Activity size={22} /><span>MARB0R0<strong>BETS</strong></span></div>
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
            <h1>Área privada</h1>
            <p className="access-muted">Introduz a palavra-passe para aceder ao teu espaço de análise e aos dados guardados.</p>
            <form className="access-form" onSubmit={submit}>
              <label htmlFor="workspace-password">Palavra-passe</label>
              <input id="workspace-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={256} />
              {error && <p className="access-error" role="alert">{error}</p>}
              <button className="primary-btn" type="submit" disabled={busy || !password}>{busy ? "A validar…" : "Entrar"}</button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
