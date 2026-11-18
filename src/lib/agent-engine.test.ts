import test from "node:test";
import assert from "node:assert/strict";
import {runMatchAgents} from "./agent-engine.ts";
const base={id:"1",league:"Liga",leagueId:"por.1",home:"Casa",away:"Fora",kickoff:"2099-01-01T18:00:00Z",phase:"pre",detail:"",homeScore:null,awayScore:null,formHome:"WWWDW",formAway:"WDDWL",model:{home:.8,draw:.1,away:.1,over25:.6,btts:.4},modelRaw:{home:.8,draw:.1,away:.1},markets:[{name:"1",probability:.8,group:"Resultado"},{name:"X2",probability:.2,group:"Dupla hipótese"}],homeXg:2,awayXg:.5,odds:{home:1.5,draw:5,away:7},book:"Book",modelSource:"historical-strength",historicalMatches:30,historicalHomeMatches:15,historicalAwayMatches:15};
test("form-only forecasts never receive moderate confidence",()=>{const report=runMatchAgents({...base,modelSource:"recent-form",historicalMatches:0});assert.equal(report.forecastAvailable,true);assert.equal(report.confidence,"baixa");assert.ok(report.dataQuality.some(reason=>reason.includes("Confiança limitada")));});
test("20 historical matches are not enough for moderate confidence",()=>{const report=runMatchAgents({...base,historicalMatches:20});assert.equal(report.confidence,"baixa");});
test("moderate confidence requires at least 30 historical matches, usable odds and coherent markets",()=>{const report=runMatchAgents(base);assert.equal(report.forecastAvailable,true);assert.equal(report.confidence,"moderada");});
test("incoherent market probabilities force low confidence",()=>{const report=runMatchAgents({...base,markets:[{name:"1",probability:.8,group:"Resultado"},{name:"X2",probability:.4,group:"Dupla hipótese"}]});assert.equal(report.confidence,"baixa");assert.equal(report.marketAudit.status,"warning");});
test("missing odds force low confidence even with sufficient history",()=>{const report=runMatchAgents({...base,odds:null});assert.equal(report.confidence,"baixa");});

test("a form-only forecast may be displayed but cannot become a value recommendation",()=>{const report=runMatchAgents({...base,modelSource:"recent-form",historicalMatches:0});assert.equal(report.forecastAvailable,true);assert.equal(report.confidence,"baixa");assert.equal(report.decision,"observar");});
test("insufficient historical sample cannot produce a value recommendation",()=>{const report=runMatchAgents({...base,historicalMatches:20});assert.equal(report.confidence,"baixa");assert.equal(report.decision,"observar");});
