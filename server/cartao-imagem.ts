/** O cartão da página Ao vivo em imagem, para o Telegram. Desenhado aqui, sem serviços de fora. */
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { APP_URL } from "../src/lib/app-url.ts";
import { endTally, summaryNote, type DaySummary, type FeedEvent, type GameEvent, type LiveTip } from "../src/lib/conversa.ts";
import { outText } from "../src/lib/especiais.ts";
import { lisbonTime } from "../src/lib/hora.ts";
import { isOpenMulti, multiChance, multiName, multiOdds, type Multi, type MultiLeg } from "../src/lib/multiplas.ts";
import { percentText } from "../src/lib/percentagem.ts";
import { byGame } from "../src/lib/pre-vivo.ts";
import { pt } from "../src/pt/texto.ts";
import { LARGURAS, LETRA_FORTE, LETRA_NORMAL } from "./cartao-letra.ts";

const W = 1080, PAD = 72, INK = "#241d14", SOFT = "#6b5d49", GREEN = "#1f5a43", GOLD = "#e0b04c", RED = "#a8322a", BLUE = "#24557f", CREAM = "#fbf8f1";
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
  const verdict = state === "certa" || state === "errada" ? `${state === "certa" ? "Certa" : "Errada"}${tip.score ? `, ${tip.score}` : ""}` : state === "nula" ? "Não conta" : "Aposta ao vivo";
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
${text(cx, cy + 14, percentText(tip.probability), { size: 40, bold: true, anchor: "middle" })}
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
/** Certo ou errado dentro de um círculo, para qualquer tamanho. */
const sign = (cx: number, cy: number, r: number, won: boolean, fill: string, stroke: string) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/><path d="${won ? `M${cx - r * 0.44} ${cy + r * 0.04} l${r * 0.3} ${r * 0.32} l${r * 0.6} ${-r * 0.68}` : `M${cx - r * 0.34} ${cy - r * 0.34} l${r * 0.68} ${r * 0.68} m0 ${-r * 0.68} l${-r * 0.68} ${r * 0.68}`}" fill="none" stroke="${stroke}" stroke-width="${r * 0.22}" stroke-linecap="round" stroke-linejoin="round"/>`;
const strip = (foot: number, note = "+18. Joga com responsabilidade.") => `<rect y="${foot}" width="${W}" height="116" fill="#e9dfcc"/>${text(PAD, foot + 70, "Marb0r0Bets", { size: 36, bold: true, fill: GREEN })}${text(W - PAD, foot + 69, note, { size: 28, fill: SOFT, anchor: "end" })}`;
const GREY = "#6f6455";
type Tally = { certas: number; total: number };
/** O cartão do resultado: o veredito em grande, igual quando se acerta e quando se falha. */
export function resultSvg(tip: LiveTip, tally: Tally | null, crests: [string | null, string | null] = [null, null]): string {
  const state = tip.nula ? "nula" : tip.won ? "certa" : "errada", tone = state === "certa" ? GREEN : state === "errada" ? RED : GREY, HEAD = 330;
  const names = [tip.casa_.nome, tip.fora_.nome].map((n) => wrap(pt(n), 34, 300, 2)), lines = Math.max(names[0].length, names[1].length), title = wrap(pt(tip.title), 54, W - PAD * 2, 2);
  const team = (i: 0 | 1) => { const x = i ? W - PAD - 150 : PAD + 150, art = crests[i]; return `${art ? `<image x="${x - 56}" y="${HEAD + 44}" width="112" height="112" preserveAspectRatio="xMidYMid meet" href="${art}"/>` : `<circle cx="${x}" cy="${HEAD + 100}" r="54" fill="#e9dfcc"/>${text(x, HEAD + 118, [...names[i][0]][0] ?? "", { size: 50, bold: true, fill: SOFT, anchor: "middle" })}`}${text(x, HEAD + 204, names[i], { size: 34, bold: true, anchor: "middle" })}`; };
  const line = HEAD + 204 + (lines - 1) * 42 + 40, titleY = line + 82, dataY = titleY + (title.length - 1) * 66 + 82, foot = dataY + 100, H = foot + 116, when = tip.fimMinuto ? pt(tip.fimMinuto) : "No fim", third = (W - PAD * 2) / 3;
  const facts: Array<[string, string]> = [["Decidida", state === "nula" ? "Não acabou" : when], [tip.casa ? "Odd na casa" : "Odd mínima", two(tip.odds)], ["Hipótese dada", percentText(tip.probability)]];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${CREAM}"/><rect width="${W}" height="${HEAD}" fill="${tone}"/>${MARK}${text(PAD + 96, 78, "Aposta ao vivo", { size: 36, bold: true, fill: CREAM })}
${text(W - PAD, 78, wrap(pt(tip.liga), 32, 400, 1), { size: 32, fill: CREAM, anchor: "end" })}
${state === "nula" ? "" : sign(PAD + 76, 220, 74, state === "certa", CREAM, tone)}
${text(state === "nula" ? PAD : PAD + 186, 246, { certa: "Certa", errada: "Errada", nula: "Não conta" }[state], { size: 104, bold: true, fill: CREAM })}
${tally && state !== "nula" ? `${text(W - PAD, 226, `${tally.certas} em ${tally.total}`, { size: 52, bold: true, fill: GOLD, anchor: "end" })}${text(W - PAD, 268, "certas hoje", { size: 30, fill: CREAM, anchor: "end" })}` : ""}
${team(0)}${team(1)}${text(W / 2, HEAD + 134, tip.score ?? `${tip.ao[0]}–${tip.ao[1]}`, { size: 96, bold: true, anchor: "middle" })}
<rect x="${PAD}" y="${line}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>
${text(PAD, titleY, title, { size: 54, bold: true })}
${facts.map(([name, value], i) => `${text(PAD + i * third, dataY, name, { size: 28, fill: SOFT })}${text(PAD + i * third, dataY + 48, wrap(value, 38, third - 16, 1), { size: 38, bold: true })}`).join("")}
${strip(foot)}
</svg>`;
}
/** A múltipla com um jogo por linha; quando fecha, cada linha diz se acertou. */
export function multiSvg(multi: Multi, crests: ReadonlyArray<[string | null, string | null]> = []): string {
  const open = isOpenMulti(multi), tone = open || multi.won ? GREEN : multi.nula ? GREY : RED, chance = multiChance(multi), top = 420, ROW = 152, H = top + multi.pernas.length * ROW + 8 + 116, foot = H - 116, r = 78, round = 2 * Math.PI * r, cx = PAD + 92, cy = 264;
  const badge = (x: number, y: number, art: string | null | undefined, name: string) => (art ? `<image x="${x - 26}" y="${y - 26}" width="52" height="52" preserveAspectRatio="xMidYMid meet" href="${art}"/>` : `<circle cx="${x}" cy="${y}" r="24" fill="#e9dfcc"/>${text(x, y + 9, [...name][0] ?? "", { size: 25, bold: true, fill: SOFT, anchor: "middle" })}`);
  const row = (leg: MultiLeg, i: number) => {
    const y = top + i * ROW, [home = "", away = ""] = pt(leg.match).split(" – "), decided = leg.won !== undefined, side = decided ? leg.score ?? "" : leg.nula || leg.incerta ? "Não conta" : lisbonTime(leg.kickoff), room = W - PAD * 2 - 160 - widthOf(side, 36) - (decided ? 80 : 20), title = wrap(pt(leg.title), 36, room, 2), low = title.length > 1;
    return `${i ? `<rect x="${PAD}" y="${y - 18}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>` : ""}${badge(PAD + 26, y + 50, crests[i]?.[0], home)}${badge(PAD + 88, y + 50, crests[i]?.[1], away)}
${text(PAD + 140, low ? y + 26 : y + 44, title, { size: 36, bold: true, fill: leg.nula ? SOFT : INK, lead: 1.14 })}${text(PAD + 140, low ? y + 108 : y + 88, wrap(pt(leg.match), 28, room, 1), { size: 28, fill: SOFT })}
${open && !decided && !leg.nula && !leg.incerta ? text(W - PAD, y + 92, percentText(leg.probability), { size: 34, bold: true, fill: GREEN, anchor: "end" }) : ""}${text(decided ? W - PAD - 70 : W - PAD, open && !decided && !leg.nula && !leg.incerta ? y + 44 : y + 63, side, { size: 36, bold: true, anchor: "end", fill: leg.nula ? SOFT : INK })}${decided ? sign(W - PAD - 26, y + 50, 26, leg.won!, leg.won ? GREEN : RED, CREAM) : ""}`;
  };
  const real = multi.pernas.filter((l) => !l.nula), hit = real.filter((l) => l.won).length, head = open ? multiName(multi) : multi.nula ? "Não conta" : multi.won ? `${multiName(multi)} certa` : `${multiName(multi)} errada`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${CREAM}"/><rect width="${W}" height="128" fill="${tone}"/>${MARK}
${text(PAD + 96, 80, head, { size: 44, bold: true, fill: CREAM })}${text(W - PAD, 78, `${multi.pernas.length} jogos`, { size: 32, fill: CREAM, anchor: "end" })}
${open ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e4dac7" stroke-width="18"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${tone}" stroke-width="18" stroke-linecap="round" stroke-dasharray="${(round * chance).toFixed(1)} ${round.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>${text(cx, cy + 15, percentText(chance), { size: 44, bold: true, anchor: "middle" })}` : multi.nula ? "" : sign(cx, cy, 84, multi.won === true, tone, CREAM)}
${text(PAD + 236, cy - 30, "Odd mínima", { size: 32, fill: SOFT })}${text(PAD + 236, cy + 46, multi.nula ? "–" : two(multiOdds(multi)), { size: 78, bold: true })}
${open ? text(W - PAD, cy + 38, ["Têm de acertar", "todas."], { size: 30, fill: SOFT, anchor: "end" }) : `${text(W - PAD, cy - 30, "Jogos certos", { size: 32, fill: SOFT, anchor: "end" })}${text(W - PAD, cy + 46, `${hit} em ${real.length}`, { size: 62, bold: true, anchor: "end" })}`}
<rect x="${PAD}" y="${top - 34}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>
${multi.pernas.map(row).join("")}${strip(foot)}
</svg>`;
}
const EVENT = { golo: ["Golo", GREEN], anulado: ["Golo anulado", GREY], vermelho: ["Cartão vermelho", RED], fim: ["Fim do jogo", GREY] } as const;
/** Golo, golo anulado, expulsão ou fim de um jogo de que se falou, com o estado das apostas dele. */
export function eventSvg(e: GameEvent, crests: [string | null, string | null] = [null, null]): string {
  const tally = endTally(e), tone = EVENT[e.tipo][1], name = e.tipo === "fim" && tally.total ? `Fim do jogo: ${tally.certas} em ${tally.total}` : EVENT[e.tipo][0], sides = [e.casa_?.nome ?? "", e.fora_?.nome ?? ""], names = sides.map((n) => wrap(pt(n), 34, 300, 2)), lines = Math.max(names[0].length, names[1].length), bets = e.apostas ?? [], HEAD = 128;
  const team = (i: 0 | 1) => {
    const x = i ? W - PAD - 150 : PAD + 150, art = crests[i], reds = Math.min(3, e.v?.[i] ?? 0), who = e.tipo !== "fim" && e.equipa === sides[i];
    return `${who ? `<circle cx="${x}" cy="${HEAD + 100}" r="76" fill="none" stroke="${tone}" stroke-width="8"/>` : ""}${art ? `<image x="${x - 52}" y="${HEAD + 48}" width="104" height="104" preserveAspectRatio="xMidYMid meet" href="${art}"/>` : `<circle cx="${x}" cy="${HEAD + 100}" r="52" fill="#e9dfcc"/>${text(x, HEAD + 118, [...names[i][0] ?? ""][0] ?? "", { size: 48, bold: true, fill: SOFT, anchor: "middle" })}`}${Array.from({ length: reds }, (_, k) => `<rect x="${x + 86 + k * 26}" y="${HEAD + 34}" width="20" height="28" rx="3" fill="${RED}"/>`).join("")}${text(x, HEAD + 226, names[i], { size: 34, bold: true, anchor: "middle" })}`;
  };
  const top = HEAD + 226 + (lines - 1) * 42 + 44, foot = top + bets.length * 74 + (bets.length ? 18 : 0), H = foot + 116;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${CREAM}"/><rect width="${W}" height="${HEAD}" fill="${tone}"/>${MARK}${text(PAD + 96, 80, name, { size: 44, bold: true, fill: CREAM })}
${text(W - PAD, 78, wrap(pt(e.tipo === "fim" ? e.liga ?? "" : e.minuto), 34, 400, 1), { size: 34, bold: true, fill: CREAM, anchor: "end" })}
${team(0)}${team(1)}${text(W / 2, HEAD + 134, `${e.ao[0]}–${e.ao[1]}`, { size: 104, bold: true, anchor: "middle" })}
${bets.map((b, i) => { const y = top + i * 74, side = b.nula ? "Não conta" : b.won === undefined ? "Por decidir" : ""; return `<rect x="${PAD}" y="${y}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>${text(PAD, y + 48, wrap(pt(b.titulo), 34, W - PAD * 2 - 220, 1), { size: 34, bold: true })}${side ? text(W - PAD, y + 47, side, { size: 28, fill: SOFT, anchor: "end" }) : sign(W - PAD - 24, y + 37, 24, b.won!, b.won ? GREEN : RED, CREAM)}`; }).join("")}
${strip(foot)}
</svg>`;
}
/** Os prognósticos de antes do jogo, a azul: um bloco por jogo e a hipótese de cada aposta no anel da marca. */
export function soonSvg(e: Extract<FeedEvent, { tipo: "antes" }>, crests: ReadonlyMap<string, [string | null, string | null]> = new Map()): string {
  const HEAD = 128, TOP = 118, ROW = 112, r = 36, round = 2 * Math.PI * r;
  let y = HEAD;
  const blocks = byGame(e.escolhas).map((game) => {
    const [first] = game, names = pt(first.match).split(" – "), art = crests.get(first.matchId), top = y, room = W - PAD * 2 - 130 - 170;
    y += TOP + game.length * ROW;
    const badge = (x: number, i: 0 | 1) => (art?.[i] ? `<image x="${x - 27}" y="${top + 32}" width="54" height="54" preserveAspectRatio="xMidYMid meet" href="${art[i]}"/>` : `<circle cx="${x}" cy="${top + 59}" r="26" fill="${CREAM}"/>${text(x, top + 69, [...names[i] ?? ""][0] ?? "", { size: 27, bold: true, fill: SOFT, anchor: "middle" })}`);
    return `<rect y="${top}" width="${W}" height="${TOP}" fill="#dfe7ee"/>${badge(PAD + 27, 0)}${badge(PAD + 89, 1)}${text(PAD + 140, top + (first.liga ? 54 : 70), wrap(pt(first.match), 36, room, 1), { size: 36, bold: true })}${first.liga ? text(PAD + 140, top + 92, wrap(pt(first.liga), 28, room, 1), { size: 28, fill: SOFT }) : ""}${text(W - PAD, top + 74, lisbonTime(first.kickoff), { size: 44, bold: true, fill: BLUE, anchor: "end" })}
${game.map((p, i) => {
    const at = top + TOP + i * ROW, cy = at + ROW / 2, cx = PAD + r + 7, title = wrap(pt(p.title), 36, W - PAD * 2 - 120 - 150, 2);
    return `${i ? `<rect x="${PAD}" y="${at}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>` : ""}<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#d5dee6" stroke-width="10"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${BLUE}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(round * p.probability).toFixed(1)} ${round.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>${text(cx, cy + 8, percentText(p.probability), { size: 24, bold: true, anchor: "middle" })}
${text(PAD + 112, title.length > 1 ? cy - 8 : cy + 12, title, { size: 36, bold: true, lead: 1.14 })}${text(W - PAD, cy + 5, two(p.odds), { size: 42, bold: true, anchor: "end" })}${text(W - PAD, cy + 36, p.casa ? "na casa" : "mínima", { size: 24, fill: SOFT, anchor: "end" })}`;
  }).join("")}`;
  });
  const foot = y + 12, H = foot + 116;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${CREAM}"/><rect width="${W}" height="${HEAD}" fill="${BLUE}"/>${MARK}${text(PAD + 96, 80, "Pré live", { size: 44, bold: true, fill: CREAM })}${text(W - PAD, 78, "Antes do jogo", { size: 32, fill: CREAM, anchor: "end" })}
${blocks.join("")}${strip(foot)}
</svg>`;
}
/** Cantos, remates e jogadores que acabaram de se decidir. */
export function doneSvg(e: Extract<FeedEvent, { tipo: "feitos" }>): string {
  const top = 168, ROW = 104, foot = top + e.escolhas.length * ROW, H = foot + 116, won = e.escolhas.filter((p) => p.won).length;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${CREAM}"/><rect width="${W}" height="128" fill="${e.pre ? BLUE : GREEN}"/>${MARK}${text(PAD + 96, 80, e.pre ? "Pré live, resultados" : "Jogadores e cantos", { size: 44, bold: true, fill: CREAM })}${text(W - PAD, 78, `${won} em ${e.escolhas.length}`, { size: 40, bold: true, fill: GOLD, anchor: "end" })}
${e.escolhas.map((p, i) => { const y = top + i * ROW; return `${i ? `<rect x="${PAD}" y="${y - 14}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>` : ""}${sign(PAD + 26, y + 38, 26, Boolean(p.won), p.won ? GREEN : RED, CREAM)}${text(PAD + 80, y + 32, wrap(pt(p.title), 34, W - PAD * 2 - 190, 1), { size: 34, bold: true })}${text(PAD + 80, y + 68, wrap(`${percentText(p.probability)} de hipótese, ${pt(p.match)}`, 28, W - PAD * 2 - 190, 1), { size: 28, fill: SOFT })}${text(W - PAD, y + 50, String(p.fez ?? p.score ?? ""), { size: 40, bold: true, anchor: "end" })}`; }).join("")}
${strip(foot)}
</svg>`;
}
/** Jogadores escolhidos que afinal não jogam. */
export function outSvg(e: Extract<FeedEvent, { tipo: "ausentes" }>): string {
  const top = 168, ROW = 146, foot = top + e.escolhas.length * ROW, H = foot + 116;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<rect width="${W}" height="${H}" fill="${CREAM}"/><rect width="${W}" height="128" fill="${RED}"/>${MARK}${text(PAD + 96, 80, e.escolhas.length === 1 ? "Ficou de fora" : "Ficaram de fora", { size: 44, bold: true, fill: CREAM })}
${e.escolhas.map((p, i) => { const y = top + i * ROW; return `${i ? `<rect x="${PAD}" y="${y - 14}" width="${W - PAD * 2}" height="2" fill="#ddd0b9"/>` : ""}${text(PAD, y + 32, wrap(pt(p.title), 34, W - PAD * 2, 1), { size: 34, bold: true })}${text(PAD, y + 68, wrap(`${pt(p.match)}. ${outText(p)}`, 28, W - PAD * 2, 1), { size: 28, fill: SOFT })}${text(PAD, y + 106, wrap(p.entra ? `Entra: ${pt(p.entra)}` : "Sem troca neste jogo", 30, W - PAD * 2, 1), { size: 30, bold: Boolean(p.entra), fill: p.entra ? GREEN : SOFT })}`; }).join("")}
${strip(foot)}
</svg>`;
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
${text(PAD + 236, cy + 50, summaryNote(resumo), { size: 32, fill: SOFT })}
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
/** Se um emblema estragar o desenho, faz-se o cartão sem emblemas. `null` só se nem assim. */
export async function cardPng(tip: LiveTip, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  return render(cardSvg(tip, await Promise.all([crest(tip.casa_.logo, fetcher), crest(tip.fora_.logo, fetcher)]))).catch((error) => { failed(error); return render(cardSvg(tip, [null, null])); }).catch(failed);
}
export async function resultPng(tip: LiveTip, tally: Tally | null, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  return render(resultSvg(tip, tally, await Promise.all([crest(tip.casa_.logo, fetcher), crest(tip.fora_.logo, fetcher)]))).catch((error) => { failed(error); return render(resultSvg(tip, tally, [null, null])); }).catch(failed);
}
export async function multiPng(multi: Multi, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  try { return await render(multiSvg(multi, await Promise.all(multi.pernas.map((l) => Promise.all([crest(l.logos?.[0] ?? null, fetcher), crest(l.logos?.[1] ?? null, fetcher)]))))); } catch (error) { return failed(error); }
}
export async function eventPng(e: FeedEvent, fetcher: typeof fetch = fetch): Promise<Buffer | null> {
  try { return await render(e.tipo === "antes" ? soonSvg(e, new Map(await Promise.all(byGame(e.escolhas).map(async ([p]): Promise<[string, [string | null, string | null]]> => [p.matchId, await Promise.all([crest(p.logos?.[0] ?? null, fetcher), crest(p.logos?.[1] ?? null, fetcher)])])))) : e.tipo === "feitos" ? doneSvg(e) : e.tipo === "ausentes" ? outSvg(e) : eventSvg(e, await Promise.all([crest(e.casa_?.logo ?? null, fetcher), crest(e.fora_?.logo ?? null, fetcher)]))); } catch (error) { return failed(error); }
}
