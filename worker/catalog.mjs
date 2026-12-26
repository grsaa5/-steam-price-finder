const schema="CREATE TABLE IF NOT EXISTS games (id INTEGER PRIMARY KEY, name TEXT NOT NULL, image TEXT, updated_at TEXT NOT NULL);\nCREATE TABLE IF NOT EXISTS prices (game_id INTEGER NOT NULL REFERENCES games(id), region TEXT NOT NULL, currency TEXT NOT NULL, final INTEGER NOT NULL, initial INTEGER, discount INTEGER, observed_at TEXT NOT NULL, PRIMARY KEY(game_id,region));\nCREATE TABLE IF NOT EXISTS price_history (game_id INTEGER NOT NULL REFERENCES games(id), region TEXT NOT NULL, currency TEXT NOT NULL, final INTEGER NOT NULL, initial INTEGER, discount INTEGER, observed_at TEXT NOT NULL, PRIMARY KEY(game_id,region,observed_at));\nCREATE INDEX IF NOT EXISTS prices_region_final ON prices(region,final);\nCREATE INDEX IF NOT EXISTS history_lookup ON price_history(game_id,region,observed_at DESC);\nCREATE TABLE IF NOT EXISTS reviews (game_id INTEGER PRIMARY KEY REFERENCES games(id), score INTEGER, total INTEGER, positive INTEGER, observed_at TEXT NOT NULL);\nCREATE TABLE IF NOT EXISTS collection_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);\n";
const regions=["SA","US","UA","AR","TR","IN","BR","GB","DE","JP","CA","AU","AE","KW","QA","PL","KR","MX","CN","KZ","ID","PH","TH","VN"];
async function initialize(db){ await db.batch(schema.split(";").map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s))); }
export async function collect(worker,env){
 const db=env.DB;if(!db)throw Error("D1 binding missing");
 await initialize(db);
 const state=await db.prepare("SELECT value FROM collection_state WHERE key='cursor'").first();
 const cursor=JSON.parse(state?.value||'{"region":0,"start":0,"offset":0}');
 const region=regions[cursor.region];
 const base="https://collector.internal";
 const response=await worker.fetch(new Request(base+"/api/search?"+new URLSearchParams({region,max:"100000000",start:String(cursor.start),pages:"1"})));
 if(!response.ok)throw Error("Discovery failed");
 const data=await response.json();
 if(data.failures)throw Error("Discovery page failed");
 const batchSize=10;
 const games=data.games.slice(cursor.offset,cursor.offset+batchSize);
 for(const g of games){
 const r=await worker.fetch(new Request(base+"/api/game?"+new URLSearchParams({id:g.id,region})));
 if(!r.ok){if(r.status===404)continue;console.warn("Price fetch failed",g.id,region,r.status);throw Error("Price fetch failed: "+r.status);}
 const p=await r.json();if(p.type!=="game"||!p.price)continue;
 const now=new Date().toISOString(),v=p.price;
 await db.batch([
 db.prepare("INSERT INTO games VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,image=excluded.image,updated_at=excluded.updated_at").bind(p.id,p.name,p.image??null,now),
 db.prepare("INSERT INTO price_history SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM prices WHERE game_id=? AND region=? AND currency=? AND final=? AND initial IS ? AND discount IS ?)").bind(p.id,region,v.currency,v.final,v.initial??null,v.discount??null,now,p.id,region,v.currency,v.final,v.initial??null,v.discount??null),
 db.prepare("INSERT INTO prices VALUES(?,?,?,?,?,?,?) ON CONFLICT(game_id,region) DO UPDATE SET currency=excluded.currency,final=excluded.final,initial=excluded.initial,discount=excluded.discount,observed_at=excluded.observed_at").bind(p.id,region,v.currency,v.final,v.initial??null,v.discount??null,now)
 ]);
 const review=await db.prepare("SELECT observed_at FROM reviews WHERE game_id=?").bind(p.id).first();
 if(!review||Date.now()-Date.parse(review.observed_at)>7*86400000){
 const rr=await worker.fetch(new Request(base+"/api/reviews?id="+p.id));if(rr.ok){const q=await rr.json();await db.prepare("INSERT INTO reviews VALUES(?,?,?,?,?) ON CONFLICT(game_id) DO UPDATE SET score=excluded.score,total=excluded.total,positive=excluded.positive,observed_at=excluded.observed_at").bind(p.id,q.score,q.total,q.positive,now).run();}
 }
 }
 cursor.offset+=batchSize;
 if(cursor.offset>=data.games.length){cursor.offset=0;cursor.region++;if(cursor.region>=regions.length){cursor.region=0;cursor.start+=50;if(cursor.start>=Math.min(data.total??100000,100000))cursor.start=0;}}
 await db.prepare("INSERT INTO collection_state VALUES('cursor',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(cursor)).run();
}
export async function catalog(url,db,json){
 if(!db)return json({error:"Database unavailable"},503);
 try{
 if(url.pathname==="/api/catalog/status") await initialize(db);
 if(url.pathname==="/api/history"){const id=Number(url.searchParams.get("id")),region=(url.searchParams.get("region")||"SA").toUpperCase();if(!Number.isSafeInteger(id)||id<=0||!regions.includes(region))return json({error:"Invalid parameters"},400);const r=await db.prepare("SELECT * FROM price_history WHERE game_id=? AND region=? ORDER BY observed_at DESC LIMIT 365").bind(id,region).all();return json({id,region,history:r.results});}
 if(url.pathname==="/api/catalog/status"){const r=await db.prepare("SELECT (SELECT count(*) FROM games) games,(SELECT count(*) FROM prices) prices,(SELECT count(*) FROM price_history) history,(SELECT count(*) FROM reviews) reviews").first();const state=await db.prepare("SELECT value FROM collection_state WHERE key=\'cursor\'").first();return json({...r,cursor:state?JSON.parse(state.value):null});}
 const region=(url.searchParams.get("region")||"SA").toUpperCase(),max=Number(url.searchParams.get("max")||100000000),offset=Number(url.searchParams.get("offset")||0),q=(url.searchParams.get("q")||"").slice(0,100);
 if(!regions.includes(region)||!Number.isSafeInteger(max)||max<0||!Number.isSafeInteger(offset)||offset<0)return json({error:"Invalid parameters"},400);
 const r=await db.prepare("SELECT g.id,g.name,g.image,p.currency,p.final,p.initial,p.discount,p.observed_at,r.score,r.total FROM prices p JOIN games g ON g.id=p.game_id LEFT JOIN reviews r ON r.game_id=g.id WHERE p.region=? AND p.final<=? AND instr(lower(g.name),lower(?))>0 ORDER BY p.final,g.id LIMIT 100 OFFSET ?").bind(region,max,q,offset).all();return json({region,games:r.results,nextOffset:offset+100});
 }catch(e){console.error("Catalog database error",e.message);return json({error:"Catalog not initialized or query failed"},503);}
}
