import { lisbonTime } from "../lib/hora";
import { useMemo, useState } from "react";
import { Check, Clock, X } from "lucide-react";
import { TIERS, type TierId } from "../lib/bet-tiers";
import type { MatchView } from "../lib/football";
import { currentNumbers } from "../lib/day-picks";
import type { LivePick } from "../lib/registo-vivo";
import { useRegisto } from "../hooks/useRegisto";
import { useEspeciais } from "../hooks/useEspeciais";
import { SPECIAL_SPORT } from "../lib/especiais";
import SportIcon from "./SportIcon";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const timeOf = (iso: string) => lisbonTime(iso);
export const dayName = (day: string) => {
  const text = new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return text[0].toUpperCase() + text.slice(1);
};
type Kind = "vivo" | "espera" | "porJogar" | "fechada";
const kindOf = (p: LivePick): Kind => (p.won !== undefined ? "fechada" : p.agora ? "vivo" : Date.parse(p.kickoff) > Date.now() ? "porJogar" : "espera");
const ORDER: Record<Kind, number> = { vivo: 0, espera: 1, porJogar: 2, fechada: 3 };

/** Uma aposta numa linha: como está, o jogo com o marcador e a odd. */
export function LinhaAposta({ p }: { p: LivePick }) {
  const kind = kindOf(p), result = p.won ?? p.agora?.decidida ?? null;
  return (
    <li className={kind === "vivo" ? "is-vivo" : undefined}>
      <span className={result === true ? "is-won" : result === false ? "is-lost" : "is-open"}>
        {result === true ? <Check size={16} aria-label={p.won === undefined ? "Já ganha" : "Certa"} /> : result === false ? <X size={16} aria-label={p.won === undefined ? "Já perdida" : "Errada"} /> : <Clock size={15} aria-label={kind === "vivo" ? "A decorrer" : kind === "espera" ? "À espera do resultado" : "Por jogar"} />}
      </span>
      <span><strong>{p.title}</strong><small>{p.sport && p.sport !== "football" && <SportIcon sport={p.sport} size={14} />}{p.match}{p.vivo ? ", ao vivo" : ""}{p.score ? `, ${p.score}` : ""}</small></span>
      {p.agora ? <span className="linha-vivo"><b>{p.agora.marcador}</b><small>{p.agora.detalhe}</small></span> : kind === "porJogar" ? <time dateTime={p.kickoff}>{timeOf(p.kickoff)}</time> : kind === "espera" ? <small>à espera</small> : null}
      <b>{two(p.odds)}</b>
    </li>
  );
}
const SHOWN = 12;
const plural = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);

/** Todas as apostas de um dia, com o estado deste minuto. `so`: só um desporto, sem filtros. */
export default function ApostasDoDia({ day, so, own = [], matches }: { day: string; so?: "futebol"; /** Jogos do quadro, para as que faltam jogar mostrarem os números de agora. */ matches?: readonly MatchView[]; /** Guardadas neste aparelho: só servem enquanto não há registo do dia, porque é o registo que conta. */ own?: LivePick[] }) {
  const registry = useRegisto(), especiais = useEspeciais();
  const [sport, setSport] = useState<"tudo" | "futebol" | "outras" | "vivo" | "especiais">("tudo"), [tier, setTier] = useState<TierId | "all" | "grandes">("all"), [openDay, setOpenDay] = useState("");
  const picks = useMemo(() => {
    const only = so ?? sport, special = only === "tudo" || only === "especiais" ? especiais.filter((p) => !p.nula).map((p): LivePick => ({ ...p, sport: SPECIAL_SPORT[p.fonte] })) : [], mine = registry.futebol.some((p) => p.day === day) ? [] : own;
    return [...special, ...(only === "tudo" || only === "vivo" ? registry.vivo : []), ...(only === "outras" || only === "vivo" || only === "especiais" ? [] : [...registry.futebol, ...mine]), ...(only === "tudo" || only === "outras" ? registry.outras : [])]
      .filter((p) => p.day === day && (tier === "all" || (tier === "grandes" ? "grande" in p && p.grande : p.tier === tier && !("grande" in p && p.grande))))
      .map((p) => (matches && kindOf(p) === "porJogar" ? { ...p, ...currentNumbers(p, matches.find((m) => m.id === p.matchId)) } : p))
      .sort((a, b) => ORDER[kindOf(a)] - ORDER[kindOf(b)] || (kindOf(a) === "fechada" ? Date.parse(b.kickoff) - Date.parse(a.kickoff) : Date.parse(a.kickoff) - Date.parse(b.kickoff)));
  }, [registry, especiais, day, sport, tier, so, own, matches]);
  if (!registry.pronto) return <div className="empty-box">A carregar…</div>;
  if (so && !picks.length) return null;
  const count = (k: Kind) => picks.filter((p) => kindOf(p) === k).length, won = picks.filter((p) => p.won).length, lost = picks.filter((p) => p.won === false).length;
  const text = [...plural(won, "certa", "certas"), ...plural(lost, "errada", "erradas"), ...plural(count("vivo"), "a decorrer", "a decorrer"), ...plural(count("espera"), "à espera do resultado", "à espera do resultado"), ...plural(count("porJogar"), "por jogar", "por jogar")].join(", ");
  const all = openDay === day || picks.length <= SHOWN + 3;
  return (
    <section className="apostas-dia" aria-labelledby="apostas-dia">
      <div className="results-head">
        <div><h2 id="apostas-dia">{dayName(day)}</h2><p aria-live="polite">{text || "Sem apostas neste dia."}</p></div>
        {!so && <div className="results-filters">
          <select value={sport} onChange={(e) => setSport(e.target.value as typeof sport)} aria-label="Desporto"><option value="tudo">Todos os desportos</option><option value="futebol">Futebol</option><option value="outras">Outras modalidades</option><option value="vivo">Ao vivo</option><option value="especiais">Jogadores e cantos</option></select>
          <select value={tier} onChange={(e) => setTier(e.target.value as TierId | "all" | "grandes")} aria-label="Categoria"><option value="all">Todas as categorias</option>{TIERS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}<option value="grandes">Odds de 2 a 4</option></select>
        </div>}
      </div>
      {picks.length > 0 && <ul className="day-results">{(all ? picks : picks.slice(0, SHOWN)).map((p) => <LinhaAposta key={`${p.tier}:${p.matchId}:${p.market}`} p={p} />)}</ul>}
      {!all && <button type="button" className="secondary-btn" onClick={() => setOpenDay(day)}>Mostrar todas as {picks.length}</button>}
    </section>
  );
}
