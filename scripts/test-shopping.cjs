'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const dir=path.join(__dirname,'../app/src/main/assets');
const asset=name=>fs.readFileSync(path.join(dir,name),'utf8');
const lib=asset('shopping-search.js');
const {createProductSearch,shoppingSearchKey}=new Function(lib+';return {createProductSearch,shoppingSearchKey}')();
const names=Array.from({length:50000},(_,i)=>['Lait demi-écrémé','Café en grains','Œufs bio','Lait frais','Cœur de laitue','Chocolat au lait','Sel fin'][i%7]+' '+i);
names[49999]='Lait';
const categories=names.map((_,i)=>i%2?'A':'B');
const search=createProductSearch(names,categories,20);
const keys=names.map(shoppingSearchKey);
const times=[];
for(const [query,category=''] of [['l'],['la'],['lai'],['lait'],['lait demi'],['demi ecreme'],['ecreme lai'],['choco lait'],['lait choco'],['aucun'],['oeufs'],['oeufs','A'],['','B'],[''],['CAFÉ'],['cafe'],['coeur'],['sel fin 499'],['lait']]){
  const start=performance.now(),res=search({query,category,offset:0,limit:24});
  times.push(performance.now()-start);
  const words=shoppingSearchKey(query).split(' ');
  const reference=keys.map((_,i)=>i).filter(i=>(!category||categories[i]===category)&&words.every(w=>keys[i].includes(w)));
  assert.equal(res.total,reference.length);
  assert.deepEqual(search({query,category,offset:0,limit:50000}).ids.sort((a,b)=>a-b),reference);
  if(query==='lait')assert.equal(res.ids[0],49999);
  assert.equal(res.ids.length,Math.min(24,res.total));
  const next=search({query,category,offset:24,limit:24});
  assert.equal(new Set([...res.ids,...next.ids]).size,Math.min(48,res.total));
}
times.sort((a,b)=>a-b);
console.log('50k search / ms, median',times[9].toFixed(2),'max',times.at(-1).toFixed(2));
const wallet=asset('wallet.js');
function section(a,b){const from=wallet.indexOf(a),to=wallet.indexOf(b,from+1);assert.ok(from>=0&&to>from);return wallet.slice(from,to)}
const direct=new Function([section('const norm =','// Imported cards'),section('const shoppingSeed=','function productVisual('),section('let shoppingIndex=','function isShoppingFavorite('),section('function liaText(','// Track an explicit'),section('function liaPreferenceText(','function shoppingAiNormalize('),section('const liaQuantityWords=','function liaDirectShopping('),'return liaDirectItems'].join('\n'))();
const s={messages:[],proposal:[],favoriteProposal:[]};
for(const [phrase,qty,unit] of [['Ajoute du lait',1,''],['Mets deux litres de lait sur ma liste',2,'L'],['Ajoute 1,5 kg de pommes',1.5,'kg'],['Ajoute 2kg de pommes',2,'kg'],['Ajoute une bouteille de lait',1,'bouteille'],['Ajoute 6 oeufs',6,'']]){
 const row=direct(phrase,{},s)?.[0];assert.equal(row?.qty,qty,phrase);assert.equal(row.unit,unit);
}
assert.equal(direct('Ajoute deux litres de lait et 6 œufs',{},s).length,2);
for(const q of ['Ajoute du lait sans lactose','Ajoute du lait et du xyz','Ajoute du lait pour demain','Ajoute 0 kg de pommes','Ajoute du lait et du lait','Ne mets pas de lait','Mets du lait au frigo','Ajoute du lait pour 3 euros'])assert.equal(direct(q,{},s),null,q);
assert.equal(direct('Ajoute du lait',{allergies:'lait'},s),null);
assert.equal(direct('Ajoute du lait',{},{...s,inventoryAwait:true}),null);
console.log('Direct shopping checks passed');
const aliasSearch=createProductSearch(['Laits frappés','Thé glacé allégé'],['Boissons','Boissons'],2,['Milkshakes','Ice-tea light']);
for(const [query,id] of [['frappes',0],['milkshake',0],['light ice',1],['the glace',1]]){
  assert.deepEqual(aliasSearch({query,category:'',offset:0,limit:24}).ids,[id]);
}
assert.equal(direct('Ajoute des cookies',{},s)[0].name,'Biscuits à l’américaine');
const {frenchLabels,originalLabels,shoppingKey,frenchLabel}=new Function([section('const norm =','// Imported cards'),section('const shoppingSeed=','function productVisual('),'return {frenchLabels,originalLabels,shoppingKey,frenchLabel}'].join('\n'))();
const labels=[...frenchLabels.values()],legacy=[...frenchLabels.keys()];
assert.equal(originalLabels.size,frenchLabels.size,'Un nom traduit ne doit désigner qu’un seul produit.');
const translated=createProductSearch(labels,labels.map(()=>''),0,legacy);
for(const [id,name] of labels.entries()){
  assert.equal(frenchLabel(legacy[id]),name);
  assert.equal(shoppingKey(name),shoppingKey(legacy[id]));
  assert.equal(originalLabels.get(name),legacy[id]);
  for(const query of [name,legacy[id]]){
    assert(translated({query,category:'',offset:0,limit:24}).ids.includes(id),query);
  }
}
console.log(frenchLabels.size,'noms de produits et leurs anciennes appellations vérifiés');
