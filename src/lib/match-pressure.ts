/**
 * Pressão em campo a partir das jogadas com posição publicadas pela ESPN.
 *
 * Coordenadas 0–100, com cada equipa a atacar para x = 100. Os coeficientes dos golos esperados e a grelha
 * de perigo foram ajustados com os dados abertos da StatsBomb (Premier League e La Liga 2015/16) e testados
 * na Serie A 2015/16. Ver docs/AGENT_ARCHITECTURE.md.
 */
export type CompactPlay = [
  period: number,
  second: number,
  /** Índice da equipa em `CompactPlays.teams`. */
  team: 0 | 1,
  kind: PlayKind,
  x: number,
  y: number,
  /** Só nos remates: cabeça, livre direto, penálti, golo. */
  shot?: { head?: 1; freeKick?: 1; penalty?: 1; goal?: 1; player?: string },
];
/** p passe · t toque ou drible · s remate · r recuperação de bola */
export type PlayKind = "p" | "t" | "s" | "r";
export type CompactPlays = { available: boolean; teams: string[]; plays: CompactPlay[] };

export type PressureShot = {
  side: "home" | "away";
  minute: number;
  x: number;
  y: number;
  xg: number;
  goal: boolean;
  player: string | null;
};
export type PressureSide = {
  /** Presença com bola por zona, 0–1, 12 colunas (ataque à direita) × 8 linhas (de cima para baixo). */
  heat: number[][];
  xg: number;
  shots: number;
  finalThirdPasses: number;
  /** Bolas recuperadas no meio-campo do adversário. */
  highRegains: number;
};
export type MatchPressure = {
  home: PressureSide;
  away: PressureSide;
  /** Fatia dos passes no último terço que é da equipa da casa, 0–1. `null` com poucos dados. */
  tilt: number | null;
  /** O mesmo, só nos últimos 15 minutos jogados. */
  recentTilt: number | null;
  recentXg: { home: number; away: number };
  /** Perigo criado por blocos de 3 minutos, casa e fora. */
  momentum: Array<{ minute: number; home: number; away: number }>;
  shots: PressureShot[];
  lastMinute: number;
};

export const HEAT_COLUMNS = 12;
export const HEAT_ROWS = 8;
const MOMENTUM_STEP = 3;

/** Golos esperados nas 10 ações seguintes (em milésimos), por zona do campo. Simétrica nos dois lados. */
const THREAT = [
  [2.5, 3.4, 4.5, 5.0], [3.5, 4.9, 5.8, 6.0], [4.6, 5.1, 5.6, 6.1], [5.0, 6.2, 6.6, 7.1],
  [5.9, 7.3, 7.8, 8.0], [7.1, 8.3, 9.0, 9.7], [9.0, 10.0, 11.6, 10.9], [10.9, 13.6, 15.6, 17.1],
  [14.1, 18.4, 20.8, 22.7], [18.0, 23.6, 28.6, 29.4], [22.5, 32.0, 38.2, 44.7], [42.2, 39.1, 55.3, 89.0],
] as const;

/** Remates da mesma equipa a menos disto são recargas: juntos valem no máximo um golo. */
const REBOUND_SECONDS = 5;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function zoneThreat(x: number, y: number): number {
  const column = Math.floor(clamp(x, 0, 99.9) / 100 * HEAT_COLUMNS);
  const row = Math.floor(clamp(y, 0, 99.9) / 100 * HEAT_ROWS);
  return THREAT[column][Math.min(row, HEAT_ROWS - 1 - row)] / 1000;
}

/** Probabilidade de golo de um remate pela posição, tipo e parte do corpo. */
export function shotXg(x: number, y: number, kind: { head?: 1; freeKick?: 1; penalty?: 1 } = {}): number {
  if (kind.penalty) return 0.76;
  const dx = (100 - clamp(x, 0, 100)) * 1.05;
  const dy = (y - 50) * 0.68;
  const distance = Math.max(1, Math.hypot(dx, dy));
  const raw = Math.atan2(7.32 * dx, dx * dx + dy * dy - 13.4);
  const angle = raw < 0 ? raw + Math.PI : raw;
  const logit = 2.236 - 1.81 * Math.log(distance) + 0.602 * angle - (kind.head ? 1.2 : 0) + (kind.freeKick ? 0.735 : 0);
  return 1 / (1 + Math.exp(-logit));
}

type RawPlay = {
  type?: { text?: string; type?: string };
  text?: string;
  period?: { number?: number };
  clock?: { value?: number };
  team?: { $ref?: string };
  scoringPlay?: boolean;
  ownGoal?: boolean;
  penaltyKick?: boolean;
  shootout?: boolean;
  contactType?: { text?: string };
  participants?: Array<{ jersey?: string }>;
  shortText?: string;
  fieldPositionX?: number;
  fieldPositionY?: number;
};

function classifyPlay(play: RawPlay): PlayKind | null {
  const slug = String(play.type?.type ?? play.type?.text ?? "").toLowerCase().replace(/[\s_]+/g, "-");
  const text = String(play.text ?? "");
  if (play.shootout || play.ownGoal || /own-goal/.test(slug)) return null;
  if (play.scoringPlay || /^shot|^goal(?!-?kick)|^penalty-+(?:scored|missed|saved)|^attempt-(?:saved|missed|blocked)|^(?:miss|post)$/.test(slug)) return "s";
  if (/^attempt (?:saved|missed|blocked)|hits the (?:bar|left post|right post|post)/i.test(text)) return "s";
  if (/^(?:pass|cross|long-ball|through-ball|corner|corner-kick|corner-awarded|free-kick|offside-pass)$/.test(slug)) return "p";
  if (/^(?:ball-touch|take-on|dribble|carry)$/.test(slug)) return "t";
  if (/^(?:interception|tackle|ball-recovery)/.test(slug)) return "r";
  return null;
}

/** Reduz as jogadas da ESPN (≈1,7 KB cada) ao que o mapa precisa. */
export function compactPlays(items: unknown[]): CompactPlays {
  const teams: string[] = [];
  const plays: CompactPlay[] = [];
  for (const item of items) {
    const play = item as RawPlay | null;
    if (!play || typeof play !== "object") continue;
    const kind = classifyPlay(play);
    const teamId = /\/teams\/(\d+)/.exec(String(play.team?.$ref ?? ""))?.[1];
    const x = play.fieldPositionX, y = play.fieldPositionY, second = play.clock?.value;
    if (!kind || !teamId || typeof x !== "number" || typeof y !== "number" || typeof second !== "number") continue;
    if (![x, y, second].every(Number.isFinite)) continue;
    let index = teams.indexOf(teamId);
    if (index < 0) {
      if (teams.length === 2) continue;
      index = teams.push(teamId) - 1;
    }
    const row: CompactPlay = [
      play.period?.number ?? 1,
      Math.round(second),
      index as 0 | 1,
      kind,
      Math.round(clamp(x, 0, 100)),
      Math.round(clamp(y, 0, 100)),
    ];
    if (kind === "s") {
      const text = String(play.text ?? "");
      const player = /\. ([^.()]+?) \(/.exec(text)?.[1] ?? /^([^.()]+?) \(/.exec(text)?.[1];
      row.push({
        ...(/head/i.test(String(play.contactType?.text ?? "")) || /\bheader\b/i.test(text) ? { head: 1 as const } : {}),
        ...(/from a (?:direct )?free kick/i.test(text) ? { freeKick: 1 as const } : {}),
        ...(play.penaltyKick || /^penalty/i.test(String(play.type?.text ?? "")) ? { penalty: 1 as const } : {}),
        ...(play.scoringPlay ? { goal: 1 as const } : {}),
        ...(player ? { player: player.trim().slice(0, 60) } : {}),
      });
    }
    plays.push(row);
  }
  return { available: plays.length > 0, teams, plays };
}

const emptySide = (): PressureSide => ({
  heat: Array.from({ length: HEAT_COLUMNS }, () => Array.from({ length: HEAT_ROWS }, () => 0)),
  xg: 0, shots: 0, finalThirdPasses: 0, highRegains: 0,
});

/** Suaviza a contagem por zona e normaliza pela zona mais usada pelas duas equipas. */
function smoothHeat(counts: number[][]): number[][] {
  return counts.map((column, i) => column.map((_, j) => {
    let sum = 0, weight = 0;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const value = counts[i + di]?.[j + dj];
      if (value === undefined) continue;
      const w = di === 0 && dj === 0 ? 4 : di === 0 || dj === 0 ? 2 : 1;
      sum += value * w; weight += w;
    }
    return sum / weight;
  }));
}

/** O relógio da ESPN recomeça em 45:00 na 2.ª parte: os descontos da 1.ª ficam no minuto 45. */
function playMinute(period: number, second: number): number {
  const minute = second / 60;
  return period <= 1 ? Math.min(45, minute) : period === 2 ? clamp(minute, 45, 90) : Math.max(90, minute);
}

const share = (home: number, away: number, minimum: number) => (home + away >= minimum ? home / (home + away) : null);

export function analysePressure(
  data: CompactPlays | null | undefined,
  homeTeamId: string | null | undefined,
  awayTeamId?: string | null,
): MatchPressure | null {
  if (!data?.available || !Array.isArray(data.plays) || !homeTeamId) return null;
  const homeIndex = data.teams.indexOf(homeTeamId);
  const awayIndex = awayTeamId ? data.teams.indexOf(awayTeamId) : -1;
  if (homeIndex < 0 && awayIndex < 0) return null;
  const isHome = (team: number) => (homeIndex >= 0 ? team === homeIndex : team !== awayIndex);

  const sides = { home: emptySide(), away: emptySide() };
  const shots: PressureShot[] = [];
  const recent = { home: 0, away: 0 }, recentXg = { home: 0, away: 0 };
  // Uma jogada fora de ordem não pode avançar o relógio: conta o minuto mais alto com jogadas.
  const lastMinute = data.plays.reduce((max, p) => Math.max(max, playMinute(p[0], p[1])), 0);
  const steps = Math.max(1, Math.ceil(Math.max(lastMinute, 0.1) / MOMENTUM_STEP));
  const momentum = Array.from({ length: steps }, (_, i) => ({ minute: i * MOMENTUM_STEP, home: 0, away: 0 }));

  const attack = { home: { period: 0, second: -99, missed: 1 }, away: { period: 0, second: -99, missed: 1 } };
  for (const [period, second, team, kind, x, y, info] of data.plays) {
    const side = isHome(team) ? "home" as const : "away" as const;
    const target = sides[side];
    const minute = playMinute(period, second);
    const isRecent = minute > lastMinute - 15;
    if (kind === "r") {
      if (x > 50) target.highRegains += 1;
      continue;
    }
    const slot = momentum[Math.min(steps - 1, Math.floor(minute / MOMENTUM_STEP))];
    target.heat[Math.min(HEAT_COLUMNS - 1, Math.floor(x / 100 * HEAT_COLUMNS))][Math.min(HEAT_ROWS - 1, Math.floor(y / 100 * HEAT_ROWS))] += 1;
    if (kind === "p" && x > 66.7) {
      target.finalThirdPasses += 1;
      if (isRecent) recent[side] += 1;
    }
    if (kind === "s") {
      const xg = shotXg(x, y, info);
      const last = attack[side];
      const missed = last.period === period && second - last.second <= REBOUND_SECONDS ? last.missed : 1;
      // O que este remate acrescenta à hipótese de a jogada acabar em golo.
      const added = missed * xg;
      attack[side] = { period, second, missed: missed * (1 - xg) };
      target.xg += added;
      target.shots += 1;
      if (isRecent) recentXg[side] += added;
      slot[side] += added;
      shots.push({ side, minute, x, y, xg, goal: Boolean(info?.goal), player: info?.player ?? null });
    } else if (x >= 50) {
      slot[side] += zoneThreat(x, y);
    }
  }

  const heat = { home: smoothHeat(sides.home.heat), away: smoothHeat(sides.away.heat) };
  const peak = Math.max(1e-9, ...heat.home.flat(), ...heat.away.flat());
  for (const side of ["home", "away"] as const) {
    // As linhas passam a ir de cima para baixo no desenho: y = 100 é a ala esquerda de quem ataca.
    sides[side].heat = heat[side].map((column) => column.map((value) => value / peak).reverse());
    sides[side].xg = Number(sides[side].xg.toFixed(2));
  }
  return {
    ...sides,
    tilt: share(sides.home.finalThirdPasses, sides.away.finalThirdPasses, 12),
    recentTilt: share(recent.home, recent.away, 8),
    recentXg: { home: Number(recentXg.home.toFixed(2)), away: Number(recentXg.away.toFixed(2)) },
    momentum,
    shots,
    lastMinute,
  };
}

/** Uma frase sobre quem está por cima, para cartões e Telegram. `null` quando não há domínio claro. */
export function describePressure(pressure: MatchPressure | null | undefined, home: string, away: string): string | null {
  if (!pressure || pressure.recentTilt === null || pressure.lastMinute < 10) return null;
  const side = pressure.recentTilt >= 0.62 ? "home" : pressure.recentTilt <= 0.38 ? "away" : null;
  if (!side) return "Domínio repartido nos últimos 15 minutos";
  const percent = Math.round((side === "home" ? pressure.recentTilt : 1 - pressure.recentTilt) * 100);
  return `${side === "home" ? home : away} por cima: ${percent}% dos passes no último terço nos últimos 15 minutos`;
}
