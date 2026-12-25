import { useEffect, useMemo, useState } from "react";
import type { ClubEloFile } from "../lib/club-elo";
import { fetchClubs, fetchSeason } from "../lib/dados-client";
import { CLUB_COUNTRIES, plainName, rankClubs } from "../lib/duelo";
import { SEASON_LEAGUES, type SeasonFile } from "../lib/epoca";
import { DuelPanel } from "./DuelPanel";
import { TitleRaceChart } from "./TitleRaceChart";

/** Nunca 0% nem 100%: 5000 simulações iguais não são uma certeza. */
const chance = (value: number | undefined) => value === undefined ? "" : value < 0.01 ? "<1%" : value > 0.99 ? ">99%" : `${Math.round(value * 100)}%`;
const shade = (value: number | undefined) => ({ backgroundColor: `color-mix(in srgb, var(--accent) ${Math.round((value ?? 0) * 45)}%, transparent)` });

/** Hipóteses de cada equipa no fim da época, a partir dos jogos que faltam. */
export function SeasonOutlook({ leagueId }: { leagueId: string }) {
  const [file, setFile] = useState<SeasonFile | null>(null);
  useEffect(() => {
    let active = true;
    void fetchSeason().then((value) => { if (active) setFile(value); });
    return () => { active = false; };
  }, []);
  const rows = file?.ligas[leagueId], league = SEASON_LEAGUES[leagueId];
  if (!rows?.length || !league) return null;
  return (
    <section className="season-outlook" aria-labelledby="season-title">
      <h3 id="season-title">Como pode acabar a época</h3>
      <p className="muted-inline">Jogámos 5000 vezes os jogos que faltam, com a força atual das equipas. Os castigos de pontos não entram nas contas.</p>
      <div className="table-scroll">
        <table className="lesson-table season-table">
          <thead><tr><th>Equipa</th><th>Pontos</th>{league.zonas.map((z) => <th key={z.id}>{z.nome}</th>)}<th className="season-end">Pontos no fim</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.equipa}><td>{r.equipa}</td><td>{r.pontos}</td>{league.zonas.map((z) => <td key={z.id} className="season-chance" style={shade(r.zonas[z.id])}>{chance(r.zonas[z.id])}</td>)}<td className="season-end">{Math.round(r.fim)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {file?.corrida?.[leagueId] && <TitleRaceChart race={file.corrida[leagueId]} />}
      <p className="fine-print">Testado na época passada, em 12 campeonatos: quando dávamos entre 60% e 80%, aconteceu 72 vezes em cada 100.</p>
    </section>
  );
}

const SHOWN = 25;

/** Os clubes mais fortes, contando todas as provas. */
export function ClubRanking() {
  const [file, setFile] = useState<{ ready: boolean; data: ClubEloFile | null }>({ ready: false, data: null });
  const [country, setCountry] = useState("all");
  const [text, setText] = useState("");
  const [shown, setShown] = useState(SHOWN);
  useEffect(() => {
    let active = true;
    void fetchClubs().then((data) => { if (active) setFile({ ready: true, data }); });
    return () => { active = false; };
  }, []);
  const all = useMemo(() => rankClubs(file.data), [file.data]);
  const countries = useMemo(() => [...new Set(all.map((c) => c.code))].sort((a, b) => CLUB_COUNTRIES[a].localeCompare(CLUB_COUNTRIES[b], "pt-PT")), [all]);
  const list = all.filter((c) => (country === "all" || c.code === country) && plainName(c.name).includes(plainName(text)));
  if (!file.ready) return <div className="empty-box">A carregar…</div>;
  if (!file.data) return <div className="empty-box">Não consegui ler o ranking. Tenta outra vez daqui a uns minutos.</div>;
  return (
    <div className="stack-lg">
    <DuelPanel clubs={all} />
    <section className="club-ranking" aria-labelledby="ranking-title">
      <h3 id="ranking-title">Os clubes mais fortes</h3>
      <p className="muted-inline">Conta todas as provas: ganhar a uma equipa forte vale mais do que ganhar a uma fraca. 100 pontos a mais já são uma vantagem clara.</p>
      <div className="day-picks-filters">
        <input type="search" value={text} onChange={(e) => { setText(e.target.value); setShown(SHOWN); }} placeholder="Procurar clube" aria-label="Procurar clube" />
        <select value={country} onChange={(e) => { setCountry(e.target.value); setShown(SHOWN); }} aria-label="País">
          <option value="all">Todos os países</option>
          {countries.map((code) => <option key={code} value={code}>{CLUB_COUNTRIES[code]}</option>)}
        </select>
      </div>
      {list.length === 0 ? <p className="muted-inline">Nenhum clube com esse nome.</p> : (
        <ol className="ranking-list">
          {list.slice(0, shown).map((c) => <li key={`${c.code}|${c.name}`}><span>{c.place}</span><strong>{c.name}<small>{CLUB_COUNTRIES[c.code]}</small></strong><b>{c.elo}</b></li>)}
        </ol>
      )}
      {list.length > shown && <button type="button" className="secondary-btn" onClick={() => setShown((v) => v + SHOWN)}>Mostrar mais</button>}
    </section>
    </div>
  );
}
