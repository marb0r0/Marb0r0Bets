/** Diário de tips com CLV, post-mortem, banca, calibração e fiabilidade de agentes */

import type { ConfidenceGrade } from "./tipster-engine.ts";
import { registerTipResult } from "./tipster-rules.ts";
import { settleBankrollBetByTipId } from "./bankroll.ts";
import { recordTipFamiliesOutcome } from "./agent-family-stats.ts";
import { updateCalibrationFromJournal } from "./agent-evolution.ts";

export const TIP_JOURNAL_KEY = "marb0ro-bets:tip-journal:v1";
export const TIP_JOURNAL_MAX = 5000;

export type ErrorTag =
  | "modelo"
  | "lineup"
  | "variance"
  | "odd_late"
  | "disciplina"
  | "dados"
  | "outro";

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
  outcome?: "won" | "lost" | "void" | "pending";
  closingOdds?: number;
  clv?: number;
  notes?: string;
  errorTag?: ErrorTag;
  postMortem?: string;
  transparencyScore?: number;
  agentFamilies?: string[];
};

export interface SimpleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const ERROR_TAGS: ErrorTag[] = ["modelo", "lineup", "variance", "odd_late", "disciplina", "dados", "outro"];

function validEntry(v: unknown): TipJournalEntry | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.id !== "string" || typeof r.matchId !== "string") return null;
  if (typeof r.match !== "string" || typeof r.league !== "string") return null;
  if (!["A+", "A", "B", "C"].includes(String(r.grade))) return null;
  if (!Number.isFinite(Number(r.probability)) || !Number.isFinite(Number(r.odds))) return null;
  const errorTag = ERROR_TAGS.includes(r.errorTag as ErrorTag) ? (r.errorTag as ErrorTag) : undefined;
  const agentFamilies = Array.isArray(r.agentFamilies)
    ? r.agentFamilies.map(String).filter(Boolean)
    : undefined;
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
    outcome:
      r.outcome === "won" || r.outcome === "lost" || r.outcome === "void" || r.outcome === "pending"
        ? r.outcome
        : "pending",
    closingOdds: Number.isFinite(Number(r.closingOdds)) ? Number(r.closingOdds) : undefined,
    clv: Number.isFinite(Number(r.clv)) ? Number(r.clv) : undefined,
    notes: typeof r.notes === "string" ? r.notes : undefined,
    errorTag,
    postMortem: typeof r.postMortem === "string" ? r.postMortem : undefined,
    transparencyScore: Number.isFinite(Number(r.transparencyScore))
      ? Number(r.transparencyScore)
      : undefined,
    agentFamilies,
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
  try {
    storage.setItem(TIP_JOURNAL_KEY, JSON.stringify(cleaned));
  } catch {
    // storage quota / private mode unavailable
  }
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
  opts?: { closingOdds?: number; errorTag?: ErrorTag; postMortem?: string; skipBankrollSettlement?: boolean }
): TipJournalEntry[] {
  const current = loadTipJournal(storage);
  let changed: TipJournalEntry | null = null;
  const next = current.map((e) => {
    if (e.id !== id) return e;
    if (e.outcome && e.outcome !== "pending") return e;
    const closingOdds = opts?.closingOdds;
    const clv = closingOdds && closingOdds > 1 ? e.odds / closingOdds - 1 : e.clv;
    changed = {
      ...e,
      outcome,
      ...(closingOdds && closingOdds > 1 ? { closingOdds, clv } : {}),
      ...(opts?.errorTag ? { errorTag: opts.errorTag } : {}),
      ...(opts?.postMortem ? { postMortem: opts.postMortem } : {}),
    };
    return changed;
  });
  const saved = saveTipJournal(storage, next);
  if (changed) {
    try {
      if (outcome === "won" || outcome === "lost") {
        registerTipResult(storage, outcome === "won");
        recordTipFamiliesOutcome(
          storage,
          (changed as TipJournalEntry).agentFamilies,
          outcome === "won",
          Math.min(0.95, Math.max(0.4, (changed as TipJournalEntry).probability))
        );
      }
      if (!opts?.skipBankrollSettlement) {
        settleBankrollBetByTipId(
          storage,
          id,
          outcome,
          opts?.closingOdds && opts.closingOdds > 1 ? opts.closingOdds : undefined
        );
      }
      updateCalibrationFromJournal(storage);
    } catch {
      /* optional modules */
    }
  }
  return saved;
}

export function setTipPostMortem(
  storage: SimpleStorage,
  id: string,
  postMortem: string,
  errorTag?: ErrorTag
): TipJournalEntry[] {
  const current = loadTipJournal(storage);
  return saveTipJournal(
    storage,
    current.map((e) =>
      e.id === id ? { ...e, postMortem, ...(errorTag ? { errorTag } : {}) } : e
    )
  );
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
  errorBreakdown: Partial<Record<ErrorTag, number>>;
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
  const errorBreakdown: Partial<Record<ErrorTag, number>> = {};
  for (const e of recent) {
    if (e.outcome === "lost" && e.errorTag) {
      errorBreakdown[e.errorTag] = (errorBreakdown[e.errorTag] ?? 0) + 1;
    }
  }
  const notes: string[] = [];
  if (recent.length === 0) notes.push("Sem apostas nesta semana.");
  if (byGrade["A+"] + byGrade.A === 0 && recent.length > 0) {
    notes.push("Nenhuma aposta com nota A ou A+. Apostar pouco também é bom.");
  }
  if (settled.length >= 5 && won / settled.length < 0.45) {
    notes.push("Taxa de acerto semanal abaixo de 45%: vê em que ligas e apostas estás a falhar.");
  }
  if (clvs.length >= 5) {
    const avg = clvs.reduce((s, x) => s + x, 0) / clvs.length;
    notes.push(
      avg > 0
        ? `Estás a apanhar odds melhores do que a final (${(avg * 100).toFixed(1)}% em média).`
        : `As odds têm subido depois de apostares (${(avg * 100).toFixed(1)}% em média): talvez compense esperar.`
    );
  }
  const topError = Object.entries(errorBreakdown).sort((a, b) => b[1] - a[1])[0];
  if (topError) notes.push(`Erro mais frequente nas que perdeste: ${topError[0]} (${topError[1]}x).`);
  const missingPm = settled.filter((e) => e.outcome === "lost" && !e.postMortem).length;
  if (missingPm > 0) notes.push(missingPm === 1 ? "Falta escrever o que correu mal numa das apostas perdidas." : `Falta escrever o que correu mal em ${missingPm} apostas perdidas.`);
  const start = new Date(now - weekMs);
  return {
    weekLabel: `${start.toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" })} – ${new Date(now).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon" })}`,
    total: recent.length,
    byGrade,
    settled: settled.length,
    won,
    lost,
    hitRate: settled.length ? won / settled.length : null,
    avgEdge: edges.length ? edges.reduce((s, x) => s + x, 0) / edges.length : null,
    avgClv: clvs.length ? clvs.reduce((s, x) => s + x, 0) / clvs.length : null,
    notes,
    errorBreakdown,
  };
}
