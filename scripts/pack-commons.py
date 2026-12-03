"""Accumulate exact identity-linked, public-domain Commons candidates with credits."""
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image

root,out=map(Path,sys.argv[1:3])
records=json.loads((root/'commons-approved.json').read_text())
accepted,images={},{}
if out.is_file():
    with zipfile.ZipFile(out) as z:
        accepted=json.loads(z.read('sources.json'))
        images={r['file']:z.read(r['file']) for r in accepted.values()}
allowed={'public domain','pd-textlogo','pd-text','cc0','cc0 1.0','cc zero'}
added=0
for key,r in records.items():
    if not re.fullmatch(r'Q[1-9][0-9]*',key) or key in accepted: continue
    filename='wm-'+key+'.webp'
    meta=r.get('metadata',{})
    if r.get('file')!=filename or r.get('id')!=key or r.get('source')!='https://www.wikidata.org/wiki/'+key: continue
    if urlsplit(r.get('commons_page','')).hostname!='commons.wikimedia.org' or urlsplit(r.get('image_url','')).hostname!='upload.wikimedia.org': continue
    if meta.get('LicenseShortName','').strip().casefold() not in allowed or meta.get('Copyrighted','').strip().casefold()!='false' or meta.get('AttributionRequired','').strip().casefold()!='false' or meta.get('NonFree','').strip().casefold() in ('true','1','yes') or meta.get('Restrictions','').strip(): continue
    try:
        blob=(root/'commons-icons'/filename).read_bytes()
        if hashlib.sha256(blob).hexdigest()!=r['sha256']: continue
        with Image.open(io.BytesIO(blob)) as img:
            if img.format!='WEBP' or min(img.size)<16 or max(img.size)>128: continue
            img.verify()
    except (OSError,ValueError,KeyError): continue
    accepted[key]=r;images[filename]=blob;added+=1
if added or not out.exists():
    tmp=out.with_suffix('.tmp')
    with zipfile.ZipFile(tmp,'w',compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr('sources.json',json.dumps(accepted,ensure_ascii=False,sort_keys=True))
        for filename,blob in sorted(images.items()): z.writestr(filename,blob)
    tmp.replace(out)
# Keep source, licence and conversion details accessible from the credits page.
lines=['# Logos Wikimedia : sources complémentaires','',
       'Correspondances par identifiant Wikidata exact. Les droits de marque restent réservés.','']
for key,r in sorted(accepted.items()):
    name=str(r.get('name',key)).replace('\n',' ').replace('|',' ').replace('[','(').replace(']',')')
    lines.append('- '+name+' ('+key+'): '+r['commons_page']+' — '+r['license']+'; redimensionnement et conversion WebP.')
Path('docs/LOGOS-AUTO.md').write_text('\n'.join(lines)+'\n')
print(json.dumps({'new_commons':added,'total_commons':len(accepted)}))
