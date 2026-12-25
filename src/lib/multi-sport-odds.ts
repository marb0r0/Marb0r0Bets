import { type RawEvent } from "./multi-sport.ts";
import { type OtherSport, type MultiSportOdds, type MultiSportEvent, type MultiSportStandingEntry, type MultiSportStandings } from "./multi-sport-types.ts";

export const SPORT_LABELS_PT: Record<OtherSport, string> = {
  basketball: "Basquetebol",
  tennis: "Ténis",
  hockey: "Hóquei no Gelo",
  baseball: "Basebol",
  "american-football": "Futebol Americano",
  mma: "MMA",
  rugby: "Râguebi",
  volleyball: "Voleibol",
  "australian-football": "Futebol australiano",
  lacrosse: "Lacrosse",
  handball: "Andebol",
  futsal: "Futsal",
  cs2: "CS2",
};

export function normName(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function parseWinLossRecord(summary: string | null | undefined): {
  wins: number;
  losses: number;
  ties: number;
  games: number;
  winPct: number | null;
} {
  if (!summary) return { wins: 0, losses: 0, ties: 0, games: 0, winPct: null };
  const parts = summary
    .trim()
    .split("-")
    .map((x) => Number(x.trim()));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return { wins: 0, losses: 0, ties: 0, games: 0, winPct: null };
  }
  const wins = parts[0];
  const losses = parts[1];
  const ties = parts[2] ?? 0;
  const games = wins + losses + ties;
  return {
    wins,
    losses,
    ties,
    games,
    winPct: games > 0 ? (wins + ties * 0.5) / games : null,
  };
}

export function americanOddsToDecimal(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().replace("+", "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n === 0) return null;
  return n > 0 ? 1 + n / 100 : 1 + 100 / Math.abs(n);
}

export function powerDeVigBinary(
  oddsA: number,
  oddsB: number
): { pA: number; pB: number; overround: number } | null {
  if (!Number.isFinite(oddsA) || !Number.isFinite(oddsB) || oddsA <= 1 || oddsB <= 1) {
    return null;
  }
  const qA = 1 / oddsA;
  const qB = 1 / oddsB;
  const overround = qA + qB;
  if (!Number.isFinite(overround) || overround < 1 || overround > 1.2) return null;
  if (overround <= 1.0005) {
    return { pA: qA / overround, pB: qB / overround, overround };
  }
  let lo = 1;
  let hi = 8;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) * 0.5;
    const sum = Math.pow(qA, mid) + Math.pow(qB, mid);
    if (sum > 1) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) * 0.5;
  const pA = Math.pow(qA, k);
  const pB = Math.pow(qB, k);
  const norm = pA + pB;
  return { pA: pA / norm, pB: pB / norm, overround };
}

export function parseOdds(
  comp: NonNullable<RawEvent["competitions"]>[number] | undefined
): MultiSportOdds | null {
  const raw = comp?.odds?.[0];
  if (!raw) return null;
  const homeOdds =
    americanOddsToDecimal(raw.moneyline?.home?.close?.odds) ??
    americanOddsToDecimal(raw.homeTeamOdds?.moneyLine);
  const awayOdds =
    americanOddsToDecimal(raw.moneyline?.away?.close?.odds) ??
    americanOddsToDecimal(raw.awayTeamOdds?.moneyLine);
  let fairHome: number | null = null;
  let fairAway: number | null = null;
  let overround: number | null = null;
  if (homeOdds && awayOdds && homeOdds > 1 && awayOdds > 1) {
    const devig = powerDeVigBinary(homeOdds, awayOdds);
    if (devig) {
      overround = devig.overround;
      fairHome = devig.pA;
      fairAway = devig.pB;
    }
  }
  const overUnder =
    typeof raw.overUnder === "number" && Number.isFinite(raw.overUnder)
      ? raw.overUnder
      : null;
  if (!homeOdds && !awayOdds && overUnder === null && !raw.details) return null;
  return {
    provider: raw.provider?.name ?? null,
    details: raw.details ?? null,
    overUnder,
    homeOdds,
    awayOdds,
    fairHome,
    fairAway,
    overround,
  };
}

export function findTeamStanding(
  standings: MultiSportStandings | null | undefined,
  teamName: string
): MultiSportStandingEntry | null {
  if (!standings || standings.groups.length === 0) return null;
  const target = normName(teamName);
  if (!target) return null;
  let partial: MultiSportStandingEntry | null = null;
  for (const g of standings.groups) {
    for (const row of g.entries) {
      const rNorm = normName(row.team);
      if (rNorm === target) return row;
      if (
        !partial &&
        (rNorm.includes(target) || target.includes(rNorm))
      ) {
        partial = row;
      }
    }
  }
  return partial;
}

export function parseNum(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const n = Number(String(raw).replace(",", ".").replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function parseSpreadDetail(
  details: string | null | undefined,
  event: MultiSportEvent,
  standings?: MultiSportStandings | null
): { teamSide: "home" | "away"; line: number } | null {
  if (!details) return null;
  const m = details.trim().match(/^(.+?)\s+([+\-]?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const label = normName(m[1]);
  const line = Number(m[2]);
  // "TB -238" é a odd americana do favorito, e não um handicap de 238 golos.
  if (!Number.isFinite(line) || Math.abs(line) >= 100) return null;
  const hNorm = normName(event.home);
  const aNorm = normName(event.away);
  const hEntry = findTeamStanding(standings, event.home);
  const aEntry = findTeamStanding(standings, event.away);
  const hAbbr = hEntry?.abbreviation ? normName(hEntry.abbreviation) : "";
  const aAbbr = aEntry?.abbreviation ? normName(aEntry.abbreviation) : "";
  if (
    (hAbbr && label === hAbbr) ||
    hNorm.includes(label) ||
    label.includes(hNorm)
  ) {
    return { teamSide: "home", line };
  }
  if (
    (aAbbr && label === aAbbr) ||
    aNorm.includes(label) ||
    label.includes(aNorm)
  ) {
    return { teamSide: "away", line };
  }
  // If favourite implied by odds and details is e.g. "SAC -4.5"
  if (event.odds?.fairHome && event.odds?.fairAway) {
    return {
      teamSide:
        line < 0
          ? event.odds.fairHome >= event.odds.fairAway
            ? "home"
            : "away"
          : event.odds.fairHome >= event.odds.fairAway
            ? "away"
            : "home",
      line,
    };
  }
  return null;
}

export function logisticProb(z: number): number {
  const safe = Math.max(-8, Math.min(8, z));
  return 1 / (1 + Math.exp(-safe));
}

export function translateInjuryStatus(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s === "out") return "De fora";
  if (s === "questionable") return "Questionável";
  if (s === "doubtful") return "Em dúvida";
  if (s === "day-to-day" || s === "day to day") return "Em dúvida";
  if (s === "probable") return "Provável";
  if (s === "suspended") return "Suspenso";
  if (s === "injured reserve" || s === "ir") return "Lista de lesionados";
  return raw;
}

export function translateMultiSportStatName(raw: string): string {
  const key = raw.trim().toLowerCase();
  const map: Record<string, string> = {
    "field goal %": "Eficácia de lançamento %",
    "fg%": "Eficácia de lançamento %",
    "3-point %": "Triplos %",
    "three point %": "Triplos %",
    "3p%": "Triplos %",
    "free throw %": "Lances livres %",
    "ft%": "Lances livres %",
    rebounds: "Ressaltos",
    "total rebounds": "Ressaltos totais",
    "offensive rebounds": "Ressaltos ofensivos",
    "defensive rebounds": "Ressaltos defensivos",
    assists: "Assistências",
    turnovers: "Perdas de bola",
    steals: "Roubos de bola",
    blocks: "Desarmes / Tampões",
    "points in paint": "Pontos na área pintada",
    "fast break points": "Pontos em transição",
    "shots on goal": "Remates à baliza",
    shots: "Remates",
    "power play goals": "Golos em Power Play",
    "power play": "Power Play",
    "penalty minutes": "Minutos de penalização",
    "faceoffs won": "Faceoffs ganhos",
    "faceoff %": "% Faceoffs",
    hits: "Batidas / Impactos",
    "blocked shots": "Remates bloqueados",
    takeaways: "Recuperações",
    giveaways: "Perdas de posse",
    "total yards": "Jardas totais",
    "passing yards": "Jardas de passe",
    "rushing yards": "Jardas de corrida",
    "first downs": "Primeiros downs",
    "3rd down efficiency": "Eficácia 3.º down",
    "red zone": "Red Zone",
    errors: "Erros",
    "home runs": "Home Runs",
  };
  return map[key] ?? raw;
}
