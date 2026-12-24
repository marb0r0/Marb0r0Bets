/**
 * Golos esperados só com os resultados da época, para campeonatos sem histórico longo nem remates.
 *
 * Ataque e defesa de cada equipa medidos contra os adversários que teve, com recuo para a média da liga.
 * A diferença entre equipas usa um recuo de 12 golos; o total do jogo é mais incerto e recua 30.
 * Escolhido em metade dos 66 campeonatos e confirmado na outra metade (3062 jogos de 2026/27, só com o passado
 * de cada jogo): erro logarítmico do 1X2 1,0518 → 1,0430 e do mais/menos 2,5 golos 0,6906 → 0,6784.
 */
export type SeasonGame = { home: string; away: string; hg: number; ag: number };
const PRIOR_HOME = 1.52, PRIOR_AWAY = 1.22, LEAGUE_PRIOR = 40;
const PULL_GAP = 12, PULL_TOTAL = 30, ROUNDS = 8;
type Rating = { attack: number; defence: number };
const NEUTRAL: Rating = { attack: 1, defence: 1 };
const clamp = (value: number) => Math.min(6, Math.max(0.15, value));

function expected(past: SeasonGame[], home: string, away: string, pull: number): [number, number] {
  const mean = (goals: number, prior: number) => (goals + prior * LEAGUE_PRIOR) / (past.length + LEAGUE_PRIOR);
  const homeMean = mean(past.reduce((s, g) => s + g.hg, 0), PRIOR_HOME), awayMean = mean(past.reduce((s, g) => s + g.ag, 0), PRIOR_AWAY);
  let ratings = new Map<string, Rating>();
  const of = (team: string) => ratings.get(team) ?? NEUTRAL;
  const teams = new Set(past.flatMap((g) => [g.home, g.away]));
  for (let round = 0; round < ROUNDS; round++) {
    const sums = new Map([...teams].map((t) => [t, { scored: 0, toScore: 0, conceded: 0, toConcede: 0 }]));
    for (const g of past) {
      const h = sums.get(g.home)!, a = sums.get(g.away)!;
      h.scored += g.hg; h.toScore += homeMean * of(g.away).defence; h.conceded += g.ag; h.toConcede += awayMean * of(g.away).attack;
      a.scored += g.ag; a.toScore += awayMean * of(g.home).defence; a.conceded += g.hg; a.toConcede += homeMean * of(g.home).attack;
    }
    ratings = new Map([...sums].map(([t, s]) => [t, { attack: (s.scored + pull) / (s.toScore + pull), defence: (s.conceded + pull) / (s.toConcede + pull) }]));
  }
  return [homeMean * of(home).attack * of(away).defence, awayMean * of(away).attack * of(home).defence];
}

export function seasonXg(past: SeasonGame[], home: string, away: string): [number, number] {
  const gap = expected(past, home, away, PULL_GAP), total = expected(past, home, away, PULL_TOTAL);
  const scale = (total[0] + total[1]) / (gap[0] + gap[1]);
  return [Number(clamp(gap[0] * scale).toFixed(3)), Number(clamp(gap[1] * scale).toFixed(3))];
}
