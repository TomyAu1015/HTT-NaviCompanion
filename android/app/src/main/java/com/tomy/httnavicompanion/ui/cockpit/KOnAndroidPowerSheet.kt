package com.tomy.httnavicompanion.ui.cockpit

import android.app.Activity
import android.app.PictureInPictureParams
import android.os.Build
import android.util.Rational
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.tomy.httnavicompanion.data.*
import java.util.Locale

private val PwrBg = Color(0xFF151822)
private val PwrCard = Color(0xFF1F2433)
private val PwrGold = Color(0xFFFAD048)
private val PwrGreen = Color(0xFF22C55E)
private val PwrBlue = Color(0xFF38BDF8)

object KOnPowerSheetTrigger {
    var openRequested by mutableStateOf(false)
}

@Composable
fun KOnAndroidPowerSheetDialog(
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var amapKeyInput by remember { mutableStateOf(KOnPrefsStore.amapWebKey) }
    var amapStatus by remember {
        mutableStateOf(
            if (KOnPrefsStore.amapWebKey.isNotBlank()) "✅ 已启用用户自填高德直连（零 VPS）"
            else "当前留空：自动使用免费路线与内置离线地名库"
        )
    }
    var eqStatus by remember { mutableStateOf("当前音效：${KOnLocalEqualizerManager.presetNames.getOrElse(KOnPrefsStore.eqPresetIndex) { "默认原声" }}") }
    var cacheStatus by remember {
        val (m, v) = KOnAndroidMusicCache.getCacheStatsMB(context)
        mutableStateOf("音乐缓存 ${String.format(Locale.US, "%.1f", m)}MB · 地图/临时 ${String.format(Locale.US, "%.1f", v)}MB")
    }
    var gpxStatus by remember { mutableStateOf("已记录航点：${KOnGpxRecorder.pointCount} 点") }
    var sectionLimitStr by remember { mutableStateOf("100") }
    var sectionKmStr by remember { mutableStateOf("10") }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            modifier = Modifier.fillMaxWidth(0.94f).fillMaxHeight(0.88f).clip(RoundedCornerShape(16.dp)),
            color = PwrBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("⚡ 安卓智驾百宝箱（零硬件·零VPS）", color = PwrGold, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                    TextButton(onClick = onDismiss) { Text("完成", color = Color.White, fontWeight = FontWeight.Bold) }
                }

                Column(
                    modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    // 1. 用户自填高德 Web 服务 Key 直连
                    PowerCard("🗺️ 高德 Web 服务 API Key（手机直连·零 VPS）") {
                        Text(
                            "前往 lbs.amap.com 申请免费「Web服务」Key 粘贴于此，搜地点与算路 100% 手机直连高德官方，完全不经过作者 VPS；留空自动回退免费引擎。",
                            color = Color.White.copy(alpha = 0.72f), fontSize = 11.sp
                        )
                        Spacer(Modifier.height(6.dp))
                        OutlinedTextField(
                            value = amapKeyInput,
                            onValueChange = { amapKeyInput = it },
                            singleLine = true,
                            placeholder = { Text("粘贴你的高德 Web 服务 Key...", fontSize = 12.sp) },
                            modifier = Modifier.fillMaxWidth(),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White,
                                focusedBorderColor = PwrGold,
                                unfocusedBorderColor = Color.White.copy(alpha = 0.3f)
                            )
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    KOnPrefsStore.saveAmapWebKey(context, amapKeyInput)
                                    amapStatus = if (amapKeyInput.isBlank()) "已清空，已切回免费路线引擎" else "✅ 已保存！搜地点/算路将直连高德官方"
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = PwrGreen)
                            ) { Text("保存", color = Color.Black, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                            Button(
                                onClick = {
                                    amapStatus = "正在直连高德官方测试 Key..."
                                    KOnPrefsStore.testAmapWebKey(amapKeyInput) { ok, msg ->
                                        if (ok) KOnPrefsStore.saveAmapWebKey(context, amapKeyInput)
                                        amapStatus = msg
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = PwrBlue)
                            ) { Text("测试直连", color = Color.Black, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                            OutlinedButton(
                                onClick = {
                                    amapKeyInput = ""
                                    KOnPrefsStore.saveAmapWebKey(context, "")
                                    amapStatus = "已清空高德 Key"
                                }
                            ) { Text("清空", color = Color.White, fontSize = 12.sp) }
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(amapStatus, color = PwrGold, fontSize = 11.sp)
                    }

                    // 2. 热点局域网内嵌 WebSocket 中继房（零 VPS 车队/棋牌）
                    PowerCard("📡 手机热点局域网中继房（零 VPS 离线联机）") {
                        Text(
                            "开启后本机直接作为车队/棋牌联机房，队友连你热点并在服务器栏填下方地址即可 0 延迟对讲与打牌！",
                            color = Color.White.copy(alpha = 0.72f), fontSize = 11.sp
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    if (KOnLocalLanRelayServer.isRunning) KOnLocalLanRelayServer.stop()
                                    else KOnLocalLanRelayServer.start()
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = if (KOnLocalLanRelayServer.isRunning) Color(0xFFEF4444) else PwrGold)
                            ) {
                                Text(
                                    if (KOnLocalLanRelayServer.isRunning) "⏹️ 关闭热点房" else "🚀 开启热点中继房",
                                    color = if (KOnLocalLanRelayServer.isRunning) Color.White else Color.Black,
                                    fontSize = 12.sp, fontWeight = FontWeight.Bold
                                )
                            }
                            if (KOnLocalLanRelayServer.isRunning) {
                                Text(
                                    "${KOnLocalLanRelayServer.serverAddress} (${KOnLocalLanRelayServer.connectedPeers}人)",
                                    color = PwrGreen, fontSize = 11.sp, fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }

                    // 3. 驾驶实用开关（音量键盲操 / OLED 防烧屏 / 离线唤醒 / 外部导航伴侣 / 来电播报）
                    PowerCard("🎛️ 智驾快捷开关与护屏") {
                        PowerSwitchRow("🔊 音量键盲操（音量- 车队对讲 / 双击音量+ 切歌）", KOnPrefsStore.volumeBlindControlEnabled) {
                            KOnPrefsStore.setVolumeBlindControl(context, it)
                        }
                        PowerSwitchRow("🛡️ OLED 防烧屏保护（每 3 分钟像素微移 2dp）", KOnPrefsStore.oledShiftEnabled) {
                            KOnPrefsStore.setOledShift(context, it)
                        }
                        PowerSwitchRow("🗣️ 离线口令唤醒（小唯小唯 / 阿唯阿唯）", KOnPrefsStore.wakeWordEnabled) {
                            KOnPrefsStore.setWakeWord(context, it)
                        }
                        PowerSwitchRow("🛰️ 外部高德/百度通知轻音伴侣播报", KOnPrefsStore.externalNavCompanionEnabled) {
                            KOnPrefsStore.setExternalNavCompanion(context, it)
                        }
                        PowerSwitchRow("📞 行车来电/微信轻音语音简报", KOnPrefsStore.callSummaryVoiceEnabled) {
                            KOnPrefsStore.setCallSummaryVoice(context, it)
                        }
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    val act = context as? Activity
                                    if (act != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                        runCatching {
                                            val params = PictureInPictureParams.Builder()
                                                .setAspectRatio(Rational(16, 9)).build()
                                            act.enterPictureInPictureMode(params)
                                            onDismiss()
                                        }
                                    }
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = PwrBlue)
                            ) { Text("🪟 极简画中画 (PiP)", color = Color.Black, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                            Text(
                                "沿途 5km 预缓存瓦片：${KOnTilePrefetcher.prefetchedCount} 块",
                                color = Color.White.copy(alpha = 0.72f), fontSize = 11.sp,
                                modifier = Modifier.align(Alignment.CenterVertically)
                            )
                        }
                    }

                    // 4. 国产 ROM 后台保活向导
                    PowerCard("🔋 国产 ROM 后台保活向导（${KOnRomKeepAliveHelper.romDisplayName()}）") {
                        val ignored = KOnRomKeepAliveHelper.isBatteryOptimizationIgnored(context)
                        Text(
                            if (ignored) "✅ 已获得忽略电池优化白名单，后台导航/车队不断连"
                            else "⚠️ 尚未放行电池优化，息屏后系统可能杀后台，请点击下方一键放行",
                            color = if (ignored) PwrGreen else PwrGold, fontSize = 11.sp
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { KOnRomKeepAliveHelper.openBatteryOptimizationSettings(context) },
                                colors = ButtonDefaults.buttonColors(containerColor = PwrGold)
                            ) { Text("关闭电池优化", color = Color.Black, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                            OutlinedButton(
                                onClick = { KOnRomKeepAliveHelper.openRomAutoStartSettings(context) }
                            ) { Text("自启动管理", color = Color.White, fontSize = 12.sp) }
                        }
                    }

                    // 5. K-ON! 10 段本地音效均衡器
                    PowerCard("🎸 K-ON! 专属音效均衡器（本地免流量）") {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            KOnLocalEqualizerManager.presetNames.forEachIndexed { idx, label ->
                                val selected = KOnPrefsStore.eqPresetIndex == idx
                                Button(
                                    onClick = { eqStatus = KOnLocalEqualizerManager.applyPreset(context, idx) },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = if (selected) PwrGold else Color.White.copy(alpha = 0.12f)
                                    ),
                                    contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Text(
                                        label.substringAfter(" "),
                                        color = if (selected) Color.Black else Color.White,
                                        fontSize = 10.sp, maxLines = 1
                                    )
                                }
                            }
                        }
                        Spacer(Modifier.height(4.dp))
                        Text(eqStatus, color = PwrBlue, fontSize = 11.sp)
                    }

                    // 6. 高速区间测速实时均速监控
                    PowerCard("🛣️ 高速区间测速实时均速条") {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(
                                value = sectionLimitStr, onValueChange = { sectionLimitStr = it },
                                label = { Text("限速km/h", fontSize = 10.sp) }, singleLine = true,
                                modifier = Modifier.weight(1f),
                                colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White)
                            )
                            OutlinedTextField(
                                value = sectionKmStr, onValueChange = { sectionKmStr = it },
                                label = { Text("区间km", fontSize = 10.sp) }, singleLine = true,
                                modifier = Modifier.weight(1f),
                                colors = OutlinedTextFieldDefaults.colors(focusedTextColor = Color.White, unfocusedTextColor = Color.White)
                            )
                            Button(
                                onClick = {
                                    if (KOnSectionSpeedTracker.active) KOnSectionSpeedTracker.stop()
                                    else KOnSectionSpeedTracker.start(
                                        sectionLimitStr.toIntOrNull() ?: 100,
                                        sectionKmStr.toDoubleOrNull() ?: 10.0
                                    )
                                },
                                colors = ButtonDefaults.buttonColors(containerColor = if (KOnSectionSpeedTracker.active) Color(0xFFEF4444) else PwrGreen)
                            ) { Text(if (KOnSectionSpeedTracker.active) "停止" else "开始", color = Color.Black, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                        }
                        if (KOnSectionSpeedTracker.active) {
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "均速 ${String.format(Locale.US, "%.1f", KOnSectionSpeedTracker.avgKmh)} / 限速 ${KOnSectionSpeedTracker.limitKmh} km/h · 已行 ${String.format(Locale.US, "%.2f", KOnSectionSpeedTracker.coveredKm)}/${KOnSectionSpeedTracker.totalKm} km",
                                color = if (KOnSectionSpeedTracker.avgKmh > KOnSectionSpeedTracker.limitKmh) Color(0xFFEF4444) else PwrGreen,
                                fontSize = 12.sp, fontWeight = FontWeight.Bold
                            )
                        }
                    }

                    // 7. 行程 .gpx 轨迹记录 & 闲置缓存一键瘦身
                    PowerCard("📍 GPX 轨迹记录 & 闲置缓存一键清理") {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { gpxStatus = KOnGpxRecorder.toggleRecording() },
                                colors = ButtonDefaults.buttonColors(containerColor = if (KOnGpxRecorder.recording) Color(0xFFEF4444) else PwrGold)
                            ) { Text(if (KOnGpxRecorder.recording) "⏹️ 停止记录" else "🔴 记录 GPX", color = Color.Black, fontSize = 12.sp, fontWeight = FontWeight.Bold) }
                            OutlinedButton(
                                onClick = { gpxStatus = KOnGpxRecorder.exportGpx(context) }
                            ) { Text("导出 .gpx", color = Color.White, fontSize = 12.sp) }
                            OutlinedButton(
                                onClick = { cacheStatus = KOnAndroidMusicCache.cleanupUnusedCaches(context) }
                            ) { Text("🧹 清缓存", color = PwrGold, fontSize = 12.sp) }
                        }
                        Spacer(Modifier.height(4.dp))
                        Text("$gpxStatus\n$cacheStatus", color = Color.White.copy(alpha = 0.78f), fontSize = 11.sp)
                    }
                }
            }
        }
    }
}

@Composable
private fun PowerCard(title: String, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(PwrCard).padding(12.dp)
    ) {
        Text(title, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        content()
    }
}

@Composable
private fun PowerSwitchRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(label, color = Color.White.copy(alpha = 0.9f), fontSize = 12.sp, modifier = Modifier.weight(1f))
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
