/** Código de 6 algarismos que muda a cada 30 segundos (TOTP, RFC 6238): o segundo passo da entrada do administrador. */
import { createHmac, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", STEP_MS = 30_000;
/** 16 letras são 80 bits, o mínimo que as apps de códigos usam. */
const MIN_LENGTH = 16;

export const secondStepKey = (): string => (process.env.APP_ADMIN_TOTP_SECRET ?? "").replace(/[\s=-]/g, "").toUpperCase();
export const secondStepOn = (): boolean => secondStepKey() !== "";
export const validKey = (key: string): boolean => key.length >= MIN_LENGTH && /^[A-Z2-7]+$/.test(key);

function decode(key: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const letter of key) {
    value = ((value << 5) | ALPHABET.indexOf(letter)) & 0xfff; bits += 5;
    if (bits >= 8) { bits -= 8; out.push((value >> bits) & 0xff); }
  }
  return Buffer.from(out);
}
export function codeAt(key: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", decode(key)).update(counter).digest(), from = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(from) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** Devolve o passo a que o código pertence, ou `null`. Aceita o anterior e o seguinte, por causa de relógios atrasados. */
export function matchingStep(key: string, code: unknown, now = Date.now()): number | null {
  const given = typeof code === "string" ? code.replace(/\s/g, "") : "";
  if (!validKey(key) || !/^\d{6}$/.test(given)) return null;
  const current = Math.floor(now / STEP_MS);
  return [current, current - 1, current + 1].find((step) => timingSafeEqual(Buffer.from(codeAt(key, step)), Buffer.from(given))) ?? null;
}
