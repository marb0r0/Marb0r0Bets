/**
 * Emblemas das equipas que a ESPN não mostra, guardados em public/emblemas.
 * Só se carrega onde é preciso: no servidor e nos últimos jogos (import dinâmico).
 */
import { EMBLEMAS } from "./emblemas-lista.ts";
import { nameSlug } from "./slug.ts";

const GENERIC = new Set(["fc", "cf", "sc", "afc", "ac", "club", "clube", "de", "da", "do", "dos", "das", "the", "futebol"]);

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
  const slug = nameSlug(name);
  const file = files.get(slug) ?? files.get(slug.split("-").filter((word) => !GENERIC.has(word)).join("-"));
  return file ? `/emblemas/${leagueId.split(".")[0]}/${file}.webp` : null;
}
