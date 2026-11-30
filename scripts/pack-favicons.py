"""Prepare test-only favicon assets from the pinned discovery artifact."""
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
assert len(data) == 3510
groups = collections.defaultdict(set)
for item in data.values():
    host = urlsplit(item['website']).hostname
    if not host:
        continue
    groups[item['file']].add(host.lower().removeprefix('www.'))
accepted = {}
images = {}
for key, item in data.items():
    file = item['file']
    if not re.fullmatch(r'[a-f0-9]{24}\.webp', file) or len(groups[file]) != 1:
        continue
    if not item['website'].startswith('https://') or not item['source'].startswith('https://'):
        continue
    blob = (root / 'icons' / file).read_bytes()
    if hashlib.sha256(blob).hexdigest()[:24] != file[:-5]:
        raise ValueError('Unexpected image digest')
    with Image.open(io.BytesIO(blob)) as img:
        if img.format != 'WEBP' or min(img.size) < 16 or max(img.size) > 128:
            continue
        img.verify()
    name = 'fav-' + file
    images[name] = blob
    accepted[key] = {**item, 'file':name, 'status':'test_candidate_unreviewed', 'license':'unknown'}
assert 'Q96373178' in accepted, "Barry's candidate missing"
assert 3000 <= len(accepted) <= 3361
with zipfile.ZipFile(out, 'w', compression=zipfile.ZIP_DEFLATED) as z:
    z.writestr('sources.json', json.dumps(accepted,ensure_ascii=False,separators=(',',':')))
    for name, blob in sorted(images.items()):
        z.writestr(name,blob)
print(json.dumps({'accepted_test_candidates':len(accepted),'excluded':len(data)-len(accepted),'unique_images':len(images)}))
