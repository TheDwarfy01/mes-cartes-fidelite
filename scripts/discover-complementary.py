"""Complementary logo research: exact Wikimedia identities; other sources are review-only."""
import argparse
import collections
import hashlib
import importlib.util
import io
import json
import os
import re
import time
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from PIL import Image, ImageOps

spec = importlib.util.spec_from_file_location('favicon_research', Path(__file__).with_name('discover-favicons.py'))
core = importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)

# Only unambiguous exact Wikidata P154 references with machine-readable public
# domain/CC0 signals qualify. Other licences and restrictions require review.
FREE = {'public domain', 'pd-textlogo', 'pd-text', 'cc0', 'cc0 1.0', 'cc zero'}
def eligible(record):
    meta = record.get('metadata', {})
    key = record.get('id', '')
    return bool(re.fullmatch(r'Q[1-9][0-9]*', key)
        and record.get('source') == 'https://www.wikidata.org/wiki/' + key
        and urlsplit(record.get('commons_page', '')).hostname == 'commons.wikimedia.org'
        and urlsplit(record.get('image_url', '')).hostname == 'upload.wikimedia.org'
        and urlsplit(record.get('image_url', '')).scheme == 'https'
        and meta.get('LicenseShortName','').strip().casefold() in FREE
        and meta.get('Copyrighted','').strip().casefold() == 'false'
        and meta.get('AttributionRequired','').strip().casefold() == 'false'
        and meta.get('NonFree','').strip().casefold() not in ('true','1','yes')
        and not meta.get('Restrictions','').strip())

def visual_hash(blob):
    # A perceptual difference hash is an audit aid, not identity proof.
    with Image.open(io.BytesIO(blob)) as img:
        rgba = img.convert('RGBA')
        white = Image.new('RGBA', rgba.size, 'white')
        white.alpha_composite(rgba)
        pixels = list(white.convert('L').resize((9,8), Image.Resampling.LANCZOS).getdata())
    return sum((pixels[y*9+x] > pixels[y*9+x+1]) << (y*8+x) for y in range(8) for x in range(8))

def review_links(row):
    q = row['name'] + ' logo officiel ' + row.get('category','') + (' France' if row.get('fr') else '')
    def link(base, **params):
        return base + '?' + urlencode(params)
    links = {
        'google_images':link('https://www.google.com/search',tbm='isch',q=q),
        'bing_images':link('https://www.bing.com/images/search',q=q),
        'official_site':link('https://www.google.com/search',q=row['name']+' site officiel '+row.get('category','')),
        'commons':link('https://commons.wikimedia.org/w/index.php',search=q, title='Special:MediaSearch',type='image'),
        'google_play':link('https://play.google.com/store/search',q=row['name'],c='apps'),
        'app_store':link('https://www.google.com/search',q=row['name']+' site:apps.apple.com'),
        'social_profiles':link('https://www.google.com/search',q=row['name']+' officiel Instagram Facebook LinkedIn'),
        'group_franchise':link('https://www.google.com/search',q=row['name']+' groupe franchise enseigne logo'),
        'historical_site':link('https://www.google.com/search',q=row['name']+' ancien site officiel logo'),
    }
    if row.get('website'):
        links['archive']=link('https://web.archive.org/web/20250101',url=row['website'])
    return {'id':row['id'],'name':row['name'],'fr':bool(row.get('fr')),'website':row.get('website',''),
            'status':'review_required','links':links}

def brave(query, token, endpoint):
    url='https://api.search.brave.com/res/v1/'+endpoint+'/search?'+urlencode({'q':query,'count':5})
    # Token sent only to the API host; do not follow redirects with credentials.
    class NoRedirect(core.HTTPRedirectHandler):
        def redirect_request(self,*args,**kwargs):
            raise ValueError('Search API redirect rejected')
    req=Request(url,headers={'Accept':'application/json','X-Subscription-Token':token})
    with core.build_opener(NoRedirect()).open(req, timeout=15) as response:
        payload=json.loads(response.read(2*1024*1024))
    items=payload.get('web',{}).get('results',[]) if endpoint=='web' else payload.get('results',[])
    return [{'title':str(x.get('title',''))[:300],'url':str(x.get('url',''))[:2000],
             'image':str((x.get('properties') or {}).get('url',''))[:2000]} for x in items[:5]]

def main(catalogue, out):
    rows=json.loads(catalogue.read_text())
    missing=sorted((r for r in rows if not r.get('logo')),key=lambda r:(not r.get('fr'),r['name'].casefold(),r['id']))
    ids={r['id']:r for r in missing}
    references=json.loads((out/'commons-review.json').read_text())
    grouped=collections.defaultdict(list)
    for record in references:
        if record.get('id') in ids: grouped[record['id']].append(record)
    accepted={}
    folder=out/'commons-icons'
    folder.mkdir(exist_ok=True)
    for key in ids:
        options=grouped.get(key,[])
        if len(options)!=1 or not eligible(options[0]): continue
        record=options[0]
        try:
            final,data=core.fetch(record['image_url'])
            if urlsplit(final).hostname!='upload.wikimedia.org': continue
            blob,size=core.image_bytes(data)
            filename='wm-'+key+'.webp'
            (folder/filename).write_bytes(blob)
            accepted[key]={**record,'original_file':record['file'],'file':filename,'image_url':final,
                'sha256':hashlib.sha256(blob).hexdigest(),'dimensions':list(size),
                'license':record['metadata']['LicenseShortName'],'status':'exact_identity_public_domain_candidate',
                'changes':'Redimensionnement et conversion WebP; marques de leurs propriétaires.'}
        except Exception as exc:
            print('Commons candidate skipped:',key,type(exc).__name__)
    (out/'commons-approved.json').write_text(json.dumps(accepted,ensure_ascii=False,indent=2))
    candidates=json.loads((out/'candidates.json').read_text())
    unresolved=[review_links(r) for r in missing if r['id'] not in accepted]
    token=os.environ.get('BRAVE_SEARCH_API_KEY','') if os.environ.get('BRAVE_SEARCH_ENABLED')=='true' else ''
    # Explicit opt-in; max 40 requests per run. Results are never auto-imported.
    if token:
        for record in unresolved[:20]:
            try:
                query=record['name']+' logo officiel'+(' France' if record['fr'] else '')
                record['brave_web']=brave(query,token,'web')
                time.sleep(1)
                record['brave_images']=brave(query,token,'images')
                time.sleep(1)
            except Exception as exc:
                print('Search API paused:',type(exc).__name__)
                break
    (out/'complementary-review.json').write_text(json.dumps(unresolved,ensure_ascii=False,indent=2))
    hashes=[]
    for key,item in candidates.items():
        try:
            blob=(out/'icons'/item['file']).read_bytes()
            hashes.append((key,core.domain(item['website']),visual_hash(blob)))
        except Exception: continue
    for key,item in accepted.items():
        hashes.append((key,core.domain(item.get('website','')) or key,visual_hash((folder/item['file']).read_bytes())))
    duplicates=[]
    for i,(key,host,h) in enumerate(hashes):
        for other,other_host,k in hashes[:i]:
            if host!=other_host and (h^k).bit_count()<=3:
                duplicates.append({'first':key,'second':other,'distance':(h^k).bit_count(),'status':'review_required'})
    (out/'visual-duplicate-review.json').write_text(json.dumps(duplicates,indent=2))
    summary={'exact_commons_candidates':len(accepted),'fr_commons_candidates':sum(bool(ids[k].get('fr')) for k in accepted),
             'other_sources_review':len(unresolved),'visual_similarity_flags':len(duplicates),'external_api_enabled':bool(token)}
    (out/'complementary-summary.json').write_text(json.dumps(summary,indent=2))
    print('COMPLEMENTARY RESEARCH:',json.dumps(summary))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('catalogue',type=Path);p.add_argument('out',type=Path)
    a=p.parse_args();main(a.catalogue,a.out)
