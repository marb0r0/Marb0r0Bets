/**
 * Evolução dos agentes — calibração, holdout, CLV, line movement, correlação,
 * lineups, forma ajustada, mercados secundários, supervisor TVD, info score, Brier rolling.
 */

import {
  adaptiveModelMarketBlend,
  normalizeTriple,
  totalVariation,
  type ProbabilityTriple,
  type BlendResult,
} from "./agent-quality.ts";
import { loadTipJournal, type TipJournalEntry } from "./tip-journal.ts";
import { loadFamilyStats, type FamilyStat } from "./agent-family-stats.ts";
import { reliabilityFromScore } from "./agent-quality.ts";

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);

// ─── 1. Holdout temporal por família ─────────────────────────────────────────

export const HOLDOUT_META_KEY = "marb0ro-bets:family-holdout-meta:v1";

/** Usa só settles com capturedAt > cutoff para pesos (evita overfit). */
export function buildHoldoutFamilyReliability(
  storage: SimpleStorage,
  {
    holdoutDays = 14,
    now = Date.now(),
  }: { holdoutDays?: number; now?: number } = {}
): Record<string, number> {
  const cutoff = now - holdoutDays * 86400_000;
  const journal = loadTipJournal(storage);
  const byFam: Record<string, { n: number; hits: number; brier: number }> = {};

  for (const tip of journal) {
    if (tip.outcome !== "won" && tip.outcome !== "lost") continue;
    const t = Date.parse(tip.capturedAt);
    if (!Number.isFinite(t) || t > cutoff) continue; // só passado relativamente ao cutoff = treino
    // Holdout puro: pesos calculados em tips antigas; avaliação futura usa este mapa
    const fams = tip.agentFamilies?.length ? tip.agentFamilies : ["geral"];
    const y = tip.outcome === "won" ? 1 : 0;
    const p = clamp01(tip.probability);
    for (const f of fams) {
      const k = f.toLowerCase();
      const prev = byFam[k] ?? { n: 0, hits: 0, brier: 0 };
      prev.n += 1;
      prev.hits += y;
      prev.brier += (p - y) ** 2;
      byFam[k] = prev;
    }
  }

  const map: Record<string, number> = {};
  for (const [fam, s] of Object.entries(byFam)) {
    map[fam] = reliabilityFromScore({
      observations: s.n,
      accuracy: s.n ? s.hits / s.n : null,
      brier: s.n ? s.brier / s.n : null,
    });
  }
  try {
    storage.setItem(
      HOLDOUT_META_KEY,
      JSON.stringify({ cutoff: new Date(cutoff).toISOString(), families: Object.keys(map).length })
    );
  } catch {
    /* storage */
  }
  return map;
}

// ─── 2. Calibração tipo Platt por liga×mercado ────────────────────────────────

export const CALIBRATION_KEY = "marb0ro-bets:league-market-calibration:v1";

export type CalibrationBin = {
  n: number;
  sumP: number;
  sumY: number;
};

export type LeagueMarketCalibration = {
  /** chave league|market */
  [key: string]: {
    bins: CalibrationBin[]; // 10 bins 0-0.1 ... 0.9-1
    updatedAt: string;
  };
};

function binIndex(p: number): number {
  return Math.min(9, Math.max(0, Math.floor(clamp01(p) * 10)));
}

export function loadCalibration(storage: SimpleStorage): LeagueMarketCalibration {
  try {
    const p = JSON.parse(storage.getItem(CALIBRATION_KEY) ?? "{}");
    return p && typeof p === "object" ? p : {};
  } catch {
    return {};
  }
}

export function updateCalibrationFromJournal(storage: SimpleStorage): LeagueMarketCalibration {
  const journal = loadTipJournal(storage);
  const cal: LeagueMarketCalibration = {};
  for (const tip of journal) {
    if (tip.outcome !== "won" && tip.outcome !== "lost") continue;
    const key = `${tip.league}|${tip.market}`;
    if (!cal[key]) {
      cal[key] = {
        bins: Array.from({ length: 10 }, () => ({ n: 0, sumP: 0, sumY: 0 })),
        updatedAt: new Date().toISOString(),
      };
    }
    const bi = binIndex(tip.probability);
    const b = cal[key].bins[bi];
    b.n += 1;
    b.sumP += tip.probability;
    b.sumY += tip.outcome === "won" ? 1 : 0;
    cal[key].updatedAt = new Date().toISOString();
  }
  storage.setItem(CALIBRATION_KEY, JSON.stringify(cal));
  return cal;
}

/** Mapeia prob modelo → prob calibrada (média empírica do bin; fallback identidade). */
export function calibrateProbability(
  storage: SimpleStorage,
  league: string,
  market: string,
  rawProb: number
): { probability: number; note: string } {
  const cal = loadCalibration(storage);
  const key = `${league}|${market}`;
  const entry = cal[key];
  if (!entry) return { probability: clamp01(rawProb), note: "Sem calibração liga×mercado." };
  const bi = binIndex(rawProb);
  const b = entry.bins[bi];
  if (b.n < 8) {
    // suavizar com vizinhos
    let n = b.n;
    let y = b.sumY;
    if (bi > 0) {
      n += entry.bins[bi - 1].n;
      y += entry.bins[bi - 1].sumY;
    }
    if (bi < 9) {
      n += entry.bins[bi + 1].n;
      y += entry.bins[bi + 1].sumY;
    }
    if (n < 8) return { probability: clamp01(rawProb), note: `Calibração frágil (n=${n}).` };
    const emp = y / n;
    const blended = 0.55 * clamp01(rawProb) + 0.45 * emp;
    return { probability: blended, note: `Calibrado (suave) liga×mercado n=${n}.` };
  }
  const emp = b.sumY / b.n;
  const blended = 0.4 * clamp01(rawProb) + 0.6 * emp;
  return { probability: blended, note: `Calibrado liga×mercado n=${b.n}.` };
}

// ─── 3. Blend modelo↔mercado por CLV histórico da liga ───────────────────────

export function leagueClvBias(storage: SimpleStorage, league: string): number {
  const journal = loadTipJournal(storage);
  const rows = journal.filter(
    (t) => t.league === league && t.clv !== undefined && Number.isFinite(t.clv)
  );
  if (rows.length < 5) return 0;
  return rows.reduce((s, t) => s + (t.clv as number), 0) / rows.length;
}

/** Se CLV da liga é negativo, reduz peso do modelo. */
export function clvAwareModelMarketBlend(
  model: ProbabilityTriple,
  market: ProbabilityTriple | null,
  storage: SimpleStorage | null,
  league: string,
  historicalMatches = 0
): BlendResult {
  const base = adaptiveModelMarketBlend(model, market, { historicalMatches });
  if (!storage || !market) return base;
  const clv = leagueClvBias(storage, league);
  // clv < 0 → modelo a perder para o mercado → cortar modelWeight
  let modelW = base.modelWeight;
  if (clv < -0.02) modelW *= 0.7;
  else if (clv < 0) modelW *= 0.85;
  else if (clv > 0.03) modelW = Math.min(0.75, modelW + 0.06);
  modelW = Math.max(0.18, Math.min(0.75, modelW));
  const marketW = 1 - modelW;
  const m = normalizeTriple(model);
  const mk = normalizeTriple(market);
  return {
    blended: normalizeTriple({
      home: modelW * m.home + marketW * mk.home,
      draw: modelW * m.draw + marketW * mk.draw,
      away: modelW * m.away + marketW * mk.away,
    }),
    modelWeight: modelW,
    marketWeight: marketW,
    tvd: base.tvd,
    note: `${base.note} CLV liga ${(clv * 100).toFixed(1)}% → modelo ${(modelW * 100).toFixed(0)}%.`,
  };
}

// ─── 4. Agente closing line / line movement ──────────────────────────────────

export type LineAgentSignal = {
  vote: "1" | "X" | "2" | "neutro";
  confidence: number;
  steamSupport: boolean;
  steamAgainst: boolean;
  movePct: number;
  reason: string;
};

export function lineMovementAgent(input: {
  market: "1" | "X" | "2";
  openOdds: number | null;
  closeOdds: number | null;
}): LineAgentSignal {
  const { market, openOdds, closeOdds } = input;
  if (!openOdds || !closeOdds || openOdds <= 1 || closeOdds <= 1) {
    return {
      vote: "neutro",
      confidence: 0.3,
      steamSupport: false,
      steamAgainst: false,
      movePct: 0,
      reason: "Sem linha aberta/fecho.",
    };
  }
  // Odd a descer = dinheiro a favor da seleção
  const movePct = (openOdds - closeOdds) / openOdds;
  if (movePct >= 0.04) {
    return {
      vote: market,
      confidence: Math.min(0.85, 0.55 + movePct),
      steamSupport: true,
      steamAgainst: false,
      movePct,
      reason: `Steam a favor: odd ${openOdds.toFixed(2)}→${closeOdds.toFixed(2)} (${(movePct * 100).toFixed(1)}%).`,
    };
  }
  if (movePct <= -0.04) {
    return {
      vote: "neutro",
      confidence: 0.4,
      steamSupport: false,
      steamAgainst: true,
      movePct,
      reason: `Steam contra: odd ${openOdds.toFixed(2)}→${closeOdds.toFixed(2)}.`,
    };
  }
  return {
    vote: "neutro",
    confidence: 0.45,
    steamSupport: false,
    steamAgainst: false,
    movePct,
    reason: "Linha estável.",
  };
}

// ─── 5. Correlação de tips no mesmo dia ───────────────────────────────────────

export function filterCorrelatedCandidates<T extends {
  matchId: string;
  league: string;
  kickoff: string;
  grade: string;
  expectedValue: number;
}>(candidates: T[], maxPerCluster = 1): T[] {
  const sorted = [...candidates].sort((a, b) => b.expectedValue - a.expectedValue);
  const out: T[] = [];
  const leagueCount = new Map<string, number>();
  const hourBuckets = new Map<string, number>();

  for (const c of sorted) {
    const day = c.kickoff.slice(0, 10);
    const hour = new Date(c.kickoff).getUTCHours();
    const bucket = `${day}|${Math.floor(hour / 3)}`; // janelas de 3h
    const lc = leagueCount.get(c.league) ?? 0;
    const hc = hourBuckets.get(bucket) ?? 0;
    if (lc >= maxPerCluster) continue;
    if (hc >= 2) continue; // no máximo 2 tips na mesma janela 3h
    leagueCount.set(c.league, lc + 1);
    hourBuckets.set(bucket, hc + 1);
    out.push(c);
  }
  return out;
}

// ─── 6. Lineups / lesões — prior Bayesiano suave ─────────────────────────────

export function injuryLineupPrior(input: {
  homeInjuries: number;
  awayInjuries: number;
  homeRoster: number;
  awayRoster: number;
  probs: ProbabilityTriple;
}): { adjusted: ProbabilityTriple; note: string; material: boolean } {
  const { homeInjuries, awayInjuries, homeRoster, awayRoster, probs } = input;
  // Só material se diferença de lesões ≥ 2 ou roster muito incompleto
  const homeMissing = homeRoster > 0 && homeRoster < 14;
  const awayMissing = awayRoster > 0 && awayRoster < 14;
  const injDiff = awayInjuries - homeInjuries; // positivo = mais lesões no fora → favorece casa
  const material =
    Math.abs(injDiff) >= 2 || homeMissing || awayMissing || homeInjuries >= 3 || awayInjuries >= 3;

  if (!material) {
    return { adjusted: probs, note: "Lineup/lesões sem impacto material.", material: false };
  }

  // Shift Bayesiano suave (±3pp máx no lado favorecido)
  let shift = 0;
  if (Math.abs(injDiff) >= 2) shift += 0.012 * Math.sign(injDiff) * Math.min(3, Math.abs(injDiff));
  if (homeMissing) shift -= 0.02;
  if (awayMissing) shift += 0.02;
  shift = Math.max(-0.03, Math.min(0.03, shift));

  const home = clamp01(probs.home + shift);
  const away = clamp01(probs.away - shift);
  const draw = clamp01(1 - home - away);
  return {
    adjusted: normalizeTriple({ home, draw, away }),
    note: `Prior lesões/lineup shift ${(shift * 100).toFixed(1)}pp (hInj=${homeInjuries} aInj=${awayInjuries}).`,
    material: true,
  };
}

// ─── 7. Forma ajustada ao adversário ─────────────────────────────────────────

export function opponentAdjustedForm(input: {
  homeFormPpg: number | null;
  awayFormPpg: number | null;
  homeRank: number | null;
  awayRank: number | null;
  homePoints: number | null;
  awayPoints: number | null;
}): { homeStrength: number; awayStrength: number; note: string } {
  const formH = input.homeFormPpg ?? 1.2;
  const formA = input.awayFormPpg ?? 1.2;
  // Rank: menor é melhor; converter em score 0-1
  const rankScore = (r: number | null) =>
    r === null || r <= 0 ? 0.5 : clamp01(1 - (r - 1) / 20);
  const ptsScore = (p: number | null) =>
    p === null ? 0.5 : clamp01(p / 60);

  const homeStrength =
    0.45 * clamp01(formH / 3) +
    0.3 * rankScore(input.homeRank) +
    0.25 * ptsScore(input.homePoints);
  const awayStrength =
    0.45 * clamp01(formA / 3) +
    0.3 * rankScore(input.awayRank) +
    0.25 * ptsScore(input.awayPoints);

  return {
    homeStrength,
    awayStrength,
    note: `Forma adj. casa ${(homeStrength * 100).toFixed(0)} / fora ${(awayStrength * 100).toFixed(0)}.`,
  };
}

// ─── 8. Mercados secundários só como feature ─────────────────────────────────

export function secondaryMarketFeatures(markets: Array<{ name: string; probability: number }>): {
  over25: number | null;
  btts: number | null;
  homeOver15: number | null;
  note: string;
  /** ajuste sugerido à prob 1X2 (não emite tip O/U) */
  homeBump: number;
  awayBump: number;
} {
  const get = (n: string) => markets.find((m) => m.name === n)?.probability ?? null;
  const over25 = get("Over 2,5");
  const btts = get("BTTS — Sim");
  const homeOver15 = get("Casa over 1,5");
  let homeBump = 0;
  let awayBump = 0;
  // Jogo aberto (over alto) + BTTS → ligeiro corte em favoritos extremos
  if (over25 !== null && over25 > 0.58 && btts !== null && btts > 0.55) {
    homeBump -= 0.01;
    awayBump -= 0.01;
  }
  if (homeOver15 !== null && homeOver15 > 0.6) homeBump += 0.015;
  return {
    over25,
    btts,
    homeOver15,
    homeBump,
    awayBump,
    note: "Secundários só como feature 1X2 (sem tip O/U/BTTS).",
  };
}

// ─── 9. Supervisor veto por TVD ───────────────────────────────────────────────

export type SupervisorDecision = {
  decision: "abster" | "observar" | "acompanhar";
  reasons: string[];
  tvd: number | null;
};

export function supervisorTvdVeto(input: {
  model: ProbabilityTriple;
  market: ProbabilityTriple | null;
  historicalMatches: number;
  consensusPct: number | null;
  steamAgainst?: boolean;
}): SupervisorDecision {
  const reasons: string[] = [];
  if (!input.market) {
    return { decision: "observar", reasons: ["Sem mercado justo."], tvd: null };
  }
  const tvd = totalVariation(normalizeTriple(input.model), normalizeTriple(input.market));
  if (tvd >= 0.22 && input.historicalMatches < 20) {
    reasons.push(`TVD ${(tvd * 100).toFixed(1)}% com amostra <20 — abster.`);
    return { decision: "abster", reasons, tvd };
  }
  if (tvd >= 0.18 && input.historicalMatches < 12) {
    reasons.push(`TVD alta + amostra curta — abster.`);
    return { decision: "abster", reasons, tvd };
  }
  if (input.steamAgainst) {
    reasons.push("Steam contra a seleção — observar.");
    return { decision: "observar", reasons, tvd };
  }
  if (input.consensusPct !== null && input.consensusPct < 0.5) {
    reasons.push("Consenso <50% — observar.");
    return { decision: "observar", reasons, tvd };
  }
  if (tvd >= 0.15) reasons.push(`TVD ${(tvd * 100).toFixed(1)}% — cautela.`);
  return { decision: "acompanhar", reasons, tvd };
}

// ─── 10. Score de informação nova ────────────────────────────────────────────

export function newInformationScore(input: {
  lineMovePct: number;
  injuryMaterial: boolean;
  contextFreshMinutes: number | null;
  oddsStatic: boolean;
}): { score: number; boostConfidence: boolean; note: string } {
  let score = 0;
  if (Math.abs(input.lineMovePct) >= 0.04) score += 0.35;
  if (input.injuryMaterial) score += 0.25;
  if (input.contextFreshMinutes !== null && input.contextFreshMinutes < 90) score += 0.2;
  // informação nova + odd ainda estática = edge potencial
  if (input.injuryMaterial && input.oddsStatic) score += 0.25;
  score = clamp01(score);
  return {
    score,
    boostConfidence: score >= 0.45,
    note:
      score >= 0.45
        ? `Info nova score ${(score * 100).toFixed(0)} — confiança elevada.`
        : `Info nova fraca (${(score * 100).toFixed(0)}).`,
  };
}

// ─── 12. Brier rolling 30/90 por família ──────────────────────────────────────

export type RollingBrierRow = {
  family: string;
  n30: number;
  brier30: number | null;
  hit30: number | null;
  n90: number;
  brier90: number | null;
  hit90: number | null;
  reliability: number;
};

export function computeRollingBrierByFamily(
  storage: SimpleStorage,
  now = Date.now()
): RollingBrierRow[] {
  const journal = loadTipJournal(storage);
  const ms30 = 30 * 86400_000;
  const ms90 = 90 * 86400_000;

  type Acc = { n: number; brier: number; hits: number };
  const map30 = new Map<string, Acc>();
  const map90 = new Map<string, Acc>();

  const add = (m: Map<string, Acc>, fam: string, tip: TipJournalEntry) => {
    const y = tip.outcome === "won" ? 1 : 0;
    const p = clamp01(tip.probability);
    const prev = m.get(fam) ?? { n: 0, brier: 0, hits: 0 };
    prev.n += 1;
    prev.brier += (p - y) ** 2;
    prev.hits += y;
    m.set(fam, prev);
  };

  for (const tip of journal) {
    if (tip.outcome !== "won" && tip.outcome !== "lost") continue;
    const t = Date.parse(tip.capturedAt);
    if (!Number.isFinite(t)) continue;
    const age = now - t;
    const fams = tip.agentFamilies?.length ? tip.agentFamilies : ["geral"];
    for (const f of fams) {
      const k = f.toLowerCase();
      if (age <= ms90) add(map90, k, tip);
      if (age <= ms30) add(map30, k, tip);
    }
  }

  const families = new Set([...map30.keys(), ...map90.keys()]);
  const rows: RollingBrierRow[] = [];
  for (const family of families) {
    const a30 = map30.get(family);
    const a90 = map90.get(family);
    const brier90 = a90 && a90.n ? a90.brier / a90.n : null;
    const hit90 = a90 && a90.n ? a90.hits / a90.n : null;
    rows.push({
      family,
      n30: a30?.n ?? 0,
      brier30: a30 && a30.n ? a30.brier / a30.n : null,
      hit30: a30 && a30.n ? a30.hits / a30.n : null,
      n90: a90?.n ?? 0,
      brier90,
      hit90,
      reliability: reliabilityFromScore({
        observations: a90?.n ?? 0,
        accuracy: hit90,
        brier: brier90,
      }),
    });
  }
  return rows.sort((a, b) => (a.brier90 ?? 9) - (b.brier90 ?? 9));
}

// ─── Pipeline helper: enriquecer candidato ───────────────────────────────────

export type EvolutionEnrichment = {
  calibratedProbability: number;
  calibrationNote: string;
  supervisor: SupervisorDecision;
  lineSignal: LineAgentSignal;
  infoScore: number;
  stakeFactor: number;
  reasons: string[];
  cautions: string[];
};

export function enrichCandidateWithEvolution(
  storage: SimpleStorage,
  input: {
    league: string;
    market: "1" | "X" | "2";
    probability: number;
    model: ProbabilityTriple;
    marketFair: ProbabilityTriple | null;
    historicalMatches: number;
    consensusPct: number | null;
    openOdds: number | null;
    closeOdds: number | null;
  }
): EvolutionEnrichment {
  const reasons: string[] = [];
  const cautions: string[] = [];

  const cal = calibrateProbability(storage, input.league, input.market, input.probability);
  reasons.push(cal.note);

  const line = lineMovementAgent({
    market: input.market,
    openOdds: input.openOdds,
    closeOdds: input.closeOdds,
  });
  if (line.steamSupport) reasons.push(line.reason);
  if (line.steamAgainst) cautions.push(line.reason);

  const supervisor = supervisorTvdVeto({
    model: input.model,
    market: input.marketFair,
    historicalMatches: input.historicalMatches,
    consensusPct: input.consensusPct,
    steamAgainst: line.steamAgainst,
  });
  cautions.push(...supervisor.reasons);

  const info = newInformationScore({
    lineMovePct: line.movePct,
    injuryMaterial: false,
    contextFreshMinutes: null,
    oddsStatic: Math.abs(line.movePct) < 0.015,
  });

  let stakeFactor = 1;
  if (supervisor.decision === "abster") stakeFactor = 0;
  else if (supervisor.decision === "observar") stakeFactor = 0.5;
  if (line.steamAgainst) stakeFactor *= 0.5;
  if (line.steamSupport) stakeFactor = Math.min(1.15, stakeFactor * 1.1);
  if (info.boostConfidence) stakeFactor = Math.min(1.2, stakeFactor * 1.05);

  return {
    calibratedProbability: cal.probability,
    calibrationNote: cal.note,
    supervisor,
    lineSignal: line,
    infoScore: info.score,
    stakeFactor: Math.max(0, Math.min(1.2, stakeFactor)),
    reasons,
    cautions,
  };
}
