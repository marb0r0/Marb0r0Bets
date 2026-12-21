import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import {
  Activity,
  BrainCircuit,
  ShieldCheck,
  Ticket,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  calculateLiveForecast,
  computeScoreDistributionSummary,
  LEAGUE_PRIORS,
  loadMatchDetails,
  scoreMatrix,
  topExactScores as computeTopExactScores,
  type LiveTelemetrySnapshot,
  type MatchDetail,
  type MatchView,
  forecastProbabilities,
} from "../lib/football";
import { evaluateQuarterAsianHandicap } from "../lib/forecast-ensemble";
import { runLiveMatchAgents, runMatchAgents, type MatchAgentContext } from "../lib/agent-engine";
import { synthesizeLiveCouncil, synthesizePreMatchCouncil } from "../lib/agent-intelligence";
import { RUNTIME_LIVE_COUNT, RUNTIME_PREGAME_COUNT } from "../lib/agents";
import type { AgentLearningState } from "../lib/agent-learning";
import { calibrateProbability, lineMovementAgent } from "../lib/agent-evolution";
import { runMarketDebate } from "../lib/market-debate";
import { superviseForecast } from "../lib/supervisor";
import { computeStakePct, gradeOpportunity, TIPSTER_STRICT } from "../lib/tipster-engine";
import { MODEL_EVIDENCE } from "../lib/model-evidence";
import BetclicOddsBox from "./BetclicOddsBox";
import { getExposureStatus } from "../lib/bankroll";
import { placeTipStakeOnServer } from "../lib/bankroll-remote";
import { addTipEntry } from "../lib/tip-journal";
import { computeClv } from "../lib/closing-line";
import type { ClosingLineItem } from "../lib/server-sync";
import { buildLiveMatchAiContext, buildPreMatchAiContext } from "../lib/ai-copilot";
import AgentCouncilPanel from "./AgentCouncilPanel";
import AICopilotCard from "./AICopilotCard";
import LiveValueCalculator from "./LiveValueCalculator";
import { loadHistoricalResults } from "../lib/historical-ledger";
import {
  buildMatchPropsForecast,
  loadMatchScorerAndTeamEvidence,
  type MatchScorerAndTeamEvidence,
  type PropCategorySection,
  type PropLineMarket,
} from "../lib/props-markets";
import { pct, type ForecastRecord, type SlipPick } from "../types";
import {
  calculateForecastMetrics,
  getLeagueMarketCalibrationMetrics,
  getMarketDegradationAlerts,
  getMarketRecoveryStatuses,
} from "../lib/calibration";

type Props = {
  match: MatchView | null;
  context: MatchAgentContext | null;
  externalDetail: MatchDetail | null;
  previousTelemetry?: LiveTelemetrySnapshot | null;
  degradedLiveCategories?: string[];
  agentLearningState?: AgentLearningState | null;
  closingLine: ClosingLineItem | null;
  records: ForecastRecord[];
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  onClose: () => void;
  onStateMutated?: () => void;
};

type XRayTab = "matrix" | "agents" | "context" | "markets";

const euro = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });

export default function MatchXRayModal({
  match: m,
  context,
  externalDetail,
  previousTelemetry,
  degradedLiveCategories,
  agentLearningState,
  closingLine,
  records,
  slip,
  togglePick,
  onClose,
  onStateMutated,
}: Props) {
  const [tab, setTab] = useState<XRayTab>("matrix");
  const [detailState, setDetailState] = useState<{ matchId: string; data: MatchDetail } | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [propEvidence, setPropEvidence] = useState<{
    matchId: string;
    data: MatchScorerAndTeamEvidence | null;
  } | null>(null);
  const [loadingPropsEvidence, setLoadingPropsEvidence] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [submittingStake, setSubmittingStake] = useState(false);
  const [stateTick, setStateTick] = useState(0);
  const [selectedSide, setSelectedSide] = useState<"1" | "X" | "2">("1");
  const [agentVoteFilter, setAgentVoteFilter] = useState<"all" | "1" | "X" | "2" | "neutro">("all");
  const [agentFamilyFilter, setAgentFamilyFilter] = useState<string>("all");
  const lastSideMatchIdRef = useRef<string | null>(null);
  const dialogRef = useFocusTrap<HTMLDivElement>(Boolean(m));

  useEffect(() => {
    setFeedback(null);
    setSubmittingStake(false);
    setTab("matrix");
    setDetailState(null);
    setPropEvidence(null);
    setAgentVoteFilter("all");
    setAgentFamilyFilter("all");
  }, [m?.id]);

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

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isModalOpen = Boolean(m);
  const attemptedDetailKeysRef = useRef<Set<string>>(new Set());
  const attemptedPropKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isModalOpen]);

  const matchId = m?.id ?? null;
  const leagueId = m?.leagueId ?? null;
  const phase = m?.phase ?? null;

  useEffect(() => {
    if (!matchId || !leagueId || !phase || externalDetail) return;
    const key = `${phase}:${leagueId}:${matchId}`;
    if (attemptedDetailKeysRef.current.has(key)) return;
    attemptedDetailKeysRef.current.add(key);
    let active = true;
    setLoadingDetail(true);
    void loadMatchDetails(leagueId, matchId, phase)
      .then((res) => {
        if (active) setDetailState({ matchId, data: res });
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [matchId, leagueId, phase, externalDetail]);

  const activeDetail =
    externalDetail ?? (detailState && detailState.matchId === matchId ? detailState.data : null);

  const homeName = m?.home ?? null;
  const awayName = m?.away ?? null;
  useEffect(() => {
    if (!matchId || !leagueId || !homeName || !awayName) return;
    const key = `${matchId}:${leagueId}:${homeName}:${awayName}`;
    if (attemptedPropKeysRef.current.has(key)) return;
    attemptedPropKeysRef.current.add(key);
    let active = true;
    setLoadingPropsEvidence(true);
    void loadMatchScorerAndTeamEvidence(leagueId, homeName, awayName)
      .then((data) => {
        if (active) setPropEvidence({ matchId, data });
      })
      .finally(() => {
        if (active) setLoadingPropsEvidence(false);
      });
    return () => {
      active = false;
    };
  }, [matchId, leagueId, homeName, awayName]);

  const matrix = useMemo(() => {
    if (!m) return [];
    const leagueRho = LEAGUE_PRIORS[m.leagueId]?.rho ?? -0.1;
    try {
      return scoreMatrix(m.homeXg, m.awayXg, leagueRho, 6);
    } catch {
      return [];
    }
  }, [m]);

  const topExactScores = useMemo(
    () =>
      matrix.length
        ? computeTopExactScores(matrix, 6).map((entry) => ({
            score: `${entry.home}–${entry.away}`,
            p: entry.probability,
            fairOdds: entry.fairOdds,
          }))
        : [],
    [matrix]
  );

  const scoreDistSummary = useMemo(
    () => (matrix.length ? computeScoreDistributionSummary(matrix) : null),
    [matrix]
  );

  const quarterAhHomeLines = useMemo(() => {
    if (!matrix.length) return [];
    const lines = [-0.75, -0.25, 0, 0.25, 0.75];
    return lines.map((line) => evaluateQuarterAsianHandicap(matrix, "home", line, 1.9));
  }, [matrix]);

  const maxMatrixProb = topExactScores[0]?.p ?? 0;

  const calibrationBundle = useMemo(() => {
    const global = calculateForecastMetrics(records);
    const leagueMetrics = m ? getLeagueMarketCalibrationMetrics(records, 30).filter((x) => x.league === m.league) : [];
    const degradation = getMarketDegradationAlerts(records, { windowSize: 30, minimumSample: 20 });
    const recovery = getMarketRecoveryStatuses(records, { windowSize: 30, minimumSample: 20 });
    const leagueDegraded = m
      ? [
          ...new Set([
            ...degradation.filter((d) => d.league === m.league && d.degraded).map((d) => d.market),
            ...recovery.filter((s) => s.league === m.league && s.status === "recovering").map((s) => s.market),
          ]),
        ]
      : [];
    return {
      snapshot: {
        observations: global.observations,
        brier: global.brier,
        logLoss: global.logLoss,
        degradedMarkets: leagueDegraded,
      },
      leagueMetrics,
      leagueDegraded,
    };
  }, [m, records]);

  const agentReport = useMemo(
    () =>
      m
        ? runMatchAgents(m, context, calibrationBundle.snapshot, {
            liveDetail: activeDetail,
            learningState: agentLearningState,
          })
        : null,
    [m, context, activeDetail, calibrationBundle.snapshot, agentLearningState]
  );
  const liveReport = useMemo(
    () =>
      m && m.phase === "in"
        ? runLiveMatchAgents(m, activeDetail, context, undefined, {
            previousTelemetry: previousTelemetry ?? null,
            degradedLiveCategories,
            learningState: agentLearningState,
          })
        : null,
    [m, activeDetail, context, previousTelemetry, degradedLiveCategories, agentLearningState]
  );
  const liveForecast = useMemo(
    () =>
      liveReport?.forecast ??
      (m && m.phase === "in"
        ? calculateLiveForecast(
            m,
            activeDetail?.statistics,
            activeDetail?.timeline,
            activeDetail?.lineups,
            previousTelemetry ?? null
          )
        : null),
    [m, activeDetail, liveReport, previousTelemetry]
  );
  const debate = useMemo(() => (m ? runMarketDebate(m, context) : null), [m, context]);

  const supervisor = useMemo(() => {
    if (!m || !agentReport) return null;
    return superviseForecast({
      match: `${m.home} vs ${m.away}`,
      forecast: agentReport.probabilities ?? forecastProbabilities(m),
      marketFair: m.consensus?.fairMarket ?? null,
      dataQuality: [
        ...(m.modelSource === "recent-form" ? ["Amostra histórica curta — a usar forma recente."] : []),
        ...(!m.odds ? ["Sem odds 1X2 publicadas."] : []),
      ],
      marketMetrics: calibrationBundle.leagueMetrics,
      degradedMarkets: calibrationBundle.leagueDegraded,
    });
  }, [m, agentReport, calibrationBundle]);

  const preCouncil = useMemo(
    () => (m && agentReport ? synthesizePreMatchCouncil(m, agentReport, context) : null),
    [m, agentReport, context]
  );

  const liveCouncil = useMemo(
    () => (m && liveReport ? synthesizeLiveCouncil(m, liveReport) : null),
    [m, liveReport]
  );

  const xrayPropsForecast = useMemo(() => {
    if (!m) return null;
    const historicalResults =
      typeof window === "undefined" ? [] : loadHistoricalResults(window.localStorage);
    const activeEvidence =
      propEvidence && propEvidence.matchId === m.id ? propEvidence.data : null;
    return buildMatchPropsForecast({
      match: m,
      historicalResults,
      adjustedXg:
        agentReport?.preMatchStudy?.adjustedXg ??
        (liveForecast ? liveForecast.remainingXg : { home: m.homeXg, away: m.awayXg }),
      lineups: activeDetail?.lineups ?? context?.lineups ?? null,
      liveDetail: activeDetail,
      scorerLeaders: context?.scorerLeaders ?? null,
      standings: context?.standings
        ? {
            homeRank: context.standings.homeRank,
            awayRank: context.standings.awayRank,
          }
        : null,
      isDerby: agentReport?.evolutionDiagnostics?.derby?.isDerby,
      evidence: activeEvidence,
    });
  }, [m, propEvidence, agentReport, liveForecast, activeDetail, context, stateTick]);

  const propLinesCount = xrayPropsForecast
    ? xrayPropsForecast.corners.lines.length +
      xrayPropsForecast.shotsOnTarget.lines.length +
      xrayPropsForecast.cards.lines.length +
      xrayPropsForecast.goalscorers.players.length
    : 0;

  useEffect(() => {
    if (!m) {
      lastSideMatchIdRef.current = null;
      return;
    }
    if (lastSideMatchIdRef.current === m.id) return;
    lastSideMatchIdRef.current = m.id;
    if (agentReport?.agentConsensus.topOutcome) {
      setSelectedSide(agentReport.agentConsensus.topOutcome);
    } else {
      const probs: Array<["1" | "X" | "2", number]> = [
        ["1", m.modelRaw.home],
        ["X", m.modelRaw.draw],
        ["2", m.modelRaw.away],
      ];
      probs.sort((a, b) => b[1] - a[1]);
      setSelectedSide(probs[0][0]);
    }
  }, [m?.id, m?.modelRaw.home, m?.modelRaw.draw, m?.modelRaw.away, agentReport?.agentConsensus.topOutcome]);

  if (!m) return null;

  const sideInfo = {
    "1": {
      label: m.home,
      rawProb: m.modelRaw.home,
      fairProb: m.consensus?.fairMarket.home ?? null,
      odds: m.odds?.home ?? null,
      openOdds: context?.lineMovement?.openHomeOdds ?? closingLine?.openOdds?.home ?? null,
      closeOdds: closingLine?.closingOdds?.home ?? context?.lineMovement?.closeHomeOdds ?? null,
    },
    X: {
      label: "Empate",
      rawProb: m.modelRaw.draw,
      fairProb: m.consensus?.fairMarket.draw ?? null,
      odds: m.odds?.draw ?? null,
      openOdds: context?.lineMovement?.openDrawOdds ?? closingLine?.openOdds?.draw ?? null,
      closeOdds: closingLine?.closingOdds?.draw ?? context?.lineMovement?.closeDrawOdds ?? null,
    },
    "2": {
      label: m.away,
      rawProb: m.modelRaw.away,
      fairProb: m.consensus?.fairMarket.away ?? null,
      odds: m.odds?.away ?? null,
      openOdds: context?.lineMovement?.openAwayOdds ?? closingLine?.openOdds?.away ?? null,
      closeOdds: closingLine?.closingOdds?.away ?? context?.lineMovement?.closeAwayOdds ?? null,
    },
  }[selectedSide];

  const calibrated =
    typeof window !== "undefined"
      ? calibrateProbability(window.localStorage, m.league, selectedSide, sideInfo.rawProb)
      : { probability: sideInfo.rawProb, note: "Sem calibração local." };

  const exposure =
    typeof window !== "undefined" && stateTick >= 0
      ? getExposureStatus(window.localStorage, TIPSTER_STRICT)
      : null;

  const oddVal = sideInfo.odds;
  const edge =
    sideInfo.fairProb !== null ? calibrated.probability - sideInfo.fairProb : null;
  const ev = oddVal !== null ? calibrated.probability * oddVal - 1 : null;
  const kellyPct =
    MODEL_EVIDENCE.validated && oddVal !== null ? computeStakePct(calibrated.probability, oddVal, TIPSTER_STRICT, 1) : 0;
  const kellyEuro = exposure ? +(exposure.bankroll * kellyPct).toFixed(2) : 0;
  const clv =
    oddVal !== null && sideInfo.closeOdds !== null
      ? computeClv(oddVal, sideInfo.closeOdds)
      : null;

  const lineSignal = lineMovementAgent({
    market: selectedSide,
    openOdds: sideInfo.openOdds,
    closeOdds: sideInfo.closeOdds ?? oddVal,
  });

  const graded =
    oddVal !== null && edge !== null && ev !== null
      ? gradeOpportunity({
          probability: calibrated.probability,
          odds: oddVal,
          edge,
          expectedValue: ev,
          consensusPct: agentReport ? agentReport.agentConsensus.consensusPct / 100 : null,
          historicalMatches: m.historicalMatches,
          modelBasis: m.modelSource,
          reliabilityGrade: agentReport?.reliabilityBreakdown?.grade ?? null,
        })
      : null;

  const registerKellyBet = async () => {
    if (typeof window === "undefined" || !oddVal || kellyPct <= 0 || submittingStake) return;
    setSubmittingStake(true);
    try {
      const tipId = `tip:${m.id}:${selectedSide}`;
      const res = await placeTipStakeOnServer(window.localStorage, {
        tipId,
        matchId: m.id,
        match: `${m.home} vs ${m.away}`,
        market: selectedSide,
        selection: sideInfo.label,
        odds: oddVal,
        stakePct: kellyPct,
        grade: graded?.grade ?? "B",
        league: m.league,
        probability: calibrated.probability,
        kickoff: m.kickoff,
      });
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        addTipEntry(window.localStorage, {
          id: tipId,
          matchId: m.id,
          match: `${m.home} vs ${m.away}`,
          league: m.league,
          market: selectedSide,
          selection: sideInfo.label,
          grade: graded?.grade ?? "B",
          probability: calibrated.probability,
          odds: oddVal,
          edge: edge ?? 0,
          expectedValue: ev ?? 0,
          stakePct: kellyPct,
          reasons: graded?.reasons.length ? graded.reasons : ["Registo via Raio-X"],
          cautions: graded?.cautions ?? [],
          capturedAt: new Date().toISOString(),
          kickoff: m.kickoff,
        });
        window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
        onStateMutated?.();
      }
    } finally {
      setSubmittingStake(false);
    }
  };

  const slipPick: SlipPick | null = oddVal
    ? {
        id: `${m.id}:${selectedSide}`,
        matchId: m.id,
        match: `${m.home} vs ${m.away}`,
        league: m.league,
        market: `${selectedSide} · ${sideInfo.label}`,
        selection: sideInfo.label,
        odds: oddVal,
        probability: calibrated.probability,
      }
    : null;
  const inSlip = slipPick ? slip.some((s) => s.id === slipPick.id) : false;

  const kickoffLabel = new Date(m.kickoff).toLocaleString("pt-PT", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="xray-overlay" role="dialog" aria-modal="true" aria-label={`Raio-X ${m.home} vs ${m.away}`}>
      <button type="button" className="xray-backdrop" aria-label="Fechar Raio-X" onClick={onClose} />
      <div className="xray-modal" ref={dialogRef}>
        <div className="xray-head">
          <div>
            <span className="eyebrow">
              {m.league} · {kickoffLabel} ·{" "}
              {m.phase === "in"
                ? `Em direto (${m.homeScore ?? 0}–${m.awayScore ?? 0})`
                : m.phase === "post"
                  ? `Terminado (${m.homeScore ?? 0}–${m.awayScore ?? 0})`
                  : "Pré-jogo"}
            </span>
            <h2>
              {m.home} vs {m.away}
            </h2>
            <p className="muted-inline">
              xG estimado {m.homeXg.toFixed(2)} – {m.awayXg.toFixed(2)} ·{" "}
              {m.modelSource === "historical-strength"
                ? `Força histórica (${m.historicalMatches} jogos)`
                : "Forma recente"}
            </p>
          </div>
          <button type="button" className="icon-ghost-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Secções do Raio-X">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "matrix"}
            className={tab === "matrix" ? "seg-tab active" : "seg-tab"}
            onClick={() => setTab("matrix")}
          >
            Matriz & Valor
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "agents"}
            className={tab === "agents" ? "seg-tab active" : "seg-tab"}
            onClick={() => setTab("agents")}
          >
            {m.phase === "in"
              ? liveReport?.totalAgents ?? RUNTIME_LIVE_COUNT
              : agentReport?.agentConsensus.totalAgents ?? RUNTIME_PREGAME_COUNT}{" "}
            Agentes & Debate
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "context"}
            className={tab === "context" ? "seg-tab active" : "seg-tab"}
            onClick={() => setTab("context")}
          >
            Contexto & Linha
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "markets"}
            className={tab === "markets" ? "seg-tab active" : "seg-tab"}
            onClick={() => setTab("markets")}
          >
            Mercados ({m.markets.length + propLinesCount})
          </button>
        </div>

        <div className="xray-body">
          {tab === "matrix" && (
            <div className="stack-lg">
              <div className="xray-side-bar">
                {(["1", "X", "2"] as const).map((side) => {
                  const p =
                    side === "1"
                      ? forecastProbabilities(m).home
                      : side === "X"
                        ? forecastProbabilities(m).draw
                        : forecastProbabilities(m).away;
                  const o =
                    side === "1"
                      ? m.odds?.home
                      : side === "X"
                        ? m.odds?.draw
                        : m.odds?.away;
                  return (
                    <button
                      type="button"
                      key={side}
                      className={selectedSide === side ? "xray-side-btn active" : "xray-side-btn"}
                      onClick={() => setSelectedSide(side)}
                    >
                      <span>
                        {side} · {side === "1" ? m.home : side === "X" ? "Empate" : m.away}
                      </span>
                      <strong className="mono-num">
                        {pct(p)} {o ? `· @${o.toFixed(2)}` : ""}
                      </strong>
                    </button>
                  );
                })}
              </div>

              {m.phase === "in" && liveReport && liveForecast && (
                <div className="subpanel-box">
                  <h4>
                    Projeção Live Condicionada (Min. {liveForecast.minute}&apos;
                    {liveForecast.addedMinutesEstimate ? ` +${liveForecast.addedMinutesEstimate}' est.` : ""}
                    {liveForecast.isHalfTime ? " · Intervalo" : ""})
                  </h4>
                  <p className="muted-inline mono-num">
                    <b>Probabilidades live 1X2:</b> Casa {pct(liveForecast.probabilities.home)} · Empate{" "}
                    {pct(liveForecast.probabilities.draw)} · Fora {pct(liveForecast.probabilities.away)} · Marcador projetado{" "}
                    {liveForecast.projectedFinal.home.toFixed(2)} – {liveForecast.projectedFinal.away.toFixed(2)}
                  </p>
                  {liveReport.liveStudy && (
                    <p className="muted-inline">
                      <b>Estudo Multi-Mercado ({liveReport.liveStudy.paceLabel} ×{liveReport.liveStudy.paceRatio.toFixed(2)}):</b>{" "}
                      {liveReport.liveStudy.bestPick ? (
                        <span className="text-positive">
                          Melhor prognóstico: {liveReport.liveStudy.bestPick.market} — {liveReport.liveStudy.bestPick.selection} ({pct(liveReport.liveStudy.bestPick.probability)}
                          {liveReport.liveStudy.bestPick.fairOdds ? ` · justa @${liveReport.liveStudy.bestPick.fairOdds.toFixed(2)}` : ""})
                        </span>
                      ) : (
                        liveReport.liveStudy.blockedReason ?? liveReport.liveStudy.studySummary
                      )}
                    </p>
                  )}
                  <p className="muted-inline">
                    <b>Supervisor Live ({liveReport.supervisor.decision}):</b>{" "}
                    {liveReport.supervisor.reason} · Fiabilidade Live {liveReport.reliabilityScore}/100 (
                    {liveReport.reliabilityBreakdown.grade})
                  </p>
                </div>
              )}

              <AICopilotCard
                task={m.phase === "in" ? "match_live" : "match_pre"}
                cacheKey={`xray:${m.id}:${m.phase}:${m.homeScore ?? ""}-${m.awayScore ?? ""}:${selectedSide}:${activeDetail ? "det" : "nodet"}:${context ? "ctx" : "noctx"}`}
                title={
                  m.phase === "in"
                    ? "Parecer IA em Direto"
                    : "Parecer IA Pré-Jogo (Raio-X Completo)"
                }
                subtitle={
                  m.phase === "in"
                    ? "Cruza telemetria live, ritmo, supervisor e mercados ao vivo."
                    : `Cruza Dixon–Coles, consenso dos ${RUNTIME_PREGAME_COUNT} agentes, disponibilidade clínica e movimento de linha.`
                }
                ctaLabel={m.phase === "in" ? "Analisar Direto com IA" : "Analisar Jogo com IA"}
                buildContext={() =>
                  m.phase === "in"
                    ? buildLiveMatchAiContext({
                        match: m,
                        detail: activeDetail,
                        liveReport,
                        externalOdd: sideInfo.odds,
                        selectedMarketLabel: `${selectedSide} · ${sideInfo.label}`,
                      })
                    : buildPreMatchAiContext({
                        match: m,
                        context,
                        agentReport,
                        supervisorDecision: supervisor?.decision ?? null,
                        supervisorReason: supervisor?.reason ?? null,
                        degradedMarkets: calibrationBundle.leagueDegraded,
                        openOdds: {
                          home: context?.lineMovement?.openHomeOdds ?? closingLine?.openOdds?.home ?? null,
                          draw: context?.lineMovement?.openDrawOdds ?? closingLine?.openOdds?.draw ?? null,
                          away: context?.lineMovement?.openAwayOdds ?? closingLine?.openOdds?.away ?? null,
                        },
                        closeOdds: {
                          home: closingLine?.closingOdds?.home ?? context?.lineMovement?.closeHomeOdds ?? null,
                          draw: closingLine?.closingOdds?.draw ?? context?.lineMovement?.closeDrawOdds ?? null,
                          away: closingLine?.closingOdds?.away ?? context?.lineMovement?.closeAwayOdds ?? null,
                        },
                      })
                }
              />

              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Prob. Calibrada</span>
                    <Activity size={16} />
                  </div>
                  <strong>{pct(calibrated.probability)}</strong>
                  <small>Bruta {pct(sideInfo.rawProb)} · {calibrated.note}</small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Edge vs Mercado</span>
                    <TrendingUp size={16} />
                  </div>
                  <strong className={edge !== null && edge > 0 ? "text-positive" : "text-warning"}>
                    {edge === null ? "—" : `${edge >= 0 ? "+" : ""}${pct(edge)}`}
                  </strong>
                  <small>
                    Mercado justo {sideInfo.fairProb !== null ? pct(sideInfo.fairProb) : "sem odds"}
                  </small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>¼-Kelly Sugerido</span>
                    <Wallet size={16} />
                  </div>
                  <strong>{kellyPct > 0 ? `${(kellyPct * 100).toFixed(2)}%` : "0%"}</strong>
                  <small>
                    {exposure
                      ? `${euro.format(kellyEuro)} de ${euro.format(exposure.bankroll)}`
                      : "Sem banca"}
                  </small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>EV / Grau</span>
                    <ShieldCheck size={16} />
                  </div>
                  <strong>
                    {ev === null ? "—" : `${ev >= 0 ? "+" : ""}${pct(ev)}`}
                  </strong>
                  <small>{!MODEL_EVIDENCE.validated ? "Modelo não validado: stake 0" : graded ? `Grau ${graded.grade}` : "Sem odds verificadas"}</small>
                </div>
              </div>

              {m.phase === "pre" && oddVal && (
                <div className="xray-actions-bar">
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={submittingStake || kellyPct <= 0 || (exposure ? !exposure.canBet : false)}
                    onClick={() => void registerKellyBet()}
                  >
                    <Wallet size={15} />
                    {submittingStake
                      ? "A registar..."
                      : `Registar na Banca (${euro.format(kellyEuro)})`}
                  </button>
                  {slipPick && (
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={() => togglePick(slipPick)}
                    >
                      <Ticket size={15} />
                      {inSlip ? "Remover do Boletim" : "Adicionar ao Boletim"}
                    </button>
                  )}
                  {feedback && (
                    <span className={feedback.ok ? "text-positive" : "text-danger"}>
                      {feedback.text}
                    </span>
                  )}
                </div>
              )}

              {m.phase === "pre" && <BetclicOddsBox key={m.id} match={m} slip={slip} togglePick={togglePick} />}

              {matrix.length > 0 && (
                <div className="two-col-grid">
                  <div>
                    <div className="subpanel-head">
                      <div>
                        <h3>Matriz de Marcador Exato (Dixon–Coles)</h3>
                        <p>Casa (linhas) × Fora (colunas) · 0 a 4 golos.</p>
                      </div>
                    </div>
                    <div className="score-matrix-grid">
                      <div className="matrix-corner" />
                      {[0, 1, 2, 3, 4].map((a) => (
                        <div className="matrix-axis" key={`col-${a}`}>
                          {a}
                        </div>
                      ))}
                      {[0, 1, 2, 3, 4].map((h) => (
                        <Fragment key={`row-${h}`}>
                          <div className="matrix-axis">
                            {h}
                          </div>
                          {[0, 1, 2, 3, 4].map((a) => {
                            const p = matrix[h]?.[a] ?? 0;
                            const alpha = Math.min(0.45, p * 3.2);
                            const isPeak = maxMatrixProb > 0 && Math.abs(p - maxMatrixProb) < 1e-6;
                            return (
                              <div
                                className={isPeak ? "matrix-cell is-max mono-num" : "matrix-cell mono-num"}
                                key={`${h}-${a}`}
                                style={{ backgroundColor: `rgba(184, 233, 148, ${alpha.toFixed(3)})` }}
                                title={`${h}–${a}: ${(p * 100).toFixed(2)}%`}
                              >
                                {(p * 100).toFixed(1)}%
                              </div>
                            );
                          })}
                        </Fragment>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="subpanel-head">
                      <div>
                        <h3>Marcadores mais prováveis</h3>
                        <p>
                          {scoreDistSummary
                            ? `xG total ${scoreDistSummary.expectedTotalGoals.toFixed(2)} · Modal ${scoreDistSummary.modalScore} · Entropia ${scoreDistSummary.entropyBits.toFixed(2)} bits`
                            : "Derivados da matriz conjunta."}
                        </p>
                      </div>
                    </div>
                    <div className="signal-list">
                      {topExactScores.map((item) => (
                        <div className="signal-row" key={item.score}>
                          <div className="signal-main">
                            <strong className="mono-num">{item.score}</strong>
                            <span>Resultado exato</span>
                          </div>
                          <div className="signal-nums">
                            <b>{(item.p * 100).toFixed(1)}%</b>
                            <span>Odd justa {item.fairOdds !== null ? item.fairOdds.toFixed(2) : "—"}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {quarterAhHomeLines.length > 0 && (
                <div className="subpanel-box">
                  <div className="clean-card-head">
                    <h4>Handicap Asiático de Quartos ({m.home})</h4>
                    <span className="muted-inline">
                      Liquidação exata da matriz Dixon-Coles (ρ={(LEAGUE_PRIORS[m.leagueId]?.rho ?? -0.1).toFixed(2)})
                    </span>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Linha</th>
                          <th className="num-col">Ganho</th>
                          <th className="num-col">½ Ganho</th>
                          <th className="num-col">Push</th>
                          <th className="num-col">½ Perda</th>
                          <th className="num-col">Perda</th>
                          <th className="num-col">Odd justa</th>
                        </tr>
                      </thead>
                      <tbody>
                        {quarterAhHomeLines.map((row) => (
                          <tr key={row.line}>
                            <td className="mono-num">
                              <strong>
                                {row.line > 0 ? `+${row.line}` : row.line === 0 ? "0 (DNB)" : row.line}
                              </strong>
                            </td>
                            <td className="mono-num num-col">{(row.winPct * 100).toFixed(1)}%</td>
                            <td className="mono-num num-col">{(row.halfWinPct * 100).toFixed(1)}%</td>
                            <td className="mono-num num-col">{(row.pushPct * 100).toFixed(1)}%</td>
                            <td className="mono-num num-col">{(row.halfLossPct * 100).toFixed(1)}%</td>
                            <td className="mono-num num-col">{(row.lossPct * 100).toFixed(1)}%</td>
                            <td className="mono-num num-col">
                              <strong>{row.fairOdds !== null ? row.fairOdds.toFixed(2) : "—"}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {m.phase === "pre" && agentReport?.preMatchStudy?.ouEvaluation && (
                <div className="subpanel-box">
                  <div className="clean-card-head">
                    <h4>Linha de Golos ESPN (Mais/Menos {agentReport.preMatchStudy.ouEvaluation.line})</h4>
                    <span className="muted-inline mono-num">
                      Modelo: Mais {pct(agentReport.preMatchStudy.ouEvaluation.overProb)} · Menos{" "}
                      {pct(agentReport.preMatchStudy.ouEvaluation.underProb)}
                    </span>
                  </div>
                  <div className="ms-odds-pick-row">
                    {(
                      [
                        {
                          key: "over",
                          label: `Mais de ${agentReport.preMatchStudy.ouEvaluation.line}`,
                          odds: agentReport.preMatchStudy.ouEvaluation.overOdds,
                          prob: agentReport.preMatchStudy.ouEvaluation.overProb,
                          ev: agentReport.preMatchStudy.ouEvaluation.overEv,
                        },
                        {
                          key: "under",
                          label: `Menos de ${agentReport.preMatchStudy.ouEvaluation.line}`,
                          odds: agentReport.preMatchStudy.ouEvaluation.underOdds,
                          prob: agentReport.preMatchStudy.ouEvaluation.underProb,
                          ev: agentReport.preMatchStudy.ouEvaluation.underEv,
                        },
                      ] as const
                    ).map((ou) => {
                      const ouId = `${m.id}:ou:${ou.key}:${agentReport.preMatchStudy!.ouEvaluation!.line}`;
                      const active = slip.some((s) => s.id === ouId);
                      return (
                        <button
                          key={ou.key}
                          type="button"
                          className={active ? "ms-odd-btn selected" : "ms-odd-btn"}
                          onClick={() =>
                            togglePick({
                              id: ouId,
                              matchId: m.id,
                              match: `${m.home} vs ${m.away}`,
                              league: m.league,
                              market: ou.label,
                              selection: ou.label,
                              odds: ou.odds,
                              probability: ou.prob,
                            })
                          }
                        >
                          <span>
                            {ou.label} ({ou.ev >= 0 ? "+" : ""}{(ou.ev * 100).toFixed(1)}% EV)
                          </span>
                          <strong>@ {ou.odds.toFixed(2)}</strong>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "agents" && m.phase === "in" && liveReport && (
            <div className="stack-lg">
              {liveCouncil && <AgentCouncilPanel synthesis={liveCouncil} />}

              <div className="notice-box tipster-notice">
                <BrainCircuit size={16} />
                <span>
                  <strong>Conselho Live ({liveReport.consensus.weightedConsensusPct.toFixed(1)}%):</strong>{" "}
                  {liveReport.supervisor.headline} · Fiabilidade Live {liveReport.reliabilityScore}/100 ({liveReport.reliabilityBreakdown.grade})
                </span>
              </div>

              <div className="notice-box">
                <ShieldCheck size={16} />
                <span>
                  <strong>Supervisor Live ({liveReport.supervisor.decision}):</strong>{" "}
                  {liveReport.supervisor.reason} — {liveReport.supervisor.recommendedAction}
                </span>
              </div>

              <div className="reliability-pillars mono-num">
                <span>Telemetria {liveReport.reliabilityBreakdown.telemetryScore}/30</span>
                <span>Prior {liveReport.reliabilityBreakdown.priorScore}/20</span>
                <span>Maturação {liveReport.reliabilityBreakdown.maturityScore}/20</span>
                <span>Onzes/Lances {liveReport.reliabilityBreakdown.syncScore}/15</span>
                <span>Integridade {liveReport.reliabilityBreakdown.integrityScore}/15</span>
              </div>

              {(() => {
                const liveTrapVetoes = liveReport.votes.filter(
                  (v) =>
                    v.id.startsWith("auto-live-") &&
                    v.status === "executed" &&
                    v.vote === "neutro" &&
                    v.confidence <= 0.44
                );
                if (liveReport.supervisor.cautions.length === 0 && liveTrapVetoes.length === 0) {
                  return null;
                }
                return (
                  <div className="subpanel-box">
                    <h4>
                      Alertas & Cautelas em Direto
                      {liveTrapVetoes.length > 0 ? ` · ${liveTrapVetoes.length} veto(s) anti-armadilha` : ""}
                    </h4>
                    {liveReport.supervisor.cautions.length > 0 && (
                      <p className="muted-inline">{liveReport.supervisor.cautions.join(" · ")}</p>
                    )}
                    {liveTrapVetoes.length > 0 && (
                      <p className="text-warning mt-xs">
                        Escudo anti-armadilha: {liveTrapVetoes.map((v) => v.reason).join(" · ")}
                      </p>
                    )}
                  </div>
                );
              })()}

              {liveReport.liveStudy && (
                <div className="subpanel-box">
                  <h4>
                    Estudo Individual do Jogo — Melhor Prognóstico ({liveReport.liveStudy.paceLabel} ×{liveReport.liveStudy.paceRatio.toFixed(2)})
                  </h4>
                  <p className="muted-inline">{liveReport.liveStudy.tacticalState}</p>
                  {liveReport.liveStudy.topOpportunities.length > 0 ? (
                    <div className="signal-list">
                      {liveReport.liveStudy.topOpportunities.map((opp, idx) => {
                        const liveSlipId = `${m.id}:live:${opp.id}`;
                        const liveInSlip = slip.some((s) => s.id === liveSlipId);
                        return (
                          <div className="signal-row" key={opp.id}>
                            <div className="signal-main">
                              <strong className={idx === 0 ? "text-positive" : undefined}>
                                {idx === 0 ? "★ Melhor prognóstico: " : ""}{opp.market} — {opp.selection}
                              </strong>
                              <span>
                                {opp.category} · {opp.thesis}
                              </span>
                            </div>
                            <div className="signal-nums">
                              <b className={idx === 0 ? "text-positive" : undefined}>
                                {pct(opp.probability)} {opp.fairOdds ? `(@${opp.fairOdds.toFixed(2)})` : ""}
                              </b>
                              <span>
                                {opp.confidenceLabel} ({opp.studyScore}/100) · Δ {opp.liveShiftPp >= 0 ? "+" : ""}{opp.liveShiftPp.toFixed(1)} p.p.
                                {opp.supportingAgentsCount ? ` · ${opp.supportingAgentsCount} ag.` : ""}
                                {opp.supportingAgentHitRate !== null && opp.supportingAgentHitRate !== undefined
                                  ? ` (${Math.round(opp.supportingAgentHitRate * 100)}% acerto)`
                                  : ""}
                              </span>
                              {opp.fairOdds !== null && (
                                <button
                                  type="button"
                                  className={liveInSlip ? "secondary-btn xray-trigger-btn mt-xs" : "primary-btn xray-trigger-btn mt-xs"}
                                  onClick={() =>
                                    togglePick({
                                      id: liveSlipId,
                                      matchId: m.id,
                                      match: `${m.home} vs ${m.away}`,
                                      league: m.league,
                                      market: opp.market,
                                      selection: opp.selection,
                                      odds: opp.fairOdds!,
                                      oddsSource: "fair",
                                      probability: opp.probability,
                                    })
                                  }
                                >
                                  <Ticket size={12} />
                                  {liveInSlip ? "No Boletim" : `Justa @${opp.fairOdds.toFixed(2)}`}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-warning">{liveReport.liveStudy.blockedReason ?? liveReport.liveStudy.studySummary}</p>
                  )}
                </div>
              )}

              {liveReport.liveStudy && liveReport.liveStudy.topOpportunities.length > 0 && (
                <LiveValueCalculator
                  match={m}
                  study={liveReport.liveStudy}
                  reliabilityScore={liveReport.reliabilityScore}
                />
              )}

              {liveReport.fairLiveMarkets.length > 0 && (
                <div className="subpanel-box">
                  <h4>Referências Justas do Modelo ao Vivo (Sem Odds Bookmaker)</h4>
                  <div className="details-stack">
                    {liveReport.fairLiveMarkets.map((mkt) => (
                      <p className="muted-inline mono-num" key={mkt.name}>
                        <b>{mkt.name}:</b> {pct(mkt.probability)}{" "}
                        {mkt.fairOdds ? `· Odd justa @${mkt.fairOdds.toFixed(2)}` : ""} · {mkt.tag}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {(() => {
                const liveFamilies = Array.from(new Set(liveReport.votes.map((v) => v.family)));
                const liveTotal = Math.max(1, liveReport.votes.length);
                const c1 = liveReport.votes.filter((v) => v.vote === "1").length;
                const cx = liveReport.votes.filter((v) => v.vote === "X").length;
                const c2 = liveReport.votes.filter((v) => v.vote === "2").length;
                const cn = liveTotal - c1 - cx - c2;
                const filteredLiveVotes = liveReport.votes.filter(
                  (v) =>
                    (agentVoteFilter === "all" || v.vote === agentVoteFilter) &&
                    (agentFamilyFilter === "all" || v.family === agentFamilyFilter)
                );
                return (
                  <div className="subpanel-box">
                    <div className="clean-card-head">
                      <h4>Distribuição dos {liveReport.totalAgents} Agentes Live</h4>
                      <span className="muted-inline mono-num">
                        1: {c1} · X: {cx} · 2: {c2} · Neutro/Espera: {cn}
                      </span>
                    </div>
                    <div className="xray-vote-bar" aria-label="Distribuição de votos live">
                      {c1 > 0 && <div className="xray-vote-seg v-1" style={{ width: `${(c1 / liveTotal) * 100}%` }} />}
                      {cx > 0 && <div className="xray-vote-seg v-x" style={{ width: `${(cx / liveTotal) * 100}%` }} />}
                      {c2 > 0 && <div className="xray-vote-seg v-2" style={{ width: `${(c2 / liveTotal) * 100}%` }} />}
                      {cn > 0 && <div className="xray-vote-seg v-n" style={{ width: `${(cn / liveTotal) * 100}%` }} />}
                    </div>
                    <div className="agent-filter-row">
                      {(["all", "1", "X", "2", "neutro"] as const).map((vf) => (
                        <button
                          key={vf}
                          type="button"
                          className={agentVoteFilter === vf ? "toggle-btn active" : "toggle-btn"}
                          onClick={() => setAgentVoteFilter(vf)}
                        >
                          {vf === "all" ? "Todos" : vf === "neutro" ? "Neutro" : `Voto ${vf}`}
                        </button>
                      ))}
                      <select
                        value={agentFamilyFilter}
                        onChange={(e) => setAgentFamilyFilter(e.target.value)}
                        aria-label="Filtrar família de agentes live"
                      >
                        <option value="all">Todas as famílias ({liveFamilies.length})</option>
                        {liveFamilies.map((fam) => (
                          <option key={fam} value={fam}>
                            {fam}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="agent-vote-list">
                      {filteredLiveVotes.map((v) => (
                        <div className="agent-vote-row" key={v.id}>
                          <span className="agent-vote-name">
                            {v.agent}
                            <small className="agent-family-sub">{v.family}</small>
                          </span>
                          <span className={`agent-vote-tag vote-${v.vote}`}>
                            {v.status === "waiting" ? "Espera" : v.vote}
                          </span>
                          <span className="agent-vote-reason">{v.reason}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {tab === "agents" && m.phase !== "in" && agentReport && (
            <div className="stack-lg">
              {preCouncil && <AgentCouncilPanel synthesis={preCouncil} />}

              <div className="notice-box tipster-notice">
                <BrainCircuit size={16} />
                <span>
                  <strong>Consenso ({agentReport.agentConsensus.consensusPct.toFixed(1)}%):</strong>{" "}
                  {agentReport.agentConsensus.summary} · Fiabilidade {agentReport.reliabilityScore}/100 ({agentReport.reliabilityBreakdown.grade})
                </span>
              </div>

              {agentReport.trustDiagnostics && (
                <div className="subpanel-box">
                  <h4>
                    Confiabilidade Geral: {agentReport.trustDiagnostics.overallTrustScore}/100 ({agentReport.trustDiagnostics.trustGrade})
                  </h4>
                  <div className="reliability-pillars mono-num mt-sm">
                    {agentReport.trustDiagnostics.crossModelAgreementPct !== null && (
                      <span>Acordo Modelos {agentReport.trustDiagnostics.crossModelAgreementPct.toFixed(1)}%</span>
                    )}
                    <span>{agentReport.trustDiagnostics.decisiveFamiliesCount} famílias decisivas</span>
                    <span>Calibração: {agentReport.trustDiagnostics.calibrationHealth}</span>
                    <span>Contexto: {agentReport.trustDiagnostics.contextFreshness}</span>
                  </div>
                  {agentReport.trustDiagnostics.activeRisks.length > 0 && (
                    <p className="text-warning mt-sm">
                      Riscos ativos: {agentReport.trustDiagnostics.activeRisks.join(" · ")}
                    </p>
                  )}
                  {agentReport.trustDiagnostics.protectiveAdjustments.length > 0 && (
                    <p className="muted-inline mt-xs">
                      Proteções aplicadas: {agentReport.trustDiagnostics.protectiveAdjustments.join(" · ")}
                    </p>
                  )}
                </div>
              )}

              {agentReport.precisionMeta && (
                <div className="subpanel-box">
                  <div className="clean-card-head">
                    <h4>
                      Escudo Meta-Quórum ·{" "}
                      <span
                        className={
                          agentReport.precisionMeta.tier === "Bloqueado"
                            ? "text-danger"
                            : agentReport.precisionMeta.tier === "Máxima Precisão"
                              ? "text-positive"
                              : "text-info"
                        }
                      >
                        {agentReport.precisionMeta.tier}
                      </span>
                    </h4>
                    <span className="muted-inline mono-num">
                      {agentReport.precisionMeta.agreeingFamilies}/{agentReport.precisionMeta.totalFamiliesWithVote} famílias ·{" "}
                      {agentReport.precisionMeta.trapVetoes} veto(s)
                    </span>
                  </div>
                  <p className="muted-inline">{agentReport.precisionMeta.summary}</p>
                  {agentReport.precisionMeta.vetoReasons.length > 0 && (
                    <p className="text-warning mt-xs">
                      Alertas anti-armadilha: {agentReport.precisionMeta.vetoReasons.join(" · ")}
                    </p>
                  )}
                </div>
              )}

              {supervisor && (
                <div className="notice-box">
                  <ShieldCheck size={16} />
                  <span>
                    <strong>Supervisor ({supervisor.decision}):</strong> {supervisor.reason}
                  </span>
                </div>
              )}

              {agentReport.decorrelatedConsensus && (
                <div className="notice-box">
                  <Activity size={16} />
                  <span>{agentReport.decorrelatedConsensus.summary}</span>
                </div>
              )}

              {agentReport.preMatchStudy && agentReport.preMatchStudy.topOpportunities.length > 0 && (
                <div className="subpanel-box">
                  <h4>
                    Estudo Multi-Mercado Pré-Jogo · {agentReport.preMatchStudy.tacticalProfile}
                  </h4>
                  <p className="muted-inline">
                    {agentReport.preMatchStudy.studySummary} · xG ajustado{" "}
                    <b className="mono-num">
                      {agentReport.preMatchStudy.adjustedXg.home.toFixed(2)} – {agentReport.preMatchStudy.adjustedXg.away.toFixed(2)}
                    </b>
                  </p>
                  <div className="signal-list">
                    {agentReport.preMatchStudy.topOpportunities.map((opp, idx) => {
                      const oppSlipId = `${m.id}:pre:${opp.id}`;
                      const oppInSlip = slip.some((s) => s.id === oppSlipId);
                      const effectiveOdd = opp.bookOdds ?? opp.fairOdds;
                      const oddSource: "book" | "fair" = opp.bookOdds !== null ? "book" : "fair";
                      return (
                        <div className="signal-row" key={`xray-pre-${opp.id}`}>
                          <div className="signal-main">
                            <strong className={idx === 0 ? "text-positive" : undefined}>
                              {idx === 0 ? "★ Melhor prognóstico: " : ""}{opp.market} — {opp.selection}
                            </strong>
                            <span>
                              {opp.category} · {opp.thesis}
                            </span>
                          </div>
                          <div className="signal-nums">
                            <b className={idx === 0 ? "text-positive" : undefined}>
                              {pct(opp.probability)}
                              {opp.bookOdds ? ` @${opp.bookOdds.toFixed(2)}` : opp.fairOdds ? ` (justa @${opp.fairOdds.toFixed(2)})` : ""}
                            </b>
                            <span>
                              {opp.confidenceLabel} ({opp.studyScore}/100)
                              {opp.expectedValue !== null ? ` · EV ${opp.expectedValue >= 0 ? "+" : ""}${(opp.expectedValue * 100).toFixed(1)}%` : ""}
                              {opp.supportingAgentsCount ? ` · ${opp.supportingAgentsCount} ag.` : ""}
                              {opp.supportingAgentHitRate !== null && opp.supportingAgentHitRate !== undefined
                                ? ` (${Math.round(opp.supportingAgentHitRate * 100)}% acerto)`
                                : ""}
                            </span>
                            {effectiveOdd !== null && (
                              <button
                                type="button"
                                className={oppInSlip ? "secondary-btn xray-trigger-btn mt-xs" : "primary-btn xray-trigger-btn mt-xs"}
                                onClick={() =>
                                  togglePick({
                                    id: oppSlipId,
                                    matchId: m.id,
                                    match: `${m.home} vs ${m.away}`,
                                    league: m.league,
                                    market: opp.market,
                                    selection: opp.selection,
                                    odds: effectiveOdd,
                                    oddsSource: oddSource,
                                    probability: opp.probability,
                                  })
                                }
                              >
                                <Ticket size={12} />
                                {oppInSlip
                                  ? "No Boletim"
                                  : oddSource === "book"
                                    ? `@ ${effectiveOdd.toFixed(2)}`
                                    : `Justa @${effectiveOdd.toFixed(2)}`}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {agentReport.evolutionDiagnostics && (
                <div className="subpanel-box">
                  <h4>Modelos & Contexto Avançado</h4>
                  <div className="details-stack">
                    {agentReport.evolutionDiagnostics.elo?.eligible && (
                      <p className="muted-inline mono-num">
                        <b>Elo Dinâmico:</b> {agentReport.evolutionDiagnostics.elo.homeElo} (+
                        {agentReport.evolutionDiagnostics.elo.homeFieldBonus} HFA) vs{" "}
                        {agentReport.evolutionDiagnostics.elo.awayElo} · Prob.{" "}
                        {pct(agentReport.evolutionDiagnostics.elo.eloProbHome)} /{" "}
                        {pct(agentReport.evolutionDiagnostics.elo.eloProbDraw)} /{" "}
                        {pct(agentReport.evolutionDiagnostics.elo.eloProbAway)}
                      </p>
                    )}
                    {agentReport.evolutionDiagnostics.zip && (
                      <p className="muted-inline mono-num">
                        <b>ZIP vs Dixon–Coles:</b> 0-0{" "}
                        {pct(agentReport.evolutionDiagnostics.zip.zipDraw)} empates · Δ0-0{" "}
                        {(agentReport.evolutionDiagnostics.zip.zeroZeroDeltaPp * 100).toFixed(2)} p.p. · Weibull c=
                        {agentReport.evolutionDiagnostics.weibullShape.toFixed(2)}
                      </p>
                    )}
                    {agentReport.evolutionDiagnostics.shin && (
                      <p className="muted-inline mono-num">
                        <b>Shin (z={agentReport.evolutionDiagnostics.shin.z.toFixed(4)}):</b>{" "}
                        {pct(agentReport.evolutionDiagnostics.shin.home)} /{" "}
                        {pct(agentReport.evolutionDiagnostics.shin.draw)} /{" "}
                        {pct(agentReport.evolutionDiagnostics.shin.away)}
                      </p>
                    )}
                    {agentReport.evolutionDiagnostics.asianHandicaps.length > 0 && (
                      <p className="muted-inline mono-num">
                        <b>Handicap Asiático Justo:</b>{" "}
                        {agentReport.evolutionDiagnostics.asianHandicaps
                          .slice(0, 4)
                          .map((ah) => `${ah.line} @${ah.fairOdds.toFixed(2)}`)
                          .join(" · ")}
                      </p>
                    )}
                    <p className="muted-inline">
                      <b>Fadiga & H2H:</b> Casa {agentReport.evolutionDiagnostics.restHome?.note ?? "—"} · Fora{" "}
                      {agentReport.evolutionDiagnostics.restAway?.note ?? "—"} · {agentReport.evolutionDiagnostics.h2h.note}
                    </p>
                  </div>
                </div>
              )}

              {debate && (
                <div className="subpanel-box">
                  <h4>Debate de Mercado (3 perfis)</h4>
                  <p className="muted-inline">
                    Decisão: <strong>{debate.decision}</strong> — {debate.reason}
                  </p>
                </div>
              )}

              {(() => {
                const preVotes = agentReport.agentConsensus.votes;
                const preFamilies = Array.from(new Set(preVotes.map((v) => v.family)));
                const preTotal = Math.max(1, preVotes.length);
                const c1 = agentReport.agentConsensus.breakdown["1"];
                const cx = agentReport.agentConsensus.breakdown.X;
                const c2 = agentReport.agentConsensus.breakdown["2"];
                const cn = agentReport.agentConsensus.breakdown.neutro;
                const filteredPreVotes = preVotes.filter(
                  (v) =>
                    (agentVoteFilter === "all" || v.vote === agentVoteFilter) &&
                    (agentFamilyFilter === "all" || v.family === agentFamilyFilter)
                );
                return (
                  <div className="subpanel-box">
                    <div className="clean-card-head">
                      <h4>Votação dos {agentReport.agentConsensus.totalAgents} Agentes</h4>
                      <span className="muted-inline mono-num">
                        1: {c1} · X: {cx} · 2: {c2} · Neutro: {cn}
                      </span>
                    </div>
                    <div className="xray-vote-bar" aria-label="Distribuição de votos pré-jogo">
                      {c1 > 0 && <div className="xray-vote-seg v-1" style={{ width: `${(c1 / preTotal) * 100}%` }} />}
                      {cx > 0 && <div className="xray-vote-seg v-x" style={{ width: `${(cx / preTotal) * 100}%` }} />}
                      {c2 > 0 && <div className="xray-vote-seg v-2" style={{ width: `${(c2 / preTotal) * 100}%` }} />}
                      {cn > 0 && <div className="xray-vote-seg v-n" style={{ width: `${(cn / preTotal) * 100}%` }} />}
                    </div>
                    <div className="agent-filter-row">
                      {(["all", "1", "X", "2", "neutro"] as const).map((vf) => (
                        <button
                          key={vf}
                          type="button"
                          className={agentVoteFilter === vf ? "toggle-btn active" : "toggle-btn"}
                          onClick={() => setAgentVoteFilter(vf)}
                        >
                          {vf === "all" ? "Todos" : vf === "neutro" ? "Neutro" : `Voto ${vf}`}
                        </button>
                      ))}
                      <select
                        value={agentFamilyFilter}
                        onChange={(e) => setAgentFamilyFilter(e.target.value)}
                        aria-label="Filtrar família de agentes"
                      >
                        <option value="all">Todas as famílias ({preFamilies.length})</option>
                        {preFamilies.map((fam) => (
                          <option key={fam} value={fam}>
                            {fam}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="agent-vote-list">
                      {filteredPreVotes.map((v) => (
                        <div className="agent-vote-row" key={v.id}>
                          <span className="agent-vote-name">
                            {v.agent}
                            <small className="agent-family-sub">{v.family}</small>
                          </span>
                          <span className={`agent-vote-tag vote-${v.vote}`}>{v.vote}</span>
                          <span className="agent-vote-reason">{v.reason}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {tab === "context" && (
            <div className="stack-lg">
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Movimento de Linha ({selectedSide})</span>
                    <TrendingUp size={16} />
                  </div>
                  <strong>
                    {sideInfo.openOdds ? sideInfo.openOdds.toFixed(2) : "—"} →{" "}
                    {oddVal ? oddVal.toFixed(2) : "—"}
                  </strong>
                  <small>{lineSignal.reason}</small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Linha de Fecho e CLV</span>
                    <ShieldCheck size={16} />
                  </div>
                  <strong className={clv !== null && clv > 0 ? "text-positive" : undefined}>
                    {sideInfo.closeOdds ? sideInfo.closeOdds.toFixed(2) : "A monitorizar"}
                    {clv !== null ? ` (${clv >= 0 ? "+" : ""}${(clv * 100).toFixed(1)}%)` : ""}
                  </strong>
                  <small>
                    {closingLine?.lockedAt
                      ? `Fecho capturado ${new Date(closingLine.lockedAt).toLocaleTimeString("pt-PT")}`
                      : "Captura automática no servidor ao kickoff"}
                  </small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Classificação</span>
                    <Users size={16} />
                  </div>
                  <strong>
                    {context?.standings?.homeRank ?? "—"}º vs {context?.standings?.awayRank ?? "—"}º
                  </strong>
                  <small>
                    {context?.standings
                      ? `${context.standings.homePoints ?? "—"} pts vs ${context.standings.awayPoints ?? "—"} pts`
                      : "Resumo competitivo em carregamento"}
                  </small>
                </div>
                <div className="kpi-card">
                  <div className="kpi-head">
                    <span>Baixas / Elenco</span>
                    <Activity size={16} />
                  </div>
                  <strong>
                    {context?.availability
                      ? `${context.availability.homeInjuries} vs ${context.availability.awayInjuries}`
                      : "—"}
                  </strong>
                  <small>
                    {context?.availability?.injuryNames.length
                      ? context.availability.injuryNames.slice(0, 3).join(", ")
                      : "Sem baixas reportadas na ESPN"}
                  </small>
                </div>
              </div>

              {loadingDetail && !activeDetail ? (
                <div className="empty-box">A carregar 11 iniciais e acontecimentos da ESPN…</div>
              ) : activeDetail ? (
                <div className="two-col-grid">
                  <div className="subpanel-box">
                    <h4>11 Iniciais</h4>
                    {activeDetail.lineups.home?.starters.length ||
                    activeDetail.lineups.away?.starters.length ? (
                      <div className="stack-md">
                        <p className="muted-inline">
                          <strong>{m.home}:</strong>{" "}
                          {activeDetail.lineups.home?.starters.map((p) => p.name).join(", ") || "Por confirmar"}
                        </p>
                        <p className="muted-inline">
                          <strong>{m.away}:</strong>{" "}
                          {activeDetail.lineups.away?.starters.map((p) => p.name).join(", ") || "Por confirmar"}
                        </p>
                      </div>
                    ) : (
                      <p className="muted-inline">Onzes ainda não publicados pela ESPN.</p>
                    )}
                  </div>
                  <div className="subpanel-box">
                    <h4>Acontecimentos ({activeDetail.timeline.length})</h4>
                    {activeDetail.timeline.length ? (
                      <div className="timeline-list">
                        {activeDetail.timeline.slice(-8).map((ev) => (
                          <div className="timeline-item" key={ev.id}>
                            <strong>{ev.clock || "—"}</strong>
                            <span className="timeline-event-text">{ev.text}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="muted-inline">Sem eventos registados.</p>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {tab === "markets" && (
            <div className="stack-lg">
              {xrayPropsForecast && (
                <div className="subpanel-box">
                  <div className="clean-card-head">
                    <h4>
                      Mercados Especiais (Cantos · Remates Enq. · Cartões · Jogador a Marcar)
                    </h4>
                    <span className="muted-inline">
                      {loadingPropsEvidence
                        ? "A carregar plantel e médias época ESPN…"
                        : `Estado: ${xrayPropsForecast.status} · Odds justas editáveis no Boletim`}
                    </span>
                  </div>

                  <div className="props-xray-grid">
                    {(
                      [
                        { title: "Cantos", section: xrayPropsForecast.corners },
                        { title: "Remates enquadrados", section: xrayPropsForecast.shotsOnTarget },
                        { title: "Cartões amarelos", section: xrayPropsForecast.cards },
                      ] as Array<{ title: string; section: PropCategorySection }>
                    ).map(({ title, section }) => (
                      <div className="props-section-card" key={title}>
                        <div className="clean-card-head">
                          <strong>{title}</strong>
                          {section.available && section.expectedTotal !== null && (
                            <span className="muted-inline mono-num">
                              Esp. {section.expectedHome?.toFixed(1)} – {section.expectedAway?.toFixed(1)} (Total{" "}
                              {section.expectedTotal.toFixed(1)})
                              {section.currentHome !== undefined
                                ? ` · Atual ${section.currentHome}–${section.currentAway ?? 0}`
                                : ""}
                            </span>
                          )}
                        </div>
                        <small className="muted-inline">{section.note}</small>
                        {!section.available ? (
                          <p className="muted-inline mt-xs">
                            Sem linhas disponíveis sem amostra real ESPN.
                          </p>
                        ) : (
                          <div className="props-lines-list">
                            {section.lines.slice(0, 8).map((line: PropLineMarket) => {
                              const propSlipId = `${m.id}:prop:${line.id}`;
                              const inSlip = slip.some((s) => s.id === propSlipId);
                              return (
                                <div className="props-line-row" key={line.id}>
                                  <div className="props-line-meta">
                                    <span>{line.market}</span>
                                    <small className="mono-num">
                                      {pct(line.probability)} · justa @{line.fairOdds.toFixed(2)}
                                    </small>
                                  </div>
                                  <button
                                    type="button"
                                    className={inSlip ? "secondary-btn xray-trigger-btn" : "primary-btn xray-trigger-btn"}
                                    onClick={() =>
                                      togglePick({
                                        id: propSlipId,
                                        matchId: m.id,
                                        match: `${m.home} vs ${m.away}`,
                                        league: m.league,
                                        market: line.market,
                                        selection: line.selection,
                                        odds: line.fairOdds,
                                        oddsSource: "fair",
                                        probability: line.probability,
                                        sport: "football",
                                      })
                                    }
                                  >
                                    <Ticket size={12} />
                                    {inSlip ? "No Boletim" : `+ Boletim @${line.fairOdds.toFixed(2)}`}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}

                    <div className="props-section-card">
                      <div className="clean-card-head">
                        <strong>Jogador a marcar</strong>
                        <span className="muted-inline mono-num">
                          xG {xrayPropsForecast.goalscorers.homeTeamXg.toFixed(2)} –{" "}
                          {xrayPropsForecast.goalscorers.awayTeamXg.toFixed(2)}
                        </span>
                      </div>
                      <small className="muted-inline">{xrayPropsForecast.goalscorers.note}</small>
                      {!xrayPropsForecast.goalscorers.available ? (
                        <p className="muted-inline mt-xs">
                          {loadingPropsEvidence
                            ? "A consultar plantéis e golos individuais reais na ESPN…"
                            : xrayPropsForecast.goalscorers.note}
                        </p>
                      ) : (
                        <div className="props-lines-list">
                          {xrayPropsForecast.goalscorers.players.slice(0, 10).map((line) => {
                            const propSlipId = `${m.id}:prop:${line.id}`;
                            const inSlip = slip.some((s) => s.id === propSlipId);
                            const pi = line.playerInfo;
                            const metaBits = [
                              pi?.team,
                              pi?.position,
                              pi?.starter ? "Titular" : "Plantel",
                              pi?.seasonGoals !== undefined && pi?.seasonApps
                                ? `${pi.seasonGoals}g/${pi.seasonApps}j`
                                : pi?.seasonGoals !== undefined
                                  ? `${pi.seasonGoals}g`
                                  : null,
                            ].filter(Boolean);
                            return (
                              <div className="props-line-row" key={line.id}>
                                <div className="props-line-meta">
                                  <span>
                                    {line.selection}
                                    {pi?.scoredLive ? " (Já marcou)" : ""}
                                  </span>
                                  <small className="mono-num">
                                    {metaBits.join(" · ")} · {pct(line.probability)} · justa @
                                    {line.fairOdds.toFixed(2)}
                                  </small>
                                </div>
                                <button
                                  type="button"
                                  className={inSlip ? "secondary-btn xray-trigger-btn" : "primary-btn xray-trigger-btn"}
                                  onClick={() =>
                                    togglePick({
                                      id: propSlipId,
                                      matchId: m.id,
                                      match: `${m.home} vs ${m.away}`,
                                      league: m.league,
                                      market: line.market,
                                      selection: line.selection,
                                      odds: line.fairOdds,
                                      oddsSource: "fair",
                                      probability: line.probability,
                                      sport: "football",
                                    })
                                  }
                                >
                                  <Ticket size={12} />
                                  {inSlip ? "No Boletim" : `+ Boletim @${line.fairOdds.toFixed(2)}`}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="market-groups-grid">
                {Array.from(new Set(m.markets.map((x) => x.group))).map((group) => (
                  <div className="market-group-box" key={group}>
                    <h4>{group}</h4>
                    <div className="market-kv-list">
                      {m.markets
                        .filter((x) => x.group === group)
                        .map((item) => (
                          <div className="market-kv" key={item.name}>
                            <span>{item.name}</span>
                            <b>{pct(item.probability)}</b>
                          </div>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
