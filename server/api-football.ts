export type ApiFootballOddsRecord = {
  fixtureId: string;
  kickoff: string;
  league: string;
  home: string;
  away: string;
  odds: { home: number; draw: number; away: number };
  bookmaker: string;
  updatedAt: string;
};

type UnknownRecord = Record<string, unknown>;
type ApiFootballPayload = {
  response?: unknown[];
  paging?: { total?: number };
  errors?: unknown;
};

function record(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
}

function numericOdd(value: unknown): number | null {
  const n = Number(String(value ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 1.01 && n <= 1000 ? n : null;
}

function sideForValue(value: string, home: string, away: string): "home" | "draw" | "away" | null {
  const normalized = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  if (["draw", "tie", "x", "even"].includes(normalized)) return "draw";
  if (["home", "1"].includes(normalized) || normalized === home.toLowerCase()) return "home";
  if (["away", "2"].includes(normalized) || normalized === away.toLowerCase()) return "away";
  if (home && normalized.includes(home.toLowerCase())) return "home";
  if (away && normalized.includes(away.toLowerCase())) return "away";
  return null;
}

function extractFromGroup(group: UnknownRecord, home: string, away: string): ApiFootballOddsRecord["odds"] | null {
  const bets = Array.isArray(group.bets) ? group.bets : Array.isArray(group.odds) ? group.odds : [];
  for (const rawBet of bets) {
    const bet = record(rawBet);
    if (!bet) continue;
    const name = text(bet.name).toLowerCase();
    if (!/(match winner|1x2|full.?time result|winner \(1x2\))/.test(name)) continue;
    if (/half|corners|cards|double chance|draw no bet|extra time|penalt/.test(name)) continue;
    const values = Array.isArray(bet.values) ? bet.values : [];
    const parsed: Partial<ApiFootballOddsRecord["odds"]> = {};
    for (const rawValue of values) {
      const item = record(rawValue);
      if (!item || item.suspended === true || item.main === false) continue;
      const side = sideForValue(text(item.value), home, away);
      const odd = numericOdd(item.odd);
      if (side && odd !== null) parsed[side] = odd;
    }
    if (parsed.home && parsed.draw && parsed.away) {
      return { home: parsed.home, draw: parsed.draw, away: parsed.away };
    }
  }
  return null;
}

export function parseApiFootballOdds(payload: ApiFootballPayload): ApiFootballOddsRecord[] {
  const now = new Date().toISOString();
  const records: ApiFootballOddsRecord[] = [];
  for (const rawItem of Array.isArray(payload.response) ? payload.response : []) {
    const item = record(rawItem);
    if (!item) continue;
    const fixture = record(item.fixture);
    const teams = record(item.teams);
    const league = record(item.league);
    const fixtureId = text(fixture?.id);
    const kickoff = text(fixture?.date);
    const home = text(record(teams?.home)?.name);
    const away = text(record(teams?.away)?.name);
    if (!fixtureId || !home || !away) continue;

    const groups = [
      ...(Array.isArray(item.bookmakers) ? item.bookmakers : []),
      ...(Array.isArray(item.odds) ? item.odds : []),
    ];
    let selected: { odds: ApiFootballOddsRecord["odds"]; bookmaker: string } | null = null;
    for (const rawGroup of groups) {
      const group = record(rawGroup);
      if (!group) continue;
      const directOdds = extractFromGroup({ bets: [group] }, home, away);
      const odds = directOdds ?? extractFromGroup(group, home, away);
      if (odds) {
        selected = { odds, bookmaker: Array.isArray(group.bets) ? text(group.name) || "API-Football" : "API-Football live" };
        break;
      }
    }
    if (!selected) continue;
    records.push({
      fixtureId,
      kickoff,
      league: text(league?.name) || "Futebol",
      home,
      away,
      odds: selected.odds,
      bookmaker: selected.bookmaker,
      updatedAt: text(item.update) || now,
    });
  }
  return records;
}

function normalizeTeam(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\b(fc|cf|sc|ac|afc|club|football|futebol|de|da|do|the)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function tokenSimilarity(a: string, b: string): number {
  const aa = new Set(normalizeTeam(a).split(" ").filter(Boolean));
  const bb = new Set(normalizeTeam(b).split(" ").filter(Boolean));
  if (!aa.size || !bb.size) return 0;
  let intersection = 0;
  for (const token of aa) if (bb.has(token)) intersection++;
  return intersection / Math.max(aa.size, bb.size);
}

export function matchApiFootballOdds<T extends { home: string; away: string; kickoff: string }>(
  match: T,
  odds: ApiFootballOddsRecord[],
): ApiFootballOddsRecord | null {
  const kickoff = Date.parse(match.kickoff);
  let best: { item: ApiFootballOddsRecord; score: number } | null = null;
  for (const item of odds) {
    const homeScore = tokenSimilarity(match.home, item.home);
    const awayScore = tokenSimilarity(match.away, item.away);
    if (homeScore < 0.5 || awayScore < 0.5) continue;
    const itemKickoff = Date.parse(item.kickoff);
    if (Number.isFinite(kickoff) && Number.isFinite(itemKickoff) && Math.abs(kickoff - itemKickoff) > 6 * 60 * 60 * 1000) continue;
    const score = homeScore + awayScore;
    if (!best || score > best.score) best = { item, score };
  }
  return best?.item ?? null;
}
