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
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler
from PIL import Image, ImageOps

MAX_BYTES = 1024 * 1024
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
    req = Request(checked(url), headers={'User-Agent': 'WalletIconResearch/1.0 (github.com/TheDwarfy01/mes-cartes-fidelite)', 'Accept': '*/*'})
    with build_opener(Redirects()).open(req, timeout=5) as r:
        data = r.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError('Resource too large')
        return r.geturl(), data

class Icons(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        rel = (a.get('rel') or '').lower().split()
        href = a.get('href')
        if tag == 'link' and href and ('icon' in rel or 'apple-touch-icon' in rel or 'apple-touch-icon-precomposed' in rel):
            self.links.append((0 if any('apple-touch' in x for x in rel) else 1, href))

def image_bytes(data):
    with warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data)) as raw:
            img = ImageOps.exif_transpose(raw).convert('RGBA')
            if min(img.size) < 16 or img.getbbox() is None:
                raise ValueError('Empty or tiny icon')
            img.thumbnail((128, 128), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, 'WEBP', quality=88)
            return out.getvalue(), img.size

def discover(site):
    root = site
    links = []
    try:
        root, html = fetch(site)
        parser = Icons()
        parser.feed(html.decode('utf-8', errors='replace'))
        links = [urljoin(root, href) for _, href in sorted(parser.links)]
    except Exception:
        pass
    links += [urljoin(root, '/apple-touch-icon.png'), urljoin(root, '/favicon.ico')]
    candidates = []
    for url in list(dict.fromkeys(links))[:7]:
        try:
            final, data = fetch(url)
            blob, size = image_bytes(data)
            candidates.append((size[0]*size[1], final, blob))
            if min(size) >= 96:
                break
        except Exception:
            continue
    if not candidates:
        return None
    _, url, blob = max(candidates, key=lambda x: x[0])
    return url, blob

def fold(s):
    return ''.join(c for c in unicodedata.normalize('NFKD', s.casefold()) if c.isalnum())

def main():
    p = argparse.ArgumentParser()
    p.add_argument('catalogue', type=Path)
    p.add_argument('out', type=Path)
    p.add_argument('--limit', type=int, default=0, help='0 means all missing entries with websites')
    args = p.parse_args()
    rows = json.loads(args.catalogue.read_text())
    missing = [r for r in rows if not r.get('logo')]
    # Barry's gym: independently verified domain; do not assign to a different Barry's.
    missing.sort(key=lambda r: (not ('barrys' in fold(r['name']) and 'barrys.com' in (r.get('website') or '')), not r.get('fr'), r['name']))
    eligible = [r for r in missing if (r.get('website') or '').startswith('https://')]
    selected = eligible[:args.limit] if args.limit else eligible
    groups = {}
    for r in selected:
        # Only share network work for exactly the same declared official URL.
        groups.setdefault(r['website'], []).append(r)
    args.out.mkdir(parents=True, exist_ok=True)
    icons = args.out / 'icons'
    icons.mkdir(exist_ok=True)
    records = {}
    failed = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        futures = {pool.submit(discover, site): (site, group) for site, group in groups.items()}
        for f in concurrent.futures.as_completed(futures):
            site, group = futures[f]
            try:
                result = f.result()
            except Exception:
                result = None
            if result:
                url, blob = result
                filename = hashlib.sha256(blob).hexdigest()[:24] + '.webp'
                (icons / filename).write_bytes(blob)
                for r in group:
                    records[r['id']] = {'name':r['name'], 'website':site, 'source':url, 'file':filename, 'status':'candidate_unreviewed', 'license':'unknown'}
            else:
                failed.extend({'id':r['id'], 'name':r['name'], 'website':site} for r in group)
    summary = {'total':len(rows), 'existing_logos':len(rows)-len(missing), 'missing':len(missing), 'missing_with_site':len(eligible), 'attempted':len(selected), 'candidate_count':len(records), 'not_found':len(failed), 'missing_without_site':len(missing)-len(eligible), 'goal_99_percent':(99*len(rows)+99)//100}
    for name, data in [('summary',summary), ('candidates',records), ('not-found',failed), ('without-site',[r for r in missing if not (r.get('website') or '').startswith('https://')])]:
        (args.out / (name+'.json')).write_text(json.dumps(data, ensure_ascii=False, indent=2))
    print(json.dumps(summary, ensure_ascii=False))

if __name__ == '__main__':
    main()
