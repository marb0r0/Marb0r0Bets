const LETTERS: Record<string, string> = { ł: "l", ø: "o", ß: "ss", ı: "i", đ: "d", ð: "d", þ: "th", æ: "ae", œ: "oe" };

/** Texto sem acentos, em minúsculas. */
export const plain = (text: string): string =>
  text.toLowerCase().replace(/[łøßıđðþæœ]/g, (c) => LETTERS[c]).normalize("NFKD").replace(/[\u0300-\u036f'’`]/g, "");

export const nameSlug = (name: string): string => plain(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
