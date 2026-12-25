import { Check, X } from "lucide-react";
import type { BetState } from "../../lib/apostas-dia";

/** Certa, errada ou a percentagem de agora. */
export default function BetStateTag({ state, done }: { state: BetState | null; done: boolean }) {
  if (!state) return <span className="bet-state">à espera</span>;
  if (state.state === "aberta") return <span className="bet-state is-open"><b>{Math.round(state.probability * 100)}%</b> agora</span>;
  const won = state.state === "ganha";
  return <span className={`bet-state ${won ? "is-won" : "is-lost"}`}>{won ? <Check size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />}{done ? (won ? "Certa" : "Errada") : won ? "Já ganha" : "Perdida"}</span>;
}
