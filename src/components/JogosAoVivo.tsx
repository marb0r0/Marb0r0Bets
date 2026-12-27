import { useEffect, useMemo, useState } from "react";
import { addDays } from "../lib/calendar-month";
import { lisbonTime } from "../lib/hora";
import { liveNow, sportsOf, type LiveGame, type LiveSport } from "../lib/jogos-ao-vivo";
import { footballDateKey, type MatchView } from "../lib/football";
import { loadMultiSportEventsForDateStr } from "../lib/multi-sport";
import type { MultiSportEvent } from "../lib/multi-sport-types";
import { SPORT_NAME } from "../lib/sport-names";
import { pt } from "../pt/texto";
import { TeamCrest } from "./MatchInsights";
import SportIcon from "./SportIcon";
import Vermelhos from "./Vermelhos";

const NEXT_SHOWN = 8, dashed = (key: string) => `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6)}`;
export const liveSportName = (sport: LiveSport) => (sport === "football" ? "Futebol" : SPORT_NAME[sport]);

/** Os jogos de hoje das outras modalidades, com o marcador sempre fresco enquanto a página está à vista. */
export function useOtherSports(): MultiSportEvent[] | null {
  const [events, setEvents] = useState<MultiSportEvent[] | null>(null);
  const live = events?.some((e) => e.phase === "in") ?? false;
  useEffect(() => {
    let active = true, busy = false, first = true, timerId = 0;
    const arrived: MultiSportEvent[] = [];
    // Na primeira vez os jogos aparecem à medida que chegam; depois troca-se tudo de uma vez.
    const onPart = (events: MultiSportEvent[]) => { if (!first || !events.length) return; arrived.push(...events); if (!timerId) timerId = window.setTimeout(() => { timerId = 0; if (active && first) setEvents((before) => (before && before.length >= arrived.length ? before : [...arrived])); }, 250); };
    const load = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        // De manhã cedo ainda decorrem jogos americanos do dia anterior.
        const today = footballDateKey(0), days = Number(lisbonTime(new Date().toISOString()).slice(0, 2)) < 10 ? [addDays(today, -1), today] : [today];
        const lists = await Promise.all(days.map((day) => loadMultiSportEventsForDateStr(dashed(day), true, undefined, onPart).catch((): MultiSportEvent[] => [])));
        first = false;
        if (active) setEvents(lists.flat());
      } finally { busy = false; }
    };
    void load();
    const timer = window.setInterval(() => void load(), live ? 25_000 : 90_000), wake = () => void load();
    document.addEventListener("visibilitychange", wake);
    return () => { active = false; window.clearInterval(timer); window.clearTimeout(timerId); document.removeEventListener("visibilitychange", wake); };
  }, [live]);
  return events;
}

function Jogo({ game, bets, onOpen }: { game: LiveGame; bets: number; onOpen: () => void }) {
  const live = game.phase === "in", when = live ? pt(game.detail) || "A decorrer" : lisbonTime(game.start);
  const side = (s: LiveGame["home"]) => <span className="agora-lado"><TeamCrest name={s.name} logo={s.logo} size={22} /><span>{s.name}</span><Vermelhos n={s.reds ?? 0} />{live && <strong>{s.score ?? "–"}</strong>}</span>;
  return (
    <li>
      <button type="button" className={live ? "agora-jogo is-vivo-jogo" : "agora-jogo"} onClick={onOpen} aria-label={`${liveSportName(game.sport)}, ${pt(game.league)}: ${game.home.name}${live ? ` ${game.home.score ?? ""} – ${game.away.score ?? ""}` : " –"} ${game.away.name}. ${when}`}>
        <span className="agora-topo"><SportIcon sport={game.sport} size={16} /><span>{pt(game.league)}</span><b>{when}</b></span>
        {side(game.home)}{side(game.away)}
        {bets > 0 && <span className="agora-apostas">{bets === 1 ? "1 aposta enviada" : `${bets} apostas enviadas`}</span>}
      </button>
    </li>
  );
}

/** Todos os jogos a decorrer, de todos os desportos. O desporto escolhido aqui também filtra a conversa. */
export default function JogosAoVivo({ matches, sport, onSport, betsOf, onOpenGame, onOpenSport }: {
  matches: MatchView[]; sport: LiveSport | ""; onSport: (sport: LiveSport | "") => void; betsOf: ReadonlyMap<string, number>;
  onOpenGame: (id: string, kickoff: string) => void; onOpenSport: (home: string) => void;
}) {
  const events = useOtherSports();
  const { live, next } = useMemo(() => liveNow(matches, events ?? [], Date.now()), [matches, events]);
  const pool = live.length ? live : next, sports = sportsOf(pool), chosen = sport && pool.some((g) => g.sport === sport) ? sport : "";
  const shown = pool.filter((g) => !chosen || g.sport === chosen).slice(0, live.length ? undefined : NEXT_SHOWN);
  return (
    <section className="agora" aria-labelledby="agora-titulo">
      <h2 id="agora-titulo">{live.length ? <span className="is-vivo"><i aria-hidden="true" />{live.length === 1 ? "1 jogo a decorrer" : `${live.length} jogos a decorrer`}</span> : events === null ? "A procurar jogos a decorrer…" : next.length ? "A seguir" : "Sem jogos a decorrer"}</h2>
      {sports.length > 1 && (
        <div className="agora-desportos" role="group" aria-label="Desporto">
          <button type="button" aria-pressed={!chosen} onClick={() => onSport("")}>Todos <b>{pool.length}</b></button>
          {sports.map(([id, count]) => <button key={id} type="button" aria-pressed={chosen === id} onClick={() => onSport(id)}><SportIcon sport={id} size={18} />{liveSportName(id)} <b>{count}</b></button>)}
        </div>
      )}
      {shown.length > 0 && <ul className="agora-jogos">{shown.map((g) => <Jogo key={`${g.sport}:${g.id}`} game={g} bets={betsOf.get(g.id) ?? 0} onOpen={() => (g.sport === "football" ? onOpenGame(g.id, g.start) : onOpenSport(g.home.name))} />)}</ul>}
    </section>
  );
}
