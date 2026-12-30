/** Faz as múltiplas do dia com todos os jogos estudados e fecha as anteriores. Corre dentro de recolher.ts. */
import { settlePick } from "../src/lib/day-picks.ts";
import type { PublicSportPicks } from "../src/lib/escolhas-modalidades.ts";
import type { MatchView } from "../src/lib/football.ts";
import { kindOf, trustedKinds, type SpecialPick } from "../src/lib/especiais.ts";
import { braked, buildBig, buildHigh, buildMultis, countMultis, MULTI_DAYS, settleMultis, type MultiFile, type MultiPick } from "../src/lib/multiplas.ts";

type Tools = {
  read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; log: (line: string) => void; now: number; paused: ReadonlySet<string>;
  /** A melhor aposta segura de cada jogo de futebol, já com o que se aprendeu. */ pool: readonly MultiPick[];
  /** Jogos de futebol acabados, e os que não se jogaram. */ ended: readonly MatchView[]; /** Cantos e jogadores. Só entram depois de terem provado, em jogos a sério, que acertam. */ specials?: readonly SpecialPick[]; voided: ReadonlySet<string>;
};
export function collectMultis({ read, write, log, now, paused, pool, ended, voided, specials = [] }: Tools): void {
  const sports = read<PublicSportPicks | null>("escolhas-modalidades.json", null)?.escolhas ?? null, results = new Map(ended.map((m) => [m.id, m]));
  const before = read<MultiFile | null>("multiplas.json", null), em = new Date(now).toISOString();
  const kept = settleMultis((before?.lista ?? []).filter((m) => now - Date.parse(m.em) < MULTI_DAYS * 86_400_000), { football: (leg) => settlePick({ ...leg, day: "", tier: "normais", odds: 1 }, results.get(leg.matchId)), voided, sports, specials }, now);
  const ready = trustedKinds(specials), all = [...pool, ...(sports ?? []).filter((p) => !p.mais), ...specials.filter((p) => ready.has(kindOf(p)) && !p.fora && !p.nula).map((p): MultiPick => ({ ...p, esp: true }))], usable = (market: string) => !paused.has(market), fresh = [...buildMultis(all, kept, now, usable), ...buildBig(all, kept, now, usable), ...buildHigh(all, kept, now, usable)];
  if (!before && !fresh.length) return;
  const lista = [...kept, ...fresh], tally = countMultis(lista);
  write("multiplas.json", { em, desde: before?.desde ?? em, lista } satisfies MultiFile);
  log(`múltiplas: ${pool.length} jogos de futebol na conta, cantos e jogadores ${ready.size ? `com ${ready.size} tipos provados` : "ainda à prova"}, ${fresh.length} novas, ${tally ? `${tally.certas} certas em ${tally.n}, previstas ${tally.previstas}${tally.grandes ? `; grandes ${tally.grandes.certas} em ${tally.grandes.n}` : ""}${tally.altas ? `; altas ${tally.altas.certas} em ${tally.altas.n}` : ""}` : "nenhuma decidida"}${braked(kept) ? "; regra apertada" : ""}`);
}
