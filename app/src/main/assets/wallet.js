"use strict";
const main = document.querySelector("#main"),
  back = document.querySelector("#back"),
  settings = document.querySelector("#settings");
const uid = () => crypto.randomUUID(),
  fresh = (name) => ({ id: uid(), name, cards: [] });
const raw = Wallet.load();
let state = raw
  ? JSON.parse(raw)
  : {
      profiles: [fresh("Mon profil")],
      active: null,
      links: true,
      theme: "system",
    };
let brands = [],
  byId = new Map(),
  screen = "home",
  query = "",
  onlyFav = false,
  giftMode = false,
  homeView = "dashboard",
  draft,
  selected,
  timer;
const formats = [
  "CODE_128",
  "QR_CODE",
  "EAN_13",
  "EAN_8",
  "UPC_A",
  "UPC_E",
  "CODE_39",
  "CODE_93",
  "ITF",
  "CODABAR",
  "DATA_MATRIX",
  "AZTEC",
  "PDF_417",
];
const norm = (s) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
// Imported cards often contain only the merchant name. Match conservatively.
const brandNames = new Map();
function brandKey(value) {
  return String(value||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/&/g,"et").replace(/[^\p{L}\p{N}]/gu,"");
}
// Stable identities for international chains, plus exact regional aliases.
const priorityBrandIds={
  leclerc:["Q1273376"], eleclerc:["Q1273376"],
  ikea:["Q54078"], ikeafamily:["Q54078"], starbucks:["Q37158"], starbuckscoffee:["Q37158"], starbucksrewards:["Q37158"],
  lidl:["Q151954"], mcdonalds:["Q38076","Q60766811"], mcdonald:["Q38076","Q60766811"], macdonalds:["Q38076","Q60766811"], macdonald:["Q38076","Q60766811"], mcdo:["Q38076","Q60766811"],
  burgerking:["Q177054"], costco:["Q715583"], costcowholesale:["Q715583"],
  autobacs:["Q7886426"], autobacsseven:["Q7886426"],
  metrocashcarry:["Q13610282","Q169167"], metrocashandcarry:["Q13610282","Q169167"],
  metrocashetcarry:["Q13610282","Q169167"]
};
const regionalBrandIds={velizy2:["legacy-velizy2"],westfieldvelizy2:["legacy-velizy2"],zodio:["legacy-zodio"],metro:["Q13610282","Q169167"],cora:["Q686643"]};
const aliases={mcdonald:["mcdonalds"],macdonald:["mcdonalds"],macdonalds:["mcdonalds"],mcdo:["mcdonalds"],ikeafamily:["ikea"],starbucksrewards:["starbucks"],leclerc:["eleclerc"],decathlonfrance:["decathlon"],memphiscoffee:["memphis","memphisamericanrestaurant","memphisrestaurant"],memphisrestaurant:["memphiscoffee","memphis","memphisamericanrestaurant"],memphisamericanrestaurant:["memphiscoffee","memphis","memphisrestaurant"]};
function knownIds(key,country){
  const global=Object.hasOwn(priorityBrandIds,key)?priorityBrandIds[key]:undefined;
  const regional=Object.hasOwn(regionalBrandIds,key)&&["FR","BE","LU","DE"].includes(country)?regionalBrandIds[key]:undefined;
  return global||regional||[];
}
function matchBrand(card, ids, names, country="all") {
  if(card.brandCustom===true)return undefined;
  const existing=ids.get(card.brand);
  if(existing)return existing;
  const key=brandKey(card.name);
  if(!key||!/[\p{L}]/u.test(key))return undefined;
  const exact=names.get(key)||[];
  const preferred=knownIds(key,country).map(id=>ids.get(id)).filter(Boolean);
  if(preferred.length){
    const regional=country==="all"?[]:preferred.filter(b=>brandInCountry(b,country));
    return (regional.find(b=>b.logo)||regional[0]||preferred.find(b=>b.logo)||preferred[0]);
  }
  const aliasKeys=Object.hasOwn(aliases,key)?aliases[key]:[];
  const aliasCandidates=[...new Set(aliasKeys.flatMap(k=>names.get(k)||[]))];
  const candidates=exact.length?exact:aliasCandidates;
  if(["memphiscoffee","memphisrestaurant","memphisamericanrestaurant"].includes(key)){
    const official=[...new Set([...exact,...aliasCandidates])].filter(b=>{
      try{return ["memphis-restaurant.com","memphis-coffee.com"].includes(new URL(b.website).hostname.replace(/^www\./,""));}catch{return false;}
    });
    if(official.length===1)return official[0];
  }
  if(candidates.length===1)return candidates[0];
  if(country!=="all"){
    const regional=candidates.filter(b=>brandInCountry(b,country));
    if(regional.length===1)return regional[0];
  }
  // Multiple entries with identical logo may share visual identity, but not card IDs.
  return undefined;
}
function cardBrand(card,p=profile()){
  return matchBrand(card,byId,brandNames,effectiveCountry(p));
}
// Logo-only fallback: never modify a card's name, barcode or explicit brand identity.
const reviewedLogoIds={
  Q54078:"Q54078", Q37158:"Q37158", "legacy-velizy2":"legacy-velizy2", "legacy-zodio":"legacy-zodio",
  Q151954:"Q151954", Q38076:"Q38076", Q60766811:"Q38076",
  Q177054:"Q177054", Q715583:"Q715583", Q7886426:"Q7886426",
  Q13610282:"Q169167", Q169167:"Q169167", Q686643:"Q686643"
};
function cardVisual(card,p=profile()){
  if(card.brandCustom===true)return {name:card.name};
  const b=cardBrand(card,p);
  if(b?.logo)return {...b,name:card.name};
  const key=brandKey(card.name), country=effectiveCountry(p);
  const locale=String(navigator.language||"").split("-").pop().toUpperCase();
  const visualCountry=country==="all"?locale:country;
  const allowed=knownIds(key,visualCountry);
  let logoId=b?reviewedLogoIds[b.id]:undefined;
  if(!b){
    const preferred=allowed.find(id=>reviewedLogoIds[id]);
    if(preferred)logoId=reviewedLogoIds[preferred];
  }
  if(key==="corapro"&&["FR","BE","LU"].includes(visualCountry)&&(!b||brandKey(b.name)==="corapro"||b.id==="Q686643"))logoId="Q686643";
  // Match exact programme and historical names even if the catalogue has another ID.
  const explicitVisual={ikea:"Q54078",ikeafamily:"Q54078",starbucks:"Q37158",starbuckscoffee:"Q37158",starbucksrewards:"Q37158",velizy2:"legacy-velizy2",westfieldvelizy2:"legacy-velizy2",zodio:"legacy-zodio"};
  if(!logoId&&Object.hasOwn(explicitVisual,key)&&(!b||brandKey(b.name)===key||allowed.includes(b.id)))logoId=explicitVisual[key];
  if(logoId)return {...(b||card),name:card.name,logo:"reviewed-"+logoId+".webp"};
  if(!b){
    const candidates=brandNames.get(key)||[];
    const images=[...new Set(candidates.map(x=>x.logo).filter(Boolean))];
    if(candidates.length>1&&candidates.every(x=>x.logo)&&images.length===1)return {...card,logo:images[0]};
  }
  return b?{...b,name:card.name}:card;
}
// Fuzzy results are suggestions only. Exact and reviewed aliases remain automatic.
function brandDistance(a,b){
  if(Math.abs(a.length-b.length)>3)return 99;
  let previous=Array.from({length:b.length+1},(_,i)=>i),older=null;
  for(let i=1;i<=a.length;i++){
    const current=[i];
    for(let j=1;j<=b.length;j++){
      current[j]=Math.min(previous[j]+1,current[j-1]+1,previous[j-1]+(a[i-1]===b[j-1]?0:1));
      if(older&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])current[j]=Math.min(current[j],older[j-2]+1);
    }
    older=previous;previous=current;
  }
  return previous[b.length];
}
const suggestionLengths=new Map();
let indexedBrandNames=null,indexedBrandSize=-1;
function ensureSuggestionIndex(){
  if(indexedBrandNames===brandNames&&indexedBrandSize===brandNames.size)return;
  suggestionLengths.clear();
  for(const [key,items] of brandNames){
    if(!key||key.length>100)continue;
    if(!suggestionLengths.has(key.length))suggestionLengths.set(key.length,[]);
    suggestionLengths.get(key.length).push([key,items]);
  }
  indexedBrandNames=brandNames;indexedBrandSize=brandNames.size;
}
function brandSuggestions(name,country="all",manual=false,accept=()=>true){
  const key=brandKey(name);
  if(!key||key.length>100)return [];
  const matches=new Map();
  const offer=(b,score)=>{
    if(!b||!accept(b))return;
    const regional=country!=="all"&&brandInCountry(b,country);
    const previous=matches.get(b.id);
    if(!previous||score>previous.score)matches.set(b.id,{brand:b,score,regional});
  };
  const equivalent=knownIds(key,country);
  for(const id of equivalent)offer(byId.get(id),1);
  for(const b of brandNames.get(key)||[])offer(b,1);
  for(const alias of Object.hasOwn(aliases,key)?aliases[key]:[])for(const b of brandNames.get(alias)||[])offer(b,.98);
  // Common programme labels are treated as hints for ANY merchant, not a closed list.
  // Never strip a label for automatic association: it may be a separate business.
  const tokens=String(name||"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const suffixes=new Set(["family","rewards","reward","fidelite","loyalty","club","card","carte","membership","programme","program","plus","pro","vip"]);
  let end=tokens.length;
  while(end>1&&suffixes.has(tokens[end-1]))end--;
  let start=0;
  while(start<end-1&&suffixes.has(tokens[start]))start++;
  if(start>0||end<tokens.length){
    const base=brandKey(tokens.slice(start,end).join(" "));
    if(base.length>=3)for(const b of brandNames.get(base)||[])offer(b,.94);
  }
  if(key.length>=3){
    ensureSuggestionIndex();
    const limit=key.length<=4?1:key.length<=9?2:3;
    for(let length=Math.max(2,key.length-limit);length<=key.length+limit;length++){
      for(const [candidate,items] of suggestionLengths.get(length)||[]){
        if(candidate===key)continue;
        // Very short names are too ambiguous for loose automatic suggestions.
        if(key.length<=3&&!manual)continue;
        const distance=brandDistance(key,candidate);
        const score=1-distance/Math.max(key.length,candidate.length);
        if(distance<=limit&&score>=.65)for(const b of items)offer(b,score);
      }
    }
  }
  if(manual&&key.length>=2){
    for(const [candidate,items] of brandNames){
      if(candidate.includes(key)||key.includes(candidate)&&candidate.length>=4)
        for(const b of items)offer(b,.8+.15*Math.min(key.length,candidate.length)/Math.max(key.length,candidate.length));
    }
  }
  return [...matches.values()].sort((a,b)=>b.score-a.score||Number(b.regional)-Number(a.regional)||Number(!!b.brand.logo)-Number(!!a.brand.logo)||a.brand.name.localeCompare(b.brand.name,"fr")||String(a.brand.id).localeCompare(String(b.brand.id))).slice(0,manual?30:5);
}
// Picker and import review share the same universal catalogue matching engine.
function pickerBrandMatches(text,country="all",category=""){
  const accept=b=>brandInCountry(b,country)&&(!category||b.category===category);
  const raw=norm(String(text||"").trim()), key=brandKey(text);
  if(!raw)return brands.filter(accept);
  const direct=brands.filter(b=>accept(b)&&(norm(b.name).includes(raw)||(key&&brandKey(b.name).includes(key))));
  const ranked=brandSuggestions(text,country,true,accept).map(x=>x.brand);
  return [...new Map([...ranked,...direct].map(b=>[b.id,b])).values()];
}
function unresolvedBrandGroups(profiles){
  const groups=[];
  for(const p of profiles){
    if(p.link)continue;
    const names=new Map();
    for(const c of p.cards){
      if(c.brandCustom===true||cardBrand(c,p))continue;
      const key=brandKey(c.name)||c.name;
      if(!names.has(key)){const group={p,cards:[],name:c.name};names.set(key,group);groups.push(group);}
      names.get(key).cards.push(c);
    }
  }
  return groups;
}
let brandReviewSession=null,brandSearchTimer=0;
function reviewBrands(profiles,done,onlyCard=null){
  const groups=onlyCard?[{p:profiles[0],cards:[onlyCard],name:onlyCard.name}]:unresolvedBrandGroups(profiles);
  if(!groups.length){done();return;}
  brandReviewSession={groups,index:0,done,onlyCard:!!onlyCard,matched:0,custom:0};
  renderBrandReview();
}
function endBrandReview(){
  clearTimeout(brandSearchTimer);
  const session=brandReviewSession;brandReviewSession=null;
  if(session)session.done();
}
function renderBrandReview(){
  clearTimeout(brandSearchTimer);
  const session=brandReviewSession;
  if(!session)return;
  if(session.index>=session.groups.length){
    endBrandReview();
    notice(session.matched+" association(s), "+session.custom+" choix personnalisé(s).");return;
  }
  const group=session.groups[session.index],p=group.p,country=effectiveCountry(p);
  if(!state.profiles.includes(p)||!canEdit(p)){session.index++;renderBrandReview();return;}
  page("brand-review","Reconnaissance des enseignes");settings.hidden=true;
  const panel=el("section",undefined,"settings-card brand-review-card");
  const progress=el("small",session.onlyCard?"Choix manuel":("Carte à identifier : "+(session.index+1)+" sur "+session.groups.length),"money-hint");
  const bar=el("progress");bar.max=session.groups.length;bar.value=session.index+1;bar.setAttribute("aria-label","Progression de l’identification");bar.style.width="100%";
  const identity=el("section",undefined,"brand-review-identity");
  Object.assign(identity.style,{border:"1px solid var(--line)",borderRadius:"16px",padding:"14px",display:"grid",gap:"10px",background:"var(--hero)"});
  const visual=cardVisual(group.cards[0],p);
  const identityRow=el("div");Object.assign(identityRow.style,{display:"flex",alignItems:"center",gap:"12px",minWidth:"0"});
  const icon=visual.logo?logo(visual):walletIcon("cards");const iconBox=el("div");Object.assign(iconBox.style,{width:"48px",height:"48px",flex:"0 0 48px",display:"grid",placeItems:"center"});Object.assign(icon.style,{width:"40px",height:"40px",objectFit:"contain"});iconBox.append(icon);
  const identityCopy=el("div");Object.assign(identityCopy.style,{minWidth:"0",overflowWrap:"anywhere"});
  identityCopy.append(el("small","Nom actuel de la carte","money-hint"),el("h1",group.name),el("p","Profil : "+p.name,"money-hint"));
  identityRow.append(iconBox,identityCopy);
  identity.append(el("b","CARTE À IDENTIFIER"),identityRow,el("small",group.cards.length+" carte(s) concernée(s) · Enseigne à associer","money-hint"));
  panel.append(progress,bar,identity,el("h2","À quelle enseigne appartient cette carte ?"),el("p","Choisis une enseigne pour associer son logo et ses liens. Tes noms, codes-barres et commentaires restent inchangés."));
  const search=input("","search");search.placeholder="Rechercher une autre enseigne";search.setAttribute("aria-label","Rechercher une autre enseigne");
  const results=el("div",undefined,"brand-review-results");results.setAttribute("aria-live","polite");
  const choice=(brand,custom=false)=>{
    if(!state.profiles.includes(p)||!canEdit(p)){endBrandReview();return;}
    const snapshot=group.cards.map(c=>[c,c.brand,c.brandCustom]);
    for(const c of group.cards){
      c.brand=custom?"":brand.id;
      if(custom)c.brandCustom=true;else delete c.brandCustom;
    }
    try{save();}catch{
      for(const [c,old,flag] of snapshot){c.brand=old;if(flag===undefined)delete c.brandCustom;else c.brandCustom=flag;}
      notice("Enregistrement impossible. Réessaie.");return;
    }
    if(custom)session.custom+=group.cards.length;else session.matched+=group.cards.length;
    session.index++;renderBrandReview();
  };
  function draw(){
    if(screen!=="brand-review"||brandReviewSession!==session||session.groups[session.index]!==group)return;
    results.replaceChildren();
    const manual=!!search.value.trim();
    const options=brandSuggestions(manual?search.value:group.name,country,manual);
    results.append(el("h2",manual?"Résultats de recherche":"Enseignes possibles"));
    if(!options.length)results.append(el("p","Aucune correspondance fiable. Recherche une autre enseigne ou conserve la carte personnalisée.","money-hint"));
    for(const item of options){
      const b=item.brand;
      const btn=button("",()=>choice(b),"row brand-review-choice");
      const copy=el("div");copy.append(el("b",b.name));
      const host=(()=>{try{return new URL(b.website).hostname.replace(/^www\./,"");}catch{return "";}})();
      const label=[b.category,host,item.regional?"Dans ton pays":""].filter(Boolean).join(" · ");
      if(label)copy.append(el("small",label,"money-hint"));
      btn.append(logo(b),copy,el("span","›"));results.append(btn);
    }
  }
  search.oninput=()=>{clearTimeout(brandSearchTimer);brandSearchTimer=setTimeout(draw,160);};
  panel.append(search,results,button("Conserver comme carte personnalisée",()=>choice(null,true)),
    button("Passer cette carte",()=>{session.index++;renderBrandReview();}),button("Terminer plus tard",endBrandReview));
  main.append(panel);draw();
}
function repairLocalBrands(){
  const changed=[];
  for(const p of state.profiles){
    if(p.link)continue; // Shared profiles are resolved visually without changing remote data.
    for(const c of p.cards){
      const b=cardBrand(c,p);
      if(b&&c.brand!==b.id){changed.push([c,c.brand]);c.brand=b.id;}
    }
  }
  if(changed.length){
    try{save();}catch{for(const [c,old] of changed)c.brand=old;}
  }
}
const profile = () =>
  state.profiles.find((p) => p.id === state.active) || state.profiles[0];

const countryCodes="AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW".split(" ");
const countrySet=new Set(countryCodes);
const countryCode=value=>countrySet.has(value)?value:"";
const countryNames=typeof Intl.DisplayNames==="function"?new Intl.DisplayNames(["fr"],{type:"region"}):null;
const countryName=code=>countryNames?.of(code)||code;
const countryChoices=countryCodes.map(code=>[code,countryName(code)]).sort((a,b)=>a[1].localeCompare(b[1],"fr"));
function countryMode(p=profile()){
  return p.brandRegion==="auto"?"auto":countryCode(p.brandRegion)||"all";
}
function effectiveCountry(p=profile()){
  const mode=countryMode(p);
  return mode==="auto"?countryCode(p.detectedCountry)||"all":mode;
}
function brandInCountry(b,code){
  if(code==="all")return true;
  const lower=code.toLowerCase();
  if(!Array.isArray(b.regions))return lower==="fr"&&b.fr===true;
  return b.regions.some(([include,exclude])=>
    !exclude.includes(lower)&&include.some(v=>v==="001"||v===lower||v.startsWith(lower+"-")));
}
let countryPending=null,countryLastRequest=new Map(),countryMessage="",pickerCountryRefresh=null;
function requestCountry(ask=false){
  const p=profile();
  if(countryMode(p)!=="auto"||countryPending)return;
  if(!ask&&Date.now()-(countryLastRequest.get(p.id)||0)<300000)return;
  countryLastRequest.set(p.id,Date.now());
  countryPending=p.id;countryMessage="Détection du pays…";
  paintCountryStatus();
  if(typeof Wallet.detectCountry==="function")Wallet.detectCountry(p.id,ask);
  else {countryPending=null;countryMessage="Détection indisponible. Choisis un pays manuellement.";paintCountryStatus();}
}
function paintCountryStatus(){
  const target=document.querySelector("#brand-country-status");
  if(!target)return;
  const p=profile(),code=effectiveCountry(p);
  const auto=countryMode(p)==="auto";
  target.textContent=auto?
    (countryPending===p.id?"Détection du pays…":(code==="all"?"Aucun pays détecté · catalogue mondial":"Pays détecté : "+countryName(code))+(countryMessage?" · "+countryMessage:"")):
    countryMode(p)==="all"?"Catalogue mondial : toutes les enseignes.":"Pays sélectionné : "+countryName(code);
  const control=document.getElementById("brand-country-mode");
  if(control){control.value=countryMode(p);const option=Array.from(control.options).find(o=>o.value==="auto");if(option)option.textContent=auto&&code!=="all"?"Automatique · "+countryName(code):"Automatique (géolocalisation)";}
  const locate=document.getElementById("brand-country-locate");
  if(locate){locate.disabled=!!countryPending;locate.setAttribute("aria-pressed",String(auto));locate.setAttribute("aria-busy",String(countryPending===p.id));}
}

function applyTheme() {
  const theme = ["system", "light", "dark", "black", "white"].includes(state.theme) ? state.theme : "system";
  document.documentElement.dataset.theme = theme === "system" ? (Wallet.systemDark() ? "dark" : "light") : theme === "black" ? "dark" : theme === "white" ? "light" : theme;
  document.documentElement.dataset.palette = ["black","white"].includes(theme) ? theme : "default";
  Wallet.setTheme(theme);
}
function cardTimestamp(value){return Number.isSafeInteger(value)&&value>0&&value<=8640000000000000?value:0;}
function cardContent(card){const copy={...card};delete copy.modifiedAt;return JSON.stringify(copy,Object.keys(copy).sort());}
function deletedCards(p){return Array.isArray(p.deletedCards)?p.deletedCards:[];}
function save() {
  const prior=JSON.parse(Wallet.load()||'{"profiles":[]}');
  for(const p of state.profiles){
    const old=prior.profiles.find(x=>x.id===p.id);
    const previous=new Map((old?.cards||[]).map(c=>[c.id,c]));
    const active=new Set(p.cards.map(c=>c.id));
    const trash=new Map(deletedCards(p).map(t=>[t.id,t]));
    for(const c of p.cards){
      const before=previous.get(c.id);
      if(!before||cardContent(c)!==cardContent(before))c.modifiedAt=Math.max(Date.now(),cardTimestamp(before?.modifiedAt)+1,cardTimestamp(c.modifiedAt));
    }
    for(const c of previous.values())if(!active.has(c.id)&&!trash.has(c.id))trash.set(c.id,{id:c.id,deletedAt:Math.max(Date.now(),cardTimestamp(c.modifiedAt)+1),card:{...c}});
    if(trash.size||p.deletedCards)p.deletedCards=[...trash.values()];
  }
  if(!Wallet.save(JSON.stringify(state)))throw Error("Enregistrement impossible");
}
function notice(s) {
  clearTimeout(timer);
  document.querySelector("#notice").textContent = s;
  timer = setTimeout(
    () => (document.querySelector("#notice").textContent = ""),
    3800,
  );
}
function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function button(label, fn, cls) {
  const b = el("button", label, cls);
  b.onclick = fn;
  return b;
}
function page(id, title) {
  if(pickerCleanup){pickerCleanup();pickerCleanup=null;}
  if(screen==="shopping-ai"&&id!=="shopping-ai"){const s=shoppingAiSession();clearTimeout(s.voiceTimer);s.voiceTimer=null;Wallet.shoppingStopListening();if(s.voicePhase==="listening"||s.voicePhase==="transcribing"){s.voicePhase="idle";s.voiceStatus="";}document.getElementById("lia-voice-dock")?.remove();document.getElementById("lia-composer")?.remove();}
  if(id!=="shopping-ai"){document.getElementById("lia-pinned-actions")?.remove();document.getElementById("lia-delete-dialog")?.remove();}
  screen = id;
  document.body.dataset.screen = id;
  main.replaceChildren();
  const footer = document.querySelector("#home-actions");
  footer.replaceChildren();
  footer.hidden = true;
  document.querySelectorAll("header .wallet-status-icon, header .settings-support-button").forEach(n=>n.remove());
  back.hidden = id === "home" || id === "setup";
  settings.hidden = id === "settings" || id === "setup";
  document.querySelector("#section").textContent = title;
  main.scrollTop = 0;
  if(id==="shopping"||id==="settings") walletNavigation(id==="shopping"?"shopping":"profile");
  paintShoppingAiActivity();
}
function field(label, input) {
  const l = el("label", undefined, "field");
  l.append(el("span", label), input);
  return l;
}
function input(value = "", type = "text") {
  const i = el("input");
  i.type = type;
  i.value = value;
  return i;
}
function select(values, current) {
  const s = el("select");
  for (const [v, t] of values) {
    const o = el("option", t);
    o.value = v;
    s.append(o);
  }
  s.value = current;
  return s;
}
function logo(b) {
  if (b?.logo) {
    const i = el("img", undefined, "logo");
    i.src = "logos/" + b.logo;
    i.alt = "";
    i.loading = "lazy";
    i.onerror=()=>{i.onerror=null;i.replaceWith(logo({name:b.name}));};
    return i;
  }
  return el(
    "span",
    Array.from(b?.name || "★")
      .slice(0, 2)
      .join("")
      .toUpperCase(),
    "logo initial",
  );
}
function row(name, b, fn, end = "›") {
  const r = button("", fn, "row");
  r.append(logo(b), el("b", name), el("span", end));
  return r;
}
const isVoucher = c => c.kind === "voucher";
const isGift = c => c.kind === "gift" || isVoucher(c);
const canEdit = p => !p.link || (p.sharedEditable===true && Wallet.canEditShared(p.link));
const voucherLabel = c => c.unit==="percent" ? (c.amount/100).toLocaleString("fr-FR")+" %" : money(c.amount);
const giftLabel = c => isVoucher(c) ? (c.used?"Utilisé":voucherLabel(c)) : money(c.balanceCents);
const usable = c => !c.used && (!c.expiry||c.expiry>=todayLocal()) && (!c.validFrom||c.validFrom<=todayLocal());
const money = n => (n/100).toLocaleString("fr-FR",{style:"currency",currency:"EUR"});
const validCents = n => Number.isSafeInteger(n) && n>=0 && n<=100000000;
function parseMoney(s) {
  const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1])*100 + Number((m[2]||"").padEnd(2,"0"));
  return validCents(n) ? n : null;
}
function validDate(s) {
  if(s==="") return true;
  if(typeof s!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s+"T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===s;
}
function todayLocal() {
  const d=new Date();
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
function giftFields(c) {
  if(!isGift(c)) return {};
  if(isVoucher(c)){
    if(!["eur","percent"].includes(c.unit)||!validCents(c.amount)||c.amount===0||
       (c.unit==="percent"&&c.amount>10000)||!validDate(c.expiry)||
       !validDate(c.validFrom||"")||(c.validFrom&&c.expiry&&c.validFrom>c.expiry))throw Error("Bon invalide");
    return {kind:"voucher",unit:c.unit,amount:c.amount,validFrom:c.validFrom||"",expiry:c.expiry,used:c.used===true};
  }
  if(!validCents(c.initialCents)||!validCents(c.balanceCents)||!validDate(c.expiry)) throw Error("Carte cadeau invalide");
  return {kind:"gift",initialCents:c.initialCents,balanceCents:c.balanceCents,expiry:c.expiry};
}
function fullExport() {
  const own=state.profiles.filter(p=>!p.link);
  return JSON.stringify({version:2,type:"wallet-backup",exportedAt:new Date().toISOString(),
    preferences:{theme:state.theme,links:state.links},
    profiles:own.map(p=>({version:1,name:p.name,cards:p.cards,deletedCards:deletedCards(p),startupView:startupView(p),brandRegion:countryMode(p),detectedCountry:countryCode(p.detectedCountry),viewPrefs:Object.fromEntries(["dashboard","cards","gifts","shopping"].map(v=>[v,viewPrefs(p,v)])),shopping:shoppingList(p),shoppingHistory:shoppingHistory(p)})),
    activeIndex:Math.max(0,own.findIndex(p=>p.id===state.active))});
}
function backupData(p) {
  return JSON.stringify({version:1,name:p.name,cards:p.cards,...(deletedCards(p).length?{deletedCards:deletedCards(p)}:{})});
}
function setup() {
  page("setup", "Fidélia");
  const p = profile(), name = input(p.name === "Mon profil" ? "" : p.name);
  name.maxLength = 100;
  name.placeholder = "Ex. Mon portefeuille";
  const keep = () => {
    if (!name.value.trim()) { notice("Indique le nom de ton profil."); return false; }
    p.name = name.value.trim();
    state.active = p.id;
    save();
    return true;
  };
  const welcome = el("section", undefined, "welcome-hero");
  welcome.append(el("small", "CARTES & COURSES"), el("h1", "Bienvenue sur Fidélia"), el("p", "Vos cartes, vos courses, votre quotidien."));
  const form = el("section", undefined, "setup-panel");
  form.append(el("h2", "Configurer mon profil"),
    el("p", "Tes cartes restent disponibles hors connexion. Tu peux aussi les sauvegarder automatiquement sur Google Drive."),
    field("Nom du profil", name));
  const actions = el("div", undefined, "setup-actions");
  actions.append(
    button("Créer le profil et choisir Google Drive", () => {
      if (keep()) Wallet.configureBackup(p.id, backupData(p));
    }, "primary"),
    button("Continuer sans sauvegarde Drive", () => {
      if (!keep()) return;
      state.setupDone = true; save(); home();
    }),
    button("Restaurer un profil existant", () => Wallet.importProfile())
  );
  form.append(actions);
  main.append(welcome, form, el("small", "Version installée : " + Wallet.installedVersion(), "installed-version"));
  requestReleaseCheck();
}
const databaseInventories=new Map();
function paintDatabaseInventory(p){
  const area=document.querySelector("#database-inventory");
  if(!area||profile().id!==p.id)return;
  area.replaceChildren();
  const data=databaseInventories.get(p.id);
  if(!data){area.append(el("p","Lance la vérification pour identifier les anciennes copies accessibles.","money-hint"));return;}
  area.append(el("small","Base active","money-hint"),el("b",data.active||"Non configurée"));
  const copies=Array.isArray(data.candidates)?data.candidates:[];
  area.append(el("h3",copies.length+" ancienne(s) copie(s) à vérifier"));
  if(!copies.length)area.append(el("p","Aucune ancienne copie détectée parmi les fichiers autorisés.","money-hint"));
  for(const copy of copies){
    const row=el("section",undefined,"settings-backup-section");
    row.append(el("b",copy.name),el("p",copy.state+(Number.isInteger(copy.count)?" · "+copy.count+" carte(s)":""),"money-hint"));
    if(copy.deletable){
      row.append(button("Supprimer cette copie",()=>{
        const confirmation=el("dialog");confirmation.append(el("h2","Supprimer cette ancienne copie ?"),
          el("p","Vérifie qu’aucun autre téléphone n’utilise ce fichier. La suppression peut être définitive selon le fournisseur."),
          button("Conserver",()=>{confirmation.close();confirmation.remove();}),
          button("Confirmer la suppression",()=>{confirmation.close();confirmation.remove();Wallet.deleteRetiredDatabase(p.id,copy.uri);}));
        main.append(confirmation);confirmation.showModal();
      }));
    }else row.append(el("small","Conservée par sécurité. Vérification manuelle dans Drive.","money-hint"));
    area.append(row);
  }
}
function databaseSettings(p){
  const panel=el("section",undefined,"settings-backup-section");
  const area=el("div");area.id="database-inventory";
  panel.append(el("h3","Base active et anciennes copies"),
    el("p","Une seule base active par profil sur cet appareil. Les exports restent des archives. Seuls les fichiers déjà autorisés peuvent être examinés.","money-hint"),
    button("Vérifier les anciennes bases",()=>{area.replaceChildren(el("p","Vérification…","money-hint"));Wallet.databaseInventory(p.id);}),
    area,button("Ouvrir Google Drive",()=>Wallet.openInvitationDrive()));
  return panel;
}
function backupSettings(p) {
  const panel=el("section");
  const status=Wallet.backupStatus(p.id),shared=Wallet.hasSharedFile(p.id);
  panel.append(el("h2","Sauvegarde automatique"),el("p",status),
    el("p",shared?"Le fichier partagé est la seule base active.":"La base déjà configurée est réutilisée. Aucun nouveau fichier n’est créé à chaque enregistrement."),
    button(status==="Non configurée"?"Configurer la base Drive":"Enregistrer dans la base active",()=>{
      Wallet.configureBackup(p.id,backupData(p));Wallet.databaseInventory(p.id);
    }));
  if(!shared&&status!=="Non configurée")panel.append(button("Désactiver la sauvegarde automatique",()=>{
    Wallet.disableBackup(p.id);Wallet.databaseInventory(p.id);
  }));
  return panel;
}
let releaseState = {kind:"neutral", text:"Version · Vérification en cours", at:0};
let driveState = {key:"", kind:"neutral", text:"Drive · Non vérifié", at:0};
const driveRequests = new Map();
let lastReleaseRequest = 0;
let releasePending = false;
function requestReleaseCheck(force=false){
  if(document.hidden)return;
  const age=Date.now()-lastReleaseRequest;
  if(releasePending&&age<30000)return;
  if(!force&&lastReleaseRequest&&age<60000)return;
  releasePending=true;lastReleaseRequest=Date.now();
  if(!releaseState.at)releaseState={kind:"pending",text:"Version · Vérification…",at:0};
  paintStatus();
  try{Wallet.checkLatestVersion();}catch{releasePending=false;releaseState={kind:"error",text:"Version · Vérification impossible",at:Date.now()};paintStatus();}
}
const statusTime = at => at ? " · " + new Date(at).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}) : "";
function paintStatus() {
  const d = document.querySelector("#drive-status"), v = document.querySelector("#version-status");
  if(d) {
    const p = profile(), stateForProfile = driveState.key === p.id ? driveState : {kind:"neutral",text:"Drive · Non vérifié",at:0};
    d.dataset.kind = stateForProfile.kind;
    statusIconText(d,stateForProfile.text + statusTime(stateForProfile.at)+(driveRequests.has(p.id)?" · Contrôle en cours":""),stateForProfile.kind==="neutral"&&/Non configur/i.test(stateForProfile.text)?"À config.":stateForProfile.kind==="ok"?"Vérifié":undefined);
  }
  if(v) {
    v.dataset.kind = releaseState.kind;
    statusIconText(v,releaseState.text + statusTime(releaseState.at)+(releasePending?" · Contrôle en cours":""));
  }
}
function checkHomeStatus(force = false) {
  requestReleaseCheck(force);
  if(!["home","shopping","settings","sharing","trash"].includes(screen) || document.hidden) return;
  const p = profile();
  requestDriveCheck(p,force);
}
function requestDriveCheck(p,force=false){
  const started=driveRequests.get(p.id);
  if(started&&Date.now()-started<60000)return;
  // Preserve the last confirmed result during periodic checks. Never mark an unverified profile green.
  if(driveState.key!==p.id||!driveState.at)driveState={key:p.id,kind:"pending",text:"Drive · Vérification…",at:0};
  driveRequests.set(p.id,Date.now());
  paintStatus();
  try{Wallet.checkDrive(p.id,p.link||"");}
  catch{driveRequests.delete(p.id);driveState={key:p.id,kind:"error",text:"Drive · Vérification impossible",at:Date.now()};paintStatus();}
}
// Session only: do not put location or store distances in profile backups.
let nearbyMode=false, nearbyBusy=false, nearbyData=null, nearbyAt=0, nearbyMessage="";
let nearbyAttemptAt=0;
function viewPrefs(p=profile(),view=homeView){
  const v=p.viewPrefs?.[view];
  return {nearby:v?.nearby===true,favorites:v?.favorites===true,layout:["list","compact","grid","tiles","flip","linear"].includes(v?.layout)?v.layout:"list"};
}
function setViewPrefs(p,view,patch){
  const old=p.viewPrefs;
  p.viewPrefs={...old,[view]:{...viewPrefs(p,view),...patch}};
  try{save();return true;}catch{p.viewPrefs=old;notice("Préférences non enregistrées. Réessaie.");return false;}
}
function restoreViewPrefs(p=profile(),view=homeView){
  const v=viewPrefs(p,view);nearbyMode=v.nearby;onlyFav=v.favorites;
}
function maybeRefreshNearby(){
  if(nearbyMode&&!nearbyBusy&&Date.now()-nearbyAttemptAt>300000&&(!nearbyData||Date.now()-nearbyAt>300000))startNearby();
}
let redrawNearby=null;
const nearbyKey=s=>brandKey(s);
const nearFamilies=[
 ["auchan","auchansupermarche","auchanhypermarche","auchancity","auchandrive","auchansupermarket"],
 ["carrefour","carrefourmarket","carrefourcity","carrefourexpress","carrefourcontact","carrefourhypermarche"],
 ["leclerc","eleclerc","eleclercdrive","leclercdrive","leclerclocation","eleclerclocation","leclercculture","eleclercculture","espaceculturelleclerc","espacecultureleleclerc","leclercexpress","eleclercstation","leclercstation"],["intermarche","intermarchesuper","intermarchehyper","intermarchecontact","intermarcheexpress"],
 ["mcdonalds","mcdonald","macdonald","macdonalds","mcdo"],["lidl","lidlfrance"],["ikea","ikeafamily"],["starbucks","starbuckscoffee","starbucksrewards"],
 ["superu","hyperu","uexpress","systemeu","utile"]
];
function nearbyKeys(value){
  const k=nearbyKey(value);if(!k)return [];
  const group=nearFamilies.find(g=>g.includes(k)||g.some(x=>x.length>=6&&k.startsWith(x)&&/^(drive|location|express|station|supermarche|hypermarche|market|city|contact|rewards|family|culture|voyages|traiteur|parapharmacie|optique|auto)$/.test(k.slice(x.length))));
  return [...new Set([k,...(group||[]),...(Object.hasOwn(aliases,k)?aliases[k]:[])])];
}
function nearbyIndex(stores){
  const ids=new Map(),names=new Map(),unidentified=new Map(),families=new Map(),locations=new Map();
  const put=(map,key,d)=>{if(key)map.set(key,Math.min(map.get(key)??Infinity,d));};
  const remember=(key,item)=>{if(key&&Number.isFinite(item.lat)&&Number.isFinite(item.lon)&&(!locations.has(key)||item.meters<locations.get(key).meters))locations.set(key,item);};
  for(const item of Array.isArray(stores)?stores:[]){
    const d=item.meters;
    if(!Number.isFinite(d)||d<0||d>2000)continue;
    const id=/^Q[0-9]+$/.test(item.id)?item.id:"";
    const raw=[item.brand,item.name,item.operator,item.altName].filter(Boolean);
    put(ids,id,d);if(id)remember("id:"+id,item);
    for(const value of raw){
      const keys=nearbyKeys(value);
      for(const key of keys){
        put(names,key,d);remember("name:"+key,item);
        if(!id){put(unidentified,key,d);remember("unknown:"+key,item);}
        if(nearFamilies.some(g=>g.includes(key))){put(families,key,d);remember("family:"+key,item);}
      }
      // Store names often append a city, while the card contains only the chain.
      const text=norm(String(value)).replace(/[^a-z0-9]+/g," ").trim();
      for(const group of nearFamilies)for(const prefix of group){
        if(prefix.length>=5&&(text.startsWith(prefix+" ")||text===prefix)){
          for(const key of group){put(families,key,d);remember("family:"+key,item);}
        }
      }
    }
  }
  return {ids,names,unidentified,families,locations};
}
function nearbyMatch(card,index){
  if(!index)return {distance:Infinity};
  const brand=cardBrand(card);
  const id=brand?.id||"";
  const keys=[...new Set([...nearbyKeys(brand?.name),...nearbyKeys(card.name)])];
  const candidates=[];
  const add=(map,prefix,key)=>{const distance=map.get(key);if(Number.isFinite(distance))candidates.push({distance,store:index.locations.get(prefix+key)});};
  if(/^Q[0-9]+$/.test(id)){
    add(index.ids,"id:",id);
    for(const key of keys){add(index.unidentified,"unknown:",key);add(index.families,"family:",key);}
  }else for(const key of keys){add(index.names,"name:",key);add(index.families,"family:",key);}
  return candidates.sort((a,b)=>a.distance-b.distance)[0]||{distance:Infinity};
}
function nearbyDistance(card,index){return nearbyMatch(card,index).distance;}
function nearbyRadiusText(data){return (Number(data?.radiusMeters||2000)/1000).toLocaleString("fr-FR")+" km";}
function nearbyAttribution(){
  return button("© OpenStreetMap",()=>Wallet.site("https://www.openstreetmap.org/copyright"),"nearby-attribution");
}
function nearbyRoute(card,index){
  const store=nearbyMatch(card,index).store;
  if(!store)return null;
  const destination=encodeURIComponent(store.lat+","+store.lon);
  const route=button("Itinéraire",()=>Wallet.site("https://www.google.com/maps/dir/?api=1&destination="+destination+"&travelmode=walking"),"nearby-route");
  route.title="Calculer la distance à parcourir dans Maps";return route;
}
function distanceText(m,accuracy){
  if(accuracy>=500)return m<1000?"≈ moins de 1 km":"≈ "+Math.round(m/1000)+" km";
  if(m<100)return "< 100 m";
  return m<1000?"≈ "+Math.round(m/100)*100+" m":"≈ "+(m/1000).toFixed(1).replace(".",",")+" km";
}
function startNearby(){
  if(nearbyBusy)return;
  nearbyAttemptAt=Date.now();
  nearbyBusy=true;nearbyData=null;nearbyMessage="Recherche de tes enseignes dans un rayon de 2 km…";
  redrawNearby?.();
  Wallet.findNearby();
}

const shoppingSeed=[{"name":"Pommes","category":"Fruits et légumes"},{"name":"Poires","category":"Fruits et légumes"},{"name":"Bananes","category":"Fruits et légumes"},{"name":"Oranges","category":"Fruits et légumes"},{"name":"Clémentines","category":"Fruits et légumes"},{"name":"Mandarines","category":"Fruits et légumes"},{"name":"Citrons","category":"Fruits et légumes"},{"name":"Citrons verts","category":"Fruits et légumes"},{"name":"Pamplemousses","category":"Fruits et légumes"},{"name":"Raisins","category":"Fruits et légumes"},{"name":"Fraises","category":"Fruits et légumes"},{"name":"Framboises","category":"Fruits et légumes"},{"name":"Myrtilles","category":"Fruits et légumes"},{"name":"Mûres","category":"Fruits et légumes"},{"name":"Cerises","category":"Fruits et légumes"},{"name":"Pêches","category":"Fruits et légumes"},{"name":"Nectarines","category":"Fruits et légumes"},{"name":"Abricots","category":"Fruits et légumes"},{"name":"Prunes","category":"Fruits et légumes"},{"name":"Mirabelles","category":"Fruits et légumes"},{"name":"Melon","category":"Fruits et légumes"},{"name":"Pastèque","category":"Fruits et légumes"},{"name":"Kiwi","category":"Fruits et légumes"},{"name":"Ananas","category":"Fruits et légumes"},{"name":"Mangue","category":"Fruits et légumes"},{"name":"Papaye","category":"Fruits et légumes"},{"name":"Avocat","category":"Fruits et légumes"},{"name":"Grenade","category":"Fruits et légumes"},{"name":"Figues","category":"Fruits et légumes"},{"name":"Dattes","category":"Fruits et légumes"},{"name":"Litchis","category":"Fruits et légumes"},{"name":"Fruits de la passion","category":"Fruits et légumes"},{"name":"Noix de coco","category":"Fruits et légumes"},{"name":"Pommes de terre","category":"Fruits et légumes"},{"name":"Patates douces","category":"Fruits et légumes"},{"name":"Carottes","category":"Fruits et légumes"},{"name":"Tomates","category":"Fruits et légumes"},{"name":"Tomates cerises","category":"Fruits et légumes"},{"name":"Concombres","category":"Fruits et légumes"},{"name":"Courgettes","category":"Fruits et légumes"},{"name":"Aubergines","category":"Fruits et légumes"},{"name":"Poivrons","category":"Fruits et légumes"},{"name":"Oignons","category":"Fruits et légumes"},{"name":"Oignons rouges","category":"Fruits et légumes"},{"name":"Échalotes","category":"Fruits et légumes"},{"name":"Ail","category":"Fruits et légumes"},{"name":"Poireaux","category":"Fruits et légumes"},{"name":"Brocolis","category":"Fruits et légumes"},{"name":"Chou-fleur","category":"Fruits et légumes"},{"name":"Chou blanc","category":"Fruits et légumes"},{"name":"Chou rouge","category":"Fruits et légumes"},{"name":"Choux de Bruxelles","category":"Fruits et légumes"},{"name":"Chou kale","category":"Fruits et légumes"},{"name":"Épinards","category":"Fruits et légumes"},{"name":"Salade verte","category":"Fruits et légumes"},{"name":"Laitue","category":"Fruits et légumes"},{"name":"Mâche","category":"Fruits et légumes"},{"name":"Roquette","category":"Fruits et légumes"},{"name":"Endives","category":"Fruits et légumes"},{"name":"Radis","category":"Fruits et légumes"},{"name":"Navets","category":"Fruits et légumes"},{"name":"Betteraves","category":"Fruits et légumes"},{"name":"Céleri branche","category":"Fruits et légumes"},{"name":"Céleri-rave","category":"Fruits et légumes"},{"name":"Fenouil","category":"Fruits et légumes"},{"name":"Asperges","category":"Fruits et légumes"},{"name":"Haricots verts","category":"Fruits et légumes"},{"name":"Petits pois","category":"Fruits et légumes"},{"name":"Champignons de Paris","category":"Fruits et légumes"},{"name":"Pleurotes","category":"Fruits et légumes"},{"name":"Cèpes","category":"Fruits et légumes"},{"name":"Girolles","category":"Fruits et légumes"},{"name":"Artichauts","category":"Fruits et légumes"},{"name":"Potiron","category":"Fruits et légumes"},{"name":"Potimarron","category":"Fruits et légumes"},{"name":"Courge butternut","category":"Fruits et légumes"},{"name":"Gingembre","category":"Fruits et légumes"},{"name":"Persil","category":"Fruits et légumes"},{"name":"Ciboulette","category":"Fruits et légumes"},{"name":"Basilic","category":"Fruits et légumes"},{"name":"Coriandre","category":"Fruits et légumes"},{"name":"Menthe","category":"Fruits et légumes"},{"name":"Aneth","category":"Fruits et légumes"},{"name":"Thym","category":"Fruits et légumes"},{"name":"Romarin","category":"Fruits et légumes"},{"name":"Viande hachée","category":"Viandes et volailles"},{"name":"Steak haché","category":"Viandes et volailles"},{"name":"Steak de bœuf","category":"Viandes et volailles"},{"name":"Entrecôte","category":"Viandes et volailles"},{"name":"Faux-filet","category":"Viandes et volailles"},{"name":"Filet de bœuf","category":"Viandes et volailles"},{"name":"Bavette","category":"Viandes et volailles"},{"name":"Paleron","category":"Viandes et volailles"},{"name":"Bœuf à bourguignon","category":"Viandes et volailles"},{"name":"Rôti de bœuf","category":"Viandes et volailles"},{"name":"Escalopes de veau","category":"Viandes et volailles"},{"name":"Côtes de veau","category":"Viandes et volailles"},{"name":"Blanquette de veau","category":"Viandes et volailles"},{"name":"Rôti de veau","category":"Viandes et volailles"},{"name":"Côtes de porc","category":"Viandes et volailles"},{"name":"Filet mignon","category":"Viandes et volailles"},{"name":"Rôti de porc","category":"Viandes et volailles"},{"name":"Échine de porc","category":"Viandes et volailles"},{"name":"Poitrine de porc","category":"Viandes et volailles"},{"name":"Travers de porc","category":"Viandes et volailles"},{"name":"Sauté de porc","category":"Viandes et volailles"},{"name":"Poulet entier","category":"Viandes et volailles"},{"name":"Blancs de poulet","category":"Viandes et volailles"},{"name":"Cuisses de poulet","category":"Viandes et volailles"},{"name":"Pilons de poulet","category":"Viandes et volailles"},{"name":"Ailes de poulet","category":"Viandes et volailles"},{"name":"Escalopes de poulet","category":"Viandes et volailles"},{"name":"Filets de dinde","category":"Viandes et volailles"},{"name":"Escalopes de dinde","category":"Viandes et volailles"},{"name":"Magret de canard","category":"Viandes et volailles"},{"name":"Cuisses de canard","category":"Viandes et volailles"},{"name":"Gigot d’agneau","category":"Viandes et volailles"},{"name":"Côtelettes d’agneau","category":"Viandes et volailles"},{"name":"Épaule d’agneau","category":"Viandes et volailles"},{"name":"Merguez","category":"Viandes et volailles"},{"name":"Chipolatas","category":"Viandes et volailles"},{"name":"Saucisses","category":"Viandes et volailles"},{"name":"Boulettes de viande","category":"Viandes et volailles"},{"name":"Foie de veau","category":"Viandes et volailles"},{"name":"Lapin","category":"Viandes et volailles"},{"name":"Jambon","category":"Charcuterie"},{"name":"Jambon blanc","category":"Charcuterie"},{"name":"Jambon cru","category":"Charcuterie"},{"name":"Jambon fumé","category":"Charcuterie"},{"name":"Jambon de dinde","category":"Charcuterie"},{"name":"Blanc de poulet en tranches","category":"Charcuterie"},{"name":"Lardons","category":"Charcuterie"},{"name":"Lardons fumés","category":"Charcuterie"},{"name":"Bacon","category":"Charcuterie"},{"name":"Saucisson sec","category":"Charcuterie"},{"name":"Chorizo","category":"Charcuterie"},{"name":"Salami","category":"Charcuterie"},{"name":"Rosette","category":"Charcuterie"},{"name":"Mortadelle","category":"Charcuterie"},{"name":"Pâté","category":"Charcuterie"},{"name":"Rillettes","category":"Charcuterie"},{"name":"Terrine","category":"Charcuterie"},{"name":"Boudin noir","category":"Charcuterie"},{"name":"Boudin blanc","category":"Charcuterie"},{"name":"Saucisses de Strasbourg","category":"Charcuterie"},{"name":"Saucisses fumées","category":"Charcuterie"},{"name":"Andouille","category":"Charcuterie"},{"name":"Coppa","category":"Charcuterie"},{"name":"Pancetta","category":"Charcuterie"},{"name":"Saumon","category":"Poissons et fruits de mer"},{"name":"Saumon fumé","category":"Poissons et fruits de mer"},{"name":"Truite","category":"Poissons et fruits de mer"},{"name":"Truite fumée","category":"Poissons et fruits de mer"},{"name":"Cabillaud","category":"Poissons et fruits de mer"},{"name":"Colin","category":"Poissons et fruits de mer"},{"name":"Lieu noir","category":"Poissons et fruits de mer"},{"name":"Lieu jaune","category":"Poissons et fruits de mer"},{"name":"Merlu","category":"Poissons et fruits de mer"},{"name":"Sole","category":"Poissons et fruits de mer"},{"name":"Dorade","category":"Poissons et fruits de mer"},{"name":"Bar","category":"Poissons et fruits de mer"},{"name":"Maquereau","category":"Poissons et fruits de mer"},{"name":"Sardines","category":"Poissons et fruits de mer"},{"name":"Thon","category":"Poissons et fruits de mer"},{"name":"Anchois","category":"Poissons et fruits de mer"},{"name":"Hareng","category":"Poissons et fruits de mer"},{"name":"Crevettes","category":"Poissons et fruits de mer"},{"name":"Gambas","category":"Poissons et fruits de mer"},{"name":"Moules","category":"Poissons et fruits de mer"},{"name":"Huîtres","category":"Poissons et fruits de mer"},{"name":"Coquilles Saint-Jacques","category":"Poissons et fruits de mer"},{"name":"Calamars","category":"Poissons et fruits de mer"},{"name":"Poulpe","category":"Poissons et fruits de mer"},{"name":"Crabe","category":"Poissons et fruits de mer"},{"name":"Surimi","category":"Poissons et fruits de mer"},{"name":"Filets de poisson","category":"Poissons et fruits de mer"},{"name":"Poisson pané","category":"Poissons et fruits de mer"},{"name":"Fromage","category":"Fromages"},{"name":"Emmental","category":"Fromages"},{"name":"Emmental râpé","category":"Fromages"},{"name":"Gruyère","category":"Fromages"},{"name":"Comté","category":"Fromages"},{"name":"Beaufort","category":"Fromages"},{"name":"Abondance","category":"Fromages"},{"name":"Tomme de Savoie","category":"Fromages"},{"name":"Raclette","category":"Fromages"},{"name":"Reblochon","category":"Fromages"},{"name":"Morbier","category":"Fromages"},{"name":"Mont d’Or","category":"Fromages"},{"name":"Camembert","category":"Fromages"},{"name":"Brie","category":"Fromages"},{"name":"Coulommiers","category":"Fromages"},{"name":"Chaource","category":"Fromages"},{"name":"Saint-Nectaire","category":"Fromages"},{"name":"Cantal","category":"Fromages"},{"name":"Salers","category":"Fromages"},{"name":"Munster","category":"Fromages"},{"name":"Maroilles","category":"Fromages"},{"name":"Époisses","category":"Fromages"},{"name":"Pont-l’Évêque","category":"Fromages"},{"name":"Livarot","category":"Fromages"},{"name":"Roquefort","category":"Fromages"},{"name":"Bleu d’Auvergne","category":"Fromages"},{"name":"Fourme d’Ambert","category":"Fromages"},{"name":"Bleu des Causses","category":"Fromages"},{"name":"Chèvre frais","category":"Fromages"},{"name":"Bûche de chèvre","category":"Fromages"},{"name":"Crottin de chèvre","category":"Fromages"},{"name":"Chavignol","category":"Fromages"},{"name":"Rocamadour","category":"Fromages"},{"name":"Pélardon","category":"Fromages"},{"name":"Picodon","category":"Fromages"},{"name":"Ossau-Iraty","category":"Fromages"},{"name":"Mozzarella","category":"Fromages"},{"name":"Burrata","category":"Fromages"},{"name":"Ricotta","category":"Fromages"},{"name":"Parmesan","category":"Fromages"},{"name":"Grana Padano","category":"Fromages"},{"name":"Pecorino","category":"Fromages"},{"name":"Gorgonzola","category":"Fromages"},{"name":"Mascarpone","category":"Fromages"},{"name":"Feta","category":"Fromages"},{"name":"Halloumi","category":"Fromages"},{"name":"Gouda","category":"Fromages"},{"name":"Edam","category":"Fromages"},{"name":"Cheddar","category":"Fromages"},{"name":"Mimolette","category":"Fromages"},{"name":"Provolone","category":"Fromages"},{"name":"Fromage frais","category":"Fromages"},{"name":"Fromage à tartiner","category":"Fromages"},{"name":"Fromage fondu","category":"Fromages"},{"name":"Fromage en tranches","category":"Fromages"},{"name":"Lait","category":"Laitages et œufs"},{"name":"Lait entier","category":"Laitages et œufs"},{"name":"Lait demi-écrémé","category":"Laitages et œufs"},{"name":"Lait écrémé","category":"Laitages et œufs"},{"name":"Lait sans lactose","category":"Laitages et œufs"},{"name":"Lait de chèvre","category":"Laitages et œufs"},{"name":"Lait de brebis","category":"Laitages et œufs"},{"name":"Œufs","category":"Laitages et œufs"},{"name":"Beurre doux","category":"Laitages et œufs"},{"name":"Beurre demi-sel","category":"Laitages et œufs"},{"name":"Beurre salé","category":"Laitages et œufs"},{"name":"Margarine","category":"Laitages et œufs"},{"name":"Crème fraîche","category":"Laitages et œufs"},{"name":"Crème liquide","category":"Laitages et œufs"},{"name":"Crème épaisse","category":"Laitages et œufs"},{"name":"Crème légère","category":"Laitages et œufs"},{"name":"Crème fleurette","category":"Laitages et œufs"},{"name":"Yaourts nature","category":"Laitages et œufs"},{"name":"Yaourts aux fruits","category":"Laitages et œufs"},{"name":"Yaourts grecs","category":"Laitages et œufs"},{"name":"Fromage blanc","category":"Laitages et œufs"},{"name":"Petits-suisses","category":"Laitages et œufs"},{"name":"Skyr","category":"Laitages et œufs"},{"name":"Faisselle","category":"Laitages et œufs"},{"name":"Desserts lactés","category":"Laitages et œufs"},{"name":"Riz au lait","category":"Laitages et œufs"},{"name":"Semoule au lait","category":"Laitages et œufs"},{"name":"Flan","category":"Laitages et œufs"},{"name":"Crème dessert","category":"Laitages et œufs"},{"name":"Mousse au chocolat","category":"Laitages et œufs"},{"name":"Boisson d’avoine","category":"Laitages et œufs"},{"name":"Boisson de soja","category":"Laitages et œufs"},{"name":"Boisson d’amande","category":"Laitages et œufs"},{"name":"Pâtes","category":"Épicerie salée"},{"name":"Spaghetti","category":"Épicerie salée"},{"name":"Penne","category":"Épicerie salée"},{"name":"Coquillettes","category":"Épicerie salée"},{"name":"Fusilli","category":"Épicerie salée"},{"name":"Tagliatelles","category":"Épicerie salée"},{"name":"Lasagnes","category":"Épicerie salée"},{"name":"Riz","category":"Épicerie salée"},{"name":"Riz basmati","category":"Épicerie salée"},{"name":"Riz complet","category":"Épicerie salée"},{"name":"Riz à risotto","category":"Épicerie salée"},{"name":"Semoule","category":"Épicerie salée"},{"name":"Boulgour","category":"Épicerie salée"},{"name":"Quinoa","category":"Épicerie salée"},{"name":"Couscous","category":"Épicerie salée"},{"name":"Lentilles","category":"Épicerie salée"},{"name":"Lentilles corail","category":"Épicerie salée"},{"name":"Pois chiches","category":"Épicerie salée"},{"name":"Haricots rouges","category":"Épicerie salée"},{"name":"Haricots blancs","category":"Épicerie salée"},{"name":"Pois cassés","category":"Épicerie salée"},{"name":"Flocons d’avoine","category":"Épicerie salée"},{"name":"Farine de blé","category":"Épicerie salée"},{"name":"Farine complète","category":"Épicerie salée"},{"name":"Fécule de maïs","category":"Épicerie salée"},{"name":"Chapelure","category":"Épicerie salée"},{"name":"Sel","category":"Épicerie salée"},{"name":"Poivre","category":"Épicerie salée"},{"name":"Paprika","category":"Épicerie salée"},{"name":"Curry","category":"Épicerie salée"},{"name":"Cumin","category":"Épicerie salée"},{"name":"Curcuma","category":"Épicerie salée"},{"name":"Cannelle","category":"Épicerie salée"},{"name":"Piment","category":"Épicerie salée"},{"name":"Muscade","category":"Épicerie salée"},{"name":"Herbes de Provence","category":"Épicerie salée"},{"name":"Bouillon de volaille","category":"Épicerie salée"},{"name":"Bouillon de légumes","category":"Épicerie salée"},{"name":"Bouillon de bœuf","category":"Épicerie salée"},{"name":"Huile d’olive","category":"Épicerie salée"},{"name":"Huile de tournesol","category":"Épicerie salée"},{"name":"Huile de colza","category":"Épicerie salée"},{"name":"Vinaigre balsamique","category":"Épicerie salée"},{"name":"Vinaigre de cidre","category":"Épicerie salée"},{"name":"Moutarde","category":"Épicerie salée"},{"name":"Ketchup","category":"Épicerie salée"},{"name":"Mayonnaise","category":"Épicerie salée"},{"name":"Sauce soja","category":"Épicerie salée"},{"name":"Sauce tomate","category":"Épicerie salée"},{"name":"Pesto","category":"Épicerie salée"},{"name":"Sauce barbecue","category":"Épicerie salée"},{"name":"Sauce piquante","category":"Épicerie salée"},{"name":"Cornichons","category":"Épicerie salée"},{"name":"Olives","category":"Épicerie salée"},{"name":"Câpres","category":"Épicerie salée"},{"name":"Concentré de tomate","category":"Épicerie salée"},{"name":"Tomates pelées","category":"Épicerie salée"},{"name":"Maïs en conserve","category":"Épicerie salée"},{"name":"Petits pois en conserve","category":"Épicerie salée"},{"name":"Thon en conserve","category":"Épicerie salée"},{"name":"Sardines en conserve","category":"Épicerie salée"},{"name":"Maquereaux en conserve","category":"Épicerie salée"},{"name":"Champignons en conserve","category":"Épicerie salée"},{"name":"Soupe","category":"Épicerie salée"},{"name":"Chips","category":"Épicerie salée"},{"name":"Crackers","category":"Épicerie salée"},{"name":"Biscuits apéritifs","category":"Épicerie salée"},{"name":"Cacahuètes","category":"Épicerie salée"},{"name":"Noix de cajou","category":"Épicerie salée"},{"name":"Amandes","category":"Épicerie salée"},{"name":"Pistaches","category":"Épicerie salée"},{"name":"Noisettes","category":"Épicerie salée"},{"name":"Noix","category":"Épicerie salée"},{"name":"Graines de tournesol","category":"Épicerie salée"},{"name":"Graines de sésame","category":"Épicerie salée"},{"name":"Nouilles","category":"Épicerie salée"},{"name":"Vermicelles","category":"Épicerie salée"},{"name":"Galettes de riz","category":"Épicerie salée"},{"name":"Tortillas","category":"Épicerie salée"},{"name":"Pain de mie","category":"Épicerie salée"},{"name":"Sucre","category":"Épicerie sucrée"},{"name":"Sucre roux","category":"Épicerie sucrée"},{"name":"Sucre glace","category":"Épicerie sucrée"},{"name":"Miel","category":"Épicerie sucrée"},{"name":"Confiture","category":"Épicerie sucrée"},{"name":"Compote","category":"Épicerie sucrée"},{"name":"Pâte à tartiner","category":"Épicerie sucrée"},{"name":"Chocolat noir","category":"Épicerie sucrée"},{"name":"Chocolat au lait","category":"Épicerie sucrée"},{"name":"Chocolat blanc","category":"Épicerie sucrée"},{"name":"Cacao en poudre","category":"Épicerie sucrée"},{"name":"Céréales","category":"Épicerie sucrée"},{"name":"Muesli","category":"Épicerie sucrée"},{"name":"Granola","category":"Épicerie sucrée"},{"name":"Biscuits","category":"Épicerie sucrée"},{"name":"Cookies","category":"Épicerie sucrée"},{"name":"Madeleines","category":"Épicerie sucrée"},{"name":"Gaufres","category":"Épicerie sucrée"},{"name":"Biscottes","category":"Épicerie sucrée"},{"name":"Pain d’épices","category":"Épicerie sucrée"},{"name":"Bonbons","category":"Épicerie sucrée"},{"name":"Guimauves","category":"Épicerie sucrée"},{"name":"Fruits secs","category":"Épicerie sucrée"},{"name":"Raisins secs","category":"Épicerie sucrée"},{"name":"Pruneaux","category":"Épicerie sucrée"},{"name":"Abricots secs","category":"Épicerie sucrée"},{"name":"Sirop d’érable","category":"Épicerie sucrée"},{"name":"Levure chimique","category":"Épicerie sucrée"},{"name":"Levure boulangère","category":"Épicerie sucrée"},{"name":"Sucre vanillé","category":"Épicerie sucrée"},{"name":"Vanille","category":"Épicerie sucrée"},{"name":"Pépites de chocolat","category":"Épicerie sucrée"},{"name":"Poudre d’amandes","category":"Épicerie sucrée"},{"name":"Noix de coco râpée","category":"Épicerie sucrée"},{"name":"Gélatine","category":"Épicerie sucrée"},{"name":"Agar-agar","category":"Épicerie sucrée"},{"name":"Baguette","category":"Boulangerie et pâtisserie"},{"name":"Pain complet","category":"Boulangerie et pâtisserie"},{"name":"Pain de campagne","category":"Boulangerie et pâtisserie"},{"name":"Pain aux céréales","category":"Boulangerie et pâtisserie"},{"name":"Pain de seigle","category":"Boulangerie et pâtisserie"},{"name":"Pain au levain","category":"Boulangerie et pâtisserie"},{"name":"Pain burger","category":"Boulangerie et pâtisserie"},{"name":"Pain pita","category":"Boulangerie et pâtisserie"},{"name":"Pain viennois","category":"Boulangerie et pâtisserie"},{"name":"Brioche","category":"Boulangerie et pâtisserie"},{"name":"Croissants","category":"Boulangerie et pâtisserie"},{"name":"Pains au chocolat","category":"Boulangerie et pâtisserie"},{"name":"Pains aux raisins","category":"Boulangerie et pâtisserie"},{"name":"Chaussons aux pommes","category":"Boulangerie et pâtisserie"},{"name":"Éclairs","category":"Boulangerie et pâtisserie"},{"name":"Tarte aux pommes","category":"Boulangerie et pâtisserie"},{"name":"Tarte au citron","category":"Boulangerie et pâtisserie"},{"name":"Gâteau au chocolat","category":"Boulangerie et pâtisserie"},{"name":"Flan pâtissier","category":"Boulangerie et pâtisserie"},{"name":"Pâte feuilletée","category":"Boulangerie et pâtisserie"},{"name":"Pâte brisée","category":"Boulangerie et pâtisserie"},{"name":"Pâte sablée","category":"Boulangerie et pâtisserie"},{"name":"Pâte à pizza","category":"Boulangerie et pâtisserie"},{"name":"Pizza fraîche","category":"Traiteur et frais"},{"name":"Quiche","category":"Traiteur et frais"},{"name":"Tarte salée","category":"Traiteur et frais"},{"name":"Salade composée","category":"Traiteur et frais"},{"name":"Taboulé","category":"Traiteur et frais"},{"name":"Carottes râpées","category":"Traiteur et frais"},{"name":"Céleri rémoulade","category":"Traiteur et frais"},{"name":"Coleslaw","category":"Traiteur et frais"},{"name":"Houmous","category":"Traiteur et frais"},{"name":"Guacamole","category":"Traiteur et frais"},{"name":"Tzatziki","category":"Traiteur et frais"},{"name":"Raviolis frais","category":"Traiteur et frais"},{"name":"Tortellinis","category":"Traiteur et frais"},{"name":"Gnocchis","category":"Traiteur et frais"},{"name":"Pâtes fraîches","category":"Traiteur et frais"},{"name":"Crêpes","category":"Traiteur et frais"},{"name":"Galettes bretonnes","category":"Traiteur et frais"},{"name":"Croque-monsieur","category":"Traiteur et frais"},{"name":"Sandwichs","category":"Traiteur et frais"},{"name":"Sushis","category":"Traiteur et frais"},{"name":"Nems","category":"Traiteur et frais"},{"name":"Samoussas","category":"Traiteur et frais"},{"name":"Falafels","category":"Traiteur et frais"},{"name":"Tofu","category":"Traiteur et frais"},{"name":"Tempeh","category":"Traiteur et frais"},{"name":"Seitan","category":"Traiteur et frais"},{"name":"Lasagnes fraîches","category":"Traiteur et frais"},{"name":"Gratin","category":"Traiteur et frais"},{"name":"Purée fraîche","category":"Traiteur et frais"},{"name":"Frites surgelées","category":"Surgelés"},{"name":"Pommes noisettes","category":"Surgelés"},{"name":"Pommes dauphine","category":"Surgelés"},{"name":"Légumes surgelés","category":"Surgelés"},{"name":"Haricots verts surgelés","category":"Surgelés"},{"name":"Épinards surgelés","category":"Surgelés"},{"name":"Brocolis surgelés","category":"Surgelés"},{"name":"Petits pois surgelés","category":"Surgelés"},{"name":"Fruits rouges surgelés","category":"Surgelés"},{"name":"Poisson surgelé","category":"Surgelés"},{"name":"Crevettes surgelées","category":"Surgelés"},{"name":"Steaks hachés surgelés","category":"Surgelés"},{"name":"Nuggets","category":"Surgelés"},{"name":"Pizza surgelée","category":"Surgelés"},{"name":"Plats cuisinés surgelés","category":"Surgelés"},{"name":"Glace vanille","category":"Surgelés"},{"name":"Glace chocolat","category":"Surgelés"},{"name":"Sorbet","category":"Surgelés"},{"name":"Bâtonnets glacés","category":"Surgelés"},{"name":"Glaçons","category":"Surgelés"},{"name":"Eau plate","category":"Boissons"},{"name":"Eau gazeuse","category":"Boissons"},{"name":"Jus d’orange","category":"Boissons"},{"name":"Jus de pomme","category":"Boissons"},{"name":"Jus multifruits","category":"Boissons"},{"name":"Jus de raisin","category":"Boissons"},{"name":"Jus d’ananas","category":"Boissons"},{"name":"Nectar de fruits","category":"Boissons"},{"name":"Soda","category":"Boissons"},{"name":"Cola","category":"Boissons"},{"name":"Limonade","category":"Boissons"},{"name":"Thé glacé","category":"Boissons"},{"name":"Sirop de grenadine","category":"Boissons"},{"name":"Sirop de menthe","category":"Boissons"},{"name":"Café moulu","category":"Boissons"},{"name":"Café en grains","category":"Boissons"},{"name":"Café soluble","category":"Boissons"},{"name":"Capsules de café","category":"Boissons"},{"name":"Thé noir","category":"Boissons"},{"name":"Thé vert","category":"Boissons"},{"name":"Infusion","category":"Boissons"},{"name":"Chocolat à boire","category":"Boissons"},{"name":"Bière sans alcool","category":"Boissons"},{"name":"Vin rouge","category":"Boissons"},{"name":"Vin blanc","category":"Boissons"},{"name":"Vin rosé","category":"Boissons"},{"name":"Cidre","category":"Boissons"},{"name":"Bière","category":"Boissons"},{"name":"Lessive liquide","category":"DPH – droguerie et entretien"},{"name":"Lessive en poudre","category":"DPH – droguerie et entretien"},{"name":"Lessive en capsules","category":"DPH – droguerie et entretien"},{"name":"Assouplissant","category":"DPH – droguerie et entretien"},{"name":"Détachant textile","category":"DPH – droguerie et entretien"},{"name":"Savon de Marseille","category":"DPH – droguerie et entretien"},{"name":"Liquide vaisselle","category":"DPH – droguerie et entretien"},{"name":"Tablettes lave-vaisselle","category":"DPH – droguerie et entretien"},{"name":"Sel régénérant","category":"DPH – droguerie et entretien"},{"name":"Liquide de rinçage","category":"DPH – droguerie et entretien"},{"name":"Nettoyant multi-usage","category":"DPH – droguerie et entretien"},{"name":"Nettoyant vitres","category":"DPH – droguerie et entretien"},{"name":"Nettoyant sols","category":"DPH – droguerie et entretien"},{"name":"Nettoyant cuisine","category":"DPH – droguerie et entretien"},{"name":"Nettoyant salle de bain","category":"DPH – droguerie et entretien"},{"name":"Gel WC","category":"DPH – droguerie et entretien"},{"name":"Détartrant","category":"DPH – droguerie et entretien"},{"name":"Dégraissant","category":"DPH – droguerie et entretien"},{"name":"Désinfectant ménager","category":"DPH – droguerie et entretien"},{"name":"Eau de Javel","category":"DPH – droguerie et entretien"},{"name":"Vinaigre ménager","category":"DPH – droguerie et entretien"},{"name":"Bicarbonate de soude","category":"DPH – droguerie et entretien"},{"name":"Acide citrique","category":"DPH – droguerie et entretien"},{"name":"Nettoyant four","category":"DPH – droguerie et entretien"},{"name":"Nettoyant inox","category":"DPH – droguerie et entretien"},{"name":"Produit parquet","category":"DPH – droguerie et entretien"},{"name":"Nettoyant tapis","category":"DPH – droguerie et entretien"},{"name":"Déboucheur","category":"DPH – droguerie et entretien"},{"name":"Désodorisant","category":"DPH – droguerie et entretien"},{"name":"Éponges","category":"DPH – droguerie et entretien"},{"name":"Éponges grattantes","category":"DPH – droguerie et entretien"},{"name":"Brosses à vaisselle","category":"DPH – droguerie et entretien"},{"name":"Chiffons microfibres","category":"DPH – droguerie et entretien"},{"name":"Serpillières","category":"DPH – droguerie et entretien"},{"name":"Balai","category":"DPH – droguerie et entretien"},{"name":"Pelle et balayette","category":"DPH – droguerie et entretien"},{"name":"Gants de ménage","category":"DPH – droguerie et entretien"},{"name":"Sacs aspirateur","category":"DPH – droguerie et entretien"},{"name":"Filtres aspirateur","category":"DPH – droguerie et entretien"},{"name":"Lingettes ménagères","category":"DPH – droguerie et entretien"},{"name":"Papier toilette","category":"DPH – parfumerie et hygiène"},{"name":"Mouchoirs","category":"DPH – parfumerie et hygiène"},{"name":"Gel douche","category":"DPH – parfumerie et hygiène"},{"name":"Savon","category":"DPH – parfumerie et hygiène"},{"name":"Savon liquide","category":"DPH – parfumerie et hygiène"},{"name":"Shampoing","category":"DPH – parfumerie et hygiène"},{"name":"Après-shampoing","category":"DPH – parfumerie et hygiène"},{"name":"Masque capillaire","category":"DPH – parfumerie et hygiène"},{"name":"Dentifrice","category":"DPH – parfumerie et hygiène"},{"name":"Brosse à dents","category":"DPH – parfumerie et hygiène"},{"name":"Bain de bouche","category":"DPH – parfumerie et hygiène"},{"name":"Fil dentaire","category":"DPH – parfumerie et hygiène"},{"name":"Déodorant","category":"DPH – parfumerie et hygiène"},{"name":"Crème hydratante","category":"DPH – parfumerie et hygiène"},{"name":"Crème visage","category":"DPH – parfumerie et hygiène"},{"name":"Crème mains","category":"DPH – parfumerie et hygiène"},{"name":"Crème solaire","category":"DPH – parfumerie et hygiène"},{"name":"Baume à lèvres","category":"DPH – parfumerie et hygiène"},{"name":"Rasoirs","category":"DPH – parfumerie et hygiène"},{"name":"Lames de rasoir","category":"DPH – parfumerie et hygiène"},{"name":"Mousse à raser","category":"DPH – parfumerie et hygiène"},{"name":"Après-rasage","category":"DPH – parfumerie et hygiène"},{"name":"Cotons démaquillants","category":"DPH – parfumerie et hygiène"},{"name":"Coton-tiges","category":"DPH – parfumerie et hygiène"},{"name":"Lingettes démaquillantes","category":"DPH – parfumerie et hygiène"},{"name":"Eau micellaire","category":"DPH – parfumerie et hygiène"},{"name":"Démaquillant","category":"DPH – parfumerie et hygiène"},{"name":"Serviettes hygiéniques","category":"DPH – parfumerie et hygiène"},{"name":"Tampons","category":"DPH – parfumerie et hygiène"},{"name":"Protège-slips","category":"DPH – parfumerie et hygiène"},{"name":"Coupe menstruelle","category":"DPH – parfumerie et hygiène"},{"name":"Gel hydroalcoolique","category":"DPH – parfumerie et hygiène"},{"name":"Parfum","category":"DPH – parfumerie et hygiène"},{"name":"Brosse à cheveux","category":"DPH – parfumerie et hygiène"},{"name":"Peigne","category":"DPH – parfumerie et hygiène"},{"name":"Élastiques à cheveux","category":"DPH – parfumerie et hygiène"},{"name":"Vernis à ongles","category":"DPH – parfumerie et hygiène"},{"name":"Dissolvant","category":"DPH – parfumerie et hygiène"},{"name":"Pansements","category":"DPH – parfumerie et hygiène"},{"name":"Essuie-tout","category":"Consommables et maison"},{"name":"Sacs poubelle","category":"Consommables et maison"},{"name":"Papier aluminium","category":"Consommables et maison"},{"name":"Film alimentaire","category":"Consommables et maison"},{"name":"Papier cuisson","category":"Consommables et maison"},{"name":"Sacs congélation","category":"Consommables et maison"},{"name":"Sacs de conservation","category":"Consommables et maison"},{"name":"Filtres à café","category":"Consommables et maison"},{"name":"Serviettes en papier","category":"Consommables et maison"},{"name":"Nappes en papier","category":"Consommables et maison"},{"name":"Assiettes jetables","category":"Consommables et maison"},{"name":"Gobelets","category":"Consommables et maison"},{"name":"Pailles","category":"Consommables et maison"},{"name":"Couverts jetables","category":"Consommables et maison"},{"name":"Boîtes alimentaires","category":"Consommables et maison"},{"name":"Bocaux","category":"Consommables et maison"},{"name":"Bougies","category":"Consommables et maison"},{"name":"Allumettes","category":"Consommables et maison"},{"name":"Briquet","category":"Consommables et maison"},{"name":"Piles AA","category":"Consommables et maison"},{"name":"Piles AAA","category":"Consommables et maison"},{"name":"Piles bouton","category":"Consommables et maison"},{"name":"Ampoules LED","category":"Consommables et maison"},{"name":"Ruban adhésif","category":"Consommables et maison"},{"name":"Colle","category":"Consommables et maison"},{"name":"Ficelle","category":"Consommables et maison"},{"name":"Ciseaux","category":"Consommables et maison"},{"name":"Papier imprimante","category":"Consommables et maison"},{"name":"Enveloppes","category":"Consommables et maison"},{"name":"Stylos","category":"Consommables et maison"},{"name":"Crayons","category":"Consommables et maison"},{"name":"Cahiers","category":"Consommables et maison"},{"name":"Carnets","category":"Consommables et maison"},{"name":"Cartouches d’encre","category":"Consommables et maison"},{"name":"Sacs de rangement","category":"Consommables et maison"},{"name":"Pinces à linge","category":"Consommables et maison"},{"name":"Cintres","category":"Consommables et maison"},{"name":"Couches","category":"Bébé et enfant"},{"name":"Couches-culottes","category":"Bébé et enfant"},{"name":"Lingettes bébé","category":"Bébé et enfant"},{"name":"Liniment","category":"Bébé et enfant"},{"name":"Gel lavant bébé","category":"Bébé et enfant"},{"name":"Crème pour le change","category":"Bébé et enfant"},{"name":"Cotons bébé","category":"Bébé et enfant"},{"name":"Sérum physiologique","category":"Bébé et enfant"},{"name":"Lait infantile","category":"Bébé et enfant"},{"name":"Petits pots de légumes","category":"Bébé et enfant"},{"name":"Petits pots de fruits","category":"Bébé et enfant"},{"name":"Compotes bébé","category":"Bébé et enfant"},{"name":"Céréales infantiles","category":"Bébé et enfant"},{"name":"Biberons","category":"Bébé et enfant"},{"name":"Tétines","category":"Bébé et enfant"},{"name":"Sucettes","category":"Bébé et enfant"},{"name":"Bavoirs","category":"Bébé et enfant"},{"name":"Croquettes chat","category":"Animaux"},{"name":"Croquettes chien","category":"Animaux"},{"name":"Pâtée chat","category":"Animaux"},{"name":"Pâtée chien","category":"Animaux"},{"name":"Friandises chat","category":"Animaux"},{"name":"Friandises chien","category":"Animaux"},{"name":"Litière chat","category":"Animaux"},{"name":"Sacs à déjections","category":"Animaux"},{"name":"Foin","category":"Animaux"},{"name":"Granulés lapin","category":"Animaux"},{"name":"Granulés cobaye","category":"Animaux"},{"name":"Graines oiseaux","category":"Animaux"},{"name":"Nourriture poissons","category":"Animaux"},{"name":"Shampoing animaux","category":"Animaux"},{"name":"Gamelles","category":"Animaux"},{"name":"Jouets animaux","category":"Animaux"},{"name":"Griffoir","category":"Animaux"},{"name":"Terreau","category":"Jardin et bricolage"},{"name":"Engrais","category":"Jardin et bricolage"},{"name":"Graines potagères","category":"Jardin et bricolage"},{"name":"Graines de fleurs","category":"Jardin et bricolage"},{"name":"Pots de fleurs","category":"Jardin et bricolage"},{"name":"Gants de jardin","category":"Jardin et bricolage"},{"name":"Sacs déchets verts","category":"Jardin et bricolage"},{"name":"Barbecue charbon","category":"Jardin et bricolage"},{"name":"Charbon de bois","category":"Jardin et bricolage"},{"name":"Allume-feu","category":"Jardin et bricolage"},{"name":"Vis","category":"Jardin et bricolage"},{"name":"Clous","category":"Jardin et bricolage"},{"name":"Chevilles","category":"Jardin et bricolage"},{"name":"Tournevis","category":"Jardin et bricolage"},{"name":"Marteau","category":"Jardin et bricolage"},{"name":"Ruban de masquage","category":"Jardin et bricolage"},{"name":"Peinture","category":"Jardin et bricolage"},{"name":"Pinceaux","category":"Jardin et bricolage"},{"name":"Rouleaux de peinture","category":"Jardin et bricolage"},{"name":"Colle à bois","category":"Jardin et bricolage"},{"name":"Papier abrasif","category":"Jardin et bricolage"},{"name":"Joints","category":"Jardin et bricolage"},{"name":"Mastic","category":"Jardin et bricolage"},{"name":"Chaussettes","category":"Autres"},{"name":"Sous-vêtements","category":"Autres"},{"name":"Collants","category":"Autres"},{"name":"Mouchoirs en tissu","category":"Autres"},{"name":"Lacets","category":"Autres"},{"name":"Cirage","category":"Autres"},{"name":"Parapluie","category":"Autres"},{"name":"Sac réutilisable","category":"Autres"},{"name":"Cartes de vœux","category":"Autres"},{"name":"Papier cadeau","category":"Autres"},{"name":"Ruban cadeau","category":"Autres"},{"name":"Ballons","category":"Autres"},{"name":"Décorations de fête","category":"Autres"},{"name":"Bougies d’anniversaire","category":"Autres"}];
// Only catalogue labels change. Preserve old lookup keys for pictures,
// saved lists and words a user may still enter in the search box.
const frenchLabels=new Map(Object.entries({
  "Accessoires de hula hoop": "Accessoires pour cerceaux de gymnastique",
  "Accessoires de lunettes de ski et de snowboard": "Accessoires de lunettes de ski et de planche à neige",
  "Accessoires de raquettes de ping pong": "Accessoires de raquettes de tennis de table",
  "Accessoires de robots de ping pong": "Accessoires de robots de tennis de table",
  "Accessoires pour appareils photo\\": "Accessoires pour appareils photo",
  "Accessoires pour fans de base-ball et de softball": "Accessoires pour amateurs de base-ball et de softball",
  "Accessoires pour fans de basket-ball": "Accessoires pour amateurs de basket-ball",
  "Accessoires pour fans de courses automobiles": "Accessoires pour amateurs de courses automobiles",
  "Accessoires pour fans de football": "Accessoires pour amateurs de football",
  "Accessoires pour fans de football américain": "Accessoires pour amateurs de football américain",
  "Accessoires pour fans de hockey": "Accessoires pour amateurs de hockey",
  "Accessoires pour fans de sport": "Accessoires pour amateurs de sport",
  "Accessoires pour fans de tennis": "Accessoires pour amateurs de tennis",
  "Accessoires pour imprimantes\\": "Accessoires pour imprimantes",
  "Accessoires pour jouets de fitness": "Accessoires pour jouets de remise en forme",
  "Accessoires pour machines de cardiotraining": "Accessoires pour appareils d’entraînement cardiovasculaire",
  "Accessoires pour machines à popcorn": "Accessoires pour machines à maïs soufflé",
  "Accessoires pour marchepieds et steps d'exercice": "Accessoires pour simulateurs d’escalier et plateformes d’exercice",
  "Accessoires pour plaques de cuisson\\": "Accessoires pour plaques de cuisson",
  "Accessoires pour punching-balls": "Accessoires pour ballons de frappe",
  "Accessoires pour robots mixeurs et blenders": "Accessoires pour robots mixeurs et mélangeurs",
  "Accessoires pour souris et trackballs": "Accessoires pour souris et boules de commande",
  "Adaptateurs et plateaux de mulching pour tondeuses à gazon": "Adaptateurs et plateaux de broyage pour tondeuses à gazon",
  "Affiches\\": "Affiches",
  "Aftershaves": "Soins après-rasage",
  "Aiguilles de piercing": "Aiguilles de perçage corporel",
  "Ailerons pour planches de windsurf": "Ailerons de planche à voile",
  "Ailes de kitesurf": "Ailes de planche aérotractée",
  "Air Hockey": "Jeu de palet sur coussin d’air",
  "Alimentation externe pour smartphone ou tablette": "Alimentation externe pour téléphone ou tablette",
  "Appareils photo\\": "Appareils photo",
  "Arches\\": "Arches",
  "Armatures\\": "Armatures",
  "Artichauts baby surgelés": "Mini-artichauts surgelés",
  "Articles d'entretien pour skis et snowboards": "Articles d'entretien pour skis et planches à neige",
  "Assortiments de snacks": "Assortiments d’en-cas",
  "Attractants et masquants d'odeur pour chasse": "Produits attractifs et masquants d’odeur pour la chasse",
  "Baby carottes surgelées": "Mini-carottes surgelées",
  "Baby-foot": "Football de table",
  "Ball-trap": "Tir aux plateaux",
  "Balles de baby-foot": "Balles de football de table",
  "Balles de lacrosse": "Balles de crosse",
  "Balles de paddle-tennis": "Balles de tennis à raquette pleine",
  "Balles de ping pong": "Balles de tennis de table",
  "Ballons de water polo": "Ballons de water-polo",
  "Baskets": "Chaussures de sport à lacets",
  "Bennes Dumpster": "Bennes à ordures",
  "Biscuits crackers": "Biscuits secs salés",
  "Blend écossais": "Whisky écossais d’assemblage",
  "Blended whisky": "Whisky d’assemblage",
  "Blondies": "Carrés fondants au sucre roux",
  "Blush": "Fard à joues",
  "Bodies bébés": "Sous-vêtements une pièce pour bébés",
  "Bodyboards": "Planches de glisse ventrale",
  "Boissons light": "Boissons allégées",
  "Bombes et sprays au poivre": "Bombes et vaporisateurs au poivre",
  "Bonbons tonneaux de Root Beer": "Bonbons en tonnelets à la racinette",
  "Bonnets de water polo": "Bonnets de water-polo",
  "Boots de snowboard": "Chaussures de planche à neige",
  "Bottlenecks pour guitares": "Tubes de glissando pour guitares",
  "Boules de glace enrobées de pâte à cookie": "Boules de glace enrobées de pâte à biscuit",
  "Box": "Repas en pot",
  "Box de légumes": "Légumes en pot",
  "Box de nouilles": "Nouilles en pot",
  "Box de riz": "Riz en pot",
  "Boîtiers et stands pour extincteurs et équipement anti-incendie": "Boîtiers et supports pour extincteurs et matériel de lutte contre les incendies",
  "Brookies": "Mi-fondants, mi-biscuits aux pépites de chocolat",
  "Brownies": "Fondants au chocolat à l’américaine",
  "Buddha Bowl": "Bol composé de céréales et de légumes",
  "Buts de lacrosse": "Buts de crosse",
  "Buts de water polo": "Buts de water-polo",
  "Cabanes\\": "Cabanes",
  "Cadres\\": "Cadres",
  "Cagoules\\": "Cagoules",
  "Cakes aux fruits": "Gâteaux allongés aux fruits",
  "Cakes aux légumes": "Gâteaux allongés aux légumes",
  "Cakes salés": "Gâteaux salés de forme allongée",
  "Cakes salés végétariens": "Gâteaux salés végétariens en forme de pain",
  "Cakes salés à la viande": "Gâteaux salés à la viande en forme de pain",
  "Calendriers\\": "Calendriers",
  "Cardio": "Entraînement cardiovasculaire",
  "Carrot cakes": "Gâteaux aux carottes",
  "Cartouches d'encre et toners": "Cartouches d’encre liquide et en poudre",
  "Casques de hockey sur gazon et lacrosse": "Casques de hockey sur gazon et de crosse",
  "Casques de ski et de snowboard": "Casques de ski et de planche à neige",
  "Caviar de paddlefish": "Caviar de spatule américaine",
  "Champagnes extra dry": "Champagnes extra-secs",
  "Chaps": "Jambières d’équitation",
  "Chariots et racks de rangement de tapis de gym": "Chariots et supports de rangement de tapis de gym",
  "Chauffage\\": "Chauffage",
  "Cheddar extra-mature": "Cheddar longuement affiné",
  "Cheerleading": "Animation sportive acrobatique",
  "Cheeseburgers": "Hamburgers au fromage",
  "Cheeseburgers de fast food": "Hamburgers au fromage de restauration rapide",
  "Cheesecake aux fruits rouges": "Gâteau au fromage frais et aux fruits rouges",
  "Cheesecakes": "Gâteaux au fromage frais",
  "Cheesecakes au caramel": "Gâteaux au fromage frais au caramel",
  "Cheesecakes au citron": "Gâteaux au fromage frais au citron",
  "Cheesecakes au speculoos": "Gâteaux au fromage frais au spéculoos",
  "Cheesecakes aux fruits": "Gâteaux au fromage frais aux fruits",
  "Cheesecakes natures": "Gâteaux au fromage frais nature",
  "Cheesecakes à la fraise": "Gâteaux au fromage frais à la fraise",
  "Cheesecakes à la framboise": "Gâteaux au fromage frais à la framboise",
  "Cheesecakes à la vanille": "Gâteaux au fromage frais à la vanille",
  "Chewing-gum": "Gomme à mâcher",
  "Chewing-gum sans sucres": "Gomme à mâcher sans sucre",
  "Chewing-gum sucré": "Gomme à mâcher sucrée",
  "Chips": "Croustilles",
  "Chips au paprika": "Croustilles au paprika",
  "Chips au quinoa": "Croustilles au quinoa",
  "Chips au sel et au poivre": "Croustilles au sel et au poivre",
  "Chips au sel et vinaigre": "Croustilles au sel et vinaigre",
  "Chips au sel et vinaigre de malt": "Croustilles au sel et vinaigre de malt",
  "Chips cheddar et oignon": "Croustilles cheddar et oignon",
  "Chips de banane": "Croustilles de banane",
  "Chips de lentilles": "Croustilles de lentilles",
  "Chips de légumes": "Croustilles de légumes",
  "Chips de manioc": "Croustilles de manioc",
  "Chips de manioc à la crevette": "Croustilles de manioc à la crevette",
  "Chips de maïs": "Croustilles de maïs",
  "Chips de maïs aromatisées": "Croustilles de maïs aromatisées",
  "Chips de noix de coco séchée": "Croustilles de noix de coco séchée",
  "Chips de panais": "Croustilles de panais",
  "Chips de patate douce": "Croustilles de patate douce",
  "Chips de pois chiches": "Croustilles de pois chiches",
  "Chips de pomme de terre au sel de mer": "Croustilles de pomme de terre au sel de mer",
  "Chips de pomme de terre reconstituée": "Croustilles de pomme de terre reconstituée",
  "Chips de pommes de terre": "Croustilles de pommes de terre",
  "Chips de pommes de terre allégées": "Croustilles de pommes de terre allégées",
  "Chips de pommes de terre aromatisées": "Croustilles de pommes de terre aromatisées",
  "Chips de pommes de terre lisses": "Croustilles de pommes de terre lisses",
  "Chips de pommes de terre ondulées": "Croustilles de pommes de terre ondulées",
  "Chips de pommes de terre rouge": "Croustilles de pommes de terre rouges",
  "Chips de pommes de terre salés": "Croustilles de pommes de terre salées",
  "Chips de pommes de terre à l'ancienne": "Croustilles de pommes de terre à l'ancienne",
  "Chips de pommes de terre à l’huile d'olive": "Croustilles de pommes de terre à l’huile d'olive",
  "Chips de pommes de terre à l’huile de coco": "Croustilles de pommes de terre à l’huile de coco",
  "Chips de pommes de terre à l’huile de tournesol": "Croustilles de pommes de terre à l’huile de tournesol",
  "Chips de protéines extrudées": "Croustilles de protéines extrudées",
  "Chips de sarrasin": "Croustilles de sarrasin",
  "Chips et frites": "Croustilles et frites",
  "Chips fromage et oignon": "Croustilles fromage et oignon",
  "Chips saveur barbecue": "Croustilles saveur barbecue",
  "Chips saveur bolognaise": "Croustilles saveur bolognaise",
  "Chips saveur ketchup": "Croustilles saveur ketchup",
  "Chips saveur poulet rôti": "Croustilles saveur poulet rôti",
  "Chips saveur truffe": "Croustilles saveur truffe",
  "Chips à la crème fraîche et au piment doux": "Croustilles à la crème fraîche et au piment doux",
  "Chips à la moutarde": "Croustilles à la moutarde",
  "Circuits imprimés pour imprimantes\\": "Circuits imprimés pour imprimantes",
  "Circuits imprimés pour machines de fitness": "Circuits imprimés pour machines de remise en forme",
  "Cire pour ski et snowboard": "Cire pour ski et planche à neige",
  "Clickers et distributeurs de friandises pour le dressage des animaux de compagnie": "Boîtiers à clic et distributeurs de friandises pour le dressage des animaux",
  "Cloisons\\": "Cloisons",
  "Coleslaw": "Salade de chou à l’américaine",
  "Combinaisons pantalon et combishorts": "Combinaisons longues et courtes",
  "Commandes de chauffage\\": "Commandes de chauffage",
  "Compléments pour le Bodybuilding": "Compléments pour la musculation",
  "Cookies": "Biscuits à l’américaine",
  "Cookies au chocolat": "Biscuits à l’américaine au chocolat",
  "Cookies au chocolat au lait": "Biscuits à l’américaine au chocolat au lait",
  "Cookies au chocolat et aux noisettes": "Biscuits à l’américaine au chocolat et aux noisettes",
  "Cookies au chocolat et à la noix de coco": "Biscuits à l’américaine au chocolat et à la noix de coco",
  "Cookies au chocolat et à la nougatine": "Biscuits à l’américaine au chocolat et à la nougatine",
  "Cookies au raisin": "Biscuits à l’américaine au raisin",
  "Cookies fourrés": "Biscuits à l’américaine fourrés",
  "Cookies à l'avoine": "Biscuits à l’américaine à l'avoine",
  "Coques et skins pour ordinateurs": "Coques et protections adhésives pour ordinateurs",
  "Corn flakes glacés au sucre": "Flocons de maïs glacés au sucre",
  "Corn flakes glacés au sucre enrichis en vitamines et minéraux": "Flocons de maïs glacés au sucre enrichis en vitamines et minéraux",
  "Corn flakes glacés au sucre non enrichis en vitamines et minéraux": "Flocons de maïs glacés au sucre non enrichis en vitamines et minéraux",
  "Corn flakes natures": "Flocons de maïs nature",
  "Corn flakes natures non enrichis en vitamines et minéraux": "Flocons de maïs nature non enrichis en vitamines et minéraux",
  "Corn-flakes": "Flocons de maïs pour le petit-déjeuner",
  "Corned-beef": "Bœuf salé en conserve",
  "Costumes\\": "Costumes",
  "Cottage cheeses": "Fromages frais en grains",
  "Cottage cheeses aux fruits": "Fromages frais en grains aux fruits",
  "Cottage cheeses aux herbes aromatiques": "Fromages frais en grains aux herbes aromatiques",
  "Cottage cheeses nature": "Fromages frais en grains nature",
  "Crackers": "Biscuits apéritifs croustillants",
  "Crackers au froment": "Biscuits apéritifs au froment",
  "Crevettes butterfly": "Crevettes ouvertes en papillon",
  "Crochets et stands pour tables à repasser": "Crochets et supports pour tables à repasser",
  "Crochets pour Locker Hooking": "Crochets pour tapis à boucles verrouillées",
  "Crosses de lacrosse": "Bâtons de crosse",
  "Cutters": "Couteaux à lame rétractable",
  "Cuves de révélation\\": "Cuves de révélation",
  "Câbles de rechange pour appareils photo\\": "Câbles de rechange pour appareils photo",
  "Dessert glacé feuilleté chocolat brownie": "Dessert glacé feuilleté au chocolat et au gâteau fondant",
  "Donuts": "Beignets en anneau",
  "Double cheeseburgers": "Hamburgers doubles au fromage",
  "Double cheeseburgers de fast food": "Hamburgers doubles au fromage de restauration rapide",
  "Drapeaux de corner": "Drapeaux de coin",
  "Du rags\\": "Foulards de maintien pour les cheveux",
  "Duffle-coats": "Manteaux à capuche et à brandebourgs",
  "Dumplings sucrés": "Raviolis sucrés",
  "Déodorants sticks": "Déodorants en bâton",
  "E-books": "Livres numériques",
  "Enrouleurs de fil\\": "Enrouleurs de fil",
  "Ensembles d'équipements de plongée et snorkeling": "Ensembles de plongée et de randonnée palmée",
  "Entraînement et fitness": "Entraînement et remise en forme",
  "Entrées et snacks surgelés": "Entrées et en-cas surgelés",
  "Eye-liner": "Traceur pour les yeux",
  "Eye-liners": "Traceurs pour les yeux",
  "Fauteuils club\\": "Fauteuils club",
  "Filets et mailles de lacrosse": "Filets et mailles de crosse",
  "Filets et poteaux de ping pong": "Filets et poteaux de tennis de table",
  "Fingerboards et coffrets de fingerboards": "Mini-planches à roulettes pour les doigts et coffrets",
  "Fitness et nutrition": "Remise en forme et nutrition",
  "Fixation sur véhicules pour skis et snowboards": "Fixation sur véhicules pour skis et planches à neige",
  "Fixations de snowboard": "Fixations de planche à neige",
  "Fixations pour planches de kitesurf et wakeboard": "Fixations pour planches aérotractées et planches nautiques tractées",
  "Footbags": "Balles de jonglage au pied",
  "Frisbees": "Disques volants",
  "Gants de hockey sur gazon et lacrosse": "Gants de hockey sur gazon et de crosse",
  "Gels\\": "Gels",
  "Gloss": "Brillant à lèvres liquide",
  "Graines de alfalfa": "Graines de luzerne",
  "Grill électrique": "Gril électrique",
  "Hamburgers de fast food": "Hamburgers de restauration rapide",
  "Haricots mat": "Haricots papillon",
  "Harnais de kitesurf et windsurf": "Harnais pour planche aérotractée et planche à voile",
  "Hockey sur gazon et lacrosse": "Hockey sur gazon et crosse",
  "Hot-dogs": "Sandwichs à la saucisse",
  "Hot-dogs végétariens": "Sandwichs à la saucisse végétarienne",
  "Housses de ski et de snowboard": "Housses de ski et de planche à neige",
  "Hubs et commutateurs": "Concentrateurs et commutateurs",
  "Hula Hoops": "Cerceaux de gymnastique",
  "Hydrofoil": "Planches à aile immergée avec siège",
  "Ice-tea light": "Thé glacé allégé",
  "Impression\\": "Impression",
  "Jelly beans": "Bonbons gélifiés en forme de haricot",
  "Jeux de basket-ball arcade": "Jeux d’arcade de basket-ball",
  "Jeux de black jack et de craps": "Jeux de vingt-et-un et de dés",
  "Jeux de skeeball": "Jeux de boules sur rampe à points",
  "Jouets de fitness": "Jeux de mise en forme",
  "Joysticks": "Manches de commande de jeu",
  "Jukebox": "Distributeur de musique à pièces",
  "Jupes-shorts": "Jupes-culottes courtes",
  "Kitesurf": "Planche aérotractée",
  "Kits de scrapbooking et de décoration au tampon": "Coffrets de création d’albums et de décoration au tampon",
  "Kits mulching pour tondeuses à gazon": "Nécessaires de broyage pour tondeuses à gazon",
  "Lagers blondes": "Bières blondes de fermentation basse",
  "Lames pour cutters et grattoirs": "Lames pour couteaux rétractables et grattoirs",
  "Leash pour pagaies": "Cordons de sécurité pour pagaies",
  "Lecteurs multimédia streaming": "Lecteurs multimédias en continu",
  "Leggings": "Collants sans pieds",
  "Liqueurs bitter": "Liqueurs amères",
  "Liquides\\": "Liquides",
  "Loofahs et exfoliants": "Éponges végétales et exfoliants",
  "Lunettes de ski et de snowboard": "Lunettes de ski et de planche à neige",
  "Machines de cardiotraining": "Appareils d’entraînement cardiovasculaire",
  "Machines à muffins et cupcakes": "Appareils pour petits gâteaux individuels et petits gâteaux glacés",
  "Machines à popcorn": "Machines à maïs soufflé",
  "Mallettes et racks pour jetons de poker": "Mallettes et supports pour jetons de poker",
  "Manches de lacrosse": "Manches de crosse",
  "Manuels pour équipements de sport et fitness": "Manuels pour équipements de sport et de remise en forme",
  "Marchepieds et steps d'exercice": "Simulateurs d’escalier et plateformes d’exercice",
  "Marketing et publicité": "Mercatique et publicité",
  "Masques et lunettes de hockey sur gazon et lacrosse": "Masques et lunettes de hockey sur gazon et de crosse",
  "Matériel d'entraînement de lacrosse": "Matériel d'entraînement de crosse",
  "Matériel de piercing": "Matériel de perçage corporel",
  "Mauvais product type": "Erreur de type de produit",
  "Melons Canary": "Melons jaunes canari",
  "Melons Honeydew": "Melons miel",
  "Meubles audio/vidéo et pour home cinéma": "Meubles audio/vidéo et pour cinéma à domicile",
  "Milkshakes": "Laits frappés",
  "Milkshakes de fast food": "Laits frappés de restauration rapide",
  "Milkshakes minceurs": "Laits frappés minceur",
  "Monte-charge\\": "Monte-charge",
  "Moules à jelly": "Moules à gelée",
  "Moules à muffins et pâtisserie": "Moules à petits gâteaux et à pâtisserie",
  "Muffins": "Petits gâteaux ronds à l’américaine",
  "Muffins anglais au blé complet": "Petits pains ronds à l’anglaise au blé complet",
  "Muffins au chocolat": "Petits gâteaux ronds à l’américaine au chocolat",
  "Muffins aux fruits": "Petits gâteaux ronds à l’américaine aux fruits",
  "Muffins aux myrtilles": "Petits gâteaux ronds à l’américaine aux myrtilles",
  "Muffins aux pépites de chocolat": "Petits gâteaux ronds à l’américaine aux pépites de chocolat",
  "Muffins surgelés": "Petits gâteaux ronds à l’américaine surgelés",
  "Muffins à la banane": "Petits gâteaux ronds à l’américaine à la banane",
  "Muffins à la vanille": "Petits gâteaux ronds à l’américaine à la vanille",
  "Mugs": "Grandes tasses à anse",
  "Mâts de planches de windsurf": "Mâts de planche à voile",
  "Mélange Sticks et Bretzels": "Mélange de bâtonnets salés et de bretzels",
  "Mélanges de ciment\\": "Mélanges de ciment",
  "Mélangeurs et shakers à vinaigrette": "Mélangeurs et flacons à vinaigrette",
  "Nail patch": "Autocollants pour les ongles",
  "Navel oranges": "Oranges Navel",
  "Noise Gates et compresseurs": "Réducteurs de bruit à seuil et compresseurs",
  "Non open products facts": "Produits hors catalogue Open Products Facts",
  "Nuggets": "Bouchées panées",
  "Nuggets casher": "Morceaux panés casher",
  "Nuggets de dinde": "Morceaux panés de dinde",
  "Nuggets de dinde reconstituée": "Morceaux panés de dinde reconstituée",
  "Nuggets de poulet": "Morceaux panés de poulet",
  "Nuggets de poulet reconstitué": "Morceaux panés de poulet reconstitué",
  "Nuggets de poulet surgelés": "Morceaux panés de poulet surgelés",
  "Nuggets de volaille": "Morceaux panés de volaille",
  "Nuggets de volaille cuits": "Morceaux panés de volaille cuits",
  "Nuggets halal": "Morceaux panés halal",
  "Nuggets végans": "Morceaux panés végans",
  "Nuggets végétariens": "Morceaux panés végétariens",
  "Nuggets végétariens surgelés": "Morceaux panés végétariens surgelés",
  "Nuggets à base de protéines de soja et blé": "Morceaux panés à base de protéines de soja et blé",
  "PC Barebone": "Ordinateurs en kit à compléter",
  "Packs alimentaires d'urgence": "Rations alimentaires d’urgence",
  "Packs shampooing et après-shampooing": "Lots de shampoing et d’après-shampoing",
  "Paddle-tennis": "Tennis à raquette pleine",
  "Paddleboards": "Planches à pagaie",
  "Paddles de natation": "Plaquettes de natation",
  "Padfolios": "Conférenciers avec bloc-notes",
  "Pads d'entraînement": "Coussinets d’entraînement pour percussion",
  "Pads de surf": "Revêtements antidérapants pour planches de surf",
  "Pagers": "Récepteurs de radiomessagerie",
  "Pain burger": "Pain pour hamburger",
  "Pain complet pour hot dog": "Pain complet pour sandwich à la saucisse",
  "Pains Bagel": "Petits pains en anneau",
  "Pains Burger": "Pains pour hamburgers",
  "Pains Burger précuits surgelés": "Pains pour hamburgers précuits surgelés",
  "Pains Burger surgelés": "Pains pour hamburgers surgelés",
  "Pains Hot Dog": "Pains pour sandwichs à la saucisse",
  "Pains Muffins": "Petits pains ronds à l’anglaise",
  "Palets pour shuffleboard d'extérieur": "Palets pour jeu de palets de plein air",
  "Palets pour shuffleboard de table": "Palets pour jeu de palets sur table",
  "Palettes pour shuffleboard d'extérieur": "Cannes pour jeu de palets de plein air",
  "Pancakes": "Crêpes épaisses à l’américaine",
  "Panneaux de parking et de stationnement": "Panneaux de parc de stationnement et de signalisation",
  "Papier cartonné et papier pour scrapbooking": "Papier cartonné et papier pour albums créatifs",
  "Papier pour scrapbooking": "Papier pour albums créatifs",
  "Parfums et sprays désodorisants pour animaux de compagnie": "Parfums et vaporisateurs désodorisants pour animaux de compagnie",
  "Pass et abonnements": "Titres d’accès et abonnements",
  "Patin à roulettes et roller": "Patinage à roulettes et en ligne",
  "Peignes\\": "Peignes",
  "Pelles à frites et pop-corn": "Pelles à frites et à maïs soufflé",
  "Pickles": "Légumes marinés au vinaigre",
  "Pickles d'origine végétale": "Conserves végétales au vinaigre",
  "Pickles de carottes": "Carottes marinées au vinaigre",
  "Pickles de citrons verts": "Citrons verts marinés au vinaigre",
  "Pickles de concombres": "Concombres marinés au vinaigre",
  "Pickles de fruits": "Fruits marinés au vinaigre",
  "Pickles de légumes": "Légumes en saumure vinaigrée",
  "Pickles de légumes mélangés": "Mélanges de légumes au vinaigre",
  "Pickles de légumineuses": "Légumineuses au vinaigre",
  "Pickles de mangues": "Mangues au vinaigre",
  "Pickles de prunes": "Prunes au vinaigre",
  "Ping Pong": "Tennis de table",
  "Pistolets de starter": "Pistolets de départ",
  "Pizzas pocket": "Pizzas en chausson",
  "Pièces d'airbags": "Pièces pour coussins gonflables de sécurité",
  "Pièces de fixation pour snowboards": "Pièces de fixation pour planches à neige",
  "Pièces de rechange pour imprimantes\\": "Pièces de rechange pour imprimantes",
  "Pièces de ring de boxe": "Pièces pour enceintes de boxe",
  "Pièces de rollers": "Pièces pour patins en ligne",
  "Pièces de wakeboard": "Pièces pour planches nautiques tractées",
  "Pièces détachées pour kitesurf": "Pièces détachées pour planches aérotractées",
  "Pièces et accessoires pour tables de baby-foot": "Pièces et accessoires de football de table",
  "Pièces pour bâtons de lacrosse": "Pièces pour bâtons de crosse",
  "Pièces pour planches de windsurf": "Pièces pour planches à voile",
  "Planches de kitesurf": "Planches aérotractées",
  "Planches de snowboard": "Planches à neige",
  "Planches de wakeboard": "Planches nautiques tractées",
  "Planches de windsurf": "Planches à voile",
  "Plongée et snorkeling": "Plongée et randonnée palmée",
  "Pompes d'irrigation\\": "Pompes d'irrigation",
  "Pompes d'épuisement\\": "Pompes d'épuisement",
  "Pompes pour bassins\\": "Pompes pour bassins",
  "Pompons de cheerleading": "Pompons pour animation sportive",
  "Poncho liners": "Doublures pour ponchos",
  "Popcorn": "Maïs soufflé",
  "Popcorn au caramel": "Maïs soufflé au caramel",
  "Popcorn nature": "Maïs soufflé nature",
  "Popcorn salé": "Maïs soufflé salé",
  "Popcorn sucré": "Maïs soufflé sucré",
  "Porridge": "Bouillie d’avoine",
  "Porridge au chocolat": "Bouillie d’avoine au chocolat",
  "Porridge aux fruits": "Bouillie d’avoine aux fruits",
  "Porridge nature": "Bouillie d’avoine nature",
  "Porridges au lait prêts à consommer": "Bouillies d’avoine au lait prêtes à consommer",
  "Porridges instantanés avec du lait en poudre": "Bouillies d’avoine instantanées avec du lait en poudre",
  "Porridges prêts à consommer": "Bouillies d’avoine prêtes à consommer",
  "Porridges à l'eau prêts à consommer": "Bouillies d’avoine à l'eau prêtes à consommer",
  "Porte-skis et porte-snowboards pour barres de toit": "Porte-skis et supports de planches à neige pour barres de toit",
  "Portfolios": "Porte-documents de présentation",
  "Potatoes épicées cuites surgelées": "Quartiers de pommes de terre épicés, cuits et surgelés",
  "Poudre pour shuffleboard de table": "Poudre pour jeu de palets sur table",
  "Poulies\\": "Poulies",
  "Pousses d'alfalfa": "Pousses de luzerne",
  "Pousses d'alfalfa en conserve": "Pousses de luzerne en conserve",
  "Primer": "Base de maquillage",
  "Produits sous license": "Produits sous licence",
  "Protections pour hockey sur gazon et lacrosse": "Protections pour hockey sur gazon et de crosse",
  "Préparations pour Brownies": "Préparations pour fondants au chocolat à l’américaine",
  "Préparations pour Milk-shakes": "Préparations pour laits frappés",
  "Préparations pour banana bread": "Préparations pour gâteau à la banane",
  "Préparations pour cookies": "Préparations pour biscuits à l’américaine",
  "Puddings": "Entremets de type pouding",
  "Puddings de Noël": "Poudings de Noël",
  "Punching-balls": "Ballons de frappe",
  "Rack de rangement pour poids libres": "Support de rangement pour poids libres",
  "Racks de stockage de bateaux": "Supports de stockage de bateaux",
  "Racks de stockage pour bateaux": "Supports de stockage pour bateaux",
  "Racks et couvre-gril d'extérieur": "Supports et couvre-gril d'extérieur",
  "Racks pour boules de billard": "Triangles et cadres pour billard",
  "Racks pour queues de billard": "Supports pour queues de billard",
  "Racks à skis et snowboards": "Supports à skis et planches à neige",
  "Rails de skate": "Rails pour planches à roulettes",
  "Rampes de skate": "Rampes pour planches à roulettes",
  "Rangements pour aiguilles\\": "Rangements pour aiguilles",
  "Raquettes de paddle-tennis": "Raquettes de tennis à raquette pleine",
  "Raquettes de ping pong": "Raquettes de tennis de table",
  "Recharges pour cartouches d'encre et toners": "Recharges d’encre liquide et en poudre",
  "Relève-pitch": "Outils de réparation du gazon de golf",
  "Ribs de bœuf sauce barbecue": "Travers de bœuf sauce barbecue",
  "Rings de boxe": "Enceintes de boxe",
  "Robots de ping pong": "Robots de tennis de table",
  "Robots mixeurs et blenders": "Robots mixeurs et mélangeurs",
  "Roller en ligne": "Patinage en ligne",
  "Roues et rollers abdominaux": "Roues et rouleaux pour abdominaux",
  "Sacoches et panniers pour moto": "Sacoches et paniers pour moto",
  "Sacs et housses pour kitesurf": "Sacs et housses pour planches aérotractées",
  "Sacs\\": "Sacs",
  "Salades caesar": "Salades César",
  "Sandwiches saucisse bacon et œuf": "Sandwichs à la saucisse, au lard et à l’œuf",
  "Sandwiches à la crème glacée végétale": "Sandwichs à la crème glacée végétale",
  "Sandwichs bagel": "Sandwichs au pain en anneau",
  "Sangles de ski et snowboard": "Sangles de ski et planche à neige",
  "Sauces burger": "Sauces pour hamburger",
  "Sauces caesar": "Sauces César",
  "Saucisses végétariennes pour hot-dog": "Saucisses végétariennes pour sandwich",
  "Saumur Val de Loire mousseux or pétillant": "Saumur Val de Loire mousseux ou pétillant",
  "Sets de jeu": "Ensembles de jeu",
  "Sex toys": "Jouets intimes",
  "Shafts de fléchettes": "Tiges de fléchettes",
  "Shakers": "Mélangeurs à cocktails",
  "Shakers et accessoires": "Mélangeurs à boissons et accessoires",
  "Shuffeboard d'extérieur": "Jeu de palets de plein air",
  "Shuffleboard de table": "Jeu de palets sur table",
  "Sièges roulants\\": "Sièges roulants",
  "Skateboarding": "Pratique de la planche à roulettes",
  "Skateboards": "Planches à roulettes",
  "Ski et snowboard": "Ski et planche à neige",
  "Skimboards": "Planches de glisse de bord de mer",
  "Slush au citron": "Granité au citron",
  "Smartphones Android": "Téléphones Android",
  "Smartphones iPhone": "Téléphones iPhone",
  "Smoothie kiwi pomme ananas": "Boisson aux fruits mixés, kiwi, pomme et ananas",
  "Smoothies": "Boissons aux fruits mixés",
  "Smoothies aux fruits": "Boissons à base de fruits mixés",
  "Snacks": "En-cas",
  "Snacks apéritifs soufflés": "En-cas apéritifs soufflés",
  "Snacks apéritifs soufflés à base de maïs": "En-cas apéritifs soufflés à base de maïs",
  "Snacks apéritifs soufflés à base de maïs à la cacahuète": "En-cas apéritifs soufflés à base de maïs à la cacahuète",
  "Snacks apéritifs soufflés à base de pomme de terre": "En-cas apéritifs soufflés à base de pomme de terre",
  "Snacks apéritifs soufflés à base de pomme de terre et de soja": "En-cas apéritifs soufflés à base de pomme de terre et de soja",
  "Snacks laitiers": "En-cas laitiers",
  "Snacks pour bébés": "En-cas pour bébés",
  "Snacks salés": "En-cas salés",
  "Snacks salés surgelés": "En-cas salés surgelés",
  "Snacks salés à base de pommes de terre": "En-cas salés à base de pommes de terre",
  "Snacks sucrés": "En-cas sucrés",
  "Sodas au citron light": "Sodas au citron allégés",
  "Sodas au cola light": "Sodas au cola allégés",
  "Sodas aux fruits light": "Sodas aux fruits allégés",
  "Sodas light": "Sodas allégés",
  "Sodas à l'orange light": "Sodas à l'orange allégés",
  "Solvants\\": "Solvants",
  "Souris et trackballs": "Souris et boules de commande",
  "Spray ou poudre de magnésie": "Vaporisateur ou poudre de magnésie",
  "Spray pour l'haleine": "Vaporisateur pour l'haleine",
  "Sprays de finition de maquillage": "Vaporisateurs de finition de maquillage",
  "Sprays défroissants et antistatiques": "Vaporisateurs défroissants et antistatiques",
  "Sprays et solutions pour le dressage des animaux de compagnie": "Vaporisateurs et solutions pour le dressage des animaux de compagnie",
  "Sprays rafraîchissants": "Vaporisateurs rafraîchissants",
  "Sprays réfrigérants pour équipement électrique": "Vaporisateurs réfrigérants pour équipement électrique",
  "Stands et racks pour cannes à pêche": "Présentoirs et supports pour cannes à pêche",
  "Starting-blocks": "Cales de départ",
  "Steps": "Simulateurs de montée d’escalier",
  "Steps d'aérobic": "Plateformes d’aérobic",
  "Stickers de décoration d'intérieur": "Autocollants de décoration d'intérieur",
  "Stickers décoratifs pour boîtes à lettres": "Autocollants décoratifs pour boîtes à lettres",
  "Stickers et décalcomanies pour montres": "Autocollants et décalcomanies pour montres",
  "Stickers à lèvres": "Autocollants à lèvres",
  "Sticks à la Mozzarella": "Bâtonnets de mozzarella",
  "Substitut de repas hypocalorique milk-shake en poudre reconstitué avec lait écrémé": "Substitut de repas hypocalorique en poudre pour lait frappé, préparé avec du lait écrémé",
  "Sundae": "Coupe de glace nappée",
  "Supports et stands pour tablettes": "Supports et présentoirs pour tablettes",
  "Surf": "Glisse sur les vagues",
  "Surligneurs et luminizers": "Enlumineurs et illuminateurs de teint",
  "Sweat en coton": "Pull molletonné en coton",
  "Sweats": "Pulls molletonnés",
  "Switchs et splitters HDMI": "Commutateurs et répartiteurs HDMI",
  "Systèmes home cinéma": "Systèmes cinéma à domicile",
  "Sécurité gaz\\": "Sécurité gaz",
  "T-shirt en coton": "Maillot à manches courtes en coton",
  "T-shirt en polyester": "Maillot à manches courtes en polyester",
  "T-shirts": "Maillots à manches courtes",
  "Tables de Air hockey": "Tables de jeu de palet sur coussin d’air",
  "Tables de baby-foot": "Tables de jeu de football miniature",
  "Tables de ping pong": "Tables de tennis de table",
  "Tables de shuffleboard": "Tables de jeu de palets",
  "Tatouages et piercings": "Tatouages et perçages corporels",
  "Tees de golf": "Supports de départ pour balles de golf",
  "Tees et holders de football américain": "Supports de ballon de football américain",
  "Tentes pour bronzage au spray": "Tentes pour bronzage par pulvérisation",
  "Tenues de cheerleading": "Tenues d’animation sportive",
  "Tiramisu vegan": "Tiramisu végétalien",
  "Toasts bruschetta préparés": "Tartines italiennes grillées préparées",
  "Tonic non sucré avec édulcorants": "Soda à la quinine sans sucre avec édulcorants",
  "Tonic sucré": "Soda à la quinine sucré",
  "Tonic sucré avec édulcorants": "Soda à la quinine sucré avec édulcorants",
  "Top Coat": "Vernis de finition",
  "Trains jouets et sets de trains": "Trains miniatures et coffrets ferroviaires",
  "Trench-coats": "Imperméables ceinturés",
  "Têtes de crosse de lacrosse": "Têtes de bâtons de crosse",
  "Vanity-cases": "Mallettes de toilette",
  "Verres pour masques de ski et de snowboard": "Verres pour masques de ski et de planche à neige",
  "Voiles de windsurf": "Voiles de planche à voile",
  "Voitures\\": "Voitures",
  "Vêtements fitness et sports": "Vêtements de sport et de remise en forme",
  "Wakeboard": "Planche nautique tractée",
  "Water polo": "Water-polo",
  "Webcams": "Caméras pour ordinateur",
  "Windsurf": "Planche à voile",
  "Wraps": "Sandwichs roulés",
  "Wraps Jambon Chèvre": "Sandwichs roulés au jambon et au chèvre",
  "Wraps au jambon": "Sandwichs roulés au jambon",
  "Wraps au poulet": "Sandwichs roulés au poulet",
  "Wraps au poulet frit": "Sandwichs roulés au poulet frit",
  "Wraps aux légumes": "Sandwichs roulés aux légumes",
  "Wraps aux légumes surgelés": "Sandwichs roulés aux légumes surgelés",
  "Wraps végétariens": "Sandwichs roulés végétariens",
  "Équipement de air hockey": "Matériel de jeu de palet sur coussin d’air",
  "Équipement de lacrosse": "Équipement de crosse",
  "Équipement de protection de hockey sur gazon et lacrosse": "Équipement de protection de hockey sur gazon et de crosse",
  "Équipement de protection pour roller et patin à roulettes": "Protections pour patins en ligne et à roulettes",
  "Équipement de wallyball": "Matériel de volley-ball avec rebond sur les murs",
  "Équipements de fitness": "Équipements de remise en forme"
}));
const originalLabels=new Map([...frenchLabels].map(([old,name])=>[name,old]));
const frenchLabel=name=>frenchLabels.get(name)||name;
const frenchProduct=item=>frenchLabels.has(item.name)?{...item,name:frenchLabel(item.name)}:item;
const frenchSeed=shoppingSeed.map(frenchProduct);
let shoppingCatalog=frenchSeed.slice(), shoppingSearch="", shoppingCategory="";
const shoppingUnits=[["",""],["kg","kg"],["g","g"],["L","L"],["mL","mL"],["paquet","paquet(s)"],["boîte","boîte(s)"],["bouteille","bouteille(s)"],["rouleau","rouleau(x)"]];
const rawShoppingKey=s=>norm(String(s||"")).trim().replace(/\s+/g," ").replace(/[’‘]/g,"'");
const legacyProductKeys=new Map([...frenchLabels].map(([old,name])=>[rawShoppingKey(old),rawShoppingKey(name)]));
function shoppingKey(name){const key=rawShoppingKey(name);return legacyProductKeys.get(key)||key;}
function productVisual(name,category){return productVisuals.render(originalLabels.get(name)||name,category);}
function shoppingFavorites(p=profile()){
  if(!state.shoppingFavorites||typeof state.shoppingFavorites!=="object"||Array.isArray(state.shoppingFavorites))state.shoppingFavorites={};
  if(!Array.isArray(state.shoppingFavorites[p.id]))state.shoppingFavorites[p.id]=[];
  return state.shoppingFavorites[p.id];
}
// Reuse the catalogue deduplication index for exact matches, including AI results.
let shoppingIndex=new Map(shoppingCatalog.map(x=>[shoppingKey(x.name),x]));
function isShoppingFavorite(name,p=profile()){return shoppingFavorites(p).some(x=>shoppingKey(x.name)===shoppingKey(name));}
function favoriteShopping(name,category="Autres",p=profile()){
  const items=shoppingFavorites(p);name=String(name||"").trim().slice(0,150);
  if(!name||isShoppingFavorite(name,p))return false;
  if(items.length>=1000){notice("Favoris limités à 1 000 produits.");return false;}
  const canonical=shoppingIndex.get(shoppingKey(name));
  items.push({name:canonical?.name||name,category:canonical?.category||category});try{save();return true;}catch{items.pop();notice("Enregistrement impossible.");return false;}
}
function favoriteButton(item){
 const b=button("",()=>{const p=profile(),rows=shoppingFavorites(p),idx=rows.findIndex(x=>shoppingKey(x.name)===shoppingKey(item.name));if(idx>=0){const old=rows.splice(idx,1)[0];try{save();}catch{rows.splice(idx,0,old);notice("Enregistrement impossible.");}}else favoriteShopping(item.name,item.category,p);paint();},"shopping-favorite");
 function paint(){const selected=isShoppingFavorite(item.name);b.textContent=selected?"★":"☆";b.setAttribute("aria-pressed",String(selected));b.setAttribute("aria-label",(selected?"Retirer des favoris : ":"Ajouter aux favoris : ")+frenchLabel(item.name));}
 paint();return b;
}
function shoppingFavoritesPage(){
 page("shopping-favorites","Produits favoris");
 const rows=shoppingFavorites().map(frenchProduct).sort((a,b)=>a.name.localeCompare(b.name,"fr"));

 if(!rows.length)main.append(el("p","Aucun favori. Utilise l’étoile du catalogue ou demande à Lia."));
 for(const item of rows){const row=el("div",undefined,"shopping-picker-row"),labels=el("div");labels.append(el("b",item.name),el("small",item.category));const star=favoriteButton(item);star.addEventListener("click",()=>shoppingFavoritesPage());row.append(productVisual(item.name,item.category),labels,star,button("+",()=>{if(shoppingAdd(item.name,item.category))notice(item.name+" ajouté à la liste.");},"shopping-add"));main.append(row);}
 main.append(button("Retour à ma liste",shoppingPage,"shopping-main"));
}
function shoppingList(p=profile()){
  if(!state.shoppingLists||typeof state.shoppingLists!=="object"||Array.isArray(state.shoppingLists))state.shoppingLists={};
  if(!Array.isArray(state.shoppingLists[p.id]))state.shoppingLists[p.id]=[];
  return state.shoppingLists[p.id];
}
const shoppingHistoryLimit=100;
function shoppingHistory(p=profile()){
  if(!state.shoppingHistory||typeof state.shoppingHistory!=="object"||Array.isArray(state.shoppingHistory))state.shoppingHistory={};
  if(!Array.isArray(state.shoppingHistory[p.id]))state.shoppingHistory[p.id]=[];
  return state.shoppingHistory[p.id];
}
function cleanShoppingItems(rows){
  if(!Array.isArray(rows))return [];
  const result=[],seen=new Set();
  for(const x of rows.slice(0,1000)){
    if(typeof x?.name!=="string"||!x.name.trim()||!Number.isFinite(x.qty)||x.qty<=0||x.qty>999)continue;
    const name=frenchLabel(x.name.trim().slice(0,150)),key=shoppingKey(name);
    if(seen.has(key))continue;seen.add(key);
    result.push({id:uid(),name,category:typeof x.category==="string"?x.category.slice(0,80):"Autres",qty:x.qty,unit:shoppingUnits.some(u=>u[0]===x.unit)?x.unit:"",done:x.done===true});
  }
  return result;
}
function shoppingSignature(items){
  return JSON.stringify(items.map(x=>[shoppingKey(x.name),x.category,x.qty,x.unit||""]).sort((a,b)=>a[0].localeCompare(b[0],"fr")));
}
function archiveShopping(p=profile()){
  const items=shoppingList(p);
  if(!items.length)return false;
  const history=shoppingHistory(p),signature=shoppingSignature(items);
  if(history[0]&&shoppingSignature(history[0].items)===signature)return false;
  history.unshift({id:uid(),date:new Date().toISOString(),items:items.map(x=>({...x}))});
  if(history.length>shoppingHistoryLimit)history.length=shoppingHistoryLimit;
  return true;
}
function finishShopping(p=profile()){
  if(!shoppingList(p).length)return false;
  archiveShopping(p);state.shoppingLists[p.id]=[];save();return true;
}
function restoreShopping(entry,p=profile()){
  if(!entry||!Array.isArray(entry.items)||!entry.items.length)return false;
  const copy=cleanShoppingItems(entry.items).map(x=>({...x,done:false}));
  if(!copy.length)return false;
  archiveShopping(p);state.shoppingLists[p.id]=copy;save();return true;
}
function shoppingHistoryDate(entry){
  const date=new Date(entry.date);
  return Number.isNaN(date.getTime())?"Date inconnue":date.toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"});
}
function shoppingHistoryPage(){
  page("shopping-history","Historique des courses");
  const p=profile(),history=shoppingHistory(p);
  main.append(el("h1","Anciennes listes"),el("p","Reprends une liste avec ses quantités. Toutes les cases seront décochées. Ta liste actuelle est conservée dans l’historique avant remplacement.","money-hint"));
  if(!history.length){main.append(el("p","Aucune liste enregistrée pour le moment."));return;}
  for(const [index,entry] of history.entries()){
    const section=el("section",undefined,"shopping-history-card"),top=el("div",undefined,"shopping-history-top");
    top.append(el("b",index===0?"Dernière liste · "+shoppingHistoryDate(entry):shoppingHistoryDate(entry)),el("small",entry.items.length+" article(s)"));
    const preview=el("details"),summary=el("summary","Voir les articles"),list=el("ul");
    for(const x of entry.items){const li=el("li",undefined,"shopping-history-product");li.append(productVisual(x.name,x.category),el("span",frenchLabel(x.name)+" · "+x.qty.toLocaleString("fr-FR")+(x.unit?" "+x.unit:"")));list.append(li);}
    preview.append(summary,list);
    section.append(top,preview,button("Réutiliser cette liste",()=>{if(restoreShopping(entry,p))shoppingPage();},"primary shopping-main"));
    main.append(section);
  }
}
function shoppingAdd(name,category="Autres"){
  name=String(name||"").trim().slice(0,150);
  if(!name)return false;
  const items=shoppingList(), old=items.find(i=>shoppingKey(i.name)===shoppingKey(name));
  if(old){old.qty=old.done?1:Math.min(999,Math.round((old.qty+1)*100)/100);old.done=false;}
  else {if(items.length>=1000){notice("Liste limitée à 1 000 lignes.");return false;}items.push({id:uid(),name,category,qty:1,unit:"",done:false});}
  save();return true;
}
function shoppingChange(item,amount){
  if(!Number.isFinite(amount)||amount<=0||amount>999)return false;
  item.qty=Math.round(amount*100)/100;save();return true;
}

// Assistant courses: local profile context; no card, account or Drive identifiers sent.
const shoppingAiSessions=new Map();
let shoppingAiRequest=null, shoppingAiInput=null, shoppingAiVoiceTarget="message", shoppingSpeechSession=null;
function liaHistoryStore(id){
  const empty={current:[],archives:[],ignored:[]};
  try{const data=JSON.parse(Wallet.liaHistory(id));
    if(Array.isArray(data))return {...empty,current:data.slice(-32)};
    if(data&&Array.isArray(data.current)&&Array.isArray(data.archives))return {current:data.current.slice(-32),archives:data.archives,ignored:Array.isArray(data.ignored)?data.ignored:[]};
  }catch{}
  return empty;
}
function liaHistoryRows(messages){return messages.slice(-32).map(m=>({...m,text:String(m.text).slice(0,10000)}));}
function liaWriteHistory(p,data){try{return Wallet.liaSaveHistory(p.id,JSON.stringify(data))===true;}catch{return false;}}
function liaLoadHistory(id){return liaHistoryStore(id).current;}
function liaSaveHistory(p,s){const data=liaHistoryStore(p.id);data.current=liaHistoryRows(s.messages);return liaWriteHistory(p,data);}
function liaChangeConversation(p,s,action,archiveId){
  // Never alter a different profile or resurrect a request after deletion/restart.
  if(profile().id!==p.id)return false;
  const data=liaHistoryStore(p.id);
  if(action==="remove-archive"){
    data.archives=data.archives.filter(x=>x.id!==archiveId);
    if(!liaWriteHistory(p,data)){notice("Suppression impossible.");return false;}
    shoppingAiPage();return true;
  }
  if(action==="new"||action==="restore"){
    if(s.messages.length)data.archives.unshift({id:uid(),date:new Date().toISOString(),messages:liaHistoryRows(s.messages)});
  }
  if(action==="restore"){
    const selected=data.archives.find(x=>x.id===archiveId);if(!selected)return false;
    data.current=selected.messages;data.archives=data.archives.filter(x=>x.id!==archiveId);
  }else data.current=[];
  if(action==="all")data.archives=[];
  let snapshot={};try{snapshot=JSON.parse(Wallet.liaSnapshot());}catch{}
  const ownedRequest=shoppingAiRequest?.profile===p.id?shoppingAiRequest:null;
  const ignored=[...data.ignored,ownedRequest?.id,snapshot.profile===p.id?snapshot.id:null].filter(Boolean);
  data.ignored=[...new Set(ignored)].slice(-32);
  if(!liaWriteHistory(p,data)){notice("Impossible d’enregistrer : historique trop volumineux ou stockage indisponible.");return false;}
  if(ownedRequest)shoppingAiRequest=null;
  clearTimeout(s.voiceTimer);
  const ownAudio=shoppingSpeechSession===s;
  if(ownAudio)shoppingSpeechSession=null;
  if(ownedRequest||snapshot.profile===p.id&&snapshot.state==="pending")Wallet.shoppingAiRelease();
  Wallet.shoppingStopListening();
  if(ownAudio||!shoppingAiRequest)Wallet.shoppingStopVoice();
  const settingsOpen=s.settingsOpen,textMode=s.textMode;
  shoppingAiSessions.delete(p.id);
  const next=shoppingAiSession(p);next.settingsOpen=settingsOpen;next.textMode=textMode;next.showTranscript=action==="restore"||textMode;
  notice(action==="all"?"Historique des conversations effacé.":action==="delete"?"Conversation supprimée.":action==="restore"?"Conversation ouverte.":"Nouvelle conversation.");
  shoppingAiPage();main.scrollTop=0;return true;
}
function liaConfirmDelete(p,action,archiveId){
  document.getElementById("lia-delete-dialog")?.remove();
  const all=action==="all",archive=action==="remove-archive";
  const title=all?"Effacer tout l’historique ?":archive?"Supprimer cette ancienne conversation ?":"Supprimer la conversation actuelle ?";
  const description=all?"La conversation actuelle et les anciennes conversations de ce profil seront effacées. Tes listes de courses, notes et préférences seront conservées.":archive?"Cette ancienne conversation sera définitivement supprimée.":"Les messages affichés seront définitivement supprimés. Les anciennes conversations restent disponibles.";
  const dialog=el("dialog",undefined,"wallet-status-dialog lia-delete-dialog");dialog.id="lia-delete-dialog";
  const heading=el("h2",title);heading.id="lia-delete-title";dialog.setAttribute("aria-labelledby",heading.id);
  const confirmButton=button(all?"Effacer définitivement":"Supprimer définitivement",()=>{
    if(profile().id!==p.id||screen!=="shopping-ai"){dialog.close();return;}
    dialog.close();
    if(liaChangeConversation(p,shoppingAiSession(p),action,archiveId))main.scrollTop=0;
  },"lia-confirm-danger");confirmButton.id="lia-delete-confirm";
  const cancel=button("Annuler",()=>dialog.close());cancel.id="lia-delete-cancel";cancel.autofocus=true;
  dialog.append(heading,el("p",description),confirmButton,cancel);
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  document.body.append(dialog);dialog.showModal();
}
function liaStartNewConversation(p,s){
  if(profile().id!==p.id)return;
  const written=s.textMode||shoppingAiPrefs(p).micMuted===true;
  if(!liaChangeConversation(p,s,"new"))return;
  const next=shoppingAiSession(p);next.settingsOpen=false;
  if(written){
    next.textMode=true;next.showTranscript=true;next.voiceMode=false;
    shoppingAiPage();main.scrollTop=0;
    document.getElementById("lia-message-input")?.focus();
  }else{
    next.greeted=true;next.textMode=false;next.showTranscript=false;next.voiceMode=true;
    shoppingAiPage();main.scrollTop=0;
    shoppingAiListen(next);
  }
}
function liaPinnedConversationActions(p,s){
  document.getElementById("lia-pinned-actions")?.remove();
  const actions=el("div",undefined,"lia-conversation-buttons lia-pinned-actions");actions.id="lia-pinned-actions";
  const del=button("Supprimer la conversation",()=>liaConfirmDelete(p,"delete"),"lia-conversation-delete");
  del.id="lia-delete-conversation";del.disabled=!s.messages.length&&!s.pending&&!s.failedRequest;
  const clear=button("Effacer tout l’historique",()=>liaConfirmDelete(p,"all"),"lia-conversation-delete");
  clear.id="lia-clear-history";
  const start=button("Nouvelle conversation",()=>liaStartNewConversation(p,s),"primary lia-new-conversation");start.id="lia-new-conversation";start.prepend(walletIcon("lia"));
  actions.append(start,del,clear);main.before(actions);
}
function liaConversationControls(p,s){
  const panel=el("section",undefined,"lia-conversation-controls");
  const data=liaHistoryStore(p.id);
  const history=el("details",undefined,"lia-conversation-history");
  history.id="lia-conversation-history";history.open=!!s.historyOpen;
  history.addEventListener("toggle",()=>s.historyOpen=history.open);
  history.append(el("summary","Conversations précédentes ("+data.archives.length+")"));
  if(!data.archives.length)history.append(el("p","Aucune conversation archivée.","money-hint"));
  for(const entry of data.archives){
    const row=el("div",undefined,"lia-conversation-entry"),first=entry.messages?.find(m=>m.role==="user")?.text||"Conversation";
    row.append(el("b",String(first).slice(0,100)),el("small",new Date(entry.date).toLocaleString("fr-FR")));
    const buttons=el("div",undefined,"lia-conversation-buttons");
    buttons.append(button("Ouvrir",()=>liaChangeConversation(p,s,"restore",entry.id)),button("Supprimer",()=>liaConfirmDelete(p,"remove-archive",entry.id),"lia-conversation-delete"));row.append(buttons);history.append(row);
  }
  panel.append(history);return panel;
}
function shoppingAiSession(p=profile()){
  if(!shoppingAiSessions.has(p.id))shoppingAiSessions.set(p.id,{messages:liaLoadHistory(p.id),proposal:[],favoriteProposal:[],pending:false,status:"",draft:"",voiceMode:false,voicePhase:"idle",voiceStatus:"",voiceTimer:null,partial:"",showTranscript:false,earlySpoken:false,inventoryAwait:false,settingsOpen:false,textMode:false,greeted:false});
  return shoppingAiSessions.get(p.id);
}
// Measure end-to-end response latency, excluding speech playback.
function liaElapsed(start){return Number.isFinite(start)?Math.max(0,performance.now()-start):null;}
function liaDuration(ms){
  if(!Number.isFinite(ms))return "";
  if(ms<1000)return Math.round(ms)+" ms";
  if(ms<60000)return (ms/1000).toLocaleString("fr-FR",{minimumFractionDigits:1,maximumFractionDigits:1})+" s";
  const seconds=Math.floor(ms/1000);return Math.floor(seconds/60)+" min "+String(seconds%60).padStart(2,"0")+" s";
}
function liaTimingLabel(m){
  if(!Number.isFinite(m?.durationMs))return "";
  return (m.interrupted?"Interrompue après ":"Réponse en ")+liaDuration(m.durationMs)+(Number.isFinite(m.firstTextMs)?" · début du texte : "+liaDuration(m.firstTextMs):"");
}
function paintLiaTimer(){
  const node=document.getElementById("lia-request-timer");
  if(node&&shoppingAiRequest&&shoppingAiRequest.profile===profile().id){
    const elapsed=liaElapsed(shoppingAiRequest.startedAt);
    if(elapsed!==null){
      node.textContent="Temps écoulé : "+liaDuration(elapsed);
      if(elapsed>=10000){
        const status=document.querySelector("#lia-voice-dock[data-phase='thinking'] .lia-voice-status");
        const session=shoppingAiSessions.get(profile().id);
        if(status)status.textContent=session?.partial?"Réponse en cours de rédaction.":"Le moteur local prépare encore la réponse. Tu peux modifier ou arrêter la demande.";
      }
    }
  }
  const indicator=document.getElementById("lia-activity-status");
  if(indicator&&indicator.dataset.kind==="pending"&&shoppingAiRequest&&shoppingAiRequest.profile===profile().id){
    const elapsed=liaElapsed(shoppingAiRequest.startedAt);
    if(elapsed!==null)indicator.title="Lia prépare une réponse · "+liaDuration(elapsed);
  }
}
setInterval(()=>{if(shoppingAiRequest&&!document.hidden)paintLiaTimer();},250);
// Request state belongs to the profile, not to the current page or its voice controls.
function paintShoppingAiActivity(){
  const existing=document.getElementById("lia-activity-status");
  const s=screen==="setup"?null:shoppingAiSessions.get(profile().id);
  if(screen==="shopping-ai"||screen==="setup"||(screen!=="home"&&(!s||(!s.pending&&!s.unread&&!s.speechActive)))){existing?.remove();return;}
  let kind="neutral",label="Lia · Modèle non installé",short="À config.";
  try{
    if(s?.pending){kind="pending";label="Lia prépare une réponse";short="Réfléchit";}
    else if(s?.speechActive){kind="pending";label="Lia lit sa réponse";short="Parle";}
    else if(s?.status){kind="error";label="Lia · "+s.status;short="Erreur";}
    else if(s?.unread){kind="available";label="Nouvelle réponse de Lia";short="Réponse";}
    else if(liaProvider()!=="local"){const provider=liaProvider();const ready=provider!=="gemini"||Wallet.geminiConfigured(profile().id);kind=ready?"ok":"neutral";label="Lia · "+liaProviderLabel(provider);short=ready?"Prête":"À config.";}
    else if(Wallet.shoppingAiDownloadActive()){kind="pending";label="Lia · "+Wallet.shoppingAiDownloadStatus();short="Télécharge";}
    else if(Wallet.shoppingAiConfigured()){kind="ok";label="Lia · Modèle local installé";short="Installée";}
    else {label="Lia · "+Wallet.shoppingAiDownloadStatus();if(/impossible|interrompu|rejeté|incompatible/i.test(label)){kind="error";short="Erreur";}}
  }catch{kind="error";label="Lia · État indisponible";short="Erreur";}
  const b=existing||button("",()=>shoppingAiPage(),"wallet-status-icon lia-activity-status");
  if(!existing){b.id="lia-activity-status";b.append(walletIcon("lia"),el("span","Lia","wallet-status-name"),el("span","","wallet-status-value"));b.setAttribute("aria-live","polite");settings.before(b);}
  b.dataset.kind=kind;statusIconText(b,label,short);paintLiaTimer();
}
function shoppingAiPrefs(p=profile()){
  if(!state.shoppingAi||typeof state.shoppingAi!=="object")state.shoppingAi={};
  if(!state.shoppingAi[p.id])state.shoppingAi[p.id]={stock:"",people:4,days:7,preferences:"",history:true};
  return state.shoppingAi[p.id];
}
function liaProvider(cfg=shoppingAiPrefs()){
  return ["local","gemini","gemini-web","chatgpt"].includes(cfg.provider)?cfg.provider:"local";
}
function liaProviderLabel(provider){
  return ({local:"IA locale",gemini:"Gemini · API personnelle", "gemini-web":"Gemini · mon compte",chatgpt:"ChatGPT · mon compte"})[provider]||"IA locale";
}
function liaIsExternal(provider){return provider==="chatgpt"||provider==="gemini-web";}
function liaExternalPrompt(payload){
  const copy={...payload};delete copy.provider;delete copy.approvedWebQuery;
  return 'Tu es Lia, assistant cuisine et courses. Réponds en français à la dernière demande. Respecte les allergies indiquées et les quantités explicites. Historique ≠ stock. Ne prétends pas avoir effectué des actions. Si aucune liste de produits n’est demandée, réponds en texte simple. Pour une liste de produits, réponds uniquement en JSON valide, sans texte avant ou après : {"answer":"réponse complète","items":[{"name":"produit","qty":1,"unit":"","category":"rayon"}],"favoriteItems":[],"webQuery":""}. Max 40 achats uniquement si demandés. Quantités numériques, unités : vide, kg, g, L, mL, paquet, boîte, bouteille, rouleau. Pour les recettes et menus, détaille chaque repas demandé. N’invente pas de sources. Contexte : '+JSON.stringify(copy);
}
function liaExternalParsed(raw){
  const text=String(raw||"").trim().replace(/^\x60\x60\x60(?:json)?\s*/i,"").replace(/\s*\x60\x60\x60$/,"");
  if(text.length>50000)throw Error("Réponse trop longue.");
  if(!text)throw Error("Réponse vide.");
  if(!text.startsWith("{")&&!text.startsWith("["))return {answer:text.slice(0,20000),items:[],favoriteItems:[],webQuery:"",sources:[]};
  const data=JSON.parse(text);
  if(!data||typeof data.answer!=="string"||!data.answer.trim()||!Array.isArray(data.items))throw Error("Format JSON incorrect.");
  return {answer:data.answer.slice(0,20000),items:data.items.slice(0,100),favoriteItems:Array.isArray(data.favoriteItems)?data.favoriteItems.slice(0,100):[],webQuery:"",sources:[]};
}
function liaHouseholdCounts(cfg){
  const valid=n=>Number.isInteger(n)&&n>=0&&n<=30;
  return valid(cfg.adults)&&valid(cfg.children)&&cfg.adults+cfg.children>=1&&cfg.adults+cfg.children<=30?{adults:cfg.adults,children:cfg.children}:null;
}
function liaPreferenceText(cfg){
  // Explicit "none" entries are not dietary restrictions; all substantive constraints stay intact.
  const value=(raw,kind)=>{
    const text=String(raw||"").trim(),q=liaText(text);
    const none=kind==="allergy"?/^(?:aucun|aucune|non|rien|ras|neant|pas d allergies?|aucune allergie|aucune intolerance|pas d intolerance|aucune allergie ni intolerance)$/:kind==="budget"?/^(?:aucun|aucune|non|rien|ras|neant|pas de budget|aucun budget|sans limite)$/:/^(?:aucun|aucune|non|rien|ras|neant|pas de preference|aucune preference)$/;
    return (!q||none.test(q))?"":text;
  };
  const allergy=value(cfg.allergies,"allergy"),preferences=value(cfg.preferences,"preference"),budget=value(cfg.budget,"budget");
  return [allergy?"Allergies et intolérances : "+allergy:"",preferences,budget?"Budget habituel : "+budget:""].filter(Boolean).join("\n");
}
function shoppingAiNormalize(rows){
  if(!Array.isArray(rows))return [];
  const out=[];
  for(const x of rows.slice(0,100)){
    if(typeof x?.name!=="string"||!x.name.trim()||typeof x.qty!=="number"||!Number.isFinite(x.qty)||x.qty<0.01||x.qty>999)continue;
    const name=frenchLabel(x.name.trim().slice(0,150));
    const unit=shoppingUnits.some(u=>u[0]===x.unit)?x.unit:"";
    const category=shoppingIndex.get(shoppingKey(name))?.category||String(x.category||"Autres").slice(0,80);
    out.push({name,qty:Math.round(x.qty*100)/100,unit,category,selected:true});
  }
  return out;
}
function shoppingAiNormalizeFavorites(rows){
 if(!Array.isArray(rows))return [];const seen=new Set(),out=[];
 for(const x of rows.slice(0,100)){if(typeof x?.name!=="string"||!x.name.trim())continue;const name=frenchLabel(x.name.trim().slice(0,150)),key=shoppingKey(name);if(seen.has(key))continue;seen.add(key);out.push({name,category:shoppingIndex.get(key)?.category||String(x.category||"Autres").slice(0,80),selected:true});}return out;
}
function shoppingAiApply(p,rows){
  if(profile().id!==p.id)return false;
  const before=shoppingList(p).map(x=>({...x})), next=before.map(x=>({...x}));
  for(const x of rows.filter(x=>x.selected)){
    const old=next.find(i=>shoppingKey(i.name)===shoppingKey(x.name)&&i.unit===x.unit);
    if(old){const amount=(old.done?0:old.qty)+x.qty;if(amount>999){notice("Quantité maximale dépassée.");return false;}old.qty=Math.round(amount*100)/100;old.done=false;}
    else {
      if(next.some(i=>shoppingKey(i.name)===shoppingKey(x.name))){notice("Unité différente pour "+x.name+" : modifie la ligne avant ajout.");return false;}
      if(next.length>=1000){notice("Liste limitée à 1 000 lignes.");return false;}
      next.push({id:uid(),name:x.name,qty:x.qty,unit:x.unit,category:x.category,done:false});
    }
  }
  state.shoppingLists[p.id]=next;
  try{save();return true;}catch{state.shoppingLists[p.id]=before;notice("Enregistrement impossible.");return false;}
}
// Tiny offline social responses; never intercept an actual shopping request.
function shoppingAiQuickReply(text){
  const q=norm(String(text)).replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
  if(/^(?:(?:coucou|salut|bonjour|bonsoir) )?(?:tu vas bien|comment vas tu|comment tu vas|ca va|comment ca va|comment allez vous)$/.test(q))return "Ça va très bien, merci ! Et toi, comment vas-tu ?";
  if(/^(?:coucou|salut|bonjour|bonsoir)$/.test(q))return "Bonjour ! Comment vas-tu ? Je suis là si tu as besoin de moi.";
  if(/^(?:merci|merci beaucoup|super merci)$/.test(q))return "Avec plaisir !";
  return "";
}
// Read only the answer string from an incomplete JSON response, never raw metadata.
function shoppingAiPartial(raw){
  const m=/"answer"\s*:\s*"/.exec(String(raw));if(!m)return "";
  const rest=String(raw).slice(m.index+m[0].length);let out="";
  for(let i=0;i<rest.length;i++){
    const c=rest[i];if(c==='"')break;
    if(c!=="\\"){out+=c;continue;}
    const next=rest[++i];if(next===undefined)break;
    if(next==="u"){const hex=rest.slice(i+1,i+5);if(!/^[a-f0-9]{4}$/i.test(hex))break;out+=String.fromCharCode(parseInt(hex,16));i+=4;}
    else out+=({n:"\n",r:"\r",t:"\t",b:"\b",f:"\f",'"':'"',"\\":"\\","/":"/"})[next]??next;
  }
  return out.slice(0,20000);
}
function shoppingAiAtBottom(){return main.scrollHeight-main.clientHeight-main.scrollTop<100;}
function shoppingAiFollow(){requestAnimationFrame(()=>{if(screen==="shopping-ai")main.scrollTop=main.scrollHeight;});}
function liaDisplayPhase(s,muted){
  if(s.speechActive||s.voicePhase==="speaking")return "speaking";
  if(s.pending)return "thinking";
  if(s.failedRequest)return "error";
  if(muted)return "muted";
  if(s.voicePhase==="starting")return "starting";
  if(s.voicePhase==="transcribing")return "transcribing";
  if(s.voicePhase==="listening")return "listening";
  if(s.voicePhase==="idle"&&/refusé|indisponible|impossible/i.test(s.voiceStatus||""))return "micerror";
  if(s.settingsOpen)return "settings";
  if(s.textMode)return "text";
  return "idle";
}
function liaMascotExpression(s,phase){
  if((phase==="idle"||phase==="text")&&s.lastTiming&&!s.lastTiming.interrupted&&s.messages.at(-1)?.role==="assistant")return "success";
  return phase;
}
function shoppingAiVoiceView(s=shoppingAiSession()){
  const dock=document.getElementById("lia-voice-dock");if(!dock)return;
  const muted=shoppingAiPrefs().micMuted===true,phase=liaDisplayPhase(s,muted);
  const states={
    speaking:["Lia te parle","Tu peux l’interrompre pour reprendre la parole.","Interrompre et parler"],
    thinking:["Lia réfléchit","Demande reçue. Je prépare ta réponse.","Modifier la demande"],
    transcribing:["Lia transcrit","Je transforme tes paroles en texte.","Recommencer"],
    starting:["Micro en cours d’activation","Attends que le micro soit prêt.","Recommencer"],
    listening:["Lia t’écoute","À toi de parler.","Parler"],
    muted:["Micro coupé","Réactive le micro pour parler.","Activer le micro"],
    error:["Réponse interrompue","Relance la demande ou reformule-la.","Reprendre la parole"],
    micerror:["Microphone ou lecture indisponible",s.voiceStatus,"Réessayer"],
    settings:["Mémoire de Lia","Informations facultatives, utiles pour les prochaines demandes.","Retour à la conversation"],
    text:["Conversation écrite","Écris ton message puis envoie-le.","Passer en vocal"],
    idle:["Lia est prête",s.voiceMode?"Le micro n’est pas encore ouvert.":"Appuie pour démarrer la conversation.","Parler à Lia"]
  };
  const [label,description,action]=states[phase];
  dock.dataset.active=String(s.voiceMode);dock.dataset.phase=phase;dock.dataset.expression=liaMascotExpression(s,phase);
  dock.querySelector(".lia-voice-mode").textContent=label;
  dock.querySelector(".lia-voice-status").textContent=description;
  const mic=dock.querySelector(".lia-mute");mic.replaceChildren(walletIcon(muted?"micOff":"mic"));mic.setAttribute("aria-pressed",String(muted));mic.setAttribute("aria-label",muted?"Réactiver le microphone":"Couper le microphone");mic.title=mic.getAttribute("aria-label");
  const orb=dock.querySelector(".lia-orb");orb.setAttribute("aria-label",action);orb.setAttribute("aria-pressed",String(s.voiceMode));
  const primary=dock.querySelector(".lia-phase-action");primary.textContent=action;primary.disabled=phase==="listening"; 
  dock.querySelector(".lia-voice-end").hidden=!s.voiceMode;const key=dock.querySelector(".lia-keyboard");key.setAttribute("aria-pressed",String(s.textMode));key.setAttribute("aria-label",s.textMode?"Fermer le clavier":"Écrire à Lia");
}
function liaPhaseAction(s){
  if(liaDisplayPhase(s,shoppingAiPrefs().micMuted===true)==="listening")return;
  if(s.settingsOpen&&s.voicePhase==="idle"){liaToggleSettings(s);return;}
  if(shoppingAiPrefs().micMuted===true)liaToggleMute(s);
  s.failedRequest="";s.status="";
  liaOpenVoice(s);
}
function shoppingAiFinishSpeech(s){
  if(s.speechText!=null){s.speechShown=s.speechText;s.speechActive=false;}
}
function shoppingAiSpeak(s,answer,slow=false){
  if(shoppingSpeechSession&&shoppingSpeechSession!==s)shoppingAiFinishSpeech(shoppingSpeechSession);
  shoppingSpeechSession=s;
  s.speechText=String(answer);s.speechShown="";s.speechActive=true;
  shoppingAiSetVoice(s,"speaking","Je te réponds…");
  if(slow)Wallet.shoppingSpeakSlow(answer);else Wallet.shoppingSpeak(answer);
  if(screen!=="shopping-ai")paintShoppingAiActivity();
}
function shoppingAiPauseAudio(s=shoppingAiSession()){
  shoppingAiFinishSpeech(s);
  if(shoppingSpeechSession===s)shoppingSpeechSession=null;
  clearTimeout(s.voiceTimer);s.voiceTimer=null;Wallet.shoppingStopVoice();s.voicePhase="idle";s.voiceStatus="";
}
function shoppingAiSetVoice(s,phase,status){
  s.voicePhase=phase;s.voiceStatus=status;shoppingAiVoiceView(s);
}
function shoppingAiListen(s=shoppingAiSession(),target="message"){
  if(shoppingAiPrefs().micMuted===true){shoppingAiSetVoice(s,"idle","Micro coupé");return;}
  if(screen!=="shopping-ai"||((s.settingsOpen||s.textMode)&&target!=="stock")||s.pending||shoppingAiRequest||document.hidden)return;
  shoppingAiPauseAudio(s);shoppingAiVoiceTarget=target;
  shoppingAiSetVoice(s,"starting","Activation du microphone…");Wallet.shoppingVoiceInput();
}
function shoppingAiRetry(s=shoppingAiSession(),delay=850){
  clearTimeout(s.voiceTimer);
  if(shoppingAiPrefs().micMuted===true||liaIsExternal(liaProvider())||!s.voiceMode||s.settingsOpen||s.textMode||s.pending||s.speechActive||s.failedRequest||screen!=="shopping-ai"||document.hidden)return;
  shoppingAiSetVoice(s,"idle","Je suis toujours là…");
  s.voiceTimer=setTimeout(()=>{if(s.voiceMode&&screen==="shopping-ai"&&shoppingAiSession()===s&&!s.pending&&!document.hidden)shoppingAiListen(s);},delay);
}
function liaToggleMute(s){
  const cfg=shoppingAiPrefs();cfg.micMuted=cfg.micMuted!==true;save();clearTimeout(s.voiceTimer);s.voiceTimer=null;
  if(cfg.micMuted){Wallet.shoppingStopListening();if(s.voicePhase!=="speaking"){s.voicePhase="idle";s.voiceStatus="Micro coupé";}}
  else{if(s.voiceStatus==="Micro coupé")s.voiceStatus="";if(s.voiceMode&&!s.pending&&!s.speechActive&&!s.textMode&&!s.settingsOpen)shoppingAiRetry(s,150);}
  shoppingAiVoiceView(s);
}
function liaInterrupt(s){
  if(!s.pending||!shoppingAiRequest||shoppingAiRequest.profile!==profile().id)return false;
  const req=shoppingAiRequest;s.ignoredRequest=req.id;s.draft=req.request||"";s.interruptedRequest=req.request||"";shoppingAiRequest=null;s.pending=false;s.partial="";s.startedAt=null;s.status="Demande interrompue : complète ou remplace ton message.";
  shoppingAiPauseAudio(s);Wallet.shoppingAiRelease();return true;
}
const liaWelcome="Coucou ! Tu veux faire le point sur ton frigo, me donner tes ingrédients ou préparer tes courses ?";
function liaOpenVoice(s){
  if(s.settingsOpen)s.settingsOpen=false;
  s.textMode=false;s.showTranscript=false;s.voiceMode=true;
  if(!s.greeted&&!s.pending&&!s.messages.length){s.greeted=true;shoppingAiPage();shoppingAiSpeak(s,liaWelcome);return;}
  if(s.pending)liaInterrupt(s);
  if(shoppingAiPrefs().micMuted===true){s.textMode=true;s.showTranscript=true;s.voiceStatus="Micro coupé";}
  else if(!s.pending)shoppingAiListen(s);
  shoppingAiPage();
}
function liaToggleKeyboard(s){
  const next=!s.textMode;if(next&&s.pending)liaInterrupt(s);shoppingAiPauseAudio(s);s.settingsOpen=false;s.textMode=next;s.showTranscript=next;s.voiceMode=false;shoppingAiPage(true);
  if(next)requestAnimationFrame(()=>document.getElementById("lia-message-input")?.focus());
}
function liaToggleSettings(s){
  const open=!s.settingsOpen;shoppingAiPauseAudio(s);s.settingsOpen=open;shoppingAiPage();
  if(!open&&s.voiceMode&&!s.pending)shoppingAiRetry(s,350);
}
// Inline vector mascot: all expressions follow the actual assistant phase, offline.
function liaMascot(){
  const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 100 112");svg.setAttribute("class","lia-mascot");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");
  svg.innerHTML=`
    <defs>
      <linearGradient id="lia-metal" x1="0" x2="1" y1="0" y2="0.8"><stop stop-color="#fff"/><stop offset=".46" stop-color="#e1e7eb"/><stop offset="1" stop-color="#9faab5"/></linearGradient>
      <linearGradient id="lia-side" x1="0" x2="1"><stop stop-color="#b5c1cb"/><stop offset="1" stop-color="#637180"/></linearGradient>
      <linearGradient id="lia-glass" x2=".8" y2="1"><stop stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    </defs>
    <ellipse class="lia-mascot-shadow" cx="50" cy="104" rx="35" ry="5" fill="#121923" opacity=".22"/>
    <g class="lia-mascot-body">
      <path class="lia-arm lia-arm-left" d="M22 64 Q10 62 12 76 Q14 81 20 76" fill="none" stroke="#aab7c3" stroke-width="7" stroke-linecap="round"/>
      <path class="lia-arm lia-arm-right" d="M77 64 Q89 62 88 76 Q86 81 80 76" fill="none" stroke="#aab7c3" stroke-width="7" stroke-linecap="round"/>
      <rect x="28" y="95" width="17" height="9" rx="4.5" fill="#778491"/><rect x="59" y="95" width="17" height="9" rx="4.5" fill="#778491"/>
      <rect x="21" y="7" width="64" height="92" rx="16" fill="url(#lia-side)" stroke="#d3dce4" stroke-width="1"/>
      <rect x="17" y="7" width="62" height="90" rx="15" fill="url(#lia-metal)" stroke="#f4f7fa" stroke-width="1.5"/>
      <path d="M19 36 H77" stroke="#84929e" stroke-width="2"/><path d="M21 38 H75" stroke="#fff" stroke-opacity=".7"/>
      <rect x="22" y="11" width="7" height="80" rx="3.5" fill="url(#lia-glass)"/>
      <rect x="69" y="16" width="4.5" height="13" rx="2.25" fill="#657584"/><rect x="69" y="44" width="4.5" height="16" rx="2.25" fill="#657584"/>
      <rect class="lia-display-frame" x="30" y="10" width="36" height="24" rx="6" fill="#7b8995"/><rect class="lia-display-screen" x="31.5" y="11.5" width="33" height="21" rx="4.5" fill="#182632"/>
      <circle cx="24" cy="22" r="3.3" fill="#71818c"/><circle class="lia-mascot-led" cx="24" cy="22" r="2.1"/>
      <path class="lia-brow lia-brow-left" d="M29 48 Q35 44 41 48" fill="none" stroke="#506171" stroke-width="2" stroke-linecap="round"/>
      <path class="lia-brow lia-brow-right" d="M48 48 Q54 44 60 48" fill="none" stroke="#506171" stroke-width="2" stroke-linecap="round"/>
      <g class="lia-mascot-eyes"><g class="lia-pupil-left"><ellipse cx="35" cy="57" rx="5.5" ry="7.5" fill="#263643"/><circle cx="33.5" cy="54.5" r="1.9" fill="#fff"/></g><g class="lia-pupil-right"><ellipse cx="54" cy="57" rx="5.5" ry="7.5" fill="#263643"/><circle cx="52.5" cy="54.5" r="1.9" fill="#fff"/></g></g>
      <ellipse cx="29" cy="68" rx="5.8" ry="3" fill="#f3a5b0" opacity=".76"/><ellipse cx="61" cy="68" rx="5.8" ry="3" fill="#f3a5b0" opacity=".76"/>
      <g class="lia-smile"><path d="M36 72 Q45 76 54 72 Q54 83 45 83 Q36 83 36 72Z" fill="#344653"/><path d="M40 79 Q45 76 50 79 Q48 82 45 82 Q42 82 40 79Z" fill="#f0a3b2"/></g>
      <g class="lia-talk"><ellipse cx="45" cy="77" rx="8" ry="6" fill="#344653"/><ellipse cx="45" cy="80" rx="4.5" ry="2" fill="#f0a3b2"/></g>
      <path class="lia-sad" d="M38 81 Q45 72 52 81" stroke="#344653" stroke-width="2.8" stroke-linecap="round" fill="none"/>
      <g class="lia-thought lia-screen-icon" fill="none" stroke="#ffe0a2" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M37 20a7 7 0 0 1 11-6 7 7 0 0 1 11 6c0 3-2 5-5 5h-3l-5 5v-5h-3c-3 0-6-2-6-5Z"/><circle cx="42" cy="20" r="1" fill="#ffe0a2" stroke="none"/><circle cx="48" cy="20" r="1" fill="#ffe0a2" stroke="none"/><circle cx="54" cy="20" r="1" fill="#ffe0a2" stroke="none"/></g>
      <g class="lia-expression-extra" stroke-linecap="round" stroke-linejoin="round">
        <path class="lia-mouth-neutral" d="M39 77 Q45 79 51 77" stroke="#344653" stroke-width="2.5" fill="none"/>
        <ellipse class="lia-mouth-surprised" cx="45" cy="77" rx="4.4" ry="5.6" fill="#344653"/>
        <path class="lia-mouth-worried" d="M37 79 Q41 73 45 77 Q49 81 53 75" stroke="#344653" stroke-width="2.4" fill="none"/>
        <g class="lia-happy-eyes" stroke="#263643" stroke-width="2.8" fill="none"><path d="M30 59 Q35 50 40 59"/><path d="M49 59 Q54 50 59 59"/></g>
        <g class="lia-closed-eyes" stroke="#263643" stroke-width="2.5" fill="none"><path d="M30 57 Q35 61 40 57"/><path d="M49 57 Q54 61 59 57"/></g>
        <g class="lia-idle-symbol lia-screen-icon" stroke="#e2e8f0" stroke-width="2.4" fill="none"><path d="M48 13v8M42 16a8 8 0 1 0 12 0"/></g>
        <g class="lia-start-symbol lia-screen-icon" stroke="#9bceff" stroke-width="2.1" fill="none"><rect x="39" y="13" width="7" height="11" rx="3.5"/><path d="M36 21v1a6.5 6.5 0 0 0 13 0v-1M42.5 28v3m-4 0h8M56 16v8m-4-4h8"/></g>
        <g class="lia-listen-symbol lia-screen-icon" stroke="#a1f2c8" stroke-width="2.2" fill="none"><rect x="44" y="13.5" width="8" height="12" rx="4"/><path d="M40 21v1a8 8 0 0 0 16 0v-1M48 30v1m-4 0h8"/></g>
        <g class="lia-transcript-symbol lia-screen-icon" stroke="#9bceff" stroke-width="1.9" fill="none"><path d="M35 17v9m4-12v15m4-11v8M46 22h3m-2-2 2 2-2 2"/><rect x="51" y="15" width="10" height="14" rx="1.5"/><path d="M54 19h4m-4 3h4m-4 3h3"/></g>
        <g class="lia-speaking-symbol lia-screen-icon" stroke="#dbc8ff" stroke-width="2.2" fill="none"><path d="M36 19h5l7-5v16l-7-5h-5z"/><path d="M52 18a6 6 0 0 1 0 8m4-11a10 10 0 0 1 0 14"/></g>
        <g class="lia-text-symbol lia-screen-icon" stroke="#e2e8f0" stroke-width="1.9" fill="none"><rect x="35.5" y="15" width="25" height="15" rx="2.5"/><path d="M40 19h2m4 0h2m4 0h2m3 0h.5M40 23h2m4 0h2m4 0h2m3 0h.5M43 26.5h11"/></g>
        <g class="lia-settings-symbol lia-screen-icon" stroke="#e2e8f0" stroke-width="2" fill="none"><path d="M46 13h4l1 3 3 1 3-1 2 4-2 2v3l2 2-2 3-3-1-3 1-1 2h-4l-1-2-3-1-3 1-2-3 2-2v-3l-2-2 2-4 3 1 3-1z"/><circle cx="48" cy="22.5" r="3.5"/></g>
        <g class="lia-muted-symbol lia-screen-icon" stroke="#ffb5b5" stroke-width="2.1" fill="none"><rect x="44" y="13" width="8" height="12" rx="4"/><path d="M40 21v1a8 8 0 0 0 16 0v-1M48 30v1m-4 0h8M36 13l24 18" stroke-linecap="round"/></g>
        <g class="lia-error-symbol lia-screen-icon" stroke="#ffb5b5" stroke-width="2.2" fill="none"><path d="M48 13 60 30H36Z"/><path d="M48 19v5"/><circle cx="48" cy="27" r=".7" fill="#ffb5b5"/></g>
        <g class="lia-micerror-symbol lia-screen-icon" stroke="#ffb5b5" stroke-width="2.1" fill="none"><rect x="38" y="13" width="7" height="11" rx="3.5"/><path d="M35 21v1a6.5 6.5 0 0 0 13 0v-1M41.5 28v3m-4 0h8M53 18l7 8m0-8-7 8"/></g>
        <g class="lia-success-symbol lia-screen-icon" stroke="#a1f2c8" stroke-width="2.7" fill="none"><circle cx="48" cy="22" r="9"/><path d="m43 22 3.5 4 7-8"/></g>
      </g>
    </g>`;
  return svg;
}
function shoppingAiVoiceDock(s){
  let dock=document.getElementById("lia-voice-dock");
  if(!dock){
    dock=el("section",undefined,"lia-voice-dock");dock.id="lia-voice-dock";
    const orb=button("",()=>liaPhaseAction(shoppingAiSession()),"lia-orb");
    orb.append(liaMascot());
    const copy=el("div",undefined,"lia-voice-copy"),status=el("span","","lia-voice-status");status.setAttribute("role","status");
    copy.append(el("span","Lia","lia-voice-name"),el("span","","lia-voice-mode"),status,button("",()=>liaPhaseAction(shoppingAiSession()),"lia-phase-action"));
    const end=button("",()=>{const current=shoppingAiSession();current.voiceMode=false;shoppingAiPauseAudio(current);shoppingAiPage();},"lia-voice-end");
    end.setAttribute("aria-label","Désactiver la conversation vocale");end.append(walletIcon("stop"));const tools=el("div",undefined,"lia-dock-tools");const key=button("",()=>liaToggleKeyboard(shoppingAiSession()),"lia-keyboard");key.append(walletIcon("keyboard"));const mic=button("",()=>liaToggleMute(shoppingAiSession()),"lia-mute");tools.append(key,mic,end);dock.append(orb,copy,tools);main.before(dock);
  }
  shoppingAiVoiceView(s);
}
function shoppingAiLastAnswer(s){return [...s.messages].reverse().find(m=>m.role==="assistant"&&!m.action)?.text||"";}
function shoppingAiNotes(p=profile()){
  const cfg=shoppingAiPrefs(p);if(!Array.isArray(cfg.notes))cfg.notes=[];return cfg.notes;
}
function shoppingAiSaveNote(p,text){
  if(!text.trim())return false;
  const notes=shoppingAiNotes(p);if(notes.length>=100){notice("Notes limitées à 100.");return false;}
  notes.unshift({id:uid(),date:new Date().toISOString(),text:text.slice(0,20000)});
  try{save();return true;}catch{notes.shift();notice("Enregistrement impossible.");return false;}
}
function shoppingAiLocalReply(s,text,answer,action=false,slow=false){
  const durationMs=liaElapsed(s.startedAt);s.startedAt=null;s.lastTiming={durationMs};
  s.messages.push({role:"user",text},{role:"assistant",text:answer,action,durationMs});liaSaveHistory(profile(),s);
  s.draft="";s.status="";
  if(s.voiceMode)shoppingAiSpeak(s,answer,slow);
  shoppingAiPage(true);
}
// Route the latest explicit request before using conversation history.
function liaText(text){return norm(String(text||"")).replace(/œ/g,"oe").replace(/æ/g,"ae").replace(/[’']/g," ").replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();}
// Track an explicit inventory-to-shopping handoff separately from model output.
function liaStockOffer(text){
  const q=liaText(text);
  return /\b(?:donner|donne|dire|dis|indiquer|lister|enumerer)\b.{0,90}\b(?:ce qui (?:me )?reste|ce qu il (?:me )?reste|ce que j ai|ingredients|contenu|stock|inventaire)\b/.test(q)
    && /\b(?:frigo|stock|ingredients|inventaire)\b/.test(q)
    && !/\b(?:j ai|il me reste|il reste)\s+(?:des|du|de la|un|une|\d+)\b/.test(q);
}
function liaStockStatement(text){
  const q=liaText(text);
  return /^(?:j ai|il (?:me |nous )?reste|on a|il y a|dans (?:le|mon|notre) frigo (?:j ai|il y a))\s+/.test(q)
    && !/\b(?:veux|voudrais|besoin|acheter|prepare|fais|courses|recettes?|menus?)\b/.test(q);
}
function liaFinishInventory(text){
  return /^(?:non )?(?:c est tout|j ai fini|on a fini|termine|rien d autre|plus rien)(?: |$)/.test(liaText(text));
}
function liaRefill(text){
  return /\b(?:remplir|remplis|remplisses|reapprovisionner|reapprovisionne|reapprovisionnes|faire le plein)(?: moi| a nouveau)? (?:le|mon|notre) frigo\b/.test(liaText(text));
}
function liaHouseholdScope(text){
  return /\b(?:hygiene|entretien|menage|maison|sols?|papier toilette|lessive|dph|liste (?:de courses )?(?:standard|complete|generale))\b/.test(liaText(text));
}
// Small offline intent classifier: cosine similarity over weighted concept vectors.
// The classifier is not authorized to execute commands. Only fully understood
// generic grocery requests can use the deterministic list planner.
const liaIntentModel=(()=>{
  const groups={
    purchase:"courses course achats achat acheter achete achetes achetons acheterais acheteriez approvisionner reapprovisionner ravitailler ravitaillement provisions provision",
    list:"liste listes checklist",
    request:"fais faire faites prepare preparer prepares donne donner donnes propose proposer generer genere cree creer dresser etablir planifier organise organiser besoin prendre faut voudrais veux aimerais souhaites souhaite peux pourrais savoir",
    family:"famille foyer personnes personne adultes adulte enfants enfant gamins gamin petits petit monde",
    food:"alimentation alimentaire nourriture manger aliments aliment frigo refrigerateur placards placard epicerie",
    home:"entretien hygiene menage dph nettoyants nettoyage domestique",
    duration:"jour jours semaine semaines",
    recipe:"recette recettes cuisiner cuisine cuisinerais plats plat repas menu menus",
    inventory:"inventaire stock reste restes contenu possede dispose",
    action:"ajoute ajouter supprime supprimer retire retirer coche cocher enregistre enregistrer efface effacer favoris favori",
    social:"bonjour bonsoir salut coucou cc merci ca va",
    clarify:"explique pourquoi comment difference prix combien coute cout"
  };
  const lookup=new Map(Object.entries(groups).flatMap(([k,v])=>v.split(" ").map(w=>[w,k])));
  const stop=new Set("je j tu te t me m moi nous on il elle ils elles vous se s le la les l un une des du de d au aux a en et ou pour sur pendant avec ainsi que qui qu ce c cela ca cette ces mon ma mes ton ta tes notre nos votre vos leur leurs chez y est sont sommes sera seront etre stp plait merci cc coucou salut bonjour bonsoir alors bien aussi egalement toute tout tous toutes dont doit dois devons devez avoir ai as avons avez plus maintenant prochain prochaine prochaines prochains habituel habituelle standard complete complet generale general type normalement".split(" "));
  const examples={
    shopping:["purchase list request","purchase request family duration","request food family","request purchase food","request purchase family home","request list home food","purchase list","request purchase","request list purchase family food","request food duration","request purchase duration home"],
    recipe:["request recipe food","recipe family duration","request recipe","recipe food","recipe inventory"],
    inventory:["inventory food","inventory request","inventory food family","inventory","request inventory food"],
    action:["action list purchase","action purchase","action list","action","action inventory"],
    social:["social","social clarify"],
    unknown:["clarify purchase","clarify food","clarify recipe","clarify","family","duration","food","home"]
  };
  const weights={purchase:2.5,list:1.6,request:1.1,family:1,duration:.8,food:1.2,home:1.2,recipe:3,inventory:3,action:4,social:1,clarify:3};
  function vec(tokens){const out=Object.create(null);for(const token of new Set(tokens))out[token]=Object.hasOwn(weights,token)?weights[token]:1.5;return out;}
  function cosine(a,b){let dot=0,aa=0,bb=0;for(const [k,v] of Object.entries(a)){aa+=v*v;dot+=v*(b[k]||0);}for(const v of Object.values(b))bb+=v*v;return aa&&bb?dot/Math.sqrt(aa*bb):0;}
  const trained=Object.entries(examples).flatMap(([label,rows])=>rows.map(row=>({label,v:vec(row.split(" "))})));
  function classify(text){
    const tokens=liaText(text).split(" ").filter(Boolean);
    const features=tokens.filter(w=>!stop.has(w)&&!/^\d+$/.test(w)).map(w=>lookup.get(w)||w);
    const v=vec(features),scores={};
    for(const row of trained)scores[row.label]=Math.max(scores[row.label]||0,cosine(v,row.v));
    const sorted=Object.entries(scores).sort((a,b)=>b[1]-a[1]);
    return {intent:sorted[0]?.[0]||"unknown",score:sorted[0]?.[1]||0,margin:(sorted[0]?.[1]||0)-(sorted[1]?.[1]||0)};
  }
  return {classify,lookup,stop};
})();
function liaSemanticPlan(text,cfg){
  if(liaPreferenceText(cfg))return null;
  let q=liaText(text);
  // Preserve all unrecognized constraints: an unknown term blocks fast execution,
  // even when the intent classifier is confident. Never silently omit exclusions.
  if(/\b(?:sans|sauf|except\w*|allerg\w*|intoler\w*|vegetar\w*|vegan|halal|casher|budget|euros?|regime|diabet\w*|uniquement|seulement|moins|maximum|minimum|pas|jamais|ni|bio|recettes?|menus?|repas|ajout\w*|supprim\w*|retir\w*|favoris?|prix|cout\w*|pourquoi|comment)\b/.test(q))return null;
  const words={un:1,une:1,deux:2,trois:3,quatre:4,cinq:5,six:6,sept:7,huit:8,neuf:9,dix:10,onze:11,douze:12,treize:13,quatorze:14,quinze:15,seize:16,vingt:20,trente:30};
  const number="(?:[0-9]{1,2}|"+Object.keys(words).join("|")+")";
  const n=x=>Object.hasOwn(words,x)?words[x]:Number(x);
  let people=null,days=null,adult=null,child=null,invalid=false;
  const set=(old,value)=>{if(old!==null&&old!==value)invalid=true;return value;};
  q=q.replace(new RegExp("\\b("+number+") (adultes?|enfants?|personnes?|gamins?)\\b","g"),(_,x,kind)=>{
    const value=n(x);
    if(/adulte/.test(kind))adult=set(adult,value);
    else if(/enfant|gamin/.test(kind))child=set(child,value);
    else people=set(people,value);
    return " famille ";
  });
  q=q.replace(new RegExp("\\b(?:on est|nous sommes|nous serons|on sera|pour) ("+number+")(?= (?:a la maison|chez nous|dans le foyer|dans la famille)|$)","g"),(_,x)=>{people=set(people,n(x));return " famille ";});
  q=q.replace(new RegExp("\\b("+number+") (jours?|semaines?)\\b","g"),(_,x,kind)=>{days=set(days,n(x)*(kind.startsWith("semaine")?7:1));return " jours ";});
  q=q.replace(/\b(?:la semaine|cette semaine|semaine prochaine|toute la semaine)\b/g,()=>{days=set(days,7);return " jours ";});
  if(adult!==null||child!==null){
    const total=(adult||0)+(child||0);
    if(people!==null&&people!==total)invalid=true;
    people=total;
  }
  const wholeHome=/\b(?:entretien|hygiene|menage|dph|nettoyage|domestique|nettoyants)\b/.test(q)||/\b(?:liste complete|courses completes|produits pour la maison)\b/.test(q);
  const scope=q.replace(/\b(?:a la maison|chez nous|dans le foyer|dans la famille|de la maison|pour la maison)\b/g," ");
  const unknown=scope.split(" ").filter(Boolean).filter(w=>!liaIntentModel.stop.has(w)&&!liaIntentModel.lookup.has(w)&&!["famille","produit","produits","maison","remplir","remplis","vide","necessaire","necessaires","quoi","besoins","ensemble","choses","essentiels","essentiel"].includes(w));
  if(invalid||unknown.length)return null;
  const intentText=scope.replace(/\b(?:de quoi (?:a t on|avons nous|a on) besoin|de quoi (?:on|nous) (?:a|avons) besoin|qu est ce qu il (?:nous )?faut)\b/g,"achats besoin").replace(/\b(?:remplir|remplis)\b/g,"approvisionner").replace(/\b(?:necessaire|necessaires|besoins)\b/g,"besoin");
  const result=liaIntentModel.classify(intentText);
  if(result.intent!=="shopping"||result.score<.74||result.margin<.07)return null;
  // A generic household statement alone is not a request for a grocery list.
  if(!/\b(?:courses?|achats?|acheter|achete|provisions?|ravitaillement|approvisionner|reapprovisionner|remplir|remplis|liste|besoin|besoins|faut|necessaire|necessaires)\b/.test(scope))return null;
  people=people??Number(cfg.people||4);days=days??Number(cfg.days||7);
  if(!Number.isInteger(people)||people<1||people>30||!Number.isInteger(days)||days<1||days>14)return null;
  return {...cfg,people,days,wholeHome};
}
function liaIntent(text){
  const q=liaText(text);
  if(/^(?:tu ne m ecoutes pas|tu m ecoutes pas|tu n ecoutes pas|tu ne comprends pas|tu comprends pas|ce n est pas ce que je demande|c est pas ce que je demande|tu te repetes|arrete de te repeter)$/.test(q))return "repair";
  const shopping=liaRefill(text)||/\b(?:liste (?:de |des )?(?:courses|achats)|(?:mes|les|des) courses|faire (?:des|les) courses|quoi acheter|que dois je acheter|quoi prendre|produits a acheter)\b/.test(q);
  const recipe=/\b(?:recettes?|menus?|cuisiner|cuisine|repas)\b/.test(q);
  const noRecipe=/\b(?:pas (?:de |des )?(?:recettes?|menus?|repas)|sans (?:recettes?|menus?|repas)|pas (?:envie|besoin) de cuisiner)\b/.test(q);
  const noShopping=/\b(?:pas (?:de |des )?(?:courses|liste de courses)|sans (?:courses|liste de courses))\b/.test(q);
  if(shopping&&!noShopping&&(!recipe||noRecipe))return "shopping";
  if(recipe&&!noRecipe&&(!shopping||noShopping))return "recipe";
  if(shopping&&!noShopping&&recipe&&!noRecipe)return "mixed";
  if(/\b(?:inventaire|stock|contenu du frigo|faire le point|fais le point)\b/.test(q))return "inventory";
  // A confident lightweight prediction supplies a routing hint only.
  const prediction=liaIntentModel.classify(text);
  return ["shopping","recipe","inventory"].includes(prediction.intent)&&prediction.score>=.74&&prediction.margin>=.07?prediction.intent:"";
}
// Deliberately narrow fast path: only plain grocery requests, never dietary or
// budget restrictions, named products, or complex multi-part instructions.
function liaSimpleGroceries(text,cfg){
  if(liaPreferenceText(cfg))return false;
  const q=liaText(text);
  const clean=q.replace(/^(?:(?:coucou|salut|bonjour|alors|non|oui|en fait|s il te plait|stp|je veux|je voudrais|j aimerais|peux tu|pourrais tu|tu peux|juste|seulement|simplement|me|fais moi|fais|prepare moi|prepare|donne moi|donne|propose moi|propose|creer|faire|preparer|avoir|une|ma|mes|la|les) )+/,"").replace(/ (?:s il te plait|stp|merci|sans recettes?|sans menus?|pas de recettes?|pas de menus?)$/,"");
  return /^(?:(?:liste (?:de |des )?courses|courses)(?: (?:pour )?(?:remplir|reapprovisionner|remplir a nouveau) (?:le|mon|notre) frigo)?|(?:remplir|reapprovisionner) (?:le|mon|notre) frigo)$/.test(clean);
}
// Strictly parse ordinary family-size grocery requests. Specific dietary
// constraints or custom shopping instructions still go to the local model.
function liaFamilyPlan(text,cfg){
  if(liaPreferenceText(cfg))return null;
  const q=liaText(text);
  const number="(?:[1-9]|1[0-9]|2[0-9]|30|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze)";
  const words={un:1,une:1,deux:2,trois:3,quatre:4,cinq:5,six:6,sept:7,huit:8,neuf:9,dix:10,onze:11,douze:12,treize:13,quatorze:14};
  const n=x=>Number(x)||words[x]||0;
  const clean=q.replace(/^(?:(?:cc|coucou|salut|bonjour|bonsoir|alors|non|oui|en fait|s il te plait|stp|je veux|je voudrais|j aimerais|peux tu|pourrais tu|tu peux|juste|seulement|simplement|me|fais moi|fais|prepare moi|prepare|donne moi|donne|propose moi|propose|creer|faire|preparer|avoir|une|ma|mes|la|les) )+/,"").replace(/ (?:s il te plait|stp|merci)$/,"");
  let plain=clean.replace(/\b(?:s il te plait|stp|merci)\b/g," ").replace(/\s+/g," ").trim().replace(/\b(?:pour|sur|pendant) une semaine$/,"pour 7 jours");
  // Strip only an explicit, fully matched household add-on. Other qualifiers
  // (allergies, exclusions, budget, individual items) must reach the model.
  const homeSuffix=/ (?:et|avec|ainsi que|en incluant|incluant|plus) (?:(?:aussi|egalement) )?(?:(?:pour |les |des |l |de l |du )*)(?:produits? (?:d |de |pour l )?)?(?:entretien(?: (?:de |pour )?(?:la |ma |notre )?maison)?|hygiene(?: et (?:l )?entretien)?|menage|dph|maison)$/;
  const wholeHome=homeSuffix.test(plain);
  if(wholeHome)plain=plain.replace(homeSuffix,"").trim();
  plain=plain.replace(/\b(?:pour|sur|pendant) une semaine$/,"pour 7 jours");
  const m=new RegExp("^liste (?:de |des )?courses (?:pour )?("+number+") (personnes?|adultes?|enfants?)(?: et ("+number+") (adultes?|enfants?))?(?: (?:pour|sur|pendant) ("+number+") jours?)?$").exec(plain);
  if(!m)return null;
  if(m[3]&&(/personne/.test(m[2])||m[2].replace(/s$/,"")===m[4].replace(/s$/,"")))return null;
  const people=n(m[1])+n(m[3]),days=m[5]?n(m[5]):Number(cfg.days)||7;
  return people>=1&&people<=30&&days>=1&&days<=14?{...cfg,people,days,wholeHome}:null;
}
function liaEmptyStockFollowup(text,cfg,s){
  if(liaPreferenceText(cfg))return null;
  const q=liaText(text);
  // Only accept an explicit empty-stock instruction plus a generic list request,
  // never infer that an allergy or exclusion has been withdrawn.
  const safe=q.replace(/\bne t inquiete(?: pas)?\b/g,"").replace(/\bsi j ai des allergies ou quoi que ce soit d autre\b/g,"").replace(/\s+/g," ").trim();
  if(!/^(?:(?:et )?(?:considere qu il y a pas de stock|considere qu il n y a pas de stock|pas de stock|aucun stock|stock vide|je n ai rien en stock|je n ai pas de stock))(?: et)? (?:fais moi|prepare moi|donne moi) (?:juste )?(?:une |la )?liste de courses(?: s il te plait)?$/.test(safe))return null;
  const last=[...s.messages].reverse().find(m=>m.role==="user"&&liaIntent(m.text)==="shopping");
  if(!last)return null;
  const plan=liaFamilyPlan(last.text,cfg)||(liaSimpleGroceries(last.text,cfg)?{...cfg}:null);
  return plan?{...plan,stock:""}:null;
}
function liaGroceryProposal(cfg,current=[],wholeHome=false,fullFood=false){
  const people=Math.max(1,Math.min(30,Number(cfg.people)||4)),days=Math.max(1,Math.min(14,Number(cfg.days)||7));
  const scale=Math.max(.5,Math.min(5,people*days/28));
  // Suggestions only, not a claim that the stock is empty or that every item is needed.
  const base=[
    ["Lait",2,"L","Produits laitiers"],["Yaourts nature",8,"","Produits laitiers"],["Œufs",6,"","Produits laitiers"],["Fromage",.25,"kg","Produits laitiers"],["Beurre",.25,"kg","Produits laitiers"],
    ["Carottes",1,"kg","Fruits et légumes"],["Tomates",.5,"kg","Fruits et légumes"],["Concombre",1,"","Fruits et légumes"],["Salade verte",1,"","Fruits et légumes"],["Pommes",1,"kg","Fruits et légumes"],["Bananes",1,"kg","Fruits et légumes"],
    ["Poulet",.8,"kg","Viandes"],["Poisson",.5,"kg","Poissons"],["Jambon",1,"paquet","Charcuterie"],
    ...((wholeHome||fullFood)?[["Pain",3,"","Boulangerie"],["Pâtes",1,"kg","Épicerie"],["Riz",1,"kg","Épicerie"],["Farine",1,"kg","Épicerie"],["Huile",1,"bouteille","Épicerie"],["Lentilles",1,"paquet","Épicerie"],["Conserves de tomates",2,"boîte","Épicerie"],["Café",1,"paquet","Épicerie"],["Pommes de terre",2,"kg","Fruits et légumes"],["Courgettes",1,"kg","Fruits et légumes"],["Oignons",.5,"kg","Fruits et légumes"],["Légumes surgelés",1,"kg","Surgelés"],["Oranges",1,"kg","Fruits et légumes"],["Compotes",8,"","Épicerie"],["Flocons d’avoine",.5,"kg","Épicerie"],["Viande hachée",.6,"kg","Viandes"],["Pois chiches",2,"boîte","Épicerie"]]:[]),
    ...(wholeHome?[["Papier toilette",1,"paquet","Hygiène"],["Savon",1,"","Hygiène"],["Dentifrice",1,"","Hygiène"],["Shampoing",1,"bouteille","Hygiène"],["Gel douche",1,"bouteille","Hygiène"],["Lessive",1,"","Entretien"],["Liquide vaisselle",1,"bouteille","Entretien"],["Nettoyant pour sols",1,"bouteille","Entretien"],["Éponges",1,"paquet","Entretien"],["Sacs-poubelle",1,"paquet","Entretien"]]:[])
  ];
  const existing=new Set(current.filter(x=>!x.done).map(x=>liaText(x.name)));
  const stock=liaText(cfg.stock).replace(/\boeufs?\b/g,"oeuf");
  const stockKnown=name=>{
    const key=liaText(name).replace(/\boeufs?\b/g,"oeuf");
    if(!key||/\b(?:pas|sans|plus|manque|acheter|vide)\b/.test(stock))return false;
    return (" "+stock+" ").includes(" "+key+" ");
  };
  return base.filter(([name])=>!existing.has(liaText(name))&&!stockKnown(name)).map(([name,n,unit,category])=>({name,qty:unit==="kg"?Math.max(.1,Math.round(n*scale*10)/10):Math.max(1,Math.round(n*(["Hygiène","Entretien"].includes(category)?1:scale))),unit,category,selected:true}));
}
// Resolve only unambiguous follow-ups in an existing grocery conversation.
function liaShoppingFollowup(text,cfg,s){
  if(liaPreferenceText(cfg))return null;
  const q=liaText(text).replace(/\b(?:s il te plait|stp|merci)\b/g," ").replace(/\s+/g," ").trim();
  const recent=s.messages.filter(m=>m.role==="user").slice(-8).reverse();
  const previous=recent.find(m=>["shopping","recipe","mixed","inventory"].includes(liaIntent(m.text)));
  if(!previous||liaIntent(previous.text)!=="shopping")return null;
  // Do not discard restrictions in earlier or intermediate requests.
  const lastPlan=liaFamilyPlan(previous.text,cfg)||(liaSimpleGroceries(previous.text,cfg)?{...cfg}:null)||liaSemanticPlan(previous.text,cfg);
  if(!lastPlan)return null;
  const intervening=recent.slice(0,recent.indexOf(previous));
  if(intervening.some(m=>/\b(?:sans|sauf|allerg\w*|intoler\w*|vegetar\w*|vegan|halal|casher|budget|euros?|regime|diabet\w*|uniquement)\b/.test(liaText(m.text))))return null;
  const repeat=/^(?:(?:donne|montre|affiche|fais|prepare|renvoie|redonne)(?: moi)? (?:une|la|cette|ta) liste(?: de courses)?|(?:je )?(?:ne )?(?:trouve|vois) pas (?:la|ta) liste|ou est (?:la|ta) liste|la liste|une liste)$/.test(q);
  if(repeat)return lastPlan;
  if(/^pour /.test(q)){
    const plan=liaFamilyPlan("liste de courses "+q,{...cfg,days:lastPlan.days});
    if(plan)return {...plan,wholeHome:plan.wholeHome||lastPlan.wholeHome===true};
  }
  return null;
}
// Only literal, fully recognized additions may bypass inference. Even then the
// user reviews a proposal. Never apply a partial match to the shopping list.
const liaQuantityWords={un:1,une:1,deux:2,trois:3,quatre:4,cinq:5,six:6,sept:7,huit:8,neuf:9,dix:10,onze:11,douze:12};
const liaUnitNames={kilo:"kg",kilogramme:"kg",kg:"kg",gramme:"g",g:"g",litre:"L",l:"L",millilitre:"mL",ml:"mL",paquet:"paquet",boite:"boîte",bouteille:"bouteille",rouleau:"rouleau"};
const liaStaples=new Map([["pain","Boulangerie"],["beurre","Produits laitiers"],["fromage","Produits laitiers"],["cafe","Épicerie"],["eau","Boissons"]]);
function liaDirectItems(text,cfg,s){
  if(s.inventoryAwait||s.inventoryGoal||s.memoryProposal||s.proposal.length||s.favoriteProposal.length||s.external)return null;
  if(text.length>400||/[\r\n]/.test(text))return null;
  const q=norm(text).replace(/œ/g,"oe").replace(/’/g,"'").replace(/\s+/g," ").trim().replace(/[.!]+$/,"");
  const match=/^(?:(?:lia|peux[- ]tu|tu peux) )?(?:ajouter?|mets|mettre)(?:[- ]moi)? (.+)$/.exec(q);
  if(!match||liaPreferenceText(cfg))return null;
  const restricted=/\b(?:pas|sans|sauf|ni|hors|evite\w*|allerg\w*|intoler\w*|veget\w*|vegan|halal|casher|budget|euros?|regime|diabet\w*|uniquement|seulement|moins|plus|maximum|minimum|bio|recettes?|menus?|favoris?|frigo|stock|remplace\w*)\b/;
  if(restricted.test(q)||s.messages.slice(-8).some(m=>m.role==="user"&&restricted.test(liaText(m.text))))return null;
  const body=match[1].replace(/(?:,? (?:stp|s'il te plait|merci))$/,"")
    .replace(/ (?:a|sur|dans) (?:ma|la) liste(?: de courses)?$/,"")
    .replace(/^(?:a|sur|dans) (?:ma|la) liste(?: de courses)? *:? +/,"");
  const parts=body.split(/,(?!\d)| +et +|;/).map(x=>x.trim());
  if(parts.length>12)return null;
  const rows=[],seen=new Set();
  for(let part of parts){
    // A comma between digits is a decimal separator, never two purchases.
    let qty=1,unit="";
    const amount=/^(\d{1,3}(?:[.,]\d{1,2})?|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze)(?: +|(?=kg |g |ml |l ))/.exec(part);
    if(amount){
      qty=liaQuantityWords[amount[1]]??Number(amount[1].replace(",","."));
      if(!(qty>=.01&&qty<=999))return null;
      part=part.slice(amount[0].length);
      const measure=/^([a-z]+) (?:de |d')?/.exec(part);
      const key=measure?.[1].replace(/s$/,"");
      if(key&&Object.hasOwn(liaUnitNames,key)){
        unit=liaUnitNames[key];part=part.slice(measure[0].length);
      }
    }else part=part.replace(/^(?:(?:du|des|de la|le|la|les) |de l'|l')/,"");
    if(!/^[a-z][a-z' -]*$/.test(part))return null;
    const key=part.replace(/\boeufs?\b/,"œufs");
    const product=shoppingIndex.get(shoppingKey(key))||shoppingIndex.get(shoppingKey(key+"s"))||
      (key.endsWith("s")&&shoppingIndex.get(shoppingKey(key.slice(0,-1))));
    const item=product||(liaStaples.has(key)?{name:part==="cafe"?"Café":part[0].toUpperCase()+part.slice(1),category:liaStaples.get(key)}:null);
    if(!item||seen.has(item.name))return null;
    seen.add(item.name);
    rows.push({name:item.name,category:item.category,qty,unit,selected:true});
  }
  return rows;
}
function liaDirectShopping(p,s,text,cfg){
  if(!s.inventoryAwait&&/^(?:(?:affiche|montre|lis)(?: moi)?|qu y a t il sur|qu est ce qu il y a sur) ma liste(?: de courses)?$/.test(liaText(text))){
    const rows=shoppingList(p).filter(x=>!x.done);
    const summary=rows.slice(0,20).map(x=>[frenchLabel(x.name),x.qty,x.unit].filter(Boolean).join(" ")).join(", ");
    const more=rows.length>20?" et "+(rows.length-20)+" autres articles":"";
    shoppingAiLocalReply(s,text,rows.length?"Il reste à acheter : "+summary+more+".":"Tu n’as plus rien à acheter sur ta liste.",true);
    return true;
  }
  const rows=liaDirectItems(text,cfg,s);
  if(!rows)return false;
  s.proposal=rows;s.intent="shopping";s.webQuery="";s.listAdded=false;
  const summary=rows.map(x=>{
    const unit=x.unit?(" "+x.unit+(/^[aeiouyhœéè]/i.test(x.name)?" d’":" de ")):" ";
    return x.qty.toLocaleString("fr-FR")+unit+x.name.toLocaleLowerCase("fr");
  }).join(", ");
  shoppingAiLocalReply(s,text,"Je te propose d’ajouter "+summary+". Vérifie puis valide la sélection.",true);
  return true;
}
function liaFastShopping(p,s,text){
  const cfg=shoppingAiPrefs(p);
  const q=liaText(text),wholeHome=liaHouseholdScope(text);
  const plan=liaFamilyPlan(text,cfg)||liaEmptyStockFollowup(text,cfg,s)||liaShoppingFollowup(text,cfg,s)||liaSemanticPlan(text,cfg);
  if(plan){
    s.inventoryAwait=false;s.inventoryGoal="";s.favoriteProposal=[];s.webQuery="";s.intent="shopping";
    // Keep an already prepared proposal visible when the user simply asks where it is.
    const reuse=!!liaShoppingFollowup(text,cfg,s)&&!/^(?:pour )/.test(liaText(text))&&s.proposal.length;
    if(!reuse)s.proposal=liaGroceryProposal(plan,shoppingList(p),plan.wholeHome===true,true);
    const answer=s.proposal.length?"Voici une liste de courses pour "+plan.people+" personnes sur "+plan.days+" jours"+(plan.wholeHome?", avec les produits d’hygiène et d’entretien":"")+". Vérifie les quantités et ajoute les produits sélectionnés à ta liste.":"Les produits proposés sont déjà dans ta liste ou ton inventaire.";
    shoppingAiLocalReply(s,text,answer,true);return true;
  }
  // Do not bypass the model for restrictions, named custom products or quantities.
  const constrained=/\b(?:sans|sauf|allerg\w*|intoler\w*|vegetar\w*|vegan|halal|casher|budget|euros?|moins de|regime|diabet\w*|uniquement|\d+)\b/.test(q);
  const generic=liaFinishInventory(text)||!!liaSemanticPlan(text,cfg);
  if(!liaSimpleGroceries(text,cfg)&&(!generic||constrained||liaPreferenceText(cfg)||/\b(?:recettes?|menus?|repas)\b/.test(q)))return false;
  s.inventoryAwait=false;s.inventoryGoal="";s.favoriteProposal=[];s.webQuery="";
  s.proposal=liaGroceryProposal(cfg,shoppingList(p),wholeHome,liaSimpleGroceries(text,cfg));
  s.intent="shopping";
  const answer=s.proposal.length?(wholeHome?"Voici une liste standard pour le frigo, l’épicerie, l’hygiène et l’entretien.":"Voici une liste de base pour remplir ton frigo.")+" J’ai tenu compte du stock déclaré. Vérifie les quantités et sélectionne les produits à ajouter.":"Les produits de base sont déjà dans ta liste ou ton inventaire. Dis-moi si tu veux d’autres suggestions.";
  shoppingAiLocalReply(s,text,answer,true);return true;
}
function shoppingAiLocalAction(p,s,text){
  const q=norm(text).replace(/[’']/g," ").replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
  const last=shoppingAiLastAnswer(s), rows=s.proposal.filter(x=>x.selected);
  if(/^(?:affiche|montre)(?: moi)? (?:la|ta|cette|derniere) reponse$/.test(q)){
    s.showTranscript=true;shoppingAiLocalReply(s,text,last?"Voilà, je t’affiche la réponse.":"Je n’ai pas encore de réponse à afficher.",true);return true;
  }
  if(/^(?:repete|redis)(?: moi)?(?: ca| la reponse| plus lentement)?$/.test(q)&&last){
    shoppingAiLocalReply(s,text,last,true,q.includes("lentement"));return true;
  }
  if(/^(?:note|enregistre|mets)(?: moi)? (?:ca|cela|cette liste(?: la)?|cette reponse|la reponse)(?: dans (?:mes|les) notes| en note)?$/.test(q)&&(/note/.test(q)||q.startsWith("note"))){
    const value=rows.length?rows.map(x=>frenchLabel(x.name)+" · "+x.qty+" "+x.unit).join("\n"):last;
    shoppingAiLocalReply(s,text,value&&shoppingAiSaveNote(p,value)?"C’est enregistré dans tes notes.":"Je n’ai pas de réponse à enregistrer, ou la sauvegarde a échoué.",true);return true;
  }
  if(/^(?:ajoute|mets|enregistre)(?: moi)? (?:ca|cela|ces produits|ces courses|cette liste(?: la)?|les produits(?: selectionnes)?|les courses) (?:a|dans|sur) (?:ma|la|mes|les) liste(?: de courses)?$/.test(q)&&rows.length){
    const ok=shoppingAiApply(p,rows);if(ok){s.proposal=[];s.listAdded=true;}
    shoppingAiLocalReply(s,text,ok?"C’est ajouté à ta liste.":"Je n’ai pas pu ajouter les produits. Vérifie les quantités.",true);return true;
  }
  if(/^(?:ajoute|mets|enregistre)(?: moi)? (?:ca|cela|ces produits|ces courses|cette liste(?: la)?|les produits(?: selectionnes)?|les courses) (?:en|dans|comme|a) (?:tant que )?(?:(?:mes|les) )?favoris$/.test(q)&&(rows.length||s.favoriteProposal.some(x=>x.selected))){
    const picks=s.favoriteProposal.filter(x=>x.selected);const selected=picks.length?picks:rows;
    let n=0;for(const x of selected)if(favoriteShopping(x.name,x.category,p))n++;
    s.favoriteProposal=[];shoppingAiLocalReply(s,text,n?n+" produit(s) ajouté(s) aux favoris.":"Aucun nouveau favori enregistré.",true);return true;
  }
  if(/^(?:annule|annuler|stop|laisse tomber|non merci)$/.test(q)&&s.inventoryAwait){s.inventoryAwait=false;shoppingAiLocalReply(s,text,"D’accord, on laisse l’inventaire de côté.",true);return true;}
  const cfg=shoppingAiPrefs(p);
  const numberWords={un:1,une:1,deux:2,trois:3,quatre:4,cinq:5,six:6,sept:7,huit:8,neuf:9,dix:10,onze:11,douze:12,treize:13,quatorze:14,quinze:15,seize:16,vingt:20,trente:30};
  const household=/^(?:nous sommes|on est|nous sommes au nombre de|mets|regle|configure|nous serons) (\d{1,2}|[a-z]+)(?: personnes?)?(?: dans (?:le|notre) foyer)?$/.exec(q);
  const duration=/^(?:prevois|planifie|mets|regle|configure)(?: les repas)? (?:pour |sur )?(\d{1,2}|[a-z]+) jours?$/.exec(q);
  if(household||duration){const m=household||duration,value=Number(m[1])||numberWords[m[1]],key=household?"people":"days",max=household?30:14;if(value>=1&&value<=max){const before=cfg[key];cfg[key]=value;try{save();shoppingAiLocalReply(s,text,household?"D’accord, je retiens "+value+" personne(s).":"D’accord, je prévois "+value+" jour(s).",true);}catch{cfg[key]=before;shoppingAiLocalReply(s,text,"La sauvegarde a échoué.",true);}return true;}}
  if(/^(?:termine|c est tout|j ai fini|on a fini|inventaire termine)$/.test(q)&&s.inventoryAwait){s.inventoryAwait=false;shoppingAiLocalReply(s,text,"Très bien, ton inventaire est enregistré. Tu veux des idées de recettes ou une liste de courses ?",true);return true;}
  if(/^(?:remplir|remplis|renseigner|renseigne|actualiser|actualise|mettre a jour|mets a jour|completer|complete) (?:le |mon |notre )?(?:frigo|stock|inventaire)(?: du frigo)?$|^(?:je veux |je voudrais )?(?:te )?donner (?:la |ma |mes |les )?(?:liste d ingredients|ingredients|contenu du frigo)$/.test(q)){
    s.inventoryAwait=/complet/.test(q)?"append":"replace";shoppingAiLocalReply(s,text,"Dis-moi les ingrédients et les quantités. Tu peux aussi les écrire avec le clavier.",true);return true;
  }
  if(/\b(?:fais|faire|faisons|fasse|faire ensemble) le point (?:sur|du) (?:le |mon |notre )?frigo\b|^(?:inventaire|etat) (?:du|de mon) frigo$/.test(q)){
    s.inventoryAwait="replace";shoppingAiLocalReply(s,text,shoppingAiPrefs(p).stock?"Dis-moi ce qui reste actuellement dans ton frigo, pour actualiser l’inventaire.":"D’accord. Dis-moi ce qu’il reste dans ton frigo.",true);return true;
  }
  if(s.inventoryAwait&&(/^(?:il (?:me |nous )?reste|j ai|on a|dans (?:le|mon) frigo(?: il y a)?|il y a|ajoute|aussi|et)\b/.test(q)||(/\d|\b(?:un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|des|du|de la)\b/.test(q)&&!/\?|\b(?:recette|menus?|pourquoi|comment|veux|voudrais|cherche|propose|courses)\b/.test(q))||text.includes(",")&&!/\?/.test(text)||shoppingIndex.has(shoppingKey(text)))){
    const previous=cfg.stock;const next=(s.inventoryAwait==="append"?[previous,text].filter(Boolean).join("\n"):text);if(next.length>5000){shoppingAiLocalReply(s,text,"L’inventaire est plein. Tu peux le raccourcir dans les réglages.",true);return true;}cfg.stock=next;
    try{save();s.inventoryAwait="append";shoppingAiLocalReply(s,text,s.inventoryGoal==="shopping"?"C’est noté. Dis-moi si tu as autre chose, ou dis « c’est tout » pour préparer les courses.":"C’est noté. Tu peux compléter ou me dire que c’est tout.",true);}catch{cfg.stock=previous;shoppingAiLocalReply(s,text,"Je n’ai pas pu enregistrer l’inventaire.",true);}return true;
  }
  if(s.inventoryAwait&&/\b(?:recettes?|menus?|courses|manquants?|manque)\b/.test(q))s.inventoryAwait=false;
  return false;
}
// Only explicit household statements can propose durable memory changes.
function liaFamilyMemory(p,s,text){
  const q=liaText(text),cfg=shoppingAiPrefs(p);
  if(s.memoryProposal){
    const proposal=s.memoryProposal;s.memoryProposal=null;
    if(/^(?:oui|oui merci|oui retiens le|oui enregistre|enregistre|confirme|d accord|vas y)$/.test(q)){
      const previous={...cfg};Object.assign(cfg,proposal,{people:proposal.adults+proposal.children});
      try{save();}catch{for(const k of Object.keys(cfg))if(!Object.hasOwn(previous,k))delete cfg[k];Object.assign(cfg,previous);shoppingAiLocalReply(s,text,"Je n’ai pas pu enregistrer ton foyer. Réessaie dans mes réglages.",true);return true;}
      shoppingAiLocalReply(s,text,"C’est enregistré : "+cfg.adults+" adulte(s) et "+cfg.children+" enfant(s) dans ton foyer habituel.",true);return true;
    }
    if(/^(?:non|non merci|annule|ne retiens pas|ne change rien)$/.test(q)){shoppingAiLocalReply(s,text,"D’accord, je ne modifie pas ton foyer habituel.",true);return true;}
  }
  const numbers={zero:0,un:1,une:1,deux:2,trois:3,quatre:4,cinq:5,six:6,sept:7,huit:8,neuf:9,dix:10};
  const parse=v=>Object.hasOwn(numbers,v)?numbers[v]:Number(v);
  const number="(?:[0-9]|[12][0-9]|30|zero|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)";
  const match=new RegExp("^(?:(?:retiens que|memorise que) )?(?:nous sommes|on est|il y a|notre foyer compte) ("+number+") (adultes?|enfants?) et ("+number+") (adultes?|enfants?)(?: (?:a la maison|dans notre foyer|chez nous))?$").exec(q);
  if(!match||match[2].replace(/s$/,"")===match[4].replace(/s$/,""))return false;
  const first=parse(match[1]),second=parse(match[3]),adults=match[2].startsWith("adulte")?first:second,children=first+second-adults;
  if(adults+children<1||adults+children>30)return false;
  s.memoryProposal={adults,children};
  shoppingAiLocalReply(s,text,"Veux-tu que je retienne "+adults+" adulte(s) et "+children+" enfant(s) pour tes prochaines listes de courses ?",true);return true;
}
function shoppingAiSend(text,approvedWebQuery=""){
  const p=profile(),s=shoppingAiSession(p),cfg=shoppingAiPrefs(p),provider=liaProvider(cfg);
  text=String(text||"").trim().slice(0,2000);
  if(!text)return;
  s.failedRequest="";s.status="";
  if(s.pending)liaInterrupt(s);
  if(shoppingAiRequest)return;
  if(s.interruptedRequest){const prior=s.interruptedRequest;s.interruptedRequest="";if(text!==prior&&!text.startsWith(prior))text=(prior+"\nPrécision : "+text).slice(0,2000);}

  s.startedAt=performance.now();s.lastTiming=null;
  shoppingAiPauseAudio(s);
  if(!approvedWebQuery&&liaFamilyMemory(p,s,text))return;
  if(!approvedWebQuery&&liaDirectShopping(p,s,text,cfg))return;
  let intent=approvedWebQuery?"":liaIntent(text);
  if(!approvedWebQuery){
    const q=liaText(text);
    if(liaStockOffer(text)){
      s.inventoryAwait="replace";s.inventoryGoal=intent==="shopping"||/\b(?:courses|achats)\b/.test(q)?"shopping":"";
      shoppingAiLocalReply(s,text,"Dis-moi ce qu’il reste dans ton frigo. Je le retiens pour la suite.",true);return;
    }
    const last=s.messages.slice().reverse().find(m=>m.role==="assistant");
    const askedStock=last&&/\b(?:ingredients|frigo|stock|inventaire)\b/.test(liaText(last.text))&&/\?/.test(last.text);
    if(liaStockStatement(text)&&(s.inventoryAwait||askedStock)){
      if(!s.inventoryAwait)s.inventoryAwait="replace";
      if(!s.inventoryGoal&&s.intent==="shopping")s.inventoryGoal="shopping";
      if(shoppingAiLocalAction(p,s,text))return;
    }
    if(liaFinishInventory(text)&&(s.inventoryAwait||s.inventoryGoal==="shopping")){
      const goal=s.inventoryGoal;s.inventoryAwait=false;s.inventoryGoal="";
      if(goal==="shopping"||intent==="shopping")intent="shopping";
    }
    if(!intent&&liaHouseholdScope(text)&&s.intent==="shopping")intent="shopping";
    if(!intent&&(liaShoppingFollowup(text,cfg,s)||liaSemanticPlan(text,cfg)))intent="shopping";
  }
  if(!approvedWebQuery&&intent==="repair"){
    s.inventoryAwait=false;s.webQuery="";
    const last=s.messages.slice().reverse().find(m=>m.role==="user"&&liaIntent(m.text)!=="repair");
    if(last&&liaIntent(last.text)==="shopping"&&liaSimpleGroceries(last.text,cfg)){
      s.proposal=liaGroceryProposal(cfg,shoppingList(p));s.favoriteProposal=[];s.intent="shopping";
      shoppingAiLocalReply(s,text,"Désolée, tu veux une liste de courses, pas une recette. Voici les produits à vérifier.",true);return;
    }
    shoppingAiLocalReply(s,text,"Désolée, j’ai mal compris. Dis-moi ce que tu veux maintenant et je repars de ta dernière demande.",true);return;
  }
  if(!approvedWebQuery&&intent==="shopping"){
    s.inventoryAwait=false;
    if(provider==="local"&&liaFastShopping(p,s,text))return;
  }
  if(!approvedWebQuery&&shoppingAiLocalAction(p,s,text))return;
  const quickReply=!approvedWebQuery?shoppingAiQuickReply(text):"";
  if(quickReply){
    shoppingAiLocalReply(s,text,quickReply);
    return;
  }
  if(provider==="local"&&!Wallet.shoppingAiConfigured()){s.status="Installe Gemma ou Qwen pour une conversation libre, ou choisis une IA gratuite en ligne.";shoppingAiSetVoice(s,"idle","Touche le frigo pour reprendre");shoppingAiPage();return;}
  if(provider==="gemini"&&!Wallet.geminiConfigured(profile().id)){s.status="Ajoute une clé Google AI Studio dans les options avancées ou choisis « Utiliser Gemini » sans clé.";shoppingAiPage();return;}
  const items=xs=>xs.map(({name,qty,unit,done})=>({name,qty,unit,done}));
  const q=norm(text), previous=s.messages.filter(x=>x.role==="user").slice(-1).map(x=>norm(x.text)).join(" ");
  const followup=/^(?:oui|non|ok|et |avec |sans |pour |plutot|continue|change|remplace|ajoute|fais|le meme|la meme|propose|donne|suggere)/.test(q);
  const scope=q+(!intent&&followup?" "+previous:"");
  const shopping=/\b(courses?|achats?|manquants?|produits?|liste|acheter|quantites?|stock|frigo)\b/.test(scope);
  const food=shopping||/\b(menus?|repas|recettes?|cuisin\w*|manger|dejeuner|diner|semaine|jours?|petit.dejeuner|idees?|propos\w*|suggestions?)\b/.test(scope);
  const habits=cfg.history&&/\b(habitudes?|historique|anciennes? listes?|dernieres? listes?|habituel\w*)\b/.test(scope);
  const favoriteContext=/\b(favoris?|preferes?)\b/.test(scope)||habits;
  const freshObjective=!!intent&&!approvedWebQuery;
  const payload={request:text,intent:intent||"conversation",voiceMode:s.voiceMode,approvedWebQuery:String(approvedWebQuery).trim().slice(0,120),people:cfg.people,days:cfg.days,preferences:liaPreferenceText(cfg),...(liaHouseholdCounts(cfg)||{}),
    stock:(food||intent==="shopping")?cfg.stock:"",
    list:shopping?items(shoppingList(p).filter(x=>!x.done).slice(0,35)):[],
    favorites:favoriteContext?shoppingFavorites(p).slice(0,15):[],
    history:habits?shoppingHistory(p).slice(0,2).map(e=>({date:e.date,items:items(e.items.slice(0,15))})):[],
    conversation:(intent==="shopping"?s.messages.filter(x=>x.role==="user").slice(-6):freshObjective?[]:s.messages.slice(food||followup?-6:-4)).map(x=>({role:x.role,text:x.text.slice(0,350)}))};
  // Keep food preferences (including allergies) and the request intact. Drop optional context first.
  const budget=s.voiceMode?(food?2000:1100):(food?2600:1600);
  let compact=(shopping&&shoppingList(p).filter(x=>!x.done).length>35)||(habits&&shoppingHistory(p).length>2);
  while(JSON.stringify(payload).length>budget&&payload.history.length){payload.history.pop();compact=true;}
  while(JSON.stringify(payload).length>budget&&payload.favorites.length){payload.favorites.pop();compact=true;}
  while(JSON.stringify(payload).length>budget&&payload.list.length){payload.list.pop();compact=true;}
  while(JSON.stringify(payload).length>budget&&payload.conversation.length>2){payload.conversation.shift();compact=true;}
  if(JSON.stringify(payload).length>budget&&payload.stock.length>1200){payload.stock=payload.stock.slice(0,1200);compact=true;}
  if(JSON.stringify(payload).length>6000){s.status="Contexte trop volumineux. Raccourcis le stock ou les préférences dans Mon foyer et mon frigo.";shoppingAiSetVoice(s,"idle","Touche le frigo pour reprendre");shoppingAiPage();return;}
  if(compact)payload.contextPartial=true;
  if(provider==="gemini")payload.provider="gemini";
  if(liaIsExternal(provider)){
    s.externalDraft="";s.external={provider,prompt:liaExternalPrompt(payload),request:text};s.messages.push({role:"user",text});s.draft="";s.startedAt=null;s.pending=false;s.proposal=[];s.favoriteProposal=[];s.webQuery="";
    s.voiceMode=false;s.textMode=true;s.showTranscript=true;s.status="";liaSaveHistory(p,s);shoppingAiPage(true);return;
  }
  s.messages.push({role:"user",text});s.pending=true;s.partial="";s.earlySpoken=false;s.speechText=null;s.speechShown="";s.speechActive=false;s.status="Lia prépare sa réponse…";s.proposal=[];s.favoriteProposal=[];s.webQuery="";
  shoppingAiRequest={id:uid(),profile:p.id,intent,request:text,startedAt:s.startedAt,firstTextMs:null};s.intent=intent||s.intent||"";s.draft="";
  shoppingAiRequest.nativeManaged=true;s.messages.at(-1).requestId=shoppingAiRequest.id;liaSaveHistory(p,s);
  try{Wallet.shoppingAiAsk(shoppingAiRequest.id,JSON.stringify(payload),p.id);}catch(e){s.lastTiming={durationMs:liaElapsed(shoppingAiRequest.startedAt),interrupted:true};shoppingAiRequest=null;s.startedAt=null;s.pending=false;s.status="Impossible de lancer le moteur IA. Réessaie.";}
  shoppingAiPage(true);
  if(!s.pending&&s.voiceMode)shoppingAiRetry(s);
}
function shoppingAiPage(follow=false){
  const same=screen==="shopping-ai",oldScroll=same?main.scrollTop:0,wasAtBottom=same&&shoppingAiAtBottom();
  page("shopping-ai","Lia");document.getElementById("lia-composer")?.remove();
  const p=profile(),s=shoppingAiSession(p),cfg=shoppingAiPrefs(p);
  if(s.unread){s.unread=false;s.showTranscript=true;}
  shoppingAiVoiceDock(s);
  liaPinnedConversationActions(p,s);
  const intro=el("section",undefined,"lia-settings-page");
  const heading=el("div",undefined,"lia-settings-heading");
  heading.append(el("h1","Ce que Lia retient"),el("p","Facultatif. Discute normalement avec Lia : ces informations servent seulement à personnaliser les réponses."));
  const back=button("Retour à la conversation",()=>liaToggleSettings(s),"primary");back.id="lia-settings-back";
  heading.append(back);intro.append(heading);
  const section=(id,title,summary,description)=>{
    const d=el("details",undefined,"lia-memory-section");d.id=id;
    const label=el("summary"),copy=el("div");copy.append(el("b",title),el("small",summary));label.append(copy);d.append(label);
    d.open=s.settingsSection===id;
    d.addEventListener("toggle",()=>{if(d.open)s.settingsSection=id;else if(s.settingsSection===id)s.settingsSection="";});
    const body=el("div",undefined,"lia-memory-body");body.append(el("p",description,"money-hint"));d.append(body);intro.append(d);return {d,body};
  };
  const family=liaHouseholdCounts(cfg);
  const familySummary=()=>{const f=liaHouseholdCounts(cfg);return (f?f.adults+" adulte(s) · "+f.children+" enfant(s)":cfg.people+" personne(s) · composition non renseignée")+" · "+cfg.days+" jour(s)";};
  const household=section("lia-memory-household","Mon foyer",familySummary(),"Valeurs habituelles uniquement. Une demande différente ne les modifie pas.");
  const people=input(String(cfg.people),"number");people.min="1";people.max="30";
  const adults=input(family?String(family.adults):"","number");adults.min="0";adults.max="30";adults.placeholder="Non renseigné";
  const children=input(family?String(family.children):"","number");children.min="0";children.max="30";children.placeholder="Non renseigné";
  const days=input(String(cfg.days),"number");days.min="1";days.max="14";
  const familyFields=el("div",undefined,"lia-memory-counts");familyFields.append(field("Adultes",adults),field("Enfants",children));
  const counts=el("div",undefined,"lia-memory-counts");counts.append(field("Total de personnes",people),field("Durée habituelle (jours)",days));
  people.readOnly=!!family;
  const totalHint=el("small",family?"Total calculé automatiquement.":"Tu peux garder un total sans préciser la composition.","money-hint");
  const clearFamily=button("Ne pas préciser adultes / enfants",()=>{adults.value="";children.value="";people.readOnly=false;store();});
  clearFamily.hidden=!family;
  household.body.append(familyFields,counts,totalHint,clearFamily);
  const allergy=el("textarea");allergy.rows=2;allergy.maxLength=500;allergy.value=String(cfg.allergies||"");allergy.placeholder="Ex. arachides, lactose…";
  const pref=el("textarea");pref.rows=3;pref.maxLength=1500;pref.value=cfg.preferences;pref.placeholder="Ex. cuisine rapide, pas de champignons…";
  const budget=input(String(cfg.budget||""));budget.maxLength=100;budget.placeholder="Ex. 100 € par semaine";
  const preferences=section("lia-memory-preferences","Mes préférences et allergies",liaPreferenceText(cfg)?"Informations enregistrées":"Non renseignées","Les allergies sont des contraintes à respecter. Les goûts et le budget sont des préférences que tu peux adapter dans chaque conversation.");
  preferences.body.append(field("Allergies et intolérances",allergy),field("Goûts et autres préférences",pref),field("Budget habituel (facultatif)",budget));
  const stock=el("textarea");stock.rows=4;stock.maxLength=5000;stock.value=cfg.stock;stock.placeholder="Ex. 6 œufs, 500 g de poulet, 2 courgettes, riz…";
  const inventory=section("lia-memory-stock","Mon frigo et mes placards",cfg.stock.trim()?"Inventaire renseigné":"Inventaire non renseigné","Le stock déclaré peut aider à préparer des recettes ou à éviter des achats en double. Il n’est pas obligatoire et Lia ne connaît pas les produits que tu as consommés depuis.");
  const dictation=button("Dicter mon inventaire",()=>{store();s.settingsSection="lia-memory-stock";shoppingAiListen(s,"stock");});dictation.prepend(walletIcon("mic"));
  inventory.body.append(field("Produits actuellement disponibles",stock),dictation);
  const history=el("input");history.type="checkbox";history.checked=!!cfg.history;
  const habits=section("lia-memory-history","Mes habitudes",cfg.history?"Historique autorisé":"Historique désactivé","Lia consulte tes anciennes listes uniquement lorsque tu demandes de tenir compte de tes habitudes. Une ancienne liste ne représente jamais ton stock actuel.");
  const historyRow=el("label",undefined,"lia-memory-toggle");historyRow.append(el("span","Autoriser les anciennes listes"),history);habits.body.append(historyRow);
  const store=()=>{
    const next={...cfg},hasBoth=adults.value!==""&&children.value!=="",a=Number(adults.value),c=Number(children.value);
    const validFamily=hasBoth&&Number.isInteger(a)&&Number.isInteger(c)&&a>=0&&c>=0&&a+c>=1&&a+c<=30;
    if(validFamily){next.adults=a;next.children=c;next.people=a+c;}
    else if(adults.value===""&&children.value===""){delete next.adults;delete next.children;next.people=Math.max(1,Math.min(30,Math.round(Number(people.value)||Number(cfg.people)||4)));}
    // A partial/invalid edit keeps the previously saved composition; other settings can still be saved.
    next.days=Math.max(1,Math.min(14,Math.round(Number(days.value)||Number(cfg.days)||7)));
    const newStock=stock.value.slice(0,5000);if(newStock!==cfg.stock)next.stockUpdatedAt=new Date().toISOString();
    next.stock=newStock;next.allergies=allergy.value.slice(0,500);next.preferences=pref.value.slice(0,1500);next.budget=budget.value.slice(0,100);next.history=history.checked;
    state.shoppingAi[p.id]=next;
    try{save();}catch{state.shoppingAi[p.id]=cfg;notice("Impossible d’enregistrer la mémoire.");return;}
    for(const k of Object.keys(cfg))if(!Object.hasOwn(next,k))delete cfg[k];
    Object.assign(cfg,next);state.shoppingAi[p.id]=cfg;
    people.value=String(cfg.people);days.value=String(cfg.days);people.readOnly=!!liaHouseholdCounts(cfg);clearFamily.hidden=!people.readOnly;
    totalHint.textContent=hasBoth&&!validFamily?"Indique un total de 1 à 30 personnes. Ancienne composition conservée.":!hasBoth&&(adults.value!==""||children.value!=="")?"Renseigne aussi le deuxième nombre (0 si aucun).":people.readOnly?"Total calculé automatiquement.":"Tu peux garder un total sans préciser la composition.";
    household.d.querySelector("small").textContent=familySummary();
    preferences.d.querySelector("small").textContent=liaPreferenceText(cfg)?"Informations enregistrées":"Non renseignées";
    inventory.d.querySelector("small").textContent=cfg.stock.trim()?"Inventaire renseigné":"Inventaire non renseigné";
    habits.d.querySelector("small").textContent=cfg.history?"Historique autorisé":"Historique désactivé";
  };
  for(const e of [stock,people,adults,children,days,allergy,pref,budget,history])e.onchange=store;
  intro.append(el("small","Modifications enregistrées automatiquement pour ce profil.","money-hint"));
  const example=el("section",undefined,"lia-settings-example");example.append(el("b","Tu n’as rien à remplir pour discuter"),el("p","« Fais-moi une liste pour 2 personnes pour 3 jours » : Lia suit cette demande sans changer ton foyer habituel."));
  intro.append(example);
  const provider=liaProvider(cfg);
  const engine=el("section",undefined,"shopping-ai-panel");engine.id="lia-provider-panel";
  const choices=[["local","Utiliser l’IA du téléphone"],["gemini-web","Utiliser Gemini"],["chatgpt","Utiliser ChatGPT"]];
  if(provider==="gemini"||Wallet.geminiConfigured(profile().id))choices.push(["gemini","Gemini dans Lia · clé personnelle"]);
  const providerSelect=select(choices,provider);
  providerSelect.id="lia-provider";providerSelect.disabled=!!shoppingAiRequest;
  providerSelect.onchange=()=>{
    const chosen=providerSelect.value;
    if(chosen===provider)return;
    const activate=()=>{
      if(shoppingAiRequest||profile().id!==p.id||!providerSelect.isConnected)return;
      shoppingAiPauseAudio(s);s.voiceMode=false;s.textMode=true;s.status="";s.failedRequest="";s.external=null;s.externalDraft="";
      cfg.provider=chosen;save();shoppingAiPage();
    };
    if(chosen==="local"){activate();return;}
    // Keep the saved choice on dismissal, including Android Back.
    providerSelect.value=provider;
    const api=chosen==="gemini";
    const name=api?"Gemini dans Lia":chosen==="chatgpt"?"ChatGPT":"Gemini";
    const warning=api
      ?"Lia enverra tes demandes à Google avec ta clé personnelle. Vérifie le tarif et les conditions du projet Google. Des frais peuvent s’appliquer."
      :"Écris ta demande dans Lia, puis appuie sur « Copier et ouvrir » et colle le texte dans "+name+". Tu pourras ensuite importer sa réponse dans Lia.";
    statusDialog("Utiliser "+name+" ?",warning+" La demande peut inclure ton frigo, ta liste, tes préférences et tes allergies. Ne partage pas de données sensibles sans accord.",[["Utiliser "+name,activate]]);
  };
  engine.append(field("Assistant",providerSelect));
  const advanced=el("details");advanced.append(el("summary","Options avancées"));
  if(provider==="gemini"){
    advanced.open=!Wallet.geminiConfigured(profile().id);
    advanced.append(el("small",Wallet.geminiConfigured(profile().id)?"Clé enregistrée pour ce profil.":"Clé personnelle Google AI Studio nécessaire.","money-hint"),
      button("Configurer / supprimer ma clé",()=>Wallet.geminiConfigure(p.id)),button("Créer une clé dans Google AI Studio",()=>Wallet.openGeminiStudio()));
    advanced.append(el("small","Aucun basculement automatique. Google gère le quota et la facturation du projet.","money-hint"));
   }else if(liaIsExternal(provider)){
    const name=provider==="chatgpt"?"mon GPT":"mon Gem";
    engine.append(el("small","Vérifie le compte actif dans l’application ou le navigateur. Colle la demande, puis importe la réponse dans Lia. Aucune clé API nécessaire.","money-hint"));
    advanced.append(
      button((Wallet.liaHasLink(provider,p.id)?"Modifier ou retirer le lien vers ":"Ajouter le lien vers ")+name,()=>Wallet.liaEditLink(provider,p.id)));
  }
  if(provider!=="gemini"){
    advanced.append(el("small","Pour recevoir les réponses directement dans Lia avec Gemini, configure une clé Google AI Studio. Des frais sont possibles si la facturation est activée.","money-hint"),
      button("Gérer ma clé Gemini",()=>Wallet.geminiConfigure(p.id)),button("Ouvrir Google AI Studio",()=>Wallet.openGeminiStudio()));
  }
  engine.append(advanced);
  main.append(engine);
  const modelPanel=el("section",undefined,"shopping-ai-panel");modelPanel.id="shopping-model-panel";
  modelPanel.append(el("h2","Choisir une IA locale"),el("p","Gemma 4 E2B (2,59 Go), E4B (3,66 Go) ou Qwen3.5-4B INT4 (2,75 Go, expérimental). Sans compte ni clé API après téléchargement. Le modèle actuel est conservé jusqu’à validation du nouveau.","money-hint"));
  const modelButton=button("Gérer dans Profil",()=>{shoppingAiPauseAudio(s);prefs();document.getElementById("profile-ai-card")?.scrollIntoView({block:"start"});});modelButton.id="shopping-model-button";
  const modelProgress=el("p","","money-hint");modelProgress.id="shopping-model-status";modelProgress.setAttribute("aria-live","polite");
  modelPanel.append(modelButton,modelProgress);
  if(s.settingsOpen){main.append(intro);modelPanel.classList.add("lia-memory-model");}main.append(modelPanel);
  if(!s.settingsOpen&&!s.messages.length&&!s.pending){
    const welcome=el("section",undefined,"lia-welcome");
    welcome.append(el("small","Lia · ton assistante"),el("h1","Qu’est-ce qu’on prépare ?"),el("p",liaWelcome));
    if(!s.voiceMode){const chips=el("div",undefined,"lia-chips");for(const [label,request] of [["Mon frigo","Fais le point sur le frigo"],["Mes ingrédients","Donner mes ingrédients"],["Mes courses","Prépare mes courses"]])chips.append(button(label,()=>{s.textMode=true;s.showTranscript=true;shoppingAiSend(request);}));welcome.append(chips);}
    main.append(welcome);
  }
  if(!s.settingsOpen)main.append(liaConversationControls(p,s));
  if(!s.settingsOpen&&liaIsExternal(provider)&&!s.pending){
    const panel=el("section",undefined,"shopping-ai-panel");panel.id="lia-external-import";
    panel.append(el("h3","Importer une réponse · "+liaProviderLabel(provider)));
    if(s.external?.provider===provider){
      const preview=el("details");preview.append(el("summary","Vérifier la demande à partager"),el("p",s.external.prompt));
      panel.append(preview,button("Copier et ouvrir "+(Wallet.liaHasLink(provider,p.id)?(provider==="chatgpt"?"mon GPT":"mon Gem"):(provider==="chatgpt"?"ChatGPT":"Gemini")),()=>Wallet.liaExternal(provider,s.external.prompt,p.id),"primary"));
    }else panel.append(el("small","Écris une demande pour préparer le texte à partager.","money-hint"));
    const response=el("textarea");response.rows=4;response.maxLength=50000;response.placeholder="Colle ici la réponse de l’IA";response.value=s.externalDraft||"";response.oninput=()=>s.externalDraft=response.value;
    const importButton=button("Importer la réponse",()=>{
      let result;try{result=liaExternalParsed(response.value);}catch{notice("Réponse non reconnue. Copie la réponse complète et réessaie.");return;}
      s.external=null;s.externalDraft="";s.status="";s.messages.push({role:"assistant",text:result.answer});s.proposal=shoppingAiNormalize(result.items);s.favoriteProposal=shoppingAiNormalizeFavorites(result.favoriteItems);s.showTranscript=true;s.textMode=true;liaSaveHistory(p,s);shoppingAiPage(true);
    },"primary");
    panel.append(field("Réponse de l’assistant",response),importButton);main.append(panel);
  }
  if(!s.settingsOpen&&s.memoryProposal&&!s.pending){
    const prompt=el("section",undefined,"lia-settings-example");prompt.append(el("b","Mémoriser ton foyer ?"),el("p",s.memoryProposal.adults+" adulte(s) et "+s.memoryProposal.children+" enfant(s)"));
    const actions=el("div",undefined,"lia-chips");actions.append(button("Oui, retenir",()=>shoppingAiSend("oui"),"primary"),button("Non, garder mes réglages",()=>shoppingAiSend("non")));prompt.append(actions);main.append(prompt);
  }
  if(!s.settingsOpen&&s.inventoryAwait&&!s.pending){const prompt=el("section",undefined,"lia-conversation-prompt");prompt.append(el("p","Dis-moi ce qu’il reste, ou écris tes ingrédients."));const choices=el("div",undefined,"lia-chips");choices.append(button("Écrire",()=>{if(!s.textMode)liaToggleKeyboard(s);else document.getElementById("lia-message-input")?.focus();}),button("Terminer",()=>{s.inventoryAwait=false;shoppingAiPage();}));prompt.append(choices);main.append(prompt);}
  if(!s.settingsOpen&&!s.pending&&s.messages.length&&!s.textMode&&!s.showTranscript&&!s.voiceMode){main.append(button("Voir la conversation",()=>{s.showTranscript=true;shoppingAiPage(true);},"lia-text-link"));}
  if(!s.settingsOpen&&!s.pending&&shoppingAiLastAnswer(s)){
    const more=el("details",undefined,"lia-more");more.append(el("summary","Actions sur la réponse"));
    const actions=el("div",undefined,"lia-quick-actions");
    actions.append(button(s.showTranscript?"Masquer le texte":"Afficher la réponse",()=>{s.showTranscript=!s.showTranscript;shoppingAiPage(true);}),button("Mettre dans mes notes",()=>shoppingAiSend("Mets cette réponse dans mes notes")),button("Répéter",()=>{const last=shoppingAiLastAnswer(s);if(last){shoppingAiPauseAudio(s);shoppingAiSpeak(s,last);shoppingAiPage();}}));
    more.append(actions);main.append(more);
  }
  const notes=el("details");notes.append(el("summary","Mes notes ("+shoppingAiNotes(p).length+")"));
  for(const n of shoppingAiNotes(p)){const row=el("div",undefined,"lia-note");row.append(el("small",new Date(n.date).toLocaleString("fr-FR")),el("p",n.text),button("Supprimer",()=>{const all=shoppingAiNotes(p),i=all.findIndex(x=>x.id===n.id);if(i<0||!confirm("Supprimer cette note ?"))return;const old=all.splice(i,1)[0];try{save();shoppingAiPage();}catch{all.splice(i,0,old);notice("Suppression impossible.");}}));notes.append(row);}
  if(s.settingsOpen){main.append(notes,liaConversationControls(p,s),button("Retour à la conversation",()=>liaToggleSettings(s),"primary"));}
  if(!s.settingsOpen&&s.voiceMode&&!s.showTranscript&&s.messages.length){const card=el("section",undefined,"lia-voice-summary");card.append(el("p","Conversation en cours"),button("Afficher les échanges",()=>{s.showTranscript=true;shoppingAiPage(true);},"lia-text-link"));main.append(card);}
  if(!s.settingsOpen&&s.pending){
    const timer=el("small","Temps écoulé : "+liaDuration(liaElapsed(shoppingAiRequest?.startedAt)),"lia-timing lia-timing-active");
    timer.id="lia-request-timer";main.append(timer);
  }
  if(!s.settingsOpen&&!s.pending&&s.lastTiming&&(!(s.textMode||s.showTranscript)||s.lastTiming.interrupted)){
    const label=liaTimingLabel(s.lastTiming);if(label)main.append(el("small",label,"lia-timing"));
  }
  if(!s.settingsOpen&&s.pending&&s.voiceMode&&!s.showTranscript)main.append(button("Modifier la demande",()=>{liaInterrupt(s);s.textMode=true;s.showTranscript=true;shoppingAiPage(true);}));
  if(!s.settingsOpen&&(s.textMode||s.showTranscript))for(const m of s.messages.slice(-16)){
    const bubble=el("section",undefined,"shopping-ai-message "+(m.role==="user"?"shopping-ai-user":""));
    const speechCurrent=s.voiceMode&&s.speechActive&&m===s.messages.at(-1)&&m.role==="assistant"&&m.text===s.speechText;
    const messageBody=el("p",speechCurrent?(s.speechShown||"Je te réponds…"):m.text);
    if(speechCurrent)messageBody.id="lia-spoken-transcript";
    bubble.append(el("b",m.role==="user"?"Toi":"Lia"),messageBody);
    if(m.role==="assistant"&&liaTimingLabel(m))bubble.append(el("small",liaTimingLabel(m),"lia-timing"));
    if(m.role!=="user")bubble.append(button("🔊 Écouter",()=>{if(s.pending)liaInterrupt(s);shoppingAiPauseAudio(s);shoppingAiSpeak(s,m.text);shoppingAiPage();}));
    if(Array.isArray(m.sources)&&m.sources.length){
      const refs=el("div");refs.append(el("small","Sources consultées :"));
      for(const src of m.sources){if(/^https:\/\/fr\.(wikipedia|wikibooks)\.org\/\?curid=\d+$/.test(src.url))refs.append(button(src.title,()=>Wallet.openShoppingSource(src.url)));}
      bubble.append(refs);
    }
    main.append(bubble);
  }
  if(!s.settingsOpen&&s.pending&&(s.textMode||s.showTranscript)){
    const bubble=el("section",undefined,"shopping-ai-message");bubble.append(el("b","Lia"));const preview=el("p",s.partial||s.speechShown||"Je prépare ma réponse…");preview.id="shopping-ai-stream";preview.setAttribute("aria-live","off");bubble.append(preview,button("Modifier la demande",()=>{liaInterrupt(s);s.textMode=true;s.showTranscript=true;shoppingAiPage(true);}));main.append(bubble);
  }
  if(!s.settingsOpen&&s.webQuery&&!s.pending){
    const searchPanel=el("section",undefined,"shopping-ai-panel");
    searchPanel.append(el("h3","Recherche Internet proposée"),el("p","Seuls les termes ci-dessous seront envoyés aux sources publiques."));
    const query=input(s.webQuery);query.maxLength=120;
    searchPanel.append(query,button("Rechercher et compléter la réponse",()=>{const q=query.value.trim();if(q)shoppingAiSend("Complète la réponse précédente avec les sources publiques, sans modifier la liste.",q);},"primary"),button("Ignorer",()=>{s.webQuery="";shoppingAiPage();}));
    main.append(searchPanel);
  }
  if(!s.settingsOpen&&s.proposal.length){
    const panel=el("section",undefined,"shopping-ai-panel");panel.id="lia-proposed-items";panel.append(el("h2","Ta liste de courses · "+s.proposal.length+" produits"),el("p","Vérifie les quantités avant d’ajouter les articles sélectionnés.","money-hint"));
    for(const x of s.proposal){
      const row=el("div",undefined,"shopping-ai-item"), check=el("input");check.type="checkbox";check.checked=x.selected;check.onchange=()=>x.selected=check.checked;
      const name=input(frenchLabel(x.name));name.maxLength=150;name.onchange=()=>{x.name=name.value.trim().slice(0,150)||x.name;};
      const qty=input(String(x.qty),"number");qty.min="0.01";qty.max="999";qty.step="any";qty.onchange=()=>{const v=Number(qty.value);if(Number.isFinite(v)&&v>=0.01&&v<=999)x.qty=Math.round(v*100)/100;else qty.value=String(x.qty);};
      const unit=select(shoppingUnits,x.unit);unit.onchange=()=>x.unit=unit.value;
      const picture=productVisual(x.name,x.category);
      name.addEventListener("change",()=>picture.replaceWith(productVisual(x.name,x.category)));
      const head=el("div",undefined,"shopping-ai-product-head");head.append(check,picture,name,favoriteButton(x));
      const quantity=el("div",undefined,"shopping-ai-product-quantity");quantity.append(qty,unit);
      row.append(head,quantity);panel.append(row);
    }
    panel.append(button("Ajouter les produits sélectionnés",()=>{if(shoppingAiApply(p,s.proposal)){s.proposal=[];s.listAdded=true;s.status="Produits ajoutés à ta liste.";shoppingAiPage(true);}},"primary"));
    main.append(panel);
  }
  if(!s.settingsOpen&&s.favoriteProposal?.length){
    const panel=el("section",undefined,"shopping-ai-panel");panel.append(el("h2","★ Favoris proposés"));
    for(const x of s.favoriteProposal){const row=el("div",undefined,"shopping-picker-row"),check=el("input");check.type="checkbox";check.checked=x.selected;check.onchange=()=>x.selected=check.checked;const label=el("div");label.append(el("b",frenchLabel(x.name)),el("small",x.category));row.append(check,productVisual(x.name,x.category),label);panel.append(row);}
    panel.append(button("Enregistrer les favoris sélectionnés",()=>{let n=0;for(const x of s.favoriteProposal.filter(x=>x.selected))if(favoriteShopping(x.name,x.category,p))n++;s.favoriteProposal=[];s.status=n+" produit(s) ajouté(s) aux favoris.";shoppingAiPage();},"primary"));main.append(panel);
  }
  if(!s.settingsOpen&&s.status&&!s.pending){
    if(s.failedRequest){
      const error=el("section",undefined,"lia-error-panel");error.setAttribute("role","status");error.append(el("h3","La réponse n’a pas abouti"),el("p",s.status),button("Réessayer la dernière demande",()=>shoppingAiSend(s.failedRequest),"primary"),button("Reformuler",()=>{const draft=s.failedRequest;s.failedRequest="";s.draft=draft;liaToggleKeyboard(s);s.textMode=true;s.showTranscript=true;shoppingAiPage(true);}));
      main.append(error);
    }else main.append(el("p",s.status,"money-hint"));
  }
  if(!s.settingsOpen&&!s.pending&&s.listAdded){
    const open=button("Voir ma liste de courses ("+shoppingList(p).filter(x=>!x.done).length+" à acheter)",shoppingPage,"primary shopping-main");
    open.id="lia-open-shopping-list";open.prepend(walletIcon("cart"));main.append(open);
  }
  shoppingAiInput=null;
  if(!s.settingsOpen&&s.textMode){
    const composer=el("div",undefined,"lia-composer");composer.id="lia-composer";
    const compose=el("textarea");compose.id="lia-message-input";compose.rows=1;compose.maxLength=2000;compose.placeholder=s.inventoryAwait?"Écris les ingrédients…":"Écris à Lia…";compose.value=s.draft;compose.oninput=()=>s.draft=compose.value;shoppingAiInput=compose;
    const send=button("",()=>shoppingAiSend(compose.value),"primary lia-send");send.setAttribute("aria-label","Envoyer");send.append(walletIcon("send"));send.dataset.requiresShoppingAi="true";send.dataset.basicAssistant="true";
    compose.onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();shoppingAiSend(compose.value);}};
    composer.append(compose,send);main.after(composer);
  }
  refreshShoppingModelDownload();paintLiaTimer();
  if(s.proposal.length&&follow){requestAnimationFrame(()=>document.getElementById("lia-proposed-items")?.scrollIntoView({block:"start"}));}
  else if(follow||(wasAtBottom&&!s.proposal.length&&!s.favoriteProposal.length))shoppingAiFollow();
  else if(same)main.scrollTop=oldScroll;
  if(!same&&s.voiceMode&&!s.pending&&!s.speechActive)shoppingAiRetry(s,350);
}
function localAiModelLabel(){
  const model=Wallet.shoppingAiModel();
  return model==="QWEN35_4B"?"Qwen3.5-4B INT4":model?"Gemma 4 "+model:"Aucun modèle installé";
}
function refreshProfileAiModel(){
  if(screen!=="settings")return;
  const label=document.getElementById("profile-ai-model"),status=document.getElementById("profile-ai-status"),actions=document.getElementById("profile-ai-actions");
  if(!label||!status||!actions)return;
  const active=Wallet.shoppingAiDownloadActive(),installed=Wallet.shoppingAiConfigured();
  const model=localAiModelLabel(),message=Wallet.shoppingAiDownloadStatus();
  if(label.textContent!==model)label.textContent=model;
  if(status.textContent!==message)status.textContent=message;
  actions.querySelectorAll("button").forEach(b=>{
    b.hidden=b.dataset.installed==="yes"?!installed:installed;
    b.disabled=active||!!shoppingAiRequest;
  });
}
function refreshShoppingModelDownload(){
  if(screen==="home"){paintShoppingAiActivity();return;}
  if(screen==="settings"){refreshProfileAiModel();return;}
  if(screen!=="shopping-ai")return;
  const btn=document.getElementById("shopping-model-button"),status=document.getElementById("shopping-model-status"),panel=document.getElementById("shopping-model-panel");
  if(!btn||!status||!panel)return;
  const active=Wallet.shoppingAiDownloadActive(), installed=Wallet.shoppingAiConfigured();
  const selected=liaProvider();
  panel.hidden=selected!=="local"||installed&&!shoppingAiSession().settingsOpen;
  btn.textContent="Gérer dans Profil";
  btn.disabled=false;
  const message=Wallet.shoppingAiDownloadStatus();
  if(status.textContent!==message)status.textContent=message;
  document.querySelectorAll("[data-requires-shopping-ai]").forEach(b=>b.disabled=!!shoppingAiRequest||shoppingAiSession().pending||(!b.dataset.basicAssistant&&selected==="local"&&(!installed||active)));
}
setInterval(refreshShoppingModelDownload,1500);
function liaRecover(){
  let r;try{r=JSON.parse(Wallet.liaSnapshot());}catch{return;}
  if(!r.id)return;
  const p=state.profiles.find(p=>p.id===r.profile);if(!p)return;
  const s=shoppingAiSession(p);
  if(s.ignoredRequest===r.id||liaHistoryStore(p.id).ignored.includes(r.id))return;
  if(r.speaking&&r.speech&&r.voice){s.speechText=r.speech;s.speechShown="";s.speechActive=true;s.voicePhase="speaking";shoppingSpeechSession=s;}
  if(s.messages.some(m=>m.role==="assistant"&&m.requestId===r.id)||s.recoveredRequest===r.id){paintShoppingAiActivity();return;}
  if(!s.messages.some(m=>m.role==="user"&&m.requestId===r.id))s.messages.push({role:"user",text:r.request,requestId:r.id});
  if(!shoppingAiRequest){shoppingAiRequest={id:r.id,profile:p.id,intent:r.intent,request:r.request,startedAt:performance.now()-Math.max(0,Date.now()-r.started),nativeManaged:true};s.pending=true;s.voiceMode=r.voice===true;}
  if(shoppingAiRequest.id!==r.id)return;
  if(r.state==="pending"){paintShoppingAiActivity();return;}
  s.recoveredRequest=r.id;if(r.partial)s.partial=shoppingAiPartial(r.partial);
  shoppingAiEvent(r.state,r.id,r.body||"");
}
function shoppingAiEvent(type,a,b){
  if(type==="shopping-ai-voice-range"){
    const s=shoppingSpeechSession||(screen==="shopping-ai"?shoppingAiSession():null),end=Number(a);
    if(s?.speechActive&&Number.isFinite(end)){
      s.speechShown=s.speechText.slice(0,Math.max(s.speechShown.length,end));
      if(screen==="shopping-ai"&&shoppingAiSession()===s){
        const preview=document.getElementById("lia-spoken-transcript")||document.getElementById("shopping-ai-stream");
        if(preview&&s.voiceMode){const follow=shoppingAiAtBottom();preview.textContent=s.speechShown;if(follow)shoppingAiFollow();}
      }
    }return;
  }
  if(type==="shopping-ai-voice-state"){
    const s=shoppingSpeechSession||(screen==="shopping-ai"?shoppingAiSession():null);
    if(!s)return;
    if(/indisponible/i.test(a)&&s.speechActive){shoppingAiFinishSpeech(s);shoppingSpeechSession=null;if(screen==="shopping-ai"&&shoppingAiSession()===s)shoppingAiPage();else paintShoppingAiActivity();}
    if(a==="Je te réponds…"){shoppingAiSetVoice(s,"speaking",a);}else if(!s.pending&&!s.speechActive&&s.voicePhase!=="idle"&&!s.failedRequest&&shoppingAiPrefs().micMuted!==true){shoppingAiSetVoice(s,a==="Je t’écoute…"?"listening":a==="Transcription…"?"transcribing":"idle",a);}
    return;
  }
  if(type==="shopping-ai-voice-retry"){
    if(screen==="shopping-ai"){const s=shoppingAiSession();if(s.voicePhase==="idle")return;if(s.voiceMode)shoppingAiRetry(s);else shoppingAiSetVoice(s,"idle","Rien entendu. Touche le frigo ou Dicter.");}
    return;
  }
  if(type==="shopping-ai-voice-done"){
    const s=shoppingSpeechSession||(screen==="shopping-ai"?shoppingAiSession():null);shoppingSpeechSession=null;
    if(s){const wasActive=s.speechActive;shoppingAiFinishSpeech(s);s.voicePhase="idle";s.voiceStatus="";if(screen==="shopping-ai"&&shoppingAiSession()===s){if(wasActive)shoppingAiPage();if(s.voiceMode&&!s.pending&&!s.settingsOpen&&!s.textMode)shoppingAiRetry(s,250);}else paintShoppingAiActivity();}
    return;
  }
  if(type==="shopping-voice"){
    if(screen==="shopping-ai"){
      const s=shoppingAiSession();if(s.pending||s.speechActive||s.failedRequest||!["starting","listening","transcribing"].includes(s.voicePhase)||shoppingAiPrefs().micMuted===true)return;
      if(shoppingAiVoiceTarget==="stock"){const cfg=shoppingAiPrefs();cfg.stock=(cfg.stock+"\n"+a).trim().slice(0,5000);save();shoppingAiPage();if(s.voiceMode&&!s.settingsOpen)shoppingAiRetry(s);else shoppingAiSetVoice(s,"idle","");}
      else if(s.voiceMode){shoppingAiSend(String(a).trim());}else if(shoppingAiInput){shoppingAiInput.value=(shoppingAiInput.value+" "+a).trim().slice(0,2000);s.draft=shoppingAiInput.value;shoppingAiSetVoice(s,"idle","");}
    }return;
  }
  if(type==="shopping-ai-download"){if(screen==="shopping-ai"){shoppingAiSession().status="Installation du modèle : "+a+" %";shoppingAiPage();}else if(screen==="settings")refreshProfileAiModel();return;}
  if(type==="shopping-ai-config"){if(screen==="shopping-ai")shoppingAiPage();else refreshShoppingModelDownload();notice(a);return;}
  if(!shoppingAiRequest||shoppingAiRequest.id!==a)return;
  const p=state.profiles.find(p=>p.id===shoppingAiRequest.profile);
  if(type==="shopping-ai-progress"){
    if(!p)return;const s=shoppingAiSession(p),partial=shoppingAiPartial(b);if(!partial||partial===s.partial)return;s.partial=partial;
    if(!Number.isFinite(shoppingAiRequest.firstTextMs))shoppingAiRequest.firstTextMs=liaElapsed(shoppingAiRequest.startedAt);
    if(screen==="shopping-ai"&&profile().id===p.id){
      const follow=shoppingAiAtBottom(),preview=document.getElementById("shopping-ai-stream");if(preview){preview.textContent=partial;if(follow)shoppingAiFollow();}
    }
    // Playback belongs to the originating session, even when another tab is open.
    if(!shoppingAiRequest.nativeManaged&&s.voiceMode&&!s.earlySpoken&&!document.hidden&&shoppingAiRequest.intent!=="shopping"){
        const match=/"answer"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(String(b));
        if(match){let answer="";try{answer=JSON.parse(match[1]);}catch{}if(answer.trim()){s.earlySpoken=true;shoppingAiSpeak(s,answer);}}
    }
    return;
  }
  const completedRequest=shoppingAiRequest;
  shoppingAiRequest=null;
  if(!p)return;
  const s=shoppingAiSession(p);s.pending=false;s.startedAt=null;
  const timing={durationMs:liaElapsed(completedRequest.startedAt),firstTextMs:completedRequest.firstTextMs,interrupted:type!=="shopping-ai-result"};
  s.lastTiming=timing;
  if(type==="shopping-ai-result"){
    try{const data=JSON.parse(b);if(typeof data.answer!=="string")throw Error();s.messages.push({role:"assistant",text:data.answer.slice(0,20000),requestId:a,...timing,sources:Array.isArray(data.sources)?data.sources.slice(0,6):[]});s.webQuery=typeof data.webQuery==="string"?data.webQuery.trim().slice(0,120):"";s.proposal=shoppingAiNormalize(data.items);s.favoriteProposal=shoppingAiNormalizeFavorites(data.favoriteItems);s.status="";if(completedRequest.nativeManaged){try{const info=JSON.parse(Wallet.liaSnapshot());if(info.id===a&&info.speaking){s.speechText=info.speech;s.speechShown="";s.speechActive=true;s.voicePhase="speaking";shoppingSpeechSession=s;}}catch{}}else if(s.voiceMode&&!s.earlySpoken&&!document.hidden){shoppingAiSpeak(s,data.answer.slice(0,20000));}}catch{timing.interrupted=true;s.status="Réponse invalide, réessaie.";}
  }else {if(s.partial){s.messages.push({role:"assistant",text:s.partial+"\n[Réponse interrompue – liste non validée.]",requestId:a,...timing});if(!completedRequest.nativeManaged&&s.voiceMode&&!s.earlySpoken&&!document.hidden)shoppingAiSpeak(s,s.partial);}s.status=b||"La réponse IA a été interrompue.";s.failedRequest=completedRequest.request;s.voicePhase="idle";s.voiceStatus="";clearTimeout(s.voiceTimer);s.voiceTimer=null;}
  s.partial="";s.recoveredRequest=a;liaSaveHistory(p,s);
  if(screen==="shopping-ai"&&profile().id===p.id){shoppingAiPage(true);if(s.voiceMode&&!s.failedRequest&&s.voicePhase!=="speaking")shoppingAiRetry(s);}
  else {s.unread=true;paintShoppingAiActivity();}
}

function shoppingPage(){
  page("shopping","Liste de courses");
  const p=profile(), items=shoppingList(p);
  const summary=el("span");
  const strip=el("div",undefined,"shop-tools");
  const add=button("Chercher un article",()=>{shoppingSearch="";shoppingCategory="";shoppingPicker();},"shop-find");
  add.prepend(walletIcon("search"));add.setAttribute("aria-label","Choisir des articles dans le catalogue");
  const lia=button("Lia",()=>shoppingAiPage(),"shop-lia");lia.prepend(walletIcon("lia"));lia.setAttribute("aria-label","Lia, assistant IA pour les courses et les recettes");
  const fav=button("",shoppingFavoritesPage,"shop-tool");fav.append(walletIcon("star"));fav.setAttribute("aria-label","Mes produits favoris ("+shoppingFavorites(p).length+")");
  const options=el("section",undefined,"shop-options");options.id="shopping-options";options.hidden=true;
  const more=button("",()=>{options.hidden=!options.hidden;more.setAttribute("aria-expanded",String(!options.hidden));},"shop-tool");
  more.append(walletIcon("more"));more.setAttribute("aria-label","Affichage, historique et ajout manuel");more.setAttribute("aria-expanded","false");more.setAttribute("aria-controls",options.id);
  strip.append(add,lia,fav,more);
  const info=el("div",undefined,"shop-info"),profileName=el("small",p.name);
  summary.setAttribute("role","status");info.append(summary,profileName);
  main.append(strip,options,info);
  const manual=input();manual.placeholder="Ex. fromage de chèvre";manual.maxLength=150;manual.setAttribute("aria-label","Article personnalisé");
  const manualAdd=()=>{if(shoppingAdd(manual.value)){manual.value="";draw();}};
  manual.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();manualAdd();}};
  const manualRow=el("div",undefined,"shopping-manual");manualRow.append(manual,button("Ajouter",manualAdd));
  const historyActions=el("div",undefined,"shopping-history-actions");
  const latest=button("Reprendre la dernière liste",()=>{const entry=shoppingHistory(p)[0];if(restoreShopping(entry,p))shoppingPage();});
  const historyButton=button("Historique des listes",shoppingHistoryPage);
  historyActions.append(latest,historyButton);
  let layout=p.viewPrefs?.shopping?.layout;
  if(!["list","compact","linear"].includes(layout))layout="compact";
  const modes=el("div",undefined,"shopping-display-modes");modes.setAttribute("role","group");modes.setAttribute("aria-label","Mode d’affichage des courses");
  const choices=[["list","Détaillé"],["compact","Compact"],["linear","Linéaire"]];
  const modeButtons=choices.map(([value,label])=>{
    const b=button(label,()=>{if(setViewPrefs(p,"shopping",{layout:value})){layout=value;draw();}});b.dataset.shoppingLayout=value;modes.append(b);return b;
  });
  const list=el("div",undefined,"shopping-list");
  const clear=button("Retirer les articles cochés",()=>{archiveShopping(p);state.shoppingLists[p.id]=shoppingList(p).filter(x=>!x.done);save();draw();});
  const finish=button("Terminer et archiver la liste",()=>{if(finishShopping(p)){notice("Liste archivée. Tu peux la réutiliser à tout moment.");shoppingPage();}},"primary shopping-main");
  function draw(){
    const current=shoppingList(p), done=current.filter(x=>x.done).length;
    summary.textContent=(current.length-done)+" à acheter · "+done+" au panier";
    clear.hidden=!done;finish.hidden=!current.length;latest.disabled=!shoppingHistory(p).length;historyButton.textContent="Historique des listes ("+shoppingHistory(p).length+")";list.replaceChildren();
    list.dataset.layout=layout;
    modeButtons.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.shoppingLayout===layout)));
    if(!current.length){list.append(el("p","Ta liste est vide. Touche « Chercher un article » pour commencer."));return;}
    const ordered=current.slice().sort((a,b)=>Number(a.done)-Number(b.done)||a.category.localeCompare(b.category,"fr")||frenchLabel(a.name).localeCompare(frenchLabel(b.name),"fr"));
    let section="";
    for(const i of ordered){
      const displayName=frenchLabel(i.name);
      const label=i.done?"Déjà dans le panier":i.category;
      if(section!==label){section=label;list.append(el("h2",label,"shopping-heading"));}
      const row=el("div",undefined,"shopping-item");row.dataset.done=String(i.done);
      const toggle=()=>{i.done=!i.done;if(shoppingList(p).every(x=>x.done))archiveShopping(p);save();draw();};
      const check=button("",toggle,"shopping-check");check.append(el("span",i.done?"✓":"","shopping-checkbox"));
      if(layout==="list")check.append(el("small",i.done?"Acheté":"À acheter"));
      check.setAttribute("aria-label",(i.done?"Marquer à acheter : ":"Marquer acheté : ")+displayName);check.setAttribute("aria-pressed",String(i.done));
      const name=el("b",displayName);if(i.done)name.className="shopping-done";
      const top=el("div",undefined,"shopping-item-top");
      const removeItem=()=>{state.shoppingLists[p.id]=shoppingList(p).filter(x=>x.id!==i.id);save();draw();};
      const remove=button(layout==="list"?"Supprimer":"",removeItem,"shopping-remove");remove.prepend(walletIcon("trash"));remove.setAttribute("aria-label","Supprimer "+displayName);remove.title="Supprimer";
      const fav=favoriteButton(i);fav.title="Favori";
      const unitName=()=>i.unit?(shoppingUnits.find(u=>u[0]===i.unit)?.[1]||i.unit):"pièce(s)";
      function quantityControls(){
        const q=input(String(i.qty),"number");q.min="0.01";q.max="999";q.step="any";q.inputMode="decimal";q.setAttribute("aria-label","Quantité de "+displayName);
        q.onchange=()=>{if(!shoppingChange(i,Number(q.value)))q.value=String(i.qty);};
        const minus=button("−",()=>{shoppingChange(i,Math.max(0.01,Math.round((i.qty-1)*100)/100));q.value=String(i.qty);});minus.setAttribute("aria-label","Diminuer "+displayName);
        const plus=button("+",()=>{shoppingChange(i,Math.min(999,i.qty+1));q.value=String(i.qty);});plus.setAttribute("aria-label","Augmenter "+displayName);
        const unit=select(shoppingUnits.map(([v,l])=>[v,l||"pièce(s)"]),i.unit||"");unit.setAttribute("aria-label","Unité de "+displayName);unit.onchange=()=>{i.unit=unit.value;save();};
        const controls=el("div",undefined,"shopping-quantity"),qty=el("div",undefined,"shopping-qty-stepper");qty.append(minus,q,plus);
        {
          const qtyField=el("div",undefined,"shopping-qty-field");qtyField.append(el("small","Quantité"),qty);
          const unitField=el("div",undefined,"shopping-unit-field");unitField.append(el("small","Unité"),unit);controls.append(qtyField,unitField);
        }
        return controls;
      }
      top.append(check);
      if(layout!=="linear")top.append(productVisual(i.name,i.category));
      top.append(name);
      if(layout!=="list"){
        const amount=button(i.qty.toLocaleString("fr-FR")+(i.unit?" "+i.unit:""),()=>{
          document.getElementById("shopping-edit-dialog")?.remove();
          const d=el("dialog",undefined,"wallet-status-dialog shopping-edit-dialog");d.id="shopping-edit-dialog";
          const favoriteRow=el("div",undefined,"shopping-dialog-favorite");favoriteRow.append(favoriteButton(i),el("span","Favori"));
          remove.append(el("span","Supprimer le produit"));remove.onclick=()=>{removeItem();d.close();};
          d.append(el("h2",displayName),quantityControls(),favoriteRow,remove,button("Fermer",()=>d.close(),"primary"));
          // Keep the list and the edited quantity synchronized on exit.
          d.addEventListener("close",()=>{d.remove();if(list.isConnected)draw();},{once:true});
          document.body.append(d);d.showModal();
        },"shopping-linear-amount");amount.setAttribute("aria-label","Modifier la quantité et les options de "+displayName+", "+i.qty+" "+unitName());amount.append(walletIcon("chevron"));
        top.append(amount);
        if(layout==="compact")top.append(fav);
        else if(isShoppingFavorite(i.name,p)){const star=el("span","★","shopping-linear-star");star.title="Favori";top.append(star);}
      }else{
        const favWrap=el("div",undefined,"shopping-fav-wrap");favWrap.append(fav,el("small","Favori"));top.append(favWrap,remove);
      }
      row.append(top);
      if(!i.done&&layout==="list")row.append(quantityControls());
      list.append(row);
    }
  }
  options.append(el("small","Affichage de la liste","shopping-display-label"),modes,manualRow,historyActions);
  main.append(list,clear,finish);draw();
}
const shoppingPageSize=24;
let shoppingWorker=null,shoppingFallback=null,shoppingPending=null,shoppingRevision=0;
let shoppingCategories=[],refreshShoppingPicker=null;
function indexShoppingCatalog(){
  shoppingWorker?.terminate();shoppingWorker=null;shoppingFallback=null;
  const names=shoppingCatalog.map(x=>x.name),aliases=names.map(n=>originalLabels.get(n)||""),categories=shoppingCatalog.map(x=>x.category);
  shoppingCategories=[...new Set(categories)].sort((a,b)=>a.localeCompare(b,"fr"));
  const commonCount=shoppingSeed.length;
  const fallback=()=>{
    shoppingWorker?.terminate();shoppingWorker=null;
    shoppingFallback=createProductSearch(names,categories,commonCount,aliases);
    if(shoppingPending)showProductResults({...shoppingFallback(shoppingPending.query),id:shoppingPending.query.id});
  };
  if(names.length<2000||typeof Worker==="undefined"){fallback();return;}
  try{
    const worker=new Worker("shopping-search.js");
    shoppingWorker=worker;
    worker.onmessage=e=>{if(worker===shoppingWorker)showProductResults(e.data);};
    worker.onerror=()=>{if(worker===shoppingWorker)fallback();};
    worker.postMessage({names,categories,commonCount,aliases});
  }catch{fallback();}
}
function showProductResults(result){
  if(shoppingPending?.query.id!==result.id||screen!=="shopping-picker")return;
  const render=shoppingPending.render;shoppingPending=null;render(result);
}
function shoppingPicker(){
  page("shopping-picker","Catalogue");
  const search=input(shoppingSearch,"search");search.placeholder="Chercher un article";search.maxLength=150;
  search.setAttribute("aria-label","Rechercher un article");search.autocomplete="off";search.enterKeyHint="search";
  const cat=select([],shoppingCategory);cat.setAttribute("aria-label","Rayon");
  const list=el("div",undefined,"shopping-picker-list"),count=el("span");
  count.setAttribute("role","status");
  const done=button("",shoppingPage,"primary");
  const bar=el("div",undefined,"shop-catalog-bar"),filters=el("div",undefined,"shop-filters");
  const top=el("div",undefined,"shop-catalog-top");
  const updateCount=()=>{done.textContent="Ma liste ("+shoppingList().filter(x=>!x.done).length+")";};
  bar.append(search,done);filters.append(cat,count);top.append(bar,filters);updateCount();
  const manual=button("",()=>{
    const name=search.value.trim();
    if(shoppingAdd(name)){updateCount();notice(name+" ajouté.");search.value="";search.oninput();search.focus();}
  },"shopping-main");
  let offset=0,frame=0;
  function draw(){
    const query={query:shoppingSearch,category:shoppingCategory,id:++shoppingRevision,offset,limit:shoppingPageSize};
    shoppingPending={query,render};
    list.setAttribute("aria-busy","true");
    if(shoppingWorker)shoppingWorker.postMessage(query);
    else showProductResults({...shoppingFallback(query),id:query.id});
  }
  function changePage(next){offset=next;main.scrollTop=0;draw();}
  function render({ids,total}){
    const fragment=document.createDocumentFragment();
    count.textContent=total.toLocaleString("fr-FR")+" résultat"+(total>1?"s":"");
    const quantities=new Map(shoppingList().filter(x=>!x.done).map(x=>[shoppingKey(x.name),x.qty]));
    for(const id of ids){
      const item=shoppingCatalog[id],key=shoppingKey(item.name);
      const line=el("div",undefined,"shopping-picker-row"),labels=el("div");
      labels.append(el("b",item.name),el("small",item.category));
      const selectBtn=button(quantities.has(key)?"+ · "+quantities.get(key):"+",()=>{
        if(shoppingAdd(item.name,item.category)){
          const i=shoppingList().find(x=>shoppingKey(x.name)===key);
          selectBtn.textContent="+ · "+i.qty;updateCount();
        }
      },"shopping-add");
      selectBtn.setAttribute("aria-label","Ajouter "+item.name);
      line.append(productVisual(item.name,item.category),labels,favoriteButton(item),selectBtn);fragment.append(line);
    }
    if(!total)fragment.append(el("p","Aucun article trouvé. Essaie un autre mot ou change de rayon."));
    if(total>shoppingPageSize){
      const pages=el("div",undefined,"shop-pages");
      const prev=button("Précédent",()=>changePage(offset-shoppingPageSize)),next=button("Suivant",()=>changePage(offset+shoppingPageSize));
      prev.disabled=!offset;next.disabled=offset+ids.length>=total;
      pages.append(prev,el("small",(offset+1)+"–"+(offset+ids.length)),next);fragment.append(pages);
    }
    manual.hidden=!shoppingSearch.trim();
    manual.textContent="Ajouter « "+shoppingSearch.trim()+" » manuellement";
    list.replaceChildren(fragment);list.removeAttribute("aria-busy");
  }
  function schedule(){
    shoppingPending=null;offset=0;main.scrollTop=0;
    manual.hidden=true;list.setAttribute("aria-busy","true");
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;draw();});
  }
  search.oninput=()=>{shoppingSearch=search.value;schedule();};
  cat.onchange=()=>{shoppingCategory=cat.value;schedule();};
  const credits=el("details");credits.append(el("summary","Crédits des photographies"));
  credits.ontoggle=()=>{
    if(!credits.open||credits.childElementCount>1)return;
    for(const p of productVisuals.credits())credits.append(el("p",p.author+" · "+p.license+" · "+p.source+" · "+p.licenseUrl,"money-hint"));
  };
  refreshShoppingPicker=()=>{
    cat.replaceChildren(new Option("Tous les rayons",""),...shoppingCategories.map(c=>new Option(c,c)));
    cat.value=shoppingCategory;schedule();
  };
  pickerCleanup=()=>{if(frame)cancelAnimationFrame(frame);shoppingPending=null;refreshShoppingPicker=null;};
  main.append(top,list,manual,credits,el("p","Catalogue complémentaire · Open Food Facts / Open Beauty Facts / Open Products Facts / Open Pet Food Facts (ODbL).","money-hint"));
  refreshShoppingPicker();search.focus();
}
async function loadShoppingCatalog(){
  try{
    const r=await fetch("shopping-expanded.json");if(!r.ok)return;
    const rows=await r.json();if(!Array.isArray(rows))return;
    const index=new Map(frenchSeed.map(x=>[shoppingKey(x.name),x]));
    const extra=[];
    // The catalogue generator already sorts the extension. Yield between batches
    // so opening Courses during startup never waits on the entire index.
    for(let i=0;i<rows.length;i++){
      if(i&&i%3000===0)await new Promise(resolve=>setTimeout(resolve,0));
      const x=rows[i];if(typeof x?.name!=="string"||typeof x.category!=="string")continue;
      const key=shoppingKey(x.name);if(!key||index.has(key))continue;
      const item=frenchProduct(x);index.set(key,item);extra.push(item);
    }
    shoppingPending=null;shoppingCatalog=[...frenchSeed,...extra];shoppingIndex=index;
    indexShoppingCatalog();refreshShoppingPicker?.();
  }catch{}
}
indexShoppingCatalog();

const walletIconPaths={
  trash:["M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"],
  keyboard:["M3 5h18v14H3z","M6 9h1m3 0h1m3 0h1m3 0h1M6 12h1m3 0h1m3 0h1m3 0h1M7 16h10"],
  calendar:["M3 5h18v16H3z","M7 2v6m10-6v6M3 10h18M7 14h2m4 0h2m-8 4h2"],chef:["M6 17v-5a4 4 0 1 1 3-7 4 4 0 0 1 6 0 4 4 0 1 1 3 7v5z","M6 20h12"],mic:["M9 4a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z","M5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-4 0h8"],send:["m3 3 18 9-18 9 4-9-4-9z","M7 12h14"],audio:["M3 10v4m4-8v12m5-16v20m5-16v12m4-8v4"],stop:["M6 6h12v12H6z"],
  micOff:["M9 9v2a3 3 0 0 0 5 2M9 4a3 3 0 0 1 6 0v3M5 10v1a7 7 0 0 0 11 6M19 10v1a7 7 0 0 1-.7 3M12 18v4m-4 0h8M3 3l18 18"],
  home:["M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"],
  cards:["M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z","M2 10h20","M6 15h4"],
  gift:["M3 8h18v4H3z","M5 12v9h14v-9","M12 8v13","M12 8c-2-7-10-4-6-1 1 1 4 1 6 1zm0 0c2-7 10-4 6-1-1 1-4 1-6 1z"],
  cart:["M2 3h3l3 13h11l3-10H6","M9 21h.01M19 21h.01"],
  user:["M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z","M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"],
  users:["M15 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z","M3 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2","M17 3a4 4 0 0 1 0 8M22 21v-2a6 6 0 0 0-3-5"],
  note:["M4 3h16v12l-6 6H4z","M14 21v-6h6M8 8h8M8 12h5"],
  more:["M5 12h.01M12 12h.01M19 12h.01"],
  download:["M12 3v12m-5-5 5 5 5-5","M4 16v4h16v-4"],
  cloud:["M7 18H6a5 5 0 0 1 0-10 6 6 0 0 1 11-2 6 6 0 0 1 1 12h-1","M12 21V10m-4 4 4-4 4 4"],
  lia:["M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4L12 3z"],
  settings:["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z","M10 2h4l1 3 3 1 3-1 2 4-2 2v2l2 2-2 4-3-1-3 1-1 3h-4l-1-3-3-1-3 1-2-4 2-2v-2L1 9l2-4 3 1 3-1z"],
  pin:["M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z","M15 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0z"],
  history:["M3 12a9 9 0 1 1 3 7","M3 4v8h8","M12 7v5l4 2"],
  plus:["M12 5v14M5 12h14"],
  target:["M12 2v4m0 12v4M2 12h4m12 0h4","M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0z","M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0z"],
  moon:["M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11z"],
  database:["M20 5c0 2-3.6 4-8 4S4 7 4 5s3.6-4 8-4 8 2 8 4z","M4 5v14c0 2 3.6 4 8 4s8-2 8-4V5M4 12c0 2 3.6 4 8 4s8-2 8-4"],
  globe:["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z","M2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20z"],
  refresh:["M20 11a8 8 0 1 0-2.34 5.66","M20 4v7h-7"],
  swap:["M3 7h17","m15 2 5 5-5 5","M21 17H4","m9 12-5 5 5 5"],
  trash:["M3 6h18","M9 6V3h6v3","M5 6l1 14h12l1-14","M10 10v6","M14 10v6"],
  search:["M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0z","m15 15 5 5"],
  grid:["M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"],
  list:["M4 5h3v3H4zM10 6h10M4 11h3v3H4zM10 12h10M4 17h3v3H4zM10 18h10"],
  compact:["M4 5h16M4 9h16M4 13h16M4 17h16"],
  tiles:["M3 4h18v7H3zM3 14h18v7H3z"],
  flip:["M3 6h18v12H3z","M7 10h10M7 14h4","M19 3l2 3-3 2"],
  star:["m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"],
  edit:["M13 6l5 5M4 20l5-1 12-12-5-5L4 14z"],
  chevron:["m9 6 6 6-6 6"]
};
function walletIcon(name){
  const ns="http://www.w3.org/2000/svg",s=document.createElementNS(ns,"svg");
  s.setAttribute("viewBox","0 0 24 24");s.setAttribute("width","24");s.setAttribute("height","24");
  s.setAttribute("fill","none");s.setAttribute("stroke","currentColor");s.setAttribute("stroke-width","1.7");
  s.setAttribute("stroke-linecap","round");s.setAttribute("stroke-linejoin","round");s.setAttribute("aria-hidden","true");
  for(const d of walletIconPaths[name]||[]){const p=document.createElementNS(ns,"path");p.setAttribute("d",d);s.append(p);}
  return s;
}
function statusIconText(b,value,short){
  const names={ok:"À jour",available:"Disponible",error:"Erreur",pending:"Contrôle",neutral:"Non vérifié"};
  const node=b.querySelector(".wallet-status-value");
  const next=short||names[b.dataset.kind]||"Inconnu";
  if(node&&node.textContent!==next)node.textContent=next;
  if(b.getAttribute("aria-label")!==value)b.setAttribute("aria-label",value);
  b.title=value;
}
function statusDialog(title,description,actions){
  document.getElementById("wallet-status-dialog")?.remove();
  const d=el("dialog",undefined,"wallet-status-dialog");d.id="wallet-status-dialog";
  d.append(el("h2",title),el("p",description));
  for(const [name,action] of actions)d.append(button(name,()=>{d.close();action();}));
  d.append(button("Fermer",()=>d.close()));
  d.addEventListener("close",()=>d.remove(),{once:true});
  main.append(d);d.showModal();
}
function walletHeader(){
  const create=(id,name,label,action)=>{
    const b=button("",action,"wallet-status-icon");b.id=id;
    b.append(walletIcon(name),el("span",label,"wallet-status-name"),el("span","","wallet-status-value"));b.setAttribute("aria-live","polite");return b;
  };
  const version=create("version-status","download","MAJ",()=>{
    const actions=[["Vérifier maintenant",()=>requestReleaseCheck(true)]];
    if(releaseState.kind==="available")actions.unshift(["Télécharger la mise à jour",()=>Wallet.site("https://github.com/TheDwarfy01/mes-cartes-fidelite/releases/latest")]);
    statusDialog("Mises à jour",releaseState.text+statusTime(releaseState.at)+" · Installée : "+Wallet.installedVersion(),actions);
  });
  const drive=create("drive-status","cloud","Cloud",()=>{
    const p=profile(),current=driveState.key===p.id?driveState:{text:"Drive · Non vérifié",at:0};
    const configured=!!(p.link||Wallet.hasSharedFile(p.id)||Wallet.backupStatus(p.id)!=="Non configurée");
    const actions=configured?[["Vérifier / synchroniser",()=>requestDriveCheck(p,true)],["Gérer la sauvegarde",prefs]]:[["Configurer la sauvegarde",prefs]];
    statusDialog("Sauvegarde et partage",current.text+statusTime(current.at)+(driveRequests.has(p.id)?" · Vérification en cours":""),actions);
  });
  const lia=document.getElementById("lia-activity-status");
  (lia||settings).before(version,drive);
  settings.replaceChildren(walletIcon("settings"));
  paintStatus();paintShoppingAiActivity();
}
const startupViews=[["dashboard","Accueil"],["cards","Mes cartes de fidélité"],["gifts","Bons et cartes cadeaux"],["shopping","Liste de courses"],["profile","Profil et paramètres"]];
function startupView(p=profile()){
  return startupViews.some(([key])=>key===p.startupView)?p.startupView:"dashboard";
}
function openStartup(){
  requestCountry();
  const view=startupView();
  homeView="dashboard";giftMode=false;onlyFav=false;
  if(view==="shopping"){shoppingPage();checkHomeStatus();}
  else if(view==="profile"){prefs();checkHomeStatus();}
  else openWallet(view);
}
function openWallet(view){
  homeView=view;giftMode=view==="gifts";restoreViewPrefs(profile(),view);home();
}
function walletNavigation(active){
  const footer=document.querySelector("#home-actions"),nav=el("nav",undefined,"wallet-bottom-nav");
  nav.setAttribute("aria-label","Navigation principale");
  const tabs=[["dashboard","Accueil","home",()=>openWallet("dashboard")],["cards","Cartes","cards",()=>openWallet("cards")],["gifts","Bons","gift",()=>openWallet("gifts")],["shopping","Courses","cart",shoppingPage],["profile","Profil","user",prefs]];
  for(const [key,label,icon,action] of tabs){
    const b=button("",action,"wallet-nav-item");
    if(key==="cards")b.id="loyalty-tab";if(key==="gifts")b.id="gift-tab";
    if(key===active)b.setAttribute("aria-current","page");
    b.append(walletIcon(icon),el("span",label));nav.append(b);
  }
  footer.replaceChildren(nav);footer.hidden=false;
}
function dashboard(p){
  const gifts=p.cards.filter(isGift),loyalty=p.cards.filter(c=>!isGift(c));
  const hero=button("",()=>openWallet("cards"),"hero wallet-counter");
  hero.setAttribute("aria-label","Voir les "+loyalty.length+" cartes de fidélité");
  hero.append(el("small","Votre portefeuille"),el("strong",loyalty.length+" carte"+(loyalty.length===1?"":"s")),el("span",p.name),walletIcon("chevron"));
  const brandIntro=el("section",undefined,"fidelia-brand-intro");
  brandIntro.append(el("small","CARTES & COURSES"),el("p","Vos cartes, vos courses, votre quotidien."));
  main.append(brandIntro,hero);
  if(canEdit(p)){
    const add=button("",()=>{giftMode=false;query="";picker();},"primary fab wallet-add");
    add.append(walletIcon("plus"),el("span","Ajouter une carte"));add.setAttribute("aria-label","Ajouter une carte");main.append(add);
  }
  const section=el("section",undefined,"dashboard-nearby");
  const heading=el("div",undefined,"dashboard-heading");heading.append(el("h2","Mes cartes à proximité"));
  const near=button("",()=>{if(setViewPrefs(p,"dashboard",{nearby:true})){nearbyMode=true;startNearby();}},"dashboard-location");near.append(walletIcon("pin"));
  near.setAttribute("aria-label","Actualiser les magasins à proximité");heading.append(near);section.append(heading);
  const results=el("div",undefined,"dashboard-nearby-results");section.append(results);main.append(section);
  function drawNearby(){
    results.replaceChildren();near.disabled=nearbyBusy;
    if(nearbyBusy){results.append(el("p",nearbyMessage,"money-hint"));return;}
    if(!nearbyData){
      results.append(el("p",nearbyMessage||"Repère les enseignes de tes cartes autour de toi.","money-hint"));
      const b=button("À proximité · Activer la localisation",()=>{if(setViewPrefs(p,"dashboard",{nearby:true})){nearbyMode=true;startNearby();}},"dashboard-nearby-enable");results.append(b);
      results.append(el("small","Une zone approximative est utilisée ; tes cartes restent sur ton téléphone.","dashboard-privacy"));
      return;
    }
    const cards=loyalty.filter(c=>Number.isFinite(nearbyDistance(c,nearbyData.index))).sort((a,b)=>nearbyDistance(a,nearbyData.index)-nearbyDistance(b,nearbyData.index));
    if(nearbyMessage)results.append(el("p",nearbyMessage,"money-hint"));
    if(cards.length)results.append(el("p",cards.length+" carte(s) à moins de 2 km · distances à vol d’oiseau","money-hint"));
    if(!cards.length)results.append(el("p","Aucun magasin correspondant à tes cartes repéré à moins de "+nearbyRadiusText(nearbyData)+".","money-hint"));
    else{
      const grid=el("div",undefined,"dashboard-stores");
      for(const c of cards.slice(0,4)){
        const b=button("",()=>detail(c.id),"dashboard-store");
        b.append(logo(cardVisual(c,p)),el("b",c.name),el("small",distanceText(nearbyDistance(c,nearbyData.index),nearbyData.accuracy)));grid.append(b);
      }
      results.append(grid,button("Voir toutes mes cartes",()=>openWallet("cards"),"dashboard-link"));
    }
    results.append(nearbyAttribution());
  }
  redrawNearby=()=>{if(screen==="home"&&homeView==="dashboard")drawNearby();};
  drawNearby();maybeRefreshNearby();
  const tiles=el("div",undefined,"dashboard-tiles");
  const tile=(name,caption,icon,fn,cls)=>{
    const b=button("",fn,"dashboard-tile "+cls);
    b.append(walletIcon(icon),el("b",name),el("small",caption));return b;
  };
  const pending=shoppingList(p).filter(x=>!x.done).length;
  tiles.append(tile("Bons et cadeaux",gifts.filter(usable).length+" disponible(s)","gift",()=>openWallet("gifts"),"tile-gifts"),
    tile("Liste de courses",pending+" article(s) à acheter","cart",shoppingPage,"tile-shopping"));
  tiles.lastElementChild.id="shopping-entry";main.append(tiles);
  const recent=button("",shoppingHistoryPage,"dashboard-history");
  const last=shoppingHistory(p)[0];
  const label=el("span");label.append(el("b","Dernière liste de courses"),el("small",last?last.items.length+" article(s) · "+shoppingHistoryDate(last):"Retrouver les anciennes listes"));
  recent.append(walletIcon("history"),label,walletIcon("chevron"));main.append(recent);
}


function giftStatusText(c){
  const kind=isVoucher(c)?"Bon d’achat":"Carte cadeau";
  if(c.used)return kind+" · Utilisé";
  if(c.expiry&&c.expiry<todayLocal())return kind+" · Expiré";
  if(c.validFrom&&c.validFrom>todayLocal())return kind+" · Dès le "+c.validFrom.split("-").reverse().join("/");
  if(c.expiry)return kind+" · Jusqu’au "+c.expiry.split("-").reverse().join("/");
  return kind;
}
function loyaltyFlipTile(c,p,holder,distance,initiallyFlipped,toggle){
  const root=el("article",undefined,"loyalty-flip-tile");
  let start=null, suppressClickUntil=0, holdTimer=null;
  const cancelHold=()=>{clearTimeout(holdTimer);holdTimer=null;};
  const openDetails=()=>{cancelHold();start=null;suppressClickUntil=Date.now()+1000;detail(c.id);};
  const trigger=button("",event=>{
    if(event?.detail>0&&Date.now()<suppressClickUntil)return;
    toggle();
  },"loyalty-flip-trigger");
  trigger.addEventListener("pointerdown",event=>{
    if(!event.isPrimary||event.button!==0)return;
    suppressClickUntil=0;
    start={id:event.pointerId,x:event.clientX,y:event.clientY};
    cancelHold();holdTimer=setTimeout(()=>{if(start&&trigger.isConnected)openDetails();},550);
  });
  trigger.addEventListener("pointermove",event=>{if(start?.id===event.pointerId&&Math.hypot(event.clientX-start.x,event.clientY-start.y)>12)cancelHold();});
  trigger.addEventListener("contextmenu",event=>{event.preventDefault();if(trigger.isConnected)openDetails();});
  trigger.addEventListener("pointerup",event=>{
    if(!start||start.id!==event.pointerId)return;
    cancelHold();
    const dx=event.clientX-start.x,dy=event.clientY-start.y;
    start=null;
    if(Math.max(Math.abs(dx),Math.abs(dy))>=18)suppressClickUntil=Date.now()+650;
    if(Math.abs(dx)>=45&&Math.abs(dx)>Math.abs(dy)*1.5)toggle();
  });
  trigger.addEventListener("pointercancel",event=>{
    if(start?.id===event.pointerId){cancelHold();start=null;suppressClickUntil=Date.now()+650;}
  });
  trigger.addEventListener("pointerleave",event=>{
    if(start?.id===event.pointerId&&event.pointerType==="mouse"){cancelHold();start=null;}
  });
  trigger.addEventListener("dragstart",event=>event.preventDefault());
  const inner=el("span",undefined,"loyalty-flip-inner");
  const front=el("span",undefined,"loyalty-flip-face loyalty-flip-front");
  const back=el("span",undefined,"loyalty-flip-face loyalty-flip-back");
  const visual=el("span",undefined,"loyalty-flip-visual");
  const graphic=logo(cardVisual(c,p)),brandName=el("b",c.name,"loyalty-flip-brand-name");
  if(graphic.tagName==="IMG"){
    const ratio=()=>{visual.classList.toggle("square-logo",graphic.naturalWidth/Math.max(1,graphic.naturalHeight)<1.65);};
    graphic.addEventListener("load",ratio);if(graphic.complete)ratio();
  }
  visual.append(graphic,brandName);
  if(c.fav)visual.append(el("span","★","loyalty-banner-star"));
  const footer=el("span",undefined,"loyalty-flip-meta");
  const scope=el("span",undefined,"loyalty-flip-scope");
  const scopeType=c.cardScope==="family"?"Familiale":c.cardScope==="personal"?"Personnelle":"Non précisé";
  const owner=el("span",undefined,"loyalty-flip-owner");
  if(isGift(c)){
    scope.append(walletIcon("gift"),el("small",isVoucher(c)?"Bon d’achat":"Carte cadeau"));
    owner.append(el("small",isVoucher(c)?"Réduction / valeur":"Solde restant","loyalty-meta-label"),el("b",giftLabel(c),"loyalty-gift-value"));
    if(holder)owner.append(el("small",holder,"loyalty-meta-label"));
  }else{
    scope.append(walletIcon(c.cardScope==="family"?"users":c.cardScope==="personal"?"user":"cards"),el("small",scopeType));
    owner.append(el("small","Titulaire","loyalty-meta-label"),el("b",holder||"Non renseigné"));
  }
  const notes=el("span",undefined,"loyalty-flip-notes");notes.append(walletIcon("note"),el("small",c.note||"—"));
  if(c.note)notes.title=c.note;
  footer.append(scope,owner,notes);
  front.append(visual,footer);
  if(isGift(c))front.append(el("small",giftStatusText(c),"loyalty-flip-distance loyalty-gift-status"));
  if(Number.isFinite(distance))front.append(el("small",distanceText(distance,nearbyData.accuracy)+" à vol d’oiseau","loyalty-flip-distance"));
  if(c.value&&["QR_CODE","DATA_MATRIX","AZTEC"].includes(c.format))trigger.classList.add("loyalty-square-code");
  const codeBox=el("span",undefined,"loyalty-flip-code");
  const number=el("small",c.value||"","loyalty-flip-number");
  back.append(el("b",c.name),codeBox,number);
  inner.append(front,back);trigger.append(inner);root.append(trigger);
  const more=button("",()=>detail(c.id),"loyalty-flip-details");
  more.append(walletIcon("more"));more.setAttribute("aria-label","Ouvrir la fiche de "+c.name);more.title="Fiche et modification (ou appui long)";root.append(more);
  let generated=false;
  function setFlipped(on){
    if(on&&!generated){
      generated=true;
      const image=c.value?Wallet.barcode(c.value,c.format):"";
      if(image){const img=el("img");img.src=image;img.alt=(isGift(c)?"Code de l’avantage ":"Code de fidélité ")+c.name;codeBox.append(img);}
      else if(isGift(c)&&!c.value){const info=el("span",undefined,"loyalty-gift-no-code");info.append(el("b",giftLabel(c)),el("small",giftStatusText(c)),el("small","Aucun code enregistré"));codeBox.append(info);}
      else{codeBox.append(el("span","Code indisponible — ouvre la fiche."));}
    }
    trigger.classList.toggle("is-flipped",on);
    trigger.setAttribute("aria-pressed",String(on));
    trigger.setAttribute("aria-label",(on?"Masquer":"Afficher")+" le code de "+c.name);
    front.setAttribute("aria-hidden",String(on));back.setAttribute("aria-hidden",String(!on));
  }
  setFlipped(initiallyFlipped);
  return {root,setFlipped};
}

function loyaltyCardsPage(p){
  const gifts=homeView==="gifts",view=gifts?"gifts":"cards";
  const matching=p.cards.filter(c=>isGift(c)===gifts);
  const toolbar=el("div",undefined,"loyalty-toolbar");
  const heading=el("div",undefined,"loyalty-heading");
  heading.append(el("h1",gifts?"Bons et cartes cadeaux":"Mes cartes de fidélité"),el("small",matching.length+(gifts?" avantage(s)":" carte(s)"),"money-hint"));
  toolbar.append(heading);
  const iconButton=(name,label,fn)=>{
    const b=button("",fn,"loyalty-icon");b.append(walletIcon(name));b.title=label;b.setAttribute("aria-label",label);return b;
  };
  if(canEdit(p))toolbar.append(iconButton("plus",gifts?"Ajouter un avantage":"Ajouter une carte",()=>{query="";if(gifts)giftType();else picker();}));
  const near=iconButton("pin",gifts?"Avantages à proximité":"Cartes à proximité",()=>{
    if(nearbyMode&&nearbyBusy){if(setViewPrefs(p,view,{nearby:false})){nearbyMode=false;draw();}return;}
    if(nearbyMode&&nearbyData){if(setViewPrefs(p,view,{nearby:false})){nearbyMode=false;draw();}return;}
    if(setViewPrefs(p,view,{nearby:true})){nearbyMode=true;startNearby();draw();}
  });
  const search=input("","search");search.placeholder=gifts?"Rechercher un bon, un cadeau ou une note":"Rechercher une carte, un titulaire ou une note";search.setAttribute("aria-label",gifts?"Rechercher un avantage":"Rechercher une carte");search.hidden=true;search.className="loyalty-search";
  const searchToggle=iconButton("search","Rechercher",()=>{search.hidden=!search.hidden;searchToggle.setAttribute("aria-expanded",String(!search.hidden));if(!search.hidden)search.focus();else{search.value="";draw();}});
  searchToggle.setAttribute("aria-expanded","false");
  const layoutMenu=el("section",undefined,"loyalty-layout-menu");layoutMenu.hidden=true;
  const layoutToggle=iconButton("grid","Modifier l’affichage",()=>{layoutMenu.hidden=!layoutMenu.hidden;layoutToggle.setAttribute("aria-expanded",String(!layoutMenu.hidden));});
  layoutToggle.setAttribute("aria-expanded","false");
  toolbar.append(near,searchToggle,layoutToggle);
  const layouts=[["grid","Grille"],["tiles","Grosses tuiles"],["flip","Cartes interactives XXL"],["list","Liste détaillée"],["compact","Liste fine"]];
  const layoutButtons=layouts.map(([key,label])=>{
    const b=button("",()=>{if(setViewPrefs(p,view,{layout:key})){layoutMenu.hidden=true;layoutToggle.setAttribute("aria-expanded","false");draw();}},"loyalty-layout-choice");
    b.append(walletIcon(key),el("span",label));layoutMenu.append(b);return [key,b];
  });
  const favorite=button("",()=>{if(setViewPrefs(p,view,{favorites:!onlyFav})){onlyFav=!onlyFav;draw();}},"loyalty-layout-choice loyalty-favorite-choice");
  favorite.append(walletIcon("star"),el("span","Favoris uniquement"));layoutMenu.append(favorite);
  const nearInfo=el("div",undefined,"loyalty-near-status");nearInfo.hidden=true;
  const nearText=el("span");nearText.setAttribute("aria-live","polite");
  const refresh=iconButton("refresh","Actualiser la position",startNearby);
  const credit=nearbyAttribution();nearInfo.append(nearText,refresh,credit);
  const list=el("div",undefined,"loyalty-list");
  let flippedId=null;
  const flipTiles=new Map();
  function draw(){
    const layout=viewPrefs(p,view).layout;
    list.className="loyalty-list layout-"+layout;
    layoutToggle.replaceChildren(walletIcon(layout));
    for(const [key,b] of layoutButtons)b.setAttribute("aria-pressed",String(key===layout));
    favorite.setAttribute("aria-pressed",String(onlyFav));
    near.setAttribute("aria-pressed",String(nearbyMode));
    nearInfo.hidden=!nearbyMode;
    refresh.disabled=nearbyBusy;
    credit.hidden=!nearbyData;
    list.replaceChildren();flipTiles.clear();
    if(layout!=="flip")flippedId=null;
    const available=nearbyMode&&!!nearbyData;
    const distance=c=>available?nearbyDistance(c,nearbyData.index):Infinity;
    const holder=c=>[c.holderFirstName,c.holderLastName].filter(Boolean).join(" ");
    let cards=matching.filter(c=>(!onlyFav||c.fav)&&norm([c.name,holder(c),c.note||"",gifts?giftLabel(c):"",gifts?(isVoucher(c)?"Bon d’achat":"Carte cadeau"):""].join(" ")).includes(norm(search.value)));
    const nearbyCount=available?cards.filter(c=>Number.isFinite(distance(c))).length:0;
    if(available&&nearbyCount)cards=cards.filter(c=>Number.isFinite(distance(c)));
    if(nearbyMode)nearText.textContent=nearbyBusy?nearbyMessage:nearbyMessage||(available?(nearbyCount?nearbyCount+(gifts?" avantage(s)":" carte(s)")+" dans un rayon de 2 km":"Aucune enseigne associée dans les 2 km · toutes les cartes restent visibles")+(nearbyData.accuracy>=500?" · position approximative":""):"Recherche indisponible · toutes les cartes restent visibles");
    cards.sort((a,b)=>(distance(a)===distance(b)?0:distance(a)<distance(b)?-1:1)||Number(b.fav)-Number(a.fav)||a.name.localeCompare(b.name,"fr"));
    if(flippedId&&!cards.some(c=>c.id===flippedId))flippedId=null;
    for(const c of cards){
      if(layout==="flip"){
        const tile=loyaltyFlipTile(c,p,holder(c),distance(c),flippedId===c.id,()=>{
          const next=flippedId===c.id?null:c.id;
          if(flippedId&&flippedId!==next)flipTiles.get(flippedId)?.setFlipped(false);
          flippedId=next;
          if(next)flipTiles.get(next)?.setFlipped(true);
        });
        flipTiles.set(c.id,tile);list.append(tile.root);
        if(Number.isFinite(distance(c))){const route=nearbyRoute(c,nearbyData.index);if(route)tile.root.append(route);}
        continue;
      }
      const item=button("",()=>detail(c.id),"loyalty-item");
      const label=el("span",undefined,"loyalty-label");label.append(el("b",c.name));
      if(gifts){item.classList.add("loyalty-gift-item");label.append(el("small",giftStatusText(c),"loyalty-gift-status"));item.append(el("span",giftLabel(c),"loyalty-gift-value"));}
      if(holder(c))label.append(el("small",holder(c),"loyalty-holder"));
      const d=distance(c);
      if(Number.isFinite(d))label.append(el("small",distanceText(d,nearbyData.accuracy)+" à vol d’oiseau","nearby-distance"));
      item.prepend(logo(cardVisual(c,p)),label);
      if(c.note)item.append(el("small",c.note,"loyalty-note-preview"));
      if(c.fav)item.append(el("span","★","loyalty-star"));
      item.append(walletIcon("chevron"));
      if(Number.isFinite(d)){
        const wrapper=el("div",undefined,"loyalty-near-item");wrapper.append(item);
        const route=nearbyRoute(c,nearbyData.index);if(route)wrapper.append(route);
        list.append(wrapper);
      }else list.append(item);
    }
    if(!cards.length)list.append(el("p",search.value||onlyFav?(gifts?"Aucun avantage pour cette recherche.":"Aucune carte pour cette recherche."):(gifts?"Appuie sur + pour ajouter un bon d’achat ou une carte cadeau.":"Appuie sur + pour enregistrer ta première carte."),"loyalty-empty"));
  }
  search.oninput=draw;
  redrawNearby=()=>{if(screen==="home"&&homeView===view)draw();};
  main.append(toolbar);
  if(gifts){const total=matching.filter(usable).reduce((sum,c)=>sum+(isVoucher(c)?(c.unit==="eur"?c.amount:0):c.balanceCents),0);const summary=el("div",undefined,"loyalty-gift-summary");summary.append(el("b",money(total)),el("small","disponibles · hors réductions en %"));main.append(summary);}
  main.append(search,layoutMenu,nearInfo,list);draw();maybeRefreshNearby();
}

function home(refresh=true) {
  page("home", "Fidélia");
  const p=profile();
  restoreViewPrefs(p,homeView);
  walletHeader();
  walletNavigation(homeView);
  if(refresh)checkHomeStatus();
  if(homeView==="dashboard"){dashboard(p);return;}
  giftMode=homeView==="gifts";
  loyaltyCardsPage(p);
}
let giftKind="gift";
function giftType(){
  page("gift-type","Ajouter un avantage");
  main.append(el("h1","Que veux-tu ajouter ?"),
    button("Carte cadeau · solde en euros",()=>{giftKind="gift";picker()},"row"),
    button("Bon d’achat / réduction · € ou %",()=>{giftKind="voucher";picker()},"row"));
}
function newGift(){
  return !giftMode?{}:giftKind==="voucher"?{kind:"voucher",unit:"eur",amount:0,validFrom:"",expiry:"",used:false}:{kind:"gift",initialCents:0,balanceCents:0,expiry:""};
}
// One continuous alphabetical list; render only the visible rows and a small buffer.
let pickerCleanup=null;
const pickerLetters=["#","ABCDEFGHIJKLMNOPQRSTUVWXYZ"].flatMap(x=>Array.from(x));
const pickerCollator=new Intl.Collator("fr",{sensitivity:"base",numeric:true});
function pickerLetter(name){
  const first=norm(String(name||"").trim()).charAt(0).toUpperCase();
  return /^[A-Z]$/.test(first)?first:"#";
}
function picker() {
  page("picker", giftMode?"Ajouter une carte cadeau":"Ajouter une carte");
  const controls=el("section",undefined,"brand-picker-controls");
  const heading=el("h1","Choisir une enseigne");
  const search=input(query,"search");search.placeholder="Nom de l’enseigne";search.setAttribute("aria-label","Rechercher une enseigne");
  const filters=el("details",undefined,"brand-picker-filters");
  filters.append(el("summary","Filtrer les enseignes"));
  const places=select([["all","Toutes les enseignes"],...countryChoices],effectiveCountry());
  places.id="picker-country";
  let zoneOverridden=false;
  const categories=[...new Set(brands.map(b=>b.category).filter(Boolean))].sort((a,b)=>pickerCollator.compare(a,b));
  const category=select([["","Toutes les catégories"],...categories.map(c=>[c,c])],"");
  filters.append(field("Zone",places),field("Catégorie",category));
  const custom=button("＋ Autre enseigne",()=>edit({...newGift(),brand:"",name:query.trim(),value:"",format:"CODE_128",note:"",fav:false}),"brand-picker-custom");
  const count=el("p",undefined,"brand-picker-count");
  count.setAttribute("aria-live","polite");
  const meta=el("div",undefined,"brand-picker-meta");meta.append(count,filters);
  controls.append(heading,search,custom,meta);
  const viewport=el("div",undefined,"brand-picker-scroll");viewport.tabIndex=0;
  viewport.setAttribute("role","region");viewport.setAttribute("aria-label","Liste des enseignes");
  const track=el("div",undefined,"brand-picker-track");
  const visible=el("div",undefined,"brand-picker-visible");track.append(visible);viewport.append(track);
  const alphabet=el("nav",undefined,"brand-picker-alphabet");alphabet.setAttribute("aria-label","Accès alphabétique");
  const letterButtons=new Map(), anchors=new Map();
  let entries=[],rowHeight=76,lastStart=-1,lastEnd=-1,frame=0,activeLetter="",searchTimer=0;
  function setActive(letter){
    if(activeLetter===letter)return;
    activeLetter=letter;
    for(const [key,btn] of letterButtons){
      if(key===letter)btn.setAttribute("aria-current","true");else btn.removeAttribute("aria-current");
    }
  }
  function render(){
    frame=0;
    if(screen!=="picker"||!viewport.isConnected)return;
    // Android WebView can round offsets to physical pixels; allow sub-row tolerance.
    const top=Math.max(0,Math.min(entries.length-1,Math.floor((viewport.scrollTop+1)/rowHeight)));
    const first=Math.max(0,top-5),last=Math.min(entries.length,top+Math.ceil(Math.max(viewport.clientHeight,76)/rowHeight)+6);
    setActive(entries[Math.min(top,entries.length-1)]?.letter||"");
    if(first===lastStart&&last===lastEnd)return;
    lastStart=first;lastEnd=last;
    visible.style.transform="translateY("+(first*rowHeight)+"px)";
    const fragment=document.createDocumentFragment();
    for(let i=first;i<last;i++){
      const entry=entries[i],b=entry.brand;
      const item=el("div",undefined,"brand-picker-slot");
      if(entry.heading){
        const label=el("h2",entry.letter==="\u0023"?"Chiffres et autres":entry.letter,"brand-picker-letter-heading");item.classList.add("brand-picker-group");item.append(label);
      }else{
        const btn=row(b.name,b,()=>edit({...newGift(),brand:b.id,name:b.name,value:"",format:"CODE_128",note:"",fav:false}));
        btn.dataset.brandId=b.id;btn.setAttribute("aria-label",b.name);btn.title=b.name;item.append(btn);
      }
      fragment.append(item);
    }
    visible.replaceChildren(fragment);
  }
  function scheduleRender(){if(!frame)frame=requestAnimationFrame(render);}
  function jump(letter){
    const index=anchors.get(letter);
    if(index===undefined)return;
    // Recalculate after layout changes before jumping, including the final group.
    sizeTrack();
    viewport.scrollTo({top:index*rowHeight+0.5,behavior:"instant"});
    lastStart=-1;lastEnd=-1;
    render();
    scheduleRender();
  }
  for(const letter of pickerLetters){
    const btn=button(letter,()=>jump(letter),"brand-picker-letter");
    btn.setAttribute("aria-label",letter==="#"?"Chiffres et autres":"Aller à "+letter);
    btn.dataset.letter=letter;letterButtons.set(letter,btn);alphabet.append(btn);
  }
  const empty=el("p","Aucune enseigne trouvée. Tu peux ajouter une carte personnalisée.","brand-picker-empty");empty.hidden=true;
  viewport.append(empty);
  main.append(controls,viewport,alphabet);
  function sizeTrack(){
    track.style.height=entries.length?(entries.length*rowHeight+Math.max(0,viewport.clientHeight-rowHeight))+"px":"0px";
  }
  function draw(){
    const hits=pickerBrandMatches(query,places.value,category.value);
    hits.sort((a,b)=>pickerLetters.indexOf(pickerLetter(a.name))-pickerLetters.indexOf(pickerLetter(b.name))||pickerCollator.compare(a.name,b.name)||Number(!!b.fr)-Number(!!a.fr)||String(a.id).localeCompare(String(b.id)));
    entries=[];anchors.clear();let previous=null;
    for(const b of hits){
      const letter=pickerLetter(b.name);
      if(letter!==previous){anchors.set(letter,entries.length);entries.push({letter,heading:true});previous=letter;}
      entries.push({brand:b,letter});
    }
    count.textContent=hits.length.toLocaleString("fr-FR")+" enseignes";
    const zone=places.value==="all"?"Monde":countryName(places.value);
    count.title=zone;filters.querySelector("summary").textContent="Filtres · "+zone;
    for(const [letter,btn] of letterButtons)btn.disabled=!anchors.has(letter);
    empty.hidden=hits.length!==0;track.hidden=hits.length===0;
    // Leave room to anchor even the last letter at the top of the viewport.
    sizeTrack();
    viewport.scrollTop=0;lastStart=-1;lastEnd=-1;activeLetter=null;render();
  }
  search.oninput=()=>{query=search.value;clearTimeout(searchTimer);searchTimer=setTimeout(draw,160);};
  places.onchange=()=>{zoneOverridden=true;draw();};category.onchange=draw;
  pickerCountryRefresh=()=>{if(!zoneOverridden){places.value=effectiveCountry();draw();}};
  viewport.addEventListener("scroll",scheduleRender,{passive:true});
  const resize=new ResizeObserver(()=>{if(!viewport.isConnected)return;sizeTrack();scheduleRender();});
  resize.observe(viewport);
  pickerCleanup=()=>{resize.disconnect();clearTimeout(searchTimer);if(frame)cancelAnimationFrame(frame);pickerCountryRefresh=null;};
  draw();requestCountry();
}
function edit(c,inline=null) {
  if(!canEdit(profile()))return home();
  draft = { ...c };
  const gift=isGift(c),voucher=isVoucher(c);
  if(!inline)page("edit",voucher?(c.id?"Modifier le bon d’achat":"Nouveau bon d’achat"):gift?(c.id?"Modifier la carte cadeau":"Nouvelle carte cadeau"):c.id?"Modifier la carte":"Nouvelle carte");
  const target=inline||main;if(inline)target.replaceChildren();
  const name = input(c.name),
    v = input(c.value),
    f = select(
      formats.map((x) => [x, x.replaceAll("_", " ")]),
      c.format,
    ),
    n = el("textarea");
  const initial=input(c.giftForm?.initial ?? (!voucher&&gift&&(c.id||c.initialCents)?(c.initialCents/100).toFixed(2):""));
  const balance=input(c.giftForm?.balance ?? (!voucher&&gift&&(c.id||c.initialCents||c.balanceCents)?(c.balanceCents/100).toFixed(2):""));
  const expiry=input(c.giftForm?.expiry ?? c.expiry ?? "", "date");
  const unit=select([["eur","Montant en euros (€)"],["percent","Réduction (%)"]],c.giftForm?.unit||c.unit||"eur");
  const amount=input(c.giftForm?.amount??(voucher&&c.amount?(c.amount/100).toFixed(2):""));
  amount.inputMode="decimal";amount.placeholder="Ex. 10 ou 30";
  const validFrom=input(c.giftForm?.validFrom??c.validFrom??"","date");
  initial.inputMode=balance.inputMode="decimal";
  initial.placeholder="Ex. 50,00";balance.placeholder="Montant initial si vide";
  const holderFirstName=input(c.holderFirstName||""),holderLastName=input(c.holderLastName||"");
  holderFirstName.maxLength=holderLastName.maxLength=100;
  const cardScope=select([["","Non précisé"],["personal","Personnelle"],["family","Familiale"]],["personal","family"].includes(c.cardScope)?c.cardScope:"");
  n.rows = 3;
  n.value = c.note||"";
  n.maxLength = 10000;
  name.maxLength = 150;
  v.maxLength = 4096;
  function sync() {
    Object.assign(draft, {
      name: name.value,
      value: v.value,
      format: f.value,
      note: n.value,
      holderFirstName:holderFirstName.value.trim(),holderLastName:holderLastName.value.trim(),cardScope:cardScope.value,
    });
    if(gift)draft.giftForm={initial:initial.value,balance:balance.value,expiry:expiry.value,unit:unit.value,amount:amount.value,validFrom:validFrom.value};
  }
  for (const i of [name,v,f,n,holderFirstName,holderLastName,cardScope,initial,balance,expiry,unit,amount,validFrom]) i.oninput=sync;
  target.append(
    ...(inline?[]:[el("h1", c.name || "Carte personnalisée")]),
    field("Enseigne", name),
    ...(voucher?[field("Type d’avantage",unit),field("Valeur (€ ou % selon le type)",amount),field("Utilisable à partir du (facultatif)",validFrom),field("À utiliser avant le / inclus (facultatif)",expiry)]:gift?[field("Montant initial (€)",initial),field("Solde restant (€)",balance),field("Date de validité (facultative)",expiry),el("p","Solde renseigné manuellement, sans connexion au magasin.","money-hint")]:[]),
    button("Scanner le code", () => {
      sync();
      Wallet.scanCode();
    }),
    field(gift?"Numéro ou code (facultatif)":"Numéro ou contenu du code", v),
    field("Format du code", f),
    ...(!gift?[field("Utilisation de la carte",cardScope)]:[]),
    field("Prénom du titulaire (facultatif)",holderFirstName),
    field("Nom du titulaire (facultatif)",holderLastName),
    field("Commentaire personnel", n),
    button(
      "Enregistrer",
      () => {
        sync();
        if(!draft.name.trim()||((!gift||draft.value.trim())&&!Wallet.barcode(draft.value,draft.format))){
          notice("Vérifie le nom, le numéro et le format du code.");return;
        }
        if(!canEdit(profile())){notice("Ce profil est en lecture seule.");return;}
        if(voucher){
          const n=parseMoney(amount.value);
          if(n===null||n===0||(unit.value==="percent"&&n>10000)||!validDate(expiry.value)||!validDate(validFrom.value)||(validFrom.value&&expiry.value&&validFrom.value>expiry.value)){
            notice("Vérifie la valeur et les dates du bon.");return;
          }
          Object.assign(draft,{unit:unit.value,amount:n,validFrom:validFrom.value,expiry:expiry.value,used:!!draft.used});
          delete draft.giftForm;
        }else if(gift){
          const start=parseMoney(initial.value),left=balance.value.trim()?parseMoney(balance.value):start;
          if(start===null||left===null||!validDate(expiry.value)){notice("Indique des montants et une date valides.");return;}
          Object.assign(draft,{initialCents:start,balanceCents:left,expiry:expiry.value});
          delete draft.giftForm;
        }
        const p=profile();
        const resolved=cardBrand(draft,p);
        if(resolved)draft.brand=resolved.id;
        const needsReview=!resolved&&draft.brandCustom!==true&&(!draft.id||brandKey(draft.name)!==brandKey(c.name));
        const cards = p.cards;
        if (draft.id){
          const index=cards.findIndex((x)=>x.id===draft.id);if(index<0){notice("Cette carte n’est plus disponible.");return;}
          cards[index]={...draft};
        }
        else {
          draft.id = uid();
          cards.push({ ...draft });
        }
        save();
        const saved=cards.find(x=>x.id===draft.id);
        if(needsReview&&saved){reviewBrands([p],()=>detail(saved.id),saved);return;}
        detail(draft.id);
      },
      "primary",
    ),
  );
}
function detail(id) {
  selected = id;
  const c = profile().cards.find((x) => x.id === id);
  if (!c) return home();
  const b = cardBrand(c);
  giftMode=isGift(c);
  page("card",isVoucher(c)?"Mon bon d’achat":giftMode?"Ma carte cadeau":"Ma carte");
  const hero=el("section",undefined,"card-detail-shell");
  const heading=el("div",undefined,"card-detail-heading");
  const merchant=el("div",undefined,"card-detail-merchant");
  merchant.append(logo(cardVisual(c)),el("h1",c.name));
  heading.append(merchant);
  if(canEdit(profile())){
    const favorite=button("",()=>{
      if(!canEdit(profile()))return;
      c.fav=!c.fav;save();paintFavorite();
    },"card-detail-icon card-favorite");
    function paintFavorite(){favorite.replaceChildren(walletIcon("star"));favorite.setAttribute("aria-pressed",String(c.fav));favorite.setAttribute("aria-label",c.fav?"Retirer des favoris":"Ajouter aux favoris");favorite.title=favorite.getAttribute("aria-label");}
    paintFavorite();heading.append(favorite);
  }
  hero.append(heading);main.append(hero);
  const holder=[c.holderFirstName,c.holderLastName].filter(Boolean).join(" ");if(holder)hero.append(el("p",holder,"card-detail-holder"));
  if(!giftMode&&["personal","family"].includes(c.cardScope))hero.append(el("p",c.cardScope==="family"?"Carte familiale":"Carte personnelle","card-detail-holder"));
  const modified=el("p",cardTimestamp(c.modifiedAt)?"Dernière modification : "+new Date(c.modifiedAt).toLocaleString("fr-FR"):"Dernière modification : non connue (ancienne carte)","card-detail-updated");
  if(giftMode){
    const amounts=el("section",undefined,"gift-balance");
    if(isVoucher(c)){
      amounts.append(el("small",c.used?"Bon utilisé":"Valeur du bon"),el("h2",voucherLabel(c)));
      if(c.validFrom)amounts.append(el("p","Utilisable à partir du "+c.validFrom.split("-").reverse().join("/")));
      if(canEdit(profile()))amounts.append(button(c.used?"Marquer non utilisé":"Marquer utilisé",()=>{c.used=!c.used;save();detail(id)}));
    }else{
      amounts.append(el("small","Solde restant"),el("h2",money(c.balanceCents)),el("p","Montant initial : "+money(c.initialCents)));
      if(canEdit(profile()))amounts.append(button("Modifier le solde",()=>toggleEditor(true)));
    }
    if(c.expiry)amounts.append(el("p",(c.expiry<todayLocal()?"Expirée le ":"Valable jusqu’au ")+c.expiry.split("-").reverse().join("/")));
     hero.append(amounts);
  }
  const image=c.value?Wallet.barcode(c.value,c.format):"";
  if(image){
    const frame=el("div",undefined,"card-code-frame");
    const i=el("img",undefined,"code");i.src=image;i.alt="Code de la carte";
    if(["QR_CODE","DATA_MATRIX","AZTEC"].includes(c.format))frame.classList.add("card-code-square");
    frame.append(i,el("p",c.value,"num"));hero.append(frame);
  }else if(c.value){hero.append(el("p","Code indisponible","money-hint"),el("p",c.value,"num"));}
  if(c.note)hero.append(el("p",c.note,"note card-detail-note"));
  hero.append(modified);
  const actions=el("div",undefined,"card-detail-actions");
  const editor=el("section",undefined,"card-inline-editor");editor.hidden=true;
  const editorToggle=button("",()=>toggleEditor(editor.hidden),"card-detail-action card-edit-toggle");
  editorToggle.append(walletIcon("edit"),el("span","Modifier les informations"),walletIcon("chevron"));
  editorToggle.setAttribute("aria-expanded","false");
  function toggleEditor(open){
    if(!canEdit(profile()))return;
    if(open){edit(c,editor);editor.append(button("Annuler",()=>toggleEditor(false),"card-edit-cancel"));}
    else editor.replaceChildren();
    editor.hidden=!open;editorToggle.setAttribute("aria-expanded",String(open));
  }
  if(canEdit(profile())){
    actions.append(editorToggle);
    const associate=button("",()=>reviewBrands([profile()],()=>detail(id),c),"card-detail-action");
    associate.append(walletIcon("swap"),el("span","Changer l’enseigne"),walletIcon("chevron"));actions.append(associate);
    hero.append(editorToggle,editor,associate);
  }
  if (state.links && b) {
    const links = el("section", undefined, "merchant-links");
    const linkActions = el("div", undefined, "actions");
    const seen = new Set();
    for (const [label, url] of [["Site officiel de l’enseigne", b.website], ["Catalogues et prospectus", b.catalogue], ["Promotions et offres", b.promotion]]) {
      if (typeof url !== "string" || !url.startsWith("https://") || seen.has(url)) continue;
      seen.add(url);
      linkActions.append(button(label, () => Wallet.site(url)));
    }
    if (seen.size) {
      links.append(el("h2","Liens de l’enseigne"), linkActions);
      hero.append(links);
    }
  }
  if (canEdit(profile()))
    actions.append(
      button("Mettre à la corbeille", () => {
        page("delete", "Supprimer la carte");
        main.append(
          el("h1", "Mettre « " + c.name + " » à la corbeille ?"),
          button("Annuler", () => detail(id)),
          button("Confirmer la suppression", () => {
            profile().cards = profile().cards.filter((x) => x.id !== id);
            save();
            home();
          }),
        );
      },"card-detail-delete"),
    );
  if(actions.children.length){actions.firstChild.prepend(walletIcon("trash"));hero.append(actions);}
}
const invitationLinks = new Map();
function trashPage(){
  page("trash","Corbeille");
  const p=profile();
  main.append(el("h1","Corbeille des cartes"),el("p","Les suppressions sont synchronisées. Restaurer crée une nouvelle carte et conserve la trace de l’ancienne suppression.","money-hint"));
  const entries=deletedCards(p).filter(t=>t.card&&!p.cards.some(c=>c.restoredFrom===t.id)).sort((a,b)=>b.deletedAt-a.deletedAt);
  if(!entries.length)main.append(el("p","La corbeille est vide."));
  for(const t of entries){
    const panel=el("section",undefined,"settings-card");
    panel.append(el("h2",t.card.name),el("p","Supprimée le "+new Date(t.deletedAt).toLocaleString("fr-FR"),"money-hint"));
    if(canEdit(p))panel.append(button("Restaurer la carte",()=>{
      if(p.cards.some(c=>c.restoredFrom===t.id))return;
      p.cards.push({...t.card,id:uid(),restoredFrom:t.id,modifiedAt:Date.now()});save();trashPage();
    }));
    main.append(panel);
  }
}
function shareSettings(){
  page("sharing","Partage des profils");
  const p=profile();
  main.append(el("h1","Partager ou recevoir un profil"),
    el("p","Choisis un fichier JSON dans votre dossier Google Drive commun. Chaque profil reste distinct. Les codes, bons et commentaires sont visibles par les personnes autorisées."),
    button("Ouvrir le profil d’une autre personne",()=>Wallet.linkProfile(),"primary"),
    button("Partager l’application / Inviter un proche",()=>Wallet.shareInvitation("","")));
  if(p.link){
    main.append(el("h2",p.name),el("p",canEdit(p)?"Lecture et modification autorisées":"Lecture seule"),
      button("Actualiser ce profil",()=>Wallet.refreshFamily(p.link)),
      button("Exporter une copie locale du profil",()=>Wallet.exportProfile(backupData(p))));
  }else{
    const rights=select([["read","Lecture seule"],["write","Lecture et modification"]],Wallet.sharedPolicy(p.id)?"write":"read");
    main.append(el("h2","Partager mon profil : "+p.name),field("Droits dans l’application",rights),
      el("p","Dans Google Drive, donne les mêmes droits au fichier : lecteur ou éditeur. Un fichier partagé en lecture seule dans Drive ne peut pas être modifié dans l’application."),
      button(Wallet.hasSharedFile(p.id)?"Enregistrer les droits et synchroniser":Wallet.backupStatus(p.id)!=="Non configurée"?"Partager la base Drive existante":"Créer le fichier de partage dans Drive",()=>Wallet.publishFamily(p.id,backupData(p),rights.value==="write"),"primary"));
    if(Wallet.hasSharedFile(p.id)){
      const link=input(invitationLinks.get(p.id)||"","url");link.placeholder="https://drive.google.com/…";link.maxLength=500;link.id="invitation-drive-link";
      link.oninput=()=>invitationLinks.set(p.id,link.value);
      const invitation=el("section",undefined,"invitation-panel");
      invitation.append(el("h2","Inviter un proche à mon profil"),
        el("p","Ouvre Google Drive, sélectionne le fichier partagé de ton profil, règle ses droits puis choisis Copier le lien. Reviens ici et récupère le lien en un clic."),
        button("Ouvrir Google Drive",()=>Wallet.openInvitationDrive(),"primary"),
        button("Récupérer le lien copié",()=>Wallet.pasteInvitationLink(p.id)),
        field("Lien de partage Drive (facultatif)",link),
        button("Ouvrir le lien sélectionné",()=>Wallet.openInvitationLink(link.value.trim())),
        button("Envoyer l’invitation au profil",()=>Wallet.shareInvitation(p.id,link.value.trim()),"primary"));
      main.append(invitation);
    }else main.append(el("p","Crée d’abord le fichier partagé pour envoyer une invitation à ce profil.","money-hint"));
  }
  main.append(el("p","Le partage familial synchronise les cartes individuellement, y compris les suppressions. Une sauvegarde ordinaire reste une copie de secours. Les anciennes liaisons divergentes peuvent nécessiter une vérification.","money-hint"));
}
function prefs() {
  const expanded=screen==="settings"?new Set(Array.from(main.querySelectorAll("details.settings-card[open]"),n=>n.id)):new Set();
  page("settings", "Profils et préférences");
  const p=profile(), heading=document.querySelector("#section");
  heading.replaceChildren(el("span","Profils et préférences","settings-title"),el("small","Toutes vos cartes de fidélité au même endroit","settings-slogan"));
  const support=el("dialog",undefined,"settings-support-dialog");support.id="settings-support-dialog";
  support.setAttribute("aria-labelledby","settings-support-title");
  const supportTitle=el("h2","Offrir un café au développeur");supportTitle.id="settings-support-title";
  const closeSupport=button("Fermer",()=>support.close(),"settings-support-close");
  support.append(supportTitle,el("p","Contribution facultative. Le paiement se fait directement sur PayPal, sans transaction intégrée dans Fidélia."),
    button("☕ Offrir un café · 2 €",()=>Wallet.site("https://paypal.me/mariozeller/2EUR")),
    button("☕ Soutenir · 5 €",()=>Wallet.site("https://paypal.me/mariozeller/5EUR")),
    button("❤️ Soutenir · 10 €",()=>Wallet.site("https://paypal.me/mariozeller/10EUR")),
    button("Montant libre",()=>Wallet.site("https://paypal.me/mariozeller")),closeSupport);
  const supportIcon=button("",()=>{if(!support.open)support.showModal();},"settings-support-button");
  supportIcon.id="settings-support-button";supportIcon.title="Offrir un café au développeur";supportIcon.setAttribute("aria-label",supportIcon.title);
  supportIcon.setAttribute("aria-haspopup","dialog");supportIcon.append(walletIcon("gift"));
  settings.before(supportIcon);main.append(support);
  support.addEventListener("close",()=>{if(supportIcon.isConnected)supportIcon.focus();});
  support.addEventListener("click",event=>{if(event.target===support){const r=support.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)support.close();}});
  const head=(icon,title,description="")=>{
    const row=el("span",undefined,"settings-card-head"), mark=el("span",undefined,"settings-icon"), copy=el("span",undefined,"settings-copy");
    mark.append(walletIcon(icon));copy.append(el("span",title,"settings-heading"));if(description)copy.append(el("small",description));row.append(mark,copy);return row;
  };
  const card=(icon,title,description,...children)=>{
    const panel=el("section",undefined,"settings-card");panel.append(head(icon,title,description),...children);return panel;
  };
  const actionCard=(id,icon,title,description,label,fn)=>{
    const row=button("",fn,"settings-card settings-action-row");row.type="button";row.id=id;row.title=label;
    row.setAttribute("aria-label",title+" : "+description+". "+label);
    const chevron=walletIcon("chevron");chevron.setAttribute("aria-hidden","true");
    row.append(head(icon,title,description),chevron);return row;
  };
  const fold=(id,icon,title,description,...children)=>{
    const panel=el("details",undefined,"settings-card settings-fold");panel.id=id;panel.open=expanded.has(id);
    const summary=el("summary");summary.append(head(icon,title,description),walletIcon("chevron"));
    const content=el("div",undefined,"settings-content");content.append(...children);panel.append(summary,content);return panel;
  };
  const ps=select(state.profiles.map(x=>[x.id,x.name]),p.id);
  ps.onchange=()=>{const old=state.active;state.active=ps.value;try{save();prefs();}catch{state.active=old;ps.value=old;notice("Profil actif non enregistré.");}};
  const newName=input();newName.maxLength=100;newName.placeholder="Nom du profil";
  const newPanel=el("div",undefined,"settings-new-profile");newPanel.hidden=true;
  const create=button("Créer le profil",()=>{
    if(!newName.value.trim())return;
    const n=fresh(newName.value.trim());state.profiles.push(n);state.active=n.id;save();home();
  });
  const toggle=button("",()=>{newPanel.hidden=!newPanel.hidden;toggle.setAttribute("aria-expanded",String(!newPanel.hidden));if(!newPanel.hidden)newName.focus();},"settings-add");
  toggle.append(walletIcon("plus"),el("span","Créer un nouveau profil"));toggle.setAttribute("aria-expanded","false");
  newPanel.append(field("Nouveau profil",newName),create);
  main.append(card("user","Profil","Gère tes profils d’utilisation.",field("Profil actif",ps),toggle,newPanel));
  const aiLabel=el("p",localAiModelLabel(),"settings-heading");aiLabel.id="profile-ai-model";
  const aiStatus=el("p","","settings-help");aiStatus.id="profile-ai-status";aiStatus.setAttribute("role","status");aiStatus.setAttribute("aria-live","polite");
  const aiActions=el("div",undefined,"profile-ai-actions");aiActions.id="profile-ai-actions";
  const modelAction=(id,icon,label,fn,installed,extra="")=>{
    const b=button("",fn,"profile-ai-action "+extra);b.id=id;b.dataset.installed=installed?"yes":"no";
    b.title=label;b.setAttribute("aria-label",label);b.append(walletIcon(icon));return b;
  };
  aiActions.append(
    modelAction("profile-ai-update","refresh","Actualiser ou réinstaller le modèle IA",()=>Wallet.shoppingAiModify(),true),
    modelAction("profile-ai-change","swap","Changer de modèle IA",()=>Wallet.shoppingAiChoose(),true),
    modelAction("profile-ai-delete","trash","Supprimer le modèle IA",()=>Wallet.shoppingAiDelete(),true,"profile-ai-delete"),
    modelAction("profile-ai-add","plus","Ajouter un modèle IA",()=>Wallet.shoppingAiChoose(),false)
  );
  const modelRow=el("div",undefined,"profile-ai-row");modelRow.append(aiLabel,aiActions);
  const aiCard=card("database","Intelligence artificielle locale · Lia","Gère le modèle avant de lancer Lia.",modelRow,aiStatus,el("p","Un modèle commun aux profils de ce téléphone. Le changement ou la suppression conserve tes cartes et listes de courses.","settings-help"));
  aiCard.id="profile-ai-card";main.append(aiCard);refreshProfileAiModel();
  const startupSelector=select(startupViews,startupView(p));startupSelector.id="startup-view";
  startupSelector.onchange=()=>{
    const old=p.startupView;p.startupView=startupViews.some(([key])=>key===startupSelector.value)?startupSelector.value:"dashboard";
    try{save();notice("Écran au démarrage enregistré.");}catch{p.startupView=old;startupSelector.value=startupView(p);notice("Enregistrement impossible.");}
  };
  const countrySelector=select([["all","Tous les pays"],["auto","Automatique (géolocalisation)"],...countryChoices],countryMode(p));
  countrySelector.id="brand-country-mode";countrySelector.setAttribute("aria-label","Pays des enseignes");
  const countryStatus=el("p","","settings-country-status");countryStatus.id="brand-country-status";countryStatus.setAttribute("role","status");
  function setCountry(mode){
    const old=p.brandRegion;p.brandRegion=mode;
    try{save();}catch{p.brandRegion=old;countrySelector.value=countryMode(p);notice("Enregistrement impossible.");return false;}
    countryMessage="";paintCountryStatus();return true;
  }
  const countryRefresh=button("",()=>{if(setCountry("auto"))requestCountry(true);},"settings-locate");
  countryRefresh.id="brand-country-locate";countryRefresh.title="Détecter automatiquement mon pays";countryRefresh.setAttribute("aria-label","Détecter automatiquement mon pays");countryRefresh.append(walletIcon("target"));
  countrySelector.onchange=()=>{if(setCountry(countrySelector.value==="auto"?"auto":countryCode(countrySelector.value)||"all")&&countryMode(p)==="auto")requestCountry(true);};
  const countryRow=el("div",undefined,"settings-country-row");countryRow.append(countrySelector,countryRefresh);
  main.append(card("pin","Pays des enseignes","Choisis les enseignes de ton pays.",countryRow,countryStatus,el("p","Le filtre concerne uniquement l’ajout de cartes. Tes cartes existantes restent visibles.","settings-help")));
  paintCountryStatus();requestCountry();
  if(!p.link){
    const verify=button("Vérifier mes cartes",()=>{repairLocalBrands();if(!unresolvedBrandGroups([p]).length){notice("Toutes les cartes sont associées ou personnalisées.");return;}reviewBrands([p],prefs);});
    Object.assign(verify.style,{marginTop:"16px",width:"100%"});
    main.append(card("cards","Reconnaissance des enseignes","Retrouve les logos des cartes importées ou non reconnues.",verify));
  }
  const t=select([["system","Automatique (défaut)"],["light","Clair coloré"],["dark","Sombre coloré"],["black","Noir AMOLED"],["white","Blanc monochrome"]],state.theme);
  t.setAttribute("aria-label","Thème");t.onchange=()=>{const old=state.theme;state.theme=t.value;try{save();applyTheme();}catch{state.theme=old;t.value=old;applyTheme();notice("Thème non enregistré. Réessaie.");}};
  startupSelector.setAttribute("aria-label","Écran au démarrage");
  const compact=(icon,title,description,control)=>{const panel=card(icon,title,description,control);panel.classList.add("settings-compact");return panel;};
  main.append(compact("home","Écran au démarrage","Rubrique ouverte pour ce profil.",startupSelector),compact("moon","Thème","Apparence de l’application.",t));
  const backupSection=(id,title,description,...children)=>{
    const section=el("section",undefined,"settings-backup-section");section.id=id;
    section.append(el("h3",title),el("p",description),...children);return section;
  };
  const backupSections=[];
  if(!p.link){
    const backup=backupSettings(p);backup.querySelector("h2")?.remove();
    const status=backup.querySelector("p");if(status)status.remove();
    backupSections.push(backupSection("settings-backup-auto","Sauvegarde automatique",Wallet.backupStatus(p.id),...Array.from(backup.children)));
  }
  backupSections.push(databaseSettings(p));
  backupSections.push(
    backupSection("settings-export","Sauvegarde complète","Exporter ou restaurer les profils personnels, cartes et listes de courses. Les profils familiaux reçus et autorisations Drive ne sont pas inclus.",
      el("p","Le fichier contient des codes privés : conserve-le dans un emplacement sécurisé."),
      button("Exporter toutes mes données",()=>Wallet.exportAll(fullExport())),button("Restaurer une sauvegarde complète",()=>Wallet.importProfile())),
    backupSection("settings-profile-backup","Sauvegarde individuelle","Exporter les cartes du profil actif ou importer un profil comme copie.",
      el("p","Choisis un dossier sur le téléphone ou Google Drive."),
      button("Exporter le profil",()=>Wallet.exportProfile(backupData(p))),button("Importer un profil",()=>Wallet.importProfile())));
  main.append(
    fold("settings-backup","cloud","Sauvegarde et restauration","Automatique, complète ou individuelle.",...backupSections),
    fold("settings-share","user","Partage des profils","Accéder aux profils familiaux et invitations.",
      button("Partager mon profil / accéder aux profils reçus",shareSettings),button("Partager l’application",()=>Wallet.shareInvitation("",""))),
    actionCard("settings-trash","trash","Corbeille des cartes",deletedCards(p).filter(t=>t.card&&!p.cards.some(c=>c.restoredFrom===t.id)).length+" carte(s) supprimée(s)","Ouvrir la corbeille",trashPage),
    fold("settings-links","globe","Liens des enseignes",state.links?"Liens affichés":"Liens masqués",
      button(state.links?"Masquer les liens des enseignes":"Afficher les liens des enseignes",()=>{state.links=!state.links;save();prefs();}))
  );
  paintDatabaseInventory(p);
  main.append(actionCard("official-website","globe","À propos de Fidélia","Version installée : "+Wallet.installedVersion(),"Site officiel de Fidélia",()=>Wallet.site("https://thedwarfy01.github.io/mes-cartes-fidelite/")),
    fold("settings-library","cards","Bibliothèque intégrée",brands.length.toLocaleString("fr-FR")+" enseignes",
      el("p","Name Suggestion Index, Wikidata et logos Open Food Facts. Les programmes de fidélité dépendent des magasins."),
      button("Crédits des logos Wikimedia",()=>Wallet.site("https://github.com/TheDwarfy01/mes-cartes-fidelite/blob/main/docs/LOGOS.md")),
      el("p","8 à Huit : Groupe Carrefour (PD-textlogo). Aroma-Zone : Aroma-Zone (service marque), CC BY 3.0. Images redimensionnées sur fond blanc, converties en WebP. Les marques restent la propriété de leurs titulaires."),
      button("Source 8 à Huit",()=>Wallet.site("https://commons.wikimedia.org/wiki/File:Logo_8_A_Huit.svg")),
      button("Source Aroma-Zone",()=>Wallet.site("https://commons.wikimedia.org/wiki/File:Logo-aroma-zone.png")),
      button("Licence CC BY 3.0",()=>Wallet.site("https://creativecommons.org/licenses/by/3.0/"))));
}
function decodeProfile(data,preserveIds=false) {
  const ids=new Set();
  if (
        data.version !== 1 ||
        typeof data.name !== "string" ||
        !Array.isArray(data.cards) ||
        data.cards.length > 5000
      )
        throw Error();
  const p = fresh(data.name.slice(0, 100));
  p.cards = data.cards.map((c) => {
        if (
          !c ||
          typeof c.name !== "string" ||
          typeof c.value !== "string" ||
          (!isGift(c) && !c.value) ||
          c.value.length > 4096 ||
          !formats.includes(c.format)
        )
          throw Error();
        const id=preserveIds&&typeof c.id==="string"&&c.id.length<=100&&c.id&&!ids.has(c.id)?c.id:uid();
        ids.add(id);
        return {
          id,
          name: c.name.slice(0, 150),
          brand: c.brandCustom===true?"":(typeof c.brand === "string" ? c.brand : ""),
          ...(c.brandCustom===true?{brandCustom:true}:{}),
          value: c.value,
          format: c.format,
          note: String(c.note || "").slice(0, 10000),
          holderFirstName:typeof c.holderFirstName==="string"?c.holderFirstName.slice(0,100):"",
          holderLastName:typeof c.holderLastName==="string"?c.holderLastName.slice(0,100):"",
          cardScope:["personal","family"].includes(c.cardScope)?c.cardScope:"",
          fav: c.fav === true,
          ...(cardTimestamp(c.modifiedAt)?{modifiedAt:c.modifiedAt}:{}),
          ...(typeof c.restoredFrom==="string"&&c.restoredFrom.length<=100?{restoredFrom:c.restoredFrom}:{}),
          ...giftFields(c),
        };
      });

  if(Array.isArray(data.deletedCards)){
    const seen=new Set();p.deletedCards=[];
    for(const t of data.deletedCards){if(!t||typeof t.id!=="string"||!t.id||t.id.length>100||!cardTimestamp(t.deletedAt)||seen.has(t.id))continue;seen.add(t.id);
      const entry={id:t.id,deletedAt:t.deletedAt};
      if(t.card&&t.card.id===t.id){try{entry.card=decodeProfile({version:1,name:p.name,cards:[t.card]},true).cards[0];}catch{}}
      p.deletedCards.push(entry);
    }
    if(preserveIds)p.cards=p.cards.filter(c=>!seen.has(c.id));
  }
  return p;
}
window.walletEvent = (type, a, b, c, d) => {
  if(type.startsWith("shopping-ai-")||type==="shopping-voice")return shoppingAiEvent(type,a,b);
  if(type==="country-result"||type==="country-error"){
    if(countryPending!==a)return;
    countryPending=null;
    const target=state.profiles.find(p=>p.id===a);
    if(type==="country-result"&&target&&countryMode(target)==="auto"&&countryCode(b)){
      const old=target.detectedCountry;target.detectedCountry=b;
      try{save();countryMessage="";}catch{target.detectedCountry=old;countryMessage="Enregistrement impossible.";}
    }else if(type==="country-error")countryMessage=b;
    if(profile().id===a){paintCountryStatus();pickerCountryRefresh?.();}
    return;
  }
  if(type==="nearby-result"){
    nearbyBusy=false;
    try{
      const data=JSON.parse(a);
      nearbyData={index:nearbyIndex(data.stores),accuracy:data.accuracy,radiusMeters:Math.min(2000,Number(data.radiusMeters)||2000)};
      nearbyAt=Date.now();nearbyMessage="";
    }catch{nearbyData=null;nearbyMessage="Résultat de recherche invalide.";}
    redrawNearby?.();return;
  }
  if(type==="nearby-error"){
    nearbyBusy=false;nearbyData=null;nearbyMessage=a;redrawNearby?.();return;
  }
  if(type==="invitation-link"){
    invitationLinks.set(a,b);
    if(screen==="sharing" && profile().id===a){
      const link=document.querySelector("#invitation-drive-link");
      if(link){link.value=b;notice("Lien Drive récupéré.");}
    }
    return;
  }
  if(type==="shared-remote"){
    try{
      const current=state.profiles.find(p=>p.id===a);
      if(!current)return;
      // Do not replace cards underneath an open editor or a detail button callback.
      if(state.active===a && !["home","sharing","settings","trash"].includes(screen))return;
      const incoming=JSON.parse(b),expected=JSON.parse(c);
      if(current.name!==expected.name||JSON.stringify(current.cards)!==JSON.stringify(expected.cards)||JSON.stringify(deletedCards(current))!==JSON.stringify(expected.deletedCards||[]))return;
      const next=decodeProfile(incoming,true);
      next.id=current.id;next.startupView=startupView(current);next.brandRegion=countryMode(current);next.detectedCountry=current.detectedCountry;next.viewPrefs=current.viewPrefs;next.shopping=current.shopping;next.shoppingHistory=current.shoppingHistory;
      if(current.link){next.link=current.link;next.sharedEditable=incoming.sharingEditable===true;}
      const before=state.profiles;
      state.profiles=before.map(p=>p.id===a?next:p);
      if(!Wallet.acceptShared(a,d||b,c,JSON.stringify(state))){state.profiles=before;return;}
      if(state.active===a && screen==="home")home(false);
      else if(state.active===a&&screen==="sharing")shareSettings();
      else if(state.active===a&&screen==="settings")prefs();
      else if(state.active===a&&screen==="trash")trashPage();
      if(state.active===a)checkHomeStatus();
    }catch{notice("Profil partagé invalide. Copie locale conservée.");}
    return;
  }
  if (type === "notice") return notice(a);
  if(type==="database-inventory"){
    try{databaseInventories.set(a,JSON.parse(b));if(profile().id===a)paintDatabaseInventory(profile());}catch{}
    return;
  }
  if (type === "backup-configured") {
    if (screen === "setup") { state.setupDone = true; save(); home(); }
    else if (screen === "settings") prefs();
    notice("Sauvegarde automatique configurée.");
    return;
  }
  if (type === "backup-status") {
    if (screen === "settings") prefs();
    else if(screen==="sharing"&&a===profile().id)shareSettings();
    else if(screen === "home" && a === profile().id) requestDriveCheck(profile(),true);
    return;
  }
  if (type === "drive-check") {
    driveRequests.delete(a);
    if(a!==profile().id)return;
    try{driveState = {key:a, ...JSON.parse(b), at:Date.now()};}
    catch{driveState={key:a,kind:"error",text:"Drive · État illisible",at:Date.now()};}
    paintStatus();
    return;
  }
  if (type === "release-check") {
    releasePending=false;
    const result=JSON.parse(a);
     releaseState = {...result, at:Date.now()};
    paintStatus();
    return;
  }
  if(type === "resume-check") { liaRecover();requestReleaseCheck(true); checkHomeStatus(); if(brands.length)requestCountry(); if(screen==="shopping-ai"){const s=shoppingAiSession();if(s.voiceMode&&!s.pending&&!s.speechActive)shoppingAiRetry(s,650);} return; }
  if (type === "scanned" && (screen === "edit" || (screen==="card" && document.querySelector(".card-inline-editor:not([hidden])")))) {
    if (!formats.includes(b))
      return notice("Format de code non pris en charge");
    const inline=screen==="card"?document.querySelector(".card-inline-editor:not([hidden])"):null;
    if(inline){edit({...draft,value:a,format:b},inline);inline.append(button("Annuler",()=>detail(selected),"card-edit-cancel"));}
    else edit({ ...draft, value: a, format: b });
    return;
  }
  if (type === "imported" || type === "linked") {
    try {
      const data = JSON.parse(a);
      if(data.version===2&&data.type==="wallet-backup"){
        if(type!=="imported"||!Array.isArray(data.profiles)||!data.profiles.length||data.profiles.length>100)throw Error();
        const restored=data.profiles.map((x)=>decodeProfile(x));
        data.profiles.forEach((source,index)=>{
          const p=restored[index];p.startupView=startupView(source);p.brandRegion=countryMode(source);p.detectedCountry=countryCode(source.detectedCountry);p.viewPrefs=Object.fromEntries(["dashboard","cards","gifts","shopping"].map(v=>[v,viewPrefs(source,v)]));shoppingList(p).push(...cleanShoppingItems(source.shopping));
          if(Array.isArray(source.shoppingHistory)){
            const history=shoppingHistory(p);
            for(const x of source.shoppingHistory.slice(0,shoppingHistoryLimit)){
              if(!x||typeof x.date!=="string"||!Number.isFinite(Date.parse(x.date)))continue;
              const items=cleanShoppingItems(x.items);
              if(items.length)history.push({id:uid(),date:x.date,items});
            }
          }
        });
        const first=!state.setupDone&&state.profiles.length===1&&!profile().cards.length;
        state.profiles=first?restored:[...state.profiles,...restored];
        state.active=(restored[data.activeIndex]||restored[0]).id;
        if(first){
          if(["system","light","dark","black","white"].includes(data.preferences?.theme))state.theme=data.preferences.theme;
          if(typeof data.preferences?.links==="boolean")state.links=data.preferences.links;
        }
        state.setupDone=true;giftMode=false;save();repairLocalBrands();applyTheme();
        reviewBrands(restored,()=>{openStartup();notice("Sauvegarde restaurée. Reconfigure Drive si nécessaire.");});return;
      }
      if(type==="linked"){
        const existing=state.profiles.find(p=>p.link===b);
        if(existing){
          state.active=existing.id;
          save();home();Wallet.refreshFamily(b);
          return;
        }
      }
      const p=decodeProfile(data,type==="linked");
      if (type === "linked") {
        p.sharedEditable=data.sharingEditable===true;
        p.link = b;
        const idx = state.profiles.findIndex((existing) => existing.link === b);
        if (idx >= 0) {
          p.id = state.profiles[idx].id;
          p.startupView=startupView(state.profiles[idx]);p.brandRegion=countryMode(state.profiles[idx]);p.detectedCountry=state.profiles[idx].detectedCountry;p.viewPrefs=state.profiles[idx].viewPrefs;
          state.profiles[idx] = p;
        } else state.profiles.push(p);
      } else {
        if (!state.setupDone && state.profiles.length === 1 && !profile().cards.length) state.profiles = [p];
        else state.profiles.push(p);
      }
      state.setupDone = true;
      state.active = p.id;
      if(type==="linked"){
        if(!Wallet.acceptNewShared(p.id,b,a,JSON.stringify(state)))throw Error();
      }else {
        save();repairLocalBrands();
        reviewBrands([p],()=>{home();notice("Profil importé");});return;
      }
      home();notice("Profil familial actualisé");
    } catch {
      notice("Fichier de profil invalide");
    }
  }
};
window.goBack = () => {
  const productEdit=document.querySelector("#shopping-edit-dialog[open]");if(productEdit){productEdit.close();return;}
  const deletion=document.querySelector("#lia-delete-dialog[open]");if(deletion){deletion.close();return;}
  const status=document.querySelector("#wallet-status-dialog[open]");if(status){status.close();return;}
  const support=document.querySelector("#settings-support-dialog[open]");if(support){support.close();return;}
  if(screen==="brand-review"){endBrandReview();return;}
  if (screen === "home" && homeView!=="dashboard") openWallet("dashboard");
  else if (screen === "home" || screen === "setup") Wallet.close();
  else if(screen==="shopping-ai"&&shoppingAiSession().settingsOpen)liaToggleSettings(shoppingAiSession());
  else if (screen === "shopping-picker" || screen === "shopping-history" || screen === "shopping-favorites" || screen === "shopping-ai") shoppingPage();
  else if (screen === "edit") draft.id ? detail(draft.id) : picker();
  else if(screen==="picker"&&giftMode)giftType();
  else if (screen === "delete") detail(selected);
  else if (screen === "trash") prefs();
  else if(screen==="shopping"||screen==="settings")openWallet("dashboard");
  else home();
};
back.onclick = window.goBack;
settings.onclick = () => screen==='brand-review'?endBrandReview():screen==='shopping-ai' ? liaToggleSettings(shoppingAiSession()) : prefs();
document.addEventListener("visibilitychange", () => { if (!document.hidden) { liaRecover();requestReleaseCheck(); checkHomeStatus(); } });
window.addEventListener("focus",()=>checkHomeStatus());
setInterval(()=>requestReleaseCheck(),5*60*1000);
setInterval(() => { if(!document.hidden&&["home","shopping","settings","sharing","trash"].includes(screen))checkHomeStatus(); }, 15000);
applyTheme();
(async () => {
  try {
    const res = await fetch("catalogue.json");
    if (!res.ok) throw Error();
    brands = await res.json();
    for (const b of brands) {
      b.key = norm(b.name);
      byId.set(b.id, b);
      const key=brandKey(b.name);
      if(key){if(!brandNames.has(key))brandNames.set(key,[]);brandNames.get(key).push(b);}
    }
    repairLocalBrands();
    await productVisuals.load();
    if (!state.setupDone) setup(); else openStartup();
    liaRecover();loadShoppingCatalog();
  } catch {
    main.replaceChildren(
      el("p", "Impossible de charger la bibliothèque intégrée."),
      button("Réessayer", () => location.reload()),
    );
  }
})();
