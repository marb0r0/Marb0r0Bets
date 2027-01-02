/** No fim de cada recolha, aponta o que cada grupo de agentes aprendeu, para se ver e para se avisar quando um pára. */
import { createHash } from "node:crypto";
import { WORLD } from "../src/lib/pontos.ts";
import { MANY_FAILURES, updateAgents, type AgentFile, type Learned } from "../src/lib/agentes-aprender.ts";

type Tools = { read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; log: (line: string) => void; now: Date };
type Any = Record<string, unknown>;
/** As datas mudam em todas as recolhas, mesmo quando nada se aprendeu. */
const CLOCKS = new Set(["em", "elo", "dia", "desde"]);
const mark = (value: unknown): string => createHash("sha256").update(JSON.stringify(value, (key, v: unknown) => (CLOCKS.has(key) ? undefined : v)) ?? "").digest("hex").slice(0, 12);
const sum = (rows: unknown, field: string): number => Object.values((rows ?? {}) as Record<string, Any>).reduce((n, r) => n + (typeof r?.[field] === "number" ? (r[field] as number) : 0), 0);

export function learnedNow(read: Tools["read"]): Learned[] {
  const file = (name: string) => read<Any | null>(name, null), out: Learned[] = [];
  const add = (id: string, nome: string, source: Any | null, casos: (f: Any) => number, content: (f: Any) => unknown = (f) => f) => { if (source) out.push({ id, nome, casos: casos(source), marca: mark(content(source)), ...(typeof source.em === "string" ? { em: source.em } : {}) }); };
  add("conselho", "Conselho do futebol", file("conselho.json"), (f) => sum(f.grupos, "jogos"));
  add("odds", "Odds do futebol", file("mercado.json"), (f) => Number(f.odds) || 0);
  add("correcoes", "Correções das previsões", file("aprendizagem.json"), (f) => Number(f.jogos) || 0);
  add("forca", "Força das equipas, outros desportos", file("elo.json"), (f) => sum(f.ligas, "jogos"));
  const points = file("pontos.json"), { [WORLD]: mundo, ...rest } = ((points?.ligas ?? {}) as Record<string, unknown>), world = file("mundo-basquete.json");
  add("pontos", "Especialistas dos outros desportos", points, () => sum(file("elo.json")?.ligas, "jogos"), (f) => ({ rest, tenis: f.tenis, voleibol: f.voleibol }));
  add("basquetebol-europa", "Basquetebol da Europa", world && { ...world, ...(points?.em ? { em: points.em } : {}) }, (f) => Math.max(0, ...((f.modelos as Any[] | undefined) ?? []).map((m) => Number(m.jogos) || 0)), (f) => [f.modelos, mundo]);
  add("vivo", "Apostas ao vivo", file("vivo-medida.json"), (f) => Object.values((f.jogos ?? {}) as Record<string, number>).reduce((n, v) => n + v, 0));
  add("especiais", "Cantos, cartões e jogadores", file("especiais.json"), (f) => ((f.escolhas as Any[] | undefined) ?? []).filter((p) => p.won !== undefined).length, (f) => [f.prova, ((f.escolhas as Any[] | undefined) ?? []).filter((p) => p.won !== undefined).length]);
  return out;
}
export function watchAgents({ read, write, log, now }: Tools, failures: Readonly<Record<string, string>>): AgentFile {
  const before = read<AgentFile | null>("agentes.json", null), file = updateAgents(before, learnedNow(read), failures, now.toISOString()), nowIso = file.em;
  write("agentes.json", file);
  const fresh = before ? file.grupos.filter((g) => g.em === nowIso) : [], bad = file.grupos.filter((g) => g.falhas);
  log(`agentes: ${fresh.length ? `aprenderam ${fresh.map((g) => `${g.nome} (+${g.novos})`).join(", ")}` : "sem jogos novos para aprender"}${bad.length ? `; falharam ${bad.map((g) => `${g.nome}, ${g.falhas} seguidas${g.falhas >= MANY_FAILURES ? "!" : ""}`).join(", ")}` : ""}`);
  return file;
}
