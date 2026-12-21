import { dixonColesTau } from "./quant-lab.ts";

/**
 * Fase 3 — Evolução contextual dos modelos de futebol.
 * Inspirado em:
 * - martineastwood/penaltyblog (Elo/Pi-rating dinâmico + Dixon-Coles τ)
 * - ML-KULeuven/socceraction (ponderação de perigo de remates/cantos quando disponíveis)
 * Combina de forma segura e conservadora: xG, forma, ausências, fadiga de calendário
 * e contexto tático sem nunca introduzir ajustes descontrolados.
 */

export type FootballEvolutionInput = {
  baseLambdaHome: number;
  baseLambdaAway: number;
  leagueAvgGoals?: number | null;
  rho?: number;
  // Força e perigo ofensivo (xG / socceraction-inspired proxy)
  homeShotsOnTargetPg?: number | null;
  awayShotsOnTargetPg?: number | null;
  homeTotalShotsPg?: number | null;
  awayTotalShotsPg?: number | null;
  homeCornersPg?: number | null;
  awayCornersPg?: number | null;
  // Forma recente (pontos em 15 possíveis nos últimos 5 jogos)
  homeFormPoints?: number | null;
  awayFormPoints?: number | null;
  // Diferença de rating Elo (home - away)
  eloDiff?: number | null;
  // Ausências / lesões de titulares (0..5)
  homeKeyAbsences?: number;
  awayKeyAbsences?: number;
  // Calendário & fadiga (horas desde o último jogo oficial)
  homeRestHours?: number | null;
  awayRestHours?: number | null;
  // Contexto tático
  isDerby?: boolean;
  isCupKnockout?: boolean;
  homeMotivation?: "high" | "normal" | "low";
  awayMotivation?: "high" | "normal" | "low";
  /** Temperature scaling aprendido no Laboratório Quantitativo (Fase 2). */
  temperature?: number;
};

export type FootballEvolutionOutput = {
  lambdaHome: number;
  lambdaAway: number;
  rho: number;
  probabilities: {
    home: number;
    draw: number;
    away: number;
    over15: number;
    over25: number;
    over35: number;
    btts: number;
  };
  modalScore: { score: string; probability: number };
  appliedMultipliers: {
    home: number;
    away: number;
  };
  factors: string[];
  uncertaintyBoost: number; // [0..0.25] para o gate de abstinência da Fase 4
};

const MAX_G = 7;

function clamp(x: number, lo: number, hi: number): number {
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : lo;
}

const LOG_F = Array.from({ length: MAX_G + 1 }, (_, n) => {
  let acc = 0;
  for (let i = 2; i <= n; i += 1) acc += Math.log(i);
  return acc;
});

function pois(k: number, lam: number): number {
  const s = clamp(lam, 0.05, 8);
  return Math.exp(k * Math.log(s) - s - LOG_F[k]);
}

function dangerIndex(
  sot?: number | null,
  shots?: number | null,
  corners?: number | null
): number | null {
  let parts = 0;
  let score = 0;
  if (typeof sot === "number" && Number.isFinite(sot) && sot >= 0) {
    score += clamp((sot - 4.2) / 6, -0.35, 0.35);
    parts += 1;
  }
  if (typeof shots === "number" && Number.isFinite(shots) && shots >= 0) {
    score += clamp((shots - 12) / 20, -0.2, 0.2);
    parts += 1;
  }
  if (typeof corners === "number" && Number.isFinite(corners) && corners >= 0) {
    score += clamp((corners - 5) / 10, -0.15, 0.15);
    parts += 1;
  }
  return parts > 0 ? score / parts : null;
}

/**
 * Calcula matriz de resultados Dixon-Coles ajustada por xG/perigo, ausências,
 * forma recente, descanso, contexto tático e temperatura de calibração.
 */
export function evaluateFootballEvolutionModel(
  input: FootballEvolutionInput
): FootballEvolutionOutput {
  const factors: string[] = [];
  let hMult = 1;
  let aMult = 1;
  let rho = clamp(input.rho ?? -0.09, -0.22, 0.05);
  let uncertaintyBoost = 0;

  // 1. Perigo de finalização / cantos (inspirado em socceraction)
  const hDanger = dangerIndex(input.homeShotsOnTargetPg, input.homeTotalShotsPg, input.homeCornersPg);
  const aDanger = dangerIndex(input.awayShotsOnTargetPg, input.awayTotalShotsPg, input.awayCornersPg);
  if (hDanger !== null) {
    const adj = clamp(hDanger * 0.25, -0.08, 0.08);
    hMult += adj;
    if (Math.abs(adj) >= 0.03) factors.push(`perigo casa ${adj >= 0 ? "+" : ""}${(adj * 100).toFixed(0)}%`);
  }
  if (aDanger !== null) {
    const adj = clamp(aDanger * 0.25, -0.08, 0.08);
    aMult += adj;
    if (Math.abs(adj) >= 0.03) factors.push(`perigo fora ${adj >= 0 ? "+" : ""}${(adj * 100).toFixed(0)}%`);
  }

  // 2. Forma recente (suavizada contra overfitting)
  if (typeof input.homeFormPoints === "number" && typeof input.awayFormPoints === "number") {
    const fDiff = clamp((input.homeFormPoints - input.awayFormPoints) / 15, -1, 1);
    const adj = fDiff * 0.07;
    hMult += adj;
    aMult -= adj;
    if (Math.abs(fDiff) >= 0.4) {
      factors.push(`momento recente ${fDiff > 0 ? "casa" : "fora"}`);
    }
  }

  // 3. Elo relativo (inspirado em penaltyblog)
  if (typeof input.eloDiff === "number" && Number.isFinite(input.eloDiff)) {
    const eAdj = clamp(input.eloDiff / 2200, -0.1, 0.1);
    hMult += eAdj;
    aMult -= eAdj;
  }

  // 4. Ausências de titulares (máx. -16% na capacidade ofensiva da equipa afetada)
  const hAbs = Math.max(0, Math.min(5, Math.round(input.homeKeyAbsences ?? 0)));
  const aAbs = Math.max(0, Math.min(5, Math.round(input.awayKeyAbsences ?? 0)));
  if (hAbs > 0) {
    hMult -= hAbs * 0.035;
    uncertaintyBoost += hAbs * 0.02;
    factors.push(`${hAbs} ausência(s) casa`);
  }
  if (aAbs > 0) {
    aMult -= aAbs * 0.035;
    uncertaintyBoost += aAbs * 0.02;
    factors.push(`${aAbs} ausência(s) fora`);
  }

  // 5. Fadiga / congestão de calendário (<72h)
  if (typeof input.homeRestHours === "number" && input.homeRestHours < 72) {
    hMult -= 0.045;
    uncertaintyBoost += 0.025;
    factors.push(`fadiga casa (${Math.round(input.homeRestHours)}h)`);
  }
  if (typeof input.awayRestHours === "number" && input.awayRestHours < 72) {
    aMult -= 0.045;
    uncertaintyBoost += 0.025;
    factors.push(`fadiga fora (${Math.round(input.awayRestHours)}h)`);
  }

  // 6. Motivação & contexto tático
  const motAdj = (m?: "high" | "normal" | "low") => (m === "high" ? 0.04 : m === "low" ? -0.05 : 0);
  const hm = motAdj(input.homeMotivation);
  const am = motAdj(input.awayMotivation);
  hMult += hm;
  aMult += am;
  if (hm !== 0 || am !== 0) factors.push("assimetria motivacional");

  if (input.isDerby) {
    rho = clamp(rho - 0.05, -0.22, 0);
    hMult *= 0.96;
    aMult *= 0.96;
    uncertaintyBoost += 0.04;
    factors.push("dérbi (reforço de empate)");
  }
  if (input.isCupKnockout) {
    rho = clamp(rho - 0.03, -0.22, 0);
    uncertaintyBoost += 0.05;
    factors.push("taça/eliminatória (maior rotação)");
  }

  // Clamp seguro nos multiplicadores totais
  hMult = clamp(hMult, 0.78, 1.24);
  aMult = clamp(aMult, 0.78, 1.24);

  const leagueCap = typeof input.leagueAvgGoals === "number" && input.leagueAvgGoals > 1 ? input.leagueAvgGoals : 2.65;
  const lambdaHome = clamp(input.baseLambdaHome * hMult, 0.25, Math.max(3.8, leagueCap * 1.45));
  const lambdaAway = clamp(input.baseLambdaAway * aMult, 0.2, Math.max(3.5, leagueCap * 1.35));

  let pH = 0;
  let pD = 0;
  let pA = 0;
  let over15 = 0;
  let over25 = 0;
  let over35 = 0;
  let btts = 0;
  let total = 0;
  let modalScore = "1-1";
  let modalProb = 0;

  for (let i = 0; i <= MAX_G; i += 1) {
    const pi = pois(i, lambdaHome);
    for (let j = 0; j <= MAX_G; j += 1) {
      const cell = pi * pois(j, lambdaAway) * dixonColesTau(i, j, lambdaHome, lambdaAway, rho);
      total += cell;
      if (i > j) pH += cell;
      else if (i === j) pD += cell;
      else pA += cell;
      if (i + j >= 2) over15 += cell;
      if (i + j >= 3) over25 += cell;
      if (i + j >= 4) over35 += cell;
      if (i > 0 && j > 0) btts += cell;
      if (cell > modalProb) {
        modalProb = cell;
        modalScore = `${i}-${j}`;
      }
    }
  }

  const norm = Math.max(1e-6, total);
  let home = pH / norm;
  let draw = pD / norm;
  let away = pA / norm;

  // Aplicar temperatura de calibração aprendida no Laboratório Quantitativo (Fase 2)
  const T = clamp(input.temperature ?? 1, 0.6, 2.2);
  if (Math.abs(T - 1) >= 0.02) {
    const lh = Math.log(clamp(home, 1e-6, 1)) / T;
    const ld = Math.log(clamp(draw, 1e-6, 1)) / T;
    const la = Math.log(clamp(away, 1e-6, 1)) / T;
    const mx = Math.max(lh, ld, la);
    const eh = Math.exp(lh - mx);
    const ed = Math.exp(ld - mx);
    const ea = Math.exp(la - mx);
    const s = eh + ed + ea;
    home = eh / s;
    draw = ed / s;
    away = ea / s;
  }

  return {
    lambdaHome: Number(lambdaHome.toFixed(3)),
    lambdaAway: Number(lambdaAway.toFixed(3)),
    rho: Number(rho.toFixed(3)),
    probabilities: {
      home: Number(home.toFixed(4)),
      draw: Number(draw.toFixed(4)),
      away: Number(away.toFixed(4)),
      over15: Number((over15 / norm).toFixed(4)),
      over25: Number((over25 / norm).toFixed(4)),
      over35: Number((over35 / norm).toFixed(4)),
      btts: Number((btts / norm).toFixed(4)),
    },
    modalScore: { score: modalScore, probability: Number((modalProb / norm).toFixed(4)) },
    appliedMultipliers: {
      home: Number(hMult.toFixed(3)),
      away: Number(aMult.toFixed(3)),
    },
    factors,
    uncertaintyBoost: Number(clamp(uncertaintyBoost, 0, 0.25).toFixed(3)),
  };
}
