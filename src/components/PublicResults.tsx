import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { TIERS, type TierId } from "../lib/bet-tiers";
import type { ArchiveMonth } from "../lib/arquivo";
import { fetchArchive, fetchArchiveMonths, fetchPublicPicks } from "../lib/dados-client";
import { againstBooks, allFootball, betKind, dayOf, FEW, groupResults, realReturn, fairPriced, sinceText, tally, wideVerdict, type SavedPick } from "../lib/day-picks";
import { useRegisto } from "../hooks/useRegisto";
import Evolucao from "./Evolucao";
import { SeloRegisto } from "./SeloRegisto";
import { pauseText } from "./TiposAposta";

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
  const since = useMemo(() => sinceText([...registry.futebol, ...registry.outras, ...registry.vivo], dayOf(new Date().toISOString())), [registry]);
  const done = useMemo(() => tally(picks).done, [picks]), money = useMemo(() => realReturn(picks), [picks]), good = useMemo(() => realReturn(fairPriced(picks)), [picks]), duel = useMemo(() => againstBooks(picks), [picks]), verdict = useMemo(() => wideVerdict(picks), [picks]), fixed = picks.filter((p) => p.antes).length;
  const { byDay, byBet } = useMemo(() => groupResults(picks), [picks]);
  const [paused, setPaused] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => { let active = true; void fetchPublicPicks().then((file) => { if (active) setPaused(new Map((file?.tipos ?? []).filter((t) => t.pausa).map((t) => [betKind(t.tipo), pauseText(t)]))); }); return () => { active = false; }; }, []);
  if (!registry.pronto) return <div className="empty-box">A carregar…</div>;
  if (!registry.futebol.length && !registry.outras.length) return <div className="empty-box">Não consegui ler o registo. Tenta outra vez daqui a uns minutos.</div>;
  return (
    <div className="public-results">
      <section aria-labelledby="results-total">
        <div className="results-head">
          <div><h2 id="results-total">Quanto acertámos</h2><p>Apostas simples. O traço marca o que estava previsto.</p></div>
          <div className="results-filters">
          {months.length > 1 && <select value={month} onChange={(e) => { setMonth(e.target.value); }} aria-label="Período">
            <option value="">{since}</option>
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
          <>
            {done < FEW && <p className="muted-inline">Ainda é cedo: com {done} apostas fechadas, estas percentagens mudam muito.</p>}
            <ul className="hit-bars">{TIERS.map(({ id, name }) => <TierBar key={id} id={id} name={name} picks={picks.filter((p) => p.tier === id && !p.grande && !p.mais)} />)}{picks.some((p) => p.mais && p.won !== undefined) && <TierBar id="normais" name="Mais jogos, desde 1,50" picks={picks.filter((p) => p.mais)} />}{picks.some((p) => p.grande && p.won !== undefined) && <TierBar id="arriscadas" name="Odds de 2 a 4" picks={picks.filter((p) => p.grande)} />}</ul>
            {verdict && <p className="muted-inline" role="status">{verdict.texto}</p>}
            {fixed > 0 && <p className="muted-inline">{fixed === 1 ? "1 resultado foi corrigido" : `${fixed} resultados foram corrigidos`} à mão pelo administrador. O que a fonte tinha dado está à vista na lista de cada dia.</p>}
            <dl className="results-money">
              <div><dt>Com odd de uma casa</dt><dd>{money.casos ? <><b className={money.porEuro >= 0 ? "text-positive" : "text-danger"}>{money.porEuro >= 0 ? "+" : "−"}{Math.abs(money.porEuro * 10).toFixed(2).replace(".", ",")} €</b> por cada 10 € apostados, em {money.casos} {money.casos === 1 ? "aposta" : "apostas"}{money.casos < FEW ? ". Ainda são poucas" : ""}.</> : "Ainda sem apostas fechadas."}</dd></div>
              {good.casos > 0 && <div><dt>Quando o preço compensava</dt><dd>{good.casos < FEW ? `Precisa de ${FEW} apostas; há ${good.casos}.` : <><b className={good.porEuro >= 0 ? "text-positive" : "text-danger"}>{good.porEuro >= 0 ? "+" : "−"}{Math.abs(good.porEuro * 10).toFixed(2).replace(".", ",")} €</b> por cada 10 €, em {good.casos} apostas.</>}</dd></div>}
              {money.semOdd > 0 && <div><dt>Só com odd mínima</dt><dd>{money.semOdd} {money.semOdd === 1 ? "aposta conta" : "apostas contam"} para o acerto, mas não para o ganho: ninguém pagou esse preço.</dd></div>}
              <div><dt>Nós contra as casas</dt><dd>{duel.casos < FEW ? `Precisa de ${FEW} apostas com a odd das casas; há ${duel.casos}.` : !duel.claro ? `Empate em ${duel.casos} apostas: a diferença é pequena e pode ser acaso.` : `${duel.nosso < duel.casas ? "As nossas percentagens têm acertado mais" : "As percentagens das casas têm acertado mais"}, em ${duel.casos} apostas.`}</dd></div>
            </dl>
          </>
        )}
      </section>
      {!month && <Evolucao />}
      {byBet.length > 0 && (
        <details className="results-kinds">
          <summary>Acerto por tipo de aposta<ChevronDown size={18} aria-hidden="true" /></summary>
          <div className="table-scroll">
            <table className="lesson-table">
              <thead><tr><th>Aposta</th><th>Certas</th><th>Previsto</th><th>Aconteceu</th></tr></thead>
              <tbody>{byBet.map((b) => <tr key={b.name}><td>{b.name}{paused.has(b.name) && <small className="tipo-pausa">{paused.get(b.name)}</small>}</td><td>{b.won} em {b.done}</td><td>{pct(b.expected / b.done)}%</td><td>{pct(b.won / b.done)}%</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}
