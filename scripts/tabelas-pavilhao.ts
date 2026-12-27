/**
 * Tabelas de andebol e voleibol a partir da Wikipédia inglesa, a única fonte gratuita encontrada para a época em curso.
 * As provas portuguesas vêm dos sites oficiais das federações.
 * Só entra uma tabela que diga até que dia está atualizada, e há poucos dias: um lugar antigo é pior do que nenhum.
 */
import { nameLikeness, shortNameOf } from "../server/ao-vivo.ts";
import type { Place, PlacesFile } from "../src/lib/lugares.ts";
import { handballGames, updateHandballPt } from "./andebol-pt.ts";
import { VOLLEY_PT } from "../src/lib/pontos.ts";
import { updateVolleyPt, volleyGames, type VolleyGroup } from "./voleibol-pt.ts";
import type { SportRow } from "./recolher-modalidades.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";

const DAY = 86_400_000, FRESH = 10 * DAY, API = "https://en.wikipedia.org/w/api.php";
type Group = "andebol" | "voleibol" | "voleibol-f";
/** Grupo, país como aparece na app e nome do artigo sem a época. Vários nomes para a mesma prova: fica o primeiro que existir. */
export const TABLES: ReadonlyArray<[Group, string, string[]]> = [
  ["andebol", "Alemanha", ["Handball-Bundesliga"]], ["andebol", "Espanha", ["Liga ASOBAL"]], ["andebol", "França", ["LNH Division 1"]],
  ["andebol", "Dinamarca", ["Danish Handball League", "Håndboldligaen", "Herrehåndboldligaen"]], ["andebol", "Suécia", ["Handbollsligan"]],
  ["andebol", "Hungria", ["Nemzeti Bajnokság I (men's handball)"]], ["andebol", "Polónia", ["Polish Superliga (men's handball)", "Ekstraklasa Mężczyzn", "Superliga"]],
  ["andebol", "Noruega", ["REMA 1000-ligaen", "Eliteserien (men's handball)"]], ["andebol", "Roménia", ["Liga Națională (men's handball)"]],
  ["voleibol", "Itália", ["Italian Volleyball League", "SuperLega", "SuperLega (volleyball)"]], ["voleibol", "Polónia", ["PlusLiga", "Tauron Liga"]],
  ["voleibol", "Turquia", ["Turkish Men's Volleyball League", "Efeler Ligi"]], ["voleibol", "Alemanha", ["Deutsche Volleyball-Bundesliga", "German Men's Volleyball Bundesliga"]],
  ["voleibol", "França", ["LNV Ligue A Masculine", "Ligue A (men's volleyball)"]],
  ["voleibol", "Brasil", ["Brazilian Men's Volleyball Superliga", "Superliga Brasileira de Voleibol"]], ["voleibol", "Grécia", ["A1 Ethniki Volleyball", "Volley League (Greece)"]],
  ["voleibol-f", "Itália", ["Serie A1 (women's volleyball)", "Italian Women's Volleyball League"]],
  ["voleibol-f", "Turquia", ["Turkish Women's Volleyball League", "Sultanlar Ligi", "Turkish Women's Volleyball Sultans League"]], ["voleibol-f", "Alemanha", ["German Women's Volleyball League", "Frauen-Volleyball-Bundesliga"]],
];
/** Campeonatos de futebol de que a ESPN não dá a tabela. */
export const FOOTBALL_TABLES: ReadonlyArray<[string, string[]]> = [
  ["por.2", ["Liga Portugal 2"]], ["sui.1", ["Swiss Super League"]], ["cro.1", ["Croatian Football League", "HNL"]], ["cze.1", ["Czech First League"]], ["pol.1", ["Ekstraklasa"]], ["pol.2", ["I liga"]],
  ["ger.3", ["3. Liga"]], ["bel.2", ["Challenger Pro League"]], ["fra.3", ["Championnat National"]], ["tur.2", ["TFF 1. Lig", "TFF First League"]], ["hun.1", ["Nemzeti Bajnokság I"]], ["rou.1", ["Liga I"]],
  ["bul.1", ["First Professional Football League (Bulgaria)", "Bulgarian First League"]], ["svk.1", ["Slovak First Football League"]], ["svn.1", ["Slovenian PrvaLiga"]], ["ukr.1", ["Ukrainian Premier League"]],
  ["isr.1", ["Israeli Premier League"]], ["cyp.1", ["Cypriot First Division"]], ["gre.2", ["Super League Greece 2"]], ["sco.3", ["Scottish League One"]], ["sco.4", ["Scottish League Two"]], ["wal.1", ["Cymru Premier"]],
  ["alb.1", ["Kategoria Superiore"]], ["bih.1", ["Premier League of Bosnia and Herzegovina"]], ["mkd.1", ["Macedonian First Football League"]], ["egy.1", ["Egyptian Premier League"]], ["mar.1", ["Botola", "Botola Pro"]],
  ["alg.1", ["Algerian Ligue Professionnelle 1"]], ["uae.1", ["UAE Pro League"]], ["irq.1", ["Iraq Stars League"]], ["kuw.1", ["Kuwaiti Premier League"]], ["bhr.1", ["Bahraini Premier League"]], ["jor.1", ["Jordanian Pro League"]],
  ["tha.1", ["Thai League 1"]], ["idn.1", ["Super League (Indonesia)", "Indonesia Super League"]], ["nga.1", ["Nigeria Premier Football League"]], ["gha.1", ["Ghana Premier League"]], ["tan.1", ["Tanzanian Premier League"]],
];
/** Equipas B também jogam nas segundas divisões: aí só serve o nome inteiro. */
export function footballPlace(name: string, linhas: readonly Row[]): number | null {
  const same = linhas.filter(([, team]) => nameLikeness(name, team) === 1);
  return same.length === 1 ? same[0][0] : findPlace(name, linhas.filter(([, team]) => !/\s(?:B|II|2|U-?\d{2})$/.test(team)));
}
const plain = (html: string) => html.replace(/<(style|script|sup)\b[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ").replace(/&(?:nbsp|#160);/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
export type Row = [lugar: number, equipa: string];
/** A primeira tabela com lugar, equipa e jogos, e a data até à qual conta. `null` quando falta alguma destas coisas. */
export function readTable(html: string): { ate: number; linhas: Row[] } | null {
  const said = /Updated to (?:match(?:\(es\)|es)?|games?(?:\(s\))?) played on (\d{1,2}) ([A-Z][a-z]+) (\d{4})/.exec(plain(html)), ate = said ? Date.parse(`${said[1]} ${said[2]} ${said[3]} 23:59 UTC`) : NaN;
  if (!Number.isFinite(ate)) return null;
  for (const [table] of html.matchAll(/<table\b[^>]*>(?:(?!<table\b)[\s\S])*?<\/table>/gi)) {
    const lines = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(([, tr]) => [...tr.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)(?=<t[hd]\b|$)/gi)].map(([, cell]) => plain(cell)));
    const head = lines.findIndex((l) => l[0] === "Pos" && l.some((c) => /^Team/.test(c)) && l.includes("Pld"));
    if (head < 0) continue;
    const team = lines[head].findIndex((c) => /^Team/.test(c)), played = lines[head].indexOf("Pld");
    const linhas = lines.slice(head + 1).flatMap((l): Row[] => { const lugar = Number(l[0]), name = (l[team] ?? "").replace(/\s*\((?:[A-Z](?:, ?)?)+\)\s*$/, "").trim(); return Number.isInteger(lugar) && lugar > 0 && name && Number(l[played]) > 0 ? [[lugar, name]] : []; });
    // Lugares seguidos e sem repetidos: qualquer outra coisa é uma tabela por grupos ou mal lida.
    if (linhas.length >= 6 && linhas.every(([lugar], i) => lugar === i + 1)) return { ate, linhas };
  }
  return null;
}
/** O lugar da equipa, só quando um único nome da tabela serve. Segundas equipas e sub-21 ficam de fora. */
export function findPlace(name: string, linhas: readonly Row[]): number | null {
  const clean = name.replace(/\s*\(F\)$/, "").trim();
  if (/\s(?:\d|II|III|B)$|\bU-?\d{2}\b/.test(clean)) return null;
  const same = linhas.filter(([, team]) => nameLikeness(clean, team) === 1), hits = same.length ? same : linhas.filter(([, team]) => shortNameOf(clean, team));
  return hits.length === 1 ? hits[0][0] : null;
}
type Official = { grupo: Group; artigo: string; linhas: Row[]; jogos?: SportRow[]; nota?: string } | { grupo: Group; falta: string };
/** Os textos de uma página, um por elemento, sem código nem estilos. */
const tokens = (html: string): string[] => html.replace(/<(style|script|noscript)\b[\s\S]*?<\/\1>/gi, "").split(/<[^>]+>/).map((t) => plain(t)).filter(Boolean);
/** "PÓVOA AC /BODEGÃO/CCR": o patrocinador não é nome. */
const club = (raw: string) => raw.split("/")[0].trim().replace(/^GINÁSIOCSTIRSO$/i, "Ginásio Clube de Santo Tirso");
const FPA = "https://portal.fpa.pt/prova/10016/", FPV = "https://fpv-web.dataproject.com/";
/** Classificação do campeonato de andebol. A página traz a tabela oficial em dados e desenha-a depois. */
export function handballTable(html: string, season: string): Row[] | string {
  const list = tokens(html);
  if (!list.some((t) => /^PO01\b/.test(t))) return "a página já não é a do campeonato";
  if (!list.includes(season.replace("–", "/"))) return "a página é de outra época";
  const out: Row[] = [];
  for (const [, lugar, name] of html.matchAll(/"PEQ_CLASS_CLASSIFICACAO":"(\d+)","CLU_NOME":("(?:[^"\\]|\\.)*")/g)) {
    if (Number(lugar) !== out.length + 1) break;
    out.push([out.length + 1, club(JSON.parse(name) as string)]);
  }
  return out.length >= 6 ? out : "tabela não encontrada";
}
async function readHandball(season: string, page: (url: string) => Promise<string>): Promise<Official> {
  const html = await page(FPA), linhas = handballTable(html, season);
  return typeof linhas === "string" ? { grupo: "andebol", falta: linhas } : { grupo: "andebol", artigo: "Federação de Andebol de Portugal", linhas, jogos: handballGames(html, club) };
}
/** A tabela da 1.ª fase, pela ordem oficial: equipa, pontos, jogos, vitórias e derrotas. */
export function volleyTable(html: string): Row[] {
  const list = tokens(html), out: Row[] = [];
  for (let i = 0; i + 6 < list.length; i++) {
    if (!/\p{L}{2}/u.test(list[i])) continue;
    const [pts, j, v, d, sv, sp] = list.slice(i + 1, i + 7).map((t) => (/^\d+$/.test(t) ? Number(t) : NaN));
    if (j > 0 && v + d === j && pts <= 3 * j && sv >= 3 * v && sp >= 3 * d && sv <= 3 * v + 2 * d && sp <= 3 * d + 2 * v) { if (out.some(([, name]) => name === list[i])) break; out.push([out.length + 1, list[i]]); i += 6; }
  }
  return out;
}
async function readVolley(grupo: Group, name: RegExp, year: number, page: (url: string) => Promise<string>): Promise<Official> {
  // O número da prova muda todas as épocas: procura-se pelo nome na página de entrada.
  const home = await page(FPV), season = `${year}/${String(year + 1).slice(2)}`, link = [...home.matchAll(/<a\b[^>]*href="[^"]*CompetitionHome\.aspx\?ID=(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)].map(([, id, text]) => ({ id, text: plain(text) })).find((l) => name.test(l.text) && l.text.includes(season));
  if (!link) return { grupo, falta: "prova não encontrada" };
  const linhas = volleyTable(await page(`${FPV}CompetitionStandings.aspx?ID=${link.id}`));
  const parts = linhas.length >= 8 ? tokens(await page(`${FPV}CompetitionMatches.aspx?ID=${link.id}`).catch((error) => String(error))) : [], jogos = volleyGames(parts, grupo);
  // Sem jogos lidos, fica no registo o que a página trazia, para se perceber o que mudou.
  const first = parts.findIndex((t) => /\d{2}\/\d{2}\/\d{4}/.test(t));
  return linhas.length >= 8 ? { grupo, artigo: "Federação Portuguesa de Voleibol", linhas, jogos, nota: jogos.length ? `${jogos.length} jogos` : `sem jogos em ${parts.length} textos: ${parts.slice(Math.max(0, first - 2), first + 16).join(" | ").slice(0, 400)}` } : { grupo, falta: `só ${linhas.length} equipas lidas` };
}
/** Épocas já acabadas no mesmo portal: dão ao modelo jogos de prova que uma só época não tem. O nome confirma-se na página. */
const PAST_VOLLEY: Record<VolleyGroup, ReadonlyArray<readonly [season: string, id: number, title: string]>> = {
  voleibol: [["2023", 90, "Liga UNA Seguros 2023/24"], ["2024", 108, "Liga UNA Seguros 2024/25"], ["2025", 128, "Liga UNA Seguros 2025/26"]],
  "voleibol-f": [["2023", 89, "Liga SOLVERDE.PT 2023/24"], ["2024", 107, "Liga SOLVERDE.PT 2024/25"], ["2025", 127, "Liga SOLVERDE.PT 2025/26"]],
};
/** Lê uma vez cada época que ainda não está guardada. */
async function readPastVolley(group: VolleyGroup, saved: readonly SportRow[], page: (url: string) => Promise<string>, pause: () => Promise<unknown>, note: (line: string) => void): Promise<SportRow[]> {
  const known = new Set(saved.map((r) => r[6])), out: SportRow[] = [];
  for (const [season, id, title] of PAST_VOLLEY[group]) {
    if (known.has(season)) continue;
    try {
      const html = await page(`${FPV}CompetitionMatches.aspx?ID=${id}`), games = plain(html).includes(title) ? volleyGames(tokens(html), group).filter((r) => r[6] === season) : [];
      note(`${title}: ${games.length} jogos`);
      if (games.length >= 60) out.push(...games);
    } catch (error) { note(`${title}: ${error instanceof Error ? error.message : error}`); }
    await pause();
  }
  return out;
}
type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown, kept?: unknown) => void; now: Date; log: (line: string) => void; events: readonly MultiSportEvent[]; fetcher?: typeof fetch; pause: () => Promise<unknown> };
/** Muda quando muda a lista de provas, para reler logo. */
const EDITION = 12;
type Saved = { em: string; v?: number; provas: Record<string, { ate: number; artigo: string; linhas: Row[] }> };
export async function collectHallTables({ read, write, now, log, events, fetcher = fetch, pause }: Tools): Promise<void> {
  const nowMs = now.getTime(), before = read<Saved | null>("tabelas-pavilhao.json", null);
  const games: SportRow[] = [], sets: Partial<Record<VolleyGroup, SportRow[]>> = {};
  let saved: Saved = before ?? { em: "", provas: {} };
  const ask = async (query: string) => {
    const response = await fetcher(`${API}?${query}&redirects=1&format=json&formatversion=2&maxlag=5`, { headers: { "user-agent": "Marb0r0Bets/1.0 (https://github.com/marb0r0/Marb0r0Bets)" }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };
  const page = async (url: string) => {
    const response = await fetcher(url, { headers: { accept: "text/html", "user-agent": "Marb0r0Bets/1.0 (https://github.com/marb0r0/Marb0r0Bets)" }, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status} em ${new URL(url).host}`);
    return response.text();
  };
  if (saved.v !== EDITION || !(nowMs - Date.parse(saved.em) < 6 * 3_600_000)) {
    const year = new Date(nowMs - 7 * 30.4 * DAY).getUTCFullYear(), season = `${year}–${String(year + 1).slice(2)}`, titles = [...TABLES.map(([, , names]) => names), ...FOOTBALL_TABLES.map(([, names]) => names)].flatMap((names) => names.map((n) => `${season} ${n}`)), exist = new Set<string>();
    for (let at = 0; at < titles.length; at += 40) {
      const { query } = (await ask(`action=query&titles=${encodeURIComponent(titles.slice(at, at + 40).join("|"))}`)) as { query?: { normalized?: Array<{ from: string; to: string }>; redirects?: Array<{ from: string; to: string }>; pages?: Array<{ title: string; missing?: boolean }> } };
      const real = new Set((query?.pages ?? []).filter((p) => !p.missing).map((p) => p.title)), to = new Map([...(query?.normalized ?? []), ...(query?.redirects ?? [])].map((r) => [r.from, r.to]));
      for (const title of titles.slice(at, at + 40)) { let end = title; for (let i = 0; i < 3 && to.has(end); i++) end = to.get(end)!; if (real.has(end) && end.includes(season)) exist.add(title); }
      await pause();
    }
    const next: Saved = { em: now.toISOString(), v: EDITION, provas: {} }, notes: string[] = [];
    for (const [group, country, names] of [...TABLES, ...FOOTBALL_TABLES.map(([id, names]) => ["futebol", id, names] as const)]) {
      const title = names.map((n) => `${season} ${n}`).find((t) => exist.has(t));
      if (!title) { notes.push(`${group} ${country}: sem artigo`); continue; }
      const { parse } = (await ask(`action=parse&prop=text&disabletoc=1&page=${encodeURIComponent(title)}`)) as { parse?: { text?: string; title?: string } }, table = parse?.text ? readTable(parse.text) : null;
      if (table) next.provas[`${group}|${country}`] = { ...table, artigo: parse?.title ?? title };
      notes.push(`${group} ${country}: ${table ? `${table.linhas.length} equipas até ${new Date(table.ate).toISOString().slice(0, 10)}` : "sem tabela datada"}`);
      await pause();
    }
    for (const read of [() => readHandball(season, page), () => readVolley("voleibol", /^Liga UNA Seguros/i, year, page), () => readVolley("voleibol-f", /^Liga SOLVERDE/i, year, page)]) {
      try {
        const got = await read();
        if ("falta" in got) notes.push(`${got.grupo} Portugal: ${got.falta}`);
        else { if (got.jogos && got.grupo === "andebol") games.push(...got.jogos); else if (got.jogos) sets[got.grupo as VolleyGroup] = got.jogos; next.provas[`${got.grupo}|Portugal`] = { ate: nowMs, artigo: got.artigo, linhas: got.linhas }; notes.push(`${got.grupo} Portugal: ${got.linhas.length} equipas${got.nota ? `, ${got.nota}` : ""}`); }
      } catch (error) { notes.push(`Portugal: ${error instanceof Error ? error.message : error}`); }
      await pause();
    }
    for (const group of Object.keys(PAST_VOLLEY) as VolleyGroup[]) sets[group] = [...await readPastVolley(group, read<SportRow[]>(`modalidades/${VOLLEY_PT[group].liga}.json`, []), page, pause, (line) => notes.push(line)), ...(sets[group] ?? [])];
    saved = next;
    write("tabelas-pavilhao.json", saved);
    log(`tabelas de pavilhão: ${notes.join("; ")}`);
  }
  updateHandballPt({ read, write, log, events }, games);
  updateVolleyPt({ read, write, log, events }, sets);
  const file = read<PlacesFile | null>("lugares.json", null);
  if (!file) return;
  for (const [key, place] of Object.entries(file.equipas)) if (["andebol", "voleibol", "voleibol-f"].includes(place[2])) delete file.equipas[key];
  let known = 0, placed = 0;
  for (const [id] of FOOTBALL_TABLES) {
    const table = saved.provas[`futebol|${id}`], results = read<Array<[string, string, string]>>(`historico/${id}.json`, []);
    for (const [key, place] of Object.entries(file.equipas)) if (place[2] === id) delete file.equipas[key];
    // Um resultado depois da data da tabela já a mudou.
    if (!table || results.some(([at]) => Date.parse(at) > table.ate)) continue;
    for (const name of new Set(results.filter(([at]) => nowMs - Date.parse(at) < 60 * DAY).flatMap(([, home, away]) => [home, away]))) { const at = footballPlace(name, table.linhas); if (at) { file.equipas[`${id}|${name}`] = [at, table.linhas.length, id]; placed += 1; } }
  }
  log(`lugares no futebol pela Wikipédia: ${placed} equipas`);
  for (const e of events) {
    const country = e.competition.split(", ").at(-1) ?? "", table = saved.provas[`${e.leagueKey}|${country}`];
    if (!table || !(nowMs - table.ate < FRESH)) continue;
    for (const name of [e.home, e.away]) {
      // No andebol só há tabelas masculinas.
      if (e.leagueKey === "andebol" && / \(F\)$/.test(name)) continue;
      const at = findPlace(name, table.linhas); if (at) { file.equipas[`${e.leagueKey}|${name}`] = [at, table.linhas.length, e.leagueKey!] as Place; known += 1; } }
  }
  write("lugares.json", file);
  if (events.length) log(`lugares de pavilhão: ${known} equipas em ${events.length} jogos`);
}
