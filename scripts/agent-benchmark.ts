/**
 * Synthetic agent benchmark: samples outcomes from a known Dixon–Coles "truth", lets the council vote on
 * noisy model/market views of it, and reports per-agent regret (how far the vote is from the best outcome)
 * and overconfidence (declared confidence − true probability of the voted side).
 * It validates agent LOGIC (sign errors, inflated confidence); it does not prove real-world edge.
 * Run: npm run bench:agents
 */
import { runMatchAgents } from "../src/lib/agent-engine.ts";
import { scoreMatrix, summarize, calculateMarketProbabilities, computeMarketConsensus } from "../src/lib/football.ts";
let s=987; const r=()=>{s=(s*1664525+1013904223)%4294967296;return s/4294967296;};
const N=6000;
const st:Record<string,{n:number,w:number,conf:number,fam:string,reg:number,tp:number}>={};
let oracle=0, fav=0, consW=0, consN=0, topW=0, topN=0, finalW=0, finalN=0;
const formFrom=(p:{w:number,d:number})=>Array.from({length:5},()=>{const u=r();return u<p.w?"W":u<p.w+p.d?"D":"L";}).join("");
for(let i=0;i<N;i++){
  const hx=0.5+r()*2.2, ax=0.4+r()*1.9;               // true xG
  const T=scoreMatrix(hx,ax,-0.1), tr=summarize(T);
  // outcome sampled from truth
  const u=r(); const out= u<tr.home?"1":u<tr.home+tr.draw?"X":"2";
  // team strengths -> form strings informative of truth
  const hForm=formFrom({w:Math.min(.8,.15+tr.home*.8),d:.25}), aForm=formFrom({w:Math.min(.8,.15+tr.away*.8),d:.25});
  // model sees noisy xG
  const mhx=Math.max(.3,hx*(0.85+r()*0.3)), max_=Math.max(.3,ax*(0.85+r()*0.3));
  const M=scoreMatrix(mhx,max_,-0.1), res=summarize(M);
  // market sees truth with small noise + margin
  const mk=[tr.home,tr.draw,tr.away].map(p=>Math.max(.02,p*(0.95+r()*0.1))); const ms=mk.reduce((a,b)=>a+b,0);
  const margin=1.06; const odds=mk.map(p=>+(1/((p/ms)*margin)).toFixed(2));
  const base:any={id:"f"+i,league:"Liga",leagueId:"por.1",home:"Casa",away:"Fora",kickoff:"2099-01-01T18:00:00Z",phase:"pre",detail:"",homeScore:null,awayScore:null,formHome:hForm,formAway:aForm,model:{...res},modelRaw:{home:res.home,draw:res.draw,away:res.away},markets:calculateMarketProbabilities(M),homeXg:mhx,awayXg:max_,odds:{home:odds[0],draw:odds[1],away:odds[2]},book:"B",modelSource:"historical-strength",historicalMatches:60};
  base.consensus=computeMarketConsensus(base);
  const rep:any=runMatchAgents(base);
  const tops=(a:number,b:number,c:number)=>a>=b&&a>=c?"1":b>=c?"X":"2";
  if(tops(tr.home,tr.draw,tr.away)===out)oracle++;
  if(tops(1/odds[0],1/odds[1],1/odds[2])===out)fav++;
  const c=rep.agentConsensus; if(c){ if(c.topOutcome){topN++; if(c.topOutcome===out)topW++;} if(c.meetsThreshold75){consN++; if(c.topOutcome===out)consW++;}
    for(const v of c.votes){ if(v.status!=="executed"||v.vote==="neutro")continue; const e=st[v.id]??={n:0,w:0,conf:0,fam:v.family,reg:0,tp:0}; const tv={"1":tr.home,X:tr.draw,"2":tr.away} as any; e.reg+=Math.max(tr.home,tr.draw,tr.away)-tv[v.vote]; e.tp+=tv[v.vote]; e.n++; if(v.vote===out)e.w++; e.conf+=v.confidence; } }
}
console.log("oracle(argmax truth)",(oracle/N).toFixed(3),"market favourite",(fav/N).toFixed(3),"council top",(topW/topN).toFixed(3),`(${topN})`,"council>=75%",consN?(consW/consN).toFixed(3):"-",`(${consN})`);
for(const [id,e] of Object.entries(st).sort((a,b)=>b[1].reg/b[1].n-a[1].reg/a[1].n)) console.log(id.padEnd(34),"n="+String(e.n).padEnd(5),"regret="+(e.reg/e.n).toFixed(3),"trueP="+(e.tp/e.n).toFixed(3),"conf="+(e.conf/e.n).toFixed(3),"overconf="+(e.conf/e.n-e.tp/e.n).toFixed(3));
