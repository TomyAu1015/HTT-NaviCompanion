package com.tomy.httnavicompanion.ui.cockpit

import android.app.Activity
import android.app.PictureInPictureParams
import android.os.Build
import android.util.Rational
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.audio.QQCoinBinder
import com.tomy.httnavicompanion.data.*
import kotlinx.coroutines.launch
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
    var cacheStatus by remember { mutableStateOf("正在统计缓存...") }
    LaunchedEffect(Unit) {
        val stats = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            KOnAndroidMusicCache.getCacheStatsMB(context)
        }
        cacheStatus = "音乐缓存 ${String.format(Locale.US, "%.1f", stats.first)}MB · 地图/临时 ${String.format(Locale.US, "%.1f", stats.second)}MB"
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
                    // 0. 个人账号：登录 / 绑定 QQ（1:1 对齐 iOS 15+ 棋牌室与车队联机账号）
                    PowerCard("🪙 登录 / 绑定 QQ 账号（棋牌室 · 车队 · 群金币）") {
                        val qqUid by QQCoinBinder.qqUid.collectAsState()
                        val qqToken by QQCoinBinder.qqToken.collectAsState()
                        val qqCoins by QQCoinBinder.coins.collectAsState()
                        val isBound = qqUid.isNotEmpty() && qqToken.isNotEmpty()
                        var openBindDialog by remember { mutableStateOf(false) }
                        val qqScope = rememberCoroutineScope()
                        LaunchedEffect(Unit) {
                            QQCoinBinder.init(context)
                            if (isBound) QQCoinBinder.refreshCoins(context)
                        }
                        Text(
                            if (isBound) "✅ 已绑定 QQ：$qqUid · 当前群金币：$qqCoins 🪙"
                            else "未绑定 QQ 账号；远程服务器棋牌联机、车队云端房与群金币结算需要先绑定 QQ。",
                            color = if (isBound) PwrGreen else Color.White.copy(alpha = 0.78f),
                            fontSize = 11.5.sp,
                            fontWeight = if (isBound) FontWeight.Bold else FontWeight.Normal
                        )
                        Spacer(Modifier.height(6.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = { openBindDialog = true },
                                colors = ButtonDefaults.buttonColors(containerColor = PwrGold)
                            ) {
                                Text(
                                    if (isBound) "⚙️ 管理 / 切换 QQ" else "🪙 立即登录绑定 QQ",
                                    color = Color.Black,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Black
                                )
                            }
                            if (isBound) {
                                OutlinedButton(
                                    onClick = { qqScope.launch { QQCoinBinder.refreshCoins(context, manual = true) } }
                                ) { Text("刷新金币", color = PwrGold, fontSize = 12.sp) }
                                OutlinedButton(
                                    onClick = { QQCoinBinder.unbind(context) }
                                ) { Text("解绑", color = Color(0xFFFF6B6B), fontSize = 12.sp) }
                            }
                        }
                        if (openBindDialog) {
                            KOnQQBindDialog(onDismiss = { openBindDialog = false })
                        }
                    }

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
                                    var ctx: android.content.Context? = context
                                    var act: Activity? = null
                                    while (ctx is android.content.ContextWrapper) {
                                        if (ctx is Activity) { act = ctx; break }
                                        ctx = ctx.baseContext
                                    }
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

// ============================================================================
// 统一「登录 / 绑定 QQ」高可见度胶囊按键 + 完整绑定/解绑/底注/刷新弹窗 (1:1 对齐 iOS 15+)
// ============================================================================
@Composable
fun KOnQQBindPillButton(
    compact: Boolean = false
) {
    val context = LocalContext.current
    remember(context) { QQCoinBinder.init(context); true }
    val qqUid by QQCoinBinder.qqUid.collectAsState()
    val qqToken by QQCoinBinder.qqToken.collectAsState()
    val qqCoins by QQCoinBinder.coins.collectAsState()
    val isBoundFlow by QQCoinBinder.isBoundFlow.collectAsState()
    val isBound = isBoundFlow || (qqUid.isNotEmpty() && qqToken.isNotEmpty())
    var showBindDialog by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        QQCoinBinder.init(context)
        if (QQCoinBinder.isBound) QQCoinBinder.refreshCoins(context)
    }

    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(if (compact) 14.dp else 8.dp))
            .background(if (isBound) Color(0xFFE0B861) else Color(0xFFF59E0B))
            .border(1.dp, Color.White.copy(alpha = 0.55f), RoundedCornerShape(if (compact) 14.dp else 8.dp))
            .clickable { showBindDialog = true }
            .padding(horizontal = if (compact) 8.dp else 8.dp, vertical = if (compact) 5.dp else 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        Text(
            text = when {
                isBound -> "🪙 $qqCoins"
                compact -> "🪙 绑定QQ"
                else -> "🪙 登录绑定QQ"
            },
            color = Color.Black,
            fontSize = 11.sp,
            fontWeight = FontWeight.Black,
            maxLines = 1,
            softWrap = false
        )
    }

    if (showBindDialog) {
        KOnQQBindDialog(onDismiss = { showBindDialog = false })
    }
}

@Composable
fun KOnQQBindDialog(onDismiss: () -> Unit) {
    val context = LocalContext.current
    val qqScope = rememberCoroutineScope()
    val qqUid by QQCoinBinder.qqUid.collectAsState()
    val qqToken by QQCoinBinder.qqToken.collectAsState()
    val qqCoins by QQCoinBinder.coins.collectAsState()
    val anteState by QQCoinBinder.coinAnte.collectAsState()
    val qqStatus by QQCoinBinder.status.collectAsState()
    val isBusy by QQCoinBinder.isBusy.collectAsState()
    val isBound = qqUid.isNotEmpty() && qqToken.isNotEmpty()

    var qqInput by remember(qqUid) { mutableStateOf(qqUid) }
    var qqCode by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        QQCoinBinder.init(context)
        if (QQCoinBinder.isBound) {
            QQCoinBinder.refreshCoins(context, manual = false)
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = PwrBg,
        titleContentColor = Color.White,
        textContentColor = Color.White,
        title = { Text("🪙 登录 / 绑定 QQ 群金币", fontWeight = FontWeight.Black, fontSize = 16.sp, color = PwrGold) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    "仅「在线服务器联机且 ≥2 名真人」增减 QQ 群金币；金币不足将自动按练习局不扣不加。绑定后可用于放课后棋牌室与车队云端联机。",
                    fontSize = 11.5.sp,
                    color = Color.White.copy(alpha = 0.78f)
                )

                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("联机底注:", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = Color.White)
                    QQCoinBinder.VALID_ANTES.forEach { amt ->
                        val sel = anteState == amt
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (sel) Color(0xFFF59E0B) else Color.White.copy(alpha = 0.14f))
                                .clickable {
                                    QQCoinBinder.setAnte(context, amt)
                                    runCatching {
                                        val mgr = HTTNaviApp.instance.audioPlayerManager
                                        mgr.doudizhuEngine.setAnteIfLobbyAuthority(amt)
                                        mgr.mahjongEngine.setAnteIfLobbyAuthority(amt)
                                    }
                                }
                                .padding(horizontal = 8.dp, vertical = 5.dp)
                        ) {
                            Text(
                                "${amt}金币",
                                color = if (sel) Color.Black else Color.White,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }

                if (isBound) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(Color(0xFF14532D).copy(alpha = 0.65f))
                            .border(1.dp, PwrGreen.copy(alpha = 0.6f), RoundedCornerShape(10.dp))
                            .padding(horizontal = 10.dp, vertical = 8.dp)
                    ) {
                        Text(
                            "✅ 已绑定 QQ：$qqUid · 当前群金币：$qqCoins 🪙",
                            fontSize = 12.sp,
                            color = PwrGold,
                            fontWeight = FontWeight.Black
                        )
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = qqInput,
                        onValueChange = { v -> qqInput = v.filter { it.isDigit() }.take(13) },
                        label = { Text("输入 QQ 号", fontSize = 11.sp) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.weight(1f),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.White,
                            unfocusedTextColor = Color.White,
                            focusedBorderColor = PwrGold,
                            unfocusedBorderColor = Color.White.copy(alpha = 0.35f)
                        )
                    )
                    Button(
                        onClick = { qqScope.launch { QQCoinBinder.requestCode(qqInput) } },
                        enabled = !isBusy,
                        colors = ButtonDefaults.buttonColors(containerColor = PwrBlue),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp)
                    ) {
                        Text("发验证码", color = Color.Black, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = qqCode,
                        onValueChange = { v -> qqCode = v.filter { it.isDigit() }.take(8) },
                        label = { Text("6位机器人私聊验证码", fontSize = 11.sp) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.weight(1f),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedTextColor = Color.White,
                            unfocusedTextColor = Color.White,
                            focusedBorderColor = PwrGreen,
                            unfocusedBorderColor = Color.White.copy(alpha = 0.35f)
                        )
                    )
                    Button(
                        onClick = {
                            qqScope.launch {
                                if (QQCoinBinder.verifyCode(context, qqInput, qqCode)) {
                                    qqCode = ""
                                    onDismiss()
                                }
                            }
                        },
                        enabled = !isBusy,
                        colors = ButtonDefaults.buttonColors(containerColor = PwrGreen),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp)
                    ) {
                        Text("确认绑定", color = Color.Black, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                    }
                }

                if (qqStatus.isNotEmpty()) {
                    Text(qqStatus, fontSize = 11.5.sp, color = PwrGold, fontWeight = FontWeight.Bold)
                }

                if (isBound) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { qqScope.launch { QQCoinBinder.refreshCoins(context, manual = true) } },
                            enabled = !isBusy,
                            modifier = Modifier.weight(1f)
                        ) { Text("🔄 刷新金币", color = PwrGold, fontSize = 11.5.sp, fontWeight = FontWeight.Bold) }
                        OutlinedButton(
                            onClick = { QQCoinBinder.unbind(context) },
                            enabled = !isBusy,
                            modifier = Modifier.weight(1f)
                        ) { Text("解除绑定", color = Color(0xFFFF6B6B), fontSize = 11.5.sp, fontWeight = FontWeight.Bold) }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("关闭", color = Color.White, fontWeight = FontWeight.Bold)
            }
        }
    )
}
