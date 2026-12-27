/** Sela o que a recolha gravou (src/lib/selo.ts) e pede um carimbo de tempo por dia. Corre no fim de recolher.ts. */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { PublicPicks } from "../src/lib/day-picks.ts";
import type { PublicSportPicks } from "../src/lib/escolhas-modalidades.ts";
import type { EvidenceFile } from "../src/lib/evidence.ts";
import { counted, type LiveFile } from "../src/lib/conversa.ts";
import { blockText, checkSeals, sealBlock, type SealBlock, type SealData, type SealHead } from "../src/lib/selo.ts";

export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
const CALENDARS = ["https://a.pool.opentimestamps.org", "https://b.pool.opentimestamps.org"];
/** Cabeçalho de um ficheiro .ots: assinatura do formato, versão 1 e SHA-256. */
const OTS_HEAD = Buffer.from("004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e892940108", "hex");

/** Só envia o selo, que é um código: nenhum dado sai daqui. */
export async function stamp(seal: string, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  const digest = Buffer.from(seal, "hex");
  for (const calendar of CALENDARS) {
    try {
      const response = await fetcher(`${calendar}/digest`, { method: "POST", body: digest, headers: { accept: "application/vnd.opentimestamps.v1", "content-type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(10_000) });
      const proof = Buffer.from(await response.arrayBuffer());
      if (response.ok && proof.length > 20 && proof.length < 10_000) return Buffer.concat([OTS_HEAD, digest, proof]);
    } catch { /* tenta o seguinte */ }
  }
  return null;
}

export async function sealAll(options: { dir: string; read: <T>(name: string, fallback: T) => T; write: (name: string, value: unknown) => void; nowMs: number; log: (line: string) => void; stamps?: boolean; fetcher?: typeof fetch }): Promise<SealHead | null> {
  const { dir, read, write, nowMs, log } = options;
  const months = (folder: string) => {
    try { return fs.readdirSync(path.join(dir, folder)).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).map((f) => f.slice(0, 7)).sort(); } catch { return []; }
  };
  const picks = read<PublicPicks | null>("escolhas.json", null);
  const data: SealData = {
    livros: Object.fromEntries(months("previsoes").map((m) => [m, read<EvidenceFile>(`previsoes/${m}.json`, { agentes: [], jogos: {} })])),
    escolhas: picks?.escolhas ?? [], destaques: picks?.destaques ?? [],
    modalidades: read<PublicSportPicks | null>("escolhas-modalidades.json", null)?.escolhas ?? [],
    vivo: counted(read<LiveFile | null>("vivo.json", null)?.apostas ?? []),
  };
  const blocks = months("selos").flatMap((m) => read<SealBlock[]>(`selos/${m}.json`, []));
  const block = sealBlock(sha256, blocks, data, nowMs);
  if (block) {
    blocks.push(block);
    const file = `selos/${block.em.slice(0, 7)}.json`;
    write(file, [...read<SealBlock[]>(file, []), block]);
  }
  const last = blocks.at(-1);
  if (!last) return null;
  let carimbo = read<SealHead | null>("selo.json", null)?.carimbo;
  const day = new Date(nowMs).toISOString().slice(0, 10);
  if (options.stamps !== false && carimbo !== day) {
    const proof = await stamp(last.selo, options.fetcher);
    if (proof) {
      fs.mkdirSync(path.join(dir, "carimbos"), { recursive: true });
      // O SHA-256 deste texto é o selo: dá para o conferir em opentimestamps.org sem a aplicação.
      fs.writeFileSync(path.join(dir, `carimbos/${day}.txt`), blockText(last));
      fs.writeFileSync(path.join(dir, `carimbos/${day}.txt.ots`), proof);
      carimbo = day;
    }
  }
  const head: SealHead = { ...checkSeals(sha256, blocks, data), desde: blocks[0].em, meses: [...new Set(blocks.map((b) => b.em.slice(0, 7)))], ...(carimbo ? { carimbo } : {}) };
  write("selo.json", head);
  log(`selo: bloco ${head.n}, ${head.registos} registos, ${head.alterados.length} alterados, carimbo ${carimbo ?? "por fazer"}`);
  if (head.alterados.length) log(`alterados: ${head.alterados.slice(0, 10).join(", ")}`);
  return head;
}
