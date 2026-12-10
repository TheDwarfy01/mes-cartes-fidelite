from pathlib import Path
from zipfile import ZipFile
import json
import sys
import unicodedata
from catalogue import catalogue_exclusion_reason, france_scope, european_scope

with ZipFile(sys.argv[1]) as apk:
    files = set(apk.namelist())
    rows = json.loads(apk.read('assets/catalogue.json'))
    assert len({r['id'] for r in rows}) == len(rows) >= 300
    assert not any(catalogue_exclusion_reason(r) for r in rows), 'Excluded entry leaked into APK'
    assert all(r['logo'] and r['website'].strip() for r in rows), 'Incomplete merchant leaked into APK'
    assert all(r.get('market_scope') == (european_scope(r) or 'complete_other_markets') for r in rows), 'Invalid market scope in APK'
    order = {'curated_fr':0,'explicit_fr':0,'explicit_europe':1,'worldwide_review':2,'complete_other_markets':3}
    ranks = [order[r['market_scope']] for r in rows]
    assert ranks == sorted(ranks), 'France/Europe catalogue priority lost'
    assert not european_scope({'regions':[[['us'],[]]]})
    assert not european_scope({'regions':[[['ca','mx'],[]]]})
    for code in ('gb','be','de','es','it','ch','no','pt'):
        assert european_scope({'regions':[[[code],[]]]}) == 'explicit_europe'
    assert european_scope({'regions':[[['001'],['fr']]]}) == 'worldwide_review'
    assert not france_scope({'regions':[[['us'],[]]]})
    assert not france_scope({'regions':[[['001'],['fr']]]})
    assert france_scope({'regions':[[['001'],[]]]}) == 'worldwide_review'
    assert france_scope({'regions':[[['fr'],[]]]}) == 'explicit_fr'
    assert france_scope({'regions':[[['fr-75'],[]]]}) == 'explicit_fr'
    for name in ('City of Dallas','City of Edinburgh Council','Alabama State Parks','Gemeente Elburg','(Wohnungsgesellschaft)','Аптека','101文具天堂'):
        assert catalogue_exclusion_reason({'name':name,'category':'Sports et loisirs'}), name
    for name in ('Futuroscope','Disneyland Paris','Europa-Park','On Air','Parc Astérix','Bébé 9','1-2-3','4℃'):
        assert not catalogue_exclusion_reason({'name':name,'category':'Sports et loisirs'}), name
    with_logo = [r for r in rows if r['logo']]
    assert len(with_logo) >= 200
    assert all('assets/logos/' + r['logo'] in files for r in with_logo)
    assert {'assets/index.html', 'assets/wallet.js', 'assets/wallet.css'} <= files
    assert all(r[field].startswith('https://') for r in rows for field in ('catalogue','promotion') if r[field])
    def fold(s):
        return ''.join(ch for ch in unicodedata.normalize('NFKD', s.casefold()) if ch.isalnum())
    leclerc = next(r for r in rows if r['id'] == 'Q1273376')
    assert fold(leclerc['name']) == 'eleclerc', 'Missing canonical E.Leclerc'
    assert leclerc['fr'] and leclerc['category'] == 'Alimentation'
    assert leclerc['website'] == 'https://www.e.leclerc/'
    assert leclerc['catalogue'] == 'https://www.e.leclerc/prospectus'
    assert leclerc['logo'] and 'assets/logos/'+leclerc['logo'] in files, 'Missing E.Leclerc logo'
    for name in ('eleclercexpress','centrecommercialeleclerc'):
        variants = [r for r in rows if fold(r['name']) == name]
        assert all(r['id'] != leclerc['id'] and r['logo'] and r['website'] for r in variants), 'Invalid Leclerc variant: '+name
    priority = {'eleclerc','eleclercexpress','centrecommercialeleclerc','atol','atollesopticiens','atolopticiens','atolmonopticien','arkose','aromazone','8ahuit','acaiconcept','kyriad','lidl','mcdonalds','burgerking','costco','costcowholesale','metro','metrocashcarry','autobacs','cora','corapro','memphis','memphiscoffee','memphisrestaurant','memphisamericanrestaurant','ikea','ikeafamily','starbucks','starbuckscoffee','starbucksrewards','velizy2','westfieldvelizy2','zodio'}
    print('PRIORITY APK ICON AUDIT:',json.dumps([{'name':r['name'],'id':r['id'],'website':r['website'],'logo':r['logo']} for r in rows if fold(r['name']) in priority],ensure_ascii=False))
    reviewed = json.loads(apk.read('assets/reviewed-logo-sources.json'))
    for key in ('Q2818601','Q56317220'):
        row = next(r for r in rows if r['id']==key)
        assert row['logo']==reviewed[key]['file'] and 'assets/logos/'+row['logo'] in files
    for key in ('Q151954','Q38076','Q177054','Q715583','Q7886426','Q169167','Q686643','Q54078','Q37158','legacy-velizy2','legacy-zodio'):
        assert reviewed[key]['file'] == 'reviewed-'+key+'.webp'
        assert 'assets/logos/'+reviewed[key]['file'] in files, 'Missing priority import logo: '+key
    print(f"APK vérifié : {len(rows)} enseignes, {len(with_logo)} fiches avec logo, "
          f"{sum(bool(r['website']) for r in rows)} sites, "
          f"{sum(bool(r['catalogue']) for r in rows)} catalogues, {sum(bool(r['promotion']) for r in rows)} promotions.")
