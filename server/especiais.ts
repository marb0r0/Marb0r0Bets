/** Fecha as apostas de jogadores e cantos logo que o jogo acaba, e descobre antes do jogo quem fica de fora. */
import { isOpenSpecial, playerSeen, settleSpecial, specialKey, type SpecialFile, type SpecialPick, type SpecialSource } from "../src/lib/especiais.ts";
import { readAbsent, readBox, readNflStat, readRosters, readStatus, readTotal } from "../src/lib/especiais-leitura.ts";
import { plainName } from "../src/lib/nome-equipa.ts";
import { readPace } from "../src/lib/ritmo.ts";
import { recommendationsPaused } from "./acessos.ts";
import { loadSpecials } from "./dados.ts";
import { DAY, sharedStore, type Store } from "./memoria.ts";

const MINUTE = 60_000, KEEP = 5 * DAY, PER_TURN = 8, /** Tanto tempo depois do fim normal, os números já não mudam: fecha-se logo. */ SETTLED = 25, NAME = "especiais-v1";
/** Quanto dura, no mínimo, cada jogo: antes disso não vale a pena perguntar. */
const LASTS: Record<SpecialSource, number> = { equipas: 108, futebol: 108, nba: 125, nhl: 130, nfl: 165 };
/** O onze do futebol sai cerca de uma hora antes. */
const WARN = 75 * MINUTE, AGAIN = 4 * MINUTE, AGAIN_BEFORE = 9 * MINUTE, GIVE_UP = 6 * 60 * MINUTE;
type Mark = { fez?: number; nula?: true; fora?: true; /** Já se avisou de que fica de fora. */ dito?: true; em: number };
type Memory = { marcas: Record<string, Mark>; /** Última vez que se perguntou por cada jogo, e quando se viu acabado. */ jogos: Record<string, { em: number; fim?: number }>; /** As que entraram no lugar de um ausente. */ trocas?: SpecialPick[] };
const pathOf = (p: SpecialPick, league: string | undefined): string | null => {
  const slug = p.fonte === "nba" ? "basketball/nba" : p.fonte === "nhl" ? "hockey/nhl" : p.fonte === "nfl" ? "football/nfl" : /^[a-z0-9._]+$/i.test(league ?? "") ? `soccer/${league}` : null;
  return slug && /^\d+$/.test(p.matchId) ? `${slug}/summary?event=${p.matchId}` : null;
};
/** As da recolha e as trocas que ela ainda não conhece. Um jogador nunca fica com duas apostas no mesmo jogo, e em pausa só ficam as já decididas. */
const withSwaps = (list: readonly SpecialPick[], swaps: readonly SpecialPick[] = []): SpecialPick[] => { const who = (p: SpecialPick) => `${p.matchId}|${p.quem}`, known = new Set(list.map(who)); return [...list, ...swaps.filter((p) => !known.has(who(p)))]; };
const unpaused = async (list: SpecialPick[]): Promise<SpecialPick[]> => ((await recommendationsPaused()) ? list.filter((p) => !isOpenSpecial(p)) : list);
/** Diferença máxima de hipótese entre quem sai e quem entra. */
const CLOSE = 0.12;
/** O substituto: do mesmo jogo, com hipótese parecida, e que se saiba que joga. No futebol tem de estar no onze. */
function swapFor(out: SpecialPick, reserves: readonly SpecialPick[], used: ReadonlySet<string>, raw: unknown): SpecialPick | null {
  const best = reserves.filter((r) => r.matchId === out.matchId && r.fonte === out.fonte && !used.has(r.quem) && Math.abs(r.probability - out.probability) <= CLOSE && (r.fonte === "futebol" ? readAbsent(raw, r, plainName) === false : readAbsent(raw, r, plainName) !== true)).sort((a, b) => Math.abs(a.probability - out.probability) - Math.abs(b.probability - out.probability))[0];
  return best ? { ...best, troca: specialKey(out) } : null;
}
/** Junta ao que a recolha guardou o que o servidor já viu entretanto. */
export function withMarks(list: readonly SpecialPick[], marks: Readonly<Record<string, Mark>>): SpecialPick[] {
  return list.map((p) => {
    const m = isOpenSpecial(p) ? marks[specialKey(p)] : undefined;
    if (!m) return p;
    const next: SpecialPick = m.fora ? { ...p, fora: true } : p;
    return m.nula ? { ...next, nula: true } : m.fez !== undefined ? settleSpecial(next, m.fez, m.em) : next;
  });
}
/** Quanto fez, pelo resumo do jogo acabado. */
function seenIn(raw: unknown, p: SpecialPick): number | "fora" | null {
  const at = Date.parse(p.kickoff);
  if (p.fonte === "equipas") {
    if (p.estat !== "cedo") return readTotal(raw, p.estat, p.quem);
    const [casa = "", fora = ""] = p.match.split(" – "), pace = readPace(raw, { casa, fora, liga: p.ligaId ?? "" }, at)?.cantos;
    return pace ? pace.filter((v) => v >> 1 <= 10 && (p.quem === "jogo" || v % 2 === (p.quem === "casa" ? 0 : 1))).length : null;
  }
  if (p.fonte === "nfl") return readNflStat(raw, p.title.replace(/ (faz|marca) .*$/, ""), p.estat, plainName);
  const teams = (raw as { boxscore?: { teams?: Array<{ homeAway?: string; team?: { id?: string } }> } } | null)?.boxscore?.teams, id = (side: string) => teams?.find((t) => t.homeAway === side)?.team?.id ?? "";
  const game = p.fonte === "futebol" ? readRosters(raw, { homeId: id("home"), awayId: id("away"), leagueId: p.ligaId ?? "" }, at) : readBox(p.fonte, raw, at);
  return game ? playerSeen({ [p.matchId]: game }, p) : null;
}
const espn = async (path: string, fetcher: typeof fetch): Promise<unknown> => {
  const r = await fetcher(`https://site.api.espn.com/apis/site/v2/sports/${path}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};
/** Um ausente, e o que entra no lugar dele. */
export type Absent = SpecialPick & { entra?: string };
type Options = { store?: Store; load?: () => Promise<SpecialFile | null>; fetcher?: typeof fetch };
/** Só lê: é o que a página mostra. */
export async function specialsNow(options: Options = {}): Promise<SpecialFile | null> {
  const file = await (options.load ?? loadSpecials)();
  if (!file) return null;
  const memory = await (options.store ?? sharedStore(NAME)).get<Memory>("memoria").catch(() => null), { reservas: _reservas, ...shown } = file;
  return memory ? { ...shown, escolhas: await unpaused(withMarks(withSwaps(file.escolhas, memory.trocas), memory.marcas)) } : shown;
}
/** Uma volta do relógio: pergunta por poucos jogos de cada vez. `ausentes` são os que se souberam agora que ficam de fora. */
export async function followSpecials(now: number, leagueOf: (matchId: string) => string | undefined, options: Options = {}): Promise<{ escolhas: SpecialPick[]; ausentes: Absent[] } | null> {
  const store = options.store ?? sharedStore(NAME), file = await (options.load ?? loadSpecials)();
  if (!file) return null;
  // Uma leitura falhada não é uma memória vazia: gravar por cima apagava as trocas já anunciadas.
  const read = await store.get<Memory>("memoria").then((value) => ({ value }), () => null);
  if (!read) return { escolhas: await unpaused(file.escolhas), ausentes: [] };
  const memory: Memory = read.value ?? { marcas: {}, jogos: {} }, marcas = { ...memory.marcas }, jogos = { ...memory.jogos }, trocas = [...(memory.trocas ?? [])];
  const open = withMarks(withSwaps(file.escolhas, trocas), marcas).filter(isOpenSpecial), byGame = new Map<string, SpecialPick[]>();
  for (const p of open) byGame.set(p.matchId, [...(byGame.get(p.matchId) ?? []), p]);
  const due = [...byGame].flatMap(([id, picks]) => {
    const start = Date.parse(picks[0].kickoff), last = jogos[id]?.em ?? 0, over = now - start;
    const before = over < 0 && over > -WARN && picks.some((p) => p.fonte !== "equipas" && !p.fora) && now - last > AGAIN_BEFORE;
    const after = over > Math.min(...picks.map((p) => LASTS[p.fonte])) * MINUTE && over < GIVE_UP && now - last > AGAIN;
    const path = before || after ? pathOf(picks[0], picks.find((p) => p.ligaId)?.ligaId ?? leagueOf(id)) : null;
    return path ? [{ id, picks, path, before, last, late: over > (Math.max(...picks.map((p) => LASTS[p.fonte])) + SETTLED) * MINUTE }] : [];
  }).sort((a, b) => a.last - b.last).slice(0, PER_TURN);
  await Promise.all(due.map(async ({ id, picks, path, before, late }) => {
    try {
      const raw = await espn(path, options.fetcher ?? fetch), old = jogos[id];
      jogos[id] = { ...old, em: now };
      if (before) {
        const used = new Set(picks.map((p) => p.quem));
        for (const p of picks) if (!p.fora && readAbsent(raw, p, plainName)) {
          marcas[specialKey(p)] = { fora: true, em: now };
          const next = swapFor(p, file.reservas ?? [], used, raw);
          if (next) { trocas.push(next); used.add(next.quem); }
        }
        return;
      }
      const { fim, extra } = readStatus(raw);
      if (!fim) return;
      // Os números ainda podem ser corrigidos mal o jogo acaba: fecha-se só na pergunta seguinte.
      if (!old?.fim && !late) { jogos[id] = { em: now, fim: now }; return; }
      for (const p of picks) {
        const football = p.fonte === "equipas" || p.fonte === "futebol", seen = football && extra ? null : seenIn(raw, p), was = marcas[specialKey(p)];
        if (seen !== null) marcas[specialKey(p)] = { ...(was?.fora ? { fora: true as const, dito: true as const } : {}), ...(seen === "fora" ? { nula: true as const } : { fez: seen }), em: now };
      }
    } catch { jogos[id] = { ...jogos[id], em: now }; }
  }));
  let saved = true;
  if (due.length) {
    const fresh = <T extends { em: number }>(map: Record<string, T>) => Object.fromEntries(Object.entries(map).filter(([, m]) => now - m.em < KEEP * 1000));
    saved = await store.set("memoria", { marcas: fresh(marcas), jogos: fresh(jogos), trocas: trocas.filter((p) => now - Date.parse(p.kickoff) < KEEP * 1000) } satisfies Memory, KEEP).then(() => true, () => false);
  }
  // Fica por avisar até `markTold`: se esta volta falhar a meio, a seguinte volta a tentar. Sem memória não se avisa, para não repetir.
  const escolhas = withMarks(withSwaps(file.escolhas, saved ? trocas : memory.trocas), marcas), ausentes = saved ? escolhas.filter((p) => p.fora && isOpenSpecial(p) && !marcas[specialKey(p)]?.dito && Date.parse(p.kickoff) > now - 5 * MINUTE).map((p) => { const next = trocas.find((t) => t.troca === specialKey(p)); return next ? { ...p, entra: next.title } : p; }) : [];
  return { escolhas: await unpaused(escolhas), ausentes: await unpaused(ausentes) };
}
/** Depois de o aviso sair, risca-se: cada ausente só se anuncia uma vez. */
export async function markTold(list: readonly SpecialPick[], store: Store = sharedStore(NAME)): Promise<void> {
  const memory = await store.get<Memory>("memoria");
  if (!memory) return;
  const marcas = { ...memory.marcas };
  for (const p of list) { const key = specialKey(p); if (marcas[key]) marcas[key] = { ...marcas[key], dito: true }; }
  await store.set("memoria", { ...memory, marcas } satisfies Memory, KEEP);
}
