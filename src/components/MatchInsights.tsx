import { OPEN_LEAGUE_IDS } from "../lib/open-leagues";
import { lastGamesFromHistory } from "../lib/open-form";
import { loadHistoricalResults } from "../lib/historical-ledger";
import { isAdmin } from "../lib/role";
import { useEffect, useMemo, useRef, useState } from "react";
import { loadMatchPressure, type MatchView, type TeamIdentity, type TeamPastGame } from "../lib/football";
import { describeProfile, type TeamProfile } from "../lib/team-profile";
import { describePressure, HEAT_COLUMNS, HEAT_ROWS, type MatchPressure, type PressureSide } from "../lib/match-pressure";

const REFRESH_MS = 30_000;
const decimal = (value: number, digits = 1) => value.toFixed(digits).replace(".", ",");

/** Emblema da equipa; sem imagem fica a inicial. */
export function TeamCrest({ name, team, logo, size = 24 }: { name: string; team?: TeamIdentity | null; logo?: string | null; size?: number }) {
  const source = logo ?? team?.logo ?? null;
  const [failed, setFailed] = useState<string | null>(null);
  if (!source || failed === source) {
    return <span className="crest crest-letter" style={{ width: size, height: size }} aria-hidden="true">{name.trim().charAt(0)}</span>;
  }
  // A ESPN redimensiona a imagem: o original tem 500 px.
  const path = source.replace(/^https:\/\/[^/]+/, "");
  const small = path.startsWith("/i/teamlogos/") ? `https://a.espncdn.com/combiner/i?img=${path}&w=${size * 2}&h=${size * 2}` : source;
  return (
    <img className="crest" src={small} width={size} height={size} alt="" loading="lazy" decoding="async"
      onError={() => setFailed(source)} />
  );
}

export type PressureState = { status: "idle" | "loading" | "ready" | "missing" | "error"; data: MatchPressure | null };

/** Jogadas com posição do jogo aberto. Durante o jogo atualiza a cada 30 segundos. */
export function useMatchPressure(match: MatchView, enabled: boolean): PressureState {
  const [state, setState] = useState<PressureState>({ status: "idle", data: null });
  const matchRef = useRef(match);
  matchRef.current = match;
  const homeId = match.homeTeam?.id ?? null;
  useEffect(() => {
    if (!enabled || match.phase === "pre") return;
    let active = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const data = await loadMatchPressure(matchRef.current);
        if (active) setState({ status: data ? "ready" : "missing", data });
      } catch {
        if (active) setState((prev) => (prev.data ? prev : { status: "error", data: null }));
      }
    };
    setState((prev) => (prev.data ? prev : { status: "loading", data: null }));
    void load();
    const timer = match.phase === "in" ? window.setInterval(() => void load(), REFRESH_MS) : null;
    return () => {
      active = false;
      if (timer !== null) window.clearInterval(timer);
    };
  }, [enabled, match.id, match.phase, homeId]);
  return state;
}

const RESULT = { W: { letter: "V", word: "Vitória" }, D: { letter: "E", word: "Empate" }, L: { letter: "D", word: "Derrota" } } as const;

function FormColumn({ name, team, games, loading, profile }: { name: string; team?: TeamIdentity | null; games: TeamPastGame[]; loading: boolean; profile?: TeamProfile }) {
  const scored = games.reduce((sum, g) => sum + g.goalsFor, 0);
  const wins = games.filter((g) => g.result === "W").length;
  const conceded = games.reduce((sum, g) => sum + g.goalsAgainst, 0);
  return (
    <section className="form-column" aria-label={`Últimos jogos de ${name}`}>
      <header>
        <TeamCrest name={name} team={team} size={28} />
        <h4>{name}</h4>
      </header>
      {games.length === 0 ? (
        <p className="muted-inline">{loading ? "A carregar…" : "Sem últimos jogos publicados para esta equipa."}</p>
      ) : (
        <>
          <ol className="form-list">
            {games.map((g) => (
              <li key={g.id}>
                <span className={`result-badge is-${g.result}`} title={RESULT[g.result].word}>{RESULT[g.result].letter}</span>
                <span className="form-opponent">
                  <span><TeamCrest name={g.opponent} logo={g.opponentLogo} size={18} />{g.opponent}</span>
                  <small>
                    {new Date(g.date).toLocaleDateString("pt-PT", { day: "numeric", month: "short", timeZone: "Europe/Lisbon" })}, {g.atHome ? "em casa" : "fora"}
                    {g.competition && `, ${g.competition}`}
                  </small>
                </span>
                <b className="form-score">{g.goalsFor}–{g.goalsAgainst}</b>
              </li>
            ))}
          </ol>
          <p className="form-total">
            {wins} {wins === 1 ? "vitória" : "vitórias"} em {games.length}. Marcou {scored}, sofreu {conceded}.
            {describeProfile(profile) && <><br />{describeProfile(profile)}</>}
          </p>
        </>
      )}
    </section>
  );
}

export function LastGames({ match, games, loading, profiles }: { match: MatchView; profiles: Record<string, TeamProfile>; games?: { home: TeamPastGame[]; away: TeamPastGame[] }; loading: boolean }) {
  const open = OPEN_LEAGUE_IDS.has(match.leagueId);
  const own = useMemo(() => {
    if (!open) return null;
    const rows = loadHistoricalResults(window.localStorage);
    return { home: lastGamesFromHistory(rows, match.leagueId, match.home, match.kickoff), away: lastGamesFromHistory(rows, match.leagueId, match.away, match.kickoff) };
  }, [open, match]);
  if (own) { games = own; loading = false; }
  const [findCrest, setFindCrest] = useState<typeof import("../lib/emblemas").crestPath | null>(null);
  const missing = !findCrest && !!games && [...games.home, ...games.away].some((g) => !g.opponentLogo);
  useEffect(() => {
    if (!missing) return;
    let active = true;
    void import("../lib/emblemas").then((m) => { if (active) setFindCrest(() => m.crestPath); }, () => undefined);
    return () => { active = false; };
  }, [missing]);
  if (games && findCrest) {
    const withCrest = (list: TeamPastGame[]) => list.map((g) => (g.opponentLogo ? g : { ...g, opponentLogo: findCrest(match.leagueId, g.opponent) }));
    games = { home: withCrest(games.home), away: withCrest(games.away) };
  }
  return (
    <div className="form-columns">
      <FormColumn name={match.home} team={match.homeTeam} games={games?.home ?? []} loading={loading} profile={profiles[match.homeTeam?.id ?? ""]} />
      <FormColumn name={match.away} team={match.awayTeam} games={games?.away ?? []} loading={loading} profile={profiles[match.awayTeam?.id ?? ""]} />
    </div>
  );
}

function CompareRow({ label, home, away, format = String }: { label: string; home: number; away: number; format?: (value: number) => string }) {
  const homeShare = home + away > 0 ? home / (home + away) : 0.5;
  return (
    <div className="compare-row">
      <b>{format(home)}</b>
      <span>{label}</span>
      <b>{format(away)}</b>
      <div className="compare-bar" aria-hidden="true">
        <i className="is-home" style={{ flexGrow: homeShare }} />
        <i className="is-away" style={{ flexGrow: 1 - homeShare }} />
      </div>
    </div>
  );
}

function PitchHeat({ name, team, side, data, shots }: {
  name: string; team?: TeamIdentity | null; side: "home" | "away"; data: PressureSide; shots: MatchPressure["shots"];
}) {
  const own = shots.filter((s) => s.side === side);
  const w = 105 / HEAT_COLUMNS, h = 68 / HEAT_ROWS;
  const blur = `heat-blur-${side}`;
  return (
    <figure className={`pitch is-${side}`}>
      <figcaption><TeamCrest name={name} team={team} size={22} /><strong>{name}</strong><span>ataca para a direita</span></figcaption>
      <svg viewBox="-1 -1 107 70" role="img" aria-label={`Zonas onde ${name} teve mais bola, com ${own.length} remates`}>
        <defs>
          <filter id={blur} x="0" y="0" width="1" height="1"><feGaussianBlur stdDeviation="3.2" edgeMode="duplicate" /></filter>
          <clipPath id={`${blur}-clip`}><rect width="105" height="68" /></clipPath>
        </defs>
        <rect className="pitch-grass" width="105" height="68" />
        <g clipPath={`url(#${blur}-clip)`}>
          <g filter={`url(#${blur})`}>
            {data.heat.flatMap((column, i) => column.map((value, j) => (
              <rect key={`${i}-${j}`} className="pitch-cell" x={i * w} y={j * h} width={w + 0.1} height={h + 0.1} fillOpacity={value ** 0.8 * 0.92} />
            )))}
          </g>
        </g>
        <g className="pitch-lines">
          <rect width="105" height="68" /><path d="M52.5 0V68" /><circle cx="52.5" cy="34" r="9.15" />
          <rect y="13.84" width="16.5" height="40.32" /><rect x="88.5" y="13.84" width="16.5" height="40.32" />
          <rect y="24.84" width="5.5" height="18.32" /><rect x="99.5" y="24.84" width="5.5" height="18.32" />
        </g>
        {own.map((shot, i) => (
          <circle key={i} className={shot.goal ? "pitch-shot is-goal" : "pitch-shot"} cx={shot.x * 1.05} cy={68 - shot.y * 0.68} r={1.3 + Math.sqrt(shot.xg) * 3}>
            <title>{`${Math.floor(shot.minute) + 1}' ${shot.player ?? "Remate"}${shot.goal ? ", golo" : ""}: ${Math.round(shot.xg * 100)}% de hipótese de golo`}</title>
          </circle>
        ))}
      </svg>
    </figure>
  );
}

function Momentum({ match, data }: { match: MatchView; data: MatchPressure }) {
  const [active, setActive] = useState<number | null>(null);
  const bars = data.momentum;
  const slots = Math.max(30, bars.length);
  const peak = Math.max(0.02, ...bars.flatMap((b) => [b.home, b.away]));
  const goals = data.shots.filter((s) => s.goal);
  const chosen = active === null ? null : bars[active];
  const share = (bar: { home: number; away: number }) => Math.round((bar.home / Math.max(1e-9, bar.home + bar.away)) * 100);
  return (
    <figure className="momentum">
      <figcaption>
        <strong>Quem esteve por cima</strong>
        <span className="momentum-legend">
          <span><i className="is-home" />{match.home}</span>
          <span><i className="is-away" />{match.away}</span>
          <span><i className="is-goal" />Golo</span>
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${slots * 10} 116`} preserveAspectRatio="none" role="img" aria-label="Perigo criado por cada equipa em blocos de três minutos" onPointerLeave={() => setActive(null)}>
        <line className="momentum-half" x1="150" x2="150" y1="2" y2="114" vectorEffect="non-scaling-stroke" />
        {bars.map((bar, i) => {
          const up = (bar.home / peak) * 50, down = (bar.away / peak) * 50;
          return (
            <g key={bar.minute} className={active === i ? "is-active" : undefined}>
              <rect className="is-home" x={i * 10 + 1} width="8" y={57 - up} height={up} rx="1.5" />
              <rect className="is-away" x={i * 10 + 1} width="8" y={59} height={down} rx="1.5" />
              <rect className="momentum-hit" x={i * 10} width="10" y="0" height="116" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
            </g>
          );
        })}
      </svg>
      {/* Fora do SVG para não esticar com a largura. */}
      <div className="momentum-goals" aria-hidden="true">
        {goals.map((goal, i) => (
          <i key={i} className={`is-${goal.side}`} style={{ left: `${Math.min(99, (goal.minute / (slots * 3)) * 100)}%` }} />
        ))}
      </div>
      <div className="momentum-axis" aria-hidden="true"><span>0'</span><span>Intervalo</span><span>{slots * 3}'</span></div>
      <p className="momentum-readout" aria-live="polite">
        {chosen
          ? chosen.home + chosen.away > 0
            ? `Minutos ${chosen.minute} a ${chosen.minute + 3}: ${share(chosen)}% do perigo foi de ${match.home}, ${100 - share(chosen)}% de ${match.away}.`
            : `Minutos ${chosen.minute} a ${chosen.minute + 3}: sem perigo.`
          : "Passa o dedo ou o rato pelas barras para ver cada momento."}
      </p>
    </figure>
  );
}

export function PressureView({ match, state }: { match: MatchView; state: PressureState }) {
  const data = state.data;
  if (!data) {
    return (
      <div className="empty-box">
        {state.status === "loading" || state.status === "idle"
          ? "A carregar as jogadas…"
          : state.status === "error"
            ? "Não foi possível ler as jogadas agora. Volta a tentar daqui a pouco."
            : "A ESPN não publica a posição das jogadas deste jogo. As estatísticas continuam no separador ao lado."}
      </div>
    );
  }
  const percent = (value: number) => `${Math.round(value)}%`;
  const sentence = match.phase === "in" ? describePressure(data, match.home, match.away) : null;
  return (
    <div className="pressure">
      {sentence && <p className="pressure-now">{sentence}.</p>}
      <div className="compare">
        {data.tilt !== null && <CompareRow label="Domínio no último terço" home={data.tilt * 100} away={(1 - data.tilt) * 100} format={percent} />}
        <CompareRow label={match.phase === "in" ? "Golos esperados até agora" : "Golos esperados"} home={data.home.xg} away={data.away.xg} format={(v) => decimal(v, 2)} />
        <CompareRow label="Remates" home={data.home.shots} away={data.away.shots} />
        <CompareRow label="Bolas recuperadas no campo adversário" home={data.home.highRegains} away={data.away.highRegains} />
      </div>
      <Momentum match={match} data={data} />
      <div className="pitches">
        <PitchHeat name={match.home} team={match.homeTeam} side="home" data={data.home} shots={data.shots} />
        <PitchHeat name={match.away} team={match.awayTeam} side="away" data={data.away} shots={data.shots} />
      </div>
      <p className="fine-print">Quanto mais forte a cor, mais bola a equipa teve ali. Os círculos são remates: quanto maiores, melhor a oportunidade. Os cheios foram golo.</p>
      {data.shots.length > 0 && (
        <details className="shot-table">
          <summary>Lista de remates ({data.shots.length})</summary>
          <table>
            <thead><tr><th>Minuto</th><th>Equipa</th><th>Jogador</th><th>Hipótese de golo</th></tr></thead>
            <tbody>
              {data.shots.map((shot, i) => (
                <tr key={i}>
                  <td>{Math.floor(shot.minute) + 1}'</td>
                  <td>{shot.side === "home" ? match.home : match.away}</td>
                  <td>{shot.player ?? "Sem nome"}{shot.goal && <b> (golo)</b>}</td>
                  <td>{Math.round(shot.xg * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {isAdmin() && <p className="fine-print">Jogadas da ESPN. A hipótese de golo e o perigo são cálculos nossos, afinados com dados abertos da StatsBomb.</p>}
    </div>
  );
}
