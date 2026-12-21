import { useState } from "react";
import type { MatchView } from "../lib/football";
import {
  betclicMargin,
  betclicReference,
  evaluateBetclicOdd,
  loadBetclicOdds,
  parseOdd,
  saveBetclicOdd,
  type BetclicOdds,
  type BetclicSide,
} from "../lib/betclic-odds";
import type { SlipPick } from "../types";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const LEVEL = {
  above: { text: "Paga acima", className: "text-positive" },
  level: { text: "Em linha", className: "" },
  below: { text: "Paga abaixo", className: "text-warning" },
} as const;

/** Campo para escrever a odd da Betclic e ver se compensa face ao mercado. */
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
  const [startsOpen] = useState(saved !== null);
  const reference = betclicReference(match);
  const margin = betclicMargin(saved);
  const sides = [
    { side: "home", key: "1", label: match.home },
    { side: "draw", key: "X", label: "Empate" },
    { side: "away", key: "2", label: match.away },
  ] as const;

  const change = (side: BetclicSide, value: string) => {
    setText((prev) => ({ ...prev, [side]: value }));
    setSaved(saveBetclicOdd(window.localStorage, match.id, side, parseOdd(value)));
  };

  return (
    <details className="betclic-box" open={startsOpen}>
      <summary>Odd Betclic: escreve e compara</summary>
      <div className="betclic-grid">
        {sides.map(({ side, key, label }) => {
          const odd = saved?.[side];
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
                placeholder="ex.: 1,85"
                value={text[side]}
                aria-invalid={invalid}
                onChange={(event) => change(side, event.target.value)}
              />
              {invalid ? (
                <small className="text-warning">Escreve uma odd, como 1,85.</small>
              ) : verdict && odd ? (
                <>
                  <small className={reference.source === "market" ? LEVEL[verdict.level].className : ""}>
                    {LEVEL[verdict.level].text} ({verdict.ev >= 0 ? "+" : ""}
                    {(verdict.ev * 100).toFixed(1).replace(".", ",")}%) · justa {two(verdict.fairOdd)}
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
        {reference.source === "market"
          ? `Comparado com as odds ${match.book ?? "da ESPN"} sem margem.`
          : "Sem odds de outra casa: comparado só com o modelo, que ainda não provou vantagem."}
        {margin === null
          ? ""
          : margin < 0
            ? " Confirma as três odds: juntas não deixam margem à casa, o que costuma ser engano a escrever."
            : ` Margem da Betclic: ${(margin * 100).toFixed(1).replace(".", ",")}%.`} Pagar acima do
        mercado não garante lucro. As odds ficam guardadas neste browser.
      </small>
    </details>
  );
}
