"""Find missing official-site favicon candidates; no licence is inferred."""
import argparse
import concurrent.futures
import hashlib
import io
import ipaddress
import json
import socket
import unicodedata
import warnings
import threading
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, urlencode
from urllib.request import Request, build_opener, HTTPRedirectHandler
from PIL import Image, ImageOps, ImageChops
from defusedxml.ElementTree import fromstring
from cairosvg.surface import PNGSurface

TRACE = threading.local()
def trace(stage, url, result):
    if getattr(TRACE, 'enabled', False):
        print('KYRIAD ICON TRACE:', json.dumps({'stage':stage,'url':url,'result':str(result)[:350]}, ensure_ascii=False), flush=True)

MAX_BYTES = 2 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 4_000_000

def checked(url):
    p = urlsplit(url)
    if p.scheme != 'https' or not p.hostname or p.username or p.password or p.port not in (None, 443):
        raise ValueError('HTTPS public website required')
    for info in socket.getaddrinfo(p.hostname, 443, type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(info[4][0]).is_global:
            raise ValueError('Non-public address')
    return url

class Redirects(HTTPRedirectHandler):
    max_redirections = 4
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, checked(newurl))

def fetch(url):
    try:
        return fetch_resource(url)
    except Exception as exc:
        trace('download-error',url,type(exc).__name__+': '+str(exc))
        raise

def fetch_resource(url):
    req = Request(checked(url), headers={'User-Agent': 'WalletIconResearch/1.0 (github.com/TheDwarfy01/mes-cartes-fidelite)', 'Accept': '*/*', 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.7'})
    with build_opener(Redirects()).open(req, timeout=5) as r:
        data = r.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError('Resource too large')
        trace('download',url,{'status':r.status,'final':r.geturl(),'type':r.headers.get('Content-Type'),'bytes':len(data)})
        return r.geturl(), data

def fetch_wikimedia_metadata(url):
    """Retry rate-limited metadata requests; never treat HTTP 429 as no logo."""
    from urllib.error import HTTPError
    from email.utils import parsedate_to_datetime
    from datetime import datetime, timezone
    from time import sleep
    for attempt in range(5):
        try:
            return fetch(url)
        except HTTPError as exc:
            if exc.code not in (429, 503) or attempt == 4:
                raise
            delay = 15 * (2 ** attempt)
            retry_after = exc.headers.get('Retry-After', '').strip()
            if retry_after:
                try:
                    wait = float(retry_after)
                except ValueError:
                    try:
                        wait = (parsedate_to_datetime(retry_after) - datetime.now(timezone.utc)).total_seconds()
                    except (ValueError, TypeError, OverflowError):
                        wait = 0
                delay = max(delay, wait)
            # Do not retry sooner than the requested server cooldown.
            if delay > 120:
                raise
            print('WIKIMEDIA RATE LIMIT:', exc.code, 'retry in', round(delay), 'seconds', flush=True)
            sleep(delay)


class Icons(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.manifests = []
        self.logos = []
        self.base = None
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        rel = (a.get('rel') or '').lower().split()
        href = a.get('href')
        if tag == 'base' and href and not self.base:
            self.base = href
        if tag == 'link' and href and ('icon' in rel or 'apple-touch-icon' in rel or 'apple-touch-icon-precomposed' in rel):
            self.links.append((0 if any('apple-touch' in x for x in rel) else 1, href))
        if tag == 'link' and href and 'manifest' in rel:
            self.manifests.append(href)
        if tag == 'link' and href and 'mask-icon' in rel:
            self.links.append((2, href))
        if tag == 'img':
            src = a.get('src') or a.get('data-src') or a.get('data-lazy-src')
            alt = (a.get('alt') or '').lower()
            identity = ' '.join((alt,a.get('class') or '',a.get('id') or '',a.get('title') or '')).lower()
            if src and ('logo' in identity or 'logo' in urlsplit(src).path.lower()):
                self.logos.append(src)
                for candidate in (a.get('srcset') or a.get('data-srcset') or '').split(',')[:4]:
                    parts=candidate.strip().split()
                    if parts and not parts[0].startswith('data:'):
                        self.logos.append(parts[0])
        if tag == 'meta' and a.get('property','').lower() in ('og:logo','og:icon') and a.get('content'):
            self.logos.append(a['content'])

def reject_svg_resource(*args, **kwargs):
    raise ValueError('External SVG resources disabled')

def image_bytes(data):
    if data.lstrip().startswith(b'<'):
        root = fromstring(data)
        if root.tag not in ('svg', '{http://www.w3.org/2000/svg}svg'):
            raise ValueError('Not SVG')
        if len(list(root.iter())) > 1500:
            raise ValueError('Complex SVG')
        data = PNGSurface.convert(bytestring=data, output_width=128,
                                  output_height=128, unsafe=False,
                                  url_fetcher=reject_svg_resource)
    with warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data)) as raw:
            img = ImageOps.exif_transpose(raw).convert('RGBA')
            if min(img.size) < 16 or img.getbbox() is None:
                raise ValueError('Empty or tiny icon')
            if all(low == high for low, high in img.getextrema()):
                raise ValueError('Uniform icon')
            img.thumbnail((128, 128), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, 'WEBP', quality=88)
            return out.getvalue(), img.size

PRIORITY = {'atol', 'atollesopticiens', 'atolopticiens', 'atolmonopticien', 'arkose', 'aromazone', '8ahuit', 'acaiconcept', 'kyriad', 'futuroscope', 'essoexpress', 'zarahome', 'zenith', 'zilli', 'u', 'uexpress', 'typo', 'bonjourdrink'}
ALTERNATE = {
    'atol.fr': ['https://magasins.atol.fr/', 'https://atol.fr/'],
    'arkose.com': ['https://www.arkose.com/'],
    'aroma-zone.com': ['https://aroma-zone.com/'],
    'kyriad.com': ['https://www.kyriad.com/fr-fr/', 'https://www.kyriad.com/fr-fr/kyriad/', 'https://www.kyriad.com/en-us/'],
    'acaiconcept.com': ['https://franquiaacaiconcept.com.br/', 'https://acaiconcept.com/country/brasil/'],
}

def domain(site):
    return (urlsplit(site).hostname or '').lower().removeprefix('www.')

# A provider's negative-control icon is independent of the requested domain.
# Cache successful controls, but never cache a temporary outage or rate limit.
from functools import lru_cache
from urllib.error import HTTPError

@lru_cache(maxsize=4)
def index_control(control):
    try:
        _, data = fetch(control)
    except HTTPError as exc:
        if exc.code in (404, 410):
            # The provider reports a missing domain as an HTTP error, not an image.
            return None
        raise
    blob, _ = image_bytes(data)
    return blob

def indexed_icon(site):
    # Fallback candidates from a favicon index, NOT proof of ownership or licence.
    host = urlsplit(site).hostname
    if not host:
        return None
    for service, control in (
        ('https://www.google.com/s2/favicons?' + urlencode({'domain':host,'sz':128}),
         'https://www.google.com/s2/favicons?' + urlencode({'domain':'wallet-icon-control.invalid','sz':128})),
        ('https://icons.duckduckgo.com/ip3/' + host + '.ico',
         'https://icons.duckduckgo.com/ip3/wallet-icon-control.invalid.ico'),
    ):
        try:
            final, data = fetch(service)
            blob, size = image_bytes(data)
            if min(size) < 32:
                trace('index-rejected',service,'smaller than 32 pixels: '+str(size))
                continue
            try:
                default_blob = index_control(control)
                if default_blob is not None and blob == default_blob:
                    trace('index-rejected',service,'matches generic control icon')
                    continue
            except Exception as exc:
                trace('index-control-error',control,type(exc).__name__+': '+str(exc))
                # Unknown control status: fail closed; try the next provider.
                continue
            trace('index-candidate',service,size)
            return final, blob, 'indexed-favicon-unreviewed', size
        except Exception as exc:
            trace('index-error',service,type(exc).__name__+': '+str(exc))
            continue
    return None


def discover_direct(site):
    root = site
    links = []
    logos = []
    try:
        root, html = fetch(site)
        parser = Icons()
        parser.feed(html.decode('utf-8', errors='replace'))
        base = urljoin(root, parser.base) if parser.base else root
        links = [(urljoin(base, href), 'html-icon') for _, href in sorted(parser.links)]
        logos = [(urljoin(base, href), 'html-logo') for href in parser.logos[:6]]
        for href in parser.manifests[:2]:
            try:
                manifest_url, body = fetch(urljoin(base, href))
                manifest = json.loads(body)
                for icon in manifest.get('icons', [])[:15]:
                    if icon.get('src'):
                        links.append((urljoin(manifest_url, icon['src']), 'manifest-icon'))
            except Exception:
                continue
    except Exception:
        pass
    links += [(urljoin(root, '/' + path), 'root-icon') for path in (
        'apple-touch-icon.png', 'apple-touch-icon-precomposed.png',
        'favicon.ico', 'favicon.svg', 'favicon.png', 'favicon-32x32.png',
        'favicon-96x96.png', 'android-chrome-192x192.png',
        'assets/favicon.ico', 'assets/favicon.svg', 'images/favicon.ico',
        'static/favicon.ico', 'static/favicon.svg', 'favicon/favicon.ico', 'favicon/favicon.svg',
        'favicon/apple-touch-icon.png', 'favicon/favicon-32x32.png', 'site.webmanifest',
        'logo.svg', 'logo.png', 'assets/logo.svg', 'images/logo.svg', 'img/logo.svg', 'static/logo.svg')]
    candidates = []
    seen = set()
    for url, kind in (logos + links)[:60]:
        if url in seen:
            continue
        seen.add(url)
        try:
            final, data = fetch(url)
            blob, size = image_bytes(data)
            # Prefer a readable brand logo over a generic site icon, subject to review.
            score = (kind == 'html-logo' and max(size) >= 96, min(size) >= 64, min(size), size[0]*size[1])
            candidates.append((score, final, blob, kind, size))
            trace('direct-candidate',url,{'kind':kind,'size':size})
            if min(size) >= 96 and kind in ('html-icon', 'manifest-icon'):
                break
        except Exception as exc:
            trace('image-error',url,type(exc).__name__+': '+str(exc))
            continue
    if not candidates:
        return None
    _, url, blob, kind, size = max(candidates, key=lambda x: x[0])
    return url, blob, kind, size

def discover(site):
    TRACE.enabled = domain(site) == 'kyriad.com'
    direct = discover_direct(site)
    if direct:
        return direct
    # Like a website icon service, try the origin and conventional www/bare
    # host variants rather than depending on the exact landing page URL.
    parsed = urlsplit(site)
    origin = parsed._replace(path='/', query='', fragment='').geturl()
    host = parsed.hostname or ''
    alternates = list(ALTERNATE.get(domain(site), []))
    if origin.rstrip('/') != site.rstrip('/'):
        alternates.append(origin)
    if host.startswith('www.'):
        alternates.append('https://' + host[4:] + '/')
    elif host.count('.') == 1:
        alternates.append('https://www.' + host + '/')
    for alternate in dict.fromkeys(alternates):
        if alternate.rstrip('/') == site.rstrip('/'):
            continue
        result = discover_direct(alternate)
        if result:
            return result
    return indexed_icon(site)

def fold(s):
    return ''.join(c for c in unicodedata.normalize('NFKD', s.casefold()) if c.isalnum())

# Match existing Wikidata IDs only: never guess a website from a brand's name.
def wikidata_fallback(rows, out):
    import re
    from time import sleep
    known = {r['id']: r for r in rows if re.fullmatch(r'Q[1-9][0-9]*',r['id'])}
    ids = sorted(known, key=lambda x: (not known[x].get('fr'),x))
    sites, logo_refs, errors = {}, {}, []
    for pos in range(0,len(ids),25):
        batch = ids[pos:pos+25]
        url = 'https://www.wikidata.org/w/api.php?' + urlencode({
            'action':'wbgetentities','ids':'|'.join(batch),'props':'claims',
            'format':'json','maxlag':5})
        try:
            _, raw = fetch_wikimedia_metadata(url)
            data = json.loads(raw)
            if 'error' in data:
                raise ValueError(str(data['error'])[:200])
            for key, entity in data.get('entities',{}).items():
                if key not in known or entity.get('id') != key:
                    continue
                claims = entity.get('claims',{})
                def values(prop):
                    statements = [v for v in claims.get(prop,[]) if v.get('rank') != 'deprecated']
                    if any(v.get('rank')=='preferred' for v in statements):
                        statements = [v for v in statements if v.get('rank')=='preferred']
                    return [v.get('mainsnak',{}).get('datavalue',{}).get('value') for v in statements]
                if not known[key].get('website'):
                    options = []
                    for val in values('P856'):
                        if isinstance(val,str):
                            try:
                                parsed=urlsplit(val)
                                if parsed.scheme=='https' and parsed.hostname and not parsed.username and not parsed.password and parsed.port in (None,443):
                                    options.append(val)
                                elif parsed.scheme=='http' and parsed.hostname and not parsed.username and not parsed.password and parsed.port in (None,80):
                                    # Upgrade only the exact Wikidata-declared host, and verify HTTPS responds.
                                    secure=parsed._replace(scheme='https',netloc=parsed.hostname).geturl()
                                    try:
                                        final,_=fetch(secure)
                                        if domain(final)==domain(secure):
                                            options.append(secure)
                                    except Exception:
                                        pass
                            except ValueError:
                                pass
                    options=list(dict.fromkeys(options))
                    # Multiple official sites are ambiguous: retain them for review.
                    if len(options)==1:
                        sites[key]={'website':options[0],'source':'https://www.wikidata.org/wiki/'+key,'name':known[key]['name']}
                    elif options:
                        errors.append({'id':key,'reason':'multiple-official-sites','options':options})
                for val in values('P154'):
                    if isinstance(val,str) and val.strip() and len(val)<500:
                        logo_refs.setdefault(key,[]).append(val)
        except Exception as exc:
            errors.append({'ids':batch,'reason':str(exc)[:300]})
        sleep(2)
    review = []
    # Commons supplies identity-linked logo references and licence metadata.
    # These are review records, not automatically licensed or approved assets.
    for key, files in logo_refs.items():
        for name in list(dict.fromkeys(files))[:3]:
            review.append({'id':key,'name':known[key]['name'],'file':name,
                'website':known[key].get('website') or sites.get(key,{}).get('website',''),
                'source':'https://www.wikidata.org/wiki/'+key,
                'commons_page':'https://commons.wikimedia.org/wiki/File:'+__import__('urllib.parse',fromlist=['quote']).quote(name.replace(' ','_'),safe=''),
                'status':'identity-linked-logo-review-required'})
    # Request metadata in small batches to comply with Wikimedia API limits.
    for pos in range(0,len(review),15):
        batch=review[pos:pos+15]
        url='https://commons.wikimedia.org/w/api.php?'+urlencode({
            'action':'query','titles':'|'.join('File:'+r['file'] for r in batch),
            'prop':'imageinfo','iiprop':'url|extmetadata','format':'json','formatversion':2,'maxlag':5,
            'iiextmetadatafilter':'LicenseShortName|LicenseUrl|Artist|Credit|AttributionRequired|Copyrighted|NonFree|Restrictions'})
        try:
            _,raw=fetch_wikimedia_metadata(url)
            payload=json.loads(raw)
            if 'error' in payload: raise ValueError(str(payload['error'])[:200])
            pages={p.get('title','').replace('_',' ').casefold():p for p in payload.get('query',{}).get('pages',[])}
            for record in batch:
                page=pages.get(('File:'+record['file']).replace('_',' ').casefold(),{})
                infos=page.get('imageinfo',[])
                if infos:
                    info=infos[0]
                    record['image_url']=info.get('url','')
                    meta=info.get('extmetadata',{})
                    record['metadata']={k:str(v.get('value',''))[:1500] for k,v in meta.items()}
        except Exception as exc:
            errors.append({'stage':'commons','reason':str(exc)[:300]})
        sleep(2)
    (out/'discovered-sites.json').write_text(json.dumps(sites,ensure_ascii=False,indent=2))
    (out/'commons-review.json').write_text(json.dumps(review,ensure_ascii=False,indent=2))
    (out/'wikidata-errors.json').write_text(json.dumps(errors,ensure_ascii=False,indent=2))
    print('WIKIDATA FALLBACK:',json.dumps({'ids_checked':len(ids),'new_sites':len(sites),'commons_logo_references':len(review),'errors_or_ambiguous':len(errors)}),flush=True)
    return sites, review

def visible_in_france(row):
    return bool(row.get('fr') or any(
        ('fr' in inc or '001' in inc or 'fx' in inc or any(c.startswith('fr-') for c in inc))
        and 'fr' not in exc and 'fx' not in exc for inc, exc in row.get('regions', [])))


class SiteIdentity(HTMLParser):
    """Extract explicit site identity claims; a guessed hostname is never proof."""
    def __init__(self):
        super().__init__()
        self.names = []
        self.in_json = False
        self.json_parts = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'meta' and (a.get('property') or a.get('name') or '').lower() in ('og:site_name','application-name'):
            self.names.append(a.get('content') or '')
        if tag == 'script' and (a.get('type') or '').lower() == 'application/ld+json':
            self.in_json = True
            self.json_parts = []
    def handle_data(self, data):
        if self.in_json:
            self.json_parts.append(data)
    def handle_endtag(self, tag):
        if tag != 'script' or not self.in_json:
            return
        self.in_json = False
        try:
            obj = json.loads(''.join(self.json_parts))
        except (ValueError, RecursionError):
            return
        def visit(value, depth=0):
            if depth > 12:
                return
            if isinstance(value, list):
                for item in value[:100]:
                    visit(item, depth+1)
            elif isinstance(value, dict):
                types = value.get('@type', [])
                types = [types] if isinstance(types, str) else types
                if isinstance(types, list) and any(t in ('Organization','Corporation','LocalBusiness','Store','WebSite','Brand','Restaurant','Hotel','GasStation','AmusementPark') for t in types):
                    if isinstance(value.get('name'), str):
                        self.names.append(value['name'])
                if '@graph' in value:
                    visit(value['@graph'], depth+1)
        visit(obj)


def name_domain_candidates(row):
    """Find reviewable sites by name and country, independent of Wikidata IDs."""
    import re
    key = fold(row['name'])
    if not re.fullmatch(r'[a-z0-9]{4,48}', key):
        return []
    words = re.findall(r'[a-z0-9]+', ''.join(c for c in unicodedata.normalize('NFKD', row['name'].casefold()) if not unicodedata.combining(c)))
    labels = list(dict.fromkeys([key, '-'.join(words)]))
    countries = sorted({c for inc, exc in row.get('regions', []) for c in inc if re.fullmatch(r'[a-z]{2}', c) and c not in exc})
    suffixes = (['fr'] if row.get('market_scope') in ('explicit_fr','curated_fr') or (not row.get('market_scope') and visible_in_france(row)) else []) + [('co.uk' if c=='gb' else c) for c in countries] + ['com']
    hits = []
    for suffix in list(dict.fromkeys(suffixes))[:3]:
        for label in labels[:2]:
            if not label or len(label) > 63:
                continue
            url = 'https://' + label + '.' + suffix + '/'
            try:
                final, raw = fetch(url)
                if domain(final) != domain(url):
                    continue
                identity = SiteIdentity()
                identity.feed(raw.decode('utf-8', errors='replace'))
                exact = [name for name in identity.names if fold(name) == key]
                if not exact:
                    continue
                hits.append({'website': final, 'identity_name': exact[0], 'evidence': 'exact structured site name and candidate domain', 'country_hint': suffix})
            except Exception:
                continue
    return hits


def main():
    p = argparse.ArgumentParser()
    p.add_argument('catalogue', type=Path)
    p.add_argument('out', type=Path)
    p.add_argument('--limit', type=int, default=0, help='0 means all missing entries with websites')
    p.add_argument('--priority-only', action='store_true')
    p.add_argument('--wikidata-fallback', action='store_true')
    args = p.parse_args()
    rows = json.loads(args.catalogue.read_text())
    all_missing = [r for r in rows if not r.get('logo')]
    missing = all_missing[:]
    if args.priority_only:
        missing = [r for r in missing if fold(r['name']) in PRIORITY]
    # First use the official URL already in the catalogue. Wikimedia is a fallback.
    missing.sort(key=lambda r: (fold(r['name']) not in PRIORITY, {'curated_fr':0,'explicit_fr':0,'explicit_europe':1,'worldwide_review':2}.get(r.get('market_scope'), 0 if visible_in_france(r) else 1), r['name']))
    args.out.mkdir(parents=True, exist_ok=True)
    icons = args.out / 'icons'
    icons.mkdir(exist_ok=True)
    records, failed = {}, []
    attempted = set()

    def collect_sites(pool_rows):
        groups = {}
        for row in pool_rows:
            if row['id'] in attempted or not (row.get('website') or '').startswith('https://'):
                continue
            if args.limit and len(attempted) >= args.limit:
                break
            attempted.add(row['id'])
            groups.setdefault(row['website'], []).append(row)
        with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
            futures = {pool.submit(discover, site): (site, group) for site, group in groups.items()}
            for future in concurrent.futures.as_completed(futures):
                site, group = futures[future]
                try:
                    result = future.result()
                except Exception:
                    result = None
                if result:
                    url, blob, kind, size = result
                    filename = hashlib.sha256(blob).hexdigest()[:24] + '.webp'
                    (icons / filename).write_bytes(blob)
                    for row in group:
                        records[row['id']] = {'name':row['name'], 'website':site, 'source':url, 'source_kind':kind, 'dimensions':list(size), 'file':filename, 'status':'candidate_unreviewed', 'license':'unknown'}
                else:
                    failed.extend({'id':row['id'], 'name':row['name'], 'website':site} for row in group)

    collect_sites(missing)
    print('DIRECT WEBSITE PASS:', json.dumps({'attempted':len(attempted),'candidates':len(records)}), flush=True)
    # Search missing domains independently of Wikidata. Only exact structured
    # identities become review candidates; never silently assign a guessed site.
    unresolved_domains = [row for row in missing if not row.get('website')]
    if args.limit:
        unresolved_domains = unresolved_domains[:args.limit]
    name_review = []
    name_icons = args.out / 'name-domain-icons'
    name_icons.mkdir(exist_ok=True)
    def research_name(row):
        hits = name_domain_candidates(row)
        for hit in hits:
            result = discover(hit['website'])
            if result:
                url, blob, kind, size = result
                filename = hashlib.sha256(blob).hexdigest()[:24] + '.webp'
                (name_icons / filename).write_bytes(blob)
                hit.update(file=filename, source=url, source_kind=kind, dimensions=list(size), license='unknown')
        return {'id':row['id'],'name':row['name'],'category':row['category'],'regions':row.get('regions',[]),'candidates':hits,'status':'identity_review_required'}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for report in pool.map(research_name, unresolved_domains):
            if report['candidates']:
                name_review.append(report)
    (args.out/'name-domain-review.json').write_text(json.dumps(name_review,ensure_ascii=False,indent=2))
    print('NAME DOMAIN PASS:',json.dumps({'attempted':len(unresolved_domains),'review_matches':len(name_review)}),flush=True)

    discovered_sites, commons_review = {}, []
    if args.wikidata_fallback:
        unresolved = [row for row in missing if row['id'] not in records]
        discovered_sites, commons_review = wikidata_fallback(unresolved,args.out)
        for row in unresolved:
            if row['id'] in discovered_sites and not row.get('website'):
                row['website'] = discovered_sites[row['id']]['website']
        collect_sites(unresolved)
    eligible = [r for r in missing if (r.get('website') or '').startswith('https://')]
    selected = attempted
    priority = [{'name':r['name'],'id':r['id'],'website':r.get('website',''),'status':'already-packaged' if r.get('logo') else 'candidate-found' if r['id'] in records else 'not-found'} for r in rows if fold(r['name']) in PRIORITY]
    print('PRIORITY ICON AUDIT:', json.dumps(priority, ensure_ascii=False))
    summary = {'total':len(rows), 'existing_logos':len(rows)-len(all_missing), 'missing':len(all_missing), 'missing_with_site':len(eligible), 'attempted':len(selected), 'candidate_count':len(records), 'not_found':len(failed), 'missing_without_site':len(missing)-len(eligible), 'goal_99_percent':(99*len(rows)+99)//100, 'fr_total':sum(visible_in_france(r) for r in rows), 'fr_existing':sum(bool(visible_in_france(r) and r.get('logo')) for r in rows), 'fr_candidates':sum(bool(visible_in_france(r) and r['id'] in records) for r in rows), 'name_domain_review_matches':len(name_review),'potential_coverage_percent':round(100*(len(rows)-len(all_missing)+len(records))/max(1,len(rows)),2)}
    for name, data in [('summary',summary), ('priority-audit',priority), ('candidates',records), ('not-found',failed), ('without-site',[r for r in all_missing if not (r.get('website') or '').startswith('https://')])]:
        (args.out / (name+'.json')).write_text(json.dumps(data, ensure_ascii=False, indent=2))
    # Search engine links are for manual source identification, not scraping or auto-import.
    unresolved = [r for r in missing if r['id'] not in records]
    review_queue = []
    for r in unresolved:
        q = r['name']+' logo officiel '+r.get('category','')
        review_queue.append({'id':r['id'],'name':r['name'],'website':r.get('website',''),
            'google_images':'https://www.google.com/search?'+urlencode({'tbm':'isch','q':q}),
            'status':'manual_source_review'})
    (args.out/'manual-source-review.json').write_text(json.dumps(review_queue,ensure_ascii=False,indent=2))
    print(json.dumps(summary, ensure_ascii=False))

if __name__ == '__main__':
    main()
