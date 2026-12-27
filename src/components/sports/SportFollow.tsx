import { percentText } from "../../lib/percentagem";
import { useEffect, useState } from "react";
import { betsOfGame, followBet, type DayBets } from "../../lib/apostas-dia";
import { TIERS } from "../../lib/bet-tiers";
import { fetchDayBets } from "../../lib/dados-client";
import type { MultiSportEvent } from "../../lib/multi-sport";
import { liveCells } from "../../lib/sport-card";
import Anel from "../Anel";
import { betStateText } from "./BetStateTag";

/** As apostas gravadas antes do jogo e como vão, ou como acabaram. */
export default function SportFollow({ event }: { event: MultiSportEvent }) {
  const [file, setFile] = useState<DayBets | null>(null);
  useEffect(() => {
    let active = true;
    void fetchDayBets().then((value) => { if (active) setFile(value); });
    return () => { active = false; };
  }, [event.id, event.phase]);
  const bets = betsOfGame(file, event.id), cells = liveCells(event), done = event.phase === "post";
  if (!bets.length || (done && !cells)) return null;
  const states = bets.map((bet) => ({ bet, state: cells ? followBet(bet, event, cells) : null }));
  const won = states.filter((s) => s.state?.state === "ganha").length, lost = states.filter((s) => s.state?.state === "perdida").length;
  return (
    <section className="bet-follow" aria-label={`Apostas de ${event.home} vs ${event.away}`}>
      <h4>Apostas deste jogo <span>{done ? `${won} ${won === 1 ? "certa" : "certas"} em ${won + lost}` : [won && `${won} já ${won === 1 ? "ganha" : "ganhas"}`, lost && `${lost} ${lost === 1 ? "perdida" : "perdidas"}`].filter(Boolean).join(", ")}</span></h4>
      <div className="bet-follow-grid">
        {TIERS.filter(({ id }) => states.some((s) => s.bet.tier === id)).map(({ id, name }) => (
          <div key={id} className={`bet-tier is-${id}`}>
            <h5>{name}</h5>
            <ul>
              {states.filter((s) => s.bet.tier === id).map(({ bet, state }) => (
                <li key={`${bet.market}|${bet.title}`}>
                  <Anel value={state?.state === "aberta" ? state.probability : 0} tone={state?.state ?? "espera"} />
                  <span className="bet-tier-text"><strong>{bet.title}</strong><small>{betStateText(state, done)}{!done && state?.state !== "ganha" && state?.state !== "perdida" && `, ${percentText(bet.probability)} antes do jogo`}</small></span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
