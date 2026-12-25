/** Sorteio repetível para os testes do conselho. */
export function resolveRandom(seed: number): () => number {
  let state = seed;
  return () => { state = (state * 16807) % 2147483647; return state / 2147483647; };
}
export function sample(mean: number, random: () => number): number {
  const limit = Math.exp(-Math.max(0.05, mean));
  let k = 0, p = random();
  while (p > limit) { k += 1; p *= random(); }
  return k;
}
