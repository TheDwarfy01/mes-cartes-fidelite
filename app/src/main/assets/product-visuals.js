// Original, local vector illustrations. Exact names are resolved before family fallbacks.
// No network request, brand packaging or generated product claim is needed.
const productVisuals=(()=>{
 const art={}, aliases={};
 const key=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[’']/g," ").replace(/[^a-z0-9]+/g," ").trim();
 const add=(names,shape)=>{for(const n of names.split("|"))art[key(n)]=shape;};
 const rect=(x,y,w,h,fill,rx=4)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+fill+'"/>';
 const ellipse=(x,y,rx,ry,c)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+c+'"/>';
 const path=(d,c)=>'<path d="'+d+'" fill="'+c+'"/>';
 const line=(d,c,w=2)=>'<path d="'+d+'" stroke="'+c+'" stroke-width="'+w+'" fill="none" stroke-linecap="round"/>';
 const wheel=(rind,body,top)=>rect(8,21,48,21,rind,9)+ellipse(32,40,24,9,rind)+ellipse(32,21,24,12,top)+path("M32 21 55 27 44 43 32 34Z",body);
 const wedge=(rind,body,top)=>path("M7 27 45 9 59 33 21 53 7 45Z",rind)+path("M7 27 45 9 59 33 21 38Z",top)+path("M21 38 59 33 59 47 21 53Z",body);
 const dots=(c,points)=>points.map(([x,y,a,b])=>ellipse(x,y,a,b,c)).join("");
 const cheese=(names,r,b,t,kind="wheel",extra="")=>add(names,(kind==="wheel"?wheel(r,b,t):wedge(r,b,t))+extra);
 cheese("Camembert|Camembert de Normandie","#e3d8bc","#fff0bc","#fffaf0");
 cheese("Brie|Brie de Meaux|Brie de Melun","#e3d8bc","#fff1b6","#fff9e8","wedge");
 cheese("Coulommiers","#e5d7b6","#fff0c1","#fdf4dd");
 cheese("Chaource","#e2d9c9","#fff6d5","#fffdf7","wheel",ellipse(32,22,17,8,"#f8f2df"));
 cheese("Emmental|Emmenthal","#daab50","#ffce61","#ffe49a","wedge",dots("#c99643",[[29,27,4,3],[43,22,5,3],[48,41,4,3],[29,44,3,3]]));
 cheese("Gruyère|Gruyere suisse","#a87337","#f3bd55","#f9d984","wedge",dots("#c7924a",[[33,29,2,1.5],[46,38,2,1.5]]));
 cheese("Comté|Comte AOP","#9a6738","#f4c864","#ffda83","wedge");
 cheese("Beaufort","#9f703e","#f8d775","#ffeaa1","wedge");
 cheese("Abondance","#a96f3a","#f6d990","#ffe5a0","wedge");
 cheese("Tomme de Savoie|Tomme","#8b8374","#e9ce88","#ac9e84","wheel");
 cheese("Raclette|Fromage à raclette","#bc8148","#f7d58d","#f0bf74","wedge");
 cheese("Reblochon","#bf8247","#f7db98","#e9ad67","wheel");
 cheese("Morbier","#af7c44","#f4d38b","#efd09a","wedge",line("M21 45 59 40","#55514b",3));
 cheese("Mont d’Or|Mont d or|Vacherin Mont d'Or","#9d6239","#f7dd9e","#f8dba4","wheel",line("M13 30 Q31 38 51 30","#ba915d",3));
 cheese("Saint-Nectaire","#8b8475","#f2cd7a","#b1a395","wheel");
 cheese("Cantal","#aa8d60","#eed09b","#f9dea5","wedge");
 cheese("Salers","#9b7955","#ebc686","#eecf98","wedge");
 cheese("Munster","#c77937","#ffdb99","#ec9b4e","wheel");
 cheese("Maroilles","#b95830","#f5cf7b","#e18e4a","wedge");
 cheese("Époisses","#af532c","#ffd5a1","#d77e3d","wheel");
 cheese("Pont-l’Évêque","#c0824f","#f4d29a","#dd9c65","wedge");
 cheese("Livarot","#ab572c","#f1d28e","#dc8b48","wheel",line("M10 34 Q32 42 54 34","#93603a",2));
 const veins=line("M18 29 28 24 33 30 39 22M29 43 36 39 41 45M44 30 51 34","#608c75",3);
 cheese("Roquefort","#d1c5a5","#f5efd8","#fff6dc","wedge",veins);
 cheese("Bleu d’Auvergne","#b9b29b","#e8e1c4","#f2ebd1","wedge",veins+dots("#527e71",[[39,33,3,2],[49,40,3,2]]));
 cheese("Fourme d’Ambert","#a8a397","#f6efdb","#e9e3ce","wheel",dots("#688d78",[[20,18,3,2],[36,23,4,2],[45,17,3,2]]));
 cheese("Bleu des Causses","#b8b09c","#f1e8c9","#f8f0db","wedge",veins);
 cheese("Gorgonzola","#c6b89a","#efe6cc","#fff0cf","wedge",veins+line("M24 33 29 30 35 33","#749a88",2));
 cheese("Ossau-Iraty","#aa7f51","#f4d69a","#e9bf85","wheel");
 cheese("Parmesan|Parmigiano Reggiano","#a57435","#f8d785","#ffe9ae","wedge",dots("#fff5c6",[[27,30,1,1],[32,24,1,1],[39,28,1,1],[36,44,1,1]]));
 cheese("Grana Padano","#c09352","#f4d284","#ffe5aa","wedge");
 cheese("Pecorino","#96774e","#f1e1b8","#fff0c8","wedge");
 cheese("Gouda","#b4433a","#fbd076","#ffe19a","wedge");
 cheese("Edam","#c83239","#f9d273","#ffe298","wheel");
 cheese("Cheddar","#df8533","#efa43c","#ffc365","wedge");
 cheese("Mimolette","#ae743d","#f5982d","#ffb043","wheel");
 cheese("Provolone","#c29b59","#f2db9e","#fff1c8","wheel");
 cheese("Halloumi","#d9ceaa","#eee7c6","#fffbec","wedge",line("M22 30 39 24M30 33 47 27","#bd905f",2));
 cheese("Feta","#e4dcca","#f8f1df","#fffdf5","wedge",line("M21 38 35 43 45 37","#ddd2be",2));
 const log=rect(9,20,45,24,"#e8e0ca",12)+ellipse(50,32,12,13,"#fffdf4")+ellipse(50,32,8,9,"#f7f1dc");
 add("Bûche de chèvre|Buche chevre|Fromage de chèvre",log);
 for(const [name,r,t] of [["Crottin de chèvre","#dfcfb4","#fffaf0"],["Chavignol","#c9bba1","#fff3d4"],["Rocamadour","#e8dbbd","#fff4d9"],["Pélardon","#d7c8b3","#f6ecd3"],["Picodon","#c8bda5","#f7e9c9"],["Chèvre frais","#e8e4d8","#fffdf8"]])cheese(name,r,"#fff3d9",t);
 const ball=ellipse(30,34,21,17,"#e1ded2")+ellipse(27,30,18,15,"#fffdf5")+ellipse(20,25,5,3,"#ffffff");
 add("Mozzarella",ball);add("Burrata",ball+path("M24 19 24 10 34 8 39 20Z","#fffdf5")+line("M24 19 Q32 23 39 19","#dad5cb"));
 const cup=(c,t)=>path("M10 23 54 23 48 53 16 53Z",c)+ellipse(32,23,22,8,"#b8bdc6")+ellipse(32,22,18,5,t);
 add("Ricotta",cup("#e2e7e8","#ffffff")+dots("#f5f0e2",[[24,20,4,2],[39,22,4,2]]));add("Mascarpone",cup("#a5c3d9","#fff9e9"));add("Fromage frais|Fromage à tartiner",cup("#c4d6e5","#fffdf4"));
 add("Emmental râpé|Fromage râpé",Array.from({length:15},(_,i)=>line("M"+(10+i*3)+" "+(26+i%3*5)+" l"+(i%2?7:-5)+" 15","#e7ad42",3)).join(""));
 add("Fromage en tranches|Fromage fondu",path("M9 35 37 15 56 26 29 48Z","#ffcf61")+path("M9 28 37 8 56 19 29 41Z","#ffe49a"));
 const roll=(x,y,w,h)=>rect(x,y,w,h,"#e5e9ec",4)+ellipse(x+w/2,y,w/2,w/4,"#fff")+ellipse(x+w/2,y,w/5,w/9,"#ac967d")+line("M"+(x+3)+" "+(y+5)+" v"+(h-10),"#f9fcff",2);
 add("Essuie-tout|Essuie tout|Sopalin|Rouleau essuie-tout|Papier absorbant|Rouleaux de papier absorbant",roll(19,12,25,43)+path("M44 22 58 26 58 47 44 44Z","#f5f8fa"));
 add("Papier toilette|Papier hygiénique|Rouleaux de papier toilette|PQ",roll(6,29,26,23)+roll(33,22,25,24));
 add("Mouchoirs en papier|Boîte de mouchoirs|Mouchoirs",rect(7,29,50,24,"#8ac8de",5)+ellipse(32,29,11,4,"#4c849c")+path("M25 29 17 9 31 16 45 8 39 29Z","#fff"));
 add("Savon|Savon solide|Savon de Marseille",path("M9 29 44 17 57 29 51 46 16 51 7 40Z","#c99e77")+path("M9 29 44 17 57 29 20 40Z","#f3d9a8")+line("M23 29 40 24","#e1bd89",2));
 const bottle=(c,cap="#e6eced",w=28)=>rect(32-w/2,19,w,36,c,8)+rect(23,9,18,12,cap,3)+rect(23,30,18,13,"#f1f3eb",3);
 add("Gel douche",bottle("#6bbed5","#2d779d"));add("Shampoing|Shampooing",bottle("#8e76cf","#38364c"));add("Après-shampoing|Après shampooing",bottle("#e2ae74","#aa7954"));add("Savon liquide|Savon pour les mains",bottle("#89c7a6")+rect(30,4,5,8,"#526b62",1)+rect(30,4,15,3,"#526b62",1));
 add("Liquide vaisselle",bottle("#65af80","#de8e38",23));add("Lessive liquide|Lessive",bottle("#5c83ce","#e6ebf7",38));add("Eau de Javel|Javel",bottle("#f1dc7d","#d56d4c",32));add("Nettoyant vitres|Produit vitres",bottle("#71c7ed","#3179a0",24)+rect(26,5,25,5,"#e6ecf2",2));
 add("Dentifrice",path("M9 37 44 12 55 25 20 49Z","#d9eef2")+path("M13 35 39 17 46 25 20 44Z","#5fa5b7")+rect(8,42,12,10,"#f5f7f8",2));add("Brosse à dents|Brosses à dents",line("M14 52 43 16","#75b6d6",7)+rect(39,7,17,12,"#dceff5",4)+line("M43 7v12m5-12v12","#589ab1",1));
 add("Éponge|Éponges",rect(8,26,48,24,"#f8cd5d",7)+rect(8,21,48,11,"#598e62",4)+dots("#deac40",[[18,38,2,2],[36,43,3,2],[48,37,2,2]]));
 add("Sacs poubelle|Sac poubelle",path("M26 13 38 13 36 22Q62 44 48 54H15Q1 44 27 22Z","#51596a")+line("M26 13 39 8M38 13 25 8","#8993a2"));
 const apple=c=>ellipse(23,35,15,18,c)+ellipse(40,35,15,18,c)+line("M32 21 34 10","#735b39",3)+ellipse(40,13,9,4,"#75a14b");
 add("Pomme Golden|Pommes Golden|Golden delicious",apple("#e7c84c"));add("Pomme Granny Smith|Pommes Granny Smith|Granny Smith",apple("#8cbe4e"));add("Pomme Gala|Pommes Gala|Royal Gala",apple("#d66b41"));add("Pommes|Pomme",apple("#dd5551"));
 const pasta=(kind)=>Array.from({length:kind==="spaghetti"?8:5},(_,i)=>{const x=8+i*10,y=13+(i%3)*10;return kind==="farfalle"?path("M"+x+" "+y+"l8 5 8 -5 -1 16 -7 -5 -7 5Z","#e8b34f"):kind==="penne"?path("M"+x+" "+(y+6)+"l9 -9 6 6 -9 9Z","#edbb5b")+line("M"+(x+7)+" "+(y-2)+"l5 5","#b88735",2):kind==="spaghetti"?line("M"+(8+i*5)+" 53l17 -44","#e6b24e",3):kind==="coquillettes"?line("M"+x+" "+y+"q15 0 8 14","#e3aa46",6):kind==="fusilli"?line("M"+x+" "+y+"q12 -5 5 4t3 5t2 5","#e5af49",5):line("M"+x+" "+y+"q16 4 5 30","#e7b54d",5);}).join("");
 for(const [n,k] of [["Farfalle|Papillons","farfalle"],["Penne|Penne rigate","penne"],["Spaghetti","spaghetti"],["Coquillettes","coquillettes"],["Fusilli|Torsades","fusilli"],["Tagliatelles","tagliatelles"]])add(n,pasta(k));
 add("Lasagnes",path("M8 32 44 16 57 27 23 45Z","#e0a348")+path("M8 26 44 10 57 21 23 39Z","#f1ca76"));
 add("Courgette|Courgettes",path("M12 43 Q4 35 19 24L43 9 Q58 5 57 19L32 46Q20 57 12 43Z","#43834a")+line("M19 39 47 15","#83b85e",4)+path("M48 9 56 5 60 10 54 16Z","#42673c"));
 add("Jambon|Jambon blanc",path("M8 36Q10 12 35 12Q58 13 57 34L49 50Q26 58 8 36Z","#e5a0a9")+path("M12 34Q14 17 35 17Q52 17 53 33L46 44Q27 51 12 34Z","#f5bfc4")+ellipse(36,30,6,5,"#f7d8d0"));
 const exactEmoji={"Poires":"🍐","Bananes":"🍌","Oranges":"🍊","Clémentines":"🍊","Mandarines":"🍊","Citrons":"🍋","Raisins":"🍇","Fraises":"🍓","Myrtilles":"🫐","Cerises":"🍒","Pêches":"🍑","Pastèque":"🍉","Melon":"🍈","Kiwi":"🥝","Ananas":"🍍","Mangue":"🥭","Avocat":"🥑","Noix de coco":"🥥","Pommes de terre":"🥔","Patates douces":"🍠","Carottes":"🥕","Tomates":"🍅","Concombres":"🥒","Aubergines":"🍆","Poivrons":"🫑","Oignons":"🧅","Ail":"🧄","Brocolis":"🥦","Salade verte":"🥬","Maïs":"🌽","Champignons":"🍄","Cacahuètes":"🥜","Pain":"🍞","Baguette":"🥖","Croissant":"🥐","Œufs":"🥚","Beurre":"🧈","Lait":"🥛","Riz":"🍚","Miel":"🍯","Chocolat":"🍫","Biscuits":"🍪","Pizza":"🍕","Hamburger":"🍔","Frites":"🍟","Saucisses":"🌭","Bacon":"🥓","Steak de bœuf":"🥩","Poulet entier":"🍗","Crevettes":"🦐","Crabe":"🦀","Poulpe":"🐙","Huîtres":"🦪","Thé":"🍵","Café":"☕","Sel":"🧂","Glace":"🍦","Pop-corn":"🍿","Chips":"🥔","Marteau":"🔨","Tournevis":"🪛","Vis":"🔩","Peinture":"🎨","Chaussettes":"🧦","Parapluie":"☂️","Ballons":"🎈","Papier cadeau":"🎁","Pot de fleurs":"🪴","Croquettes chat":"🐈","Croquettes chien":"🐕"};
 const emoji={};for(const [n,v] of Object.entries(exactEmoji))emoji[key(n)]=v;
 const families=[[/^pomme(s)? (?!de terre)/,"pomme"],[/^savon(s)? liquide/,"savon liquide"],[/^savon(s)?\b/,"savon"],[/^papier(s)? (toilette|hygienique)/,"papier toilette"],[/^(essuie tout|sopalin|papier absorbant)/,"essuie tout"],[/^camembert\b/,"camembert"],[/^roquefort\b/,"roquefort"],[/^emmental rape/,"emmental rape"],[/^emmental\b/,"emmental"],[/^brie\b/,"brie"],[/^comte\b/,"comte"],[/^penne\b/,"penne"],[/^farfalle\b/,"farfalle"],[/^spaghetti\b/,"spaghetti"],[/^shampo(o)?ing\b/,"shampoing"],[/^dentifrice\b/,"dentifrice"]];
 const fallback={"Fromages":"🧀","Fruits et légumes":"🥬","Viandes et volailles":"🥩","Charcuterie":"🥓","Poissons et fruits de mer":"🐟","Laitages et œufs":"🥛","Épicerie salée":"🥫","Épicerie sucrée":"🍪","Boissons":"🧃","Boulangerie et pâtisserie":"🥖","Surgelés":"❄️","Traiteur et frais":"🍽️","DPH – parfumerie et hygiène":"🧴","DPH – droguerie et entretien":"🧽","Consommables et maison":"📦","Animaux":"🐾","Bébé et enfant":"🍼","Jardin et bricolage":"🛠️"};
 let photos={};
 async function load(){
   try{const response=await fetch("product-photos.json");if(!response.ok)return;const data=await response.json();if(data&&typeof data==="object")photos=data;}catch{}
 }
 function render(name,category){
   const k=key(name),photo=photos[k],span=document.createElement("span");
   span.className="product-visual";span.setAttribute("aria-hidden","true");
   function placeholder(){
     span.replaceChildren();
     const family=families.find(([pattern])=>pattern.test(k))?.[1],shape=art[k]||(family&&art[family]);
     if(shape){span.dataset.visualLevel="illustration";span.title="Illustration du produit";span.innerHTML='<svg viewBox="0 0 64 64" aria-hidden="true">'+shape+'</svg>';return;}
     const symbol=emoji[k]||emoji[k.replace(/s$/,"")]||emoji[k+"s"];
     if(symbol){span.dataset.visualLevel="illustration";span.title="Illustration du produit";span.textContent=symbol;return;}
     span.dataset.visualLevel="category";span.title="Illustration du rayon : "+category;span.textContent=fallback[category]||"🛒";
   }
   if(photo&&/^product-photos\/[a-f0-9]{20}\.jpg$/.test(photo.path)){
     const img=document.createElement("img");img.src=photo.path;img.alt="";img.loading="lazy";
     span.dataset.visualLevel="photo";span.title="Photo : "+photo.author+" · "+photo.license;
     img.onerror=placeholder;span.append(img);
   }else placeholder();
   return span;
 }
 function credits(){return [...new Map(Object.values(photos).map(v=>[v.path,v])).values()];}
 return {render,load,credits};
})();