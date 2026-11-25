export const BET_LEDGER_KEY = "marb0ro-bets:bet-ledger:v1";
export const BET_LEDGER_SCHEMA = "marb0ro-bet-ledger/v1";
export const BET_LEDGER_MAX_RECORDS = 20000;
export const BET_LEDGER_MIN_SAMPLE = 30;

export type BetStatus = "pending" | "won" | "lost" | "void";
export type BetRecord = {
  id: string;
  matchId: string;
  match: string;
  league: string;
  market: string;
  selection: string;
  capturedAt: string;
  kickoff: string;
  probability: number;
  odds: number;
  stake: number;
  status: BetStatus;
  settledAt?: string;
  /** Grau tipster no momento da captura (A+, A, B, C) */
  grade?: "A+" | "A" | "B" | "C";
  /** Odd de fecho (closing line) quando disponível */
  closingOdds?: number;
  /** Closing Line Value = capturedOdds / closingOdds − 1 */
  clv?: number;
};
export type BetMetrics = {
  total: number;
  pending: number;
  settled: number;
  won: number;
  lost: number;
  void: number;
  staked: number;
  profit: number;
  roi: number | null;
  hitRate: number | null;
  averageOdds: number | null;
  expectedProfitAtCapture: number;
  maxDrawdown: number;
  sampleSufficient: boolean;
  /** CLV médio quando houver registos com closing line */
  averageClv: number | null;
  positiveClvRate: number | null;
};

export interface BetStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const text = (v: unknown, max = 160): v is string => typeof v === "string" && v.trim().length > 0 && v.trim().length <= max;

export function validateBetRecord(value: unknown): BetRecord | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (!text(r.id, 240) || !text(r.matchId, 240) || !text(r.match) || !text(r.league)
    || !text(r.market) || !text(r.selection) || !text(r.kickoff, 80)
    || !text(r.capturedAt, 80) || !Number.isFinite(Date.parse(r.kickoff as string))
    || !Number.isFinite(Date.parse(r.capturedAt as string))
    || !finite(r.probability) || r.probability < 0 || r.probability > 1
    || !finite(r.odds) || r.odds <= 1 || r.odds > 1000
    || !finite(r.stake) || r.stake <= 0 || r.stake > 100000
    || !["pending", "won", "lost", "void"].includes(String(r.status))) return null;
  if (r.settledAt !== undefined && (typeof r.settledAt !== "string" || !Number.isFinite(Date.parse(r.settledAt)))) return null;
  if ((r.status === "pending") === (r.settledAt !== undefined)) return null;
  const grade = r.grade === "A+" || r.grade === "A" || r.grade === "B" || r.grade === "C" ? r.grade : undefined;
  const closingOdds = finite(r.closingOdds) && r.closingOdds > 1 && r.closingOdds <= 1000 ? r.closingOdds : undefined;
  let clv: number | undefined;
  if (finite(r.clv)) clv = r.clv;
  else if (closingOdds !== undefined) clv = r.odds as number / closingOdds - 1;
  return {
    id: r.id.trim(),
    matchId: r.matchId.trim(),
    match: r.match.trim(),
    league: r.league.trim(),
    market: r.market.trim(),
    selection: r.selection.trim(),
    kickoff: new Date(r.kickoff as string).toISOString(),
    capturedAt: new Date(r.capturedAt as string).toISOString(),
    probability: r.probability as number,
    odds: r.odds as number,
    stake: r.stake as number,
    status: r.status as BetStatus,
    ...(r.settledAt ? { settledAt: new Date(r.settledAt as string).toISOString() } : {}),
    ...(grade ? { grade } : {}),
    ...(closingOdds !== undefined ? { closingOdds } : {}),
    ...(clv !== undefined ? { clv } : {}),
  };
}

export function loadBetLedger(storage: BetStorage): BetRecord[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(BET_LEDGER_KEY) ?? "[]");
    const rows = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" && Array.isArray((parsed as {records?:unknown}).records) ? (parsed as {records:unknown[]}).records : [];
    const seen = new Set<string>();
    return rows.map(validateBetRecord).filter((r): r is BetRecord => !!r && !seen.has(r.id) && !!seen.add(r.id)).slice(-BET_LEDGER_MAX_RECORDS);
  } catch { return []; }
}

export function saveBetLedger(storage: BetStorage, records: unknown[]): BetRecord[] {
  const seen = new Set<string>();
  const valid = records.map(validateBetRecord).filter((r): r is BetRecord => !!r && !seen.has(r.id) && !!seen.add(r.id)).slice(-BET_LEDGER_MAX_RECORDS);
  try {
    storage.setItem(BET_LEDGER_KEY, JSON.stringify(valid));
  } catch {
    // storage quota / private mode unavailable
  }
  return valid;
}

export function recordBet(storage: BetStorage, input: Omit<BetRecord, "status" | "settledAt">): BetRecord {
  const record = validateBetRecord({...input, status:"pending"});
  if (!record) throw new TypeError("Prognóstico inválido: exige probabilidade e odd verificadas, stake positiva e datas válidas.");
  const records = loadBetLedger(storage);
  if (records.some(r => r.id === record.id)) return records.find(r => r.id === record.id)!;
  saveBetLedger(storage, [...records, record]);
  return record;
}

export function settleBet(storage: BetStorage, id: string, result: Exclude<BetStatus, "pending">, settledAt = new Date().toISOString()): BetRecord[] {
  if (!Number.isFinite(Date.parse(settledAt))) throw new TypeError("Data de liquidação inválida.");
  const records = loadBetLedger(storage);
  let found = false;
  const updated = records.map(r => {
    if (r.id !== id) return r;
    if (r.status !== "pending") throw new Error("Este prognóstico já foi liquidado.");
    found = true;
    return {...r, status:result, settledAt:new Date(settledAt).toISOString()};
  });
  if (!found) throw new Error("Prognóstico não encontrado.");
  return saveBetLedger(storage, updated);
}

/** Atualiza a closing line e calcula CLV para um registo pendente ou liquidado. */
export function attachClosingOdds(storage: BetStorage, id: string, closingOdds: number): BetRecord[] {
  if (!finite(closingOdds) || closingOdds <= 1 || closingOdds > 1000) {
    throw new TypeError("Closing odds inválidas.");
  }
  const records = loadBetLedger(storage);
  let found = false;
  const updated = records.map(r => {
    if (r.id !== id) return r;
    found = true;
    const clv = r.odds / closingOdds - 1;
    return { ...r, closingOdds, clv };
  });
  if (!found) throw new Error("Prognóstico não encontrado.");
  return saveBetLedger(storage, updated);
}

export function calculateBetMetrics(records: BetRecord[]): BetMetrics {
  const settled = records.filter(r => r.status !== "pending");
  const active = settled.filter(r => r.status !== "void");
  const won = active.filter(r => r.status === "won");
  const lost = active.filter(r => r.status === "lost");
  const staked = active.reduce((s,r)=>s+r.stake,0);
  const profit = active.reduce((s,r)=>s+(r.status === "won" ? r.stake*(r.odds-1) : -r.stake),0);
  const chronological = [...active].sort((a,b)=>Date.parse(a.settledAt ?? "")-Date.parse(b.settledAt ?? ""));
  let balance=0, peak=0, maxDrawdown=0;
  for (const r of chronological) {
    balance += r.status === "won" ? r.stake*(r.odds-1) : -r.stake;
    peak=Math.max(peak,balance);
    maxDrawdown=Math.max(maxDrawdown,peak-balance);
  }
  const withClv = records.filter(r => finite(r.clv));
  const averageClv = withClv.length ? withClv.reduce((s, r) => s + (r.clv as number), 0) / withClv.length : null;
  const positiveClvRate = withClv.length ? withClv.filter(r => (r.clv as number) > 0).length / withClv.length : null;
  return {
    total:records.length, pending:records.filter(r=>r.status==="pending").length,
    settled:settled.length, won:won.length, lost:lost.length, void:settled.length-active.length,
    staked, profit, roi:staked>0?profit/staked:null, hitRate:active.length>0?won.length/active.length:null,
    averageOdds:active.length>0?active.reduce((s,r)=>s+r.odds,0)/active.length:null,
    expectedProfitAtCapture:active.reduce((s,r)=>s+r.stake*(r.probability*r.odds-1),0),
    maxDrawdown, sampleSufficient:active.length>=BET_LEDGER_MIN_SAMPLE,
    averageClv, positiveClvRate
  };
}

export type BetLedgerImportResult = { imported: number; skipped: number; total: number };

export function importBetLedger(storage: BetStorage, input: unknown): BetLedgerImportResult {
  let payload = input;
  if (typeof input === "string") {
    try { payload = JSON.parse(input); }
    catch { throw new TypeError("O ficheiro não contém JSON válido."); }
  }
  if (!payload || typeof payload !== "object") throw new TypeError("Cópia de segurança inválida.");
  const envelope = payload as { schema?: unknown; records?: unknown };
  if (envelope.schema !== BET_LEDGER_SCHEMA || !Array.isArray(envelope.records)) {
    throw new TypeError("Formato de cópia incompatível. Escolhe um ficheiro JSON exportado pela Marb0r0 Bets.");
  }
  const existing = loadBetLedger(storage);
  const ids = new Set(existing.map(record => record.id));
  let imported = 0;
  let skipped = 0;
  const additions: BetRecord[] = [];
  for (const candidate of envelope.records) {
    const record = validateBetRecord(candidate);
    if (!record || ids.has(record.id) || existing.length + additions.length >= BET_LEDGER_MAX_RECORDS) {
      skipped++;
      continue;
    }
    ids.add(record.id);
    additions.push(record);
    imported++;
  }
  const saved = saveBetLedger(storage, [...existing, ...additions]);
  return { imported, skipped, total: saved.length };
}
