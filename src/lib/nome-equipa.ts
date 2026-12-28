/** A fonte escreve "SaÔne": uma maiúscula com acento no meio da palavra passa a minúscula. */
export const tidyName = (name: string): string => name.replace(/([a-zà-ÿ])([À-ÖØ-Þ])(?=[a-zà-ÿ])/g, (_, a: string, b: string) => a + b.toLowerCase());
/** Nome de pessoa só com letras, para casar duas fontes que o escrevem de maneira diferente. */
export const plainName = (name: string): string => name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, "").replace(/[^a-z]/g, "");
