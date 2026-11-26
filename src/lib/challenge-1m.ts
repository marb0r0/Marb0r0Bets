/** Desafio 1 → 1 milhão: propostas de apostas com consenso ≥75% (simples ou múltiplas). */

export const CHALLENGE_1M_KEY = "marb0ro-bets:challenge-1m:v1";
export const CHALLENGE_1M_HISTORY_KEY = "marb0ro-bets:challenge-1m-history:v1";
export const CHALLENGE_TARGET = 1_000_000;
export const CHALLENGE_START_UNITS = 1;
export const MIN_CONSENSUS = 0.75;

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
};

export type ChallengeEntry = {
  id: string;
  proposal: ChallengeProposal;
  status: "accepted" | "rejected" | "pending" | "won" | "lost" | "void";
  decidedAt: string;
  /** Unidades apostadas neste passo (normalmente = banca atual no all-in progressivo). */
  stakeUnits: number;
  /** Banca após aceitar (antes do resultado). */
  bankBefore: number;
  bankAfter?: number;
  notes?: string;
};

export type ChallengeState = {
  active: boolean;
  startedAt: string | null;
  bankUnits: number;
  peakUnits: number;
  step: number;
  target: number;
  currentProposal: ChallengeProposal | null;
  lastMessage: string;
  updatedAt: string;
};

function clampOdds(n: number): number {
  if (!Number.isFinite(n) || n <= 1) return 0;
  return Math.round(n * 1000) / 1000;
}

export function defaultChallengeState(): ChallengeState {
  return {
    active: false,
    startedAt: null,
    bankUnits: CHALLENGE_START_UNITS,
    peakUnits: CHALLENGE_START_UNITS,
    step: 0,
    target: CHALLENGE_TARGET,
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
    return {
      ...defaultChallengeState(),
      ...p,
      bankUnits: Number.isFinite(Number(p.bankUnits)) ? Number(p.bankUnits) : CHALLENGE_START_UNITS,
      peakUnits: Number.isFinite(Number(p.peakUnits)) ? Number(p.peakUnits) : CHALLENGE_START_UNITS,
      step: Number.isFinite(Number(p.step)) ? Number(p.step) : 0,
      target: Number.isFinite(Number(p.target)) ? Number(p.target) : CHALLENGE_TARGET,
      currentProposal: p.currentProposal ?? null,
      lastMessage: typeof p.lastMessage === "string" ? p.lastMessage : "",
      updatedAt: typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString(),
    };
  } catch {
    return defaultChallengeState();
  }
}

export function saveChallengeState(storage: SimpleStorage, state: ChallengeState): ChallengeState {
  const next: ChallengeState = {
    ...state,
    bankUnits: Math.max(0, state.bankUnits),
    peakUnits: Math.max(state.peakUnits, state.bankUnits),
    updatedAt: new Date().toISOString(),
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

/** Candidato bruto vindo de futebol ou multi-desporto. */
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
        c.matchId &&
        c.selection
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
    probability: c.probability,
    kickoff: c.kickoff,
  };
}

/** Evita correlacionar o mesmo jogo/liga na mesma múltipla. */
function isIndependent(a: RawChallengeCandidate, b: RawChallengeCandidate): boolean {
  if (a.matchId === b.matchId) return false;
  if (a.sport === b.sport && a.league === b.league) {
    // mesma competição no mesmo dia: ainda ok se jogos diferentes, mas preferimos desportos distintos
  }
  return true;
}

/**
 * Gera proposta simples ou múltipla (2–3 pernas) a partir de candidatos ≥75%.
 * `seed` permite regenerar outra combinação.
 */
export function buildChallengeProposal(
  candidates: RawChallengeCandidate[],
  opts?: { preferMulti?: boolean; seed?: number; excludeIds?: string[] }
): ChallengeProposal | null {
  const exclude = new Set(opts?.excludeIds ?? []);
  const pool = filterHighConsensus(candidates).filter((c) => !exclude.has(c.id));
  if (!pool.length) return null;

  const seed = opts?.seed ?? Date.now();
  const rotate = (arr: RawChallengeCandidate[]) => {
    if (arr.length <= 1) return arr;
    const offset = seed % arr.length;
    return [...arr.slice(offset), ...arr.slice(0, offset)];
  };

  const ranked = rotate(pool);

  // Preferir múltipla quando há ≥2 candidatos independentes e preferMulti
  const preferMulti = opts?.preferMulti !== false && ranked.length >= 2;
  if (preferMulti) {
    const legs: ChallengeLeg[] = [];
    for (const c of ranked) {
      if (legs.length >= 3) break;
      if (legs.every((l) => isIndependent(l as unknown as RawChallengeCandidate, c))) {
        legs.push(legFromCandidate(c));
      }
    }
    if (legs.length >= 2) {
      const combinedOdds = clampOdds(legs.reduce((acc, l) => acc * l.odds, 1));
      const minConsensus = Math.min(...legs.map((l) => l.consensusPct));
      const avgConsensus = legs.reduce((s, l) => s + l.consensusPct, 0) / legs.length;
      return {
        id: `prop:multi:${legs.map((l) => l.id).join("+")}:${seed}`,
        kind: "multipla",
        legs,
        combinedOdds,
        minConsensus,
        avgConsensus,
        generatedAt: new Date().toISOString(),
        rationale: `Múltipla ${legs.length}x · consenso mínimo ${(minConsensus * 100).toFixed(0)}% · odd combinada ${combinedOdds.toFixed(2)}`,
      };
    }
  }

  const best = ranked[0];
  const leg = legFromCandidate(best);
  return {
    id: `prop:single:${leg.id}:${seed}`,
    kind: "simples",
    legs: [leg],
    combinedOdds: leg.odds,
    minConsensus: leg.consensusPct,
    avgConsensus: leg.consensusPct,
    generatedAt: new Date().toISOString(),
    rationale: `Simples · ${leg.sport} · consenso ${(leg.consensusPct * 100).toFixed(0)}% · odd ${leg.odds.toFixed(2)}`,
  };
}

export function startChallenge(storage: SimpleStorage): ChallengeState {
  const state = saveChallengeState(storage, {
    ...defaultChallengeState(),
    active: true,
    startedAt: new Date().toISOString(),
    lastMessage: "Desafio iniciado com 1 unidade. Meta: 1 000 000.",
  });
  return state;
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

/** Aceita a proposta atual: regista entrada e avança o passo (banca progressiva all-in). */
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

  const stakeUnits = state.bankUnits; // progressivo: apostar a banca atual
  const entry: ChallengeEntry = {
    id: `entry:${state.currentProposal.id}:${Date.now()}`,
    proposal: state.currentProposal,
    status: "accepted",
    decidedAt: new Date().toISOString(),
    stakeUnits,
    bankBefore: state.bankUnits,
    notes: "Entrada registada no desafio 1→1M",
  };
  appendChallengeEntry(storage, entry);

  const next = saveChallengeState(storage, {
    ...state,
    step: state.step + 1,
    currentProposal: null,
    lastMessage: `Entrada #${state.step + 1} aceite · ${state.currentProposal.kind} @ ${state.currentProposal.combinedOdds.toFixed(2)} · stake ${stakeUnits} u.`,
  });

  return {
    state: next,
    entry,
    message: next.lastMessage,
  };
}

/** Recusa a proposta e limpa-a (o utilizador pode regenerar). */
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
  };
  appendChallengeEntry(storage, entry);
  return saveChallengeState(storage, {
    ...state,
    currentProposal: null,
    lastMessage: "Proposta recusada. Podes regenerar outra.",
  });
}

/** Liquidação manual de uma entrada aceite (won/lost/void). */
export function settleChallengeEntry(
  storage: SimpleStorage,
  entryId: string,
  outcome: "won" | "lost" | "void"
): ChallengeState {
  const history = loadChallengeHistory(storage);
  let appliedOdds = 1;
  let stake = 0;
  const nextHistory = history.map((e) => {
    if (e.id !== entryId || e.status !== "accepted") return e;
    appliedOdds = e.proposal.combinedOdds;
    stake = e.stakeUnits;
    return { ...e, status: outcome };
  });
  saveChallengeHistory(storage, nextHistory);

  const state = loadChallengeState(storage);
  let bank = state.bankUnits;
  if (outcome === "won") bank = stake * appliedOdds;
  else if (outcome === "lost") bank = 0;
  // void: mantém banca

  const reached = bank >= state.target;
  return saveChallengeState(storage, {
    ...state,
    bankUnits: bank,
    peakUnits: Math.max(state.peakUnits, bank),
    active: reached || bank <= 0 ? false : state.active,
    lastMessage: reached
      ? `🎉 Meta atingida: ${bank.toFixed(2)} unidades!`
      : outcome === "lost"
        ? "Entrada perdida — banca a zero. Podes reiniciar o desafio."
        : outcome === "won"
          ? `Vitória! Nova banca: ${bank.toFixed(2)} u.`
          : "Entrada anulada.",
  });
}

export function formatUnits(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}k`;
  return n % 1 === 0 ? String(n) : n.toFixed(2);
}

export function progressPct(bank: number, target = CHALLENGE_TARGET): number {
  if (target <= 0) return 0;
  return Math.min(100, Math.max(0, (bank / target) * 100));
}
