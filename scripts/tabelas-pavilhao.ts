/**
 * Tabelas de andebol e voleibol a partir da Wikipédia inglesa, a única fonte gratuita encontrada para a época em curso.
 * Só entra uma tabela que diga até que dia está atualizada, e há poucos dias: um lugar antigo é pior do que nenhum.
 */
import { shortNameOf } from "../server/ao-vivo.ts";
import type { Place, PlacesFile } from "../src/lib/lugares.ts";
import type { MultiSportEvent } from "../src/lib/multi-sport-types.ts";

const DAY = 86_400_000, FRESH = 10 * DAY, API = "https://en.wikipedia.org/w/api.php";
type Group = "andebol" | "voleibol" | "voleibol-f";
/** Grupo, país como aparece na app e nome do artigo sem a época. Vários nomes para a mesma prova: fica o primeiro que existir. */
export const TABLES: ReadonlyArray<[Group, string, string[]]> = [
  ["andebol", "Portugal", ["Andebol 1", "Campeonato Nacional Andebol 1", "Campeonato Placard Andebol 1"]],
  ["andebol", "Alemanha", ["Handball-Bundesliga"]], ["andebol", "Espanha", ["Liga ASOBAL"]], ["andebol", "França", ["LNH Division 1"]],
  ["andebol", "Dinamarca", ["Danish Handball League", "Håndboldligaen", "Herrehåndboldligaen"]], ["andebol", "Suécia", ["Handbollsligan"]],
  ["andebol", "Hungria", ["Nemzeti Bajnokság I (men's handball)"]], ["andebol", "Polónia", ["Polish Superliga (men's handball)", "Ekstraklasa Mężczyzn", "Superliga"]],
  ["andebol", "Noruega", ["REMA 1000-ligaen", "Eliteserien (men's handball)"]], ["andebol", "Roménia", ["Liga Națională (men's handball)"]],
  ["voleibol", "Itália", ["Italian Volleyball League", "SuperLega", "SuperLega (volleyball)"]], ["voleibol", "Polónia", ["PlusLiga", "Tauron Liga"]],
  ["voleibol", "Turquia", ["Turkish Men's Volleyball League", "Efeler Ligi"]], ["voleibol", "Alemanha", ["Deutsche Volleyball-Bundesliga", "German Men's Volleyball Bundesliga"]],
  ["voleibol", "França", ["LNV Ligue A Masculine", "Ligue A (men's volleyball)"]], ["voleibol", "Portugal", ["Portuguese Volleyball First Division", "Campeonato Português de Voleibol A1"]],
  ["voleibol", "Brasil", ["Brazilian Men's Volleyball Superliga", "Superliga Brasileira de Voleibol"]], ["voleibol", "Grécia", ["A1 Ethniki Volleyball", "Volley League (Greece)"]],
  ["voleibol-f", "Itália", ["Serie A1 (women's volleyball)", "Italian Women's Volleyball League"]],
  ["voleibol-f", "Turquia", ["Turkish Women's Volleyball League", "Sultanlar Ligi", "Turkish Women's Volleyball Sultans League"]], ["voleibol-f", "Alemanha", ["German Women's Volleyball League", "Frauen-Volleyball-Bundesliga"]],
];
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
  const clean = name.replace(/\s*\(F\)$/, "");
  if (/\s(?:\d|II|III|B)$|\bU-?\d{2}\b/.test(clean)) return null;
  const hits = linhas.filter(([, team]) => shortNameOf(clean, team));
  return hits.length === 1 ? hits[0][0] : null;
}
type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; now: Date; log: (line: string) => void; events: readonly MultiSportEvent[]; fetcher?: typeof fetch; pause: () => Promise<unknown> };
/** Muda quando muda a lista de provas, para reler logo. */
const EDITION = 2;
type Saved = { em: string; v?: number; provas: Record<string, { ate: number; artigo: string; linhas: Row[] }> };
export async function collectHallTables({ read, write, now, log, events, fetcher = fetch, pause }: Tools): Promise<void> {
  const nowMs = now.getTime(), before = read<Saved | null>("tabelas-pavilhao.json", null);
  let saved: Saved = before ?? { em: "", provas: {} };
  const ask = async (query: string) => {
    const response = await fetcher(`${API}?${query}&redirects=1&format=json&formatversion=2&maxlag=5`, { headers: { "user-agent": "Marb0r0Bets/1.0 (https://github.com/marb0r0/Marb0r0Bets)" }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };
  if (saved.v !== EDITION || !(nowMs - Date.parse(saved.em) < 6 * 3_600_000)) {
    const year = new Date(nowMs - 7 * 30.4 * DAY).getUTCFullYear(), season = `${year}–${String(year + 1).slice(2)}`, titles = TABLES.flatMap(([, , names]) => names.map((n) => `${season} ${n}`)), exist = new Set<string>();
    for (let at = 0; at < titles.length; at += 40) {
      const { query } = (await ask(`action=query&titles=${encodeURIComponent(titles.slice(at, at + 40).join("|"))}`)) as { query?: { normalized?: Array<{ from: string; to: string }>; redirects?: Array<{ from: string; to: string }>; pages?: Array<{ title: string; missing?: boolean }> } };
      const real = new Set((query?.pages ?? []).filter((p) => !p.missing).map((p) => p.title)), to = new Map([...(query?.normalized ?? []), ...(query?.redirects ?? [])].map((r) => [r.from, r.to]));
      for (const title of titles.slice(at, at + 40)) { let end = title; for (let i = 0; i < 3 && to.has(end); i++) end = to.get(end)!; if (real.has(end) && end.includes(season)) exist.add(title); }
      await pause();
    }
    const next: Saved = { em: now.toISOString(), v: EDITION, provas: {} }, notes: string[] = [];
    for (const [group, country, names] of TABLES) {
      const title = names.map((n) => `${season} ${n}`).find((t) => exist.has(t));
      if (!title) { notes.push(`${group} ${country}: sem artigo`); continue; }
      const { parse } = (await ask(`action=parse&prop=text&disabletoc=1&page=${encodeURIComponent(title)}`)) as { parse?: { text?: string; title?: string } }, table = parse?.text ? readTable(parse.text) : null;
      if (table) next.provas[`${group}|${country}`] = { ...table, artigo: parse?.title ?? title };
      notes.push(`${group} ${country}: ${table ? `${table.linhas.length} equipas até ${new Date(table.ate).toISOString().slice(0, 10)}` : "sem tabela datada"}`);
      await pause();
    }
    saved = next;
    write("tabelas-pavilhao.json", saved);
    log(`tabelas de pavilhão: ${notes.join("; ")}`);
  }
  const file = read<PlacesFile | null>("lugares.json", null);
  if (!file) return;
  for (const [key, place] of Object.entries(file.equipas)) if (["andebol", "voleibol", "voleibol-f"].includes(place[2])) delete file.equipas[key];
  let known = 0;
  for (const e of events) {
    const country = e.competition.split(", ").at(-1) ?? "", table = saved.provas[`${e.leagueKey}|${country}`];
    if (!table || !(nowMs - table.ate < FRESH)) continue;
    for (const name of [e.home, e.away]) { const at = findPlace(name, table.linhas); if (at) { file.equipas[`${e.leagueKey}|${name}`] = [at, table.linhas.length, e.leagueKey!] as Place; known += 1; } }
  }
  write("lugares.json", file);
  if (events.length) log(`lugares de pavilhão: ${known} equipas em ${events.length} jogos`);
}
