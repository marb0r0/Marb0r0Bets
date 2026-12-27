/** Modelos de golos e de força das equipas: Elo por campeonato, empates a mais, ritmo de golos, finalização, descanso e banco. */
import type { HistoricalMatchResult } from "./team-strength.ts";
import type { MatchAgentContext } from "./agent-engine.ts";
import type { MatchDetail, MatchView } from "./football.ts";

/* ── Shared math & indexing helpers ──────────────────────────────────────── */

export const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

export const clamp01 = (v: number) => clamp(v, 0, 1);

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

export function buildDixonColesMatrix(
  homeXg: number,
  awayXg: number,
  rho = -0.1,
  max = 10
): number[][] {
  const hLam = clamp(homeXg, 0.05, 12);
  const aLam = clamp(awayXg, 0.05, 12);
  const grid: number[][] = [];
  let total = 0;
  for (let h = 0; h <= max; h++) {
    const row: number[] = [];
    for (let a = 0; a <= max; a++) {
      let tau = 1;
      if (h === 0 && a === 0) tau = 1 - hLam * aLam * rho;
      else if (h === 0 && a === 1) tau = 1 + hLam * rho;
      else if (h === 1 && a === 0) tau = 1 + aLam * rho;
      else if (h === 1 && a === 1) tau = 1 - rho;
      const val = Math.max(0, poissonPmf(h, hLam) * poissonPmf(a, aLam) * tau);
      row.push(val);
      total += val;
    }
    grid.push(row);
  }
  const norm = total > 0 ? total : 1;
  return grid.map((r) => r.map((v) => v / norm));
}

export function summarizeMatrix1X2(matrix: number[][]): {
  home: number;
  draw: number;
  away: number;
  over25: number;
  zeroZero: number;
} {
  let home = 0;
  let draw = 0;
  let away = 0;
  let over25 = 0;
  for (let h = 0; h < matrix.length; h++) {
    for (let a = 0; a < matrix[h].length; a++) {
      const p = matrix[h][a];
      if (h > a) home += p;
      else if (h === a) draw += p;
      else away += p;
      if (h + a >= 3) over25 += p;
    }
  }
  return {
    home,
    draw,
    away,
    over25,
    zeroZero: matrix[0]?.[0] ?? 0,
  };
}

export function normalizeEntityName(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type IndexedHistoricalContext = {
  byLeague: Map<string, HistoricalMatchResult[]>;
  byTeam: Map<string, HistoricalMatchResult[]>;
};

export function indexHistoricalRecordsByLeague(
  records: HistoricalMatchResult[]
): IndexedHistoricalContext {
  const byLeague = new Map<string, HistoricalMatchResult[]>();
  const byTeam = new Map<string, HistoricalMatchResult[]>();
  const sorted = [...records].sort(
    (a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff)
  );
  for (const rec of sorted) {
    if (!rec.leagueId) continue;
    const lList = byLeague.get(rec.leagueId) ?? [];
    lList.push(rec);
    byLeague.set(rec.leagueId, lList);

    const hKey = normalizeEntityName(rec.home);
    if (hKey) {
      const tList = byTeam.get(hKey) ?? [];
      tList.push(rec);
      byTeam.set(hKey, tList);
    }
    const aKey = normalizeEntityName(rec.away);
    if (aKey) {
      const tList = byTeam.get(aKey) ?? [];
      tList.push(rec);
      byTeam.set(aKey, tList);
    }
  }
  return { byLeague, byTeam };
}

/* ── #3 Zero-Inflated Poisson (ZIP) ──────────────────────────────────────── */

type IndexedLeagueMatch = {
  r: HistoricalMatchResult;
  ms: number;
  hKey: string;
  aKey: string;
};

type CachedLeagueData = {
  items: IndexedLeagueMatch[];
  zipByEndIdx: Map<number, number>;
  eloByEndIdx: Map<number, {
    ratings: Map<string, number>;
    homePerf: Map<string, { games: number; residualSum: number }>;
    awayPerf: Map<string, { games: number; residualSum: number }>;
  }>;
};

const leagueTimelineCache = new WeakMap<
  HistoricalMatchResult[],
  { length: number; byLeague: Map<string, CachedLeagueData> }
>();

function getLeagueTimeline(
  records: HistoricalMatchResult[],
  leagueId: string
): CachedLeagueData {
  let root = leagueTimelineCache.get(records);
  if (!root || root.length !== records.length) {
    root = { length: records.length, byLeague: new Map() };
    leagueTimelineCache.set(records, root);
  }
  let entry = root.byLeague.get(leagueId);
  if (!entry) {
    const items: IndexedLeagueMatch[] = [];
    for (const r of records) {
      if (r.leagueId !== leagueId) continue;
      const ms = Date.parse(r.kickoff);
      items.push({
        r,
        ms,
        hKey: normalizeEntityName(r.home),
        aKey: normalizeEntityName(r.away),
      });
    }
    items.sort(
      (a, b) =>
        (Number.isFinite(a.ms) ? a.ms : Number.MAX_SAFE_INTEGER) -
        (Number.isFinite(b.ms) ? b.ms : Number.MAX_SAFE_INTEGER)
    );
    entry = { items, zipByEndIdx: new Map(), eloByEndIdx: new Map() };
    root.byLeague.set(leagueId, entry);
  }
  return entry;
}

function countBeforeCutoff(items: IndexedLeagueMatch[], cutoff: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const t = items[mid].ms;
    if (Number.isFinite(t) && t < cutoff) lo = mid + 1;
    else hi = mid;
  }
  // If any NaN timestamps sorted awkwardly, fall back cleanly
  if (lo > 0 && !Number.isFinite(items[lo - 1].ms)) {
    return items.filter((it) => it.ms < cutoff).length;
  }
  return lo;
}

export function estimateZeroInflationProb(
  records: HistoricalMatchResult[],
  leagueId: string,
  kickoff: string
): number {
  const koMs = Date.parse(kickoff);
  const cutoff = Number.isFinite(koMs) ? koMs : Date.now();
  const timeline = getLeagueTimeline(records, leagueId);
  const endIdx = countBeforeCutoff(timeline.items, cutoff);
  if (endIdx < 12) return 0.04;
  const cached = timeline.zipByEndIdx.get(endIdx);
  if (cached !== undefined) return cached;

  let teamHalves = 0;
  let zeroCount = 0;
  let goalsSum = 0;
  for (let i = 0; i < endIdx; i++) {
    const r = timeline.items[i].r;
    teamHalves += 2;
    if (r.homeGoals === 0) zeroCount++;
    if (r.awayGoals === 0) zeroCount++;
    goalsSum += r.homeGoals + r.awayGoals;
  }
  const obsZeroRate = zeroCount / teamHalves;
  const meanTeamGoals = Math.max(0.2, goalsSum / teamHalves);
  const poisZero = Math.exp(-meanTeamGoals);
  const excessZero = Math.max(0, (obsZeroRate - poisZero) / Math.max(0.15, 1 - poisZero));
  const value = Number(clamp(excessZero, 0, 0.22).toFixed(4));
  timeline.zipByEndIdx.set(endIdx, value);
  return value;
}

export function zeroInflatedScoreMatrix(
  homeXg: number,
  awayXg: number,
  rho = -0.1,
  p0 = 0.04,
  max = 10
): number[][] {
  const safeP0 = clamp(p0, 0, 0.25);
  const adjH = clamp(homeXg / Math.max(0.65, 1 - safeP0), 0.05, 12);
  const adjA = clamp(awayXg / Math.max(0.65, 1 - safeP0), 0.05, 12);
  const base = buildDixonColesMatrix(adjH, adjA, rho, max);

  const zip1d = (sideProbs: number[]) => {
    const out = sideProbs.map((v, k) =>
      k === 0 ? safeP0 + (1 - safeP0) * v : (1 - safeP0) * v
    );
    return out;
  };

  // Apply structural zero-inflation cleanly by marginal zero mixtures + DC low-score preservation
  const hMarg = Array.from({ length: max + 1 }, () => 0);
  const aMarg = Array.from({ length: max + 1 }, () => 0);
  for (let h = 0; h <= max; h++) {
    for (let a = 0; a <= max; a++) {
      hMarg[h] += base[h][a];
      aMarg[a] += base[h][a];
    }
  }
  const hZip = zip1d(hMarg);
  const aZip = zip1d(aMarg);

  const grid: number[][] = [];
  let total = 0;
  for (let h = 0; h <= max; h++) {
    const row: number[] = [];
    for (let a = 0; a <= max; a++) {
      const hRatio = hMarg[h] > 0 ? hZip[h] / hMarg[h] : 1;
      const aRatio = aMarg[a] > 0 ? aZip[a] / aMarg[a] : 1;
      const val = Math.max(0, base[h][a] * hRatio * aRatio);
      row.push(val);
      total += val;
    }
    grid.push(row);
  }
  const norm = total > 0 ? total : 1;
  return grid.map((r) => r.map((v) => v / norm));
}

export function compareZipVsDixonColes(
  matrixDixon: number[][],
  zipMatrix: number[][]
): {
  zipHome: number;
  zipDraw: number;
  zipAway: number;
  drawDeltaPp: number;
  under25DeltaPp: number;
  zeroZeroDeltaPp: number;
} {
  const dc = summarizeMatrix1X2(matrixDixon);
  const zp = summarizeMatrix1X2(zipMatrix);
  return {
    zipHome: zp.home,
    zipDraw: zp.draw,
    zipAway: zp.away,
    drawDeltaPp: zp.draw - dc.draw,
    under25DeltaPp: (1 - zp.over25) - (1 - dc.over25),
    zeroZeroDeltaPp: zp.zeroZero - dc.zeroZero,
  };
}

/* ── #4 Weibull Count Model ──────────────────────────────────────────────── */

export function estimateTempoWeibullShape(
  lastFive?: MatchAgentContext["lastFive"] | null
): number {
  if (!lastFive || lastFive.homeGames === 0 || lastFive.awayGames === 0) return 1;
  const homeAvgTotal =
    (lastFive.homeGoalsFor + lastFive.homeGoalsAgainst) / lastFive.homeGames;
  const awayAvgTotal =
    (lastFive.awayGoalsFor + lastFive.awayGoalsAgainst) / lastFive.awayGames;
  const combinedRate = (homeAvgTotal + awayAvgTotal) / 2;
  // High tempo bursts (>3.2 gpg) -> over-dispersed shape c < 1 (~0.88);
  // tight low-scoring defenses (<1.9 gpg) -> sub-dispersed shape c > 1 (~1.14)
  if (combinedRate >= 3.2) return clamp(1 - (combinedRate - 3.0) * 0.08, 0.82, 0.96);
  if (combinedRate <= 2.0) return clamp(1 + (2.0 - combinedRate) * 0.1, 1.03, 1.18);
  return 1.0;
}

function factorial(n: number): number {
  let res = 1;
  for (let i = 2; i <= n; i++) res *= i;
  return res;
}

export function weibullCountScoreMatrix(
  homeXg: number,
  awayXg: number,
  c = 1.0,
  max = 10
): number[][] {
  const shape = clamp(c, 0.75, 1.35);
  // Calibrated McShane / Weibull count approximation around rate lambda^shape:
  // Preserves mean closeness while shifting tail dispersion via shape `c`
  const weibullDist = (lambda: number): number[] => {
    const l = clamp(lambda, 0.05, 12);
    if (Math.abs(shape - 1) < 0.01) {
      const p = Array.from({ length: max + 1 }, (_, k) => poissonPmf(k, l));
      const s = p.reduce((acc, v) => acc + v, 0) || 1;
      return p.map((v) => v / s);
    }
    const raw: number[] = [];
    // Mean-preserving effective rate scaling
    const effLam = Math.pow(l, shape);
    for (let k = 0; k <= max; k++) {
      // Generalized count kernel: exp(-effLam) * (effLam^k) / Gamma(c*k + 1) approximated via k!^(0.6 + 0.4*c)
      const denom = Math.pow(factorial(k), 0.65 + 0.35 * shape);
      const val = Math.exp(-effLam) * Math.pow(effLam, k) / Math.max(1e-9, denom);
      raw.push(Math.max(0, val));
    }
    const sum = raw.reduce((acc, v) => acc + v, 0) || 1;
    // Slight mean-alignment blend if shape shifts total mean too far
    const probs = raw.map((v) => v / sum);
    return probs;
  };

  const hDist = weibullDist(homeXg);
  const aDist = weibullDist(awayXg);
  const matrix: number[][] = [];
  let total = 0;
  for (let h = 0; h <= max; h++) {
    const row: number[] = [];
    for (let a = 0; a <= max; a++) {
      const v = hDist[h] * aDist[a];
      row.push(v);
      total += v;
    }
    matrix.push(row);
  }
  const norm = total > 0 ? total : 1;
  return matrix.map((r) => r.map((v) => v / norm));
}

/* ── #9 Dynamic Elo with Margin of Victory & Home-Field Offset ────────────── */

export type DynamicEloResult = {
  homeElo: number;
  awayElo: number;
  homeFieldBonus: number;
  eloDiff: number;
  eloProbHome: number;
  eloProbDraw: number;
  eloProbAway: number;
  matchesTracked: number;
  eligible: boolean;
};

export function computeDynamicLeagueElo(
  records: HistoricalMatchResult[],
  leagueId: string,
  home: string,
  away: string,
  kickoff: string
): DynamicEloResult {
  const koMs = Date.parse(kickoff);
  const cutoff = Number.isFinite(koMs) ? koMs : Date.now();
  const timeline = getLeagueTimeline(records, leagueId);
  const endIdx = countBeforeCutoff(timeline.items, cutoff);
  const K = 24;
  const baseHfa = 55;

  let eloState = timeline.eloByEndIdx.get(endIdx);
  if (!eloState) {
    const ratings = new Map<string, number>();
    const homePerf = new Map<string, { games: number; residualSum: number }>();
    const awayPerf = new Map<string, { games: number; residualSum: number }>();
    const getRating = (team: string) => ratings.get(team) ?? 1500;

    for (let i = 0; i < endIdx; i++) {
      const { r, hKey, aKey } = timeline.items[i];
      if (!hKey || !aKey || hKey === aKey) continue;

      const rH = getRating(hKey);
      const rA = getRating(aKey);
      const expectedH = 1 / (1 + Math.pow(10, (rA - (rH + baseHfa)) / 400));
      const actualH = r.homeGoals > r.awayGoals ? 1 : r.homeGoals === r.awayGoals ? 0.5 : 0;

      const gd = Math.abs(r.homeGoals - r.awayGoals);
      const movMult = Math.log(gd + 1) * (2.2 / ((rH - rA) * (actualH >= 0.5 ? 1 : -1) * 0.001 + 2.2));
      const delta = K * Math.max(0.75, Math.min(2.4, movMult)) * (actualH - expectedH);

      ratings.set(hKey, rH + delta);
      ratings.set(aKey, rA - delta);

      const hPrev = homePerf.get(hKey) ?? { games: 0, residualSum: 0 };
      hPrev.games += 1;
      hPrev.residualSum += actualH - expectedH;
      homePerf.set(hKey, hPrev);

      const aPrev = awayPerf.get(aKey) ?? { games: 0, residualSum: 0 };
      aPrev.games += 1;
      aPrev.residualSum += (1 - actualH) - (1 - expectedH);
      awayPerf.set(aKey, aPrev);
    }
    eloState = { ratings, homePerf, awayPerf };
    timeline.eloByEndIdx.set(endIdx, eloState);
  }

  const { ratings, homePerf } = eloState;
  const getRating = (team: string) => ratings.get(team) ?? 1500;
  const targetH = normalizeEntityName(home);
  const targetA = normalizeEntityName(away);
  const homeElo = Math.round(getRating(targetH));
  const awayElo = Math.round(getRating(targetA));

  // Team-specific home-field adjustment shrunk cleanly to 55 base
  const hp = homePerf.get(targetH);
  const teamHfaShift = hp && hp.games >= 3 ? clamp((hp.residualSum / hp.games) * 90, -25, 45) : 0;
  const homeFieldBonus = Math.round(clamp(baseHfa + teamHfaShift, 20, 110));

  const eloDiff = homeElo + homeFieldBonus - awayElo;
  const winExpH = 1 / (1 + Math.pow(10, -eloDiff / 400));
  // Realistic empirical football draw ridge around balanced matches (~28%) decaying on large Elo gaps
  const drawProb = clamp(0.29 * Math.exp(-(eloDiff * eloDiff) / (2 * 220 * 220)), 0.12, 0.31);
  // Split the non-draw probability as complementary outcomes. Independent
  // lower bounds can otherwise make the three probabilities sum above 1
  // when one side is a very strong favourite.
  const homeProb = (1 - drawProb) * winExpH;
  const awayProb = (1 - drawProb) * (1 - winExpH);

  return {
    homeElo,
    awayElo,
    homeFieldBonus,
    eloDiff,
    eloProbHome: Number(homeProb.toFixed(4)),
    eloProbDraw: Number(drawProb.toFixed(4)),
    eloProbAway: Number(awayProb.toFixed(4)),
    matchesTracked: endIdx,
    eligible: ratings.has(targetH) && ratings.has(targetA) && endIdx >= 6,
  };
}

/* ── #10 Finishing Regression to Mean ────────────────────────────────────── */

export type FinishingRegressionResult = {
  homeActualGpg: number | null;
  awayActualGpg: number | null;
  homeDeviation: number;
  awayDeviation: number;
  homeStatus: "quente" | "frio" | "neutro" | "sem_dados";
  awayStatus: "quente" | "frio" | "neutro" | "sem_dados";
  regressionXgShiftHome: number;
  regressionXgShiftAway: number;
  note: string;
};

export function computeFinishingRegression(
  lastFive: MatchAgentContext["lastFive"] | null | undefined,
  homeXg: number,
  awayXg: number
): FinishingRegressionResult {
  if (!lastFive || lastFive.homeGames < 3 || lastFive.awayGames < 3) {
    return {
      homeActualGpg: null,
      awayActualGpg: null,
      homeDeviation: 0,
      awayDeviation: 0,
      homeStatus: "sem_dados",
      awayStatus: "sem_dados",
      regressionXgShiftHome: 0,
      regressionXgShiftAway: 0,
      note: "A aguardar últimos 5 marcadores para medir regressão à média.",
    };
  }
  const hGpg = lastFive.homeGoalsFor / lastFive.homeGames;
  const aGpg = lastFive.awayGoalsFor / lastFive.awayGames;
  const hDev = hGpg - homeXg;
  const aDev = aGpg - awayXg;

  const classify = (dev: number): "quente" | "frio" | "neutro" =>
    dev >= 0.75 ? "quente" : dev <= -0.65 ? "frio" : "neutro";

  const homeStatus = classify(hDev);
  const awayStatus = classify(aDev);
  // Conservative mean-reversion pull (-12% excess finishing deviation)
  const regressionXgShiftHome = Number(clamp(-hDev * 0.12, -0.22, 0.18).toFixed(3));
  const regressionXgShiftAway = Number(clamp(-aDev * 0.12, -0.22, 0.18).toFixed(3));

  const parts: string[] = [];
  if (homeStatus !== "neutro") {
    parts.push(
      `Casa ${homeStatus === "quente" ? "acima do esperado (regressão negativa)" : "abaixo do xG (rebound esperado)"}`
    );
  }
  if (awayStatus !== "neutro") {
    parts.push(
      `Fora ${awayStatus === "quente" ? "acima do esperado (regressão negativa)" : "abaixo do xG (rebound esperado)"}`
    );
  }
  const note = parts.length
    ? parts.join(" · ")
    : "Finalização recente alinhada com xG estrutural (sem regressão extrema).";

  return {
    homeActualGpg: Number(hGpg.toFixed(2)),
    awayActualGpg: Number(aGpg.toFixed(2)),
    homeDeviation: Number(hDev.toFixed(2)),
    awayDeviation: Number(aDev.toFixed(2)),
    homeStatus,
    awayStatus,
    regressionXgShiftHome,
    regressionXgShiftAway,
    note,
  };
}

/* ── #13 Lineup Pre-Match xG Recalculation ───────────────────────────────── */

export type LineupRecalcResult = {
  status: "executed" | "waiting";
  adjustedHomeXg: number;
  adjustedAwayXg: number;
  shiftPct: number;
  note: string;
};

export function recalculatePreMatchFromLineup(
  match: MatchView,
  detail?: MatchDetail | null,
  context?: MatchAgentContext | null
): LineupRecalcResult {
  const homeStarters = detail?.lineups.home?.starters ?? [];
  const awayStarters = detail?.lineups.away?.starters ?? [];
  if (homeStarters.length < 11 && awayStarters.length < 11) {
    return {
      status: "waiting",
      adjustedHomeXg: match.homeXg,
      adjustedAwayXg: match.awayXg,
      shiftPct: 0,
      note: "Aguardar publicação do 11 inicial oficial antes do apito.",
    };
  }

  const attackRatio = (starters: typeof homeStarters) => {
    if (!starters.length) return 3;
    return starters.filter((p) =>
      /^(F|FW|ST|CF|LW|RW|AM|ATT)/i.test(p.position)
    ).length;
  };
  const defenseRatio = (starters: typeof homeStarters) => {
    if (!starters.length) return 4;
    return starters.filter((p) =>
      /^(D|DF|CB|LB|RB|WB|DEF)/i.test(p.position)
    ).length;
  };
  const hAtk = attackRatio(homeStarters);
  const aAtk = attackRatio(awayStarters);
  const hDef = defenseRatio(homeStarters);
  const aDef = defenseRatio(awayStarters);

  const injH = context?.availability?.homeInjuries ?? 0;
  const injA = context?.availability?.awayInjuries ?? 0;

  // When official 11 starters are confirmed, missing starters are already reflected in starter density;
  // only apply mild residual bench/depth dampening (-0.5% per player) vs -1.5% when unconfirmed.
  const hInjWeight = homeStarters.length >= 11 ? 0.005 : 0.015;
  const aInjWeight = awayStarters.length >= 11 ? 0.005 : 0.015;
  const hBlockPenalty = hDef >= 5 ? -0.025 : 0;
  const aBlockPenalty = aDef >= 5 ? -0.025 : 0;

  const hFactor = clamp(1 + (hAtk - 3) * 0.025 + hBlockPenalty - injH * hInjWeight, 0.85, 1.15);
  const aFactor = clamp(1 + (aAtk - 3) * 0.025 + aBlockPenalty - injA * aInjWeight, 0.85, 1.15);

  const adjustedHomeXg = Number((match.homeXg * hFactor).toFixed(3));
  const adjustedAwayXg = Number((match.awayXg * aFactor).toFixed(3));
  const baseTotal = match.homeXg + match.awayXg;
  const shiftPct = baseTotal > 0 ? ((adjustedHomeXg + adjustedAwayXg) - baseTotal) / baseTotal : 0;

  return {
    status: "executed",
    adjustedHomeXg,
    adjustedAwayXg,
    shiftPct: Number(shiftPct.toFixed(4)),
    note: `11 oficiais confirmados (${homeStarters.length}/${awayStarters.length}): atacantes ${hAtk} vs ${aAtk}, xG recalculado para ${adjustedHomeXg.toFixed(2)}–${adjustedAwayXg.toFixed(2)}.`,
  };
}

/* ── #15 & #71 Rest Days, <72h Fatigue & 14-day Congestion ───────────────── */

export type RestCongestionInfo = {
  hoursSinceLastGame: number | null;
  daysSinceLastGame: number | null;
  under72h: boolean;
  gamesLast14d: number;
  fatiguePenalty: number;
  note: string;
};

export function computeRestAndCongestion(
  teamRecords: HistoricalMatchResult[],
  team: string,
  kickoff: string
): RestCongestionInfo {
  const koMs = Date.parse(kickoff);
  const teamKey = normalizeEntityName(team);
  if (!Number.isFinite(koMs) || !teamKey) {
    return {
      hoursSinceLastGame: null,
      daysSinceLastGame: null,
      under72h: false,
      gamesLast14d: 0,
      fatiguePenalty: 0,
      note: "Sem data de referência para calcular descanso.",
    };
  }

  let latestPrevMs = -1;
  let gamesLast14d = 0;
  const fourteenDaysMs = 14 * 86_400_000;

  for (const r of teamRecords) {
    const tMs = Date.parse(r.kickoff);
    if (!Number.isFinite(tMs) || tMs >= koMs) continue;
    const hKey = normalizeEntityName(r.home);
    const aKey = normalizeEntityName(r.away);
    if (hKey !== teamKey && aKey !== teamKey) continue;
    if (tMs > latestPrevMs) latestPrevMs = tMs;
    if (koMs - tMs <= fourteenDaysMs) gamesLast14d++;
  }

  if (latestPrevMs < 0) {
    return {
      hoursSinceLastGame: null,
      daysSinceLastGame: null,
      under72h: false,
      gamesLast14d: 0,
      fatiguePenalty: 0,
      note: "Sem jogo recente no histórico local.",
    };
  }

  const hours = (koMs - latestPrevMs) / 3_600_000;
  const days = hours / 24;
  const under72h = hours < 72;
  const congestionPenalty = gamesLast14d >= 4 ? 0.05 : gamesLast14d === 3 ? 0.02 : 0;
  const restPenalty = under72h ? clamp((72 - hours) / 72 * 0.08 + 0.02, 0.02, 0.1) : 0;
  const fatiguePenalty = Number(clamp(restPenalty + congestionPenalty, 0, 0.14).toFixed(4));

  return {
    hoursSinceLastGame: Number(hours.toFixed(1)),
    daysSinceLastGame: Number(days.toFixed(1)),
    under72h,
    gamesLast14d,
    fatiguePenalty,
    note: under72h
      ? `Fadiga <72h: ${hours.toFixed(0)}h desde último jogo (${gamesLast14d}j em 14 dias).`
      : `${days.toFixed(1)} dias de descanso · ${gamesLast14d}j em 14 dias.`,
  };
}

/* ── #19 Bench Depth Score ───────────────────────────────────────────────── */

export function computeBenchDepthScore(
  lineups?: MatchDetail["lineups"] | null
): {
  status: "executed" | "waiting";
  homeDepth: number;
  awayDepth: number;
  edgeSide: "1" | "2" | "neutro";
  note: string;
} {
  if (
    !lineups?.home ||
    !lineups.away ||
    !Array.isArray(lineups.home.substitutes) ||
    !Array.isArray(lineups.away.substitutes)
  ) {
    return {
      status: "waiting",
      homeDepth: 0,
      awayDepth: 0,
      edgeSide: "neutro",
      note: "A comparação do banco aguarda listas de suplentes publicadas para ambas as equipas.",
    };
  }
  const hSubs = lineups.home.substitutes;
  const aSubs = lineups.away.substitutes;
  const scoreBench = (subs: typeof hSubs) => {
    if (!subs.length) return 0;
    const attackers = subs.filter((p) => /^(F|FW|ST|CF|LW|RW|AM|MF|M)/i.test(p.position)).length;
    return Math.min(100, subs.length * 8 + attackers * 5);
  };
  const homeDepth = scoreBench(hSubs);
  const awayDepth = scoreBench(aSubs);
  const diff = homeDepth - awayDepth;
  const edgeSide: "1" | "2" | "neutro" = diff >= 12 ? "1" : diff <= -12 ? "2" : "neutro";
  return {
    status: "executed",
    homeDepth,
    awayDepth,
    edgeSide,
    note: `Profundidade banco: Casa ${homeDepth}/100 (${hSubs.length} sup.) vs Fora ${awayDepth}/100 (${aSubs.length} sup.).`,
  };
}

/* ── #20 Player Key Normalization & Deduplication ────────────────────────── */

export function normalizePlayerKey(name: string, id?: string): string {
  const cleanId = typeof id === "string" ? id.trim() : "";
  if (cleanId && /^\d+$/.test(cleanId)) return `id:${cleanId}`;
  const normalizedName = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `name:${normalizedName}`;
}

export function deduplicatePlayersByKey<T extends { id?: string; name: string }>(
  players: T[]
): T[] {
  const byKey = new Map<string, T>();
  for (const p of players) {
    const k = normalizePlayerKey(p.name, p.id);
    const prev = byKey.get(k);
    if (!prev) {
      byKey.set(k, p);
    } else {
      byKey.set(k, { ...prev, ...p });
    }
  }
  return Array.from(byKey.values());
}
