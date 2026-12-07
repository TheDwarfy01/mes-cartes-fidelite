#!/usr/bin/env python3
"""Prepare all shopping thumbnail prompts, then optionally generate on a local GPU.
No paid API, no Android build, no publication. Generated illustrations require review.
Usage:
  python scripts/generate-product-thumbnails.py prepare prior-photos/product-photo-review.json thumbnail-plan
  python scripts/generate-product-thumbnails.py generate thumbnail-plan --model /path/to/FLUX.1-schnell --limit 20
  python scripts/generate-product-thumbnails.py generate thumbnail-plan --model /path/to/FLUX.1-schnell
"""
import argparse, collections, hashlib, json, os, re, sys, unicodedata, urllib.request
from pathlib import Path
REV="972e2e6b029799b9148c01cc3850d5897832614c"
def key(s):
    return re.sub(r"\s+"," ", "".join(c for c in unicodedata.normalize("NFD",s.lower()) if not unicodedata.combining(c)).replace("’","'").replace("‘","'")).strip()
def translations():
    rows=collections.defaultdict(set)
    for domain in ("food","beauty","product","petfood"):
        url=f"https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/{REV}/taxonomies/{domain}/categories.txt"
        try:
            req=urllib.request.Request(url,headers={"User-Agent":"Fidelia thumbnail preparation"})
            with urllib.request.urlopen(req,timeout=40) as f:raw=f.read(40_000_001)
            if len(raw)>40_000_000:raise ValueError("taxonomy too large")
            for block in re.split(r"\n\s*\n",raw.decode("utf-8-sig")):
                labels={}
                for line in block.splitlines():
                    m=re.match(r"^(fr|en):\s*(.+)$",line)
                    if m:labels[m.group(1)]=re.split(r"(?<!\\),",m.group(2),maxsplit=1)[0].replace(r"\,",",").strip()
                if labels.get("fr") and labels.get("en"):rows[key(labels["fr"])].add(labels["en"])
        except Exception as e:print("Translation unavailable:",domain,str(e),file=sys.stderr)
    return rows
def write(path,value):
    tmp=path.with_suffix(".tmp");tmp.write_text(json.dumps(value,ensure_ascii=False),encoding="utf-8");tmp.replace(path)
def prepare(args):
    out=Path(args.output);out.mkdir(parents=True,exist_ok=True)
    records=json.loads(Path(args.catalogue).read_text(encoding="utf-8"))
    labels=translations();jobs=[];seen=set()
    covered=0
    for r in records:
        name=r["name"];category=r["category"];k=key(name)
        if k in seen:continue
        seen.add(k)
        if args.missing_only and str(r.get("status","")).startswith("candidate"):
            covered+=1;continue
        english=labels.get(k,set())
        subject=next(iter(english)) if len(english)==1 else name
        ident=hashlib.sha256(k.encode()).hexdigest()[:20]
        prompt=f"Photorealistic generic retail product catalogue photograph of {subject} (French name: {name}; category: {category}). One representative item or natural small serving when appropriate, centered isolated on pure white background, complete object visible, soft even studio lighting, realistic material and texture, neutral generic unbranded presentation. No readable text, no labels, no logos, no people, no watermark, no frame. Precisely depict the named product, not just its category. Square composition."
        jobs.append({"id":ident,"name":name,"category":category,"english":subject if subject!=name else None,"prompt":prompt,"seed":int(ident[:8],16),"path":"product-photos/"+ident+".jpg","review":"pending","source_type":"generated","width":256,"height":256})
    for i,j in enumerate(jobs):
        j.update(batch=i//500+1,cell=i%500,row=(i%500)//25,column=(i%500)%25)
    write(out/"generation-plan.json",jobs)
    batches=[{"batch":i//500+1,"count":len(jobs[i:i+500]),"first":i,"products":[j["id"] for j in jobs[i:i+500]]} for i in range(0,len(jobs),500)]
    write(out/"batch-manifest.json",batches)
    write(out/"generation-report.json",{"planned":len(jobs),"catalogue_total":len(seen),"prior_candidates":covered,"batches":len(batches),"english_labels":sum(bool(j["english"]) for j in jobs),"generated":0,"visually_validated":0,"size":[256,256]})
    print("THUMBNAIL PLAN:",len(jobs),"distinct product prompts;",sum(bool(j["english"]) for j in jobs),"with English label; 0 generated",flush=True)
def generate(args):
    import torch
    from PIL import Image,ImageOps
    from diffusers import FluxPipeline
    if not torch.cuda.is_available():raise SystemExit("CUDA GPU required; no paid external API will be called.")
    out=Path(args.output);jobs=json.loads((out/"generation-plan.json").read_text())
    folder=out/"product-photos";folder.mkdir(exist_ok=True)
    state_path=out/"generated-candidates.json"
    state=json.loads(state_path.read_text()) if state_path.exists() else {}
    if args.batch is not None:
        if args.batch<1:raise SystemExit("Batch must be >=1")
        selected=[j for j in jobs if j.get("batch")==args.batch]
        if not selected:raise SystemExit("Batch does not exist")
    else:selected=jobs[args.offset:args.offset+args.limit] if args.limit else jobs[args.offset:]
    pending=[]
    for j in selected:
        p=out/j["path"]
        if j["id"] in state and p.is_file():
            try:
                with Image.open(p) as im:
                    assert im.size==(256,256);im.verify()
                continue
            except Exception:pass
        pending.append(j)
    if not pending:return
    pipe=FluxPipeline.from_pretrained(args.model,torch_dtype=torch.bfloat16,local_files_only=True)
    pipe.enable_model_cpu_offload()
    failures=[]
    for i,j in enumerate(pending):
        try:
            result=pipe(j["prompt"],height=512,width=512,guidance_scale=0.0,num_inference_steps=4,max_sequence_length=256,generator=torch.Generator("cpu").manual_seed(j["seed"])).images[0]
            img=ImageOps.fit(result.convert("RGB"),(256,256),method=Image.Resampling.LANCZOS)
            path=out/j["path"];tmp=path.with_suffix(".tmp")
            img.save(tmp,format="JPEG",quality=86,optimize=True)
            with Image.open(tmp) as check:assert check.size==(256,256);check.verify()
            tmp.replace(path)
            state[j["id"]]={**j,"model":args.model,"review":"pending","sha256":hashlib.sha256(path.read_bytes()).hexdigest()}
            write(state_path,state)
        except Exception as e:failures.append({"id":j["id"],"error":str(e)})
        if i%10==0 or i+1==len(pending):
            write(out/"generation-report.json",{"planned":len(jobs),"generated":len(state),"visually_validated":0,"failures":failures,"size":[256,256]})
            print("Generated:",len(state),"/",len(jobs),flush=True)
    print("Generated candidates require visual review before packaging.",flush=True)
def sheets(args):
    from PIL import Image,ImageDraw
    out=Path(args.output)
    jobs=json.loads((out/"generation-plan.json").read_text())
    state_path=out/"generated-candidates.json"
    state=json.loads(state_path.read_text()) if state_path.exists() else {}
    target=out/"contact-sheets";target.mkdir(exist_ok=True)
    stats=[]
    for offset in range(0,len(jobs),500):
        batch=jobs[offset:offset+500];number=offset//500+1
        if args.batch is not None and number!=args.batch:continue
        sheet=Image.new("RGB",(6400,5120),"white")
        draw=ImageDraw.Draw(sheet);complete=0;cells=[]
        for i,j in enumerate(batch):
            x=(i%25)*256;y=(i//25)*256
            path=out/j["path"];valid=False
            if j["id"] in state and path.is_file():
                try:
                    with Image.open(path) as im:
                        im.load()
                        if im.size!=(256,256):raise ValueError("Invalid thumbnail dimensions")
                        if hashlib.sha256(path.read_bytes()).hexdigest()!=state[j["id"]]["sha256"]:raise ValueError("Hash mismatch")
                        sheet.paste(im.convert("RGB"),(x,y));valid=True;complete+=1
                except Exception:pass
            if not valid:
                draw.rectangle((x+1,y+1,x+254,y+254),outline="#d5d5d5",width=2)
                draw.text((x+12,y+12),str(i+1),fill="#666666")
            cells.append({"cell":i+1,"row":i//25,"column":i%25,"id":j["id"],"name":j["name"],"path":j["path"],"generated":valid})
        if complete or args.include_empty:
            sheet.save(target/f"batch-{number:03d}.jpg",quality=90,optimize=True)
        write(target/f"batch-{number:03d}.json",cells)
        stats.append({"batch":number,"planned":len(batch),"generated":complete})
    write(target/"sheet-report.json",stats)
    print("SHEETS:",len(stats),"batches;",sum(x["generated"] for x in stats),"generated images",flush=True)
def main():
    parser=argparse.ArgumentParser()
    sub=parser.add_subparsers(dest="cmd",required=True)
    p=sub.add_parser("prepare");p.add_argument("catalogue");p.add_argument("output");p.add_argument("--missing-only",action="store_true")
    g=sub.add_parser("generate");g.add_argument("output");g.add_argument("--model",required=True,help="Local FLUX.1-schnell model directory; downloaded and licensed by operator")
    g.add_argument("--offset",type=int,default=0);g.add_argument("--limit",type=int,default=0);g.add_argument("--batch",type=int)
    sh=sub.add_parser("sheets");sh.add_argument("output");sh.add_argument("--batch",type=int);sh.add_argument("--include-empty",action="store_true")
    args=parser.parse_args()
    if args.cmd=="prepare":prepare(args)
    elif args.cmd=="generate":generate(args)
    else:sheets(args)
if __name__=="__main__":main()
