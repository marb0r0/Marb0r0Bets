import { lisbonTime } from "../lib/hora";
import Pontos from "./Pontos";
import { OPEN_LEAGUE_IDS } from "../lib/open-leagues";
import { TeamCrest, useMatchPressure } from "./MatchInsights";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Star } from "lucide-react";
import { loadMatchDetails, type LiveTelemetrySnapshot, type MatchDetail, type MatchView, forecastProbabilities, redCards } from "../lib/football";
import { runLiveMatchAgents, type MatchAgentContext, type MatchAgentReport } from "../lib/agent-engine";
import { type SuperiorAgentSynthesis } from "../lib/agent-intelligence";
import { isFollowed, useFavorites } from "../lib/favoritos";
import { calledOff, overdue, percentText, sideMarket } from "../lib/percentagem";
import NossasApostas from "./NossasApostas";
import { useLiveStale } from "../lib/feed-idade";
import { oddsMove } from "../lib/odds-vistas";
import { applyLearnedCalibration, type AgentLearningState } from "../lib/agent-learning";
import { matchPlaces } from "../lib/lugares";
import Lugar, { usePlaces } from "./Lugar";
import Vermelhos from "./Vermelhos";
import { favouriteOf, hasReliableForecast, safestLine } from "../lib/safest-line";
import { type SlipPick } from "../types";
import { Suspense, lazy } from "react";
import { parseLiveMinute } from "../lib/football";
import { useMotor } from "../hooks/useMotor";

const DetalheJogo = lazy(() => import("./DetalheJogo"));

function MatchCardView({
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
  // A pressão precisa da posição das jogadas, que só a ESPN publica.
  const hasPressure = !OPEN_LEAGUE_IDS.has(m.leagueId);
  const [detail, setDetail] = useState<MatchDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const pressureState = useMatchPressure(m, expanded);
  const activeDetail = useMemo(() => {
    const latest = !detail
      ? externalDetail
      : !externalDetail
        ? detail
        : Date.parse(externalDetail.updatedAt) >= Date.parse(detail.updatedAt)
          ? externalDetail
          : detail;
    return latest && pressureState.data ? { ...latest, pressure: pressureState.data } : latest;
  }, [detail, externalDetail, pressureState.data]);

  const motor = useMotor(m.phase === "in");
  const liveReport = useMemo(
    () =>
      m.phase === "in" && motor
        ? motor.runLiveMatchAgents(m, activeDetail, context, undefined, {
            previousTelemetry: previousTelemetry ?? null,
            degradedLiveCategories,
            learningState,
          })
        : null,
    [motor, m, activeDetail, context, previousTelemetry, degradedLiveCategories, learningState]
  );
  const liveForecast = liveReport?.forecast ?? null;
  // A mesma conta dos agentes, sem fazer o estudo inteiro: com odds vale o mercado; sem odds, o modelo corrigido pelo que se aprendeu.
  const forecast = useMemo(() => {
    const base = forecastProbabilities(m);
    return m.phase === "pre" && !m.consensus ? applyLearnedCalibration(base, m.league, learningState).probabilities : base;
  }, [m, learningState]);

  const inFlightDetailKeyRef = useRef<string | null>(null);
  const attemptedDetailKeysRef = useRef<Set<string>>(new Set());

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

  const kickoffTime = lisbonTime(m.kickoff);

  const favorites = useFavorites();
  const favourite = favouriteOf(forecast);
  const reliable = hasReliableForecast(m);
  const line = useMemo(() => safestLine(m), [m]);
  const liveBest = [liveReport?.liveStudy?.bestPick, ...(liveReport?.liveStudy?.topOpportunities ?? [])].find((o) => o && !sideMarket(o)) ?? null;
  const stale = useLiveStale() && m.phase === "in";
  const livePaused = stale || Boolean(liveForecast && (liveForecast.varFreezeAlert || !liveForecast.scoreReconciled));
  // Sem o minuto não há contas ao vivo, e as de antes do jogo já não servem com o marcador a andar.
  const blind = m.phase === "in" && !liveForecast && (motor !== null || parseLiveMinute(m.detail) === null);
  const shown = m.phase === "in" && liveForecast ? liveForecast.probabilities : forecast;
  const marked = m.phase === "in" ? favouriteOf(shown).code : reliable ? favourite.code : null;
  const result =
    m.phase !== "post" || m.homeScore === null || m.awayScore === null
      ? null
      : m.homeScore > m.awayScore ? "1" : m.homeScore === m.awayScore ? "X" : "2";
  const reds = redCards(m, activeDetail), places = matchPlaces(usePlaces(), m);
  const boxes = [
    { key: "1", selection: m.home, odds: m.odds?.home, prob: shown.home },
    { key: "X", selection: "Empate", odds: m.odds?.draw, prob: shown.draw },
    { key: "2", selection: m.away, odds: m.odds?.away, prob: shown.away },
  ] as const;

  const summary =
    m.phase === "post"
      ? <NossasApostas match={m} />
      : blind ? "Sem o minuto do jogo não fazemos contas ao vivo."
      : m.phase === "in"
        ? livePaused
          ? stale ? "Os dados deste jogo pararam. Sem sugestões até voltarem." : <>Agora: {m.homeScore ?? 0}–{m.awayScore ?? 0}, <b>à espera da confirmação de um lance</b></>
          : liveBest
            ? <>Mais provável agora: <b>{liveBest.selection}</b>, {percentText(liveBest.probability)}</>
            : liveForecast ? <>Mais provável agora: <b>{favouriteOf(shown).side === "draw" ? "Empate" : `${favouriteOf(shown).side === "home" ? m.home : m.away} vence`}</b>, {percentText(Math.max(shown.home, shown.draw, shown.away))}</> : null
        : line
          ? <>Mais seguro: <b>{line.label}</b>, {percentText(line.probability)}</>
          : !reliable
            ? "Sem odds e com poucos jogos no histórico: estimativa fraca."
            : null;

  return (
    <article className={`match-card coupon is-${m.phase}`}>
      <div className="coupon-row">
        <button
          type="button"
          className="coupon-game"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          <span className="coupon-when">
            {m.phase === "in" ? <b className="coupon-live">{m.detail || "Em direto"}</b> : m.phase === "post" ? (calledOff(m.detail) ? <b className="coupon-off">{m.detail}</b> : m.homeScore === null ? m.detail || "Sem resultado" : "Terminado") : overdue(m, Date.now()) ? <>{kickoffTime} <b className="coupon-off">por confirmar</b></> : kickoffTime}
            <span className="coupon-league">{m.league}</span>
          </span>
          {(
            [
              { name: m.home, score: m.homeScore, team: m.homeTeam },
              { name: m.away, score: m.awayScore, team: m.awayTeam },
            ] as const
          ).map((team, index) => (
            <span className="coupon-team" key={index}>
              <TeamCrest name={team.name} team={team.team} />
              <span className={highlightedTeam === team.name ? "goal-highlight" : undefined}>{team.name}</span>
              <Lugar place={places[index]} />
              <Vermelhos n={reds[index]} />
              {isFollowed(favorites, team.name, m.leagueId, team.team) && <Star className="followed-star" size={13} fill="currentColor" aria-label="A seguir" />}
              {m.phase !== "pre" && <Pontos value={team.score} />}
            </span>
          ))}
        </button>

        {m.phase !== "post" && !blind && <div className="coupon-boxes" role="group" aria-label={`Probabilidades de ${m.home} vs ${m.away}`}>
          {boxes.map((box, side) => {
            const move = oddsMove(window.localStorage, m, side as 0 | 1 | 2);
            const isMarked = (result ?? marked) === box.key;
            const content = (
              <>
                <span className="coupon-key">{box.key}</span>
                <strong>{percentText(box.prob)}</strong>
                {m.phase === "pre" && box.odds && 
                  <span key={box.odds} className={`coupon-odd${move ? (move.up ? " is-up" : " is-down") : ""}`} title={move ? `Antes estava a ${move.from.toFixed(2).replace(".", ",")}` : undefined}>
                    {box.odds.toFixed(2)}{move && <span aria-hidden="true">{move.up ? " ▲" : " ▼"}</span>}
                  </span>
                }
              </>
            );
            if (m.phase !== "pre" || !box.odds) {
              return (
                <span key={box.key} className={isMarked ? "coupon-box is-marked" : "coupon-box"}>
                  {content}
                </span>
              );
            }
            const pick: SlipPick = {
              id: `${m.id}:${box.key}`,
              matchId: m.id,
              match: `${m.home} vs ${m.away}`,
              league: m.league,
              market: `${box.key} · ${box.selection}`,
              selection: box.selection,
              odds: box.odds,
              probability: box.prob,
            };
            const active = slip.some((item) => item.id === pick.id);
            return (
              <button
                type="button"
                key={box.key}
                className={`coupon-box${isMarked ? " is-marked" : ""}${active ? " is-picked" : ""}`}
                onClick={() => togglePick(pick)}
                aria-pressed={active}
                aria-label={`${box.selection}, ${percentText(box.prob)}, odd ${box.odds.toFixed(2)}${move ? `, ${move.up ? "subiu" : "desceu"} de ${move.from.toFixed(2)}` : ""}. ${active ? "Remover do boletim" : "Juntar ao boletim"}`}
              >
                {content}
                {active && <span className="coupon-picked">no boletim</span>}
              </button>
            );
          })}
        </div>}
      </div>

      <button
        type="button"
        className="coupon-more"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-label={expanded ? `Fechar detalhes de ${m.home} vs ${m.away}` : `Ver detalhes de ${m.home} vs ${m.away}`}
      >
        <span>{summary}</span>
        <ChevronDown size={18} className={expanded ? "chevron-icon rotated" : "chevron-icon"} />
      </button>

      {expanded && (
        <Suspense fallback={<div className="coupon-detail"><p className="muted-inline">A abrir…</p></div>}>
          <DetalheJogo
            match={m} slip={slip} togglePick={togglePick} context={context} learningState={learningState} precomputedReport={precomputedReport}
            activeDetail={activeDetail} loadingDetail={loadingDetail} pressureState={pressureState} hasPressure={hasPressure}
            liveReport={liveReport} livePaused={livePaused} reliable={reliable} onInspectMatch={onInspectMatch}
          />
        </Suspense>
      )}
    </article>
  );
}

const picksOf = (slip: SlipPick[], matchId: string) => slip.filter((p) => p.matchId === matchId).map((p) => p.id).join("|");
/** Só se volta a desenhar o cartão do jogo que mudou, ou cuja aposta entrou ou saiu do boletim. */
export const MatchCard = memo(MatchCardView, (a, b) =>
  (Object.keys({ ...a, ...b }) as Array<keyof typeof a>).every((key) => (key === "slip" ? picksOf(a.slip, a.match.id) === picksOf(b.slip, b.match.id) : a[key] === b[key])));
