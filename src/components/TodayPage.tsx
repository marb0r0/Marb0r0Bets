import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { footballDateKey, type LiveTelemetrySnapshot, type MatchDetail, type MatchView } from "../lib/football";
import type { MatchAgentContext } from "../lib/agent-engine";
import type { AgentLearningState } from "../lib/agent-learning";
import { fetchPublicPicks } from "../lib/dados-client";
import type { DayBet } from "../lib/aposta-dia";
import { isFavoriteMatch, useFavorites } from "../lib/favoritos";
import { isAdmin } from "../lib/role";
import type { SlipPick } from "../types";
import { useDesportos } from "../hooks/useDesportos";
import { ApostaDoDia } from "./ApostaDoDia";
import { MatchCard } from "./CartaoJogo";
import type { SportChoice } from "./FiltroDesporto";
import JogosDoDia from "./JogosDoDia";
import ResumoSemana from "./ResumoSemana";

/** Os jogos de hoje, de todos os desportos ou só do escolhido. */
export default function TodayPage({
  matches, loading, highlightedTeams, agentContexts, liveDetails, livePrevTelemetry, degradedLiveCategories,
  agentLearningState, slip, togglePick, onInspectMatch, onSeeAll, sport, onSport, onSeeResults, renderFullPanel,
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
  sport: SportChoice;
  onSport: (sport: SportChoice) => void;
  onSeeResults: () => void;
  renderFullPanel: () => ReactNode;
}) {
  const [showPanel, setShowPanel] = useState(false), [guide, setGuide] = useState(false);
  const favorites = useFavorites(), { events, pronto } = useDesportos(0);
  const mine = useMemo(() => {
    const order = { in: 0, pre: 1, post: 2 };
    return matches.filter((m) => isFavoriteMatch(favorites, m)).sort((a, b) => order[a.phase] - order[b.phase] || Date.parse(a.kickoff) - Date.parse(b.kickoff));
  }, [matches, favorites]);
  const [paused, setPaused] = useState(false), [dayBets, setDayBets] = useState<DayBet[] | null>(null);
  useEffect(() => {
    let active = true;
    void fetchPublicPicks().then((file) => { if (active) { setPaused(file?.pausa === true); setDayBets(file?.destaques ?? null); } });
    return () => { active = false; };
  }, []);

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

  return (
    <div className="today">
      {!guide && <button type="button" className="link-btn guide-open" aria-expanded={false} onClick={() => setGuide(true)}><CircleHelp size={16} /> Como ler a app</button>}
      {guide && (
        <section className="guide" aria-labelledby="today-guide">
          <h2 id="today-guide">Como ler a app</h2>
          <ul>
            <li><b>A percentagem</b> é a nossa estimativa de acertar. Com 80%, falha cerca de 1 em cada 5.</li>
            <li><b>A odd mínima</b> é o preço a partir do qual compensa. Se a tua casa pagar menos, não apostes.</li>
            <li><b>As tuas equipas</b> aparecem primeiro: abre um jogo e toca em “Seguir”.</li>
          </ul>
          <button type="button" className="primary-btn" onClick={() => setGuide(false)}>Fechar</button>
        </section>
      )}

      <ResumoSemana aviso onSeeAll={onSeeResults} />

      {dayBets && !paused && <ApostaDoDia list={dayBets} matches={matches} slip={slip} togglePick={togglePick} onInspectMatch={onInspectMatch} />}

      <JogosDoDia
        matches={matches} events={events} day={footballDateKey(0)} loading={loading || !pronto} sport={sport} onSport={onSport} card={card} mine={mine} slip={slip} togglePick={togglePick}
        empty={<div className="stack-sm"><span>Hoje não há jogos nas competições seguidas.</span><button type="button" className="primary-btn" onClick={onSeeAll}>Ver outros dias</button></div>}
      />

      {isAdmin() && <section>
        <button type="button" className="secondary-btn" aria-expanded={showPanel} onClick={() => setShowPanel((v) => !v)}>
          {showPanel ? "Fechar painel completo" : "Abrir painel completo"}
        </button>
        {showPanel && <div className="full-panel">{renderFullPanel()}</div>}
      </section>}
    </div>
  );
}
