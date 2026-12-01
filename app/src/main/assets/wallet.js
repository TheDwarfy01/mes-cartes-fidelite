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
  limit = 60,
  onlyFav = false,
  giftMode = false,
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
const profile = () =>
  state.profiles.find((p) => p.id === state.active) || state.profiles[0];
function applyTheme() {
  const theme = ["system", "light", "dark"].includes(state.theme) ? state.theme : "system";
  document.documentElement.dataset.theme = theme === "system" ? (Wallet.systemDark() ? "dark" : "light") : theme;
  Wallet.setTheme(theme);
}
function save() {
  if (!Wallet.save(JSON.stringify(state)))
    throw Error("Enregistrement impossible");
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
  screen = id;
  document.body.dataset.screen = id;
  main.replaceChildren();
  const footer = document.querySelector("#home-actions");
  footer.replaceChildren();
  footer.hidden = true;
  back.hidden = id === "home" || id === "setup";
  settings.hidden = id === "settings" || id === "setup";
  document.querySelector("#section").textContent = title;
  main.scrollTop = 0;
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
const isGift = c => c.kind === "gift";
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
  if(!validCents(c.initialCents)||!validCents(c.balanceCents)||!validDate(c.expiry)) throw Error("Carte cadeau invalide");
  return {kind:"gift",initialCents:c.initialCents,balanceCents:c.balanceCents,expiry:c.expiry};
}
function fullExport() {
  const own=state.profiles.filter(p=>!p.link);
  return JSON.stringify({version:2,type:"wallet-backup",exportedAt:new Date().toISOString(),
    preferences:{theme:state.theme,links:state.links},
    profiles:own.map(p=>({version:1,name:p.name,cards:p.cards})),
    activeIndex:Math.max(0,own.findIndex(p=>p.id===state.active))});
}
function backupData(p) {
  return JSON.stringify({version:1, name:p.name, cards:p.cards});
}
function setup() {
  page("setup", "Mes Cartes Fidélité");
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
  welcome.append(el("small", "TON PORTEFEUILLE NUMÉRIQUE"), el("h1", "Toutes tes cartes, au même endroit"), el("p", "Bienvenue !"));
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
  if (!lastReleaseRequest) { lastReleaseRequest = Date.now(); Wallet.checkLatestVersion(); }
}
function backupSettings(p) {
  const panel = el("section");
  const status = Wallet.backupStatus(p.id);
  panel.append(el("h2", "Sauvegarde automatique"),
    el("p", status),
    el("p", "Choisis Google Drive dans le sélecteur Android. La sauvegarde est privée tant que tu ne partages pas son fichier."),
    button("Configurer ou changer le fichier de sauvegarde", () => Wallet.configureBackup(p.id, backupData(p))),
    button("Réessayer la sauvegarde", () => Wallet.retryBackup(p.id)),
    button("Désactiver la sauvegarde automatique", () => {
      Wallet.disableBackup(p.id); prefs();
    }));
  return panel;
}
let releaseState = {kind:"neutral", text:"Version · Vérification en cours", at:0};
let driveState = {key:"", kind:"neutral", text:"Drive · Non vérifié", at:0};
let lastReleaseRequest = 0;
const statusTime = at => at ? " · " + new Date(at).toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"}) : "";
function paintStatus() {
  const d = document.querySelector("#drive-status"), v = document.querySelector("#version-status");
  if(d) {
    const p = profile(), stateForProfile = driveState.key === p.id ? driveState : {kind:"neutral",text:"Drive · Non vérifié",at:0};
    d.dataset.kind = stateForProfile.kind;
    d.textContent = stateForProfile.text + statusTime(stateForProfile.at);
  }
  if(v) {
    v.dataset.kind = releaseState.kind;
    v.textContent = releaseState.text + statusTime(releaseState.at);
  }
}
function checkHomeStatus(force = false) {
  if(screen !== "home" || document.hidden) return;
  const p = profile();
  driveState = {key:p.id,kind:"neutral",text:"Drive · Vérification…",at:0};
  paintStatus();
  Wallet.checkDrive(p.id, p.link || "");
  if(force || Date.now()-lastReleaseRequest >= 120000) {
    lastReleaseRequest = Date.now();
    releaseState = {kind:"neutral",text:"Version · Vérification…",at:0};
    paintStatus();
    Wallet.checkLatestVersion();
  }
}
function home() {
  page("home", "Mes Cartes Fidélité");
  const p = profile(),
    hero = el("section", undefined, "hero");
  const gifts=p.cards.filter(isGift), loyalty=p.cards.length-gifts.length;
  hero.append(
    el("small", p.name),
    el("h1", giftMode ? "Cartes cadeaux" : "Mes cartes"),
    el("span", giftMode ? money(gifts.filter(c=>!c.expiry||c.expiry>=todayLocal()).reduce((s,c)=>s+c.balanceCents,0))+" de solde enregistré" : loyalty+" carte"+(loyalty===1?"":"s")),
  );
  main.append(hero);
  const status = el("div", undefined, "home-status");
  const drive = button("", () => {
    const p = profile();
    if (!p.link && Wallet.backupStatus(p.id) === "Non configurée") prefs();
    else checkHomeStatus(true);
  });
  drive.id = "drive-status";
  const version = button("", () => {
    if(releaseState.kind === "available") Wallet.site("https://github.com/TheDwarfy01/mes-cartes-fidelite/releases/latest");
    else checkHomeStatus(true);
  });
  version.id = "version-status";
  status.setAttribute("aria-label","État de la sauvegarde et de la version");
  drive.setAttribute("aria-live","polite");
  version.setAttribute("aria-live","polite");
  status.append(drive,version);
  main.append(status, el("small", "Version installée : " + Wallet.installedVersion(), "installed-version"));
  paintStatus();
  checkHomeStatus();
  const tabs=el("nav",undefined,"wallet-tabs");
  const l=button("Fidélité · "+loyalty,()=>{giftMode=false;onlyFav=false;home()});
  const g=button("Cartes cadeaux · "+gifts.length,()=>{giftMode=true;onlyFav=false;home()});
  l.id="loyalty-tab";g.id="gift-tab";
  l.setAttribute("aria-pressed",String(!giftMode));g.setAttribute("aria-pressed",String(giftMode));
  tabs.append(l,g);main.append(tabs);
  const s = input("", "search");
  s.placeholder = giftMode ? "Rechercher une carte cadeau" : "Rechercher une carte";
  s.setAttribute("aria-label", s.placeholder);
  const list = el("div");
  const fav = button("", () => {
    onlyFav = !onlyFav;
    draw();
  });
  function draw() {
    list.replaceChildren();
    fav.textContent = onlyFav ? "★ Favoris uniquement" : "☆ Toutes mes cartes";
    fav.setAttribute("aria-pressed", onlyFav);
    const cards = p.cards
      .filter(
        (c) => isGift(c)===giftMode && (!onlyFav || c.fav) && norm(c.name).includes(norm(s.value)),
      )
      .sort(
        (a, b) =>
          Number(b.fav) - Number(a.fav) || a.name.localeCompare(b.name, "fr"),
      );
    for (const c of cards)
      list.append(
        row(
          c.name,
          byId.get(c.brand) || c,
          () => detail(c.id),
          isGift(c) ? money(c.balanceCents)+(c.expiry&&c.expiry<todayLocal()?" · Expirée":"") : c.fav ? "★" : "›",
        ),
      );
    if (!cards.length)
      list.append(
        el(
          "p",
          p.cards.some(c=>isGift(c)===giftMode)
            ? "Aucune carte pour cette recherche."
            : giftMode ? "Appuie sur + pour enregistrer ta première carte cadeau." : "Appuie sur + pour choisir une enseigne et enregistrer ta première carte.",
        ),
      );
  }
  s.oninput = draw;
  const plus = button(
    "+",
    () => {
      query = "";
      picker();
    },
    "fab",
  );
  plus.setAttribute("aria-label", giftMode?"Ajouter une carte cadeau":"Ajouter une carte");
  main.append(s, field("Affichage", fav), list);
  if (!p.link) {
    const footer = document.querySelector("#home-actions");
    footer.append(plus);
    footer.hidden = false;
  }
  draw();
}
function picker() {
  page("picker", giftMode?"Ajouter une carte cadeau":"Ajouter une carte");
  main.append(el("h1", "Choisir une enseigne"));
  const search = input(query, "search");
  search.placeholder = "Nom de l’enseigne";
  const list = el("div"),
    count = el("p");
  const filters = el("details");
  filters.append(el("summary", "Filtrer les enseignes"));
  const places = select(
    [
      ["all", "Toutes les enseignes"],
      ["fr", "Référencées en France"],
    ],
    "all",
  );
  const categories = [
    ...new Set(brands.map((b) => b.category).filter(Boolean)),
  ].sort();
  const category = select(
    [["", "Toutes les catégories"], ...categories.map((c) => [c, c])],
    "",
  );
  filters.append(field("Zone", places), field("Catégorie", category));
  places.onchange = category.onchange = () => {
    limit = 60;
    draw();
  };
  main.append(
    field("Rechercher", search),
    filters,
    count,
    button("Autre enseigne", () =>
      edit({
        ...(giftMode?{kind:"gift",initialCents:0,balanceCents:0,expiry:""}:{}),
        brand: "",
        name: "",
        value: "",
        format: "CODE_128",
        note: "",
        fav: false,
      }),
    ),
    list,
  );
  function draw() {
    const q = norm(query.trim()),
      hits = brands.filter(
        (b) =>
          b.key.includes(q) &&
          (places.value === "all" || b.fr) &&
          (!category.value || b.category === category.value),
      );
    count.textContent = hits.length.toLocaleString("fr-FR") + " enseignes";
    list.replaceChildren();
    for (const b of hits.slice(0, limit))
      list.append(
        row(b.name, b, () =>
          edit({
            ...(giftMode?{kind:"gift",initialCents:0,balanceCents:0,expiry:""}:{}),
            brand: b.id,
            name: b.name,
            value: "",
            format: "CODE_128",
            note: "",
            fav: false,
          }),
        ),
      );
    if (hits.length > limit)
      list.append(
        button("Afficher la suite", () => {
          limit += 60;
          draw();
        }),
      );
  }
  search.oninput = () => {
    query = search.value;
    limit = 60;
    draw();
  };
  limit = 60;
  draw();
}
function edit(c) {
  if(profile().link)return home();
  draft = { ...c };
  const gift=isGift(c);
  page("edit",gift?(c.id?"Modifier la carte cadeau":"Nouvelle carte cadeau"):c.id?"Modifier la carte":"Nouvelle carte");
  const name = input(c.name),
    v = input(c.value),
    f = select(
      formats.map((x) => [x, x.replaceAll("_", " ")]),
      c.format,
    ),
    n = el("textarea");
  const initial=input(c.giftForm?.initial ?? (gift&&(c.id||c.initialCents)?(c.initialCents/100).toFixed(2):""));
  const balance=input(c.giftForm?.balance ?? (gift&&(c.id||c.initialCents||c.balanceCents)?(c.balanceCents/100).toFixed(2):""));
  const expiry=input(c.giftForm?.expiry ?? c.expiry ?? "", "date");
  initial.inputMode=balance.inputMode="decimal";
  initial.placeholder="Ex. 50,00";balance.placeholder="Montant initial si vide";
  n.rows = 3;
  n.value = c.note;
  n.maxLength = 10000;
  name.maxLength = 150;
  v.maxLength = 4096;
  function sync() {
    Object.assign(draft, {
      name: name.value,
      value: v.value,
      format: f.value,
      note: n.value,
    });
    if(gift)draft.giftForm={initial:initial.value,balance:balance.value,expiry:expiry.value};
  }
  for (const i of [name,v,f,n,initial,balance,expiry]) i.oninput=sync;
  main.append(
    el("h1", c.name || "Carte personnalisée"),
    field("Enseigne", name),
    ...(gift?[field("Montant initial (€)",initial),field("Solde restant (€)",balance),field("Date de validité (facultative)",expiry),el("p","Solde renseigné manuellement, sans connexion au magasin.","money-hint")]:[]),
    button("Scanner le code", () => {
      sync();
      Wallet.scanCode();
    }),
    field(gift?"Numéro ou code (facultatif)":"Numéro ou contenu du code", v),
    field("Format du code", f),
    field("Commentaire personnel", n),
    button(
      "Enregistrer",
      () => {
        sync();
        if(!draft.name.trim()||((!gift||draft.value.trim())&&!Wallet.barcode(draft.value,draft.format))){
          notice("Vérifie le nom, le numéro et le format du code.");return;
        }
        if(gift){
          const start=parseMoney(initial.value),left=balance.value.trim()?parseMoney(balance.value):start;
          if(start===null||left===null||!validDate(expiry.value)){notice("Indique des montants et une date valides.");return;}
          Object.assign(draft,{initialCents:start,balanceCents:left,expiry:expiry.value});
          delete draft.giftForm;
        }
        const cards = profile().cards;
        if (draft.id)
          cards[cards.findIndex((x) => x.id === draft.id)] = { ...draft };
        else {
          draft.id = uid();
          cards.push({ ...draft });
        }
        save();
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
  const b = byId.get(c.brand);
  giftMode=isGift(c);
  page("card",giftMode?"Ma carte cadeau":"Ma carte");
  main.append(logo(b||c),el("h1",c.name));
  if(giftMode){
    const amounts=el("section",undefined,"gift-balance");
    amounts.append(el("small","Solde restant"),el("h2",money(c.balanceCents)),el("p","Montant initial : "+money(c.initialCents)));
    if(c.expiry)amounts.append(el("p",(c.expiry<todayLocal()?"Expirée le ":"Valable jusqu’au ")+c.expiry.split("-").reverse().join("/")));
    if(!profile().link)amounts.append(button("Modifier le solde",()=>edit(c)));
    main.append(amounts);
  }
  const image=c.value?Wallet.barcode(c.value,c.format):"";
  if (image) {
    const i = el("img", undefined, "code");
    i.src = image;
    i.alt = "Code de fidélité";
    main.append(i);
  }
  if(c.value)main.append(el("p",c.value,"num"));
  if (c.note) main.append(el("h2", "Commentaire"), el("p", c.note, "note"));
  const actions = el("div", undefined, "actions");
  if (!profile().link)
    actions.append(
      button(c.fav ? "★ Retirer des favoris" : "☆ Ajouter aux favoris", () => {
        c.fav = !c.fav;
        save();
        detail(id);
      }),
      button("Modifier", () => edit(c)),
    );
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
      main.append(links);
    }
  }
  if (!profile().link)
    actions.append(
      button("Supprimer", () => {
        page("delete", "Supprimer la carte");
        main.append(
          el("h1", "Supprimer « " + c.name + " » ?"),
          button("Annuler", () => detail(id)),
          button("Confirmer la suppression", () => {
            profile().cards = profile().cards.filter((x) => x.id !== id);
            save();
            home();
          }),
        );
      }),
    );
  main.append(actions);
}
function prefs() {
  page("settings", "Paramètres");
  const p = profile();
  main.append(el("h1", "Profils et préférences"));
  const ps = select(
    state.profiles.map((x) => [x.id, x.name]),
    p.id,
  );
  ps.onchange = () => {
    state.active = ps.value;
    save();
    prefs();
  };
  const newName = input();
  newName.maxLength = 100;
  main.append(
    field("Profil actif", ps),
    field("Nouveau profil", newName),
    button("Créer le profil", () => {
      if (!newName.value.trim()) return;
      const n = fresh(newName.value.trim());
      state.profiles.push(n);
      state.active = n.id;
      save();
      home();
    }),
  );
  const t = select(
    [
      ["system", "Automatique"],
      ["light", "Clair"],
      ["dark", "Noir (AMOLED)"],
    ],
    state.theme,
  );
  t.onchange = () => {
    state.theme = t.value;
    applyTheme();
    save();
  };
  main.append(
    field("Thème", t),
    button(
      state.links
        ? "Masquer les liens des enseignes"
        : "Afficher les liens des enseignes",
      () => {
        state.links = !state.links;
        save();
        prefs();
      },
    ),
    ...(!p.link ? [backupSettings(p)] : []),
    el("h2","Export complet des données"),
    el("p","Export JSON de tous les profils personnels, cartes de fidélité et cadeaux, favoris, commentaires et préférences. Les profils familiaux reçus et les autorisations Drive ne sont pas exportés. Le fichier contient des codes privés : conserve-le dans un emplacement sécurisé."),
    button("Exporter toutes mes données",()=>Wallet.exportAll(fullExport())),
    button("Restaurer une sauvegarde complète",()=>Wallet.importProfile()),
    el("h2", "Sauvegarde du profil"),
    el(
      "p",
      "Choisis un dossier sur le téléphone ou Google Drive. Un profil importé est ajouté comme copie.",
    ),
    button("Exporter le profil", () =>
      Wallet.exportProfile(
        JSON.stringify({ version: 1, name: p.name, cards: p.cards }),
      ),
    ),
    button("Importer un profil", () => Wallet.importProfile()),
    el("h2", "Partage familial"),
    el(
      "p",
      "Le propriétaire publie les changements dans un fichier Drive et gère les accès dans Drive. Les proches peuvent consulter le profil et actualiser leur copie hors ligne.",
    ),
    button("Ouvrir un profil familial", () => Wallet.linkProfile()),
    p.link
      ? button("Actualiser le profil familial", () =>
          Wallet.refreshFamily(p.link),
        )
      : button("Publier mon profil familial", () =>
          Wallet.publishFamily(
            p.id,
            JSON.stringify({ version: 1, name: p.name, cards: p.cards }),
          ),
        ),
    el("h2", "Bibliothèque intégrée"),
    el(
      "p",
      brands.length.toLocaleString("fr-FR") +
        " enseignes · Name Suggestion Index, Wikidata et logos Open Food Facts. Les programmes de fidélité dépendent des magasins.",
    ),
  );
}
function decodeProfile(data) {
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
        return {
          id: uid(),
          name: c.name.slice(0, 150),
          brand: typeof c.brand === "string" ? c.brand : "",
          value: c.value,
          format: c.format,
          note: String(c.note || "").slice(0, 10000),
          fav: c.fav === true,
          ...giftFields(c),
        };
      });

  return p;
}
window.walletEvent = (type, a, b) => {
  if (type === "notice") return notice(a);
  if (type === "backup-configured") {
    if (screen === "setup") { state.setupDone = true; save(); home(); }
    else if (screen === "settings") prefs();
    notice("Sauvegarde automatique configurée.");
    return;
  }
  if (type === "backup-status") {
    if (screen === "settings") prefs();
    else if(screen === "home" && a === profile().id) Wallet.checkDrive(a, profile().link || "");
    return;
  }
  if (type === "drive-check") {
    driveState = {key:a, ...JSON.parse(b), at:Date.now()};
    paintStatus();
    return;
  }
  if (type === "release-check") {
    releaseState = {...JSON.parse(a), at:Date.now()};
    paintStatus();
    return;
  }
  if(type === "resume-check") { checkHomeStatus(); return; }
  if (type === "scanned" && screen === "edit") {
    if (!formats.includes(b))
      return notice("Format de code non pris en charge");
    edit({ ...draft, value: a, format: b });
    return;
  }
  if (type === "imported" || type === "linked") {
    try {
      const data = JSON.parse(a);
      if(data.version===2&&data.type==="wallet-backup"){
        if(type!=="imported"||!Array.isArray(data.profiles)||!data.profiles.length||data.profiles.length>100)throw Error();
        const restored=data.profiles.map(decodeProfile);
        const first=!state.setupDone&&state.profiles.length===1&&!profile().cards.length;
        state.profiles=first?restored:[...state.profiles,...restored];
        state.active=(restored[data.activeIndex]||restored[0]).id;
        if(first){
          if(["system","light","dark"].includes(data.preferences?.theme))state.theme=data.preferences.theme;
          if(typeof data.preferences?.links==="boolean")state.links=data.preferences.links;
        }
        state.setupDone=true;giftMode=false;save();applyTheme();home();
        notice("Sauvegarde restaurée. Reconfigure Drive si nécessaire.");return;
      }
      const p=decodeProfile(data);
      if (type === "linked") {
        p.link = b;
        const idx = state.profiles.findIndex((existing) => existing.link === b);
        if (idx >= 0) {
          p.id = state.profiles[idx].id;
          state.profiles[idx] = p;
        } else state.profiles.push(p);
      } else {
        if (!state.setupDone && state.profiles.length === 1 && !profile().cards.length) state.profiles = [p];
        else state.profiles.push(p);
      }
      state.setupDone = true;
      state.active = p.id;
      save();
      home();
      notice(
        type === "linked" ? "Profil familial actualisé" : "Profil importé",
      );
    } catch {
      notice("Fichier de profil invalide");
    }
  }
};
window.goBack = () => {
  if (screen === "home" || screen === "setup") Wallet.close();
  else if (screen === "edit") draft.id ? detail(draft.id) : picker();
  else if (screen === "delete") detail(selected);
  else home();
};
back.onclick = window.goBack;
settings.onclick = prefs;
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkHomeStatus(); });
setInterval(() => checkHomeStatus(), 60000);
applyTheme();
(async () => {
  try {
    const res = await fetch("catalogue.json");
    if (!res.ok) throw Error();
    brands = await res.json();
    for (const b of brands) {
      b.key = norm(b.name);
      byId.set(b.id, b);
    }
    if (!state.setupDone) setup(); else home();
  } catch {
    main.replaceChildren(
      el("p", "Impossible de charger la bibliothèque intégrée."),
      button("Réessayer", () => location.reload()),
    );
  }
})();
