import { Eye, EyeOff, ShieldAlert } from "lucide-react";

export default function ResponsibleGamingFooter({
  privacyMasked = false,
  onTogglePrivacyMask,
}: {
  privacyMasked?: boolean;
  onTogglePrivacyMask?: () => void;
}) {
  return (
    <footer
      className="card"
      aria-label="Aviso de jogo responsável"
      style={{
        padding: "12px 16px",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "10px",
        fontSize: "0.8rem",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", maxWidth: "74ch" }}>
        <ShieldAlert size={16} style={{ opacity: 0.8, flexShrink: 0, marginTop: "2px" }} />
        <p className="muted" style={{ margin: 0, lineHeight: 1.45 }}>
          Ferramenta de análise estatística — não garante retornos nem substitui gestão responsável.
          Distinga sempre simulação de aposta com dinheiro real. Apoio em Portugal:{" "}
          <strong>Linha Vida 1414</strong> · <strong>SRIJ (srij.turismodeportugal.pt)</strong>.
        </p>
      </div>
      {onTogglePrivacyMask && (
        <button type="button" className="btn btn-sm" onClick={onTogglePrivacyMask}>
          {privacyMasked ? <Eye size={14} /> : <EyeOff size={14} />}
          {privacyMasked ? "Mostrar valores" : "Ocultar valores"}
        </button>
      )}
    </footer>
  );
}
