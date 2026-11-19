/** Helpers de Closing Line Value (CLV). */

export function computeClv(entryOdds: number, closingOdds: number): number | null {
  if (!Number.isFinite(entryOdds) || !Number.isFinite(closingOdds)) return null;
  if (entryOdds <= 1 || closingOdds <= 1) return null;
  return entryOdds / closingOdds - 1;
}

export type OddsSnapshot = {
  matchId: string;
  capturedAt: string;
  home: number;
  draw: number;
  away: number;
  source?: string;
};

export const ODDS_SNAPSHOT_KEY = "marb0ro-bets:odds-snapshots:v1";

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
