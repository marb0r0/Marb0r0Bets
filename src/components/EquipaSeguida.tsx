import { useEffect, useMemo, useState } from "react";
import { Bell, BellOff, Check, Star, X } from "lucide-react";
import type { ArchiveMonth } from "../lib/arquivo";
import { loadAlerts, saveAlerts } from "../lib/avisos-prefs";
import { teamKey } from "../lib/avisos-regras";
import { fetchArchive, fetchArchiveMonths, fetchPublicPicks, fetchSportPicks } from "../lib/dados-client";
import { tally } from "../lib/day-picks";
import { fetchTeamGames, teamForm, teamPicks, type TeamGame } from "../lib/equipa";
import { crestUrl, removeFavorite, useFavorites, type Favorite } from "../lib/favoritos";
import type { MatchView } from "../lib/football";
import { lisbonTime } from "../lib/ticker";

const pct = (v: number) => `${Math.round(v * 100)}%`;
const when = (iso: string, noTime = false) => `${new Date(iso).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "")}, ${noTime ? "hora por marcar" : lisbonTime(iso)}`;
const WORD = { V: "Vitória", E: "Empate", D: "Derrota" } as const;
/** Os últimos meses chegam para uma equipa e custam poucos pedidos. */
const MONTHS = 4;

function Crest({ src, name, size }: { src: string | null; name: string; size: number }) {
  const [failed, setFailed] = useState(false);
  return src && !failed ? <img src={src} alt="" width={size} height={size} onError={() => setFailed(true)} /> : <span className="equipa-letra" style={{ width: size, height: size }} aria-hidden="true">{name.slice(0, 1)}</span>;
}
function Row({ game, onOpen }: { game: TeamGame; onOpen?: () => void }) {
  const body = <><small>{game.fase === "in" ? "Em direto" : when(game.inicio, game.semHora)}{game.prova && `, ${game.prova}`}</small><span><Crest src={game.logoCasa} name={game.casa} size={22} /><b>{game.casa}</b>{game.pontos && <i>{game.pontos[0]}</i>}</span><span><Crest src={game.logoFora} name={game.fora} size={22} /><b>{game.fora}</b>{game.pontos && <i>{game.pontos[1]}</i>}</span></>;
  return <li>{onOpen ? <button type="button" onClick={onOpen}>{body}</button> : <div>{body}</div>}</li>;
}

function Team({ fav, matches, onOpenGame }: { fav: Favorite; matches: MatchView[]; onOpenGame: (iso: string, id: string) => void }) {
  const [games, setGames] = useState<TeamGame[] | null | undefined>(undefined), [months, setMonths] = useState<ArchiveMonth[] | null>(null), [alerts, setAlerts] = useState(loadAlerts);
  const key = teamKey(fav), quiet = alerts.semEquipas.includes(key), football = !fav.country.startsWith("m-");
  useEffect(() => { let active = true; setGames(undefined); void fetchTeamGames(fav).then((list) => { if (active) setGames(list); }); return () => { active = false; }; }, [key]);
  useEffect(() => {
    let active = true;
    void Promise.all([fetchArchiveMonths(), fetchPublicPicks(), fetchSportPicks()]).then(async ([names, open, sports]) => {
      const old = await Promise.all((names ?? []).slice(-MONTHS).map((m) => fetchArchive(m)));
      // O registo do dia traz as que ainda não começaram; as já arquivadas mandam.
      if (active) setMonths([{ futebol: open?.escolhas ?? [], destaques: [], modalidades: sports?.escolhas ?? [] }, ...old.filter((m): m is ArchiveMonth => m !== null)]);
    });
    return () => { active = false; };
  }, []);
  const form = useMemo(() => teamForm(games ?? []), [games]), ahead = (games ?? []).filter((g) => g.fase !== "post"), picks = useMemo(() => (months ? teamPicks(fav, months, games ?? []) : []), [months, games, key]);
  const done = picks.filter((p) => p.won !== undefined), score = tally(done), open = picks.filter((p) => p.won === undefined && Date.parse(p.kickoff) > Date.now());
  return (
    <div className="equipa">
      <header>
        <Crest src={football ? crestUrl(fav, matches) : fav.logo ?? null} name={fav.name} size={56} />
        <div><h2>{fav.name}</h2>{form.length > 0 && <p className="equipa-forma" aria-label={`Últimos ${form.length} jogos: ${form.map((f) => WORD[f.resultado]).join(", ")}`}>{form.map((f) => <span key={f.jogo.id} className={`is-${f.resultado}`} title={`${f.jogo.casa} ${f.jogo.pontos!.join("–")} ${f.jogo.fora}`}>{f.resultado}</span>)}</p>}</div>
        <div className="equipa-acoes">
          <button type="button" className="secondary-btn" aria-pressed={!quiet} onClick={() => setAlerts(saveAlerts({ semEquipas: quiet ? alerts.semEquipas.filter((k) => k !== key) : [...alerts.semEquipas, key] }))}>{quiet ? <BellOff size={16} /> : <Bell size={16} />} {quiet ? "Sem alertas" : "Com alertas"}</button>
          <button type="button" className="secondary-btn" onClick={() => removeFavorite(fav)}><Star size={16} fill="currentColor" /> Deixar de seguir</button>
        </div>
      </header>
      {games === undefined ? <div className="empty-box">A carregar…</div> : games === null ? <p className="muted-inline">Não temos o calendário desta equipa. Os jogos dela aparecem na mesma nas páginas do dia.</p> : (
        <div className="equipa-jogos">
          <section><h3>Próximos jogos</h3>{ahead.length ? <ul>{ahead.slice(0, 4).map((g) => <Row key={g.id} game={g} onOpen={football ? () => onOpenGame(g.inicio, g.id) : undefined} />)}</ul> : <p className="muted-inline">Ainda sem jogos marcados.</p>}</section>
          <section><h3>Últimos resultados</h3>{form.length ? <ul>{[...form].reverse().map((f) => <Row key={f.jogo.id} game={f.jogo} />)}</ul> : <p className="muted-inline">Sem resultados nesta época.</p>}</section>
        </div>
      )}
      <section>
        <h3>As nossas apostas nos jogos dela</h3>
        {!months ? <p className="muted-inline">A carregar…</p> : !picks.length ? <p className="muted-inline">Ainda não escolhemos nenhuma aposta nos jogos desta equipa.</p> : <>
          {score.done > 0 && <p className="equipa-acerto"><b>{score.won} em {score.done}</b> certas ({pct(score.won / score.done)}), estava previsto {pct(score.expected / score.done)}.{score.done < 30 && " Ainda são poucas para tirar conclusões."}</p>}
          <ul className="day-results">{[...open, ...done].slice(0, 10).map((p) => (
            <li key={`${p.matchId}|${p.tier}|${p.market}`}>
              <span className={p.won === undefined ? "" : p.won ? "is-won" : "is-lost"}>{p.won === undefined ? null : p.won ? <Check size={16} aria-label="Certa" /> : <X size={16} aria-label="Errada" />}</span>
              <span><strong>{p.title}</strong><small>{p.match}, {p.score ?? when(p.kickoff)}</small></span><b>{pct(p.probability)}</b>
            </li>
          ))}</ul>
        </>}
      </section>
    </div>
  );
}

/** As equipas que esta pessoa segue, uma de cada vez. */
export default function EquipasSeguidas({ matches, onOpenGame }: { matches: MatchView[]; onOpenGame: (iso: string, id: string) => void }) {
  const teams = useFavorites().filter((f) => !f.match), [chosen, setChosen] = useState(""), fav = teams.find((f) => teamKey(f) === chosen) ?? teams[0];
  if (!fav) return <div className="empty-box"><Star size={26} /><h4>Ainda não segues nenhuma equipa</h4><p>Abre um jogo e toca em “Seguir”. Aqui ficam os próximos jogos, a forma e como têm corrido as nossas apostas nela.</p></div>;
  return (
    <section className="panel">
      {teams.length > 1 && <div className="pref-chips equipa-escolha" role="group" aria-label="Equipas que segues">{teams.map((f) => <button key={teamKey(f)} type="button" className="pref-toggle" aria-pressed={f === fav} onClick={() => setChosen(teamKey(f))}>{f.name}</button>)}</div>}
      <Team key={teamKey(fav)} fav={fav} matches={matches} onOpenGame={onOpenGame} />
    </section>
  );
}
