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
            connection.instanceFollowRedirects = true
            connection.connectTimeout = 4000
            connection.readTimeout = 11000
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
    // Bounding boxes use Overpass spatial indexes, unlike the more expensive around filter.
    // Keep card identities and profile data on-device: only an approximate area is queried.
    internal fun queryFor(latitude: Double, longitude: Double, radius: Int): String {
        val lat = kotlin.math.round(latitude * 200.0) / 200.0
        val lon = kotlin.math.round(longitude * 200.0) / 200.0
        val pad = radius + 400.0 // include the rounding uncertainty
        val dy = pad / 110574.0
        val dx = pad / (111320.0 * kotlin.math.cos(Math.toRadians(lat)).coerceAtLeast(0.01))
        val bounds = String.format(Locale.US, "%.5f,%.5f,%.5f,%.5f",
            (lat-dy).coerceAtLeast(-90.0), (lon-dx).coerceAtLeast(-180.0),
            (lat+dy).coerceAtMost(90.0), (lon+dx).coerceAtMost(180.0))
        return "[out:json][timeout:8][bbox:$bounds];(" +
            "nwr[brand];nwr[\"brand:wikidata\"];nwr[shop][name];nwr[shop][operator];" +
            "nwr[amenity~\"^(restaurant|fast_food|cafe|fuel|pharmacy|cinema|bank)$\"][name];" +
            "nwr[leisure][name];nwr[tourism][name];" +
            ");out body center qt;"
    }

    private fun fetch(fix: Location): Pair<JSONObject, Int> {
        val failures = mutableListOf<Exception>()
        // Try the usual range first, then a smaller area on the alternate server.
        // Never retry an overloaded public endpoint in a tight loop.
        val attempts = listOf(endpoints[0] to 2000, endpoints[1] to 2000)
        for ((endpoint, radius) in attempts) {
            if (Thread.currentThread().isInterrupted) throw InterruptedException()
            try { return fetchFrom(endpoint, queryFor(fix.latitude, fix.longitude, radius)) to radius }
            catch (e: Exception) {
                if (e is InterruptedException || Thread.currentThread().isInterrupted) throw InterruptedException()
                failures.add(e)
            }
        }
        val message = when {
            failures.any { it is HttpFailure && it.status == 400 } -> "Requête cartographique refusée (HTTP 400)."
            failures.any { it is HttpFailure && (it.status == 429 || it.status == 503 || it.status == 504) } -> "Serveurs cartographiques occupés. Réessaie dans une minute."
            failures.any { it is java.net.SocketTimeoutException || it is IncompleteResponse } -> "Recherche de magasins indisponible momentanément. Réessaie dans une minute."
            failures.all { it is java.net.UnknownHostException || it is java.net.ConnectException } -> "Serveurs cartographiques injoignables. Vérifie ta connexion Internet."
            else -> "Recherche cartographique indisponible. Réessaie dans une minute."
        }
        throw SearchFailure(message)
    }
    fun lookup(fix: Location): JSONObject {
        val (response, radius) = fetch(fix)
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
            if (distance[0] > radius.toFloat()) continue
            val brand = tags.optString("brand").take(150)
            val name = tags.optString("name").take(150)
            val id = tags.optString("brand:wikidata").take(30)
            if (brand.isBlank() && name.isBlank() && id.isBlank()) continue
            results.put(JSONObject().put("brand",brand).put("name",name).put("operator",tags.optString("operator").take(150)).put("altName",tags.optString("alt_name").take(150)).put("id",id).put("meters",distance[0].toInt()).put("lat",y).put("lon",x))
        }
        return JSONObject().put("accuracy",if(fix.hasAccuracy())fix.accuracy.toInt() else 1000).put("radiusMeters",radius).put("stores",results)
    }
}
