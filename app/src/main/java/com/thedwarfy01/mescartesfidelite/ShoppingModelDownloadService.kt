package com.thedwarfy01.mescartesfidelite

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.IBinder
import android.os.PowerManager
import java.io.File

/** The model transfer belongs to the service, not to an Activity or WebView. */
class ShoppingModelDownloadService : Service() {
    companion object {
        private const val CHANNEL = "shopping_model_download"
        private const val RESULT_CHANNEL = "shopping_model_result"
        private const val NOTIFICATION_ID = 4211
        private const val RESULT_ID = 4212
        private const val RUNNING_PREFIX = "Téléchargement en arrière-plan"
        @Volatile private var active = false
        @Volatile private var liveStatus = ""
        private fun prefs(context: Context) = context.getSharedPreferences("shopping_model_download", Context.MODE_PRIVATE)
        fun isActive() = active
        fun clearStatus(context: Context) {
            if (!active) {
                liveStatus = ""
                prefs(context).edit().remove("status").apply()
                context.getSystemService(NotificationManager::class.java).cancel(RESULT_ID)
            }
        }
        fun status(context: Context): String {
            if (active) return liveStatus
            val stored = prefs(context).getString("status", "").orEmpty()
            if (stored.startsWith(RUNNING_PREFIX)) {
                // A killed process cannot execute finally; discard the abandoned file on return.
                val partial = File(context.noBackupFilesDir, "shopping-model/download.part")
                val cleaned = !partial.exists() || partial.delete()
                val message = if (cleaned) "Téléchargement interrompu. Fichier incomplet supprimé. Relance l’installation."
                    else "Téléchargement interrompu. Impossible de supprimer le fichier incomplet."
                prefs(context).edit().putString("status", message).apply()
                return message
            }
            return stored
        }
        @Synchronized internal fun request(context: Context, target: ShoppingAssistant.ModelRevision? = null, force: Boolean = false) {
            if (active) return
            status(context)
            liveStatus = "$RUNNING_PREFIX : 0 %"
            active = true
            prefs(context).edit().putString("status", liveStatus).apply()
            try {
                context.startForegroundService(Intent(context, ShoppingModelDownloadService::class.java)
                    .putExtra("revision",target?.json()).putExtra("force",force))
            } catch (e: Exception) {
                val message = "Impossible de démarrer le téléchargement."
                prefs(context).edit().putString("status", message).apply()
                active = false
                throw e
            }
        }
    }

    private var worker: Thread? = null
    private val notifications by lazy { getSystemService(NotificationManager::class.java) }
    override fun onBind(intent: Intent?): IBinder? = null

    private fun openApp(): PendingIntent = PendingIntent.getActivity(this, 0,
        Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    private fun notification(message: String, percent: Int? = null): Notification {
        val builder = Notification.Builder(this, if (percent == null) RESULT_CHANNEL else CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Fidélia · Gemma 4")
            .setContentText(message)
            .setStyle(Notification.BigTextStyle().bigText(message))
            .setContentIntent(openApp())
            .setOnlyAlertOnce(true)
            .setOngoing(percent != null)
            .setAutoCancel(percent == null)
        if (percent != null) builder.setProgress(100, percent, false)
        return builder.build()
    }

    @SuppressLint("MissingPermission")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (worker != null) return START_NOT_STICKY
        notifications.createNotificationChannel(NotificationChannel(CHANNEL, "Téléchargement de l’IA", NotificationManager.IMPORTANCE_LOW))
        notifications.createNotificationChannel(NotificationChannel(RESULT_CHANNEL, "Résultat de l’installation de l’IA", NotificationManager.IMPORTANCE_DEFAULT))
        notifications.cancel(RESULT_ID)
        startForeground(NOTIFICATION_ID, notification("Téléchargement du modèle IA…", 0))
        active = true
        worker = Thread({
            var result = "Téléchargement interrompu ou indisponible. Relance l’installation, de préférence en Wi-Fi."
            val wakeLock = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MesCartesFidelite:GemmaDownload")
            try {
                wakeLock.acquire(6 * 60 * 60 * 1000L)
                val assistant = ShoppingAssistant(applicationContext)
                val target = intent?.getStringExtra("revision")?.let { assistant.parseRevision(it) } ?: assistant.initialRevision()
                assistant.download({ percent ->
                    liveStatus = if (percent == 100) "$RUNNING_PREFIX : vérification terminée"
                        else "$RUNNING_PREFIX : $percent %"
                    runCatching { notifications.notify(NOTIFICATION_ID, notification(liveStatus, percent)) }
                }, target, intent?.getBooleanExtra("force",false) == true)
                result = "Gemma 4 ${target.variant} installé et vérifié. L’IA est prête hors connexion."
            } catch (e: Exception) {
                result = when (e.message) {
                    "SPACE" -> "Espace libre insuffisant. Prévois au moins 4,5 Go libres."
                    "HASH", "SIZE" -> "Intégrité du modèle non confirmée. Téléchargement rejeté."
                    "CLEANUP" -> "Impossible de supprimer le fichier incomplet. Vérifie le stockage."
                    "COMPATIBILITY" -> "Nouvelle révision incompatible avec le moteur actuel. L’ancien modèle est conservé."
                    else -> result
                }
            } finally {
                val partial = File(noBackupFilesDir, "shopping-model/download.part")
                if (partial.exists() && !partial.delete()) result = "Impossible de supprimer le fichier incomplet. Vérifie le stockage."
                if (wakeLock.isHeld) wakeLock.release()
                prefs(this).edit().putString("status", result).commit()
                stopForeground(STOP_FOREGROUND_REMOVE)
                runCatching { notifications.notify(RESULT_ID, notification(result)) }
                active = false
                stopSelf()
            }
        }, "gemma-model-download").also { it.start() }
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        worker?.interrupt()
        stopSelf()
    }

    override fun onDestroy() {
        worker?.interrupt()
        super.onDestroy()
    }
}
