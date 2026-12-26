import { useEffect, useMemo, useState } from "react";
import { TIERS, type TierId } from "../lib/bet-tiers";
import type { ArchiveMonth } from "../lib/arquivo";
import { fetchArchive, fetchArchiveMonths } from "../lib/dados-client";
import { groupResults, tally, type SavedPick } from "../lib/day-picks";
import { useRegisto } from "../hooks/useRegisto";
import { dayName, LinhaAposta } from "./ApostasDoDia";
import Evolucao from "./Evolucao";
import { SeloRegisto } from "./SeloRegisto";

const pct = (value: number) => Math.round(value * 100);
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
export default function PublicResults() {
  const registry = useRegisto();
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
  const picks = useMemo((): SavedPick[] => [
    ...(sport === "outras" ? [] : (month ? old?.futebol : registry.futebol) ?? []), ...(sport === "futebol" ? [] : (month ? old?.modalidades : registry.outras) ?? []),
  ], [registry, sport, month, old]);
  const { byDay, byBet } = useMemo(() => groupResults(picks.filter((p) => tier === "all" || p.tier === tier)), [picks, tier]);
  if (!registry.pronto) return <div className="empty-box">A carregar…</div>;
  if (!registry.futebol.length && !registry.outras.length) return <div className="empty-box">Não consegui ler o registo. Tenta outra vez daqui a uns minutos.</div>;
  return (
    <div className="public-results">
      <section aria-labelledby="results-total">
        <div className="results-head">
          <h2 id="results-total">Quanto acertámos</h2>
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
        <SeloRegisto />
        {byDay.length === 0 && tier === "all" ? (
          <div className="empty-box">{month ? (reading ? "A carregar…" : old ? "Sem resultados neste mês." : "Não consegui ler este mês. Tenta outra vez daqui a uns minutos.") : "Os primeiros resultados aparecem quando acabarem os jogos já gravados."}</div>
        ) : (
            <ul className="hit-bars">{TIERS.map(({ id, name }) => <TierBar key={id} id={id} name={name} picks={picks.filter((p) => p.tier === id)} />)}</ul>
        )}
      </section>
      {!month && <Evolucao />}
      {byBet.length > 0 && (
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
      {(byDay.length > 0 || tier !== "all") && (
        <section aria-labelledby="results-days">
          <div className="results-head">
            <h2 id="results-days">Dias anteriores</h2>
            <select value={tier} onChange={(e) => { setTier(e.target.value as TierId | "all"); setDays(DAYS); }} aria-label="Categoria">
              <option value="all">Todas as categorias</option>
              {TIERS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </div>
          {byDay.length === 0 && <p className="muted-inline">Ainda não há resultados nesta categoria.</p>}
          {byDay.slice(0, days).map(({ day, picks: list }) => {
            const won = list.filter((p) => p.won).length;
            return (
              <details key={day} className="results-day">
                <summary><span>{dayName(day)}</span><b>{won} em {list.length}</b></summary>
                <ul className="day-results">
                  {list.map((p) => <LinhaAposta key={`${p.tier}:${p.matchId}:${p.market}`} p={p} />)}
                </ul>
              </details>
            );
          })}
          {byDay.length > days && <button type="button" className="secondary-btn" onClick={() => setDays((v) => v + DAYS)}>Mostrar mais dias</button>}
        </section>
      )}
    </div>
  );
}
