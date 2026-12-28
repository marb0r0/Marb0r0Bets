/** A fonte escreve "SaÔne": uma maiúscula com acento no meio da palavra passa a minúscula. */
export const tidyName = (name: string): string => name.replace(/([a-zà-ÿ])([À-ÖØ-Þ])(?=[a-zà-ÿ])/g, (_, a: string, b: string) => a + b.toLowerCase());
