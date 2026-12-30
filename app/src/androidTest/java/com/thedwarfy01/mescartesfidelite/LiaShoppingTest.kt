package com.thedwarfy01.mescartesfidelite

import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class LiaShoppingTest {
    @Test fun streamRequiresCompletionAndIgnoresThoughts() {
        val chunks = listOf("""{"answer":"Bon""", """jour","items":[]}""")
        fun stream(stop: String) = chunks.mapIndexed { i, part ->
            val text = JSONObject.quote(part)
            val end = if (i == 1) ""","finishReason":"$stop"""" else ""
            """data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"hidden"},{"text":$text}]}$end}]}"""
        }.joinToString("\r\n\r\n")
        val seen = mutableListOf<String>()
        val result = GeminiFree.readStream(stream("STOP").reader()) { seen.add(it) }
        assertEquals("Bonjour",JSONObject(result).getString("answer"))
        assertEquals(chunks.first(),seen.first())
        assertTrue(runCatching { GeminiFree.readStream(stream("MAX_TOKENS").reader()) {} }.isFailure)
        assertTrue(runCatching { GeminiFree.readStream(stream("STOP").substringBefore("\r").reader()) {} }.isFailure)
    }

    private fun web(v: View): WebView? {
        if (v is WebView) return v
        if (v is ViewGroup) for (i in 0 until v.childCount) web(v.getChildAt(i))?.let { return it }
        return null
    }

    @Test fun compactListAndFastQueries() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            fun js(expression: String): String {
                val latch = CountDownLatch(1)
                var result = ""
                scenario.onActivity { activity ->
                    web(activity.window.decorView)!!.evaluateJavascript(expression) {
                        result = it.orEmpty()
                        latch.countDown()
                    }
                }
                check(latch.await(10,TimeUnit.SECONDS))
                return result
            }
            val until = System.currentTimeMillis()+30000
            while (System.currentTimeMillis()<until && js("typeof shoppingPage==='function' && document.querySelector('#main')?.childElementCount>0")!="true") Thread.sleep(100)
            val result = js("""
                (()=>{
                    const test=fresh("Test");
                    state={profiles:[test],active:test.id,shoppingLists:{[test.id]:shoppingSeed.slice(0,20).map(x=>({...x,qty:1,unit:"",done:false,id:uid()}))}};
                    const session=shoppingAiSession();
                    const rows=liaDirectItems("Ajoute deux litres de lait et 6 œufs",{},session);
                    if(rows?.length!==2||rows[0].unit!=="L"||rows[1].qty!==6)return "local";
                    if(liaDirectItems("Ajoute du lait",{allergies:"lait"},session))return "allergy";
                    shoppingPage();
                    const counts=[];
                    for (const [width,height] of [[320,568],[360,740],[390,844],[412,915]]) {
                        document.body.style.width=width+"px";
                        document.body.style.height=height+"px";
                        const rect=main.getBoundingClientRect();
                        const visible=[...main.querySelectorAll(".shopping-item")].filter(x=>x.getBoundingClientRect().bottom<=rect.bottom).length;
                        if(visible<5||main.scrollWidth>main.clientWidth+1)return "layout "+width+" "+visible;
                        counts.push(visible);
                    }
                    document.body.style.width="";document.body.style.height="";
                    if(frenchLabel("Ice-tea light")!=="Thé glacé allégé"||shoppingKey("Cookies")!==shoppingKey("Biscuits à l’américaine"))return "translation";
                    main.querySelector(".shopping-linear-amount").click();
                    const dialog=document.querySelector("#shopping-edit-dialog");
                    if(!dialog?.open||!dialog.querySelector("select"))return "quantity";
                    dialog.close();
                    shoppingPicker();
                    const input=main.querySelector('input[type="search"]');
                    input.value="oeufs";input.oninput();
                    return Math.min(...counts);
                })()
            """.trimIndent())
            assertTrue("Visible shopping items: $result",(result.toIntOrNull()?:0)>=5)
            android.util.Log.i("LiaShoppingTest","Fully visible shopping items: $result")
            val deadline = System.currentTimeMillis()+15000
            val check = """document.querySelector('.shopping-picker-row b')?.textContent==='Œufs' && document.querySelectorAll('.shopping-picker-row').length<=24"""
            while (System.currentTimeMillis()<deadline && js(check)!="true") Thread.sleep(100)
            assertEquals("true", js(check))
        }
    }
}
