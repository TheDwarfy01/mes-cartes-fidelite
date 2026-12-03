package com.thedwarfy01.mescartesfidelite

import android.app.Service
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** Native model failures must not take down the wallet or its WebView. */
internal class ShoppingInferenceService : Service() {
    companion object {
        const val ASK = 1
        const val RESULT = 2
        const val ERROR = 3
        const val PROGRESS = 4
    }
    private val worker = Executors.newSingleThreadExecutor()
    private val running = AtomicBoolean(false)
    private val assistant by lazy { ShoppingAssistant(applicationContext) }
    private val endpoint = Messenger(Handler(Looper.getMainLooper()) { message ->
        if (message.what != ASK) return@Handler false
        val reply = message.replyTo ?: return@Handler true
        val payload = message.data.getString("payload").orEmpty()
        if (!running.compareAndSet(false,true)) {
            respond(reply,ERROR,"Une réponse est déjà en cours.")
            return@Handler true
        }
        worker.execute {
            var code = RESULT
            var body = ""
            try {
                val manager = checkNotNull(getSystemService(android.app.ActivityManager::class.java))
                val memory = android.app.ActivityManager.MemoryInfo()
                manager.getMemoryInfo(memory)
                check(!memory.lowMemory) { "LOW_MEMORY" }
                body = assistant.ask(payload) { partial -> respond(reply,PROGRESS,partial) }
            } catch (e: OutOfMemoryError) {
                code = ERROR
                body = "Mémoire insuffisante pour Gemma. Essaie le modèle léger E2B dans les paramètres ou ferme les autres applications."
                android.util.Log.e("ShoppingInference","Model memory exhausted",e)
            } catch (e: Exception) {
                code = ERROR
                body = if (e.message == "LOW_MEMORY") "Mémoire insuffisante pour Gemma. Essaie le modèle léger E2B dans les paramètres ou ferme les autres applications."
                    else "Réponse locale indisponible. Réessaie ou reformule ta demande."
                android.util.Log.e("ShoppingInference","Model request failed",e)
            } finally {
                running.set(false)
            }
            respond(reply,code,body)
        }
        true
    })
    private fun respond(reply: Messenger, code: Int, body: String) {
        runCatching { reply.send(Message.obtain(null,code).apply {
            data = Bundle().apply { putString("body",body) }
        }) }
    }
    override fun onBind(intent: Intent?): IBinder = endpoint.binder
    override fun onDestroy() {
        // Release cached native memory when the client goes idle or leaves the assistant.
        val unfinished = running.get()
        if (!unfinished) runCatching { worker.execute { runCatching { assistant.releaseEngine() } } }
        worker.shutdown()
        super.onDestroy()
        if (unfinished) android.os.Process.killProcess(android.os.Process.myPid())
    }
}
