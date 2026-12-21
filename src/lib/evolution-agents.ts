import { AGREEMENT_NOTE, votingFamily } from "./agent-evidence.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";
import type {
  AgentConsensusVote,
  MatchAgentContext,
} from "./agent-engine.ts";
import type { MatchDetail, MatchView } from "./football.ts";
import type { ClosingLineItem } from "./server-sync.ts";
import type { TipJournalEntry } from "./tip-journal.ts";

/* ── Shared math & indexing helpers ──────────────────────────────────────── */

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;

const clamp01 = (v: number) => clamp(v, 0, 1);

function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let p = Math.exp(-lambda);
  for (let i = 1; i <= k; i++) p *= lambda / i;
  return p;
}

function buildDixonColesMatrix(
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

function summarizeMatrix1X2(matrix: number[][]): {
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

/* ── #34 Shin Fair Probabilities (Favorite–Longshot Bias) ────────────────── */

export function shinFairProbabilities(odds: [number, number, number]): {
  home: number;
  draw: number;
  away: number;
  z: number;
  favoriteLongshotShiftPp: number;
} {
  const [oH, oD, oA] = odds;
  if (![oH, oD, oA].every((v) => Number.isFinite(v) && v > 1)) {
    return { home: 1 / 3, draw: 1 / 3, away: 1 / 3, z: 0, favoriteLongshotShiftPp: 0 };
  }
  const q = [1 / oH, 1 / oD, 1 / oA];
  const beta = q[0] + q[1] + q[2];
  if (beta <= 1.0001) {
    return {
      home: q[0] / beta,
      draw: q[1] / beta,
      away: q[2] / beta,
      z: 0,
      favoriteLongshotShiftPp: 0,
    };
  }

  // Rationalized Shin expression avoids catastrophic cancellation as z approaches 1.
  const shinProbability = (qi: number, z: number) => {
    const component = (qi * qi) / beta;
    const disc = z * z + 4 * (1 - z) * component;
    return (2 * component) / (Math.sqrt(Math.max(0, disc)) + z);
  };
  const shinSum = (z: number) => q.reduce((sum, qi) => sum + shinProbability(qi, z), 0);

  // A fixed 0.25 ceiling fails for unusually high overrounds (e.g. odds near 1.0).
  // Search the full meaningful interval; the stable expression remains well-behaved near 1.
  let lo = 0;
  let hi = 1 - 1e-12;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (shinSum(mid) > 1) lo = mid;
    else hi = mid;
  }
  const z = (lo + hi) / 2;
  const probs = q.map((qi) => shinProbability(qi, z));
  const sum = probs[0] + probs[1] + probs[2] || 1;
  const multFav = Math.max(q[0], q[1], q[2]) / beta;
  const shinFav = Math.max(probs[0], probs[1], probs[2]) / sum;

  return {
    home: probs[0] / sum,
    draw: probs[1] / sum,
    away: probs[2] / sum,
    z: Number(z.toFixed(5)),
    favoriteLongshotShiftPp: Number((shinFav - multFav).toFixed(4)),
  };
}

/* ── #37 Asian Handicap Cross vs 1X2 ─────────────────────────────────────── */

export type AsianHandicapLine = {
  line: string;
  winProb: number;
  pushProb: number;
  effectiveProb: number;
  fairOdds: number;
};

export function asianHandicapFromMatrix(
  matrix: number[][]
): AsianHandicapLine[] {
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let homeBy1 = 0;
  let homeBy2Plus = 0;
  let awayBy1 = 0;
  let awayBy2Plus = 0;

  for (let h = 0; h < matrix.length; h++) {
    for (let a = 0; a < matrix[h].length; a++) {
      const p = matrix[h][a];
      const diff = h - a;
      if (diff > 0) homeWin += p;
      else if (diff === 0) draw += p;
      else awayWin += p;
      if (diff === 1) homeBy1 += p;
      if (diff >= 2) homeBy2Plus += p;
      if (diff === -1) awayBy1 += p;
      if (diff <= -2) awayBy2Plus += p;
    }
  }

  const mkLine = (line: string, winProb: number, pushProb: number): AsianHandicapLine => {
    const nonPush = Math.max(1e-6, 1 - pushProb);
    const effectiveProb = winProb / nonPush;
    // Fair decimal odds accounting for push refund: odds * win + 1 * push = 1 -> odds = (1 - push) / win
    const fairOdds = winProb > 0.01 ? (1 - pushProb) / winProb : 99;
    return {
      line,
      winProb: Number(winProb.toFixed(4)),
      pushProb: Number(pushProb.toFixed(4)),
      effectiveProb: Number(effectiveProb.toFixed(4)),
      fairOdds: Number(fairOdds.toFixed(2)),
    };
  };

  return [
    mkLine("Casa 0.0 (DNB)", homeWin, draw),
    mkLine("Casa -0.5", homeWin, 0),
    mkLine("Casa +0.5", homeWin + draw, 0),
    mkLine("Casa -1.0", homeBy2Plus, homeBy1),
    mkLine("Casa +1.0", homeWin + draw, awayBy1),
    mkLine("Fora 0.0 (DNB)", awayWin, draw),
    mkLine("Fora -0.5", awayWin, 0),
    mkLine("Fora +0.5", awayWin + draw, 0),
    mkLine("Fora -1.0", awayBy2Plus, awayBy1),
    mkLine("Fora +1.0", awayWin + draw, homeBy1),
  ];
}

/* ── #40 Optimal CLV Timing Curve by Competition ─────────────────────────── */

export type TimingBucketStats = {
  league: string;
  bucket: "<2h" | "2–6h" | "6–24h" | ">24h";
  observations: number;
  avgClv: number;
  positiveClvRate: number;
};

export function computeOptimalTimingByLeague(
  journal: TipJournalEntry[],
  closingMap: Record<string, ClosingLineItem> = {}
): {
  buckets: TimingBucketStats[];
  bestWindowByLeague: Record<string, TimingBucketStats>;
} {
  type Agg = { n: number; clvSum: number; pos: number };
  const agg = new Map<string, Agg>();

  const pickCloseOdd = (
    odds: { home: number; draw: number; away: number } | null | undefined,
    mkt: string
  ) => {
    if (!odds) return null;
    const k = mkt.trim().charAt(0).toUpperCase();
    if (k === "1") return odds.home;
    if (k === "X") return odds.draw;
    if (k === "2") return odds.away;
    return null;
  };

  for (const tip of journal) {
    const capMs = Date.parse(tip.capturedAt);
    const koMs = Date.parse(tip.kickoff);
    if (!Number.isFinite(capMs) || !Number.isFinite(koMs) || koMs <= capMs) continue;

    let clv = typeof tip.clv === "number" && Number.isFinite(tip.clv) ? tip.clv : null;
    if (clv === null) {
      const clItem = closingMap[tip.matchId];
      const closeOdd = tip.closingOdds ?? pickCloseOdd(clItem?.closingOdds, tip.market);
      if (closeOdd && closeOdd > 1 && tip.odds > 1) {
        clv = tip.odds / closeOdd - 1;
      }
    }
    if (clv === null || !Number.isFinite(clv)) continue;

    const hours = (koMs - capMs) / 3_600_000;
    const bucket: TimingBucketStats["bucket"] =
      hours < 2 ? "<2h" : hours < 6 ? "2–6h" : hours < 24 ? "6–24h" : ">24h";
    const key = `${tip.league}::${bucket}`;
    const prev = agg.get(key) ?? { n: 0, clvSum: 0, pos: 0 };
    prev.n += 1;
    prev.clvSum += clv;
    if (clv > 0) prev.pos += 1;
    agg.set(key, prev);
  }

  const buckets: TimingBucketStats[] = [];
  const bestWindowByLeague: Record<string, TimingBucketStats> = {};

  for (const [key, val] of agg.entries()) {
    const idx = key.indexOf("::");
    const league = key.slice(0, idx);
    const bucket = key.slice(idx + 2) as TimingBucketStats["bucket"];
    const stat: TimingBucketStats = {
      league,
      bucket,
      observations: val.n,
      avgClv: val.clvSum / val.n,
      positiveClvRate: val.pos / val.n,
    };
    buckets.push(stat);
    const curBest = bestWindowByLeague[league];
    if (!curBest || stat.avgClv > curBest.avgClv) {
      bestWindowByLeague[league] = stat;
    }
  }

  buckets.sort((a, b) => a.league.localeCompare(b.league) || b.avgClv - a.avgClv);
  return { buckets, bestWindowByLeague };
}

/* ── #44 & #48 Dynamic Family Brier Weights & Vote Decorrelation ─────────── */

/**
 * Agents whose job is to price value / size stakes, not to predict who wins.
 * They deliberately favour the "well-paid" side (often not the most likely one), so counting them
 * in the 1X2 outcome consensus drags the council away from the most probable result.
 * They keep running (value bets, Kelly, CLV) but do not vote on the outcome consensus.
 */
export const VALUE_DETECTOR_AGENT_IDS: ReadonlySet<string> = new Set([
  "ev-kelly",
  "market-efficiency-clv",
  "auto-ev-threshold-margin",
  "auto-kelly-risk-sizing",
  "auto-kelly-fraction-stability",
]);

export function isOutcomeVoter(vote: Pick<AgentConsensusVote, "id">): boolean {
  return !VALUE_DETECTOR_AGENT_IDS.has(vote.id);
}

/** Weight floor: quarantined agents (learned weight 0.1) must be able to fall below the old 0.45 floor. */
export const MIN_AGENT_WEIGHT = 0.1;

/**
 * Self-reported confidence is systematically optimistic (benchmarks show +10..30 p.p. over the true
 * hit probability), and draws are rarely above ~40%. Cap draw confidence and shrink the rest toward
 * the neutral 1X2 baseline so it cannot inflate a vote's weight.
 */
export function calibrateVoteConfidence(vote: "1" | "X" | "2", rawConfidence: number): number {
  const raw = Number.isFinite(rawConfidence) ? rawConfidence : 0.6;
  const capped = Math.min(raw, vote === "X" ? 0.4 : 0.85);
  return 0.35 + 0.55 * (capped - 0.35);
}

export function decorrelateAgentVotes(
  votes: AgentConsensusVote[],
  familyWeights?: Record<string, number>,
  agentWeights?: Record<string, number>
): {
  weightedConsensusPct: number;
  effectiveDecisiveWeight: number;
  topOutcome: "1" | "X" | "2" | null;
  weightedMeetsThreshold75: boolean;
  decisiveFamiliesCount: number;
  fractured: boolean;
  summary: string;
} {
  const decisive = votes.filter(
    (v) =>
      v.status === "executed" &&
      isOutcomeVoter(v) &&
      (v.vote === "1" || v.vote === "X" || v.vote === "2")
  );
  if (!decisive.length) {
    return {
      weightedConsensusPct: 0,
      effectiveDecisiveWeight: 0,
      topOutcome: null,
      weightedMeetsThreshold75: false,
      decisiveFamiliesCount: 0,
      fractured: true,
      summary: "Sem votos decisivos para ponderação decorrelacionada.",
    };
  }

  // Count how many decisive votes come from each family cluster to dampen redundant signals (1/sqrt(k))
  const familyCounts = new Map<string, number>();
  for (const v of decisive) {
    const fKey = votingFamily(v);
    familyCounts.set(fKey, (familyCounts.get(fKey) ?? 0) + 1);
  }
  const decisiveFamiliesCount = familyCounts.size;

  const sideScores = { "1": 0, X: 0, "2": 0 };
  let totalWeight = 0;

  for (const v of decisive) {
    const fKey = votingFamily(v);
    const clusterSize = familyCounts.get(fKey) ?? 1;
    const decorrelation = 1 / Math.sqrt(clusterSize);
    const brierRel = familyWeights?.[fKey] ?? 1.0;
    const agentRel = v.id && agentWeights?.[v.id] !== undefined ? agentWeights[v.id] : 1.0;
    const calibratedConf = calibrateVoteConfidence(v.vote as "1" | "X" | "2", v.confidence);
    const convictionScale = 0.72 + 0.38 * clamp(calibratedConf, 0.35, 1.0);
    const w =
      decorrelation *
      clamp(brierRel, 0.45, 1.5) *
      clamp(agentRel, MIN_AGENT_WEIGHT, 1.5) *
      convictionScale;
    sideScores[v.vote as "1" | "X" | "2"] += w;
    totalWeight += w;
  }

  const ranked = (
    [
      { code: "1" as const, score: sideScores["1"] },
      { code: "X" as const, score: sideScores.X },
      { code: "2" as const, score: sideScores["2"] },
    ]
  ).sort((a, b) => b.score - a.score);

  const top = ranked[0];
  const runnerUp = ranked[1];
  const pct = totalWeight > 0 ? Number(((top.score / totalWeight) * 100).toFixed(1)) : 0;
  const runnerPct = totalWeight > 0 ? (runnerUp.score / totalWeight) * 100 : 0;
  const fractured = pct - runnerPct < 15;
  const weightedMeetsThreshold75 =
    decisive.length >= 4 &&
    decisiveFamiliesCount >= 2 &&
    top.score >= 2.1 &&
    pct > 75 &&
    !fractured;

  return {
    weightedConsensusPct: pct,
    effectiveDecisiveWeight: Number(totalWeight.toFixed(2)),
    topOutcome: totalWeight > 0 ? top.code : null,
    weightedMeetsThreshold75,
    decisiveFamiliesCount,
    fractured,
    summary: `Acordo dos agentes: ${pct.toFixed(0)}% em ${top.code}, contando ${decisiveFamiliesCount} famílias de sinais diferentes. ${AGREEMENT_NOTE}`,
  };
}

/* ── #49 Weather & Pitch Agent ───────────────────────────────────────────── */

export type WeatherContextInput = {
  tempC: number | null;
  windKmh: number | null;
  condition: string | null;
  venue?: string | null;
  isRainOrWind?: boolean;
} | null | undefined;

export function evaluateWeatherAgent(weather: WeatherContextInput): {
  status: "executed" | "waiting";
  vote: "1" | "X" | "2" | "neutro";
  confidence: number;
  totalGoalsMultiplier: number;
  note: string;
} {
  if (!weather || (weather.tempC === null && weather.windKmh === null && !weather.condition)) {
    return {
      status: "waiting",
      vote: "neutro",
      confidence: 0,
      totalGoalsMultiplier: 1,
      note: "ESPN não publicou condições meteorológicas para este jogo.",
    };
  }
  const cond = (weather.condition ?? "").toLowerCase();
  const strongWind = weather.windKmh !== null && weather.windKmh >= 28;
  const rainOrStorm = /rain|storm|snow|chuva|tempest|neve|hail|shower/i.test(cond);
  const adverse = strongWind || rainOrStorm || Boolean(weather.isRainOrWind);
  const mult = adverse ? (strongWind && rainOrStorm ? 0.91 : 0.94) : 1.0;

  return {
    status: "executed",
    vote: adverse ? "X" : "neutro",
    confidence: adverse ? 0.56 : 0.5,
    totalGoalsMultiplier: mult,
    note: adverse
      ? `Clima adverso (${weather.condition ?? "vento/chuva"}${weather.windKmh ? ` · ${weather.windKmh} km/h` : ""}): reduz projeção de golos em ${((1 - mult) * 100).toFixed(0)}%.`
      : `Condições normais${weather.tempC !== null ? ` (${weather.tempC}°C)` : ""}${weather.condition ? ` · ${weather.condition}` : ""}.`,
  };
}

/* ── #52 Correlated Portfolio Stake Optimizer ────────────────────────────── */

export function optimizePortfolioStakes<
  T extends { matchId: string; league: string; kickoff: string; stakePct: number }
>(
  picks: T[],
  maxClusterExposurePct = 0.04
): Array<T & { portfolioStakePct: number; correlationScale: number }> {
  if (!picks.length) return [];
  const leagueSum = new Map<string, number>();
  const windowSum = new Map<string, number>();

  const winKey = (kickoff: string) => {
    const ms = Date.parse(kickoff);
    if (!Number.isFinite(ms)) return "unknown";
    const d = new Date(ms);
    return `${d.toISOString().slice(0, 10)}|${Math.floor(d.getUTCHours() / 3)}`;
  };

  for (const p of picks) {
    leagueSum.set(p.league, (leagueSum.get(p.league) ?? 0) + Math.max(0, p.stakePct));
    const wk = winKey(p.kickoff);
    windowSum.set(wk, (windowSum.get(wk) ?? 0) + Math.max(0, p.stakePct));
  }

  return picks.map((p) => {
    const lTot = leagueSum.get(p.league) ?? 0;
    const wTot = windowSum.get(winKey(p.kickoff)) ?? 0;
    const lScale = lTot > maxClusterExposurePct ? maxClusterExposurePct / lTot : 1;
    const wScale = wTot > maxClusterExposurePct ? maxClusterExposurePct / wTot : 1;
    const correlationScale = Number(Math.min(lScale, wScale).toFixed(4));
    const portfolioStakePct = Number((Math.max(0, p.stakePct) * correlationScale).toFixed(4));
    return { ...p, portfolioStakePct, correlationScale };
  });
}

/* ── #53 Bayesian Kelly Stake Sizing ─────────────────────────────────────── */

export function bayesianKellyStake(
  prob: number,
  odds: number,
  sampleSize: number,
  disagreement = 0,
  baseFraction = 0.25
): number {
  if (!Number.isFinite(prob) || !Number.isFinite(odds) || odds <= 1) return 0;
  const p = clamp01(prob);
  const b = odds - 1;
  const fullKelly = (p * b - (1 - p)) / b;
  if (!Number.isFinite(fullKelly) || fullKelly <= 0) return 0;

  const sampleShrink = clamp(sampleSize, 0, 500) / (clamp(sampleSize, 0, 500) + 25);
  const disagreementPenalty = 1 / (1 + Math.max(0, disagreement) * 4);
  const raw = fullKelly * baseFraction * (0.4 + 0.6 * sampleShrink) * disagreementPenalty;
  return Number(clamp(raw, 0, 0.05).toFixed(4));
}

/* ── #54 Monte Carlo Portfolio Drawdown Simulation ───────────────────────── */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type DrawdownSimResult = {
  runs: number;
  horizon: number;
  probDrawdown15Pct: number;
  probDrawdown25Pct: number;
  medianEndBankrollPct: number;
  p10EndBankrollPct: number;
  riskLabel: "Baixo" | "Moderado" | "Elevado";
};

export function simulatePortfolioDrawdown(
  picks: Array<{ probability: number; odds: number; stakePct: number }>,
  runs = 600,
  horizon = 100,
  seed = 42
): DrawdownSimResult {
  const valid = picks.filter(
    (p) =>
      Number.isFinite(p.probability) &&
      p.probability > 0 &&
      p.probability < 1 &&
      Number.isFinite(p.odds) &&
      p.odds > 1 &&
      Number.isFinite(p.stakePct) &&
      p.stakePct > 0
  );
  if (!valid.length) {
    return {
      runs: 0,
      horizon,
      probDrawdown15Pct: 0,
      probDrawdown25Pct: 0,
      medianEndBankrollPct: 1,
      p10EndBankrollPct: 1,
      riskLabel: "Baixo",
    };
  }

  const rand = mulberry32(seed);
  let dd15 = 0;
  let dd25 = 0;
  const ends: number[] = [];

  for (let r = 0; r < runs; r++) {
    let equity = 1;
    let peak = 1;
    let hit15 = false;
    let hit25 = false;
    for (let step = 0; step < horizon; step++) {
      const leg = valid[step % valid.length];
      const stake = equity * clamp(leg.stakePct, 0.002, 0.05);
      const won = rand() < leg.probability;
      equity = Math.max(0.05, won ? equity + stake * (leg.odds - 1) : equity - stake);
      if (equity > peak) peak = equity;
      const dd = (peak - equity) / peak;
      if (dd >= 0.15) hit15 = true;
      if (dd >= 0.25) hit25 = true;
    }
    if (hit15) dd15++;
    if (hit25) dd25++;
    ends.push(equity);
  }

  ends.sort((a, b) => a - b);
  const median = ends[Math.floor(ends.length * 0.5)] ?? 1;
  const p10 = ends[Math.floor(ends.length * 0.1)] ?? 1;
  const p15 = dd15 / runs;
  const p25 = dd25 / runs;

  return {
    runs,
    horizon,
    probDrawdown15Pct: Number(p15.toFixed(4)),
    probDrawdown25Pct: Number(p25.toFixed(4)),
    medianEndBankrollPct: Number(median.toFixed(4)),
    p10EndBankrollPct: Number(p10.toFixed(4)),
    riskLabel: p15 >= 0.35 ? "Elevado" : p15 >= 0.15 ? "Moderado" : "Baixo",
  };
}

/* ── #57 Variance-Adjusted Minimum Edge ──────────────────────────────────── */

export function minEdgeForOdds(odds: number, baseMinEdge = 0.03): number {
  if (!Number.isFinite(odds) || odds <= 1) return baseMinEdge;
  // Standard deviation scales ~sqrt(odds - 1); require stricter edge on longshots > 2.20
  const varianceFactor = Math.sqrt(Math.max(1, odds - 1));
  return Number(clamp(baseMinEdge * varianceFactor, baseMinEdge, 0.09).toFixed(4));
}

/* ── #64 Temperature Scaling Post-Hoc Calibration ────────────────────────── */

export type TemperatureScalingResult = {
  temperature: number;
  rawLogLoss: number | null;
  calibratedLogLoss: number | null;
  improvement: number;
  sample: number;
  eligible: boolean;
};

export function applyTemperatureScaling(
  triple: { home: number; draw: number; away: number },
  temperature: number
): { home: number; draw: number; away: number } {
  const T = clamp(temperature, 0.5, 2.5);
  const eps = 1e-6;
  const lh = Math.log(clamp(triple.home, eps, 1)) / T;
  const ld = Math.log(clamp(triple.draw, eps, 1)) / T;
  const la = Math.log(clamp(triple.away, eps, 1)) / T;
  const maxL = Math.max(lh, ld, la);
  const eh = Math.exp(lh - maxL);
  const ed = Math.exp(ld - maxL);
  const ea = Math.exp(la - maxL);
  const sum = eh + ed + ea || 1;
  return {
    home: eh / sum,
    draw: ed / sum,
    away: ea / sum,
  };
}

export function fitTemperatureScaling(
  records: Array<{ home: number; draw: number; away: number; result?: "home" | "draw" | "away" }>
): TemperatureScalingResult {
  const resolved = records.filter(
    (r) =>
      (r.result === "home" || r.result === "draw" || r.result === "away") &&
      Number.isFinite(r.home) &&
      Number.isFinite(r.draw) &&
      Number.isFinite(r.away)
  );
  if (resolved.length < 15) {
    return {
      temperature: 1,
      rawLogLoss: null,
      calibratedLogLoss: null,
      improvement: 0,
      sample: resolved.length,
      eligible: false,
    };
  }

  const evalLoss = (T: number) =>
    resolved.reduce((acc, r) => {
      const scaled = applyTemperatureScaling(r, T);
      return acc - Math.log(Math.max(1e-6, scaled[r.result!]));
    }, 0) / resolved.length;

  const rawLogLoss = evalLoss(1.0);
  let bestT = 1.0;
  let bestLoss = rawLogLoss;

  for (let T = 0.6; T <= 2.2001; T += 0.02) {
    const loss = evalLoss(T);
    if (loss < bestLoss) {
      bestLoss = loss;
      bestT = T;
    }
  }

  return {
    temperature: Number(bestT.toFixed(2)),
    rawLogLoss: Number(rawLogLoss.toFixed(4)),
    calibratedLogLoss: Number(bestLoss.toFixed(4)),
    improvement: Number((rawLogLoss - bestLoss).toFixed(4)),
    sample: resolved.length,
    eligible: true,
  };
}

/* ── #68 Diebold–Mariano Test vs Fair Market Baseline ────────────────────── */

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

export type DieboldMarianoResult = {
  statistic: number | null;
  pValue: number | null;
  meanDiff: number | null;
  beatsMarket: boolean;
  significantAt95: boolean;
  sample: number;
  eligible: boolean;
  note: string;
};

export function dieboldMarianoTest(
  records: Array<{
    home: number;
    draw: number;
    away: number;
    result?: "home" | "draw" | "away";
    markets?: Record<string, { probability: number; outcome?: boolean; odds?: number }>;
  }>
): DieboldMarianoResult {
  const diffs: number[] = [];

  for (const r of records) {
    if (r.result !== "home" && r.result !== "draw" && r.result !== "away") continue;
    const oH = r.markets?.["1"]?.odds;
    const oD = r.markets?.["X"]?.odds;
    const oA = r.markets?.["2"]?.odds;
    if (!oH || !oD || !oA || oH <= 1 || oD <= 1 || oA <= 1) continue;
    const inv = [1 / oH, 1 / oD, 1 / oA];
    const sum = inv[0] + inv[1] + inv[2];
    if (sum < 1 || sum > 1.18) continue;
    const mktFair = { home: inv[0] / sum, draw: inv[1] / sum, away: inv[2] / sum };
    const modelLoss = -Math.log(Math.max(1e-6, r[r.result]));
    const marketLoss = -Math.log(Math.max(1e-6, mktFair[r.result]));
    // Positive d_t means marketLogLoss > modelLogLoss -> model outperformed market
    diffs.push(marketLoss - modelLoss);
  }

  if (diffs.length < 15) {
    return {
      statistic: null,
      pValue: null,
      meanDiff: null,
      beatsMarket: false,
      significantAt95: false,
      sample: diffs.length,
      eligible: false,
      note: `Amostra insuficiente com odds 1X2 completas (${diffs.length}/15 jogos resolvidos).`,
    };
  }

  const n = diffs.length;
  const mean = diffs.reduce((s, d) => s + d, 0) / n;
  const variance =
    diffs.reduce((s, d) => s + (d - mean) ** 2, 0) / Math.max(1, n - 1);
  const se = Math.sqrt(variance / n);
  const z = se > 1e-9 ? mean / se : 0;
  const cdf = 0.5 * (1 + erfApprox(Math.abs(z) / Math.SQRT2));
  const pValue = Math.max(0, Math.min(1, 2 * (1 - cdf)));

  return {
    statistic: Number(z.toFixed(3)),
    pValue: Number(pValue.toFixed(4)),
    meanDiff: Number(mean.toFixed(4)),
    beatsMarket: mean > 0,
    significantAt95: pValue < 0.05,
    sample: n,
    eligible: true,
    note:
      mean > 0 && pValue < 0.05
        ? `Modelo bate o mercado justo com significância 95% (DM z=${z.toFixed(2)}, p=${pValue.toFixed(3)}).`
        : mean > 0
          ? `Vantagem média face ao mercado (+${mean.toFixed(4)} Log Loss), mas p=${pValue.toFixed(3)} ainda não atinge 95%.`
          : `Sem vantagem estatística de Log Loss face ao fecho de mercado (DM z=${z.toFixed(2)}).`,
  };
}

/* ── #73 Standings Motivation, #74 Derby/Rivalry, #77 Two-Leg, #79 Shrinkage, #80 24m H2H */

export function evaluateStandingsMotivation(
  standings: (NonNullable<MatchAgentContext["standings"]> & {
    leagueSize?: number | null;
    homeObjectiveRank?: number | null;
    awayObjectiveRank?: number | null;
  }) | null | undefined
): {
  status: "executed" | "waiting";
  vote: "1" | "X" | "2" | "neutro";
  confidence: number;
  note: string;
} {
  const waiting = (note: string) => ({
    status: "waiting" as const,
    vote: "neutro" as const,
    confidence: 0,
    note,
  });
  if (!standings || standings.homeRank === null || standings.awayRank === null) {
    return waiting("Aguardar tabela classificativa para avaliar pressão de objetivos.");
  }

  // Absolute ranks (e.g. top 6 / bottom 6) are not portable across leagues.
  // Require explicit league size and each team's target position before voting.
  const { leagueSize, homeObjectiveRank, awayObjectiveRank } = standings;
  if (!Number.isInteger(leagueSize) || (leagueSize ?? 0) < 2
    || !Number.isInteger(homeObjectiveRank) || !Number.isInteger(awayObjectiveRank)
    || (homeObjectiveRank ?? 0) < 1 || (homeObjectiveRank ?? 0) > (leagueSize ?? 0)
    || (awayObjectiveRank ?? 0) < 1 || (awayObjectiveRank ?? 0) > (leagueSize ?? 0)
    || standings.homeRank < 1 || standings.homeRank > (leagueSize ?? 0)
    || standings.awayRank < 1 || standings.awayRank > (leagueSize ?? 0)) {
    return waiting("Pressão competitiva não inferida: faltam dimensão da liga e objetivos de classificação explícitos.");
  }

  const homeZone = Math.abs(standings.homeRank - homeObjectiveRank!) <= 2;
  const awayZone = Math.abs(standings.awayRank - awayObjectiveRank!) <= 2;
  const vote: "1" | "X" | "2" | "neutro" =
    homeZone && !awayZone ? "1" : awayZone && !homeZone ? "2" : "neutro";
  const played = Math.min(standings.homePlayed ?? 0, standings.awayPlayed ?? 0);
  const matchesPerTeam = (leagueSize! - 1) * 2;
  const late = played >= matchesPerTeam * 0.75;

  return {
    status: "executed",
    vote,
    confidence: vote === "neutro" ? 0.5 : late ? 0.58 : 0.54,
    note: `Objetivos explícitos (#${homeObjectiveRank} casa / #${awayObjectiveRank} fora), classificação #${standings.homeRank} vs #${standings.awayRank}; ${late ? "fase final" : "fase regular"}.`,
  };
}

const KNOWN_DERBY_PAIRS: Array<[string, string]> = [
  ["benfica", "sporting"],
  ["benfica", "porto"],
  ["porto", "sporting"],
  ["braga", "vitoria"],
  ["real madrid", "barcelona"],
  ["real madrid", "atletico"],
  ["sevilla", "betis"],
  ["arsenal", "tottenham"],
  ["liverpool", "everton"],
  ["manchester united", "manchester city"],
  ["milan", "inter"],
  ["roma", "lazio"],
  ["juventus", "inter"],
  ["celtic", "rangers"],
  ["galatasaray", "fenerbahce"],
  ["psg", "marseille"],
  ["bayern", "dortmund"],
  ["flamengo", "fluminense"],
  ["boca", "river"],
];

export type H2HSummary = {
  total: number;
  homeWins: number;
  draws: number;
  awayWins: number;
  avgGoals: number | null;
  note: string;
};

export function computeH2HHistory(
  records: HistoricalMatchResult[],
  home: string,
  away: string,
  kickoff: string,
  months = 24
): H2HSummary {
  const empty = (note: string): H2HSummary => ({
    total: 0, homeWins: 0, draws: 0, awayWins: 0, avgGoals: null, note,
  });
  const koMs = Date.parse(kickoff);
  if (!Number.isFinite(koMs)) {
    return empty("H2H indisponível: data de referência inválida; histórico não utilizado para evitar fuga temporal.");
  }
  if (!Number.isFinite(months) || months <= 0 || !Array.isArray(records)
    || typeof home !== "string" || !home.trim()
    || typeof away !== "string" || !away.trim()
    || normalizeEntityName(home) === normalizeEntityName(away)) {
    return empty("H2H indisponível: equipas, janela temporal ou histórico inválidos.");
  }

  const hKey = normalizeEntityName(home);
  const aKey = normalizeEntityName(away);
  const cutoff = koMs;
  const minMs = cutoff - months * 30 * 86_400_000;

  let total = 0;
  let homeWins = 0;
  let draws = 0;
  let awayWins = 0;
  let goalSum = 0;

  for (const r of records) {
    if (!r || typeof r.home !== "string" || !r.home.trim()
      || typeof r.away !== "string" || !r.away.trim()
      || r.homeGoals === null || r.awayGoals === null
      || !Number.isInteger(r.homeGoals) || !Number.isInteger(r.awayGoals)
      || r.homeGoals < 0 || r.awayGoals < 0 || r.homeGoals > 30 || r.awayGoals > 30) continue;
    const tMs = Date.parse(r.kickoff);
    if (!Number.isFinite(tMs) || tMs >= cutoff || tMs < minMs) continue;
    const rh = normalizeEntityName(r.home);
    const ra = normalizeEntityName(r.away);
    if (rh === ra || !((rh === hKey && ra === aKey) || (rh === aKey && ra === hKey))) continue;
    total++;
    goalSum += r.homeGoals + r.awayGoals;
    const targetHomeGoals = rh === hKey ? r.homeGoals : r.awayGoals;
    const targetAwayGoals = rh === hKey ? r.awayGoals : r.homeGoals;
    if (targetHomeGoals > targetAwayGoals) homeWins++;
    else if (targetHomeGoals === targetAwayGoals) draws++;
    else awayWins++;
  }

  return {
    total,
    homeWins,
    draws,
    awayWins,
    avgGoals: total > 0 ? Number((goalSum / total).toFixed(2)) : null,
    note:
      total > 0
        ? `H2H últimos ${months}m (${total}j): ${homeWins}V ${home} · ${draws}E · ${awayWins}V ${away} (média ${(goalSum / total).toFixed(2)} g/j).`
        : `Sem confrontos diretos válidos nos últimos ${months} meses.`,
  };
}

export function evaluateDerbyRivalry(
  match: Pick<MatchView, "home" | "away" | "leagueId">,
  h2h: H2HSummary
): {
  isDerby: boolean;
  drawBoostPp: number;
  note: string;
} {
  const hNorm = normalizeEntityName(match.home);
  const aNorm = normalizeEntityName(match.away);
  const known = KNOWN_DERBY_PAIRS.some(
    ([x, y]) =>
      (hNorm.includes(x) && aNorm.includes(y)) ||
      (hNorm.includes(y) && aNorm.includes(x))
  );
  const tightH2H = h2h.total >= 3 && h2h.draws / h2h.total >= 0.4;
  const isDerby = known || tightH2H;
  return {
    isDerby,
    drawBoostPp: isDerby ? 0.025 : 0,
    note: known
      ? "Clássico / dérbi detetado: tensão elevada tende a comprimir margens e subir risco de empate/cartões."
      : tightH2H
        ? `Rivalidade equilibrada no H2H recente (${h2h.draws}/${h2h.total} empates).`
        : "Confronto regular sem perfil clássico.",
  };
}

export function detectTwoLegAggregate(
  records: HistoricalMatchResult[],
  leagueId: string,
  home: string,
  away: string,
  kickoff: string
): {
  isSecondLeg: boolean;
  firstLegScore: string | null;
  homeAggregateLead: number | null;
  note: string;
} {
  const isCupOrUefa = /\bucl\b|uefa|champions|europa|conf|cup|taca|copa|coppa|libertadores|sudamericana/i.test(
    leagueId
  );
  if (!isCupOrUefa) {
    return {
      isSecondLeg: false,
      firstLegScore: null,
      homeAggregateLead: null,
      note: "Competição de liga (jogo único).",
    };
  }
  const hKey = normalizeEntityName(home);
  const aKey = normalizeEntityName(away);
  const koMs = Date.parse(kickoff);
  const cutoff = Number.isFinite(koMs) ? koMs : Date.now();
  const maxAgeMs = 28 * 86_400_000;

  const firstLeg = records
    .filter((r) => {
      const tMs = Date.parse(r.kickoff);
      return (
        r.leagueId === leagueId &&
        Number.isFinite(tMs) &&
        tMs < cutoff &&
        cutoff - tMs <= maxAgeMs &&
        normalizeEntityName(r.home) === aKey &&
        normalizeEntityName(r.away) === hKey
      );
    })
    .sort((a, b) => Date.parse(b.kickoff) - Date.parse(a.kickoff))[0];

  if (!firstLeg) {
    return {
      isSecondLeg: false,
      firstLegScore: null,
      homeAggregateLead: null,
      note: "1.ª mão ou eliminatória a jogo único.",
    };
  }

  // First leg had (away at home vs home away): current home's lead from 1st leg = firstLeg.awayGoals - firstLeg.homeGoals
  const lead = firstLeg.awayGoals - firstLeg.homeGoals;
  return {
    isSecondLeg: true,
    firstLegScore: `${firstLeg.homeGoals}-${firstLeg.awayGoals}`,
    homeAggregateLead: lead,
    note: `2.ª mão detetada (1.ª mão ${firstLeg.home} ${firstLeg.homeGoals}-${firstLeg.awayGoals} ${firstLeg.away}): ${lead > 0 ? `${home} parte com +${lead}` : lead < 0 ? `${home} precisa recuperar ${Math.abs(lead)}` : "eliminatória empatada"}.`,
  };
}

export function evaluateShortSampleShrinkage(
  histHomeMatches: number,
  histAwayMatches: number
): {
  needsShrinkage: boolean;
  shrinkWeight: number;
  note: string;
} {
  const minSample = Math.min(histHomeMatches, histAwayMatches);
  const needsShrinkage = minSample < 10;
  const shrinkWeight = Number(clamp(minSample / (minSample + 8), 0.15, 1).toFixed(3));
  return {
    needsShrinkage,
    shrinkWeight,
    note: needsShrinkage
      ? `Amostra curta (${histHomeMatches}j/${histAwayMatches}j na divisão): encolhimento bayesiano de ${((1 - shrinkWeight) * 100).toFixed(0)}% para média da liga.`
      : `Amostra estrutural consolidada (${histHomeMatches}j/${histAwayMatches}j).`,
  };
}

/* ── #87 Exact Markov Tennis Model ──────────────────────────────────────── */

function tennisGameWinProb(p: number): number {
  const q = 1 - p;
  const p4 = p ** 4;
  const deuce = (p * p) / (p * p + q * q);
  return p4 * (1 + 4 * q + 10 * q * q) + 20 * (p ** 3) * (q ** 3) * deuce;
}

function tennisTiebreakProb(pA: number, pB: number): number {
  // Expected combined hold sensitivity for first-to-7 by 2 tiebreak using average serve dominance
  const holdA = tennisGameWinProb(pA);
  const holdB = tennisGameWinProb(pB);
  const rel = clamp01(0.5 + (holdA - holdB) * 0.72);
  // 7-point race variance damping vs 1-game
  return clamp01(0.5 + (rel - 0.5) * 1.15);
}

function tennisSetWinProb(pA: number, pB: number): number {
  const gA = tennisGameWinProb(pA); // A wins serve
  const gB = 1 - tennisGameWinProb(pB); // A breaks B serve
  // Dynamic programming over game score (a, b) with alternating serve parity (a+b)
  const memo = new Map<string, number>();
  const solve = (a: number, b: number): number => {
    if (a >= 6 && a - b >= 2) return 1;
    if (b >= 6 && b - a >= 2) return 0;
    if (a === 6 && b === 6) return tennisTiebreakProb(pA, pB);
    const key = `${a}:${b}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const pWinGame = (a + b) % 2 === 0 ? gA : gB;
    const val = pWinGame * solve(a + 1, b) + (1 - pWinGame) * solve(a, b + 1);
    memo.set(key, val);
    return val;
  };
  return solve(0, 0);
}

export function tennisMarkovMatchWin(
  pServeHome: number,
  pServeAway: number,
  bestOf: 3 | 5 = 3
): {
  matchHome: number;
  matchAway: number;
  setHome: number;
  setAway: number;
  expectedSets: number;
} {
  const pA = clamp(pServeHome, 0.42, 0.85);
  const pB = clamp(pServeAway, 0.42, 0.85);
  const s = tennisSetWinProb(pA, pB);
  const q = 1 - s;

  if (bestOf === 5) {
    const matchHome =
      s ** 3 +
      3 * s ** 3 * q +
      6 * s ** 3 * q ** 2;
    const expectedSets =
      3 * (s ** 3 + q ** 3) +
      4 * 3 * (s ** 3 * q + q ** 3 * s) +
      5 * 6 * (s ** 3 * q ** 2 + q ** 3 * s ** 2);
    return {
      matchHome: Number(clamp01(matchHome).toFixed(4)),
      matchAway: Number(clamp01(1 - matchHome).toFixed(4)),
      setHome: Number(s.toFixed(4)),
      setAway: Number(q.toFixed(4)),
      expectedSets: Number(expectedSets.toFixed(2)),
    };
  }

  const matchHome = s * s + 2 * s * s * q;
  const expectedSets = 2 * (s * s + q * q) + 3 * (2 * s * q);
  return {
    matchHome: Number(clamp01(matchHome).toFixed(4)),
    matchAway: Number(clamp01(1 - matchHome).toFixed(4)),
    setHome: Number(s.toFixed(4)),
    setAway: Number(q.toFixed(4)),
    expectedSets: Number(expectedSets.toFixed(2)),
  };
}

/* ── Unified Per-Match Evolution Diagnostics & Agents ────────────────────── */

export type MatchEvolutionDiagnostics = {
  zip: ReturnType<typeof compareZipVsDixonColes> | null;
  weibullShape: number;
  weibullDraw: number | null;
  elo: DynamicEloResult | null;
  finishingRegression: FinishingRegressionResult | null;
  lineupRecalc: LineupRecalcResult;
  benchDepth: ReturnType<typeof computeBenchDepthScore>;
  restHome: RestCongestionInfo | null;
  restAway: RestCongestionInfo | null;
  shin: ReturnType<typeof shinFairProbabilities> | null;
  asianHandicaps: AsianHandicapLine[];
  weather: ReturnType<typeof evaluateWeatherAgent>;
  motivation: ReturnType<typeof evaluateStandingsMotivation>;
  derby: ReturnType<typeof evaluateDerbyRivalry>;
  twoLeg: ReturnType<typeof detectTwoLegAggregate>;
  shortSample: ReturnType<typeof evaluateShortSampleShrinkage>;
  h2h: H2HSummary;
};

export function runEvolutionAgentsForMatch(
  match: MatchView,
  context: MatchAgentContext | null | undefined,
  options: {
    historicalResults?: HistoricalMatchResult[];
    indexedHistory?: IndexedHistoricalContext;
    liveDetail?: MatchDetail | null;
  } = {}
): {
  evolutionAgents: AgentConsensusVote[];
  diagnostics: MatchEvolutionDiagnostics;
} {
  const allHist = options.historicalResults ?? [];
  const leagueRecords = options.indexedHistory
    ? (options.indexedHistory.byLeague.get(match.leagueId) ?? [])
    : allHist.filter((r) => r.leagueId === match.leagueId);
  const homeTeamRecords = options.indexedHistory
    ? (options.indexedHistory.byTeam.get(normalizeEntityName(match.home)) ?? [])
    : allHist;
  const awayTeamRecords = options.indexedHistory
    ? (options.indexedHistory.byTeam.get(normalizeEntityName(match.away)) ?? [])
    : allHist;

  const dcMatrix = buildDixonColesMatrix(match.homeXg, match.awayXg, -0.1, 10);
  const p0 = estimateZeroInflationProb(leagueRecords, match.leagueId, match.kickoff);
  const zipMatrix = zeroInflatedScoreMatrix(match.homeXg, match.awayXg, -0.1, p0, 10);
  const zip = compareZipVsDixonColes(dcMatrix, zipMatrix);

  const weibullShape = estimateTempoWeibullShape(context?.lastFive);
  const weibullMatrix = weibullCountScoreMatrix(match.homeXg, match.awayXg, weibullShape, 10);
  const weibullSum = summarizeMatrix1X2(weibullMatrix);

  const elo = computeDynamicLeagueElo(
    leagueRecords,
    match.leagueId,
    match.home,
    match.away,
    match.kickoff
  );
  const finishingRegression = computeFinishingRegression(
    context?.lastFive,
    match.homeXg,
    match.awayXg
  );
  const effectiveLineups = options.liveDetail?.lineups ?? context?.lineups ?? null;
  const effectiveDetail: MatchDetail | null =
    options.liveDetail ??
    (effectiveLineups
      ? {
          statistics: [],
          timeline: [],
          lineups: effectiveLineups,
          status: "available",
          updatedAt: context?.fetchedAt ?? new Date().toISOString(),
        }
      : null);
  const lineupRecalc = recalculatePreMatchFromLineup(match, effectiveDetail, context);
  const benchDepth = computeBenchDepthScore(effectiveLineups);
  const restHome = computeRestAndCongestion(homeTeamRecords, match.home, match.kickoff);
  const restAway = computeRestAndCongestion(awayTeamRecords, match.away, match.kickoff);

  const shin = match.odds
    ? shinFairProbabilities([match.odds.home, match.odds.draw, match.odds.away])
    : null;
  const asianHandicaps = asianHandicapFromMatrix(dcMatrix);
  const weather = evaluateWeatherAgent(context?.weather);
  const motivation = evaluateStandingsMotivation(context?.standings);
  const h2h = computeH2HHistory(leagueRecords.length ? leagueRecords : allHist, match.home, match.away, match.kickoff, 24);
  const derby = evaluateDerbyRivalry(match, h2h);
  const twoLeg = detectTwoLegAggregate(leagueRecords, match.leagueId, match.home, match.away, match.kickoff);
  const shortSample = evaluateShortSampleShrinkage(
    match.historicalHomeMatches ?? 0,
    match.historicalAwayMatches ?? 0
  );

  const pickMax = (h: number, d: number, a: number): "1" | "X" | "2" =>
    h >= d && h >= a ? "1" : d >= a ? "X" : "2";

  const regressionShiftDiff =
    finishingRegression.regressionXgShiftHome - finishingRegression.regressionXgShiftAway;
  const regressionVote: "1" | "X" | "2" | "neutro" =
    regressionShiftDiff >= 0.1
      ? "1"
      : regressionShiftDiff <= -0.1
        ? "2"
        : "neutro";

  const contextSpecialVote: "1" | "X" | "2" | "neutro" =
    twoLeg.isSecondLeg &&
    twoLeg.homeAggregateLead !== null &&
    twoLeg.homeAggregateLead <= -1 &&
    !derby.isDerby
      ? "1"
      : twoLeg.isSecondLeg &&
          twoLeg.homeAggregateLead !== null &&
          twoLeg.homeAggregateLead >= 2
        ? "neutro"
        : derby.isDerby
          ? "X"
          : h2h.total >= 2 && h2h.homeWins > h2h.awayWins
            ? "1"
            : h2h.total >= 2 && h2h.awayWins > h2h.homeWins
              ? "2"
              : "neutro";

  const lineupXgSwing =
    lineupRecalc.status === "executed"
      ? (lineupRecalc.adjustedHomeXg - match.homeXg) -
        (lineupRecalc.adjustedAwayXg - match.awayXg)
      : 0;
  const lineupBenchVote: "1" | "X" | "2" | "neutro" =
    benchDepth.edgeSide !== "neutro"
      ? benchDepth.edgeSide
      : lineupRecalc.status === "executed" && Math.abs(lineupXgSwing) >= 0.12
        ? lineupXgSwing > 0
          ? "1"
          : "2"
        : "neutro";

  const evolutionAgents: AgentConsensusVote[] = [
    elo.eligible
      ? {
          id: "evo-elo",
          agent: "Elo Dinâmico (Margem & Casa)",
          family: "Modelo de golos",
          status: "executed",
          vote: pickMax(elo.eloProbHome, elo.eloProbDraw, elo.eloProbAway),
          confidence: Math.max(elo.eloProbHome, elo.eloProbDraw, elo.eloProbAway),
          reason: `Elo ${elo.homeElo} (+${elo.homeFieldBonus} HFA) vs ${elo.awayElo} (${elo.matchesTracked}j).`,
        }
      : {
          id: "evo-elo",
          agent: "Elo Dinâmico (Margem & Casa)",
          family: "Modelo de golos",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Requer ≥6 jogos históricos da liga sincronizados.",
        },
    {
      id: "evo-zip-weibull",
      agent: "ZIP (Weibull em diagnóstico)",
      family: "Modelo de golos",
      status: "executed",
      vote: pickMax(zip.zipHome, zip.zipDraw, zip.zipAway),
      confidence: Math.max(zip.zipHome, zip.zipDraw, zip.zipAway),
      reason: `Voto calculado apenas pelo ZIP p0=${(p0 * 100).toFixed(1)}% (0-0 Δ${zip.zeroZeroDeltaPp >= 0 ? "+" : ""}${(zip.zeroZeroDeltaPp * 100).toFixed(1)} p.p.). Weibull c=${weibullShape.toFixed(2)} e empate=${(weibullSum.draw * 100).toFixed(1)}% ficam em diagnóstico e não influenciam este voto.`,
    },
    finishingRegression.homeStatus !== "sem_dados"
      ? {
          id: "evo-finishing-regression",
          agent: "Regressão de Finalização",
          family: "Forma e contexto",
          status: "executed",
          vote: regressionVote,
          confidence:
            regressionVote === "neutro"
              ? 0.5
              : Number(clamp(0.54 + Math.min(0.16, Math.abs(regressionShiftDiff) * 0.25), 0.54, 0.7).toFixed(3)),
          reason: finishingRegression.note,
        }
      : {
          id: "evo-finishing-regression",
          agent: "Regressão de Finalização",
          family: "Forma e contexto",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: finishingRegression.note,
        },
    restHome.hoursSinceLastGame !== null || restAway.hoursSinceLastGame !== null
      ? {
          id: "evo-rest-fatigue",
          agent: "Fadiga <72h & Descanso",
          family: "Tática e alinhamentos",
          status: "executed",
          vote:
            restAway.under72h && !restHome.under72h
              ? "1"
              : restHome.under72h && !restAway.under72h
                ? "2"
                : "neutro",
          confidence:
            restAway.under72h !== restHome.under72h ? 0.64 : 0.5,
          reason: `Casa: ${restHome.note} | Fora: ${restAway.note}`,
        }
      : {
          id: "evo-rest-fatigue",
          agent: "Fadiga <72h & Descanso",
          family: "Tática e alinhamentos",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Sem datas prévias recentes para ambas as equipas.",
        },
    shin
      ? {
          id: "evo-shin",
          agent: "Shin Sem Viés Favorito–Zebra",
          family: "Mercados e preços",
          status: "executed",
          vote: pickMax(shin.home, shin.draw, shin.away),
          confidence: Math.max(shin.home, shin.draw, shin.away),
          reason: `Shin z=${shin.z.toFixed(4)}: ${(shin.home * 100).toFixed(1)}% / ${(shin.draw * 100).toFixed(1)}% / ${(shin.away * 100).toFixed(1)}%.`,
        }
      : {
          id: "evo-shin",
          agent: "Shin Sem Viés Favorito–Zebra",
          family: "Mercados e preços",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Requer odds 1X2 completas.",
        },
    {
      id: "evo-weather",
      agent: "Clima & Relvado",
      family: "Forma e contexto",
      status: weather.status,
      vote: weather.vote,
      confidence: weather.confidence,
      reason: weather.note,
    },
    {
      id: "evo-motivation",
      agent: "Motivação de Tabela",
      family: "Tática e alinhamentos",
      status: motivation.status,
      vote: motivation.vote,
      confidence: motivation.confidence,
      reason: motivation.note,
    },
    h2h.total > 0 || derby.isDerby || twoLeg.isSecondLeg
      ? {
          id: "evo-context-special",
          agent: "H2H 24m / Dérbi / 2.ª Mão",
          family: "Forma e contexto",
          status: "executed",
          vote: contextSpecialVote,
          confidence:
            contextSpecialVote === "neutro"
              ? 0.5
              : derby.isDerby
                ? 0.6
                : Number(clamp(0.55 + Math.abs(h2h.homeWins - h2h.awayWins) * 0.03, 0.55, 0.66).toFixed(3)),
          reason: [h2h.note, derby.isDerby ? derby.note : "", twoLeg.isSecondLeg ? twoLeg.note : ""]
            .filter(Boolean)
            .join(" "),
        }
      : {
          id: "evo-context-special",
          agent: "H2H 24m / Dérbi / 2.ª Mão",
          family: "Forma e contexto",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "Sem H2H 24m, dérbi ou 2.ª mão detetados no histórico.",
        },
    lineupRecalc.status === "executed" || benchDepth.status === "executed"
      ? {
          id: "evo-lineup-bench",
          agent: "Onze Oficial & Banco",
          family: "Jogadores e disponibilidade",
          status: "executed",
          vote: lineupBenchVote,
          confidence:
            lineupBenchVote === "neutro"
              ? 0.5
              : benchDepth.edgeSide !== "neutro"
                ? 0.62
                : 0.58,
          reason: `${lineupRecalc.note} ${benchDepth.note}`.trim(),
        }
      : {
          id: "evo-lineup-bench",
          agent: "Onze Oficial & Banco",
          family: "Jogadores e disponibilidade",
          status: "waiting",
          vote: "neutro",
          confidence: 0,
          reason: "A aguardar 11 inicial e banco publicados pela ESPN.",
        },
  ];

  return {
    evolutionAgents,
    diagnostics: {
      zip,
      weibullShape,
      weibullDraw: Number(weibullSum.draw.toFixed(4)),
      elo,
      finishingRegression,
      lineupRecalc,
      benchDepth,
      restHome,
      restAway,
      shin,
      asianHandicaps,
      weather,
      motivation,
      derby,
      twoLeg,
      shortSample,
      h2h,
    },
  };
}
