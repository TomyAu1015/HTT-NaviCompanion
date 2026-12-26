package com.tomy.httnavicompanion.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import com.tomy.httnavicompanion.data.AudioFocusCoordinator
import com.tomy.httnavicompanion.data.KOnDiagnostics
import java.io.File
import java.io.FileOutputStream
import java.util.zip.ZipInputStream

enum class NavVoiceLanguage(val code: String) {
    JAPANESE("ja"),
    CANTONESE("yue"),
    MANDARIN("zh");

    fun displayName(uiLang: AppLanguage): String = when (this) {
        JAPANESE -> when (uiLang) {
            AppLanguage.ZH_HANS -> "🇯🇵 日语原声"
            AppLanguage.ZH_HANT -> "🇯🇵 日語原聲"
            AppLanguage.EN -> "🇯🇵 Japanese"
        }
        CANTONESE -> when (uiLang) {
            AppLanguage.ZH_HANS -> "🇭🇰 粤语"
            AppLanguage.ZH_HANT -> "🇭🇰 粵語"
            AppLanguage.EN -> "🇭🇰 Cantonese"
        }
        MANDARIN -> when (uiLang) {
            AppLanguage.ZH_HANS -> "🇨🇳 国语"
            AppLanguage.ZH_HANT -> "🇨🇳 國語"
            AppLanguage.EN -> "🇨🇳 Mandarin"
        }
    }

    fun shortLabel(uiLang: AppLanguage): String = when (this) {
        JAPANESE -> when (uiLang) {
            AppLanguage.ZH_HANS -> "日语"
            AppLanguage.ZH_HANT -> "日語"
            AppLanguage.EN -> "JA"
        }
        CANTONESE -> when (uiLang) {
            AppLanguage.ZH_HANS -> "粤语"
            AppLanguage.ZH_HANT -> "粵語"
            AppLanguage.EN -> "YUE"
        }
        MANDARIN -> when (uiLang) {
            AppLanguage.ZH_HANS -> "国语"
            AppLanguage.ZH_HANT -> "國語"
            AppLanguage.EN -> "ZH"
        }
    }

    companion object {
        fun fromCode(code: String?): NavVoiceLanguage =
            values().firstOrNull { it.code == code } ?: JAPANESE
    }
}

object KOnVoiceStitcher {
    @Volatile private var activePlayer: MediaPlayer? = null
    private val playerLock = Any()
    private val playbackGen = java.util.concurrent.atomic.AtomicInteger(0)
    val isPlaying: Boolean get() = activePlayer != null
    private const val PACK_VERSION = "v2_1250_seedvc_final"
    private val extractLock = Any()

    fun ensureBuiltInVoicePackExtracted(context: Context, langCode: String? = null, force: Boolean = false) {
        synchronized(extractLock) {
            val destDir = File(context.filesDir, "ClonedVoices")
            // 按当前选中语种惰性按需解压，避免冷启动一次性解压 1,250 条双语音频
            val targetLangs: List<String> = if (langCode != null) {
                if (langCode == "zh" || langCode == "yue") listOf(langCode) else emptyList()
            } else {
                val saved = context.getSharedPreferences("htt_cockpit_prefs", Context.MODE_PRIVATE)
                    .getString("htt_nav_voice_language", "ja") ?: "ja"
                when (saved) {
                    "zh" -> listOf("zh")
                    "yue" -> listOf("yue")
                    else -> emptyList() // 日语原声无需冷启动解压 MP3 包
                }
            }
            if (targetLangs.isEmpty()) return

            runCatching {
                destDir.mkdirs()
                val canonicalRoot = destDir.canonicalPath
                val canonicalPrefix = if (canonicalRoot.endsWith(File.separator)) canonicalRoot else canonicalRoot + File.separator
                for (code in targetLangs) {
                    val versionFile = File(destDir, ".pack_version_$code")
                    val probeNav = File(destDir, "$code/yui/turn_left.mp3")
                    val probeMascot1 = File(destDir, "$code/yui/mascot_tap_1.mp3")
                    val probeMascot2 = File(destDir, "$code/azusa/mascot_tap_3.mp3")
                    val existingVer = if (versionFile.exists()) runCatching { versionFile.readText().trim() }.getOrDefault("") else ""
                    if (!force && (existingVer == PACK_VERSION || existingVer.startsWith("custom_")) &&
                        probeNav.exists() && probeNav.length() > 1000 &&
                        probeMascot1.exists() && probeMascot1.length() > 1000 &&
                        probeMascot2.exists() && probeMascot2.length() > 1000
                    ) {
                        continue
                    }
                    val assetName = if (code == "zh") "HTT_Cloned_VoicePack_ZH.zip" else "HTT_Cloned_VoicePack_YUE.zip"
                    var count = 0
                    runCatching {
                        context.assets.open(assetName).use { rawIn ->
                            ZipInputStream(rawIn).use { zis ->
                                val buf = ByteArray(16384)
                                while (true) {
                                    val entry = zis.nextEntry ?: break
                                    val name = entry.name
                                    if (!entry.isDirectory && !name.contains("__MACOSX") && name.lowercase().endsWith(".mp3")) {
                                        val outFile = File(destDir, name)
                                        if (outFile.canonicalPath.startsWith(canonicalPrefix)) {
                                            outFile.parentFile?.mkdirs()
                                            FileOutputStream(outFile).use { fos ->
                                                while (true) {
                                                    val n = zis.read(buf)
                                                    if (n <= 0) break
                                                    fos.write(buf, 0, n)
                                                }
                                            }
                                            count++
                                        }
                                    }
                                    zis.closeEntry()
                                }
                            }
                        }
                    }
                    if (count >= 200) {
                        versionFile.writeText(PACK_VERSION)
                    }
                }
            }
        }
    }

    /** 清理非当前使用语种的已解压缓存，释放近 50% 磁盘占用（返回释放 MB 数） */
    fun clearUnusedVoicePackCache(context: Context, keepLang: NavVoiceLanguage): Double {
        synchronized(extractLock) {
            val destDir = File(context.filesDir, "ClonedVoices")
            var freed = 0L
            for (code in listOf("zh", "yue")) {
                if (keepLang.code == code) continue
                val subDir = File(destDir, code)
                if (subDir.exists()) {
                    subDir.walkTopDown().filter { it.isFile }.forEach { freed += it.length() }
                    subDir.deleteRecursively()
                }
                File(destDir, ".pack_version_$code").delete()
            }
            return freed / 1_048_576.0
        }
    }

    /**
     * 对齐 iOS KOnVoiceStitcher.importCustomVoicePack & SPEC_PART2_CLIENTS.md VoicePack_v2：
     * 导入用户本地 ZIP 语音包，自动校验 manifest.json（如存在）并安全解压音频词条到 ClonedVoices。
     */
    fun importCustomVoicePack(context: Context, uri: Uri): Pair<Int, String> {
        synchronized(extractLock) {
            val destDir = File(context.filesDir, "ClonedVoices").apply { mkdirs() }
            val canonicalRoot = destDir.canonicalPath
            val canonicalPrefix = if (canonicalRoot.endsWith(File.separator)) canonicalRoot else canonicalRoot + File.separator
            var count = 0
            var manifestInfo = ""
            return try {
                context.contentResolver.openInputStream(uri)?.use { rawIn ->
                    ZipInputStream(rawIn).use { zis ->
                        val buf = ByteArray(16384)
                        while (true) {
                            val entry = zis.nextEntry ?: break
                            val name = entry.name.replace("\\", "/")
                            val lower = name.lowercase()
                            if (!entry.isDirectory && !name.contains("__MACOSX") && !name.contains("..")) {
                                if (lower.endsWith("manifest.json")) {
                                    val bytes = zis.readBytes()
                                    val json = org.json.JSONObject(String(bytes, Charsets.UTF_8))
                                    val charId = json.optString("char_id", json.optString("character", ""))
                                    val lang = json.optString("lang", json.optString("language", ""))
                                    val ver = json.optString("version", "")
                                    manifestInfo = listOf(charId, lang, ver).filter { it.isNotBlank() }.joinToString(" · ")
                                } else if (lower.endsWith(".mp3") || lower.endsWith(".wav") || lower.endsWith(".ogg") || lower.endsWith(".m4a")) {
                                    val parts = name.split("/").filter { it.isNotBlank() }
                                    val rel = if (parts.size >= 3) parts.takeLast(3).joinToString("/") else parts.joinToString("/")
                                    val outFile = File(destDir, rel)
                                    if (outFile.canonicalPath.startsWith(canonicalPrefix)) {
                                        outFile.parentFile?.mkdirs()
                                        FileOutputStream(outFile).use { fos ->
                                            while (true) {
                                                val n = zis.read(buf)
                                                if (n <= 0) break
                                                fos.write(buf, 0, n)
                                            }
                                        }
                                        count++
                                    }
                                }
                            }
                            zis.closeEntry()
                        }
                    }
                }
                if (count > 0) {
                    val stamp = "custom_${System.currentTimeMillis()}"
                    File(destDir, ".pack_version").writeText(stamp)
                    for (code in listOf("zh", "yue")) {
                        if (File(destDir, code).exists()) {
                            File(destDir, ".pack_version_$code").writeText(stamp)
                        }
                    }
                    KOnDiagnostics.log("VoicePack", "Imported $count custom voice clips ($manifestInfo)")
                    val detail = if (manifestInfo.isNotBlank()) "（$manifestInfo）" else ""
                    count to "✅ 成功导入 $count 条离线语音$detail"
                } else {
                    0 to "⚠️ 压缩包中未检测到可用的语音音频（.mp3 / .wav / .ogg / .m4a）"
                }
            } catch (e: Exception) {
                KOnDiagnostics.log("VoicePack", "Import failed: ${e.message}")
                0 to "⚠️ 导入语音包失败：${e.message ?: "文件无法读取"}"
            }
        }
    }

    private fun resolveAtomFile(context: Context, lang: String, charId: String, key: String, allowVariant: Boolean = false): File? {
        if (allowVariant) {
            val candidates = listOf("_v3", "_v2", "").mapNotNull { suffix ->
                resolveSingleAtomFile(context, lang, charId, key + suffix)
            }
            if (candidates.isNotEmpty()) return candidates.random()
            return null
        }
        return resolveSingleAtomFile(context, lang, charId, key)
    }

    private fun resolveSingleAtomFile(context: Context, lang: String, charId: String, key: String): File? {
        for (ext in listOf("mp3", "wav", "m4a", "ogg")) {
            val f = File(context.filesDir, "ClonedVoices/$lang/$charId/$key.$ext")
            if (f.exists() && f.length() > 1000) return f
        }
        return null
    }

    fun hasClonedVoicePack(context: Context, lang: String, charId: String): Boolean {
        if (resolveAtomFile(context, lang, charId, "turn_left") != null) return true
        ensureBuiltInVoicePackExtracted(context, lang)
        return resolveAtomFile(context, lang, charId, "turn_left") != null
    }

    fun distanceAtomKey(meters: Int): String? = when {
        meters < 30 -> null
        meters <= 75 -> "dist_50"
        meters <= 125 -> "dist_100"
        meters <= 175 -> "dist_150"
        meters <= 250 -> "dist_200"
        meters <= 350 -> "dist_300"
        meters <= 450 -> "dist_400"
        meters <= 550 -> "dist_500"
        meters <= 650 -> "dist_600"
        meters <= 750 -> "dist_700"
        meters <= 850 -> "dist_800"
        meters <= 950 -> "dist_900"
        meters <= 1500 -> "dist_1k"
        meters <= 2500 -> "dist_2k"
        meters <= 4000 -> "dist_3k"
        else -> "dist_5k"
    }

    fun maneuverKey(instruction: String): String {
        val lower = instruction.lowercase()
        return when {
            lower.contains("调头") || lower.contains("掉头") || lower.contains("u-turn") || lower.contains("u turn") -> "turn_uturn"
            lower.contains("环岛") || lower.contains("迴旋處") || lower.contains("roundabout") -> "enter_roundabout"
            lower.contains("出口") || lower.contains("驶出") || lower.contains("駛出") || lower.contains("exit") -> "exit_highway"
            lower.contains("入口") || lower.contains("驶入") || lower.contains("駛入") || lower.contains("汇入") || lower.contains("匯入") || lower.contains("merge") || lower.contains("ramp") -> "enter_highway"
            lower.contains("右后") || lower.contains("右後") || lower.contains("急右") || lower.contains("sharp right") || lower.contains("左后") || lower.contains("左後") || lower.contains("急左") || lower.contains("sharp left") || lower.contains("急弯") || lower.contains("急彎") -> "sharp_turn"
            lower.contains("稍向右") || lower.contains("右前方") || lower.contains("slight right") -> "turn_slight_right"
            lower.contains("稍向左") || lower.contains("左前方") || lower.contains("slight left") -> "turn_slight_left"
            lower.contains("靠右") || lower.contains("keep right") -> "keep_right"
            lower.contains("靠左") || lower.contains("keep left") -> "keep_left"
            lower.contains("右") || lower.contains("right") -> "turn_right"
            lower.contains("左") || lower.contains("left") -> "turn_left"
            lower.contains("红绿灯") || lower.contains("紅綠燈") || lower.contains("traffic light") -> "red_light"
            else -> "go_straight"
        }
    }

    fun speakNavigation(context: Context, lang: String, charId: String, distanceMeters: Int, maneuverKey: String, onFinished: (() -> Unit)? = null): Boolean {
        val keys = mutableListOf<String>()
        distanceAtomKey(distanceMeters)?.let {
            keys.add("prefix_ahead")
            keys.add(it)
        }
        keys.add(maneuverKey)
        return playSequence(context, lang, charId, keys, allowVariantLast = true, onFinished = onFinished)
    }

    fun playEvent(context: Context, lang: String, charId: String, eventKey: String, allowVariant: Boolean = true, onFinished: (() -> Unit)? = null): Boolean {
        return playSequence(context, lang, charId, listOf(eventKey), allowVariantLast = allowVariant, onFinished = onFinished)
    }

    private var activeFocusRequest: AudioFocusRequest? = null
    private var activeAudioManager: AudioManager? = null

    private fun buildCaptureSafeSpeechAttributes(): AudioAttributes {
        val builder = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            builder.setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL)
        }
        return builder.build()
    }

    private fun requestTransientDuckFocus(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching {
                val am = context.applicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
                abandonTransientDuckFocus()
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(buildCaptureSafeSpeechAttributes())
                    .build()
                activeAudioManager = am
                activeFocusRequest = req
                am.requestAudioFocus(req)
            }
        }
    }

    private fun abandonTransientDuckFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val req = activeFocusRequest
            val am = activeAudioManager
            activeFocusRequest = null
            if (req != null && am != null) {
                runCatching { am.abandonAudioFocusRequest(req) }
            }
        }
    }

    fun playSequence(context: Context, lang: String, charId: String, keys: List<String>, allowVariantLast: Boolean = false, onFinished: (() -> Unit)? = null): Boolean {
        fun lookup(list: List<String>): List<File> =
            list.mapIndexedNotNull { idx, k ->
                val useVar = allowVariantLast && (idx == list.lastIndex)
                resolveAtomFile(context, lang, charId, k, allowVariant = useVar)
            }
        var files = lookup(keys)
        if (files.size != keys.size) {
            ensureBuiltInVoicePackExtracted(context, lang, force = false)
            files = lookup(keys)
        }
        if (files.size != keys.size) {
            ensureBuiltInVoicePackExtracted(context, lang, force = true)
            files = lookup(keys)
        }
        if (files.size != keys.size || files.isEmpty()) return false
        stop()
        val myGen = playbackGen.incrementAndGet()
        requestTransientDuckFocus(context)
        AudioFocusCoordinator.acquireDuck("cloned_voice_stitch")
        playNext(files, 0, myGen, onFinished)
        return true
    }

    private fun playNext(files: List<File>, idx: Int, myGen: Int, onFinished: (() -> Unit)?) {
        if (myGen != playbackGen.get()) return
        if (idx >= files.size) {
            stop()
            onFinished?.invoke()
            return
        }
        var createdMp: MediaPlayer? = null
        runCatching {
            val mp = MediaPlayer().apply {
                setAudioAttributes(buildCaptureSafeSpeechAttributes())
            }
            createdMp = mp
            synchronized(playerLock) {
                if (myGen != playbackGen.get()) {
                    runCatching { mp.release() }
                    return
                }
                activePlayer = mp
            }
            mp.setDataSource(files[idx].absolutePath)
            mp.setOnCompletionListener { player ->
                runCatching { player.release() }
                synchronized(playerLock) {
                    if (activePlayer === player) activePlayer = null
                }
                if (myGen == playbackGen.get()) {
                    playNext(files, idx + 1, myGen, onFinished)
                }
            }
            mp.setOnErrorListener { player, _, _ ->
                runCatching { player.release() }
                synchronized(playerLock) {
                    if (activePlayer === player) activePlayer = null
                }
                if (myGen == playbackGen.get()) {
                    stop()
                    onFinished?.invoke()
                }
                true
            }
            mp.prepare()
            if (myGen != playbackGen.get()) {
                runCatching { mp.release() }
                return
            }
            mp.start()
        }.onFailure {
            createdMp?.let { mp -> runCatching { mp.release() } }
            if (myGen == playbackGen.get()) {
                stop()
                onFinished?.invoke()
            }
        }
    }

    fun stop() {
        playbackGen.incrementAndGet()
        val prev = synchronized(playerLock) {
            val p = activePlayer
            activePlayer = null
            p
        }
        if (prev != null) {
            runCatching { prev.stop() }
            runCatching { prev.release() }
        }
        abandonTransientDuckFocus()
        AudioFocusCoordinator.releaseDuck("cloned_voice_stitch")
    }
}
