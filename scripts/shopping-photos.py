#!/usr/bin/env python3
"""Build a small offline photo library from explicit food article mappings.
No fuzzy category match. Keep source, author and license with each photograph.
Missing or unverified images remain absent rather than borrowing another product.
"""
import hashlib, html, json, re, sys, unicodedata, urllib.request, urllib.parse
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

GROUPS = """
Pomme|Pommes=Pomme
Pomme Golden|Pommes Golden|Golden delicious=Golden Delicious
Pomme Granny Smith|Pommes Granny Smith|Granny Smith=Granny Smith
Pomme Gala|Pommes Gala=Gala (pomme)
Poire|Poires=Poire
Banane|Bananes=Banane
Orange|Oranges=Orange (fruit)
Clémentine|Clémentines=Clémentine
Mandarine|Mandarines=Mandarine
Citron|Citrons=Citron
Citron vert|Citrons verts=Limette
Fraise|Fraises=Fraise
Framboise|Framboises=Framboise
Myrtille|Myrtilles=Myrtille
Cerise|Cerises=Cerise
Pêche|Pêches=Pêche (fruit)
Abricot|Abricots=Abricot
Raisin|Raisins=Raisin
Pastèque|Pastèques=Pastèque
Melon|Melons=Melon (plante)
Kiwi|Kiwis=Kiwi (fruit)
Ananas=Ananas
Mangue|Mangues=Mangue
Avocat|Avocats=Avocat (fruit)
Noix de coco=Noix de coco
Pomme de terre|Pommes de terre=Pomme de terre
Patate douce|Patates douces=Patate douce
Carotte|Carottes=Carotte
Tomate|Tomates=Tomate
Tomate cerise|Tomates cerises=Tomate cerise
Concombre|Concombres=Concombre
Courgette|Courgettes=Courgette
Aubergine|Aubergines=Aubergine
Poivron|Poivrons=Poivron
Oignon|Oignons=Oignon
Ail=Ail cultivé
Poireau|Poireaux=Poireau
Brocoli|Brocolis=Brocoli
Chou-fleur|Choux-fleurs=Chou-fleur
Chou de Bruxelles|Choux de Bruxelles=Chou de Bruxelles
Laitue|Laitues=Laitue cultivée
Salade iceberg|Laitue iceberg=Laitue iceberg
Endive|Endives=Endive
Épinard|Épinards=Épinard
Radis=Radis
Betterave|Betteraves=Betterave potagère
Haricot vert|Haricots verts=Haricot vert
Petit pois|Petits pois=Petit pois
Lentille|Lentilles=Lentille cultivée
Pois chiche|Pois chiches=Pois chiche
Champignon de Paris|Champignons de Paris=Agaricus bisporus
Camembert|Camembert de Normandie=Camembert de Normandie
Brie=Brie (fromage)
Brie de Meaux=Brie de Meaux
Coulommiers=Coulommiers (fromage)
Chaource=Chaource (fromage)
Emmental|Emmenthal=Emmental
Gruyère=Gruyère suisse
Comté|Comté AOP=Comté (fromage)
Beaufort=Beaufort (fromage)
Abondance=Abondance (fromage)
Reblochon=Reblochon
Morbier=Morbier (fromage)
Saint-Nectaire=Saint-nectaire
Cantal=Cantal (fromage)
Munster=Munster (fromage)
Maroilles=Maroilles (fromage)
Roquefort=Roquefort
Bleu d'Auvergne=Bleu d'Auvergne
Fourme d'Ambert=Fourme d'Ambert
Gorgonzola=Gorgonzola
Parmesan|Parmigiano Reggiano=Parmigiano Reggiano
Gouda=Gouda (fromage)
Edam=Edam (fromage)
Cheddar=Cheddar (fromage)
Mimolette=Mimolette
Feta=Feta
Mozzarella=Mozzarella
Burrata=Burrata
Ricotta=Ricotta
Mascarpone=Mascarpone
Lait=Lait
Beurre=Beurre
Yaourt|Yaourts=Yaourt
Pain=Pain
Baguette=Baguette (pain)
Croissant=Croissant (viennoiserie)
Spaghetti=Spaghetti
Penne=Penne
Farfalle=Farfalle
Fusilli=Fusilli
Tagliatelles=Tagliatelles
Riz=Riz
Farine=Farine
Miel=Miel
Chocolat=Chocolat
Sel=Sel alimentaire
Sucre=Sucre
Huile d'olive=Huile d'olive
Jambon=Jambon
Saucisson=Saucisson
Chorizo=Chorizo
Bacon=Bacon
Steak de bœuf=Steak
Saumon fumé=Saumon fumé
Papier toilette|Papier hygiénique=Papier toilette
Essuie-tout|Essuie tout=Essuie-tout
Savon|Savon solide=Savon
Brosse à dents|Brosses à dents=Brosse à dents
Dentifrice=Dentifrice
"""
def key(s):
    s=unicodedata.normalize("NFD",s.lower())
    s="".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+"," ",s).strip()
def request(url,limit=1_500_000):
    if urllib.parse.urlparse(url).hostname not in ("fr.wikipedia.org","commons.wikimedia.org","upload.wikimedia.org","thumb.wikimedia.org"):raise ValueError("unexpected host")
    req=urllib.request.Request(url,headers={"User-Agent":"Fidelia/1.0 (https://github.com/TheDwarfy01/mes-cartes-fidelite; offline product photo library)"})
    with urllib.request.urlopen(req,timeout=12) as res:
        data=res.read(limit+1)
        if len(data)>limit:raise ValueError("image or metadata too large")
        return data
def api(host,**args):
    return json.loads(request("https://"+host+"/w/api.php?"+urllib.parse.urlencode(dict(action="query",format="json",formatversion=2,**args)),5_000_000))["query"]
def batches(items,n=30):
    for i in range(0,len(items),n):yield items[i:i+n]
def plain(s):return html.unescape(re.sub(r"<[^>]*>","",s)).strip()
def main():
    out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
    folder=out/"product-photos";folder.mkdir(exist_ok=True)
    groups=[(names.split("|"),title) for names,title in (line.split("=",1) for line in GROUPS.strip().splitlines())]
    titles=list(dict.fromkeys(t for _,t in groups));pages={};files={};errors=[];rejected=[]
    for batch in batches(titles):
        try:
            q=api("fr.wikipedia.org",titles="|".join(batch),prop="pageimages",piprop="name",pilicense="free",pilimit=50,redirects=1)
            redirect={x["from"]:x["to"] for x in q.get("normalized",[])+q.get("redirects",[])}
            result={x["title"]:x.get("pageimage") for x in q["pages"]}
            for t in batch:
                dest=t
                for _ in range(4):dest=redirect.get(dest,dest)
                name=result.get(dest)
                if name and name.lower().endswith((".jpg",".jpeg")):pages[t]="File:"+name
                else:rejected.append({"title":t,"reason":"no JPEG article image","image":name})
        except Exception as e:errors.append(str(e));print("Photo API error:",repr(e))
    for batch in batches(list(dict.fromkeys(pages.values())),20):
        try:
            q=api("commons.wikimedia.org",titles="|".join(batch),prop="imageinfo",iiprop="url|mime|extmetadata",iiurlwidth=240,iiextmetadatafilter="Artist|LicenseShortName|LicenseUrl|UsageTerms|AttributionRequired|Restrictions",redirects=1)
            redirects={x["from"]:x["to"] for x in q.get("normalized",[])+q.get("redirects",[])}
            bytitle={p["title"]:p for p in q["pages"]}
            for title in batch:
                p=bytitle.get(redirects.get(title,title),{})
                info=(p.get("imageinfo") or [{}])[0]
                meta=info.get("extmetadata",{})
                val=lambda k:plain(meta.get(k,{}).get("value",""))
                license=val("LicenseShortName")
                if not re.fullmatch(r"CC BY(?:-SA)? [1-4]\.[05](?: [A-Za-z]+)?|CC0(?: 1\.0)?|Public domain|PDM",license,re.I):
                    rejected.append({"title":title,"reason":"license","value":license});continue
                if val("Restrictions") or not val("Artist") or not info.get("thumburl") or info.get("mime")!="image/jpeg":
                    rejected.append({"title":title,"reason":"metadata","restrictions":val("Restrictions"),"mime":info.get("mime"),"has_author":bool(val("Artist")),"has_thumb":bool(info.get("thumburl"))});continue
                url=info["thumburl"]
                if urllib.parse.urlparse(url).hostname not in ("upload.wikimedia.org","thumb.wikimedia.org"):continue
                files[title]={"url":url,"source":info.get("descriptionurl",""),"author":val("Artist"),"license":license,"licenseUrl":val("LicenseUrl")}
        except Exception as e:errors.append(str(e))
    def download(pair):
        title,meta=pair
        try:
            data=request(meta["url"])
            if not data.startswith(b"\xff\xd8"):raise ValueError("not JPEG")
            name=hashlib.sha256(title.encode()).hexdigest()[:20]+".jpg"
            (folder/name).write_bytes(data)
            return title,{**meta,"path":"product-photos/"+name}
        except Exception as e:
            rejected.append({"title":title,"reason":"download","error":str(e)});return title,None
    with ThreadPoolExecutor(max_workers=3) as pool:downloaded=dict(pool.map(download,files.items()))
    rows={}
    for names,title in groups:
        record=downloaded.get(pages.get(title))
        if record:
            for n in names:rows[key(n)]=record
    (out/"product-photos.json").write_text(json.dumps(rows,ensure_ascii=False),encoding="utf-8")
    (out/"product-photo-report.json").write_text(json.dumps({"aliases":len(rows),"subjects":len({v["path"] for v in rows.values()}),"requested":len(groups),"errors":errors,"article_images":len(pages),"eligible":len(files),"rejected":rejected},ensure_ascii=False),encoding="utf-8")
    print("Product photos:",len(rows),"aliases,",len({v["path"] for v in rows.values()}),"distinct subjects;",len(groups),"requested")
    print("Photo search report:",json.dumps({"article_images":len(pages),"eligible":len(files),"errors":errors,"rejected":rejected},ensure_ascii=False))
    if not rows:print("::warning::No licensed product photos retrieved; neutral fallback enabled.")
if __name__=="__main__":main()
