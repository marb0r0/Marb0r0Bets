/** Matriz de resultados possíveis e o que se tira dela: mercados, resultados exatos e médias por campeonato. */
import type { MarketProbability } from "./football.ts";

export function poisson(k:number,lambda:number){let p=Math.exp(-lambda);for(let i=1;i<=k;i++)p*=lambda/i;return p;}
export function scoreMatrix(homeXg:number,awayXg:number,rho=-0.1,max=10){
  if(!Number.isFinite(homeXg)||!Number.isFinite(awayXg)||homeXg<0||awayXg<0||homeXg>15||awayXg>15)throw new RangeError("xG deve estar entre 0 e 15.");
  if(!Number.isFinite(rho)||rho< -1||rho>1||!Number.isInteger(max)||max<1||max>30)throw new RangeError("Parâmetros Dixon-Coles inválidos.");
  const grid:number[][]=[];let total=0;
  for(let h=0;h<=max;h++){const row:number[]=[];for(let a=0;a<=max;a++){
    let tau=1;if(h===0&&a===0)tau=1-homeXg*awayXg*rho;else if(h===0&&a===1)tau=1+homeXg*rho;else if(h===1&&a===0)tau=1+awayXg*rho;else if(h===1&&a===1)tau=1-rho;
    const value=Math.max(0,poisson(h,homeXg)*poisson(a,awayXg)*tau);row.push(value);total+=value;
  }grid.push(row);}
  return grid.map(row=>row.map(v=>v/total));
}
export function summarize(matrix:number[][]){
  let home=0,draw=0,away=0,over25=0,btts=0;
  matrix.forEach((row,h)=>row.forEach((p,a)=>{if(h>a)home+=p;else if(h===a)draw+=p;else away+=p;if(h+a>=3)over25+=p;if(h>0&&a>0)btts+=p;}));
  return {home,draw,away,over25,btts};
}
export type ExactScoreEntry = { home: number; away: number; label: string; probability: number; fairOdds: number | null };
export type ScoreDistributionSummary = {
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  expectedTotalGoals: number;
  totalGoalsVariance: number;
  modalScore: string;
  modalScoreProbability: number;
  entropyBits: number;
};

export function topExactScores(matrix: number[][], limit = 6): ExactScoreEntry[] {
  const entries: ExactScoreEntry[] = [];
  matrix.forEach((row, h) =>
    row.forEach((p, a) => {
      if (Number.isFinite(p) && p > 0) {
        entries.push({
          home: h,
          away: a,
          label: `${h}-${a}`,
          probability: p,
          fairOdds: p > 1e-6 ? +(1 / p).toFixed(2) : null,
        });
      }
    })
  );
  entries.sort((x, y) => y.probability - x.probability);
  return entries.slice(0, Math.max(1, limit));
}

export function computeScoreDistributionSummary(matrix: number[][]): ScoreDistributionSummary {
  let eH = 0, eA = 0, eT = 0, eT2 = 0, modalP = -1, modalScore = "0-0", entropy = 0;
  matrix.forEach((row, h) =>
    row.forEach((p, a) => {
      if (!Number.isFinite(p) || p <= 0) return;
      const tot = h + a;
      eH += h * p;
      eA += a * p;
      eT += tot * p;
      eT2 += tot * tot * p;
      entropy -= p * Math.log2(Math.max(1e-12, p));
      if (p > modalP) {
        modalP = p;
        modalScore = `${h}-${a}`;
      }
    })
  );
  return {
    expectedHomeGoals: +eH.toFixed(3),
    expectedAwayGoals: +eA.toFixed(3),
    expectedTotalGoals: +eT.toFixed(3),
    totalGoalsVariance: +Math.max(0, eT2 - eT * eT).toFixed(3),
    modalScore,
    modalScoreProbability: Math.max(0, modalP),
    entropyBits: +Math.max(0, entropy).toFixed(3),
  };
}

export type LeaguePrior = { totalXg: number; homeAdvantage: number; rho: number };

const DEFAULT_LEAGUE_PRIOR: LeaguePrior = { totalXg: 2.55, homeAdvantage: 1.12, rho: -0.1 };

export const LEAGUE_PRIORS: Record<string, LeaguePrior> = {
  "eng.1": { totalXg: 2.82, homeAdvantage: 1.14, rho: -0.09 },
  "eng.2": { totalXg: 2.58, homeAdvantage: 1.13, rho: -0.11 },
  "ger.1": { totalXg: 3.05, homeAdvantage: 1.15, rho: -0.07 },
  "ger.2": { totalXg: 2.92, homeAdvantage: 1.14, rho: -0.08 },
  "ned.1": { totalXg: 3.08, homeAdvantage: 1.15, rho: -0.06 },
  "ned.2": { totalXg: 3.12, homeAdvantage: 1.14, rho: -0.06 },
  "esp.1": { totalXg: 2.54, homeAdvantage: 1.16, rho: -0.12 },
  "esp.2": { totalXg: 2.24, homeAdvantage: 1.15, rho: -0.14 },
  "ita.1": { totalXg: 2.58, homeAdvantage: 1.13, rho: -0.11 },
  "ita.2": { totalXg: 2.34, homeAdvantage: 1.13, rho: -0.13 },
  "fra.1": { totalXg: 2.66, homeAdvantage: 1.14, rho: -0.11 },
  "fra.2": { totalXg: 2.32, homeAdvantage: 1.13, rho: -0.13 },
  "por.1": { totalXg: 2.52, homeAdvantage: 1.15, rho: -0.12 },
  "bel.1": { totalXg: 2.85, homeAdvantage: 1.13, rho: -0.09 },
  "sco.1": { totalXg: 2.74, homeAdvantage: 1.14, rho: -0.1 },
  "tur.1": { totalXg: 2.78, homeAdvantage: 1.17, rho: -0.09 },
  "aut.1": { totalXg: 2.92, homeAdvantage: 1.14, rho: -0.08 },
  "nor.1": { totalXg: 2.94, homeAdvantage: 1.15, rho: -0.08 },
  "swe.1": { totalXg: 2.72, homeAdvantage: 1.14, rho: -0.1 },
  "den.1": { totalXg: 2.76, homeAdvantage: 1.13, rho: -0.1 },
  "bra.1": { totalXg: 2.42, homeAdvantage: 1.2, rho: -0.12 },
  "arg.1": { totalXg: 2.15, homeAdvantage: 1.18, rho: -0.15 },
  "usa.1": { totalXg: 2.86, homeAdvantage: 1.17, rho: -0.09 },
  "mex.1": { totalXg: 2.72, homeAdvantage: 1.17, rho: -0.1 },
  "jpn.1": { totalXg: 2.64, homeAdvantage: 1.11, rho: -0.1 },
  "ksa.1": { totalXg: 2.9, homeAdvantage: 1.12, rho: -0.08 },
  "uefa.champions": { totalXg: 2.92, homeAdvantage: 1.14, rho: -0.08 },
  "uefa.europa": { totalXg: 2.76, homeAdvantage: 1.13, rho: -0.09 },
  "uefa.europa.conf": { totalXg: 2.72, homeAdvantage: 1.13, rho: -0.1 },
  "fifa.world": { totalXg: 2.52, homeAdvantage: 1.0, rho: -0.12 },
  "uefa.euro": { totalXg: 2.44, homeAdvantage: 1.0, rho: -0.13 },
  "fifa.cwc": { totalXg: 2.75, homeAdvantage: 1.0, rho: -0.1 },
  "eng.league_cup": { totalXg: 2.76, homeAdvantage: 1.09, rho: -0.09 },
  "ger.dfb_pokal": { totalXg: 3.18, homeAdvantage: 1.08, rho: -0.07 },
  "fra.coupe_de_france": { totalXg: 2.72, homeAdvantage: 1.08, rho: -0.1 },
};

export function getLeaguePrior(leagueId?: string): LeaguePrior {
  if (!leagueId) return DEFAULT_LEAGUE_PRIOR;
  return LEAGUE_PRIORS[leagueId] ?? DEFAULT_LEAGUE_PRIOR;
}

export function calculateMarketProbabilities(matrix:number[][]):MarketProbability[]{
  let home=0,draw=0,away=0,over05=0,over15=0,over25=0,over35=0,over45=0,over55=0,btts=0;
  let homeOver05=0,homeOver15=0,homeOver25=0,awayOver05=0,awayOver15=0,awayOver25=0;
  let homeClean=0,awayClean=0,homeWinNil=0,awayWinNil=0;
  let homeMinus1=0,awayPlus1=0,homePlus1=0,awayMinus1=0;
  let homeMinus25=0,awayMinus25=0;
  let homeBtts=0,awayBtts=0,drawBtts=0;
  let homeOver25Combo=0,awayOver25Combo=0,homeUnder25=0,awayUnder25=0;
  let oddTotal=0,zeroToOne=0,twoToThree=0,fourPlus=0;
  matrix.forEach((row,h)=>row.forEach((p,a)=>{
    const total=h+a;
    if(h>a)home+=p;else if(h===a)draw+=p;else away+=p;
    if(total>=1)over05+=p;if(total>=2)over15+=p;if(total>=3)over25+=p;if(total>=4)over35+=p;if(total>=5)over45+=p;if(total>=6)over55+=p;
    if(total%2===1)oddTotal+=p;
    const isBtts=h>0&&a>0;
    if(isBtts)btts+=p;
    if(h>=1)homeOver05+=p;if(h>=2)homeOver15+=p;if(h>=3)homeOver25+=p;
    if(a>=1)awayOver05+=p;if(a>=2)awayOver15+=p;if(a>=3)awayOver25+=p;
    if(a===0)homeClean+=p;if(h===0)awayClean+=p;
    if(h>a&&a===0)homeWinNil+=p;if(a>h&&h===0)awayWinNil+=p;
    if(h-a>=2)homeMinus1+=p;if(a-h>=-1)awayPlus1+=p;if(h-a>=-1)homePlus1+=p;if(a-h>=2)awayMinus1+=p;
    if(h-a>=3)homeMinus25+=p;if(a-h>=3)awayMinus25+=p;
    if(h>a&&isBtts)homeBtts+=p;if(a>h&&isBtts)awayBtts+=p;if(h===a&&isBtts)drawBtts+=p;
    if(h>a&&total>=3)homeOver25Combo+=p;if(a>h&&total>=3)awayOver25Combo+=p;
    if(h>a&&total<=2)homeUnder25+=p;if(a>h&&total<=2)awayUnder25+=p;
    if(total<=1)zeroToOne+=p;else if(total<=3)twoToThree+=p;else fourPlus+=p;
  }));
  const nonDraw=Math.max(1e-9,home+away);
  const dnbHome=home/nonDraw,dnbAway=away/nonDraw;
  const rows:[string,number,string][]=[
    ["1",home,"Resultado"],["X",draw,"Resultado"],["2",away,"Resultado"],
    ["1X",home+draw,"Dupla hipótese"],["12",home+away,"Dupla hipótese"],["X2",draw+away,"Dupla hipótese"],
    ["DNB Casa",dnbHome,"Draw No Bet"],["DNB Fora",dnbAway,"Draw No Bet"],
    ["Over 0,5",over05,"Total de golos"],["Under 0,5",1-over05,"Total de golos"],
    ["Over 1,5",over15,"Total de golos"],["Under 1,5",1-over15,"Total de golos"],
    ["Over 2,5",over25,"Total de golos"],["Under 2,5",1-over25,"Total de golos"],
    ["Over 3,5",over35,"Total de golos"],["Under 3,5",1-over35,"Total de golos"],
    ["Over 4,5",over45,"Total de golos"],["Under 4,5",1-over45,"Total de golos"],
    ["Over 5,5",over55,"Total de golos"],["Under 5,5",1-over55,"Total de golos"],
    ["BTTS — Sim",btts,"Ambas marcam"],["BTTS — Não",1-btts,"Ambas marcam"],
    ["Casa over 0,5",homeOver05,"Golos por equipa"],["Casa over 1,5",homeOver15,"Golos por equipa"],["Casa over 2,5",homeOver25,"Golos por equipa"],
    ["Fora over 0,5",awayOver05,"Golos por equipa"],["Fora over 1,5",awayOver15,"Golos por equipa"],["Fora over 2,5",awayOver25,"Golos por equipa"],
    ["Casa under 1,5",1-homeOver15,"Golos por equipa"],["Fora under 1,5",1-awayOver15,"Golos por equipa"],
    ["Casa sem sofrer",homeClean,"Baliza inviolada"],["Fora sem sofrer",awayClean,"Baliza inviolada"],
    ["Casa vence sem sofrer",homeWinNil,"Vence a zero"],["Fora vence sem sofrer",awayWinNil,"Vence a zero"],
    ["Casa +1 (incl. empate)",homePlus1,"Handicap europeu"],["Casa -1",homeMinus1,"Handicap europeu"],
    ["Fora +1 (incl. empate)",awayPlus1,"Handicap europeu"],["Fora -1",awayMinus1,"Handicap europeu"],
    ["AH Casa -0,5",home,"Handicap asiático"],["AH Fora +0,5",draw+away,"Handicap asiático"],
    ["AH Casa +0,5",home+draw,"Handicap asiático"],["AH Fora -0,5",away,"Handicap asiático"],
    ["AH Casa -1,5",homeMinus1,"Handicap asiático"],["AH Fora +1,5",1-homeMinus1,"Handicap asiático"],
    ["AH Casa +1,5",1-awayMinus1,"Handicap asiático"],["AH Fora -1,5",awayMinus1,"Handicap asiático"],
    ["AH Casa -2,5",homeMinus25,"Handicap asiático"],["AH Fora +2,5",1-homeMinus25,"Handicap asiático"],
    ["Casa & BTTS",homeBtts,"Resultado + BTTS"],["Fora & BTTS",awayBtts,"Resultado + BTTS"],["Empate & BTTS",drawBtts,"Resultado + BTTS"],
    ["Casa & Over 2,5",homeOver25Combo,"Resultado + Totais"],["Fora & Over 2,5",awayOver25Combo,"Resultado + Totais"],
    ["Casa & Under 2,5",homeUnder25,"Resultado + Totais"],["Fora & Under 2,5",awayUnder25,"Resultado + Totais"],
    ["Ímpar",oddTotal,"Paridade de golos"],["Par",1-oddTotal,"Paridade de golos"],
    ["0–1 golos",zeroToOne,"Intervalo de golos"],["2–3 golos",twoToThree,"Intervalo de golos"],["4+ golos",fourPlus,"Intervalo de golos"]
  ];
  return rows.map(([name,probability,group])=>({name,probability:Math.max(0,Math.min(1,probability)),group}));
}
