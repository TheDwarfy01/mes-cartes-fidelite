"""Accumulate test-only official-site icon candidates, preserving previously accepted entries."""
import collections
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image

root = Path(sys.argv[1])
out = Path(sys.argv[2])
data = json.loads((root / 'candidates.json').read_text())
assert isinstance(data, dict)
accepted = {}
images = {}
if out.is_file():
    with zipfile.ZipFile(out) as z:
        accepted = json.loads(z.read('sources.json'))
        for item in accepted.values():
            name = item['file']
            if re.fullmatch(r'fav-[0-9a-f]{24}\.webp', name):
                images[name] = z.read(name)
groups = collections.defaultdict(set)
for item in list(accepted.values()) + list(data.values()):
    host = urlsplit(item['website']).hostname
    if host:
        groups[item['file'].removeprefix('fav-')].add(host.lower().removeprefix('www.'))
added = 0
for key, item in sorted(data.items()):
    file = item['file']
    if not re.fullmatch(r'[a-f0-9]{24}\.webp', file) or len(groups[file]) != 1:
        continue
    if not item['website'].startswith('https://') or not item['source'].startswith('https://'):
        continue
    try:
        blob = (root / 'icons' / file).read_bytes()
        if hashlib.sha256(blob).hexdigest()[:24] != file[:-5]:
            continue
        with Image.open(io.BytesIO(blob)) as img:
            if img.format != 'WEBP' or min(img.size) < 16 or max(img.size) > 128:
                continue
            img.verify()
    except (OSError, ValueError):
        continue
    if key in accepted and accepted[key]['website'] == item['website']:
        continue
    name = 'fav-' + file
    images[name] = blob
    accepted[key] = {**item, 'file':name, 'status':'test_candidate_unreviewed', 'license':'unknown'}
    added += 1
if added or not out.exists():
    tmp = out.with_suffix('.tmp')
    with zipfile.ZipFile(tmp, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr('sources.json', json.dumps(accepted,ensure_ascii=False,separators=(',',':'),sort_keys=True))
        for name, blob in sorted(images.items()):
            z.writestr(name,blob)
    tmp.replace(out)
print(json.dumps({'new_candidates':len(data),'added':added,'total_test_candidates':len(accepted),'unique_images':len(images)}))
