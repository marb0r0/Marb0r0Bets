import { Suspense, lazy, useMemo, useState, type ComponentProps } from "react";
import { useDesportos } from "../hooks/useDesportos";
import { isFavoriteMatch, useFavorites } from "../lib/favoritos";
import { footballDateKey } from "../lib/football";
import { isAdmin } from "../lib/role";
import { MatchCard } from "./CartaoJogo";
import type { SportChoice } from "./FiltroDesporto";
import JogosDoDia from "./JogosDoDia";
import type MatchCenter from "./MatchCenter";

const Avancado = lazy(() => import("./MatchCenter")), Modalidades = lazy(() => import("./SportsHub"));
type Props = ComponentProps<typeof MatchCenter> & { offset: number; sport: SportChoice; onSport: (sport: SportChoice) => void; /** Equipa a mostrar ao chegar de outra página. */ search: string; onStateMutated: () => void };
/** Todos os jogos do dia escolhido, de todos os desportos. */
export default function JogosPage({ offset, sport, onSport, search, onStateMutated, ...center }: Props) {
  const { events, pronto } = useDesportos(offset), favorites = useFavorites(), [tools, setTools] = useState(false);
  const mine = useMemo(() => center.matches.filter((m) => isFavoriteMatch(favorites, m)), [center.matches, favorites]);
  return (
    <div className="stack-lg">
      <JogosDoDia
        tools search={search} matches={center.matches} events={events} day={footballDateKey(offset)} loading={center.loading || !pronto} sport={sport} onSport={onSport} mine={mine} slip={center.slip} togglePick={center.togglePick}
        card={(m) => <MatchCard key={m.id} match={m} slip={center.slip} togglePick={center.togglePick} highlightedTeam={center.highlightedTeams[m.id]} context={center.agentContexts?.[m.id] ?? null} externalDetail={center.liveDetails?.[m.id] ?? null} previousTelemetry={center.livePrevTelemetry?.[m.id] ?? null} degradedLiveCategories={center.degradedLiveCategories} learningState={center.agentLearningState} onInspectMatch={center.onInspectMatch} />}
        empty={<div className="stack-sm"><span>Não há jogos neste dia nas competições seguidas.</span>{center.onNextDay && <button type="button" className="primary-btn" onClick={center.onNextDay}>Ver o dia seguinte</button>}</div>}
      />
      {isAdmin() && <details className="admin-tools" onToggle={(e) => setTools((e.target as HTMLDetailsElement).open || tools)}><summary>Ferramentas do administrador</summary>
        {tools && <Suspense fallback={null}>{sport === "all" || sport === "football" ? <Avancado {...center} /> : <Modalidades dateOffset={offset} sport={sport} onSport={onSport} slip={center.slip} togglePick={center.togglePick} onStateMutated={onStateMutated} />}</Suspense>}
      </details>}
    </div>
  );
}
