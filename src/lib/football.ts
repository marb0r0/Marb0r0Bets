import { formatter } from "./hora.ts";
import { withAbsences, type Absences } from "./baixas.ts";
import { applyLive, needsLive, type LiveState } from "./ao-vivo.ts";
import { OPEN_COMPETITIONS, OPEN_LEAGUE_IDS } from "./open-leagues.ts";
import { MORE_COMPETITIONS } from "./more-leagues.ts";
import type { HistoricalMatchResult } from "./team-strength.ts";
import { MARKET_FORECAST_MODEL_WEIGHT } from "./model-evidence.ts";
import { blendClubElo, clubEloFor, clubEloXg, isClubCup, MIN_ELO_GAMES, type ClubElo } from "./club-elo.ts";
import { applyCouncil, councilFor, groupOf, type CouncilView } from "./conselho.ts";
import { blendMarket, marketFor, type MarketView } from "./market-strength.ts";
import { estimateShotStrength, stretchTotal, SHOT_STRENGTH_RHO } from "./shot-strength.ts";
import { loadHistoricalResults } from "./historical-ledger.ts";
import { timeoutSignal } from "./timeout-signal.ts";
import { mulberry32 } from "./prng.ts";
import { remainingGoals, remainingGoalShare } from "./live-model.ts";
import { analysePressure, type CompactPlays, type MatchPressure } from "./match-pressure.ts";
import {
  fetchSoccerSummaryRaw,
  isSharedEspnRateLimited,
  noteSharedEspnBlocked,
  resetSharedEspnCacheForTests,
} from "./espn-cache.ts";

export type Phase = "pre" | "in" | "post";
export type MarketOdds = { home: number; draw: number; away: number } | null;
export type MarketProbability = { name: string; probability: number; group: string };
export type MatchConsensus = {
  home: number;
  draw: number;
  away: number;
  fairMarket: { home: number; draw: number; away: number };
  overround: number;
  modelWeight: number;
  marketAgreement: number;
  topOutcome: "1" | "X" | "2";
  topSelection: string;
  topProbability: number;
  sameFavorite: boolean;
  highConfluence: boolean;
};
export type MatchView = {
  id: string; league: string; leagueId: string; home: string; away: string;
  kickoff: string; phase: Phase; detail: string; homeScore: number | null; awayScore: number | null;
  formHome: string; formAway: string; model: { home: number; draw: number; away: number; over25: number; btts: number };
  modelRaw: { home: number; draw: number; away: number }; markets: MarketProbability[]; homeXg: number; awayXg: number;
  odds: MarketOdds; book: string | null;
  modelSource: "recent-form" | "historical-strength"; historicalMatches: number;
  historicalHomeMatches?: number; historicalAwayMatches?: number;
  consensus?: MatchConsensus | null;
  /** Over/under goals price, when the source publishes both sides. */
  marketTotal?: MarketTotal | null;
  /** Last prices seen before kickoff: the starting point of the live forecast. */
  preMatch?: { odds: MarketOdds; total: MarketTotal | null } | null;
  /** Golos do modelo antes de os acertar pela odd do empate, para acertar duas vezes dar o mesmo. */
  golosModelo?: number;
  /** Número do jogo na fonte ao vivo, quando o resultado vem dela. */
  aoVivo?: string;
  /** Where `homeXg`/`awayXg` come from while the match is being played. */
  priorSource?: "odds" | "model";
  /** Elo de clubes que junta todas as provas, calculado no servidor. */
  clubElo?: ClubElo | null;
  /** Opiniões do conselho de especialistas, calculadas no servidor. */
  council?: CouncilView | null;
  /** Golos que as odds dos jogos anteriores somam ao modelo, calculados no servidor. */
  mercado?: MarketView | null;
  /** Golos esperados calculados no servidor com a época toda: valem mais do que o histórico deste dispositivo. */
  season?: { xg: [number, number]; base: [number, number, number] };
  homeTeam?: TeamIdentity | null;
  awayTeam?: TeamIdentity | null;
  /** Expulsos de cada lado. Só existe quando há algum. */
  vermelhos?: [casa: number, fora: number];
  /** Titulares que se sabe que não jogam. */
  baixas?: Absences | null;
};
/** Expulsos de cada lado, juntando o quadro e os lances do jogo. */
export function redCards(match:MatchView,detail?:MatchDetail|null):[number,number]{
  const seen=(side:"home"|"away")=>detail?.timeline.filter(e=>e.type==="red-card"&&e.side===side).length??0;
  return match.phase==="pre"?[0,0]:[Math.max(match.vermelhos?.[0]??0,seen("home")),Math.max(match.vermelhos?.[1]??0,seen("away"))];
}
export type TeamIdentity = { id: string; logo: string | null };
export type Board = {
  generatedAt: string; matches: MatchView[]; source: string;
  feedStatus: "available" | "partial" | "unavailable" | "empty";
  failedLeagues: string[]; fromCache: boolean;
};
export type SimulationStats = {
  simulations: number; homeWinPct: number; drawPct: number; awayWinPct: number;
  avgHomeGoals: number; avgAwayGoals: number; over25Pct: number; bttsPct: number;
  mostFrequentScores: Array<{score:string;count:number;pct:number}>;
};
/** Um pedido à ESPN por campeonato. */
const MAIN_COMPETITIONS = [
  {id:"por.1",name:"Liga Portugal"},{id:"eng.1",name:"Premier League"},
  {id:"esp.1",name:"La Liga"},{id:"esp.2",name:"LaLiga 2"},{id:"ita.1",name:"Serie A"},{id:"ger.1",name:"Bundesliga"},
  {id:"fra.1",name:"Ligue 1"},{id:"ned.1",name:"Eredivisie"},{id:"eng.2",name:"Championship"},
  {id:"uefa.champions",name:"Champions League"},{id:"uefa.europa",name:"Europa League"},{id:"uefa.nations",name:"UEFA Nations League"},
  {id:"uefa.europa.conf",name:"Conference League"},{id:"bra.1",name:"Brasileirão Série A"},
  {id:"arg.1",name:"Campeonato Argentino"},{id:"eng.fa",name:"FA Cup"},
  {id:"esp.copa_del_rey",name:"Copa del Rey"},{id:"ita.coppa_italia",name:"Coppa Italia"},
  {id:"por.taca.portugal",name:"Taça de Portugal"},{id:"fifa.world",name:"FIFA World Cup"},
  {id:"eng.w.1",name:"Women’s Super League"},{id:"esp.w.1",name:"Liga F"},{id:"usa.1",name:"MLS"},{id:"usa.nwsl",name:"NWSL"},{id:"uefa.wchampions",name:"Women’s Champions League"},
  {id:"sco.1",name:"Scottish Premiership"},{id:"bel.1",name:"Belgian Pro League"},{id:"tur.1",name:"Super Lig"},{id:"gre.1",name:"Super League Greece"},
  {id:"aut.1",name:"Austrian Bundesliga"},{id:"den.1",name:"Danish Superliga"},{id:"nor.1",name:"Eliteserien"},
  {id:"swe.1",name:"Allsvenskan"},{id:"mex.1",name:"Liga MX"},{id:"jpn.1",name:"J1 League"},
  {id:"aus.1",name:"A-League Men"},{id:"ksa.1",name:"Liga da Arábia Saudita"},
  {id:"eng.5",name:"National League"},
  {id:"arg.2",name:"Primera Nacional Argentina"},
  {id:"chi.1",name:"Primera División Chile"},{id:"col.1",name:"Primera A Colômbia"},{id:"ecu.1",name:"LigaPro Equador"},
  {id:"uru.1",name:"Primera División Uruguai"},{id:"par.1",name:"Primera División Paraguai"},{id:"crc.1",name:"Primera División Costa Rica"},
  {id:"rsa.1",name:"Premier Soccer League África do Sul"},
  {id:"ind.1",name:"Indian Super League"},
  {id:"mex.2",name:"Liga de Expansión MX"},
  {id:"usa.usl.l1",name:"USL League One"},
  {id:"fra.w.1",name:"Première Ligue Feminina"},
  {id:"ned.w.1",name:"Eredivisie Feminina"},
  {id:"fifa.wwc",name:"FIFA Women’s World Cup"},
  {id:"eng.3",name:"League One"},{id:"eng.4",name:"League Two"},{id:"ned.2",name:"Eerste Divisie"},
  {id:"ger.2",name:"2. Bundesliga"},{id:"ita.2",name:"Serie B"},{id:"fra.2",name:"Ligue 2"},{id:"bra.2",name:"Brasileirão Série B"},
  {id:"usa.usl.1",name:"USL Championship"},
  {id:"uefa.euro",name:"Campeonato Europeu"},{id:"fifa.worldq.conmebol",name:"Qualificação Mundial CONMEBOL"},
  {id:"concacaf.champions",name:"CONCACAF Champions Cup"},{id:"afc.champions",name:"AFC Champions League Elite"},{id:"caf.champions",name:"CAF Champions League"},
  {id:"conmebol.libertadores",name:"Copa Libertadores"},{id:"conmebol.sudamericana",name:"Copa Sudamericana"},{id:"conmebol.recopa",name:"Recopa Sul-Americana"},
  {id:"caf.nations",name:"Taça das Nações Africanas"},{id:"caf.confed",name:"CAF Confederation Cup"},{id:"afc.cup",name:"AFC Champions League Two"},{id:"afc.asian.cup",name:"Taça Asiática"},
  {id:"usa.open",name:"US Open Cup"},{id:"usa.nwsl.cup",name:"NWSL Challenge Cup"},{id:"usa.ncaa.m.1",name:"NCAA Soccer Masculino"},{id:"usa.ncaa.w.1",name:"NCAA Soccer Feminino"},
  {id:"per.1",name:"Liga 1 Peru"},{id:"bol.1",name:"Liga Profissional Bolívia"},{id:"ven.1",name:"Primera División Venezuela"},
  {id:"chn.1",name:"Chinese Super League"},{id:"aus.w.1",name:"A-League Women"},
  {id:"eng.league_cup",name:"Carabao Cup"},{id:"ger.dfb_pokal",name:"DFB-Pokal"},{id:"fra.coupe_de_france",name:"Coupe de France"},
  {id:"sco.2",name:"Scottish Championship"},
  {id:"fifa.cwc",name:"FIFA Club World Cup"},{id:"fifa.world.u20",name:"FIFA U-20 World Cup"},{id:"fifa.world.u17",name:"FIFA U-17 World Cup"},{id:"fifa.friendly",name:"Amigáveis Internacionais"},{id:"fifa.friendly.w",name:"Amigáveis Internacionais Femininos"}
] as const;
/** Todos os campeonatos da app. */
export const COMPETITIONS = [...MAIN_COMPETITIONS, ...MORE_COMPETITIONS];
type Competition = {id:string;name:string};
type AmericanSide = { close?: { odds?: string }; open?: { odds?: string }; current?: { odds?: string } };
type AmericanOdds = { moneyline?: { home?: AmericanSide; draw?: AmericanSide; away?: AmericanSide } };
type EspnTotalSide = { open?: { line?: string; odds?: string }; close?: { line?: string; odds?: string }; current?: { line?: string; odds?: string } };
type EspnTotal = { over?: EspnTotalSide; under?: EspnTotalSide };
type EspnStatusType = {name?:string;state?:string;completed?:boolean;shortDetail?:string;detail?:string};
export type EspnEvent = {
  id?: string; uid?: string; date?: string; status?: {type?:EspnStatusType};
  competitions?: Array<{neutralSite?:boolean;details?:Array<{redCard?:boolean;team?:{id?:string}}>;competitors?:Array<{homeAway?:string;score?:string;form?:string;team?:{id?:string;displayName?:string;abbreviation?:string;logo?:string}}>;
    status?:{type?:EspnStatusType};
    odds?:Array<{provider?:{name?:string};overUnder?:number;total?:EspnTotal;moneyline?:{
      home?:{close?:{odds?:string};open?:{odds?:string}};
      draw?:{close?:{odds?:string};open?:{odds?:string}};
      away?:{close?:{odds?:string};open?:{odds?:string}};
    }}> }>;
};
type EspnScoreboard = {events?:EspnEvent[]};
const cache = new Map<string,{expires:number;board:Board}>();
const inflight=new Map<string,Promise<Board>>();
const lastGoodByDate=new Map<string,{savedAt:number;board:Board}>();
const unsupportedLeagueUntil=new Map<string,number>();
let espnBlockedUntil=0;
const LIVE_TTL=60_000, IDLE_TTL=180_000;
const BOARD_SNAPSHOT_PREFIX="marb0ro-bets:board-snapshot:v1:";
const UNSUPPORTED_TTL_MS=12*60*60_000;
const RATE_LIMIT_COOLDOWN_MS=90_000;
const MAX_STALE_SNAPSHOT_MS=12*60*60_000;
export function isEspnRateLimited(){return Date.now()<espnBlockedUntil||isSharedEspnRateLimited();}
export function noteEspnBlocked(ms=RATE_LIMIT_COOLDOWN_MS){espnBlockedUntil=Math.max(espnBlockedUntil,Date.now()+ms);noteSharedEspnBlocked(ms);}
export function resetFootballBoardCacheForTests(){
  cache.clear();
  inflight.clear();
  lastGoodByDate.clear();
  unsupportedLeagueUntil.clear();leagueSlugs=null;
  detailCache.clear();
  detailRequests.clear();
  espnBlockedUntil=0;
  resetSharedEspnCacheForTests();
}
function poisson(k:number,lambda:number){let p=Math.exp(-lambda);for(let i=1;i<=k;i++)p*=lambda/i;return p;}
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
function formPoints(form:string){let points=0,n=0;for(const c of form.toUpperCase()){if(c==="W")points+=3;else if(c==="D")points+=1;else if(c==="L")points+=0;else continue;n++;}return n?points/n:null;}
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
export type LiveTelemetrySummary = {
  hasLiveXg: boolean;
  hasShotsOnTarget: boolean;
  hasTotalShots: boolean;
  hasCorners: boolean;
  hasYellowCards: boolean;
  hasRedCards: boolean;
  hasFouls: boolean;
  hasPossession: boolean;
  hasLineups: boolean;
  hasTimeline: boolean;
  liveXg: { home: number; away: number } | null;
  shotsOnTarget: { home: number; away: number } | null;
  totalShots: { home: number; away: number } | null;
  corners: { home: number; away: number } | null;
  yellowCards: { home: number; away: number } | null;
  redCards: { home: number; away: number } | null;
  fouls: { home: number; away: number } | null;
  possession: { home: number; away: number } | null;
};

export type LiveRemainingMarkets = {
  over05Remaining: number;
  over15Remaining: number;
  over25Remaining: number;
  under05Remaining: number;
  under15Remaining: number;
  under25Remaining: number;
  bttsRemaining: number;
  homeGoalRemaining: number;
  awayGoalRemaining: number;
  homeRestWin: number;
  drawRest: number;
  awayRestWin: number;
};

export function isFullTimeMarketSettled(
  marketName: string,
  homeScore: number,
  awayScore: number
): boolean {
  const total = homeScore + awayScore;
  switch (marketName) {
    case "Over 0,5":
    case "Under 0,5":
      return total >= 1;
    case "Over 1,5":
    case "Under 1,5":
      return total >= 2;
    case "Over 2,5":
    case "Under 2,5":
      return total >= 3;
    case "Over 3,5":
    case "Under 3,5":
      return total >= 4;
    case "Over 4,5":
    case "Under 4,5":
      return total >= 5;
    case "BTTS — Sim":
    case "BTTS — Não":
      return homeScore >= 1 && awayScore >= 1;
    case "Casa over 0,5":
      return homeScore >= 1;
    case "Casa over 1,5":
      return homeScore >= 2;
    case "Fora over 0,5":
      return awayScore >= 1;
    case "Fora over 1,5":
      return awayScore >= 2;
    case "Casa sem sofrer":
    case "Casa vence sem sofrer":
      return awayScore >= 1;
    case "Fora sem sofrer":
    case "Fora vence sem sofrer":
      return homeScore >= 1;
    case "0–1 golos":
      return total >= 2;
    case "2–3 golos":
    case "4+ golos":
      return total >= 4;
    default:
      return false;
  }
}

export type LiveTelemetrySnapshot = {
  capturedAt: string;
  minute: number;
  liveXg: { home: number; away: number } | null;
  shotsOnTarget: { home: number; away: number } | null;
  totalShots: { home: number; away: number } | null;
  corners: { home: number; away: number } | null;
  /** Optional for backwards compatibility with snapshots persisted before card telemetry. */
  yellowCards?: { home: number; away: number } | null;
  redCards?: { home: number; away: number } | null;
  fouls?: { home: number; away: number } | null;
};

export type LiveRecentMomentum = {
  windowMinutes: number;
  deltaHomeShots: number;
  deltaAwayShots: number;
  deltaHomeCorners: number;
  deltaAwayCorners: number;
  deltaHomeXg: number | null;
  deltaAwayXg: number | null;
  dominantSide: "home" | "away" | "balanced";
  paceShift: "acelerou" | "travou" | "estável";
  summary: string;
};

export type LiveForecast = {
  minute:number; score:{home:number;away:number}; projectedFinal:{home:number;away:number};
  probabilities:{home:number;draw:number;away:number}; markets:MarketProbability[];
  bestMarket:MarketProbability|null; remainingXg:{home:number;away:number}; liveXgUsed:boolean;
  baselineRemainingXg?:{home:number;away:number};
  liveFactors?:string[];
  addedMinutesEstimate?:number;
  varFreezeAlert?:boolean;
  momentumNote?:string|null;
  recentMomentum?:LiveRecentMomentum|null;
  nextGoal?:{home:number;drawNone:number;away:number;fairHomeOdds:number|null;fairAwayOdds:number|null}|null;
  scoreReconciled?:boolean;
  secondYellowRisk?:{home:number;away:number};
  isHalfTime?:boolean;
  remainingCurveFraction?:number;
  /** Chances created so far against what was expected by this minute; `null` without shots or xG. */
  attackPace?:number|null;
  remainingMarkets?:LiveRemainingMarkets;
  telemetrySummary?:LiveTelemetrySummary;
  liveTrustScore?:number;
  liveTrustGrade?:"Baixa"|"Moderada"|"Elevada";
  volatilityLevel?:"Controlada"|"Moderada"|"Elevada"|"Pausa VAR"|"Em dessincronização";
};
export function parseLiveMinute(detail:string):number|null {
  if(/\b(?:HT|intervalo|half.?time)\b/i.test(detail))return 45;
  const clock=detail.match(/(\d{1,3})(?:\s*\+\s*\d{1,2})?\s*['\u2032]/);
  const digital=detail.match(/(\d{1,3}):\d{2}/);
  const value=clock??digital;
  if(!value)return null;
  const minute=Number(value[1]);
  return Number.isFinite(minute)?Math.max(0,Math.min(90,minute)):null;
}
function liveStatPair(statistics:MatchDetail["statistics"]|undefined,pattern:RegExp):{home:number;away:number}|null {
  const item=statistics?.find(stat=>pattern.test(stat.name+" "+stat.category));
  if(!item)return null;
  const parse=(value:string)=>Number(value.replace(",",".").replace(/[^0-9.\-]/g,""));
  const home=parse(item.home),away=parse(item.away);
  return Number.isFinite(home)&&Number.isFinite(away)&&home>=0&&away>=0?{home,away}:null;
}
export function extractLiveTelemetrySnapshot(
  detail: MatchDetail | null | undefined,
  minute: number,
  capturedAt = new Date().toISOString()
): LiveTelemetrySnapshot | null {
  if (!detail?.statistics?.length || !Number.isFinite(minute)) return null;
  const liveXg = liveStatPair(detail.statistics, /expected goals|golos esperados|\bxg\b/i);
  const shotsOnTarget = liveStatPair(detail.statistics, /shots on target|shots on goal|remates enquadrados/i);
  const totalShots = liveStatPair(detail.statistics, /total shots|remates totais|\bshots\b/i);
  const corners = liveStatPair(detail.statistics, /corner|canto/i);
  const yellowCards = liveStatPair(detail.statistics, /yellow cards?|cart[ãõo]+e?s? amarelo/i);
  const redCards = liveStatPair(detail.statistics, /red cards?|cart[ãõo]+e?s? vermelho|expuls/i);
  const fouls = liveStatPair(detail.statistics, /fouls?|faltas/i);
  if (!liveXg && !shotsOnTarget && !totalShots && !corners && !yellowCards && !redCards && !fouls) return null;
  return { capturedAt, minute, liveXg, shotsOnTarget, totalShots, corners, yellowCards, redCards, fouls };
}
function classifySubRole(position:string):"att"|"def"|"mid"{
  const pos=position.trim();
  if(/^(?:f|fw|st|cf|lw|rw|ss|w|att|av)/i.test(pos))return "att";
  if(/^(?:d|df|cb|lb|rb|wb|gk|gr|def)/i.test(pos))return "def";
  return "mid";
}
/** "90'+4'" is minute 94; first-half stoppage time stays at 45. */
function playedMinutes(detail:string,minute:number):number {
  const added=detail.match(/\b90\s*['\u2032]?\s*\+\s*(\d{1,2})/);
  if(added)return 90+Number(added[1]);
  const clock=Number(detail.match(/(\d{1,3})\s*['\u2032]/)?.[1]);
  return clock>90?Math.max(clock,100):minute;
}
/**
 * Quem perde por um empata mais vezes do que os golos sozinhos dizem: 22,9% reais contra 19,9% previstos ao intervalo.
 * Ajustado nos jogos até meio de 2024 e confirmado nos 18 126 seguintes. Ver docs/AGENT_ARCHITECTURE.md.
 */
const DRAW_LIFT=0.18;
function liftDraw(matrix:number[][],lead:number):void {
  if(Math.abs(lead)!==1)return;
  const {draw}=summarize(matrix); if(draw<=0.001||draw>=0.999)return;
  const next=1/(1+Math.exp(-(Math.log(draw/(1-draw))+DRAW_LIFT))),up=next/draw,down=(1-next)/(1-draw);
  matrix.forEach((row,h)=>row.forEach((p,a)=>{row[a]=p*(h===a?up:down);}));
}
/** Goals still to come from the measured live model (live-model.ts), plus match notes, VAR freeze and next-goal odds. */
export function calculateLiveForecast(
  match:MatchView,
  statistics?:MatchDetail["statistics"],
  timeline?:MatchDetail["timeline"],
  lineups?:MatchDetail["lineups"],
  previousTelemetry?:LiveTelemetrySnapshot|null
):LiveForecast|null {
  const currentHomeScore=match.homeScore,currentAwayScore=match.awayScore;
  if(match.phase!=="in"||currentHomeScore===null||currentAwayScore===null||!Number.isInteger(currentHomeScore)||!Number.isInteger(currentAwayScore)||currentHomeScore<0||currentAwayScore<0)return null;
  const minute=parseLiveMinute(match.detail); if(minute===null)return null;
  const isHalfTime=/\b(?:HT|intervalo|half.?time)\b/i.test(match.detail);
  const playedAt=playedMinutes(match.detail,minute);
  const remaining=remainingGoalShare(playedAt);

  const observed=minute>=15?liveStatPair(statistics,/expected goals|golos esperados|\bxg\b/i):null;
  const shotsOnTargetPair=liveStatPair(statistics,/shots on target|shots on goal|remates enquadrados/i);
  const totalShotsPair=liveStatPair(statistics,/total shots|remates totais|\bshots\b/i);
  const corners=liveStatPair(statistics,/corner|canto/i);
  const possession=liveStatPair(statistics,/possession|posse/i);

  const redStats=liveStatPair(statistics,/red card|cart[ãõo]+e?s? vermelho|expuls/i);
  const redHomeEvents=timeline?timeline.filter(e=>e.type==="red-card"&&e.side==="home").length:0;
  const redAwayEvents=timeline?timeline.filter(e=>e.type==="red-card"&&e.side==="away").length:0;
  const activePlayers=(side:TeamLineup|null|undefined)=>
    side?[...side.starters.filter(p=>!p.subbedOut),...side.substitutes.filter(p=>p.subbedIn&&!p.subbedOut)]:[];
  const redHomeLineup=lineups?.home?[...lineups.home.starters,...lineups.home.substitutes].filter(p=>p.redCard).length:0;
  const redAwayLineup=lineups?.away?[...lineups.away.starters,...lineups.away.substitutes].filter(p=>p.redCard).length:0;
  const homeReds=Math.max(redStats?.home??0,redHomeEvents,redHomeLineup,match.vermelhos?.[0]??0);
  const awayReds=Math.max(redStats?.away??0,redAwayEvents,redAwayLineup,match.vermelhos?.[1]??0);

  // Facts of the match shown to the user. Only red cards, the score and (without odds) the attacking pace move the forecast.
  const liveFactors:string[]=[];
  if(match.priorSource!=="odds"){
    if(observed)liveFactors.push("Golos esperados até agora");
    else if(shotsOnTargetPair)liveFactors.push("Ritmo de remates enquadrados");
  }

  const evMinute = (e: MatchTimelineEvent) => e.minuteNum ?? parseClockMinute(e.clock);

  if(homeReds>awayReds)liveFactors.push(`Expulsão casa (${homeReds})`);
  else if(awayReds>homeReds)liveFactors.push(`Expulsão fora (${awayReds})`);

  const goalDiff=currentHomeScore-currentAwayScore;

  // #16 Tactical substitution & fresh-legs pace factor (offensive push vs defensive lockdown)
  const analyzeSubTactics=(sideLineup:TeamLineup|null|undefined)=>{
    if(!sideLineup)return null;
    const subIn=sideLineup.substitutes.filter(p=>p.subbedIn);
    const subOut=sideLineup.starters.filter(p=>p.subbedOut);
    if(!subIn.length)return null;
    const attDelta=subIn.filter(p=>classifySubRole(p.position)==="att").length-subOut.filter(p=>classifySubRole(p.position)==="att").length;
    const defDelta=subIn.filter(p=>classifySubRole(p.position)==="def").length-subOut.filter(p=>classifySubRole(p.position)==="def").length;
    return {count:subIn.length,attDelta,defDelta};
  };
  const homeSubTactics=analyzeSubTactics(lineups?.home);
  const awaySubTactics=analyzeSubTactics(lineups?.away);
  if(minute>=55&&(timeline?.some(e=>e.type==="substitution")||homeSubTactics||awaySubTactics)){
    const lateHomeSubs=homeSubTactics?.count??(timeline?.filter(e=>e.type==="substitution"&&e.side==="home"&&(evMinute(e)??0)>=55).length??0);
    const lateAwaySubs=awaySubTactics?.count??(timeline?.filter(e=>e.type==="substitution"&&e.side==="away"&&(evMinute(e)??0)>=55).length??0);
    if(lateHomeSubs>0){
      const offensivePush=homeSubTactics&&homeSubTactics.attDelta>0&&goalDiff<=0;
      const defensiveLock=homeSubTactics&&homeSubTactics.defDelta>0&&goalDiff>=1&&minute>=70;
      if(offensivePush)liveFactors.push("Subs ofensivas casa");
      else if(defensiveLock)liveFactors.push("Casa fecha com subs defensivas");
    }
    if(lateAwaySubs>0){
      const offensivePush=awaySubTactics&&awaySubTactics.attDelta>0&&goalDiff>=0;
      const defensiveLock=awaySubTactics&&awaySubTactics.defDelta>0&&goalDiff<=-1&&minute>=70;
      if(offensivePush)liveFactors.push("Subs ofensivas fora");
      else if(defensiveLock)liveFactors.push("Fora fecha com subs defensivas");
    }
    if((lateHomeSubs>0||lateAwaySubs>0)&&!liveFactors.some(f=>f.startsWith("Subs ")||f.includes("fecha com subs"))){
      liveFactors.push(`Subs frescas (${lateHomeSubs}/${lateAwaySubs})`);
    }
  }

  // #17 Second-yellow card discipline risk among active players currently on the pitch
  const homeBookedActive=activePlayers(lineups?.home).filter(p=>p.yellowCard&&!p.redCard).length;
  const awayBookedActive=activePlayers(lineups?.away).filter(p=>p.yellowCard&&!p.redCard).length;
  if(homeBookedActive>=3&&homeReds===0){
    liveFactors.push(`Risco 2.º amarelo casa (${homeBookedActive})`);
  }
  if(awayBookedActive>=3&&awayReds===0){
    liveFactors.push(`Risco 2.º amarelo fora (${awayBookedActive})`);
  }

  // #24 The team losing by one scores a little more until the end
  if(goalDiff===-1)liveFactors.push("Casa à procura do empate");
  else if(goalDiff===1)liveFactors.push("Fora à procura do empate");

  // #25 Stoppage / added minutes estimate from goals, subs, VAR & cards
  const timelineGoals=timeline?.filter(e=>e.type==="goal").length??0;
  const goalsCount=Math.max(currentHomeScore+currentAwayScore,timelineGoals);
  const subsCount=timeline?.filter(e=>e.type==="substitution").length??0;
  const varCount=timeline?.filter(e=>e.type==="var").length??0;
  const redCount=timeline?.filter(e=>e.type==="red-card").length??0;
  const halfRef=minute<=45?0:1;
  const addedMinutesEstimate=Math.min(12,Math.max(1,Math.round(1+goalsCount*0.5+subsCount*0.35+varCount*1.5+redCount*1.0+(halfRef?1:0))));
  if(minute>=75&&minute<90&&addedMinutesEstimate>=6)liveFactors.push(`Descontos estimados (+${addedMinutesEstimate}')`);

  // #26 Momentum detector (corners + shots on target/total + recent 10-15 min delta)
  const shotsAll=shotsOnTargetPair??totalShotsPair;
  let momentumNote:string|null=null;
  let recentMomentum:LiveRecentMomentum|null=null;
  if(previousTelemetry&&minute-previousTelemetry.minute>=5&&minute-previousTelemetry.minute<=25){
    const winMin=minute-previousTelemetry.minute;
    const prevShots=shotsOnTargetPair&&previousTelemetry.shotsOnTarget
      ?previousTelemetry.shotsOnTarget
      :totalShotsPair&&previousTelemetry.totalShots
        ?previousTelemetry.totalShots
        :null;
    const curShots=shotsOnTargetPair&&previousTelemetry.shotsOnTarget
      ?shotsOnTargetPair
      :totalShotsPair&&previousTelemetry.totalShots
        ?totalShotsPair
        :null;
    const dHS=curShots&&prevShots?Math.max(0,curShots.home-prevShots.home):0;
    const dAS=curShots&&prevShots?Math.max(0,curShots.away-prevShots.away):0;
    const dHC=corners&&previousTelemetry.corners?Math.max(0,corners.home-previousTelemetry.corners.home):0;
    const dAC=corners&&previousTelemetry.corners?Math.max(0,corners.away-previousTelemetry.corners.away):0;
    const dHXg=observed&&previousTelemetry.liveXg?Number(Math.max(0,observed.home-previousTelemetry.liveXg.home).toFixed(2)):null;
    const dAXg=observed&&previousTelemetry.liveXg?Number(Math.max(0,observed.away-previousTelemetry.liveXg.away).toFixed(2)):null;

    const hThreat=dHXg!==null?dHXg:dHS*(shotsOnTargetPair&&previousTelemetry.shotsOnTarget?0.3:0.11)+dHC*0.07;
    const aThreat=dAXg!==null?dAXg:dAS*(shotsOnTargetPair&&previousTelemetry.shotsOnTarget?0.3:0.11)+dAC*0.07;
    const scaled15=((hThreat+aThreat)/Math.max(1,winMin))*15;
    const expected15=Math.max(0.25,(match.homeXg+match.awayXg)*(15/90));
    const dominantSide:LiveRecentMomentum["dominantSide"]=
      hThreat-aThreat>=0.24?"home":aThreat-hThreat>=0.24?"away":"balanced";
    const paceShift:LiveRecentMomentum["paceShift"]=
      scaled15>=expected15*1.32?"acelerou":scaled15<=expected15*0.58?"travou":"estável";

    const dirLabel=dominantSide==="home"
      ?`Domínio recente ${match.home}`
      :dominantSide==="away"
        ?`Domínio recente ${match.away}`
        :"Equilíbrio recente";
    const summary=`Últimos ${winMin}': ${dirLabel} (${dHXg!==null?`ΔxG ${dHXg.toFixed(2)}–${dAXg!.toFixed(2)}`:`rem. ${dHS}–${dAS}`}${corners?` · cantos ${dHC}–${dAC}`:""}) · ritmo ${paceShift}`;
    recentMomentum={
      windowMinutes:winMin,
      deltaHomeShots:dHS,
      deltaAwayShots:dAS,
      deltaHomeCorners:dHC,
      deltaAwayCorners:dAC,
      deltaHomeXg:dHXg,
      deltaAwayXg:dAXg,
      dominantSide,
      paceShift,
      summary,
    };
    momentumNote=summary;
    if(dominantSide!=="balanced"||paceShift!=="estável"){
      liveFactors.push(summary);
    }
  }
  if(!momentumNote&&(corners||shotsAll)){
    const hMom=(corners?.home??0)*0.6+(shotsAll?.home??0);
    const aMom=(corners?.away??0)*0.6+(shotsAll?.away??0);
    if(hMom-aMom>=3)momentumNote=`Pressão casa (${shotsAll?`remates ${shotsAll.home}-${shotsAll.away}`:""}${corners?` · cantos ${corners.home}-${corners.away}`:""})`.trim();
    else if(aMom-hMom>=3)momentumNote=`Pressão fora (${shotsAll?`remates ${shotsAll.home}-${shotsAll.away}`:""}${corners?` · cantos ${corners.home}-${corners.away}`:""})`.trim();
  }

  // #27 VAR / disallowed freeze alert (active VAR event within last 3 minutes)
  const varFreezeAlert=Boolean(timeline?.some(e=>{const em=evMinute(e);return e.type==="var"&&em!==null&&minute-em>=-1&&minute-em<=3;}));
  if(varFreezeAlert)liveFactors.push("Congelamento VAR ativo");

  // #30 Reconcile scoreboard vs timeline goals
  const tlGoals=timeline?timeline.filter(e=>e.type==="goal").length:0;
  const scoreReconciled=tlGoals===0||tlGoals===(currentHomeScore+currentAwayScore);
  if(!scoreReconciled)liveFactors.push("Marcador vs timeline em sincronização");

  const baselineRemainingHomeXg=Math.max(0,match.homeXg*remaining);
  const baselineRemainingAwayXg=Math.max(0,match.awayXg*remaining);
  const {home:remainingHomeXg,away:remainingAwayXg}=remainingGoals({
    prior:{home:match.homeXg,away:match.awayXg},
    priorSource:match.priorSource??"model",
    minute:playedAt,
    score:{home:currentHomeScore,away:currentAwayScore},
    evidence:{reds:{home:homeReds,away:awayReds},xg:observed,shotsOnTarget:shotsOnTargetPair},
  });
  const createdSoFar=observed?observed.home+observed.away:shotsOnTargetPair?(shotsOnTargetPair.home+shotsOnTargetPair.away)*0.3:null;
  const attackPace=createdSoFar===null?null:Number(((createdSoFar+1)/((match.homeXg+match.awayXg)*(1-remaining)+1)).toFixed(2));
  const future=scoreMatrix(remainingHomeXg,remainingAwayXg,-0.1,10);
  const baselineFuture=scoreMatrix(baselineRemainingHomeXg,baselineRemainingAwayXg,-0.1,10);
  const finalMatrix=Array.from({length:currentHomeScore+11},()=>Array.from({length:currentAwayScore+11},()=>0));
  const baselineFinalMatrix=Array.from({length:currentHomeScore+11},()=>Array.from({length:currentAwayScore+11},()=>0));
  let over05Remaining=0,over15Remaining=0,over25Remaining=0,bttsRemaining=0;
  let homeGoalRemaining=0,awayGoalRemaining=0,homeRestWin=0,drawRest=0,awayRestWin=0;
  future.forEach((row,homeGoals)=>row.forEach((probability,awayGoals)=>{
    finalMatrix[currentHomeScore+homeGoals][currentAwayScore+awayGoals]+=probability;
    if(homeGoals+awayGoals>=1)over05Remaining+=probability;
    if(homeGoals+awayGoals>=2)over15Remaining+=probability;
    if(homeGoals+awayGoals>=3)over25Remaining+=probability;
    if(homeGoals>=1&&awayGoals>=1)bttsRemaining+=probability;
    if(homeGoals>=1)homeGoalRemaining+=probability;
    if(awayGoals>=1)awayGoalRemaining+=probability;
    if(homeGoals>awayGoals)homeRestWin+=probability;
    else if(homeGoals===awayGoals)drawRest+=probability;
    else awayRestWin+=probability;
  }));
  baselineFuture.forEach((row,homeGoals)=>row.forEach((probability,awayGoals)=>{
    baselineFinalMatrix[currentHomeScore+homeGoals][currentAwayScore+awayGoals]+=probability;
  }));
  liftDraw(finalMatrix,currentHomeScore-currentAwayScore);
  liftDraw(baselineFinalMatrix,currentHomeScore-currentAwayScore);
  const result=summarize(finalMatrix),markets=calculateMarketProbabilities(finalMatrix);
  const baselineMarkets=calculateMarketProbabilities(baselineFinalMatrix);
  const baselineByName=new Map(baselineMarkets.map(m=>[m.name,m.probability]));

  // Select genuinely open, informative bestMarket instead of trivial/already-won lines like "Over 0,5" or "Under 4,5"
  const openCandidates=markets.filter(m=>{
    if(isFullTimeMarketSettled(m.name,currentHomeScore,currentAwayScore))return false;
    if(m.probability<=0.02||m.probability>=0.98)return false;
    // Exclude trivial low-line/high-line safety nets unless game state truly makes them tight
    if((m.name==="Over 0,5"||m.name==="Under 0,5")&&(minute<55||m.probability>0.84))return false;
    if(m.name==="Under 4,5"&&currentHomeScore+currentAwayScore<=2)return false;
    if(m.name==="Over 4,5"&&currentHomeScore+currentAwayScore<=2&&m.probability<0.45)return false;
    return true;
  });
  const candidatePool=openCandidates.length>0?openCandidates:markets.filter(m=>!isFullTimeMarketSettled(m.name,currentHomeScore,currentAwayScore));
  const bestMarket=candidatePool
    .map(m=>{
      const p=m.probability;
      const baseP=baselineByName.get(m.name)??p;
      const shift=p-baseP;
      // Sweet spot around 55%-80% (fair odds 1.25-1.82): informative without trivial 95% padding or 20% longshots
      const sweetSpotScore=p<0.40?p*35:p<=0.82?24+(p-0.40)*32:Math.max(10,37.4-(p-0.82)*90);
      const isGenericLowLine=m.name==="Over 0,5"||m.name==="Under 4,5"||m.name==="Casa +1 (incl. empate)"||m.name==="Fora +1 (incl. empate)";
      const specificityBonus=isGenericLowLine?-12:m.group==="Resultado"||m.group==="Total de golos"||m.group==="Ambas marcam"?4:1;
      const score=sweetSpotScore+Math.max(-6,shift*60)+specificityBonus;
      return {m,score};
    })
    .sort((a,b)=>b.score-a.score||b.m.probability-a.m.probability)[0]?.m??null;

  // #28 Instant next-goal fair odds via competing exponential Poisson hazards
  const totalRemXg=remainingHomeXg+remainingAwayXg;
  const pNone=Math.exp(-totalRemXg);
  const pAny=1-pNone;
  const nextHome=totalRemXg>1e-6?pAny*(remainingHomeXg/totalRemXg):0;
  const nextAway=totalRemXg>1e-6?pAny*(remainingAwayXg/totalRemXg):0;
  const nextGoal={
    home:Number(nextHome.toFixed(4)),
    drawNone:Number(pNone.toFixed(4)),
    away:Number(nextAway.toFixed(4)),
    fairHomeOdds:nextHome>0.01?Number((1/nextHome).toFixed(2)):null,
    fairAwayOdds:nextAway>0.01?Number((1/nextAway).toFixed(2)):null,
  };

  const hasLineups=Boolean(lineups?.home?.starters.length||lineups?.away?.starters.length);
  const hasTimeline=Boolean(timeline&&timeline.length>0);
  let trustScore=0;
  trustScore+=observed?30:shotsOnTargetPair?21:totalShotsPair||corners||possession?12:5;
  trustScore+=match.modelSource==="historical-strength"?(match.historicalMatches>=30?25:16):7;
  trustScore+=minute>=30?20:minute>=15?13:6;
  trustScore+=hasLineups?12:0;
  trustScore+=hasTimeline?8:0;
  trustScore+=scoreReconciled&&!varFreezeAlert?5:0;
  if(!scoreReconciled)trustScore-=24;
  if(varFreezeAlert)trustScore-=20;
  const liveTrustScore=Math.max(0,Math.min(100,trustScore));
  const liveTrustGrade:LiveForecast["liveTrustGrade"]=
    liveTrustScore>=72?"Elevada":liveTrustScore>=48?"Moderada":"Baixa";
  const volatilityLevel:LiveForecast["volatilityLevel"]=
    varFreezeAlert?"Pausa VAR"
    :!scoreReconciled?"Em dessincronização"
    :minute<15?"Elevada"
    :observed||shotsOnTargetPair?"Controlada"
    :"Moderada";

  const clampProb=(v:number)=>Number(Math.max(0,Math.min(1,v)).toFixed(4));

  return {
    minute,
    score:{home:currentHomeScore,away:currentAwayScore},
    projectedFinal:{home:currentHomeScore+remainingHomeXg,away:currentAwayScore+remainingAwayXg},
    probabilities:{home:result.home,draw:result.draw,away:result.away},
    markets,
    bestMarket,
    remainingXg:{home:remainingHomeXg,away:remainingAwayXg},
    baselineRemainingXg:{home:baselineRemainingHomeXg,away:baselineRemainingAwayXg},
    liveXgUsed:Boolean(observed),
    liveFactors,
    addedMinutesEstimate,
    varFreezeAlert,
    momentumNote,
    recentMomentum,
    nextGoal,
    scoreReconciled,
    secondYellowRisk:{home:homeBookedActive,away:awayBookedActive},
    isHalfTime,
    remainingCurveFraction:Number(remaining.toFixed(4)),
    attackPace,
    remainingMarkets:{
      over05Remaining:clampProb(over05Remaining),
      over15Remaining:clampProb(over15Remaining),
      over25Remaining:clampProb(over25Remaining),
      under05Remaining:clampProb(1-over05Remaining),
      under15Remaining:clampProb(1-over15Remaining),
      under25Remaining:clampProb(1-over25Remaining),
      bttsRemaining:clampProb(bttsRemaining),
      homeGoalRemaining:clampProb(homeGoalRemaining),
      awayGoalRemaining:clampProb(awayGoalRemaining),
      homeRestWin:clampProb(homeRestWin),
      drawRest:clampProb(drawRest),
      awayRestWin:clampProb(awayRestWin),
    },
    telemetrySummary:{
      hasLiveXg:Boolean(observed),
      hasShotsOnTarget:Boolean(shotsOnTargetPair),
      hasTotalShots:Boolean(totalShotsPair),
      hasCorners:Boolean(corners),
      hasYellowCards:Boolean(liveStatPair(statistics,/yellow cards?|cart[ãõo]+e?s? amarelo/i)),
      hasRedCards:Boolean(redStats),
      hasFouls:Boolean(liveStatPair(statistics,/fouls?|faltas/i)),
      hasPossession:Boolean(possession),
      hasLineups,
      hasTimeline,
      liveXg:observed,
      shotsOnTarget:shotsOnTargetPair,
      totalShots:totalShotsPair,
      corners,
      yellowCards:liveStatPair(statistics,/yellow cards?|cart[ãõo]+e?s? amarelo/i),
      redCards:redStats,
      fouls:liveStatPair(statistics,/fouls?|faltas/i),
      possession,
    },
    liveTrustScore,
    liveTrustGrade,
    volatilityLevel,
  };
}

export type ExpectedGoalsEstimate = {homeXg:number;awayXg:number;homeStrength:number;awayStrength:number;homeShare:number};
function formStrength(form:string):number {
  const valid=form.toUpperCase().replace(/[^WDL]/g,"");
  const points=formPoints(valid);
  if(points===null)return 1;
  // Shrink pure W/D/L streak signal conservatively since ESPN form lacks goal/opponent strength
  const reliability=(valid.length/(valid.length+8))*0.34;
  return Math.min(1.26,Math.max(.74,1+((points-1.5)/1.5)*reliability));
}
/** Estimate relative scoring intensity from recent W/D/L form and an explicit home advantage.
 * This is not an attack/defence rating: ESPN form contains no goals-for/goals-against data.
 */
export function estimateExpectedGoals(formHome:string,formAway:string,totalXg=2.55,homeAdvantage=1.12):ExpectedGoalsEstimate {
  if(!Number.isFinite(totalXg)||totalXg<=0||totalXg>10)throw new RangeError("Total xG deve estar entre 0 e 10.");
  if(!Number.isFinite(homeAdvantage)||homeAdvantage<=0||homeAdvantage>3)throw new RangeError("Vantagem caseira inválida.");
  const homeStrength=formStrength(formHome),awayStrength=formStrength(formAway);
  const relativeStrength=(homeStrength/awayStrength)*homeAdvantage;
  const rawShare=relativeStrength/(1+relativeStrength);
  const homeShare=Math.min(.66,Math.max(.34,rawShare));
  return {homeXg:+(totalXg*homeShare).toFixed(3),awayXg:+(totalXg*(1-homeShare)).toFixed(3),homeStrength,awayStrength,homeShare};
}
function modelFor(formHome:string,formAway:string,leagueId?:string){
  const prior=getLeaguePrior(leagueId);
  const estimate=estimateExpectedGoals(formHome,formAway,prior.totalXg,prior.homeAdvantage);
  const homeXg=estimate.homeXg,awayXg=estimate.awayXg;
  const matrix=scoreMatrix(homeXg,awayXg,prior.rho),result=summarize(matrix);
  return {homeXg,awayXg,markets:calculateMarketProbabilities(matrix),modelRaw:{home:result.home,draw:result.draw,away:result.away},model:{...result}};
}
export function shinDeVigTriple(iH:number,iD:number,iA:number):[number,number,number] {
  const S=iH+iD+iA;
  const invs=[iH,iD,iA];
  if(S<=1.0001)return [iH/S,iD/S,iA/S];
  const shinForZ=(z:number)=>invs.map(b=>{
    const rad=Math.max(0,z*z+4*(1-z)*((b*b)/S));
    return Math.max(1e-6,(Math.sqrt(rad)-z)/(2*(1-z)));
  });
  let lo=0,hi=0.35;
  for(let iter=0;iter<32;iter++){
    const mid=(lo+hi)*0.5;
    const sum=shinForZ(mid).reduce((s,v)=>s+v,0);
    if(sum>1)lo=mid; else hi=mid;
  }
  const probs=shinForZ((lo+hi)*0.5);
  const tot=probs.reduce((s,v)=>s+v,0)||1;
  return [probs[0]/tot,probs[1]/tot,probs[2]/tot];
}
/**
 * Combines independent model probabilities with Shin vig-free market implied probabilities
 * using a logarithmic opinion pool. The default weight is the one with the lowest out-of-sample log loss.
 * Strictly read-only: never alters `modelRaw`, `model`, or `markets` so `+EV` edge detection remains pure.
 */
/** Correção de resultados baixos quando os golos vêm das odds; a calibração dos mercados foi medida com este valor. */
export const MARKET_RHO = -0.06;

export function computeMarketConsensus(
  match: Pick<MatchView, "home" | "away" | "modelRaw" | "odds" | "modelSource" | "historicalMatches"> & { phase?: Phase },
  modelWeight: number = MARKET_FORECAST_MODEL_WEIGHT
): MatchConsensus | null {
  if (match.phase && match.phase !== "pre") return null;
  const odds = match.odds;
  if (!odds || ![odds.home, odds.draw, odds.away].every(p => Number.isFinite(p) && p > 1)) return null;
  const rawModel = [match.modelRaw.home, match.modelRaw.draw, match.modelRaw.away];
  const modelSum = rawModel.reduce((s, v) => s + v, 0);
  if (rawModel.some(v => !Number.isFinite(v) || v < 0) || modelSum <= 0) return null;
  const mH = rawModel[0] / modelSum;
  const mD = rawModel[1] / modelSum;
  const mA = rawModel[2] / modelSum;

  const iH = 1 / odds.home;
  const iD = 1 / odds.draw;
  const iA = 1 / odds.away;
  const overround = iH + iD + iA;
  if (!Number.isFinite(overround) || overround < 1 || overround > 1.18) return null;
  const [fH, fD, fA] = shinDeVigTriple(iH, iD, iA);

  const tvd = 0.5 * (Math.abs(mH - fH) + Math.abs(mD - fD) + Math.abs(mA - fA));
  // Any weight given to the team model made the forecast worse out of sample (docs/AGENT_ARCHITECTURE.md).
  const pool = [[mH, fH], [mD, fD], [mA, fA]].map(
    ([model, market]) => Math.pow(Math.max(1e-6, model), modelWeight) * Math.pow(Math.max(1e-6, market), 1 - modelWeight)
  );
  const poolTotal = pool.reduce((s, v) => s + v, 0);
  if (!Number.isFinite(poolTotal) || poolTotal <= 0) return null;
  const [home, draw, away] = pool.map((v) => v / poolTotal);

  const marketAgreement = Number(Math.max(0, Math.min(1, 1 - tvd)).toFixed(4));

  const pickMax = (h: number, d: number, a: number): "1" | "X" | "2" =>
    h >= d && h >= a ? "1" : d >= a ? "X" : "2";
  const modelFav = pickMax(mH, mD, mA);
  const marketFav = pickMax(fH, fD, fA);
  const topOutcome = pickMax(home, draw, away);
  const topProbability = topOutcome === "1" ? home : topOutcome === "X" ? draw : away;
  const topSelection = topOutcome === "1" ? match.home : topOutcome === "X" ? "Empate" : match.away;
  const sameFavorite = modelFav === marketFav;
  const highConfluence = match.modelSource === "historical-strength"
    && match.historicalMatches >= 30
    && sameFavorite
    && marketAgreement >= 0.8
    && topProbability >= 0.52;

  return {
    home,
    draw,
    away,
    fairMarket: { home: fH, draw: fD, away: fA },
    overround: Number(overround.toFixed(4)),
    modelWeight,
    marketAgreement,
    topOutcome,
    topSelection,
    topProbability,
    sameFavorite,
    highConfluence
  };
}

export type MarketTotal = { line: number; over: number; under: number };

/** The 1X2 forecast the app publishes: market price without margin, or the team model when there are no odds. */
export function forecastProbabilities(
  match: Pick<MatchView, "modelRaw" | "consensus" | "phase">
): { home: number; draw: number; away: number } {
  const c = match.phase === "pre" ? match.consensus : null;
  return c ? { home: c.home, draw: c.draw, away: c.away } : { ...match.modelRaw };
}

function bisect(low: number, high: number, tooLow: (value: number) => boolean): number {
  let lo = low, hi = high;
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (tooLow(mid)) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Share of the stake settled as won for "over", ignoring pushes. Quarter lines split in two. */
function overShare(total: number, line: number): number {
  const halves = Number.isInteger(line * 2) ? [line] : [line - 0.25, line + 0.25];
  const share = halves.map((half) => {
    let under = 0, push = 0;
    for (let k = 0; k <= half; k++) {
      if (k === half) push = poisson(k, total); else under += poisson(k, total);
    }
    return (1 - under - push) / (1 - push);
  });
  return share.reduce((s, v) => s + v, 0) / share.length;
}

/** Expected total goals implied by the over/under price without margin. */
export function impliedTotalGoals(total: MarketTotal | null | undefined): number | null {
  if (!total || !(total.line >= 0.5 && total.line <= 7.5) || !Number.isInteger(total.line * 4)) return null;
  if (!(total.over > 1) || !(total.under > 1)) return null;
  const over = 1 / total.over, under = 1 / total.under;
  if (over + under < 1 || over + under > 1.18) return null;
  const target = over / (over + under);
  return bisect(0.6, 7, (goals) => overShare(goals, total.line) < target);
}

/** Peso da odd do empate no total de golos, escolhido em jogos até junho de 2023 e confirmado nos seguintes. */
const DRAW_WEIGHT = 0.8;
const drawTotals = new Map<string, number>();
/**
 * Golos esperados que a odd do empate dá a entender: quanto mais provável o empate, menos golos. Serve quando a casa não
 * publica a odd de golos. Ver "Total de golos pela odd do empate" em docs/AGENT_ARCHITECTURE.md.
 */
export function totalFromDraw(fair: { home: number; draw: number; away: number }): number {
  const target = fair.home - fair.away, id = `${fair.draw.toFixed(3)}|${Math.abs(target).toFixed(3)}`, known = drawTotals.get(id);
  if (known !== undefined) return known;
  const lead = Math.abs(target);
  const total = bisect(1, 5.5, (goals) => {
    const gap = bisect(0, goals - 0.2, (value) => { const fit = summarize(scoreMatrix((goals + value) / 2, (goals - value) / 2, MARKET_RHO)); return fit.home - fit.away < lead; });
    return summarize(scoreMatrix((goals + gap) / 2, (goals - gap) / 2, MARKET_RHO)).draw > fair.draw;
  });
  if (drawTotals.size > 2000) drawTotals.clear();
  drawTotals.set(id, total);
  return total;
}

/**
 * Ties the goal model to the price: the total comes from the over/under odds (or the team model when missing)
 * and is split between the teams so that the 1X2 matches the market. Every goals market then derives from the
 * same distribution. `modelRaw` stays independent for audit.
 */
export function anchorMatchToMarket(match: MatchView): MatchView {
  if (match.phase === "in") {
    if (!match.preMatch?.odds) return { ...match, consensus: null, priorSource: "model" };
    const before = anchorMatchToMarket({ ...match, phase: "pre", odds: match.preMatch.odds, marketTotal: match.preMatch.total });
    return before.consensus
      ? { ...match, consensus: null, homeXg: before.homeXg, awayXg: before.awayXg, model: before.model, markets: before.markets, priorSource: "odds" }
      : { ...match, consensus: null, priorSource: "model" };
  }
  const consensus = computeMarketConsensus(match);
  if (!consensus) return { ...match, consensus };
  const own = match.golosModelo ?? match.homeXg + match.awayXg, priced = impliedTotalGoals(match.marketTotal);
  const total = Math.min(6.5, Math.max(0.8, priced ?? own + DRAW_WEIGHT * (totalFromDraw(consensus) - own)));
  const target = consensus.home - consensus.away;
  const split = (gap: number) => scoreMatrix((total + gap) / 2, (total - gap) / 2, MARKET_RHO);
  const limit = total - 0.2;
  const gap = bisect(-limit, limit, (value) => {
    const fit = summarize(split(value));
    return fit.home - fit.away < target;
  });
  const fitted = split(gap);
  const fit = summarize(fitted);
  const matrix = fitted.map((row, h) => row.map((p, a) =>
    p * (h > a ? consensus.home / fit.home : h === a ? consensus.draw / fit.draw : consensus.away / fit.away)));
  return {
    ...match,
    ...(priced === null ? { golosModelo: own } : {}),
    consensus,
    homeXg: Number(((total + gap) / 2).toFixed(3)),
    awayXg: Number(((total - gap) / 2).toFixed(3)),
    model: summarize(matrix),
    markets: calculateMarketProbabilities(matrix),
  };
}

/**
 * Junta as odds dos jogos anteriores e depois o conselho de especialistas, cada um só onde o teste o aprovou.
 * Com odds do próprio jogo as anteriores ficam de fora: são o preço que manda, e o modelo serve para o comparar.
 */
const heard = (match: MatchView, solid: boolean, xg: [number, number]): [number, number] => {
  if (!solid) return xg;
  const priced = match.phase === "in" ? match.preMatch?.odds : match.odds;
  const base = match.mercado && !priced ? blendMarket(xg[0], xg[1], match.mercado) : xg;
  return match.council?.ativa ? applyCouncil(base[0], base[1], match.council) : base;
};

export function applyHistoricalStrengthToMatch(match: MatchView, records: HistoricalMatchResult[]): MatchView {
  if (match.season && (match.phase === "pre" || match.phase === "in")) {
    const { xg, base: [league, home, away] } = match.season;
    const solid = league >= 8 && home >= 3 && away >= 3;
    const [homeXg, awayXg] = withAbsences(heard(match, solid, stretchTotal(...xg)), match.baixas).map((value) => Number(value.toFixed(3)));
    const matrix = scoreMatrix(homeXg, awayXg, SHOT_STRENGTH_RHO), result = summarize(matrix);
    return anchorMatchToMarket({
      ...match, golosModelo: undefined, homeXg, awayXg, model: { ...result }, modelRaw: { home: result.home, draw: result.draw, away: result.away }, markets: calculateMarketProbabilities(matrix),
      modelSource: solid ? "historical-strength" : "recent-form",
      historicalMatches: league, historicalHomeMatches: home, historicalAwayMatches: away,
    });
  }
  if ((match.phase !== "pre" && match.phase !== "in") || !Array.isArray(records) || (records.length === 0 && !match.clubElo)) {
    return anchorMatchToMarket({ ...match, modelSource: "recent-form", historicalMatches: 0, historicalHomeMatches: 0, historicalAwayMatches: 0 });
  }
  const estimate = estimateShotStrength(
    records,
    { leagueId: match.leagueId, kickoff: match.kickoff, home: match.home, away: match.away }
  );
  const elo = match.clubElo;
  const eligible = estimate.eligible && estimate.homeXg !== null && estimate.awayXg !== null;
  // Nas taças o Elo chega sozinho; num campeonato sem histórico não melhorou a estimativa pela forma.
  const xg = eligible
    ? elo ? blendClubElo(match.leagueId, estimate.homeXg!, estimate.awayXg!, elo) : [estimate.homeXg!, estimate.awayXg!]
    : elo && isClubCup(match.leagueId) ? clubEloXg(elo) : null;
  if (!xg) {
    return anchorMatchToMarket({ ...match, modelSource: "recent-form", historicalMatches: estimate.leagueMatches, historicalHomeMatches: estimate.homeMatches, historicalAwayMatches: estimate.awayMatches });
  }
  const [homeGames, awayGames] = eligible ? [estimate.homeMatches, estimate.awayMatches] : elo!.games;
  const solid = eligible || Math.min(homeGames, awayGames) >= MIN_ELO_GAMES;
  const [homeXg, awayXg] = withAbsences(heard(match, solid, eligible ? stretchTotal(xg[0], xg[1]) : [xg[0], xg[1]]), match.baixas).map((value) => Number(value.toFixed(3)));
  const matrix = scoreMatrix(homeXg, awayXg, SHOT_STRENGTH_RHO);
  const result = summarize(matrix);
  return anchorMatchToMarket({
    ...match, golosModelo: undefined,
    homeXg,
    awayXg,
    modelRaw: { home: result.home, draw: result.draw, away: result.away },
    model: { ...result },
    markets: calculateMarketProbabilities(matrix),
    modelSource: solid ? "historical-strength" : "recent-form",
    historicalMatches: eligible ? estimate.leagueMatches : homeGames + awayGames,
    historicalHomeMatches: homeGames,
    historicalAwayMatches: awayGames
  });
}

/** Extracts finished matches with verified integer scores so board loads automatically enrich historical strength ratings. */
export function collectCompletedMatchesForLedger(matches: MatchView[]): Array<HistoricalMatchResult & { source: string }> {
  const rows: Array<HistoricalMatchResult & { source: string }> = [];
  for (const m of matches) {
    if (m.phase !== "post" || !m.leagueId || !m.home || !m.away) continue;
    if (!Number.isFinite(Date.parse(m.kickoff))) continue;
    if (m.homeScore === null || m.awayScore === null) continue;
    if (!Number.isInteger(m.homeScore) || !Number.isInteger(m.awayScore)) continue;
    if (m.homeScore < 0 || m.awayScore < 0 || m.homeScore > 30 || m.awayScore > 30) continue;
    rows.push({
      leagueId: m.leagueId,
      kickoff: m.kickoff,
      home: m.home,
      away: m.away,
      homeGoals: m.homeScore,
      awayGoals: m.awayScore,
      source: "ESPN public scoreboard"
    });
  }
  return rows;
}

/** Matches ESPN closed without a result: a 0-0 stored for them must leave the history. */
export function removeUnplayedResults<T extends HistoricalMatchResult>(results: T[], matches: MatchView[]): T[] {
  const key = (r: { leagueId: string; kickoff: string; home: string; away: string }) => `${r.leagueId}|${Date.parse(r.kickoff)}|${r.home.toLowerCase()}|${r.away.toLowerCase()}`;
  const unplayed = new Set(matches.filter((m) => m.phase === "post" && m.homeScore === null).map(key));
  return unplayed.size ? results.filter((r) => !(r.homeGoals === 0 && r.awayGoals === 0 && unplayed.has(key(r)))) : results;
}

function readHistoricalForecastResults(): ReturnType<typeof loadHistoricalResults> {
  try {
    return typeof window === "undefined" ? [] : loadHistoricalResults(window.localStorage);
  } catch {
    return [];
  }
}

function americanToDecimal(raw:string|undefined):number|null{
  if(!raw)return null;const n=Number(raw.replace("+",""));if(!Number.isFinite(n)||n===0)return null;
  return n>0?1+n/100:1+100/Math.abs(n);
}
export function readOdds(odds:AmericanOdds|undefined):MarketOdds{
  const ml=odds?.moneyline;if(!ml)return null;
  // Opening prices can be stale; only a complete set of closing prices is eligible for value checks.
  const pick=(v:AmericanSide|undefined)=>americanToDecimal(v?.close?.odds);
  const home=pick(ml.home),draw=pick(ml.draw),away=pick(ml.away);
  return home&&draw&&away?{home,draw,away}:null;
}
export function readTotal(total:EspnTotal|undefined,fallbackLine?:number):MarketTotal|null{
  const over=americanToDecimal(total?.over?.close?.odds),under=americanToDecimal(total?.under?.close?.odds);
  const line=Number(String(total?.over?.close?.line??fallbackLine??"").replace(/[^0-9.]/g,""));
  return over&&under&&line>0?{line,over,under}:null;
}
/** Prices seen before kickoff in this session, so a match that starts keeps its starting point. */
const lastPreMatchPrices=new Map<string,NonNullable<MatchView["preMatch"]>>();
function pricesOf(kind:"open"|"current",odds:AmericanOdds|undefined):MarketOdds{
  const side=(v:AmericanSide|undefined)=>americanToDecimal(v?.[kind]?.odds);
  const ml=odds?.moneyline,home=side(ml?.home),draw=side(ml?.draw),away=side(ml?.away);
  return home&&draw&&away?{home,draw,away}:null;
}
/** Once a match starts ESPN freezes "close" at kickoff and moves the live price to "current". */
export function liveOdds(odds:AmericanOdds|undefined):MarketOdds{return pricesOf("current",odds);}
export function liveTotal(total:EspnTotal|undefined):MarketTotal|null{
  const over=total?.over?.current,under=total?.under?.current;
  return over&&under?readTotal({over:{close:over},under:{close:under}}):null;
}
export function preMatchPrices(id:string,phase:Phase,odds:NonNullable<NonNullable<EspnEvent["competitions"]>[number]["odds"]>[number]|undefined):MatchView["preMatch"]{
  if(phase==="pre"){
    const now=readOdds(odds);
    if(now)lastPreMatchPrices.set(id,{odds:now,total:readTotal(odds?.total,odds?.overUnder)});
    return null;
  }
  if(phase!=="in")return null;
  const seen=lastPreMatchPrices.get(id);
  if(seen)return seen;
  const closing=liveOdds(odds)?readOdds(odds):null;
  if(closing)return {odds:closing,total:readTotal(odds?.total)};
  const opening=pricesOf("open",odds),over=odds?.total?.over?.open,under=odds?.total?.under?.open;
  return opening?{odds:opening,total:over&&under?readTotal({over:{close:over},under:{close:under}},odds?.overUnder):null}:null;
}
function teamIdentity(team:{id?:string;logo?:string}|undefined):TeamIdentity|null{
  if(!team?.id||!/^\d+$/.test(team.id))return null;
  return {id:team.id,logo:typeof team.logo==="string"&&/^https:\/\/[a-z0-9.-]*espncdn\.com\//i.test(team.logo)?team.logo:null};
}
/** ESPN files postponed, cancelled and abandoned matches under "post" with 0-0. They have no result. */
export function unplayedLabel(status:EspnStatusType|undefined):string|null{
  if(!status)return null;
  const text=`${status.name??""} ${status.detail??""}`;
  if(/postpon/i.test(text))return "Adiado";
  if(/cancel/i.test(text))return "Cancelado";
  if(status.state==="post"&&/abandon|suspend/i.test(text))return "Interrompido";
  return status.state==="post"&&status.completed===false?"Sem resultado":null;
}
function mapEvent(event:EspnEvent,competition:Competition,history:HistoricalMatchResult[]):MatchView|null{
  const comp=event.competitions?.[0],sides=comp?.competitors??[];
  const home=sides.find(x=>x.homeAway==="home")??sides[0],away=sides.find(x=>x.homeAway==="away")??sides[1];
  if(!home||!away)return null;
  const status=event.status?.type??comp?.status?.type,state=status?.state;
  const phase:Phase=state==="in"?"in":state==="post"?"post":"pre";
  const unplayed=unplayedLabel(status);
  const model=modelFor(home.form??"",away.form??"",competition.id);
  const hs=home.score==null||home.score===""?null:Number(home.score),as=away.score==null||away.score===""?null:Number(away.score);
  const names=[home.team?.displayName??"",away.team?.displayName??""] as const;
  const clubElo=clubEloFor(competition.id,...names,comp?.neutralSite===true);
  const mapped: MatchView = {id:String(event.id??competition.id+"-"+home.team?.abbreviation+"-"+away.team?.abbreviation),
    league:competition.name,leagueId:competition.id,home:home.team?.displayName??"Casa",away:away.team?.displayName??"Fora",
    kickoff:event.date??"",phase:unplayed?"post":phase,detail:unplayed??status?.shortDetail??status?.detail??"",
    homeScore:!unplayed&&Number.isFinite(hs)?hs:null,awayScore:!unplayed&&Number.isFinite(as)?as:null,
    formHome:home.form??"",formAway:away.form??"",...model,odds:phase==="in"?liveOdds(comp?.odds?.[0]):readOdds(comp?.odds?.[0]),book:comp?.odds?.[0]?.provider?.name??null,
    marketTotal:phase==="in"?liveTotal(comp?.odds?.[0]?.total):readTotal(comp?.odds?.[0]?.total,comp?.odds?.[0]?.overUnder),
    modelSource:"recent-form",historicalMatches:0,
    clubElo,council:phase==="post"?null:councilFor(competition.id,...names,event.date??"",clubElo?.gap??null),mercado:phase==="post"?null:marketFor(competition.id,groupOf(competition.id),...names),
    homeTeam:teamIdentity(home.team),awayTeam:teamIdentity(away.team)};
  const reds=[home,away].map(side=>(comp?.details??[]).filter(d=>d.redCard===true&&d.team?.id!==undefined&&String(d.team.id)===String(side.team?.id)).length) as [number,number];
  if(phase!=="pre"&&reds[0]+reds[1])mapped.vermelhos=reds;
  mapped.preMatch=preMatchPrices(mapped.id,phase,comp?.odds?.[0]);
  return applyHistoricalStrengthToMatch(mapped, history);
}
export function footballDateKey(offset:number){const parts=formatter("en-CA",{timeZone:"Europe/Lisbon",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const values=Object.fromEntries(parts.map(p=>[p.type,p.value]));const d=new Date(Date.UTC(Number(values.year),Number(values.month)-1,Number(values.day)+offset));return d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,"0")+String(d.getUTCDate()).padStart(2,"0");}
function dateKey(offset:number){return footballDateKey(offset);}
function isBrowserHttp(){
  return typeof window!=="undefined"&&typeof window.location?.origin==="string"&&/^https?:\/\//i.test(window.location.origin);
}
function snapshotKey(date:string){return BOARD_SNAPSHOT_PREFIX+date;}
function readBoardSnapshot(date:string,history:HistoricalMatchResult[],maxAgeMs=MAX_STALE_SNAPSHOT_MS):{board:Board;ageMs:number}|null{
  const mem=lastGoodByDate.get(date);
  if(mem&&mem.board.matches.length>0&&Date.now()-mem.savedAt<=maxAgeMs){
    const matches=history.length>0?mem.board.matches.map(m=>applyHistoricalStrengthToMatch(m,history)):mem.board.matches;
    return {board:{...mem.board,matches,fromCache:true},ageMs:Date.now()-mem.savedAt};
  }
  if(typeof window==="undefined")return null;
  try{
    const raw=window.localStorage.getItem(snapshotKey(date));
    if(!raw)return null;
    const parsed=JSON.parse(raw) as {savedAt?:number;board?:Board};
    if(!parsed||typeof parsed.savedAt!=="number"||!parsed.board||!Array.isArray(parsed.board.matches)||parsed.board.matches.length===0)return null;
    const ageMs=Date.now()-parsed.savedAt;
    if(!Number.isFinite(ageMs)||ageMs<0||ageMs>maxAgeMs)return null;
    const matches=history.length>0?parsed.board.matches.map(m=>applyHistoricalStrengthToMatch(m,history)):parsed.board.matches;
    const hydrated:Board={...parsed.board,matches,fromCache:true};
    lastGoodByDate.set(date,{savedAt:parsed.savedAt,board:hydrated});
    return {board:hydrated,ageMs};
  }catch{
    return null;
  }
}
/** O último quadro guardado neste aparelho para esse dia, para mostrar logo enquanto a rede responde. */
export function storedBoard(offset:number):Board|null{return readBoardSnapshot(dateKey(offset),readHistoricalForecastResults())?.board??null;}
export function mergeBoardWithFallback(fresh:Board,fallback:Board|null|undefined):Board{
  if(!fallback||!Array.isArray(fallback.matches)||fallback.matches.length===0){
    return fresh;
  }
  if(fresh.feedStatus==="available"&&fresh.failedLeagues.length===0){
    return fresh;
  }
  const failedSet=new Set(fresh.failedLeagues);
  const freshById=new Map(fresh.matches.map(m=>[m.id,m]));
  const preserveAll=fresh.feedStatus==="unavailable"||fresh.matches.length===0;
  const merged=[...fresh.matches];
  for(const prev of fallback.matches){
    if(freshById.has(prev.id))continue;
    if(preserveAll||failedSet.has(prev.league)){
      merged.push(prev);
    }
  }
  merged.sort((a,b)=>{
    const rank=(p:Phase)=>p==="in"?0:p==="pre"?1:2;
    return rank(a.phase)-rank(b.phase)||a.kickoff.localeCompare(b.kickoff);
  });
  return {
    ...fresh,
    matches:merged,
    feedStatus:merged.length>0?"partial":fresh.feedStatus,
    fromCache:fresh.matches.length===0?true:fresh.fromCache,
  };
}
function persistBoardSnapshot(date:string,board:Board){
  if(!board.matches.length)return;
  if(board.feedStatus==="partial"&&board.failedLeagues.length>=40&&board.matches.length<5){
    const prev=lastGoodByDate.get(date);
    if(prev&&prev.board.matches.length>board.matches.length)return;
  }
  const savedAt=Date.now();
  lastGoodByDate.set(date,{savedAt,board});
  if(typeof window==="undefined")return;
  try{
    const targetKey=snapshotKey(date);
    const existingRaw=window.localStorage.getItem(targetKey);
    if(existingRaw&&board.feedStatus==="partial"){
      const existingParsed=JSON.parse(existingRaw) as {board?:Board};
      if(existingParsed?.board?.matches?.length&&existingParsed.board.matches.length>board.matches.length){
        return;
      }
    }
    window.localStorage.setItem(targetKey,JSON.stringify({savedAt,board}));
    const keys:string[]=[];
    for(let i=0;i<window.localStorage.length;i++){
      const k=window.localStorage.key(i);
      if(k&&k.startsWith(BOARD_SNAPSHOT_PREFIX)&&k!==targetKey)keys.push(k);
    }
    if(keys.length>3){
      keys.sort();
      for(const oldKey of keys.slice(0,keys.length-3)){
        window.localStorage.removeItem(oldKey);
      }
    }
  }catch{
    // Ignore quota errors on restricted WebViews
  }
}
/** Quadro feito com jogos de outra fonte, no mesmo formato da ESPN. Fica "parcial": faltam ligas e odds. */
export function boardFromEvents(items:Array<{league:string;event:EspnEvent}>,source:string):Board{
  const matches=items.flatMap(({league,event})=>{
    const competition=COMPETITIONS.find(c=>c.id===league)??OPEN_COMPETITIONS.find(c=>c.id===league),match=competition?mapEvent(event,competition,[]):null;
    return match?[match]:[];
  });
  return {generatedAt:new Date().toISOString(),matches,source,feedStatus:"partial",failedLeagues:["ESPN"],fromCache:false};
}
function rehydrateBoardWithHistory(board:Board,history:HistoricalMatchResult[],fromCacheOverride?:boolean):Board{
  const matches=history.length>0?board.matches.map(m=>applyHistoricalStrengthToMatch(m,history)):board.matches;
  return {
    ...board,
    matches,
    fromCache:fromCacheOverride??board.fromCache,
  };
}
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
async function fetchOne(
  competition:Competition,
  date:string,
  history:HistoricalMatchResult[],
  rateState?:{rateLimitHits:number;aborted:boolean},
  only?:ReadonlySet<string>
):Promise<{matches:MatchView[];ok:boolean;rateLimited?:boolean;unsupported?:boolean}>{
  const skipExp=unsupportedLeagueUntil.get(competition.id);
  if(skipExp&&skipExp>Date.now())return {matches:[],ok:true,unsupported:true};
  if(rateState?.aborted)return {matches:[],ok:false,rateLimited:true};
  const url=`https://site.api.espn.com/apis/site/v2/sports/soccer/${competition.id}/scoreboard?dates=${date}`;
  const attempts=2;
  for(let attempt=0;attempt<attempts;attempt++){
    if(rateState?.aborted)return {matches:[],ok:false,rateLimited:true};
    try{
      const response=await fetch(url,{headers:{accept:"application/json"},signal:timeoutSignal(8500)});
      if(response.status===400||response.status===404){
        unsupportedLeagueUntil.set(competition.id,Date.now()+UNSUPPORTED_TTL_MS);
        return {matches:[],ok:true,unsupported:true};
      }
      if(response.status===403||response.status===429){
        if(rateState){
          rateState.rateLimitHits++;
          if(rateState.rateLimitHits>=3){
            rateState.aborted=true;
            noteEspnBlocked();
          }
        }
        if(response.status===429&&attempt===0&&!(rateState?.aborted)){
          await pause(280);
          continue;
        }
        return {matches:[],ok:false,rateLimited:true};
      }
      if(!response.ok){
        if(response.status>=500&&attempt===0){
          await pause(180);
          continue;
        }
        return {matches:[],ok:false};
      }
      const payload=await response.json() as EspnScoreboard;
      return {matches:(payload.events??[]).filter(e=>!only||only.has(String(e.id))).map(e=>mapEvent(e,competition,history)).filter((m):m is MatchView=>Boolean(m)),ok:true};
    }catch{
      if(attempt===0&&!(rateState?.aborted)){
        await pause(150);
        continue;
      }
      return {matches:[],ok:false};
    }
  }
  return {matches:[],ok:false};
}
let leagueSlugs:{at:number;byId:Map<string,string>}|null=null;
/** O pedido "all" só traz o número do campeonato: a lista da ESPN diz a que código corresponde. */
export async function espnLeagueSlugs():Promise<Map<string,string>>{
  if(leagueSlugs&&Date.now()-leagueSlugs.at<24*60*60_000)return leagueSlugs.byId;
  const response=await fetch("https://site.api.espn.com/apis/site/v2/leagues/dropdown?lang=en&region=us&calendartype=whitelist&limit=500&sport=soccer",{headers:{accept:"application/json"},signal:timeoutSignal(8500)});
  const leagues=response.ok?(await response.json() as {leagues?:Array<{id?:string;slug?:string}>}).leagues??[]:[];
  const byId=new Map(leagues.flatMap(l=>l.id&&l.slug?[[String(l.id),l.slug] as const]:[]));
  if(byId.size)leagueSlugs={at:Date.now(),byId};
  return byId;
}
/** Os campeonatos de MORE_COMPETITIONS. Se falhar, o resto do dia aparece na mesma. */
async function fetchMore(date:string,history:HistoricalMatchResult[]):Promise<MatchView[]>{
  try{
    const [slugs,response]=await Promise.all([espnLeagueSlugs(),
      fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${date}&limit=900`,{headers:{accept:"application/json"},signal:timeoutSignal(12_000)})]);
    if(!response.ok)return [];
    const wanted=new Map(MORE_COMPETITIONS.map(c=>[c.id,c]));
    return ((await response.json() as EspnScoreboard).events??[]).flatMap(event=>{
      const competition=wanted.get(slugs.get(/~l:(\d+)/.exec(event.uid??"")?.[1]??"")??"");
      const match=competition?mapEvent(event,competition,history):null;
      return match?[match]:[];
    });
  }catch{
    return [];
  }
}
/** Jogos de um dia que ainda estão a decorrer, num só pedido. Serve para não os perder depois da meia-noite. */
export async function fetchStillLive(date:string):Promise<MatchView[]>{
  try{
    const [slugs,response]=await Promise.all([espnLeagueSlugs(),
      fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${date}&limit=900`,{headers:{accept:"application/json"},signal:timeoutSignal(12_000)})]);
    if(!response.ok)return [];
    const known=new Map(COMPETITIONS.map(c=>[c.id,c]));
    return ((await response.json() as EspnScoreboard).events??[]).flatMap(event=>{
      if((event.status?.type??event.competitions?.[0]?.status?.type)?.state!=="in")return [];
      const competition=known.get(slugs.get(/~l:(\d+)/.exec(event.uid??"")?.[1]??"")??"");
      const match=competition?mapEvent(event,competition,[]):null;
      return match?[match]:[];
    });
  }catch{
    return [];
  }
}
/** Fetch raw ESPN football board directly for a YYYYMMDD date string (safe for both Node server proxy and unit tests). */
export async function fetchFootballBoardByDateDirect(
  date:string,
  history:HistoricalMatchResult[]=[],
  options?: { leagueIds?: string[]; workers?: number; pauseMs?: number }
):Promise<Board>{
  const targetCompetitions = options?.leagueIds?.length
    ? COMPETITIONS.filter((c) => options.leagueIds!.includes(c.id))
    : MAIN_COMPETITIONS;
  if(isEspnRateLimited()){
    const cached=lastGoodByDate.get(date);
    if(cached&&cached.board.matches.length>0){
      return rehydrateBoardWithHistory({...cached.board,feedStatus:"partial"},history,true);
    }
    return {
      generatedAt:new Date().toISOString(),
      matches:[],
      source:"ESPN public scoreboard · Poisson/Dixon–Coles · histórico por equipa quando elegível",
      feedStatus:"unavailable",
      failedLeagues:targetCompetitions.map(c=>c.name),
      fromCache:false,
    };
  }
  let next=0;
  const results=new Array<Awaited<ReturnType<typeof fetchOne>>>(targetCompetitions.length);
  const rateState={rateLimitHits:0,aborted:false};
  const workerCount=Math.min(options?.workers ?? (options?.leagueIds?.length ? 2 : 4), Math.max(1, targetCompetitions.length));
  const pauseMs = options?.pauseMs ?? (options?.leagueIds?.length ? 45 : 15);
  const worker=async()=>{
    while(next<targetCompetitions.length){
      if(rateState.aborted){
        const i=next++;
        results[i]={matches:[],ok:false,rateLimited:true};
        continue;
      }
      const i=next++;
      results[i]=await fetchOne(targetCompetitions[i],date,history,rateState);
      if(!rateState.aborted&&next<targetCompetitions.length){
        await pause(pauseMs);
      }
    }
  };
  const [more]=await Promise.all([options?.leagueIds?.length?[]:fetchMore(date,history),...Array.from({length:workerCount},worker)]);
  const seen=new Set(results.flatMap(x=>x.matches.map(m=>m.id)));
  const matches=[...results.flatMap(x=>x.matches),...more.filter(m=>!seen.has(m.id))].sort((a,b)=>{
    const rank=(p:Phase)=>p==="in"?0:p==="pre"?1:2;return rank(a.phase)-rank(b.phase)||a.kickoff.localeCompare(b.kickoff);
  });
  const failedLeagues=results.flatMap((x,i)=>x.ok?[]:[targetCompetitions[i].name]);
  const anySupportedSucceeded=results.some(x=>x.ok&&!x.unsupported);
  const feedStatus:Board["feedStatus"]=!anySupportedSucceeded?"unavailable":failedLeagues.length?"partial":matches.length?"available":"empty";
  const rawBoard:Board={
    generatedAt:new Date().toISOString(),
    matches,
    source:"ESPN public scoreboard · Poisson/Dixon–Coles · histórico por equipa quando elegível",
    feedStatus,
    failedLeagues,
    fromCache:false,
  };
  if(failedLeagues.length>0){
    const prev=lastGoodByDate.get(date);
    if(prev&&prev.board.matches.length>0){
      return rehydrateBoardWithHistory(mergeBoardWithFallback(rawBoard,prev.board),history);
    }
  }
  return rawBoard;
}
const LIVE_POLL_MS=20_000;
let lastLivePoll=0;
/** Jogos sem direto na ESPN: o servidor junta-os num só pedido. */
async function refreshOpenLive(current:MatchView[]):Promise<MatchView[]>{
  if(!current.length||!isBrowserHttp()||Date.now()-lastLivePoll<LIVE_POLL_MS)return [];
  lastLivePoll=Date.now();
  try{
    const response=await fetch(`/api/ao-vivo?dia=${dateKey(0)}`,{headers:{accept:"application/json"},signal:timeoutSignal(12_000)});
    if(!response.ok)return [];
    const states=(await response.json() as {jogos?:Record<string,LiveState>}).jogos??{};
    return current.flatMap(match=>{const state=Object.prototype.hasOwnProperty.call(states,match.id)?states[match.id]:null;return state?[applyLive(match,state)]:[];});
  }catch{
    return [];
  }
}
/** Refresh only competitions with matches being played, about to start or waiting for the score, keeping the 10-second poll light. */
export async function refreshLiveMatches(current:MatchView[]):Promise<MatchView[]> {
  const now=Date.now(),followed=current.filter(match=>needsLive(match,now));
  const open=refreshOpenLive(followed.filter(match=>OPEN_LEAGUE_IDS.has(match.leagueId)));
  const liveLeagueIds=[...new Set(followed.map(match=>match.leagueId))];
  if(!liveLeagueIds.length)return [];
  if(isEspnRateLimited())return open;
  const history=readHistoricalForecastResults();
  // De madrugada ainda há jogos do dia anterior a decorrer.
  const night=formatter("en-GB",{timeZone:"Europe/Lisbon",hour:"2-digit",hourCycle:"h23"}).format(new Date(now))<"05";
  const dates=night?[dateKey(0),dateKey(-1)]:[dateKey(0)];
  const rateState={rateLimitHits:0,aborted:false};
  // Só se fazem contas para os jogos que estão a ser seguidos, e não para o campeonato inteiro.
  const ids=new Set(followed.map(match=>match.id));
  const results=await Promise.all(liveLeagueIds.flatMap(id=>{
    const competition=COMPETITIONS.find(item=>item.id===id);
    return competition?dates.map(date=>fetchOne(competition,date,history,rateState,ids)):[];
  }));
  return [...results.flatMap(result=>result.matches),...await open];
}
export async function loadBoard(offset=0,force=false):Promise<Board>{
  const date=dateKey(offset);
  const history=readHistoricalForecastResults();
  const historyFingerprint=history.reduce((hash,row)=>{const value=`${row.id}:${row.homeGoals}:${row.awayGoals}`;for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619)>>>0;return hash;},2166136261).toString(36)+":"+history.length;
  const cacheKey=date+":"+historyFingerprint;
  const hit=cache.get(cacheKey);
  if(!force&&hit&&hit.expires>Date.now())return {...hit.board,fromCache:true};
  if(!force&&isBrowserHttp()){
    const snap=readBoardSnapshot(date,history,90_000);
    if(snap&&snap.board.feedStatus==="available"&&snap.board.failedLeagues.length===0){
      const ttl=snap.board.matches.some(m=>m.phase==="in")?LIVE_TTL:IDLE_TTL;
      cache.set(cacheKey,{expires:Date.now()+Math.max(15_000,ttl-snap.ageMs),board:snap.board});
      return snap.board;
    }
  }
  const pending=inflight.get(cacheKey);if(pending&&!force)return pending;
  const request=(async():Promise<Board>=>{
    const localBackup=readBoardSnapshot(date,history,MAX_STALE_SNAPSHOT_MS)?.board??hit?.board??null;
    let serverStaleBoard:Board|null=null;
    let browserServerUnavailable=false;
    if(isBrowserHttp()){
      try{
        const resp=await fetch(`/api/football-board?date=${encodeURIComponent(date)}${force?"&force=1":""}`,{
          headers:{accept:"application/json"},
          signal:timeoutSignal(32_000),
        });
        if(resp.ok){
          const payload=await resp.json() as Board&{stale?:boolean};
          if(payload&&Array.isArray(payload.matches)){
            const hydrated=rehydrateBoardWithHistory(payload,history);
            const fallback=serverStaleBoard??localBackup;
            const resolved=hydrated.feedStatus==="partial"||hydrated.failedLeagues.length>0
              ?mergeBoardWithFallback(hydrated,fallback)
              :hydrated;
            if(hydrated.feedStatus==="unavailable" && hydrated.matches.length===0) {
              browserServerUnavailable=true;
            }
            if(!payload.stale&&(resolved.matches.length>0||resolved.feedStatus==="empty")){
              if(resolved.matches.length>0)persistBoardSnapshot(date,resolved);
              const ttl=resolved.feedStatus==="partial"?25_000:resolved.matches.some(m=>m.phase==="in")?LIVE_TTL:IDLE_TTL;
              cache.set(cacheKey,{expires:Date.now()+ttl,board:resolved});
              return resolved;
            }
            if(resolved.matches.length>0){
              serverStaleBoard={...resolved,fromCache:true,feedStatus:"partial" as const};
            }
          }
        } else {
          browserServerUnavailable=true;
        }
      }catch{
        browserServerUnavailable=true;
      }
    }

    if(isBrowserHttp()&&browserServerUnavailable){
      const bestBackup=serverStaleBoard??localBackup;
      if(bestBackup&&bestBackup.matches.length>0){
        const restored=rehydrateBoardWithHistory({...bestBackup,feedStatus:"partial" as const},history,true);
        persistBoardSnapshot(date,restored);
        cache.set(cacheKey,{expires:Date.now()+25_000,board:restored});
        return restored;
      }
      return {
        generatedAt:new Date().toISOString(),
        matches:[],
        source:"ESPN public scoreboard · dados indisponíveis no servidor",
        feedStatus:"unavailable",
        failedLeagues:[],
        fromCache:false,
      };
    }

    const directBoard=await fetchFootballBoardByDateDirect(date,history);
    const bestBackup=serverStaleBoard??localBackup;
    const mergedDirect=directBoard.feedStatus==="partial"||directBoard.failedLeagues.length>0
      ?mergeBoardWithFallback(directBoard,bestBackup)
      :directBoard;
    if(mergedDirect.matches.length>0){
      persistBoardSnapshot(date,mergedDirect);
      const ttl=mergedDirect.feedStatus==="partial"?25_000:mergedDirect.matches.some(m=>m.phase==="in")?LIVE_TTL:IDLE_TTL;
      cache.set(cacheKey,{expires:Date.now()+ttl,board:mergedDirect});
      return mergedDirect;
    }

    if(mergedDirect.feedStatus==="empty"){
      cache.set(cacheKey,{expires:Date.now()+IDLE_TTL,board:mergedDirect});
      return mergedDirect;
    }

    // Upstream failed or was rate-limited: never poison the cache with empty results; return best real cached board available.
    if(bestBackup&&bestBackup.matches.length>0){
      const restored=rehydrateBoardWithHistory({...bestBackup,feedStatus:"partial" as const},history,true);
      persistBoardSnapshot(date,restored);
      return restored;
    }
    return mergedDirect;
  })().finally(()=>{inflight.delete(cacheKey);});
  inflight.set(cacheKey,request);
  return request;
}
export function simulateMatch(homeXg:number,awayXg:number,runs=10000,seed?:number):SimulationStats{
  if(!Number.isFinite(homeXg)||!Number.isFinite(awayXg)||homeXg<0||awayXg<0||homeXg>15||awayXg>15)throw new RangeError("xG deve estar entre 0 e 15.");
  if(!Number.isInteger(runs)||runs<1||runs>500000)throw new RangeError("Número de simulações inválido.");
  const nextRand=typeof seed==="number"&&Number.isFinite(seed)?mulberry32(seed):Math.random;
  const sample=(lambda:number)=>{const limit=Math.exp(-lambda);let k=0,p=1;do{k++;p*=nextRand();}while(p>limit);return k-1;};
  let home=0,draw=0,away=0,homeGoals=0,awayGoals=0,over25=0,btts=0;const counts=new Map<string,number>();
  for(let i=0;i<runs;i++){const h=sample(homeXg),a=sample(awayXg);homeGoals+=h;awayGoals+=a;if(h>a)home++;else if(h===a)draw++;else away++;if(h+a>=3)over25++;if(h>0&&a>0)btts++;const key=h+"-"+a;counts.set(key,(counts.get(key)??0)+1);}
  return {simulations:runs,homeWinPct:home/runs,drawPct:draw/runs,awayWinPct:away/runs,avgHomeGoals:homeGoals/runs,avgAwayGoals:awayGoals/runs,over25Pct:over25/runs,bttsPct:btts/runs,mostFrequentScores:[...counts].map(([score,count])=>({score,count,pct:count/runs})).sort((a,b)=>b.count-a.count).slice(0,8)};
}
export type ValueRow={match:string;league:string;market:string;prob:string;odds:string;edge:string;risk:string;rawEdge:number};
export function buildValueRows(matches:MatchView[]):ValueRow[]{
  const rows:ValueRow[]=[];
  for(const m of matches){
    // This scanner prices pre-match markets only; live and settled fixtures need separate models.
    const kickoffMs=Date.parse(m.kickoff);
    if(m.phase!=="pre"||!Number.isFinite(kickoffMs)||kickoffMs<=Date.now())continue;
    // The value scanner is stricter than descriptive forecasts: require a
    // substantial historical-strength sample and a valid model/market ensemble.
    const hasHistoricalStrength=m.modelSource==="historical-strength"&&m.historicalMatches>=30;
    if(!m.odds||!hasHistoricalStrength||!m.consensus)continue;
    if([m.odds.home,m.odds.draw,m.odds.away].some(price=>!Number.isFinite(price)||price<=1))continue;
    const raw=[m.consensus.home,m.consensus.draw,m.consensus.away];
    const rawTotal=raw.reduce((sum,value)=>sum+value,0);
    if(raw.some(value=>!Number.isFinite(value)||value<0||value>1)||Math.abs(rawTotal-1)>0.02)continue;
    const probs=raw.map(value=>value/rawTotal) as [number,number,number];
    const marketRaw=[1/m.odds.home,1/m.odds.draw,1/m.odds.away];
    if(marketRaw.some(value=>!Number.isFinite(value)||value<=0))continue;
    const marketTotal=marketRaw.reduce((sum,value)=>sum+value,0);
    // Reject incomplete/abnormal prices instead of normalizing them into a misleading "fair" market.
    if(!Number.isFinite(marketTotal)||marketTotal<1||marketTotal>1.18)continue;
    const fair=marketRaw.map(value=>value/marketTotal);
    const options=[["Vitória "+m.home,probs[0],m.odds.home,fair[0]],["Empate",probs[1],m.odds.draw,fair[1]],["Vitória "+m.away,probs[2],m.odds.away,fair[2]]] as const;
    for(const [market,prob,odds,marketProbability] of options){
      const edge=prob*odds-1,probabilityEdge=prob-marketProbability;
      if(edge>0.02&&probabilityEdge>=0.03)rows.push({match:m.home+" vs "+m.away,league:m.league,market,prob:(prob*100).toFixed(1)+"%",odds:odds.toFixed(2),edge:"+"+(edge*100).toFixed(1)+"%",risk:prob<.35?"Elevado":prob<.55?"Moderado":"Baixo",rawEdge:edge});
    }
  }
  return rows.sort((a,b)=>b.rawEdge-a.rawEdge);
}

export type MatchTimelineEventType = "goal" | "yellow-card" | "red-card" | "substitution" | "var" | "info";
export type MatchTimelineEvent = {
  id: string;
  clock: string;
  minuteNum: number | null;
  text: string;
  team: string | null;
  side: "home" | "away" | null;
  type: MatchTimelineEventType;
};
export type LineupPlayer = {
  id: string;
  name: string;
  jersey: string;
  position: string;
  starter: boolean;
  subbedIn: boolean;
  subbedOut: boolean;
  yellowCard: boolean;
  redCard: boolean;
  goals: number;
};
export type TeamLineup = {
  team: string;
  formation: string | null;
  starters: LineupPlayer[];
  substitutes: LineupPlayer[];
};
export type MatchDetail = {
  statistics: Array<{ name: string; home: string; away: string; category: string }>;
  timeline: MatchTimelineEvent[];
  lineups: { home: TeamLineup | null; away: TeamLineup | null };
  /** Last finished matches of each team, most recent first. */
  lastGames?: { home: TeamPastGame[]; away: TeamPastGame[] };
  /** Loaded only for the match that is open (`loadMatchPressure`). */
  pressure?: MatchPressure | null;
  status: "available" | "partial" | "unavailable";
  updatedAt: string;
  /** Verdadeiro quando os dados vêm da SportScore, que pede a ligação à vista. */
  credito?: boolean;
};
export type TeamPastGame = {
  id: string; date: string; competition: string; opponent: string; opponentLogo: string | null;
  atHome: boolean; goalsFor: number; goalsAgainst: number; result: "W" | "D" | "L";
};
/** "2026-27 Portuguese Primeira Liga" → "Liga Portugal". */
function competitionLabel(raw:string):string{
  const name=raw.replace(/^\d{4}(?:[-/]\d{2,4})?\s+/,"").trim();
  const known:Record<string,string>={"Portuguese Primeira Liga":"Liga Portugal","Taca de Portugal":"Taça de Portugal","Portuguese Taca da Liga":"Taça da Liga","English Premier League":"Premier League","Spanish LALIGA":"La Liga","Spanish La Liga":"La Liga","Italian Serie A":"Serie A","German Bundesliga":"Bundesliga","French Ligue 1":"Ligue 1","Club Friendly":"Jogo particular"};
  return known[name]??name.replace(/^UEFA (?=(?:Champions|Europa|Conference) League)/,"");
}
/** ESPN `lastFiveGames` seen from one team. */
export function parseLastGames(payload:unknown,teamId:string):TeamPastGame[]{
  const block=array(record(payload)?.lastFiveGames).map(record).find(b=>String(record(b?.team)?.id??"")===teamId);
  if(!teamId||!block)return [];
  return array(block.events).flatMap((raw):TeamPastGame[]=>{
    const ev=record(raw),opponent=record(ev?.opponent);
    if(!ev||!opponent)return [];
    const homeGoals=Number(ev.homeTeamScore),awayGoals=Number(ev.awayTeamScore),date=String(ev.gameDate??"");
    if(ev.homeTeamScore==null||ev.awayTeamScore==null||!Number.isInteger(homeGoals)||!Number.isInteger(awayGoals)||!Number.isFinite(Date.parse(date)))return [];
    const atHome=String(ev.homeTeamId??"")===teamId;
    const goalsFor=atHome?homeGoals:awayGoals,goalsAgainst=atHome?awayGoals:homeGoals;
    const logo=String(ev.opponentLogo??opponent.logo??"");
    // ESPN keeps the shoot-out winner in gameResult; the goals decide only when it is missing.
    const result=ev.gameResult==="W"||ev.gameResult==="D"||ev.gameResult==="L"?ev.gameResult:goalsFor>goalsAgainst?"W":goalsFor===goalsAgainst?"D":"L";
    return [{id:String(ev.id??date),date,competition:competitionLabel(String(ev.competitionName??ev.leagueName??"")),opponent:String(opponent.displayName??""),
      opponentLogo:/^https:\/\/[a-z0-9.-]*espncdn\.com\//i.test(logo)?logo:null,atHome,goalsFor,goalsAgainst,result}];
  }).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,5);
}
const detailCache=new Map<string,{expires:number;value:MatchDetail}>();
const detailRequests=new Map<string,Promise<MatchDetail>>();
function record(value:unknown):Record<string,unknown>|null{return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;}
function array(value:unknown):unknown[]{return Array.isArray(value)?value:[];}
function display(value:unknown):string|null{const v=record(value);const raw=v?.displayValue??v?.value??value;return typeof raw==="string"||typeof raw==="number"?String(raw):null;}
function classifyTimelineEvent(p:Record<string,unknown>,text:string):MatchTimelineEventType{
  const tObj=record(p.type);
  const typeText=String(tObj?.text??tObj?.name??"").toLowerCase();
  const combined=(typeText+" "+text).toLowerCase();
  if(p.redCard===true||/red card|cart[ãa]o vermelho|second yellow|segundo amarelo|expuls/i.test(combined))return "red-card";
  if(p.yellowCard===true||/yellow card|cart[ãa]o amarelo/i.test(combined))return "yellow-card";
  if(/substitution|substitui|replaces\b|\bentra\b.*\bsai\b/i.test(combined))return "substitution";
  if(/\bvar\b|video assistant|disallowed|anulado/i.test(combined))return "var";
  if(p.scoringPlay===true||/\bgoal\b|\bgolo\b|penalty\s*-?\s*scored|own goal|auto-?golo/i.test(combined))return "goal";
  return "info";
}
function parseClockMinute(clock:string):number|null{
  const m=clock.match(/(\d{1,3})(?:\s*\+\s*(\d{1,2}))?/);
  if(!m)return null;
  const base=Number(m[1]),extra=m[2]?Number(m[2]):0;
  return Number.isFinite(base)?base+extra*0.01:null;
}
function parseRosterBlock(block:Record<string,unknown>):TeamLineup|null{
  const teamObj=record(block.team);
  const team=String(teamObj?.displayName??teamObj?.name??"");
  const formation=typeof block.formation==="string"&&block.formation.trim()?block.formation.trim():null;
  const players:LineupPlayer[]=array(block.roster).flatMap((raw,idx)=>{
    const p=record(raw);
    if(!p)return [];
    const athlete=record(p.athlete),pos=record(p.position);
    const name=String(athlete?.displayName??athlete?.shortName??p.displayName??"").trim();
    if(!name)return [];
    const statsArr=array(p.stats).map(record).filter((x):x is Record<string,unknown>=>Boolean(x));
    const statVal=(k:string)=>Number(statsArr.find(s=>String(s.name??s.abbreviation??"").toLowerCase()===k)?.value??0);
    const plays=array(p.plays).map(record).filter((x):x is Record<string,unknown>=>Boolean(x));
    const hasYellow=Boolean(p.yellowCard)||statVal("yellowcards")>0||plays.some(pl=>Boolean(pl.yellowCard)||/yellow/i.test(String(record(pl.type)?.text??"")));
    const hasRed=Boolean(p.redCard)||statVal("redcards")>0||plays.some(pl=>Boolean(pl.redCard)||/red/i.test(String(record(pl.type)?.text??"")));
    const goalsCount=Math.max(0,statVal("totalgoals")||statVal("goals")||0);
    return [{
      id:String(athlete?.id??idx),
      name,
      jersey:p.jersey!=null?String(p.jersey):"",
      position:String(pos?.abbreviation??pos?.displayName??""),
      starter:Boolean(p.starter),
      subbedIn:Boolean(p.subbedIn),
      subbedOut:Boolean(p.subbedOut),
      yellowCard:hasYellow,
      redCard:hasRed,
      goals:Number.isFinite(goalsCount)?goalsCount:0,
    }];
  });
  if(!players.length)return null;
  const starters=players.filter(p=>p.starter);
  const substitutes=players.filter(p=>!p.starter);
  return {team:team||"Equipa",formation,starters,substitutes};
}
/** Estatísticas de época e percentagens da ESPN. As de época aparecem antes do jogo. */
const SEASON_STATS_PT:Record<string,string>={
  goaldifference:"Diferença de golos",totalgoals:"Golos marcados",goals:"Golos marcados",goalassists:"Assistências",assists:"Assistências",
  goalsconceded:"Golos sofridos",goalsagainst:"Golos sofridos",goalsfor:"Golos marcados",appearances:"Jogos",gamesplayed:"Jogos",
  wins:"Vitórias",losses:"Derrotas",draws:"Empates",ties:"Empates",points:"Pontos",cleansheets:"Jogos sem sofrer golos",cleansheet:"Jogos sem sofrer golos",
  streak:"Série atual",rank:"Posição",
};
const STAT_NAMES_PT:Record<string,string>={
  ...SEASON_STATS_PT,owngoals:"Autogolos",
  shotpct:"Eficácia de remate",ongoalpct:"Remates à baliza (%)",shotaccuracy:"Eficácia de remate",
  penaltykickgoals:"Penáltis marcados",penaltygoals:"Penáltis marcados",penaltykickshots:"Penáltis batidos",penaltykicks:"Penáltis batidos",penaltykicksaves:"Penáltis defendidos",
  passpct:"Eficácia de passe",passcompletionpct:"Eficácia de passe",crosspct:"Eficácia de cruzamento",longballpct:"Eficácia de bola longa",
  totalcrosses:"Cruzamentos",totallongballs:"Bolas longas",shotsfaced:"Remates sofridos",
};
/** Nomes que a ESPN invente e que ainda não têm tradução ficam de fora, em vez de aparecerem em inglês. */
const looksUntranslated=(raw:string,translated:string):boolean=>translated===raw&&/^[\x00-\x7f]+$/.test(raw)&&!/^(Faltas|Cantos|Defesas|Remates|Cruzamentos|Golos|Posse|Passes|Desarmes)/.test(raw);
/** A ESPN dá algumas percentagens como fração: 0.8 é 80%. */
const statValue=(name:string,value:string):string=>/pct$/i.test(name)&&!/possession/i.test(name)&&/^(0(\.\d+)?|1(\.0+)?)$/.test(value)?`${Math.round(Number(value)*100)}%`:value;
export function translateFootballStatName(raw:string):string{
  const key=raw.trim().toLowerCase().replace(/[^a-z0-9]/g,"");
  const known=STAT_NAMES_PT[key];
  if(known)return known;
  if(key.includes("expectedgoals")||key==="xg")return "Golos esperados (xG)";
  if(key.includes("possession"))return "Posse de bola";
  if(key==="shotsontarget"||key==="shotsongoal")return "Remates enquadrados";
  if(key==="shotsofftarget")return "Remates fora";
  if(key==="blockedshots")return "Remates bloqueados";
  if(key==="totalshots"||key==="shots")return "Remates totais";
  if(key.includes("corner"))return "Cantos";
  if(key.includes("yellowcard"))return "Cartões amarelos";
  if(key.includes("redcard"))return "Cartões vermelhos";
  if(key.includes("foul"))return "Faltas";
  if(key.includes("offside"))return "Foras de jogo";
  if(key==="saves"||key==="save")return "Defesas";
  if(key.includes("savepct")||key.includes("savepercentage"))return "% de defesas";
  if(key.includes("save"))return raw;
  if(key==="accuratepasses")return "Passes certos";
  if(key==="totalpasses")return "Passes totais";
  if(key.includes("passaccuracy")||key.includes("passingaccuracy"))return "Eficácia de passe";
  if(key==="wontackles"||key==="effectivetackles"||key==="tackleswon")return "Desarmes ganhos";
  if(key==="tacklepercentage"||key==="tacklepct"||key==="tacklesuccessrate")return "Eficácia de desarme";
  if(key==="tackles"||key==="totaltackles")return "Desarmes totais";
  if(key.includes("tackle"))return raw;
  if(key==="interceptions"||key==="interception")return "Interceções";
  if(key.includes("interception"))return raw;
  if(key==="effectiveclearance"||key==="effectiveclearances")return "Alívios eficazes";
  if(key==="totalclearance"||key==="totalclearances"||key==="clearances"||key==="clearance")return "Alívios totais";
  if(key.includes("clearance"))return raw;
  if(key.includes("accuratecross"))return "Cruzamentos certos";
  if(key.includes("cross"))return "Cruzamentos";
  if(key.includes("accuratelongball"))return "Bolas longas certas";
  if(key.includes("longball"))return "Bolas longas";
  return raw;
}
export function statisticCategory(name:string):string{
  const key=name.toLowerCase().replace(/[^a-z0-9]/g,"");
  if(SEASON_STATS_PT[key])return "Época até agora";
  if(/expectedgoals|golos esperados|(^|\b)xg(\b|$)/i.test(name)||key.includes("expectedgoals"))return "Golos esperados (xG)";
  if(key.includes("possession")||key.includes("posse"))return "Posse de bola";
  if(key.includes("shot")||key.includes("attempt")||key.includes("remate"))return "Remates";
  if(key.includes("corner")||key.includes("canto"))return "Cantos";
  if(key.includes("yellowcard")||key.includes("redcard")||key.includes("foul")||key.includes("discipline")||key.includes("cartao")||key.includes("falta"))return "Disciplina";
  if(key.includes("save")||key.includes("tackle")||key.includes("clearance")||key.includes("block")||key.includes("defesa")||key.includes("desarme")||key.includes("alivio"))return "Defesa";
  if(key.includes("offside")||key.includes("foradejogo"))return "Fora de jogo";
  if(key.includes("pass")||key.includes("longball")||key.includes("cross"))return "Passe";
  return "Outras estatísticas";
}
/** Jogos vistos neste quadro, para saber que jogo pedir à fonte ao vivo. */
const seenMatches=new Map<string,Pick<MatchView,"home"|"away"|"kickoff"|"leagueId"|"aoVivo">>();
export function rememberMatches(matches:MatchView[]):void{
  if(seenMatches.size>3_000)seenMatches.clear();
  for(const m of matches)seenMatches.set(m.id,{home:m.home,away:m.away,kickoff:m.kickoff,leagueId:m.leagueId,aoVivo:m.aoVivo});
}
async function loadLiveDetail(eventId:string,phase:Phase):Promise<MatchDetail|null>{
  const match=seenMatches.get(eventId);
  if(!match||!isBrowserHttp()||(phase==="pre"&&!match.aoVivo)||(!match.aoVivo&&Date.now()-Date.parse(match.kickoff)>4*86_400_000))return null;
  const query=match.aoVivo?`jogo=${match.aoVivo}`:`liga=${encodeURIComponent(match.leagueId)}&inicio=${encodeURIComponent(match.kickoff)}&casa=${encodeURIComponent(match.home)}&fora=${encodeURIComponent(match.away)}`;
  try{
    const response=await fetch(`/api/ao-vivo?${query}`,{headers:{accept:"application/json"},signal:timeoutSignal(12_000)});
    return response.ok?(await response.json() as {detalhe?:MatchDetail|null}).detalhe??null:null;
  }catch{
    return null;
  }
}
/** Plays with position for one match, reduced to pressure by zone. `null` when ESPN does not publish them. */
export async function loadMatchPressure(match:Pick<MatchView,"id"|"leagueId"|"phase"|"homeTeam"|"awayTeam">):Promise<MatchPressure|null>{
  if(match.phase==="pre"||!match.homeTeam||!/^\d+$/.test(match.id)||!COMPETITIONS.some(c=>c.id===match.leagueId))return null;
  const response=await fetch(`/api/espn/soccer/plays?leagueId=${encodeURIComponent(match.leagueId)}&eventId=${match.id}&phase=${match.phase}`,{signal:timeoutSignal(20_000)});
  if(!response.ok)throw new Error(`plays_${response.status}`);
  return analysePressure(await response.json() as CompactPlays,match.homeTeam.id,match.awayTeam?.id);
}
export async function loadMatchDetails(leagueId:string,eventId:string,phase:Phase):Promise<MatchDetail>{
  const empty=(status:MatchDetail["status"]):MatchDetail=>({statistics:[],timeline:[],lineups:{home:null,away:null},status,updatedAt:new Date().toISOString()});
  const key=leagueId+":"+eventId,hit=detailCache.get(key);
  if(hit&&hit.expires>Date.now())return hit.value;
  const other=async():Promise<MatchDetail|null>=>{
    const value=await loadLiveDetail(eventId,phase);
    if(value)detailCache.set(key,{expires:Date.now()+(phase==="post"?60*60_000:25_000),value});
    return value;
  };
  if(!/^\d+$/.test(eventId)||!COMPETITIONS.some(c=>c.id===leagueId))return await other()??empty("unavailable");
  if(isEspnRateLimited())return hit?.value??await other()??empty("unavailable");
  const pending=detailRequests.get(key);if(pending)return pending;
  const request=(async()=>{
    try{
      const rawSummary=await fetchSoccerSummaryRaw(leagueId,eventId,phase);
      const payload=record(rawSummary),box=record(payload?.boxscore),teams=array(box?.teams).map(record).filter((x):x is Record<string,unknown>=>Boolean(x));
      const headerComp=record(array(record(payload?.header)?.competitions)[0]);
      const competitors=array(headerComp?.competitors).map(record).filter((x):x is Record<string,unknown>=>Boolean(x));
      const homeComp=competitors.find(c=>c.homeAway==="home")??competitors[0];
      const awayComp=competitors.find(c=>c.homeAway==="away")??competitors[1];
      const homeId=String(record(homeComp?.team)?.id??""),awayId=String(record(awayComp?.team)?.id??"");
      const homeName=String(record(homeComp?.team)?.displayName??"").toLowerCase(),awayName=String(record(awayComp?.team)?.displayName??"").toLowerCase();
      const resolveSide=(teamObj:Record<string,unknown>|null,homeAwayHint?:unknown): "home" | "away" | null => {
        if(homeAwayHint==="home")return "home";
        if(homeAwayHint==="away")return "away";
        if(!teamObj)return null;
        const tid=String(teamObj.id??"");
        if(tid&&homeId&&tid===homeId)return "home";
        if(tid&&awayId&&tid===awayId)return "away";
        const tn=String(teamObj.displayName??teamObj.name??"").toLowerCase();
        if(tn&&homeName&&(tn===homeName||homeName.includes(tn)))return "home";
        if(tn&&awayName&&(tn===awayName||awayName.includes(tn)))return "away";
        return null;
      };

      const statistics:Array<{name:string;home:string;away:string;category:string}>=[];
      if(teams.length>=2){
        const home=teams.find(t=>t.homeAway==="home")??teams[0]!,away=teams.find(t=>t.homeAway==="away")??teams[1]!;
        const stats=(team:Record<string,unknown>)=>{const result=new Map<string,Record<string,unknown>>();for(const raw of array(team.statistics)){const item=record(raw);if(item)result.set(String(item.name??item.abbreviation??""),item);}return result;};
        const hs=stats(home),as=stats(away);
        const seenStatKeys=new Set<string>();
        for(const [name,value] of hs){const other=as.get(name),h=display(value),a=display(other);if(name&&h!==null&&a!==null){const rawLabel=String(value.displayName??name);const translated=translateFootballStatName(rawLabel);if(looksUntranslated(rawLabel,translated))continue;const category=statisticCategory(String(value.name??rawLabel));const dedupeKey=`${category}::${translated.toLowerCase()}`;if(seenStatKeys.has(dedupeKey))continue;seenStatKeys.add(dedupeKey);statistics.push({name:translated,home:statValue(name,h),away:statValue(name,a),category});}}
      }

      const rosters=array(payload?.rosters).map(record).filter((x):x is Record<string,unknown>=>Boolean(x));
      let homeLineup:TeamLineup|null=null,awayLineup:TeamLineup|null=null;
      for(const r of rosters){
        const side=resolveSide(record(r.team),r.homeAway);
        const parsed=parseRosterBlock(r);
        if(!parsed)continue;
        if(side==="home"&&!homeLineup)homeLineup=parsed;
        else if(side==="away"&&!awayLineup)awayLineup=parsed;
        else if(!homeLineup)homeLineup=parsed;
        else if(!awayLineup)awayLineup=parsed;
      }

      const commentary=record(payload?.commentary);
      const raw=[...array(payload?.keyEvents),...array(payload?.scoringPlays),...array(record(payload?.plays)?.items),...array(commentary?.items)];
      const seen=new Set<string>();
      const timeline:MatchTimelineEvent[]=raw.flatMap((item,index)=>{
        const p=record(item);if(!p)return[];
        const text=String(p.text??p.shortText??p.description??"").trim();
        if(!text)return[];
        const clockObj=record(p.clock);
        const clock=String(clockObj?.displayValue??(typeof p.clock==="string"||typeof p.clock==="number"?p.clock:""));
        const dedupKey=`${clock}|${text.toLowerCase()}`;
        if(seen.has(dedupKey))return [];
        seen.add(dedupKey);
        const teamObj=record(p.team);
        const side=resolveSide(teamObj);
        return [{
          id:String(p.id??p.sequenceNumber??index),
          clock,
          minuteNum:parseClockMinute(clock),
          text,
          team:typeof teamObj?.displayName==="string"?teamObj.displayName:null,
          side,
          type:classifyTimelineEvent(p,text),
        }];
      }).sort((a,b)=>(a.minuteNum??999)-(b.minuteNum??999));

      const goalTimeline = timeline.filter(ev => ev.type === "goal");
      if (goalTimeline.length && (homeLineup || awayLineup)) {
        const reconcileGoals = (lineup: TeamLineup | null, sideTag: "home" | "away") => {
          if (!lineup) return;
          const allPlayers = [...lineup.starters, ...lineup.substitutes];
          for (const ev of goalTimeline) {
            if (ev.side && ev.side !== sideTag) continue;
            if (/own goal|auto-?golo/i.test(ev.text)) continue;
            const lowerText = ev.text.toLowerCase();
            for (const player of allPlayers) {
              if (player.goals > 0) continue;
              const pName = player.name.trim().toLowerCase();
              if (!pName) continue;
              const parts = pName.split(/\s+/);
              const lastName = parts[parts.length - 1] ?? "";
              if (lowerText.includes(pName) || (lastName.length >= 4 && new RegExp(`\\b${lastName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(ev.text))) {
                player.goals = 1;
                break;
              }
            }
          }
        };
        reconcileGoals(homeLineup, "home");
        reconcileGoals(awayLineup, "away");
      }

      const hasLineups=Boolean(homeLineup?.starters.length||awayLineup?.starters.length);
      const headerState=String(record(record(headerComp?.status)?.type)?.state??"");
      const ttlMs=headerState==="post"||phase==="post"?24*60*60_000:phase==="in"?25_000:hasLineups?10*60_000:180_000;
      const value:MatchDetail={statistics,timeline,lineups:{home:homeLineup,away:awayLineup},lastGames:{home:parseLastGames(payload,homeId),away:parseLastGames(payload,awayId)},status:statistics.length||timeline.length||hasLineups?"available":"partial",updatedAt:new Date().toISOString()};
      // Muitos campeonatos só têm resultado na ESPN: os golos, cartões e remates vêm da outra fonte.
      if(value.status==="partial"&&phase!=="pre"){const richer=await loadLiveDetail(eventId,phase);if(richer?.status==="available"){const joined={...richer,lastGames:value.lastGames};detailCache.set(key,{expires:Date.now()+ttlMs,value:joined});return joined;}}
      detailCache.set(key,{expires:Date.now()+ttlMs,value});return value;
    }catch{return hit?.value??await other()??empty("unavailable");}
  })().finally(()=>detailRequests.delete(key));
  detailRequests.set(key,request);return request;
}
