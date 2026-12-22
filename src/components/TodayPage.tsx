import { useMemo, useState, type ReactNode } from "react";
import type { LiveTelemetrySnapshot, MatchDetail, MatchView } from "../lib/football";
import type { MatchAgentContext } from "../lib/agent-engine";
import type { AgentLearningState } from "../lib/agent-learning";
import { safestLine } from "../lib/safest-line";
import type { SlipPick } from "../types";
import { MatchCard } from "./MatchCenter";

const TOP_PICKS = 5;
const GAMES_SHOWN = 10;

const timeOf = (kickoff: string) =>
  new Date(kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" });

export default function TodayPage({
  matches, loading, highlightedTeams, agentContexts, liveDetails, livePrevTelemetry, degradedLiveCategories,
  agentLearningState, slip, togglePick, onInspectMatch, onSeeAll, renderFullPanel,
}: {
  matches: MatchView[];
  loading: boolean;
  highlightedTeams: Record<string, string>;
  agentContexts: Record<string, MatchAgentContext | null>;
  liveDetails: Record<string, MatchDetail>;
  livePrevTelemetry: Record<string, LiveTelemetrySnapshot>;
  degradedLiveCategories?: string[];
  agentLearningState?: AgentLearningState | null;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  onInspectMatch: (matchId: string) => void;
  onSeeAll: () => void;
  renderFullPanel: () => ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  const [showPanel, setShowPanel] = useState(false);
  const live = useMemo(() => matches.filter((m) => m.phase === "in"), [matches]);
  const upcoming = useMemo(
    () => matches.filter((m) => m.phase === "pre").sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)),
    [matches]
  );
  const finished = useMemo(
    () => matches.filter((m) => m.phase === "post").sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff)),
    [matches]
  );
  const top = useMemo(
    () =>
      upcoming
        .flatMap((match) => {
          const line = safestLine(match);
          return line ? [{ match, line }] : [];
        })
        .sort((a, b) => b.line.probability - a.line.probability)
        .slice(0, TOP_PICKS),
    [upcoming]
  );

  const card = (m: MatchView) => (
    <MatchCard
      key={m.id}
      match={m}
      slip={slip}
      togglePick={togglePick}
      highlightedTeam={highlightedTeams[m.id]}
      context={agentContexts[m.id] ?? null}
      externalDetail={liveDetails[m.id] ?? null}
      previousTelemetry={livePrevTelemetry[m.id] ?? null}
      degradedLiveCategories={degradedLiveCategories}
      learningState={agentLearningState}
      onInspectMatch={onInspectMatch}
    />
  );

  if (loading && !matches.length) {
    return (
      <div className="skeleton-grid" aria-label="A carregar jogos">
        {[0, 1, 2].map((i) => (
          <div className="skeleton-card" key={i}>
            <div className="skeleton-line w-40" />
            <div className="skeleton-line w-85" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="today">
      {top.length > 0 && (
        <section aria-labelledby="today-top">
          <h2 id="today-top">Mais prováveis</h2>
          <ol className="top-picks">
            {top.map(({ match, line }) => (
              <li key={match.id}>
                <button type="button" onClick={() => onInspectMatch(match.id)}>
                  <span className="top-pick-pct">{Math.round(line.probability * 100)}%</span>
                  <span className="top-pick-main">
                    <strong>{line.label}</strong>
                    <span>{match.home} – {match.away}, {timeOf(match.kickoff)}</span>
                  </span>
                  <span className="top-pick-odd">
                    odd mínima <b>{line.fairOdds.toFixed(2)}</b>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <p className="fine-print">Só compensa apostar se a tua casa pagar mais do que a odd mínima.</p>
        </section>
      )}

      {live.length > 0 && (
        <section aria-labelledby="today-live">
          <h2 id="today-live">Em direto</h2>
          <div className="match-list">{live.map(card)}</div>
        </section>
      )}

      {upcoming.length > 0 && (
        <section aria-labelledby="today-next">
          <h2 id="today-next">Próximos jogos</h2>
          <div className="match-list">{(showAll ? upcoming : upcoming.slice(0, GAMES_SHOWN)).map(card)}</div>
          {upcoming.length > GAMES_SHOWN && !showAll && (
            <button type="button" className="secondary-btn" onClick={() => setShowAll(true)}>
              Mostrar mais {upcoming.length - GAMES_SHOWN} jogos
            </button>
          )}
        </section>
      )}

      {finished.length > 0 && (
        <section aria-labelledby="today-done">
          <h2 id="today-done">Terminados</h2>
          <div className="match-list">{finished.slice(0, GAMES_SHOWN).map(card)}</div>
          {finished.length > GAMES_SHOWN && (
            <button type="button" className="secondary-btn" onClick={onSeeAll}>Ver todos em Jogos</button>
          )}
        </section>
      )}

      {matches.length === 0 && (
        <div className="empty-box">
          <div className="stack-sm">
            <span>Hoje não há jogos nas competições seguidas.</span>
            <button type="button" className="primary-btn" onClick={onSeeAll}>Ver outros dias</button>
          </div>
        </div>
      )}

      <section>
        <button type="button" className="secondary-btn" aria-expanded={showPanel} onClick={() => setShowPanel((v) => !v)}>
          {showPanel ? "Fechar painel completo" : "Abrir painel completo"}
        </button>
        {showPanel && <div className="full-panel">{renderFullPanel()}</div>}
      </section>
    </div>
  );
}
