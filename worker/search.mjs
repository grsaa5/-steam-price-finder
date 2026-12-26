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
 const start=Number(url.searchParams.get("start")||0), pages=Number(url.searchParams.get("pages")||4);
 if(!Number.isSafeInteger(start)||start<0||start>1000000||!Number.isInteger(pages)||pages<1||pages>8)return json({error:"Invalid pagination"},400);
 let scanned=0, failures=0, total=null;
 for(let i=0;i<pages;i++){
 const u=new URL("https://store.steampowered.com/search/results/");
 u.search=new URLSearchParams({query:"",start:String(start+i*50),count:"50",dynamic_data:"",sort_by:"Reviews_DESC",category1:"998",infinite:"1",cc:region.toLowerCase(),l:"english",term});
 try{
 const res=await fetch(u,{signal:AbortSignal.timeout(10000),cf:{cacheEverything:true,cacheTtlByStatus:{"200":300,"400-599":0}}});
 if(!res.ok)throw Error("search status "+res.status);
 const p=await res.json();if(typeof p.results_html!=="string")throw Error("invalid search response");
 if(Number.isFinite(Number(p.total_count)))total=Number(p.total_count);
 const rows=p.results_html.match(/<a\b[^>]*data-ds-appid[^>]*>[\s\S]*?<\/a>/gi)||[];
 for(const row of rows){
 const id=Number(row.match(/data-ds-appid="(\d+)"/)?.[1]);
 const price=Number(row.match(/data-price-final="(\d+)"/)?.[1]);
 const name=row.match(/<span class="title">([\s\S]*?)<\/span>/)?.[1]?.replace(/&amp;/g,"&").replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,"<").replace(/&gt;/g,">");
 if(!id||!name||!Number.isSafeInteger(price)||price<=0||price<min||price>max||games.has(id))continue;
 const discount=Number(row.match(/class="discount_pct">-(\d+)%/)?.[1]||0);
 games.set(id,{id,name,image:"https://cdn.akamai.steamstatic.com/steam/apps/"+id+"/header.jpg",storeUrl:"https://store.steampowered.com/app/"+id+"/",price:{currency,final:price,initial:null,discount},priceSource:"Steam search listing; regional currency inferred"});
 }
 scanned+=rows.length;
 if(total!==null&&start+(i+1)*50>=total)break;
 }catch{failures++;}
 }
 return json({region,currency,games:[...games.values()].sort((a,b)=>a.price.final-b.price.final),coverage:"featured categories plus paginated Steam game search; not exhaustive",source:"Steam Store",scanned,failures,total,nextStart:start+pages*50});
 }catch{return json({error:"Steam discovery request failed"},502);}
}
