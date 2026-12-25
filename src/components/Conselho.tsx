import { useEffect, useState } from "react";
import { decisions, EXPERTS, GROUPS, opinionsOf, type CouncilFile } from "../lib/conselho";
import { fetchCouncil, fetchMarket, type MarketSummary } from "../lib/dados-client";
import type { MatchView } from "../lib/football";

const one = (value: number) => Math.abs(value).toFixed(1).replace(".", ",");
const useCouncil = () => {
  const [file, setFile] = useState<CouncilFile | null>(null);
  useEffect(() => {
    let active = true;
    void fetchCouncil().then((value) => { if (active) setFile(value); });
    return () => { active = false; };
  }, []);
  return file;
};

/** O que as odds dos jogos anteriores dizem das duas equipas. */
function PastOdds({ match }: { match: MatchView }) {
  const view = match.mercado;
  if (!view) return null;
  const even = Math.abs(view.gap) < 0.05, seen = Math.min(...view.jogos), goals = Math.abs(view.total) < 0.05 ? "" : ` Também esperavam ${view.total > 0 ? "mais" : "menos"} golos (${one(view.total)}).`;
  return (
    <section className="council" aria-labelledby={`past-odds-${match.id}`}>
      <h3 id={`past-odds-${match.id}`}>O que as casas viram nos jogos anteriores</h3>
      <p>
        {even ? "As casas avaliaram estas equipas como o nosso modelo." : <>As casas deram mais valor a <b>{view.gap > 0 ? match.home : match.away}</b> do que o nosso modelo: {one(view.gap)} golos de diferença.</>}{goals}
      </p>
      <p className="fine-print">
        {seen === 1 ? "Uma das equipas só tem um jogo com odds conhecidas." : `Cada equipa tem pelo menos ${seen} jogos com odds conhecidas.`}{" "}
        {match.odds ? "Este jogo já tem odds próprias, e são essas que contam na previsão." : "Este jogo ainda não tem odds, por isso a previsão junta esta diferença."}
      </p>
    </section>
  );
}

/** O que as odds passadas e cada especialista dizem deste jogo. */
export function MatchCouncil({ match }: { match: MatchView }) {
  return <><PastOdds match={match} /><Experts match={match} /></>;
}
function Experts({ match }: { match: MatchView }) {
  if (!match.council) return null;
  const list = opinionsOf(match.council), force = list.filter((x) => x.tipo === "forca"), goals = list.filter((x) => x.tipo === "golos");
  const home = force.filter((x) => x.golos > 0.15).length, away = force.filter((x) => x.golos < -0.15).length, scale = Math.max(1, ...force.map((x) => Math.abs(x.golos)));
  const mean = goals.length ? goals.reduce((s, x) => s + x.golos, 0) / goals.length : null;
  return (
    <section className="council" aria-labelledby={`council-${match.id}`}>
      <h3 id={`council-${match.id}`}>O que dizem os especialistas</h3>
      <p>
        {home > away ? <><b>{home} em {force.length}</b> veem vantagem de {match.home}.</> : away > home ? <><b>{away} em {force.length}</b> veem vantagem de {match.away}.</> : "Estão divididos quanto ao mais forte."}
        {mean !== null && ` Em média esperam ${one(mean)} golos no jogo.`}
      </p>
      <div className="council-head" aria-hidden="true"><span>{match.home}</span><span>{match.away}</span></div>
      <ul className="council-list">
        {force.map((x) => (
          <li key={x.id}>
            <span><b>{x.nome}</b><small>{x.ve}</small></span>
            <span className="council-bar" role="img" aria-label={Math.abs(x.golos) < 0.05 ? "equilíbrio" : `${one(x.golos)} golos a favor de ${x.golos > 0 ? match.home : match.away}`}>
              <i className={x.golos >= 0 ? "is-home" : "is-away"} style={{ width: `${(Math.abs(x.golos) / scale) * 50}%` }} />
            </span>
            <b className="council-value">{one(x.golos)}</b>
          </li>
        ))}
      </ul>
      {goals.length > 0 && <p className="muted-inline">Golos no jogo: {goals.map((x) => `${x.nome.toLowerCase()} ${one(x.golos)}`).join(", ")}.</p>}
      <p className="fine-print">
        Em golos de vantagem, já com o fator casa. {match.council.ativa ? "Neste tipo de campeonato, o conselho corrige a previsão, porque o teste mostrou que melhora." : "Neste tipo de campeonato, o conselho ainda está a aprender e não mexe na previsão."}
      </p>
    </section>
  );
}

const five = (value: number) => value.toFixed(4).replace(".", ",");
const dateOf = (iso: string) => new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "long", timeZone: "UTC" });

const MARKET_GROUPS = GROUPS.filter((g) => g.id !== "tacas") as Array<{ id: "campeonatos" | "novos"; nome: string }>;
/** Para o administrador: quanto as odds dos jogos anteriores melhoram a previsão dos que ainda não as têm. */
function MarketReport() {
  const [file, setFile] = useState<MarketSummary | null>(null);
  useEffect(() => {
    let active = true;
    void fetchMarket().then((value) => { if (active) setFile(value); });
    return () => { active = false; };
  }, []);
  if (!file) return null;
  return (
    <>
      <h4>Odds dos jogos anteriores</h4>
      <p className="muted-inline">
        Num jogo sem odds, a previsão junta o que as casas viram nos últimos jogos das duas equipas e o nosso modelo não. Já foram lidos {file.odds.toLocaleString("pt-PT")} jogos com odds. Num campeonato em que deixe de ajudar, sai sozinho.
      </p>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Provas</th><th>Situação</th><th>Jogos de teste</th><th>Erro sem elas</th><th>Erro com elas</th></tr></thead>
          <tbody>
            {MARKET_GROUPS.map(({ id, nome }) => {
              const t = file.grupos[id];
              return <tr key={id}><td>{nome}</td><td><span className={`verdict is-${t.ativa ? "ajuda" : "ensaio"}`}>{t.ativa ? "em uso" : "fora de uso"}</span></td><td>{t.jogos || "Faltam jogos"}</td><td>{t.jogos ? five(t.antes) : ""}</td><td>{t.jogos ? five(t.depois) : ""}</td></tr>;
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Para o administrador: o que o conselho aprendeu, quem está a ouvir e o que mudou sozinho. */
export function CouncilReport() {
  const file = useCouncil();
  if (!file) return null;
  const changes = decisions(file.diario);
  return (
    <div className="shot-table">
      <MarketReport />
      <h4>Conselho de especialistas</h4>
      <p className="muted-inline">
        {EXPERTS.length} especialistas reaprendem em cada recolha com todos os jogos acabados. O que aprendem só entra nas previsões onde o teste com jogos posteriores provar que melhora, e sai sozinho se deixar de o provar. Última aprendizagem a {new Date(file.em).toLocaleString("pt-PT", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" })}.
      </p>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Provas</th><th>Situação</th><th>Jogos estudados</th><th>Jogos de teste</th><th>Erro sem conselho</th><th>Erro com conselho</th></tr></thead>
          <tbody>
            {GROUPS.map(({ id, nome }) => {
              const g = file.grupos[id];
              return <tr key={id}><td>{nome}</td><td><span className={`verdict is-${g.ativa ? "ajuda" : "ensaio"}`}>{g.ativa ? "em uso" : "a aprender"}</span></td><td>{g.jogos}</td><td>{g.teste?.jogos ?? "Faltam jogos"}</td><td>{g.teste ? five(g.teste.antes) : ""}</td><td>{g.teste ? five(g.teste.depois) : ""}</td></tr>;
            })}
          </tbody>
        </table>
      </div>
      <h4>Quanto é ouvido cada especialista</h4>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Especialista</th><th>Olha para</th>{GROUPS.map(({ id, nome }) => <th key={id}>{nome}</th>)}</tr></thead>
          <tbody>
            {EXPERTS.map((x, i) => <tr key={x.id}><td>{x.nome}</td><td>{x.ve}</td>{GROUPS.map(({ id }) => { const e = file.grupos[id].especialistas[i]; return <td key={id}>{!e || e.b === 0 ? "Sem dados" : `${e.peso > 0 ? "+" : ""}${(e.peso * 100).toFixed(1).replace(".", ",")}%`}</td>; })}</tr>)}
          </tbody>
        </table>
      </div>
      <p className="fine-print">O resto do peso é do modelo base, que já inclui força, remates, cantos, as provas todas e as odds dos jogos anteriores. Um valor negativo quer dizer que o modelo já conta demais com esse sinal e o conselho desconta-o.</p>
      {changes.length > 0 && (
        <>
          <h4>O que mudou sozinho</h4>
          <ul>{changes.slice(0, 10).map((c) => <li key={`${c.dia}${c.grupo}`}>{dateOf(c.dia)}: o conselho {c.entrou ? "entrou em uso" : "saiu de uso"} em {GROUPS.find((g) => g.id === c.grupo)?.nome.toLowerCase()}.</li>)}</ul>
        </>
      )}
    </div>
  );
}
