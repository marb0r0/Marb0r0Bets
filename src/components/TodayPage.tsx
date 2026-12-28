import { lisbonTime } from "../lib/hora";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import type { LiveTelemetrySnapshot, MatchDetail, MatchView } from "../lib/football";
import type { MatchAgentContext } from "../lib/agent-engine";
import type { AgentLearningState } from "../lib/agent-learning";
import { TIERS } from "../lib/bet-tiers";
import { fetchPublicPicks } from "../lib/dados-client";
import type { DayBet } from "../lib/aposta-dia";
import { currentNumbers, dayOf, type SavedPick } from "../lib/day-picks";
import { isFavoriteMatch, useFavorites } from "../lib/favoritos";
import { isAdmin } from "../lib/role";
import { percentText, calledOff, overdue } from "../lib/percentagem";
import { safestLine } from "../lib/safest-line";
import type { SlipPick } from "../types";
import { useMultiplas } from "../hooks/useConversa";
import { isOpenMulti } from "../lib/multiplas";
import { ApostaDoDia } from "./ApostaDoDia";
import Multipla from "./Multipla";
import ResumoSemana from "./ResumoSemana";
import { SlowNotice } from "./SlowNotice";
import { MatchCard } from "./CartaoJogo";

const TOP_PICKS = 5, MULTIS_SHOWN = 2;
const GAMES_SHOWN = 10, DONE_SHOWN = 5;

const timeOf = (kickoff: string) =>
  lisbonTime(kickoff);

export default function TodayPage({
  matches, loading, highlightedTeams, agentContexts, liveDetails, livePrevTelemetry, degradedLiveCategories,
  agentLearningState, slip, togglePick, onInspectMatch, onSeeAll, onSeePicks, onSeeMultis, onSeeResults, renderFullPanel,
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
  onSeePicks: () => void;
  onSeeMultis: () => void;
  onSeeResults: () => void;
  renderFullPanel: () => ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  const [showPanel, setShowPanel] = useState(false);
  const favorites = useFavorites();
  const mine = useMemo(() => {
    const order = { in: 0, pre: 1, post: 2 };
    return matches.filter((m) => isFavoriteMatch(favorites, m)).sort((a, b) => order[a.phase] - order[b.phase] || Date.parse(a.kickoff) - Date.parse(b.kickoff));
  }, [matches, favorites]);
  const others = useMemo(() => (mine.length ? matches.filter((m) => !mine.includes(m)) : matches), [matches, mine]);
  const all = useMultiplas(), day = dayOf(new Date().toISOString()), multis = all.filter((m) => m.day === day || isOpenMulti(m)).sort((a, b) => Number(isOpenMulti(b)) - Number(isOpenMulti(a)) || a.id.localeCompare(b.id));
  const [guide, setGuide] = useState(false);
  const live = useMemo(() => others.filter((m) => m.phase === "in"), [others]);
  const upcoming = useMemo(
    () => others.filter((m) => m.phase === "pre" && !overdue(m, Date.now())).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)),
    [others]
  );
  const finished = useMemo(
    () => others.filter((m) => m.phase === "post" && !calledOff(m.detail)).sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff)),
    [others]
  );
  const off = useMemo(() => matches.filter((m) => m.phase === "post" && calledOff(m.detail)), [matches]);
  const late = matches.filter((m) => overdue(m, Date.now()));
  const top = useMemo(
    () =>
      matches
        .filter((m) => m.phase === "pre" && !overdue(m, Date.now()))
        .flatMap((match) => {
          const line = safestLine(match);
          return line ? [{ match, line }] : [];
        })
        .sort((a, b) => b.line.probability - a.line.probability)
        .slice(0, TOP_PICKS),
    [matches]
  );

  const [paused, setPaused] = useState(false);
  const [dayBets, setDayBets] = useState<DayBet[] | null>(null);
  const [chosen, setChosen] = useState<SavedPick[]>([]);
  useEffect(() => {
    let active = true;
    void fetchPublicPicks().then((file) => { if (active) { setChosen(file?.escolhas ?? []); setPaused(file?.pausa === true); setDayBets(file?.destaques ?? null); } });
    return () => { active = false; };
  }, []);
  // Uma de cada categoria, das que o registo público guarda para este dia.
  const best = useMemo(() => {
    const open = new Set(matches.filter((m) => m.phase === "pre" && Date.parse(m.kickoff) > Date.now()).map((m) => m.id));
    const byId = new Map(matches.map((m) => [m.id, m])), used = new Set<string>(), out: Array<{ pick: SavedPick; id: SavedPick["tier"] }> = [];
    const add = (pick: SavedPick | undefined) => { if (!pick) return; used.add(pick.matchId); out.push({ pick: { ...pick, ...currentNumbers(pick, byId.get(pick.matchId)) }, id: pick.tier }); };
    // Uma por jogo; quando uma categoria não tem nada, entra a seguinte melhor de outro jogo.
    for (const { id } of TIERS) add(chosen.find((p) => p.tier === id && !p.grande && open.has(p.matchId) && !used.has(p.matchId)));
    while (out.length < TIERS.length) { const next = chosen.find((p) => open.has(p.matchId) && !used.has(p.matchId)); if (!next) break; add(next); }
    return out;
  }, [chosen, matches]);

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
        <SlowNotice />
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

      {multis.length > 0 && !paused && (
        <section className="today-multis" aria-labelledby="today-multis">
          <h2 id="today-multis">Múltiplas</h2>
          <div className="multiplas-lista">{multis.slice(0, MULTIS_SHOWN).map((m) => <Multipla key={m.id} multi={m} slip={slip} togglePick={togglePick} />)}</div>
          {multis.length > MULTIS_SHOWN && <button type="button" className="link-btn" onClick={onSeeMultis}>Ver as {multis.length} múltiplas</button>}
        </section>
      )}

      {mine.length > 0 && (
        <section aria-labelledby="today-mine">
          <h2 id="today-mine">Os teus jogos</h2>
          <div className="match-list">{mine.map(card)}</div>
        </section>
      )}

      {best.length > 0 && (
        <section aria-labelledby="today-best">
          <h2 id="today-best">Escolhas do dia</h2>
          <ol className="top-picks">
            {best.map(({ pick, id }) => (
              <li key={pick.matchId} className={`is-${id}`}>
                <button type="button" onClick={() => onInspectMatch(pick.matchId)}>
                  <span className="top-pick-pct">{percentText(pick.probability)}</span>
                  <span className="top-pick-main">
                    <strong>{pick.title}</strong>
                    <span>{pick.match}, {timeOf(pick.kickoff)}</span>
                  </span>
                  <span className="top-pick-odd">odd mínima <b>{(1 / pick.probability).toFixed(2).replace(".", ",")}</b></span>
                </button>
              </li>
            ))}
          </ol>
          <button type="button" className="secondary-btn" onClick={onSeePicks}>Ver todas as escolhas</button>
        </section>
      )}

      {best.length === 0 && !paused && top.length > 0 && (
        <section aria-labelledby="today-top">
          <h2 id="today-top">Mais prováveis</h2>
          <ol className="top-picks">
            {top.map(({ match, line }) => (
              <li key={match.id}>
                <button type="button" onClick={() => onInspectMatch(match.id)}>
                  <span className="top-pick-pct">{percentText(line.probability)}</span>
                  <span className="top-pick-main">
                    <strong>{line.label}</strong>
                    <span>{match.home} – {match.away}, {timeOf(match.kickoff)}</span>
                  </span>
                  <span className="top-pick-odd">
                    odd mínima <b>{line.fairOdds.toFixed(2).replace(".", ",")}</b>
                  </span>
                </button>
              </li>
            ))}
          </ol>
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
          <div className="match-list">{finished.slice(0, DONE_SHOWN).map(card)}</div>
          {finished.length > DONE_SHOWN && (
            <button type="button" className="secondary-btn" onClick={onSeeAll}>Ver todos em Jogos</button>
          )}
        </section>
      )}

      {late.length > 0 && <p className="muted-inline today-off">Ainda sem início confirmado: {late.map((m) => `${m.home} – ${m.away}, ${lisbonTime(m.kickoff)}`).join("; ")}.</p>}
      {off.length > 0 && <p className="muted-inline today-off">Não se jogaram: {off.map((m) => `${m.home} – ${m.away}`).join("; ")}.</p>}

      {matches.length === 0 && (
        <div className="empty-box">
          <div className="stack-sm">
            <span>Hoje não há jogos nas competições seguidas.</span>
            <button type="button" className="primary-btn" onClick={onSeeAll}>Ver outros dias</button>
          </div>
        </div>
      )}

      {isAdmin() && <section>
        <button type="button" className="secondary-btn" aria-expanded={showPanel} onClick={() => setShowPanel((v) => !v)}>
          {showPanel ? "Fechar painel completo" : "Abrir painel completo"}
        </button>
        {showPanel && <div className="full-panel">{renderFullPanel()}</div>}
      </section>}
    </div>
  );
}
