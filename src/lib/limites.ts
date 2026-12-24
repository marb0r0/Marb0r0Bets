/** Limites de perda e pausas que o próprio utilizador define. Apertar é imediato; aliviar só vale passadas 24 horas. */
import { loadBetLedger, type BetRecord } from "./bet-ledger.ts";

type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void };
export const LIMITS_KEY = "marb0ro-bets:limites:v1";
export const PERIODS = ["dia", "semana", "mes"] as const;
export type Period = (typeof PERIODS)[number];
/** `seguidas`: apostas perdidas seguidas que obrigam a parar 24 horas. */
const FIELDS = [...PERIODS, "seguidas"] as const;
export type LossLimits = Partial<Record<(typeof FIELDS)[number], number>>;
type Saved = { limits: LossLimits; pending?: { limits: LossLimits; from: string }; pauseUntil?: string };
const COOLDOWN = 24 * 60 * 60 * 1000;
export const PERIOD_TEXT: Record<Period, string> = { dia: "de hoje", semana: "desta semana", mes: "deste mês" };

const clean = (value: unknown): LossLimits => {
  const row = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(FIELDS.flatMap((p) => { const v = row[p]; return typeof v === "number" && Number.isFinite(v) && v > 0 ? [[p, v]] : []; }));
};
const validDate = (value: unknown): value is string => typeof value === "string" && Number.isFinite(Date.parse(value));

export function loadLimits(storage: Store, now = Date.now()): Saved {
  try {
    const row = JSON.parse(storage.getItem(LIMITS_KEY) ?? "{}") as Partial<Saved> | null;
    const pending = row?.pending && validDate(row.pending.from) ? { limits: clean(row.pending.limits), from: row.pending.from } : undefined;
    const due = pending && Date.parse(pending.from) <= now;
    return {
      limits: due ? pending.limits : clean(row?.limits),
      ...(pending && !due ? { pending } : {}),
      ...(validDate(row?.pauseUntil) && Date.parse(row.pauseUntil) > now ? { pauseUntil: row.pauseUntil } : {}),
    };
  } catch {
    return { limits: {} };
  }
}

export function requestLimits(storage: Store, wanted: LossLimits, now = Date.now()): Saved {
  const current = loadLimits(storage, now), target = clean(wanted);
  const limits: LossLimits = {};
  for (const p of FIELDS) {
    const old = current.limits[p], next = target[p];
    const value = old === undefined ? next : Math.min(old, next ?? old);
    if (value !== undefined) limits[p] = value;
  }
  const waits = FIELDS.some((p) => limits[p] !== target[p]);
  const saved: Saved = {
    limits,
    ...(waits ? { pending: { limits: target, from: new Date(now + COOLDOWN).toISOString() } } : {}),
    ...(current.pauseUntil ? { pauseUntil: current.pauseUntil } : {}),
  };
  storage.setItem(LIMITS_KEY, JSON.stringify(saved));
  return saved;
}

/** Uma pausa só pode ficar mais longa. */
export function startPause(storage: Store, days: number, now = Date.now()): Saved {
  const current = loadLimits(storage, now);
  const until = Math.max(now + days * COOLDOWN, current.pauseUntil ? Date.parse(current.pauseUntil) : 0);
  const saved: Saved = { ...current, pauseUntil: new Date(until).toISOString() };
  storage.setItem(LIMITS_KEY, JSON.stringify(saved));
  return saved;
}

const dayKey = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" });

/** Quanto se perdeu em cada período, já descontados os ganhos. */
export function lossesOf(bets: BetRecord[], now = Date.now()): Record<Period, number> {
  const today = dayKey(now), at = Date.parse(`${today}T12:00:00Z`);
  const monday = new Date(at - ((new Date(at).getUTCDay() + 6) % 7) * COOLDOWN).toISOString().slice(0, 10);
  const from: Record<Period, string> = { dia: today, semana: monday, mes: `${today.slice(0, 7)}-01` };
  const net: Record<Period, number> = { dia: 0, semana: 0, mes: 0 };
  for (const bet of bets) {
    if (bet.status !== "won" && bet.status !== "lost") continue;
    const day = dayKey(Date.parse(bet.settledAt ?? bet.kickoff));
    if (day > today) continue;
    const pnl = bet.status === "won" ? bet.stake * (bet.odds - 1) : -bet.stake;
    for (const p of PERIODS) if (day >= from[p]) net[p] += pnl;
  }
  return { dia: Math.max(0, -net.dia), semana: Math.max(0, -net.semana), mes: Math.max(0, -net.mes) };
}

/** Até quando dura a paragem por perdas seguidas, ou `null`. */
export function streakStop(bets: BetRecord[], wanted: number, now = Date.now()): number | null {
  const closed = bets.filter((b) => b.status === "won" || b.status === "lost").sort((a, b) => Date.parse(b.settledAt ?? b.kickoff) - Date.parse(a.settledAt ?? a.kickoff));
  if (closed.length < wanted || closed.slice(0, wanted).some((b) => b.status !== "lost")) return null;
  const until = Date.parse(closed[0].settledAt ?? closed[0].kickoff) + COOLDOWN;
  return until > now ? until : null;
}

/** Razão para não registar mais apostas agora, ou `null`. */
export function limitBlock(storage: Store, now = Date.now()): string | null {
  const { limits, pauseUntil } = loadLimits(storage, now);
  if (pauseUntil) return "Estás em pausa. Não registes apostas novas.";
  if (!Object.keys(limits).length) return null;
  const bets = loadBetLedger(storage), losses = lossesOf(bets, now);
  const stop = limits.seguidas ? streakStop(bets, limits.seguidas, now) : null;
  if (stop) return `Perdeste ${limits.seguidas} apostas seguidas. Podes voltar a registar a ${new Date(stop).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.`;
  const hit = PERIODS.find((p) => limits[p] !== undefined && losses[p] >= limits[p]!);
  return hit ? `Chegaste ao teu limite de perda ${PERIOD_TEXT[hit]} (${limits[hit]!.toFixed(2).replace(".", ",")} €). Faz uma pausa.` : null;
}
