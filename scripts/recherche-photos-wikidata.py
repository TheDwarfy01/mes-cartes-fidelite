#!/usr/bin/env python3
"""Second independent photo pass: direct Wikidata IDs in pinned catalogue records.
Preserve existing candidates; every new result remains pending visual review.
"""
import collections, importlib.util, io, json, re, shutil, sys, time, urllib.request, urllib.parse
from pathlib import Path
from PIL import Image
import hashlib

ROOT=Path(__file__).resolve().parent.parent
OUT=Path(sys.argv[1]); PRIOR=Path(sys.argv[2])
spec=importlib.util.spec_from_file_location("photo_base",ROOT/"scripts/recherche-photos-complete.py")
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
base.HOSTS.add("www.wikidata.org")
REV="972e2e6b029799b9148c01cc3850d5897832614c"
def taxonomy_ids():
    matches=collections.defaultdict(set)
    for domain in ("food","beauty","product","petfood"):
        url=f"https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/{REV}/taxonomies/{domain}/categories.txt"
        req=urllib.request.Request(url,headers={"User-Agent":base.UA})
        with urllib.request.urlopen(req,timeout=40) as f:
            raw=f.read(40_000_001)
        if len(raw)>40_000_000:raise ValueError("taxonomy too large")
        for block in re.split(r"\n\s*\n",raw.decode("utf-8-sig")):
            fr=next((x[3:].strip().split(",")[0].strip() for x in block.splitlines() if x.startswith("fr:")),"")
            ids=re.findall(r"^wikidata:en:\s*(Q[1-9]\d*)\s*$",block,re.M|re.I)
            if fr and ids:matches[base.catalogue_key(fr)].update(ids)
        print("Taxonomy:",domain,"linked labels:",len(matches),flush=True)
    return matches
def wd(ids):
    time.sleep(.6)
    url="https://www.wikidata.org/w/api.php?"+urllib.parse.urlencode(dict(action="wbgetentities",format="json",ids="|".join(ids),props="claims",redirects="yes",maxlag=5))
    data=json.loads(base.get(url,30_000_000))
    if "error" in data:raise ValueError(str(data["error"]))
    return data.get("entities",{})
def image_claim(e):
    claims=e.get("claims",{})
    instances={v.get("mainsnak",{}).get("datavalue",{}).get("value",{}).get("id") for v in claims.get("P31",[]) if isinstance(v.get("mainsnak",{}).get("datavalue",{}).get("value"),dict)}
    if "Q4167410" in instances:return None
    good=[c for c in claims.get("P18",[]) if c.get("rank")!="deprecated"]
    good.sort(key=lambda c:c.get("rank")!="preferred")
    for c in good:
        f=c.get("mainsnak",{}).get("datavalue",{}).get("value")
        if isinstance(f,str) and f.lower().endswith((".jpg",".jpeg",".png",".webp")) and not re.search(r"(?:illustration|diagram|drawing|engraving|herbarium|herbier|map|logo|icon|blason|flag|coat.of.arms)",f,re.I):
            return "File:"+f
    return None
def main():
    report=json.loads((PRIOR/"product-photo-review.json").read_text())
    previous=json.loads((PRIOR/"product-photos.json").read_text())
    rows={}
    for k,r in previous.items():
        p=r.get("path","")
        if not re.fullmatch(r"product-photos/[a-f0-9]{20}\.jpg",p) or not (PRIOR/p).is_file():continue
        shutil.copyfile(PRIOR/p,OUT/p);rows[k]=r
    mappings=taxonomy_ids()
    jobs=[]
    errors=[]
    for r in report:
        if r["status"].startswith("candidate") and r["key"] in rows:continue
        ids=mappings.get(base.catalogue_key(r["name"]),set())
        if len(ids)==1:jobs.append((r,next(iter(ids))))
    print("New exact Wikidata targets:",len(jobs),"prior photos:",len({v["path"] for v in rows.values()}),flush=True)
    ids=list(dict.fromkeys(q for _,q in jobs))
    qfiles={}
    for i,batch in enumerate(base.chunks(ids,30)):
        try:
            for q,e in wd(batch).items():
                f=image_claim(e)
                if f:qfiles[q]=f
        except Exception as e:errors.append({"stage":"wikidata","batch":i,"error":str(e)})
        if i%20==0:print("Wikidata checked:",min((i+1)*30,len(ids)),"/",len(ids),"image claims:",len(qfiles),flush=True)
    metadata={}
    files=list(dict.fromkeys(qfiles.values()))
    for i,batch in enumerate(base.chunks(files,20)):
        try:
            q=base.api("commons.wikimedia.org",titles="|".join(batch),prop="imageinfo",iiprop="url|mime|extmetadata",iiurlwidth=240,iiextmetadatafilter="Artist|LicenseShortName|LicenseUrl|Restrictions",redirects=1)
            mapping={x["from"]:x["to"] for x in q.get("normalized",[])+q.get("redirects",[])}
            pages={p["title"]:p for p in q.get("pages",[])}
            for f in batch:
                info=(pages.get(base.resolve(f,mapping),{}).get("imageinfo") or [{}])[0]
                meta=info.get("extmetadata",{})
                val=lambda k:base.clean(meta.get(k,{}).get("value",""))
                license=val("LicenseShortName")
                if not re.fullmatch(r"CC BY(?:-SA)? [1-4]\.[05](?: [A-Za-z]+)?|CC0(?: 1\.0)?|Public domain|PDM",license,re.I):continue
                if val("Restrictions") or not val("Artist") or not info.get("thumburl") or info.get("mime") not in ("image/jpeg","image/png","image/webp"):continue
                if urllib.parse.urlparse(info["thumburl"]).hostname not in base.HOSTS:continue
                metadata[f]={"url":info["thumburl"],"source":info.get("descriptionurl",""),"author":val("Artist"),"license":license,"licenseUrl":val("LicenseUrl")}
        except Exception as e:errors.append({"stage":"commons","batch":i,"error":str(e)})
        if i%20==0:print("Commons metadata:",min((i+1)*20,len(files)),"/",len(files),"eligible:",len(metadata),flush=True)
    existing={v.get("source"):v for v in rows.values() if v.get("source")}
    downloaded={}
    for i,(f,meta) in enumerate(metadata.items()):
        try:
            if meta["source"] in existing:downloaded[f]=existing[meta["source"]];continue
            time.sleep(.15)
            raw=base.get(meta["url"],2_000_000)
            with Image.open(io.BytesIO(raw)) as im:
                im.load()
                if min(im.size)<80:raise ValueError("tiny image")
                im.thumbnail((240,240))
                rgba=im.convert("RGBA");rgb=Image.new("RGB",rgba.size,"white");rgb.paste(rgba,mask=rgba.getchannel("A"))
                buf=io.BytesIO();rgb.save(buf,format="JPEG",quality=84,optimize=True)
            data=buf.getvalue();name=hashlib.sha256(data).hexdigest()[:20]+".jpg"
            (OUT/"product-photos"/name).write_bytes(data)
            downloaded[f]={**meta,"path":"product-photos/"+name,"review":"pending","modifications":"Reduced to JPEG thumbnail; white background where transparent"}
        except Exception as e:errors.append({"stage":"download","file":f,"error":str(e)})
        if i%100==0:print("New photo files checked:",i+1,"/",len(metadata),"available:",len(downloaded),flush=True)
    added=0
    for r,q in jobs:
        r["wikidata"]=q
        record=downloaded.get(qfiles.get(q))
        if record:
            # Do not silently reuse a different candidate if punctuation-normalized keys collide.
            if r["key"] in rows and rows[r["key"]]["path"]!=record["path"]:
                r["wikidata_status"]="key_collision_review";continue
            rows[r["key"]]={**record,"wikidata":q,"method":"taxonomy_wikidata_P18","review":"pending"}
            r.update(status="candidate_wikidata",path=record["path"]);added+=1
        else:r["wikidata_status"]="no_eligible_photo"
    categories={}
    for r in report:
        c=categories.setdefault(r["category"],{"total":0,"candidates":0});c["total"]+=1
        if r["status"].startswith("candidate") and r["key"] in rows:c["candidates"]+=1
    summary={"catalogue_total":len(report),"wikidata_targets":len(jobs),"wikidata_image_claims":len(qfiles),"wikidata_new_covered":added,"unique_photos":len({v["path"] for v in rows.values()}),"covered_labels":sum(v["candidates"] for v in categories.values()),"visually_validated":0,"categories":categories,"errors":errors}
    base.save_json(OUT/"product-photos.json",rows)
    base.save_json(OUT/"product-photo-review.json",report)
    base.save_json(OUT/"product-photo-report.json",summary)
    print("WIKIDATA PHOTO REPORT:",json.dumps({k:v for k,v in summary.items() if k!="errors"},ensure_ascii=False),flush=True)
if __name__=="__main__":main()
