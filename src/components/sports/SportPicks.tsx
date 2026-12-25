import { useEffect, useMemo, useState } from "react";
import { TIERS, type TierId } from "../../lib/bet-tiers";
import { fetchSportPicks } from "../../lib/dados-client";
import { tally } from "../../lib/day-picks";
import { pickSports, settleSportPick, toSavedSportPick, type PublicSportPicks, type SavedSportPick } from "../../lib/escolhas-modalidades";
import type { MultiSportEvent } from "../../lib/multi-sport";
import { loadPrefs, savePrefs } from "../../lib/preferencias";
import { followBet, type BetState } from "../../lib/apostas-dia";
import { liveCells, startLabel } from "../../lib/sport-card";
import { pt } from "../../pt/texto";
import Anel from "../Anel";
import SportIcon from "../SportIcon";
import BetStateTag from "./BetStateTag";
import type { SlipPick } from "../../types";

const two = (value: number) => value.toFixed(2).replace(".", ",");

/** Quatro escolhas por nível de risco. As de hoje são as gravadas antes dos jogos, iguais para todos. */
export default function SportPicks({ events, day, onOpen, slip, togglePick, whole = false }: {
  events: MultiSportEvent[];
  /** Dia aberto, em AAAAMMDD. */
  day: string;
  onOpen: (id: string) => void;
  slip: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
  /** Os três níveis lado a lado, como nos Prognósticos. */
  whole?: boolean;
}) {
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
    if (saved.length) return saved.map((p) => settleSportPick(p, events.find((e) => e.id === p.matchId)));
    const own = pickSports(events);
    return TIERS.flatMap(({ id }) => own[id].map((pick) => toSavedSportPick(pick, iso)));
  }, [shared, events, iso]);
  const done = tally(shared?.escolhas ?? []);
  const filled = TIERS.filter(({ id }) => picks.some((p) => p.tier === id));
  if (!filled.length) return whole ? <div className="empty-box">Ainda não há escolhas das outras modalidades para este dia. São feitas de manhã, a partir das 8h.</div> : done.done ? <Record done={done} /> : null;
  const current = filled.some((t) => t.id === tier) ? tier : filled[0].id;
  const list = (id: TierId) => (
    <ul className="sport-pick-list">
      {picks.filter((p) => p.tier === id).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)).map((p) => {
        const event = events.find((e) => e.id === p.matchId), key = `ms:${p.matchId}:${p.selection}`;
        const open = event?.phase === "pre" && p.won === undefined, active = slip.some((item) => item.id === key);
        const cells = event?.phase === "in" ? liveCells(event) : null;
        const state: BetState | null = p.won !== undefined ? { state: p.won ? "ganha" : "perdida" } : event && cells ? followBet(p, event, cells) : null;
        return (
          <li key={p.matchId}>
            <span className="sport-pick-icon"><SportIcon sport={p.sport} size={22} /></span>
            <button type="button" className="sport-pick-main" onClick={() => onOpen(p.matchId)} disabled={!event}>
              <strong>{p.title}</strong>
              <span>{p.match}</span>
              <span>{p.liga}, {event?.phase === "in" ? <b className="coupon-live">{event.homeScore ?? 0}–{event.awayScore ?? 0}, {pt(event.detail) || "em direto"}</b> : p.score ?? startLabel(p.kickoff, day)}</span>
            </button>
            {p.won === undefined && event?.phase !== "in" && event?.phase !== "post" && <Anel value={p.probability} />}
            {p.won !== undefined || event?.phase === "in" || event?.phase === "post"
              ? <BetStateTag state={state} done={p.won !== undefined} />
              : (
                <button
                  type="button" className="secondary-btn" aria-pressed={active} disabled={!togglePick || !open}
                  aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${p.title}, odd ${p.casa ? "" : "mínima "}${two(p.odds)}`}
                  onClick={() => togglePick?.({ id: key, matchId: p.matchId, match: p.match.replace(" – ", " vs "), league: p.liga, market: p.market, selection: p.selection, odds: p.odds, oddsSource: p.casa ? "book" : "fair", probability: p.probability, sport: p.sport, kickoff: p.kickoff })}
                >
                  <b>{two(p.odds)}</b>
                  <small>{active ? "no boletim" : p.casa ? "na casa" : "mínima"}</small>
                </button>
              )}
          </li>
        );
      })}
    </ul>
  );
  if (whole) return (
    <div className="day-picks">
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
      {list(current)}
      {done.done > 0 && <Record done={done} />}
    </section>
  );
}

const Record = ({ done }: { done: ReturnType<typeof tally> }) => <p className="muted-inline">Últimos 60 dias: {done.won} certas em {done.done}.</p>;
