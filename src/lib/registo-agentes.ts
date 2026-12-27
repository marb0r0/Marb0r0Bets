import { captureLiveAgentPrediction, settleAgentAuditLedger, upsertPreMatchAgentPrediction, type AgentLearningState, type DailyAgentPredictionRecord } from "./agent-learning";
import { runAgentsForBoard, runLiveMatchAgents, type MatchAgentContext } from "./agent-engine";
import { resolveFinishedMatchesWithHistory } from "./auto-settle";
import { buildCalibrationSnapshot } from "./calibration";
import type { LiveTelemetrySnapshot, MatchDetail, MatchView } from "./football";
import { loadHistoricalResults } from "./historical-ledger";
import { captureLiveSnapshot, settleLiveSnapshots, type LiveForecastSnapshot } from "./live-ledger";
import type { ForecastRecord } from "../types";

type Input = {
  matches: MatchView[];
  liveDetails: Record<string, MatchDetail>;
  agentContexts: Record<string, MatchAgentContext | null>;
  livePrevTelemetry: Record<string, LiveTelemetrySnapshot>;
  degradedLiveCategories: string[];
  forecastRecords: ForecastRecord[];
  live: LiveForecastSnapshot[];
  audit: DailyAgentPredictionRecord[];
  learning: AgentLearningState;
  /** Assinatura dos jogos por começar da última vez: sem novidades não se repete o estudo. */
  lastPre: string;
};
type Output = { live: LiveForecastSnapshot[] | null; audit: DailyAgentPredictionRecord[] | null; lastPre: string };

/** Espera por uma pausa do ecrã: o registo nunca pode prender um toque. */
const pause = () => new Promise<void>((done) => {
  const idle = (window as { requestIdleCallback?: (run: () => void, options: { timeout: number }) => void }).requestIdleCallback;
  if (idle) idle(() => done(), { timeout: 500 }); else window.setTimeout(done, 30);
});

/** Guarda o que os agentes disseram de cada jogo e fecha os que já acabaram. Um jogo de cada vez. */
export async function recordAgents(input: Input, active: () => boolean): Promise<Output | null> {
  const { matches, liveDetails, agentContexts, livePrevTelemetry, degradedLiveCategories, learning } = input;
  let live = input.live, audit = input.audit;
  const calibration = buildCalibrationSnapshot(input.forecastRecords), history = loadHistoricalResults(window.localStorage);
  const lastPre =
    matches
      .filter((m) => m.phase === "pre")
      .map((m) => `${m.id}:${m.modelSource}:${m.historicalMatches}:${m.odds?.home ?? ""}:${m.odds?.draw ?? ""}:${m.odds?.away ?? ""}:${agentContexts[m.id]?.fetchedAt ?? ""}`)
      .join("|") + `#${calibration.observations}:${learning.settledCount}`;

  if (lastPre !== input.lastPre) {
    const byLeague = new Map<string, typeof history>();
    for (const row of history) { const list = byLeague.get(row.leagueId); if (list) list.push(row); else byLeague.set(row.leagueId, [row]); }
    for (const m of matches) {
      if (m.phase !== "pre") continue;
      await pause();
      if (!active()) return null;
      const [rep] = runAgentsForBoard([m], agentContexts, calibration, { historicalResults: byLeague.get(m.leagueId) ?? [], liveDetails, learningState: learning });
      if (!rep?.forecastAvailable || !rep.probabilities) continue;
      const p = rep.probabilities;
            const raw = rep.rawModelProbabilities;
            const fallbackCode: "1" | "X" | "2" =
              p.home >= p.draw && p.home >= p.away ? "1" : p.draw >= p.away ? "X" : "2";
            const targetCode: "1" | "X" | "2" =
              rep.recommendation.targetOutcome ?? rep.agentConsensus.topOutcome ?? fallbackCode;
            const probKey = targetCode === "1" ? "home" : targetCode === "X" ? "draw" : "away";
            const ctx = agentContexts[m.id];
            const injDiff = ctx?.availability
              ? ctx.availability.awayInjuries - ctx.availability.homeInjuries
              : 0;
            const captured = upsertPreMatchAgentPrediction(audit, {
              match: m,
              market: targetCode,
              selection:
                targetCode === "1" ? `Vitória ${m.home}` : targetCode === "X" ? "Empate" : `Vitória ${m.away}`,
              probability: rep.recommendation.modelProbability ?? p[probKey],
              rawProbability: raw ? raw[probKey] : undefined,
              fairMarketProb:
                targetCode === "1"
                  ? rep.market.fairHome
                  : targetCode === "X"
                    ? rep.market.fairDraw
                    : rep.market.fairAway,
              odds:
                rep.recommendation.targetOdds ??
                (m.odds ? m.odds[probKey] : null),
              action: rep.recommendation.action,
              reliabilityScore: rep.reliabilityScore,
              votes: rep.agentConsensus.votes.map((v) => ({
                id: v.id,
                agent: v.agent,
                family: v.family,
                vote: v.vote,
                confidence: v.confidence,
                status: v.status,
              })),
              specialistForecasts: (() => {
                const baseSpecs = rep.marketSpecialists
                  .filter((specialist) => specialist.status === "executed")
                  .flatMap((specialist) =>
                    specialist.markets.map((market) => ({
                      specialist: specialist.specialist,
                      group: specialist.group,
                      market: market.name,
                      probability: market.probability,
                    }))
                  );
                const seen = new Set(baseSpecs.map((s) => `${s.group}:${s.market}`));
                const mapStudyGroup = (cat: string, marketName: string) => {
                  if (cat === "Handicap") {
                    return /\((?:DNB|AH)\)/i.test(marketName)
                      ? "Handicap asiático"
                      : /\(incl\.\s*empate\)/i.test(marketName)
                        ? "Dupla hipótese"
                        : "Handicap europeu";
                  }
                  return cat;
                };
                for (const opp of rep.preMatchStudy?.topOpportunities ?? []) {
                  const group = mapStudyGroup(opp.category, opp.market);
                  const key = `${group}:${opp.market}`;
                  if (seen.has(key)) continue;
                  seen.add(key);
                  baseSpecs.push({
                    specialist: `Estudo Pré-Jogo · ${opp.category}`,
                    group,
                    market: opp.market,
                    probability: opp.probability,
                  });
                }
                return baseSpecs;
              })(),
              contextFlags: {
                injuryDiff: injDiff,
                shortSample: Boolean(rep.evolutionDiagnostics?.shortSample?.needsShrinkage),
                marketGapWarning: Boolean(
                  rep.trustDiagnostics?.activeRisks.some((r) => r.includes("Divergência"))
                ),
                steamAgainst: Boolean(
                  rep.trustDiagnostics?.activeRisks.some((r) => r.includes("steam"))
                ),
              },
            });
      if (captured.changed) audit = captured.records;
    }
  }

  for (const m of matches) {
    if (m.phase !== "in") continue;
    await pause();
    if (!active()) return null;
    const report = runLiveMatchAgents(m, liveDetails[m.id] ?? null, agentContexts[m.id] ?? null, undefined, {
      previousTelemetry: livePrevTelemetry[m.id] ?? null,
      degradedLiveCategories,
      learningState: learning,
    });
    const fc = report.forecast, study = report.liveStudy, bestPick = study?.bestPick ?? null;
    if (!fc || !study || study.status === "bloqueado" || !bestPick) continue;
    const captured = captureLiveSnapshot(live, {
            matchId: m.id,
            match: `${m.home} vs ${m.away}`,
            league: m.league,
            kickoff: m.kickoff,
            minute: fc.minute,
            scoreAtForecast: fc.score,
            market: bestPick.market,
            selection: bestPick.selection,
            category: bestPick.category,
            probability: bestPick.probability,
            fairOdds: bestPick.fairOdds,
            studyScore: bestPick.studyScore,
            reliabilityScore: report.reliabilityScore,
            paceLabel: study.paceLabel,
          });
    if (captured.added) live = captured.records;
    const capturedLive = captureLiveAgentPrediction(audit, {
            match: m,
            minute: fc.minute,
            scoreAtForecast: fc.score,
            market: bestPick.market,
            selection: bestPick.selection,
            category: bestPick.category,
            probability: bestPick.probability,
            fairOdds: bestPick.fairOdds,
            reliabilityScore: report.reliabilityScore,
            votes: report.votes.map((v) => ({
              id: v.id,
              agent: v.agent,
              family: v.family,
              vote: v.vote,
              confidence: v.confidence,
              status: v.status,
            })),
            specialistForecasts: study.topOpportunities.map((opp) => ({
              specialist: `Estudo Live · ${opp.category}`,
              group: opp.category,
              market: opp.market,
              probability: opp.probability,
            })),
            contextFlags: {
              paceLabel: study.paceLabel,
              paceRatio: study.paceRatio,
              redCardAtCapture: Boolean(
                fc.liveFactors?.some((f) => f.includes("Expulsão"))
              ),
            },
          });
    if (capturedLive.changed) audit = capturedLive.records;
  }

  await pause();
  if (!active()) return null;
  const pendingLive = live.filter((r) => r.status === "pending"), pendingAudit = audit.filter((r) => r.status === "pending");
  const finished = (list: Array<{ matchId: string; league: string; leagueId?: string; match: string; kickoff: string }>) =>
    history.length && list.length ? resolveFinishedMatchesWithHistory(matches, history, list) : matches;
  const settledLive = settleLiveSnapshots(live, finished(pendingLive), liveDetails);
  if (settledLive.settledCount > 0) live = settledLive.records;
  await pause();
  if (!active()) return null;
  const settledAudit = settleAgentAuditLedger(audit, finished(pendingAudit), liveDetails);
  if (settledAudit.settledCount > 0) audit = settledAudit.records;
  return { live: live === input.live ? null : live, audit: audit === input.audit ? null : audit, lastPre };
}
