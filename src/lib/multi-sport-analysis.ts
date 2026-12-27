import { eloForecast, tennisSurface } from "./elo.ts";
import { groupOfLeague } from "./ligas-modalidades.ts";
import { tennisMarkovMatchWin } from "./evolution-agents.ts";
import { isMultiSportRecommendationEligible } from "./multi-sport-calibration.ts";
import { applySportQualityGate } from "./multi-sport-gates.ts";
import { analyzeMultiSportTelemetry, computePythagoreanWinPct, decorrelateMultiSportVotes, evaluateMultiSportPrecisionShield, evaluateSpecializedMultiSportAgents } from "./multi-sport-agents.ts";
import { type MultiSportAgentVote, type MultiSportMarketOpportunity, type MultiSportMatchStudy, type MultiSportLiveOpportunity, type MultiSportLiveStudy, type MultiSportReliabilityBreakdown, type MultiSportExploratoryEdge, type MultiSportSupervisorDecision, type MultiSportAnalysis, type MultiSportEvent, type MultiSportStandings, type MultiSportEventSummary, type MultiSportEnrichment } from "./multi-sport-types.ts";
import { SPORT_LABELS_PT, normName, parseWinLossRecord, americanOddsToDecimal, powerDeVigBinary, findTeamStanding, parseNum, parseSpreadDetail, logisticProb } from "./multi-sport-odds.ts";

/** Diferença máxima para o mercado que ainda pode ser valor e não um erro do modelo. */
export const MAX_CREDIBLE_EDGE = 0.12;

/** Médias muito longe da linha do mercado estão noutra escala (época inteira, outra liga): não servem. */
const plausibleTotal = (total: number, line: number | null) => line === null || !(line > 0) || (total > line * 0.6 && total < line * 1.6);

export function evaluateMultiSportEvent(
  event: MultiSportEvent,
  enrichment?: MultiSportEnrichment
): MultiSportAnalysis | null {
  const parsedHomeRec = event.homeGamesPlayed != null && event.homeWinPct != null ? null : parseWinLossRecord(event.homeRecord);
  const parsedAwayRec = event.awayGamesPlayed != null && event.awayWinPct != null ? null : parseWinLossRecord(event.awayRecord);
  const hGames = event.homeGamesPlayed ?? parsedHomeRec?.games ?? 0;
  const aGames = event.awayGamesPlayed ?? parsedAwayRec?.games ?? 0;
  const hPct = event.homeWinPct ?? parsedHomeRec?.winPct ?? null;
  const aPct = event.awayWinPct ?? parsedAwayRec?.winPct ?? null;
  const hasRecords = hPct !== null && aPct !== null && hGames >= 8 && aGames >= 8;
  const homeOddsRaw = event.odds?.homeOdds ?? null;
  const awayOddsRaw = event.odds?.awayOdds ?? null;
  const derivedImplied =
    homeOddsRaw !== null &&
    awayOddsRaw !== null &&
    Number.isFinite(homeOddsRaw) &&
    Number.isFinite(awayOddsRaw) &&
    homeOddsRaw > 1 &&
    awayOddsRaw > 1
      ? (() => {
          const devig = powerDeVigBinary(homeOddsRaw, awayOddsRaw);
          if (devig) return { home: devig.pA, away: devig.pB };
          const ih = 1 / homeOddsRaw;
          const ia = 1 / awayOddsRaw;
          const sum = ih + ia;
          return { home: ih / sum, away: ia / sum };
        })()
      : null;
  const fairHomeVal = event.odds?.fairHome ?? derivedImplied?.home ?? null;
  const fairAwayVal = event.odds?.fairAway ?? derivedImplied?.away ?? null;
  const hasOdds =
    fairHomeVal !== null &&
    fairAwayVal !== null &&
    homeOddsRaw !== null &&
    awayOddsRaw !== null &&
    Number.isFinite(fairHomeVal) &&
    Number.isFinite(fairAwayVal) &&
    fairHomeVal > 0 &&
    fairAwayVal > 0 &&
    homeOddsRaw > 1 &&
    awayOddsRaw > 1;

  const hSt = findTeamStanding(enrichment?.standings, event.home);
  const aSt = findTeamStanding(enrichment?.standings, event.away);
  const summary = enrichment?.summary ?? null;

  const start = Date.parse(event.start);
  const elo = eloForecast(groupOfLeague(event.leagueKey ?? event.espnSlug ?? ""), {
    home: event.home, away: event.away, at: start,
    surface: event.sport === "tennis" ? tennisSurface(event.competition.split(" · ")[1] ?? "", start) : null,
  });

  if (!elo && !hasRecords && !hasOdds && !event.linescores && !hSt && !aSt) return null;

  // Expected scoring and differential from standings when available
  const hFor = parseNum(hSt?.avgFor);
  const hAgainst = parseNum(hSt?.avgAgainst);
  const aFor = parseNum(aSt?.avgFor);
  const aAgainst = parseNum(aSt?.avgAgainst);
  const hasScoringAverages =
    hFor !== null &&
    hAgainst !== null &&
    aFor !== null &&
    aAgainst !== null &&
    hFor > 0 &&
    aFor > 0 &&
    plausibleTotal((hFor + hAgainst + aFor + aAgainst) / 2, event.odds?.overUnder ?? null);

  const homeCourtBonusPts =
    event.sport === "basketball"
      ? 2.4
      : event.sport === "american-football"
        ? 2.1
        : event.sport === "hockey"
          ? 0.22
          : event.sport === "baseball"
            ? 0.28
            : event.sport === "handball"
              ? 1.4
              : event.sport === "futsal"
                ? 0.4
                : 0;

  let projectedTotal: number | null = null;
  let expectedMarginHome: number | null = null;
  let pythagoreanProbHome: number | null = null;
  if (hasScoringAverages) {
    const expHome = (hFor! + aAgainst!) / 2 + homeCourtBonusPts * 0.5;
    const expAway = (aFor! + hAgainst!) / 2 - homeCourtBonusPts * 0.5;
    projectedTotal = Number((expHome + expAway).toFixed(1));
    expectedMarginHome = Number((expHome - expAway).toFixed(2));
    const pythH = computePythagoreanWinPct(hFor, hAgainst, event.sport);
    const pythA = computePythagoreanWinPct(aFor, aAgainst, event.sport);
    if (pythH !== null && pythA !== null) {
      const homeBoost = event.sport === "tennis" || event.sport === "mma" ? 0 : 0.03;
      const pA = Math.min(0.92, Math.max(0.08, pythH + homeBoost));
      const pB = Math.min(0.92, Math.max(0.08, pythA));
      const d = pA + pB - 2 * pA * pB;
      pythagoreanProbHome = Number((d > 0 ? (pA - pA * pB) / d : 0.5).toFixed(4));
    }
  }

  // Parse Line Movement Steam (ML, Spread, Totals) from ESPN Summary when available
  const rawLm = summary?.lineMovement as Record<string, unknown> | null | undefined;
  const lmTotalOpen = parseNum(
    (rawLm?.totalOpen as string | undefined) ??
      (rawLm?.overUnderOpen !== undefined ? String(rawLm.overUnderOpen) : undefined)
  );
  const lmTotalClose = parseNum(
    (rawLm?.totalClose as string | undefined) ??
      (rawLm?.overUnderClose !== undefined ? String(rawLm.overUnderClose) : undefined)
  );
  const totalLineDelta =
    lmTotalOpen !== null && lmTotalClose !== null
      ? Number((lmTotalClose - lmTotalOpen).toFixed(1))
      : 0;
  const lmSpreadOpen = summary?.lineMovement?.spreadOpen ? Number(summary.lineMovement.spreadOpen) : null;
  const lmSpreadClose = summary?.lineMovement?.spreadClose ? Number(summary.lineMovement.spreadClose) : null;
  const spreadLineDelta =
    lmSpreadOpen !== null && lmSpreadClose !== null && Number.isFinite(lmSpreadOpen) && Number.isFinite(lmSpreadClose)
      ? Number((lmSpreadClose - lmSpreadOpen).toFixed(1))
      : null;
  const mlSteamHomePp = (() => {
    const hOpenDec = americanOddsToDecimal(summary?.lineMovement?.mlHomeOpen);
    const aOpenDec = americanOddsToDecimal(summary?.lineMovement?.mlAwayOpen);
    const hCloseDec = americanOddsToDecimal(summary?.lineMovement?.mlHomeClose);
    const aCloseDec = americanOddsToDecimal(summary?.lineMovement?.mlAwayClose);
    if (!hOpenDec || !aOpenDec || !hCloseDec || !aCloseDec || hOpenDec <= 1 || aOpenDec <= 1 || hCloseDec <= 1 || aCloseDec <= 1) {
      return null;
    }
    const openH = (1 / hOpenDec) / (1 / hOpenDec + 1 / aOpenDec);
    const closeH = (1 / hCloseDec) / (1 / hCloseDec + 1 / aCloseDec);
    return Number(((closeH - openH) * 100).toFixed(1));
  })();
  const telemetry = analyzeMultiSportTelemetry(summary);

  // Log5 + Pythagorean + Differential win probability with conservative home factor
  let modelProbHome: number | null = null;
  let modelProbAway: number | null = null;
  if (hasRecords) {
    const homeBonus =
      event.sport === "tennis" || event.sport === "mma" ? 0 : 0.035;
    const pA = Math.min(0.9, Math.max(0.1, hPct! + homeBonus));
    const pB = Math.min(0.9, Math.max(0.1, aPct!));
    const denom = pA + pB - 2 * pA * pB;
    const log5 = denom > 0 ? (pA - pA * pB) / denom : 0.5;
    const sampleWeight =
      Math.min(hGames, aGames) / (Math.min(hGames, aGames) + 14);
    let blendedHome = 0.5 + (log5 - 0.5) * sampleWeight;

    if (pythagoreanProbHome !== null && expectedMarginHome !== null) {
      const winScale =
        event.sport === "basketball"
          ? 7.2
          : event.sport === "american-football"
            ? 8.0
            : event.sport === "hockey"
              ? 1.25
              : event.sport === "baseball"
                ? 1.65
                : 3.5;
      const diffProbHome = logisticProb(expectedMarginHome / winScale);
      blendedHome = 0.42 * blendedHome + 0.33 * pythagoreanProbHome + 0.25 * diffProbHome;
    } else if (expectedMarginHome !== null) {
      const winScale =
        event.sport === "basketball"
          ? 7.2
          : event.sport === "american-football"
            ? 8.0
            : event.sport === "hockey"
              ? 1.25
              : event.sport === "baseball"
                ? 1.65
                : 3.5;
      const diffProbHome = logisticProb(expectedMarginHome / winScale);
      blendedHome = 0.62 * blendedHome + 0.38 * diffProbHome;
    }

    if (summary?.predictor) {
      const predH = summary.predictor.homePct / 100;
      if (Number.isFinite(predH) && predH > 0 && predH < 1) {
        blendedHome = 0.8 * blendedHome + 0.2 * predH;
      }
    }

    if (telemetry.comparisonsCount >= 2 && Math.abs(telemetry.netHomeEdge) >= 0.015) {
      blendedHome = Math.max(0.08, Math.min(0.92, blendedHome + telemetry.netHomeEdge * 0.35));
    }

    const calAdj = enrichment?.calibrationAdjustment;
    if (calAdj?.calibrationApplied && calAdj.shrinkageTowardCenter > 0) {
      blendedHome =
        0.5 + (blendedHome - 0.5) * (1 - calAdj.shrinkageTowardCenter);
    }

    modelProbHome = Number(Math.max(0.06, Math.min(0.94, blendedHome)).toFixed(4));
    modelProbAway = Number((1 - modelProbHome).toFixed(4));
  }

  // Onde o Elo provou errar menos do que a percentagem de vitórias, é ele que conta, sem ajustes por cima.
  if (elo) {
    modelProbHome = elo.home;
    modelProbAway = elo.away;
  }

  let edgeHome: number | null = null;
  let edgeAway: number | null = null;
  let bestPlay: string | null = null;
  let bestEdge: number | null = null;
  let expectedValue: number | null = null;
  let kellyFraction = 0;

  if (
    event.phase === "pre" &&
    modelProbHome !== null &&
    modelProbAway !== null &&
    hasOdds &&
    fairHomeVal !== null &&
    fairAwayVal !== null
  ) {
    edgeHome = modelProbHome - fairHomeVal;
    edgeAway = modelProbAway - fairAwayVal;
  }

  const exploratoryEdge: MultiSportExploratoryEdge | null = (() => {
    if (
      modelProbHome === null ||
      modelProbAway === null ||
      !hasOdds ||
      fairHomeVal === null ||
      fairAwayVal === null ||
      homeOddsRaw === null ||
      awayOddsRaw === null
    ) {
      return null;
    }
    const eH = modelProbHome - fairHomeVal;
    const eA = modelProbAway - fairAwayVal;
    const useHome = eH >= eA;
    // Sem validação e tão longe do mercado, o erro está no modelo: 11-1 contra 1-12 não é valor no azarão a 33.
    if (!enrichment?.validationReport?.eligible && Math.max(eH, eA) > MAX_CREDIBLE_EDGE) return null;
    const side: "home" | "away" = useHome ? "home" : "away";
    const selection = useHome ? event.home : event.away;
    const odds = useHome ? homeOddsRaw : awayOddsRaw;
    const modelProb = useHome ? modelProbHome : modelProbAway;
    const fairProb = useHome ? fairHomeVal : fairAwayVal;
    const edge = Number((modelProb - fairProb).toFixed(4));
    const ev = Number((modelProb * odds - 1).toFixed(4));
    const fullK = odds > 1 ? Math.max(0, (modelProb * odds - 1) / (odds - 1)) : 0;
    const qK = Number(Math.min(0.04, fullK * 0.25).toFixed(4));
    return {
      side,
      market: `Vencedor · ${selection}`,
      selection,
      odds,
      modelProb,
      fairProb,
      edge,
      expectedValue: ev,
      quarterKelly: qK,
    };
  })();

  const favorite =
    modelProbHome !== null && modelProbAway !== null
      ? modelProbHome >= modelProbAway
        ? event.home
        : event.away
      : fairHomeVal !== null && fairAwayVal !== null
        ? fairHomeVal >= fairAwayVal
          ? event.home
          : event.away
        : null;

  let paceNote = "Ritmo padrão sem parciais concluídos.";
  if (event.linescores && event.linescores.home.length > 0) {
    const sumScores = (arr: string[]) =>
      arr.reduce((s, x) => s + (Number.isFinite(Number(x)) ? Number(x) : 0), 0);
    const totalNow =
      sumScores(event.linescores.home) + sumScores(event.linescores.away);
    paceNote =
      event.odds?.overUnder !== null && event.odds?.overUnder !== undefined
        ? `${event.linescores.home.length} período(s) · acumulado ${totalNow} vs linha Mais/Menos ${event.odds.overUnder}.`
        : `${event.linescores.home.length} período(s) registados · total parcial ${totalNow}.`;
  } else if (projectedTotal !== null && event.odds?.overUnder !== null && event.odds?.overUnder !== undefined) {
    paceNote = `Projeção estatística ~${projectedTotal} vs linha total ${event.odds.overUnder}${event.odds.details ? ` · ${event.odds.details}` : ""}.`;
  } else if (event.odds?.overUnder !== null && event.odds?.overUnder !== undefined) {
    paceNote = `Linha total publicada: ${event.odds.overUnder}${event.odds.details ? ` · ${event.odds.details}` : ""}.`;
  }

  const calAdjNote =
    enrichment?.calibrationAdjustment?.calibrationApplied &&
    enrichment.calibrationAdjustment.note
      ? ` ${enrichment.calibrationAdjustment.note}.`
      : "";

  const basis = elo
    ? `Elo com margem de vitória${event.sport === "tennis" ? " e piso" : " e descanso"}: errou menos do que a percentagem de vitórias em ${elo.test.n} jogos de teste${hasOdds ? "; comparado com o mercado sem margem" : ""}.`
    : hasRecords
    ? hasScoringAverages
      ? `Modelo exploratório Log5 + Pitagórico + diferencial (${hGames}j vs ${aGames}j)${hasOdds ? "; comparado com mercado sem margem" : ""}. Ainda em calibração fora da amostra.${calAdjNote}`
      : `Baseline exploratório Log5 com registos W-L oficiais (${hGames}j vs ${aGames}j)${hasOdds ? "; comparável com odds sem margem" : ""}. Ainda sem calibração histórica fora da amostra.${calAdjNote}`
    : hasOdds
      ? "Odds de mercado sem margem disponíveis; sem registo W-L mínimo suficiente para modelo independente."
      : "Estatísticas descritivas de parciais/marcador; sem probabilidade validada.";

  let markovSets: MultiSportAnalysis["markovSets"] = null;
  const isTennisBo5 =
    event.sport === "tennis" &&
    /australian open|roland garros|french open|wimbledon|us open/i.test(
      `${event.competition ?? ""} ${event.detail ?? ""}`
    );
  if (event.sport === "tennis") {
    const baseProb = modelProbHome ?? fairHomeVal ?? null;
    if (baseProb !== null) {
      const delta = (baseProb - 0.5) * 0.18;
      const bestOf = isTennisBo5 ? 5 : 3;
      const mk = tennisMarkovMatchWin(0.62 + delta, 0.62 - delta, bestOf);
      markovSets = {
        setHome: mk.setHome,
        setAway: mk.setAway,
        expectedSets: mk.expectedSets,
      };
      if (!event.linescores) {
        paceNote = `Modelo Markov BO${bestOf}: ${mk.expectedSets.toFixed(2)} sets esperados (${(mk.setHome * 100).toFixed(1)}% p/ set ${event.home}).`;
      }
    }
  }

  const liveStudy = buildMultiSportLiveStudy(
    event,
    modelProbHome,
    markovSets,
    projectedTotal,
    summary,
    expectedMarginHome,
    enrichment?.standings ?? null,
    isTennisBo5 ? 5 : 3
  );

  // Build 6 Core Family Anchors (preserved in agentCouncil)
  const spreadParsed = parseSpreadDetail(
    event.odds?.details,
    event,
    enrichment?.standings
  );
  const spreadMarginEdgeHome = (() => {
    if (!spreadParsed || expectedMarginHome === null) return null;
    const homeLine =
      spreadParsed.teamSide === "home" ? spreadParsed.line : -spreadParsed.line;
    return Number((expectedMarginHome + homeLine).toFixed(2));
  })();

  const spreadSigma =
    event.sport === "basketball"
      ? 11.5
      : event.sport === "american-football"
        ? 13.5
        : event.sport === "hockey"
          ? 1.95
          : event.sport === "baseball"
            ? 2.2
            : 5.5;
  const spreadCoverHomeProb =
    spreadMarginEdgeHome !== null
      ? Number(logisticProb(spreadMarginEdgeHome / (spreadSigma * 0.55)).toFixed(4))
      : null;

  const ouLine = event.odds?.overUnder ?? null;
  const totalSigma =
    event.sport === "basketball"
      ? 14.5
      : event.sport === "american-football"
        ? 10.5
        : event.sport === "hockey" || event.sport === "futsal"
          ? 1.55
          : event.sport === "baseball"
            ? 2.6
            : 6.5;
  const overProbModel =
    projectedTotal !== null && ouLine !== null
      ? Number(logisticProb((projectedTotal - ouLine) / (totalSigma * 0.58)).toFixed(4))
      : null;

  const pctFmt = (v: number) => `${(v * 100).toFixed(1)}%`;

  const agentCouncil: MultiSportAgentVote[] = [
    modelProbHome !== null
      ? {
          id: "ms-strength",
          agent: "Rating Estrutural (Log5 & Diferencial)",
          family: "Força estrutural",
          status: "executed",
          vote:
            modelProbHome >= 0.54
              ? "home"
              : modelProbHome <= 0.46
                ? "away"
                : "neutro",
          confidence: Math.max(modelProbHome, 1 - modelProbHome),
          reason:
            expectedMarginHome !== null
              ? `Log5 + Pitagórico + diferencial aponta ${modelProbHome >= 0.5 ? event.home : event.away} (${pctFmt(Math.max(modelProbHome, 1 - modelProbHome))}, margem esp. ${expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome.toFixed(1)}).`
              : `Log5 (${hGames}j vs ${aGames}j) aponta ${pctFmt(modelProbHome)} Casa / ${pctFmt(1 - modelProbHome)} Fora.`,
        }
      : {
          id: "ms-strength",
          agent: "Rating Estrutural (Log5 & Diferencial)",
          family: "Força estrutural",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Requer ≥8 jogos W-L para ambas as equipas/atletas.",
        },
    hSt || aSt || event.homeRank || event.awayRank
      ? (() => {
          const rGap =
            (hSt?.rank ?? event.homeRank) && (aSt?.rank ?? event.awayRank)
              ? (aSt?.rank ?? event.awayRank)! - (hSt?.rank ?? event.homeRank)!
              : 0;
          const dH = parseNum(hSt?.differential);
          const dA = parseNum(aSt?.differential);
          const diffGap = dH !== null && dA !== null ? dH - dA : 0;
          const vote: MultiSportAgentVote["vote"] =
            rGap >= 3 || diffGap >= 2.5
              ? "home"
              : rGap <= -3 || diffGap <= -2.5
                ? "away"
                : "neutro";
          return {
            id: "ms-standings-form",
            agent: "Classificação, Série & Diferencial",
            family: "Forma e contexto",
            status: "executed" as const,
            vote,
            confidence: vote === "neutro" ? 0.5 : Math.min(0.84, 0.55 + Math.abs(rGap) * 0.018),
            reason: `Casa #${hSt?.rank ?? event.homeRank ?? "?"}${hSt?.streak ? ` (${hSt.streak})` : ""}${hSt?.differential ? ` dif ${hSt.differential}` : ""} vs Fora #${aSt?.rank ?? event.awayRank ?? "?"}${aSt?.streak ? ` (${aSt.streak})` : ""}${aSt?.differential ? ` dif ${aSt.differential}` : ""}.`,
          };
        })()
      : {
          id: "ms-standings-form",
          agent: "Classificação, Série & Diferencial",
          family: "Forma e contexto",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Tabela oficial / ranking ainda não carregado para esta liga.",
        },
    hasOdds && fairHomeVal !== null && fairAwayVal !== null
      ? {
          id: "ms-market-spread",
          agent: "Mercado Justo & Handicap",
          family: "Mercados e preços",
          status: "executed",
          vote:
            fairHomeVal >= 0.54
              ? "home"
              : fairAwayVal >= 0.54
                ? "away"
                : "neutro",
          confidence: Math.max(fairHomeVal, fairAwayVal),
          reason:
            spreadParsed && spreadCoverHomeProb !== null
              ? `Justa ${pctFmt(fairHomeVal)}/${pctFmt(fairAwayVal)} · Handicap (${event.odds?.details}) cobertura Casa ${pctFmt(spreadCoverHomeProb)}.`
              : `Mercado sem margem: Casa ${pctFmt(fairHomeVal)} vs Fora ${pctFmt(fairAwayVal)}${event.odds?.details ? ` (${event.odds.details})` : ""}.`,
        }
      : {
          id: "ms-market-spread",
          agent: "Mercado Justo & Handicap",
          family: "Mercados e preços",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Sem odds de vencedor completas publicadas.",
        },
    overProbModel !== null || markovSets
      ? {
          id: "ms-totals-pace",
          agent: "Ritmo & Projeção Total",
          family: "Modelo de totais",
          status: "executed",
          vote: "neutro",
          confidence:
            overProbModel !== null
              ? Math.max(overProbModel, 1 - overProbModel)
              : 0.6,
          reason:
            overProbModel !== null
              ? `Total esperado ~${projectedTotal} vs linha ${ouLine}: ${overProbModel >= 0.5 ? `Mais (${pctFmt(overProbModel)})` : `Menos (${pctFmt(1 - overProbModel)})`}.`
              : `Markov Ténis: ~${markovSets!.expectedSets.toFixed(2)} sets esperados.`,
        }
      : {
          id: "ms-totals-pace",
          agent: "Ritmo & Projeção Total",
          family: "Modelo de totais",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Requer linha Mais/Menos e médias de pontos/golos da liga.",
        },
    summary && (summary.predictor || summary.injuries.length > 0 || summary.lineMovement)
      ? (() => {
          const predH = summary.predictor ? summary.predictor.homePct / 100 : null;
          const hGroup = summary.injuries.find((g) => normName(g.team) === normName(event.home));
          const aGroup = summary.injuries.find((g) => normName(g.team) === normName(event.away));
          const hInj = hGroup?.items.length ?? 0;
          const aInj = aGroup?.items.length ?? 0;
          const injuryWeight = (status: string) => {
            const s = status.toLowerCase();
            if (s.includes("fora") || s.includes("out") || s.includes("susp") || s.includes("lesionad")) return 1.5;
            if (s.includes("dúvida") || s.includes("doubt")) return 1.0;
            return 0.5;
          };
          const hInjW = (hGroup?.items ?? []).reduce((acc, it) => acc + injuryWeight(it.status), 0);
          const aInjW = (aGroup?.items ?? []).reduce((acc, it) => acc + injuryWeight(it.status), 0);
          const lmTotalMove = totalLineDelta;
          const lmSpreadDelta = spreadLineDelta;
          const vote: MultiSportAgentVote["vote"] =
            predH !== null && predH >= 0.56
              ? "home"
              : predH !== null && predH <= 0.44
                ? "away"
                : aInjW - hInjW >= 2.5
                  ? "home"
                  : hInjW - aInjW >= 2.5
                    ? "away"
                    : "neutro";
          return {
            id: "ms-line-injuries",
            agent: "Predictor ESPN, Linha & Baixas",
            family: "Contexto avançado",
            status: "executed" as const,
            vote,
            confidence: predH !== null ? Math.max(predH, 1 - predH) : aInjW !== hInjW ? 0.62 : 0.56,
            reason: [
              summary.predictor
                ? `Predictor ${summary.predictor.homePct.toFixed(0)}%–${summary.predictor.awayPct.toFixed(0)}%`
                : "",
              summary.injuries.length > 0 ? `Baixas ${hInj}–${aInj}` : "",
              Math.abs(lmTotalMove) >= 0.5
                ? `Linha O/U ${lmTotalMove > 0 ? "+" : ""}${lmTotalMove}`
                : "",
              lmSpreadDelta !== null && Math.abs(lmSpreadDelta) >= 0.5
                ? `Spread ${summary.lineMovement?.spreadOpen}→${summary.lineMovement?.spreadClose}`
                : "",
              summary.seasonSeriesSummary ? `Série: ${summary.seasonSeriesSummary}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
          };
        })()
      : {
          id: "ms-line-injuries",
          agent: "Predictor ESPN, Linha & Baixas",
          family: "Contexto avançado",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Abrir Raio-X ESPN para consultar baixas clínicas e movimento de linhas.",
        },
    event.phase === "in" && liveStudy
      ? {
          id: "ms-live-clutch",
          agent: "Leitura Tática & Parciais",
          family: "Ritmo live & risco",
          status: "executed",
          vote:
            liveStudy.bestPick?.selection === event.home ||
            liveStudy.bestPick?.selection === `Vitória ${event.home}`
              ? "home"
              : liveStudy.bestPick?.selection === event.away ||
                  liveStudy.bestPick?.selection === `Vitória ${event.away}`
                ? "away"
                : "neutro",
          confidence: liveStudy.bestPick?.leaningProb ?? 0.55,
          reason: liveStudy.stateSummary,
        }
      : {
          id: "ms-live-clutch",
          agent: "Leitura Tática & Parciais",
          family: "Ritmo live & risco",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Ativa automaticamente quando o encontro entrar em direto.",
        },
  ];

  // Evaluate initial quality gate + 24 specialized autonomous agents -> 30 total agents
  const preliminaryConsensus = decorrelateMultiSportVotes(
    agentCouncil,
    enrichment?.familyWeights,
    enrichment?.agentWeights
  );
  const validationReport = enrichment?.validationReport;
  const walkForwardEvidence =
    validationReport &&
    validationReport.eligible &&
    typeof validationReport.model.brier === "number" &&
    typeof validationReport.market.brier === "number" &&
    typeof validationReport.model.logLoss === "number" &&
    typeof validationReport.market.logLoss === "number"
      ? {
          sampleSize: validationReport.model.observations,
          brier: validationReport.model.brier,
          marketBrier: validationReport.market.brier,
          logLoss: validationReport.model.logLoss,
          marketLogLoss: validationReport.market.logLoss,
        }
      : null;

  const qualityGate = applySportQualityGate({
    sport: event.sport,
    edge: exploratoryEdge ? Math.max(0, exploratoryEdge.edge) : 0,
    probability:
      exploratoryEdge?.modelProb ??
      (modelProbHome !== null ? Math.max(modelProbHome, 1 - modelProbHome) : 0.5),
    historicalMatches: Math.min(hGames, aGames),
    consensusPct: preliminaryConsensus.rawHomePct !== null
      ? preliminaryConsensus.weightedConsensusPct / 100
      : null,
    walkForwardEvidence,
  });

  const specializedCouncil = evaluateSpecializedMultiSportAgents({
    event,
    summary,
    hSt,
    aSt,
    hGames,
    aGames,
    hPct,
    aPct,
    hasRecords,
    hasOdds,
    fairHomeVal,
    fairAwayVal,
    modelProbHome,
    pythHomeProb: pythagoreanProbHome,
    expectedMarginHome,
    projectedTotal,
    ouLine,
    overProbModel,
    spreadCoverHomeProb,
    spreadMarginEdgeHome,
    mlSteamHomePp,
    totalLineDelta,
    spreadLineDelta,
    telemetry,
    markovSets,
    liveStudy,
    qualityGate,
  });

  const fullCouncil = [...agentCouncil, ...specializedCouncil];
  const decorrelatedConsensus = decorrelateMultiSportVotes(
    fullCouncil,
    enrichment?.familyWeights,
    enrichment?.agentWeights
  );
  const consensusHomePct = decorrelatedConsensus.rawHomePct;

  // Final Quality Gate using full 30-agent decorrelated consensus
  const finalGate = applySportQualityGate({
    sport: event.sport,
    edge: exploratoryEdge ? Math.max(0, exploratoryEdge.edge) : 0,
    probability:
      exploratoryEdge?.modelProb ??
      (modelProbHome !== null ? Math.max(modelProbHome, 1 - modelProbHome) : 0.5),
    historicalMatches: Math.min(hGames, aGames),
    consensusPct:
      decorrelatedConsensus.weightedConsensusPct > 0
        ? decorrelatedConsensus.weightedConsensusPct / 100
        : null,
    walkForwardEvidence,
  });

  // 5-Pillar Reliability Breakdown matching Football architecture
  const dataCoverage = Math.min(25, (hasRecords ? 12 : 4) + (hasOdds ? 8 : 0) + (event.linescores ? 5 : 0));
  const sampleStrength = hasRecords ? Math.min(25, Math.round(Math.min(hGames, aGames) * 1.1 + 5)) : 4;
  const marketAlignment = Math.min(20, (hasOdds ? 12 : 0) + (spreadParsed ? 4 : 0) + (ouLine !== null ? 4 : 0));
  const contextDepth = Math.min(
    15,
    (hasScoringAverages ? 6 : 0) +
      (summary?.status === "available" ? 5 : 0) +
      (event.leaders?.length ? 2 : 0) +
      (summary?.injuries.length ? 2 : 0)
  );
  const consensusStrength =
    decorrelatedConsensus.executedAgents >= 8
      ? Math.min(15, Math.round((decorrelatedConsensus.weightedConsensusPct / 100) * 14 + (decorrelatedConsensus.meetsThreshold70 ? 2 : 0)))
      : 4;
  const reliabilityScore = Math.min(
    100,
    dataCoverage + sampleStrength + marketAlignment + contextDepth + consensusStrength
  );
  const reliabilityGrade: MultiSportReliabilityBreakdown["grade"] =
    reliabilityScore >= 82 ? "A+" : reliabilityScore >= 68 ? "A" : reliabilityScore >= 52 ? "B" : "C";
  const reliabilityBreakdown: MultiSportReliabilityBreakdown = {
    dataCoverage,
    sampleStrength,
    marketAlignment,
    contextDepth,
    consensusStrength,
    total: reliabilityScore,
    grade: reliabilityGrade,
  };

  // Strict anti-leakage validation check
  const valReport = enrichment?.validationReport;
  const isValidatedEligible =
    Boolean(valReport?.eligible) &&
    exploratoryEdge !== null &&
    isMultiSportRecommendationEligible(
      valReport,
      exploratoryEdge.modelProb,
      exploratoryEdge.fairProb,
      exploratoryEdge.odds
    ) &&
    finalGate.pass &&
    !decorrelatedConsensus.fractured;

  if (isValidatedEligible && exploratoryEdge) {
    bestPlay = exploratoryEdge.selection;
    bestEdge = exploratoryEdge.edge;
    expectedValue = exploratoryEdge.expectedValue;
    kellyFraction = exploratoryEdge.quarterKelly;
  }

  const precisionShield = evaluateMultiSportPrecisionShield({
    votes: fullCouncil,
    consensus: decorrelatedConsensus,
    qualityGatePass: finalGate.pass,
  });

  const supervisor: MultiSportSupervisorDecision = (() => {
    if (isValidatedEligible && exploratoryEdge) {
      return {
        decision: "Prosseguir (Validado)",
        actionableForBetting: true,
        cautions: finalGate.cautions,
        reason: `Modelo validado out-of-sample supera o mercado: ${exploratoryEdge.selection} com edge +${pctFmt(exploratoryEdge.edge)} e consenso decorrelacionado ${decorrelatedConsensus.weightedConsensusPct.toFixed(0)}% (${precisionShield.tier}).`,
      };
    }
    if (!hasRecords && !hasOdds) {
      return {
        decision: "Abster",
        actionableForBetting: false,
        cautions: ["Dados insuficientes para modelação estatística."],
        reason: "Sem registos mínimos nem cotações de mercado publicadas.",
      };
    }
    if (decorrelatedConsensus.fractured || reliabilityScore < 48) {
      return {
        decision: "Observar",
        actionableForBetting: false,
        cautions: [
          ...(decorrelatedConsensus.fractured ? ["Conselho fraturado entre famílias independentes."] : []),
          ...finalGate.cautions,
        ],
        reason: "Divergência elevada entre agentes ou cobertura insuficiente; manter em observação.",
      };
    }
    return {
      decision: "Exploratório",
      actionableForBetting: false,
      cautions: [
        "Modalidade em calibração histórica out-of-sample antes de ativar recomendações automáticas.",
        ...(precisionShield.trapVetoes > 0 ? [`${precisionShield.summary}`] : []),
        ...finalGate.cautions,
      ],
      reason:
        exploratoryEdge && exploratoryEdge.edge >= 0.03
          ? `Leitura exploratória favorável a ${exploratoryEdge.selection} (+${pctFmt(exploratoryEdge.edge)} vs justa; consenso ${decorrelatedConsensus.weightedConsensusPct.toFixed(0)}%, ${precisionShield.tier}), retida para calibração.`
          : `Consenso decorrelacionado de ${decorrelatedConsensus.weightedConsensusPct.toFixed(0)}% (${decorrelatedConsensus.executedAgents}/${decorrelatedConsensus.totalAgents} agentes ativos · ${precisionShield.tier}) em validação.`,
    };
  })();

  const impliedTeamTotals =
    projectedTotal !== null && expectedMarginHome !== null
      ? {
          home: Number(((projectedTotal + expectedMarginHome) / 2).toFixed(1)),
          away: Number(((projectedTotal - expectedMarginHome) / 2).toFixed(1)),
        }
      : null;

  // Build pre-match multi-market exploratory study
  let preMatchStudy: MultiSportMatchStudy | null = null;
  if (event.phase === "pre") {
    const ops: MultiSportMarketOpportunity[] = [];
    const hInjOut =
      summary?.injuries
        .find((g) => normName(g.team) === normName(event.home))
        ?.items.filter((i) => /fora|out|susp/i.test(i.status)).length ?? 0;
    const aInjOut =
      summary?.injuries
        .find((g) => normName(g.team) === normName(event.away))
        ?.items.filter((i) => /fora|out|susp/i.test(i.status)).length ?? 0;

    if (modelProbHome !== null && modelProbAway !== null) {
      const homeFav = modelProbHome >= modelProbAway;
      const p = homeFav ? modelProbHome : modelProbAway;
      const sideTeam = homeFav ? event.home : event.away;
      const bookOdds = homeFav ? event.odds?.homeOdds : event.odds?.awayOdds;
      const injEdgePts = homeFav ? (aInjOut - hInjOut) * 3 : (hInjOut - aInjOut) * 3;
      const mlSteamBoost =
        mlSteamHomePp !== null &&
        ((homeFav && mlSteamHomePp >= 2) || (!homeFav && mlSteamHomePp <= -2))
          ? 4
          : 0;
      ops.push({
        id: "ms-ml",
        market: homeFav ? `Vencedor Casa (${event.home})` : `Vencedor Fora (${event.away})`,
        selection: `Vitória ${sideTeam}`,
        category: "Vencedor",
        probability: p,
        fairOdds: Number((1 / p).toFixed(2)),
        referenceLine: bookOdds ? `Book @${bookOdds.toFixed(2)}` : null,
        studyScore: Math.max(
          40,
          Math.min(
            95,
            Math.round(
              52 +
                (p - 0.5) * 80 +
                (decorrelatedConsensus.meetsThreshold70 ? 7 : consensusHomePct !== null ? 4 : 0) +
                injEdgePts +
                mlSteamBoost
            )
          )
        ),
        confidenceLabel: p >= 0.64 ? "Forte" : p >= 0.56 ? "Consistente" : "Moderado",
        thesis:
          expectedMarginHome !== null
            ? `Log5 + Pitagórico estima ${pctFmt(p)} com margem esperada ${expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome.toFixed(1)} pts/golos${injEdgePts > 0 ? " e vantagem clínica nas baixas" : ""}${mlSteamBoost > 0 ? " + fluxo steam favorável" : ""}.`
            : `Registo oficial (${event.homeRecord ?? "—"} vs ${event.awayRecord ?? "—"}) sustenta ${pctFmt(p)} no modelo exploratório.`,
        basisLabel: pythagoreanProbHome !== null ? "Log5 + Pitagórico + Diferencial" : hasScoringAverages ? "Log5 + Diferencial" : "Log5 W-L",
      });
    }
    if (spreadParsed && spreadCoverHomeProb !== null && event.odds?.details) {
      const coverHome = spreadCoverHomeProb >= 0.5;
      const p = coverHome ? spreadCoverHomeProb : Number((1 - spreadCoverHomeProb).toFixed(4));
      const marginAbs = Math.abs(spreadMarginEdgeHome ?? 0);
      ops.push({
        id: "ms-spread",
        market: `Handicap ${coverHome ? event.home : event.away}`,
        selection: coverHome
          ? `${event.home} cobre ${spreadParsed.teamSide === "home" ? spreadParsed.line : `+${Math.abs(spreadParsed.line)}`}`
          : `${event.away} cobre ${spreadParsed.teamSide === "away" ? spreadParsed.line : `+${Math.abs(spreadParsed.line)}`}`,
        category: "Handicap",
        probability: p,
        fairOdds: Number((1 / Math.max(0.05, p)).toFixed(2)),
        referenceLine: event.odds.details,
        studyScore: Math.min(91, Math.round(50 + marginAbs * (event.sport === "basketball" ? 4.5 : 14))),
        confidenceLabel: p >= 0.6 ? "Forte" : p >= 0.55 ? "Consistente" : "Moderado",
        thesis: `Margem esperada (${expectedMarginHome !== null ? `${expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome.toFixed(1)}` : "—"}) comparada com handicap publicado (${event.odds.details}).`,
        basisLabel: "Diferencial vs Spread",
      });
    }
    if (overProbModel !== null && projectedTotal !== null && ouLine !== null) {
      const isOver = overProbModel >= 0.5;
      const p = isOver ? overProbModel : Number((1 - overProbModel).toFixed(4));
      const steamAlign =
        (isOver && totalLineDelta >= 1) || (!isOver && totalLineDelta <= -1) ? 4 : 0;
      ops.push({
        id: "ms-ou",
        market: isOver ? `Mais de ${ouLine}` : `Menos de ${ouLine}`,
        selection: isOver ? `Mais de ${ouLine} pontos/golos` : `Menos de ${ouLine} pontos/golos`,
        category: "Totais",
        probability: p,
        fairOdds: Number((1 / Math.max(0.05, p)).toFixed(2)),
        referenceLine: `Linha O/U ${ouLine}`,
        studyScore: Math.min(92, Math.round(50 + (p - 0.5) * 85 + steamAlign)),
        confidenceLabel: p >= 0.6 ? "Forte" : p >= 0.55 ? "Consistente" : "Moderado",
        thesis: `Médias de ataque/defesa projetam ~${projectedTotal} pontos/golos totais frente à linha ${ouLine}${steamAlign > 0 ? " com movimento de mercado alinhado" : ""}.`,
        basisLabel: steamAlign > 0 ? "Projeção + Steam O/U" : "Projeção Ofensiva/Defensiva",
      });
    }
    if (impliedTeamTotals && ouLine !== null && Math.abs((expectedMarginHome ?? 0)) >= (event.sport === "basketball" ? 4 : 0.8)) {
      const focusHome = (expectedMarginHome ?? 0) >= 0;
      const teamName = focusHome ? event.home : event.away;
      const teamExp = focusHome ? impliedTeamTotals.home : impliedTeamTotals.away;
      const halfLine = Number((ouLine * 0.5).toFixed(1));
      const diffHalf = teamExp - halfLine;
      const pTeamOver = Number(logisticProb(diffHalf / (totalSigma * 0.38)).toFixed(4));
      const p = pTeamOver >= 0.5 ? pTeamOver : Number((1 - pTeamOver).toFixed(4));
      if (p >= 0.55) {
        ops.push({
          id: "ms-team-total",
          market: `Total Individual (${teamName})`,
          selection: `${teamName} ${pTeamOver >= 0.5 ? "Mais" : "Menos"} de ${halfLine}`,
          category: "Totais",
          probability: p,
          fairOdds: Number((1 / p).toFixed(2)),
          referenceLine: `Projeção ${teamExp}`,
          studyScore: Math.min(86, Math.round(48 + (p - 0.5) * 80)),
          confidenceLabel: p >= 0.61 ? "Forte" : "Consistente",
          thesis: `Decomposição ofensiva aponta ${teamName} com ~${teamExp} pontos/golos esperados vs referência ${halfLine}.`,
          basisLabel: "Cisão Ofensiva",
        });
      }
    }
    if (event.sport === "tennis" && markovSets) {
      const overSetsProb = Number(
        Math.max(
          0.22,
          Math.min(
            0.76,
            1 - markovSets.setHome * markovSets.setHome - markovSets.setAway * markovSets.setAway + 0.06
          )
        ).toFixed(4)
      );
      const isOverSets = overSetsProb >= 0.52;
      const p = isOverSets ? overSetsProb : Number((1 - overSetsProb).toFixed(4));
      ops.push({
        id: "ms-tennis-sets",
        market: isOverSets ? (isTennisBo5 ? "Mais de 3,5 sets" : "Mais de 2,5 sets") : (isTennisBo5 ? "Menos de 3,5 sets" : "Menos de 2,5 sets"),
        selection: isOverSets ? "Encontro disputado em sets adicionais" : "Decisão direta em sets mínimos",
        category: "Parciais / Sets",
        probability: p,
        fairOdds: Number((1 / p).toFixed(2)),
        referenceLine: `${markovSets.expectedSets.toFixed(2)} sets esp.`,
        studyScore: Math.min(86, Math.round(52 + (p - 0.5) * 70)),
        confidenceLabel: p >= 0.6 ? "Forte" : "Consistente",
        thesis: `Cadeia Markov BO${isTennisBo5 ? 5 : 3} estima ~${markovSets.expectedSets.toFixed(2)} sets esperados com probabilidade de set ${(markovSets.setHome * 100).toFixed(1)}% / ${(markovSets.setAway * 100).toFixed(1)}%.`,
        basisLabel: `Markov BO${isTennisBo5 ? 5 : 3}`,
      });
    }

    ops.sort((a, b) => b.studyScore - a.studyScore);
    const spreadAnalysis =
      spreadParsed && spreadCoverHomeProb !== null
        ? `Spread ${event.odds?.details}: prob. cobertura Casa ${(spreadCoverHomeProb * 100).toFixed(1)}% (margem esp. ${expectedMarginHome !== null && expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome?.toFixed(1) ?? "—"}).`
        : null;
    const totalsAnalysis =
      projectedTotal !== null && ouLine !== null && overProbModel !== null
        ? `Projeção ${projectedTotal} vs linha ${ouLine} (${overProbModel >= 0.5 ? `Mais ${(overProbModel * 100).toFixed(1)}%` : `Menos ${((1 - overProbModel) * 100).toFixed(1)}%`}).`
        : null;

    if (ops.length > 0 || spreadAnalysis || totalsAnalysis) {
      preMatchStudy = {
        sportLabel: SPORT_LABELS_PT[event.sport] ?? event.sport,
        projectedTotal,
        expectedMarginHome,
        spreadAnalysis,
        totalsAnalysis,
        tacticalSummary:
          ops[0]?.thesis ??
          "Análise exploratória com base em classificação oficial e mercado publicado.",
        bestPick: ops[0] ?? null,
        topOpportunities: ops.slice(0, 4),
        validationStatus: "unvalidated",
      };
    }
  }

  return {
    reliabilityScore,
    reliabilityBreakdown,
    favorite,
    modelProbHome,
    modelProbAway,
    pythagoreanProbHome,
    edgeHome,
    edgeAway,
    exploratoryEdge,
    bestPlay,
    bestEdge,
    expectedValue,
    kellyFraction,
    paceNote,
    basis,
    markovSets,
    agentCouncil,
    specializedCouncil,
    fullCouncil,
    consensusHomePct,
    decorrelatedConsensus,
    precisionShield,
    qualityGate: finalGate,
    supervisor,
    telemetrySummary: telemetry.comparisonsCount > 0 ? telemetry : null,
    lineSignals:
      mlSteamHomePp !== null || spreadLineDelta !== null || Math.abs(totalLineDelta) >= 0.5
        ? {
            mlSteamHomePp,
            spreadMove: spreadLineDelta,
            totalMove: Math.abs(totalLineDelta) >= 0.5 ? totalLineDelta : null,
          }
        : null,
    impliedTeamTotals,
    preMatchStudy,
    liveStudy,
    validationStatus: valReport?.eligible ? "validated" : "unvalidated",
    recommendationStatus: isValidatedEligible
      ? "validated_ready"
      : modelProbHome !== null && hasOdds
        ? "blocked_unvalidated"
        : "insufficient_data",
  };
}

function parseMultiSportElapsedFraction(event: MultiSportEvent): number | null {
  const detail = event.detail ?? "";
  const linesCount = event.linescores?.home.length ?? 0;

  if (event.sport === "basketball") {
    const isCollege = /ncaa/i.test(event.competition);
    if (/\b(?:HT|Halftime|Intervalo)\b/i.test(detail)) return 0.5;
    const qMatch = detail.match(/Q([1-4])\s+(\d{1,2}):(\d{2})/i);
    if (qMatch) {
      const q = Number(qMatch[1]);
      const qLen = event.competition === "WNBA" ? 10 : 12;
      const rem = Number(qMatch[2]) + Number(qMatch[3]) / 60;
      const elapsedMin = Math.max(1, (q - 1) * qLen + Math.max(0, qLen - rem));
      return Math.min(0.97, Math.max(0.08, elapsedMin / (qLen * 4)));
    }
    const halfMatch = detail.match(/(1st|2nd)\s+(\d{1,2}):(\d{2})/i);
    if (halfMatch || isCollege) {
      const h = halfMatch?.[1]?.toLowerCase() === "2nd" ? 2 : 1;
      if (halfMatch) {
        const rem = Number(halfMatch[2]) + Number(halfMatch[3]) / 60;
        const elapsedMin = Math.max(1, (h - 1) * 20 + Math.max(0, 20 - rem));
        return Math.min(0.97, Math.max(0.08, elapsedMin / 40));
      }
    }
    if (linesCount > 0) {
      const totalPeriods = isCollege ? 2 : 4;
      return Math.min(0.95, Math.max(0.15, (linesCount - 0.35) / totalPeriods));
    }
    return null;
  }

  if (event.sport === "hockey" || event.sport === "american-football") {
    const periodsTotal = event.sport === "hockey" ? 3 : 4;
    const perMin = event.sport === "hockey" ? 20 : 15;
    const pMatch = detail.match(
      /(?:Q|P)?([1-4])(?:st|nd|rd|th)?\s+(\d{1,2}):(\d{2})/i
    );
    if (pMatch) {
      const p = Number(pMatch[1]);
      const rem = Number(pMatch[2]) + Number(pMatch[3]) / 60;
      const elapsedMin = Math.max(1, (p - 1) * perMin + Math.max(0, perMin - rem));
      return Math.min(
        0.97,
        Math.max(0.08, elapsedMin / (periodsTotal * perMin))
      );
    }
    if (linesCount > 0) {
      return Math.min(
        0.95,
        Math.max(0.16, (linesCount - 0.35) / periodsTotal)
      );
    }
    return null;
  }

  if (event.sport === "handball" || event.sport === "futsal") {
    if (/\b(?:HT|Intervalo|Halftime)\b/i.test(detail)) return 0.5;
    if (/2nd|2\.ª|2ª/i.test(detail)) return 0.7;
    if (/1st|1\.ª|1ª/i.test(detail)) return 0.3;
    return linesCount >= 2 ? 0.72 : linesCount === 1 ? 0.35 : 0.5;
  }

  if (event.sport === "baseball" && linesCount > 0) {
    return Math.min(0.96, Math.max(0.11, (linesCount - 0.35) / 9));
  }

  return null;
}

function buildMultiSportLiveStudy(
  event: MultiSportEvent,
  baseProbHome: number | null,
  markovSets: MultiSportAnalysis["markovSets"],
  priorTotalFromStandings: number | null = null,
  summary: MultiSportEventSummary | null = null,
  expectedMarginHome: number | null = null,
  standings: MultiSportStandings | null = null,
  tennisBestOf: 3 | 5 = 3
): MultiSportLiveStudy | null {
  if (event.phase !== "in") return null;

  const hScoreNum = Number(event.homeScore);
  const aScoreNum = Number(event.awayScore);
  const sumArr = (arr: string[]) =>
    arr.reduce((s, v) => s + (Number.isFinite(Number(v)) ? Number(v) : 0), 0);
  const hNow = Number.isFinite(hScoreNum)
    ? hScoreNum
    : event.linescores
      ? sumArr(event.linescores.home)
      : 0;
  const aNow = Number.isFinite(aScoreNum)
    ? aScoreNum
    : event.linescores
      ? sumArr(event.linescores.away)
      : 0;

  if (event.sport === "tennis") {
    const hSets = (event.linescores?.home ?? [])
      .map((x) => Number(x))
      .filter(Number.isFinite);
    const aSets = (event.linescores?.away ?? [])
      .map((x) => Number(x))
      .filter(Number.isFinite);
    let homeSetsWon = 0;
    let awaySetsWon = 0;
    for (let i = 0; i < Math.min(hSets.length, aSets.length) - 1; i++) {
      if (hSets[i] > aSets[i]) homeSetsWon++;
      else if (aSets[i] > hSets[i]) awaySetsWon++;
    }
    const curIdx = Math.max(0, Math.min(hSets.length, aSets.length) - 1);
    const curH = hSets[curIdx] ?? 0;
    const curA = aSets[curIdx] ?? 0;
    const tiebreakZone = curH >= 5 && curA >= 5;
    const setProbHome = markovSets?.setHome ?? baseProbHome ?? 0.5;
    const curSetCondHome = Math.min(0.95, Math.max(0.05, setProbHome + (curH - curA) * 0.085));
    const setsNeeded = tennisBestOf === 5 ? 3 : 2;
    const winFromSets = (hw: number, aw: number): number => {
      if (hw >= setsNeeded) return 1;
      if (aw >= setsNeeded) return 0;
      return setProbHome * winFromSets(hw + 1, aw) + (1 - setProbHome) * winFromSets(hw, aw + 1);
    };
    const pHomeMatch = Math.min(
      0.94,
      Math.max(
        0.06,
        curSetCondHome * winFromSets(homeSetsWon + 1, awaySetsWon) +
          (1 - curSetCondHome) * winFromSets(homeSetsWon, awaySetsWon + 1)
      )
    );
    const priorH = baseProbHome ?? 0.5;
    const liveShiftPp = Number(((pHomeMatch - priorH) * 100).toFixed(1));
    const winnerHome = pHomeMatch >= 0.5;
    const winnerProb = Number(
      (winnerHome ? pHomeMatch : 1 - pHomeMatch).toFixed(4)
    );
    const overExtraSetsProb =
      homeSetsWon > 0 && awaySetsWon > 0
        ? 0.99
        : Number(
            Math.max(
              0.22,
              Math.min(
                0.78,
                1 -
                  Math.pow(setProbHome, setsNeeded) -
                  Math.pow(1 - setProbHome, setsNeeded) +
                  (tiebreakZone ? 0.12 : 0.08)
              )
            ).toFixed(4)
          );
    const ops: MultiSportLiveOpportunity[] = [
      {
        market: winnerHome ? `Vencedor: ${event.home}` : `Vencedor: ${event.away}`,
        selection: winnerHome ? event.home : event.away,
        basisLabel: `Markov BO${tennisBestOf} + Sets`,
        leaningProb: winnerProb,
        fairOdds: Number((1 / Math.max(0.05, winnerProb)).toFixed(2)),
        score: Math.round(58 + Math.abs(pHomeMatch - 0.5) * 65),
        note: `Sets ganhos ${homeSetsWon}–${awaySetsWon} · parcial atual ${curH}–${curA}${tiebreakZone ? " (zona de tie-break)" : ""} (${event.detail}).`,
      },
    ];
    if (homeSetsWon + awaySetsWon < tennisBestOf - 1) {
      ops.push({
        market:
          overExtraSetsProb >= 0.5
            ? `Mais de ${tennisBestOf === 5 ? "3,5" : "2,5"} sets`
            : `Menos de ${tennisBestOf === 5 ? "3,5" : "2,5"} sets`,
        selection:
          overExtraSetsProb >= 0.5
            ? "Encontro prolonga-se além do mínimo"
            : "Decisão direta sem ceder múltiplos sets",
        basisLabel: "Equilíbrio Markov",
        leaningProb:
          overExtraSetsProb >= 0.5
            ? overExtraSetsProb
            : Number((1 - overExtraSetsProb).toFixed(4)),
        fairOdds: Number(
          (
            1 /
            Math.max(0.05, overExtraSetsProb >= 0.5 ? overExtraSetsProb : 1 - overExtraSetsProb)
          ).toFixed(2)
        ),
        score: Math.round(55 + Math.abs(overExtraSetsProb - 0.5) * 50),
        note: `${markovSets ? `${markovSets.expectedSets.toFixed(2)} sets esperados` : "Parcial equilibrado"} com pressão no set ${curIdx + 1}${tiebreakZone ? " (tie-break provável)" : ""}.`,
      });
    }
    return {
      sportLabel: "Ténis",
      stateSummary: `Sets ${homeSetsWon}–${awaySetsWon} · Set atual ${curH}–${curA}${tiebreakZone ? " · Tie-break/decisão" : ""}`,
      paceLabel: tiebreakZone || Math.abs(curH - curA) <= 1 ? "Equilibrado" : "Acelerado",
      projectedTotal: null,
      liveWinProbHome: Number(pHomeMatch.toFixed(4)),
      liveShiftPp,
      momentumNote: `Desvio vs pré-jogo: ${liveShiftPp >= 0 ? "+" : ""}${liveShiftPp} pp para ${event.home}`,
      bestPick: ops[0] ?? null,
      topOpportunities: ops,
      validationStatus: "unvalidated",
    };
  }

  const elapsed = parseMultiSportElapsedFraction(event);
  const totalNow = hNow + aNow;
  const margin = hNow - aNow;
  const lineOu = event.odds?.overUnder ?? priorTotalFromStandings ?? null;
  let projectedTotal: number | null = null;
  let latePaceNote = "";
  if (elapsed !== null && elapsed > 0.08 && totalNow >= 0) {
    const rawProj = totalNow / elapsed;
    let baseProj =
      lineOu !== null
        ? elapsed * rawProj + (1 - elapsed) * (rawProj * 0.55 + lineOu * 0.45)
        : rawProj;
    if (event.sport === "hockey" && elapsed >= 0.88 && Math.abs(margin) >= 1 && Math.abs(margin) <= 2) {
      baseProj += 0.35;
      latePaceNote = " · inclui efeito baliza aberta";
    } else if (event.sport === "basketball" && elapsed >= 0.88 && Math.abs(margin) <= 6) {
      baseProj += 3.2;
      latePaceNote = " · inclui faltas táticas finais";
    } else if (event.sport === "basketball" && elapsed >= 0.78 && Math.abs(margin) >= 18) {
      baseProj = Math.max(totalNow, baseProj - 4.2);
      latePaceNote = " · ritmo reduzido por vantagem ampla";
    }
    projectedTotal = Number(baseProj.toFixed(1));
  }

  const paceRatio = projectedTotal !== null && lineOu ? projectedTotal / lineOu : 1;
  const paceLabel: MultiSportLiveStudy["paceLabel"] =
    paceRatio >= 1.05 ? "Acelerado" : paceRatio <= 0.95 ? "Travado" : "Equilibrado";

  // Period-over-period momentum from linescores
  const momentumNote = (() => {
    const hArr = (event.linescores?.home ?? []).map((x) => Number(x)).filter(Number.isFinite);
    const aArr = (event.linescores?.away ?? []).map((x) => Number(x)).filter(Number.isFinite);
    const n = Math.min(hArr.length, aArr.length);
    if (n < 2) return null;
    const lastDiff = hArr[n - 1] - aArr[n - 1];
    const prevDiff = hArr[n - 2] - aArr[n - 2];
    const swing = lastDiff - prevDiff;
    if (Math.abs(lastDiff) >= 3 || Math.abs(swing) >= 4) {
      const dom = lastDiff >= 0 ? event.home : event.away;
      return `Parcial ${n} (${hArr[n - 1]}–${aArr[n - 1]}) favorece ${dom} (${swing >= 0 ? "+" : ""}${swing} vs parcial anterior)`;
    }
    return `Parcial ${n} equilibrado (${hArr[n - 1]}–${aArr[n - 1]})`;
  })();

  const boxscoreSignal = (() => {
    const stats = summary?.teamStats ?? [];
    if (!stats.length) return { homeEdge: 0, note: "" };
    const findPct = (regex: RegExp) => {
      const row = stats.find((s) => regex.test(s.name));
      if (!row) return null;
      const h = parseNum(row.home);
      const a = parseNum(row.away);
      return h !== null && a !== null ? { name: row.name, h, a } : null;
    };
    const fg = findPct(/lançamento|field goal|fg%/i);
    const threePt = findPct(/3.?point|triplos|3p%/i);
    const reb = findPct(/rebound|ressalt|resalt|rebot/i);
    const tov = findPct(/turnover|perdas de bola|perdas de posse/i);
    const sog = findPct(/remates à baliza|shots on goal/i);
    const yards = findPct(/jardas totais|total yards/i);
    let edge = 0;
    const notes: string[] = [];
    if (fg) {
      const diff = fg.h - fg.a;
      edge += Math.max(-0.04, Math.min(0.04, diff * 0.004));
      if (Math.abs(diff) >= 4) notes.push(`${fg.name} ${fg.h.toFixed(1)}% vs ${fg.a.toFixed(1)}%`);
    }
    if (threePt) {
      const diff = threePt.h - threePt.a;
      edge += Math.max(-0.025, Math.min(0.025, diff * 0.002));
      if (Math.abs(diff) >= 6) notes.push(`3P ${threePt.h.toFixed(0)}%–${threePt.a.toFixed(0)}%`);
    }
    if (reb) {
      const diff = reb.h - reb.a;
      edge += Math.max(-0.025, Math.min(0.025, diff * 0.0025));
      if (Math.abs(diff) >= 6) notes.push(`Ressaltos ${reb.h}–${reb.a}`);
    }
    if (tov) {
      const diff = tov.a - tov.h;
      edge += Math.max(-0.025, Math.min(0.025, diff * 0.004));
      if (Math.abs(diff) >= 4) notes.push(`Perdas ${tov.h}–${tov.a}`);
    }
    if (sog) {
      const diff = sog.h - sog.a;
      edge += Math.max(-0.045, Math.min(0.045, diff * 0.0045));
      if (Math.abs(diff) >= 4) notes.push(`Remates ${sog.h}–${sog.a}`);
    }
    if (yards) {
      const diff = yards.h - yards.a;
      edge += Math.max(-0.045, Math.min(0.045, diff * 0.0004));
      if (Math.abs(diff) >= 50) notes.push(`Jardas ${yards.h}–${yards.a}`);
    }
    return { homeEdge: Math.max(-0.075, Math.min(0.075, edge)), note: notes.join(" · ") };
  })();

  const ops: MultiSportLiveOpportunity[] = [];
  if (projectedTotal !== null && lineOu !== null) {
    const diff = projectedTotal - lineOu;
    const isOver = diff >= 0;
    const scale =
      event.sport === "basketball"
        ? 18
        : event.sport === "hockey" || event.sport === "futsal"
          ? 1.8
          : 7;
    const prob = Number(
      Math.min(0.84, Math.max(0.51, 0.5 + (Math.abs(diff) / scale) * 0.34)).toFixed(4)
    );
    ops.push({
      market: isOver ? `Mais de ${lineOu}` : `Menos de ${lineOu}`,
      selection: isOver
        ? `Mais de ${lineOu} pontos/golos`
        : `Menos de ${lineOu} pontos/golos`,
      basisLabel: event.odds?.overUnder ? "Ritmo em direto vs Mais/Menos" : "Ritmo vs médias liga",
      leaningProb: prob,
      fairOdds: Number((1 / prob).toFixed(2)),
      score: Math.min(
        92,
        Math.round(54 + (Math.abs(diff) / scale) * 38 + (elapsed ?? 0.3) * 14)
      ),
      note: `Total atual ${totalNow} (${Math.round((elapsed ?? 0.5) * 100)}% decorrido) projeta ~${projectedTotal} vs referência ${lineOu}${latePaceNote}.`,
    });
  }

  const baseH = baseProbHome ?? event.odds?.fairHome ?? 0.5;
  const marginScale =
    event.sport === "basketball"
      ? 18
      : event.sport === "american-football"
        ? 14
        : event.sport === "handball"
          ? 6
          : 2.8;
  const liveWinHome = Math.min(
    0.92,
    Math.max(
      0.08,
      0.5 +
        (baseH - 0.5) * (1 - (elapsed ?? 0.4) * 0.7) +
        (margin / marginScale) * (0.25 + (elapsed ?? 0.4) * 0.35) +
        boxscoreSignal.homeEdge
    )
  );
  const liveShiftPp = Number(((liveWinHome - baseH) * 100).toFixed(1));
  const homeLeads = liveWinHome >= 0.5;
  const mlProb = Number((homeLeads ? liveWinHome : 1 - liveWinHome).toFixed(4));
  if (mlProb >= 0.52 && mlProb <= 0.88) {
    ops.push({
      market: homeLeads ? `Vencedor Casa (${event.home})` : `Vencedor Fora (${event.away})`,
      selection: homeLeads ? `Vitória ${event.home}` : `Vitória ${event.away}`,
      basisLabel: summary?.teamStats.length ? "Diferencial + Boxscore + Prior" : "Diferencial + Prior",
      leaningProb: mlProb,
      fairOdds: Number((1 / mlProb).toFixed(2)),
      score: Math.min(90, Math.round(52 + (mlProb - 0.5) * 85)),
      note: `Parcial ${hNow}–${aNow} (${event.detail})${boxscoreSignal.note ? ` · ${boxscoreSignal.note}` : ""} sustenta tendência para ${homeLeads ? event.home : event.away}.`,
    });
  }

  const liveSpreadParsed = parseSpreadDetail(event.odds?.details, event, standings);
  if (liveSpreadParsed && elapsed !== null && elapsed > 0.08 && event.odds?.details) {
    const homeLine =
      liveSpreadParsed.teamSide === "home" ? liveSpreadParsed.line : -liveSpreadParsed.line;
    const remMarginEst = (expectedMarginHome ?? 0) * Math.max(0, 1 - elapsed) + boxscoreSignal.homeEdge * marginScale * 0.5;
    const projectedFinalMarginHome = margin + remMarginEst;
    const spreadEdgeHome = projectedFinalMarginHome + homeLine;
    const liveSpreadSigma =
      event.sport === "basketball"
        ? 11.5
        : event.sport === "american-football"
          ? 13.5
          : event.sport === "hockey"
            ? 1.95
            : 5.5;
    const remScale = Math.max(0.32, Math.sqrt(Math.max(0.08, 1 - elapsed * 0.78)));
    const pSpreadHome = logisticProb(spreadEdgeHome / (liveSpreadSigma * 0.55 * remScale));
    const coverHome = pSpreadHome >= 0.5;
    const spreadProb = Number((coverHome ? pSpreadHome : 1 - pSpreadHome).toFixed(4));
    if (spreadProb >= 0.54 && spreadProb <= 0.88) {
      const awayLine = -homeLine;
      const fmtLine = (n: number) => (n > 0 ? `+${n}` : String(n));
      const targetLine = coverHome ? fmtLine(homeLine) : fmtLine(awayLine);
      ops.push({
        market: `Handicap ao vivo (${coverHome ? event.home : event.away})`,
        selection: `${coverHome ? event.home : event.away} cobre ${targetLine}`,
        basisLabel: summary?.teamStats.length ? "Margem live + Boxscore" : "Margem live vs Spread",
        leaningProb: spreadProb,
        fairOdds: Number((1 / spreadProb).toFixed(2)),
        score: Math.min(89, Math.round(50 + (spreadProb - 0.5) * 82)),
        note: `Margem atual ${margin >= 0 ? "+" : ""}${margin} projeta ${projectedFinalMarginHome >= 0 ? "+" : ""}${projectedFinalMarginHome.toFixed(1)} vs ${event.odds.details}.`,
      });
    }
  }

  ops.sort((a, b) => b.score - a.score);
  return {
    sportLabel: SPORT_LABELS_PT[event.sport] ?? event.sport,
    stateSummary:
      projectedTotal !== null
        ? `Marcador ${hNow}–${aNow} · Ritmo projeta ${projectedTotal}${lineOu ? ` vs linha ${lineOu}` : ""}`
        : `Marcador ${hNow}–${aNow} · ${event.detail}`,
    paceLabel,
    projectedTotal,
    liveWinProbHome: Number(liveWinHome.toFixed(4)),
    liveShiftPp,
    momentumNote,
    bestPick: ops[0] ?? null,
    topOpportunities: ops,
    validationStatus: "unvalidated",
  };
}
