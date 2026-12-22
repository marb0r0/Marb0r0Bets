import { useEffect, useState } from "react";
import type { MatchView } from "../lib/football";
import {
  BETCLIC_CHANGED_EVENT, betclicMargin, betclicReference, evaluateBetclicOdd, loadBetclicOdds, parseOdd, saveBetclicOdd,
  type BetclicOdds, type BetclicSide,
} from "../lib/betclic-odds";
import { fetchSharpOdds, type OddsProblem } from "../lib/odds-client";
import { findSharpMatch, SUSPICIOUS_EV, type SharpMatch } from "../lib/sharp-odds";
import type { SlipPick } from "../types";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const LEVEL = {
  above: { text: "Paga acima", className: "text-positive" },
  level: { text: "Em linha", className: "" },
  below: { text: "Paga abaixo", className: "text-warning" },
} as const;

/** Odd da Betclic, automática ou escrita, e se compensa face às casas de referência. */
export default function BetclicOddsBox({
  match,
  slip,
  togglePick,
}: {
  match: MatchView;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
}) {
  const [saved, setSaved] = useState<BetclicOdds | null>(() => loadBetclicOdds(window.localStorage, match.id));
  const [text, setText] = useState<Record<BetclicSide, string>>(() => ({
    home: saved?.home ? two(saved.home) : "",
    draw: saved?.draw ? two(saved.draw) : "",
    away: saved?.away ? two(saved.away) : "",
  }));
  const [open, setOpen] = useState(saved !== null);
  const [sharp, setSharp] = useState<SharpMatch | null>(null);
  const [problem, setProblem] = useState<OddsProblem | "jogo sem odds" | null>(null);
  const { home, away, kickoff, leagueId } = match;

  useEffect(() => {
    // Só pede odds quando a caixa abre: o plano gratuito tem um limite por mês.
    if (!open) return;
    let active = true;
    void fetchSharpOdds(leagueId).then((answer) => {
      if (!active) return;
      const found = answer.data ? findSharpMatch({ home, away, kickoff }, answer.data.jogos) : null;
      setSharp(found);
      setProblem(answer.problem ?? (found ? null : "jogo sem odds"));
    });
    return () => { active = false; };
  }, [open, leagueId, home, away, kickoff]);

  const reference = sharp
    ? { source: "market" as const, probabilities: { home: sharp.justa[0], draw: sharp.justa[1], away: sharp.justa[2] } }
    : betclicReference(match);
  const auto: Partial<Record<BetclicSide, number>> = sharp?.betclic ? { home: sharp.betclic[0], draw: sharp.betclic[1], away: sharp.betclic[2] } : {};
  const used: BetclicOdds = { home: saved?.home ?? auto.home, draw: saved?.draw ?? auto.draw, away: saved?.away ?? auto.away, updatedAt: "" };
  const margin = betclicMargin(used);
  const sides = [
    { side: "home", key: "1", label: match.home },
    { side: "draw", key: "X", label: "Empate" },
    { side: "away", key: "2", label: match.away },
  ] as const;

  const change = (side: BetclicSide, value: string) => {
    setText((prev) => ({ ...prev, [side]: value }));
    setSaved(saveBetclicOdd(window.localStorage, match.id, side, parseOdd(value)));
    window.dispatchEvent(new Event(BETCLIC_CHANGED_EVENT));
  };

  return (
    <details className="betclic-box" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Compensa na Betclic?</summary>
      <div className="betclic-grid">
        {sides.map(({ side, key, label }) => {
          const odd = used[side];
          const verdict = odd ? evaluateBetclicOdd(reference.probabilities[side], odd) : null;
          const invalid = text[side].trim() !== "" && parseOdd(text[side]) === null;
          const id = `${match.id}:${key}`;
          const inSlip = slip.some((pick) => pick.id === id);
          return (
            <div className="betclic-cell" key={side}>
              <label htmlFor={`betclic-${match.id}-${side}`}>
                {key} · {label}
              </label>
              <input
                id={`betclic-${match.id}-${side}`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder={auto[side] ? two(auto[side]!) : "ex.: 1,85"}
                value={text[side]}
                aria-invalid={invalid}
                onChange={(event) => change(side, event.target.value)}
              />
              {invalid ? (
                <small className="text-warning">Escreve uma odd, como 1,85.</small>
              ) : verdict && odd ? (
                <>
                  <small className={reference.source === "market" && verdict.ev < SUSPICIOUS_EV ? LEVEL[verdict.level].className : ""}>
                    {verdict.ev >= SUSPICIOUS_EV
                      ? "Diferença grande demais: confirma a odd."
                      : `${LEVEL[verdict.level].text} (${verdict.ev >= 0 ? "+" : ""}${(verdict.ev * 100).toFixed(1).replace(".", ",")}%), justa ${two(verdict.fairOdd)}`}
                  </small>
                  <button
                    type="button"
                    className="link-btn compact-link-btn"
                    onClick={() =>
                      togglePick({
                        id,
                        matchId: match.id,
                        match: `${match.home} vs ${match.away}`,
                        league: match.league,
                        market: `${key} · ${label}`,
                        selection: label,
                        odds: odd,
                        probability: reference.probabilities[side],
                      })
                    }
                  >
                    {inSlip ? "Remover do boletim" : "Pôr no boletim"}
                  </button>
                </>
              ) : (
                <small>Justa {two(1 / Math.max(0.001, reference.probabilities[side]))}</small>
              )}
            </div>
          );
        })}
      </div>
      <small className="muted-inline">
        {sharp
          ? `Comparado com ${sharp.referencias.join(" e ")}, sem margem.${sharp.betclic ? " As odds a cinzento são da Betclic francesa: escreve a tua se for diferente." : " Escreve a odd que vês na Betclic."}`
          : reference.source === "market"
            ? `Comparado com as odds ${match.book ?? "da ESPN"} sem margem. Escreve a odd que vês na Betclic.`
            : "Sem odds de outra casa: comparado só com o modelo, que ainda não provou vantagem."}
        {problem === "sem chave" && " A comparação automática com a Pinnacle ainda não está ligada."}
        {problem === "sem pedidos" && " Os pedidos gratuitos deste mês acabaram."}
        {margin === null
          ? ""
          : margin < 0
            ? " Confirma as três odds: juntas não deixam margem à casa, o que costuma ser engano a escrever."
            : ` Margem da Betclic: ${(margin * 100).toFixed(1).replace(".", ",")}%.`} Pagar acima não garante lucro em cada aposta.
      </small>
    </details>
  );
}
