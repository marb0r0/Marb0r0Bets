/** Partilhar um jogo e guardá-lo no calendário. */
import { clampOffset, dayOffset } from "./calendar-month.ts";

type Game = { id: string; home: string; away: string; league: string; kickoff: string };
const lisbon = (iso: string, options: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", ...options });
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/Lisbon" }).replace(/-/g, "");

export const gameUrl = (game: Pick<Game, "id" | "kickoff">, origin: string): string =>
  `${origin}/?${new URLSearchParams({ jogo: game.id, dia: dayOf(game.kickoff) })}`;

/** Jogo pedido no endereço da página, se for válido. */
export function gameFromUrl(search: string, today: string): { id: string; offset: number } | null {
  const params = new URLSearchParams(search);
  const id = params.get("jogo") ?? "", day = params.get("dia") ?? "";
  if (!/^[\w.-]{1,200}$/.test(id) || !/^\d{8}$/.test(day)) return null;
  const offset = dayOffset(day, today);
  return Number.isFinite(offset) && clampOffset(offset) === offset ? { id, offset } : null;
}

export function shareText(game: Game, bet?: { title: string; probability: number; fairOdds: number }): string {
  const when = `${lisbon(game.kickoff, { day: "2-digit", month: "2-digit" })} às ${lisbon(game.kickoff, { hour: "2-digit", minute: "2-digit" })}`;
  const lines = [`${game.home} – ${game.away}`, `${game.league}, ${when}`];
  if (bet) lines.push(`${bet.title}: ${Math.round(bet.probability * 100)}% de hipóteses. Compensa acima de ${bet.fairOdds.toFixed(2).replace(".", ",")}.`, "É uma estimativa, não uma garantia. +18, joga com moderação.");
  return lines.join("\n");
}

/** Devolve "partilhado", "copiado" ou `null` se a pessoa desistiu ou não deu. */
export async function share(text: string, url: string): Promise<"partilhado" | "copiado" | null> {
  if (typeof navigator.share === "function") {
    try { await navigator.share({ text, url }); return "partilhado"; } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null;
    }
  }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); return "copiado"; } catch { return null; }
}

const icsText = (text: string) => text.replace(/([\\;,])/g, "\\$1").replace(/\r?\n/g, "\\n");
/** O formato pede linhas até 75 bytes. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = "", size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 73) { out += "\r\n "; size = 1; }
    out += char;
    size += bytes;
  }
  return out;
}
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");

export function calendarFile(game: Game, url: string, now = Date.now()): string {
  const start = Date.parse(game.kickoff);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Marb0r0Bets//PT", "BEGIN:VEVENT",
    `UID:${game.id}@marb0r0bets`, `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(start + 2 * 60 * 60 * 1000)}`,
    `SUMMARY:${icsText(`${game.home} – ${game.away}`)}`, `DESCRIPTION:${icsText(`${game.league}\n${url}`)}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(`${game.home} – ${game.away}`)}`, "TRIGGER:-PT15M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}

export async function saveToCalendar(game: Game, url: string): Promise<void> {
  const name = "jogo.ics", type = "text/calendar";
  const file = new File([calendarFile(game, url)], name, { type });
  // No iPhone, com a app instalada, as transferências não abrem: usa-se a folha de partilha.
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
  }
  const href = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
