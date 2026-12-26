import test from "node:test";
import assert from "node:assert/strict";
import worker from "./index.mjs";
const call = (path,method="GET") => worker.fetch(new Request("https://example.test"+path,{method}));
test("health and validation",async()=>{
 assert.equal((await call("/health")).status,200);
 assert.equal((await call("/api/game?id=x")).status,400);
 assert.equal((await call("/missing")).status,404);
 assert.equal((await call("/health","POST")).status,405);
});
test("regional prices and upstream failure",async()=>{
 const original=globalThis.fetch;
 try {
 for(const [region,currency,final] of [["SA","SAR",4999],["US","USD",1999]]){
 globalThis.fetch=async url=>{
 assert.equal(url.searchParams.get("cc"),region.toLowerCase());
 return Response.json({"620":{success:true,data:{name:"Portal 2",type:"game",price_overview:{currency,initial:final,final,discount_percent:0}}}});
 };
 const response=await call("/api/game?id=620&region="+region);
 assert.equal(response.status,200);
 const data=await response.json();
 assert.equal(data.price.currency,currency);
 assert.equal(data.price.final,final);
 }
 globalThis.fetch=async()=>new Response("",{status:429});
 assert.equal((await call("/api/game?id=620")).status,502);
 globalThis.fetch=async()=>{throw new Error("network")};
 assert.equal((await call("/api/game?id=620")).status,502);
 } finally {globalThis.fetch=original;}
});

test("catalog requires database and validates history parameters",async()=>{
 assert.equal((await call("/api/catalog/status")).status,503);
 const r=await worker.fetch(new Request("https://example.test/api/history?id=x"),{DB:{}});
 assert.equal(r.status,400);
});
test("budget rejects invalid parameters",async()=>{
 for(const q of ["budget=-1","budget=100&region=XX","budget=100&count=11","budget=100&minScore=101"])
 assert.equal((await call("/api/budget?"+q)).status,400);
});
test("budget excludes unverified or wrong currency prices",async()=>{
 const original=globalThis.fetch;
 try{
 globalThis.fetch=async input=>{
 const u=new URL(input);
 if(u.pathname.includes("featuredcategories"))return Response.json({specials:{items:[{id:620,type:0,name:"Portal 2",currency:"SAR",final_price:500,original_price:500}]}});
 if(u.pathname.includes("search/results"))return Response.json({results_html:"",total_count:0});
 if(u.pathname.includes("appdetails"))return Response.json({"620":{success:true,data:{type:"game",price_overview:{currency:"USD",final:500}}}});
 throw Error("Unexpected request "+u);
 };
 const r=await call("/api/budget?budget=100&region=SA&currency=SAR");
 assert.equal(r.status,200);
 assert.deepEqual((await r.json()).recommendations,[]);
 }finally{globalThis.fetch=original;}
});
