import { useEffect, useMemo, useState } from "react";
import type { LiveMatchAgentReport, MatchAgentReport } from "../lib/agent-engine";
import { BETCLIC_CHANGED_EVENT, loadBetclicOdds } from "../lib/betclic-odds";
import { buildBetTiers, PER_TIER, TIERS } from "../lib/bet-tiers";
import type { LiveForecast, MatchView } from "../lib/football";
import type { SlipPick } from "../types";

/** As apostas do jogo em três níveis de risco: cautelosas, normais e arriscadas. */
export default function BetTiersPanel({
  match, report = null, live = null, liveReport = null, slip = [], togglePick, weak = false,
}: {
  match: MatchView;
  report?: MatchAgentReport | null;
  live?: LiveForecast | null;
  liveReport?: LiveMatchAgentReport | null;
  slip?: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  /** Sem odds nem histórico: as percentagens valem pouco. */
  weak?: boolean;
}) {
  const [betclic, setBetclic] = useState(() => loadBetclicOdds(window.localStorage, match.id));
  useEffect(() => {
    const read = () => setBetclic(loadBetclicOdds(window.localStorage, match.id));
    read();
    window.addEventListener(BETCLIC_CHANGED_EVENT, read);
    return () => window.removeEventListener(BETCLIC_CHANGED_EVENT, read);
  }, [match.id]);
  const tiers = useMemo(() => buildBetTiers({ match, report, live, liveReport, betclic }), [match, report, live, liveReport, betclic]);
  if (!tiers) return null;
  const phase = match.phase === "in" ? "live" : "pre";

  return (
    <section className="bet-tiers" aria-label={`Apostas para ${match.home} vs ${match.away}`}>
      {weak && <p className="text-warning">Há poucos dados deste jogo. Usa estas apostas só como orientação.</p>}
      <div className="bet-tiers-grid">
        {TIERS.map(({ id, name, range }) => (
          <div className={`bet-tier is-${id}`} key={id}>
            <h4>{name} <small>{range}</small></h4>
            <ul>
              {tiers[id].map((bet) => {
                const pickId = `${match.id}:${phase}:${bet.id}`;
                const active = slip.some((item) => item.id === pickId);
                const odds = bet.bookOdds ?? bet.fairOdds;
                return (
                  <li key={bet.id}>
                    <span className="bet-tier-text">
                      <strong>{bet.title}</strong>
                      <small>
                        {Math.round(bet.probability * 100)}% de hipóteses
                        {bet.bookOdds !== null && `. Compensa acima de ${bet.fairOdds.toFixed(2)}`}
                        {/devolve/.test(bet.title) && ". Não conta os casos em que devolvem"}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="secondary-btn"
                      aria-pressed={active}
                      disabled={!togglePick}
                      aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${bet.title}, odd ${bet.bookOdds === null ? "justa " : ""}${odds.toFixed(2)}`}
                      onClick={() => togglePick?.({
                        id: pickId,
                        matchId: match.id,
                        match: `${match.home} vs ${match.away}`,
                        league: match.league,
                        market: bet.market,
                        selection: bet.selection,
                        odds: Number(odds.toFixed(2)),
                        oddsSource: bet.bookOdds !== null ? "book" : "fair",
                        probability: bet.probability,
                        sport: "football",
                      })}
                    >
                      <b>{odds.toFixed(2)}</b>
                      <small>{active ? "no boletim" : bet.bookOdds !== null ? "na casa" : "odd justa"}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
            {tiers[id].length < PER_TIER && (
              <p>{phase === "live" ? "O resultado já não deixa mais apostas nesta faixa." : "O jogo é tão desequilibrado que não há mais apostas nesta faixa."}</p>
            )}
          </div>
        ))}
      </div>
      <p>“Odd justa” é a mínima para compensar, calculada pelo nosso modelo. Se a tua casa pagar menos do que isso, não apostes.</p>
    </section>
  );
}
