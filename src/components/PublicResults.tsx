import { useEffect, useMemo, useState } from "react";
import { Check, X } from "lucide-react";
import { TIERS, type TierId } from "../lib/bet-tiers";
import { fetchPublicPicks } from "../lib/dados-client";
import { groupResults, hitRange, tally, type PublicPicks, type SavedPick } from "../lib/day-picks";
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
  const real = t.won / t.done, wanted = t.expected / t.done, [low, high] = hitRange(t.won, t.done);
  return (
    <li className={`is-${id}`}>
      <p><b>{name}</b> <span>{t.won} certas em {t.done} ({pct(real)}%)</span></p>
      <div className="hit-bar" role="img" aria-label={`${name}: acertaram ${pct(real)}%, estava previsto ${pct(wanted)}%`}>
        <span style={{ width: `${real * 100}%` }} /><i style={{ left: `${wanted * 100}%` }} />
      </div>
      <p className="muted-inline">Previsto: {pct(wanted)}%. {t.done < 50 ? "Ainda são poucas para tirar conclusões." : `Com estes casos, a taxa real anda entre ${pct(low)}% e ${pct(high)}%.`}</p>
    </li>
  );
}

/** O que a app mostrou antes dos jogos e como correu, igual para toda a gente. */
export default function PublicResults() {
  const [state, setState] = useState<{ ready: boolean; data: PublicPicks | null }>({ ready: false, data: null });
  const [tier, setTier] = useState<TierId | "all">("all");
  const [days, setDays] = useState(DAYS);
  useEffect(() => {
    let active = true;
    void fetchPublicPicks().then((data) => { if (active) setState({ ready: true, data }); });
    return () => { active = false; };
  }, []);
  const picks = useMemo(() => state.data?.escolhas ?? [], [state.data]);
  const { byDay, byBet } = useMemo(() => groupResults(picks.filter((p) => tier === "all" || p.tier === tier)), [picks, tier]);
  if (!state.ready) return <div className="empty-box">A carregar…</div>;
  if (!state.data) return <div className="empty-box">Não consegui ler o registo. Tenta outra vez daqui a uns minutos.</div>;
  const waiting = picks.filter((p) => p.won === undefined).length;
  return (
    <div className="public-results">
      <section aria-labelledby="results-total">
        <h2 id="results-total">Quanto acertámos</h2>
        <p className="muted-inline">
          Todas as escolhas mostradas em Prognósticos desde {new Date(state.data.desde).toLocaleDateString("pt-PT", { day: "numeric", month: "long", timeZone: "Europe/Lisbon" })}, certas e erradas, gravadas antes dos jogos.
          {waiting > 0 && ` ${waiting} ainda à espera do resultado.`}
        </p>
        <SeloRegisto />
        {byDay.length === 0 && tier === "all" ? (
          <div className="empty-box">Os primeiros resultados aparecem quando acabarem os jogos já gravados.</div>
        ) : (
          <>
            <ul className="hit-bars">{TIERS.map(({ id, name }) => <TierBar key={id} id={id} name={name} picks={picks.filter((p) => p.tier === id)} />)}</ul>
            <p className="fine-print">A barra é o que acertámos; o traço é o que as percentagens previam. Acertar muito não é o mesmo que ganhar dinheiro: conta a odd que a tua casa paga.</p>
          </>
        )}
      </section>
      {(byDay.length > 0 || tier !== "all") && (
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
                    <li key={`${p.tier}:${p.matchId}`}>
                      <span className={p.won ? "is-won" : "is-lost"}>{p.won ? <Check size={16} aria-label="Certa" /> : <X size={16} aria-label="Errada" />}</span>
                      <span><strong>{p.title}</strong><small>{p.match}, {p.score}. Dávamos {pct(p.probability)}%</small></span>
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
    </div>
  );
}
