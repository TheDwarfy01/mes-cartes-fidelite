"""Discover candidate links on declared official merchant sites. Review before packaging."""
import argparse, concurrent.futures, ipaddress, json, re, socket, unicodedata
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, urlunsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler
from urllib.robotparser import RobotFileParser

AGENT = "WalletCatalogueResearch"
MAX_BYTES = 2*1024*1024

def host(url):
    return (urlsplit(url).hostname or '').lower().removeprefix('www.')

def checked(url, origin):
    p = urlsplit(url)
    if p.scheme != 'https' or not p.hostname or p.username or p.password or p.port not in (None,443) or host(url)!=origin:
        raise ValueError('Not an official same-host HTTPS URL')
    if not all(ipaddress.ip_address(a[4][0]).is_global for a in socket.getaddrinfo(p.hostname,443,type=socket.SOCK_STREAM)):
        raise ValueError('Non-public address')
    return url

class Redirects(HTTPRedirectHandler):
    max_redirections=3
    def __init__(self, origin): self.origin=origin
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        return super().redirect_request(req,fp,code,msg,headers,checked(newurl,self.origin))

def fetch(url, origin, mime):
    req=Request(checked(url,origin),headers={'User-Agent':AGENT+'/1.0','Accept':mime})
    with build_opener(ProxyHandler({}),Redirects(origin)).open(req,timeout=6) as r:
        if r.headers.get_content_type() not in mime.split(','):
            raise ValueError('Unexpected content type')
        data=r.read(MAX_BYTES+1)
        if len(data)>MAX_BYTES: raise ValueError('Too large')
        return r.geturl(),data.decode(r.headers.get_content_charset() or 'utf-8',errors='replace')

def normalize(s):
    return ''.join(c for c in unicodedata.normalize('NFKD',s.casefold()) if not unicodedata.combining(c))

CAT=re.compile(r'\b(catalogues?|prospectus|leaflets?|flyers?|weekly ads?|wochenprospekt|angebote prospekt|folletos?|volantini|folders?)\b')
PROMO=re.compile(r'\b(promotions?|promos?|offres du moment|offres de la semaine|bons plans|weekly deals?|special offers?|offers?|angebote|ofertas|offerte)\b')
BAD=re.compile(r'\b(newsletter|conditions|terms|emploi|career|recrutement|contact|faq|archive|privacy|confidentialite|cookies|supplier|professionnel|prochainement)\b')

class Page(HTMLParser):
    def __init__(self):
        super().__init__();self.links=[];self.href=None;self.parts=[];self.heading=False;self.headings=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        if tag=='a':
            self.href=a.get('href');self.parts=[a.get('aria-label') or '',a.get('title') or '']
        if tag in ('title','h1'): self.heading=True
    def handle_data(self,data):
        if self.href: self.parts.append(data)
        if self.heading:self.headings.append(data)
    def handle_endtag(self,tag):
        if tag=='a' and self.href:
            self.links.append((self.href,' '.join(self.parts)));self.href=None;self.parts=[]
        if tag in ('title','h1'): self.heading=False

def scan(site):
    origin=host(site)
    # Respect robots rules; skip when they cannot be retrieved or parsed safely.
    p=urlsplit(site);root=urlunsplit((p.scheme,p.netloc,'/','',''))
    robots=RobotFileParser()
    try:
        _,rules=fetch(urljoin(root,'robots.txt'),origin,'text/plain')
        robots.parse(rules.splitlines())
        if not robots.can_fetch(AGENT,site):return {}
    except Exception:return {}
    final,html=fetch(site,origin,'text/html,application/xhtml+xml')
    page=Page();page.feed(html)
    candidates={}
    for href,label in page.links:
        url=urljoin(final,href)
        p=urlsplit(url)
        # No tracking parameters, product-specific URLs, fragments or downloadable catalogues.
        if p.query or p.fragment or p.path.lower().endswith(('.pdf','.zip','.jpg','.png')) or len(url)>400:continue
        if host(url)!=origin or p.scheme!='https' or url.rstrip('/')==final.rstrip('/') or p.path in ('','/'):continue
        text=normalize(label).strip()
        if BAD.search(text):continue
        kind='catalogue' if CAT.search(text) else 'promotion' if PROMO.search(text) else None
        if not kind or not robots.can_fetch(AGENT,url):continue
        candidates.setdefault(kind,[]).append((len(p.path),url,text[:180]))
    result={}
    for kind,links in candidates.items():
        pattern=CAT if kind=='catalogue' else PROMO
        for _,url,label in sorted(set(links))[:2]:
            try:
                actual,html=fetch(url,origin,'text/html,application/xhtml+xml')
                if actual.rstrip('/')==final.rstrip('/') or not robots.can_fetch(AGENT,actual):continue
                target=Page();target.feed(html)
                heading=normalize(' '.join(target.headings))
                if not pattern.search(heading) or BAD.search(heading):continue
                result[kind]={'url':actual,'anchor':label,'title':heading[:300]}
                break
            except Exception:continue
    return result

def main():
    p=argparse.ArgumentParser();p.add_argument('catalogue',type=Path);p.add_argument('out',type=Path);p.add_argument('--limit',type=int,default=0);p.add_argument('--fr-only',action='store_true');args=p.parse_args()
    rows=json.loads(args.catalogue.read_text())
    eligible=[r for r in rows if r.get('website') and (not r.get('catalogue') or not r.get('promotion')) and (r.get('fr') or not args.fr_only)]
    eligible.sort(key=lambda r:(not r.get('fr'),r['name']))
    if args.limit:eligible=eligible[:args.limit]
    groups={}
    for r in eligible:groups.setdefault(r['website'],[]).append(r)
    result={};failed=[]
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        futures={pool.submit(scan,site):group for site,group in groups.items()}
        for f in concurrent.futures.as_completed(futures):
            group=futures[f]
            try:found=f.result()
            except Exception:found={}
            for r in group:
                links={k:v for k,v in found.items() if not r.get(k)}
                if links:result[r['id']]={'name':r['name'],'website':r['website'],'fr':r.get('fr',False),'status':'candidate_unreviewed','links':links}
                else:failed.append({'id':r['id'],'name':r['name']})
    args.out.mkdir(parents=True,exist_ok=True)
    summary={'attempted':len(eligible),'candidate_brands':len(result),'catalogue_candidates':sum('catalogue' in x['links'] for x in result.values()),'promotion_candidates':sum('promotion' in x['links'] for x in result.values()),'not_found_or_skipped':len(failed)}
    for name,obj in [('summary',summary),('candidates',result),('not-found',failed)]:
        (args.out/(name+'.json')).write_text(json.dumps(obj,ensure_ascii=False,indent=2))
    print(json.dumps(summary))
if __name__=='__main__':main()
