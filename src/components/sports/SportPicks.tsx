import { useEffect, useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { TIERS, type TierId } from "../../lib/bet-tiers";
import { fetchSportPicks } from "../../lib/dados-client";
import { tally } from "../../lib/day-picks";
import { pickSports, toSavedSportPick, type PublicSportPicks, type SavedSportPick } from "../../lib/escolhas-modalidades";
import type { MultiSportEvent } from "../../lib/multi-sport";
import { loadPrefs, savePrefs } from "../../lib/preferencias";
import { startLabel } from "../../lib/sport-card";
import type { SlipPick } from "../../types";

const two = (value: number) => value.toFixed(2).replace(".", ",");

/** Quatro escolhas por nível de risco. As de hoje são as gravadas antes dos jogos, iguais para todos. */
export default function SportPicks({ events, day, onOpen, slip, togglePick }: {
  events: MultiSportEvent[];
  /** Dia aberto, em AAAAMMDD. */
  day: string;
  onOpen: (id: string) => void;
  slip: SlipPick[];
  togglePick?: (pick: SlipPick) => void;
}) {
  const [shared, setShared] = useState<PublicSportPicks | null>(null);
  const [tier, setTier] = useState<TierId>(() => loadPrefs().tier);
  useEffect(() => {
    let active = true;
    void fetchSportPicks().then((file) => { if (active) setShared(file); });
    return () => { active = false; };
  }, []);
  const iso = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
  const picks = useMemo((): SavedSportPick[] => {
    const saved = (shared?.escolhas ?? []).filter((p) => p.day === iso);
    if (saved.length) return saved;
    const own = pickSports(events);
    return TIERS.flatMap(({ id }) => own[id].map((pick) => toSavedSportPick(pick, iso)));
  }, [shared, events, iso]);
  const done = tally(shared?.escolhas ?? []);
  const filled = TIERS.filter(({ id }) => picks.some((p) => p.tier === id));
  if (!filled.length) return done.done ? <Record done={done} /> : null;
  const current = filled.some((t) => t.id === tier) ? tier : filled[0].id;
  const list = picks.filter((p) => p.tier === current).sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
  return (
    <section aria-labelledby="sport-picks" className="sport-picks">
      <h2 id="sport-picks">Escolhas do dia</h2>
      <div className="segmented-tabs" role="tablist" aria-label="Nível de risco">
        {filled.map(({ id, name }) => (
          <button key={id} type="button" role="tab" aria-selected={current === id} className={current === id ? "seg-tab active" : "seg-tab"} onClick={() => { setTier(id); savePrefs({ tier: id }); }}>{name}</button>
        ))}
      </div>
      <ul className="sport-pick-list">
        {list.map((p) => {
          const event = events.find((e) => e.id === p.matchId), id = `ms:${p.matchId}:${p.selection}`;
          const open = event?.phase === "pre" && p.won === undefined, active = slip.some((item) => item.id === id);
          return (
            <li key={p.matchId}>
              <button type="button" className="sport-pick-main" onClick={() => onOpen(p.matchId)} disabled={!event}>
                <strong>{p.title}</strong>
                <span>{p.match}</span>
                <span>{p.liga}, {event?.phase === "in" ? "a decorrer" : p.score ?? startLabel(p.kickoff, day)}</span>
              </button>
              {p.won !== undefined
                ? <span className={p.won ? "sport-pick-end is-won" : "sport-pick-end is-lost"}>{p.won ? <Check size={18} aria-label="Certa" /> : <X size={18} aria-label="Errada" />}</span>
                : (
                  <button
                    type="button" className="secondary-btn" aria-pressed={active} disabled={!togglePick || !open}
                    aria-label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${p.title}, odd ${p.casa ? "" : "mínima "}${two(p.odds)}`}
                    onClick={() => togglePick?.({ id, matchId: p.matchId, match: p.match.replace(" – ", " vs "), league: p.liga, market: p.market, selection: p.selection, odds: p.odds, oddsSource: p.casa ? "book" : "fair", probability: p.probability, sport: p.sport, kickoff: p.kickoff })}
                  >
                    <b>{two(p.odds)}</b>
                    <small>{active ? "no boletim" : `${Math.round(p.probability * 100)}%`}</small>
                  </button>
                )}
            </li>
          );
        })}
      </ul>
      {done.done > 0 && <Record done={done} />}
    </section>
  );
}

const Record = ({ done }: { done: ReturnType<typeof tally> }) => <p className="muted-inline">Últimos 60 dias: {done.won} certas em {done.done}.</p>;
