import { pt } from "../pt/texto";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BrainCircuit,
  ChevronDown,
  Database,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trophy,
} from "lucide-react";
import {
  evaluateMultiSportEvent,
  loadMultiSportBoard,
  loadMultiSportEventsForDateStr,
  loadMultiSportEventSummary,
  loadMultiSportStandings,
  MULTI_SPORT_FEED_COVERAGE,
  MULTI_SPORT_STANDINGS_LEAGUES,
  type MultiSportBoard,
  type MultiSportEvent,
  type MultiSportEventSummary,
  type MultiSportStandings,
  type OtherSport,
} from "../lib/multi-sport";
import {
  computeMultiSportAgentWeights,
  computePythagoreanWinPct,
  MULTI_SPORT_AGENT_SPECS,
} from "../lib/multi-sport-agents";
import { buildMultiSportAiContext } from "../lib/ai-copilot";
import { pct, type SlipPick } from "../types";
import { fetchElo } from "../lib/dados-client";
import { setElo } from "../lib/elo";
import { pushStateToServer } from "../lib/server-sync";
import AICopilotCard from "./AICopilotCard";
import {
  appendMultiSportForecast,
  createMultiSportForecastSnapshot,
  findPendingMultiSportDates,
  loadMultiSportForecastLedger,
  saveMultiSportForecastLedger,
  settleMultiSportForecast,
  settleMultiSportRecordsFromEvents,
  summarizeMultiSportLedger,
  type MultiSportForecastLedgerRecord,
} from "../lib/multi-sport-ledger";
import {
  computeMultiSportCalibrationAdjustment,
  computeMultiSportConfidenceBuckets,
  evaluateMultiSportValidation,
  type MultiSportCalibrationAdjustment,
  type MultiSportValidationReport,
} from "../lib/multi-sport-calibration";

type SportFilter = "all" | OtherSport;
type PhaseFilter = "all" | "in" | "pre" | "post";
type SportsTab = "events" | "standings" | "calibration" | "coverage";
type SpotlightFilter = "all" | "live" | "pre" | "consensus";

const SPORT_LABELS: Array<{ id: SportFilter; label: string }> = [
  { id: "all", label: "Todas" },
  { id: "basketball", label: "Basquetebol" },
  { id: "tennis", label: "Ténis" },
  { id: "hockey", label: "Hóquei (NHL)" },
  { id: "baseball", label: "Basebol (MLB)" },
  { id: "american-football", label: "Futebol Am." },
  { id: "mma", label: "MMA / UFC" },
  { id: "handball", label: "Andebol" },
  { id: "futsal", label: "Futsal" },
  { id: "cs2", label: "CS2" },
];

const COUNCIL_FAMILIES = [
  "Todas",
  "Força estrutural",
  "Forma e contexto",
  "Mercados e preços",
  "Modelo de totais",
  "Contexto avançado",
  "Ritmo live & risco",
] as const;

const SPORT_DISPLAY_NAME: Record<string, string> = {
  basketball: "Basquetebol",
  tennis: "Ténis",
  hockey: "Hóquei no Gelo",
  baseball: "Basebol",
  "american-football": "Futebol Americano",
  mma: "MMA / UFC",
  handball: "Andebol",
  futsal: "Futsal",
  cs2: "CS2",
};

export default function SportsHub({
  dateOffset,
  initialSearch = "",
  slip = [],
  togglePick,
  onStateMutated,
}: {
  dateOffset: number;
  /** Equipa a mostrar ao chegar da barra de destaques. */
  initialSearch?: string;
  slip?: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  onStateMutated?: () => void;
}) {
  const [board, setBoard] = useState<MultiSportBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<SportsTab>("events");
  const [sportFilter, setSportFilter] = useState<SportFilter>("all");
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>("all");
  const [spotlightFilter, setSpotlightFilter] = useState<SpotlightFilter>("all");
  const [sortBy, setSortBy] = useState<"score" | "consensus" | "kickoff" | "live">("score");
  const [onlyAnalyzed, setOnlyAnalyzed] = useState(false);
  const [onlyPrecision, setOnlyPrecision] = useState(false);
  const [search, setSearch] = useState(initialSearch);
  const [agentFamilyFilter, setAgentFamilyFilter] = useState<string>("Todas");
  const [ledgerRecords, setLedgerRecords] = useState<MultiSportForecastLedgerRecord[]>(() =>
    typeof window === "undefined" ? [] : loadMultiSportForecastLedger(window.localStorage)
  );
  const ledgerRecordsRef = useRef(ledgerRecords);
  ledgerRecordsRef.current = ledgerRecords;
  const ledgerSummary = useMemo(
    () => summarizeMultiSportLedger(ledgerRecords),
    [ledgerRecords]
  );
  const [ledgerSync, setLedgerSync] = useState<"idle" | "saved" | "local">("idle");
  const onStateMutatedRef = useRef(onStateMutated);
  onStateMutatedRef.current = onStateMutated;

  // Standings & enrichment state
  const [standingsLeagueIdx, setStandingsLeagueIdx] = useState(0);
  const [standings, setStandings] = useState<MultiSportStandings | null>(null);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [leagueStandingsMap, setLeagueStandingsMap] = useState<
    Record<string, MultiSportStandings>
  >({});
  const [summariesMap, setSummariesMap] = useState<
    Record<string, MultiSportEventSummary>
  >({});

  const requestSeqRef = useRef(0);
  const enrichedStandingsKeyRef = useRef<Set<string>>(new Set());
  const autoEnrichedEventIdsRef = useRef<Set<string>>(new Set());
  const crossDaySettledDatesRef = useRef<Set<string>>(new Set());
  const seenForecastIdsRef = useRef<Set<string> | null>(null);
  const settledForecastIdsRef = useRef<Set<string> | null>(null);
  const lastEnrichedLedgerSigRef = useRef("");

  const boardDateOffsetRef = useRef<number | null>(null);
  const refresh = async (force = false) => {
    const seq = ++requestSeqRef.current;
    const requestedOffset = dateOffset;
    force ? setRefreshing(true) : setLoading(true);
    try {
      setElo(await fetchElo());
      const next = await loadMultiSportBoard(requestedOffset, force, {
        includeExpandedSports: true,
      });
      if (seq !== requestSeqRef.current) return;
      setBoard((prev) => {
        if (
          prev &&
          boardDateOffsetRef.current === requestedOffset &&
          prev.events.length > 0 &&
          next.events.length === 0 &&
          next.status === "unavailable"
        ) {
          return { ...prev, status: "partial" };
        }
        boardDateOffsetRef.current = requestedOffset;
        return next;
      });
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    void refresh();
  }, [dateOffset]);

  // Preload official league standings for active sports on the board
  useEffect(() => {
    const evList = board?.events ?? [];
    if (!evList.length) return;
    const needed = MULTI_SPORT_STANDINGS_LEAGUES.filter((cfg) => {
      const key = `${cfg.espnSport}:${cfg.slug}`;
      if (enrichedStandingsKeyRef.current.has(key)) return false;
      return evList.some(
        (e) => e.espnSport === cfg.espnSport && e.espnSlug === cfg.slug
      );
    });
    if (!needed.length) return;
    let active = true;
    for (const cfg of needed) {
      enrichedStandingsKeyRef.current.add(`${cfg.espnSport}:${cfg.slug}`);
    }
    void Promise.all(
      needed.map(async (cfg) => {
        const res = await loadMultiSportStandings(cfg.sport, cfg.espnSport, cfg.slug);
        return [`${cfg.espnSport}:${cfg.slug}`, res] as const;
      })
    ).then((pairs) => {
      if (!active) return;
      const validPairs = pairs.filter(([, v]) => v.status === "available");
      if (!validPairs.length) return;
      setLeagueStandingsMap((prev) => {
        const next = { ...prev };
        for (const [k, v] of validPairs) {
          next[k] = v;
        }
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [board]);

  // Proactively enrich live events + top featured pre-match events with ESPN Summary (up to 14)
  useEffect(() => {
    const evList = board?.events ?? [];
    if (!evList.length) return;
    const targets = evList
      .filter(
        (e) =>
          (e.phase === "in" || e.phase === "pre") &&
          e.espnSport &&
          e.espnSlug &&
          /^\d+$/.test(e.id) &&
          !autoEnrichedEventIdsRef.current.has(e.id)
      )
      .sort(
        (a, b) =>
          (a.phase === "in" ? 0 : 1) - (b.phase === "in" ? 0 : 1) ||
          (b.odds ? 1 : 0) - (a.odds ? 1 : 0) ||
          (b.analysis?.reliabilityScore ?? 0) - (a.analysis?.reliabilityScore ?? 0)
      )
      .slice(0, 14);
    if (!targets.length) return;
    let active = true;
    for (const t of targets) autoEnrichedEventIdsRef.current.add(t.id);
    void Promise.all(
      targets.map(async (t) => {
        const res = await loadMultiSportEventSummary(
          t.espnSport!,
          t.espnSlug!,
          t.id
        );
        return [t.id, res] as const;
      })
    ).then((pairs) => {
      if (!active || !pairs.length) return;
      setSummariesMap((prev) => {
        const next = { ...prev };
        for (const [id, s] of pairs) next[id] = s;
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [board]);

  const calibrationBySport = useMemo(() => {
    const map: Record<string, MultiSportCalibrationAdjustment> = {};
    const sports = new Set(ledgerRecords.map((r) => r.sport));
    for (const sport of sports) {
      map[sport] = computeMultiSportCalibrationAdjustment(ledgerRecords, sport);
    }
    return map;
  }, [ledgerRecords]);

  const validationBySport = useMemo(() => {
    const reports = evaluateMultiSportValidation(ledgerRecords, { minSample: 20 });
    const map: Record<string, MultiSportValidationReport> = {};
    for (const rep of reports) map[rep.sport] = rep;
    return map;
  }, [ledgerRecords]);

  const agentLearningOverall = useMemo(
    () => computeMultiSportAgentWeights(ledgerRecords),
    [ledgerRecords]
  );

  const agentLearningBySport = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeMultiSportAgentWeights>> = {};
    const sports = new Set(ledgerRecords.map((r) => r.sport));
    for (const sport of sports) {
      map[sport] = computeMultiSportAgentWeights(ledgerRecords, sport);
    }
    return map;
  }, [ledgerRecords]);

  const confidenceBuckets = useMemo(
    () => computeMultiSportConfidenceBuckets(ledgerRecords),
    [ledgerRecords]
  );

  // Re-evaluate events whenever standings, summary, empirical calibration, or agent weights arrive
  const enrichedEvents = useMemo(() => {
    const base = board?.events ?? [];
    return base.map((ev) => {
      const stKey = ev.espnSport && ev.espnSlug ? `${ev.espnSport}:${ev.espnSlug}` : "";
      const st = stKey ? leagueStandingsMap[stKey] ?? null : null;
      const sum = summariesMap[ev.id] ?? null;
      const calAdj = calibrationBySport[ev.sport] ?? null;
      const sportWeights = agentLearningBySport[ev.sport] ?? agentLearningOverall;
      const valRep = validationBySport[ev.sport] ?? null;
      return {
        ...ev,
        analysis: evaluateMultiSportEvent(ev, {
          standings: st,
          summary: sum,
          calibrationAdjustment: calAdj,
          agentWeights: sportWeights.agentWeights,
          familyWeights: sportWeights.familyWeights,
          validationReport: valRep,
        }),
      };
    });
  }, [board, leagueStandingsMap, summariesMap, calibrationBySport, agentLearningBySport, agentLearningOverall, validationBySport]);

  useEffect(() => {
    if (!enrichedEvents.length || typeof window === "undefined") return;
    const batchSig = enrichedEvents
      .map(
        (ev) =>
          `${ev.id}:${ev.phase}:${ev.homeScore ?? ""}:${ev.awayScore ?? ""}:${ev.analysis?.modelProbHome ?? ""}:${ev.analysis?.basis ?? ""}`
      )
      .join("|");
    if (batchSig === lastEnrichedLedgerSigRef.current) return;
    lastEnrichedLedgerSigRef.current = batchSig;

    if (!seenForecastIdsRef.current) {
      seenForecastIdsRef.current = new Set(ledgerRecordsRef.current.map((r) => r.id));
    }
    if (!settledForecastIdsRef.current) {
      settledForecastIdsRef.current = new Set(
        ledgerRecordsRef.current.filter((r) => r.status !== "pending").map((r) => r.id)
      );
    }

    let records = ledgerRecordsRef.current;
    let changed = false;
    const now = new Date().toISOString();

    for (const event of enrichedEvents) {
      if (
        event.phase === "pre" &&
        event.analysis &&
        event.analysis.modelProbHome !== null &&
        event.analysis.modelProbAway !== null &&
        (event.analysis.basis.startsWith("Baseline exploratório Log5") ||
          event.analysis.basis.startsWith("Modelo exploratório Log5") ||
          event.analysis.basis.startsWith("Elo com"))
      ) {
        const snapId = `${event.sport}:${event.competition}:${event.id}:${event.start}:log5-wl-exploratory-v1`;
        if (!seenForecastIdsRef.current.has(snapId)) {
          const modelVersion = "log5-pyth-70agents-v4";
          const votesSummary = (event.analysis.fullCouncil ?? event.analysis.agentCouncil ?? [])
            .filter((v): v is typeof v & { vote: "home" | "away" } => v.status === "executed" && (v.vote === "home" || v.vote === "away"))
            .map((v) => ({
              id: v.id,
              family: v.family,
              vote: v.vote,
              confidence: v.confidence,
            }));
          const snapshot = createMultiSportForecastSnapshot({
            id: snapId,
            event,
            modelVersion,
            probabilityHome: event.analysis.modelProbHome,
            probabilityAway: event.analysis.modelProbAway,
            forecastAt: now,
            agentVotesSummary: votesSummary,
          });
          if (snapshot) {
            seenForecastIdsRef.current.add(snapId);
            const next = appendMultiSportForecast(records, snapshot);
            if (next !== records) {
              records = next;
              changed = true;
            }
          }
        }
      }

      if (event.phase === "post" && event.homeScore !== null && event.awayScore !== null) {
        const homeScore = Number(event.homeScore);
        const awayScore = Number(event.awayScore);
        if (Number.isFinite(homeScore) && Number.isFinite(awayScore) && homeScore !== awayScore) {
          const idPrefix = `${event.sport}:${event.competition}:${event.id}:${event.start}:`;
          const record = records.find(
            (item) =>
              item.id.startsWith(idPrefix) &&
              item.status === "pending" &&
              !settledForecastIdsRef.current!.has(item.id)
          );
          if (record) {
            settledForecastIdsRef.current.add(record.id);
            const nextRecords = settleMultiSportForecast(
              records,
              record.id,
              homeScore > awayScore ? "home" : "away",
              now
            );
            if (nextRecords !== records) {
              records = nextRecords;
              changed = true;
            }
          }
        }
      }
    }

    if (changed) {
      const persisted = saveMultiSportForecastLedger(window.localStorage, records);
      ledgerRecordsRef.current = records;
      setLedgerRecords(records);
      if (!persisted) {
        setLedgerSync("local");
      } else if (onStateMutatedRef.current) {
        onStateMutatedRef.current();
        setLedgerSync("saved");
      } else {
        setLedgerSync("local");
        void pushStateToServer(window.localStorage).then((ok) =>
          setLedgerSync(ok ? "saved" : "local")
        );
      }
    }
  }, [enrichedEvents]);

  // Cross-day batch auto-settlement
  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = ledgerRecordsRef.current.length
      ? ledgerRecordsRef.current
      : loadMultiSportForecastLedger(window.localStorage);
    const pendingDates = findPendingMultiSportDates(stored, undefined, Date.now(), 3).filter(
      (d) => !crossDaySettledDatesRef.current.has(d)
    );
    if (!pendingDates.length) return;
    let active = true;
    for (const d of pendingDates) crossDaySettledDatesRef.current.add(d);

    void Promise.all(pendingDates.map((d) => loadMultiSportEventsForDateStr(d, true))).then(
      (eventBatches) => {
        if (!active) return;
        const allPastEvents = eventBatches.flat();
        if (!allPastEvents.length) return;
        const latest = ledgerRecordsRef.current.length
          ? ledgerRecordsRef.current
          : loadMultiSportForecastLedger(window.localStorage);
        const settled = settleMultiSportRecordsFromEvents(latest, allPastEvents);
        if (settled.settledCount > 0) {
          if (settledForecastIdsRef.current) {
            for (const r of settled.records) {
              if (r.status !== "pending") settledForecastIdsRef.current.add(r.id);
            }
          }
          const persisted = saveMultiSportForecastLedger(window.localStorage, settled.records);
          ledgerRecordsRef.current = settled.records;
          setLedgerRecords(settled.records);
          if (!persisted) {
            setLedgerSync("local");
          } else if (onStateMutatedRef.current) {
            onStateMutatedRef.current();
            setLedgerSync("saved");
          } else {
            setLedgerSync("local");
            void pushStateToServer(window.localStorage).then((ok) =>
              setLedgerSync(ok ? "saved" : "local")
            );
          }
        }
      }
    );
    return () => {
      active = false;
    };
  }, [board]);

  const hasLive = useMemo(
    () => enrichedEvents.some((e) => e.phase === "in"),
    [enrichedEvents]
  );

  useEffect(() => {
    const intervalMs = hasLive ? 20_000 : 60_000;
    const timer = window.setInterval(() => void refresh(true), intervalMs);
    return () => window.clearInterval(timer);
  }, [dateOffset, hasLive]);

  useEffect(() => {
    if (tab !== "standings") return;
    const cfg = MULTI_SPORT_STANDINGS_LEAGUES[standingsLeagueIdx];
    if (!cfg) return;
    let active = true;
    setStandingsLoading(true);
    void loadMultiSportStandings(cfg.sport, cfg.espnSport, cfg.slug).then(
      (data) => {
        if (!active) return;
        setStandings(data);
        setStandingsLoading(false);
      }
    );
    return () => {
      active = false;
    };
  }, [tab, standingsLeagueIdx]);

  const query = search.trim().toLowerCase();

  const events = useMemo(() => {
    const filtered = enrichedEvents.filter((event) => {
      if (sportFilter !== "all" && event.sport !== sportFilter) return false;
      if (phaseFilter !== "all" && event.phase !== phaseFilter) return false;
      if (onlyAnalyzed && !event.odds && !event.analysis?.modelProbHome)
        return false;
      if (
        onlyPrecision &&
        event.analysis?.precisionShield?.tier !== "Máxima Precisão" &&
        event.analysis?.precisionShield?.tier !== "Alta Precisão"
      )
        return false;
      if (
        query &&
        !`${event.home} ${event.away} ${event.competition}`
          .toLowerCase()
          .includes(query)
      ) {
        return false;
      }
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === "live") {
        const rank = (p: MultiSportEvent["phase"]) => (p === "in" ? 0 : p === "pre" ? 1 : 2);
        const diff = rank(a.phase) - rank(b.phase);
        if (diff !== 0) return diff;
      }
      if (sortBy === "consensus") {
        const cA = a.analysis?.decorrelatedConsensus?.weightedConsensusPct ?? 0;
        const cB = b.analysis?.decorrelatedConsensus?.weightedConsensusPct ?? 0;
        if (cB !== cA) return cB - cA;
      }
      if (sortBy === "score") {
        const sA =
          a.analysis?.liveStudy?.bestPick?.score ??
          a.analysis?.preMatchStudy?.bestPick?.studyScore ??
          a.analysis?.reliabilityScore ??
          0;
        const sB =
          b.analysis?.liveStudy?.bestPick?.score ??
          b.analysis?.preMatchStudy?.bestPick?.studyScore ??
          b.analysis?.reliabilityScore ??
          0;
        if (sB !== sA) return sB - sA;
      }
      return Date.parse(a.start) - Date.parse(b.start);
    });
  }, [enrichedEvents, sportFilter, phaseFilter, onlyAnalyzed, onlyPrecision, query, sortBy]);

  const allSpotlights = useMemo(() => {
    return enrichedEvents
      .map((ev) => {
        if (ev.phase === "post") return null;
        const livePick = ev.phase === "in" ? ev.analysis?.liveStudy?.bestPick : null;
        const prePick = ev.phase === "pre" ? ev.analysis?.preMatchStudy?.bestPick : null;
        const dc = ev.analysis?.decorrelatedConsensus;
        const baseScore = livePick ? livePick.score + 6 : prePick ? prePick.studyScore : 0;
        const score = baseScore + (dc?.meetsThreshold70 ? 5 : 0);
        const pick = livePick ?? prePick;
        if (!pick || score < 58) return null;

        const mktLower = pick.market.toLowerCase();
        const selLower = pick.selection.toLowerCase();
        const homeLower = ev.home.toLowerCase();
        const awayLower = ev.away.toLowerCase();
        const hasAway = selLower.includes(awayLower) || mktLower === "2" || mktLower === "ml fora";
        const hasHome = selLower.includes(homeLower) || mktLower === "1" || mktLower === "ml casa";
        const side: "home" | "away" | null =
          hasAway && !hasHome ? "away" : hasHome && !hasAway ? "home" : null;
        const isMoneyline =
          side !== null &&
          !/(over|under|mais|menos|total|spread|handicap|set|map|golo|ponto)/i.test(pick.market);

        return {
          ev,
          isLive: Boolean(livePick),
          market: pick.market,
          selection: pick.selection,
          prob: livePick ? livePick.leaningProb : prePick!.probability,
          fairOdds: pick.fairOdds,
          score,
          note: livePick ? livePick.note : prePick!.thesis,
          side,
          isMoneyline,
          consensus70: Boolean(dc?.meetsThreshold70),
          consensusPct: dc?.weightedConsensusPct ?? null,
          executedAgents: dc?.executedAgents ?? 0,
          totalAgents: dc?.totalAgents ?? MULTI_SPORT_AGENT_SPECS.length,
          grade: ev.analysis?.reliabilityBreakdown?.grade ?? "B",
          exploratoryEdge: ev.analysis?.exploratoryEdge ?? null,
          gatePass: Boolean(ev.analysis?.qualityGate?.pass),
          supervisorDecision: ev.analysis?.supervisor?.decision ?? "Exploratório",
          precisionShield: ev.analysis?.precisionShield ?? null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.score - a.score);
  }, [enrichedEvents]);

  const filteredSpotlights = useMemo(() => {
    return allSpotlights
      .filter((item) => {
        if (spotlightFilter === "live") return item.isLive;
        if (spotlightFilter === "pre") return !item.isLive;
        if (spotlightFilter === "consensus") return item.consensus70;
        return true;
      })
      .slice(0, 6);
  }, [allSpotlights, spotlightFilter]);

  const liveCount = enrichedEvents.filter((e) => e.phase === "in").length;
  const consensus70Count = enrichedEvents.filter(
    (e) => e.analysis?.decorrelatedConsensus?.meetsThreshold70
  ).length;
  const gatePassCount = enrichedEvents.filter(
    (e) => e.analysis?.qualityGate?.pass
  ).length;
  const enrichedSummariesCount = Object.values(summariesMap).filter(
    (s) => s.status === "available" || s.status === "partial"
  ).length;

  const totalSettled = ledgerSummary.reduce((s, r) => s + r.settled, 0);
  const totalPending = ledgerSummary.reduce((s, r) => s + r.pending, 0);
  const avgAccuracy = (() => {
    const withAcc = ledgerSummary.filter((x) => x.settled > 0 && x.accuracy !== null);
    if (!withAcc.length) return null;
    const weighted = withAcc.reduce((s, x) => s + (x.accuracy ?? 0) * x.settled, 0);
    return weighted / Math.max(1, totalSettled);
  })();
  const bestSportBrier = (() => {
    const withBrier = ledgerSummary.filter((x) => x.brier !== null && x.settled >= 5);
    if (!withBrier.length) return null;
    return [...withBrier].sort((a, b) => (a.brier ?? 1) - (b.brier ?? 1))[0];
  })();

  const labelDate = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon",
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "Hora por confirmar";
  };

  const statusText =
    board?.status === "available"
      ? "Feeds ativos"
      : board?.status === "partial"
        ? "Feed parcial"
        : board?.status === "empty"
          ? "Sem eventos"
          : "Sem ligação";

  const filteredLeaderboardStats = useMemo(() => {
    return agentLearningOverall.stats.filter(
      (s) => agentFamilyFilter === "Todas" || s.family === agentFamilyFilter
    );
  }, [agentLearningOverall.stats, agentFamilyFilter]);

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">
            Basquetebol · Ténis · Hóquei · Andebol · Futsal · CS2
          </span>
          <h2>Outras modalidades</h2>
          <p>
            Jogos, probabilidades e sinais dos {MULTI_SPORT_AGENT_SPECS.length} agentes por modalidade.
          </p>
        </div>
        <div className="toolbar-actions">
          <span className="status-text">
            {loading ? "A carregar…" : statusText}
            {board
              ? ` · ${new Date(board.generatedAt).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon",
                  hour: "2-digit",
                  minute: "2-digit",
                })}`
              : ""}
          </span>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void refresh(true)}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? "spin" : ""} />
            {refreshing ? "A atualizar…" : "Atualizar"}
          </button>
        </div>
      </div>

      <div className="kpi-grid mb-md">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Eventos nesta data</span>
          </div>
          <strong className="mono-num">{enrichedEvents.length}</strong>
          <small>{enrichedSummariesCount} com Raio-X automático carregado</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Em direto agora</span>
          </div>
          <strong className="mono-num">{liveCount}</strong>
          <small>{hasLive ? "Telemetria ao vivo a cada 20s" : "Atualização a cada 60s"}</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Consenso ≥ 70%</span>
          </div>
          <strong className="mono-num">{consensus70Count}</strong>
          <small>{gatePassCount} eventos aprovam filtro de edge por modalidade</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Calibração fora da amostra</span>
          </div>
          <strong className="mono-num">
            {totalSettled > 0 ? `${totalSettled} res.` : `${totalPending} pend.`}
          </strong>
          <small>
            {bestSportBrier && bestSportBrier.brier !== null
              ? `${SPORT_DISPLAY_NAME[bestSportBrier.sport] ?? bestSportBrier.sport}: Brier ${bestSportBrier.brier.toFixed(3)}`
              : avgAccuracy !== null
                ? `Acerto global ${(avgAccuracy * 100).toFixed(1)}%`
                : "Registo automático pré-evento ativo"}
          </small>
        </div>
      </div>

      <div className="daily-teaser-bar mb-md">
        <div className="daily-teaser-info">
          <Database size={18} />
          <div>
            <strong>
              Aprendizagem contínua multidesportiva · {MULTI_SPORT_AGENT_SPECS.length} agentes autônomos
            </strong>
            <span>
              {totalSettled > 0
                ? `${totalSettled} jogos liquidados · ${totalPending} pendentes${avgAccuracy !== null ? ` · acerto global ${(avgAccuracy * 100).toFixed(1)}%` : ""} · ${Object.values(calibrationBySport).filter((c) => c.calibrationApplied).length} modalidade(s) com compressão empírica ativa.`
                : `${totalPending} previsões pré-evento registadas aguardando resultado final para recalibrar pesos Brier por agente.`}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="secondary-btn"
          onClick={() => setTab("calibration")}
        >
          Ver calibração e {MULTI_SPORT_AGENT_SPECS.length} agentes
        </button>
      </div>

      {allSpotlights.length > 0 && (
        <div className="details-block mb-md">
          <div className="card-head-row mb-sm">
            <div>
              <strong>
                <Sparkles size={14} className="inline-icon" /> Mestres Multidesportivos · Destaques Quantitativos
              </strong>
              <span className="muted-label block-sub">
                Cruzamento de {MULTI_SPORT_AGENT_SPECS.length} agentes, consenso decorrelacionado, valor justo e controlo de qualidade por modalidade
              </span>
            </div>
            <div className="segmented-tabs" role="tablist" aria-label="Filtrar destaques multidesportivos">
              {(
                [
                  { id: "all", label: "Todos" },
                  { id: "live", label: "Em direto" },
                  { id: "pre", label: "Pré-jogo" },
                  { id: "consensus", label: "Consenso ≥ 70%" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={spotlightFilter === f.id}
                  className={spotlightFilter === f.id ? "seg-tab active" : "seg-tab"}
                  onClick={() => setSpotlightFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredSpotlights.length === 0 ? (
            <p className="muted-inline">Sem destaques para este sub-filtro neste momento.</p>
          ) : (
            <div className="highlights-grid">
              {filteredSpotlights.map((item) => {
                const leansAway = item.side === "away";
                const leansHome = item.side === "home";
                const spotOdds = leansAway
                  ? item.ev.odds?.awayOdds
                  : leansHome
                    ? item.ev.odds?.homeOdds
                    : undefined;
                const spotSideKey = leansAway ? "2" : "1";
                const spotSel = leansAway ? item.ev.away : item.ev.home;
                const spotProb = leansAway
                  ? item.ev.analysis?.modelProbAway ?? item.prob ?? undefined
                  : item.ev.analysis?.modelProbHome ?? item.prob ?? undefined;
                const spotSlipId = `ms:${item.ev.id}:${spotSideKey}`;
                const spotInSlip = slip.some((s) => s.id === spotSlipId);
                const canQuickSlip = Boolean(
                  togglePick && item.ev.phase !== "post" && item.isMoneyline && spotOdds
                );
                return (
                  <div className="clean-card" key={`ms-spot-${item.ev.id}`}>
                    <div className="clean-card-head">
                      <span className="muted-inline">
                        {item.ev.competition} · {item.isLive ? "Ao vivo" : labelDate(item.ev.start)} · Grau {item.grade}
                      </span>
                      <span className="mono-num text-positive">
                        Índice {Math.min(99, item.score)}
                      </span>
                    </div>
                    <strong>
                      {item.ev.home} vs {item.ev.away}
                    </strong>
                    <p className="card-body-text mono-num mt-xs">
                      {item.market} — {item.selection}
                      {item.prob !== null ? ` (${pct(item.prob)})` : ""}
                      {item.fairOdds ? ` · justa @${item.fairOdds.toFixed(2)}` : ""}
                    </p>
                    <div className="ms-spot-metrics mono-num">
                      {item.consensusPct !== null && (
                        <span className={item.consensus70 ? "text-positive" : undefined}>
                          Consenso {item.consensusPct.toFixed(0)}% ({item.executedAgents}/{item.totalAgents} ag.)
                        </span>
                      )}
                      {item.exploratoryEdge && (
                        <span>
                          Edge {item.exploratoryEdge.edge >= 0 ? "+" : ""}
                          {pct(item.exploratoryEdge.edge)} · EV{" "}
                          {item.exploratoryEdge.expectedValue >= 0 ? "+" : ""}
                          {pct(item.exploratoryEdge.expectedValue)}
                        </span>
                      )}
                      <span>
                        {item.supervisorDecision} · {item.gatePass ? "Gate OK" : "Em retenção"}
                        {item.precisionShield ? ` · ${item.precisionShield.tier}` : ""}
                      </span>
                    </div>
                    <small className="muted-inline">{item.note}</small>
                    {canQuickSlip && spotOdds && (
                      <div className="mt-sm">
                        <button
                          type="button"
                          className={spotInSlip ? "secondary-btn xray-trigger-btn" : "primary-btn xray-trigger-btn"}
                          onClick={() =>
                            togglePick!({
                              id: spotSlipId,
                              matchId: item.ev.id,
                              match: `${item.ev.home} vs ${item.ev.away}`,
                              league: item.ev.competition,
                              market: `Vencedor · ${spotSel}`,
                              selection: spotSel,
                              odds: spotOdds,
                              probability: spotProb,
                              sport: item.ev.sport,
                            })
                          }
                        >
                          <Ticket size={13} />
                          {spotInSlip ? "No Boletim" : `Boletim: ${spotSel} @ ${spotOdds.toFixed(2)}`}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="segmented-tabs" role="tablist" aria-label="Vista multidesportiva">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "events"}
          className={tab === "events" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("events")}
        >
          <Activity size={14} /> Calendário e análise
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "standings"}
          className={tab === "standings" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("standings")}
        >
          <Trophy size={14} /> Classificações oficiais
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "calibration"}
          className={tab === "calibration" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("calibration")}
        >
          <BrainCircuit size={14} /> Calibração e {MULTI_SPORT_AGENT_SPECS.length} agentes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "coverage"}
          className={tab === "coverage" ? "seg-tab active" : "seg-tab"}
          onClick={() => setTab("coverage")}
        >
          <ShieldCheck size={14} /> Fontes e cobertura
        </button>
      </div>

      {tab === "events" && (
        <div className="stack-md">
          <div className="segmented-tabs" role="tablist" aria-label="Filtrar modalidade">
            {SPORT_LABELS.map((item) => {
              const count =
                item.id === "all"
                  ? enrichedEvents.length
                  : enrichedEvents.filter((e) => e.sport === item.id).length;
              return (
                <button
                  type="button"
                  key={item.id}
                  role="tab"
                  aria-selected={sportFilter === item.id}
                  className={sportFilter === item.id ? "seg-tab active" : "seg-tab"}
                  onClick={() => setSportFilter(item.id)}
                >
                  {item.label} <span className="tab-num">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="filter-bar">
            <div className="segmented-tabs" role="tablist" aria-label="Filtrar estado">
              {(
                [
                  { id: "all", label: "Todos" },
                  { id: "in", label: "Em direto" },
                  { id: "pre", label: "Por começar" },
                  { id: "post", label: "Terminados" },
                ] as const
              ).map((p) => (
                <button
                  type="button"
                  key={p.id}
                  role="tab"
                  aria-selected={phaseFilter === p.id}
                  className={phaseFilter === p.id ? "seg-tab active" : "seg-tab"}
                  onClick={() => setPhaseFilter(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="filter-controls">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                aria-label="Ordenar eventos multidesportivos"
              >
                <option value="score">Ordenar: Índice de Estudo</option>
                <option value="consensus">Ordenar: Consenso {MULTI_SPORT_AGENT_SPECS.length} Agentes</option>
                <option value="live">Ordenar: Em direto primeiro</option>
                <option value="kickoff">Ordenar: Hora de início</option>
              </select>
              <button
                type="button"
                className={onlyAnalyzed ? "toggle-btn active" : "toggle-btn"}
                onClick={() => setOnlyAnalyzed((v) => !v)}
              >
                Só com leitura / odds
              </button>
              <button
                type="button"
                className={onlyPrecision ? "toggle-btn active" : "toggle-btn"}
                onClick={() => setOnlyPrecision((v) => !v)}
                aria-pressed={onlyPrecision}
              >
                Só Alta/Máx. Precisão
              </button>
              <div className="inline-search">
                <Search size={15} />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Procurar equipa ou liga…"
                  aria-label="Procurar evento multidesportivo"
                />
              </div>
            </div>
          </div>

          {loading && !board ? (
            <div className="skeleton-grid" aria-label="A consultar os calendários multidesportivos">
              {[0, 1, 2, 3].map((idx) => (
                <div className="skeleton-card" key={idx}>
                  <div className="skeleton-line w-40" />
                  <div className="skeleton-line w-85" />
                  <div className="skeleton-line w-65" />
                </div>
              ))}
            </div>
          ) : events.length === 0 ? (
            <div className="empty-box">
              {board?.failedCompetitions.some((x) => x.includes("chave gratuita")) &&
              ["all", "handball", "futsal", "cs2"].includes(sportFilter)
                ? "Sem eventos para este filtro. Andebol, Futsal e CS2 requerem configuração opcional de SPORTS_API_KEY ou GGSCORE_API_KEY."
                : "Não existem eventos devolvidos para esta seleção e data."}
            </div>
          ) : (
            <div className="multisport-grid">
              {events.map((event) => {
                const lSum = ledgerSummary.find((x) => x.sport === event.sport);
                const lVal = validationBySport[event.sport];
                return (
                  <MultiSportCard
                    key={event.id}
                    event={event}
                    summary={summariesMap[event.id] ?? null}
                    ledgerStats={
                      lSum
                        ? {
                            settled: lSum.settled,
                            brier: lSum.brier,
                            logLoss: lSum.logLoss,
                            accuracy: lSum.accuracy,
                            eligibleVsMarket: lVal?.eligible ?? false,
                          }
                        : null
                    }
                    onSummaryLoaded={(s) =>
                      setSummariesMap((prev) => ({ ...prev, [event.id]: s }))
                    }
                    labelDate={labelDate}
                    slip={slip}
                    togglePick={togglePick}
                  />
                );
              })}
            </div>
          )}

          {board && board.failedCompetitions.length > 0 && (
            <div className="notice-box">
              <Database size={16} />
              <span>
                Fontes opcionais sem resposta ou chave não configurada:{" "}
                {board.failedCompetitions.join(" · ")}.
                {board.events.length > 0 ? " As restantes fontes continuam disponíveis." : ""}
              </span>
            </div>
          )}
        </div>
      )}

      {tab === "standings" && (
        <div className="stack-lg">
          <div className="segmented-tabs" role="tablist" aria-label="Liga da classificação">
            {MULTI_SPORT_STANDINGS_LEAGUES.map((cfg, idx) => (
              <button
                type="button"
                key={cfg.slug}
                role="tab"
                aria-selected={standingsLeagueIdx === idx}
                className={standingsLeagueIdx === idx ? "seg-tab active" : "seg-tab"}
                onClick={() => setStandingsLeagueIdx(idx)}
              >
                {cfg.name}
              </button>
            ))}
          </div>

          {standingsLoading ? (
            <div className="empty-box">A carregar classificações oficiais ESPN…</div>
          ) : !standings || standings.groups.length === 0 ? (
            <div className="empty-box">
              Classificação indisponível neste momento para esta liga.
            </div>
          ) : (
            <div className="stack-lg">
              {standings.groups.map((group) => (
                <div key={group.name}>
                  <div className="subpanel-head">
                    <div>
                      <h3>{group.name}</h3>
                      <p>Classificação oficial ESPN · registo, percentagem real, expectativa Pitagórica e diferencial</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Equipa</th>
                          <th className="num-col">V</th>
                          <th className="num-col">D</th>
                          <th className="num-col">% Vit.</th>
                          <th className="num-col">% Pitag.</th>
                          <th className="num-col">Média PF</th>
                          <th className="num-col">Média PA</th>
                          <th className="num-col">Dif.</th>
                          <th className="num-col">Série</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.entries.map((row) => {
                          const pf = row.avgFor ? Number(String(row.avgFor).replace(/[^0-9.\-]/g, "")) : null;
                          const pa = row.avgAgainst ? Number(String(row.avgAgainst).replace(/[^0-9.\-]/g, "")) : null;
                          const pyth = computePythagoreanWinPct(
                            pf !== null && Number.isFinite(pf) ? pf : null,
                            pa !== null && Number.isFinite(pa) ? pa : null,
                            standings.sport
                          );
                          return (
                            <tr key={`${group.name}-${row.team}`}>
                              <td className="mono-num">{row.rank ?? "—"}</td>
                              <td>
                                <strong>{row.team}</strong>
                              </td>
                              <td className="num-col mono-num">{row.wins ?? "—"}</td>
                              <td className="num-col mono-num">{row.losses ?? "—"}</td>
                              <td className="num-col mono-num">
                                {row.winPct !== null ? `${(row.winPct * 100).toFixed(1)}%` : "—"}
                              </td>
                              <td className="num-col mono-num">
                                {pyth !== null ? `${(pyth * 100).toFixed(1)}%` : "—"}
                              </td>
                              <td className="num-col mono-num">{row.avgFor ?? "—"}</td>
                              <td className="num-col mono-num">{row.avgAgainst ?? "—"}</td>
                              <td className="num-col mono-num">{row.differential ?? "—"}</td>
                              <td className="num-col mono-num">{row.streak ?? "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "calibration" && (
        <div className="stack-lg">
          <div className="subpanel">
            <div className="clean-card-head">
              <div>
                <h3>Validação Histórica & Brier por Modalidade</h3>
                <p className="card-body-text">
                  Cada previsão pré-evento é congelada antes do início e comparada com as odds sem margem para desbloquear apenas quando supera Brier e Log Loss com amostra mínima.
                </p>
              </div>
              <span className="muted-label">
                {ledgerSync === "saved"
                  ? "Sincronizado"
                  : ledgerSync === "local"
                    ? "Local · sync pendente"
                    : "Auditoria ativa"}
              </span>
            </div>

            {ledgerSummary.length === 0 ? (
              <p className="muted-inline">
                Ainda não existem previsões pré-evento registadas. Navegue pelo calendário para iniciar a recolha automática.
              </p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Modalidade</th>
                      <th className="num-col">Registos</th>
                      <th className="num-col">Liquidados</th>
                      <th className="num-col">Acerto</th>
                      <th className="num-col">Brier Modelo</th>
                      <th className="num-col">Brier Mercado</th>
                      <th className="num-col">Log Loss</th>
                      <th>Estado de Validação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledgerSummary.map((item) => {
                      const val = validationBySport[item.sport];
                      const cal = calibrationBySport[item.sport];
                      return (
                        <tr key={item.sport}>
                          <td>
                            <strong>{SPORT_DISPLAY_NAME[item.sport] ?? item.sport}</strong>
                          </td>
                          <td className="num-col mono-num">{item.forecasts}</td>
                          <td className="num-col mono-num">
                            {item.settled} <small>({item.pending} pend.)</small>
                          </td>
                          <td className="num-col mono-num">
                            {item.accuracy !== null ? `${(item.accuracy * 100).toFixed(1)}%` : "—"}
                          </td>
                          <td className="num-col mono-num">
                            {item.brier !== null ? item.brier.toFixed(3) : "—"}
                          </td>
                          <td className="num-col mono-num">
                            {val?.market.brier !== null && val?.market.brier !== undefined
                              ? val.market.brier.toFixed(3)
                              : "—"}
                          </td>
                          <td className="num-col mono-num">
                            {item.logLoss !== null ? item.logLoss.toFixed(3) : "—"}
                          </td>
                          <td>
                            <span className={val?.eligible ? "text-positive" : "muted-inline"}>
                              {val?.eligible
                                ? "Validada vs mercado"
                                : cal?.calibrationApplied
                                  ? `Compressão ${(cal.shrinkageTowardCenter * 100).toFixed(0)}% ativa`
                                  : `Em recolha (${item.settled}/20)`}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="subpanel">
            <h3>Curva de Confiabilidade Empírica (Bandas de Probabilidade)</h3>
            <p className="card-body-text">
              Compara a probabilidade média atribuída pelo modelo em cada faixa com a taxa real observada após o fecho dos encontros.
            </p>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Faixa de Probabilidade</th>
                    <th className="num-col">Jogos</th>
                    <th className="num-col">Média Prevista</th>
                    <th className="num-col">Taxa Real</th>
                    <th className="num-col">Desvio (pp)</th>
                  </tr>
                </thead>
                <tbody>
                  {confidenceBuckets.map((b) => (
                    <tr key={b.label}>
                      <td className="mono-num">
                        <strong>{b.label}</strong>
                      </td>
                      <td className="num-col mono-num">{b.count}</td>
                      <td className="num-col mono-num">
                        {b.avgPredicted !== null ? pct(b.avgPredicted) : "—"}
                      </td>
                      <td className="num-col mono-num">
                        {b.realizedRate !== null ? pct(b.realizedRate) : "—"}
                      </td>
                      <td
                        className={`num-col mono-num ${
                          b.gapPp === null
                            ? ""
                            : b.gapPp >= -2
                              ? "text-positive"
                              : "text-warning"
                        }`}
                      >
                        {b.gapPp !== null ? `${b.gapPp >= 0 ? "+" : ""}${b.gapPp} pp` : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="subpanel">
            <div className="clean-card-head">
              <div>
                <h3>Desempenho dos {MULTI_SPORT_AGENT_SPECS.length} Agentes Autônomos Multidesportivos</h3>
                <p className="card-body-text">
                  Cada agente recebe peso adaptativo (0,55x a 1,45x) conforme o seu Brier Score histórico fora da amostra.
                </p>
              </div>
            </div>
            <div className="segmented-tabs" role="tablist" aria-label="Filtrar família de agentes">
              {COUNCIL_FAMILIES.map((fam) => (
                <button
                  key={fam}
                  type="button"
                  role="tab"
                  aria-selected={agentFamilyFilter === fam}
                  className={agentFamilyFilter === fam ? "seg-tab active" : "seg-tab"}
                  onClick={() => setAgentFamilyFilter(fam)}
                >
                  {fam}
                </button>
              ))}
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Agente</th>
                    <th>Família</th>
                    <th className="num-col">Resolvidos</th>
                    <th className="num-col">Acerto</th>
                    <th className="num-col">Brier</th>
                    <th className="num-col">Peso</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLeaderboardStats.map((st) => (
                    <tr key={st.id}>
                      <td>
                        <strong>{st.name}</strong>
                      </td>
                      <td className="muted-inline">{st.family}</td>
                      <td className="num-col mono-num">{st.resolved}</td>
                      <td className="num-col mono-num">
                        {st.hitRate !== null ? `${(st.hitRate * 100).toFixed(1)}%` : "—"}
                      </td>
                      <td className="num-col mono-num">
                        {st.brier !== null ? st.brier.toFixed(3) : "—"}
                      </td>
                      <td className="num-col mono-num">{st.learnedWeight.toFixed(2)}x</td>
                      <td>
                        <span
                          className={
                            st.status === "reforçado"
                              ? "text-positive"
                              : st.status === "penalizado"
                                ? "text-warning"
                                : "muted-inline"
                          }
                        >
                          {st.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "coverage" && (
        <div className="coverage-section">
          <h3>Cobertura e transparência das fontes multidesportivas</h3>
          <p className="card-body-text">
            Todas as ligas ESPN fornecem registos V-D oficiais, médias de pontuação, parciais por período, líderes estatísticos e cotações reais quando disponibilizadas. Nenhum número ou odd é inventado.
          </p>
          <div className="coverage-grid">
            {MULTI_SPORT_FEED_COVERAGE.map((item) => (
              <div className="clean-card" key={item.sport}>
                <div className="clean-card-head">
                  <strong>{item.sport}</strong>
                  <span
                    className={
                      item.status === "Ligado" ? "text-positive" : "text-warning"
                    }
                  >
                    {item.status}
                  </span>
                </div>
                <p className="muted-inline">{item.competitions.join(" · ")}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function MultiSportCard({
  event,
  summary,
  ledgerStats,
  onSummaryLoaded,
  labelDate,
  slip,
  togglePick,
}: {
  event: MultiSportEvent;
  summary: MultiSportEventSummary | null;
  ledgerStats?: {
    settled: number;
    brier: number | null;
    logLoss: number | null;
    accuracy: number | null;
    eligibleVsMarket: boolean;
  } | null;
  onSummaryLoaded: (summary: MultiSportEventSummary) => void;
  labelDate: (value: string) => string;
  slip: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [councilOpen, setCouncilOpen] = useState(false);
  const [councilFamily, setCouncilFamily] = useState<string>("Todas");
  const [summaryLoading, setSummaryLoading] = useState(false);

  const live = event.phase === "in";
  const finished = event.phase === "post";
  const a = event.analysis;
  const fullVotes = a?.fullCouncil ?? a?.agentCouncil ?? [];
  const executedCouncil = fullVotes.filter((v) => v.status === "executed");
  const dc = a?.decorrelatedConsensus;

  const filteredCouncilVotes = useMemo(
    () =>
      fullVotes.filter(
        (v) => councilFamily === "Todas" || v.family === councilFamily
      ),
    [fullVotes, councilFamily]
  );

  const handleToggleDetails = async () => {
    const next = !expanded;
    setExpanded(next);
    if (
      next &&
      !summary &&
      event.espnSport &&
      event.espnSlug &&
      /^\d+$/.test(event.id)
    ) {
      setSummaryLoading(true);
      try {
        const res = await loadMultiSportEventSummary(
          event.espnSport,
          event.espnSlug,
          event.id
        );
        onSummaryLoaded(res);
      } finally {
        setSummaryLoading(false);
      }
    }
  };

  const periodPrefix = event.sport === "tennis" ? "S" : event.sport === "hockey" ? "P" : event.sport === "baseball" ? "I" : "Q";
  const lsCount = event.linescores
    ? Math.max(event.linescores.home.length, event.linescores.away.length)
    : 0;

  return (
    <article
      className={
        live
          ? "clean-card is-live"
          : finished
            ? "clean-card is-finished"
            : "clean-card"
      }
    >
      <div className="clean-card-head">
        <span className="muted-inline">
          {event.competition} · {labelDate(event.start)}
          {event.broadcast ? ` · ${event.broadcast}` : ""}
        </span>
        <span className={`state-text state-${event.phase}`}>
          {live ? `Em direto (${pt(event.detail)})` : finished ? "Terminado" : pt(event.detail) || "Agendado"}
        </span>
      </div>

      <div className="multisport-scores">
        <div>
          <span className="multisport-team-line">
            {event.homeRank ? <small className="rank-prefix">#{event.homeRank}</small> : null}
            {event.home}
            {event.homeRecord ? (
              <small className="muted-inline"> ({event.homeRecord})</small>
            ) : null}
          </span>
          <strong className="mono-num">{event.homeScore ?? "—"}</strong>
        </div>
        <div>
          <span className="multisport-team-line">
            {event.awayRank ? <small className="rank-prefix">#{event.awayRank}</small> : null}
            {event.away}
            {event.awayRecord ? (
              <small className="muted-inline"> ({event.awayRecord})</small>
            ) : null}
          </span>
          <strong className="mono-num">{event.awayScore ?? "—"}</strong>
        </div>
      </div>

      {event.linescores && lsCount > 0 && (
        <div className="ms-linescore-table mono-num" aria-label="Parciais do encontro">
          <div className="ms-ls-row ms-ls-head">
            <span>Equipa</span>
            {Array.from({ length: lsCount }, (_, i) => (
              <span key={i}>
                {periodPrefix}
                {i + 1}
              </span>
            ))}
            <span>T</span>
          </div>
          <div className="ms-ls-row">
            <span className="ms-ls-team">{event.home}</span>
            {Array.from({ length: lsCount }, (_, i) => (
              <span key={i}>{event.linescores?.home[i] ?? "—"}</span>
            ))}
            <b>{event.homeScore ?? "—"}</b>
          </div>
          <div className="ms-ls-row">
            <span className="ms-ls-team">{event.away}</span>
            {Array.from({ length: lsCount }, (_, i) => (
              <span key={i}>{event.linescores?.away[i] ?? "—"}</span>
            ))}
            <b>{event.awayScore ?? "—"}</b>
          </div>
        </div>
      )}

      {event.odds && (
        <div className="card-meta-line">
          {event.odds.homeOdds && event.odds.awayOdds ? (
            <span className="mono-num">
              Odds ({event.odds.provider ?? "Operador"}): Casa{" "}
              <b>{event.odds.homeOdds.toFixed(2)}</b> · Fora{" "}
              <b>{event.odds.awayOdds.toFixed(2)}</b>
              {event.odds.overround
                ? ` · margem +${((event.odds.overround - 1) * 100).toFixed(1)}%`
                : ""}
            </span>
          ) : null}
          {event.odds.details && !/[+-]\d{3,}$/.test(event.odds.details) && <span>Handicap: {event.odds.details}</span>}
          {event.odds.overUnder !== null && (
            <span className="mono-num">Total Mais/Menos {event.odds.overUnder}</span>
          )}
        </div>
      )}

      {togglePick && !finished && event.odds?.homeOdds && event.odds?.awayOdds && (
        <div className="ms-odds-pick-row" aria-label="Adicionar vencedor ao boletim">
          {(
            [
              {
                key: "1",
                selection: event.home,
                odds: event.odds.homeOdds,
                prob: a?.modelProbHome ?? undefined,
              },
              {
                key: "2",
                selection: event.away,
                odds: event.odds.awayOdds,
                prob: a?.modelProbAway ?? undefined,
              },
            ] as const
          ).map((opt) => {
            const pickId = `ms:${event.id}:${opt.key}`;
            const active = slip.some((s) => s.id === pickId);
            return (
              <button
                key={opt.key}
                type="button"
                className={active ? "ms-odd-btn selected" : "ms-odd-btn"}
                onClick={() =>
                  togglePick({
                    id: pickId,
                    matchId: event.id,
                    match: `${event.home} vs ${event.away}`,
                    league: event.competition,
                    market: `Vencedor · ${opt.selection}`,
                    selection: opt.selection,
                    odds: opt.odds,
                    probability: opt.prob,
                    sport: event.sport,
                  })
                }
                aria-pressed={active}
              >
                <span>{opt.selection}</span>
                <strong>@ {opt.odds.toFixed(2)}</strong>
              </button>
            );
          })}
        </div>
      )}

      {a && (
        <div className="multisport-analysis-box">
          <div className="clean-card-head">
            <span className="muted-label mono-num">
              {a.reliabilityBreakdown ? `Grau ${a.reliabilityBreakdown.grade} · ` : ""}
              Qualidade {a.reliabilityScore}/100 ·{" "}
              {a.supervisor?.decision ?? "Exploratório"}
              {a.qualityGate ? ` · ${a.qualityGate.pass ? "Gate OK" : "Em retenção"}` : ""}
              {a.precisionShield
                ? ` · ${a.precisionShield.tier}${a.precisionShield.trapVetoes > 0 ? ` (${a.precisionShield.trapVetoes} veto)` : ""}`
                : ""}
            </span>
          </div>

          {a.modelProbHome !== null && a.modelProbAway !== null && (
            <p className="card-body-text mono-num">
              {a.basis.startsWith("Elo com") ? "Elo testado" : `Modelo (${a.validationStatus === "validated" ? "validado" : "em calibração"})`}: Casa{" "}
              <b>{pct(a.modelProbHome)}</b> · Fora <b>{pct(a.modelProbAway)}</b>
              {a.pythagoreanProbHome !== null && a.pythagoreanProbHome !== undefined
                ? ` · Pitagórico ${pct(a.pythagoreanProbHome)}`
                : ""}
              {event.odds?.fairHome && event.odds?.fairAway
                ? ` · Mercado sem margem: ${pct(event.odds.fairHome)} / ${pct(event.odds.fairAway)}`
                : ""}
            </p>
          )}

          {a.bestPlay && a.bestEdge !== null ? (
            <p className="text-positive mono-num compact-copy-sm">
              Valor validado: {a.bestPlay} · Margem +{pct(a.bestEdge)} · EV{" "}
              {a.expectedValue !== null ? `+${pct(a.expectedValue)}` : "—"} · ¼-Kelly{" "}
              {pct(a.kellyFraction)}
            </p>
          ) : a.exploratoryEdge ? (
            <p
              className={`mono-num compact-copy-sm ${
                a.exploratoryEdge.edge >= 0.03 ? "text-positive" : "muted-inline"
              }`}
            >
              Sinal exploratório ({a.exploratoryEdge.selection}): Edge{" "}
              {a.exploratoryEdge.edge >= 0 ? "+" : ""}
              {pct(a.exploratoryEdge.edge)} · EV{" "}
              {a.exploratoryEdge.expectedValue >= 0 ? "+" : ""}
              {pct(a.exploratoryEdge.expectedValue)} · ¼-Kelly sim.{" "}
              {pct(a.exploratoryEdge.quarterKelly)}
            </p>
          ) : event.phase === "pre" && a.modelProbHome !== null && event.odds?.fairHome ? (
            <p className="muted-inline compact-copy-sm">
              O modelo está demasiado longe do mercado para isto ser valor. Confia nas odds.
            </p>
          ) : null}

          {a.impliedTeamTotals && (
            <p className="muted-inline mono-num compact-copy-xs">
              Projeção por equipa: {event.home} {a.impliedTeamTotals.home} vs {event.away}{" "}
              {a.impliedTeamTotals.away}
            </p>
          )}

          {a.markovSets && (
            <p className="card-body-text mono-num compact-copy-sm">
              Markov Ténis: Set Casa <b>{pct(a.markovSets.setHome)}</b> · Fora{" "}
              <b>{pct(a.markovSets.setAway)}</b> · ~{a.markovSets.expectedSets.toFixed(2)} sets
            </p>
          )}

          {a.reliabilityBreakdown && (
            <div className="reliability-pillars mono-num">
              <span>Dados {a.reliabilityBreakdown.dataCoverage}/25</span>
              <span>Amostra {a.reliabilityBreakdown.sampleStrength}/25</span>
              <span>Mercado {a.reliabilityBreakdown.marketAlignment}/20</span>
              <span>Contexto {a.reliabilityBreakdown.contextDepth}/15</span>
              <span>Consenso {a.reliabilityBreakdown.consensusStrength}/15</span>
            </div>
          )}

          <small className="muted-label">{a.paceNote}</small>

          {!live && a.preMatchStudy && a.preMatchStudy.bestPick && (
            <div className="multisport-live-study">
              <div className="clean-card-head">
                <span className="muted-label">
                  Estudo Pré-Jogo ({a.preMatchStudy.sportLabel})
                </span>
                <span className="muted-label mono-num">
                  {a.preMatchStudy.projectedTotal !== null
                    ? `Total est. ${a.preMatchStudy.projectedTotal}`
                    : "Em validação"}
                </span>
              </div>
              <p className="text-positive mono-num compact-copy-sm">
                Principal leitura: {a.preMatchStudy.bestPick.market} —{" "}
                {a.preMatchStudy.bestPick.selection}
                {a.preMatchStudy.bestPick.probability !== null
                  ? ` (${pct(a.preMatchStudy.bestPick.probability)})`
                  : ""}
                {a.preMatchStudy.bestPick.fairOdds
                  ? ` · justa @${a.preMatchStudy.bestPick.fairOdds.toFixed(2)}`
                  : ""}
              </p>
              <p className="muted-inline">{a.preMatchStudy.bestPick.thesis}</p>
              {a.preMatchStudy.topOpportunities.length > 1 && (
                <p className="muted-inline mono-num compact-copy-xs">
                  Outros mercados:{" "}
                  {a.preMatchStudy.topOpportunities
                    .slice(1)
                    .map(
                      (o) =>
                        `${o.market}${o.probability !== null ? ` (${pct(o.probability)})` : ""}`
                    )
                    .join(" · ")}
                </p>
              )}
            </div>
          )}

          {live && a.liveStudy && (
            <div className="multisport-live-study">
              <div className="clean-card-head">
                <span className="muted-label">
                  Estudo ao Vivo ({a.liveStudy.sportLabel}) · Ritmo {a.liveStudy.paceLabel}
                </span>
                <span className="muted-label mono-num">
                  {a.liveStudy.liveShiftPp !== null && a.liveStudy.liveShiftPp !== undefined
                    ? `Desvio ${a.liveStudy.liveShiftPp >= 0 ? "+" : ""}${a.liveStudy.liveShiftPp} pp`
                    : a.liveStudy.projectedTotal !== null
                      ? `Proj. total ${a.liveStudy.projectedTotal}`
                      : "Modelo em validação"}
                </span>
              </div>
              <p className="muted-inline">{a.liveStudy.stateSummary}</p>
              {a.liveStudy.momentumNote && (
                <p className="muted-inline compact-copy-xs">{a.liveStudy.momentumNote}</p>
              )}
              {a.liveStudy.bestPick && (
                <p className="text-positive mono-num compact-copy-sm">
                  Melhor leitura: {a.liveStudy.bestPick.market} —{" "}
                  {a.liveStudy.bestPick.selection} (
                  {a.liveStudy.bestPick.leaningProb !== null
                    ? pct(a.liveStudy.bestPick.leaningProb)
                    : a.liveStudy.bestPick.basisLabel}
                  {a.liveStudy.bestPick.fairOdds
                    ? ` · justa @${a.liveStudy.bestPick.fairOdds.toFixed(2)}`
                    : ""}
                  ) · {a.liveStudy.bestPick.note}
                </p>
              )}
              {a.liveStudy.topOpportunities.length > 1 && (
                <p className="muted-inline mono-num compact-copy-xs">
                  Alternativas:{" "}
                  {a.liveStudy.topOpportunities
                    .slice(1, 3)
                    .map(
                      (o) =>
                        `${o.market} (${o.leaningProb !== null ? pct(o.leaningProb) : o.basisLabel})`
                    )
                    .join(" · ")}
                </p>
              )}
            </div>
          )}

          {fullVotes.length > 0 && (
            <div className="mt-sm">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setCouncilOpen((v) => !v)}
              >
                <BrainCircuit size={14} />
                Conselho {executedCouncil.length}/{fullVotes.length} agentes
                {dc && dc.topSide
                  ? ` · ${dc.topSide === "home" ? event.home : event.away} ${dc.weightedConsensusPct.toFixed(0)}% (${dc.decisiveFamiliesCount} fam.)`
                  : ""}
              </button>
              {councilOpen && (
                <div className="details-block mt-sm">
                  {dc && dc.executedAgents > 0 && (
                    <>
                      <div className="xray-vote-bar" aria-label="Distribuição de votos do conselho">
                        <div
                          className="xray-vote-seg v-1"
                          style={{
                            width: `${(dc.homeVotes / Math.max(1, dc.executedAgents)) * 100}%`,
                          }}
                          title={`${event.home}: ${dc.homeVotes}`}
                        />
                        <div
                          className="xray-vote-seg v-n"
                          style={{
                            width: `${(dc.neutralVotes / Math.max(1, dc.executedAgents)) * 100}%`,
                          }}
                          title={`Neutros: ${dc.neutralVotes}`}
                        />
                        <div
                          className="xray-vote-seg v-2"
                          style={{
                            width: `${(dc.awayVotes / Math.max(1, dc.executedAgents)) * 100}%`,
                          }}
                          title={`${event.away}: ${dc.awayVotes}`}
                        />
                      </div>
                      <div className="card-meta-line mono-num mb-xs">
                        <span className="text-positive">
                          {event.home}: {dc.homeVotes}
                        </span>
                        <span>Neutro: {dc.neutralVotes}</span>
                        <span className="text-info">
                          {event.away}: {dc.awayVotes}
                        </span>
                        <span>Em espera: {dc.waitingVotes}</span>
                      </div>
                    </>
                  )}
                  <div className="agent-filter-row mb-xs">
                    {COUNCIL_FAMILIES.map((fam) => (
                      <button
                        key={fam}
                        type="button"
                        className={councilFamily === fam ? "toggle-btn active" : "toggle-btn"}
                        onClick={() => setCouncilFamily(fam)}
                      >
                        {fam}
                      </button>
                    ))}
                  </div>
                  {filteredCouncilVotes.map((v) => (
                    <div key={v.id} className="compact-copy-sm mb-xs">
                      <b>{v.agent}</b>{" "}
                      <span className="muted-inline">
                        ({v.family} ·{" "}
                        {v.status === "waiting"
                          ? "em espera"
                          : v.vote === "home"
                            ? event.home
                            : v.vote === "away"
                              ? event.away
                              : "Neutro"}
                        {v.status === "executed" && v.confidence > 0
                          ? ` · ${pct(v.confidence)}`
                          : ""}
                        )
                      </span>
                      : {v.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {event.leaders && event.leaders.length > 0 && (
        <div className="card-meta-line">
          {event.leaders.slice(0, 2).map((l, idx) => (
            <span key={`${l.player}-${idx}`}>
              {l.category}: <b>{l.player}</b> ({l.value})
            </span>
          ))}
        </div>
      )}

      {((event.espnSport && event.espnSlug && /^\d+$/.test(event.id)) ||
        a ||
        event.odds) && (
        <div>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => void handleToggleDetails()}
          >
            <ChevronDown size={14} className={expanded ? "rotated" : ""} />
            {expanded
              ? "Ocultar raio-X & IA"
              : event.espnSport && event.espnSlug && /^\d+$/.test(event.id)
                ? "Raio-X completo & IA (Estatísticas, Lesões & Linhas)"
                : "Parecer IA & Detalhes do Evento"}
          </button>

          {expanded && (
            <div className="details-stack">
              <AICopilotCard
                compact
                task="multisport_event"
                cacheKey={`ms:${event.id}:${event.phase}:${event.homeScore ?? ""}-${event.awayScore ?? ""}:${summary ? "sum" : "base"}`}
                title={`Parecer IA · ${event.competition}`}
                subtitle={`Cruza os ${MULTI_SPORT_AGENT_SPECS.length} agentes autônomos, probabilidades do modelo, odds justas, parciais e boletim do evento.`}
                ctaLabel="Analisar Evento com IA"
                buildContext={() =>
                  buildMultiSportAiContext({
                    event,
                    summary,
                    ledgerStats,
                  })
                }
              />

              {a?.precisionShield && (
                <div className="details-block">
                  <strong>
                    Escudo Meta-Quórum ({a.precisionShield.tier} · {a.precisionShield.agreeingFamilies}/6 famílias)
                  </strong>
                  <p className="muted-inline">{a.precisionShield.summary}</p>
                </div>
              )}

              {a?.supervisor && a.supervisor.cautions.length > 0 && (
                <div className="details-block">
                  <strong>Auditoria do Supervisor & Gate ({a.supervisor.decision})</strong>
                  <p className="muted-inline">{a.supervisor.reason}</p>
                  <ul className="verdict-reasons compact">
                    {a.supervisor.cautions.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}

              {event.espnSport && event.espnSlug && /^\d+$/.test(event.id) && (
                summaryLoading ? (
                  <p className="muted-inline">A carregar estatísticas oficiais ESPN…</p>
                ) : !summary || summary.status === "unavailable" ? (
                  <p className="muted-inline">
                    Detalhes adicionais ainda não publicados pela ESPN para este evento.
                  </p>
                ) : (
                  <>
                    {summary.predictor && (
                      <div className="details-block mono-num">
                        <strong>
                          Previsão de Confronto ESPN: Casa{" "}
                          {summary.predictor.homePct.toFixed(1)}% · Fora{" "}
                          {summary.predictor.awayPct.toFixed(1)}%
                        </strong>
                      </div>
                    )}
                    {summary.seasonSeriesSummary && (
                      <div className="details-block">
                        <span>Confronto direto época: {summary.seasonSeriesSummary}</span>
                      </div>
                    )}
                    {summary.lineMovement && (
                      <div className="details-block mono-num">
                        <strong>
                          Movimento de linhas ({summary.lineMovement.provider ?? "Operador"})
                          {a?.lineSignals?.mlSteamHomePp !== null &&
                          a?.lineSignals?.mlSteamHomePp !== undefined
                            ? ` · Steam ML Casa ${a.lineSignals.mlSteamHomePp >= 0 ? "+" : ""}${a.lineSignals.mlSteamHomePp} pp`
                            : ""}
                        </strong>
                        {summary.lineMovement.spreadOpen ||
                        summary.lineMovement.spreadClose ? (
                          <span>
                            Handicap: {summary.lineMovement.spreadOpen ?? "—"} →{" "}
                            {summary.lineMovement.spreadClose ?? "—"}
                          </span>
                        ) : null}
                        {summary.lineMovement.totalOpen ||
                        summary.lineMovement.totalClose ? (
                          <span>
                            Total: {summary.lineMovement.totalOpen ?? "—"} →{" "}
                            {summary.lineMovement.totalClose ?? "—"}
                          </span>
                        ) : null}
                        {summary.lineMovement.mlHomeOpen ||
                        summary.lineMovement.mlHomeClose ? (
                          <span>
                            Vencedor Casa (US): {summary.lineMovement.mlHomeOpen ?? "—"} →{" "}
                            {summary.lineMovement.mlHomeClose ?? "—"}
                          </span>
                        ) : null}
                        {summary.lineMovement.mlAwayOpen ||
                        summary.lineMovement.mlAwayClose ? (
                          <span>
                            Vencedor Fora (US): {summary.lineMovement.mlAwayOpen ?? "—"} →{" "}
                            {summary.lineMovement.mlAwayClose ?? "—"}
                          </span>
                        ) : null}
                      </div>
                    )}
                    {summary.teamStats.length > 0 && (
                      <div className="details-block">
                        <strong>Comparativo estatístico de equipa</strong>
                        <div className="ms-stat-bars">
                          {summary.teamStats.slice(0, 10).map((st) => {
                            const hNum = Number(String(st.home).replace(",", ".").replace(/[^0-9.\-]/g, ""));
                            const aNum = Number(String(st.away).replace(",", ".").replace(/[^0-9.\-]/g, ""));
                            const validNums = Number.isFinite(hNum) && Number.isFinite(aNum) && hNum >= 0 && aNum >= 0 && hNum + aNum > 0;
                            const homeShare = validNums ? (hNum / (hNum + aNum)) * 100 : 50;
                            return (
                              <div className="ms-stat-bar-item" key={st.name}>
                                <div className="ms-stat-bar-head mono-num">
                                  <b>{st.home}</b>
                                  <span>{st.name}</span>
                                  <b>{st.away}</b>
                                </div>
                                {validNums && (
                                  <div className="ms-stat-bar-track">
                                    <div
                                      className="ms-stat-bar-fill"
                                      style={{ width: `${homeShare}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {summary.injuries.length > 0 && (
                      <div className="details-block">
                        <strong>Boletim clínico / baixas</strong>
                        {summary.injuries.map((team) => (
                          <p key={team.team}>
                            <b>{team.team}:</b>{" "}
                            {team.items
                              .map((i) => `${i.player} (${i.status})`)
                              .join(", ")}
                          </p>
                        ))}
                      </div>
                    )}
                  </>
                )
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
