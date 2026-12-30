/**
 * Arquivo de todas as escolhas, um ficheiro por mês, para sempre. Só entram depois do início do jogo, quando já não
 * podem mudar; a partir daí só se acrescenta o resultado que faltava.
 */
import type { SavedPick } from "./day-picks.ts";
import type { SavedSportPick } from "./escolhas-modalidades.ts";

export type ArchiveMonth = { futebol: SavedPick[]; destaques: SavedPick[]; modalidades: SavedSportPick[]; /** Apostas enviadas com o jogo a decorrer. */ vivo?: SavedPick[] };
export type ArchiveIndex = { em: string; meses: string[] };
export const EMPTY_MONTH: ArchiveMonth = { futebol: [], destaques: [], modalidades: [] };
const PARTS = ["futebol", "destaques", "modalidades", "vivo"] as const;
const keyOf = (p: SavedPick) => `${p.day}|${p.tier}|${p.matchId}|${p.market}`;

function merge<T extends SavedPick>(old: T[], fresh: T[]): T[] {
  const rows = new Map(old.map((p) => [keyOf(p), p]));
  for (const p of fresh) {
    const own = rows.get(keyOf(p));
    if (!own) rows.set(keyOf(p), p);
    else if (own.won === undefined && p.won !== undefined) rows.set(keyOf(p), { ...own, won: p.won, ...(p.score ? { score: p.score } : {}), ...(p.fechoP !== undefined ? { fechoP: p.fechoP } : {}) });
    // Uma correção do administrador, ou o desfazer dela, também chega ao arquivo, com o resultado antigo à vista.
    else if (p.won !== undefined && own.won !== p.won && (p.antes || own.antes)) { const { antes: _antes, score: _score, ...rest } = own; rows.set(keyOf(p), { ...rest, won: p.won, ...(p.score ? { score: p.score } : {}), ...(p.antes ? { antes: p.antes } : {}) } as unknown as T); }
    else if (own.fechoP === undefined && p.fechoP !== undefined) rows.set(keyOf(p), { ...own, fechoP: p.fechoP });
  }
  return [...rows.values()].sort((a, b) => a.day.localeCompare(b.day) || a.kickoff.localeCompare(b.kickoff));
}

/** Meses que mudam com as escolhas de agora. `read` devolve o que já está arquivado. */
export function archivePicks(now: ArchiveMonth, read: (month: string) => ArchiveMonth, nowMs: number): Map<string, ArchiveMonth> {
  const started = { futebol: now.futebol, destaques: now.destaques, modalidades: now.modalidades, vivo: now.vivo ?? [] }, out = new Map<string, ArchiveMonth>();
  const months = new Set<string>();
  for (const part of PARTS) {
    started[part] = ((now[part] ?? []) as SavedSportPick[]).filter((p) => Date.parse(p.kickoff) <= nowMs);
    for (const p of started[part]) months.add(p.day.slice(0, 7));
  }
  for (const month of months) {
    const before = read(month), mine = <T extends SavedPick>(list: T[]) => list.filter((p) => p.day.startsWith(month));
    const after: ArchiveMonth = {
      futebol: merge(before.futebol ?? [], mine(started.futebol)), destaques: merge(before.destaques ?? [], mine(started.destaques)), modalidades: merge(before.modalidades ?? [], mine(started.modalidades)),
      ...(started.vivo.length || before.vivo ? { vivo: merge(before.vivo ?? [], mine(started.vivo)) } : {}),
    };
    if (JSON.stringify(after) !== JSON.stringify(before)) out.set(month, after);
  }
  return out;
}

/** Ficheiros que só crescem ou perdem aos poucos o que é antigo: um encolhimento grande é uma leitura falhada. */
const GROWING = /^(historico|modalidades|previsoes|arquivo|selos|fichas|mercado)\/|^(escolhas|escolhas-modalidades|multiplas|vivo|contagem|elo|equipas|clubes)\.json$/;
export const looksLost = (name: string, before: number, after: number): boolean =>
  GROWING.test(name) && name !== "modalidades/estado.json" && before > 4000 && after < before * 0.5;
