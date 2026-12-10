"""Report-only audit: never replace official URLs or declare visual approval automatically."""
import argparse, concurrent.futures, importlib.util, json, hashlib
from pathlib import Path
from urllib.parse import urlsplit
from collections import Counter, defaultdict
spec=importlib.util.spec_from_file_location('discovery',Path(__file__).with_name('discover-favicons.py'))
core=importlib.util.module_from_spec(spec)
spec.loader.exec_module(core)
FAMILIES={
 'Coopérative U':['Super U','Hyper U','U Express','Utile','Station U','Super U Drive','Hyper U Drive','Courses U','U Location'],
 'Les Mousquetaires':['Intermarché','Intermarché Hyper','Intermarché Super','Intermarché Contact','Intermarché Express','Intermarché Drive','Netto','Bricomarché','Brico Cash','Bricorama','Roady'],
 'Carrefour':['Carrefour','Carrefour Market','Carrefour City','Carrefour Contact','Carrefour Express','Carrefour Montagne','Carrefour Drive','Promocash','Supeco','8 à Huit'],
 'E.Leclerc':['E.Leclerc','E.Leclerc Drive','E.Leclerc Express','E.Leclerc Location','Brico E.Leclerc','Jardi E.Leclerc','Espace Culturel E.Leclerc'],
 'Auchan':['Auchan','Auchan Supermarché','Auchan Drive','Auchan Piéton','My Auchan'],
 'Casino':['Casino','Petit Casino','Vival','Spar','Monoprix','Monop\'','Franprix'],
 'Autres':['Darty','Fnac','Boulanger','GO Sport','Nocibé','Bébé 9','TotalEnergies','Esso Express','Shell Select','Kyriad','Première Classe','Balladins','Éram','Jennyfer','Naf Naf','Phildar','MATY','Cleor','Louis Pion','Julien d’Orcel','Naturalia','Tang Frères','Palais des Thés','Hippopotamus','3 Brasseurs','Euromaster','Delko','France Pare-Brise','Galeries Lafayette','Mondial Tissus','Maison de la Presse']}
def main(source,prod,out):
    rows=json.loads(source.read_text()); packaged=json.loads(prod.read_text()); out.mkdir(exist_ok=True,parents=True)
    by_name=defaultdict(list)
    for row in packaged: by_name[core.fold(row['name'])].append(row)
    src_names=defaultdict(list)
    for row in rows: src_names[core.fold(row['name'])].append(row)
    families=[]
    for group,names in FAMILIES.items():
        for name in names:
            key=core.fold(name); entries=by_name[key]; initial=src_names[key]
            families.append({'group':group,'name':name,'status':'visible_fr' if any(core.visible_in_france(r) for r in entries) else 'present_other_scope' if entries else 'excluded' if initial else 'absent_source','records':entries or initial})
    (out/'french-families-audit.json').write_text(json.dumps(families,ensure_ascii=False,indent=2))
    france=[r for r in rows if core.visible_in_france(r)]
    def check(row):
        site=row.get('website',''); result={'id':row['id'],'name':row['name'],'website':site,'logo':row.get('logo',''),'status':'missing_site'}
        if site:
            try:
                final,raw=core.fetch(site); identity=core.SiteIdentity(); identity.feed(raw.decode('utf-8',errors='replace'))
                result.update(final_url=final,declared_names=identity.names[:20],status='exact_declared_name' if any(core.fold(n)==core.fold(row['name']) for n in identity.names) else 'identity_review_required')
            except Exception as e: result.update(status='unreachable_or_rate_limited',error=type(e).__name__)
        return result
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool: audit=list(pool.map(check,france))
    (out/'french-sites-audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2))
    logos=defaultdict(list)
    for row in packaged:
        if row.get('logo'): logos[row['logo']].append({'id':row['id'],'name':row['name'],'website':row.get('website','')})
    shared=[{'file':k,'records':v,'status':'visual_review_required'} for k,v in logos.items() if len(v)>1]
    (out/'shared-logo-audit.json').write_text(json.dumps(shared,ensure_ascii=False,indent=2))
    report={'france_rows_audited':len(france),'site_status':dict(Counter(r['status'] for r in audit)),'family_status':dict(Counter(r['status'] for r in families)),'shared_logo_groups':len(shared),'visual_approval':False}
    (out/'french-audit-summary.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print('FRENCH AUDIT:',json.dumps(report,ensure_ascii=False),flush=True)
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('source',type=Path);p.add_argument('prod',type=Path);p.add_argument('out',type=Path);a=p.parse_args();main(a.source,a.prod,a.out)
