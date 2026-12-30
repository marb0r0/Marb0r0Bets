/**
 * Selo do registo: cada recolha junta um bloco com o código de tudo o que gravou e com o selo do bloco anterior.
 * Mudar um número antigo deixa de bater certo com o código; refazer os códigos muda o último selo, que também fica
 * guardado nos aparelhos dos utilizadores e no OpenTimestamps. Deteta alterações; não as impede.
 */
import type { SavedPick } from "./day-picks.ts";
import type { EvidenceFile, EvidenceRecord } from "./evidence.ts";

/** Chaves: `p|mês|id` prognóstico, `r|mês|id` resultado, `e|nível|id` escolha do dia (nível `dia`: a aposta do dia; `m-…`: outras modalidades), `f|nível|id` fecho da escolha. Vazio: saiu. */
export type SealBlock = { n: number; em: string; anterior: string; itens: Record<string, string>; selo: string };
export type SealData = { livros: Record<string, EvidenceFile>; escolhas: SavedPick[]; destaques?: SavedPick[]; modalidades?: SavedPick[]; vivo?: SavedPick[] };
/** As outras modalidades passaram a ser seladas neste dia; as escolhas de antes não têm selo. */
export const SPORTS_SEALED_FROM = "2026-12-27";
export type SealReport = { blocos: number; registos: number; alterados: string[]; retiradas: number; n: number; selo: string; em: string };
/** Publicado em `selo.json`. */
export type SealHead = SealReport & { desde: string; meses: string[]; carimbo?: string };
export type Hash = (text: string) => string;

/** Uma recolha que começou antes do apito pode acabar uns minutos depois. */
const SLACK_MS = 15 * 60_000;
const DAY = 86_400_000;

/** Texto igual para os mesmos dados, seja qual for a ordem dos campos. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => stable(v === undefined ? null : v)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
/** O texto cujo SHA-256 é o selo do bloco. */
export const blockText = ({ n, em, anterior, itens }: Omit<SealBlock, "selo">): string => stable({ n, em, anterior, itens });

const code = (hash: Hash, value: unknown) => hash(stable(value)).slice(0, 32);
// A hora da gravação muda a cada recolha com os mesmos números; quem prova a hora é o bloco.
const forecastCode = (hash: Hash, { liga, casa, fora, inicio, primeira, ultima }: EvidenceRecord) =>
  code(hash, { liga, casa, fora, inicio, primeira: { ...primeira, em: undefined }, ultima: { ...ultima, em: undefined } });
const resultCode = (hash: Hash, { resultado, anulado }: EvidenceRecord) => (resultado || anulado ? code(hash, { resultado, anulado }) : null);

type Item = { key: string; start: number; value: string; end: { key: string; value: string } | null; /** Aposta ao vivo: sela-se quando chega e nunca mais muda. */ once?: true };
function currentItems(hash: Hash, { livros, escolhas, destaques = [], modalidades = [], vivo = [] }: SealData): Item[] {
  const games = Object.entries(livros).flatMap(([month, book]) => Object.entries(book.jogos).map(([id, record]): Item => {
    const start = Date.parse(record.inicio), result = resultCode(hash, record);
    return { key: `p|${month}|${id}`, start, value: `${forecastCode(hash, record)}@${start}`, end: result ? { key: `r|${month}|${id}`, value: result } : null };
  }));
  const pickItem = (level: string, { won, score, fechoP: _close, posto: _posto, antes, ...pick }: SavedPick & { /** O que a fonte deu, quando foi corrigido à mão: é isso que está selado. */ antes?: { won?: boolean; score?: string }; /** Quem deu o resultado: pertence ao fecho, não à aposta. */ posto?: string }, extra = ""): Item => {
    const start = Date.parse(pick.kickoff), id = `${level}|${pick.matchId}${extra}`;
    return { key: `e|${id}`, start, value: `${code(hash, pick)}@${start}`, end: (antes ?? { won }).won === undefined ? null : { key: `f|${id}`, value: code(hash, antes ? { won: antes.won, score: antes.score } : { won, score }) } };
  };
  return [...games, ...escolhas.map((p) => pickItem(p.grande ? "grande" : p.mais ? "mais" : p.tier, p)), ...destaques.map((p) => pickItem("dia", p)),
    ...modalidades.filter((p) => p.day >= SPORTS_SEALED_FROM).map((p) => pickItem(`m-${p.tier}`, p, `|${p.market}`)),
    ...vivo.map((p): Item => { const item = pickItem("v", withoutEnd(p), `|${p.market}`); return { ...item, once: true }; })];
}

const pairKey = (key: string) => (key[0] === "p" ? "r" : "f") + key.slice(1);
const startOf = (value: string) => Number(value.split("@")[1]);
/** A hora e o minuto do fecho pertencem ao resultado, não à aposta. */
const withoutEnd = (p: SavedPick & { fim?: string; fimMinuto?: string }): SavedPick => { const { fim: _fim, fimMinuto: _minuto, ...tip } = p; return tip; };
type State = Map<string, { value: string; at: number; first: boolean }>;

/** Bloco novo com o que mudou, ou `null`. O que mudou fora de horas não é selado: continua a acusar em `checkSeals`. */
export function sealBlock(hash: Hash, blocks: SealBlock[], data: SealData, now: number): SealBlock | null {
  const last = blocks.length ? blocks[blocks.length - 1] : null, state = replay(blocks).state, itens: Record<string, string> = {};
  const items = currentItems(hash, data), present = new Set(items.map((i) => i.key));
  for (const { key, start, value, end, once } of items) {
    const inTime = once ? !state.has(key) : !last || now < start + SLACK_MS;
    if (state.get(key)?.value !== value && inTime) itens[key] = value;
    if (end && (!state.has(end.key) || itens[key])) itens[end.key] = end.value;
  }
  for (const [key, { value }] of state) if (key[0] === "e" && value && !present.has(key)) itens[key] = "";
  if (!Object.keys(itens).length) return null;
  const block = { n: last ? last.n + 1 : 0, em: new Date(now).toISOString(), anterior: last?.selo ?? "", itens };
  return { ...block, selo: hash(blockText(block)) };
}

function replay(blocks: SealBlock[]): { state: State; bad: Set<string>; late: number } {
  const state: State = new Map(), bad = new Set<string>();
  let late = 0;
  for (const block of blocks) {
    const at = Date.parse(block.em), first = block.n === 0;
    // Prognósticos antes dos resultados: um jogo remarcado abre um registo novo.
    for (const [key, value] of Object.entries(block.itens).sort(([a], [b]) => Number("rf".includes(a[0])) - Number("rf".includes(b[0])))) {
      const old = state.get(key);
      if ("rf".includes(key[0])) {
        if (old && old.value !== value) bad.add(key);
      } else if (value) {
        const live = key.startsWith("e|v|");
        if (live ? old?.value && old.value !== value : !first && at > startOf(value) + SLACK_MS) bad.add(key);
        if (old && old.value !== value) state.delete(pairKey(key));
      } else if (old?.value) {
        const start = startOf(old.value);
        if (at > start + SLACK_MS && at < start + 59 * DAY) late += 1;
        state.delete(pairKey(key));
      }
      state.set(key, { value, at, first });
    }
  }
  return { state, bad, late };
}

/** Confere a corrente e compara cada registo com o que foi selado. `blocks` pode começar a meio da corrente. */
export function checkSeals(hash: Hash, blocks: SealBlock[], data: SealData): SealReport {
  const altered = new Set<string>();
  blocks.forEach((block, i) => {
    const before = blocks[i - 1];
    if (hash(blockText(block)) !== block.selo || (before && (block.anterior !== before.selo || block.n !== before.n + 1))) altered.add(`bloco ${block.n}`);
  });
  const { state, bad, late } = replay(blocks);
  bad.forEach((key) => altered.add(key));
  const items = currentItems(hash, data), present = new Set<string>();
  for (const { key, value, end } of items) {
    present.add(key);
    if (state.get(key)?.value !== value) altered.add(key);
    const sealed = state.get(pairKey(key))?.value;
    if (sealed !== end?.value) altered.add(pairKey(key));
  }
  const months = new Set(Object.keys(data.livros));
  for (const [key, { value }] of state) {
    if (value && !present.has(key) && (key[0] === "e" || (key[0] === "p" && months.has(key.split("|")[1])))) altered.add(key);
  }
  const last = blocks[blocks.length - 1];
  return { blocos: blocks.length, registos: items.length, alterados: [...altered].sort(), retiradas: late, n: last?.n ?? -1, selo: last?.selo ?? "", em: last?.em ?? "" };
}

export const SEAL_SEEN_KEY = "marb0ro-bets:selo:v1";
export type SeenSeal = { n: number; selo: string };
export function readSeen(storage: Pick<Storage, "getItem">): SeenSeal | null {
  try {
    const seen = JSON.parse(storage.getItem(SEAL_SEEN_KEY) ?? "null") as SeenSeal | null;
    return seen && Number.isInteger(seen.n) && seen.n >= 0 && /^[0-9a-f]{64}$/.test(seen.selo) ? seen : null;
  } catch { return null; }
}
/** Se o bloco que este aparelho já viu tem agora outro selo, a corrente foi refeita. */
export const rewritten = (seen: SeenSeal | null, sameBlock: string | null, head: number): boolean =>
  Boolean(seen) && (head < seen!.n || (sameBlock !== null && sameBlock !== seen!.selo));
