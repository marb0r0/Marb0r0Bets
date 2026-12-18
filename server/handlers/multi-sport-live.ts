// @ts-nocheck
import {normalizeSportsApiFixtures} from "../../src/lib/multi-sport.ts";

export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"method_not_allowed"});}
 const key=process.env.SPORTS_API_KEY;
 if(!key){res.setHeader("Cache-Control","no-store");return res.status(503).json({error:"missing_free_key",provider:"SportsAPI",events:[]});}
 try{
  const upstream=await fetch("https://api.sportsapi.app/v2/livescores",{headers:{Authorization:"Bearer "+key,Accept:"application/json"},signal:AbortSignal.timeout(10000)});
  const payload=await upstream.json();
  if(!upstream.ok){res.setHeader("Cache-Control","no-store");return res.status(upstream.status===429?429:502).json({error:"sportsapi_upstream_error",provider:"SportsAPI",events:[]});}
  const events=normalizeSportsApiFixtures((Array.isArray(payload.data)?payload.data:[]).filter(row=>row&&["handball","futsal"].includes(row.sport)));
  res.setHeader("Cache-Control","public, s-maxage=1800, stale-while-revalidate=1800");
  return res.status(200).json({events,generatedAt:new Date().toISOString(),provider:"SportsAPI"});
 }catch{res.setHeader("Cache-Control","no-store");return res.status(502).json({error:"sportsapi_unavailable",provider:"SportsAPI",events:[]});}
}
