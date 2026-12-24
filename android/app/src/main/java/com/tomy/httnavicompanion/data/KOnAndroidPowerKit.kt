package com.tomy.httnavicompanion.data

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.util.LruCache
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONObject
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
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

    var amapWebKey by mutableStateOf("")
        private set
    var volumeBlindControlEnabled by mutableStateOf(false)
        private set
    var oledShiftEnabled by mutableStateOf(true)
        private set

    fun init(context: Context) {
        val sp = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        amapWebKey = sp.getString(KEY_AMAP_WEB_KEY, "")?.trim() ?: ""
        volumeBlindControlEnabled = sp.getBoolean(KEY_VOL_BLIND, false)
        oledShiftEnabled = sp.getBoolean(KEY_OLED_SHIFT, true)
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

    fun testAmapWebKey(key: String, onResult: (Boolean, String) -> Unit) {
        val clean = key.trim()
        if (clean.isEmpty()) {
            onResult(false, "请先粘贴高德 Web 服务 API Key")
            return
        }
        thread(isDaemon = true) {
            var conn: HttpURLConnection? = null
            try {
                val encKey = URLEncoder.encode(clean, "UTF-8")
                val kw = URLEncoder.encode("天安门", "UTF-8")
                val u = "https://restapi.amap.com/v3/place/text?key=$encKey&keywords=$kw&offset=1"
                conn = (URL(u).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else (conn.errorStream ?: conn.inputStream)
                val body = BufferedReader(InputStreamReader(stream)).use { it.readText() }
                val obj = JSONObject(body)
                val ok = code == 200 && obj.optString("status") == "1"
                val msg = if (ok) "✅ 高德直连 Key 验证通过！已切换 100% 手机直连高德，不经过任何服务器。"
                else "❌ Key 验证失败: ${obj.optString("info", "HTTP_$code")}"
                Handler(Looper.getMainLooper()).post { onResult(ok, msg) }
            } catch (e: Exception) {
                Handler(Looper.getMainLooper()).post { onResult(false, "❌ 网络异常: ${e.message}") }
            } finally {
                conn?.disconnect()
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
                        var conn: HttpURLConnection? = null
                        try {
                            val u = "https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x=$x&y=$y&z=$z"
                            conn = (URL(u).openConnection() as HttpURLConnection).apply {
                                connectTimeout = 2500
                                readTimeout = 2500
                                setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/3.0")
                            }
                            if (conn.responseCode == 200) {
                                conn.inputStream.use { it.readBytes() }
                                ok += 1
                            }
                        } finally {
                            conn?.disconnect()
                        }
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
// 4. 国产 ROM 后台保活一键向导（小米/华为/OPPO/vivo）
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
// 5. 闲置缓存一键瘦身
// ============================================================================
object KOnAndroidMusicCache {
    fun getCacheStatsMB(context: Context): Pair<Double, Double> {
        val lruDir = File(context.cacheDir, "KOnAudioLRU")
        val legacyMusicDir = File(context.cacheDir, "MusicLRU")
        val ytCacheBytes = context.cacheDir.listFiles { _, name ->
            name.startsWith("yt_") && (name.endsWith(".m4a") || name.endsWith(".webm") || name.endsWith(".tmp"))
        }?.sumOf { it.length() } ?: 0L
        val voiceCacheDir = File(context.cacheDir, "voice_tmp")
        val tempVoiceBytes = context.cacheDir.listFiles { _, name ->
            name.startsWith("htt_voice_") || name.startsWith("kon_music_") || name.startsWith("kon_ptt_rx_")
        }?.sumOf { it.length() } ?: 0L
        val mBytes = dirSize(lruDir) + dirSize(legacyMusicDir) + ytCacheBytes
        val vBytes = dirSize(voiceCacheDir) + tempVoiceBytes + dirSize(File(context.cacheDir, "osmdroid"))
        return (mBytes / 1048576.0) to (vBytes / 1048576.0)
    }

    fun cleanupUnusedCaches(context: Context): String {
        var freed = 0L
        listOf(File(context.cacheDir, "KOnAudioLRU"), File(context.cacheDir, "MusicLRU"), File(context.cacheDir, "voice_tmp")).forEach { dir ->
            if (dir.exists()) {
                freed += dirSize(dir)
                dir.deleteRecursively()
            }
        }
        context.cacheDir.listFiles { _, name ->
            name.startsWith("htt_voice_") ||
                name.startsWith("kon_music_") ||
                name.startsWith("kon_ptt_rx_") ||
                (name.startsWith("yt_") && (name.endsWith(".m4a") || name.endsWith(".webm") || name.endsWith(".tmp")))
        }?.forEach { f ->
            freed += f.length()
            runCatching { f.delete() }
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
