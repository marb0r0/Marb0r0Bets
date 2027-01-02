/** Guarda para sempre os resultados postos à mão ou vindos da segunda fonte, e fecha com eles os registos. Corre no início da recolha. */
import { APP_URL } from "../src/lib/app-url.ts";
import type { Multi } from "../src/lib/multiplas.ts";
import { unsolvable, VERIFIED } from "../src/lib/resultados-verificados.ts";
import { applyManual, isManual, manualMultis, mergeManual, type Manual, type ManualFile } from "../src/lib/resultado-manual.ts";

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; log: (line: string) => void; now: number; fetcher?: typeof fetch };
type Any = { matchId: string; title: string; won?: boolean; nula?: boolean };
/** `sai`: nestes registos uma aposta que não conta sai da lista. */
const FILES: ReadonlyArray<[file: string, fields: string[], sai: boolean]> = [["escolhas.json", ["escolhas", "destaques"], true], ["escolhas-modalidades.json", ["escolhas"], true], ["especiais.json", ["escolhas"], false], ["vivo.json", ["apostas"], false]];
export async function applyManuals({ read, write, log, now, fetcher = fetch }: Tools): Promise<void> {
  const before = read<ManualFile | null>("manuais.json", null);
  let fresh: Manual[] = [];
  try {
    const r = await fetcher(`${APP_URL}/api/resultados`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const body = (await r.json()) as { resultados?: unknown[] };
    fresh = (Array.isArray(body.resultados) ? body.resultados : []).filter(isManual);
  } catch (error) { log(`resultados em falta: ${error instanceof Error ? error.message : error}`); }
  // Depois do que o administrador ou outra fonte disserem: só fecha sem contar o que ninguém soube decidir.
  const known = mergeManual(VERIFIED, before?.lista ?? [], fresh), keys = new Set(known.map((m) => m.chave));
  const lista = mergeManual(known, unsolvable(read<{ escolhas?: Parameters<typeof unsolvable>[0] } | null>("especiais.json", null)?.escolhas ?? [], now).filter((m) => !keys.has(m.chave)));
  if (!lista.length) return;
  write("manuais.json", { em: new Date(now).toISOString(), lista } satisfies ManualFile);
  let closed = 0;
  for (const [name, fields, sai] of FILES) {
    const file = read<Record<string, unknown> | null>(name, null);
    if (!file) continue;
    let changed = 0;
    for (const field of fields) {
      const old = file[field] as Any[] | undefined;
      if (!Array.isArray(old)) continue;
      const next = applyManual(old, lista, sai), kept = new Set(old), count = next.filter((p) => !kept.has(p) && JSON.stringify(p) !== JSON.stringify(old.find((o) => o.matchId === p.matchId && o.title === p.title))).length + old.length - next.length;
      if (count) { file[field] = next; changed += count; }
    }
    if (changed) { write(name, file); closed += changed; }
  }
  const multis = read<{ lista: Multi[] } | null>("multiplas.json", null);
  if (multis) { const next = manualMultis(multis.lista, lista, now); if (next.some((m, i) => m !== multis.lista[i])) write("multiplas.json", { ...multis, lista: next }); }
  log(`resultados em falta: ${lista.length} guardados, ${lista.filter((m) => m.de === "dono").length} do administrador, ${closed} apostas fechadas com eles`);
}
