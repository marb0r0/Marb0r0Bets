import { Check, ChevronDown, Plus, X } from "lucide-react";
import { lisbonTime } from "../lib/hora";
import { isOpenMulti, multiChance, multiName, multiOdds, multiStart, type Multi, type MultiLeg } from "../lib/multiplas";
import { percentText } from "../lib/percentagem";
import { pt } from "../pt/texto";
import type { SlipPick } from "../types";
import Anel from "./Anel";
import { TeamCrest } from "./MatchInsights";
import SportIcon from "./SportIcon";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const slipId = (l: MultiLeg) => `${l.matchId}:pre:${l.market}`;
export const multiState = (m: Multi): "aberta" | "ganha" | "perdida" | "nula" => (isOpenMulti(m) ? "aberta" : m.nula ? "nula" : m.won ? "ganha" : "perdida");

function Perna({ leg }: { leg: MultiLeg }) {
  const [home = "", away = ""] = leg.match.split(" – "), state = leg.nula || leg.incerta ? "nula" : leg.won === undefined ? "aberta" : leg.won ? "ganha" : "perdida";
  return (
    <li className={`is-${state}`}>
      <span className="multipla-escudos">{leg.sport && !leg.logos ? <SportIcon sport={leg.sport} size={22} /> : <><TeamCrest name={home} logo={leg.logos?.[0] ?? null} size={24} /><TeamCrest name={away} logo={leg.logos?.[1] ?? null} size={24} /></>}</span>
      <span className="multipla-aposta"><b>{leg.title}</b><small>{leg.match}</small></span>
      <span className="multipla-estado">
        {state === "nula" ? <small>Não conta</small> : state !== "aberta" ? <><b>{leg.score}</b><i>{leg.won ? <Check size={16} strokeWidth={3} aria-label="Certa" /> : <X size={16} strokeWidth={3} aria-label="Errada" />}</i></>
          : leg.ao ? <span className="is-agora"><b>{leg.ao[0]}–{leg.ao[1]}</b><small>{pt(leg.minuto ?? "")}</small></span> : <time dateTime={leg.kickoff}>{lisbonTime(leg.kickoff)}</time>}
      </span>
    </li>
  );
}

/** Uma múltipla, da proposta ao resultado. `fecho`: o cartão que chega quando ela se decide. */
export default function Multipla({ multi, slip, togglePick, fecho = false, id }: { multi: Multi; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; fecho?: boolean; id?: string }) {
  const state = multiState(multi), open = state === "aberta", real = multi.pernas.filter((l) => !l.nula), name = multiName(multi), inSlip = (l: MultiLeg) => slip.some((p) => p.id === slipId(l)), all = multi.pernas.every(inSlip);
  const add = () => { for (const l of multi.pernas) if (inSlip(l) === all) togglePick({ id: slipId(l), matchId: l.matchId, match: l.match.replace(" – ", " vs "), league: "", market: l.market, selection: l.selection ?? l.title, odds: Math.ceil(100 / l.probability - 1e-6) / 100, oddsSource: "fair", probability: l.probability, sport: l.sport ?? "football", kickoff: l.kickoff }); };
  return (
    <article id={id} className={`multipla is-${state}${fecho ? " is-fecho" : ""}`} aria-label={`${name}, ${multi.pernas.length} jogos`}>
      <header>
        {open ? <Anel value={multiChance(multi)} size={62} label={`${percentText(multiChance(multi))} de hipótese`} /> : state !== "nula" && <span className="veredito-sinal">{multi.won ? <Check size={30} strokeWidth={3} aria-hidden="true" /> : <X size={30} strokeWidth={3} aria-hidden="true" />}</span>}
        <div><h3>{open ? `${name}` : state === "nula" ? `${name}: não conta` : `${name} ${multi.won ? "certa" : "errada"}`}</h3><p>{open ? "Têm de acertar todas." : `Jogos certos: ${real.filter((l) => l.won).length} em ${real.length}`}</p></div>
        {state !== "nula" && <p className="multipla-odd"><small>Odd mínima</small><b>{two(multiOdds(multi))}</b></p>}
      </header>
      <ul>{multi.pernas.map((l) => <Perna key={`${l.matchId}|${l.market}`} leg={l} />)}</ul>
      {open && multiStart(multi) > Date.now() && <footer><button type="button" className={all ? "secondary-btn" : "primary-btn"} aria-pressed={all} onClick={add}>{all ? <><Check size={17} /> No boletim</> : <><Plus size={17} /> Juntar as {multi.pernas.length} ao boletim</>}</button></footer>}
    </article>
  );
}
const STATE = { aberta: "aberta", ganha: "certa", perdida: "errada", nula: "não conta" } as const;
/** Uma múltipla numa linha; ao abrir, mostra os jogos. */
export function LinhaMultipla({ m, slip, togglePick }: { m: Multi; slip: SlipPick[]; togglePick: (pick: SlipPick) => void }) {
  const state = multiState(m), done = m.pernas.filter((l) => l.won).length;
  return (
    <details className={`prog-multipla is-${state}`}>
      <summary><Anel value={multiChance(m)} tone={state === "ganha" ? "ganha" : state === "perdida" ? "perdida" : state === "nula" ? "espera" : "aberta"} size={46} /><span><strong>{multiName(m)}</strong><small>{m.pernas.length} jogos, {state === "aberta" && multiStart(m) > Date.now() ? `às ${lisbonTime(multiStart(m))}` : `${done} ${done === 1 ? "certo" : "certos"}`}</small></span><span className="prog-estado"><b>{two(multiOdds(m))}</b><small>{STATE[state]}</small></span><ChevronDown size={18} aria-hidden="true" /></summary>
      <Multipla multi={m} slip={slip} togglePick={togglePick} />
    </details>
  );
}
