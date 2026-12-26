const regions={SA:"SAR",US:"USD",GB:"GBP",DE:"EUR",JP:"JPY",CA:"CAD",AU:"AUD",BR:"BRL",AE:"AED",KW:"KWD",QA:"QAR",PL:"PLN",IN:"INR",KR:"KRW",MX:"MXN",TR:"USD",AR:"USD",UA:"UAH",CN:"CNY",KZ:"KZT",ID:"IDR",PH:"PHP",TH:"THB",VN:"VND"};
export async function search(url,json){
 const region=(url.searchParams.get("region")||"SA").toUpperCase(), currency=regions[region];
 const max=Number(url.searchParams.get("max")), min=Number(url.searchParams.get("min")||0);
 const term=(url.searchParams.get("q")||"").trim().slice(0,100);
 if(!currency||!url.searchParams.has("max")||!Number.isSafeInteger(max)||!Number.isSafeInteger(min)||min<0||max<min||max>100000000)return json({error:"Invalid region or integer price range"},400);
 const endpoint=new URL("https://store.steampowered.com/api/featuredcategories");
 endpoint.search=new URLSearchParams({cc:region.toLowerCase(),l:"english"});
 try{
 const res=await fetch(endpoint,{signal:AbortSignal.timeout(10000),cf:{cacheEverything:true,cacheTtlByStatus:{"200":300,"400-599":0}}});
 if(!res.ok)return json({error:"Steam discovery unavailable",upstreamStatus:res.status},502);
 const data=await res.json(), games=new Map();
 for(const key of ["specials","top_sellers","new_releases"]){
 for(const g of data[key]?.items||[]){
 if(g.type!==0||g.currency!==currency||!Number.isSafeInteger(g.final_price)||g.final_price<=0||g.final_price<min||g.final_price>max||!g.name?.toLowerCase().includes(term.toLowerCase()))continue;
 games.set(g.id,{id:g.id,name:g.name,image:g.header_image||g.large_capsule_image,storeUrl:"https://store.steampowered.com/app/"+g.id+"/",price:{currency,final:g.final_price,initial:g.original_price,discount:g.discount_percent}});
 }}
 return json({region,currency,games:[...games.values()].sort((a,b)=>a.price.final-b.price.final),coverage:"featured categories only",source:"Steam Store featuredcategories"});
 }catch{return json({error:"Steam discovery request failed"},502);}
}
