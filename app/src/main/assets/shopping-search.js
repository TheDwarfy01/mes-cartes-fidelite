"use strict";
// Same engine in the offline worker and in WebViews without a worker.
function shoppingSearchKey(value){
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase()
    .replace(/œ/g,"oe").replace(/æ/g,"ae").replace(/[\s’'‘‐‑–-]+/g," ").trim();
}
function createProductSearch(names,categories,commonCount){
  const keys=names.map(shoppingSearchKey);
  const all=keys.map((_,i)=>i);
  let previous="",lastCategory="",matches=all;
  return function search({query,category,offset,limit}){
    const q=shoppingSearchKey(query);
    if(q!==previous||category!==lastCategory){
      if(!q&&!category)matches=all;
      else{
        // Extending a query cannot introduce a new match. Deletion or changing
        // departments resets the candidate set, including after an empty result.
        const pool=category===lastCategory&&q.startsWith(previous)?matches:all;
        const words=q.split(" ").filter(Boolean);
        const groups=[[],[],[],[],[],[],[]];
        outer: for(const i of pool){
          if(category&&category!==categories[i])continue;
          const name=keys[i];
          for(const word of words)if(!name.includes(word))continue outer;
          const rank=!q?0:name===q?0:name.startsWith(q)?1:name.includes(" "+words[0])?3:5;
          groups[rank===0?0:rank+Number(i>=commonCount)].push(i);
        }
        // Keep stable catalogue order within each rank regardless of typing path.
        matches=[].concat(...groups);
      }
      previous=q;lastCategory=category;
    }
    return {total:matches.length,ids:matches.slice(offset,offset+limit)};
  };
}
if(typeof WorkerGlobalScope!=="undefined"&&self instanceof WorkerGlobalScope){
  let search;
  self.onmessage=({data})=>{
    if(data.names)search=createProductSearch(data.names,data.categories,data.commonCount);
    else self.postMessage({...search(data),id:data.id});
  };
}
