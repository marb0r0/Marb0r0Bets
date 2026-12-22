/**
 * Emblemas das equipas que a ESPN não mostra, guardados em public/emblemas.
 * Só se carrega onde é preciso: no servidor e nos últimos jogos (import dinâmico).
 */
import { EMBLEMAS } from "./emblemas-lista.ts";

const LETTERS: Record<string, string> = { ł: "l", ø: "o", ß: "ss", ı: "i", đ: "d", ð: "d", þ: "th", æ: "ae", œ: "oe" };
const GENERIC = new Set(["fc", "cf", "sc", "afc", "ac", "club", "clube", "de", "da", "do", "dos", "das", "the", "futebol"]);

export function crestSlug(name: string): string {
  return name.toLowerCase().replace(/[łøßıđðþæœ]/g, (c) => LETTERS[c]).normalize("NFKD").replace(/[\u0300-\u036f'’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

const countries = new Map<string, Map<string, string>>();
function countryOf(leagueId: string): Map<string, string> | null {
  const id = leagueId.split(".")[0];
  if (!Object.prototype.hasOwnProperty.call(EMBLEMAS, id)) return null;
  let files = countries.get(id);
  if (!files) {
    files = new Map(EMBLEMAS[id].split(" ").map((entry) => { const [name, file = name] = entry.split("="); return [name, file]; }));
    countries.set(id, files);
  }
  return files;
}

/** Procura só dentro do país do campeonato: há clubes com o mesmo nome em países diferentes. */
export function crestPath(leagueId: string, name: string): string | null {
  const files = countryOf(leagueId);
  if (!files) return null;
  const slug = crestSlug(name);
  const file = files.get(slug) ?? files.get(slug.split("-").filter((word) => !GENERIC.has(word)).join("-"));
  return file ? `/emblemas/${leagueId.split(".")[0]}/${file}.webp` : null;
}
