package com.thedwarfy01.mescartesfidelite

import org.json.JSONArray
import org.json.JSONObject

/** Reconcile stable card IDs, never the entire profile by its file modification time. */
internal object SharedCardMerge {
    class Conflict : IllegalStateException("Card conflict without a reliable modification order")

    private fun cards(p: JSONObject, field: String = "cards"): LinkedHashMap<String, JSONObject> {
        val array = if (field == "cards") p.getJSONArray(field) else p.optJSONArray(field) ?: JSONArray()
        val out = linkedMapOf<String, JSONObject>()
        for (i in 0 until array.length()) {
            val card = array.getJSONObject(i)
            val id = card.getString("id")
            require(id.isNotBlank() && id.length <= 100 && !out.containsKey(id))
            if (field != "cards") require(card.optLong("deletedAt", 0) > 0)
            out[id] = card
        }
        return out
    }

    private val strings = listOf("id","name","brand","value","format","note","holderFirstName","holderLastName","cardScope","kind","unit","expiry","validFrom","restoredFrom")
    private val flags = listOf("brandCustom","fav","used")
    private val amounts = listOf("initialCents","balanceCents","amount")
    private fun fingerprint(c: JSONObject?): String? = c?.let {
        JSONObject().apply {
            for (field in strings) put(field, it.optString(field, ""))
            for (field in flags) put(field, it.optBoolean(field, false))
            for (field in amounts) put(field, it.optLong(field, 0))
            put("modifiedAt", it.optLong("modifiedAt", 0))
        }.toString()
    }
    private fun same(a: JSONObject?, b: JSONObject?) = fingerprint(a) == fingerprint(b)
    private fun date(c: JSONObject?) = c?.optLong("modifiedAt", 0) ?: 0L
    private fun latest(a: JSONObject, b: JSONObject): JSONObject {
        if (same(a,b)) return a
        if (date(a) == date(b)) throw Conflict()
        return if (date(a) > date(b)) a else b
    }
    private fun deletion(a: JSONObject?, b: JSONObject?): JSONObject? {
        if (a == null) return b
        if (b == null) return a
        val winner = if (a.optLong("deletedAt") >= b.optLong("deletedAt")) a else b
        val other = if (winner === a) b else a
        return if (!winner.has("card") && other.has("card")) JSONObject(winner.toString()).put("card", other.getJSONObject("card")) else winner
    }
    private fun tombstone(id: String, card: JSONObject, now: Long) =
        JSONObject().put("id",id).put("deletedAt",maxOf(now,date(card)+1)).put("card",card)

    fun equivalent(a: String, b: String): Boolean {
        val x=JSONObject(a); val y=JSONObject(b)
        if (x.optString("name") != y.optString("name")) return false
        val ac=cards(x); val bc=cards(y)
        if (ac.keys != bc.keys || ac.any { (id,c) -> !same(c,bc[id]) }) return false
        val at=cards(x,"deletedCards"); val bt=cards(y,"deletedCards")
        return at.keys==bt.keys && at.all { (id,t) ->
            val other=bt[id]!!
            t.optLong("deletedAt")==other.optLong("deletedAt") && same(t.optJSONObject("card"),other.optJSONObject("card"))
        }
    }

    fun merge(local: String, remote: String, baseline: String, now: Long = System.currentTimeMillis()): String {
        val l=JSONObject(local); val r=JSONObject(remote); val base=JSONObject(baseline)
        require(l.getInt("version")==1 && r.getInt("version")==1 && base.getInt("version")==1)
        val lc=cards(l); val rc=cards(r); val bc=cards(base)
        val lt=cards(l,"deletedCards"); val rt=cards(r,"deletedCards"); val bt=cards(base,"deletedCards")
        val ids=linkedSetOf<String>().apply { addAll(lc.keys);addAll(rc.keys);addAll(bc.keys);addAll(lt.keys);addAll(rt.keys);addAll(bt.keys) }
        val active=JSONArray(); val trash=JSONArray()
        for (id in ids) {
            val a=lc[id]; val b=rc[id]; val old=bc[id]
            // Explicit deletion is permanent for this ID. Restore creates a fresh ID.
            var removed=deletion(deletion(lt[id],rt[id]),bt[id])
            // An older device can delete without writing a tombstone: infer from a known common base only.
            if (removed==null && old!=null && (a==null || b==null)) {
                val recoverable=listOfNotNull(a,b,old).maxByOrNull { date(it) }!!
                removed=tombstone(id,recoverable,now)
            }
            if (removed!=null) {
                val recoverable=listOfNotNull(removed.optJSONObject("card"),a,b,old).maxByOrNull { date(it) }
                if(recoverable!=null) removed=JSONObject(removed.toString()).put("card",recoverable)
                trash.put(removed)
                continue
            }
            val winner=when {
                a==null -> b
                b==null -> a
                same(a,b) -> a
                same(a,old) -> b
                same(b,old) -> a
                else -> latest(a,b)
            }
            if(winner!=null)active.put(winner)
        }
        val name=if(l.optString("name")==base.optString("name"))r.getString("name") else l.getString("name")
        return JSONObject().put("version",1).put("name",name).put("cards",active).apply {
            if(trash.length()>0)put("deletedCards",trash)
        }.toString()
    }
}
