/** O registo de que os agentes continuam a aprender: quando mudou cada grupo, com quantos casos, e o que falhou. */
export type AgentRow = {
  id: string; nome: string; /** Quantos casos já conhece. */ casos: number; /** Casos que entraram da última vez que aprendeu. */ novos: number;
  /** Última vez que aprendeu alguma coisa. */ em: string; /** Última vez que procurou jogos novos sem falhar. */ visto: string;
  /** Marca do que sabe, para se notar quando muda. */ marca: string; /** Recolhas seguidas a falhar. */ falhas: number; erro?: string;
};
export type AgentFile = { em: string; grupos: AgentRow[] };
export type AgentState = "aprende" | "falhou" | "parado";

const HOUR = 3_600_000;
/** Horas sem mudar que já são estranhas: há sempre jogos destes, menos o basquetebol da Europa, que tem semanas mais vazias. */
const QUIET: Record<string, number> = { "basquetebol-europa": 168 };
/** Uma falha solta acontece, e o agente fica com o que já sabia. Três recolhas seguidas já não é azar. */
export const MANY_FAILURES = 3;
export const agentState = (row: AgentRow, now: number): AgentState => row.falhas >= MANY_FAILURES ? "falhou" : now - Date.parse(row.em) > (QUIET[row.id] ?? 96) * HOUR ? "parado" : "aprende";
/** As horas sem nenhuma recolha a partir das quais ninguém aprende. */
export const MAX_SILENCE_HOURS = 12;
export const stoppedAgents = (file: AgentFile, now: number): string[] => now - Date.parse(file.em) > MAX_SILENCE_HOURS * HOUR ? ["todos"] : file.grupos.filter((g) => agentState(g, now) !== "aprende").map((g) => g.nome);

export type Learned = { id: string; nome: string; casos: number; marca: string; /** Hora do próprio ficheiro, para a primeira vez. */ em?: string };
/** Junta o que cada grupo sabe agora ao que sabia antes. Quem falhou fica com o que tinha. */
export function updateAgents(before: AgentFile | null, learned: readonly Learned[], failures: Readonly<Record<string, string>>, nowIso: string): AgentFile {
  const old = new Map((before?.grupos ?? []).map((g) => [g.id, g]));
  return { em: nowIso, grupos: learned.map(({ id, nome, casos, marca, em }) => {
    const was = old.get(id), erro = failures[id], changed = !was || was.marca !== marca;
    return { id, nome, casos, marca, novos: !was ? 0 : changed ? Math.max(0, casos - was.casos) : was.novos, em: changed ? was ? nowIso : em ?? nowIso : was.em, visto: erro ? was?.visto ?? em ?? nowIso : nowIso, falhas: erro ? (was?.falhas ?? 0) + 1 : 0, ...(erro ? { erro } : {}) };
  }) };
}
