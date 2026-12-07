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
    for r in records:
        name=r["name"];category=r["category"];k=key(name)
        if k in seen:continue
        seen.add(k)
        english=labels.get(k,set())
        subject=next(iter(english)) if len(english)==1 else name
        ident=hashlib.sha256(k.encode()).hexdigest()[:20]
        prompt=f"Photorealistic generic retail product catalogue photograph of {subject} (French name: {name}; category: {category}). One representative item or natural small serving when appropriate, centered isolated on pure white background, complete object visible, soft even studio lighting, realistic material and texture, neutral generic unbranded presentation. No readable text, no labels, no logos, no people, no watermark, no frame. Precisely depict the named product, not just its category. Square composition."
        jobs.append({"id":ident,"name":name,"category":category,"english":subject if subject!=name else None,"prompt":prompt,"seed":int(ident[:8],16),"path":"product-photos/"+ident+".jpg","review":"pending","source_type":"generated","width":256,"height":256})
    write(out/"generation-plan.json",jobs)
    write(out/"generation-report.json",{"planned":len(jobs),"english_labels":sum(bool(j["english"]) for j in jobs),"generated":0,"visually_validated":0,"size":[256,256]})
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
    selected=jobs[args.offset:args.offset+args.limit] if args.limit else jobs[args.offset:]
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
def main():
    parser=argparse.ArgumentParser()
    sub=parser.add_subparsers(dest="cmd",required=True)
    p=sub.add_parser("prepare");p.add_argument("catalogue");p.add_argument("output")
    g=sub.add_parser("generate");g.add_argument("output");g.add_argument("--model",required=True,help="Local FLUX.1-schnell model directory; downloaded and licensed by operator")
    g.add_argument("--offset",type=int,default=0);g.add_argument("--limit",type=int,default=0)
    args=parser.parse_args()
    if args.cmd=="prepare":prepare(args)
    else:generate(args)
if __name__=="__main__":main()
