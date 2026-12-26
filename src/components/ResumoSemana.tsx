import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { loadBetLedger } from "../lib/bet-ledger";
import { fetchPublicPicks, fetchSportPicks } from "../lib/dados-client";
import { missReason, READING, weekReport, type GroupLine } from "../lib/resumo-semanal";
import { SPORT_NAME } from "../lib/sport-names";
import type { SavedPick } from "../lib/day-picks";
import Anel from "./Anel";
import SportIcon from "./SportIcon";

const SEEN = "marb0ro-resumo-visto";
const pct = (v: number) => `${Math.round(v * 100)}%`, day = (iso: string) => `${Number(iso.slice(8))}/${Number(iso.slice(5, 7))}`;
const lisbon = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });
const against = (g: GroupLine) => `${g.certas} em ${g.total}, esperavam-se ${Math.round(g.previsto)}`;
const euro = (v: number) => `${Math.abs(v).toFixed(2).replace(".", ",")} €`;

/** `aviso`: cartão curto na página Hoje, à segunda e à terça, até se fechar. */
export default function ResumoSemana({ aviso = false, onSeeAll }: { aviso?: boolean; onSeeAll?: () => void }) {
  const [picks, setPicks] = useState<SavedPick[] | null>(null), today = lisbon();
  const [closed, setClosed] = useState(() => { try { return window.localStorage.getItem(SEEN) ?? ""; } catch { return ""; } });
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay(), shown = !aviso || weekday === 1 || weekday === 2;
  useEffect(() => { if (!shown) return; let active = true; void Promise.all([fetchPublicPicks(), fetchSportPicks()]).then(([a, b]) => { if (active) setPicks([...(a?.escolhas ?? []), ...(b?.escolhas ?? [])]); }); return () => { active = false; }; }, [shown]);
  const report = useMemo(() => (picks ? weekReport(picks, today) : null), [picks, today]);
  const own = useMemo(() => {
    if (!report) return null;
    const list = loadBetLedger(window.localStorage).filter((b) => (b.status === "won" || b.status === "lost") && (b.settledAt ?? b.kickoff).slice(0, 10) >= report.de && (b.settledAt ?? b.kickoff).slice(0, 10) <= report.ate);
    return list.length ? { total: list.length, won: list.filter((b) => b.status === "won").length, profit: list.reduce((s, b) => s + (b.status === "won" ? b.stake * (b.odds - 1) : -b.stake), 0) } : null;
  }, [report]);
  // À terça ainda é o mesmo resumo de segunda.
  const mark = new Date(Date.parse(`${today}T12:00:00Z`) - ((weekday + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
  if (!shown || !report || (aviso && closed === mark)) return null;
  const close = () => { try { window.localStorage.setItem(SEEN, mark); } catch { /* sem espaço */ } setClosed(mark); };
  return (
    <section className="semana" aria-labelledby="semana-titulo">
      <header>
        <Anel value={report.certas / report.total} size={74} tone="aberta" />
        <div><h2 id="semana-titulo">Os últimos 7 dias</h2><p>{day(report.de)} a {day(report.ate)}: {report.certas} certas em {report.total}. Estavam previstas {Math.round(report.previsto)}.</p></div>
        {aviso && <button type="button" className="icon-ghost-btn" onClick={close} aria-label="Fechar resumo"><X size={18} /></button>}
      </header>
      <p>{READING[report.leitura]}{report.antes && ` Nos 7 dias anteriores foram ${report.antes.certas} em ${report.antes.total}.`}</p>
      {aviso ? <button type="button" className="secondary-btn" onClick={onSeeAll}>Ver porquê</button> : <>
        <div className="semana-lados">
          <div><h3>O que correu bem</h3><p>{report.melhor ? <><b>{report.melhor.nome}</b>: {against(report.melhor)}.</> : "Nenhum tipo de aposta ficou acima do previsto."}</p></div>
          <div><h3>O que falhou</h3><p>{report.pior ? <><b>{report.pior.nome}</b>: {against(report.pior)}.</> : "Nenhum tipo de aposta ficou claramente abaixo do previsto."}{report.porPouco > 0 && ` ${report.porPouco === 1 ? "Uma falhou" : `${report.porPouco} falharam`} por um só golo, ponto ou set.`}</p></div>
        </div>
        {report.porDesporto.length > 1 && <ul className="semana-desportos">{report.porDesporto.map((s) => <li key={s.sport}><SportIcon sport={s.sport} size={18} /> {s.sport === "football" ? "Futebol" : SPORT_NAME[s.sport]} <b>{s.certas} em {s.total}</b></li>)}</ul>}
        {own && <p>As apostas que registaste: {own.won} certas em {own.total}, {own.profit >= 0 ? "ganhaste" : "perdeste"} {euro(own.profit)}.</p>}
        {report.falhas.length > 0 && (
          <details><summary>Porque falharam as {report.falhas.length === 1 ? "que falharam" : `${report.falhas.length} erradas`}</summary>
            <ul className="semana-falhas">{report.falhas.slice(0, 12).map((f) => <li key={`${f.pick.matchId}|${f.pick.tier}|${f.pick.market}`}><strong>{f.pick.title}</strong> <small>{f.pick.match}, {f.pick.score}. Dávamos {pct(f.pick.probability)}.</small><span>{missReason(f)}</span></li>)}</ul>
          </details>
        )}
      </>}
    </section>
  );
}
