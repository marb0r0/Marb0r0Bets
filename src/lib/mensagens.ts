/** Uma mensagem do administrador, igual para toda a gente. */
export type OwnerMessage = { id: string; em: string; texto: string };
export const MESSAGE_MAX = 1000;
/** Tira espaços a mais e caracteres invisíveis; `null` se não sobrar texto ou se for comprida demais. */
export function cleanMessage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200b\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return text && text.length <= MESSAGE_MAX ? text : null;
}
