package com.thedwarfy01.mescartesfidelite

import android.location.Location
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.io.ByteArrayOutputStream

/** No profile information leaves the device. Query only an approximate area. */
internal object NearbyStores {
    private val endpoints = listOf(
        "https://overpass.private.coffee/api/interpreter",
        "https://overpass-api.de/api/interpreter"
    )
    private class HttpFailure(val status: Int) : java.io.IOException("HTTP $status")
    private class IncompleteResponse : java.io.IOException("Incomplete Overpass response")
    class SearchFailure(val userMessage: String) : java.io.IOException(userMessage)

    private fun fetchFrom(endpoint: String, query: String): JSONObject {
        val connection = URL(endpoint).openConnection() as HttpURLConnection
        val raw = try {
            connection.requestMethod = "POST"
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 7000
            connection.readTimeout = 18000
            connection.doOutput = true
            connection.setRequestProperty("User-Agent","MesCartesFidelite/Android (https://github.com/TheDwarfy01/mes-cartes-fidelite)")
            connection.setRequestProperty("Content-Type","application/x-www-form-urlencoded; charset=UTF-8")
            connection.setRequestProperty("Accept","application/json")
            val payload = ("data="+URLEncoder.encode(query,"UTF-8")).toByteArray(Charsets.UTF_8)
            connection.setFixedLengthStreamingMode(payload.size)
            connection.outputStream.use { it.write(payload) }
            val status = connection.responseCode
            if (status != 200) throw HttpFailure(status)
            connection.inputStream.use { input ->
                val out = ByteArrayOutputStream()
                val buf = ByteArray(8192)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    if (out.size()+n > 8_000_000) throw IncompleteResponse()
                    out.write(buf,0,n)
                }
                out.toString("UTF-8")
            }
        } finally { connection.disconnect() }
        val response = JSONObject(raw)
        if (response.has("remark") || response.optJSONArray("elements") == null) throw IncompleteResponse()
        return response
    }
    private fun fetch(query: String): JSONObject {
        val failures = mutableListOf<Exception>()
        for (endpoint in endpoints) {
            if (Thread.currentThread().isInterrupted) throw InterruptedException()
            try { return fetchFrom(endpoint,query) }
            catch (e: Exception) {
                if (e is InterruptedException || Thread.currentThread().isInterrupted) throw InterruptedException()
                failures.add(e)
                // A malformed request will not improve by sending it to another public server.
                if (e is HttpFailure && e.status == 400) break
            }
        }
        val message = when {
            failures.any { it is HttpFailure && it.status == 400 } -> "Requête cartographique refusée (HTTP 400)."
            failures.any { it is HttpFailure && (it.status == 429 || it.status == 503 || it.status == 504) } -> "Serveurs cartographiques occupés. Réessaie dans une minute."
            failures.any { it is java.net.SocketTimeoutException || it is IncompleteResponse } -> "La recherche cartographique a expiré ou renvoyé un résultat incomplet. Réessaie dans une minute."
            failures.all { it is java.net.UnknownHostException || it is java.net.ConnectException } -> "Serveurs cartographiques injoignables. Vérifie ta connexion Internet."
            else -> "Recherche cartographique indisponible sur les serveurs essayés. Réessaie dans une minute."
        }
        throw SearchFailure(message)
    }
    fun lookup(fix: Location): JSONObject {
        val lat = String.format(Locale.US,"%.2f",fix.latitude)
        val lon = String.format(Locale.US,"%.2f",fix.longitude)
        val area = "around:5000,$lat,$lon"
        val query = "[out:json][timeout:12];(" +
            "nwr($area)[shop][name];nwr($area)[shop][brand];" +
            "nwr($area)[amenity~\"^(restaurant|fast_food|cafe|fuel|pharmacy|cinema|bank)$\"][name];" +
            "nwr($area)[amenity][brand];nwr($area)[leisure][brand];nwr($area)[tourism][brand];" +
            ");out center qt;"
        val response = fetch(query)
        val elements = response.getJSONArray("elements")
        val results = JSONArray()
        val distance = FloatArray(1)
        for (i in 0 until elements.length()) {
            val item = elements.optJSONObject(i) ?: continue
            val tags = item.optJSONObject("tags") ?: continue
            val center = item.optJSONObject("center") ?: item
            val y = center.optDouble("lat")
            val x = center.optDouble("lon")
            if (!y.isFinite() || !x.isFinite() || y !in -90.0..90.0 || x !in -180.0..180.0) continue
            Location.distanceBetween(fix.latitude,fix.longitude,y,x,distance)
            if (distance[0] > 4000f) continue
            val brand = tags.optString("brand").take(150)
            val name = tags.optString("name").take(150)
            val id = tags.optString("brand:wikidata").take(30)
            if (brand.isBlank() && name.isBlank() && id.isBlank()) continue
            results.put(JSONObject().put("brand",brand).put("name",name).put("id",id).put("meters",distance[0].toInt()))
        }
        return JSONObject().put("accuracy",if(fix.hasAccuracy())fix.accuracy.toInt() else 1000).put("stores",results)
    }
}
