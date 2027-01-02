/** Diz se uma palavra-passe é forte e o que lhe falta. As mesmas contas servem o ecrã e o servidor, e nada sai do aparelho. */
export type Strength = { /** 0 vazia, 1 muito fraca, 2 fraca, 3 forte, 4 muito forte. */ nivel: 0 | 1 | 2 | 3 | 4; nome: string; /** O passo que mais ajuda. Vazio quando já chega. */ dica: string };
export const STRONG = 3;
const NAMES = ["", "Muito fraca", "Fraca", "Forte", "Muito forte"] as const;

const plain = (v: string): string => v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** "P4ssw0rd" é "password": as trocas do costume não escondem nada. */
const SWAPS: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };
const unswap = (v: string): string => v.replace(/[013457@$!]/g, (c) => SWAPS[c]);
// As mais usadas em Portugal e no mundo, e as palavras que se escolhem para uma app destas.
const COMMON = "marborobets marboro password palavrapasse passe senha segredo secret portugal lisboa porto braga coimbra benfica sporting fcporto dragao leao aguia futebol football apostas aposta bets bola golo ronaldo messi cristiano eusebio mourinho admin administrador utilizador user login welcome bemvindo entrar ola hello amor love iloveyou princesa familia filho filha mae pai maria joao jose ana pedro miguel tiago ricardo andre bruno carlos sofia ines rita marta monkey dragon master shadow sunshine football baseball superman batman pokemon computador telemovel internet google facebook instagram qwerty azerty janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro segunda terca quarta quinta sexta sabado domingo verao inverno primavera outono natal abc teste test".split(" ").filter((w, i, all) => w.length > 2 && all.indexOf(w) === i).sort((a, b) => b.length - a.length);
const ROWS = ["abcdefghijklmnopqrstuvwxyz", "01234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm"];
const LINES = ROWS.flatMap((r) => [r, [...r].reverse().join("")]);

/** Quantos bits tem de adivinhar quem ataca. Palavras, datas, filas do teclado e repetições valem pouco, por compridas que sejam. */
function bits(password: string, personal: readonly string[]): { total: number; pessoal: boolean; comum: boolean; fila: boolean } {
  let text = plain(password), total = 0, pessoal = false, comum = false, fila = false;
  const take = (word: string, cost: number): boolean => {
    for (const form of [text, unswap(text)]) { const at = form.indexOf(word); if (at >= 0) { text = `${text.slice(0, at)}\u0000${text.slice(at + word.length)}`; total += cost; return true; } }
    return false;
  };
  for (const word of personal) for (let i = 0; i < 4 && take(word, 2); i++) pessoal = true;
  for (const word of COMMON) for (let i = 0; i < 4 && take(word, 7); i++) comum = true;
  text = text.replace(/(?:19|20)\d{2}/g, () => { total += 6; return "\u0000"; });
  for (const line of LINES) for (let size = Math.min(line.length, text.length); size >= 3; size--) for (let i = 0; i + size <= line.length; i++) if (take(line.slice(i, i + size), 5)) fila = true;
  // "aaaa" e "abab" contam como escritos uma vez.
  text = text.replace(/(.{1,4}?)\1+/g, (_all, one: string) => { total += 3; return one; });
  const left = text.replace(/\u0000/g, ""), pool = (/[a-z]/.test(left) ? 26 : 0) + (/\p{Lu}/u.test(password) && /\p{Ll}/u.test(password) ? 20 : 0) + (/\d/.test(left) ? 10 : 0) + (/[^a-z\d]/.test(left) ? 25 : 0);
  return { total: total + (left ? left.length * Math.log2(Math.max(10, pool)) : 0), pessoal, comum, fila };
}
/** `personal`: username, nome e email, que nunca devem estar na palavra-passe. */
export function strengthOf(raw: string, personal: ReadonlyArray<string | undefined> = []): Strength {
  const password = raw.trim();
  if (!password) return { nivel: 0, nome: "", dica: "" };
  const own = [...new Set(personal.flatMap((v) => plain(v ?? "").split("@")[0].split(/[^a-z\d]+/)).filter((w) => w.length >= 3))].sort((a, b) => b.length - a.length), { total, pessoal, comum, fila } = bits(password, own);
  const nivel = password.length < 8 ? 1 : total >= 65 ? 4 : total >= 44 ? 3 : total >= 28 ? 2 : 1;
  const dica = nivel >= STRONG ? "" : password.length < 8 ? "Usa pelo menos 8 caracteres." : pessoal ? "Tira o teu nome, o username ou o email." : fila ? "Evita filas como 1234 ou qwerty." : comum ? "Essa palavra é das mais usadas. Junta outras que não tenham ligação." : !/\d/.test(password) ? "Junta números ou mais uma palavra." : !/[^\p{L}\d]/u.test(password) ? "Junta um símbolo, como ! ou ?, ou mais uma palavra." : "Faz uma mais comprida.";
  return { nivel, nome: NAMES[nivel], dica };
}
export const isStrong = (raw: string, personal: ReadonlyArray<string | undefined> = []): boolean => strengthOf(raw, personal).nivel >= STRONG;
