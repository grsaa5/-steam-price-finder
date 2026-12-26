import {combos} from "./combo.mjs";
import {search} from "./search.mjs";
// Phase 1: regional Steam price probe. No API key required.
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const headers = {"Access-Control-Allow-Origin":"*","Cache-Control":"no-store"};
    const json = (data,status=200) => Response.json(data,{status,headers});
    if(request.method !== "GET") return json({error:"Method not allowed"},405);
    if(url.pathname === "/" || url.pathname === "/health") return json({service:"steam-price-api",version:"0.4.2"});
    if(url.pathname === "/api/combos") { const response=await search(url,json); if(!response.ok)return response; const data=await response.json(); const budget=Number(url.searchParams.get("max")); return json({...data,games:undefined,budget,combos:combos(data.games,budget),optimality:"bounded search; not guaranteed globally optimal"}); }
    if(url.pathname === "/api/search") return search(url,json);
    if(url.pathname === "/api/reviews") {
      const id=url.searchParams.get("id")||"";
      if(!/^[1-9][0-9]{0,9}$/.test(id)) return json({error:"Invalid id"},400);
      try {
        const endpoint=new URL("https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/");
        endpoint.searchParams.set("input_json",JSON.stringify({appid:Number(id),languages:["all"],filter:0,day_range:0,review_type:0,purchase_type:0,num_per_page:1,cursor:"*"}));
        const r=await fetch(endpoint,{signal:AbortSignal.timeout(10000),cf:{cacheEverything:true,cacheTtlByStatus:{"200":900,"400-599":0}}});
        if(!r.ok) return json({error:"Steam reviews unavailable",upstreamStatus:r.status},r.status===429?503:502);
        let p; try { p=await r.json(); } catch { return json({error:"Steam returned non-JSON review data",upstreamStatus:r.status,contentType:r.headers.get("content-type")},502); } const q=(p.response??p).query_summary;
        if(!q || !Number.isSafeInteger(q.total_reviews)||!Number.isSafeInteger(q.total_positive)||q.total_positive<0||q.total_positive>q.total_reviews) return json({error:"Invalid review data"},502);
        const n=q.total_reviews,k=q.total_positive;
        const score=n?Math.round(100*(k+10)/(n+20)):null;
        return json({id:Number(id),score,positive:k,total:n,positivePercent:n?Math.round(100*k/n):null,method:"Bayesian adjusted positive review ratio: 100*(positive+10)/(total+20); neutral prior of 20 reviews",source:"Steam IUserReviewsService.GetAppReviews; Steam purchases; all languages",label:q.review_score_desc});
      } catch(e) {console.error("Steam reviews failure",e.name,e.message); return json({error:"Steam reviews request failed",reason:e.name==="TimeoutError"||e.name==="AbortError"?"timeout":"upstream fetch or processing exception",exception:e.name},502);}
    }
    if(url.pathname !== "/api/game") return json({error:"Not found"},404);
    const id = url.searchParams.get("id") || "";
    const region = (url.searchParams.get("region") || "SA").toUpperCase();
    if(!/^[1-9][0-9]{0,9}$/.test(id) || !/^[A-Z]{2}$/.test(region)) return json({error:"Invalid id or region"},400);
    const upstream = new URL("https://store.steampowered.com/api/appdetails");
    upstream.search = new URLSearchParams({appids:id,cc:region.toLowerCase(),l:"english"}).toString();
    try {
      const response = await fetch(upstream,{signal:AbortSignal.timeout(10000),cf:{cacheEverything:true,cacheTtlByStatus:{"200":300,"400-599":0}}});
      if(!response.ok) return json({error:"Steam upstream error",upstreamStatus:response.status},502);
      const payload = await response.json();
      const game = payload[id]?.data;
      if(!payload[id]?.success || !game) return json({error:"Game unavailable"},404);
      const p = game.price_overview;
      return json({id:Number(id),name:game.name,type:game.type,image:game.header_image,region,storeUrl:"https://store.steampowered.com/app/"+id+"/",free:game.is_free===true,price:p?{currency:p.currency,initial:p.initial,final:p.final,discount:p.discount_percent,formatted:p.final_formatted}:null,source:"Steam Store appdetails",retrievedAt:new Date().toISOString()});
    } catch(e) { return json({error:"Steam request failed"},502); }
  }
};
