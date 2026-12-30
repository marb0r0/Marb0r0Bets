import { API_SPORTS_LIGADA } from "../lib/fontes";
import { lisbonTime } from "../lib/hora";
import { percentText } from "../lib/percentagem";
import { Check, ChevronRight, X } from "lucide-react";
import { DAY_BET_HITS, DAY_BET_RETURN, dayBetPrice, dayBetView, type DayBet } from "../lib/aposta-dia";
import { useMelhores } from "../hooks/useMelhores";
import { currentNumbers, dayOf, settlePick } from "../lib/day-picks";
import type { MatchView } from "../lib/football";
import type { SlipPick } from "../types";
import { useBank, Valor } from "./Banca";
import { matchPlaces, NO_PLACES } from "../lib/lugares";
import Lugar, { usePlaces } from "./Lugar";
import { TeamCrest } from "./MatchInsights";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const timeOf = (iso: string) => lisbonTime(iso);
const before = (day: string, today: string) =>
  Date.parse(today) - Date.parse(day) <= 86_400_000 ? "Ontem" : new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { day: "numeric", month: "long", timeZone: "UTC" });
const Mark = ({ won }: { won: boolean }) => <span className={won ? "is-won" : "is-lost"}>{won ? <Check size={16} aria-label="Certa" /> : <X size={16} aria-label="Errada" />}</span>;

/** A aposta do dia, a mesma para todos, e como correu a anterior. */
export function ApostaDoDia({ list, matches, slip, togglePick, onInspectMatch }: { list: DayBet[]; matches: MatchView[]; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; onInspectMatch: (id: string) => void }) {
  const bank = useBank(), prices = useMelhores();
  const today = dayOf(new Date().toISOString()), { bet: saved, last } = dayBetView(list, today);
  const match = saved ? matches.find((m) => m.id === saved.matchId) : undefined;
  const places = usePlaces(), [homePlace, awayPlace] = match ? matchPlaces(places, match) : NO_PLACES;
  // O resultado aparece assim que o jogo acaba, sem esperar pelo registo.
  const live = saved ? currentNumbers(saved, match) : null;
  // A odd de outra casa não se troca pela da referência.
  const bet = saved && live ? { ...settlePick(saved, match), ...live, odds: match?.book !== saved.livro ? Math.max(saved.odds, live.odds) : live.odds } : null;
  const price = bet ? dayBetPrice(bet, prices[`${bet.matchId}|${bet.market}`]) : null;
  const waiting = bet !== null && bet.won === undefined && match?.phase !== "in" && match?.phase !== "post" && Date.parse(bet.kickoff) > Date.now();
  const id = bet ? `${bet.matchId}:pre:${bet.market}` : "", active = slip.some((item) => item.id === id);
  return (
    <section className="day-bet" aria-labelledby="day-bet">
      <h2 id="day-bet">Aposta do dia</h2>
      {!bet ? (
        <p className="muted-inline">Ainda não há aposta para hoje. {API_SPORTS_LIGADA ? "Só entra quando uma casa paga pelo menos o preço justo." : "Escolhe-se perto do primeiro jogo."}</p>
      ) : (
        <div className="day-bet-card">
          <p className="day-pick-game">
            <TeamCrest name={match?.home ?? ""} team={match?.homeTeam} size={24} />
            <TeamCrest name={match?.away ?? ""} team={match?.awayTeam} size={24} />
            <span>{match ? <>{match.home} <Lugar place={homePlace} /> – {match.away} <Lugar place={awayPlace} /></> : bet.match}</span>
            <time dateTime={bet.kickoff}>{timeOf(bet.kickoff)}</time>
          </p>
          <div className="day-bet-main">
            <strong>{bet.title}</strong>
            <span className="day-bet-odd"><b>{two(waiting && price ? price.odd : bet.odds)}</b></span>
          </div>
          {bet.won !== undefined ? (
            <p className="day-bet-state"><Mark won={bet.won} /> {bet.won ? "Certa" : "Errada"}: acabou {bet.score}.</p>
          ) : match?.phase === "in" ? (
            <p className="day-bet-state">A decorrer: {match.homeScore ?? 0}–{match.awayScore ?? 0}.</p>
          ) : !waiting ? (
            <p className="day-bet-state">À espera do resultado.</p>
          ) : (
            <>
              <p className="day-bet-facts"><b>{percentText(bet.probability)}</b> <span>odd mínima <b>{two(1 / bet.probability)}</b></span> <Valor probability={bet.probability} odds={price?.odd ?? bet.odds} casa bank={bank} /></p>
              {price && <p className={`day-bet-price${price.chega ? " is-boa" : ""}`}>{price.chega ? <>Compensa na {price.casa}, a <b>{two(price.odd)}</b>.</> : <>Nenhuma casa chega ao mínimo agora. A melhor é a {price.casa}, a <b>{two(price.odd)}</b>: a este preço, espera.</>}</p>}
            </>
          )}
          {match && (
            <div className="day-bet-actions">
              {waiting && (
                <button type="button" className={active || !price?.chega ? "secondary-btn" : "primary-btn"} onClick={() => togglePick({
                  id, matchId: match.id, match: `${match.home} vs ${match.away}`, league: match.league, market: bet.market, selection: bet.title,
                  odds: price?.odd ?? bet.odds, oddsSource: "book", probability: bet.probability, sport: "football", kickoff: match.kickoff,
                })}>{active ? "Tirar do boletim" : "Juntar ao boletim"}</button>
              )}
              <button type="button" className="link-btn" onClick={() => onInspectMatch(match.id)}>Ver o jogo <ChevronRight size={15} /></button>
            </div>
          )}
        </div>
      )}
      {bet && <details className="coupon-why day-bet-rule"><summary>Como é escolhida</summary><p className="muted-inline">É uma vitória com odd de 1,20 a 1,60 em que uma casa paga pelo menos o preço justo. Em oito anos de jogos esta regra acertou {DAY_BET_HITS} em cada 100 e ganhou {DAY_BET_RETURN * 100} cêntimos por euro, ainda dentro do acaso. Na mesma aposta, sem escolher a casa, perdia-se. Por isso só compensa a uma odd igual ou acima da mínima.</p></details>}
      {last && <p className="day-bet-last"><Mark won={last.won === true} /> <span>{before(last.day, today)}: <b>{last.title}</b>, {last.score}</span></p>}
    </section>
  );
}
