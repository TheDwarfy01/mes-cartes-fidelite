package com.thedwarfy01.mescartesfidelite

import android.graphics.BitmapFactory
import android.util.Base64
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.google.zxing.BinaryBitmap
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class WalletDeviceTest {
    private fun js(scenario: ActivityScenario<MainActivity>, script: String): String {
        val result = ArrayBlockingQueue<String>(1)
        scenario.onActivity { activity ->
            val root = activity.findViewById<ViewGroup>(android.R.id.content)
            ((root.getChildAt(0) as ViewGroup).getChildAt(0) as WebView).evaluateJavascript(script) { result.offer(it) }
        }
        return result.poll(10, TimeUnit.SECONDS) ?: error("WebView sans réponse")
    }
    private fun waitHome(scenario: ActivityScenario<MainActivity>) {
        for (i in 1..100) {
            if (js(scenario,"document.querySelector('.fab,.loyalty-toolbar') !== null") == "true") return
            if (js(scenario,"screen === 'setup'") == "true")
                js(scenario,"document.querySelector('#main input').value='Profil test';Array.from(document.querySelectorAll('#main button')).find(b=>b.textContent.startsWith('Continuer sans')).click()")
            Thread.sleep(200)
        }
        error("Portefeuille non chargé")
    }
    @Test fun importedUnknownCardCanSelectBrandOrStayCustom() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val previous=js(scenario,"profile().id")
            try {
                assertEquals("true",js(scenario,"(()=>{walletEvent('imported',JSON.stringify({version:1,name:'Test matching Android',cards:[{name:'Carrefor',brand:'',value:'001234567',format:'CODE_128',note:'À conserver',fav:true},{name:'Carte privée ZXYZQ',brand:'',value:'0001234',format:'CODE_128',note:'Personnel',fav:false}]}));return screen==='brand-review'&&profile().cards.length===2;})()"))
                assertEquals("true",js(scenario,"(()=>{const choice=[...document.querySelectorAll('.brand-review-choice')].find(b=>b.querySelector('b')?.textContent==='Carrefour');if(!choice)return false;choice.click();return true;})()"))
                assertEquals("true",js(scenario,"(()=>{const c=profile().cards.find(x=>x.name==='Carrefor');return !!c.brand&&byId.get(c.brand).name==='Carrefour'&&c.value==='001234567'&&c.note==='À conserver'&&c.fav;})()"))
                assertEquals("true",js(scenario,"(()=>{const choice=[...document.querySelectorAll('button')].find(b=>b.textContent==='Conserver comme carte personnalisée');if(!choice)return false;choice.click();const c=profile().cards.find(x=>x.name==='Carte privée ZXYZQ');return screen==='home'&&c.brandCustom===true&&c.brand===''&&c.value==='0001234';})()"))
                assertEquals("true",js(scenario,"decodeProfile(JSON.parse(backupData(profile()))).cards.some(c=>c.name==='Carte privée ZXYZQ'&&c.brandCustom===true)"))
            } finally {
                js(scenario,"(()=>{const old=JSON.parse(JSON.stringify("+previous+"));state.profiles=state.profiles.filter(p=>p.name!=='Test matching Android'||p.id===old);state.active=old;save();openWallet('dashboard');})()")
            }
        }
    }
    @Test fun countryFilterUsesProfileAndCatalogueScopes() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            try {
                assertEquals("true",js(scenario,"(()=>{const p=profile();prefs();const field=document.querySelector('#brand-country-mode');field.value='FR';field.onchange();return countryMode(p)==='FR'&&countryMode(fresh('Autre'))==='all'&&JSON.parse(fullExport()).profiles.some(x=>x.brandRegion==='FR')&&brandInCountry({regions:[[['001'],['fr']]]},'US')&&!brandInCountry({regions:[[['001'],['fr']]]},'FR')&&brandInCountry({regions:[[['us-ca'],[]]]},'US');})()"))
                assertEquals("true",js(scenario,"(()=>{giftMode=false;query='';picker();const hits=brands.filter(b=>brandInCountry(b,'FR'));return hits.length>0&&hits.length<brands.length&&document.querySelector('#picker-country').value==='FR'&&document.querySelector('.brand-picker-count').textContent===hits.length.toLocaleString('fr-FR')+' enseignes';})()"))
                assertEquals("true",js(scenario,"(()=>{const p=profile();p.brandRegion='auto';p.detectedCountry='BE';return effectiveCountry(p)==='BE'&&effectiveCountry(fresh('Autre'))==='all';})()"))
            } finally {
                js(scenario,"profile().brandRegion='all';delete profile().detectedCountry;save();openWallet('dashboard')")
            }
        }
    }
    @Test fun compactProfileHeaderAndCountryTargetApplyAutomaticFilter() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            try {
                assertEquals("true", js(scenario,"(()=>{const p=profile();p.brandRegion='all';delete p.detectedCountry;prefs();const b=document.querySelector('#brand-country-locate');return !!b&&!b.hidden&&!b.disabled&&document.querySelector('#section .settings-title').textContent==='Profils et préférences'&&document.querySelectorAll('#main .settings-card').length>=8&&!document.querySelector('#main h1')&&!!document.querySelector('#official-website');})()"))
                // Simulate the native result without requesting emulator location permission.
                assertEquals("true", js(scenario,"(()=>{const p=profile(),before=JSON.stringify(p.cards);countryPending=p.id;document.querySelector('#brand-country-locate').click();window.walletEvent('country-result',p.id,'FR');return countryMode(p)==='auto'&&effectiveCountry(p)==='FR'&&document.querySelector('#brand-country-status').textContent.includes('France')&&document.querySelector('#brand-country-mode').selectedOptions[0].textContent.includes('France')&&JSON.stringify(p.cards)===before;})()"))
                assertEquals("true",js(scenario,"(()=>{const p=profile(),f=document.querySelector('#brand-country-mode');f.value='BE';f.onchange();return effectiveCountry(p)==='BE'&&document.querySelector('#brand-country-locate').getAttribute('aria-pressed')==='false';})()"))
            } finally {
                js(scenario,"countryPending=null;profile().brandRegion='all';delete profile().detectedCountry;save();openWallet('dashboard')")
            }
        }
    }
    @Test fun profileActionsUseAlignedClickableRows() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true", js(scenario,"(()=>{prefs();return ['settings-trash','official-website'].every(id=>{const b=document.getElementById(id),h=b?.querySelector('.settings-card-head'),a=b?.lastElementChild;if(!b||!h||!a)return false;const r=b.getBoundingClientRect(),hr=h.getBoundingClientRect(),ar=a.getBoundingClientRect();return b.tagName==='BUTTON'&&b.classList.contains('settings-card')&&a.tagName.toLowerCase()==='svg'&&!!b.getAttribute('aria-label')&&ar.left>=hr.right&&Math.abs((ar.top+ar.bottom)/2-(hr.top+hr.bottom)/2)<2&&r.right-ar.right<25;});})()"))
            assertEquals("true", js(scenario,"(()=>{document.querySelector('#settings-trash').click();return screen==='trash';})()"))
        }
    }

    @Test fun databaseInventoryRequiresConfirmationAndProtectsDivergentCopies() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{prefs();const id=profile().id;window.walletEvent('database-inventory',id,JSON.stringify({active:'Famille.json',candidates:[{name:'Copie identique.json',uri:'test-copy',state:'Copie identique',count:3,deletable:true},{name:'Ancienne différente.json',uri:'test-other',state:'Contenu différent',count:2,deletable:false}]}));const area=document.querySelector('#database-inventory');return area.textContent.includes('Famille.json')&&area.textContent.includes('Ancienne différente.json')&&[...area.querySelectorAll('button')].filter(b=>b.textContent==='Supprimer cette copie').length===1;})()"))
            assertEquals("true",js(scenario,"(()=>{document.querySelector('#settings-backup').open=true;document.querySelector('#database-inventory button').click();const d=document.querySelector('dialog[open]');if(!d||!d.textContent.includes('aucun autre téléphone'))return false;[...d.querySelectorAll('button')].find(b=>b.textContent==='Conserver').click();return !document.querySelector('dialog[open]')&&document.querySelector('#database-inventory').textContent.includes('Copie identique.json');})()"))
        }
    }

    @Test fun supportIconAndGroupedBackupStayAccessible() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true", js(scenario,"(()=>{prefs();const root=document.querySelector('#settings-backup'),gift=document.querySelector('header #settings-support-button');return !!root&&!!gift&&!document.querySelector('#settings-support')&&root.contains(document.querySelector('#settings-export'))&&root.contains(document.querySelector('#settings-profile-backup'))&&(!profile().link?!!root.querySelector('#settings-backup-auto'):true);})()"))
            assertEquals("true", js(scenario,"(()=>{document.querySelector('#settings-support-button').click();const d=document.querySelector('#settings-support-dialog');return d.open&&d.querySelectorAll('button').length===5;})()"))
            assertEquals("true", js(scenario,"(()=>{window.goBack();return screen==='settings'&&!document.querySelector('#settings-support-dialog').open;})()"))
            assertEquals("true", js(scenario,"(()=>{const root=document.querySelector('#settings-backup');root.querySelector('summary').click();return root.open&&root.querySelector('#settings-export button')!==null;})()"))
            assertEquals("true", js(scenario,"(()=>{openWallet('dashboard');return !document.querySelector('#settings-support-button');})()"))
        }
    }
    @Test fun startupScreenIsPerProfileAndPersistsAcrossRestart() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            try {
                assertEquals("true",js(scenario,"(()=>{prefs();const field=document.querySelector('#startup-view');field.value='shopping';field.onchange();return startupView()==='shopping'&&startupView(fresh('Autre'))==='dashboard'&&JSON.parse(fullExport()).profiles.some(p=>p.startupView==='shopping');})()"))
                scenario.recreate()
                var opened=false
                for(i in 1..100){
                    if(js(scenario,"typeof startupView==='function'&&screen==='shopping'&&startupView()==='shopping'")=="true"){opened=true;break}
                    Thread.sleep(200)
                }
                assertTrue("La liste de courses doit s'ouvrir au démarrage",opened)
                assertEquals("true",js(scenario,"(()=>{prefs();const field=document.querySelector('#startup-view');field.value='gifts';field.onchange();openStartup();return screen==='home'&&homeView==='gifts'&&giftMode;})()"))
                assertEquals("true",js(scenario,"(()=>{profile().startupView='invalid';return startupView()==='dashboard';})()"))
            } finally {
                js(scenario,"profile().startupView='dashboard';save();openStartup()")
            }
        }
    }
    @Test fun homeShowsLiveStatusIndicators() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true", js(scenario, "!!document.querySelector('#drive-status') && !!document.querySelector('#version-status')"))
            js(scenario, "window.walletEvent('release-check',JSON.stringify({kind:'available',text:'Version · Mise à jour disponible'}))")
            assertEquals("true", js(scenario, "document.querySelector('#version-status').dataset.kind==='available' && document.querySelector('#version-status').getAttribute('aria-label').includes('Mise à jour disponible')"))
        }
    }
    @Test fun cloudKeepsVerifiedStatusDuringRefreshAndShowsActualFailure() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true", js(scenario, "(()=>{const p=profile(),d=document.querySelector('#drive-status');window.walletEvent('drive-check',p.id,JSON.stringify({kind:'ok',text:'Drive · Copie vérifiée'}));requestDriveCheck(p,true);return d.dataset.kind==='ok'&&d.querySelector('.wallet-status-value').textContent==='Vérifié';})()"))
            assertEquals("true", js(scenario, "(()=>{const p=profile(),d=document.querySelector('#drive-status');window.walletEvent('drive-check',p.id,JSON.stringify({kind:'error',text:'Drive · Non vérifiable'}));return d.dataset.kind==='error'&&d.querySelector('.wallet-status-value').textContent==='Erreur'&&!!document.querySelector('#lia-activity-status .wallet-status-name');})()"))
        }
    }
    @Test fun dashboardUsesCounterAndFiveNavigationTabs() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true", js(scenario,"homeView==='dashboard' && !!document.querySelector('.wallet-counter') && document.querySelectorAll('.wallet-nav-item').length===5 && !document.querySelector('.home-status')"))
            js(scenario,"document.querySelector('.wallet-counter').click()")
            assertEquals("true", js(scenario,"homeView==='cards' && !document.querySelector('.wallet-counter') && !!document.querySelector('#loyalty-tab[aria-current=page]')"))
            js(scenario,"window.goBack()")
            assertEquals("true", js(scenario,"homeView==='dashboard' && !!document.querySelector('.wallet-counter')"))
            js(scenario,"document.querySelector('#gift-tab').click()")
            assertEquals("true", js(scenario,"homeView==='gifts' && giftMode && !document.querySelector('.wallet-counter')"))
        }
    }
    @Test fun setupAllowsOfflineProfileAndPersists() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            js(scenario,"state.setupDone=false;save();setup()")
            assertEquals("true", js(scenario,"screen==='setup' && document.querySelector('#main .primary').textContent.includes('Google Drive')"))
            assertEquals("true", js(scenario,"(()=>{const a=[...document.querySelectorAll('.setup-actions button')],r=a.map(b=>b.getBoundingClientRect());return !!document.querySelector('.welcome-hero') && a.length===3 && r.every(x=>Math.abs(x.width-r[0].width)<1) && r[1].top-r[0].bottom>=8 && r[2].top-r[1].bottom>=8})()"))
            js(scenario,"document.querySelector('#main input').value='Mon test';Array.from(document.querySelectorAll('#main button')).find(b=>b.textContent.startsWith('Continuer sans')).click()")
            scenario.recreate()
            waitHome(scenario)
            assertEquals("true", js(scenario,"state.setupDone && profile().name==='Mon test'"))
        }
    }
    @Test fun nativeWebViewDoesNotOverlapSystemBarsAndFooterStaysVisible() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            scenario.onActivity { activity ->
                val root = activity.findViewById<ViewGroup>(android.R.id.content)
                val safeRoot = root.getChildAt(0) as ViewGroup
                val web = safeRoot.getChildAt(0) as WebView
                val insets = checkNotNull(androidx.core.view.ViewCompat.getRootWindowInsets(safeRoot))
                    .getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars() or androidx.core.view.WindowInsetsCompat.Type.displayCutout())
                val rootPosition = IntArray(2)
                val webPosition = IntArray(2)
                safeRoot.getLocationOnScreen(rootPosition)
                web.getLocationOnScreen(webPosition)
                assertTrue("WebView top overlaps system bar", webPosition[1] >= rootPosition[1] + insets.top)
                assertTrue("WebView bottom overlaps navigation bar", webPosition[1] + web.height <= rootPosition[1] + safeRoot.height - insets.bottom)
                assertTrue(webPosition[0] >= rootPosition[0] + insets.left)
                assertTrue(webPosition[0] + web.width <= rootPosition[0] + safeRoot.width - insets.right)
            }
            assertEquals("true", js(scenario, "(()=>{const f=document.querySelector('.fab'),h=document.querySelector('header').getBoundingClientRect(),r=f.getBoundingClientRect(),m=document.querySelector('main').getBoundingClientRect();const n=document.querySelector('#home-actions').getBoundingClientRect();return f.parentElement.id==='main' && h.top>=0 && r.bottom<=m.bottom && r.top>=m.top && r.right<=innerWidth-12 && n.top>=m.bottom && n.bottom<=innerHeight && document.querySelectorAll('.wallet-nav-item').length===5 && !document.querySelector('.home-status')})()"))
            js(scenario, "document.querySelector('.fab').click()")
            assertEquals("true", js(scenario, "document.querySelector('#home-actions').hidden && !document.querySelector('.fab')"))
        }
    }
    @Test fun blackThemePersistsAndAddButtonStaysInsideViewport() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true", js(scenario, "(()=>{const r=document.querySelector('.fab').getBoundingClientRect();return r.bottom <= innerHeight-20 && r.top>=0 && r.right<=innerWidth-12})()"))
            js(scenario, "prefs();const t=document.querySelector('select option[value=dark]').parentElement;t.value='black';t.onchange();")
            assertEquals("\"rgb(0, 0, 0)\"", js(scenario, "getComputedStyle(document.body).backgroundColor"))
            scenario.recreate()
            waitHome(scenario)
            assertEquals("\"dark\"", js(scenario, "document.documentElement.dataset.theme"))
            assertEquals("\"black\"", js(scenario, "document.documentElement.dataset.palette"))
            assertEquals("\"rgb(0, 0, 0)\"", js(scenario, "getComputedStyle(document.body).backgroundColor"))
            js(scenario, "state.theme='system';applyTheme();save()")
        }
    }
    @Test fun giftsReuseCompactToolbarAndIndependentLayouts() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val previous=js(scenario,"profile().id")
            try {
                assertEquals("true",js(scenario,"(()=>{const p=fresh('Test cadeaux UI');p.cards=[{id:uid(),kind:'gift',name:'Test Cadeau',value:'',format:'CODE_128',note:'Noël',fav:false,initialCents:5000,balanceCents:3000,expiry:'2099-12-31',brandCustom:true},{id:uid(),kind:'voucher',name:'Test Bon',value:'123456789',format:'CODE_128',note:'',fav:false,unit:'percent',amount:3000,used:false,brandCustom:true},{id:uid(),name:'Test Fidélité',value:'123',format:'CODE_128',note:'',fav:false,brandCustom:true}];state.profiles.push(p);state.active=p.id;save();setViewPrefs(p,'cards',{layout:'compact'});setViewPrefs(p,'gifts',{layout:'flip'});openWallet('gifts');return document.querySelectorAll('.loyalty-toolbar .loyalty-icon').length===4&&document.querySelectorAll('.loyalty-flip-trigger').length===2&&document.querySelector('.loyalty-gift-summary').textContent.includes('30,00')&&viewPrefs(p,'cards').layout==='compact';})()"))
                assertEquals("true",js(scenario,"(()=>{const cards=[...document.querySelectorAll('.loyalty-flip-trigger')];const gift=cards.find(b=>b.textContent.includes('Test Cadeau')),bon=cards.find(b=>b.textContent.includes('Test Bon'));gift.click();if(!gift.querySelector('.loyalty-gift-no-code')||screen!=='home')return false;bon.click();if(!bon.querySelector('.loyalty-flip-code img')||gift.classList.contains('is-flipped'))return false;openWallet('cards');return document.querySelectorAll('.layout-compact .loyalty-item').length===1;})()"))
                assertEquals("true",js(scenario,"(()=>{openWallet('gifts');document.querySelector('.loyalty-toolbar button').click();return screen==='gift-type';})()"))
            } finally {
                js(scenario,"(()=>{state.profiles=state.profiles.filter(p=>p.name!=='Test cadeaux UI');state.active="+previous+";save();openWallet('dashboard');})()")
            }
        }
    }
    @Test fun sharedCardMergePreservesIndependentEditsAndDeletions() {
        fun card(id: String, note: String, time: Long) = org.json.JSONObject()
            .put("id",id).put("name",id).put("value","123").put("format","CODE_128")
            .put("note",note).put("modifiedAt",time)
        fun profile(cards: List<org.json.JSONObject>, trash: List<org.json.JSONObject> = emptyList()) =
            org.json.JSONObject().put("version",1).put("name","Famille")
                .put("cards",org.json.JSONArray(cards)).put("deletedCards",org.json.JSONArray(trash)).toString()
        val a=card("A","ancien A",100)
        val b=card("B","ancien B",100)
        val base=profile(listOf(a,b))
        val local=profile(listOf(card("A","modifié localement",200),b,card("C","ajout",210)))
        val remote=profile(listOf(a,card("B","modifié à distance",220)))
        val merged=SharedCardMerge.merge(local,remote,base)
        val expected=profile(listOf(card("A","modifié localement",200),card("B","modifié à distance",220),card("C","ajout",210)))
        assertTrue(SharedCardMerge.equivalent(merged,expected))
        val deletion=org.json.JSONObject().put("id","A").put("deletedAt",300).put("card",a)
        val removed=SharedCardMerge.merge(merged,profile(listOf(b),listOf(deletion)),base)
        val decoded=org.json.JSONObject(removed)
        assertFalse((0 until decoded.getJSONArray("cards").length()).any { decoded.getJSONArray("cards").getJSONObject(it).getString("id")=="A" })
        assertEquals("modifié localement",decoded.getJSONArray("deletedCards").getJSONObject(0).getJSONObject("card").getString("note"))
        val stale=SharedCardMerge.merge(removed,base,removed)
        assertTrue(SharedCardMerge.equivalent(removed,stale))
        val newer=SharedCardMerge.merge(profile(listOf(card("A","dernier",500))),profile(listOf(card("A","avant",400))),profile(listOf(card("A","dernier",500))))
        assertEquals("dernier",org.json.JSONObject(newer).getJSONArray("cards").getJSONObject(0).getString("note"))
        val legacy=SharedCardMerge.merge(profile(listOf(a)),profile(listOf(b)),profile(emptyList()))
        assertEquals(2,org.json.JSONObject(legacy).getJSONArray("cards").length())
    }

    @Test fun deletedCardsCanBeRestoredWithNewIdentityAndTimestamp() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val previous=js(scenario,"profile().id")
            try {
                assertEquals("true",js(scenario,"(()=>{const p=fresh('Test corbeille');p.cards=[{id:uid(),name:'Carte corbeille',value:'1234',format:'CODE_128',note:'Note',fav:false,brandCustom:true}];state.profiles.push(p);state.active=p.id;save();const c=p.cards[0],time=c.modifiedAt;setViewPrefs(p,'cards',{layout:'flip'});if(!time||c.modifiedAt!==time)return false;c.note='Modifiée';save();if(c.modifiedAt<=time)return false;p.cards=[];save();const t=deletedCards(p)[0];return t.id===c.id&&t.card.note==='Modifiée'&&t.deletedAt>c.modifiedAt;})()"))
                assertEquals("true",js(scenario,"(()=>{const p=profile(),t=deletedCards(p)[0];const decoded=decodeProfile(JSON.parse(backupData(p)),true);if(decoded.deletedCards[0].id!==t.id)return false;trashPage();[...document.querySelectorAll('button')].find(b=>b.textContent==='Restaurer la carte').click();return p.cards.length===1&&p.cards[0].id!==t.id&&p.cards[0].restoredFrom===t.id&&p.cards[0].modifiedAt>0&&deletedCards(p).length===1;})()"))
            } finally {
                js(scenario,"(()=>{state.profiles=state.profiles.filter(p=>p.name!=='Test corbeille');state.active="+previous+";save();openWallet('dashboard');})()")
            }
        }
    }

    @Test fun cardDetailsUseWhiteFrameAndInlineEditor() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val previous=js(scenario,"profile().id")
            try {
                assertEquals("true",js(scenario,"(()=>{const p=fresh('Test fiche intégrée');p.cards=[{id:uid(),name:'Carte test fiche',value:'123456789',format:'CODE_128',note:'Note initiale',fav:false,brandCustom:true}];state.profiles.push(p);state.active=p.id;save();detail(p.cards[0].id);const frame=document.querySelector('.card-code-frame');return screen==='card'&&!!frame.querySelector('.code')&&frame.querySelector('.num').textContent==='123456789'&&getComputedStyle(frame).backgroundColor==='rgb(255, 255, 255)'&&document.querySelector('.card-inline-editor').hidden;})()"))
                assertEquals("true",js(scenario,"(()=>{document.querySelector('.card-favorite').click();return profile().cards[0].fav===true&&document.querySelector('.card-favorite').getAttribute('aria-pressed')==='true';})()"))
                assertEquals("true",js(scenario,"(()=>{document.querySelector('.card-edit-toggle').click();const editor=document.querySelector('.card-inline-editor');return screen==='card'&&!editor.hidden&&!!document.querySelector('.card-code-frame')&&editor.querySelector('textarea').value==='Note initiale';})()"))
                assertEquals("true",js(scenario,"(()=>{const editor=document.querySelector('.card-inline-editor');editor.querySelector('textarea').value='Note modifiée';editor.querySelector('textarea').dispatchEvent(new Event('input'));window.walletEvent('scanned','987654321','CODE_128');return screen==='card'&&!editor.hidden&&editor.querySelector('textarea').value==='Note modifiée'&&[...editor.querySelectorAll('input')].some(i=>i.value==='987654321');})()"))
                assertEquals("true",js(scenario,"(()=>{document.querySelector('.card-inline-editor .primary').click();const c=profile().cards[0];return screen==='card'&&document.querySelector('.card-inline-editor').hidden&&c.note==='Note modifiée'&&c.value==='987654321'&&document.querySelector('.card-code-frame .num').textContent===c.value;})()"))
                assertEquals("true",js(scenario,"(()=>{document.querySelector('.card-edit-toggle').click();document.querySelector('.card-inline-editor textarea').value='Non enregistré';document.querySelector('.card-edit-cancel').click();return screen==='card'&&document.querySelector('.card-inline-editor').hidden&&profile().cards[0].note==='Note modifiée';})()"))
            } finally {
                js(scenario,"(()=>{state.profiles=state.profiles.filter(p=>p.name!=='Test fiche intégrée');state.active="+previous+";save();openWallet('dashboard');})()")
            }
        }
    }

    @Test fun flipCardsStayOnListAndLayoutSurvivesRecreation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val previous=js(scenario,"profile().id")
            try {
                assertEquals("true",js(scenario,"(()=>{const p=fresh('Test XXL');p.startupView='cards';p.cards=[{id:uid(),name:'Test A',value:'123456789',format:'CODE_128',note:'Note',holderFirstName:'Alex',holderLastName:'Martin',cardScope:'family',fav:false,brandCustom:true},{id:uid(),name:'Test B',value:'QR test',format:'QR_CODE',note:'',fav:false,brandCustom:true}];state.profiles.push(p);state.active=p.id;save();setViewPrefs(p,'cards',{layout:'flip'});openWallet('cards');const items=[...document.querySelectorAll('.loyalty-flip-trigger')];items[0].click();return screen==='home'&&items.length===2&&items[0].classList.contains('is-flipped')&&!!items[0].querySelector('.loyalty-flip-code img')&&!items[1].classList.contains('is-flipped');})()"))
                assertEquals("true",js(scenario,"(()=>{const card=document.querySelector('.loyalty-flip-trigger'),meta=card.querySelector('.loyalty-flip-meta');const restored=decodeProfile(JSON.parse(backupData(profile()))).cards[0];return meta.children.length===3&&meta.children[0].textContent.includes('Familiale')&&meta.children[1].textContent.includes('Alex Martin')&&meta.children[2].textContent.includes('Note')&&restored.cardScope==='family'&&restored.holderFirstName==='Alex'&&card.getBoundingClientRect().height<230;})()"))
                assertEquals("true",js(scenario,"(()=>{const items=[...document.querySelectorAll('.loyalty-flip-trigger')];items[1].click();return !items[0].classList.contains('is-flipped')&&items[1].classList.contains('is-flipped')&&!!items[1].querySelector('.loyalty-flip-code img')&&screen==='home';})()"))
                assertEquals("true",js(scenario,"(()=>{const item=document.querySelectorAll('.loyalty-flip-trigger')[1];item.click();return !item.classList.contains('is-flipped');})()"))
                assertEquals("true",js(scenario,"(()=>{const item=document.querySelector('.loyalty-flip-trigger');const swipe=(x1,y1,x2,y2)=>{item.dispatchEvent(new PointerEvent('pointerdown',{pointerId:1,isPrimary:true,pointerType:'touch',button:0,clientX:x1,clientY:y1,bubbles:true}));item.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,isPrimary:true,pointerType:'touch',button:0,clientX:x2,clientY:y2,bubbles:true}));item.dispatchEvent(new MouseEvent('click',{detail:1,bubbles:true}));};swipe(30,40,120,42);if(!item.classList.contains('is-flipped'))return false;swipe(120,40,30,42);if(item.classList.contains('is-flipped'))return false;swipe(40,20,42,120);return !item.classList.contains('is-flipped')&&screen==='home'&&document.querySelectorAll('.loyalty-flip-trigger').length===2;})()"))
                scenario.recreate()
                waitHome(scenario)
                assertEquals("true",js(scenario,"viewPrefs(profile(),'cards').layout==='flip'&&JSON.parse(Wallet.load()).profiles.find(p=>p.id===profile().id).viewPrefs.cards.layout==='flip'&&document.querySelectorAll('.loyalty-flip-trigger').length===2&&!document.querySelector('.is-flipped')"))
            } finally {
                js(scenario,"(()=>{state.profiles=state.profiles.filter(p=>p.name!=='Test XXL');state.active="+previous+";save();openWallet('dashboard');})()")
            }
        }
    }
    @Test fun displayPreferencesSurviveActivityRecreation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val previous=js(scenario,"JSON.stringify({theme:state.theme,active:state.active,viewPrefs:profile().viewPrefs,brandRegion:profile().brandRegion,startupView:profile().startupView})")
            try {
                assertEquals("true",js(scenario,"(()=>{const p=profile();state.theme='black';p.brandRegion='FR';p.startupView='dashboard';save();applyTheme();return setViewPrefs(p,'cards',{nearby:true,favorites:true})})()"))
                scenario.recreate()
                waitHome(scenario)
                assertEquals("true",js(scenario,"state.theme==='black'&&countryMode()==='FR'&&viewPrefs(profile(),'cards').nearby&&viewPrefs(profile(),'cards').favorites&&!viewPrefs(fresh('Test'),'cards').nearby"))
            } finally {
                js(scenario,"(()=>{const old=JSON.parse("+previous+");state.theme=old.theme;state.active=old.active;const p=profile();p.viewPrefs=old.viewPrefs;p.brandRegion=old.brandRegion;p.startupView=old.startupView;save();applyTheme();openStartup()})()")
            }
        }
    }
    @Test fun invitationContainsInstallLinkAndNoFileAttachment() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            js(scenario,"shareSettings()")
            assertEquals("true",js(scenario,"[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Inviter un proche'))"))
            scenario.onActivity { activity ->
                assertTrue(activity.isDriveFileLink("https://drive.google.com/file/d/test123/view?usp=sharing"))
                assertTrue(activity.isDriveFileLink("https://drive.google.com/open?id=test123"))
                assertFalse(activity.isDriveFileLink("https://drive.google.com/drive/folders/test123"))
                assertFalse(activity.isDriveFileLink("https://drive.google.com.example.org/file/d/test123/view"))
                assertFalse(activity.isDriveFileLink("https://drive.google.com/open?id=bad%20id"))
                assertFalse(activity.isDriveFileLink("not a link"))
                val intent = activity.invitationIntent("Profil test",true,"profil.json","https://drive.google.com/file/d/test123/view")
                assertEquals(android.content.Intent.ACTION_SEND,intent.action)
                assertEquals("text/plain",intent.type)
                val message=intent.getStringExtra(android.content.Intent.EXTRA_TEXT).orEmpty()
                assertTrue(message.contains("/releases/latest/download/Mes-Cartes-Fidelite.apk"))
                assertTrue(message.contains("lecture et modification") && message.contains("profil.json"))
                assertTrue(message.contains("https://drive.google.com/file/d/test123/view"))
                assertFalse(intent.hasExtra(android.content.Intent.EXTRA_STREAM))
                assertTrue(runCatching { activity.invitationIntent("Profil test",false,null,"https://example.com/fake") }.isFailure)
            }
        }
    }
    @Test fun proximityMatchesBrandAndKeepsUnknownCards() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{const idx=nearbyIndex([{id:'Q123',brand:'Magasin test',meters:700},{brand:'Autre',meters:120},{brand:'Autre',meters:250}]);byId.set('Q123',{id:'Q123',name:'Magasin test'});byId.set('Q999',{id:'Q999',name:'Magasin test'});return nearbyDistance({brand:'Q123',name:'Carte perso'},idx)===700&&nearbyDistance({name:'Autre'},idx)===120&&nearbyDistance({brand:'Q999',name:'Magasin test'},idx)===Infinity&&nearbyDistance({name:'Inconnu'},idx)===Infinity;})()"))
            assertEquals("true",js(scenario,"[...document.querySelectorAll('button')].some(b=>b.textContent.includes('À proximité'))"))
        }
    }
    @Test fun brandPickerAlphabetJumpsThroughWholeCatalogue() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            js(scenario,"giftMode=false;query='';picker()")
            assertEquals("true",js(scenario,"document.querySelectorAll('.brand-picker-letter').length===27&&document.querySelector('.brand-picker-count').textContent.includes(brands.length.toLocaleString('fr-FR'))&&!Array.from(document.querySelectorAll('#main button')).some(b=>b.textContent==='Afficher la suite')"))
            assertEquals("Le Z doit être disponible","true",js(scenario,"!document.querySelector('[data-letter=Z]').disabled"))
            js(scenario,"document.querySelector('[data-letter=Z]').click()")
            var reachedZ=false
            for(i in 1..30){
                if(js(scenario,"(()=>{const z=document.querySelector('[data-letter=Z]'),list=document.querySelector('.brand-picker-scroll');return list.scrollTop>0&&z.getAttribute('aria-current')==='true'&&Array.from(document.querySelectorAll('.brand-picker-letter-heading')).some(h=>h.textContent==='Z')&&document.querySelectorAll('.brand-picker-slot').length<100;})()")=="true"){reachedZ=true;break}
                Thread.sleep(100)
            }
            assertTrue("Le saut vers Z doit afficher son en-tête et conserver la virtualisation",reachedZ)
            js(scenario,"(()=>{const search=document.querySelector('.brand-picker-controls input');search.value='8 à Huit';search.dispatchEvent(new Event('input'));})()")
            var searchReady=false
            for(i in 1..50){
                if(js(scenario,"(()=>{const hits=pickerBrandMatches('8 à Huit',document.querySelector('#picker-country').value);return hits.length>0&&document.querySelector('.brand-picker-count').textContent===hits.length.toLocaleString('fr-FR')+' enseignes'&&document.querySelector('[data-letter=Z]').disabled===!hits.some(b=>pickerLetter(b.name)==='Z')&&Array.from(document.querySelectorAll('.brand-picker-slot [data-brand-id]')).some(b=>b.textContent.includes('8 à Huit'));})()")=="true"){searchReady=true;break}
                Thread.sleep(100)
            }
            assertTrue("La recherche normalisée doit afficher les enseignes correspondantes après le délai de saisie",searchReady)
            assertEquals("true",js(scenario,"(()=>{document.querySelector('.brand-picker-custom').click();return screen==='edit'&&draft.brand===''&&draft.name==='8 à Huit';})()"))
        }
    }
    @Test fun shoppingListAddsQuantitiesAndPersists() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{state.shoppingLists={};shoppingAdd('Papier toilette','DPH');shoppingAdd('papier toilette','DPH');const i=shoppingList()[0];return shoppingList().length===1&&i.qty===2&&shoppingChange(i,3.5)&&i.qty===3.5;})()"))
            js(scenario,"document.querySelector('#shopping-entry').click()")
            assertEquals("true",js(scenario,"screen==='shopping'&&document.querySelector('.shopping-item').textContent.includes('Papier toilette')"))
            js(scenario,"document.querySelector('.shopping-check').click()")
            assertEquals("true",js(scenario,"shoppingList()[0].done===true&&JSON.parse(Wallet.load()).shoppingLists[profile().id][0].qty===3.5"))
        }
    }
    @Test fun shoppingAssistantModelChoiceAndBasicVoiceRemainAvailable() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            scenario.onActivity { activity ->
                val assistant = ShoppingAssistant(activity)
                val light = assistant.initialRevision("E2B")
                assertEquals("E2B",light.variant)
                assertEquals(2588147712L,light.size)
                assertEquals(light,assistant.parseRevision(light.json()))
                assertEquals("E4B",assistant.initialRevision().variant)
            }
            val previous=js(scenario,"profile().id")
            val isolated=js(scenario,"(()=>{const p=fresh('Test Lia isolé');state.profiles.push(p);state.active=p.id;save();return p.id;})()")
            try {
            // The redesigned assistant starts with the fridge and a keyboard toggle, not the old permanent composer.
            assertEquals("Lia étape 1","true",js(scenario,"(()=>{const before=shoppingAiSessions.size;prefs();const installed=Wallet.shoppingAiConfigured(),a=document.querySelector('#profile-ai-actions'),add=document.querySelector('#profile-ai-add'),ids=['update','change','delete'];return screen==='settings'&&!!document.querySelector('#profile-ai-model')&&!!a&&!!add&&add.hidden===installed&&ids.every(id=>{const b=document.querySelector('#profile-ai-'+id);return !!b&&b.hidden===!installed&&!!b.getAttribute('aria-label')&&!b.disabled;})&&shoppingAiSessions.size===before;})()"))
            assertEquals("Lia étape 2","true",js(scenario,"(()=>{shoppingAiPage();const orb=document.querySelector('.lia-orb'),key=document.querySelector('.lia-keyboard');return !!orb&&!orb.disabled&&!!key&&!key.disabled&&!document.querySelector('#lia-composer')&&!document.querySelector('.lia-settings-page')&&shoppingAiQuickReply('bonjour').length>0;})()"))
            assertEquals("Lia étape 3","true",js(scenario,"(()=>{document.querySelector('.lia-keyboard').click();const input=document.querySelector('#lia-message-input'),send=document.querySelector('.lia-send');return shoppingAiSession().textMode&&!!input&&!!send&&!send.disabled;})()"))
            assertEquals("Lia étape 4","true",js(scenario,"(()=>{document.querySelector('#lia-message-input').value='bonjour';document.querySelector('.lia-send').click();const s=shoppingAiSession();return s.messages.length===2&&!s.pending&&s.messages[1].role==='assistant'&&!!document.querySelector('.shopping-ai-message');})()"))
            assertEquals("Lia étape 5","true",js(scenario,"(()=>{document.querySelector('.lia-keyboard').click();return !shoppingAiSession().textMode&&!document.querySelector('#lia-composer')&&!document.querySelector('.lia-orb').disabled;})()"))
            assertEquals("Lia étape 6","true",js(scenario,"(()=>{document.querySelector('#settings').click();const panel=document.querySelector('.lia-settings-page'),family=document.querySelector('#lia-memory-household');if(!shoppingAiSession().settingsOpen||!panel||!family||!document.querySelector('#shopping-model-button'))return false;if(!family.open)family.querySelector('summary').click();return family.open&&!!document.querySelector('#lia-memory-preferences')&&!!document.querySelector('#lia-memory-stock')&&!!document.querySelector('#lia-memory-history');})()"))
            assertEquals("Lia étape 7","true",js(scenario,"(()=>{window.goBack();return screen==='shopping-ai'&&!shoppingAiSession().settingsOpen&&!document.querySelector('.lia-settings-page');})()"))
            } finally {
                js(scenario,"(()=>{const id="+isolated+";shoppingAiSessions.delete(id);state.profiles=state.profiles.filter(p=>p.id!==id);state.active="+previous+";save();openWallet('dashboard');})()")
            }
        }
    }
    @Test fun liaMascotCoversAllElevenPhasesAndSuccessfulCompletion() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{shoppingAiPage();const s=shoppingAiSession(),dock=document.querySelector('#lia-voice-dock'),cfg=shoppingAiPrefs(),mute=cfg.micMuted,before={...s};try{const phases=[['idle',{},'.lia-idle-symbol'],['starting',{voicePhase:'starting'},'.lia-start-symbol'],['listening',{voicePhase:'listening'},'.lia-listen-symbol'],['transcribing',{voicePhase:'transcribing'},'.lia-transcript-symbol'],['thinking',{pending:true},'.lia-thought'],['speaking',{speechActive:true},'.lia-speaking-symbol'],['text',{textMode:true},'.lia-text-symbol'],['settings',{settingsOpen:true},'.lia-settings-symbol'],['muted',{},'.lia-muted-symbol'],['error',{failedRequest:'test'},'.lia-error-symbol'],['micerror',{voiceStatus:'Micro indisponible'},'.lia-micerror-symbol'],['success',{lastTiming:{durationMs:5},messages:[{role:'assistant',text:'Fini'}]},'.lia-success-symbol']];for(const [phase,patch,selector] of phases){Object.assign(s,{pending:false,speechActive:false,failedRequest:'',voicePhase:'idle',voiceStatus:'',textMode:false,settingsOpen:false,lastTiming:null,messages:[]},patch);cfg.micMuted=phase==='muted';shoppingAiVoiceView(s);if(dock.dataset.expression!==phase||selector&&getComputedStyle(dock.querySelector(selector)).display==='none')return false;}return true;}finally{Object.assign(s,before);cfg.micMuted=mute;shoppingAiVoiceView(s);}})()"))
        }
    }
    @Test fun liaMascotReflectsVoicePhasesWithoutReload() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{shoppingAiPage();const s=shoppingAiSession(),dock=document.querySelector('#lia-voice-dock'),mascot=dock.querySelector('svg.lia-mascot'),before={...s},cfg=shoppingAiPrefs(),mute=cfg.micMuted;try{cfg.micMuted=false;s.pending=false;s.speechActive=false;s.failedRequest='';s.voicePhase='listening';shoppingAiVoiceView(s);if(dock.dataset.phase!=='listening'||!mascot)return false;s.pending=true;shoppingAiVoiceView(s);if(dock.dataset.phase!=='thinking'||getComputedStyle(mascot.querySelector('.lia-thought')).display==='none')return false;s.pending=false;s.speechActive=true;shoppingAiVoiceView(s);if(dock.dataset.phase!=='speaking'||getComputedStyle(mascot.querySelector('.lia-talk')).display==='none')return false;s.speechActive=false;s.voicePhase='idle';s.failedRequest='test';shoppingAiVoiceView(s);return dock.dataset.phase==='error'&&getComputedStyle(mascot.querySelector('.lia-sad')).display!=='none'&&dock.querySelector('svg.lia-mascot')===mascot;}finally{Object.assign(s,before);cfg.micMuted=mute;shoppingAiVoiceView(s);}})()"))
        }
    }
    @Test fun shoppingDisplayModesPersistAndLinearOptionsAreUsable() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val original=js(scenario,"profile().id")
            try {
                assertEquals("true",js(scenario,"(()=>{const p=fresh('Test affichage courses');state.profiles.push(p);state.active=p.id;save();shoppingAdd('Courgettes','Fruits et légumes');shoppingPage();document.querySelector('[data-shopping-layout=compact]').click();if(document.querySelector('.shopping-list').dataset.layout!=='compact')return false;document.querySelector('[data-shopping-layout=linear]').click();shoppingPage();if(document.querySelector('.shopping-list').dataset.layout!=='linear'||document.querySelector('.shopping-item .product-visual'))return false;document.querySelector('.shopping-linear-amount').click();if(!document.querySelector('#shopping-edit-dialog[open] .shopping-quantity'))return false;window.goBack();return viewPrefs(p,'shopping').layout==='linear'&&!document.querySelector('#shopping-edit-dialog[open]');})()"))
                assertEquals("true",js(scenario,"(()=>{document.querySelector('.shopping-check').click();return shoppingList()[0].done&&document.querySelector('.shopping-check').getAttribute('aria-pressed')==='true';})()"))
            } finally {
                js(scenario,"(()=>{const original="+original+";const id=profile().id;if(id!==original){state.profiles=state.profiles.filter(p=>p.id!==id);state.active=original;save();}home();})()")
            }
        }
    }
    @Test fun liaNewConversationButtonOpensComposerAndArchivesPreviousChat() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val original=js(scenario,"profile().id")
            try {
                assertEquals("true",js(scenario,"(()=>{const p=fresh('Test nouvelle conversation');state.profiles.push(p);state.active=p.id;save();shoppingAiPage();const s=shoppingAiSession();s.messages=[{role:'user',text:'Ancienne conversation'}];liaSaveHistory(p,s);shoppingAiPrefs(p).micMuted=true;shoppingAiPage();const b=document.querySelector('#lia-new-conversation');if(!b||b.closest('details')||!b.closest('#lia-pinned-actions'))return false;b.click();const n=shoppingAiSession();return n!==s&&n.textMode&&!n.voiceMode&&!n.settingsOpen&&n.messages.length===0&&!!document.querySelector('#lia-message-input')&&liaHistoryStore(p.id).archives.length===1&&liaHistoryStore(p.id).archives[0].messages[0].text==='Ancienne conversation';})()"))
            } finally {
                js(scenario,"(()=>{const original="+original+";const id=profile().id;if(id!==original){state.profiles=state.profiles.filter(p=>p.id!==id);state.active=original;save();}home();})()")
            }
        }
    }
    @Test fun liaConversationDeletionAndArchivesAreProfileScoped() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            val original=js(scenario,"profile().id")
            try {
                assertEquals("true",js(scenario,"(()=>{const p=fresh('Test historique Lia');state.profiles.push(p);state.active=p.id;save();shoppingAiPage();const s=shoppingAiSession();s.messages=[{role:'user',text:'Première conversation'}];liaSaveHistory(p,s);return !!document.querySelector('#lia-delete-conversation')&&!!document.querySelector('#lia-clear-history')&&liaChangeConversation(p,s,'new')&&liaHistoryStore(p.id).archives.length===1&&shoppingAiSession().messages.length===0;})()"))
                assertEquals("true",js(scenario,"(()=>{const p=profile(),s=shoppingAiSession();s.messages=[{role:'user',text:'Deuxième conversation'}];liaSaveHistory(p,s);shoppingAiPage();document.querySelector('#lia-delete-conversation').click();if(!document.querySelector('#lia-delete-dialog[open]'))return false;document.querySelector('#lia-delete-cancel').click();return shoppingAiSession().messages.length===1&&liaHistoryStore(p.id).archives.length===1;})()"))
                assertEquals("true",js(scenario,"(()=>{const p=profile();document.querySelector('#lia-delete-conversation').click();document.querySelector('#lia-delete-confirm').click();return shoppingAiSession().messages.length===0&&liaHistoryStore(p.id).current.length===0&&liaHistoryStore(p.id).archives.length===1&&!document.querySelector('#lia-delete-dialog[open]')&&document.querySelector('#lia-pinned-actions').parentElement===document.body;})()"))
                assertEquals("true",js(scenario,"(()=>{const p=profile(),s=shoppingAiSession(),id=liaHistoryStore(p.id).archives[0].id;if(!liaChangeConversation(p,s,'restore',id)||shoppingAiSession().messages[0].text!=='Première conversation')return false;document.querySelector('#lia-clear-history').click();if(!document.querySelector('#lia-delete-dialog[open]'))return false;document.querySelector('#lia-delete-confirm').click();return shoppingAiSession().messages.length===0&&liaHistoryStore(p.id).current.length===0&&liaHistoryStore(p.id).archives.length===0&&!document.querySelector('.shopping-ai-message');})()"))
            } finally {
                js(scenario,"(()=>{const original="+original+";const id=profile().id;if(id!==original){state.profiles=state.profiles.filter(p=>p.id!==id);state.active=original;save();}home();})()")
            }
        }
    }
    @Test fun liaRequestSurvivesNavigationAndDeliversResultToOriginalSession() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            // Simulate asynchronous engine events independently of model installation.
            assertEquals("true",js(scenario,"(()=>{shoppingAiPage();const p=profile(),s=shoppingAiSession(p);s.messages=[{role:'user',text:'Une recette'}];s.pending=true;shoppingAiRequest={id:'nav-test',profile:p.id,intent:'recipe'};shoppingPage();openWallet('cards');prefs();return screen==='settings'&&s.pending&&shoppingAiRequest.id==='nav-test'&&document.querySelector('#lia-activity-status')?.dataset.kind==='pending';})()"))
            assertEquals("true",js(scenario,"(()=>{const s=shoppingAiSession();shoppingAiEvent('shopping-ai-progress','nav-test',JSON.stringify({answer:'Une recette simple'}));return screen==='settings'&&s.pending&&s.partial==='Une recette simple';})()"))
            assertEquals("true",js(scenario,"(()=>{const s=shoppingAiSession();shoppingAiEvent('shopping-ai-result','nav-test',JSON.stringify({answer:'Une recette simple',items:[]}));return screen==='settings'&&!s.pending&&shoppingAiRequest===null&&s.unread&&document.querySelector('#lia-activity-status')?.dataset.kind==='available';})()"))
            assertEquals("true",js(scenario,"(()=>{document.querySelector('#lia-activity-status').click();const s=shoppingAiSession();return screen==='shopping-ai'&&!s.unread&&s.showTranscript&&s.messages.length===2&&s.messages[1].text==='Une recette simple'&&!document.querySelector('#lia-activity-status');})()"))
        }
    }
    @Test fun liaMemoryPreferenceAndPlaybackSurviveNavigation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("Lia memory persists without a misleading hard deadline","true",js(scenario,"(()=>{shoppingAiPage();const s=shoppingAiSession(),cfg=shoppingAiPrefs(),previous=cfg.days;s.settingsOpen=true;shoppingAiPage();const family=document.querySelector('#lia-memory-household'),days=[...(family?.querySelectorAll('input')||[])].find(e=>e.max==='14');if(!days||document.querySelector('#lia-response-limit'))return false;const next=previous===5?6:5;try{days.value=String(next);days.dispatchEvent(new Event('change'));return shoppingAiPrefs().days===next&&JSON.parse(Wallet.load()).shoppingAi[profile().id].days===next;}finally{days.value=String(previous);days.dispatchEvent(new Event('change'));}})()"))
            assertEquals("Lia keeps active speech across tabs","true",js(scenario,"(()=>{const s=shoppingAiSession();s.settingsOpen=false;s.voiceMode=true;s.showTranscript=true;s.speechText='Bonjour tout le monde';s.speechShown='';s.speechActive=true;s.voicePhase='speaking';shoppingSpeechSession=s;shoppingAiPage();openWallet('cards');openWallet('gifts');shoppingPage();return screen==='shopping'&&s.speechActive&&shoppingSpeechSession===s&&s.voicePhase==='speaking';})()"))
            assertEquals("Lia preserves speech progress and completion","true",js(scenario,"(()=>{const s=shoppingAiSession();shoppingAiEvent('shopping-ai-voice-range','7');if(s.speechShown!=='Bonjour'||screen!=='shopping')return false;shoppingAiPage();if(!s.speechActive||s.voiceTimer)return false;openWallet('cards');shoppingAiEvent('shopping-ai-voice-done');const ok=!s.speechActive&&s.speechShown==='Bonjour tout le monde'&&s.voicePhase==='idle'&&shoppingSpeechSession===null&&screen==='home';s.voiceMode=false;return ok;})()"))
        }
    }

    @Test fun liaResponseTimingSurvivesNavigation() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{shoppingAiPage();const p=profile(),s=shoppingAiSession(p);s.messages=[{role:'user',text:'Une recette'}];s.pending=true;shoppingAiRequest={id:'timed-test',profile:p.id,intent:'recipe',startedAt:performance.now()-2300,firstTextMs:null};shoppingAiPage();return document.querySelector('#lia-request-timer').textContent.includes('Temps écoulé');})()"))
            assertEquals("true",js(scenario,"(()=>{shoppingPage();shoppingAiEvent('shopping-ai-progress','timed-test',JSON.stringify({answer:'Une recette'}));return shoppingAiRequest.firstTextMs>=2300;})()"))
            assertEquals("true",js(scenario,"(()=>{shoppingAiEvent('shopping-ai-result','timed-test',JSON.stringify({answer:'Une recette simple',items:[]}));const s=shoppingAiSession();const m=s.messages.at(-1);shoppingAiPage();return m.durationMs>=m.firstTextMs&&m.firstTextMs>=2300&&document.querySelector('.shopping-ai-message .lia-timing')?.textContent.includes('Réponse en')&&!document.querySelector('#lia-request-timer');})()"))
            assertEquals("true",js(scenario,"(()=>{shoppingAiSend('bonjour');const m=shoppingAiSession().messages.at(-1);return Number.isFinite(m.durationMs)&&m.durationMs>=0&&liaDuration(650)==='650 ms';})()"))
        }
    }
    @Test fun liaSemanticIntentHandlesNewPhrasingAndRefusesUnknownConstraints() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{const cfg={people:4,days:7,preferences:'',allergies:'',budget:''};const cases=[['Prépare les courses pour deux adultes et deux enfants',4,7],['On est quatre à la maison de quoi a-t-on besoin',4,7],['Cc fais-moi les courses pour toute la famille',4,7],['Prépare les provisions pour 3 personnes pendant 5 jours',3,5],['Pour 2 adultes et 3 enfants prépare une liste de courses avec entretien',5,7]];return cases.every(([q,p,d])=>{const plan=liaSemanticPlan(q,cfg);return plan?.people===p&&plan.days===d;})&&liaSemanticPlan(cases[4][0],cfg)?.wholeHome===true;})()"))
            assertEquals("true",js(scenario,"(()=>{const cfg={people:4,days:7};return ['liste de courses sans lait','prépare les courses bio','prépare les courses avec du chocolat','liste de courses pour deux personnes avec un budget','supprime ma liste de courses','donne moi une recette','on est quatre à la maison','prépare les courses pour 40 personnes','prépare les courses pour 3 personnes et 4 personnes'].every(q=>liaSemanticPlan(q,cfg)===null)&&liaSemanticPlan('prépare les courses pour quatre personnes',{...cfg,allergies:'noix'})===null;})()"))
        }
    }
    @Test fun liaFamilyShoppingWithHouseholdProductsRecognizesShortGreeting() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{const cfg={people:4,days:7,preferences:'',allergies:'aucune',budget:''},q='Cc une liste de courses 2 adultes et 2 enfants et pour l’entretien de la maison',plan=liaFamilyPlan(q,cfg);if(!plan||plan.people!==4||plan.days!==7||!plan.wholeHome)return false;const rows=liaGroceryProposal(plan,[],plan.wholeHome,true);return rows.some(x=>x.category==='Entretien')&&rows.some(x=>x.category==='Hygiène')&&rows.some(x=>x.name==='Carottes')&&liaFamilyPlan(q+' sans lait',cfg)===null&&liaFamilyPlan(q,{...cfg,allergies:'arachides'})===null&&liaFamilyPlan('liste de courses pour 2 adultes et 2 enfants pour une semaine avec des produits d’entretien',cfg)?.days===7;})()"))
        }
    }
    @Test fun liaSpokenGroceryRequestAndFollowupsUseLocalFastPath() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{const cfg={people:4,days:7,preferences:'',allergies:'aucune',budget:''},first='coucou je veux une liste de courses pour deux enfants et deux adultes s’il te plaît pour une semaine',s={messages:[{role:'user',text:first}]};const plan=liaFamilyPlan(first,cfg);return plan?.people===4&&plan.days===7&&liaShoppingFollowup('donne-moi une liste s’il te plaît',cfg,s)?.people===4&&liaShoppingFollowup('pour deux enfants et deux adultes',cfg,s)?.days===7&&liaShoppingFollowup('je trouve pas la liste',cfg,s)?.people===4&&liaShoppingFollowup('pour deux adultes et deux enfants',{...cfg,allergies:'noix'},s)===null&&liaFamilyPlan(first+' sans lait',cfg)===null;})()"))
            assertEquals("true",js(scenario,"(()=>{const cfg={people:4,days:7,preferences:''};return liaShoppingFollowup('donne-moi une liste',cfg,{messages:[{role:'user',text:'une liste de courses sans lait'}]})===null&&liaShoppingFollowup('je trouve pas la liste',cfg,{messages:[{role:'user',text:'une liste de courses'},{role:'user',text:'sans noix'}]})===null&&liaShoppingFollowup('donne-moi une liste',cfg,{messages:[{role:'user',text:'une liste de courses'},{role:'user',text:'une recette de soupe'}]})===null;})()"))
        }
    }
    @Test fun liaSwitchesFromRecipeToGroceryListWithoutModel() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{shoppingAiPage();const p=profile(),s=shoppingAiSession(p),cfg=shoppingAiPrefs(p);const before={...cfg};try{cfg.preferences='';cfg.stock='œufs et fromage';s.messages=[{role:'assistant',text:'Que veux-tu cuisiner avec tes œufs ?'}];s.inventoryAwait='append';shoppingAiSend('je veux juste une liste de courses pour remplir le frigo');return s.intent==='shopping'&&!s.inventoryAwait&&!s.pending&&shoppingAiRequest===null&&s.proposal.length>5&&s.messages.at(-1).text.includes('liste de base')&&cfg.stock==='œufs et fromage'&&s.proposal.every(x=>x.qty>0);}finally{Object.assign(cfg,before);}})()"))
            assertEquals("true",js(scenario,"(()=>{const s=shoppingAiSession();shoppingAiSend('tu m’écoutes pas');return !s.pending&&s.messages.at(-1).text.includes('Désolée');})()"))
            assertEquals("true",js(scenario,"liaIntent('une liste de courses sans recettes')==='shopping'&&liaIntent('donne moi une recette')==='recipe'&&!liaSimpleGroceries('liste de courses sans lait',{preferences:''})&&!liaSimpleGroceries('liste de courses',{preferences:'allergie aux noix'})"))
        }
    }
    @Test fun liaFamilyShoppingAndSpeechTranscriptRegression() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{shoppingAiPage();const s=shoppingAiSession(),cfg=shoppingAiPrefs();cfg.preferences='';cfg.stock='';cfg.days=7;s.messages=[];shoppingAiSend('coucou peux-tu me préparer une liste de courses pour deux adultes et deux enfants s’il te plaît');return !s.pending&&shoppingAiRequest===null&&s.proposal.length>=20&&s.proposal.some(x=>x.name==='Pâtes')&&s.messages.at(-1).text.includes('4 personnes sur 7 jours');})()"))
            assertEquals("true",js(scenario,"(()=>{const s=shoppingAiSession(),cfg=shoppingAiPrefs();cfg.stock='Lait';shoppingAiSend('ne t’inquiète ne t’inquiète pas si j’ai des allergies ou quoi que ce soit d’autre et considère qu’il y a pas de stock fais-moi juste une liste de courses');return !s.pending&&shoppingAiRequest===null&&s.proposal.some(x=>x.name==='Lait')&&cfg.stock==='Lait';})()"))
            assertEquals("true",js(scenario,"liaFamilyPlan('liste de courses pour deux adultes et deux enfants sans lait',{preferences:''})===null&&liaFamilyPlan('liste de courses pour deux adultes et deux enfants',{preferences:'allergie aux noix'})===null"))
            assertEquals("true",js(scenario,"(()=>{const s=shoppingAiSession();s.voiceMode=true;s.showTranscript=true;s.speechText='Bonjour tout le monde';s.speechShown='';s.speechActive=true;s.messages=[{role:'assistant',text:s.speechText}];shoppingAiPage();const first=document.getElementById('lia-spoken-transcript');if(!first||first.textContent.includes('Bonjour'))return false;shoppingAiEvent('shopping-ai-voice-range','7');const partial=first.textContent==='Bonjour';shoppingAiEvent('shopping-ai-voice-done');s.voiceMode=false;clearTimeout(s.voiceTimer);return partial&&!s.speechActive&&s.speechShown==='Bonjour tout le monde';})()"))
        }
    }
    @Test fun shoppingAssistantAnswersSimpleGreetingWithoutLoadingModel() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{shoppingAiPage();const s=shoppingAiSession();s.messages=[];shoppingAiSend('coucou tu vas bien');return s.messages.length===2&&s.messages[1].role==='assistant'&&s.messages[1].text.includes('merci')&&!s.pending&&shoppingAiRequest===null&&shoppingAiQuickReply('coucou ajoute du lait')===''})()"))
        }
    }
    @Test fun shoppingAssistantReviewsAndMergesProductsWithoutApiKey() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{state.shoppingLists={};shoppingAdd('Lait','Frais');shoppingList()[0].unit='L';shoppingAiPage();const s=shoppingAiSession();s.proposal=shoppingAiNormalize([{name:'Lait',qty:2,unit:'L'},{name:'Pain',qty:1,unit:''},{name:'Invalide',qty:-3}]);shoppingAiPage();return screen==='shopping-ai'&&s.proposal.length===2&&shoppingList().length===1&&shoppingList()[0].qty===1;})()"))
            assertEquals("true",js(scenario,"(()=>{const s=shoppingAiSession();s.proposal[1].selected=false;const ok=shoppingAiApply(profile(),s.proposal);return ok&&shoppingList().length===1&&shoppingList()[0].qty===3&&shoppingList()[0].unit==='L';})()"))
            assertEquals("true",js(scenario,"(()=>{const before=shoppingSignature(shoppingList());const ok=shoppingAiApply(profile(),shoppingAiNormalize([{name:'Lait',qty:2,unit:'kg'}]));return !ok&&shoppingSignature(shoppingList())===before;})()"))
            js(scenario,"window.goBack()")
            assertEquals("true",js(scenario,"screen==='shopping'"))
        }
    }
    @Test fun shoppingHistoryRestoresQuantitiesWithoutOverwritingCurrentList() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true",js(scenario,"(()=>{state.shoppingLists={};state.shoppingHistory={};shoppingAdd('Lait','Frais');shoppingChange(shoppingList()[0],3);shoppingList()[0].unit='L';shoppingList()[0].done=true;finishShopping();const previous=shoppingHistory()[0];shoppingAdd('Pain','Boulangerie');restoreShopping(previous);return shoppingHistory().length===2&&shoppingHistory()[0].items[0].name==='Pain'&&shoppingList()[0].name==='Lait'&&shoppingList()[0].qty===3&&shoppingList()[0].unit==='L'&&!shoppingList()[0].done&&previous.items[0].done;})()"))
            js(scenario,"shoppingHistoryPage()")
            assertEquals("true",js(scenario,"screen==='shopping-history'&&document.querySelectorAll('.shopping-history-card').length===2&&JSON.parse(Wallet.load()).shoppingHistory[profile().id].length===2"))
            assertEquals("true",js(scenario,"JSON.parse(fullExport()).profiles.some(p=>p.shoppingHistory?.length===2)"))
        }
    }
    @Test fun vouchersRoundTripWithPercentageDatesAndUsage() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            js(scenario,"document.querySelector('#gift-tab').click();edit({kind:'voucher',brand:'',name:'Bon 30%',value:'',format:'CODE_128',note:'',fav:false,unit:'percent',amount:3000,validFrom:'2029-01-01',expiry:'2030-12-31',used:false});document.querySelector('.primary').click()")
            assertEquals("true",js(scenario,"profile().cards.some(c=>c.kind==='voucher'&&c.unit==='percent'&&c.amount===3000&&c.validFrom==='2029-01-01'&&c.expiry==='2030-12-31')"))
            assertEquals("true",js(scenario,"screen==='brand-review'"))
            js(scenario,"[...document.querySelectorAll('button')].find(b=>b.textContent==='Conserver comme carte personnalisée').click()")
            assertEquals("true",js(scenario,"screen==='card'&&profile().cards.some(c=>c.kind==='voucher'&&c.brandCustom===true)"))
            js(scenario,"[...document.querySelectorAll('button')].find(b=>b.textContent==='Marquer utilisé').click()")
            assertEquals("true",js(scenario,"decodeProfile(JSON.parse(backupData(profile()))).cards.some(c=>c.kind==='voucher'&&c.used===true)"))
            js(scenario,"home();shareSettings()")
            assertEquals("true",js(scenario,"[...document.querySelectorAll('option')].some(o=>o.textContent==='Lecture et modification')"))
        }
    }
    @Test fun giftCardsAndFullBackupRoundTrip() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            // Isolate this round trip from unresolved brands and preferences left by other tests.
            val previous=js(scenario,"JSON.stringify({profiles:state.profiles,active:state.active})")
            try {
                assertEquals("Préparer un profil isolé","true",js(scenario,"(()=>{const p=fresh('Test restauration cadeau');p.startupView='gifts';p.cards=[{id:uid(),name:'Fidelite temoin',brand:'',brandCustom:true,value:'12345',format:'CODE_128',note:'',fav:false}];state.profiles=[p];state.active=p.id;save();openWallet('gifts');return homeView==='gifts';})()"))
                js(scenario,"edit({kind:'gift',brand:'',brandCustom:true,name:'Cadeau test',value:'',format:'CODE_128',note:'',fav:false,initialCents:5000,balanceCents:3000,expiry:'2030-12-31'});document.querySelector('.primary').click()")
                assertEquals("Montant initial, solde et échéance enregistrés","true",js(scenario,"profile().cards.some(c=>c.kind==='gift'&&c.initialCents===5000&&c.balanceCents===3000&&c.expiry==='2030-12-31')"))
                scenario.recreate()
                waitHome(scenario)
                assertEquals("La carte cadeau doit rester visible après redémarrage","true",js(scenario,"(()=>{document.querySelector('#gift-tab').click();return homeView==='gifts'&&[...document.querySelectorAll('.loyalty-list .loyalty-item,.loyalty-list .loyalty-flip-trigger')].some(r=>r.textContent.includes('Cadeau test'));})()"))
                js(scenario,"window.walletEvent('imported',fullExport())")
                assertEquals("Les données du cadeau doivent survivre à la restauration","true",js(scenario,"profile().cards.some(c=>c.kind==='gift'&&c.initialCents===5000&&c.balanceCents===3000&&c.expiry==='2030-12-31')"))
                assertEquals("La restauration du profil personnalisé doit ouvrir le portefeuille","true",js(scenario,"screen==='home'&&!!document.querySelector('#loyalty-tab')"))
                assertEquals("Navigation vers Cartes","true",js(scenario,"(()=>{document.querySelector('#loyalty-tab').click();return screen==='home'&&homeView==='cards'&&!!document.querySelector('.loyalty-list');})()"))
                assertEquals("La carte de fidélité témoin doit rester visible","true",js(scenario,"[...document.querySelectorAll('.loyalty-list .loyalty-item,.loyalty-list .loyalty-flip-trigger')].some(r=>r.textContent.includes('Fidelite temoin'))"))
                assertEquals("Le cadeau ne doit pas apparaître parmi les cartes de fidélité","true",js(scenario,"![...document.querySelectorAll('.loyalty-list .loyalty-item,.loyalty-list .loyalty-flip-trigger')].some(r=>r.textContent.includes('Cadeau test'))"))
                assertEquals("Le cadeau doit rester visible dans Bons après restauration","true",js(scenario,"(()=>{document.querySelector('#gift-tab').click();return homeView==='gifts'&&[...document.querySelectorAll('.loyalty-list .loyalty-item,.loyalty-list .loyalty-flip-trigger')].some(r=>r.textContent.includes('Cadeau test'))&&![...document.querySelectorAll('.loyalty-list .loyalty-item,.loyalty-list .loyalty-flip-trigger')].some(r=>r.textContent.includes('Fidelite temoin'));})()"))
            } finally {
                js(scenario,"(()=>{const old=JSON.parse("+previous+");state.profiles=old.profiles;state.active=old.active;save();openWallet('dashboard');})()")
            }
        }
    }
    @Test fun offlineCardPersistsAndCodesDecode() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("Le catalogue nettoyé doit contenir uniquement des fiches complètes","true",js(scenario,"brands.length>=300&&brands.every(b=>!!b.logo&&!!b.website)"))
            js(scenario,"document.querySelector('.fab').click()")
            assertEquals("Le catalogue complet doit rester accessible avec un nombre borné de lignes rendues","true",js(scenario,"screen==='picker'&&document.querySelector('.brand-picker-count').textContent.includes(brands.length.toLocaleString('fr-FR'))&&document.querySelectorAll('.brand-picker-slot [data-brand-id]').length>0&&document.querySelectorAll('.brand-picker-slot').length<100"))
            js(scenario,"document.querySelector('.brand-picker-custom').click();const fields=document.querySelectorAll('#main input');fields[0].value='Carte test';fields[1].value='0012345';document.querySelector('#main textarea').value='Famille';document.querySelector('.primary').click()")
            assertEquals("true",js(scenario,"screen==='brand-review'"))
            js(scenario,"[...document.querySelectorAll('button')].find(b=>b.textContent==='Conserver comme carte personnalisée').click()")
            assertEquals("\"Famille\"",js(scenario,"document.querySelector('.note').textContent"))
            assertEquals("true",js(scenario,"profile().cards.find(c=>c.name==='Carte test').brandCustom===true"))
            scenario.recreate()
            waitHome(scenario)
            assertEquals("\"0012345\"",js(scenario,"profile().cards.find(c=>c.name==='Carte test').value"))
            scenario.onActivity { a ->
                for (format in listOf("CODE_128","QR_CODE","EAN_13")) {
                    val number = if (format == "EAN_13") "4006381333931" else "0012345"
                    val bytes = Base64.decode(a.Bridge().barcode(number, format).substringAfter(','),Base64.DEFAULT)
                    val bitmap = BitmapFactory.decodeByteArray(bytes,0,bytes.size)
                    val pixels = IntArray(bitmap.width*bitmap.height)
                    bitmap.getPixels(pixels,0,bitmap.width,0,0,bitmap.width,bitmap.height)
                    val source = RGBLuminanceSource(bitmap.width,bitmap.height,pixels)
                    assertEquals(number,MultiFormatReader().decode(BinaryBitmap(HybridBinarizer(source))).text)
                    bitmap.recycle()
                }
            }
        }
    }
}
