import { AlertCircle, Clock, Inbox, Loader2, Settings2 } from "lucide-react";

export function LoadingState({ label = "A carregar dados…" }: { label?: string }) {
  return (
    <div className="card" role="status" aria-live="polite" style={{ padding: "20px", display: "flex", alignItems: "center", gap: "10px" }}>
      <Loader2 size={18} style={{ animation: "spin 1s linear infinite", flexShrink: 0 }} />
      <span className="muted">{label}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="card" role="status" style={{ padding: "24px", textAlign: "center" }}>
      <Inbox size={22} style={{ opacity: 0.7, margin: "0 auto 8px" }} />
      <strong style={{ display: "block" }}>{title}</strong>
      <p className="muted" style={{ margin: "6px auto 0", maxWidth: "44ch", fontSize: "0.88rem" }}>
        {description}
      </p>
      {actionLabel && onAction && (
        <button type="button" className="btn btn-sm" style={{ marginTop: "12px" }} onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ErrorState({
  title = "Não foi possível carregar este painel",
  description,
  onRetry,
}: {
  title?: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <div className="card" role="alert" style={{ padding: "18px", borderColor: "var(--negative, #ef4444)" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
        <AlertCircle size={18} style={{ color: "var(--negative, #ef4444)", flexShrink: 0, marginTop: "2px" }} />
        <div>
          <strong>{title}</strong>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.86rem" }}>
            {description}
          </p>
          {onRetry && (
            <button type="button" className="btn btn-sm" style={{ marginTop: "10px" }} onClick={onRetry}>
              Tentar novamente
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function StaleBanner({
  ageLabel,
  nextRetrySec,
}: {
  ageLabel: string;
  nextRetrySec?: number;
}) {
  return (
    <div
      className="card"
      role="status"
      style={{
        padding: "10px 14px",
        borderColor: "var(--warning, #d97706)",
        display: "flex",
        alignItems: "center",
        gap: "8px",
        fontSize: "0.84rem",
      }}
    >
      <Clock size={16} style={{ color: "var(--warning, #d97706)", flexShrink: 0 }} />
      <span>
        Dados atrasados ({ageLabel}). A mostrar a última resposta válida sem a tratar como atual.
        {typeof nextRetrySec === "number" && nextRetrySec > 0
          ? ` Próxima tentativa em ${nextRetrySec}s.`
          : ""}
      </span>
    </div>
  );
}

export function UnconfiguredState({
  title = "Configuração em falta",
  description,
}: {
  title?: string;
  description: string;
}) {
  return (
    <div className="card" role="status" style={{ padding: "20px", display: "flex", alignItems: "flex-start", gap: "10px" }}>
      <Settings2 size={18} style={{ opacity: 0.75, flexShrink: 0, marginTop: "2px" }} />
      <div>
        <strong>{title}</strong>
        <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.86rem" }}>
          {description}
        </p>
      </div>
    </div>
  );
}
