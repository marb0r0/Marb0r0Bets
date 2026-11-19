import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Download, ShieldCheck, Target, TrendingUp, Award, AlertTriangle, BookPlus, Wallet } from "lucide-react";
import type { Board, MatchView } from "../lib/football";
import { toSafeCsv } from "../lib/csv";
import {
  buildDecisionScan,
  buildLeagueRoiMap,
  calculateHistoricalLeagueMarketPerformance,
  calculateHistoricalMarketPerformance,
  type HistoricalMarketRecord,
} from "../lib/decision-engine";
import { gradeLabel, type ConfidenceGrade } from "../lib/tipster-engine";
import { addTipEntry } from "../lib/tip-journal";
import type { LineAlert } from "../lib/line-alerts";
import { collectLineAlerts } from "../lib/line-alerts";
import {
  loadMatchAgentContext,
  runAgentsForBoard,
  type MatchAgentContext,
} from "../lib/agent-engine";
import {
  applyTipsterRulesToCandidates,
  isPaused,
  loadDiscipline,
  registerActionableTip,
} from "../lib/tipster-rules";
import { captureEntryOdds } from "../lib/closing-line";
import { buildSessionKpis, formatSessionLine } from "../lib/tipster-session";
import { refineEngineConsensusPct } from "../lib/agent-quality";
import { getExposureStatus, placeTipStake } from "../lib/bankroll";
import { buildFamilyReliabilityMap } from "../lib/agent-family-stats";
import { autoSettleTipsFromMatches } from "../lib/auto-settle";

import type { ClosingLineItem } from "../lib/server-sync";

type Props = {
  matches: MatchView[];
  records: HistoricalMarketRecord[];
  board: Board | null;
  consensusMap?: Record<string, number>;
  lineAlerts?: LineAlert[];
  agentContexts?: Record<string, MatchAgentContext | null>;
  closingLines?: Record<string, ClosingLineItem>;
  onInspectMatch?: (matchId: string) => void;
};

const percent = (value: number | null) =>
  value === null ? "—" : (value * 100).toFixed(1) + "%";
const marketName = (market: "1" | "X" | "2") =>
  market === "1" ? "Vitória casa" : market === "X" ? "Empate" : "Vitória fora";

function GradeBadge({ grade }: { grade: ConfidenceGrade }) {
  return <span className={`grade-badge grade-${grade.replace("+", "plus").toLowerCase()}`}>{grade}</span>;
}

export default function DecisionScanner({
  matches,
  records,
  board,
  consensusMap: consensusMapProp,
  lineAlerts: lineAlertsProp,
  agentContexts: agentContextsProp,
  closingLines,
  onInspectMatch,
}: Props) {
  const [tipsterMode, setTipsterMode] = useState(true);
  const [onlyAPlus, setOnlyAPlus] = useState(false);
  const [journalMsg, setJournalMsg] = useState("");
  const [bankMsg, setBankMsg] = useState("");
  const [localContexts, setLocalContexts] = useState<Record<string, MatchAgentContext | null>>({});
  const [sessionTick, setSessionTick] = useState(0);
  const enrichedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (typeof window === "undefined" || !matches.length) return;
    const report = autoSettleTipsFromMatches(window.localStorage, matches);
    if (report.settled > 0) {
      setJournalMsg(`Auto-settle: ${report.settled} tip(s) · ${report.won}W ${report.lost}L`);
      setSessionTick((t) => t + 1);
      window.setTimeout(() => setJournalMsg(""), 5000);
    }
  }, [matches]);

  useEffect(() => {
    if (agentContextsProp) return;
    const pre = matches
      .filter((m) => m.phase === "pre")
      .sort(
        (a, b) =>
          (b.odds ? 2 : 0) +
          (b.modelSource === "historical-strength" ? 1 : 0) -
          ((a.odds ? 2 : 0) + (a.modelSource === "historical-strength" ? 1 : 0))
      )
      .slice(0, 8)
      .filter((m) => !enrichedRef.current.has(m.id));
    if (!pre.length) return;
    for (const m of pre) enrichedRef.current.add(m.id);
    void Promise.all(
      pre.map(async (m) => [m.id, await loadMatchAgentContext(m.leagueId, m.id)] as const)
    ).then((results) => {
      setLocalContexts((prev) => {
        const next = { ...prev };
        for (const [id, ctx] of results) next[id] = ctx;
        return next;
      });
    });
  }, [matches, agentContextsProp]);

  const contexts = agentContextsProp ?? localContexts;

  const familyReliability = useMemo(() => {
    if (typeof window === "undefined") return {} as Record<string, number>;
    return buildFamilyReliabilityMap(window.localStorage);
  }, [sessionTick]);

  const agentReports = useMemo(
    () => runAgentsForBoard(matches, contexts),
    [matches, contexts]
  );

  const derivedConsensus = useMemo(() => {
    if (consensusMapProp && Object.keys(consensusMapProp).length > 0) return consensusMapProp;
    const map: Record<string, number> = {};
    for (const r of agentReports) {
      const votes = r.agentConsensus?.votes ?? [];
      if (votes.length >= 3) {
        const refined = refineEngineConsensusPct(votes, familyReliability);
        if (refined.side && refined.consensusPct > 0) {
          map[r.matchId] = refined.consensusPct;
          continue;
        }
      }
      const pct = r.agentConsensus?.consensusPct;
      if (typeof pct === "number" && Number.isFinite(pct) && pct > 0) {
        map[r.matchId] = pct > 1 ? pct / 100 : pct;
      }
    }
    return map;
  }, [agentReports, consensusMapProp, familyReliability]);

  const derivedAlerts = useMemo(() => {
    if (lineAlertsProp && lineAlertsProp.length > 0) return lineAlertsProp;
    const inputs = matches
      .filter((m) => m.phase === "pre")
      .map((m) => {
        const lm = contexts[m.id]?.lineMovement;
        return {
          matchId: m.id,
          match: `${m.home} vs ${m.away}`,
          openHomeOdds: lm?.openHomeOdds ?? null,
          closeHomeOdds: lm?.closeHomeOdds ?? m.odds?.home ?? null,
          openDrawOdds: lm?.openDrawOdds ?? null,
          closeDrawOdds: lm?.closeDrawOdds ?? m.odds?.draw ?? null,
          openAwayOdds: lm?.openAwayOdds ?? null,
          closeAwayOdds: lm?.closeAwayOdds ?? m.odds?.away ?? null,
        };
      });
    return collectLineAlerts(inputs);
  }, [matches, contexts, lineAlertsProp]);

  const consensusMap = derivedConsensus;
  const lineAlerts = derivedAlerts;

  const discipline = useMemo(
    () => (typeof window === "undefined" ? null : loadDiscipline(window.localStorage)),
    [matches.length, tipsterMode, onlyAPlus, sessionTick]
  );

  const exposure = useMemo(() => {
    if (typeof window === "undefined") return null;
    return getExposureStatus(window.localStorage);
  }, [sessionTick]);

  const sessionLine = useMemo(() => {
    if (typeof window === "undefined") return "";
    const k = buildSessionKpis(window.localStorage, {
      consensusMap,
      preMatchCount: matches.filter((m) => m.phase === "pre").length,
    });
    return formatSessionLine(k);
  }, [consensusMap, matches, sessionTick]);

  const leagueRoiMap = useMemo(() => buildLeagueRoiMap(records, 0.55, 1.5, 20), [records]);

  const scan = useMemo(
    () =>
      buildDecisionScan(matches, {
        feedStatus: board?.feedStatus,
        generatedAt: board?.generatedAt,
        tipsterMode,
        leagueRoiMap,
        consensusMap,
      }),
    [matches, board?.feedStatus, board?.generatedAt, tipsterMode, leagueRoiMap, consensusMap]
  );

  const ruled = useMemo(() => {
    if (!tipsterMode || !discipline) {
      return scan.candidates.map((c) => ({
        ...c,
        ruleDecision: null as null,
        recommendedStakePct: c.recommendedStakePct,
      }));
    }
    return applyTipsterRulesToCandidates(
      scan.candidates.map((c) => ({
        ...c,
        consensusPct: consensusMap?.[c.matchId] ?? null,
      })),
      { discipline, leagueRoiMap, onlyAPlus }
    );
  }, [scan.candidates, tipsterMode, discipline, leagueRoiMap, onlyAPlus, consensusMap]);

  useEffect(() => {
    if (typeof window === "undefined" || !ruled.length) return;
    let added = 0;
    let actionableAdded = 0;
    for (const item of ruled) {
      if (item.grade === "C") continue;
      const before = window.localStorage.getItem("marb0ro-bets:tip-journal:v1");
      const report = agentReports.find((r) => r.matchId === item.matchId);
      const votes = report?.agentConsensus?.votes ?? [];
      const fams = [
        ...new Set(
          votes
            .filter((v) => v.vote !== "neutro" && v.family)
            .map((v) => String(v.family).toLowerCase())
        ),
      ];
      addTipEntry(window.localStorage, {
        id: `tip:${item.matchId}:${item.market}`,
        matchId: item.matchId,
        match: item.match,
        league: item.league,
        market: item.market,
        selection: item.selection,
        grade: item.grade,
        probability: item.probability,
        odds: item.odds,
        edge: item.edge,
        expectedValue: item.expectedValue,
        stakePct: item.recommendedStakePct,
        reasons: [
          ...item.reasons,
          ...((item as { ruleDecision?: { reasons?: string[] } }).ruleDecision?.reasons ?? []),
        ],
        cautions: [
          ...item.cautions,
          ...((item as { ruleDecision?: { cautions?: string[] } }).ruleDecision?.cautions ?? []),
        ],
        capturedAt: new Date().toISOString(),
        kickoff: item.kickoff,
        transparencyScore: (item as { ruleDecision?: { transparencyScore?: number } }).ruleDecision
          ?.transparencyScore,
        agentFamilies: fams.length ? fams : undefined,
      });
      const match = matches.find((m) => m.id === item.matchId);
      if (match?.odds) captureEntryOdds(window.localStorage, match.id, match.odds, "scanner");
      const after = window.localStorage.getItem("marb0ro-bets:tip-journal:v1");
      if (before !== after) {
        added++;
        if (item.grade === "A+" || item.grade === "A") {
          registerActionableTip(window.localStorage);
          actionableAdded++;
        }
      }
    }
    if (added > 0) {
      setJournalMsg(
        `${added} tip(s) no diário` +
          (actionableAdded ? ` · ${actionableAdded} slot(s) A+/A` : "") +
          "."
      );
      setSessionTick((t) => t + 1);
      window.setTimeout(() => setJournalMsg(""), 4000);
    }
  }, [ruled, matches, agentReports]);

  const placeStake = (item: (typeof ruled)[number]) => {
    if (typeof window === "undefined") return;
    const res = placeTipStake(window.localStorage, {
      tipId: `tip:${item.matchId}:${item.market}`,
      matchId: item.matchId,
      match: item.match,
      market: item.market,
      selection: item.selection,
      odds: item.odds,
      stakePct: item.recommendedStakePct,
      grade: item.grade,
    });
    setBankMsg(res.message);
    setSessionTick((t) => t + 1);
    window.setTimeout(() => setBankMsg(""), 5000);
  };

  const history = useMemo(
    () => calculateHistoricalMarketPerformance(records, (scan.threshold ?? 58) / 100, 1.55),
    [records, scan.threshold]
  );
  const leagueHistory = useMemo(
    () => calculateHistoricalLeagueMarketPerformance(records, (scan.threshold ?? 58) / 100, 1.55),
    [records, scan.threshold]
  );

  const averageExpectedValue = ruled.length
    ? ruled.reduce((sum, item) => sum + item.expectedValue, 0) / ruled.length
    : null;
  const actionable = ruled.filter((c) => c.grade === "A+" || c.grade === "A");
  const paused = discipline ? isPaused(discipline) : false;
  const consensusCount = Object.keys(consensusMap).length;

  const downloadUrl =
    "data:text/csv;charset=utf-8," +
    encodeURIComponent(
      toSafeCsv([
        ["Grau", "Jogo", "Liga", "Mercado", "Seleção", "Prob", "Odd", "Edge", "EV", "Stake %"],
        ...ruled.map((item) => [
          item.grade,
          item.match,
          item.league,
          item.market,
          item.selection,
          item.probability.toFixed(4),
          item.odds.toFixed(2),
          item.edge.toFixed(4),
          item.expectedValue.toFixed(4),
          (item.recommendedStakePct * 100).toFixed(2) + "%",
        ]),
      ])
    );

  return (
    <section className="panel stack-lg">
      <div className="panel-head">
        <div>
          <span className="eyebrow">
            {tipsterMode
              ? onlyAPlus
                ? "Modo Tipster · Só A+ · Qualidade v2"
                : "Modo Tipster · Agentes v2 + banca"
              : "Modo Standard"}
          </span>
          <h2>Scanner inteligente de valor</h2>
          <p>
            {sessionLine || "Consenso · disciplina · banca."}
            {exposure
              ? ` · Banca ${exposure.bankroll.toFixed(0)}€ · DD ${(exposure.drawdownPct * 100).toFixed(1)}%`
              : ""}
          </p>
        </div>
        <div className="panel-actions">
          <button type="button" className={tipsterMode ? "primary-btn" : "secondary-btn"} onClick={() => setTipsterMode(true)}>Tipster</button>
          <button type="button" className={!tipsterMode ? "primary-btn" : "secondary-btn"} onClick={() => setTipsterMode(false)}>Standard</button>
          {tipsterMode && (
            <button type="button" className={onlyAPlus ? "primary-btn" : "secondary-btn"} onClick={() => setOnlyAPlus((v) => !v)}>
              {onlyAPlus ? "Só A+" : "A+/A/B"}
            </button>
          )}
          {ruled.length > 0 && (
            <a className="secondary-btn" href={downloadUrl} download="marb0ro-decisao.csv">
              <Download size={14} /> CSV
            </a>
          )}
        </div>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card"><div className="kpi-head"><span>Limiar</span><Target size={17} /></div><strong>{scan.threshold === null ? "—" : `${scan.threshold}%`}</strong><small>Prob. mínima</small></div>
        <div className="kpi-card"><div className="kpi-head"><span>Após regras</span><Activity size={17} /></div><strong>{ruled.length}</strong><small>{actionable.length} acionáveis</small></div>
        <div className="kpi-card"><div className="kpi-head"><span>EV médio</span><TrendingUp size={17} /></div><strong>{averageExpectedValue === null ? "—" : percent(averageExpectedValue)}</strong><small>Consenso · {consensusCount}</small></div>
        <div className="kpi-card"><div className="kpi-head"><span>Graus</span><Award size={17} /></div>
          <strong className="grade-dist">
            <span className="grade-badge grade-aplus">A+ {ruled.filter((c) => c.grade === "A+").length}</span>{" "}
            <span className="grade-badge grade-a">A {ruled.filter((c) => c.grade === "A").length}</span>{" "}
            <span className="grade-badge grade-b">B {ruled.filter((c) => c.grade === "B").length}</span>
          </strong><small>Qualidade + regras</small>
        </div>
      </div>

      {paused && discipline?.pauseReason && (
        <div className="notice-box error" role="alert"><ShieldCheck size={16} /><span><strong>Pausa:</strong> {discipline.pauseReason}</span></div>
      )}
      {journalMsg && (<div className="notice-box success" role="status"><BookPlus size={16} /><span>{journalMsg}</span></div>)}
      {bankMsg && (<div className="notice-box success" role="status"><Wallet size={16} /><span>{bankMsg}</span></div>)}
      {scan.blockedReason && (<div className="notice-box error" role="alert"><ShieldCheck size={16} /><span>{scan.blockedReason}</span></div>)}

      {lineAlerts.length > 0 && (
        <div className="stack-md">
          {lineAlerts.slice(0, 6).map((a, i) => (
            <div key={`${a.matchId}-${i}`} className={`notice-box ${a.kind === "against" ? "error" : a.kind === "support" ? "success" : ""}`}>
              <AlertTriangle size={16} />
              <span><strong>{a.match}</strong> · {a.message}</span>
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="subpanel-head"><div><h3>Seleções</h3><p>Stake em € · auto-settle em jogos terminados.</p></div></div>
        {!ruled.length ? (
          <div className="empty-box">{scan.blockedReason ?? (paused ? "Pausa disciplinar." : tipsterMode ? "Nada passou qualidade + regras." : "Sem jogos standard.")}</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Grau</th><th>Jogo</th><th>Mercado</th><th>Prob.</th><th>Odd</th><th>Edge</th><th>Stake</th><th>Ações</th><th>Motivos</th></tr></thead>
              <tbody>
                {ruled.map((item) => {
                  const rd = (item as { ruleDecision?: { reasons?: string[]; cautions?: string[] } }).ruleDecision;
                  const canStake = item.grade === "A+" || item.grade === "A";
                  const tracked = closingLines?.[item.matchId];
                  const openOdd =
                    item.market === "1"
                      ? tracked?.openOdds?.home
                      : item.market === "X"
                        ? tracked?.openOdds?.draw
                        : tracked?.openOdds?.away;
                  return (
                    <tr key={item.matchId} className={`row-grade-${item.grade.replace("+", "plus").toLowerCase()}`}>
                      <td><GradeBadge grade={item.grade} /><small>{gradeLabel(item.grade).split("·")[1]?.trim()}</small></td>
                      <td><strong>{item.match}</strong><small>{item.league}</small></td>
                      <td>{marketName(item.market)}<small>{item.selection}</small></td>
                      <td className="mono-num">{percent(item.probability)}</td>
                      <td className="mono-num">
                        {item.odds.toFixed(2)}
                        {openOdd && Math.abs(openOdd - item.odds) >= 0.03 && (
                          <small>Abertura {openOdd.toFixed(2)}</small>
                        )}
                      </td>
                      <td className="mono-num text-positive"><strong>+{percent(item.edge)}</strong></td>
                      <td className="mono-num">{item.recommendedStakePct > 0 ? (item.recommendedStakePct * 100).toFixed(2) + "%" : "—"}</td>
                      <td>
                        <div className="toolbar-actions">
                          {canStake && (
                            <button type="button" className="primary-btn" disabled={exposure ? !exposure.canBet : false} onClick={() => placeStake(item)}>
                              <Wallet size={12} /> Stake
                            </button>
                          )}
                          {onInspectMatch && (
                            <button type="button" className="secondary-btn" onClick={() => onInspectMatch(item.matchId)}>
                              Raio-X
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="reasons-cell">
                        {[...item.reasons, ...(rd?.reasons ?? [])].slice(0, 2).map((r) => (<small key={r} className="reason-tag">{r}</small>))}
                        {[...item.cautions, ...(rd?.cautions ?? [])].slice(0, 1).map((c) => (<small key={c} className="caution-tag"><AlertTriangle size={11} /> {c}</small>))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <div className="subpanel-head"><div><h3>Histórico por mercado</h3></div></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Mercado</th><th>n</th><th>Acerto</th><th>Wilson</th><th>ROI</th></tr></thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.market}>
                  <td><strong>{marketName(row.market)}</strong></td>
                  <td className="mono-num">{row.observations}</td>
                  <td className="mono-num">{percent(row.hitRate)}</td>
                  <td className="mono-num">{percent(row.wilsonLower)}</td>
                  <td className="mono-num">{percent(row.roi)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {leagueHistory.length > 0 && (
        <div>
          <div className="subpanel-head"><div><h3>ROI por liga</h3></div></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Liga</th><th>Mercado</th><th>n</th><th>ROI</th></tr></thead>
              <tbody>
                {leagueHistory.slice(0, 20).map((row) => (
                  <tr key={`${row.league}:${row.market}`}>
                    <td><strong>{row.league}</strong></td>
                    <td>{marketName(row.market)}</td>
                    <td className="mono-num">{row.observations}</td>
                    <td className="mono-num">{percent(row.roi)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="notice-box">
        <ShieldCheck size={16} />
        <span>
          Gestão ativa: diário integrado na banca · fiabilidade ponderada por família de agentes · auto-settle ao apito final · pausa automática em drawdown ≥ 8%.
        </span>
      </div>
    </section>
  );
}
