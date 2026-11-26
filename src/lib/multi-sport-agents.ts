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

/** 30-agent canonical inventory: 6 core family heads + 24 conditional autonomous specialists. */
export const MULTI_SPORT_AGENT_SPECS: MultiSportAgentSpec[] = [
  // 6 Core Family Anchors (preserved in analysis.agentCouncil)
  { id: "ms-strength", name: "Rating Estrutural (Log5 & Diferencial)", family: "Força estrutural", kind: "core", description: "Combina Log5 oficial com diferencial de pontos/golos ajustado." },
  { id: "ms-standings-form", name: "Classificação, Série & Diferencial", family: "Forma e contexto", kind: "core", description: "Avalia separação de ranking, série atual e saldo líquido." },
  { id: "ms-market-spread", name: "Mercado Justo & Handicap", family: "Mercados e preços", kind: "core", description: "Compara odds de vencedor sem margem e aderência ao spread." },
  { id: "ms-totals-pace", name: "Ritmo & Projeção Total", family: "Modelo de totais", kind: "core", description: "Contrasta projeção ofensiva/defensiva com a linha Mais/Menos." },
  { id: "ms-line-injuries", name: "Predictor ESPN, Linha & Baixas", family: "Contexto avançado", kind: "core", description: "Integra BPI/FPI, boletim clínico e movimento de abertura→fecho." },
  { id: "ms-live-clutch", name: "Leitura Tática & Parciais", family: "Ritmo live & risco", kind: "core", description: "Recalibra probabilidade ao vivo com marcador, parciais e tempo." },

  // 24 Specialized Autonomous Agents across 6 independent families
  // 1. Força estrutural (+4)
  { id: "ms-pythagorean", name: "Expectativa Pitagórica da Modalidade", family: "Força estrutural", kind: "specialized", description: "Aplica expoente Pitagórico específico (NBA 13.9, NHL 2.15, MLB 1.83, NFL 2.37)." },
  { id: "ms-home-court", name: "Fator Casa / Pista Específico", family: "Força estrutural", kind: "specialized", description: "Quantifica vantagem de anfitrião ajustada à variância da modalidade." },
  { id: "ms-margin-power", name: "Potência de Margem Esperada", family: "Força estrutural", kind: "specialized", description: "Mede separação líquida esperada de pontos/golos por posse ou jogo." },
  { id: "ms-sample-reliability", name: "Robustez de Amostra (Jogos)", family: "Força estrutural", kind: "specialized", description: "Audita estabilidade estatística do registo V-D consoante jogos disputados." },

  // 2. Forma e contexto (+4)
  { id: "ms-streak-momentum", name: "Inércia de Série (Vitórias/Derrotas)", family: "Forma e contexto", kind: "specialized", description: "Deteta assimetria de sequências recentes (ex. W5 vs L3)." },
  { id: "ms-seed-gap", name: "Assimetria de Ranking / Seed Oficial", family: "Forma e contexto", kind: "specialized", description: "Avalia fosso competitivo entre classificações de conferência ou ranking." },
  { id: "ms-offense-defense-fit", name: "Encaixe Ataque Casa vs Defesa Fora", family: "Forma e contexto", kind: "specialized", description: "Cruza média ofensiva própria contra média defensiva consentida pelo rival." },
  { id: "ms-upset-resistance", name: "Resistência a Zebra & Solidez", family: "Forma e contexto", kind: "specialized", description: "Mede consistência de favoritos claros para evitar desvios em ligas voláteis." },

  // 3. Mercados e preços (+4)
  { id: "ms-vig-audit", name: "Auditoria de Margem (Overround)", family: "Mercados e preços", kind: "specialized", description: "Verifica eficiência de preço do operador antes de qualquer sinal de valor." },
  { id: "ms-ml-steam", name: "Steam Moneyline (Abertura → Fecho)", family: "Mercados e preços", kind: "specialized", description: "Rastreia fluxo de capital inteligente entre abertura e fecho sem margem." },
  { id: "ms-spread-cover-fit", name: "Cobertura de Handicap vs Margem", family: "Mercados e preços", kind: "specialized", description: "Testa probabilidade logística de cobrir a linha de spread publicada." },
  { id: "ms-value-edge-radar", name: "Radar de Assimetria (Modelo vs Justa)", family: "Mercados e preços", kind: "specialized", description: "Deteta desvio relevante entre probabilidade composta e linha de mercado." },

  // 4. Modelo de totais (+4)
  { id: "ms-pace-projection", name: "Projeção de Ritmo Total", family: "Modelo de totais", kind: "specialized", description: "Estima pontuação total combinada e desvio-padrão da modalidade." },
  { id: "ms-totals-steam", name: "Steam na Linha de Totais (O/U)", family: "Modelo de totais", kind: "specialized", description: "Monitoriza deslocação da linha Mais/Menos face à abertura." },
  { id: "ms-team-totals-split", name: "Cisão Ofensiva (Totais por Equipa)", family: "Modelo de totais", kind: "specialized", description: "Decompõe projeção individual Casa vs Fora para medir domínio." },
  { id: "ms-period-scoring", name: "Dinâmica de Parciais / Sets Markov", family: "Modelo de totais", kind: "specialized", description: "Analisa cadência por quartos/períodos ou cadeia Markov de sets no ténis." },

  // 5. Contexto avançado (+4)
  { id: "ms-espn-predictor", name: "Alinhamento Predictor (BPI / FPI)", family: "Contexto avançado", kind: "specialized", description: "Valida convergência entre modelo próprio e projeção oficial ESPN." },
  { id: "ms-injury-impact", name: "Severidade Clínica Ponderada", family: "Contexto avançado", kind: "specialized", description: "Pondera ausências confirmadas vs jogadores questionáveis ou dia a dia." },
  { id: "ms-season-series", name: "Histórico de Confronto na Época", family: "Contexto avançado", kind: "specialized", description: "Incorpora vantagem psicológica e encaixe da série sazonal." },
  { id: "ms-telemetry-eff", name: "Eficiência Boxscore / Telemetria", family: "Contexto avançado", kind: "specialized", description: "Compara FG%, Triplos, Ressaltos, Perdas, Remates ou Jardas." },

  // 6. Ritmo live & risco (+4)
  { id: "ms-live-momentum", name: "Inércia do Parcial Recente", family: "Ritmo live & risco", kind: "specialized", description: "Mede aceleração de marcador no último quarto/período face ao início." },
  { id: "ms-live-boxscore-edge", name: "Domínio Estatístico ao Vivo", family: "Ritmo live & risco", kind: "specialized", description: "Deteta superioridade real em lançamentos, remates ou posse eficiente." },
  { id: "ms-live-late-physics", name: "Física de Reta Final", family: "Ritmo live & risco", kind: "specialized", description: "Modela baliza aberta (NHL), faltas táticas (NBA) e tie-breaks (Ténis)." },
  { id: "ms-kelly-risk-guard", name: "Controlo de Variância & Gate Qualidade", family: "Ritmo live & risco", kind: "specialized", description: "Aplica gate por modalidade, risco de cauda e disciplina fracional Kelly." },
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
    const baseSide = modelProbHome !== null && modelProbHome < 0.43 ? "neutro" : "home";
    votes.push(
      makeExec(
        "ms-home-court",
        "Fator Casa / Pista Específico",
        "Força estrutural",
        baseSide,
        baseSide === "home" ? 0.56 : 0.5,
        `Fator anfitrião aplicado (+${bonusPct.toFixed(1)}% estrutural) para ${event.home}.`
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
    const favSide = modelProbHome !== null ? (modelProbHome >= 0.55 ? "home" : modelProbHome <= 0.45 ? "away" : "neutro") : "neutro";
    const v = minG >= 14 ? favSide : "neutro";
    votes.push(
      makeExec(
        "ms-sample-reliability",
        "Robustez de Amostra (Jogos)",
        "Força estrutural",
        v,
        minG >= 20 ? 0.68 : minG >= 12 ? 0.58 : 0.48,
        `Amostra oficial: ${hGames}j Casa vs ${aGames}j Fora (${minG >= 18 ? "amostra sólida" : "amostra intermédia"}).`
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
    const fav =
      healthy && fairHomeVal !== null && fairHomeVal >= 0.57
        ? "home"
        : healthy && fairAwayVal !== null && fairAwayVal >= 0.57
          ? "away"
          : "neutro";
    votes.push(
      makeExec(
        "ms-vig-audit",
        "Auditoria de Margem (Overround)",
        "Mercados e preços",
        fav,
        healthy ? 0.61 : 0.45,
        `Margem implícita da casa: +${vigPct.toFixed(1)}% (${healthy ? "liquidez saudável" : "margem elevada"}).`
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
  if (event.phase === "in" && event.linescores && event.linescores.home.length >= 2) {
    const hArr = event.linescores.home.map((x) => Number(x)).filter(Number.isFinite);
    const aArr = event.linescores.away.map((x) => Number(x)).filter(Number.isFinite);
    const n = Math.min(hArr.length, aArr.length);
    const lastDelta = n >= 1 ? hArr[n - 1] - aArr[n - 1] : 0;
    const prevDelta = n >= 2 ? hArr[n - 2] - aArr[n - 2] : 0;
    const accel = lastDelta - prevDelta;
    const v = lastDelta >= 3 || accel >= 4 ? "home" : lastDelta <= -3 || accel <= -4 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-live-momentum",
        "Inércia do Parcial Recente",
        "Ritmo live & risco",
        v,
        0.55 + clamp(Math.abs(lastDelta) * 0.025, 0, 0.25),
        `Parcial ${n}: ${hArr[n - 1]}–${aArr[n - 1]} (variação ${accel >= 0 ? "+" : ""}${accel} vs período anterior).`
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
    const v = telemetry.netHomeEdge >= 0.015 ? "home" : telemetry.netHomeEdge <= -0.015 ? "away" : "neutro";
    votes.push(
      makeExec(
        "ms-live-boxscore-edge",
        "Domínio Estatístico ao Vivo",
        "Ritmo live & risco",
        v,
        0.55 + clamp(Math.abs(telemetry.netHomeEdge) * 3.8, 0, 0.28),
        telemetry.topNotes.length > 0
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
