/** Razões concretas para ter cuidado, ou não apostar, num jogo por começar. */
import { shinDeVigTriple, type MatchView } from "./football.ts";

const WIDE_MARGIN = 0.09, BIG_GAP = 0.12, EVEN = 0.42;
const CUP = /cup|copa|coppa|coupe|taca|pokal|\.fa$|trophy|shield|super_cup/;
const percent = (value: number) => `${Math.round(value * 100)}%`;

export function matchCautions(match: MatchView): string[] {
  if (match.phase !== "pre") return [];
  const out: string[] = [];
  const { odds } = match;
  if (!odds) out.push("Ainda não há odds: não dá para saber se o preço compensa.");
  if (match.modelSource !== "historical-strength") out.push("Há poucos jogos destas equipas no histórico: a nossa conta vale menos aqui.");
  if (odds) {
    const raw = [1 / odds.home, 1 / odds.draw, 1 / odds.away] as const, margin = raw[0] + raw[1] + raw[2] - 1;
    if (margin > WIDE_MARGIN) out.push(`As casas ficam com ${percent(margin)} de margem neste jogo, mais do que o normal.`);
    if (match.modelSource === "historical-strength") {
      const fair = shinDeVigTriple(...raw), own = [match.modelRaw.home, match.modelRaw.draw, match.modelRaw.away];
      const gaps = own.map((p, i) => Math.abs(p - fair[i])), side = gaps.indexOf(Math.max(...gaps));
      if (gaps[side] > BIG_GAP) out.push(`O nosso modelo dá ${percent(own[side])} ${side === 0 ? `a ${match.home}` : side === 1 ? "ao empate" : `a ${match.away}`} e o mercado ${percent(fair[side])}. Quando discordam tanto, o mercado costuma saber algo que não sabemos.`);
    }
  }
  const best = Math.max(match.model.home, match.model.draw, match.model.away);
  if (best < EVEN) out.push(`Jogo muito equilibrado: nenhum resultado passa de ${percent(best)}.`);
  if (CUP.test(match.leagueId)) out.push("É um jogo de taça: as equipas costumam poupar jogadores.");
  return out;
}
