import type { LiveForecast, MatchDetail, MatchView, TeamLineup } from "./football.ts";
import type { AgentLearningState } from "./agent-learning.ts";
import type { MatchEvolutionDiagnostics } from "./evolution-agents.ts";
import type {
  AgentConsensusVote,
  FormMomentum,
  MatchAgentContext,
  ReliabilityBreakdown,
} from "./agent-engine.ts";

export type AutonomousRegistryEntry = {
  id: string;
  name: string;
  phase: "pregame" | "live";
  family: string;
  source: "src/lib/autonomous-agents.ts";
  execution: "conditional";
};

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

const pick1X2 = (h: number, d: number, a: number): "1" | "X" | "2" =>
  h >= d && h >= a ? "1" : d >= a ? "X" : "2";

const waitingVote = (
  id: string,
  agent: string,
  family: string,
  reason: string
): AgentConsensusVote => ({
  id,
  agent,
  family,
  status: "waiting",
  vote: "neutro",
  confidence: 0,
  reason,
});

const executedVote = (
  id: string,
  agent: string,
  family: string,
  vote: "1" | "X" | "2" | "neutro",
  confidence: number,
  reason: string
): AgentConsensusVote => ({
  id,
  agent,
  family,
  status: "executed",
  vote,
  confidence: vote === "neutro" ? Math.min(0.5, Math.max(0, confidence)) : Number(clamp(confidence, 0.35, 0.94).toFixed(3)),
  reason,
});

/** Canonical inventory of all +56 autonomous runtime specialists (36 pre-match + 20 live). */
export const AUTONOMOUS_RUNTIME_SPECS: AutonomousRegistryEntry[] = [
  // Pre-match (+36 across 7 domains)
  { id: "auto-poisson-share", name: "Quota Ofensiva Poisson (Casa/Fora)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-xpts-alignment", name: "Expectativa de Pontos (xPTS)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-blowout-margin", name: "Risco de Diferença >= 2 Golos", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-zero-zero-guard", name: "Radar de Empate Nulo (0–0)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-draw-equilibrium", name: "Simetria Tática de Empate", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-attack-defense-mismatch", name: "Desequilíbrio Ataque vs Defesa", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-scoring-floor", name: "Capacidade Mínima de Golo (Team >0.5)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-multi-market-goals-bias", name: "Coerência Golos–Resultado (O/U × 1X2)", phase: "pregame", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-form-momentum-slope", name: "Inclinação Recente da Forma (3j vs 5j)", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-home-fortress", name: "Fator Casa Consistente", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-away-resilience", name: "Resiliência Forasteira", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-gd-per-match-gap", name: "Diferencial de Golos por Jogo (L5)", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-defensive-tightness", name: "Solidez Defensiva Recente", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-attacking-surge", name: "Explosão Ofensiva Recente", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-season-goal-balance", name: "Balanço Ofensivo/Defensivo da Época", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-congested-14d-load", name: "Carga de Calendário (14 Dias)", phase: "pregame", family: "Forma e contexto", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-vig-health", name: "Auditoria de Liquidez e Margem", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-favorite-margin-gap", name: "Margem Líquida do Favorito Justo", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-closing-steam-strength", name: "Velocidade do Steam (Abertura→Fecho)", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-ou-implied-tempo", name: "Pressão da Linha O/U no 1X2", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-spread-alignment", name: "Alinhamento Spread ESPN vs 1X2", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-underdog-value-guard", name: "Filtro Anti-Armadilha de Zebra", phase: "pregame", family: "Mercados e preços", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-ppg-pace-gap", name: "Ritmo de Pontuação da Época (PPG Tabela)", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-table-tier-gap", name: "Separação de Escalões na Tabela", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-standings-gd-trend", name: "Tendência Líquida de Saldo na Liga", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-midtable-draw-trap", name: "Armadilha de Equilíbrio a Meio da Tabela", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-formation-tempo-bias", name: "Perfil Tático das Formações Oficiais", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-tactical-counter-fit", name: "Encaixe Tático Transição vs Posse", phase: "pregame", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-injury-severity-ratio", name: "Rácio de Baixas Médicas (Casa/Fora)", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-lineup-attack-delta", name: "Impacto Ofensivo do Onze Confirmado", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-bench-impact-depth", name: "Qualidade de Opções no Banco", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-roster-continuity", name: "Estabilidade de Plantel & Ausências", phase: "pregame", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-tail-edge-guard", name: "Controlo de Risco de Cauda & Odd Mínima", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-kelly-risk-sizing", name: "Filtro de Exposição Kelly & Dispersão", phase: "pregame", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-brier-league-guard", name: "Guarda Histórica de Brier na Liga", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-multi-model-quorum", name: "Quórum Inter-Modelos (DC × Elo × ZIP × Shin)", phase: "pregame", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  // Live (+20 across 6 domains)
  { id: "auto-live-xg-residual", name: "Diferencial xG vs Marcador (Regressão)", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-shot-volume", name: "Volume Bruto de Finalização Live", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-sot-precision", name: "Precisão de Enquadramento à Baliza", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-possession-utility", name: "Posse Útil vs Esterilidade", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-momentum-10m", name: "Aceleração nos Últimos 10 Minutos", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-box-pressure", name: "Pressão na Área (Cantos + Remates)", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-tempo-autocorr", name: "Ritmo Composto xG/Minuto vs Prior", phase: "live", family: "Ritmo live", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-live-bayesian-shrinkage", name: "Ponderação Bayesiana Prior vs Live", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-over-remaining", name: "Taxa de Golo Restante (+0,5 Golos)", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-projected-margin", name: "Projeção Final de Margem (xG Projetado)", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-next-goal-asymmetry", name: "Assimetria Instantânea de Próximo Golo", phase: "live", family: "Modelo de golos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-live-halftime-shift", name: "Ajuste Tático Pós-Intervalo / 2.ª Parte", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-equalizer-urgency", name: "Urgência de Empate (Desvantagem 1 Golo)", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-cushion-lock", name: "Gestão de Vantagem Segura (2+ Golos)", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-late-shutdown", name: "Contenção Tática em Reta Final (75'+)", phase: "live", family: "Tática e alinhamentos", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-live-foul-aggression", name: "Intensidade de Faltas & Pressão Física", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-sub-offensive-delta", name: "Impacto das Substituições Ativas", phase: "live", family: "Jogadores e disponibilidade", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-live-stoppage-volatility", name: "Risco de Descontos & Variância Tardia", phase: "live", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
  { id: "auto-live-trust-quorum", name: "Controlo de Convicção e Entropia Live", phase: "live", family: "Risco e decisão", source: "src/lib/autonomous-agents.ts", execution: "conditional" },

  { id: "auto-live-category-calibrator", name: "Calibrador de Regime Live Aprendido", phase: "live", family: "Aprendizagem e validação", source: "src/lib/autonomous-agents.ts", execution: "conditional" },
];

function parseGoalDiffString(val: string | null | undefined): number | null {
  if (!val) return null;
  const cleaned = val.trim().replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseSpreadLineNumber(val: string | null | undefined): number | null {
  if (!val) return null;
  const m = val.match(/([+-]?\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  return Number.isFinite(n) && Math.abs(n) <= 10 ? n : null;
}

function formationAttackIndex(formation: string | null | undefined): number | null {
  if (!formation) return null;
  const parts = formation
    .split(/[^0-9]+/)
    .map((p) => Number(p))
    .filter((n) => Number.isFinite(n) && n >= 1 && n <= 6);
  if (parts.length < 3) return null;
  const defenders = parts[0];
  const attackers = parts.slice(2).reduce((s, x) => s + x, 0);
  // 4-3-3 => att 3, def 4 -> +0.25; 5-4-1 => att 1, def 5 -> -0.6
  return Number(((attackers - defenders * 0.45) * 0.35).toFixed(3));
}

export type AutonomousPreMatchInputs = {
  match: MatchView;
  context?: MatchAgentContext | null;
  formHomeStats: FormMomentum;
  formAwayStats: FormMomentum;
  hasForm: boolean;
  hasHistoricalStrength: boolean;
  forecastAvailable: boolean;
  rawModelProbabilities: { home: number; draw: number; away: number } | null;
  probabilities: { home: number; draw: number; away: number } | null;
  fair: { home: number; draw: number; away: number } | null;
  overround: number | null;
  marketGapWarning: boolean;
  avgModelTvd: number | null;
  kellyFraction: number;
  reliability: ReliabilityBreakdown;
  evoDiagnostics: MatchEvolutionDiagnostics;
  learningState?: AgentLearningState | null;
};

/**
 * Evaluates 36 autonomous conditional pre-match quantitative agents.
 * Every agent operates strictly on real verified signals and emits `waiting`
 * when its required data source is unavailable.
 */
export function buildAutonomousPreMatchAgents(
  input: AutonomousPreMatchInputs
): AgentConsensusVote[] {
  const {
    match,
    context,
    formHomeStats,
    formAwayStats,
    hasForm,
    forecastAvailable,
    rawModelProbabilities,
    probabilities,
    fair,
    overround,
    marketGapWarning,
    avgModelTvd,
    kellyFraction,
    reliability,
    evoDiagnostics,
    learningState,
  } = input;

  const over25Prob =
    match.markets?.find((m) => m.name === "Over 2,5")?.probability ?? null;
  const homeOver05 =
    match.markets?.find((m) => m.name === "Casa over 0,5")?.probability ?? null;
  const awayOver05 =
    match.markets?.find((m) => m.name === "Fora over 0,5")?.probability ?? null;
  const effectiveProbs = probabilities ?? rawModelProbabilities;

  const votes: AgentConsensusVote[] = [];

  // ── 1. Modelo de golos (+8) ─────────────────────────────────────────────

  // #1 auto-poisson-share
  if (!forecastAvailable || match.homeXg + match.awayXg <= 0.1) {
    votes.push(waitingVote("auto-poisson-share", "Quota Ofensiva Poisson (Casa/Fora)", "Modelo de golos", "Sem xG pré-jogo válido."));
  } else {
    const share = match.homeXg / (match.homeXg + match.awayXg);
    const vote: "1" | "X" | "2" = share >= 0.56 ? "1" : share <= 0.44 ? "2" : "X";
    const conf = vote === "X" ? 0.54 : clamp(0.48 + Math.abs(share - 0.5) * 1.45, 0.52, 0.88);
    votes.push(executedVote("auto-poisson-share", "Quota Ofensiva Poisson (Casa/Fora)", "Modelo de golos", vote, conf, `Quota ofensiva Casa ${pct(share)} vs Fora ${pct(1 - share)}.`));
  }

  // #2 auto-xpts-alignment
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-xpts-alignment", "Expectativa de Pontos (xPTS)", "Modelo de golos", "Sem distribuição 1X2 disponível."));
  } else {
    const hXpts = 3 * effectiveProbs.home + effectiveProbs.draw;
    const aXpts = 3 * effectiveProbs.away + effectiveProbs.draw;
    const diff = hXpts - aXpts;
    const vote: "1" | "X" | "2" = diff >= 0.38 ? "1" : diff <= -0.38 ? "2" : "X";
    const conf = clamp(0.48 + Math.abs(diff) * 0.22, 0.5, 0.88);
    votes.push(executedVote("auto-xpts-alignment", "Expectativa de Pontos (xPTS)", "Modelo de golos", vote, conf, `xPTS esperado: Casa ${hXpts.toFixed(2)} vs Fora ${aXpts.toFixed(2)} pts/j.`));
  }

  // #3 auto-blowout-margin
  const ahHome15 = evoDiagnostics.asianHandicaps.find((a) => a.line === "Casa -1.5");
  const ahAway15 = evoDiagnostics.asianHandicaps.find((a) => a.line === "Fora -1.5");
  if (!forecastAvailable || !ahHome15 || !ahAway15) {
    votes.push(waitingVote("auto-blowout-margin", "Risco de Diferença >= 2 Golos", "Modelo de golos", "Sem matriz para projetar margem ≥ 2 golos."));
  } else {
    const hCover = ahHome15.effectiveProb;
    const aCover = ahAway15.effectiveProb;
    const vote: "1" | "X" | "2" | "neutro" =
      hCover >= 0.34 && hCover - aCover >= 0.16
        ? "1"
        : aCover >= 0.34 && aCover - hCover >= 0.16
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-blowout-margin", "Risco de Diferença >= 2 Golos", "Modelo de golos", vote, clamp(0.5 + Math.max(hCover, aCover) * 0.55, 0.5, 0.84), `Prob. vitória ≥ 2 golos: Casa ${pct(hCover)} · Fora ${pct(aCover)}.`));
  }

  // #4 auto-zero-zero-guard
  if (!forecastAvailable || !evoDiagnostics.zip) {
    votes.push(waitingVote("auto-zero-zero-guard", "Radar de Empate Nulo (0–0)", "Modelo de golos", "Sem matriz ZIP para avaliar risco de 0–0."));
  } else {
    const poissonZeroZero = Math.exp(-(match.homeXg + match.awayXg));
    const zz = clamp(poissonZeroZero + evoDiagnostics.zip.zeroZeroDeltaPp, 0.01, 0.45);
    const totalXg = match.homeXg + match.awayXg;
    const vote: "1" | "X" | "2" | "neutro" =
      zz >= 0.13 && totalXg <= 2.05
        ? "X"
        : zz <= 0.06 && Math.abs(match.homeXg - match.awayXg) >= 0.6
          ? match.homeXg > match.awayXg
            ? "1"
            : "2"
          : "neutro";
    votes.push(executedVote("auto-zero-zero-guard", "Radar de Empate Nulo (0–0)", "Modelo de golos", vote, vote === "X" ? clamp(0.5 + zz * 1.1, 0.52, 0.72) : 0.62, `Risco de 0–0 ZIP ${pct(zz)} (total esperado ${totalXg.toFixed(2)} g).`));
  }

  // #5 auto-draw-equilibrium
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-draw-equilibrium", "Simetria Tática de Empate", "Modelo de golos", "Sem xG e probabilidade de empate."));
  } else {
    const xgDiffAbs = Math.abs(match.homeXg - match.awayXg);
    const isBalancedDraw = effectiveProbs.draw >= 0.285 && xgDiffAbs <= 0.24;
    const vote: "1" | "X" | "2" | "neutro" = isBalancedDraw ? "X" : "neutro";
    votes.push(executedVote("auto-draw-equilibrium", "Simetria Tática de Empate", "Modelo de golos", vote, isBalancedDraw ? clamp(0.5 + effectiveProbs.draw * 0.45, 0.52, 0.74) : 0.48, `Prob. empate ${pct(effectiveProbs.draw)} · diferença xG ${xgDiffAbs.toFixed(2)}.`));
  }

  // #6 auto-attack-defense-mismatch
  const l5 = context?.lastFive;
  if (!l5 || l5.homeGames < 3 || l5.awayGames < 3) {
    votes.push(waitingVote("auto-attack-defense-mismatch", "Desequilíbrio Ataque vs Defesa", "Modelo de golos", "Requer ≥ 3 jogos nos últimos 5 marcadores reais."));
  } else {
    const homeAttackEdge = l5.homeGoalsFor / l5.homeGames - l5.awayGoalsAgainst / l5.awayGames;
    const awayAttackEdge = l5.awayGoalsFor / l5.awayGames - l5.homeGoalsAgainst / l5.homeGames;
    const hTotalEdge = l5.homeGoalsFor / l5.homeGames + l5.awayGoalsAgainst / l5.awayGames;
    const aTotalEdge = l5.awayGoalsFor / l5.awayGames + l5.homeGoalsAgainst / l5.homeGames;
    const mismatch = (hTotalEdge - aTotalEdge) * 0.5 + (homeAttackEdge - awayAttackEdge) * 0.35;
    const vote: "1" | "X" | "2" = mismatch >= 0.55 ? "1" : mismatch <= -0.55 ? "2" : "X";
    votes.push(executedVote("auto-attack-defense-mismatch", "Desequilíbrio Ataque vs Defesa", "Modelo de golos", vote, clamp(0.5 + Math.abs(mismatch) * 0.16, 0.52, 0.85), `Encaixe ataque/defesa L5: índice líquido ${mismatch >= 0 ? "+" : ""}${mismatch.toFixed(2)}.`));
  }

  // #7 auto-scoring-floor
  if (!forecastAvailable || homeOver05 === null || awayOver05 === null) {
    votes.push(waitingVote("auto-scoring-floor", "Capacidade Mínima de Golo (Team >0.5)", "Modelo de golos", "Sem probabilidades de golos por equipa."));
  } else {
    const gap = homeOver05 - awayOver05;
    const vote: "1" | "X" | "2" | "neutro" =
      gap >= 0.14 && homeOver05 >= 0.78
        ? "1"
        : gap <= -0.14 && awayOver05 >= 0.78
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-scoring-floor", "Capacidade Mínima de Golo (Team >0.5)", "Modelo de golos", vote, clamp(0.52 + Math.abs(gap) * 0.9, 0.52, 0.82), `Casa >0,5 ${pct(homeOver05)} vs Fora >0,5 ${pct(awayOver05)}.`));
  }

  // #8 auto-multi-market-goals-bias
  if (!forecastAvailable || over25Prob === null) {
    votes.push(waitingVote("auto-multi-market-goals-bias", "Coerência Golos–Resultado (O/U × 1X2)", "Modelo de golos", "Sem projeção Over 2,5 para cruzar com 1X2."));
  } else {
    const diff = match.homeXg - match.awayXg;
    const vote: "1" | "X" | "2" | "neutro" =
      over25Prob >= 0.56 && diff >= 0.45
        ? "1"
        : over25Prob >= 0.56 && diff <= -0.45
          ? "2"
          : over25Prob <= 0.4 && Math.abs(diff) <= 0.25
            ? "X"
            : "neutro";
    votes.push(executedVote("auto-multi-market-goals-bias", "Coerência Golos–Resultado (O/U × 1X2)", "Modelo de golos", vote, clamp(0.52 + Math.abs(diff) * 0.16, 0.52, 0.8), `Over 2,5 ${pct(over25Prob)} com diferença xG ${diff >= 0 ? "+" : ""}${diff.toFixed(2)}.`));
  }

  // ── 2. Forma e contexto (+8) ────────────────────────────────────────────

  // #9 auto-form-momentum-slope
  if (!hasForm || formHomeStats.weightedFormScore === null || formAwayStats.weightedFormScore === null || formHomeStats.ppg === null || formAwayStats.ppg === null) {
    votes.push(waitingVote("auto-form-momentum-slope", "Inclinação Recente da Forma (3j vs 5j)", "Forma e contexto", "Requer sequência de forma recente completa (3+ jogos)."));
  } else {
    const hSlope = formHomeStats.weightedFormScore - formHomeStats.ppg / 3;
    const aSlope = formAwayStats.weightedFormScore - formAwayStats.ppg / 3;
    const combinedHome = (formHomeStats.weightedFormScore - formAwayStats.weightedFormScore) + (hSlope - aSlope) * 0.7;
    const vote: "1" | "X" | "2" | "neutro" =
      combinedHome >= 0.14 ? "1" : combinedHome <= -0.14 ? "2" : "neutro";
    votes.push(executedVote("auto-form-momentum-slope", "Inclinação Recente da Forma (3j vs 5j)", "Forma e contexto", vote, clamp(0.5 + Math.abs(combinedHome) * 0.45, 0.52, 0.82), `Tendência ponderada: Casa ${hSlope >= 0 ? "+" : ""}${(hSlope * 100).toFixed(0)} p.p. vs Fora ${aSlope >= 0 ? "+" : ""}${(aSlope * 100).toFixed(0)} p.p.`));
  }

  // #10 auto-home-fortress
  if (!hasForm || formHomeStats.ppg === null || formAwayStats.ppg === null) {
    votes.push(waitingVote("auto-home-fortress", "Fator Casa Consistente", "Forma e contexto", "Sem registo de forma para avaliar fator casa."));
  } else {
    const strongHome = formHomeStats.ppg >= 1.8 && formHomeStats.losses <= 1;
    const vulnerableAway = formAwayStats.ppg <= 1.25;
    const vote: "1" | "X" | "2" | "neutro" =
      strongHome && (vulnerableAway || formHomeStats.ppg - formAwayStats.ppg >= 0.7)
        ? "1"
        : "neutro";
    votes.push(executedVote("auto-home-fortress", "Fator Casa Consistente", "Forma e contexto", vote, vote === "1" ? clamp(0.56 + (formHomeStats.ppg - 1.5) * 0.14, 0.56, 0.82) : 0.48, `Casa ${formHomeStats.ppg.toFixed(2)} pts/j (${formHomeStats.wins}V/${formHomeStats.games}j) vs Fora ${formAwayStats.ppg.toFixed(2)} pts/j.`));
  }

  // #11 auto-away-resilience
  if (!hasForm || formHomeStats.ppg === null || formAwayStats.ppg === null) {
    votes.push(waitingVote("auto-away-resilience", "Resiliência Forasteira", "Forma e contexto", "Sem forma recente suficiente."));
  } else {
    const strongAway = formAwayStats.ppg >= 1.8 && formAwayStats.losses <= 1;
    const weakHome = formHomeStats.ppg <= 1.3;
    const vote: "1" | "X" | "2" | "neutro" =
      strongAway && (weakHome || formAwayStats.ppg - formHomeStats.ppg >= 0.7)
        ? "2"
        : "neutro";
    votes.push(executedVote("auto-away-resilience", "Resiliência Forasteira", "Forma e contexto", vote, vote === "2" ? clamp(0.56 + (formAwayStats.ppg - 1.5) * 0.14, 0.56, 0.82) : 0.48, `Fora ${formAwayStats.ppg.toFixed(2)} pts/j (${formAwayStats.losses}D) vs Casa ${formHomeStats.ppg.toFixed(2)} pts/j.`));
  }

  // #12 auto-gd-per-match-gap
  if (!l5 || l5.homeGames === 0 || l5.awayGames === 0) {
    votes.push(waitingVote("auto-gd-per-match-gap", "Diferencial de Golos por Jogo (L5)", "Forma e contexto", "A aguardar últimos 5 marcadores da ESPN."));
  } else {
    const hGd = (l5.homeGoalsFor - l5.homeGoalsAgainst) / l5.homeGames;
    const aGd = (l5.awayGoalsFor - l5.awayGoalsAgainst) / l5.awayGames;
    const gap = hGd - aGd;
    const vote: "1" | "X" | "2" = gap >= 0.45 ? "1" : gap <= -0.45 ? "2" : "X";
    votes.push(executedVote("auto-gd-per-match-gap", "Diferencial de Golos por Jogo (L5)", "Forma e contexto", vote, clamp(0.5 + Math.abs(gap) * 0.16, 0.52, 0.86), `DG/j últimos 5: Casa ${hGd >= 0 ? "+" : ""}${hGd.toFixed(2)} vs Fora ${aGd >= 0 ? "+" : ""}${aGd.toFixed(2)}.`));
  }

  // #13 auto-defensive-tightness
  if (!l5 || l5.homeGames < 3 || l5.awayGames < 3) {
    votes.push(waitingVote("auto-defensive-tightness", "Solidez Defensiva Recente", "Forma e contexto", "A aguardar golos sofridos dos últimos 5 jogos."));
  } else {
    const hConcede = l5.homeGoalsAgainst / l5.homeGames;
    const aConcede = l5.awayGoalsAgainst / l5.awayGames;
    const gap = aConcede - hConcede; // positive = home defends better
    const vote: "1" | "X" | "2" | "neutro" =
      gap >= 0.55 ? "1" : gap <= -0.55 ? "2" : hConcede <= 0.8 && aConcede <= 0.8 ? "X" : "neutro";
    votes.push(executedVote("auto-defensive-tightness", "Solidez Defensiva Recente", "Forma e contexto", vote, clamp(0.52 + Math.abs(gap) * 0.16, 0.52, 0.82), `Golos sofridos/j: Casa ${hConcede.toFixed(2)} vs Fora ${aConcede.toFixed(2)}.`));
  }

  // #14 auto-attacking-surge
  if (!l5 || l5.homeGames < 3 || l5.awayGames < 3) {
    votes.push(waitingVote("auto-attacking-surge", "Explosão Ofensiva Recente", "Forma e contexto", "A aguardar produção ofensiva recente."));
  } else {
    const hScore = l5.homeGoalsFor / l5.homeGames;
    const aScore = l5.awayGoalsFor / l5.awayGames;
    const gap = hScore - aScore;
    const vote: "1" | "X" | "2" | "neutro" =
      gap >= 0.65 && hScore >= 1.6
        ? "1"
        : gap <= -0.65 && aScore >= 1.6
          ? "2"
          : "neutro";
    votes.push(executedVote("auto-attacking-surge", "Explosão Ofensiva Recente", "Forma e contexto", vote, clamp(0.52 + Math.abs(gap) * 0.14, 0.52, 0.84), `Golos marcados/j: Casa ${hScore.toFixed(2)} vs Fora ${aScore.toFixed(2)}.`));
  }

  // #15 auto-season-goal-balance
  const ss = context?.seasonStats;
  const sHgf = parseGoalDiffString(ss?.homeGoals);
  const sHga = parseGoalDiffString(ss?.homeConceded);
  const sAgf = parseGoalDiffString(ss?.awayGoals);
  const sAga = parseGoalDiffString(ss?.awayConceded);
  if (sHgf === null || sHga === null || sAgf === null || sAga === null) {
    votes.push(waitingVote("auto-season-goal-balance", "Balanço Ofensivo/Defensivo da Época", "Forma e contexto", "Estatísticas acumuladas da época indisponíveis."));
  } else {
    const hBal = sHgf - sHga;
    const aBal = sAgf - sAga;
    const net = hBal - aBal;
    const vote: "1" | "X" | "2" = net >= 8 ? "1" : net <= -8 ? "2" : "X";
    votes.push(executedVote("auto-season-goal-balance", "Balanço Ofensivo/Defensivo da Época", "Forma e contexto", vote, clamp(0.52 + Math.min(0.32, Math.abs(net) * 0.008), 0.52, 0.85), `Saldo da época: Casa ${hBal >= 0 ? "+" : ""}${hBal} vs Fora ${aBal >= 0 ? "+" : ""}${aBal}.`));
  }

  // #16 auto-congested-14d-load
  const rh14 = evoDiagnostics.restHome?.gamesLast14d ?? 0;
  const ra14 = evoDiagnostics.restAway?.gamesLast14d ?? 0;
  if (rh14 === 0 && ra14 === 0) {
    votes.push(waitingVote("auto-congested-14d-load", "Carga de Calendário (14 Dias)", "Forma e contexto", "Sem densidade de jogos nos últimos 14 dias."));
  } else {
    const loadDiff = ra14 - rh14; // positive = away played more games recently
    const vote: "1" | "X" | "2" | "neutro" =
      loadDiff >= 2 ? "1" : loadDiff <= -2 ? "2" : "neutro";
    votes.push(executedVote("auto-congested-14d-load", "Carga de Calendário (14 Dias)", "Forma e contexto", vote, vote === "neutro" ? 0.5 : clamp(0.55 + Math.abs(loadDiff) * 0.04, 0.55, 0.72), `Jogos últimos 14d: Casa ${rh14} vs Fora ${ra14}.`));
  }

  // ── 3. Mercados e preços (+6) ───────────────────────────────────────────

  // #17 auto-vig-health
  if (!fair || overround === null) {
    votes.push(waitingVote("auto-vig-health", "Auditoria de Liquidez e Margem", "Mercados e preços", "Sem odds 1X2 completas para medir margem."));
  } else {
    const vigPct = (overround - 1) * 100;
    const topCode = pick1X2(fair.home, fair.draw, fair.away);
    const topFairP = topCode === "1" ? fair.home : topCode === "X" ? fair.draw : fair.away;
    const vote: "1" | "X" | "2" | "neutro" =
      overround <= 1.07 && topFairP >= 0.45 ? topCode : "neutro";
    votes.push(executedVote("auto-vig-health", "Auditoria de Liquidez e Margem", "Mercados e preços", vote, clamp(0.52 + (1.1 - overround) * 2.5, 0.5, 0.78), `Margem ${vigPct.toFixed(1)}% · favorito justo ${topCode} (${pct(topFairP)}).`));
  }

  // #18 auto-favorite-margin-gap
  if (!fair) {
    votes.push(waitingVote("auto-favorite-margin-gap", "Margem Líquida do Favorito Justo", "Mercados e preços", "Sem mercado justo 1X2."));
  } else {
    const sorted = [
      { k: "1" as const, p: fair.home },
      { k: "X" as const, p: fair.draw },
      { k: "2" as const, p: fair.away },
    ].sort((a, b) => b.p - a.p);
    const margin = sorted[0].p - sorted[1].p;
    const vote: "1" | "X" | "2" = margin >= 0.14 ? sorted[0].k : margin <= 0.05 ? "X" : sorted[0].k;
    votes.push(executedVote("auto-favorite-margin-gap", "Margem Líquida do Favorito Justo", "Mercados e preços", vote, clamp(0.5 + margin * 0.9, 0.5, 0.88), `Diferença 1.º vs 2.º no mercado: +${(margin * 100).toFixed(1)} p.p. (${sorted[0].k}).`));
  }

  // #19 auto-closing-steam-strength
  const lm = context?.lineMovement;
  if (!lm || !lm.openHomeOdds || !lm.closeHomeOdds || !lm.openAwayOdds || !lm.closeAwayOdds) {
    votes.push(waitingVote("auto-closing-steam-strength", "Velocidade do Steam (Abertura→Fecho)", "Mercados e preços", "Sem linha de abertura e fecho completas."));
  } else {
    const hPctMove = (lm.openHomeOdds - lm.closeHomeOdds) / lm.openHomeOdds;
    const aPctMove = (lm.openAwayOdds - lm.closeAwayOdds) / lm.openAwayOdds;
    const netSteam = hPctMove - aPctMove;
    const vote: "1" | "X" | "2" | "neutro" =
      netSteam >= 0.06 ? "1" : netSteam <= -0.06 ? "2" : "neutro";
    votes.push(executedVote("auto-closing-steam-strength", "Velocidade do Steam (Abertura→Fecho)", "Mercados e preços", vote, clamp(0.54 + Math.abs(netSteam) * 1.1, 0.54, 0.86), `Variação relativa abertura→fecho: Casa ${(hPctMove * 100).toFixed(1)}% vs Fora ${(aPctMove * 100).toFixed(1)}%.`));
  }

  // #20 auto-ou-implied-tempo
  if (!lm || lm.overUnderLine === null || !lm.overOdds || !lm.underOdds || lm.overOdds <= 1 || lm.underOdds <= 1) {
    votes.push(waitingVote("auto-ou-implied-tempo", "Pressão da Linha O/U no 1X2", "Mercados e preços", "Sem linha Over/Under publicada pela ESPN."));
  } else {
    const invO = 1 / lm.overOdds;
    const invU = 1 / lm.underOdds;
    const pOver = invO / (invO + invU);
    const xgDiff = match.homeXg - match.awayXg;
    const vote: "1" | "X" | "2" | "neutro" =
      lm.overUnderLine <= 2.25 && (1 - pOver) >= 0.54 && Math.abs(xgDiff) < 0.25
        ? "X"
        : lm.overUnderLine >= 2.5 && pOver >= 0.53 && Math.abs(xgDiff) >= 0.45
          ? xgDiff > 0
            ? "1"
            : "2"
          : "neutro";
    votes.push(executedVote("auto-ou-implied-tempo", "Pressão da Linha O/U no 1X2", "Mercados e preços", vote, clamp(0.52 + Math.abs(pOver - 0.5) * 0.7, 0.52, 0.78), `Linha O/U ${lm.overUnderLine} (Over justo ${pct(pOver)}).`));
  }

  // #21 auto-spread-alignment
  const spreadNum = parseSpreadLineNumber(lm?.spreadLine);
  if (spreadNum === null || !forecastAvailable) {
    votes.push(waitingVote("auto-spread-alignment", "Alinhamento Spread ESPN vs 1X2", "Mercados e preços", "Sem handicap/spread publicado pela ESPN."));
  } else {
    // Negative home spread = home is favored
    const vote: "1" | "X" | "2" =
      spreadNum <= -0.5 ? "1" : spreadNum >= 0.5 ? "2" : "X";
    votes.push(executedVote("auto-spread-alignment", "Alinhamento Spread ESPN vs 1X2", "Mercados e preços", vote, clamp(0.54 + Math.min(0.28, Math.abs(spreadNum) * 0.14), 0.54, 0.84), `Spread casa ${lm?.spreadLine} alinha tendência em ${vote}.`));
  }

  // #22 auto-underdog-value-guard
  if (!fair || !evoDiagnostics.shin || !effectiveProbs) {
    votes.push(waitingVote("auto-underdog-value-guard", "Filtro Anti-Armadilha de Zebra", "Mercados e preços", "Requer odds 1X2 e decomposição Shin."));
  } else {
    const shinTop = pick1X2(evoDiagnostics.shin.home, evoDiagnostics.shin.draw, evoDiagnostics.shin.away);
    const modelTop = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const aligned = shinTop === modelTop && !marketGapWarning;
    votes.push(executedVote("auto-underdog-value-guard", "Filtro Anti-Armadilha de Zebra", "Mercados e preços", aligned ? modelTop : "neutro", aligned ? 0.64 : 0.45, aligned ? `Shin (${shinTop}) e modelo (${modelTop}) convergem sem risco de sobrevalorização.` : `Shin (${shinTop}) diverge ou alerta risco de favorito público.`));
  }

  // ── 4. Tática e alinhamentos (+6) ───────────────────────────────────────

  const st = context?.standings;
  const hasStandingsPpg = Boolean(
    st && st.homePoints !== null && st.awayPoints !== null && st.homePlayed && st.awayPlayed && st.homePlayed > 0 && st.awayPlayed > 0
  );

  // #23 auto-ppg-pace-gap
  if (!hasStandingsPpg || !st) {
    votes.push(waitingVote("auto-ppg-pace-gap", "Ritmo de Pontuação da Época (PPG Tabela)", "Tática e alinhamentos", "Requer pontos e jogos disputados na tabela oficial."));
  } else {
    const hPpg = st.homePoints! / st.homePlayed!;
    const aPpg = st.awayPoints! / st.awayPlayed!;
    const gap = hPpg - aPpg;
    const vote: "1" | "X" | "2" = gap >= 0.32 ? "1" : gap <= -0.32 ? "2" : "X";
    votes.push(executedVote("auto-ppg-pace-gap", "Ritmo de Pontuação da Época (PPG Tabela)", "Tática e alinhamentos", vote, clamp(0.5 + Math.abs(gap) * 0.25, 0.52, 0.88), `PPG liga: Casa ${hPpg.toFixed(2)} pts/j vs Fora ${aPpg.toFixed(2)} pts/j.`));
  }

  // #24 auto-table-tier-gap
  if (!st || st.homeRank === null || st.awayRank === null) {
    votes.push(waitingVote("auto-table-tier-gap", "Separação de Escalões na Tabela", "Tática e alinhamentos", "A aguardar posições oficiais na tabela."));
  } else {
    const rankGap = st.awayRank - st.homeRank; // positive = home higher in table
    const vote: "1" | "X" | "2" | "neutro" =
      rankGap >= 5 ? "1" : rankGap <= -5 ? "2" : Math.abs(rankGap) <= 1 ? "X" : "neutro";
    votes.push(executedVote("auto-table-tier-gap", "Separação de Escalões na Tabela", "Tática e alinhamentos", vote, clamp(0.52 + Math.abs(rankGap) * 0.022, 0.52, 0.85), `Diferença de tabela: #${st.homeRank} vs #${st.awayRank} (${rankGap >= 0 ? "+" : ""}${rankGap} pos.).`));
  }

  // #25 auto-standings-gd-trend
  const hTabGd = parseGoalDiffString(st?.homeDiff);
  const aTabGd = parseGoalDiffString(st?.awayDiff);
  if (!st || hTabGd === null || aTabGd === null) {
    votes.push(waitingVote("auto-standings-gd-trend", "Tendência Líquida de Saldo na Liga", "Tática e alinhamentos", "Sem saldo de golos oficial da classificação."));
  } else {
    const hPg = (st.homePlayed ?? 10) > 0 ? hTabGd / (st.homePlayed ?? 10) : hTabGd / 15;
    const aPg = (st.awayPlayed ?? 10) > 0 ? aTabGd / (st.awayPlayed ?? 10) : aTabGd / 15;
    const gap = hPg - aPg;
    const vote: "1" | "X" | "2" = gap >= 0.35 ? "1" : gap <= -0.35 ? "2" : "X";
    votes.push(executedVote("auto-standings-gd-trend", "Tendência Líquida de Saldo na Liga", "Tática e alinhamentos", vote, clamp(0.5 + Math.abs(gap) * 0.22, 0.52, 0.86), `DG/j tabela: Casa ${hPg >= 0 ? "+" : ""}${hPg.toFixed(2)} vs Fora ${aPg >= 0 ? "+" : ""}${aPg.toFixed(2)}.`));
  }

  // #26 auto-midtable-draw-trap
  if (!st || st.homeRank === null || st.awayRank === null || !hasStandingsPpg) {
    votes.push(waitingVote("auto-midtable-draw-trap", "Armadilha de Equilíbrio a Meio da Tabela", "Tática e alinhamentos", "Requer tabela e ritmo de pontos."));
  } else {
    const rankClose = Math.abs(st.homeRank - st.awayRank) <= 3;
    const ppgClose = Math.abs(st.homePoints! / st.homePlayed! - st.awayPoints! / st.awayPlayed!) <= 0.22;
    const midBand = Math.min(st.homeRank, st.awayRank) >= 5;
    const vote: "1" | "X" | "2" | "neutro" = rankClose && ppgClose && midBand ? "X" : "neutro";
    votes.push(executedVote("auto-midtable-draw-trap", "Armadilha de Equilíbrio a Meio da Tabela", "Tática e alinhamentos", vote, vote === "X" ? 0.58 : 0.48, vote === "X" ? `Duelo equilibrado #${st.homeRank} vs #${st.awayRank} com PPG idêntico.` : `Sem simetria de meio da tabela (#${st.homeRank} vs #${st.awayRank}).`));
  }

  // #27 auto-formation-tempo-bias
  const hFormIdx = formationAttackIndex(context?.lineups?.home?.formation);
  const aFormIdx = formationAttackIndex(context?.lineups?.away?.formation);
  if (hFormIdx === null || aFormIdx === null) {
    votes.push(waitingVote("auto-formation-tempo-bias", "Perfil Tático das Formações Oficiais", "Tática e alinhamentos", "A aguardar desenhos táticos oficiais do 11 inicial."));
  } else {
    const gap = hFormIdx - aFormIdx;
    const vote: "1" | "X" | "2" | "neutro" =
      gap >= 0.28 ? "1" : gap <= -0.28 ? "2" : "neutro";
    votes.push(executedVote("auto-formation-tempo-bias", "Perfil Tático das Formações Oficiais", "Tática e alinhamentos", vote, clamp(0.52 + Math.abs(gap) * 0.28, 0.52, 0.72), `Esquemas ${context?.lineups?.home?.formation} vs ${context?.lineups?.away?.formation}.`));
  }

  // #28 auto-tactical-counter-fit
  if (!context?.lineups?.home && !context?.lineups?.away) {
    votes.push(waitingVote("auto-tactical-counter-fit", "Encaixe Tático Transição vs Posse", "Tática e alinhamentos", "Requer onzes iniciais publicados para avaliar perfil tático."));
  } else if (!l5) {
    votes.push(waitingVote("auto-tactical-counter-fit", "Encaixe Tático Transição vs Posse", "Tática e alinhamentos", "Requer últimos 5 marcadores para cruzar com o onze."));
  } else {
    const hStarters = context.lineups?.home?.starters ?? [];
    const aStarters = context.lineups?.away?.starters ?? [];
    const countAtt = (list: TeamLineup["starters"]) =>
      list.filter((p) => /^(f|fw|st|cf|lw|rw|ss|w|att|av)/i.test(p.position.trim())).length;
    const attEdge = countAtt(hStarters) - countAtt(aStarters);
    const l5Edge = (l5.homeGoalsFor - l5.awayGoalsFor) / Math.max(1, l5.homeGames);
    const composite = attEdge * 0.35 + l5Edge * 0.45;
    const vote: "1" | "X" | "2" | "neutro" =
      composite >= 0.45 ? "1" : composite <= -0.45 ? "2" : "neutro";
    votes.push(executedVote("auto-tactical-counter-fit", "Encaixe Tático Transição vs Posse", "Tática e alinhamentos", vote, clamp(0.52 + Math.abs(composite) * 0.14, 0.52, 0.76), `Frente ofensiva ${countAtt(hStarters)} vs ${countAtt(aStarters)} avançados.`));
  }

  // ── 5. Jogadores e disponibilidade (+4) ────────────────────────────────

  const av = context?.availability;

  // #29 auto-injury-severity-ratio
  if (!av) {
    votes.push(waitingVote("auto-injury-severity-ratio", "Rácio de Baixas Médicas (Casa/Fora)", "Jogadores e disponibilidade", "Lista clínica ainda não consultada."));
  } else {
    const hBase = Math.max(18, av.homeRosterCount || 22);
    const aBase = Math.max(18, av.awayRosterCount || 22);
    const hPct = av.homeInjuries / hBase;
    const aPct = av.awayInjuries / aBase;
    const diff = aPct - hPct;
    const vote: "1" | "X" | "2" | "neutro" = diff >= 0.08 ? "1" : diff <= -0.08 ? "2" : "neutro";
    votes.push(executedVote("auto-injury-severity-ratio", "Rácio de Baixas Médicas (Casa/Fora)", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : clamp(0.54 + Math.abs(diff) * 0.9, 0.54, 0.78), `Impacto clínico: Casa ${av.homeInjuries}/${hBase} vs Fora ${av.awayInjuries}/${aBase}.`));
  }

  // #30 auto-lineup-attack-delta
  if (evoDiagnostics.lineupRecalc.status !== "executed") {
    votes.push(waitingVote("auto-lineup-attack-delta", "Impacto Ofensivo do Onze Confirmado", "Jogadores e disponibilidade", "Sem onzes oficiais confirmados pré-jogo."));
  } else {
    const netDelta =
      (evoDiagnostics.lineupRecalc.adjustedHomeXg - match.homeXg) -
      (evoDiagnostics.lineupRecalc.adjustedAwayXg - match.awayXg);
    const vote: "1" | "X" | "2" | "neutro" =
      netDelta >= 0.08 ? "1" : netDelta <= -0.08 ? "2" : "neutro";
    votes.push(executedVote("auto-lineup-attack-delta", "Impacto Ofensivo do Onze Confirmado", "Jogadores e disponibilidade", vote, clamp(0.54 + Math.abs(netDelta) * 0.6, 0.54, 0.78), `Delta de xG no 11: ${netDelta >= 0 ? "+" : ""}${netDelta.toFixed(2)}.`));
  }

  // #31 auto-bench-impact-depth
  if (evoDiagnostics.benchDepth.status !== "executed") {
    votes.push(waitingVote("auto-bench-impact-depth", "Qualidade de Opções no Banco", "Jogadores e disponibilidade", "Banco de suplentes ainda não publicado."));
  } else {
    const bd = evoDiagnostics.benchDepth;
    const diff = bd.homeDepth - bd.awayDepth;
    const vote: "1" | "X" | "2" | "neutro" =
      bd.edgeSide !== "neutro"
        ? bd.edgeSide
        : diff >= 1.5
          ? "1"
          : diff <= -1.5
            ? "2"
            : "neutro";
    votes.push(executedVote("auto-bench-impact-depth", "Qualidade de Opções no Banco", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.61, bd.note));
  }

  // #32 auto-roster-continuity
  if (!av || (av.homeRosterCount === 0 && av.awayRosterCount === 0)) {
    votes.push(waitingVote("auto-roster-continuity", "Estabilidade de Plantel & Ausências", "Jogadores e disponibilidade", "Contagem oficial de convocados indisponível."));
  } else {
    const healthyEdge =
      (av.awayInjuries >= 3 && av.homeInjuries <= 1) ||
      av.homeRosterCount - av.awayRosterCount >= 4;
    const awayEdge =
      (av.homeInjuries >= 3 && av.awayInjuries <= 1) ||
      av.awayRosterCount - av.homeRosterCount >= 4;
    const vote: "1" | "X" | "2" | "neutro" =
      healthyEdge && !awayEdge ? "1" : awayEdge && !healthyEdge ? "2" : "neutro";
    votes.push(executedVote("auto-roster-continuity", "Estabilidade de Plantel & Ausências", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.6, `Convocados: ${av.homeRosterCount} casa / ${av.awayRosterCount} fora (${av.homeInjuries} vs ${av.awayInjuries} baixas).`));
  }

  // ── 6. Risco e decisão (+2) ────────────────────────────────────────────

  // #33 auto-tail-edge-guard
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-tail-edge-guard", "Controlo de Risco de Cauda & Odd Mínima", "Risco e decisão", "Sem distribuição de probabilidades válida."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const topP = topC === "1" ? effectiveProbs.home : topC === "X" ? effectiveProbs.draw : effectiveProbs.away;
    const tailOk = !marketGapWarning && topP >= 0.47 && reliability.total >= 50;
    votes.push(executedVote("auto-tail-edge-guard", "Controlo de Risco de Cauda & Odd Mínima", "Risco e decisão", tailOk ? topC : "neutro", tailOk ? clamp(topP, 0.52, 0.85) : 0.45, tailOk ? `Risco de cauda controlado em ${topC} (${pct(topP)}; fiabilidade ${reliability.total}/100).` : "Exposição lateral ou confiança abaixo do patamar mínimo."));
  }

  // #34 auto-kelly-risk-sizing
  if (!forecastAvailable || avgModelTvd === null) {
    votes.push(waitingVote("auto-kelly-risk-sizing", "Filtro de Exposição Kelly & Dispersão", "Risco e decisão", "Sem dispersão inter-modelos calculada."));
  } else {
    const topC = effectiveProbs ? pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away) : "neutro";
    const tightAgreement = avgModelTvd <= 0.065 && !marketGapWarning && topC !== "neutro";
    votes.push(executedVote("auto-kelly-risk-sizing", "Filtro de Exposição Kelly & Dispersão", "Risco e decisão", tightAgreement ? topC : "neutro", tightAgreement ? clamp(0.75 - avgModelTvd * 2, 0.54, 0.82) : 0.45, `Dispersão inter-modelos TVD=${(avgModelTvd * 100).toFixed(1)} p.p. · Kelly=${(kellyFraction * 100).toFixed(1)}%.`));
  }

  // ── 7. Aprendizagem e validação (+2) ───────────────────────────────────

  // #35 auto-brier-league-guard
  if (!forecastAvailable || !effectiveProbs) {
    votes.push(waitingVote("auto-brier-league-guard", "Guarda Histórica de Brier na Liga", "Aprendizagem e validação", "Sem previsão 1X2 ativa para auditar."));
  } else {
    const topC = pick1X2(effectiveProbs.home, effectiveProbs.draw, effectiveProbs.away);
    const bias = learningState?.leagueMarketBias?.[`${match.league}|${topC}`];
    if (bias && bias.status === "sobreconfiante" && bias.resolved >= 6) {
      votes.push(executedVote("auto-brier-league-guard", "Guarda Histórica de Brier na Liga", "Aprendizagem e validação", "neutro", 0.4, `Veto histórico em ${match.league} (${topC}): Brier ${bias.brier.toFixed(3)}, gap ${bias.calibrationGapPp} p.p.`));
    } else {
      votes.push(executedVote("auto-brier-league-guard", "Guarda Histórica de Brier na Liga", "Aprendizagem e validação", topC, bias?.status === "subavaliado" ? 0.72 : 0.62, bias ? `Histórico local ${match.league} (${topC}): ${bias.resolved}j, Brier ${bias.brier.toFixed(3)}.` : `Sem degradação histórica registada em ${match.league} (${topC}).`));
    }
  }

  // #36 auto-multi-model-quorum
  if (!forecastAvailable || !rawModelProbabilities) {
    votes.push(waitingVote("auto-multi-model-quorum", "Quórum Inter-Modelos (DC × Elo × ZIP × Shin)", "Aprendizagem e validação", "Sem matriz de modelos base."));
  } else {
    const modelTops: Array<"1" | "X" | "2"> = [
      pick1X2(rawModelProbabilities.home, rawModelProbabilities.draw, rawModelProbabilities.away),
    ];
    if (evoDiagnostics.zip) {
      modelTops.push(pick1X2(evoDiagnostics.zip.zipHome, evoDiagnostics.zip.zipDraw, evoDiagnostics.zip.zipAway));
    }
    if (evoDiagnostics.elo?.eligible) {
      modelTops.push(pick1X2(evoDiagnostics.elo.eloProbHome, evoDiagnostics.elo.eloProbDraw, evoDiagnostics.elo.eloProbAway));
    }
    if (evoDiagnostics.shin) {
      modelTops.push(pick1X2(evoDiagnostics.shin.home, evoDiagnostics.shin.draw, evoDiagnostics.shin.away));
    }
    const counts = { "1": 0, X: 0, "2": 0 };
    for (const c of modelTops) counts[c]++;
    const bestPair = (["1", "X", "2"] as const).map((k) => ({ k, n: counts[k] })).sort((a, b) => b.n - a.n)[0];
    const quorum = modelTops.length >= 2 && bestPair.n >= Math.ceil(modelTops.length * 0.75);
    votes.push(executedVote("auto-multi-model-quorum", "Quórum Inter-Modelos (DC × Elo × ZIP × Shin)", "Aprendizagem e validação", quorum ? bestPair.k : "neutro", quorum ? clamp(0.56 + bestPair.n * 0.06, 0.58, 0.86) : 0.45, `Quórum de ${bestPair.n}/${modelTops.length} modelos estruturais em ${bestPair.k}.`));
  }

  return votes;
}

export type AutonomousLiveInputs = {
  match: MatchView;
  fc: LiveForecast | null;
  detail?: MatchDetail | null;
  context?: MatchAgentContext | null;
  hasHist: boolean;
  hasForm: boolean;
  learningState?: AgentLearningState | null;
};

/**
 * Evaluates 20 autonomous conditional live quantitative agents.
 * Strictly checks telemetry presence (`tel.*`, `recentMomentum`, `lineups`, `timeline`)
 * and returns `waiting` whenever live feeds have not yet published a signal.
 */
export function buildAutonomousLiveAgents(
  input: AutonomousLiveInputs
): AgentConsensusVote[] {
  const { match, fc, detail, hasHist, hasForm, learningState } = input;
  const tel = fc?.telemetrySummary;
  const votes: AgentConsensusVote[] = [];

  const isHardBlocked = Boolean(!fc || fc.varFreezeAlert || fc.scoreReconciled === false);

  // ── 1. Ritmo live (+7) ─────────────────────────────────────────────────

  // #1 auto-live-xg-residual
  if (!fc || !tel?.hasLiveXg || !tel.liveXg) {
    votes.push(waitingVote("auto-live-xg-residual", "Diferencial xG vs Marcador (Regressão)", "Ritmo live", "Sem xG ao vivo publicado pela ESPN."));
  } else {
    const hRes = tel.liveXg.home - fc.score.home;
    const aRes = tel.liveXg.away - fc.score.away;
    const net = hRes - aRes;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked ? "neutro" : net >= 0.45 ? "1" : net <= -0.45 ? "2" : "neutro";
    votes.push(executedVote("auto-live-xg-residual", "Diferencial xG vs Marcador (Regressão)", "Ritmo live", vote, clamp(0.54 + Math.abs(net) * 0.18, 0.54, 0.84), `xG vs marcador: Casa ${hRes >= 0 ? "+" : ""}${hRes.toFixed(2)} vs Fora ${aRes >= 0 ? "+" : ""}${aRes.toFixed(2)}.`));
  }

  // #2 auto-live-shot-volume
  if (!fc || !tel?.hasTotalShots || !tel.totalShots) {
    votes.push(waitingVote("auto-live-shot-volume", "Volume Bruto de Finalização Live", "Ritmo live", "Sem contagem de remates totais."));
  } else {
    const gap = tel.totalShots.home - tel.totalShots.away;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked ? "neutro" : gap >= 4 ? "1" : gap <= -4 ? "2" : "neutro";
    votes.push(executedVote("auto-live-shot-volume", "Volume Bruto de Finalização Live", "Ritmo live", vote, clamp(0.52 + Math.abs(gap) * 0.03, 0.52, 0.82), `Remates totais: ${tel.totalShots.home}–${tel.totalShots.away} ao min. ${fc.minute}'.`));
  }

  // #3 auto-live-sot-precision
  if (!fc || !tel?.hasShotsOnTarget || !tel.shotsOnTarget) {
    votes.push(waitingVote("auto-live-sot-precision", "Precisão de Enquadramento à Baliza", "Ritmo live", "Sem remates enquadrados disponíveis."));
  } else {
    const gap = tel.shotsOnTarget.home - tel.shotsOnTarget.away;
    const hPrec = tel.totalShots && tel.totalShots.home > 0 ? tel.shotsOnTarget.home / tel.totalShots.home : 0.35;
    const aPrec = tel.totalShots && tel.totalShots.away > 0 ? tel.shotsOnTarget.away / tel.totalShots.away : 0.35;
    const composite = gap * 0.25 + (hPrec - aPrec) * 1.4;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked ? "neutro" : composite >= 0.45 ? "1" : composite <= -0.45 ? "2" : "neutro";
    votes.push(executedVote("auto-live-sot-precision", "Precisão de Enquadramento à Baliza", "Ritmo live", vote, clamp(0.53 + Math.abs(composite) * 0.14, 0.53, 0.84), `Enquadramento ${tel.shotsOnTarget.home}–${tel.shotsOnTarget.away} (${(hPrec * 100).toFixed(0)}% vs ${(aPrec * 100).toFixed(0)}%).`));
  }

  // #4 auto-live-possession-utility
  if (!fc || !tel?.hasPossession || !tel.possession || (!tel.hasTotalShots && !tel.hasShotsOnTarget)) {
    votes.push(waitingVote("auto-live-possession-utility", "Posse Útil vs Esterilidade", "Ritmo live", "Requer posse de bola + remates para distinguir posse útil."));
  } else {
    const pDiff = tel.possession.home - tel.possession.away;
    const sDiff = (tel.shotsOnTarget?.home ?? tel.totalShots?.home ?? 0) - (tel.shotsOnTarget?.away ?? tel.totalShots?.away ?? 0);
    const alignedHome = pDiff >= 10 && sDiff >= 2;
    const alignedAway = pDiff <= -10 && sDiff <= -2;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked ? "neutro" : alignedHome ? "1" : alignedAway ? "2" : "neutro";
    votes.push(executedVote("auto-live-possession-utility", "Posse Útil vs Esterilidade", "Ritmo live", vote, alignedHome || alignedAway ? 0.65 : 0.48, `Posse ${tel.possession.home}%–${tel.possession.away}% · dif. remates ${sDiff >= 0 ? "+" : ""}${sDiff}.`));
  }

  // #5 auto-live-momentum-10m
  if (!fc || !fc.recentMomentum) {
    votes.push(waitingVote("auto-live-momentum-10m", "Aceleração nos Últimos 10 Minutos", "Ritmo live", "A acumular janela temporal de ≥ 3 min entre snapshots."));
  } else {
    const rm = fc.recentMomentum;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked
        ? "neutro"
        : rm.dominantSide === "home"
          ? "1"
          : rm.dominantSide === "away"
            ? "2"
            : "neutro";
    votes.push(executedVote("auto-live-momentum-10m", "Aceleração nos Últimos 10 Minutos", "Ritmo live", vote, rm.dominantSide !== "balanced" ? 0.68 : 0.5, rm.summary));
  }

  // #6 auto-live-box-pressure
  if (!fc || !tel || (!tel.hasCorners && !tel.hasTotalShots)) {
    votes.push(waitingVote("auto-live-box-pressure", "Pressão na Área (Cantos + Remates)", "Ritmo live", "Sem cantos nem remates para medir pressão na área."));
  } else {
    const cDiff = tel.corners ? tel.corners.home - tel.corners.away : 0;
    const sDiff = tel.totalShots ? tel.totalShots.home - tel.totalShots.away : 0;
    const boxScore = cDiff * 0.55 + sDiff * 0.25;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked ? "neutro" : boxScore >= 2.2 ? "1" : boxScore <= -2.2 ? "2" : "neutro";
    votes.push(executedVote("auto-live-box-pressure", "Pressão na Área (Cantos + Remates)", "Ritmo live", vote, clamp(0.52 + Math.abs(boxScore) * 0.04, 0.52, 0.82), `Pressão área: índice ${boxScore >= 0 ? "+" : ""}${boxScore.toFixed(1)} (cantos ${tel.corners?.home ?? 0}–${tel.corners?.away ?? 0}).`));
  }

  // #7 auto-live-tempo-autocorr
  if (!fc || !tel?.hasLiveXg || !tel.liveXg || fc.minute < 10) {
    votes.push(waitingVote("auto-live-tempo-autocorr", "Ritmo Composto xG/Minuto vs Prior", "Ritmo live", "Requer xG live após min. 10."));
  } else {
    const preRate = (match.homeXg + match.awayXg) / 90;
    const liveRate = (tel.liveXg.home + tel.liveXg.away) / Math.max(10, fc.minute);
    const ratio = preRate > 0 ? liveRate / preRate : 1;
    const topSide = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked
        ? "neutro"
        : ratio <= 0.65 && fc.score.home === fc.score.away
          ? "X"
          : ratio >= 1.25 && Math.abs(tel.liveXg.home - tel.liveXg.away) >= 0.5
            ? tel.liveXg.home > tel.liveXg.away
              ? "1"
              : "2"
            : topSide === "X" && ratio <= 0.8
              ? "X"
              : "neutro";
    votes.push(executedVote("auto-live-tempo-autocorr", "Ritmo Composto xG/Minuto vs Prior", "Ritmo live", vote, clamp(0.54 + Math.abs(ratio - 1) * 0.25, 0.54, 0.78), `Ritmo xG ${ratio.toFixed(2)}× do esperado pré-jogo.`));
  }

  // ── 2. Modelo de golos (+4) ────────────────────────────────────────────

  // #8 auto-live-bayesian-shrinkage
  if (!fc || (!hasHist && !hasForm)) {
    votes.push(waitingVote("auto-live-bayesian-shrinkage", "Ponderação Bayesiana Prior vs Live", "Modelo de golos", "Sem base prior nem cálculo live válido."));
  } else {
    const remFrac = fc.remainingCurveFraction ?? Math.max(0.05, (90 - fc.minute) / 90);
    const priorW = clamp(remFrac, 0.1, 0.9);
    const hBlend = match.modelRaw.home * priorW + fc.probabilities.home * (1 - priorW);
    const dBlend = match.modelRaw.draw * priorW + fc.probabilities.draw * (1 - priorW);
    const aBlend = match.modelRaw.away * priorW + fc.probabilities.away * (1 - priorW);
    const vote: "1" | "X" | "2" | "neutro" = isHardBlocked ? "neutro" : pick1X2(hBlend, dBlend, aBlend);
    votes.push(executedVote("auto-live-bayesian-shrinkage", "Ponderação Bayesiana Prior vs Live", "Modelo de golos", vote, Math.max(hBlend, dBlend, aBlend), `Fusão Prior (${(priorW * 100).toFixed(0)}%) × Live (${((1 - priorW) * 100).toFixed(0)}%) aponta ${vote}.`));
  }

  // #9 auto-live-over-remaining
  if (!fc || !fc.remainingMarkets) {
    votes.push(waitingVote("auto-live-over-remaining", "Taxa de Golo Restante (+0,5 Golos)", "Modelo de golos", "Sem distribuição de golos restantes."));
  } else {
    const o05 = fc.remainingMarkets.over05Remaining;
    const remDiff = fc.remainingXg.home - fc.remainingXg.away;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked
        ? "neutro"
        : o05 <= 0.4 && fc.score.home === fc.score.away
          ? "X"
          : o05 >= 0.68 && Math.abs(remDiff) >= 0.35
            ? remDiff > 0
              ? "1"
              : "2"
            : "neutro";
    votes.push(executedVote("auto-live-over-remaining", "Taxa de Golo Restante (+0,5 Golos)", "Modelo de golos", vote, clamp(Math.max(o05, 1 - o05), 0.52, 0.85), `+0,5 golos restantes ${pct(o05)} · xG rest. ${fc.remainingXg.home.toFixed(2)}–${fc.remainingXg.away.toFixed(2)}.`));
  }

  // #10 auto-live-projected-margin
  if (!fc) {
    votes.push(waitingVote("auto-live-projected-margin", "Projeção Final de Margem (xG Projetado)", "Modelo de golos", "Sem projeção final de marcador."));
  } else {
    const projDiff = fc.projectedFinal.home - fc.projectedFinal.away;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked ? "neutro" : projDiff >= 0.45 ? "1" : projDiff <= -0.45 ? "2" : "X";
    votes.push(executedVote("auto-live-projected-margin", "Projeção Final de Margem (xG Projetado)", "Modelo de golos", vote, clamp(0.5 + Math.abs(projDiff) * 0.2, 0.52, 0.88), `Projeção final ${fc.projectedFinal.home.toFixed(2)}–${fc.projectedFinal.away.toFixed(2)}.`));
  }

  // #11 auto-live-next-goal-asymmetry
  if (!fc || !fc.nextGoal) {
    votes.push(waitingVote("auto-live-next-goal-asymmetry", "Assimetria Instantânea de Próximo Golo", "Modelo de golos", "Sem hazard de próximo golo disponível."));
  } else {
    const gap = fc.nextGoal.home - fc.nextGoal.away;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked
        ? "neutro"
        : fc.nextGoal.drawNone >= 0.56 && fc.score.home === fc.score.away
          ? "X"
          : gap >= 0.14
            ? "1"
            : gap <= -0.14
              ? "2"
              : "neutro";
    votes.push(executedVote("auto-live-next-goal-asymmetry", "Assimetria Instantânea de Próximo Golo", "Modelo de golos", vote, clamp(0.52 + Math.max(Math.abs(gap), fc.nextGoal.drawNone - 0.35), 0.52, 0.85), `Assimetria próximo golo: Casa ${pct(fc.nextGoal.home)} vs Fora ${pct(fc.nextGoal.away)}.`));
  }

  // ── 3. Tática e alinhamentos (+4) ──────────────────────────────────────

  // #12 auto-live-halftime-shift
  if (!fc || fc.minute < 45) {
    votes.push(waitingVote("auto-live-halftime-shift", "Ajuste Tático Pós-Intervalo / 2.ª Parte", "Tática e alinhamentos", "Ativa a partir do intervalo / 2.ª parte (≥ 45')."));
  } else {
    const leader = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote: "1" | "X" | "2" | "neutro" = isHardBlocked ? "neutro" : leader;
    votes.push(executedVote("auto-live-halftime-shift", "Ajuste Tático Pós-Intervalo / 2.ª Parte", "Tática e alinhamentos", vote, Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away), `Leitura 2.ª parte (${fc.minute}'): ${fc.score.home}–${fc.score.away}, modelo ${leader}.`));
  }

  // #13 auto-live-equalizer-urgency
  if (!fc || fc.minute < 50 || Math.abs(fc.score.home - fc.score.away) !== 1) {
    votes.push(waitingVote("auto-live-equalizer-urgency", "Urgência de Empate (Desvantagem 1 Golo)", "Tática e alinhamentos", "Ativa após min. 50 quando há diferença exata de 1 golo."));
  } else {
    const trailingHome = fc.score.home < fc.score.away;
    const trailingRemXg = trailingHome ? fc.remainingXg.home : fc.remainingXg.away;
    const leadingRemXg = trailingHome ? fc.remainingXg.away : fc.remainingXg.home;
    const pushForEqualizer = trailingRemXg >= 0.48 && trailingRemXg > leadingRemXg * 1.15;
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked
        ? "neutro"
        : pushForEqualizer
          ? "X"
          : trailingHome
            ? "2"
            : "1";
    votes.push(executedVote("auto-live-equalizer-urgency", "Urgência de Empate (Desvantagem 1 Golo)", "Tática e alinhamentos", vote, clamp(0.55 + Math.abs(trailingRemXg - leadingRemXg) * 0.22, 0.55, 0.8), pushForEqualizer ? `Equipa em desvantagem pressiona com ${trailingRemXg.toFixed(2)} xG restante.` : `Líder contém pressão (${leadingRemXg.toFixed(2)} vs ${trailingRemXg.toFixed(2)} xG).`));
  }

  // #14 auto-live-cushion-lock
  if (!fc || Math.abs(fc.score.home - fc.score.away) < 2) {
    votes.push(waitingVote("auto-live-cushion-lock", "Gestão de Vantagem Segura (2+ Golos)", "Tática e alinhamentos", "Ativa apenas com vantagem ≥ 2 golos."));
  } else {
    const homeLead = fc.score.home - fc.score.away >= 2;
    const leadProb = homeLead ? fc.probabilities.home : fc.probabilities.away;
    const vote: "1" | "X" | "2" | "neutro" = isHardBlocked ? "neutro" : homeLead ? "1" : "2";
    votes.push(executedVote("auto-live-cushion-lock", "Gestão de Vantagem Segura (2+ Golos)", "Tática e alinhamentos", vote, clamp(leadProb, 0.65, 0.94), `Vantagem de ${Math.abs(fc.score.home - fc.score.away)} golos sustenta triunfo (${pct(leadProb)}).`));
  }

  // #15 auto-live-late-shutdown
  if (!fc || fc.minute < 75) {
    votes.push(waitingVote("auto-live-late-shutdown", "Contenção Tática em Reta Final (75'+)", "Tática e alinhamentos", "Ativa a partir do minuto 75."));
  } else {
    const u05 = fc.remainingMarkets?.under05Remaining ?? 0.5;
    const currentResult: "1" | "X" | "2" =
      fc.score.home > fc.score.away ? "1" : fc.score.home === fc.score.away ? "X" : "2";
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked || fc.minute >= 90 ? "neutro" : u05 >= 0.55 ? currentResult : "neutro";
    votes.push(executedVote("auto-live-late-shutdown", "Contenção Tática em Reta Final (75'+)", "Tática e alinhamentos", vote, clamp(u05, 0.54, 0.88), `Min. ${fc.minute}': prob. sem mais golos ${pct(u05)} (marcador ${currentResult}).`));
  }

  // ── 4. Jogadores e disponibilidade (+2) ────────────────────────────────

  // #16 auto-live-foul-aggression
  if (!fc || !tel || (!tel.hasFouls && !tel.hasYellowCards)) {
    votes.push(waitingVote("auto-live-foul-aggression", "Intensidade de Faltas & Pressão Física", "Jogadores e disponibilidade", "Sem contagem de faltas ou cartões amarelos."));
  } else {
    const fH = tel.fouls?.home ?? 0;
    const fA = tel.fouls?.away ?? 0;
    const yH = tel.yellowCards?.home ?? 0;
    const yA = tel.yellowCards?.away ?? 0;
    const aggDiff = (fA - fH) * 0.12 + (yA - yH) * 0.45; // positive = away more undisciplined
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked ? "neutro" : aggDiff >= 0.85 ? "1" : aggDiff <= -0.85 ? "2" : "neutro";
    votes.push(executedVote("auto-live-foul-aggression", "Intensidade de Faltas & Pressão Física", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : clamp(0.55 + Math.abs(aggDiff) * 0.08, 0.55, 0.74), `Faltas ${fH}–${fA} · amarelos ${yH}–${yA}.`));
  }

  // #17 auto-live-sub-offensive-delta
  const hLineup = detail?.lineups?.home;
  const aLineup = detail?.lineups?.away;
  if (!fc || (!hLineup && !aLineup)) {
    votes.push(waitingVote("auto-live-sub-offensive-delta", "Impacto das Substituições Ativas", "Jogadores e disponibilidade", "Sem substituições em tempo real publicadas."));
  } else {
    const subAttackScore = (lineup: TeamLineup | null | undefined): number => {
      if (!lineup) return 0;
      const inPlayers = [...lineup.starters, ...lineup.substitutes].filter((p) => p.subbedIn);
      return inPlayers.reduce((acc, p) => {
        const pos = p.position.trim();
        if (/^(f|fw|st|cf|lw|rw|ss|w|att|av)/i.test(pos)) return acc + 1;
        if (/^(d|df|cb|lb|rb|wb|gk|gr|def)/i.test(pos)) return acc - 0.6;
        return acc + 0.25;
      }, 0);
    };
    const delta = subAttackScore(hLineup) - subAttackScore(aLineup);
    const totalSubs =
      [...(hLineup?.starters ?? []), ...(hLineup?.substitutes ?? []), ...(aLineup?.starters ?? []), ...(aLineup?.substitutes ?? [])].filter((p) => p.subbedIn).length;
    if (totalSubs === 0) {
      votes.push(waitingVote("auto-live-sub-offensive-delta", "Impacto das Substituições Ativas", "Jogadores e disponibilidade", "Ainda sem substituições efetuadas no encontro."));
    } else {
      const vote: "1" | "X" | "2" | "neutro" =
        isHardBlocked ? "neutro" : delta >= 1.1 ? "1" : delta <= -1.1 ? "2" : "neutro";
      votes.push(executedVote("auto-live-sub-offensive-delta", "Impacto das Substituições Ativas", "Jogadores e disponibilidade", vote, vote === "neutro" ? 0.5 : 0.62, `${totalSubs} substituição(ões) registada(s); saldo ofensivo ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}.`));
    }
  }

  // ── 5. Risco e decisão (+2) ────────────────────────────────────────────

  // #18 auto-live-stoppage-volatility
  if (!fc || fc.minute < 78) {
    votes.push(waitingVote("auto-live-stoppage-volatility", "Risco de Descontos & Variância Tardia", "Risco e decisão", "Monitorização de descontos ativa após min. 78."));
  } else {
    const added = fc.addedMinutesEstimate ?? 3;
    const tightScore = Math.abs(fc.score.home - fc.score.away) <= 1;
    const currentLead = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked || fc.minute >= 90
        ? "neutro"
        : added >= 5 && tightScore
          ? "neutro"
          : currentLead;
    votes.push(executedVote("auto-live-stoppage-volatility", "Risco de Descontos & Variância Tardia", "Risco e decisão", vote, vote === "neutro" ? 0.42 : 0.66, `Tempo extra est. +${added}' · diferença ${Math.abs(fc.score.home - fc.score.away)} g.`));
  }

  // #19 auto-live-trust-quorum
  if (!fc) {
    votes.push(waitingVote("auto-live-trust-quorum", "Controlo de Convicção e Entropia Live", "Risco e decisão", "Sem cálculo probabilístico live disponível."));
  } else {
    const trust = fc.liveTrustScore ?? 50;
    const topP = Math.max(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const topC = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const strongOk = !isHardBlocked && fc.minute < 90 && trust >= 52 && topP >= 0.45;
    votes.push(executedVote("auto-live-trust-quorum", "Controlo de Convicção e Entropia Live", "Risco e decisão", strongOk ? topC : "neutro", strongOk ? clamp(topP, 0.52, 0.9) : 0.42, `Trust live ${trust}/100 · convicção máxima ${pct(topP)}.`));
  }

  // ── 6. Aprendizagem e validação (+1) ───────────────────────────────────

  // #20 auto-live-category-calibrator
  if (!fc) {
    votes.push(waitingVote("auto-live-category-calibrator", "Calibrador de Regime Live Aprendido", "Aprendizagem e validação", "Sem contexto live ativo para calibrar."));
  } else {
    const trust = fc.liveTrustScore ?? 50;
    const topC = pick1X2(fc.probabilities.home, fc.probabilities.draw, fc.probabilities.away);
    const bias = learningState?.liveCategoryBias?.["Resultado 1X2"];
    const degraded = bias?.status === "penalizado";
    const vote: "1" | "X" | "2" | "neutro" =
      isHardBlocked || fc.minute >= 90 || degraded || trust < 48 ? "neutro" : topC;
    votes.push(executedVote("auto-live-category-calibrator", "Calibrador de Regime Live Aprendido", "Aprendizagem e validação", vote, degraded ? 0.4 : clamp(trust / 100, 0.5, 0.84), degraded ? `Regime 1X2 live penalizado na aprendizagem recente (Brier ${bias?.brier.toFixed(3)}).` : `Regime live validado (trust ${trust}/100${bias ? `, ${bias.resolved}j resolvidos` : ""}).`));
  }

  return votes;
}

/**
 * Computes a bounded, calibration-aware Bayesian log-odds probability refinement
 * from enriched autonomous signals ONLY when independent non-baseline evidence
 * (external context, lineup recalc, Elo history, or settled learning history)
 * is present — preserving strict exactness of plain base consensus tests.
 */
export function refinePreMatchProbabilitiesWithAutonomousAgents(params: {
  baseProbabilities: { home: number; draw: number; away: number };
  match: MatchView;
  context?: MatchAgentContext | null;
  evoDiagnostics: MatchEvolutionDiagnostics;
  decorrelatedConsensus: {
    topOutcome: "1" | "X" | "2" | null;
    weightedConsensusPct: number;
    decisiveFamiliesCount: number;
  };
  learningState?: AgentLearningState | null;
  marketGapWarning: boolean;
  blockingFlagsCount: number;
}): {
  probabilities: { home: number; draw: number; away: number };
  adjustmentNote: string | null;
} {
  const {
    baseProbabilities,
    match,
    context,
    evoDiagnostics,
    decorrelatedConsensus,
    learningState,
    marketGapWarning,
    blockingFlagsCount,
  } = params;

  const hasEnrichment = Boolean(
    context?.standings ||
      context?.lastFive ||
      context?.lineMovement ||
      context?.availability ||
      context?.seasonStats ||
      context?.weather ||
      evoDiagnostics.lineupRecalc.status === "executed" ||
      evoDiagnostics.elo?.eligible ||
      (learningState && learningState.settledCount >= 5)
  );

  if (!hasEnrichment || marketGapWarning || blockingFlagsCount > 0) {
    return { probabilities: baseProbabilities, adjustmentNote: null };
  }

  // Work in log-probability space (softmax over log(p_i) + delta_i)
  const eps = 1e-6;
  let logH = Math.log(clamp(baseProbabilities.home, eps, 1));
  let logD = Math.log(clamp(baseProbabilities.draw, eps, 1));
  let logA = Math.log(clamp(baseProbabilities.away, eps, 1));

  let sideLogitShift = 0; // positive = Home, negative = Away
  let drawLogitShift = 0;

  // 1. Confirmed lineup recalculation delta
  if (evoDiagnostics.lineupRecalc.status === "executed") {
    const netLineupDelta =
      (evoDiagnostics.lineupRecalc.adjustedHomeXg - match.homeXg) -
      (evoDiagnostics.lineupRecalc.adjustedAwayXg - match.awayXg);
    sideLogitShift += clamp(netLineupDelta * 0.22, -0.09, 0.09);
  }

  // 2. Schedule fatigue (<72h asymmetry)
  const h72 = Boolean(evoDiagnostics.restHome?.under72h);
  const a72 = Boolean(evoDiagnostics.restAway?.under72h);
  if (h72 !== a72) {
    sideLogitShift += a72 ? 0.045 : -0.045;
  }

  // 3. Finishing regression mean-reversion
  if (evoDiagnostics.finishingRegression) {
    const regDiff =
      evoDiagnostics.finishingRegression.regressionXgShiftHome -
      evoDiagnostics.finishingRegression.regressionXgShiftAway;
    sideLogitShift += clamp(regDiff * 0.14, -0.055, 0.055);
  }

  // 4. Verified weather low-scoring draw lift
  if (evoDiagnostics.weather.totalGoalsMultiplier < 0.96) {
    drawLogitShift += 0.05;
  }

  // 5. Derby draw lift
  if (evoDiagnostics.derby.isDerby) {
    drawLogitShift += 0.045;
  }

  // 6. Availability asymmetry (when >= 2 injuries imbalance)
  if (context?.availability) {
    const injDiff = context.availability.awayInjuries - context.availability.homeInjuries;
    if (Math.abs(injDiff) >= 2) {
      sideLogitShift += clamp(injDiff * 0.015, -0.05, 0.05);
    }
  }

  // 6b. Elo strength cross-check nudge (orthogonal rating layer checked in hasEnrichment)
  if (evoDiagnostics.elo?.eligible && evoDiagnostics.elo.matchesTracked >= 12) {
    const eloDiff =
      (evoDiagnostics.elo.eloProbHome - baseProbabilities.home) -
      (evoDiagnostics.elo.eloProbAway - baseProbabilities.away);
    if (Math.abs(eloDiff) <= 0.32) {
      sideLogitShift += clamp(eloDiff * 0.25, -0.045, 0.045);
    }
  }

  // 7. Multi-family decorrelated agent quorum nudge (strictly bounded)
  if (
    decorrelatedConsensus.decisiveFamiliesCount >= 3 &&
    decorrelatedConsensus.topOutcome &&
    decorrelatedConsensus.weightedConsensusPct >= 66
  ) {
    const strength = clamp((decorrelatedConsensus.weightedConsensusPct - 62) / 100, 0, 0.35);
    const nudge = 0.06 * strength;
    if (decorrelatedConsensus.topOutcome === "1") sideLogitShift += nudge;
    else if (decorrelatedConsensus.topOutcome === "2") sideLogitShift -= nudge;
    else drawLogitShift += nudge;
  }

  // Cap net logit shift strictly so probabilities remain anchored and well-calibrated
  sideLogitShift = clamp(sideLogitShift, -0.14, 0.14);
  drawLogitShift = clamp(drawLogitShift, -0.08, 0.1);

  if (Math.abs(sideLogitShift) < 0.008 && Math.abs(drawLogitShift) < 0.008) {
    return { probabilities: baseProbabilities, adjustmentNote: null };
  }

  logH += sideLogitShift * 0.5;
  logA -= sideLogitShift * 0.5;
  logD += drawLogitShift;

  const maxL = Math.max(logH, logD, logA);
  const eH = Math.exp(logH - maxL);
  const eD = Math.exp(logD - maxL);
  const eA = Math.exp(logA - maxL);
  const denom = eH + eD + eA || 1;

  const refined = {
    home: clamp(eH / denom, 0.01, 0.97),
    draw: clamp(eD / denom, 0.01, 0.97),
    away: clamp(eA / denom, 0.01, 0.97),
  };
  const norm = refined.home + refined.draw + refined.away;
  const finalProbs = {
    home: refined.home / norm,
    draw: refined.draw / norm,
    away: refined.away / norm,
  };

  const deltaHomePp = (finalProbs.home - baseProbabilities.home) * 100;
  const deltaDrawPp = (finalProbs.draw - baseProbabilities.draw) * 100;
  const deltaAwayPp = (finalProbs.away - baseProbabilities.away) * 100;
  const maxShiftPp = Math.max(
    Math.abs(deltaHomePp),
    Math.abs(deltaDrawPp),
    Math.abs(deltaAwayPp)
  );
  if (maxShiftPp < 0.15) {
    return { probabilities: baseProbabilities, adjustmentNote: null };
  }

  return {
    probabilities: finalProbs,
    adjustmentNote: `Refinamento bayesiano autónomo (${decorrelatedConsensus.decisiveFamiliesCount} famílias): Casa ${deltaHomePp >= 0 ? "+" : ""}${deltaHomePp.toFixed(1)} · X ${deltaDrawPp >= 0 ? "+" : ""}${deltaDrawPp.toFixed(1)} · Fora ${deltaAwayPp >= 0 ? "+" : ""}${deltaAwayPp.toFixed(1)} p.p.`,
  };
}

/**
 * Applies a bounded (±2.2 p.p.) live Bayesian smoothing pass when live telemetry
 * agents execute cleanly without VAR freeze, desync, or stoppage vetoes.
 */
export function refineLiveProbabilitiesWithAutonomousAgents(params: {
  fc: LiveForecast | null;
  liveConsensus: {
    topOutcome: "1" | "X" | "2" | null;
    weightedConsensusPct: number;
    decisiveFamiliesCount: number;
    fractured: boolean;
  };
}): {
  probabilities: { home: number; draw: number; away: number } | null;
  appliedNote: string | null;
} {
  const { fc, liveConsensus } = params;
  if (!fc) return { probabilities: null, appliedNote: null };
  if (fc.varFreezeAlert || fc.scoreReconciled === false || fc.minute >= 90) {
    return { probabilities: fc.probabilities, appliedNote: null };
  }
  const tel = fc.telemetrySummary;
  const hasRichTelemetry = Boolean(tel && (tel.hasLiveXg || tel.hasShotsOnTarget || tel.hasTotalShots));
  if (
    !hasRichTelemetry ||
    liveConsensus.fractured ||
    liveConsensus.decisiveFamiliesCount < 3 ||
    !liveConsensus.topOutcome ||
    liveConsensus.weightedConsensusPct < 68
  ) {
    return { probabilities: fc.probabilities, appliedNote: null };
  }

  const eps = 1e-6;
  let logH = Math.log(clamp(fc.probabilities.home, eps, 1));
  let logD = Math.log(clamp(fc.probabilities.draw, eps, 1));
  let logA = Math.log(clamp(fc.probabilities.away, eps, 1));

  // Bounded log-odds tilt proportional to multi-family live consensus strength
  const tilt = clamp(((liveConsensus.weightedConsensusPct - 65) / 100) * 0.16, 0, 0.055);
  if (liveConsensus.topOutcome === "1") {
    logH += tilt;
  } else if (liveConsensus.topOutcome === "2") {
    logA += tilt;
  } else {
    logD += tilt;
  }

  // Additional luck-regression nudge if live xG residual disagrees cleanly with scoreboard while consensus aligns
  if (tel?.hasLiveXg && tel.liveXg) {
    const netResidual = (tel.liveXg.home - fc.score.home) - (tel.liveXg.away - fc.score.away);
    if (Math.abs(netResidual) >= 0.65) {
      const xgTilt = clamp(netResidual * 0.025, -0.04, 0.04);
      logH += xgTilt;
      logA -= xgTilt;
    }
  }

  const maxL = Math.max(logH, logD, logA);
  const eH = Math.exp(logH - maxL);
  const eD = Math.exp(logD - maxL);
  const eA = Math.exp(logA - maxL);
  const denom = eH + eD + eA || 1;

  const h = clamp(eH / denom, 0.01, 0.985);
  const d = clamp(eD / denom, 0.01, 0.985);
  const a = clamp(eA / denom, 0.01, 0.985);
  const norm = h + d + a;
  const finalProbs = { home: h / norm, draw: d / norm, away: a / norm };

  return {
    probabilities: finalProbs,
    appliedNote: `Calibração live autónoma (${liveConsensus.decisiveFamiliesCount} famílias, consenso ${liveConsensus.weightedConsensusPct.toFixed(0)}% em ${liveConsensus.topOutcome}).`,
  };
}

