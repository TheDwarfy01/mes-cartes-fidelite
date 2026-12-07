package com.thedwarfy01.mescartesfidelite

import android.annotation.SuppressLint
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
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
    private val shoppingAi by lazy { ShoppingAssistant(this) }
    private val shoppingInferenceHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private var shoppingInferenceConnection: android.content.ServiceConnection? = null
    private var shoppingInferenceEndpoint: android.os.Messenger? = null
    private var shoppingInferenceBound = false
    private var shoppingInferenceTimeout: Runnable? = null
    private var shoppingInferenceIdle: Runnable? = null
    private var shoppingInferenceId: String? = null
    private var shoppingInferencePayload: String? = null
    private var shoppingVoiceEpoch = 0

    private fun releaseShoppingInference() {
        shoppingInferenceTimeout?.let { shoppingInferenceHandler.removeCallbacks(it) }
        shoppingInferenceIdle?.let { shoppingInferenceHandler.removeCallbacks(it) }
        shoppingInferenceTimeout = null
        shoppingInferenceIdle = null
        val connection = shoppingInferenceConnection
        shoppingInferenceConnection = null
        shoppingInferenceEndpoint = null
        shoppingInferenceId = null
        shoppingInferencePayload = null
        if (shoppingInferenceBound && connection != null) runCatching { unbindService(connection) }
        shoppingInferenceBound = false
        shoppingAiBusy.set(false)
    }

    private fun finishShoppingInference(type: String, body: String, keepWarm: Boolean = false) {
        val id = shoppingInferenceId ?: return
        shoppingInferenceTimeout?.let { shoppingInferenceHandler.removeCallbacks(it) }
        shoppingInferenceTimeout = null
        shoppingInferenceId = null
        shoppingInferencePayload = null
        shoppingAiBusy.set(false)
        if (keepWarm && shoppingActivityResumed && shoppingInferenceEndpoint != null) {
            val idle = Runnable { if (!shoppingAiBusy.get()) releaseShoppingInference() }
            shoppingInferenceIdle = idle
            shoppingInferenceHandler.postDelayed(idle,45_000L)
        } else releaseShoppingInference()
        if (!isDestroyed && !isFinishing) event(type,id,body)
    }
    private fun cancelShoppingInference() {
        if (shoppingInferenceId != null) finishShoppingInference("shopping-ai-error","Analyse interrompue.")
        else releaseShoppingInference()
    }
    private fun sendShoppingInference() {
        val id = shoppingInferenceId ?: return
        val payload = shoppingInferencePayload ?: return
        val endpoint = shoppingInferenceEndpoint ?: return
        val connection = shoppingInferenceConnection
        val receiver = android.os.Messenger(android.os.Handler(android.os.Looper.getMainLooper()) { message ->
            if (shoppingInferenceConnection === connection && shoppingInferenceId == id) {
                when(message.what) {
                    ShoppingInferenceService.PROGRESS -> event("shopping-ai-progress",id,message.data.getString("body").orEmpty())
                    ShoppingInferenceService.RESULT -> finishShoppingInference("shopping-ai-result",message.data.getString("body").orEmpty(),true)
                    ShoppingInferenceService.ERROR -> finishShoppingInference("shopping-ai-error",message.data.getString("body").orEmpty())
                }
            }
            true
        })
        runCatching {
            endpoint.send(android.os.Message.obtain(null,ShoppingInferenceService.ASK).apply {
                replyTo = receiver
                data = Bundle().apply { putString("payload",payload) }
            })
        }.onFailure { finishShoppingInference("shopping-ai-error","Impossible de démarrer le moteur local.") }
    }

    private fun startShoppingInference(id: String, payload: String) {
        if (isDestroyed || isFinishing) return
        if (ShoppingModelDownloadService.isActive()) { event("shopping-ai-error",id,"Installation du modèle en cours."); return }
        if (!shoppingAi.configured()) { event("shopping-ai-error",id,"Installe d’abord un modèle Gemma local."); return }
        if (!shoppingAiBusy.compareAndSet(false,true)) { event("shopping-ai-error",id,"Une réponse est déjà en cours."); return }
        shoppingInferenceIdle?.let { shoppingInferenceHandler.removeCallbacks(it) }
        shoppingInferenceIdle = null
        shoppingInferenceId = id
        shoppingInferencePayload = payload
        val request = runCatching { JSONObject(payload) }.getOrNull()
        val seconds = if(request?.optInt("responseLimitSeconds",10)==5) 5 else 10
        val timeout = Runnable { finishShoppingInference("shopping-ai-error","Délai de ${seconds} s atteint. Réponse locale interrompue ; essaie le délai de 10 s ou un modèle plus léger.") }
        shoppingInferenceTimeout = timeout
        shoppingInferenceHandler.postDelayed(timeout,seconds*1000L)
        if (shoppingInferenceEndpoint != null) { sendShoppingInference(); return }
        val connection = object : android.content.ServiceConnection {
            override fun onServiceConnected(name: android.content.ComponentName, binder: android.os.IBinder) {
                if (shoppingInferenceConnection !== this) return
                shoppingInferenceEndpoint = android.os.Messenger(binder)
                sendShoppingInference()
            }
            override fun onServiceDisconnected(name: android.content.ComponentName) {
                if (shoppingInferenceConnection !== this) return
                if (shoppingInferenceId != null) finishShoppingInference("shopping-ai-error","Le moteur IA s’est arrêté. Tes cartes et ta liste sont conservées. Essaie le modèle léger E2B.")
                else releaseShoppingInference()
            }
            override fun onBindingDied(name: android.content.ComponentName) = onServiceDisconnected(name)
            override fun onNullBinding(name: android.content.ComponentName) = onServiceDisconnected(name)
        }
        shoppingInferenceConnection = connection
        shoppingInferenceBound = runCatching {
            bindService(Intent(this,ShoppingInferenceService::class.java),connection,android.content.Context.BIND_AUTO_CREATE)
        }.getOrDefault(false)
        if (!shoppingInferenceBound) finishShoppingInference("shopping-ai-error","Impossible de lancer le moteur IA local.")
    }
    private val shoppingAiBusy = java.util.concurrent.atomic.AtomicBoolean(false)
    private var shoppingSpeech: android.speech.tts.TextToSpeech? = null
    private var shoppingSpeechReady = false
    private var shoppingRecognizer: android.speech.SpeechRecognizer? = null
    private val shoppingMicPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        if (allowed) listenShoppingOffline() else event("shopping-ai-voice-state","Microphone refusé. Autorise-le puis appuie sur le globe.")
    }
    private fun listenShoppingOffline() {
        if (isDestroyed || !shoppingActivityResumed || shoppingAiBusy.get()) return
        shoppingVoiceEpoch++
        if (android.os.Build.VERSION.SDK_INT < 31 ||
            !android.speech.SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) {
            event("shopping-ai-voice-state","Reconnaissance vocale locale indisponible. Installe une langue hors connexion.")
            return
        }
        if (androidx.core.content.ContextCompat.checkSelfPermission(this,android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            shoppingMicPermission.launch(android.Manifest.permission.RECORD_AUDIO); return
        }
        shoppingSpeech?.stop()
        runCatching { shoppingRecognizer?.destroy() }
        shoppingRecognizer = null
        runCatching {
            val recognizer = android.speech.SpeechRecognizer.createOnDeviceSpeechRecognizer(this)
            shoppingRecognizer = recognizer
            recognizer.setRecognitionListener(object : android.speech.RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) { if (shoppingRecognizer === recognizer) event("shopping-ai-voice-state","Je t’écoute…") }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() { if (shoppingRecognizer === recognizer) event("shopping-ai-voice-state","Transcription…") }
                override fun onError(error: Int) {
                    if (shoppingRecognizer !== recognizer) return
                    shoppingRecognizer = null
                    runCatching { recognizer.destroy() }
                    when (error) {
                        android.speech.SpeechRecognizer.ERROR_NO_MATCH, android.speech.SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                            event("shopping-ai-voice-retry","Je suis toujours là…")
                        else -> event("shopping-ai-voice-state","Microphone momentanément indisponible. Appuie sur le frigo pour reprendre.")
                    }
                }
                override fun onResults(results: Bundle?) {
                    val text = results?.getStringArrayList(android.speech.SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    if (shoppingRecognizer !== recognizer) return
                    shoppingRecognizer = null
                    runCatching { recognizer.destroy() }
                    if (!text.isNullOrBlank()) event("shopping-voice",text) else event("shopping-ai-voice-retry","Je suis toujours là…")
                }
                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
            recognizer.startListening(Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL,android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE,"fr-FR")
                .putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE,true))
        }.onFailure { runCatching { shoppingRecognizer?.destroy() }; shoppingRecognizer = null; event("shopping-ai-voice-state","Impossible de démarrer le microphone. Appuie sur le frigo pour réessayer.") }
    }
    private var shoppingActivityResumed = false
    private val shoppingUpdateChecking = java.util.concurrent.atomic.AtomicBoolean(false)
    private val shoppingUpdatePrefs by lazy { getSharedPreferences("shopping_model_updates", MODE_PRIVATE) }

    private fun startShoppingDownload(target: ShoppingAssistant.ModelRevision? = null, force: Boolean = false) {
        if (shoppingAiBusy.get() || ShoppingModelDownloadService.isActive()) {
            event("notice","Une réponse ou installation est déjà en cours."); return
        }
        releaseShoppingInference()
        runCatching { ShoppingModelDownloadService.request(this,target,force) }
            .onSuccess {
                if (android.os.Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 941)
                }
                event("notice","Téléchargement en arrière-plan lancé.")
            }.onFailure { event("notice","Impossible de lancer le téléchargement.") }
    }

    private fun offerShoppingDownload(target: ShoppingAssistant.ModelRevision? = null, force: Boolean = false) {
        val installed = shoppingAi.configured()
        val selected = target ?: shoppingAi.initialRevision()
        val gb = if (selected.size > 0) String.format(java.util.Locale.FRANCE,"%.2f",selected.size/1e9) else "3,66"
        val title = if (force) "Réinstaller ${selected.label}" else "Installer ${selected.label}"
        android.app.AlertDialog.Builder(this).setTitle(title)
            .setMessage("Téléchargement de $gb Go, de préférence en Wi-Fi. Tu peux quitter l’écran. Un fichier incomplet est supprimé en cas d’échec." +
                if (installed) " Le modèle actuel reste installé jusqu’à la validation du nouveau fichier, puis est remplacé. Il faut assez de place pour les deux." else "")
            .setPositiveButton("Télécharger") { _, _ -> startShoppingDownload(selected,force) }
            .setNegativeButton("Annuler",null).show()
    }

    private fun configureShoppingAi() {
        if (ShoppingModelDownloadService.isActive()) { event("notice",ShoppingModelDownloadService.status(this)); return }
        if (shoppingAi.configured()) { manageShoppingAi(); return }
        chooseShoppingModel()
    }
    private fun chooseShoppingModel() {
        android.app.AlertDialog.Builder(this).setTitle("Choisir le modèle IA local")
            .setItems(arrayOf("Gemma 4 E2B · 2,59 Go · recommandé pour la voix","Gemma 4 E4B · 3,66 Go · réponses plus élaborées","Qwen3.5-4B INT4 · 2,75 Go · expérimental")) { _, choice ->
                if (choice == 2) chooseQwenRevision() else offerShoppingDownload(shoppingAi.initialRevision(if(choice==0) "E2B" else "E4B"))
            }.setNegativeButton("Annuler",null).show()
    }

    private fun chooseQwenRevision() {
        if (ShoppingModelDownloadService.isActive() || !shoppingUpdateChecking.compareAndSet(false,true)) { event("notice","Une opération IA est déjà en cours."); return }
        event("notice","Vérification du modèle Qwen…")
        Thread({
            try {
                val revision = shoppingAi.resolvePublishedRevision("QWEN35_4B")
                runOnUiThread { if (!isDestroyed && !isFinishing && !ShoppingModelDownloadService.isActive()) offerShoppingDownload(revision) }
            } catch (e: Exception) {
                runOnUiThread { if (!isDestroyed && !isFinishing) event("notice","Modèle Qwen indisponible. Ton modèle actuel reste installé.") }
            } finally { shoppingUpdateChecking.set(false) }
        },"qwen-revision-check").start()
    }

    private fun shoppingModelActionAllowed(): Boolean {
        if (shoppingAiBusy.get() || ShoppingModelDownloadService.isActive() || shoppingUpdateChecking.get()) {
            event("notice","Une opération IA est déjà en cours.")
            return false
        }
        return true
    }

    private fun deleteShoppingModel() {
        if (!shoppingModelActionAllowed() || !shoppingAi.configured()) return
        android.app.AlertDialog.Builder(this).setTitle("Supprimer le modèle IA ?")
        .setMessage("Libère le stockage de l’IA. Tes cartes, listes et préférences sont conservées.")
        .setPositiveButton("Supprimer") { _, _ ->
            if (shoppingAiBusy.get() || ShoppingModelDownloadService.isActive()) {
                event("notice","Attends la fin de l’opération en cours.")
            } else runCatching { releaseShoppingInference(); shoppingAi.deleteModel(); ShoppingModelDownloadService.clearStatus(this) }
                .onSuccess { event("shopping-ai-config","Modèle supprimé.") }
                .onFailure { event("notice","Suppression incomplète. Vérifie le stockage.") }
        }.setNegativeButton("Annuler",null).show()
    }

    private fun modifyShoppingModel() {
        if (!shoppingModelActionAllowed()) return
        val installed = shoppingAi.installedRevision()
        if (installed == null) { chooseShoppingModel(); return }
        android.app.AlertDialog.Builder(this).setTitle("Actualiser ${installed.label}")
            .setItems(arrayOf("Rechercher une mise à jour","Réinstaller le modèle")) { _, choice ->
                if (shoppingModelActionAllowed()) {
                    if (choice == 0) checkShoppingModelUpdate(true) else offerShoppingDownload(installed,true)
                }
            }.setNegativeButton("Annuler",null).show()
    }

    private fun manageShoppingAi() {
        val installed = shoppingAi.installedRevision()
        val active = ShoppingModelDownloadService.isActive()
        val actions = if (active) arrayOf("Fermer") else if (installed != null)
            arrayOf("Rechercher une mise à jour","Réinstaller le modèle","Supprimer le modèle","Changer de modèle Gemma / Qwen") else
            arrayOf("Choisir un modèle local","Rechercher la dernière révision")
        val status = ShoppingModelDownloadService.status(this)
        val description = if (installed == null) "IA non installée" else "${installed.label} · IA locale\nRévision : ${installed.revision.take(12)}\nStockage : ${String.format(java.util.Locale.FRANCE,"%.2f",installed.size/1e9)} Go"
        android.app.AlertDialog.Builder(this).setTitle("Paramètres de l’assistant")
            .setItems(actions) { _, choice ->
                if (active) return@setItems
                if (installed == null) {
                    if (choice == 0) configureShoppingAi() else checkShoppingModelUpdate(true)
                } else when(choice) {
                    0 -> checkShoppingModelUpdate(true)
                    1 -> offerShoppingDownload(installed,true)
                    2 -> deleteShoppingModel()
                    3 -> chooseShoppingModel()
                }
            }
            .setTitle(description + if (status.isNotBlank()) "\n$status" else "")
            .setNegativeButton("Fermer",null).show()
    }

    private fun checkShoppingModelUpdate(manual: Boolean) {
        if (ShoppingModelDownloadService.isActive()) return
        if (!manual && !shoppingAi.configured()) return
        val now = System.currentTimeMillis()
        if (!manual && now-shoppingUpdatePrefs.getLong("lastAttempt",0L)<24L*60*60*1000) return
        if (!shoppingUpdateChecking.compareAndSet(false,true)) {
            if (manual) event("notice","Recherche déjà en cours.")
            return
        }
        shoppingUpdatePrefs.edit().putLong("lastAttempt",now).apply()
        if (manual) event("notice","Recherche de mises à jour du modèle IA…")
        Thread({
            try {
                val latest = shoppingAi.checkPublishedUpdate()
                val current = shoppingAi.installedRevision()
                val changed = latest.sha != current?.sha
                val announce = manual || shoppingUpdatePrefs.getString("lastNotified","") != latest.sha
                runOnUiThread {
                    if (!isDestroyed && !isFinishing && shoppingActivityResumed && !ShoppingModelDownloadService.isActive()) {
                        if (changed && announce) {
                            shoppingUpdatePrefs.edit().putString("lastNotified",latest.sha).apply()
                            offerShoppingDownload(latest)
                        } else if (manual) event("notice","Le modèle IA est à jour.")
                    }
                }
            } catch (e: Exception) {
                if (manual && !isDestroyed) event("notice","Vérification indisponible. Réessaie plus tard.")
            } finally { shoppingUpdateChecking.set(false) }
        },"gemma-update-check").start()
    }

    private lateinit var web: WebView
    private lateinit var safeRoot: FrameLayout
    private fun applyTheme(theme: String) {
        val dark = theme in setOf("dark","black") || (theme !in setOf("light","white") &&
            (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES)
        val background = if (dark) Color.BLACK else if (theme=="white") Color.WHITE else Color.rgb(245, 246, 250)
        safeRoot.setBackgroundColor(background)
        web.setBackgroundColor(background)
        if (android.os.Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        WindowCompat.getInsetsController(window, safeRoot).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }
    private val prefs by lazy { getSharedPreferences("wallet", MODE_PRIVATE) }
    private val scan = registerForActivityResult(ScanContract()) {
        if (it.contents != null) event("scanned", it.contents, it.formatName ?: "")
    }
    private val nearbyIo = java.util.concurrent.Executors.newSingleThreadExecutor()
    private var nearbyBusy = false
    private var nearbyLastRequest = 0L
    private var nearbyLastResult: String? = null
    private var nearbyCancel: android.os.CancellationSignal? = null
    private val locationPermissions = arrayOf(android.Manifest.permission.ACCESS_COARSE_LOCATION,android.Manifest.permission.ACCESS_FINE_LOCATION)
    private fun hasLocationPermission() = locationPermissions.any {
        androidx.core.content.ContextCompat.checkSelfPermission(this,it) == android.content.pm.PackageManager.PERMISSION_GRANTED
    }
    private val nearbyPermission = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (hasLocationPermission()) locateNearby() else nearbyFailure("Localisation refusée. Toutes les cartes restent accessibles.")
    }
    private fun nearbyFailure(message: String) = runOnUiThread {
        nearbyBusy = false
        if (!isDestroyed) event("nearby-error",message)
    }
    @SuppressLint("MissingPermission")
    private fun locateNearby() {
        if (!hasLocationPermission()) { nearbyFailure("Autorisation de localisation nécessaire."); return }
        val manager = getSystemService(android.location.LocationManager::class.java)
        if (manager == null || !androidx.core.location.LocationManagerCompat.isLocationEnabled(manager)) {
            nearbyFailure("Active la localisation du téléphone pour rechercher les magasins."); return
        }
        val precise = androidx.core.content.ContextCompat.checkSelfPermission(this,android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
        val providers = listOf("fused",android.location.LocationManager.NETWORK_PROVIDER,android.location.LocationManager.GPS_PROVIDER)
            .filter { it in manager.getProviders(true) && (precise || it != android.location.LocationManager.GPS_PROVIDER) }
        if (providers.isEmpty()) { nearbyFailure("Position indisponible sur ce téléphone."); return }
        val signal = android.os.CancellationSignal()
        nearbyCancel = signal
        fun attempt(index: Int) {
            if (isDestroyed || signal.isCanceled) return
            if (index >= providers.size) { nearbyFailure("Position indisponible. Réessaie à l’extérieur ou vérifie la localisation."); return }
            runCatching {
                androidx.core.location.LocationManagerCompat.getCurrentLocation(manager,providers[index],signal,
                    androidx.core.content.ContextCompat.getMainExecutor(this)) { fix ->
                    if (isDestroyed || signal.isCanceled) return@getCurrentLocation
                    if (fix == null) attempt(index+1)
                    else {
                        nearbyLastRequest = android.os.SystemClock.elapsedRealtime()
                        nearbyIo.execute {
                            runCatching { NearbyStores.lookup(fix) }
                                .onSuccess { result -> runOnUiThread {
                                    nearbyBusy = false
                                    if (!isDestroyed && !signal.isCanceled) { nearbyLastResult=result.toString(); event("nearby-result",result.toString()) }
                                } }
                                .onFailure { error -> if (!signal.isCanceled && !isDestroyed) nearbyFailure((error as? NearbyStores.SearchFailure)?.userMessage ?: "Recherche cartographique indisponible. Réessaie plus tard.") }
                        }
                    }
                }
            }.onFailure { attempt(index+1) }
        }
        attempt(0)
    }
    private val countryIo = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val countryHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private var countryRequest: String? = null
    private var countryCancel: android.os.CancellationSignal? = null
    private var countryTimeout: Runnable? = null
    private val countryPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (countryRequest != null) {
            if (granted || hasLocationPermission()) locateCountry()
            else finishCountry("", "Localisation refusée. Choisis un pays manuellement.")
        }
    }
    private fun finishCountry(code: String, error: String = "") {
        val key = countryRequest ?: return
        countryRequest = null
        countryTimeout?.let { countryHandler.removeCallbacks(it) }
        countryTimeout = null
        countryCancel?.cancel()
        countryCancel = null
        if (!isDestroyed) {
            if (code.matches(Regex("[A-Z]{2}"))) event("country-result",key,code)
            else event("country-error",key,error.ifBlank { "Pays indisponible. Choisis-le manuellement." })
        }
    }
    @SuppressLint("MissingPermission")
    private fun locateCountry() {
        if (!hasLocationPermission()) { finishCountry("", "Autorisation de localisation nécessaire."); return }
        val manager = getSystemService(android.location.LocationManager::class.java)
        if (manager == null || !androidx.core.location.LocationManagerCompat.isLocationEnabled(manager)) {
            finishCountry("", "Active la localisation du téléphone ou choisis un pays."); return
        }
        val precise = androidx.core.content.ContextCompat.checkSelfPermission(this,android.Manifest.permission.ACCESS_FINE_LOCATION) == android.content.pm.PackageManager.PERMISSION_GRANTED
        val providers = listOf("fused",android.location.LocationManager.NETWORK_PROVIDER,android.location.LocationManager.GPS_PROVIDER)
            .filter { it in manager.getProviders(true) && (precise || it != android.location.LocationManager.GPS_PROVIDER) }
        val signal = android.os.CancellationSignal()
        countryCancel = signal
        val timeout = Runnable { if (countryCancel === signal) finishCountry("", "Détection trop longue. Réessaie ou choisis un pays.") }
        countryTimeout = timeout
        countryHandler.postDelayed(timeout,20000L)
        fun attempt(index: Int) {
            if (signal.isCanceled || isDestroyed) return
            if (index >= providers.size) { finishCountry("", "Position indisponible. Choisis un pays manuellement."); return }
            runCatching {
                androidx.core.location.LocationManagerCompat.getCurrentLocation(manager,providers[index],signal,
                    androidx.core.content.ContextCompat.getMainExecutor(this)) { fix ->
                    if (signal.isCanceled || isDestroyed) return@getCurrentLocation
                    if (fix == null) attempt(index+1)
                    else countryIo.execute {
                        @Suppress("DEPRECATION")
                        val code = runCatching {
                            android.location.Geocoder(this,java.util.Locale.getDefault())
                                .getFromLocation(fix.latitude,fix.longitude,1)
                                ?.firstOrNull()?.countryCode?.uppercase(java.util.Locale.ROOT).orEmpty()
                        }.getOrDefault("")
                        runOnUiThread { if (countryCancel === signal && !signal.isCanceled) finishCountry(code) }
                    }
                }
            }.onFailure { attempt(index+1) }
        }
        attempt(0)
    }
    override fun onDestroy() {
        countryTimeout?.let { countryHandler.removeCallbacks(it) }
        countryCancel?.cancel()
        countryIo.shutdownNow()
        nearbyCancel?.cancel()
        nearbyIo.shutdownNow()
        shoppingRecognizer?.destroy()
        releaseShoppingInference()
        shoppingSpeech?.stop(); shoppingSpeech?.shutdown()
        super.onDestroy()
    }
    private val io = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val shareTypes = arrayOf("application/json", "text/plain", "application/octet-stream")
    private fun readProfile(uri: Uri): String =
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
    private fun writeProfile(uri: Uri, text: String) {
        require(text.toByteArray().size <= 2_000_000)
        checkNotNull(contentResolver.openOutputStream(uri, "wt")).bufferedWriter().use { it.write(text) }
    }
    private fun digest(text: String): String = Base64.encodeToString(
        java.security.MessageDigest.getInstance("SHA-256").digest(text.toByteArray()), Base64.NO_WRAP)
    private val export = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val text = prefs.getString("pending", null)
        val owner = prefs.getString("pendingOwner", null)
        prefs.edit().remove("pending").remove("pendingOwner").apply()
        if (uri != null && text != null) io.execute {
            runCatching {
                if (owner != null) contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                if(owner!=null){check(activeDatabase(owner)==null);check(!activeDocument(uri.toString()))}
                writeProfile(uri, text)
                if (owner != null) {
                    check(digest(readProfile(uri))==digest(text))
                    val local = JSONObject(text).apply { remove("sharingEditable") }.toString()
                    retireBackup(owner,uri.toString())
                    prefs.edit().putString("owner:$owner", uri.toString()).putString("hash:$owner",digest(text))
                        .putString("sync-remote:owner:$owner",digest(text)).putString("sync-local:owner:$owner",digest(local)).putString("sync-base:owner:$owner",local).apply()
                }
            }.onSuccess { event("notice", if (owner == null) "Profil exporté" else "Fichier familial créé. Partage-le avec tes proches depuis Drive.");if(owner!=null){event("backup-status",owner);sendDatabaseInventory(owner)} }
             .onFailure { event("notice", "Impossible d’enregistrer le profil dans ce dossier.") }
        }
    }
    private fun snapshot(key: String, includeLinked: Boolean = false): String? = runCatching {
        val data = JSONObject(prefs.getString("data", "{}") ?: "{}")
        val profiles = data.getJSONArray("profiles")
        for (i in 0 until profiles.length()) {
            val p = profiles.getJSONObject(i)
            if (p.optString("id") == key && (includeLinked || !p.has("link")))
                return@runCatching JSONObject().put("version", 1).put("name", p.getString("name"))
                    .put("cards", p.getJSONArray("cards")).apply {
                        val deleted=p.optJSONArray("deletedCards")
                        if(deleted!=null && deleted.length()>0) put("deletedCards",deleted)
                    }.toString()
        }
        null
    }.getOrNull()
    private fun linkedKey(key: String): String = runCatching {
        val profiles = JSONObject(prefs.getString("data","{}") ?: "{}").getJSONArray("profiles")
        (0 until profiles.length()).map { profiles.getJSONObject(it) }.first { it.optString("id")==key }.optString("link")
    }.getOrDefault("")
    private fun writeGrant(uri: Uri): Boolean =
        contentResolver.persistedUriPermissions.any { it.uri == uri && it.isWritePermission }
    private fun remotePolicy(text: String): Boolean = JSONObject(text).optBoolean("sharingEditable",false)
    private fun sharedFile(text: String, editable: Boolean): String =
        JSONObject(text).put("sharingEditable",editable).toString()
    private fun sharedStatus(key: String, link: String): String {
        val owner = link.isBlank()
        val raw = prefs.getString(if (owner) "owner:$key" else "reader:$link",null)
            ?: return status("neutral","Partage · Non configuré")
        val label = if(owner) "Partage" else "Drive · Profil partagé"
        return runCatching {
            val uri = Uri.parse(raw)
            val local = checkNotNull(snapshot(key,true))
            val remote = readProfile(uri)
            val remoteHash = digest(remote)
            val localHash = digest(local)
            val namespace = if(owner) "owner:$key" else "reader:$link"
            val oldRemote = prefs.getString("sync-remote:$namespace",if(owner)prefs.getString("hash:$key",null) else null)
            val oldLocal = prefs.getString("sync-local:$namespace",null)
            val remoteEditable = remotePolicy(remote)
            val editable = if(owner)prefs.getBoolean("share-edit:$key",false) else remoteEditable
            val writable = writeGrant(uri) && (owner || remoteEditable)
            if(!owner)prefs.edit().putBoolean("reader-edit:$link",editable).apply()
            // For a pre-migration connection without a common base, only infer a base from a known unchanged side.
            // If both sides diverged, retain all unmatched cards; do not guess historical deletions.
            val baseline = prefs.getString("sync-base:$namespace",null) ?: when {
                oldRemote!=null && remoteHash==oldRemote -> remote
                oldLocal!=null && localHash==oldLocal -> local
                else -> JSONObject().put("version",1).put("name",JSONObject(remote).getString("name"))
                    .put("cards",org.json.JSONArray()).toString()
            }
            val merged = if(writable) SharedCardMerge.merge(local,remote,baseline) else {
                if(oldLocal!=null && localHash!=oldLocal && !SharedCardMerge.equivalent(local,remote))
                    return@runCatching status("error","$label · Écriture refusée, modifications locales conservées")
                if(oldLocal==null && !SharedCardMerge.equivalent(local,remote))
                    return@runCatching status("error","$label · Ancienne liaison à vérifier (copie conservée)")
                remote
            }
            var committed = remote
            if(writable && (!SharedCardMerge.equivalent(merged,remote) || (owner && remoteEditable!=editable))){
                val next=sharedFile(merged,editable)
                // Never write if either side changed while reconciling.
                check(snapshot(key,true)==local)
                check(digest(readProfile(uri))==remoteHash)
                writeProfile(uri,next)
                check(digest(readProfile(uri))==digest(next))
                committed=next
            }
            if(!SharedCardMerge.equivalent(local,merged) || (!owner && oldRemote!=digest(committed))){
                // Pass the exact remote document used as the new common base. The UI applies via compare-and-set.
                event("shared-remote",key,sharedFile(merged,editable),local,committed)
                return@runCatching status("neutral","$label · Actualisation")
            }
            prefs.edit().putString("sync-remote:$namespace",digest(committed))
                .putString("sync-local:$namespace",localHash).putString("sync-base:$namespace",committed).apply()
            status("ok",if(writable)"$label · Synchronisé" else "$label · Lecture seule")
        }.getOrElse {
            if(it is SharedCardMerge.Conflict)status("error","$label · Conflit de carte sans date fiable, copies conservées")
            else status("error","$label · Non vérifiable, copie locale conservée")
        }
    }
    private fun documentIdentity(raw: String): String {
        val uri=Uri.parse(raw)
        return runCatching { uri.authority.orEmpty()+":"+android.provider.DocumentsContract.getDocumentId(uri) }.getOrDefault(raw)
    }
    private fun sameDocument(a: String, b: String) = a.isNotBlank() && b.isNotBlank() && documentIdentity(a)==documentIdentity(b)
    private fun activeDatabase(key: String): String? {
        val link=linkedKey(key)
        return if(link.isNotBlank())prefs.getString("reader:$link",null)
            else prefs.getString("owner:$key",null) ?: prefs.getString("backup:$key",null)
    }
    private fun activeDocument(raw: String): Boolean = prefs.all.any { (key,value) ->
        (key.startsWith("owner:")||key.startsWith("reader:")||key.startsWith("backup:")) &&
            value is String && sameDocument(raw,value)
    }
    private fun rememberRetired(key: String, raw: String) {
        val records=runCatching { org.json.JSONArray(prefs.getString("retired:$key","[]")) }.getOrDefault(org.json.JSONArray())
        if((0 until records.length()).none { sameDocument(records.optString(it),raw) }){
            records.put(raw);prefs.edit().putString("retired:$key",records.toString()).commit()
        }
    }
    private fun retireBackup(key: String, keep: String? = null) {
        val raw=prefs.getString("backup:$key",null) ?: return
        if(keep==null||!sameDocument(raw,keep))rememberRetired(key,raw)
        prefs.edit().remove("backup:$key").remove("backup-hash:$key").remove("backup-status:$key").commit()
    }
    private fun normalizeDatabase(key: String) {
        val link=linkedKey(key)
        val primary=if(link.isNotBlank())prefs.getString("reader:$link",null) else prefs.getString("owner:$key",null)
        if(primary!=null)retireBackup(key,primary)
    }
    private fun databaseName(raw: String): String = runCatching {
        contentResolver.query(Uri.parse(raw),arrayOf(android.provider.OpenableColumns.DISPLAY_NAME),null,null,null)?.use {
            if(it.moveToFirst())it.getString(0) else null
        }
    }.getOrNull() ?: "Fichier JSON"
    private fun databaseCandidates(key: String): org.json.JSONArray {
        val local=snapshot(key,true) ?: return org.json.JSONArray()
        val name=JSONObject(local).getString("name")
        val active=activeDatabase(key)
        val verifiedActive=active?.let { raw -> runCatching { SharedCardMerge.equivalent(local,readProfile(Uri.parse(raw))) }.getOrDefault(false) } ?: false
        val retired=runCatching { org.json.JSONArray(prefs.getString("retired:$key","[]")) }.getOrDefault(org.json.JSONArray())
        val known=(0 until retired.length()).map { retired.optString(it) }.filter { it.isNotBlank() }
        val candidates=(known+contentResolver.persistedUriPermissions.filter { it.isReadPermission }.map { it.uri.toString() })
            .distinctBy { documentIdentity(it) }
        val result=org.json.JSONArray()
        for(raw in candidates){
            if((active!=null&&sameDocument(raw,active))||activeDocument(raw))continue
            val wasRetired=known.any { sameDocument(it,raw) }
            val remote=runCatching { readProfile(Uri.parse(raw)) }.getOrNull()
            if(remote==null){if(wasRetired)result.put(JSONObject().put("uri",raw).put("name",databaseName(raw)).put("state","Ancienne liaison · fichier inaccessible").put("deletable",false));continue}
            val data=runCatching { JSONObject(remote) }.getOrNull() ?: continue
            if(data.optInt("version")!=1||data.optJSONArray("cards")==null)continue
            if(!wasRetired&&data.optString("name")!=name)continue
            val exact=runCatching { SharedCardMerge.equivalent(local,remote) }.getOrDefault(false)
            // Do not propose automatic deletion of divergent or previously shared files.
            val safe=verifiedActive&&wasRetired&&exact&&!data.has("sharingEditable")&&writeGrant(Uri.parse(raw))
            result.put(JSONObject().put("uri",raw).put("name",databaseName(raw)).put("count",data.getJSONArray("cards").length())
                .put("state",if(exact)"Copie identique" else "Contenu différent · à vérifier")
                .put("deletable",safe))
        }
        return result
    }
    private fun sendDatabaseInventory(key: String) {
        val raw=activeDatabase(key)
        val result=runCatching { databaseCandidates(key) }.getOrElse { org.json.JSONArray() }
        event("database-inventory",key,JSONObject().put("active",raw?.let { databaseName(it) } ?: "Aucun fichier configuré").put("candidates",result).toString())
    }
    private fun backupStatus(key: String): String {
        if(prefs.contains("owner:$key")||linkedKey(key).isNotBlank())return "Base partagée active · sauvegarde séparée inactive"
        if (prefs.getString("backup:$key", null) == null) return "Non configurée"
        return prefs.getString("backup-status:$key", "Sauvegarde à vérifier") ?: "Sauvegarde à vérifier"
    }
    private fun backupNow(key: String) {
        normalizeDatabase(key)
        if(prefs.contains("owner:$key")||linkedKey(key).isNotBlank())return
        val raw = prefs.getString("backup:$key", null) ?: return
        val text = snapshot(key) ?: return
        val hash = digest(text)
        val old = prefs.getString("backup-hash:$key", null)
        if (hash == old && backupStatus(key).startsWith("Enregistrée")) return
        val ok = runCatching {
            val uri = Uri.parse(raw)
            check(digest(readProfile(uri)) == old)
            writeProfile(uri, text)
            check(digest(readProfile(uri)) == hash)
            prefs.edit().putString("backup-hash:$key", hash).apply()
        }.isSuccess
        prefs.edit().putString("backup-status:$key", if (ok) "Enregistrée auprès du fournisseur de fichiers" else "À réessayer : fichier indisponible ou modifié ailleurs. Copie locale conservée.").apply()
        event("backup-status", key)
    }
    private val releaseIo = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val releaseBusy = java.util.concurrent.atomic.AtomicBoolean(false)
    private fun status(kind: String, text: String) = JSONObject().put("kind", kind).put("text", text).toString()
    private fun checkDriveStatus(key: String, linked: String) {
        io.execute {
            if(linked.isNotBlank()){
                normalizeDatabase(key)
                event("drive-check",key,sharedStatus(key,linked))
                return@execute
            }
            normalizeDatabase(key)
            if(prefs.contains("owner:$key")){event("drive-check",key,sharedStatus(key,""));return@execute}
            val raw = prefs.getString("backup:$key", null)
            if (raw == null) {
                event("drive-check", key, status("neutral", "Drive · Non configuré"))
                return@execute
            }
            val result = runCatching {
                val uri = Uri.parse(raw)
                val isDrive = uri.authority?.contains("com.google.android.apps.docs") == true
                val label = if (isDrive) "Drive" else "Sauvegarde"
                if (linked.isNotBlank()) {
                    readProfile(uri)
                    status("neutral", "$label · Profil partagé accessible")
                } else {
                    val local = checkNotNull(snapshot(key))
                    val remote = readProfile(uri)
                    if (digest(remote) != digest(local)) {
                        if (digest(remote) == prefs.getString("backup-hash:$key", null)) {
                            writeProfile(uri, local)
                            check(digest(readProfile(uri)) == digest(local))
                            prefs.edit().putString("backup-hash:$key", digest(local))
                                .putString("backup-status:$key", "Enregistrée auprès du fournisseur de fichiers").apply()
                            status("ok", "$label · Copie vérifiée")
                        } else status("error", "$label · Conflit à vérifier")
                    } else status("ok", "$label · Copie vérifiée")
                }
            }.getOrElse { status("error", "Drive · Non vérifiable") }
            event("drive-check", key, result)
        }
    }
    @Suppress("DEPRECATION")
    private fun checkRelease() {
        if (!releaseBusy.compareAndSet(false, true)) return
        releaseIo.execute {
            try {
                val info = packageManager.getPackageInfo(packageName, 0)
                val installed = if (android.os.Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
                val installedName = info.versionName.orEmpty().removeSuffix("-debug")
                val conn = java.net.URL("https://api.github.com/repos/TheDwarfy01/mes-cartes-fidelite/releases/latest").openConnection() as java.net.HttpURLConnection
                val result = try {
                    conn.connectTimeout = 8000
                    conn.readTimeout = 8000
                    conn.instanceFollowRedirects = false
                    conn.useCaches = false
                    conn.setRequestProperty("Cache-Control", "no-cache")
                    conn.setRequestProperty("Accept", "application/vnd.github+json")
                    conn.setRequestProperty("User-Agent", "MesCartesFidelite/" + installedName)
                    check(conn.responseCode == 200)
                    val payload = conn.inputStream.bufferedReader().use { it.readText() }
                    val release = JSONObject(payload)
                    check(!release.optBoolean("draft") && !release.optBoolean("prerelease"))
                    val assets = release.getJSONArray("assets")
                    check((0 until assets.length()).any { val asset = assets.getJSONObject(it); asset.optLong("size") > 0 && asset.optString("name") in setOf("Mes-Cartes-Fidelite.apk","Cartes-Fidelite-Famille-test.apk") })
                    val tag = release.optString("tag_name")
                    val published = if (tag == "test-46277571390") 2L else
                        Regex("versionCode:([0-9]+)").find(release.optString("body"))?.groupValues?.get(1)?.toLongOrNull()
                    checkNotNull(published)
                    when {
                        published > installed -> status("available", "Version · Mise à jour disponible")
                        published == installed -> status("ok", "Version · À jour ($installedName)")
                        else -> status("neutral", "Version · Installation plus récente ($installedName)")
                    }
                } finally { conn.disconnect() }
                event("release-check", result)
            } catch (_: Exception) {
                event("release-check", status("error", "Version · Vérification impossible"))
            } finally { releaseBusy.set(false) }
        }
    }
    private fun retryBackups() = io.execute {
        prefs.all.keys.filter { it.startsWith("backup:") }.forEach { backupNow(it.removePrefix("backup:")) }
        val profiles = runCatching { JSONObject(prefs.getString("data","{}") ?: "{}").getJSONArray("profiles") }.getOrNull()
        if(profiles!=null)for(i in 0 until profiles.length()){
            val p=profiles.getJSONObject(i);val key=p.optString("id");val link=p.optString("link")
            if(link.isNotBlank()||prefs.contains("owner:$key"))event("drive-check",key,sharedStatus(key,link))
        }
    }
    private val backup = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val key = prefs.getString("backup-pending", null)
        prefs.edit().remove("backup-pending").apply()
        if (uri != null && key != null) io.execute {
            runCatching {
                check(!prefs.contains("owner:$key")&&linkedKey(key).isBlank()&&activeDatabase(key)==null)
                check(!activeDocument(uri.toString()))
                val text = checkNotNull(snapshot(key))
                contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                writeProfile(uri, text)
                check(digest(readProfile(uri)) == digest(text))
                prefs.edit().putString("backup:$key", uri.toString())
                    .putString("backup-hash:$key", digest(text))
                    .putString("backup-status:$key", "Enregistrée auprès du fournisseur de fichiers").commit()
            }.onSuccess { event("backup-configured", key);sendDatabaseInventory(key) }
             .onFailure { event("notice", "Sauvegarde non configurée. Vérifie l’emplacement et réessaie.") }
        }
    }
    private val import = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val linked = prefs.getBoolean("openShared", false)
        prefs.edit().remove("openShared").apply()
        if (uri != null) io.execute {
            runCatching {
                val text = readProfile(uri)
                if (linked) {
                    runCatching { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION) }
                        .getOrElse { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
                    val key = java.util.UUID.nameUUIDFromBytes(uri.toString().toByteArray()).toString()
                    prefs.edit().putString("reader:$key",uri.toString()).apply()
                    event("linked",text,key)
                } else event("imported",text)
            }.onFailure { event("notice","Impossible de lire le fichier du profil.") }
        }
    }
    private fun event(name: String, vararg args: String) = runOnUiThread {
        if (::web.isInitialized) web.evaluateJavascript("window.walletEvent?.(" + (listOf(name) + args).joinToString(",") { JSONObject.quote(it) } + ")", null)
    }
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        if (android.os.Build.VERSION.SDK_INT >= 33) web.settings.isAlgorithmicDarkeningAllowed = false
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
                        "svg" -> "image/svg+xml"
                        else -> "application/octet-stream"
                    }
                    runCatching { assets.open(path) }.getOrNull()?.let { return WebResourceResponse(type, null, it) }
                }
                return WebResourceResponse("text/plain", "UTF-8", 404, "Missing", emptyMap(), null)
            }
        }
        web.addJavascriptInterface(Bridge(), "Wallet")
        WindowCompat.setDecorFitsSystemWindows(window, false)
        safeRoot = FrameLayout(this)
        safeRoot.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        // Shrink the actual native WebView, not just its HTML content.
        // Margins are in physical pixels; the WebView then lays out CSS in its own safe viewport.
        fun fitWebView(insets: WindowInsetsCompat) {
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            val p = web.layoutParams as FrameLayout.LayoutParams
            if (p.leftMargin != safe.left || p.topMargin != safe.top ||
                p.rightMargin != safe.right || p.bottomMargin != safe.bottom) {
                p.setMargins(safe.left, safe.top, safe.right, safe.bottom)
                web.layoutParams = p
            }
        }
        ViewCompat.setOnApplyWindowInsetsListener(safeRoot) { _, insets ->
            fitWebView(insets)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(safeRoot)
        safeRoot.post {
            ViewCompat.getRootWindowInsets(safeRoot)?.let { fitWebView(it) }
            ViewCompat.requestApplyInsets(safeRoot)
        }
        applyTheme(runCatching { JSONObject(prefs.getString("data", "{}") ?: "{}").optString("theme", "system") }.getOrDefault("system"))
        web.loadUrl("https://wallet.invalid/index.html")
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { web.evaluateJavascript("window.goBack?.()", null) }
        })
    }
    override fun onPause() {
        shoppingActivityResumed = false
        // Keep the bound inference alive while the Activity is paused. Only release an idle model.
        if (shoppingInferenceId == null) releaseShoppingInference()
        shoppingVoiceEpoch++
        runCatching { shoppingRecognizer?.cancel(); shoppingRecognizer?.destroy() }
        shoppingRecognizer = null
        shoppingSpeech?.stop()
        super.onPause()
    }
    override fun onResume() {
        super.onResume()
        shoppingActivityResumed = true
        checkShoppingModelUpdate(false)
        retryBackups()
        event("resume-check")
    }
    internal fun isDriveFileLink(link: String): Boolean {
        val u = Uri.parse(link)
        return u.scheme == "https" && u.host == "drive.google.com" && u.userInfo == null &&
            u.port in listOf(-1,443) && link.length <= 500 && !link.any { it.isWhitespace() } &&
            (Regex("^/file/d/[A-Za-z0-9_-]+(?:/.*)?$").matches(u.path.orEmpty()) ||
                (u.path == "/open" && Regex("^[A-Za-z0-9_-]+$").matches(u.getQueryParameter("id").orEmpty())))
    }
    internal fun invitationIntent(profileName: String? = null, editable: Boolean = false, fileName: String? = null, driveLink: String = ""): Intent {
        val link = driveLink.trim()
        require(link.isEmpty() || isDriveFileLink(link))
        val text = buildString {
            append("Je t’invite à utiliser Fidélia – Cartes & Courses, pour retrouver tes cartes, tes bons d’achat et organiser tes courses.\n\n")
            append("Découvrir l’application Android : https://thedwarfy01.github.io/mes-cartes-fidelite/\n")
            append("Télécharger le dernier APK : https://github.com/TheDwarfy01/mes-cartes-fidelite/releases/latest/download/Mes-Cartes-Fidelite.apk")
            if (profileName != null) {
                append("\n\nProfil partagé : ").append(profileName.take(100))
                append("\nMode prévu : ").append(if (editable) "lecture et modification" else "lecture seule")
                if (!fileName.isNullOrBlank()) append("\nFichier à sélectionner : ").append(fileName.take(180))
                if (link.isNotEmpty()) append("\nLien vers le fichier Drive : ").append(link)
                append("\nDans l’application, ouvre Partage, puis Ouvrir le profil d’une autre personne, et sélectionne le fichier JSON dans Google Drive.")
                append("\nLes droits effectifs dépendent de l’accès accordé dans Google Drive ; ce message ne donne pas d’autorisation.")
            }
        }
        return Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, "Invitation – Fidélia")
            putExtra(Intent.EXTRA_TEXT, text)
        }
    }
    inner class Bridge {
        @JavascriptInterface fun openShoppingSource(url: String) = runOnUiThread {
            if (url.matches(Regex("https://fr\\.(wikipedia|wikibooks)\\.org/\\?curid=[0-9]+"))) {
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                    .onFailure { event("notice","Impossible d’ouvrir la source.") }
            }
        }
        @JavascriptInterface fun shoppingAiConfigured(): Boolean = shoppingAi.configured()
        @JavascriptInterface fun shoppingAiRelease() = runOnUiThread { cancelShoppingInference() }
        @JavascriptInterface fun shoppingAiModel(): String = shoppingAi.installedRevision()?.variant.orEmpty()
        @JavascriptInterface fun shoppingAiDownloadStatus(): String = ShoppingModelDownloadService.status(applicationContext)
        @JavascriptInterface fun shoppingAiDownloadActive(): Boolean = ShoppingModelDownloadService.isActive()
        @JavascriptInterface fun shoppingAiSettings() = runOnUiThread { configureShoppingAi() }
        @JavascriptInterface fun shoppingAiManage() = runOnUiThread { manageShoppingAi() }
        @JavascriptInterface fun shoppingAiModify() = runOnUiThread { modifyShoppingModel() }
        @JavascriptInterface fun shoppingAiChoose() = runOnUiThread { if (shoppingModelActionAllowed()) chooseShoppingModel() }
        @JavascriptInterface fun shoppingAiDelete() = runOnUiThread { deleteShoppingModel() }
        @JavascriptInterface fun shoppingAiAsk(id: String, data: String) = runOnUiThread {
            if(data.length > 16000) { event("shopping-ai-error",id,"Demande trop longue."); return@runOnUiThread }
            startShoppingInference(id,data)
        }
        @JavascriptInterface fun shoppingVoiceInput() = runOnUiThread { listenShoppingOffline() }
        @JavascriptInterface fun shoppingStopListening() = runOnUiThread {
            runCatching { shoppingRecognizer?.cancel(); shoppingRecognizer?.destroy() }
            shoppingRecognizer = null
        }
        @JavascriptInterface fun shoppingStopVoice() = runOnUiThread {
            shoppingVoiceEpoch++
            runCatching { shoppingRecognizer?.cancel(); shoppingRecognizer?.destroy() }
            shoppingRecognizer = null
            shoppingSpeech?.stop()
        }
        @JavascriptInterface fun shoppingSpeak(text: String) = speakShopping(text, 1.0f)
        @JavascriptInterface fun shoppingSpeakSlow(text: String) = speakShopping(text, 0.8f)
        private fun speakShopping(text: String, rate: Float) = runOnUiThread {
            if (isDestroyed || !shoppingActivityResumed) return@runOnUiThread
            runCatching { shoppingRecognizer?.cancel(); shoppingRecognizer?.destroy() }
            shoppingRecognizer = null
            val epoch = ++shoppingVoiceEpoch
            val utterance = "shopping-ai-$epoch"
            fun speak() {
                if (epoch != shoppingVoiceEpoch || isDestroyed || !shoppingActivityResumed) return
                val speech = shoppingSpeech ?: return
                speech.setOnUtteranceProgressListener(object : android.speech.tts.UtteranceProgressListener() {
                    override fun onStart(id: String?) { runOnUiThread { if (epoch == shoppingVoiceEpoch) event("shopping-ai-voice-state","Je te réponds…") } }
                    override fun onRangeStart(id: String?, start: Int, end: Int, frame: Int) { runOnUiThread {
                        if (id == utterance && epoch == shoppingVoiceEpoch && shoppingActivityResumed && !isDestroyed)
                            event("shopping-ai-voice-range", end.toString())
                    } }
                    override fun onDone(id: String?) { runOnUiThread {
                        if (id == utterance && epoch == shoppingVoiceEpoch && shoppingActivityResumed && !isDestroyed)
                            event("shopping-ai-voice-done")
                    } }
                    override fun onError(id: String?) { runOnUiThread {
                        if (epoch == shoppingVoiceEpoch && !isDestroyed) event("shopping-ai-voice-state","Lecture vocale indisponible. Lis la réponse ou appuie sur Parler.")
                    } }
                })
                speech.setSpeechRate(rate)
                val limit = minOf(3500,android.speech.tts.TextToSpeech.getMaxSpeechInputLength())
                if (speech.speak(text.take(limit),android.speech.tts.TextToSpeech.QUEUE_FLUSH,null,utterance) == android.speech.tts.TextToSpeech.ERROR)
                    event("shopping-ai-voice-state","Lecture vocale indisponible. Appuie sur le frigo pour reprendre.")
            }
            if (shoppingSpeechReady) speak()
            else {
                shoppingSpeech?.shutdown()
                shoppingSpeech = android.speech.tts.TextToSpeech(this@MainActivity) { status -> runOnUiThread {
                    if (epoch != shoppingVoiceEpoch || isDestroyed) return@runOnUiThread
                    if (status == android.speech.tts.TextToSpeech.SUCCESS) {
                        val voice = shoppingSpeech?.voices?.filter { it.locale.language == "fr" && !it.isNetworkConnectionRequired }
                            ?.maxByOrNull { it.quality }
                        shoppingSpeechReady = voice != null && shoppingSpeech?.setVoice(voice) == android.speech.tts.TextToSpeech.SUCCESS
                        if (shoppingSpeechReady) speak() else event("shopping-ai-voice-state","Voix française hors connexion indisponible. Appuie sur le frigo pour reprendre.")
                    } else event("shopping-ai-voice-state","Lecture vocale indisponible. Appuie sur le frigo pour reprendre.")
                } }
            }
        }
        @JavascriptInterface fun detectCountry(key: String, askPermission: Boolean) = runOnUiThread {
            if (key.isBlank() || key.length > 100) return@runOnUiThread
            if (countryRequest != null) { event("country-error",key,"Détection déjà en cours."); return@runOnUiThread }
            countryRequest = key
            if (hasLocationPermission()) locateCountry()
            else if (askPermission) countryPermission.launch(android.Manifest.permission.ACCESS_COARSE_LOCATION)
            else finishCountry("", "Autorise la localisation ou sélectionne un pays.")
        }
        @JavascriptInterface fun findNearby() = runOnUiThread {
            if (nearbyBusy) return@runOnUiThread
            val cached = nearbyLastResult
            if (cached != null && android.os.SystemClock.elapsedRealtime()-nearbyLastRequest < 15000L) {
                event("nearby-result",cached); return@runOnUiThread
            }
            nearbyLastResult=null
            nearbyBusy = true
            if (hasLocationPermission()) locateNearby() else nearbyPermission.launch(locationPermissions)
        }
        @JavascriptInterface fun openInvitationDrive() = runOnUiThread {
            val uri = Uri.parse("https://drive.google.com/drive/my-drive")
            val intent = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
            runCatching { startActivity(Intent(intent).setPackage("com.google.android.apps.docs")) }
                .recoverCatching { startActivity(intent) }
                .onFailure { event("notice","Impossible d’ouvrir Google Drive.") }
        }
        @JavascriptInterface fun pasteInvitationLink(key: String) = runOnUiThread {
            if (!prefs.contains("owner:$key")) return@runOnUiThread
            val clipboard = getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
            val clip = clipboard.primaryClip
            val value = if (clip != null && clip.itemCount > 0) clip.getItemAt(0).text?.toString()?.trim().orEmpty() else ""
            if (isDriveFileLink(value)) event("invitation-link",key,value)
            else event("notice","Copie d’abord le lien du fichier partagé dans Google Drive.")
        }
        @JavascriptInterface fun openInvitationLink(link: String) = runOnUiThread {
            val value = link.trim()
            if (!isDriveFileLink(value)) {
                event("notice","Sélectionne un lien valide vers un fichier Google Drive.")
                return@runOnUiThread
            }
            runCatching { startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(value)).addCategory(Intent.CATEGORY_BROWSABLE)) }
                .onFailure { event("notice","Impossible d’ouvrir le lien Drive.") }
        }
        @JavascriptInterface fun shareInvitation(key: String, driveLink: String) = runOnUiThread {
            runCatching {
                val intent = if (key.isBlank()) invitationIntent() else {
                    val raw = checkNotNull(prefs.getString("owner:$key",null))
                    val profile = JSONObject(checkNotNull(snapshot(key)))
                    val name = profile.getString("name")
                    val display = runCatching {
                        contentResolver.query(Uri.parse(raw), arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                            if (it.moveToFirst()) it.getString(0) else null
                        }
                    }.getOrNull()
                    invitationIntent(name,prefs.getBoolean("share-edit:$key",false),display,driveLink)
                }
                startActivity(Intent.createChooser(intent,"Envoyer l’invitation"))
            }.onFailure { event("notice","Invitation impossible : vérifie le lien Drive ou crée d’abord le fichier partagé.") }
        }
        @JavascriptInterface fun checkDrive(key: String, linked: String) = checkDriveStatus(key, linked)
        @JavascriptInterface fun checkLatestVersion() = checkRelease()
        @JavascriptInterface fun configureBackup(key: String, data: String) = runOnUiThread {
            if (snapshot(key) == null) return@runOnUiThread
            normalizeDatabase(key)
            if(prefs.contains("owner:$key")){checkDriveStatus(key,"");event("notice","La base partagée existante est utilisée.");return@runOnUiThread}
            if(prefs.contains("backup:$key")){io.execute{backupNow(key);event("notice",backupStatus(key))};return@runOnUiThread}
            prefs.edit().putString("backup-pending", key).apply()
            backup.launch("sauvegarde-fidelite.json")
        }
        @JavascriptInterface fun backupStatus(key: String): String = this@MainActivity.backupStatus(key)
        @JavascriptInterface fun retryBackup(key: String) { io.execute { backupNow(key) } }
        @JavascriptInterface fun disableBackup(key: String) {
            io.execute { retireBackup(key);event("backup-status",key) }
        }
        @JavascriptInterface fun databaseInventory(key: String) {
            io.execute {
                normalizeDatabase(key)
                sendDatabaseInventory(key)
            }
        }
        @JavascriptInterface fun deleteRetiredDatabase(key: String, raw: String) {
            io.execute {
                val result=runCatching {
                    normalizeDatabase(key)
                    val list=databaseCandidates(key)
                    check((0 until list.length()).any { val c=list.getJSONObject(it);c.optString("uri")==raw&&c.optBoolean("deletable") })
                    check(!activeDocument(raw))
                    check(android.provider.DocumentsContract.deleteDocument(contentResolver,Uri.parse(raw)))
                    val old=org.json.JSONArray(prefs.getString("retired:$key","[]"))
                    val next=org.json.JSONArray();for(i in 0 until old.length())if(!sameDocument(old.optString(i),raw))next.put(old.getString(i))
                    prefs.edit().putString("retired:$key",next.toString()).commit()
                }
                event("notice",if(result.isSuccess)"Ancienne copie supprimée." else "Suppression non autorisée ou fichier différent. Aucune base active modifiée.")
                databaseInventory(key)
            }
        }
        @JavascriptInterface fun setTheme(theme: String) = runOnUiThread { applyTheme(theme) }
        @JavascriptInterface fun systemDark(): Boolean =
            (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        @JavascriptInterface fun installedVersion(): String =
            packageManager.getPackageInfo(packageName, 0).versionName.orEmpty().removeSuffix("-debug")
        @JavascriptInterface fun load(): String = prefs.getString("data", "") ?: ""
        @JavascriptInterface fun save(data: String): Boolean {
            val ok = prefs.edit().putString("data", data).commit()
            if (ok) retryBackups()
            return ok
        }
        @JavascriptInterface fun close() = runOnUiThread { finish() }
        @JavascriptInterface fun scanCode() = runOnUiThread {
            scan.launch(ScanOptions().setPrompt("Cadrez le code de la carte").setBeepEnabled(false).setOrientationLocked(false))
        }
        @JavascriptInterface fun exportAll(data: String) = runOnUiThread {
            if (data.toByteArray().size > 2_000_000) {
                event("notice", "Sauvegarde trop volumineuse. Exporte les profils séparément.")
                return@runOnUiThread
            }
            prefs.edit().putString("pending", data).remove("pendingOwner").apply()
            export.launch("mes-cartes-sauvegarde-complete.json")
        }
        @JavascriptInterface fun exportProfile(data: String) = runOnUiThread {
            prefs.edit().putString("pending", data).remove("pendingOwner").apply()
            export.launch("profil-fidelite.json")
        }
        @JavascriptInterface fun importProfile() = runOnUiThread {
            prefs.edit().remove("openShared").apply()
            import.launch(shareTypes)
        }
        @JavascriptInterface fun linkProfile() = runOnUiThread {
            prefs.edit().putBoolean("openShared",true).apply()
            import.launch(shareTypes)
        }
        @JavascriptInterface fun canEditShared(link: String): Boolean =
            prefs.getBoolean("reader-edit:$link",false) &&
                (prefs.getString("reader:$link",null)?.let { writeGrant(Uri.parse(it)) } ?: false)
        @JavascriptInterface fun sharedPolicy(key: String): Boolean = prefs.getBoolean("share-edit:$key",false)
        @JavascriptInterface fun hasSharedFile(key: String): Boolean = prefs.contains("owner:$key")
        @JavascriptInterface fun acceptNewShared(key: String, link: String, remote: String, data: String): Boolean {
            if(!prefs.contains("reader:$link"))return false
            if(!prefs.edit().putString("data",data).commit())return false
            normalizeDatabase(key)
            val local=snapshot(key,true) ?: return false
            return prefs.edit().putString("sync-remote:reader:$link",digest(remote))
                .putString("sync-local:reader:$link",digest(local)).putString("sync-base:reader:$link",remote)
                .putBoolean("reader-edit:$link",remotePolicy(remote)).commit()
        }
        @JavascriptInterface fun acceptShared(key: String, remote: String, expected: String, data: String): Boolean {
            if(snapshot(key,true)!=expected)return false
            val link=linkedKey(key)
            val namespace=if(link.isBlank())"owner:$key" else "reader:$link"
            if(!prefs.edit().putString("data",data).commit())return false
            val local=snapshot(key,true) ?: return false
            return prefs.edit().putString("sync-remote:$namespace",digest(remote))
                .putString("sync-local:$namespace",digest(local)).putString("sync-base:$namespace",remote).commit()
        }
        @JavascriptInterface fun refreshFamily(link: String) {
            io.execute {
                val profiles=runCatching { JSONObject(prefs.getString("data","{}") ?: "{}").getJSONArray("profiles") }.getOrNull() ?: return@execute
                for(i in 0 until profiles.length()){
                    val p=profiles.getJSONObject(i)
                    if(p.optString("link")==link){
                        val key=p.getString("id");val result=sharedStatus(key,link)
                        event("drive-check",key,result);event("notice",JSONObject(result).optString("text"));break
                    }
                }
            }
        }
        @JavascriptInterface fun publishFamily(key: String, data: String, editable: Boolean) = runOnUiThread {
            val local=snapshot(key) ?: return@runOnUiThread
            prefs.edit().putBoolean("share-edit:$key",editable).apply()
            if(!prefs.contains("owner:$key")){
                val existing=prefs.getString("backup:$key",null)
                if(existing!=null){
                    io.execute {
                        val result=runCatching {
                            val uri=Uri.parse(existing);val current=checkNotNull(snapshot(key));val remote=readProfile(uri)
                            check(writeGrant(uri));check(digest(remote)==prefs.getString("backup-hash:$key",null)||SharedCardMerge.equivalent(current,remote))
                            val next=sharedFile(current,editable);check(digest(readProfile(uri))==digest(remote));writeProfile(uri,next);check(digest(readProfile(uri))==digest(next))
                            check(prefs.edit().putString("owner:$key",existing).putString("hash:$key",digest(next)).putString("sync-remote:owner:$key",digest(next)).putString("sync-local:owner:$key",digest(current)).putString("sync-base:owner:$key",next).commit())
                            retireBackup(key,existing)
                        }
                        event("notice",if(result.isSuccess)"Base existante réutilisée pour le partage." else "Base existante à vérifier. Aucune nouvelle base créée.")
                        event("backup-status",key);sendDatabaseInventory(key);checkDriveStatus(key,"")
                    };return@runOnUiThread
                }
                prefs.edit().putString("pending",sharedFile(local,editable)).putString("pendingOwner",key).apply()
                export.launch("profil-partage-fidelite.json")
            }else io.execute {
                val result=sharedStatus(key,"")
                event("drive-check",key,result);event("notice",JSONObject(result).optString("text"))
            }
        }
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
