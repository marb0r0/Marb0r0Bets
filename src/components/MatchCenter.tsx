import { timelineLinePt } from "../lib/timeline-text";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Clock,
  Crosshair,
  Database,
  LayoutGrid,
  LayoutList,
  RefreshCw,
  Search,
  ShieldCheck,
  Table2,
  Ticket,
  Trophy,
  Users,
} from "lucide-react";
import {
  loadMatchDetails,
  type LineupPlayer,
  type LiveTelemetrySnapshot,
  type MatchDetail,
  type MatchTimelineEvent,
  type MatchTimelineEventType,
  type MatchView,
  type TeamLineup,
  forecastProbabilities,
} from "../lib/football";
import {
  rankTopLiveOpportunities,
  runAgentsForBoard,
  runLiveMatchAgents,
  runMatchAgents,
  type LiveMatchAgentReport,
  type MatchAgentContext,
  type MatchAgentReport,
} from "../lib/agent-engine";
import {
  synthesizeLiveCouncil,
  synthesizePreMatchCouncil,
  type SuperiorAgentSynthesis,
} from "../lib/agent-intelligence";
import type { AgentLearningState } from "../lib/agent-learning";
import { loadHistoricalResults } from "../lib/historical-ledger";
import {
  buildMatchPropsForecast,
  loadMatchScorerAndTeamEvidence,
  type MatchScorerAndTeamEvidence,
  type PropCategorySection,
  type PropLineMarket,
} from "../lib/props-markets";
import LiveValueCalculator from "./LiveValueCalculator";
import BetclicOddsBox from "./BetclicOddsBox";
import {
  LeagueBoardView,
  QuantTableView,
  TacticalMuralView,
  TimelineBoardView,
} from "./MatchViews";
import { findBestEligiblePick, pct, type SlipPick } from "../types";

type MatchCenterProps = {
  matches: MatchView[];
  totalBoardMatches?: number;
  highlightedTeams: Record<string, string>;
  loading: boolean;
  statusLabel: string;
  refreshing: boolean;
  refresh: () => void;
  onNextDay?: () => void;
  agentContexts?: Record<string, MatchAgentContext | null>;
  liveDetails?: Record<string, MatchDetail>;
  livePrevTelemetry?: Record<string, LiveTelemetrySnapshot>;
  degradedLiveCategories?: string[];
  agentLearningState?: AgentLearningState | null;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onInspectMatch?: (matchId: string) => void;
};

const MARKET_GROUPS = [
  "Resultado",
  "Dupla hipótese",
  "Total de golos",
  "Ambas marcam",
  "Golos por equipa",
  "Baliza inviolada",
  "Vence a zero",
  "Handicap europeu",
  "Intervalo de golos",
] as const;

const EVENT_TYPE_LABEL: Record<MatchTimelineEventType, string> = {
  goal: "GOLO",
  "yellow-card": "AMARELO",
  "red-card": "VERMELHO",
  substitution: "SUBST.",
  var: "VAR",
  info: "LANCE",
};

export default function MatchCenter({
  matches,
  totalBoardMatches,
  highlightedTeams,
  loading,
  statusLabel,
  refreshing,
  refresh,
  onNextDay,
  agentContexts,
  liveDetails,
  livePrevTelemetry,
  degradedLiveCategories,
  agentLearningState,
  slip,
  togglePick,
  searchQuery,
  onSearchChange,
  onInspectMatch,
}: MatchCenterProps) {
  const [phase, setPhase] = useState<"all" | "in" | "pre" | "post">("all");
  const [league, setLeague] = useState("all");
  const [onlyWithOdds, setOnlyWithOdds] = useState(false);
  const [onlyConfluence, setOnlyConfluence] = useState(false);
  const [onlyConsensus75, setOnlyConsensus75] = useState(false);
  const [onlyEliteConviction, setOnlyEliteConviction] = useState(false);
  const [sortBy, setSortBy] = useState<
    "kickoff" | "conviction" | "reliability" | "consensus" | "probability" | "ev"
  >("kickoff");
  const [viewMode, setViewMode] = useState<
    "cards" | "table" | "leagues" | "radar" | "timeline"
  >("cards");
  const [visibleLimit, setVisibleLimit] = useState(80);

  useEffect(() => {
    setVisibleLimit(80);
  }, [phase, league, onlyWithOdds, onlyConfluence, onlyConsensus75, onlyEliteConviction, sortBy, searchQuery, viewMode]);

  const leagues = useMemo(
    () => Array.from(new Set(matches.map((m) => m.league))).sort((a, b) => a.localeCompare(b)),
    [matches]
  );
  const searchIndex = useMemo(
    () =>
      matches.map((match) => ({
        match,
        searchableText: `${match.home} ${match.away} ${match.league}`.toLowerCase(),
      })),
    [matches]
  );
  const searchTerm = searchQuery.trim().toLowerCase();
  const filteredMatches = useMemo(
    () =>
      searchIndex
        .filter(
          ({ match, searchableText }) =>
            (phase === "all" || match.phase === phase) &&
            (league === "all" || match.league === league) &&
            (!onlyWithOdds || Boolean(match.odds)) &&
            (!onlyConfluence || Boolean(match.consensus?.highConfluence)) &&
            (!searchTerm || searchableText.includes(searchTerm))
        )
        .map(({ match }) => match),
    [searchIndex, phase, league, onlyWithOdds, onlyConfluence, searchTerm]
  );
  const needsFullAnalysis =
    sortBy !== "kickoff" || onlyConsensus75 || onlyEliteConviction;
  const matchesToAnalyze = useMemo(
    () => (needsFullAnalysis ? filteredMatches : filteredMatches.slice(0, visibleLimit)),
    [needsFullAnalysis, filteredMatches, visibleLimit]
  );

  useEffect(() => {
    if (league !== "all" && matches.length > 0 && !leagues.includes(league)) {
      setLeague("all");
    }
  }, [league, leagues, matches.length]);

  useEffect(() => {
    if (phase !== "all" && matches.length > 0 && !matches.some((m) => m.phase === phase)) {
      setPhase("all");
    }
  }, [phase, matches]);

  const preReportById = useMemo(() => {
    const map = new Map<string, MatchAgentReport>();
    for (const r of runAgentsForBoard(matchesToAnalyze, agentContexts, null, {
      liveDetails,
      learningState: agentLearningState,
    })) {
      map.set(r.matchId, r);
    }
    return map;
  }, [matchesToAnalyze, agentContexts, liveDetails, agentLearningState]);

  const liveReportById = useMemo(() => {
    const map = new Map<string, LiveMatchAgentReport>();
    for (const m of matchesToAnalyze) {
      if (m.phase !== "in") continue;
      map.set(
        m.id,
        runLiveMatchAgents(m, liveDetails?.[m.id] ?? null, agentContexts?.[m.id] ?? null, undefined, {
          previousTelemetry: livePrevTelemetry?.[m.id] ?? null,
          degradedLiveCategories,
          learningState: agentLearningState,
        })
      );
    }
    return map;
  }, [matchesToAnalyze, liveDetails, agentContexts, livePrevTelemetry, degradedLiveCategories, agentLearningState]);

  const councilById = useMemo(() => {
    const map = new Map<string, SuperiorAgentSynthesis>();
    for (const m of matchesToAnalyze) {
      if (m.phase === "in") {
        const lr = liveReportById.get(m.id);
        if (lr) map.set(m.id, synthesizeLiveCouncil(m, lr));
      } else {
        const pr = preReportById.get(m.id);
        if (pr) map.set(m.id, synthesizePreMatchCouncil(m, pr, agentContexts?.[m.id] ?? null));
      }
    }
    return map;
  }, [matchesToAnalyze, liveReportById, preReportById, agentContexts]);

  const consensus75Ids = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, r] of preReportById.entries()) {
      if (r.agentConsensus.meetsThreshold75) ids.add(id);
    }
    return ids;
  }, [preReportById]);

  const eliteConvictionIds = useMemo(() => {
    const ids = new Set<string>();
    for (const [id, c] of councilById.entries()) {
      if (
        (c.convictionTier === "A+" || c.convictionTier === "A") &&
        c.certaintyGatesPassed >= 4
      ) {
        ids.add(id);
      }
    }
    return ids;
  }, [councilById]);

  const visible = useMemo(() => {
    const filtered = filteredMatches.filter(
      (m) =>
        (!onlyConsensus75 || consensus75Ids.has(m.id)) &&
        (!onlyEliteConviction || eliteConvictionIds.has(m.id))
    );
    if (sortBy === "kickoff") return filtered;
    return [...filtered].sort((a, b) => {
      const repA = preReportById.get(a.id);
      const repB = preReportById.get(b.id);
      if (sortBy === "conviction") {
        return (
          (councilById.get(b.id)?.convictionScore ?? 0) -
          (councilById.get(a.id)?.convictionScore ?? 0)
        );
      }
      if (sortBy === "reliability") {
        return (repB?.reliabilityScore ?? 0) - (repA?.reliabilityScore ?? 0);
      }
      if (sortBy === "consensus") {
        return (
          (repB?.agentConsensus.consensusPct ?? 0) - (repA?.agentConsensus.consensusPct ?? 0)
        );
      }
      if (sortBy === "probability") {
        const pA = Math.max(...Object.values(forecastProbabilities(a)));
        const pB = Math.max(...Object.values(forecastProbabilities(b)));
        return pB - pA;
      }
      const evA = repA?.preMatchStudy?.bestPick?.expectedValue ?? repA?.recommendation.expectedValue ?? -99;
      const evB = repB?.preMatchStudy?.bestPick?.expectedValue ?? repB?.recommendation.expectedValue ?? -99;
      return evB - evA;
    });
  }, [filteredMatches, onlyConsensus75, onlyEliteConviction, consensus75Ids, eliteConvictionIds, sortBy, preReportById, councilById]);

  const counts = useMemo(
    () => ({
      all: matches.length,
      in: matches.filter((m) => m.phase === "in").length,
      pre: matches.filter((m) => m.phase === "pre").length,
      post: matches.filter((m) => m.phase === "post").length,
    }),
    [matches]
  );

  const topLiveRanked = useMemo(
    () =>
      counts.in > 0
        ? rankTopLiveOpportunities(matches, liveDetails ?? {}, agentContexts ?? {}, {
            previousTelemetryByMatch: livePrevTelemetry,
            degradedLiveCategories,
            learningState: agentLearningState,
            minReliability: 52,
            limit: 3,
          })
        : [],
    [counts.in, matches, liveDetails, agentContexts, livePrevTelemetry, degradedLiveCategories, agentLearningState]
  );

  const boardTotal = totalBoardMatches ?? matches.length;
  const hasActiveFilters =
    phase !== "all" ||
    league !== "all" ||
    Boolean(searchQuery.trim()) ||
    onlyWithOdds ||
    onlyConfluence ||
    onlyConsensus75 ||
    onlyEliteConviction;
  const resetAllFilters = () => {
    setPhase("all");
    setLeague("all");
    onSearchChange("");
    setOnlyWithOdds(false);
    setOnlyConfluence(false);
    setOnlyConsensus75(false);
    setOnlyEliteConviction(false);
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Ao vivo · Calendário · Odds</span>
          <h2>Jogos e mercados</h2>
          <p>
            Filtra por estado, liga ou consenso. Abre qualquer encontro para o Raio-X completo.
          </p>
        </div>
        <div className="toolbar-actions">
          <span className="status-text">
            {hasActiveFilters && visible.length !== boardTotal
              ? `${statusLabel} · ${visible.length} de ${boardTotal} jogos (filtrado)`
              : `${statusLabel} · ${boardTotal} jogos`}
          </span>
          {hasActiveFilters && (
            <button type="button" className="ghost-btn" onClick={resetAllFilters}>
              Limpar filtros
            </button>
          )}
          <button type="button" className="secondary-btn" onClick={refresh} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? "spin" : ""} />
            {refreshing ? "A atualizar…" : "Atualizar"}
          </button>
        </div>
      </div>

      {topLiveRanked.length > 0 && (phase === "all" || phase === "in") && (
        <div className="subpanel-box mb-sm">
          <div className="clean-card-head">
            <span className="eyebrow">Destaques Live Agora</span>
            <span className="muted-inline mono-num">Top {topLiveRanked.length} por Score Estudo &amp; Telemetria</span>
          </div>
          <div className="card-meta-line">
            {topLiveRanked.map((item, idx) => (
              <button
                key={`mc-top-${item.match.id}`}
                type="button"
                className="ghost-btn mono-num"
                onClick={() => onInspectMatch?.(item.match.id)}
              >
                #{idx + 1} {item.match.home} vs {item.match.away}:{" "}
                <b>{item.bestPick.market}</b> ({pct(item.bestPick.probability)} · {item.bestPick.studyScore}/100)
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="filter-bar">
        <div className="segmented-tabs" role="tablist" aria-label="Estado dos jogos">
          {(
            [
              { id: "all", label: "Todos" },
              { id: "in", label: "Em direto" },
              { id: "pre", label: "Por começar" },
              { id: "post", label: "Terminados" },
            ] as const
          ).map((item) => (
            <button
              type="button"
              key={item.id}
              role="tab"
              aria-selected={phase === item.id}
              className={phase === item.id ? "seg-tab active" : "seg-tab"}
              onClick={() => setPhase(item.id)}
            >
              {item.label} <span className="tab-num">{counts[item.id]}</span>
            </button>
          ))}
        </div>

        <div className="filter-controls">
          <div className="inline-search">
            <Search size={15} />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filtrar equipa ou liga…"
              aria-label="Filtrar equipa ou liga"
            />
          </div>

          <select
            value={league}
            onChange={(e) => setLeague(e.target.value)}
            aria-label="Filtrar por competição"
          >
            <option value="all">Todas as competições ({leagues.length})</option>
            {leagues.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Ordenar jogos"
          >
            <option value="kickoff">Ordenar: Hora / Ordem ESPN</option>
            <option value="conviction">Ordenar: Convicção Conselho (A+ → D)</option>
            <option value="reliability">Ordenar: Fiabilidade</option>
            <option value="consensus">Ordenar: Acordo dos agentes</option>
            <option value="probability">Ordenar: Probabilidade 1X2</option>
            <option value="ev">Ordenar: Valor (+EV)</option>
          </select>

          <button
            type="button"
            className={onlyEliteConviction ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyEliteConviction((v) => !v)}
            aria-pressed={onlyEliteConviction}
            title="Mostrar apenas jogos com grau A+ ou A e pelo menos 4/6 portões de certeza verificados"
          >
            Mais sinais a favor A+/A ({eliteConvictionIds.size})
          </button>

          <button
            type="button"
            className={onlyConsensus75 ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyConsensus75((v) => !v)}
            aria-pressed={onlyConsensus75}
            title="Mostrar apenas jogos onde >75% dos agentes especialistas concordam"
          >
            Acordo &gt;75% ({consensus75Ids.size})
          </button>

          <button
            type="button"
            className={onlyWithOdds ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyWithOdds((v) => !v)}
            aria-pressed={onlyWithOdds}
          >
            Só com odds
          </button>

          <button
            type="button"
            className={onlyConfluence ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyConfluence((v) => !v)}
            aria-pressed={onlyConfluence}
            title="Jogos pré-jogo com histórico >=30j, acordo modelo-mercado >=80% e consenso >=52%"
          >
            Só Alta Confluência
          </button>
        </div>
      </div>

      <div className="view-mode-bar" role="tablist" aria-label="Modo de visualização dos jogos">
        <span className="view-mode-caption">Modo de visualização</span>
        <div className="segmented-tabs view-mode-switcher">
          {(
            [
              { id: "cards", label: "Cartões", Icon: LayoutList },
              { id: "table", label: "Tabela", Icon: Table2 },
              { id: "leagues", label: "Por Liga", Icon: Trophy },
              { id: "radar", label: "Mural", Icon: LayoutGrid },
              { id: "timeline", label: "Cronologia", Icon: Clock },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={viewMode === id}
              className={viewMode === id ? "seg-tab active" : "seg-tab"}
              onClick={() => setViewMode(id)}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {loading && !visible.length ? (
        <div className="skeleton-grid" aria-label="A consultar os scoreboards da ESPN">
          {[0, 1, 2, 3].map((idx) => (
            <div className="skeleton-card" key={idx}>
              <div className="skeleton-line w-40" />
              <div className="skeleton-line w-85" />
              <div className="skeleton-line w-65" />
            </div>
          ))}
        </div>
      ) : !visible.length ? (
        <div className="empty-box">
          <div className="stack-sm">
            <span>
              {(totalBoardMatches ?? matches.length) > 0
                ? `Não existem jogos visíveis com os filtros atuais (${totalBoardMatches ?? matches.length} jogos carregados no dia).`
                : "Sem jogos disponíveis para esta data neste momento."}
            </span>
            <div className="card-foot-actions">
              {(phase !== "all" ||
                league !== "all" ||
                Boolean(searchQuery.trim()) ||
                onlyWithOdds ||
                onlyConfluence ||
                onlyConsensus75 ||
                onlyEliteConviction) && (
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setPhase("all");
                    setLeague("all");
                    onSearchChange("");
                    setOnlyWithOdds(false);
                    setOnlyConfluence(false);
                    setOnlyConsensus75(false);
                    setOnlyEliteConviction(false);
                  }}
                >
                  Limpar filtros
                </button>
              )}
              <button
                type="button"
                className="secondary-btn"
                onClick={refresh}
                disabled={refreshing}
              >
                <RefreshCw size={14} className={refreshing ? "spin" : ""} />
                {refreshing ? "A atualizar…" : "Atualizar agora"}
              </button>
              {(totalBoardMatches ?? matches.length) === 0 && onNextDay && (
                <button type="button" className="secondary-btn" onClick={onNextDay}>
                  Ver dia seguinte
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {viewMode === "cards" && (
            <div className="match-list">
              {visible.slice(0, visibleLimit).map((m) => (
                <MatchCard
                  key={m.id}
                  match={m}
                  slip={slip}
                  togglePick={togglePick}
                  highlightedTeam={highlightedTeams[m.id]}
                  context={agentContexts?.[m.id] ?? null}
                  externalDetail={liveDetails?.[m.id] ?? null}
                  previousTelemetry={livePrevTelemetry?.[m.id] ?? null}
                  degradedLiveCategories={degradedLiveCategories}
                  learningState={agentLearningState}
                  precomputedReport={preReportById.get(m.id) ?? null}
                  precomputedCouncil={councilById.get(m.id) ?? null}
                  onInspectMatch={onInspectMatch}
                />
              ))}
            </div>
          )}

          {viewMode === "table" && (
            <QuantTableView
              matches={visible.slice(0, visibleLimit)}
              highlightedTeams={highlightedTeams}
              preReportById={preReportById}
              liveReportById={liveReportById}
              councilById={councilById}
              slip={slip}
              togglePick={togglePick}
              onInspectMatch={onInspectMatch}
            />
          )}

          {viewMode === "leagues" && (
            <LeagueBoardView
              matches={visible.slice(0, visibleLimit)}
              highlightedTeams={highlightedTeams}
              preReportById={preReportById}
              liveReportById={liveReportById}
              councilById={councilById}
              slip={slip}
              togglePick={togglePick}
              onInspectMatch={onInspectMatch}
            />
          )}

          {viewMode === "radar" && (
            <TacticalMuralView
              matches={visible.slice(0, visibleLimit)}
              highlightedTeams={highlightedTeams}
              preReportById={preReportById}
              liveReportById={liveReportById}
              councilById={councilById}
              slip={slip}
              togglePick={togglePick}
              onInspectMatch={onInspectMatch}
            />
          )}

          {viewMode === "timeline" && (
            <TimelineBoardView
              matches={visible.slice(0, visibleLimit)}
              highlightedTeams={highlightedTeams}
              preReportById={preReportById}
              liveReportById={liveReportById}
              councilById={councilById}
              slip={slip}
              togglePick={togglePick}
              onInspectMatch={onInspectMatch}
            />
          )}
          {visible.length > visibleLimit && (
            <div className="pagination-bar">
              <span className="muted-inline mono-num">
                A mostrar {Math.min(visibleLimit, visible.length)} de {visible.length} jogos
              </span>
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setVisibleLimit((n) => n + 60)}
              >
                Mostrar mais jogos (+60)
              </button>
            </div>
          )}
        </>
      )}

      <div className="notice-box">
        <Database size={16} />
        <span>
          A ESPN é usada como fonte de calendário, resultados, 11 iniciais, acontecimentos e estatísticas publicadas. Odds podem não estar disponíveis em todas as competições.
        </span>
      </div>
    </section>
  );
}

function renderPlayerBadges(p: LineupPlayer) {
  const markers: Array<{ label: string; cls: string }> = [];
  if (p.goals > 0) markers.push({ label: p.goals > 1 ? `${p.goals}G` : "Golo", cls: "is-goal" });
  if (p.yellowCard) markers.push({ label: "Amarelo", cls: "is-yellow" });
  if (p.redCard) markers.push({ label: "Vermelho", cls: "is-red" });
  if (p.subbedOut) markers.push({ label: "Saiu", cls: "is-sub" });
  if (p.subbedIn) markers.push({ label: "Entrou", cls: "is-subin" });
  return markers;
}

function LineupColumn({ lineup, fallbackName }: { lineup: TeamLineup | null; fallbackName: string }) {
  if (!lineup) {
    return (
      <div className="lineup-team-col">
        <div className="lineup-team-head">
          <strong>{fallbackName}</strong>
          <span className="muted-inline">Sem 11 publicado</span>
        </div>
        <div className="empty-box">
          A ESPN ainda não disponibilizou o onze oficial para esta equipa.
        </div>
      </div>
    );
  }
  return (
    <div className="lineup-team-col">
      <div className="lineup-team-head">
        <strong>{lineup.team}</strong>
        <span className="lineup-formation mono-num">
          {lineup.formation ? `Tática ${lineup.formation}` : `${lineup.starters.length} titulares`}
        </span>
      </div>
      {lineup.starters.length > 0 ? (
        <div className="lineup-players-list">
          {lineup.starters.map((p) => {
            const badges = renderPlayerBadges(p);
            return (
              <div className="lineup-player-row" key={`st-${p.id}-${p.name}`}>
                <span className="lineup-jersey mono-num">{p.jersey || "—"}</span>
                <span className="lineup-name">{p.name}</span>
                {p.position && <span className="lineup-pos">{p.position}</span>}
                {badges.length > 0 && (
                  <span className="lineup-markers">
                    {badges.map((b, i) => (
                      <span key={i} className={`live-event-badge ${b.cls}`}>
                        {b.label}
                      </span>
                    ))}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="muted-inline">Titulares por confirmar.</div>
      )}

      {lineup.substitutes.length > 0 && (
        <div className="lineup-bench">
          <span className="lineup-bench-label">Suplentes ({lineup.substitutes.length})</span>
          <div className="lineup-players-list compact">
            {lineup.substitutes.map((p) => {
              const badges = renderPlayerBadges(p);
              return (
                <div className="lineup-player-row" key={`sub-${p.id}-${p.name}`}>
                  <span className="lineup-jersey mono-num">{p.jersey || "—"}</span>
                  <span className="lineup-name">{p.name}</span>
                  {p.position && <span className="lineup-pos">{p.position}</span>}
                  {badges.length > 0 && (
                    <span className="lineup-markers">
                      {badges.map((b, i) => (
                        <span key={i} className={`live-event-badge ${b.cls}`}>
                          {b.label}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function MatchCard({
  match: m,
  slip,
  togglePick,
  highlightedTeam,
  context = null,
  externalDetail = null,
  previousTelemetry = null,
  degradedLiveCategories,
  learningState = null,
  precomputedReport = null,
  precomputedCouncil = null,
  onInspectMatch,
}: {
  match: MatchView;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  highlightedTeam?: string;
  context?: MatchAgentContext | null;
  externalDetail?: MatchDetail | null;
  previousTelemetry?: LiveTelemetrySnapshot | null;
  degradedLiveCategories?: string[];
  learningState?: AgentLearningState | null;
  precomputedReport?: MatchAgentReport | null;
  precomputedCouncil?: SuperiorAgentSynthesis | null;
  onInspectMatch?: (matchId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [detailTab, setDetailTab] = useState<"live-agents" | "markets" | "stats" | "timeline" | "lineups">(
    m.phase === "in" ? "lineups" : "markets"
  );
  const [detail, setDetail] = useState<MatchDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [propEvidence, setPropEvidence] = useState<MatchScorerAndTeamEvidence | null>(null);
  const [loadingPropsEvidence, setLoadingPropsEvidence] = useState(false);

  const activeDetail = useMemo(() => {
    if (!detail) return externalDetail;
    if (!externalDetail) return detail;
    return Date.parse(externalDetail.updatedAt) >= Date.parse(detail.updatedAt)
      ? externalDetail
      : detail;
  }, [detail, externalDetail]);

  const topMarket = findBestEligiblePick(m);
  const liveReport = useMemo(
    () =>
      m.phase === "in"
        ? runLiveMatchAgents(m, activeDetail, context, undefined, {
            previousTelemetry: previousTelemetry ?? null,
            degradedLiveCategories,
            learningState,
          })
        : null,
    [m, activeDetail, context, previousTelemetry, degradedLiveCategories, learningState]
  );
  const liveForecast = liveReport?.forecast ?? null;
  const agentReport = useMemo(
    () =>
      precomputedReport ??
      (m.phase === "pre"
        ? runMatchAgents(m, context, null, { liveDetail: activeDetail, learningState })
        : null),
    [precomputedReport, m, context, activeDetail, learningState]
  );
  // Sem odds os agentes ajustam o modelo: a barra e o texto mostram o mesmo número.
  const forecast = (m.phase === "pre" && agentReport?.probabilities) || forecastProbabilities(m);

  const cardPropsForecast = useMemo(() => {
    if (!expanded) return agentReport?.propsForecast ?? liveReport?.propsForecast ?? null;
    const historicalResults =
      typeof window === "undefined" ? [] : loadHistoricalResults(window.localStorage);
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
      evidence: propEvidence,
    });
  }, [expanded, m, agentReport, liveReport, liveForecast, activeDetail, context, propEvidence]);

  const cardPropLinesCount = cardPropsForecast
    ? cardPropsForecast.corners.lines.length +
      cardPropsForecast.shotsOnTarget.lines.length +
      cardPropsForecast.cards.lines.length +
      cardPropsForecast.goalscorers.players.length
    : 0;

  const inFlightDetailKeyRef = useRef<string | null>(null);
  const attemptedDetailKeysRef = useRef<Set<string>>(new Set());
  const attemptedPropKeysRef = useRef<Set<string>>(new Set());

  // Auto-load live match details on mount for Starting XI & live events even before expanding
  useEffect(() => {
    if (m.phase !== "in" || activeDetail) return;
    const key = `in:${m.leagueId}:${m.id}`;
    if (inFlightDetailKeyRef.current === key || attemptedDetailKeysRef.current.has(key)) return;
    attemptedDetailKeysRef.current.add(key);
    inFlightDetailKeyRef.current = key;
    let active = true;
    setLoadingDetail(true);
    void loadMatchDetails(m.leagueId, m.id, "in")
      .then((value) => {
        if (active) setDetail(value);
      })
      .finally(() => {
        if (inFlightDetailKeyRef.current === key) inFlightDetailKeyRef.current = null;
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [m.id, m.leagueId, m.phase, activeDetail]);

  useEffect(() => {
    if (!expanded || activeDetail) return;
    const key = `${m.phase}:${m.leagueId}:${m.id}`;
    if (inFlightDetailKeyRef.current === key || attemptedDetailKeysRef.current.has(key)) return;
    attemptedDetailKeysRef.current.add(key);
    inFlightDetailKeyRef.current = key;
    let active = true;
    setLoadingDetail(true);
    void loadMatchDetails(m.leagueId, m.id, m.phase)
      .then((value) => {
        if (active) setDetail(value);
      })
      .finally(() => {
        if (inFlightDetailKeyRef.current === key) inFlightDetailKeyRef.current = null;
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [expanded, activeDetail, m.id, m.leagueId, m.phase]);

  useEffect(() => {
    if (!expanded || detailTab !== "markets" || propEvidence) return;
    const key = `${m.leagueId}:${m.home}:${m.away}`;
    if (attemptedPropKeysRef.current.has(key)) return;
    attemptedPropKeysRef.current.add(key);
    let active = true;
    setLoadingPropsEvidence(true);
    void loadMatchScorerAndTeamEvidence(m.leagueId, m.home, m.away)
      .then((data) => {
        if (active) setPropEvidence(data);
      })
      .finally(() => {
        if (active) setLoadingPropsEvidence(false);
      });
    return () => {
      active = false;
    };
  }, [expanded, detailTab, propEvidence, m.leagueId, m.home, m.away]);

  const kickoffTime = new Date(m.kickoff).toLocaleTimeString("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const phaseText =
    m.phase === "in" ? "Em direto" : m.phase === "post" ? "Terminado" : "Por começar";

  const hasLineups = Boolean(
    activeDetail?.lineups.home?.starters.length || activeDetail?.lineups.away?.starters.length
  );
  const recentKeyEvents = useMemo(
    () =>
      (activeDetail?.timeline ?? [])
        .filter((e) => e.type !== "info")
        .slice(-4)
        .reverse(),
    [activeDetail]
  );

  return (
    <article
      className={
        m.phase === "in"
          ? "match-card is-live"
          : m.phase === "post"
            ? "match-card is-finished"
            : "match-card"
      }
    >
      <button
        type="button"
        className="match-header-btn"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <div className="match-meta-col">
          <span className="match-league">{m.league}</span>
          <span className="match-time">
            {m.phase === "in" ? m.detail || "Em direto" : kickoffTime}
          </span>
        </div>

        <div className="match-teams-col">
          <div className="match-team-line">
            <span className={highlightedTeam === m.home ? "goal-highlight" : ""}>
              {m.home}
            </span>
            <span className="vs-sep">vs</span>
            <span className={highlightedTeam === m.away ? "goal-highlight" : ""}>
              {m.away}
            </span>
          </div>
          <div className="match-submeta">
            <span>
              xG estimado {m.homeXg.toFixed(2)} – {m.awayXg.toFixed(2)}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {m.modelSource === "historical-strength"
                ? `Força histórica (${m.historicalMatches} jogos)`
                : "Forma recente"}
            </span>
            {agentReport?.agentConsensus.meetsThreshold75 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="consensus75-inline mono-num">
                  Agentes de acordo no {agentReport.agentConsensus.topOutcome} ({agentReport.agentConsensus.consensusPct.toFixed(0)}% dos votos)
                </span>
              </>
            )}
            {agentReport?.trustDiagnostics && (
              <>
                <span aria-hidden="true">·</span>
                <span className="mono-num">
                  Confiab. {agentReport.trustDiagnostics.overallTrustScore}/100
                </span>
              </>
            )}
            {precomputedCouncil && (
              <>
                <span aria-hidden="true">·</span>
                <span className="mono-num">
                  Conselho {precomputedCouncil.convictionTier} ({precomputedCouncil.certaintyGatesPassed}/{precomputedCouncil.certaintyGatesTotal} portões · Piso ≥{pct(precomputedCouncil.certaintyFloorProb)})
                </span>
              </>
            )}
            {m.consensus && (
              <>
                <span aria-hidden="true">·</span>
                <span className={m.consensus.highConfluence ? "text-positive" : ""}>
                  {m.consensus.highConfluence ? "Alta confluência" : `Acordo ${pct(m.consensus.marketAgreement)}`}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="match-score-col">
          <strong className="score-digits">
            {m.phase === "pre" ? "— : —" : `${m.homeScore ?? 0} – ${m.awayScore ?? 0}`}
          </strong>
          <span className={`state-text state-${m.phase}`}>{phaseText}</span>
        </div>

        <ChevronDown
          size={16}
          className={expanded ? "chevron-icon rotated" : "chevron-icon"}
        />
      </button>

      {/* Live Snapshot Strip: Starting XI status + Latest Goals, Cards, Substitutions */}
      {m.phase === "in" && (hasLineups || recentKeyEvents.length > 0) && (
        <div className="live-ticker-strip">
          {hasLineups && (
            <div className="live-lineup-pill">
              <Users size={13} />
              <span>
                11 Iniciais:{" "}
                <b>{activeDetail?.lineups.home?.formation ?? `${activeDetail?.lineups.home?.starters.length ?? 0} jog.`}</b>{" "}
                vs{" "}
                <b>{activeDetail?.lineups.away?.formation ?? `${activeDetail?.lineups.away?.starters.length ?? 0} jog.`}</b>
              </span>
            </div>
          )}
          {recentKeyEvents.map((ev: MatchTimelineEvent) => (
            <div className="live-ticker-item" key={`tick-${ev.id}`}>
              <span className={`live-event-badge is-${ev.type}`}>
                {ev.clock || "LIVE"} · {EVENT_TYPE_LABEL[ev.type]}
              </span>
              <span className="live-ticker-text">
                {timelineLinePt(ev.text, ev.team)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Visual 1X2 Probability Strip */}
      <div className="prob-strip">
        <div className="prob-bar" aria-label="Distribuição de probabilidade 1X2">
          <div
            className="prob-seg prob-home"
            style={{ width: `${(forecast.home * 100).toFixed(1)}%` }}
          />
          <div
            className="prob-seg prob-draw"
            style={{ width: `${(forecast.draw * 100).toFixed(1)}%` }}
          />
          <div
            className="prob-seg prob-away"
            style={{ width: `${(forecast.away * 100).toFixed(1)}%` }}
          />
        </div>
        <div className="prob-labels">
          <span>1 ({m.home}): <b>{pct(forecast.home)}</b></span>
          <span>X (Empate): <b>{pct(forecast.draw)}</b></span>
          <span>2 ({m.away}): <b>{pct(forecast.away)}</b></span>
        </div>
        {m.consensus && m.phase === "pre" && (
          <div className="consensus-line mono-num">
            <span>
              Só o nosso modelo (acordo com o mercado {pct(m.consensus.marketAgreement)}):
            </span>
            <span>
              1 <b>{pct(m.modelRaw.home)}</b> · X <b>{pct(m.modelRaw.draw)}</b> · 2{" "}
              <b>{pct(m.modelRaw.away)}</b>
            </span>
          </div>
        )}
      </div>

      {/* Odds Strip + Eligible Pick */}
      <div className="match-footer-bar">
        <div className="eligible-summary">
          {m.phase === "in" && liveForecast && liveReport ? (
            (() => {
              const study = liveReport.liveStudy;
              const bestPick = study?.bestPick ?? null;
              return (
                <>
                  <span className="eligible-kicker">
                    Estudo Live ({liveReport.supervisor.decision} · Fiab. {liveReport.reliabilityScore}/100{study ? ` · Ritmo ${study.paceLabel}` : ""}) · Min. {liveForecast.minute}
                    {liveForecast.addedMinutesEstimate ? ` (+${liveForecast.addedMinutesEstimate}' est.)` : ""}
                  </span>
                  <strong>
                    {bestPick
                      ? `Melhor prognóstico (${bestPick.category}): ${bestPick.market} (${pct(bestPick.probability)}${bestPick.fairOdds ? ` · justa @${bestPick.fairOdds.toFixed(2)}` : ""}) — ${bestPick.selection}`
                      : `Final projetado ${liveForecast.projectedFinal.home.toFixed(2)} – ${liveForecast.projectedFinal.away.toFixed(2)} · ${liveForecast.bestMarket ? `${liveForecast.bestMarket.name} (${pct(liveForecast.bestMarket.probability)})` : "Em observação"}`}
                  </strong>
                  <small>
                    {liveForecast.varFreezeAlert
                      ? "VAR ativo: sinal em pausa até confirmação do lance."
                      : !liveForecast.scoreReconciled
                        ? "Marcador em reconciliação com timeline ESPN."
                        : bestPick
                          ? `${bestPick.thesis}${study && study.topOpportunities.length > 1 ? ` · Outras: ${study.topOpportunities.slice(1, 3).map((o) => `${o.market} (${pct(o.probability)})`).join(" | ")}` : ""}`
                          : liveForecast.momentumNote ?? "Probabilidades justas do modelo ao vivo; sem odds live externas."}
                  </small>
                </>
              );
            })()
          ) : agentReport && agentReport.agentConsensus.meetsThreshold75 ? (
            <>
              <span className="eligible-kicker">
                Agentes de acordo: {agentReport.agentConsensus.votesForTop} de {agentReport.agentConsensus.decisiveVotes} · Fiabilidade {agentReport.reliabilityScore}/100
              </span>
              <strong>{agentReport.recommendation.headline}</strong>
              <small>{agentReport.recommendation.reasons[0]}</small>
            </>
          ) : agentReport && (agentReport.recommendation.action === "apostar" || agentReport.recommendation.action === "apoio_principal") ? (
            <>
              <span className="eligible-kicker">
                Veredicto dos agentes · Fiabilidade {agentReport.reliabilityScore}/100
              </span>
              <strong>{agentReport.recommendation.headline}</strong>
              <small>{agentReport.recommendation.reasons[0]}</small>
            </>
          ) : agentReport?.preMatchStudy?.bestPick ? (
            (() => {
              const prePick = agentReport.preMatchStudy.bestPick;
              const alt = agentReport.preMatchStudy.topOpportunities.slice(1, 3);
              return (
                <>
                  <span className="eligible-kicker">
                    Estudo Multi-Mercado ({prePick.category}) · Score {prePick.studyScore}/100 · Fiab. {agentReport.reliabilityScore}/100
                  </span>
                  <strong>
                    {prePick.market} — {prePick.selection} · {pct(prePick.probability)}
                    {prePick.bookOdds ? ` @ ${prePick.bookOdds.toFixed(2)}` : prePick.fairOdds ? ` (justa @${prePick.fairOdds.toFixed(2)})` : ""}
                  </strong>
                  <small>
                    {prePick.thesis}
                    {alt.length > 0 ? ` · Alt.: ${alt.map((o) => `${o.market} (${pct(o.probability)})`).join(" | ")}` : ""}
                  </small>
                </>
              );
            })()
          ) : topMarket ? (
            <>
              <span className="eligible-kicker">
                Melhor probabilidade (Odd &gt; 1,40 · limiar {topMarket.minimumProbability}%)
              </span>
              <strong>
                {topMarket.name} · {pct(topMarket.probability)} à odd {topMarket.odds.toFixed(2)}
              </strong>
              {agentReport?.recommendation.reasons[1] && (
                <small>{agentReport.recommendation.headline} — {agentReport.recommendation.reasons[1]}</small>
              )}
            </>
          ) : (
            <span className="eligible-empty">
              {m.phase !== "pre"
                ? "Jogo iniciado ou terminado — sem seleção pré-jogo."
                : !m.odds
                  ? "Sem odds 1X2 publicadas pela fonte."
                  : agentReport?.recommendation.headline ?? "Nenhuma seleção com odd superior a 1,40."}
            </span>
          )}
        </div>

        <div className="match-footer-actions">
          {m.phase === "pre" && m.odds && (
            <div className="odds-pick-group" aria-label={`Odds 1X2 ${m.book ?? "ESPN"}`}>
              {(
                [
                  { key: "1", selection: m.home, odds: m.odds.home },
                  { key: "X", selection: "Empate", odds: m.odds.draw },
                  { key: "2", selection: m.away, odds: m.odds.away },
                ] as const
              ).map((opt) => {
                const prob =
                  opt.key === "1"
                    ? forecast.home
                    : opt.key === "X"
                      ? forecast.draw
                      : forecast.away;
                const pick: SlipPick = {
                  id: `${m.id}:${opt.key}`,
                  matchId: m.id,
                  match: `${m.home} vs ${m.away}`,
                  league: m.league,
                  market: `${opt.key} · ${opt.selection}`,
                  selection: opt.selection,
                  odds: opt.odds,
                  probability: prob,
                };
                const active = slip.some((item) => item.id === pick.id);
                return (
                  <button
                    type="button"
                    key={opt.key}
                    className={active ? "odd-btn selected" : "odd-btn"}
                    onClick={() => togglePick(pick)}
                    aria-pressed={active}
                    title={active ? "Remover do boletim" : "Adicionar ao boletim"}
                  >
                    <span>{opt.key}</span>
                    <strong>{opt.odds.toFixed(2)}</strong>
                  </button>
                );
              })}
            </div>
          )}

          {onInspectMatch && (
            <button
              type="button"
              className="secondary-btn xray-trigger-btn"
              onClick={() => onInspectMatch(m.id)}
              title="Abrir Raio-X completo do jogo (Matriz, Agentes, CLV, Onzes)"
            >
              <Crosshair size={14} />
              Raio-X
            </button>
          )}
        </div>
      </div>

      {m.phase === "pre" && <BetclicOddsBox match={m} slip={slip} togglePick={togglePick} />}

      {/* Expandable Match Drawer */}
      {expanded && (
        <div className="match-drawer">
          <div className="drawer-tabs" role="tablist">
            {(m.phase === "in" || hasLineups) && (
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "lineups"}
                className={detailTab === "lineups" ? "drawer-tab active" : "drawer-tab"}
                onClick={() => setDetailTab("lineups")}
              >
                11 Iniciais {hasLineups ? `(${(activeDetail?.lineups.home?.starters.length ?? 0) + (activeDetail?.lineups.away?.starters.length ?? 0)})` : ""}
              </button>
            )}
            {m.phase === "in" && liveReport && (
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "live-agents"}
                className={detailTab === "live-agents" ? "drawer-tab active" : "drawer-tab"}
                onClick={() => setDetailTab("live-agents")}
              >
                Agentes Live ({liveReport.executedAgents}/{liveReport.totalAgents})
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === "timeline"}
              className={detailTab === "timeline" ? "drawer-tab active" : "drawer-tab"}
              onClick={() => setDetailTab("timeline")}
            >
              Acontecimentos {activeDetail ? `(${activeDetail.timeline.length})` : ""}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === "stats"}
              className={detailTab === "stats" ? "drawer-tab active" : "drawer-tab"}
              onClick={() => setDetailTab("stats")}
            >
              Estatísticas ESPN {activeDetail ? `(${activeDetail.statistics.length})` : ""}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === "markets"}
              className={detailTab === "markets" ? "drawer-tab active" : "drawer-tab"}
              onClick={() => setDetailTab("markets")}
            >
              Mercados calculados ({m.markets.length + cardPropLinesCount})
            </button>
          </div>

          {detailTab === "live-agents" && liveReport && (
            <div className="drawer-body">
              <div className="notice-box mb-sm">
                <ShieldCheck size={15} />
                <span>
                  <strong>Supervisor Live ({liveReport.supervisor.decision}):</strong>{" "}
                  {liveReport.supervisor.headline} — {liveReport.supervisor.reason}
                </span>
              </div>
              {liveReport.liveStudy && (
                <div className="subpanel-box">
                  <h4>
                    Estudo Multi-Mercado ao Vivo · Ritmo {liveReport.liveStudy.paceLabel} (×{liveReport.liveStudy.paceRatio.toFixed(2)})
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
                                {idx === 0 && <span className="lead-pick-tag">Destaque</span>}
                                {opp.market} — {opp.selection}
                              </strong>
                              <span>
                                {opp.category} · {opp.thesis}
                              </span>
                            </div>
                            <div className="signal-nums">
                              <b className={idx === 0 ? "text-positive" : undefined}>
                                {pct(opp.probability)} {opp.fairOdds ? `(justa @${opp.fairOdds.toFixed(2)})` : ""}
                              </b>
                              <span>
                                Score {opp.studyScore}/100 · Δ {opp.liveShiftPp >= 0 ? "+" : ""}{opp.liveShiftPp.toFixed(1)} p.p.
                              </span>
                              {opp.fairOdds !== null && (
                                <button
                                  type="button"
                                  className={liveInSlip ? "secondary-btn signal-slip-btn" : "primary-btn signal-slip-btn"}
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
                                      sport: "football",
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
                <div className="my-sm">
                  <LiveValueCalculator
                    match={m}
                    study={liveReport.liveStudy}
                    reliabilityScore={liveReport.reliabilityScore}
                  />
                </div>
              )}
              <div className="reliability-pillars mono-num mb-sm">
                <span>Total {liveReport.reliabilityScore}/100 ({liveReport.reliabilityBreakdown.grade})</span>
                <span>Telemetria {liveReport.reliabilityBreakdown.telemetryScore}/30</span>
                <span>Prior {liveReport.reliabilityBreakdown.priorScore}/20</span>
                <span>Maturação {liveReport.reliabilityBreakdown.maturityScore}/20</span>
                <span>Sync {liveReport.reliabilityBreakdown.syncScore}/15</span>
                <span>Integridade {liveReport.reliabilityBreakdown.integrityScore}/15</span>
              </div>
              <div className="agent-vote-list">
                {liveReport.votes.map((v) => (
                  <div className="agent-vote-row" key={v.id}>
                    <span className="agent-vote-name">{v.agent}</span>
                    <span className={`agent-vote-tag vote-${v.vote}`}>
                      {v.status === "waiting" ? "Espera" : v.vote}
                    </span>
                    <span className="agent-vote-reason">{v.reason}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {detailTab === "lineups" && (
            <div className="drawer-body">
              {loadingDetail && !activeDetail ? (
                <div className="empty-box">A carregar 11 iniciais da ESPN…</div>
              ) : !hasLineups ? (
                <div className="empty-box">
                  Onzes iniciais oficiais ainda não publicados pela ESPN para este jogo.
                </div>
              ) : (
                <div className="lineups-grid">
                  <LineupColumn lineup={activeDetail?.lineups.home ?? null} fallbackName={m.home} />
                  <LineupColumn lineup={activeDetail?.lineups.away ?? null} fallbackName={m.away} />
                </div>
              )}
            </div>
          )}

          {detailTab === "markets" && (
            <div className="drawer-body">
              {m.phase === "pre" && agentReport?.preMatchStudy && agentReport.preMatchStudy.topOpportunities.length > 0 && (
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
                      const slipId = `${m.id}:pre:${opp.id}`;
                      const inSlip = slip.some((s) => s.id === slipId);
                      const effectiveOdd = opp.bookOdds ?? opp.fairOdds;
                      const oddSource: "book" | "fair" = opp.bookOdds !== null ? "book" : "fair";
                      return (
                        <div className="signal-row" key={opp.id}>
                          <div className="signal-main">
                            <strong className={idx === 0 ? "text-positive" : undefined}>
                              {idx === 0 && <span className="lead-pick-tag">Destaque</span>}
                              {opp.market} — {opp.selection}
                            </strong>
                            <span>{opp.category} · {opp.thesis}</span>
                          </div>
                          <div className="signal-nums">
                            <b className={idx === 0 ? "text-positive" : undefined}>
                              {pct(opp.probability)}
                              {opp.bookOdds ? ` @${opp.bookOdds.toFixed(2)}` : opp.fairOdds ? ` (justa @${opp.fairOdds.toFixed(2)})` : ""}
                            </b>
                            <span>
                              Score {opp.studyScore}/100 ({opp.confidenceLabel})
                              {opp.expectedValue !== null ? ` · EV ${opp.expectedValue >= 0 ? "+" : ""}${(opp.expectedValue * 100).toFixed(1)}%` : ""}
                            </span>
                            {effectiveOdd !== null && (
                              <button
                                type="button"
                                className={inSlip ? "secondary-btn signal-slip-btn" : "primary-btn signal-slip-btn"}
                                onClick={() =>
                                  togglePick({
                                    id: slipId,
                                    matchId: m.id,
                                    match: `${m.home} vs ${m.away}`,
                                    league: m.league,
                                    market: opp.market,
                                    selection: opp.selection,
                                    odds: effectiveOdd,
                                    oddsSource: oddSource,
                                    probability: opp.probability,
                                    sport: "football",
                                  })
                                }
                              >
                                <Ticket size={12} />
                                {inSlip
                                  ? "No Boletim"
                                  : oddSource === "book"
                                    ? `Boletim @${effectiveOdd.toFixed(2)}`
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

              {cardPropsForecast && (
                <div className="subpanel-box">
                  <div className="clean-card-head">
                    <h4>
                      Mercados Especiais (Cantos · Remates Enq. · Cartões · Jogador a Marcar)
                    </h4>
                    <span className="muted-inline">
                      {loadingPropsEvidence
                        ? "A carregar plantel e médias ESPN…"
                        : "Odds justas (editáveis no Boletim)"}
                    </span>
                  </div>
                  <div className="props-xray-grid">
                    {(
                      [
                        { title: "Cantos", section: cardPropsForecast.corners },
                        { title: "Remates enquadrados", section: cardPropsForecast.shotsOnTarget },
                        { title: "Cartões amarelos", section: cardPropsForecast.cards },
                      ] as Array<{ title: string; section: PropCategorySection }>
                    ).map(({ title, section }) => (
                      <div className="props-section-card" key={`card-${title}`}>
                        <div className="clean-card-head">
                          <strong>{title}</strong>
                          {section.available && section.expectedTotal !== null && (
                            <span className="muted-inline mono-num">
                              Esp. {section.expectedHome?.toFixed(1)}–{section.expectedAway?.toFixed(1)} ({section.expectedTotal.toFixed(1)})
                            </span>
                          )}
                        </div>
                        {!section.available ? (
                          <small className="muted-inline">{section.note}</small>
                        ) : (
                          <div className="props-lines-list">
                            {section.lines.slice(0, 4).map((line: PropLineMarket) => {
                              const propSlipId = `${m.id}:prop:${line.id}`;
                              const inSlip = slip.some((s) => s.id === propSlipId);
                              return (
                                <div className="props-line-row" key={`card-line-${line.id}`}>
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
                                    {inSlip ? "No Boletim" : `+ @${line.fairOdds.toFixed(2)}`}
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
                        {onInspectMatch && (
                          <button
                            type="button"
                            className="link-btn compact-link-btn"
                            onClick={() => onInspectMatch(m.id)}
                          >
                            Ver todos no Raio-X
                          </button>
                        )}
                      </div>
                      {!cardPropsForecast.goalscorers.available ? (
                        <small className="muted-inline">
                          {loadingPropsEvidence
                            ? "A consultar plantéis e golos reais ESPN…"
                            : cardPropsForecast.goalscorers.note}
                        </small>
                      ) : (
                        <div className="props-lines-list">
                          {cardPropsForecast.goalscorers.players.slice(0, 5).map((line) => {
                            const propSlipId = `${m.id}:prop:${line.id}`;
                            const inSlip = slip.some((s) => s.id === propSlipId);
                            return (
                              <div className="props-line-row" key={`card-sc-${line.id}`}>
                                <div className="props-line-meta">
                                  <span>{line.selection}</span>
                                  <small className="mono-num">
                                    {line.playerInfo?.team} · {pct(line.probability)} · justa @{line.fairOdds.toFixed(2)}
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
                                  {inSlip ? "No Boletim" : `+ @${line.fairOdds.toFixed(2)}`}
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

              <p className="drawer-note">
                {m.modelSource === "historical-strength"
                  ? `Estimativa baseada em ${m.historicalMatches} resultados anteriores da mesma competição, com força ofensiva/defensiva e fator casa/fora.`
                  : "Histórico insuficiente; foi usado o modelo de forma recente. Jogos futuros nunca entram no cálculo."}
              </p>
              <div className="market-groups-grid">
                {MARKET_GROUPS.map((group) => {
                  const groupItems = m.markets.filter((x) => x.group === group);
                  if (!groupItems.length) return null;
                  return (
                    <div className="market-group-box" key={group}>
                      <h4>{group}</h4>
                      <div className="market-kv-list">
                        {groupItems.map((item) => (
                          <div className="market-kv" key={item.name}>
                            <span>{item.name}</span>
                            <b>{pct(item.probability)}</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="drawer-note">
                <ShieldCheck size={14} /> Estimativas derivadas da distribuição de marcadores; não são odds nem garantias.
              </p>
            </div>
          )}

          {detailTab === "stats" && (
            <div className="drawer-body">
              {loadingDetail && !activeDetail ? (
                <div className="empty-box">A carregar estatísticas da ESPN…</div>
              ) : activeDetail?.status === "unavailable" ? (
                <div className="empty-box">Resumo detalhado indisponível neste momento.</div>
              ) : !activeDetail?.statistics.length ? (
                <div className="empty-box">
                  Sem estatísticas adicionais publicadas para este jogo. Não são preenchidos valores em falta.
                </div>
              ) : (
                <div className="stats-category-list">
                  {Array.from(new Set(activeDetail.statistics.map((x) => x.category))).map(
                    (category) => (
                      <div key={category} className="stats-cat-block">
                        <h4>{category}</h4>
                        <div className="espn-stats-grid">
                          {activeDetail.statistics
                            .filter((x) => x.category === category)
                            .map((stat, statIdx) => (
                              <div className="espn-stat-row" key={`${category}:${stat.name}:${statIdx}`}>
                                <b>{stat.home}</b>
                                <span>{stat.name}</span>
                                <b>{stat.away}</b>
                              </div>
                            ))}
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {detailTab === "timeline" && (
            <div className="drawer-body">
              {loadingDetail && !activeDetail ? (
                <div className="empty-box">A carregar acontecimentos do jogo…</div>
              ) : !activeDetail?.timeline.length ? (
                <div className="empty-box">Sem acontecimentos publicados no resumo deste jogo.</div>
              ) : (
                <div className="timeline-list">
                  {activeDetail.timeline.slice(-20).map((event) => (
                    <div className="timeline-item" key={event.id}>
                      <strong>{event.clock || "—"}</strong>
                      <span className={`live-event-badge is-${event.type}`}>
                        {EVENT_TYPE_LABEL[event.type]}
                      </span>
                      <span className="timeline-event-text">
                        {timelineLinePt(event.text, event.team)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

