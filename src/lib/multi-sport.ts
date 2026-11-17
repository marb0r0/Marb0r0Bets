export type OtherSport = "basketball" | "tennis" | "handball" | "futsal" | "cs2";
export type MultiSportEvent = {
  id:string; sport:OtherSport; competition:string; home:string; away:string;
  start:string; phase:"pre"|"in"|"post"; detail:string;
  homeScore:string|null; awayScore:string|null;
};
export type MultiSportBoard = {
  events:MultiSportEvent[]; failedCompetitions:string[]; generatedAt:string;
  status:"available"|"partial"|"unavailable"|"empty";
};
type CompetitionConfig={sport:"basketball"|"tennis";slug:string;name:string};
const COMPETITIONS:CompetitionConfig[]=[
 {sport:"basketball",slug:"nba",name:"NBA"},
 {sport:"basketball",slug:"wnba",name:"WNBA"},
 {sport:"basketball",slug:"mens-college-basketball",name:"NCAA Masculino"},
 {sport:"basketball",slug:"womens-college-basketball",name:"NCAA Feminino"},
 {sport:"tennis",slug:"atp",name:"ATP"},
 {sport:"tennis",slug:"wta",name:"WTA"}
];
type RawCompetitor={homeAway?:string;score?:string;team?:{displayName?:string;shortDisplayName?:string};athlete?:{displayName?:string};displayName?:string};
type RawEvent={id?:string;date?:string;name?:string;shortName?:string;status?:{type?:{state?:string;shortDetail?:string;detail?:string}};competitions?:Array<{competitors?:RawCompetitor[];status?:{type?:{state?:string;shortDetail?:string;detail?:string}}}>};
type Payload={events?:RawEvent[]};
type ProviderResult={events:MultiSportEvent[];ok:boolean;name:string};
const cache=new Map<string,{expires:number;board:MultiSportBoard}>();
function dateKey(offset:number){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Lisbon",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const values=Object.fromEntries(parts.map(p=>[p.type,p.value]));const d=new Date(Date.UTC(Number(values.year),Number(values.month)-1,Number(values.day)+offset));return d.getUTCFullYear()+"-"+String(d.getUTCMonth()+1).padStart(2,"0")+"-"+String(d.getUTCDate()).padStart(2,"0");}
function nameOf(c:RawCompetitor|undefined,fallback:string){return c?.team?.displayName??c?.athlete?.displayName??c?.displayName??c?.team?.shortDisplayName??fallback;}
function mapEvent(event:RawEvent,config:CompetitionConfig):MultiSportEvent|null{
 const comp=event.competitions?.[0],competitors=comp?.competitors??[];
 if(competitors.length<2)return null;
 const home=competitors.find(x=>x.homeAway==="home")??competitors[0],away=competitors.find(x=>x.homeAway==="away")??competitors[1];
 const status=event.status?.type??comp?.status?.type,state=status?.state;
 const phase=state==="in"?"in":state==="post"?"post":"pre";
 return {id:String(event.id??config.slug+"-"+event.date+"-"+event.name),sport:config.sport,competition:config.name,home:nameOf(home,"Participante 1"),away:nameOf(away,"Participante 2"),start:event.date??"",phase,detail:status?.shortDetail??status?.detail??(phase==="pre"?"Agendado":phase==="post"?"Terminado":"Em direto"),homeScore:home?.score??null,awayScore:away?.score??null};
}
export function normalizeSportsApiFixtures(input:unknown,sportOverride?: "handball"|"futsal"):MultiSportEvent[]{
 const rows=Array.isArray(input)?input:[],events:MultiSportEvent[]=[];
 for(const value of rows){
  if(!value||typeof value!=="object")continue;
  const row=value as Record<string,any>,sport=(sportOverride??row.sport) as OtherSport;
  if(!["handball","futsal"].includes(sport))continue;
  const status=row.status??{},type=status.type??status.phase??"scheduled";
  const phase=type==="inprogress"||status.phase==="inprogress"?"in":type==="finished"||status.phase==="finished"?"post":"pre";
  const home=row.home?.name??row.home?.title,away=row.away?.name??row.away?.title;
  if(!home||!away)continue;
  events.push({
   id:"sportsapi-"+String(row.id??sport+"-"+row.startTime),
   sport,competition:row.league?.name??row.league?.title??(sport==="handball"?"Andebol":"Futsal"),
   home:String(home),away:String(away),start:typeof row.startTime==="string"?row.startTime:"",
   phase,detail:status.description??status.name??(phase==="in"?"Em direto":phase==="post"?"Terminado":"Agendado"),
   homeScore:row.homeScore?.current===null||row.homeScore?.current===undefined?null:String(row.homeScore.current),
   awayScore:row.awayScore?.current===null||row.awayScore?.current===undefined?null:String(row.awayScore.current)
  });
 }
 return events;
}
function teamTitle(value:unknown):string{
 if(typeof value==="string")return value;
 if(value&&typeof value==="object"){const row=value as Record<string,unknown>;return String(row.title??row.name??"Equipa por confirmar");}
 return "Equipa por confirmar";
}
export function normalizeCs2Upcoming(input:unknown):MultiSportEvent[]{
 const payload=input&&typeof input==="object"?input as Record<string,unknown>:{};
 const rows=Array.isArray(payload.data)?payload.data:[];
 return rows.flatMap((value,index)=>{
  if(!value||typeof value!=="object")return [];
  const row=value as Record<string,any>;
  const start=typeof row.play_at==="string"?row.play_at:"";
  return [{
   id:"ggscore-"+String(row.id??index),sport:"cs2" as const,
   competition:row.event?.title??row.event?.name??"Counter-Strike 2",
   home:teamTitle(row.team1),away:teamTitle(row.team2),start,phase:"pre" as const,
   detail:"Calendário · sem dados de rondas em direto",homeScore:null,awayScore:null
  }];
 });
}
async function fetchCompetition(config:CompetitionConfig,date:string):Promise<ProviderResult>{
 try{
  const response=await fetch("https://site.api.espn.com/apis/site/v2/sports/"+config.sport+"/"+config.slug+"/scoreboard?dates="+date.replace(/-/g,""),{headers:{accept:"application/json"},signal:AbortSignal.timeout(9000)});
  if(!response.ok)return {events:[],ok:false,name:config.name};
  const payload=await response.json() as Payload;
  return {events:(payload.events??[]).map(event=>mapEvent(event,config)).filter((event):event is MultiSportEvent=>Boolean(event)),ok:true,name:config.name};
 }catch{return {events:[],ok:false,name:config.name};}
}
async function fetchProvider(url:string,name:string):Promise<ProviderResult>{
 try{
  const response=await fetch(url,{headers:{accept:"application/json"},signal:AbortSignal.timeout(12000)});
  if(!response.ok)return {events:[],ok:false,name};
  const payload=await response.json() as {events?:MultiSportEvent[]};
  return {events:Array.isArray(payload.events)?payload.events:[],ok:true,name};
 }catch{return {events:[],ok:false,name};}
}
/** ESPN scoreboards plus free-tier server-side provider proxies. No odds or forecasts are inferred. */
export async function loadMultiSportBoard(offset=0,force=false):Promise<MultiSportBoard>{
 const date=dateKey(offset),hit=cache.get(date);
 if(!force&&hit&&hit.expires>Date.now())return hit.board;
 const results=await Promise.all([
  ...COMPETITIONS.map(config=>fetchCompetition(config,date)),
  fetchProvider("/api/multi-sport?sport=handball&date="+date,"Andebol · chave gratuita"),
  fetchProvider("/api/multi-sport?sport=futsal&date="+date,"Futsal · chave gratuita"),
  fetchProvider("/api/multi-sport-live","Resultados em direto · chave gratuita"),
  fetchProvider("/api/cs2","CS2 · chave gratuita")
 ]);
 const byId=new Map<string,MultiSportEvent>();
 for(const result of results)for(const event of result.events)byId.set(event.id,event);
 const events=[...byId.values()].sort((a,b)=>{const rank=(p:MultiSportEvent["phase"])=>p==="in"?0:p==="pre"?1:2;return rank(a.phase)-rank(b.phase)||a.start.localeCompare(b.start);});
 const failedCompetitions=results.filter(x=>!x.ok).map(x=>x.name);
 const status:MultiSportBoard["status"]=failedCompetitions.length===results.length?"unavailable":failedCompetitions.length?"partial":events.length?"available":"empty";
 const board={events,failedCompetitions,status,generatedAt:new Date().toISOString()};
 cache.set(date,{expires:Date.now()+60000,board});return board;
}
export const MULTI_SPORT_FEED_COVERAGE=[
 {sport:"Basquetebol",competitions:["NBA","WNBA","NCAA Masculino","NCAA Feminino"],status:"Ligado"},
 {sport:"Ténis",competitions:["ATP","WTA"],status:"Ligado"},
 {sport:"Andebol",competitions:["EHF Champions League","Campeonatos nacionais","Resultados e calendário"],status:"Grátis · chave necessária"},
 {sport:"Futsal",competitions:["UEFA Futsal Champions League","Liga Placard","Ligas nacionais"],status:"Grátis · chave necessária"},
 {sport:"CS2",competitions:["Majors","ESL Pro League","BLAST Premier","IEM"],status:"Grátis · chave necessária"}
] as const;
