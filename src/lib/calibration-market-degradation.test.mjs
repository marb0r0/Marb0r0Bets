import test from "node:test";
import assert from "node:assert/strict";
import { getMarketDegradationAlerts } from "./calibration.ts";

function windowRecords(league, startDay, outcome, count=4) {
  return Array.from({length:count},(_,index)=>({
    league,
    kickoff:new Date(Date.UTC(2026,0,startDay+index)).toISOString(),
    markets:{"Over 2,5":{probability:0.8,outcome}}
  }));
}

test("detects material deterioration between consecutive windows",()=>{
  const records=[...windowRecords("Liga A",1,true),...windowRecords("Liga A",5,false)];
  const alerts=getMarketDegradationAlerts(records,{windowSize:4,minimumSample:4});
  assert.equal(alerts.length,1);
  assert.equal(alerts[0].degraded,true);
  assert.ok(alerts[0].brierDelta>0.5);
  assert.ok(alerts[0].logLossDelta>0.8);
});

test("does not mix competitions and ignores insufficient windows",()=>{
  const records=[
    ...windowRecords("Liga A",1,true),
    ...windowRecords("Liga A",5,false),
    ...windowRecords("Liga B",1,true,3),
    ...windowRecords("Liga B",5,false,3)
  ];
  const alerts=getMarketDegradationAlerts(records,{windowSize:4,minimumSample:4});
  assert.equal(alerts.length,1);
  assert.equal(alerts[0].league,"Liga A");
});

test("does not flag stable or improving performance",()=>{
  const records=[...windowRecords("Liga A",1,false),...windowRecords("Liga A",5,false)];
  const alerts=getMarketDegradationAlerts(records,{windowSize:4,minimumSample:4});
  assert.equal(alerts[0].degraded,false);
});

test("validates degradation thresholds and window parameters",()=>{
  assert.throws(()=>getMarketDegradationAlerts([],{windowSize:0}),RangeError);
  assert.throws(()=>getMarketDegradationAlerts([],{windowSize:4,minimumSample:5}),RangeError);
  assert.throws(()=>getMarketDegradationAlerts([],{brierIncrease:-1}),RangeError);
});
