import { useEffect, useMemo, useState } from "react";
import type { ClubEloFile } from "../lib/club-elo";
import { fetchClubs, fetchSeason } from "../lib/dados-client";
import { SEASON_LEAGUES, type SeasonFile } from "../lib/epoca";

/** Zero ou cem redondos só quando nas simulações não houve exceção. */
const chance = (value: number | undefined) => value === undefined ? "" : value === 0 ? "0%" : value < 0.01 ? "<1%" : value === 1 ? "100%" : value > 0.99 ? ">99%" : `${Math.round(value * 100)}%`;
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
      <p className="fine-print">Testado na época passada, em 12 campeonatos: quando dávamos entre 60% e 80%, aconteceu 72 vezes em cada 100.</p>
    </section>
  );
}

const COUNTRIES: Record<string, string> = {
  por: "Portugal", eng: "Inglaterra", esp: "Espanha", ita: "Itália", ger: "Alemanha", fra: "França", ned: "Países Baixos", bel: "Bélgica", tur: "Turquia", sco: "Escócia", gre: "Grécia", aut: "Áustria",
  den: "Dinamarca", nor: "Noruega", swe: "Suécia", rus: "Rússia", bra: "Brasil", arg: "Argentina", mex: "México", usa: "Estados Unidos", col: "Colômbia", uru: "Uruguai", chi: "Chile", ecu: "Equador",
  par: "Paraguai", per: "Peru", aus: "Austrália", jpn: "Japão", ksa: "Arábia Saudita", chn: "China", ind: "Índia", rsa: "África do Sul",
};
const SHOWN = 25, MIN_GAMES = 15;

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
  const all = useMemo(() => Object.entries(file.data?.clubes ?? {}).flatMap(([key, [elo, games]]) => {
    const [code, name] = [key.slice(0, key.indexOf("|")), key.slice(key.indexOf("|") + 1)];
    return games >= MIN_GAMES && COUNTRIES[code] ? [{ code, name, elo }] : [];
  }).sort((a, b) => b.elo - a.elo).map((club, i) => ({ ...club, place: i + 1 })), [file.data]);
  const countries = useMemo(() => [...new Set(all.map((c) => c.code))].sort((a, b) => COUNTRIES[a].localeCompare(COUNTRIES[b], "pt-PT")), [all]);
  const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const list = all.filter((c) => (country === "all" || c.code === country) && plain(c.name).includes(plain(text.trim())));
  if (!file.ready) return <div className="empty-box">A carregar…</div>;
  if (!file.data) return <div className="empty-box">Não consegui ler o ranking. Tenta outra vez daqui a uns minutos.</div>;
  return (
    <section className="club-ranking" aria-labelledby="ranking-title">
      <h3 id="ranking-title">Os clubes mais fortes</h3>
      <p className="muted-inline">Conta todas as provas: ganhar a uma equipa forte vale mais do que ganhar a uma fraca. 100 pontos a mais já são uma vantagem clara.</p>
      <div className="day-picks-filters">
        <input type="search" value={text} onChange={(e) => { setText(e.target.value); setShown(SHOWN); }} placeholder="Procurar clube" aria-label="Procurar clube" />
        <select value={country} onChange={(e) => { setCountry(e.target.value); setShown(SHOWN); }} aria-label="País">
          <option value="all">Todos os países</option>
          {countries.map((code) => <option key={code} value={code}>{COUNTRIES[code]}</option>)}
        </select>
      </div>
      {list.length === 0 ? <p className="muted-inline">Nenhum clube com esse nome.</p> : (
        <ol className="ranking-list">
          {list.slice(0, shown).map((c) => <li key={`${c.code}|${c.name}`}><span>{c.place}</span><strong>{c.name}<small>{COUNTRIES[c.code]}</small></strong><b>{c.elo}</b></li>)}
        </ol>
      )}
      {list.length > shown && <button type="button" className="secondary-btn" onClick={() => setShown((v) => v + SHOWN)}>Mostrar mais</button>}
    </section>
  );
}
