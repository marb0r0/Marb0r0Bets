import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BrainCircuit,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Database,
  LayoutDashboard,
  Menu,
  RefreshCw,
  Search,
  Target,
  Ticket,
  Trophy,
  Wallet,
  X,
} from "lucide-react";
import {
  buildValueRows,
  loadBoard,
  refreshLiveMatches,
  type Board,
  type MatchView,
} from "./lib/football";
import {
  isValidForecastDistribution,
  resolveForecastOutcome,
  resolveMarketOutcomes,
} from "./lib/calibration";
import BetPerformance from "./components/BetPerformance";
import { BetSlipDrawer, BetSlipPanel } from "./components/BetSlipPanel";
import DecisionScanner from "./components/DecisionScanner";
import IntelligenceHub from "./components/IntelligenceHub";
import MatchCenter from "./components/MatchCenter";
import OverviewPage from "./components/OverviewPage";
import SimulatorPanel from "./components/SimulatorPanel";
import SportsHub from "./components/SportsHub";
import TeamHub from "./components/TeamHub";
import type { ForecastRecord, Page, SlipPick } from "./types";

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ label: Page; icon: typeof LayoutDashboard }>;
}> = [
  {
    group: "Análise diária",
    items: [
      { label: "Visão geral", icon: LayoutDashboard },
      { label: "Jogos e mercados", icon: Crosshair },
      { label: "Scanner e simulador", icon: Target },
    ],
  },
  {
    group: "Dados e modalidades",
    items: [
      { label: "Equipas e ligas", icon: Trophy },
      { label: "Outras modalidades", icon: Activity },
    ],
  },
  {
    group: "Modelos e registo",
    items: [
      { label: "Modelos e auditoria", icon: BrainCircuit },
      { label: "As minhas apostas", icon: Wallet },
    ],
  },
];

const FORECAST_KEY = "marb0ro-bets:forecast-ledger:v1";

function readForecasts(): ForecastRecord[] {
  try {
    const raw = localStorage.getItem(FORECAST_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter(
          (x): x is ForecastRecord =>
            Boolean(
              x &&
                typeof x.id === "string" &&
                typeof x.match === "string" &&
                typeof x.kickoff === "string" &&
                isValidForecastDistribution([x.home, x.draw, x.away]) &&
                (x.result === undefined ||
                  x.result === "home" ||
                  x.result === "draw" ||
                  x.result === "away")
            )
        )
      : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [page, setPage] = useState<Page>("Visão geral");
  const [scannerTab, setScannerTab] = useState<"scanner" | "simulator">("scanner");
  const [betsTab, setBetsTab] = useState<"performance" | "slip">("performance");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [slipDrawerOpen, setSlipDrawerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [dateOffset, setDateOffset] = useState(0);
  const [slip, setSlip] = useState<SlipPick[]>([]);
  const [stake, setStake] = useState(10);
  const [forecastRecords, setForecastRecords] = useState<ForecastRecord[]>(() =>
    typeof window === "undefined" ? [] : readForecasts()
  );

  const requestSequence = useRef(0);
  const liveMatchesRef = useRef<MatchView[]>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [goalAlerts, setGoalAlerts] = useState<
    Array<{ id: string; match: string; team: string; score: string }>
  >([]);
  const [highlightedTeams, setHighlightedTeams] = useState<Record<string, string>>({});
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = Boolean(
        target?.closest('input,textarea,select,[contenteditable="true"]')
      );
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPage("Jogos e mercados");
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
        return;
      }
      if (event.key === "Escape") {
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
        setPage("Jogos e mercados");
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [query, mobileNavOpen, slipDrawerOpen]);

  const refresh = async (force = false) => {
    const sequence = ++requestSequence.current;
    const requestedOffset = dateOffset;
    force ? setRefreshing(true) : setLoading(true);
    setError("");
    try {
      const data = await loadBoard(requestedOffset, force);
      if (sequence === requestSequence.current) setBoard(data);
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
    void refresh();
    const timer = window.setInterval(() => void refresh(true), 45000);
    return () => window.clearInterval(timer);
  }, [dateOffset]);

  const matches = board?.matches ?? [];
  useEffect(() => {
    liveMatchesRef.current = matches;
  }, [matches]);

  useEffect(() => {
    let inFlight = false;
    const timer = window.setInterval(async () => {
      const current = liveMatchesRef.current.filter((match) => match.phase === "in");
      if (!current.length || inFlight) return;
      inFlight = true;
      try {
        const updates = await refreshLiveMatches(current);
        if (!updates.length) return;
        const currentById = new Map(current.map((match) => [match.id, match]));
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
          const id = `${fresh.id}:${fresh.homeScore}:${fresh.awayScore}:${Date.now()}`;
          setGoalAlerts((items) => [
            ...items,
            {
              id,
              match: `${fresh.home} vs ${fresh.away}`,
              team,
              score: `${fresh.homeScore} – ${fresh.awayScore}`,
            },
          ]);
          window.setTimeout(
            () => setGoalAlerts((items) => items.filter((item) => item.id !== id)),
            10000
          );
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
        setBoard((existing) => {
          if (!existing) return existing;
          const byId = new Map(updates.map((match) => [match.id, match]));
          return {
            ...existing,
            matches: existing.matches.map((old) => byId.get(old.id) ?? old),
            generatedAt: new Date().toISOString(),
            fromCache: false,
          };
        });
      } catch {
        // Polling failure does not interrupt the next interval.
      } finally {
        inFlight = false;
      }
    }, 10000);
    return () => window.clearInterval(timer);
  }, []);

  const opportunities = useMemo(() => buildValueRows(matches), [matches]);

  useEffect(() => {
    if (!matches.length) return;
    setForecastRecords((current) => {
      const next = [...current];
      let changed = false;
      for (const m of matches) {
        const index = next.findIndex((x) => x.id === m.id);
        if (
          m.phase === "pre" &&
          index < 0 &&
          ((m.formHome.replace(/[^WDL]/gi, "").length >= 3 &&
            m.formAway.replace(/[^WDL]/gi, "").length >= 3) ||
            (m.modelSource === "historical-strength" && m.historicalMatches >= 8)) &&
          isValidForecastDistribution([
            m.modelRaw.home,
            m.modelRaw.draw,
            m.modelRaw.away,
          ])
        ) {
          next.push({
            id: m.id,
            match: `${m.home} vs ${m.away}`,
            league: m.league,
            kickoff: m.kickoff,
            home: m.modelRaw.home,
            draw: m.modelRaw.draw,
            away: m.modelRaw.away,
            capturedAt: new Date().toISOString(),
            modelVersion: "poisson-dixon-coles-opponent-venue-v2",
            markets: Object.fromEntries(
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
            ),
          });
          changed = true;
        } else if (
          m.phase === "post" &&
          index >= 0 &&
          !next[index].result &&
          m.homeScore !== null &&
          m.awayScore !== null &&
          Number.isFinite(m.homeScore) &&
          Number.isFinite(m.awayScore) &&
          m.homeScore >= 0 &&
          m.awayScore >= 0
        ) {
          next[index] = {
            ...next[index],
            result: resolveForecastOutcome(m.homeScore, m.awayScore),
            markets: resolveMarketOutcomes(
              next[index].markets ?? {},
              m.homeScore,
              m.awayScore
            ),
          };
          changed = true;
        }
      }
      if (changed) {
        try {
          localStorage.setItem(FORECAST_KEY, JSON.stringify(next.slice(-2000)));
        } catch {
          // storage may be unavailable
        }
        return next;
      }
      return current;
    });
  }, [matches]);

  const filteredMatches = useMemo(
    () =>
      matches.filter((m) =>
        (m.home + " " + m.away + " " + m.league)
          .toLowerCase()
          .includes(query.toLowerCase())
      ),
    [matches, query]
  );

  const togglePick = (pick: SlipPick) =>
    setSlip((current) =>
      current.some((x) => x.id === pick.id)
        ? current.filter((x) => x.id !== pick.id)
        : [...current.filter((x) => x.matchId !== pick.matchId), pick]
    );

  const feedLabel =
    board?.feedStatus === "available"
      ? "ESPN ligada"
      : board?.feedStatus === "partial"
        ? "Feed parcial"
        : board?.feedStatus === "empty"
          ? "Sem jogos"
          : "Sem ligação";

  const selectedDateLabel =
    dateOffset === 0
      ? "Hoje"
      : dateOffset === 1
        ? "Amanhã"
        : dateOffset === -1
          ? "Ontem"
          : new Date(Date.now() + dateOffset * 86400000).toLocaleDateString(
              "pt-PT",
              { day: "2-digit", month: "short" }
            );
  const fullDateLabel = new Date(
    Date.now() + dateOffset * 86400000
  ).toLocaleDateString("pt-PT", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const combinedSlipOdds = slip.reduce((acc, p) => acc * p.odds, 1);

  return (
    <div className="app-shell">
      <aside className={mobileNavOpen ? "sidebar open" : "sidebar"}>
        <div className="brand-header">
          <div className="brand-mark">
            <Activity size={20} />
          </div>
          <div className="brand-text">
            <strong>
              MARB0R0<span>BETS</span>
            </strong>
            <small>Sports Intelligence</small>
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
          {NAV_GROUPS.map((group) => (
            <div className="nav-group" key={group.group}>
              <div className="nav-group-label">{group.group}</div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = page === item.label;
                return (
                  <button
                    type="button"
                    key={item.label}
                    className={active ? "nav-item active" : "nav-item"}
                    onClick={() => {
                      setPage(item.label);
                      setMobileNavOpen(false);
                    }}
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="feed-card">
            <div className="feed-card-row">
              <span
                className={
                  board?.feedStatus === "available"
                    ? "status-indicator is-online"
                    : "status-indicator is-warn"
                }
              />
              <strong>{feedLabel}</strong>
            </div>
            <small>
              {loading
                ? "A obter jogos…"
                : board?.feedStatus === "unavailable"
                  ? "Fonte indisponível"
                  : "Atualização automática · 45s"}
            </small>
          </div>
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

      <main className="main-area">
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
              <span>Marb0r0Bets</span>
              <span aria-hidden="true">/</span>
              <strong>{page}</strong>
            </div>
          </div>

          <div className="topbar-right">
            <div className="global-search" role="search">
              <Search size={15} />
              <input
                ref={searchInputRef}
                aria-label="Pesquisar jogos e competições"
                placeholder="Pesquisar jogos ou ligas…"
                value={query}
                onFocus={() => setPage("Jogos e mercados")}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (e.target.value.trim()) setPage("Jogos e mercados");
                }}
              />
              {query ? (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Limpar pesquisa"
                  onClick={() => {
                    setQuery("");
                    searchInputRef.current?.focus();
                  }}
                >
                  <X size={14} />
                </button>
              ) : (
                <kbd>Ctrl K</kbd>
              )}
            </div>

            <button
              type="button"
              className={slip.length > 0 ? "slip-trigger has-picks" : "slip-trigger"}
              onClick={() => setSlipDrawerOpen(true)}
              aria-label="Abrir boletim virtual"
            >
              <Ticket size={16} />
              <span>Boletim</span>
              {slip.length > 0 && (
                <strong className="mono-num">
                  {slip.length} · {combinedSlipOdds.toFixed(2)}
                </strong>
              )}
            </button>

            <button
              type="button"
              className="icon-square-btn"
              onClick={() => void refresh(true)}
              title="Atualizar feed ESPN"
              aria-label="Atualizar feed ESPN"
            >
              <RefreshCw size={16} className={refreshing ? "spin" : ""} />
            </button>
          </div>
        </header>

        <div className="content-container">
          {goalAlerts.length > 0 && (
            <div className="goal-toast-stack" aria-live="assertive">
              {goalAlerts.map((alert) => (
                <div className="goal-toast" key={alert.id}>
                  <strong>GOLO · {alert.team}</strong>
                  <span>
                    {alert.match} · {alert.score}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="page-header">
            <div>
              <h1>{page}</h1>
              <p>
                Dados reais, modelos estatísticos transparentes e auditoria local sem ruído.
              </p>
            </div>

            <div className="date-switcher">
              <button
                type="button"
                className="date-step-btn"
                onClick={() => setDateOffset((v) => Math.max(-7, v - 1))}
                disabled={dateOffset <= -7}
                aria-label="Dia anterior"
              >
                <ChevronLeft size={16} />
              </button>
              <div className="date-display">
                <CalendarDays size={15} />
                <span>
                  {selectedDateLabel} · {fullDateLabel}
                </span>
              </div>
              <button
                type="button"
                className="date-step-btn"
                onClick={() => setDateOffset((v) => Math.min(7, v + 1))}
                disabled={dateOffset >= 7}
                aria-label="Dia seguinte"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          {error && (
            <div className="notice-box error" style={{ marginBottom: 18 }}>
              <Database size={16} />
              <span>
                {error} Não mostramos jogos fictícios quando a fonte falha.
              </span>
            </div>
          )}

          {page === "Visão geral" && (
            <OverviewPage
              board={board}
              matches={matches}
              opportunities={opportunities}
              highlightedTeams={highlightedTeams}
              loading={loading}
              refreshing={refreshing}
              statusLabel={feedLabel}
              slip={slip}
              togglePick={togglePick}
              refresh={() => void refresh(true)}
              setPage={setPage}
            />
          )}

          {page === "Jogos e mercados" && (
            <MatchCenter
              matches={filteredMatches}
              highlightedTeams={highlightedTeams}
              loading={loading}
              statusLabel={feedLabel}
              refreshing={refreshing}
              refresh={() => void refresh(true)}
              slip={slip}
              togglePick={togglePick}
              searchQuery={query}
              onSearchChange={setQuery}
            />
          )}

          {page === "Scanner e simulador" && (
            <div className="stack-lg">
              <div className="segmented-tabs" role="tablist" aria-label="Ferramentas de análise">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scannerTab === "scanner"}
                  className={scannerTab === "scanner" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setScannerTab("scanner")}
                >
                  Scanner de valor
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scannerTab === "simulator"}
                  className={scannerTab === "simulator" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setScannerTab("simulator")}
                >
                  Simulador Monte Carlo
                </button>
              </div>
              {scannerTab === "scanner" ? (
                <DecisionScanner
                  matches={matches}
                  records={forecastRecords}
                  board={board}
                />
              ) : (
                <SimulatorPanel matches={matches} />
              )}
            </div>
          )}

          {page === "Equipas e ligas" && <TeamHub />}

          {page === "Outras modalidades" && <SportsHub dateOffset={dateOffset} />}

          {page === "Modelos e auditoria" && (
            <IntelligenceHub
              matches={matches}
              opportunities={opportunities}
              statusLabel={feedLabel}
              records={forecastRecords}
            />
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
                  Desempenho e registo real
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={betsTab === "slip"}
                  className={betsTab === "slip" ? "seg-tab active" : "seg-tab"}
                  onClick={() => setBetsTab("slip")}
                >
                  Boletim virtual ({slip.length})
                </button>
              </div>
              {betsTab === "performance" ? (
                <BetPerformance />
              ) : (
                <BetSlipPanel
                  picks={slip}
                  setPicks={setSlip}
                  stake={stake}
                  setStake={setStake}
                  onExploreMatches={() => setPage("Jogos e mercados")}
                />
              )}
            </div>
          )}
        </div>
      </main>

      <BetSlipDrawer
        open={slipDrawerOpen}
        onClose={() => setSlipDrawerOpen(false)}
        picks={slip}
        setPicks={setSlip}
        stake={stake}
        setStake={setStake}
        setPage={(targetPage) => {
          setPage(targetPage);
          if (targetPage === "As minhas apostas") setBetsTab("slip");
        }}
      />
    </div>
  );
}
