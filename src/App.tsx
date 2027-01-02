import { Fragment, Suspense, lazy, startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BrainCircuit,
  CalendarDays,
  CircleHelp,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Database,
  LayoutDashboard,
  LogOut,
  MessagesSquare,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Sun,
  Target,
  Ticket,
  Trophy,
  Wallet,
  X,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import {
  applyHistoricalStrengthToMatch,
  buildValueRows,
  collectCompletedMatchesForLedger,
  removeUnplayedResults,
  extractLiveTelemetrySnapshot,
  footballDateKey,
  loadBoard, storedBoard,
  loadMatchDetails,
  mergeBoardWithFallback,
  parseLiveMinute,
  refreshLiveMatches,
  rememberMatches,
  type Board,
  type LiveTelemetrySnapshot,
  type MatchDetail,
  type MatchView,
  forecastProbabilities,
} from "./lib/football";
import {
  isValidForecastDistribution,
  resolveForecastOutcome,
  resolveMarketOutcomes,
} from "./lib/calibration";
import { setRetiredAgents } from "./lib/agent-evidence";
import { setLearned } from "./lib/learned";
import { BETCLIC_CHANGED_EVENT } from "./lib/betclic-odds";
import SharpValueList from "./components/SharpValueList";
import { fetchEvidenceSummary, fetchLearning, fetchLeagueHistory } from "./lib/dados-client";
import { OPEN_LEAGUE_IDS } from "./lib/open-leagues";
import { COLLECTED_LEAGUE_IDS } from "./lib/priority-leagues";
import { COLLECTED_SOURCE, loadHistoricalResults, mergeHistoricalResults, saveHistoricalResults } from "./lib/historical-ledger";
import type { MatchAgentContext } from "./lib/agent-engine";
import {
  loadAgentAuditLedger,
  loadAgentLearningState,
  recomputeAgentLearningState,
  saveAgentAuditLedger,
  saveAgentLearningState,
  type AgentLearningState,
  type DailyAgentPredictionRecord,
} from "./lib/agent-learning";
import {
  loadLiveLedger,
  saveLiveLedger,
  summarizeLiveLedger,
  type LiveForecastSnapshot,
} from "./lib/live-ledger";
import { autoSettleTipsFromMatchesOnServer, resolveFinishedMatchesWithHistory } from "./lib/auto-settle";
import { runClosingCaptureTick } from "./lib/live-side-effects";
import { BrandName, BrandSymbol } from "./components/Brand";
import { DayPicker } from "./components/DayPicker";
import { PullToRefresh } from "./components/PullToRefresh";
import { HighlightsBar } from "./components/HighlightsBar";
import { clampOffset, dayOffset, dayText, MAX_DAY_OFFSET } from "./lib/calendar-month";
import CodigoBetclic from "./components/CodigoBetclic";
import { applyRole, isAdmin, lastSession, rememberSession } from "./lib/role";
import AccessGate from "./components/AccessGate";
import { useDuvidasNovas } from "./lib/duvidas-client";
import { pageHidden, setControls, useControls } from "./lib/controlos";
import AppErrorBoundary, { PanelSkeleton } from "./components/AppErrorBoundary";
import type { HubTab } from "./components/IntelligenceHub";
import { NotificationToggle, OfflineIndicator, PWAInstallButton } from "./components/PWAStatus";

const OverviewPage = lazy(() => import("./components/OverviewPage"));
const loadToday = () => import("./components/TodayPage");
const TodayPage = lazy(loadToday);
const JogosPage = lazy(() => import("./components/JogosPage"));
const BetSlipPanel = lazy(() =>
  import("./components/BetSlipPanel").then((module) => ({ default: module.BetSlipPanel }))
);
const BetSlipDrawer = lazy(() =>
  import("./components/BetSlipPanel").then((module) => ({ default: module.BetSlipDrawer }))
);
const CommandPalette = lazy(() => import("./components/CommandPalette"));
const Prognosticos = lazy(() => import("./components/PrognosticosPage"));
const DuvidasPage = lazy(() => import("./components/DuvidasPage"));
const AdminPage = lazy(() => import("./components/AdminPage"));
const LucroTopo = lazy(() => import("./components/LucroTopo"));
const MultiplasPage = lazy(() => import("./components/MultiplasPage"));
const DayPicksPage = lazy(() => import("./components/DayPicksPage"));
const DecisionScannerConnected = lazy(() => import("./components/DecisionScannerConnected"));
const MatchXRayModal = lazy(() => import("./components/MatchXRayModal"));
const MinhasApostas = lazy(() => import("./components/MinhasApostas"));
const Conversa = lazy(() => import("./components/Conversa"));
const BetPerformance = lazy(() => import("./components/BetPerformance"));
const IntelligenceHub = lazy(() => import("./components/IntelligenceHub"));
const SimulatorPanel = lazy(() => import("./components/SimulatorPanel"));
const SportPicksPage = lazy(() => import("./components/sports/SportPicksPage"));
const SportStandings = lazy(() => import("./components/sports/SportStandings"));
const Challenge1to1M = lazy(() => import("./components/Challenge1to1M"));
const BaseDados = lazy(() => import("./components/BaseDados"));
const Preferencias = lazy(() => import("./components/Preferencias"));
const Resultados = lazy(() => import("./components/Resultados"));
const EquipasSeguidas = lazy(() => import("./components/EquipaSeguida"));
const TeamHub = lazy(() => import("./components/TeamHub"));
import { DataAge } from "./components/DataAge";
import { PauseScreen, TimeReminder, usePause } from "./components/JogoResponsavel";
import { EscudoFundo } from "./components/EscudoFundo";
import { LiveCredit } from "./components/LiveCredit";
import { herePlace, takePlace } from "./lib/stale-build";
import { keepFresher, keepSame, needsLive } from "./lib/ao-vivo";
import { useFavorites } from "./lib/favoritos";
import { rememberOdds } from "./lib/odds-vistas";
import { SPORT_NAME } from "./lib/sport-names";
import { gameFromUrl, gameUrl } from "./lib/partilha";
import { setFeedTime } from "./lib/feed-idade";
import { applyContrast, applyTheme, followSystemTheme, loadPrefs, type Theme } from "./lib/preferencias";
import { safeStorageSetItem } from "./lib/timeout-signal";
import { loadTipJournal } from "./lib/tip-journal";
import {
  applyClosingLinesToLedgers,
  fetchClosingLinesMap,
  getSyncFailure,
  hydrateFromServer,
  isSyncPaused,
  pushStateToServer,
  SLIP_UPDATED_AT_KEY,
  STAKE_UPDATED_AT_KEY,
  subscribeCrossTabSync,
  trackBoardClosingLines,
  type ClosingLineItem,
} from "./lib/server-sync";
import { FORECAST_KEY, SLIP_KEY, STAKE_KEY, readForecasts, readSlip, readStake } from "./lib/app-storage";
import type { ForecastRecord, Page, SlipPick } from "./types";
import { PAGE_LABELS } from "./types";
import AvisosMarcador from "./components/AvisosMarcador";
import type { ResultsView } from "./components/Resultados";
import type { Span } from "./lib/contagem";
import { readBank, slipStake } from "./lib/valor-aposta";
import { usePorLer } from "./hooks/useConversa";
import { useCopia } from "./hooks/useCopia";
import { useAvisos, watchMatch } from "./hooks/useAvisos";
import { pageFromUrl, useBackButton } from "./lib/endereco";
import { OPEN_EVENT } from "./lib/app-notifications";
import { pt } from "./pt/texto";
import type { SportChoice } from "./components/FiltroDesporto";

const NAV_ITEMS: Array<{ page: Page; icon: typeof LayoutDashboard; more?: boolean }> = [
  { page: "Visão geral", icon: CalendarDays },
  { page: "Jogos e mercados", icon: Crosshair },
  { page: "Scanner e simulador", icon: Target },
  { page: "Conversa ao vivo", icon: MessagesSquare },
  { page: "Resultados", icon: Activity },
  { page: "Múltiplas", icon: Ticket, more: true },
  { page: "As minhas apostas", icon: Wallet, more: true },
  { page: "Equipas e ligas", icon: Trophy, more: true },
  { page: "Modelos e auditoria", icon: BrainCircuit, more: true },
  { page: "Dúvidas", icon: CircleHelp, more: true },
  { page: "Administração", icon: ShieldCheck, more: true },
];

// A página inicial vem ao mesmo tempo que a sessão e os jogos, e não depois deles.
if (typeof window !== "undefined" && !/[?&]pagina=(?!hoje)/.test(window.location.search)) void loadToday().catch(() => undefined);

/** Apostas ao vivo que chegaram desde a última visita. */
function PorLer() {
  const n = usePorLer();
  return n ? <b className="nav-novas" role="img" aria-label={n === 1 ? "1 aposta nova" : `${n} apostas novas`}>{n > 9 ? "9+" : n}</b> : null;
}

export default function App() {
  const [chosenPage, setPage] = useState<Page>("Visão geral");
  const controls = useControls();
  const [asking, setAsking] = useState(false), novas = useDuvidasNovas(asking);
  const page: Page = pageHidden(chosenPage, controls) ? "Visão geral" : chosenPage;
  const [lockNote, setLockNote] = useState("");
  const [authState, setAuthState] = useState<"checking" | "locked" | "unconfigured" | "authenticated">("checking");
  const authStateRef = useRef(authState);
  authStateRef.current = authState;
  const [authEnabled, setAuthEnabled] = useState(true);
  const [intelligenceTab, setIntelligenceTab] = useState<HubTab>("decisions");
  const [betsTab, setBetsTab] = useState<"performance" | "slip" | "analysis" | "simulator">("performance");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [resultsView, setResultsView] = useState<ResultsView>("contagem"), [resultsSpan, setResultsSpan] = useState<Span>("dia");
  const [teamsView, setTeamsView] = useState<"minhas" | "ligas" | "modalidades">("minhas"), followsTeams = useFavorites().some((f) => !f.match), shownTeams = teamsView === "minhas" && !followsTeams ? "ligas" : teamsView;
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  // O desporto escolhido é o mesmo em Hoje, Jogos e Prognósticos.
  const [sportTab, setSportTab] = useState<SportChoice>("all");
  const [sportsSearch, setSportsSearch] = useState("");
  const [slipDrawerOpen, setSlipDrawerOpen] = useState(false);
  const [query, setQuery] = useState("");
  // O script theme-init.js já aplicou a escolha guardada ou a preferência do sistema.
  const [theme, setTheme] = useState<Theme>(() =>
    typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light"
  );
  const toggleTheme = () => setTheme(applyTheme(theme === "dark" ? "light" : "dark"));
  useEffect(() => followSystemTheme(setTheme), []);
  const [prefsOpen, setPrefsOpen] = useState<false | "gostos" | "base">(false);
  const [pausedUntil, checkPause] = usePause();
  const openPreferences = useCallback(() => { setMobileNavOpen(false); setPrefsOpen("gostos"); }, []);
  const openDatabase = useCallback(() => { setMobileNavOpen(false); setPrefsOpen("base"); }, []);
  // Com a primeira página já no ecrã, traz as duas seguintes para abrirem sem espera.
  useEffect(() => {
    if (authState !== "authenticated") return;
    const timer = window.setTimeout(() => { void import("./components/PrognosticosPage"); void import("./components/JogosPage"); void import("./components/DetalheJogo"); }, 4000);
    return () => window.clearTimeout(timer);
  }, [authState]);
  const handleClosePreferences = useCallback(() => setPrefsOpen(false), []);
  const [quotaNoticeOpen, setQuotaNoticeOpen] = useState(true);
  const [dateOffset, setDateOffset] = useState(0);
  const [slip, setSlip] = useState<SlipPick[]>(() =>
    typeof window === "undefined" ? [] : readSlip()
  );
  const [stake, setStake] = useState<number>(() =>
    typeof window === "undefined" ? 10 : readStake()
  );
  // Uma recarga feita pela própria app volta ao sítio onde a pessoa estava.
  useEffect(() => {
    const place = takePlace(window.sessionStorage, footballDateKey(0), Date.now());
    if (!place) return;
    if (Object.prototype.hasOwnProperty.call(PAGE_LABELS, place.pagina)) setPage(place.pagina as Page);
    if (place.desporto === "all" || place.desporto === "football" || Object.prototype.hasOwnProperty.call(SPORT_NAME, place.desporto)) setSportTab(place.desporto as SportChoice);
    if (place.apostas === "performance" || place.apostas === "slip" || place.apostas === "analysis" || place.apostas === "simulator") setBetsTab(place.apostas);
    setDateOffset(clampOffset(place.dia));
  }, []);
  useEffect(() => { herePlace({ pagina: page, separador: "", desporto: sportTab, apostas: betsTab, dia: dateOffset, hoje: footballDateKey(0) }); }, [page, sportTab, betsTab, dateOffset]);
  const slipRef = useRef(slip);
  slipRef.current = slip;
  const stakeRef = useRef(stake);
  stakeRef.current = stake;
  const slipMountRef = useRef(false);
  const suppressSlipSyncRef = useRef(false);
  const syncTimerRef = useRef<number | null>(null);
  const lastPushAtRef = useRef(0);
  const [syncStatus, setSyncStatus] = useState<"syncing" | "synced" | "error">("syncing");
  /** `gap`: o tempo mínimo desde a última cópia. O registo automático dos agentes pode esperar; uma aposta tua não. */
  const scheduleServerPush = useCallback((gap: number | Event = 60_000) => {
    if (typeof window === "undefined") return;
    if (isSyncPaused()) return;
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    // Cada gravação lê o estado completo na base de dados: no máximo uma por minuto.
    // Entretanto os dados já estão guardados neste browser.
    const wait = Math.max(1200, lastPushAtRef.current + (typeof gap === "number" ? gap : 60_000) - Date.now());
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      lastPushAtRef.current = Date.now();
      setSyncStatus("syncing");
      void pushStateToServer(window.localStorage).then((synced) => {
        setSyncStatus(synced ? "synced" : "error");
      });
    }, wait);
  }, []);

  useEffect(() => {
    const changed = () => { if (authStateRef.current === "authenticated") scheduleServerPush(); };
    window.addEventListener(BETCLIC_CHANGED_EVENT, changed);
    return () => window.removeEventListener(BETCLIC_CHANGED_EVENT, changed);
  }, [scheduleServerPush]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    safeStorageSetItem(window.localStorage, SLIP_KEY, JSON.stringify(slip));
    if (!slipMountRef.current) {
      slipMountRef.current = true;
      return;
    }
    if (suppressSlipSyncRef.current) {
      suppressSlipSyncRef.current = false;
      return;
    }
    safeStorageSetItem(window.localStorage, SLIP_UPDATED_AT_KEY, new Date().toISOString());
    if (authStateRef.current === "authenticated") scheduleServerPush();
  }, [slip, scheduleServerPush]);
  const stakeMountRef = useRef(false);
  const suppressStakeSyncRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    safeStorageSetItem(window.localStorage, STAKE_KEY, String(stake));
    if (!stakeMountRef.current) {
      stakeMountRef.current = true;
      return;
    }
    if (suppressStakeSyncRef.current) {
      suppressStakeSyncRef.current = false;
      return;
    }
    safeStorageSetItem(window.localStorage, STAKE_UPDATED_AT_KEY, new Date().toISOString());
    if (authStateRef.current === "authenticated") scheduleServerPush();
  }, [stake, scheduleServerPush]);
  const [forecastRecords, setForecastRecords] = useState<ForecastRecord[]>(() =>
    typeof window === "undefined" ? [] : readForecasts()
  );
  const [liveForecastRecords, setLiveForecastRecords] = useState<LiveForecastSnapshot[]>(() =>
    typeof window === "undefined" ? [] : loadLiveLedger(window.localStorage)
  );
  const [agentAuditRecords, setAgentAuditRecords] = useState<DailyAgentPredictionRecord[]>(() =>
    typeof window === "undefined" ? [] : loadAgentAuditLedger(window.localStorage)
  );
  const forecastRecordsRef = useRef(forecastRecords);
  forecastRecordsRef.current = forecastRecords;
  const liveForecastRecordsRef = useRef(liveForecastRecords);
  liveForecastRecordsRef.current = liveForecastRecords;
  const agentAuditRecordsRef = useRef(agentAuditRecords);
  agentAuditRecordsRef.current = agentAuditRecords;
  const [agentLearningState, setAgentLearningState] = useState<AgentLearningState>(() =>
    typeof window === "undefined"
      ? recomputeAgentLearningState([], [])
      : loadAgentLearningState(window.localStorage)
  );
  const agentLearningStateRef = useRef(agentLearningState);
  agentLearningStateRef.current = agentLearningState;
  const degradedLiveCategoriesKey = useMemo(
    () => summarizeLiveLedger(liveForecastRecords).degradedCategories.join("|"),
    [liveForecastRecords]
  );
  const degradedLiveCategories = useMemo(
    () => (degradedLiveCategoriesKey ? degradedLiveCategoriesKey.split("|") : []),
    [degradedLiveCategoriesKey]
  );
  /** AAAA-MM-DD para a distância a hoje. */
  const offsetOf = (day: string) => clampOffset(dayOffset(day.replace(/-/g, ""), footballDateKey(0)));
  const handleCloseSlipDrawer = useCallback(() => setSlipDrawerOpen(false), []);
  const handleCloseInspectedMatch = useCallback(() => setInspectedMatchId(null), []);
  const handleCloseCommandPalette = useCallback(() => setCommandPaletteOpen(false), []);

  const requestSequence = useRef(0);
  const boardDateOffsetRef = useRef<number | null>(null);
  const liveMatchesRef = useRef<MatchView[]>([]);
  /** Quando cada jogo foi atualizado pelo acompanhamento ao vivo. */
  const liveAtRef = useRef<Record<string, number>>({});
  // O último estado de cada jogo e o último quadro de cada dia: ao trocar de dia, uma cópia mais velha não faz o relógio andar para trás.
  const freshestRef = useRef(new Map<string, MatchView>());
  const newestRef = useRef(new Map<string, Board>());
  const upToDate = (loaded: Board): Board => {
    const day = footballDateKey(dateOffset), seen = newestRef.current.get(day);
    const newest = seen && loaded.matches.length <= seen.matches.length && Date.parse(loaded.generatedAt) < Date.parse(seen.generatedAt) ? seen : loaded;
    newestRef.current.set(day, newest);
    return { ...newest, matches: keepFresher(newest.matches, [...freshestRef.current.values()], liveAtRef.current, Date.parse(newest.generatedAt)) };
  };
  const lastPreAuditSigRef = useRef("");
  const lastCompletedLedgerSigRef = useRef("");
  const lastAutoSettleSigRef = useRef("");
  const bootstrapInFlightRef = useRef(false);
  const bootstrappedOffsetsRef = useRef<Set<number>>(new Set());
  const partialRetryAtRef = useRef<Record<number, number>>({});
  const autoEnrichedKeysRef = useRef<Set<string>>(new Set());
  const imminentLineupRefreshRef = useRef<Record<string, number>>({});
  useCopia(authState === "authenticated");
  const { alerts: scoreAlerts, watchGames, closeAlert } = useAvisos(slip, authState === "authenticated");
  const [highlightedTeams, setHighlightedTeams] = useState<Record<string, string>>({});
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [historyCount, setHistoryCount] = useState<number>(() =>
    typeof window === "undefined" ? 0 : loadHistoricalResults(window.localStorage).length
  );
  const [historyBootstrapping, setHistoryBootstrapping] = useState(false);
  const [historyDetailSyncing, setHistoryDetailSyncing] = useState(false);
  const [historyDetailStatus, setHistoryDetailStatus] = useState("");
  const [agentContexts, setAgentContexts] = useState<Record<string, MatchAgentContext | null>>({});
  const agentContextsRef = useRef<Record<string, MatchAgentContext | null>>({});
  agentContextsRef.current = agentContexts;
  const [agentLoadingIds, setAgentLoadingIds] = useState<Record<string, boolean>>({});
  const [agentBatchBusy, setAgentBatchBusy] = useState(false);
  const [liveDetails, setLiveDetails] = useState<Record<string, MatchDetail>>({});
  const liveDetailsRef = useRef<Record<string, MatchDetail>>({});
  liveDetailsRef.current = liveDetails;
  const liveDetailsFetchedAtRef = useRef<Record<string, number>>({});
  const liveTelemetryRingRef = useRef<Record<string, LiveTelemetrySnapshot[]>>({});
  const [livePrevTelemetry, setLivePrevTelemetry] = useState<Record<string, LiveTelemetrySnapshot>>({});
  const [inspectedMatchId, setInspectedMatchId] = useState<string | null>(null);
  const [closingLines, setClosingLines] = useState<Record<string, ClosingLineItem>>({});
  const closingLinesRef = useRef(closingLines);
  closingLinesRef.current = closingLines;
  const lastClosingTrackSigRef = useRef("");
  const freeHistoryLeaguesRef = useRef(new Set<string>());

  useEffect(() => {
    // Os agentes que a medição mandou retirar deixam de votar.
    void Promise.all([fetchEvidenceSummary(), fetchLearning()]).then(([summary, learning]) => {
      const retired = summary?.agentes.filter((a) => a.veredito === "retirado").map((a) => a.id) ?? [];
      if (!retired.length && !learning?.jogos) return;
      setRetiredAgents(retired);
      setLearned(learning);
      // Jogos já analisados voltam a ser avaliados com o que se aprendeu.
      setBoard((current) => current && { ...current, matches: current.matches.map((m) => ({ ...m })) });
    });
  }, []);

  useEffect(() => {
    let active = true;
    // Com rede fraca ou sem rede, quem já tinha entrado neste aparelho vê o que cá está guardado. A resposta do servidor manda assim que chegar.
    const known = lastSession(window.localStorage), enter = () => {
      if (!active || !known) return;
      if (applyRole(known, window.localStorage)) return window.location.reload();
      setAuthState((state) => (state === "checking" ? "authenticated" : state));
    };
    const slow = window.setTimeout(enter, 2500);
    void fetch("/api/auth/session", { cache: "no-store" }).then(async (response) => {
      window.clearTimeout(slow);
      const data = await response.json().catch(() => ({}));
      if (!active) return;
      setAuthEnabled(data.authEnabled !== false);
      const role = data.role === "user" ? "user" : "admin", inside = response.ok && data.authenticated === true;
      setControls(data.controlos);
      if (inside || response.ok || response.status === 401) rememberSession(window.localStorage, inside ? role : null);
      if (inside && applyRole(role, window.localStorage)) return window.location.reload();
      setAuthState(inside ? "authenticated" : response.status === 503 ? "unconfigured" : "locked");
    }).catch(() => { window.clearTimeout(slow); if (!active) return; if (known) enter(); else setAuthState("unconfigured"); });
    return () => { active = false; };
  }, []);

  // O administrador pode terminar esta sessão ou mudar o que se vê: confirma-se ao voltar à app e de 5 em 5 minutos.
  useEffect(() => {
    if (authState !== "authenticated" || !authEnabled) return;
    let last = Date.now();
    const look = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
      last = Date.now();
      const response = await fetch("/api/auth/session", { cache: "no-store" }).catch(() => null);
      const data = response?.ok ? await response.json().catch(() => null) : null;
      if (!data) return;
      if (data.authenticated === false) { rememberSession(window.localStorage, null); setControls(data.controlos); setLockNote("A tua sessão acabou. Entra outra vez."); setAuthState("locked"); return; }
      setControls(data.controlos);
    };
    const timer = window.setInterval(() => void look(), 5 * 60_000), back = () => void look();
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", back); };
  }, [authState, authEnabled]);

  const syncFailure = syncStatus === "error" ? getSyncFailure() : null;

  const signOut = async () => {
    try {
      // A resposta diz o que a página de entrada mostra, como o link para criar conta.
      const response = await fetch("/api/auth/logout", { method: "POST" });
      setControls(((await response.json().catch(() => null)) as { controlos?: unknown } | null)?.controlos);
    } finally {
      rememberSession(window.localStorage, null);
      setLockNote("");
      setAuthState("locked");
    }
  };

  useEffect(() => {
    if (typeof window === "undefined" || authState !== "authenticated") return;
    let active = true;
    let hydrateInFlight = false;
    let lastHydratedAt = 0;

    const runHydration = (pushAfter: boolean) => {
      if (!active || hydrateInFlight) return;
      if (!pushAfter && isSyncPaused()) return;
      if (!pushAfter && syncTimerRef.current !== null) return;
      hydrateInFlight = true;
      lastHydratedAt = Date.now();

      void hydrateFromServer(window.localStorage, { pushAfter })
        .then((res) => {
          if (!active) return;
          setSyncStatus(res.synced ? "synced" : "error");
          if (
            res.forecastRecords.length &&
            JSON.stringify(res.forecastRecords) !== JSON.stringify(forecastRecordsRef.current)
          ) {
            forecastRecordsRef.current = res.forecastRecords;
            setForecastRecords(res.forecastRecords);
          }
          if (
            res.liveForecastRecords.length &&
            JSON.stringify(res.liveForecastRecords) !== JSON.stringify(liveForecastRecordsRef.current)
          ) {
            liveForecastRecordsRef.current = res.liveForecastRecords;
            setLiveForecastRecords(res.liveForecastRecords);
          }
          if (
            res.agentAuditRecords.length &&
            JSON.stringify(res.agentAuditRecords) !== JSON.stringify(agentAuditRecordsRef.current)
          ) {
            agentAuditRecordsRef.current = res.agentAuditRecords;
            setAgentAuditRecords(res.agentAuditRecords);
            const recomputed = recomputeAgentLearningState(
              res.agentAuditRecords,
              res.forecastRecords,
              window.localStorage
            );
            saveAgentLearningState(window.localStorage, recomputed);
            agentLearningStateRef.current = recomputed;
            setAgentLearningState(recomputed);
          } else if (
            res.agentLearningState.settledCount > 0 &&
            res.agentLearningState.updatedAt !== agentLearningStateRef.current.updatedAt
          ) {
            agentLearningStateRef.current = res.agentLearningState;
            setAgentLearningState(res.agentLearningState);
          }
          const nextSlip = readSlip();
          if (JSON.stringify(nextSlip) !== JSON.stringify(slipRef.current)) {
            suppressSlipSyncRef.current = true;
            setSlip(nextSlip);
          }
          const nextStake = readStake();
          if (nextStake !== stakeRef.current) {
            suppressStakeSyncRef.current = true;
            setStake(nextStake);
          }
          const nextHistoryCount = loadHistoricalResults(window.localStorage).length;
          setHistoryCount((prev) => (prev === nextHistoryCount ? prev : nextHistoryCount));
          window.dispatchEvent(new CustomEvent("marb0ro:hydrated"));
        })
        .finally(() => {
          hydrateInFlight = false;
        });

      void fetchClosingLinesMap().then((map) => {
        if (!active || !Object.keys(map).length) return;
        if (JSON.stringify(map) !== JSON.stringify(closingLinesRef.current)) {
          closingLinesRef.current = map;
          setClosingLines(map);
        }
        const updated = applyClosingLinesToLedgers(window.localStorage, map);
        if (updated > 0) {
          window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
          scheduleServerPush();
        }
      });
    };

    runHydration(true);

    const onBusUpdate = () => scheduleServerPush();
    const onFocusOrVisible = () => {
      if (document.hidden) return;
      if (Date.now() - lastHydratedAt < 5_000) return;
      runHydration(false);
    };
    const onOnline = () => runHydration(true);
    const onStorageChange = (event: StorageEvent) => {
      if (!event.key || !event.key.startsWith("marb0ro-bets:")) return;
      if (event.key === SLIP_KEY) {
        const nextSlip = readSlip();
        if (JSON.stringify(nextSlip) !== JSON.stringify(slipRef.current)) {
          suppressSlipSyncRef.current = true;
          setSlip(nextSlip);
        }
      } else if (event.key === STAKE_KEY) {
        const nextStake = readStake();
        if (nextStake !== stakeRef.current) {
          suppressStakeSyncRef.current = true;
          setStake(nextStake);
        }
      } else if (event.key === "marb0ro-bets:historical-results:v1") {
        const nextCount = loadHistoricalResults(window.localStorage).length;
        setHistoryCount((prev) => (prev === nextCount ? prev : nextCount));
      }
      window.dispatchEvent(new CustomEvent("marb0ro:hydrated"));
    };
    const bgTimer = window.setInterval(() => {
      if (document.hidden) return;
      runHydration(false);
    }, 90_000);

    const unsubscribeCrossTab = subscribeCrossTabSync(() => {
      runHydration(false);
    });
    window.addEventListener("marb0ro:state-updated", onBusUpdate);
    window.addEventListener("focus", onFocusOrVisible);
    window.addEventListener("online", onOnline);
    window.addEventListener("storage", onStorageChange);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      active = false;
      unsubscribeCrossTab();
      window.removeEventListener("marb0ro:state-updated", onBusUpdate);
      window.removeEventListener("focus", onFocusOrVisible);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("storage", onStorageChange);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      window.clearInterval(bgTimer);
      if (syncTimerRef.current) {
        window.clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
    };
  }, [authState, scheduleServerPush]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = Boolean(
        target?.closest('input,textarea,select,[contenteditable="true"]')
      );
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }
      if (event.key === "Escape") {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
          return;
        }
        if (prefsOpen) {
          setPrefsOpen(false);
          return;
        }
        if (inspectedMatchId) {
          setInspectedMatchId(null);
          return;
        }
        if (slipDrawerOpen) {
          setSlipDrawerOpen(false);
          return;
        }
        if (query) {
          setQuery("");
          return;
        }
        if (mobileNavOpen) setMobileNavOpen(false);
        return;
      }
      if (event.key === "/" && !editing) {
        event.preventDefault();
        setCommandPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [query, mobileNavOpen, slipDrawerOpen, inspectedMatchId, commandPaletteOpen, prefsOpen]);

  const refresh = async (force = false, silent = false) => {
    const sequence = ++requestSequence.current;
    const requestedOffset = dateOffset;
    if (!silent) {
      force ? setRefreshing(true) : setLoading(true);
    } else if (force) {
      setRefreshing(true);
    }
    setError("");
    if (!force && !silent && boardDateOffsetRef.current !== requestedOffset) {
      const kept = storedBoard(requestedOffset);
      if (kept) { boardDateOffsetRef.current = requestedOffset; setBoard(upToDate(kept)); setLoading(false); }
    }
    try {
      const loaded = await loadBoard(requestedOffset, force);
      if (sequence !== requestSequence.current) return;
      const data = loaded.matches.length ? upToDate(loaded) : loaded;
      let preservedExisting = false;
      const show = (update: (existing: Board | null) => Board) => (silent ? startTransition(() => setBoard(update)) : setBoard(update));
      show((existing) => {
        const sameDay = existing && boardDateOffsetRef.current === requestedOffset;
        if (
          existing &&
          sameDay &&
          existing.matches.length > 0 &&
          (data.feedStatus === "unavailable" ||
            data.feedStatus === "partial" ||
            data.failedLeagues.length > 0)
        ) {
          const merged = mergeBoardWithFallback(data, existing);
          if (merged.matches.length > data.matches.length) {
            preservedExisting = true;
          }
          return { ...merged, matches: keepSame(merged.matches, existing.matches) };
        }
        boardDateOffsetRef.current = requestedOffset;
        return existing && sameDay ? { ...data, matches: keepSame(data.matches, existing.matches) } : data;
      });
      if (preservedExisting && data.matches.length === 0) {
        setError("ESPN temporariamente indisponível — a manter os últimos jogos reais carregados.");
      } else if (data.feedStatus === "unavailable" && data.matches.length === 0) {
        setError("Não foi possível contactar a ESPN neste momento.");
      }
    } catch {
      if (sequence === requestSequence.current) {
        setError("Não foi possível contactar a ESPN neste momento.");
      }
    } finally {
      if (sequence === requestSequence.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    void refresh(false, false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh(false, true);
    }, 60_000);
    const handleVisibilityChange = () => {
      if (!document.hidden) void refresh(false, true);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [dateOffset]);

  useEffect(() => {
    if (
      !board ||
      loading ||
      refreshing ||
      board.feedStatus !== "partial" ||
      board.failedLeagues.length === 0
    ) {
      return;
    }
    const now = Date.now();
    const lastAttempt = partialRetryAtRef.current[dateOffset] ?? 0;
    if (now - lastAttempt < 45_000) return;
    partialRetryAtRef.current[dateOffset] = now;
    const timer = window.setTimeout(() => {
      void refresh(true, true);
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [board?.feedStatus, board?.failedLeagues.length, dateOffset, loading, refreshing]);

  const matches = useMemo(() => {
    const list = board?.matches ?? [];
    rememberMatches(list);
    return list;
  }, [board?.matches]);
  // Ao mudar de dia, os jogos do dia anterior não ficam à vista por baixo da data nova.
  const boardIsCurrent = boardDateOffsetRef.current === dateOffset;
  const dayMatches = useMemo(() => (boardIsCurrent ? matches : []), [boardIsCurrent, matches]);

  // A página Hoje mostra sempre o dia de hoje; os outros dias veem-se em Jogos.
  useEffect(() => {
    if (page === "Visão geral" && dateOffset !== 0) setDateOffset(0);
  }, [page, dateOffset]);

  // Jogos de hoje para a barra do topo, também enquanto se consulta outro dia.
  const [todayMatches, setTodayMatches] = useState<MatchView[]>([]);
  useEffect(() => {
    if (boardDateOffsetRef.current === 0 && matches.length) setTodayMatches(matches);
  }, [matches]);
  useEffect(() => setFeedTime(board?.generatedAt), [board?.generatedAt]);
  useEffect(() => applyContrast(loadPrefs().contrast), []);
  useEffect(() => {
    rememberOdds(window.localStorage, matches);
  }, [matches]);
  useEffect(() => {
    const check = () => watchGames(todayMatches.map(watchMatch));
    check();
    const timer = window.setInterval(check, 60_000);
    return () => window.clearInterval(timer);
  }, [todayMatches, watchGames]);
  // Endereço partilhado, atalho do ícone ou toque num aviso: abre o jogo ou a página, já com a sessão iniciada.
  const openUrl = (url: string) => {
    const search = url.slice(Math.max(0, url.indexOf("?"))), wanted = gameFromUrl(search, footballDateKey(0)), target = pageFromUrl(search);
    if (wanted) openGameOnDay(wanted.offset, wanted.id); else if (target) setPage(target);
  };
  useEffect(() => {
    if (authState !== "authenticated") return;
    if (window.location.search) {
      openUrl(window.location.search);
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }
    const fromPage = (event: Event) => openUrl(String((event as CustomEvent<string>).detail));
    const fromWorker = (event: MessageEvent) => { if (event.data?.tipo === "abrir" && typeof event.data.url === "string") openUrl(event.data.url); };
    window.addEventListener(OPEN_EVENT, fromPage);
    navigator.serviceWorker?.addEventListener("message", fromWorker);
    return () => { window.removeEventListener(OPEN_EVENT, fromPage); navigator.serviceWorker?.removeEventListener("message", fromWorker); };
  }, [authState]);
  useEffect(() => {
    if (dateOffset === 0) return;
    let active = true;
    const load = () => {
      if (document.hidden) return;
      void loadBoard(0).then((data) => { if (active && data.matches.length) { rememberMatches(data.matches); setTodayMatches(data.matches); } }).catch(() => undefined);
    };
    load();
    const timer = window.setInterval(load, 120_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [dateOffset]);
  useEffect(() => {
    liveMatchesRef.current = matches;
  }, [matches]);

  useEffect(() => {
    if (typeof window === "undefined" || !matches.length) return;
    runClosingCaptureTick(window.localStorage, matches, { minutesBeforeKickoff: 20 });
  }, [matches]);

  useEffect(() => {
    let inFlight = false;
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      const now = Date.now();
      const current = liveMatchesRef.current.filter((match) => needsLive(match, now));
      if (!current.length || inFlight) return;
      inFlight = true;
      try {
        const updates = await refreshLiveMatches(current);
        if (!updates.length) return;
        const at = Date.now();
        for (const match of updates) { liveAtRef.current[match.id] = at; freshestRef.current.set(match.id, match); }
        const currentById = new Map(current.map((match) => [match.id, match]));
        watchGames(updates.map(watchMatch));
        for (const fresh of updates) {
          const old = currentById.get(fresh.id);
          if (
            !old ||
            old.phase !== "in" ||
            old.homeScore === null ||
            old.awayScore === null ||
            fresh.homeScore === null ||
            fresh.awayScore === null
          ) {
            continue;
          }
          const homeDelta = fresh.homeScore - old.homeScore;
          const awayDelta = fresh.awayScore - old.awayScore;
          if (homeDelta <= 0 && awayDelta <= 0) continue;
          const team = homeDelta > 0 ? fresh.home : fresh.away;
          setHighlightedTeams((items) => ({ ...items, [fresh.id]: team }));
          window.setTimeout(
            () =>
              setHighlightedTeams((items) => {
                if (items[fresh.id] !== team) return items;
                const next = { ...items };
                delete next[fresh.id];
                return next;
              }),
            20000
          );
        }
        startTransition(() => setBoard((existing) => {
          if (!existing) return existing;
          const byId = new Map(updates.map((match) => [match.id, match]));
          return {
            ...existing,
            matches: keepSame(existing.matches.map((old) => byId.get(old.id) ?? old), existing.matches),
            generatedAt: new Date().toISOString(),
            fromCache: false,
          };
        }));
      } catch {
        // Polling failure does not interrupt the next interval.
      } finally {
        inFlight = false;
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const syncLiveDetails = async (force = false) => {
      if (document.hidden) return;
      const liveList = liveMatchesRef.current.filter((m) => m.phase === "in");
      if (!liveList.length) return;
      const now = Date.now();
      const due = liveList.filter(
        (m) => force || now - (liveDetailsFetchedAtRef.current[m.id] ?? 0) >= 24_000
      );
      if (!due.length) return;
      for (const m of due) liveDetailsFetchedAtRef.current[m.id] = now;

      const fetched: Array<readonly [MatchView, MatchDetail]> = [];
      for (let i = 0; i < due.length; i += 8) {
        if (cancelled) return;
        const chunk = due.slice(i, i + 8);
        const batch = await Promise.all(
          chunk.map(async (m) => [m, await loadMatchDetails(m.leagueId, m.id, "in")] as const)
        );
        fetched.push(...batch);
      }
      if (cancelled) return;

      const previous: Record<string, LiveTelemetrySnapshot> = {}, news: Record<string, MatchDetail> = {};
      for (const [matchItem, det] of fetched) {
        if (det.status !== "unavailable" || !liveDetailsRef.current[matchItem.id]) news[matchItem.id] = det;
        const min = parseLiveMinute(matchItem.detail);
        const snap = min !== null && det.status !== "unavailable" ? extractLiveTelemetrySnapshot(det, min) : null;
        if (min === null || !snap) continue;
        const ring = [...(liveTelemetryRingRef.current[matchItem.id] ?? []).filter((s) => s.minute !== min), snap]
          .sort((a, b) => a.minute - b.minute)
          .slice(-14);
        liveTelemetryRingRef.current[matchItem.id] = ring;
        const [before] = ring
          .filter((s) => min - s.minute >= 5 && min - s.minute <= 20)
          .sort((a, b) => Math.abs(min - a.minute - 12) - Math.abs(min - b.minute - 12));
        if (before) previous[matchItem.id] = before;
      }
      // As duas coisas juntas: cada cartão desenha-se uma vez, e nunca à frente de um toque.
      startTransition(() => {
        if (Object.keys(news).length) setLiveDetails((prev) => ({ ...prev, ...news }));
        if (Object.keys(previous).length) setLivePrevTelemetry((prev) => ({ ...prev, ...previous }));
      });
    };

    void syncLiveDetails(false);
    const timer = window.setInterval(() => void syncLiveDetails(true), 28_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [matches.length]);

  const wantsOpportunities = page === "Scanner e simulador" || (page === "Visão geral" && isAdmin());
  const opportunities = useMemo(() => (wantsOpportunities ? buildValueRows(matches) : []), [wantsOpportunities, matches]);

  const applyLocalHistoryToCurrentBoard = () => {
    if (typeof window === "undefined") return;
    const latestHistory = loadHistoricalResults(window.localStorage);
    setHistoryCount(latestHistory.length);
    setBoard((existing) => {
      if (!existing) return existing;
      let changed = false;
      const nextMatches = existing.matches.map((item) => {
        const updated = applyHistoricalStrengthToMatch(item, latestHistory);
        const same =
          updated.modelSource === item.modelSource &&
          updated.historicalMatches === item.historicalMatches &&
          updated.historicalHomeMatches === item.historicalHomeMatches &&
          updated.historicalAwayMatches === item.historicalAwayMatches &&
          updated.homeXg === item.homeXg &&
          updated.awayXg === item.awayXg &&
          updated.modelRaw.home === item.modelRaw.home &&
          updated.modelRaw.draw === item.modelRaw.draw &&
          updated.modelRaw.away === item.modelRaw.away;
        if (same) return item;
        changed = true;
        return updated;
      });
      return changed ? { ...existing, matches: nextMatches } : existing;
    });
  };

  const runHistoryBootstrap = async (force = false) => {
    if (typeof window === "undefined" || bootstrapInFlightRef.current || !matches.length) return;
    bootstrapInFlightRef.current = true;
    setHistoryBootstrapping(true);
    try {
      // Primeiro o histórico gratuito já recolhido: um pedido por liga em vez de um por dia.
      const have = new Map<string, number>();
      for (const row of loadHistoricalResults(window.localStorage)) have.set(row.leagueId, (have.get(row.leagueId) ?? 0) + 1);
      const wanted = [...new Set(matches.filter((m) => m.phase !== "post").map((m) => m.leagueId))]
        .filter((id) => (COLLECTED_LEAGUE_IDS.includes(id) || OPEN_LEAGUE_IDS.has(id)) && (force || (have.get(id) ?? 0) < 150) && !freeHistoryLeaguesRef.current.has(id))
        .slice(0, 20);
      const collected = await Promise.all(wanted.map(async (id) => ({ id, rows: await fetchLeagueHistory(id) })));
      const rows = collected.flatMap((item) => item.rows);
      if (rows.length > 0) {
        for (const item of collected) if (item.rows.length) freeHistoryLeaguesRef.current.add(item.id);
        const merged = mergeHistoricalResults(window.localStorage, rows.map((row) => ({ ...row, source: COLLECTED_SOURCE })));
        setHistoryCount(merged.total);
        if (merged.imported > 0) applyLocalHistoryToCurrentBoard();
      }
      const { bootstrapActiveLeaguesHistory } = await import("./lib/historical-sync");
      const report = await bootstrapActiveLeaguesHistory(window.localStorage, matches.filter((m) => !OPEN_LEAGUE_IDS.has(m.leagueId) && !COLLECTED_LEAGUE_IDS.includes(m.leagueId)), {
        daysBack: force ? 28 : 21,
        targetMinMatches: 25,
        maxLeaguesPerRun: force ? 8 : 4,
        force,
      });
      setHistoryCount(report.total);
      if (report.imported > 0) {
        applyLocalHistoryToCurrentBoard();
      }
    } catch {
      // Background history sync is non-blocking; existing form model remains valid.
    } finally {
      bootstrapInFlightRef.current = false;
      setHistoryBootstrapping(false);
    }
  };

  const runHistoricalStatisticsSync = async () => {
    if (typeof window === "undefined" || historyDetailSyncing || bootstrapInFlightRef.current || historyBootstrapping || !matches.length) return;
    setHistoryDetailSyncing(true);
    setHistoryDetailStatus("");
    try {
      const { syncEspnHistoricalMatchStatistics } = await import("./lib/historical-sync");
      const leagueCounts = new Map<string, number>();
      for (const match of matches) {
        if (match.leagueId) leagueCounts.set(match.leagueId, (leagueCounts.get(match.leagueId) ?? 0) + 1);
      }
      const leagues = [...leagueCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([leagueId]) => leagueId);
      const endDate = new Date().toISOString().slice(0, 10);
      const startDate = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
      let checked = 0;
      let enriched = 0;
      for (const leagueId of leagues) {
        const report = await syncEspnHistoricalMatchStatistics(
          window.localStorage,
          leagueId,
          startDate,
          endDate,
          { maxMatches: 25 }
        );
        checked += report.checkedMatches;
        enriched += report.enrichedMatches;
      }
      setHistoryCount(loadHistoricalResults(window.localStorage).length);
      applyLocalHistoryToCurrentBoard();
      if (enriched > 0) {
        window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      }
      setHistoryDetailStatus(
        enriched > 0
          ? `${enriched} jogo(s) enriquecido(s) com cantos, remates enquadrados e cartões (${checked} verificados).`
          : `Foram verificados ${checked} jogo(s); a ESPN não forneceu novos pares completos de cantos/remates/cartões.`
      );
    } catch {
      setHistoryDetailStatus("Não foi possível sincronizar as estatísticas detalhadas.");
    } finally {
      setHistoryDetailSyncing(false);
    }
  };

  const enrichSingleMatch = async (match: MatchView) => {
    setAgentLoadingIds((prev) => ({ ...prev, [match.id]: true }));
    try {
      const { loadMatchAgentContext } = await import("./lib/agent-engine");
      const ctx = await loadMatchAgentContext(match.leagueId, match.id);
      setAgentContexts((prev) => ({ ...prev, [match.id]: ctx }));
    } finally {
      setAgentLoadingIds((prev) => ({ ...prev, [match.id]: false }));
    }
  };

  const loadContextsInBatches = async (list: MatchView[]) => {
    const { loadMatchAgentContext } = await import("./lib/agent-engine");
    const found: Record<string, MatchAgentContext | null> = {};
    for (let i = 0; i < list.length; i += 4) {
      const results = await Promise.all(list.slice(i, i + 4).map(async (m) => [m.id, await loadMatchAgentContext(m.leagueId, m.id)] as const));
      for (const [id, ctx] of results) found[id] = ctx;
      if (i + 4 < list.length) await new Promise((resolve) => window.setTimeout(resolve, 120));
    }
    startTransition(() => setAgentContexts((prev) => ({ ...prev, ...found })));
  };

  const enrichTopMatches = async (force = false) => {
    const candidates = matches
      .filter((m) => m.phase === "pre" && (force || agentContexts[m.id] === undefined))
      .sort(
        (a, b) =>
          (b.odds ? 2 : 0) +
          (b.modelSource === "historical-strength" ? 1 : 0) -
          ((a.odds ? 2 : 0) + (a.modelSource === "historical-strength" ? 1 : 0))
      )
      .slice(0, 14);
    if (!candidates.length) return;
    setAgentBatchBusy(true);
    try {
      await loadContextsInBatches(candidates);
    } finally {
      setAgentBatchBusy(false);
    }
  };

  // Auto-ingest verified finished matches from the loaded board into the local historical ledger,
  // lazily bootstrap active pre-match leagues that lack >=25 local historical results,
  // and enrich top pre-match games with ESPN Summary context once per board date.
  useEffect(() => {
    if (typeof window === "undefined" || !matches.length) return;
    const stored = loadHistoricalResults(window.localStorage);
    const valid = removeUnplayedResults(stored, matches);
    if (valid.length < stored.length) {
      saveHistoricalResults(window.localStorage, valid);
      setHistoryCount(valid.length);
    }
    const completed = collectCompletedMatchesForLedger(matches);
    if (completed.length > 0) {
      const completedSig = completed
        .map((r) => `${r.leagueId}:${r.kickoff}:${r.home}:${r.away}:${r.homeGoals}-${r.awayGoals}`)
        .join("|");
      if (completedSig !== lastCompletedLedgerSigRef.current) {
        lastCompletedLedgerSigRef.current = completedSig;
        const report = mergeHistoricalResults(window.localStorage, completed);
        setHistoryCount(report.total);
        if (report.imported > 0 && report.persisted !== false) {
          applyLocalHistoryToCurrentBoard();
          if (authStateRef.current === "authenticated") scheduleServerPush();
        }
      }
    }
    if (!bootstrappedOffsetsRef.current.has(dateOffset) && matches.some((m) => m.phase === "pre")) {
      bootstrappedOffsetsRef.current.add(dateOffset);
      window.setTimeout(() => {
        void runHistoryBootstrap(false);
      }, 1800);
    }
    const liveList = matches.filter((m) => m.phase === "in");
    const preCandidates = matches
      .filter((m) => m.phase === "pre")
      .sort(
        (a, b) =>
          (b.odds ? 2 : 0) +
          (b.modelSource === "historical-strength" ? 1 : 0) -
          ((a.odds ? 2 : 0) + (a.modelSource === "historical-strength" ? 1 : 0))
      );
    const nowMs = Date.now();
    const contextCandidates = [...liveList, ...preCandidates]
      .slice(0, 22)
      .filter((m) => {
        if (!autoEnrichedKeysRef.current.has(m.id)) return true;
        if (m.phase !== "pre") return false;
        const kickMs = Date.parse(m.kickoff);
        const isImminent = Number.isFinite(kickMs) && kickMs - nowMs <= 75 * 60_000 && kickMs - nowMs >= -15 * 60_000;
        if (!isImminent) return false;
        const hasLineups = Boolean(agentContextsRef.current[m.id]?.lineups);
        if (hasLineups) return false;
        return nowMs - (imminentLineupRefreshRef.current[m.id] ?? 0) >= 65_000;
      });
    if (contextCandidates.length > 0) {
      for (const m of contextCandidates) {
        autoEnrichedKeysRef.current.add(m.id);
        imminentLineupRefreshRef.current[m.id] = nowMs;
      }
      void loadContextsInBatches(contextCandidates);
    }
    if (authState === "authenticated") {
      const closingTrackSig = matches
        .map(
          (m) =>
            `${m.id}:${m.phase}:${m.odds?.home ?? ""}:${m.odds?.draw ?? ""}:${m.odds?.away ?? ""}`
        )
        .join("|");
      if (closingTrackSig !== lastClosingTrackSigRef.current) {
        lastClosingTrackSigRef.current = closingTrackSig;
        void trackBoardClosingLines(matches)
          .then(() => fetchClosingLinesMap())
          .then((map) => {
            if (!Object.keys(map).length) return;
            if (JSON.stringify(map) !== JSON.stringify(closingLinesRef.current)) {
              closingLinesRef.current = map;
              setClosingLines(map);
            }
            const updated = applyClosingLinesToLedgers(window.localStorage, map);
            if (updated > 0) {
              window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
            }
          });
      }
    }
    const historicalResults = loadHistoricalResults(window.localStorage);
    const pendingTips = loadTipJournal(window.localStorage).filter(
      (t) => !t.outcome || t.outcome === "pending"
    );
    const resolvedForPendingTips =
      historicalResults.length && pendingTips.length
        ? resolveFinishedMatchesWithHistory(
            matches,
            historicalResults,
            pendingTips.map((t) => ({
              matchId: t.matchId,
              league: t.league,
              match: t.match,
              kickoff: t.kickoff,
            }))
          )
        : matches;
    const settleMatches = resolvedForPendingTips.filter((m) => m.phase === "post");
    const needPostDetails = pendingTips.length
      ? settleMatches.filter(
          (m) =>
            Boolean(m.leagueId) &&
            pendingTips.some(
              (t) =>
                t.matchId === m.id &&
                /^(Cantos|Casa Cantos|Fora Cantos|Remates|Casa Rem\.|Fora Rem\.|Casa Remates|Fora Remates|Cart[õo]es|Casa Cart[õo]es|Fora Cart[õo]es|Jogador a marcar(?::|$))/i.test(
                  t.market.trim()
                )
            ) &&
            (!liveDetailsRef.current[m.id] || liveDetailsRef.current[m.id].status === "unavailable")
        )
      : [];

    const settleSig = `${authState}::${settleMatches
      .map((m) => `${m.id}:${m.homeScore ?? ""}-${m.awayScore ?? ""}`)
      .join("|")}::${pendingTips.map((t) => t.id).join(",")}`;
    if (pendingTips.length > 0 && settleMatches.length > 0 && settleSig !== lastAutoSettleSigRef.current) {
      lastAutoSettleSigRef.current = settleSig;
      void (async () => {
        let mergedDetails = liveDetailsRef.current;
        if (needPostDetails.length > 0) {
          const fetchedDetails = await Promise.all(
            needPostDetails
              .slice(0, 8)
              .map(async (m) => [m.id, await loadMatchDetails(m.leagueId, m.id, "post")] as const)
          );
          const added: Record<string, MatchDetail> = {};
          for (const [id, det] of fetchedDetails) {
            if (det.status !== "unavailable") added[id] = det;
          }
          if (Object.keys(added).length > 0) {
            mergedDetails = { ...liveDetailsRef.current, ...added };
            liveDetailsRef.current = mergedDetails;
            setLiveDetails((prev) => ({ ...prev, ...added }));
          }
        }
        const settledReport = await autoSettleTipsFromMatchesOnServer(
          window.localStorage,
          matches,
          historicalResults,
          mergedDetails
        );
        if (settledReport.settled > 0) {
          window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
        }
      })();
    }
  }, [matches, authState]);

  // As apostas de outras modalidades não estão na lista de futebol: procuram-se à parte.
  useEffect(() => {
    if (authState !== "authenticated") return;
    let turns = 0;
    const run = async () => {
      const waiting = loadTipJournal(window.localStorage).filter((t) => (!t.outcome || t.outcome === "pending") && Date.parse(t.kickoff) < Date.now() - 80 * 60_000);
      // Um jogo adiado há dias não precisa de uma pergunta por minuto.
      if (!waiting.length || document.hidden || (turns++ % 10 !== 0 && !waiting.some((t) => Date.parse(t.kickoff) > Date.now() - 86_400_000))) return;
      // Jogos de futebol de outros dias: a lista aberta pode não ser a deles.
      const [{ dueOffsets }, { dayOf }] = await Promise.all([import("./lib/registo-vivo"), import("./lib/day-picks")]);
      for (const offset of dueOffsets(waiting.map((t) => ({ day: dayOf(t.kickoff), kickoff: t.kickoff })), footballDateKey(0), Date.now()).filter((n) => n !== boardDateOffsetRef.current)) {
        const finished = (await loadBoard(offset)).matches.filter((m) => m.phase === "post" && waiting.some((t) => t.matchId === m.id));
        if (finished.length && (await autoSettleTipsFromMatchesOnServer(window.localStorage, finished)).settled > 0) window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
      }
      const [{ settlePendingSportTips }, { COMPETITION_NAMES, loadMultiSportEventsForDateStr }] = await Promise.all([import("./lib/sport-settle"), import("./lib/multi-sport")]);
      const settled = await settlePendingSportTips(window.localStorage, COMPETITION_NAMES, (date, only) => loadMultiSportEventsForDateStr(date, true, only));
      if (settled > 0) window.dispatchEvent(new CustomEvent("marb0ro:state-updated"));
    };
    const attempt = () => void run().catch(() => undefined);
    const first = window.setTimeout(attempt, 8_000);
    const timer = window.setInterval(attempt, 60_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [authState]);

  useEffect(() => {
    if (!matches.length) return;
    const next = [...forecastRecordsRef.current];
    let changed = false;
    const historicalResults =
      typeof window !== "undefined" ? loadHistoricalResults(window.localStorage) : [];
    const pendingForecasts = next.filter((r) => !r.result);
    const resolvedMatchesForForecasts =
      historicalResults.length && pendingForecasts.length
        ? resolveFinishedMatchesWithHistory(
            matches,
            historicalResults,
            pendingForecasts.map((r) => ({
              matchId: r.id,
              league: r.league,
              match: r.match,
              kickoff: r.kickoff,
            }))
          )
        : matches;
    const resolvedById = new Map(resolvedMatchesForForecasts.map((m) => [m.id, m]));

    const nowMs = Date.now();
    for (const m of matches) {
      const index = next.findIndex((x) => x.id === m.id);
      const validDist = isValidForecastDistribution([
        m.modelRaw.home,
        m.modelRaw.draw,
        m.modelRaw.away,
      ]);
      const hasMinData =
        (m.formHome.replace(/[^WDL]/gi, "").length >= 3 &&
          m.formAway.replace(/[^WDL]/gi, "").length >= 3) ||
        (m.modelSource === "historical-strength" && m.historicalMatches >= 8);
      const forecast = forecastProbabilities(m);
      const targetModelVersion = m.consensus
        ? "market-anchored-v5"
        : m.modelSource === "historical-strength"
          ? "shot-strength-v5"
          : "recent-form-fallback-v1";
      const buildMarketSnapshot = () =>
        Object.fromEntries(
          m.markets
            .filter(
              (x) =>
                Number.isFinite(x.probability) &&
                x.probability >= 0 &&
                x.probability <= 1
            )
            .map((x) => [
              x.name,
              {
                probability: x.probability,
                ...(m.odds && x.name === "1"
                  ? { odds: m.odds.home }
                  : m.odds && x.name === "X"
                    ? { odds: m.odds.draw }
                    : m.odds && x.name === "2"
                      ? { odds: m.odds.away }
                      : {}),
              },
            ])
        );

      if (m.phase === "pre" && index < 0 && hasMinData && validDist) {
        next.push({
          id: m.id,
          match: `${m.home} vs ${m.away}`,
          league: m.league,
          kickoff: m.kickoff,
          home: forecast.home,
          draw: forecast.draw,
          away: forecast.away,
          capturedAt: new Date().toISOString(),
          modelVersion: targetModelVersion,
          markets: buildMarketSnapshot(),
        });
        changed = true;
      } else if (
        m.phase === "pre" &&
        index >= 0 &&
        !next[index].result &&
        Date.parse(m.kickoff) > nowMs &&
        m.modelSource === "historical-strength" &&
        m.historicalMatches >= 8 &&
        next[index].modelVersion === "recent-form-fallback-v1" &&
        validDist
      ) {
        // Upgrade temporary pre-bootstrap form-only estimate before kickoff once league history loads
        next[index] = {
          ...next[index],
          home: forecast.home,
          draw: forecast.draw,
          away: forecast.away,
          capturedAt: new Date().toISOString(),
          modelVersion: targetModelVersion,
          markets: buildMarketSnapshot(),
        };
        changed = true;
      }
    }

    for (let i = 0; i < next.length; i++) {
      if (next[i].result) continue;
      const m = resolvedById.get(next[i].id);
      if (
        m &&
        m.phase === "post" &&
        m.homeScore !== null &&
        m.awayScore !== null &&
        Number.isFinite(m.homeScore) &&
        Number.isFinite(m.awayScore) &&
        m.homeScore >= 0 &&
        m.awayScore >= 0
      ) {
        next[i] = {
          ...next[i],
          result: resolveForecastOutcome(m.homeScore, m.awayScore),
          markets: resolveMarketOutcomes(
            next[i].markets ?? {},
            m.homeScore,
            m.awayScore
          ),
        };
        changed = true;
      }
    }

    if (changed) {
      const trimmed = next.slice(-2000);
      forecastRecordsRef.current = trimmed;
      safeStorageSetItem(window.localStorage, FORECAST_KEY, JSON.stringify(trimmed));
      setForecastRecords(trimmed);
      scheduleServerPush();
    }
  }, [matches]);

  // O registo dos agentes neste aparelho só serve a página de auditoria, que é do admin. É feito nas pausas, no máximo uma vez por minuto.
  const auditInputRef = useRef({ matches, liveDetails, agentContexts, livePrevTelemetry, degradedLiveCategories, forecastRecords });
  auditInputRef.current = { matches, liveDetails, agentContexts, livePrevTelemetry, degradedLiveCategories, forecastRecords };
  useEffect(() => {
    if (authState !== "authenticated" || !isAdmin()) return;
    let active = true, busy = false;
    const run = async () => {
      if (busy || document.hidden || !auditInputRef.current.matches.length) return;
      busy = true;
      try {
        const { recordAgents } = await import("./lib/registo-agentes");
        const result = await recordAgents({ ...auditInputRef.current, live: liveForecastRecordsRef.current, audit: agentAuditRecordsRef.current, learning: agentLearningStateRef.current, lastPre: lastPreAuditSigRef.current }, () => active);
        if (!active || !result) return;
        lastPreAuditSigRef.current = result.lastPre;
        if (result.live) {
          liveForecastRecordsRef.current = result.live;
          saveLiveLedger(window.localStorage, result.live);
          startTransition(() => setLiveForecastRecords(result.live!));
        }
        if (result.audit) {
          agentAuditRecordsRef.current = result.audit;
          saveAgentAuditLedger(window.localStorage, result.audit);
          const recomputed = recomputeAgentLearningState(result.audit, forecastRecordsRef.current, window.localStorage);
          agentLearningStateRef.current = recomputed;
          saveAgentLearningState(window.localStorage, recomputed);
          startTransition(() => { setAgentAuditRecords(result.audit!); setAgentLearningState(recomputed); });
        }
        if ((result.live || result.audit) && syncTimerRef.current === null) scheduleServerPush(30 * 60_000);
      } catch (error) {
        console.error("Marb0r0Bets: falha no registo dos agentes.", error);
      } finally {
        busy = false;
      }
    };
    const first = window.setTimeout(() => void run(), 20_000), timer = window.setInterval(() => void run(), 60_000);
    return () => { active = false; window.clearTimeout(first); window.clearInterval(timer); };
  }, [authState, scheduleServerPush]);

  const openGameOnDay = (offset: number, matchId: string) => {
    setDateOffset(offset);
    setPage("Jogos e mercados");
    setInspectedMatchId(matchId);
  };

  /** Abre um jogo de outro dia; fora dos dias que a app mostra não há nada para abrir. */
  const openGameAt = (iso: string, id: string) => {
    const wanted = gameFromUrl(gameUrl({ id, kickoff: iso }, "").slice(1), footballDateKey(0));
    if (wanted) openGameOnDay(wanted.offset, wanted.id);
  };

  const togglePick = useCallback((pick: SlipPick) => {
    const slip = slipRef.current;
    const next = slip.some((x) => x.id === pick.id) ? slip.filter((x) => x.id !== pick.id) : [...slip.filter((x) => x.matchId !== pick.matchId), pick];
    slipRef.current = next;
    setSlip(next);
    // Com a banca definida, o boletim já abre com o valor certo para o que lá está.
    const advice = slipStake(next, readBank(window.localStorage));
    if (advice && advice.nao === null) setStake(advice.valor);
  }, []);
  const isoDay = footballDateKey(dateOffset).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
  const openSport = (home: string) => { setSportTab("all"); setSportsSearch(home); setPage("Jogos e mercados"); };

  const feedLabel =
    board?.feedStatus === "available"
      ? "ESPN ligada"
      : board?.feedStatus === "partial"
        ? "Feed parcial"
        : board?.feedStatus === "empty"
          ? "Sem jogos"
          : "Sem ligação";

  const combinedSlipOdds = slip.reduce((acc, p) => acc * p.odds, 1);
  const inspectedMatch = inspectedMatchId
    ? matches.find((m) => m.id === inspectedMatchId) ?? todayMatches.find((m) => m.id === inspectedMatchId) ?? null
    : null;

  useBackButton(page, Boolean(inspectedMatch) || slipDrawerOpen || mobileNavOpen || commandPaletteOpen || Boolean(prefsOpen), setPage, () => {
    // Fecha só a janela de cima: o Raio-X pode estar aberto por baixo do boletim.
    if (commandPaletteOpen) setCommandPaletteOpen(false);
    else if (prefsOpen) setPrefsOpen(false);
    else if (slipDrawerOpen) setSlipDrawerOpen(false);
    else if (mobileNavOpen) setMobileNavOpen(false);
    else setInspectedMatchId(null);
  });

  // Cada página abre no topo, e não a meio de onde estava a anterior.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page]);

  useEffect(() => { setAsking(authState === "authenticated" && authEnabled); }, [authState, authEnabled]);

  if (authState !== "authenticated") {
    return <AccessGate status={authState} note={lockNote} onAuthenticated={(role) => { rememberSession(window.localStorage, role); if (applyRole(role, window.localStorage)) window.location.reload(); else setAuthState("authenticated"); }} />;
  }

  if (pausedUntil) return <PauseScreen until={pausedUntil} />;

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-to-content">
        Saltar para o conteúdo principal
      </a>
      <OfflineIndicator />
      <PullToRefresh refreshing={refreshing} onRefresh={() => void refresh(true)} />
      <aside className={mobileNavOpen ? "sidebar open" : "sidebar"}>
        <div className="brand-header">
          <BrandSymbol />
          <div className="brand-text">
            <BrandName />
          </div>
          <button
            type="button"
            className="mobile-close"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Fechar menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Navegação principal">
          {NAV_ITEMS.filter((item) => !pageHidden(item.page, controls)).map(({ page: target, icon: Icon, more }) => (
            <Fragment key={target}>
            <button
              type="button"
              className={`nav-item${page === target ? " active" : ""}${more ? " is-more" : ""}`}
              title={PAGE_LABELS[target]}
              aria-current={page === target ? "page" : undefined}
              onClick={() => {
                setSportsSearch("");
                setPage(target);
                setMobileNavOpen(false);
              }}
            >
              <Icon size={18} />
              <span>{PAGE_LABELS[target]}</span>
              {target === "Conversa ao vivo" && <PorLer />}
              {target === "Dúvidas" && novas && <b className="nav-novas" role="img" aria-label="Mensagem nova">1</b>}
            </button>
            </Fragment>
          ))}
        </nav>

        {controls.publicidade && <CodigoBetclic />}
        <div className="sidebar-footer">
          <div className="sidebar-tools-footer">
            <div className="sidebar-quick">
              <button type="button" className="secondary-btn" onClick={toggleTheme}>
                {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
                <span>{theme === "dark" ? "Modo claro" : "Modo escuro"}</span>
              </button>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  setMobileNavOpen(false);
                  void refresh(true);
                }}
              >
                <RefreshCw size={16} className={refreshing ? "spin" : ""} />
                <span>Atualizar</span>
              </button>
            </div>
            <button type="button" title="Preferências" className="secondary-btn sidebar-prefs" onClick={openPreferences}>
              <SlidersHorizontal size={16} />
              <span>Preferências</span>
            </button>
            {isAdmin() && <button type="button" title="Base de dados" className="secondary-btn sidebar-prefs" onClick={openDatabase}>
              <Database size={16} />
              <span>Base de dados</span>
            </button>}
            <div className="sidebar-tools-row">
              <NotificationToggle />
              <PWAInstallButton />
            </div>
            {authEnabled && (
              <button
                type="button"
                title="Terminar sessão"
                className="secondary-btn sidebar-logout-btn"
                onClick={() => {
                  setMobileNavOpen(false);
                  void signOut();
                }}
              >
                <LogOut size={14} />
                <span>Terminar sessão</span>
              </button>
            )}
          </div>
          <small className="sidebar-feed-meta">
            {!loading && board?.feedStatus !== "available" && <span>{feedLabel}. </span>}
            {isAdmin() && <span role="status" aria-live="polite" className={`sidebar-sync-text is-${syncStatus}`}>
              {syncStatus === "synced"
                ? "Dados guardados"
                : syncStatus === "syncing"
                  ? "A guardar…"
                  : syncFailure?.reason === "db_quota_exceeded"
                    ? "Guardado só neste dispositivo"
                    : "Não foi possível guardar"}
            </span>}
          </small>
        </div>
      </aside>

      {mobileNavOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Fechar menu"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <main id="main-content" className="main-area" tabIndex={-1}>
        <AvisosMarcador
          alerts={scoreAlerts}
          onClose={closeAlert}
          onOpen={(alert) => {
            if (alert.sport === "football") { setInspectedMatchId(alert.matchId); return; }
            openSport(alert.home.name);
          }}
        />
        <HighlightsBar
          matches={todayMatches}
          onScores={watchGames}
          onOpen={(item) => {
            if (item.sport === "football") {
              setInspectedMatchId(item.id);
              return;
            }
            setDateOffset(item.day);
            openSport(item.home.name);
          }}
        />
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="menu-btn"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Abrir menu"
            >
              <Menu size={20} />
            </button>
            <div className="breadcrumb">
              <BrandName />
            </div>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="global-search-trigger"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Abrir pesquisa rápida e Raio-X (Ctrl+K)"
            >
              <Search size={15} />
              <span>{query ? `Filtro: ${query}` : "Procurar equipa ou liga"}</span>
              <kbd>Ctrl K</kbd>
            </button>

            <button type="button" className="icon-square-btn mobile-search-trigger" onClick={() => setCommandPaletteOpen(true)} aria-label="Pesquisar jogos">
              <Search size={17} />
            </button>

            {(controls.lucro || isAdmin()) && <AppErrorBoundary resetKey={page} sectionLabel="Lucro"><Suspense fallback={null}><LucroTopo /></Suspense></AppErrorBoundary>}

            <button
              type="button"
              className={slip.length > 0 ? "slip-trigger has-picks" : "slip-trigger"}
              onClick={() => setSlipDrawerOpen(true)}
              aria-label="Abrir boletim"
            >
              <Ticket size={16} />
              <span className="slip-trigger-label">Boletim</span>
              {slip.length > 0 && (
                <strong className="mono-num">
                  {slip.length}
                  <span className="slip-odds-inline"> · {combinedSlipOdds.toFixed(2)}</span>
                </strong>
              )}
            </button>

            <button
              type="button"
              className="icon-square-btn topbar-theme"
              onClick={toggleTheme}
              title={theme === "dark" ? "Mudar para modo claro" : "Mudar para modo escuro"}
              aria-label={theme === "dark" ? "Mudar para modo claro" : "Mudar para modo escuro"}
            >
              {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            <button
              type="button"
              className="icon-square-btn"
              onClick={() => void refresh(true)}
              title="Atualizar"
              aria-label="Atualizar"
            >
              <RefreshCw size={16} className={refreshing ? "spin" : ""} />
            </button>
          </div>
        </header>

        <div className="content-container">
          <div className="page-header">
            <div>
              <h1>{PAGE_LABELS[page]}</h1>
              {(page === "Visão geral" || page === "Jogos e mercados" || page === "Scanner e simulador") && <DataAge at={boardIsCurrent && !loading ? board?.generatedAt : undefined} />}
            </div>

            {(page === "Jogos e mercados" ||
              page === "Scanner e simulador" ||
              (page === "Resultados" && resultsView === "contagem") ||
              page === "1 a 1 milhão") && (
              <DayPicker today={footballDateKey(0)} offset={dateOffset} onChange={setDateOffset} />
            )}
          </div>

          {controls.aviso && <div className="notice-box is-slim aviso-geral" role="status"><span>{controls.aviso}</span></div>}

          {error && (
            <div className="notice-box error app-error-banner">
              <Database size={16} />
              <span>
                {error} Não mostramos jogos fictícios quando a fonte falha.
              </span>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => void refresh(true)}
                disabled={refreshing}
              >
                <RefreshCw size={13} className={refreshing ? "spin" : ""} />
                Tentar novamente
              </button>
            </div>
          )}

          {board?.source.includes("reserva") && (
            <div className="notice-box is-slim" role="status">
              <span>A ESPN não está a responder. Vês os jogos das ligas principais pela fonte de reserva: sem odds e com resultados atrasados alguns minutos.</span>
            </div>
          )}

          {isAdmin() && syncFailure?.reason === "db_quota_exceeded" && quotaNoticeOpen && (
            <div className="notice-box is-slim" role="alert">
              <span>
                A base de dados está parada: as tuas apostas ficam guardadas só neste dispositivo.{" "}
                <button type="button" className="link-btn" onClick={openDatabase}>Ver o que fazer</button>
              </span>
              <button type="button" className="notice-close" aria-label="Fechar aviso" onClick={() => setQuotaNoticeOpen(false)}>
                <X size={16} />
              </button>
            </div>
          )}

          {page === "Visão geral" && (
            <AppErrorBoundary resetKey={`${page}:${dateOffset}`} sectionLabel="Visão geral">
              <Suspense fallback={<PanelSkeleton label="A carregar visão geral…" />}>
                <TodayPage
                  matches={dayMatches}
                  loading={loading || !boardIsCurrent}
                  highlightedTeams={highlightedTeams}
                  agentContexts={agentContexts}
                  liveDetails={liveDetails}
                  livePrevTelemetry={livePrevTelemetry}
                  degradedLiveCategories={degradedLiveCategories}
                  agentLearningState={agentLearningState}
                  slip={slip}
                  togglePick={togglePick}
                  onInspectMatch={setInspectedMatchId}
                  onSeeAll={() => setPage("Jogos e mercados")}
                  sport={sportTab}
                  onSport={setSportTab}
                  onSeeResults={(span = "dia", day) => { setResultsView("contagem"); setResultsSpan(span); if (day) setDateOffset(offsetOf(day)); setPage("Resultados"); }}
                  onSeePicks={() => setPage("Scanner e simulador")}
                  renderFullPanel={() => (
                    <OverviewPage
                  board={board}
                  matches={matches}
                  opportunities={opportunities}
                  highlightedTeams={highlightedTeams}
                  loading={loading}
                  refreshing={refreshing}
                  statusLabel={feedLabel}
                  historyCount={historyCount}
                  historyBootstrapping={historyBootstrapping}
                  onBootstrapHistory={() => void runHistoryBootstrap(true)}
                  historyDetailSyncing={historyDetailSyncing}
                  historyDetailStatus={historyDetailStatus}
                  onSyncHistoricalStats={() => void runHistoricalStatisticsSync()}
                  agentContexts={agentContexts}
                  liveDetails={liveDetails}
                  livePrevTelemetry={livePrevTelemetry}
                  degradedLiveCategories={degradedLiveCategories}
                  closingLines={closingLines}
                  forecastRecords={forecastRecords}
                  agentAuditRecords={agentAuditRecords}
                  agentLearningState={agentLearningState}
                  agentBatchBusy={agentBatchBusy}
                  onEnrichTopMatches={() => void enrichTopMatches(true)}
                  slip={slip}
                  togglePick={togglePick}
                  refresh={() => void refresh(true)}
                  setPage={setPage}
                  onOpenDailyReport={() => {
                    setIntelligenceTab("daily");
                    setPage("Modelos e auditoria");
                  }}
                  onInspectMatch={setInspectedMatchId}
                />
                  )}
                />
              </Suspense>
            </AppErrorBoundary>
          )}

          {page === "Jogos e mercados" && (
            <AppErrorBoundary resetKey={`${page}:${dateOffset}`} sectionLabel="Jogos e mercados">
              <Suspense fallback={<PanelSkeleton label="A carregar jogos e mercados…" />}>
                <JogosPage
                  key={sportsSearch}
                  search={sportsSearch}
                  offset={dateOffset}
                  sport={sportTab}
                  onSport={setSportTab}
                  onStateMutated={scheduleServerPush}
                  matches={dayMatches}
                  totalBoardMatches={dayMatches.length}
                  highlightedTeams={highlightedTeams}
                  loading={loading}
                  statusLabel={feedLabel}
                  refreshing={refreshing}
                  refresh={() => void refresh(true)}
                  onNextDay={dateOffset < MAX_DAY_OFFSET ? () => setDateOffset((v) => clampOffset(v + 1)) : undefined}
                  agentContexts={agentContexts}
                  liveDetails={liveDetails}
                  livePrevTelemetry={livePrevTelemetry}
                  degradedLiveCategories={degradedLiveCategories}
                  agentLearningState={agentLearningState}
                  slip={slip}
                  togglePick={togglePick}
                  searchQuery={query}
                  onSearchChange={setQuery}
                  onInspectMatch={setInspectedMatchId}
                />
              </Suspense>
            </AppErrorBoundary>
          )}

          {page === "Scanner e simulador" && (
            <AppErrorBoundary resetKey={`${page}:${dateOffset}`} sectionLabel="Prognósticos">
              <Suspense fallback={<PanelSkeleton label="A carregar prognósticos…" />}>
                <Prognosticos
                  day={isoDay}
                  offset={dateOffset}
                  matches={dayMatches}
                  sport={sportTab}
                  onSport={setSportTab}
                  slip={slip}
                  togglePick={togglePick}
                  onOpen={(id, sport, home) => { if (sport === "football") setInspectedMatchId(id); else openSport(home); }}
                  onSeeMultis={() => setPage("Múltiplas")}
                  onNextDay={dateOffset < MAX_DAY_OFFSET ? () => setDateOffset((v) => clampOffset(v + 1)) : undefined}
                  reserva={<div className="stack-lg">
                    <DayPicksPage
                      matches={dayMatches}
                      day={isoDay}
                      loading={loading || !boardIsCurrent}
                      agentContexts={agentContexts}
                      agentLearningState={agentLearningState}
                      slip={slip}
                      togglePick={togglePick}
                      onInspectMatch={setInspectedMatchId}
                      onNextDay={dateOffset < MAX_DAY_OFFSET ? () => setDateOffset((v) => clampOffset(v + 1)) : undefined}
                    />
                    <section><h2>Outras modalidades</h2><SportPicksPage dateOffset={dateOffset} slip={slip} togglePick={togglePick} onOpen={openSport} /></section>
                  </div>}
                />
                {isAdmin() && <details className="admin-tools"><summary>Ferramentas do administrador</summary><div className="stack-lg">
                  <SharpValueList key={dateOffset} matches={matches} slip={slip} togglePick={togglePick} />
                  <DecisionScannerConnected
                    matches={matches}
                    records={forecastRecords}
                    board={board}
                    agentContexts={agentContexts}
                    agentLearningState={agentLearningState}
                    closingLines={closingLines}
                    slip={slip}
                    togglePick={togglePick}
                    onInspectMatch={setInspectedMatchId}
                  />
                </div></details>}
              </Suspense>
            </AppErrorBoundary>
          )}

          {page === "Múltiplas" && (
            <AppErrorBoundary resetKey={page} sectionLabel="Múltiplas">
              <Suspense fallback={<PanelSkeleton label="A carregar múltiplas…" />}><MultiplasPage slip={slip} togglePick={togglePick} /></Suspense>
            </AppErrorBoundary>
          )}

          {page === "Resultados" && (
            <AppErrorBoundary resetKey={page} sectionLabel="Resultados">
              <Suspense fallback={<PanelSkeleton label="A carregar resultados…" />}><Resultados view={resultsView} onView={setResultsView} day={isoDay} onDay={(day) => setDateOffset(offsetOf(day))} span={resultsSpan} onSpan={setResultsSpan} /></Suspense>
            </AppErrorBoundary>
          )}

          {page === "Conversa ao vivo" && (
            <AppErrorBoundary resetKey={page} sectionLabel="Apostas ao vivo">
              <Suspense fallback={<div className="empty-box">A carregar…</div>}>
                <Conversa
                  matches={todayMatches}
                  slip={slip}
                  togglePick={togglePick}
                  onOpenGame={(id, kickoff) => openGameAt(kickoff, id)}
                  onOpenSport={openSport}
                  onPicks={() => setPage("Scanner e simulador")}
                  onResults={() => { setResultsView("contagem"); setPage("Resultados"); }}
                />
              </Suspense>
            </AppErrorBoundary>
          )}

          {page === "Equipas e ligas" && (
            <AppErrorBoundary resetKey={page} sectionLabel="Equipas e ligas">
              <Suspense fallback={<PanelSkeleton label="A carregar equipas e ligas…" />}>
                <div className="segmented-tabs" role="tablist" aria-label="O que ver">
                  {([["minhas", "As tuas equipas"], ["ligas", "Ligas e clubes"], ["modalidades", "Outras modalidades"]] as const).filter(([id]) => id !== "minhas" || followsTeams).map(([id, name]) => <button key={id} type="button" role="tab" className={shownTeams === id ? "seg-tab active" : "seg-tab"} aria-selected={shownTeams === id} onClick={() => setTeamsView(id)}>{name}</button>)}
                </div>
                {shownTeams === "minhas" ? <EquipasSeguidas matches={matches} onOpenGame={openGameAt} /> : shownTeams === "modalidades" ? <SportStandings /> : <TeamHub />}
              </Suspense>
            </AppErrorBoundary>
          )}

          {page === "1 a 1 milhão" && (
            <AppErrorBoundary resetKey={`${page}:${dateOffset}`} sectionLabel="Desafio 1 a 1 milhão">
              <Suspense fallback={<PanelSkeleton label="A carregar desafio 1 a 1 milhão…" />}>
                <Challenge1to1M dateOffset={dateOffset} />
              </Suspense>
            </AppErrorBoundary>
          )}

          {page === "Dúvidas" && (
            <AppErrorBoundary resetKey={page} sectionLabel="Dúvidas">
              <Suspense fallback={<PanelSkeleton label="A abrir as dúvidas…" />}><DuvidasPage novas={novas} onGo={(to) => { if (to === "preferencias") openPreferences(); else setPage(pageFromUrl(`?pagina=${to}`) ?? "Visão geral"); }} /></Suspense>
            </AppErrorBoundary>
          )}

          {page === "Administração" && (
            <AppErrorBoundary resetKey={page} sectionLabel="Administração">
              <Suspense fallback={<PanelSkeleton label="A carregar a administração…" />}><AdminPage onDatabase={openDatabase} /></Suspense>
            </AppErrorBoundary>
          )}

          {page === "Modelos e auditoria" && (
            <AppErrorBoundary resetKey={`${page}:${intelligenceTab}`} sectionLabel="Modelos e auditoria">
              <Suspense fallback={<PanelSkeleton label="A carregar auditoria dos agentes…" />}>
                <IntelligenceHub
                  slip={slip}
                  togglePick={togglePick}
                  matches={matches}
                  opportunities={opportunities}
                  statusLabel={feedLabel}
                  records={forecastRecords}
                  liveForecastRecords={liveForecastRecords}
                  agentAuditRecords={agentAuditRecords}
                  agentLearningState={agentLearningState}
                  closingLines={closingLines}
                  activeTab={intelligenceTab}
                  onTabChange={setIntelligenceTab}
                  onRecalibrateLearning={() => {
                    if (typeof window === "undefined") return;
                    const recomputed = recomputeAgentLearningState(
                      agentAuditRecords,
                      forecastRecords,
                      window.localStorage
                    );
                    saveAgentLearningState(window.localStorage, recomputed);
                    setAgentLearningState(recomputed);
                    scheduleServerPush();
                  }}
                  contexts={agentContexts}
                  liveDetails={liveDetails}
                  livePrevTelemetry={livePrevTelemetry}
                  degradedLiveCategories={degradedLiveCategories}
                  loadingIds={agentLoadingIds}
                  batchBusy={agentBatchBusy}
                  onEnrichSingle={(m) => void enrichSingleMatch(m)}
                  onEnrichBatch={() => void enrichTopMatches()}
                />
              </Suspense>
            </AppErrorBoundary>
          )}

          {page === "As minhas apostas" && (
            <div className="stack-lg">
              <div className="segmented-tabs" role="tablist" aria-label="Apostas e boletim">
                <button
                  type="button"
                  role="tab"
                  aria-selected={betsTab === "performance"}
                  className={betsTab === "performance" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setBetsTab("performance")}
                >
                  As minhas apostas
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={betsTab === "slip"}
                  className={betsTab === "slip" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setBetsTab("slip")}
                >
                  Boletim ({slip.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={betsTab === "analysis"}
                  className={betsTab === "analysis" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setBetsTab("analysis")}
                >
                  Análise
                </button>
                <button type="button" role="tab" aria-selected={betsTab === "simulator"} className={betsTab === "simulator" ? "seg-tab active" : "seg-tab"} onClick={() => setBetsTab("simulator")}>Simulador</button>
              </div>
              {betsTab !== "slip" ? (
                <AppErrorBoundary resetKey={`${page}:perf`} sectionLabel="Desempenho das apostas">
                  <Suspense fallback={<PanelSkeleton label="A carregar desempenho e banca…" />}>
                    {betsTab === "simulator" ? <SimulatorPanel key={dateOffset} matches={dayMatches} /> : betsTab === "analysis" ? <BetPerformance /> : <MinhasApostas onPicks={() => setPage("Scanner e simulador")} onSlip={() => setBetsTab("slip")} />}
                  </Suspense>
                </AppErrorBoundary>
              ) : (
                <AppErrorBoundary resetKey={`${page}:slip`} sectionLabel="Boletim virtual">
                  <Suspense fallback={<PanelSkeleton label="A carregar boletim virtual…" />}>
                    <BetSlipPanel
                      picks={slip}
                      setPicks={setSlip}
                      stake={stake}
                      setStake={setStake}
                      matches={matches}
                      onExploreMatches={() => setPage("Jogos e mercados")}
                      onStateMutated={scheduleServerPush}
                    />
                  </Suspense>
                </AppErrorBoundary>
              )}
            </div>
          )}
        </div>
        {(todayMatches.some((m) => m.aoVivo) || dayMatches.some((m) => m.aoVivo)) && <LiveCredit />}
      </main>
      <EscudoFundo matches={todayMatches} />

      {slipDrawerOpen && (
        <Suspense fallback={<PanelSkeleton label="A abrir boletim…" />}>
          <BetSlipDrawer
            open={slipDrawerOpen}
            onClose={handleCloseSlipDrawer}
            picks={slip}
            setPicks={setSlip}
            stake={stake}
            setStake={setStake}
            matches={matches}
            setPage={(targetPage) => {
              setPage(targetPage);
              if (targetPage === "As minhas apostas") setBetsTab("slip");
            }}
            onStateMutated={scheduleServerPush}
          />
        </Suspense>
      )}

      <TimeReminder onPreferences={openPreferences} />
      {prefsOpen === "base" && isAdmin() && <Suspense fallback={null}><BaseDados onClose={handleClosePreferences} /></Suspense>}
      {prefsOpen === "gostos" && (
        <Suspense fallback={null}>
          <Preferencias matches={matches} onClose={handleClosePreferences} onTheme={(choice) => setTheme(applyTheme(choice))} onPaused={checkPause} />
        </Suspense>
      )}

      {inspectedMatch && (
        <AppErrorBoundary resetKey={inspectedMatch.id} sectionLabel="Raio-X do jogo">
          <Suspense fallback={<PanelSkeleton label="A carregar raio-X do jogo…" />}>
            <MatchXRayModal
              match={inspectedMatch}
              context={agentContexts[inspectedMatch.id] ?? null}
              externalDetail={liveDetails[inspectedMatch.id] ?? null}
              previousTelemetry={livePrevTelemetry[inspectedMatch.id] ?? null}
              degradedLiveCategories={degradedLiveCategories}
              agentLearningState={agentLearningState}
              closingLine={closingLines[inspectedMatch.id] ?? null}
              records={forecastRecords}
              slip={slip}
              togglePick={togglePick}
              onClose={handleCloseInspectedMatch}
              onStateMutated={scheduleServerPush}
            />
          </Suspense>
        </AppErrorBoundary>
      )}

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            open={commandPaletteOpen}
            onClose={handleCloseCommandPalette}
            matches={matches}
            slipCount={slip.length}
            onSelectPage={(nextPage) => setPage(nextPage)}
            today={footballDateKey(0)}
            dayOffset={dateOffset}
            onOpenGame={(offset, matchId) => (offset === dateOffset ? setInspectedMatchId(matchId) : openGameOnDay(offset, matchId))}
            onOpenDay={(offset, nextQuery) => {
              setDateOffset(offset);
              setQuery(nextQuery);
              setPage("Jogos e mercados");
            }}
            onFilterMatches={(nextQuery) => {
              setQuery(nextQuery);
              setPage("Jogos e mercados");
            }}
            onRefreshFeed={() => void refresh(true)}
            onBootstrapHistory={() => void runHistoryBootstrap(true)}
            onOpenSlip={() => setSlipDrawerOpen(true)}
          />
        </Suspense>
      )}

      <nav className="mobile-bottom-nav" aria-label="Navegação rápida">
        {(
          [
            { page: "Visão geral" as Page, icon: CalendarDays },
            { page: "Jogos e mercados" as Page, icon: Crosshair },
            { page: "Scanner e simulador" as Page, icon: Target },
            { page: "Conversa ao vivo" as Page, icon: MessagesSquare },
            { page: "Resultados" as Page, icon: Activity },
          ] as const
        ).filter((item) => !pageHidden(item.page, controls)).map((item) => {
          const Icon = item.icon;
          const active = page === item.page && !mobileNavOpen;
          return (
            <button
              type="button"
              key={item.page}
              className={active ? "mobile-nav-btn active" : "mobile-nav-btn"}
              aria-current={active ? "page" : undefined}
              onClick={() => {
                if (page === item.page) window.scrollTo({ top: 0, behavior: "smooth" });
                setPage(item.page);
                setMobileNavOpen(false);
              }}
            >
              <Icon size={19} />
              <span>{PAGE_LABELS[item.page]}</span>
              {item.page === "Conversa ao vivo" && <PorLer />}
            </button>
          );
        })}
        <button
          type="button"
          className={
            mobileNavOpen ||
            page === "Equipas e ligas" ||
            page === "Múltiplas" ||
            page === "As minhas apostas" ||
            page === "1 a 1 milhão" ||
            page === "Modelos e auditoria" ||
            page === "Dúvidas" ||
            page === "Administração"
              ? "mobile-nav-btn active"
              : "mobile-nav-btn"
          }
          onClick={() => setMobileNavOpen((v) => !v)}
          aria-expanded={mobileNavOpen}
        >
          <Menu size={19} />
          <span>Mais</span>
          {novas && <b className="nav-novas" role="img" aria-label="Mensagem nova em Dúvidas">1</b>}
        </button>
      </nav>
    </div>
  );
}
