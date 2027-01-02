/** Envio de emails pelo Brevo (plano grátis, 300 por dia). Está desligado de origem: sem ele, criar conta não pede código. */
import { DAY, sharedStore } from "./memoria.ts";

/** O plano grátis dá 300 por dia. A app pára antes: nunca chega ao limite nem a um plano pago. */
const DAY_MAX = 250;
async function roomToday(now = Date.now()): Promise<boolean> {
  const store = sharedStore("email-v1"), key = new Date(now).toISOString().slice(0, 10), sent = (await store.get<number>(key).catch(() => null)) ?? 0;
  if (sent >= DAY_MAX) { console.warn("email: limite do dia"); return false; }
  await store.set(key, sent + 1, 2 * DAY).catch(() => undefined);
  return true;
}
const settings = () => ({ key: process.env.BREVO_API_KEY?.trim() ?? "", from: process.env.EMAIL_REMETENTE?.trim() ?? "" });
/** Só envia com `EMAIL_LIGADO=sim`: uma chave esquecida na Vercel não o volta a ligar. */
export const emailReady = (): boolean => { const { key, from } = settings(); return process.env.EMAIL_LIGADO?.trim().toLowerCase() === "sim" && key.length > 20 && from.includes("@"); };

export type Mail = { para: string; assunto: string; linhas: string[]; /** Aparece em grande, para se copiar. */ codigo?: string };
const safe = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** `false` quando não seguiu. O endereço da pessoa nunca vai para os registos do servidor. */
export async function sendMail({ para, assunto, linhas, codigo }: Mail, fetcher: typeof fetch = fetch): Promise<boolean> {
  const { key, from } = settings();
  if (!emailReady() || !(await roomToday())) return false;
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#241d16;max-width:480px"><p style="font-size:20px;font-weight:bold;color:#1f5a43">Marb0r0Bets</p>${codigo ? `<p>O teu código é:</p><p style="font-size:34px;font-weight:bold;letter-spacing:6px">${safe(codigo)}</p>` : ""}${linhas.map((l) => `<p>${safe(l)}</p>`).join("")}</div>`;
  try {
    const response = await fetcher("https://api.brevo.com/v3/smtp/email", {
      method: "POST", signal: AbortSignal.timeout(8_000), headers: { "api-key": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ sender: { name: "Marb0r0Bets", email: from }, to: [{ email: para }], subject: assunto, htmlContent: html, textContent: [...(codigo ? [`O teu código é: ${codigo}`] : []), ...linhas].join("\n\n") }),
    });
    if (!response.ok) console.error("email: o Brevo recusou", response.status);
    return response.ok;
  } catch (error) { console.error("email: sem resposta", error instanceof Error ? error.name : ""); return false; }
}
