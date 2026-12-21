import type { MatchAgentContext, MatchAgentReport } from "./agent-engine.ts";
import type { AgentLearningState } from "./agent-learning.ts";
import {
  calibrateProbability,
  injuryLineupPrior,
  lineMovementAgent,
  newInformationScore,
  opponentAdjustedForm,
  supervisorTvdVeto,
  type SimpleStorage,
} from "./agent-evolution.ts";
import type { ProbabilityTriple } from "./agent-quality.ts";
import {
  getMarketDegradationAlerts,
  getMarketRecoveryStatuses,
  type MarketForecastRecord,
} from "./calibration.ts";
import type { DecisionCandidate } from "./decision-engine.ts";
import {
  bayesianKellyStake,
  minEdgeForOdds,
  optimizePortfolioStakes,
  shinFairProbabilities,
} from "./evolution-agents.ts";
import type { MatchView } from "./football.ts";
import type { PrecisionMetaConsensus } from "./autonomous-agents.ts";
import { calibrateMarketProbability, MIN_USEFUL_FAIR_ODDS } from "./market-calibration.ts";
import type { ClosingLineItem } from "./server-sync.ts";

const clamp01 = (value: number) =>
  Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

function wilsonLowerBound(wins: number, total: number): number | null {
  if (!total || total <= 0) return null;
  const z = 1.959963984540054;
  const p = wins / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin =
    (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return Math.max(0, center - margin);
}

function fairTripleFromMatch(match: MatchView | undefined): ProbabilityTriple | null {
  if (!match?.odds) return null;
  const { home, draw, away } = match.odds;
  if (![home, draw, away].every((v) => Number.isFinite(v) && v > 1)) return null;
  const invH = 1 / home;
  const invD = 1 / draw;
  const invA = 1 / away;
  const sum = invH + invD + invA;
  if (!Number.isFinite(sum) || sum < 1 || sum > 1.18) return null;
  const shin = shinFairProbabilities([home, draw, away]);
  return { home: shin.home, draw: shin.draw, away: shin.away };
}

function openOddsForSide(
  market: "1" | "X" | "2",
  closingLine: ClosingLineItem | undefined,
  context: MatchAgentContext | null | undefined
): number | null {
  const lm = context?.lineMovement;
  if (market === "1") return closingLine?.openOdds?.home ?? lm?.openHomeOdds ?? null;
  if (market === "X") return closingLine?.openOdds?.draw ?? lm?.openDrawOdds ?? null;
  return closingLine?.openOdds?.away ?? lm?.openAwayOdds ?? null;
}

function formPpgFromString(form: string): number | null {
  const clean = form.toUpperCase().replace(/[^WDL]/g, "");
  if (!clean.length) return null;
  let pts = 0;
  for (const ch of clean) {
    if (ch === "W") pts += 3;
    else if (ch === "D") pts += 1;
  }
  return pts / clean.length;
}

export type CandidateEvolutionExtras = {
  calibratedProbability: number;
  adjustedProbability: number;
  adjustedEdge: number;
  adjustedExpectedValue: number;
  adjustedStakePct: number;
  steamSignal: "favor" | "contra" | "estavel" | "sem_dados";
  steamMovePct: number;
  openOdds: number | null;
  injuryShiftPp: number;
  infoScore: number;
  qualityScore: number;
  precisionTier?: PrecisionMetaConsensus["tier"];
  trapVetoes?: number;
  evolutionReasons: string[];
  evolutionCautions: string[];
};

export type EnhancedDecisionCandidate<T extends DecisionCandidate = DecisionCandidate> = T &
  CandidateEvolutionExtras;

export function enhanceDecisionCandidates<T extends DecisionCandidate>(
  candidates: T[],
  options: {
    matches: MatchView[];
    agentContexts?: Record<string, MatchAgentContext | null>;
    closingLines?: Record<string, ClosingLineItem>;
    consensusMap?: Record<string, number>;
    precisionMetaByMatch?: Record<string, PrecisionMetaConsensus>;
    storage?: SimpleStorage | null;
    now?: number;
  }
): Array<EnhancedDecisionCandidate<T>> {
  const matchById = new Map(options.matches.map((m) => [m.id, m]));
  const now = options.now ?? Date.now();

  const enhancedCandidates: Array<EnhancedDecisionCandidate<T>> = candidates.map((candidate) => {
    const match = matchById.get(candidate.matchId);
    const context = options.agentContexts?.[candidate.matchId] ?? null;
    const closingLine = options.closingLines?.[candidate.matchId];
    const fairMarket = fairTripleFromMatch(match);
    const consensusPct = options.consensusMap?.[candidate.matchId] ?? null;
    const precisionMeta = options.precisionMetaByMatch?.[candidate.matchId];

    const evolutionReasons: string[] = [];
    const evolutionCautions: string[] = [];

    const baseTriple: ProbabilityTriple = match
      ? { ...match.modelRaw }
      : {
          home: candidate.market === "1" ? candidate.probability : (1 - candidate.probability) / 2,
          draw: candidate.market === "X" ? candidate.probability : (1 - candidate.probability) / 2,
          away: candidate.market === "2" ? candidate.probability : (1 - candidate.probability) / 2,
        };

    // 1. Lineup & Injury prior (if ESPN availability data was fetched)
    let injuryShiftPp = 0;
    let adjustedTriple = baseTriple;
    let injuryMaterial = false;
    if (context?.availability) {
      const inj = injuryLineupPrior({
        homeInjuries: context.availability.homeInjuries,
        awayInjuries: context.availability.awayInjuries,
        homeRoster: context.availability.homeRosterCount,
        awayRoster: context.availability.awayRosterCount,
        probs: baseTriple,
      });
      adjustedTriple = inj.adjusted;
      injuryMaterial = inj.material;
      if (inj.material) {
        const key =
          candidate.market === "1" ? "home" : candidate.market === "X" ? "draw" : "away";
        injuryShiftPp = adjustedTriple[key] - baseTriple[key];
        if (injuryShiftPp >= 0.008) evolutionReasons.push(inj.note);
        else if (injuryShiftPp <= -0.008) evolutionCautions.push(inj.note);
      }
    }

    // 2. Opponent-adjusted form diagnostic (adds evidence when standings align)
    if (context?.standings) {
      const formEval = opponentAdjustedForm({
        homeFormPpg: formPpgFromString(match?.formHome ?? ""),
        awayFormPpg: formPpgFromString(match?.formAway ?? ""),
        homeRank: context.standings.homeRank,
        awayRank: context.standings.awayRank,
        homePoints: context.standings.homePoints,
        awayPoints: context.standings.awayPoints,
      });
      const gap = formEval.homeStrength - formEval.awayStrength;
      if (
        (candidate.market === "1" && gap >= 0.16) ||
        (candidate.market === "2" && gap <= -0.16)
      ) {
        evolutionReasons.push(formEval.note);
      } else if (
        (candidate.market === "1" && gap <= -0.12) ||
        (candidate.market === "2" && gap >= 0.12)
      ) {
        evolutionCautions.push(`Tabela/forma contradiz seleção (${formEval.note}).`);
      }
    }

    // 3. Empirical league × market calibration from historical tip outcomes
    const probAfterInjury = clamp01(candidate.probability + injuryShiftPp);
    const cal = options.storage
      ? calibrateProbability(options.storage, candidate.league, candidate.market, probAfterInjury)
      : { probability: probAfterInjury, note: "Sem calibração local." };

    const calibratedProbability = cal.probability;
    if (cal.note.startsWith("Calibrado")) {
      evolutionReasons.push(cal.note);
    }

    // 4. Line movement (opening vs current/closing odds)
    const openOdds = openOddsForSide(candidate.market, closingLine, context);
    const lineSignal = lineMovementAgent({
      market: candidate.market,
      openOdds,
      closeOdds: candidate.odds,
    });
    const steamSignal: CandidateEvolutionExtras["steamSignal"] = !openOdds
      ? "sem_dados"
      : lineSignal.steamSupport
        ? "favor"
        : lineSignal.steamAgainst
          ? "contra"
          : "estavel";

    if (lineSignal.steamSupport) evolutionReasons.push(lineSignal.reason);
    if (lineSignal.steamAgainst) evolutionCautions.push(lineSignal.reason);

    // 5. Supervisor TVD veto & New-Information score
    const supervisor = supervisorTvdVeto({
      model: adjustedTriple,
      market: fairMarket,
      historicalMatches: candidate.historicalMatches,
      consensusPct,
      steamAgainst: lineSignal.steamAgainst,
    });
    for (const reason of supervisor.reasons) {
      if (!candidate.cautions.includes(reason)) evolutionCautions.push(reason);
    }

    const fetchedAtMs = context?.fetchedAt ? Date.parse(context.fetchedAt) : NaN;
    const contextFreshMinutes = Number.isFinite(fetchedAtMs)
      ? Math.max(0, (now - fetchedAtMs) / 60_000)
      : null;

    const info = newInformationScore({
      lineMovePct: lineSignal.movePct,
      injuryMaterial,
      contextFreshMinutes,
      oddsStatic: Math.abs(lineSignal.movePct) < 0.015,
    });
    if (info.boostConfidence) evolutionReasons.push(info.note);

    // 6. Final adjusted EV, edge, Bayesian Kelly & variance-adjusted edge check
    const adjustedProbability = calibratedProbability;
    const shinFair =
      match?.odds && fairMarket
        ? shinFairProbabilities([match.odds.home, match.odds.draw, match.odds.away])
        : null;
    const shinSideProb = shinFair
      ? candidate.market === "1"
        ? shinFair.home
        : candidate.market === "X"
          ? shinFair.draw
          : shinFair.away
      : candidate.fairMarketProbability;

    const adjustedEdge = adjustedProbability - shinSideProb;
    const adjustedExpectedValue = adjustedProbability * candidate.odds - 1;
    const requiredEdge = minEdgeForOdds(candidate.odds, 0.025);

    if (shinFair && Math.abs(shinSideProb - candidate.fairMarketProbability) >= 0.008) {
      evolutionReasons.push(
        `Correção Shin (z=${shinFair.z.toFixed(3)}): justa ajustada a ${(shinSideProb * 100).toFixed(1)}%.`
      );
    }

    let stakeFactor = 1;
    const severeSteamAgainst =
      lineSignal.movePct <= -0.10 || (lineSignal.movePct <= -0.06 && adjustedEdge < 0.06);
    if (
      supervisor.decision === "abster" ||
      adjustedExpectedValue <= 0 ||
      adjustedEdge < requiredEdge ||
      candidate.modelBasis === "recent-form" ||
      (consensusPct !== null && consensusPct < 0.60) ||
      severeSteamAgainst
    ) {
      stakeFactor = 0;
      if (adjustedEdge > 0 && adjustedEdge < requiredEdge) {
        evolutionCautions.push(
          `Edge ${(adjustedEdge * 100).toFixed(1)}% abaixo do mínimo por variância (${(requiredEdge * 100).toFixed(1)}% @ ${candidate.odds.toFixed(2)}).`
        );
      }
      if (candidate.modelBasis === "recent-form") {
        evolutionCautions.push("Modelo assente apenas em forma recente: manter em observação sem aposta.");
      }
      if (consensusPct !== null && consensusPct < 0.60) {
        evolutionCautions.push(`Consenso dos agentes insuficiente (${(consensusPct * 100).toFixed(0)}% < 60%).`);
      }
      if (severeSteamAgainst) {
        evolutionCautions.push(
          `Steam severo contra a seleção (${(lineSignal.movePct * 100).toFixed(1)}%): exposição bloqueada.`
        );
      }
    } else {
      if (supervisor.decision === "observar") stakeFactor *= 0.55;
      if (lineSignal.steamAgainst) stakeFactor *= 0.5;
      else if (lineSignal.steamSupport) stakeFactor = Math.min(1.15, stakeFactor * 1.1);
      if (info.boostConfidence) stakeFactor = Math.min(1.2, stakeFactor * 1.05);
    }

    const disagreement = fairMarket
      ? Math.max(
          Math.abs(adjustedTriple.home - fairMarket.home),
          Math.abs(adjustedTriple.draw - fairMarket.draw),
          Math.abs(adjustedTriple.away - fairMarket.away)
        )
      : 0;
    const bayesStake = bayesianKellyStake(
      adjustedProbability,
      candidate.odds,
      candidate.historicalMatches,
      disagreement,
      0.25
    );
    const scaledBase = Math.min(candidate.recommendedStakePct, bayesStake > 0 ? bayesStake : candidate.recommendedStakePct);

    // Precision Meta-Quorum & anti-trap veto integration
    let precisionScoreAdj = 0;
    if (precisionMeta) {
      if (precisionMeta.tier === "Bloqueado" || precisionMeta.trapVetoes >= 2) {
        if (precisionMeta.tier === "Bloqueado" && precisionMeta.trapVetoes >= 3) {
          stakeFactor = 0;
        } else {
          stakeFactor *= 0.65;
        }
        precisionScoreAdj -= precisionMeta.tier === "Bloqueado" ? 12 : 6;
        evolutionCautions.push(
          `Meta-Quórum ${precisionMeta.tier}: ${precisionMeta.trapVetoes} veto(s) anti-armadilha${precisionMeta.vetoReasons[0] ? ` (${precisionMeta.vetoReasons[0]})` : ""}.`
        );
      } else if (precisionMeta.tier === "Máxima Precisão" && precisionMeta.topOutcome === candidate.market) {
        precisionScoreAdj += 5;
        evolutionReasons.push(
          `Meta-Quórum Máxima Precisão (${precisionMeta.agreeingFamilies} famílias alinhadas, 0 vetos).`
        );
      } else if (precisionMeta.tier === "Alta Precisão" && precisionMeta.topOutcome === candidate.market) {
        precisionScoreAdj += 2;
      }
    }

    const adjustedStakePct =
      stakeFactor <= 0
        ? 0
        : Number(Math.min(0.02, scaledBase * stakeFactor).toFixed(4));

    let nextAction = candidate.action;
    if (
      adjustedExpectedValue <= 0 ||
      supervisor.decision === "abster" ||
      (precisionMeta?.tier === "Bloqueado" && precisionMeta.trapVetoes >= 3)
    ) {
      nextAction = "ignorar";
    } else if (adjustedStakePct === 0) {
      nextAction = "observar";
    } else if (stakeFactor < 0.75 && nextAction === "apostar") {
      nextAction = "stake_reduzido";
    }

    // Quality score (0..100) for ranking most reliable +EV picks first
    const probPts = Math.min(35, adjustedProbability * 45);
    const edgePts = Math.min(25, Math.max(0, adjustedEdge) * 200);
    const samplePts = Math.min(20, (candidate.historicalMatches / 40) * 20);
    const consensusPts = consensusPct !== null ? Math.min(12, consensusPct * 12) : 6;
    const steamPts = steamSignal === "favor" ? 8 : steamSignal === "contra" ? -12 : 2;
    const qualityScore = Math.max(
      0,
      Math.min(100, Math.round(probPts + edgePts + samplePts + consensusPts + steamPts + precisionScoreAdj))
    );

    return {
      ...candidate,
      action: nextAction,
      calibratedProbability,
      adjustedProbability,
      adjustedEdge,
      adjustedExpectedValue,
      adjustedStakePct,
      steamSignal,
      steamMovePct: lineSignal.movePct,
      openOdds,
      injuryShiftPp,
      infoScore: info.score,
      qualityScore,
      precisionTier: precisionMeta?.tier,
      trapVetoes: precisionMeta?.trapVetoes,
      evolutionReasons,
      evolutionCautions,
    };
  });

  // Apply correlated cluster stake optimization across same league / 3h windows
  const portfolio = optimizePortfolioStakes(
    enhancedCandidates.map((c) => ({
      ...c,
      stakePct: c.adjustedStakePct,
    })),
    0.04
  );

  return enhancedCandidates.map((cand, idx) => {
    const port = portfolio[idx];
    const cautions =
      port && port.correlationScale < 0.98 && port.portfolioStakePct > 0
        ? [
            ...cand.evolutionCautions,
            `Portefólio correlacionado: stake ajustado ×${port.correlationScale.toFixed(2)} na liga/janela.`,
          ]
        : cand.evolutionCautions;
    return {
      ...cand,
      adjustedStakePct: port ? port.portfolioStakePct : cand.adjustedStakePct,
      evolutionCautions: cautions,
    };
  });
}

export type HighAccuracyCorePick = {
  id: string;
  matchId: string;
  match: string;
  league: string;
  kickoff: string;
  market: string;
  selection: string;
  tier: "Elite ≥80%" | "Alta ≥74%";
  probability: number;
  fairOdds: number;
  bookOdds: number | null;
  bookEdge: number | null;
  modelAgreement: number | null;
  historicalMatches: number;
  leagueMarketHitRate: number | null;
  leagueMarketWilson: number | null;
  leagueMarketSample: number;
  confidenceScore: number;
  precisionTier?: PrecisionMetaConsensus["tier"];
  trapVetoes?: number;
  steamStatus: "favor" | "contra" | "neutro";
  supportingAgentsCount?: number;
  supportingAgentHitRate?: number | null;
  category?: string;
  rationale: string[];
  cautions: string[];
};

export type HighAccuracyScanResult = {
  picks: HighAccuracyCorePick[];
  eligibleFixtures: number;
  eliteCount: number;
  averageProbability: number | null;
  degradedExcludedCount: number;
};

const CORE_MARKETS = [
  "1X",
  "X2",
  "12",
  "Casa +1 (incl. empate)",
  "Fora +1 (incl. empate)",
  "Over 1,5",
  "Over 2,5",
  "Under 2,5",
  "Under 3,5",
  "BTTS — Sim",
  "BTTS — Não",
  "Casa over 0,5",
  "Fora over 0,5",
  "Casa sem sofrer",
  "Fora sem sofrer",
  "1",
  "2",
] as const;

export function buildHighAccuracyCorePicks(
  matches: MatchView[],
  options: {
    records?: Array<MarketForecastRecord & { league: string; kickoff: string }>;
    agentContexts?: Record<string, MatchAgentContext | null>;
    closingLines?: Record<string, ClosingLineItem>;
    consensusMap?: Record<string, number>;
    precisionMetaByMatch?: Record<string, PrecisionMetaConsensus>;
    reportsByMatchId?: Record<string, MatchAgentReport | undefined>;
    learningState?: AgentLearningState | null;
    now?: number;
    minProbability?: number;
    minHistoricalMatches?: number;
    maxPerMatch?: number;
  } = {}
): HighAccuracyScanResult {
  const now = options.now ?? Date.now();
  const minProbability = options.minProbability ?? 0.74;
  const minHistoricalMatches = options.minHistoricalMatches ?? 20;
  const maxPerMatch = options.maxPerMatch ?? 1;
  const records = options.records ?? [];

  // Build degraded / recovering (league::market) blocklist from audit metrics
  const degradedSet = new Set<string>();
  if (records.length >= 20) {
    const alerts = getMarketDegradationAlerts(records, { windowSize: 30, minimumSample: 20 });
    for (const a of alerts) {
      if (a.degraded) degradedSet.add(`${a.league}::${a.market}`);
    }
    const recovering = getMarketRecoveryStatuses(records, { windowSize: 30, minimumSample: 20 });
    for (const r of recovering) {
      if (r.status === "recovering") degradedSet.add(`${r.league}::${r.market}`);
    }
  }

  // Empirical league×market and global market hit rates from settled records
  type HistStat = { n: number; wins: number };
  const leagueMarketStats = new Map<string, HistStat>();
  const globalMarketStats = new Map<string, HistStat>();

  for (const rec of records) {
    const league = typeof rec.league === "string" ? rec.league.trim() : "";
    for (const [mkt, val] of Object.entries(rec.markets ?? {})) {
      if (!val || typeof val.outcome !== "boolean") continue;
      const gPrev = globalMarketStats.get(mkt) ?? { n: 0, wins: 0 };
      gPrev.n += 1;
      if (val.outcome) gPrev.wins += 1;
      globalMarketStats.set(mkt, gPrev);

      if (league) {
        const key = `${league}::${mkt}`;
        const lPrev = leagueMarketStats.get(key) ?? { n: 0, wins: 0 };
        lPrev.n += 1;
        if (val.outcome) lPrev.wins += 1;
        leagueMarketStats.set(key, lPrev);
      }
    }
  }

  let eligibleFixtures = 0;
  let degradedExcludedCount = 0;
  const allPicks: HighAccuracyCorePick[] = [];

  for (const match of matches) {
    const kickoffMs = Date.parse(match.kickoff);
    if (match.phase !== "pre" || !Number.isFinite(kickoffMs) || kickoffMs <= now) continue;
    if (minHistoricalMatches > 0 && match.modelSource !== "historical-strength") continue;
    if (match.historicalMatches < minHistoricalMatches) continue;

    // Require coherent 1X2 distribution
    const sum1x2 = match.modelRaw.home + match.modelRaw.draw + match.modelRaw.away;
    if (!Number.isFinite(sum1x2) || Math.abs(sum1x2 - 1) > 0.03) continue;

    const fairMarket = fairTripleFromMatch(match);
    const agentConsensus = options.consensusMap?.[match.id] ?? null;
    const precisionMeta = options.precisionMetaByMatch?.[match.id];

    // Block matches rejected by Precision Meta-Quorum or multi-guard anti-trap vetoes
    if (precisionMeta && (precisionMeta.tier === "Bloqueado" || precisionMeta.trapVetoes >= 2)) {
      continue;
    }

    // Exclude matches with material divergence vs market (aligned with superviseForecast)
    if (fairMarket) {
      const sup = supervisorTvdVeto({
        model: match.modelRaw,
        market: fairMarket,
        historicalMatches: match.historicalMatches,
        consensusPct: agentConsensus,
      });
      const maxGap = Math.max(
        Math.abs(match.modelRaw.home - fairMarket.home),
        Math.abs(match.modelRaw.draw - fairMarket.draw),
        Math.abs(match.modelRaw.away - fairMarket.away)
      );
      if (sup.decision === "abster" || maxGap >= 0.2) continue;
    }

    eligibleFixtures++;

    const ctx = options.agentContexts?.[match.id] ?? null;
    const cl = options.closingLines?.[match.id];
    const steamHome = match.odds
      ? lineMovementAgent({
          market: "1",
          openOdds: openOddsForSide("1", cl, ctx),
          closeOdds: match.odds.home,
        })
      : null;
    const steamAway = match.odds
      ? lineMovementAgent({
          market: "2",
          openOdds: openOddsForSide("2", cl, ctx),
          closeOdds: match.odds.away,
        })
      : null;

    const marketMap = new Map(match.markets.map((x) => [x.name, x.probability]));
    const sampleShrink = clamp01(match.historicalMatches / 40);
    const matchPicks: HighAccuracyCorePick[] = [];
    const weatherAdverse = Boolean(ctx?.weather?.isRainOrWind);
    const homeInj = ctx?.availability?.homeInjuries ?? 0;
    const awayInj = ctx?.availability?.awayInjuries ?? 0;

    for (const mktName of CORE_MARKETS) {
      if (degradedSet.has(`${match.league}::${mktName}`)) {
        degradedExcludedCount++;
        continue;
      }

      let prob: number | null = null;
      let selection: string = mktName;
      let steamStatus: HighAccuracyCorePick["steamStatus"] = "neutro";
      const rationale: string[] = [];
      const cautions: string[] = [];

      const modelProb = marketMap.get(mktName);
      if (modelProb === undefined || !Number.isFinite(modelProb)) continue;

      if (mktName === "1X") {
        selection = `${match.home} ou Empate`;
        prob = match.consensus
          ? match.consensus.home + match.consensus.draw
          : modelProb;
        if (match.consensus) {
          rationale.push(
            `Blended modelo+mercado (${(prob * 100).toFixed(1)}% · acordo ${(match.consensus.marketAgreement * 100).toFixed(0)}%).`
          );
        }
        if (steamHome?.steamSupport) {
          steamStatus = "favor";
          rationale.push(steamHome.reason);
        } else if (steamHome?.steamAgainst && steamHome.movePct <= -0.05) {
          steamStatus = "contra";
          cautions.push("Steam contra vitória da casa — validar alinhamentos.");
        }
      } else if (mktName === "X2") {
        selection = `Empate ou ${match.away}`;
        prob = match.consensus
          ? match.consensus.draw + match.consensus.away
          : modelProb;
        if (match.consensus) {
          rationale.push(
            `Blended modelo+mercado (${(prob * 100).toFixed(1)}% · acordo ${(match.consensus.marketAgreement * 100).toFixed(0)}%).`
          );
        }
        if (steamAway?.steamSupport) {
          steamStatus = "favor";
          rationale.push(steamAway.reason);
        } else if (steamAway?.steamAgainst && steamAway.movePct <= -0.05) {
          steamStatus = "contra";
          cautions.push("Steam contra equipa visitante — validar alinhamentos.");
        }
      } else if (mktName === "12") {
        selection = `${match.home} ou ${match.away}`;
        prob = match.consensus
          ? match.consensus.home + match.consensus.away
          : modelProb;
      } else if (mktName === "1") {
        selection = `Vitória ${match.home}`;
        prob = match.consensus ? match.consensus.home : modelProb;
        if (steamHome?.steamAgainst) {
          steamStatus = "contra";
          cautions.push(steamHome.reason);
        } else if (steamHome?.steamSupport) {
          steamStatus = "favor";
          rationale.push(steamHome.reason);
        }
      } else if (mktName === "2") {
        selection = `Vitória ${match.away}`;
        prob = match.consensus ? match.consensus.away : modelProb;
        if (steamAway?.steamAgainst) {
          steamStatus = "contra";
          cautions.push(steamAway.reason);
        } else if (steamAway?.steamSupport) {
          steamStatus = "favor";
          rationale.push(steamAway.reason);
        }
      } else {
        // Goals / team goals / DNB markets derived from Dixon–Coles matrix
        const lStat = leagueMarketStats.get(`${match.league}::${mktName}`);
        const gStat = globalMarketStats.get(mktName);
        if (lStat && lStat.n >= 15) {
          const emp = lStat.wins / lStat.n;
          prob = 0.85 * modelProb + 0.15 * emp;
          rationale.push(`Calibrado com base empírica da liga (${lStat.wins}/${lStat.n}).`);
        } else if (gStat && gStat.n >= 30) {
          const emp = gStat.wins / gStat.n;
          prob = 0.9 * modelProb + 0.1 * emp;
        } else {
          // Slight conservative Bayesian guard when league market history is sparse
          prob = modelProb * (0.96 + 0.04 * sampleShrink);
        }
        selection =
          mktName === "Casa over 0,5"
            ? `${match.home} marca ≥1 golo`
            : mktName === "Fora over 0,5"
              ? `${match.away} marca ≥1 golo`
              : mktName === "Casa sem sofrer"
                ? `${match.home} não sofre golos`
                : mktName === "Fora sem sofrer"
                  ? `${match.away} não sofre golos`
                  : mktName === "Casa +1 (incl. empate)"
                    ? `${match.home} +1 (incl. empate)`
                    : mktName === "Fora +1 (incl. empate)"
                      ? `${match.away} +1 (incl. empate)`
                      : mktName;
      }

      if (prob === null || !Number.isFinite(prob)) continue;
      prob = calibrateMarketProbability("core", mktName, prob);
      if (prob === null) continue;

      // Apply weather & availability context modifiers when ESPN summary is loaded
      let contextScoreAdj = 0;
      if (weatherAdverse) {
        if (
          mktName === "Over 1,5" ||
          mktName === "Over 2,5" ||
          mktName === "BTTS — Sim" ||
          mktName === "Casa over 0,5" ||
          mktName === "Fora over 0,5"
        ) {
          prob *= 0.975;
          contextScoreAdj -= 3;
          cautions.push("Clima adverso (chuva/vento) pode travar produção de golos.");
        } else if (mktName === "Under 3,5" || mktName === "Under 2,5" || mktName === "BTTS — Não") {
          prob = Math.min(0.95, prob + 0.008);
          contextScoreAdj += 2;
          rationale.push("Clima adverso favorece contenção de golos.");
        }
      }

      const isHomeFavorableMkt =
        mktName === "1" ||
        mktName === "1X" ||
        mktName === "Casa +1 (incl. empate)" ||
        mktName === "Casa over 0,5" ||
        mktName === "Casa sem sofrer";
      const isAwayFavorableMkt =
        mktName === "2" ||
        mktName === "X2" ||
        mktName === "Fora +1 (incl. empate)" ||
        mktName === "Fora over 0,5" ||
        mktName === "Fora sem sofrer";

      if (ctx?.availability) {
        if (isHomeFavorableMkt && homeInj >= awayInj + 2) {
          prob *= 0.97;
          contextScoreAdj -= 3;
          cautions.push(`Baixas relevantes em ${match.home} (${homeInj} vs ${awayInj}) — confirmar onze.`);
        } else if (isHomeFavorableMkt && awayInj >= homeInj + 2) {
          contextScoreAdj += 3;
          rationale.push(`Vantagem de disponibilidade: ${match.away} com ${awayInj} baixas.`);
        } else if (isAwayFavorableMkt && awayInj >= homeInj + 2) {
          prob *= 0.97;
          contextScoreAdj -= 3;
          cautions.push(`Baixas relevantes em ${match.away} (${awayInj} vs ${homeInj}) — confirmar onze.`);
        } else if (isAwayFavorableMkt && homeInj >= awayInj + 2) {
          contextScoreAdj += 3;
          rationale.push(`Vantagem de disponibilidade: ${match.home} com ${homeInj} baixas.`);
        }
      }

      // Cross-check O/U markets against ESPN bookmaker O/U lines & Last-5 goal pacing
      if (ctx?.lineMovement && ctx.lineMovement.overUnderLine !== null) {
        const lm = ctx.lineMovement;
        const ouLine: number = lm.overUnderLine!;
        const hasValidOver = Boolean(lm.overOdds && lm.overOdds > 1.01);
        const hasValidUnder = Boolean(lm.underOdds && lm.underOdds > 1.01);
        if (hasValidOver && hasValidUnder) {
          const invSum = 1 / lm.overOdds! + 1 / lm.underOdds!;
          if (invSum >= 0.98 && invSum <= 1.2) {
            const fairOver = (1 / lm.overOdds!) / invSum;
            const fairUnder = (1 / lm.underOdds!) / invSum;
            if (mktName === "Over 1,5" && Math.abs(ouLine - 1.5) < 0.05 && prob - fairOver >= 0.12) {
              prob = 0.72 * prob + 0.28 * fairOver;
              contextScoreAdj -= 4;
              cautions.push("Linha O/U da casa diverge da projeção do modelo.");
            } else if (mktName === "Over 2,5" && Math.abs(ouLine - 2.5) < 0.05 && prob - fairOver >= 0.12) {
              prob = 0.72 * prob + 0.28 * fairOver;
              contextScoreAdj -= 4;
              cautions.push("Linha O/U da casa diverge da projeção do modelo.");
            } else if (mktName === "Under 3,5" && Math.abs(ouLine - 3.5) < 0.05 && prob - fairUnder >= 0.12) {
              prob = 0.72 * prob + 0.28 * fairUnder;
              contextScoreAdj -= 4;
              cautions.push("Linha O/U da casa diverge da projeção do modelo.");
            }
          }
        }
      }

      if (ctx?.lastFive && ctx.lastFive.homeGames >= 3 && ctx.lastFive.awayGames >= 3) {
        const lf = ctx.lastFive;
        const hGf = lf.homeGoalsFor / lf.homeGames;
        const hGa = lf.homeGoalsAgainst / lf.homeGames;
        const aGf = lf.awayGoalsFor / lf.awayGames;
        const aGa = lf.awayGoalsAgainst / lf.awayGames;
        if (mktName === "Casa sem sofrer" && (aGf >= 1.4 || hGa >= 1.5)) {
          prob *= 0.92;
          contextScoreAdj -= 5;
          cautions.push("Tendência L5 ofensiva/defensiva aumenta risco de sofrer golo.");
        } else if (mktName === "Fora sem sofrer" && (hGf >= 1.4 || aGa >= 1.5)) {
          prob *= 0.92;
          contextScoreAdj -= 5;
          cautions.push("Tendência L5 ofensiva/defensiva aumenta risco de sofrer golo.");
        } else if (mktName === "Over 2,5" && (hGf + aGf) < 1.9 && (hGa + aGa) < 1.9) {
          prob *= 0.94;
          contextScoreAdj -= 4;
          cautions.push("Ritmo recente L5 contido (<1,9 golos/j combinados).");
        }
      }

      if (prob < minProbability || 1 / prob < MIN_USEFUL_FAIR_ODDS) continue;

      // Require non-negative consensus/agreement check & no severe opposing steam for straight 1/2
      if (mktName === "1" || mktName === "2") {
        if (match.consensus && match.consensus.marketAgreement < 0.72) continue;
        if (agentConsensus !== null && agentConsensus < 0.62) continue;
        const sideSteam = mktName === "1" ? steamHome : steamAway;
        if (sideSteam?.steamAgainst && sideSteam.movePct <= -0.06 && prob < 0.8) continue;
      }

      const statRow =
        leagueMarketStats.get(`${match.league}::${mktName}`) ?? globalMarketStats.get(mktName);
      const leagueMarketSample = statRow?.n ?? 0;
      const leagueMarketHitRate = statRow && statRow.n > 0 ? statRow.wins / statRow.n : null;
      const leagueMarketWilson =
        statRow && statRow.n > 0 ? wilsonLowerBound(statRow.wins, statRow.n) : null;

      if (
        leagueMarketSample >= 20 &&
        leagueMarketHitRate !== null &&
        leagueMarketHitRate < 0.62
      ) {
        cautions.push(
          `Acerto histórico deste mercado (${(leagueMarketHitRate * 100).toFixed(0)}%) abaixo da meta.`
        );
        continue;
      }

      // Resolve real bookmaker odds & fair edge from match.odds (1X2) or ESPN lineMovement (O/U)
      let bookOdds: number | null = null;
      let bookEdge: number | null = null;
      if (mktName === "1" && match.odds?.home && match.odds.home > 1.01) {
        bookOdds = match.odds.home;
        const fairSide = fairMarket?.home ?? 1 / bookOdds;
        bookEdge = Number((prob - fairSide).toFixed(4));
      } else if (mktName === "2" && match.odds?.away && match.odds.away > 1.01) {
        bookOdds = match.odds.away;
        const fairSide = fairMarket?.away ?? 1 / bookOdds;
        bookEdge = Number((prob - fairSide).toFixed(4));
      } else if (ctx?.lineMovement && ctx.lineMovement.overUnderLine !== null) {
        const lm = ctx.lineMovement;
        const ouLine: number = lm.overUnderLine!;
        const hasValidOver = Boolean(lm.overOdds && lm.overOdds > 1.01);
        const hasValidUnder = Boolean(lm.underOdds && lm.underOdds > 1.01);
        if (mktName === "Over 1,5" && Math.abs(ouLine - 1.5) < 0.05 && hasValidOver) {
          bookOdds = lm.overOdds!;
        } else if (mktName === "Over 2,5" && Math.abs(ouLine - 2.5) < 0.05 && hasValidOver) {
          bookOdds = lm.overOdds!;
        } else if (mktName === "Under 3,5" && Math.abs(ouLine - 3.5) < 0.05 && hasValidUnder) {
          bookOdds = lm.underOdds!;
        }
        if (bookOdds !== null) {
          let implied = 1 / bookOdds;
          if (hasValidOver && hasValidUnder) {
            const invSum = 1 / lm.overOdds! + 1 / lm.underOdds!;
            if (invSum >= 0.98 && invSum <= 1.2) {
              implied = (1 / bookOdds) / invSum;
            }
          }
          bookEdge = Number((prob - implied).toFixed(4));
          if (bookEdge >= 0.025) {
            rationale.push(`Odd ESPN O/U @${bookOdds.toFixed(2)} (+${(bookEdge * 100).toFixed(1)} p.p. vs justa).`);
          }
        }
      }

      rationale.unshift(
        `Força histórica Dixon–Coles (${match.historicalMatches} jogos na liga · xG ${match.homeXg.toFixed(2)}–${match.awayXg.toFixed(2)}).`
      );
      if (agentConsensus !== null && agentConsensus >= 0.75) {
        rationale.push(`Consenso dos agentes em ${(agentConsensus * 100).toFixed(0)}%.`);
      }
      if (precisionMeta?.tier === "Máxima Precisão") {
        rationale.push(
          `Meta-Quórum Máxima Precisão (${precisionMeta.agreeingFamilies} famílias, 0 vetos).`
        );
      }

      const matchReport = options.reportsByMatchId?.[match.id];
      const learning = options.learningState ?? null;
      let supportingAgentsCount: number | undefined;
      let supportingAgentHitRate: number | null = null;
      let learningBoost = 0;

      if (matchReport?.agentConsensus?.votes?.length && learning?.agentStats) {
        const targetVote = isHomeFavorableMkt ? "1" : isAwayFavorableMkt ? "2" : null;
        if (targetVote) {
          const supporters = matchReport.agentConsensus.votes.filter(
            (v) => v.status === "executed" && v.vote === targetVote
          );
          supportingAgentsCount = supporters.length;
          let hits = 0;
          let total = 0;
          for (const v of supporters) {
            const st = learning.agentStats[`pre:${v.id}`];
            if (st && st.resolved >= 5) {
              hits += st.wins;
              total += st.resolved;
            }
          }
          if (total >= 15) {
            supportingAgentHitRate = Number((hits / total).toFixed(4));
            if (supportingAgentHitRate >= 0.62) {
              learningBoost += 3;
              rationale.push(
                `${supporters.length} agentes em suporte (${Math.round(supportingAgentHitRate * 100)}% acerto histórico).`
              );
            } else if (supportingAgentHitRate < 0.45) {
              learningBoost -= 4;
              cautions.push(
                `Taxa histórica dos agentes de suporte baixa (${Math.round(supportingAgentHitRate * 100)}%).`
              );
            }
          }
        }
      }
      if (learning?.marketSpecialistStats) {
        const specStats = Object.values(learning.marketSpecialistStats).find(
          (s) => s.phase === "pre" && (s.league === match.league || !s.league) && s.market === mktName
        );
        if (specStats && specStats.resolved >= 12) {
          const empSpec = specStats.hitRate;
          if (empSpec >= 0.7) {
            learningBoost += 2;
            rationale.push(`Especialista ${mktName} com ${(empSpec * 100).toFixed(0)}% em ${specStats.resolved} registos.`);
          } else if (empSpec < 0.52) {
            learningBoost -= 4;
            cautions.push(`Acerto empírico de ${mktName} em ${(empSpec * 100).toFixed(0)}% (${specStats.resolved}j).`);
          }
        }
      }

      const agreement = match.consensus?.marketAgreement ?? null;
      const wilsonBoost = leagueMarketWilson !== null ? leagueMarketWilson * 8 : 4;
      const steamAdj = steamStatus === "favor" ? 5 : steamStatus === "contra" ? -10 : 0;
      const evBoost = bookEdge !== null && bookEdge >= 0.025 ? 3 : 0;
      const precisionBoost =
        precisionMeta?.tier === "Máxima Precisão"
          ? 4
          : precisionMeta?.tier === "Alta Precisão"
            ? 2
            : 0;
      const confidenceScore = Math.max(
        0,
        Math.min(
          100,
          Math.round(
            prob * 64 +
              (agreement ?? 0.8) * 16 +
              (Math.min(60, match.historicalMatches) / 60) * 12 +
              wilsonBoost +
              steamAdj +
              contextScoreAdj +
              evBoost +
              precisionBoost +
              learningBoost
          )
        )
      );

      matchPicks.push({
        id: `${match.id}:${mktName}`,
        matchId: match.id,
        match: `${match.home} vs ${match.away}`,
        league: match.league,
        kickoff: match.kickoff,
        market: mktName,
        selection,
        tier: prob >= 0.8 ? "Elite ≥80%" : "Alta ≥74%",
        probability: Number(prob.toFixed(4)),
        fairOdds: Number((1 / Math.max(0.05, prob)).toFixed(2)),
        bookOdds: bookOdds !== null ? Number(bookOdds.toFixed(2)) : null,
        bookEdge,
        modelAgreement: agreement,
        historicalMatches: match.historicalMatches,
        leagueMarketHitRate,
        leagueMarketWilson,
        leagueMarketSample,
        confidenceScore,
        precisionTier: precisionMeta?.tier,
        trapVetoes: precisionMeta?.trapVetoes,
        steamStatus,
        supportingAgentsCount,
        supportingAgentHitRate,
        rationale: rationale.slice(0, 3),
        cautions,
      });
    }

    // Surface high-confidence multi-market specialist & prop opportunities from preMatchStudy (AH/DNB, Corners, SoT, Cards, Scorers)
    const studyOpps = options.reportsByMatchId?.[match.id]?.preMatchStudy?.topOpportunities ?? [];
    for (const opp of studyOpps) {
      const probability = calibrateMarketProbability("study", opp.market, opp.probability);
      if (probability === null || probability < minProbability || 1 / probability < MIN_USEFUL_FAIR_ODDS) continue;
      if (degradedSet.has(`${match.league}::${opp.market}`)) {
        degradedExcludedCount++;
        continue;
      }
      if (
        matchPicks.some(
          (p) =>
            p.market === opp.market ||
            (p.market === opp.selection && p.selection === opp.selection)
        )
      ) {
        continue;
      }
      const isPropCat =
        opp.category === "Cantos" ||
        opp.category === "Remates enquadrados" ||
        opp.category === "Cartões" ||
        opp.category === "Jogador a marcar";
      if (isPropCat && opp.studyScore < 64) continue;

      const statRow =
        leagueMarketStats.get(`${match.league}::${opp.market}`) ?? globalMarketStats.get(opp.market);
      const leagueMarketSample = statRow?.n ?? 0;
      const leagueMarketHitRate = statRow && statRow.n > 0 ? statRow.wins / statRow.n : null;
      const leagueMarketWilson =
        statRow && statRow.n > 0 ? wilsonLowerBound(statRow.wins, statRow.n) : null;
      if (
        leagueMarketSample >= 20 &&
        leagueMarketHitRate !== null &&
        leagueMarketHitRate < 0.62
      ) {
        continue;
      }

      const oppCautions = [...opp.cautionFlags];
      if (opp.supportingAgentHitRate !== null && opp.supportingAgentHitRate !== undefined && opp.supportingAgentHitRate < 0.45) {
        continue;
      }

      const oppRationale = [
        opp.thesis,
        ...opp.backingFactors,
      ].filter(Boolean);
      if (
        opp.supportingAgentsCount &&
        opp.supportingAgentsCount > 0 &&
        opp.supportingAgentHitRate !== null &&
        opp.supportingAgentHitRate !== undefined
      ) {
        oppRationale.push(
          `${opp.supportingAgentsCount} agentes (${Math.round(opp.supportingAgentHitRate * 100)}% acerto empírico).`
        );
      }

      const agreement = match.consensus?.marketAgreement ?? null;
      const precisionBonus =
        precisionMeta?.tier === "Máxima Precisão"
          ? 3
          : precisionMeta?.tier === "Alta Precisão"
            ? 1
            : 0;
      const conf = Math.max(
        0,
        Math.min(
          100,
          Math.round(opp.studyScore * 0.65 + probability * 35 + precisionBonus)
        )
      );

      matchPicks.push({
        id: `${match.id}:study:${opp.id}`,
        matchId: match.id,
        match: `${match.home} vs ${match.away}`,
        league: match.league,
        kickoff: match.kickoff,
        market: opp.market,
        selection: opp.selection,
        tier: probability >= 0.8 ? "Elite ≥80%" : "Alta ≥74%",
        probability: Number(probability.toFixed(4)),
        fairOdds: Number((1 / probability).toFixed(2)),
        bookOdds: opp.bookOdds,
        bookEdge:
          opp.bookOdds !== null
            ? Number((probability - (opp.marketImpliedProbability ?? 1 / opp.bookOdds)).toFixed(4))
            : null,
        modelAgreement: agreement,
        historicalMatches: match.historicalMatches,
        leagueMarketHitRate,
        leagueMarketWilson,
        leagueMarketSample,
        confidenceScore: conf,
        precisionTier: precisionMeta?.tier,
        trapVetoes: precisionMeta?.trapVetoes,
        steamStatus: "neutro",
        supportingAgentsCount: opp.supportingAgentsCount,
        supportingAgentHitRate: opp.supportingAgentHitRate ?? null,
        category: opp.category,
        rationale: oppRationale.slice(0, 3),
        cautions: oppCautions,
      });
    }

    matchPicks.sort(
      (a, b) => b.confidenceScore - a.confidenceScore || b.probability - a.probability
    );
    allPicks.push(...matchPicks.slice(0, maxPerMatch));
  }

  allPicks.sort((a, b) => b.confidenceScore - a.confidenceScore || b.probability - a.probability);

  const eliteCount = allPicks.filter((p) => p.tier === "Elite ≥80%").length;
  const averageProbability = allPicks.length
    ? allPicks.reduce((sum, p) => sum + p.probability, 0) / allPicks.length
    : null;

  return {
    picks: allPicks,
    eligibleFixtures,
    eliteCount,
    averageProbability,
    degradedExcludedCount,
  };
}
