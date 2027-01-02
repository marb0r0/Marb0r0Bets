import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ImageDown } from "lucide-react";
import { useBank, Valor } from "./Banca";
import ConfirmarJogo from "./ConfirmarJogo";
import FiltroDesporto, { type SportChoice } from "./FiltroDesporto";
import { LiveCredit } from "./LiveCredit";
import { LinhaMultipla } from "./Multipla";
import { TeamCrest } from "./MatchInsights";
import SportIcon from "./SportIcon";
import Anel from "./Anel";
import PainelDia from "./PainelDia";
import { useMelhores, type Best } from "../hooks/useMelhores";
import { useCanceladas, useMultiplas } from "../hooks/useConversa";
import { useDesportos } from "../hooks/useDesportos";
import { useEspeciais } from "../hooks/useEspeciais";
import { useRegisto } from "../hooks/useRegisto";
import { TIERS } from "../lib/bet-tiers";
import { fetchPublicPicks } from "../lib/dados-client";
import { currentNumbers, dayOf, type PublicPicks } from "../lib/day-picks";
import type { MatchView } from "../lib/football";
import { lisbonTime } from "../lib/hora";
import { sharePicks } from "../lib/imagem-escolhas";
import { entriesOf, groupByGame, infoOf, notCancelled, passes, sportOf, tallyOf, type Entry, type Filter, type Group } from "../lib/lista-prognosticos";
import type { AnySport } from "../lib/multi-sport-types";
import { tiersUnderWatch } from "../lib/qualidade";
import { priceState, type Bank } from "../lib/valor-aposta";
import { pt } from "../pt/texto";
import type { SlipPick } from "../types";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const bestKey = (e: Entry) => (e.pick.sport && e.pick.sport !== "football" ? `${e.pick.matchId}|${e.pick.market}|${e.pick.title}` : `${e.pick.matchId}|${e.pick.market}`);
/** Só estas odds de casa se atualizam com o jogo; as outras são as da hora a que a aposta saiu. */
const FRESH = new Set(["1", "X", "2", "1X", "12", "X2"]);
/** O preço que se pode aceitar agora: o mais alto das casas do dono, ou o do quadro se ainda estiver certo. */
const priceNow = (e: Entry, melhor: Best | undefined): { odd: number; casa: string | null } | null => (melhor ? { odd: melhor.odd, casa: melhor.casa } : e.pick.casa && !e.pick.sport && FRESH.has(e.pick.market) ? { odd: e.pick.odds, casa: null } : null);
const PRICE = { boa: "Compensa", perto: "Quase no mínimo", fraca: "Abaixo do mínimo" } as const;
const FEW = 4, NAMES = { especial: "Jogadores e cantos", vivo: "Ao vivo" } as const;
type Pick_ = { slip: SlipPick[]; togglePick: (pick: SlipPick) => void; bank: Bank | null };

function Aposta({ e, g, slip, togglePick, bank, melhor }: { e: Entry; g: Group; melhor?: Best } & Pick_) {
  const p = e.pick, result = p.won ?? null, going = result === null ? p.agora?.decidida ?? null : null, free = result === null && !e.aviso?.startsWith("Está") && !e.aviso?.startsWith("Não") && (g.fase === "pre" || (e.origem === "vivo" && g.fase === "in")), active = slip.some((s) => s.id === e.slipId);
  // Mostra-se o melhor preço que se conhece; sem nenhum, o mínimo que vale a pena aceitar.
  const now = g.fase === "pre" && e.origem !== "vivo" ? priceNow(e, melhor) : null, odds = now?.odd ?? (g.fase === "pre" && p.casa ? Math.ceil(100 / p.probability - 1e-6) / 100 : p.odds), booked = now !== null || (p.casa === true && g.fase !== "pre"), state = now ? priceState(now.odd, p.probability) : null, best = now?.casa ? { casa: now.casa } : null;
  return (
    <li className={`prog-aposta is-${e.origem}${result === true ? " is-certa" : result === false ? " is-errada" : ""}`}>
      <Anel value={p.probability} tone={result === null ? "aberta" : result ? "ganha" : "perdida"} size={46} />
      <div>
        <strong>{p.title}</strong>
        <small>{e.origem === "vivo" ? <><b className="prog-vivo">Ao vivo</b> {pt(e.quando ?? "")}</> : e.origem === "antes" ? "" : NAMES[e.origem]}{going === null ? "" : going ? " Já ganha" : " Já perdida"}</small>
        {e.aviso && <small className="day-pick-aviso">{e.aviso}</small>}
        {state && <small className={`prog-preco is-${state}`}><b>{PRICE[state]}</b>{best ? `${state === "boa" ? " na" : ", melhor"} ${best.casa}` : ""}, mínimo {two(1 / p.probability)}</small>}
        {free && bank && <small><Valor probability={p.probability} odds={odds} casa={booked} bank={bank} /></small>}
        {e.porque && <details className="coupon-why"><summary>Porquê</summary><p>{e.porque}</p></details>}
      </div>
      {free ? (
        <button type="button" className="secondary-btn" aria-pressed={active} aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${p.title}, ${p.match}`}
          onClick={() => togglePick({ id: e.slipId, matchId: p.matchId, match: `${g.casa} vs ${g.fora}`, league: g.liga, market: p.market, selection: p.selection ?? p.title, odds, oddsSource: booked ? "book" : "fair", probability: p.probability, sport: g.sport, kickoff: g.inicio })}>
          <b>{two(odds)}</b><small>{active ? "no boletim" : best ? best.casa : booked ? "na casa" : "mínima"}</small>
        </button>
      ) : <b className="prog-odd">{two(p.odds)}</b>}
    </li>
  );
}
function Jogo({ g, melhores, onOpen, ...pick }: { g: Group; melhores: Record<string, Best>; onOpen: (g: Group) => void } & Pick_) {
  const [all, setAll] = useState(false), shown = all ? g.apostas : g.apostas.slice(0, FEW);
  return (
    <article className={`prog-jogo is-${g.fase}`} aria-label={`${g.casa} – ${g.fora}`}>
      <button type="button" className="prog-cabeca" onClick={() => onOpen(g)} aria-label={`Ver o jogo ${g.casa} – ${g.fora}`}>
        <span className="prog-nomes">
          <small>{g.sport !== "football" && <SportIcon sport={g.sport} size={15} />}{g.liga}</small>
          <strong><TeamCrest name={g.casa} logo={g.logos[0]} size={24} />{g.casa}</strong>
          <strong><TeamCrest name={g.fora} logo={g.logos[1]} size={24} />{g.fora}</strong>
        </span>
        <span className="prog-estado">{g.fase === "in" ? <><b className="coupon-live">{g.marcador || "Em direto"}</b><small>{pt(g.detalhe)}</small></> : g.fase === "post" ? (g.detalhe ? <small>{pt(g.detalhe)}</small> : <><b>{g.marcador}</b><small>Fim</small></>) : <><time dateTime={g.inicio}>{lisbonTime(g.inicio)}</time>{g.fase === "espera" && <small>à espera</small>}</>}</span>
      </button>
      <ul>{shown.map((e) => <Aposta key={e.key} e={e} g={g} melhor={melhores[bestKey(e)]} {...pick} />)}</ul>
      {shown.length < g.apostas.length && <button type="button" className="link-btn" onClick={() => setAll(true)}>Mais {g.apostas.length - shown.length} deste jogo</button>}
      <ConfirmarJogo id={g.id} casa={g.casa} fora={g.fora} inicio={g.inicio} sport={g.sport} />
    </article>
  );
}
/** Os prognósticos do dia, de todos os desportos, por jogo e por hora. Os ao vivo entram sozinhos no cartão do jogo, mas o acerto desta página é só dos de antes do jogo. */
export default function Prognosticos({ day, matches, offset, sport, onSport, slip, togglePick, onOpen, onSeeMultis, onNextDay, reserva }: {
  /** AAAA-MM-DD */ day: string; matches: readonly MatchView[]; offset: number; sport: SportChoice; onSport: (sport: SportChoice) => void;
  slip: SlipPick[]; togglePick: (pick: SlipPick) => void; onOpen: (id: string, sport: AnySport, home: string) => void; onSeeMultis: () => void; onNextDay?: () => void;
  /** Contas feitas neste aparelho, para dias que ainda não têm registo. */ reserva: ReactNode;
}) {
  const { events } = useDesportos(offset);
  const registry = useRegisto(), especiais = useEspeciais(), everyMulti = useMultiplas(), canceladas = useCanceladas(), bank = useBank(), melhores = useMelhores();
  const [tipo, setTipo] = useState<Filter["tipo"] | "multiplas" | "preco">("tudo"), [risco, setRisco] = useState<Filter["risco"]>("all"), [sharing, setSharing] = useState("");
  const [shared, setShared] = useState<PublicPicks | null>(null);
  useEffect(() => { let on = true; void fetchPublicPicks().then((f) => { if (on && f) setShared(f); }); return () => { on = false; }; }, [registry.em]);
  const jogos = useMemo(() => infoOf(matches, events), [matches, events]);
  const all = useMemo(() => {
    const byId = new Map(matches.map((m) => [m.id, m])), paused = shared?.pausa === true;
    return entriesOf({ day, futebol: registry.futebol, outras: registry.outras, vivo: notCancelled(registry.vivo, canceladas), especiais }).filter((e) => !paused || e.pick.won !== undefined)
      // As que faltam jogar mostram a percentagem de agora, igual à das outras páginas.
      .map((e) => (e.origem === "antes" && !e.pick.sport && e.pick.won === undefined && byId.get(e.pick.matchId)?.phase === "pre" ? { ...e, pick: { ...e.pick, ...currentNumbers(e.pick, byId.get(e.pick.matchId)) } } : e));
  }, [day, registry, especiais, matches, shared, canceladas]);
  const counts = useMemo(() => { const out = new Map<AnySport, number>(); for (const e of all) if (e.origem !== "vivo") { const s = sportOf(e.pick, e.origem); out.set(s, (out.get(s) ?? 0) + 1); } return out; }, [all]);
  const multis = everyMulti.filter((m) => m.day === day && (sport === "all" || m.pernas.some((l) => (l.sport ?? "football") === sport))), sharedMultis = everyMulti.filter((m) => m.day === day && !m.nula).length, withMultis = (tipo === "tudo" || tipo === "multiplas") && risco === "all" && multis.length > 0;
  const pays = (e: Entry) => { const now = priceNow(e, melhores[bestKey(e)]); return e.pick.won === undefined && Date.parse(e.pick.kickoff) > Date.now() && now !== null && priceState(now.odd, e.pick.probability) === "boa"; };
  const entries = tipo === "multiplas" ? [] : all.filter((e) => passes(e, { desporto: sport, tipo: tipo === "preco" ? "tudo" : tipo, risco }) && (tipo !== "preco" || pays(e))), groups = groupByGame(entries, jogos, Date.now());
  // Depois da meia-noite diz-se o dia, para não se confundir com o que já passou.
  const hourOf = (g: Group) => { const own = dayOf(g.inicio); return `${lisbonTime(g.inicio)}${own === day ? "" : `, dia ${Number(own.slice(8))}`}`; };
  const before = entries.filter((e) => tipo === "vivo" || e.origem !== "vivo"), liveCount = entries.filter((e) => e.origem === "vivo").length;
  const tally = tallyOf([...before.map((e) => e.pick), ...(withMultis && (sport === "all" || tipo === "multiplas") ? multis.filter((m) => !m.nula) : [])]);
  const ended = groups.filter((g) => g.fase === "post"), hours = [...new Set(groups.filter((g) => g.fase === "pre").map(hourOf))], pick = { slip, togglePick, bank }, watched = tiersUnderWatch(shared?.escolhas ?? []);
  const today = dayOf(new Date().toISOString()), open = (g: Group) => onOpen(g.id, g.sport, g.casa), draw = (list: Group[]) => <div className="prog-lista">{list.map((g) => <Jogo key={g.id} g={g} melhores={melhores} onOpen={open} {...pick} />)}</div>;
  const section = (id: string, name: string, list: Group[]) => list.length > 0 && <section aria-labelledby={`prog-${id}`}><h2 id={`prog-${id}`}>{name}</h2>{draw(list)}</section>;
  if (!registry.pronto) return <div className="skeleton-grid" aria-label="A carregar prognósticos">{[0, 1, 2].map((i) => <div className="skeleton-card" key={i}><div className="skeleton-line w-40" /><div className="skeleton-line w-85" /></div>)}</div>;
  // Os dias mais à frente ainda não têm registo público.
  if (!all.length && day > today && shared?.pausa !== true) return <>{reserva}</>;
  return (
    <div className="prognosticos">
      <PainelDia day={day} certas={tally.certas} erradas={tally.erradas} factos={[{ nome: tally.total === 1 ? "prognóstico" : "prognósticos", valor: tally.total }, { nome: "a decorrer", valor: groups.filter((g) => g.fase === "in").length, vivo: true }, { nome: "por decidir", valor: tally.abertas }]} />
      {liveCount > 0 && tipo !== "vivo" && <p className="muted-inline prog-nota">{liveCount === 1 ? "Há 1 aposta ao vivo nos cartões" : `Há ${liveCount} apostas ao vivo nos cartões`}. {liveCount === 1 ? "Não entra" : "Não entram"} nesta conta: o acerto ao vivo está em Ao vivo.</p>}
      <div className="prog-filtros">
        <FiltroDesporto value={sport} onChange={onSport} counts={counts} extra={sharedMultis} />
        <div className="results-filters">
          <select value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)} aria-label="Tipo de prognóstico"><option value="tudo">Tipo</option><option value="antes">Resultado, golos e pontos</option><option value="especial">Jogadores e cantos</option><option value="vivo">Ao vivo</option><option value="multiplas">Múltiplas</option><option value="preco">Só com preço que compensa</option></select>
          <select value={risco} onChange={(e) => setRisco(e.target.value as Filter["risco"])} aria-label="Categoria"><option value="all">Categoria</option>{TIERS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}<option value="desde150">Odds a partir de 1,50</option><option value="fortes">Odds a partir de 2</option></select>
        </div>
      </div>
      {shared?.pausa && <p className="notice-box" role="status">As recomendações estão em pausa. Os resultados anteriores continuam à vista.</p>}
      {watched.length > 0 && !shared?.pausa && day >= today && <p className="notice-box" role="status">Em observação: {TIERS.filter(({ id }) => watched.includes(id)).map(({ name }) => name).join(" e ")}. Temos acertado menos do que o previsto; leva estas percentagens com cautela.</p>}
      {day > today && <p className="muted-inline">Ainda podem mudar até ao próprio dia. Contam nos resultados as que ficarem.</p>}
      {section("in", "A decorrer", groups.filter((g) => g.fase === "in" || g.fase === "espera"))}
      {withMultis && <section aria-labelledby="prog-multiplas"><h2 id="prog-multiplas">Múltiplas</h2><div className="prog-multiplas">{multis.map((m) => <LinhaMultipla key={m.id} m={m} slip={slip} togglePick={togglePick} />)}</div><button type="button" className="link-btn" onClick={onSeeMultis}>Abrir a página das múltiplas</button></section>}
      <div className="prog-horas">{hours.map((hour) => { const list = groups.filter((g) => g.fase === "pre" && hourOf(g) === hour); return <div key={hour} className={list.length > 1 ? "is-cheia" : undefined}>{section(`h${hour.replace(/\D/g, "")}`, hour, list)}</div>; })}</div>
      {ended.length > 0 && (groups.length === ended.length ? section("post", "Terminados", ended) : <details className="prog-terminados"><summary><h2>Terminados <span>{ended.length}</span></h2><ChevronDown size={20} aria-hidden="true" /></summary>{draw(ended)}</details>)}
      {entries.some((e) => (e.pick as { fonte?: string }).fonte === "nfl") && <p className="fine-print">Números da NFL: <a href="https://github.com/nflverse/nflverse-data" target="_blank" rel="noopener">nflverse</a>, CC BY 4.0.</p>}
      {events.some((e) => e.slugs) && <LiveCredit />}
      {!groups.length && !withMultis && (
        <div className="empty-box"><div className="stack-sm">
          <span>{all.length ? tipo === "preco" ? "Agora nenhuma casa paga o mínimo nas apostas por jogar. As odds mudam ao longo do dia." : "Nenhum prognóstico corresponde ao que escolheste." : day < today ? "Não há prognósticos guardados deste dia." : "Ainda não há prognósticos para este dia. São feitos de manhã, a partir das 8h."}</span>
          {!all.length && onNextDay && <button type="button" className="primary-btn" onClick={onNextDay}>Ver o dia seguinte</button>}
        </div></div>
      )}
      {day >= today && all.some((e) => e.origem === "antes" && !e.pick.sport) && !shared?.pausa && (
        <button type="button" className="secondary-btn share-image" disabled={sharing === "a preparar"} onClick={() => { setSharing("a preparar"); void sharePicks(all.filter((e) => e.origem === "antes" && !e.pick.sport).map((e) => e.pick), day).then((done) => setSharing(done ?? "")).catch(() => setSharing("falhou")); }}>
          <ImageDown size={18} /> <span aria-live="polite">{{ "a preparar": "A preparar…", partilhada: "Imagem partilhada", guardada: "Imagem guardada", falhou: "Não consegui criar a imagem" }[sharing] ?? "Partilhar como imagem"}</span>
        </button>
      )}
    </div>
  );
}
