import { PRIORITY_LEAGUE_IDS } from "./priority-leagues.ts";
import { formatter, lisbonDay } from "./hora.ts";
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
import { analysePressure, type CompactPlays, type MatchPressure } from "./match-pressure.ts";
import { fetchSoccerSummaryRaw, isSharedEspnRateLimited, noteSharedEspnBlocked, resetSharedEspnCacheForTests } from "./espn-cache.ts";

import { poisson, scoreMatrix, summarize, getLeaguePrior, calculateMarketProbabilities } from "./matriz-golos.ts";
import { parseClockMinute } from "./previsao-ao-vivo.ts";
export { scoreMatrix, summarize, topExactScores, computeScoreDistributionSummary, LEAGUE_PRIORS, getLeaguePrior, calculateMarketProbabilities, type ExactScoreEntry, type ScoreDistributionSummary, type LeaguePrior } from "./matriz-golos.ts";
export { isFullTimeMarketSettled, parseLiveMinute, extractLiveTelemetrySnapshot, calculateLiveForecast, type LiveTelemetrySummary, type LiveRemainingMarkets, type LiveTelemetrySnapshot, type LiveRecentMomentum, type LiveForecast } from "./previsao-ao-vivo.ts";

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
  /** Cantos, remates e remates à baliza até agora, quando a fonte os dá. */
  lances?: Partial<Record<"cantos"|"remates"|"alvo",[casa:number,fora:number]>>;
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
  competitions?: Array<{neutralSite?:boolean;details?:Array<{redCard?:boolean;team?:{id?:string}}>;competitors?:Array<{homeAway?:string;score?:string;form?:string;statistics?:Array<{name?:string;displayValue?:string}>;team?:{id?:string;displayName?:string;abbreviation?:string;logo?:string}}>;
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
function formPoints(form:string){let points=0,n=0;for(const c of form.toUpperCase()){if(c==="W")points+=3;else if(c==="D")points+=1;else if(c==="L")points+=0;else continue;n++;}return n?points/n:null;}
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
  if(phase!=="pre"){const lances=liveCounts(home.statistics,away.statistics);if(lances)mapped.lances=lances;}
  mapped.preMatch=preMatchPrices(mapped.id,phase,comp?.odds?.[0]);
  return applyHistoricalStrengthToMatch(mapped, history);
}
const COUNTS={cantos:"wonCorners",remates:"totalShots",alvo:"shotsOnTarget"} as const;
type RawStats=Array<{name?:string;displayValue?:string}>|undefined;
/** Sem nenhum remate de nenhum lado, a fonte não está a contar este jogo. */
export function liveCounts(home:RawStats,away:RawStats):MatchView["lances"]|null{
  const read=(list:RawStats,name:string)=>{const v=list?.find(s=>s.name===name)?.displayValue;return v!==undefined&&/^\d{1,3}$/.test(v)?Number(v):null;};
  const out:NonNullable<MatchView["lances"]>={};
  for(const [key,name] of Object.entries(COUNTS) as Array<[keyof typeof COUNTS,string]>){const h=read(home,name),a=read(away,name);if(h!==null&&a!==null)out[key]=[h,a];}
  return out.remates&&out.remates[0]+out.remates[1]>0?out:null;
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
async function fetchMore(date:string,history:HistoricalMatchResult[],onLeagues?:(day:ReadonlyMap<string,EspnEvent[]>)=>void):Promise<MatchView[]>{
  try{
    const [slugs,response]=await Promise.all([espnLeagueSlugs(),
      fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=${date}&limit=900`,{headers:{accept:"application/json"},signal:timeoutSignal(12_000)})]);
    if(!response.ok)return [];
    const wanted=new Map(MORE_COMPETITIONS.map(c=>[c.id,c])),events=(await response.json() as EspnScoreboard).events??[];
    // Uma lista vazia, cortada ou com jogos sem campeonato conhecido não chega para dizer quem não joga.
    const codes=events.map(e=>/~l:(\d+)/.exec(e.uid??"")?.[1]);
    if(onLeagues&&events.length&&events.length<850&&slugs.size&&codes.every(Boolean)){
      const day=new Map<string,EspnEvent[]>();
      events.forEach((e,i)=>{const slug=slugs.get(codes[i]!);if(slug)day.set(slug,[...(day.get(slug)??[]),e]);});
      onLeagues(day);
    }
    return events.flatMap(event=>{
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
/** Campeonatos sem nada a decorrer nem quase a começar: relê-se a última resposta em vez de a pedir outra vez a cada minuto. */
const quiet=new Map<string,{until:number;result:Awaited<ReturnType<typeof fetchOne>>}>();
export function quietFor(matches:ReadonlyArray<Pick<MatchView,"phase"|"kickoff">>,now:number):number{
  if(!matches.length)return 20*60_000;
  if(matches.some(m=>m.phase==="in"||(m.phase==="pre"&&!(Date.parse(m.kickoff)-now>6*60_000))))return 0;
  return 5*60_000;
}
export const resetQuietForTests=():void=>quiet.clear();
async function fetchQuiet(competition:Competition,date:string,rateState:{rateLimitHits:number;aborted:boolean}):Promise<{result:Awaited<ReturnType<typeof fetchOne>>;asked:boolean}>{
  const key=`${competition.id}|${date}`,now=Date.now(),kept=quiet.get(key);
  if(kept&&kept.until>now)return {result:kept.result,asked:false};
  const result=await fetchOne(competition,date,[],rateState),rest=result.ok&&!result.unsupported?quietFor(result.matches,now):0;
  if(quiet.size>600)quiet.clear();
  if(rest)quiet.set(key,{until:now+rest,result});else quiet.delete(key);
  return {result,asked:true};
}
/** Fetch raw ESPN football board directly for a YYYYMMDD date string (safe for both Node server proxy and unit tests). */
export async function fetchFootballBoardByDateDirect(
  date:string,
  history:HistoricalMatchResult[]=[],
  options?: { leagueIds?: string[]; workers?: number; pauseMs?: number; /** Só no quadro do servidor, que se lê a cada minuto e não usa `history`. */ quiet?: boolean }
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
  // No quadro do servidor um só pedido traz os jogos de todos os campeonatos, já com as odds. Só um dos principais que lá não apareça se pede à parte.
  let whole:ReadonlyMap<string,EspnEvent[]>|null=null;
  const early=options?.quiet?await fetchMore(date,history,(day)=>{whole=day;}):null;
  const fromWhole=(competition:Competition):Awaited<ReturnType<typeof fetchOne>>|null=>{
    if(!whole)return null;
    const events=whole.get(competition.id);
    if(!events&&(PRIORITY_LEAGUE_IDS.includes(competition.id)||competition.id.startsWith("por.")))return null;
    return {matches:(events??[]).map(e=>mapEvent(e,competition,history)).filter((m):m is MatchView=>Boolean(m)),ok:true};
  };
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
      const known=fromWhole(targetCompetitions[i]);
      if(known){results[i]=known;continue;}
      const own=options?.quiet?await fetchQuiet(targetCompetitions[i],date,rateState):{result:await fetchOne(targetCompetitions[i],date,history,rateState),asked:true};
      results[i]=own.result;
      if(!own.asked)continue;
      if(!rateState.aborted&&next<targetCompetitions.length){
        await pause(pauseMs);
      }
    }
  };
  const [more]=await Promise.all([early??(options?.leagueIds?.length?[]:fetchMore(date,history)),...Array.from({length:workerCount},worker)]);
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
/** Os jogos que começam entre as 00:00 e as 23:59 desse dia em Portugal. A fonte conta o dia pelos Estados Unidos: os da madrugada vêm na véspera. */
export function boardOfDay(date:string,own:Board,before:Board|null):Board{
  const mine=(m:MatchView)=>!Number.isFinite(Date.parse(m.kickoff))||lisbonDay(m.kickoff).replace(/-/g,"")===date,known=new Set(own.matches.map(m=>m.id)),night=(before?.matches??[]).filter(m=>!known.has(m.id)&&Number.isFinite(Date.parse(m.kickoff))&&mine(m));
  if(!night.length&&own.matches.every(mine))return own;
  return {...own,matches:[...night,...own.matches.filter(mine)]};
}
/** A última véspera lida, por dia. */
const eves=new Map<string,Board>();
export async function loadBoard(offset=0,force=false):Promise<Board>{
  if(!isBrowserHttp())return loadSourceBoard(offset,force);
  // A véspera quase não pode atrasar a página: se demorar, vale a última que chegou.
  const eve=dateKey(offset-1),asked=loadSourceBoard(offset-1).then(b=>{eves.set(eve,b);return b;}).catch(()=>eves.get(eve)??null);
  const own=await loadSourceBoard(offset,force),night=Promise.race([asked,new Promise<Board|null>(done=>setTimeout(()=>done(eves.get(eve)??null),1500))]);
  return boardOfDay(dateKey(offset),own,await night);
}
async function loadSourceBoard(offset=0,force=false):Promise<Board>{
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
