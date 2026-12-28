import { isAdmin } from "../../lib/role";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { buildMultiSportAiContext } from "../../lib/ai-copilot";
import { loadMultiSportEventSummary, type MultiSportEvent, type MultiSportEventSummary } from "../../lib/multi-sport";
import type { SportTierBet } from "../../lib/apostas-modalidades";
import { TIERS } from "../../lib/bet-tiers";
import { fetchSportForm, restLabel, type FormGame, type SportForm } from "../../lib/forma-modalidades";
import { expectedScore, leaderLines, liveSportTiers, SPORT_UNIT, sportForecast, sportReasons, sportTiers, startLabel, winnerPick, type SportBet } from "../../lib/sport-card";
import { percentText } from "../../lib/percentagem";
import { pt } from "../../pt/texto";
import type { SlipPick } from "../../types";
import AICopilotCard from "../AICopilotCard";
import Anel from "../Anel";
import Pontos from "../Pontos";
import { useBank, Valor } from "../Banca";
import { FollowButton } from "../MatchActions";
import { sportLeagueId } from "../../lib/avisos-regras";
import SportFollow from "./SportFollow";
import { LiveCredit } from "../LiveCredit";
import { eventPlaces } from "../../lib/lugares";
import Lugar, { usePlaces } from "../Lugar";
import { TeamCrest } from "../MatchInsights";

const number = (value: string) => Number(value.replace(",", ".").replace(/[^0-9.-]/g, ""));

const number1 = (value: number) => (value >= 20 ? Math.round(value) : Math.round(value * 10) / 10).toString().replace(".", ",");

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

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit" });
function LastGames({ name, games, tennis }: { name: string; games: FormGame[]; tennis: boolean }) {
  if (!games.length) return null;
  return (
    <div>
      <h5>{name} <span className="sport-form" aria-label={`Últimos jogos, do mais antigo ao mais recente: ${[...games].reverse().map((g) => (g.marcou > g.sofreu ? "vitória" : g.marcou < g.sofreu ? "derrota" : "empate")).join(", ")}`}>
        {[...games].reverse().map((g) => <i key={g.em} aria-hidden="true" className={g.marcou > g.sofreu ? "is-won" : g.marcou < g.sofreu ? "is-lost" : "is-draw"}>{g.marcou > g.sofreu ? "V" : g.marcou < g.sofreu ? "D" : "E"}</i>)}
      </span></h5>
      <ul>{games.map((g) => <li key={g.em}><time dateTime={g.em}>{shortDate(g.em)}</time><span>{tennis ? "" : g.casa ? "casa, " : "fora, "}{g.contra}</span>{tennis ? <b>{g.marcou > g.sofreu ? "Venceu" : "Perdeu"}</b> : <b>{g.marcou}–{g.sofreu}</b>}</li>)}</ul>
    </div>
  );
}
function Form({ event, form }: { event: MultiSportEvent; form: SportForm }) {
  const tennis = event.sport === "tennis";
  if (!form.casa.length && !form.fora.length) return null;
  return (
    <section className="sport-last" aria-label="Últimos jogos">
      <h4>Últimos jogos</h4>
      <div className="sport-last-grid">
        <LastGames name={event.home} games={form.casa} tennis={tennis} />
        <LastGames name={event.away} games={form.fora} tennis={tennis} />
      </div>
      {form.confrontos.length > 0 && (
        <details className="coupon-why">
          <summary>Entre os dois</summary>
          <ul>{form.confrontos.map((m) => <li key={m.em}>{shortDate(m.em)}: {tennis ? <>{m.pontos[0] > m.pontos[1] ? m.casa : m.fora} venceu</> : <>{m.casa} {m.pontos[0]}–{m.pontos[1]} {m.fora}</>}</li>)}</ul>
        </details>
      )}
    </section>
  );
}

/** Cartão de um jogo de outra modalidade, igual ao do futebol mas sem empate. */
export default function SportCard({
  event, day, summary: given, onSummaryLoaded, openRequest, onOpened, slip, togglePick,
}: {
  event: MultiSportEvent;
  /** Dia aberto na página, em AAAAMMDD. */
  day: string;
  summary: MultiSportEventSummary | null;
  onSummaryLoaded?: (summary: MultiSportEventSummary) => void;
  /** Pedido para abrir vindo da lista de mais prováveis. */
  openRequest: boolean;
  onOpened: () => void;
  slip: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
}) {
  const [expanded, setExpanded] = useState(false), [read, setRead] = useState<MultiSportEventSummary | null>(null), summary = given ?? read;
  const [loading, setLoading] = useState(false);
  const cardRef = useRef<HTMLElement>(null), places = eventPlaces(usePlaces(), event);
  const { phase, analysis } = event;
  const official = Boolean(event.sport !== "mma" && event.espnSport && event.espnSlug && /^\d+$/.test(event.id));
  const bank = useBank();
  const forecast = sportForecast(event);
  const tiers = phase === "in" ? (expanded ? liveSportTiers(event) : null) : sportTiers(event), points = expanded ? expectedScore(event) : null;
  const reasons = expanded && phase === "pre" ? sportReasons(event) : [];
  const [form, setForm] = useState<SportForm | null>(null);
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
      .then((data) => { if (active) { setRead(data); onSummaryLoaded?.(data); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [expanded, summary, official, event.id]);

  useEffect(() => {
    if (!expanded) return;
    let active = true;
    void fetchSportForm(event).then((value) => { if (active) setForm(value); });
    return () => { active = false; };
  }, [expanded, event.id]);

  const scores = { home: Number(event.homeScore), away: Number(event.awayScore) };
  const played = event.homeScore !== null && event.awayScore !== null;
  const won = phase === "post" && played && scores.home !== scores.away ? (scores.home > scores.away ? "home" : "away") : null;
  const marked = won ?? (forecast ? (forecast.home >= forecast.away ? "home" : "away") : null);

  // A mesma aposta tem o mesmo identificador aqui e nas escolhas do dia.
  const selectionOf = (bet: SportBet | SportTierBet) => ("selection" in bet ? bet.selection : event[bet.id === "1" ? "home" : "away"]);
  const toPick = (bet: SportBet | SportTierBet): SlipPick => ({
    id: `ms:${event.id}:${selectionOf(bet)}`, matchId: event.id, match: `${event.home} vs ${event.away}`, league: event.competition,
    market: bet.market, selection: selectionOf(bet),
    odds: Number((bet.bookOdds ?? bet.fairOdds).toFixed(2)), oddsSource: bet.bookOdds === null ? "fair" : "book",
    probability: bet.probability, sport: event.sport, kickoff: event.start,
  });
  const inSlip = (bet: SportBet | SportTierBet) => slip.some((item) => item.id === `ms:${event.id}:${selectionOf(bet)}`);

  const lead = phase === "pre" && forecast ? winnerPick(event, forecast.home >= forecast.away ? "home" : "away") : null;
  const rest = phase === "pre" && form ? ([["home", form.casa], ["away", form.fora]] as const).flatMap(([side, games]) => { const label = event.sport === "tennis" ? null : restLabel(games[0]?.em, event.start); return label ? [[`Descanso, ${event[side]}`, label] as [string, string]] : []; }) : [];
  const votes = (analysis?.fullCouncil ?? analysis?.agentCouncil ?? []).filter((v) => v.status === "executed" && v.vote !== "neutro");
  const leaders = leaderLines(event);
  const facts: Array<[string, string]> = [
    ...(event.homeRecord ? [[event.home, `${event.homeRecord} (V-D)`] as [string, string]] : []),
    ...(event.awayRecord ? [[event.away, `${event.awayRecord} (V-D)`] as [string, string]] : []),
    ...(event.odds?.overUnder && phase !== "post" ? [[`Linha de ${SPORT_UNIT[event.sport]}`, String(event.odds.overUnder)] as [string, string]] : []),
    ...(points ? [["Resultado que esperamos", `${number1(points.home)} – ${number1(points.away)}`] as [string, string]]
      : study?.projectedTotal ? [["Total que esperamos", String(study.projectedTotal)] as [string, string]] : []),
    ...rest,
    ...(isAdmin() && forecast?.source === "mercado" && analysis?.modelProbHome
      ? [["Só o nosso modelo", `${percentText(analysis.modelProbHome)} / ${percentText(1 - analysis.modelProbHome)}`] as [string, string]]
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
              <Lugar place={places[side === "home" ? 0 : 1]} />
              {phase !== "pre" && <Pontos value={side === "home" ? event.homeScore : event.awayScore} />}
            </span>
          ))}
        </button>

        {phase !== "post" && (forecast || won) && (
          <div className="coupon-boxes is-two" role="group" aria-label={`Probabilidades de ${event.home} vs ${event.away}`}>
            {(["home", "away"] as const).map((side) => {
              const pick = winnerPick(event, side);
              const className = `coupon-box${marked === side ? " is-marked" : ""}`;
              const content = (
                <>
                  <span className="coupon-key">{side === "home" ? "1" : "2"}</span>
                  {forecast && <strong>{percentText(forecast[side])}</strong>}
                  {pick?.bookOdds && <span className="coupon-odd">{pick.bookOdds.toFixed(2)}</span>}
                </>
              );
              if (!pick?.bookOdds || !togglePick) return <span key={side} className={className}>{content}</span>;
              const active = inSlip(pick);
              return (
                <button
                  type="button" key={side} className={`${className}${active ? " is-picked" : ""}`} aria-pressed={active}
                  onClick={() => togglePick(toPick(pick))}
                  aria-label={`${event[side]}, ${percentText(pick.probability)}, odd ${pick.bookOdds.toFixed(2)}. ${active ? "Remover do boletim" : "Juntar ao boletim"}`}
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
        <span>{lead && (lead.testing ? "Ainda com poucos dados." : <>Mais provável: <b>{lead.title}</b>, {percentText(lead.probability)}</>)}
          {phase === "in" && forecast && marked && (percentText(forecast.home) === percentText(forecast.away) ? <>Está equilibrado, {percentText(forecast.home)} para cada lado</> : <>Mais provável agora: <b>{event[marked]} vence</b>, {percentText(forecast[marked])}</>)}</span>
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

          {reasons.length > 0 && (
            <section className="sport-reasons" aria-label="O que pesa neste jogo">
              <h4>O que pesa neste jogo</h4>
              <ul>{reasons.map((text) => <li key={text}>{text}</li>)}</ul>
            </section>
          )}
          {phase !== "pre" && <SportFollow event={event} />}
          {phase === "in" && tiers && <h4 className="bet-now">Apostas com o marcador de agora</h4>}
          {tiers && TIERS.some(({ id }) => tiers[id].length > 0) && (
            <section className="bet-tiers" aria-label={`Apostas para ${event.home} vs ${event.away}`}>
              <div className="bet-tiers-grid">
                {TIERS.filter(({ id }) => tiers[id].length > 0).map(({ id, name }) => (
                  <div className={`bet-tier is-${id}`} key={id}>
                    <h4>{name}</h4>
                    <ul>
                      {tiers[id].map((bet) => {
                        const active = inSlip(bet), odds = bet.bookOdds ?? bet.fairOdds;
                        return (
                          <li key={bet.id}>
                            <Anel value={bet.probability} />
                            <span className="bet-tier-text">
                              <strong>{bet.title}</strong>
                              {phase === "pre" && <Valor probability={bet.probability} odds={odds} casa={bet.bookOdds !== null} bank={bank} />}
                              {bet.bookOdds !== null && <small>odd mínima {bet.fairOdds.toFixed(2)}</small>}
                            </span>
                            <button
                              type="button" className="secondary-btn" aria-pressed={active} disabled={!togglePick} onClick={() => togglePick?.(toPick(bet))}
                              aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${bet.title}, odd ${bet.bookOdds === null ? "mínima " : ""}${odds.toFixed(2)}`}
                            >
                              <b>{odds.toFixed(2)}</b>
                              <small>{active ? "no boletim" : bet.bookOdds !== null ? "na casa" : "mínima"}</small>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </section>
          )}
          {phase === "pre" && forecast?.source === "modelo" && <p className="muted-inline">Ainda há poucos jogos destas equipas para sugerir apostas.</p>}
          {form && <Form event={event} form={form} />}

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
          {isAdmin() && votes.length > 0 && phase !== "post" && (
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
          {event.slugs && <LiveCredit />}
          {loading && <p className="muted-inline">A carregar mais dados…</p>}
          <div className="match-actions">
            <FollowButton name={event.home} leagueId={sportLeagueId(event)} team={{ id: event.slugs?.[0] ?? "", logo: event.homeLogo ?? null }} />
            <FollowButton name={event.away} leagueId={sportLeagueId(event)} team={{ id: event.slugs?.[1] ?? "", logo: event.awayLogo ?? null }} />
          </div>
        </div>
      )}
    </article>
  );
}
