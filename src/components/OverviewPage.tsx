import { useMemo } from "react";
import { Activity, ArrowRight, ArrowUpRight, BrainCircuit, Database, Gauge, RefreshCw, ShieldCheck, Target, Zap } from "lucide-react";
import { COMPETITIONS, type Board, type MatchView, type ValueRow } from "../lib/football";
import { buildDecisionScan } from "../lib/decision-engine";
import { MatchCard } from "./MatchCenter";
import type { Page, SlipPick } from "../types";

type Props = {
  board: Board | null;
  matches: MatchView[];
  opportunities: ValueRow[];
  highlightedTeams: Record<string, string>;
  loading: boolean;
  refreshing: boolean;
  statusLabel: string;
  slip: SlipPick[];
  togglePick: (pick: SlipPick) => void;
  refresh: () => void;
  setPage: (page: Page) => void;
};

export default function OverviewPage({
  board,
  matches,
  opportunities,
  highlightedTeams,
  loading,
  refreshing,
  statusLabel,
  slip,
  togglePick,
  refresh,
  setPage,
}: Props) {
  const liveCount = matches.filter((m) => m.phase === "in").length;
  const pricedCount = matches.filter((m) => Boolean(m.odds)).length;
  const scan = useMemo(
    () =>
      buildDecisionScan(matches, {
        feedStatus: board?.feedStatus,
        generatedAt: board?.generatedAt,
      }),
    [matches, board?.feedStatus, board?.generatedAt]
  );

  const featuredMatches = useMemo(() => {
    const live = matches.filter((m) => m.phase === "in");
    const preWithOdds = matches.filter((m) => m.phase === "pre" && m.odds);
    const rest = matches.filter((m) => m.phase !== "in" && !(m.phase === "pre" && m.odds));
    return [...live, ...preWithOdds, ...rest].slice(0, 4);
  }, [matches]);

  const lastUpdate = board?.generatedAt
    ? new Date(board.generatedAt).toLocaleTimeString("pt-PT", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  return (
    <div className="stack-lg">
      <section className="hero-banner">
        <div className="hero-main">
          <div className="kicker-text">
            Inteligência Desportiva · {new Date().toLocaleDateString("pt-PT", { weekday: "long", day: "2-digit", month: "long" })}
          </div>
          <h2>Decisões claras com base estatística verificável.</h2>
          <p>
            Acompanha jogos reais da ESPN, compara probabilidades independentes Poisson/Dixon–Coles com odds publicadas e audita cada previsão ao longo do tempo.
          </p>
          <div className="hero-actions">
            <button type="button" className="primary-btn" onClick={() => setPage("Jogos e mercados")}>
              Explorar jogos e mercados <ArrowRight size={16} />
            </button>
            <button type="button" className="secondary-btn" onClick={() => setPage("Scanner e simulador")}>
              Abrir scanner de valor <Target size={16} />
            </button>
          </div>
        </div>

        <div className="hero-summary">
          <div className="hero-summary-head">
            <span className="muted-label">Estado do feed</span>
            <button type="button" className="ghost-btn" onClick={refresh} disabled={refreshing}>
              <RefreshCw size={14} className={refreshing ? "spin" : ""} />
              {refreshing ? "A atualizar…" : "Atualizar"}
            </button>
          </div>
          <div className="hero-summary-stats">
            <div>
              <strong>{loading ? "—" : matches.length}</strong>
              <span>Jogos carregados</span>
            </div>
            <div>
              <strong>{loading ? "—" : liveCount}</strong>
              <span>Em direto</span>
            </div>
            <div>
              <strong>{loading ? "—" : scan.candidates.length}</strong>
              <span>Sinais elegíveis</span>
            </div>
          </div>
          <div className="hero-summary-meta">
            <span>{statusLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{COMPETITIONS.length} competições</span>
            <span aria-hidden="true">·</span>
            <span>Atualizado {lastUpdate}</span>
          </div>
        </div>
      </section>

      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Jogos no calendário</span>
            <Activity size={17} />
          </div>
          <strong>{loading ? "—" : matches.length}</strong>
          <small>{statusLabel}</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Em direto agora</span>
            <Zap size={17} />
          </div>
          <strong>{loading ? "—" : liveCount}</strong>
          <small>Sondagem live a cada 10s</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Com odds 1X2 publicadas</span>
            <Target size={17} />
          </div>
          <strong>{loading ? "—" : pricedCount}</strong>
          <small>Cotações reais da fonte</small>
        </div>
        <div className="kpi-card">
          <div className="kpi-head">
            <span>Sinais com edge positivo</span>
            <Gauge size={17} />
          </div>
          <strong>{opportunities.length}</strong>
          <small>{scan.candidates.length} passam filtro estrito</small>
        </div>
      </section>

      <div className="two-col-grid">
        <section className="panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">Prioridade do dia</span>
              <h3>Jogos em destaque</h3>
              <p>Encontros em direto e pré-jogo com odds disponíveis para análise imediata.</p>
            </div>
            <button type="button" className="link-btn" onClick={() => setPage("Jogos e mercados")}>
              Ver todos ({matches.length}) <ArrowRight size={15} />
            </button>
          </div>

          {loading && !featuredMatches.length ? (
            <div className="empty-box">A consultar os scoreboards públicos da ESPN…</div>
          ) : !featuredMatches.length ? (
            <div className="empty-box">Não há jogos disponíveis para a data selecionada.</div>
          ) : (
            <div className="match-list">
              {featuredMatches.map((m) => (
                <MatchCard
                  key={m.id}
                  match={m}
                  slip={slip}
                  togglePick={togglePick}
                  highlightedTeam={highlightedTeams[m.id]}
                />
              ))}
            </div>
          )}
        </section>

        <div className="stack-md">
          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Modelo vs Mercado</span>
                <h3>Melhores oportunidades</h3>
                <p>Seleções pré-jogo com odd superior a 1,40 e vantagem matemática positiva.</p>
              </div>
              <button type="button" className="link-btn" onClick={() => setPage("Scanner e simulador")}>
                Abrir scanner <ArrowUpRight size={15} />
              </button>
            </div>

            {scan.candidates.length > 0 ? (
              <div className="signal-list">
                {scan.candidates.slice(0, 5).map((item) => (
                  <div className="signal-row" key={item.matchId}>
                    <div className="signal-main">
                      <strong>{item.match}</strong>
                      <span>
                        {item.league} · {item.selection} ({item.market})
                      </span>
                    </div>
                    <div className="signal-nums">
                      <b className="text-positive">+{(item.edge * 100).toFixed(1)}% edge</b>
                      <span>
                        Prob. {(item.probability * 100).toFixed(1)}% · Odd {item.odds.toFixed(2)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : opportunities.length > 0 ? (
              <div className="signal-list">
                {opportunities.slice(0, 4).map((row) => (
                  <div className="signal-row" key={row.match + row.market}>
                    <div className="signal-main">
                      <strong>{row.match}</strong>
                      <span>
                        {row.league} · {row.market}
                      </span>
                    </div>
                    <div className="signal-nums">
                      <b className="text-positive">{row.edge}</b>
                      <span>
                        Modelo {row.prob} · Odd {row.odds}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-box">
                Sem sinais calculáveis neste momento: a fonte não publicou odds 1X2 suficientes ou nenhum encontro atingiu edge positivo.
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">Transparência do modelo</span>
                <h3>Como funciona a análise</h3>
              </div>
              <button type="button" className="link-btn" onClick={() => setPage("Modelos e auditoria")}>
                Ver auditoria <BrainCircuit size={15} />
              </button>
            </div>

            <ol className="step-list">
              <li>
                <strong>01. Dados observados sem preenchimento artificial</strong>
                <p>Resultados, estatísticas e odds aparecem apenas quando publicados pela fonte oficial.</p>
              </li>
              <li>
                <strong>02. Distribuição Poisson / Dixon–Coles</strong>
                <p>Calcula forças ofensivas e defensivas com histórico local validado ou forma recente.</p>
              </li>
              <li>
                <strong>03. Validação contínua e calibração</strong>
                <p>Todas as previsões pré-jogo são guardadas localmente para medir Brier Score, Log Loss e ROI.</p>
              </li>
            </ol>

            <div className="notice-box">
              <ShieldCheck size={16} />
              <span>As probabilidades são estimativas estatísticas para apoio à análise e não constituem aconselhamento de apostas.</span>
            </div>
          </section>
        </div>
      </div>

      {board && board.failedLeagues.length > 0 && (
        <div className="notice-box">
          <Database size={16} />
          <span>
            Feed parcial: {board.failedLeagues.length} competições não responderam nesta consulta ({board.failedLeagues.slice(0, 5).join(", ")}
            {board.failedLeagues.length > 5 ? "…" : ""}).
          </span>
        </div>
      )}
    </div>
  );
}
