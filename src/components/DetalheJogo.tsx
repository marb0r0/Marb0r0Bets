import { LiveCredit } from "./LiveCredit";
import { OPEN_LEAGUE_IDS, OPEN_SOURCE } from "../lib/open-leagues";
import { isAdmin } from "../lib/role";
import { AgentVotes } from "./AgentVotes";
import { fetchTeamProfiles } from "../lib/dados-client";
import { lineupSurprise, type TeamProfile } from "../lib/team-profile";
import { LastGames, PressureView, useMatchPressure } from "./MatchInsights";
import { timelineLinePt } from "../lib/timeline-text";
import { useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, ShieldCheck } from "lucide-react";
import { type LineupPlayer, type MatchDetail, type MatchTimelineEvent, type MatchTimelineEventType, type MatchView, type TeamLineup } from "../lib/football";
import { runMatchAgents, type LiveMatchAgentReport, type MatchAgentContext, type MatchAgentReport } from "../lib/agent-engine";
import { matchCautions } from "../lib/cuidados";
import { percentText } from "../lib/percentagem";
import { MatchActions } from "./MatchActions";
import { type AgentLearningState } from "../lib/agent-learning";
import { loadHistoricalResults } from "../lib/historical-ledger";
import { buildMatchPropsForecast, loadMatchScorerAndTeamEvidence, type MatchScorerAndTeamEvidence, type PropCategorySection, type PropLineMarket } from "../lib/props-markets";
import LiveValueCalculator from "./LiveValueCalculator";
import BetclicOddsBox from "./BetclicOddsBox";
import BetTiersPanel from "./BetTiersPanel";
import { findBestEligiblePick, pct, type SlipPick } from "../types";

const MARKET_GROUPS = [
  "Resultado",
  "Dupla hipótese",
  "Total de golos",
  "Ambas marcam",
  "Golos por equipa",
  "Baliza inviolada",
  "Vence a zero",
  "Handicap europeu",
  "Intervalo de golos",
] as const;

const EVENT_TYPE_LABEL: Record<MatchTimelineEventType, string> = {
  goal: "GOLO",
  "yellow-card": "AMARELO",
  "red-card": "VERMELHO",
  substitution: "SUBST.",
  var: "VAR",
  info: "LANCE",
};

function renderPlayerBadges(p: LineupPlayer) {
  const markers: Array<{ label: string; cls: string }> = [];
  if (p.goals > 0) markers.push({ label: p.goals > 1 ? `${p.goals}G` : "Golo", cls: "is-goal" });
  if (p.yellowCard) markers.push({ label: "Amarelo", cls: "is-yellow" });
  if (p.redCard) markers.push({ label: "Vermelho", cls: "is-red" });
  if (p.subbedOut) markers.push({ label: "Saiu", cls: "is-sub" });
  if (p.subbedIn) markers.push({ label: "Entrou", cls: "is-subin" });
  return markers;
}

function LineupColumn({ lineup, fallbackName }: { lineup: TeamLineup | null; fallbackName: string }) {
  if (!lineup) {
    return (
      <div className="lineup-team-col">
        <div className="lineup-team-head">
          <strong>{fallbackName}</strong>
          <span className="muted-inline">Sem 11 publicado</span>
        </div>
        <div className="empty-box">
          A ESPN ainda não disponibilizou o onze oficial para esta equipa.
        </div>
      </div>
    );
  }
  return (
    <div className="lineup-team-col">
      <div className="lineup-team-head">
        <strong>{lineup.team}</strong>
        <span className="lineup-formation mono-num">
          {lineup.formation ? `Tática ${lineup.formation}` : `${lineup.starters.length} titulares`}
        </span>
      </div>
      {lineup.starters.length > 0 ? (
        <div className="lineup-players-list">
          {lineup.starters.map((p) => {
            const badges = renderPlayerBadges(p);
            return (
              <div className="lineup-player-row" key={`st-${p.id}-${p.name}`}>
                <span className="lineup-jersey mono-num">{p.jersey || "—"}</span>
                <span className="lineup-name">{p.name}</span>
                {p.position && <span className="lineup-pos">{p.position}</span>}
                {badges.length > 0 && (
                  <span className="lineup-markers">
                    {badges.map((b, i) => (
                      <span key={i} className={`live-event-badge ${b.cls}`}>
                        {b.label}
                      </span>
                    ))}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="muted-inline">Titulares por confirmar.</div>
      )}

      {lineup.substitutes.length > 0 && (
        <div className="lineup-bench">
          <span className="lineup-bench-label">Suplentes ({lineup.substitutes.length})</span>
          <div className="lineup-players-list compact">
            {lineup.substitutes.map((p) => {
              const badges = renderPlayerBadges(p);
              return (
                <div className="lineup-player-row" key={`sub-${p.id}-${p.name}`}>
                  <span className="lineup-jersey mono-num">{p.jersey || "—"}</span>
                  <span className="lineup-name">{p.name}</span>
                  {p.position && <span className="lineup-pos">{p.position}</span>}
                  {badges.length > 0 && (
                    <span className="lineup-markers">
                      {badges.map((b, i) => (
                        <span key={i} className={`live-event-badge ${b.cls}`}>
                          {b.label}
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

type Props = {
  match: MatchView; slip: SlipPick[]; togglePick: (pick: SlipPick) => void; context: MatchAgentContext | null; learningState: AgentLearningState | null; precomputedReport: MatchAgentReport | null;
  activeDetail: MatchDetail | null; loadingDetail: boolean; pressureState: ReturnType<typeof useMatchPressure>; hasPressure: boolean;
  liveReport: LiveMatchAgentReport | null; livePaused: boolean; reliable: boolean; onInspectMatch?: (matchId: string) => void;
};
/** O que aparece ao abrir o cartão de um jogo. Só se carrega nessa altura. */
export default function DetalheJogo({ match: m, slip, togglePick, context, learningState, precomputedReport, activeDetail, loadingDetail, pressureState, hasPressure, liveReport, livePaused, reliable, onInspectMatch }: Props) {
  const [detailTab, setDetailTab] = useState<"form" | "pressure" | "live-agents" | "markets" | "stats" | "timeline" | "lineups">(
    m.phase === "pre" ? "form" : hasPressure ? "pressure" : "stats"
  );
  const lastPhaseRef = useRef(m.phase);
  useEffect(() => {
    // O jogo começou com o cartão montado: o separador inicial passa a ser o do jogo.
    if (lastPhaseRef.current === "pre" && m.phase === "in") setDetailTab(hasPressure ? "pressure" : "stats");
    lastPhaseRef.current = m.phase;
  }, [m.phase]);
  const [propEvidence, setPropEvidence] = useState<MatchScorerAndTeamEvidence | null>(null);
  const [loadingPropsEvidence, setLoadingPropsEvidence] = useState(false);

  const [profiles, setProfiles] = useState<Record<string, TeamProfile>>({});
  const homeId = m.homeTeam?.id, awayId = m.awayTeam?.id;
  useEffect(() => {
    if (!homeId || !awayId) return;
    let active = true;
    void fetchTeamProfiles(homeId, awayId).then((value) => { if (active) setProfiles(value); });
    return () => { active = false; };
  }, [homeId, awayId]);
  const topMarket = findBestEligiblePick(m), liveForecast = liveReport?.forecast ?? null;
  const agentReport = useMemo(
    () =>
      precomputedReport ??
      (m.phase === "pre"
        ? runMatchAgents(m, context, null, { liveDetail: activeDetail, learningState })
        : null),
    [precomputedReport, m, context, activeDetail, learningState]
  );
  const cardPropsForecast = useMemo(() => {
    const historicalResults =
      typeof window === "undefined" ? [] : loadHistoricalResults(window.localStorage);
    return buildMatchPropsForecast({
      match: m,
      historicalResults,
      adjustedXg:
        agentReport?.preMatchStudy?.adjustedXg ??
        (liveForecast ? liveForecast.remainingXg : { home: m.homeXg, away: m.awayXg }),
      lineups: activeDetail?.lineups ?? context?.lineups ?? null,
      liveDetail: activeDetail,
      scorerLeaders: context?.scorerLeaders ?? null,
      standings: context?.standings
        ? {
            homeRank: context.standings.homeRank,
            awayRank: context.standings.awayRank,
          }
        : null,
      isDerby: agentReport?.evolutionDiagnostics?.derby?.isDerby,
      evidence: propEvidence,
    });
  }, [m, agentReport, liveReport, liveForecast, activeDetail, context, propEvidence]);

  const attemptedPropKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (detailTab !== "markets" || propEvidence) return;
    const key = `${m.leagueId}:${m.home}:${m.away}`;
    if (attemptedPropKeysRef.current.has(key)) return;
    attemptedPropKeysRef.current.add(key);
    let active = true;
    setLoadingPropsEvidence(true);
    void loadMatchScorerAndTeamEvidence(m.leagueId, m.home, m.away)
      .then((data) => {
        if (active) setPropEvidence(data);
      })
      .finally(() => {
        if (active) setLoadingPropsEvidence(false);
      });
    return () => {
      active = false;
    };
  }, [detailTab, propEvidence, m.leagueId, m.home, m.away]);

  const hasLineups = Boolean(
    activeDetail?.lineups.home?.starters.length || activeDetail?.lineups.away?.starters.length
  );
  const recentKeyEvents = useMemo(
    () =>
      (activeDetail?.timeline ?? [])
        .filter((e) => e.type !== "info")
        .slice(-4)
        .reverse(),
    [activeDetail]
  );

  const surprises = ([["home", homeId, m.home], ["away", awayId, m.away]] as const).flatMap(([side, id, name]) => {
    const surprise = m.phase !== "post" && id ? lineupSurprise(profiles[id], activeDetail?.lineups[side]?.starters ?? []) : null;
    return surprise ? [{ name, text: surprise.texto }] : [];
  });
  const cautions = useMemo(() => matchCautions(m), [m]);

  return (
    <>
        <div className="coupon-detail">
          {surprises.map((item) => (
            <p className="lineup-surprise" key={item.name}><b>{item.name}:</b> {item.text}.</p>
          ))}
          {m.phase === "pre" && ([[m.home, m.baixas?.casa], [m.away, m.baixas?.fora]] as const).map(([name, side]) => side?.lista.length ? (
            <p className="lineup-surprise" key={`baixas ${name}`}><b>{name}:</b> {side.lista.slice(0, 6).map((a) => `${a.nome} (${a.duvida ? "em dúvida, " : ""}${a.motivo})`).join(", ")}.</p>
          ) : null)}
          <dl className="coupon-facts">
            {m.phase === "in" && liveForecast && (
              <div>
                <dt>Golos que ainda se esperam</dt>
                <dd>{liveForecast.remainingXg.home.toFixed(1)} – {liveForecast.remainingXg.away.toFixed(1)}</dd>
              </div>
            )}
            {m.phase !== "post" && (
              <div>
                <dt>{m.phase === "in" ? "Esperados antes do jogo" : "Golos esperados"}</dt>
                <dd>{m.homeXg.toFixed(1)} – {m.awayXg.toFixed(1)}</dd>
              </div>
            )}
            {m.phase === "pre" && (
              <div>
                <dt>Mais de 2,5 golos</dt>
                <dd>{percentText(m.model.over25)}</dd>
              </div>
            )}
            {m.phase === "pre" && (
              <div>
                <dt>Ambas marcam</dt>
                <dd>{percentText(m.model.btts)}</dd>
              </div>
            )}
            {isAdmin() && m.consensus && m.phase === "pre" && m.modelSource === "historical-strength" && (
              <div>
                <dt>Só o nosso modelo</dt>
                <dd>{Math.round(m.modelRaw.home * 100)} / {Math.round(m.modelRaw.draw * 100)} / {Math.round(m.modelRaw.away * 100)}%</dd>
              </div>
            )}
          </dl>
          {m.phase !== "post" && !livePaused && (
            <BetTiersPanel match={m} report={agentReport} live={liveForecast} liveReport={liveReport} slip={slip} togglePick={togglePick} weak={!reliable} />
          )}
          {cautions.length > 0 && (
            <section className="cautions" aria-label="Antes de apostares">
              <h4>Antes de apostares</h4>
              <ul>{cautions.map((text) => <li key={text}>{text}</li>)}</ul>
            </section>
          )}
          {OPEN_LEAGUE_IDS.has(m.leagueId) && (
            <p className="fine-print">
              Dados: {OPEN_SOURCE.name}
            </p>
          )}
          {/* O fundo da página já tem o crédito quando o jogo vem desta fonte. */}
          {!m.aoVivo && activeDetail?.credito && <LiveCredit />}
          <MatchActions match={m} />
          {onInspectMatch && (
            <button type="button" className="secondary-btn" onClick={() => onInspectMatch(m.id)}>
              <Crosshair size={15} />
              Análise completa
            </button>
          )}
          {isAdmin() && m.phase !== "post" && (
            <details className="coupon-why">
              <summary>O que dizem os agentes</summary>
              <div className="eligible-summary">
          {m.phase === "in" && liveForecast && liveReport ? (
            (() => {
              const study = liveReport.liveStudy;
              const bestPick = study?.bestPick ?? null;
              return (
                <>
                  <span className="eligible-kicker">
                    Estudo Live ({liveReport.supervisor.decision} · Fiab. {liveReport.reliabilityScore}/100{study ? ` · Ritmo ${study.paceLabel}` : ""}) · Min. {liveForecast.minute}
                    {liveForecast.addedMinutesEstimate ? ` (+${liveForecast.addedMinutesEstimate}' est.)` : ""}
                  </span>
                  <strong>
                    {bestPick
                      ? `Melhor prognóstico (${bestPick.category}): ${bestPick.market} (${pct(bestPick.probability)}${bestPick.fairOdds ? ` · justa @${bestPick.fairOdds.toFixed(2)}` : ""}) — ${bestPick.selection}`
                      : `Final projetado ${liveForecast.projectedFinal.home.toFixed(2)} – ${liveForecast.projectedFinal.away.toFixed(2)} · ${liveForecast.bestMarket ? `${liveForecast.bestMarket.name} (${pct(liveForecast.bestMarket.probability)})` : "Em observação"}`}
                  </strong>
                  <small>
                    {liveForecast.varFreezeAlert
                      ? "VAR ativo: sinal em pausa até confirmação do lance."
                      : !liveForecast.scoreReconciled
                        ? "Marcador em reconciliação com timeline ESPN."
                        : bestPick
                          ? `${bestPick.thesis}${study && study.topOpportunities.length > 1 ? ` · Outras: ${study.topOpportunities.slice(1, 3).map((o) => `${o.market} (${pct(o.probability)})`).join(" | ")}` : ""}`
                          : liveForecast.momentumNote ?? "Probabilidades justas do modelo ao vivo; sem odds live externas."}
                  </small>
                </>
              );
            })()
          ) : agentReport && agentReport.agentConsensus.meetsThreshold75 ? (
            <>
              <span className="eligible-kicker">
                Agentes de acordo: {agentReport.agentConsensus.votesForTop} de {agentReport.agentConsensus.decisiveVotes} · Fiabilidade {agentReport.reliabilityScore}/100
              </span>
              <strong>{agentReport.recommendation.headline}</strong>
              <small>{agentReport.recommendation.reasons[0]}</small>
            </>
          ) : agentReport && (agentReport.recommendation.action === "apostar" || agentReport.recommendation.action === "apoio_principal") ? (
            <>
              <span className="eligible-kicker">
                Veredicto dos agentes · Fiabilidade {agentReport.reliabilityScore}/100
              </span>
              <strong>{agentReport.recommendation.headline}</strong>
              <small>{agentReport.recommendation.reasons[0]}</small>
            </>
          ) : agentReport?.preMatchStudy?.bestPick ? (
            (() => {
              const prePick = agentReport.preMatchStudy.bestPick;
              const alt = agentReport.preMatchStudy.topOpportunities.slice(1, 3);
              return (
                <>
                  <span className="eligible-kicker">
                    Estudo Multi-Mercado ({prePick.category}) · Score {prePick.studyScore}/100 · Fiab. {agentReport.reliabilityScore}/100
                  </span>
                  <strong>
                    {prePick.market} — {prePick.selection} · {pct(prePick.probability)}
                    {prePick.bookOdds ? ` @ ${prePick.bookOdds.toFixed(2)}` : prePick.fairOdds ? ` (justa @${prePick.fairOdds.toFixed(2)})` : ""}
                  </strong>
                  <small>
                    {prePick.thesis}
                    {alt.length > 0 ? ` · Alt.: ${alt.map((o) => `${o.market} (${pct(o.probability)})`).join(" | ")}` : ""}
                  </small>
                </>
              );
            })()
          ) : topMarket ? (
            <>
              <span className="eligible-kicker">
                Melhor probabilidade (Odd &gt; 1,40 · limiar {topMarket.minimumProbability}%)
              </span>
              <strong>
                {topMarket.name} · {pct(topMarket.probability)} à odd {topMarket.odds.toFixed(2)}
              </strong>
              {agentReport?.recommendation.reasons[1] && (
                <small>{agentReport.recommendation.headline} — {agentReport.recommendation.reasons[1]}</small>
              )}
            </>
          ) : (
            <span className="eligible-empty">
              {m.phase !== "pre"
                ? "Jogo iniciado ou terminado — sem seleção pré-jogo."
                : !m.odds
                  ? "Sem odds 1X2 publicadas pela fonte."
                  : agentReport?.recommendation.headline ?? "Nenhuma seleção com odd superior a 1,40."}
            </span>
          )}
              </div>
            </details>
          )}
          {m.phase === "in" && recentKeyEvents.length > 0 && (
            <div className="live-ticker-strip">
          {recentKeyEvents.map((ev: MatchTimelineEvent) => (
            <div className="live-ticker-item" key={`tick-${ev.id}`}>
              <span className={`live-event-badge is-${ev.type}`}>
                {ev.clock || "LIVE"} · {EVENT_TYPE_LABEL[ev.type]}
              </span>
              <span className="live-ticker-text">
                {timelineLinePt(ev.text, ev.team)}
              </span>
            </div>
          ))}
            </div>
          )}
        </div>
        <div className="match-drawer">
          <div className="drawer-tabs" role="tablist" aria-label="Detalhes do jogo">
            {(
              [
                m.phase !== "pre" && hasPressure && { id: "pressure", label: "Pressão" },
                m.phase !== "pre" && { id: "timeline", label: "Acontecimentos" },
                { id: "form", label: "Últimos jogos" },
                { id: "stats", label: "Estatísticas" },
                (m.phase !== "pre" || hasLineups) && { id: "lineups", label: "Onzes" },
                { id: "markets", label: "Mercados" },
                m.phase === "in" && liveReport && { id: "live-agents", label: "Agentes" },
              ] as Array<false | null | { id: typeof detailTab; label: string }>
            ).map((tab) =>
              tab ? (
                <button
                  type="button"
                  role="tab"
                  key={tab.id}
                  aria-selected={detailTab === tab.id}
                  className={detailTab === tab.id ? "drawer-tab active" : "drawer-tab"}
                  onClick={() => setDetailTab(tab.id)}
                >
                  {tab.label}
                </button>
              ) : null
            )}
          </div>

          {detailTab === "live-agents" && liveReport && (
            <div className="drawer-body">
              <div className="notice-box mb-sm">
                <ShieldCheck size={15} />
                <span>
                  <strong>{liveReport.supervisor.headline}.</strong> {liveReport.supervisor.reason}
                </span>
              </div>
              {liveReport.liveStudy && (
                <div className="subpanel-box">
                  <h4>
                    Ritmo do jogo: {liveReport.liveStudy.paceLabel.toLowerCase()}
                  </h4>
                  <p className="muted-inline">{liveReport.liveStudy.tacticalState}</p>
                  {liveReport.liveStudy.topOpportunities.length === 0 && (
                    <p className="text-warning">{liveReport.liveStudy.blockedReason ?? liveReport.liveStudy.studySummary}</p>
                  )}
                </div>
              )}
              {liveReport.liveStudy && liveReport.liveStudy.topOpportunities.length > 0 && (
                <div className="my-sm">
                  <LiveValueCalculator
                    match={m}
                    study={liveReport.liveStudy}
                    reliabilityScore={liveReport.reliabilityScore}
                  />
                </div>
              )}
              <AgentVotes votes={liveReport.votes} />
            </div>
          )}

          {detailTab === "lineups" && (
            <div className="drawer-body">
              {loadingDetail && !activeDetail ? (
                <div className="empty-box">A carregar 11 iniciais da ESPN…</div>
              ) : !hasLineups ? (
                <div className="empty-box">
                  Onzes iniciais oficiais ainda não publicados pela ESPN para este jogo.
                </div>
              ) : (
                <div className="lineups-grid">
                  <LineupColumn lineup={activeDetail?.lineups.home ?? null} fallbackName={m.home} />
                  <LineupColumn lineup={activeDetail?.lineups.away ?? null} fallbackName={m.away} />
                </div>
              )}
            </div>
          )}

          {detailTab === "form" && (
            <div className="drawer-body">
              <LastGames match={m} profiles={profiles} games={activeDetail?.lastGames} loading={loadingDetail} />
            </div>
          )}

          {detailTab === "pressure" && (
            <div className="drawer-body">
              <PressureView match={m} state={pressureState} />
            </div>
          )}

          {detailTab === "markets" && (
            <div className="drawer-body">
              {m.phase === "pre" && <BetclicOddsBox match={m} slip={slip} togglePick={togglePick} />}
              {m.phase === "pre" && agentReport?.preMatchStudy && agentReport.preMatchStudy.topOpportunities.length > 0 && (
                <div className="subpanel-box">
                  <h4>
                    Estudo Multi-Mercado Pré-Jogo · {agentReport.preMatchStudy.tacticalProfile}
                  </h4>
                  <p className="muted-inline">
                    {agentReport.preMatchStudy.studySummary} · xG ajustado{" "}
                    <b className="mono-num">
                      {agentReport.preMatchStudy.adjustedXg.home.toFixed(2)} – {agentReport.preMatchStudy.adjustedXg.away.toFixed(2)}
                    </b>
                  </p>
                </div>
              )}

              {cardPropsForecast && (
                <div className="subpanel-box">
                  <div className="clean-card-head">
                    <h4>
                      Mercados Especiais (Cantos · Remates Enq. · Cartões · Jogador a Marcar)
                    </h4>
                    <span className="muted-inline">
                      {loadingPropsEvidence
                        ? "A carregar plantel e médias ESPN…"
                        : "Odds justas (editáveis no Boletim)"}
                    </span>
                  </div>
                  <div className="props-xray-grid">
                    {(
                      [
                        { title: "Cantos", section: cardPropsForecast.corners },
                        { title: "Remates enquadrados", section: cardPropsForecast.shotsOnTarget },
                        { title: "Cartões amarelos", section: cardPropsForecast.cards },
                      ] as Array<{ title: string; section: PropCategorySection }>
                    ).map(({ title, section }) => (
                      <div className="props-section-card" key={`card-${title}`}>
                        <div className="clean-card-head">
                          <strong>{title}</strong>
                          {section.available && section.expectedTotal !== null && (
                            <span className="muted-inline mono-num">
                              Esp. {section.expectedHome?.toFixed(1)}–{section.expectedAway?.toFixed(1)} ({section.expectedTotal.toFixed(1)})
                            </span>
                          )}
                        </div>
                        {!section.available ? (
                          <small className="muted-inline">{section.note}</small>
                        ) : (
                          <div className="props-lines-list">
                            {section.lines.slice(0, 4).map((line: PropLineMarket) => {
                              const propSlipId = `${m.id}:prop:${line.id}`;
                              const inSlip = slip.some((s) => s.id === propSlipId);
                              return (
                                <div className="props-line-row" key={`card-line-${line.id}`}>
                                  <div className="props-line-meta">
                                    <span>{line.market}</span>
                                    <small className="mono-num">
                                      {pct(line.probability)} · justa @{line.fairOdds.toFixed(2)}
                                    </small>
                                  </div>
                                  <button
                                    type="button"
                                    className={inSlip ? "secondary-btn xray-trigger-btn" : "primary-btn xray-trigger-btn"}
                                    onClick={() =>
                                      togglePick({
                                        id: propSlipId,
                                        matchId: m.id,
                                        match: `${m.home} vs ${m.away}`,
                                        league: m.league,
                                        market: line.market,
                                        selection: line.selection,
                                        odds: line.fairOdds,
                                        oddsSource: "fair",
                                        probability: line.probability,
                                        sport: "football",
                                      })
                                    }
                                  >
                                    {inSlip ? "No Boletim" : `+ @${line.fairOdds.toFixed(2)}`}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}

                    <div className="props-section-card">
                      <div className="clean-card-head">
                        <strong>Jogador a marcar</strong>
                        {onInspectMatch && (
                          <button
                            type="button"
                            className="link-btn compact-link-btn"
                            onClick={() => onInspectMatch(m.id)}
                          >
                            Ver todos no Raio-X
                          </button>
                        )}
                      </div>
                      {!cardPropsForecast.goalscorers.available ? (
                        <small className="muted-inline">
                          {loadingPropsEvidence
                            ? "A consultar plantéis e golos reais ESPN…"
                            : cardPropsForecast.goalscorers.note}
                        </small>
                      ) : (
                        <div className="props-lines-list">
                          {cardPropsForecast.goalscorers.players.slice(0, 5).map((line) => {
                            const propSlipId = `${m.id}:prop:${line.id}`;
                            const inSlip = slip.some((s) => s.id === propSlipId);
                            return (
                              <div className="props-line-row" key={`card-sc-${line.id}`}>
                                <div className="props-line-meta">
                                  <span>{line.selection}</span>
                                  <small className="mono-num">
                                    {line.playerInfo?.team} · {pct(line.probability)} · justa @{line.fairOdds.toFixed(2)}
                                  </small>
                                </div>
                                <button
                                  type="button"
                                  className={inSlip ? "secondary-btn xray-trigger-btn" : "primary-btn xray-trigger-btn"}
                                  onClick={() =>
                                    togglePick({
                                      id: propSlipId,
                                      matchId: m.id,
                                      match: `${m.home} vs ${m.away}`,
                                      league: m.league,
                                      market: line.market,
                                      selection: line.selection,
                                      odds: line.fairOdds,
                                      oddsSource: "fair",
                                      probability: line.probability,
                                      sport: "football",
                                    })
                                  }
                                >
                                  {inSlip ? "No Boletim" : `+ @${line.fairOdds.toFixed(2)}`}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <p className="drawer-note">
                {m.modelSource === "historical-strength"
                  ? `Estimativa baseada em ${m.historicalMatches} resultados anteriores da mesma competição, com força ofensiva/defensiva e fator casa/fora.`
                  : "Histórico insuficiente; foi usado o modelo de forma recente. Jogos futuros nunca entram no cálculo."}
              </p>
              <div className="market-groups-grid">
                {MARKET_GROUPS.map((group) => {
                  const groupItems = m.markets.filter((x) => x.group === group);
                  if (!groupItems.length) return null;
                  return (
                    <div className="market-group-box" key={group}>
                      <h4>{group}</h4>
                      <div className="market-kv-list">
                        {groupItems.map((item) => (
                          <div className="market-kv" key={item.name}>
                            <span>{item.name}</span>
                            <b>{pct(item.probability)}</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="drawer-note">
                <ShieldCheck size={14} /> Estimativas derivadas da distribuição de marcadores; não são odds nem garantias.
              </p>
            </div>
          )}

          {detailTab === "stats" && (
            <div className="drawer-body">
              {loadingDetail && !activeDetail ? (
                <div className="empty-box">A carregar estatísticas da ESPN…</div>
              ) : activeDetail?.status === "unavailable" ? (
                <div className="empty-box">Resumo detalhado indisponível neste momento.</div>
              ) : !activeDetail?.statistics.length ? (
                <div className="empty-box">
                  Sem estatísticas adicionais publicadas para este jogo. Não são preenchidos valores em falta.
                </div>
              ) : (
                <div className="stats-category-list">
                  {Array.from(new Set(activeDetail.statistics.map((x) => x.category))).map(
                    (category) => (
                      <div key={category} className="stats-cat-block">
                        <h4>{category}</h4>
                        <div className="espn-stats-grid">
                          {activeDetail.statistics
                            .filter((x) => x.category === category)
                            .map((stat, statIdx) => (
                              <div className="espn-stat-row" key={`${category}:${stat.name}:${statIdx}`}>
                                <b>{stat.home}</b>
                                <span>{stat.name}</span>
                                <b>{stat.away}</b>
                              </div>
                            ))}
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {detailTab === "timeline" && (
            <div className="drawer-body">
              {loadingDetail && !activeDetail ? (
                <div className="empty-box">A carregar acontecimentos do jogo…</div>
              ) : !activeDetail?.timeline.length ? (
                <div className="empty-box">Sem acontecimentos publicados no resumo deste jogo.</div>
              ) : (
                <div className="timeline-list">
                  {activeDetail.timeline.slice(-20).map((event) => (
                    <div className="timeline-item" key={event.id}>
                      <strong>{event.clock || "—"}</strong>
                      <span className={`live-event-badge is-${event.type}`}>
                        {EVENT_TYPE_LABEL[event.type]}
                      </span>
                      <span className="timeline-event-text">
                        {timelineLinePt(event.text, event.team)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
    </>
  );
}
