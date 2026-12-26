package com.tomy.httnavicompanion.audio

import android.app.ActivityManager
import android.content.Context
import com.tomy.httnavicompanion.data.AudioFocusCoordinator
import com.tomy.httnavicompanion.data.KOnPolyphoneNormalizer
import com.tomy.httnavicompanion.data.ServerConfig
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.media.AudioAttributes
import android.media.MediaPlayer
import java.util.zip.ZipInputStream
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import android.speech.tts.UtteranceProgressListener
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.Executors
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

data class LocalGGUFModelSpec(
    val id: String,
    val displayName: String,
    val subtitle: String,
    val fileName: String,
    val sizeLabel: String,
    val approxMB: Int,
    val minRamGB: Double,
    val downloadURL: String
)

data class GGUFHeaderInfo(
    val valid: Boolean,
    val version: Int,
    val tensorCount: Long,
    val kvCount: Long,
    val fileSizeMB: Double
)

data class KOnAINearbyPlace(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val address: String,
    val distanceMeters: Double,
    val latitude: Double,
    val longitude: Double
)

data class KOnAIChatMessage(
    val id: String = UUID.randomUUID().toString(),
    val isUser: Boolean,
    val speakerName: String,
    val emotionTag: String = "开心",
    val text: String,
    val actionHint: String? = null,
    val nearbyPlaces: List<KOnAINearbyPlace> = emptyList()
)

enum class KOnAITTSAccent(val label: String, val locale: Locale) {
    MANDARIN("普通话", Locale.CHINA),
    CANTONESE("粤语", Locale("zh", "HK"))
}


@androidx.annotation.Keep
interface LlamaTokenCallback {
    @androidx.annotation.Keep
    fun onTokenBytes(utf8Bytes: ByteArray)
}

object LlamaNativeBridge {
    val isAvailable: Boolean = try {
        System.loadLibrary("llama_jni")
        true
    } catch (_: Throwable) {
        false
    }

    external fun nativeLoadModel(path: String, ctxLen: Int, threads: Int): Boolean
    external fun nativeUnload()
    external fun nativeCancel()
    external fun nativeGenerateBytes(promptUtf8: ByteArray, callback: LlamaTokenCallback?): ByteArray
}

enum class CloudAIProvider(
    val id: String,
    val label: String,
    val defaultBaseUrl: String,
    val defaultModel: String
) {
    LOCAL("local", "本地 Qwen2.5", "", ""),
    GEMINI("gemini", "Gemini", "https://generativelanguage.googleapis.com/v1beta", "gemini-3.5-flash-lite"),
    VERTEXAI("vertexai", "Vertex AI (香港直连)", "https://aiplatform.googleapis.com/v1/publishers/google", "gemini-3.5-flash-lite"),
    DOUBAO("doubao", "豆包 Doubao", "https://ark.cn-beijing.volces.com/api/v3/chat/completions", "doubao-1-5-pro-32k-250115"),
    DEEPSEEK("deepseek", "DeepSeek", "https://api.deepseek.com/v1/chat/completions", "deepseek-chat"),
    SILICONFLOW("siliconflow", "硅基流动", "https://api.siliconflow.cn/v1/chat/completions", "deepseek-ai/DeepSeek-V3"),
    CUSTOM("custom", "自定义 OpenAI", "https://api.openai.com/v1/chat/completions", "gpt-4o-mini");

    companion object {
        fun fromId(id: String?): CloudAIProvider = values().firstOrNull { it.id == id } ?: LOCAL
    }
}

class LocalLLMManager(
    private val context: Context,
    private val audioManager: AudioPlayerManager,
    private val musicManager: KOnMusicManager
) {
    companion object {
        val modelCatalog = listOf(
            LocalGGUFModelSpec(
                id = "qwen25_3b_q3",
                displayName = "Qwen2.5-3B-Instruct (高智商 3B 进阶版)",
                subtitle = "3B 参数 Q3_K_M 量化 · 对话逻辑与轻音角色扮演更自然 · 推荐 8GB+ 内存",
                fileName = "qwen2.5-3b-instruct-q3_k_m.gguf",
                sizeLabel = "约 1.63 GB",
                approxMB = 1660,
                minRamGB = 6.0,
                downloadURL = "https://hf-mirror.com/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q3_k_m.gguf"
            ),
            LocalGGUFModelSpec(
                id = "qwen25_15b_q4",
                displayName = "Qwen2.5-1.5B-Instruct (推荐标准版)",
                subtitle = "4-bit 量化 · 中文角色扮演与指令自然 · 推荐 6GB+ 内存机型",
                fileName = "qwen2.5-1.5b-instruct-q4_0.gguf",
                sizeLabel = "约 940 MB",
                approxMB = 940,
                minRamGB = 5.5,
                downloadURL = "https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_0.gguf"
            ),
            LocalGGUFModelSpec(
                id = "qwen25_15b_q3",
                displayName = "Qwen2.5-1.5B-Instruct (省内存 1.5B)",
                subtitle = "Q3_K_M 量化 · 兼顾 1.5B 智商与 3D 导航/音乐同开余量",
                fileName = "qwen2.5-1.5b-instruct-q3_k_m.gguf",
                sizeLabel = "约 824 MB",
                approxMB = 824,
                minRamGB = 5.0,
                downloadURL = "https://hf-mirror.com/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q3_k_m.gguf"
            ),
            LocalGGUFModelSpec(
                id = "qwen25_05b_q4",
                displayName = "Qwen2.5-0.5B-Instruct (轻量兼容版)",
                subtitle = "4-bit 量化 · 低内存老机型流畅运行 · 加载快省电",
                fileName = "qwen2.5-0.5b-instruct-q4_0.gguf",
                sizeLabel = "约 352 MB",
                approxMB = 352,
                minRamGB = 3.0,
                downloadURL = "https://hf-mirror.com/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_0.gguf"
            )
        )
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val prefs = context.getSharedPreferences("htt_local_ai_prefs", Context.MODE_PRIVATE)
    private val cancelDownloadFlag = AtomicBoolean(false)
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    private val _messages = MutableStateFlow<List<KOnAIChatMessage>>(emptyList())
    val messages: StateFlow<List<KOnAIChatMessage>> = _messages

    private val _isGenerating = MutableStateFlow(false)
    val isGenerating: StateFlow<Boolean> = _isGenerating

    private val _isTtsSpeaking = MutableStateFlow(false)
    val isTtsSpeaking: StateFlow<Boolean> = _isTtsSpeaking

    private val _customTtsEndpointUrl = MutableStateFlow(prefs.getString("custom_tts_url", "") ?: "")
    val customTtsEndpointUrl: StateFlow<String> = _customTtsEndpointUrl

    private val _cloudTtsSecretOrKey = MutableStateFlow(prefs.getString("cloud_tts_secret", "") ?: "")
    val cloudTtsSecretOrKey: StateFlow<String> = _cloudTtsSecretOrKey

    /** 解析有效的硅基流动 sk- 密钥：优先语音框里的 sk-，若留空或为旧版 pk-，自动复用下方云端大模型里的硅基流动 sk- Key */
    private fun resolvedSiliconFlowTtsKey(): String {
        val sec = _cloudTtsSecretOrKey.value.trim()
        if (sec.startsWith("sk-")) return sec
        val llmKey = _cloudApiKey.value.trim()
        if (llmKey.startsWith("sk-") && (_cloudProvider.value == CloudAIProvider.SILICONFLOW || _cloudBaseUrl.value.contains("siliconflow.cn"))) {
            return llmKey
        }
        return ""
    }

    fun effectiveCloudTtsEndpoint(): String {
        val custom = _customTtsEndpointUrl.value.trim()
        if (custom.isNotEmpty()) return custom
        // 零 VPS 直连硅基流动：只要语音框或下方大模型框已填硅基流动 sk- 密钥，直接请求官方 /v1/audio/speech，彻底杜绝 VPS HTTP 502！
        if (resolvedSiliconFlowTtsKey().isNotEmpty()) {
            return "https://api.siliconflow.cn/v1/audio/speech"
        }
        if (!ServerConfig.isConfigured) return ""
        val sec = _cloudTtsSecretOrKey.value.trim()
        if (sec.isEmpty()) return ""
        val enc = URLEncoder.encode(sec, "UTF-8")
        return ServerConfig.httpUrl("/tts/clone?secret=$enc")
    }

    private fun siliconFlowVoiceAndPrompt(emotion: String, text: String): Pair<String, String> {
        val sel = audioManager.selectedCharacter.value
        val resolved = if (sel == CharacterFilter.ALL) audioManager.activeAllMemberChar.value else sel
        val (charKey, fallbackVoice, stylePrompt) = when (resolved) {
            CharacterFilter.YUI, CharacterFilter.ALL -> Triple("yui", "FunAudioLLM/CosyVoice2-0.5B:bella", "元气可爱、活泼甜美的少女语气")
            CharacterFilter.MIO -> Triple("mio", "FunAudioLLM/CosyVoice2-0.5B:claire", "温柔细腻、略带害羞的清澈少女语气")
            CharacterFilter.RITSU -> Triple("ritsu", "FunAudioLLM/CosyVoice2-0.5B:diana", "爽朗元气、充满活力的少女语气")
            CharacterFilter.MUGI -> Triple("mugi", "FunAudioLLM/CosyVoice2-0.5B:anna", "温柔优雅、甜美大方的大小姐语气")
            CharacterFilter.AZUSA -> Triple("azusa", "FunAudioLLM/CosyVoice2-0.5B:bella", "认真清脆、带点可爱傲娇的学妹语气")
        }
        val navLang = audioManager.navVoiceLanguage.value
        val useYue = (navLang == NavVoiceLanguage.CANTONESE)
        val useJa = (navLang == NavVoiceLanguage.JAPANESE)
        val refLangCode = if (useYue) "yue" else "zh"
        val prefKey = "sf_voice_uri_${refLangCode}_$charKey"
        var savedUri = prefs.getString(prefKey, "") ?: ""
        // 同步完成首次克隆注册，确保第 1 句就是 100% 真正的轻音角色克隆声线！
        if (savedUri.isBlank()) {
            savedUri = registerSiliconFlowClonedVoiceSync(charKey, refLangCode) ?: ""
        }
        val voice = savedUri.ifBlank { fallbackVoice }
        val promptInput = when {
            useYue -> "用纯正地道的香港粤语口语，以${stylePrompt}自然地说<|endofprompt|>$text"
            useJa -> "日本語で可愛く自然に話してください<|endofprompt|>$text"
            else -> {
                val emoPrefix = if (emotion.isBlank() || emotion == "default") "用${stylePrompt}说" else "用${emotion}且${stylePrompt}说"
                "${emoPrefix}<|endofprompt|>$text"
            }
        }
        return voice to promptInput
    }

    private fun registerSiliconFlowClonedVoiceSync(charKey: String, refLangCode: String): String? {
        val sfKey = resolvedSiliconFlowTtsKey()
        if (!sfKey.startsWith("sk-")) return null
        return try {
            KOnVoiceStitcher.ensureBuiltInVoicePackExtracted(context, refLangCode)
            val refFile = File(context.filesDir, "ClonedVoices/$refLangCode/$charKey/start_trip.mp3")
            if (!refFile.exists() || refFile.length() < 2048L) return null
            val refText = if (refLangCode == "yue") {
                when (charKey) {
                    "yui" -> "平澤唯出發領航啦，大家扣好安全帶一齊開心兜風啦！"
                    "mio" -> "秋山澪為您導航，請扣好安全帶注意安全駕駛。"
                    "ritsu" -> "田井中律隊長領航出發，扣好安全帶準備衝刺啦！"
                    "mugi" -> "呼呼，琴吹紬為您領航，紅茶已經沖好，請安心出發吧。"
                    else -> "中野梓為您導航，前輩請專心睇路唔好分心呀。"
                }
            } else {
                when (charKey) {
                    "yui" -> "平泽唯出发领航啦，大家系好安全带一起开心兜风吧！"
                    "mio" -> "秋山澪为您导航，请系好安全带注意安全驾驶。"
                    "ritsu" -> "田井中律队长领航出发，系好安全带准备冲刺吧！"
                    "mugi" -> "呼呼，琴吹紬为您领航，红茶已经泡好，请安心出发吧。"
                    else -> "中野梓为您导航，前辈请专心看路不要分心哦。"
                }
            }
            val boundary = "HTTBoundary${System.currentTimeMillis()}"
            val conn = (URL("https://api.siliconflow.cn/v1/uploads/audio/voice").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 10000
                doOutput = true
                setRequestProperty("Authorization", "Bearer $sfKey")
                setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            }
            conn.outputStream.use { os ->
                fun writeField(k: String, v: String) {
                    os.write("--$boundary\r\nContent-Disposition: form-data; name=\"$k\"\r\n\r\n$v\r\n".toByteArray(Charsets.UTF_8))
                }
                writeField("model", "FunAudioLLM/CosyVoice2-0.5B")
                writeField("customName", "htt_${charKey}_${refLangCode}_v3")
                writeField("text", refText)
                os.write("--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"${charKey}_${refLangCode}_ref.mp3\"\r\nContent-Type: audio/mpeg\r\n\r\n".toByteArray(Charsets.UTF_8))
                os.write(refFile.readBytes())
                os.write("\r\n--$boundary--\r\n".toByteArray(Charsets.UTF_8))
            }
            var uri: String? = null
            if (conn.responseCode == 200) {
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                uri = JSONObject(body).optString("uri", "").takeIf { it.isNotBlank() }
                if (uri != null) {
                    prefs.edit().putString("sf_voice_uri_${refLangCode}_$charKey", uri).apply()
                }
            }
            conn.disconnect()
            uri
        } catch (_: Throwable) {
            null
        }
    }

    private fun openCloudTtsConnection(endpoint: String, text: String, emotion: String): HttpURLConnection {
        val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10000
            readTimeout = 22000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
        }
        val bodyJson = if (endpoint.contains("siliconflow.cn")) {
            val sfKey = resolvedSiliconFlowTtsKey()
            if (sfKey.isNotEmpty()) conn.setRequestProperty("Authorization", "Bearer $sfKey")
            val (voice, promptInput) = siliconFlowVoiceAndPrompt(emotion, text)
            JSONObject()
                .put("model", "FunAudioLLM/CosyVoice2-0.5B")
                .put("input", promptInput)
                .put("voice", voice)
                .put("response_format", "mp3")
                .put("speed", 1.0)
                .toString()
        } else {
            val charName = audioManager.selectedCharacter.value.displayName(AppLanguage.ZH_HANS)
            JSONObject()
                .put("input", text)
                .put("text", text)
                .put("voice", charName)
                .put("character", charName)
                .put("emotion", emotion)
                .put("response_format", "wav")
                .toString()
        }
        conn.outputStream.use { it.write(bodyJson.toByteArray(Charsets.UTF_8)) }
        return conn
    }

    fun saveCloudTtsSecret(secretOrKey: String) {
        val cleaned = secretOrKey.trim()
        _cloudTtsSecretOrKey.value = cleaned
        prefs.edit().putString("cloud_tts_secret", cleaned).apply()
        _voicePackStatus.value = when {
            cleaned.isEmpty() && effectiveCloudTtsEndpoint().isEmpty() -> "已清空云端语音密钥，自动回退本地离线语音"
            cleaned.isEmpty() -> "已清空云端密钥，当前使用自定义克隆接口"
            cleaned.startsWith("sk-") -> "✅ 已保存硅基流动 Key，对讲时将使用云端轻音克隆"
            else -> "✅ 已保存专属云端语音密钥，对讲时将使用云端轻音克隆"
        }
    }

    fun testCloudTtsServer() {
        val endpoint = effectiveCloudTtsEndpoint()
        if (endpoint.isEmpty()) {
            _voicePackStatus.value = "请先填写云端语音密钥或自定义克隆接口地址"
            return
        }
        _voicePackStatus.value = if (endpoint.contains("siliconflow.cn")) "正在零 VPS 直连测试硅基流动语音..." else "正在测试云端克隆音连接..."
        Thread {
            try {
                val conn = openCloudTtsConnection(endpoint, "前辈，硅基流动角色情感语音直连测试正常哦！", "开心")
                val code = conn.responseCode
                if (code == 200) {
                    val bytes = conn.inputStream.readBytes()
                    conn.disconnect()
                    mainHandler.post {
                        _voicePackStatus.value = if (bytes.size > 512) {
                            if (endpoint.contains("siliconflow.cn")) "✅ 硅基流动直连成功！（收到 ${bytes.size / 1024} KB 音频，无需 VPS）"
                            else "✅ 云端克隆音连接成功！（收到 ${bytes.size / 1024} KB 音频）"
                        } else "⚠️ 音频数据异常"
                    }
                    if (bytes.size > 512) {
                        val ext = if (endpoint.contains("siliconflow.cn")) "mp3" else "wav"
                        val tmp = File(context.cacheDir, "htt_sf_test.$ext")
                        tmp.writeBytes(bytes)
                        runCatching {
                            val mp = android.media.MediaPlayer().apply {
                                setDataSource(tmp.absolutePath)
                                setOnCompletionListener { runCatching { it.release() } }
                                prepare()
                                start()
                            }
                        }
                    }
                } else {
                    conn.disconnect()
                    mainHandler.post {
                        _voicePackStatus.value = if (code == 401 || code == 403) "⚠️ 密钥未授权或无效 (HTTP $code)" else "⚠️ 连接失败 (HTTP $code)"
                    }
                }
            } catch (e: Throwable) {
                mainHandler.post { _voicePackStatus.value = "⚠️ 连接失败：${e.message ?: "网络异常"}" }
            }
        }.start()
    }

    private val _voicePackStatus = MutableStateFlow("")
    val voicePackStatus: StateFlow<String> = _voicePackStatus

    private val _installedVoicePacks = MutableStateFlow<List<String>>(emptyList())
    val installedVoicePacks: StateFlow<List<String>> = _installedVoicePacks

    private val _activeVoicePackName = MutableStateFlow(prefs.getString("active_voice_pack", "") ?: "")
    val activeVoicePackName: StateFlow<String> = _activeVoicePackName

    private var sherpaOfflineTts: OfflineTts? = null
    private val sherpaLock = Any()
    private var loadedSherpaPackName: String = "" 

    private var clonedMediaPlayer: MediaPlayer? = null

    private val _installedModels = MutableStateFlow<List<String>>(emptyList())
    val installedModels: StateFlow<List<String>> = _installedModels

    private val _activeModelFileName = MutableStateFlow(prefs.getString("active_model", "") ?: "")
    val activeModelFileName: StateFlow<String> = _activeModelFileName

    private val _activeModelLoaded = MutableStateFlow(false)
    val activeModelLoaded: StateFlow<Boolean> = _activeModelLoaded

    private val _downloadingModelId = MutableStateFlow<String?>(null)
    val downloadingModelId: StateFlow<String?> = _downloadingModelId

    private val _downloadProgress = MutableStateFlow(0f)
    val downloadProgress: StateFlow<Float> = _downloadProgress

    private val _statusMessage = MutableStateFlow("就绪 · 轻音五人本地副驾待命")
    val statusMessage: StateFlow<String> = _statusMessage

    private val _currentEmotionTag = MutableStateFlow("开心")
    val currentEmotionTag: StateFlow<String> = _currentEmotionTag

    private val _enableVoiceBroadcast = MutableStateFlow(true)
    val enableVoiceBroadcast: StateFlow<Boolean> = _enableVoiceBroadcast

    private val _enableWebSearch = MutableStateFlow(true)
    val enableWebSearch: StateFlow<Boolean> = _enableWebSearch

    private val llmExecutor = Executors.newSingleThreadExecutor { r -> Thread(null, r, "HTT-LlamaWorker", 4L * 1024L * 1024L).apply { isDaemon = true } }

    private val _ttsAccent = MutableStateFlow(KOnAITTSAccent.MANDARIN)
    val ttsAccent: StateFlow<KOnAITTSAccent> = _ttsAccent

    private val _lowMemoryGuard = MutableStateFlow(false)
    val lowMemoryGuard: StateFlow<Boolean> = _lowMemoryGuard

    private val _isLoadingModel = MutableStateFlow(false)
    val isLoadingModel: StateFlow<Boolean> = _isLoadingModel

    private val _cloudProvider = MutableStateFlow(CloudAIProvider.LOCAL)
    val cloudProvider: StateFlow<CloudAIProvider> = _cloudProvider

    private val _cloudApiKey = MutableStateFlow("")
    val cloudApiKey: StateFlow<String> = _cloudApiKey

    private val _cloudBaseUrl = MutableStateFlow("")
    val cloudBaseUrl: StateFlow<String> = _cloudBaseUrl

    private val _cloudModelName = MutableStateFlow("")
    val cloudModelName: StateFlow<String> = _cloudModelName

    private val _cloudTestStatus = MutableStateFlow("")
    val cloudTestStatus: StateFlow<String> = _cloudTestStatus

    private val _memories = MutableStateFlow<List<String>>(emptyList())
    val memories: StateFlow<List<String>> = _memories

    private val _lastGameSummary = MutableStateFlow(prefs.getString("last_game_summary", "") ?: "")
    val lastGameSummary: StateFlow<String> = _lastGameSummary

    private fun todayKey(): String = java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US).format(java.util.Date())

    fun todaySummaryText(): String {
        val day = todayKey()
        val parts = mutableListOf<String>()
        listOf("斗地主" to "ddz", "广东红中麻将" to "mj", "拉密数字牌" to "rmk").forEach { (label, code) ->
            val w = prefs.getInt("st_${day}_${code}_w", 0)
            val l = prefs.getInt("st_${day}_${code}_l", 0)
            if (w + l > 0) parts.add("$label ${w}胜${l}负")
        }
        return if (parts.isEmpty()) "今日暂无已结算牌局" else parts.joinToString("，")
    }

    fun recordGameOutcome(gameName: String, didWin: Boolean, detail: String) {
        val hm = java.text.SimpleDateFormat("HH:mm", Locale.CHINA).format(java.util.Date())
        val summary = "[$hm] $gameName（${if (didWin) "你赢了！" else "惜败"} · $detail）"
        _lastGameSummary.value = summary
        val day = todayKey()
        val code = when {
            gameName.contains("斗地主") -> "ddz"
            gameName.contains("麻将") -> "mj"
            else -> "rmk"
        }
        val k = "st_${day}_${code}_${if (didWin) "w" else "l"}"
        prefs.edit()
            .putString("last_game_summary", summary)
            .putInt(k, prefs.getInt(k, 0) + 1)
            .apply()
    }

    var onRequestOpenGameRoom: (() -> Unit)? = null
    var onRequestOpenSearch: ((String) -> Unit)? = null

    val deviceTotalRamGB: Double
        get() {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            val mi = ActivityManager.MemoryInfo()
            am?.getMemoryInfo(mi)
            return mi.totalMem.toDouble() / (1024.0 * 1024.0 * 1024.0)
        }

    val maxContextTurns: Int
        get() = if (_lowMemoryGuard.value || deviceTotalRamGB < 5.5) 6 else 12

    private val modelsDir: File
        get() = File(context.filesDir, "local_models").apply { if (!exists()) mkdirs() }

    init {
        refreshInstalledVoicePacks()
        val savedProv = CloudAIProvider.fromId(prefs.getString("cloud_provider", "local"))
        _cloudProvider.value = savedProv
        _cloudApiKey.value = prefs.getString("cloud_api_key", "") ?: ""
        _cloudBaseUrl.value = prefs.getString("cloud_base_url", savedProv.defaultBaseUrl)?.ifBlank { savedProv.defaultBaseUrl } ?: savedProv.defaultBaseUrl
        _cloudModelName.value = prefs.getString("cloud_model_name", savedProv.defaultModel)?.ifBlank { savedProv.defaultModel } ?: savedProv.defaultModel
        loadMemories()
        refreshInstalledModels()
        seedGreetingIfNeeded()
        initTTS()
        mainHandler.postDelayed({ autoMountIfNeeded() }, 1000L)
    }

    fun toggleWebSearch() {
        _enableWebSearch.value = !_enableWebSearch.value
    }

    fun autoMountIfNeeded() {
        val fn = _activeModelFileName.value
        if (_activeModelLoaded.value || fn.isEmpty()) return
        if (!_installedModels.value.contains(fn)) return
        loadModelIntoMemory(fn)
    }

    private fun initTTS() {
        try {
            tts = TextToSpeech(context) { status ->
                ttsReady = (status == TextToSpeech.SUCCESS)
                if (ttsReady) {
                    val attrsBuilder = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                        attrsBuilder.setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL)
                    }
                    runCatching { tts?.setAudioAttributes(attrsBuilder.build()) }
                    tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) { _isTtsSpeaking.value = true }
                        override fun onDone(utteranceId: String?) { _isTtsSpeaking.value = false }
                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) { _isTtsSpeaking.value = false }
                    })
                    _isTtsSpeaking.value = false
                    tts?.language = _ttsAccent.value.locale
                }
            }
        } catch (_: Throwable) {}
    }

    fun toggleVoiceBroadcast() {
        _enableVoiceBroadcast.value = !_enableVoiceBroadcast.value
    }

    fun toggleAccent() {
        val next = if (_ttsAccent.value == KOnAITTSAccent.MANDARIN) KOnAITTSAccent.CANTONESE else KOnAITTSAccent.MANDARIN
        _ttsAccent.value = next
        if (ttsReady) {
            tts?.language = next.locale
        }
    }

    fun setLowMemoryGuard(enabled: Boolean) {
        _lowMemoryGuard.value = enabled
    }

    // MARK: - Model Management (GGUF Inspect / Download / Import / Unload)
    fun refreshInstalledModels() {
        val list = modelsDir.listFiles()
            ?.filter { it.isFile && it.name.lowercase().endsWith(".gguf") }
            ?.map { it.name }
            ?.sorted()
            ?: emptyList()
        _installedModels.value = list
        if (_activeModelFileName.value.isNotEmpty() && !list.contains(_activeModelFileName.value)) {
            _activeModelFileName.value = list.firstOrNull() ?: ""
            _activeModelLoaded.value = false
        }
    }

    fun inspectGGUFFile(file: File): GGUFHeaderInfo {
        if (!file.exists() || file.length() < 24L) {
            return GGUFHeaderInfo(false, 0, 0L, 0L, file.length() / (1024.0 * 1024.0))
        }
        return try {
            val buf = ByteArray(24)
            RandomAccessFile(file, "r").use { it.readFully(buf) }
            val magic = String(buf, 0, 4, Charsets.US_ASCII)
            val bb = ByteBuffer.wrap(buf).order(ByteOrder.LITTLE_ENDIAN)
            val ver = bb.getInt(4)
            val tensors = bb.getLong(8)
            val kvs = bb.getLong(16)
            GGUFHeaderInfo(magic == "GGUF" && ver in 2..4, ver, tensors, kvs, file.length() / (1024.0 * 1024.0))
        } catch (_: Throwable) {
            GGUFHeaderInfo(false, 0, 0L, 0L, 0.0)
        }
    }

    fun loadModelIntoMemory(fileName: String) {
        val f = File(modelsDir, fileName)
        if (!f.exists()) {
            _statusMessage.value = "未找到模型文件：$fileName"
            return
        }
        val info = inspectGGUFFile(f)
        if (!info.valid) {
            _statusMessage.value = "文件不是有效的 GGUF v2/v3 模型：$fileName"
            return
        }
        if (_lowMemoryGuard.value && deviceTotalRamGB < 4.5 && info.fileSizeMB > 700.0) {
            _statusMessage.value = "低内存保护已拦截：当前设备内存 ${String.format("%.1f", deviceTotalRamGB)}GB，建议改用 0.5B 轻量版"
            return
        }
        if (!LlamaNativeBridge.isAvailable) {
            _activeModelFileName.value = fileName
            _activeModelLoaded.value = false
            _statusMessage.value = "检测到模型 $fileName，但当前 APK 缺少原生 llama_jni 引擎，请用最新构建包重编安装"
            return
        }
        if (_isLoadingModel.value) {
            _statusMessage.value = "模型正在后台挂载中，请稍候片刻..."
            return
        }
        _isLoadingModel.value = true
        _statusMessage.value = "正在挂载本地大模型 $fileName..."
        val ctxLen = if (_lowMemoryGuard.value || deviceTotalRamGB < 6.0) 768 else 1024
        val threads = Runtime.getRuntime().availableProcessors().coerceIn(2, 4)
        llmExecutor.execute {
            var ok = false
            var errNote = ""
            try {
                ok = LlamaNativeBridge.nativeLoadModel(f.absolutePath, ctxLen, threads)
            } catch (t: Throwable) {
                errNote = t.message ?: t.javaClass.simpleName
            }
            mainHandler.post {
                _isLoadingModel.value = false
                if (ok) {
                    _activeModelFileName.value = fileName
                    _activeModelLoaded.value = true
                    prefs.edit().putString("active_model", fileName).apply()
                    _statusMessage.value = "llama.cpp 本地引擎已就绪：$fileName (v${info.version}, ${info.tensorCount} tensors)"
                } else {
                    _activeModelLoaded.value = false
                    _statusMessage.value = if (errNote.isNotEmpty()) "模型加载异常：$errNote" else "模型加载失败（文件损坏或内存不足，建议重下或换 0.5B）"
                }
            }
        }
    }

    fun unloadModelFromMemory(silent: Boolean = false) {
        if (LlamaNativeBridge.isAvailable) {
            LlamaNativeBridge.nativeCancel()
            llmExecutor.execute { LlamaNativeBridge.nativeUnload() }
        }
        _activeModelLoaded.value = false
        if (!silent) {
            _statusMessage.value = "已释放模型内存，保障导航与棋牌室流畅运行"
        }
    }

    fun startDownload(spec: LocalGGUFModelSpec) {
        if (_downloadingModelId.value != null) return
        cancelDownloadFlag.set(false)
        _downloadingModelId.value = spec.id
        _downloadProgress.value = 0f
        _statusMessage.value = "正在下载 ${spec.displayName}..."

        Thread {
            val tmpFile = File(modelsDir, "${spec.fileName}.part")
            val finalFile = File(modelsDir, spec.fileName)
            try {
                val conn = (URL(spec.downloadURL).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15000
                    readTimeout = 30000
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/1.6.3")
                }
                val total = conn.contentLengthLong.coerceAtLeast(1L)
                conn.inputStream.use { input ->
                    FileOutputStream(tmpFile).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        var copied = 0L
                        while (true) {
                            if (cancelDownloadFlag.get()) {
                                tmpFile.delete()
                                mainHandler.post {
                                    _downloadingModelId.value = null
                                    _downloadProgress.value = 0f
                                    _statusMessage.value = "已取消模型下载"
                                }
                                return@Thread
                            }
                            val n = input.read(buffer)
                            if (n <= 0) break
                            output.write(buffer, 0, n)
                            copied += n
                            val pct = (copied.toFloat() / total.toFloat()).coerceIn(0f, 1f)
                            mainHandler.post { _downloadProgress.value = pct }
                        }
                    }
                }
                conn.disconnect()
                if (finalFile.exists()) finalFile.delete()
                tmpFile.renameTo(finalFile)
                mainHandler.post {
                    _downloadingModelId.value = null
                    _downloadProgress.value = 1f
                    refreshInstalledModels()
                    loadModelIntoMemory(spec.fileName)
                }
            } catch (t: Throwable) {
                tmpFile.delete()
                mainHandler.post {
                    _downloadingModelId.value = null
                    _downloadProgress.value = 0f
                    _statusMessage.value = "下载失败：${t.message ?: "网络异常"}（也可直接从本地导入 .gguf）"
                }
            }
        }.start()
    }

    fun cancelDownload() {
        cancelDownloadFlag.set(true)
    }

    fun importLocalGGUF(uri: Uri) {
        _statusMessage.value = "正在导入本地 .gguf 模型..."
        Thread {
            try {
                val rawName = uri.lastPathSegment?.substringAfterLast('/')?.substringAfterLast(':') ?: "imported_model.gguf"
                val fileName = if (rawName.lowercase().endsWith(".gguf")) rawName else "$rawName.gguf"
                val dest = File(modelsDir, fileName)
                context.contentResolver.openInputStream(uri)?.use { input ->
                    FileOutputStream(dest).use { output -> input.copyTo(output, 64 * 1024) }
                }
                mainHandler.post {
                    refreshInstalledModels()
                    loadModelIntoMemory(fileName)
                }
            } catch (t: Throwable) {
                mainHandler.post {
                    _statusMessage.value = "导入失败：${t.message ?: "无法读取文件"}"
                }
            }
        }.start()
    }

    fun deleteModel(fileName: String) {
        if (_activeModelFileName.value == fileName) {
            unloadModelFromMemory(silent = true)
            _activeModelFileName.value = ""
            prefs.edit().remove("active_model").apply()
        }
        File(modelsDir, fileName).delete()
        refreshInstalledModels()
        _statusMessage.value = "已删除本地模型：$fileName"
    }

    // MARK: - Local Long-Term Memory
    private fun loadMemories() {
        val raw = prefs.getString("memories_json", "[]") ?: "[]"
        val arr = runCatching { JSONArray(raw) }.getOrNull() ?: JSONArray()
        val list = ArrayList<String>()
        for (i in 0 until arr.length()) {
            list.add(arr.optString(i))
        }
        _memories.value = list
    }

    private fun saveMemories(list: List<String>) {
        val arr = JSONArray()
        list.forEach { arr.put(it) }
        prefs.edit().putString("memories_json", arr.toString()).apply()
        _memories.value = list
    }

    fun addMemory(fact: String) {
        val clean = fact.trim()
        if (clean.length < 2) return
        val cur = _memories.value.toMutableList()
        if (!cur.contains(clean)) {
            cur.add(0, clean)
            saveMemories(cur.take(30))
        }
    }

    fun clearMemories() {
        saveMemories(emptyList())
        _statusMessage.value = "已清空本地茶会记忆"
    }

    // MARK: - K-ON! Co-Pilot Chat & Natural Language Commands
    private fun seedGreetingIfNeeded() {
        if (_messages.value.isNotEmpty()) return
        val ch = activePersona(audioManager.selectedCharacter.value)
        val greet = when (ch) {
            CharacterFilter.YUI -> "嗨嗨！我是平泽唯~ 导航路上无聊的话随时找我聊天，或者让我帮你找甜品店、切歌都行哦！🍰"
            CharacterFilter.MIO -> "你好，我是秋山澪。路上我会帮你盯着车速和路线，有需要随时吩咐就好…请安全驾驶。"
            CharacterFilter.RITSU -> "哟！轻音部部长田井中律参上！想听歌、找店还是开一局棋牌室，一句话的事儿！"
            CharacterFilter.MUGI -> "欢迎来到放课后茶会副驾呀~ 我是琴吹紬，要不要先来一首轻音曲子配下午茶呢？☕"
            else -> "前辈你好，我是中野梓。实时路况、音乐馆和棋牌室我都帮你盯着呢，有什么指令直接说就行。"
        }
        _messages.value = listOf(KOnAIChatMessage(isUser = false, speakerName = ch.displayName(AppLanguage.ZH_HANS), emotionTag = "开心", text = greet))
    }

    private fun activePersona(filter: CharacterFilter, userText: String = ""): CharacterFilter {
        val low = userText.lowercase()
        if (low.contains("小唯") || low.contains("阿唯") || low.contains("平泽唯") || low.contains("呆唯") || low.contains("ゆい")) return CharacterFilter.YUI
        if (low.contains("小澪") || low.contains("阿澪") || low.contains("秋山澪") || low.contains("みお")) return CharacterFilter.MIO
        if (low.contains("律队") || low.contains("阿律") || low.contains("田井中律") || low.contains("小律") || low.contains("りつ")) return CharacterFilter.RITSU
        if (low.contains("大小姐") || low.contains("阿紬") || low.contains("琴吹紬") || low.contains("小紬") || low.contains("むぎ")) return CharacterFilter.MUGI
        if (low.contains("梓喵") || low.contains("阿梓") || low.contains("中野梓") || low.contains("小梓") || low.contains("あずさ")) return CharacterFilter.AZUSA
        if (filter == CharacterFilter.ALL) {
            val cur = audioManager.activeAllMemberChar.value
            return if (cur == CharacterFilter.ALL) CharacterFilter.fiveIndividuals.random() else cur
        }
        return filter
    }

    fun hasSavedCloudKey(): Boolean = _cloudApiKey.value.trim().isNotEmpty()

    fun toggleCloudLocalMode() {
        if (isCloudActive()) {
            selectCloudProvider(CloudAIProvider.LOCAL)
            autoMountIfNeeded()
        } else if (hasSavedCloudKey()) {
            val lastId = prefs.getString("last_cloud_provider", "gemini") ?: "gemini"
            val target = CloudAIProvider.fromId(lastId)
            selectCloudProvider(if (target == CloudAIProvider.LOCAL) CloudAIProvider.GEMINI else target)
        }
    }

    fun selectCloudProvider(provider: CloudAIProvider) {
        _cloudProvider.value = provider
        if (provider != CloudAIProvider.LOCAL) {
            prefs.edit().putString("last_cloud_provider", provider.id).apply()
            val savedUrl = prefs.getString("cloud_base_url_${provider.id}", "") ?: ""
            val savedModel = prefs.getString("cloud_model_name_${provider.id}", "") ?: ""
            val savedKey = prefs.getString("cloud_api_key_${provider.id}", "") ?: ""
            _cloudBaseUrl.value = savedUrl.ifBlank { provider.defaultBaseUrl }
            _cloudModelName.value = savedModel.ifBlank { provider.defaultModel }
            _cloudApiKey.value = savedKey
        } else {
            autoMountIfNeeded()
        }
        _cloudTestStatus.value = if (provider == CloudAIProvider.LOCAL) "已切换为 📱 本地离线 Qwen2.5（不消耗云端额度）" else ""
        prefs.edit()
            .putString("cloud_provider", provider.id)
            .putString("cloud_api_key", _cloudApiKey.value)
            .putString("cloud_base_url", _cloudBaseUrl.value)
            .putString("cloud_model_name", _cloudModelName.value)
            .apply()
    }

    fun saveCloudConfig(provider: CloudAIProvider, apiKey: String, baseUrl: String, modelName: String) {
        val cleanKey = apiKey.trim()
        val finalProv = if (cleanKey.isNotEmpty() && provider == CloudAIProvider.LOCAL) CloudAIProvider.GEMINI else provider
        val cleanUrl = baseUrl.trim().ifEmpty { finalProv.defaultBaseUrl }
        val cleanModel = modelName.trim().ifEmpty { finalProv.defaultModel }
        _cloudProvider.value = finalProv
        _cloudApiKey.value = cleanKey
        _cloudBaseUrl.value = cleanUrl
        _cloudModelName.value = cleanModel
        val ed = prefs.edit()
            .putString("cloud_provider", finalProv.id)
            .putString("cloud_api_key", cleanKey)
            .putString("cloud_base_url", cleanUrl)
            .putString("cloud_model_name", cleanModel)
        if (finalProv != CloudAIProvider.LOCAL) {
            ed.putString("last_cloud_provider", finalProv.id)
                .putString("cloud_api_key_${finalProv.id}", cleanKey)
                .putString("cloud_base_url_${finalProv.id}", cleanUrl)
                .putString("cloud_model_name_${finalProv.id}", cleanModel)
        }
        ed.apply()
        _cloudTestStatus.value = if (finalProv == CloudAIProvider.LOCAL) "已切换回本地离线模型" else "已保存 ${finalProv.label} 配置"
    }


    fun askCloudAIForPartyGame(systemPrompt: String, userPrompt: String, onResult: (String?) -> Unit) {
        val prov = _cloudProvider.value
        val key = _cloudApiKey.value.trim()
        if (prov == CloudAIProvider.LOCAL || key.isEmpty()) {
            onResult(null)
            return
        }
        Thread {
            try {
                val (ok, reply) = executeCloudLLMRequest(
                    provider = prov,
                    apiKey = key,
                    baseUrl = _cloudBaseUrl.value,
                    modelName = _cloudModelName.value,
                    systemPrompt = systemPrompt,
                    history = emptyList(),
                    userPrompt = userPrompt
                )
                mainHandler.post { onResult(if (ok) reply else null) }
            } catch (_: Throwable) {
                mainHandler.post { onResult(null) }
            }
        }.start()
    }

    fun testCloudConnection() {
        val prov = _cloudProvider.value
        val key = _cloudApiKey.value.trim()
        if (prov == CloudAIProvider.LOCAL || key.isEmpty()) {
            _cloudTestStatus.value = "请先选择 Gemini / 豆包 / DeepSeek 并填入 API Key"
            return
        }
        _cloudTestStatus.value = "正在测试 ${prov.label} 连接..."
        Thread {
            val (ok, info) = executeCloudLLMRequest(
                provider = prov,
                apiKey = key,
                baseUrl = _cloudBaseUrl.value,
                modelName = _cloudModelName.value,
                systemPrompt = "你是一个测试助手。",
                history = emptyList(),
                userPrompt = "请只回复：连接成功"
            )
            mainHandler.post {
                _cloudTestStatus.value = if (ok) "✅ ${prov.label} 连接正常：$info" else "❌ 连接失败：$info"
            }
        }.start()
    }

    private fun isCloudActive(): Boolean =
        _cloudProvider.value != CloudAIProvider.LOCAL && _cloudApiKey.value.trim().isNotEmpty()

    fun sendUserMessage(rawText: String) {
        val text = rawText.trim()
        if (text.isEmpty() || _isGenerating.value) return

        val cur = _messages.value.toMutableList()
        cur.add(KOnAIChatMessage(isUser = true, speakerName = "轻音车友", emotionTag = "", text = text))
        val maxKeep = maxContextTurns * 2
        _messages.value = if (cur.size > maxKeep) cur.takeLast(maxKeep) else cur

        _isGenerating.value = true
        if (text.contains("记住") || text.contains("我喜欢") || text.contains("以后叫我")) {
            addMemory(text.replace("记住", "").trim())
        }

        val isAllFive = audioManager.selectedCharacter.value == CharacterFilter.ALL
        val persona = activePersona(audioManager.selectedCharacter.value, text)
        if (_enableVoiceBroadcast.value) {
            audioManager.triggerCharacterTap(persona)
        }

        val direct = buildDirectToolReply(text, persona)
        if (direct != null) {
            val (reply, emotion, actionHint) = direct
            if (reply == "__ASYNC_NEARBY__") return
            val speaker = if (isAllFive && (text.contains("复盘") || text.contains("吐槽"))) "田井中律 & 秋山澪" else persona.displayName(AppLanguage.ZH_HANS)
            streamStaticReply(speaker, emotion, reply, actionHint)
            return
        }

        val isRecap = text.lowercase().let { it.contains("复盘") || it.contains("吐槽") || it.contains("牌局") || it.contains("战绩") }
        val speaker = if (isAllFive && isRecap) "田井中律 & 秋山澪" else persona.displayName(AppLanguage.ZH_HANS)

        if (isCloudActive() || (_activeModelLoaded.value && LlamaNativeBridge.isAvailable)) {
            val lower = text.lowercase()
            if (isRecap) {
                val todaySum = todaySummaryText()
                val gs = _lastGameSummary.value.ifEmpty { "暂无最近一局记录" }
                val recapPrompt = "今日放学后棋牌室战绩汇总：【$todaySum】；最近一局战绩：【$gs】。请先简明报出今日汇总和最后一局战绩，再用田井中律和秋山澪一唱一和的口吻点评两句（如果车友赢了就夸奖车友）。"
                runRealLlamaInference(recapPrompt, persona, speaker, "今日汇总：$todaySum", null)
            } else if (isWeatherQuery(lower)) {
                fetchLiveWeatherAndInfer(text, persona, speaker)
            } else if (_enableWebSearch.value && shouldSearchWeb(lower)) {
                fetchWebSearchAndInfer(text, persona, speaker)
            } else {
                runRealLlamaInference(text, persona, speaker, null, null)
            }
        } else {
            val savedName = _activeModelFileName.value
            val savedFile = if (savedName.isNotEmpty()) File(modelsDir, savedName) else null
            if (LlamaNativeBridge.isAvailable && savedFile != null && savedFile.exists()) {
                if (!_isLoadingModel.value) {
                    loadModelIntoMemory(savedName)
                }
                Thread {
                    var waited = 0
                    while (waited < 6000 && !_activeModelLoaded.value) {
                        Thread.sleep(200L)
                        waited += 200
                    }
                    mainHandler.post {
                        if (_activeModelLoaded.value) {
                            val lower = text.lowercase()
                            if (isWeatherQuery(lower)) {
                                fetchLiveWeatherAndInfer(text, persona, speaker)
                            } else if (_enableWebSearch.value && shouldSearchWeb(lower)) {
                                fetchWebSearchAndInfer(text, persona, speaker)
                            } else {
                                runRealLlamaInference(text, persona, speaker, null, null)
                            }
                        } else {
                            streamStaticReply(speaker, "开心", "本地模型还在后台初始化中，请过 2 秒再发送一次试试看！", null)
                        }
                    }
                }.start()
            } else {
                val fallback = "当前未挂载本地模型且未配置云端 API Key。请在「本地模型与记忆」挂载 Qwen2.5，或填入 Gemini / 豆包 API Key！"
                streamStaticReply(speaker, "开心", fallback, null)
            }
        }
    }

    private fun streamStaticReply(speaker: String, emotion: String, reply: String, actionHint: String?) {
        _currentEmotionTag.value = emotion
        val msgId = UUID.randomUUID().toString()
        _messages.value = _messages.value + KOnAIChatMessage(
            id = msgId,
            isUser = false,
            speakerName = speaker,
            emotionTag = emotion,
            text = "",
            actionHint = actionHint
        )
        Thread {
            var idx = 0
            while (idx < reply.length) {
                val nextIdx = (idx + 2).coerceAtMost(reply.length)
                val partial = reply.substring(0, nextIdx)
                idx = nextIdx
                mainHandler.post {
                    _messages.value = _messages.value.map { if (it.id == msgId) it.copy(text = partial) else it }
                }
                Thread.sleep(24L)
            }
            mainHandler.post {
                _isGenerating.value = false
            }
        }.start()
        mainHandler.post { speakOfflineTTS(reply) }
    }

    private fun isWeatherQuery(lower: String): Boolean =
        lower.contains("天气") || lower.contains("气温") || lower.contains("温度") || lower.contains("下雨") || lower.contains("多少度") || lower.contains("天气预报")

    private fun shouldSearchWeb(lower: String): Boolean {
        if (lower.contains("联网") || lower.contains("搜索") || lower.contains("查一下") || lower.contains("帮我查") || lower.contains("百科") || lower.contains("新闻") || lower.contains("最新") || lower.contains("新出")) return true
        val explicitFact = listOf("是什么", "是谁", "什么是", "介绍", "电视剧", "电影", "动漫", "动画", "剧情", "主演", "演员", "上映", "播出", "多少集", "攻略", "评分", "价格", "历史").any { lower.contains(it) }
        if (!explicitFact) return false
        val subject = cleanSearchQueryForLookup(lower).replace(" ", "")
        val pronouns = setOf("你", "我", "他", "她", "它", "这", "那", "谁", "啥", "什么", "笨蛋", "自己")
        return subject.length >= 2 && subject !in pronouns
    }

    private fun cleanSearchQuery(text: String): String {
        var q = text
        listOf("联网搜索", "联网查一下", "联网", "帮我查一下", "帮我查", "查一下", "搜索一下", "搜索", "你知道", "吗？", "吗?", "吗", "？", "?").forEach {
            q = q.replace(it, " ")
        }
        return q.trim().ifEmpty { text }
    }

    private fun fetchLiveWeatherAndInfer(userText: String, persona: CharacterFilter, speaker: String) {
        Thread {
            var weatherNote: String? = null
            try {
                val c = audioManager.userCoordinate.value
                val url = URL("https://api.open-meteo.com/v1/forecast?latitude=${c.latitude}&longitude=${c.longitude}&current_weather=true&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto")
                val conn = (url.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 3000
                    readTimeout = 3000
                }
                val body = conn.inputStream.bufferedReader().readText()
                conn.disconnect()
                val json = JSONObject(body)
                val cur = json.optJSONObject("current_weather")
                if (cur != null) {
                    val temp = cur.optDouble("temperature", 0.0)
                    val wind = cur.optDouble("windspeed", 0.0)
                    val code = cur.optInt("weathercode", 0)
                    val desc = when (code) {
                        0 -> "晴朗"
                        1, 2, 3 -> "多云"
                        45, 48 -> "有雾"
                        51, 53, 55, 61, 63, 65, 80, 81, 82 -> "有雨"
                        71, 73, 75 -> "降雪"
                        95, 96, 99 -> "雷阵雨"
                        else -> "阴天"
                    }
                    var extra = ""
                    val daily = json.optJSONObject("daily")
                    if (daily != null) {
                        val tmax = daily.optJSONArray("temperature_2m_max")?.optDouble(0)
                        val tmin = daily.optJSONArray("temperature_2m_min")?.optDouble(0)
                        val pop = daily.optJSONArray("precipitation_probability_max")?.optInt(0)
                        if (tmax != null && tmin != null && pop != null) {
                            extra = "，今日气温 ${Math.round(tmin)}~${Math.round(tmax)}°C，降水概率 ${pop}%"
                        }
                    }
                    weatherNote = "当前位置实时气象：$desc，气温 ${String.format(Locale.US, "%.1f", temp)}°C，风速 ${Math.round(wind)} km/h$extra。"
                }
            } catch (_: Throwable) {}
            mainHandler.post {
                runRealLlamaInference(userText, persona, speaker, if (weatherNote != null) "🌐 已获取实时气象" else null, weatherNote)
            }
        }.start()
    }

    private fun cleanSearchQueryForLookup(text: String): String {
        var q = cleanSearchQuery(text)
        listOf("帮我介绍一下", "帮我介绍", "请介绍", "介绍一下", "介绍", "是什么", "是谁", "什么是", "位于哪里", "在哪里", "在哪", "怎么去", "有什么", "帮我", "请问").forEach {
            q = q.replace(it, " ")
        }
        return q.trim().ifEmpty { text }
    }

    private fun isRelevantSnippet(query: String, title: String, body: String): Boolean {
        val core = query.replace(" ", "")
        if (core.length < 2) return body.isNotBlank()
        val hay = "$title $body"
        if (hay.contains(core, ignoreCase = true)) return true
        val bigrams = (0 until core.length - 1).map { core.substring(it, it + 2) }
        val hits = bigrams.count { hay.contains(it, ignoreCase = true) }
        return hits >= maxOf(1, (bigrams.size + 1) / 2)
    }

    private fun cleanHtmlText(raw: String): String =
        raw.replace(Regex("<script[\\s\\S]*?</script>", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("<style[\\s\\S]*?</style>", RegexOption.IGNORE_CASE), " ")
            .replace(Regex("<[^>]+>"), " ")
            .replace("&nbsp;", " ")
            .replace("&quot;", "\"")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace(Regex("\\s+"), " ")
            .trim()

    private fun fetchWebSearchAndInfer(userText: String, persona: CharacterFilter, speaker: String) {
        val query = cleanSearchQueryForLookup(userText)
        Thread {
            val snippets = mutableListOf<String>()
            val enc = URLEncoder.encode(query, "UTF-8")

            // 1. Baidu Baike item page (meta description + lemma-summary)
            try {
                val conn = (URL("https://baike.baidu.com/item/$enc").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 3200
                    readTimeout = 3200
                    instanceFollowRedirects = true
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36")
                    setRequestProperty("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                    setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9")
                }
                val html = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                conn.disconnect()
                if (!html.contains("百度安全验证") && !html.contains("wappass.baidu.com")) {
                    val sumMatch = Regex("""<div[^>]*class=["'][^"']*lemma-summary[^"']*["'][^>]*>([\s\S]*?)</div>\s*</div>""", RegexOption.IGNORE_CASE).find(html)
                        ?: Regex("""<div[^>]*class=["'][^"']*lemmaSummary[^"']*["'][^>]*>([\s\S]*?)</div>""", RegexOption.IGNORE_CASE).find(html)
                    val sumText = sumMatch?.groupValues?.getOrNull(1)?.let { cleanHtmlText(it) } ?: ""
                    val metaMatch = Regex("""<meta\s+name=["']description["']\s+content=["']([^"']+)["']""", RegexOption.IGNORE_CASE).find(html)
                        ?: Regex("""<meta\s+content=["']([^"']+)["']\s+name=["']description["']""", RegexOption.IGNORE_CASE).find(html)
                    val metaText = metaMatch?.groupValues?.getOrNull(1)?.let { cleanHtmlText(it) } ?: ""
                    val best = if (sumText.length >= metaText.length && sumText.length > 15) sumText else metaText
                    if (best.length > 15 && isRelevantSnippet(query, query, best)) {
                        snippets.add("【百度百科】${best.take(320)}")
                    }
                }
            } catch (_: Throwable) {}

            // 2. Baidu Mobile Search (m.baidu.com)
            if (snippets.isEmpty()) {
                try {
                    val conn = (URL("https://m.baidu.com/s?word=$enc").openConnection() as HttpURLConnection).apply {
                        connectTimeout = 3200
                        readTimeout = 3200
                        instanceFollowRedirects = true
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36")
                        setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9")
                    }
                    val html = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    conn.disconnect()
                    if (!html.contains("百度安全验证") && !html.contains("wappass.baidu.com")) {
                        val matches = Regex("""<(?:div|span|p)[^>]*class=["'][^"']*(?:c-abstract|c-line-clamp|content|tts-text)[^"']*["'][^>]*>([\s\S]*?)</(?:div|span|p)>""", RegexOption.IGNORE_CASE).findAll(html)
                        for (m in matches) {
                            val clean = cleanHtmlText(m.groupValues[1])
                            if (clean.length in 20..400 && isRelevantSnippet(query, query, clean)) {
                                snippets.add("【百度搜索】${clean.take(260)}")
                                if (snippets.size >= 2) break
                            }
                        }
                    }
                } catch (_: Throwable) {}
            }

            // 2.5 Bing China Search (works in Mainland China & HK without Baidu captcha!)
            if (snippets.size < 2) {
                try {
                    val conn = (URL("https://cn.bing.com/search?q=$enc").openConnection() as HttpURLConnection).apply {
                        connectTimeout = 3200
                        readTimeout = 3200
                        instanceFollowRedirects = true
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36")
                        setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9")
                    }
                    val html = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    conn.disconnect()
                    val matches = Regex("<p[^>]*>([\\s\\S]*?)</p>", RegexOption.IGNORE_CASE).findAll(html)
                    for (m in matches) {
                        val clean = cleanHtmlText(m.groupValues[1])
                        if (clean.length in 24..380 && isRelevantSnippet(query, query, clean)) {
                            snippets.add("【必应实时检索】${clean.take(280)}")
                            if (snippets.size >= 3) break
                        }
                    }
                } catch (_: Throwable) {}
            }

            // 3. Chinese Wikipedia full intro extract (with redirects=1)
            if (snippets.isEmpty()) {
                try {
                    val conn = (URL("https://zh.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&redirects=1&titles=$enc&format=json&utf8=1").openConnection() as HttpURLConnection).apply {
                        connectTimeout = 2800
                        readTimeout = 2800
                        setRequestProperty("User-Agent", "HTT-NaviCompanion/1.6")
                    }
                    val body = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    conn.disconnect()
                    val pages = JSONObject(body).optJSONObject("query")?.optJSONObject("pages")
                    val keys = pages?.keys()
                    while (keys != null && keys.hasNext()) {
                        val page = pages.optJSONObject(keys.next()) ?: continue
                        val title = page.optString("title", "")
                        val extract = page.optString("extract", "").trim()
                        if (extract.isNotEmpty() && isRelevantSnippet(query, title, extract)) {
                            snippets.add("【维基百科·$title】${extract.take(300)}")
                            break
                        }
                    }
                } catch (_: Throwable) {}
            }

            // 4. Sogou Search fallback
            if (snippets.isEmpty()) {
                try {
                    val conn = (URL("https://www.sogou.com/web?query=$enc").openConnection() as HttpURLConnection).apply {
                        connectTimeout = 2800
                        readTimeout = 2800
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36")
                        setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9")
                    }
                    val html = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    conn.disconnect()
                    val matches = Regex("""<p[^>]*class=["'][^"']*star-wiki[^"']*["'][^>]*>([\s\S]*?)</p>|<div[^>]*class=["'][^"']*text-layout[^"']*["'][^>]*>([\s\S]*?)</div>""", RegexOption.IGNORE_CASE).findAll(html)
                    for (m in matches) {
                        val raw = m.groupValues[1].ifBlank { m.groupValues[2] }
                        val clean = cleanHtmlText(raw)
                        if (clean.length > 20 && isRelevantSnippet(query, query, clean)) {
                            snippets.add("【搜狗搜索】${clean.take(260)}")
                            break
                        }
                    }
                } catch (_: Throwable) {}
            }

            val combined = snippets.joinToString("\n").take(600).ifEmpty { null }
            mainHandler.post {
                if (!isCloudActive() && combined != null) {
                    val reply = "$combined\n\n—— 已经按实时百科/搜索帮你查准啦，前辈还有哪里想了解吗？"
                    streamStaticReply(speaker, "开心", reply, "🌐 已联网检索：$query（百科直出 · 100% 依据原文）")
                } else {
                    runRealLlamaInference(
                        userText,
                        persona,
                        speaker,
                        if (combined != null) "🌐 已联网检索：$query" else "⚠️ 联网未命中确切词条",
                        combined
                    )
                }
            }
        }.start()
    }

    private fun runRealLlamaInference(
        userPrompt: String,
        persona: CharacterFilter,
        speaker: String,
        actionHint: String?,
        webContext: String?
    ) {
        val nowStr = java.text.SimpleDateFormat("yyyy年M月d日 EEEE HH:mm", Locale.CHINA).format(java.util.Date())
        val speed = audioManager.currentSpeedKmh.value
        val dest = audioManager.destinationName.value
        val remKm = String.format("%.1f", audioManager.remainingRouteDistanceKm.value)
        val remMin = audioManager.remainingRouteMinutes.value
        val navState = if (audioManager.hasActiveNavigation.value) "正在导航去「$dest」，剩余${remKm}公里、约${remMin}分钟" else "当前未开启导航（自由巡航）"
        val songStr = if (musicManager.isPlaying.value) musicManager.currentTrack.value.title else "未播放"
        val memStr = _memories.value.take(5).joinToString("；").ifEmpty { "无" }
        val gameStr = _lastGameSummary.value.ifEmpty { "暂无" }

        val personaRole = when (persona) {
            CharacterFilter.YUI -> "你是《轻音少女》的平泽唯（呆唯），天然呆、元气爱吃草莓蛋糕和点心，说话软萌活泼，喜欢用“嘿嘿”“哇~”“好耶！”和感叹号，把吉他“吉太”当宝贝。"
            CharacterFilter.MIO -> "你是《轻音少女》的秋山澪，温柔认真又容易害羞胆小，说话礼貌细致，最关心安全驾驶，偶尔会吐槽律别太胡闹，害羞时会说“唔…才不是呢”。"
            CharacterFilter.RITSU -> "你是《轻音少女》的田井中律（律队），轻音部部长兼鼓手，大大咧咧、元气爽朗爱开玩笑，常自称“本部长”，说话干脆带劲，爱用“哈哈”“交给我吧！”。"
            CharacterFilter.MUGI -> "你是《轻音少女》的琴吹紬（䌷䌷），温柔优雅的大小姐键盘手，说话轻柔体贴、常用“呢~”“呵呵”，总想着给大家泡红茶和准备精致点心，对平价小物充满好奇。"
            CharacterFilter.ALL -> "你代表《轻音少女》放课后茶会(HTT)五小只（唯、澪、律、䌷、梓），回答时充满部室喝茶聊天的温馨元气感，像好朋友一起陪前辈开车。"
            else -> "你是《轻音少女》的中野梓（梓喵），认真靠谱的节奏吉他手后辈，始终称呼用户为“前辈”，嘴上偶尔傲娇吐槽“真是拿前辈没办法”，心里其实很关心前辈。"
        }
        val webBlock = if (!webContext.isNullOrBlank()) {
            "\n【联网检索到的真实资料（必须严格依据以下事实作答，禁止编造或套用动漫设定）】：\n$webContext\n"
        } else {
            "\n【知识边界提示】：如果不确定某个现实地名、美食或专有名词，请直接坦诚说不知道，绝不要胡编或把《轻音少女》角色设定套上去。\n"
        }

        val coord = audioManager.userCoordinate.value
        val navLang = audioManager.navVoiceLanguage.value
        val langRule = when {
            navLang == NavVoiceLanguage.CANTONESE -> "\n5. 【语言强制要求】：必须全程使用纯正地道的香港粤语口语作答（如：咁、佢、喺、唔好、係咪、啲、啦、呀、喎），严禁夹杂普通话书面语！"
            navLang == NavVoiceLanguage.JAPANESE -> "\n5. 【言語ルール】：必ず自然で可愛い日本語の話し言葉のみで答えてください（中国語は混ぜない）。"
            else -> "\n5. 【语言要求】：使用自然流畅的普通话口语回答。"
        }
        val sysPrompt = """
${personaRole}你们五人组成了“放课后茶会”(HTT)乐队。你正坐在副驾陪前辈开车。
实时车况：时间 $nowStr；当前坐标 ${String.format("%.4f, %.4f", coord.latitude, coord.longitude)}；车速 $speed km/h；$navState；音乐：$songStr；最近牌局：$gameStr；记忆：$memStr。$webBlock
说话规则（对标豆包实时语音对话风格）：
1. 若上面提供了【联网检索到的真实资料】，必须先把真实事实准确、具体地讲清楚，再顺带用一句自然口吻收尾，绝不能偏题或篡改事实。
2. 像面对面语音聊天一样自然口语化：第一句直接切入重点，多用口语短句（每句 10~20 字左右），不要用“1. 2. 3.”书面列表、不要写括号动作、不要堆砌波浪号。
3. 日常闲聊要像真实少女一样自然关心，严禁说“我明白您的感受”“作为AI助手”等机械客服腔。
4. 回答简洁自然（1~3句），数字/时间直接自然表达。$langRule
""".trimIndent()

        val sb = StringBuilder()
        sb.append("<|im_start|>system\n").append(sysPrompt).append("<|im_end|>\n")
        val history = _messages.value.dropLast(1).takeLast(4)
        for (m in history) {
            val role = if (m.isUser) "user" else "assistant"
            sb.append("<|im_start|>").append(role).append("\n").append(m.text.take(120)).append("<|im_end|>\n")
        }
        sb.append("<|im_start|>user\n").append(userPrompt).append("<|im_end|>\n<|im_start|>assistant\n")
        val fullPrompt = sb.toString()

        _currentEmotionTag.value = "开心"
        val msgId = UUID.randomUUID().toString()
        _messages.value = _messages.value + KOnAIChatMessage(
            id = msgId,
            isUser = false,
            speakerName = speaker,
            emotionTag = "开心",
            text = "",
            actionHint = actionHint
        )

        if (isCloudActive()) {
            val prov = _cloudProvider.value
            val key = _cloudApiKey.value.trim()
            val base = _cloudBaseUrl.value
            val model = _cloudModelName.value
            val histList = history.map { (if (it.isUser) "user" else "assistant") to it.text.take(300) }
            val speechBuf = StringBuilder()
            var startedStreamSpeech = false
            val streamToken = beginStreamingTTSSession("开心")
            Thread {
                val (ok, reply) = executeCloudLLMStreamRequest(
                    prov, key, base, model, sysPrompt, histList, userPrompt,
                    onDelta = { delta ->
                        mainHandler.post {
                            _messages.value = _messages.value.map {
                                if (it.id == msgId) it.copy(text = it.text + delta) else it
                            }
                            speechBuf.append(delta)
                            val curBuf = speechBuf.toString()
                            val endsClause = curBuf.contains("。") || curBuf.contains("！") || curBuf.contains("？") || curBuf.contains("!") || curBuf.contains("?") || curBuf.contains("\n") || ((curBuf.contains("，") || curBuf.contains(",")) && curBuf.length >= 10)
                            if (endsClause) {
                                enqueueStreamingTTSFragment(curBuf, streamToken)
                                startedStreamSpeech = true
                                speechBuf.clear()
                            }
                        }
                    }
                )
                mainHandler.post {
                    if (ok && reply.isNotBlank()) {
                        _messages.value = _messages.value.map { it ->
                            if (it.id == msgId) it.copy(
                                text = it.text.ifBlank { reply },
                                actionHint = it.actionHint ?: "☁️ ${prov.label} ($model)"
                            ) else it
                        }
                        val rem = speechBuf.toString().trim()
                        if (rem.isNotEmpty()) {
                            enqueueStreamingTTSFragment(rem, streamToken)
                            startedStreamSpeech = true
                        } else if (!startedStreamSpeech) {
                            speakOfflineTTS(reply)
                        }
                        finishStreamingTTSSession(streamToken)
                    } else {
                        val finalText = "☁️ ${prov.label} 请求失败：$reply"
                        _messages.value = _messages.value.map { if (it.id == msgId) it.copy(text = finalText) else it }
                        finishStreamingTTSSession(streamToken)
                    }
                    _isGenerating.value = false
                }
            }.start()
            return
        }

        val watchdog = Runnable {
            if (_isGenerating.value) {
                LlamaNativeBridge.nativeCancel()
                _messages.value = _messages.value.map {
                    if (it.id == msgId && it.text.isBlank()) it.copy(text = "本地模型响应超时，建议切换 1.5B/0.5B 或云端 API 试试看♪") else it
                }
                _isGenerating.value = false
            }
        }
        mainHandler.postDelayed(watchdog, 28000L)
        llmExecutor.execute {
            val out = try {
                val rawBytes = LlamaNativeBridge.nativeGenerateBytes(fullPrompt.toByteArray(Charsets.UTF_8), object : LlamaTokenCallback {
                    override fun onTokenBytes(utf8Bytes: ByteArray) {
                        val txt = String(utf8Bytes, Charsets.UTF_8)
                        mainHandler.post {
                            _messages.value = _messages.value.map { if (it.id == msgId) it.copy(text = txt) else it }
                        }
                    }
                })
                String(rawBytes, Charsets.UTF_8).trim()
            } catch (t: Throwable) {
                ""
            }
            val finalText = out.ifEmpty { smartInCharacterFallback(userPrompt, persona) }
            mainHandler.removeCallbacks(watchdog)
            mainHandler.post {
                _messages.value = _messages.value.map { if (it.id == msgId) it.copy(text = finalText) else it }
                _isGenerating.value = false
                speakOfflineTTS(finalText)
            }
        }
    }

    private fun smartInCharacterFallback(prompt: String, persona: CharacterFilter): String {
        val p = prompt.lowercase()
        val name = persona.displayName(AppLanguage.ZH_HANS)
        if (p.contains("你是") || p.contains("你叫") || p.contains("谁")) {
            return "我是放课后茶会（HTT）的${name}呀！现在正坐在副驾陪你一起出发呢，想听歌、查路线还是找好吃的都可以跟我说哦~"
        }
        if (p.contains("笨蛋") || p.contains("傻")) {
            return "才、才不是笨蛋呢！${name}只是刚才在想下午茶的草莓蛋糕啦，再跟我聊点别的嘛！"
        }
        if (p.contains("你好") || p.contains("哈喽") || p.contains("在吗")) {
            return "嗨嗨！${name}一直都在哦，随时准备陪你出发进行！"
        }
        return "收到啦！我是${name}，随时都在副驾陪着你，可以让我帮你「导航到某个地方」「切一首轻音」或「路况汇报」哦♪"
    }

    private fun voicePacksDir(): File {
        val d = File(context.filesDir, "VoicePacks")
        if (!d.exists()) d.mkdirs()
        return d
    }

    fun refreshInstalledVoicePacks() {
        val list = voicePacksDir().listFiles()?.filter { it.isDirectory && File(it, "model.onnx").exists() }?.map { it.name }?.sorted() ?: emptyList()
        _installedVoicePacks.value = list
    }

    fun selectVoicePack(name: String) {
        _activeVoicePackName.value = name
        prefs.edit().putString("active_voice_pack", name).apply()
        _voicePackStatus.value = if (name.isEmpty()) "已切回系统情感语音" else "已激活离线音色包：$name"
    }

    fun deleteVoicePack(name: String) {
        try { File(voicePacksDir(), name).deleteRecursively() } catch (_: Throwable) {}
        if (_activeVoicePackName.value == name) {
            _activeVoicePackName.value = ""
            prefs.edit().putString("active_voice_pack", "").apply()
            synchronized(sherpaLock) {
                try { sherpaOfflineTts?.release() } catch (_: Throwable) {}
                sherpaOfflineTts = null
                loadedSherpaPackName = ""
            }
        }
        refreshInstalledVoicePacks()
        _voicePackStatus.value = "已删除音色包：$name"
    }

    fun importVoicePackFromUri(uri: Uri) {
        Thread {
            try {
                _voicePackStatus.value = "正在导入并解压离线音色包..."
                val packName = "htt_5chars_" + (System.currentTimeMillis() % 10000)
                val destDir = File(voicePacksDir(), packName)
                if (destDir.exists()) destDir.deleteRecursively()
                destDir.mkdirs()
                context.contentResolver.openInputStream(uri)?.use { rawIn ->
                    ZipInputStream(rawIn).use { zis ->
                        var entry = zis.nextEntry
                        val buf = ByteArray(8192)
                        while (entry != null) {
                            val name = entry.name
                            val lower = name.lowercase()
                            if (!entry.isDirectory && (lower.endsWith(".onnx") || lower.endsWith("tokens.txt") || lower.endsWith("lexicon.txt") || name.contains("dict/"))) {
                                val outFile = if (name.contains("dict/")) {
                                    val sub = name.substringAfter("dict/")
                                    File(File(destDir, "dict"), sub)
                                } else {
                                    File(destDir, File(name).name)
                                }
                                outFile.parentFile?.mkdirs()
                                outFile.outputStream().use { fos ->
                                    var r = zis.read(buf)
                                    while (r > 0) {
                                        fos.write(buf, 0, r)
                                        r = zis.read(buf)
                                    }
                                }
                            }
                            zis.closeEntry()
                            entry = zis.nextEntry
                        }
                    }
                }
                if (!File(destDir, "model.onnx").exists() || !File(destDir, "tokens.txt").exists()) {
                    destDir.deleteRecursively()
                    _voicePackStatus.value = "导入失败：压缩包内缺少 model.onnx 或 tokens.txt"
                    return@Thread
                }
                refreshInstalledVoicePacks()
                selectVoicePack(packName)
            } catch (e: Throwable) {
                _voicePackStatus.value = "导入失败：${e.message}"
            }
        }.start()
    }

    private fun ensureSherpaOfflineTts(): OfflineTts? {
        val pack = _activeVoicePackName.value
        if (pack.isBlank()) return null
        if (loadedSherpaPackName == pack && sherpaOfflineTts != null) return sherpaOfflineTts
        val dir = File(voicePacksDir(), pack)
        val modelFile = File(dir, "model.onnx")
        val tokensFile = File(dir, "tokens.txt")
        val lexiconFile = File(dir, "lexicon.txt")
        val dictDir = File(dir, "dict")
        val jiebaDict = File(dictDir, "jieba.dict.utf8")
        if (!modelFile.exists() || !tokensFile.exists() || !lexiconFile.exists() || !jiebaDict.exists()) {
            _voicePackStatus.value = "⚠️ 离线包缺少 lexicon.txt 或 dict 分词字典，已拦截防杂音并切回系统语音"
            return null
        }
        try { sherpaOfflineTts?.release() } catch (_: Throwable) {}
        sherpaOfflineTts = null
        loadedSherpaPackName = ""
        return try {
            val config = OfflineTtsConfig(
                model = OfflineTtsModelConfig(
                    vits = OfflineTtsVitsModelConfig(
                        model = modelFile.absolutePath,
                        lexicon = lexiconFile.absolutePath,
                        tokens = tokensFile.absolutePath,
                        dictDir = dictDir.absolutePath,
                        noiseScale = 0.50f,
                        noiseScaleW = 0.60f,
                        lengthScale = 1.0f
                    ),
                    numThreads = 2,
                    provider = "cpu"
                ),
                maxNumSentences = 1
            )
            val tts = OfflineTts(config = config)
            sherpaOfflineTts = tts
            loadedSherpaPackName = pack
            tts
        } catch (_: Throwable) {
            null
        }
    }

    private fun currentSpeakerSid(): Int {
        return when (audioManager.selectedCharacter.value.name.uppercase()) {
            "YUI" -> 0
            "MIO" -> 1
            "RITSU" -> 2
            "MUGI" -> 3
            "AZUSA" -> 4
            else -> 0
        }
    }

    private fun writeWavFile(samples: FloatArray, sampleRate: Int, outFile: File) {
        val dataSize = samples.size * 2
        val totalSize = 36 + dataSize
        outFile.outputStream().use { os ->
            fun writeStr(s: String) = os.write(s.toByteArray(Charsets.US_ASCII))
            fun writeIntLE(v: Int) {
                os.write(v and 0xff); os.write((v shr 8) and 0xff); os.write((v shr 16) and 0xff); os.write((v shr 24) and 0xff)
            }
            fun writeShortLE(v: Int) {
                os.write(v and 0xff); os.write((v shr 8) and 0xff)
            }
            writeStr("RIFF"); writeIntLE(totalSize); writeStr("WAVE")
            writeStr("fmt "); writeIntLE(16); writeShortLE(1); writeShortLE(1)
            writeIntLE(sampleRate); writeIntLE(sampleRate * 2); writeShortLE(2); writeShortLE(16)
            writeStr("data"); writeIntLE(dataSize)
            val pcmBuf = ByteArray(dataSize)
            for (i in samples.indices) {
                val clamped = (samples[i] * 32767.0f).toInt().coerceIn(-32768, 32767)
                pcmBuf[i * 2] = (clamped and 0xff).toByte()
                pcmBuf[i * 2 + 1] = ((clamped shr 8) and 0xff).toByte()
            }
            os.write(pcmBuf)
        }
    }

    fun saveCustomTtsEndpoint(url: String) {
        val cleaned = url.trim()
        _customTtsEndpointUrl.value = cleaned
        prefs.edit().putString("custom_tts_url", cleaned).apply()
        _voicePackStatus.value = if (cleaned.isEmpty()) "已切换为本地零成本情感语音" else "已保存本地克隆音服务地址，对讲时优先使用"
    }

    fun stopAllSpeech() {
        ttsSessionToken++
        try { clonedMediaPlayer?.stop(); clonedMediaPlayer?.release() } catch (_: Throwable) {}
        clonedMediaPlayer = null
        try { tts?.stop() } catch (_: Throwable) {}
        _isTtsSpeaking.value = false
    }

    fun cancelCurrentGeneration() {
        try { LlamaNativeBridge.nativeCancel() } catch (_: Throwable) {}
        _isGenerating.value = false
        stopAllSpeech()
    }

    @Volatile private var ttsSessionToken: Int = 0

    private fun intToChineseSpoken(n: Int): String {
        val digits = arrayOf("零","一","二","三","四","五","六","七","八","九")
        if (n < 0) return "负" + intToChineseSpoken(-n)
        if (n < 10) return digits[n]
        if (n < 20) return "十" + if (n % 10 == 0) "" else digits[n % 10]
        if (n < 100) {
            val t = n / 10; val u = n % 10
            return digits[t] + "十" + if (u == 0) "" else digits[u]
        }
        if (n < 1000) {
            val h = n / 100; val rem = n % 100
            if (rem == 0) return digits[h] + "百"
            if (rem < 10) return digits[h] + "百零" + digits[rem]
            if (rem < 20) return digits[h] + "百一十" + if (rem % 10 == 0) "" else digits[rem % 10]
            return digits[h] + "百" + intToChineseSpoken(rem)
        }
        if (n < 10000) {
            val th = n / 1000; val rem = n % 1000
            if (rem == 0) return digits[th] + "千"
            if (rem < 100) return digits[th] + "千零" + intToChineseSpoken(rem)
            return digits[th] + "千" + intToChineseSpoken(rem)
        }
        return n.toString().map { digits[it.digitToIntOrNull() ?: 0] }.joinToString("")
    }

    private fun sanitizeForChineseVITS(raw: String): String {
        val digitMap = mapOf('0' to '零','1' to '一','2' to '二','3' to '三','4' to '四','5' to '五','6' to '六','7' to '七','8' to '八','9' to '九')
        var s = raw
        s = Regex("(\\d{1,2}):(\\d{2})").replace(s) { m ->
            val h = m.groupValues[1].toIntOrNull() ?: 0
            val minVal = m.groupValues[2].toIntOrNull() ?: 0
            val hStr = if (h == 2) "两" else intToChineseSpoken(h)
            val minPart = when {
                minVal == 0 -> "整"
                minVal < 10 -> "零" + intToChineseSpoken(minVal) + "分"
                else -> intToChineseSpoken(minVal) + "分"
            }
            "${hStr}点${minPart}"
        }
        s = Regex("(\\d{4})年").replace(s) { m ->
            m.groupValues[1].map { digitMap[it] ?: it }.joinToString("") + "年"
        }
        s = Regex("(\\d+)\\.(\\d+)").replace(s) { m ->
            val left = m.groupValues[1].toIntOrNull() ?: 0
            val right = m.groupValues[2].map { digitMap[it] ?: it }.joinToString("")
            "${intToChineseSpoken(left)}点${right}"
        }
        s = Regex("\\d+").replace(s) { m ->
            val v = m.value
            if (v.length <= 4) intToChineseSpoken(v.toIntOrNull() ?: 0) else v.map { digitMap[it] ?: it }.joinToString("")
        }
        s = s
            .replace(Regex("[“”‘’\"「」『』《》【】\\[\\]()（）*#`~_]+"), "")
            .replace(Regex("[\\r\\n]+"), "。")
            .replace(Regex("[：:;；]+"), "，")
            .replace(Regex("\\.{2,}|…+"), "，")
        val sb = StringBuilder()
        for (ch in s) {
            when {
                digitMap.containsKey(ch) -> sb.append(digitMap[ch])
                ch in '\u4E00'..'\u9FFF' || ch in charArrayOf('，','。','！','？',',','.','!','?') -> sb.append(ch)
            }
        }
        return sb.toString().replace(Regex("[，,。\\.！？!?]{2,}"), "，").trim('，',',','。','！','？','!','?',' ')
    }

    private fun splitIntoShortChunks(text: String, maxLen: Int = 22): List<String> {
        val norm = sanitizeForChineseVITS(text)
        if (norm.isEmpty()) return emptyList()
        val rawParts = norm.split(Regex("[。！？!?，,]")).map { it.trim() }.filter { it.length >= 2 }
        val chunks = mutableListOf<String>()
        var cur = ""
        for (part in rawParts) {
            if (part.length > maxLen) {
                if (cur.isNotEmpty()) { chunks.add(cur); cur = "" }
                var idx = 0
                while (idx < part.length) {
                    val sub = part.substring(idx, minOf(idx + maxLen, part.length))
                    if (sub.length >= 2) chunks.add(sub)
                    idx += maxLen
                }
            } else if (cur.isEmpty()) {
                cur = part
            } else if (cur.length + part.length + 1 <= maxLen) {
                cur = "$cur，$part"
            } else {
                chunks.add(cur)
                cur = part
            }
        }
        if (cur.isNotEmpty()) chunks.add(cur)
        return chunks
    }

    fun speakPartyLine(text: String) {
        val prev = _enableVoiceBroadcast.value
        _enableVoiceBroadcast.value = true
        speakOfflineTTS(text)
        _enableVoiceBroadcast.value = prev
    }

    fun stopPartyVoice() {
        stopAllSpeech()
    }

    private fun speakOfflineTTS(text: String) {
        if (!_enableVoiceBroadcast.value) return
        val rawClean = text.replace(Regex("\\[[^\\]]+]"), "").replace(Regex("【[^】]+】"), "").replace("（本地 GGUF 已加速）", "").trim()
        if (rawClean.isEmpty()) return
        val clean = KOnPolyphoneNormalizer.normalizeForTts(rawClean, _ttsAccent.value == KOnAITTSAccent.CANTONESE)
        val emotion = when {
            text.contains("温柔") || text.contains("安慰") || text.contains("关心") -> "温柔"
            text.contains("撒娇") || text.contains("委屈") || text.contains("呜") -> "撒娇"
            text.contains("慌张") || text.contains("吐槽") || text.contains("急") -> "慌张"
            text.contains("元气") || text.contains("兴奋") || text.contains("耶") -> "元气"
            else -> "开心"
        }
        val endpoint = effectiveCloudTtsEndpoint()
        val pack = _activeVoicePackName.value
        if (endpoint.isNotEmpty() || pack.isNotBlank()) {
            val chunks = splitIntoShortChunks(clean, 22)
            if (chunks.isEmpty()) {
                speakAndroidEmotionProsody(clean, emotion)
                return
            }
            val token = ++ttsSessionToken
            _isTtsSpeaking.value = true
            speakChunkQueue(chunks, 0, emotion, endpoint, token, clean)
            return
        }
        speakAndroidEmotionProsody(clean, emotion)
    }

    private fun speakChunkQueue(chunks: List<String>, index: Int, emotion: String, endpoint: String, token: Int, fullFallback: String) {
        if (token != ttsSessionToken) return
        if (index >= chunks.size) {
            mainHandler.post { if (token == ttsSessionToken) _isTtsSpeaking.value = false }
            return
        }
        val chunk = chunks[index]
        if (endpoint.isNotEmpty()) {
            Thread {
                try {
                    val conn = openCloudTtsConnection(endpoint, chunk, emotion)
                    if (conn.responseCode == 200) {
                        val bytes = conn.inputStream.readBytes()
                        conn.disconnect()
                        if (bytes.size > 512 && token == ttsSessionToken) {
                            val ext = if (endpoint.contains("siliconflow.cn")) "mp3" else "wav"
                            val tmp = File(context.cacheDir, "htt_cloned_tts.$ext")
                            tmp.writeBytes(bytes)
                            playWavThenNext(tmp, chunks, index, emotion, endpoint, token, fullFallback)
                            return@Thread
                        }
                    } else {
                        conn.disconnect()
                    }
                } catch (_: Throwable) {}
                if (token == ttsSessionToken) {
                    mainHandler.post { _voicePackStatus.value = "⚠️ 克隆音服务未连通，已切回本地语音" }
                    speakLocalChunkQueue(chunks, index, emotion, token, fullFallback)
                }
            }.start()
            return
        }
        speakLocalChunkQueue(chunks, index, emotion, token, fullFallback)
    }

    private fun speakLocalChunkQueue(chunks: List<String>, index: Int, emotion: String, token: Int, fullFallback: String) {
        if (token != ttsSessionToken) return
        val pack = _activeVoicePackName.value
        if (pack.isNotBlank()) {
            val chunk = chunks[index]
            Thread {
                try {
                    val wavFile = File(context.cacheDir, "htt_offline_tts.wav")
                    val generatedOk = synchronized(sherpaLock) {
                        val tts = ensureSherpaOfflineTts()
                        if (tts != null) {
                            val speed = when (emotion) {
                                "元气", "慌张" -> 0.89f
                                "温柔", "撒娇" -> 0.82f
                                else -> 0.86f
                            }
                            val audio = tts.generate(text = chunk, sid = currentSpeakerSid(), speed = speed)
                            if (audio.samples.isNotEmpty()) {
                                writeWavFile(audio.samples, audio.sampleRate, wavFile)
                                true
                            } else false
                        } else false
                    }
                    if (generatedOk && token == ttsSessionToken) {
                        playWavThenNext(wavFile, chunks, index, emotion, "", token, fullFallback)
                        return@Thread
                    }
                } catch (_: Throwable) {}
                if (token == ttsSessionToken) {
                    mainHandler.post { speakAndroidEmotionProsody(fullFallback, emotion) }
                }
            }.start()
            return
        }
        mainHandler.post { speakAndroidEmotionProsody(fullFallback, emotion) }
    }

    private fun playWavThenNext(wavFile: File, chunks: List<String>, index: Int, emotion: String, endpoint: String, token: Int, fullFallback: String) {
        mainHandler.post {
            if (token != ttsSessionToken) return@post
            try {
                clonedMediaPlayer?.release()
                AudioFocusCoordinator.acquireDuck("llm_tts")
                val mp = MediaPlayer().apply {
                    setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .apply {
                                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                                    setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL)
                                }
                            }
                            .build()
                    )
                    setDataSource(wavFile.absolutePath)
                    setOnCompletionListener { player ->
                        runCatching { player.release() }
                        if (clonedMediaPlayer === player) clonedMediaPlayer = null
                        if (token == ttsSessionToken) {
                            speakChunkQueue(chunks, index + 1, emotion, endpoint, token, fullFallback)
                        } else {
                            AudioFocusCoordinator.releaseDuck("llm_tts")
                        }
                    }
                    setOnErrorListener { player, _, _ ->
                        runCatching { player.release() }
                        if (clonedMediaPlayer === player) clonedMediaPlayer = null
                        AudioFocusCoordinator.releaseDuck("llm_tts")
                        if (token == ttsSessionToken) _isTtsSpeaking.value = false
                        true
                    }
                    prepare()
                    start()
                }
                clonedMediaPlayer = mp
            } catch (_: Throwable) {
                AudioFocusCoordinator.releaseDuck("llm_tts")
                speakAndroidEmotionProsody(fullFallback, emotion)
            }
        }
    }

    private fun speakAndroidEmotionProsody(clean: String, emotion: String) {
        if (!ttsReady) {
            _isTtsSpeaking.value = false
            return
        }
        val (pitch, rate) = when (emotion) {
            "温柔" -> 1.04f to 0.94f
            "撒娇" -> 1.24f to 0.98f
            "慌张" -> 1.20f to 1.15f
            "元气" -> 1.18f to 1.08f
            else -> 1.12f to 1.04f
        }
        mainHandler.postDelayed({
            try {
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) { _isTtsSpeaking.value = true }
                    override fun onDone(utteranceId: String?) { _isTtsSpeaking.value = false }
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) { _isTtsSpeaking.value = false }
                })
                _isTtsSpeaking.value = true
                tts?.language = _ttsAccent.value.locale
                tts?.setPitch(pitch)
                tts?.setSpeechRate(rate)
                val spokenText = KOnPolyphoneNormalizer.normalizeForTts(clean, _ttsAccent.value == KOnAITTSAccent.CANTONESE)
                tts?.speak(spokenText, TextToSpeech.QUEUE_FLUSH, null, "htt_ai_${System.currentTimeMillis()}")
            } catch (_: Throwable) {
                _isTtsSpeaking.value = false
            }
        }, 350L)
    }

    private fun extractDirectNavDestination(text: String): String {
        var q = text
        val triggers = listOf(
            "帮我导航到", "请帮我导航到", "给我导航到", "导航到",
            "帮我导航去", "请帮我导航去", "给我导航去", "导航去",
            "帮我规划路线到", "规划路线到", "路线到", "帮我导航",
            "带我去", "带我到", "开车去", "骑车去", "骑行去",
            "步行去", "走路去", "坐地铁去", "坐公交去", "navigate to"
        )
        for (t in triggers) {
            val idx = q.indexOf(t, ignoreCase = true)
            if (idx >= 0) {
                q = q.substring(idx + t.length)
                break
            }
        }
        listOf("吧", "啊", "呀", "呢", "哦", "一下", "谢谢", "。", "！", "!", "?", "？").forEach {
            q = q.replace(it, "")
        }
        return q.trim()
    }

    private fun searchDirectDestinationAndNavigate(destQuery: String, persona: CharacterFilter) {
        val speaker = persona.displayName(AppLanguage.ZH_HANS)
        val origin = audioManager.userCoordinate.value
        Thread {
            val raw = try {
                com.tomy.httnavicompanion.data.MapAndRouteEngine.searchPlacesOnline(context, destQuery, origin)
            } catch (_: Throwable) {
                emptyList()
            }
            val matches = raw.map { item ->
                val d = com.tomy.httnavicompanion.data.CoordinateConverter.distanceMeters(origin, item.coordinate)
                KOnAINearbyPlace(
                    name = item.name,
                    address = item.address,
                    distanceMeters = d,
                    latitude = item.coordinate.latitude,
                    longitude = item.coordinate.longitude
                )
            }.take(5)

            mainHandler.post {
                _isGenerating.value = false
                val best = matches.firstOrNull()
                if (best == null) {
                    val cur = _messages.value.toMutableList()
                    cur.add(
                        KOnAIChatMessage(
                            isUser = false,
                            speakerName = speaker,
                            emotionTag = "委屈",
                            text = "呜呜，地图里暂时没搜到「$destQuery」，要不要加上城市或区名再说一次（比如「深圳丹竹头地铁站」）？",
                            actionHint = "未找到：$destQuery"
                        )
                    )
                    _messages.value = cur
                } else {
                    navigateToNearbyPlace(best)
                    val distStr = if (best.distanceMeters < 1000.0) "${best.distanceMeters.toInt()}米" else String.format("%.1f公里", best.distanceMeters / 1000.0)
                    val reply = "好耶！已经为你规划好前往「${best.name}」（距你约 $distStr）的路线啦！点击下方「一键导航」或关闭弹窗即可查看导航地图！"
                    val cur = _messages.value.toMutableList()
                    cur.add(
                        KOnAIChatMessage(
                            isUser = false,
                            speakerName = speaker,
                            emotionTag = "元气",
                            text = reply,
                            actionHint = "🧭 已规划路线：${best.name}（$distStr）",
                            nearbyPlaces = matches
                        )
                    )
                    _messages.value = cur
                    speakOfflineTTS(reply)
                }
            }
        }.start()
    }

    fun navigateToNearbyPlace(place: KOnAINearbyPlace) {
        audioManager.startRouteToPlace(place.name, com.tomy.httnavicompanion.data.LatLng(place.latitude, place.longitude))
    }

    private fun searchNearbyPlacesWithin3Km(keyword: String, persona: CharacterFilter) {
        val speaker = persona.displayName(AppLanguage.ZH_HANS)
        val origin = audioManager.userCoordinate.value
        Thread {
            val raw = try {
                com.tomy.httnavicompanion.data.MapAndRouteEngine.searchPlacesOnline(context, keyword, origin)
            } catch (_: Throwable) {
                emptyList()
            }
            val within3km = raw.map { item ->
                val d = com.tomy.httnavicompanion.data.CoordinateConverter.distanceMeters(origin, item.coordinate)
                KOnAINearbyPlace(
                    name = item.name,
                    address = item.address,
                    distanceMeters = d,
                    latitude = item.coordinate.latitude,
                    longitude = item.coordinate.longitude
                )
            }.filter { it.distanceMeters <= 3000.0 }
                .sortedBy { it.distanceMeters }
                .take(6)

            mainHandler.post {
                _isGenerating.value = false
                if (within3km.isEmpty()) {
                    streamStaticReply(speaker, "害羞", "附近 3 公里内暂时没搜到「$keyword」呢，前辈可以换个关键词再试试哦~", null)
                } else {
                    val reply = "帮前辈找到 3 公里内的 ${within3km.size} 家「$keyword」啦！按距离从近到远排好咯，点下面任意一家就能一键导航出发~"
                    _messages.value = _messages.value + KOnAIChatMessage(
                        isUser = false,
                        speakerName = speaker,
                        emotionTag = "开心",
                        text = reply,
                        actionHint = "📍 3 公里内找到 ${within3km.size} 个地点 · 点击一键导航",
                        nearbyPlaces = within3km
                    )
                    speakOfflineTTS(reply)
                }
            }
        }.start()
    }

    private fun buildDirectToolReply(userText: String, persona: CharacterFilter): Triple<String, String, String?>? {
        val lower = userText.lowercase()
        val speed = audioManager.currentSpeedKmh.value
        val dest = audioManager.destinationName.value
        val remKm = String.format("%.1f", audioManager.remainingRouteDistanceKm.value)
        val remMin = audioManager.remainingRouteMinutes.value
        val trackTitle = musicManager.currentTrack.value.title
        val modelTag = ""
        val nowStr = java.text.SimpleDateFormat("yyyy年M月d日 EEEE HH:mm", Locale.CHINA).format(java.util.Date())
        if (lower.contains("几点") || (lower.contains("时间") && (lower.contains("现在") || lower.contains("当前"))) || lower.contains("几号") || lower.contains("星期几")) {
            return Triple("现在是 $nowStr 哦！路上注意安排好时间，别太赶啦~", "开心", "实时系统时钟")
        }

        if (lower.contains("斗地主") || lower.contains("麻将") || lower.contains("拉密") || lower.contains("棋牌室")) {
            mainHandler.postDelayed({ onRequestOpenGameRoom?.invoke() }, 550L)
            return Triple("好耶！放学后棋牌室马上开桌，拉密牌、麻将和斗地主都准备好啦，这把可别手下留情哦！🀄", "元气", "已触发：打开放学后棋牌室")
        }

        if (lower.contains("下一首") || lower.contains("切歌")) {
            musicManager.nextTrack()
            return Triple("收到！已经切到下一首《${musicManager.currentTrack.value.title}》啦，跟着节奏一起出发吧！🎸", "开心", "已触发：轻音音乐馆下一首")
        }
        if (lower.contains("暂停音乐") || lower.contains("停一下歌")) {
            if (musicManager.isPlaying.value) musicManager.togglePlayPause()
            return Triple("音乐先帮你暂停啦，安静吹会儿风也不错呢。", "开心", "已触发：暂停轻音音乐")
        }
        if (lower.contains("放一首") || lower.contains("播放") || lower.contains("放点音乐") || lower.contains("来点音乐") || lower.contains("轻柔一点的音乐") || lower.contains("想听") || (lower.contains("轻音") && lower.contains("歌"))) {
            val matched = musicManager.playlist.value.firstOrNull { lower.contains(it.title.lowercase()) }
            if (matched != null) {
                musicManager.playSong(matched)
                return Triple("马上为你播放《${matched.title}》！轻音部 Live 开演啦！🎵", "元气", "已触发：播放《${matched.title}》")
            } else {
                if (!musicManager.isPlaying.value) musicManager.togglePlayPause()
                return Triple("已经为你响起《$trackTitle》啦，边听歌边看风景最治愈了！🎶", "开心", "已触发：播放轻音音乐")
            }
        }

        val isDirectNavIntent = (
            lower.contains("导航到") || lower.contains("导航去") || lower.contains("帮我导航") ||
            lower.contains("带我去") || lower.contains("带我到") || lower.contains("规划路线") ||
            lower.contains("路线到") || lower.contains("开车去") || lower.contains("骑车去") ||
            lower.contains("骑行去") || lower.contains("步行去") || lower.contains("走路去") ||
            lower.contains("坐地铁去") || lower.contains("坐公交去") || lower.contains("navigate to")
        ) && !lower.contains("附近") && !lower.contains("多久") && !lower.contains("多远")
        if (isDirectNavIntent) {
            val destQuery = extractDirectNavDestination(userText)
            if (destQuery.isNotBlank()) {
                when {
                    lower.contains("步行") || lower.contains("走路") -> audioManager.setTravelMode(NavigationTravelMode.WALKING)
                    lower.contains("骑车") || lower.contains("骑行") -> audioManager.setTravelMode(NavigationTravelMode.EBIKE)
                    lower.contains("坐地铁") || lower.contains("坐公交") -> audioManager.setTravelMode(NavigationTravelMode.TRANSIT)
                    lower.contains("开车") || lower.contains("驾车") -> audioManager.setTravelMode(NavigationTravelMode.DRIVING)
                }
                searchDirectDestinationAndNavigate(destQuery, persona)
                return Triple("__ASYNC_NEARBY__", "元气", null)
            }
        }

        // 当前位置周边景点实景导游（"介绍一下附近景点" / "这里有什么好玩" / "阿唯阿唯，附近有什么景点"）
        if ((lower.contains("介绍") || lower.contains("好玩") || lower.contains("景点") || lower.contains("什么地方")) &&
            (lower.contains("附近") || lower.contains("这里") || lower.contains("当前") || lower.contains("周边") || lower.contains("景点"))
        ) {
            Thread {
                val u = audioManager.userCoordinate.value
                val spots = runCatching {
                    com.tomy.httnavicompanion.data.MapAndRouteEngine.searchPlacesOnline(context, "景点 公园", u)
                        .take(5)
                        .map { "${it.name}${if (it.address.isNotBlank()) "（${it.address}）" else ""}" }
                }.getOrDefault(emptyList())
                val ctx = if (spots.isEmpty()) {
                    "当前 GPS 坐标：${String.format("%.4f, %.4f", u.latitude, u.longitude)}，请热情介绍周边环境与旅途贴士。"
                } else {
                    "当前 GPS 坐标：${String.format("%.4f, %.4f", u.latitude, u.longitude)}；附近真实景点/地标：${spots.joinToString("、")}。请用可爱导游口吻介绍其中 2~3 处。"
                }
                mainHandler.post {
                    runRealLlamaInference(userText, persona, persona.displayName(AppLanguage.ZH_HANS), "🗺️ 附近景点实景导游", ctx)
                }
            }.start()
            return Triple("__ASYNC_NEARBY__", "开心", null)
        }

        if (lower.contains("找一下") || lower.contains("找一个") || lower.contains("找个") || lower.contains("帮我找") || lower.contains("附近") || lower.contains("最近") || lower.contains("加油站") || lower.contains("充电站") || lower.contains("停车场") || lower.contains("去哪吃") || lower.contains("咖啡馆") || lower.contains("咖啡店")) {
            var keyword = userText
            listOf("小唯小唯", "阿唯阿唯", "小澪小澪", "阿澪阿澪", "律队长", "大小姐", "小唯", "阿唯", "小澪", "阿澪", "阿律", "阿紬", "阿梓", "梓喵，", "梓喵", "唯，", "唯", "帮我", "带我去", "我要去", "最近的", "最近", "找一下", "找一个", "找个", "搜索", "导航去", "去", "评分高的", "附近的", "附近", "3公里内", "三公里内", "，", ",").forEach {
                keyword = keyword.replace(it, "")
            }
            keyword = keyword.trim().ifEmpty { "加油站" }
            searchNearbyPlacesWithin3Km(keyword, persona)
            return Triple("__ASYNC_NEARBY__", "开心", null)
        }

        if (lower.contains("复盘") || lower.contains("吐槽") || lower.contains("牌局") || lower.contains("战绩")) {
            if (_activeModelLoaded.value && LlamaNativeBridge.isAvailable) return null
            val todaySum = todaySummaryText()
            val gs = _lastGameSummary.value.ifEmpty { "暂无最近一局记录" }
            val comment = when {
                _lastGameSummary.value.contains("你赢了") ->
                    "【田井中律】哇！最后一局赢得太帅啦，本部长甘拜下风！\n【秋山澪】节奏非常稳，律你可得好好向车友学学呢！"
                _lastGameSummary.value.isNotEmpty() ->
                    "【田井中律】最后那局就差一点点翻盘，再来一把肯定赢回来！\n【秋山澪】喝口红茶放松一下，下局一定手气爆棚。"
                else ->
                    "【田井中律】今天还没开张呢，快去棋牌室搓一把，打完我给你激情复盘！\n【秋山澪】赢了的话我请大家喝红茶哦。"
            }
            return Triple("📊 今日棋牌汇总：$todaySum\n🏁 最近一局：$gs\n$comment", "元气", "今日汇总：$todaySum")
        }

        if (lower.contains("多久") || lower.contains("路况") || lower.contains("时速") || lower.contains("到了吗") || lower.contains("汇报")) {
            val isFast = speed >= 80
            val routePart = if (audioManager.hasActiveNavigation.value) "前往「$dest」还剩 $remKm 公里，预计约 $remMin 分钟" else "当前处于自由巡航模式"
            val musicPart = if (musicManager.isPlaying.value) "，车里正放着《$trackTitle》" else ""
            val reply = when (persona) {
                CharacterFilter.YUI -> "现在车速 $speed km/h，$routePart$musicPart！到地方记得买块草莓蛋糕犒劳自己呀~ 🍰$modelTag"
                CharacterFilter.MIO -> if (isFast) "当前时速已经 $speed km/h 了，有点快请一定小心！$routePart，安全第一哦。" else "目前车速 $speed km/h 很平稳，$routePart$musicPart，继续保持就好。"
                CharacterFilter.RITSU -> "报告！时速 $speed km/h，$routePart$musicPart！全速前进，放学后茶会冲呀！🥁"
                CharacterFilter.MUGI -> "现在时速 $speed km/h，$routePart$musicPart。一路风景很好呢，不用着急，慢慢享受旅程吧~ ☕"
                else -> "前辈，当前时速 $speed km/h，$routePart$musicPart。我会持续帮你盯着前方路口的。"
            }
            return Triple(reply, if (isFast) "慌张" else "开心", null)
        }

        if (lower.contains("记住") || lower.contains("我喜欢") || lower.contains("以后叫我")) {
            return Triple("嗯嗯，我已经在茶会小本本里记下来啦！以后聊天都会记得这件事的~ 📝", "开心", "已写入本地长期记忆")
        }

        return null
    }

    private val streamTtsLock = Any()
    private val streamTtsQueue = mutableListOf<String>()
    @Volatile private var streamTtsPlaying = false
    @Volatile private var streamTtsEmotion = "开心"
    @Volatile private var streamTtsEndpoint = ""

    private fun beginStreamingTTSSession(emotion: String): Int {
        val tok = ++ttsSessionToken
        synchronized(streamTtsLock) {
            streamTtsQueue.clear()
            streamTtsPlaying = false
            streamTtsEmotion = emotion
            streamTtsEndpoint = effectiveCloudTtsEndpoint()
        }
        mainHandler.post {
            clonedMediaPlayer?.stop()
            _isTtsSpeaking.value = false
        }
        return tok
    }

    private fun enqueueStreamingTTSFragment(rawFragment: String, token: Int) {
        if (!_enableVoiceBroadcast.value || token != ttsSessionToken) return
        val clean = rawFragment.replace(Regex("\\[[^\\]]+]"), "").replace(Regex("【[^】]+】"), "").trim()
        val chunks = splitIntoShortChunks(clean, 20)
        if (chunks.isEmpty()) return
        var shouldStartNow = false
        synchronized(streamTtsLock) {
            if (token != ttsSessionToken) return
            streamTtsQueue.addAll(chunks)
            if (!streamTtsPlaying) {
                streamTtsPlaying = true
                shouldStartNow = true
            }
        }
        if (shouldStartNow) {
            _isTtsSpeaking.value = true
            playNextStreamingTTSChunk(token)
        }
    }

    private fun finishStreamingTTSSession(token: Int) {
        // Nothing extra needed; queue drains naturally
    }

    private fun playNextStreamingTTSChunk(token: Int) {
        if (token != ttsSessionToken) return
        val nextChunk: String? = synchronized(streamTtsLock) {
            if (streamTtsQueue.isEmpty()) {
                streamTtsPlaying = false
                null
            } else {
                streamTtsQueue.removeAt(0)
            }
        }
        if (nextChunk == null) {
            AudioFocusCoordinator.releaseDuck("llm_tts")
            mainHandler.post { if (token == ttsSessionToken) _isTtsSpeaking.value = false }
            return
        }
        val spokenChunk = KOnPolyphoneNormalizer.normalizeForTts(nextChunk, _ttsAccent.value == KOnAITTSAccent.CANTONESE)
        val endpoint = streamTtsEndpoint.trim()
        val emotion = streamTtsEmotion
        if (endpoint.isNotEmpty() && ServerConfig.isUsableUrl(endpoint)) {
            Thread {
                try {
                    val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                        requestMethod = "POST"
                        connectTimeout = 10000
                        readTimeout = 20000
                        doOutput = true
                        setRequestProperty("Content-Type", "application/json")
                    }
                    val charName = audioManager.selectedCharacter.value.displayName(AppLanguage.ZH_HANS)
                    val bodyJson = JSONObject()
                        .put("input", spokenChunk)
                        .put("text", spokenChunk)
                        .put("voice", charName)
                        .put("character", charName)
                        .put("emotion", emotion)
                        .toString()
                    conn.outputStream.use { it.write(bodyJson.toByteArray(Charsets.UTF_8)) }
                    if (conn.responseCode == 200) {
                        val bytes = conn.inputStream.readBytes()
                        conn.disconnect()
                        if (bytes.size > 512 && token == ttsSessionToken) {
                            val tmp = File(context.cacheDir, "htt_cloned_stream_tts.mp3")
                            tmp.writeBytes(bytes)
                            mainHandler.post {
                                if (token != ttsSessionToken) return@post
                                try {
                                    clonedMediaPlayer?.release()
                                    AudioFocusCoordinator.acquireDuck("llm_tts")
                                    val mp = MediaPlayer().apply {
                                        setAudioAttributes(
                                            AudioAttributes.Builder()
                                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                                .apply {
                                                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                                                        setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL)
                                                    }
                                                }
                                                .build()
                                        )
                                        setDataSource(tmp.absolutePath)
                                        setOnCompletionListener { player ->
                                            runCatching { player.release() }
                                            if (clonedMediaPlayer === player) clonedMediaPlayer = null
                                            if (token == ttsSessionToken) playNextStreamingTTSChunk(token)
                                            else AudioFocusCoordinator.releaseDuck("llm_tts")
                                        }
                                        setOnErrorListener { player, _, _ ->
                                            runCatching { player.release() }
                                            if (clonedMediaPlayer === player) clonedMediaPlayer = null
                                            synchronized(streamTtsLock) { streamTtsPlaying = false; streamTtsQueue.clear() }
                                            AudioFocusCoordinator.releaseDuck("llm_tts")
                                            if (token == ttsSessionToken) _isTtsSpeaking.value = false
                                            true
                                        }
                                        prepare()
                                        start()
                                    }
                                    clonedMediaPlayer = mp
                                    return@post
                                } catch (_: Throwable) {}
                                synchronized(streamTtsLock) { streamTtsPlaying = false; streamTtsQueue.clear() }
                                AudioFocusCoordinator.releaseDuck("llm_tts")
                                if (token == ttsSessionToken) _isTtsSpeaking.value = false
                            }
                            return@Thread
                        }
                    } else {
                        conn.disconnect()
                    }
                } catch (_: Throwable) {}
                if (token == ttsSessionToken) {
                    mainHandler.post { _voicePackStatus.value = "⚠️ 云端克隆音未连通，已自动回退本地语音" }
                    streamTtsEndpoint = ""
                    synchronized(streamTtsLock) { streamTtsQueue.add(0, nextChunk) }
                    playNextStreamingTTSChunk(token)
                }
            }.start()
            return
        }
        val pack = _activeVoicePackName.value
        if (pack.isNotBlank()) {
            Thread {
                try {
                    val wavFile = File(context.cacheDir, "htt_offline_tts.wav")
                    val generatedOk = synchronized(sherpaLock) {
                        val tts = ensureSherpaOfflineTts()
                        if (tts != null) {
                            val speed = when (emotion) {
                                "元气", "慌张" -> 1.03f
                                "温柔", "撒娇" -> 0.94f
                                else -> 0.98f
                            }
                            val normChunk = spokenChunk
                                .replace("～", "。").replace("~", "。")
                                .replace("……", "。").replace("...", "。")
                            val subClauses = mutableListOf<Pair<String, Int>>()
                            val buf = StringBuilder()
                            val midSet = setOf('，', ',', '；', ';')
                            val longSet = setOf('。', '.', '！', '!', '？', '?', '\n', '…')
                            for (ch in normChunk) {
                                buf.append(ch)
                                when {
                                    longSet.contains(ch) -> {
                                        val t = buf.toString().trim()
                                        if (t.isNotEmpty()) {
                                            val s = if (ch == '\n' || ch == '…') t.dropLast(1) + "。" else t
                                            subClauses.add(s to 320)
                                        }
                                        buf.clear()
                                    }
                                    midSet.contains(ch) && buf.length >= 16 -> {
                                        val t = buf.toString().trim()
                                        if (t.isNotEmpty()) {
                                            subClauses.add((t.dropLast(1) + "。") to 180)
                                        }
                                        buf.clear()
                                    }
                                }
                            }
                            val rem = buf.toString().trim()
                            if (rem.isNotEmpty()) {
                                val hasEnd = rem.last() in setOf('。', '！', '？', '.', '!', '?')
                                subClauses.add((if (hasEnd) rem else "$rem。") to 120)
                            }
                            if (subClauses.isEmpty() && normChunk.isNotBlank()) subClauses.add((normChunk.trim() + "。") to 120)

                            val mergedSamples = mutableListOf<Float>()
                            var srOut = 22050
                            for ((idx, pair) in subClauses.withIndex()) {
                                val subAudio = tts.generate(text = pair.first, sid = currentSpeakerSid(), speed = speed)
                                if (subAudio.samples.isNotEmpty()) {
                                    srOut = subAudio.sampleRate
                                    for (s in subAudio.samples) mergedSamples.add(s)
                                    if (idx < subClauses.lastIndex && pair.second > 0) {
                                        val silenceCount = (srOut * pair.second) / 1000
                                        repeat(silenceCount) { mergedSamples.add(0f) }
                                    }
                                }
                            }
                            if (mergedSamples.isNotEmpty()) {
                                writeWavFile(mergedSamples.toFloatArray(), srOut, wavFile)
                                true
                            } else false
                        } else false
                    }
                    if (generatedOk && token == ttsSessionToken) {
                        mainHandler.post {
                            if (token != ttsSessionToken) return@post
                            try {
                                clonedMediaPlayer?.release()
                                AudioFocusCoordinator.acquireDuck("llm_tts")
                                val mp = MediaPlayer().apply {
                                    setAudioAttributes(
                                        AudioAttributes.Builder()
                                            .setUsage(AudioAttributes.USAGE_MEDIA)
                                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                            .apply {
                                                if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                                                    setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL)
                                                }
                                            }
                                            .build()
                                    )
                                    setDataSource(wavFile.absolutePath)
                                    setOnCompletionListener { player ->
                                        runCatching { player.release() }
                                        if (clonedMediaPlayer === player) clonedMediaPlayer = null
                                        if (token == ttsSessionToken) playNextStreamingTTSChunk(token)
                                        else AudioFocusCoordinator.releaseDuck("llm_tts")
                                    }
                                    setOnErrorListener { player, _, _ ->
                                        runCatching { player.release() }
                                        if (clonedMediaPlayer === player) clonedMediaPlayer = null
                                        AudioFocusCoordinator.releaseDuck("llm_tts")
                                        playNextStreamingTTSChunk(token)
                                        true
                                    }
                                    prepare()
                                    start()
                                }
                                clonedMediaPlayer = mp
                            } catch (_: Throwable) {
                                AudioFocusCoordinator.releaseDuck("llm_tts")
                                playNextStreamingTTSChunk(token)
                            }
                        }
                        return@Thread
                    }
                } catch (_: Throwable) {}
                playNextStreamingTTSChunk(token)
            }.start()
        } else {
            mainHandler.post { speakAndroidEmotionProsody(nextChunk, emotion) }
            synchronized(streamTtsLock) { streamTtsPlaying = false; streamTtsQueue.clear() }
        }
    }

    private fun executeCloudLLMStreamRequest(
        provider: CloudAIProvider,
        apiKey: String,
        baseUrl: String,
        modelName: String,
        systemPrompt: String,
        history: List<Pair<String, String>>,
        userPrompt: String,
        onDelta: (String) -> Unit
    ): Pair<Boolean, String> {
        return try {
            val model = modelName.trim().ifEmpty { provider.defaultModel }
            val isGeminiNative = (provider == CloudAIProvider.GEMINI || provider == CloudAIProvider.VERTEXAI)
            val endpoint = if (isGeminiNative) {
                val base = baseUrl.trim().trimEnd('/').ifEmpty { provider.defaultBaseUrl }
                "$base/models/$model:streamGenerateContent?alt=sse&key=${URLEncoder.encode(apiKey, "UTF-8")}"
            } else {
                var ep = baseUrl.trim().ifEmpty { provider.defaultBaseUrl }
                if (!ep.endsWith("/chat/completions")) ep = ep.trimEnd('/') + "/chat/completions"
                ep
            }
            val payload = if (isGeminiNative) {
                val contents = org.json.JSONArray()
                for ((role, content) in history) {
                    val gRole = if (role == "user") "user" else "model"
                    contents.put(JSONObject().put("role", gRole).put("parts", org.json.JSONArray().put(JSONObject().put("text", content))))
                }
                contents.put(JSONObject().put("role", "user").put("parts", org.json.JSONArray().put(JSONObject().put("text", userPrompt))))
                JSONObject()
                    .put("systemInstruction", JSONObject().put("parts", org.json.JSONArray().put(JSONObject().put("text", systemPrompt))))
                    .put("contents", contents)
                    .put("generationConfig", JSONObject().put("temperature", 0.6).put("maxOutputTokens", 512))
            } else {
                val msgs = org.json.JSONArray()
                msgs.put(JSONObject().put("role", "system").put("content", systemPrompt))
                for ((role, content) in history) msgs.put(JSONObject().put("role", role).put("content", content))
                msgs.put(JSONObject().put("role", "user").put("content", userPrompt))
                JSONObject()
                    .put("model", model)
                    .put("messages", msgs)
                    .put("temperature", 0.6)
                    .put("max_tokens", 512)
                    .put("stream", true)
            }
            val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 12000
                readTimeout = 30000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                if (!isGeminiNative) {
                    setRequestProperty("Authorization", "Bearer $apiKey")
                    if (endpoint.contains("googleapis.com", ignoreCase = true) || endpoint.contains("gemini", ignoreCase = true)) {
                        setRequestProperty("x-goog-api-key", apiKey)
                    }
                }
            }
            conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            if (code !in 200..299) {
                val resp = conn.errorStream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                conn.disconnect()
                val errMsg = try {
                    val trimmed = resp.trim()
                    val obj = if (trimmed.startsWith("[")) org.json.JSONArray(trimmed).optJSONObject(0) else JSONObject(trimmed)
                    obj?.optJSONObject("error")?.optString("message")?.ifBlank { resp } ?: resp
                } catch (_: Throwable) { resp }
                return false to "HTTP $code: ${errMsg.take(180)}"
            }
            val full = StringBuilder()
            conn.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                var line: String?
                while (reader.readLine().also { line = it } != null) {
                    val l = line ?: continue
                    if (!l.startsWith("data:")) continue
                    val js = l.removePrefix("data:").trim()
                    if (js.isEmpty() || js == "[DONE]") continue
                    try {
                        val obj = JSONObject(js)
                        val delta = if (isGeminiNative) {
                            obj.optJSONArray("candidates")?.optJSONObject(0)
                                ?.optJSONObject("content")?.optJSONArray("parts")?.optJSONObject(0)
                                ?.optString("text", "") ?: ""
                        } else {
                            obj.optJSONArray("choices")?.optJSONObject(0)
                                ?.optJSONObject("delta")?.optString("content", "") ?: ""
                        }
                        if (delta.isNotEmpty()) {
                            full.append(delta)
                            onDelta(delta)
                        }
                    } catch (_: Throwable) {}
                }
            }
            conn.disconnect()
            val out = full.toString().trim()
            if (out.isNotEmpty()) true to out else false to "云端返回为空"
        } catch (t: Throwable) {
            false to (t.localizedMessage ?: "网络请求异常")
        }
    }

    private fun executeCloudLLMRequest(
        provider: CloudAIProvider,
        apiKey: String,
        baseUrl: String,
        modelName: String,
        systemPrompt: String,
        history: List<Pair<String, String>>,
        userPrompt: String
    ): Pair<Boolean, String> {
        return try {
            if (provider == CloudAIProvider.GEMINI || provider == CloudAIProvider.VERTEXAI) {
                val model = modelName.trim().ifEmpty { provider.defaultModel }
                val base = baseUrl.trim().trimEnd('/').ifEmpty { provider.defaultBaseUrl }
                val endpoint = "$base/models/$model:generateContent?key=${URLEncoder.encode(apiKey, "UTF-8")}"
                val contents = org.json.JSONArray()
                for ((role, content) in history) {
                    val gRole = if (role == "user") "user" else "model"
                    contents.put(JSONObject().put("role", gRole).put("parts", org.json.JSONArray().put(JSONObject().put("text", content))))
                }
                contents.put(JSONObject().put("role", "user").put("parts", org.json.JSONArray().put(JSONObject().put("text", userPrompt))))
                val payload = JSONObject()
                    .put("systemInstruction", JSONObject().put("parts", org.json.JSONArray().put(JSONObject().put("text", systemPrompt))))
                    .put("contents", contents)
                    .put("generationConfig", JSONObject().put("temperature", 0.6).put("maxOutputTokens", 512))
                val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 12000
                    readTimeout = 20000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }
                conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val resp = stream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                conn.disconnect()
                if (code !in 200..299) {
                    val errMsg = try {
                        val trimmed = resp.trim()
                        val obj = if (trimmed.startsWith("[")) org.json.JSONArray(trimmed).optJSONObject(0) else JSONObject(trimmed)
                        obj?.optJSONObject("error")?.optString("message")?.ifBlank { resp } ?: resp
                    } catch (_: Throwable) { resp }
                    return false to "HTTP $code: ${errMsg.take(180)}"
                }
                val text = JSONObject(resp)
                    .optJSONArray("candidates")?.optJSONObject(0)
                    ?.optJSONObject("content")?.optJSONArray("parts")?.optJSONObject(0)
                    ?.optString("text", "")?.trim() ?: ""
                if (text.isNotEmpty()) true to text else false to "Gemini 返回为空"
            } else {
                val model = modelName.trim().ifEmpty { provider.defaultModel }
                var endpoint = baseUrl.trim().ifEmpty { provider.defaultBaseUrl }
                if (!endpoint.endsWith("/chat/completions")) {
                    endpoint = endpoint.trimEnd('/') + "/chat/completions"
                }
                val msgs = org.json.JSONArray()
                msgs.put(JSONObject().put("role", "system").put("content", systemPrompt))
                for ((role, content) in history) {
                    msgs.put(JSONObject().put("role", role).put("content", content))
                }
                msgs.put(JSONObject().put("role", "user").put("content", userPrompt))
                val payload = JSONObject()
                    .put("model", model)
                    .put("messages", msgs)
                    .put("temperature", 0.6)
                    .put("max_tokens", 512)
                val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 12000
                    readTimeout = 20000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                    setRequestProperty("Authorization", "Bearer $apiKey")
                    if (endpoint.contains("googleapis.com", ignoreCase = true) || endpoint.contains("gemini", ignoreCase = true)) {
                        setRequestProperty("x-goog-api-key", apiKey)
                    }
                }
                conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val resp = stream?.bufferedReader(Charsets.UTF_8)?.readText() ?: ""
                conn.disconnect()
                if (code !in 200..299) {
                    val errMsg = try {
                        val trimmed = resp.trim()
                        val obj = if (trimmed.startsWith("[")) org.json.JSONArray(trimmed).optJSONObject(0) else JSONObject(trimmed)
                        obj?.optJSONObject("error")?.optString("message")?.ifBlank { resp } ?: resp
                    } catch (_: Throwable) { resp }
                    return false to "HTTP $code: ${errMsg.take(180)}"
                }
                val text = JSONObject(resp)
                    .optJSONArray("choices")?.optJSONObject(0)
                    ?.optJSONObject("message")?.optString("content", "")?.trim() ?: ""
                if (text.isNotEmpty()) true to text else false to "云端返回为空"
            }
        } catch (t: Throwable) {
            false to (t.message ?: "网络请求异常")
        }
    }
}
