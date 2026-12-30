import { useMemo } from "react";
import { preSlipId, type PrePick } from "../lib/pre-vivo";
import { SPECIAL_SPORT, type SpecialPick } from "../lib/especiais";
import { lisbonTime } from "../lib/hora";
import { STRONG_ODD } from "../lib/lista-prognosticos";
import { isHigh, isOpenMulti, multiStart, type Multi } from "../lib/multiplas";
import type { LivePick } from "../lib/registo-vivo";
import type { SlipPick } from "../types";
import { useMelhores } from "../hooks/useMelhores";
import { reaches } from "../lib/valor-aposta";
import Anel from "./Anel";
import { LinhaMultipla } from "./Multipla";
import SportIcon from "./SportIcon";

/** Números de jogadores, cantos e remates na lista. */
const SPECIALS = 2;
const SHOWN = 4, two = (value: number) => value.toFixed(2).replace(".", ",");
/** O que ainda se pode apostar hoje com odd mais alta: simples a partir de 2 e as múltiplas altas. */
export default function ApostasFortes({ picks, especiais, multis, day, slip, togglePick, onSeeAll }: { picks: readonly LivePick[]; especiais: readonly SpecialPick[]; multis: readonly Multi[]; day: string; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; onSeeAll: () => void }) {
  const melhores = useMelhores();
  const list = useMemo((): Array<PrePick & { preco?: { casa: string; odd: number } }> => {
    const priced = (p: PrePick) => { const best = melhores[p.sport ? `${p.matchId}|${p.market}|${p.title}` : `${p.matchId}|${p.market}`]; return best ? { ...p, preco: best } : p; }, pays = (p: { preco?: { odd: number }; probability: number }) => Boolean(p.preco && reaches(p.preco.odd, 1 / p.probability));
    const now = Date.now(), seen = new Set<string>();
    let special = 0;
    return [...picks.map((p) => ({ ...p }) as unknown as PrePick), ...especiais.filter((p) => !p.nula && !p.fora).map((p) => { const sport = SPECIAL_SPORT[p.fonte]; return { ...p, esp: true, sport: sport === "football" ? undefined : sport } as unknown as PrePick; })]
      .filter((p) => p.day === day && p.won === undefined && p.odds >= STRONG_ODD && Date.parse(p.kickoff) > now)
      .map((p): PrePick & { preco?: { casa: string; odd: number } } => priced(p))
      // Quando se sabe que a casa paga menos do que o mínimo, a aposta não entra.
      .filter((p) => !p.preco || pays(p))
      // Primeiro o futebol; dentro dele, as que uma casa já paga bem e depois a que tem mais hipóteses. Uma por jogo.
      .sort((a, b) => Number(Boolean(a.sport)) - Number(Boolean(b.sport)) || Number(pays(b)) - Number(pays(a)) || b.probability - a.probability).filter((p) => !seen.has(p.matchId) && Boolean(seen.add(p.matchId)) && !((p as { esp?: boolean }).esp && ++special > SPECIALS)).slice(0, SHOWN);
  }, [picks, especiais, day, melhores]);
  const high = multis.filter((m) => m.day === day && isHigh(m) && isOpenMulti(m) && multiStart(m) > Date.now());
  if (!list.length && !high.length) return null;
  return (
    <section className="fortes" aria-labelledby="fortes">
      <header><h2 id="fortes">Para arriscar</h2><p>Falham mais vezes do que acertam. Só compensam na odd mínima ou acima.</p></header>
      {list.length > 0 && <ul>{list.map((p) => {
        const id = preSlipId(p), active = slip.some((s) => s.id === id);
        return (
          <li key={id}>
            <Anel value={p.probability} size={46} />
            <span><b>{p.title}</b><small>{p.sport && <SportIcon sport={p.sport} size={14} />}{p.match}, {lisbonTime(p.kickoff)}</small></span>
            <button type="button" className="secondary-btn" aria-pressed={active} aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${p.title}, ${p.match}`} onClick={() => togglePick({ id, matchId: p.matchId, match: p.match.replace(" – ", " vs "), league: p.liga ?? "", market: p.market, selection: p.selection ?? p.title, odds: p.preco?.odd ?? p.odds, oddsSource: p.preco || p.casa ? "book" : "fair", probability: p.probability, sport: p.sport ?? "football", kickoff: p.kickoff })}>{two(p.preco?.odd ?? p.odds)}<small>{p.preco ? p.preco.casa : p.casa ? "na casa" : "mínima"}</small></button>
          </li>
        );
      })}</ul>}
      {high.length > 0 && <div className="prog-multiplas">{high.map((m) => <LinhaMultipla key={m.id} m={m} slip={slip} togglePick={togglePick} />)}</div>}
      <button type="button" className="link-btn" onClick={onSeeAll}>Ver todos os prognósticos</button>
    </section>
  );
}
