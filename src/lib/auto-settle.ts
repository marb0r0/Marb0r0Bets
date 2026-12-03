/** Auto-settle de tips e registos pendentes com suporte cross-day e multi-mercado */

import { loadTipJournal, updateTipOutcome, type TipJournalEntry } from "./tip-journal.ts";
import { settleTipBankrollOnServer } from "./bankroll-remote.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import type { MatchDetail, MatchView } from "./football.ts";
import type { StoredHistoricalResult } from "./historical-ledger.ts";
import { evaluatePropMarketOutcome } from "./props-markets.ts";

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type PendingMatchRef = {
  matchId: string;
  league?: string;
  leagueId?: string;
  match?: string;
  kickoff?: string;
};

function canonicalName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
}

function splitMatchNames(matchLabel?: string): { home: string; away: string } | null {
  if (!matchLabel) return null;
  const idx = matchLabel.indexOf(" vs ");
  if (idx <= 0) return null;
  const home = matchLabel.slice(0, idx).trim();
  const away = matchLabel.slice(idx + 4).trim();
  if (!home || !away) return null;
  return { home, away };
}

function isFinishedMatch(m: MatchView): boolean {
  return (
    m.phase === "post" &&
    m.homeScore !== null &&
    m.awayScore !== null &&
    Number.isInteger(m.homeScore) &&
    Number.isInteger(m.awayScore) &&
    m.homeScore >= 0 &&
    m.awayScore >= 0
  );
}

/**
 * Reconcilia jogos terminados do board atual com resultados persistidos no historical-ledger,
 * permitindo liquidar tips, previsões 1X2, live snapshots e registos de agentes de dias anteriores
 * sem exigir que o utilizador navegue para a data passada.
 */
export function resolveFinishedMatchesWithHistory(
  matches: MatchView[],
  historicalResults: StoredHistoricalResult[],
  pendingItems: PendingMatchRef[]
): MatchView[] {
  if (!historicalResults.length || !pendingItems.length) {
    return matches;
  }

  const finishedIds = new Set(matches.filter(isFinishedMatch).map((m) => m.id));
  const syntheticMatches: MatchView[] = [];
  const addedIds = new Set<string>();

  // Index historical rows by canonical home::away for O(1) lookup
  const historyIndex = new Map<string, StoredHistoricalResult[]>();
  for (const row of historicalResults) {
    const key = `${canonicalName(row.home)}::${canonicalName(row.away)}`;
    const list = historyIndex.get(key) ?? [];
    list.push(row);
    historyIndex.set(key, list);
  }

  for (const item of pendingItems) {
    if (!item.matchId || finishedIds.has(item.matchId) || addedIds.has(item.matchId)) continue;
    const teams = splitMatchNames(item.match);
    if (!teams) continue;
    const candidates = historyIndex.get(
      `${canonicalName(teams.home)}::${canonicalName(teams.away)}`
    );
    if (!candidates?.length) continue;

    const itemKickoffMs = item.kickoff ? Date.parse(item.kickoff) : Number.NaN;
    const matched = candidates.find((row) => {
      if (item.leagueId && row.leagueId !== item.leagueId) return false;
      if (Number.isFinite(itemKickoffMs)) {
        const rowMs = Date.parse(row.kickoff);
        if (!Number.isFinite(rowMs)) return false;
        if (Math.abs(rowMs - itemKickoffMs) > 18 * 3600 * 1000) return false;
      }
      return true;
    });

    if (!matched) continue;
    addedIds.add(item.matchId);
    syntheticMatches.push({
      id: item.matchId,
      league: item.league ?? matched.leagueId,
      leagueId: matched.leagueId,
      home: matched.home,
      away: matched.away,
      kickoff: item.kickoff ?? matched.kickoff,
      phase: "post",
      detail: "FT (Histórico)",
      homeScore: matched.homeGoals,
      awayScore: matched.awayGoals,
      formHome: "",
      formAway: "",
      model: { home: 0, draw: 0, away: 0, over25: 0, btts: 0 },
      modelRaw: { home: 0, draw: 0, away: 0 },
      markets: [],
      homeXg: 0,
      awayXg: 0,
      odds: null,
      book: null,
      modelSource: "historical-strength",
      historicalMatches: 0,
    });
  }

  return syntheticMatches.length > 0 ? [...matches, ...syntheticMatches] : matches;
}

function stripMarketMetadata(market: string): string {
  return String(market)
    .trim()
    .replace(/\s*·.*$/, "")
    .replace(/\s*\(ESPN\)\s*$/i, "")
    .trim();
}

function marketToOutcome(market: string): "home" | "draw" | "away" | null {
  const raw = String(market).trim();
  const m = stripMarketMetadata(raw);
  const lower = m.toLowerCase();
  if (m === "1" || lower === "home" || /^\s*1\s*·/.test(raw)) return "home";
  if (m === "X" || lower === "x" || lower === "draw" || lower === "empate" || /^\s*x\s*·/i.test(raw)) return "draw";
  if (m === "2" || lower === "away" || /^\s*2\s*·/.test(raw)) return "away";
  return null;
}

function normalizeTipMarketForBinary(market: string): string {
  const m = stripMarketMetadata(market);
  if (/^mais de\s+\d/i.test(m)) {
    return m.replace(/^mais de\s+/i, "Over ").replace(/\./g, ",");
  }
  if (/^menos de\s+\d/i.test(m)) {
    return m.replace(/^menos de\s+/i, "Under ").replace(/\./g, ",");
  }
  if (/^(over|under)\s+\d+(?:[.,]\d+)?$/i.test(m)) {
    const cap = m.charAt(0).toUpperCase() + m.slice(1).toLowerCase();
    return cap.replace(".", ",");
  }
  if (/^(casa|fora)\s+over\s+\d+(?:[.,]\d+)?$/i.test(m)) {
    const cap = m.charAt(0).toUpperCase() + m.slice(1).toLowerCase();
    return cap.replace(".", ",");
  }
  if (/^btts\s*[-—]?\s*sim$/i.test(m) || /^ambas marcam\s*\(sim\)$/i.test(m)) {
    return "BTTS — Sim";
  }
  if (/^btts\s*[-—]?\s*n[aã]o$/i.test(m) || /^ambas marcam\s*\(n[aã]o\)$/i.test(m)) {
    return "BTTS — Não";
  }
  return m;
}

function resolveAsianHandicapOrDnbOutcome(
  market: string,
  homeScore: number,
  awayScore: number
): "won" | "lost" | "void" | null {
  const m = stripMarketMetadata(market);
  if (/^(?:casa|home)\s*(?:\(\s*dnb\s*\)|dnb|empate anula(?:\s+aposta)?)$/i.test(m) || /^dnb\s*(?:1|casa|home)$/i.test(m)) {
    return homeScore > awayScore ? "won" : homeScore === awayScore ? "void" : "lost";
  }
  if (/^(?:fora|away)\s*(?:\(\s*dnb\s*\)|dnb|empate anula(?:\s+aposta)?)$/i.test(m) || /^dnb\s*(?:2|fora|away)$/i.test(m)) {
    return awayScore > homeScore ? "won" : awayScore === homeScore ? "void" : "lost";
  }
  const ah = m.match(/^(?:AH\s+)?(Casa|Fora|Home|Away)\s+([+-]?\d+(?:[.,]\d+)?)(?:\s*\((?:AH|DNB)\))?$/i);
  if (!ah) return null;
  const side = ah[1].toLowerCase();
  const line = Number(ah[2].replace(",", "."));
  if (!Number.isFinite(line)) return null;
  const margin = side === "casa" || side === "home" ? homeScore - awayScore : awayScore - homeScore;
  const adjusted = margin + line;
  if (Math.abs(adjusted) < 1e-9) return "void";
  return adjusted > 0 ? "won" : "lost";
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
  voided: number;
  skipped: number;
  ids: string[];
};

function findHistoricalMatchForTip(
  match: MatchView,
  historicalResults?: StoredHistoricalResult[]
): StoredHistoricalResult | null {
  if (!historicalResults?.length) return null;
  const hName = canonicalName(match.home);
  const aName = canonicalName(match.away);
  const koMs = Date.parse(match.kickoff);
  return (
    historicalResults.find((row) => {
      if (row.leagueId && match.leagueId && row.leagueId !== match.leagueId) return false;
      if (canonicalName(row.home) !== hName || canonicalName(row.away) !== aName) return false;
      if (Number.isFinite(koMs)) {
        const rowMs = Date.parse(row.kickoff);
        if (Number.isFinite(rowMs) && Math.abs(rowMs - koMs) > 18 * 3600 * 1000) return false;
      }
      return true;
    }) ?? null
  );
}

function evaluateTipOutcomeForMatch(
  tip: TipJournalEntry,
  match: MatchView,
  historicalResults?: StoredHistoricalResult[],
  liveDetails?: Record<string, MatchDetail>
): { outcome: "won" | "lost" | "void" | null; closingOdds?: number } {
  if (match.homeScore === null || match.awayScore === null) {
    return { outcome: null };
  }
  const expected1X2 = marketToOutcome(tip.market);
  if (expected1X2) {
    const actual = actualOutcome(match.homeScore, match.awayScore);
    const outcome = expected1X2 === actual ? "won" : "lost";
    let closingOdds: number | undefined;
    if (match.odds) {
      if (expected1X2 === "home") closingOdds = match.odds.home;
      else if (expected1X2 === "draw") closingOdds = match.odds.draw;
      else closingOdds = match.odds.away;
    }
    return { outcome, closingOdds };
  }

  const binaryHit = resolveBinaryMarketOutcome(
    normalizeTipMarketForBinary(tip.market),
    match.homeScore,
    match.awayScore
  );
  if (binaryHit !== null) {
    return { outcome: binaryHit ? "won" : "lost" };
  }

  const ahOutcome = resolveAsianHandicapOrDnbOutcome(tip.market, match.homeScore, match.awayScore);
  if (ahOutcome !== null) {
    return { outcome: ahOutcome };
  }

  const histRow = findHistoricalMatchForTip(match, historicalResults);
  const propOutcome = evaluatePropMarketOutcome(
    tip.market,
    {
      detail: liveDetails?.[tip.matchId] ?? null,
      historical: histRow,
    },
    tip.selection
  );
  return { outcome: propOutcome };
}

export function autoSettleTipsFromMatches(
  storage: SimpleStorage,
  matches: MatchView[],
  historicalResults?: StoredHistoricalResult[],
  liveDetails?: Record<string, MatchDetail>
): AutoSettleReport {
  const journal = loadTipJournal(storage);
  const pendingTips = journal.filter((t) => !t.outcome || t.outcome === "pending");
  const resolvedMatches =
    historicalResults?.length && pendingTips.length
      ? resolveFinishedMatchesWithHistory(
          matches,
          historicalResults,
          pendingTips.map((t) => ({
            matchId: t.matchId,
            league: t.league,
            match: t.match,
            kickoff: t.kickoff,
          }))
        )
      : matches;

  const byId = new Map(resolvedMatches.map((m) => [m.id, m]));
  let settled = 0;
  let won = 0;
  let lost = 0;
  let voided = 0;
  let skipped = 0;
  const ids: string[] = [];

  for (const tip of pendingTips) {
    const match = byId.get(tip.matchId);
    if (!match || !isFinishedMatch(match) || match.homeScore === null || match.awayScore === null) {
      skipped++;
      continue;
    }

    const { outcome, closingOdds } = evaluateTipOutcomeForMatch(
      tip,
      match,
      historicalResults,
      liveDetails
    );

    if (!outcome) {
      skipped++;
      continue;
    }

    updateTipOutcome(storage, tip.id, outcome, {
      closingOdds: closingOdds && closingOdds > 1 ? closingOdds : undefined,
      postMortem: outcome === "lost" ? "Auto-settle (resultado oficial)" : undefined,
      errorTag: outcome === "lost" ? "variance" : undefined,
    });
    settled++;
    ids.push(tip.id);
    if (outcome === "won") won++;
    else if (outcome === "lost") lost++;
    else voided++;
  }

  return { settled, won, lost, voided, skipped, ids };
}

export async function autoSettleTipsFromMatchesOnServer(
  storage: SimpleStorage,
  matches: MatchView[],
  historicalResults?: StoredHistoricalResult[],
  liveDetails?: Record<string, MatchDetail>
): Promise<AutoSettleReport> {
  const journal = loadTipJournal(storage);
  const pendingTips = journal.filter((t) => !t.outcome || t.outcome === "pending");
  const resolvedMatches =
    historicalResults?.length && pendingTips.length
      ? resolveFinishedMatchesWithHistory(
          matches,
          historicalResults,
          pendingTips.map((t) => ({
            matchId: t.matchId,
            league: t.league,
            match: t.match,
            kickoff: t.kickoff,
          }))
        )
      : matches;

  const byId = new Map(resolvedMatches.map((m) => [m.id, m]));
  let settled = 0;
  let won = 0;
  let lost = 0;
  let voided = 0;
  let skipped = 0;
  const ids: string[] = [];

  for (const tip of pendingTips) {
    const match = byId.get(tip.matchId);
    if (!match || !isFinishedMatch(match) || match.homeScore === null || match.awayScore === null) {
      skipped++;
      continue;
    }

    const { outcome, closingOdds } = evaluateTipOutcomeForMatch(
      tip,
      match,
      historicalResults,
      liveDetails
    );

    if (!outcome) {
      skipped++;
      continue;
    }

    const server = await settleTipBankrollOnServer(storage, tip.id, outcome, {
      closingOdds: closingOdds && closingOdds > 1 ? closingOdds : undefined,
      postMortem: outcome === "lost" ? "Auto-settle (resultado oficial)" : undefined,
      errorTag: outcome === "lost" ? "variance" : undefined,
    });
    if (!server.ok) { skipped++; continue; }
    updateTipOutcome(storage, tip.id, outcome, {
      closingOdds: closingOdds && closingOdds > 1 ? closingOdds : undefined,
      postMortem: outcome === "lost" ? "Auto-settle (resultado oficial)" : undefined,
      errorTag: outcome === "lost" ? "variance" : undefined,
      skipBankrollSettlement: server.hasBet,
    });
    settled++;
    ids.push(tip.id);
    if (outcome === "won") won++;
    else if (outcome === "lost") lost++;
    else voided++;
  }

  return { settled, won, lost, voided, skipped, ids };
}

export function pendingTipsForMatches(
  entries: TipJournalEntry[],
  matches: MatchView[]
): TipJournalEntry[] {
  const postIds = new Set(matches.filter((m) => m.phase === "post").map((m) => m.id));
  return entries.filter((e) => (!e.outcome || e.outcome === "pending") && postIds.has(e.matchId));
}

