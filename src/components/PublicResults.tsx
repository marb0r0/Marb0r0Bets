import { useEffect, useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { TIERS, type TierId } from "../lib/bet-tiers";
import type { ArchiveMonth } from "../lib/arquivo";
import { fetchArchive, fetchArchiveMonths, fetchPublicPicks, fetchSportPicks } from "../lib/dados-client";
import { groupResults, tally, type PublicPicks, type SavedPick } from "../lib/day-picks";
import Evolucao from "./Evolucao";
import { SeloRegisto } from "./SeloRegisto";

const two = (value: number) => value.toFixed(2).replace(".", ",");
const pct = (value: number) => Math.round(value * 100);
const dayName = (day: string) => {
  const text = new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return text[0].toUpperCase() + text.slice(1);
};
const DAYS = 7;

function TierBar({ name, id, picks }: { name: string; id: TierId; picks: SavedPick[] }) {
  const t = tally(picks);
  if (!t.done) return null;
  const real = t.won / t.done, wanted = t.expected / t.done;
  return (
    <li className={`is-${id}`}>
      <p><b>{name}</b> <span>{t.won} em {t.done} ({pct(real)}%)</span></p>
      <div className="hit-bar" role="img" aria-label={`${name}: acertaram ${pct(real)}%, estava previsto ${pct(wanted)}%`}>
        <span style={{ width: `${real * 100}%` }} /><i style={{ left: `${wanted * 100}%` }} />
      </div>
    </li>
  );
}

/** O que a app mostrou antes dos jogos e como correu, igual para toda a gente. */
export default function PublicResults({ view }: { view: "geral" | "dias" }) {
  const [state, setState] = useState<{ ready: boolean; data: PublicPicks | null; sports: SavedPick[] }>({ ready: false, data: null, sports: [] });
  const [sport, setSport] = useState<"tudo" | "futebol" | "outras">("tudo");
  const [tier, setTier] = useState<TierId | "all">("all");
  const [days, setDays] = useState(DAYS);
  const [months, setMonths] = useState<string[]>([]), [month, setMonth] = useState(""), [old, setOld] = useState<ArchiveMonth | null>(null), [reading, setReading] = useState(false);
  useEffect(() => { let active = true; void fetchArchiveMonths().then((list) => { if (active && list) setMonths([...list].reverse()); }); return () => { active = false; }; }, []);
  useEffect(() => {
    setOld(null);
    if (!month) return;
    let active = true;
    setReading(true);
    void fetchArchive(month).then((file) => { if (active) { setOld(file); setReading(false); } });
    return () => { active = false; };
  }, [month]);
  useEffect(() => {
    let active = true;
    void Promise.all([fetchPublicPicks(), fetchSportPicks()]).then(([data, sports]) => { if (active) setState({ ready: true, data, sports: sports?.escolhas ?? [] }); });
    return () => { active = false; };
  }, []);
  const picks = useMemo((): SavedPick[] => [
    ...(sport === "outras" ? [] : (month ? old?.futebol : state.data?.escolhas) ?? []), ...(sport === "futebol" ? [] : (month ? old?.modalidades : state.sports) ?? []),
  ], [state, sport, month, old]);
  const { byDay, byBet } = useMemo(() => groupResults(picks.filter((p) => tier === "all" || p.tier === tier)), [picks, tier]);
  if (!state.ready) return <div className="empty-box">A carregar…</div>;
  if (!state.data) return <div className="empty-box">Não consegui ler o registo. Tenta outra vez daqui a uns minutos.</div>;
  return (
    <div className="public-results">
      <section aria-label={view === "dias" ? "O que mostrar" : undefined} aria-labelledby={view === "geral" ? "results-total" : undefined}>
        <div className="results-head">
          {view === "geral" && <h2 id="results-total">Quanto acertámos</h2>}
          <div className="results-filters">
          {months.length > 1 && <select value={month} onChange={(e) => { setMonth(e.target.value); setDays(DAYS); }} aria-label="Período">
            <option value="">Últimos 60 dias</option>
            {months.map((m) => <option key={m} value={m}>{new Date(`${m}-15T12:00:00Z`).toLocaleDateString("pt-PT", { month: "long", year: "numeric", timeZone: "UTC" })}</option>)}
          </select>}
          <select value={sport} onChange={(e) => { setSport(e.target.value as typeof sport); setDays(DAYS); }} aria-label="Desporto">
            <option value="tudo">Tudo</option><option value="futebol">Futebol</option><option value="outras">Outras modalidades</option>
          </select>
          </div>
        </div>
        {view === "geral" && <SeloRegisto />}
        {byDay.length === 0 && tier === "all" ? (
          <div className="empty-box">{month ? (reading ? "A carregar…" : old ? "Sem resultados neste mês." : "Não consegui ler este mês. Tenta outra vez daqui a uns minutos.") : "Os primeiros resultados aparecem quando acabarem os jogos já gravados."}</div>
        ) : (
          view === "geral" && <>
            <ul className="hit-bars">{TIERS.map(({ id, name }) => <TierBar key={id} id={id} name={name} picks={picks.filter((p) => p.tier === id)} />)}</ul>
          </>
        )}
      </section>
      {view === "geral" && !month && <Evolucao />}
      {view === "dias" && (byDay.length > 0 || tier !== "all") && (
        <section aria-labelledby="results-days">
          <div className="results-head">
            <h2 id="results-days">Dia a dia</h2>
            <select value={tier} onChange={(e) => { setTier(e.target.value as TierId | "all"); setDays(DAYS); }} aria-label="Categoria">
              <option value="all">Todas as categorias</option>
              {TIERS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
          {byDay.length === 0 && <p className="muted-inline">Ainda não há resultados nesta categoria.</p>}
          {byDay.slice(0, days).map(({ day, picks: list }, i) => {
            const won = list.filter((p) => p.won).length;
            return (
              <details key={day} className="results-day" open={i === 0}>
                <summary><span>{dayName(day)}</span><b>{won} em {list.length}</b></summary>
                <ul className="day-results">
                  {list.map((p) => (
                    <li key={`${p.tier}:${p.matchId}:${p.market}`}>
                      <span className={p.won ? "is-won" : "is-lost"}>{p.won ? <Check size={16} aria-label="Certa" /> : <X size={16} aria-label="Errada" />}</span>
                      <span><strong>{p.title}</strong><small>{p.match}, {p.score}</small></span>
                      <b>{two(p.odds)}</b>
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
          {byDay.length > days && <button type="button" className="secondary-btn" onClick={() => setDays((v) => v + DAYS)}>Mostrar mais dias</button>}
        </section>
      )}
      {view === "dias" && byBet.length > 0 && (
        <section aria-labelledby="results-bets">
          <h2 id="results-bets">Por tipo de aposta</h2>
          <div className="table-scroll">
            <table className="lesson-table">
              <thead><tr><th>Aposta</th><th>Certas</th><th>Previsto</th><th>Aconteceu</th></tr></thead>
              <tbody>{byBet.map((b) => <tr key={b.name}><td>{b.name}</td><td>{b.won} em {b.done}</td><td>{pct(b.expected / b.done)}%</td><td>{pct(b.won / b.done)}%</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
