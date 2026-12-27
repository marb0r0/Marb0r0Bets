import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { fetchPublicPicks } from "../lib/dados-client";
import { allFootball, settlePick, type SavedPick } from "../lib/day-picks";
import type { MatchView } from "../lib/football";

let known: SavedPick[] = [];
const listeners = new Set<(list: SavedPick[]) => void>();
/** O que tínhamos dito deste jogo, e se acertou. Sem apostas nossas não aparece nada. */
export default function NossasApostas({ match }: { match: MatchView }) {
  const [list, setList] = useState(known);
  useEffect(() => {
    listeners.add(setList);
    void fetchPublicPicks().then((file) => { if (!file) return; const next = allFootball({ futebol: file.escolhas, destaques: file.destaques }); if (next.length !== known.length) { known = next; for (const tell of listeners) tell(next); } });
    return () => { listeners.delete(setList); };
  }, [match.phase]);
  const own = [...new Map(list.filter((p) => p.matchId === match.id).map((p) => [p.market, settlePick(p, match)])).values()].filter((p) => p.won !== undefined);
  if (!own.length) return null;
  return <span className="nossas">{own.map((p) => <span key={p.market} className={p.won ? "is-won" : "is-lost"}>{p.won ? <Check size={15} aria-label="Certa" /> : <X size={15} aria-label="Errada" />}{p.title}</span>)}</span>;
}
