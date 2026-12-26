export function combos(games,budget){
 const items=[...new Map(games.filter(g=>Number.isSafeInteger(g.price?.final)&&g.price.final>0&&g.price.final<=budget).map(g=>[g.id,g])).values()];
 let states=new Map([[0,[[]]]]);
 for(const g of items){
 const next=new Map(states);
 for(const [sum,sets] of states){
 const total=sum+g.price.final;if(total>budget)continue;
 const candidates=[...(next.get(total)||[]),...sets.map(s=>[...s,g])];
 next.set(total,candidates.sort((a,b)=>b.length-a.length).slice(0,3));
 }
 if(next.size>4000){const keys=[...next.keys()].sort((a,b)=>b-a);const keep=new Set([...keys.slice(0,3000),...keys.slice(-1000)]);states=new Map([...next].filter(([k])=>keep.has(k)));}else states=next;
 }
 return [...states].filter(([sum])=>sum>0).sort((a,b)=>b[0]-a[0]).flatMap(([total,sets])=>sets.map(games=>({games,total,remaining:budget-total,savings:games.reduce((s,g)=>s+Math.max(0,(g.price.initial||g.price.final)-g.price.final),0)}))).slice(0,12);
}
