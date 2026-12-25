/** Imagem das escolhas do dia para partilhar. É desenhada no aparelho: nada sai daqui até a pessoa partilhar. */
import { TIERS, type TierId } from "./bet-tiers";
import type { SavedPick } from "./day-picks";
import { pt } from "../pt/texto";

const W = 1080, PAD = 72, PER_TIER = 3;
const COLOR: Record<TierId, string> = { cautelosas: "#1f5a43", normais: "#7a5a14", arriscadas: "#a32b28" };
const FONT = '"Schibsted Grotesk", system-ui, sans-serif';

/** Corta com reticências o que não couber na largura. */
export function fitText(text: string, width: number, measure: (text: string) => number): string {
  if (measure(text) <= width) return text;
  let cut = text;
  while (cut.length > 1 && measure(`${cut}…`) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

export async function drawPicks(picks: SavedPick[], day: string): Promise<Blob | null> {
  const groups = TIERS.flatMap(({ id, name, range }) => { const list = picks.filter((p) => p.tier === id).slice(0, PER_TIER); return list.length ? [{ id, name, range, list }] : []; });
  if (!groups.length) return null;
  const rows = groups.reduce((sum, g) => sum + g.list.length, 0), H = 330 + groups.length * 92 + rows * 118 + 150;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext("2d");
  if (!c) return null;
  await document.fonts?.ready;
  const write = (text: string, x: number, y: number, size: number, weight: number, color: string, align: CanvasTextAlign = "left", width = W) => {
    c.font = `${weight} ${size}px ${FONT}`; c.fillStyle = color; c.textAlign = align;
    c.fillText(fitText(pt(text), width, (t) => c.measureText(t).width), x, y);
  };
  c.fillStyle = "#ece4d6"; c.fillRect(0, 0, W, H);
  c.fillStyle = "#1c1712"; c.fillRect(0, 0, W, 120);
  write("Marb0r0Bets", PAD, 78, 46, 700, "#f4eee2");
  write("Escolhas do dia", PAD, 214, 68, 700, "#241c15");
  write(new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-PT", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }), PAD, 264, 34, 500, "#5e5143");
  let y = 330;
  for (const { id, name, range, list } of groups) {
    write(name, PAD, y + 38, 40, 700, COLOR[id]);
    c.font = `700 40px ${FONT}`;
    write(range, PAD + c.measureText(name).width + 18, y + 38, 28, 500, "#5e5143");
    y += 64;
    c.fillStyle = "#fbf8f1"; c.beginPath(); c.roundRect(PAD - 24, y, W - 2 * PAD + 48, list.length * 118, 22); c.fill();
    list.forEach((p, i) => {
      const top = y + i * 118;
      if (i) { c.fillStyle = "#ddd2be"; c.fillRect(PAD, top, W - 2 * PAD, 2); }
      write(`${Math.round(p.probability * 100)}%`, PAD, top + 76, 52, 700, COLOR[id]);
      write(p.title, PAD + 150, top + 52, 34, 700, "#241c15", "left", 590);
      write(`${p.match}, ${new Date(p.kickoff).toLocaleTimeString("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit" })}`, PAD + 150, top + 92, 27, 500, "#5e5143", "left", 590);
      write("odd mínima", W - PAD, top + 46, 24, 500, "#5e5143", "right");
      write((1 / p.probability).toFixed(2).replace(".", ","), W - PAD, top + 90, 38, 700, "#241c15", "right");
    });
    y += list.length * 118 + 28;
  }
  write("São estimativas, não garantias. Só compensa acima da odd mínima.", PAD, H - 82, 27, 500, "#5e5143");
  write("+18. Joga com moderação.", PAD, H - 42, 27, 500, "#5e5143");
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** "partilhada", "guardada" ou `null` se a pessoa desistiu ou não deu. */
export async function sharePicks(picks: SavedPick[], day: string): Promise<"partilhada" | "guardada" | null> {
  const blob = await drawPicks(picks, day);
  if (!blob) return null;
  const file = new File([blob], `escolhas-${day}.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return "partilhada"; } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null;
    }
  }
  const link = document.createElement("a"), url = URL.createObjectURL(blob);
  link.href = url; link.download = file.name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "guardada";
}
