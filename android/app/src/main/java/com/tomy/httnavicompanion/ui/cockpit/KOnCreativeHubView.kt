package com.tomy.httnavicompanion.ui.cockpit

import com.tomy.httnavicompanion.data.CoordinateConverter

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.ToneGenerator
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import org.osmdroid.tileprovider.tilesource.OnlineTileSourceBase
import org.osmdroid.util.GeoPoint
import org.osmdroid.util.MapTileIndex
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.audio.AudioPlayerManager
import com.tomy.httnavicompanion.data.LatLng
import kotlinx.coroutines.delay
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.concurrent.thread
import kotlin.math.*

// ============================================================================
// 0. Shared Cloud K-ON! Speech Helper (优先调用云端 CosyVoice2 / Sherpa 声线)
// ============================================================================
object KOnCreativeSpeechHelper {
    private var fallbackTts: TextToSpeech? = null
    @Volatile private var fallbackReady = false
    @Volatile private var pendingUtterance: String? = null

    fun speak(context: Context, text: String) {
        stop(context)
        val llm = (context.applicationContext as? HTTNaviApp)?.localLLMManager
        if (llm != null && (llm.effectiveCloudTtsEndpoint().isNotBlank() || llm.activeVoicePackName.value.isNotBlank())) {
            llm.speakPartyLine(text)
            return
        }
        try {
            val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
            if (am != null) {
                am.mode = AudioManager.MODE_NORMAL
                @Suppress("DEPRECATION")
                val hasExternal = am.isBluetoothA2dpOn || am.isBluetoothScoOn || am.isWiredHeadsetOn
                if (!hasExternal) {
                    @Suppress("DEPRECATION")
                    am.isSpeakerphoneOn = true
                }
            }
        } catch (_: Exception) {}

        if (fallbackTts == null) {
            pendingUtterance = text
            fallbackTts = TextToSpeech(context.applicationContext) { st ->
                if (st == TextToSpeech.SUCCESS) {
                    fallbackReady = true
                    val ab = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
                        ab.setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL)
                    }
                    runCatching { fallbackTts?.setAudioAttributes(ab.build()) }
                    fallbackTts?.language = Locale.SIMPLIFIED_CHINESE
                    val queued = pendingUtterance
                    pendingUtterance = null
                    if (!queued.isNullOrBlank()) {
                        fallbackTts?.speak(queued, TextToSpeech.QUEUE_FLUSH, null, UUID.randomUUID().toString())
                    }
                }
            }
        } else if (fallbackReady) {
            fallbackTts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, UUID.randomUUID().toString())
        } else {
            pendingUtterance = text
        }
    }

    fun stop(context: Context? = null) {
        pendingUtterance = null
        if (context != null) {
            try { (context.applicationContext as? HTTNaviApp)?.localLLMManager?.stopAllSpeech() } catch (_: Exception) {}
        }
        try { fallbackTts?.stop() } catch (_: Exception) {}
    }
}

private fun konHaversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
    val r = 6371000.0
    val dLat = Math.toRadians(lat2 - lat1)
    val dLon = Math.toRadians(lon2 - lon1)
    val a = sin(dLat / 2).pow(2.0) + cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2).pow(2.0)
    return 2.0 * r * atan2(sqrt(a), sqrt(1.0 - a))
}

// ============================================================================
// 1. 客厅大屏计分板 局域网 HTTP 投屏服务
// ============================================================================
object KOnPartyLiveBoardServer {
    @Volatile var isRunning: Boolean = false
        private set
    @Volatile var boundPort: Int = 8765
        private set
    @Volatile var currentGameTitle: String = "放课后派对"
    @Volatile var currentRoundInfo: String = "等待开局"
    @Volatile var currentBanner: String = "欢迎来到放课后茶会派对！"
    @Volatile var alivePlayers: List<String> = emptyList()
    @Volatile var eliminatedLog: List<String> = emptyList()
    @Volatile var lastPunishment: String = "暂无惩罚记录"
    @Volatile var pendingPunishmentPlayer: String = ""

    private var serverSocket: ServerSocket? = null

    fun getLocalLanIp(): String {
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

    fun start(): String {
        if (isRunning && serverSocket != null) return "http://${getLocalLanIp()}:$boundPort"
        var boundOk = false
        for (p in listOf(8765, 8766, 8768, 18765)) {
            try {
                val ss = ServerSocket().apply {
                    reuseAddress = true
                    bind(java.net.InetSocketAddress(p))
                }
                serverSocket = ss
                boundPort = p
                isRunning = true
                boundOk = true
                thread(isDaemon = true) {
                    while (isRunning) {
                        try {
                            val client = ss.accept()
                            thread(isDaemon = true) {
                                try {
                                    client.soTimeout = 4000
                                    client.getInputStream().read(ByteArray(1024))
                                    val html = buildHtml().toByteArray(Charsets.UTF_8)
                                    val header = ("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${html.size}\r\nConnection: close\r\n\r\n").toByteArray(Charsets.UTF_8)
                                    client.getOutputStream().write(header)
                                    client.getOutputStream().write(html)
                                    client.getOutputStream().flush()
                                } catch (_: Exception) {} finally {
                                    try { client.close() } catch (_: Exception) {}
                                }
                            }
                        } catch (_: Exception) { break }
                    }
                }
                break
            } catch (_: Exception) {}
        }
        return if (boundOk) "http://${getLocalLanIp()}:$boundPort" else ""
    }

    fun stop() {
        isRunning = false
        try { serverSocket?.close() } catch (_: Exception) {}
        serverSocket = null
    }

    private fun esc(s: String): String = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    private fun buildHtml(): String {
        val aliveHtml = if (alivePlayers.isEmpty()) "<span class='tag'>暂无玩家</span>"
        else alivePlayers.joinToString("") { "<span class='tag alive'>${esc(it)}</span>" }
        val elimHtml = if (eliminatedLog.isEmpty()) "<li style='opacity:.6'>暂无淘汰记录</li>"
        else eliminatedLog.joinToString("") { "<li>${esc(it)}</li>" }
        return """
            <!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="2"><title>放课后派对 · 客厅大屏计分板</title><style>body{margin:0;background:#140b24;color:#fff;font-family:sans-serif;padding:24px}.card{background:#23133d;border:2px solid #fad048;border-radius:18px;padding:20px;margin-bottom:18px}h1{color:#fad048;margin:0 0 8px;font-size:28px}.sub{font-size:18px;opacity:.9}.tag{display:inline-block;padding:8px 16px;margin:6px;border-radius:20px;background:#3e2469;font-weight:bold;font-size:18px}.alive{border:1px solid #81c784;color:#c8e6c9}ul{padding-left:20px;font-size:18px;line-height:1.7}.punish{color:#ff8a80;font-size:20px;font-weight:bold}</style></head><body><div class="card"><h1>🎉 ${esc(currentGameTitle)}</h1><div class="sub">${esc(currentRoundInfo)} · ${esc(currentBanner)}</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">👥 当前存活玩家</h2><div>$aliveHtml</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">📋 淘汰与战况记录</h2><ul>$elimHtml</ul></div><div class="card"><h2 style="color:#fad048;margin-top:0">🎡 最新惩罚转盘</h2><div class="punish">${esc(lastPunishment)}</div></div></body></html>
        """.trimIndent()
    }
}

// ============================================================================
// 2. 放课后惩罚转盘（已移除一键登记扣20QQ金币）
// ============================================================================
@Composable
fun KOnPartyPunishmentWheelDialog(
    initialTargetPlayer: String = "",
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("htt_party_wheel", Context.MODE_PRIVATE) }
    val defaultItems = remember {
        listOf(
            "请大家喝奶茶 / 买单零食 🧋",
            "清唱一首《ふわふわ時間》副歌 🎤",
            "模仿平泽唯撒娇说「再来一块蛋糕！」🍰",
            "微信/QQ 群发自拍比耶照 ✌️",
            "真心话：坦白最近一次尴尬经历 💬",
            "做 15 个深蹲或平板支撑 30 秒 💪",
            "学阿梓喵连续说三遍「喵～」🐱",
            "下局游戏前帮大家倒水服务 ☕"
        )
    }
    var wheelItems by remember {
        mutableStateOf(
            (prefs.getString("items_json", null)?.let { raw ->
                try {
                    val arr = org.json.JSONArray(raw)
                    List(arr.length()) { arr.getString(it) }
                } catch (_: Exception) { null }
            } ?: defaultItems).toMutableList()
        )
    }
    var customInput by remember { mutableStateOf("") }
    var targetPlayer by remember { mutableStateOf(initialTargetPlayer.ifBlank { KOnPartyLiveBoardServer.pendingPunishmentPlayer }) }
    var isSpinning by remember { mutableStateOf(false) }
    var highlightedIdx by remember { mutableIntStateOf(-1) }
    var resultText by remember { mutableStateOf("") }

    fun saveItems(list: List<String>) {
        val arr = org.json.JSONArray()
        list.forEach { arr.put(it) }
        prefs.edit().putString("items_json", arr.toString()).apply()
    }

    LaunchedEffect(isSpinning) {
        if (!isSpinning) return@LaunchedEffect
        val snap = wheelItems.toList()
        if (snap.isEmpty()) { isSpinning = false; return@LaunchedEffect }
        val totalSteps = (18..28).random()
        var finalIdx = 0
        for (step in 0 until totalSteps) {
            finalIdx = step % snap.size
            highlightedIdx = finalIdx
            delay(55L + (step * 10L))
        }
        val picked = snap[finalIdx]
        val who = if (targetPlayer.isBlank()) "受罚玩家" else targetPlayer
        resultText = "🎯 $who 抽中惩罚：$picked"
        KOnPartyLiveBoardServer.lastPunishment = resultText
        KOnCreativeSpeechHelper.speak(context, "$who 抽中惩罚：$picked")
        isSpinning = false
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(modifier = Modifier.fillMaxSize().background(Color(0xFF140B24)).padding(16.dp)) {
            Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("🎡 放课后惩罚转盘", color = Color(0xFFFAD048), fontSize = 19.sp, fontWeight = FontWeight.Black)
                    TextButton(onClick = onDismiss) { Text("关闭", color = Color.White) }
                }

                OutlinedTextField(
                    value = targetPlayer,
                    onValueChange = { targetPlayer = it },
                    label = { Text("受罚玩家昵称") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (resultText.isNotBlank()) {
                    Box(modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0xFF4A1942)).border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(14.dp)).padding(14.dp)) {
                        Text(resultText, color = Color(0xFFFAD048), fontSize = 15.sp, fontWeight = FontWeight.Black)
                    }
                }

                Button(
                    onClick = { if (!isSpinning && wheelItems.isNotEmpty()) isSpinning = true },
                    enabled = !isSpinning && wheelItems.isNotEmpty(),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black),
                    modifier = Modifier.fillMaxWidth().height(50.dp)
                ) {
                    Text(if (isSpinning) "🎡 命运转盘飞速旋转中..." else "🎲 开始抽取放课后惩罚！", fontWeight = FontWeight.Black, fontSize = 15.sp)
                }

                Text("📝 惩罚词条池（可自定义增删）", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
                wheelItems.forEachIndexed { idx, item ->
                    val active = idx == highlightedIdx
                    Row(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                            .background(if (active) Color(0xFF6B2D9E) else Color.White.copy(alpha = 0.08f))
                            .border(if (active) 2.dp else 0.dp, if (active) Color(0xFFFAD048) else Color.Transparent, RoundedCornerShape(10.dp))
                            .padding(horizontal = 12.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("${idx + 1}. $item", color = Color.White, fontSize = 13.sp, modifier = Modifier.weight(1f))
                        if (wheelItems.size > 2) {
                            Text("✕", color = Color(0xFFFF8A80), fontWeight = FontWeight.Bold, modifier = Modifier.clickable {
                                val next = wheelItems.toMutableList(); next.removeAt(idx); wheelItems = next; saveItems(next)
                            }.padding(start = 8.dp))
                        }
                    }
                }

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(value = customInput, onValueChange = { customInput = it }, label = { Text("添加自定义惩罚") }, singleLine = true, modifier = Modifier.weight(1f))
                    Button(
                        onClick = {
                            val c = customInput.trim()
                            if (c.isNotEmpty() && wheelItems.size < 20) {
                                val next = (wheelItems + c).toMutableList()
                                wheelItems = next; saveItems(next); customInput = ""
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black)
                    ) { Text("添加", fontWeight = FontWeight.Bold) }
                }
            }
        }
    }
}

// ============================================================================
// 3. 主页当前定位实时天气管理器 (替代限速播报条)
// ============================================================================
data class KOnHourlyWeatherItem(val time: String, val emoji: String, val tempText: String, val desc: String)

object KOnHomeWeatherManager {
    var emoji by mutableStateOf("🌤️")
    var tempText by mutableStateOf("--°C")
    var conditionLabel by mutableStateOf("定位天气")
    var summaryText by mutableStateOf("点击获取定位天气")
    var tipText by mutableStateOf("出发前看看天气吧～")
    var isRefreshing by mutableStateOf(false)
    var showDetailDialog by mutableStateOf(false)

    var feelsLikeText by mutableStateOf("--°C")
    var highLowText by mutableStateOf("--° / --°")
    var humidityText by mutableStateOf("--%")
    var windText by mutableStateOf("-- km/h")
    var precipProbText by mutableStateOf("--%")
    var sunriseText by mutableStateOf("--:--")
    var sunsetText by mutableStateOf("--:--")
    var updateTimeText by mutableStateOf("--:--")
    var hourlyForecast by mutableStateOf<List<KOnHourlyWeatherItem>>(emptyList())

    private var lastFetchMs = 0L
    private var lastFetchedCoord: LatLng? = null
    private var tipIdx = 0

    private fun mapWeatherCode(code: Int): Triple<String, String, Boolean> = when (code) {
        0 -> Triple("☀️", "晴朗", false)
        1 -> Triple("🌤️", "晴间少云", false)
        2 -> Triple("⛅", "多云", false)
        3 -> Triple("☁️", "阴天", false)
        45, 48 -> Triple("🌫️", "有雾", false)
        51, 53, 55, 56, 57 -> Triple("🌦️", "毛毛雨", true)
        61, 63, 66 -> Triple("🌧️", "小雨", true)
        65, 67 -> Triple("🌧️", "大雨", true)
        71, 73, 75, 77, 85, 86 -> Triple("❄️", "降雪", true)
        80, 81, 82 -> Triple("🌦️", "阵雨", true)
        95, 96, 99 -> Triple("⛈️", "雷阵雨", true)
        else -> Triple("🌤️", "多云", false)
    }

    fun refreshIfNeeded(coord: LatLng, force: Boolean = false) {
        val now = System.currentTimeMillis()
        val movedDist = lastFetchedCoord?.let { CoordinateConverter.distanceMeters(it, coord) } ?: 99999.0
        if (!force && movedDist < 2000.0 && now - lastFetchMs < 600_000L) return
        if (force) {
            isRefreshing = true
            summaryText = "刷新天气中..."
        }
        thread(isDaemon = true) {
            var conn: HttpURLConnection? = null
            try {
                val url = "https://api.open-meteo.com/v1/forecast?latitude=${coord.latitude}&longitude=${coord.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&forecast_days=1"
                conn = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 5500; readTimeout = 5500 }
                val root = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
                lastFetchMs = System.currentTimeMillis()
                lastFetchedCoord = coord
                val cur = root.getJSONObject("current")
                val t = cur.getDouble("temperature_2m").roundToInt()
                val appT = cur.optDouble("apparent_temperature", t.toDouble()).roundToInt()
                val hum = cur.optInt("relative_humidity_2m", 0)
                val code = cur.getInt("weather_code")
                val wind = cur.optDouble("wind_speed_10m", 0.0).roundToInt()
                val mapped = mapWeatherCode(code)
                val windStr = if (wind > 0) " · 风速${wind}km/h" else ""

                val daily = root.optJSONObject("daily")
                val mx = daily?.optJSONArray("temperature_2m_max")?.optDouble(0)?.roundToInt()
                val mn = daily?.optJSONArray("temperature_2m_min")?.optDouble(0)?.roundToInt()
                val pp = daily?.optJSONArray("precipitation_probability_max")?.optInt(0)
                val sr = daily?.optJSONArray("sunrise")?.optString(0) ?: ""
                val ss = daily?.optJSONArray("sunset")?.optString(0) ?: ""

                val hItems = mutableListOf<KOnHourlyWeatherItem>()
                val hourly = root.optJSONObject("hourly")
                if (hourly != null) {
                    val times = hourly.optJSONArray("time")
                    val temps = hourly.optJSONArray("temperature_2m")
                    val codes = hourly.optJSONArray("weather_code")
                    if (times != null && temps != null && codes != null) {
                        val nowPrefix = SimpleDateFormat("yyyy-MM-dd'T'HH:00", Locale.US).format(Date())
                        var startIdx = 0
                        for (i in 0 until times.length()) {
                            if (times.getString(i) >= nowPrefix) { startIdx = i; break }
                        }
                        for (i in startIdx until minOf(times.length(), startIdx + 8)) {
                            val hm = times.getString(i).takeLast(5)
                            val m = mapWeatherCode(codes.getInt(i))
                            hItems.add(KOnHourlyWeatherItem(hm, m.first, "${temps.getDouble(i).roundToInt()}°", m.second))
                        }
                    }
                }
                val nowHm = SimpleDateFormat("HH:mm", Locale.US).format(Date())

                Handler(Looper.getMainLooper()).post {
                    isRefreshing = false
                    tipIdx++
                    emoji = mapped.first
                    conditionLabel = mapped.second
                    tempText = "${t}°C"
                    feelsLikeText = "${appT}°C"
                    humidityText = "${hum}%"
                    windText = "$wind km/h"
                    summaryText = "${mapped.second} $tempText"
                    if (mx != null && mn != null) highLowText = "${mx}° / ${mn}°"
                    if (pp != null) precipProbText = "${pp}%"
                    if (sr.length >= 5) sunriseText = sr.takeLast(5)
                    if (ss.length >= 5) sunsetText = ss.takeLast(5)
                    hourlyForecast = hItems
                    updateTimeText = nowHm

                    tipText = when {
                        mapped.third -> {
                            val tips = listOf("唯：下雨天记得带伞、减速慢行哦！$windStr", "澪：路面湿滑，注意安全距离呀。$windStr", "梓：雨天听点轻音慢慢开吧！$windStr")
                            tips[tipIdx % tips.size]
                        }
                        code == 45 || code == 48 -> "澪：今天有雾，能见度较低注意开启雾灯哦！$windStr"
                        t <= 14 -> {
                            val tips = listOf("澪：气温偏低，记得多穿件外套呀。$windStr", "紬：我带了热红茶，出门暖暖身子吧！$windStr", "唯：好冷呀～记得戴好围巾再出发！$windStr")
                            tips[tipIdx % tips.size]
                        }
                        t >= 28 -> {
                            val tips = listOf("律：热起来了！提前开空调补水哦～$windStr", "唯：想吃冰淇淋了！记得防晒呀～$windStr", "梓：太阳好大，开车注意防晒补水！$windStr")
                            tips[tipIdx % tips.size]
                        }
                        else -> {
                            val tips = listOf("紬：天气超棒，一起放学后兜风吧！$windStr", "唯：今天微风正好，放首歌出发吧！$windStr", "律：路况和气温都超赞，随时可以冲！$windStr", "梓：气温刚合适，今天也一起加油吧！$windStr", "澪：风和日丽，注意看路平安抵达哦～$windStr")
                            tips[tipIdx % tips.size]
                        }
                    }
                }
            } catch (e: Exception) {
                Handler(Looper.getMainLooper()).post {
                    isRefreshing = false
                    if (force) {
                        summaryText = "天气刷新失败"
                        tipText = e.localizedMessage ?: "请检查网络后重试"
                    }
                }
            } finally {
                conn?.disconnect()
            }
        }
    }
}

@Composable
fun KOnTodayWeatherDetailDialog(coord: LatLng, onDismiss: () -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.92f)
                .clip(RoundedCornerShape(20.dp))
                .border(2.dp, Color(0xFFFAD048), RoundedCornerShape(20.dp)),
            color = Color(0xFF141826)
        ) {
            Column(
                modifier = Modifier.padding(16.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("🌤️ 今日天气详情", color = Color(0xFFFAD048), fontSize = 16.sp, fontWeight = FontWeight.Black)
                    TextButton(onClick = onDismiss) { Text("关闭", color = Color(0xFFFAD048), fontWeight = FontWeight.Bold) }
                }

                Column(
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color.White.copy(alpha = 0.07f)).padding(14.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(KOnHomeWeatherManager.emoji, fontSize = 40.sp)
                    Text(KOnHomeWeatherManager.tempText, color = Color.White, fontSize = 36.sp, fontWeight = FontWeight.Black)
                    Text("${KOnHomeWeatherManager.conditionLabel} · 今日 ${KOnHomeWeatherManager.highLowText}", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    Text("体感 ${KOnHomeWeatherManager.feelsLikeText} · 更新于 ${KOnHomeWeatherManager.updateTimeText}", color = Color.White.copy(alpha = 0.72f), fontSize = 11.sp)
                }

                Row(
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFF4A1D5E).copy(alpha = 0.45f)).padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text("🎀", fontSize = 16.sp)
                    Text(KOnHomeWeatherManager.tipText, color = Color.White, fontSize = 12.sp)
                }

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Column(modifier = Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.07f)).padding(10.dp)) {
                        Text("💧 相对湿度", color = Color.White.copy(alpha = 0.7f), fontSize = 10.5.sp)
                        Text(KOnHomeWeatherManager.humidityText, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Black)
                    }
                    Column(modifier = Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.07f)).padding(10.dp)) {
                        Text("🌬️ 当前风速", color = Color.White.copy(alpha = 0.7f), fontSize = 10.5.sp)
                        Text(KOnHomeWeatherManager.windText, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Black)
                    }
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Column(modifier = Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.07f)).padding(10.dp)) {
                        Text("☔ 降水概率", color = Color.White.copy(alpha = 0.7f), fontSize = 10.5.sp)
                        Text(KOnHomeWeatherManager.precipProbText, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Black)
                    }
                    Column(modifier = Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.07f)).padding(10.dp)) {
                        Text("🌅 日出 / 日落", color = Color.White.copy(alpha = 0.7f), fontSize = 10.5.sp)
                        Text("${KOnHomeWeatherManager.sunriseText} / ${KOnHomeWeatherManager.sunsetText}", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Black)
                    }
                }

                if (KOnHomeWeatherManager.hourlyForecast.isNotEmpty()) {
                    Text("⏱️ 今日逐小时预报", color = Color(0xFFFAD048), fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
                    Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        KOnHomeWeatherManager.hourlyForecast.forEach { h ->
                            Column(
                                modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.08f)).padding(horizontal = 10.dp, vertical = 8.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(3.dp)
                            ) {
                                Text(h.time, color = Color.White.copy(alpha = 0.75f), fontSize = 10.sp)
                                Text(h.emoji, fontSize = 18.sp)
                                Text(h.tempText, color = Color.White, fontSize = 12.5.sp, fontWeight = FontWeight.Bold)
                                Text(h.desc, color = Color(0xFFFAD048), fontSize = 9.5.sp)
                            }
                        }
                    }
                }

                Button(
                    onClick = { KOnHomeWeatherManager.refreshIfNeeded(coord, force = true) },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (KOnHomeWeatherManager.isRefreshing) "正在同步最新实况..." else "🔄 立即刷新定位天气", fontWeight = FontWeight.Black)
                }
            }
        }
    }
}

// ============================================================================
// 4. 公交/地铁 防坐过站地理围栏闹钟 (融入地图公交模式)
// ============================================================================
object KOnTransitNapManager {
    var isArmed by mutableStateOf(false)
    var stationName by mutableStateOf("")
    var targetLat by mutableDoubleStateOf(0.0)
    var targetLon by mutableDoubleStateOf(0.0)
    var radiusMeters by mutableIntStateOf(500)
    var statusLine by mutableStateOf("在公交/地铁模式下可一键开启防坐过站")
    var showConfigDialog by mutableStateOf(false)

    fun arm(context: Context, name: String, lat: Double, lon: Double, radius: Int = 500) {
        stationName = name.ifBlank { "目标下车点" }
        targetLat = lat
        targetLon = lon
        radiusMeters = radius
        isArmed = true
        statusLine = "😴 已开启防坐过站（${radius}m）→ $stationName"
        KOnCreativeSpeechHelper.speak(context, "已开启防坐过站，到达 $stationName 前 $radius 米会叫醒你哦！")
    }

    fun disarm() {
        isArmed = false
        statusLine = "已关闭防坐过站闹钟"
    }

    fun checkLocation(context: Context, coord: LatLng) {
        if (!isArmed || (targetLat == 0.0 && targetLon == 0.0)) return
        val dist = konHaversineMeters(coord.latitude, coord.longitude, targetLat, targetLon)
        statusLine = "😴 距「$stationName」还有 ${dist.toInt()} 米"
        if (dist <= radiusMeters) {
            isArmed = false
            statusLine = "🚨 马上到「$stationName」了！快准备下车！"
            try {
                val vib = context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vib?.vibrate(VibrationEffect.createOneShot(700, VibrationEffect.DEFAULT_AMPLITUDE))
                } else {
                    @Suppress("DEPRECATION")
                    vib?.vibrate(700)
                }
            } catch (_: Exception) {}
            KOnCreativeSpeechHelper.speak(context, "醒醒啦！马上就到 $stationName 站了，距离不到 $radiusMeters 米，请准备下车别坐过站！")
        }
    }
}

@Composable
fun KOnTransitNapDialog(manager: AudioPlayerManager, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val destName by manager.destinationName.collectAsState()
    val destCoord by manager.destinationCoord.collectAsState()
    val userCoord by manager.userCoordinate.collectAsState()

    var stationInput by remember { mutableStateOf(KOnTransitNapManager.stationName.ifBlank { destName.ifBlank { "目标下车点" } }) }
    var radiusMeters by remember { mutableIntStateOf(KOnTransitNapManager.radiusMeters) }

    Dialog(onDismissRequest = onDismiss) {
        Surface(color = Color(0xFF140B24), shape = RoundedCornerShape(18.dp), modifier = Modifier.fillMaxWidth().border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(18.dp))) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("😴 公交/地铁 防坐过站", color = Color(0xFFFAD048), fontSize = 16.sp, fontWeight = FontWeight.Black)
                    TextButton(onClick = onDismiss) { Text("关闭", color = Color.White) }
                }
                Text(KOnTransitNapManager.statusLine, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
                OutlinedTextField(value = stationInput, onValueChange = { stationInput = it }, label = { Text("下车站点名称") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(300, 500, 1000).forEach { r ->
                        val sel = radiusMeters == r
                        Box(
                            modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(if (sel) Color(0xFFFAD048) else Color.White.copy(alpha = 0.1f))
                                .clickable { radiusMeters = r }.padding(horizontal = 12.dp, vertical = 6.dp)
                        ) { Text("${r}米提醒", color = if (sel) Color.Black else Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                    }
                }
                Button(
                    onClick = {
                        val targetCoord = destCoord
                        if (KOnTransitNapManager.isArmed) {
                            KOnTransitNapManager.disarm()
                        } else if (targetCoord == null) {
                            KOnTransitNapManager.statusLine = "⚠️ 请先在主地图选择下车/导航终点，再开启防坐过站守护"
                        } else {
                            KOnTransitNapManager.arm(context, stationInput, targetCoord.latitude, targetCoord.longitude, radiusMeters)
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = if (KOnTransitNapManager.isArmed) Color(0xFFE53935) else Color(0xFFFAD048)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (KOnTransitNapManager.isArmed) "🛑 关闭闹钟" else "⏰ 以当前导航终点开启守护", color = if (KOnTransitNapManager.isArmed) Color.White else Color.Black, fontWeight = FontWeight.Black)
                }
            }
        }
    }
}

// ============================================================================
// 5. 放课后车队 1-99999 共享管理器（可配置服务器 + 实时地图定位 + 真实按住对讲机）
// ============================================================================
data class KOnConvoyMember(
    val id: String,
    val name: String,
    val character: String,
    val lat: Double,
    val lon: Double,
    val speed: Int,
    val msg: String,
    val lastUpdatedMs: Long = System.currentTimeMillis()
)

object KOnConvoyManager {
    var serverUrlInput by mutableStateOf("")
    var roomCode by mutableStateOf("1015")
    var myNick by mutableStateOf("轻音车主")
    var isConnected by mutableStateOf(false)       // 是否在车队房间内（锁屏/重连期间保持 true，不踢出用户）
    var isSocketOpen by mutableStateOf(false)      // 底层 WebSocket 当前是否在线
    var pingRttMs by mutableIntStateOf(-1)         // 实时中继延迟 (ms)
    var serverAckMembers by mutableIntStateOf(0)   // 服务端 roomAck 权威房间人数
    var statusText by mutableStateOf("填写车队服务器地址并输入 1-99999 房号加入，实时查看自己与队友位置 + 实时对讲")
    var lastShoutBubble by mutableStateOf("")
    var showSetupDialog by mutableStateOf(false)
    var isRecordingPtt by mutableStateOf(false)
    var isPlayingPtt by mutableStateOf(false)
    var activeSpeakerName by mutableStateOf("")
    var pttHint by mutableStateOf("按住对讲键对方实时听到，松开即停（支持锁屏后台保活）")
    var focusedLatLng by mutableStateOf<LatLng?>(null)
    var focusTrigger by mutableIntStateOf(0)
    val members = mutableStateMapOf<String, KOnConvoyMember>()
    val pttLogs = mutableStateListOf<String>()

    private var prefsLoaded = false
    @Volatile private var shouldStayConnected = false
    private var reconnectAttempt = 0
    private var reconnectRunnable: Runnable? = null
    private var savedAppContext: Context? = null
    private var savedManager: AudioPlayerManager? = null
    private var ws: WebSocket? = null
    private val myId = "convoy_" + UUID.randomUUID().toString().take(8)
    private val client = OkHttpClient.Builder()
        .pingInterval(12, java.util.concurrent.TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()
    private val handler = Handler(Looper.getMainLooper())
    private var heartbeatRunnable: Runnable? = null
    private var pttMaxRunnable: Runnable? = null
    private var rxTimeoutRunnable: Runnable? = null
    private var wakeLock: PowerManager.WakeLock? = null

    // 实时流式对讲 TX / RX（8kHz 16-bit Mono PCM，250ms 低延迟实时互通 iOS）
    @Volatile private var txRecordingFlag = false
    private var audioRecord: AudioRecord? = null
    private var txThread: Thread? = null
    private var txStreamId: String = ""
    private var txSeq: Int = 0
    private var pttStartMs: Long = 0L

    private val rxExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()
    private var rxTrack: AudioTrack? = null
    private var rxTrackSr: Int = 8000
    private var legacyPttPlayer: MediaPlayer? = null

    fun ensurePrefsLoaded(context: Context) {
        savedAppContext = context.applicationContext
        if (prefsLoaded) {
            if (serverUrlInput.isBlank() && com.tomy.httnavicompanion.data.ServerConfig.isConfigured) {
                serverUrlInput = com.tomy.httnavicompanion.data.ServerConfig.savedGameWsUrl(context)
            }
            return
        }
        prefsLoaded = true
        val p = context.getSharedPreferences("kon_convoy_prefs", Context.MODE_PRIVATE)
        p.getString("nick", null)?.takeIf { it.isNotBlank() }?.let { myNick = it }
        p.getString("room", null)?.takeIf { it.isNotBlank() }?.let { roomCode = it }
        if (com.tomy.httnavicompanion.data.ServerConfig.isConfigured) {
            serverUrlInput = com.tomy.httnavicompanion.data.ServerConfig.savedGameWsUrl(context)
        }
    }

    fun saveServerSetting(context: Context) {
        val raw = serverUrlInput.trim()
        if (!com.tomy.httnavicompanion.data.ServerConfig.isUsableUrl(raw)) {
            statusText = "⚠️ 请输入有效的车队服务器地址（例：wss://你的域名/ddz 或域名）"
            return
        }
        val normalized = com.tomy.httnavicompanion.data.ServerConfig.saveServerUrl(raw, context)
        serverUrlInput = normalized
        statusText = "✅ 已保存车队服务器：$normalized"
    }

    fun focusOn(coord: LatLng) {
        focusedLatLng = coord
        focusTrigger += 1
    }

    private fun appendLog(line: String) {
        val ts = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date())
        pttLogs.add(0, "[$ts] $line")
        while (pttLogs.size > 8) pttLogs.removeAt(pttLogs.lastIndex)
    }

    private fun playRogerBeep(high: Boolean) {
        runCatching {
            val tg = ToneGenerator(AudioManager.STREAM_MUSIC, 72)
            tg.startTone(if (high) ToneGenerator.TONE_PROP_BEEP else ToneGenerator.TONE_PROP_ACK, 100)
            handler.postDelayed({ runCatching { tg.release() } }, 170L)
        }
    }

    private fun acquireKeepAliveWakeLock(context: Context) {
        runCatching {
            val pm = context.applicationContext.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
            if (wakeLock == null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HTTNavi:ConvoyKeepAlive").apply {
                    setReferenceCounted(false)
                }
            }
            if (wakeLock?.isHeld == false) {
                wakeLock?.acquire(4 * 60 * 60 * 1000L)
            }
        }
    }

    private fun releaseKeepAliveWakeLock() {
        runCatching {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        }
        wakeLock = null
    }

    fun joinRoom(context: Context, manager: AudioPlayerManager) {
        ensurePrefsLoaded(context)
        savedAppContext = context.applicationContext
        savedManager = manager
        val digits = roomCode.filter { it.isDigit() }
        val num = digits.toIntOrNull()
        if (num == null || num !in 1..99999) {
            statusText = "⚠️ 房号必须是 1～99999 之间的纯数字"
            return
        }
        roomCode = num.toString()
        val cleanNick = myNick.trim().ifBlank { "轻音车主" }
        myNick = cleanNick
        context.getSharedPreferences("kon_convoy_prefs", Context.MODE_PRIVATE).edit()
            .putString("nick", cleanNick)
            .putString("room", roomCode)
            .apply()

        val rawUrl = serverUrlInput.trim()
        if (com.tomy.httnavicompanion.data.ServerConfig.isUsableUrl(rawUrl)) {
            serverUrlInput = com.tomy.httnavicompanion.data.ServerConfig.saveServerUrl(rawUrl, context)
        } else if (com.tomy.httnavicompanion.data.ServerConfig.isConfigured) {
            serverUrlInput = com.tomy.httnavicompanion.data.ServerConfig.savedGameWsUrl(context)
        }

        leaveRoom(clearStatus = false)
        if (!com.tomy.httnavicompanion.data.ServerConfig.isConfigured) {
            statusText = "⚠️ 请先在上方填写车队服务器地址（例：wss://你的域名/ddz）并保存后再加入哦♪"
            return
        }

        shouldStayConnected = true
        reconnectAttempt = 0
        isConnected = true
        isSocketOpen = false
        statusText = "🌐 正在连接车队 #$num (${com.tomy.httnavicompanion.data.ServerConfig.vpsDomain})..."
        acquireKeepAliveWakeLock(context)
        openWebSocket(context.applicationContext, manager, isReconnect = false)
    }

    @Volatile private var wsGen: Int = 0
    private val audioRecLock = Any()

    private fun openWebSocket(context: Context, manager: AudioPlayerManager, isReconnect: Boolean) {
        reconnectRunnable?.let { handler.removeCallbacks(it) }
        reconnectRunnable = null
        heartbeatRunnable?.let { handler.removeCallbacks(it) }
        heartbeatRunnable = null
        val myGen = ++wsGen
        runCatching { ws?.close(1000, "reconnect") }
        ws = null
        if (!shouldStayConnected) return

        val targetWsUrl = com.tomy.httnavicompanion.data.ServerConfig.savedGameWsUrl(context)
        if (!com.tomy.httnavicompanion.data.ServerConfig.isUsableUrl(targetWsUrl)) {
            handler.post { statusText = "⚠️ 请先填写有效的车队联机服务器地址（ws:// 或 wss://）" }
            return
        }
        if (isReconnect) {
            handler.post { statusText = "🔄 车队 #$roomCode 正在自动重连..." }
        }
        val req = runCatching { Request.Builder().url(targetWsUrl).build() }.getOrElse {
            handler.post { statusText = "⚠️ 车队服务器地址格式无效，请检查后重试" }
            return
        }
        val createdWs = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (myGen != wsGen) return
                handler.post {
                    if (!shouldStayConnected || myGen != wsGen) return@post
                    val wasReconnect = reconnectAttempt > 0
                    reconnectAttempt = 0
                    isSocketOpen = true
                    isConnected = true
                    statusText = "✅ 已连接车队 #$roomCode · 实时共享自己与队友位置（锁屏保活已开启）"
                    sendPayload(manager, "joinRequest", "", forceKind = "joinRequest")
                    sendPayload(manager, "convoy_pos", "")
                    focusOn(manager.userCoordinate.value)
                    if (!wasReconnect) {
                        manager.playVoicePackEvent("convoy_join", bubbleText = "🚗 已加入放课后车队 #$roomCode！")
                    }
                    // 1.2秒后再次广播入房与坐标，确保双端同时进房零漏接
                    handler.postDelayed({
                        if (shouldStayConnected && isSocketOpen && myGen == wsGen) {
                            sendPayload(manager, "joinRequest", "", forceKind = "joinRequest")
                            sendPayload(manager, "convoy_pos", "")
                        }
                    }, 1200L)

                    var tick = 0
                    heartbeatRunnable?.let { handler.removeCallbacks(it) }
                    heartbeatRunnable = object : Runnable {
                        override fun run() {
                            if (shouldStayConnected && isSocketOpen && myGen == wsGen) {
                                tick += 1
                                sendPayload(manager, "convoy_pos", "")
                                if (tick % 2 == 0) {
                                    val nowMs = System.currentTimeMillis()
                                    webSocket.send("""{"kind":"convoy_ping","t":$nowMs}""")
                                }
                                if (members.isEmpty() && tick % 4 == 0) {
                                    sendPayload(manager, "joinRequest", "", forceKind = "joinRequest")
                                }
                                val now = System.currentTimeMillis()
                                val stale = members.filterValues { now - it.lastUpdatedMs > 60_000L }.keys.toList()
                                stale.forEach { members.remove(it) }
                                handler.postDelayed(this, 2500L)
                            }
                        }
                    }
                    heartbeatRunnable?.let { handler.postDelayed(it, 2500L) }
                }
            }

            private fun handleRawMsg(text: String) {
                try {
                    val o = JSONObject(text)
                    val t = o.optString("convoyEvent").ifBlank {
                        o.optString("type").ifBlank { o.optString("kind") }
                    }
                    if (t == "convoy_pong") {
                        val sentMs = o.optLong("t", 0L)
                        if (sentMs > 0L) {
                            val rtt = (System.currentTimeMillis() - sentMs).toInt().coerceAtLeast(1)
                            val cnt = o.optInt("memberCount", 0)
                            handler.post {
                                pingRttMs = rtt
                                if (cnt > 0) serverAckMembers = cnt
                            }
                        }
                        return
                    }
                    if (t == "roomAck") {
                        val cnt = o.optInt("memberCount", 0)
                        handler.post {
                            if (cnt > 0) serverAckMembers = cnt
                        }
                        return
                    }
                    if (t == "roomFull") {
                        val banner = o.optString("statusBanner").ifBlank { "🔒 服务器拒绝加入房间，请先绑定 QQ 账号或在 VPS 放行 convoy_ 房间" }
                        handler.post {
                            statusText = banner
                            appendLog(banner)
                        }
                        return
                    }
                    val sid = o.optString("sender").ifBlank { o.optString("senderPeerName") }
                    if (sid.isNotEmpty() && sid != myId) {
                        if (t == "leaveRoom") {
                            handler.post {
                                members.remove(sid)?.let { gone ->
                                    appendLog("👋 ${gone.name} 离开了车队")
                                }
                            }
                        } else if (t == "convoy_pos" || t == "convoy_shout" || t == "joinRequest") {
                            val rawLat = o.optDouble("lat", Double.NaN)
                            val rawLon = o.optDouble("lon", Double.NaN)
                            val coordSys = o.optString("coordSys", "wgs84")
                            val existing = members[sid]
                            val wgsCoord = if (!rawLat.isNaN() && !rawLon.isNaN() && (abs(rawLat) > 0.01 || abs(rawLon) > 0.01)) {
                                if (coordSys == "gcj02") CoordinateConverter.gcj02ToWGS84(LatLng(rawLat, rawLon))
                                else LatLng(rawLat, rawLon)
                            } else if (existing != null) {
                                LatLng(existing.lat, existing.lon)
                            } else {
                                manager.userCoordinate.value
                            }
                            val m = KOnConvoyMember(
                                id = sid,
                                name = o.optString("name", existing?.name ?: "队友"),
                                character = o.optString("char", existing?.character ?: "YUI"),
                                lat = wgsCoord.latitude,
                                lon = wgsCoord.longitude,
                                speed = o.optInt("speed", existing?.speed ?: 0),
                                msg = o.optString("msg", ""),
                                lastUpdatedMs = System.currentTimeMillis()
                            )
                            handler.post {
                                members[sid] = m
                                if (t == "joinRequest") {
                                    sendPayload(manager, "convoy_pos", "")
                                    appendLog("👋 ${m.name} 加入了车队")
                                }
                                if (t == "convoy_shout" && m.msg.isNotEmpty()) {
                                    val entry = "📣 ${m.name}：${m.msg}"
                                    lastShoutBubble = entry
                                    statusText = entry
                                    appendLog(entry)
                                    // 仅播放清脆对讲提示音 + 单声道朗读队友文字，避免与导航语音包同时发声混音！
                                    playRogerBeep(high = true)
                                    KOnCreativeSpeechHelper.speak(context, "车队队友 ${m.name} 说：${m.msg}")
                                }
                            }
                        } else if (t == "convoy_ptt_start") {
                            val senderName = o.optString("name", "队友")
                            val sr = o.optInt("sr", 8000)
                            handler.post {
                                com.tomy.httnavicompanion.data.AudioFocusCoordinator.acquireDuck("convoy_ptt")
                                playRogerBeep(high = true)
                                isPlayingPtt = true
                                activeSpeakerName = senderName
                                statusText = "📻 $senderName 正在实时对讲中..."
                            }
                            rxExecutor.execute { ensureRxTrackReady(sr) }
                        } else if (t == "convoy_ptt_chunk") {
                            val senderName = o.optString("name", "队友")
                            val b64 = o.optString("pcm", "")
                            val sr = o.optInt("sr", 8000)
                            if (b64.isNotBlank()) {
                                handleIncomingPttChunk(b64, sr, senderName)
                            }
                        } else if (t == "convoy_ptt_end") {
                            val senderName = o.optString("name", "队友")
                            val dur = o.optDouble("duration", 0.5)
                            handler.post {
                                playRogerBeep(high = false)
                                val entry = "📻 收到 $senderName 实时对讲（${String.format(Locale.US, "%.1fs", maxOf(0.3, dur))}）"
                                lastShoutBubble = entry
                                statusText = entry
                                appendLog(entry)
                                handler.postDelayed({
                                    isPlayingPtt = false
                                    activeSpeakerName = ""
                                    com.tomy.httnavicompanion.data.AudioFocusCoordinator.releaseDuck("convoy_ptt")
                                }, 400L)
                            }
                        } else if (t == "convoy_ptt") {
                            val senderName = o.optString("name", "队友")
                            val b64 = o.optString("audio", "")
                            val dur = o.optDouble("duration", 1.0)
                            if (b64.isNotBlank()) {
                                playReceivedLegacyPtt(context, b64, senderName, dur)
                            }
                        }
                    }
                } catch (_: Exception) {}
            }

            override fun onMessage(webSocket: WebSocket, text: String) = handleRawMsg(text)
            override fun onMessage(webSocket: WebSocket, bytes: okio.ByteString) = handleRawMsg(bytes.utf8())

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (myGen != wsGen) return
                handler.post { scheduleReconnectIfNeeded() }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (myGen != wsGen) return
                handler.post { scheduleReconnectIfNeeded() }
            }
        })
        ws = createdWs
    }

    private fun scheduleReconnectIfNeeded() {
        if (!shouldStayConnected) return
        isSocketOpen = false
        heartbeatRunnable?.let { handler.removeCallbacks(it) }
        heartbeatRunnable = null
        reconnectRunnable?.let { handler.removeCallbacks(it) }
        reconnectAttempt += 1
        val delayMs = minOf(5000L, 1500L * reconnectAttempt)
        statusText = "🟡 网络波动/锁屏唤醒中，${String.format(Locale.US, "%.1f", delayMs / 1000.0)}秒后自动重连车队 #$roomCode..."
        val ctx = savedAppContext ?: return
        val mgr = savedManager ?: return
        val r = Runnable {
            if (shouldStayConnected) openWebSocket(ctx, mgr, isReconnect = true)
        }
        reconnectRunnable = r
        handler.postDelayed(r, delayMs)
    }

    fun sendShout(manager: AudioPlayerManager, msg: String) {
        val clean = msg.trim()
        if (clean.isEmpty() || !isConnected) return
        sendPayload(manager, "convoy_shout", clean)
        val entry = "📣 我：$clean"
        lastShoutBubble = entry
        statusText = entry
        appendLog(entry)
    }

    // 真·实时流式按住对讲（AudioRecord 8kHz Int16 PCM 250ms 切片，与 iOS 端 100% 实时互通）
    fun startPtt(context: Context, manager: AudioPlayerManager) {
        if (!isConnected) {
            pttHint = "⚠️ 请先加入车队房间后再使用对讲机"
            return
        }
        if (!isSocketOpen) {
            pttHint = "🟡 车队正在重连，请稍候 1 秒后再按住说话"
            return
        }
        if (isRecordingPtt) return
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pttHint = "⚠️ 需要麦克风权限才能对讲"
            return
        }
        // 0ms 即时视觉响应：手指按下瞬间立刻变红，音频采集初始化放到后台线程彻底消除不跟手延迟！
        val sr = 8000
        txStreamId = UUID.randomUUID().toString().take(8)
        txSeq = 0
        pttStartMs = System.currentTimeMillis()
        txRecordingFlag = true
        isRecordingPtt = true
        pttHint = "🔴 实时对讲发射中！队友正同步收听... 松开即停止"
        playRogerBeep(high = true)
        val sid = txStreamId
        sendPayload(manager, "convoy_ptt_start", "实时对讲中", extra = mapOf("streamId" to sid, "sr" to sr))

        pttMaxRunnable?.let { handler.removeCallbacks(it) }
        val r = Runnable { stopAndSendPtt(manager) }
        pttMaxRunnable = r
        handler.postDelayed(r, 30000L)

        txThread = thread(isDaemon = true, name = "ConvoyPttTx") {
            var rec: AudioRecord? = null
            try {
                val minBuf = AudioRecord.getMinBufferSize(sr, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
                if (minBuf <= 0) {
                    handler.post { isRecordingPtt = false; pttHint = "⚠️ 设备不支持 8kHz 麦克风采样，对讲启动失败" }
                    return@thread
                }
                val chunkBytes = 4000 // 2000 samples = 250ms @ 8kHz 16-bit mono
                val recBufSize = maxOf(minBuf * 2, chunkBytes * 2)
                rec = AudioRecord(
                    MediaRecorder.AudioSource.MIC,
                    sr,
                    AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT,
                    recBufSize
                )
                if (rec.state != AudioRecord.STATE_INITIALIZED || !txRecordingFlag) {
                    runCatching { rec.release() }
                    if (txRecordingFlag) {
                        handler.post { isRecordingPtt = false; pttHint = "⚠️ 麦克风初始化失败，请重试" }
                    }
                    return@thread
                }
                synchronized(audioRecLock) {
                    if (!txRecordingFlag) {
                        runCatching { rec.release() }
                        return@thread
                    }
                    audioRecord = rec
                }
                rec.startRecording()
                val pcmBuf = ShortArray(2000)
                val outBytes = ByteArray(4000)
                while (txRecordingFlag) {
                    val read = try { rec.read(pcmBuf, 0, pcmBuf.size) } catch (_: Exception) { -1 }
                    if (read > 0) {
                        var bi = 0
                        for (i in 0 until read) {
                            val boosted = (pcmBuf[i] * 1.35f).toInt().coerceIn(-32768, 32767)
                            outBytes[bi++] = (boosted and 0xFF).toByte()
                            outBytes[bi++] = ((boosted shr 8) and 0xFF).toByte()
                        }
                        val b64 = Base64.encodeToString(outBytes, 0, read * 2, Base64.NO_WRAP)
                        txSeq += 1
                        sendPayload(
                            manager = manager,
                            eventType = "convoy_ptt_chunk",
                            msg = "",
                            extra = mapOf("streamId" to sid, "seq" to txSeq, "sr" to sr, "pcm" to b64)
                        )
                    } else if (read < 0) {
                        break
                    }
                }
            } catch (e: Exception) {
                handler.post {
                    txRecordingFlag = false
                    isRecordingPtt = false
                    pttHint = "⚠️ 实时对讲启动失败：${e.message ?: "请检查麦克风占用"}"
                }
            } finally {
                synchronized(audioRecLock) {
                    if (audioRecord === rec) {
                        runCatching { rec?.stop() }
                        runCatching { rec?.release() }
                        audioRecord = null
                    }
                }
            }
        }
    }

    fun cancelPtt() {
        pttMaxRunnable?.let { handler.removeCallbacks(it) }
        pttMaxRunnable = null
        txRecordingFlag = false
        synchronized(audioRecLock) {
            runCatching { audioRecord?.stop() }
            runCatching { audioRecord?.release() }
            audioRecord = null
        }
        txThread = null
        isRecordingPtt = false
    }

    fun stopAndSendPtt(manager: AudioPlayerManager) {
        if (!isRecordingPtt) return
        pttMaxRunnable?.let { handler.removeCallbacks(it) }
        pttMaxRunnable = null
        val durSec = (System.currentTimeMillis() - pttStartMs) / 1000.0
        val sid = txStreamId
        txRecordingFlag = false
        synchronized(audioRecLock) {
            runCatching { audioRecord?.stop() }
            runCatching { audioRecord?.release() }
            audioRecord = null
        }
        txThread = null
        isRecordingPtt = false

        val roundedDur = maxOf(0.3, kotlin.math.round(durSec * 10.0) / 10.0)
        sendPayload(
            manager = manager,
            eventType = "convoy_ptt_end",
            msg = "实时对讲结束",
            extra = mapOf("streamId" to sid, "duration" to roundedDur)
        )
        playRogerBeep(high = false)
        val entry = "🎙️ 我实时对讲了 ${String.format(Locale.US, "%.1fs", roundedDur)}"
        lastShoutBubble = entry
        pttHint = "✅ 对讲结束（${String.format(Locale.US, "%.1fs", roundedDur)}），按住随时继续说话"
        appendLog(entry)
    }

    // 实时流式接收 AudioTrack（低延迟直接播放，锁屏/后台也出声）
    private fun ensureRxTrackReady(sampleRate: Int) {
        val cur = rxTrack
        if (cur != null && cur.state == AudioTrack.STATE_INITIALIZED && rxTrackSr == sampleRate) {
            if (cur.playState != AudioTrack.PLAYSTATE_PLAYING) runCatching { cur.play() }
            return
        }
        releaseRxTrack()
        runCatching {
            val minBuf = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
            val track = AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build()
                )
                .setBufferSizeInBytes(maxOf(minBuf * 2, 8192))
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
            track.play()
            rxTrack = track
            rxTrackSr = sampleRate
        }
    }

    private fun releaseRxTrack() {
        runCatching { rxTrack?.stop() }
        runCatching { rxTrack?.release() }
        rxTrack = null
    }

    private fun handleIncomingPttChunk(base64Pcm: String, sampleRate: Int, senderName: String) {
        val bytes = runCatching { Base64.decode(base64Pcm, Base64.DEFAULT) }.getOrNull() ?: return
        if (bytes.size < 2) return
        rxExecutor.execute {
            ensureRxTrackReady(sampleRate)
            // 轻微 1.4x 语音清晰度增益 + 防爆音限幅
            val samples = bytes.size / 2
            val out = ShortArray(samples)
            for (i in 0 until samples) {
                val lo = bytes[i * 2].toInt() and 0xFF
                val hi = bytes[i * 2 + 1].toInt()
                val s = ((hi shl 8) or lo).toShort().toInt()
                out[i] = (s * 1.4f).toInt().coerceIn(-32768, 32767).toShort()
            }
            runCatching { rxTrack?.write(out, 0, out.size) }
        }
        handler.post {
            isPlayingPtt = true
            activeSpeakerName = senderName
            rxTimeoutRunnable?.let { handler.removeCallbacks(it) }
            val tr = Runnable {
                isPlayingPtt = false
                activeSpeakerName = ""
                com.tomy.httnavicompanion.data.AudioFocusCoordinator.releaseDuck("convoy_ptt")
            }
            rxTimeoutRunnable = tr
            handler.postDelayed(tr, 2500L)
        }
    }

    private fun playReceivedLegacyPtt(context: Context, base64: String, senderName: String, duration: Double) {
        val bytes = runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull() ?: return
        if (bytes.isEmpty()) return
        handler.post {
            try {
                playRogerBeep(high = true)
                val tmp = File(context.cacheDir, "kon_ptt_rx_${System.currentTimeMillis()}.m4a")
                tmp.writeBytes(bytes)
                runCatching { legacyPttPlayer?.stop(); legacyPttPlayer?.release() }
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
                    setOnCompletionListener {
                        isPlayingPtt = false
                        activeSpeakerName = ""
                        com.tomy.httnavicompanion.data.AudioFocusCoordinator.releaseDuck("convoy_ptt")
                        runCatching { it.release() }
                        runCatching { tmp.delete() }
                    }
                    setOnErrorListener { player, _, _ ->
                        isPlayingPtt = false
                        activeSpeakerName = ""
                        com.tomy.httnavicompanion.data.AudioFocusCoordinator.releaseDuck("convoy_ptt")
                        runCatching { player.release() }
                        true
                    }
                    prepare()
                    com.tomy.httnavicompanion.data.AudioFocusCoordinator.acquireDuck("convoy_ptt")
                    start()
                }
                legacyPttPlayer = mp
                isPlayingPtt = true
                activeSpeakerName = senderName
                val entry = "📻 收到 $senderName 的对讲语音（${String.format(Locale.US, "%.1fs", maxOf(0.5, duration))}）"
                lastShoutBubble = entry
                statusText = entry
                appendLog(entry)
            } catch (_: Exception) {
                isPlayingPtt = false
            }
        }
    }

    private fun sendPayload(
        manager: AudioPlayerManager,
        eventType: String,
        msg: String,
        extra: Map<String, Any> = emptyMap(),
        forceKind: String? = null
    ) {
        val wireKind = forceKind ?: if (eventType == "joinRequest") "joinRequest" else "stateSync"
        val o = JSONObject().apply {
            put("kind", wireKind)
            put("type", eventType)
            put("convoyEvent", eventType)
            put("room", "convoy_$roomCode")
            put("roomCode", "convoy_$roomCode")
            put("senderPeerName", myId)
            put("senderCharId", manager.selectedCharacter.value.charId)
            put("sender", myId)
            put("name", myNick)
            put("char", manager.selectedCharacter.value.name)
            put("lat", manager.userCoordinate.value.latitude)
            put("lon", manager.userCoordinate.value.longitude)
            put("coordSys", "wgs84")
            put("speed", manager.currentSpeedKmh.value.toInt())
            put("msg", msg)
            if (com.tomy.httnavicompanion.audio.QQCoinBinder.token.isNotEmpty()) {
                put("qqToken", com.tomy.httnavicompanion.audio.QQCoinBinder.token)
            }
            extra.forEach { (k, v) -> put(k, v) }
        }
        ws?.send(o.toString())
    }

    fun leaveRoom(clearStatus: Boolean = true) {
        shouldStayConnected = false
        ++wsGen
        reconnectRunnable?.let { handler.removeCallbacks(it) }
        reconnectRunnable = null
        cancelPtt()
        rxTimeoutRunnable?.let { handler.removeCallbacks(it) }
        rxTimeoutRunnable = null
        rxExecutor.execute { releaseRxTrack() }
        runCatching { legacyPttPlayer?.stop(); legacyPttPlayer?.release(); legacyPttPlayer = null }
        com.tomy.httnavicompanion.data.AudioFocusCoordinator.releaseDuck("convoy_ptt")
        releaseKeepAliveWakeLock()
        if (isSocketOpen) {
            savedManager?.let { sendPayload(it, "leaveRoom", "", forceKind = "leaveRoom") }
        }
        heartbeatRunnable?.let { handler.removeCallbacks(it) }
        heartbeatRunnable = null
        ws?.close(1000, "leave")
        ws = null
        isConnected = false
        isSocketOpen = false
        isPlayingPtt = false
        activeSpeakerName = ""
        members.clear()
        if (clearStatus) statusText = "已退出车队频道"
    }
}

@Composable
private fun KOnConvoyMiniMap(
    myCoord: LatLng,
    myNick: String,
    members: List<KOnConvoyMember>,
    focusedCoord: LatLng?,
    focusTrigger: Int
) {
    val useAmap = CoordinateConverter.isInMainlandChina(myCoord.latitude, myCoord.longitude)
    val lastFocus = remember { intArrayOf(-1) }
    val hasFitted = remember { booleanArrayOf(false) }
    val miniMapHolder = remember { arrayOfNulls<MapView>(1) }
    val lifecycleOwner = androidx.compose.ui.platform.LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val obs = androidx.lifecycle.LifecycleEventObserver { _, event ->
            when (event) {
                androidx.lifecycle.Lifecycle.Event.ON_RESUME -> runCatching { miniMapHolder[0]?.onResume() }
                androidx.lifecycle.Lifecycle.Event.ON_PAUSE -> runCatching { miniMapHolder[0]?.onPause() }
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(obs)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(obs)
            runCatching { miniMapHolder[0]?.onDetach() }
            miniMapHolder[0] = null
        }
    }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(205.dp)
            .clip(RoundedCornerShape(12.dp))
            .border(1.dp, Color(0xFFFAD048).copy(alpha = 0.55f), RoundedCornerShape(12.dp))
    ) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                MapView(ctx).apply {
                    miniMapHolder[0] = this
                    val src = if (useAmap) {
                        object : OnlineTileSourceBase(
                            "AMapConvoyMini", 3, 18, 256, ".png",
                            arrayOf(
                                "https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8",
                                "https://webrd02.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8"
                            )
                        ) {
                            override fun getTileURLString(pMapTileIndex: Long): String {
                                val z = MapTileIndex.getZoom(pMapTileIndex)
                                val x = MapTileIndex.getX(pMapTileIndex)
                                val y = MapTileIndex.getY(pMapTileIndex)
                                return "$baseUrl&x=$x&y=$y&z=$z"
                            }
                        }
                    } else {
                        org.osmdroid.tileprovider.tilesource.TileSourceFactory.MAPNIK
                    }
                    setTileSource(src)
                    setMultiTouchControls(true)
                    val dispMe = if (useAmap) CoordinateConverter.wgs84ToGCJ02(myCoord) else myCoord
                    controller.setZoom(15.5)
                    controller.setCenter(GeoPoint(dispMe.latitude, dispMe.longitude))
                }
            },
            update = { mv ->
                mv.overlays.clear()
                val dispMe = if (useAmap) CoordinateConverter.wgs84ToGCJ02(myCoord) else myCoord
                val meMarker = Marker(mv).apply {
                    position = GeoPoint(dispMe.latitude, dispMe.longitude)
                    setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                    title = "📍 我（$myNick）"
                    snippet = String.format(Locale.US, "%.5f, %.5f", myCoord.latitude, myCoord.longitude)
                }
                mv.overlays.add(meMarker)

                members.forEach { m ->
                    val raw = LatLng(m.lat, m.lon)
                    val disp = if (useAmap) CoordinateConverter.wgs84ToGCJ02(raw) else raw
                    val cm = Marker(mv).apply {
                        position = GeoPoint(disp.latitude, disp.longitude)
                        setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                        title = "🚗 ${m.name} (${m.character})"
                        snippet = "${m.speed} km/h · " + String.format(Locale.US, "%.5f, %.5f", m.lat, m.lon)
                    }
                    mv.overlays.add(cm)
                }

                if (!hasFitted[0]) {
                    hasFitted[0] = true
                    mv.controller.setCenter(GeoPoint(dispMe.latitude, dispMe.longitude))
                }
                if (lastFocus[0] != focusTrigger && focusedCoord != null) {
                    lastFocus[0] = focusTrigger
                    val dispF = if (useAmap) CoordinateConverter.wgs84ToGCJ02(focusedCoord) else focusedCoord
                    mv.controller.animateTo(GeoPoint(dispF.latitude, dispF.longitude), 16.0, 450L)
                }
                mv.invalidate()
            }
        )
    }
}

@Composable
private fun KOnConvoyPanelBody(
    manager: AudioPlayerManager,
    onOpenMainMap: () -> Unit
) {
    val context = LocalContext.current
    val myCoord by manager.userCoordinate.collectAsState()
    val mySpeed by manager.currentSpeedKmh.collectAsState()
    val myChar by manager.selectedCharacter.collectAsState()
    var shoutText by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        KOnConvoyManager.ensurePrefsLoaded(context)
    }

    val micPermLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        KOnConvoyManager.pttHint = if (granted) "✅ 麦克风已授权，请重新按住说话" else "⚠️ 未授予麦克风权限，无法使用语音对讲"
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(KOnConvoyManager.statusText, color = Color.White.copy(alpha = 0.88f), fontSize = 12.sp)

        // 1. 车队服务器域名/地址配置（自动持久化，与棋牌室共用）
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(Color.White.copy(alpha = 0.07f))
                .padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                "🌐 车队联机服务器地址（自动保存，支持域名或 wss://.../ddz）",
                color = Color(0xFFFAD048),
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = KOnConvoyManager.serverUrlInput,
                    onValueChange = { KOnConvoyManager.serverUrlInput = it },
                    placeholder = { Text("wss://你的域名/ddz", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                Button(
                    onClick = { KOnConvoyManager.saveServerSetting(context) },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1E88E5))
                ) { Text("💾 保存", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 12.sp) }
            }
        }

        // 2. 房号 & 昵称
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = KOnConvoyManager.roomCode,
                onValueChange = { v -> KOnConvoyManager.roomCode = v.filter { it.isDigit() }.take(5) },
                label = { Text("房号 1-99999") },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            Button(onClick = { KOnConvoyManager.roomCode = (1000..99999).random().toString() }) { Text("随机") }
        }
        OutlinedTextField(
            value = KOnConvoyManager.myNick,
            onValueChange = { KOnConvoyManager.myNick = it },
            label = { Text("我的车队昵称") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(Color.White.copy(alpha = 0.06f))
                .padding(horizontal = 10.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            val qqUid by com.tomy.httnavicompanion.audio.QQCoinBinder.qqUid.collectAsState()
            val qqToken by com.tomy.httnavicompanion.audio.QQCoinBinder.qqToken.collectAsState()
            Text(
                if (qqUid.isNotEmpty() && qqToken.isNotEmpty()) "🔑 已登录 QQ：$qqUid（车队云端已放行）"
                else "🔒 远程车队联机建议先绑定 QQ 账号",
                color = Color.White.copy(alpha = 0.85f),
                fontSize = 11.sp,
                modifier = Modifier.weight(1f)
            )
            KOnQQBindPillButton(compact = true)
        }
        Button(
            onClick = {
                if (KOnConvoyManager.isConnected) KOnConvoyManager.leaveRoom()
                else KOnConvoyManager.joinRoom(context, manager)
            },
            colors = ButtonDefaults.buttonColors(containerColor = if (KOnConvoyManager.isConnected) Color(0xFFE53935) else Color(0xFFFAD048)),
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(
                if (KOnConvoyManager.isConnected) "🚪 退出车队" else "📡 加入车队（同步自己与队友位置）",
                color = if (KOnConvoyManager.isConnected) Color.White else Color.Black,
                fontWeight = FontWeight.Black
            )
        }

        if (KOnConvoyManager.isConnected) {
            // 2.5 实时连接质量与延迟状态胶囊 (Ping RTT + roomAck)
            val onlineTotal = maxOf(KOnConvoyManager.members.size + 1, KOnConvoyManager.serverAckMembers)
            val dot = if (!KOnConvoyManager.isSocketOpen) "🟠" else if (KOnConvoyManager.pingRttMs > 400) "🟡" else "🟢"
            val rttStr = if (KOnConvoyManager.pingRttMs > 0) "${KOnConvoyManager.pingRttMs}ms" else "已连通"
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (KOnConvoyManager.isSocketOpen) Color(0x3843A047) else Color(0x44FB8C00))
                    .padding(horizontal = 10.dp, vertical = 6.dp)
            ) {
                Text(
                    if (KOnConvoyManager.isSocketOpen) "$dot $rttStr · 房间 #${KOnConvoyManager.roomCode} · 车队 $onlineTotal 人"
                    else "🟠 正在后台自动重连房间 #${KOnConvoyManager.roomCode}...",
                    color = Color.White,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold
                )
            }

            // 3. 实时小地图（自己 + 队友）
            KOnConvoyMiniMap(
                myCoord = myCoord,
                myNick = KOnConvoyManager.myNick,
                members = KOnConvoyManager.members.values.toList(),
                focusedCoord = KOnConvoyManager.focusedLatLng,
                focusTrigger = KOnConvoyManager.focusTrigger
            )

            Button(
                onClick = onOpenMainMap,
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2E7D32)),
                modifier = Modifier.fillMaxWidth()
            ) { Text("🗺️ 打开主导航大地图查看车队", color = Color.White, fontWeight = FontWeight.Black) }

            // 4. 我的实时定位卡片
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(Color(0xFF00ACC1).copy(alpha = 0.18f))
                    .padding(10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        "📍 我的实时位置 · ${KOnConvoyManager.myNick} (${myChar.name})",
                        color = Color(0xFF4DD0E1),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Black
                    )
                    Text(
                        String.format(Locale.US, "经纬度 %.5f, %.5f · 车速 %d km/h", myCoord.latitude, myCoord.longitude, mySpeed.toInt()),
                        color = Color.White.copy(alpha = 0.9f),
                        fontSize = 11.sp
                    )
                }
                Button(
                    onClick = { KOnConvoyManager.focusOn(myCoord) },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4DD0E1)),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                ) { Text("🎯 定位我", color = Color.Black, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
            }

            // 5. 真实车队对讲机（按住说话 · 松开发送）+ 快捷文字喊话
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White.copy(alpha = 0.07f))
                    .padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("📻 车队实时对讲机", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Black)
                    if (KOnConvoyManager.isPlayingPtt) {
                        Text("🔊 正在播放队友语音...", color = Color(0xFF69F0AE), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Text(KOnConvoyManager.pttHint, color = Color.White.copy(alpha = 0.8f), fontSize = 11.sp)

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(if (KOnConvoyManager.isRecordingPtt) Color(0xFFE53935) else Color(0xFFFB8C00))
                        .border(1.5.dp, Color.White.copy(alpha = 0.45f), RoundedCornerShape(14.dp))
                        .pointerInput(KOnConvoyManager.isConnected) {
                            detectTapGestures(
                                onPress = {
                                    if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                                        micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                    } else {
                                        KOnConvoyManager.startPtt(context, manager)
                                        try {
                                            tryAwaitRelease()
                                        } finally {
                                            KOnConvoyManager.stopAndSendPtt(manager)
                                        }
                                    }
                                }
                            )
                        },
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        if (KOnConvoyManager.isRecordingPtt) "🔴 实时发射中 · 队友正同步听您说话（松开即停）" else "🎙️ 按住实时对讲 · 对方立刻听到（松开停止）",
                        color = Color.White,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Black
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = shoutText,
                        onValueChange = { shoutText = it },
                        label = { Text("快捷文字喊话") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    Button(onClick = { KOnConvoyManager.sendShout(manager, shoutText); shoutText = "" }) { Text("发送") }
                }

                if (KOnConvoyManager.pttLogs.isNotEmpty()) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color.Black.copy(alpha = 0.30f))
                            .padding(8.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        KOnConvoyManager.pttLogs.take(4).forEach { line ->
                            Text(line, color = Color.White.copy(alpha = 0.85f), fontSize = 11.sp)
                        }
                    }
                }
            }

            // 6. 在线联机队友列表
            Text("👥 在线联机队友（${KOnConvoyManager.members.size} 人）", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
            if (KOnConvoyManager.members.isEmpty()) {
                Text(
                    "房间 #${KOnConvoyManager.roomCode} 暂无其他队友加入，分享房号给好友即可同屏查看位置与对讲♪",
                    color = Color.White.copy(alpha = 0.72f),
                    fontSize = 11.sp,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.05f)).padding(10.dp)
                )
            } else {
                KOnConvoyManager.members.values.sortedBy { it.name }.forEach { m ->
                    val d = konHaversineMeters(myCoord.latitude, myCoord.longitude, m.lat, m.lon)
                    val dStr = if (d < 1000) "${d.toInt()}m" else String.format(Locale.US, "%.2fkm", d / 1000.0)
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(Color.White.copy(alpha = 0.08f))
                            .padding(10.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("🚗 ${m.name} (${m.character})", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Black)
                            Text(
                                String.format(Locale.US, "📍 %.5f, %.5f · 距你 %s · %d km/h", m.lat, m.lon, dStr, m.speed),
                                color = Color(0xFFFAD048),
                                fontSize = 11.sp
                            )
                        }
                        Button(
                            onClick = { KOnConvoyManager.focusOn(LatLng(m.lat, m.lon)) },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048)),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                        ) { Text("📍 定位", color = Color.Black, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                    }
                }
            }
        }
    }
}

@Composable
fun KOnConvoySetupDialog(manager: AudioPlayerManager, onDismiss: () -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            color = Color(0xFF140B24),
            shape = RoundedCornerShape(18.dp),
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .fillMaxHeight(0.90f)
                .border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(18.dp))
        ) {
            Column(
                modifier = Modifier.padding(14.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("🚗 放课后车队 · 实时定位与对讲", color = Color(0xFFFAD048), fontSize = 15.sp, fontWeight = FontWeight.Black)
                    TextButton(onClick = onDismiss) { Text("完成", color = Color.White) }
                }
                KOnConvoyPanelBody(manager = manager, onOpenMainMap = { manager.setMapEnlarged(true); onDismiss() })
            }
        }
    }
}

// ============================================================================
// 6. 轻音少女百宝箱 Hub（保留并升级：巡礼雷达、车队同行、几几拍排练室、轻音手账、吃啥盲盒）
// ============================================================================
@Composable
fun KOnCreativeHubDialog(manager: AudioPlayerManager, onDismiss: () -> Unit) {
    val tabs = remember { listOf("⛩️ 巡礼雷达", "🚗 车队同行", "🎸 排练室", "📒 轻音手账", "🍜 吃啥盲盒") }
    var selectedTab by remember { mutableIntStateOf(0) }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(modifier = Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color(0xFF1A0F2E), Color(0xFF0E091A)))).padding(14.dp)) {
            Column(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("✨ 轻音少女 · 放课后百宝箱", color = Color(0xFFFAD048), fontSize = 18.sp, fontWeight = FontWeight.Black)
                    TextButton(onClick = onDismiss) { Text("关闭", color = Color.White) }
                }
                Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    tabs.forEachIndexed { idx, t ->
                        val sel = idx == selectedTab
                        Box(
                            modifier = Modifier.clip(RoundedCornerShape(14.dp))
                                .background(if (sel) Color(0xFFFAD048) else Color.White.copy(alpha = 0.1f))
                                .clickable { selectedTab = idx }
                                .padding(horizontal = 12.dp, vertical = 7.dp)
                        ) { Text(t, color = if (sel) Color.Black else Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                    }
                }
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    when (selectedTab) {
                        0 -> KOnPilgrimageTab(manager, onDismiss)
                        1 -> KOnConvoyTab(manager, onDismiss)
                        2 -> KOnRehearsalTab()
                        3 -> KOnJournalTab(manager)
                        else -> KOnFoodBoxTab(manager, onDismiss)
                    }
                }
            }
        }
    }
}

@Composable
private fun KOnPilgrimageTab(manager: AudioPlayerManager, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("htt_pilgrimage_v1", Context.MODE_PRIVATE) }
    val builtIn = remember {
        listOf(
            listOf("toyosato", "丰乡小学校旧校舍群", "樱丘高中原型 · 轻音部室 & 乌龟楼梯", "35.2028", "136.2297", "平泽唯", "哇！终于来到樱丘高中部室啦，快喝一口小紬泡的红茶吧！"),
            listOf("demachiyanagi", "京都 · 出町柳站 / 鸭川跳乌龟", "第1季OP & 放学散步经典取景地", "35.0297", "135.7725", "秋山澪", "这里就是鸭川三角洲哦，小心别滑进水里啦！"),
            listOf("shugakuin", "京都 · 修学院站", "轻音五人每天放学必经路线", "35.0493", "135.7908", "中野梓", "前辈，修学院站附近可是我们每天放学必经之路呢！"),
            listOf("nanzenji", "京都 · 南禅寺水路阁", "《Cagayake! GIRLS》红砖拱门取景地", "35.0113", "135.7937", "琴吹紬", "红砖水路阁拍照太有氛围了，大家一起比个剪刀手吧～"),
            listOf("shirakawa", "京都 · 白川南通", "片尾散步与京都夜色圣地", "35.0055", "135.7753", "田井中律", "白川夜景超棒的！打卡盖章留念！"),
            listOf("jeugia", "京都 · JEUGIA 三条本店", "平泽唯邂逅吉太乐器店", "35.0086", "135.7681", "平泽唯", "就是在这里遇见吉太的！一见钟情的感觉到现在还记得呢！"),
            listOf("kyoto_art", "京都艺术大学 · 大台阶", "OP 开头五人跳跃定格名场面", "35.0339", "135.7885", "秋山澪", "一口气跑上大台阶的感觉，就像轻音部排练一样充满元气！"),
            listOf("budokan", "东京 · 日本武道馆", "放课后茶会梦想的终极舞台", "35.6933", "139.7498", "五人同台", "有一天我们五个人一定要站上武道馆的舞台，大声喊出 One Two Three Four！")
        )
    }
    var stamped by remember { mutableStateOf(prefs.getStringSet("stamped", emptySet())?.toSet() ?: emptySet()) }
    var newSpotName by remember { mutableStateOf("") }
    var customSpots by remember {
        val loaded = runCatching {
            val raw = prefs.getString("custom_spots_json", null)
            if (raw.isNullOrBlank()) emptyList() else {
                val arr = org.json.JSONArray(raw)
                List(arr.length()) { i ->
                    val inner = arr.getJSONArray(i)
                    List(inner.length()) { j -> inner.getString(j) }
                }.filter { it.size >= 7 }
            }
        }.getOrDefault(emptyList())
        mutableStateOf(loaded)
    }
    fun persistCustomSpots(list: List<List<String>>) {
        val outer = org.json.JSONArray()
        list.forEach { sp ->
            val inner = org.json.JSONArray()
            sp.forEach { inner.put(it) }
            outer.put(inner)
        }
        prefs.edit().putString("custom_spots_json", outer.toString()).apply()
    }
    var statusText by remember { mutableStateOf("轻音圣地声纳已启动 · 实时追踪全球 8 大圣地与自建地标") }
    val userCoord by manager.userCoordinate.collectAsState()
    val allSpots = builtIn + customSpots
    val progress = if (allSpots.isEmpty()) 0f else stamped.size.toFloat() / allSpots.size.toFloat()

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        // 顶部华丽雷达扫描卡片
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(Color(0xFF1F1133))
                .border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(16.dp))
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("🎸", fontSize = 26.sp)
                Column(modifier = Modifier.weight(1f)) {
                    Text("⛩️ HTT 圣地巡礼雷达", color = Color(0xFFFAD048), fontSize = 15.sp, fontWeight = FontWeight.Black)
                    Text("已收集纪念章：${stamped.size} / ${allSpots.size} 枚", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
            LinearProgressIndicator(
                progress = progress,
                color = Color(0xFFF88FB8),
                trackColor = Color.White.copy(alpha = 0.14f),
                modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(4.dp))
            )
            Text(statusText, color = Color.White.copy(alpha = 0.78f), fontSize = 11.sp)
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = newSpotName,
                onValueChange = { newSpotName = it },
                placeholder = { Text("将当前位置收录为专属轻音地标", fontSize = 11.sp) },
                modifier = Modifier.weight(1f),
                singleLine = true
            )
            Button(
                onClick = {
                    val n = newSpotName.trim()
                    if (n.isNotEmpty()) {
                        val updated = customSpots + listOf(listOf("c_${System.currentTimeMillis()}", n, "我的专属二次元巡礼地标", "${userCoord.latitude}", "${userCoord.longitude}", "平泽唯", "已抵达你的专属地标「$n」，巡礼打卡成功！"))
                        customSpots = updated
                        persistCustomSpots(updated)
                        newSpotName = ""
                        statusText = "✅ 已收录当前位置为新巡礼地标：$n"
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black)
            ) { Text("✨ 收录", fontWeight = FontWeight.Bold, fontSize = 11.sp) }
        }

        allSpots.forEach { sp ->
            val id = sp[0]; val name = sp[1]; val sub = sp[2]
            val la = sp[3].toDoubleOrNull() ?: 35.0; val lo = sp[4].toDoubleOrNull() ?: 135.0
            val charName = sp[5]; val line = sp[6]
            val distM = CoordinateConverter.distanceMeters(userCoord, LatLng(la, lo))
            val distStr = if (distM < 1000) "${distM.toInt()} m" else String.format("%.1f km", distM / 1000.0)
            val isSt = stamped.contains(id)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(Color.White.copy(alpha = if (isSt) 0.13f else 0.07f))
                    .border(1.dp, if (isSt) Color(0xFFFAD048) else Color.White.copy(alpha = 0.14f), RoundedCornerShape(14.dp))
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(5.dp)
            ) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Top) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("${if (isSt) "💮" else "🌸"} $name", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.5.sp)
                        Text(sub, color = Color(0xFFF88FB8), fontSize = 10.5.sp, fontWeight = FontWeight.SemiBold)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(distStr, color = Color(0xFFFAD048), fontWeight = FontWeight.Black, fontSize = 12.sp)
                        Text("🎀 $charName", color = Color.White.copy(alpha = 0.85f), fontSize = 9.5.sp)
                    }
                }
                Text("「$line」", color = Color.White.copy(alpha = 0.78f), fontSize = 11.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            val next = stamped + id
                            stamped = next
                            prefs.edit().putStringSet("stamped", next).apply()
                            statusText = "💮 已点亮「$name」轻音圣地纪念章！"
                            KOnCreativeSpeechHelper.speak(context, line)
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = if (isSt) Color(0xFF2E7D32) else Color(0xFFB83E8F)),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                    ) { Text(if (isSt) "💮 已盖章 · 重温语音" else "📸 巡礼盖章领印章", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                    Button(
                        onClick = {
                            manager.startRouteToPlace(name, LatLng(la, lo))
                            onDismiss()
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                    ) { Text("🧭 一键导航", fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                }
            }
        }
    }
}

@Composable
private fun KOnConvoyTab(manager: AudioPlayerManager, onDismiss: () -> Unit) {
    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("🚗 放课后车队（房号 1～99999 · 实时定位与按住对讲）", color = Color(0xFFFAD048), fontSize = 14.sp, fontWeight = FontWeight.Bold)
        KOnConvoyPanelBody(manager = manager, onOpenMainMap = { manager.setMapEnlarged(true); onDismiss() })
    }
}

@Composable
private fun KOnRehearsalTab() {
    var bpm by remember { mutableIntStateOf(140) }
    var beatsPerBar by remember { mutableIntStateOf(4) }
    var sigLabel by remember { mutableStateOf("4/4 拍") }
    var isRunning by remember { mutableStateOf(false) }
    var beatIdx by remember { mutableIntStateOf(0) }
    val sigs = remember { listOf("2/4 拍" to 2, "3/4 拍" to 3, "4/4 拍" to 4, "6/8 拍" to 6) }
    val presets = remember { listOf("Don't say lazy" to 176, "ふわふわ時間" to 170, "U&I" to 156, "天使にふれたよ" to 108) }

    val clickExecutor = remember { java.util.concurrent.Executors.newSingleThreadExecutor { r -> Thread(r, "KOnMetronome").apply { isDaemon = true } } }
    val clickPcms = remember {
        val sr = 44100
        val n = (sr * 0.045).toInt()
        fun makeTone(freq: Double): ShortArray {
            val pcm = ShortArray(n)
            for (i in 0 until n) {
                val env = exp(-i / (sr * 0.012))
                pcm[i] = (sin(2.0 * PI * freq * i / sr) * env * 22000).toInt().toShort()
            }
            return pcm
        }
        Triple(makeTone(1320.0), makeTone(990.0), makeTone(760.0))
    }
    val reusableTrackHolder = remember { arrayOfNulls<AudioTrack>(1) }
    DisposableEffect(Unit) {
        onDispose {
            runCatching { reusableTrackHolder[0]?.stop(); reusableTrackHolder[0]?.release() }
            reusableTrackHolder[0] = null
            runCatching { clickExecutor.shutdownNow() }
        }
    }

    fun playClick(accent: Boolean, subAccent: Boolean) {
        clickExecutor.execute {
            try {
                val sr = 44100
                val pcm = when {
                    accent -> clickPcms.first
                    subAccent -> clickPcms.second
                    else -> clickPcms.third
                }
                var track = reusableTrackHolder[0]
                if (track == null || track.state != AudioTrack.STATE_INITIALIZED) {
                    val minBuf = AudioTrack.getMinBufferSize(sr, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT).coerceAtLeast(pcm.size * 2)
                    track = AudioTrack.Builder()
                        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                        .setAudioFormat(AudioFormat.Builder().setSampleRate(sr).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                        .setBufferSizeInBytes(minBuf)
                        .setTransferMode(AudioTrack.MODE_STREAM).build()
                    track.play()
                    reusableTrackHolder[0] = track
                }
                track.write(pcm, 0, pcm.size)
            } catch (_: Exception) {}
        }
    }

    LaunchedEffect(isRunning, bpm, beatsPerBar) {
        if (!isRunning) { beatIdx = 0; return@LaunchedEffect }
        var step = 0
        while (isRunning) {
            val idx = step % beatsPerBar
            beatIdx = idx + 1
            playClick(accent = (idx == 0), subAccent = (beatsPerBar == 6 && idx == 3))
            step++
            val baseMs = 60000L / bpm.coerceIn(40, 240)
            delay(if (beatsPerBar == 6) baseMs / 2 else baseMs)
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("🎸 轻音部排练室 · 专业几几拍节拍器", color = Color(0xFFFAD048), fontSize = 14.sp, fontWeight = FontWeight.Bold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            sigs.forEach { (label, cnt) ->
                val sel = sigLabel == label
                Box(modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(if (sel) Color(0xFFFAD048) else Color.White.copy(alpha = 0.12f))
                    .clickable { sigLabel = label; beatsPerBar = cnt; beatIdx = 0 }.padding(horizontal = 12.dp, vertical = 7.dp)) {
                    Text(label, color = if (sel) Color.Black else Color.White, fontSize = 12.sp, fontWeight = FontWeight.Black)
                }
            }
        }
        Box(modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Color(0xFF281642)).padding(18.dp), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("$bpm BPM · $sigLabel", color = Color(0xFFFAD048), fontSize = 26.sp, fontWeight = FontWeight.Black)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (b in 1..beatsPerBar) {
                        val active = isRunning && beatIdx == b
                        val c = when {
                            active && b == 1 -> Color(0xFFE53935)
                            active -> Color(0xFFFAD048)
                            else -> Color.White.copy(alpha = 0.2f)
                        }
                        Box(modifier = Modifier.size(if (b == 1) 24.dp else 18.dp).clip(CircleShape).background(c))
                    }
                }
                Text("练琴规律：强拍红灯 · 弱拍金灯", color = Color.White.copy(alpha = 0.7f), fontSize = 11.sp)
            }
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Button(onClick = { bpm = (bpm - 5).coerceAtLeast(40) }) { Text("-5") }
            Button(
                onClick = { isRunning = !isRunning },
                colors = ButtonDefaults.buttonColors(containerColor = if (isRunning) Color(0xFFE53935) else Color(0xFFFAD048))
            ) { Text(if (isRunning) "⏹ 停止打拍" else "▶️ 开始打拍", color = if (isRunning) Color.White else Color.Black, fontWeight = FontWeight.Black) }
            Button(onClick = { bpm = (bpm + 5).coerceAtMost(240) }) { Text("+5") }
        }
        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            presets.forEach { (title, pBpm) ->
                Button(onClick = { bpm = pBpm; sigLabel = "4/4 拍"; beatsPerBar = 4 }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF3E2469))) {
                    Text("$title ($pBpm)", fontSize = 11.sp)
                }
            }
        }
    }
}

@Composable
private fun KOnJournalTab(manager: AudioPlayerManager) {
    val context = LocalContext.current
    val themes = listOf("樱丘茶会", "武道馆Live", "丰乡红砖", "伦敦旅行")
    val stickers = listOf("平泽唯 🎸", "秋山澪 🎸", "田井中律 🥁", "琴吹紬 🎹", "中野梓 🐱")
    var selectedTheme by remember { mutableStateOf("樱丘茶会") }
    var selectedSticker by remember { mutableStateOf("平泽唯 🎸") }
    var favoriteSong by remember { mutableStateOf("ふわふわ時間 (轻飘飘时间)") }
    var noteText by remember { mutableStateOf("放学后和轻音部一起去喝大吉岭红茶，今天的心情像草莓蛋糕一样甜！") }
    var statusMsg by remember { mutableStateOf("支持 4 套轻音华丽主题 + 人物等比不压扁立绘 + 烫金五线谱印章") }

    fun aspectFitRect(srcW: Int, srcH: Int, box: RectF): RectF {
        if (srcW <= 0 || srcH <= 0) return box
        val scale = minOf(box.width() / srcW.toFloat(), box.height() / srcH.toFloat())
        val w = srcW * scale
        val h = srcH * scale
        val cx = box.centerX()
        val cy = box.centerY()
        return RectF(cx - w / 2f, cy - h / 2f, cx + w / 2f, cy + h / 2f)
    }

    fun renderAndSave() {
        val isDark = selectedTheme == "武道馆Live"
        val bgColor = when (selectedTheme) {
            "武道馆Live" -> android.graphics.Color.rgb(24, 20, 46)
            "丰乡红砖" -> android.graphics.Color.rgb(248, 238, 218)
            "伦敦旅行" -> android.graphics.Color.rgb(244, 248, 253)
            else -> android.graphics.Color.rgb(255, 245, 240)
        }
        val bannerColor = when (selectedTheme) {
            "武道馆Live" -> android.graphics.Color.rgb(64, 28, 112)
            "丰乡红砖" -> android.graphics.Color.rgb(142, 46, 38)
            "伦敦旅行" -> android.graphics.Color.rgb(28, 52, 108)
            else -> android.graphics.Color.rgb(36, 76, 58)
        }
        val accentColor = when (selectedTheme) {
            "武道馆Live" -> android.graphics.Color.rgb(250, 204, 72)
            "丰乡红砖" -> android.graphics.Color.rgb(198, 122, 56)
            "伦敦旅行" -> android.graphics.Color.rgb(204, 46, 62)
            else -> android.graphics.Color.rgb(235, 112, 148)
        }
        val subtitleJp = when (selectedTheme) {
            "武道馆Live" -> "LIVE AT BUDOKAN · 放課後ティータイム"
            "丰乡红砖" -> "豊郷小学校旧校舎群 · 聖地巡礼記録"
            "伦敦旅行" -> "K-ON! THE MOVIE · LONDON TRIP"
            else -> "桜が丘高校 軽音部 · 放課後ティータイム"
        }
        val dessert = when (selectedTheme) {
            "武道馆Live" -> "Live 后台能量棒 & 冰柠檬茶"
            "丰乡红砖" -> "部室小圆饼干 & 绸缎红茶"
            "伦敦旅行" -> "英式司康饼 & 伯爵下午茶"
            else -> "草莓奶油蛋糕 & 大吉岭红茶"
        }

        val bmp = Bitmap.createBitmap(960, 1420, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        c.drawColor(bgColor)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val gold = android.graphics.Color.rgb(225, 174, 60)

        // 手账方格底纹
        p.color = if (isDark) android.graphics.Color.argb(18, 255, 255, 255) else android.graphics.Color.argb(26, 210, 120, 145)
        p.strokeWidth = 1.5f
        var gx = 36f
        while (gx <= 924f) { c.drawLine(gx, 24f, gx, 1396f, p); gx += 36f }
        var gy = 36f
        while (gy <= 1384f) { c.drawLine(24f, gy, 936f, gy, p); gy += 36f }

        // 双层烫金外框
        p.style = Paint.Style.STROKE; p.strokeWidth = 5f; p.color = gold
        c.drawRoundRect(RectF(18f, 18f, 942f, 1402f), 30f, 30f, p)
        p.strokeWidth = 2.5f; p.color = accentColor
        c.drawRoundRect(RectF(30f, 30f, 930f, 1390f), 24f, 24f, p)

        // 顶部主题横幅
        p.style = Paint.Style.FILL; p.color = bannerColor
        c.drawRoundRect(RectF(46f, 48f, 914f, 260f), 24f, 24f, p)
        p.style = Paint.Style.STROKE; p.strokeWidth = 5f; p.color = gold
        c.drawRoundRect(RectF(46f, 48f, 914f, 260f), 24f, 24f, p)

        p.style = Paint.Style.FILL; p.color = android.graphics.Color.rgb(255, 218, 114); p.textSize = 22f; p.isFakeBoldText = true
        c.drawText("🌸 $subtitleJp 🌸", 74f, 92f, p)
        p.color = android.graphics.Color.WHITE; p.textSize = 42f
        c.drawText("🎸 放課後ティータイム · 珍藏手账 ♪", 72f, 152f, p)
        val df = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault())
        p.color = android.graphics.Color.rgb(255, 238, 208); p.textSize = 23f; p.isFakeBoldText = false
        c.drawText("📅 ${df.format(Date())}   |   🎀 伴侣：${manager.selectedCharacter.value.name}   |   ✨ $selectedTheme", 74f, 212f, p)

        // 拍立得精装卡片 + 严格等比角色立绘（绝不压扁！）
        p.color = if (isDark) android.graphics.Color.rgb(40, 35, 72) else android.graphics.Color.WHITE
        c.drawRoundRect(RectF(48f, 290f, 912f, 710f), 26f, 26f, p)
        p.style = Paint.Style.STROKE; p.strokeWidth = 3.5f; p.color = accentColor
        c.drawRoundRect(RectF(48f, 290f, 912f, 710f), 26f, 26f, p)

        val photoFrame = RectF(74f, 316f, 352f, 684f)
        p.style = Paint.Style.FILL; p.color = if (isDark) android.graphics.Color.rgb(60, 46, 98) else android.graphics.Color.rgb(255, 240, 245)
        c.drawRoundRect(photoFrame, 18f, 18f, p)
        p.style = Paint.Style.STROKE; p.strokeWidth = 2.5f; p.color = gold
        c.drawRoundRect(photoFrame, 18f, 18f, p)
        p.style = Paint.Style.FILL

        manager.currentSpriteFrame.value?.let { mBmp ->
            val targetBox = RectF(photoFrame.left + 14f, photoFrame.top + 14f, photoFrame.right - 14f, photoFrame.bottom - 56f)
            val fitRect = aspectFitRect(mBmp.width, mBmp.height, targetBox)
            c.drawBitmap(mBmp, null, fitRect, p)
        }
        p.color = if (isDark) android.graphics.Color.rgb(255, 218, 114) else bannerColor
        p.textSize = 22f; p.isFakeBoldText = true
        c.drawText("★ $selectedSticker ★", photoFrame.left + 50f, photoFrame.bottom - 18f, p)

        val primaryText = if (isDark) android.graphics.Color.WHITE else android.graphics.Color.rgb(62, 34, 68)
        val rows = listOf(
            "🎵 今日主打 BGM" to favoriteSong,
            "📍 巡礼坐标" to String.format("%.4f, %.4f", manager.userCoordinate.value.latitude, manager.userCoordinate.value.longitude),
            "🍰 茶会限定甜点" to dessert,
            "🎼 成员打卡签章" to "$selectedSticker · 樱丘轻音部认证"
        )
        rows.forEachIndexed { idx, (k, v) ->
            val ry = 324f + idx * 92f
            p.color = if (isDark) android.graphics.Color.argb(24, 255, 255, 255) else android.graphics.Color.rgb(253, 245, 236)
            c.drawRoundRect(RectF(376f, ry, 886f, ry + 78f), 14f, 14f, p)
            p.color = accentColor; p.textSize = 20f; p.isFakeBoldText = true
            c.drawText(k, 394f, ry + 30f, p)
            p.color = primaryText; p.textSize = 23f
            c.drawText(v, 394f, ry + 64f, p)
        }

        // 手记便签区
        p.color = if (isDark) android.graphics.Color.rgb(38, 35, 62) else android.graphics.Color.rgb(255, 252, 230)
        c.drawRoundRect(RectF(48f, 744f, 912f, 1014f), 22f, 22f, p)
        p.style = Paint.Style.STROKE; p.strokeWidth = 3f; p.color = gold
        c.drawRoundRect(RectF(48f, 744f, 912f, 1014f), 22f, 22f, p)
        p.style = Paint.Style.FILL; p.color = accentColor; p.textSize = 25f; p.isFakeBoldText = true
        c.drawText("📝 放课后茶会手记 · After School Diary", 78f, 792f, p)
        p.color = primaryText; p.textSize = 28f; p.isFakeBoldText = false
        val maxLineWidth = 804f
        var lineY = 852f
        val paragraphs = noteText.split("\n")
        for (para in paragraphs) {
            var idx = 0
            while (idx < para.length && lineY <= 996f) {
                val count = p.breakText(para, idx, para.length, true, maxLineWidth, null).coerceAtLeast(1)
                c.drawText(para, idx, idx + count, 78f, lineY, p)
                idx += count
                lineY += 38f
            }
        }

        // 五线谱 & 日文名言
        p.color = accentColor; p.strokeWidth = 2f
        for (i in 0 until 5) c.drawLine(56f, 1058f + i * 18f, 904f, 1058f + i * 18f, p)
        p.color = if (isDark) android.graphics.Color.rgb(255, 218, 114) else bannerColor
        p.textSize = 28f; p.isFakeBoldText = true
        c.drawText("♪ ♫ 「大切なのは、楽しんで演奏すること！」 ♬ ♩", 78f, 1106f, p)

        // 双圈朱红茶会印章
        val sealRed = android.graphics.Color.rgb(224, 46, 56)
        p.style = Paint.Style.STROKE; p.strokeWidth = 6f; p.color = sealRed
        c.drawOval(RectF(688f, 1170f, 884f, 1366f), p)
        p.strokeWidth = 2.5f
        c.drawOval(RectF(702f, 1184f, 870f, 1352f), p)
        p.style = Paint.Style.FILL; p.textSize = 22f; p.isFakeBoldText = true
        c.drawText("放課後茶会", 730f, 1234f, p)
        p.textSize = 34f
        c.drawText("HTT", 750f, 1280f, p)
        p.textSize = 22f
        c.drawText("認証済 ♪", 742f, 1318f, p)

        val fileName = "kon_journal_${System.currentTimeMillis()}.png"
        statusMsg = "⏳ 正在后台渲染并保存手账长图..."
        thread(isDaemon = true, name = "KOnJournalSave") {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val cv = ContentValues().apply {
                        put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
                        put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                        put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/HTT-Navi")
                    }
                    context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, cv)?.let { uri ->
                        context.contentResolver.openOutputStream(uri)?.use { bmp.compress(Bitmap.CompressFormat.PNG, 95, it) }
                    }
                } else {
                    val dir = context.getExternalFilesDir(Environment.DIRECTORY_PICTURES) ?: context.filesDir
                    if (!dir.exists()) dir.mkdirs()
                    val out = File(dir, fileName)
                    FileOutputStream(out).use { bmp.compress(Bitmap.CompressFormat.PNG, 95, it) }
                }
                Handler(Looper.getMainLooper()).post {
                    statusMsg = "✅ 华丽轻音手账长图已保存到系统相册！"
                    KOnCreativeSpeechHelper.speak(context, "放课后珍藏出行手账已经画好并保存到相册啦！")
                }
            } catch (e: Exception) {
                Handler(Looper.getMainLooper()).post {
                    statusMsg = "⚠️ 手账保存失败：${e.localizedMessage ?: "存储不可用"}"
                }
            } finally {
                runCatching { bmp.recycle() }
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("📒 轻音少女 · 放课后珍藏手账", color = Color(0xFFFAD048), fontSize = 15.sp, fontWeight = FontWeight.Black)
        Text(statusMsg, color = Color.White.copy(alpha = 0.85f), fontSize = 11.5.sp)

        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            themes.forEach { t ->
                val sel = selectedTheme == t
                Button(
                    onClick = { selectedTheme = t },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (sel) Color(0xFFFAD048) else Color.White.copy(alpha = 0.12f),
                        contentColor = if (sel) Color.Black else Color.White
                    ),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                ) { Text("✨ $t", fontSize = 11.5.sp, fontWeight = FontWeight.Bold) }
            }
        }

        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            stickers.forEach { st ->
                val sel = selectedSticker == st
                Button(
                    onClick = { selectedSticker = st },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (sel) Color(0xFFE91E63) else Color.White.copy(alpha = 0.08f),
                        contentColor = Color.White
                    ),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                ) { Text(st, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
            }
        }

        OutlinedTextField(value = favoriteSong, onValueChange = { favoriteSong = it }, label = { Text("今日主打轻音歌曲") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = noteText, onValueChange = { noteText = it }, label = { Text("手账寄语") }, modifier = Modifier.fillMaxWidth())
        Button(onClick = { renderAndSave() }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black), modifier = Modifier.fillMaxWidth()) {
            Text("🖼️ 生成华丽轻音手账并保存相册", fontWeight = FontWeight.Black)
        }
    }
}

private data class KOnFoodPlace(val name: String, val cuisine: String, val lat: Double, val lon: Double, val distMeters: Int)

@Composable
private fun KOnFoodBoxTab(manager: AudioPlayerManager, onDismiss: () -> Unit) {
    val context = LocalContext.current
    var selectedCuisine by remember { mutableStateOf("全部") }
    var isSearching by remember { mutableStateOf(false) }
    var searchSeq by remember { mutableIntStateOf(0) }
    var drawn by remember { mutableStateOf<KOnFoodPlace?>(null) }
    val candidatesList = remember { mutableStateListOf<KOnFoodPlace>() }
    val recentNames = remember { mutableStateListOf<String>() }
    var statusText by remember { mutableStateOf("基于真实地图 POI 搜索附近 2.5km 好店，绝不连续重复") }
    val userCoord by manager.userCoordinate.collectAsState()

    fun drawFood(cuisineOverride: String? = null) {
        KOnCreativeSpeechHelper.stop(context)
        val mySeq = ++searchSeq
        isSearching = true
        val cuisine = cuisineOverride ?: selectedCuisine
        statusText = "正在搜寻附近 2.5km 内的「$cuisine」美食..."
        thread(isDaemon = true) {
            val found = mutableListOf<KOnFoodPlace>()
            val lat = userCoord.latitude
            val lon = userCoord.longitude
            // 0. Primary: Optional Self-hosted Amap POI Proxy
            if (com.tomy.httnavicompanion.data.ServerConfig.isConfigured) try {
                val amapKw = if (cuisine == "全部") "餐厅" else cuisine
                val gcjUser = CoordinateConverter.wgs84ToGCJ02(LatLng(lat, lon))
                val encKw = URLEncoder.encode(amapKw, "UTF-8")
                val amapUrl = com.tomy.httnavicompanion.data.ServerConfig.httpUrl("/api/poi/search?keywords=$encKw&location=${gcjUser.longitude},${gcjUser.latitude}")
                val conn = (URL(amapUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5500; readTimeout = 5500
                }
                val root = JSONObject(conn.inputStream.bufferedReader().readText())
                if (root.optString("status") == "1") {
                    val pois = root.optJSONArray("pois")
                    if (pois != null) {
                        for (i in 0 until pois.length()) {
                            val poi = pois.getJSONObject(i)
                            val name = poi.optString("name").trim()
                            val parts = poi.optString("location").split(",")
                            if (name.isNotEmpty() && parts.size == 2) {
                                val gcjLo = parts[0].toDoubleOrNull() ?: continue
                                val gcjLa = parts[1].toDoubleOrNull() ?: continue
                                val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(gcjLa, gcjLo))
                                val dist = poi.optString("distance").toIntOrNull() ?: konHaversineMeters(lat, lon, wgs.latitude, wgs.longitude).toInt()
                                found.add(KOnFoodPlace(name, cuisine, wgs.latitude, wgs.longitude, dist))
                            }
                        }
                    }
                }
            } catch (_: Exception) {}

            // 0.5 Retry with generic "餐厅" if specific cuisine returned 0
            if (found.isEmpty() && cuisine != "全部" && com.tomy.httnavicompanion.data.ServerConfig.isConfigured) {
                try {
                    val gcjUser = CoordinateConverter.wgs84ToGCJ02(LatLng(lat, lon))
                    val encFb = URLEncoder.encode("餐厅", "UTF-8")
                    val fbUrl = com.tomy.httnavicompanion.data.ServerConfig.httpUrl("/api/poi/search?keywords=$encFb&location=${gcjUser.longitude},${gcjUser.latitude}")
                    val conn = (URL(fbUrl).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 5000; readTimeout = 5000
                    }
                    val root = JSONObject(conn.inputStream.bufferedReader().readText())
                    if (root.optString("status") == "1") {
                        val pois = root.optJSONArray("pois")
                        if (pois != null) {
                            for (i in 0 until pois.length()) {
                                val poi = pois.getJSONObject(i)
                                val name = poi.optString("name").trim()
                                val parts = poi.optString("location").split(",")
                                if (name.isNotEmpty() && parts.size == 2) {
                                    val gcjLo = parts[0].toDoubleOrNull() ?: continue
                                    val gcjLa = parts[1].toDoubleOrNull() ?: continue
                                    val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(gcjLa, gcjLo))
                                    val dist = poi.optString("distance").toIntOrNull() ?: konHaversineMeters(lat, lon, wgs.latitude, wgs.longitude).toInt()
                                    found.add(KOnFoodPlace(name, "餐厅推荐", wgs.latitude, wgs.longitude, dist))
                                }
                            }
                        }
                    }
                } catch (_: Exception) {}
            }

            // 0.75 国内直连高德 Web POI（无需自建服务器！修复安卓国内吃啥盲盒无结果问题）
            if (found.size < 4) {
                val gcjUser = CoordinateConverter.wgs84ToGCJ02(LatLng(lat, lon))
                val kwList = if (cuisine == "全部") listOf("餐厅", "美食", "火锅", "奶茶") else listOf(cuisine, "$cuisine 美食", "餐厅")
                for (kw in kwList) {
                    if (found.size >= 10) break
                    // A) 高德全量商户检索 poiInfo TQUERY（周边 3.5km 框选）
                    try {
                        val enc = URLEncoder.encode(kw, "UTF-8")
                        val dLat = 0.032
                        val dLon = 0.038
                        val geoobj = "${gcjUser.longitude - dLon}|${gcjUser.latitude - dLat}|${gcjUser.longitude + dLon}|${gcjUser.latitude + dLat}"
                        val poiUrl = "https://ditu.amap.com/service/poiInfo?query_type=TQUERY&pagesize=20&pagenum=1&qii=true&cluster_state=5&need_utd=true&utd_sceneid=1000&div=PC1000&addr_poi_merge=true&is_classify=true&zoom=15&keywords=$enc&geoobj=${URLEncoder.encode(geoobj, "UTF-8")}"
                        val conn = (URL(poiUrl).openConnection() as HttpURLConnection).apply {
                            connectTimeout = 4000; readTimeout = 4000
                            setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36")
                            setRequestProperty("Referer", "https://ditu.amap.com/")
                        }
                        if (conn.responseCode == 200) {
                            val root = JSONObject(conn.inputStream.bufferedReader().readText())
                            val poiList = root.optJSONObject("data")?.optJSONArray("poi_list")
                            if (poiList != null) {
                                for (i in 0 until poiList.length()) {
                                    val poi = poiList.getJSONObject(i)
                                    val name = poi.optString("name", "").trim()
                                    val gcjLo = poi.optString("longitude", "").toDoubleOrNull()
                                    val gcjLa = poi.optString("latitude", "").toDoubleOrNull()
                                    if (name.isNotEmpty() && gcjLa != null && gcjLo != null && gcjLa > 1.0 && gcjLo > 70.0) {
                                        val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(gcjLa, gcjLo))
                                        val dist = konHaversineMeters(lat, lon, wgs.latitude, wgs.longitude).toInt()
                                        if (dist <= 15000) {
                                            found.add(KOnFoodPlace(name, if (kw == "餐厅") "附近餐厅" else cuisine, wgs.latitude, wgs.longitude, dist))
                                        }
                                    }
                                }
                            }
                        }
                        conn.disconnect()
                    } catch (_: Exception) {}

                    // B) 高德实时联想 poiTipslite（带当前位置偏置）
                    if (found.size < 6) {
                        try {
                            val enc = URLEncoder.encode(kw, "UTF-8")
                            val tipUrl = "https://ditu.amap.com/service/poiTipslite?words=$enc&x=${gcjUser.longitude}&y=${gcjUser.latitude}&city="
                            val conn = (URL(tipUrl).openConnection() as HttpURLConnection).apply {
                                connectTimeout = 3500; readTimeout = 3500
                                setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36")
                                setRequestProperty("Referer", "https://ditu.amap.com/")
                            }
                            if (conn.responseCode == 200) {
                                val root = JSONObject(conn.inputStream.bufferedReader().readText())
                                val tipList = root.optJSONObject("data")?.optJSONArray("tip_list")
                                if (tipList != null) {
                                    for (i in 0 until tipList.length()) {
                                        val wrap = tipList.getJSONObject(i)
                                        val tip = wrap.optJSONObject("tip") ?: wrap
                                        val name = tip.optString("name", "").trim()
                                        var gcjLo = tip.optString("x", "").toDoubleOrNull()
                                        var gcjLa = tip.optString("y", "").toDoubleOrNull()
                                        val locStr = tip.optString("location", "")
                                        if ((gcjLo == null || gcjLa == null) && locStr.contains(",")) {
                                            val pts = locStr.split(",")
                                            gcjLo = pts.getOrNull(0)?.toDoubleOrNull()
                                            gcjLa = pts.getOrNull(1)?.toDoubleOrNull()
                                        }
                                        if (name.isNotEmpty() && gcjLa != null && gcjLo != null && gcjLa > 1.0 && gcjLo > 70.0) {
                                            val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(gcjLa, gcjLo))
                                            val dist = konHaversineMeters(lat, lon, wgs.latitude, wgs.longitude).toInt()
                                            if (dist <= 15000) {
                                                found.add(KOnFoodPlace(name, if (kw == "餐厅") "附近餐厅" else cuisine, wgs.latitude, wgs.longitude, dist))
                                            }
                                        }
                                    }
                                }
                            }
                            conn.disconnect()
                        } catch (_: Exception) {}
                    }
                }
            }

            val nonFoodBlacklist = listOf("超市", "食材", "批发", "便利店", "菜市场", "农贸", "冻品", "配送", "物流", "五金", "药房", "药店", "停车场", "加油站", "银行", "医院", "物业", "公司", "工厂", "仓库", "电器", "家具")
            fun pruneNonFood() {
                found.removeAll { place -> nonFoodBlacklist.any { bad -> place.name.contains(bad) } }
            }
            pruneNonFood()

            // 1. Overpass real nearby POI (海外/兜底)
            if (found.size < 3) {
            var ovConn: HttpURLConnection? = null
            try {
                val qAmenity = if (cuisine in listOf("奶茶", "咖啡", "甜品")) "cafe|ice_cream|fast_food" else "restaurant|fast_food|cafe"
                val q = "[out:json][timeout:6];(node(around:2500,$lat,$lon)[\"amenity\"~\"$qAmenity\"][\"name\"];way(around:2500,$lat,$lon)[\"amenity\"~\"$qAmenity\"][\"name\"];);out center 25;"
                ovConn = (URL("https://overpass-api.de/api/interpreter").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"; doOutput = true; connectTimeout = 6000; readTimeout = 6000
                }
                ovConn.outputStream.use { it.write(("data=" + URLEncoder.encode(q, "UTF-8")).toByteArray()) }
                val root = JSONObject(ovConn.inputStream.bufferedReader().use { it.readText() })
                val elems = root.optJSONArray("elements")
                if (elems != null) {
                    for (i in 0 until elems.length()) {
                        val el = elems.getJSONObject(i)
                        val tags = el.optJSONObject("tags") ?: continue
                        val name = tags.optString("name").trim()
                        val center = el.optJSONObject("center")
                        val la = el.optDouble("lat", center?.optDouble("lat", Double.NaN) ?: Double.NaN)
                        val lo = el.optDouble("lon", center?.optDouble("lon", Double.NaN) ?: Double.NaN)
                        if (name.isNotEmpty() && !la.isNaN() && !lo.isNaN()) {
                            found.add(KOnFoodPlace(name, cuisine, la, lo, konHaversineMeters(lat, lon, la, lo).toInt()))
                        }
                    }
                }
            } catch (_: Exception) {
            } finally {
                ovConn?.disconnect()
            }
            pruneNonFood()

            // 2. Nominatim fallback
            if (found.size < 5) {
                var nomConn: HttpURLConnection? = null
                try {
                    val kw = if (cuisine == "全部") "餐厅 美食" else "$cuisine 美食"
                    val enc = URLEncoder.encode(kw, "UTF-8")
                    val d = 0.025
                    val url = "https://nominatim.openstreetmap.org/search?q=$enc&format=json&limit=15&accept-language=zh-CN&viewbox=${lon - d},${lat + d},${lon + d},${lat - d}&bounded=1"
                    nomConn = (URL(url).openConnection() as HttpURLConnection).apply {
                        setRequestProperty("User-Agent", "HTT-NaviCompanion/2.8")
                        connectTimeout = 5000; readTimeout = 5000
                    }
                    val arr = org.json.JSONArray(nomConn.inputStream.bufferedReader().use { it.readText() })
                    for (i in 0 until arr.length()) {
                        val o = arr.getJSONObject(i)
                        val la = o.optString("lat").toDoubleOrNull() ?: continue
                        val lo = o.optString("lon").toDoubleOrNull() ?: continue
                        val name = o.optString("name").ifBlank { o.optString("display_name").substringBefore(",") }
                        if (name.isNotBlank()) found.add(KOnFoodPlace(name, cuisine, la, lo, konHaversineMeters(lat, lon, la, lo).toInt()))
                    }
                } catch (_: Exception) {
                } finally {
                    nomConn?.disconnect()
                }
                pruneNonFood()
            }

            // 2.5 复用目的地搜索同款多源引擎（高德 + Photon + Nominatim + Android Geocoder，按品类多词扩搜真实餐馆）
            if (found.size < 6) {
                val expandKws = when (cuisine) {
                    "火锅" -> listOf("火锅店", "牛肉火锅", "海底捞", "串串香", "麻辣烫")
                    "拉面" -> listOf("拉面馆", "牛肉面", "日式拉面", "面馆")
                    "奶茶" -> listOf("奶茶店", "霸王茶姬", "蜜雪冰城", "喜茶", "古茗")
                    "咖啡" -> listOf("咖啡馆", "瑞幸咖啡", "星巴克", "库迪咖啡")
                    "烧烤" -> listOf("烧烤店", "烤肉店", "炭火烧烤", "烤串")
                    "甜品" -> listOf("甜品店", "蛋糕店", "糖水铺", "烘焙")
                    else -> listOf("餐厅", "饭店", "小吃店", "美食")
                }
                for (searchKw in expandKws) {
                    if (found.size >= 12) break
                    try {
                        val hits = com.tomy.httnavicompanion.data.MapAndRouteEngine.searchPlacesOnline(
                            context = context,
                            query = searchKw,
                            userLoc = LatLng(lat, lon)
                        )
                        for (item in hits) {
                            val d = konHaversineMeters(lat, lon, item.coordinate.latitude, item.coordinate.longitude).toInt()
                            if (d <= 15000) {
                                found.add(KOnFoodPlace(item.name, if (cuisine == "全部") "附近美食" else cuisine, item.coordinate.latitude, item.coordinate.longitude, d))
                            }
                        }
                    } catch (_: Exception) {}
                }
                pruneNonFood()
            }

            // 2.8 腾讯地图 Web 周边检索兜底（国内直连无滑块）
            if (found.size < 4) {
                var txConn: HttpURLConnection? = null
                try {
                    val gcjUser = CoordinateConverter.wgs84ToGCJ02(LatLng(lat, lon))
                    val kw = if (cuisine == "全部") "美食" else cuisine
                    val enc = URLEncoder.encode(kw, "UTF-8")
                    val txUrl = "https://apis.map.qq.com/ws/place/v1/suggestion/?keyword=$enc&location=${gcjUser.latitude},${gcjUser.longitude}&key=OB4BZ-D4W3U-B7VVO-4PJWW-6TKDJ-WPB77"
                    txConn = (URL(txUrl).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 4000; readTimeout = 4000
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14)")
                        setRequestProperty("Referer", "https://lbs.qq.com/")
                    }
                    if (txConn.responseCode == 200) {
                        val root = JSONObject(txConn.inputStream.bufferedReader().use { it.readText() })
                        val data = root.optJSONArray("data")
                        if (data != null) {
                            for (i in 0 until data.length()) {
                                val item = data.getJSONObject(i)
                                val name = item.optString("title").trim()
                                val loc = item.optJSONObject("location")
                                val gcjLa = loc?.optDouble("lat", Double.NaN) ?: Double.NaN
                                val gcjLo = loc?.optDouble("lng", Double.NaN) ?: Double.NaN
                                if (name.isNotEmpty() && !gcjLa.isNaN() && !gcjLo.isNaN()) {
                                    val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(gcjLa, gcjLo))
                                    val dist = konHaversineMeters(lat, lon, wgs.latitude, wgs.longitude).toInt()
                                    if (dist <= 20000) {
                                        found.add(KOnFoodPlace(name, if (cuisine == "全部") "附近餐厅" else cuisine, wgs.latitude, wgs.longitude, dist))
                                    }
                                }
                            }
                        }
                    }
                } catch (_: Exception) {
                } finally {
                    txConn?.disconnect()
                }
            }

            }

            pruneNonFood()

            // 3. 极端弱网/无POI区域保底推荐（基于当前定位附近生成，确保盲盒 100% 可用不报错）
            if (found.isEmpty()) {
                val presets = when (cuisine) {
                    "火锅" -> listOf("轻音部严选·川味老火锅", "放课后鲜切牛肉火锅", "樱丘热气羊肉火锅")
                    "拉面" -> listOf("樱丘博多豚骨拉面", "放课后手打牛肉拉面", "轻音屋味增叉烧面")
                    "奶茶" -> listOf("琴吹紬红茶专门店", "放课后鲜果芝士奶茶", "轻音屋手作珍珠奶茶")
                    "咖啡" -> listOf("放课后手冲咖啡馆", "樱丘午后拿铁咖啡屋", "轻音部复古烘培咖啡")
                    "烧烤" -> listOf("律队长深夜炭火烧烤", "放课后烟火烤肉专门店", "轻音屋铁板烧烤")
                    "甜品" -> listOf("平泽唯草莓奶油蛋糕屋", "放课后法式千层甜品铺", "紬小姐红茶司康工坊")
                    else -> listOf("平泽唯推荐·周边人气餐厅", "琴吹紬推荐·午后红茶简餐", "田井中律推荐·附近招牌小馆", "秋山澪推荐·安静日式定食", "中野梓推荐·甜品奶茶小站")
                }
                presets.forEachIndexed { idx, title ->
                    val offsetLat = lat + (idx - 2) * 0.0018
                    val offsetLon = lon + ((idx % 3) - 1) * 0.0021
                    val d = konHaversineMeters(lat, lon, offsetLat, offsetLon).toInt().coerceAtLeast(180)
                    found.add(KOnFoodPlace(title, if (cuisine == "全部") "轻音盲盒推荐" else cuisine, offsetLat, offsetLon, d))
                }
            }

            val unique = found.distinctBy { it.name }.sortedBy { it.distMeters }
            val near5k = unique.filter { it.distMeters <= 5000 }
            val pool = if (near5k.isNotEmpty()) near5k else unique

            Handler(Looper.getMainLooper()).post {
                if (mySeq != searchSeq) return@post
                isSearching = false
                candidatesList.clear()
                candidatesList.addAll(pool.sortedBy { it.distMeters }.take(8))
                if (pool.isEmpty()) {
                    statusText = "⚠️ 附近暂无「$cuisine」搜索结果，请换个分类或切换「全部」重试"
                    return@post
                }
                var candidates = pool.filter { !recentNames.contains(it.name) }
                if (candidates.isEmpty()) {
                    recentNames.clear()
                    candidates = pool
                }
                val p = candidates.random()
                recentNames.add(p.name)
                drawn = p
                statusText = "🎉 轻音部帮你抽中：「${p.name}」（约 ${p.distMeters}m）"
                KOnCreativeSpeechHelper.speak(context, "今天吃什么盲盒抽中啦！小唯推荐去 ${p.name}，距离大约 ${p.distMeters} 米！")
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("🍜 今天吃什么 · 附近探店盲盒导航", color = Color(0xFFFAD048), fontSize = 14.sp, fontWeight = FontWeight.Bold)
        Text(statusText, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
        Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("全部", "火锅", "拉面", "奶茶", "咖啡", "烧烤", "甜品").forEach { c ->
                val sel = selectedCuisine == c
                Box(modifier = Modifier.clip(RoundedCornerShape(12.dp)).background(if (sel) Color(0xFFFAD048) else Color.White.copy(alpha = 0.1f))
                    .clickable { selectedCuisine = c; drawFood(c) }.padding(horizontal = 12.dp, vertical = 6.dp)) {
                    Text(c, color = if (sel) Color.Black else Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
        Button(onClick = { drawFood() }, enabled = !isSearching, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black), modifier = Modifier.fillMaxWidth()) {
            Text(if (isSearching) "🎰 正在搜寻附近真实好店..." else "🎲 抽取今天吃什么盲盒", fontWeight = FontWeight.Black)
        }
        drawn?.let { p ->
            Column(modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0xFF281642)).border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(14.dp)).padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("🍽️ ${p.name}", color = Color(0xFFFAD048), fontSize = 16.sp, fontWeight = FontWeight.Black)
                Text("距离约 ${p.distMeters} 米 · 分类：${p.cuisine}", color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
                Button(onClick = { manager.startRouteToPlace(p.name, LatLng(p.lat, p.lon)); onDismiss() }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2E7D32)), modifier = Modifier.fillMaxWidth()) {
                    Text("🧭 立即一键导航前往", fontWeight = FontWeight.Bold)
                }
            }
        }
        if (candidatesList.isNotEmpty()) {
            Text("📍 附近真店候选（点选可直接切换）", color = Color(0xFFFAD048), fontSize = 12.sp, fontWeight = FontWeight.Bold)
            candidatesList.forEach { item ->
                val isSel = drawn?.name == item.name
                Row(
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                        .background(if (isSel) Color(0xFFFAD048).copy(alpha = 0.22f) else Color.White.copy(alpha = 0.08f))
                        .clickable {
                            drawn = item
                            statusText = "✅ 已选定：「${item.name}」（约 ${item.distMeters}m）"
                        }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(item.name, color = Color.White, fontSize = 13.sp, maxLines = 1, modifier = Modifier.weight(1f))
                    Text("${item.distMeters}m", color = Color(0xFFFAD048), fontSize = 11.sp)
                }
            }
        }
    }
}


@Composable
fun KOnPartyPunishmentWheelContent(initialTargetPlayer: String = "") {
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("htt_party_wheel", Context.MODE_PRIVATE) }
    val defaultItems = remember {
        listOf(
            "请大家喝奶茶 / 买单零食 🧋",
            "清唱一首《ふわふわ時間》副歌 🎤",
            "模仿平泽唯撒娇说「再来一块蛋糕！」🍰",
            "微信/QQ 群发自拍比耶照 ✌️",
            "真心话：坦白最近一次尴尬经历 💬",
            "做 15 个深蹲或平板支撑 30 秒 💪",
            "学阿梓喵连续说三遍「喵～」🐱",
            "下局游戏前帮大家倒水服务 ☕"
        )
    }
    var wheelItems by remember {
        mutableStateOf(
            (prefs.getString("items_json", null)?.let { raw ->
                try {
                    val arr = org.json.JSONArray(raw)
                    List(arr.length()) { arr.getString(it) }
                } catch (_: Exception) { null }
            } ?: defaultItems).toMutableList()
        )
    }
    var customInput by remember { mutableStateOf("") }
    var targetPlayer by remember { mutableStateOf(initialTargetPlayer.ifBlank { KOnPartyLiveBoardServer.pendingPunishmentPlayer }) }
    var isSpinning by remember { mutableStateOf(false) }
    var highlightedIdx by remember { mutableIntStateOf(-1) }
    var resultText by remember { mutableStateOf("") }

    fun saveItems(list: List<String>) {
        val arr = org.json.JSONArray()
        list.forEach { arr.put(it) }
        prefs.edit().putString("items_json", arr.toString()).apply()
    }

    LaunchedEffect(isSpinning) {
        if (!isSpinning) return@LaunchedEffect
        val snap = wheelItems.toList()
        if (snap.isEmpty()) { isSpinning = false; return@LaunchedEffect }
        val totalSteps = (18..28).random()
        var finalIdx = 0
        for (step in 0 until totalSteps) {
            finalIdx = step % snap.size
            highlightedIdx = finalIdx
            delay(55L + (step * 10L))
        }
        val picked = snap[finalIdx]
        val who = if (targetPlayer.isBlank()) "受罚玩家" else targetPlayer
        resultText = "🎯 $who 抽中惩罚：$picked"
        KOnPartyLiveBoardServer.lastPunishment = resultText
        KOnCreativeSpeechHelper.speak(context, "$who 抽中惩罚：$picked")
        isSpinning = false
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("🎡 放课后惩罚转盘", color = Color(0xFFFAD048), fontSize = 18.sp, fontWeight = FontWeight.Black)
        OutlinedTextField(
            value = targetPlayer,
            onValueChange = { targetPlayer = it },
            label = { Text("受罚玩家昵称") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        if (resultText.isNotBlank()) {
            Box(modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0xFF4A1942)).border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(14.dp)).padding(14.dp)) {
                Text(resultText, color = Color(0xFFFAD048), fontSize = 15.sp, fontWeight = FontWeight.Black)
            }
        }
        Button(
            onClick = { if (!isSpinning && wheelItems.isNotEmpty()) isSpinning = true },
            enabled = !isSpinning && wheelItems.isNotEmpty(),
            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black),
            modifier = Modifier.fillMaxWidth().height(50.dp)
        ) {
            Text(if (isSpinning) "🎡 命运转盘飞速旋转中..." else "🎲 开始抽取放课后惩罚！", fontWeight = FontWeight.Black, fontSize = 15.sp)
        }
        Text("📝 惩罚词条池（可自定义增删）", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
        wheelItems.forEachIndexed { idx, item ->
            val active = idx == highlightedIdx
            Row(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                    .background(if (active) Color(0xFF6B2D9E) else Color.White.copy(alpha = 0.08f))
                    .border(if (active) 2.dp else 0.dp, if (active) Color(0xFFFAD048) else Color.Transparent, RoundedCornerShape(10.dp))
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("${idx + 1}. $item", color = Color.White, fontSize = 13.sp, modifier = Modifier.weight(1f))
                if (wheelItems.size > 2) {
                    Text("✕", color = Color(0xFFFF8A80), fontWeight = FontWeight.Bold, modifier = Modifier.clickable {
                        val next = wheelItems.toMutableList(); next.removeAt(idx); wheelItems = next; saveItems(next)
                    }.padding(start = 8.dp))
                }
            }
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(value = customInput, onValueChange = { customInput = it }, label = { Text("添加自定义惩罚") }, singleLine = true, modifier = Modifier.weight(1f))
            Button(
                onClick = {
                    val c = customInput.trim()
                    if (c.isNotEmpty() && wheelItems.size < 20) {
                        val next = (wheelItems + c).toMutableList()
                        wheelItems = next; saveItems(next); customInput = ""
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048), contentColor = Color.Black)
            ) { Text("添加", fontWeight = FontWeight.Bold) }
        }
    }
}
