import { REVIEW_MIN } from "../lib/evolucao";
import { useEffect, useState } from "react";
import { fetchEvidenceSummary, fetchLearning } from "../lib/dados-client";
import { CouncilReport } from "./Conselho";
import { QualityReport } from "./QualityReport";
import { SeloRegisto } from "./SeloRegisto";
import type { Learning } from "../lib/learning";
import type { AgentScore, EvidenceSummary } from "../lib/evidence";

const percent = (value: number, digits = 0) => `${(value * 100).toFixed(digits).replace(".", ",")}%`;
const signed = (value: number, digits = 1) => `${value > 0 ? "+" : ""}${value.toFixed(digits).replace(".", ",")}`;
const SHOWN = 15;
const ORDER: Record<AgentScore["veredito"], number> = { ajuda: 0, "em avaliação": 1, ensaio: 2, "repete o favorito": 3, retirado: 4 };

const decimal = (value: number, digits: number) => value.toFixed(digits).replace(".", ",");
/** "study|Casa Remates Enq. Over 3,5" lê-se "Casa: mais de 3,5 remates à baliza". */
const marketName = (key: string) => {
  const market = key.replace(/^(study|core)\|/, "");
  const line = /^(Casa|Fora)?\s*(Cantos|Cartões|Remates Enq\.)?\s*(Over|Under)\s+([\d,]+)$/i.exec(market);
  if (line) {
    const what = { cantos: "cantos", "cartões": "cartões", "remates enq.": "remates à baliza" }[(line[2] ?? "").toLowerCase()] ?? "golos";
    const text = `${/over/i.test(line[3]) ? "mais" : "menos"} de ${line[4]} ${what}`;
    return line[1] ? `${line[1]}: ${text}` : text[0].toUpperCase() + text.slice(1);
  }
  const handicap = /^(Casa|Fora) ([+-]?[\d.]+) \((AH|DNB)\)$/.exec(market);
  if (handicap) return handicap[3] === "DNB" ? `${handicap[1]} vence, empate devolve` : `${handicap[1]} com handicap ${handicap[2].replace(".0", "")}`;
  return ({ "BTTS — Sim": "Ambas marcam", "BTTS — Não": "Não marcam as duas", "1": "Vitória da casa", "2": "Vitória de fora" } as Record<string, string>)[market] ?? market;
};

/** O que os agentes já aprenderam com jogos terminados. */
function LearningSection({ data }: { data: Learning }) {
  const lessons = Object.entries(data.mercados).sort((a, b) => Number(b[1].ativa) - Number(a[1].ativa) || b[1].casos - a[1].casos).slice(0, 12);
  const active = Object.values(data.mercados).filter((m) => m.ativa).length;
  return (
    <div className="shot-table">
      <h4>O que os agentes aprenderam</h4>
      <p className="muted-inline">
        {data.jogos === 0
          ? "A aprendizagem está ligada e começa com o primeiro jogo gravado que terminar."
          : `Aprenderam com ${data.jogos} ${data.jogos === 1 ? "jogo" : "jogos"}. ${active === 0 ? "Ainda nenhuma correção provou melhorar a previsão." : `${active} ${active === 1 ? "correção em uso" : "correções em uso"}.`}`}
        {" "}Uma correção só entra em uso com 60 casos e se tiver melhorado previsões de jogos que ainda não conhecia.
      </p>
      {data.revisao && Object.keys(data.revisao).length > 0 && (
        <div className="table-scroll">
          <table className="lesson-table">
            <caption>Escolhas mostradas: a correção só entra com {REVIEW_MIN} resultados na categoria</caption>
            <thead><tr><th>Categoria</th><th>Situação</th><th>Prometido</th><th>Aconteceu</th><th>Casos</th></tr></thead>
            <tbody>{Object.entries(data.revisao).map(([key, m]) => { const [part, tier] = key.split("|"); return <tr key={key}><td>{part === "futebol" ? "Futebol" : "Outras modalidades"}, {tier}</td><td>{m.ativa ? "em uso" : m.casos < REVIEW_MIN ? `faltam ${REVIEW_MIN - m.casos}` : "sem desvio provado"}</td><td>{percent(m.previsto)}</td><td>{percent(m.real)}</td><td>{m.casos}</td></tr>; })}</tbody>
          </table>
        </div>
      )}
      {lessons.length > 0 && (
        <div className="table-scroll">
          <table className="lesson-table">
            <thead><tr><th>Mercado</th><th>Situação</th><th>Previsto</th><th>Aconteceu</th><th>Casos</th></tr></thead>
            <tbody>
              {lessons.map(([key, m]) => (
                <tr key={key}><td>{marketName(key)}</td><td>{m.ativa ? "em uso" : "a aprender"}</td><td>{percent(m.previsto)}</td><td>{percent(m.real)}</td><td>{m.casos}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data.semanas.length > 1 && (
        <div className="table-scroll">
        <table className="lesson-table">
          <thead><tr><th>Semana de</th><th>Jogos</th><th>Erro</th><th>Erro das odds</th></tr></thead>
          <tbody>
            {data.semanas.map((w) => (
              <tr key={w.inicio}><td>{w.inicio.slice(8, 10)}/{w.inicio.slice(5, 7)}</td><td>{w.jogos}</td><td>{decimal(w.erro, 3)}</td><td>{w.erroFecho === null ? "Sem odds" : decimal(w.erroFecho, 3)}</td></tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}

/** O que foi gravado antes dos jogos e o que aconteceu, sem poder ser alterado depois. */
export function ProofPanel() {
  const [state, setState] = useState<{ ready: boolean; data: EvidenceSummary | null }>({ ready: false, data: null });
  const [learning, setLearning] = useState<Learning | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let active = true;
    void fetchEvidenceSummary().then((data) => { if (active) setState({ ready: true, data }); });
    void fetchLearning().then((value) => { if (active) setLearning(value); });
    return () => { active = false; };
  }, []);
  const data = state.data;
  if (!data) {
    return (
      <section className="proof">
        <h3>Prova dos prognósticos</h3>
        <div className="empty-box">{state.ready ? "A recolha automática ainda não publicou dados. Volta a ver daqui a umas horas." : "A carregar…"}</div>
      </section>
    );
  }
  const p = data.previsao;
  const agents = [...data.agentes].sort((a, b) => ORDER[a.veredito] - ORDER[b.veredito] || b.votos - a.votos);
  return (
    <section className="proof">
      <h3>Prova dos prognósticos</h3>
      <p className="muted-inline">
        Cada prognóstico é gravado antes do jogo e já não muda. {data.registados} gravados em {data.ligas} competições, {data.terminados} com resultado.
        {" "}Atualizado a {new Date(data.em).toLocaleString("pt-PT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" })}.
      </p>
      <SeloRegisto />
      <CouncilReport />
      <QualityReport />
      {learning && <LearningSection data={learning} />}
      {!p ? (
        <div className="empty-box">Ainda nenhum dos jogos gravados terminou. Os primeiros resultados aparecem depois da próxima recolha.</div>
      ) : (
        <>
          <dl className="coupon-facts">
            <div><dt>Favorito ganhou</dt><dd>{percent(p.favorito)}</dd></div>
            <div><dt>Estava previsto</dt><dd>{percent(p.favoritoPrevisto)}</dd></div>
            {data.semana && <div><dt>Últimos 7 dias</dt><dd>{percent(data.semana.favorito)} em {data.semana.n}</dd></div>}
            <div><dt>Erro da previsão</dt><dd>{p.perda.toFixed(3).replace(".", ",")}</dd></div>
            {p.perdaFecho !== null && <div><dt>Erro da odd de fecho</dt><dd>{p.perdaFecho.toFixed(3).replace(".", ",")}</dd></div>}
            <div><dt>Erro do nosso modelo sozinho</dt><dd>{p.perdaModelo.toFixed(3).replace(".", ",")}</dd></div>
          </dl>
          {p.rps !== undefined && (
            <p className="muted-inline">
              RPS {decimal(p.rps, 4)}{p.rpsFecho != null && `, contra ${decimal(p.rpsFecho, 4)} da odd de fecho`}.
              {p.contraFecho && ` Diferença de erro para a odd de fecho: ${signed(p.contraFecho.diferenca, 4)}, entre ${signed(p.contraFecho.de, 4)} e ${signed(p.contraFecho.a, 4)} com 95% de confiança. ${p.contraFecho.a < 0 ? "A nossa previsão foi melhor." : p.contraFecho.de > 0 ? "A odd de fecho foi melhor." : "Ainda não se distingue da sorte."}`}
            </p>
          )}
          <p className="fine-print">
            No erro e no RPS, menos é melhor. {p.n < 300 && `Com ${p.n} jogos a sorte ainda pesa muito: espera por 300 ou mais antes de tirar conclusões.`}
          </p>
          {data.calibracao.length > 0 && (
            <div className="shot-table">
              <h4>Mercados de golos: previsto e real</h4>
              <table>
                <thead><tr><th>Probabilidade dada</th><th>Casos</th><th>Previsto</th><th>Aconteceu</th></tr></thead>
                <tbody>
                  {data.calibracao.map((b) => (
                    <tr key={b.de}><td>{percent(b.de)} ou mais</td><td>{b.n}</td><td>{percent(b.previsto, 1)}</td><td>{percent(b.real, 1)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.aoVivo.length > 0 && (
            <div className="shot-table">
              <h4>Modelo ao vivo: golos que ainda faltavam por jogo</h4>
              <table>
                <thead><tr><th>Minuto</th><th>Jogos</th><th>Previsto</th><th>Real</th></tr></thead>
                <tbody>
                  {data.aoVivo.map((r) => (
                    <tr key={r.minuto}><td>{r.minuto}'</td><td>{r.n}</td><td>{r.previsto.toFixed(2).replace(".", ",")}</td><td>{r.real.toFixed(2).replace(".", ",")}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="shot-table">
            <h4>Quanto vale cada agente</h4>
            <p className="muted-inline">
              Até 200 votos está em ensaio. Depois, só "ajuda" quem acerta claramente mais do que as odds já previam. Com 500 votos sem o conseguir, deixa de votar.
            </p>
            <div className="table-scroll">
              <table>
                <thead><tr><th>Agente</th><th>Votos</th><th>Acertos a mais por 100</th><th>Odd a favor até ao fecho</th><th>Peso no voto</th><th>Situação</th></tr></thead>
                <tbody>
                  {(all ? agents : agents.slice(0, SHOWN)).map((a) => (
                    <tr key={a.id}>
                      <td>{a.nome ?? a.id}</td>
                      <td>{a.votos}</td>
                      <td>{signed(a.ganho)} (±{a.margem.toFixed(1).replace(".", ",")})</td>
                      <td>{a.fecho === null ? "Sem odds" : `${signed(a.fecho)}%`}</td>
                      <td>{decimal(learning?.agentes[a.id]?.peso ?? 1, 2)}</td>
                      <td><span className={`verdict is-${a.veredito.split(" ")[0]}`}>{a.veredito}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {agents.length > SHOWN && (
              <button type="button" className="link-btn" onClick={() => setAll((v) => !v)}>{all ? "Mostrar menos" : `Ver os ${agents.length} agentes`}</button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
