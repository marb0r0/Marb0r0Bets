import { isAdmin } from "../../lib/role";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { buildMultiSportAiContext } from "../../lib/ai-copilot";
import { loadMultiSportEventSummary, type MultiSportEvent, type MultiSportEventSummary } from "../../lib/multi-sport";
import { leaderLines, SPORT_UNIT, sportBets, sportForecast, startLabel, winnerPick, type SportBet } from "../../lib/sport-card";
import { pt } from "../../pt/texto";
import type { SlipPick } from "../../types";
import AICopilotCard from "../AICopilotCard";
import { TeamCrest } from "../MatchInsights";

const number = (value: string) => Number(value.replace(",", ".").replace(/[^0-9.-]/g, ""));

function Periods({ event }: { event: MultiSportEvent }) {
  const { linescores } = event;
  const count = linescores ? Math.max(linescores.home.length, linescores.away.length) : 0;
  if (!linescores || count === 0) return null;
  return (
    <div className="table-scroll">
      <table className="sport-periods">
        <thead>
          <tr>
            <th scope="col">{event.sport === "tennis" ? "Set" : "Período"}</th>
            {Array.from({ length: count }, (_, i) => <th scope="col" key={i}>{i + 1}</th>)}
            {event.sport !== "tennis" && <th scope="col">Total</th>}
          </tr>
        </thead>
        <tbody>
          {(["home", "away"] as const).map((side) => (
            <tr key={side}>
              <th scope="row">{event[side]}</th>
              {Array.from({ length: count }, (_, i) => <td key={i}>{linescores[side][i] ?? "–"}</td>)}
              {event.sport !== "tennis" && <td><b>{(side === "home" ? event.homeScore : event.awayScore) ?? "–"}</b></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stats({ event, summary }: { event: MultiSportEvent; summary: MultiSportEventSummary }) {
  if (summary.teamStats.length === 0) return null;
  return (
    <details className="coupon-why">
      <summary>Estatísticas</summary>
      <div className="ms-stat-bars">
        <div className="ms-stat-bar-head"><b>{event.home}</b><b>{event.away}</b></div>
        {summary.teamStats.slice(0, 10).map((stat) => {
          const home = number(stat.home), away = number(stat.away);
          const share = home >= 0 && away >= 0 && home + away > 0 ? (home / (home + away)) * 100 : null;
          return (
            <div className="ms-stat-bar-item" key={stat.name}>
              <div className="ms-stat-bar-head"><b>{stat.home}</b><span>{stat.name}</span><b>{stat.away}</b></div>
              {share !== null && <div className="ms-stat-bar-track"><div className="ms-stat-bar-fill" style={{ width: `${share}%` }} /></div>}
            </div>
          );
        })}
      </div>
    </details>
  );
}

/** Cartão de um jogo de outra modalidade, igual ao do futebol mas sem empate. */
export default function SportCard({
  event, day, summary, onSummaryLoaded, openRequest, onOpened, slip, togglePick,
}: {
  event: MultiSportEvent;
  /** Dia aberto na página, em AAAAMMDD. */
  day: string;
  summary: MultiSportEventSummary | null;
  onSummaryLoaded: (summary: MultiSportEventSummary) => void;
  /** Pedido para abrir vindo da lista de mais prováveis. */
  openRequest: boolean;
  onOpened: () => void;
  slip: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const { phase, analysis } = event;
  const official = Boolean(event.espnSport && event.espnSlug && /^\d+$/.test(event.id));
  const forecast = sportForecast(event);
  const bets = sportBets(event);
  const study = phase === "pre" ? analysis?.preMatchStudy : null;

  useEffect(() => {
    if (!openRequest) return;
    setExpanded(true);
    cardRef.current?.scrollIntoView({ block: "center" });
    onOpened();
  }, [openRequest]);

  useEffect(() => {
    if (!expanded || summary || !official) return;
    let active = true;
    setLoading(true);
    void loadMultiSportEventSummary(event.espnSport!, event.espnSlug!, event.id)
      .then((data) => { if (active) onSummaryLoaded(data); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [expanded, summary, official, event.id]);

  const scores = { home: Number(event.homeScore), away: Number(event.awayScore) };
  const played = event.homeScore !== null && event.awayScore !== null;
  const won = phase === "post" && played && scores.home !== scores.away ? (scores.home > scores.away ? "home" : "away") : null;
  const marked = won ?? (forecast ? (forecast.home >= forecast.away ? "home" : "away") : null);

  const toPick = (bet: SportBet): SlipPick => ({
    id: `ms:${event.id}:${bet.id}`, matchId: event.id, match: `${event.home} vs ${event.away}`, league: event.competition,
    market: bet.market, selection: /^[12]$/.test(bet.id) ? event[bet.id === "1" ? "home" : "away"] : bet.title,
    odds: Number((bet.bookOdds ?? bet.fairOdds).toFixed(2)), oddsSource: bet.bookOdds === null ? "fair" : "book",
    probability: bet.probability, sport: event.sport, kickoff: event.start,
  });
  const inSlip = (bet: SportBet) => slip.some((item) => item.id === `ms:${event.id}:${bet.id}`);

  const lead = phase === "pre" ? bets[0] : null;
  const votes = (analysis?.fullCouncil ?? analysis?.agentCouncil ?? []).filter((v) => v.status === "executed" && v.vote !== "neutro");
  const leaders = leaderLines(event);
  const line = event.odds?.details && !/[+-]\d{3,}$/.test(event.odds.details) ? event.odds.details : null;
  const facts: Array<[string, string]> = [
    ...(event.homeRecord ? [[event.home, `${event.homeRecord} (V-D)`] as [string, string]] : []),
    ...(event.awayRecord ? [[event.away, `${event.awayRecord} (V-D)`] as [string, string]] : []),
    ...(event.odds?.overUnder && phase !== "post" ? [[`Linha de ${SPORT_UNIT[event.sport]}`, String(event.odds.overUnder)] as [string, string]] : []),
    ...(study?.projectedTotal ? [[`Total que esperamos`, String(study.projectedTotal)] as [string, string]] : []),
    ...(line && phase !== "post" ? [["Handicap", line] as [string, string]] : []),
    ...(forecast?.source === "mercado" && analysis?.modelProbHome
      ? [["Só o nosso modelo", `${Math.round(analysis.modelProbHome * 100)} / ${Math.round((1 - analysis.modelProbHome) * 100)}%`] as [string, string]]
      : []),
  ];

  return (
    <article className={`match-card coupon is-${phase}`} ref={cardRef}>
      <div className="coupon-row">
        <button type="button" className="coupon-game" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
          <span className="coupon-when">
            {phase === "in"
              ? <b className="coupon-live">{pt(event.detail) || "Em direto"}</b>
              : phase === "post" ? (played ? "Terminado" : pt(event.detail) || "Sem resultado") : startLabel(event.start, day)}
            <span className="coupon-league">{event.competition}</span>
          </span>
          {(["home", "away"] as const).map((side) => (
            <span className="coupon-team" key={side}>
              <TeamCrest name={event[side]} logo={side === "home" ? event.homeLogo : event.awayLogo} />
              <span>{event[side]}</span>
              {phase !== "pre" && <b className="coupon-score">{(side === "home" ? event.homeScore : event.awayScore) ?? "–"}</b>}
            </span>
          ))}
        </button>

        {(forecast || won) && (
          <div className="coupon-boxes is-two" role="group" aria-label={`Probabilidades de ${event.home} vs ${event.away}`}>
            {(["home", "away"] as const).map((side) => {
              const pick = winnerPick(event, side);
              const className = `coupon-box${marked === side ? " is-marked" : ""}`;
              const content = (
                <>
                  <span className="coupon-key">{side === "home" ? "1" : "2"}</span>
                  {forecast && <strong>{Math.round(forecast[side] * 100)}%</strong>}
                  {pick?.bookOdds && <span className="coupon-odd">{pick.bookOdds.toFixed(2)}</span>}
                </>
              );
              if (!pick?.bookOdds || !togglePick) return <span key={side} className={className}>{content}</span>;
              const active = inSlip(pick);
              return (
                <button
                  type="button" key={side} className={`${className}${active ? " is-picked" : ""}`} aria-pressed={active}
                  onClick={() => togglePick(toPick(pick))}
                  aria-label={`${event[side]}, ${Math.round(pick.probability * 100)}%, odd ${pick.bookOdds.toFixed(2)}. ${active ? "Remover do boletim" : "Juntar ao boletim"}`}
                >
                  {content}
                  {active && <span className="coupon-picked">no boletim</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <button
        type="button" className="coupon-more" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}
        aria-label={`${expanded ? "Fechar" : "Ver"} detalhes de ${event.home} vs ${event.away}`}
      >
        <span>{lead && (lead.testing ? "Estimativa ainda em teste." : <>Mais provável: <b>{lead.title}</b>, {Math.round(lead.probability * 100)}%</>)}
          {phase === "in" && forecast && marked && <>Mais provável agora: <b>{event[marked]} vence</b>, {Math.round(forecast[marked] * 100)}%</>}</span>
        <ChevronDown size={18} className={expanded ? "chevron-icon rotated" : "chevron-icon"} />
      </button>

      {expanded && (
        <div className="coupon-detail">
          <Periods event={event} />
          {facts.length > 0 && (
            <dl className="coupon-facts">
              {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
          )}

          {bets.length > 0 && (
            <section className="bet-tiers" aria-label={`Apostas para ${event.home} vs ${event.away}`}>
              <div className="bet-tier">
                <h4>Apostas deste jogo</h4>
                <ul>
                  {bets.map((bet) => {
                    const active = inSlip(bet);
                    const odds = bet.bookOdds ?? bet.fairOdds;
                    return (
                      <li key={bet.id}>
                        <span className="bet-tier-text">
                          <strong>{bet.title}</strong>
                          <small>
                            {Math.round(bet.probability * 100)}% de hipóteses{bet.testing && ", ainda em teste"}
                            {bet.bookOdds !== null && `. Compensa acima de ${bet.fairOdds.toFixed(2)}`}
                          </small>
                        </span>
                        <button
                          type="button" className="secondary-btn" aria-pressed={active} disabled={!togglePick}
                          onClick={() => togglePick?.(toPick(bet))}
                          aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${bet.title}, odd ${bet.bookOdds === null ? "justa " : ""}${odds.toFixed(2)}`}
                        >
                          <b>{odds.toFixed(2)}</b>
                          <small>{active ? "no boletim" : bet.bookOdds !== null ? "na casa" : "odd justa"}</small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
              {isAdmin() && bets.some((bet) => bet.testing) && <p>“Em teste” quer dizer que o modelo ainda não provou acertar mais do que as odds nesse tipo de aposta.</p>}
            </section>
          )}

          {summary && summary.injuries.length > 0 && phase !== "post" && (
            <details className="coupon-why">
              <summary>Lesões e baixas</summary>
              <ul>
                {summary.injuries.map((team) => (
                  <li key={team.team}><b>{team.team}:</b> {team.items.map((i) => `${i.player} (${i.status.toLowerCase()})`).join(", ")}</li>
                ))}
              </ul>
            </details>
          )}
          {leaders.length > 0 && (
            <details className="coupon-why">
              <summary>{phase === "pre" ? "Melhores da época" : "Melhores do jogo"}</summary>
              <ul>{leaders.map((text) => <li key={text}>{text}</li>)}</ul>
            </details>
          )}
          {summary && phase !== "pre" && <Stats event={event} summary={summary} />}
          {votes.length > 0 && phase !== "post" && (
            <details className="coupon-why">
              <summary>O que dizem os agentes</summary>
              <p className="muted-inline">
                {votes.filter((v) => v.vote === "home").length} preferem {event.home} e {votes.filter((v) => v.vote === "away").length} preferem {event.away}.
                Muitos usam os mesmos dados, por isso o acordo entre eles não altera a percentagem.
              </p>
              <ul>{votes.slice(0, 8).map((v) => <li key={v.id}><b>{v.agent}:</b> {event[v.vote as "home" | "away"]}. {v.reason}</li>)}</ul>
            </details>
          )}
          {phase !== "post" && isAdmin() && (
            <details className="coupon-why">
              <summary>Pedir opinião à IA</summary>
              <AICopilotCard
                compact
                task="multisport_event"
                cacheKey={`ms:${event.id}:${phase}:${event.homeScore ?? ""}-${event.awayScore ?? ""}:${summary ? "sum" : "base"}`}
                title="Opinião da IA"
                subtitle="Cruza as percentagens, as odds e as notícias das equipas."
                ctaLabel="Analisar jogo"
                buildContext={() => buildMultiSportAiContext({ event, summary, ledgerStats: null })}
              />
            </details>
          )}
          {loading && <p className="muted-inline">A carregar mais dados…</p>}
        </div>
      )}
    </article>
  );
}
