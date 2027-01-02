/** Filtros da página das múltiplas. */
import type { AnySport } from "./multi-sport-types.ts";
import { pt } from "../pt/texto.ts";
import { isBig, isHigh, isOpenMulti, multiName, multiOdds, type Multi } from "./multiplas.ts";

export const MULTI_KINDS = [
  { id: "seguras", name: "Seguras", about: "Odd de 1,25 a 1,55. Acertam cerca de duas em cada três." },
  { id: "altas", name: "Altas", about: "Odd de cerca de 5 até cerca de 20. Falham quase sempre: a de 5 acerta cerca de uma em cada cinco, a de 20 uma em cada vinte. Só com valores pequenos." },
  { id: "grandes", name: "Grandes", about: "De 7 a 10 jogos seguros. Acertam cerca de metade ou menos." },
] as const;
export type MultiKind = (typeof MULTI_KINDS)[number]["id"];
export type MultiFilter = { tipo: MultiKind | ""; estado: "" | "aberta" | "certa" | "errada"; desporto: AnySport | ""; odd: number; texto: string };
export const ANY_FILTER: MultiFilter = { tipo: "", estado: "", desporto: "", odd: 0, texto: "" };
const kindOf = (m: Multi): MultiKind => (isHigh(m) ? "altas" : isBig(m) ? "grandes" : "seguras");
const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const state = (m: Multi) => (isOpenMulti(m) ? "aberta" : m.nula ? "nula" : m.won ? "certa" : "errada");

export function filterMultis(list: readonly Multi[], f: MultiFilter): Multi[] {
  const words = plain(f.texto).split(/\s+/).filter(Boolean);
  return list.filter((m) => (!f.tipo || kindOf(m) === f.tipo) && (!f.estado || state(m) === f.estado) && (!f.odd || multiOdds(m) >= f.odd - 1e-9)
    && (!f.desporto || m.pernas.some((l) => (l.sport ?? "football") === f.desporto))
    // As palavras têm de estar todas no mesmo jogo, ou no nome da múltipla.
    && (!words.length || [multiName(m), ...m.pernas.map((l) => `${l.match} ${l.title}`)].some((text) => { const own = plain(`${text} ${pt(text)}`); return words.every((w) => own.includes(w)); })));
}
/** As que não contam ficam fora das contas. */
export function multiTally(list: readonly Multi[]): { total: number; certas: number; erradas: number; abertas: number } {
  const n = (wanted: string) => list.filter((m) => state(m) === wanted).length;
  return { total: list.length, certas: n("certa"), erradas: n("errada"), abertas: n("aberta") };
}
export const sportsOfMultis = (list: readonly Multi[]): AnySport[] => [...new Set(list.flatMap((m) => m.pernas.map((l): AnySport => l.sport ?? "football")))].sort((a, b) => Number(b === "football") - Number(a === "football") || a.localeCompare(b));
