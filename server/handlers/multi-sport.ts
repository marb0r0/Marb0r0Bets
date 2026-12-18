// @ts-nocheck
import {normalizeSportsApiFixtures} from "../../src/lib/multi-sport.ts";

export default async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"method_not_allowed"});}
 const params=new URL(req.url||"/","https://marb0r0-bets.vercel.app").searchParams;
 const sport=params.get("sport"),date=params.get("date");
 if(!["handball","futsal"].includes(sport)||!/^\d{4}-\d{2}-\d{2}$/.test(date||""))return res.status(400).json({error:"invalid_sport_or_date"});
 const key=process.env.SPORTS_API_KEY;
 if(!key){res.setHeader("Cache-Control","no-store");return res.status(503).json({error:"missing_free_key",provider:"SportsAPI",events:[]});}
 try{
  const url="https://api.sportsapi.app/v2/fixtures?date="+encodeURIComponent(date)+"&sport="+encodeURIComponent(sport)+"&page=0";
  const upstream=await fetch(url,{headers:{Authorization:"Bearer "+key,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
  const payload=await upstream.json();
  if(!upstream.ok){res.setHeader("Cache-Control","no-store");return res.status(upstream.status===429?429:502).json({error:"sportsapi_upstream_error",provider:"SportsAPI",events:[]});}
  const events=normalizeSportsApiFixtures(payload.data,sport);
  res.setHeader("Cache-Control","public, s-maxage=21600, stale-while-revalidate=21600");
  return res.status(200).json({events,generatedAt:new Date().toISOString(),provider:"SportsAPI",sport});
 }catch{res.setHeader("Cache-Control","no-store");return res.status(502).json({error:"sportsapi_unavailable",provider:"SportsAPI",events:[]});}
}
