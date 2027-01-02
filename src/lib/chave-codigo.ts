/** Chave do segundo passo, feita e experimentada no navegador do administrador. Não sai daqui: é ele que a põe na Vercel. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** 32 letras ao acaso (160 bits), o tamanho que a norma recomenda. */
export const newKey = (random: (bytes: Uint8Array) => Uint8Array = (b) => crypto.getRandomValues(b as Uint8Array<ArrayBuffer>)): string => [...random(new Uint8Array(32))].map((b) => ALPHABET[b & 31]).join("");
export const grouped = (key: string): string => key.match(/.{1,4}/g)?.join(" ") ?? "";
export const setupLink = (key: string): string => `otpauth://totp/Marb0r0Bets:admin?secret=${key}&issuer=Marb0r0Bets`;
export async function codeFor(key: string, now: number): Promise<string> {
  const bytes: number[] = [];
  let bits = 0, value = 0;
  for (const letter of key) { value = ((value << 5) | ALPHABET.indexOf(letter)) & 0xfff; bits += 5; if (bits >= 8) { bits -= 8; bytes.push((value >> bits) & 0xff); } }
  const counter = new DataView(new ArrayBuffer(8));
  counter.setUint32(4, Math.floor(now / 30_000));
  const signer = await crypto.subtle.importKey("raw", new Uint8Array(bytes), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new DataView(await crypto.subtle.sign("HMAC", signer, counter.buffer as ArrayBuffer));
  return String((mac.getUint32(mac.getUint8(19) & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export const codeWorks = async (key: string, code: string, now = Date.now()): Promise<boolean> =>
  (await Promise.all([0, -30_000, 30_000].map((d) => codeFor(key, now + d)))).includes(code.replace(/\s/g, ""));
