/** O que correu bem, o que falhou e porquê, num período. Os totais vêm sempre de `contagem.ts`; aqui só se explica. */
import { betTest } from "./apostas-modalidades.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import { betKind, hitRange, tally, type SavedPick } from "./day-picks.ts";
import { specialName, type SpecialPick } from "./especiais.ts";
import type { AnySport } from "./multi-sport-types.ts";

type Pick = SavedPick & { sport?: AnySport; selection?: string };
export type Miss = { pick: Pick; /** Golos, pontos ou sets que faltaram; `null` se não se consegue dizer e `Infinity` se foi muito. */ por: number | null; /** As odds de fecho já davam menos hipóteses do que nós. */ mercado: boolean };
export type GroupLine = { nome: string; certas: number; total: number; previsto: number };
/** Acerto face ao previsto, dito sem confundir sorte com qualidade. */
export type Reading = "poucas" | "normal" | "acima" | "abaixo";
export type PeriodReport = { melhor: GroupLine | null; pior: GroupLine | null; falhas: Miss[]; porPouco: number };
const MIN_GROUP = 3, MIN_WEEK = 10, REACH = 12;
export function readingOf(won: number, done: number, expected: number): Reading {
  if (done < MIN_WEEK) return "poucas";
  const [low, high] = hitRange(won, done), wanted = expected / done;
  return wanted < low ? "acima" : wanted > high ? "abaixo" : "normal";
}

/** Quanto faltou para a aposta acertar: o menor número de golos ou pontos, de uma só equipa, que mudava o resultado. */
export function missedBy(pick: Pick): number | null {
  const seen = /^(\d+)–(\d+)$/.exec(pick.score ?? "");
  if (!seen) return null;
  const [hs, as] = [Number(seen[1]), Number(seen[2])], [home, away] = pick.match.split(" – ");
  const test = !pick.sport || pick.sport === "football" ? null : betTest({ market: pick.market, selection: pick.selection ?? pick.title }, home ?? "", away ?? "");
  const won = (h: number, a: number) => h >= 0 && a >= 0 && (test ? test({ hs: h, as: a }) : pick.sport && pick.sport !== "football" ? null : resolveBinaryMarketOutcome(pick.market, h, a)) === true;
  // Se nem o mercado se percebe, não se inventa uma distância.
  const known = test ? test({ hs: hs, as }) : pick.sport && pick.sport !== "football" ? null : resolveBinaryMarketOutcome(pick.market, hs, as);
  if (known === null || known === undefined) return null;
  for (let by = 1; by <= REACH; by++) if (won(hs + by, as) || won(hs - by, as) || won(hs, as + by) || won(hs, as - by)) return by;
  return Infinity;
}
const line = (nome: string, list: Pick[]): GroupLine => { const t = tally(list); return { nome, certas: t.won, total: t.done, previsto: t.expected }; };
const groups = <K extends string>(list: Pick[], key: (p: Pick) => K): Map<K, Pick[]> => { const out = new Map<K, Pick[]>(); for (const p of list) out.set(key(p), [...(out.get(key(p)) ?? []), p]); return out; };

/** Os especiais guardam o jogo dentro do mercado: juntam-se pelo nome do tipo. */
const nameOf = (p: Pick): string => ("estat" in p ? specialName(p as unknown as SpecialPick) : betKind(p.market));
export function periodReport(picks: readonly Pick[], from: string, to: string): PeriodReport | null {
  const mine = picks.filter((p) => p.won !== undefined && p.day >= from && p.day <= to);
  if (!mine.length) return null;
  const kinds = [...groups(mine, nameOf)].filter(([, l]) => l.length >= MIN_GROUP).map(([nome, l]) => line(nome, l)).sort((x, y) => (y.certas - y.previsto) / y.total - (x.certas - x.previsto) / x.total);
  const best = kinds[0], worst = kinds[kinds.length - 1];
  const falhas = mine.filter((p) => !p.won).map((pick): Miss => ({ pick, por: missedBy(pick), mercado: pick.fechoP !== undefined && pick.fechoP < pick.probability - 0.04 })).sort((x, y) => y.pick.probability - x.pick.probability);
  return {
    melhor: best && best.certas >= best.previsto ? best : null, pior: worst && worst !== best && worst.certas < worst.previsto ? worst : null,
    falhas, porPouco: falhas.filter((f) => f.por === 1).length,
  };
}
export const READING: Record<Reading, string> = {
  poucas: "Foram poucas apostas para tirar conclusões.",
  normal: "Está dentro do que se esperava: a diferença cabe na sorte.",
  acima: "Correu melhor do que se esperava. Não contes que seja sempre assim.",
  abaixo: "Correu pior do que se esperava, para lá do que a sorte costuma explicar. A revisão automática tem isto em conta.",
};
const UNIT: Partial<Record<AnySport, [string, string]>> = { football: ["golo", "golos"], hockey: ["golo", "golos"], handball: ["golo", "golos"], futsal: ["golo", "golos"], lacrosse: ["golo", "golos"], tennis: ["set", "sets"], volleyball: ["set", "sets"], baseball: ["corrida", "corridas"] };
export function missReason({ pick, por, mercado }: Miss): string {
  const [one, many] = UNIT[pick.sport ?? "football"] ?? ["ponto", "pontos"];
  const gap = por === null ? "Não acertou" : por === Infinity ? "Falhou por muito" : `Falhou por ${por} ${por === 1 ? one : many}`;
  return mercado ? `${gap}. As odds já tinham mudado contra ela antes do jogo.` : `${gap}.`;
}
