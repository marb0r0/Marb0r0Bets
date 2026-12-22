import { useEffect, useMemo, useRef, useState } from "react";
import { hashSeed, mulberry32 } from "../lib/prng";
import {
  BarChart3,
  Calculator,
  Download,
  FastForward,
  Play,
  RotateCcw,
  Trash2,
  Users,
} from "lucide-react";
import {
  buildSlotSessionsCsv,
  computeRolloverAnalysis,
  computeSessionZScore,
  computeSlotBonusForecast,
  computeSlotBonusMetrics,
  computeSlotFidelityAudit,
  computeSlotSessionRiskMetrics,
  formatDurationCompact,
  formatSlotProbabilityPct,
  getSlotRtpProfiles,
  reclockSlotBonusForecast,
  runSlotMonteCarlo,
  type SlotEntry,
  type SlotMonteCarloResult,
  type SlotSessionStats,
  type SlotVolatility,
} from "../lib/betclic-slots";
import type {
  SlotAgentCouncilResult,
  SlotAgentFamily,
} from "../lib/slot-agents";

const VOLATILITY_COLOR: Record<SlotVolatility, string> = {
  Baixa: "var(--positive)",
  Média: "var(--info)",
  "Média-Alta": "var(--accent)",
  Alta: "var(--warning)",
  Extrema: "var(--danger)",
};

type RngSpinOutcome = {
  spinNumber: number;
  kind: "bonus" | "base" | "miss";
  scattersLanded: number;
  multiplierReturned: number;
};

export function SlotsVarianceMapAndSimulator({
  slots,
  rankedSlots,
  selectedSlot,
  onSelectSlot,
  anteBetActive,
  betPerSpin,
  sessionBudget,
  elapsedSeconds,
  spinCadenceSeconds,
  liveClockStr,
  rtpOverrides,
  onSetRtpOverride,
}: {
  slots: SlotEntry[];
  rankedSlots: Array<{ rank: number; slot: SlotEntry; score: number }>;
  selectedSlot: SlotEntry;
  onSelectSlot: (slotId: string) => void;
  anteBetActive: boolean;
  betPerSpin: number;
  sessionBudget: number;
  elapsedSeconds: number;
  spinCadenceSeconds: number;
  liveClockStr: string;
  rtpOverrides: Record<string, number>;
  onSetRtpOverride: (slotId: string, rtp: number) => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [monteCarlo, setMonteCarlo] = useState<SlotMonteCarloResult | null>(null);

  // Interactive local RNG spin testbench state
  const [rngSpins, setRngSpins] = useState(0);
  const [rngBonuses, setRngBonuses] = useState(0);
  const [rngWagered, setRngWagered] = useState(0);
  const [rngReturned, setRngReturned] = useState(0);
  const [rngLastSpin, setRngLastSpin] = useState<RngSpinOutcome | null>(null);
  const [rngHunting, setRngHunting] = useState(false);
  const huntTimerRef = useRef<number | null>(null);

  const selectedEffectiveRtp = rtpOverrides[selectedSlot.id] ?? selectedSlot.rtpDefault;
  const selectedMetrics = useMemo(
    () =>
      computeSlotBonusMetrics(selectedSlot, {
        anteBetActive,
        betPerSpin,
        sessionBudget,
        elapsedSeconds,
        spinCadenceSeconds,
        rtpOverride: selectedEffectiveRtp,
      }),
    [selectedSlot, anteBetActive, betPerSpin, sessionBudget, elapsedSeconds, spinCadenceSeconds, selectedEffectiveRtp]
  );
  const selectedRankInfo = useMemo(
    () => rankedSlots.find((r) => r.slot.id === selectedSlot.id) ?? null,
    [rankedSlots, selectedSlot.id]
  );
  const selectedRisk = useMemo(
    () =>
      computeSlotSessionRiskMetrics(selectedSlot, {
        anteBetActive,
        betPerSpin,
        sessionBudget,
        rtpOverride: selectedEffectiveRtp,
      }),
    [selectedSlot, anteBetActive, betPerSpin, sessionBudget, selectedEffectiveRtp]
  );

  const selectedForecast = useMemo(
    () =>
      computeSlotBonusForecast(selectedSlot, {
        anteBetActive,
        betPerSpin,
        sessionBudget,
        elapsedSeconds,
        spinCadenceSeconds,
        rtpOverride: selectedEffectiveRtp,
        metrics: selectedMetrics,
      }),
    [
      selectedSlot,
      anteBetActive,
      betPerSpin,
      sessionBudget,
      elapsedSeconds,
      spinCadenceSeconds,
      selectedEffectiveRtp,
      selectedMetrics,
    ]
  );

  const selectedFidelity = useMemo(
    () =>
      computeSlotFidelityAudit(selectedSlot, {
        anteBetActive,
        betPerSpin,
        spinCadenceSeconds,
        rtpOverride: rtpOverrides[selectedSlot.id],
        metrics: selectedMetrics,
      }),
    [selectedSlot, anteBetActive, betPerSpin, spinCadenceSeconds, rtpOverrides, selectedMetrics]
  );

  // Reset local RNG demo counters when switching slot
  useEffect(() => {
    if (huntTimerRef.current) {
      window.clearInterval(huntTimerRef.current);
      huntTimerRef.current = null;
    }
    setRngHunting(false);
    setRngSpins(0);
    setRngBonuses(0);
    setRngWagered(0);
    setRngReturned(0);
    setRngLastSpin(null);
  }, [selectedSlot.id]);

  useEffect(() => {
    setMonteCarlo(
      runSlotMonteCarlo(selectedSlot, {
        anteBetActive,
        betPerSpin,
        sessionBudget,
        rtpOverride: selectedEffectiveRtp,
        trials: 2000,
      })
    );
  }, [selectedSlot.id, anteBetActive, betPerSpin, sessionBudget, selectedEffectiveRtp]);

  useEffect(() => {
    return () => {
      if (huntTimerRef.current) window.clearInterval(huntTimerRef.current);
    };
  }, []);

  const rngRef = useRef<() => number>(mulberry32(hashSeed("marb0ro-slots-rng")));

  const stepLocalRng = (count: number): boolean => {
    const nextRand = rngRef.current;
    let hitBonus = false;
    let addedSpins = 0;
    let addedBonuses = 0;
    let addedWager = 0;
    let addedReturn = 0;
    let lastOutcome: RngSpinOutcome | null = null;

    const pBonus = selectedMetrics.perSpinProbability;
    const pBase = Math.min(0.65, Math.max(0.08, selectedSlot.hitFrequencyPct / 100));
    const cost = selectedMetrics.effectiveSpinCost;
    const rtpFraction = Math.min(0.992, Math.max(0.85, selectedEffectiveRtp / 100));
    const bonusShareRatio =
      selectedSlot.volatility === "Extrema"
        ? 0.48
        : selectedSlot.volatility === "Alta"
          ? 0.42
          : selectedSlot.volatility === "Média-Alta"
            ? 0.36
            : selectedSlot.volatility === "Média"
              ? 0.31
              : 0.27;
    const bonusRtpShare = rtpFraction * bonusShareRatio;
    const baseRtpShare = rtpFraction - bonusRtpShare;
    const bonusMeanMult = Math.max(1.5, bonusRtpShare / Math.max(0.0005, pBonus));
    const avgWinOnBaseHit = baseRtpShare / Math.max(0.01, (1 - pBonus) * pBase);

    for (let i = 0; i < count; i++) {
      addedSpins += 1;
      addedWager += cost;
      const roll = nextRand();
      if (roll < pBonus) {
        hitBonus = true;
        addedBonuses += 1;
        const u = Math.min(0.999999, nextRand());
        const bonusMult = Number((bonusMeanMult * (0.25 + 0.75 * -Math.log(1 - u))).toFixed(1));
        addedReturn += cost * bonusMult;
        lastOutcome = {
          spinNumber: rngSpins + addedSpins,
          kind: "bonus",
          scattersLanded: 4,
          multiplierReturned: bonusMult,
        };
        break;
      } else if (nextRand() < pBase) {
        const u = nextRand();
        const baseMult = Number((avgWinOnBaseHit * (0.4 + 1.8 * u * u)).toFixed(2));
        addedReturn += cost * baseMult;
        lastOutcome = {
          spinNumber: rngSpins + addedSpins,
          kind: "base",
          scattersLanded: nextRand() < 0.16 ? 2 : nextRand() < 0.3 ? 1 : 0,
          multiplierReturned: baseMult,
        };
      } else {
        lastOutcome = {
          spinNumber: rngSpins + addedSpins,
          kind: "miss",
          scattersLanded: nextRand() < 0.12 ? 2 : 0,
          multiplierReturned: 0,
        };
      }
    }

    setRngSpins((v) => v + addedSpins);
    setRngBonuses((v) => v + addedBonuses);
    setRngWagered((v) => Number((v + addedWager).toFixed(2)));
    setRngReturned((v) => Number((v + addedReturn).toFixed(2)));
    if (lastOutcome) setRngLastSpin(lastOutcome);
    return hitBonus;
  };

  const toggleHuntBonus = () => {
    if (rngHunting) {
      if (huntTimerRef.current) window.clearInterval(huntTimerRef.current);
      huntTimerRef.current = null;
      setRngHunting(false);
      return;
    }
    setRngHunting(true);
    huntTimerRef.current = window.setInterval(() => {
      const hit = stepLocalRng(5);
      if (hit) {
        if (huntTimerRef.current) window.clearInterval(huntTimerRef.current);
        huntTimerRef.current = null;
        setRngHunting(false);
      }
    }, 65);
  };

  // Scatter map coordinates
  const mapWidth = 680;
  const mapHeight = 290;
  const padL = 54;
  const padR = 24;
  const padT = 22;
  const padB = 42;

  const mapPoints = useMemo(() => {
    return slots.map((slot) => {
      const effectiveRtp = rtpOverrides[slot.id] ?? slot.rtpDefault;
      const metrics = computeSlotBonusMetrics(slot, { anteBetActive });
      const probPct = metrics.perSpinProbability * 100;
      // Log scale for bonus probability [0.2% .. 9%] so high-freq and rare-bonus slots both separate cleanly
      const logMin = Math.log10(0.18);
      const logMax = Math.log10(9.5);
      const xNorm = Math.min(1, Math.max(0, (Math.log10(Math.max(0.18, probPct)) - logMin) / (logMax - logMin)));
      const x = padL + xNorm * (mapWidth - padL - padR);

      const rtpMin = 92.0;
      const rtpMax = 98.2;
      const yNorm = Math.min(1, Math.max(0, (effectiveRtp - rtpMin) / (rtpMax - rtpMin)));
      const y = mapHeight - padB - yNorm * (mapHeight - padT - padB);
      return { slot, x, y, probPct, effectiveRtp };
    });
  }, [slots, rtpOverrides, anteBetActive]);

  const activeMapPoint =
    mapPoints.find((p) => p.slot.id === (hoveredId ?? selectedSlot.id)) ?? mapPoints[0];

  const rtpProfiles = getSlotRtpProfiles(selectedSlot);

  return (
    <div className="stack-lg">
      {/* Interactive SVG Map */}
      <section className="panel">
        <div className="panel-head slots-panel-head">
          <div>
            <h2>Mapa RTP vs Probabilidade de Bónus ({slots.length} Slots)</h2>
            <p>
              Atualizado às <span className="mono-num">{liveClockStr}</span> · Clica em qualquer ponto ou no pódio rápido para testar a slot no RNG e no simulador Monte Carlo.
            </p>
          </div>
          {activeMapPoint && (
            <div className="slots-map-readout mono-num">
              <strong>{activeMapPoint.slot.name}</strong>
              <span>
                {activeMapPoint.slot.seasonalTag === "Natal" ? "Especial Natal · " : ""}
                {activeMapPoint.probPct.toFixed(2).replace(".", ",")}% / spin · RTP{" "}
                {activeMapPoint.effectiveRtp.toFixed(2).replace(".", ",")}% · Vol.{" "}
                {activeMapPoint.slot.volatility}
              </span>
            </div>
          )}
        </div>

        <div className="slots-quick-rank-chips">
          <span className="muted-label">Top momento:</span>
          {rankedSlots.slice(0, 5).map((r) => (
            <button
              key={r.slot.id}
              type="button"
              className={
                r.slot.id === selectedSlot.id ? "slot-preset-btn active" : "slot-preset-btn"
              }
              onClick={() => onSelectSlot(r.slot.id)}
            >
              #{r.rank} {r.slot.name} ({r.score.toFixed(0)})
            </button>
          ))}
        </div>

        <div className="slots-map-wrap">
          <svg
            viewBox={`0 0 ${mapWidth} ${mapHeight}`}
            className="slots-scatter-svg"
            role="img"
            aria-label="Mapa comparativo de RTP versus probabilidade de bónus por spin"
          >
            {[93, 94, 95, 96, 97, 98].map((rtpTick) => {
              const yNorm = (rtpTick - 92.0) / (98.2 - 92.0);
              const y = mapHeight - padB - yNorm * (mapHeight - padT - padB);
              return (
                <g key={rtpTick}>
                  <line
                    x1={padL}
                    x2={mapWidth - padR}
                    y1={y}
                    y2={y}
                    stroke="var(--line)"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={padL - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="10"
                    fill="var(--text-muted)"
                    className="mono-num"
                  >
                    {rtpTick}%
                  </text>
                </g>
              );
            })}

            {[0.25, 0.5, 1, 2, 4, 8].map((pTick) => {
              const logMin = Math.log10(0.18);
              const logMax = Math.log10(9.5);
              const xNorm = (Math.log10(pTick) - logMin) / (logMax - logMin);
              const x = padL + xNorm * (mapWidth - padL - padR);
              return (
                <g key={pTick}>
                  <line
                    x1={x}
                    x2={x}
                    y1={padT}
                    y2={mapHeight - padB}
                    stroke="var(--line)"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={x}
                    y={mapHeight - padB + 16}
                    textAnchor="middle"
                    fontSize="10"
                    fill="var(--text-muted)"
                    className="mono-num"
                  >
                    {pTick}%
                  </text>
                </g>
              );
            })}

            <text
              x={mapWidth / 2}
              y={mapHeight - 6}
              textAnchor="middle"
              fontSize="11"
              fill="var(--text-subtle)"
            >
              Probabilidade de bónus por spin (escala logarítmica)
            </text>

            {mapPoints.map((pt) => {
              const isSelected = pt.slot.id === selectedSlot.id;
              const isHovered = pt.slot.id === hoveredId;
              const color = VOLATILITY_COLOR[pt.slot.volatility];
              return (
                <g
                  key={pt.slot.id}
                  style={{ cursor: "pointer" }}
                  onMouseEnter={() => setHoveredId(pt.slot.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => onSelectSlot(pt.slot.id)}
                >
                  {isSelected && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={11}
                      fill="none"
                      stroke="var(--text)"
                      strokeWidth="1.5"
                      strokeOpacity="0.85"
                    />
                  )}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected || isHovered ? 6.5 : 4.8}
                    fill={color}
                    fillOpacity={isSelected || isHovered ? 1 : 0.82}
                    stroke="var(--bg)"
                    strokeWidth="1"
                  />
                </g>
              );
            })}
          </svg>

          <div className="slots-map-legend">
            {(Object.entries(VOLATILITY_COLOR) as Array<[SlotVolatility, string]>).map(
              ([vol, col]) => (
                <span key={vol} className="slots-legend-item">
                  <span
                    className="slots-legend-swatch"
                    style={{ background: col }}
                    aria-hidden="true"
                  />
                  <span>Vol. {vol}</span>
                </span>
              )
            )}
          </div>
        </div>
      </section>

      {/* Interactive RNG Testbench & RTP Betclic Profile Selector */}
      <section className="panel">
        <div className="panel-head slots-panel-head">
          <div>
            <h3>
              Testador RNG Local & Perfil RTP · {selectedSlot.name}
              {selectedRankInfo ? ` (#${selectedRankInfo.rank} agora · ${selectedRankInfo.score.toFixed(1)} pts)` : ""}
            </h3>
            <p className="mono-num">
              Às {liveClockStr} ({formatDurationCompact(elapsedSeconds)} · {selectedMetrics.liveCadenceSpins} sp ao ritmo {spinCadenceSeconds}s): prob. acumulada de {formatSlotProbabilityPct(selectedMetrics.liveElapsedBonusProbability, 2)} · simulação local independente Betclic.
            </p>
          </div>
          <div className="slot-rtp-profile-box">
            <label htmlFor="betclic-rtp-profile">Perfil RTP na Betclic (menu i)</label>
            <div className="slot-rtp-profile-controls">
              <select
                id="betclic-rtp-profile"
                value={selectedEffectiveRtp.toFixed(2)}
                onChange={(e) => onSetRtpOverride(selectedSlot.id, Number(e.target.value))}
              >
                {rtpProfiles.map((prof) => (
                  <option key={prof} value={prof.toFixed(2)}>
                    {prof.toFixed(2).replace(".", ",")}%
                    {Math.abs(prof - selectedSlot.rtpDefault) < 0.01 ? " (Máximo)" : " (Reduzido)"}
                  </option>
                ))}
              </select>
              {rtpProfiles.length > 1 &&
                (rtpOverrides[selectedSlot.id] === undefined ? (
                  <button
                    type="button"
                    className="slot-confirm-rtp-btn mono-num"
                    onClick={() => onSetRtpOverride(selectedSlot.id, selectedEffectiveRtp)}
                  >
                    Confirmar (i)
                  </button>
                ) : (
                  <span className="slot-rtp-confirmed-mark mono-num">(i) ✓</span>
                ))}
            </div>
          </div>
        </div>

        <div className="slot-detail-strip">
          <div>
            <small>Prob. próximos 60s / 5m / 15m</small>
            <strong className="mono-num text-positive">
              {formatSlotProbabilityPct(selectedMetrics.next60sProbability, 2)} ·{" "}
              {formatSlotProbabilityPct(selectedMetrics.next5mProbability, 1)}
            </strong>
            <span>
              15m: {formatSlotProbabilityPct(selectedMetrics.next15mProbability, 1)} ({spinCadenceSeconds}s/sp)
            </span>
          </div>
          <div>
            <small>Certeza Estatística (IC 95%)</small>
            <strong className="mono-num text-positive">
              {selectedMetrics.certaintyScore}% · {selectedMetrics.certaintyLabel}
            </strong>
            <span className="mono-num">
              [{selectedMetrics.confidenceInterval95.lowerPct.toFixed(2).replace(".", ",")}%;{" "}
              {selectedMetrics.confidenceInterval95.upperPct.toFixed(2).replace(".", ",")}%] · Bayes{" "}
              {formatSlotProbabilityPct(selectedMetrics.posteriorPerSpinProbability, 2)}
            </span>
          </div>
          <div>
            <small>Limiares de entrada (25%→95%)</small>
            <strong className="mono-num">
              {selectedMetrics.spinsFor50Pct} / {selectedMetrics.spinsFor75Pct} / {selectedMetrics.spinsFor95Pct} sp
            </strong>
            <span className="mono-num">
              25%: {selectedMetrics.spinsFor25Pct} sp · 90%: {selectedMetrics.spinsFor90Pct} sp · Média{" "}
              {formatDurationCompact(selectedMetrics.expectedSecondsToBonus)}
            </span>
          </div>
          <div>
            <small>Ritmo &amp; Custo teórico / hora</small>
            <strong className="mono-num">
              {selectedMetrics.expectedBonusesPerHour.toFixed(2).replace(".", ",")} bónus/h · -€{selectedMetrics.expectedHourlyLossEur.toFixed(2)}
            </strong>
            <span>Margem {(100 - selectedEffectiveRtp).toFixed(2).replace(".", ",")}% (€{selectedMetrics.effectiveSpinCost.toFixed(2)}/sp)</span>
          </div>
          <div>
            <small>Hora mais provável (Lisboa)</small>
            <strong className="mono-num text-positive">
              {selectedForecast.eta.bestWindowClockLabel}
            </strong>
            <span className="mono-num">
              Média {selectedForecast.eta.meanEtaClock} · Teto P90 {selectedForecast.eta.p90EtaClock}
            </span>
          </div>
          <div>
            <small>Situação até ao bónus</small>
            <strong
              className={
                selectedForecast.cycle.statusTone === "positive"
                  ? "text-positive"
                  : selectedForecast.cycle.statusTone === "warning"
                    ? "text-warning"
                    : selectedForecast.cycle.statusTone === "info"
                      ? "text-info"
                      : ""
              }
            >
              {selectedForecast.cycle.statusLabel}
            </strong>
            <span className="mono-num">
              {selectedForecast.cycle.trackedSpins} sp ({selectedForecast.cycle.cycleProgressPct}%) · Faltam ~{selectedForecast.cycle.spinsRemainingToMean} sp
            </span>
          </div>
          <div>
            <small>Qtd. bónus prevista (€{sessionBudget})</small>
            <strong className="mono-num">
              {selectedForecast.quantity.expectedBonusesInBudget.toFixed(1).replace(".", ",")} bónus (fx {selectedForecast.quantity.likelyBonusesRangeLabel})
            </strong>
            <span className="mono-num">
              P(≥2): {formatSlotProbabilityPct(selectedForecast.quantity.probAtLeast2Bonuses, 0)} · Méd. ~{selectedForecast.quantity.estimatedBonusAvgMult}x
            </span>
          </div>
          <div>
            <small>Fidedignidade dos Dados</small>
            <strong className="mono-num text-positive">
              {selectedFidelity.fidelityScore}% · {selectedFidelity.fidelityTier}
            </strong>
            <span className="mono-num">
              {selectedFidelity.dataSourceLabel} (±{selectedFidelity.frequencyUncertaintyPct}% → 1 em{" "}
              {selectedFidelity.meanSpinsConfidenceLow}–{selectedFidelity.meanSpinsConfidenceHigh} sp) ·{" "}
              {selectedFidelity.rtpStatusLabel} (pior caso -€{selectedFidelity.worstCaseHourlyLossEur.toFixed(2)}/h)
            </span>
          </div>
        </div>

        <div className="slots-rng-bench">
          <div className="slots-rng-reels">
            {[0, 1, 2, 3, 4].map((idx) => {
              const hasScatter =
                rngLastSpin && idx < rngLastSpin.scattersLanded;
              const isBonusHit = rngLastSpin?.kind === "bonus";
              return (
                <div
                  key={idx}
                  className={
                    isBonusHit && hasScatter
                      ? "slot-reel-cell is-bonus"
                      : hasScatter
                        ? "slot-reel-cell is-scatter"
                        : rngLastSpin?.kind === "base"
                          ? "slot-reel-cell is-win"
                          : "slot-reel-cell"
                  }
                >
                  <span className="mono-num">
                    {isBonusHit && hasScatter
                      ? "BÓNUS"
                      : hasScatter
                        ? "SCATTER"
                        : rngLastSpin
                          ? rngLastSpin.kind === "base"
                            ? "PRÉMIO"
                            : "—"
                          : "RNG"}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="slots-rng-controls">
            <button
              type="button"
              className="secondary-btn"
              disabled={rngHunting}
              onClick={() => stepLocalRng(1)}
            >
              <Play size={14} />
              <span>Rodar 1 Spin (€{selectedMetrics.effectiveSpinCost.toFixed(2)})</span>
            </button>
            <button
              type="button"
              className="secondary-btn"
              disabled={rngHunting}
              onClick={() => stepLocalRng(25)}
            >
              <FastForward size={14} />
              <span>Auto 25 Spins</span>
            </button>
            <button
              type="button"
              className="primary-btn"
              onClick={toggleHuntBonus}
            >
              <span>{rngHunting ? "Parar busca" : "Rodar até sair Bónus!"}</span>
            </button>
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                if (huntTimerRef.current) window.clearInterval(huntTimerRef.current);
                setRngHunting(false);
                setRngSpins(0);
                setRngBonuses(0);
                setRngWagered(0);
                setRngReturned(0);
                setRngLastSpin(null);
              }}
            >
              <RotateCcw size={14} />
              <span>Limpar</span>
            </button>
          </div>

          <div className="slots-rng-stats">
            <div>
              <small>Spins testados</small>
              <strong className="mono-num">{rngSpins}</strong>
            </div>
            <div>
              <small>Bónus atingidos</small>
              <strong className="mono-num text-positive">{rngBonuses}</strong>
            </div>
            <div>
              <small>Apostado (demo)</small>
              <strong className="mono-num">€{rngWagered.toFixed(2)}</strong>
            </div>
            <div>
              <small>Retorno simulado</small>
              <strong
                className={`mono-num ${rngReturned - rngWagered >= 0 ? "text-positive" : "text-danger"}`}
              >
                €{rngReturned.toFixed(2)}
              </strong>
            </div>
          </div>
        </div>

        {/* 2.000-Session Monte Carlo Breakdown */}
        {monteCarlo && (
          <div className="slot-mc-panel">
            <div className="subpanel-head">
              <div>
                <h3>Simulação Monte Carlo · 2.000 Sessões com €{sessionBudget}</h3>
                <p className="mono-num">
                  RTP Simulado {monteCarlo.simulatedRtpPct.toFixed(2).replace(".", ",")}% vs Alvo{" "}
                  {selectedEffectiveRtp.toFixed(2).replace(".", ",")}% · Probabilidade{" "}
                  {formatSlotProbabilityPct(selectedMetrics.perSpinProbability, 2)}/spin · Tempo médio{" "}
                  {formatDurationCompact(selectedMetrics.expectedSecondsToBonus)}.
                </p>
              </div>
              <button
                type="button"
                className="secondary-btn"
                onClick={() =>
                  setMonteCarlo(
                    runSlotMonteCarlo(selectedSlot, {
                      anteBetActive,
                      betPerSpin,
                      sessionBudget,
                      rtpOverride: selectedEffectiveRtp,
                      trials: 2000,
                    })
                  )
                }
              >
                <BarChart3 size={14} />
                <span>Simular novamente</span>
              </button>
            </div>

            <div className="slot-mc-summary">
              <div>
                <small>Sessões c/ ≥1 bónus (€{monteCarlo.budget})</small>
                <strong className="mono-num text-positive">
                  {formatSlotProbabilityPct(monteCarlo.sessionsWithBonusPct, 1)}
                </strong>
              </div>
              <div>
                <small>Média de spins jogados c/ banca</small>
                <strong className="mono-num">{monteCarlo.avgSpinsPlayed} spins</strong>
              </div>
              <div>
                <small>Mediana até 1.º bónus</small>
                <strong className="mono-num">
                  {monteCarlo.medianSpinsToBonus !== null
                    ? `${monteCarlo.medianSpinsToBonus} spins`
                    : "—"}
                </strong>
              </div>
              <div>
                <small>Pior espera (Percentil 90%)</small>
                <strong className="mono-num">
                  {monteCarlo.p90SpinsToBonus !== null
                    ? `${monteCarlo.p90SpinsToBonus} spins`
                    : "—"}
                </strong>
              </div>
              <div>
                <small>Risco de ruína ({selectedRisk.bankrollHealthLabel})</small>
                <strong
                  className={`mono-num ${
                    selectedRisk.riskOfRuinSessionPct >= 0.55 ? "text-danger" : "text-warning"
                  }`}
                >
                  {formatSlotProbabilityPct(selectedRisk.riskOfRuinSessionPct, 1)} · segura €
                  {selectedRisk.maxSafeBetPerSpinEur.toFixed(2).replace(".", ",")}/sp
                </strong>
              </div>
            </div>

            <div className="slot-mc-buckets">
              {[
                { label: "Bónus rápido (≤ 50 spins)", count: monteCarlo.buckets.fast },
                { label: "Janela média (51–150 spins)", count: monteCarlo.buckets.medium },
                { label: "Sessão longa (151–300 spins)", count: monteCarlo.buckets.long },
                { label: "> 300 spins ou banca esgotada", count: monteCarlo.buckets.veryLongOrNone },
              ].map((bucket) => {
                const share = bucket.count / monteCarlo.trials;
                return (
                  <div key={bucket.label} className="slot-mc-bucket-row">
                    <div className="slot-mc-bucket-head">
                      <span>{bucket.label}</span>
                      <span className="mono-num">{formatSlotProbabilityPct(share, 1)}</span>
                    </div>
                    <div className="slot-progress-track">
                      <div
                        className="slot-progress-fill"
                        style={{ transform: `scaleX(${Math.max(0.01, share)})` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export function SlotsRolloverAndHistory({
  slots,
  sessions,
  rtpOverrides,
  betPerSpin,
  anteBetActive,
  spinCadenceSeconds,
  liveClockStr,
  onClearAllSessions,
  onSelectSlot,
}: {
  slots: SlotEntry[];
  sessions: Record<string, SlotSessionStats>;
  rtpOverrides: Record<string, number>;
  betPerSpin: number;
  anteBetActive: boolean;
  spinCadenceSeconds: number;
  liveClockStr: string;
  onClearAllSessions: () => void;
  onSelectSlot: (slotId: string) => void;
}) {
  const [bonusAmount, setBonusAmount] = useState(40);
  const [rolloverMult, setRolloverMult] = useState(25);
  const [contributionPct, setContributionPct] = useState(100);

  const rolloverRanked = useMemo(() => {
    return slots
      .map((slot) =>
        computeRolloverAnalysis(slot, {
          bonusAmount,
          rolloverMultiplier: rolloverMult,
          contributionPct,
          betPerSpin,
          anteBetActive,
          rtpOverride: rtpOverrides[slot.id] ?? slot.rtpDefault,
        })
      )
      .sort(
        (a, b) =>
          b.expectedNetValue - a.expectedNetValue ||
          b.perSpinProbability - a.perSpinProbability
      );
  }, [slots, bonusAmount, rolloverMult, contributionPct, betPerSpin, anteBetActive, rtpOverrides]);

  const loggedRows = useMemo(() => {
    return Object.values(sessions)
      .filter((s) => s.spins > 0)
      .sort((a, b) => Date.parse(b.lastUpdatedAt) - Date.parse(a.lastUpdatedAt))
      .map((session) => {
        const slot = slots.find((item) => item.id === session.slotId);
        if (!slot) return null;
        const p = 1 / slot.bonusFrequencySpins;
        const empirical = session.bonuses / session.spins;
        const zScore = computeSessionZScore(session.bonuses, session.spins, p);
        const net = session.totalBonusReturned - session.totalWagered;
        return { slot, session, p, empirical, zScore, net };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [sessions, slots]);

  const handleDownloadCsv = () => {
    const csv = buildSlotSessionsCsv(slots, sessions, rtpOverrides);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `slots-betclic-registo-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="stack-lg">
      {/* Betclic Casino Bonus Rollover Calculator */}
      <section className="panel">
        <div className="panel-head slots-panel-head">
          <div>
            <h2>Calculadora de Rollover · Bónus de Casino Betclic</h2>
            <p>
              Atualizado às <span className="mono-num">{liveClockStr}</span> · Calcula o valor esperado (EV) real e o tempo estimado ao ritmo de <span className="mono-num">{spinCadenceSeconds}s/spin</span>.
            </p>
          </div>
          <span className="muted-inline">
            <Calculator size={15} />
          </span>
        </div>

        <div className="slots-rollover-inputs">
          <div className="slot-control-field">
            <label htmlFor="rollover-bonus-eur">Valor do Bónus (€)</label>
            <input
              id="rollover-bonus-eur"
              type="number" inputMode="decimal"
              min={5}
              max={1000}
              step={5}
              value={bonusAmount}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 1) setBonusAmount(v);
              }}
            />
          </div>

          <div className="slot-control-field">
            <label htmlFor="rollover-mult">Requisito de Rollover (x)</label>
            <input
              id="rollover-mult"
              type="number" inputMode="decimal"
              min={1}
              max={80}
              step={1}
              value={rolloverMult}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v >= 1) setRolloverMult(v);
              }}
            />
          </div>

          <div className="slot-control-field">
            <label htmlFor="rollover-contrib">Contribuição da Slot (%)</label>
            <select
              id="rollover-contrib"
              value={contributionPct}
              onChange={(e) => setContributionPct(Number(e.target.value))}
            >
              <option value={100}>100% (Slots padrão)</option>
              <option value={75}>75% (Contribuição parcial)</option>
              <option value={50}>50% (Slots alta RTP selecionadas)</option>
              <option value={20}>20% (Contribuição reduzida)</option>
            </select>
          </div>

          <div className="slot-control-field">
            <label>Volume Total a Apostar</label>
            <div className="slot-rollover-stat mono-num">
              €{((bonusAmount * rolloverMult) / (contributionPct / 100)).toFixed(2)}
            </div>
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table slots-data-table">
            <thead>
              <tr>
                <th>Slot (Ordenada por Melhor EV)</th>
                <th>Volatilidade</th>
                <th className="num">RTP</th>
                <th className="num">Spins Rollover</th>
                <th className="num">Tempo ({spinCadenceSeconds}s/sp)</th>
                <th className="num">Bónus Esperados</th>
                <th className="num">Perda Teórica</th>
                <th className="num">EV Líquido Bónus</th>
              </tr>
            </thead>
            <tbody>
              {rolloverRanked.slice(0, 15).map((row) => (
                <tr key={row.slot.id}>
                  <td>
                    <button
                      type="button"
                      className="ghost-btn compact-link-btn"
                      onClick={() => onSelectSlot(row.slot.id)}
                    >
                      {row.slot.name}
                    </button>
                    <div className="muted-label">{row.slot.provider}</div>
                  </td>
                  <td>{row.slot.volatility}</td>
                  <td className="num mono-num">{row.effectiveRtp.toFixed(2).replace(".", ",")}%</td>
                  <td className="num mono-num">{row.requiredSpins.toLocaleString("pt-PT")}</td>
                  <td className="num mono-num">
                    {formatDurationCompact(row.requiredSpins * spinCadenceSeconds)}
                  </td>
                  <td className="num mono-num">{row.expectedBonuses.toFixed(1)}</td>
                  <td className="num mono-num text-danger">-€{row.expectedLoss.toFixed(2)}</td>
                  <td
                    className={`num mono-num ${row.expectedNetValue >= 0 ? "text-positive" : "text-danger"}`}
                  >
                    {row.expectedNetValue >= 0 ? "+" : ""}€{row.expectedNetValue.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Real Betclic Session Ledger & CSV Export */}
      <section className="panel">
        <div className="panel-head slots-panel-head">
          <div>
            <h3>Histórico Real das Tuas Sessões na Betclic</h3>
            <p>
              Compara os bónus realmente obtidos nas tuas sessões com a frequência esperada (desvio Z em desvios-padrão σ).
            </p>
          </div>
          <div className="toolbar-actions">
            <button
              type="button"
              className="secondary-btn"
              disabled={loggedRows.length === 0}
              onClick={handleDownloadCsv}
            >
              <Download size={14} />
              <span>Exportar CSV</span>
            </button>
            <button
              type="button"
              className="ghost-btn"
              disabled={loggedRows.length === 0}
              onClick={onClearAllSessions}
            >
              <Trash2 size={14} />
              <span>Limpar histórico</span>
            </button>
          </div>
        </div>

        {loggedRows.length === 0 ? (
          <div className="slots-empty-state">
            <h3>Ainda sem sessões registadas</h3>
            <p>
              Na aba Monitor ao Segundo, utiliza os botões +1 Spin, +10 Spins e Saiu Bónus debaixo de cada slot para acompanhar a tua taxa real contra a probabilidade matemática.
            </p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table slots-data-table">
              <thead>
                <tr>
                  <th>Slot</th>
                  <th className="num">Spins</th>
                  <th className="num">Bónus</th>
                  <th className="num">Taxa Real vs Teórica</th>
                  <th className="num">Desvio (σ)</th>
                  <th className="num">Apostado</th>
                  <th className="num">Retorno Bónus</th>
                  <th className="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {loggedRows.map(({ slot, session, p, empirical, zScore, net }) => (
                  <tr key={slot.id}>
                    <td>
                      <strong>{slot.name}</strong>
                      <div className="muted-label">{slot.provider}</div>
                    </td>
                    <td className="num mono-num">{session.spins}</td>
                    <td className="num mono-num">{session.bonuses}</td>
                    <td className="num mono-num">
                      {formatSlotProbabilityPct(empirical, 2)} vs{" "}
                      {formatSlotProbabilityPct(p, 2)}
                    </td>
                    <td
                      className={`num mono-num ${
                        zScore === null
                          ? ""
                          : zScore >= 0
                            ? "text-positive"
                            : "text-warning"
                      }`}
                    >
                      {zScore === null ? "—" : `${zScore >= 0 ? "+" : ""}${zScore.toFixed(2)}σ`}
                    </td>
                    <td className="num mono-num">€{session.totalWagered.toFixed(2)}</td>
                    <td className="num mono-num">€{session.totalBonusReturned.toFixed(2)}</td>
                    <td
                      className={`num mono-num ${net >= 0 ? "text-positive" : "text-danger"}`}
                    >
                      {net >= 0 ? "+" : ""}€{net.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function SlotsAgentCouncilView({
  council,
  liveClockStr,
  elapsedSeconds,
  spinCadenceSeconds,
  sessionBudget,
  betPerSpin,
  anteBetActive = false,
  rtpOverrides = {},
  onSelectSlot,
}: {
  council: SlotAgentCouncilResult;
  liveClockStr: string;
  elapsedSeconds: number;
  spinCadenceSeconds: number;
  sessionBudget: number;
  betPerSpin: number;
  anteBetActive?: boolean;
  rtpOverrides?: Record<string, number>;
  onSelectSlot: (slotId: string) => void;
}) {
  const [familyFilter, setFamilyFilter] = useState<"Todas" | SlotAgentFamily>("Todas");
  const [agentQuery, setAgentQuery] = useState("");
  const [onlyActive, setOnlyActive] = useState(false);

  const visibleVotes = useMemo(() => {
    const q = agentQuery.trim().toLowerCase();
    return council.votes.filter((v) => {
      if (familyFilter !== "Todas" && v.agent.family !== familyFilter) return false;
      if (onlyActive && !v.active) return false;
      if (q) {
        const hay = `${v.agent.name} ${v.agent.family} ${v.agent.specialty} ${v.votedSlotName} ${v.rationale}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [council.votes, familyFilter, onlyActive, agentQuery]);

  const top = council.topPick;
  const liveTopForecast = useMemo(
    () => (top ? reclockSlotBonusForecast(top.forecast, Date.now()) : null),
    [top, liveClockStr]
  );
  const topFidelity = useMemo(
    () =>
      top
        ? computeSlotFidelityAudit(top.slot, {
            anteBetActive,
            betPerSpin,
            spinCadenceSeconds,
            rtpOverride: rtpOverrides[top.slot.id],
            session: top.session,
            metrics: top.metrics,
          })
        : null,
    [top, anteBetActive, betPerSpin, spinCadenceSeconds, rtpOverrides]
  );

  return (
    <div className="stack-lg">
      {/* Multi-Agent Executive Verdict */}
      <section className="panel">
        <div className="panel-head slots-panel-head">
          <div>
            <h2>
              Conselho de {council.totalAgents} Agentes Especialistas · Ao Segundo ({liveClockStr})
            </h2>
            <p className="mono-num">
              {council.activeVotingAgents}/{council.totalAgents} agentes ativos a calcular a cada 1s ·{" "}
              {council.abstainingAgents} em espera de amostra real (≥15 spins) · Banca €{sessionBudget} ({betPerSpin.toFixed(2).replace(".", ",")}€/spin) ·{" "}
              {formatDurationCompact(elapsedSeconds)} ({Math.floor(elapsedSeconds / Math.max(1, spinCadenceSeconds))} sp)
            </p>
          </div>
          {top && (
            <button
              type="button"
              className="primary-btn"
              onClick={() => onSelectSlot(top.slot.id)}
            >
              Simular #1 ({top.slot.name})
            </button>
          )}
        </div>

        {top && (
          <div className="slots-council-verdict">
            <div>
              <span className="muted-label">Escolha #1 do Conselho Agora</span>
              <strong>{top.slot.name}</strong>
              <span className="muted-label">
                {top.slot.seasonalTag === "Natal" ? "Especial Natal · " : ""}
                {top.slot.provider} · {top.verdictLabel}
              </span>
            </div>
            <div>
              <span className="muted-label">Consenso &amp; Certeza ({council.familySummaries.length} dep.)</span>
              <strong className="mono-num text-positive">
                {top.consensusScore.toFixed(1)}/100 · Certeza {council.certaintyIndexPct}%
              </strong>
              <span className="muted-label mono-num">
                {top.voteCount} votos #1 ({top.familyMajorityCount}/{council.familySummaries.length} famílias) · +{council.councilConsensusMargin.toFixed(1)} pts sobre #2
              </span>
            </div>
            <div>
              <span className="muted-label">Prob. Bónus, Bayes &amp; IC 95%</span>
              <strong className="mono-num">
                {formatSlotProbabilityPct(top.metrics.perSpinProbability, 2)} / spin
              </strong>
              <span className="muted-label mono-num">
                IC [{top.metrics.confidenceInterval95.lowerPct.toFixed(2).replace(".", ",")}%; {top.metrics.confidenceInterval95.upperPct.toFixed(2).replace(".", ",")}%] · RTP {top.effectiveRtp.toFixed(2).replace(".", ",")}%
              </span>
            </div>
            <div>
              <span className="muted-label">Banca €{sessionBudget} &amp; Limiares</span>
              <strong className="mono-num text-positive">
                {formatSlotProbabilityPct(top.metrics.budgetBonusWithBaseProbability, 1)}
              </strong>
              <span className="muted-label mono-num">
                50%: {top.metrics.spinsFor50Pct} sp · 90%: {top.metrics.spinsFor90Pct} sp · Acum.: {formatSlotProbabilityPct(top.metrics.liveElapsedBonusProbability, 2)}
              </span>
            </div>
            {liveTopForecast && (
              <div>
                <span className="muted-label">Hora Provável (Lisboa)</span>
                <strong className="mono-num text-positive">
                  {liveTopForecast.eta.bestWindowClockLabel}
                </strong>
                <span className="muted-label mono-num">
                  Média {liveTopForecast.eta.meanEtaClock} · P90 {liveTopForecast.eta.p90EtaClock}
                </span>
              </div>
            )}
            <div>
              <span className="muted-label">Situação até Bónus &amp; Qtd.</span>
              <strong className="mono-num">
                {top.forecast.quantity.expectedBonusesInBudget.toFixed(1).replace(".", ",")} bónus (fx {top.forecast.quantity.likelyBonusesRangeLabel})
              </strong>
              <span className="muted-label mono-num">
                {top.forecast.cycle.statusLabel} · ~{top.forecast.quantity.estimatedBonusAvgMult}x méd.
              </span>
            </div>
            {topFidelity && (
              <div>
                <span className="muted-label">Fidedignidade ({topFidelity.dataSourceLabel})</span>
                <strong className="mono-num text-positive">
                  {topFidelity.fidelityScore}% · {topFidelity.fidelityTier}
                </strong>
                <span className="muted-label mono-num">
                  1 em {topFidelity.meanSpinsConfidenceLow}–{topFidelity.meanSpinsConfidenceHigh} sp · {topFidelity.rtpStatusLabel}
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Specialist Families Breakdown */}
      <section className="panel">
        <div className="panel-head slots-panel-head">
          <div>
            <h3>
              Consenso por Família Especialista ({council.familySummaries.length} Departamentos × 8 Agentes = {council.totalAgents})
            </h3>
            <p>
              Clica numa família para filtrar os respetivos 8 agentes abaixo.
            </p>
          </div>
          <span className="muted-inline">
            <Users size={15} />
          </span>
        </div>

        <div className="slots-families-grid">
          {council.familySummaries.map((fam) => {
            const selected = familyFilter === fam.family;
            return (
              <button
                key={fam.family}
                type="button"
                className={selected ? "slots-family-card is-selected" : "slots-family-card"}
                onClick={() =>
                  setFamilyFilter((cur) => (cur === fam.family ? "Todas" : fam.family))
                }
              >
                <div className="slots-family-head">
                  <small>{fam.family}</small>
                  <span className="mono-num">
                    {fam.activeCount}/{fam.agentCount} ativos
                  </span>
                </div>
                <strong>{fam.topSlotName}</strong>
                <div className="slots-family-foot mono-num">
                  <span>Acordo: {fam.agreementPct}%</span>
                  <span>Confiança: {fam.avgConfidencePct}%</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Full Live Agent Ledger */}
      <section className="panel">
        <div className="panel-head slots-panel-head">
          <div>
            <h3>Monitor Individual dos {council.totalAgents} Agentes ({visibleVotes.length} visíveis)</h3>
            <p className="mono-num">
              Última deliberação ao segundo: {liveClockStr}. Cada agente vota independentemente segundo o seu critério matemático ou empírico.
            </p>
          </div>
          <div className="slots-agent-filters">
            <input
              type="search"
              placeholder="Filtrar agente ou slot…"
              value={agentQuery}
              onChange={(e) => setAgentQuery(e.target.value)}
            />
            <label className="slot-check-toggle">
              <input
                type="checkbox"
                checked={onlyActive}
                onChange={(e) => setOnlyActive(e.target.checked)}
              />
              <span>Só ativos</span>
            </label>
            {familyFilter !== "Todas" && (
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setFamilyFilter("Todas")}
              >
                Todas as famílias
              </button>
            )}
          </div>
        </div>

        <div className="table-scroll">
          <table className="data-table slots-data-table">
            <thead>
              <tr>
                <th className="num">#</th>
                <th>Agente Especialista</th>
                <th>Família</th>
                <th>Voto Agora (Betclic PT)</th>
                <th className="num">Confiança</th>
                <th>Fundamentação ao Segundo ({liveClockStr})</th>
              </tr>
            </thead>
            <tbody>
              {visibleVotes.map(({ agent, active, votedSlotId, votedSlotName, confidencePct, rationale }) => (
                <tr key={agent.id}>
                  <td className="num mono-num">
                    {String(agent.number).padStart(2, "0")}
                  </td>
                  <td>
                    <strong>{agent.name}</strong>
                    <div className="muted-label">{agent.specialty}</div>
                  </td>
                  <td>{agent.family}</td>
                  <td>
                    {active && votedSlotId ? (
                      <button
                        type="button"
                        className="ghost-btn compact-link-btn"
                        onClick={() => onSelectSlot(votedSlotId)}
                      >
                        {votedSlotName}
                      </button>
                    ) : (
                      <span className="muted-label">{votedSlotName}</span>
                    )}
                  </td>
                  <td
                    className={`num mono-num ${
                      !active ? "muted-label" : confidencePct >= 75 ? "text-positive" : ""
                    }`}
                  >
                    {active ? `${confidencePct}%` : "—"}
                  </td>
                  <td className="mono-num">{rationale}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

