import { lisbonTime } from "../lib/hora";
import { useMemo, useState } from "react";
import { Check, Clock, X } from "lucide-react";
import { TIERS, type TierId } from "../lib/bet-tiers";
import type { MatchView } from "../lib/football";
import { currentNumbers } from "../lib/day-picks";
import type { LivePick } from "../lib/registo-vivo";
import { useRegisto } from "../hooks/useRegisto";
import { useMultiplas } from "../hooks/useConversa";
import { useEspeciais } from "../hooks/useEspeciais";
import { SPECIAL_SPORT } from "../lib/especiais";
import type { Origin } from "../lib/lista-prognosticos";
import { multiChance, multiName, multiOdds, multiStart, type Multi } from "../lib/multiplas";
import type { AnySport } from "../lib/multi-sport-types";
import FiltroDesporto, { type SportChoice } from "./FiltroDesporto";
import SportIcon from "./SportIcon";
import { PorResultado } from "./ResultadosEmFalta";
import { manualKey } from "../lib/resultado-manual";
import { isAdmin } from "../lib/role";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const timeOf = (iso: string) => lisbonTime(iso);
export const dayName = (day: string) => {
  const text = new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return text[0].toUpperCase() + text.slice(1);
};
/** Uma múltipla conta como uma aposta: na lista também é uma linha. */
const multiRow = (m: Multi): LivePick => ({ day: m.day, tier: "arriscadas", matchId: m.id, match: `${m.pernas.length} jogos, já certos: ${m.pernas.filter((l) => l.won).length}`, kickoff: new Date(multiStart(m)).toISOString(), market: "multipla", title: multiName(m), probability: multiChance(m), odds: multiOdds(m), ...(m.won === undefined ? {} : { won: m.won }) });
type Kind = "vivo" | "espera" | "porJogar" | "fechada";
const kindOf = (p: LivePick): Kind => (p.won !== undefined ? "fechada" : p.agora ? "vivo" : Date.parse(p.kickoff) > Date.now() ? "porJogar" : "espera");
const ORDER: Record<Kind, number> = { vivo: 0, espera: 1, porJogar: 2, fechada: 3 };

/** Uma aposta numa linha: como está, o jogo com o marcador e a odd. */
export function LinhaAposta({ p, corrigir = false }: { p: LivePick; /** Mostra o botão de corrigir. */ corrigir?: boolean }) {
  const [open, setOpen] = useState<"" | "aberto" | "guardado">("");
  const kind = kindOf(p), result = p.won ?? p.agora?.decidida ?? null;
  return (
    <li className={kind === "vivo" ? "is-vivo" : undefined}>
      <span className={result === true ? "is-won" : result === false ? "is-lost" : "is-open"}>
        {result === true ? <Check size={16} aria-label={p.won === undefined ? "Já ganha" : "Certa"} /> : result === false ? <X size={16} aria-label={p.won === undefined ? "Já perdida" : "Errada"} /> : <Clock size={15} aria-label={kind === "vivo" ? "A decorrer" : kind === "espera" ? "À espera do resultado" : "Por jogar"} />}
      </span>
      <span><strong>{p.title}</strong><small>{p.sport && p.sport !== "football" && <SportIcon sport={p.sport} size={14} />}{p.match}{p.vivo ? ", ao vivo" : ""}{p.score ? `, ${p.score}` : ""}{p.antes ? `. Corrigida à mão, estava ${p.antes.nula ? "a não contar" : p.antes.won ? "certa" : "errada"}` : ""}</small></span>
      {p.agora ? <span className="linha-vivo"><b>{p.agora.marcador}</b><small>{p.agora.detalhe}</small></span> : kind === "porJogar" ? <time dateTime={p.kickoff}>{timeOf(p.kickoff)}</time> : kind === "espera" ? <small>à espera</small> : null}
      <b>{two(p.odds)}</b>
      {corrigir && kind === "fechada" && <div className="corrigir">
        {open === "guardado" ? <small role="status">Guardado. Aparece para todos dentro de 10 minutos.</small> : <button type="button" className="link-btn" aria-expanded={open === "aberto"} aria-label={`Corrigir: ${p.title}, ${p.match}`} onClick={() => setOpen(open ? "" : "aberto")}>{open ? "Fechar" : "Corrigir"}</button>}
        {open === "aberto" && <div className="em-falta-linha"><PorResultado chave={manualKey(p)} title={p.title} corrige onDone={() => setOpen("guardado")} /><small>O resultado antigo continua à vista, com a nota de que foi corrigido à mão.</small></div>}
      </div>}
    </li>
  );
}
const SHOWN = 12;
const plural = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);

/** Todas as apostas de um dia, com o estado deste minuto. `so`: só um desporto, sem filtros. */
export default function ApostasDoDia({ day, so, own = [], matches }: { day: string; so?: "futebol"; /** Jogos do quadro, para as que faltam jogar mostrarem os números de agora. */ matches?: readonly MatchView[]; /** Guardadas neste aparelho: só servem enquanto não há registo do dia, porque é o registo que conta. */ own?: LivePick[] }) {
  const registry = useRegisto(), especiais = useEspeciais(), everyMulti = useMultiplas(), multis = useMemo(() => (so ? [] : everyMulti.filter((m) => m.day === day && !m.nula).map(multiRow)), [everyMulti, day, so]);
  const [sport, setSport] = useState<SportChoice>("all"), [kind, setKind] = useState<Origin | "multipla" | "tudo">("tudo"), [tier, setTier] = useState<TierId | "all" | "grandes">("all"), [openDay, setOpenDay] = useState("");
  const every = useMemo(() => {
    const mine = registry.futebol.some((p) => p.day === day) ? [] : own, row = (origem: Origin) => (p: LivePick) => ({ p, origem, sport: p.sport ?? ("football" as const) });
    return [
      ...[...registry.futebol, ...mine].map(row("antes")),
      ...(so ? [] : [...registry.outras.map(row("antes")), ...registry.vivo.map(row("vivo")), ...especiais.filter((p) => !p.nula).map((p) => row("especial")({ ...p, sport: SPECIAL_SPORT[p.fonte] }))]),
    ].filter(({ p }) => p.day === day);
  }, [registry, especiais, day, so, own]);
  const counts = useMemo(() => { const out = new Map<AnySport, number>(); for (const e of every) out.set(e.sport, (out.get(e.sport) ?? 0) + 1); return out; }, [every]);
  const rows = useMemo(() => every
    .filter(({ p, origem, sport: own_ }) => (sport === "all" || own_ === sport) && (kind === "tudo" || origem === kind) && (tier === "all" || (tier === "grandes" ? "grande" in p && p.grande : p.tier === tier && !("grande" in p && p.grande))))
    .map((e) => (matches && kindOf(e.p) === "porJogar" ? { ...e, p: { ...e.p, ...currentNumbers(e.p, matches.find((m) => m.id === e.p.matchId)) } } : e))
    .sort(({ p: a }, { p: b }) => ORDER[kindOf(a)] - ORDER[kindOf(b)] || (kindOf(a) === "fechada" ? Date.parse(b.kickoff) - Date.parse(a.kickoff) : Date.parse(a.kickoff) - Date.parse(b.kickoff))), [every, sport, kind, tier, matches]);
  const withMultis = sport === "all" && tier === "all" && (kind === "tudo" || kind === "multipla") ? [...multis].sort((a, b) => ORDER[kindOf(a)] - ORDER[kindOf(b)]) : [], filtered = sport !== "all" || kind !== "tudo" || tier !== "all";
  const picks = [...withMultis, ...rows.map((e) => e.p)];
  if (!registry.pronto) return <div className="empty-box">A carregar…</div>;
  if (so && !picks.length) return null;
  const count = (k: Kind) => picks.filter((p) => kindOf(p) === k).length, won = picks.filter((p) => p.won).length, lost = picks.filter((p) => p.won === false).length;
  const text = [...plural(won, "certa", "certas"), ...plural(lost, "errada", "erradas"), ...plural(count("vivo"), "a decorrer", "a decorrer"), ...plural(count("espera"), "à espera do resultado", "à espera do resultado"), ...plural(count("porJogar"), "por jogar", "por jogar")].join(", ");
  const all = openDay === day || picks.length <= SHOWN + 3;
  return (
    <section className="apostas-dia" aria-labelledby="apostas-dia">
      <div className="results-head">
        {/* Sem filtros, estes números já estão no painel. */}
        <div><h2 id="apostas-dia">{so ? dayName(day) : "Apostas do dia"}</h2>{(so || filtered || !picks.length) && <p aria-live="polite">{text || (filtered ? "Nenhuma aposta assim neste dia." : "Sem apostas neste dia.")}</p>}</div>
        {!so && <div className="results-filters">
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Tipo de aposta"><option value="tudo">Todos os tipos</option><option value="antes">Antes do jogo</option><option value="vivo">Ao vivo</option><option value="especial">Jogadores e cantos</option>{multis.length > 0 && <option value="multipla">Múltiplas</option>}</select>
          <select value={tier} onChange={(e) => setTier(e.target.value as TierId | "all" | "grandes")} aria-label="Categoria"><option value="all">Todas as categorias</option>{TIERS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}<option value="grandes">Odds de 2 a 4</option></select>
        </div>}
      </div>
      {!so && counts.size > 1 && <div className="apostas-dia-desportos"><FiltroDesporto value={sport} onChange={setSport} counts={counts} extra={multis.length} /></div>}
      {picks.length > 0 && <ul className="day-results">{withMultis.map((p) => <LinhaAposta key={p.matchId} p={p} />)}{(all ? rows : rows.slice(0, Math.max(0, SHOWN - withMultis.length))).map(({ p, origem }) => <LinhaAposta key={`${origem}:${p.tier}:${p.matchId}:${p.market}:${p.title}`} p={p} corrigir={!so && isAdmin()} />)}</ul>}
      {!all && <button type="button" className="secondary-btn" onClick={() => setOpenDay(day)}>Mostrar todas as {picks.length}</button>}
    </section>
  );
}
