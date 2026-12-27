/** O cartão da página Ao vivo em imagem, para o Telegram. Desenhado aqui, sem serviços de fora. */
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_URL } from "../src/lib/app-url.ts";
import type { DaySummary, LiveTip } from "../src/lib/conversa.ts";
import { pt } from "../src/pt/texto.ts";
import { LARGURAS, LETRA_FORTE, LETRA_NORMAL } from "./cartao-letra.ts";

const W = 1080, PAD = 72, INK = "#241d14", SOFT = "#6b5d49", GREEN = "#1f5a43", GOLD = "#e0b04c", RED = "#a8322a", CREAM = "#fbf8f1";
const TIER = { cautelosas: "Cautelosa", normais: "Normal", arriscadas: "Arriscada" } as const;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const two = (v: number) => v.toFixed(2).replace(".", ",");
const widthOf = (text: string, size: number) => [...text].reduce((s, c) => s + (Object.prototype.hasOwnProperty.call(LARGURAS, c) ? LARGURAS[c] : 620), 0) * size / 1000;
/** Parte o texto em linhas que cabem; a última leva reticências se sobrar texto. */
export function wrap(text: string, size: number, room: number, max: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/)) {
    const last = lines.at(-1);
    if (last !== undefined && widthOf(`${last} ${word}`, size) <= room) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word);
  }
  const cut = (line: string) => { let out = line; while (out.length > 1 && widthOf(`${out}…`, size) > room) out = out.slice(0, -1); return `${out.trimEnd()}…`; };
  const kept = lines.slice(0, max).map((l) => (widthOf(l, size) > room ? cut(l) : l));
  if (lines.length > max) kept[max - 1] = cut(`${kept[max - 1]} ${lines[max]}`);
  return kept;
}
type Style = { size: number; fill?: string; bold?: boolean; anchor?: "start" | "middle" | "end"; lead?: number };
const text = (x: number, y: number, lines: string | string[], { size, fill = INK, bold = false, anchor = "start", lead = 1.22 }: Style) =>
  [lines].flat().map((l, i) => `<text x="${x}" y="${Math.round(y + i * size * lead)}" font-family="${bold ? "MBForte" : "MBNormal"}" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${esc(l)}</text>`).join("");

const MARK = `<g transform="translate(${PAD} 28)"><circle cx="36" cy="36" r="25" fill="none" stroke="#ffffff" stroke-opacity=".28" stroke-width="10"/><circle cx="36" cy="36" r="25" fill="none" stroke="${CREAM}" stroke-width="10" stroke-linecap="round" stroke-dasharray="129 157" transform="rotate(-90 36 36)"/><circle cx="36" cy="36" r="8" fill="${GOLD}"/></g>`;
export function cardSvg(tip: LiveTip, crests: [string | null, string | null] = [null, null]): string {
  const state = tip.nula ? "nula" : tip.won === undefined ? "aberta" : tip.won ? "certa" : "errada", tone = state === "errada" ? RED : GREEN;
  const score = state !== "aberta" && tip.score ? tip.score : `${tip.ao[0]}–${tip.ao[1]}`, detail = (d: string) => pt(d);
  const title = wrap(pt(tip.title), 56, W - PAD * 2 - 210, 3), why = wrap(`${TIER[tip.tier]}. ${pt(tip.porque)}`, 32, W - PAD * 2 - 210, 3);
  const names = [tip.casa_.nome, tip.fora_.nome].map((n) => wrap(pt(n), 36, 320, 2)), nameLines = Math.max(names[0].length, names[1].length);
  const team = (i: 0 | 1) => {
    const x = i ? W - PAD - 160 : PAD + 160, art = crests[i];
    return `${art ? `<image x="${x - 62}" y="196" width="124" height="124" preserveAspectRatio="xMidYMid meet" href="${art}"/>` : `<circle cx="${x}" cy="258" r="60" fill="#e9dfcc"/>${text(x, 278, [...names[i][0]][0] ?? "", { size: 56, bold: true, fill: SOFT, anchor: "middle" })}`}${text(x, 374, names[i], { size: 36, bold: true, anchor: "middle" })}`;
  };
  const line = 374 + (nameLines - 1) * 44 + 44, betY = line + 60, titleEnd = betY + 46 + (title.length - 1) * 68, whyY = titleEnd + 54, bodyEnd = Math.max(betY + 176, whyY + (why.length - 1) * 39 + 14), dataY = bodyEnd + 62, foot = dataY + 96, H = foot + 116;
  const cx = PAD + 82, cy = betY + 86, r = 68, round = 2 * Math.PI * r;
  const sent = `${detail(tip.minuto)}, ${tip.ao[0]}–${tip.ao[1]}`, sentSize = widthOf(sent, 42) <= W / 2 - PAD - 40 ? 42 : 32;
  const league = wrap(pt(tip.liga), 32, 400, 2), minimum = Math.ceil(100 / tip.probability - 1e-6) / 100;
  const verdict = state === "certa" ? `Certa, ${tip.score}` : state === "errada" ? `Errada, ${tip.score}` : state === "nula" ? "Não conta" : "Aposta ao vivo";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${CREAM}"/>
<rect width="${W}" height="128" fill="${tone}"/>
${MARK}
${text(PAD + 96, 80, verdict, { size: 44, bold: true, fill: CREAM })}
${text(W - PAD, league.length > 1 ? 58 : 78, league, { size: 32, fill: CREAM, anchor: "end" })}
${team(0)}${team(1)}
${text(W / 2, 290, score, { size: 96, bold: true, anchor: "middle" })}
${text(W / 2, 344, state === "aberta" ? detail(tip.minuto) : tip.fimMinuto ? detail(tip.fimMinuto) : "Fim", { size: 32, fill: state === "aberta" ? RED : SOFT, bold: true, anchor: "middle" })}
<rect x="${PAD}" y="${line}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>
<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e4dac7" stroke-width="16"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${tone}" stroke-width="16" stroke-linecap="round" stroke-dasharray="${(round * tip.probability).toFixed(1)} ${round.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>
${text(cx, cy + 14, `${Math.round(tip.probability * 100)}%`, { size: 40, bold: true, anchor: "middle" })}
${text(PAD + 210, betY + 46, title, { size: 56, bold: true })}
${text(PAD + 210, whyY, why, { size: 32, fill: SOFT })}
${text(PAD, dataY, tip.casa ? "Odd na casa" : "Odd mínima", { size: 28, fill: SOFT })}${text(PAD, dataY + 50, `${two(tip.odds)}${tip.casa ? `, mínima ${two(minimum)}` : ""}`, { size: 42, bold: true })}
${text(W / 2 + 40, dataY, "Quando foi enviada", { size: 28, fill: SOFT })}${text(W / 2 + 40, dataY + 50, wrap(sent, sentSize, W / 2 - PAD - 40, 1), { size: sentSize, bold: true })}
<rect y="${foot}" width="${W}" height="116" fill="#e9dfcc"/>${text(PAD, foot + 70, "Marb0r0Bets", { size: 36, bold: true, fill: GREEN })}${text(W - PAD, foot + 69, "+18. Joga com responsabilidade.", { size: 28, fill: SOFT, anchor: "end" })}
</svg>`;
}

const crestCache = new Map<string, string | null>();
/** O escudo em base64. Sem ele o cartão leva a inicial da equipa. */
async function crest(logo: string | null, fetcher: typeof fetch): Promise<string | null> {
  if (!logo) return null;
  const url = logo.startsWith("/emblemas/") ? `${APP_URL}${logo}` : logo;
  if (!url.startsWith("https://")) return null;
  if (crestCache.has(url)) return crestCache.get(url)!;
  let out: string | null = null;
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(3500) }), bytes = response.ok ? Buffer.from(await response.arrayBuffer()) : Buffer.alloc(0);
    const type = bytes.subarray(1, 4).toString() === "PNG" ? "png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpeg" : bytes.subarray(8, 12).toString() === "WEBP" ? "webp" : null;
    // O desenhador não abre WebP, e é nesse formato que estão os emblemas da app.
    const png = type === "webp" && bytes.length < 900_000 ? await (await import("sharp")).default(bytes).resize(248, 248, { fit: "inside" }).png().toBuffer() : null;
    if (png) out = `data:image/png;base64,${png.toString("base64")}`;
    else if (type && type !== "webp" && bytes.length < 900_000) out = `data:image/${type};base64,${bytes.toString("base64")}`;
  } catch { return null; }
  if (crestCache.size > 80) crestCache.clear();
  crestCache.set(url, out);
  return out;
}
function fonts(): string[] {
  return [LETRA_NORMAL, LETRA_FORTE].map((data) => {
    const file = path.join(tmpdir(), `mb-${createHash("sha1").update(data).digest("hex").slice(0, 10)}.ttf`);
    if (!existsSync(file)) writeFileSync(file, Buffer.from(data, "base64"));
    return file;
  });
}
const ROWS = 9;
/** O fecho do dia: quantas certas, quantas se esperavam e a lista. */
export function summarySvg(day: string, resumo: DaySummary, tips: readonly LiveTip[]): string {
  const all = resumo.certas + resumo.erradas, share = resumo.certas / Math.max(1, all), list = [...tips].sort((a, b) => a.em.localeCompare(b.em)), shown = list.slice(-ROWS), hidden = list.length - shown.length;
  const top = 456, H = top + shown.length * 82 + (hidden ? 56 : 0) + 20 + 116, foot = H - 116, r = 78, round = 2 * Math.PI * r, cx = PAD + 92, cy = 288;
  const name = new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { timeZone: "Europe/Lisbon", weekday: "long", day: "numeric", month: "long" });
  const rows = shown.map((t, i) => {
    const y = top + i * 82, score = t.score ?? "";
    return `<circle cx="${PAD + 20}" cy="${y + 26}" r="20" fill="${t.won ? GREEN : RED}"/><path d="${t.won ? `M${PAD + 11} ${y + 27} l6 7 l12 -14` : `M${PAD + 13} ${y + 19} l14 14 m0 -14 l-14 14`}" fill="none" stroke="${CREAM}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
${text(PAD + 62, y + 24, wrap(pt(t.title), 32, 700, 1), { size: 32, bold: true })}${text(PAD + 62, y + 56, wrap(pt(t.match), 26, 700, 1), { size: 26, fill: SOFT })}${text(W - PAD, y + 40, score, { size: 34, bold: true, anchor: "end" })}`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${CREAM}"/><rect width="${W}" height="128" fill="${GREEN}"/>${MARK}
${text(PAD + 96, 80, "Resumo ao vivo", { size: 44, bold: true, fill: CREAM })}${text(W - PAD, 78, name, { size: 30, fill: CREAM, anchor: "end" })}
<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e4dac7" stroke-width="18"/>${share > 0 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${GREEN}" stroke-width="18" stroke-linecap="${share < 1 ? "round" : "butt"}" stroke-dasharray="${(round * share).toFixed(1)} ${round.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>` : ""}
${text(cx, cy + 15, `${Math.round(share * 100)}%`, { size: 44, bold: true, anchor: "middle" })}
${text(PAD + 236, cy - 2, `${resumo.certas} ${resumo.certas === 1 ? "certa" : "certas"} em ${all}`, { size: 64, bold: true })}
${text(PAD + 236, cy + 50, `Contávamos com ${Math.round(resumo.previstas)}.`, { size: 32, fill: SOFT })}
<rect x="${PAD}" y="${top - 34}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>${rows}
${hidden ? text(PAD + 62, top + shown.length * 82 + 28, hidden === 1 ? "e mais 1 aposta" : `e mais ${hidden} apostas`, { size: 28, fill: SOFT }) : ""}
<rect y="${foot}" width="${W}" height="116" fill="#e9dfcc"/>${text(PAD, foot + 70, "Marb0r0Bets", { size: 36, bold: true, fill: GREEN })}${text(W - PAD, foot + 69, "+18. Joga com responsabilidade.", { size: 28, fill: SOFT, anchor: "end" })}
</svg>`;
}
const render = async (svg: string): Promise<Buffer> => {
  const { Resvg } = await import("@resvg/resvg-js");
  return Buffer.from(new Resvg(svg, { font: { fontFiles: fonts(), loadSystemFonts: false, defaultFontFamily: "MBNormal" } }).render().asPng());
};
const failed = (error: unknown): null => { console.error(JSON.stringify({ event: "cartao_imagem", message: error instanceof Error ? error.message : String(error) })); return null; };
export const summaryPng = (day: string, resumo: DaySummary, tips: readonly LiveTip[]): Promise<Buffer | null> => render(summarySvg(day, resumo, tips)).catch(failed);
/** `null` quando a imagem não se consegue fazer: nesse caso envia-se só o texto. */
export async function cardPng(tip: LiveTip, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  try { return await render(cardSvg(tip, await Promise.all([crest(tip.casa_.logo, fetcher), crest(tip.fora_.logo, fetcher)]))); } catch (error) { return failed(error); }
}
