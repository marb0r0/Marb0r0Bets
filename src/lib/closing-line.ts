/** Helpers de Closing Line Value (CLV). */

export function computeClv(entryOdds: number, closingOdds: number): number | null {
  if (!Number.isFinite(entryOdds) || !Number.isFinite(closingOdds)) return null;
  if (entryOdds <= 1 || closingOdds <= 1) return null;
  return entryOdds / closingOdds - 1;
}

export type ClvStatus = "captured" | "missing_entry" | "missing_closing" | "invalid_odds";

export type ClvMeasurement = {
  status: ClvStatus;
  clv: number | null;
  label: string;
};

/** Distingue explicitamente "sem linha de fecho" de "CLV = 0.0%". */
export function evaluateClvStatus(
  entryOdds: number | null | undefined,
  closingOdds: number | null | undefined
): ClvMeasurement {
  if (entryOdds === null || entryOdds === undefined) {
    return { status: "missing_entry", clv: null, label: "Sem odd de entrada" };
  }
  if (closingOdds === null || closingOdds === undefined) {
    return { status: "missing_closing", clv: null, label: "Sem linha de fecho" };
  }
  if (!Number.isFinite(entryOdds) || !Number.isFinite(closingOdds) || entryOdds <= 1 || closingOdds <= 1) {
    return { status: "invalid_odds", clv: null, label: "Odds inválidas" };
  }
  const clv = Number((entryOdds / closingOdds - 1).toFixed(5));
  const pct = (clv * 100).toFixed(2);
  const sign = clv > 0 ? "+" : "";
  return { status: "captured", clv, label: `CLV ${sign}${pct}%` };
}

export type ClvCoverageSummary = {
  total: number;
  capturedCount: number;
  exactZeroCount: number;
  missingClosingCount: number;
  missingEntryCount: number;
  invalidCount: number;
  coveragePct: number;
  meetsTarget: boolean;
  avgClv: number | null;
};

/** Mede cobertura de CLV (meta P0: >=95%) separando zeros reais de linhas em falta. */
export function summarizeClvCoverage(
  items: Array<{ entryOdds?: number | null; closingOdds?: number | null }>,
  targetPct = 95
): ClvCoverageSummary {
  let capturedCount = 0;
  let exactZeroCount = 0;
  let missingClosingCount = 0;
  let missingEntryCount = 0;
  let invalidCount = 0;
  let clvSum = 0;

  for (const item of items) {
    const m = evaluateClvStatus(item.entryOdds, item.closingOdds);
    if (m.status === "captured" && m.clv !== null) {
      capturedCount += 1;
      clvSum += m.clv;
      if (Math.abs(m.clv) < 1e-6) exactZeroCount += 1;
    } else if (m.status === "missing_closing") {
      missingClosingCount += 1;
    } else if (m.status === "missing_entry") {
      missingEntryCount += 1;
    } else {
      invalidCount += 1;
    }
  }

  const total = items.length;
  const coveragePct = total > 0 ? Number(((capturedCount / total) * 100).toFixed(1)) : 0;
  return {
    total,
    capturedCount,
    exactZeroCount,
    missingClosingCount,
    missingEntryCount,
    invalidCount,
    coveragePct,
    meetsTarget: total > 0 && coveragePct >= targetPct,
    avgClv: capturedCount > 0 ? Number((clvSum / capturedCount).toFixed(5)) : null,
  };
}

export type OddsSnapshot = {
  matchId: string;
  capturedAt: string;
  home: number;
  draw: number;
  away: number;
  source?: string;
};

export type ClosingOddsSnapshot = OddsSnapshot & {
  kind: "closing";
};

export const ODDS_SNAPSHOT_KEY = "marb0ro-bets:odds-snapshots:v1";
export const CLOSING_ODDS_KEY = "marb0ro-bets:closing-odds:v1";

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function saveOddsSnapshot(storage: SimpleStorage, snap: OddsSnapshot): void {
  try {
    const raw = storage.getItem(ODDS_SNAPSHOT_KEY);
    const list: OddsSnapshot[] = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? list.filter((x) => x.matchId !== snap.matchId) : [];
    next.push(snap);
    storage.setItem(ODDS_SNAPSHOT_KEY, JSON.stringify(next.slice(-2000)));
  } catch {
    // storage full / private mode
  }
}

export function loadOddsSnapshot(storage: SimpleStorage, matchId: string): OddsSnapshot | null {
  try {
    const raw = storage.getItem(ODDS_SNAPSHOT_KEY);
    const list: OddsSnapshot[] = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return null;
    return list.find((x) => x.matchId === matchId) ?? null;
  } catch {
    return null;
  }
}

/** Captura odd atual como proxy de "entry"; preserva a primeira captura registada. */
export function captureEntryOdds(
  storage: SimpleStorage,
  matchId: string,
  odds: { home: number; draw: number; away: number },
  source = "scan"
): void {
  if ([odds.home, odds.draw, odds.away].some((o) => !Number.isFinite(o) || o <= 1)) return;
  if (loadOddsSnapshot(storage, matchId)) return;
  saveOddsSnapshot(storage, {
    matchId,
    capturedAt: new Date().toISOString(),
    home: odds.home,
    draw: odds.draw,
    away: odds.away,
    source,
  });
}

function loadClosingList(storage: SimpleStorage): OddsSnapshot[] {
  try {
    const raw = storage.getItem(CLOSING_ODDS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function loadClosingOdds(storage: SimpleStorage, matchId: string): OddsSnapshot | null {
  return loadClosingList(storage).find((x) => x.matchId === matchId) ?? null;
}

/**
 * Guarda (ou atualiza) a odd de fecho para um jogo.
 * Preferir chamar perto do kickoff / quando o jogo passa a live.
 */
export function captureClosingOdds(
  storage: SimpleStorage,
  matchId: string,
  odds: { home: number; draw: number; away: number },
  source = "pre-kickoff"
): void {
  if ([odds.home, odds.draw, odds.away].some((o) => !Number.isFinite(o) || o <= 1)) return;
  try {
    const list = loadClosingList(storage).filter((x) => x.matchId !== matchId);
    list.push({
      matchId,
      capturedAt: new Date().toISOString(),
      home: odds.home,
      draw: odds.draw,
      away: odds.away,
      source,
    });
    storage.setItem(CLOSING_ODDS_KEY, JSON.stringify(list.slice(-2000)));
  } catch {
    /* storage */
  }
}

export type MarketSide = "1" | "X" | "2";

export function oddsForMarket(
  odds: { home: number; draw: number; away: number },
  market: MarketSide
): number {
  if (market === "1") return odds.home;
  if (market === "X") return odds.draw;
  return odds.away;
}

/** CLV para um mercado concreto usando entry snapshot local + closing snapshot local. */
export function computeMarketClv(
  storage: SimpleStorage,
  matchId: string,
  market: MarketSide
): number | null {
  const entry = loadOddsSnapshot(storage, matchId);
  const closing = loadClosingOdds(storage, matchId);
  if (!entry || !closing) return null;
  return computeClv(oddsForMarket(entry, market), oddsForMarket(closing, market));
}

/**
 * Captura a última odd pré-jogo observada dentro da janela de kickoff.
 * Odds de jogos live/terminados nunca são tratadas como closing odds.
 */
export function captureClosingFromMatches(
  storage: SimpleStorage,
  matches: Array<{
    id: string;
    phase?: string;
    kickoff?: string;
    odds?: { home: number; draw: number; away: number } | null;
  }>,
  opts?: { minutesBeforeKickoff?: number }
): number {
  const windowMin = opts?.minutesBeforeKickoff ?? 15;
  const now = Date.now();
  let n = 0;
  for (const m of matches) {
    if (!m.odds) continue;
    if (loadClosingOdds(storage, m.id)) continue;
    // A live/finished price is not a pre-match closing line.
    if ((m.phase ?? "pre") !== "pre" || !m.kickoff) continue;
    const ko = Date.parse(m.kickoff);
    if (!Number.isFinite(ko) || ko < now || ko - now > windowMin * 60_000) continue;
    captureClosingOdds(storage, m.id, m.odds, "pre-kickoff");
    n++;
  }
  return n;
}

export type OpenTipForClosing = {
  matchId: string;
  /** Se true, prioriza captura mesmo fora da janela curta. */
  force?: boolean;
};

export type MatchOddsLike = {
  id: string;
  phase?: string;
  kickoff?: string;
  odds?: { home: number; draw: number; away: number } | null;
};

export type ClosingEnsureReport = {
  attempted: number;
  captured: number;
  alreadyHad: number;
  missingOdds: number;
  skippedPhase: number;
  missingMatchIds: string[];
};

/**
 * Garante closing para tips/ledger abertos (P2.1 — cobertura → 100%).
 *
 * Estratégia:
 * 1. Janela normal pré-kickoff (minutesBeforeKickoff)
 * 2. Se o jogo ainda está pre e a tip está aberta, alarga até kickoff
 * 3. Nunca grava closing a partir de phase live/finished
 */
export function ensureClosingForOpenTips(
  storage: SimpleStorage,
  openTips: OpenTipForClosing[],
  matches: MatchOddsLike[],
  opts?: { minutesBeforeKickoff?: number; now?: number }
): ClosingEnsureReport {
  const windowMin = opts?.minutesBeforeKickoff ?? 20;
  const now = opts?.now ?? Date.now();
  const byId = new Map(matches.map((m) => [m.id, m]));

  let captured = 0;
  let alreadyHad = 0;
  let missingOdds = 0;
  let skippedPhase = 0;
  const missingMatchIds: string[] = [];
  const seen = new Set<string>();

  for (const tip of openTips) {
    const id = tip.matchId?.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    if (loadClosingOdds(storage, id)) {
      alreadyHad++;
      continue;
    }

    const m = byId.get(id);
    if (!m || !m.odds) {
      missingOdds++;
      missingMatchIds.push(id);
      continue;
    }
    if ((m.phase ?? "pre") !== "pre") {
      skippedPhase++;
      missingMatchIds.push(id);
      continue;
    }

    const ko = m.kickoff ? Date.parse(m.kickoff) : NaN;
    const inWindow =
      Number.isFinite(ko) && ko >= now && ko - now <= windowMin * 60_000;
    // Tips abertas: capturar em qualquer momento pré-kickoff (não só últimos N min)
    const preKick = Number.isFinite(ko) && ko >= now;
    if (!inWindow && !preKick && !tip.force) {
      missingMatchIds.push(id);
      continue;
    }

    captureClosingOdds(storage, id, m.odds, inWindow ? "pre-kickoff" : "open-tip-pre");
    captured++;
  }

  return {
    attempted: seen.size,
    captured,
    alreadyHad,
    missingOdds,
    skippedPhase,
    missingMatchIds: missingMatchIds.slice(0, 40),
  };
}

/**
 * Combina captura por janela global + tips abertas num único tick de scanner.
 */
export function runClosingCaptureTick(
  storage: SimpleStorage,
  matches: MatchOddsLike[],
  openMatchIds: string[],
  opts?: { minutesBeforeKickoff?: number; now?: number }
): { fromWindow: number; fromTips: ClosingEnsureReport } {
  const fromWindow = captureClosingFromMatches(storage, matches, {
    minutesBeforeKickoff: opts?.minutesBeforeKickoff ?? 20,
  });
  const fromTips = ensureClosingForOpenTips(
    storage,
    openMatchIds.map((matchId) => ({ matchId })),
    matches,
    opts
  );
  return { fromWindow, fromTips };
}
