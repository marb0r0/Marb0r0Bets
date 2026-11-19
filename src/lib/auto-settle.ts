/** Auto-settle de tips pendentes quando o jogo termina no board */

import { loadTipJournal, updateTipOutcome, type TipJournalEntry } from "./tip-journal.ts";
import type { MatchView } from "./football.ts";

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function marketToOutcome(market: string): "home" | "draw" | "away" | null {
  const m = String(market).trim();
  if (m === "1" || m === "home") return "home";
  if (m === "X" || m === "x" || m === "draw") return "draw";
  if (m === "2" || m === "away") return "away";
  return null;
}

function actualOutcome(homeScore: number, awayScore: number): "home" | "draw" | "away" {
  if (homeScore > awayScore) return "home";
  if (homeScore < awayScore) return "away";
  return "draw";
}

export type AutoSettleReport = {
  settled: number;
  won: number;
  lost: number;
  skipped: number;
  ids: string[];
};

/**
 * Percorre tips pending e liquida as que têm jogo post com score válido.
 * Também dispara settle de banca via updateTipOutcome.
 */
export function autoSettleTipsFromMatches(
  storage: SimpleStorage,
  matches: MatchView[]
): AutoSettleReport {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const journal = loadTipJournal(storage);
  let settled = 0;
  let won = 0;
  let lost = 0;
  let skipped = 0;
  const ids: string[] = [];

  for (const tip of journal) {
    if (tip.outcome && tip.outcome !== "pending") continue;
    const match = byId.get(tip.matchId);
    if (!match || match.phase !== "post") {
      skipped++;
      continue;
    }
    if (
      match.homeScore === null ||
      match.awayScore === null ||
      !Number.isFinite(match.homeScore) ||
      !Number.isFinite(match.awayScore)
    ) {
      skipped++;
      continue;
    }
    const expected = marketToOutcome(tip.market);
    if (!expected) {
      skipped++;
      continue;
    }
    const actual = actualOutcome(match.homeScore, match.awayScore);
    const outcome = expected === actual ? "won" : "lost";
    // Closing odds proxy: odd atual do board se ainda existir
    let closingOdds: number | undefined;
    if (match.odds) {
      if (expected === "home") closingOdds = match.odds.home;
      else if (expected === "draw") closingOdds = match.odds.draw;
      else closingOdds = match.odds.away;
    }
    updateTipOutcome(storage, tip.id, outcome, {
      closingOdds: closingOdds && closingOdds > 1 ? closingOdds : undefined,
      postMortem: outcome === "lost" ? "Auto-settle (resultado oficial)" : undefined,
      errorTag: outcome === "lost" ? "variance" : undefined,
    });
    settled++;
    ids.push(tip.id);
    if (outcome === "won") won++;
    else lost++;
  }

  return { settled, won, lost, skipped, ids };
}

export function pendingTipsForMatches(
  entries: TipJournalEntry[],
  matches: MatchView[]
): TipJournalEntry[] {
  const postIds = new Set(
    matches.filter((m) => m.phase === "post").map((m) => m.id)
  );
  return entries.filter((e) => (!e.outcome || e.outcome === "pending") && postIds.has(e.matchId));
}
