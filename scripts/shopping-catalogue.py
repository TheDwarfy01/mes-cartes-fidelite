#!/usr/bin/env python3
"""Build a French generic shopping suggestion catalogue from pinned public taxonomies.
No brand catalogue or product/SKU database is queried. Offline fallback: app essentials.
"""
import json, re, sys, unicodedata, urllib.request
from pathlib import Path
from collections import Counter

REV="972e2e6b029799b9148c01cc3850d5897832614c"
BASE=f"https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/{REV}/taxonomies"
SOURCES={"food":"Épicerie et autres aliments","beauty":"DPH – parfumerie et hygiène","product":"Consommables et maison","petfood":"Animaux"}
RULES=[
 ("Surgelés",r"surgel|congel|frozen"),
 ("Fromages",r"fromage|cheese|mozzarella|ricotta|parmesan|camembert|cheddar|gorgonzola|raclette"),
 ("Charcuterie",r"charcut|jambon|saucisson|salami|bacon|lardon|chorizo|mortadelle|ham|cured meat"),
 ("Viandes et volailles",r"viande|boeuf|bœuf|veau|porc|agneau|poulet|dinde|canard|meat|poultry|beef|pork"),
 ("Poissons et fruits de mer",r"poisson|saumon|thon|sardine|crevette|moule|crustac|fish|seafood|salmon"),
 ("Laitages et œufs",r"lait|yaourt|yogourt|yogurt|oeuf|œuf|beurre|cream|dairy|egg"),
 ("Fruits et légumes",r"fruit|legume|légume|vegetable|pomme de terre|carotte|tomate|mangue|agrumes"),
 ("Boissons",r"boisson|jus de|the |thé |cafe|café|biere|bière|wine|beverage|drink|coffee"),
 ("Boulangerie et pâtisserie",r"pain|brioche|croissant|patisser|pâtisser|bread|bakery"),
 ("Épicerie sucrée",r"chocolat|biscuit|bonbon|sucre|confiture|sweet|candy|cookie|dessert|cereal"),
 ("Traiteur et frais",r"plat prépar|salade prépar|pizza|quiche|ready meal|prepared meal"),
 ("Épicerie salée",r"pate|pâte|riz|farine|huile|sauce|epice|épice|conserve|pasta|rice|oil|spice"),
]
def fold(s):
    s=unicodedata.normalize("NFKD",s.casefold())
    return "".join(c for c in s if not unicodedata.combining(c)).replace("’","'")
def food_category(name, parents):
    hay=fold(name+" "+" ".join(parents)).replace("-"," ")
    for category, pattern in RULES:
        if re.search(pattern,hay):return category
    return SOURCES["food"]
def category_for(domain,name,parents):
    if domain=="food":return food_category(name,parents)
    if domain=="product":
        hay=fold(name+" "+" ".join(parents))
        if re.search(r"nettoy|lessive|deterge|detergent|cleaning|dishwash|laundry|desinfect|bleach",hay):return "DPH – droguerie et entretien"
        if re.search(r"jardin|garden|bricolage|outil|tool|peinture|paint",hay):return "Jardin et bricolage"
        if re.search(r"bebe|baby|infant|diaper",hay):return "Bébé et enfant"
    return SOURCES[domain]
def generic(name):
    if not 2<=len(name)<=130 or not any(c.isalpha() for c in name):return False
    if re.search(r"https?://|[@#®™]|\b(?:inconnu|unknown|sans categorie|non classe|a classer)\b",fold(name)):return False
    if name.startswith(("<",">","-","!")):return False
    return True
def parse(text,domain):
    # Taxonomy records are separated by blank lines. fr: is the primary label;
    # following comma-separated values are synonyms, not separate products.
    for block in re.split(r"\n\s*\n",text):
        lines=block.splitlines()
        fr=next((x[3:].strip() for x in lines if x.startswith("fr:")),None)
        if not fr:continue
        name=fr.split(",")[0].strip()
        if not generic(name):continue
        # A first-letter uppercase form is convenient for the shopping UI.
        name=name[0].upper()+name[1:]
        parents=[x.strip()[1:].strip() for x in lines if x.strip().startswith("<")]
        yield {"name":name,"category":category_for(domain,name,parents)}
def main():
    out=Path(sys.argv[1]);out.mkdir(parents=True,exist_ok=True)
    records={}; counts={}; errors={}
    for domain in SOURCES:
        url=f"{BASE}/{domain}/categories.txt"
        try:
            request=urllib.request.Request(url,headers={"User-Agent":"MesCartesFidelite-build/1.0"})
            with urllib.request.urlopen(request,timeout=25) as f:
                data=f.read(40_000_001)
            if len(data)>40_000_000:raise ValueError("taxonomy too large")
            count=0
            for item in parse(data.decode("utf-8-sig"),domain):
                key=fold(item["name"]).strip()
                if key not in records:records[key]=item;count+=1
            counts[domain]=count
        except Exception as exc:
            errors[domain]=str(exc)
            print(f"::warning::Shopping taxonomy {domain}: {exc}")
    rows=sorted(records.values(),key=lambda x:fold(x["name"]))
    (out/"shopping-expanded.json").write_text(json.dumps(rows,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    (out/"shopping-sources.json").write_text(json.dumps({"revision":REV,"sources":counts,"errors":errors,"total":len(rows),"license":"ODbL 1.0","attribution":"Open Food Facts and related projects contributors"},ensure_ascii=False),encoding="utf-8")
    print("Shopping taxonomy unique French suggestions:",len(rows),dict(Counter(r["category"] for r in rows)))
    if len(rows)<10000:print("::warning::Shopping extension below target of 10,000; do not inflate with invented variants.")
if __name__=="__main__":main()
