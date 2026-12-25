import { Check, ChevronRight, X } from "lucide-react";
import { asTierBet, DAY_BET_HITS, dayBetView, paysOff, type DayBet } from "../lib/aposta-dia";
import { dayOf, pickReasons, settlePick, tally } from "../lib/day-picks";
import type { MatchView } from "../lib/football";
import type { SlipPick } from "../types";
import { TeamCrest } from "./MatchInsights";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" });
const before = (day: string, today: string) =>
  Date.parse(today) - Date.parse(day) <= 86_400_000 ? "Ontem" : new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { day: "numeric", month: "long", timeZone: "UTC" });
const Mark = ({ won }: { won: boolean }) => <span className={won ? "is-won" : "is-lost"}>{won ? <Check size={16} aria-label="Certa" /> : <X size={16} aria-label="Errada" />}</span>;

/** A aposta do dia, a mesma para todos, e como correu a anterior. */
export function ApostaDoDia({ list, matches, slip, togglePick, onInspectMatch }: { list: DayBet[]; matches: MatchView[]; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; onInspectMatch: (id: string) => void }) {
  const today = dayOf(new Date().toISOString()), { bet: saved, last } = dayBetView(list, today), record = tally(list);
  const match = saved ? matches.find((m) => m.id === saved.matchId) : undefined;
  // O resultado aparece assim que o jogo acaba, sem esperar pelo registo.
  const bet = saved ? settlePick(saved, match) : null;
  const waiting = bet !== null && bet.won === undefined && match?.phase !== "in" && match?.phase !== "post" && Date.parse(bet.kickoff) > Date.now();
  const id = bet ? `${bet.matchId}:pre:${bet.market}` : "", active = slip.some((item) => item.id === id);
  return (
    <section className="day-bet" aria-labelledby="day-bet">
      <h2 id="day-bet">Aposta do dia</h2>
      {!bet ? (
        <p className="muted-inline">Ainda não há aposta para hoje. Só a escolhemos quando uma liga conhecida tem um favorito com odd entre 1,25 e 1,60.</p>
      ) : (
        <div className="day-bet-card">
          <p className="day-pick-game">
            <TeamCrest name={match?.home ?? ""} team={match?.homeTeam} size={24} />
            <TeamCrest name={match?.away ?? ""} team={match?.awayTeam} size={24} />
            <span>{bet.match}<small>{bet.liga}</small></span>
            <time dateTime={bet.kickoff}>{timeOf(bet.kickoff)}</time>
          </p>
          <div className="day-bet-main">
            <strong>{bet.title}</strong>
            <span className="day-bet-odd"><b>{two(bet.odds)}</b><small>na {bet.livro}</small></span>
          </div>
          {bet.won !== undefined ? (
            <p className="day-bet-state"><Mark won={bet.won} /> {bet.won ? "Certa" : "Errada"}: acabou {bet.score}.</p>
          ) : match?.phase === "in" ? (
            <p className="day-bet-state">A decorrer: {match.homeScore ?? 0}–{match.awayScore ?? 0}.</p>
          ) : !waiting ? (
            <p className="day-bet-state">À espera do resultado.</p>
          ) : (
            <p><b>{Math.round(bet.probability * 100)}%</b> de hipóteses. {paysOff(bet) ? `A este preço compensa. Abaixo de ${two(1 / bet.probability)} já não.` : `A ${two(bet.odds)} não compensa: só vale a pena se a tua casa pagar mais de ${two(1 / bet.probability)}.`}</p>
          )}
          {match && waiting && (
            <details className="coupon-why">
              <summary>Porquê</summary>
              <ul>{pickReasons({ match, bet: { ...asTierBet(bet), bookOdds: null } }).map((reason) => <li key={reason}>{reason}</li>)}</ul>
            </details>
          )}
          {match && (
            <div className="day-bet-actions">
              {waiting && (
                <button type="button" className={active ? "secondary-btn" : "primary-btn"} onClick={() => togglePick({
                  id, matchId: match.id, match: `${match.home} vs ${match.away}`, league: match.league, market: bet.market, selection: bet.title,
                  odds: bet.odds, oddsSource: "book", probability: bet.probability, sport: "football", kickoff: match.kickoff,
                })}>{active ? "Tirar do boletim" : "Juntar ao boletim"}</button>
              )}
              <button type="button" className="link-btn" onClick={() => onInspectMatch(match.id)}>Ver o jogo <ChevronRight size={15} /></button>
            </div>
          )}
        </div>
      )}
      {last && <p className="day-bet-last"><Mark won={last.won === true} /> <span>{before(last.day, today)}: <b>{last.title}</b>, {last.match}, {last.score}. Odd {two(last.odds)}.</span></p>}
      <p className="fine-print">
        Escolhida uma vez por dia, igual para todos. {record.done > 0 && `Até agora: ${record.won} ${record.won === 1 ? "certa" : "certas"} em ${record.done}. `}
        Em jogos passados esta regra acertou {DAY_BET_HITS} em cada 100 e, mesmo assim, perdeu em média 2 cêntimos por euro.
      </p>
    </section>
  );
}
