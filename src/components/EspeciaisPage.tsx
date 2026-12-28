import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { fetchSpecials } from "../lib/dados-client";
import { dayOf } from "../lib/day-picks";
import { isOpenSpecial, SOURCE_NAME, type SpecialFile, type SpecialPick, type SpecialSource } from "../lib/especiais";
import { lisbonTime } from "../lib/hora";
import type { SlipPick } from "../types";
import { useBank } from "./Banca";
import Escolha from "./Escolha";
import { TeamCrest } from "./MatchInsights";

const SOURCES = Object.keys(SOURCE_NAME) as SpecialSource[], idOf = (p: SpecialPick) => `${p.matchId}:esp:${p.market}`;
const SPORT: Record<SpecialSource, SlipPick["sport"]> = { equipas: "football", futebol: "football", nba: "basketball", nhl: "hockey", nfl: "american-football" };
/** Cantos, remates e números dos jogadores: o que há por jogar e o que já se decidiu. */
export default function EspeciaisPage({ head, slip, togglePick }: { head: ReactNode; slip: SlipPick[]; togglePick: (pick: SlipPick) => void }) {
  const [file, setFile] = useState<SpecialFile | null | undefined>(undefined), bank = useBank();
  useEffect(() => { let on = true; void fetchSpecials().then((f) => { if (on) setFile(f); }); return () => { on = false; }; }, []);
  const { next, wait, done } = useMemo(() => {
    const all = file?.escolhas ?? [], now = Date.now(), early = (a: SpecialPick, b: SpecialPick) => Date.parse(a.kickoff) - Date.parse(b.kickoff);
    return { next: all.filter((p) => isOpenSpecial(p) && Date.parse(p.kickoff) > now).sort(early), wait: all.filter((p) => isOpenSpecial(p) && Date.parse(p.kickoff) <= now).sort(early), done: all.filter((p) => p.won !== undefined).sort((a, b) => early(b, a)) };
  }, [file]);
  const game = (p: SpecialPick) => { const [home = "", away = ""] = p.match.split(" – "); return <>{p.logos && <><TeamCrest name={home} logo={p.logos[0]} size={20} /><TeamCrest name={away} logo={p.logos[1]} size={20} /></>}<span>{p.match}</span></>; };
  const today = dayOf(new Date().toISOString()), won = done.filter((p) => p.won).length, hope = done.reduce((s, p) => s + p.probability, 0);
  return (
    <div className="day-picks especiais">
      {head}
      <p className="muted-inline">Cantos, remates e números dos jogadores. Só saem tipos que cumpriram o prometido em jogos já acabados. Se o jogador não entrar, a aposta não conta.</p>
      {(file?.escolhas ?? []).some((p) => p.fonte === "nfl") && <p className="fine-print">Números da NFL: <a href="https://github.com/nflverse/nflverse-data" target="_blank" rel="noopener">nflverse</a>, CC BY 4.0.</p>}
      {file === undefined ? <div className="empty-box">A carregar…</div> : next.length === 0 && <div className="empty-box">{file === null ? "Não consegui ler estas apostas. Tenta outra vez daqui a uns minutos." : "Agora não há nenhuma por jogar. As próximas aparecem no dia dos jogos."}</div>}
      <div className="especiais-lista">{SOURCES.map((source) => { const list = next.filter((p) => p.fonte === source); return list.length ? (
        <section key={source} className="day-tier is-chosen day-long" aria-labelledby={`esp-${source}`}>
          <header><h2 id={`esp-${source}`}>{SOURCE_NAME[source]}</h2></header>
          <ul>{list.map((p) => { const id = idOf(p), active = slip.some((s) => s.id === id); return (
            <Escolha key={id} jogo={game(p)} quando={<time dateTime={p.kickoff}>{dayOf(p.kickoff) === today ? "" : "amanhã, "}{lisbonTime(p.kickoff)}</time>} titulo={p.title} probability={p.probability} odds={p.odds} casa={false} active={active} bank={bank} parecidas={null}
              label={`${active ? "Remover do boletim" : "Juntar ao boletim"}: ${p.title}, ${p.match}`}
              onToggle={() => togglePick({ id, matchId: p.matchId, match: p.match.replace(" – ", " vs "), league: p.liga, market: p.market, selection: p.title, odds: p.odds, oddsSource: "fair", probability: p.probability, sport: SPORT[p.fonte], kickoff: p.kickoff })}>
              <p>{p.porque}</p>
            </Escolha>); })}</ul>
        </section>) : null; })}</div>
      {wait.length > 0 && <p className="muted-inline">{wait.length === 1 ? "1 aposta à espera" : `${wait.length} apostas à espera`} dos números finais do jogo.</p>}
      {done.length > 0 && <section className="apostas-dia"><div className="results-head"><div><h2>Já decididas</h2><p>{won} {won === 1 ? "certa" : "certas"} em {done.length}. Contávamos com {Math.round(hope)}.</p></div></div>
        <ul className="day-results">{done.slice(0, 24).map((p) => <li key={idOf(p)} className="especial-feita"><span className={p.won ? "is-won" : "is-lost"}>{p.won ? <Check size={18} aria-label="Certa" /> : <X size={18} aria-label="Errada" />}</span><span><b>{p.title}</b><small>{p.match}</small></span><strong>{p.fez}</strong></li>)}</ul></section>}
    </div>
  );
}
