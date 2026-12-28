import { lisbonTime } from "../lib/hora";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, ImageDown } from "lucide-react";
import { runAgentsForBoard, type MatchAgentContext } from "../lib/agent-engine";
import type { AgentLearningState } from "../lib/agent-learning";
import { buildBetTiers, TIERS, type TierId } from "../lib/bet-tiers";
import { BETCLIC_CHANGED_EVENT, loadBetclicOdds } from "../lib/betclic-odds";
import {
  buildDayPicks, dayOf, DAY_PICKS_KEY, loadSavedPicks, mergePicks, PICKS_SHOWN, longPicks, pinPublicPicks, pickReasons, toSavedPick, updateSavedPicks, type DayPick, type PublicPicks, type SavedPick,
} from "../lib/day-picks";
import { fetchPublicPicks } from "../lib/dados-client";
import { sharePicks } from "../lib/imagem-escolhas";
import type { MatchView } from "../lib/football";
import { loadPrefs, savePrefs, type PickOrder } from "../lib/preferencias";
import { PRIORITY_LEAGUE_IDS } from "../lib/priority-leagues";
import { tiersUnderWatch } from "../lib/qualidade";
import { swipeStep } from "../lib/touch-gestures";
import type { SlipPick } from "../types";
import { similarBets } from "../lib/parecidas";
import type { Bank } from "../lib/valor-aposta";
import ApostasDoDia from "./ApostasDoDia";
import { useMelhores, type Best } from "../hooks/useMelhores";
import { useBank } from "./Banca";
import Lugar, { usePlaces } from "./Lugar";
import { matchPlaces } from "../lib/lugares";
import Casas from "./Casas";
import Escolha from "./Escolha";
import { ShareButton } from "./MatchActions";
import { SlowNotice } from "./SlowNotice";
import { TeamCrest } from "./MatchInsights";

const MAIN = "principais";
/** Quanto a casa paga acima do justo; sem odd da casa vai para o fim. */
const priceEdge = (bet: DayPick["bet"]) => (bet.bookOdds === null ? -Infinity : bet.probability * bet.bookOdds - 1);
const timeOf = (iso: string) => lisbonTime(iso);
const two = (value: number) => value.toFixed(2).replace(".", ",");

function PickCard({ melhor, pick, slip, togglePick, onInspectMatch, bank, past }: { melhor?: Best; pick: DayPick; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; onInspectMatch: (id: string) => void; bank: Bank | null; past: SavedPick[] }) {
  const { match, bet } = pick;
  const [homePlace, awayPlace] = matchPlaces(usePlaces(), match);
  // O mesmo identificador do cartão do jogo: a aposta aparece marcada nos dois sítios.
  const id = `${match.id}:pre:${bet.id}`, active = slip.some((item) => item.id === id), casa = bet.bookOdds !== null, odds = bet.bookOdds ?? bet.fairOdds;
  return (
    <Escolha
      jogo={<><TeamCrest name={match.home} team={match.homeTeam} size={20} /><TeamCrest name={match.away} team={match.awayTeam} size={20} /><span>{match.home} <Lugar place={homePlace} /> – {match.away} <Lugar place={awayPlace} /></span></>}
      quando={<time dateTime={match.kickoff}>{timeOf(match.kickoff)}</time>}
      titulo={bet.title} probability={bet.probability} odds={odds} casa={casa} active={active} bank={bank} melhor={melhor} parecidas={similarBets(past, bet)}
      label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${bet.title}, ${match.home} vs ${match.away}, odd ${casa ? "" : "justa "}${two(odds)}`}
      onToggle={() => togglePick({
        id, matchId: match.id, match: `${match.home} vs ${match.away}`, league: match.league, market: bet.market, selection: bet.selection,
        odds: Number(odds.toFixed(2)), oddsSource: casa ? "book" : "fair", probability: bet.probability, sport: "football", kickoff: match.kickoff,
      })}
    >
      <ul>{pickReasons(pick).map((reason) => <li key={reason}>{reason}</li>)}</ul>
      <Casas game={{ id: match.id, desporto: "football", casa: match.home, fora: match.away, inicio: match.kickoff }} bet={bet} minimum={bet.fairOdds} />
      <div className="day-pick-more">
        <button type="button" className="link-btn" onClick={() => onInspectMatch(match.id)}>Ver o jogo <ChevronRight size={15} /></button>
        <ShareButton match={match} bet={bet} />
      </div>
    </Escolha>
  );
}

/** As melhores apostas do dia em três níveis de risco. */
export default function DayPicksPage({ matches, head, day, loading, agentContexts, agentLearningState, slip, togglePick, onInspectMatch, onNextDay }: {
  matches: MatchView[];
  /** Vai na mesma linha dos filtros. */
  head?: ReactNode;
  /** Dia aberto, em AAAA-MM-DD. */
  day: string;
  loading: boolean;
  agentContexts: Record<string, MatchAgentContext | null>;
  agentLearningState?: AgentLearningState | null;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  onInspectMatch: (matchId: string) => void;
  onNextDay?: () => void;
}) {
  const [tier, setTier] = useState<TierId>(() => loadPrefs().tier);
  const [sharing, setSharing] = useState("");
  const touch = useRef<{ x: number; y: number; at: number } | null>(null);
  const [league, setLeagueState] = useState(() => (loadPrefs().leagues === "principais" ? MAIN : "all"));
  const [order, setOrderState] = useState<PickOrder>(() => loadPrefs().order);
  // As duas grandes escolhas ficam para a próxima visita; uma liga em particular é só para agora.
  const setLeague = (value: string) => { setLeagueState(value); if (value === MAIN || value === "all") savePrefs({ leagues: value === MAIN ? "principais" : "todas" }); };
  const setOrder = (value: PickOrder) => { setOrderState(value); savePrefs({ order: value }); };
  const [betclicTick, setBetclicTick] = useState(0);
  useEffect(() => {
    const changed = () => setBetclicTick((v) => v + 1);
    window.addEventListener(BETCLIC_CHANGED_EVENT, changed);
    return () => window.removeEventListener(BETCLIC_CHANGED_EVENT, changed);
  }, []);

  const upcoming = useMemo(() => matches.filter((m) => m.phase === "pre" && Date.parse(m.kickoff) > Date.now()), [matches]);
  const [shared, setShared] = useState<PublicPicks | null>(null), [asked, setAsked] = useState(false);
  // Havendo registo público deste dia vale ele: só sem ele é que se fazem aqui as contas de todos os jogos.
  const covered = useMemo(() => { const days = new Set(upcoming.map((m) => dayOf(m.kickoff))); return Boolean(shared?.escolhas.some((p) => days.has(p.day))); }, [shared, upcoming]);
  const live = useMemo(() => {
    if (!asked || covered) return { cautelosas: [], normais: [], arriscadas: [] };
    const reports = new Map(runAgentsForBoard(upcoming, agentContexts, null, { learningState: agentLearningState }).map((r) => [r.matchId, r]));
    return buildDayPicks({ matches: upcoming, reports, betclic: (id) => loadBetclicOdds(window.localStorage, id), past: shared?.escolhas });
  }, [asked, covered, upcoming, agentContexts, agentLearningState, betclicTick, shared]);

  const picks = useMemo(
    () => (shared ? pinPublicPicks(live, shared.escolhas, upcoming, (match) => buildBetTiers({ match, report: runAgentsForBoard([match], agentContexts, null, { learningState: agentLearningState })[0] ?? null, betclic: loadBetclicOdds(window.localStorage, match.id) })) : pinPublicPicks(live, [], upcoming, () => null)),
    [live, shared, upcoming, agentContexts, agentLearningState, betclicTick]
  );
  useEffect(() => {
    let active = true;
    // Se o registo demorar, não se fica à espera dele.
    const late = window.setTimeout(() => { if (active) setAsked(true); }, 4000);
    void fetchPublicPicks().then((value) => { if (!active) return; if (value) setShared(value); setAsked(true); });
    return () => { active = false; window.clearTimeout(late); };
    // Cada atualização do quadro volta a perguntar; a resposta fica guardada uns minutos.
  }, [matches]);
  const [saved, setSaved] = useState<SavedPick[]>(() => loadSavedPicks(window.localStorage));
  useEffect(() => {
    if (loading || !asked) return;
    const before = loadSavedPicks(window.localStorage);
    const next = updateSavedPicks(before, TIERS.flatMap(({ id }) => picks[id].slice(0, PICKS_SHOWN)), matches);
    if (JSON.stringify(next) !== JSON.stringify(before)) {
      try { window.localStorage.setItem(DAY_PICKS_KEY, JSON.stringify(next)); } catch { /* sem espaço: o registo é opcional */ }
    }
    setSaved(next);
  }, [picks, matches, loading, asked]);

  const leagues = useMemo(() => [...new Set(TIERS.flatMap(({ id }) => picks[id].map((p) => p.match.league)))].sort((a, b) => a.localeCompare(b, "pt-PT")), [picks]);
  const isMain = (p: DayPick) => PRIORITY_LEAGUE_IDS.includes(p.match.leagueId) || p.match.leagueId.startsWith("por.");
  const hasMain = TIERS.some(({ id }) => picks[id].some(isMain));
  const activeLeague = leagues.includes(league) || (league === MAIN && hasMain) ? league : "all";
  const listOf = (id: TierId) => {
    const list = picks[id].filter((p) => activeLeague === "all" || (activeLeague === MAIN ? isMain(p) : p.match.league === activeLeague));
    if (order === "time") return [...list].sort((a, b) => Date.parse(a.match.kickoff) - Date.parse(b.match.kickoff));
    if (order === "price") return [...list].sort((a, b) => priceEdge(b.bet) - priceEdge(a.bet) || b.bet.probability - a.bet.probability);
    if (order === "chance") return [...list].sort((a, b) => b.bet.probability - a.bet.probability);
    return list;
  };
  const filled = TIERS.filter(({ id }) => listOf(id).length), missing = TIERS.filter((t) => !filled.includes(t)).map((t) => t.name), shownTier = filled.some((t) => t.id === tier) ? tier : filled[0]?.id ?? tier;
  const watched = useMemo(() => tiersUnderWatch(shared?.escolhas ?? []), [shared]);
  const bank = useBank(), melhores = useMelhores(), past = useMemo(() => mergePicks(shared?.escolhas ?? [], saved), [shared, saved]);
  const long = useMemo(() => longPicks(shared?.escolhas ?? [], upcoming), [shared, upcoming]);
  const any = TIERS.some(({ id }) => picks[id].length > 0);

  if ((loading && !matches.length) || (!asked && !shared)) {
    return <div className="day-picks">{head}<div className="skeleton-grid" aria-label="A carregar prognósticos"><SlowNotice />{[0, 1, 2].map((i) => <div className="skeleton-card" key={i}><div className="skeleton-line w-40" /><div className="skeleton-line w-85" /></div>)}</div></div>;
  }

  return (
    <div className="day-picks">
      {(!any || shared?.pausa) && head}
      {shared?.pausa && <p className="notice-box" role="status">As recomendações estão em pausa. Os resultados anteriores continuam à vista.</p>}
      {watched.length > 0 && !shared?.pausa && <p className="notice-box" role="status">Em observação: {TIERS.filter(({ id }) => watched.includes(id)).map(({ name }) => name).join(" e ")}. Temos acertado menos do que o previsto; leva estas percentagens com cautela.</p>}
      {shared?.pausa ? null : !any ? (
        <div className="empty-box">
          <div className="stack-sm">
            <span>{upcoming.length ? "Os jogos que faltam neste dia ainda não têm dados suficientes para um prognóstico." : matches.length ? "Já não há jogos por começar neste dia." : "Não há jogos neste dia nas competições seguidas."}</span>
            {onNextDay && <button type="button" className="primary-btn" onClick={onNextDay}>Ver o dia seguinte</button>}
          </div>
        </div>
      ) : (
        <section aria-label="Melhores apostas do dia">
          <div className="day-picks-bar">
            {head}
            <div className="day-picks-filters">
              {leagues.length > 1 && (
                <select value={activeLeague} onChange={(e) => setLeague(e.target.value)} aria-label="Liga">
                  <option value="all">Todas as ligas</option>
                  {hasMain && <option value={MAIN}>Ligas principais</option>}
                  {leagues.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              )}
              <select value={order} onChange={(e) => setOrder(e.target.value as PickOrder)} aria-label="Ordem">
                <option value="best">Melhores</option>
                <option value="chance">Mais prováveis</option>
                <option value="time">Mais cedo</option>
                <option value="price">Melhor preço da casa</option>
              </select>
            </div>
          </div>
          {day > dayOf(new Date().toISOString()) && <p className="muted-inline">Ainda podem mudar até ao próprio dia. Contam nos resultados as que ficarem.</p>}
          <div className="day-tier-tabs" role="group" aria-label="Categoria">
            {filled.map(({ id, name }) => <button key={id} type="button" className={`is-${id}`} aria-pressed={shownTier === id} onClick={() => setTier(id)}>{name}</button>)}
          </div>
          <div
            className={`day-tiers is-${filled.length}`}
            onTouchStart={(e) => { touch.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() } : null; }}
            onTouchEnd={(e) => {
              const start = touch.current, end = e.changedTouches[0];
              touch.current = null;
              if (!start || !end) return;
              const step = swipeStep(end.clientX - start.x, end.clientY - start.y, Date.now() - start.at);
              if (step && filled.length) setTier(filled[Math.max(0, Math.min(filled.length - 1, filled.findIndex((t) => t.id === shownTier) + step))].id);
            }}
          >
            {TIERS.map(({ id, name }) => {
              const list = listOf(id);
              if (!list.length) return null;
              return (
                <section key={id} className={`day-tier is-${id}${shownTier === id ? " is-chosen" : ""}`} aria-labelledby={`day-tier-${id}`}>
                  <header>
                    <h2 id={`day-tier-${id}`}>{name}</h2>
                  </header>
                  <ul>{list.map((pick) => <PickCard key={`${pick.match.id}:${pick.bet.id}`} melhor={melhores[`${pick.match.id}|${pick.bet.market}`]} pick={pick} slip={slip} togglePick={togglePick} onInspectMatch={onInspectMatch} bank={bank} past={past} />)}</ul>
                </section>
              );
            })}
          </div>
          {long.length > 0 && <section className="day-tier is-arriscadas is-chosen day-long" aria-labelledby="day-long">
            <header><h2 id="day-long">Odds de 2 a 4</h2><p className="muted-inline">Pagam mais, mas falham mais vezes do que acertam.</p></header>
            <ul>{long.map((pick) => <PickCard key={`${pick.match.id}:${pick.bet.id}`} melhor={melhores[`${pick.match.id}|${pick.bet.market}`]} pick={pick} slip={slip} togglePick={togglePick} onInspectMatch={onInspectMatch} bank={bank} past={past} />)}</ul>
          </section>}
          {missing.length > 0 && <p className="muted-inline">Sem {missing.join(" nem ").toLowerCase()} {activeLeague === "all" ? "neste dia" : activeLeague === MAIN ? "nas ligas principais" : "nesta liga"}: nenhum jogo chegou às nossas exigências.</p>}
          <button
            type="button" className="secondary-btn share-image" disabled={sharing === "a preparar"}
            onClick={() => {
              setSharing("a preparar");
              const shown = TIERS.flatMap(({ id }) => picks[id].slice(0, PICKS_SHOWN)).map(({ match, bet, tier: kind }) => toSavedPick(match, bet, kind));
              void sharePicks(shown, day).then((done) => setSharing(done ?? "")).catch(() => setSharing("falhou"));
            }}
          >
            <ImageDown size={18} /> <span aria-live="polite">{{ "a preparar": "A preparar…", partilhada: "Imagem partilhada", guardada: "Imagem guardada", falhou: "Não consegui criar a imagem" }[sharing] ?? "Partilhar como imagem"}</span>
          </button>
        </section>
      )}
      <ApostasDoDia day={day} so="futebol" own={saved} matches={matches} />
    </div>
  );
}
