import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Database, RefreshCw, Search, ShieldCheck } from "lucide-react";
import {
  calculateLiveForecast,
  loadMatchDetails,
  type MatchDetail,
  type MatchView,
} from "../lib/football";
import { findBestEligiblePick, pct, type SlipPick } from "../types";

type MatchCenterProps = {
  matches: MatchView[];
  highlightedTeams: Record<string, string>;
  loading: boolean;
  statusLabel: string;
  refreshing: boolean;
  refresh: () => void;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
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

export default function MatchCenter({
  matches,
  highlightedTeams,
  loading,
  statusLabel,
  refreshing,
  refresh,
  slip,
  togglePick,
  searchQuery,
  onSearchChange,
}: MatchCenterProps) {
  const [phase, setPhase] = useState<"all" | "in" | "pre" | "post">("all");
  const [league, setLeague] = useState("all");
  const [onlyWithOdds, setOnlyWithOdds] = useState(false);

  const leagues = useMemo(
    () => Array.from(new Set(matches.map((m) => m.league))).sort((a, b) => a.localeCompare(b)),
    [matches]
  );

  const visible = useMemo(
    () =>
      matches.filter(
        (m) =>
          (phase === "all" || m.phase === phase) &&
          (league === "all" || m.league === league) &&
          (!onlyWithOdds || Boolean(m.odds))
      ),
    [matches, phase, league, onlyWithOdds]
  );

  const counts = {
    all: matches.length,
    in: matches.filter((m) => m.phase === "in").length,
    pre: matches.filter((m) => m.phase === "pre").length,
    post: matches.filter((m) => m.phase === "post").length,
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <span className="eyebrow">Live · Calendário · Probabilidades</span>
          <h2>Jogos e mercados</h2>
          <p>
            Filtra por estado ou competição, analisa as probabilidades 1X2 e expande qualquer encontro para consultar mercados secundários e estatísticas ESPN.
          </p>
        </div>
        <div className="toolbar-actions">
          <span className="status-text">{statusLabel} · {matches.length} jogos</span>
          <button type="button" className="secondary-btn" onClick={refresh} disabled={refreshing}>
            <RefreshCw size={14} className={refreshing ? "spin" : ""} />
            {refreshing ? "A atualizar…" : "Atualizar"}
          </button>
        </div>
      </div>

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

          <button
            type="button"
            className={onlyWithOdds ? "toggle-btn active" : "toggle-btn"}
            onClick={() => setOnlyWithOdds((v) => !v)}
            aria-pressed={onlyWithOdds}
          >
            Só com odds
          </button>
        </div>
      </div>

      {loading && !visible.length ? (
        <div className="empty-box">A consultar os scoreboards da ESPN…</div>
      ) : !visible.length ? (
        <div className="empty-box">
          Não existem jogos que correspondam aos filtros selecionados.
        </div>
      ) : (
        <div className="match-list">
          {visible.slice(0, 120).map((m) => (
            <MatchCard
              key={m.id}
              match={m}
              slip={slip}
              togglePick={togglePick}
              highlightedTeam={highlightedTeams[m.id]}
            />
          ))}
        </div>
      )}

      <div className="notice-box">
        <Database size={16} />
        <span>
          A ESPN é usada como fonte de calendário, resultados e estatísticas publicadas. Odds podem não estar disponíveis em todas as competições.
        </span>
      </div>
    </section>
  );
}

export function MatchCard({
  match: m,
  slip,
  togglePick,
  highlightedTeam,
}: {
  match: MatchView;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  highlightedTeam?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [detailTab, setDetailTab] = useState<"markets" | "stats" | "timeline">("markets");
  const [detail, setDetail] = useState<MatchDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const topMarket = findBestEligiblePick(m);
  const liveForecast = m.phase === "in" ? calculateLiveForecast(m, detail?.statistics) : null;

  useEffect(() => {
    if (!expanded || detail) return;
    let active = true;
    setLoadingDetail(true);
    void loadMatchDetails(m.leagueId, m.id, m.phase)
      .then((value) => {
        if (active) setDetail(value);
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [expanded, detail, m.id, m.leagueId, m.phase]);

  const kickoffTime = new Date(m.kickoff).toLocaleTimeString("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const phaseText =
    m.phase === "in" ? "Em direto" : m.phase === "post" ? "Terminado" : "Por começar";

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

      {/* Visual 1X2 Probability Strip */}
      <div className="prob-strip">
        <div className="prob-bar" aria-label="Distribuição de probabilidade 1X2">
          <div
            className="prob-seg prob-home"
            style={{ width: `${(m.modelRaw.home * 100).toFixed(1)}%` }}
          />
          <div
            className="prob-seg prob-draw"
            style={{ width: `${(m.modelRaw.draw * 100).toFixed(1)}%` }}
          />
          <div
            className="prob-seg prob-away"
            style={{ width: `${(m.modelRaw.away * 100).toFixed(1)}%` }}
          />
        </div>
        <div className="prob-labels">
          <span>1 ({m.home}): <b>{pct(m.modelRaw.home)}</b></span>
          <span>X (Empate): <b>{pct(m.modelRaw.draw)}</b></span>
          <span>2 ({m.away}): <b>{pct(m.modelRaw.away)}</b></span>
        </div>
      </div>

      {/* Odds Strip + Eligible Pick */}
      <div className="match-footer-bar">
        <div className="eligible-summary">
          {m.phase === "in" && liveForecast ? (
            <>
              <span className="eligible-kicker">Projeção live · Min. {liveForecast.minute}</span>
              <strong>
                Final projetado {liveForecast.projectedFinal.home.toFixed(2)} – {liveForecast.projectedFinal.away.toFixed(2)} ·{" "}
                {liveForecast.bestMarket ? `${liveForecast.bestMarket.name} (${pct(liveForecast.bestMarket.probability)})` : "—"}
              </strong>
              <small>Sem odds live verificadas; não tratar como recomendação.</small>
            </>
          ) : topMarket ? (
            <>
              <span className="eligible-kicker">
                Melhor probabilidade (Odd &gt; 1,40 · limiar {topMarket.minimumProbability}%)
              </span>
              <strong>
                {topMarket.name} · {pct(topMarket.probability)} à odd {topMarket.odds.toFixed(2)}
              </strong>
            </>
          ) : (
            <span className="eligible-empty">
              {m.phase !== "pre"
                ? "Jogo iniciado ou terminado — sem seleção pré-jogo."
                : !m.odds
                  ? "Sem odds 1X2 publicadas pela fonte."
                  : "Nenhuma seleção com odd superior a 1,40."}
            </span>
          )}
        </div>

        {m.phase === "pre" && m.odds && (
          <div className="odds-pick-group" aria-label={`Odds 1X2 ${m.book ?? "ESPN"}`}>
            {(
              [
                { key: "1", selection: m.home, odds: m.odds.home },
                { key: "X", selection: "Empate", odds: m.odds.draw },
                { key: "2", selection: m.away, odds: m.odds.away },
              ] as const
            ).map((opt) => {
              const pick: SlipPick = {
                id: `${m.id}:${opt.key}`,
                matchId: m.id,
                match: `${m.home} vs ${m.away}`,
                league: m.league,
                market: `${opt.key} · ${opt.selection}`,
                selection: opt.selection,
                odds: opt.odds,
              };
              const active = slip.some((item) => item.id === pick.id);
              return (
                <button
                  type="button"
                  key={opt.key}
                  className={active ? "odd-btn selected" : "odd-btn"}
                  onClick={() => togglePick(pick)}
                  aria-pressed={active}
                  title={active ? "Remover do boletim virtual" : "Adicionar ao boletim virtual"}
                >
                  <span>{opt.key}</span>
                  <strong>{opt.odds.toFixed(2)}</strong>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Expandable Match Drawer */}
      {expanded && (
        <div className="match-drawer">
          <div className="drawer-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === "markets"}
              className={detailTab === "markets" ? "drawer-tab active" : "drawer-tab"}
              onClick={() => setDetailTab("markets")}
            >
              Mercados calculados ({m.markets.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === "stats"}
              className={detailTab === "stats" ? "drawer-tab active" : "drawer-tab"}
              onClick={() => setDetailTab("stats")}
            >
              Estatísticas ESPN {detail ? `(${detail.statistics.length})` : ""}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === "timeline"}
              className={detailTab === "timeline" ? "drawer-tab active" : "drawer-tab"}
              onClick={() => setDetailTab("timeline")}
            >
              Eventos {detail ? `(${detail.timeline.length})` : ""}
            </button>
          </div>

          {detailTab === "markets" && (
            <div className="drawer-body">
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
              {loadingDetail ? (
                <div className="empty-box">A carregar estatísticas da ESPN…</div>
              ) : detail?.status === "unavailable" ? (
                <div className="empty-box">Resumo detalhado indisponível neste momento.</div>
              ) : !detail?.statistics.length ? (
                <div className="empty-box">
                  Sem estatísticas adicionais publicadas para este jogo. Não são preenchidos valores em falta.
                </div>
              ) : (
                <div className="stats-category-list">
                  {Array.from(new Set(detail.statistics.map((x) => x.category))).map(
                    (category) => (
                      <div key={category} className="stats-cat-block">
                        <h4>{category}</h4>
                        <div className="espn-stats-grid">
                          {detail.statistics
                            .filter((x) => x.category === category)
                            .map((stat) => (
                              <div className="espn-stat-row" key={stat.name}>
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
              {loadingDetail ? (
                <div className="empty-box">A carregar linha temporal…</div>
              ) : !detail?.timeline.length ? (
                <div className="empty-box">Sem acontecimentos publicados no resumo deste jogo.</div>
              ) : (
                <div className="timeline-list">
                  {detail.timeline.slice(-12).map((event) => (
                    <div className="timeline-item" key={event.id}>
                      <strong>{event.clock || "—"}</strong>
                      <span>
                        {event.text}
                        {event.team ? ` · ${event.team}` : ""}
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
