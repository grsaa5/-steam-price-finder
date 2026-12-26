import {html} from "./ui.mjs";
import {collect,catalog} from "./catalog.mjs";
import {combos} from "./combo.mjs";
import {search} from "./search.mjs";
// Phase 1: regional Steam price probe. No API key required.
export default {
  async scheduled(event,env,ctx) { ctx.waitUntil(collect(this,env)); },
  async fetch(request,env) {
    const url = new URL(request.url);
    const headers = {"Access-Control-Allow-Origin":"*","Cache-Control":"no-store"};
    const json = (data,status=200) => Response.json(data,{status,headers});
    if(request.method !== "GET") return json({error:"Method not allowed"},405);
    if(url.pathname === "/app" || url.pathname === "/app/") return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-cache","X-Content-Type-Options":"nosniff"}});
    if(url.pathname === "/" || url.pathname === "/health") return json({service:"steam-price-api",version:"0.12.0"});
    if(["/api/catalog","/api/catalog/status","/api/history"].includes(url.pathname)) return catalog(url,env?.DB,json);
    if(url.pathname === "/api/budget") {
      const region=(url.searchParams.get("region")||"SA").toUpperCase(), display=(url.searchParams.get("currency")||"SAR").toUpperCase(), amount=Number(url.searchParams.get("budget")), minScore=Number(url.searchParams.get("minScore")||0), count=Number(url.searchParams.get("count")||5);
      const currencies={SA:"SAR",US:"USD",UA:"UAH",AR:"USD",TR:"USD",IN:"INR",BR:"BRL",GB:"GBP",DE:"EUR",JP:"JPY",CA:"CAD",AU:"AUD",AE:"AED",KW:"KWD",QA:"QAR",PL:"PLN",KR:"KRW",MX:"MXN",CN:"CNY",KZ:"KZT",ID:"IDR",PH:"PHP",TH:"THB",VN:"VND"};
      const local=currencies[region];
      if(!local||! /^[A-Z]{3}$/.test(display)||!Number.isFinite(amount)||amount<=0||amount>100000||!Number.isFinite(minScore)||minScore<0||minScore>100||!Number.isInteger(count)||count<1||count>10)return json({error:"Invalid budget parameters"},400);
      let rate=1;
      if(local!==display){try{const r=await fetch("https://open.er-api.com/v6/latest/"+display,{signal:AbortSignal.timeout(8000),cf:{cacheEverything:true,cacheTtl:3600}});const p=await r.json();rate=p.result==="success"&&p.base_code===display?p.rates?.[local]:null;}catch{rate=null;}}
      if(!Number.isFinite(rate)||rate<=0)return json({error:"Exchange rate unavailable"},503);
      const budget=Math.floor(amount*rate*100);
      const target=new URL("/api/search",url);target.search=new URLSearchParams({region,max:String(budget),q:url.searchParams.get("q")||"",pages:"4",start:url.searchParams.get("start")||"0"});
      let stored=[];if(env?.DB){try{const r=await env.DB.prepare("SELECT g.id,g.name,g.image,p.currency,p.final,p.initial,p.discount,r.score,r.total FROM prices p JOIN games g ON g.id=p.game_id LEFT JOIN reviews r ON r.game_id=g.id WHERE p.region=? AND p.final>0 AND p.final<=? AND p.observed_at>=? AND instr(lower(g.name),lower(?))>0 AND (?=0 OR r.score>=?) ORDER BY COALESCE(r.score,0) DESC,p.final ASC LIMIT 250").bind(region,budget,new Date(Date.now()-86400000).toISOString(),url.searchParams.get("q")||"",minScore,minScore).all();stored=r.results.map(g=>({id:g.id,name:g.name,image:g.image,price:{currency:g.currency,final:g.final,initial:g.initial,discount:g.discount},score:g.score,reviews:g.total,convertedPrice:Math.round(g.final/rate)/100,priceSource:"Stored Steam appdetails"}));}catch(e){console.error("Budget catalog query",e.message);}}
      const response=await search(target,json);if(!response.ok&&!stored.length)return response;
      const data=response.ok?await response.json():{games:[]}, candidates=[...new Map([...[...data.games].sort((a,b)=>b.price.final-a.price.final).slice(0,12),...[...data.games].sort((a,b)=>a.price.final-b.price.final).slice(0,12)].map(g=>[g.id,g])).values()], evaluated=[];
      for(let i=0;i<candidates.length;i+=2){evaluated.push(...await Promise.all(candidates.slice(i,i+2).map(async g=>{const u=new URL("/api/reviews",url);u.searchParams.set("id",g.id);try{const priceUrl=new URL("/api/game",url);priceUrl.search=new URLSearchParams({id:g.id,region});const pr=await this.fetch(new Request(priceUrl));const verified=await pr.json();if(!pr.ok||verified.type!=="game"||!verified.price||verified.price.currency!==local||verified.price.final<=0||verified.price.final>budget)return null;g={...g,price:verified.price,priceSource:"Steam Store appdetails"};const r=await this.fetch(new Request(u));const p=await r.json();return {...g,score:r.ok?p.score:null,reviews:r.ok?p.total:null,reviewError:r.ok?null:p.error,upstreamStatus:p.upstreamStatus??null,convertedPrice:Math.round(g.price.final/rate)/100};}catch{return null;}})));}
      const verifiedLive=evaluated.filter(Boolean);
      const combined=[...new Map([...stored,...verifiedLive].map(g=>[g.id,g])).values()];
      const eligible=combined.filter(g=>minScore===0||g.score!==null&&g.score>=minScore);
      let states=new Map([["0:0",{total:0,games:[],quality:0}]]);
      for(const g of eligible){const next=new Map(states);for(const state of states.values()){const total=state.total+g.price.final,n=state.games.length+1;if(total>budget||n>count)continue;const key=n+":"+total,quality=state.quality+(g.score??0);if(!next.has(key)||next.get(key).quality<quality)next.set(key,{total,games:[...state.games,g],quality});}states=next.size>3000?new Map([...next].sort((a,b)=>b[1].games.length-a[1].games.length||b[1].quality-a[1].quality||a[1].total-b[1].total).slice(0,3000)):next;}
      const recommendations=[...states.values()].filter(x=>x.games.length).sort((a,b)=>b.games.length-a.games.length||b.quality-a.quality||b.total-a.total).slice(0,10).map(x=>({...x,convertedTotal:Math.round(x.total/rate)/100,remaining:Math.round((amount-x.total/100/rate)*100)/100}));
      return json({region,localCurrency:local,displayCurrency:display,budget:amount,localBudgetMinor:budget,rate,coverage:"Recent verified catalog prices plus independently verified live Steam prices; bounded optimization",catalogCandidates:stored.length,evaluated:combined.length,reviewFailures:verifiedLive.filter(x=>x.reviewError).length,unrated:verifiedLive.filter(x=>x.score===null&&!x.reviewError).length,eligibleCount:eligible.length,requestedCount:count,fullCountAvailable:recommendations.some(x=>x.games.length===count),reviewDiagnostics:verifiedLive.filter(x=>x.reviewError).map(x=>({id:x.id,error:x.reviewError,status:x.upstreamStatus})),recommendations});
    }
    if(url.pathname === "/api/regions") return json({regions:["SA","US","UA","AR","TR","IN","BR","CN","JP","KZ","GB","DE","CA","AU","MX","PL","ID","PH","TH","VN"]});
    if(url.pathname === "/api/compare") {
      const id=url.searchParams.get("id")||"";
      const regions=[...new Set((url.searchParams.get("regions")||"SA,US,UA,AR,TR,IN,BR").toUpperCase().split(",").map(x=>x.trim()))];
      if(!/^[1-9][0-9]{0,9}$/.test(id)||regions.length>20||regions.some(x=>! /^[A-Z]{2}$/.test(x))) return json({error:"Invalid id or regions; maximum 20"},400);
      const results=[];
      for(let i=0;i<regions.length;i+=5) {
        results.push(...await Promise.all(regions.slice(i,i+5).map(async region=>{
          const target=new URL("/api/game",url);
          target.search=new URLSearchParams({id,region}).toString();
          const response=await this.fetch(new Request(target));
          const data=await response.json();
          return response.ok?{...data,status:data.free?"free":data.price?"priced":"price_unknown"}:{region,status:response.status===404?"unavailable_or_unknown":"upstream_error",error:data.error};
        })));
      }
      const display=(url.searchParams.get("currency")||"SAR").toUpperCase();
      if(!/^[A-Z]{3}$/.test(display))return json({error:"Invalid display currency"},400);
      let fx=null;
      try {
        const res=await fetch("https://open.er-api.com/v6/latest/"+display,{signal:AbortSignal.timeout(8000),cf:{cacheEverything:true,cacheTtlByStatus:{"200":3600,"400-599":0}}});
        if(res.ok){const p=await res.json();if(p.result==="success"&&p.base_code===display)fx=p;}
      }catch{}
      for(const item of results){
        const rate=item.price?.currency===display?1:fx?.rates?.[item.price?.currency];
        item.convertedPrice=item.status==="free"?0:Number.isFinite(rate)&&rate>0&&Number.isSafeInteger(item.price?.final)?Math.round(item.price.final/rate)/100:null;
      }
      const ranked=results.filter(x=>x.convertedPrice!==null).sort((a,b)=>a.convertedPrice-b.convertedPrice);
      const reference=results.find(x=>x.region===(url.searchParams.get("reference")||"SA").toUpperCase());
      for(const item of results)item.savingsPercent=reference?.convertedPrice>0&&item.convertedPrice!==null?Math.round(10000*(1-item.convertedPrice/reference.convertedPrice))/100:null;
      return json({id:Number(id),results,displayCurrency:display,ranking:ranked.map(x=>x.region),cheapest:ranked[0]?.region??null,exchangeRates:fx?{source:"ExchangeRate-API",updatedAt:fx.time_last_update_utc}:null,method:"Independent Steam country requests; approximate currency conversion",coverage:"Requested countries only; purchase eligibility not verified; excludes payment fees"});

    }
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
