"""Build the offline catalogue from pinned source snapshots. Requires Pillow and Git."""
import argparse
import csv
import hashlib
import json
import re
import subprocess
import zipfile
import unicodedata
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

from PIL import Image, ImageOps

VERSION = '9.0.20261121'
REV = '9890268558563ee11cdfd89d23f99499234a40d3'
CATALOGUES = {
    'intermarché': 'https://www.intermarche.com/accueil/catalogues',
    'intermarché super': 'https://www.intermarche.com/accueil/catalogues',
    'intermarché hyper': 'https://www.intermarche.com/accueil/catalogues',
    'intermarché contact': 'https://www.intermarche.com/accueil/catalogues',
    'intermarché express': 'https://www.intermarche.com/accueil/catalogues',
    'monoprix': 'https://www.monoprix.fr/nos-catalogues.html',
    'conforama': 'https://www.conforama.fr/informations/catalogue',
    'bricomarché': 'https://www.bricomarche.com/catalogues',
    'picard': 'https://catalogues.picard.fr/home/',
    'aldi': 'https://www.aldi.fr/catalogues.html',
    'but': 'https://www.but.fr/actualites/les-catalogues-but',
    'carrefour': 'https://www.carrefour.fr/catalogue/carrefour',
    'e.leclerc': 'https://www.e.leclerc/prospectus',
    'lidl': 'https://www.lidl.fr/c/catalogues-en-l',
    'auchan': 'https://www.auchan.fr/catalogue/',
}
AMENITIES = set('restaurant pub pharmacy ice_cream fuel fast_food cinema car_wash car_rental cafe bar'.split())

def category(family, sector):
    groups = {
        'Alimentation': 'supermarket convenience bakery pastry butcher greengrocer beverages alcohol chocolate ice_cream seafood cheese organic',
        'Restaurants et cafés': 'restaurant pub fast_food cafe bar',
        'Mode et beauté': 'clothes shoes fashion_accessories jewellery cosmetics beauty hairdresser optician',
        'Maison et loisirs': 'doityourself furniture garden_centre toys books sports electronics department_store variety_store',
        'Auto et mobilité': 'fuel car car_parts car_repair car_rental car_wash bicycle motorcycle tyres',
        'Santé': 'pharmacy medical_supply chemist hearing_aids',
    }
    for title, sectors in groups.items():
        if sector in sectors.split():
            return title
    return {'tourism':'Hébergement et tourisme','leisure':'Sports et loisirs'}.get(family,'Autres commerces')

def fold(name):
    return ''.join(c for c in unicodedata.normalize('NFKD', name.casefold()) if not unicodedata.combining(c)).strip()

def get_data(cache, relative, name):
    path = cache / name
    if not path.exists():
        url = f'https://cdn.jsdelivr.net/npm/name-suggestion-index@{VERSION}/dist/{relative}'
        path.write_bytes(urlopen(url, timeout=120).read())
    return json.loads(path.read_bytes())

# Individually reviewed logo sources, by exact Wikidata identifier.
# Trademark rights remain with their owners; image credits are displayed in Settings.
REVIEWED_LOGOS = {
    'Q2818601': {
        'name': '8 à Huit', 'author': 'Groupe Carrefour', 'license': 'PD-textlogo',
        'page': 'https://commons.wikimedia.org/wiki/File:Logo_8_A_Huit.svg',
        'source': 'https://upload.wikimedia.org/wikipedia/commons/2/2f/Logo_8_A_Huit.svg',
        'website': 'https://www.franchises-market.carrefour.fr/nos-enseignes/',
    },
    'Q56317220': {
        'name': 'Aroma-Zone', 'author': 'Aroma-Zone (service marque)', 'license': 'CC BY 3.0',
        'license_url': 'https://creativecommons.org/licenses/by/3.0/',
        'page': 'https://commons.wikimedia.org/wiki/File:Logo-aroma-zone.png',
        'source': 'https://upload.wikimedia.org/wikipedia/commons/4/4d/Logo-aroma-zone.png',
        'website': 'https://www.aroma-zone.com/',
    },
}

# Priority import icons are also packaged when a historical chain is absent from NSI.
PRIORITY_CARD_LOGOS = {
    "Q151954": {
        "name": "Lidl",
        "author": "Lidl Stiftung & Co. KG",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Lidl-Logo.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/9/91/Lidl-Logo.svg",
        "website": "https://www.lidl.fr/"
    },
    "Q38076": {
        "name": "McDonald's",
        "author": "McDonald's",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:McDonald%27s_Golden_Arches.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/3/36/McDonald%27s_Golden_Arches.svg",
        "website": "https://www.mcdonalds.fr/"
    },
    "Q177054": {
        "name": "Burger King",
        "author": "Burger King",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Burger_King_2020.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/c/cc/Burger_King_2020.svg",
        "website": "https://www.burgerking.fr/"
    },
    "Q715583": {
        "name": "Costco Wholesale",
        "author": "Costco Wholesale",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Costco_Wholesale_logo_2010-10-26.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/5/59/Costco_Wholesale_logo_2010-10-26.svg",
        "website": "https://www.costco.fr/"
    },
    "Q7886426": {
        "name": "Autobacs",
        "author": "AUTOBACS SEVEN CO., LTD.",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Autobacs_Seven_logo.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/d/d2/Autobacs_Seven_logo.svg",
        "website": "https://www.autobacs.com/"
    },
    "Q169167": {
        "name": "METRO Cash & Carry",
        "author": "Metro AG / ScotXW",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Logo_METRO.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/5/53/Logo_METRO.svg",
        "website": "https://www.metro.fr/"
    },
    "Q686643": {
        "name": "Cora",
        "author": "Groupe Louis Delhaize",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Cora_logo.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/c/ce/Cora_logo.svg",
        "website": "https://www.cora.be/"
    }
}

PRIORITY_CARD_LOGOS.update({
    # Exact banner logos reported missing in the Android catalogue.
    "Q3114054": {
        "name": "Zara Home",
        "author": "Zara Home Diseño S.L",
        "license": "PD-shape",
        "page": "https://commons.wikimedia.org/wiki/File:Zara_Home_logo_2023.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/2/20/Zara_Home_logo_2023.svg",
        "website": "https://www.zarahome.com/"
    },
    "Q189601": {
        "name": "Zenith",
        "author": "LVMH Manufactures S.A.",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Zenith_logo.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/a/a5/Zenith_logo.svg",
        "website": "https://www.zenith-watches.com/"
    },
    "Q54078": {
        "name": "IKEA",
        "author": "IKEA International Group",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Ikea_logo.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/c/c5/Ikea_logo.svg",
        "website": "https://www.ikea.com/"
    },
    "Q37158": {
        "name": "Starbucks",
        "author": "Starbucks Corporation",
        "license": "PD-textlogo",
        "page": "https://commons.wikimedia.org/wiki/File:Starbucks-wordmark-green.svg",
        "source": "https://upload.wikimedia.org/wikipedia/commons/f/f6/Starbucks-wordmark-green.svg",
        "website": "https://www.starbucks.com/"
    },
    "legacy-velizy2": {
        "name": "Westfield Vélizy 2",
        "author": "Westfield Group",
        "license": "Trademark; rights retained by owner; no open license verified",
        "page": "https://www.urw.com/portfolio/westfield-velizy-2",
        "source": "https://images.eu.ctfassets.net/1e76kztii87u/7GVmYOq76xSy1MdO7ngO7U/0a678a43b3666bac4a84d23f21e74411/Westfield-Velizy-2-Logo.png",
        "website": "https://www.westfield.com/fr/france/velizy2"
    },
    "legacy-zodio": {
        "name": "Zôdio",
        "author": "Zôdio",
        "license": "Trademark; rights retained by owner; no open license verified",
        "page": "https://www.pluxee.fr/enseignes-cadeaux/zodio",
        "source": "https://images.prismic.io/test-glady/M2M3MTNhY2YtMjVhNy00NTk0LWI1ZTQtOThmODVmZmFkN2Fh_mtmyzge0zmytnzu3zi00ndc3lwi2ywutzdq2yzy5ztkxmmjk_ee58fc12-b314-4d48-a70d-510abb9c7010_zodio.png",
        "website": ""
    }
})

# Reuse the exact reviewed images from the previously published, validated APK.
# CI verifies its SHA-256 before supplying it; local builds can still fetch sources.
REVIEWED_BASELINE_SHA256 = '8ed4ade6100220430bc609f79016b2f653fd80cd84fc1e03451cdb121ec6fad4'

def baseline_reviewed_images(cache, records):
    path = cache / 'reviewed-baseline.apk'
    if not path.is_file():
        return {}
    with path.open('rb') as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != REVIEWED_BASELINE_SHA256:
            raise ValueError('Reviewed baseline APK checksum mismatch')
    import io
    found = {}
    with zipfile.ZipFile(path) as apk:
        metadata = json.loads(apk.read('assets/reviewed-logo-sources.json'))
        for key, record in records.items():
            previous = metadata.get(key, {})
            filename = 'reviewed-' + key + '.webp'
            if previous.get('file') != filename or any(previous.get(k) != v for k,v in record.items()):
                continue
            entry = apk.getinfo('assets/logos/' + filename)
            if not 0 < entry.file_size <= 2*1024*1024:
                raise ValueError('Invalid baseline logo size: '+key)
            data = apk.read(entry)
            with Image.open(io.BytesIO(data)) as image:
                if image.format != 'WEBP' or image.size != (128,128):
                    raise ValueError('Invalid baseline logo: '+key)
                image.load()
            found[key] = data
    print('Reused verified reviewed logos:', len(found))
    return found

def reviewed_logos(rows, cache, logos, out):
    import io
    from urllib.request import Request
    credits = {}
    records = {**REVIEWED_LOGOS, **PRIORITY_CARD_LOGOS}
    baseline = baseline_reviewed_images(cache, records)
    for key, record in records.items():
        if key not in rows and key in REVIEWED_LOGOS:
            raise ValueError('Reviewed logo brand missing: '+key)
        # Newly discovered logos must never block catalogue generation if a
        # source is temporarily unavailable. Existing mandatory assets stay strict.
        optional = key in ('Q3114054', 'Q189601')
        if optional and (key not in rows or merchant_name_key(rows[key]['name']) != merchant_name_key(record['name'])):
            continue
        try:
            if key in baseline:
                filename = 'reviewed-'+key+'.webp'
                (logos/filename).write_bytes(baseline[key])
            else:
                path = cache / ('reviewed-' + key + ('.svg' if record['source'].endswith('.svg') else '.png'))
                if not path.exists():
                    req = Request(record['source'], headers={'User-Agent':'MesCartesFidelite/1.0 (github.com/TheDwarfy01/mes-cartes-fidelite)'})
                    with urlopen(req, timeout=30) as response:
                        expected_host = urlsplit(record['source']).hostname
                        if expected_host not in ('upload.wikimedia.org','images.eu.ctfassets.net','images.prismic.io') or urlsplit(response.geturl()).hostname != expected_host:
                            raise ValueError('Unexpected logo host')
                        data = response.read(2*1024*1024+1)
                    if not data or len(data)>2*1024*1024:
                        raise ValueError('Invalid reviewed logo size')
                    path.write_bytes(data)
                data = path.read_bytes()
                if path.suffix == '.svg':
                    from cairosvg.surface import PNGSurface
                    from defusedxml.ElementTree import fromstring
                    root = fromstring(data)
                    if root.tag not in ('svg','{http://www.w3.org/2000/svg}svg') or len(list(root.iter()))>1500:
                        raise ValueError('Invalid reviewed SVG')
                    def deny(*args, **kwargs):
                        raise ValueError('External SVG resources disabled')
                    data = PNGSurface.convert(bytestring=data, output_width=240, unsafe=False, url_fetcher=deny)
                with Image.open(io.BytesIO(data)) as original:
                    if original.width*original.height>4_000_000:
                        raise ValueError('Reviewed logo too large')
                    img = original.convert('RGBA')
                    if img.getbbox() is None:
                        raise ValueError('Empty logo')
                    img.thumbnail((120,120),Image.Resampling.LANCZOS)
                    square = Image.new('RGBA',(128,128),'white')
                    square.alpha_composite(img,((128-img.width)//2,(128-img.height)//2))
                    filename = 'reviewed-'+key+'.webp'
                    square.convert('RGB').save(logos/filename,'WEBP',quality=93)
        except (OSError, ValueError) as exc:
            if not optional:
                raise
            print('OPTIONAL LOGO DEFERRED:', key, record['name'], type(exc).__name__, str(exc)[:200], flush=True)
            if not rows[key]['website']:
                rows[key]['website'] = record['website']
            continue
        if key in rows:
            if key not in ('Q54078','Q37158') or not rows[key]['logo']:
                rows[key]['logo'] = filename
            if key in REVIEWED_LOGOS and not rows[key]['website']:
                rows[key]['website'] = record['website']
        # Known brand identities only; retain regional websites and links.
        for alternate in {'Q38076':['Q60766811'], 'Q169167':['Q13610282']}.get(key, []):
            if alternate in rows and not rows[alternate]['logo']:
                rows[alternate]['logo'] = filename
        # Old cards and shopping centres can be absent from NSI. Retain the original label.
        if key.startswith('legacy-'):
            aliases = {'legacy-velizy2': {'velizy2','westfieldvelizy2'}, 'legacy-zodio': {'zodio'}}[key]
            found = []
            for row in rows.values():
                normalized = re.sub(r'[^a-z0-9]', '', fold(row['name']))
                if normalized in aliases:
                    found.append(row)
                    if not row['logo']:
                        row['logo'] = filename
            if not found:
                rows[key] = {'id':key,'name':record['name'],'category':'Maison et loisirs','fr':True,'regions':[[['fr'],[]]],'website':record['website'],'catalogue':'','promotion':'','logo':filename}
        credits[key] = {**record,'file':filename,'changes':'Redimensionnement, fond blanc, conversion WebP'}
    (out/'reviewed-logo-sources.json').write_text(json.dumps(credits,ensure_ascii=False),encoding='utf-8')
    print('REVIEWED LOGOS PACKAGED:',json.dumps(list(credits),ensure_ascii=False))

def country_scope(entry):
    """Preserve NSI's explicit country/subdivision and worldwide scopes; never infer from a URL."""
    location = entry.get('locationSet') or {}
    def codes(values):
        return sorted({('fr' if v.lower() == 'fx' else v.lower()) for v in values if isinstance(v,str) and
                       re.fullmatch(r'001|[a-zA-Z]{2}(?:-[a-zA-Z0-9]+)*',v)})
    return [codes(location.get('include',[])), codes(location.get('exclude',[]))]

def merchant_name_key(name):
    """Match display spelling variants, not different banners of a parent company."""
    return ''.join(c for c in fold(name).replace('&', 'et') if c.isalnum())


# Remove civic facilities and non-Latin names from the loyalty directory.
CIVIC_NAME = re.compile(
    r'^(?:city of |city and county of |county of |town of |township of |village of |municipality of |borough of |gemeente |stadt |stadtverwaltung |gemeinde |ville de |mairie |commune de |communaute de communes |comune di |municipalidad |municipio de |ayuntamiento |ajuntament |alcaldia |camara municipal )'
    r'|\b(?:city council|borough council|district council|county council|park district|parks? (?:and|&) recreation|parks? and wildlife|parks? department|department of parks|state parks|national park service|parks? recreation|parks? and open space|parks? & open space|regional municipality|forest preserve district|municipal corporation|public schools|primary school|elementary school|high school)\b'
    r'|\b(?:kaupunki|kommun|kommune|gemeente|city park)\b'
    r'|\b(?:council|county|township|belediyesi|municipality)
    """Retain the original ID for a canonical banner and stable IDs for other names."""
    groups = {}
    for key, group in nsi.items():
        _, family, sector = key.split('/')
        if family not in ('shop','tourism','leisure') and not (family == 'amenity' and sector in AMENITIES):
            continue
        for entry in group['items']:
            tags = entry['tags']
            name = tags.get('brand') or entry['displayName']
            identity = tags.get('brand:wikidata') or fold(name)
            name_key = merchant_name_key(name)
            if not name_key:
                name_key = fold(name)
            names = groups.setdefault(identity, {})
            info = names.setdefault(name_key, [False, name])
            if 'fr' in entry.get('locationSet',{}).get('include',[]):
                info[0] = True
    result = {}
    preferred = {key: merchant_name_key(record['name']) for key,record in
                 {**REVIEWED_LOGOS, **PRIORITY_CARD_LOGOS}.items()}
    preferred['Q1273376'] = 'eleclerc'
    for identity, names in groups.items():
        # Prefer reviewed primary names; otherwise a French banner (if present),
        # then the shortest normalized name. No dependence on source iteration order.
        canonical = min(names, key=lambda k: (k != preferred.get(identity),
                                               not names[k][0], len(k), k))
        for name_key in names:
            result[(identity, name_key)] = (identity if name_key == canonical else
                identity + '--' + hashlib.sha256(name_key.encode('utf-8')).hexdigest()[:20])
    assert len(set(result.values())) == len(result), 'Catalogue identity collision'
    return result


def build(cache, out):
    cache.mkdir(parents=True, exist_ok=True)
    nsi = get_data(cache, 'json/nsi.min.json', 'nsi.json')['nsi']
    wiki = get_data(cache, 'wikidata/wikidata.min.json', 'wiki.json')['wikidata']
    repo = cache / 'brandimgs'
    if not (repo / '.git').exists():
        subprocess.run(['git','init','-q',str(repo)],check=True)
    if subprocess.run(['git','-C',str(repo),'cat-file','-e',REV+'^{commit}'],capture_output=True).returncode:
        subprocess.run(['git','-C',str(repo),'fetch','--depth','1','https://github.com/openfoodfacts/brand-images.git',REV],check=True)
    subprocess.run(['git','-C',str(repo),'checkout','-q','--detach',REV],check=True)
    with (repo/'nsi/brand-match.csv').open() as f:
        matched = {r['nsi_id']:r['matched_image_png'] for r in csv.DictReader(f)}
    public_operator_ids, other_source_ids = set(), set()
    identities = catalogue_identities(nsi)
    rows = {}
    for key, group in nsi.items():
        _, family, sector = key.split('/')
        if family not in ('shop','tourism','leisure') and not (family == 'amenity' and sector in AMENITIES):
            continue
        for entry in group['items']:
            tags = entry['tags']
            name = tags.get('brand') or entry['displayName']
            source_identity = tags.get('brand:wikidata') or fold(name)
            identity = identities[(source_identity, merchant_name_key(name) or fold(name))]
            source_kind = key.split('/')[0]
            is_public_operator = (family == 'leisure' and sector in PUBLIC_LEISURE_SECTORS
                                  and not tags.get('brand') and
                                  (source_kind == 'operators' or bool(tags.get('operator'))))
            (public_operator_ids if is_public_operator else other_source_ids).add(identity)
            row = rows.setdefault(identity, {'id':identity,'name':name,'category':category(family,sector),'fr':False,'regions':[],'website':'','catalogue':'','promotion':'','logo':''})
            scope = country_scope(entry)
            if scope[0] and scope not in row['regions']:
                row['regions'].append(scope)
            france = 'fr' in scope[0] and 'fr' not in scope[1]
            if france:
                row.update(name=name, fr=True)
            sites = wiki.get(source_identity,{}).get('officialWebsites',[])
            secure = [u for u in sites if u.startswith('https://') and urlsplit(u).hostname]
            if secure and (france or not row['website']):
                row['website'] = next((u for u in secure if france and urlsplit(u).hostname.endswith('.fr')),secure[0])
            if france or '001' in entry.get('locationSet',{}).get('include',[]):
                row['catalogue'] = CATALOGUES.get(name.casefold(),row['catalogue'])
            slug = re.sub(r'[^a-z0-9]+', '-', fold(name)).strip('-')
            logo = matched.get(entry['id']) or (slug + '.png' if slug else '')
            if logo and not row['logo'] and (repo/'xx/stores'/logo).is_file():
                row['logo'] = logo
    # Every distinct source name must remain searchable after grouping.
    assert set(identities.values()) == set(rows), 'Source merchant missing from generated catalogue'
    for (source_identity, name_key), identity in identities.items():
        assert (merchant_name_key(rows[identity]['name']) or fold(rows[identity]['name'])) == name_key
    # The main E.Leclerc record must retain its identity and French links.
    leclerc = rows['Q1273376']
    assert merchant_name_key(leclerc['name']) == 'eleclerc'
    leclerc.update(name='E.Leclerc', category='Alimentation', website='https://www.e.leclerc/',
                   catalogue=CATALOGUES['e.leclerc'])
    if not leclerc['logo'] and (repo/'xx/stores'/'e-leclerc.png').is_file():
        leclerc['logo'] = 'e-leclerc.png'
    print('Catalogue source audit:', len(identities), 'distinct banner identities;',
          sum(key != value for (key,_),value in identities.items()), 'separate variants')
    # Exact French brand names with independently checked official sites.
    official_fr = {'atol mon opticien': 'https://www.atol.fr/', 'atol': 'https://www.atol.fr/', 'atol les opticiens': 'https://www.atol.fr/', 'atol opticiens': 'https://www.atol.fr/', 'arkose': 'https://arkose.com/',
                   'aroma-zone': 'https://www.aroma-zone.com/'}
    for row in rows.values():
        key = fold(row['name']).replace('‑','-').replace('–','-').replace('aroma zone','aroma-zone')
        if not row['logo'] and key in official_fr:
            target = official_fr[key]
            host = (urlsplit(row['website']).hostname or '').removeprefix('www.')
            target_host = (urlsplit(target).hostname or '').removeprefix('www.')
            if row['fr'] or host == target_host or (not host and (key.startswith('atol') and row['category'] == 'Mode et beauté' or key in ('arkose','aroma-zone'))):
                row['website'] = target
    discovered = Path(__file__).with_name('discovered-official-sites.json')
    if discovered.is_file():
        for key, entry in json.loads(discovered.read_text()).items():
            if key not in rows or rows[key]['website'] or entry.get('source') != 'https://www.wikidata.org/wiki/'+key or not re.fullmatch(r'Q[1-9][0-9]*',key):
                continue
            url=entry.get('website','')
            parsed=urlsplit(url)
            if parsed.scheme=='https' and parsed.hostname and not parsed.username and not parsed.password and parsed.port in (None,443):
                rows[key]['website']=url
    # Verified official sites, keyed by stable catalogue identity and exact name.
    # Do not require a Wikidata ID to associate an independently verified website.
    for key, name, website in (
        ('futuroscope', 'Futuroscope', 'https://www.futuroscope.com/fr/'),
        ('Q2350336', 'Esso Express', 'https://certasenergyretail.fr/nos-stations/'),
    ):
        row = rows.get(key)
        if row and merchant_name_key(row['name']) == merchant_name_key(name):
            if not row['website']:
                row['website'] = website
            print('VERIFIED SITE:', key, name, row['website'], flush=True)
    # Distinguish the existing TotalEnergies convenience-store chain from
    # BONJOURDRINK SAS (French beverage brand, SIREN 928039221).
    # Never reassign the NSI identity or its existing user cards.
    bonjour = rows.get('Q110278299')
    if bonjour and merchant_name_key(bonjour['name']) == 'bonjour':
        if not bonjour['website']:
            bonjour['website'] = 'https://services.totalenergies.fr/actualites/concepts-boutique'
    if not any((urlsplit(r.get('website', '')).hostname or '').removeprefix('www.') == 'bonjourdrink.co'
               for r in rows.values()):
        rows['manual-bonjourdrink'] = {
            'id': 'manual-bonjourdrink', 'name': 'Bonjour Drink',
            'category': 'Alimentation', 'fr': True, 'regions': [[['fr'], []]],
            'website': 'https://bonjourdrink.co/', 'catalogue': '', 'promotion': '', 'logo': ''
        }
    out.mkdir(parents=True,exist_ok=True)
    logos = out / 'logos'
    logos.mkdir(exist_ok=True)
    images = {}
    for row in rows.values():
        source = row['logo']
        if not source: continue
        if source not in images:
            target = hashlib.sha256(source.encode()).hexdigest()[:18] + '.webp'
            with Image.open(repo/'xx/stores'/source) as original:
                img = ImageOps.exif_transpose(original).convert('RGBA')
                img.thumbnail((128,128),Image.Resampling.LANCZOS)
                img.save(logos/target,quality=87)
            images[source] = target
        row['logo'] = images[source]
    supplement = Path(__file__).with_name('commons-logos.zip')
    if supplement.is_file():
        with zipfile.ZipFile(supplement) as pack:
            sources = json.loads(pack.read('sources.json'))
            for key, credit in sources.items():
                if key in rows and not rows[key]['logo']:
                    filename = credit['file']
                    assert re.fullmatch(r'wm-Q[0-9]+\.webp',filename)
                    (logos/filename).write_bytes(pack.read(filename))
                    rows[key]['logo'] = filename
            (out/'commons-sources.json').write_text(json.dumps(sources,ensure_ascii=False))
            print('Exact Commons candidates packaged:',sum(1 for r in rows.values() if r['logo'].startswith('wm-')))
    favicons = Path(__file__).with_name('favicon-logos.zip')
    if favicons.is_file():
        with zipfile.ZipFile(favicons) as pack:
            credits = json.loads(pack.read('sources.json'))
            used = {}
            for key, credit in credits.items():
                if key not in rows or rows[key]['logo']:
                    continue
                filename = credit['file']
                assert re.fullmatch(r'fav-[0-9a-f]{24}\.webp',filename)
                if credit['website'] != rows[key]['website']:
                    old_host = (urlsplit(credit['website']).hostname or '').removeprefix('www.')
                    new_host = (urlsplit(rows[key]['website']).hostname or '').removeprefix('www.')
                    if not old_host or old_host != new_host:
                        continue
                (logos/filename).write_bytes(pack.read(filename))
                rows[key]['logo'] = filename
                used[key] = credit
            (out/'favicon-sources.json').write_text(json.dumps(used,ensure_ascii=False))
            print(len(used),'favicons candidats intégrés au catalogue de test')
    # Exact brand identity for sites missing from the secure NSI snapshot.
    if 'Q110138105' in rows and not rows['Q110138105']['website']:
        rows['Q110138105']['website'] = 'https://acaiconcept.com/'
    reviewed_logos(rows, cache, logos, out)
    # Curated links: never assign French offers to a foreign chain with the same name.
    curated = json.loads(Path(__file__).with_name('catalogue-links.json').read_text())
    for row in rows.values():
        for item in curated:
            if fold(row['name']) not in {fold(n) for n in item['names']}:
                continue
            host = (urlsplit(row['website']).hostname or '').removeprefix('www.')
            if host != item['host'] and not (row['fr'] and not host):
                continue
            if not row['fr'] and not item['host'].endswith('.fr'):
                continue
            row['website'] = item['website']
            for key in ('catalogue','promotion'):
                if item.get(key):
                    row[key] = item[key]
    # Reviewed discovery records are pinned to an exact brand ID and official URL.
    reviewed = Path(__file__).with_name('reviewed-promotion-links.json')
    if reviewed.is_file():
        for key, entry in json.loads(reviewed.read_text()).items():
            if key not in rows or rows[key]['website'] != entry['website']:
                continue
            for field in ('catalogue','promotion'):
                value = entry.get(field,'')
                if value and not rows[key][field] and value != rows[key]['website']:
                    parsed = urlsplit(value)
                    if parsed.scheme == 'https' and parsed.hostname and not parsed.username and not parsed.password:
                        rows[key][field] = value
    assert set(identities.values()) <= set(rows), 'Source banner lost during enrichment'
    excluded = []
    data = []
    for row in rows.values():
        reason = catalogue_exclusion_reason(row, row['id'] in public_operator_ids and row['id'] not in other_source_ids)
        if reason:
            excluded.append({'id':row['id'],'name':row['name'],'category':row['category'],'reason':reason,'had_logo':bool(row['logo'])})
        else:
            data.append(row)
    data.sort(key=lambda r:(not r['fr'],fold(r['name']),r['id']))
    assert len(data) + len(excluded) == len(rows), 'Catalogue filter accounting mismatch'
    (cache/'catalogue-exclusions.json').write_text(json.dumps(excluded,ensure_ascii=False,indent=2))
    from collections import Counter
    print('CATALOGUE CLEANUP:',json.dumps({'before':len(rows),'after':len(data),'excluded':len(excluded),'reasons':dict(Counter(r['reason'] for r in excluded))},ensure_ascii=False),flush=True)
    assert len(data)>=5000 and len(images)>1000 and any(r['catalogue'] for r in data)
    (out/'catalogue.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))
    print(len(data),'enseignes,',sum(bool(r['logo']) for r in data),'avec logo,',sum(bool(r['website']) for r in data),'avec site,',sum(bool(r['catalogue']) for r in data),'avec catalogue,',sum(bool(r['promotion']) for r in data),'avec promotions')

if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('cache',type=Path)
    p.add_argument('out',type=Path)
    args = p.parse_args()
    build(args.cache,args.out)

)
PUBLIC_LEISURE_SECTORS = {'park', 'playground', 'nature_reserve', 'dog_park', 'garden', 'common', 'picnic_table'}

def catalogue_exclusion_reason(row, public_operator_only=False):
    name = row['name']
    if any(c.isalpha() and 'LATIN' not in unicodedata.name(c, '') for c in name):
        return 'non_latin_name'
    if row['category'] == 'Sports et loisirs':
        normalized = fold(name)
        if CIVIC_NAME.search(normalized) or normalized in {'city park', '(wohnungsgesellschaft)', 'commune', 'gemeinde', 'kindergarten', 'club ou gestionnaire du site non renseigne'}:
            return 'civic_or_public_facility'
        if public_operator_only:
            return 'public_leisure_operator'
    return ''


def catalogue_identities(nsi):
    """Retain the original ID for a canonical banner and stable IDs for other names."""
    groups = {}
    for key, group in nsi.items():
        _, family, sector = key.split('/')
        if family not in ('shop','tourism','leisure') and not (family == 'amenity' and sector in AMENITIES):
            continue
        for entry in group['items']:
            tags = entry['tags']
            name = tags.get('brand') or entry['displayName']
            identity = tags.get('brand:wikidata') or fold(name)
            name_key = merchant_name_key(name)
            if not name_key:
                name_key = fold(name)
            names = groups.setdefault(identity, {})
            info = names.setdefault(name_key, [False, name])
            if 'fr' in entry.get('locationSet',{}).get('include',[]):
                info[0] = True
    result = {}
    preferred = {key: merchant_name_key(record['name']) for key,record in
                 {**REVIEWED_LOGOS, **PRIORITY_CARD_LOGOS}.items()}
    preferred['Q1273376'] = 'eleclerc'
    for identity, names in groups.items():
        # Prefer reviewed primary names; otherwise a French banner (if present),
        # then the shortest normalized name. No dependence on source iteration order.
        canonical = min(names, key=lambda k: (k != preferred.get(identity),
                                               not names[k][0], len(k), k))
        for name_key in names:
            result[(identity, name_key)] = (identity if name_key == canonical else
                identity + '--' + hashlib.sha256(name_key.encode('utf-8')).hexdigest()[:20])
    assert len(set(result.values())) == len(result), 'Catalogue identity collision'
    return result


def build(cache, out):
    cache.mkdir(parents=True, exist_ok=True)
    nsi = get_data(cache, 'json/nsi.min.json', 'nsi.json')['nsi']
    wiki = get_data(cache, 'wikidata/wikidata.min.json', 'wiki.json')['wikidata']
    repo = cache / 'brandimgs'
    if not (repo / '.git').exists():
        subprocess.run(['git','init','-q',str(repo)],check=True)
    if subprocess.run(['git','-C',str(repo),'cat-file','-e',REV+'^{commit}'],capture_output=True).returncode:
        subprocess.run(['git','-C',str(repo),'fetch','--depth','1','https://github.com/openfoodfacts/brand-images.git',REV],check=True)
    subprocess.run(['git','-C',str(repo),'checkout','-q','--detach',REV],check=True)
    with (repo/'nsi/brand-match.csv').open() as f:
        matched = {r['nsi_id']:r['matched_image_png'] for r in csv.DictReader(f)}
    identities = catalogue_identities(nsi)
    rows = {}
    for key, group in nsi.items():
        _, family, sector = key.split('/')
        if family not in ('shop','tourism','leisure') and not (family == 'amenity' and sector in AMENITIES):
            continue
        for entry in group['items']:
            tags = entry['tags']
            name = tags.get('brand') or entry['displayName']
            source_identity = tags.get('brand:wikidata') or fold(name)
            identity = identities[(source_identity, merchant_name_key(name) or fold(name))]
            row = rows.setdefault(identity, {'id':identity,'name':name,'category':category(family,sector),'fr':False,'regions':[],'website':'','catalogue':'','promotion':'','logo':''})
            scope = country_scope(entry)
            if scope[0] and scope not in row['regions']:
                row['regions'].append(scope)
            france = 'fr' in scope[0] and 'fr' not in scope[1]
            if france:
                row.update(name=name, fr=True)
            sites = wiki.get(source_identity,{}).get('officialWebsites',[])
            secure = [u for u in sites if u.startswith('https://') and urlsplit(u).hostname]
            if secure and (france or not row['website']):
                row['website'] = next((u for u in secure if france and urlsplit(u).hostname.endswith('.fr')),secure[0])
            if france or '001' in entry.get('locationSet',{}).get('include',[]):
                row['catalogue'] = CATALOGUES.get(name.casefold(),row['catalogue'])
            slug = re.sub(r'[^a-z0-9]+', '-', fold(name)).strip('-')
            logo = matched.get(entry['id']) or (slug + '.png' if slug else '')
            if logo and not row['logo'] and (repo/'xx/stores'/logo).is_file():
                row['logo'] = logo
    # Every distinct source name must remain searchable after grouping.
    assert set(identities.values()) == set(rows), 'Source merchant missing from generated catalogue'
    for (source_identity, name_key), identity in identities.items():
        assert (merchant_name_key(rows[identity]['name']) or fold(rows[identity]['name'])) == name_key
    # The main E.Leclerc record must retain its identity and French links.
    leclerc = rows['Q1273376']
    assert merchant_name_key(leclerc['name']) == 'eleclerc'
    leclerc.update(name='E.Leclerc', category='Alimentation', website='https://www.e.leclerc/',
                   catalogue=CATALOGUES['e.leclerc'])
    if not leclerc['logo'] and (repo/'xx/stores'/'e-leclerc.png').is_file():
        leclerc['logo'] = 'e-leclerc.png'
    print('Catalogue source audit:', len(identities), 'distinct banner identities;',
          sum(key != value for (key,_),value in identities.items()), 'separate variants')
    # Exact French brand names with independently checked official sites.
    official_fr = {'atol mon opticien': 'https://www.atol.fr/', 'atol': 'https://www.atol.fr/', 'atol les opticiens': 'https://www.atol.fr/', 'atol opticiens': 'https://www.atol.fr/', 'arkose': 'https://arkose.com/',
                   'aroma-zone': 'https://www.aroma-zone.com/'}
    for row in rows.values():
        key = fold(row['name']).replace('‑','-').replace('–','-').replace('aroma zone','aroma-zone')
        if not row['logo'] and key in official_fr:
            target = official_fr[key]
            host = (urlsplit(row['website']).hostname or '').removeprefix('www.')
            target_host = (urlsplit(target).hostname or '').removeprefix('www.')
            if row['fr'] or host == target_host or (not host and (key.startswith('atol') and row['category'] == 'Mode et beauté' or key in ('arkose','aroma-zone'))):
                row['website'] = target
    discovered = Path(__file__).with_name('discovered-official-sites.json')
    if discovered.is_file():
        for key, entry in json.loads(discovered.read_text()).items():
            if key not in rows or rows[key]['website'] or entry.get('source') != 'https://www.wikidata.org/wiki/'+key or not re.fullmatch(r'Q[1-9][0-9]*',key):
                continue
            url=entry.get('website','')
            parsed=urlsplit(url)
            if parsed.scheme=='https' and parsed.hostname and not parsed.username and not parsed.password and parsed.port in (None,443):
                rows[key]['website']=url
    # Verified official sites, keyed by stable catalogue identity and exact name.
    # Do not require a Wikidata ID to associate an independently verified website.
    for key, name, website in (
        ('futuroscope', 'Futuroscope', 'https://www.futuroscope.com/fr/'),
        ('Q2350336', 'Esso Express', 'https://certasenergyretail.fr/nos-stations/'),
    ):
        row = rows.get(key)
        if row and merchant_name_key(row['name']) == merchant_name_key(name):
            if not row['website']:
                row['website'] = website
            print('VERIFIED SITE:', key, name, row['website'], flush=True)
    # Distinguish the existing TotalEnergies convenience-store chain from
    # BONJOURDRINK SAS (French beverage brand, SIREN 928039221).
    # Never reassign the NSI identity or its existing user cards.
    bonjour = rows.get('Q110278299')
    if bonjour and merchant_name_key(bonjour['name']) == 'bonjour':
        if not bonjour['website']:
            bonjour['website'] = 'https://services.totalenergies.fr/actualites/concepts-boutique'
    if not any((urlsplit(r.get('website', '')).hostname or '').removeprefix('www.') == 'bonjourdrink.co'
               for r in rows.values()):
        rows['manual-bonjourdrink'] = {
            'id': 'manual-bonjourdrink', 'name': 'Bonjour Drink',
            'category': 'Alimentation', 'fr': True, 'regions': [[['fr'], []]],
            'website': 'https://bonjourdrink.co/', 'catalogue': '', 'promotion': '', 'logo': ''
        }
    out.mkdir(parents=True,exist_ok=True)
    logos = out / 'logos'
    logos.mkdir(exist_ok=True)
    images = {}
    for row in rows.values():
        source = row['logo']
        if not source: continue
        if source not in images:
            target = hashlib.sha256(source.encode()).hexdigest()[:18] + '.webp'
            with Image.open(repo/'xx/stores'/source) as original:
                img = ImageOps.exif_transpose(original).convert('RGBA')
                img.thumbnail((128,128),Image.Resampling.LANCZOS)
                img.save(logos/target,quality=87)
            images[source] = target
        row['logo'] = images[source]
    supplement = Path(__file__).with_name('commons-logos.zip')
    if supplement.is_file():
        with zipfile.ZipFile(supplement) as pack:
            sources = json.loads(pack.read('sources.json'))
            for key, credit in sources.items():
                if key in rows and not rows[key]['logo']:
                    filename = credit['file']
                    assert re.fullmatch(r'wm-Q[0-9]+\.webp',filename)
                    (logos/filename).write_bytes(pack.read(filename))
                    rows[key]['logo'] = filename
            (out/'commons-sources.json').write_text(json.dumps(sources,ensure_ascii=False))
            print('Exact Commons candidates packaged:',sum(1 for r in rows.values() if r['logo'].startswith('wm-')))
    favicons = Path(__file__).with_name('favicon-logos.zip')
    if favicons.is_file():
        with zipfile.ZipFile(favicons) as pack:
            credits = json.loads(pack.read('sources.json'))
            used = {}
            for key, credit in credits.items():
                if key not in rows or rows[key]['logo']:
                    continue
                filename = credit['file']
                assert re.fullmatch(r'fav-[0-9a-f]{24}\.webp',filename)
                if credit['website'] != rows[key]['website']:
                    old_host = (urlsplit(credit['website']).hostname or '').removeprefix('www.')
                    new_host = (urlsplit(rows[key]['website']).hostname or '').removeprefix('www.')
                    if not old_host or old_host != new_host:
                        continue
                (logos/filename).write_bytes(pack.read(filename))
                rows[key]['logo'] = filename
                used[key] = credit
            (out/'favicon-sources.json').write_text(json.dumps(used,ensure_ascii=False))
            print(len(used),'favicons candidats intégrés au catalogue de test')
    # Exact brand identity for sites missing from the secure NSI snapshot.
    if 'Q110138105' in rows and not rows['Q110138105']['website']:
        rows['Q110138105']['website'] = 'https://acaiconcept.com/'
    reviewed_logos(rows, cache, logos, out)
    # Curated links: never assign French offers to a foreign chain with the same name.
    curated = json.loads(Path(__file__).with_name('catalogue-links.json').read_text())
    for row in rows.values():
        for item in curated:
            if fold(row['name']) not in {fold(n) for n in item['names']}:
                continue
            host = (urlsplit(row['website']).hostname or '').removeprefix('www.')
            if host != item['host'] and not (row['fr'] and not host):
                continue
            if not row['fr'] and not item['host'].endswith('.fr'):
                continue
            row['website'] = item['website']
            for key in ('catalogue','promotion'):
                if item.get(key):
                    row[key] = item[key]
    # Reviewed discovery records are pinned to an exact brand ID and official URL.
    reviewed = Path(__file__).with_name('reviewed-promotion-links.json')
    if reviewed.is_file():
        for key, entry in json.loads(reviewed.read_text()).items():
            if key not in rows or rows[key]['website'] != entry['website']:
                continue
            for field in ('catalogue','promotion'):
                value = entry.get(field,'')
                if value and not rows[key][field] and value != rows[key]['website']:
                    parsed = urlsplit(value)
                    if parsed.scheme == 'https' and parsed.hostname and not parsed.username and not parsed.password:
                        rows[key][field] = value
    assert set(identities.values()) <= set(rows), 'Source banner lost during enrichment'
    data = sorted(rows.values(),key=lambda r:(not r['fr'],fold(r['name']),r['id']))
    assert len(data)>=10000 and len(images)>1000 and any(r['catalogue'] for r in data)
    (out/'catalogue.json').write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')))
    print(len(data),'enseignes,',sum(bool(r['logo']) for r in data),'avec logo,',sum(bool(r['website']) for r in data),'avec site,',sum(bool(r['catalogue']) for r in data),'avec catalogue,',sum(bool(r['promotion']) for r in data),'avec promotions')

if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('cache',type=Path)
    p.add_argument('out',type=Path)
    args = p.parse_args()
    build(args.cache,args.out)
