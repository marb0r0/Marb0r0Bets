import { MODEL_EVIDENCE, UNVALIDATED_AGENT_NOTE } from "./model-evidence.ts";
import type { MatchView, MarketProbability } from "./football.ts";
import type { MatchAgentContext } from "./agent-engine.ts";
import { shinFairProbabilities } from "./evolution-agents.ts";

export type AgentStance = "agressivo" | "neutro" | "positivo";
export type AgentVote = "aprovar" | "observar" | "rejeitar";

export type MarketDebateAgent = {
  name: string;
  stance: AgentStance;
  vote: AgentVote;
  probability: number;
  threshold: number;
  odds: number | null;
  fairMarketProbability: number | null;
  edge: number | null;
  expectedValue: number | null;
  argument: string;
  challenge: string;
};

export type MarketDebate = {
  market: string;
  group: string;
  probability: number;
  odds: number | null;
  fairMarketProbability: number | null;
  edge: number | null;
  overround: number | null;
  kellyFraction: number;
  agents: [MarketDebateAgent, MarketDebateAgent, MarketDebateAgent];
  approvals: number;
  consensus: boolean;
  consensusStrength: "unânime" | "maioria" | "dividido" | "bloqueado";
  judgeDecision:
    | "selecionada"
    | "sem consenso"
    | "sem odds verificadas"
    | "valor insuficiente"
    | "abaixo do limiar"
    | "dados insuficientes";
  judgeReason: string;
  thresholdUsed: number | null;
  expectedValue: number | null;
};

export type MatchMarketVerdict = {
  matchId: string;
  match: string;
  debates: MarketDebate[];
  selection: {
    market: string;
    probability: number;
    odds: number;
    expectedValue: number;
    threshold: number;
    consensus: number;
    edge: number;
    kellyFraction: number;
    overround: number | null;
  } | null;
  decision: "aposta consensual" | "sem aposta";
  reason: string;
  confidenceScore: number;
  formContext: string;
};

const MARKET_ODDS: Record<string, "home" | "draw" | "away"> = {
  "1": "home",
  X: "draw",
  "2": "away",
};

const MINIMUM_ODDS = 1.4;
const MINIMUM_EDGE = 0.03;
const MINIMUM_EXPECTED_VALUE = 0.02;

const STANCES: { stance: AgentStance; name: string; offset: number }[] = [
  { stance: "agressivo", name: "Analista Agressivo", offset: -0.08 },
  { stance: "neutro", name: "Analista Neutro", offset: 0 },
  { stance: "positivo", name: "Analista Positivo", offset: -0.04 },
];

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function quarterKelly(probability: number, odds: number): number {
  if (!Number.isFinite(probability) || !Number.isFinite(odds) || odds <= 1) {
    return 0;
  }
  const b = odds - 1;
  const fullKelly = (probability * b - (1 - probability)) / b;
  if (!Number.isFinite(fullKelly) || fullKelly <= 0) return 0;
  return Math.min(0.05, Math.max(0, fullKelly * 0.25));
}

function summarizeFormContrast(match: MatchView): string {
  const score = (form: string) => {
    const clean = form.toUpperCase().replace(/[^WDL]/g, "");
    if (!clean) return null;
    let pts = 0;
    for (const c of clean) pts += c === "W" ? 3 : c === "D" ? 1 : 0;
    return { games: clean.length, ppg: pts / clean.length };
  };
  const h = score(match.formHome);
  const a = score(match.formAway);
  if (!h || !a) {
    return match.modelSource === "historical-strength"
      ? `Força histórica (${match.historicalMatches} jogos)`
      : "Sem registo completo de forma";
  }
  return `Forma casa ${h.ppg.toFixed(2)} pts/j (${h.games}j) vs fora ${a.ppg.toFixed(2)} pts/j (${a.games}j)`;
}

function marketEvidence(
  match: MatchView,
  market: MarketProbability,
  context?: MatchAgentContext | null
): {
  odds: number | null;
  fair: number | null;
  edge: number | null;
  ev: number | null;
  overround: number | null;
} {
  const key = MARKET_ODDS[market.name];
  if (key) {
    const prices = match.odds;
    if (!prices) return { odds: null, fair: null, edge: null, ev: null, overround: null };
    const values: [number, number, number] = [prices.home, prices.draw, prices.away];
    if (
      values.some(
        (value) => typeof value !== "number" || !Number.isFinite(value) || value <= 1
      )
    ) {
      return { odds: null, fair: null, edge: null, ev: null, overround: null };
    }
    const odds = prices[key];
    const implied = values.map((value) => 1 / value);
    const overround = implied.reduce((sum, value) => sum + value, 0);
    if (!Number.isFinite(overround) || overround < 1 || overround > 1.18) {
      return { odds, fair: null, edge: null, ev: null, overround };
    }
    const shin = shinFairProbabilities(values);
    const fair = ({ home: shin.home, draw: shin.draw, away: shin.away } as const)[key];
    return {
      odds,
      fair,
      edge: market.probability - fair,
      ev: market.probability * odds - 1,
      overround,
    };
  }

  // Evaluate ESPN Summary Over/Under lines when both sides are present and plausible
  const lm = context?.lineMovement;
  if (lm && lm.overUnderLine !== null && lm.overOdds && lm.underOdds && lm.overOdds > 1 && lm.underOdds > 1) {
    const formattedLine = lm.overUnderLine.toFixed(1).replace(".", ",");
    const isOver = market.name === `Over ${formattedLine}`;
    const isUnder = market.name === `Under ${formattedLine}`;
    if (isOver || isUnder) {
      const overround = 1 / lm.overOdds + 1 / lm.underOdds;
      const odds = isOver ? lm.overOdds : lm.underOdds;
      if (!Number.isFinite(overround) || overround < 1 || overround > 1.18) {
        return { odds, fair: null, edge: null, ev: null, overround };
      }
      const fair = (1 / odds) / overround;
      return {
        odds,
        fair,
        edge: market.probability - fair,
        ev: market.probability * odds - 1,
        overround,
      };
    }
  }

  return { odds: null, fair: null, edge: null, ev: null, overround: null };
}

function debateMarket(
  match: MatchView,
  market: MarketProbability,
  judgeThreshold: number,
  dataEligible = true,
  context?: MatchAgentContext | null
): MarketDebate {
  const evidence = marketEvidence(match, market, context);
  const { odds, fair, edge, ev, overround } = evidence;
  const formContrast = summarizeFormContrast(match);
  const validValue =
    dataEligible &&
    odds !== null &&
    fair !== null &&
    odds > MINIMUM_ODDS &&
    edge !== null &&
    edge >= MINIMUM_EDGE &&
    ev !== null &&
    ev >= MINIMUM_EXPECTED_VALUE;
  const kelly = validValue ? quarterKelly(market.probability, odds!) : 0;

  const lm = context?.lineMovement;
  const opposingSteam = (() => {
    if (!lm || !odds) return false;
    const open =
      market.name === "1"
        ? lm.openHomeOdds
        : market.name === "X"
          ? lm.openDrawOdds
          : market.name === "2"
            ? lm.openAwayOdds
            : null;
    if (!open || open <= 1.01) return false;
    return (open - odds) / open <= -0.055;
  })();

  const agents = STANCES.map((profile) => {
    const threshold = Math.max(0.01, judgeThreshold + profile.offset);
    let vote: AgentVote = "observar";
    if (!dataEligible) vote = "observar";
    else if (odds === null) vote = "observar";
    else if (
      odds <= MINIMUM_ODDS ||
      ev === null ||
      ev < MINIMUM_EXPECTED_VALUE ||
      edge === null ||
      edge < MINIMUM_EDGE ||
      (profile.stance === "neutro" && opposingSteam)
    ) {
      vote = "rejeitar";
    } else if (market.probability >= threshold) {
      vote = "aprovar";
    }

    const argument = !dataEligible
      ? "Dados de equipa insuficientes; voto suspenso."
      : odds === null
        ? `Sem cotação 1X2 completa e verificável (${formContrast}).`
        : fair === null
          ? "Margem das odds anómala ou incompleta; probabilidade justa indisponível."
          : profile.stance === "neutro" && opposingSteam
            ? "Steam contrário significativo (≥5,5%) contra esta seleção — neutro veta."
          : odds <= MINIMUM_ODDS
            ? `Odd ${odds.toFixed(2)} não ultrapassa estritamente ${MINIMUM_ODDS.toFixed(2)}.`
            : edge === null || edge < MINIMUM_EDGE
              ? `Vantagem (${edge !== null ? pct(edge) : "—"}) face ao mercado justo (${pct(fair)}) abaixo do mínimo de ${pct(MINIMUM_EDGE)}.`
              : ev === null || ev < MINIMUM_EXPECTED_VALUE
                ? `Valor esperado (${ev !== null ? pct(ev) : "—"}) abaixo do mínimo de ${pct(MINIMUM_EXPECTED_VALUE)}.`
                : market.probability >= threshold
                  ? `Probabilidade ${pct(market.probability)} supera limiar ${pct(threshold)}; edge ${pct(edge)}, EV ${pct(ev)}, margem ${overround ? ((overround - 1) * 100).toFixed(1) + "%" : "—"}, Kelly ¼ ${pct(kelly)}.`
                  : `Probabilidade ${pct(market.probability)} não atinge o limiar individual ${pct(threshold)}.`;

    return {
      name: profile.name,
      stance: profile.stance,
      vote,
      probability: market.probability,
      threshold,
      odds,
      fairMarketProbability: fair,
      edge,
      expectedValue: ev,
      argument,
      challenge: "",
    };
  }) as [MarketDebateAgent, MarketDebateAgent, MarketDebateAgent];

  agents[0].challenge =
    agents[0].vote === "aprovar"
      ? `Desafio ao neutro: confirmar que edge ${edge !== null ? pct(edge) : "—"} resiste à margem de ${overround ? ((overround - 1) * 100).toFixed(1) + "%" : "mercado"}.`
      : "Peço ao neutro que confirme se existe preço completo e vantagem estatística suficiente.";
  agents[1].challenge =
    odds === null
      ? "Sem odds verificáveis não há aposta, mesmo que a probabilidade pareça elevada."
      : fair === null
        ? "Sem mercado completo e margem plausível não é possível validar a vantagem."
        : `Validação estrita: ${formContrast}; xG ${match.homeXg.toFixed(2)} vs ${match.awayXg.toFixed(2)}.`;
  agents[2].challenge =
    agents[1].vote === "aprovar"
      ? `Consenso válido: fração conservadora ¼-Kelly sugerida em ${pct(kelly)}.`
      : "Não devemos transformar otimismo em probabilidade artificial.";

  const approvals = agents.filter((agent) => agent.vote === "aprovar").length;
  const consensus = approvals >= 2 && agents[1].vote === "aprovar";
  const consensusStrength: MarketDebate["consensusStrength"] =
    !dataEligible || odds === null || fair === null
      ? "bloqueado"
      : approvals === 3
        ? "unânime"
        : consensus
          ? "maioria"
          : "dividido";

  let judgeDecision: MarketDebate["judgeDecision"];
  let judgeReason: string;
  if (!dataEligible) {
    judgeDecision = "dados insuficientes";
    judgeReason =
      "O juiz bloqueia: forma recente ou histórico elegível insuficiente.";
  } else if (odds === null) {
    judgeDecision = "sem odds verificadas";
    judgeReason =
      "O juiz bloqueia: não recebeu odds 1X2 completas e verificáveis.";
  } else if (fair === null) {
    judgeDecision = "dados insuficientes";
    judgeReason =
      "O juiz bloqueia: margem das odds incompleta ou fora do intervalo plausível de 1,00 a 1,18.";
  } else if (
    odds <= MINIMUM_ODDS ||
    ev === null ||
    ev < MINIMUM_EXPECTED_VALUE
  ) {
    judgeDecision = "valor insuficiente";
    judgeReason = `É obrigatório odd superior a ${MINIMUM_ODDS.toFixed(2)} e EV mínimo de ${pct(MINIMUM_EXPECTED_VALUE)}.`;
  } else if (edge === null || edge < MINIMUM_EDGE) {
    judgeDecision = "valor insuficiente";
    judgeReason = `Vantagem face à probabilidade de mercado sem margem inferior a ${pct(MINIMUM_EDGE)}.`;
  } else if (opposingSteam) {
    judgeDecision = "valor insuficiente";
    judgeReason = "Fluxo de mercado contrário (steam ≥5,5% contra a odd): possível informação omitida.";
  } else if (!consensus) {
    judgeDecision = "sem consenso";
    judgeReason = `${approvals}/3 agentes aprovam; o juiz exige pelo menos dois votos favoráveis, incluindo o neutro.`;
  } else if (market.probability < judgeThreshold) {
    judgeDecision = "abaixo do limiar";
    judgeReason = `Consenso presente, mas a probabilidade ${pct(market.probability)} está abaixo do limiar atual ${pct(judgeThreshold)}.`;
  } else {
    judgeDecision = "selecionada";
    judgeReason = `Consenso ${approvals}/3 (${consensusStrength}); probabilidade ${pct(market.probability)}, edge ${pct(edge!)}, odd ${odds.toFixed(2)}, EV ${pct(ev!)}, ¼-Kelly ${pct(kelly)}.`;
  }

  return {
    market: market.name,
    group: market.group,
    probability: market.probability,
    odds,
    fairMarketProbability: fair,
    edge,
    overround,
    kellyFraction: judgeDecision === "selecionada" ? kelly : 0,
    agents,
    approvals,
    consensus,
    consensusStrength,
    judgeDecision,
    judgeReason,
    thresholdUsed: judgeDecision === "selecionada" ? judgeThreshold : null,
    expectedValue: ev,
  };
}

export function runMarketDebate(
  match: MatchView,
  context?: MatchAgentContext | null,
  options?: { modelEdgeValidated?: boolean }
): MatchMarketVerdict {
  const modelEdgeValidated = options?.modelEdgeValidated ?? MODEL_EVIDENCE.validated;
  const formEligible =
    match.formHome.replace(/[^WDL]/gi, "").length >= 3 &&
    match.formAway.replace(/[^WDL]/gi, "").length >= 3;
  const historyEligible =
    match.modelSource === "historical-strength" && match.historicalMatches >= 8;
  const distribution = [
    match.modelRaw.home,
    match.modelRaw.draw,
    match.modelRaw.away,
  ];
  const distributionValid =
    distribution.every(
      (value) => Number.isFinite(value) && value >= 0 && value <= 1
    ) && Math.abs(distribution.reduce((a, b) => a + b, 0) - 1) <= 0.02;
  const eligible =
    match.phase === "pre" &&
    Number.isFinite(Date.parse(match.kickoff)) &&
    Date.parse(match.kickoff) > Date.now() &&
    historyEligible &&
    (formEligible || match.historicalMatches >= 12) &&
    distributionValid;
  const markets = (match.markets ?? []).filter(
    (m) =>
      Number.isFinite(m.probability) &&
      m.probability >= 0 &&
      m.probability <= 1
  );
  const formContext = summarizeFormContrast(match);

  if (!eligible) {
    return {
      matchId: match.id,
      match: `${match.home} vs ${match.away}`,
      debates: markets.map((m) => debateMarket(match, m, 0.75, false, context)),
      selection: null,
      decision: "sem aposta",
      confidenceScore: 0,
      formContext,
      reason:
        match.phase !== "pre"
          ? "Debate automático disponível apenas para pré-jogo; mercados live exigem probabilidades e odds live."
          : "O juiz suspendeu a decisão por falta de forma recente, histórico elegível ou distribuição 1X2 válida.",
    };
  }

  let debates: MarketDebate[] = markets.map((m) =>
    debateMarket(match, m, 0.75, true, context)
  );
  let selected: MatchMarketVerdict["selection"] = null;

  for (
    let threshold = 0.75;
    threshold >= 0.009;
    threshold = Math.round((threshold - 0.01) * 100) / 100
  ) {
    const round = markets.map((m) => debateMarket(match, m, threshold, true, context));
    debates = round;
    const candidates = round.filter(
      (d) =>
        d.judgeDecision === "selecionada" &&
        d.odds !== null &&
        d.expectedValue !== null &&
        d.edge !== null
    );
    if (candidates.length) {
      candidates.sort(
        (a, b) =>
          b.approvals - a.approvals ||
          b.expectedValue! - a.expectedValue! ||
          b.edge! - a.edge! ||
          b.probability - a.probability
      );
      const best = candidates[0];
      selected = {
        market: best.market,
        probability: best.probability,
        odds: best.odds!,
        expectedValue: best.expectedValue!,
        threshold,
        consensus: best.approvals,
        edge: best.edge!,
        kellyFraction: best.kellyFraction,
        overround: best.overround,
      };
      break;
    }
  }

  const confidenceScore = selected
    ? Math.min(
        100,
        Math.round(
          selected.consensus * 20 +
            Math.min(20, selected.edge * 200) +
            (historyEligible ? 20 : 8)
        )
      )
    : historyEligible
      ? 35
      : 15;

  if (selected && !modelEdgeValidated) {
    return {
      matchId: match.id,
      match: `${match.home} vs ${match.away}`,
      debates: debates.map((debate) => ({ ...debate, kellyFraction: 0 })),
      selection: null,
      decision: "sem aposta",
      reason: `Valor teórico em ${selected.market}, só para observação. ${UNVALIDATED_AGENT_NOTE}`,
      confidenceScore,
      formContext,
    };
  }

  const reason = selected
    ? `Apostar em ${selected.market} (${selected.consensus}/3 agentes a favor): probabilidade ${pct(selected.probability)} supera o mercado justo em +${(selected.edge * 100).toFixed(1)} p.p., odd ${selected.odds.toFixed(2)}, EV +${(selected.expectedValue * 100).toFixed(1)}% e gestão ¼-Kelly ${pct(selected.kellyFraction)} (limiar ${pct(selected.threshold)}).`
    : "Não apostar: nenhum mercado passou simultaneamente os filtros de dados, odd >1,40, edge ≥3%, EV ≥2% e consenso (testado de 75% até 1%).";

  return {
    matchId: match.id,
    match: `${match.home} vs ${match.away}`,
    debates,
    selection: selected,
    decision: selected ? "aposta consensual" : "sem aposta",
    reason,
    confidenceScore,
    formContext,
  };
}

export function runMarketDebates(
  matches: MatchView[],
  contexts?: Record<string, MatchAgentContext | null>
): MatchMarketVerdict[] {
  return matches.map((m) => runMarketDebate(m, contexts?.[m.id] ?? null));
}
