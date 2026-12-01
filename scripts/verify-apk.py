from pathlib import Path
from zipfile import ZipFile
import json
import sys

with ZipFile(sys.argv[1]) as apk:
    files = set(apk.namelist())
    rows = json.loads(apk.read('assets/catalogue.json'))
    assert len({r['id'] for r in rows}) == len(rows) >= 10000
    with_logo = [r for r in rows if r['logo']]
    assert len(with_logo) >= 5000
    assert all('assets/logos/' + r['logo'] in files for r in with_logo)
    assert {'assets/index.html', 'assets/wallet.js', 'assets/wallet.css'} <= files
    assert all(r[field].startswith('https://') for r in rows for field in ('catalogue','promotion') if r[field])
    print(f"APK vérifié : {len(rows)} enseignes, {len(with_logo)} fiches avec logo, "
          f"{sum(bool(r['website']) for r in rows)} sites, "
          f"{sum(bool(r['catalogue']) for r in rows)} catalogues, {sum(bool(r['promotion']) for r in rows)} promotions.")
