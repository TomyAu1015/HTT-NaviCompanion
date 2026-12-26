package com.tomy.httnavicompanion.data

import android.content.Context
import android.os.Build
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

// 1. 跨端统一导航滞回参数（对齐 shared/design_tokens.json & iOS 现代版）
object NavHysteresisSpec {
    const val MIN_SPEED_KMH = 4.0
    const val OFF_ROUTE_DIST_M = 58.0
    const val OFF_ROUTE_STRIKES = 4
    const val MIN_ACCURACY_M = 45.0f
}

// 2. 显式音乐错误（禁止静默吞错）
sealed class KOnMusicError(val userMessage: String) {
    class NotLoggedIn(platform: String) : KOnMusicError("未登录$platform，请先登录后再同步个人歌单")
    class RiskControl(code: Int, platform: String) : KOnMusicError("⚠️ ${platform}风控校验 ($code)，请重新登录或扫码后再试")
    class Timeout(platform: String) : KOnMusicError("⏳ ${platform}网络请求超时，请检查网络后重试")
    class NoFreeSource(title: String) : KOnMusicError("⚠️ 「$title」暂无免费/会员可播音源")
    class ParseFailed(detail: String) : KOnMusicError("⚠️ 数据解析失败：$detail")
}

// 3. 端侧脱敏黑匣子诊断日志（最近 100 条，自动抹除 Cookie / Token / Key）
object KOnDiagnostics {
    private const val MAX_ENTRIES = 100
    private val entries = ArrayDeque<String>()
    private val lock = Any()
    private val timeFmt = SimpleDateFormat("HH:mm:ss", Locale.US)

    private val sensitivePatterns = listOf(
        Regex("(?i)(MUSIC_U|__csrf|SAPISID|__Secure-3PAPISID|token|t|KugooID|dfid|kg_mid)=([^;\\s&]+)"),
        Regex("(sk-[A-Za-z0-9_-]{8,})"),
        Regex("(?i)(Bearer\\s+)[A-Za-z0-9._-]+")
    )

    fun sanitize(text: String): String {
        var out = text
        for (rx in sensitivePatterns) {
            out = rx.replace(out) { mr ->
                if (mr.groupValues.size >= 3) "${mr.groupValues[1]}=***" else "***"
            }
        }
        return out
    }

    fun log(tag: String, message: String) {
        val safeMsg = sanitize(message)
        synchronized(lock) {
            val line = "[${timeFmt.format(Date())}] [$tag] $safeMsg"
            entries.addLast(line)
            while (entries.size > MAX_ENTRIES) entries.removeFirst()
        }
    }

    fun exportReportText(context: Context): String {
        val snap = synchronized(lock) { entries.toList() }
        val pInfo = runCatching { context.packageManager.getPackageInfo(context.packageName, 0) }.getOrNull()
        val ver = pInfo?.versionName ?: "unknown"
        val header = listOf(
            "=== HTT-NaviCompanion 安卓端脱敏诊断日志 ===",
            "设备: ${Build.MANUFACTURER} ${Build.MODEL} · Android ${Build.VERSION.RELEASE}",
            "版本: $ver",
            "音频缓存: ${KOnAudioDiskCache.cacheStatsText(context)}",
            "记录条数: ${snap.size}",
            "----------------------------------------"
        )
        return (header + snap).joinToString("\n")
    }
}

// 4. 100MB 端侧 LRU 音频分段磁盘缓存
object KOnAudioDiskCache {
    private const val MAX_BYTES = 100L * 1024L * 1024L

    private fun dir(context: Context): File =
        File(context.cacheDir, "KOnAudioLRU").apply { if (!exists()) mkdirs() }

    fun cachedFile(context: Context, key: String): File? {
        val safe = key.replace(Regex("[^A-Za-z0-9_-]"), "_")
        for (ext in listOf("mp3", "m4a", "flac", "bin")) {
            val f = File(dir(context), "$safe.$ext")
            if (f.exists() && f.length() > 0) {
                f.setLastModified(System.currentTimeMillis())
                return f
            }
        }
        return null
    }

    fun store(context: Context, key: String, bytes: ByteArray, ext: String = "mp3") {
        if (bytes.isEmpty()) return
        val safe = key.replace(Regex("[^A-Za-z0-9_-]"), "_")
        runCatching {
            File(dir(context), "$safe.$ext").writeBytes(bytes)
            trimIfNeeded(context)
        }
    }

    fun cacheStatsText(context: Context): String {
        val files = dir(context).listFiles() ?: emptyArray()
        val total = files.sumOf { it.length() }
        return String.format(Locale.US, "%.1f MB (%d 首)", total / (1024.0 * 1024.0), files.size)
    }

    fun clearAll(context: Context): Int {
        val files = dir(context).listFiles() ?: return 0
        var removed = 0
        for (f in files) {
            if (f.delete()) removed++
        }
        KOnDiagnostics.log("AudioCache", "Cleared $removed cached audio files")
        return removed
    }

    private fun trimIfNeeded(context: Context) {
        val files = (dir(context).listFiles() ?: return).sortedBy { it.lastModified() }
        var total = files.sumOf { it.length() }
        if (total <= MAX_BYTES) return
        val target = MAX_BYTES * 80 / 100
        for (f in files) {
            if (total <= target) break
            val sz = f.length()
            if (f.delete()) total -= sz
        }
    }
}


// 5. 引用计数音频焦点/避让锁
object AudioFocusCoordinator {
    private val activeDuckReasons = mutableSetOf<String>()
    private val lock = Any()

    fun acquireDuck(reason: String): Boolean {
        val shouldDuck = synchronized(lock) {
            activeDuckReasons.add(reason)
            activeDuckReasons.isNotEmpty()
        }
        runCatching { com.tomy.httnavicompanion.HTTNaviApp.instance.musicManager.duckForVoice(shouldDuck) }
        return shouldDuck
    }

    fun releaseDuck(reason: String): Boolean {
        val shouldDuck = synchronized(lock) {
            activeDuckReasons.remove(reason)
            activeDuckReasons.isNotEmpty()
        }
        runCatching { com.tomy.httnavicompanion.HTTNaviApp.instance.musicManager.duckForVoice(shouldDuck) }
        return shouldDuck
    }
}

// 6. 本地音频 ID3 元数据提取器
data class KOnLocalAudioMeta(val title: String?, val artist: String?, val album: String?)

object KOnLocalAudioIndexer {
    fun extractMetadata(filePath: String): KOnLocalAudioMeta {
        val mmr = android.media.MediaMetadataRetriever()
        return try {
            mmr.setDataSource(filePath)
            val t = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_TITLE)?.trim()?.takeIf { it.isNotEmpty() }
            val a = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ARTIST)?.trim()?.takeIf { it.isNotEmpty() }
            val al = mmr.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_ALBUM)?.trim()?.takeIf { it.isNotEmpty() }
            KOnLocalAudioMeta(t, a, al)
        } catch (_: Exception) {
            KOnLocalAudioMeta(null, null, null)
        } finally {
            runCatching { mmr.release() }
        }
    }
}

// 7. 端侧统一双语歌词解析器
data class KOnLyricLine(val timeMs: Long, val text: String, val translation: String? = null)

object KOnLyricParser {
    private val timeRx = Regex("\\[(\\d{1,2}):(\\d{2})(?:\\.(\\d{1,3}))?\\]")

    fun parse(lrc: String, translatedLrc: String? = null): List<KOnLyricLine> {
        val primary = parseRaw(lrc)
        if (translatedLrc.isNullOrBlank()) {
            return primary.map { KOnLyricLine(it.first, it.second, null) }
        }
        val trans = parseRaw(translatedLrc)
        return primary.map { (t, txt) ->
            val match = trans.firstOrNull { kotlin.math.abs(it.first - t) < 600L }?.second
            KOnLyricLine(t, txt, match)
        }
    }

    private fun parseRaw(raw: String): List<Pair<Long, String>> {
        val list = mutableListOf<Pair<Long, String>>()
        for (line in raw.lines()) {
            val matches = timeRx.findAll(line).toList()
            if (matches.isEmpty()) continue
            val txt = line.substring(matches.last().range.last + 1).trim()
            if (txt.isEmpty()) continue
            for (m in matches) {
                val min = m.groupValues[1].toLongOrNull() ?: 0L
                val sec = m.groupValues[2].toLongOrNull() ?: 0L
                val fracStr = m.groupValues[3]
                val ms = when (fracStr.length) {
                    1 -> (fracStr.toLongOrNull() ?: 0L) * 100L
                    2 -> (fracStr.toLongOrNull() ?: 0L) * 10L
                    3 -> fracStr.toLongOrNull() ?: 0L
                    else -> 0L
                }
                list.add((min * 60_000L + sec * 1_000L + ms) to txt)
            }
        }
        return list.sortedBy { it.first }
    }
}

// 8. 版本化 .httbackup 本地备份管理器（对齐 iOS KOnAudioAndBackupKit.swift）
object KOnLocalBackupManager {
    const val CURRENT_SCHEMA_VERSION = 2

    fun exportBackupJson(context: Context): String {
        val musicAuth = context.getSharedPreferences("htt_online_music_auth", Context.MODE_PRIVATE)
        val cockpit = context.getSharedPreferences("HTT_CockpitPrefs", Context.MODE_PRIVATE)
        val navVoice = context.getSharedPreferences("htt_cockpit_prefs", Context.MODE_PRIVATE)
        val root = org.json.JSONObject()
        root.put("schemaVersion", CURRENT_SCHEMA_VERSION)
        root.put("platform", "android")
        root.put("exportedAt", System.currentTimeMillis())
        val prefs = org.json.JSONObject()
        for (k in listOf("ne_nick", "ne_uid")) {
            val v = musicAuth.getString(k, "")
            if (!v.isNullOrEmpty()) prefs.put(k, v)
        }
        prefs.put("stage_char_id", cockpit.getInt("stage_char_id", 0))
        prefs.put("show_map_mode", cockpit.getBoolean("show_map_mode", false))
        prefs.put("kon_cycling_vehicle_type", cockpit.getString("kon_cycling_vehicle_type", "bicycle") ?: "bicycle")
        prefs.put("kon_route_strategy", cockpit.getString("kon_route_strategy", "recommended") ?: "recommended")
        prefs.put("kon_app_language", cockpit.getString("kon_app_language", "zhHans") ?: "zhHans")
        prefs.put("htt_nav_voice_language", navVoice.getString("htt_nav_voice_language", "ja") ?: "ja")
        root.put("prefs", prefs)
        KOnDiagnostics.log("Backup", "Exported .httbackup v$CURRENT_SCHEMA_VERSION")
        return root.toString(2)
    }

    fun importBackupJson(context: Context, jsonStr: String): Boolean {
        return try {
            val root = org.json.JSONObject(jsonStr.trim())
            val prefs = root.optJSONObject("prefs") ?: return false
            val cockpitEditor = context.getSharedPreferences("HTT_CockpitPrefs", Context.MODE_PRIVATE).edit()
            val navVoiceEditor = context.getSharedPreferences("htt_cockpit_prefs", Context.MODE_PRIVATE).edit()
            val musicEditor = context.getSharedPreferences("htt_online_music_auth", Context.MODE_PRIVATE).edit()
            var count = 0
            if (prefs.has("stage_char_id")) {
                cockpitEditor.putInt("stage_char_id", prefs.optInt("stage_char_id", 0)); count++
            }
            if (prefs.has("show_map_mode")) {
                cockpitEditor.putBoolean("show_map_mode", prefs.optBoolean("show_map_mode", false)); count++
            }
            if (prefs.has("kon_cycling_vehicle_type")) {
                cockpitEditor.putString("kon_cycling_vehicle_type", prefs.optString("kon_cycling_vehicle_type", "bicycle")); count++
            }
            if (prefs.has("kon_route_strategy")) {
                cockpitEditor.putString("kon_route_strategy", prefs.optString("kon_route_strategy", "recommended")); count++
            }
            if (prefs.has("kon_app_language")) {
                cockpitEditor.putString("kon_app_language", prefs.optString("kon_app_language", "zhHans")); count++
            }
            if (prefs.has("htt_nav_voice_language")) {
                navVoiceEditor.putString("htt_nav_voice_language", prefs.optString("htt_nav_voice_language", "ja")); count++
            }
            if (prefs.has("ne_nick")) {
                musicEditor.putString("ne_nick", prefs.optString("ne_nick", "")); count++
            }
            if (prefs.has("ne_uid")) {
                musicEditor.putString("ne_uid", prefs.optString("ne_uid", "")); count++
            }
            cockpitEditor.apply()
            navVoiceEditor.apply()
            musicEditor.apply()
            KOnDiagnostics.log("Backup", "Imported .httbackup with $count keys")
            count > 0
        } catch (e: Exception) {
            KOnDiagnostics.log("Backup", "Import failed: ${e.message}")
            false
        }
    }
}

// 8.5 局域网零服务器互传主机（对齐 iOS KOnLanSyncServer，端口 18923 + 4 位 PIN，支持向怀旧机同步歌单与登录态）
object KOnLanSyncServer {
    const val DEFAULT_PORT = 18923

    private val _isRunning = kotlinx.coroutines.flow.MutableStateFlow(false)
    val isRunning: kotlinx.coroutines.flow.StateFlow<Boolean> = _isRunning

    private val _pinCode = kotlinx.coroutines.flow.MutableStateFlow("")
    val pinCode: kotlinx.coroutines.flow.StateFlow<String> = _pinCode

    private val _localEndpointText = kotlinx.coroutines.flow.MutableStateFlow("")
    val localEndpointText: kotlinx.coroutines.flow.StateFlow<String> = _localEndpointText

    private val _lastSyncLog = kotlinx.coroutines.flow.MutableStateFlow("")
    val lastSyncLog: kotlinx.coroutines.flow.StateFlow<String> = _lastSyncLog

    @Volatile private var serverSocket: java.net.ServerSocket? = null
    @Volatile private var workerThread: Thread? = null

    fun toggle() {
        if (_isRunning.value) stop() else start()
    }

    fun start() {
        stop()
        val pin = String.format(Locale.US, "%04d", kotlin.random.Random.nextInt(1000, 10000))
        val failedAttempts = java.util.concurrent.atomic.AtomicInteger(0)
        workerThread = Thread {
            try {
                val ss = java.net.ServerSocket().apply {
                    reuseAddress = true
                    bind(java.net.InetSocketAddress(DEFAULT_PORT))
                }
                serverSocket = ss
                val ip = getLocalWiFiIp() ?: "请查看手机Wi-Fi IP"
                _pinCode.value = pin
                _localEndpointText.value = "http://$ip:$DEFAULT_PORT"
                _isRunning.value = true
                _lastSyncLog.value = "局域网互传已启动，等待怀旧机或同网设备连接"
                KOnDiagnostics.log("LANSync", "Started on $ip:$DEFAULT_PORT")
                while (_isRunning.value && !ss.isClosed) {
                    val sock = try { ss.accept() } catch (_: Exception) { break }
                    Thread { handleClient(sock, pin, failedAttempts) }.start()
                }
            } catch (e: Exception) {
                _isRunning.value = false
                _lastSyncLog.value = "启动失败：${e.message ?: "端口被占用"}"
                KOnDiagnostics.log("LANSync", "Start failed: ${e.message}")
            }
        }.apply {
            isDaemon = true
            start()
        }
    }

    fun stop() {
        _isRunning.value = false
        runCatching { serverSocket?.close() }
        serverSocket = null
        workerThread = null
        _pinCode.value = ""
        _localEndpointText.value = ""
    }

    private fun handleClient(sock: java.net.Socket, expectedPin: String, failedAttempts: java.util.concurrent.atomic.AtomicInteger) {
        try {
            sock.soTimeout = 5000
            val reader = sock.getInputStream().bufferedReader(Charsets.UTF_8)
            val firstLine = reader.readLine().orEmpty()
            val pinMatch = Regex("pin=([0-9]{4})").find(firstLine)
            val lockedOut = failedAttempts.get() >= 5
            val authorized = !lockedOut && pinMatch?.groupValues?.getOrNull(1) == expectedPin
            val payload = org.json.JSONObject()
            if (authorized) {
                failedAttempts.set(0)
                val mm = com.tomy.httnavicompanion.HTTNaviApp.instance.musicManager
                val nePls = org.json.JSONArray()
                mm.neteasePlaylists.value.forEach { (id, name) ->
                    nePls.put(org.json.JSONObject().put("id", id).put("name", name))
                }
                val kgPls = org.json.JSONArray()
                mm.kugouPlaylists.value.forEach { (id, name) ->
                    kgPls.put(org.json.JSONObject().put("id", id).put("name", name))
                }
                payload.put("ok", true)
                    .put("ne_cookie", mm.neteaseCookie.value)
                    .put("ne_nick", mm.neteaseNick.value)
                    .put("ne_uid", mm.neteaseUid.value)
                    .put("ne_playlists", nePls)
                    .put("kg_cookie", mm.kugouCookie.value)
                    .put("kg_playlists", kgPls)
                _lastSyncLog.value = "✅ 已成功向局域网设备同步歌单与登录态"
                KOnDiagnostics.log("LANSync", "Synced session snapshot to peer device")
            } else if (lockedOut) {
                payload.put("ok", false).put("error", "PIN 错误次数过多，已自动锁定本次会话")
            } else {
                val tries = failedAttempts.incrementAndGet()
                payload.put("ok", false).put("error", "PIN 不匹配 ($tries/5)")
                if (tries >= 5) {
                    _lastSyncLog.value = "🔒 检测到多次错误 PIN，已锁定本次局域网同步"
                }
            }
            val body = payload.toString().toByteArray(Charsets.UTF_8)
            val header = "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n"
            val out = sock.getOutputStream()
            out.write(header.toByteArray(Charsets.UTF_8))
            out.write(body)
            out.flush()
        } catch (_: Exception) {
        } finally {
            runCatching { sock.close() }
        }
    }

    fun getLocalWiFiIp(): String? {
        return try {
            val ifaces = java.net.NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
            var fallback: String? = null
            for (ni in ifaces) {
                if (!ni.isUp || ni.isLoopback) continue
                for (addr in ni.inetAddresses.toList()) {
                    if (addr is java.net.Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        if (ni.name.startsWith("wlan") || ni.name.startsWith("ap") || ni.name.startsWith("en")) {
                            return ip
                        }
                        if (fallback == null) fallback = ip
                    }
                }
            }
            fallback
        } catch (_: Exception) {
            null
        }
    }
}

// 9. 后端联机与接口域名配置（安全脱敏：默认使用占位符 <VPS_DOMAIN>，支持棋牌室/车队输入后持久化保存）
object ServerConfig {
    const val PLACEHOLDER_DOMAIN = "<VPS_DOMAIN>"
    private const val PREF_NAME = "kon_server_prefs"
    private const val KEY_VPS_DOMAIN = "htt_vps_domain"
    private const val KEY_GAME_WSS_URL = "kon_ddz_server_url"
    private const val BACKUP_FILE_NAME = "htt_server_config_v1.json"
    private val ioLock = Any()

    @Volatile
    private var appContext: Context? = null
    @Volatile
    private var cachedWsUrl: String = ""
    @Volatile
    private var cachedVpsDomain: String = ""

    private fun backupFile(context: Context): File =
        File(context.applicationContext.filesDir, BACKUP_FILE_NAME)

    fun init(context: Context) {
        val appCtx = context.applicationContext
        appContext = appCtx
        synchronized(ioLock) {
            val sp = appCtx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            var ws = sp.getString(KEY_GAME_WSS_URL, "")?.trim().orEmpty()
            var dom = sp.getString(KEY_VPS_DOMAIN, "")?.trim().orEmpty()
            var healed = false
            if (!isUsableUrl(ws) || !isUsableUrl(dom)) {
                val bf = backupFile(appCtx)
                if (bf.exists() && bf.length() > 0) {
                    runCatching {
                        val obj = org.json.JSONObject(bf.readText(Charsets.UTF_8))
                        val bWs = obj.optString(KEY_GAME_WSS_URL, "").trim()
                        val bDom = obj.optString(KEY_VPS_DOMAIN, "").trim()
                        if (!isUsableUrl(ws) && isUsableUrl(bWs)) { ws = bWs; healed = true }
                        if (!isUsableUrl(dom) && isUsableUrl(bDom)) { dom = bDom; healed = true }
                    }
                }
            }
            if (isUsableUrl(ws)) {
                val norm = normalizeWsUrl(ws)
                cachedWsUrl = norm
                if (!isUsableUrl(dom)) {
                    extractHost(norm)?.let { if (it.isNotBlank()) dom = it }
                }
            }
            if (isUsableUrl(dom) && !dom.equals("example.com", ignoreCase = true)) {
                cachedVpsDomain = dom
            }
            if (healed || (cachedWsUrl.isNotEmpty() && !backupFile(appCtx).exists())) {
                persistLocked(appCtx, cachedWsUrl, cachedVpsDomain)
            }
        }
    }

    private fun persistLocked(appCtx: Context, wsUrl: String, domain: String) {
        runCatching {
            appCtx.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).edit().apply {
                if (wsUrl.isNotEmpty()) putString(KEY_GAME_WSS_URL, wsUrl)
                if (domain.isNotEmpty()) putString(KEY_VPS_DOMAIN, domain)
                commit()
            }
        }
        if (wsUrl.isNotEmpty() || domain.isNotEmpty()) {
            runCatching {
                val bf = backupFile(appCtx)
                val tmp = File(appCtx.filesDir, "$BACKUP_FILE_NAME.tmp")
                val payload = org.json.JSONObject().apply {
                    put(KEY_GAME_WSS_URL, wsUrl)
                    put(KEY_VPS_DOMAIN, domain)
                    put("savedAt", System.currentTimeMillis())
                }.toString().toByteArray(Charsets.UTF_8)
                java.io.FileOutputStream(tmp).use { fos ->
                    fos.write(payload)
                    fos.flush()
                    runCatching { fos.fd.sync() }
                }
                if (!tmp.renameTo(bf)) {
                    bf.writeBytes(payload)
                    tmp.delete()
                }
            }
        }
    }

    private fun prefs(context: Context? = null) =
        (context ?: appContext)?.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)

    fun extractHost(raw: String): String? {
        val s = raw.trim()
        if (s.isEmpty() || s.contains("<") || s.contains(">") || s.contains("VPS_DOMAIN")) return null
        val withScheme = if (s.contains("://")) s else "wss://$s"
        return runCatching {
            val uri = java.net.URI(withScheme)
            val host = uri.host
            if (host.isNullOrBlank()) null else if (uri.port > 0) "$host:${uri.port}" else host
        }.getOrNull()
    }

    fun normalizeWsUrl(raw: String, defaultPath: String = "/ddz"): String {
        var s = raw.trim()
        if (s.isEmpty()) return ""
        s = when {
            s.startsWith("https://", ignoreCase = true) -> "wss://" + s.substring(8)
            s.startsWith("http://", ignoreCase = true) -> "ws://" + s.substring(7)
            s.startsWith("wss://", ignoreCase = true) || s.startsWith("ws://", ignoreCase = true) -> s
            else -> "wss://$s"
        }
        val path = runCatching { java.net.URI(s).path ?: "" }.getOrDefault("")
        if (path.isEmpty() || path == "/") {
            s = s.trimEnd('/') + (if (defaultPath.startsWith("/")) defaultPath else "/$defaultPath")
        }
        return s
    }

    fun saveServerUrl(raw: String, context: Context? = null): String {
        val trimmed = raw.trim()
        if (!isUsableUrl(trimmed)) return ""
        val normalized = normalizeWsUrl(trimmed)
        val host = extractHost(normalized).orEmpty()
        val appCtx = (context ?: appContext)?.applicationContext
        synchronized(ioLock) {
            cachedWsUrl = normalized
            if (host.isNotBlank() && !host.equals("example.com", ignoreCase = true)) {
                cachedVpsDomain = host
            }
            if (appCtx != null) {
                appContext = appCtx
                persistLocked(appCtx, cachedWsUrl, cachedVpsDomain)
            }
        }
        return normalized
    }

    fun savedGameWsUrl(context: Context? = null): String {
        if (context != null && cachedWsUrl.isEmpty()) init(context)
        if (isUsableUrl(cachedWsUrl)) return normalizeWsUrl(cachedWsUrl)
        val saved = prefs(context)?.getString(KEY_GAME_WSS_URL, null)?.trim().orEmpty()
        if (isUsableUrl(saved)) {
            val norm = normalizeWsUrl(saved)
            cachedWsUrl = norm
            return norm
        }
        return wsUrl("/ddz")
    }

    val vpsDomain: String
        get() {
            if (isUsableUrl(cachedVpsDomain) && !cachedVpsDomain.equals("example.com", ignoreCase = true)) {
                return cachedVpsDomain
            }
            val saved = prefs()?.getString(KEY_VPS_DOMAIN, null)?.trim().orEmpty()
            if (saved.isNotEmpty() && !saved.contains("<") && !saved.contains(">") && !saved.equals("example.com", ignoreCase = true)) {
                cachedVpsDomain = saved
                return saved
            }
            val savedWss = prefs()?.getString(KEY_GAME_WSS_URL, null)?.trim().orEmpty()
            extractHost(savedWss)?.let {
                if (it.isNotBlank() && !it.equals("example.com", ignoreCase = true)) {
                    cachedVpsDomain = it
                    return it
                }
            }
            return com.tomy.httnavicompanion.BuildConfig.VPS_DOMAIN.trim().ifEmpty { PLACEHOLDER_DOMAIN }
        }

    val isConfigured: Boolean
        get() = vpsDomain.isNotBlank() &&
            !vpsDomain.contains("<") &&
            !vpsDomain.contains(">") &&
            !vpsDomain.equals("example.com", ignoreCase = true)

    fun isUsableUrl(url: String): Boolean {
        val trimmed = url.trim()
        return trimmed.isNotEmpty() &&
            !trimmed.contains("<") &&
            !trimmed.contains(">") &&
            !trimmed.contains("VPS_DOMAIN", ignoreCase = true)
    }

    fun httpUrl(path: String): String {
        val normalizedPath = if (path.startsWith("/")) path else "/$path"
        return "https://$vpsDomain$normalizedPath"
    }

    fun wsUrl(path: String): String {
        val normalizedPath = if (path.startsWith("/")) path else "/$path"
        return "wss://$vpsDomain$normalizedPath"
    }
}

// 10. 双语导航多音字强制纠偏器（对齐 SPEC_PART2_CLIENTS.md：仅用于语音合成层，不改动 UI 展示文案）
object KOnPolyphoneNormalizer {
    private val mandarinRules = listOf(
        "重新" to "虫新",
        "调头" to "掉头",
        "单行道" to "单形道",
        "换乘" to "换程",
        "泊车" to "博车",
        "行车" to "形车",
        "长途" to "常途"
    )

    private val cantoneseRules = listOf(
        "重新" to "從新",
        "調頭" to "掉頭",
        "调头" to "掉頭"
    )

    fun normalizeForTts(text: String, isCantonese: Boolean): String {
        var out = text
        val rules = if (isCantonese) cantoneseRules else mandarinRules
        for ((from, to) in rules) {
            out = out.replace(from, to)
        }
        return out
    }
}
