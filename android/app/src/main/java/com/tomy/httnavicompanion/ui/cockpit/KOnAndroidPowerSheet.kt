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
            else "当前留空：自动使用免费路线与内置地名搜索"
        )
    }
    var cacheStatus by remember {
        val (m, v) = KOnAndroidMusicCache.getCacheStatsMB(context)
        mutableStateOf("音乐缓存 ${String.format(Locale.US, "%.1f", m)}MB · 地图/临时 ${String.format(Locale.US, "%.1f", v)}MB")
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            modifier = Modifier.fillMaxWidth(0.94f).fillMaxHeight(0.84f).clip(RoundedCornerShape(16.dp)),
            color = PwrBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("⚡ 安卓智驾设置（零硬件·零VPS）", color = PwrGold, fontSize = 15.sp, fontWeight = FontWeight.Bold)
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

                    // 2. 系统深度集成与护屏
                    PowerCard("🎛️ 硬件盲操、画中画与护屏") {
                        PowerSwitchRow("🔊 音量键盲操（按住音量- 车队对讲 / 双击音量+ 切歌）", KOnPrefsStore.volumeBlindControlEnabled) {
                            KOnPrefsStore.setVolumeBlindControl(context, it)
                        }
                        PowerSwitchRow("🛡️ OLED 防烧屏保护（每 3 分钟像素微移 2dp）", KOnPrefsStore.oledShiftEnabled) {
                            KOnPrefsStore.setOledShift(context, it)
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

                    // 3. 国产 ROM 后台保活向导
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

                    // 4. 缓存瘦身
                    PowerCard("🧹 闲置缓存一键清理") {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                            Text(cacheStatus, color = Color.White.copy(alpha = 0.78f), fontSize = 11.sp, modifier = Modifier.weight(1f))
                            OutlinedButton(
                                onClick = { cacheStatus = KOnAndroidMusicCache.cleanupUnusedCaches(context) }
                            ) { Text("🧹 清理", color = PwrGold, fontSize = 12.sp) }
                        }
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
