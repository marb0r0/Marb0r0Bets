import test from "node:test";
import assert from "node:assert/strict";
import { fetchCompetitionTeams, fetchTeamSquad } from "./team-data.ts";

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
