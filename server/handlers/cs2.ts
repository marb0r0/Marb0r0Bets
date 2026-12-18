// @ts-nocheck
import {normalizeCs2Upcoming} from "../../src/lib/multi-sport.ts";

export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"method_not_allowed"});}
 const key=process.env.GGSCORE_API_KEY;
 if(!key){res.setHeader("Cache-Control","no-store");return res.status(503).json({error:"missing_free_key",provider:"GGScore",events:[]});}
 // GGScore's free tier is limited to 3 requests/day; cache this endpoint for 12 hours.
 try{
  const upstream=await fetch("https://ggscore.net/api/v2/upcoming_matches?page=1&limit=100",{headers:{"X-API-Key":key,Accept:"application/json"},signal:AbortSignal.timeout(10000)});
  const payload=await upstream.json();
  if(!upstream.ok){res.setHeader("Cache-Control","no-store");return res.status(upstream.status===429?429:502).json({error:"ggscore_upstream_error",provider:"GGScore",events:[]});}
  const events=normalizeCs2Upcoming(payload);
  res.setHeader("Cache-Control","public, s-maxage=43200, stale-while-revalidate=43200");
  return res.status(200).json({events,generatedAt:new Date().toISOString(),provider:"GGScore",liveScores:false});
 }catch{res.setHeader("Cache-Control","no-store");return res.status(502).json({error:"ggscore_unavailable",provider:"GGScore",events:[]});}
}
