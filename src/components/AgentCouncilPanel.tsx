import { AlertTriangle, CheckCircle2, Compass, ShieldCheck, XCircle } from "lucide-react";
import type { SuperiorAgentSynthesis } from "../lib/agent-intelligence";
import { pct } from "../types";

export default function AgentCouncilPanel({
  synthesis,
}: {
  synthesis: SuperiorAgentSynthesis;
}) {
  const { credibilityInterval } = synthesis;
  const tierClass =
    synthesis.convictionTier === "A+" || synthesis.convictionTier === "A"
      ? "tier-elite"
      : synthesis.convictionTier === "B"
        ? "tier-tactical"
        : synthesis.convictionTier === "C"
          ? "tier-watch"
          : "tier-abstain";

  const bandLeftPct = Math.max(0, Math.min(100, credibilityInterval.lowProb * 100));
  const bandWidthPct = Math.max(
    2,
    Math.min(100 - bandLeftPct, (credibilityInterval.highProb - credibilityInterval.lowProb) * 100)
  );
  const centerLeftPct = Math.max(0, Math.min(100, credibilityInterval.centerProb * 100));
  const certaintyClass =
    synthesis.certaintyVerdict === "Alta Certeza"
      ? "text-positive"
      : synthesis.certaintyVerdict === "Certeza Moderada"
        ? "text-info"
        : "text-warning";

  return (
    <section className="agent-council-hero" aria-label="Síntese Superior do Conselho de Agentes">
      <div className="council-top-row">
        <div className="council-tier-block">
          <div className={`council-tier-mark mono-num ${tierClass}`}>
            {synthesis.convictionTier}
          </div>
          <div className="council-tier-copy">
            <span className="eyebrow">
              {synthesis.mode === "live" ? "Conselho Hierárquico ao Vivo" : "Conselho Hierárquico Pré-Jogo"}
            </span>
            <strong>
              {synthesis.convictionLabel}{" "}
              <span className="mono-num">({synthesis.convictionScore}/100)</span>
            </strong>
            <div className="council-meta-line mono-num">
              <span>Direção: {synthesis.topOutcome ?? "Sem consenso"}</span>
              <span aria-hidden="true">·</span>
              <span>Consenso: {synthesis.consensusPct.toFixed(1)}%</span>
              <span aria-hidden="true">·</span>
              <span>Entropia: {synthesis.shannonEntropy.toFixed(2)}</span>
              <span aria-hidden="true">·</span>
              <span>Polarização: {synthesis.polarizationIndex}%</span>
            </div>
          </div>
        </div>

        <div className="council-credibility-box">
          <div className="council-cred-head">
            <span>
              <Compass size={13} /> Banda Crível ({credibilityInterval.outcome})
            </span>
            <strong className="mono-num">
              {pct(credibilityInterval.centerProb)} [{pct(credibilityInterval.lowProb)} –{" "}
              {pct(credibilityInterval.highProb)}]
            </strong>
          </div>
          <div className="credibility-track" aria-hidden="true">
            <div
              className="credibility-band"
              style={{ left: `${bandLeftPct.toFixed(1)}%`, width: `${bandWidthPct.toFixed(1)}%` }}
            />
            <div
              className="credibility-center-pin"
              style={{ left: `${centerLeftPct.toFixed(1)}%` }}
            />
          </div>
          <div className="council-cred-foot mono-num">
            <span>Piso ≥{pct(synthesis.certaintyFloorProb)}</span>
            <span aria-hidden="true">·</span>
            <span>Margem ±{credibilityInterval.halfWidthPp.toFixed(1)} p.p.</span>
            <span aria-hidden="true">·</span>
            <span>{credibilityInterval.sampleLabel}</span>
          </div>
        </div>
      </div>

      <div className="certainty-gates-panel">
        <div className="certainty-gates-head">
          <strong className={certaintyClass}>
            {synthesis.certaintyVerdict} · {synthesis.certaintyGatesPassed}/{synthesis.certaintyGatesTotal} Portões de Certeza
          </strong>
          <span className="muted-inline mono-num">
            Piso conservador: ≥ {pct(synthesis.certaintyFloorProb)} em {credibilityInterval.outcome}
          </span>
        </div>
        <div className="certainty-gates-grid">
          {synthesis.certaintyChecks.map((check) => (
            <div
              key={check.id}
              className={check.passed ? "certainty-gate-cell is-pass" : "certainty-gate-cell is-miss"}
            >
              <div className="certainty-gate-top">
                {check.passed ? (
                  <CheckCircle2 size={13} className="text-positive" />
                ) : (
                  <XCircle size={13} className="text-warning" />
                )}
                <span>{check.label}</span>
              </div>
              <small className="mono-num">{check.detail}</small>
            </div>
          ))}
        </div>
      </div>

      <div className="thesis-vs-devil">
        <div className="dialectic-col">
          <div className="dialectic-head text-positive">
            <ShieldCheck size={14} />
            <strong>Tese Dominante</strong>
          </div>
          <p>{synthesis.dominantThesis}</p>
        </div>
        <div className="dialectic-col">
          <div className="dialectic-head text-warning">
            <AlertTriangle size={14} />
            <strong>Contra-Tese (Advogado do Diabo)</strong>
          </div>
          <p>{synthesis.devilsAdvocate}</p>
        </div>
      </div>

      <div className="pillar-grid">
        {synthesis.pillars.map((pillar) => {
          const scoreCls =
            pillar.score >= 74
              ? "text-positive"
              : pillar.score >= 54
                ? "text-info"
                : "text-warning";
          return (
            <div className="pillar-cell" key={pillar.id}>
              <div className="pillar-cell-head">
                <span className="pillar-label">{pillar.label}</span>
                <strong className={`mono-num ${scoreCls}`}>{pillar.score}/100</strong>
              </div>
              <div className="pillar-bar-track" aria-hidden="true">
                <div className="pillar-bar-fill" style={{ width: `${pillar.score}%` }} />
              </div>
              <div className="pillar-cell-foot">
                <span className="mono-num">
                  Líder: {pillar.voteLeader} · {pillar.activeCount} ag.
                </span>
                <span>{pillar.summary}</span>
              </div>
            </div>
          );
        })}
      </div>

      {synthesis.familyCouncil.length > 0 && (
        <div className="family-council-strip">
          <span className="family-council-title">Votação por Família:</span>
          <div className="family-council-items mono-num">
            {synthesis.familyCouncil.map((fc) => (
              <span className="family-council-item" key={fc.family}>
                <b>{fc.family}</b> → {fc.topVote} ({fc.alignmentPct}% · {fc.decisive}/{fc.total})
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
