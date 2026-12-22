import { isAdmin } from "../lib/role";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowRight, Calculator, Check, Copy, ShieldCheck, Ticket, Trash2, Wallet, X } from "lucide-react";
import {
  getExposureStatus,
} from "../lib/bankroll";
import { placeTipStakeOnServer } from "../lib/bankroll-remote";
import { simulatePortfolioDrawdown } from "../lib/evolution-agents";
import type { MatchView } from "../lib/football";
import { buildBetSlipAiContext } from "../lib/ai-copilot";
import { evaluateParlaySlip, formatSlipAuditText } from "../lib/parlay-engine";
import { optimizeSimultaneousPortfolio } from "../lib/portfolio-optimizer";
import { addTipEntry } from "../lib/tip-journal";
import { computeStakePct, gradeOpportunity, TIPSTER_STRICT } from "../lib/tipster-engine";
import { MODEL_EVIDENCE } from "../lib/model-evidence";
import AICopilotCard from "./AICopilotCard";
import type { Page, SlipPick } from "../types";

type SlipProps = {
  picks: SlipPick[];
  setPicks: (v: SlipPick[] | ((p: SlipPick[]) => SlipPick[])) => void;
  stake: number;
  setStake: (v: number) => void;
  matches?: MatchView[];
  onExploreMatches: () => void;
  onStateMutated?: () => void;
};

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });

function extractSideKey(pick: SlipPick): "1" | "X" | "2" | null {
  const head = pick.market.trim().charAt(0).toUpperCase();
  if (head === "1" || head === "X" || head === "2") return head;
  if (pick.id.endsWith(":1")) return "1";
  if (pick.id.endsWith(":X")) return "X";
  if (pick.id.endsWith(":2")) return "2";
  return null;
}

function SlipOddInput({
  pick,
  onCommit,
}: {
  pick: SlipPick;
  onCommit: (nextOdd: number) => void;
}) {
  const [draft, setDraft] = useState(() => pick.odds.toFixed(2));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(pick.odds.toFixed(2));
    }
  }, [pick.odds, focused]);

  const commitDraft = (raw: string) => {
    const parsed = Number(raw.replace(",", "."));
    if (Number.isFinite(parsed) && parsed >= 1.01 && parsed <= 500) {
      onCommit(Number(parsed.toFixed(2)));
      return true;
    }
    return false;
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      className="slip-odd-input mono-num"
      aria-label={`Odd para ${pick.market}`}
      title="Clica para ajustar à odd real da tua casa de apostas"
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const val = e.target.value;
        setDraft(val);
        const parsed = Number(val.replace(",", "."));
        if (Number.isFinite(parsed) && parsed >= 1.01 && parsed <= 500) {
          onCommit(Number(parsed.toFixed(2)));
        }
      }}
      onBlur={() => {
        setFocused(false);
        if (!commitDraft(draft)) {
          setDraft(pick.odds.toFixed(2));
        }
      }}
    />
  );
}

function SlipStakeInput({
  id,
  value,
  onCommit,
}: {
  id: string;
  value: number;
  onCommit: (nextStake: number) => void;
}) {
  const [draft, setDraft] = useState(() => (value > 0 ? String(value) : ""));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(value > 0 ? String(value) : "");
    }
  }, [value, focused]);

  return (
    <input
      id={id}
      type="text"
      inputMode="decimal"
      className="mono-num"
      value={draft}
      placeholder="10.00"
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const val = e.target.value;
        setDraft(val);
        const parsed = Number(val.replace(",", "."));
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= 10000) {
          onCommit(Number(parsed.toFixed(2)));
        }
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = Number(draft.replace(",", "."));
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= 10000) {
          const clean = Number(parsed.toFixed(2));
          onCommit(clean);
          setDraft(String(clean));
        } else {
          setDraft(value > 0 ? String(value) : "");
        }
      }}
    />
  );
}

function useSlipKellyStats(picks: SlipPick[], matches: MatchView[] = []) {
  const [stateTick, setStateTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => setStateTick((t) => t + 1);
    window.addEventListener("marb0ro:state-updated", sync);
    window.addEventListener("marb0ro:hydrated", sync);
    return () => {
      window.removeEventListener("marb0ro:state-updated", sync);
      window.removeEventListener("marb0ro:hydrated", sync);
    };
  }, []);

  return useMemo(() => {
    const storage = typeof window !== "undefined" ? window.localStorage : null;
    const exposure = storage && stateTick >= 0 ? getExposureStatus(storage, TIPSTER_STRICT) : null;
    const parlay = evaluateParlaySlip(picks, matches, {
      bankroll: exposure?.bankroll ?? 0,
      dailyRemaining: exposure?.dailyRemaining ?? 0,
      storage,
      config: TIPSTER_STRICT,
    });
    const matchById = new Map(matches.map((m) => [m.id, m]));
    const firstLeg = parlay.legs[0] ?? null;
    const firstMatch = firstLeg ? (matchById.get(firstLeg.pick.matchId) ?? null) : null;
    const firstSide = firstLeg ? extractSideKey(firstLeg.pick) : null;
    const firstProb = firstLeg?.probability ?? null;
    const firstEdge =
      firstLeg && firstLeg.probability !== null && firstLeg.fairOdds !== null
        ? firstLeg.probability - 1 / firstLeg.fairOdds
        : firstLeg && firstLeg.probability !== null
          ? firstLeg.probability - firstLeg.impliedProb
          : null;

    const simLegs = parlay.legs.map((leg) => {
      const prob = leg.probability ?? Math.min(0.92, Math.max(0.08, leg.impliedProb));
      const legKelly = computeStakePct(prob, leg.pick.odds, TIPSTER_STRICT, 1);
      return {
        probability: prob,
        odds: leg.pick.odds,
        stakePct: legKelly > 0 ? legKelly : 0.01,
      };
    });
    const drawdownSim = simLegs.length > 0 ? simulatePortfolioDrawdown(simLegs, 600, 100, 42) : null;
    const hasClusterPenalty = parlay.warnings.length > 0;
    const portfolioOpt = optimizeSimultaneousPortfolio(
      parlay.legs.map((leg) => {
        const matchObj = matchById.get(leg.pick.matchId);
        return {
          id: leg.pick.id,
          matchId: leg.pick.matchId,
          league: leg.pick.league,
          kickoff: matchObj?.kickoff ?? leg.pick.kickoff,
          label: `${leg.pick.match} · ${leg.pick.selection}`,
          probability: leg.probability ?? Math.min(0.92, Math.max(0.08, leg.impliedProb)),
          odds: leg.pick.odds,
        };
      }),
      {
        maxSingleStakePct: TIPSTER_STRICT.maxStakePct,
        maxTotalExposurePct: 0.1,
      }
    );

    return {
      exposure,
      parlay,
      totalOdds: parlay.totalBookOdds,
      allProbsKnown: parlay.allProbabilitiesKnown,
      jointProb: parlay.adjustedJointProb,
      suggestedPct: parlay.suggestedPct,
      suggestedEuro: parlay.suggestedEuro,
      firstMatch,
      firstSide,
      firstProb,
      firstEdge,
      drawdownSim,
      hasClusterPenalty,
      portfolioOpt,
    };
  }, [picks, matches, stateTick]);
}

async function registerSlipSelection(
  picks: SlipPick[],
  stake: number,
  stats: ReturnType<typeof useSlipKellyStats>,
  onStateMutated?: () => void
): Promise<{ ok: boolean; message: string }> {
  if (typeof window === "undefined" || !picks.length) {
    return { ok: false, message: "Boletim vazio." };
  }
  if (!Number.isFinite(stake) || stake <= 0) {
    return { ok: false, message: "Define uma stake positiva em €." };
  }
  const exposure = getExposureStatus(window.localStorage, TIPSTER_STRICT);
  if (!exposure.canBet) {
    return { ok: false, message: exposure.message };
  }

  if (picks.length === 1) {
    const pick = picks[0];
    const m = stats.firstMatch;
    const sideKey = stats.firstSide ?? extractSideKey(pick);
    const marketCode = sideKey ?? pick.market;
    const prob = stats.firstProb ?? pick.probability ?? Math.min(0.95, Math.max(0.05, 1 / pick.odds));
    const edge = stats.firstEdge ?? prob - 1 / pick.odds;
    const ev = prob * pick.odds - 1;
    const stakePct = Math.max(0.002, Math.min(TIPSTER_STRICT.maxStakePct, stake / exposure.bankroll));
    const graded = gradeOpportunity({
      probability: prob,
      odds: pick.odds,
      edge,
      expectedValue: ev,
      consensusPct: null,
      historicalMatches: m?.historicalMatches ?? 0,
      modelBasis: m?.modelSource,
    });
    const tipId = `tip:${pick.matchId}:${sideKey ?? pick.id}`;
    const journalEntry = {
      id: tipId,
      matchId: pick.matchId,
      match: pick.match,
      league: pick.league,
      market: marketCode,
      selection: pick.selection,
      grade: graded.grade,
      probability: prob,
      odds: pick.odds,
      edge,
      expectedValue: ev,
      stakePct,
      reasons: graded.reasons.length ? graded.reasons : ["Registada via Boletim virtual"],
      cautions: graded.cautions,
      capturedAt: new Date().toISOString(),
      kickoff: m?.kickoff ?? pick.kickoff ?? new Date().toISOString(),
    };
    const res = await placeTipStakeOnServer(window.localStorage, {
      tipId,
      matchId: pick.matchId,
      match: pick.match,
      market: marketCode,
      selection: pick.selection,
      odds: pick.odds,
      stakePct,
      grade: graded.grade,
      league: pick.league,
      probability: prob,
      kickoff: m?.kickoff ?? pick.kickoff ?? new Date().toISOString(),
    });
    if (res.ok) {
      addTipEntry(window.localStorage, journalEntry);
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      onStateMutated?.();
    }
    return { ok: res.ok, message: res.message };
  }

  if (stake > exposure.dailyRemaining) {
    return {
      ok: false,
      message: `Stake ${stake.toFixed(2)}€ excede restante diário ${exposure.dailyRemaining.toFixed(2)}€.`,
    };
  }
  const comboId = `combo:${picks.map((p) => p.id).join("+")}:${Date.now()}`;
  const comboMatch = picks.map((p) => p.match).join(" + ").slice(0, 155);
  const comboSelection = picks.map((p) => `${p.selection} (${p.odds.toFixed(2)})`).join(" · ").slice(0, 155);
  const firstLeague = picks[0].league;
  const prob = stats.jointProb ?? Math.max(0.02, Math.min(0.95, 1 / stats.totalOdds));

  const comboOdds = Number(stats.totalOdds.toFixed(2));
  if (!Number.isFinite(comboOdds) || comboOdds <= 1) {
    return { ok: false, message: "Odd combinada inválida para registo." };
  }
  const kickoffIso = stats.firstMatch?.kickoff ?? picks[0].kickoff ?? new Date().toISOString();
  const comboLeague = picks.every((p) => p.league === firstLeague) ? firstLeague : "Múltipla";

  if (stake < 0.5) {
    return { ok: false, message: "A stake mínima para uma combinada é 0,50€." };
  }
  const stakePct = stake / exposure.bankroll;
  if (stakePct > TIPSTER_STRICT.maxStakePct) {
    return {
      ok: false,
      message: `Stake combinada excede o teto de ${(TIPSTER_STRICT.maxStakePct * 100).toFixed(2)}% da banca (${euro.format(exposure.bankroll * TIPSTER_STRICT.maxStakePct)}).`,
    };
  }
  const res = await placeTipStakeOnServer(window.localStorage, {
    tipId: comboId,
    matchId: picks[0].matchId,
    match: comboMatch,
    market: `Combinada (${picks.length})`,
    selection: comboSelection,
    odds: comboOdds,
    stakePct,
    league: comboLeague,
    probability: prob,
    kickoff: kickoffIso,
  }, TIPSTER_STRICT);
  if (!res.ok) return { ok: false, message: res.message };
  window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
  onStateMutated?.();
  return {
    ok: true,
    message: `Combinada de ${picks.length} seleções registada (${euro.format(stake)} @ ${stats.totalOdds.toFixed(2)}).`,
  };
}

export function BetSlipPanel({
  picks,
  setPicks,
  stake,
  setStake,
  matches = [],
  onExploreMatches,
  onStateMutated,
}: SlipProps) {
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const stats = useSlipKellyStats(picks, matches);
  const valid = Number.isFinite(stake) && stake > 0;
  const { parlay } = stats;

  const copyAudit = async () => {
    const text = formatSlipAuditText(parlay, stake);
    if (!text || typeof document === "undefined") return;
    let ok = false;
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.className = "sr-only-copy";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Simulação Combinatória · Registo Auditável</span>
          <h2>Boletim e Gestão {parlay.kellyModeLabel}</h2>
          <p>
            Calcula probabilidade conjunta corrigida por correlação, odd justa do modelo, EV% real da múltipla e stake fracional segura antes de registar na banca.
          </p>
        </div>
        <span className="status-text mono-num">{picks.length} {picks.length === 1 ? "seleção" : "seleções"}</span>
      </div>

      {!picks.length ? (
        <div className="empty-box">
          <Ticket size={28} />
          <h4>O boletim está vazio</h4>
          <p>
            Vai a Jogos e mercados ou Outras modalidades e clica numa odd para construir uma aposta simples ou combinada.
          </p>
          <button type="button" className="primary-btn" onClick={onExploreMatches}>
            Explorar jogos <ArrowRight size={15} />
          </button>
        </div>
      ) : (
        <div className="stack-md">
          <div className="slip-list">
            {parlay.legs.map(({ pick: p, probability, singleEv }) => (
              <div className="slip-item" key={p.id}>
                <div className="slip-item-info">
                  <strong>{p.match}</strong>
                  <span className="mono-num">
                    {p.league} · {p.market}
                    {p.selection && !p.market.includes(p.selection) ? ` (${p.selection})` : ""}
                    {p.oddsSource === "fair" ? " · Odd justa" : ""}
                    {probability !== null ? ` · Mod ${(probability * 100).toFixed(1)}%` : ""}
                    {singleEv !== null
                      ? ` · EV ${singleEv >= 0 ? "+" : ""}${(singleEv * 100).toFixed(1)}%`
                      : ""}
                  </span>
                </div>
                <SlipOddInput
                  pick={p}
                  onCommit={(nextOdd) => {
                    setFeedback(null);
                    setPicks((current) =>
                      current.map((item) =>
                        item.id === p.id
                          ? { ...item, odds: nextOdd, oddsSource: "book" }
                          : item
                      )
                    );
                  }}
                />
                <button
                  type="button"
                  className="icon-ghost-btn"
                  onClick={() => {
                    setFeedback(null);
                    setPicks((current) => current.filter((x) => x.id !== p.id));
                  }}
                  aria-label="Remover seleção"
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>

          <div className="slip-calc-grid">
            <div className="field-col">
              <label htmlFor="slip-stake">Valor a apostar (€)</label>
              <SlipStakeInput
                id="slip-stake"
                value={stake}
                onCommit={(nextStake) => {
                  setFeedback(null);
                  setStake(nextStake);
                }}
              />
            </div>
            <div className="mini-stat">
              <span>Odd combinada / Justa</span>
              <strong className="mono-num">
                {stats.totalOdds.toFixed(2)}
                {parlay.fairParlayOdds !== null ? ` / @${parlay.fairParlayOdds.toFixed(2)}` : ""}
              </strong>
            </div>
            <div className="mini-stat">
              <span>Prob. conjunta / EV</span>
              <strong
                className={`mono-num ${
                  parlay.parlayEv !== null
                    ? parlay.parlayEv >= 0.02
                      ? "text-positive"
                      : parlay.parlayEv < 0
                        ? "text-danger"
                        : ""
                    : ""
                }`}
              >
                {parlay.adjustedJointProb !== null
                  ? `${(parlay.adjustedJointProb * 100).toFixed(1)}% · ${
                      parlay.parlayEv !== null
                        ? `${parlay.parlayEv >= 0 ? "+" : ""}${(parlay.parlayEv * 100).toFixed(1)}%`
                        : "—"
                    }`
                  : `${parlay.knownProbabilityCount}/${parlay.legCount} legs`}
              </strong>
            </div>
            <div className="mini-stat">
              <span>Retorno / Lucro pot.</span>
              <strong className="mono-num text-positive">
                {valid
                  ? `${(stake * stats.totalOdds).toFixed(2)} € (+${(stake * (stats.totalOdds - 1)).toFixed(2)} €)`
                  : "—"}
              </strong>
            </div>
          </div>

          {parlay.warnings.length > 0 && (
            <div className="notice-box error" role="alert">
              <AlertTriangle size={15} />
              <span>
                {parlay.warnings
                  .map((w) =>
                    w.type === "same-match"
                      ? `Mesmo jogo (${w.label} ×${w.count}): dependência direta — aplicada penalização de correlação.`
                      : `Mesma liga (${w.label} ×${w.count}): ajuste de correlação macro (${((1 - parlay.correlationScale) * 100).toFixed(1)}%).`
                  )
                  .join(" ")}
              </span>
            </div>
          )}

          {stats.exposure && (
            <div className="notice-box tipster-notice">
              <Calculator size={15} />
              <span>
                Banca: <strong>{euro.format(stats.exposure.bankroll)}</strong> · Restante hoje:{" "}
                <strong>{euro.format(stats.exposure.dailyRemaining)}</strong> · Semanal:{" "}
                <strong>{euro.format(stats.exposure.weeklyRemaining)}</strong>
                {stats.suggestedEuro > 0
                  ? ` · ${parlay.kellyModeLabel} sugere ${euro.format(stats.suggestedEuro)} (${(stats.suggestedPct * 100).toFixed(2)}%)`
                  : !MODEL_EVIDENCE.validated
                    ? " · Sem stake sugerida: modelo sem vantagem comprovada."
                    : stats.allProbsKnown
                    ? " · Edge insuficiente para Kelly positivo."
                    : ""}
              </span>
            </div>
          )}

          {stats.drawdownSim && stats.drawdownSim.runs > 0 && (
            <div className="notice-box">
              <ShieldCheck size={15} />
              <span>
                Monte Carlo (100 apostas): Risco{" "}
                <strong>{stats.drawdownSim.riskLabel}</strong> · Prob. DD ≥15%:{" "}
                <strong className="mono-num">
                  {(stats.drawdownSim.probDrawdown15Pct * 100).toFixed(1)}%
                </strong>{" "}
                · Mediana:{" "}
                <strong className="mono-num">
                  {(stats.drawdownSim.medianEndBankrollPct * 100).toFixed(0)}%
                </strong>
              </span>
            </div>
          )}

          {MODEL_EVIDENCE.validated && stats.portfolioOpt.allocations.length > 0 && (
            <div className="quant-portfolio-card">
              <div className="quant-portfolio-head">
                <strong>Alocação Simultânea Kelly (Covariância)</strong>
                <span className="muted-inline mono-num">
                  N_eff {stats.portfolioOpt.effectiveIndependentBets.toFixed(1)}/{stats.portfolioOpt.allocations.length}
                </span>
              </div>
              <div className="quant-portfolio-kpis">
                <div>
                  <span>Exposição ótima</span>
                  <strong className="mono-num">
                    {(stats.portfolioOpt.totalStakePct * 100).toFixed(2)}%
                    {stats.exposure && stats.portfolioOpt.totalStakePct > 0
                      ? ` (${euro.format(stats.portfolioOpt.totalStakePct * stats.exposure.bankroll)})`
                      : ""}
                  </strong>
                </div>
                <div>
                  <span>Sharpe / Cresc. esp.</span>
                  <strong className="mono-num text-positive">
                    {stats.portfolioOpt.sharpeRatio.toFixed(2)} · +{(stats.portfolioOpt.expectedGrowthPct * 100).toFixed(2)}%
                  </strong>
                </div>
                <div>
                  <span>Risco de ruína (−25%)</span>
                  <strong className="mono-num">
                    {(stats.portfolioOpt.analyticalRiskOfRuin25Pct * 100).toFixed(1)}%
                  </strong>
                </div>
                <div>
                  <span>Volatilidade σ</span>
                  <strong className="mono-num">
                    {(stats.portfolioOpt.portfolioStdDevPct * 100).toFixed(2)}%
                  </strong>
                </div>
              </div>
              {stats.portfolioOpt.concentrationWarning && (
                <small className="muted-inline">{stats.portfolioOpt.concentrationWarning}</small>
              )}
            </div>
          )}

          <div className="toolbar-actions">
            <button
              type="button"
              className="primary-btn"
              disabled={!valid || submitting}
              onClick={async () => {
                if (submitting) return;
                setSubmitting(true);
                try {
                  const res = await registerSlipSelection(picks, stake, stats, onStateMutated);
                  setFeedback({ ok: res.ok, text: res.message });
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              <Wallet size={14} /> {submitting ? "A registar..." : "Registar na Banca & Histórico"}
            </button>

            {stats.suggestedEuro > 0 && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setStake(stats.suggestedEuro);
                  setFeedback(null);
                }}
              >
                Aplicar {parlay.kellyModeLabel} ({euro.format(stats.suggestedEuro)})
              </button>
            )}

            <button type="button" className="secondary-btn" onClick={() => void copyAudit()}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copiado" : "Copiar análise"}
            </button>

            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                setFeedback(null);
                setPicks([]);
              }}
            >
              <Trash2 size={14} /> Limpar boletim
            </button>
          </div>

          {feedback && (
            <div className={feedback.ok ? "notice-box success" : "notice-box error"} role="status">
              {feedback.text}
            </div>
          )}

          {isAdmin() && <details className="coupon-why">
            <summary>Pedir opinião à IA</summary>
          <AICopilotCard
            task="betslip_audit"
            cacheKey={`slip:${picks.map((p) => p.id).join("|")}:${stake.toFixed(2)}:${stats.totalOdds.toFixed(2)}`}
            title="Auditoria IA do Boletim"
            subtitle="Avalia correlação entre pernas, probabilidade conjunta e stake recomendada."
            ctaLabel="Auditar Boletim com IA"
            buildContext={() =>
              buildBetSlipAiContext({
                picks,
                stake,
                totalOdds: stats.totalOdds,
                jointProb: stats.allProbsKnown ? stats.jointProb : null,
                suggestedPct: stats.suggestedPct,
                suggestedEuro: stats.suggestedEuro,
                hasClusterPenalty: stats.hasClusterPenalty,
                exposure: stats.exposure,
                drawdownSim: stats.drawdownSim
                  ? {
                      riskLabel: stats.drawdownSim.riskLabel,
                      probDrawdown15Pct: stats.drawdownSim.probDrawdown15Pct,
                      medianEndBankrollPct: stats.drawdownSim.medianEndBankrollPct,
                    }
                  : null,
              })
            }
          />
          </details>}
        </div>
      )}

      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          As odds refletem valores publicados pela ESPN no momento da consulta e não garantem disponibilidade nem retorno.
        </span>
      </div>
    </section>
  );
}

export function BetSlipDrawer({
  open,
  onClose,
  picks,
  setPicks,
  stake,
  setStake,
  matches = [],
  setPage,
  onStateMutated,
}: {
  open: boolean;
  onClose: () => void;
  picks: SlipPick[];
  setPicks: (v: SlipPick[] | ((p: SlipPick[]) => SlipPick[])) => void;
  stake: number;
  setStake: (v: number) => void;
  matches?: MatchView[];
  setPage: (p: Page) => void;
  onStateMutated?: () => void;
}) {
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const stats = useSlipKellyStats(picks, matches);
  if (!open) return null;
  const valid = Number.isFinite(stake) && stake > 0;
  const { parlay } = stats;

  return (
    <div className="drawer-overlay" role="dialog" aria-modal="true" aria-label="Boletim">
      <button
        type="button"
        className="drawer-backdrop"
        aria-label="Fechar boletim"
        onClick={onClose}
      />
      <aside className="slip-drawer">
        <div className="slip-drawer-head">
          <div>
            <h3>Boletim</h3>
            <span className="muted-inline mono-num">
              {picks.length} {picks.length === 1 ? "seleção ativa" : "seleções ativas"}
              {parlay.parlayEv !== null
                ? parlay.parlayEv >= 0 ? ". Paga acima do justo." : ". Paga abaixo do justo."
                : ""}
            </span>
          </div>
          <button
            type="button"
            className="icon-ghost-btn"
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="slip-drawer-body">
          {!picks.length ? (
            <div className="empty-box">
              <Ticket size={24} />
              <p>Clica numa odd 1X2 nos cartões de jogos para construir o boletim.</p>
            </div>
          ) : (
            <div className="stack-md">
              <div className="slip-list">
                {parlay.legs.map(({ pick: p, probability }) => (
                  <div className="slip-item" key={p.id}>
                    <div className="slip-item-info">
                      <strong>{p.match}</strong>
                      <span className="mono-num">
                        {p.market}
                        {p.selection && !p.market.includes(p.selection) ? ` (${p.selection})` : ""}
                        {p.oddsSource === "fair" ? " · Justa" : ""}
                        {probability !== null ? ` · ${(probability * 100).toFixed(0)}%` : ""}
                      </span>
                    </div>
                    <SlipOddInput
                      pick={p}
                      onCommit={(nextOdd) => {
                        setFeedback(null);
                        setPicks((current) =>
                          current.map((item) =>
                            item.id === p.id
                              ? { ...item, odds: nextOdd, oddsSource: "book" }
                              : item
                          )
                        );
                      }}
                    />
                    <button
                      type="button"
                      className="icon-ghost-btn"
                      onClick={() => {
                        setFeedback(null);
                        setPicks((current) => current.filter((x) => x.id !== p.id));
                      }}
                      aria-label="Remover seleção"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
              {parlay.warnings.length > 0 && (
                <div className="notice-box error">
                  <AlertTriangle size={14} />
                  <span>
                    Correlação detetada ({parlay.warnings.map((w) => w.label).join(", ")}) — ajuste aplicado.
                  </span>
                </div>
              )}
              {isAdmin() && <details className="coupon-why">
            <summary>Pedir opinião à IA</summary>
          <AICopilotCard
                compact
                task="betslip_audit"
                cacheKey={`slip:${picks.map((p) => p.id).join("|")}:${stake.toFixed(2)}:${stats.totalOdds.toFixed(2)}`}
                title="Auditoria IA do Boletim"
                subtitle="Valida risco combinado e Kelly."
                ctaLabel="Auditar Boletim"
                buildContext={() =>
                  buildBetSlipAiContext({
                    picks,
                    stake,
                    totalOdds: stats.totalOdds,
                    jointProb: stats.allProbsKnown ? stats.jointProb : null,
                    suggestedPct: stats.suggestedPct,
                    suggestedEuro: stats.suggestedEuro,
                    hasClusterPenalty: stats.hasClusterPenalty,
                    exposure: stats.exposure,
                    drawdownSim: stats.drawdownSim
                      ? {
                          riskLabel: stats.drawdownSim.riskLabel,
                          probDrawdown15Pct: stats.drawdownSim.probDrawdown15Pct,
                          medianEndBankrollPct: stats.drawdownSim.medianEndBankrollPct,
                        }
                      : null,
                  })
                }
              />
          </details>}
            </div>
          )}
        </div>

        {picks.length > 0 && (
          <div className="slip-drawer-foot">
            <div className="field-col">
              <div className="clean-card-head">
                <label htmlFor="drawer-stake">Valor a apostar (€)</label>
                {stats.suggestedEuro > 0 && (
                  <button
                    type="button"
                    className="link-btn compact-link-btn"
                    onClick={() => setStake(stats.suggestedEuro)}
                  >
                    {parlay.kellyModeLabel}: {euro.format(stats.suggestedEuro)}
                  </button>
                )}
              </div>
              <SlipStakeInput
                id="drawer-stake"
                value={stake}
                onCommit={(nextStake) => {
                  setFeedback(null);
                  setStake(nextStake);
                }}
              />
            </div>
            <div className="slip-drawer-totals">
              <div>
                <span>Odd combinada {parlay.fairParlayOdds ? `/ Justa @${parlay.fairParlayOdds.toFixed(2)}` : ""}</span>
                <strong className="mono-num">{stats.totalOdds.toFixed(2)}</strong>
              </div>
              <div>
                <span>Retorno potencial</span>
                <strong className="mono-num text-positive">
                  {valid ? `${(stake * stats.totalOdds).toFixed(2)} €` : "—"}
                </strong>
              </div>
            </div>
            {feedback && (
              <div className={feedback.ok ? "notice-box success" : "notice-box error"} role="status">
                {feedback.text}
              </div>
            )}
            <div className="toolbar-actions">
              <button
                type="button"
                className="primary-btn"
                disabled={!valid || submitting}
                onClick={async () => {
                  if (submitting) return;
                  setSubmitting(true);
                  try {
                    const res = await registerSlipSelection(picks, stake, stats, onStateMutated);
                    setFeedback({ ok: res.ok, text: res.message });
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                <Wallet size={14} /> {submitting ? "A registar..." : "Registar na Banca"}
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setFeedback(null);
                  setPicks([]);
                }}
              >
                Limpar
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setPage("As minhas apostas");
                  onClose();
                }}
              >
                Área de apostas
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
