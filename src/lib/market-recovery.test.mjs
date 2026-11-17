import test from "node:test";
import assert from "node:assert/strict";
import { getMarketRecoveryStatuses } from "./calibration.ts";

const row=(kickoff,probability,outcome,league="Liga A")=>({
  league,kickoff,markets:{"Over 2,5":{probability,outcome}}
});
const windows=(baseline,middle,recent,league="Liga A")=>{
  const at=(offset)=>{const date=new Date(Date.UTC(2026,0,1+offset));return date.toISOString().slice(0,10);};
  const block=(offset,probability,outcome)=>Array.from({length:30},(_,i)=>row(at(offset+i),probability,outcome,league));
  return [...block(0,baseline,true),...block(30,middle,false),...block(60,recent,true)];
};

test("restores a market only after a full recovery window improves both scores near baseline",()=>{
  const [status]=getMarketRecoveryStatuses(windows(.9,.9,.9),{windowSize:30,minimumSample:20});
  assert.equal(status.status,"recovered");
  assert.equal(status.baselineObservations,30);
  assert.equal(status.recoveryObservations,30);
});

test("keeps a market suspended when the recovery window has not improved",()=>{
  const [status]=getMarketRecoveryStatuses(windows(.9,.9,.1),{windowSize:30,minimumSample:20});
  assert.equal(status.status,"recovering");
});

test("does not infer recovery without three complete chronological windows",()=>{
  const records=windows(.9,.9,.9).slice(0,59);
  assert.deepEqual(getMarketRecoveryStatuses(records,{windowSize:30,minimumSample:20}),[]);
});

test("does not mix competitions when assessing recovery",()=>{
  const records=windows(.9,.9,.9);
  records.push(...windows(.9,.9,.1,"Liga B"));
  const statuses=getMarketRecoveryStatuses(records,{windowSize:30,minimumSample:20});
  assert.equal(statuses.find(item=>item.league==="Liga A")?.status,"recovered");
  assert.equal(statuses.find(item=>item.league==="Liga B")?.status,"recovering");
});

test("validates window and sample options",()=>{
  assert.throws(()=>getMarketRecoveryStatuses([],{windowSize:0}),RangeError);
  assert.throws(()=>getMarketRecoveryStatuses([],{windowSize:2,minimumSample:3}),RangeError);
});
