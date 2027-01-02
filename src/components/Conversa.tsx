import { lisbonTime } from "../lib/hora";
import { percentText } from "../lib/percentagem";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Check, ChevronRight, Plus, UserMinus, X } from "lucide-react";
import { counted, dayTally, endTally, isGameEvent, limpaFim, linesOf, messageLines, multiLines, sortLines, splitTips, summaryLines, summaryNote, type DaySummary, mergeTips, tipKey, withoutCancelled, type FeedEvent, type Feed, type Line, type LiveTip } from "../lib/conversa";
import { loadAlerts, saveAlerts } from "../lib/avisos-prefs";
import { ODD_CHOICES, oddName, parseOdd, showsOdd } from "../lib/odd-vivo";
import { markSeen, seenAt } from "../lib/conversa-client";
import { fetchLiveFile, fetchLiveMeasure } from "../lib/dados-client";
import { dayOf, FEW } from "../lib/day-picks";
import { TRIAL_CASES } from "../lib/experiencia";
import type { Bank } from "../lib/valor-aposta";
import { useConversa, useConversaFalhou } from "../hooks/useConversa";
import { pt } from "../pt/texto";
import type { SlipPick } from "../types";
import { multiOdds } from "../lib/multiplas";
import { loadPrefs, savePrefs, type LiveView } from "../lib/preferencias";
import { outText } from "../lib/especiais";
import { byGame, onlyPre, preKey, preSlipId } from "../lib/pre-vivo";
import Anel from "./Anel";
import { dayName } from "./ApostasDoDia";
import { useBank, Valor } from "./Banca";
import { BrandSymbol } from "./Brand";
import SportIcon from "./SportIcon";
import { Cancelar, Escrever, Mensagem } from "./Mensagens";
import { isAdmin } from "../lib/role";
import Multipla, { multiState } from "./Multipla";
import TiposAposta from "./TiposAposta";
import JogosAoVivo from "./JogosAoVivo";
import { PerguntarVista, TrocarVista } from "./EscolherVista";
import TabelaVivo from "./TabelaVivo";
import type { LiveSport } from "../lib/jogos-ao-vivo";
import type { MatchView } from "../lib/football";
import { BUCKET_NAMES, type LiveMeasure } from "../lib/vivo-medida";
import { TeamCrest } from "./MatchInsights";
import Vermelhos from "./Vermelhos";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const hour = (iso: string) => lisbonTime(iso);
const TIER_NAME = { cautelosas: "Cautelosa", normais: "Normal", arriscadas: "Arriscada" } as const;
const domId = (tip: LiveTip) => `vivo-${tipKey(tip).replace(/[^\w-]/g, "_")}`;
/** "2.ª parte, 63'" lê-se "63'"; o intervalo e o fim vão por extenso. */
const clock = (detail: string) => pt(detail);
type State = "aberta" | "ganha" | "perdida" | "nula";
const stateOf = (t: LiveTip): State => (t.nula ? "nula" : t.won === undefined ? "aberta" : t.won ? "ganha" : "perdida");
const jump = (tip: LiveTip) => {
  const card = document.getElementById(domId(tip));
  card?.scrollIntoView({ block: "center", behavior: "smooth" });
  card?.classList.remove("is-visada");
  window.requestAnimationFrame(() => card?.classList.add("is-visada"));
};

const COUNT_NAME = { cantos: "Cantos", alvo: "À baliza", remates: "Remates" } as const;
/** O que já houve no jogo, casa e fora, enquanto a aposta está aberta. */
function Lances({ counts }: { counts: NonNullable<Feed["jogos"][string]["l"]> }) {
  return <ul className="vivo-lances">{(["cantos", "alvo", "remates"] as const).map((k) => counts[k] && <li key={k}><span>{COUNT_NAME[k]}</span> <b>{counts[k]![0]}–{counts[k]![1]}</b></li>)}</ul>;
}
const slipOf = (tip: LiveTip): SlipPick => ({ id: `${tip.matchId}:live:${tip.market}`, matchId: tip.matchId, match: tip.match.replace(" – ", " vs "), league: tip.liga, market: tip.market, selection: tip.selection ?? tip.title, odds: tip.odds, oddsSource: tip.casa ? "book" : "fair", probability: tip.probability, sport: tip.sport ?? "football", kickoff: tip.kickoff });
type CardProps = { tip: LiveTip; game: Feed["jogos"][string] | undefined; bank: Bank | null; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; onOpen: (tip: LiveTip) => void };
function Cartao({ tip, game, bank, slip, togglePick, onOpen }: CardProps) {
  const state = stateOf(tip), live = state === "aberta" && game?.f === "in" ? game : null, id = `${tip.matchId}:live:${tip.market}`, active = slip.some((p) => p.id === id);
  const [h, a] = live ? [live.h, live.a] : tip.ao, reds = game?.v ?? [0, 0];
  return (
    <article id={domId(tip)} className={`vivo-cartao is-${state}`} aria-label={`${tip.title}, ${tip.match}`}>
      <header><span>{tip.sport && <SportIcon sport={tip.sport} size={15} />}{pt(tip.liga)}</span><span className={live ? "is-vivo" : undefined}>{live ? <><i aria-hidden="true" />{clock(live.d)}</> : state === "aberta" ? "À espera do marcador" : "Aposta fechada"}</span></header>
      <button type="button" className="vivo-jogo" onClick={() => onOpen(tip)} aria-label={`Abrir o jogo ${tip.match}`}>
        <span><TeamCrest name={tip.casa_.nome} logo={tip.casa_.logo} size={30} /><b>{tip.casa_.nome} <Vermelhos n={reds[0]} /></b></span>
        <strong>{state === "aberta" || !tip.score ? `${h}–${a}` : tip.score}</strong>
        <span><TeamCrest name={tip.fora_.nome} logo={tip.fora_.logo} size={30} /><b>{tip.fora_.nome} <Vermelhos n={reds[1]} /></b></span>
      </button>
      {live?.l && <Lances counts={live.l} />}
      <div className="vivo-aposta">
        <Anel value={tip.probability} size={58} tone={state === "aberta" || state === "nula" ? "aberta" : state} label={`${percentText(tip.probability)} de hipótese`} />
        <div><h3>{tip.title}</h3><p>{TIER_NAME[tip.tier]}. {tip.porque}</p></div>
      </div>
      <dl>
        <div><dt>{tip.casa ? "Odd na casa" : "Odd mínima"}</dt><dd>{two(tip.odds)}{tip.casa ? `, mínima ${two(Math.ceil(100 / tip.probability - 1e-6) / 100)}` : ""}</dd></div>
        <div><dt>Quando foi enviada</dt><dd>{clock(tip.minuto)}, {tip.ao[0]}–{tip.ao[1]}</dd></div>
      </dl>
      {state === "aberta" && (
        <footer>
          <Valor probability={tip.probability} odds={tip.odds} casa={tip.casa === true} bank={bank} />
          <button type="button" className={active ? "secondary-btn" : "primary-btn"} aria-pressed={active} onClick={() => togglePick(slipOf(tip))}>
            {active ? <><Check size={17} /> No boletim</> : <><Plus size={17} /> Juntar ao boletim</>}
          </button>
        </footer>
      )}
    </article>
  );
}

/** O cartão do resultado, igual quando se acerta e quando se falha. */
function Resultado({ tip, tally }: { tip: LiveTip; tally: { certas: number; total: number } }) {
  const state = stateOf(tip);
  return (
    <article className={`vivo-resultado is-${state}`} aria-label={`${state === "ganha" ? "Certa" : state === "perdida" ? "Errada" : "Não conta"}: ${tip.title}`}>
      <header>
        {state !== "nula" && <span className="veredito-sinal">{state === "ganha" ? <Check size={30} strokeWidth={3} aria-hidden="true" /> : <X size={30} strokeWidth={3} aria-hidden="true" />}</span>}
        <strong>{state === "ganha" ? "Certa" : state === "perdida" ? "Errada" : "Não conta"}</strong>
        {state !== "nula" && <p><b>{tally.certas} em {tally.total}</b><small>certas no dia</small></p>}
      </header>
      <div className="vivo-jogo">
        <span><TeamCrest name={tip.casa_.nome} logo={tip.casa_.logo} size={30} /><b>{tip.casa_.nome}</b></span>
        <strong>{tip.score ?? `${tip.ao[0]}–${tip.ao[1]}`}</strong>
        <span><TeamCrest name={tip.fora_.nome} logo={tip.fora_.logo} size={30} /><b>{tip.fora_.nome}</b></span>
      </div>
      <h3>{tip.title}</h3>
      <dl>
        <div><dt>Decidida</dt><dd>{state === "nula" ? "Não acabou" : tip.fimMinuto ? clock(tip.fimMinuto) : "No fim"}</dd></div>
        <div><dt>{tip.casa ? "Odd na casa" : "Odd mínima"}</dt><dd>{two(tip.odds)}</dd></div>
        <div><dt>Hipótese dada</dt><dd>{percentText(tip.probability)}</dd></div>
      </dl>
      <button type="button" className="link-btn" onClick={() => jump(tip)}>Ver quando foi enviada <ChevronRight size={15} /></button>
    </article>
  );
}

const EVENT_NAME = { golo: "Golo", anulado: "Golo anulado", vermelho: "Cartão vermelho", fim: "Fim do jogo" } as const;
/** O que acabou de acontecer num jogo de que se falou, e como ficam as apostas dele. */
function Evento({ event, onPicks, slip, togglePick }: { event: FeedEvent; onPicks: () => void } & Pick<CardProps, "slip" | "togglePick">) {
  if (event.tipo === "feitos") return (
    <article className={event.pre ? "vivo-antes is-pre" : "vivo-antes"}>
      <h3>{event.pre ? "Pré live" : "Jogadores e cantos"}: {event.escolhas.filter((p) => p.won).length} {event.escolhas.filter((p) => p.won).length === 1 ? "certa" : "certas"} em {event.escolhas.length}</h3>
      <ul className="vivo-feitos">{event.escolhas.map((p) => <li key={preKey(p)}>{p.won ? <Check size={18} strokeWidth={3} className="is-certa" aria-label="Certa" /> : <X size={18} strokeWidth={3} className="is-errada" aria-label="Errada" />}<span><b>{p.title}</b><small>{percentText(p.probability)} de hipótese, {p.match}</small></span><strong>{p.fez ?? p.score}</strong></li>)}</ul>
    </article>
  );
  if (event.tipo === "ausentes") return (
    <article className="vivo-antes">
      <h3>{event.escolhas.length === 1 ? "Um jogador ficou de fora" : `${event.escolhas.length} jogadores ficaram de fora`}</h3>
      <ul className="vivo-feitos">{event.escolhas.map((p) => <li key={`${p.matchId}:${p.market}`}><UserMinus size={18} aria-hidden="true" /><span><b>{p.title}</b><small>{p.match}. {outText(p)}</small>{p.entra && <small className="vivo-entra">Entra: {p.entra}</small>}</span></li>)}</ul>
    </article>
  );
  if (isGameEvent(event)) return (
    <article className={`vivo-evento is-${event.tipo}`} aria-label={`${event.texto}, ${event.ao[0]}–${event.ao[1]}`}>
      <header><strong>{event.tipo === "vermelho" && <Vermelhos n={1} />}{EVENT_NAME[event.tipo]}{event.tipo === "fim" && endTally(event).total > 0 && `: ${endTally(event).certas} em ${endTally(event).total}`}</strong><span>{event.tipo === "fim" ? event.liga && pt(event.liga) : clock(event.minuto)}</span></header>
      {event.casa_ && event.fora_ ? <div className="vivo-jogo">
        {([event.casa_, event.fora_] as const).map((team, i) => <Fragment key={team.nome}>{i === 1 && <strong>{event.ao[0]}–{event.ao[1]}</strong>}<span className={event.equipa === team.nome ? "is-marcou" : undefined}><TeamCrest name={team.nome} logo={team.logo} size={34} /><b>{team.nome} <Vermelhos n={event.v?.[i] ?? 0} /></b></span></Fragment>)}
      </div> : <p className="vivo-evento-curto"><b>{event.equipa}</b> <strong>{event.ao[0]}–{event.ao[1]}</strong></p>}
      {event.apostas && event.apostas.length > 0 && <ul>{event.apostas.map((b) => <li key={b.titulo} className={b.won === undefined ? undefined : b.won ? "is-ganha" : "is-perdida"}><span>{b.titulo}</span>{b.won === undefined ? <small>{b.nula ? "Não conta" : "Por decidir"}</small> : b.won ? <Check size={18} strokeWidth={3} aria-label="Certa" /> : <X size={18} strokeWidth={3} aria-label="Errada" />}</li>)}</ul>}
    </article>
  );
  const games = byGame(event.escolhas), won = event.escolhas.filter((p) => p.won).length, done = event.escolhas.filter((p) => p.won !== undefined).length;
  return (
    <article className="vivo-pre" aria-label="Prognósticos de antes do jogo">
      <header><strong>Pré live</strong><span>{done ? `${won} em ${done}` : "Antes do jogo"}</span></header>
      {games.map((game) => {
        const [first] = game, [home = "", away = ""] = first.match.split(" – "), free = Date.parse(first.kickoff) > Date.now();
        return (
          <section key={first.matchId}>
            <div className="vivo-pre-jogo"><TeamCrest name={home} logo={first.logos?.[0] ?? null} size={24} /><TeamCrest name={away} logo={first.logos?.[1] ?? null} size={24} /><span><b>{first.match}</b>{first.liga && <small>{first.sport && <SportIcon sport={first.sport} size={14} />}{pt(first.liga)}</small>}</span><time dateTime={first.kickoff}>{hour(first.kickoff)}</time></div>
            <ul>{game.map((p) => {
              const id = preSlipId(p), active = slip.some((x) => x.id === id);
              return (
                <li key={preKey(p)}>
                  <Anel value={p.probability} tone={p.nula ? "espera" : p.won === undefined ? "aberta" : p.won ? "ganha" : "perdida"} size={44} />
                  <span><b>{p.title}</b>{(p.nula || p.won !== undefined) && <small>{p.nula ? "Não conta" : `${percentText(p.probability)} de hipótese${p.score ? `, ${p.score}` : ""}`}</small>}</span>
                  {free && p.won === undefined && !p.nula
                    ? <button type="button" className="secondary-btn" aria-pressed={active} aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${p.title}, ${p.match}`} onClick={() => togglePick({ id, matchId: p.matchId, match: `${home} vs ${away}`, league: first.liga ?? "", market: p.market, selection: p.selection ?? p.title, odds: p.odds, oddsSource: p.casa ? "book" : "fair", probability: p.probability, sport: p.sport ?? "football", kickoff: p.kickoff })}>{two(p.odds)}</button>
                    : <strong>{two(p.odds)}</strong>}
                </li>
              );
            })}</ul>
          </section>
        );
      })}
      <button type="button" className="link-btn" onClick={onPicks}>Ver nos prognósticos <ChevronRight size={15} /></button>
    </article>
  );
}

function Resumo({ dia, resumo }: { dia: string; resumo: DaySummary }) {
  const all = resumo.certas + resumo.erradas;
  return (
    <article className="vivo-resumo">
      <Anel real value={resumo.certas / all} size={64} />
      <div><h3>{dia}: {resumo.certas} {resumo.certas === 1 ? "certa" : "certas"} em {all}</h3><p>{summaryNote(resumo)}{resumo.melhor ? ` A melhor: ${resumo.melhor.title}, odd ${two(resumo.melhor.odds)}.` : ""}</p></div>
    </article>
  );
}
/** Mensagens que se mostram de cada vez. */
const RECENT = 40;
type Filter = "todas" | "abertas" | "certas" | "erradas";
const FILTERS: ReadonlyArray<{ id: Filter; name: string }> = [{ id: "todas", name: "Todas" }, { id: "abertas", name: "Abertas" }, { id: "certas", name: "Certas" }, { id: "erradas", name: "Erradas" }];
const fitsState = (state: State, filter: Filter) => filter === "todas" || state === ({ abertas: "aberta", certas: "ganha", erradas: "perdida" } as const)[filter];
const fits = (t: LiveTip, filter: Filter) => fitsState(stateOf(t), filter);

const ofSport = (t: LiveTip, sport: LiveSport | "") => !sport || (t.sport ?? "football") === sport;

/** Apostas com o jogo a decorrer, em conversa ou em tabela. São as mesmas nas duas vistas, e as contas desta página só olham para elas. */
export default function Conversa({ matches, slip, togglePick, onOpenGame, onOpenSport, onPicks, onResults }: { matches: MatchView[]; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; onOpenGame: (id: string, kickoff: string) => void; onOpenSport: (home: string) => void; onPicks: () => void; onResults: () => void }) {
  const feed = useConversa(), failed = useConversaFalhou(), bank = useBank();
  const [saved, setSaved] = useState<LiveTip[]>([]), [shown, setShown] = useState(RECENT), [away, setAway] = useState(false), [fresh, setFresh] = useState(0);
  const box = useRef<HTMLDivElement>(null), stuck = useRef(true), last = useRef(""), [firstUnread] = useState(seenAt);
  const [filter, setFilter] = useState<Filter>("todas"), [league, setLeague] = useState(""), [sport, setSport] = useState<LiveSport | "">(""), [min, setMin] = useState(() => loadAlerts().oddVivo), [view, setView] = useState<LiveView | "">(() => loadPrefs().vivo);
  const choose = (next: LiveView) => { stuck.current = true; last.current = ""; setView(next); savePrefs({ vivo: next }); };
  useEffect(() => { let on = true; void fetchLiveFile().then((file) => { if (on && file) setSaved(file.apostas); }); return () => { on = false; }; }, []);

  const today = dayOf(new Date().toISOString());
  const every = useMemo(() => mergeTips(saved, feed?.apostas ?? []), [saved, feed]);
  const tips = useMemo(() => (min ? every.filter((t) => showsOdd(min, t)) : every), [every, min]);
  const multis = useMemo(() => (feed?.multiplas ?? []).filter((m) => !min || multiOdds(m) >= min), [feed, min]);
  const history = useMemo(() => {
    const chosen = tips.filter((t) => fits(t, filter) && (!league || t.liga === league) && ofSport(t, sport)), whole = filter === "todas" && !league && !sport;
    const pre = onlyPre(feed?.eventos ?? [], (p) => (!min || p.odds >= min - 1e-9) && (!league || p.liga === league) && (!sport || (p.sport ?? "football") === sport) && fitsState(p.nula ? "nula" : p.won === undefined ? "aberta" : p.won ? "ganha" : "perdida", filter));
    const all = sortLines([...linesOf(chosen, [...(whole ? limpaFim(feed?.eventos ?? [], feed?.canceladas ?? [], every).filter((e) => e.tipo !== "antes") : []), ...pre]), ...(whole ? messageLines(feed?.mensagens ?? []) : []), ...(league || sport ? [] : multiLines(multis.filter((m) => fitsState(multiState(m), filter)))), ...(whole ? summaryLines(tips, today, feed !== null && !feed.seguidos) : [])]);
    return withoutCancelled(all, feed?.canceladas ?? []);
  }, [every, tips, multis, feed, filter, league, sport, today, min]);
  // A tabela mostra as mesmas apostas, sem as que o administrador tirou.
  const rows = useMemo(() => withoutCancelled(linesOf(tips.filter((t) => fits(t, filter) && (!league || t.liga === league) && ofSport(t, sport)), []), feed?.canceladas ?? []).flatMap((l) => (l.tipo === "aposta" ? [l.aposta] : [])), [tips, filter, league, sport, feed]);
  // Centenas de cartões prendiam o telemóvel: mostram-se os últimos, e os outros quando se pedem.
  const lines = useMemo(() => history.slice(-shown), [history, shown]), hidden = history.length > lines.length;
  const betsOf = useMemo(() => { const count = new Map<string, number>(); for (const t of tips) count.set(t.matchId, (count.get(t.matchId) ?? 0) + 1); return count; }, [tips]);
  const leagues = useMemo(() => [...new Set([...tips.filter((t) => ofSport(t, sport)).map((t) => t.liga), ...(feed?.eventos ?? []).flatMap((e) => (e.tipo === "antes" ? e.escolhas.filter((p) => !sport || (p.sport ?? "football") === sport).flatMap((p) => p.liga ?? []) : []))])].sort((a, b) => a.localeCompare(b, "pt-PT")), [tips, sport, feed]);
  // As contas não mudam com os filtros: são as mesmas de "Ao vivo" na página Resultados.
  const mine = counted(every).filter((t) => t.day === today), won = mine.filter((t) => t.won).length, lost = mine.filter((t) => t.won === false).length, open = every.filter((t) => stateOf(t) === "aberta");
  const all = counted(every).filter((t) => t.won !== undefined), allWon = all.filter((t) => t.won).length, split = splitTips(all);

  const toEnd = useCallback((behavior: ScrollBehavior) => { const el = box.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior }); setFresh(0); }, []);
  const held = useRef(0);
  // Ao abrir as anteriores, fica-se na mesma mensagem em vez de saltar.
  useLayoutEffect(() => { const el = box.current; if (el && held.current) el.scrollTop = el.scrollHeight - held.current; held.current = 0; }, [shown]);
  // Quem está no fim acompanha o que chega; quem está a ler acima não é arrastado.
  useLayoutEffect(() => {
    const end = lines[lines.length - 1]?.id ?? "";
    if (!end || !box.current) return;
    // Os dias anteriores podem chegar depois e crescer por cima: quem está no fim continua no fim.
    if (end === last.current) { if (stuck.current) toEnd("instant"); return; }
    const before = lines.findIndex((l) => l.id === last.current), first = !last.current;
    last.current = end;
    if (first || stuck.current) toEnd(first ? "instant" : "smooth"); else setFresh((n) => n + (before < 0 ? 1 : lines.length - 1 - before));
  }, [lines, toEnd, view]);
  useEffect(() => { const end = [...tips, ...(feed?.mensagens ?? [])].reduce((em, t) => (t.em > em ? t.em : em), feed?.em ?? ""); if (end) markSeen(end); }, [tips, feed]);
  const onScroll = () => { const el = box.current; if (!el) return; stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; setAway(!stuck.current); if (stuck.current) setFresh(0); };

  const unreadId = firstUnread ? lines.find((l) => (l.tipo === "aposta" || l.tipo === "mensagem") && l.em > firstUnread)?.id : undefined;
  const days = [...new Set(lines.map((l) => l.dia))].map((day) => [day, lines.filter((l) => l.dia === day)] as const);
  const row = (l: Line) => l.tipo === "aposta"
    ? <Cartao tip={l.aposta} game={feed?.jogos[l.aposta.matchId]} bank={bank} slip={slip} togglePick={togglePick} onOpen={openTip} />
    : l.tipo === "resumo" ? <Resumo dia={l.dia === today ? "Hoje" : dayName(l.dia)} resumo={l.resumo} /> : l.tipo === "mensagem" ? <Mensagem mensagem={l.mensagem} /> : l.tipo === "fecho" ? <Resultado tip={l.aposta} tally={dayTally(every, l.aposta)} /> : l.tipo === "multipla" ? <Multipla id={`multi-${l.multipla.id.replace(/[^\w-]/g, "_")}`} multi={l.multipla} slip={slip} togglePick={togglePick} /> : l.tipo === "fecho-multipla" ? <Multipla fecho multi={l.multipla} slip={slip} togglePick={togglePick} /> : <Evento event={l.evento} onPicks={onPicks} slip={slip} togglePick={togglePick} />;
  const following = feed?.seguidos ?? 0, openTip = (t: LiveTip) => (t.sport ? onOpenSport(t.casa_.nome) : onOpenGame(t.matchId, t.kickoff)), table = view === "tabela";
  // No filtro pode não estar a aposta que se quer ver.
  const show = (t: LiveTip) => { if (document.getElementById(domId(t))) jump(t); else openTip(t); };

  return (
    <div className="ao-vivo-pagina">
    <JogosAoVivo matches={matches} sport={sport} onSport={(next) => { stuck.current = true; last.current = ""; setLeague(""); setSport(next); }} betsOf={betsOf} onOpenGame={onOpenGame} onOpenSport={onOpenSport} />
    <div className="conversa">
      {!view ? <PerguntarVista onChoose={choose} /> : <section className={`conversa-janela${table ? " is-tabela" : isAdmin() ? " is-dono" : ""}`} aria-label={table ? "Tabela das apostas ao vivo" : "Conversa das apostas ao vivo"}>
        <header className="conversa-topo">
          <BrandSymbol size={44} />
          <div><h2>Apostas ao vivo</h2><p className={following ? "is-vivo" : undefined} aria-live="polite">{following ? <><i aria-hidden="true" />{following === 1 ? "A seguir 1 jogo" : `A seguir ${following} jogos`}</> : feed ? "Nenhum jogo a seguir agora" : failed ? "Sem ligação" : "A ligar…"}</p></div>
          {won + lost > 0 && <p className="conversa-dia"><b>{won} em {won + lost}</b><span>ao vivo hoje</span></p>}
          <TrocarVista view={view} onChoose={choose} />
        </header>
        {every.length + multis.length > 0 && <div className="conversa-filtros">
          <div role="group" aria-label="Mostrar">{FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { stuck.current = true; last.current = ""; setFilter(f.id); }}>{f.name}</button>)}</div>
          <span><select value={min} onChange={(e) => { const next = parseOdd(e.target.value); stuck.current = true; last.current = ""; setMin(next); saveAlerts({ oddVivo: next }); }} aria-label="Odd mínima">{ODD_CHOICES.map((v) => <option key={v} value={v}>{oddName(v)}</option>)}</select>
          {leagues.length > 1 && <select value={league} onChange={(e) => { stuck.current = true; last.current = ""; setLeague(e.target.value); }} aria-label="Campeonato"><option value="">Todos os campeonatos</option>{leagues.map((l) => <option key={l} value={l}>{pt(l)}</option>)}</select>}</span>
        </div>}
        {table ? (rows.length ? <TabelaVivo tips={rows} every={every} jogos={feed?.jogos ?? {}} today={today} slip={slip} onToggle={(t) => togglePick(slipOf(t))} onOpen={openTip} idOf={domId} /> : <p className="conversa-nada">{every.length ? "Nenhuma aposta com este filtro." : failed && !feed ? "Não consegui ler as apostas. Volto a tentar daqui a pouco." : "Ainda não há apostas ao vivo. Quando sair uma, aparece aqui."}</p>) : <div ref={box} className="conversa-mensagens" onScroll={onScroll} tabIndex={0} role="log" aria-label="Mensagens">
          {hidden && <button type="button" className="conversa-antes" onClick={() => { stuck.current = false; const el = box.current; if (el) held.current = el.scrollHeight - el.scrollTop; setShown((n) => n + RECENT); }}>Ver anteriores</button>}
          {!lines.length && !tips.length && every.length > 0 && <p className="conversa-nada">Ainda não saiu nenhuma aposta {oddName(min).toLowerCase()}. Quanto mais alta a odd, menos vezes acerta.</p>}
          {!lines.length && tips.length > 0 && <p className="conversa-nada">Nenhuma aposta com este filtro.</p>}
          {!lines.length && !every.length && !multis.length && !feed?.mensagens?.length && (
            <div className="conversa-vazia">
              <BrandSymbol size={64} />
              <h3>{failed && !feed ? "Não consegui ler a conversa" : "Ainda não há apostas ao vivo"}</h3>
              <p>{failed && !feed ? "Volto a tentar daqui a pouco." : following ? "Estou a seguir os jogos. Assim que houver uma aposta com boas hipóteses, aparece aqui." : "Quando houver jogos a decorrer, as apostas aparecem aqui ao minuto."}</p>
              <button type="button" className="secondary-btn" onClick={onPicks}>Ver prognósticos de hoje</button>
            </div>
          )}
          {days.map(([day, list]) => (
            <section key={day} aria-label={day === today ? "Hoje" : dayName(day)}>
              <p className="conversa-data"><span>{day === today ? "Hoje" : dayName(day)}</span></p>
              <ol>
                {list.map((l) => (
                  <Fragment key={l.id}>
                    {l.id === unreadId && <li className="conversa-novas"><span>Novas</span></li>}
                    <li className={`mensagem is-${l.tipo}${l.tipo === "evento" ? ` is-${l.evento.tipo}` : ""}`}>{row(l)}<time dateTime={l.em}>{hour(l.em)}{l.tipo === "aposta" && l.aposta.bot ? ", também no Telegram" : ""}</time>{isAdmin() && l.tipo !== "mensagem" && <Cancelar linha={l.id} aposta={l.tipo === "aposta" || l.tipo === "multipla"} />}</li>
                  </Fragment>
                ))}
              </ol>
            </section>
          ))}
        </div>}
        {!table && isAdmin() && <Escrever onSent={() => { stuck.current = true; toEnd("smooth"); }} />}
        {!table && away && <button type="button" className="conversa-fim" onClick={() => toEnd("smooth")} aria-label={fresh ? `${fresh} mensagens novas. Ir para o fim` : "Ir para o fim"}>{fresh > 0 && <b>{fresh}</b>}<ArrowDown size={20} /></button>}
      </section>}

      <aside className="conversa-lado" aria-label="Resumo">
        <TiposAposta tipos={feed?.tipos ?? []} />
        <section>
          <h2>Por decidir</h2>
          {open.length ? <ul>{open.map((t) => { const g = feed?.jogos[t.matchId]; return <li key={tipKey(t)}><button type="button" onClick={() => show(t)}><span><b>{t.title}</b><small>{t.match}</small></span>{g && <span className="is-marcador"><b>{g.h}–{g.a}</b><small>{clock(g.d)}</small></span>}</button></li>; })}</ul> : <p className="muted-inline">Nenhuma aposta em aberto.</p>}
        </section>
        {all.length > 0 && <section>
          <h2>Acerto ao vivo</h2>
          <div className="conversa-acerto"><Anel real value={allWon / all.length} size={74} /><p><b>{allWon} certas em {all.length}</b>{split.altas.total + split.longas.total > 0 && <span>Habituais: {split.habituais.certas} em {split.habituais.total}</span>}{split.altas.total > 0 && <span>Odd alta: {split.altas.certas} em {split.altas.total}</span>}{split.longas.total > 0 && <span>Odd de 2 a 4: {split.longas.certas} em {split.longas.total}</span>}</p></div>
          {all.length > 0 && all.length < FEW && <p className="muted-inline">Ainda é cedo para tirar conclusões.</p>}
          <button type="button" className="link-btn" onClick={onResults}>Ver todos os resultados <ChevronRight size={15} /></button>
        </section>}
      </aside>
    </div>
    </div>
  );
}
