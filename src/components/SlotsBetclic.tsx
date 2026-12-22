import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Calculator,
  Check,
  Clock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Snowflake,
  Star,
  TrendingUp,
  Trophy,
  Users,
  X,
} from "lucide-react";
import {
  BETCLIC_PT_SLOTS,
  computeCumulativeBonusProbability,
  computeSlotBonusForecast,
  computeSlotBonusMetrics,
  computeSlotFidelityAudit,
  computeSlotSessionRiskMetrics,
  formatDurationCompact,
  formatSlotProbabilityPct,
  getSlotRtpProfiles,
  loadSlotFavorites,
  loadSlotRtpOverrides,
  loadSlotSessions,
  loadSlotSessionsDeletedAt,
  reclockSlotBonusForecast,
  saveSlotFavorites,
  saveSlotRtpOverrides,
  saveSlotSessions,
  saveSlotSessionsDeletedAt,
  saveSlotSessionsResetAt,
  type BetclicProbeStatus,
  type SlotEntry,
  type SlotRankingStrategy,
  type SlotSessionStats,
  type SlotVolatility,
} from "../lib/betclic-slots";
import { buildSlotsAiContext } from "../lib/ai-copilot";
import {
  buildMultiSlotSessionPlan,
  evaluateSlotAgentCouncil,
} from "../lib/slot-agents";
import AICopilotCard from "./AICopilotCard";
import {
  SlotsAgentCouncilView,
  SlotsRolloverAndHistory,
  SlotsVarianceMapAndSimulator,
} from "./SlotsAnalyticsViews";
import SlotEnrichmentPanel from "./SlotEnrichmentPanel";

type ProviderFilter = "Todos" | SlotEntry["provider"];
type VolatilityFilter = "Todas" | SlotVolatility;
type SortMode =
  | "moment-rank"
  | "certainty"
  | "bonus-prob"
  | "budget-fit"
  | "rtp"
  | "max-win"
  | "logged";
type ViewMode = "cards" | "table";
type SlotsWorkspaceTab = "monitor" | "agents" | "simulator" | "rollover";

const RANKING_STRATEGIES: Array<{
  id: SlotRankingStrategy;
  label: string;
  desc: string;
}> = [
  {
    id: "balanced",
    label: "Equilibrado (Bónus + RTP)",
    desc: "Melhor compromisso entre frequência de bónus, RTP efetivo e adequação à tua banca atual.",
  },
  {
    id: "fast-bonus",
    label: "Caça ao Bónus Rápido",
    desc: "Prioriza a maior probabilidade de entrada em bónus por spin e menor espera estimada.",
  },
  {
    id: "bankroll-shield",
    label: "Proteção de Banca",
    desc: "Prioriza RTP mais elevado e menor volatilidade para aguentar mais spins com o orçamento.",
  },
  {
    id: "high-ceiling",
    label: "Teto Máximo (Max Win)",
    desc: "Pondera multiplicadores máximos altos (5.000x–25.000x) sem ignorar sobrevivência mínima.",
  },
];

const PROVIDERS: ProviderFilter[] = [
  "Todos",
  "Pragmatic Play",
  "Play'n GO",
  "Hacksaw Gaming",
  "NetEnt",
  "Amusnet",
  "Relax Gaming",
  "Push Gaming",
  "Nolimit City",
  "ELK Studios",
  "Red Tiger",
  "Big Time Gaming",
  "Thunderkick",
];

const VOLATILITIES: VolatilityFilter[] = [
  "Todas",
  "Baixa",
  "Média",
  "Média-Alta",
  "Alta",
  "Extrema",
];

const BET_PRESETS = [0.2, 0.4, 0.6, 1.0, 2.0];
const BUDGET_PRESETS = [10, 20, 50, 100, 200];

export default function SlotsBetclic({
  initialSlotId = null,
  onConsumeInitialSlot,
  onStateMutated,
}: {
  initialSlotId?: string | null;
  onConsumeInitialSlot?: () => void;
  onStateMutated?: () => void;
}) {
  const [workspaceTab, setWorkspaceTab] = useState<SlotsWorkspaceTab>("monitor");
  const [slots, setSlots] = useState<SlotEntry[]>(BETCLIC_PT_SLOTS);
  const [probe, setProbe] = useState<BetclicProbeStatus | null>(null);
  const [probeLoading, setProbeLoading] = useState(true);

  // Real-time 1-second clock, 60s server re-probe countdown & active session cadence counter
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [liveRunning, setLiveRunning] = useState(true);
  const [elapsedSeconds, setElapsedSeconds] = useState(3);
  const [spinCadenceSeconds, setSpinCadenceSeconds] = useState<number>(3);
  const [syncCountdown, setSyncCountdown] = useState<number>(60);

  // Ranking & User parameters & filters
  const [rankingStrategy, setRankingStrategy] = useState<SlotRankingStrategy>("balanced");
  const [showFullRanking, setShowFullRanking] = useState(false);
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("Todos");
  const [volatilityFilter, setVolatilityFilter] = useState<VolatilityFilter>("Todas");
  const [onlyFreeSpins, setOnlyFreeSpins] = useState(false);
  const [onlyAnteBet, setOnlyAnteBet] = useState(false);
  const [onlyChristmas, setOnlyChristmas] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyOfficialMath, setOnlyOfficialMath] = useState(false);
  const [anteBetActive, setAnteBetActive] = useState(false);
  const [betPerSpin, setBetPerSpin] = useState(0.4);
  const [sessionBudget, setSessionBudget] = useState(20);
  const [sortBy, setSortBy] = useState<SortMode>("moment-rank");
  const [viewMode, setViewMode] = useState<ViewMode>("cards");
  const [selectedSlotId, setSelectedSlotId] = useState<string>(BETCLIC_PT_SLOTS[0].id);

  // Favorites, RTP profile overrides, comparison pins & bonus payout capture
  const [favorites, setFavorites] = useState<string[]>(() =>
    typeof window === "undefined" ? [] : loadSlotFavorites(window.localStorage)
  );
  const [rtpOverrides, setRtpOverrides] = useState<Record<string, number>>(() =>
    typeof window === "undefined" ? {} : loadSlotRtpOverrides(window.localStorage)
  );
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [bonusPromptSlotId, setBonusPromptSlotId] = useState<string | null>(null);
  const [bonusPayoutInput, setBonusPayoutInput] = useState<string>("");

  // Real user-logged spins on Betclic (persisted locally + synced with /api/state)
  const [sessions, setSessions] = useState<Record<string, SlotSessionStats>>(() =>
    typeof window === "undefined" ? {} : loadSlotSessions(window.localStorage)
  );

  // Live Betclic Companion Auto-Ticker (optional opt-in auto spin logger matching SRIJ cadence)
  const [companionActive, setCompanionActive] = useState(false);
  const [companionCountdown, setCompanionCountdown] = useState(3);
  const companionRef = useRef({
    active: false,
    slotId: BETCLIC_PT_SLOTS[0].id,
    cadence: 3,
    left: 3,
  });
  const syncLeftRef = useRef(60);

  const fetchCatalogAndProbe = async (forceRefresh = false) => {
    setProbeLoading(true);
    try {
      const url = forceRefresh ? "/api/betclic-slots?refresh=1" : "/api/betclic-slots";
      const resp = await fetch(url, { cache: "no-store" });
      if (resp.ok) {
        const data = (await resp.json()) as {
          slots?: SlotEntry[];
          probe?: BetclicProbeStatus;
        };
        if (Array.isArray(data.slots) && data.slots.length > 0) {
          setSlots(data.slots);
        }
        if (data.probe) {
          setProbe(data.probe);
        }
      }
    } catch {
      setProbe({
        checkedAt: new Date().toISOString(),
        betclicLiveFeed: "unreachable",
        httpStatus: null,
        note: "Não foi possível contactar o servidor local para verificar a Betclic; catálogo matemático ativo.",
      });
    } finally {
      syncLeftRef.current = 60;
      setSyncCountdown(60);
      setProbeLoading(false);
    }
  };

  useEffect(() => {
    void fetchCatalogAndProbe(false);
  }, []);

  // Tick every 1000ms so clock, cumulative session odds, ranking, and 60s server re-probe update every second
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
      if (liveRunning) {
        setElapsedSeconds((prev) => prev + 1);
      }
      syncLeftRef.current -= 1;
      if (syncLeftRef.current <= 0) {
        syncLeftRef.current = 60;
        setSyncCountdown(60);
        void fetchCatalogAndProbe(true);
      } else {
        setSyncCountdown(syncLeftRef.current);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [liveRunning]);

  const notifySlotMutation = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    }
    onStateMutated?.();
  };

  const toggleFavorite = (slotId: string) => {
    setFavorites((current) => {
      const next = current.includes(slotId)
        ? current.filter((id) => id !== slotId)
        : [...current, slotId];
      if (typeof window !== "undefined") {
        saveSlotFavorites(window.localStorage, next);
      }
      return next;
    });
    notifySlotMutation();
  };

  const handleSetRtpOverride = (slotId: string, rtp: number) => {
    setRtpOverrides((current) => {
      const next = { ...current, [slotId]: rtp };
      if (typeof window !== "undefined") {
        saveSlotRtpOverrides(window.localStorage, next);
      }
      return next;
    });
    notifySlotMutation();
  };

  const toggleCompare = (slotId: string) => {
    setCompareIds((current) => {
      if (current.includes(slotId)) {
        return current.filter((id) => id !== slotId);
      }
      if (current.length >= 3) {
        return [...current.slice(1), slotId];
      }
      return [...current, slotId];
    });
  };

  const updateSlotSession = (
    slotId: string,
    updater: (prev: SlotSessionStats) => SlotSessionStats
  ) => {
    setSessions((current) => {
      const existing: SlotSessionStats = current[slotId] ?? {
        slotId,
        spins: 0,
        bonuses: 0,
        spinsSinceLastBonus: 0,
        totalWagered: 0,
        totalBonusReturned: 0,
        lastUpdatedAt: new Date().toISOString(),
      };
      const updated = {
        ...current,
        [slotId]: {
          ...updater(existing),
          lastUpdatedAt: new Date().toISOString(),
        },
      };
      if (typeof window !== "undefined") {
        saveSlotSessions(window.localStorage, updated);
        const deleted = loadSlotSessionsDeletedAt(window.localStorage);
        if (deleted[slotId]) {
          delete deleted[slotId];
          saveSlotSessionsDeletedAt(window.localStorage, deleted);
        }
      }
      return updated;
    });
    notifySlotMutation();
  };

  const recordSpins = (
    slot: SlotEntry,
    deltaSpins: number,
    bonusHit = false,
    bonusReturnEur = 0
  ) => {
    const effectiveCost =
      betPerSpin * (anteBetActive && slot.anteBetSupported ? (slot.anteBetCostFactor ?? 1.25) : 1);
    const cleanReturn = Number.isFinite(bonusReturnEur) && bonusReturnEur > 0 ? bonusReturnEur : 0;
    updateSlotSession(slot.id, (prev) => ({
      ...prev,
      spins: prev.spins + deltaSpins,
      bonuses: prev.bonuses + (bonusHit ? 1 : 0),
      spinsSinceLastBonus: bonusHit ? 0 : prev.spinsSinceLastBonus + deltaSpins,
      totalWagered: Number((prev.totalWagered + deltaSpins * effectiveCost).toFixed(2)),
      totalBonusReturned: Number((prev.totalBonusReturned + cleanReturn).toFixed(2)),
    }));
  };

  const undoLastSpin = (slot: SlotEntry) => {
    const effectiveCost =
      betPerSpin * (anteBetActive && slot.anteBetSupported ? (slot.anteBetCostFactor ?? 1.25) : 1);
    updateSlotSession(slot.id, (prev) => ({
      ...prev,
      spins: Math.max(0, prev.spins - 1),
      spinsSinceLastBonus: Math.max(0, prev.spinsSinceLastBonus - 1),
      totalWagered: Number(Math.max(0, prev.totalWagered - effectiveCost).toFixed(2)),
    }));
  };

  const resetSlotSession = (slotId: string) => {
    setSessions((current) => {
      const next = { ...current };
      delete next[slotId];
      if (typeof window !== "undefined") {
        saveSlotSessions(window.localStorage, next);
        const deleted = loadSlotSessionsDeletedAt(window.localStorage);
        deleted[slotId] = new Date().toISOString();
        saveSlotSessionsDeletedAt(window.localStorage, deleted);
      }
      return next;
    });
    notifySlotMutation();
  };

  const clearAllSessions = () => {
    setSessions({});
    if (typeof window !== "undefined") {
      saveSlotSessions(window.localStorage, {});
      saveSlotSessionsResetAt(window.localStorage, new Date().toISOString());
      saveSlotSessionsDeletedAt(window.localStorage, {});
    }
    notifySlotMutation();
  };

  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const recordSpinsRef = useRef(recordSpins);
  recordSpinsRef.current = recordSpins;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleHydrated = () => {
      const nextSessions = loadSlotSessions(window.localStorage);
      setSessions((prev) => (JSON.stringify(prev) === JSON.stringify(nextSessions) ? prev : nextSessions));
      const nextFavs = loadSlotFavorites(window.localStorage);
      setFavorites((prev) => (JSON.stringify(prev) === JSON.stringify(nextFavs) ? prev : nextFavs));
      const nextRtp = loadSlotRtpOverrides(window.localStorage);
      setRtpOverrides((prev) => (JSON.stringify(prev) === JSON.stringify(nextRtp) ? prev : nextRtp));
    };
    window.addEventListener("marb0ro:hydrated", handleHydrated);
    window.addEventListener("marb0ro:state-updated", handleHydrated);
    return () => {
      window.removeEventListener("marb0ro:hydrated", handleHydrated);
      window.removeEventListener("marb0ro:state-updated", handleHydrated);
    };
  }, []);

  const onConsumeInitialSlotRef = useRef(onConsumeInitialSlot);
  onConsumeInitialSlotRef.current = onConsumeInitialSlot;

  useEffect(() => {
    if (!initialSlotId) return;
    const exists = slots.some((s) => s.id === initialSlotId);
    if (exists) {
      setSelectedSlotId(initialSlotId);
      setSearch("");
      setProviderFilter("Todos");
      setVolatilityFilter("Todas");
      setOnlyFreeSpins(false);
      setOnlyAnteBet(false);
      setOnlyChristmas(false);
      setOnlyFavorites(false);
      setOnlyOfficialMath(false);
      setWorkspaceTab("monitor");
    }
    onConsumeInitialSlotRef.current?.();
  }, [initialSlotId, slots]);

  useEffect(() => {
    companionRef.current.active = companionActive;
    companionRef.current.slotId = selectedSlotId;
    companionRef.current.cadence = spinCadenceSeconds;
  }, [companionActive, selectedSlotId, spinCadenceSeconds]);

  useEffect(() => {
    if (!companionActive) {
      companionRef.current.left = spinCadenceSeconds;
      setCompanionCountdown(spinCadenceSeconds);
      return;
    }
    const timer = window.setInterval(() => {
      if (!companionRef.current.active) return;
      companionRef.current.left -= 1;
      if (companionRef.current.left <= 0) {
        const target = slotsRef.current.find((s) => s.id === companionRef.current.slotId);
        if (target) {
          recordSpinsRef.current(target, 1, false);
        }
        companionRef.current.left = companionRef.current.cadence;
      }
      setCompanionCountdown(companionRef.current.left);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [companionActive]);

  const christmasCount = useMemo(
    () => slots.filter((slot) => slot.seasonalTag === "Natal").length,
    [slots]
  );

  const officialMathCount = useMemo(
    () => slots.filter((slot) => slot.dataBasis === "Matemática do fornecedor").length,
    [slots]
  );

  const providerCounts = useMemo(() => {
    const counts = new Map<ProviderFilter, number>();
    counts.set("Todos", slots.length);
    for (const slot of slots) {
      counts.set(slot.provider, (counts.get(slot.provider) ?? 0) + 1);
    }
    return counts;
  }, [slots]);

  const councilPool = useMemo(() => {
    if (!onlyChristmas) return slots;
    const xmas = slots.filter((slot) => slot.seasonalTag === "Natal");
    return xmas.length > 0 ? xmas : slots;
  }, [slots, onlyChristmas]);

  const council = useMemo(() => {
    return evaluateSlotAgentCouncil(councilPool, {
      strategy: rankingStrategy,
      anteBetActive,
      betPerSpin,
      sessionBudget,
      elapsedSeconds,
      spinCadenceSeconds,
      rtpOverrides,
      sessions,
      favorites,
    });
  }, [
    councilPool,
    rankingStrategy,
    anteBetActive,
    betPerSpin,
    sessionBudget,
    elapsedSeconds,
    spinCadenceSeconds,
    rtpOverrides,
    sessions,
    favorites,
  ]);

  const rankedSlots = useMemo(
    () =>
      council.ranking.map((item) => ({
        ...item,
        score: item.consensusScore,
      })),
    [council.ranking]
  );

  const rankBySlotId = useMemo(() => {
    const map = new Map<string, (typeof rankedSlots)[number]>();
    for (const item of rankedSlots) {
      map.set(item.slot.id, item);
    }
    return map;
  }, [rankedSlots]);

  const sessionPlan = useMemo(
    () =>
      buildMultiSlotSessionPlan(council.ranking, {
        sessionBudget,
        betPerSpin,
        anteBetActive,
        spinCadenceSeconds,
        rtpOverrides,
      }),
    [council.ranking, sessionBudget, betPerSpin, anteBetActive, spinCadenceSeconds, rtpOverrides]
  );

  const enrichedSlots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return slots
      .filter((slot) => {
        if (providerFilter !== "Todos" && slot.provider !== providerFilter) return false;
        if (volatilityFilter !== "Todas" && slot.volatility !== volatilityFilter) return false;
        if (onlyFreeSpins && slot.bonusKind === "Feature / Respin") return false;
        if (onlyAnteBet && !slot.anteBetSupported) return false;
        if (onlyChristmas && slot.seasonalTag !== "Natal") return false;
        if (onlyFavorites && !favorites.includes(slot.id)) return false;
        if (onlyOfficialMath && slot.dataBasis !== "Matemática do fornecedor") return false;
        if (q) {
          const hay = `${slot.name} ${slot.provider} ${slot.bonusDescription} ${slot.volatility} ${slot.seasonalTag ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((slot) => {
        const ranked = rankBySlotId.get(slot.id);
        const session = ranked?.session ?? sessions[slot.id] ?? null;
        const effectiveRtp = ranked?.effectiveRtp ?? rtpOverrides[slot.id] ?? slot.rtpDefault;
        const metrics =
          ranked?.metrics ??
          computeSlotBonusMetrics(slot, {
            anteBetActive,
            betPerSpin,
            sessionBudget,
            elapsedSeconds,
            spinCadenceSeconds,
            rtpOverride: effectiveRtp,
            session,
          });
        const forecast =
          ranked?.forecast ??
          computeSlotBonusForecast(slot, {
            anteBetActive,
            betPerSpin,
            sessionBudget,
            elapsedSeconds,
            spinCadenceSeconds,
            rtpOverride: effectiveRtp,
            session,
            metrics,
          });
        const fidelity = computeSlotFidelityAudit(slot, {
          anteBetActive,
          betPerSpin,
          spinCadenceSeconds,
          rtpOverride: rtpOverrides[slot.id],
          session,
          metrics,
        });
        return {
          slot,
          effectiveRtp,
          session,
          metrics,
          forecast,
          fidelity,
          rank: ranked?.rank ?? slots.length,
          score: ranked?.score ?? 0,
        };
      })
      .sort((a, b) => {
        const aFav = favorites.includes(a.slot.id) ? 1 : 0;
        const bFav = favorites.includes(b.slot.id) ? 1 : 0;
        if (aFav !== bFav && sortBy !== "logged" && sortBy !== "moment-rank") {
          return bFav - aFav;
        }
        if (sortBy === "moment-rank") {
          return a.rank - b.rank;
        }
        if (sortBy === "certainty") {
          return (
            b.metrics.certaintyScore - a.metrics.certaintyScore ||
            b.metrics.perSpinProbability - a.metrics.perSpinProbability
          );
        }
        if (sortBy === "bonus-prob") {
          return (
            b.metrics.perSpinProbability - a.metrics.perSpinProbability ||
            b.effectiveRtp - a.effectiveRtp
          );
        }
        if (sortBy === "budget-fit") {
          const scoreA = a.metrics.budgetBonusWithBaseProbability * 0.7 + (a.effectiveRtp / 100) * 0.3;
          const scoreB = b.metrics.budgetBonusWithBaseProbability * 0.7 + (b.effectiveRtp / 100) * 0.3;
          return scoreB - scoreA;
        }
        if (sortBy === "rtp") {
          return (
            b.effectiveRtp - a.effectiveRtp ||
            b.metrics.perSpinProbability - a.metrics.perSpinProbability
          );
        }
        if (sortBy === "max-win") {
          return (
            b.slot.maxWinMultiplier - a.slot.maxWinMultiplier ||
            b.effectiveRtp - a.effectiveRtp
          );
        }
        return (b.session?.spins ?? 0) - (a.session?.spins ?? 0);
      });
  }, [
    slots,
    rankBySlotId,
    search,
    providerFilter,
    volatilityFilter,
    onlyFreeSpins,
    onlyAnteBet,
    onlyChristmas,
    onlyFavorites,
    onlyOfficialMath,
    favorites,
    rtpOverrides,
    anteBetActive,
    betPerSpin,
    sessionBudget,
    elapsedSeconds,
    spinCadenceSeconds,
    sessions,
    sortBy,
  ]);

  const recommendations = useMemo(() => {
    if (!enrichedSlots.length) return null;
    const freeSpinPool = enrichedSlots.filter((x) => x.slot.bonusKind !== "Feature / Respin");
    const pool = freeSpinPool.length ? freeSpinPool : enrichedSlots;

    const topBonus = [...pool].sort(
      (a, b) => b.metrics.perSpinProbability - a.metrics.perSpinProbability
    )[0];
    const bestBudgetFit = [...pool].sort((a, b) => {
      const scoreA = a.metrics.budgetBonusWithBaseProbability * 0.72 + (a.effectiveRtp / 100) * 0.28;
      const scoreB = b.metrics.budgetBonusWithBaseProbability * 0.72 + (b.effectiveRtp / 100) * 0.28;
      return scoreB - scoreA;
    })[0];
    const topRtp = [...enrichedSlots].sort(
      (a, b) =>
        b.effectiveRtp - a.effectiveRtp ||
        b.metrics.perSpinProbability - a.metrics.perSpinProbability
    )[0];

    return { topBonus, bestBudgetFit, topRtp };
  }, [enrichedSlots]);

  const totalLoggedSummary = useMemo(() => {
    let spins = 0;
    let bonuses = 0;
    let wagered = 0;
    let returned = 0;
    for (const s of Object.values(sessions)) {
      spins += s.spins;
      bonuses += s.bonuses;
      wagered += s.totalWagered;
      returned += s.totalBonusReturned;
    }
    return {
      spins,
      bonuses,
      wagered,
      returned,
      empiricalPct: spins > 0 ? bonuses / spins : null,
    };
  }, [sessions]);

  const selectedSlot = useMemo(
    () =>
      slots.find((item) => item.id === selectedSlotId) ??
      slots[0],
    [slots, selectedSlotId]
  );

  const selectedEffectiveRtp = rtpOverrides[selectedSlot.id] ?? selectedSlot.rtpDefault;
  const selectedSession = sessions[selectedSlot.id] ?? null;
  const selectedMetrics = useMemo(
    () =>
      rankBySlotId.get(selectedSlot.id)?.metrics ??
      computeSlotBonusMetrics(selectedSlot, {
        anteBetActive,
        betPerSpin,
        sessionBudget,
        elapsedSeconds,
        spinCadenceSeconds,
        rtpOverride: selectedEffectiveRtp,
        session: selectedSession,
      }),
    [
      rankBySlotId,
      selectedSlot,
      anteBetActive,
      betPerSpin,
      sessionBudget,
      elapsedSeconds,
      spinCadenceSeconds,
      selectedEffectiveRtp,
      selectedSession,
    ]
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
      reclockSlotBonusForecast(
        rankBySlotId.get(selectedSlot.id)?.forecast ??
          computeSlotBonusForecast(selectedSlot, {
            anteBetActive,
            betPerSpin,
            sessionBudget,
            elapsedSeconds,
            spinCadenceSeconds,
            rtpOverride: selectedEffectiveRtp,
            session: selectedSession,
            metrics: selectedMetrics,
          }),
        nowMs
      ),
    [
      rankBySlotId,
      selectedSlot,
      anteBetActive,
      betPerSpin,
      sessionBudget,
      elapsedSeconds,
      spinCadenceSeconds,
      selectedEffectiveRtp,
      selectedSession,
      selectedMetrics,
      nowMs,
    ]
  );

  const selectedFidelity = useMemo(
    () =>
      computeSlotFidelityAudit(selectedSlot, {
        anteBetActive,
        betPerSpin,
        spinCadenceSeconds,
        rtpOverride: rtpOverrides[selectedSlot.id],
        session: selectedSession,
        metrics: selectedMetrics,
      }),
    [
      selectedSlot,
      anteBetActive,
      betPerSpin,
      spinCadenceSeconds,
      rtpOverrides,
      selectedSession,
      selectedMetrics,
    ]
  );

  const comparedEntries = useMemo(() => {
    return compareIds
      .map((id) => {
        const slot = slots.find((s) => s.id === id);
        if (!slot) return null;
        const effectiveRtp = rtpOverrides[slot.id] ?? slot.rtpDefault;
        return {
          slot,
          effectiveRtp,
          session: sessions[id] ?? null,
          metrics: computeSlotBonusMetrics(slot, {
            anteBetActive,
            betPerSpin,
            sessionBudget,
            elapsedSeconds,
            spinCadenceSeconds,
            rtpOverride: effectiveRtp,
            session: sessions[id] ?? null,
          }),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [
    compareIds,
    slots,
    rtpOverrides,
    sessions,
    anteBetActive,
    betPerSpin,
    sessionBudget,
    elapsedSeconds,
    spinCadenceSeconds,
  ]);

  const hasActiveFilters =
    search.trim().length > 0 ||
    providerFilter !== "Todos" ||
    volatilityFilter !== "Todas" ||
    onlyFreeSpins ||
    onlyAnteBet ||
    onlyChristmas ||
    onlyFavorites ||
    onlyOfficialMath;

  const liveClockStr = new Date(nowMs).toLocaleTimeString("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Europe/Lisbon",
  });

  const liveCadenceSpins = Math.floor(elapsedSeconds / Math.max(1, spinCadenceSeconds));

  const inspectInSimulator = (slotId: string) => {
    setSelectedSlotId(slotId);
    setWorkspaceTab("simulator");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="stack-lg">
      {/* Transparent Betclic PT / SRIJ Reality Notice */}
      <div className="notice-box slots-notice-bar">
        <Activity size={17} />
        <div className="slots-notice-body">
          <strong>
            {probeLoading
              ? "A verificar ligação pública à Betclic Portugal…"
              : probe?.betclicLiveFeed === "available"
                ? "Betclic.pt acessível (sem telemetria pública de RNG por spin)"
                : `Auditoria de Fidedignidade Betclic PT (${officialMathCount} oficiais · ${slots.length - officialMathCount} trackers)`}
          </strong>
          <span>
            Cada spin em slots SRIJ usa RNG certificado independente — o relógio mede apenas tempo acumulado de spins, não ciclos ocultos. Confirma o RTP real no ícone (i) de cada slot na Betclic para 100% de rigor no perfil aplicado ({probe?.httpStatus ? `Betclic HTTP ${probe.httpStatus}` : "verificação local"}).
          </span>
        </div>
        <div className="slots-notice-actions">
          <span className="mono-num muted-label">Sync {syncCountdown}s</span>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void fetchCatalogAndProbe(true)}
            disabled={probeLoading}
          >
            <RefreshCw size={14} className={probeLoading ? "spin" : ""} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Atualização ao segundo</span>
            <Clock size={15} />
          </div>
          <strong className="mono-num">{liveClockStr}</strong>
          <small className="mono-num">
            {liveRunning ? "Ativa" : "Em pausa"} · {formatDurationCompact(elapsedSeconds)} · {liveCadenceSpins} spins ({spinCadenceSeconds}s/spin)
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>#1 Melhor Agora ({council.activeVotingAgents}/{council.totalAgents} Agentes)</span>
            <Trophy size={15} />
          </div>
          <strong>{rankedSlots[0]?.slot.name ?? "—"}</strong>
          <small className="mono-num text-positive">
            {rankedSlots[0]
              ? `${rankedSlots[0].score.toFixed(1)}/100 · ${rankedSlots[0].voteCount} votos · Certeza ${council.certaintyIndexPct}% (${rankedSlots[0].familyMajorityCount}/${council.familySummaries.length} dep.)`
              : "Sem dados"}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>Maior prob. bónus / hora</span>
            <TrendingUp size={15} />
          </div>
          <strong className="mono-num text-positive">
            {recommendations
              ? `${formatSlotProbabilityPct(recommendations.topBonus.metrics.perSpinProbability, 2)} · ${recommendations.topBonus.metrics.expectedBonusesPerHour.toFixed(1)}/h`
              : "—"}
          </strong>
          <small>
            {recommendations
              ? `${recommendations.topBonus.slot.name} · Próx. 5m: ${formatSlotProbabilityPct(recommendations.topBonus.metrics.next5mProbability, 1)}`
              : "Sem slots visíveis"}
          </small>
        </div>

        <div className="kpi-card">
          <div className="kpi-head">
            <span>O teu registo Betclic</span>
            <Activity size={15} />
          </div>
          <strong className="mono-num">
            {totalLoggedSummary.bonuses} / {totalLoggedSummary.spins}
          </strong>
          <small className="mono-num">
            {totalLoggedSummary.empiricalPct !== null
              ? `Taxa ${formatSlotProbabilityPct(totalLoggedSummary.empiricalPct, 2)} · Apostado €${totalLoggedSummary.wagered.toFixed(2)}${totalLoggedSummary.returned > 0 ? ` · Bónus €${totalLoggedSummary.returned.toFixed(2)}` : ""}`
              : "Regista spins reais e ganhos de bónus em cada slot"}
          </small>
        </div>
      </div>

      {/* Always-visible Live Moment Ranking Panel */}
      <section className="panel slots-ranking-panel">
        <div className="panel-head slots-panel-head">
          <div>
            <h2>
              Ranking em tempo real · {liveClockStr}
            </h2>
            <p className="mono-num">
              {council.activeVotingAgents}/{council.totalAgents} agentes · Certeza {council.certaintyIndexPct}% ·{" "}
              {onlyChristmas ? `Natal (${councilPool.length})` : `${councilPool.length} slots`} · Banca €{sessionBudget} ({betPerSpin.toFixed(2).replace(".", ",")}€/spin)
            </p>
          </div>
          <div className="slots-ranking-head-actions">
            <button
              type="button"
              className={onlyChristmas ? "toggle-btn active" : "toggle-btn"}
              onClick={() => setOnlyChristmas((v) => !v)}
              title={`Focar conselho dos ${council.totalAgents} agentes e catálogo nas slots de Natal da Betclic`}
            >
              <Snowflake size={14} />
              <span>Especial Natal ({christmasCount})</span>
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setWorkspaceTab("agents")}
            >
              <Users size={14} />
              <span>Ver {council.totalAgents} Agentes</span>
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setShowFullRanking((v) => !v)}
            >
              <span>
                {showFullRanking ? "Ver Top 5" : `Ver Todas (${rankedSlots.length})`}
              </span>
            </button>
          </div>
        </div>

        <div className="slots-ranking-strategy-row" role="tablist" aria-label="Objetivo do ranking">
          {RANKING_STRATEGIES.map((strat) => (
            <button
              key={strat.id}
              type="button"
              role="tab"
              aria-selected={rankingStrategy === strat.id}
              className={rankingStrategy === strat.id ? "slot-preset-btn active" : "slot-preset-btn"}
              onClick={() => setRankingStrategy(strat.id)}
            >
              {strat.label}
            </button>
          ))}
        </div>

        <div className="slots-ranking-list">
          {(showFullRanking ? rankedSlots : rankedSlots.slice(0, 5)).map((item) => {
            const isComp = compareIds.includes(item.slot.id);
            const liveForecast = reclockSlotBonusForecast(item.forecast, nowMs);
            const cycleToneClass =
              liveForecast.cycle.statusTone === "positive"
                ? "text-positive"
                : liveForecast.cycle.statusTone === "warning"
                  ? "text-warning"
                  : liveForecast.cycle.statusTone === "info"
                    ? "text-info"
                    : "";
            return (
              <div
                key={item.slot.id}
                className={
                  item.rank === 1
                    ? "slots-ranking-row is-top"
                    : item.slot.id === selectedSlotId
                      ? "slots-ranking-row is-selected"
                      : "slots-ranking-row"
                }
              >
                <div className="slots-rank-index mono-num">#{item.rank}</div>

                <div className="slots-rank-main">
                  <div className="slots-rank-title-line">
                    <strong>{item.slot.name}</strong>
                    {item.slot.seasonalTag === "Natal" && (
                      <span className="slot-natal-label">
                        <Snowflake size={12} />
                        <span>Natal</span>
                      </span>
                    )}
                    <span className="muted-label mono-num">
                      {item.slot.provider} · Vol. {item.slot.volatility} ·{" "}
                      {item.voteCount > 0 ? `${item.voteCount}/${council.activeVotingAgents} votos #1` : item.verdictLabel} ·{" "}
                      Certeza {item.certaintyPct}%
                    </span>
                  </div>
                  <p className="slots-rank-reason mono-num">{item.reason}</p>
                </div>

                <div className="slots-rank-metrics mono-num">
                  <div>
                    <small>Consenso / spin</small>
                    <strong className="text-positive">
                      {item.score.toFixed(1)} · {formatSlotProbabilityPct(item.metrics.perSpinProbability, 2)}
                    </strong>
                    <span className="slot-sub-note">1 em {Math.round(item.metrics.effectiveMeanSpins)} sp</span>
                  </div>
                  <div>
                    <small>Hora mais provável</small>
                    <strong className="text-positive">{liveForecast.eta.bestWindowClockLabel}</strong>
                    <span className="slot-sub-note">
                      Méd. {liveForecast.eta.meanEtaClock} · P90 {liveForecast.eta.p90EtaClock}
                    </span>
                  </div>
                  <div>
                    <small>Situação até bónus</small>
                    <strong className={cycleToneClass}>{liveForecast.cycle.statusLabel}</strong>
                    <span className="slot-sub-note">
                      {liveForecast.cycle.cycleProgressPct}% · ~{liveForecast.cycle.spinsRemainingToMean} sp p/ média
                    </span>
                  </div>
                  <div>
                    <small>Qtd. prevista (€{sessionBudget})</small>
                    <strong>
                      {liveForecast.quantity.expectedBonusesInBudget.toFixed(1).replace(".", ",")} bónus (fx{" "}
                      {liveForecast.quantity.likelyBonusesRangeLabel})
                    </strong>
                    <span className="slot-sub-note">
                      P(≥2): {formatSlotProbabilityPct(liveForecast.quantity.probAtLeast2Bonuses, 0)} · ~
                      {liveForecast.quantity.estimatedBonusAvgMult}x
                    </span>
                  </div>
                  <div>
                    <small>Próx. 5m / Ritmo 1h</small>
                    <strong>
                      {formatSlotProbabilityPct(item.metrics.next5mProbability, 1)} ·{" "}
                      {liveForecast.quantity.expectedBonusesIn1Hour.toFixed(1).replace(".", ",")}/h
                    </strong>
                    <span className="slot-sub-note">
                      Esp. {formatDurationCompact(item.metrics.expectedSecondsToBonus)}
                    </span>
                  </div>
                </div>

                <div className="slots-rank-actions">
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => inspectInSimulator(item.slot.id)}
                  >
                    Simular
                  </button>
                  <button
                    type="button"
                    className={isComp ? "icon-mini-btn is-active" : "icon-mini-btn"}
                    onClick={() => toggleCompare(item.slot.id)}
                    aria-label={`Comparar ${item.slot.name}`}
                    title={isComp ? "Remover da comparação" : "Comparar lado a lado"}
                  >
                    <Scale size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Multi-Agent Diversified 3-Stage Bankroll Plan */}
        {sessionPlan && (
          <div className="slots-session-plan">
            <div className="slots-plan-head">
              <div>
                <h3>
                  <ShieldCheck size={15} /> Plano de Sessão Multi-Slot ({sessionPlan.stages.length} Etapas · Banca €{sessionPlan.totalBudget})
                </h3>
                <p className="mono-num">
                  Prob. combinada de ≥1 bónus no plano:{" "}
                  <strong className="text-positive">
                    {formatSlotProbabilityPct(sessionPlan.combinedBonusProbability, 1)}
                  </strong>{" "}
                  · Alvo Take-Profit: €{sessionPlan.takeProfitTargetEur.toFixed(2)} · Stop-Loss: €{sessionPlan.stopLossEur.toFixed(2)}
                </p>
              </div>
            </div>
            <div className="slots-plan-stages">
              {sessionPlan.stages.map((st) => (
                <button
                  key={st.slot.id}
                  type="button"
                  className={
                    selectedSlotId === st.slot.id
                      ? "slots-plan-stage is-selected"
                      : "slots-plan-stage"
                  }
                  onClick={() => {
                    setSelectedSlotId(st.slot.id);
                  }}
                >
                  <div className="slots-plan-stage-top">
                    <small>{st.roleLabel}</small>
                    <span className="mono-num">{st.sharePct}% (€{st.allocatedBudget.toFixed(2)})</span>
                  </div>
                  <strong>{st.slot.name}</strong>
                  <span className="mono-num muted-label">
                    ~{st.allocatedSpins} spins · Prob. etapa:{" "}
                    {formatSlotProbabilityPct(st.stageBonusProbability, 1)} · RTP {st.effectiveRtp.toFixed(2).replace(".", ",")}%
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Live Betclic Companion Auto-Tracker */}
        {selectedSlot && (
          <div className="slots-companion-bar">
            <div className="slots-companion-info">
              <div className="slots-companion-title">
                <Activity size={15} />
                <strong>Acompanhamento ao Vivo: {selectedSlot.name}</strong>
                {companionActive && (
                  <span className="mono-num text-positive">
                    · Próx. spin em {companionCountdown}s
                  </span>
                )}
              </div>
              <span className="mono-num muted-label">
                {(() => {
                  const s = sessions[selectedSlot.id];
                  const streak = s?.spinsSinceLastBonus ?? 0;
                  const p =
                    rankBySlotId.get(selectedSlot.id)?.metrics.perSpinProbability ??
                    1 / selectedSlot.bonusFrequencySpins;
                  const cumStreakProb = computeCumulativeBonusProbability(p, streak);
                  return s && s.spins > 0
                    ? `Registo atual: ${s.spins} sp (${s.bonuses} bónus) · Série atual: ${streak} sp (${formatSlotProbabilityPct(cumStreakProb, 1)} prob. acumulada) · ${s.spins >= 15 ? `${council.totalAgents}/${council.totalAgents} agentes ativos` : `faltam ${15 - s.spins} sp p/ ativar todos os ${council.totalAgents} agentes`}`
                    : `Ativa para registar 1 spin a cada ${spinCadenceSeconds}s enquanto jogas na Betclic e desbloquear todos os ${council.totalAgents} agentes.`;
                })()}
              </span>
            </div>
            <div className="slots-companion-actions">
              <button
                type="button"
                className={companionActive ? "secondary-btn" : "primary-btn"}
                onClick={() => setCompanionActive((v) => !v)}
              >
                {companionActive ? <Pause size={14} /> : <Play size={14} />}
                <span>{companionActive ? "Pausar live" : "Iniciar acompanhamento"}</span>
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => recordSpins(selectedSlot, 1, true)}
              >
                <Check size={14} />
                <span>Saiu Bónus!</span>
              </button>
              {(sessions[selectedSlot.id]?.spins ?? 0) > 0 && (
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => undoLastSpin(selectedSlot)}
                >
                  <RotateCcw size={14} />
                  <span>-1 spin</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Session Risk-of-Ruin Advisor + AI Strategy Copilot */}
        <div className="slot-risk-advisor">
          <div className="slot-risk-advisor-head">
            <div>
              <strong>
                Gestão de Risco &amp; Ruína · {selectedSlot.name}
              </strong>
              <span className="muted-label mono-num">
                Estado da banca: {selectedRisk.bankrollHealthLabel} · Custo/spin €
                {selectedRisk.effectiveSpinCost.toFixed(2)}
              </span>
            </div>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setBetPerSpin(selectedRisk.maxSafeBetPerSpinEur)}
              disabled={Math.abs(betPerSpin - selectedRisk.maxSafeBetPerSpinEur) < 0.005}
            >
              <span>
                Aplicar €{selectedRisk.maxSafeBetPerSpinEur.toFixed(2).replace(".", ",")}/spin (máx. prudente)
              </span>
            </button>
          </div>
          <div className="slot-risk-advisor-kpis mono-num">
            <div>
              <small>Bónus antes de esgotar banca</small>
              <strong className="text-positive">
                {formatSlotProbabilityPct(selectedRisk.probHitBonusBeforeBust, 1)}
              </strong>
            </div>
            <div>
              <small>Risco de ruína da sessão</small>
              <strong
                className={
                  selectedRisk.riskOfRuinSessionPct >= 0.55 ? "text-danger" : "text-warning"
                }
              >
                {formatSlotProbabilityPct(selectedRisk.riskOfRuinSessionPct, 1)}
              </strong>
            </div>
            <div>
              <small>Risco ruína ≤20 spins</small>
              <strong>{formatSlotProbabilityPct(selectedRisk.riskOfRuin20SpinsPct, 1)}</strong>
            </div>
            <div>
              <small>Stop-Loss / Take-Profit</small>
              <strong>
                -€{selectedRisk.recommendedStopLossEur.toFixed(2)} / +€
                {selectedRisk.recommendedTakeProfitEur.toFixed(2)}
              </strong>
            </div>
          </div>
        </div>

        <SlotEnrichmentPanel
          selectedSlot={selectedSlot}
          catalog={slots}
          sessions={sessions}
        />

        <AICopilotCard
          task="slots_strategy"
          cacheKey={`slots:${selectedSlot.id}:${rankingStrategy}:${sessionBudget}:${betPerSpin}:${anteBetActive ? 1 : 0}`}
          title={`Estrategista IA · ${selectedSlot.name}`}
          subtitle="Parecer analítico sobre risco de ruína, stake por spin e disciplina de sessão sob RNG certificado."
          ctaLabel="Analisar Estratégia"
          questionPlaceholder="Ex.: Com esta banca devo ativar Aposta Ante ou baixar a stake?"
          compact
          buildContext={() =>
            buildSlotsAiContext({
              strategy: rankingStrategy,
              betPerSpin,
              sessionBudget,
              anteBetActive,
              spinCadenceSeconds,
              selectedSlot,
              selectedEffectiveRtp,
              selectedMetrics,
              selectedRisk,
              selectedForecast,
              selectedFidelity,
              selectedSession,
              topRanked: rankedSlots.slice(0, 5).map((r) => ({
                rank: r.rank,
                name: r.slot.name,
                provider: r.slot.provider,
                rtp: r.effectiveRtp,
                score: r.score,
                perSpinProbability: r.metrics.perSpinProbability,
                budgetBonusProb: r.metrics.budgetBonusWithBaseProbability,
                volatility: r.slot.volatility,
              })),
              councilCertaintyPct: council.certaintyIndexPct,
            })
          }
        />
      </section>

      {/* Sub-view Workspace Tabs */}
      <div className="slots-top-subtabs">
        <div className="segmented-tabs" role="tablist" aria-label="Secções de análise de slots">
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === "monitor"}
            className={workspaceTab === "monitor" ? "seg-tab active" : "seg-tab"}
            onClick={() => setWorkspaceTab("monitor")}
          >
            <Clock size={14} />
            <span>Monitor ao Segundo ({enrichedSlots.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === "agents"}
            className={workspaceTab === "agents" ? "seg-tab active" : "seg-tab"}
            onClick={() => setWorkspaceTab("agents")}
          >
            <Users size={14} />
            <span>Equipa {council.totalAgents} Agentes</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === "simulator"}
            className={workspaceTab === "simulator" ? "seg-tab active" : "seg-tab"}
            onClick={() => setWorkspaceTab("simulator")}
          >
            <BarChart3 size={14} />
            <span>Mapa &amp; Simulador RNG</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={workspaceTab === "rollover"}
            className={workspaceTab === "rollover" ? "seg-tab active" : "seg-tab"}
            onClick={() => setWorkspaceTab("rollover")}
          >
            <Calculator size={14} />
            <span>Rollover &amp; Registo Real</span>
          </button>
        </div>
      </div>

      {workspaceTab === "agents" ? (
        <SlotsAgentCouncilView
          council={council}
          liveClockStr={liveClockStr}
          elapsedSeconds={elapsedSeconds}
          spinCadenceSeconds={spinCadenceSeconds}
          sessionBudget={sessionBudget}
          betPerSpin={betPerSpin}
          anteBetActive={anteBetActive}
          rtpOverrides={rtpOverrides}
          onSelectSlot={inspectInSimulator}
        />
      ) : workspaceTab === "simulator" ? (
        <SlotsVarianceMapAndSimulator
          slots={slots}
          rankedSlots={rankedSlots}
          selectedSlot={selectedSlot}
          onSelectSlot={setSelectedSlotId}
          anteBetActive={anteBetActive}
          betPerSpin={betPerSpin}
          sessionBudget={sessionBudget}
          elapsedSeconds={elapsedSeconds}
          spinCadenceSeconds={spinCadenceSeconds}
          liveClockStr={liveClockStr}
          rtpOverrides={rtpOverrides}
          onSetRtpOverride={handleSetRtpOverride}
        />
      ) : workspaceTab === "rollover" ? (
        <SlotsRolloverAndHistory
          slots={slots}
          sessions={sessions}
          rtpOverrides={rtpOverrides}
          betPerSpin={betPerSpin}
          anteBetActive={anteBetActive}
          spinCadenceSeconds={spinCadenceSeconds}
          liveClockStr={liveClockStr}
          onClearAllSessions={clearAllSessions}
          onSelectSlot={inspectInSimulator}
        />
      ) : (
        <>
          {/* Quick Strategic Picks for Current Bankroll */}
          {recommendations && (
            <div className="slots-rec-strip">
              <button
                type="button"
                className="slots-rec-card"
                onClick={() => inspectInSimulator(recommendations.topBonus.slot.id)}
              >
                <small>Maior frequência de Free Spins</small>
                <strong>{recommendations.topBonus.slot.name}</strong>
                <span className="mono-num text-positive">
                  {formatSlotProbabilityPct(recommendations.topBonus.metrics.perSpinProbability, 2)} / spin · 1 em{" "}
                  {Math.round(recommendations.topBonus.metrics.effectiveMeanSpins)}
                </span>
              </button>

              <button
                type="button"
                className="slots-rec-card"
                onClick={() => inspectInSimulator(recommendations.bestBudgetFit.slot.id)}
              >
                <small>Melhor encaixe para €{sessionBudget} ({betPerSpin.toFixed(2).replace(".", ",")}€/spin)</small>
                <strong>{recommendations.bestBudgetFit.slot.name}</strong>
                <span className="mono-num">
                  {formatSlotProbabilityPct(recommendations.bestBudgetFit.metrics.budgetBonusWithBaseProbability, 1)}{" "}
                  prob. estimada c/ base · RTP {recommendations.bestBudgetFit.effectiveRtp.toFixed(2).replace(".", ",")}%
                </span>
              </button>

              <button
                type="button"
                className="slots-rec-card"
                onClick={() => inspectInSimulator(recommendations.topRtp.slot.id)}
              >
                <small>Maior retorno teórico (RTP)</small>
                <strong>{recommendations.topRtp.slot.name}</strong>
                <span className="mono-num">
                  RTP {recommendations.topRtp.effectiveRtp.toFixed(2).replace(".", ",")}% ·{" "}
                  {formatSlotProbabilityPct(recommendations.topRtp.metrics.perSpinProbability, 2)} / spin
                </span>
              </button>
            </div>
          )}

          {/* Side-by-Side Comparator when user pins 1–3 slots */}
          {comparedEntries.length > 0 && (
            <section className="panel">
              <div className="panel-head slots-panel-head">
                <div>
                  <h3>Comparador lado a lado ({comparedEntries.length}/3)</h3>
                  <p>
                    Compara diretamente a probabilidade de entrar em bónus, o orçamento recomendado para 75% de chance e a sobrevivência com €{sessionBudget}.
                  </p>
                </div>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setCompareIds([])}
                >
                  <X size={14} />
                  <span>Limpar comparação</span>
                </button>
              </div>
              <div className="table-scroll">
                <table className="data-table slots-data-table">
                  <thead>
                    <tr>
                      <th>Slot</th>
                      <th className="num">Prob. Bónus / Spin</th>
                      <th className="num">Média (1 em N)</th>
                      <th className="num">Orçamento €{sessionBudget}</th>
                      <th className="num">Meta 75% Bónus</th>
                      <th className="num">RTP</th>
                      <th>Volatilidade</th>
                      <th className="num">Max Win</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparedEntries.map(({ slot, effectiveRtp, metrics }) => (
                      <tr key={slot.id}>
                        <td>
                          <strong>{slot.name}</strong>
                          <div className="muted-label">{slot.provider}</div>
                        </td>
                        <td className="num mono-num text-positive">
                          {formatSlotProbabilityPct(metrics.perSpinProbability, 2)}
                        </td>
                        <td className="num mono-num">1 em {Math.round(metrics.effectiveMeanSpins)}</td>
                        <td className="num mono-num">
                          {formatSlotProbabilityPct(metrics.budgetBonusWithBaseProbability, 1)} (est.)
                          <div className="muted-label">
                            {formatSlotProbabilityPct(metrics.budgetBonusProbability, 1)} mínimo
                          </div>
                        </td>
                        <td className="num mono-num">
                          {metrics.spinsFor75Pct} sp (€{metrics.recommendedBudget75Pct.toFixed(0)})
                        </td>
                        <td className="num mono-num">{effectiveRtp.toFixed(2).replace(".", ",")}%</td>
                        <td>{slot.volatility}</td>
                        <td className="num mono-num">{slot.maxWinMultiplier.toLocaleString("pt-PT")}x</td>
                        <td>
                          <button
                            type="button"
                            className="ghost-btn"
                            onClick={() => toggleCompare(slot.id)}
                            aria-label={`Remover ${slot.name} da comparação`}
                          >
                            <X size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Live Session Controls & Filters */}
          <section className="panel">
            <div className="panel-head slots-panel-head">
              <div>
                <h2>Monitor de Slots Betclic ao Segundo</h2>
                <p>
                  Configura a tua aposta, orçamento e ritmo SRIJ para veres debaixo de cada slot a probabilidade real por spin, a evolução acumulada ao segundo e o orçamento necessário para 75% de chance de bónus.
                </p>
              </div>
              <div className="toolbar-actions">
                <button
                  type="button"
                  className={liveRunning ? "secondary-btn" : "primary-btn"}
                  onClick={() => setLiveRunning((v) => !v)}
                >
                  {liveRunning ? <Pause size={14} /> : <Play size={14} />}
                  <span>{liveRunning ? "Pausar relógio" : "Retomar ao segundo"}</span>
                </button>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setElapsedSeconds(0)}
                  title="Reiniciar contador de sessão ao segundo"
                >
                  <RotateCcw size={14} />
                  <span>Repor timer</span>
                </button>
              </div>
            </div>

            <div className="slots-controls-grid">
              <div className="slot-control-field">
                <label htmlFor="slot-search-input">Procurar slot ou mecânica</label>
                <div className="slot-search-box">
                  <Search size={15} />
                  <input
                    id="slot-search-input"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Ex.: Gates, Sweet, Big Bass, Hacksaw…"
                  />
                </div>
              </div>

              <div className="slot-control-field">
                <label htmlFor="slot-bet-input">Aposta base / spin (€)</label>
                <div className="slot-inline-presets">
                  <input
                    id="slot-bet-input"
                    type="number" inputMode="decimal"
                    min={0.1}
                    max={100}
                    step={0.1}
                    value={betPerSpin}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val > 0) {
                        setBetPerSpin(Math.min(100, Math.max(0.1, Number(val.toFixed(2)))));
                      }
                    }}
                  />
                  <div className="slot-preset-row">
                    {BET_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={
                          Math.abs(betPerSpin - preset) < 0.001
                            ? "slot-preset-btn active"
                            : "slot-preset-btn"
                        }
                        onClick={() => setBetPerSpin(preset)}
                      >
                        {preset.toFixed(2).replace(".", ",")}€
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="slot-control-field">
                <label htmlFor="slot-budget-input">Orçamento da sessão (€)</label>
                <div className="slot-inline-presets">
                  <input
                    id="slot-budget-input"
                    type="number" inputMode="decimal"
                    min={1}
                    max={10000}
                    step={5}
                    value={sessionBudget}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 1) {
                        setSessionBudget(Math.min(10000, Math.max(1, val)));
                      }
                    }}
                  />
                  <div className="slot-preset-row">
                    {BUDGET_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        className={
                          Math.abs(sessionBudget - preset) < 0.01
                            ? "slot-preset-btn active"
                            : "slot-preset-btn"
                        }
                        onClick={() => setSessionBudget(preset)}
                      >
                        {preset}€
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="slot-control-field">
                <label htmlFor="slot-cadence-select">Ritmo SRIJ / segundos por spin</label>
                <select
                  id="slot-cadence-select"
                  value={spinCadenceSeconds}
                  onChange={(e) => setSpinCadenceSeconds(Number(e.target.value))}
                >
                  <option value={3}>3s por spin (ritmo padrão SRIJ PT)</option>
                  <option value={4}>4s por spin (ritmo moderado)</option>
                  <option value={5}>5s por spin (sessão calma)</option>
                  <option value={2}>2s por spin (modo turbo simulação)</option>
                </select>
              </div>
            </div>

            <div className="slots-filter-bar">
              <div className="segmented-tabs slots-filter-tabs" role="tablist" aria-label="Fornecedor">
                {PROVIDERS.map((prov) => {
                  const count = providerCounts.get(prov) ?? 0;
                  return (
                    <button
                      key={prov}
                      type="button"
                      role="tab"
                      aria-selected={providerFilter === prov}
                      className={providerFilter === prov ? "seg-tab active" : "seg-tab"}
                      onClick={() => setProviderFilter(prov)}
                    >
                      {prov} ({count})
                    </button>
                  );
                })}
              </div>

              <div className="slots-secondary-filters">
                <label className="slot-check-toggle">
                  <input
                    type="checkbox"
                    checked={anteBetActive}
                    onChange={(e) => setAnteBetActive(e.target.checked)}
                  />
                  <span>Aposta Ante (+25% · 2x chance)</span>
                </label>

                <label className="slot-check-toggle">
                  <input
                    type="checkbox"
                    checked={onlyFreeSpins}
                    onChange={(e) => setOnlyFreeSpins(e.target.checked)}
                  />
                  <span>Só Free Spins</span>
                </label>

                <label className="slot-check-toggle">
                  <input
                    type="checkbox"
                    checked={onlyAnteBet}
                    onChange={(e) => setOnlyAnteBet(e.target.checked)}
                  />
                  <span>Só c/ Aposta Ante</span>
                </label>

                <label className="slot-check-toggle">
                  <input
                    type="checkbox"
                    checked={onlyChristmas}
                    onChange={(e) => setOnlyChristmas(e.target.checked)}
                  />
                  <span>Só Especial Natal ({christmasCount})</span>
                </label>

                <label className="slot-check-toggle">
                  <input
                    type="checkbox"
                    checked={onlyFavorites}
                    onChange={(e) => setOnlyFavorites(e.target.checked)}
                  />
                  <span>Só Favoritas ({favorites.length})</span>
                </label>

                <label className="slot-check-toggle">
                  <input
                    type="checkbox"
                    checked={onlyOfficialMath}
                    onChange={(e) => setOnlyOfficialMath(e.target.checked)}
                  />
                  <span>Só Dados Oficiais ({officialMathCount})</span>
                </label>

                <select
                  aria-label="Filtrar volatilidade"
                  value={volatilityFilter}
                  onChange={(e) => setVolatilityFilter(e.target.value as VolatilityFilter)}
                >
                  {VOLATILITIES.map((vol) => (
                    <option key={vol} value={vol}>
                      Volatilidade: {vol}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Ordenar slots"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortMode)}
                >
                  <option value="moment-rank">Ordenar: Ranking do Momento ({council.totalAgents} Ag.)</option>
                  <option value="certainty">Ordenar: Maior Certeza Estatística (%)</option>
                  <option value="bonus-prob">Ordenar: Maior prob. de bónus</option>
                  <option value="budget-fit">Ordenar: Melhor p/ orçamento €{sessionBudget}</option>
                  <option value="rtp">Ordenar: Maior RTP teórico</option>
                  <option value="max-win">Ordenar: Maior Max Win</option>
                  <option value="logged">Ordenar: Meus spins registados</option>
                </select>

                <div className="segmented-tabs slots-view-toggle" role="tablist" aria-label="Vista">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "cards"}
                    className={viewMode === "cards" ? "seg-tab active" : "seg-tab"}
                    onClick={() => setViewMode("cards")}
                  >
                    Cartões
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === "table"}
                    className={viewMode === "table" ? "seg-tab active" : "seg-tab"}
                    onClick={() => setViewMode("table")}
                  >
                    Tabela
                  </button>
                </div>

                {hasActiveFilters && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      setSearch("");
                      setProviderFilter("Todos");
                      setVolatilityFilter("Todas");
                      setOnlyFreeSpins(false);
                      setOnlyAnteBet(false);
                      setOnlyChristmas(false);
                      setOnlyFavorites(false);
                      setOnlyOfficialMath(false);
                    }}
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            </div>

            {/* Empty State */}
            {enrichedSlots.length === 0 ? (
              <div className="slots-empty-state">
                <h3>Nenhuma slot corresponde aos filtros ativos</h3>
                <p>
                  Ajusta o fornecedor, a pesquisa ou os filtros para voltares a ver as {slots.length} slots do catálogo Betclic Portugal.
                </p>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setSearch("");
                    setProviderFilter("Todos");
                    setVolatilityFilter("Todas");
                    setOnlyFreeSpins(false);
                    setOnlyAnteBet(false);
                    setOnlyChristmas(false);
                    setOnlyFavorites(false);
                    setOnlyOfficialMath(false);
                  }}
                >
                  Mostrar todas as slots
                </button>
              </div>
            ) : viewMode === "cards" ? (
              <div className="slots-grid">
                {enrichedSlots.map(({ slot, effectiveRtp, session, metrics, forecast, fidelity, rank, score }) => {
                  const anteApplied = anteBetActive && slot.anteBetSupported;
                  const liveForecast = reclockSlotBonusForecast(forecast, nowMs);
                  const cycleFill = Math.min(
                    1,
                    Math.max(0.02, liveForecast.cycle.cycleProgressPct / 100)
                  );
                  const cycleToneClass =
                    liveForecast.cycle.statusTone === "positive"
                      ? "text-positive"
                      : liveForecast.cycle.statusTone === "warning"
                        ? "text-warning"
                        : liveForecast.cycle.statusTone === "info"
                          ? "text-info"
                          : "";
                  const progressPct = Math.min(
                    100,
                    Math.round((metrics.liveElapsedBonusProbability / 0.6321) * 100)
                  );
                  const isSelected = selectedSlotId === slot.id;
                  const isFav = favorites.includes(slot.id);
                  const isCompared = compareIds.includes(slot.id);
                  const isBonusPromptOpen = bonusPromptSlotId === slot.id;
                  const netSessionPnl = session
                    ? session.totalBonusReturned - session.totalWagered
                    : 0;

                  return (
                    <article
                      key={slot.id}
                      className={isSelected ? "slot-card is-selected" : "slot-card"}
                    >
                      <div className="slot-card-head">
                        <div className="slot-title-wrap">
                          <span className="slot-provider-monogram" aria-hidden="true">
                            #{rank}
                          </span>
                          <div>
                            <h3>
                              {slot.name}{" "}
                              <span className="muted-label mono-num">· {score.toFixed(0)} pts</span>
                            </h3>
                            <div className="slot-meta-line">
                              {slot.seasonalTag === "Natal" && (
                                <>
                                  <span className="slot-natal-label">
                                    <Snowflake size={12} />
                                    <span>Especial Natal</span>
                                  </span>
                                  <span aria-hidden="true">·</span>
                                </>
                              )}
                              <span>{slot.provider}</span>
                              <span aria-hidden="true">·</span>
                              {getSlotRtpProfiles(slot).length > 1 ? (
                                <>
                                  <select
                                    aria-label={`Perfil RTP na Betclic para ${slot.name}`}
                                    className="slot-inline-rtp-select mono-num"
                                    value={effectiveRtp.toFixed(2)}
                                    onChange={(e) =>
                                      handleSetRtpOverride(slot.id, Number(e.target.value))
                                    }
                                  >
                                    {getSlotRtpProfiles(slot).map((prof) => (
                                      <option key={prof} value={prof.toFixed(2)}>
                                        RTP {prof.toFixed(2).replace(".", ",")}%
                                      </option>
                                    ))}
                                  </select>
                                  {rtpOverrides[slot.id] === undefined ? (
                                    <button
                                      type="button"
                                      className="slot-confirm-rtp-btn mono-num"
                                      onClick={() => handleSetRtpOverride(slot.id, effectiveRtp)}
                                      title="Confirma que este RTP coincide com o menu (i) da slot na Betclic"
                                    >
                                      Confirmar (i)
                                    </button>
                                  ) : (
                                    <span
                                      className="slot-rtp-confirmed-mark mono-num"
                                      title="Perfil RTP confirmado pelo utilizador na Betclic"
                                    >
                                      (i) ✓
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="mono-num">
                                  RTP {effectiveRtp.toFixed(2).replace(".", ",")}%
                                </span>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>Vol. {slot.volatility}</span>
                              <span aria-hidden="true">·</span>
                              <span className="mono-num">
                                Max {slot.maxWinMultiplier.toLocaleString("pt-PT")}x
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="slot-head-actions">
                          <button
                            type="button"
                            className={isFav ? "icon-mini-btn is-active" : "icon-mini-btn"}
                            onClick={() => toggleFavorite(slot.id)}
                            title={isFav ? "Remover dos favoritos" : "Fixar como favorita"}
                            aria-label={isFav ? `Remover ${slot.name} dos favoritos` : `Marcar ${slot.name} como favorita`}
                          >
                            <Star size={14} />
                          </button>
                          <button
                            type="button"
                            className={isCompared ? "icon-mini-btn is-active" : "icon-mini-btn"}
                            onClick={() => toggleCompare(slot.id)}
                            title={isCompared ? "Remover da comparação" : "Comparar lado a lado"}
                            aria-label={isCompared ? `Remover ${slot.name} da comparação` : `Comparar ${slot.name}`}
                          >
                            <Scale size={14} />
                          </button>
                          <button
                            type="button"
                            className="ghost-btn compact-link-btn"
                            onClick={() => inspectInSimulator(slot.id)}
                          >
                            Simular
                          </button>
                        </div>
                      </div>

                      <p className="slot-feature-desc">
                        {slot.bonusKind}: {slot.bonusDescription}
                      </p>

                      {/* Explicit Bonus Probability Block directly under each slot */}
                      <div className="slot-bonus-panel">
                        <div className="slot-bonus-primary">
                          <div>
                            <span className="slot-bonus-label">
                              Probabilidade de sair bónus na Betclic (por spin)
                            </span>
                            <strong className="mono-num slot-bonus-pct">
                              {formatSlotProbabilityPct(metrics.perSpinProbability, 2)}
                            </strong>
                          </div>
                          <div className="slot-bonus-ratio mono-num">
                            1 em {Math.round(metrics.effectiveMeanSpins)} spins
                            {anteApplied ? " · Ante ativa" : ""}
                          </div>
                        </div>

                        <div className="slot-live-meter-row">
                          <span>
                            Acumulada ao segundo ({metrics.liveCadenceSpins} spins ·{" "}
                            {formatDurationCompact(elapsedSeconds)})
                          </span>
                          <strong className="mono-num text-positive">
                            {formatSlotProbabilityPct(metrics.liveElapsedBonusProbability, 2)}
                          </strong>
                        </div>
                        <div
                          className="slot-progress-track"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={progressPct}
                          aria-label={`Progresso de probabilidade acumulada em ${slot.name}`}
                        >
                          <div
                            className="slot-progress-fill"
                            style={{
                              transform: `scaleX(${Math.max(0.01, Math.min(1, metrics.liveElapsedBonusProbability))})`,
                            }}
                          />
                        </div>

                        {/* Projected Clock Window, Cycle Status to Bonus & Poisson Bonus Quantity */}
                        <div className="slot-forecast-strip">
                          <div className="slot-forecast-col">
                            <small>Hora mais provável (Lisboa)</small>
                            <strong className="mono-num text-positive">
                              {liveForecast.eta.bestWindowClockLabel}
                            </strong>
                            <span className="slot-sub-note mono-num">
                              Méd. {liveForecast.eta.meanEtaClock} · P90 {liveForecast.eta.p90EtaClock}
                            </span>
                            <span className="slot-sub-note mono-num">
                              25% nesta janela · 75% acum. (10m: {formatSlotProbabilityPct(liveForecast.eta.next10mProbability, 0)})
                            </span>
                          </div>

                          <div className="slot-forecast-col">
                            <small>Situação até ao bónus</small>
                            <strong className={cycleToneClass}>
                              {liveForecast.cycle.statusLabel}
                            </strong>
                            <div
                              className="slot-cycle-track"
                              role="progressbar"
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={Math.min(100, liveForecast.cycle.cycleProgressPct)}
                              aria-label={`Progresso do ciclo até bónus em ${slot.name}`}
                            >
                              <div
                                className={`slot-cycle-fill is-${liveForecast.cycle.statusTone}`}
                                style={{ transform: `scaleX(${cycleFill})` }}
                              />
                            </div>
                            <span className="slot-sub-note mono-num">
                              {liveForecast.cycle.trackedSpins} sp ({liveForecast.cycle.cycleProgressPct}%) · Faltam ~
                              {liveForecast.cycle.spinsRemainingToMean} sp (75%: {liveForecast.cycle.spinsRemainingTo75Pct})
                            </span>
                          </div>

                          <div className="slot-forecast-col">
                            <small>Quantidade de bónus (€{sessionBudget})</small>
                            <strong className="mono-num">
                              {liveForecast.quantity.expectedBonusesInBudget.toFixed(1).replace(".", ",")} bónus (fx{" "}
                              {liveForecast.quantity.likelyBonusesRangeLabel})
                            </strong>
                            <span className="slot-sub-note mono-num">
                              P(≥1): {formatSlotProbabilityPct(liveForecast.quantity.probAtLeast1Bonus, 0)} · P(≥2):{" "}
                              {formatSlotProbabilityPct(liveForecast.quantity.probAtLeast2Bonuses, 0)} · P(≥3):{" "}
                              {formatSlotProbabilityPct(liveForecast.quantity.probAtLeast3Bonuses, 0)}
                            </span>
                            <span className="slot-sub-note mono-num">
                              1h: {liveForecast.quantity.expectedBonusesIn1Hour.toFixed(1).replace(".", ",")} · Méd. ~
                              {liveForecast.quantity.estimatedBonusAvgMult}x (€
                              {liveForecast.quantity.estimatedBonusTotalEur.toFixed(0)})
                            </span>
                          </div>
                        </div>

                        <div className="slot-window-metrics">
                          <div>
                            <small>Orçamento €{sessionBudget} (est. c/ base)</small>
                            <strong className="mono-num">
                              {formatSlotProbabilityPct(metrics.budgetBonusWithBaseProbability, 1)}
                            </strong>
                            <span className="slot-sub-note mono-num">
                              mín. {formatSlotProbabilityPct(metrics.budgetBonusProbability, 1)} ({metrics.budgetSpins} sp)
                            </span>
                          </div>
                          <div>
                            <small>Meta 75% prob. bónus</small>
                            <strong className="mono-num">
                              {metrics.spinsFor75Pct} spins
                            </strong>
                            <span className="slot-sub-note mono-num">
                              ~€{metrics.recommendedBudget75Pct.toFixed(0)} sem base
                            </span>
                          </div>
                          <div>
                            <small>Próx. 50 / 100 spins</small>
                            <strong className="mono-num">
                              {formatSlotProbabilityPct(metrics.next50SpinsProbability, 0)} /{" "}
                              {formatSlotProbabilityPct(metrics.next100SpinsProbability, 0)}
                            </strong>
                            <span className="slot-sub-note mono-num">
                              50% em {metrics.spinsFor50Pct} sp
                            </span>
                          </div>
                        </div>

                        <div className="slot-velocity-row">
                          <div>
                            <small>Próx. 60s / 5 min / 15m</small>
                            <strong className="mono-num text-positive">
                              {formatSlotProbabilityPct(metrics.next60sProbability, 1)} /{" "}
                              {formatSlotProbabilityPct(metrics.next5mProbability, 1)} /{" "}
                              {formatSlotProbabilityPct(metrics.next15mProbability, 0)}
                            </strong>
                          </div>
                          <div>
                            <small>Ritmo horário ({spinCadenceSeconds}s/sp)</small>
                            <strong className="mono-num">
                              {metrics.expectedBonusesPerHour.toFixed(1)} bónus/h
                            </strong>
                          </div>
                          <div>
                            <small>Custo teórico / hora</small>
                            <strong className="mono-num">
                              -€{metrics.expectedHourlyLossEur.toFixed(2)}/h
                            </strong>
                          </div>
                        </div>

                        <div className="slot-certainty-row mono-num">
                          <div>
                            <small>Fidedignidade &amp; Certeza (IC 95%)</small>
                            <strong>
                              {fidelity.fidelityScore}% · {fidelity.fidelityTier}
                            </strong>
                          </div>
                          <span className="slot-sub-note">
                            {fidelity.dataSourceLabel} (±{fidelity.frequencyUncertaintyPct}% → 1 em{" "}
                            {fidelity.meanSpinsConfidenceLow}–{fidelity.meanSpinsConfidenceHigh} sp) ·{" "}
                            {fidelity.rtpStatusLabel}
                            {!fidelity.isSingleRtpStudio && !fidelity.rtpConfirmed
                              ? ` · Faixa ${fidelity.minPossibleRtp.toFixed(2).replace(".", ",")}–${fidelity.maxPossibleRtp.toFixed(2).replace(".", ",")}% (-€${fidelity.worstCaseHourlyLossEur.toFixed(2)}/h pior caso)`
                              : ""}
                          </span>
                        </div>
                      </div>

                      {/* Personal Betclic Session Logger */}
                      <div className="slot-session-footer">
                        <div className="slot-session-summary">
                          {session && session.spins > 0 ? (
                            <span className="mono-num">
                              Sessão: {session.spins} sp · {session.bonuses} bónus (
                              {formatSlotProbabilityPct(metrics.empiricalRate ?? 0, 2)}) · Sem bónus há{" "}
                              {session.spinsSinceLastBonus}
                              {session.totalBonusReturned > 0 && (
                                <span className={netSessionPnl >= 0 ? " text-positive" : " text-danger"}>
                                  {" "}· Saldo {netSessionPnl >= 0 ? "+" : ""}€{netSessionPnl.toFixed(2)}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span>Regista os teus spins reais na Betclic:</span>
                          )}
                        </div>

                        {isBonusPromptOpen ? (
                          <div className="slot-bonus-payout-row">
                            <input
                              type="number" inputMode="decimal"
                              min={0}
                              step={0.5}
                              placeholder="Ganho bónus (€)"
                              aria-label={`Valor ganho no bónus em ${slot.name}`}
                              value={bonusPayoutInput}
                              onChange={(e) => setBonusPayoutInput(e.target.value)}
                            />
                            <button
                              type="button"
                              className="primary-btn"
                              onClick={() => {
                                const amount = Number(bonusPayoutInput.replace(",", "."));
                                recordSpins(slot, 1, true, Number.isFinite(amount) ? amount : 0);
                                setBonusPromptSlotId(null);
                                setBonusPayoutInput("");
                              }}
                            >
                              <Check size={13} />
                              <span>Guardar</span>
                            </button>
                            <button
                              type="button"
                              className="ghost-btn"
                              onClick={() => {
                                setBonusPromptSlotId(null);
                                setBonusPayoutInput("");
                              }}
                            >
                              <X size={13} />
                            </button>
                          </div>
                        ) : (
                          <div className="slot-session-actions">
                            <button
                              type="button"
                              className="secondary-btn"
                              onClick={() => recordSpins(slot, 1, false)}
                            >
                              <Plus size={13} />
                              <span>1 Spin</span>
                            </button>
                            <button
                              type="button"
                              className="secondary-btn"
                              onClick={() => recordSpins(slot, 10, false)}
                            >
                              <Plus size={13} />
                              <span>10 Spins</span>
                            </button>
                            <button
                              type="button"
                              className="primary-btn"
                              onClick={() => {
                                setBonusPromptSlotId(slot.id);
                                setBonusPayoutInput("");
                              }}
                            >
                              <span>Saiu Bónus</span>
                            </button>
                            {session && session.spins > 0 && (
                              <button
                                type="button"
                                className="ghost-btn"
                                onClick={() => resetSlotSession(slot.id)}
                                aria-label={`Repor sessão de ${slot.name}`}
                              >
                                <RotateCcw size={13} />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="table-scroll">
                <table className="data-table slots-data-table">
                  <thead>
                    <tr>
                      <th className="num">#</th>
                      <th>Slot (Betclic PT)</th>
                      <th>Fornecedor</th>
                      <th className="num">RTP</th>
                      <th>Volatilidade</th>
                      <th className="num">Prob. Bónus / Spin</th>
                      <th className="num">Hora Provável</th>
                      <th>Situação até Bónus</th>
                      <th className="num">Qtd. Bónus (€{sessionBudget})</th>
                      <th className="num">Próx. 5 min</th>
                      <th className="num">Orçamento €{sessionBudget}</th>
                      <th className="num">Max Win</th>
                      <th>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enrichedSlots.map(({ slot, effectiveRtp, session, metrics, forecast, fidelity, rank, score }) => {
                      const liveForecast = reclockSlotBonusForecast(forecast, nowMs);
                      const cycleToneClass =
                        liveForecast.cycle.statusTone === "positive"
                          ? "text-positive"
                          : liveForecast.cycle.statusTone === "warning"
                            ? "text-warning"
                            : liveForecast.cycle.statusTone === "info"
                              ? "text-info"
                              : "";
                      return (
                      <tr key={slot.id}>
                        <td className="num mono-num">
                          <strong>#{rank}</strong>
                          <div className="muted-label">{score.toFixed(0)}</div>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="ghost-btn compact-link-btn"
                            onClick={() => inspectInSimulator(slot.id)}
                          >
                            {slot.name}
                          </button>
                          <div className="muted-label">
                            {slot.seasonalTag === "Natal" ? `Especial Natal · ${slot.bonusKind}` : slot.bonusKind}
                          </div>
                        </td>
                        <td>{slot.provider}</td>
                        <td className="num mono-num">
                          {effectiveRtp.toFixed(2).replace(".", ",")}%
                          {fidelity.rtpConfirmed ? " (i)✓" : fidelity.isSingleRtpStudio ? " fixo" : ""}
                          <div className="muted-label">Fid. {fidelity.fidelityScore}%</div>
                        </td>
                        <td>{slot.volatility}</td>
                        <td className="num mono-num text-positive">
                          {formatSlotProbabilityPct(metrics.perSpinProbability, 2)}
                          <div className="muted-label">1 / {Math.round(metrics.effectiveMeanSpins)} sp</div>
                        </td>
                        <td className="num mono-num text-positive">
                          {liveForecast.eta.bestWindowClockLabel}
                          <div className="muted-label">Méd. {liveForecast.eta.meanEtaClock}</div>
                        </td>
                        <td>
                          <span className={cycleToneClass}>{liveForecast.cycle.statusLabel}</span>
                          <div className="muted-label mono-num">
                            {liveForecast.cycle.cycleProgressPct}% · ~{liveForecast.cycle.spinsRemainingToMean} sp
                          </div>
                        </td>
                        <td className="num mono-num">
                          {liveForecast.quantity.expectedBonusesInBudget.toFixed(1).replace(".", ",")} (fx{" "}
                          {liveForecast.quantity.likelyBonusesRangeLabel})
                          <div className="muted-label">
                            P(≥2) {formatSlotProbabilityPct(liveForecast.quantity.probAtLeast2Bonuses, 0)} · ~
                            {liveForecast.quantity.estimatedBonusAvgMult}x
                          </div>
                        </td>
                        <td className="num mono-num text-positive">
                          {formatSlotProbabilityPct(metrics.next5mProbability, 1)}
                          <div className="muted-label">
                            {liveForecast.quantity.expectedBonusesIn1Hour.toFixed(1).replace(".", ",")}/h
                          </div>
                        </td>
                        <td className="num mono-num">
                          {formatSlotProbabilityPct(metrics.budgetBonusWithBaseProbability, 1)}
                        </td>
                        <td className="num mono-num">
                          {slot.maxWinMultiplier.toLocaleString("pt-PT")}x
                        </td>
                        <td>
                          <div className="slot-table-actions">
                            <button
                              type="button"
                              className="ghost-btn"
                              onClick={() => recordSpins(slot, 1, false)}
                            >
                              +1
                            </button>
                            <button
                              type="button"
                              className="ghost-btn"
                              onClick={() => recordSpins(slot, 1, true)}
                            >
                              Bónus ({session?.bonuses ?? 0})
                            </button>
                            <button
                              type="button"
                              className="ghost-btn"
                              onClick={() => toggleCompare(slot.id)}
                              aria-label={`Comparar ${slot.name}`}
                            >
                              {compareIds.includes(slot.id) ? "✓" : "+Comp"}
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
