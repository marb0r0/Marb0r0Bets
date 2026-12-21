import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchCompetitionTeams,
  fetchCompetitionStandings,
  fetchTeamSquad,
  fetchPlayerStatistics,
  fetchTeamSeasonStatistics,
  resetTeamDataCacheForTests,
} from "./team-data.ts";

test.beforeEach(() => {
  resetTeamDataCacheForTests();
});

test("loads and normalizes ESPN competition teams", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /soccer\/por\.1\/teams/);
    return new Response(JSON.stringify({sports:[{leagues:[{teams:[
      {team:{id:"101",displayName:"Clube A",abbreviation:"CA",logos:[{href:"https://img.test/a.png"}]}},
      {team:{id:"102",displayName:"Clube B"}}
    ]}]}]}), {status:200,headers:{"content-type":"application/json"}});
  };
  try {
    const result = await fetchCompetitionTeams("por.1");
    assert.equal(result.items.length,2);
    assert.equal(result.items[0].name,"Clube A");
    assert.equal(result.items[0].logo,"https://img.test/a.png");
    assert.equal(result.warning,null);
  } finally { globalThis.fetch = previous; }
});

test("loads roster fields and deduplicates players", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /soccer\/por\.1\/teams\/101\/roster/);
    return new Response(JSON.stringify({athletes:[
      {id:"1",fullName:"Jogador Um",jersey:"9",age:24,position:{displayName:"Avançado"},nationality:"Portugal",displayHeight:"1,80 m",headshot:{href:"https://img.test/p.png"}},
      {id:"1",fullName:"Jogador Um",jersey:"9"}
    ]}), {status:200,headers:{"content-type":"application/json"}});
  };
  try {
    const result = await fetchTeamSquad("por.1","101");
    assert.equal(result.items.length,1);
    assert.equal(result.items[0].position,"Avançado");
    assert.equal(result.items[0].age,24);
    assert.equal(result.items[0].nationality,"Portugal");
  } finally { globalThis.fetch = previous; }
});

test("rejects malformed competition and team identifiers", async () => {
  await assert.rejects(() => fetchCompetitionTeams("../bad"), /inválido/);
  await assert.rejects(() => fetchTeamSquad("por.1","abc"), /inválida/);
});

test("reports upstream errors without inventing team data", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => new Response("unavailable",{status:503});
  try { await assert.rejects(() => fetchCompetitionTeams("por.1"), /503/); }
  finally { globalThis.fetch = previous; }
});

test("parses every published competition table statistic and keeps groups separate", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /apis\/v2\/sports\/soccer\/eng\.1\/standings/);
    return new Response(JSON.stringify({
      season:{displayName:"2026-27"},
      children:[
        {name:"Premier League",standings:{entries:[
          {team:{id:"1",displayName:"Team A"},stats:[
            {name:"gamesPlayed",displayValue:"10"},{name:"wins",displayValue:"7"},
            {name:"points",displayValue:"22"},{name:"goalDifference",displayValue:"+12"}
          ]}
        ]}}
      ]
    }),{status:200,headers:{"content-type":"application/json"}});
  };
  try {
    const result=await fetchCompetitionStandings("eng.1");
    assert.equal(result.season,"2026-27");
    assert.equal(result.items.length,1);
    assert.equal(result.items[0].group,"Premier League");
    assert.equal(result.items[0].stats.gamesPlayed,"10");
    assert.equal(result.items[0].stats.goalDifference,"+12");
  } finally { globalThis.fetch=previous; }
});

test("reads player position from nested and string ESPN shapes", async () => {
  const previous=globalThis.fetch;
  globalThis.fetch=async()=>new Response(JSON.stringify({athletes:[
    {id:"10",fullName:"Player A",position:"Avançado"},
    {id:"11",fullName:"Player B",position:{type:{displayName:"Defesa"}}}
  ]}),{status:200,headers:{"content-type":"application/json"}});
  try {
    const result=await fetchTeamSquad("por.1","101");
    assert.equal(result.items.find(x=>x.id==="10")?.position,"Avançado");
    assert.equal(result.items.find(x=>x.id==="11")?.position,"Defesa");
  } finally {globalThis.fetch=previous;}
});

test("loads published individual player statistics and handles missing values", async () => {
  const previous=globalThis.fetch;
  globalThis.fetch=async(url)=>{
    assert.match(String(url),/athletes\/123\/statistics/);
    return new Response(JSON.stringify({categories:[
      {displayName:"Ofensiva",stats:[
        {name:"goals",displayName:"Golos",displayValue:"8"},
        {name:"assists",displayName:"Assistências",displayValue:"4"},
        {name:"appearances",displayName:"Jogos",displayValue:"21"}
      ]}
    ]}),{status:200,headers:{"content-type":"application/json"}});
  };
  try {
    const result=await fetchPlayerStatistics("por.1","123");
    assert.equal(result.items.length,3);
    assert.equal(result.items.find(x=>x.name==="Golos")?.value,"8");
    assert.equal(result.warning,null);
  } finally {globalThis.fetch=previous;}
});

test("aggregates team statistics only from completed matches with available summaries", async () => {
  const previous=globalThis.fetch;
  const calls=[];
  globalThis.fetch=async(url)=>{
    const value=String(url);calls.push(value);
    if(value.includes("/schedule?season=2026")) return new Response(JSON.stringify({events:[
      {id:"1",date:"2026-10-01",status:{type:{state:"post",completed:true}}},
      {id:"2",date:"2026-10-02",status:{type:{state:"pre",completed:false}}},
      {id:"3",date:"2026-09-20",status:{type:{state:"post",completed:true}}}
    ]}),{status:200,headers:{"content-type":"application/json"}});
    if(value.includes("event=1")) return new Response(JSON.stringify({boxscore:{teams:[
      {team:{id:"101"},statistics:[
        {name:"totalShots",displayName:"Remates",displayValue:"12"},
        {name:"possessionPct",displayName:"Posse de bola",displayValue:"60%"}
      ]}
    ]}}),{status:200,headers:{"content-type":"application/json"}});
    if(value.includes("event=3")) return new Response(JSON.stringify({boxscore:{teams:[
      {team:{id:"101"},statistics:[
        {name:"totalShots",displayName:"Remates",displayValue:"8"},
        {name:"possessionPct",displayName:"Posse de bola",displayValue:"40%"}
      ]}
    ]}}),{status:200,headers:{"content-type":"application/json"}});
    throw new Error("Unexpected endpoint "+value);
  };
  try {
    const result=await fetchTeamSeasonStatistics("por.1","101",2026,10);
    assert.equal(result.matchesSampled,2);
    assert.equal(result.items.find(x=>x.name==="Remates")?.average,10);
    assert.equal(result.items.find(x=>x.name==="Posse de bola")?.average,50);
    assert.equal(calls.some(url=>url.includes("event=2")),false);
  } finally {globalThis.fetch=previous;}
});

test("rejects invalid team-season statistic parameters", async () => {
  await assert.rejects(()=>fetchTeamSeasonStatistics("por.1","bad",2026),/inválida/);
  await assert.rejects(()=>fetchTeamSeasonStatistics("por.1","101",2026,0),/inválido/);
});

test("reuses fresh competition team cache and coalesces concurrent requests", async () => {
  const previous = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount++;
    await new Promise((r) => setTimeout(r, 15));
    return new Response(
      JSON.stringify({
        sports: [{ leagues: [{ teams: [{ team: { id: "101", displayName: "Clube Cache" } }] }] }],
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };
  try {
    const [r1, r2] = await Promise.all([
      fetchCompetitionTeams("por.1"),
      fetchCompetitionTeams("por.1"),
    ]);
    assert.equal(fetchCount, 1);
    assert.equal(r1.items[0].name, "Clube Cache");
    assert.equal(r2.items[0].name, "Clube Cache");

    const r3 = await fetchCompetitionTeams("por.1");
    assert.equal(fetchCount, 1);
    assert.equal(r3.items[0].name, "Clube Cache");
  } finally {
    globalThis.fetch = previous;
  }
});

test("standings show the usual columns in order and hide ESPN internals",async()=>{
  const {standingColumns}=await import("./team-data.ts");
  const cols=standingColumns([{stats:{gamesPlayed:"14",losses:"0",pointDifferential:"+25",points:"40",pointsAgainst:"9",pointsFor:"34",ties:"1",wins:"13",advanced:"0",deductions:"0",ppg:"0",rank:"1",rankChange:"0",overall:"13-1-0"}}]);
  assert.deepEqual(cols.map(c=>c.short),["#","J","V","E","D","GM","GS","DG","Pts"]);
  assert.deepEqual(standingColumns([{stats:{custom:"1"}}]).map(c=>c.key),["custom"]);
});
