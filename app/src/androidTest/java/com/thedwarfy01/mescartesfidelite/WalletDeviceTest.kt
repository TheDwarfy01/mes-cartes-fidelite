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
            if (js(scenario,"document.querySelector('.fab') !== null") == "true") return
            if (js(scenario,"screen === 'setup'") == "true")
                js(scenario,"document.querySelector('#main input').value='Profil test';Array.from(document.querySelectorAll('#main button')).find(b=>b.textContent.startsWith('Continuer sans')).click()")
            Thread.sleep(200)
        }
        error("Portefeuille non chargé")
    }
    @Test fun homeShowsLiveStatusIndicators() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true", js(scenario, "!!document.querySelector('#drive-status') && !!document.querySelector('#version-status')"))
            js(scenario, "window.walletEvent('release-check',JSON.stringify({kind:'available',text:'Version · Mise à jour disponible'}))")
            assertEquals("true", js(scenario, "document.querySelector('#version-status').textContent.includes('Mise à jour disponible')"))
        }
    }
    @Test fun setupAllowsOfflineProfileAndPersists() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            js(scenario,"state.setupDone=false;save();setup()")
            assertEquals("true", js(scenario,"screen==='setup' && document.querySelector('#main .primary').textContent.includes('Google Drive')"))
            js(scenario,"document.querySelector('#main input').value='Mon test';Array.from(document.querySelectorAll('#main button')).find(b=>b.textContent.startsWith('Continuer sans')).click()")
            scenario.recreate()
            waitHome(scenario)
            assertEquals("true", js(scenario,"state.setupDone && profile().name==='Mon test'"))
        }
    }
    @Test fun blackThemePersistsAndAddButtonStaysInsideViewport() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertEquals("true", js(scenario, "(()=>{const r=document.querySelector('.fab').getBoundingClientRect();return r.bottom <= innerHeight-20 && r.top>=0 && r.right<=innerWidth-16})()"))
            js(scenario, "prefs();const t=document.querySelector('select option[value=dark]').parentElement;t.value='dark';t.onchange();")
            assertEquals("\"rgb(0, 0, 0)\"", js(scenario, "getComputedStyle(document.body).backgroundColor"))
            scenario.recreate()
            waitHome(scenario)
            assertEquals("\"dark\"", js(scenario, "document.documentElement.dataset.theme"))
            assertEquals("\"rgb(0, 0, 0)\"", js(scenario, "getComputedStyle(document.body).backgroundColor"))
            js(scenario, "state.theme='system';applyTheme();save()")
        }
    }
    @Test fun offlineCardPersistsAndCodesDecode() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitHome(scenario)
            assertTrue(js(scenario,"brands.length").toInt() >= 10000)
            js(scenario,"document.querySelector('.fab').click()")
            assertTrue(js(scenario,"document.querySelectorAll('.row').length").toInt() > 20)
            js(scenario,"edit({brand:'',name:'Carte test',value:'0012345',format:'CODE_128',note:'Famille',fav:false});document.querySelector('.primary').click()")
            assertEquals("\"Famille\"",js(scenario,"document.querySelector('.note').textContent"))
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
