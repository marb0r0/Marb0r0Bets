/** Desafio 1 → 1 milhão: múltiplas ≥10 equipas com ≥90% consenso + gestão de banca (Kelly / all-in). */

export const CHALLENGE_1M_KEY = "marb0ro-bets:challenge-1m:v1";
export const CHALLENGE_1M_HISTORY_KEY = "marb0ro-bets:challenge-1m-history:v1";
export const CHALLENGE_TARGET = 1_000_000;
export const CHALLENGE_START_UNITS = 1;
export const MIN_CONSENSUS = 0.90;
export const MIN_CHALLENGE_LEGS = 10;
export const DEFAULT_MAX_CHALLENGE_LEGS = 14;

/** Fração Kelly usada por omissão (quarter Kelly). */
export const DEFAULT_KELLY_FRACTION = 0.25;
/** Cap duro da fração da banca por entrada em modo Kelly. */
export const KELLY_HARD_CAP = 0.05;

export type StakeMode = "kelly" | "allin";

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type ChallengeLeg = {
  id: string;
  sport: string;
  matchId: string;
  match: string;
  league: string;
  market: string;
  selection: string;
  odds: number;
  consensusPct: number;
  probability?: number;
  kickoff?: string;
};

export type ChallengeProposal = {
  id: string;
  kind: "simples" | "multipla";
  legs: ChallengeLeg[];
  combinedOdds: number;
  minConsensus: number;
  avgConsensus: number;
  generatedAt: string;
  rationale: string;
  /** Kelly full / fracionário sugeridos para a odd combinada. */
  kellyFull?: number;
  kellyQuarter?: number;
  suggestedStakePct?: number;
};

export type ChallengeEntry = {
  id: string;
  proposal: ChallengeProposal;
  status: "accepted" | "rejected" | "pending" | "won" | "lost" | "void";
  decidedAt: string;
  stakeUnits: number;
  bankBefore: number;
  bankAfter?: number;
  stakeMode?: StakeMode;
  notes?: string;
};

export type ChallengeState = {
  active: boolean;
  startedAt: string | null;
  bankUnits: number;
  peakUnits: number;
  step: number;
  target: number;
  stakeMode: StakeMode;
  kellyFraction: number;
  currentProposal: ChallengeProposal | null;
  lastMessage: string;
  updatedAt: string;
};

function clampOdds(n: number): number {
  if (!Number.isFinite(n) || n <= 1) return 0;
  return Math.round(n * 1000) / 1000;
}

function clamp01(x: number): number {
  if (!Number.isFinite(x)) return 0;
  return Math.max(0, Math.min(1, x));
}

/**
 * Kelly binário clássico: f* = (p*o - 1) / (o - 1).
 * Devolve 0 se sem value ou inputs inválidos.
 */
export function kellyFraction(p: number, odd: number, k = 1): number {
  if (!(p > 0 && p < 1) || !(odd > 1)) return 0;
  const fStar = (p * odd - 1) / (odd - 1);
  if (!(fStar > 0) || !Number.isFinite(fStar)) return 0;
  return Math.min(KELLY_HARD_CAP, Math.max(0, k * fStar));
}

/** Probabilidade conjunta aproximada (independência) a partir do consenso das pernas. */
export function jointProbabilityFromLegs(legs: ChallengeLeg[]): number {
  if (!legs.length) return 0;
  let p = 1;
  for (const leg of legs) {
    const pi = clamp01(leg.probability ?? leg.consensusPct);
    p *= pi > 0 ? pi : 0;
  }
  return clamp01(p);
}

export function enrichProposalWithKelly(
  proposal: ChallengeProposal,
  kellyK = DEFAULT_KELLY_FRACTION
): ChallengeProposal {
  const p = jointProbabilityFromLegs(proposal.legs);
  const full = kellyFraction(p, proposal.combinedOdds, 1);
  const quarter = kellyFraction(p, proposal.combinedOdds, kellyK);
  return {
    ...proposal,
    kellyFull: full,
    kellyQuarter: quarter,
    suggestedStakePct: quarter,
    rationale:
      proposal.rationale +
      ` · Kelly¼ ${(quarter * 100).toFixed(2)}%` +
      (full > 0 ? ` (full ${(full * 100).toFixed(1)}%)` : ""),
  };
}

export function defaultChallengeState(): ChallengeState {
  return {
    active: false,
    startedAt: null,
    bankUnits: CHALLENGE_START_UNITS,
    peakUnits: CHALLENGE_START_UNITS,
    step: 0,
    target: CHALLENGE_TARGET,
    stakeMode: "kelly",
    kellyFraction: DEFAULT_KELLY_FRACTION,
    currentProposal: null,
    lastMessage: "",
    updatedAt: new Date().toISOString(),
  };
}

export function loadChallengeState(storage: SimpleStorage): ChallengeState {
  try {
    const raw = storage.getItem(CHALLENGE_1M_KEY);
    if (!raw) return defaultChallengeState();
    const p = JSON.parse(raw) as Partial<ChallengeState>;
    const mode: StakeMode = p.stakeMode === "allin" ? "allin" : "kelly";
    const kf =
      Number.isFinite(Number(p.kellyFraction)) && Number(p.kellyFraction) > 0
        ? Math.min(1, Number(p.kellyFraction))
        : DEFAULT_KELLY_FRACTION;
    return {
      ...defaultChallengeState(),
      ...p,
      bankUnits: Number.isFinite(Number(p.bankUnits)) ? Number(p.bankUnits) : CHALLENGE_START_UNITS,
      peakUnits: Number.isFinite(Number(p.peakUnits)) ? Number(p.peakUnits) : CHALLENGE_START_UNITS,
      step: Number.isFinite(Number(p.step)) ? Number(p.step) : 0,
      target: Number.isFinite(Number(p.target)) ? Number(p.target) : CHALLENGE_TARGET,
      stakeMode: mode,
      kellyFraction: kf,
      currentProposal: p.currentProposal ?? null,
      lastMessage: typeof p.lastMessage === "string" ? p.lastMessage : "",
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString(),
    };
  } catch {
    return defaultChallengeState();
  }
}

export function saveChallengeState(
  storage: SimpleStorage,
  state: ChallengeState,
  opts?: { preserveUpdatedAt?: boolean }
): ChallengeState {
  const preservedTime =
    opts?.preserveUpdatedAt &&
    typeof state.updatedAt === "string" &&
    Number.isFinite(Date.parse(state.updatedAt))
      ? state.updatedAt
      : new Date().toISOString();
  const next: ChallengeState = {
    ...state,
    bankUnits: Math.max(0, Number(state.bankUnits) || 0),
    peakUnits: Math.max(Number(state.peakUnits) || 0, Number(state.bankUnits) || 0),
    updatedAt: preservedTime,
  };
  try {
    storage.setItem(CHALLENGE_1M_KEY, JSON.stringify(next));
  } catch {
    /* storage */
  }
  return next;
}

export function loadChallengeHistory(storage: SimpleStorage): ChallengeEntry[] {
  try {
    const parsed = JSON.parse(storage.getItem(CHALLENGE_1M_HISTORY_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e) => e && typeof e.id === "string").slice(-500) as ChallengeEntry[];
  } catch {
    return [];
  }
}

export function saveChallengeHistory(storage: SimpleStorage, entries: ChallengeEntry[]): ChallengeEntry[] {
  const next = entries.slice(-500);
  try {
    storage.setItem(CHALLENGE_1M_HISTORY_KEY, JSON.stringify(next));
  } catch {
    /* storage */
  }
  return next;
}

export function appendChallengeEntry(storage: SimpleStorage, entry: ChallengeEntry): ChallengeEntry[] {
  const current = loadChallengeHistory(storage);
  if (current.some((e) => e.id === entry.id)) return current;
  return saveChallengeHistory(storage, [...current, entry]);
}

export type RawChallengeCandidate = {
  id: string;
  sport: string;
  matchId: string;
  match: string;
  league: string;
  market: string;
  selection: string;
  odds: number;
  consensusPct: number;
  probability?: number;
  kickoff?: string;
};

export function normalizeConsensus(pct: number): number {
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  return pct > 1 ? pct / 100 : pct;
}

export function filterHighConsensus(
  candidates: RawChallengeCandidate[],
  minConsensus = MIN_CONSENSUS
): RawChallengeCandidate[] {
  return candidates
    .map((c) => ({
      ...c,
      consensusPct: normalizeConsensus(c.consensusPct),
      odds: clampOdds(c.odds),
    }))
    .filter(
      (c) =>
        c.consensusPct >= minConsensus &&
        c.odds > 1.01 &&
        Boolean(c.matchId) &&
        Boolean(c.selection)
    )
    .sort((a, b) => b.consensusPct - a.consensusPct || b.odds - a.odds);
}

function legFromCandidate(c: RawChallengeCandidate): ChallengeLeg {
  return {
    id: c.id,
    sport: c.sport,
    matchId: c.matchId,
    match: c.match,
    league: c.league,
    market: c.market,
    selection: c.selection,
    odds: c.odds,
    consensusPct: c.consensusPct,
    probability: c.probability ?? c.consensusPct,
    kickoff: c.kickoff,
  };
}

function extractTeams(match: string): string[] {
  return String(match || "")
    .toLowerCase()
    .split(/\s+(?:vs\.?|v\.?|@|-)\s+/i)
    .map((part) => part.replace(/[^a-z0-9\u00c0-\u024f]+/gi, " ").trim())
    .filter((part) => part.length >= 2);
}

function isIndependent(
  a: { matchId: string; match?: string },
  b: { matchId: string; match?: string }
): boolean {
  if (a.matchId === b.matchId) return false;
  if (a.match && b.match) {
    const teamsA = extractTeams(a.match);
    const teamsB = extractTeams(b.match);
    if (teamsA.length && teamsB.length && teamsA.some((t) => teamsB.includes(t))) {
      return false;
    }
  }
  return true;
}

function pickIndependentLegs(
  ordered: RawChallengeCandidate[],
  maxLegs: number
): ChallengeLeg[] {
  const legs: ChallengeLeg[] = [];
  for (const c of ordered) {
    if (legs.length >= maxLegs) break;
    if (legs.every((l) => isIndependent(l, c))) {
      legs.push(legFromCandidate(c));
    }
  }
  return legs;
}

export function buildChallengeProposal(
  candidates: RawChallengeCandidate[],
  opts?: {
    preferMulti?: boolean;
    minLegs?: number;
    maxLegs?: number;
    minConsensus?: number;
    seed?: number;
    excludeIds?: string[];
    kellyK?: number;
  }
): ChallengeProposal | null {
  const minConsensusThreshold = opts?.minConsensus ?? MIN_CONSENSUS;
  const pool = filterHighConsensus(candidates, minConsensusThreshold);
  if (!pool.length) return null;

  const minLegs = Math.max(1, opts?.minLegs ?? MIN_CHALLENGE_LEGS);
  const maxLegs = Math.max(minLegs, opts?.maxLegs ?? Math.max(DEFAULT_MAX_CHALLENGE_LEGS, minLegs));
  const exclude = new Set(opts?.excludeIds ?? []);
  const seed = Math.abs(Math.trunc(opts?.seed ?? Date.now()));
  const kellyK = opts?.kellyK ?? DEFAULT_KELLY_FRACTION;

  const rotateAndOrder = (arr: RawChallengeCandidate[], s: number) => {
    if (arr.length <= 1) return arr;
    const offset = s % arr.length;
    const rotated = [...arr.slice(offset), ...arr.slice(0, offset)];
    // Move non-excluded items ahead while preserving seed order when full pool is needed
    if (!exclude.size) return rotated;
    const fresh = rotated.filter((c) => !exclude.has(c.id));
    const prev = rotated.filter((c) => exclude.has(c.id));
    return [...fresh, ...prev];
  };

  // Prefer fresh candidates first; if excluding all previous legs drops below minLegs,
  // still reach >= minLegs by pulling from rotated full pool (all >= minConsensusThreshold).
  const freshPool = pool.filter((c) => !exclude.has(c.id));
  const freshOffset = freshPool.length ? seed % freshPool.length : 0;
  const rotatedFresh =
    freshPool.length > 1
      ? [...freshPool.slice(freshOffset), ...freshPool.slice(0, freshOffset)]
      : freshPool;
  let legs = pickIndependentLegs(rotatedFresh, maxLegs);

  if (legs.length < minLegs) {
    const fullOrdered = rotateAndOrder(pool, seed);
    legs = pickIndependentLegs(fullOrdered, maxLegs);
  }

  if (legs.length < minLegs) {
    return null;
  }

  const kind: ChallengeProposal["kind"] = legs.length >= 2 ? "multipla" : "simples";
  const combinedOdds = clampOdds(legs.reduce((acc, l) => acc * l.odds, 1));
  const minLegConsensus = Math.min(...legs.map((l) => l.consensusPct));
  const avgConsensus = legs.reduce((s, l) => s + l.consensusPct, 0) / legs.length;

  return enrichProposalWithKelly(
    {
      id: `prop:${kind === "multipla" ? "multi" : "single"}:${legs.length}:${legs.map((l) => l.id).slice(0, 4).join("+")}:${seed}`,
      kind,
      legs,
      combinedOdds,
      minConsensus: minLegConsensus,
      avgConsensus,
      generatedAt: new Date().toISOString(),
      rationale:
        kind === "multipla"
          ? `Múltipla ${legs.length} equipas · consenso mín. ${(minLegConsensus * 100).toFixed(0)}% (média ${(avgConsensus * 100).toFixed(1)}%) · odd ${combinedOdds.toFixed(2)}`
          : `Simples · ${legs[0].sport} · consenso ${(legs[0].consensusPct * 100).toFixed(0)}% · odd ${legs[0].odds.toFixed(2)}`,
    },
    kellyK
  );
}

export function computeStakeUnits(
  bank: number,
  proposal: ChallengeProposal,
  mode: StakeMode,
  kellyK: number
): number {
  if (!(bank > 0)) return 0;
  if (mode === "allin") return bank;
  const p = jointProbabilityFromLegs(proposal.legs);
  const f = kellyFraction(p, proposal.combinedOdds, kellyK);
  if (f <= 0) {
    // Sem value Kelly: stake mínima simbólica 1% para o desafio continuar
    return Math.max(0.01, Math.min(bank, bank * 0.01));
  }
  const stake = bank * f;
  return Math.max(0.01, Math.min(bank, Number(stake.toFixed(4))));
}

export function startChallenge(
  storage: SimpleStorage,
  opts?: { stakeMode?: StakeMode; kellyFraction?: number }
): ChallengeState {
  return saveChallengeState(storage, {
    ...defaultChallengeState(),
    active: true,
    startedAt: new Date().toISOString(),
    stakeMode: opts?.stakeMode ?? "kelly",
    kellyFraction: opts?.kellyFraction ?? DEFAULT_KELLY_FRACTION,
    lastMessage:
      (opts?.stakeMode ?? "kelly") === "kelly"
        ? "Desafio iniciado (1 u.) · modo Quarter Kelly. Meta: 1 000 000."
        : "Desafio iniciado (1 u.) · modo all-in progressivo. Meta: 1 000 000.",
  });
}

export function setStakeMode(storage: SimpleStorage, mode: StakeMode): ChallengeState {
  const current = loadChallengeState(storage);
  return saveChallengeState(storage, {
    ...current,
    stakeMode: mode,
    lastMessage: mode === "kelly" ? "Modo: Quarter Kelly." : "Modo: all-in progressivo.",
  });
}

export function resetChallenge(storage: SimpleStorage): ChallengeState {
  return saveChallengeState(storage, {
    ...defaultChallengeState(),
    lastMessage: "Desafio reiniciado.",
  });
}

export function setCurrentProposal(
  storage: SimpleStorage,
  proposal: ChallengeProposal | null,
  message?: string
): ChallengeState {
  const current = loadChallengeState(storage);
  return saveChallengeState(storage, {
    ...current,
    currentProposal: proposal,
    lastMessage: message ?? current.lastMessage,
  });
}

export function acceptCurrentProposal(storage: SimpleStorage): {
  state: ChallengeState;
  entry: ChallengeEntry | null;
  message: string;
} {
  const state = loadChallengeState(storage);
  if (!state.active) {
    return { state, entry: null, message: "Inicia o desafio primeiro." };
  }
  if (!state.currentProposal) {
    return { state, entry: null, message: "Não há proposta para aceitar." };
  }
  if (
    state.stakeMode === "allin" &&
    loadChallengeHistory(storage).some((e) => e.status === "accepted" && e.stakeMode === "allin")
  ) {
    return {
      state,
      entry: null,
      message: "Já tens uma entrada all-in aberta. Liquida-a primeiro antes de aceitar outra.",
    };
  }
  if (state.bankUnits <= 0) {
    return {
      state: saveChallengeState(storage, {
        ...state,
        active: false,
        lastMessage: "Banca a zero — desafio terminado.",
      }),
      entry: null,
      message: "Banca a zero.",
    };
  }

  const stakeUnits = computeStakeUnits(
    state.bankUnits,
    state.currentProposal,
    state.stakeMode,
    state.kellyFraction
  );

  const entry: ChallengeEntry = {
    id: `entry:${state.currentProposal.id}:${Date.now()}`,
    proposal: state.currentProposal,
    status: "accepted",
    decidedAt: new Date().toISOString(),
    stakeUnits,
    bankBefore: state.bankUnits,
    stakeMode: state.stakeMode,
    notes: "Entrada registada no desafio 1→1M",
  };
  appendChallengeEntry(storage, entry);

  const next = saveChallengeState(storage, {
    ...state,
    step: state.step + 1,
    currentProposal: null,
    lastMessage: `Entrada #${state.step + 1} aceite · ${state.currentProposal.kind} @ ${state.currentProposal.combinedOdds.toFixed(2)} · stake ${stakeUnits.toFixed(4)} u. (${state.stakeMode})`,
  });

  return { state: next, entry, message: next.lastMessage };
}

export function rejectCurrentProposal(storage: SimpleStorage): ChallengeState {
  const state = loadChallengeState(storage);
  if (!state.currentProposal) return state;
  const entry: ChallengeEntry = {
    id: `reject:${state.currentProposal.id}:${Date.now()}`,
    proposal: state.currentProposal,
    status: "rejected",
    decidedAt: new Date().toISOString(),
    stakeUnits: 0,
    bankBefore: state.bankUnits,
    stakeMode: state.stakeMode,
  };
  appendChallengeEntry(storage, entry);
  return saveChallengeState(storage, {
    ...state,
    currentProposal: null,
    lastMessage: "Proposta recusada. Podes regenerar outra.",
  });
}

/**
 * Liquidação: em modo Kelly a banca sobe/desce pelo stake;
 * em all-in lost → 0 e won → stake * odd.
 */
export function settleChallengeEntry(
  storage: SimpleStorage,
  entryId: string,
  outcome: "won" | "lost" | "void"
): ChallengeState {
  const history = loadChallengeHistory(storage);
  const target = history.find((e) => e.id === entryId && e.status === "accepted");
  if (!target) return loadChallengeState(storage);

  const appliedOdds = target.proposal.combinedOdds;
  const stake = target.stakeUnits;
  const bankBefore = target.bankBefore;
  const mode: StakeMode = target.stakeMode === "allin" ? "allin" : "kelly";

  const nextHistory = history.map((e) =>
    e.id === entryId && e.status === "accepted" ? { ...e, status: outcome } : e
  );
  saveChallengeHistory(storage, nextHistory);

  const state = loadChallengeState(storage);
  let bank = state.bankUnits;

  if (outcome === "void") {
    bank = mode === "allin" ? (state.bankUnits > 0 ? state.bankUnits : bankBefore) : state.bankUnits;
  } else if (mode === "allin") {
    bank = outcome === "won" ? stake * appliedOdds : 0;
  } else {
    // Kelly: aplicar apenas o P&L incremental sobre state.bankUnits atual
    // para que múltiplas entradas concorrentes não sobrescrevam o saldo umas das outras.
    const pnl = outcome === "won" ? stake * (appliedOdds - 1) : -stake;
    bank = Math.max(0, state.bankUnits + pnl);
  }

  const reached = bank >= state.target;
  const ruined = bank <= 0;
  return saveChallengeState(storage, {
    ...state,
    bankUnits: bank,
    peakUnits: Math.max(state.peakUnits, bank),
    active: reached || ruined ? false : state.active,
    lastMessage: reached
      ? `Meta atingida: ${bank.toFixed(2)} unidades!`
      : ruined
        ? "Banca a zero — desafio terminado. Podes reiniciar."
        : outcome === "won"
          ? `Vitória! Nova banca: ${bank.toFixed(4)} u.`
          : outcome === "lost"
            ? `Derrota. Nova banca: ${bank.toFixed(4)} u.`
            : "Entrada anulada.",
  });
}

export function formatUnits(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}k`;
  if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  return n.toFixed(4).replace(/\.?0+$/, "");
}

export function progressPct(bank: number, target = CHALLENGE_TARGET): number {
  if (target <= 0) return 0;
  return Math.min(100, Math.max(0, (bank / target) * 100));
}

export type ProposalFairStats = {
  jointProbability: number;
  fairCombinedOdds: number | null;
  expectedValue: number | null;
  edgePp: number | null;
};

export function evaluateProposalFairStats(proposal: ChallengeProposal): ProposalFairStats {
  const jointProbability = jointProbabilityFromLegs(proposal.legs);
  if (!(jointProbability > 0) || !(proposal.combinedOdds > 1)) {
    return { jointProbability, fairCombinedOdds: null, expectedValue: null, edgePp: null };
  }
  const fairCombinedOdds = Number((1 / Math.max(0.0001, jointProbability)).toFixed(2));
  const expectedValue = jointProbability * proposal.combinedOdds - 1;
  const edgePp = (jointProbability - 1 / proposal.combinedOdds) * 100;
  return { jointProbability, fairCombinedOdds, expectedValue, edgePp };
}

export type ChallengeScoreSourceMatch = {
  id: string;
  home: string;
  away: string;
  kickoff: string;
  phase: "pre" | "in" | "post";
  homeScore: number | null;
  awayScore: number | null;
};

export type ChallengeScoreSourceMultiSport = {
  id: string;
  sport: string;
  home: string;
  away: string;
  start: string;
  phase: "pre" | "in" | "post";
  homeScore: string | null;
  awayScore: string | null;
};

export type ChallengeScoreSourceHistorical = {
  home: string;
  away: string;
  kickoff: string;
  homeGoals: number;
  awayGoals: number;
};

export type ChallengeSettlementSources = {
  matches?: ChallengeScoreSourceMatch[];
  multiSportEvents?: ChallengeScoreSourceMultiSport[];
  historicalResults?: ChallengeScoreSourceHistorical[];
};

export type ChallengeLegStatus = "pending" | "won" | "lost" | "void";

function normChallengeTeam(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function evaluateFootballScoreForMarket(
  market: string,
  homeGoals: number,
  awayGoals: number
): ChallengeLegStatus {
  const clean = market
    .trim()
    .replace(/\s*·.*$/, "")
    .replace(/\s*\(ESPN\)\s*$/i, "")
    .trim();
  const total = homeGoals + awayGoals;
  const bothScored = homeGoals > 0 && awayGoals > 0;
  const upper = clean.toUpperCase();

  if (upper === "1") return homeGoals > awayGoals ? "won" : "lost";
  if (upper === "2") return awayGoals > homeGoals ? "won" : "lost";
  if (upper === "X") return homeGoals === awayGoals ? "won" : "lost";
  if (upper === "1X") return homeGoals >= awayGoals ? "won" : "lost";
  if (upper === "X2") return awayGoals >= homeGoals ? "won" : "lost";
  if (upper === "12") return homeGoals !== awayGoals ? "won" : "lost";
  if (/^Casa\s*(?:0\.0\s*)?\(?DNB\)?$/i.test(clean)) {
    return homeGoals > awayGoals ? "won" : homeGoals === awayGoals ? "void" : "lost";
  }
  if (/^Fora\s*(?:0\.0\s*)?\(?DNB\)?$/i.test(clean)) {
    return awayGoals > homeGoals ? "won" : homeGoals === awayGoals ? "void" : "lost";
  }
  const ahMatch = clean.match(/^(Casa|Fora)\s*([+-]\d+(?:[.,]\d+)?)\s*\(?AH\)?$/i);
  if (ahMatch) {
    const line = Number(ahMatch[2].replace(",", "."));
    if (Number.isFinite(line)) {
      const margin = (ahMatch[1].toLowerCase() === "casa" ? homeGoals - awayGoals : awayGoals - homeGoals) + line;
      if (Math.abs(margin) < 1e-6) return "void";
      return margin > 0 ? "won" : "lost";
    }
  }

  const ouMatch = clean.match(/^(Over|Under)\s+(\d+(?:[.,]\d+)?)/i);
  if (ouMatch) {
    const line = Number(ouMatch[2].replace(",", "."));
    if (Number.isFinite(line)) {
      if (ouMatch[1].toLowerCase() === "over") return total > line ? "won" : total === line ? "void" : "lost";
      return total < line ? "won" : total === line ? "void" : "lost";
    }
  }
  if (/BTTS\s*[—-]\s*Sim/i.test(clean)) return bothScored ? "won" : "lost";
  if (/BTTS\s*[—-]\s*N[ãa]o/i.test(clean)) return !bothScored ? "won" : "lost";
  if (/^Casa\s*\+1\b/i.test(clean)) return homeGoals >= awayGoals ? "won" : "lost";
  if (/^Fora\s*\+1\b/i.test(clean)) return awayGoals >= homeGoals ? "won" : "lost";
  if (/^Casa over 0[.,]5$/i.test(clean)) return homeGoals >= 1 ? "won" : "lost";
  if (/^Fora over 0[.,]5$/i.test(clean)) return awayGoals >= 1 ? "won" : "lost";
  if (/^Casa over 1[.,]5$/i.test(clean)) return homeGoals >= 2 ? "won" : "lost";
  if (/^Fora over 1[.,]5$/i.test(clean)) return awayGoals >= 2 ? "won" : "lost";
  if (/^Casa sem sofrer$/i.test(clean)) return awayGoals === 0 ? "won" : "lost";
  if (/^Fora sem sofrer$/i.test(clean)) return homeGoals === 0 ? "won" : "lost";
  if (/^Casa vence sem sofrer$/i.test(clean)) return homeGoals > awayGoals && awayGoals === 0 ? "won" : "lost";
  if (/^Fora vence sem sofrer$/i.test(clean)) return awayGoals > homeGoals && homeGoals === 0 ? "won" : "lost";
  return "pending";
}

export function resolveChallengeLegOutcome(
  leg: ChallengeLeg,
  sources: ChallengeSettlementSources
): ChallengeLegStatus {
  if (leg.sport === "football") {
    const m = sources.matches?.find((item) => item.id === leg.matchId);
    if (m && m.phase === "post" && m.homeScore !== null && m.awayScore !== null) {
      return evaluateFootballScoreForMarket(leg.market, m.homeScore, m.awayScore);
    }
    if (sources.historicalResults?.length) {
      const teams = extractTeams(leg.match).map(normChallengeTeam);
      const legKick = leg.kickoff ? Date.parse(leg.kickoff) : NaN;
      if (teams.length >= 2) {
        const matchHist = sources.historicalResults.find((hr) => {
          const hNorm = normChallengeTeam(hr.home);
          const aNorm = normChallengeTeam(hr.away);
          if (hNorm !== teams[0] || aNorm !== teams[1]) return false;
          if (Number.isFinite(legKick)) {
            const hrKick = Date.parse(hr.kickoff);
            if (Number.isFinite(hrKick) && Math.abs(hrKick - legKick) > 18 * 3600_000) {
              return false;
            }
          }
          return true;
        });
        if (matchHist) {
          return evaluateFootballScoreForMarket(leg.market, matchHist.homeGoals, matchHist.awayGoals);
        }
      }
    }
    return "pending";
  }

  const ev = sources.multiSportEvents?.find(
    (item) => String(item.id) === leg.matchId && item.sport === leg.sport
  );
  if (!ev || ev.phase !== "post" || ev.homeScore === null || ev.awayScore === null) {
    return "pending";
  }
  const h = Number(ev.homeScore);
  const a = Number(ev.awayScore);
  if (!Number.isFinite(h) || !Number.isFinite(a)) return "pending";
  if (h === a) return "void";

  const isHomeSide =
    leg.id.endsWith(":home") ||
    normChallengeTeam(leg.selection) === normChallengeTeam(ev.home);
  const isAwaySide =
    leg.id.endsWith(":away") ||
    normChallengeTeam(leg.selection) === normChallengeTeam(ev.away);

  if (isHomeSide && !isAwaySide) return h > a ? "won" : "lost";
  if (isAwaySide && !isHomeSide) return a > h ? "won" : "lost";
  return "pending";
}

export type ChallengeOpenEntryProgress = {
  won: number;
  lost: number;
  voidCount: number;
  pending: number;
  legStatuses: ChallengeLegStatus[];
};

export function summarizeOpenEntryProgress(
  entry: ChallengeEntry,
  sources: ChallengeSettlementSources
): ChallengeOpenEntryProgress {
  const legStatuses = entry.proposal.legs.map((leg) => resolveChallengeLegOutcome(leg, sources));
  let won = 0;
  let lost = 0;
  let voidCount = 0;
  let pending = 0;
  for (const s of legStatuses) {
    if (s === "won") won++;
    else if (s === "lost") lost++;
    else if (s === "void") voidCount++;
    else pending++;
  }
  return { won, lost, voidCount, pending, legStatuses };
}

export function autoSettleChallengeEntries(
  storage: SimpleStorage,
  sources: ChallengeSettlementSources
): { state: ChallengeState; settledCount: number; won: number; lost: number; voidCount: number } {
  const history = loadChallengeHistory(storage);
  let state = loadChallengeState(storage);
  let settledCount = 0;
  let won = 0;
  let lost = 0;
  let voidCount = 0;

  for (const entry of history) {
    if (entry.status !== "accepted") continue;
    const prog = summarizeOpenEntryProgress(entry, sources);

    if (prog.lost > 0) {
      state = settleChallengeEntry(storage, entry.id, "lost");
      settledCount++;
      lost++;
      continue;
    }

    if (prog.pending === 0 && entry.proposal.legs.length > 0) {
      if (prog.won === 0) {
        state = settleChallengeEntry(storage, entry.id, "void");
        settledCount++;
        voidCount++;
      } else {
        if (prog.voidCount > 0) {
          // Adjust combinedOdds for void legs before payout settlement
          const effectiveOdds = clampOdds(
            entry.proposal.legs.reduce(
              (acc, leg, idx) => (prog.legStatuses[idx] === "won" ? acc * leg.odds : acc),
              1
            )
          );
          if (effectiveOdds > 1) {
            const latestHist = loadChallengeHistory(storage).map((e) =>
              e.id === entry.id
                ? {
                    ...e,
                    proposal: { ...e.proposal, combinedOdds: effectiveOdds },
                  }
                : e
            );
            saveChallengeHistory(storage, latestHist);
          }
        }
        state = settleChallengeEntry(storage, entry.id, "won");
        settledCount++;
        won++;
      }
    }
  }

  return { state, settledCount, won, lost, voidCount };
}

