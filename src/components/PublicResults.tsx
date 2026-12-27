import { useEffect, useMemo, useState } from "react";
import { TIERS, type TierId } from "../lib/bet-tiers";
import type { ArchiveMonth } from "../lib/arquivo";
import { fetchArchive, fetchArchiveMonths } from "../lib/dados-client";
import { allFootball, groupResults, tally, type SavedPick } from "../lib/day-picks";
import { useRegisto } from "../hooks/useRegisto";
import Evolucao from "./Evolucao";
import { SeloRegisto } from "./SeloRegisto";

const pct = (value: number) => Math.round(value * 100);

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
  const [sport, setSport] = useState<"tudo" | "futebol" | "outras" | "vivo">("tudo");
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
    ...(sport === "tudo" || sport === "futebol" ? (month ? (old ? allFootball(old) : []) : registry.futebol) : []), ...(sport === "tudo" || sport === "outras" ? (month ? old?.modalidades : registry.outras) ?? [] : []),
    ...(sport === "tudo" || sport === "vivo" ? (month ? old?.vivo : registry.vivo) ?? [] : []),
  ], [registry, sport, month, old]);
  const { byDay, byBet } = useMemo(() => groupResults(picks), [picks]);
  if (!registry.pronto) return <div className="empty-box">A carregar…</div>;
  if (!registry.futebol.length && !registry.outras.length) return <div className="empty-box">Não consegui ler o registo. Tenta outra vez daqui a uns minutos.</div>;
  return (
    <div className="public-results">
      <section aria-labelledby="results-total">
        <div className="results-head">
          <h2 id="results-total">Quanto acertámos</h2>
          <div className="results-filters">
          {months.length > 1 && <select value={month} onChange={(e) => { setMonth(e.target.value); }} aria-label="Período">
            <option value="">Últimos 60 dias</option>
            {months.map((m) => <option key={m} value={m}>{new Date(`${m}-15T12:00:00Z`).toLocaleDateString("pt-PT", { month: "long", year: "numeric", timeZone: "UTC" })}</option>)}
          </select>}
          <select value={sport} onChange={(e) => { setSport(e.target.value as typeof sport); }} aria-label="Desporto">
            <option value="tudo">Tudo</option><option value="futebol">Futebol</option><option value="outras">Outras modalidades</option><option value="vivo">Ao vivo</option>
          </select>
          </div>
        </div>
        <SeloRegisto />
        {byDay.length === 0 ? (
          <div className="empty-box">{month ? (reading ? "A carregar…" : old ? "Sem resultados neste mês." : "Não consegui ler este mês. Tenta outra vez daqui a uns minutos.") : "Os primeiros resultados aparecem quando acabarem os jogos já gravados."}</div>
        ) : (
            <ul className="hit-bars">{TIERS.map(({ id, name }) => <TierBar key={id} id={id} name={name} picks={picks.filter((p) => p.tier === id)} />)}</ul>
        )}
      </section>
      {!month && <Evolucao />}
      {byBet.length > 0 && (
        <details className="results-kinds">
          <summary>Acerto por tipo de aposta</summary>
          <div className="table-scroll">
            <table className="lesson-table">
              <thead><tr><th>Aposta</th><th>Certas</th><th>Previsto</th><th>Aconteceu</th></tr></thead>
              <tbody>{byBet.map((b) => <tr key={b.name}><td>{b.name}</td><td>{b.won} em {b.done}</td><td>{pct(b.expected / b.done)}%</td><td>{pct(b.won / b.done)}%</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
