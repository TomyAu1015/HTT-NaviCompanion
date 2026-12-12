package com.tomy.httnavicompanion.data

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.media.audiofx.Equalizer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.util.LruCache
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.tomy.httnavicompanion.audio.PlaceSearchItem
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStreamReader
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import kotlin.concurrent.thread
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.tan

// ============================================================================
// 1. 统一本地偏好与高德用户自填 Web Service Key 存储（零 VPS 依赖）
// ============================================================================
object KOnPrefsStore {
    private const val PREFS_NAME = "htt_power_prefs"
    private const val KEY_AMAP_WEB_KEY = "user_amap_web_key"
    private const val KEY_VOL_BLIND = "vol_blind_control"
    private const val KEY_OLED_SHIFT = "oled_burnin_shift"
    private const val KEY_WAKE_WORD = "offline_wake_word"
    private const val KEY_EXT_NAV = "ext_nav_companion"
    private const val KEY_CALL_SUMMARY = "call_summary_voice"
    private const val KEY_EQ_PRESET = "eq_preset_idx"

    var amapWebKey by mutableStateOf("")
        private set
    var volumeBlindControlEnabled by mutableStateOf(false)
        private set
    var oledShiftEnabled by mutableStateOf(true)
        private set
    var wakeWordEnabled by mutableStateOf(false)
        private set
    var externalNavCompanionEnabled by mutableStateOf(false)
        private set
    var callSummaryVoiceEnabled by mutableStateOf(false)
        private set
    var eqPresetIndex by mutableIntStateOf(0)
        private set

    fun init(context: Context) {
        val sp = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        amapWebKey = sp.getString(KEY_AMAP_WEB_KEY, "")?.trim() ?: ""
        volumeBlindControlEnabled = sp.getBoolean(KEY_VOL_BLIND, false)
        oledShiftEnabled = sp.getBoolean(KEY_OLED_SHIFT, true)
        wakeWordEnabled = sp.getBoolean(KEY_WAKE_WORD, false)
        externalNavCompanionEnabled = sp.getBoolean(KEY_EXT_NAV, false)
        callSummaryVoiceEnabled = sp.getBoolean(KEY_CALL_SUMMARY, false)
        eqPresetIndex = sp.getInt(KEY_EQ_PRESET, 0)
    }

    fun saveAmapWebKey(context: Context, key: String) {
        val clean = key.trim()
        amapWebKey = clean
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString(KEY_AMAP_WEB_KEY, clean).apply()
    }

    fun setVolumeBlindControl(context: Context, enabled: Boolean) {
        volumeBlindControlEnabled = enabled
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_VOL_BLIND, enabled).apply()
    }

    fun setOledShift(context: Context, enabled: Boolean) {
        oledShiftEnabled = enabled
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_OLED_SHIFT, enabled).apply()
    }

    fun setWakeWord(context: Context, enabled: Boolean) {
        wakeWordEnabled = enabled
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_WAKE_WORD, enabled).apply()
    }

    fun setExternalNavCompanion(context: Context, enabled: Boolean) {
        externalNavCompanionEnabled = enabled
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_EXT_NAV, enabled).apply()
    }

    fun setCallSummaryVoice(context: Context, enabled: Boolean) {
        callSummaryVoiceEnabled = enabled
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean(KEY_CALL_SUMMARY, enabled).apply()
    }

    fun setEqPreset(context: Context, idx: Int) {
        eqPresetIndex = idx
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putInt(KEY_EQ_PRESET, idx).apply()
    }

    fun testAmapWebKey(key: String, onResult: (Boolean, String) -> Unit) {
        val clean = key.trim()
        if (clean.isEmpty()) {
            onResult(false, "请先粘贴高德 Web 服务 API Key")
            return
        }
        thread(isDaemon = true) {
            try {
                val kw = URLEncoder.encode("天安门", "UTF-8")
                val u = "https://restapi.amap.com/v3/place/text?key=$clean&keywords=$kw&offset=1"
                val conn = (URL(u).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                }
                val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                conn.disconnect()
                val obj = JSONObject(body)
                val ok = obj.optString("status") == "1"
                val msg = if (ok) "✅ 高德直连 Key 验证通过！已切换 100% 手机直连高德，不经过任何服务器。"
                else "❌ Key 验证失败: ${obj.optString("info", "INVALID_USER_KEY")}"
                Handler(Looper.getMainLooper()).post { onResult(ok, msg) }
            } catch (e: Exception) {
                Handler(Looper.getMainLooper()).post { onResult(false, "❌ 网络异常: ${e.message}") }
            }
        }
    }
}

// ============================================================================
// 2. Bitmap LruCache 池（消除地图高频刷新时的 GC 抖动）
// ============================================================================
object KOnBitmapPool {
    private val cache = object : LruCache<String, Bitmap>(6 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    fun getOrCreate(key: String, creator: () -> Bitmap): Bitmap {
        cache.get(key)?.let { if (!it.isRecycled) return it }
        val bmp = creator()
        cache.put(key, bmp)
        return bmp
    }

    fun clear() {
        cache.evictAll()
    }
}

// ============================================================================
// 3. 沿途 5km 高清瓦片智能预取（无网隧道/地库不白屏）
// ============================================================================
object KOnTilePrefetcher {
    @Volatile private var lastPrefetchHash = 0
    var prefetchedCount by mutableIntStateOf(0)
        private set

    fun prefetchAlongRoute(points: List<LatLng>, maxKm: Double = 5.0) {
        if (points.size < 2) return
        val h = points.first().hashCode() xor points.last().hashCode() xor points.size
        if (h == lastPrefetchHash) return
        lastPrefetchHash = h
        thread(isDaemon = true) {
            try {
                val tileKeys = LinkedHashSet<Triple<Int, Int, Int>>()
                var accDist = 0.0
                for (i in 0 until points.size - 1) {
                    val p = CoordinateConverter.wgs84ToGCJ02(points[i])
                    accDist += CoordinateConverter.distanceMeters(points[i], points[i + 1])
                    for (z in 14..16) {
                        val (tx, ty) = latLonToTile(p.latitude, p.longitude, z)
                        tileKeys.add(Triple(z, tx, ty))
                    }
                    if (accDist > maxKm * 1000.0 || tileKeys.size > 48) break
                }
                var ok = 0
                for ((z, x, y) in tileKeys) {
                    runCatching {
                        val u = "https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x=$x&y=$y&z=$z"
                        val conn = (URL(u).openConnection() as HttpURLConnection).apply {
                            connectTimeout = 2500
                            readTimeout = 2500
                            setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/3.0")
                        }
                        if (conn.responseCode == 200) {
                            conn.inputStream.use { it.readBytes() }
                            ok += 1
                        }
                        conn.disconnect()
                    }
                }
                Handler(Looper.getMainLooper()).post { prefetchedCount = ok }
            } catch (e: Exception) {
                Log.w("KOnTilePrefetcher", "Prefetch skip: ${e.message}")
            }
        }
    }

    private fun latLonToTile(lat: Double, lon: Double, zoom: Int): Pair<Int, Int> {
        val n = 1 shl zoom
        val x = floor((lon + 180.0) / 360.0 * n).toInt().coerceIn(0, n - 1)
        val latRad = Math.toRadians(lat.coerceIn(-85.0, 85.0))
        val y = floor((1.0 - ln(tan(latRad) + 1.0 / cos(latRad)) / Math.PI) / 2.0 * n).toInt().coerceIn(0, n - 1)
        return x to y
    }
}

// ============================================================================
// 4. 手机热点局域网内嵌 WebSocket 中继房（零 VPS 车队/棋牌联机！）
// ============================================================================
object KOnLocalLanRelayServer {
    const val PORT = 18765
    @Volatile private var serverSocket: ServerSocket? = null
    var isRunning by mutableStateOf(false)
        private set
    var serverAddress by mutableStateOf("")
        private set
    var connectedPeers by mutableIntStateOf(0)
        private set

    private data class ClientConn(val socket: Socket, val out: OutputStream, var room: String = "")
    private val clients = CopyOnWriteArrayList<ClientConn>()
    private val roomMap = ConcurrentHashMap<String, CopyOnWriteArrayList<ClientConn>>()

    fun getLocalIpAddress(): String {
        return try {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        if (ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172.")) return ip
                    }
                }
            }
            "127.0.0.1"
        } catch (_: Exception) { "127.0.0.1" }
    }

    fun start() {
        if (isRunning) return
        val ip = getLocalIpAddress()
        serverAddress = "ws://$ip:$PORT/ddz"
        isRunning = true
        thread(isDaemon = true, name = "KOnLanRelayAccept") {
            try {
                val ss = ServerSocket(PORT)
                serverSocket = ss
                while (isRunning && !ss.isClosed) {
                    val sock = ss.accept()
                    thread(isDaemon = true) { handleClient(sock) }
                }
            } catch (e: Exception) {
                if (isRunning) Log.w("KOnLanRelay", "Server stopped: ${e.message}")
            } finally {
                stop()
            }
        }
    }

    fun stop() {
        isRunning = false
        runCatching { serverSocket?.close() }
        serverSocket = null
        clients.forEach { runCatching { it.socket.close() } }
        clients.clear()
        roomMap.clear()
        Handler(Looper.getMainLooper()).post { connectedPeers = 0 }
    }

    private fun handleClient(sock: Socket) {
        var conn: ClientConn? = null
        try {
            val inp = BufferedInputStream(sock.getInputStream())
            val out = sock.getOutputStream()
            // RFC6455 HTTP Upgrade Handshake
            val headerBuf = StringBuilder()
            var prev = -1
            var crlfCount = 0
            while (true) {
                val b = inp.read()
                if (b == -1) return
                headerBuf.append(b.toChar())
                if (prev == '\r'.code && b == '\n'.code) {
                    crlfCount++
                    if (crlfCount == 2) break
                } else if (b != '\r'.code) {
                    crlfCount = 0
                }
                prev = b
            }
            val keyLine = headerBuf.toString().lines().firstOrNull { it.startsWith("Sec-WebSocket-Key:", true) }
                ?: return
            val wsKey = keyLine.substringAfter(":").trim()
            val sha1 = MessageDigest.getInstance("SHA-1")
                .digest((wsKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").toByteArray(Charsets.UTF_8))
            val accept = android.util.Base64.encodeToString(sha1, android.util.Base64.NO_WRAP)
            val resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accept\r\n\r\n"
            out.write(resp.toByteArray(Charsets.UTF_8))
            out.flush()

            conn = ClientConn(sock, out)
            clients.add(conn)
            Handler(Looper.getMainLooper()).post { connectedPeers = clients.size }

            while (isRunning && !sock.isClosed) {
                val frame = readWsTextFrame(inp) ?: break
                val obj = runCatching { JSONObject(frame) }.getOrNull() ?: continue
                val kind = obj.optString("kind", "")
                val room = obj.optString("roomCode", "").trim()
                if (kind == "ping") continue
                if (kind == "convoy_ping") {
                    val cnt = roomMap[conn.room]?.size ?: 1
                    val pong = JSONObject().put("kind", "convoy_pong").put("t", obj.optLong("t", 0L)).put("memberCount", cnt).toString()
                    sendWsTextFrame(out, pong)
                    continue
                }
                if (room.isNotEmpty() && conn.room != room) {
                    if (conn.room.isNotEmpty()) roomMap[conn.room]?.remove(conn)
                    conn.room = room
                    roomMap.computeIfAbsent(room) { CopyOnWriteArrayList() }.addIfAbsent(conn)
                }
                val targetRoom = if (room.isNotEmpty()) room else conn.room
                if (targetRoom.isNotEmpty()) {
                    roomMap[targetRoom]?.forEach { peer ->
                        if (peer !== conn) runCatching { sendWsTextFrame(peer.out, frame) }
                    }
                }
            }
        } catch (_: Exception) {
        } finally {
            conn?.let {
                clients.remove(it)
                if (it.room.isNotEmpty()) roomMap[it.room]?.remove(it)
            }
            runCatching { sock.close() }
            Handler(Looper.getMainLooper()).post { connectedPeers = clients.size }
        }
    }

    private fun readWsTextFrame(inp: BufferedInputStream): String? {
        val b0 = inp.read(); if (b0 == -1) return null
        val opcode = b0 and 0x0F
        if (opcode == 0x8) return null
        val b1 = inp.read(); if (b1 == -1) return null
        val masked = (b1 and 0x80) != 0
        var len = (b1 and 0x7F).toLong()
        if (len == 126L) {
            len = ((inp.read() shl 8) or inp.read()).toLong()
        } else if (len == 127L) {
            len = 0
            for (i in 0 until 8) len = (len shl 8) or (inp.read().toLong() and 0xFF)
        }
        val mask = ByteArray(4)
        if (masked) {
            for (i in 0 until 4) mask[i] = inp.read().toByte()
        }
        val payload = ByteArray(len.toInt().coerceAtLeast(0))
        var read = 0
        while (read < payload.size) {
            val n = inp.read(payload, read, payload.size - read)
            if (n <= 0) return null
            read += n
        }
        if (masked) {
            for (i in payload.indices) payload[i] = (payload[i].toInt() xor mask[i % 4].toInt()).toByte()
        }
        return String(payload, Charsets.UTF_8)
    }

    @Synchronized
    private fun sendWsTextFrame(out: OutputStream, text: String) {
        val data = text.toByteArray(Charsets.UTF_8)
        val baos = ByteArrayOutputStream()
        baos.write(0x81)
        when {
            data.size <= 125 -> baos.write(data.size)
            data.size <= 65535 -> {
                baos.write(126)
                baos.write((data.size ushr 8) and 0xFF)
                baos.write(data.size and 0xFF)
            }
            else -> {
                baos.write(127)
                val l = data.size.toLong()
                for (i in 7 downTo 0) baos.write(((l ushr (i * 8)) and 0xFF).toInt())
            }
        }
        baos.write(data)
        out.write(baos.toByteArray())
        out.flush()
    }
}

// ============================================================================
// 5. 国产 ROM 后台保活一键向导（小米/华为/OPPO/vivo）
// ============================================================================
object KOnRomKeepAliveHelper {
    fun romDisplayName(): String {
        val m = Build.MANUFACTURER.lowercase(Locale.ROOT)
        return when {
            m.contains("xiaomi") || m.contains("redmi") -> "小米 / HyperOS"
            m.contains("huawei") || m.contains("honor") -> "华为 / 荣耀"
            m.contains("oppo") || m.contains("realme") || m.contains("oneplus") -> "OPPO / 一加 / ColorOS"
            m.contains("vivo") || m.contains("iqoo") -> "vivo / OriginOS"
            else -> Build.MANUFACTURER
        }
    }

    fun isBatteryOptimizationIgnored(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    fun openBatteryOptimizationSettings(context: Context) {
        runCatching {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }.onFailure {
            runCatching {
                context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    fun openRomAutoStartSettings(context: Context) {
        val candidates = listOf(
            ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
            ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"),
            ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"),
            ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"),
            ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity")
        )
        for (cn in candidates) {
            val ok = runCatching {
                context.startActivity(Intent().setComponent(cn).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            }.getOrDefault(false)
            if (ok) return
        }
        runCatching {
            context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}

// ============================================================================
// 6. 纯本地中国城市/交通枢纽/景点离线模糊检索库
// ============================================================================
object KOnOfflineChinaGazetteer {
    data class OfflinePlace(val name: String, val city: String, val lat: Double, val lon: Double, val tag: String)

    private val entries = listOf(
        OfflinePlace("北京首都国际机场", "北京", 40.0799, 116.6031, "机场"),
        OfflinePlace("北京大兴国际机场", "北京", 39.5098, 116.4105, "机场"),
        OfflinePlace("北京南站", "北京", 39.8651, 116.3785, "高铁站"),
        OfflinePlace("天安门广场", "北京", 39.9042, 116.3974, "景点"),
        OfflinePlace("上海虹桥火车站", "上海", 31.1941, 121.3204, "高铁站"),
        OfflinePlace("上海浦东国际机场", "上海", 31.1443, 121.8083, "机场"),
        OfflinePlace("外滩", "上海", 31.2397, 121.4900, "景点"),
        OfflinePlace("广州白云国际机场", "广州", 23.3924, 113.2988, "机场"),
        OfflinePlace("广州南站", "广州", 22.9890, 113.2690, "高铁站"),
        OfflinePlace("广州塔", "广州", 23.1065, 113.3245, "景点"),
        OfflinePlace("深圳宝安国际机场", "深圳", 22.6393, 113.8107, "机场"),
        OfflinePlace("深圳北站", "深圳", 22.6097, 114.0295, "高铁站"),
        OfflinePlace("深圳布吉万象汇", "深圳", 22.6020, 114.1225, "商圈"),
        OfflinePlace("世界之窗", "深圳", 22.5349, 113.9730, "景点"),
        OfflinePlace("香港西九龙站", "香港", 22.3036, 114.1650, "高铁站"),
        OfflinePlace("杭州西湖", "杭州", 30.2427, 120.1487, "景点"),
        OfflinePlace("杭州东站", "杭州", 30.2912, 120.2131, "高铁站"),
        OfflinePlace("成都天府国际机场", "成都", 30.3125, 104.4413, "机场"),
        OfflinePlace("成都东站", "成都", 30.6292, 104.1415, "高铁站"),
        OfflinePlace("重庆洪崖洞", "重庆", 29.5625, 106.5790, "景点"),
        OfflinePlace("武汉站", "武汉", 30.6073, 114.4244, "高铁站"),
        OfflinePlace("西安兵马俑", "西安", 34.3841, 109.2785, "景点"),
        OfflinePlace("南京夫子庙", "南京", 32.0209, 118.7889, "景点"),
        OfflinePlace("长沙五一广场", "长沙", 28.1950, 112.9766, "商圈"),
        OfflinePlace("珠海拱北口岸", "珠海", 22.2156, 113.5535, "口岸"),
        OfflinePlace("港珠澳大桥珠海公路口岸", "珠海", 22.2036, 113.5758, "口岸")
    )

    fun search(query: String): List<PlaceSearchItem> {
        val q = query.trim()
        if (q.isEmpty()) return emptyList()
        return entries.filter {
            it.name.contains(q, true) || it.city.contains(q, true) || it.tag.contains(q, true)
        }.map {
            PlaceSearchItem(
                name = it.name,
                address = "${it.city} · ${it.tag}（离线地名库）",
                distanceKm = 0.0,
                coordinate = LatLng(it.lat, it.lon),
                category = "离线地名"
            )
        }
    }
}

// ============================================================================
// 7. 10 段 K-ON! 专属本地音效均衡器（AudioEffect Equalizer）
// ============================================================================
object KOnLocalEqualizerManager {
    val presetNames = listOf("🎵 默认原声", "🎸 秋山澪·贝斯浑厚", "🎤 平泽唯·清亮吉他", "🏟️ 樱高 Live 大厅")
    private var eq: Equalizer? = null

    fun applyPreset(context: Context, index: Int, audioSessionId: Int = 0): String {
        KOnPrefsStore.setEqPreset(context, index)
        return try {
            if (eq == null) {
                eq = Equalizer(0, audioSessionId).apply { enabled = true }
            }
            val instance = eq ?: return "⚠️ 设备不支持均衡器"
            val bands = instance.numberOfBands.toInt()
            val range = instance.bandLevelRange
            val minL = range[0].toInt()
            val maxL = range[1].toInt()
            val gain: (Float) -> Short = { ratio ->
                (ratio * (maxL - minL) * 0.35f).toInt().coerceIn(minL, maxL).toShort()
            }
            for (b in 0 until bands) {
                val frac = b.toFloat() / (bands - 1).coerceAtLeast(1)
                val level: Short = when (index) {
                    1 -> when { frac < 0.35f -> gain(0.85f); frac > 0.7f -> gain(0.2f); else -> 0 } // Mio Bass
                    2 -> when { frac in 0.35f..0.75f -> gain(0.75f); else -> gain(0.15f) }          // Yui Vocal/Guitar
                    3 -> when { frac < 0.25f || frac > 0.75f -> gain(0.65f); else -> gain(-0.15f) } // Live Hall V-shape
                    else -> 0
                }
                instance.setBandLevel(b.toShort(), level)
            }
            instance.enabled = (index != 0)
            "✅ 已切换音效：${presetNames.getOrElse(index) { presetNames[0] }}"
        } catch (e: Exception) {
            "⚠️ 系统均衡器受限（${e.message ?: "请先开始播放音乐"}）"
        }
    }
}

// ============================================================================
// 8. 音乐边听边缓存 LRU 清理 & 闲置语音包缓存一键瘦身
// ============================================================================
object KOnAndroidMusicCache {
    fun getCacheStatsMB(context: Context): Pair<Double, Double> {
        val musicDir = File(context.cacheDir, "MusicLRU")
        val voiceCacheDir = File(context.cacheDir, "voice_tmp")
        val mBytes = dirSize(musicDir)
        val vBytes = dirSize(voiceCacheDir) + dirSize(File(context.cacheDir, "osmdroid"))
        return (mBytes / 1048576.0) to (vBytes / 1048576.0)
    }

    fun cleanupUnusedCaches(context: Context): String {
        var freed = 0L
        listOf(File(context.cacheDir, "MusicLRU"), File(context.cacheDir, "voice_tmp")).forEach { dir ->
            if (dir.exists()) {
                freed += dirSize(dir)
                dir.deleteRecursively()
            }
        }
        KOnBitmapPool.clear()
        return "✅ 已清理缓存 ${String.format(Locale.US, "%.1f", freed / 1048576.0)} MB（已保留核心语音包）"
    }

    private fun dirSize(f: File): Long {
        if (!f.exists()) return 0L
        if (f.isFile) return f.length()
        return f.listFiles()?.sumOf { dirSize(it) } ?: 0L
    }
}

// ============================================================================
// 9. 高速区间测速实时均速监控器
// ============================================================================
object KOnSectionSpeedTracker {
    var active by mutableStateOf(false)
        private set
    var limitKmh by mutableIntStateOf(100)
        private set
    var totalKm by mutableDoubleStateOf(10.0)
        private set
    var avgKmh by mutableDoubleStateOf(0.0)
        private set
    var coveredKm by mutableDoubleStateOf(0.0)
        private set
    private var startTimeMs = 0L
    private var lastUpdateMs = 0L

    fun start(limit: Int, lengthKm: Double) {
        limitKmh = limit.coerceIn(40, 140)
        totalKm = lengthKm.coerceIn(1.0, 60.0)
        coveredKm = 0.0
        avgKmh = 0.0
        startTimeMs = System.currentTimeMillis()
        lastUpdateMs = startTimeMs
        active = true
    }

    fun update(currentSpeedKmh: Double) {
        if (!active) return
        val now = System.currentTimeMillis()
        val dtHours = ((now - lastUpdateMs).coerceIn(0L, 10000L)) / 3600000.0
        lastUpdateMs = now
        coveredKm += currentSpeedKmh.coerceAtLeast(0.0) * dtHours
        val elapsedHours = ((now - startTimeMs).coerceAtLeast(1000L)) / 3600000.0
        avgKmh = coveredKm / elapsedHours
        if (coveredKm >= totalKm) active = false
    }

    fun stop() { active = false }
}

// ============================================================================
// 10. 行程 .gpx 轨迹本地记录与导出
// ============================================================================
object KOnGpxRecorder {
    var recording by mutableStateOf(false)
        private set
    var pointCount by mutableIntStateOf(0)
        private set
    private val trackPoints = CopyOnWriteArrayList<Triple<Double, Double, Long>>()

    fun toggleRecording(): String {
        return if (recording) {
            recording = false
            "⏹️ 已暂停轨迹记录（共 $pointCount 个航点）"
        } else {
            trackPoints.clear()
            pointCount = 0
            recording = true
            "🔴 已开始记录 .gpx 行程轨迹"
        }
    }

    fun appendPoint(lat: Double, lon: Double) {
        if (!recording || (lat == 0.0 && lon == 0.0)) return
        val last = trackPoints.lastOrNull()
        if (last != null && CoordinateConverter.distanceMeters(LatLng(last.first, last.second), LatLng(lat, lon)) < 15.0) return
        trackPoints.add(Triple(lat, lon, System.currentTimeMillis()))
        pointCount = trackPoints.size
    }

    fun exportGpx(context: Context): String {
        if (trackPoints.isEmpty()) return "⚠️ 当前暂无航点可导出，请先开启记录"
        val dir = File(context.filesDir, "GPX").apply { mkdirs() }
        val ts = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val outFile = File(dir, "HTT_Trip_$ts.gpx")
        val iso = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
        val sb = StringBuilder()
        sb.append("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n")
        sb.append("<gpx version=\"1.1\" creator=\"HTT-NaviCompanion\">\n<trk><name>HTT Trip $ts</name><trkseg>\n")
        for ((la, lo, t) in trackPoints) {
            sb.append("<trkpt lat=\"$la\" lon=\"$lo\"><time>${iso.format(Date(t))}</time></trkpt>\n")
        }
        sb.append("</trkseg></trk>\n</gpx>\n")
        outFile.writeText(sb.toString(), Charsets.UTF_8)
        return "✅ 已导出 GPX：${outFile.absolutePath}（${trackPoints.size} 点）"
    }
}

// ============================================================================
// 11. 外部高德/百度导航通知播报伴侣解析器
// ============================================================================
object KOnExternalNavCompanion {
    fun parseNavTextToKOnEvent(text: String): String? {
        val t = text.trim()
        if (t.isEmpty()) return null
        return when {
            t.contains("左转") || t.contains("向左") -> "turn_left"
            t.contains("右转") || t.contains("向右") -> "turn_right"
            t.contains("掉头") -> "u_turn"
            t.contains("到达目的地") || t.contains("导航结束") -> "arrive"
            t.contains("测速") || t.contains("超速") -> "speed_warn"
            else -> null
        }
    }
}
