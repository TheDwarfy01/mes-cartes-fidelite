#!/usr/bin/env python3
"""Direct Commons file discovery and limited Openverse discovery; no Android build.
Images are research candidates, not visually approved. Preserve earlier candidates.
"""
import collections, hashlib, importlib.util, io, json, re, shutil, sys, time, urllib.parse
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parent.parent
OUT=Path(sys.argv[1]); PRIOR=Path(sys.argv[2])
spec=importlib.util.spec_from_file_location("multi",ROOT/"scripts/recherche-photos-multilangue.py")
multi=importlib.util.module_from_spec(spec);spec.loader.exec_module(multi)
base=multi.base
base.HOSTS.add("api.openverse.org")
CURATED=[
 ("Balai","File:Traditional broom.jpg","broom"),
 ("Essuie-tout","File:Paper towel.jpg","paper towel"),
 ("Papier toilette","File:A Roll of Toilet Paper.JPG","toilet paper"),
]
ALIASES={"balai":["broom","sweeping broom"],"essuie-tout":["paper towel","kitchen roll"],"papier toilette":["toilet paper roll","toilet tissue"],"sopalin":["paper towel"],"pq":["toilet paper roll"]}
def terms(s):
    return [w for w in re.findall(r"\w+",multi.norm(s)) if len(w)>1]
def phrase_match(label,filename):
    f=re.sub(r"\.(?:jpg|jpeg|png|webp)$","",filename,flags=re.I)
    a=terms(label);b=terms(f.replace("_"," "))
    if not a:return False
    return any(b[i:i+len(a)]==a for i in range(len(b)-len(a)+1))
def query_files(label,errors):
    if not label or len(label)>130:return []
    phrase=label.replace('"',' ').strip()
    if not phrase:return []
    try:
        # File namespace only. Search filenames directly rather than article titles.
        q=base.api("commons.wikimedia.org",list="search",srsearch='intitle:"'+phrase+'"',srnamespace=6,srlimit=8,srprop="")
        return [r["title"] for r in q.get("search",[]) if multi.goodfile(r["title"]) and phrase_match(label,r["title"])]
    except Exception as e:
        errors.append({"stage":"commons_search","label":label,"error":str(e)})
        return []
def main():
    report=json.loads((PRIOR/"product-photo-review.json").read_text())
    folder=OUT/"product-photos";folder.mkdir(parents=True,exist_ok=True)
    rows={};errors=[];external={};checked=0;added=0
    for k,r in json.loads((PRIOR/"product-photos.json").read_text()).items():
        p=r.get("path","")
        if not re.fullmatch(r"product-photos/[a-f0-9]{20}\.jpg",p) or not (PRIOR/p).is_file():continue
        shutil.copyfile(PRIOR/p,OUT/p);rows[k]=r
    tax=multi.read_labels()
    existing={v.get("source"):v for v in rows.values() if v.get("source")}
    def checkpoint():
        categories={}
        for r in report:
            c=categories.setdefault(r["category"],{"total":0,"candidates":0});c["total"]+=1
            if r["status"].startswith("candidate") and r["key"] in rows:c["candidates"]+=1
        d={"catalogue_total":len(report),"covered_labels":sum(v["candidates"] for v in categories.values()),"unique_photos":len({v["path"] for v in rows.values()}),"visually_validated":0,"direct_checked":checked,"direct_added":added,"external_discovery_labels":len(external),"categories":categories,"errors":errors}
        base.save_json(OUT/"product-photos.json",rows)
        base.save_json(OUT/"product-photo-review.json",report)
        base.save_json(OUT/"product-photo-report.json",d)
        base.save_json(OUT/"external-photo-candidates.json",external)
        print("DIRECT PHOTO REPORT:",json.dumps({k:v for k,v in d.items() if k!="errors"},ensure_ascii=False),flush=True)
    def accept(r,f,meta,query,method):
        nonlocal added
        try:
            if meta["source"] in existing:rec=existing[meta["source"]]
            else:
                time.sleep(.15)
                raw=base.get(meta["url"],2_000_000)
                with Image.open(io.BytesIO(raw)) as im:
                    im.load()
                    if min(im.size)<80:raise ValueError("tiny image")
                    im.thumbnail((256,256));rgba=im.convert("RGBA")
                    rgb=Image.new("RGB",(256,256),"white");rgb.paste(rgba,((256-rgba.width)//2,(256-rgba.height)//2),rgba.getchannel("A"))
                    buf=io.BytesIO();rgb.save(buf,format="JPEG",quality=84,optimize=True)
                data=buf.getvalue();name=hashlib.sha256(data).hexdigest()[:20]+".jpg"
                (folder/name).write_bytes(data)
                rec={**meta,"path":"product-photos/"+name,"review":"pending","modifications":"Resized to 256x256 JPEG with white padding"}
                if meta["source"]:existing[meta["source"]]=rec
            was=r["status"].startswith("candidate") and r["key"] in rows
            rows[r["key"]]={**rec,"method":method,"query":query,"review":"pending"}
            r.update(status="candidate_direct",path=rec["path"],query=query)
            if not was:added+=1
            return True
        except Exception as e:errors.append({"stage":"download","file":f,"error":str(e)});return False
    # Manually sourced exact file references from public web search; metadata verified again.
    fixed=multi.get_metadata([f for _,f,_ in CURATED],"direct_examples",errors)
    for n,f,q in CURATED:
        for r in report:
            if multi.norm(r["name"])==multi.norm(n) and f in fixed:
                accept(r,f,fixed[f],q,"web_discovered_commons_file")
    checkpoint()
    missing=[r for r in report if not (r["status"].startswith("candidate") and r["key"] in rows)]
    # Seed catalogue comes first in the existing report? Explicitly prioritise everyday entries.
    seed=json.loads(re.search(r"const shoppingSeed=(\[[^\n]+\]);",(ROOT/"app/src/main/assets/wallet.js").read_text()).group(1))
    priority={multi.norm(x["name"]):i for i,x in enumerate(seed)}
    missing.sort(key=lambda r:(multi.norm(r["name"]) not in priority,priority.get(multi.norm(r["name"]),999999)))
    print("Direct search targets:",len(missing),flush=True)
    for batch in base.chunks(missing,30):
        choices=[]
        for r in batch:
            if r["key"] in rows:continue
            checked+=1
            k=multi.norm(r["name"])
            labels=ALIASES.get(k,[])+multi.names_for(r,tax,"en")+multi.names_for(r,tax,"fr")
            labels=list(dict.fromkeys(labels))
            # At most two direct lookups per label; try exact English title then French.
            query_choices=[]
            for q in labels[:2]:
                files=query_files(q,errors)
                if files:
                    query_choices=[(f,q) for f in files[:3]]
                    break
            if query_choices:choices.append((r,query_choices))
        files=list(dict.fromkeys(f for _,cs in choices for f,_ in cs))
        metadata=multi.get_metadata(files,"commons_direct",errors) if files else {}
        for r,cs in choices:
            for f,q in cs:
                if f in metadata and accept(r,f,metadata[f],q,"commons_filename_search"):break
        checkpoint()
    # Openverse indexes multiple repositories, including Flickr and other collections.
    # Limit anonymous queries; never bypass quotas or download unverified third-party files.
    attempts=0
    for r in missing:
        if r["key"] in rows:continue
        if attempts>=150:break
        labels=ALIASES.get(multi.norm(r["name"]),[])+multi.names_for(r,tax,"en")+multi.names_for(r,tax,"fr")
        if not labels:continue
        q=labels[0];attempts+=1
        try:
            time.sleep(3.2)
            url="https://api.openverse.org/v1/images/?"+urllib.parse.urlencode(dict(q=q,license="cc0,pdm,by,by-sa",category="photograph",mature="false",page_size=5))
            result=json.loads(base.get(url,2_000_000))
            matches=[]
            for item in result.get("results",[]):
                if not phrase_match(q,item.get("title","")):continue
                if item.get("license") not in ("cc0","pdm","by","by-sa"):continue
                matches.append({k:item.get(k) for k in ("id","title","creator","license","license_url","foreign_landing_url","url","provider","source")})
            if matches:external[r["name"]]={"query":q,"review":"verify_original_license_and_subject","candidates":matches}
        except Exception as e:
            errors.append({"stage":"openverse","label":q,"error":str(e)})
            if getattr(e,"code",None)==429:break
        if attempts%10==0:checkpoint()
    checkpoint()
if __name__=="__main__":main()
