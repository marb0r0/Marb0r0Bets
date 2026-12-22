import { Clock, Crosshair, Trophy } from "lucide-react";
import type { LiveMatchAgentReport, MatchAgentReport } from "../lib/agent-engine";
import type { SuperiorAgentSynthesis } from "../lib/agent-intelligence";
import { forecastProbabilities, type MatchView } from "../lib/football";
import { findBestEligiblePick, pct, type SlipPick } from "../types";

export type MatchBoardViewProps = {
  matches: MatchView[];
  highlightedTeams: Record<string, string>;
  preReportById: Map<string, MatchAgentReport>;
  liveReportById: Map<string, LiveMatchAgentReport>;
  councilById: Map<string, SuperiorAgentSynthesis>;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  onInspectMatch?: (matchId: string) => void;
};

function formatKickoffTime(kickoff: string): string {
  return new Date(kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatRelativeCountdown(kickoff: string): string {
  const diffMin = Math.round((Date.parse(kickoff) - Date.now()) / 60000);
  if (!Number.isFinite(diffMin)) return "";
  if (diffMin <= 0) return "A iniciar";
  if (diffMin < 60) return `em ${diffMin} min`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return m > 0 ? `em ${h}h ${m}m` : `em ${h}h`;
}

function tierColorClass(tier?: string): string {
  if (tier === "A+" || tier === "A") return "is-elite";
  if (tier === "B") return "is-tactical";
  if (tier === "C") return "is-watch";
  return "is-abstain";
}

function getMatchSummarySignal(
  m: MatchView,
  preReport?: MatchAgentReport,
  liveReport?: LiveMatchAgentReport
): {
  title: string;
  meta: string;
  positive: boolean;
} {
  if (m.phase === "in" && liveReport) {
    const bp = liveReport.liveStudy?.bestPick;
    if (bp) {
      return {
        title: `${bp.market} — ${bp.selection}`,
        meta: `${pct(bp.probability)} · Score ${bp.studyScore}/100`,
        positive: bp.studyScore >= 68,
      };
    }
    return {
      title: liveReport.supervisor.headline,
      meta: `Fiab. Live ${liveReport.reliabilityScore}/100`,
      positive: false,
    };
  }
  const studyPick = preReport?.preMatchStudy?.bestPick;
  if (studyPick) {
    const evStr =
      studyPick.expectedValue !== null
        ? ` · EV ${studyPick.expectedValue >= 0 ? "+" : ""}${(studyPick.expectedValue * 100).toFixed(1)}%`
        : "";
    return {
      title: `${studyPick.market} · ${studyPick.selection}`,
      meta: `${pct(studyPick.probability)}${studyPick.bookOdds ? ` @${studyPick.bookOdds.toFixed(2)}` : ""}${evStr}`,
      positive: (studyPick.expectedValue ?? 0) > 0 || studyPick.studyScore >= 72,
    };
  }
  const topMarket = findBestEligiblePick(m);
  if (topMarket) {
    return {
      title: topMarket.name,
      meta: `${pct(topMarket.probability)} @${topMarket.odds.toFixed(2)}`,
      positive: false,
    };
  }
  return {
    title: preReport?.recommendation.headline ?? "Sem sinal destacado",
    meta: m.odds ? `Fiab. ${preReport?.reliabilityScore ?? 0}/100` : "Sem odds publicadas",
    positive: false,
  };
}

function QuickOddsButtons({
  match: m,
  slip,
  togglePick,
  compact = false,
}: {
  match: MatchView;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  compact?: boolean;
}) {
  if (m.phase !== "pre" || !m.odds) {
    return (
      <span className="muted-inline mono-num">
        {m.phase === "in" ? "Ao vivo" : m.phase === "post" ? "Fechado" : "Sem odds"}
      </span>
    );
  }
  return (
    <div
      className={compact ? "odds-pick-group is-compact" : "odds-pick-group"}
      aria-label={`Odds 1X2 ${m.book ?? "ESPN"}`}
    >
      {(
        [
          { key: "1", selection: m.home, odds: m.odds.home, prob: forecastProbabilities(m).home },
          { key: "X", selection: "Empate", odds: m.odds.draw, prob: forecastProbabilities(m).draw },
          { key: "2", selection: m.away, odds: m.odds.away, prob: forecastProbabilities(m).away },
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
          probability: opt.prob,
        };
        const active = slip.some((item) => item.id === pick.id);
        return (
          <button
            type="button"
            key={opt.key}
            className={active ? "odd-btn selected" : "odd-btn"}
            onClick={() => togglePick(pick)}
            aria-pressed={active}
            title={active ? "Remover do boletim" : `Adicionar ${opt.key} @${opt.odds.toFixed(2)} ao boletim`}
          >
            <span>{opt.key}</span>
            <strong>{opt.odds.toFixed(2)}</strong>
          </button>
        );
      })}
    </div>
  );
}

/* ── View 2: Tabela Quantitativa (Institutional Screener) ──────────────── */
export function QuantTableView({
  matches,
  highlightedTeams,
  preReportById,
  liveReportById,
  councilById,
  slip,
  togglePick,
  onInspectMatch,
}: MatchBoardViewProps) {
  return (
    <div className="table-wrap quant-table-wrap">
      <table className="data-table quant-match-table">
        <thead>
          <tr>
            <th>Estado</th>
            <th>Jogo &amp; Liga</th>
            <th>Placar</th>
            <th>xG (C–F)</th>
            <th>Modelo 1 / X / 2</th>
            <th>Conselho Agentes</th>
            <th>Melhor Sinal</th>
            <th>Odds 1X2 (Boletim)</th>
            <th className="text-right">Ação</th>
          </tr>
        </thead>
        <tbody>
          {matches.map((m) => {
            const pre = preReportById.get(m.id);
            const live = liveReportById.get(m.id);
            const council = councilById.get(m.id);
            const sig = getMatchSummarySignal(m, pre, live);
            const probs =
              m.phase === "in" && live?.forecast
                ? live.forecast.probabilities
                : forecastProbabilities(m);

            return (
              <tr
                key={`qt-${m.id}`}
                className={m.phase === "in" ? "quant-row is-live" : "quant-row"}
              >
                <td className="mono-num">
                  <span className={`state-text state-${m.phase}`}>
                    {m.phase === "in"
                      ? m.detail || "Direto"
                      : m.phase === "post"
                        ? "Fim"
                        : formatKickoffTime(m.kickoff)}
                  </span>
                </td>
                <td>
                  <div className="quant-match-cell">
                    <strong className="quant-teams-title">
                      <span className={highlightedTeams[m.id] === m.home ? "goal-highlight" : ""}>
                        {m.home}
                      </span>{" "}
                      vs{" "}
                      <span className={highlightedTeams[m.id] === m.away ? "goal-highlight" : ""}>
                        {m.away}
                      </span>
                    </strong>
                    <span className="quant-league-sub">{m.league}</span>
                  </div>
                </td>
                <td className="mono-num quant-score-cell">
                  {m.phase === "pre" ? "— : —" : `${m.homeScore ?? 0}–${m.awayScore ?? 0}`}
                </td>
                <td className="mono-num">
                  {m.homeXg.toFixed(2)}–{m.awayXg.toFixed(2)}
                </td>
                <td className="mono-num">
                  {(probs.home * 100).toFixed(0)}% / {(probs.draw * 100).toFixed(0)}% /{" "}
                  {(probs.away * 100).toFixed(0)}%
                </td>
                <td>
                  {council ? (
                    <div className="quant-council-cell mono-num">
                      <span className={`tier-inline-mark ${tierColorClass(council.convictionTier)}`}>
                        {council.convictionTier}
                      </span>
                      <span>
                        {council.topOutcome ?? "—"} · {council.certaintyGatesPassed}/{council.certaintyGatesTotal} · Piso ≥{pct(council.certaintyFloorProb)}
                      </span>
                    </div>
                  ) : (
                    <span className="muted-inline">—</span>
                  )}
                </td>
                <td>
                  <div className="quant-signal-cell">
                    <strong className={sig.positive ? "text-positive" : undefined}>
                      {sig.title}
                    </strong>
                    <span className="mono-num">{sig.meta}</span>
                  </div>
                </td>
                <td>
                  <QuickOddsButtons match={m} slip={slip} togglePick={togglePick} compact />
                </td>
                <td className="text-right">
                  {onInspectMatch && (
                    <button
                      type="button"
                      className="secondary-btn xray-trigger-btn"
                      onClick={() => onInspectMatch(m.id)}
                    >
                      <Crosshair size={13} />
                      Raio-X
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ── View 3: Por Liga (Competition-Grouped Board) ──────────────────────── */
export function LeagueBoardView({
  matches,
  highlightedTeams,
  preReportById,
  liveReportById,
  councilById,
  slip,
  togglePick,
  onInspectMatch,
}: MatchBoardViewProps) {
  const groups = Array.from(
    matches.reduce((map, m) => {
      const list = map.get(m.league) ?? [];
      list.push(m);
      map.set(m.league, list);
      return map;
    }, new Map<string, MatchView[]>())
  ).sort((a, b) => {
    const liveA = a[1].filter((x) => x.phase === "in").length;
    const liveB = b[1].filter((x) => x.phase === "in").length;
    if (liveB !== liveA) return liveB - liveA;
    return b[1].length - a[1].length || a[0].localeCompare(b[0]);
  });

  return (
    <div className="league-board-stack">
      {groups.map(([leagueName, leagueMatches]) => {
        const liveCount = leagueMatches.filter((m) => m.phase === "in").length;
        const consensus75Count = leagueMatches.filter(
          (m) => preReportById.get(m.id)?.agentConsensus.meetsThreshold75
        ).length;
        const avgXg =
          leagueMatches.reduce((sum, m) => sum + m.homeXg + m.awayXg, 0) /
          Math.max(1, leagueMatches.length);

        return (
          <section className="league-board-group" key={`lg-${leagueName}`}>
            <header className="league-board-head">
              <div className="league-board-title">
                <Trophy size={15} />
                <strong>{leagueName}</strong>
              </div>
              <div className="league-board-kpis mono-num">
                <span>{leagueMatches.length} jogos</span>
                {liveCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-positive">{liveCount} em direto</span>
                  </>
                )}
                {consensus75Count > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{consensus75Count} com acordo &gt;75%</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>xG médio {avgXg.toFixed(2)}</span>
              </div>
            </header>

            <div className="league-board-rows">
              {leagueMatches.map((m) => {
                const pre = preReportById.get(m.id);
                const live = liveReportById.get(m.id);
                const council = councilById.get(m.id);
                const sig = getMatchSummarySignal(m, pre, live);
                return (
                  <div
                    className={m.phase === "in" ? "league-match-row is-live" : "league-match-row"}
                    key={`lgr-${m.id}`}
                  >
                    <div className="league-row-time mono-num">
                      <span className={`state-text state-${m.phase}`}>
                        {m.phase === "in"
                          ? m.detail || "Direto"
                          : m.phase === "post"
                            ? "Fim"
                            : formatKickoffTime(m.kickoff)}
                      </span>
                      {m.phase !== "pre" && (
                        <strong>
                          {m.homeScore ?? 0}–{m.awayScore ?? 0}
                        </strong>
                      )}
                    </div>

                    <div className="league-row-main">
                      <div className="league-row-teams">
                        <span className={highlightedTeams[m.id] === m.home ? "goal-highlight" : ""}>
                          {m.home}
                        </span>
                        <span className="vs-sep">vs</span>
                        <span className={highlightedTeams[m.id] === m.away ? "goal-highlight" : ""}>
                          {m.away}
                        </span>
                      </div>
                      <div className="league-row-sub mono-num">
                        {council && (
                          <>
                            <span className={`tier-inline-mark ${tierColorClass(council.convictionTier)}`}>
                              {council.convictionTier}
                            </span>
                            <span>
                              Consenso {council.consensusPct.toFixed(0)}% ({council.topOutcome ?? "—"})
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className={sig.positive ? "text-positive" : undefined}>
                          {sig.title} ({sig.meta})
                        </span>
                      </div>
                    </div>

                    <div className="league-row-actions">
                      <QuickOddsButtons match={m} slip={slip} togglePick={togglePick} compact />
                      {onInspectMatch && (
                        <button
                          type="button"
                          className="secondary-btn xray-trigger-btn"
                          onClick={() => onInspectMatch(m.id)}
                        >
                          <Crosshair size={13} />
                          Raio-X
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* ── View 4: Mural Tático (Trading-Desk Matrix Grid) ───────────────────── */
export function TacticalMuralView({
  matches,
  highlightedTeams,
  preReportById,
  liveReportById,
  councilById,
  slip,
  togglePick,
  onInspectMatch,
}: MatchBoardViewProps) {
  return (
    <div className="tactical-radar-grid">
      {matches.map((m) => {
        const pre = preReportById.get(m.id);
        const live = liveReportById.get(m.id);
        const council = councilById.get(m.id);
        const sig = getMatchSummarySignal(m, pre, live);
        const probs =
          m.phase === "in" && live?.forecast
            ? live.forecast.probabilities
            : forecastProbabilities(m);

        return (
          <article
            key={`tm-${m.id}`}
            className={m.phase === "in" ? "mural-tile is-live" : "mural-tile"}
          >
            <div className="mural-tile-head">
              <span className="mural-league">{m.league}</span>
              <span className={`state-text state-${m.phase} mono-num`}>
                {m.phase === "in"
                  ? m.detail || "Direto"
                  : m.phase === "post"
                    ? "Terminado"
                    : formatKickoffTime(m.kickoff)}
              </span>
            </div>

            <div className="mural-score-row">
              <div className="mural-teams">
                <strong className={highlightedTeams[m.id] === m.home ? "goal-highlight" : undefined}>
                  {m.home}
                </strong>
                <strong className={highlightedTeams[m.id] === m.away ? "goal-highlight" : undefined}>
                  {m.away}
                </strong>
              </div>
              <div className="mural-digits mono-num">
                {m.phase === "pre" ? (
                  <span className="muted-inline">
                    xG {m.homeXg.toFixed(1)}–{m.awayXg.toFixed(1)}
                  </span>
                ) : (
                  <>
                    <span>{m.homeScore ?? 0}</span>
                    <span>{m.awayScore ?? 0}</span>
                  </>
                )}
              </div>
            </div>

            <div className="mural-prob-block">
              <div className="prob-bar" aria-label="Probabilidade 1X2">
                <div className="prob-seg prob-home" style={{ width: `${(probs.home * 100).toFixed(1)}%` }} />
                <div className="prob-seg prob-draw" style={{ width: `${(probs.draw * 100).toFixed(1)}%` }} />
                <div className="prob-seg prob-away" style={{ width: `${(probs.away * 100).toFixed(1)}%` }} />
              </div>
              <div className="mural-prob-nums mono-num">
                <span>1 {(probs.home * 100).toFixed(0)}%</span>
                <span>X {(probs.draw * 100).toFixed(0)}%</span>
                <span>2 {(probs.away * 100).toFixed(0)}%</span>
              </div>
            </div>

            <div className="mural-verdict-box">
              <div className="mural-verdict-top">
                {council && (
                  <span className={`tier-inline-mark mono-num ${tierColorClass(council.convictionTier)}`}>
                    {council.convictionTier} · {council.certaintyGatesPassed}/{council.certaintyGatesTotal}
                  </span>
                )}
                <span className="muted-inline mono-num">
                  {council
                    ? `Piso ≥${pct(council.certaintyFloorProb)}`
                    : ""}
                </span>
              </div>
              <strong className={sig.positive ? "text-positive" : undefined}>{sig.title}</strong>
              <span className="mono-num">{sig.meta}</span>
            </div>

            <div className="mural-tile-foot">
              <QuickOddsButtons match={m} slip={slip} togglePick={togglePick} compact />
              {onInspectMatch && (
                <button
                  type="button"
                  className="secondary-btn xray-trigger-btn"
                  onClick={() => onInspectMatch(m.id)}
                >
                  <Crosshair size={13} />
                  Raio-X
                </button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}

/* ── View 5: Cronologia (Time-Bucketed Schedule) ───────────────────────── */
export function TimelineBoardView({
  matches,
  highlightedTeams,
  preReportById,
  liveReportById,
  councilById,
  slip,
  togglePick,
  onInspectMatch,
}: MatchBoardViewProps) {
  const now = Date.now();
  const twoHoursMs = 2 * 60 * 60 * 1000;

  const liveNow: MatchView[] = [];
  const nextTwoHours: MatchView[] = [];
  const laterUpcoming: MatchView[] = [];
  const finished: MatchView[] = [];

  for (const m of matches) {
    if (m.phase === "in") {
      liveNow.push(m);
    } else if (m.phase === "post") {
      finished.push(m);
    } else {
      const ts = Date.parse(m.kickoff);
      if (Number.isFinite(ts) && ts - now <= twoHoursMs) {
        nextTwoHours.push(m);
      } else {
        laterUpcoming.push(m);
      }
    }
  }

  const byKickoffAsc = (a: MatchView, b: MatchView) =>
    Date.parse(a.kickoff) - Date.parse(b.kickoff);
  nextTwoHours.sort(byKickoffAsc);
  laterUpcoming.sort(byKickoffAsc);

  const buckets = [
    { id: "live", title: "Em Direto Agora", list: liveNow, isLive: true },
    { id: "soon", title: "Próximas 2 Horas", list: nextTwoHours, isLive: false },
    { id: "later", title: "Mais Tarde", list: laterUpcoming, isLive: false },
    { id: "post", title: "Terminados", list: finished, isLive: false },
  ].filter((b) => b.list.length > 0);

  return (
    <div className="timeline-board-stack">
      {buckets.map((bucket) => (
        <section className="timeline-bucket" key={bucket.id}>
          <header className="timeline-bucket-head">
            <div className="timeline-bucket-title">
              <Clock size={14} />
              <strong>{bucket.title}</strong>
            </div>
            <span className="muted-inline mono-num">{bucket.list.length} jogos</span>
          </header>

          <div className="timeline-bucket-rows">
            {bucket.list.map((m) => {
              const pre = preReportById.get(m.id);
              const live = liveReportById.get(m.id);
              const council = councilById.get(m.id);
              const sig = getMatchSummarySignal(m, pre, live);
              return (
                <div
                  key={`tl-${m.id}`}
                  className={bucket.isLive ? "timeline-match-row is-live" : "timeline-match-row"}
                >
                  <div className="timeline-clock-col mono-num">
                    <strong>
                      {m.phase === "in"
                        ? m.detail || "Direto"
                        : formatKickoffTime(m.kickoff)}
                    </strong>
                    <span>
                      {m.phase === "pre"
                        ? formatRelativeCountdown(m.kickoff)
                        : m.phase === "in"
                          ? `${m.homeScore ?? 0}–${m.awayScore ?? 0}`
                          : `Final ${m.homeScore ?? 0}–${m.awayScore ?? 0}`}
                    </span>
                  </div>

                  <div className="timeline-match-info">
                    <div className="timeline-match-headline">
                      <strong className={highlightedTeams[m.id] === m.home ? "goal-highlight" : undefined}>
                        {m.home}
                      </strong>{" "}
                      <span className="vs-sep">vs</span>{" "}
                      <strong className={highlightedTeams[m.id] === m.away ? "goal-highlight" : undefined}>
                        {m.away}
                      </strong>
                      <span className="timeline-league-tag"> · {m.league}</span>
                    </div>
                    <div className="timeline-match-sub mono-num">
                      {council && (
                        <>
                          <span className={`tier-inline-mark ${tierColorClass(council.convictionTier)}`}>
                            {council.convictionTier} ({council.convictionScore})
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span className={sig.positive ? "text-positive" : undefined}>
                        {sig.title} · {sig.meta}
                      </span>
                    </div>
                  </div>

                  <div className="timeline-row-actions">
                    <QuickOddsButtons match={m} slip={slip} togglePick={togglePick} compact />
                    {onInspectMatch && (
                      <button
                        type="button"
                        className="secondary-btn xray-trigger-btn"
                        onClick={() => onInspectMatch(m.id)}
                      >
                        <Crosshair size={13} />
                        Raio-X
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
