/** Faz as múltiplas do dia com as escolhas já gravadas e fecha as anteriores. Corre dentro de recolher.ts. */
import type { PublicPicks } from "../src/lib/day-picks.ts";
import type { PublicSportPicks } from "../src/lib/escolhas-modalidades.ts";
import { buildMultis, countMultis, MULTI_DAYS, settleMultis, type MultiFile } from "../src/lib/multiplas.ts";

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; log: (line: string) => void; now: number; paused: ReadonlySet<string> };
export function collectMultis({ read, write, log, now, paused }: Tools): void {
  const football = read<PublicPicks | null>("escolhas.json", null)?.escolhas, sports = read<PublicSportPicks | null>("escolhas-modalidades.json", null)?.escolhas ?? null;
  // Sem o registo das escolhas não se distingue um jogo adiado de uma leitura falhada.
  if (!football) return;
  const before = read<MultiFile | null>("multiplas.json", null), picks = [...football, ...(sports ?? [])], em = new Date(now).toISOString();
  const kept = settleMultis((before?.lista ?? []).filter((m) => now - Date.parse(m.em) < MULTI_DAYS * 86_400_000), picks, now, sports !== null), fresh = buildMultis(picks, kept, now, (market) => !paused.has(market));
  if (!before && !fresh.length) return;
  const lista = [...kept, ...fresh], tally = countMultis(lista);
  write("multiplas.json", { em, desde: before?.desde ?? em, lista } satisfies MultiFile);
  log(`múltiplas: ${fresh.length} novas, ${tally ? `${tally.certas} certas em ${tally.n}, previstas ${tally.previstas}` : "nenhuma decidida"}`);
}
