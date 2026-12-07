#!/usr/bin/env python3
"""Find licensed photograph candidates for every distinct shopping catalogue label.
Research only: never builds or publishes Android. Exact article titles and existing
explicit aliases are allowed; no category or fuzzy fallback. Human review remains
necessary, especially for ambiguous titles and images of plants rather than food.
"""
import collections, hashlib, html, io, json, os, re, shutil, subprocess, sys, time, unicodedata
import urllib.error, urllib.parse, urllib.request
from pathlib import Path
from PIL import Image

ROOT=Path(__file__).resolve().parent.parent
OUT=Path(sys.argv[1])
OUT.mkdir(parents=True,exist_ok=True)
PHOTOS=OUT/"product-photos"
PHOTOS.mkdir(exist_ok=True)
PRIOR=Path(sys.argv[2]) if len(sys.argv)>2 else None
HOSTS={"fr.wikipedia.org","commons.wikimedia.org","upload.wikimedia.org","thumb.wikimedia.org"}
UA="Fidelia/1.0 (https://github.com/TheDwarfy01/mes-cartes-fidelite; offline photo research)"
def key(s):
    return re.sub(r"[^a-z0-9]+"," ", "".join(c for c in unicodedata.normalize("NFD",s.lower()) if not unicodedata.combining(c))).strip()
def catalogue_key(s):
    return re.sub(r"\s+"," ", "".join(c for c in unicodedata.normalize("NFD",s.lower()) if not unicodedata.combining(c)).replace("’","'").replace("‘","'")).strip()
def clean(s):return html.unescape(re.sub(r"<[^>]*>","",str(s or ""))).strip()
def chunks(items,n=40):
    for i in range(0,len(items),n):yield items[i:i+n]
def get(url,limit=5_000_000):
    if urllib.parse.urlparse(url).hostname not in HOSTS:raise ValueError("unexpected host")
    for attempt in range(3):
        try:
            req=urllib.request.Request(url,headers={"User-Agent":UA,"Accept":"*/*"})
            with urllib.request.urlopen(req,timeout=25) as f:
                if urllib.parse.urlparse(f.geturl()).hostname not in HOSTS:raise ValueError("unexpected redirect host")
                data=f.read(limit+1)
                if len(data)>limit:raise ValueError("response too large")
                return data
        except urllib.error.HTTPError as e:
            if e.code not in (429,500,502,503,504) or attempt==2:raise
            retry=e.headers.get("Retry-After","")
            time.sleep(min(120,int(retry)) if retry.isdigit() else 5*(attempt+1))
        except (TimeoutError,urllib.error.URLError):
            if attempt==2:raise
            time.sleep(5*(attempt+1))
def api(host,**args):
    time.sleep(.6)
    result=json.loads(get("https://"+host+"/w/api.php?"+urllib.parse.urlencode(dict(action="query",format="json",formatversion=2,maxlag=5,**args))))
    if "error" in result:raise ValueError(str(result["error"]))
    return result["query"]
def resolve(title,mapping):
    for _ in range(8):
        if title not in mapping:break
        title=mapping[title]
    return title
def save_json(path,value):
    temp=path.with_suffix(".tmp")
    temp.write_text(json.dumps(value,ensure_ascii=False),encoding="utf-8")
    temp.replace(path)
def main():
    catalog_dir=OUT/"catalogue"
    subprocess.run([sys.executable,str(ROOT/"scripts/shopping-catalogue.py"),str(catalog_dir)],check=True)
    seed=json.loads(re.search(r"const shoppingSeed=(\[[^\n]+\]);",(ROOT/"app/src/main/assets/wallet.js").read_text(encoding="utf-8")).group(1))
    expanded=json.loads((catalog_dir/"shopping-expanded.json").read_text())
    unique={}
    for row in seed+expanded:unique.setdefault(catalogue_key(row["name"]),row)
    catalogue=list(unique.values())
    rows={}; report=[]; errors=[]; sources={}
    if PRIOR and (PRIOR/"product-photos.json").exists():
        for k,r in json.loads((PRIOR/"product-photos.json").read_text()).items():
            rel=r.get("path","")
            if not re.fullmatch(r"product-photos/[a-f0-9]{20}\.jpg",rel):continue
            p=PRIOR/rel
            if not p.is_file():continue
            try:
                with Image.open(p) as im:im.verify()
                shutil.copyfile(p,OUT/rel)
                rows[k]={**r,"review":"pending","method":"previous_explicit_mapping"}
            except Exception as e:errors.append(str(e))
    # Keep prior exact curated aliases; use precise article titles for the other labels.
    explicit={}
    original=(ROOT/"scripts/shopping-photos.py").read_text(encoding="utf-8")
    for line in re.search(r'GROUPS = """(.*?)"""',original,re.S).group(1).strip().splitlines():
        names,title=line.split("=",1)
        for n in names.split("|"):explicit[key(n)]=title
    jobs=[]
    for item in catalogue:
        name=item["name"];k=key(name)
        if k in rows:
            report.append({**item,"key":k,"status":"candidate_from_prior"});continue
        if not k:
            report.append({**item,"key":k,"status":"invalid_key"});continue
        title=explicit.get(k,name)
        jobs.append((item,k,title))
    print("Catalogue total:",len(catalogue),"already retrieved:",len(report),"remaining labels:",len(jobs),flush=True)
    titles=list(dict.fromkeys(t for _,_,t in jobs))
    articles={}; title_status={}
    for i,batch in enumerate(chunks(titles)):
        try:
            q=api("fr.wikipedia.org",titles="|".join(batch),prop="pageimages|pageprops",piprop="name",pilicense="free",pilimit=50,ppprop="disambiguation",redirects=1)
            mapping={x["from"]:x["to"] for x in q.get("normalized",[])+q.get("redirects",[])}
            pages={p["title"]:p for p in q.get("pages",[])}
            for t in batch:
                dest=resolve(t,mapping);p=pages.get(dest,{})
                f=p.get("pageimage","")
                if p.get("missing") or not p:title_status[t]="no_exact_article"
                elif "disambiguation" in p.get("pageprops",{}):title_status[t]="ambiguous_article"
                elif not f.lower().endswith((".jpg",".jpeg",".png",".webp")):title_status[t]="no_raster_image"
                elif re.search(r"(?:illustration|diagram|drawing|engraving|herbarium|herbier|map|carte géographique|logo|icon|blason|flag|coat.of.arms)",f,re.I):title_status[t]="possible_non_photo"
                else:articles[t]={"file":"File:"+f,"article":dest,"redirect":t!=dest}
        except Exception as e:
            errors.append({"stage":"article","batch":i,"error":str(e)})
            for t in batch:title_status[t]="article_request_failed"
        if i%20==0:print("Article lookup:",min((i+1)*40,len(titles)),"/",len(titles),"candidates",len(articles),flush=True)
    files=list(dict.fromkeys(v["file"] for v in articles.values()))
    metadata={};file_status={}
    for i,batch in enumerate(chunks(files,20)):
        try:
            q=api("commons.wikimedia.org",titles="|".join(batch),prop="imageinfo",iiprop="url|mime|extmetadata",iiurlwidth=240,iiextmetadatafilter="Artist|LicenseShortName|LicenseUrl|Restrictions",redirects=1)
            mapping={x["from"]:x["to"] for x in q.get("normalized",[])+q.get("redirects",[])}
            pages={p["title"]:p for p in q.get("pages",[])}
            for f in batch:
                p=pages.get(resolve(f,mapping),{})
                info=(p.get("imageinfo") or [{}])[0]
                meta=info.get("extmetadata",{})
                val=lambda k:clean(meta.get(k,{}).get("value",""))
                license=val("LicenseShortName")
                if not re.fullmatch(r"CC BY(?:-SA)? [1-4]\.[05](?: [A-Za-z]+)?|CC0(?: 1\.0)?|Public domain|PDM",license,re.I):
                    file_status[f]="license_not_verified";continue
                if val("Restrictions") or not val("Artist") or not info.get("thumburl") or info.get("mime") not in ("image/jpeg","image/png","image/webp"):
                    file_status[f]="metadata_not_verified";continue
                metadata[f]={"url":info["thumburl"],"source":info.get("descriptionurl",""),"author":val("Artist"),"license":license,"licenseUrl":val("LicenseUrl")}
        except Exception as e:
            errors.append({"stage":"metadata","batch":i,"error":str(e)})
            for f in batch:file_status[f]="metadata_request_failed"
        if i%20==0:print("Metadata lookup:",min((i+1)*20,len(files)),"/",len(files),"eligible",len(metadata),flush=True)
    # Download each unique file once, validate decoding, convert to compact JPEG.
    prior_urls={v.get("source"):v for v in rows.values() if v.get("source")}
    for i,(f,meta) in enumerate(metadata.items()):
        try:
            if meta["source"] in prior_urls:
                sources[f]=prior_urls[meta["source"]];continue
            time.sleep(.15)
            raw=get(meta["url"],2_000_000)
            with Image.open(io.BytesIO(raw)) as im:
                im.load()
                if min(im.size)<80:raise ValueError("tiny image")
                im.thumbnail((240,240))
                rgb=Image.new("RGB",im.size,"white")
                rgba=im.convert("RGBA")
                rgb.paste(rgba,mask=rgba.getchannel("A"))
                buf=io.BytesIO();rgb.save(buf,format="JPEG",quality=84,optimize=True)
            data=buf.getvalue()
            filename=hashlib.sha256(data).hexdigest()[:20]+".jpg"
            (PHOTOS/filename).write_bytes(data)
            sources[f]={**meta,"path":"product-photos/"+filename,"review":"pending","modifications":"Reduced to JPEG thumbnail, white background where transparent"}
        except Exception as e:
            file_status[f]="download_failed";errors.append({"stage":"download","file":f,"error":str(e)})
        if i%100==0:print("Photo downloads:",i+1,"/",len(metadata),"available",len(sources),flush=True)
    # Same image may describe distinct entries; flag for review instead of claiming validation.
    for item,k,t in jobs:
        art=articles.get(t,{})
        f=art.get("file")
        record=sources.get(f)
        if record:
            if k not in rows:rows[k]={**record,"article":art["article"],"method":"explicit_mapping" if k in explicit else "exact_article_title","review":"pending"}
            report.append({**item,"key":k,"status":"candidate","article":art["article"],"redirect":art["redirect"],"path":rows[k]["path"]})
        else:report.append({**item,"key":k,"status":title_status.get(t,file_status.get(f,"not_found"))})
    counts=collections.Counter(r["status"] for r in report)
    categories={}
    for r in report:
        c=categories.setdefault(r["category"],{"total":0,"candidates":0});c["total"]+=1
        if r["status"].startswith("candidate"):c["candidates"]+=1
    summary={"catalogue_total":len(catalogue),"catalogue_processed":len(report),"unique_photos":len({v["path"] for v in rows.values()}),"covered_labels":counts["candidate"]+counts["candidate_from_prior"],"visually_validated":0,"statuses":dict(counts),"categories":categories,"errors":errors,"source_report":json.loads((catalog_dir/"shopping-sources.json").read_text())}
    save_json(OUT/"product-photos.json",rows)
    save_json(OUT/"product-photo-report.json",summary)
    save_json(OUT/"product-photo-review.json",report)
    print("FULL PHOTO REPORT:",json.dumps({k:v for k,v in summary.items() if k!="errors"},ensure_ascii=False),flush=True)
    assert len(report)==len(catalogue), "Incomplete catalogue coverage audit"
    assert not summary["source_report"]["errors"], "Catalogue source incomplete"
    assert len(rows)>0,"No photo candidates"
if __name__=="__main__":main()
