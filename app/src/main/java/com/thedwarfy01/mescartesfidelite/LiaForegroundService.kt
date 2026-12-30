package com.thedwarfy01.mescartesfidelite

import android.app.*
import android.content.*
import android.content.pm.ServiceInfo
import android.os.*
import android.speech.tts.TextToSpeech
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

/** Keeps an explicitly requested answer and its playback independent of the UI. */
internal class LiaForegroundService : Service() {
    companion object {
        val busy=AtomicBoolean(false)
        var listener: ((String,Array<out String>)->Unit)?=null
        private var instance:LiaForegroundService?=null
        private const val ASK="lia.ask"
        private const val SPEAK="lia.speak"
        private const val STOP="lia.stop"
        fun ask(c:Context,id:String,payload:String,profile:String):Boolean {
            if(!busy.compareAndSet(false,true))return false
            val ok=launch(c,Intent(c,LiaForegroundService::class.java).setAction(ASK)
                .putExtra("id",id).putExtra("payload",payload).putExtra("profile",profile))
            if(!ok)busy.set(false)
            return ok
        }
        fun speak(c:Context,text:String,rate:Float):Boolean {
            instance?.let { it.play(text,rate);return true }
            return launch(c,Intent(c,LiaForegroundService::class.java).setAction(SPEAK).putExtra("text",text).putExtra("rate",rate))
        }
        private fun launch(c:Context,i:Intent)=runCatching {
            androidx.core.content.ContextCompat.startForegroundService(c,i);true
        }.getOrDefault(false)
        fun stopSpeech(){instance?.let { it.suppressVoice=true;it.stopAudio();it.finishIfIdle() }}
        fun stopAll(){busy.set(false);instance?.cancel()}
        fun snapshot(c:Context):String {
            val r=runCatching { JSONObject(c.getSharedPreferences("lia_continuity",Context.MODE_PRIVATE).getString("job","{}")?:"{}") }.getOrDefault(JSONObject())
            if(r.optString("state")=="pending"&&!busy.get())r.put("state","shopping-ai-error").put("body","Analyse interrompue par Android.")
            return r.put("speaking",instance?.speaking==true).put("speech",instance?.speechText.orEmpty()).toString()
        }
    }
    private val handler=Handler(Looper.getMainLooper())
    private val prefs by lazy { getSharedPreferences("lia_continuity",MODE_PRIVATE) }
    private var connection:ServiceConnection?=null
    private var endpoint:Messenger?=null
    private var bound=false
    private var job:JSONObject?=null
    private var timeout:Runnable?=null
    private var idle:Runnable?=null
    private var partial=""
    private var suppressVoice=false
    private var speaking=false
    private var speechText=""
    private var tts:TextToSpeech?=null
    private var ready=false
    private var epoch=0
    private var wake:PowerManager.WakeLock?=null
    private fun emit(type:String,vararg args:String){listener?.invoke(type,args)}
    private fun persist(){job?.let { prefs.edit().putString("job",it.toString()).apply() }}
    override fun onCreate(){
        super.onCreate();instance=this
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("lia_active","Lia · conversation",NotificationManager.IMPORTANCE_LOW))
    }
    private fun foreground(label:String,audio:Boolean=false){
        val open=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop=PendingIntent.getService(this,1,Intent(this,LiaForegroundService::class.java).setAction(STOP),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n=Notification.Builder(this,"lia_active").setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Fidélia · Lia").setContentText(label)
            .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE)
            .addAction(android.R.drawable.ic_media_pause,"Arrêter",stop).build()
        if(Build.VERSION.SDK_INT>=34)startForeground(851,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or (if(audio)ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0))
        else if(Build.VERSION.SDK_INT>=29)startForeground(851,n,if(audio)ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK else 0)
        else startForeground(851,n)
        if(wake?.isHeld!=true)wake=getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"Fidelia:Lia").apply { setReferenceCounted(false);acquire(15*60*1000L) }
    }
    override fun onStartCommand(i:Intent?,flags:Int,startId:Int):Int{
        when(i?.action){
            STOP -> cancel()
            SPEAK -> play(i.getStringExtra("text").orEmpty(),i.getFloatExtra("rate",1f))
            ASK -> {
                if(!busy.get()){foreground("Demande annulée");finishIfIdle();return START_NOT_STICKY}
                idle?.let(handler::removeCallbacks);idle=null
                foreground("Préparation de la réponse",speaking)
                val id=i.getStringExtra("id").orEmpty();val payload=i.getStringExtra("payload").orEmpty()
                val request=runCatching { JSONObject(payload) }.getOrNull()
                if(request==null){busy.set(false);emit("shopping-ai-error",id,"Demande invalide.");finishIfIdle();return START_NOT_STICKY}
                partial="";suppressVoice=false
                job=JSONObject().put("id",id).put("profile",i.getStringExtra("profile").orEmpty()).put("request",request.optString("request"))
                    .put("intent",request.optString("intent")).put("voice",request.optBoolean("voiceMode")).put("started",System.currentTimeMillis()).put("state","pending")
                persist()
                if (request.optBoolean("voiceMode")) prepareVoice()
                // The selected response target is not a cancellation deadline.
                // Allow model initialization and long answers; explicit STOP remains available.
                timeout=Runnable { complete("shopping-ai-error","Le moteur IA ne répond plus. Réessaie.") }.also { handler.postDelayed(it,360_000L) }
                if(request.optString("provider")=="gemini"){
                    releaseModel()
                    val profile = i.getStringExtra("profile").orEmpty()
                    Thread {
                        val result=runCatching {
                            GeminiFree.ask(this,profile,payload) { preview ->
                                handler.post {
                                    if (job?.optString("id")==id && busy.get() && job?.optString("state")=="pending") {
                                        partial=preview
                                        emit("shopping-ai-progress",id,preview)
                                    }
                                }
                            }
                        }
                        handler.post {
                            if(job?.optString("id")==id && busy.get() && job?.optString("state")=="pending"){
                                result.onSuccess { complete("shopping-ai-result",it) }
                                    .onFailure { e -> complete("shopping-ai-error", if(e is IllegalStateException && listOf("Gemini","Quota","Accès","Modèle").any { e.message?.startsWith(it)==true }) e.message.orEmpty() else "Gemini ne répond pas ou la réponse est invalide. Réessaie ou choisis une autre IA gratuite.") }
                            }
                        }
                    }.start()
                    return START_NOT_STICKY
                }
                if(endpoint!=null)send(id,payload) else {
                    val link=object:ServiceConnection{
                        override fun onServiceConnected(n:ComponentName,b:IBinder){if(connection===this&&busy.get()){endpoint=Messenger(b);send(id,payload)}}
                        override fun onServiceDisconnected(n:ComponentName){if(connection===this)complete("shopping-ai-error","Moteur local arrêté.")}
                        override fun onBindingDied(n:ComponentName)=onServiceDisconnected(n)
                        override fun onNullBinding(n:ComponentName)=onServiceDisconnected(n)
                    }
                    connection=link
                    bound=runCatching { bindService(Intent(this,ShoppingInferenceService::class.java),link,BIND_AUTO_CREATE) }.getOrDefault(false)
                    if(!bound)complete("shopping-ai-error","Moteur local indisponible.")
                }
            }
        }
        return START_NOT_STICKY
    }
    private fun send(id:String,payload:String){
        val link=connection
        val reply=Messenger(Handler(Looper.getMainLooper()){m ->
            if(busy.get()&&connection===link&&job?.optString("id")==id){
                val body=m.data.getString("body").orEmpty()
                when(m.what){
                    ShoppingInferenceService.PROGRESS -> {partial=body;emit("shopping-ai-progress",id,body)}
                    ShoppingInferenceService.RESULT -> complete("shopping-ai-result",body)
                    ShoppingInferenceService.ERROR -> complete("shopping-ai-error",body)
                }
            };true
        })
        runCatching { checkNotNull(endpoint).send(Message.obtain(null,ShoppingInferenceService.ASK).apply {replyTo=reply;data=Bundle().apply{putString("payload",payload)}}) }
            .onFailure { complete("shopping-ai-error","Moteur local indisponible.") }
    }
    private fun releaseModel(){
        val link=connection;connection=null;endpoint=null
        if(bound&&link!=null)runCatching{unbindService(link)};bound=false
    }
    private fun complete(type:String,body:String,read:Boolean=true){
        val r=job?:return;if(r.optString("state")!="pending")return
        timeout?.let(handler::removeCallbacks);timeout=null;busy.set(false)
        if(type!="shopping-ai-result")releaseModel()
        r.put("state",type).put("body",body).put("partial",partial).put("ended",System.currentTimeMillis())
        val answer=if(type=="shopping-ai-result")runCatching{JSONObject(body).optString("answer")}.getOrDefault("") else ""
        val auto=read&&!suppressVoice&&r.optBoolean("voice")&&answer.isNotBlank()
        if(auto)play(answer,1f)
        r.put("autoRead",auto);persist()
        emit(type,r.optString("id"),body);finishIfIdle()
    }
    private var onVoiceReady: (() -> Unit)? = null
    private var voiceGeneration = 0
    private fun prepareVoice() {
        if (tts != null) return
        val generation = ++voiceGeneration
        tts = TextToSpeech(this) { status -> handler.post {
            if (generation != voiceGeneration) return@post
            val voice = if (status == TextToSpeech.SUCCESS) tts?.voices
                ?.filter { it.locale.language=="fr" && !it.isNetworkConnectionRequired }
                ?.maxByOrNull { it.quality } else null
            ready = voice != null && tts?.setVoice(voice) == TextToSpeech.SUCCESS
            if (!ready) { tts?.shutdown();tts=null }
            val resume = onVoiceReady
            onVoiceReady = null
            resume?.invoke()
        }}
    }
    private fun stopAudio(){onVoiceReady=null;epoch++;tts?.stop();speaking=false;speechText=""}
    private fun play(text:String,rate:Float){
        if(text.isBlank()){finishIfIdle();return}
        idle?.let(handler::removeCallbacks);idle=null
        stopAudio();speaking=true;speechText=text.take(20000)
        foreground("Lecture de la réponse",true)
        val token=epoch
        fun failed(){if(epoch!=token)return;stopAudio();emit("shopping-ai-voice-state","Lecture vocale indisponible.");finishIfIdle()}
        fun begin(){
            if(epoch!=token||!speaking)return
            val engine=tts?:return
            val limit=minOf(3000,TextToSpeech.getMaxSpeechInputLength())
            val parts=speechText.chunked(limit)
            var offset=0
            val offsets=parts.map { val old=offset;offset+=it.length;old }
            engine.setOnUtteranceProgressListener(object:android.speech.tts.UtteranceProgressListener(){
                override fun onStart(id:String?){handler.post { if(epoch==token)emit("shopping-ai-voice-state","Je te réponds…") }}
                override fun onRangeStart(id:String?,start:Int,end:Int,frame:Int){handler.post {
                    val index=id?.substringAfterLast('-')?.toIntOrNull()?:-1
                    if(epoch==token&&index in offsets.indices)emit("shopping-ai-voice-range",(offsets[index]+end).toString())
                }}
                override fun onDone(id:String?){handler.post {if(epoch==token&&id=="lia-$token-${parts.lastIndex}"){stopAudio();emit("shopping-ai-voice-done");finishIfIdle()}}}
                override fun onError(id:String?){handler.post{failed()}}
            })
            engine.setSpeechRate(rate)
            for((index,part) in parts.withIndex())if(engine.speak(part,if(index==0)TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD,null,"lia-$token-$index")==TextToSpeech.ERROR){failed();break}
        }
        if(ready)begin() else {
            onVoiceReady = { if(ready) begin() else failed() }
            prepareVoice()
        }
    }
    private fun cancel(){
        suppressVoice=true;stopAudio()
        if(job?.optString("state")=="pending")complete("shopping-ai-error","Analyse interrompue.",false)
        else {busy.set(false);releaseModel()}
        emit("shopping-ai-voice-done");finishIfIdle()
    }
    private fun finishIfIdle(){
        if(busy.get()||speaking)return
        if(wake?.isHeld==true)wake?.release();wake=null
        stopForeground(STOP_FOREGROUND_REMOVE)
        idle?.let(handler::removeCallbacks)
        // Keep the isolated model warm between questions; Android may reclaim it under memory pressure.
        idle=Runnable{if(!busy.get()&&!speaking){releaseModel();stopSelf()}}.also{handler.postDelayed(it,180_000L)}
    }
    override fun onBind(i:Intent?):IBinder?=null
    override fun onDestroy(){
        handler.removeCallbacksAndMessages(null);releaseModel();stopAudio();voiceGeneration++;tts?.shutdown()
        if(wake?.isHeld==true)wake?.release()
        if(instance===this){instance=null;busy.set(false)}
        super.onDestroy()
    }
}
