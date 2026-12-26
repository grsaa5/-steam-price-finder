import {combos} from "./combo.mjs";
import {search} from "./search.mjs";
// Phase 1: regional Steam price probe. No API key required.
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const headers = {"Access-Control-Allow-Origin":"*","Cache-Control":"no-store"};
    const json = (data,status=200) => Response.json(data,{status,headers});
    if(request.method !== "GET") return json({error:"Method not allowed"},405);
    if(url.pathname === "/" || url.pathname === "/health") return json({service:"steam-price-api",version:"0.3.0"});
    if(url.pathname === "/api/combos") { const response=await search(url,json); if(!response.ok)return response; const data=await response.json(); const budget=Number(url.searchParams.get("max")); return json({...data,games:undefined,budget,combos:combos(data.games,budget),optimality:"bounded search; not guaranteed globally optimal"}); }
    if(url.pathname === "/api/search") return search(url,json);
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
