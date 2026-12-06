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
        val line = "[${timeFmt.format(Date())}] [$tag] ${sanitize(message)}"
        synchronized(lock) {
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
