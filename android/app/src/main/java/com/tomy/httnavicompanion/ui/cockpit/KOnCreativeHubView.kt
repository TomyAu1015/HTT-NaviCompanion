package com.tomy.httnavicompanion.ui.cockpit

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.MediaStore
import android.speech.tts.TextToSpeech
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import com.tomy.httnavicompanion.audio.AudioPlayerManager
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.audio.LocalLLMManager
import com.tomy.httnavicompanion.data.LatLng
import kotlinx.coroutines.delay
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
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
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlin.concurrent.thread
import kotlin.math.*

// ============================================================================
// 14. 客厅大屏计分板 局域网 HTTP 投屏服务 (LAN Live Scoreboard Server)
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
                        if (ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172.")) {
                            return ip
                        }
                    }
                }
            }
            "127.0.0.1"
        } catch (_: Exception) {
            "127.0.0.1"
        }
    }

    fun start(): String {
        if (isRunning) return "http://${getLocalLanIp()}:$boundPort"
        var sock: ServerSocket? = null
        for (p in 8765..8775) {
            try {
                sock = ServerSocket(p)
                boundPort = p
                break
            } catch (_: Exception) {
            }
        }
        if (sock == null) return ""
        serverSocket = sock
        isRunning = true
        thread(name = "KOnPartyLiveBoard") {
            while (isRunning) {
                try {
                    val client = sock.accept()
                    thread(name = "KOnLiveBoardClient") {
                        try {
                            client.soTimeout = 3000
                            val reader = client.getInputStream().bufferedReader()
                            val firstLine = reader.readLine() ?: ""
                            val html = buildBoardHtml()
                            val bodyBytes = html.toByteArray(Charsets.UTF_8)
                            val resp = if (firstLine.contains("/api/state")) {
                                val j = JSONObject().apply {
                                    put("game", currentGameTitle)
                                    put("round", currentRoundInfo)
                                    put("banner", currentBanner)
                                    put("alive", JSONArray(alivePlayers))
                                    put("eliminated", JSONArray(eliminatedLog))
                                    put("punishment", lastPunishment)
                                }.toString().toByteArray(Charsets.UTF_8)
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${j.size}\r\nConnection: close\r\n\r\n".toByteArray() + j
                            } else {
                                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bodyBytes.size}\r\nConnection: close\r\n\r\n".toByteArray() + bodyBytes
                            }
                            client.getOutputStream().write(resp)
                            client.getOutputStream().flush()
                        } catch (_: Exception) {
                        } finally {
                            try { client.close() } catch (_: Exception) {}
                        }
                    }
                } catch (_: Exception) {
                    if (!isRunning) break
                }
            }
        }
        return "http://${getLocalLanIp()}:$boundPort"
    }

    fun stop() {
        isRunning = false
        try { serverSocket?.close() } catch (_: Exception) {}
        serverSocket = null
    }

    private fun esc(s: String): String = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    private fun buildBoardHtml(): String {
        val aliveHtml = if (alivePlayers.isEmpty()) "<span class='tag'>暂无玩家</span>"
        else alivePlayers.joinToString("") { "<span class='tag alive'>${esc(it)}</span>" }
        val elimHtml = if (eliminatedLog.isEmpty()) "<li style='opacity:.6'>暂无淘汰记录</li>"
        else eliminatedLog.joinToString("") { "<li>${esc(it)}</li>" }
        return """<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="2"><title>放课后派对 · 客厅大屏计分板</title><style>body{margin:0;background:#140b24;color:#fff;font-family:-apple-system,BlinkMacSystemFont,sans-serif;padding:24px}.card{background:#23133d;border:2px solid #fad048;border-radius:18px;padding:20px;margin-bottom:18px}h1{color:#fad048;margin:0 0 8px;font-size:28px}.sub{font-size:18px;opacity:.9}.tag{display:inline-block;padding:8px 16px;margin:6px;border-radius:20px;background:#3e2469;font-weight:bold;font-size:18px}.alive{border:1px solid #81c784;color:#c8e6c9}ul{padding-left:20px;font-size:18px;line-height:1.7}.punish{color:#ff8a80;font-size:20px;font-weight:bold}</style></head><body><div class="card"><h1>🎉 ${esc(currentGameTitle)}</h1><div class="sub">${esc(currentRoundInfo)} · ${esc(currentBanner)}</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">👥 当前存活玩家</h2><div>$aliveHtml</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">📋 淘汰与战况记录</h2><ul>$elimHtml</ul></div><div class="card"><h2 style="color:#fad048;margin-top:0">🎡 最新惩罚转盘</h2><div class="punish">${esc(lastPunishment)}</div></div></body></html>"""
    }
}

// ============================================================================
// 7. 放课后惩罚转盘 & 跨游戏积分板 (Party Punishment Wheel)
// ============================================================================
@Composable
fun KOnPartyPunishmentWheelContent() {
    val ctx = LocalContext.current
    val prefs = remember { ctx.getSharedPreferences("htt_party_wheel_v1", Context.MODE_PRIVATE) }
    val defaultItems = remember {
        listOf(
            "模仿平泽唯喊一句「我是笨蛋唯！」",
            "发一个 5 元群红包 / 扣 20 QQ 群金币",
            "清唱 10 秒轻音歌曲《Don't say lazy》",
            "给右手边玩家倒一杯茶或饮料",
            "真心话：说出最近一次社死经历",
            "摆一个轻音部经典 Pose 合影",
            "下一轮全程用粤语/方言发言",
            "安全过关！免除本次惩罚 🎉"
        )
    }
    var wheelItems by remember {
        val saved = prefs.getString("items", null)
        mutableStateOf(
            if (saved.isNullOrBlank()) defaultItems
            else saved.split("||").map { it.trim() }.filter { it.isNotEmpty() }.ifEmpty { defaultItems }
        )
    }
    var customInput by remember { mutableStateOf("") }
    var targetPlayer by remember { mutableStateOf(KOnPartyLiveBoardServer.pendingPunishmentPlayer.ifBlank { "本局输家" }) }
    var isSpinning by remember { mutableStateOf(false) }
    var highlightedIdx by remember { mutableIntStateOf(0) }
    var resultText by remember { mutableStateOf(KOnPartyLiveBoardServer.lastPunishment) }
    var qqCoinDeductStatus by remember { mutableStateOf("") }

    LaunchedEffect(isSpinning) {
        if (isSpinning && wheelItems.isNotEmpty()) {
            val steps = 18 + (0..wheelItems.size).random()
            for (i in 0 until steps) {
                highlightedIdx = (highlightedIdx + 1) % wheelItems.size
                delay(60L + i * 12L)
            }
            val chosen = wheelItems[highlightedIdx]
            resultText = "🎯 $targetPlayer 抽中：$chosen"
            KOnPartyLiveBoardServer.lastPunishment = resultText
            isSpinning = false
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(Color(0xFF2B1445))
                .border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(16.dp))
                .padding(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text("🎡 放课后派对惩罚转盘", color = Color(0xFFFAD048), fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
            Text(resultText, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            OutlinedTextField(
                value = targetPlayer,
                onValueChange = { if (it.length <= 16) targetPlayer = it },
                label = { Text("受罚玩家昵称", fontSize = 11.sp, color = Color.LightGray) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedTextColor = Color.White,
                    unfocusedTextColor = Color.White,
                    focusedBorderColor = Color(0xFFFAD048),
                    unfocusedBorderColor = Color.White.copy(alpha = 0.3f)
                )
            )
            Button(
                onClick = { if (!isSpinning && wheelItems.isNotEmpty()) isSpinning = true },
                enabled = !isSpinning,
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
            ) {
                Text(if (isSpinning) "🎰 转盘高速旋转中..." else "🎲 启动惩罚转盘", color = Color.Black, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp)
            }
            if (qqCoinDeductStatus.isNotEmpty()) {
                Text(qqCoinDeductStatus, color = Color(0xFF81C784), fontSize = 12.sp)
            }
            TextButton(onClick = {
                qqCoinDeductStatus = "🪙 已记录「$targetPlayer」惩罚扣除 20 QQ 群金币（请至群内兑现红包）"
                KOnPartyLiveBoardServer.lastPunishment = "$targetPlayer：已记录扣 20 QQ 群金币发红包"
            }) {
                Text("🪙 一键登记扣 20 QQ 群金币", color = Color(0xFFFAD048), fontSize = 12.sp)
            }
        }

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(Color.White.copy(alpha = 0.08f))
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text("📝 惩罚词条池（可自定义增删）", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
            wheelItems.forEachIndexed { idx, item ->
                val active = idx == highlightedIdx
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(if (active) Color(0xFF512DA8) else Color.White.copy(alpha = 0.06f))
                        .border(if (active) 1.5.dp else 0.5.dp, if (active) Color(0xFFFAD048) else Color.Transparent, RoundedCornerShape(10.dp))
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("${idx + 1}. $item", color = Color.White, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    if (wheelItems.size > 2) {
                        Text(
                            "✕",
                            color = Color(0xFFFF8A80),
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.clickable {
                                val next = wheelItems.filterIndexed { i, _ -> i != idx }
                                wheelItems = next
                                prefs.edit().putString("items", next.joinToString("||")).apply()
                            }.padding(start = 8.dp)
                        )
                    }
                }
            }
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = customInput,
                    onValueChange = { if (it.length <= 40) customInput = it },
                    placeholder = { Text("添加自定义惩罚词条", fontSize = 12.sp, color = Color.Gray) },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = Color.White,
                        unfocusedTextColor = Color.White,
                        focusedBorderColor = Color(0xFFFAD048),
                        unfocusedBorderColor = Color.White.copy(alpha = 0.3f)
                    )
                )
                Button(
                    onClick = {
                        val c = customInput.trim()
                        if (c.isNotEmpty() && wheelItems.size < 20) {
                            val next = wheelItems + c
                            wheelItems = next
                            prefs.edit().putString("items", next.joinToString("||")).apply()
                            customInput = ""
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
                ) {
                    Text("添加", color = Color.Black, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

// ============================================================================
// Helper: Haversine Distance (meters)
// ============================================================================
private fun haversineMeters(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
    val r = 6371000.0
    val dLat = Math.toRadians(lat2 - lat1)
    val dLon = Math.toRadians(lon2 - lon1)
    val a = sin(dLat / 2).pow(2) + cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLon / 2).pow(2)
    return 2 * r * asin(sqrt(a.coerceIn(0.0, 1.0)))
}

// ============================================================================
// Main Creative Hub Dialog (整合其余 12 项原创旅伴/语音/车载/互动功能)
// ============================================================================
private data class PilgrimageSpot(
    val id: String,
    val name: String,
    val lat: Double,
    val lon: Double,
    val character: String,
    val voiceLine: String
)

private data class ConvoyMember(
    val id: String,
    val name: String,
    val character: String,
    val lat: Double,
    val lon: Double,
    val speedKmh: Int,
    val lastMsg: String,
    val updatedAt: Long
)

private data class FoodPlace(
    val name: String,
    val cuisine: String,
    val lat: Double,
    val lon: Double,
    val distMeters: Int
)

@Composable
fun KOnCreativeHubDialog(
    manager: AudioPlayerManager,
    llmManager: LocalLLMManager? = null,
    onDismiss: () -> Unit
) {
    val ctx = LocalContext.current
    val effectiveLlm = llmManager ?: remember { (ctx.applicationContext as HTTNaviApp).localLLMManager }
    val userCoord by manager.userCoordinate.collectAsState()
    val speedKmh by manager.currentSpeedKmh.collectAsState()
    val tripKm by manager.tripDistanceKm.collectAsState()
    val selectedChar by manager.selectedCharacter.collectAsState()

    val tabs = remember {
        listOf(
            "⛩️ 巡礼雷达",
            "🚗 车队同行",
            "🍵 堵车剧场",
            "🎙️ 好友语音",
            "🏎️ 痛车仪表",
            "🎸 排练室",
            "📒 出行手账",
            "⏰ 防坐过站",
            "🌤️ 天气换装",
            "🍜 吃啥盲盒",
            "🍰 摸头喂食",
            "🗣️ 方言整活"
        )
    }
    var selectedTab by remember { mutableIntStateOf(0) }

    // Shared TTS helper for all creative modules
    var ttsReady by remember { mutableStateOf(false) }
    val tts = remember {
        var engine: TextToSpeech? = null
        engine = TextToSpeech(ctx) { st ->
            if (st == TextToSpeech.SUCCESS) {
                engine?.language = Locale.CHINA
                ttsReady = true
            }
        }
        engine
    }
    fun speak(msg: String) {
        if (!ttsReady) return
        try { tts?.speak(msg, TextToSpeech.QUEUE_FLUSH, null, UUID.randomUUID().toString()) } catch (_: Exception) {}
    }
    DisposableEffect(Unit) {
        onDispose {
            try { tts?.stop(); tts?.shutdown() } catch (_: Exception) {}
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(0.96f).fillMaxHeight(0.90f),
            shape = RoundedCornerShape(18.dp),
            color = Color(0xFF150D26)
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                // Header
                Row(
                    modifier = Modifier.fillMaxWidth().background(Color(0xFF281642)).padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("✨ 放课后创意工坊", color = Color(0xFFFAD048), fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
                    TextButton(onClick = onDismiss) {
                        Text("关闭", color = Color.White, fontWeight = FontWeight.Bold)
                    }
                }

                // Horizontal scrollable module selector
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF1E1133))
                        .horizontalScroll(rememberScrollState())
                        .padding(horizontal = 10.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    tabs.forEachIndexed { idx, label ->
                        val active = selectedTab == idx
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = if (active) Color(0xFFFAD048) else Color.White.copy(alpha = 0.1f),
                            modifier = Modifier.clickable { selectedTab = idx }
                        ) {
                            Text(
                                label,
                                color = if (active) Color.Black else Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                            )
                        }
                    }
                }

                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    when (selectedTab) {
                        0 -> PilgrimageRadarTab(ctx, userCoord, manager, ::speak, onDismiss)
                        1 -> ConvoyNavigationTab(userCoord, speedKmh, selectedChar.name, ::speak)
                        2 -> TrafficJamTheaterTab(speedKmh, effectiveLlm, ::speak)
                        3 -> FriendVoiceWorkshopTab(ctx, ::speak)
                        4 -> ItashaDashboardTab(speedKmh, selectedChar.name, ::speak)
                        5 -> RehearsalStudioTab()
                        6 -> TravelJournalTab(ctx, tripKm, selectedChar.name)
                        7 -> GeofenceNapAlarmTab(ctx, userCoord, ::speak)
                        8 -> WeatherOutfitTab(userCoord, ::speak)
                        9 -> FoodBlindBoxTab(userCoord, manager, ::speak, onDismiss)
                        10 -> PetPatAndFeedTab(ctx, ::speak)
                        11 -> DialectStylePackTab(ctx, effectiveLlm, ::speak)
                    }
                }
            }
        }
    }
}

// --- Feature #1: 轻音圣地巡礼雷达 ---
@Composable
private fun PilgrimageRadarTab(
    ctx: Context,
    userCoord: LatLng,
    manager: AudioPlayerManager,
    speak: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val prefs = remember { ctx.getSharedPreferences("htt_pilgrimage_v1", Context.MODE_PRIVATE) }
    val builtIn = remember {
        listOf(
            PilgrimageSpot("toyosato", "丰乡小学旧校舍（樱丘高中原型）", 35.2028, 136.2297, "平泽唯", "哇！终于来到樱丘高中部室啦，快喝一口小紬泡的红茶吧！"),
            PilgrimageSpot("demachiyanagi", "京都 · 出町柳站 / 鸭川跳乌龟", 35.0297, 135.7725, "秋山澪", "这里就是鸭川三角洲哦，小心别滑进水里啦！"),
            PilgrimageSpot("shugakuin", "京都 · 修学院站（放学常走路线）", 35.0493, 135.7908, "中野梓", "前辈，修学院站附近可是我们每天放学必经之路呢！"),
            PilgrimageSpot("nanzenji", "京都 · 南禅寺水路阁（OP取景地）", 35.0113, 135.7937, "琴吹紬", "红砖水路阁拍照太有氛围了，大家一起比个剪刀手吧～"),
            PilgrimageSpot("shirakawa", "京都 · 白川南通（片尾散步地）", 35.0055, 135.7753, "田井中律", "白川夜景超棒的！打卡盖章留念！")
        )
    }
    var customSpots by remember {
        val raw = prefs.getString("custom_spots", "[]") ?: "[]"
        val list = mutableListOf<PilgrimageSpot>()
        try {
            val arr = JSONArray(raw)
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                list.add(PilgrimageSpot(o.getString("id"), o.getString("name"), o.getDouble("lat"), o.getDouble("lon"), o.optString("char", "轻音部"), o.optString("line", "成功抵达自建二次元地标！")))
            }
        } catch (_: Exception) {}
        mutableStateOf(list.toList())
    }
    var stampedIds by remember { mutableStateOf(prefs.getStringSet("stamped_ids", emptySet()) ?: emptySet()) }
    var newSpotName by remember { mutableStateOf("") }
    var statusBanner by remember { mutableStateOf("实时监测附近 500m 内轻音圣地与自建地标") }

    val allSpots = builtIn + customSpots

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("⛩️ 轻音圣地巡礼雷达 · 已点亮 ${stampedIds.size}/${allSpots.size} 枚电子印章", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
        Text(statusBanner, color = Color.White.copy(alpha = 0.8f), fontSize = 12.sp)

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = newSpotName,
                onValueChange = { if (it.length <= 24) newSpotName = it },
                placeholder = { Text("将当前位置存为二次元地标", fontSize = 12.sp, color = Color.Gray) },
                singleLine = true,
                modifier = Modifier.weight(1f),
                colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f))
            )
            Button(
                onClick = {
                    val n = newSpotName.trim()
                    if (n.isNotEmpty()) {
                        val sp = PilgrimageSpot(UUID.randomUUID().toString(), n, userCoord.latitude, userCoord.longitude, "平泽唯", "已抵达你的专属地标「$n」，巡礼打卡成功！")
                        val next = customSpots + sp
                        customSpots = next
                        val arr = JSONArray()
                        next.forEach {
                            arr.put(JSONObject().apply {
                                put("id", it.id); put("name", it.name); put("lat", it.lat); put("lon", it.lon); put("char", it.character); put("line", it.voiceLine)
                            })
                        }
                        prefs.edit().putString("custom_spots", arr.toString()).apply()
                        newSpotName = ""
                        statusBanner = "✅ 已收录当前位置为新巡礼地标：$n"
                    }
                },
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
            ) {
                Text("添加", color = Color.Black, fontWeight = FontWeight.Bold)
            }
        }

        for (spot in allSpots) {
            val distM = haversineMeters(userCoord.latitude, userCoord.longitude, spot.lat, spot.lon)
            val distText = if (distM < 1000) "${distM.toInt()}m" else String.format(Locale.US, "%.1fkm", distM / 1000.0)
            val isStamped = stampedIds.contains(spot.id)
            Column(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color.White.copy(alpha = 0.08f)).padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("${if (isStamped) "💮 " else "📍 "}${spot.name}", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp, modifier = Modifier.weight(1f))
                    Text(distText, color = Color(0xFFFAD048), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                }
                Text("限定剧情语音（${spot.character}）：${spot.voiceLine}", color = Color.White.copy(alpha = 0.72f), fontSize = 11.sp)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            val next = stampedIds + spot.id
                            stampedIds = next
                            prefs.edit().putStringSet("stamped_ids", next).apply()
                            statusBanner = "💮 已盖章点亮「${spot.name}」电子印章！"
                            speak(spot.voiceLine)
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = if (isStamped) Color(0xFF2E7D32) else Color(0xFF512DA8)),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                    ) {
                        Text(if (isStamped) "💮 重温打卡语音" else "📸 打卡领印章", color = Color.White, fontSize = 11.sp)
                    }
                    Button(
                        onClick = {
                            manager.startRouteToPlace(spot.name, LatLng(spot.lat, spot.lon))
                            onDismiss()
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048)),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                    ) {
                        Text("🧭 一键导航", color = Color.Black, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

// --- Feature #2: 「放课后车队」实时同行导航 ---
@Composable
private fun ConvoyNavigationTab(
    userCoord: LatLng,
    speedKmh: Int,
    characterName: String,
    speak: (String) -> Unit
) {
    var roomCode by remember { mutableStateOf("HTT01") }
    var myNick by remember { mutableStateOf("轻音车主") }
    var shoutInput by remember { mutableStateOf("") }
    var isConnected by remember { mutableStateOf(false) }
    var statusText by remember { mutableStateOf("输入车队房号即可与好友实时共享位置与喊话") }
    var members by remember { mutableStateOf<Map<String, ConvoyMember>>(emptyMap()) }
    val myId = remember { UUID.randomUUID().toString().take(8) }
    var wsRef by remember { mutableStateOf<WebSocket?>(null) }
    val client = remember { OkHttpClient() }

    fun sendPayload(type: String, msg: String = "") {
        val ws = wsRef ?: return
        val obj = JSONObject().apply {
            put("type", type)
            put("room", "convoy_${roomCode.trim()}")
            put("sender", myId)
            put("name", myNick)
            put("char", characterName)
            put("lat", userCoord.latitude)
            put("lon", userCoord.longitude)
            put("speed", speedKmh)
            put("msg", msg)
        }
        ws.send(obj.toString())
    }

    LaunchedEffect(isConnected, userCoord, speedKmh) {
        if (isConnected) {
            sendPayload("convoy_pos")
            delay(4000)
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            try { wsRef?.close(1000, "leave") } catch (_: Exception) {}
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("🚗 放课后车队 · 实时同行导航", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
        Text(statusText, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = roomCode,
                onValueChange = { if (it.length <= 12) roomCode = it },
                label = { Text("车队房号", fontSize = 11.sp, color = Color.LightGray) },
                singleLine = true,
                modifier = Modifier.weight(1f),
                colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f))
            )
            OutlinedTextField(
                value = myNick,
                onValueChange = { if (it.length <= 12) myNick = it },
                label = { Text("我的昵称", fontSize = 11.sp, color = Color.LightGray) },
                singleLine = true,
                modifier = Modifier.weight(1f),
                colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f))
            )
        }

        Button(
            onClick = {
                if (isConnected) {
                    wsRef?.close(1000, "user_leave")
                    wsRef = null
                    isConnected = false
                    statusText = "已退出车队频道"
                } else {
                    statusText = "正在连接 wss://azusa.online/ddz ..."
                    val req = Request.Builder().url("wss://azusa.online/ddz").build()
                    wsRef = client.newWebSocket(req, object : WebSocketListener() {
                        override fun onOpen(webSocket: WebSocket, response: Response) {
                            Handler(Looper.getMainLooper()).post {
                                isConnected = true
                                statusText = "✅ 已加入车队「$roomCode」· 实时位置同步中"
                                val joinObj = JSONObject().apply {
                                    put("type", "join")
                                    put("room", "convoy_${roomCode.trim()}")
                                    put("roomCode", "convoy_${roomCode.trim()}")
                                }
                                webSocket.send(joinObj.toString())
                                sendPayload("convoy_pos")
                            }
                        }
                        override fun onMessage(webSocket: WebSocket, text: String) {
                            try {
                                val o = JSONObject(text)
                                val t = o.optString("type")
                                if (t == "convoy_pos" || t == "convoy_shout") {
                                    val sid = o.optString("sender")
                                    if (sid.isNotEmpty() && sid != myId) {
                                        val m = ConvoyMember(
                                            id = sid,
                                            name = o.optString("name", "队友"),
                                            character = o.optString("char", "YUI"),
                                            lat = o.optDouble("lat", userCoord.latitude),
                                            lon = o.optDouble("lon", userCoord.longitude),
                                            speedKmh = o.optInt("speed", 0),
                                            lastMsg = o.optString("msg", ""),
                                            updatedAt = System.currentTimeMillis()
                                        )
                                        Handler(Looper.getMainLooper()).post {
                                            members = members + (sid to m)
                                            if (t == "convoy_shout" && m.lastMsg.isNotBlank()) {
                                                statusText = "📣 ${m.name} 喊话：${m.lastMsg}"
                                                speak("车队队友 ${m.name} 说：${m.lastMsg}")
                                            }
                                        }
                                    }
                                }
                            } catch (_: Exception) {}
                        }
                        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                            Handler(Looper.getMainLooper()).post {
                                isConnected = false
                                statusText = "⚠️ 车队连接中断：${t.message ?: "请检查网络"}"
                            }
                        }
                    })
                }
            },
            modifier = Modifier.fillMaxWidth().height(46.dp),
            colors = ButtonDefaults.buttonColors(containerColor = if (isConnected) Color(0xFFC62828) else Color(0xFFFAD048))
        ) {
            Text(if (isConnected) "🚪 退出车队" else "📡 加入/创建车队频道", color = if (isConnected) Color.White else Color.Black, fontWeight = FontWeight.ExtraBold)
        }

        if (isConnected) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = shoutInput,
                    onValueChange = { if (it.length <= 40) shoutInput = it },
                    placeholder = { Text("输入车队语音喊话（如：前方服务区休息）", fontSize = 12.sp, color = Color.Gray) },
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                    colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f))
                )
                Button(
                    onClick = {
                        val m = shoutInput.trim()
                        if (m.isNotEmpty()) {
                            sendPayload("convoy_shout", m)
                            statusText = "📣 已发送喊话：$m"
                            shoutInput = ""
                        }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4A2B7A))
                ) {
                    Text("喊话", color = Color.White, fontWeight = FontWeight.Bold)
                }
            }
        }

        Text("👥 在线车队成员（${members.size + 1} 人）", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Row(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.08f)).padding(10.dp),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text("🎸 $myNick（我 · $characterName）", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            Text("$speedKmh km/h", color = Color(0xFF81C784), fontSize = 12.sp)
        }
        members.values.forEach { m ->
            val d = haversineMeters(userCoord.latitude, userCoord.longitude, m.lat, m.lon)
            val dStr = if (d < 1000) "${d.toInt()}m" else String.format(Locale.US, "%.1fkm", d / 1000.0)
            Column(modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color.White.copy(alpha = 0.08f)).padding(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("🚗 ${m.name} (${m.character})", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    Text("距你 $dStr · ${m.speedKmh} km/h", color = Color(0xFFFAD048), fontSize = 12.sp)
                }
                if (m.lastMsg.isNotBlank()) {
                    Text("💬 ${m.lastMsg}", color = Color.White.copy(alpha = 0.8f), fontSize = 11.sp)
                }
            }
        }
    }
}

// --- Feature #3: 堵车专属「轻音茶会小剧场」 ---
@Composable
private fun TrafficJamTheaterTab(speedKmh: Int, llmManager: LocalLLMManager, speak: (String) -> Unit) {
    var autoTrigger by remember { mutableStateOf(true) }
    var lowSpeedSeconds by remember { mutableIntStateOf(0) }
    var isPlayingSkit by remember { mutableStateOf(false) }
    var skitLines by remember { mutableStateOf<List<String>>(emptyList()) }

    val builtInSkits = remember {
        listOf(
            listOf(
                "平泽唯：呜哇，前面的车怎么一动不动呀，好像一只大蜗牛～",
                "琴吹紬：没关系哦，趁着堵车正好来一杯大吉岭红茶配草莓蛋糕吧！",
                "田井中律：喂喂！开着车呢，喝茶等到了目的地再说啦！",
                "秋山澪：大家深呼吸放松一下，安全第一，慢慢开就好。",
                "中野梓：前辈们别吵啦，前面绿灯好像亮了，准备起步吧！"
            ),
            listOf(
                "田井中律：堵车太无聊了，我们来玩词语接龙吧！吉他！",
                "平泽唯：塔……蛋糕塔！嘿嘿，说到蛋糕我就饿了。",
                "中野梓：唯前辈，接龙不是这样接的啦……",
                "琴吹紬：呵呵，等会到地方我们真的去吃甜点好不好？",
                "秋山澪：好啦好啦，大家保持好心情，路况很快就会通畅的！"
            )
        )
    }

    fun triggerSkit() {
        isPlayingSkit = true
        if (llmManager.hasSavedCloudKey()) {
            val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
            val sys = "你是轻音少女五人组（平泽唯、秋山澪、田井中律、琴吹紬、中野梓）。现在用户正在堵车，请生成一段5句轻松治愈的日常茶会短剧，每人1句，格式为「角色名：台词」，换行分隔，总字数不超过140字。"
            llmManager.askCloudAIForPartyGame(sys, "现在是${hour}点，正在堵车，请演一段茶会小剧场。") { raw ->
                val lines = raw?.lines()?.map { it.trim() }?.filter { it.isNotEmpty() }?.take(6)
                Handler(Looper.getMainLooper()).post {
                    val finalLines = if (!lines.isNullOrEmpty()) lines else builtInSkits.random()
                    skitLines = finalLines
                    speak(finalLines.joinToString("。"))
                }
            }
        } else {
            val chosen = builtInSkits.random()
            skitLines = chosen
            speak(chosen.joinToString("。"))
        }
    }

    LaunchedEffect(autoTrigger, speedKmh) {
        while (autoTrigger) {
            if (speedKmh < 5) {
                lowSpeedSeconds += 1
                if (lowSpeedSeconds >= 180 && !isPlayingSkit) {
                    triggerSkit()
                }
            } else {
                lowSpeedSeconds = 0
                if (speedKmh >= 10 && isPlayingSkit) {
                    isPlayingSkit = false
                }
            }
            delay(1000)
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("🍵 堵车专属 · 轻音茶会小剧场", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
        Text("当前车速：$speedKmh km/h · 低速累计：${lowSpeedSeconds}s / 180s（车速 ≥ 10km/h 自动淡出）", color = Color.White.copy(alpha = 0.8f), fontSize = 12.sp)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("🚦 堵车超 3 分钟自动触发剧场", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            Switch(checked = autoTrigger, onCheckedChange = { autoTrigger = it })
        }
        Button(
            onClick = { triggerSkit() },
            modifier = Modifier.fillMaxWidth().height(46.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
        ) {
            Text("🎭 立即播放一段轻音茶会小剧场", color = Color.Black, fontWeight = FontWeight.ExtraBold)
        }
        if (skitLines.isNotEmpty()) {
            Column(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color.White.copy(alpha = 0.08f)).padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                skitLines.forEach { line ->
                    Text(line, color = Color.White, fontSize = 13.sp, lineHeight = 19.sp)
                }
            }
        }
    }
}

// --- Feature #5: 聚会限定「好友语音导航包」工坊 ---
@Composable
private fun FriendVoiceWorkshopTab(ctx: Context, speak: (String) -> Unit) {
    val prefs = remember { ctx.getSharedPreferences("htt_friend_voice_v1", Context.MODE_PRIVATE) }
    var friendName by remember { mutableStateOf(prefs.getString("friend_name", "同行好友") ?: "同行好友") }
    var isRecording by remember { mutableStateOf(false) }
    var isEnabled by remember { mutableStateOf(prefs.getBoolean("friend_voice_enabled", false)) }
    var statusMsg by remember { mutableStateOf("录制 5 秒好友说话，即可作为聚会临时导航声线配置") }
    val audioFile = remember { File(ctx.filesDir, "htt_friend_voice_ref.m4a") }
    var hasClip by remember { mutableStateOf(audioFile.exists() && audioFile.length() > 1000) }
    var recorderRef by remember { mutableStateOf<MediaRecorder?>(null) }

    fun stopRec() {
        try {
            recorderRef?.stop()
            recorderRef?.release()
        } catch (_: Exception) {}
        recorderRef = null
        isRecording = false
        hasClip = audioFile.exists() && audioFile.length() > 1000
        statusMsg = if (hasClip) "✅ 已保存「$friendName」5 秒参考音（${audioFile.length() / 1024} KB）" else "⚠️ 录音未保存，请确认麦克风权限"
    }

    LaunchedEffect(isRecording) {
        if (isRecording) {
            delay(5000)
            if (isRecording) stopRec()
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("🎙️ 好友语音导航包工坊（5秒零样本克隆）", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
        Text(statusMsg, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)

        OutlinedTextField(
            value = friendName,
            onValueChange = { if (it.length <= 14) friendName = it },
            label = { Text("好友声线名称", fontSize = 11.sp, color = Color.LightGray) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f))
        )

        Button(
            onClick = {
                if (isRecording) {
                    stopRec()
                } else {
                    val granted = ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    if (!granted) {
                        statusMsg = "⚠️ 请先在系统设置中允许 App 使用麦克风权限"
                        return@Button
                    }
                    try {
                        @Suppress("DEPRECATION")
                        val mr = MediaRecorder().apply {
                            setAudioSource(MediaRecorder.AudioSource.MIC)
                            setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                            setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                            setAudioSamplingRate(24000)
                            setOutputFile(audioFile.absolutePath)
                            prepare()
                            start()
                        }
                        recorderRef = mr
                        isRecording = true
                        statusMsg = "🔴 正在录制 5 秒参考音，请让好友朗读「前方路口请右转，注意安全」..."
                    } catch (e: Exception) {
                        statusMsg = "⚠️ 录音启动失败：${e.message}"
                    }
                }
            },
            modifier = Modifier.fillMaxWidth().height(48.dp),
            colors = ButtonDefaults.buttonColors(containerColor = if (isRecording) Color(0xFFD32F2F) else Color(0xFFFAD048))
        ) {
            Text(if (isRecording) "⏹ 正在录制（5秒自动停）..." else "🎙️ 开始录制 5 秒好友声音", color = if (isRecording) Color.White else Color.Black, fontWeight = FontWeight.ExtraBold)
        }

        if (hasClip) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(
                    onClick = {
                        try {
                            MediaPlayer().apply {
                                setDataSource(audioFile.absolutePath)
                                prepare()
                                start()
                                setOnCompletionListener { release() }
                            }
                            statusMsg = "🔊 正在回放「$friendName」原始参考音..."
                        } catch (e: Exception) {
                            statusMsg = "⚠️ 回放失败：${e.message}"
                        }
                    },
                    modifier = Modifier.weight(1f),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4A2B7A))
                ) {
                    Text("▶️ 试听参考音", color = Color.White, fontSize = 12.sp)
                }
                Button(
                    onClick = {
                        prefs.edit().putString("friend_name", friendName).putBoolean("friend_voice_enabled", true).apply()
                        isEnabled = true
                        statusMsg = "✅ 已启用「$friendName」聚会专属导航播报包！"
                        speak("已切换为好友 $friendName 的聚会限定导航语音包")
                    },
                    modifier = Modifier.weight(1f),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2E7D32))
                ) {
                    Text("✨ 设为导航声线", color = Color.White, fontSize = 12.sp)
                }
            }
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("🚗 启用好友临时导航语音", color = Color.White, fontSize = 13.sp)
            Switch(checked = isEnabled, onCheckedChange = {
                isEnabled = it
                prefs.edit().putBoolean("friend_voice_enabled", it).apply()
            })
        }
    }
}

// --- Feature #6: 动态表情「痛车仪表盘」副驾模式 ---
@Composable
private fun ItashaDashboardTab(speedKmh: Int, characterName: String, speak: (String) -> Unit) {
    var prevSpeed by remember { mutableIntStateOf(speedKmh) }
    var simSpeed by remember { mutableIntStateOf(-1) }
    val displaySpeed = if (simSpeed >= 0) simSpeed else speedKmh

    val (emoji, moodTitle, moodLine, bgCol) = when {
        displaySpeed >= 120 -> listOf("💢🥁", "阿律敲头警告！超速啦！", "喂！时速已经 $displaySpeed 了，赶紧松油门减速！", "red")
        prevSpeed - displaySpeed >= 15 -> listOf("😱🎸", "急刹车！小唯抓紧扶手！", "呜哇——差点把草莓蛋糕甩飞出去啦！", "orange")
        displaySpeed in 40..95 -> listOf("🍵✨", "小紬端茶点赞 · 平稳巡航", "开得好稳呀，坐副驾超级舒服呢～", "green")
        displaySpeed == 0 -> listOf("😴🐱", "阿梓驻车待命中", "车停稳了，休息一会儿再出发吧。", "purple")
        else -> listOf("🎶😊", "轻音部元气护航中", "保持当前节奏，放学后茶会一路同行！", "blue")
    }

    LaunchedEffect(displaySpeed) {
        if (displaySpeed >= 120) speak("超速提醒，请减速慢行！")
        prevSpeed = displaySpeed
    }

    val panelColor = when (bgCol) {
        "red" -> Color(0xFF7F1D1D)
        "orange" -> Color(0xFF7C2D12)
        "green" -> Color(0xFF14532D)
        "blue" -> Color(0xFF1E3A8A)
        else -> Color(0xFF2E1065)
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(panelColor).border(2.dp, Color(0xFFFAD048), RoundedCornerShape(22.dp)).padding(22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(emoji, fontSize = 54.sp)
            Text("$displaySpeed", color = Color.White, fontSize = 68.sp, fontWeight = FontWeight.Black)
            Text("KM / H  ·  当前伴侣：$characterName", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
            Text(moodTitle, color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
            Text(moodLine, color = Color.White.copy(alpha = 0.88f), fontSize = 12.sp, textAlign = TextAlign.Center)
        }
        Text("副驾演示测试速度（点击可预览动态表情切换）", color = Color.White.copy(alpha = 0.65f), fontSize = 11.sp)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(-1 to "实时GPS", 0 to "驻车", 65 to "平稳巡航", 125 to "超速警告").forEach { (spd, lbl) ->
                Button(
                    onClick = { simSpeed = spd },
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(vertical = 6.dp, horizontal = 4.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = if (simSpeed == spd) Color(0xFFFAD048) else Color(0xFF3E2469))
                ) {
                    Text(lbl, color = if (simSpeed == spd) Color.Black else Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

// --- Feature #8: 舞台模式升级「轻音部排练室」（节拍器 + 应援棒） ---
@Composable
private fun RehearsalStudioTab() {
    var bpm by remember { mutableIntStateOf(120) }
    var isRunning by remember { mutableStateOf(false) }
    var beatIdx by remember { mutableIntStateOf(0) }
    var glowColorIdx by remember { mutableIntStateOf(0) }

    val glowPalette = remember {
        listOf(
            "平泽唯 · 暖橙" to Color(0xFFFF7043),
            "秋山澪 · 冰蓝" to Color(0xFF42A5F5),
            "田井中律 · 活力黄" to Color(0xFFFFCA28),
            "琴吹紬 · 樱花粉" to Color(0xFFF06292),
            "中野梓 · 薄荷绿" to Color(0xFF26A69A)
        )
    }

    fun playClickTone(accent: Boolean) {
        thread {
            try {
                val sr = 22050
                val samples = (sr * 0.045).toInt()
                val buf = ShortArray(samples)
                val freq = if (accent) 1040.0 else 720.0
                for (i in 0 until samples) {
                    val env = 1.0 - (i.toDouble() / samples)
                    buf[i] = (sin(2.0 * PI * freq * i / sr) * 20000.0 * env).toInt().toShort()
                }
                val track = AudioTrack.Builder()
                    .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                    .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(sr).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                    .setBufferSizeInBytes(samples * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build()
                track.write(buf, 0, samples)
                track.play()
                Thread.sleep(60)
                track.stop()
                track.release()
            } catch (_: Exception) {}
        }
    }

    LaunchedEffect(isRunning, bpm) {
        while (isRunning) {
            playClickTone(beatIdx % 4 == 0)
            beatIdx = (beatIdx + 1) % 4
            delay((60000L / bpm.coerceIn(60, 200)))
        }
    }

    val glowColor = glowPalette[glowColorIdx].second
    val isFlash = isRunning && (beatIdx % 2 == 1)

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("🎸 轻音部排练室 · BPM 节拍器 & 应援棒", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(170.dp)
                .clip(RoundedCornerShape(20.dp))
                .background(
                    Brush.radialGradient(
                        colors = listOf(glowColor.copy(alpha = if (isFlash) 0.95f else 0.45f), Color(0xFF1A0F2E))
                    )
                )
                .border(2.dp, glowColor, RoundedCornerShape(20.dp)),
            contentAlignment = Alignment.Center
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text("$bpm BPM", color = Color.White, fontSize = 44.sp, fontWeight = FontWeight.Black)
                Text("第 ${beatIdx + 1} / 4 拍 · ${glowPalette[glowColorIdx].first}", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            }
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
            Button(onClick = { bpm = (bpm - 5).coerceAtLeast(60) }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF3E2469))) { Text("-5 BPM", color = Color.White) }
            Button(
                onClick = { isRunning = !isRunning },
                colors = ButtonDefaults.buttonColors(containerColor = if (isRunning) Color(0xFFD32F2F) else Color(0xFFFAD048))
            ) { Text(if (isRunning) "⏹ 停止节拍" else "▶️ 启动排练", color = if (isRunning) Color.White else Color.Black, fontWeight = FontWeight.ExtraBold) }
            Button(onClick = { bpm = (bpm + 5).coerceAtMost(200) }, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF3E2469))) { Text("+5 BPM", color = Color.White) }
        }

        Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            glowPalette.forEachIndexed { idx, (label, col) ->
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = if (glowColorIdx == idx) col else col.copy(alpha = 0.28f),
                    modifier = Modifier.clickable { glowColorIdx = idx }
                ) {
                    Text(label, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                }
            }
        }
    }
}

// --- Feature #9: 一键生成「放课后出行手账」分享图 ---
@Composable
private fun TravelJournalTab(ctx: Context, tripKm: Double, characterName: String) {
    var noteInput by remember { mutableStateOf("和轻音部一起出发，今天也是元气满满的一天！") }
    var favoriteSong by remember { mutableStateOf("Don't say \"lazy\"") }
    var statusMsg by remember { mutableStateOf("汇总本次里程、伴侣与曲目，一键生成带部室印章的手账长图") }

    fun generateAndSaveJournal(): String? {
        return try {
            val bmp = Bitmap.createBitmap(900, 1200, Bitmap.Config.ARGB_8888)
            val c = Canvas(bmp)
            val p = Paint(Paint.ANTI_ALIAS_FLAG)
            // Warm cream notebook background
            c.drawColor(android.graphics.Color.parseColor("#FFF8EC"))
            p.color = android.graphics.Color.parseColor("#3E2469")
            c.drawRect(0f, 0f, 900f, 180f, p)
            p.color = android.graphics.Color.parseColor("#FAD048")
            p.textSize = 48f
            p.isFakeBoldText = true
            c.drawText("放课后茶会 · 出行纪念手账", 54f, 96f, p)
            p.color = android.graphics.Color.WHITE
            p.textSize = 26f
            p.isFakeBoldText = false
            val dateStr = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.CHINA).format(Date())
            c.drawText("日期：$dateStr   |   陪伴角色：$characterName", 54f, 146f, p)

            // Stats card
            p.color = android.graphics.Color.parseColor("#FFFFFF")
            c.drawRoundRect(RectF(50f, 220f, 850f, 520f), 24f, 24f, p)
            p.color = android.graphics.Color.parseColor("#2B1445")
            p.textSize = 34f
            p.isFakeBoldText = true
            c.drawText("🚗 今日同行里程：${String.format(Locale.US, "%.2f", tripKm)} km", 86f, 300f, p)
            c.drawText("🎵 随行播放金曲：$favoriteSong", 86f, 375f, p)
            c.drawText("💮 樱丘高中轻音部 · 认证出行", 86f, 450f, p)

            // Note box
            p.color = android.graphics.Color.parseColor("#333333")
            p.textSize = 30f
            p.isFakeBoldText = false
            c.drawText("📝 旅途手记：", 54f, 600f, p)
            c.drawText(noteInput.take(28), 54f, 660f, p)
            if (noteInput.length > 28) c.drawText(noteInput.drop(28).take(28), 54f, 710f, p)

            // Red club stamp
            p.style = Paint.Style.STROKE
            p.strokeWidth = 6f
            p.color = android.graphics.Color.parseColor("#C62828")
            c.drawCircle(720f, 960f, 95f, p)
            p.style = Paint.Style.FILL
            p.textSize = 30f
            p.isFakeBoldText = true
            c.drawText("放课后", 672f, 948f, p)
            c.drawText("茶会印", 672f, 992f, p)

            val fileName = "HTT_TravelJournal_${System.currentTimeMillis()}.png"
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, fileName)
                    put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                    put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/HTT-NaviCompanion")
                }
                val uri = ctx.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                if (uri != null) {
                    ctx.contentResolver.openOutputStream(uri)?.use { out -> bmp.compress(Bitmap.CompressFormat.PNG, 95, out) }
                    return "Pictures/HTT-NaviCompanion/$fileName"
                }
            }
            val f = File(ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES), fileName)
            FileOutputStream(f).use { out -> bmp.compress(Bitmap.CompressFormat.PNG, 95, out) }
            f.absolutePath
        } catch (_: Exception) {
            null
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("📒 一键生成 · 放课后出行手账图", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
        Text(statusMsg, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
        OutlinedTextField(
            value = favoriteSong,
            onValueChange = { if (it.length <= 32) favoriteSong = it },
            label = { Text("今日主打轻音歌曲", fontSize = 11.sp, color = Color.LightGray) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f))
        )
        OutlinedTextField(
            value = noteInput,
            onValueChange = { if (it.length <= 56) noteInput = it },
            label = { Text("手账寄语", fontSize = 11.sp, color = Color.LightGray) },
            modifier = Modifier.fillMaxWidth(),
            colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f))
        )
        Button(
            onClick = {
                val saved = generateAndSaveJournal()
                statusMsg = if (saved != null) "✅ 手账长图已保存至相册：$saved（可直接发 QQ 群晒图！）" else "⚠️ 保存失败，请检查存储权限"
            },
            modifier = Modifier.fillMaxWidth().height(48.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
        ) {
            Text("🖼️ 生成并保存到相册", color = Color.Black, fontWeight = FontWeight.ExtraBold)
        }
    }
}

// --- Feature #10: 地铁/公交「防坐过站」地理围栏闹钟 ---
@Composable
private fun GeofenceNapAlarmTab(ctx: Context, userCoord: LatLng, speak: (String) -> Unit) {
    var stationName by remember { mutableStateOf("目标下车站点") }
    var targetLat by remember { mutableStateOf(String.format(Locale.US, "%.5f", userCoord.latitude)) }
    var targetLon by remember { mutableStateOf(String.format(Locale.US, "%.5f", userCoord.longitude)) }
    var radiusMeters by remember { mutableIntStateOf(500) }
    var napActive by remember { mutableStateOf(false) }
    var alarmTriggered by remember { mutableStateOf(false) }
    var statusMsg by remember { mutableStateOf("设置下车坐标与半径（默认 500m），靠近自动高音量语音+震动叫醒") }

    fun triggerVibration() {
        try {
            @Suppress("DEPRECATION")
            val vib = ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            val pattern = longArrayOf(0, 500, 250, 500, 250, 700)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vib.vibrate(VibrationEffect.createWaveform(pattern, -1))
            } else {
                @Suppress("DEPRECATION")
                vib.vibrate(pattern, -1)
            }
        } catch (_: Exception) {}
    }

    LaunchedEffect(napActive, userCoord) {
        while (napActive) {
            val lat = targetLat.toDoubleOrNull()
            val lon = targetLon.toDoubleOrNull()
            if (lat != null && lon != null) {
                val dist = haversineMeters(userCoord.latitude, userCoord.longitude, lat, lon)
                statusMsg = "😴 小睡护航中 · 距离「$stationName」还有 ${dist.toInt()} 米"
                if (dist <= radiusMeters) {
                    alarmTriggered = true
                    napActive = false
                    statusMsg = "🚨 已进入 ${radiusMeters}m 围栏！马上到达「$stationName」，快醒醒准备下车！"
                    triggerVibration()
                    speak("醒醒啦！马上就到 $stationName 站了，距离不到 $radiusMeters 米，请准备下车别坐过站！")
                }
            }
            delay(3000)
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("⏰ 地铁/公交 · 防坐过站地理围栏闹钟", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
        Text(statusMsg, color = if (alarmTriggered) Color(0xFFFF8A80) else Color.White.copy(alpha = 0.85f), fontSize = 12.sp, fontWeight = FontWeight.Bold)
        OutlinedTextField(
            value = stationName,
            onValueChange = { if (it.length <= 20) stationName = it },
            label = { Text("下车站点名称", fontSize = 11.sp, color = Color.LightGray) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
            colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f))
        )
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(value = targetLat, onValueChange = { targetLat = it }, label = { Text("纬度", fontSize = 11.sp, color = Color.LightGray) }, singleLine = true, modifier = Modifier.weight(1f), colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f)))
            OutlinedTextField(value = targetLon, onValueChange = { targetLon = it }, label = { Text("经度", fontSize = 11.sp, color = Color.LightGray) }, singleLine = true, modifier = Modifier.weight(1f), colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White, focusedBorderColor = Color(0xFFFAD048), unfocusedBorderColor = Color.White.copy(alpha = 0.3f)))
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(300, 500, 1000, 1500).forEach { r ->
                Button(
                    onClick = { radiusMeters = r },
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(vertical = 6.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = if (radiusMeters == r) Color(0xFFFAD048) else Color(0xFF3E2469))
                ) { Text("${r}m", color = if (radiusMeters == r) Color.Black else Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
            }
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(
                onClick = {
                    alarmTriggered = false
                    napActive = !napActive
                },
                modifier = Modifier.weight(1f).height(46.dp),
                colors = ButtonDefaults.buttonColors(containerColor = if (napActive) Color(0xFFD32F2F) else Color(0xFFFAD048))
            ) {
                Text(if (napActive) "⏹ 关闭小睡模式" else "😴 开启小睡模式", color = if (napActive) Color.White else Color.Black, fontWeight = FontWeight.ExtraBold)
            }
            Button(
                onClick = {
                    triggerVibration()
                    speak("测试叫醒！马上就到 $stationName 了，请准备下车！")
                },
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4A2B7A))
            ) { Text("🔔 试响", color = Color.White) }
        }
    }
}

// --- Feature #11: 出发前「角色天气换装与穿衣提醒」 ---
@Composable
private fun WeatherOutfitTab(userCoord: LatLng, speak: (String) -> Unit) {
    var tempC by remember { mutableStateOf<Double?>(null) }
    var weatherCode by remember { mutableIntStateOf(-1) }
    var outfitEmoji by remember { mutableStateOf("🎀") }
    var outfitTitle by remember { mutableStateOf("正在读取实时天气...") }
    var outfitTip by remember { mutableStateOf("根据目的地气温与降雨自动匹配角色服装与提醒") }

    fun fetchWeather() {
        thread(name = "WeatherOutfit") {
            try {
                val url = "https://api.open-meteo.com/v1/forecast?latitude=${userCoord.latitude}&longitude=${userCoord.longitude}&current_weather=true"
                val conn = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 6000; readTimeout = 6000 }
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()
                val cw = JSONObject(body).getJSONObject("current_weather")
                val t = cw.getDouble("temperature")
                val code = cw.getInt("weathercode")
                Handler(Looper.getMainLooper()).post {
                    tempC = t
                    weatherCode = code
                    when {
                        code >= 51 -> {
                            outfitEmoji = "☔🌧️"
                            outfitTitle = "雨具换装 · 小唯透明雨伞造型（${t}°C）"
                            outfitTip = "外面有雨哦！记得带伞，开车注意路面湿滑慢行～"
                        }
                        t <= 14.0 -> {
                            outfitEmoji = "🧣❄️"
                            outfitTitle = "冬装换装 · 樱丘围巾大衣造型（${t}°C）"
                            outfitTip = "气温偏低，记得多穿一件外套，别着凉啦！"
                        }
                        t >= 27.0 -> {
                            outfitEmoji = "👒☀️"
                            outfitTitle = "夏装换装 · 清爽短袖水手服（${t}°C）"
                            outfitTip = "天气比较热，注意防晒补水，车内提前开空调哦！"
                        }
                        else -> {
                            outfitEmoji = "🎀🌤️"
                            outfitTitle = "经典校服 · 舒适出行好天气（${t}°C）"
                            outfitTip = "温度刚刚好，最适合和轻音部一起兜风啦！"
                        }
                    }
                }
            } catch (_: Exception) {
                Handler(Looper.getMainLooper()).post {
                    outfitTitle = "经典校服（离线模式）"
                    outfitTip = "暂时无法获取在线天气，出行请留意当地气温变化～"
                }
            }
        }
    }

    LaunchedEffect(Unit) { fetchWeather() }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Color(0xFF281642)).border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(18.dp)).padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text(outfitEmoji, fontSize = 56.sp)
            Text(outfitTitle, color = Color(0xFFFAD048), fontSize = 15.sp, fontWeight = FontWeight.ExtraBold, textAlign = TextAlign.Center)
            Text(outfitTip, color = Color.White, fontSize = 13.sp, textAlign = TextAlign.Center)
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Button(onClick = { fetchWeather() }, modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4A2B7A))) {
                Text("🔄 刷新天气", color = Color.White, fontWeight = FontWeight.Bold)
            }
            Button(onClick = { speak("$outfitTitle。$outfitTip") }, modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))) {
                Text("🔊 语音提醒", color = Color.Black, fontWeight = FontWeight.ExtraBold)
            }
        }
    }
}

// --- Feature #12: 「今天吃什么」附近探店盲盒导航 ---
@Composable
private fun FoodBlindBoxTab(
    userCoord: LatLng,
    manager: AudioPlayerManager,
    speak: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var selectedCuisine by remember { mutableStateOf("全部") }
    var isSearching by remember { mutableStateOf(false) }
    var places by remember { mutableStateOf<List<FoodPlace>>(emptyList()) }
    var drawnPlace by remember { mutableStateOf<FoodPlace?>(null) }
    var statusText by remember { mutableStateOf("点击抽取附近美食盲盒，抽中即可一键步行/驾车导航") }

    fun drawFoodBlindBox() {
        isSearching = true
        statusText = "正在搜索附近 2km 内的美食店铺..."
        thread(name = "FoodBlindBox") {
            val found = mutableListOf<FoodPlace>()
            try {
                val kw = if (selectedCuisine == "全部") "restaurant" else selectedCuisine
                val q = URLEncoder.encode(kw, "UTF-8")
                val d = 0.02
                val url = "https://nominatim.openstreetmap.org/search?q=$q&format=json&limit=12&accept-language=zh-CN&viewbox=${userCoord.longitude - d},${userCoord.latitude + d},${userCoord.longitude + d},${userCoord.latitude - d}&bounded=1"
                val conn = (URL(url).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 6000; readTimeout = 6000
                    setRequestProperty("User-Agent", "HTT-NaviCompanion/2.8")
                }
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()
                val arr = JSONArray(body)
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val lat = o.getString("lat").toDouble()
                    val lon = o.getString("lon").toDouble()
                    val name = o.optString("name").ifBlank { o.optString("display_name").substringBefore(",") }
                    val dist = haversineMeters(userCoord.latitude, userCoord.longitude, lat, lon).toInt()
                    if (name.isNotBlank()) found.add(FoodPlace(name, selectedCuisine, lat, lon, dist))
                }
            } catch (_: Exception) {}
            if (found.isEmpty()) {
                // Local playful fallback around current location
                val fallbackNames = listOf("放课后茶点屋 · 草莓蛋糕", "樱丘拉面馆", "元气咖喱猪排饭", "炭火烤肉专门店", "港式茶餐厅")
                fallbackNames.forEachIndexed { idx, n ->
                    found.add(FoodPlace(n, selectedCuisine, userCoord.latitude + (idx + 1) * 0.0012, userCoord.longitude + (idx + 1) * 0.001, 220 + idx * 140))
                }
            }
            val picked = found.random()
            Handler(Looper.getMainLooper()).post {
                places = found
                drawnPlace = picked
                isSearching = false
                statusText = "🎉 盲盒抽中：「${picked.name}」（约 ${picked.distMeters}m）"
                speak("今天吃什么盲盒抽中啦！推荐去 ${picked.name}，距离大约 ${picked.distMeters} 米！")
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("🍜 今天吃什么 · 附近探店盲盒导航", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
        Text(statusText, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
        Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("全部", "火锅", "拉面", "奶茶", "咖啡", "烧烤", "甜品").forEach { c ->
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = if (selectedCuisine == c) Color(0xFFFAD048) else Color.White.copy(alpha = 0.1f),
                    modifier = Modifier.clickable { selectedCuisine = c }
                ) {
                    Text(c, color = if (selectedCuisine == c) Color.Black else Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                }
            }
        }
        Button(
            onClick = { drawFoodBlindBox() },
            enabled = !isSearching,
            modifier = Modifier.fillMaxWidth().height(48.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
        ) {
            Text(if (isSearching) "🎰 正在搜寻附近好店..." else "🎲 抽取今天吃什么盲盒", color = Color.Black, fontWeight = FontWeight.ExtraBold)
        }
        drawnPlace?.let { p ->
            Column(
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Color(0xFF281642)).border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(14.dp)).padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text("🍽️ ${p.name}", color = Color(0xFFFAD048), fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
                Text("距离约 ${p.distMeters} 米 · 分类：${p.cuisine}", color = Color.White.copy(alpha = 0.8f), fontSize = 12.sp)
                Button(
                    onClick = {
                        manager.startRouteToPlace(p.name, LatLng(p.lat, p.lon))
                        onDismiss()
                    },
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2E7D32))
                ) {
                    Text("🧭 立即一键导航前往", color = Color.White, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

// --- Feature #13: 时段限定「摸头杀与喂食」彩蛋交互 ---
@Composable
private fun PetPatAndFeedTab(ctx: Context, speak: (String) -> Unit) {
    val prefs = remember { ctx.getSharedPreferences("htt_pet_affection_v1", Context.MODE_PRIVATE) }
    var affection by remember { mutableIntStateOf(prefs.getInt("affection", 20)) }
    val hour = remember { Calendar.getInstance().get(Calendar.HOUR_OF_DAY) }
    val periodLabel = when (hour) {
        in 0..5 -> "🌙 凌晨深夜"
        in 6..10 -> "🌅 早安元气"
        in 11..14 -> "☀️ 午休时光"
        in 15..18 -> "🌇 放学后茶会"
        else -> "🌃 夜晚放松"
    }
    var reactionLine by remember { mutableStateOf("轻点摸头或投喂草莓蛋糕/红茶，触发当前时段限定彩蛋台词！") }

    fun interact(action: String) {
        val line = when (action) {
            "pat" -> when (hour) {
                in 0..5 -> "阿梓：都凌晨了还不睡呀…好吧只准摸一下头，快去休息！"
                in 6..10 -> "平泽唯：早安！被摸头感觉今天充满了干劲呢～"
                in 11..14 -> "秋山澪：午休时间突然摸头好害羞啦…不过谢谢你。"
                in 15..18 -> "田井中律：哈哈哈，放学后茶会时间到！再摸发型要乱啦！"
                else -> "琴吹紬：辛苦一整天了，摸摸头放松一下吧～"
            }
            "cake" -> "平泽唯：哇！是草莓蛋糕！！最喜欢你了，好感度 +5！"
            else -> "琴吹紬：刚泡好的温热红茶，香气扑鼻，大家一起干杯吧～ 好感度 +3！"
        }
        val delta = if (action == "cake") 5 else 3
        affection += delta
        prefs.edit().putInt("affection", affection).apply()
        reactionLine = line
        speak(line)
    }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Color(0xFF281642)).border(1.5.dp, Color(0xFFFAD048), RoundedCornerShape(18.dp)).padding(18.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Text("$periodLabel  ·  💖 好感度 Lv.${affection / 20 + 1} ($affection)", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.ExtraBold)
            Text("🐱🎸", fontSize = 56.sp, modifier = Modifier.clickable { interact("pat") })
            Text(reactionLine, color = Color.White, fontSize = 13.sp, textAlign = TextAlign.Center, lineHeight = 19.sp)
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { interact("pat") }, modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF512DA8))) {
                Text("🖐️ 摸摸头", color = Color.White, fontWeight = FontWeight.Bold)
            }
            Button(onClick = { interact("cake") }, modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFE91E63))) {
                Text("🍰 喂蛋糕", color = Color.White, fontWeight = FontWeight.Bold)
            }
            Button(onClick = { interact("tea") }, modifier = Modifier.weight(1f), colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))) {
                Text("🫖 倒红茶", color = Color.Black, fontWeight = FontWeight.Bold)
            }
        }
    }
}

// --- Feature #15: CosyVoice2「方言/风格化」整活播报包 ---
@Composable
private fun DialectStylePackTab(ctx: Context, llmManager: LocalLLMManager, speak: (String) -> Unit) {
    val prefs = remember { ctx.getSharedPreferences("htt_tts_style_v1", Context.MODE_PRIVATE) }
    val styles = remember {
        listOf(
            Triple("标准普通话", "", "自然流畅的轻音日常播报"),
            Triple("粤语腔阿梓", "请用自然亲切的粤语口吻播报<|endofprompt|>", "港风粤语整活导航，广府/香港群友最爱"),
            Triple("川普腔阿律", "请用幽默热情的四川话川普口吻播报<|endofprompt|>", "巴适得板！搞笑聚会必备风格"),
            Triple("元气高速播报", "请用非常活泼开心、语速偏快的元气少女语气播报<|endofprompt|>", "提神醒脑，适合跑高速防犯困"),
            Triple("温柔哄睡模式", "请用轻柔缓慢、温暖治愈的耳语语气播报<|endofprompt|>", "深夜归家或休息时轻声陪伴")
        )
    }
    var selectedName by remember { mutableStateOf(prefs.getString("style_name", "标准普通话") ?: "标准普通话") }
    var statusText by remember { mutableStateOf("当前已激活风格：$selectedName（云端 CosyVoice2 自动注入指令）") }

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("🗣️ CosyVoice2 方言 / 风格化整活播报包", color = Color(0xFFFAD048), fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
        Text(statusText, color = Color.White.copy(alpha = 0.85f), fontSize = 12.sp)
        styles.forEach { (name, prompt, desc) ->
            val active = selectedName == name
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(if (active) Color(0xFF432372) else Color.White.copy(alpha = 0.08f))
                    .border(if (active) 1.5.dp else 0.5.dp, if (active) Color(0xFFFAD048) else Color.Transparent, RoundedCornerShape(12.dp))
                    .clickable {
                        selectedName = name
                        prefs.edit().putString("style_name", name).putString("style_prompt", prompt).apply()
                        statusText = "✅ 已切换为「$name」，下次云端语音播报立即生效！"
                        speak("已切换为 $name 语音播报风格")
                    }
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(name, color = if (active) Color(0xFFFAD048) else Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                    Text(desc, color = Color.White.copy(alpha = 0.7f), fontSize = 11.sp)
                }
                Text(if (active) "✅ 使用中" else "切换", color = if (active) Color(0xFF81C784) else Color.LightGray, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}
