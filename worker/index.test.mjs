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
