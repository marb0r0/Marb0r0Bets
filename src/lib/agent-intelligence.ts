import type {
  AgentConsensusVote,
  LiveMatchAgentReport,
  MatchAgentContext,
  MatchAgentReport,
} from "./agent-engine.ts";
import { forecastProbabilities, type MatchView } from "./football.ts";

export type ConvictionTier = "A+" | "A" | "B" | "C" | "D";

export type AgentPillarId =
  | "structural"
  | "form"
  | "market"
  | "goals"
  | "context"
  | "risk";

export type AgentPillarScore = {
  id: AgentPillarId;
  label: string;
  score: number;
  voteLeader: "1" | "X" | "2" | "neutro";
  activeCount: number;
  summary: string;
};

export type CredibilityInterval = {
  outcome: "1" | "X" | "2";
  centerProb: number;
  lowProb: number;
  highProb: number;
  halfWidthPp: number;
  sampleLabel: string;
};

export type FamilyCouncilPulse = {
  family: string;
  total: number;
  decisive: number;
  topVote: "1" | "X" | "2" | "neutro";
  alignmentPct: number;
};

export type CertaintyCheck = {
  id: "sample" | "consensus" | "polarization" | "market" | "integrity" | "context";
  label: string;
  passed: boolean;
  detail: string;
};

export type CertaintyVerdict =
  | "Alta Certeza"
  | "Certeza Moderada"
  | "Certeza Insuficiente";

export type SuperiorAgentSynthesis = {
  mode: "pre" | "live";
  convictionTier: ConvictionTier;
  convictionLabel:
    | "Convicção Institucional"
    | "Sinal Forte"
    | "Tático / Seletivo"
    | "Observação"
    | "Abster";
  convictionScore: number;
  shannonEntropy: number;
  polarizationIndex: number;
  topOutcome: "1" | "X" | "2" | null;
  consensusPct: number;
  credibilityInterval: CredibilityInterval;
  pillars: AgentPillarScore[];
  familyCouncil: FamilyCouncilPulse[];
  dominantThesis: string;
  devilsAdvocate: string;
  certaintyChecks: CertaintyCheck[];
  certaintyGatesPassed: number;
  certaintyGatesTotal: number;
  certaintyFloorProb: number;
  certaintyVerdict: CertaintyVerdict;
};

const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, n));

const PILLAR_DEFS: Array<{
  id: AgentPillarId;
  label: string;
  keywords: string[];
}> = [
  {
    id: "structural",
    label: "Estrutural & xG",
    keywords: [
      "estrutur",
      "poisson",
      "dixon",
      "elo",
      "xg",
      "zip",
      "weibull",
      "força",
      "bivariad",
      "base",
      "regress",
      "históric",
    ],
  },
  {
    id: "form",
    label: "Forma & Fadiga",
    keywords: [
      "forma",
      "moment",
      "fadiga",
      "descanso",
      "h2h",
      "confronto",
      "recên",
      "sequênc",
      "casa",
      "fora",
      "calend",
      "pressão",
    ],
  },
  {
    id: "market",
    label: "Mercado & Preço",
    keywords: [
      "mercad",
      "odd",
      "shin",
      "linha",
      "clv",
      "valor",
      "ev",
      "fecho",
      "preço",
      "steam",
      "liquidez",
      "book",
      "overround",
    ],
  },
  {
    id: "goals",
    label: "Golos & Tempo",
    keywords: [
      "golo",
      "btts",
      "over",
      "under",
      "handicap",
      "ritmo",
      "pace",
      "finaliz",
      "remat",
      "ataque",
      "defes",
      "posse",
    ],
  },
  {
    id: "context",
    label: "Contexto & Onzes",
    keywords: [
      "context",
      "onze",
      "lineup",
      "titular",
      "classif",
      "motiv",
      "baixa",
      "les",
      "árbitr",
      "clima",
      "meteo",
      "escal",
      "disciplin",
      "cart",
    ],
  },
  {
    id: "risk",
    label: "Risco & Calibração",
    keywords: [
      "risc",
      "calibr",
      "supervis",
      "integrid",
      "volatil",
      "kelly",
      "entrop",
      "amostra",
      "var",
      "brier",
      "auditor",
      "protec",
    ],
  },
];

function classifyVotePillar(v: AgentConsensusVote): AgentPillarId {
  const hay = `${v.family} ${v.agent} ${v.reason}`.toLowerCase();
  for (const def of PILLAR_DEFS) {
    if (def.keywords.some((kw) => hay.includes(kw))) {
      return def.id;
    }
  }
  return "structural";
}

function computeEntropyAndPolarization(votes: AgentConsensusVote[]): {
  shannonEntropy: number;
  polarizationIndex: number;
  counts: { "1": number; X: number; "2": number; neutro: number };
  topOutcome: "1" | "X" | "2" | null;
  consensusPct: number;
} {
  const counts = { "1": 0, X: 0, "2": 0, neutro: 0 };
  for (const v of votes) {
    if (v.status === "waiting") {
      counts.neutro += 1;
    } else if (v.vote === "1" || v.vote === "X" || v.vote === "2") {
      counts[v.vote] += 1;
    } else {
      counts.neutro += 1;
    }
  }
  const decisiveTotal = counts["1"] + counts.X + counts["2"];
  if (decisiveTotal === 0) {
    return {
      shannonEntropy: 1,
      polarizationIndex: 0,
      counts,
      topOutcome: null,
      consensusPct: 0,
    };
  }

  const shares = [counts["1"] / decisiveTotal, counts.X / decisiveTotal, counts["2"] / decisiveTotal];
  let entropy = 0;
  for (const p of shares) {
    if (p > 0) entropy -= p * Math.log(p);
  }
  const normalizedEntropy = clamp(entropy / Math.log(3), 0, 1);

  const sorted = (
    [
      ["1", counts["1"]],
      ["X", counts.X],
      ["2", counts["2"]],
    ] as Array<["1" | "X" | "2", number]>
  ).sort((a, b) => b[1] - a[1]);

  const top = sorted[0];
  const runnerUp = sorted[1];
  const topTwoSum = top[1] + runnerUp[1];
  // 0 if runnerUp == 0, 100 if top == runnerUp (deadlocked split)
  const polarizationIndex =
    topTwoSum > 0 ? clamp(Math.round((2 * runnerUp[1] / topTwoSum) * 100), 0, 100) : 0;

  return {
    shannonEntropy: Number(normalizedEntropy.toFixed(3)),
    polarizationIndex,
    counts,
    topOutcome: top[1] > 0 ? top[0] : null,
    consensusPct: Number(((top[1] / decisiveTotal) * 100).toFixed(1)),
  };
}

function buildFamilyCouncil(votes: AgentConsensusVote[]): FamilyCouncilPulse[] {
  const byFamily = new Map<
    string,
    { total: number; decisive: number; counts: { "1": number; X: number; "2": number } }
  >();
  for (const v of votes) {
    const fam = v.family || "Geral";
    const entry = byFamily.get(fam) ?? {
      total: 0,
      decisive: 0,
      counts: { "1": 0, X: 0, "2": 0 },
    };
    entry.total += 1;
    if (v.status !== "waiting" && (v.vote === "1" || v.vote === "X" || v.vote === "2")) {
      entry.decisive += 1;
      entry.counts[v.vote] += 1;
    }
    byFamily.set(fam, entry);
  }

  return Array.from(byFamily.entries())
    .map(([family, entry]) => {
      const ordered = (
        [
          ["1", entry.counts["1"]],
          ["X", entry.counts.X],
          ["2", entry.counts["2"]],
        ] as Array<["1" | "X" | "2", number]>
      ).sort((a, b) => b[1] - a[1]);
      const topVote: "1" | "X" | "2" | "neutro" =
        ordered[0][1] > 0 ? ordered[0][0] : "neutro";
      const alignmentPct =
        entry.decisive > 0 ? Math.round((ordered[0][1] / entry.decisive) * 100) : 0;
      return {
        family,
        total: entry.total,
        decisive: entry.decisive,
        topVote,
        alignmentPct,
      };
    })
    .sort((a, b) => b.decisive - a.decisive || b.alignmentPct - a.alignmentPct)
    .slice(0, 6);
}

function buildPillarScores(
  votes: AgentConsensusVote[],
  topOutcome: "1" | "X" | "2" | null,
  baselineByPillar: Record<AgentPillarId, number>,
  summaryHint: Record<AgentPillarId, string>
): AgentPillarScore[] {
  const grouped = new Map<AgentPillarId, AgentConsensusVote[]>();
  for (const def of PILLAR_DEFS) grouped.set(def.id, []);
  for (const v of votes) {
    const id = classifyVotePillar(v);
    grouped.get(id)!.push(v);
  }

  return PILLAR_DEFS.map((def) => {
    const list = grouped.get(def.id) ?? [];
    const counts = { "1": 0, X: 0, "2": 0, neutro: 0 };
    let confSum = 0;
    let decisiveCount = 0;
    let alignedCount = 0;

    for (const v of list) {
      if (v.status === "waiting" || v.vote === "neutro") {
        counts.neutro += 1;
      } else {
        counts[v.vote] += 1;
        decisiveCount += 1;
        confSum += clamp(v.confidence, 0, 100);
        if (topOutcome && v.vote === topOutcome) alignedCount += 1;
      }
    }

    const leaderEntry = (
      [
        ["1", counts["1"]],
        ["X", counts.X],
        ["2", counts["2"]],
      ] as Array<["1" | "X" | "2", number]>
    ).sort((a, b) => b[1] - a[1])[0];

    const voteLeader: "1" | "X" | "2" | "neutro" =
      leaderEntry[1] > 0 ? leaderEntry[0] : "neutro";

    const alignmentRatio = decisiveCount > 0 ? alignedCount / decisiveCount : 0.45;
    const avgConf = decisiveCount > 0 ? confSum / decisiveCount : 48;
    const coverageBoost = Math.min(10, list.length * 1.4);
    const rawScore =
      baselineByPillar[def.id] * 0.48 +
      alignmentRatio * 100 * 0.32 +
      avgConf * 0.2 +
      coverageBoost * 0.4;

    return {
      id: def.id,
      label: def.label,
      score: clamp(Math.round(rawScore), 15, 98),
      voteLeader,
      activeCount: list.length,
      summary: summaryHint[def.id],
    };
  });
}

function classifyConviction(
  score: number,
  blocked: boolean,
  hasTopOutcome: boolean
): {
  tier: ConvictionTier;
  label: SuperiorAgentSynthesis["convictionLabel"];
} {
  if (blocked || !hasTopOutcome) {
    return { tier: "D", label: "Abster" };
  }
  if (score >= 82) return { tier: "A+", label: "Convicção Institucional" };
  if (score >= 70) return { tier: "A", label: "Sinal Forte" };
  if (score >= 56) return { tier: "B", label: "Tático / Seletivo" };
  if (score >= 42) return { tier: "C", label: "Observação" };
  return { tier: "D", label: "Abster" };
}

function buildCredibilityInterval(
  outcome: "1" | "X" | "2",
  centerProb: number,
  polarizationIndex: number,
  reliabilityScore: number,
  historicalMatches: number,
  decisiveVotes: number
): CredibilityInterval {
  const p = clamp(centerProb, 0.04, 0.96);
  // Effective sample N reflects match history + active agent independence
  const effectiveN = clamp(
    historicalMatches + Math.min(40, decisiveVotes) * 1.4,
    15,
    160
  );
  const binomialSe = Math.sqrt((p * (1 - p)) / effectiveN);
  const polarizationPenalty = (polarizationIndex / 100) * 0.048;
  const reliabilityPenalty = ((100 - clamp(reliabilityScore, 0, 100)) / 100) * 0.036;
  const halfWidth = clamp(1.28 * binomialSe + polarizationPenalty + reliabilityPenalty, 0.024, 0.16);

  return {
    outcome,
    centerProb: p,
    lowProb: clamp(p - halfWidth, 0.02, 0.96),
    highProb: clamp(p + halfWidth, 0.04, 0.98),
    halfWidthPp: Number((halfWidth * 100).toFixed(1)),
    sampleLabel:
      historicalMatches >= 50
        ? `Amostra madura (${historicalMatches}j)`
        : historicalMatches > 0
          ? `Amostra moderada (${historicalMatches}j)`
          : "Forma recente",
  };
}

function resolveCertaintyVerdict(
  passed: number,
  tier: ConvictionTier,
  polarizationIndex: number
): CertaintyVerdict {
  if (
    passed >= 5 &&
    (tier === "A+" || tier === "A") &&
    polarizationIndex <= 30
  ) {
    return "Alta Certeza";
  }
  if (passed >= 3 && tier !== "D") {
    return "Certeza Moderada";
  }
  return "Certeza Insuficiente";
}

export function synthesizePreMatchCouncil(
  match: MatchView,
  report: MatchAgentReport,
  context?: MatchAgentContext | null
): SuperiorAgentSynthesis {
  const votes = report.agentConsensus.votes;
  const { shannonEntropy, polarizationIndex, counts, topOutcome: voteTop, consensusPct } =
    computeEntropyAndPolarization(votes);

  const probs = report.probabilities ?? forecastProbabilities(match);
  const modelOrdered = (
    [
      ["1", probs.home],
      ["X", probs.draw],
      ["2", probs.away],
    ] as Array<["1" | "X" | "2", number]>
  ).sort((a, b) => b[1] - a[1]);

  const targetOutcome = voteTop ?? report.recommendation.targetOutcome ?? modelOrdered[0][0];
  const centerProb =
    targetOutcome === "1" ? probs.home : targetOutcome === "X" ? probs.draw : probs.away;

  const decisiveVotes = counts["1"] + counts.X + counts["2"];
  const trustScore = report.trustDiagnostics?.overallTrustScore ?? report.reliabilityScore;
  const agreementPct =
    report.trustDiagnostics?.crossModelAgreementPct ??
    (match.consensus ? match.consensus.marketAgreement * 100 : 62);
  const ev = report.preMatchStudy?.bestPick?.expectedValue ?? report.recommendation.expectedValue;
  const studyScore = report.preMatchStudy?.bestPick?.studyScore ?? 58;

  const hasContext = Boolean(context?.standings || context?.lineups || context?.availability);
  const contextScore =
    report.reliabilityBreakdown?.contextScore !== undefined
      ? clamp((report.reliabilityBreakdown.contextScore / 20) * 100, 20, 98)
      : hasContext
        ? 72
        : 38;

  const goalBalance = clamp(
    54 +
      (report.goalProfile.expectedTotal >= 2.2 ? 18 : 10) +
      (report.goalProfile.over25Prob !== null
        ? Math.abs(report.goalProfile.over25Prob - 0.5) * 35
        : 6),
    25,
    96
  );

  const baselineByPillar: Record<AgentPillarId, number> = {
    structural: clamp(
      50 + Math.min(30, report.historicalMatches * 0.45) + Math.abs(probs.home - probs.away) * 38,
      30,
      96
    ),
    form: clamp(
      52 + Math.abs((report.formAnalysis?.home?.weightedFormScore ?? 0.5) - (report.formAnalysis?.away?.weightedFormScore ?? 0.5)) * 65,
      28,
      95
    ),
    market: clamp(
      (agreementPct * 0.65) + (ev !== null ? clamp(22 + ev * 180, 5, 40) : 14),
      25,
      96
    ),
    goals: goalBalance,
    context: contextScore,
    risk: clamp(
      trustScore * 0.85 - (report.blockingFlags.length * 14) - (report.trustDiagnostics?.consensusFractured ? 12 : 0),
      18,
      96
    ),
  };

  const summaryHint: Record<AgentPillarId, string> = {
    structural: `xG ${match.homeXg.toFixed(2)}–${match.awayXg.toFixed(2)} (${report.historicalMatches}j)`,
    form: `Momentum ${((report.formAnalysis?.home?.weightedFormScore ?? 0.5) * 100).toFixed(0)}% vs ${((report.formAnalysis?.away?.weightedFormScore ?? 0.5) * 100).toFixed(0)}%`,
    market:
      ev !== null
        ? `Acordo ${agreementPct.toFixed(0)}% · EV ${ev >= 0 ? "+" : ""}${(ev * 100).toFixed(1)}%`
        : `Acordo modelo-mercado ${agreementPct.toFixed(0)}%`,
    goals: `Total esp. ${report.goalProfile.expectedTotal.toFixed(2)} golos`,
    context: hasContext ? "Standings/contexto ativo" : "Sem enriquecimento completo",
    risk: `${report.trustDiagnostics?.calibrationHealth ?? "provisória"} · Trust ${trustScore}/100`,
  };

  const pillars = buildPillarScores(votes, targetOutcome, baselineByPillar, summaryHint);
  const avgPillar =
    pillars.reduce((sum, p) => sum + p.score, 0) / Math.max(1, pillars.length);

  const blocked =
    report.blockingFlags.length > 0 ||
    report.preMatchStudy?.status === "bloqueado" ||
    report.recommendation.action === "nao_apostar";

  const convictionScore = clamp(
    Math.round(
      consensusPct * 0.34 +
        trustScore * 0.28 +
        avgPillar * 0.22 +
        studyScore * 0.16 -
        polarizationIndex * 0.22 -
        (report.blockingFlags.length * 12)
    ),
    12,
    98
  );

  const { tier, label } = classifyConviction(convictionScore, blocked, Boolean(targetOutcome));

  const credibilityInterval = buildCredibilityInterval(
    targetOutcome,
    centerProb,
    polarizationIndex,
    report.reliabilityScore,
    report.historicalMatches,
    decisiveVotes
  );

  const opposingVotes = votes
    .filter(
      (v) =>
        v.status !== "waiting" &&
        v.vote !== "neutro" &&
        targetOutcome !== null &&
        v.vote !== targetOutcome
    )
    .sort((a, b) => b.confidence - a.confidence);

  const bestPickText = report.preMatchStudy?.bestPick
    ? `${report.preMatchStudy.bestPick.market} (${report.preMatchStudy.bestPick.selection}, ${(report.preMatchStudy.bestPick.probability * 100).toFixed(1)}%)`
    : `${targetOutcome} (${(centerProb * 100).toFixed(1)}%)`;

  const dominantThesis = `${counts[targetOutcome]} de ${decisiveVotes} agentes ativos convergem em "${targetOutcome}" (${consensusPct.toFixed(0)}% consenso · entropia ${shannonEntropy.toFixed(2)}), sustentado em ${bestPickText} com intervalo crível ${(credibilityInterval.lowProb * 100).toFixed(1)}%–${(credibilityInterval.highProb * 100).toFixed(1)}%.`;

  const counterSignals: string[] = [];
  if (opposingVotes.length > 0) {
    counterSignals.push(
      `${opposingVotes.length} agente(s) divergem (${opposingVotes[0].agent} vota "${opposingVotes[0].vote}": ${opposingVotes[0].reason})`
    );
  }
  if (report.blockingFlags.length > 0) {
    counterSignals.push(`Bloqueios ativos: ${report.blockingFlags[0]}`);
  }
  if (report.trustDiagnostics?.activeRisks.length) {
    counterSignals.push(`Risco de auditoria: ${report.trustDiagnostics.activeRisks[0]}`);
  }
  if (ev !== null && ev < 0) {
    counterSignals.push(`Preço sem vantagem matemática (EV ${(ev * 100).toFixed(1)}%)`);
  }
  if (report.historicalMatches < 20) {
    counterSignals.push(`Amostra histórica curta (${report.historicalMatches} jogos) alarga a banda ±${credibilityInterval.halfWidthPp} p.p.`);
  }

  const devilsAdvocate =
    counterSignals.length > 0
      ? counterSignals.slice(0, 2).join(" · ")
      : `Sem dissidência material nos ${decisiveVotes} agentes ativos; principal cautela é a variância natural de futebol (±${credibilityInterval.halfWidthPp} p.p.).`;

  const hasVerifiedContext = Boolean(
    context?.standings || context?.lineups?.home || context?.lineups?.away || context?.availability
  );
  const integrityClean =
    report.blockingFlags.length === 0 &&
    !report.trustDiagnostics?.targetMarketDegraded &&
    report.trustDiagnostics?.calibrationHealth !== "degradada";

  const certaintyChecks: CertaintyCheck[] = [
    {
      id: "sample",
      label: "Amostra Histórica",
      passed: report.historicalMatches >= 30,
      detail: `${report.historicalMatches}j (meta ≥30j)`,
    },
    {
      id: "consensus",
      label: "Consenso Agentes",
      passed: consensusPct >= 70,
      detail: `${consensusPct.toFixed(0)}% (meta ≥70%)`,
    },
    {
      id: "polarization",
      label: "Baixa Polarização",
      passed: polarizationIndex <= 35,
      detail: `${polarizationIndex}% (limite ≤35%)`,
    },
    {
      id: "market",
      label: "Alinhamento Mercado",
      passed: agreementPct >= 80,
      detail: match.odds ? `Acordo ${agreementPct.toFixed(0)}% (meta ≥80%)` : "Sem odds bookmaker",
    },
    {
      id: "integrity",
      label: "Integridade & Calibração",
      passed: integrityClean,
      detail: integrityClean ? "Sem bloqueios ou degradação" : report.blockingFlags[0] ?? "Calibração degradada",
    },
    {
      id: "context",
      label: "Contexto ESPN",
      passed: hasVerifiedContext,
      detail: hasVerifiedContext ? "Standings/onzes carregados" : "Sem resumo ESPN ativo",
    },
  ];
  const certaintyGatesPassed = certaintyChecks.filter((c) => c.passed).length;

  return {
    mode: "pre",
    convictionTier: tier,
    convictionLabel: label,
    convictionScore,
    shannonEntropy,
    polarizationIndex,
    topOutcome: targetOutcome,
    consensusPct,
    credibilityInterval,
    pillars,
    familyCouncil: buildFamilyCouncil(votes),
    dominantThesis,
    devilsAdvocate,
    certaintyChecks,
    certaintyGatesPassed,
    certaintyGatesTotal: certaintyChecks.length,
    certaintyFloorProb: credibilityInterval.lowProb,
    certaintyVerdict: resolveCertaintyVerdict(certaintyGatesPassed, tier, polarizationIndex),
  };
}

export function synthesizeLiveCouncil(
  match: MatchView,
  liveReport: LiveMatchAgentReport
): SuperiorAgentSynthesis {
  const votes = liveReport.votes;
  const { shannonEntropy, polarizationIndex, counts, topOutcome: voteTop, consensusPct } =
    computeEntropyAndPolarization(votes);

  const fc = liveReport.forecast;
  const probs = fc
    ? { home: fc.probabilities.home, draw: fc.probabilities.draw, away: fc.probabilities.away }
    : match.modelRaw;

  const modelOrdered = (
    [
      ["1", probs.home],
      ["X", probs.draw],
      ["2", probs.away],
    ] as Array<["1" | "X" | "2", number]>
  ).sort((a, b) => b[1] - a[1]);

  const targetOutcome = voteTop ?? modelOrdered[0][0];
  const centerProb =
    targetOutcome === "1" ? probs.home : targetOutcome === "X" ? probs.draw : probs.away;

  const decisiveVotes = counts["1"] + counts.X + counts["2"];
  const rb = liveReport.reliabilityBreakdown;
  const paceRatio = liveReport.liveStudy?.paceRatio ?? 1;

  const baselineByPillar: Record<AgentPillarId, number> = {
    structural: clamp((rb.priorScore / 20) * 100, 25, 96),
    form: clamp(46 + (paceRatio >= 1.15 ? 28 : paceRatio >= 0.9 ? 16 : 8), 25, 96),
    market: clamp(liveReport.consensus.weightedConsensusPct * 0.92, 25, 96),
    goals: clamp((rb.telemetryScore / 30) * 100, 25, 98),
    context: clamp(((rb.syncScore + rb.maturityScore) / 35) * 100, 22, 98),
    risk: clamp(
      (rb.integrityScore / 15) * 85 - (fc?.varFreezeAlert ? 22 : 0),
      15,
      96
    ),
  };

  const summaryHint: Record<AgentPillarId, string> = {
    structural: `Prior pré-jogo ${rb.priorScore}/20`,
    form: `Ritmo ${liveReport.liveStudy?.paceLabel ?? "Equilibrado"} (×${paceRatio.toFixed(2)})`,
    market: `Consenso ponderado ${liveReport.consensus.weightedConsensusPct.toFixed(0)}%`,
    goals: fc
      ? `Final proj. ${fc.projectedFinal.home.toFixed(2)}–${fc.projectedFinal.away.toFixed(2)}`
      : "Telemetria em análise",
    context: `Onzes/Lances ${rb.syncScore}/15 · Min. ${liveReport.minute ?? "—"}`,
    risk: fc?.varFreezeAlert
      ? "VAR ativo — aguardar confirmação"
      : `Integridade ${rb.integrityScore}/15 · Fiab. ${liveReport.reliabilityScore}/100`,
  };

  const pillars = buildPillarScores(votes, targetOutcome, baselineByPillar, summaryHint);
  const avgPillar =
    pillars.reduce((sum, p) => sum + p.score, 0) / Math.max(1, pillars.length);

  const blocked =
    liveReport.liveStudy?.status === "bloqueado" ||
    Boolean(fc?.varFreezeAlert) ||
    liveReport.reliabilityScore < 42;

  const studyScore = liveReport.liveStudy?.bestPick?.studyScore ?? 55;
  const convictionScore = clamp(
    Math.round(
      liveReport.consensus.weightedConsensusPct * 0.34 +
        liveReport.reliabilityScore * 0.32 +
        avgPillar * 0.2 +
        studyScore * 0.14 -
        polarizationIndex * 0.22 -
        (fc?.varFreezeAlert ? 16 : 0)
    ),
    12,
    98
  );

  const { tier, label } = classifyConviction(convictionScore, blocked, Boolean(targetOutcome));
  const credibilityInterval = buildCredibilityInterval(
    targetOutcome,
    centerProb,
    polarizationIndex,
    liveReport.reliabilityScore,
    liveReport.historicalMatches,
    decisiveVotes
  );

  const opposingVotes = votes
    .filter(
      (v) =>
        v.status !== "waiting" &&
        v.vote !== "neutro" &&
        targetOutcome !== null &&
        v.vote !== targetOutcome
    )
    .sort((a, b) => b.confidence - a.confidence);

  const bestLivePick = liveReport.liveStudy?.bestPick;
  const dominantThesis = `${liveReport.supervisor.headline} — ${counts[targetOutcome]}/${decisiveVotes} votos em "${targetOutcome}" (${liveReport.consensus.weightedConsensusPct.toFixed(0)}% ponderado)${bestLivePick ? ` · Destaque: ${bestLivePick.market} (${(bestLivePick.probability * 100).toFixed(1)}%)` : ""}.`;

  const counterSignals: string[] = [];
  if (opposingVotes.length > 0) {
    counterSignals.push(
      `Oposição de ${opposingVotes.length} agente(s) (${opposingVotes[0].agent} em "${opposingVotes[0].vote}": ${opposingVotes[0].reason})`
    );
  }
  if (liveReport.supervisor.cautions.length > 0) {
    counterSignals.push(liveReport.supervisor.cautions[0]);
  }
  if (fc?.varFreezeAlert) {
    counterSignals.push("VAR em curso congela confiança direcional.");
  }

  const devilsAdvocate =
    counterSignals.length > 0
      ? counterSignals.slice(0, 2).join(" · ")
      : `Leitura ao vivo coesa; banda de incerteza ao vivo de ±${credibilityInterval.halfWidthPp} p.p. até estabilização do minuto.`;

  const liveMinute = liveReport.minute ?? 0;
  const liveConsensus = Number(liveReport.consensus.weightedConsensusPct.toFixed(1));
  const liveIntegrityClean = !fc?.varFreezeAlert && rb.integrityScore >= 11 && liveReport.reliabilityScore >= 55;
  const certaintyChecks: CertaintyCheck[] = [
    {
      id: "sample",
      label: "Maturação & Prior",
      passed: liveMinute >= 15 && liveReport.historicalMatches >= 20,
      detail: `Min. ${liveMinute}' · ${liveReport.historicalMatches}j`,
    },
    {
      id: "consensus",
      label: "Consenso Live",
      passed: liveConsensus >= 70,
      detail: `${liveConsensus.toFixed(0)}% (meta ≥70%)`,
    },
    {
      id: "polarization",
      label: "Baixa Polarização",
      passed: polarizationIndex <= 35,
      detail: `${polarizationIndex}% (limite ≤35%)`,
    },
    {
      id: "market",
      label: "Telemetria & Ritmo",
      passed: rb.telemetryScore >= 18,
      detail: `Telemetria ${rb.telemetryScore}/30`,
    },
    {
      id: "integrity",
      label: "Integridade & VAR",
      passed: liveIntegrityClean,
      detail: fc?.varFreezeAlert ? "VAR ativo" : `Integridade ${rb.integrityScore}/15`,
    },
    {
      id: "context",
      label: "Sincronização Onzes",
      passed: rb.syncScore >= 10,
      detail: `Sync ${rb.syncScore}/15`,
    },
  ];
  const certaintyGatesPassed = certaintyChecks.filter((c) => c.passed).length;

  return {
    mode: "live",
    convictionTier: tier,
    convictionLabel: label,
    convictionScore,
    shannonEntropy,
    polarizationIndex,
    topOutcome: targetOutcome,
    consensusPct: liveConsensus,
    credibilityInterval,
    pillars,
    familyCouncil: buildFamilyCouncil(votes),
    dominantThesis,
    devilsAdvocate,
    certaintyChecks,
    certaintyGatesPassed,
    certaintyGatesTotal: certaintyChecks.length,
    certaintyFloorProb: credibilityInterval.lowProb,
    certaintyVerdict: resolveCertaintyVerdict(certaintyGatesPassed, tier, polarizationIndex),
  };
}
