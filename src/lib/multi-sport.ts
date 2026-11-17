export type OtherSport = "basketball" | "tennis";
export type MultiSportEvent = {
  id:string; sport:OtherSport; competition:string; home:string; away:string;
  start:string; phase:"pre"|"in"|"post"; detail:string;
  homeScore:string|null; awayScore:string|null;
};
export type MultiSportBoard = {
  events:MultiSportEvent[]; failedCompetitions:string[]; generatedAt:string;
  status:"available"|"partial"|"unavailable"|"empty";
};
type CompetitionConfig={sport:OtherSport;slug:string;name:string};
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
const cache=new Map<string,{expires:number;board:MultiSportBoard}>();
function dateKey(offset:number){const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Lisbon",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const values=Object.fromEntries(parts.map(p=>[p.type,p.value]));const d=new Date(Date.UTC(Number(values.year),Number(values.month)-1,Number(values.day)+offset));return d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,"0")+String(d.getUTCDate()).padStart(2,"0");}
function nameOf(c:RawCompetitor|undefined,fallback:string){return c?.team?.displayName??c?.athlete?.displayName??c?.displayName??c?.team?.shortDisplayName??fallback;}
function mapEvent(event:RawEvent,config:CompetitionConfig):MultiSportEvent|null{
 const comp=event.competitions?.[0],competitors=comp?.competitors??[];
 if(competitors.length<2)return null;
 const home=competitors.find(x=>x.homeAway==="home")??competitors[0],away=competitors.find(x=>x.homeAway==="away")??competitors[1];
 const status=event.status?.type??comp?.status?.type,state=status?.state;
 const phase=state==="in"?"in":state==="post"?"post":"pre";
 return {id:String(event.id??config.slug+"-"+event.date+"-"+event.name),sport:config.sport,competition:config.name,home:nameOf(home,"Participante 1"),away:nameOf(away,"Participante 2"),start:event.date??"",phase,detail:status?.shortDetail??status?.detail??(phase==="pre"?"Agendado":phase==="post"?"Terminado":"Em direto"),homeScore:home?.score??null,awayScore:away?.score??null};
}
async function fetchCompetition(config:CompetitionConfig,date:string):Promise<{events:MultiSportEvent[];ok:boolean}>{
 try{
  const response=await fetch(`https://site.api.espn.com/apis/site/v2/sports/${config.sport}/${config.slug}/scoreboard?dates=${date}`,{headers:{accept:"application/json"},signal:AbortSignal.timeout(9000)});
  if(!response.ok)return {events:[],ok:false};
  const payload=await response.json() as Payload;
  return {events:(payload.events??[]).map(event=>mapEvent(event,config)).filter((event):event is MultiSportEvent=>Boolean(event)),ok:true};
 }catch{return {events:[],ok:false};}
}
/** Public ESPN scoreboard adapters. ESPN endpoints are unofficial and can change without notice. */
export async function loadMultiSportBoard(offset=0,force=false):Promise<MultiSportBoard>{
 const date=dateKey(offset),key=date,hit=cache.get(key);
 if(!force&&hit&&hit.expires>Date.now())return hit.board;
 const results=await Promise.all(COMPETITIONS.map(config=>fetchCompetition(config,date)));
 const events=results.flatMap(x=>x.events).sort((a,b)=>{const rank=(p:MultiSportEvent["phase"])=>p==="in"?0:p==="pre"?1:2;return rank(a.phase)-rank(b.phase)||a.start.localeCompare(b.start);});
 const failedCompetitions=results.flatMap((x,i)=>x.ok?[]:[COMPETITIONS[i].name]);
 const status:MultiSportBoard["status"]=failedCompetitions.length===COMPETITIONS.length?"unavailable":failedCompetitions.length?"partial":events.length?"available":"empty";
 const board={events,failedCompetitions,status,generatedAt:new Date().toISOString()};
 cache.set(key,{expires:Date.now()+60000,board});return board;
}
export const MULTI_SPORT_FEED_COVERAGE=[
 {sport:"Basquetebol",competitions:["NBA","WNBA","NCAA Masculino","NCAA Feminino"],status:"Ligado"},
 {sport:"Ténis",competitions:["ATP","WTA"],status:"Ligado"},
 {sport:"Andebol",competitions:["EHF Champions League","EHF European League","Campeonatos nacionais"],status:"Fornecedor/API por configurar"},
 {sport:"Futsal",competitions:["UEFA Futsal Champions League","Liga Placard","Ligas nacionais"],status:"Fornecedor/API por configurar"},
 {sport:"CS2",competitions:["Majors","ESL Pro League","BLAST Premier","IEM"],status:"Fornecedor/API por configurar"}
] as const;
