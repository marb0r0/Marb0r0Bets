import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { TIERS, type TierId } from "../../lib/bet-tiers";
import { fetchSportPicks } from "../../lib/dados-client";
import { dayOf, FEW, sinceText, tally } from "../../lib/day-picks";
import { pickSports, settleSportPick, toSavedSportPick, type PublicSportPicks, type SavedSportPick } from "../../lib/escolhas-modalidades";
import type { MultiSportEvent } from "../../lib/multi-sport";
import { loadPrefs, savePrefs } from "../../lib/preferencias";
import { followBet, type BetState } from "../../lib/apostas-dia";
import { liveCells, sportReasons, startLabel } from "../../lib/sport-card";
import { pt } from "../../pt/texto";
import { similarBets } from "../../lib/parecidas";
import { useMelhores } from "../../hooks/useMelhores";
import { PRICE_SPORTS, type PriceSport } from "../../lib/casas";
import { useBank } from "../Banca";
import { eventPlaces, NO_PLACES } from "../../lib/lugares";
import Casas from "../Casas";
import Lugar, { usePlaces } from "../Lugar";
import Escolha from "../Escolha";
import SportIcon from "../SportIcon";
import BetStateTag from "./BetStateTag";
import type { SlipPick } from "../../types";

const two = (value: number) => value.toFixed(2).replace(".", ",");

/** Quatro escolhas por nível de risco. As de hoje são as gravadas antes dos jogos, iguais para todos. */
export default function SportPicks({ events, day, onOpen, slip, togglePick, whole = false, head }: {
  events: MultiSportEvent[];
  /** Dia aberto, em AAAAMMDD. */
  day: string;
  onOpen: (id: string) => void;
  slip: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  /** Os três níveis lado a lado, como nos Prognósticos. */
  whole?: boolean;
  head?: ReactNode;
}) {
  const bank = useBank(), file = usePlaces(), melhores = useMelhores();
  const [shared, setShared] = useState<PublicSportPicks | null>(null);
  const [tier, setTier] = useState<TierId>(() => loadPrefs().tier);
  useEffect(() => {
    let active = true;
    void fetchSportPicks().then((file) => { if (active && file) setShared(file); });
    return () => { active = false; };
    // Cada atualização do quadro volta a perguntar; a resposta fica guardada uns minutos.
  }, [events]);
  const iso = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
  const picks = useMemo((): SavedSportPick[] => {
    const saved = (shared?.escolhas ?? []).filter((p) => p.day === iso);
    // O resultado do quadro chega primeiro do que o registo.
    // Uma escolha da madrugada foi feita na véspera: não quer dizer que as deste dia já estejam prontas.
    if (saved.some((p) => p.kickoff.slice(11, 13) >= "08")) return saved.map((p) => settleSportPick(p, events.find((e) => e.id === p.matchId)));
    const own = pickSports(events);
    const known = new Set(saved.map((p) => p.matchId));
    return [...saved.map((p) => settleSportPick(p, events.find((e) => e.id === p.matchId))), ...TIERS.flatMap(({ id }) => own[id].map((pick) => toSavedSportPick(pick, iso)).filter((p) => !known.has(p.matchId)))];
  }, [shared, events, iso]);
  const done = tally(shared?.escolhas ?? []), since = sinceText(shared?.escolhas ?? [], dayOf(new Date().toISOString()));
  const filled = TIERS.filter(({ id }) => picks.some((p) => p.tier === id));
  if (!filled.length) return whole ? <div className="day-picks">{head}<div className="empty-box">Ainda não há escolhas das outras modalidades para este dia. São feitas de manhã, a partir das 8h.</div></div> : done.done ? <Record done={done} since={since} /> : null;
  const current = filled.some((t) => t.id === tier) ? tier : filled[0].id;
  const list = (id: TierId) => (
    <ul>
      {picks.filter((p) => p.tier === id).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).map((p) => {
        const event = events.find((e) => e.id === p.matchId), key = `ms:${p.matchId}:${p.selection}`;
        const open = event?.phase === "pre" && p.won === undefined, active = slip.some((item) => item.id === key), started = p.won !== undefined || event?.phase === "in" || event?.phase === "post";
        const cells = event?.phase === "in" ? liveCells(event) : null;
        const state: BetState | null = p.won !== undefined ? { state: p.won ? "ganha" : "perdida" } : event && cells ? followBet(p, event, cells) : null;
        const [home = "", away = ""] = event ? [event.home, event.away] : p.match.split(" – "), lugares = event ? eventPlaces(file, event) : NO_PLACES;
        return (
          <Escolha
            key={`${p.matchId}:${p.market}`} jogo={<><SportIcon sport={p.sport} size={20} /><span>{home} <Lugar place={lugares[0]} /> – {away} <Lugar place={lugares[1]} /><small>{p.liga}</small></span></>}
            quando={event?.phase === "in" ? <b className="coupon-live">{event.homeScore ?? 0}–{event.awayScore ?? 0}, {pt(event.detail) || "em direto"}</b> : <time dateTime={p.kickoff}>{p.score ?? startLabel(p.kickoff, day)}</time>}
            titulo={p.title} probability={p.probability} odds={p.odds} casa={p.casa === true} active={active} bank={open ? bank : null} melhor={open ? melhores[`${p.matchId}|${p.market}|${p.title}`] : undefined} parecidas={started ? null : similarBets(shared?.escolhas ?? [], p)}
            estado={started ? <BetStateTag state={state} done={p.won !== undefined} /> : undefined}
            label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${p.title}, odd ${p.casa ? "" : "mínima "}${two(p.odds)}`}
            onToggle={togglePick && open ? () => togglePick({ id: key, matchId: p.matchId, match: p.match.replace(" – ", " vs "), league: p.liga, market: p.market, selection: p.selection, odds: p.odds, oddsSource: p.casa ? "book" : "fair", probability: p.probability, sport: p.sport, kickoff: p.kickoff }) : undefined}
          >
            {event && <>
              {open && sportReasons(event).length > 0 && <ul>{sportReasons(event).map((r) => <li key={r}>{r}</li>)}</ul>}
              {open && (PRICE_SPORTS as readonly string[]).includes(p.sport) && <Casas game={{ id: p.matchId, desporto: p.sport as PriceSport, casa: home, fora: away, inicio: p.kickoff }} bet={p} minimum={1 / p.probability} />}
              <div className="day-pick-more"><button type="button" className="link-btn" onClick={() => onOpen(p.matchId)}>Ver o jogo <ChevronRight size={15} /></button></div>
            </>}
          </Escolha>
        );
      })}
    </ul>
  );
  if (whole) return (
    <div className="day-picks">
      <section aria-label="Melhores apostas do dia">
      {head && <div className="day-picks-bar">{head}</div>}
      <div className="day-tier-tabs" role="group" aria-label="Categoria">
        {TIERS.map(({ id, name }) => <button key={id} type="button" className={`is-${id}`} aria-pressed={current === id} onClick={() => setTier(id)}>{name}</button>)}
      </div>
      <div className="day-tiers">
        {TIERS.map(({ id, name }) => (
          <section key={id} className={`day-tier is-${id}${current === id ? " is-chosen" : ""}`} aria-labelledby={`sport-tier-${id}`}>
            <header><h2 id={`sport-tier-${id}`}>{name}</h2></header>
            {picks.some((p) => p.tier === id) ? list(id) : <p className="muted-inline">Sem apostas desta categoria neste dia.</p>}
          </section>
        ))}
      </div>
      </section>
    </div>
  );
  return (
    <section aria-labelledby="sport-picks" className="sport-picks">
      <h2 id="sport-picks">Escolhas do dia</h2>
      <div className="segmented-tabs" role="tablist" aria-label="Nível de risco">
        {filled.map(({ id, name }) => (
          <button key={id} type="button" role="tab" aria-selected={current === id} className={current === id ? "seg-tab active" : "seg-tab"} onClick={() => { setTier(id); savePrefs({ tier: id }); }}>{name}</button>
        ))}
      </div>
      <div className={`day-tier is-solto is-${current}`}>{list(current)}</div>
      {done.done > 0 && <Record done={done} since={since} />}
    </section>
  );
}

const Record = ({ done, since }: { done: ReturnType<typeof tally>; since: string }) => <p className="muted-inline">{since}: {done.won} certas em {done.done}.{done.done < FEW ? " Ainda é cedo para tirar conclusões." : ""}</p>;
