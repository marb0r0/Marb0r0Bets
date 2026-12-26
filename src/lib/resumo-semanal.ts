/** O que correu bem, o que falhou e porquê, nos últimos sete dias completos. */
import { betTest } from "./apostas-modalidades.ts";
import { resolveBinaryMarketOutcome } from "./calibration.ts";
import { betKind, hitRange, tally, type SavedPick } from "./day-picks.ts";
import type { AnySport } from "./multi-sport-types.ts";

type Pick = SavedPick & { sport?: AnySport; selection?: string };
export type Miss = { pick: Pick; /** Golos, pontos ou sets que faltaram; `null` se não se consegue dizer e `Infinity` se foi muito. */ por: number | null; /** As odds de fecho já davam menos hipóteses do que nós. */ mercado: boolean };
export type GroupLine = { nome: string; certas: number; total: number; previsto: number };
export type WeekReport = {
  de: string; ate: string; total: number; certas: number; previsto: number;
  /** Acerto face ao previsto, dito sem confundir sorte com qualidade. */
  leitura: "poucas" | "normal" | "acima" | "abaixo";
  antes: { total: number; certas: number } | null;
  melhor: GroupLine | null; pior: GroupLine | null; porDesporto: Array<GroupLine & { sport: AnySport }>;
  falhas: Miss[]; porPouco: number;
};
const DAY = 86_400_000, iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const MIN_GROUP = 3, MIN_WEEK = 10, REACH = 12;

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

export function weekReport(picks: Pick[], today: string): WeekReport | null {
  const end = Date.parse(`${today}T12:00:00Z`) - DAY;
  return report(picks, [iso(end - 6 * DAY), iso(end)], [iso(end - 13 * DAY), iso(end - 7 * DAY)]);
}
const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
export const monthBefore = (month: string): string => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
/** Um mês inteiro, ou até ontem se ainda vai a meio. Só se compara com o anterior quando os dois estão completos. */
export function monthReport(picks: Pick[], month: string, today: string): WeekReport | null {
  const yesterday = iso(Date.parse(`${today}T12:00:00Z`) - DAY), full = lastDay(month) <= yesterday, prev = monthBefore(month);
  return report(picks, [`${month}-01`, full ? lastDay(month) : yesterday], full ? [`${prev}-01`, lastDay(prev)] : ["", ""]);
}
function report(picks: Pick[], [de, ate]: [string, string], before: [string, string]): WeekReport | null {
  const decided = picks.filter((p) => p.won !== undefined), week = decided.filter((p) => p.day >= de && p.day <= ate), past = tally(decided.filter((p) => p.day >= before[0] && p.day <= before[1]));
  if (!week.length) return null;
  const all = tally(week), [low, high] = hitRange(all.won, all.done), wanted = all.expected / all.done;
  const kinds = [...groups(week, (p) => betKind(p.market))].filter(([, l]) => l.length >= MIN_GROUP).map(([nome, l]) => line(nome, l)).sort((a, b) => (b.certas - b.previsto) / b.total - (a.certas - a.previsto) / a.total);
  const best = kinds[0], worst = kinds[kinds.length - 1];
  const falhas = week.filter((p) => !p.won).map((pick): Miss => ({ pick, por: missedBy(pick), mercado: pick.fechoP !== undefined && pick.fechoP < pick.probability - 0.04 })).sort((a, b) => b.pick.probability - a.pick.probability);
  return {
    de, ate, total: all.done, certas: all.won, previsto: all.expected,
    leitura: all.done < MIN_WEEK ? "poucas" : wanted < low ? "acima" : wanted > high ? "abaixo" : "normal",
    antes: past.done ? { total: past.done, certas: past.won } : null,
    melhor: best && best.certas >= best.previsto ? best : null, pior: worst && worst !== best && worst.certas < worst.previsto ? worst : null,
    porDesporto: [...groups(week, (p) => p.sport ?? "football")].map(([sport, l]) => ({ ...line(sport, l), sport })).sort((a, b) => b.total - a.total),
    falhas, porPouco: falhas.filter((f) => f.por === 1).length,
  };
}
export const READING: Record<WeekReport["leitura"], string> = {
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
