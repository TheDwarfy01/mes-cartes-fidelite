#!/usr/bin/env python3
"""Independent multilingual recovery from translated taxonomy titles and article galleries.
All results are candidates, not approved photographs. Never use category fallback."""
import collections, hashlib, importlib.util, io, json, re, shutil, sys, time, urllib.request, urllib.parse
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parent.parent
OUT=Path(sys.argv[1]); PRIOR=Path(sys.argv[2])
spec=importlib.util.spec_from_file_location("photo_base",ROOT/"scripts/recherche-photos-complete.py")
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
LANGS=("fr","en","de","es","it","pt","nl","pl","sv")
base.HOSTS.update(f"{lang}.wikipedia.org" for lang in LANGS)
REV="972e2e6b029799b9148c01cc3850d5897832614c"
BAD=r"(?:illustration|diagram|drawing|engraving|herbarium|herbier|map|logo|icon|blason|flag|coat.of.arms|distribution|structure|schema|diagramme|chemical|symbol|pictogram)"
def goodfile(f):
    return isinstance(f,str) and f.lower().endswith((".jpg",".jpeg",".png",".webp")) and not re.search(BAD,f,re.I)
def norm(s):return base.catalogue_key(s.replace("_"," "))
def read_labels():
    bykey=collections.defaultdict(list)
    for domain in ("food","beauty","product","petfood"):
        url=f"https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/{REV}/taxonomies/{domain}/categories.txt"
        req=urllib.request.Request(url,headers={"User-Agent":base.UA})
        with urllib.request.urlopen(req,timeout=45) as f:raw=f.read(40_000_001)
        if len(raw)>40_000_000:raise ValueError("taxonomy too large")
        for block in re.split(r"\n\s*\n",raw.decode("utf-8-sig")):
            labels={}
            for line in block.splitlines():
                m=re.match(r"^([a-z]{2}):\s*(.+)$",line)
                if m and m.group(1) in LANGS:
                    vals=[s.replace(r"\,",",").strip() for s in re.split(r"(?<!\\),",m.group(2))]
                    labels[m.group(1)]=[s for s in vals if 2<=len(s)<=130]
            if labels.get("fr"):bykey[norm(labels["fr"][0])].append(labels)
        print("Translations",domain,len(bykey),flush=True)
    return bykey
def variants(s,lang):
    result=[s]
    if lang in ("fr","en","es","pt") and len(s)>4 and s.endswith("s"):result.append(s[:-1])
    if lang=="fr" and s.endswith("eaux"):result.append(s[:-1])
    return list(dict.fromkeys(result))
def names_for(row,tax,lang):
    blocks=tax.get(norm(row["name"]),[])
    labels=[]
    if len(blocks)==1:labels.extend(blocks[0].get(lang,[])[:2])
    if lang=="fr":labels.insert(0,row["name"])
    return list(dict.fromkeys(v for s in labels for v in variants(s,lang)))[:4]
def get_pages(lang,titles,errors):
    result={}
    for i,batch in enumerate(base.chunks(titles,35)):
        try:
            q=base.api(f"{lang}.wikipedia.org",titles="|".join(batch),prop="pageimages|pageprops|images",piprop="name",pilicense="free",pilimit=50,ppprop="disambiguation",imlimit=500,redirects=1)
            mapping={x["from"]:x["to"] for x in q.get("normalized",[])+q.get("redirects",[])}
            pages={p["title"]:p for p in q.get("pages",[])}
            for t in batch:
                dest=base.resolve(t,mapping);p=pages.get(dest,{})
                if not p or p.get("missing") or "disambiguation" in p.get("pageprops",{}):continue
                primary=p.get("pageimage","")
                files=(["File:"+primary] if goodfile(primary) else [])
                # Namespace 6 means file, regardless of localised namespace spelling.
                for im in p.get("images",[]):
                    f=im.get("title","").split(":",1)[-1]
                    if goodfile(f):files.append("File:"+f)
                files=list(dict.fromkeys(files))
                if files:
                    # Prefer subject-specific filename tokens, not arbitrary logos or illustrations.
                    terms=[w for w in re.findall(r"\w+",norm(dest)) if len(w)>=4]
                    rest=files[1:] if goodfile(primary) else files
                    rest.sort(key=lambda f:-sum(w in norm(f) for w in terms))
                    result[t]={"article":dest,"files":(files[:1]+rest if goodfile(primary) else rest)[:5]}
        except Exception as e:errors.append({"stage":"articles","lang":lang,"batch":i,"error":str(e)})
        if i%50==0:print(lang,"articles",min((i+1)*35,len(titles)),"/",len(titles),"found",len(result),flush=True)
    return result
def get_metadata(files,lang,errors):
    result={}
    for i,batch in enumerate(base.chunks(files,20)):
        try:
            q=base.api("commons.wikimedia.org",titles="|".join(batch),prop="imageinfo",iiprop="url|mime|extmetadata",iiurlwidth=256,iiextmetadatafilter="Artist|LicenseShortName|LicenseUrl|Restrictions",redirects=1)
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
                result[f]={"url":info["thumburl"],"source":info.get("descriptionurl",""),"author":val("Artist"),"license":license,"licenseUrl":val("LicenseUrl")}
        except Exception as e:errors.append({"stage":"commons","lang":lang,"batch":i,"error":str(e)})
    return result
def main():
    report=json.loads((PRIOR/"product-photo-review.json").read_text())
    rows={}
    folder=OUT/"product-photos";folder.mkdir(parents=True,exist_ok=True)
    for k,r in json.loads((PRIOR/"product-photos.json").read_text()).items():
        p=r.get("path","")
        if not re.fullmatch(r"product-photos/[a-f0-9]{20}\.jpg",p) or not (PRIOR/p).is_file():continue
        shutil.copyfile(PRIOR/p,OUT/p);rows[k]=r
    tax=read_labels();errors=[];language_counts={}
    existing={v.get("source"):v for v in rows.values() if v.get("source")}
    def checkpoint():
        categories={}
        for r in report:
            c=categories.setdefault(r["category"],{"total":0,"candidates":0});c["total"]+=1
            if r["status"].startswith("candidate") and r["key"] in rows:c["candidates"]+=1
        summary={"catalogue_total":len(report),"covered_labels":sum(v["candidates"] for v in categories.values()),"unique_photos":len({v["path"] for v in rows.values()}),"visually_validated":0,"languages":language_counts,"categories":categories,"errors":errors}
        base.save_json(OUT/"product-photos.json",rows)
        base.save_json(OUT/"product-photo-review.json",report)
        base.save_json(OUT/"product-photo-report.json",summary)
        print("MULTILINGUAL PHOTO REPORT:",json.dumps({k:v for k,v in summary.items() if k!="errors"},ensure_ascii=False),flush=True)
    for lang in LANGS:
        jobs=[]
        for r in report:
            if r["status"].startswith("candidate") and r["key"] in rows:continue
            if r["key"] in rows:continue # punctuation-normalized collision needs review
            titles=names_for(r,tax,lang)
            if titles:jobs.append((r,titles))
        titles=list(dict.fromkeys(t for _,ts in jobs for t in ts))
        print("Starting",lang,"labels",len(jobs),"titles",len(titles),flush=True)
        pages=get_pages(lang,titles,errors)
        choices=[]
        for r,ts in jobs:
            candidates=[]
            for t in ts:
                p=pages.get(t,{})
                for f in p.get("files",[]):candidates.append((f,t,p["article"]))
            if candidates:choices.append((r,candidates))
        # Prefer first image; fetch metadata for the next candidate only on failure.
        added=0
        remaining=choices
        for rank in range(3):
            selected=[(r,cs) for r,cs in remaining if len(cs)>rank]
            if not selected:break
            files=list(dict.fromkeys(cs[rank][0] for _,cs in selected))
            metadata=get_metadata(files,lang,errors)
            downloaded={}
            for f,meta in metadata.items():
                try:
                    if meta["source"] in existing:downloaded[f]=existing[meta["source"]];continue
                    time.sleep(.15)
                    raw=base.get(meta["url"],2_000_000)
                    with Image.open(io.BytesIO(raw)) as im:
                        im.load()
                        if min(im.size)<80:raise ValueError("tiny image")
                        im.thumbnail((256,256));rgba=im.convert("RGBA")
                        rgb=Image.new("RGB",rgba.size,"white");rgb.paste(rgba,mask=rgba.getchannel("A"))
                        buf=io.BytesIO();rgb.save(buf,format="JPEG",quality=84,optimize=True)
                    data=buf.getvalue();name=hashlib.sha256(data).hexdigest()[:20]+".jpg"
                    (folder/name).write_bytes(data)
                    downloaded[f]={**meta,"path":"product-photos/"+name,"review":"pending","modifications":"Reduced JPEG thumbnail; white background where transparent"}
                    if meta["source"]:existing[meta["source"]]=downloaded[f]
                except Exception as e:errors.append({"stage":"download","file":f,"error":str(e)})
            next_remaining=[]
            for r,cs in selected:
                f,t,article=cs[rank];rec=downloaded.get(f)
                if not rec:next_remaining.append((r,cs));continue
                if r["key"] in rows:continue
                rows[r["key"]]={**rec,"language":lang,"article":article,"method":"multilingual_article_gallery","review":"pending"}
                r.update(status="candidate_multilingual",path=rec["path"],language=lang,article=article,query=t)
                added+=1
            remaining=next_remaining
        language_counts[lang]={"searched_labels":len(jobs),"articles_found":len(pages),"new_candidates":added}
        checkpoint()
if __name__=="__main__":main()
