/** O que o cartão das outras modalidades mostra: percentagens, estado do jogo e apostas, em frases simples. */
import { americanOddsToDecimal, powerDeVigBinary } from "./multi-sport-odds.ts";
import type { MultiSportEvent, MultiSportEventSummary, OtherSport } from "./multi-sport-types.ts";

export type SportSide = "home" | "away";

export const SPORT_NAME: Record<OtherSport, string> = {
  basketball: "Basquetebol", tennis: "Ténis", hockey: "Hóquei no gelo", baseball: "Basebol", "american-football": "Futebol americano",
  mma: "MMA", handball: "Andebol", futsal: "Futsal", cs2: "Counter-Strike 2",
};
export const SPORT_UNIT: Record<OtherSport, string> = {
  basketball: "pontos", tennis: "jogos", hockey: "golos", baseball: "corridas", "american-football": "pontos",
  mma: "assaltos", handball: "golos", futsal: "golos", cs2: "mapas",
};

/** Desvio-padrão da diferença final nas ligas principais. */
const MARGIN_SD: Partial<Record<OtherSport, number>> = { basketball: 12.5, "american-football": 13, hockey: 2.4, baseball: 4.3 };

const normalCdf = (z: number): number => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail = Math.exp((-z * z) / 2) * 0.3989423 * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z >= 0 ? 1 - tail : tail;
};
const normalQuantile = (p: number): number => {
  let low = -6, high = 6;
  for (let i = 0; i < 50; i++) {
    const mid = (low + high) / 2;
    if (normalCdf(mid) < p) low = mid; else high = mid;
  }
  return (low + high) / 2;
};

/** Parte do jogo já jogada, de 0 a 1, lida do relógio da ESPN ("7:32 - 3rd", "Halftime", "Top 5th"). */
export function elapsedShare(event: Pick<MultiSportEvent, "sport" | "detail" | "espnSlug">): number | null {
  const text = event.detail ?? "";
  const halves = event.espnSlug === "mens-college-basketball";
  const [periods, minutes] = event.sport === "hockey" ? [3, 20] : event.sport === "american-football" ? [4, 15]
    : event.sport === "baseball" ? [9, 1] : event.sport === "basketball" ? (halves ? [2, 20] : [4, event.espnSlug === "nba" ? 12 : 10]) : [0, 0];
  if (!periods) return null;
  if (/half-?time|\bHT\b/i.test(text)) return 0.5;
  if (/\bOT\b|overtime|shootout|\bSO\b/i.test(text)) return 0.97;
  const period = Number(/(\d+)(?:st|nd|rd|th)/i.exec(text)?.[1] ?? /\bQ(\d)/i.exec(text)?.[1] ?? NaN);
  if (!(period >= 1)) return null;
  if (period > periods) return 0.97;
  if (event.sport === "baseball") return Math.min(0.98, (period - 1 + (/^(bot|mid)/i.test(text) ? 0.5 : /^end/i.test(text) ? 1 : 0)) / periods);
  if (/^end/i.test(text)) return Math.min(0.98, period / periods);
  const clock = /(\d{1,2}):(\d{2})/.exec(text);
  const left = clock ? Number(clock[1]) + Number(clock[2]) / 60 : /^\d+\.\d\b/.test(text) ? Number.parseFloat(text) / 60 : minutes / 2;
  return Math.min(0.995, Math.max(0, (period - Math.min(1, left / minutes)) / periods));
}

/**
 * Probabilidade a meio do jogo: a diferença final segue uma normal centrada na diferença atual mais o que ainda
 * se espera, com a incerteza a encolher com o tempo que falta (Stern, 1994).
 */
export function liveWinProbability(event: MultiSportEvent, before: number | null): number | null {
  if (event.sport === "tennis") return event.linescores ? event.analysis?.liveStudy?.liveWinProbHome ?? null : null;
  const sd = MARGIN_SD[event.sport];
  const elapsed = elapsedShare(event);
  const margin = Number(event.homeScore) - Number(event.awayScore);
  if (!sd || elapsed === null || event.homeScore === null || event.awayScore === null || !Number.isFinite(margin)) return null;
  const left = Math.max(0.004, 1 - elapsed);
  const expected = sd * normalQuantile(Math.min(0.99, Math.max(0.01, before ?? 0.5)));
  return Math.min(0.99, Math.max(0.01, normalCdf((margin + expected * left) / (sd * Math.sqrt(left)))));
}

/** Margem que as casas põem num só preço. */
const ONE_SIDE_MARGIN = 1.04;
/**
 * Probabilidade da casa segundo o mercado. Quando o favorito é tão claro que só há odd do outro lado, ou só handicap,
 * esse preço chega: ignorá-lo deixava o modelo dar 31% a uma equipa que paga 64.
 */
export function marketHome(event: MultiSportEvent): number | null {
  const { odds } = event;
  if (!odds) return null;
  if (odds.fairHome !== null) return odds.fairHome;
  const single = odds.homeOdds ?? odds.awayOdds;
  if (single !== null && single > 1) {
    const p = 1 / (single * ONE_SIDE_MARGIN);
    return odds.homeOdds !== null ? p : 1 - p;
  }
  const line = Math.abs(Number(/([+-]\d{1,2}(?:\.\d)?)$/.exec(odds.details ?? "")?.[1] ?? NaN));
  const sd = MARGIN_SD[event.sport];
  const model = event.analysis?.modelProbHome ?? null;
  // A sigla da equipa não chega para saber de que lado é um handicap curto.
  if (!sd || model === null || !(line >= sd / 2)) return null;
  const favourite = normalCdf(line / sd);
  return model >= 0.5 ? favourite : 1 - favourite;
}

/** Durante o jogo o quadro da ESPN perde as odds; o resumo do jogo ainda guarda as de fecho. */
export function withClosingOdds(event: MultiSportEvent, summary: MultiSportEventSummary | null): MultiSportEvent {
  const close = summary?.lineMovement;
  if (!close || event.odds?.homeOdds || event.odds?.awayOdds) return event;
  const homeOdds = americanOddsToDecimal(close.mlHomeClose ?? undefined), awayOdds = americanOddsToDecimal(close.mlAwayClose ?? undefined);
  // Aqui o handicap vem com sinal da equipa da casa, por isso serve quando não há odd de vencedor.
  const spread = close.spreadClose === null ? NaN : Number(close.spreadClose), sd = MARGIN_SD[event.sport];
  const bySpread = sd && Number.isFinite(spread) && Math.abs(spread) < 80 ? normalCdf(-spread / sd) : null;
  if (homeOdds === null && awayOdds === null && bySpread === null) return event;
  const fair = homeOdds !== null && awayOdds !== null ? powerDeVigBinary(homeOdds, awayOdds)
    : homeOdds === null && awayOdds === null && bySpread !== null ? { pA: bySpread, pB: 1 - bySpread, overround: null } : null;
  return { ...event, odds: {
    provider: close.provider, details: event.odds?.details ?? null, overUnder: event.odds?.overUnder ?? null,
    homeOdds, awayOdds, fairHome: fair?.pA ?? null, fairAway: fair?.pB ?? null, overround: fair?.overround ?? null,
  } };
}

export type SportForecast = { home: number; away: number; source: "mercado" | "elo" | "modelo" | "ao vivo" };

/** Antes do jogo manda o mercado sem margem, que acerta mais do que os nossos modelos; sem odds fica o modelo. */
export function sportForecast(event: MultiSportEvent): SportForecast | null {
  const fair = marketHome(event);
  const model = event.analysis?.modelProbHome ?? null;
  const before = fair ?? model;
  if (event.phase === "in") {
    const home = liveWinProbability(event, before);
    return home === null ? null : { home, away: 1 - home, source: "ao vivo" };
  }
  if (event.phase === "post" || before === null) return null;
  return { home: before, away: 1 - before, source: fair !== null ? "mercado" : event.analysis?.basis.startsWith("Elo com") ? "elo" : "modelo" };
}

export type SportBet = { id: string; market: string; title: string; probability: number; fairOdds: number; bookOdds: number | null; testing: boolean };

export const winnerPick = (event: MultiSportEvent, side: SportSide): SportBet | null => {
  const forecast = sportForecast(event);
  if (!forecast || event.phase !== "pre") return null;
  const probability = forecast[side];
  return {
    id: side === "home" ? "1" : "2", market: `Vencedor · ${event[side]}`, title: `${event[side]} vence`, probability, fairOdds: 1 / probability,
    bookOdds: (side === "home" ? event.odds?.homeOdds : event.odds?.awayOdds) ?? null, testing: forecast.source === "modelo",
  };
};

/** "cobre -4.5" passa a "vence por 5 ou mais pontos". */
export function handicapTitle(team: string, line: number, unit: string): string {
  if (line === 0) return `${team} vence (empate devolve)`;
  const whole = Number.isInteger(line);
  if (line < 0) {
    const by = Math.floor(-line) + 1;
    return `${team} vence por ${by} ou mais ${unit}${whole ? ` (por ${-line}, devolvem)` : ""}`;
  }
  const by = Math.floor(line) + 1;
  return by === 1 ? `${team} não perde` : `${team} não perde por ${by} ou mais ${unit}${whole ? ` (por ${line}, devolvem)` : ""}`;
}

/** O vencedor mais provável e, quando há linhas publicadas, o que o modelo espera do total e do handicap. */
export function sportBets(event: MultiSportEvent): SportBet[] {
  const forecast = sportForecast(event);
  if (!forecast || event.phase !== "pre") return [];
  const unit = SPORT_UNIT[event.sport];
  const winner = winnerPick(event, forecast.home >= forecast.away ? "home" : "away");
  const others = (event.analysis?.preMatchStudy?.topOpportunities ?? []).flatMap((item): SportBet[] => {
    const { probability } = item;
    // Uma linha do mercado vale perto de 50%: muito acima disso o erro é do modelo.
    if (probability === null || !(probability >= 0.5) || probability > 0.75) return [];
    let title: string | null = null;
    if (item.id === "ms-ou") title = `${item.market} ${unit}`;
    if (item.id === "ms-tennis-sets") title = item.market;
    if (item.id === "ms-spread") {
      const team = item.selection.startsWith(event.home) ? event.home : event.away;
      const line = Number(/([+-]?\d+(?:\.\d+)?)$/.exec(item.selection)?.[1] ?? NaN);
      title = Number.isFinite(line) ? handicapTitle(team, line, unit) : null;
    }
    return title ? [{ id: item.id, market: item.market, title, probability, fairOdds: 1 / probability, bookOdds: null, testing: true }] : [];
  });
  return [...(winner ? [winner] : []), ...others];
}

const MIN_FAIR_ODDS = 1.1;
/** Vencedores mais prováveis do dia, sem os favoritos que não pagam nada. */
export const topSportPicks = (events: MultiSportEvent[], limit = 5) =>
  events
    .flatMap((event) => {
      const forecast = sportForecast(event);
      const pick = forecast && winnerPick(event, forecast.home >= forecast.away ? "home" : "away");
      return pick && !pick.testing && pick.probability >= 0.6 && pick.fairOdds >= MIN_FAIR_ODDS ? [{ event, pick }] : [];
    })
    .sort((a, b) => b.pick.probability - a.pick.probability)
    .slice(0, limit);

const lisbon = (iso: string, options: Intl.DateTimeFormatOptions, locale = "pt-PT") => new Date(iso).toLocaleString(locale, { timeZone: "Europe/Lisbon", ...options });

/** Hora de Portugal; os jogos americanos da madrugada dizem o dia. `day` é o dia aberto, em AAAAMMDD. */
export function startLabel(iso: string, day: string): string {
  if (!Number.isFinite(Date.parse(iso))) return "Hora por confirmar";
  const time = lisbon(iso, { hour: "2-digit", minute: "2-digit" });
  const own = lisbon(iso, { year: "numeric", month: "2-digit", day: "2-digit" }, "en-CA").replace(/-/g, "");
  return own === day ? time : `${lisbon(iso, { weekday: "short" }).replace(/\.$/, "")}, ${time}`;
}

const LEADER: Record<string, string> = {
  points: "pontos", pts: "pontos", rebounds: "ressaltos", reb: "ressaltos", assists: "assistências", ast: "assistências",
  goals: "golos", g: "golos", a: "assistências", saves: "defesas", "passing yards": "jardas de passe", pass: "jardas de passe",
  "rushing yards": "jardas de corrida", rush: "jardas de corrida", "receiving yards": "jardas de receção", rec: "jardas de receção",
  "home runs": "home runs", "runs batted in": "corridas impulsionadas",
};
export const leaderLines = (event: MultiSportEvent): string[] =>
  (event.leaders ?? []).flatMap((item) => {
    const what = LEADER[item.category.toLowerCase().replace(/ leader$/, "")];
    return what && /^\d+(\.\d+)?$/.test(item.value) ? [`${item.player}, ${item.value} ${what}`] : [];
  });
