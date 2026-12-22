import { useState } from "react";
import type { MatchView } from "../lib/football";
import { fetchSharpOdds, type OddsProblem } from "../lib/odds-client";
import { findSharpMatch, ODDS_LEAGUES, sharpValues, type SharpMatch, type SharpValue } from "../lib/sharp-odds";
import { loadBetclicOdds } from "../lib/betclic-odds";
import type { SlipPick } from "../types";

const MAX_LEAGUES = 5;
const two = (value: number) => value.toFixed(2).replace(".", ",");
type Row = { match: MatchView; value: SharpValue; sharp: SharpMatch };
type State = { step: "parado" | "a procurar" } | { step: "feito"; rows: Row[]; compared: number; problem: OddsProblem | null };

const PROBLEM: Record<OddsProblem, string> = {
  "sem chave": "Falta ligar a chave gratuita da The Odds API na Vercel (THE_ODDS_API_KEY).",
  "sem pedidos": "Os pedidos gratuitos deste mês acabaram. Voltam no início do próximo.",
  "sem resposta": "A fonte de odds não respondeu. Tenta daqui a pouco.",
  "liga sem odds": "Nenhuma das ligas deste dia tem odds de referência.",
};

/** Procura, nos jogos do dia, apostas em que a Betclic paga acima do preço justo da Pinnacle. */
export default function SharpValueList({ matches, slip, togglePick }: { matches: MatchView[]; slip: SlipPick[]; togglePick: (pick: SlipPick) => void }) {
  const [state, setState] = useState<State>({ step: "parado" });
  const open = matches.filter((m) => m.phase === "pre" && ODDS_LEAGUES[m.leagueId]);
  const leagues = [...new Set(open.map((m) => m.leagueId))].slice(0, MAX_LEAGUES);

  const search = async () => {
    setState({ step: "a procurar" });
    const answers = await Promise.all(leagues.map(fetchSharpOdds));
    let compared = 0;
    const rows = open.flatMap((match): Row[] => {
      const list = answers[leagues.indexOf(match.leagueId)]?.data?.jogos;
      const sharp = list ? findSharpMatch(match, list) : null;
      if (!sharp) return [];
      const typed = loadBetclicOdds(window.localStorage, match.id);
      const odds = sharp.betclic || (typed?.home && typed.draw && typed.away)
        ? [typed?.home ?? sharp.betclic![0], typed?.draw ?? sharp.betclic![1], typed?.away ?? sharp.betclic![2]] as [number, number, number]
        : null;
      if (odds) compared += 1;
      return sharpValues(sharp, odds).map((value) => ({ match, value, sharp }));
    }).sort((a, b) => b.value.ev - a.value.ev);
    const problem = answers.every((a) => a.problem) ? answers[0]?.problem ?? "liga sem odds" : null;
    setState({ step: "feito", rows, compared, problem });
  };

  if (!open.length) return null;
  return (
    <section className="sharp-value" aria-labelledby="sharp-value-title">
      <h2 id="sharp-value-title">Betclic contra a Pinnacle</h2>
      <p className="muted-inline">Procura apostas em que a Betclic paga pelo menos 2% acima do preço justo da Pinnacle.</p>
      {state.step !== "feito" ? (
        <button type="button" className="primary-btn" disabled={state.step === "a procurar"} onClick={() => void search()}>
          {state.step === "a procurar" ? "A procurar…" : "Procurar nos jogos deste dia"}
        </button>
      ) : state.problem ? (
        <div className="empty-box">{PROBLEM[state.problem]}</div>
      ) : state.rows.length === 0 ? (
        <div className="empty-box">
          {state.compared === 0
            ? "Ainda não há odds da Betclic para estes jogos."
            : `Nenhuma em ${state.compared} ${state.compared === 1 ? "jogo comparado" : "jogos comparados"}. É o normal: a maior parte dos dias não há valor.`}
        </div>
      ) : (
        <ul className="pick-list">
          {state.rows.map(({ match, value }) => {
            const key = "1X2"[value.side], label = value.side === 0 ? match.home : value.side === 1 ? "Empate" : match.away;
            const id = `${match.id}:${key}`;
            return (
              <li key={id}>
                <span className="top-pick-pct">+{(value.ev * 100).toFixed(1).replace(".", ",")}%</span>
                <span className="top-pick-main">
                  <strong>{value.side === 1 ? "Empate" : `Vitória ${label}`}</strong>
                  <span>{match.home} – {match.away}. Betclic {two(value.odd)}, justa {two(1 / value.probability)}</span>
                </span>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => togglePick({ id, matchId: match.id, match: `${match.home} vs ${match.away}`, league: match.league, market: `${key} · ${label}`, selection: label, odds: value.odd, probability: value.probability })}
                >
                  {slip.some((p) => p.id === id) ? "Remover" : "Juntar"}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {state.step === "feito" && !state.problem && (
        <p className="fine-print">As odds são da Betclic francesa e podem ter horas: confirma a tua antes de apostar.</p>
      )}
    </section>
  );
}
