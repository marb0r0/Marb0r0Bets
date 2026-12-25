import type { BetState } from "../../lib/apostas-dia";
import Anel from "../Anel";

export const betStateText = (state: BetState | null, done: boolean): string =>
  !state ? "À espera" : state.state === "aberta" ? "Agora" : state.state === "ganha" ? (done ? "Certa" : "Já ganha") : done ? "Errada" : "Perdida";

/** Certa, errada ou a percentagem de agora, no anel da app. */
export default function BetStateTag({ state, done }: { state: BetState | null; done: boolean }) {
  return (
    <span className="bet-state">
      <Anel value={state?.state === "aberta" ? state.probability : 0} tone={state?.state ?? "espera"} size={50} />
      <small>{betStateText(state, done)}</small>
    </span>
  );
}
