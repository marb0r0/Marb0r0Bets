import { isAdmin } from "../lib/role";
import { useEffect, useMemo, useState } from "react";
import { Clock, Database, LayoutGrid, LayoutList, RefreshCw, Search, Table2, Trophy } from "lucide-react";
import { type LiveTelemetrySnapshot, type MatchDetail, type MatchView, forecastProbabilities } from "../lib/football";
import { runAgentsForBoard, runLiveMatchAgents, type LiveMatchAgentReport, type MatchAgentContext, type MatchAgentReport } from "../lib/agent-engine";
import { synthesizeLiveCouncil, synthesizePreMatchCouncil, type SuperiorAgentSynthesis } from "../lib/agent-intelligence";
import { calledOff } from "../lib/percentagem";
import { matchesTerms } from "../lib/pesquisa";
import { useKept } from "../hooks/useKept";
import { useAosPoucos } from "../hooks/useAosPoucos";
import { type AgentLearningState } from "../lib/agent-learning";
import { LeagueBoardView, QuantTableView, TacticalMuralView, TimelineBoardView } from "./MatchViews";
import { type SlipPick } from "../types";
import { useMotor } from "../hooks/useMotor";
import { MatchCard } from "./CartaoJogo";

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
  const [phase, setPhase] = useKept<"all" | "in" | "pre" | "post">("fase", "all");
  const [league, setLeague] = useKept("liga", "all");
  const [onlyWithOdds, setOnlyWithOdds] = useKept("odds", false);
  const [onlyConfluence, setOnlyConfluence] = useState(false);
  const [onlyConsensus75, setOnlyConsensus75] = useState(false);
  const [onlyEliteConviction, setOnlyEliteConviction] = useState(false);
  const [sortBy, setSortBy] = useKept<
    "kickoff" | "conviction" | "reliability" | "consensus" | "probability" | "ev"
  >("ordem", "kickoff");
  const [viewMode, setViewMode] = useKept<
    "cards" | "table" | "leagues" | "radar" | "timeline"
  >("vista", "cards");
  const [visibleLimit, setVisibleLimit] = useState(80);

  useEffect(() => {
    setVisibleLimit(80);
  }, [phase, league, onlyWithOdds, onlyConfluence, onlyConsensus75, onlyEliteConviction, sortBy, searchQuery, viewMode]);

  const leagues = useMemo(
    () => Array.from(new Set(matches.map((m) => m.league))).sort((a, b) => a.localeCompare(b)),
    [matches]
  );
  const searchTerm = searchQuery.trim();
  const filteredMatches = useMemo(
    () =>
      matches
        .filter(
          (match) =>
            (phase === "all" || (match.phase === phase && !(phase === "post" && calledOff(match.detail)))) &&
            (league === "all" || match.league === league) &&
            (!onlyWithOdds || Boolean(match.odds)) &&
            (!onlyConfluence || Boolean(match.consensus?.highConfluence)) &&
            matchesTerms(match, searchTerm)
        ),
    [matches, phase, league, onlyWithOdds, onlyConfluence, searchTerm]
  );
  const needsFullAnalysis =
    sortBy !== "kickoff" || onlyConsensus75 || onlyEliteConviction;
  // Na lista normal cada cartão faz o seu estudo quando é aberto; só a ordem e as outras vistas precisam de todos.
  const matchesToAnalyze = useMemo(
    () => (needsFullAnalysis ? filteredMatches : viewMode !== "cards" ? filteredMatches.slice(0, visibleLimit) : []),
    [needsFullAnalysis, viewMode, filteredMatches, visibleLimit]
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

  const motor = useMotor(matchesToAnalyze.length > 0);
  const preReportById = useMemo(() => {
    const map = new Map<string, MatchAgentReport>();
    if (!motor) return map;
    for (const r of motor.runAgentsForBoard(matchesToAnalyze, agentContexts, null, {
      liveDetails,
      learningState: agentLearningState,
    })) {
      map.set(r.matchId, r);
    }
    return map;
  }, [motor, matchesToAnalyze, agentContexts, liveDetails, agentLearningState]);

  const liveReportById = useMemo(() => {
    const map = new Map<string, LiveMatchAgentReport>();
    if (!motor) return map;
    for (const m of matchesToAnalyze) {
      if (m.phase !== "in") continue;
      map.set(
        m.id,
        motor.runLiveMatchAgents(m, liveDetails?.[m.id] ?? null, agentContexts?.[m.id] ?? null, undefined, {
          previousTelemetry: livePrevTelemetry?.[m.id] ?? null,
          degradedLiveCategories,
          learningState: agentLearningState,
        })
      );
    }
    return map;
  }, [motor, matchesToAnalyze, liveDetails, agentContexts, livePrevTelemetry, degradedLiveCategories, agentLearningState]);

  const councilById = useMemo(() => {
    const map = new Map<string, SuperiorAgentSynthesis>();
    if (!motor) return map;
    for (const m of matchesToAnalyze) {
      if (m.phase === "in") {
        const lr = liveReportById.get(m.id);
        if (lr) map.set(m.id, motor.synthesizeLiveCouncil(m, lr));
      } else {
        const pr = preReportById.get(m.id);
        if (pr) map.set(m.id, motor.synthesizePreMatchCouncil(m, pr, agentContexts?.[m.id] ?? null));
      }
    }
    return map;
  }, [motor, matchesToAnalyze, liveReportById, preReportById, agentContexts]);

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

  const drawn = useAosPoucos(viewMode === "cards" ? Math.min(visible.length, visibleLimit) : 0);
  const counts = useMemo(
    () => ({
      all: matches.length,
      in: matches.filter((m) => m.phase === "in").length,
      pre: matches.filter((m) => m.phase === "pre").length,
      post: matches.filter((m) => m.phase === "post" && !calledOff(m.detail)).length,
    }),
    [matches]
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
    <section className="games">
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
              placeholder="Procurar equipa ou liga"
              aria-label="Filtrar equipa ou liga"
            />
          </div>

          <select
            value={league}
            onChange={(e) => setLeague(e.target.value)}
            aria-label="Filtrar por competição"
          >
            <option value="all">Todas as competições</option>
            {leagues.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>

        </div>

        <details className="more-filters">
          <summary>Mais filtros e vistas</summary>
          <div className="more-filters-body">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Ordenar jogos"
          >
            <option value="kickoff">Por hora</option>
            <option value="conviction">Mais sinais a favor</option>
            <option value="reliability">Dados mais completos</option>
            <option value="consensus">Agentes mais de acordo</option>
            <option value="probability">Favorito mais provável</option>
            <option value="ev">Melhor preço</option>
          </select>

          <button
            type="button"
            className={onlyEliteConviction ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyEliteConviction((v) => !v)}
            aria-pressed={onlyEliteConviction}
            title="Mostrar apenas jogos com grau A+ ou A e pelo menos 4/6 portões de certeza verificados"
          >
            Muitos sinais a favor{matchesToAnalyze.length > 0 && ` (${eliteConvictionIds.size})`}
          </button>

          <button
            type="button"
            className={onlyConsensus75 ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyConsensus75((v) => !v)}
            aria-pressed={onlyConsensus75}
            title="Mostrar apenas jogos onde >75% dos agentes especialistas concordam"
          >
            Agentes de acordo{matchesToAnalyze.length > 0 && ` (${consensus75Ids.size})`}
          </button>

          <button
            type="button"
            className={onlyWithOdds ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyWithOdds(!onlyWithOdds)}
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
            Modelo e mercado de acordo
          </button>
      <div className="view-mode-bar" role="tablist" aria-label="Modo de visualização dos jogos">
        <div className="segmented-tabs view-mode-switcher">
          {(
            [
              { id: "cards", label: "Cartões", Icon: LayoutList },
              { id: "table", label: "Tabela", Icon: Table2 },
              { id: "leagues", label: "Por Liga", Icon: Trophy },
              { id: "radar", label: "Mosaico", Icon: LayoutGrid },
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
          </div>
        </details>

        {hasActiveFilters && (
          <div className="filter-result">
            <span>{visible.length} de {boardTotal} jogos</span>
            <button type="button" className="link-btn" onClick={resetAllFilters}>Limpar filtros</button>
          </div>
        )}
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
              {visible.slice(0, drawn).map((m) => (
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

      {isAdmin() && <div className="notice-box">
        <Database size={16} />
        <span>
          A ESPN é usada como fonte de calendário, resultados, 11 iniciais, acontecimentos e estatísticas publicadas. Odds podem não estar disponíveis em todas as competições.
        </span>
      </div>}
    </section>
  );
}
