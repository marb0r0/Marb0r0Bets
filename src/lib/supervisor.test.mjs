import test from "node:test";
import assert from "node:assert/strict";
import { superviseForecast } from "./supervisor.ts";
const metrics=[{market:"Over 2,5",observations:35,brier:0.16,logLoss:0.48,eligible:true}];
test("supervisor abstains on invalid distributions",()=>{const r=superviseForecast({match:"A vs B",forecast:{home:.8,draw:.8,away:.1},dataQuality:[],marketMetrics:metrics});assert.equal(r.decision,"abster");assert.equal(r.confidence,"baixa");});
test("supervisor abstains when data quality flags exist",()=>{const r=superviseForecast({match:"A vs B",forecast:{home:.5,draw:.3,away:.2},dataQuality:["forma insuficiente"],marketMetrics:metrics});assert.equal(r.decision,"abster");});
test("supervisor detects material model-market disagreement",()=>{const r=superviseForecast({match:"A vs B",forecast:{home:.55,draw:.25,away:.2},marketFair:{home:.2,draw:.25,away:.55},dataQuality:[],marketMetrics:metrics});assert.equal(r.disagreement,true);assert.equal(r.decision,"abster");});
test("confidence stays provisional below historical sample threshold",()=>{const r=superviseForecast({match:"A vs B",forecast:{home:.5,draw:.3,away:.2},dataQuality:[],marketMetrics:[{market:"BTTS",observations:12,brier:.17,logLoss:.4,eligible:false}]});assert.equal(r.decision,"observar");assert.equal(r.confidence,"provisória");});
test("only historically reliable markets with enough data and Brier <= 0.20 are trusted",()=>{const r=superviseForecast({match:"A vs B",forecast:{home:.5,draw:.3,away:.2},dataQuality:[],marketMetrics:metrics});assert.equal(r.decision,"acompanhar");assert.deepEqual(r.reliableMarkets.map(x=>x.market),["Over 2,5"]);});
test("minimum sample must be positive",()=>{assert.throws(()=>superviseForecast({match:"A vs B",forecast:null,dataQuality:[],marketMetrics:metrics,minimumSample:0}),RangeError);});

test("degraded markets are excluded from trusted markets and lower confidence",()=>{
 const r=superviseForecast({match:"A vs B",forecast:{home:.5,draw:.3,away:.2},dataQuality:[],marketMetrics:metrics,degradedMarkets:["Over 2,5"]});
 assert.equal(r.decision,"observar");
 assert.equal(r.confidence,"baixa");
 assert.deepEqual(r.reliableMarkets,[]);
 assert.deepEqual(r.degradedMarkets,["Over 2,5"]);
});

test("does not trust a market when Log Loss is poor despite acceptable Brier",()=>{
 const r=superviseForecast({match:"A vs B",forecast:{home:.5,draw:.3,away:.2},dataQuality:[],marketMetrics:[{market:"BTTS",observations:40,brier:.18,logLoss:.9,eligible:true}]});
 assert.equal(r.decision,"observar");
 assert.deepEqual(r.reliableMarkets,[]);
});
test("does not trust a market when Log Loss is missing",()=>{
 const r=superviseForecast({match:"A vs B",forecast:{home:.5,draw:.3,away:.2},dataQuality:[],marketMetrics:[{market:"BTTS",observations:40,brier:.18,logLoss:null,eligible:true}]});
 assert.equal(r.decision,"observar");
 assert.deepEqual(r.reliableMarkets,[]);
});
test("validates configurable quality limits",()=>{
 assert.throws(()=>superviseForecast({match:"A vs B",forecast:null,dataQuality:[],marketMetrics:metrics,maximumBrier:-.1}),RangeError);
 assert.throws(()=>superviseForecast({match:"A vs B",forecast:null,dataQuality:[],marketMetrics:metrics,maximumLogLoss:NaN}),RangeError);
});

test("explains why markets are not historically reliable",()=>{
 const r=superviseForecast({match:"A vs B",forecast:{home:.5,draw:.3,away:.2},dataQuality:[],marketMetrics:[
  {market:"Amostra curta",observations:12,brier:.15,logLoss:.4,eligible:false},
  {market:"Brier elevado",observations:40,brier:.25,logLoss:.4,eligible:true},
  {market:"Log Loss elevado",observations:40,brier:.18,logLoss:.8,eligible:true},
  {market:"Sem Log Loss",observations:40,brier:.18,logLoss:null,eligible:true}
 ]});
 assert.deepEqual(r.unreliableMarkets.map(x=>x.market),["Amostra curta","Brier elevado","Log Loss elevado","Sem Log Loss"]);
 assert.match(r.unreliableMarkets[0].reason,/Amostra insuficiente/);
 assert.match(r.unreliableMarkets[1].reason,/Brier Score acima/);
 assert.match(r.unreliableMarkets[2].reason,/Log Loss acima/);
 assert.match(r.unreliableMarkets[3].reason,/Log Loss ausente/);
});

test("provides structured audit checklist, disagreement severity, and conservative stake cap",()=>{
  const r=superviseForecast({
    match:"A vs B",
    forecast:{home:0.55,draw:0.25,away:0.20},
    marketFair:{home:0.50,draw:0.28,away:0.22},
    dataQuality:[],
    marketMetrics:[{market:"1X2",observations:65,brier:0.16,logLoss:0.49,eligible:true}]
  });
  assert.equal(r.decision,"acompanhar");
  assert.equal(r.disagreementSeverity,"nenhuma");
  assert.equal(r.recommendedMaxStakePct,3);
  assert.ok(r.totalVariationDistance!==null&&r.totalVariationDistance<0.1);
  assert.equal(r.auditChecklist.length,5);
  assert.ok(r.auditChecklist.every(item=>item.passed));
});

