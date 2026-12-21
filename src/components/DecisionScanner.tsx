import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Award,
  BookPlus,
  Crosshair,
  Download,
  Search,
  ShieldCheck,
  Target,
  Ticket,
  TrendingUp,
  Wallet,
} from "lucide-react";
import type { Board, MatchView } from "../lib/football";
import { toSafeCsv } from "../lib/csv";
import {
  buildDecisionScan,
  buildLeagueRoiMap,
  calculateHistoricalLeagueMarketPerformance,
  calculateHistoricalMarketPerformance,
} from "../lib/decision-engine";
import { gradeLabel, TIPSTER_STRICT, type ConfidenceGrade } from "../lib/tipster-engine";
import { MODEL_EVIDENCE, UNVALIDATED_MODEL_NOTE } from "../lib/model-evidence";
import { addTipEntry, loadTipJournal } from "../lib/tip-journal";
import type { LineAlert } from "../lib/line-alerts";
import { collectLineAlerts } from "../lib/line-alerts";
import {
  loadMatchAgentContext,
  runAgentsForBoard,
  type MatchAgentContext,
} from "../lib/agent-engine";
import type { PrecisionMetaConsensus } from "../lib/autonomous-agents";
import type { AgentLearningState } from "../lib/agent-learning";
import {
  filterCorrelatedCandidates,
  updateCalibrationFromJournal,
} from "../lib/agent-evolution";
import {
  applyTipsterRulesToCandidates,
  isPaused,
  loadDiscipline,
  registerActionableTip,
  type RuleDecision,
} from "../lib/tipster-rules";
import { captureClosingFromMatches, captureEntryOdds } from "../lib/closing-line";
import { buildSessionKpis, formatSessionLine } from "../lib/tipster-session";
import { refineEngineConsensusPct } from "../lib/agent-quality";
import { getExposureStatus, loadBankroll, loadBankrollBets } from "../lib/bankroll";
import { placeTipStakeOnServer } from "../lib/bankroll-remote";
import { buildFamilyReliabilityMap } from "../lib/agent-family-stats";
import { autoSettleTipsFromMatchesOnServer } from "../lib/auto-settle";
import { loadHistoricalResults } from "../lib/historical-ledger";
import {
  buildHighAccuracyCorePicks,
  enhanceDecisionCandidates,
} from "../lib/high-accuracy";
import { HIT_RATE_NOTE } from "../lib/market-calibration";
import { evaluatePortfolioRisk } from "../lib/portfolio-risk";
import { runScannerClosingTick } from "../lib/scanner-side-effects";
import type { ClosingLineItem } from "../lib/server-sync";
import type { ForecastRecord, SlipPick } from "../types";
import { notifyActionableTips, notifyStrongConsensus } from "../lib/app-notifications";
import { buildScannerAiContext } from "../lib/ai-copilot";
import { optimizeSimultaneousPortfolio } from "../lib/portfolio-optimizer";
import AICopilotCard from "./AICopilotCard";

type Props = {
  matches: MatchView[];
  records: ForecastRecord[];
  board: Board | null;
  consensusMap?: Record<string, number>;
  precisionMetaByMatch?: Record<string, PrecisionMetaConsensus>;
  lineAlerts?: LineAlert[];
  agentContexts?: Record<string, MatchAgentContext | null>;
  agentLearningState?: AgentLearningState | null;
  closingLines?: Record<string, ClosingLineItem>;
  slip?: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  onInspectMatch?: (matchId: string) => void;
};

const percent = (value: number | null) =>
  value === null ? "—" : (value * 100).toFixed(1) + "%";
const marketName = (market: "1" | "X" | "2") =>
  market === "1" ? "Vitória casa" : market === "X" ? "Empate" : "Vitória fora";

function GradeCode({ grade }: { grade: ConfidenceGrade }) {
  const cls =
    grade === "A+"
      ? "grade-text is-aplus"
      : grade === "A"
        ? "grade-text is-a"
        : grade === "B"
          ? "grade-text is-b"
          : "grade-text is-c";
  return <span className={cls}>{grade}</span>;
}

export default function DecisionScanner({
  matches,
  records,
  board,
  consensusMap: consensusMapProp,
  precisionMetaByMatch: precisionMetaByMatchProp,
  lineAlerts: lineAlertsProp,
  agentContexts: agentContextsProp,
  agentLearningState,
  closingLines,
  slip = [],
  togglePick,
  onInspectMatch,
}: Props) {
  const [tipsterMode, setTipsterMode] = useState(true);
  const [onlyAPlus, setOnlyAPlus] = useState(false);
  const [antiCorrelation, setAntiCorrelation] = useState(false);
  const [activeDesk, setActiveDesk] = useState<"all" | "core" | "value">("all");
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [leagueFilter, setLeagueFilter] = useState("all");
  const [sortBy, setSortBy] = useState<"score" | "probability" | "ev">("score");
  const [journalMsg, setJournalMsg] = useState("");
  const [bankMsg, setBankMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [placingKey, setPlacingKey] = useState<string | null>(null);
  const [localContexts, setLocalContexts] = useState<Record<string, MatchAgentContext | null>>({});
  const [sessionTick, setSessionTick] = useState(0);
  const enrichedRef = useRef<Set<string>>(new Set());
  // Track processed batch signatures and individual journal keys so A->B->A oscillation cannot re-trigger.
  const autoJournalSignatureRef = useRef<string>("");
  const seenJournalBatchSigsRef = useRef<Set<string>>(new Set());
  const seenJournalEntryKeysRef = useRef<Set<string>>(new Set());
  const lastAutoSettleSigRef = useRef<string>("");

  const matchById = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => setSessionTick((t) => t + 1);
    window.addEventListener("marb0ro:state-updated", sync);
    window.addEventListener("marb0ro:hydrated", sync);
    return () => {
      window.removeEventListener("marb0ro:state-updated", sync);
      window.removeEventListener("marb0ro:hydrated", sync);
    };
  }, []);


  useEffect(() => {
    if (typeof window === "undefined" || !matches.length) return;
    try {
      captureClosingFromMatches(window.localStorage, matches, { minutesBeforeKickoff: 20 });
    } catch {
      /* storage */
    }
  }, [matches, sessionTick]);

  // Keep empirical league×market calibration table synchronized whenever ledger updates
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      updateCalibrationFromJournal(window.localStorage);
    } catch {
      /* storage unavailable */
    }
  }, [sessionTick, matches.length]);

  useEffect(() => {
    if (typeof window === "undefined" || !matches.length) return;
    const postSig = matches
      .filter((m) => m.phase === "post")
      .map((m) => `${m.id}:${m.homeScore ?? ""}-${m.awayScore ?? ""}`)
      .join("|");
    if (!postSig || postSig === lastAutoSettleSigRef.current) return;
    lastAutoSettleSigRef.current = postSig;
    let active = true;
    const history = loadHistoricalResults(window.localStorage);
    void autoSettleTipsFromMatchesOnServer(window.localStorage, matches, history).then((report) => {
      if (!active || report.settled === 0) return;
      setJournalMsg(`Liquidação automática: ${report.settled} tip(s) · ${report.won}V ${report.lost}D`);
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      window.setTimeout(() => setJournalMsg(""), 5000);
    });
    return () => {
      active = false;
    };
  }, [matches]);

  useEffect(() => {
    if (agentContextsProp) return;
    const pre = matches
      .filter((m) => m.phase === "pre")
      .sort(
        (a, b) =>
          (b.odds ? 2 : 0) +
          (b.modelSource === "historical-strength" ? 1 : 0) -
          ((a.odds ? 2 : 0) + (a.modelSource === "historical-strength" ? 1 : 0))
      )
      .slice(0, 12)
      .filter((m) => !enrichedRef.current.has(m.id));
    if (!pre.length) return;
    for (const m of pre) enrichedRef.current.add(m.id);
    void Promise.all(
      pre.map(async (m) => [m.id, await loadMatchAgentContext(m.leagueId, m.id)] as const)
    ).then((results) => {
      setLocalContexts((prev) => {
        const next = { ...prev };
        for (const [id, ctx] of results) next[id] = ctx;
        return next;
      });
    });
  }, [matches, agentContextsProp]);

  const contexts = agentContextsProp ?? localContexts;

  const familyReliability = useMemo(() => {
    if (typeof window === "undefined") return {} as Record<string, number>;
    return buildFamilyReliabilityMap(window.localStorage);
  }, [sessionTick]);

  const agentReports = useMemo(
    () =>
      runAgentsForBoard(matches, contexts, undefined, {
        learningState: agentLearningState,
      }),
    [matches, contexts, agentLearningState]
  );

  const derivedConsensus = useMemo(() => {
    if (consensusMapProp && Object.keys(consensusMapProp).length > 0) return consensusMapProp;
    const map: Record<string, number> = {};
    for (const r of agentReports) {
      const votes = r.agentConsensus?.votes ?? [];
      if (votes.length >= 3) {
        const refined = refineEngineConsensusPct(votes, familyReliability);
        if (refined.side && refined.consensusPct > 0) {
          map[r.matchId] = refined.consensusPct;
          continue;
        }
      }
      const pct = r.agentConsensus?.consensusPct;
      if (typeof pct === "number" && Number.isFinite(pct) && pct > 0) {
        map[r.matchId] = pct > 1 ? pct / 100 : pct;
      }
    }
    return map;
  }, [agentReports, consensusMapProp, familyReliability]);

  const derivedAlerts = useMemo(() => {
    if (lineAlertsProp && lineAlertsProp.length > 0) return lineAlertsProp;
    const inputs = matches
      .filter((m) => m.phase === "pre")
      .map((m) => {
        const lm = contexts[m.id]?.lineMovement;
        const cl = closingLines?.[m.id];
        return {
          matchId: m.id,
          match: `${m.home} vs ${m.away}`,
          openHomeOdds: lm?.openHomeOdds ?? cl?.openOdds?.home ?? null,
          closeHomeOdds: lm?.closeHomeOdds ?? cl?.closingOdds?.home ?? m.odds?.home ?? null,
          openDrawOdds: lm?.openDrawOdds ?? cl?.openOdds?.draw ?? null,
          closeDrawOdds: lm?.closeDrawOdds ?? cl?.closingOdds?.draw ?? m.odds?.draw ?? null,
          openAwayOdds: lm?.openAwayOdds ?? cl?.openOdds?.away ?? null,
          closeAwayOdds: lm?.closeAwayOdds ?? cl?.closingOdds?.away ?? m.odds?.away ?? null,
        };
      });
    return collectLineAlerts(inputs);
  }, [matches, contexts, closingLines, lineAlertsProp]);

  const derivedPrecisionMeta = useMemo(() => {
    if (precisionMetaByMatchProp && Object.keys(precisionMetaByMatchProp).length > 0) {
      return precisionMetaByMatchProp;
    }
    const map: Record<string, PrecisionMetaConsensus> = {};
    for (const r of agentReports) {
      if (r.precisionMeta) map[r.matchId] = r.precisionMeta;
    }
    return map;
  }, [agentReports, precisionMetaByMatchProp]);

  const consensusMap = derivedConsensus;
  const precisionMetaMap = derivedPrecisionMeta;
  const lineAlerts = derivedAlerts;
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const items: Array<{ match: string; selection: string; probability: number; matchId: string }> = [];
      for (const r of agentReports) {
        const pct = consensusMap[r.matchId];
        if (typeof pct !== "number" || pct < 0.75) continue;
        const m = matchById.get(r.matchId);
        const outcome = r.agentConsensus?.topOutcome;
        const probability = r.probabilities?.[outcome === "1" ? "home" : outcome === "2" ? "away" : "draw"];
        if (!outcome || probability === undefined) continue;
        const selection =
          outcome === "1"
            ? m?.home ?? "Casa"
            : outcome === "2"
              ? m?.away ?? "Fora"
              : outcome === "X"
                ? "Empate"
                : r.agentConsensus?.topSelection ?? "Consenso";
        items.push({
          matchId: r.matchId,
          match: m ? `${m.home} vs ${m.away}` : r.match || r.matchId,
          selection: String(selection),
          probability,
        });
      }
      if (items.length) notifyStrongConsensus(items, window.localStorage);
    } catch {
      /* optional */
    }
  }, [agentReports, consensusMap, sessionTick, matchById]);



  const discipline = useMemo(
    () => (typeof window === "undefined" ? null : loadDiscipline(window.localStorage)),
    [matches.length, tipsterMode, onlyAPlus, sessionTick]
  );

  const exposure = useMemo(() => {
    if (typeof window === "undefined") return null;
    return getExposureStatus(window.localStorage);
  }, [sessionTick]);

  const sessionLine = useMemo(() => {
    if (typeof window === "undefined") return "";
    const k = buildSessionKpis(window.localStorage, {
      consensusMap,
      preMatchCount: matches.filter((m) => m.phase === "pre").length,
    });
    return formatSessionLine(k);
  }, [consensusMap, matches, sessionTick]);

  const leagueRoiMap = useMemo(() => buildLeagueRoiMap(records, 0.55, 1.5, 20), [records]);

  const scan = useMemo(
    () =>
      buildDecisionScan(matches, {
        feedStatus: board?.feedStatus,
        generatedAt: board?.generatedAt,
        tipsterMode,
        leagueRoiMap,
        consensusMap,
      }),
    [matches, board?.feedStatus, board?.generatedAt, tipsterMode, leagueRoiMap, consensusMap]
  );

  const ruled = useMemo(() => {
    const baseList: Array<(typeof scan.candidates)[number] & { ruleDecision: RuleDecision | null }> =
      !tipsterMode || !discipline
        ? scan.candidates.map((c) => ({
            ...c,
            ruleDecision: null,
            recommendedStakePct: c.recommendedStakePct,
          }))
        : applyTipsterRulesToCandidates(
            scan.candidates.map((c) => ({
              ...c,
              consensusPct: consensusMap?.[c.matchId] ?? null,
            })),
            { discipline, leagueRoiMap, onlyAPlus }
          );

    const enhanced = enhanceDecisionCandidates(baseList, {
      matches,
      agentContexts: contexts,
      closingLines,
      consensusMap,
      precisionMetaByMatch: precisionMetaMap,
      storage: typeof window === "undefined" ? null : window.localStorage,
    }).sort((a, b) => b.qualityScore - a.qualityScore || b.adjustedExpectedValue - a.adjustedExpectedValue);

    return antiCorrelation ? filterCorrelatedCandidates(enhanced, 1) : enhanced;
  }, [
    scan.candidates,
    tipsterMode,
    discipline,
    leagueRoiMap,
    onlyAPlus,
    consensusMap,
    precisionMetaMap,
    matches,
    contexts,
    closingLines,
    antiCorrelation,
  ]);

  const reportById = useMemo(
    () => new Map(agentReports.map((r) => [r.matchId, r])),
    [agentReports]
  );

  const reportsByMatchId = useMemo(
    () => Object.fromEntries(agentReports.map((r) => [r.matchId, r])),
    [agentReports]
  );

  const highAccuracyScan = useMemo(
    () =>
      buildHighAccuracyCorePicks(matches, {
        records,
        agentContexts: contexts,
        closingLines,
        consensusMap,
        precisionMetaByMatch: precisionMetaMap,
        reportsByMatchId,
        learningState: agentLearningState,
        minProbability: 0.74,
        minHistoricalMatches: 20,
        maxPerMatch: 2,
      }),
    [matches, records, contexts, closingLines, consensusMap, precisionMetaMap, reportsByMatchId, agentLearningState]
  );

  useEffect(() => {
    if (typeof window === "undefined" || !ruled.length) return;
    const signature = ruled
      .map((item) => `${item.matchId}:${item.market}:${item.grade}:${item.adjustedProbability}:${item.odds}`)
      .sort()
      .join("|");
    if (
      signature === autoJournalSignatureRef.current ||
      seenJournalBatchSigsRef.current.has(signature)
    ) {
      return;
    }
    autoJournalSignatureRef.current = signature;
    if (seenJournalBatchSigsRef.current.size >= 250) {
      seenJournalBatchSigsRef.current.clear();
    }
    seenJournalBatchSigsRef.current.add(signature);

    let added = 0;
    let actionableAdded = 0;
    for (const item of ruled) {
      if (item.grade === "C" || item.action === "ignorar") continue;
      const entryKey = `${item.matchId}:${item.market}:${item.grade}:${item.adjustedStakePct > 0 ? 1 : 0}`;
      if (seenJournalEntryKeysRef.current.has(entryKey)) continue;
      seenJournalEntryKeysRef.current.add(entryKey);

      const beforeCount = loadTipJournal(window.localStorage).length;
      const report = reportById.get(item.matchId);
      const votes = report?.agentConsensus?.votes ?? [];
      const fams = [
        ...new Set(
          votes
            .filter((v) => v.vote !== "neutro" && v.family)
            .map((v) => String(v.family).toLowerCase())
        ),
      ];
      addTipEntry(window.localStorage, {
        id: `tip:${item.matchId}:${item.market}`,
        matchId: item.matchId,
        match: item.match,
        league: item.league,
        market: item.market,
        selection: item.selection,
        grade: item.grade,
        probability: item.adjustedProbability,
        odds: item.odds,
        edge: item.adjustedEdge,
        expectedValue: item.adjustedExpectedValue,
        stakePct: item.adjustedStakePct,
        reasons: [
          ...item.reasons,
          ...item.evolutionReasons,
          ...(item.ruleDecision?.reasons ?? []),
        ],
        cautions: [
          ...item.cautions,
          ...item.evolutionCautions,
          ...(item.ruleDecision?.cautions ?? []),
        ],
        capturedAt: new Date().toISOString(),
        kickoff: item.kickoff,
        transparencyScore: item.ruleDecision?.transparencyScore,
        agentFamilies: fams.length ? fams : undefined,
      });
      const match = matchById.get(item.matchId);
      if (match?.odds) captureEntryOdds(window.localStorage, match.id, match.odds, "scanner");
      const afterCount = loadTipJournal(window.localStorage).length;
      if (afterCount !== beforeCount) {
        added++;
        if ((item.grade === "A+" || item.grade === "A") && item.adjustedStakePct > 0) {
          registerActionableTip(window.localStorage);
          actionableAdded++;
        }
      }
    }
    if (added > 0) {
      try {
        const actionableTips = ruled
          .filter((c) => (c.grade === "A+" || c.grade === "A") && c.adjustedStakePct > 0)
          .map((c) => ({
            match: c.match,
            selection: c.selection,
            grade: c.grade,
            odds: c.odds,
            matchId: c.matchId,
            market: c.market,
          }));
        notifyActionableTips(actionableTips, window.localStorage);
      } catch {
        /* notifications optional */
      }

      setJournalMsg(
        `${added} tip(s) registada(s) no diário` +
          (actionableAdded ? ` · ${actionableAdded} slot(s) A+/A` : "") +
          "."
      );
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      window.setTimeout(() => setJournalMsg(""), 4000);
    }
  }, [ruled, matchById, reportById]);

  const placeStake = async (item: (typeof ruled)[number]) => {
    if (typeof window === "undefined" || placingKey) return;
    const key = `${item.matchId}:${item.market}`;
    setPlacingKey(key);
    try {
      runScannerClosingTick(window.localStorage, Array.from(matchById.values()));
      const baseStakePct = Math.max(
        0.002,
        Math.min(TIPSTER_STRICT.maxStakePct, item.adjustedStakePct)
      );
      const bank = loadBankroll(window.localStorage);
      const openBets = loadBankrollBets(window.localStorage)
        .filter((b) => b.status === "open")
        .map((b) => ({
          id: b.id,
          matchId: b.matchId,
          league: b.league,
          stake: b.stake,
          kickoff: b.kickoff,
          status: b.status,
        }));
      const riskGate = evaluatePortfolioRisk({
        bankroll: bank.bankroll,
        desiredStakePct: baseStakePct,
        league: item.league,
        kickoff: item.kickoff,
        openBets,
      });
      if (!riskGate.allowed) {
        setBankMsg({
          ok: false,
          text: riskGate.cautions[0] ?? "Bloqueado pelos limites de risco do portefólio.",
        });
        window.setTimeout(() => setBankMsg(null), 5000);
        return;
      }
      const clampedStakePct = Math.max(
        0.002,
        Math.min(TIPSTER_STRICT.maxStakePct, riskGate.adjustedStakePct)
      );
      const res = await placeTipStakeOnServer(window.localStorage, {
        tipId: `tip:${item.matchId}:${item.market}`,
        matchId: item.matchId,
        match: item.match,
        market: item.market,
        selection: item.selection,
        odds: item.odds,
        stakePct: clampedStakePct,
        grade: item.grade,
        league: item.league,
        probability: item.adjustedProbability,
        kickoff: item.kickoff,
      });
      setBankMsg({
        ok: res.ok,
        text:
          res.ok && riskGate.cautions.length > 0
            ? `${res.message} (${riskGate.cautions[0]})`
            : res.message,
      });
      setSessionTick((t) => t + 1);
      if (res.ok) window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      window.setTimeout(() => setBankMsg(null), 5000);
    } finally {
      setPlacingKey(null);
    }
  };

  const history = useMemo(
    () => calculateHistoricalMarketPerformance(records, (scan.threshold ?? 58) / 100, 1.55),
    [records, scan.threshold]
  );
  const leagueHistory = useMemo(
    () => calculateHistoricalLeagueMarketPerformance(records, (scan.threshold ?? 58) / 100, 1.55),
    [records, scan.threshold]
  );

  const averageExpectedValue = ruled.length
    ? ruled.reduce((sum, item) => sum + item.adjustedExpectedValue, 0) / ruled.length
    : null;
  const actionable = ruled.filter(
    (c) => (c.grade === "A+" || c.grade === "A") && c.adjustedStakePct > 0
  );
  const paused = discipline ? isPaused(discipline) : false;
  const consensusCount = Object.keys(consensusMap).length;
  const portfolioOptimization = useMemo(
    () =>
      optimizeSimultaneousPortfolio(
        ruled
          .filter((item) => item.action !== "ignorar" && item.adjustedExpectedValue > 0 && item.adjustedStakePct > 0)
          .map((item) => ({
            id: `${item.matchId}:${item.market}`,
            matchId: item.matchId,
            league: item.league,
            kickoff: item.kickoff,
            label: `${item.match} · ${item.selection}`,
            probability: item.adjustedProbability,
            odds: item.odds,
            maxStakePct: item.adjustedStakePct,
          })),
        {
          maxSingleStakePct: TIPSTER_STRICT.maxStakePct,
          maxTotalExposurePct: 0.1,
        }
      ),
    [ruled]
  );

  const availableLeagues = useMemo(() => {
    const set = new Set<string>();
    for (const p of highAccuracyScan.picks) set.add(p.league);
    for (const r of ruled) set.add(r.league);
    return [...set].sort((a, b) => a.localeCompare(b, "pt-PT"));
  }, [highAccuracyScan.picks, ruled]);

  const normalizedQuery = deferredSearch.trim().toLowerCase();

  const visibleCorePicks = useMemo(() => {
    return highAccuracyScan.picks
      .filter((p) => {
        if (leagueFilter !== "all" && p.league !== leagueFilter) return false;
        if (!normalizedQuery) return true;
        return `${p.match} ${p.league} ${p.market} ${p.selection}`.toLowerCase().includes(normalizedQuery);
      })
      .slice()
      .sort((a, b) =>
        sortBy === "probability"
          ? b.probability - a.probability || b.confidenceScore - a.confidenceScore
          : sortBy === "ev"
            ? (b.bookEdge ?? -1) - (a.bookEdge ?? -1) || b.confidenceScore - a.confidenceScore
            : b.confidenceScore - a.confidenceScore || b.probability - a.probability
      );
  }, [highAccuracyScan.picks, leagueFilter, normalizedQuery, sortBy]);

  const visibleRuled = useMemo(() => {
    return ruled
      .filter((item) => {
        if (leagueFilter !== "all" && item.league !== leagueFilter) return false;
        if (!normalizedQuery) return true;
        return `${item.match} ${item.league} ${item.market} ${item.selection}`.toLowerCase().includes(normalizedQuery);
      })
      .slice()
      .sort((a, b) =>
        sortBy === "probability"
          ? b.adjustedProbability - a.adjustedProbability || b.qualityScore - a.qualityScore
          : sortBy === "ev"
            ? b.adjustedExpectedValue - a.adjustedExpectedValue || b.qualityScore - a.qualityScore
            : b.qualityScore - a.qualityScore || b.adjustedExpectedValue - a.adjustedExpectedValue
      );
  }, [ruled, leagueFilter, normalizedQuery, sortBy]);

  const downloadUrl =
    "data:text/csv;charset=utf-8," +
    encodeURIComponent(
      toSafeCsv([
        [
          "Grau",
          "Qualidade",
          "Jogo",
          "Liga",
          "Mercado",
          "Seleção",
          "ProbCalibrada",
          "Odd",
          "EdgeAjust",
          "EV",
          "Steam",
          "Stake%",
        ],
        ...ruled.map((item) => [
          item.grade,
          item.qualityScore,
          item.match,
          item.league,
          item.market,
          item.selection,
          item.adjustedProbability.toFixed(4),
          item.odds.toFixed(2),
          item.adjustedEdge.toFixed(4),
          item.adjustedExpectedValue.toFixed(4),
          item.steamSignal,
          (item.adjustedStakePct * 100).toFixed(2) + "%",
        ]),
      ])
    );

  const countAPlus = ruled.filter((c) => c.grade === "A+").length;
  const countA = ruled.filter((c) => c.grade === "A").length;
  const countB = ruled.filter((c) => c.grade === "B").length;

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">
            {tipsterMode
              ? onlyAPlus
                ? "Tipster · Só A+"
                : "Modo Tipster"
              : "Modo Standard"}
          </span>
          <h2>Scanner de valor e precisão</h2>
          <p>
            {sessionLine || "Apenas seleções filtradas por valor, consenso e calibração."}
            {exposure
              ? ` · Banca ${exposure.bankroll.toFixed(0)}€ · DD ${(exposure.drawdownPct * 100).toFixed(1)}%`
              : ""}
          </p>
        </div>
        <div className="panel-actions">
          <div className="segmented-tabs" role="group" aria-label="Modo de filtro">
            <button
              type="button"
              className={tipsterMode ? "seg-tab active" : "seg-tab"}
              onClick={() => setTipsterMode(true)}
            >
              Tipster
            </button>
            <button
              type="button"
              className={!tipsterMode ? "seg-tab active" : "seg-tab"}
              onClick={() => setTipsterMode(false)}
            >
              Standard
            </button>
          </div>
          {tipsterMode && (
            <button
              type="button"
              className={onlyAPlus ? "toggle-btn active" : "toggle-btn"}
              onClick={() => setOnlyAPlus((v) => !v)}
              aria-pressed={onlyAPlus}
            >
              {onlyAPlus ? "Só A+" : "A+ / A / B"}
            </button>
          )}
          <button
            type="button"
            className={antiCorrelation ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setAntiCorrelation((v) => !v)}
            aria-pressed={antiCorrelation}
            title="Limitar a 1 seleção por liga e 2 por janela horária para evitar exposição correlacionada"
          >
            Máx. 1/liga
          </button>
          {ruled.length > 0 && (
            <a className="secondary-btn" href={downloadUrl} download="marb0ro-decisao.csv">
              <Download size={14} /> CSV
            </a>
          )}
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Limiar +EV</span>
            <Target size={16} />
          </div>
          <strong className="mono-num">
            {scan.threshold === null ? "—" : `${scan.threshold}%`}
          </strong>
          <small>
            {ruled.length} seleções · {actionable.length} acionáveis
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Alta Precisão (≥74%)</span>
            <ShieldCheck size={16} />
          </div>
          <strong className="mono-num text-positive">{highAccuracyScan.picks.length}</strong>
          <small>
            {highAccuracyScan.averageProbability !== null
              ? `Média ${percent(highAccuracyScan.averageProbability)} · ${highAccuracyScan.eliteCount} Elite`
              : `${highAccuracyScan.eligibleFixtures} jogos elegíveis`}
          </small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>EV médio ajustado</span>
            <TrendingUp size={16} />
          </div>
          <strong className="mono-num">
            {averageExpectedValue === null ? "—" : percent(averageExpectedValue)}
          </strong>
          <small>Consenso ativo em {consensusCount} jogos</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Distribuição A+ / A / B</span>
            <Award size={16} />
          </div>
          <strong className="mono-num">
            {countAPlus} / {countA} / {countB}
          </strong>
          <small>
            {highAccuracyScan.degradedExcludedCount > 0
              ? `${highAccuracyScan.degradedExcludedCount} mercado(s) degradado(s) excluído(s)`
              : "Calibração + steam + regras ativas"}
          </small>
        </div>
      </div>

      {paused && discipline?.pauseReason && (
        <div className="notice-box error" role="alert">
          <ShieldCheck size={16} />
          <span>
            <strong>Pausa disciplinar:</strong> {discipline.pauseReason}
          </span>
        </div>
      )}
      {journalMsg && (
        <div className="notice-box success" role="status">
          <BookPlus size={16} />
          <span>{journalMsg}</span>
        </div>
      )}
      {bankMsg && (
        <div
          className={`notice-box ${bankMsg.ok ? "success" : "error"}`}
          role={bankMsg.ok ? "status" : "alert"}
        >
          <Wallet size={16} />
          <span>{bankMsg.text}</span>
        </div>
      )}
      {!MODEL_EVIDENCE.validated && (
        <div className="notice-box" role="status">
          <ShieldCheck size={16} />
          <span>{UNVALIDATED_MODEL_NOTE}</span>
        </div>
      )}
      {scan.blockedReason && (
        <div className="notice-box error" role="alert">
          <ShieldCheck size={16} />
          <span>{scan.blockedReason}</span>
        </div>
      )}

      <details className="essential-disclosure">
        <summary>
          <span className="essential-disclosure-meta">
            <span>Portefólio, alertas de linha e auditoria IA</span>
            <small>
              {lineAlerts.length > 0 ? `${lineAlerts.length} alerta(s) de linha · ` : ""}
              Otimizador Kelly com covariância e revisão automática IA
            </small>
          </span>
        </summary>
        <div className="essential-disclosure-body">
          {lineAlerts.length > 0 && (
            <div className="stack-sm">
              {lineAlerts.slice(0, 4).map((a, i) => (
                <div
                  key={`${a.matchId}-${i}`}
                  className={`notice-box ${a.kind === "against" ? "error" : a.kind === "support" ? "success" : ""}`}
                >
                  <AlertTriangle size={15} />
                  <span>
                    <strong>{a.match}</strong> · {a.message}
                  </span>
                </div>
              ))}
            </div>
          )}

          {portfolioOptimization.allocations.some((a) => a.recommendedWeightPct > 0) && (
            <div className="quant-portfolio-card">
              <div className="quant-portfolio-head">
                <strong>Otimizador Simultâneo de Portefólio (Kelly com Covariância)</strong>
                <span className="muted-inline mono-num">
                  {portfolioOptimization.effectiveIndependentBets.toFixed(1)} apostas independentes efetivas · Ruína (−25%): {(portfolioOptimization.analyticalRiskOfRuin25Pct * 100).toFixed(1)}%
                </span>
              </div>
              <div className="quant-portfolio-kpis">
                <div>
                  <span>Exposição sugerida</span>
                  <strong className="mono-num">
                    {(portfolioOptimization.totalStakePct * 100).toFixed(2)}%
                    {exposure && portfolioOptimization.totalStakePct > 0
                      ? ` (${(portfolioOptimization.totalStakePct * exposure.bankroll).toFixed(2)} €)`
                      : ""}
                  </strong>
                </div>
                <div>
                  <span>Retorno esp. / Cresc. geom.</span>
                  <strong className="mono-num text-positive">
                    +{(portfolioOptimization.expectedReturnPct * 100).toFixed(2)}% · +{(portfolioOptimization.expectedGrowthPct * 100).toFixed(2)}%
                  </strong>
                </div>
                <div>
                  <span>Rácio Sharpe / σ</span>
                  <strong className="mono-num">
                    {portfolioOptimization.sharpeRatio.toFixed(2)} · σ {(portfolioOptimization.portfolioStdDevPct * 100).toFixed(2)}%
                  </strong>
                </div>
                <div>
                  <span>Top alocação ajustada</span>
                  <strong className="mono-num">
                    {(() => {
                      const top = portfolioOptimization.allocations
                        .slice()
                        .sort((a, b) => b.recommendedWeightPct - a.recommendedWeightPct)[0];
                      return top ? `${top.label.split("·")[0].trim()} (${(top.recommendedWeightPct * 100).toFixed(2)}%)` : "—";
                    })()}
                  </strong>
                </div>
              </div>
              {portfolioOptimization.concentrationWarning && (
                <small className="muted-inline">{portfolioOptimization.concentrationWarning}</small>
              )}
            </div>
          )}

          <AICopilotCard
            task="scanner_portfolio"
            cacheKey={`scan:${tipsterMode ? "t" : "s"}:${onlyAPlus ? "ap" : "all"}:${antiCorrelation ? "ac" : "raw"}:${ruled.length}:${highAccuracyScan.picks.length}:${lineAlerts.length}`}
            title="Auditoria IA do Portefólio & Correlação"
            subtitle="Cruza seleções Core ≥74%, candidatos +EV, alertas de steam e exposição de banca."
            ctaLabel="Auditar Scanner com IA"
            buildContext={() =>
              buildScannerAiContext({
                tipsterMode,
                onlyAPlus,
                antiCorrelation,
                threshold: scan.threshold,
                pausedReason: paused ? discipline?.pauseReason ?? null : null,
                exposure,
                corePicks: highAccuracyScan.picks,
                valueCandidates: ruled.map((item) => ({
                  match: item.match,
                  league: item.league,
                  market: item.market,
                  selection: item.selection,
                  grade: item.grade,
                  probability: item.adjustedProbability,
                  odds: item.odds,
                  edge: item.adjustedEdge,
                  ev: item.adjustedExpectedValue,
                  stakePct: item.adjustedStakePct,
                  qualityScore: item.qualityScore,
                  steamSignal: item.steamSignal,
                })),
                steamAlerts: lineAlerts.map((a) => ({
                  match: a.match,
                  kind: a.kind,
                  message: a.message,
                })),
              })
            }
          />
        </div>
      </details>

      <div className="filter-bar">
        <div className="segmented-tabs" role="tablist" aria-label="Vistas do scanner">
          <button
            type="button"
            role="tab"
            aria-selected={activeDesk === "all"}
            className={activeDesk === "all" ? "seg-tab active" : "seg-tab"}
            onClick={() => setActiveDesk("all")}
          >
            Tudo ({visibleRuled.length + visibleCorePicks.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeDesk === "core"}
            className={activeDesk === "core" ? "seg-tab active" : "seg-tab"}
            onClick={() => setActiveDesk("core")}
          >
            Alta Precisão ≥74% ({visibleCorePicks.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeDesk === "value"}
            className={activeDesk === "value" ? "seg-tab active" : "seg-tab"}
            onClick={() => setActiveDesk("value")}
          >
            Valor +EV ({visibleRuled.length})
          </button>
        </div>

        <div className="filter-controls">
          <div className="inline-search">
            <Search size={15} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar jogo ou mercado…"
              aria-label="Filtrar seleções do scanner"
            />
          </div>
          {availableLeagues.length > 1 && (
            <select
              value={leagueFilter}
              onChange={(e) => setLeagueFilter(e.target.value)}
              aria-label="Filtrar por liga"
            >
              <option value="all">Todas as ligas</option>
              {availableLeagues.map((lg) => (
                <option key={lg} value={lg}>
                  {lg}
                </option>
              ))}
            </select>
          )}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "score" | "probability" | "ev")}
            aria-label="Ordenar seleções"
          >
            <option value="score">Ordenar: Score</option>
            <option value="probability">Ordenar: Probabilidade</option>
            <option value="ev">Ordenar: EV / Edge</option>
          </select>
        </div>
      </div>

      {(activeDesk === "all" || activeDesk === "core") && (
        <div className="stack-md">
          <div className="subpanel-head">
            <div>
              <h3>Seleções de Alta Precisão (Core ≥ 74%)</h3>
              <p>
                Mercados de elevada probabilidade de acerto (1X, X2, Handicap +1, Over 1,5 / 2,5, Under 3,5, Ambas Marcam, golos por equipa e baliza inviolada) apenas em jogos com histórico Dixon–Coles ≥20j, acordo com o mercado e exclusão automática de mercados degradados.
              </p>
            </div>
            <span className="status-text mono-num">
              {visibleCorePicks.length} sinais
            </span>
          </div>

          <div className="notice-box" role="note">
            <ShieldCheck size={16} />
            <span>{HIT_RATE_NOTE}</span>
          </div>

          {!visibleCorePicks.length ? (
            <div className="empty-box">
              {highAccuracyScan.picks.length > 0
                ? "Nenhuma seleção de alta precisão corresponde aos filtros aplicados."
                : "Nenhum jogo pré-jogo com ≥20 jogos históricos confirmados atingiu ≥74% sem alerta de divergência ou degradação nesta data."}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Patamar</th>
                    <th>Jogo</th>
                    <th>Mercado</th>
                    <th className="num-col">Prob.</th>
                    <th className="num-col">Odd justa / Book</th>
                    <th className="num-col">Acordo</th>
                    <th className="num-col">Histórico (Wilson)</th>
                    <th className="num-col">Score</th>
                    <th>Ações</th>
                    <th>Fundamento</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleCorePicks.slice(0, 18).map((pick) => {
                    const m = matchById.get(pick.matchId);
                    const realOdd =
                      pick.bookOdds ??
                      (m?.odds && (pick.market === "1" || pick.market === "2")
                        ? pick.market === "1"
                          ? m.odds.home
                          : m.odds.away
                        : null);
                    const slipId = `${pick.matchId}:${pick.market}`;
                    const inSlip = slip.some((s) => s.id === slipId);
                    return (
                      <tr key={pick.id}>
                        <td>
                          <strong className={pick.tier.startsWith("Elite") ? "text-positive" : ""}>
                            {pick.tier}
                          </strong>
                          <small>
                            {pick.steamStatus === "favor"
                              ? "Steam a favor"
                              : pick.steamStatus === "contra"
                                ? "Steam contra"
                                : `${pick.historicalMatches}j liga`}
                            {pick.precisionTier === "Máxima Precisão"
                              ? " · Máx. Precisão"
                              : pick.precisionTier === "Alta Precisão"
                                ? " · Alta Precisão"
                                : ""}
                          </small>
                        </td>
                        <td>
                          <strong>{pick.match}</strong>
                          <small>
                            {pick.league} ·{" "}
                            {new Date(pick.kickoff).toLocaleTimeString("pt-PT", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </small>
                        </td>
                        <td>
                          <strong>{pick.market}</strong>
                          <small>
                            {pick.selection}
                            {pick.category ? ` · ${pick.category}` : ""}
                          </small>
                        </td>
                        <td className="mono-num num-col">
                          <strong className="text-positive">{percent(pick.probability)}</strong>
                        </td>
                        <td className="mono-num num-col">
                          ≥ {pick.fairOdds.toFixed(2)}
                          {realOdd !== null && (
                            <small className={pick.bookEdge !== null && pick.bookEdge >= 0 ? "text-positive" : undefined}>
                              Book @{realOdd.toFixed(2)}
                              {pick.bookEdge !== null ? ` (${pick.bookEdge >= 0 ? "+" : ""}${(pick.bookEdge * 100).toFixed(1)} p.p.)` : ""}
                            </small>
                          )}
                        </td>
                        <td className="mono-num num-col">
                          {pick.modelAgreement !== null ? percent(pick.modelAgreement) : "—"}
                        </td>
                        <td className="mono-num num-col">
                          {pick.leagueMarketHitRate !== null
                            ? `${percent(pick.leagueMarketHitRate)} (${pick.leagueMarketSample})`
                            : "—"}
                          {pick.leagueMarketWilson !== null && (
                            <small>W95 ≥ {percent(pick.leagueMarketWilson)}</small>
                          )}
                        </td>
                        <td className="mono-num num-col">
                          <strong>{pick.confidenceScore}</strong>
                          {pick.supportingAgentsCount !== undefined && pick.supportingAgentsCount > 0 && (
                            <small>
                              {pick.supportingAgentsCount} ag.
                              {pick.supportingAgentHitRate !== null && pick.supportingAgentHitRate !== undefined
                                ? ` · ${Math.round(pick.supportingAgentHitRate * 100)}%`
                                : ""}
                            </small>
                          )}
                        </td>
                        <td>
                          <div className="toolbar-actions">
                            {togglePick && realOdd !== null && m && (
                              <button
                                type="button"
                                className={inSlip ? "secondary-btn" : "primary-btn"}
                                onClick={() =>
                                  togglePick({
                                    id: slipId,
                                    matchId: m.id,
                                    match: pick.match,
                                    league: pick.league,
                                    market: `${pick.market} · ${pick.selection}`,
                                    selection: pick.selection,
                                    odds: realOdd,
                                    probability: pick.probability,
                                  })
                                }
                              >
                                <Ticket size={12} /> {inSlip ? "Boletim" : realOdd.toFixed(2)}
                              </button>
                            )}
                            {onInspectMatch && (
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => onInspectMatch(pick.matchId)}
                              >
                                <Crosshair size={12} /> Raio-X
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="reasons-cell">
                          {pick.rationale.slice(0, 2).map((r) => (
                            <small key={r} className="reason-tag">
                              {r}
                            </small>
                          ))}
                          {pick.cautions.slice(0, 1).map((c) => (
                            <small key={c} className="caution-tag">
                              <AlertTriangle size={11} /> {c}
                            </small>
                          ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {(activeDesk === "all" || activeDesk === "value") && (
        <div className="stack-md">
          <div className="subpanel-head">
            <div>
              <h3>Seleções de Valor (+EV · Calibração &amp; Steam)</h3>
              <p>
                Stake ¼-Kelly ajustado por calibração liga×mercado, lesões/lineup, steam de abertura→fecho e auto-settle.
              </p>
            </div>
            <span className="status-text mono-num">{visibleRuled.length} oportunidades</span>
          </div>
          {!visibleRuled.length ? (
            <div className="empty-box">
              {ruled.length > 0
                ? "Nenhuma oportunidade +EV corresponde aos filtros aplicados."
                : scan.blockedReason ??
                  (paused
                    ? "Pausa disciplinar ativa."
                    : tipsterMode
                      ? "Nenhuma seleção ultrapassou qualidade v2 + regras do modo Tipster."
                      : "Sem oportunidades +EV válidas nesta data.")}
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Grau</th>
                    <th>Jogo</th>
                    <th>Mercado</th>
                    <th className="num-col">Prob. cal.</th>
                    <th className="num-col">Odd</th>
                    <th className="num-col">Edge ajust.</th>
                    <th className="num-col">Stake</th>
                    <th className="num-col">Score</th>
                    <th>Ações</th>
                    <th>Diagnóstico</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRuled.map((item) => {
                    const rd = item.ruleDecision;
                    const canStake =
                      (item.grade === "A+" || item.grade === "A") &&
                      item.adjustedStakePct > 0 &&
                      item.action !== "ignorar";
                    const slipId = `${item.matchId}:${item.market}`;
                    const inSlip = slip.some((s) => s.id === slipId);
                    const m = matchById.get(item.matchId);
                    return (
                      <tr key={slipId} className={`row-grade-${item.grade.replace("+", "plus").toLowerCase()}`}>
                        <td>
                          <GradeCode grade={item.grade} />
                          <small>
                            {gradeLabel(item.grade).split("·")[1]?.trim()}
                            {item.precisionTier ? ` · ${item.precisionTier}` : ""}
                            {item.trapVetoes && item.trapVetoes > 0 ? ` (${item.trapVetoes} veto)` : ""}
                          </small>
                        </td>
                        <td>
                          <strong>{item.match}</strong>
                          <small>{item.league}</small>
                        </td>
                        <td>
                          {marketName(item.market)}
                          <small>{item.selection}</small>
                        </td>
                        <td className="mono-num num-col">
                          {percent(item.adjustedProbability)}
                          {Math.abs(item.adjustedProbability - item.probability) >= 0.01 && (
                            <small>Base {percent(item.probability)}</small>
                          )}
                        </td>
                        <td className="mono-num num-col">
                          {item.odds.toFixed(2)}
                          {item.openOdds && Math.abs(item.openOdds - item.odds) >= 0.03 && (
                            <small>
                              Ab. {item.openOdds.toFixed(2)}
                              {item.steamSignal === "favor"
                                ? " ↓"
                                : item.steamSignal === "contra"
                                  ? " ↑"
                                  : ""}
                            </small>
                          )}
                        </td>
                        <td
                          className={`mono-num num-col ${item.adjustedEdge >= 0.03 ? "text-positive" : "text-warning"}`}
                        >
                          <strong>
                            {item.adjustedEdge >= 0 ? "+" : ""}
                            {percent(item.adjustedEdge)}
                          </strong>
                          <small>
                            EV {item.adjustedExpectedValue >= 0 ? "+" : ""}
                            {percent(item.adjustedExpectedValue)}
                          </small>
                        </td>
                        <td className="mono-num num-col">
                          {item.adjustedStakePct > 0
                            ? (item.adjustedStakePct * 100).toFixed(2) + "%"
                            : "—"}
                        </td>
                        <td className="mono-num num-col">
                          <strong>{item.qualityScore}</strong>
                        </td>
                        <td>
                          <div className="toolbar-actions">
                            {canStake && (
                              <button
                                type="button"
                                className="primary-btn"
                                disabled={placingKey !== null || (exposure ? !exposure.canBet : false)}
                                onClick={() => void placeStake(item)}
                              >
                                <Wallet size={12} /> {placingKey === slipId ? "A registar..." : "Stake"}
                              </button>
                            )}
                            {togglePick && m && (
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() =>
                                  togglePick({
                                    id: slipId,
                                    matchId: m.id,
                                    match: item.match,
                                    league: item.league,
                                    market: `${item.market} · ${item.selection}`,
                                    selection: item.selection,
                                    odds: item.odds,
                                    probability: item.adjustedProbability,
                                  })
                                }
                              >
                                <Ticket size={12} /> {inSlip ? "No boletim" : "Boletim"}
                              </button>
                            )}
                            {onInspectMatch && (
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => onInspectMatch(item.matchId)}
                              >
                                Raio-X
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="reasons-cell">
                          {[...item.evolutionReasons, ...item.reasons, ...(rd?.reasons ?? [])]
                            .slice(0, 2)
                            .map((r) => (
                              <small key={r} className="reason-tag">
                                {r}
                              </small>
                            ))}
                          {[...item.evolutionCautions, ...item.cautions, ...(rd?.cautions ?? [])]
                            .slice(0, 1)
                            .map((c) => (
                              <small key={c} className="caution-tag">
                                <AlertTriangle size={11} /> {c}
                              </small>
                            ))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <details className="essential-disclosure">
        <summary>
          <span className="essential-disclosure-meta">
            <span>Histórico por mercado e ROI por liga</span>
            <small>
              Métricas auditáveis de acerto, intervalo Wilson 95% e regras ativas de gestão
            </small>
          </span>
        </summary>
        <div className="essential-disclosure-body">
          <div className="two-col-grid">
            <div className="stack-md">
              <div className="subpanel-head">
                <div>
                  <h3>Histórico por mercado</h3>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Mercado</th>
                      <th className="num-col">n</th>
                      <th className="num-col">Acerto</th>
                      <th className="num-col">Wilson 95%</th>
                      <th className="num-col">ROI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((row) => (
                      <tr key={row.market}>
                        <td>
                          <strong>{marketName(row.market)}</strong>
                        </td>
                        <td className="mono-num num-col">{row.observations}</td>
                        <td className="mono-num num-col">{percent(row.hitRate)}</td>
                        <td className="mono-num num-col">{percent(row.wilsonLower)}</td>
                        <td
                          className={`mono-num num-col ${row.roi !== null && row.roi > 0 ? "text-positive" : ""}`}
                        >
                          {percent(row.roi)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="stack-md">
              <div className="subpanel-head">
                <div>
                  <h3>ROI por liga</h3>
                </div>
              </div>
              {leagueHistory.length > 0 ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Liga</th>
                        <th>Mercado</th>
                        <th className="num-col">n</th>
                        <th className="num-col">ROI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {leagueHistory.slice(0, 12).map((row) => (
                        <tr key={`${row.league}:${row.market}`}>
                          <td>
                            <strong>{row.league}</strong>
                          </td>
                          <td>{marketName(row.market)}</td>
                          <td className="mono-num num-col">{row.observations}</td>
                          <td
                            className={`mono-num num-col ${row.roi !== null && row.roi > 0 ? "text-positive" : ""}`}
                          >
                            {percent(row.roi)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="empty-box">
                  A acumular liquidações por competição (mínimo de observações para ROI auditável).
                </div>
              )}
            </div>
          </div>

          <div className="notice-box">
            <ShieldCheck size={16} />
            <span>
              Gestão ativa: calibração empírica liga×mercado · proteção contra steam · exclusão de mercados degradados · auto-settle ao apito final · pausa automática em drawdown ≥ 8%.
            </span>
          </div>
        </div>
      </details>
    </section>
  );
}
