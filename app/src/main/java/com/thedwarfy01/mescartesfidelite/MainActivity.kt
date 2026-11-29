package com.thedwarfy01.mescartesfidelite

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.webkit.*
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import com.google.zxing.BarcodeFormat
import com.google.zxing.MultiFormatWriter
import com.google.zxing.EncodeHintType
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject
import java.io.ByteArrayOutputStream

class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private val prefs by lazy { getSharedPreferences("wallet", MODE_PRIVATE) }
    private val scan = registerForActivityResult(ScanContract()) {
        if (it.contents != null) event("scanned", it.contents, it.formatName ?: "")
    }
    private val export = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) runCatching {
            val data = checkNotNull(prefs.getString("pending", null))
            checkNotNull(contentResolver.openOutputStream(uri, "wt")).bufferedWriter().use { it.write(data) }
        }.onSuccess { event("notice", "Profil exporté") }.onFailure { event("notice", "Échec de l’export") }
        prefs.edit().remove("pending").apply()
    }
    private val import = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) runCatching {
            checkNotNull(contentResolver.openInputStream(uri)).buffered().use { stream ->
                val out = ByteArrayOutputStream()
                val buf = ByteArray(8192)
                while (true) {
                    val n = stream.read(buf)
                    if (n < 0) break
                    require(out.size() + n <= 2_000_000)
                    out.write(buf, 0, n)
                }
                out.toString("UTF-8")
            }
        }.onSuccess { event("imported", it) }.onFailure { event("notice", "Fichier illisible ou trop volumineux") }
    }
    private fun event(name: String, vararg args: String) {
        if (::web.isInitialized) web.evaluateJavascript("window.walletEvent?.(" + (listOf(name) + args).joinToString(",") { JSONObject.quote(it) } + ")", null)
    }
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val uri = request.url
                val path = uri.path.orEmpty().removePrefix("/")
                if (uri.host == "wallet.invalid" && path.matches(Regex("[a-zA-Z0-9_./-]+")) && !path.contains("..")) {
                    val type = when (path.substringAfterLast('.')) {
                        "js" -> "application/javascript"
                        "json" -> "application/json"
                        "css" -> "text/css"
                        "html" -> "text/html"
                        "webp" -> "image/webp"
                        else -> "application/octet-stream"
                    }
                    runCatching { assets.open(path) }.getOrNull()?.let { return WebResourceResponse(type, null, it) }
                }
                return WebResourceResponse("text/plain", "UTF-8", 404, "Missing", emptyMap(), null)
            }
        }
        web.addJavascriptInterface(Bridge(), "Wallet")
        setContentView(web)
        web.setOnApplyWindowInsetsListener { v, insets ->
            @Suppress("DEPRECATION")
            v.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            insets
        }
        web.loadUrl("https://wallet.invalid/index.html")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { web.evaluateJavascript("window.goBack?.()", null) }
        })
    }
    inner class Bridge {
        @JavascriptInterface fun load(): String = prefs.getString("data", "") ?: ""
        @JavascriptInterface fun save(data: String): Boolean = prefs.edit().putString("data", data).commit()
        @JavascriptInterface fun close() = runOnUiThread { finish() }
        @JavascriptInterface fun scanCode() = runOnUiThread {
            scan.launch(ScanOptions().setPrompt("Cadrez le code de la carte").setBeepEnabled(false).setOrientationLocked(false))
        }
        @JavascriptInterface fun exportProfile(data: String) = runOnUiThread {
            prefs.edit().putString("pending", data).apply()
            export.launch("profil-fidelite.json")
        }
        @JavascriptInterface fun importProfile() = runOnUiThread { import.launch(arrayOf("application/json", "text/plain", "application/octet-stream")) }
        @JavascriptInterface fun site(url: String) = runOnUiThread {
            val uri = Uri.parse(url)
            if (uri.scheme == "https" && !uri.host.isNullOrBlank())
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)) }
                    .onFailure { event("notice", "Aucun navigateur disponible") }
        }
        @JavascriptInterface fun barcode(value: String, format: String): String = runCatching {
            require(value.isNotBlank() && value.length <= 4096)
            val type = BarcodeFormat.valueOf(format)
            val square = type in setOf(BarcodeFormat.QR_CODE, BarcodeFormat.DATA_MATRIX, BarcodeFormat.AZTEC)
            val hints = if (type == BarcodeFormat.QR_CODE) mapOf(EncodeHintType.CHARACTER_SET to "UTF-8") else emptyMap()
            val bits = MultiFormatWriter().encode(value, type, if (square) 480 else 960, if (square) 480 else 260, hints)
            val pixels = IntArray(bits.width * bits.height) { i -> if (bits[i % bits.width, i / bits.width]) -16777216 else -1 }
            val bmp = Bitmap.createBitmap(pixels, bits.width, bits.height, Bitmap.Config.ARGB_8888)
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
            bmp.recycle()
            "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        }.getOrDefault("")
    }
}
