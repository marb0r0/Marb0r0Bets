import type {
  MultiSportAgentVote,
  MultiSportEvent,
  MultiSportEventSummary,
  MultiSportLiveStudy,
  MultiSportStandingEntry,
  OtherSport,
} from "./multi-sport.ts";
import type { MultiSportForecastRecord } from "./multi-sport-calibration.ts";
import type { SportGateResult } from "./multi-sport-gates.ts";

export type MultiSportAgentSpec = {
  id: string;
  name: string;
  family:
    | "Força estrutural"
    | "Forma e contexto"
    | "Mercados e preços"
    | "Modelo de totais"
    | "Contexto avançado"
    | "Ritmo live & risco";
  kind: "core" | "specialized";
  description: string;
};

/** 70-agent canonical inventory: 6 core family heads + 64 conditional autonomous specialists. */
export const MULTI_SPORT_AGENT_SPECS: MultiSportAgentSpec[] = [
  // 6 Core Family Anchors (preserved in analysis.agentCouncil)
  { id: "ms-strength", name: "Rating Estrutural (Log5 & Diferencial)", family: "Força estrutural", kind: "core", description: "Combina Log5 oficial com diferencial de pontos/golos ajustado." },
  { id: "ms-standings-form", name: "Classificação, Série & Diferencial", family: "Forma e contexto", kind: "core", description: "Avalia separação de ranking, série atual e saldo líquido." },
  { id: "ms-market-spread", name: "Mercado Justo & Handicap", family: "Mercados e preços", kind: "core", description: "Compara odds de vencedor sem margem e aderência ao spread." },
  { id: "ms-totals-pace", name: "Ritmo & Projeção Total", family: "Modelo de totais", kind: "core", description: "Contrasta projeção ofensiva/defensiva com a linha Mais/Menos." },
  { id: "ms-line-injuries", name: "Predictor ESPN, Linha & Baixas", family: "Contexto avançado", kind: "core", description: "Integra BPI/FPI, boletim clínico e movimento de abertura→fecho." },
  { id: "ms-live-clutch", name: "Leitura Tática & Parciais", family: "Ritmo live & risco", kind: "core", description: "Recalibra probabilidade ao vivo com marcador, parciais e tempo." },

  // 64 Specialized Autonomous Agents across 6 independent families
  // 1. Força estrutural (+11)
  { id: "ms-pythagorean", name: "Expectativa Pitagórica da Modalidade", family: "Força estrutural", kind: "specialized", description: "Aplica expoente Pitagórico específico (NBA 13.9, NHL 2.15, MLB 1.83, NFL 2.37)." },
  { id: "ms-home-court", name: "Fator Casa / Pista Específico", family: "Força estrutural", kind: "specialized", description: "Quantifica vantagem de anfitrião ajustada à variância da modalidade." },
  { id: "ms-margin-power", name: "Potência de Margem Esperada", family: "Força estrutural", kind: "specialized", description: "Mede separação líquida esperada de pontos/golos por posse ou jogo." },
  { id: "ms-sample-reliability", name: "Robustez de Amostra (Jogos)", family: "Força estrutural", kind: "specialized", description: "Audita estabilidade estatística do registo V-D consoante jogos disputados." },
  { id: "ms-log5-pure-gap", name: "Assimetria Pura Log5 V-D", family: "Força estrutural", kind: "specialized", description: "Calcula vantagem intrínseca Log5 pura entre taxas de vitória oficiais." },
  { id: "ms-offense-efficiency-rank", name: "Poder Ofensivo Relativo (Média Marcada)", family: "Força estrutural", kind: "specialized", description: "Compara produção ofensiva média ajustada à escala da liga." },
  { id: "ms-defense-suppression-rank", name: "Contenção Defensiva Relativa (Média Sofrida)", family: "Força estrutural", kind: "specialized", description: "Mede capacidade de limitar pontos/golos adversários por jogo." },
  { id: "ms-net-rating-consistency", name: "Consistência de Rating Líquido", family: "Força estrutural", kind: "specialized", description: "Cruza Log5 e Pitagórico para validar solidez estrutural sem desvios." },
  { id: "ms-venue-variance-dampener", name: "Amortecedor de Variância da Modalidade", family: "Força estrutural", kind: "specialized", description: "Filtra favoritismos frágeis em modalidades de alta variância (NHL/MLB)." },
  { id: "ms-alternate-spread-power", name: "Handicap Alternativo & Margem de Domínio", family: "Força estrutural", kind: "specialized", description: "Valida potencial de cobertura em linhas alternativas (-1.5 / spread estendido)." },
  { id: "ms-underdog-plus-spread-shield", name: "Proteção Underdog +Handicap (Cobertura)", family: "Força estrutural", kind: "specialized", description: "Avalia resistência do underdog para proteger linha positiva de handicap." },

  // 2. Forma e contexto (+11)
  { id: "ms-streak-momentum", name: "Inércia de Série (Vitórias/Derrotas)", family: "Forma e contexto", kind: "specialized", description: "Deteta assimetria de sequências recentes (ex. W5 vs L3)." },
  { id: "ms-seed-gap", name: "Assimetria de Ranking / Seed Oficial", family: "Forma e contexto", kind: "specialized", description: "Avalia fosso competitivo entre classificações de conferência ou ranking." },
  { id: "ms-offense-defense-fit", name: "Encaixe Ataque Casa vs Defesa Fora", family: "Forma e contexto", kind: "specialized", description: "Cruza média ofensiva própria contra média defensiva consentida pelo rival." },
  { id: "ms-upset-resistance", name: "Resistência a Zebra & Solidez", family: "Forma e contexto", kind: "specialized", description: "Mede consistência de favoritos claros para evitar desvios em ligas voláteis." },
  { id: "ms-recent-streak-slope", name: "Gradiente de Sequência vs Época", family: "Forma e contexto", kind: "specialized", description: "Compara inércia imediata contra tendência global da época." },
  { id: "ms-rank-tier-separation", name: "Separação de Patamar Competitivo", family: "Forma e contexto", kind: "specialized", description: "Isola confrontos topo-vs-fundo com separação dupla (rank + %V)." },
  { id: "ms-differential-per-game-fit", name: "Saldo Líquido por Jogo (Net PPG)", family: "Forma e contexto", kind: "specialized", description: "Quantifica diferença de saldo médio por encontro entre os dois contendores." },
  { id: "ms-clutch-record-resilience", name: "Solidez de Favorito sob Pressão", family: "Forma e contexto", kind: "specialized", description: "Audita se o lado dominante mantém aproveitamento sólido (>60%)." },
  { id: "ms-matchup-style-polarity", name: "Polaridade Ataque Forte vs Defesa Frágil", family: "Forma e contexto", kind: "specialized", description: "Deteta desequilíbrios táticos onde um ataque eficiente enfrenta defesa permissiva." },
  { id: "ms-home-away-split-pressure", name: "Pressão Casa vs Deslocação", family: "Forma e contexto", kind: "specialized", description: "Pondera diferencial oficial de vitórias ajustado ao contexto anfitrião/visitante." },
  { id: "ms-high-leverage-favorite-lock", name: "Favorito Estrutural de Alta Convicção", family: "Forma e contexto", kind: "specialized", description: "Exige tripla convergência entre ranking, Pitagórico e registo V-D." },

  // 3. Mercados e preços (+11)
  { id: "ms-vig-audit", name: "Auditoria de Margem (Overround)", family: "Mercados e preços", kind: "specialized", description: "Verifica eficiência de preço do operador antes de qualquer sinal de valor." },
  { id: "ms-ml-steam", name: "Steam Moneyline (Abertura → Fecho)", family: "Mercados e preços", kind: "specialized", description: "Rastreia fluxo de capital inteligente entre abertura e fecho sem margem." },
  { id: "ms-spread-cover-fit", name: "Cobertura de Handicap vs Margem", family: "Mercados e preços", kind: "specialized", description: "Testa probabilidade logística de cobrir a linha de spread publicada." },
  { id: "ms-value-edge-radar", name: "Radar de Assimetria (Modelo vs Justa)", family: "Mercados e preços", kind: "specialized", description: "Deteta desvio relevante entre probabilidade composta e linha de mercado." },
  { id: "ms-power-devig-alignment", name: "Convergência Power-Devig vs Modelo", family: "Mercados e preços", kind: "specialized", description: "Exige concordância direcional entre preço justo sem margem e modelo." },
  { id: "ms-spread-implied-margin", name: "Margem Implícita da Linha de Handicap", family: "Mercados e preços", kind: "specialized", description: "Traduz a linha de spread oficial em favoritismo líquido esperado." },
  { id: "ms-ev-after-vig-filter", name: "Filtro Líquido de EV Pós-Margem", family: "Mercados e preços", kind: "specialized", description: "Valida se o valor esperado líquido compensa a comissão do operador." },
  { id: "ms-steam-spread-convergence", name: "Convergência Steam Moneyline × Handicap", family: "Mercados e preços", kind: "specialized", description: "Confirma movimento simultâneo a favor do mesmo lado nos dois mercados." },
  { id: "ms-favorite-price-efficiency", name: "Eficiência de Preço em Favoritos Claros", family: "Mercados e preços", kind: "specialized", description: "Evita cotações demasiado comprimidas ou sobrevalorizadas sem margem." },
  { id: "ms-team-total-implied-edge", name: "Assimetria Totais por Equipa vs Linha", family: "Mercados e preços", kind: "specialized", description: "Compara produção individual implícita com metade da linha O/U publicada." },
  { id: "ms-spread-clv-efficiency", name: "Eficiência de Fecho & Cobertura CLV", family: "Mercados e preços", kind: "specialized", description: "Valida alinhamento entre fluxo CLV em Moneyline e probabilidade de spread." },

  // 4. Modelo de totais (+10)
  { id: "ms-pace-projection", name: "Projeção de Ritmo Total", family: "Modelo de totais", kind: "specialized", description: "Estima pontuação total combinada e desvio-padrão da modalidade." },
  { id: "ms-totals-steam", name: "Steam na Linha de Totais (O/U)", family: "Modelo de totais", kind: "specialized", description: "Monitoriza deslocação da linha Mais/Menos face à abertura." },
  { id: "ms-team-totals-split", name: "Cisão Ofensiva (Totais por Equipa)", family: "Modelo de totais", kind: "specialized", description: "Decompõe projeção individual Casa vs Fora para medir domínio." },
  { id: "ms-period-scoring", name: "Dinâmica de Parciais / Sets Markov", family: "Modelo de totais", kind: "specialized", description: "Analisa cadência por quartos/períodos ou cadeia Markov de sets no ténis." },
  { id: "ms-pace-variance-ratio", name: "Rácio Ritmo × Dispersão de Pontuação", family: "Modelo de totais", kind: "specialized", description: "Avalia estabilidade do ritmo combinado para proteger favoritos contra caos." },
  { id: "ms-defensive-under-anchor", name: "Âncora Defensiva de Baixa Pontuação", family: "Modelo de totais", kind: "specialized", description: "Em jogos de ritmo lento/Under, favorece o bloco mais sólido." },
  { id: "ms-scoring-balance-skew", name: "Assimetria dos Totais Implícitos (O/U × ML)", family: "Modelo de totais", kind: "specialized", description: "Cruza cotações totais implícitas com o diferencial esperado de vitória." },
  { id: "ms-first-half-trend", name: "Arranque Inicial dos Primeiros Parciais", family: "Modelo de totais", kind: "specialized", description: "Mede vantagem acumulada logo nos primeiros quartos/innings/sets." },
  { id: "ms-totals-over-under-conviction", name: "Convicção Direcional Totais (Over/Under)", family: "Modelo de totais", kind: "specialized", description: "Quantifica afastamento entre total projetado e linha oficial de mercado." },
  { id: "ms-quarter-period-consistency", name: "Consistência Multi-Parcial (Estabilidade)", family: "Modelo de totais", kind: "specialized", description: "Mede quantos quartos/períodos/sets cada lado venceu de forma consistente." },

  // 5. Contexto avançado (+10)
  { id: "ms-espn-predictor", name: "Alinhamento Predictor (BPI / FPI)", family: "Contexto avançado", kind: "specialized", description: "Valida convergência entre modelo próprio e projeção oficial ESPN." },
  { id: "ms-injury-impact", name: "Severidade Clínica Ponderada", family: "Contexto avançado", kind: "specialized", description: "Pondera ausências confirmadas vs jogadores questionáveis ou dia a dia." },
  { id: "ms-season-series", name: "Histórico de Confronto na Época", family: "Contexto avançado", kind: "specialized", description: "Incorpora vantagem psicológica e encaixe da série sazonal." },
  { id: "ms-telemetry-eff", name: "Eficiência Boxscore / Telemetria", family: "Contexto avançado", kind: "specialized", description: "Compara FG%, Triplos, Ressaltos, Perdas, Remates ou Jardas." },
  { id: "ms-predictor-market-spread", name: "Delta Predictor ESPN vs Mercado Justo", family: "Contexto avançado", kind: "specialized", description: "Deteta alinhamento limpo entre BPI/FPI e odds sem margem." },
  { id: "ms-clinical-lineup-delta", name: "Vantagem Clínica Líquida (Sem Baixas)", family: "Contexto avançado", kind: "specialized", description: "Confirma estabilidade de rotação quando um lado sofre baixas mínimas." },
  { id: "ms-boxscore-turnover-control", name: "Controlo de Posse & Erros Boxscore", family: "Contexto avançado", kind: "specialized", description: "Avalia proteção de posse, perdas de bola e disciplina técnica." },
  { id: "ms-boxscore-shooting-efficiency", name: "Eficácia de Lançamento / Finalização", family: "Contexto avançado", kind: "specialized", description: "Compara eficácia de campo, remates à baliza ou conversão ofensiva." },
  { id: "ms-totals-boxscore-pace-fit", name: "Encaixe de Ritmo & Eficiência Boxscore", family: "Contexto avançado", kind: "specialized", description: "Cruza eficiência boxscore real com projeção de totais face à linha O/U." },
  { id: "ms-rotation-depth-totals-impact", name: "Impacto Clínico na Rotação & Totais", family: "Contexto avançado", kind: "specialized", description: "Mede peso de baixas confirmadas (Out) na profundidade e ritmo da partida." },

  // 6. Ritmo live & risco (+11)
  { id: "ms-live-momentum", name: "Inércia do Parcial Recente", family: "Ritmo live & risco", kind: "specialized", description: "Mede aceleração de marcador no último quarto/período face ao início." },
  { id: "ms-live-boxscore-edge", name: "Domínio Estatístico ao Vivo", family: "Ritmo live & risco", kind: "specialized", description: "Deteta superioridade real em lançamentos, remates ou posse eficiente." },
  { id: "ms-live-late-physics", name: "Física de Reta Final", family: "Ritmo live & risco", kind: "specialized", description: "Modela baliza aberta (NHL), faltas táticas (NBA) e tie-breaks (Ténis)." },
  { id: "ms-kelly-risk-guard", name: "Controlo de Variância & Gate Qualidade", family: "Ritmo live & risco", kind: "specialized", description: "Aplica gate por modalidade, risco de cauda e disciplina fracional Kelly." },
  { id: "ms-live-score-cushion-lock", name: "Proteção de Vantagem Segura ao Vivo", family: "Ritmo live & risco", kind: "specialized", description: "Consolida liderança quando a vantagem já supera a variância típica." },
  { id: "ms-live-clock-pressure", name: "Pressão do Relógio & Parciais Finais", family: "Ritmo live & risco", kind: "specialized", description: "Avalia resistência do líder na segunda metade do encontro." },
  { id: "ms-live-comeback-trap-guard", name: "Veto Anti-Armadilha de Reviravolta", family: "Ritmo live & risco", kind: "specialized", description: "Bloqueia sinais de recuperação estatisticamente improváveis em desvantagem ampla." },
  { id: "ms-calibration-maturity-audit", name: "Auditoria de Maturidade & Limiar de Edge", family: "Ritmo live & risco", kind: "specialized", description: "Verifica se amostra + edge + consenso superam o patamar anti-erro." },
  { id: "ms-multi-family-quorum-guard", name: "Guardião de Quórum Inter-Famílias", family: "Ritmo live & risco", kind: "specialized", description: "Exige concordância em ≥ 3 famílias distintas antes de reforçar convicção." },
  { id: "ms-live-totals-pace-projection", name: "Projeção Live de Ritmo & Totais Restantes", family: "Ritmo live & risco", kind: "specialized", description: "Ajusta controlo de jogo ao vivo pelo ritmo de pontuação e leitura tática." },
  { id: "ms-live-spread-cover-hold", name: "Sustentação ao Vivo da Cobertura de Spread", family: "Ritmo live & risco", kind: "specialized", description: "Compara margem atual ao vivo contra expectativa pré-jogo de cobertura handicap." },
];

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));

const pctStr = (v: number): string => `${(v * 100).toFixed(1)}%`;

function parseNumLocal(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const n = Number(String(raw).replace(",", ".").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseStreak(streak: string | null | undefined): number {
  if (!streak) return 0;
  const m = streak.trim().match(/^([WL])(\d+)$/i);
  if (!m) return 0;
  const n = Number(m[2]);
  if (!Number.isFinite(n)) return 0;
  return m[1].toUpperCase() === "W" ? n : -n;
}

export function pythagoreanExponentForSport(sport: OtherSport): number {
  switch (sport) {
    case "basketball":
      return 13.91;
    case "hockey":
      return 2.15;
    case "baseball":
      return 1.83;
    case "american-football":
      return 2.37;
    case "handball":
    case "futsal":
      return 2.6;
    default:
      return 2.2;
  }
}

export function computePythagoreanWinPct(
  avgFor: number | null,
  avgAgainst: number | null,
  sport: OtherSport
): number | null {
  if (
    avgFor === null ||
    avgAgainst === null ||
    !Number.isFinite(avgFor) ||
    !Number.isFinite(avgAgainst) ||
    avgFor <= 0 ||
    avgAgainst <= 0
  ) {
    return null;
  }
  const exp = pythagoreanExponentForSport(sport);
  const f = Math.pow(avgFor, exp);
  const a = Math.pow(avgAgainst, exp);
  if (!Number.isFinite(f) || !Number.isFinite(a) || f + a <= 0) return null;
  return clamp(f / (f + a), 0.08, 0.92);
}

export type TelemetrySummaryResult = {
  netHomeEdge: number;
  homeAdvantages: string[];
  awayAdvantages: string[];
  topNotes: string[];
  comparisonsCount: number;
};

export function analyzeMultiSportTelemetry(
  summary: MultiSportEventSummary | null | undefined
): TelemetrySummaryResult {
  const stats = summary?.teamStats ?? [];
  if (!stats.length) {
    return {
      netHomeEdge: 0,
      homeAdvantages: [],
      awayAdvantages: [],
      topNotes: [],
      comparisonsCount: 0,
    };
  }

  const findRow = (regex: RegExp) => {
    const row = stats.find((s) => regex.test(s.name));
    if (!row) return null;
    const h = parseNumLocal(row.home);
    const a = parseNumLocal(row.away);
    return h !== null && a !== null ? { name: row.name, h, a } : null;
  };

  let edge = 0;
  let count = 0;
  const homeAdvantages: string[] = [];
  const awayAdvantages: string[] = [];
  const topNotes: string[] = [];

  const evalMetric = (
    regex: RegExp,
    weightPerUnit: number,
    cap: number,
    minDisplayDiff: number,
    higherIsBetter = true,
    labelOverride?: string
  ) => {
    const row = findRow(regex);
    if (!row) return;
    count++;
    const rawDiff = higherIsBetter ? row.h - row.a : row.a - row.h;
    edge += clamp(rawDiff * weightPerUnit, -cap, cap);
    if (Math.abs(row.h - row.a) >= minDisplayDiff) {
      const label = labelOverride ?? row.name;
      topNotes.push(`${label} ${row.h}–${row.a}`);
      if (rawDiff > 0) homeAdvantages.push(`${label} (+${Math.abs(row.h - row.a).toFixed(1)})`);
      else if (rawDiff < 0) awayAdvantages.push(`${label} (+${Math.abs(row.h - row.a).toFixed(1)})`);
    }
  };

  // Basketball / Universal
  evalMetric(/lançamento|field goal|fg%/i, 0.004, 0.04, 3.5, true, "FG%");
  evalMetric(/3.?point|triplos|3p%/i, 0.0022, 0.025, 5, true, "3P%");
  evalMetric(/lances livres|free throw|ft%/i, 0.0015, 0.015, 7, true, "LL%");
  evalMetric(/rebound|ressalt|resalt|rebot/i, 0.0025, 0.025, 5, true, "Ressaltos");
  evalMetric(/turnover|perdas de bola|perdas de posse|giveaway/i, 0.004, 0.025, 3, false, "Perdas");
  // Hockey
  evalMetric(/remates à baliza|shots on goal/i, 0.0045, 0.045, 4, true, "Remates baliza");
  evalMetric(/faceoff/i, 0.002, 0.02, 6, true, "Faceoffs");
  // Football / NFL
  evalMetric(/jardas totais|total yards/i, 0.0004, 0.045, 45, true, "Jardas");
  evalMetric(/3\.º down|3rd down/i, 0.002, 0.025, 10, true, "3.º Down");
  // Baseball
  evalMetric(/erros|errors/i, 0.015, 0.025, 1, false, "Erros");

  return {
    netHomeEdge: clamp(edge, -0.09, 0.09),
    homeAdvantages: homeAdvantages.slice(0, 4),
    awayAdvantages: awayAdvantages.slice(0, 4),
    topNotes: topNotes.slice(0, 4),
    comparisonsCount: count,
  };
}

export type MultiSportSpecializedContext = {
  event: MultiSportEvent;
  summary: MultiSportEventSummary | null;
  hSt: MultiSportStandingEntry | null;
  aSt: MultiSportStandingEntry | null;
  hGames: number;
  aGames: number;
  hPct: number | null;
  aPct: number | null;
  hasRecords: boolean;
  hasOdds: boolean;
  fairHomeVal: number | null;
  fairAwayVal: number | null;
  modelProbHome: number | null;
  pythHomeProb: number | null;
  expectedMarginHome: number | null;
  projectedTotal: number | null;
  ouLine: number | null;
  overProbModel: number | null;
  spreadCoverHomeProb: number | null;
  spreadMarginEdgeHome: number | null;
  mlSteamHomePp: number | null;
  totalLineDelta: number;
  spreadLineDelta: number | null;
  telemetry: TelemetrySummaryResult;
  markovSets: { setHome: number; setAway: number; expectedSets: number } | null;
  liveStudy: MultiSportLiveStudy | null;
  qualityGate: SportGateResult;
};

function makeWaiting(id: string, name: string, family: MultiSportAgentVote["family"], reason: string): MultiSportAgentVote {
  return { id, agent: name, family, status: "waiting", vote: "neutro", confidence: 0, reason };
}

function makeExec(
  id: string,
  name: string,
  family: MultiSportAgentVote["family"],
  vote: "home" | "away" | "neutro",
  confidence: number,
  reason: string
): MultiSportAgentVote {
  return {
    id,
    agent: name,
    family,
    status: "executed",
    vote,
    confidence: vote === "neutro" ? clamp(confidence, 0.35, 0.52) : Number(clamp(confidence, 0.45, 0.92).toFixed(3)),
    reason,
  };
}

export function evaluateSpecializedMultiSportAgents(
  ctx: MultiSportSpecializedContext
): MultiSportAgentVote[] {
  const {
    event,
    summary,
    hSt,
    aSt,
    hGames,
    aGames,
    hasRecords,
    hasOdds,
    fairHomeVal,
    fairAwayVal,
    modelProbHome,
    pythHomeProb,
    expectedMarginHome,
    projectedTotal,
    ouLine,
    overProbModel,
    spreadCoverHomeProb,
    mlSteamHomePp,
    totalLineDelta,
    spreadLineDelta,
    telemetry,
    markovSets,
    liveStudy,
    qualityGate,
  } = ctx;

  const isIndividual = event.sport === "tennis" || event.sport === "mma";
  const votes: MultiSportAgentVote[] = [];

  // ── 1. Força estrutural (+4) ──────────────────────────────────────────────
  if (pythHomeProb !== null) {
    const v = pythHomeProb >= 0.54 ? "home" : pythHomeProb <= 0.46 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-pythagorean",
        "Expectativa Pitagórica da Modalidade",
        "Força estrutural",
        v,
        Math.max(pythHomeProb, 1 - pythHomeProb),
        `Pitagórico (exp. ${pythagoreanExponentForSport(event.sport)}) estima ${pctStr(pythHomeProb)} Casa / ${pctStr(1 - pythHomeProb)} Fora.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-pythagorean",
        "Expectativa Pitagórica da Modalidade",
        "Força estrutural",
        "Requer médias oficiais de pontos/golos marcados e sofridos."
      )
    );
  }

  if (isIndividual) {
    votes.push(
      makeExec(
        "ms-home-court",
        "Fator Casa / Pista Específico",
        "Força estrutural",
        "neutro",
        0.5,
        "Modalidade individual em terreno neutro/quadra: vantagem de casa desativada."
      )
    );
  } else {
    const bonusPct = event.sport === "basketball" || event.sport === "american-football" ? 3.5 : 2.8;
    const baseSide = modelProbHome !== null && modelProbHome < 0.48 ? "neutro" : "home";
    votes.push(
      makeExec(
        "ms-home-court",
        "Fator Casa / Pista Específico",
        "Força estrutural",
        baseSide,
        baseSide === "home" ? 0.56 : 0.5,
        baseSide === "home"
          ? `Fator anfitrião aplicado (+${bonusPct.toFixed(1)}% estrutural) para ${event.home}.`
          : `Fator anfitrião (+${bonusPct.toFixed(1)}%) insuficiente para inverter favoritismo visitante.`
      )
    );
  }

  if (expectedMarginHome !== null) {
    const threshold = event.sport === "basketball" ? 2.5 : event.sport === "american-football" ? 3.0 : 0.4;
    const v = expectedMarginHome >= threshold ? "home" : expectedMarginHome <= -threshold ? "away" : "neutro";
    const scale = event.sport === "basketball" ? 12 : event.sport === "american-football" ? 14 : 2.5;
    votes.push(
      makeExec(
        "ms-margin-power",
        "Potência de Margem Esperada",
        "Força estrutural",
        v,
        0.52 + clamp(Math.abs(expectedMarginHome) / scale, 0, 0.34),
        `Margem líquida projetada: ${expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome.toFixed(1)} pts/golos para ${event.home}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-margin-power",
        "Potência de Margem Esperada",
        "Força estrutural",
        "Aguarda médias ofensivas e defensivas da classificação oficial."
      )
    );
  }

  if (hasRecords) {
    const minG = Math.min(hGames, aGames);
    votes.push(
      makeExec(
        "ms-sample-reliability",
        "Robustez de Amostra (Jogos)",
        "Força estrutural",
        "neutro",
        minG >= 20 ? 0.52 : minG >= 12 ? 0.48 : 0.4,
        `Amostra oficial: ${hGames}j Casa vs ${aGames}j Fora (${minG >= 18 ? "amostra sólida — sem penalização" : "amostra intermédia — cautela"}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-sample-reliability",
        "Robustez de Amostra (Jogos)",
        "Força estrutural",
        "Sem amostra mínima de 8 jogos oficiais."
      )
    );
  }

  // ── 2. Forma e contexto (+4) ──────────────────────────────────────────────
  if (hSt?.streak || aSt?.streak) {
    const hs = parseStreak(hSt?.streak);
    const as = parseStreak(aSt?.streak);
    const gap = hs - as;
    const v = gap >= 3 ? "home" : gap <= -3 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-streak-momentum",
        "Inércia de Série (Vitórias/Derrotas)",
        "Forma e contexto",
        v,
        0.52 + clamp(Math.abs(gap) * 0.035, 0, 0.26),
        `Série atual: ${event.home} ${hSt?.streak ?? "—"} vs ${event.away} ${aSt?.streak ?? "—"}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-streak-momentum",
        "Inércia de Série (Vitórias/Derrotas)",
        "Forma e contexto",
        "Série recente não disponibilizada na tabela desta competição."
      )
    );
  }

  const rH = hSt?.rank ?? event.homeRank ?? null;
  const rA = aSt?.rank ?? event.awayRank ?? null;
  if (rH !== null && rA !== null) {
    const gap = rA - rH; // positive means home has better (smaller) rank
    const v = gap >= 4 ? "home" : gap <= -4 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-seed-gap",
        "Assimetria de Ranking / Seed Oficial",
        "Forma e contexto",
        v,
        0.52 + clamp(Math.abs(gap) * 0.015, 0, 0.28),
        `Posição oficial: Casa #${rH} vs Fora #${rA} (${Math.abs(gap)} lugares de separação).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-seed-gap",
        "Assimetria de Ranking / Seed Oficial",
        "Forma e contexto",
        "Sem ranking/seed oficial simultâneo para ambos os lados."
      )
    );
  }

  const hFor = parseNumLocal(hSt?.avgFor);
  const hAg = parseNumLocal(hSt?.avgAgainst);
  const aFor = parseNumLocal(aSt?.avgFor);
  const aAg = parseNumLocal(aSt?.avgAgainst);
  if (hFor !== null && hAg !== null && aFor !== null && aAg !== null) {
    const netFit = (hFor - aAg) - (aFor - hAg);
    const thr = event.sport === "basketball" ? 3.5 : event.sport === "american-football" ? 4.0 : 0.45;
    const v = netFit >= thr ? "home" : netFit <= -thr ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-offense-defense-fit",
        "Encaixe Ataque Casa vs Defesa Fora",
        "Forma e contexto",
        v,
        0.54 + clamp(Math.abs(netFit) / (thr * 3), 0, 0.28),
        `Ataque/Defesa: ${event.home} (${hFor.toFixed(1)}/${hAg.toFixed(1)}) vs ${event.away} (${aFor.toFixed(1)}/${aAg.toFixed(1)}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-offense-defense-fit",
        "Encaixe Ataque Casa vs Defesa Fora",
        "Forma e contexto",
        "Requer médias ofensivas e defensivas publicadas."
      )
    );
  }

  if (modelProbHome !== null && fairHomeVal !== null && fairAwayVal !== null) {
    const pMax = Math.max(modelProbHome, 1 - modelProbHome);
    const mMax = Math.max(fairHomeVal, fairAwayVal);
    const aligned = (modelProbHome >= 0.5) === (fairHomeVal >= 0.5);
    const v =
      aligned && pMax >= 0.62 && mMax >= 0.58
        ? modelProbHome >= 0.5
          ? "home"
          : "away"
        : "neutro";
    votes.push(
      makeExec(
        "ms-upset-resistance",
        "Resistência a Zebra & Solidez",
        "Forma e contexto",
        v,
        v === "neutro" ? 0.5 : clamp((pMax + mMax) / 2, 0.56, 0.85),
        aligned
          ? `Convergência de favorito (${pctStr(pMax)} modelo vs ${pctStr(mMax)} mercado).`
          : `Divergência entre modelo e mercado: risco elevado de surpresa.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-upset-resistance",
        "Resistência a Zebra & Solidez",
        "Forma e contexto",
        "Requer modelo e mercado simultâneos para medir convergência."
      )
    );
  }

  // ── 3. Mercados e preços (+4) ─────────────────────────────────────────────
  if (hasOdds && event.odds?.overround) {
    const vigPct = (event.odds.overround - 1) * 100;
    const healthy = vigPct <= 6.2;
    votes.push(
      makeExec(
        "ms-vig-audit",
        "Auditoria de Margem (Overround)",
        "Mercados e preços",
        "neutro",
        healthy ? 0.52 : 0.4,
        `Margem implícita da casa: +${vigPct.toFixed(1)}% (${healthy ? "liquidez saudável" : "margem elevada — exige edge superior"}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-vig-audit",
        "Auditoria de Margem (Overround)",
        "Mercados e preços",
        "Sem odds de dois sentidos completas para auditar overround."
      )
    );
  }

  if (mlSteamHomePp !== null) {
    const v = mlSteamHomePp >= 2.2 ? "home" : mlSteamHomePp <= -2.2 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-ml-steam",
        "Steam Moneyline (Abertura → Fecho)",
        "Mercados e preços",
        v,
        0.54 + clamp(Math.abs(mlSteamHomePp) * 0.025, 0, 0.25),
        `Fluxo abertura→fecho deslocou Casa em ${mlSteamHomePp >= 0 ? "+" : ""}${mlSteamHomePp.toFixed(1)} pp.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-ml-steam",
        "Steam Moneyline (Abertura → Fecho)",
        "Mercados e preços",
        "Histórico abertura→fecho de Moneyline ainda não disponível."
      )
    );
  }

  if (spreadCoverHomeProb !== null && event.odds?.details) {
    const v = spreadCoverHomeProb >= 0.55 ? "home" : spreadCoverHomeProb <= 0.45 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-spread-cover-fit",
        "Cobertura de Handicap vs Margem",
        "Mercados e preços",
        v,
        Math.max(spreadCoverHomeProb, 1 - spreadCoverHomeProb),
        `Linha ${event.odds.details}: probabilidade de cobertura Casa ${pctStr(spreadCoverHomeProb)}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-spread-cover-fit",
        "Cobertura de Handicap vs Margem",
        "Mercados e preços",
        "Requer linha de handicap publicada e margem esperada."
      )
    );
  }

  if (modelProbHome !== null && fairHomeVal !== null && fairAwayVal !== null) {
    const edgeH = modelProbHome - fairHomeVal;
    const edgeA = (1 - modelProbHome) - fairAwayVal;
    const v = edgeH >= 0.03 ? "home" : edgeA >= 0.03 ? "away" : "neutro";
    const bestEdge = Math.max(edgeH, edgeA);
    votes.push(
      makeExec(
        "ms-value-edge-radar",
        "Radar de Assimetria (Modelo vs Justa)",
        "Mercados e preços",
        v,
        v === "neutro" ? 0.5 : clamp(0.55 + bestEdge * 2.5, 0.56, 0.86),
        v === "neutro"
          ? `Preço alinhado com o modelo (desvio máx. ${(bestEdge * 100).toFixed(1)} pp).`
          : `Assimetria exploratória de +${(bestEdge * 100).toFixed(1)} pp a favor de ${v === "home" ? event.home : event.away}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-value-edge-radar",
        "Radar de Assimetria (Modelo vs Justa)",
        "Mercados e preços",
        "Requer probabilidade do modelo e odds sem margem."
      )
    );
  }

  // ── 4. Modelo de totais (+4) ──────────────────────────────────────────────
  if (projectedTotal !== null && ouLine !== null && overProbModel !== null) {
    const leanStr = overProbModel >= 0.5 ? `Mais de ${ouLine} (${pctStr(overProbModel)})` : `Menos de ${ouLine} (${pctStr(1 - overProbModel)})`;
    votes.push(
      makeExec(
        "ms-pace-projection",
        "Projeção de Ritmo Total",
        "Modelo de totais",
        "neutro",
        Math.max(overProbModel, 1 - overProbModel),
        `Projeção ${projectedTotal} vs linha ${ouLine} → ${leanStr}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-pace-projection",
        "Projeção de Ritmo Total",
        "Modelo de totais",
        "Requer linha Mais/Menos publicada e médias da liga."
      )
    );
  }

  if (Math.abs(totalLineDelta) >= 0.5) {
    votes.push(
      makeExec(
        "ms-totals-steam",
        "Steam na Linha de Totais (O/U)",
        "Modelo de totais",
        "neutro",
        clamp(0.55 + Math.abs(totalLineDelta) * 0.03, 0.55, 0.78),
        `Linha O/U mexeu ${totalLineDelta > 0 ? "+" : ""}${totalLineDelta.toFixed(1)} desde a abertura (${totalLineDelta > 0 ? "pressão Mais" : "pressão Menos"}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-totals-steam",
        "Steam na Linha de Totais (O/U)",
        "Modelo de totais",
        "Sem deslocação significativa (≥0,5) na linha de totais."
      )
    );
  }

  if (projectedTotal !== null && expectedMarginHome !== null) {
    const impH = Number(((projectedTotal + expectedMarginHome) / 2).toFixed(1));
    const impA = Number(((projectedTotal - expectedMarginHome) / 2).toFixed(1));
    const diff = impH - impA;
    const thr = event.sport === "basketball" ? 3.5 : event.sport === "american-football" ? 3.5 : 0.45;
    const v = diff >= thr ? "home" : diff <= -thr ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-team-totals-split",
        "Cisão Ofensiva (Totais por Equipa)",
        "Modelo de totais",
        v,
        0.54 + clamp(Math.abs(diff) / (thr * 3.2), 0, 0.25),
        `Totais implícitos: ${event.home} ${impH} vs ${event.away} ${impA}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-team-totals-split",
        "Cisão Ofensiva (Totais por Equipa)",
        "Modelo de totais",
        "Requer projeção total e margem esperada para decomposição."
      )
    );
  }

  if (event.sport === "tennis" && markovSets) {
    const v = markovSets.setHome >= 0.56 ? "home" : markovSets.setAway >= 0.56 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-period-scoring",
        "Dinâmica de Parciais / Sets Markov",
        "Modelo de totais",
        v,
        Math.max(markovSets.setHome, markovSets.setAway),
        `Markov Sets: Casa ${pctStr(markovSets.setHome)} / Fora ${pctStr(markovSets.setAway)} · ~${markovSets.expectedSets.toFixed(2)} sets.`
      )
    );
  } else if (event.linescores && event.linescores.home.length >= 2) {
    const hArr = event.linescores.home.map((x) => Number(x)).filter(Number.isFinite);
    const aArr = event.linescores.away.map((x) => Number(x)).filter(Number.isFinite);
    const lastIdx = Math.min(hArr.length, aArr.length) - 1;
    const lastDelta = lastIdx >= 0 ? hArr[lastIdx] - aArr[lastIdx] : 0;
    const v = lastDelta >= 3 ? "home" : lastDelta <= -3 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-period-scoring",
        "Dinâmica de Parciais / Sets Markov",
        "Modelo de totais",
        v,
        0.54 + clamp(Math.abs(lastDelta) * 0.02, 0, 0.22),
        `Último parcial registado (${lastIdx + 1}.º): ${hArr[lastIdx] ?? 0}–${aArr[lastIdx] ?? 0}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-period-scoring",
        "Dinâmica de Parciais / Sets Markov",
        "Modelo de totais",
        "Aguarda parciais/sets concluídos para análise de cadência."
      )
    );
  }

  // ── 5. Contexto avançado (+4) ─────────────────────────────────────────────
  if (summary?.predictor) {
    const pH = summary.predictor.homePct / 100;
    const v = pH >= 0.56 ? "home" : pH <= 0.44 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-espn-predictor",
        "Alinhamento Predictor (BPI / FPI)",
        "Contexto avançado",
        v,
        Math.max(pH, 1 - pH),
        `ESPN Predictor projeta ${summary.predictor.homePct.toFixed(1)}% Casa vs ${summary.predictor.awayPct.toFixed(1)}% Fora.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-espn-predictor",
        "Alinhamento Predictor (BPI / FPI)",
        "Contexto avançado",
        "Predictor oficial ESPN indisponível para este evento."
      )
    );
  }

  if (summary && summary.injuries.length > 0) {
    const norm = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const hInjList = summary.injuries.find((g) => norm(g.team) === norm(event.home))?.items ?? [];
    const aInjList = summary.injuries.find((g) => norm(g.team) === norm(event.away))?.items ?? [];
    const wOf = (st: string) => (/fora|out|susp|lesion/i.test(st) ? 1.5 : /dúvida|doubt/i.test(st) ? 1.0 : 0.4);
    const hScore = hInjList.reduce((s, i) => s + wOf(i.status), 0);
    const aScore = aInjList.reduce((s, i) => s + wOf(i.status), 0);
    const gap = aScore - hScore;
    const v = gap >= 2.0 ? "home" : gap <= -2.0 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-injury-impact",
        "Severidade Clínica Ponderada",
        "Contexto avançado",
        v,
        0.54 + clamp(Math.abs(gap) * 0.04, 0, 0.24),
        `Impacto clínico: Casa ${hInjList.length} (${hScore.toFixed(1)} pts) vs Fora ${aInjList.length} (${aScore.toFixed(1)} pts).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-injury-impact",
        "Severidade Clínica Ponderada",
        "Contexto avançado",
        "Boletim clínico vazio ou não publicado."
      )
    );
  }

  if (summary?.seasonSeriesSummary) {
    const s = summary.seasonSeriesSummary.toLowerCase();
    const hKey = event.home.split(" ").pop()?.toLowerCase() ?? "";
    const aKey = event.away.split(" ").pop()?.toLowerCase() ?? "";
    const v =
      hKey && s.includes(hKey) && s.includes("leads")
        ? "home"
        : aKey && s.includes(aKey) && s.includes("leads")
          ? "away"
          : "neutro";
    votes.push(
      makeExec(
        "ms-season-series",
        "Histórico de Confronto na Época",
        "Contexto avançado",
        v,
        v === "neutro" ? 0.5 : 0.6,
        `Série sazonal: ${summary.seasonSeriesSummary}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-season-series",
        "Histórico de Confronto na Época",
        "Contexto avançado",
        "Sem resumo de série sazonal publicada."
      )
    );
  }

  if (telemetry.comparisonsCount > 0) {
    const v = telemetry.netHomeEdge >= 0.015 ? "home" : telemetry.netHomeEdge <= -0.015 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-telemetry-eff",
        "Eficiência Boxscore / Telemetria",
        "Contexto avançado",
        v,
        0.54 + clamp(Math.abs(telemetry.netHomeEdge) * 3.5, 0, 0.28),
        telemetry.topNotes.length > 0
          ? telemetry.topNotes.join(" · ")
          : `${telemetry.comparisonsCount} métricas estatísticas em equilíbrio.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-telemetry-eff",
        "Eficiência Boxscore / Telemetria",
        "Contexto avançado",
        "Estatísticas de equipa disponíveis após abertura do Raio-X ou início."
      )
    );
  }

  // ── 6. Ritmo live & risco (+4) ────────────────────────────────────────────
  const liveScoreH = event.homeScore !== null ? Number(event.homeScore) : NaN;
  const liveScoreA = event.awayScore !== null ? Number(event.awayScore) : NaN;
  const liveScoreGap =
    Number.isFinite(liveScoreH) && Number.isFinite(liveScoreA) ? liveScoreH - liveScoreA : null;
  const blowoutLimit =
    event.sport === "basketball" || event.sport === "american-football"
      ? 18
      : event.sport === "handball"
        ? 7
        : event.sport === "hockey" || event.sport === "futsal"
          ? 3
          : event.sport === "baseball"
            ? 5
            : 99;
  const gateMultiSportLiveSide = (side: "home" | "away" | "neutro"): "home" | "away" | "neutro" => {
    if (side === "neutro" || liveScoreGap === null) return side;
    if (side === "home" && liveScoreGap <= -blowoutLimit) return "neutro";
    if (side === "away" && liveScoreGap >= blowoutLimit) return "neutro";
    return side;
  };

  if (event.phase === "in" && event.linescores && event.linescores.home.length >= 2) {
    const hArr = event.linescores.home.map((x) => Number(x)).filter(Number.isFinite);
    const aArr = event.linescores.away.map((x) => Number(x)).filter(Number.isFinite);
    const n = Math.min(hArr.length, aArr.length);
    const lastDelta = n >= 1 ? hArr[n - 1] - aArr[n - 1] : 0;
    const prevDelta = n >= 2 ? hArr[n - 2] - aArr[n - 2] : 0;
    const accel = lastDelta - prevDelta;
    const rawVote = lastDelta >= 3 || accel >= 4 ? "home" : lastDelta <= -3 || accel <= -4 ? "away" : "neutro";
    const v = gateMultiSportLiveSide(rawVote);
    votes.push(
      makeExec(
        "ms-live-momentum",
        "Inércia do Parcial Recente",
        "Ritmo live & risco",
        v,
        0.55 + clamp(Math.abs(lastDelta) * 0.025, 0, 0.25),
        v !== rawVote
          ? `Parcial ${n}: ${hArr[n - 1]}–${aArr[n - 1]}, mas desvantagem ampla no marcador (${liveScoreH}–${liveScoreA}) bloqueia sinal de reviravolta.`
          : `Parcial ${n}: ${hArr[n - 1]}–${aArr[n - 1]} (variação ${accel >= 0 ? "+" : ""}${accel} vs período anterior).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-live-momentum",
        "Inércia do Parcial Recente",
        "Ritmo live & risco",
        "Ativo automaticamente ao vivo a partir do 2.º período/set."
      )
    );
  }

  if (event.phase === "in" && telemetry.comparisonsCount > 0) {
    const rawVote = telemetry.netHomeEdge >= 0.015 ? "home" : telemetry.netHomeEdge <= -0.015 ? "away" : "neutro";
    const v = gateMultiSportLiveSide(rawVote);
    votes.push(
      makeExec(
        "ms-live-boxscore-edge",
        "Domínio Estatístico ao Vivo",
        "Ritmo live & risco",
        v,
        0.55 + clamp(Math.abs(telemetry.netHomeEdge) * 3.8, 0, 0.28),
        v !== rawVote
          ? `Boxscore favorável, mas desvantagem ampla (${liveScoreH}–${liveScoreA}) sugere ritmo de gestão sem reviravolta.`
          : telemetry.topNotes.length > 0
            ? `Boxscore live: ${telemetry.topNotes.join(" · ")}.`
            : "Domínio estatístico ao vivo equilibrado."
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-live-boxscore-edge",
        "Domínio Estatístico ao Vivo",
        "Ritmo live & risco",
        "Requer evento em direto com boxscore carregado."
      )
    );
  }

  if (event.phase === "in" && liveStudy) {
    const hasPhysics = liveStudy.topOpportunities.some((o) =>
      /baliza aberta|faltas táticas|tie-break|margem ampla/i.test(o.note)
    );
    const mlPick = liveStudy.topOpportunities.find((o) => o.market.startsWith("Vencedor"));
    const v =
      mlPick?.selection.includes(event.home)
        ? "home"
        : mlPick?.selection.includes(event.away)
          ? "away"
          : "neutro";
    votes.push(
      makeExec(
        "ms-live-late-physics",
        "Física de Reta Final",
        "Ritmo live & risco",
        hasPhysics || mlPick ? v : "neutro",
        mlPick?.leaningProb ?? 0.56,
        hasPhysics
          ? liveStudy.topOpportunities.find((o) =>
              /baliza aberta|faltas táticas|tie-break|margem ampla/i.test(o.note)
            )?.note ?? liveStudy.stateSummary
          : liveStudy.stateSummary
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-live-late-physics",
        "Física de Reta Final",
        "Ritmo live & risco",
        "Ativo automaticamente quando o jogo entra em direto."
      )
    );
  }

  if (modelProbHome !== null && hasOdds) {
    const side = modelProbHome >= 0.5 ? "home" : "away";
    const v = qualityGate.pass ? side : "neutro";
    votes.push(
      makeExec(
        "ms-kelly-risk-guard",
        "Controlo de Variância & Gate Qualidade",
        "Ritmo live & risco",
        v,
        qualityGate.pass ? 0.66 : 0.45,
        qualityGate.pass
          ? `Gate ${qualityGate.config.label} aprovado (${qualityGate.reasons.join(" ")}${spreadLineDelta !== null ? ` · Δspread ${spreadLineDelta > 0 ? "+" : ""}${spreadLineDelta}` : ""}).`
          : `Gate ${qualityGate.config.label} retido: ${qualityGate.cautions[0] ?? "edge insuficiente"}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-kelly-risk-guard",
        "Controlo de Variância & Gate Qualidade",
        "Ritmo live & risco",
        "Requer probabilidade de modelo e odds para auditar risco."
      )
    );
  }

  // ── Expansão +28 Agentes Especializados (52 especializados + 6 core = 58) ──

  const hPct = ctx.hPct;
  const aPct = ctx.aPct;

  // 1. Força estrutural (+5)
  if (hPct !== null && aPct !== null) {
    const pA = clamp(hPct, 0.05, 0.95);
    const pB = clamp(aPct, 0.05, 0.95);
    const log5 = (pA - pA * pB) / Math.max(1e-6, pA + pB - 2 * pA * pB);
    const v = log5 >= 0.57 ? "home" : log5 <= 0.43 ? "away" : "neutro";
    votes.push(makeExec("ms-log5-pure-gap", "Assimetria Pura Log5 V-D", "Força estrutural", v, v === "neutro" ? 0.5 : Math.max(log5, 1 - log5), `Log5 puro V-D: Casa ${pctStr(log5)} vs Fora ${pctStr(1 - log5)}.`));
  } else {
    votes.push(makeWaiting("ms-log5-pure-gap", "Assimetria Pura Log5 V-D", "Força estrutural", "Requer registos V-D oficiais em ambos os contendores."));
  }

  if (hFor !== null && aFor !== null) {
    const diff = hFor - aFor;
    const thr = event.sport === "basketball" ? 3.5 : event.sport === "american-football" ? 3.2 : 0.4;
    const v = diff >= thr ? "home" : diff <= -thr ? "away" : "neutro";
    votes.push(makeExec("ms-offense-efficiency-rank", "Poder Ofensivo Relativo (Média Marcada)", "Força estrutural", v, v === "neutro" ? 0.49 : clamp(0.54 + Math.abs(diff) / (thr * 3.5), 0.54, 0.84), `Média ofensiva: Casa ${hFor.toFixed(1)} vs Fora ${aFor.toFixed(1)}.`));
  } else {
    votes.push(makeWaiting("ms-offense-efficiency-rank", "Poder Ofensivo Relativo (Média Marcada)", "Força estrutural", "Sem médias de pontos/golos marcados."));
  }

  if (hAg !== null && aAg !== null) {
    const diff = aAg - hAg; // positive => home concedes fewer points/goals
    const thr = event.sport === "basketball" ? 3.5 : event.sport === "american-football" ? 3.2 : 0.4;
    const v = diff >= thr ? "home" : diff <= -thr ? "away" : "neutro";
    votes.push(makeExec("ms-defense-suppression-rank", "Contenção Defensiva Relativa (Média Sofrida)", "Força estrutural", v, v === "neutro" ? 0.49 : clamp(0.54 + Math.abs(diff) / (thr * 3.5), 0.54, 0.84), `Média sofrida: Casa ${hAg.toFixed(1)} vs Fora ${aAg.toFixed(1)}.`));
  } else {
    votes.push(makeWaiting("ms-defense-suppression-rank", "Contenção Defensiva Relativa (Média Sofrida)", "Força estrutural", "Sem médias defensivas publicadas."));
  }

  if (pythHomeProb !== null && hPct !== null && aPct !== null) {
    const pA = clamp(hPct, 0.05, 0.95);
    const pB = clamp(aPct, 0.05, 0.95);
    const log5 = (pA - pA * pB) / Math.max(1e-6, pA + pB - 2 * pA * pB);
    const aligned = (pythHomeProb >= 0.54 && log5 >= 0.54) || (pythHomeProb <= 0.46 && log5 <= 0.46);
    const v = aligned ? (pythHomeProb >= 0.5 ? "home" : "away") : "neutro";
    votes.push(makeExec("ms-net-rating-consistency", "Consistência de Rating Líquido", "Força estrutural", v, aligned ? 0.68 : 0.48, `Log5 (${pctStr(log5)}) × Pitagórico (${pctStr(pythHomeProb)}).`));
  } else {
    votes.push(makeWaiting("ms-net-rating-consistency", "Consistência de Rating Líquido", "Força estrutural", "Requer Log5 e Pitagórico simultâneos."));
  }

  if (modelProbHome !== null) {
    const volatile = event.sport === "hockey" || event.sport === "baseball";
    const pMax = Math.max(modelProbHome, 1 - modelProbHome);
    const minReq = volatile ? 0.61 : 0.56;
    const v = pMax >= minReq ? (modelProbHome >= 0.5 ? "home" : "away") : "neutro";
    votes.push(makeExec("ms-venue-variance-dampener", "Amortecedor de Variância da Modalidade", "Força estrutural", v, v === "neutro" ? 0.47 : clamp(pMax, 0.56, 0.85), `Modalidade ${event.sport} exige patamar ≥ ${pctStr(minReq)} (atual ${pctStr(pMax)}).`));
  } else {
    votes.push(makeWaiting("ms-venue-variance-dampener", "Amortecedor de Variância da Modalidade", "Força estrutural", "Sem probabilidade de modelo."));
  }

  // 2. Forma e contexto (+5)
  if ((hSt?.streak || aSt?.streak) && hPct !== null && aPct !== null) {
    const hs = parseStreak(hSt?.streak);
    const as = parseStreak(aSt?.streak);
    const sGap = hs - as;
    const recGap = hPct - aPct;
    const v = sGap >= 2 && recGap >= 0.08 ? "home" : sGap <= -2 && recGap <= -0.08 ? "away" : "neutro";
    votes.push(makeExec("ms-recent-streak-slope", "Gradiente de Sequência vs Época", "Forma e contexto", v, v === "neutro" ? 0.49 : 0.65, `Série ${hSt?.streak ?? "—"} / ${aSt?.streak ?? "—"} vs época ${pctStr(hPct)} / ${pctStr(aPct)}.`));
  } else {
    votes.push(makeWaiting("ms-recent-streak-slope", "Gradiente de Sequência vs Época", "Forma e contexto", "Requer séries recentes e aproveitamento V-D."));
  }

  if (rH !== null && rA !== null && hPct !== null && aPct !== null) {
    const rGap = rA - rH;
    const wGap = hPct - aPct;
    const v = rGap >= 5 && wGap >= 0.14 ? "home" : rGap <= -5 && wGap <= -0.14 ? "away" : "neutro";
    votes.push(makeExec("ms-rank-tier-separation", "Separação de Patamar Competitivo", "Forma e contexto", v, v === "neutro" ? 0.49 : 0.72, `Ranking #${rH} (${pctStr(hPct)}) vs #${rA} (${pctStr(aPct)}).`));
  } else {
    votes.push(makeWaiting("ms-rank-tier-separation", "Separação de Patamar Competitivo", "Forma e contexto", "Requer rankings e percentagens oficiais."));
  }

  if (hFor !== null && hAg !== null && aFor !== null && aAg !== null) {
    const hDiff = hFor - hAg;
    const aDiff = aFor - aAg;
    const net = hDiff - aDiff;
    const thr = event.sport === "basketball" ? 3.2 : event.sport === "american-football" ? 3.5 : 0.42;
    const v = net >= thr ? "home" : net <= -thr ? "away" : "neutro";
    votes.push(makeExec("ms-differential-per-game-fit", "Saldo Líquido por Jogo (Net PPG)", "Forma e contexto", v, v === "neutro" ? 0.49 : clamp(0.54 + Math.abs(net) / (thr * 3.5), 0.54, 0.85), `Saldo médio: Casa ${hDiff >= 0 ? "+" : ""}${hDiff.toFixed(1)} vs Fora ${aDiff >= 0 ? "+" : ""}${aDiff.toFixed(1)}.`));
  } else {
    votes.push(makeWaiting("ms-differential-per-game-fit", "Saldo Líquido por Jogo (Net PPG)", "Forma e contexto", "Requer médias marcadas/sofridas."));
  }

  if (hPct !== null && aPct !== null) {
    const v = hPct >= 0.6 && aPct <= 0.48 ? "home" : aPct >= 0.6 && hPct <= 0.48 ? "away" : "neutro";
    votes.push(makeExec("ms-clutch-record-resilience", "Solidez de Favorito sob Pressão", "Forma e contexto", v, v === "neutro" ? 0.48 : 0.67, `Aproveitamento sólido: Casa ${pctStr(hPct)} vs Fora ${pctStr(aPct)}.`));
  } else {
    votes.push(makeWaiting("ms-clutch-record-resilience", "Solidez de Favorito sob Pressão", "Forma e contexto", "Requer registos V-D."));
  }

  if (hFor !== null && hAg !== null && aFor !== null && aAg !== null) {
    const hMismatch = hFor - aAg;
    const aMismatch = aFor - hAg;
    const gap = hMismatch - aMismatch;
    const thr = event.sport === "basketball" ? 3.8 : event.sport === "american-football" ? 4.0 : 0.5;
    const v = gap >= thr ? "home" : gap <= -thr ? "away" : "neutro";
    votes.push(makeExec("ms-matchup-style-polarity", "Polaridade Ataque Forte vs Defesa Frágil", "Forma e contexto", v, v === "neutro" ? 0.49 : 0.64, `Diferencial ataque-defesa cruzado: ${gap >= 0 ? "+" : ""}${gap.toFixed(1)}.`));
  } else {
    votes.push(makeWaiting("ms-matchup-style-polarity", "Polaridade Ataque Forte vs Defesa Frágil", "Forma e contexto", "Requer médias ofensivas e defensivas."));
  }

  // 3. Mercados e preços (+5)
  if (modelProbHome !== null && fairHomeVal !== null && fairAwayVal !== null) {
    const aligned = (modelProbHome >= 0.5) === (fairHomeVal >= 0.5);
    const v = aligned ? (modelProbHome >= 0.5 ? "home" : "away") : "neutro";
    votes.push(makeExec("ms-power-devig-alignment", "Convergência Power-Devig vs Modelo", "Mercados e preços", v, aligned ? 0.66 : 0.44, aligned ? `Modelo (${pctStr(modelProbHome)}) e justa (${pctStr(fairHomeVal)}) convergem.` : `Modelo e mercado divergem em lado favorito.`));
  } else {
    votes.push(makeWaiting("ms-power-devig-alignment", "Convergência Power-Devig vs Modelo", "Mercados e preços", "Sem mercado justo e modelo simultâneos."));
  }

  if (ctx.spreadMarginEdgeHome !== null) {
    const thr = event.sport === "basketball" ? 2.5 : event.sport === "american-football" ? 2.8 : 0.4;
    const v = ctx.spreadMarginEdgeHome >= thr ? "home" : ctx.spreadMarginEdgeHome <= -thr ? "away" : "neutro";
    votes.push(makeExec("ms-spread-implied-margin", "Margem Implícita da Linha de Handicap", "Mercados e preços", v, v === "neutro" ? 0.49 : 0.63, `Vantagem face ao spread: ${ctx.spreadMarginEdgeHome >= 0 ? "+" : ""}${ctx.spreadMarginEdgeHome.toFixed(1)}.`));
  } else {
    votes.push(makeWaiting("ms-spread-implied-margin", "Margem Implícita da Linha de Handicap", "Mercados e preços", "Sem handicap publicado pela ESPN."));
  }

  if (modelProbHome !== null && event.odds?.homeOdds && event.odds?.awayOdds && event.odds?.overround) {
    const evH = modelProbHome * event.odds.homeOdds - 1;
    const evA = (1 - modelProbHome) * event.odds.awayOdds - 1;
    const vig = event.odds.overround - 1;
    const netThreshold = 0.02 + vig * 0.35;
    const v = evH >= netThreshold ? "home" : evA >= netThreshold ? "away" : "neutro";
    votes.push(makeExec("ms-ev-after-vig-filter", "Filtro Líquido de EV Pós-Margem", "Mercados e preços", v, v === "neutro" ? 0.47 : clamp(0.58 + Math.max(evH, evA), 0.58, 0.84), `EV Casa ${(evH * 100).toFixed(1)}% · EV Fora ${(evA * 100).toFixed(1)}% (limiar +${(netThreshold * 100).toFixed(1)}%).`));
  } else {
    votes.push(makeWaiting("ms-ev-after-vig-filter", "Filtro Líquido de EV Pós-Margem", "Mercados e preços", "Sem cotações completas para auditar EV."));
  }

  if (mlSteamHomePp !== null && spreadLineDelta !== null) {
    const sameHome = mlSteamHomePp >= 1.5 && spreadLineDelta <= -0.5;
    const sameAway = mlSteamHomePp <= -1.5 && spreadLineDelta >= 0.5;
    const v = sameHome ? "home" : sameAway ? "away" : "neutro";
    votes.push(makeExec("ms-steam-spread-convergence", "Convergência Steam Moneyline × Handicap", "Mercados e preços", v, v === "neutro" ? 0.49 : 0.69, `Steam ML ${mlSteamHomePp >= 0 ? "+" : ""}${mlSteamHomePp.toFixed(1)} pp · Δspread ${spreadLineDelta >= 0 ? "+" : ""}${spreadLineDelta.toFixed(1)}.`));
  } else {
    votes.push(makeWaiting("ms-steam-spread-convergence", "Convergência Steam Moneyline × Handicap", "Mercados e preços", "Requer histórico abertura→fecho de ML e Spread."));
  }

  if (hasOdds && event.odds?.homeOdds && event.odds?.awayOdds && modelProbHome !== null) {
    const favSide = modelProbHome >= 0.5 ? "home" : "away";
    const favOdd = favSide === "home" ? event.odds.homeOdds : event.odds.awayOdds;
    const favProb = favSide === "home" ? modelProbHome : 1 - modelProbHome;
    const validBand = favOdd >= 1.32 && favOdd <= 2.6 && favProb >= 0.56;
    votes.push(makeExec("ms-favorite-price-efficiency", "Eficiência de Preço em Favoritos Claros", "Mercados e preços", validBand ? favSide : "neutro", validBand ? 0.62 : 0.46, `Odd favorito @ ${favOdd.toFixed(2)} (modelo ${pctStr(favProb)}).`));
  } else {
    votes.push(makeWaiting("ms-favorite-price-efficiency", "Eficiência de Preço em Favoritos Claros", "Mercados e preços", "Sem odds 2-vias disponíveis."));
  }

  // 4. Modelo de totais (+4)
  if (projectedTotal !== null && ouLine !== null && modelProbHome !== null) {
    const gap = Math.abs(projectedTotal - ouLine);
    const controlled = gap <= Math.max(4, ouLine * 0.08);
    const favSide = modelProbHome >= 0.56 ? "home" : modelProbHome <= 0.44 ? "away" : "neutro";
    votes.push(makeExec("ms-pace-variance-ratio", "Rácio Ritmo × Dispersão de Pontuação", "Modelo de totais", controlled ? favSide : "neutro", controlled && favSide !== "neutro" ? 0.6 : 0.48, `Ritmo projetado ${projectedTotal} vs O/U ${ouLine} (${controlled ? "estável" : "alta dispersão"}).`));
  } else {
    votes.push(makeWaiting("ms-pace-variance-ratio", "Rácio Ritmo × Dispersão de Pontuação", "Modelo de totais", "Requer linha Mais/Menos e projeção de total."));
  }

  if (projectedTotal !== null && ouLine !== null && overProbModel !== null && hAg !== null && aAg !== null) {
    const underControl = overProbModel <= 0.45 && Math.abs(hAg - aAg) >= (event.sport === "basketball" ? 2.5 : 0.35);
    const v = underControl ? (hAg < aAg ? "home" : "away") : "neutro";
    votes.push(makeExec("ms-defensive-under-anchor", "Âncora Defensiva de Baixa Pontuação", "Modelo de totais", v, v === "neutro" ? 0.49 : 0.61, `Regime Under (${pctStr(1 - overProbModel)}): defesa ${hAg.toFixed(1)} vs ${aAg.toFixed(1)}.`));
  } else {
    votes.push(makeWaiting("ms-defensive-under-anchor", "Âncora Defensiva de Baixa Pontuação", "Modelo de totais", "Requer linha O/U e médias defensivas."));
  }

  if (projectedTotal !== null && expectedMarginHome !== null && ouLine !== null) {
    const impH = (projectedTotal + expectedMarginHome) / 2;
    const impA = (projectedTotal - expectedMarginHome) / 2;
    const ratio = Math.min(impH, impA) > 0 ? impH / impA : 1;
    const v = ratio >= 1.12 ? "home" : ratio <= 0.89 ? "away" : "neutro";
    votes.push(makeExec("ms-scoring-balance-skew", "Assimetria dos Totais Implícitos (O/U × ML)", "Modelo de totais", v, v === "neutro" ? 0.49 : 0.6, `Rácio ofensivo implícito ${ratio.toFixed(2)}× (${impH.toFixed(1)} vs ${impA.toFixed(1)}).`));
  } else {
    votes.push(makeWaiting("ms-scoring-balance-skew", "Assimetria dos Totais Implícitos (O/U × ML)", "Modelo de totais", "Requer total projetado e margem esperada."));
  }

  if (event.linescores && event.linescores.home.length >= 1 && event.linescores.away.length >= 1) {
    const h0 = Number(event.linescores.home[0]);
    const a0 = Number(event.linescores.away[0]);
    if (Number.isFinite(h0) && Number.isFinite(a0)) {
      const diff = h0 - a0;
      const thr = event.sport === "basketball" ? 5 : 2;
      const rawV = diff >= thr ? "home" : diff <= -thr ? "away" : "neutro";
      const v = event.phase === "in" ? gateMultiSportLiveSide(rawV) : rawV;
      votes.push(makeExec("ms-first-half-trend", "Arranque Inicial dos Primeiros Parciais", "Modelo de totais", v, v === "neutro" ? 0.49 : 0.59, `1.º parcial: ${h0}–${a0}.`));
    } else {
      votes.push(makeWaiting("ms-first-half-trend", "Arranque Inicial dos Primeiros Parciais", "Modelo de totais", "Parcial inicial inválido."));
    }
  } else {
    votes.push(makeWaiting("ms-first-half-trend", "Arranque Inicial dos Primeiros Parciais", "Modelo de totais", "Aguarda início dos parciais."));
  }

  // 5. Contexto avançado (+4)
  if (summary?.predictor && fairHomeVal !== null && fairAwayVal !== null) {
    const predH = summary.predictor.homePct / 100;
    const predSide = predH >= 0.55 ? "home" : predH <= 0.45 ? "away" : "neutro";
    const mktSide = fairHomeVal >= 0.55 ? "home" : fairAwayVal >= 0.55 ? "away" : "neutro";
    const aligned = predSide !== "neutro" && predSide === mktSide && Math.abs(predH - fairHomeVal) <= 0.14;
    votes.push(makeExec("ms-predictor-market-spread", "Delta Predictor ESPN vs Mercado Justo", "Contexto avançado", aligned ? predSide : "neutro", aligned ? 0.67 : 0.48, `ESPN Predictor ${pctStr(predH)} vs Mercado Justo ${pctStr(fairHomeVal)}.`));
  } else {
    votes.push(makeWaiting("ms-predictor-market-spread", "Delta Predictor ESPN vs Mercado Justo", "Contexto avançado", "Requer ESPN Predictor e odds justas."));
  }

  if (summary) {
    const norm = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const hInj = summary.injuries.find((g) => norm(g.team) === norm(event.home))?.items.length ?? 0;
    const aInj = summary.injuries.find((g) => norm(g.team) === norm(event.away))?.items.length ?? 0;
    const v = aInj - hInj >= 2 ? "home" : hInj - aInj >= 2 ? "away" : "neutro";
    votes.push(makeExec("ms-clinical-lineup-delta", "Vantagem Clínica Líquida (Sem Baixas)", "Contexto avançado", v, v === "neutro" ? 0.5 : 0.62, `Ausências listadas: Casa ${hInj} vs Fora ${aInj}.`));
  } else {
    votes.push(makeWaiting("ms-clinical-lineup-delta", "Vantagem Clínica Líquida (Sem Baixas)", "Contexto avançado", "Aguarda resumo clínico do evento."));
  }

  if (telemetry.comparisonsCount > 0) {
    const tRow = summary?.teamStats.find((s) => /turnover|perdas|errors|erros|giveaway/i.test(s.name));
    const hVal = parseNumLocal(tRow?.home);
    const aVal = parseNumLocal(tRow?.away);
    if (hVal !== null && aVal !== null) {
      const diff = aVal - hVal;
      const v = gateMultiSportLiveSide(diff >= 2 ? "home" : diff <= -2 ? "away" : "neutro");
      votes.push(makeExec("ms-boxscore-turnover-control", "Controlo de Posse & Erros Boxscore", "Contexto avançado", v, v === "neutro" ? 0.5 : 0.62, `Erros/Perdas: Casa ${hVal} vs Fora ${aVal}.`));
    } else {
      votes.push(makeWaiting("ms-boxscore-turnover-control", "Controlo de Posse & Erros Boxscore", "Contexto avançado", "Métrica de erros/perdas ausente no boxscore."));
    }
  } else {
    votes.push(makeWaiting("ms-boxscore-turnover-control", "Controlo de Posse & Erros Boxscore", "Contexto avançado", "Boxscore indisponível pré-abertura do Raio-X."));
  }

  if (telemetry.comparisonsCount > 0) {
    const sRow = summary?.teamStats.find((s) => /fg%|field goal|lançamento|shots on goal|remates à baliza/i.test(s.name));
    const hVal = parseNumLocal(sRow?.home);
    const aVal = parseNumLocal(sRow?.away);
    if (hVal !== null && aVal !== null) {
      const diff = hVal - aVal;
      const v = gateMultiSportLiveSide(diff >= 4 ? "home" : diff <= -4 ? "away" : "neutro");
      votes.push(makeExec("ms-boxscore-shooting-efficiency", "Eficácia de Lançamento / Finalização", "Contexto avançado", v, v === "neutro" ? 0.5 : 0.65, `${sRow?.name}: ${hVal} vs ${aVal}.`));
    } else {
      votes.push(makeWaiting("ms-boxscore-shooting-efficiency", "Eficácia de Lançamento / Finalização", "Contexto avançado", "Eficiência de finalização ausente no boxscore."));
    }
  } else {
    votes.push(makeWaiting("ms-boxscore-shooting-efficiency", "Eficácia de Lançamento / Finalização", "Contexto avançado", "Aguarda telemetria boxscore."));
  }

  // 6. Ritmo live & risco (+5)
  if (event.phase === "in" && liveScoreGap !== null) {
    const safeMargin = Math.max(2, Math.round(blowoutLimit * 0.6));
    const v: "home" | "away" | "neutro" =
      liveScoreGap >= safeMargin ? "home" : liveScoreGap <= -safeMargin ? "away" : "neutro";
    votes.push(makeExec("ms-live-score-cushion-lock", "Proteção de Vantagem Segura ao Vivo", "Ritmo live & risco", v, v === "neutro" ? 0.5 : 0.84, `Margem ao vivo: ${liveScoreH}–${liveScoreA} (limiar proteção ${safeMargin}).`));
  } else {
    votes.push(makeWaiting("ms-live-score-cushion-lock", "Proteção de Vantagem Segura ao Vivo", "Ritmo live & risco", "Ativa apenas com o evento em direto."));
  }

  if (event.phase === "in" && event.linescores && event.linescores.home.length >= 2 && liveScoreGap !== null) {
    const v: "home" | "away" | "neutro" =
      liveScoreGap >= 3 ? "home" : liveScoreGap <= -3 ? "away" : "neutro";
    votes.push(makeExec("ms-live-clock-pressure", "Pressão do Relógio & Parciais Finais", "Ritmo live & risco", v, v === "neutro" ? 0.5 : 0.68, `${event.linescores.home.length} parciais decorridos · diferença ${liveScoreGap >= 0 ? "+" : ""}${liveScoreGap}.`));
  } else {
    votes.push(makeWaiting("ms-live-clock-pressure", "Pressão do Relógio & Parciais Finais", "Ritmo live & risco", "Ativo a partir do 2.º período/set em direto."));
  }

  if (event.phase === "in" && liveScoreGap !== null) {
    const impossibleGap = Math.abs(liveScoreGap) >= blowoutLimit;
    const v: "home" | "away" | "neutro" = impossibleGap ? (liveScoreGap > 0 ? "home" : "away") : "neutro";
    votes.push(makeExec("ms-live-comeback-trap-guard", "Veto Anti-Armadilha de Reviravolta", "Ritmo live & risco", v, impossibleGap ? 0.86 : 0.5, impossibleGap ? `Diferença ${liveScoreH}–${liveScoreA} supera limite de reviravolta (${blowoutLimit}).` : "Diferença competitiva sem veto de blowout."));
  } else {
    votes.push(makeWaiting("ms-live-comeback-trap-guard", "Veto Anti-Armadilha de Reviravolta", "Ritmo live & risco", "Monitorização live inativa antes do apito inicial."));
  }

  if (modelProbHome !== null && hasRecords) {
    const pMax = Math.max(modelProbHome, 1 - modelProbHome);
    const minG = Math.min(hGames, aGames);
    const ok = minG >= 12 && pMax >= 0.58 && (!hasOdds || qualityGate.pass);
    const side = modelProbHome >= 0.5 ? "home" : "away";
    votes.push(makeExec("ms-calibration-maturity-audit", "Auditoria de Maturidade & Limiar de Edge", "Ritmo live & risco", ok ? side : "neutro", ok ? clamp(pMax, 0.58, 0.86) : 0.45, `Amostra mín. ${minG}j · convicção ${pctStr(pMax)} · ${ok ? "aprovado" : "em retenção"}.`));
  } else {
    votes.push(makeWaiting("ms-calibration-maturity-audit", "Auditoria de Maturidade & Limiar de Edge", "Ritmo live & risco", "Requer registos e probabilidade de modelo."));
  }

  {
    const famMap = new Map<string, { home: number; away: number }>();
    for (const v of votes) {
      if (v.status !== "executed" || (v.vote !== "home" && v.vote !== "away")) continue;
      const cur = famMap.get(v.family) ?? { home: 0, away: 0 };
      cur[v.vote]++;
      famMap.set(v.family, cur);
    }
    let homeFams = 0;
    let awayFams = 0;
    for (const counts of famMap.values()) {
      if (counts.home > counts.away) homeFams++;
      else if (counts.away > counts.home) awayFams++;
    }
    if (homeFams + awayFams < 2) {
      votes.push(makeWaiting("ms-multi-family-quorum-guard", "Guardião de Quórum Inter-Famílias", "Ritmo live & risco", "Ainda sem ≥ 2 famílias com votos decisivos."));
    } else {
      const v = homeFams >= 3 && homeFams > awayFams + 1 ? "home" : awayFams >= 3 && awayFams > homeFams + 1 ? "away" : "neutro";
      votes.push(makeExec("ms-multi-family-quorum-guard", "Guardião de Quórum Inter-Famílias", "Ritmo live & risco", v, v === "neutro" ? 0.48 : clamp(0.58 + Math.max(homeFams, awayFams) * 0.05, 0.6, 0.88), `Quórum inter-famílias: Casa ${homeFams} vs Fora ${awayFams} famílias.`));
    }
  }

  // ── Expansão +12 Agentes de Mercado (64 especializados + 6 core = 70) ──

  // 1. Força estrutural (+2)
  if (expectedMarginHome !== null && modelProbHome !== null) {
    const altThr = event.sport === "basketball" ? 6.0 : event.sport === "american-football" ? 6.5 : 1.15;
    const altVote = expectedMarginHome >= altThr ? "home" : expectedMarginHome <= -altThr ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-alternate-spread-power",
        "Handicap Alternativo & Margem de Domínio",
        "Força estrutural",
        altVote,
        altVote === "neutro" ? 0.49 : clamp(0.58 + Math.abs(expectedMarginHome) / (altThr * 2.8), 0.58, 0.85),
        `Margem projetada ${expectedMarginHome >= 0 ? "+" : ""}${expectedMarginHome.toFixed(1)} vs limiar handicap alternativo (±${altThr.toFixed(1)}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-alternate-spread-power",
        "Handicap Alternativo & Margem de Domínio",
        "Força estrutural",
        "Requer margem esperada e probabilidade de modelo para handicap alternativo."
      )
    );
  }

  if (spreadCoverHomeProb !== null && expectedMarginHome !== null && event.odds?.details) {
    const coverDog =
      expectedMarginHome < 0 && spreadCoverHomeProb >= 0.56
        ? "home"
        : expectedMarginHome > 0 && 1 - spreadCoverHomeProb >= 0.56
          ? "away"
          : "neutro";
    votes.push(
      makeExec(
        "ms-underdog-plus-spread-shield",
        "Proteção Underdog +Handicap (Cobertura)",
        "Força estrutural",
        coverDog,
        coverDog === "neutro" ? 0.48 : clamp(Math.max(spreadCoverHomeProb, 1 - spreadCoverHomeProb), 0.56, 0.82),
        coverDog === "neutro"
          ? `Spread ${event.odds.details}: sem assimetria clara de cobertura para o underdog.`
          : `Underdog (${coverDog === "home" ? event.home : event.away}) apresenta cobertura favorável face à linha ${event.odds.details}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-underdog-plus-spread-shield",
        "Proteção Underdog +Handicap (Cobertura)",
        "Força estrutural",
        "Requer linha de handicap publicada e margem esperada."
      )
    );
  }

  // 2. Forma e contexto (+2)
  if (hasRecords && hPct !== null && aPct !== null) {
    const venueAdj = isIndividual ? 0 : 0.03;
    const splitEdge = hPct - aPct + venueAdj;
    const v = splitEdge >= 0.1 ? "home" : splitEdge <= -0.1 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-home-away-split-pressure",
        "Pressão Casa vs Deslocação",
        "Forma e contexto",
        v,
        v === "neutro" ? 0.49 : clamp(0.54 + Math.abs(splitEdge) * 0.65, 0.55, 0.84),
        `Diferencial Casa/Fora ajustado: Casa ${pctStr(hPct)} vs Fora ${pctStr(aPct)} (bónus pista +${(venueAdj * 100).toFixed(0)} pp).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-home-away-split-pressure",
        "Pressão Casa vs Deslocação",
        "Forma e contexto",
        "Requer registos V-D oficiais válidos em ambos os lados."
      )
    );
  }

  if (pythHomeProb !== null && hPct !== null && aPct !== null && rH !== null && rA !== null) {
    const homeTriple = pythHomeProb >= 0.58 && hPct - aPct >= 0.1 && rA - rH >= 3;
    const awayTriple = pythHomeProb <= 0.42 && aPct - hPct >= 0.1 && rH - rA >= 3;
    const v = homeTriple ? "home" : awayTriple ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-high-leverage-favorite-lock",
        "Favorito Estrutural de Alta Convicção",
        "Forma e contexto",
        v,
        v === "neutro" ? 0.48 : clamp(Math.max(pythHomeProb, 1 - pythHomeProb) + 0.04, 0.62, 0.87),
        v === "neutro"
          ? `Sem tripla convergência simultânea (Pitagórico ${pctStr(pythHomeProb)} · #${rH} vs #${rA}).`
          : `Tripla validação confirmada: Pitagórico (${pctStr(pythHomeProb)}), V-D (${pctStr(hPct)} vs ${pctStr(aPct)}) e ranking (#${rH} vs #${rA}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-high-leverage-favorite-lock",
        "Favorito Estrutural de Alta Convicção",
        "Forma e contexto",
        "Requer Pitagórico, registos V-D e rankings simultâneos."
      )
    );
  }

  // 3. Mercados e preços (+2)
  if (projectedTotal !== null && expectedMarginHome !== null && ouLine !== null) {
    const halfOu = ouLine / 2;
    const impH = (projectedTotal + expectedMarginHome) / 2;
    const impA = (projectedTotal - expectedMarginHome) / 2;
    const deltaH = impH - halfOu;
    const deltaA = impA - halfOu;
    const thr = event.sport === "basketball" ? 3.0 : event.sport === "american-football" ? 2.5 : 0.45;
    const v = deltaH - deltaA >= thr ? "home" : deltaA - deltaH >= thr ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-team-total-implied-edge",
        "Assimetria Totais por Equipa vs Linha",
        "Mercados e preços",
        v,
        v === "neutro" ? 0.49 : clamp(0.56 + Math.abs(deltaH - deltaA) / (thr * 3), 0.56, 0.83),
        `Totais implícitos vs O/U (${halfOu.toFixed(1)}): Casa ${impH.toFixed(1)} vs Fora ${impA.toFixed(1)}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-team-total-implied-edge",
        "Assimetria Totais por Equipa vs Linha",
        "Mercados e preços",
        "Requer linha O/U publicada, projeção total e margem esperada."
      )
    );
  }

  if (spreadCoverHomeProb !== null && mlSteamHomePp !== null && hasOdds) {
    const alignedHome = mlSteamHomePp >= 1.5 && spreadCoverHomeProb >= 0.54;
    const alignedAway = mlSteamHomePp <= -1.5 && spreadCoverHomeProb <= 0.46;
    const v = alignedHome ? "home" : alignedAway ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-spread-clv-efficiency",
        "Eficiência de Fecho & Cobertura CLV",
        "Mercados e preços",
        v,
        v === "neutro" ? 0.48 : clamp(0.57 + Math.abs(mlSteamHomePp) * 0.02, 0.58, 0.84),
        `Fluxo CLV (${mlSteamHomePp >= 0 ? "+" : ""}${mlSteamHomePp.toFixed(1)} pp) × cobertura spread (${pctStr(spreadCoverHomeProb)}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-spread-clv-efficiency",
        "Eficiência de Fecho & Cobertura CLV",
        "Mercados e preços",
        "Requer histórico abertura→fecho de Moneyline e linha de spread."
      )
    );
  }

  // 4. Modelo de totais (+2)
  if (projectedTotal !== null && ouLine !== null && overProbModel !== null && expectedMarginHome !== null) {
    const edgeOu = overProbModel - 0.5;
    const clearPace = Math.abs(edgeOu) >= 0.06;
    const thrMargin = event.sport === "basketball" ? 2.5 : event.sport === "american-football" ? 2.5 : 0.35;
    const v =
      clearPace && Math.abs(expectedMarginHome) >= thrMargin
        ? expectedMarginHome > 0
          ? "home"
          : "away"
        : "neutro";
    votes.push(
      makeExec(
        "ms-totals-over-under-conviction",
        "Convicção Direcional Totais (Over/Under)",
        "Modelo de totais",
        v,
        clearPace ? clamp(Math.max(overProbModel, 1 - overProbModel), 0.56, 0.83) : 0.49,
        `${overProbModel >= 0.5 ? `Over ${ouLine}` : `Under ${ouLine}`} a ${pctStr(Math.max(overProbModel, 1 - overProbModel))} (projeção ${projectedTotal}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-totals-over-under-conviction",
        "Convicção Direcional Totais (Over/Under)",
        "Modelo de totais",
        "Requer projeção total, linha O/U e margem esperada."
      )
    );
  }

  if (event.linescores && event.linescores.home.length >= 2 && event.linescores.away.length >= 2) {
    const hArr = event.linescores.home.map((x) => Number(x)).filter(Number.isFinite);
    const aArr = event.linescores.away.map((x) => Number(x)).filter(Number.isFinite);
    const periods = Math.min(hArr.length, aArr.length);
    if (periods >= 2) {
      let hWins = 0;
      let aWins = 0;
      for (let i = 0; i < periods; i++) {
        if (hArr[i] > aArr[i]) hWins++;
        else if (aArr[i] > hArr[i]) aWins++;
      }
      const rawV = hWins >= aWins + 2 || (periods === 2 && hWins === 2) ? "home" : aWins >= hWins + 2 || (periods === 2 && aWins === 2) ? "away" : "neutro";
      const v = event.phase === "in" ? gateMultiSportLiveSide(rawV) : rawV;
      votes.push(
        makeExec(
          "ms-quarter-period-consistency",
          "Consistência Multi-Parcial (Estabilidade)",
          "Modelo de totais",
          v,
          v === "neutro" ? 0.49 : clamp(0.58 + Math.abs(hWins - aWins) * 0.06, 0.58, 0.82),
          `Parciais ganhos em ${periods} períodos: Casa ${hWins} vs Fora ${aWins}.`
        )
      );
    } else {
      votes.push(
        makeWaiting(
          "ms-quarter-period-consistency",
          "Consistência Multi-Parcial (Estabilidade)",
          "Modelo de totais",
          "Parciais insuficientes para medir consistência."
        )
      );
    }
  } else {
    votes.push(
      makeWaiting(
        "ms-quarter-period-consistency",
        "Consistência Multi-Parcial (Estabilidade)",
        "Modelo de totais",
        "Aguarda ≥ 2 parciais oficiais."
      )
    );
  }

  // 5. Contexto avançado (+2)
  if (telemetry.comparisonsCount > 0 && projectedTotal !== null && ouLine !== null) {
    const rawV = telemetry.netHomeEdge >= 0.018 ? "home" : telemetry.netHomeEdge <= -0.018 ? "away" : "neutro";
    const v = event.phase === "in" ? gateMultiSportLiveSide(rawV) : rawV;
    votes.push(
      makeExec(
        "ms-totals-boxscore-pace-fit",
        "Encaixe de Ritmo & Eficiência Boxscore",
        "Contexto avançado",
        v,
        v === "neutro" ? 0.5 : clamp(0.55 + Math.abs(telemetry.netHomeEdge) * 3.2, 0.56, 0.82),
        `Boxscore (${telemetry.comparisonsCount} métricas, Δ ${(telemetry.netHomeEdge * 100).toFixed(1)}%) × ritmo ${projectedTotal}/${ouLine}.`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-totals-boxscore-pace-fit",
        "Encaixe de Ritmo & Eficiência Boxscore",
        "Contexto avançado",
        "Requer telemetria boxscore e linha O/U para cruzar ritmo."
      )
    );
  }

  if (summary && summary.injuries.length > 0 && projectedTotal !== null) {
    const norm = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const hOut = (summary.injuries.find((g) => norm(g.team) === norm(event.home))?.items ?? []).filter((i) =>
      /fora|out|susp|lesion/i.test(i.status)
    ).length;
    const aOut = (summary.injuries.find((g) => norm(g.team) === norm(event.away))?.items ?? []).filter((i) =>
      /fora|out|susp|lesion/i.test(i.status)
    ).length;
    const gap = aOut - hOut;
    const v = gap >= 2 ? "home" : gap <= -2 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-rotation-depth-totals-impact",
        "Impacto Clínico na Rotação & Totais",
        "Contexto avançado",
        v,
        v === "neutro" ? 0.5 : clamp(0.56 + Math.abs(gap) * 0.045, 0.56, 0.79),
        `Baixas confirmadas (Out): Casa ${hOut} vs Fora ${aOut} (projeção total ${projectedTotal}).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-rotation-depth-totals-impact",
        "Impacto Clínico na Rotação & Totais",
        "Contexto avançado",
        "Requer boletim clínico com ausências e projeção de ritmo."
      )
    );
  }

  // 6. Ritmo live & risco (+2)
  if (event.phase === "in" && liveScoreGap !== null && liveStudy !== null) {
    const rawSide = liveScoreGap >= 3 ? "home" : liveScoreGap <= -3 ? "away" : "neutro";
    const v = gateMultiSportLiveSide(rawSide);
    votes.push(
      makeExec(
        "ms-live-totals-pace-projection",
        "Projeção Live de Ritmo & Totais Restantes",
        "Ritmo live & risco",
        v,
        v === "neutro" ? 0.5 : clamp(0.58 + Math.min(Math.abs(liveScoreGap) / Math.max(1, blowoutLimit), 0.24), 0.58, 0.84),
        `Ritmo ao vivo (${liveScoreH}–${liveScoreA}): ${liveStudy.stateSummary}`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-live-totals-pace-projection",
        "Projeção Live de Ritmo & Totais Restantes",
        "Ritmo live & risco",
        "Ativa apenas com o evento em direto."
      )
    );
  }

  if (event.phase === "in" && liveScoreGap !== null && spreadCoverHomeProb !== null) {
    const preSide = spreadCoverHomeProb >= 0.55 ? "home" : spreadCoverHomeProb <= 0.45 ? "away" : "neutro";
    const liveLeader = liveScoreGap > 0 ? "home" : liveScoreGap < 0 ? "away" : "neutro";
    const aligned = preSide !== "neutro" && preSide === liveLeader && Math.abs(liveScoreGap) >= 2;
    const rawV = aligned ? preSide : Math.abs(liveScoreGap) >= Math.max(4, Math.round(blowoutLimit * 0.5)) ? liveLeader : "neutro";
    const v = gateMultiSportLiveSide(rawV);
    votes.push(
      makeExec(
        "ms-live-spread-cover-hold",
        "Sustentação ao Vivo da Cobertura de Spread",
        "Ritmo live & risco",
        v,
        v === "neutro" ? 0.5 : 0.67,
        `Marcador ${liveScoreH}–${liveScoreA} vs cobertura pré-jogo (${pctStr(spreadCoverHomeProb)} Casa).`
      )
    );
  } else {
    votes.push(
      makeWaiting(
        "ms-live-spread-cover-hold",
        "Sustentação ao Vivo da Cobertura de Spread",
        "Ritmo live & risco",
        "Ativa ao vivo quando existe linha pré-jogo de spread."
      )
    );
  }

  return votes;
}

export type MultiSportDecorrelatedConsensus = {
  weightedConsensusPct: number;
  rawHomePct: number | null;
  topSide: "home" | "away" | null;
  decisiveFamiliesCount: number;
  fractured: boolean;
  meetsThreshold70: boolean;
  totalAgents: number;
  executedAgents: number;
  homeVotes: number;
  awayVotes: number;
  neutralVotes: number;
  waitingVotes: number;
  summary: string;
};

export function decorrelateMultiSportVotes(
  votes: MultiSportAgentVote[],
  familyWeights?: Record<string, number>,
  agentWeights?: Record<string, number>
): MultiSportDecorrelatedConsensus {
  const executed = votes.filter((v) => v.status === "executed");
  const decisive = executed.filter((v) => v.vote === "home" || v.vote === "away");
  const homeVotes = decisive.filter((v) => v.vote === "home").length;
  const awayVotes = decisive.filter((v) => v.vote === "away").length;
  const neutralVotes = executed.filter((v) => v.vote === "neutro").length;
  const waitingVotes = votes.length - executed.length;

  if (!decisive.length) {
    return {
      weightedConsensusPct: 0,
      rawHomePct: null,
      topSide: null,
      decisiveFamiliesCount: 0,
      fractured: true,
      meetsThreshold70: false,
      totalAgents: votes.length,
      executedAgents: executed.length,
      homeVotes,
      awayVotes,
      neutralVotes,
      waitingVotes,
      summary: `Sem votos decisivos (${executed.length}/${votes.length} ativos).`,
    };
  }

  const familyCounts = new Map<string, number>();
  for (const v of decisive) {
    const fk = v.family.toLowerCase();
    familyCounts.set(fk, (familyCounts.get(fk) ?? 0) + 1);
  }
  const decisiveFamiliesCount = familyCounts.size;

  let homeScore = 0;
  let awayScore = 0;
  for (const v of decisive) {
    const fk = v.family.toLowerCase();
    const k = familyCounts.get(fk) ?? 1;
    const decorr = 1 / Math.sqrt(k);
    const fRel = clamp(familyWeights?.[fk] ?? 1.0, 0.5, 1.45);
    const aRel = clamp(agentWeights?.[v.id] ?? 1.0, 0.5, 1.45);
    const conv = 0.72 + 0.38 * clamp(Number.isFinite(v.confidence) ? v.confidence : 0.6, 0.35, 1.0);
    const w = decorr * fRel * aRel * conv;
    if (v.vote === "home") homeScore += w;
    else awayScore += w;
  }

  const totalW = homeScore + awayScore;
  const rawHomePct = totalW > 0 ? Number(((homeScore / totalW) * 100).toFixed(1)) : null;
  const topSide = totalW > 0 ? (homeScore >= awayScore ? "home" : "away") : null;
  const weightedConsensusPct =
    totalW > 0 ? Number(((Math.max(homeScore, awayScore) / totalW) * 100).toFixed(1)) : 0;
  const fractured = weightedConsensusPct < 57;
  const meetsThreshold70 =
    decisive.length >= 4 &&
    decisiveFamiliesCount >= 2 &&
    weightedConsensusPct >= 70 &&
    !fractured;

  return {
    weightedConsensusPct,
    rawHomePct,
    topSide,
    decisiveFamiliesCount,
    fractured,
    meetsThreshold70,
    totalAgents: votes.length,
    executedAgents: executed.length,
    homeVotes,
    awayVotes,
    neutralVotes,
    waitingVotes,
    summary: `Consenso decorrelacionado (${decisiveFamiliesCount} fam. · ${executed.length}/${votes.length} agentes): ${weightedConsensusPct.toFixed(1)}% em ${topSide === "home" ? "Casa" : "Fora"}.`,
  };
}

export type MultiSportAgentPerfStat = {
  id: string;
  name: string;
  family: string;
  resolved: number;
  hits: number;
  hitRate: number | null;
  brier: number | null;
  learnedWeight: number;
  status: "reforçado" | "normal" | "penalizado" | "em recolha";
};

export function computeMultiSportAgentWeights(
  records: MultiSportForecastRecord[],
  sport?: string
): {
  agentWeights: Record<string, number>;
  familyWeights: Record<string, number>;
  stats: MultiSportAgentPerfStat[];
} {
  const settled = records.filter(
    (r) =>
      (r.result === "home" || r.result === "away") &&
      (!sport || r.sport === sport) &&
      Array.isArray(r.agentVotesSummary) &&
      r.agentVotesSummary.length > 0
  );

  const byAgent = new Map<string, { hits: number; n: number; brierSum: number }>();
  const byFamily = new Map<string, { hits: number; n: number; brierSum: number }>();

  for (const rec of settled) {
    for (const v of rec.agentVotesSummary ?? []) {
      const hit = (v.vote === "home" && rec.result === "home") || (v.vote === "away" && rec.result === "away");
      const p = clamp(v.confidence || 0.6, 0.35, 0.95);
      const err = (p - (hit ? 1 : 0)) ** 2;

      const curA = byAgent.get(v.id) ?? { hits: 0, n: 0, brierSum: 0 };
      curA.n++;
      if (hit) curA.hits++;
      curA.brierSum += err;
      byAgent.set(v.id, curA);

      const fk = v.family.toLowerCase();
      const curF = byFamily.get(fk) ?? { hits: 0, n: 0, brierSum: 0 };
      curF.n++;
      if (hit) curF.hits++;
      curF.brierSum += err;
      byFamily.set(fk, curF);
    }
  }

  const agentWeights: Record<string, number> = {};
  const familyWeights: Record<string, number> = {};

  for (const [fk, f] of byFamily.entries()) {
    if (f.n >= 8) {
      const brier = f.brierSum / f.n;
      const w = clamp(1 + (0.24 - brier) * 1.4, 0.65, 1.35);
      familyWeights[fk] = Number(w.toFixed(3));
    }
  }

  const stats: MultiSportAgentPerfStat[] = MULTI_SPORT_AGENT_SPECS.map((spec) => {
    const rec = byAgent.get(spec.id);
    if (!rec || rec.n === 0) {
      return {
        id: spec.id,
        name: spec.name,
        family: spec.family,
        resolved: 0,
        hits: 0,
        hitRate: null,
        brier: null,
        learnedWeight: 1,
        status: "em recolha",
      };
    }
    const hitRate = rec.hits / rec.n;
    const brier = rec.brierSum / rec.n;
    let learnedWeight = 1;
    let status: MultiSportAgentPerfStat["status"] = "em recolha";
    if (rec.n >= 6) {
      learnedWeight = Number(clamp(1 + (0.24 - brier) * 1.6 + (hitRate - 0.55) * 0.4, 0.55, 1.45).toFixed(3));
      status = learnedWeight >= 1.08 ? "reforçado" : learnedWeight <= 0.92 ? "penalizado" : "normal";
    }
    agentWeights[spec.id] = learnedWeight;
    return {
      id: spec.id,
      name: spec.name,
      family: spec.family,
      resolved: rec.n,
      hits: rec.hits,
      hitRate,
      brier,
      learnedWeight,
      status,
    };
  });

  return { agentWeights, familyWeights, stats };
}

export type MultiSportPrecisionShield = {
  tier: "Máxima Precisão" | "Alta Precisão" | "Padrão" | "Retido";
  topSide: "home" | "away" | null;
  agreeingFamilies: number;
  trapVetoes: number;
  summary: string;
};

export function evaluateMultiSportPrecisionShield(params: {
  votes: MultiSportAgentVote[];
  consensus: MultiSportDecorrelatedConsensus;
  qualityGatePass: boolean;
}): MultiSportPrecisionShield {
  const { votes, consensus, qualityGatePass } = params;
  const executed = votes.filter((v) => v.status === "executed");
  const decisive = executed.filter((v) => v.vote === "home" || v.vote === "away");
  const agreeingFamiliesSet = new Set<string>();

  if (consensus.topSide) {
    for (const v of decisive) {
      if (v.vote === consensus.topSide) agreeingFamiliesSet.add(v.family);
    }
  }

  const guardIds = new Set([
    "ms-upset-resistance",
    "ms-kelly-risk-guard",
    "ms-calibration-maturity-audit",
    "ms-venue-variance-dampener",
    "ms-power-devig-alignment",
  ]);
  const trapVetoes = executed.filter(
    (v) => guardIds.has(v.id) && v.vote === "neutro" && v.confidence <= 0.48
  ).length;

  const agreeingFamilies = agreeingFamiliesSet.size;
  let tier: MultiSportPrecisionShield["tier"] = "Padrão";
  if (!consensus.topSide || consensus.fractured || trapVetoes >= 2) {
    tier = "Retido";
  } else if (
    agreeingFamilies >= 4 &&
    consensus.weightedConsensusPct >= 78 &&
    trapVetoes === 0 &&
    qualityGatePass
  ) {
    tier = "Máxima Precisão";
  } else if (agreeingFamilies >= 3 && consensus.weightedConsensusPct >= 70 && trapVetoes <= 1) {
    tier = "Alta Precisão";
  }

  return {
    tier,
    topSide: consensus.topSide,
    agreeingFamilies,
    trapVetoes,
    summary: consensus.topSide
      ? `Escudo Multidesporto ${tier}: ${agreeingFamilies} famílias (${consensus.weightedConsensusPct.toFixed(0)}%), ${trapVetoes} veto(s).`
      : "Escudo Multidesporto sem lado dominante.",
  };
}
