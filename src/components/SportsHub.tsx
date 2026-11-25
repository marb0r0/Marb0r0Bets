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
import { buildMultiSportAiContext } from "../lib/ai-copilot";
import { pct, type SlipPick } from "../types";
import { pushStateToServer } from "../lib/server-sync";
import AICopilotCard from "./AICopilotCard";
import {
  appendMultiSportForecast,
  createMultiSportForecastSnapshot,
  loadMultiSportForecastLedger,
  saveMultiSportForecastLedger,
  settleMultiSportForecast,
  summarizeMultiSportLedger,
  type MultiSportLedgerSummary,
} from "../lib/multi-sport-ledger";

type SportFilter = "all" | OtherSport;
type PhaseFilter = "all" | "in" | "pre" | "post";
type SportsTab = "events" | "standings" | "coverage";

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

export default function SportsHub({
  dateOffset,
  slip = [],
  togglePick,
}: {
  dateOffset: number;
  slip?: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
}) {
  const [board, setBoard] = useState<MultiSportBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<SportsTab>("events");
  const [sportFilter, setSportFilter] = useState<SportFilter>("all");
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>("all");
  const [sortBy, setSortBy] = useState<"score" | "kickoff" | "live">("score");
  const [onlyAnalyzed, setOnlyAnalyzed] = useState(false);
  const [search, setSearch] = useState("");
  const [ledgerSummary, setLedgerSummary] = useState<MultiSportLedgerSummary[]>([]);
  const [ledgerSync, setLedgerSync] = useState<"idle" | "saved" | "local">("idle");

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

  const refresh = async (force = false) => {
    const seq = ++requestSeqRef.current;
    force ? setRefreshing(true) : setLoading(true);
    try {
      const next = await loadMultiSportBoard(dateOffset, force, {
        includeExpandedSports: true,
      });
      if (seq === requestSeqRef.current) setBoard(next);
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

  // Preload official league standings for active sports on the board so expected margins & spreads run automatically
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
      setLeagueStandingsMap((prev) => {
        const next = { ...prev };
        for (const [k, v] of pairs) {
          if (v.status === "available") next[k] = v;
        }
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [board]);

  // Proactively enrich live events + top featured pre-match events with ESPN Summary (injuries, predictor, line movement)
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
          (b.odds ? 1 : 0) - (a.odds ? 1 : 0)
      )
      .slice(0, 8);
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
      if (!active) return;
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

  // Re-evaluate events whenever standings or summary enrichment arrives
  const enrichedEvents = useMemo(() => {
    const base = board?.events ?? [];
    return base.map((ev) => {
      const stKey = ev.espnSport && ev.espnSlug ? `${ev.espnSport}:${ev.espnSlug}` : "";
      const st = stKey ? leagueStandingsMap[stKey] ?? null : null;
      const sum = summariesMap[ev.id] ?? null;
      if (!st && !sum) return ev;
      return {
        ...ev,
        analysis: evaluateMultiSportEvent(ev, { standings: st, summary: sum }),
      };
    });
  }, [board, leagueStandingsMap, summariesMap]);

  useEffect(() => {
    if (!enrichedEvents.length || typeof window === "undefined") return;
    let records = loadMultiSportForecastLedger(window.localStorage);
    let changed = false;
    const now = new Date().toISOString();

    for (const event of enrichedEvents) {
      if (
        event.phase === "pre" &&
        event.analysis &&
        event.analysis.modelProbHome !== null &&
        event.analysis.modelProbAway !== null &&
        (event.analysis.basis.startsWith("Baseline exploratório Log5") ||
          event.analysis.basis.startsWith("Modelo exploratório Log5"))
      ) {
        const modelVersion = "log5-wl-exploratory-v1";
        const snapshot = createMultiSportForecastSnapshot({
          id: `${event.sport}:${event.competition}:${event.id}:${event.start}:${modelVersion}`,
          event,
          modelVersion,
          probabilityHome: event.analysis.modelProbHome,
          probabilityAway: event.analysis.modelProbAway,
          forecastAt: now,
        });
        if (snapshot) {
          const next = appendMultiSportForecast(records, snapshot);
          if (next !== records) {
            records = next;
            changed = true;
          }
        }
      }

      if (event.phase === "post" && event.homeScore !== null && event.awayScore !== null) {
        const homeScore = Number(event.homeScore);
        const awayScore = Number(event.awayScore);
        if (Number.isFinite(homeScore) && Number.isFinite(awayScore) && homeScore !== awayScore) {
          const idPrefix = `${event.sport}:${event.competition}:${event.id}:${event.start}:`;
          const record = records.find(
            (item) => item.id.startsWith(idPrefix) && item.status === "pending"
          );
          if (record) {
            records = settleMultiSportForecast(
              records,
              record.id,
              homeScore > awayScore ? "home" : "away",
              now
            );
            changed = true;
          }
        }
      }
    }

    if (changed) {
      saveMultiSportForecastLedger(window.localStorage, records);
      setLedgerSync("local");
      void pushStateToServer(window.localStorage).then((ok) =>
        setLedgerSync(ok ? "saved" : "local")
      );
    }
    setLedgerSummary(summarizeMultiSportLedger(records));
  }, [enrichedEvents]);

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
  }, [enrichedEvents, sportFilter, phaseFilter, onlyAnalyzed, query, sortBy]);

  const topSpotlights = useMemo(() => {
    return enrichedEvents
      .map((ev) => {
        const livePick = ev.phase === "in" ? ev.analysis?.liveStudy?.bestPick : null;
        const prePick = ev.phase === "pre" ? ev.analysis?.preMatchStudy?.bestPick : null;
        const score = livePick ? livePick.score + 6 : prePick ? prePick.studyScore : 0;
        const pick = livePick ?? prePick;
        if (!pick || score < 58) return null;
        return {
          ev,
          isLive: Boolean(livePick),
          market: pick.market,
          selection: pick.selection,
          prob: livePick ? livePick.leaningProb : prePick!.probability,
          fairOdds: pick.fairOdds,
          score,
          note: livePick ? livePick.note : prePick!.thesis,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
  }, [enrichedEvents]);

  const liveCount = enrichedEvents.filter((e) => e.phase === "in").length;
  const analyzedCount = enrichedEvents.filter(
    (e) => e.analysis && (e.analysis.modelProbHome !== null || e.odds)
  ).length;
  const activeSportsCount = new Set(enrichedEvents.map((e) => e.sport)).size;

  const labelDate = (value: string) => {
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? date.toLocaleString("pt-PT", {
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

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">
            Basquetebol · Ténis · NHL · MLB · NFL · UFC · Andebol · Futsal · CS2
          </span>
          <h2>Outras modalidades</h2>
          <p>
            Conselho de 6 agentes multidesportivos com classificações oficiais, diferenciais de pontos/golos, projeções de handicap e totais Mais/Menos.
          </p>
        </div>
        <div className="toolbar-actions">
          <span className="status-text">
            {loading ? "A carregar…" : statusText}
            {board
              ? ` · ${new Date(board.generatedAt).toLocaleTimeString("pt-PT", {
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
          <strong>{enrichedEvents.length}</strong>
          <small>Fontes ESPN + APIs opcionais</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Em direto agora</span>
          </div>
          <strong>{liveCount}</strong>
          <small>{hasLive ? "Atualização a cada 20s" : "Atualização a cada 60s"}</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Com leitura multidesportiva</span>
          </div>
          <strong>{analyzedCount}</strong>
          <small>Baseado em classificação, W-L ou odds</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Modalidades ativas</span>
          </div>
          <strong>{activeSportsCount}</strong>
          <small>Com eventos nesta janela</small>
        </div>
      </div>

      {topSpotlights.length > 0 && (
        <div className="details-block mb-md">
          <div className="card-head-row mb-sm">
            <strong>
              <Sparkles size={14} className="inline-icon" /> Mestres Multidesportivos · Destaques (em validação)
            </strong>
            <span className="muted-label">Exploração pré-jogo e ao vivo</span>
          </div>
          <div className="highlights-grid">
            {topSpotlights.map((item) => {
              const canPickHome = Boolean(
                togglePick && item.ev.phase !== "post" && item.ev.odds?.homeOdds
              );
              const canPickAway = Boolean(
                togglePick && item.ev.phase !== "post" && item.ev.odds?.awayOdds
              );
              const leansAway = item.selection === item.ev.away;
              const spotOdds = leansAway ? item.ev.odds?.awayOdds : item.ev.odds?.homeOdds;
              const spotSideKey = leansAway ? "2" : "1";
              const spotSel = leansAway ? item.ev.away : item.ev.home;
              const spotProb = leansAway
                ? item.ev.analysis?.modelProbAway ?? item.prob ?? undefined
                : item.ev.analysis?.modelProbHome ?? item.prob ?? undefined;
              const spotSlipId = `ms:${item.ev.id}:${spotSideKey}`;
              const spotInSlip = slip.some((s) => s.id === spotSlipId);
              return (
                <div className="clean-card" key={`ms-spot-${item.ev.id}`}>
                  <div className="clean-card-head">
                    <span className="muted-inline">
                      {item.ev.competition} · {item.isLive ? "Ao vivo" : labelDate(item.ev.start)}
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
                  <small className="muted-inline">{item.note}</small>
                  {togglePick && (canPickHome || canPickAway) && spotOdds && (
                    <div className="mt-sm">
                      <button
                        type="button"
                        className={spotInSlip ? "secondary-btn xray-trigger-btn" : "primary-btn xray-trigger-btn"}
                        onClick={() =>
                          togglePick({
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
        </div>
      )}

      <div className="details-block mb-md">
        <div className="card-head-row">
          <strong>
            <Database size={14} className="inline-icon" /> Histórico automático de previsões
          </strong>
          <span className="muted-label">
            {ledgerSync === "saved"
              ? "Sincronizado"
              : ledgerSync === "local"
                ? "Guardado localmente · sincronização pendente"
                : "Registo ativo"}
          </span>
        </div>
        <p className="muted-inline">
          As estimativas exploratórias são guardadas antes do início e liquidadas após o resultado final para validar Brier/Log Loss antes de qualquer recomendação de aposta.
        </p>
        {ledgerSummary.length === 0 ? (
          <p className="muted-inline">Ainda não existem previsões pré-evento elegíveis para registo.</p>
        ) : (
          <div className="espn-stats-grid">
            {ledgerSummary.map((item) => (
              <div className="espn-stat-row" key={item.sport}>
                <b>{item.sport}</b>
                <span>
                  {item.forecasts} registos · {item.settled} liquidados · {item.pending} pendentes
                </span>
                <b>{item.brier === null ? "Brier —" : `Brier ${item.brier.toFixed(3)}`}</b>
              </div>
            ))}
          </div>
        )}
      </div>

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
              {events.map((event) => (
                <MultiSportCard
                  key={event.id}
                  event={event}
                  summary={summariesMap[event.id] ?? null}
                  onSummaryLoaded={(s) =>
                    setSummariesMap((prev) => ({ ...prev, [event.id]: s }))
                  }
                  labelDate={labelDate}
                  slip={slip}
                  togglePick={togglePick}
                />
              ))}
            </div>
          )}

          {board && board.failedCompetitions.length > 0 && (
            <div className="notice-box">
              <Database size={16} />
              <span>
                Fontes opcionais sem resposta ou chave não configurada:{" "}
                {board.failedCompetitions.join(" · ")}. Todos os feeds ESPN ativos continuam disponíveis.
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
                      <p>Classificação oficial ESPN · registo, percentagem de vitórias e diferencial</p>
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Equipa</th>
                          <th>V</th>
                          <th>D</th>
                          <th>% Vit.</th>
                          <th>Média PF</th>
                          <th>Média PA</th>
                          <th>Dif.</th>
                          <th>Série</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.entries.map((row) => (
                          <tr key={`${group.name}-${row.team}`}>
                            <td className="mono-num">{row.rank ?? "—"}</td>
                            <td>
                              <strong>{row.team}</strong>
                            </td>
                            <td className="mono-num">{row.wins ?? "—"}</td>
                            <td className="mono-num">{row.losses ?? "—"}</td>
                            <td className="mono-num">
                              {row.winPct !== null ? `${(row.winPct * 100).toFixed(1)}%` : "—"}
                            </td>
                            <td className="mono-num">{row.avgFor ?? "—"}</td>
                            <td className="mono-num">{row.avgAgainst ?? "—"}</td>
                            <td className="mono-num">{row.differential ?? "—"}</td>
                            <td className="mono-num">{row.streak ?? "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "coverage" && (
        <div className="coverage-section">
          <h3>Cobertura e transparência das fontes multidesportivas</h3>
          <p className="card-body-text">
            Todas as ligas ESPN fornecem registos W-L oficiais, médias de pontuação, parciais por período, líderes estatísticos e cotações reais quando disponibilizadas. Nenhum número ou odd é inventado.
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
  onSummaryLoaded,
  labelDate,
  slip,
  togglePick,
}: {
  event: MultiSportEvent;
  summary: MultiSportEventSummary | null;
  onSummaryLoaded: (summary: MultiSportEventSummary) => void;
  labelDate: (value: string) => string;
  slip: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [councilOpen, setCouncilOpen] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const live = event.phase === "in";
  const finished = event.phase === "post";
  const councilVotes = event.analysis?.agentCouncil ?? [];
  const executedCouncil = councilVotes.filter((v) => v.status === "executed");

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
          {live ? `Em direto (${event.detail})` : finished ? "Terminado" : event.detail || "Agendado"}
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

      {event.linescores && (
        <div className="linescore-strip mono-num">
          <span>
            Parciais Casa: {event.linescores.home.join(" · ")}
          </span>
          <span>
            Fora: {event.linescores.away.join(" · ")}
          </span>
        </div>
      )}

      {event.odds && (
        <div className="card-meta-line">
          {event.odds.homeOdds && event.odds.awayOdds ? (
            <span className="mono-num">
              Odds ({event.odds.provider ?? "Operador"}): Casa{" "}
              <b>{event.odds.homeOdds.toFixed(2)}</b> · Fora{" "}
              <b>{event.odds.awayOdds.toFixed(2)}</b>
            </span>
          ) : null}
          {event.odds.details && <span>Handicap: {event.odds.details}</span>}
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
                prob: event.analysis?.modelProbHome ?? undefined,
              },
              {
                key: "2",
                selection: event.away,
                odds: event.odds.awayOdds,
                prob: event.analysis?.modelProbAway ?? undefined,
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

      {event.analysis && (
        <div className="multisport-analysis-box">
          <div className="clean-card-head">
            <span className="muted-label">
              Qualidade {event.analysis.reliabilityScore}/100 · Modelo em validação · {event.analysis.basis}
            </span>
          </div>
          {event.analysis.modelProbHome !== null &&
            event.analysis.modelProbAway !== null && (
              <p className="card-body-text mono-num">
                Modelo exploratório (em calibração): Casa <b>{pct(event.analysis.modelProbHome)}</b> · Fora{" "}
                <b>{pct(event.analysis.modelProbAway)}</b>
                {event.odds?.fairHome && event.odds?.fairAway
                  ? ` (Justa mercado: ${pct(event.odds.fairHome)} / ${pct(event.odds.fairAway)})`
                  : ""}
              </p>
            )}
          {event.analysis.bestPlay && event.analysis.bestEdge !== null && (
            <p className="text-positive mono-num compact-copy-sm">
              Valor detetado: {event.analysis.bestPlay} · Margem{" "}
              +{pct(event.analysis.bestEdge)} · Valor Esperado (EV){" "}
              {event.analysis.expectedValue !== null
                ? `+${pct(event.analysis.expectedValue)}`
                : "—"}{" "}
              · ¼-Kelly {pct(event.analysis.kellyFraction)}
            </p>
          )}
          {event.analysis.markovSets && (
            <p className="card-body-text mono-num compact-copy-sm">
              Markov Ténis: Set Casa <b>{pct(event.analysis.markovSets.setHome)}</b> · Fora{" "}
              <b>{pct(event.analysis.markovSets.setAway)}</b> · ~
              {event.analysis.markovSets.expectedSets.toFixed(2)} sets
            </p>
          )}
          <small className="muted-label">{event.analysis.paceNote}</small>

          {!live && event.analysis.preMatchStudy && event.analysis.preMatchStudy.bestPick && (
            <div className="multisport-live-study">
              <div className="clean-card-head">
                <span className="muted-label">
                  Estudo Pré-Jogo ({event.analysis.preMatchStudy.sportLabel})
                </span>
                <span className="muted-label mono-num">
                  {event.analysis.preMatchStudy.projectedTotal !== null
                    ? `Total est. ${event.analysis.preMatchStudy.projectedTotal}`
                    : "Em validação"}
                </span>
              </div>
              <p className="text-positive mono-num compact-copy-sm">
                ★ Principal leitura: {event.analysis.preMatchStudy.bestPick.market} —{" "}
                {event.analysis.preMatchStudy.bestPick.selection}
                {event.analysis.preMatchStudy.bestPick.probability !== null
                  ? ` (${pct(event.analysis.preMatchStudy.bestPick.probability)})`
                  : ""}
                {event.analysis.preMatchStudy.bestPick.fairOdds
                  ? ` · justa @${event.analysis.preMatchStudy.bestPick.fairOdds.toFixed(2)}`
                  : ""}
              </p>
              <p className="muted-inline">{event.analysis.preMatchStudy.bestPick.thesis}</p>
              {event.analysis.preMatchStudy.topOpportunities.length > 1 && (
                <p className="muted-inline mono-num compact-copy-xs">
                  Outros mercados:{" "}
                  {event.analysis.preMatchStudy.topOpportunities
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

          {live && event.analysis.liveStudy && (
            <div className="multisport-live-study">
              <div className="clean-card-head">
                <span className="muted-label">
                  Estudo ao Vivo ({event.analysis.liveStudy.sportLabel}) · Ritmo{" "}
                  {event.analysis.liveStudy.paceLabel}
                </span>
                <span className="muted-label mono-num">
                  {event.analysis.liveStudy.projectedTotal !== null
                    ? `Proj. total ${event.analysis.liveStudy.projectedTotal}`
                    : "Modelo em validação"}
                </span>
              </div>
              <p className="muted-inline">{event.analysis.liveStudy.stateSummary}</p>
              {event.analysis.liveStudy.bestPick && (
                <p className="text-positive mono-num compact-copy-sm">
                  ★ Melhor leitura: {event.analysis.liveStudy.bestPick.market} —{" "}
                  {event.analysis.liveStudy.bestPick.selection} (
                  {event.analysis.liveStudy.bestPick.leaningProb !== null
                    ? pct(event.analysis.liveStudy.bestPick.leaningProb)
                    : event.analysis.liveStudy.bestPick.basisLabel}
                  {event.analysis.liveStudy.bestPick.fairOdds
                    ? ` · justa @${event.analysis.liveStudy.bestPick.fairOdds.toFixed(2)}`
                    : ""}
                  ) · {event.analysis.liveStudy.bestPick.note}
                </p>
              )}
              {event.analysis.liveStudy.topOpportunities.length > 1 && (
                <p className="muted-inline mono-num compact-copy-xs">
                  Alternativas:{" "}
                  {event.analysis.liveStudy.topOpportunities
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

          {councilVotes.length > 0 && (
            <div className="mt-sm">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setCouncilOpen((v) => !v)}
              >
                <BrainCircuit size={14} />
                Conselho {executedCouncil.length}/{councilVotes.length} agentes
                {event.analysis.consensusHomePct !== null && event.analysis.consensusHomePct !== undefined
                  ? ` · ${event.analysis.consensusHomePct >= 50 ? `${event.home} ${event.analysis.consensusHomePct.toFixed(0)}%` : `${event.away} ${(100 - event.analysis.consensusHomePct).toFixed(0)}%`}`
                  : ""}
              </button>
              {councilOpen && (
                <div className="details-block mt-sm">
                  {councilVotes.map((v) => (
                    <div key={v.id} className="compact-copy-sm mb-xs">
                      <b>{v.agent}</b>{" "}
                      <span className="muted-inline">
                        ({v.status === "waiting" ? "em espera" : v.vote === "home" ? event.home : v.vote === "away" ? event.away : "Neutro"}
                        {v.status === "executed" && v.confidence > 0 ? ` · ${pct(v.confidence)}` : ""})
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
        event.analysis ||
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
                subtitle="Cruza probabilidades do modelo, odds justas, parciais e boletim do evento."
                ctaLabel="Analisar Evento com IA"
                buildContext={() =>
                  buildMultiSportAiContext({
                    event,
                    summary,
                  })
                }
              />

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
                    <div className="details-block">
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
                    </div>
                  )}
                  {summary.teamStats.length > 0 && (
                    <div className="details-block">
                      <strong>Comparativo estatístico de equipa</strong>
                      <div className="espn-stats-grid">
                        {summary.teamStats.slice(0, 8).map((st) => (
                          <div className="espn-stat-row" key={st.name}>
                            <b>{st.home}</b>
                            <span>{st.name}</span>
                            <b>{st.away}</b>
                          </div>
                        ))}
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
