/** Diário de tips com revisão semanal */

import type { ConfidenceGrade } from "./tipster-engine.ts";

export const TIP_JOURNAL_KEY = "marb0ro-bets:tip-journal:v1";
export const TIP_JOURNAL_MAX = 5000;

export type TipJournalEntry = {
  id: string;
  matchId: string;
  match: string;
  league: string;
  market: string;
  selection: string;
  grade: ConfidenceGrade;
  probability: number;
  odds: number;
  edge: number;
  expectedValue: number;
  stakePct: number;
  reasons: string[];
  cautions: string[];
  capturedAt: string;
  kickoff: string;
  /** Resultado posterior */
  outcome?: "won" | "lost" | "void" | "pending";
  closingOdds?: number;
  clv?: number;
  notes?: string;
};

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function validEntry(v: unknown): TipJournalEntry | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.matchId !== "string") return null;
  if (typeof r.match !== "string" || typeof r.league !== "string") return null;
  if (!["A+", "A", "B", "C"].includes(String(r.grade))) return null;
  if (!Number.isFinite(Number(r.probability)) || !Number.isFinite(Number(r.odds))) return null;
  return {
    id: String(r.id),
    matchId: String(r.matchId),
    match: String(r.match),
    league: String(r.league),
    market: String(r.market ?? "1X2"),
    selection: String(r.selection ?? ""),
    grade: r.grade as ConfidenceGrade,
    probability: Number(r.probability),
    odds: Number(r.odds),
    edge: Number(r.edge) || 0,
    expectedValue: Number(r.expectedValue) || 0,
    stakePct: Number(r.stakePct) || 0,
    reasons: Array.isArray(r.reasons) ? r.reasons.map(String) : [],
    cautions: Array.isArray(r.cautions) ? r.cautions.map(String) : [],
    capturedAt: String(r.capturedAt ?? new Date().toISOString()),
    kickoff: String(r.kickoff ?? ""),
    outcome: r.outcome === "won" || r.outcome === "lost" || r.outcome === "void" || r.outcome === "pending"
      ? r.outcome
      : "pending",
    closingOdds: Number.isFinite(Number(r.closingOdds)) ? Number(r.closingOdds) : undefined,
    clv: Number.isFinite(Number(r.clv)) ? Number(r.clv) : undefined,
    notes: typeof r.notes === "string" ? r.notes : undefined,
  };
}

export function loadTipJournal(storage: SimpleStorage): TipJournalEntry[] {
  try {
    const parsed = JSON.parse(storage.getItem(TIP_JOURNAL_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.map(validEntry).filter((x): x is TipJournalEntry => !!x).slice(-TIP_JOURNAL_MAX);
  } catch {
    return [];
  }
}

export function saveTipJournal(storage: SimpleStorage, entries: TipJournalEntry[]): TipJournalEntry[] {
  const cleaned = entries.map(validEntry).filter((x): x is TipJournalEntry => !!x).slice(-TIP_JOURNAL_MAX);
  storage.setItem(TIP_JOURNAL_KEY, JSON.stringify(cleaned));
  return cleaned;
}

export function addTipEntry(
  storage: SimpleStorage,
  entry: Omit<TipJournalEntry, "outcome"> & { outcome?: TipJournalEntry["outcome"] }
): TipJournalEntry[] {
  const current = loadTipJournal(storage);
  if (current.some((e) => e.id === entry.id)) return current;
  const full: TipJournalEntry = { ...entry, outcome: entry.outcome ?? "pending" };
  return saveTipJournal(storage, [...current, full]);
}

export function updateTipOutcome(
  storage: SimpleStorage,
  id: string,
  outcome: "won" | "lost" | "void",
  closingOdds?: number
): TipJournalEntry[] {
  const current = loadTipJournal(storage);
  const next = current.map((e) => {
    if (e.id !== id) return e;
    const clv =
      closingOdds && closingOdds > 1 ? e.odds / closingOdds - 1 : e.clv;
    return {
      ...e,
      outcome,
      ...(closingOdds && closingOdds > 1 ? { closingOdds, clv } : {}),
    };
  });
  return saveTipJournal(storage, next);
}

export type WeeklyReview = {
  weekLabel: string;
  total: number;
  byGrade: Record<ConfidenceGrade, number>;
  settled: number;
  won: number;
  lost: number;
  hitRate: number | null;
  avgEdge: number | null;
  avgClv: number | null;
  notes: string[];
};

export function buildWeeklyReview(entries: TipJournalEntry[], now = Date.now()): WeeklyReview {
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const recent = entries.filter((e) => now - Date.parse(e.capturedAt) <= weekMs);
  const byGrade: Record<ConfidenceGrade, number> = { "A+": 0, A: 0, B: 0, C: 0 };
  for (const e of recent) byGrade[e.grade]++;
  const settled = recent.filter((e) => e.outcome === "won" || e.outcome === "lost");
  const won = settled.filter((e) => e.outcome === "won").length;
  const lost = settled.filter((e) => e.outcome === "lost").length;
  const edges = recent.map((e) => e.edge).filter((x) => Number.isFinite(x));
  const clvs = recent.map((e) => e.clv).filter((x): x is number => x !== undefined && Number.isFinite(x));
  const notes: string[] = [];
  if (recent.length === 0) notes.push("Sem tips nesta semana.");
  if (byGrade["A+"] + byGrade.A === 0 && recent.length > 0) {
    notes.push("Nenhuma tip A+/A — filtros a trabalhar (volume baixo é positivo).");
  }
  if (settled.length >= 5 && won / settled.length < 0.45) {
    notes.push("Taxa de acerto semanal abaixo de 45% — rever ligas e mercados.");
  }
  if (clvs.length >= 5) {
    const avg = clvs.reduce((s, x) => s + x, 0) / clvs.length;
    notes.push(
      avg > 0
        ? `CLV médio positivo (${(avg * 100).toFixed(1)}%) — a bater a closing line.`
        : `CLV médio negativo (${(avg * 100).toFixed(1)}%) — mercado a fechar contra as tips.`
    );
  }
  const start = new Date(now - weekMs);
  return {
    weekLabel: `${start.toLocaleDateString("pt-PT")} – ${new Date(now).toLocaleDateString("pt-PT")}`,
    total: recent.length,
    byGrade,
    settled: settled.length,
    won,
    lost,
    hitRate: settled.length ? won / settled.length : null,
    avgEdge: edges.length ? edges.reduce((s, x) => s + x, 0) / edges.length : null,
    avgClv: clvs.length ? clvs.reduce((s, x) => s + x, 0) / clvs.length : null,
    notes,
  };
}
