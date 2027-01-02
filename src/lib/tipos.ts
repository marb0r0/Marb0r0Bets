/**
 * Onde se acerta e onde se erra, por tipo de aposta. Um tipo que falhe mais do que o azar explica fica em pausa: deixa de
 * se enviar, mas continua a ser testado em segredo, e só volta quando nesse teste cumprir o que promete e acertar mais
 * do que acertava quando parou.
 */
export type TypeRow = { probability: number; won?: boolean; nula?: true; kickoff: string; em?: string; fim?: string };
export type Score = { n: number; certas: number; previstas: number };
export type TypeState = { tipo: string; /** Tudo o que se enviou deste tipo. */ total: Score; pausa?: { desde: string; /** Como ia quando parou. */ antes: Score; teste: Score } };

/** Com menos apostas do que isto ainda não se julga um tipo; é também quantas se veem para trás. */
const MIN_REAL = 8, WINDOW = 25, MIN_TEST = 20;
/** Desvios-padrão abaixo do previsto que já não parecem azar. */
const TOO_LOW = 1.2;
/** Para voltar tem de ficar acima do prometido por esta margem: o teste é visto a cada aposta e, sem ela, um tipo fraco acabava por passar por sorte. */
const CLEAR = 0.5;
const NONE: Score = { n: 0, certas: 0, previstas: 0 };
const score = (rows: readonly TypeRow[]): Score => ({ n: rows.length, certas: rows.filter((r) => r.won).length, previstas: Number(rows.reduce((s, r) => s + r.probability, 0).toFixed(2)) });
const spread = (rows: readonly TypeRow[]) => Math.sqrt(rows.reduce((s, r) => s + r.probability * (1 - r.probability), 0));
const endOf = (r: TypeRow) => r.fim ?? new Date(Date.parse(r.kickoff) + 2 * 3_600_000).toISOString();
export const failing = (s: Score, sd: number): boolean => s.n >= MIN_REAL && s.previstas - s.certas > TOO_LOW * sd;
/** O teste passou: apostas que cheguem, mais certas do que as prometidas e melhor do que quando parou. */
export const recovered = (test: Score, before: Score, sd = 0): boolean => test.n >= MIN_TEST && test.certas - test.previstas >= CLEAR * sd && test.certas / test.n > before.certas / Math.max(1, before.n);

/** Refaz a história pela ordem em que as apostas se decidiram: o estado sai sempre igual, mesmo que a memória se perca. */
export function typeStates<T extends TypeRow>(real: readonly T[], test: readonly T[], typeOf: (row: T) => string): TypeState[] {
  const types = new Map<string, Array<{ row: T; off: boolean }>>();
  for (const [list, off] of [[real, false], [test, true]] as const) for (const row of list) if (row.won !== undefined && !row.nula) types.set(typeOf(row), [...(types.get(typeOf(row)) ?? []), { row, off }]);
  return [...types].map(([tipo, all]): TypeState => {
    let recent: T[] = [], tried: T[] = [], pausa: TypeState["pausa"];
    for (const { row, off } of all.sort((a, b) => endOf(a.row).localeCompare(endOf(b.row)))) {
      if (!pausa && !off) {
        recent = [...recent, row].slice(-WINDOW);
        const now = score(recent);
        if (failing(now, spread(recent))) { pausa = { desde: endOf(row), antes: now, teste: NONE }; tried = []; }
      } else if (pausa && off) {
        tried = [...tried, row].slice(-WINDOW);
        pausa = { ...pausa, teste: score(tried) };
        if (recovered(pausa.teste, pausa.antes, spread(tried))) { pausa = undefined; recent = []; }
      }
    }
    return { tipo, total: score(all.filter((x) => !x.off).map((x) => x.row)), ...(pausa ? { pausa } : {}) };
  }).sort((a, b) => b.total.n - a.total.n || a.tipo.localeCompare(b.tipo));
}
export const pausedTypes = (states: readonly TypeState[]): Set<string> => new Set(states.filter((s) => s.pausa).map((s) => s.tipo));

const NAMES: Record<string, string> = {
  golos: "Mais golos", poucos: "Menos golos", equipa: "Equipa marca", dupla: "Não perde", vence: "Vitória", ambas: "Ambas marcam", combinada: "Combinadas", zero: "Vence sem sofrer", margem: "Vence por 2", parte: "2.ª parte", jogadores: "Jogadores ao vivo", lances: "Cantos e remates", pequenos: "Campeonatos pequenos", basketball: "Basquetebol", "american-football": "Futebol americano",
  hockey: "Hóquei no gelo", baseball: "Basebol", rugby: "Râguebi", tennis: "Ténis", volleyball: "Voleibol", lacrosse: "Lacrosse", "australian-football": "Futebol australiano",
};
export const typeName = (tipo: string): string => { const base = tipo.replace(/\++$/, ""); return `${NAMES[base] ?? base}${tipo.endsWith("++") ? ", odd de 2 a 4" : tipo.endsWith("+") ? ", odd alta" : ""}`; };

/** Tipos parecidos que se mostram juntos. Só muda a vista: cada tipo continua a parar e a voltar sozinho. */
const FAMILY: Record<string, string> = { golos: "Golos", poucos: "Golos", equipa: "Golos", ambas: "Golos", parte: "Golos", vence: "Quem vence", dupla: "Quem vence", margem: "Quem vence", zero: "Quem vence" };
export type TypeGroup = { nome: string; n: number; certas: number; partes: TypeState[] };
export function groupTypes(states: readonly TypeState[]): TypeGroup[] {
  const out = new Map<string, TypeGroup>();
  for (const s of states) {
    const base = s.tipo.replace(/\++$/, ""), nome = FAMILY[base] ?? typeName(base), g = out.get(nome) ?? { nome, n: 0, certas: 0, partes: [] };
    out.set(nome, { nome, n: g.n + s.total.n, certas: g.certas + s.total.certas, partes: [...g.partes, s].sort((a, b) => b.total.n - a.total.n) });
  }
  return [...out.values()].sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, "pt-PT"));
}
