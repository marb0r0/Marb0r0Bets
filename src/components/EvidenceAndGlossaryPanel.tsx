import { useMemo, useState } from "react";
import { AlertTriangle, BookOpen, Download, ShieldCheck } from "lucide-react";
import type { DailyAgentPredictionRecord } from "../lib/agent-learning";
import {
  buildVersionedAuditExportCsv,
  buildVersionedAuditExportJson,
} from "../lib/audit-export";
import {
  METRIC_GLOSSARY,
  adaptDailyRecordsForAuditExport,
  buildEvidenceSnapshot,
  type ClosingLineLookupItem,
} from "../lib/evidence-summary";
import { buildAbstentionReport } from "../lib/abstention-report";
import { EmptyState } from "./StateViews";
import ResponsibleGamingFooter from "./ResponsibleGamingFooter";

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function EvidenceAndGlossaryPanel({
  auditRecords,
  closingLines = {},
}: {
  auditRecords: DailyAgentPredictionRecord[];
  closingLines?: Record<string, ClosingLineLookupItem>;
}) {
  const [glossaryOpen, setGlossaryOpen] = useState(true);
  const snapshot = useMemo(
    () => buildEvidenceSnapshot(auditRecords, closingLines, { windowDays: 30 }),
    [auditRecords, closingLines]
  );
  const abstention = useMemo(
    () => buildAbstentionReport(auditRecords),
    [auditRecords]
  );

  const handleExportJson = () => {
    const adapted = adaptDailyRecordsForAuditExport(auditRecords);
    const payload = buildVersionedAuditExportJson(adapted, { modelVersion: "marb0ro-v1" });
    triggerDownload(
      `marb0ro-audit-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      "application/json;charset=utf-8"
    );
  };

  const handleExportCsv = () => {
    const adapted = adaptDailyRecordsForAuditExport(auditRecords);
    const csv = buildVersionedAuditExportCsv(adapted);
    triggerDownload(
      `marb0ro-audit-${new Date().toISOString().slice(0, 10)}.csv`,
      csv,
      "text/csv;charset=utf-8"
    );
  };

  return (
    <div className="stack-lg">
      <div
        className="card"
        style={{
          borderColor: snapshot.observationMode ? "var(--warning, #d97706)" : "var(--positive, #10b981)",
          padding: "16px",
        }}
      >
        <div className="row-between" style={{ gap: "12px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {snapshot.observationMode ? (
              <AlertTriangle size={20} style={{ color: "var(--warning, #d97706)", flexShrink: 0 }} />
            ) : (
              <ShieldCheck size={20} style={{ color: "var(--positive, #10b981)", flexShrink: 0 }} />
            )}
            <div>
              <strong>
                {snapshot.observationMode
                  ? "Modo só observação ativo (rolling 30d)"
                  : "Prova estatística rolling 30d validada"}
              </strong>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.86rem" }}>
                {snapshot.observationMode
                  ? snapshot.observationReasons.join(" ")
                  : `${snapshot.settledInWindow} resolvidos nos últimos ${snapshot.windowDays}d com cobertura de fecho de ${snapshot.clvRolling.coveragePct.toFixed(1)}%.`}
              </p>
            </div>
          </div>

          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" className="btn btn-sm" onClick={handleExportJson} disabled={!auditRecords.length}>
              <Download size={14} /> JSON v1.0
            </button>
            <button type="button" className="btn btn-sm" onClick={handleExportCsv} disabled={!auditRecords.length}>
              <Download size={14} /> CSV auditável
            </button>
          </div>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="card" style={{ padding: "14px" }}>
          <span className="muted" style={{ fontSize: "0.8rem" }}>CLV médio (30d)</span>
          <div className="mono-num" style={{ fontSize: "1.35rem", fontWeight: 700, marginTop: "4px" }}>
            {snapshot.clvRolling.avgClv === null
              ? "Sem linha de fecho"
              : `${snapshot.clvRolling.avgClv > 0 ? "+" : ""}${(snapshot.clvRolling.avgClv * 100).toFixed(2)}%`}
          </div>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            Zeros exatos: {snapshot.clvRolling.exactZeroCount} · Em falta: {snapshot.clvRolling.missingClosingCount}
          </span>
        </div>

        <div className="card" style={{ padding: "14px" }}>
          <span className="muted" style={{ fontSize: "0.8rem" }}>Cobertura de fecho</span>
          <div className="mono-num" style={{ fontSize: "1.35rem", fontWeight: 700, marginTop: "4px" }}>
            {snapshot.clvRolling.coveragePct.toFixed(1)}%
          </div>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            Meta operacional: ≥95,0% ({snapshot.clvRolling.capturedCount}/{snapshot.settledInWindow})
          </span>
        </div>

        <div className="card" style={{ padding: "14px" }}>
          <span className="muted" style={{ fontSize: "0.8rem" }}>Brier / Log Loss (30d)</span>
          <div className="mono-num" style={{ fontSize: "1.35rem", fontWeight: 700, marginTop: "4px" }}>
            {snapshot.overallBrier === null ? "—" : snapshot.overallBrier.toFixed(3)}{" "}
            <span className="muted" style={{ fontSize: "0.9rem", fontWeight: 400 }}>
              / {snapshot.overallLogLoss === null ? "—" : snapshot.overallLogLoss.toFixed(3)}
            </span>
          </div>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            Acerto: {snapshot.overallHitRate === null ? "—" : `${(snapshot.overallHitRate * 100).toFixed(1)}%`}
          </span>
        </div>

        <div className="card" style={{ padding: "14px" }}>
          <span className="muted" style={{ fontSize: "0.8rem" }}>Combinações suspensas</span>
          <div className="mono-num" style={{ fontSize: "1.35rem", fontWeight: 700, marginTop: "4px" }}>
            {snapshot.suspendedSlicesCount}
          </div>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            De {snapshot.slices.length} ligas/mercados ativos na janela
          </span>
        </div>
      </div>

      <div className="card" style={{ padding: "16px" }}>
        <h3 style={{ margin: "0 0 8px", fontSize: "1rem" }}>
          Porque não há pick hoje (abstenções agregadas)
        </h3>
        <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.86rem" }}>
          {abstention.summaryText}
        </p>
        {abstention.reasons.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {abstention.reasons.map((item) => (
              <span key={item.code} className="badge mono-num">
                {item.label}: {item.count} ({item.pct.toFixed(0)}%)
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="card" style={{ padding: "16px" }}>
        <h3 style={{ margin: "0 0 10px", fontSize: "1rem" }}>
          Evidência walk-forward por liga e mercado (30d)
        </h3>
        {!snapshot.slices.length ? (
          <EmptyState
            title="Sem amostra resolvida nos últimos 30 dias"
            description="Quando os prognósticos pré-jogo forem liquidados, esta tabela apresenta Brier, Log Loss, intervalos de confiança de 95% e eventuais suspensões automáticas."
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Liga</th>
                  <th>Mercado</th>
                  <th>n</th>
                  <th>Acerto (IC 95%)</th>
                  <th>Brier</th>
                  <th>Log Loss</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.slices.map((slice) => (
                  <tr key={slice.key}>
                    <td>{slice.league}</td>
                    <td>{slice.market}</td>
                    <td className="mono-num">{slice.settledCount}</td>
                    <td className="mono-num">
                      {(slice.hitRate * 100).toFixed(1)}%{" "}
                      <span className="muted">
                        [{(slice.hitRateCiLow * 100).toFixed(0)}–{(slice.hitRateCiHigh * 100).toFixed(0)}%]
                      </span>
                    </td>
                    <td className="mono-num">{slice.brier.toFixed(3)}</td>
                    <td className="mono-num">{slice.logLoss.toFixed(3)}</td>
                    <td>
                      {slice.suspended ? (
                        <span className="badge" title={slice.suspendReason ?? undefined}>
                          Suspensa
                        </span>
                      ) : slice.settledCount >= 20 ? (
                        <span className="badge">Ativa</span>
                      ) : (
                        <span className="muted">Amostra curta</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ padding: "16px" }}>
        <div className="row-between" style={{ gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <BookOpen size={18} />
            <h3 style={{ margin: 0, fontSize: "1rem" }}>Glossário rápido de métricas e risco</h3>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setGlossaryOpen((v) => !v)}
          >
            {glossaryOpen ? "Ocultar" : "Mostrar"}
          </button>
        </div>
        {glossaryOpen && (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "12px",
              marginTop: "12px",
            }}
          >
            {METRIC_GLOSSARY.map((item) => (
              <div
                key={item.term}
                style={{
                  padding: "12px",
                  borderRadius: "10px",
                  border: "1px solid var(--line, rgba(255,255,255,0.08))",
                }}
              >
                <strong style={{ display: "block", fontSize: "0.92rem" }}>{item.term}</strong>
                <span className="muted" style={{ display: "block", fontSize: "0.8rem", marginTop: "2px" }}>
                  {item.short}
                </span>
                {item.formula && (
                  <div
                    className="mono-num"
                    style={{ fontSize: "0.75rem", marginTop: "6px", opacity: 0.9 }}
                  >
                    {item.formula}
                  </div>
                )}
                <p style={{ margin: "6px 0 0", fontSize: "0.82rem", lineHeight: 1.45 }}>
                  {item.explanation}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      <ResponsibleGamingFooter />
    </div>
  );
}
