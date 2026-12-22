import { useEffect, useState } from "react";
import { fetchEvidenceSummary } from "../lib/dados-client";
import type { AgentScore, EvidenceSummary } from "../lib/evidence";

const percent = (value: number, digits = 0) => `${(value * 100).toFixed(digits).replace(".", ",")}%`;
const signed = (value: number, digits = 1) => `${value > 0 ? "+" : ""}${value.toFixed(digits).replace(".", ",")}`;
const SHOWN = 15;
const ORDER: Record<AgentScore["veredito"], number> = { ajuda: 0, "em avaliação": 1, ensaio: 2, "repete o favorito": 3, retirado: 4 };

/** O que foi gravado antes dos jogos e o que aconteceu, sem poder ser alterado depois. */
export function ProofPanel() {
  const [state, setState] = useState<{ ready: boolean; data: EvidenceSummary | null }>({ ready: false, data: null });
  const [all, setAll] = useState(false);
  useEffect(() => {
    let active = true;
    void fetchEvidenceSummary().then((data) => { if (active) setState({ ready: true, data }); });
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
          <p className="fine-print">
            No erro, menos é melhor. {p.n < 300 && `Com ${p.n} jogos a sorte ainda pesa muito: espera por 300 ou mais antes de tirar conclusões.`}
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
                <thead><tr><th>Agente</th><th>Votos</th><th>Acertos a mais por 100</th><th>Odd a favor até ao fecho</th><th>Situação</th></tr></thead>
                <tbody>
                  {(all ? agents : agents.slice(0, SHOWN)).map((a) => (
                    <tr key={a.id}>
                      <td>{a.nome ?? a.id}</td>
                      <td>{a.votos}</td>
                      <td>{signed(a.ganho)} (±{a.margem.toFixed(1).replace(".", ",")})</td>
                      <td>{a.fecho === null ? "Sem odds" : `${signed(a.fecho)}%`}</td>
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
