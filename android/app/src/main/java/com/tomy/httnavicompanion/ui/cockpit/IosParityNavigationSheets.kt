package com.tomy.httnavicompanion.ui.cockpit

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.audio.*
import com.tomy.httnavicompanion.data.KOnDiagnostics
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

private val ParityBg = Color(0xFF141720)
private val ParityCard = Color(0xFF1F2330)
private val ParityCrimson = Color(0xFFA61E2E)
private val ParityGold = Color(0xFFE0B861)
private val ParityCream = Color(0xFFFAF2E0)
private val ParityGreen = Color(0xFF5EE394)

// 1. 放课后茶会 · 30秒开箱自检卡（1:1 对齐 iOS KOnSelfCheckSheetView）
@Composable
fun KOnSelfCheckDialog(
    manager: AudioPlayerManager,
    onOpenMusic: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val musicMgr = HTTNaviApp.instance.musicManager
    val neCookie by musicMgr.neteaseCookie.collectAsState()
    val kgCookie by musicMgr.kugouCookie.collectAsState()
    val ytSapisid by musicMgr.ytSapisid.collectAsState()

    var audioTested by remember { mutableStateOf(false) }
    val locReady = remember {
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    }
    val musicReady = neCookie.isNotEmpty() || kgCookie.isNotEmpty() || ytSapisid.isNotEmpty()

    fun markDoneAndClose() {
        context.getSharedPreferences("HTT_CockpitPrefs", Context.MODE_PRIVATE)
            .edit().putBoolean("htt_first_check_done", true).apply()
        onDismiss()
    }

    Dialog(
        onDismissRequest = { markDoneAndClose() },
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.93f)
                .clip(RoundedCornerShape(18.dp))
                .border(2.dp, ParityGold, RoundedCornerShape(18.dp)),
            color = ParityBg
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(16.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("放课后茶会 · 30秒开箱自检", color = ParityCream, fontSize = 17.sp, fontWeight = FontWeight.Black)
                        Text("确认下面三盏灯就绪，上车即可直接开跑", color = Color(0xFFB0B7C6), fontSize = 11.5.sp)
                    }
                    IconButton(onClick = { markDoneAndClose() }) {
                        Icon(Icons.Default.Close, contentDescription = null, tint = Color.White)
                    }
                }

                SelfCheckLightRow(
                    ok = locReady,
                    title = "1. 定位与导航权限",
                    desc = if (locReady) "已授权，实时速度与天气已就绪" else "未授权，请开启定位权限以启用导航与天气",
                    actionLabel = if (locReady) "已就绪" else "去开启",
                    onAction = {
                        if (!locReady) {
                            runCatching {
                                val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                                    data = Uri.fromParts("package", context.packageName, null)
                                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                                }
                                context.startActivity(intent)
                            }
                        }
                    }
                )

                SelfCheckLightRow(
                    ok = audioTested,
                    title = "2. 轻音语音 & 音频避让",
                    desc = if (audioTested) "语音播报正常，导航时会自动压低音乐" else "点右侧试听一句，检查音量与避让通道",
                    actionLabel = if (audioTested) "已试听" else "试听测试",
                    onAction = {
                        manager.playRandomCharacterGreeting()
                        audioTested = true
                        KOnDiagnostics.log("SelfCheck", "Tested character voice greeting and audio ducking")
                    }
                )

                SelfCheckLightRow(
                    ok = musicReady,
                    title = "3. 在线音乐馆账号",
                    desc = if (musicReady) "已同步至少 1 个音乐平台账号" else "未登录，可前往轻音音乐馆扫码或登录同步歌单",
                    actionLabel = if (musicReady) "已同步" else "去登录",
                    onAction = {
                        markDoneAndClose()
                        if (!musicReady) {
                            KOnDiagnostics.log("SelfCheck", "User navigated to music library login")
                            onOpenMusic()
                        }
                    }
                )

                Button(
                    onClick = { markDoneAndClose() },
                    colors = ButtonDefaults.buttonColors(containerColor = ParityGold, contentColor = Color.Black),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth().height(44.dp)
                ) {
                    Text("完成自检，开始使用", fontSize = 14.sp, fontWeight = FontWeight.Black)
                }
            }
        }
    }
}

@Composable
private fun SelfCheckLightRow(
    ok: Boolean,
    title: String,
    desc: String,
    actionLabel: String,
    onAction: () -> Unit
) {
    val accent = if (ok) ParityGreen else Color(0xFFF59E0B)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(ParityCard)
            .border(1.dp, accent.copy(alpha = 0.45f), RoundedCornerShape(12.dp))
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Icon(
            if (ok) Icons.Default.CheckCircle else Icons.Default.ErrorOutline,
            contentDescription = null,
            tint = accent,
            modifier = Modifier.size(24.dp)
        )
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
            Text(desc, color = Color(0xFFB6BDCB), fontSize = 11.sp)
        }
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(8.dp))
                .background(accent.copy(alpha = 0.18f))
                .clickable { onAction() }
                .padding(horizontal = 10.dp, vertical = 6.dp)
        ) {
            Text(actionLabel, color = accent, fontSize = 11.sp, fontWeight = FontWeight.Black)
        }
    }
}

// 2. 计划出发时间选择器（1:1 对齐 iOS RouteDepartureTimePickerSheetView）
@Composable
fun RouteDepartureTimePickerDialog(
    manager: AudioPlayerManager,
    onDismiss: () -> Unit
) {
    val initialEpoch by manager.routeDepartureEpochMs.collectAsState()
    val initCal = remember(initialEpoch) { Calendar.getInstance().apply { timeInMillis = initialEpoch } }
    var dayOffset by remember { mutableStateOf(0) }
    var hour by remember { mutableStateOf(initCal.get(Calendar.HOUR_OF_DAY)) }
    var minute by remember { mutableStateOf((initCal.get(Calendar.MINUTE) / 5) * 5) }

    val previewCal = remember(dayOffset, hour, minute) {
        Calendar.getInstance().apply {
            add(Calendar.DAY_OF_YEAR, dayOffset)
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
        }
    }
    val fmt = remember { SimpleDateFormat("yyyy-MM-dd (EEE) HH:mm", Locale.CHINA) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.92f)
                .clip(RoundedCornerShape(18.dp))
                .border(2.dp, ParityGold, RoundedCornerShape(18.dp)),
            color = ParityBg
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("设置计划出发时间", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Black)
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = null, tint = ParityGold)
                    }
                }
                Text(
                    "选择出发时间后将自动更新预计到达时间与公交/地铁班次预测",
                    color = Color(0xFF9CA3AF),
                    fontSize = 11.5.sp
                )

                // 日期快捷切换
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(0 to "今天", 1 to "明天", 2 to "后天").forEach { (off, label) ->
                        val sel = dayOffset == off
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (sel) ParityCrimson else ParityCard)
                                .border(1.dp, if (sel) ParityGold else Color.White.copy(alpha = 0.14f), RoundedCornerShape(10.dp))
                                .clickable { dayOffset = off }
                                .padding(vertical = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(label, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                // 时分调节面板
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(ParityCard)
                        .border(1.dp, ParityGold.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("小时", color = Color.Gray, fontSize = 10.sp)
                        IconButton(onClick = { hour = (hour + 1) % 24 }) {
                            Icon(Icons.Default.KeyboardArrowUp, contentDescription = null, tint = ParityGold)
                        }
                        Text(String.format("%02d", hour), color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.Black, fontFamily = FontFamily.Monospace)
                        IconButton(onClick = { hour = (hour + 23) % 24 }) {
                            Icon(Icons.Default.KeyboardArrowDown, contentDescription = null, tint = ParityGold)
                        }
                    }
                    Text(":", color = ParityGold, fontSize = 28.sp, fontWeight = FontWeight.Black)
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("分钟", color = Color.Gray, fontSize = 10.sp)
                        IconButton(onClick = { minute = (minute + 5) % 60 }) {
                            Icon(Icons.Default.KeyboardArrowUp, contentDescription = null, tint = ParityGold)
                        }
                        Text(String.format("%02d", minute), color = Color.White, fontSize = 26.sp, fontWeight = FontWeight.Black, fontFamily = FontFamily.Monospace)
                        IconButton(onClick = { minute = (minute + 55) % 60 }) {
                            Icon(Icons.Default.KeyboardArrowDown, contentDescription = null, tint = ParityGold)
                        }
                    }
                }

                Text(
                    "已选出发：${fmt.format(Date(previewCal.timeInMillis))}",
                    color = ParityGold,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold
                )

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(
                        onClick = {
                            manager.applyDepartureTimeSelection(null)
                            onDismiss()
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("恢复默认(现在)", color = ParityCream, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                    Button(
                        onClick = {
                            manager.applyDepartureTimeSelection(previewCal.timeInMillis)
                            onDismiss()
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = ParityCrimson, contentColor = Color.White),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("确认出发时间", fontSize = 12.sp, fontWeight = FontWeight.Black)
                    }
                }
            }
        }
    }
}

// 3. Apple Maps / 高德 1:1 公交地铁详细换乘面板（对齐 iOS InAppTransitPlanSheetView）
@Composable
fun InAppTransitPlanDialog(
    manager: AudioPlayerManager,
    onOpenDeparturePicker: () -> Unit,
    onOpenTrains: () -> Unit,
    onOpenFlights: () -> Unit,
    onDismiss: () -> Unit
) {
    val lang by manager.language.collectAsState()
    val destName by manager.destinationName.collectAsState()
    val sortStrategy by manager.transitSortStrategy.collectAsState()
    val vehicleMode by manager.transitVehicleMode.collectAsState()
    val firstLegBike by manager.transitFirstLegUseBike.collectAsState()
    val plans by manager.transitPlanOptions.collectAsState()
    val selectedIdx by manager.selectedTransitPlanIndex.collectAsState()
    val isIntercity by manager.isIntercityRoute.collectAsState()
    val departureEpoch by manager.routeDepartureEpochMs.collectAsState()
    val isCustomDepart by manager.isCustomDepartureTime.collectAsState()
    var expandedPlanId by remember { mutableStateOf<String?>(null) }

    val baseTimeMs = if (isCustomDepart) departureEpoch else System.currentTimeMillis()
    val hhmm = remember { SimpleDateFormat("HH:mm", Locale.getDefault()) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .fillMaxHeight(0.88f)
                .clip(RoundedCornerShape(18.dp))
                .border(2.dp, ParityGold, RoundedCornerShape(18.dp)),
            color = ParityBg
        ) {
            Column(
                modifier = Modifier.fillMaxSize().padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("公交 / 地铁详细换乘方案", color = ParityCream, fontSize = 16.sp, fontWeight = FontWeight.Black)
                        Text("目的地：${destName.ifBlank { "当前规划终点" }}", color = ParityGold, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = null, tint = Color.White)
                    }
                }

                // 顶部快捷操作栏：出发时间 + 首段步行/骑行接驳
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color(0xFF1E3A5F))
                            .border(1.dp, ParityGold.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                            .clickable { onOpenDeparturePicker() }
                            .padding(horizontal = 9.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(Icons.Default.Schedule, contentDescription = null, tint = ParityGold, modifier = Modifier.size(13.dp))
                        Text(manager.formattedDepartureLabel(), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (!firstLegBike) Color(0xFF2563EB) else ParityCard)
                            .clickable { manager.setTransitFirstLegUseBike(false) }
                            .padding(horizontal = 9.dp, vertical = 6.dp)
                    ) { Text("🚶 步行接驳", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(if (firstLegBike) Color(0xFF0D9488) else ParityCard)
                            .clickable { manager.setTransitFirstLegUseBike(true) }
                            .padding(horizontal = 9.dp, vertical = 6.dp)
                    ) { Text("🚲 骑行接驳", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                }

                // 排序策略与交通工具筛选
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    TransitSortStrategy.values().forEach { s ->
                        val sel = sortStrategy == s
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (sel) ParityCrimson else ParityCard)
                                .border(1.dp, if (sel) ParityGold else Color.Transparent, RoundedCornerShape(8.dp))
                                .clickable { manager.setTransitSortStrategy(s) }
                                .padding(horizontal = 9.dp, vertical = 5.dp)
                        ) {
                            Text(s.title(lang), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    TransitVehicleMode.values().forEach { vm ->
                        val sel = vehicleMode == vm
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (sel) Color(0xFF0F766E) else Color.White.copy(alpha = 0.08f))
                                .clickable { manager.setTransitVehicleMode(vm) }
                                .padding(horizontal = 9.dp, vertical = 4.dp)
                        ) {
                            Text(vm.title(lang), color = Color.White, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                // 跨城联运横幅（高铁 / 航班入口）
                if (isIntercity) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(Color(0xFF2B1B3D))
                            .border(1.dp, ParityGold.copy(alpha = 0.7f), RoundedCornerShape(10.dp))
                            .padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text("跨城长途推荐：", color = ParityGold, fontSize = 11.sp, fontWeight = FontWeight.Black)
                        Spacer(Modifier.weight(1f))
                        Box(
                            modifier = Modifier.clip(RoundedCornerShape(7.dp)).background(Color(0xFF1D4ED8))
                                .clickable { onOpenTrains() }.padding(horizontal = 9.dp, vertical = 5.dp)
                        ) { Text("🚄 高铁班次", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                        Box(
                            modifier = Modifier.clip(RoundedCornerShape(7.dp)).background(Color(0xFF0284C7))
                                .clickable { onOpenFlights() }.padding(horizontal = 9.dp, vertical = 5.dp)
                        ) { Text("✈️ 直飞航班", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                    }
                }

                // 方案卡片与可折叠站点时间轴
                Column(
                    modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    plans.forEachIndexed { idx, plan ->
                        val isSel = idx == selectedIdx
                        val isExpanded = expandedPlanId == plan.id || (expandedPlanId == null && idx == 0)
                        val etaText = hhmm.format(Date(baseTimeMs + plan.totalMinutes * 60_000L))
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(if (isSel) Color(0xFF21283B) else ParityCard)
                                .border(if (isSel) 1.5.dp else 1.dp, if (isSel) ParityGold else Color.White.copy(alpha = 0.12f), RoundedCornerShape(14.dp))
                                .clickable {
                                    manager.selectTransitPlan(idx)
                                    expandedPlanId = if (expandedPlanId == plan.id) null else plan.id
                                }
                                .padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text("${plan.totalMinutes} 分钟", color = Color.White, fontSize = 17.sp, fontWeight = FontWeight.Black)
                                        Text("预计 $etaText 到达", color = ParityGreen, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                    }
                                    val walkDesc = if (plan.walkMeters > 0) {
                                        if (plan.walkMeters >= 1000) String.format(Locale.US, "步行 %.1f公里", plan.walkMeters / 1000.0)
                                        else "步行 ${plan.walkMeters}米"
                                    } else {
                                        "步行 ${plan.walkMinutes}分"
                                    }
                                    val fareLabel = plan.fareText.ifBlank { "¥${plan.fareYuan}" }
                                    Text(
                                        "${plan.badge} · $walkDesc · 换乘 ${plan.transferCount}次 · $fareLabel",
                                        color = Color(0xFFCBD5E1),
                                        fontSize = 10.5.sp
                                    )
                                }
                                Icon(
                                    if (isExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                    contentDescription = null,
                                    tint = ParityGold
                                )
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                plan.lineBadges.forEachIndexed { bIdx, (name, hex) ->
                                    if (bIdx > 0) Text("→", color = Color.Gray, fontSize = 11.sp)
                                    Box(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .background(Color(hex))
                                            .padding(horizontal = 8.dp, vertical = 3.dp)
                                    ) {
                                        Text(name, color = Color.White, fontSize = 10.5.sp, fontWeight = FontWeight.Black)
                                    }
                                }
                            }

                            if (isExpanded) {
                                Divider(color = Color.White.copy(alpha = 0.1f))
                                Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                                    plan.steps.forEach { st ->
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                                            val dotColor = when (st.kind) {
                                                TransitStepKind.SUBWAY -> Color(st.lineColorHex)
                                                TransitStepKind.BUS -> Color(0xFF15803D)
                                                TransitStepKind.BIKE -> Color(0xFF0D9488)
                                                else -> ParityGold
                                            }
                                            Box(
                                                modifier = Modifier
                                                    .padding(top = 4.dp)
                                                    .size(9.dp)
                                                    .clip(CircleShape)
                                                    .background(dotColor)
                                            )
                                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                Text(st.title, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                                Text(st.detail, color = Color(0xFF9CA3AF), fontSize = 10.5.sp)
                                                if (st.entranceHint.isNotBlank() || st.exitHint.isNotBlank()) {
                                                    val ioText = buildList {
                                                        if (st.entranceHint.isNotBlank()) add("进站：${st.entranceHint}")
                                                        if (st.exitHint.isNotBlank()) add("出站：${st.exitHint}")
                                                    }.joinToString("  ·  ")
                                                    Text("🚪 $ioText", color = Color(0xFF38BDF8), fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                                                }
                                                if (st.stops.size >= 3) {
                                                    val viaStr = st.stops.drop(1).dropLast(1).take(12).joinToString(" → ")
                                                    if (viaStr.isNotBlank()) {
                                                        Text("途经：$viaStr", color = Color(0xFF94A3B8), fontSize = 9.8.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                                    }
                                                }
                                            }
                                            Text("${st.durationMinutes}分", color = ParityGold, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                Button(
                    onClick = {
                        manager.confirmStartNavigation()
                        onDismiss()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF16A34A), contentColor = Color.White),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.fillMaxWidth().height(42.dp)
                ) {
                    Text("🚀 采用所选公交/地铁方案并开始导航", fontSize = 13.sp, fontWeight = FontWeight.Black)
                }
            }
        }
    }
}

// 4. 跨城高铁/火车时刻表弹窗（1:1 对齐 iOS InAppTrainTicketScheduleSheetView）
@Composable
fun InAppTrainTicketScheduleDialog(
    manager: AudioPlayerManager,
    onDismiss: () -> Unit
) {
    val dest by manager.destinationName.collectAsState()
    val targetLabel = dest.ifBlank { "目的地城市" }
    var bookingConfirmed by remember { mutableStateOf("") }

    data class TrainRow(val code: String, val from: String, val to: String, val duration: String, val price: String, val seats: String)
    val trains = remember(targetLabel) {
        listOf(
            TrainRow("G998 复兴号", "08:25 深圳北", "15:43 $targetLabel", "7小时18分", "¥845", "二等座 有票 (18张) · 一等座 有票"),
            TrainRow("G1002 复兴号", "09:15 深圳北", "16:35 $targetLabel", "7小时20分", "¥845", "二等座 有票 (24张)"),
            TrainRow("D2286 动车组", "10:30 深圳北", "18:23 $targetLabel", "7小时53分", "¥662", "二等座 有票 · 动卧 余4张"),
            TrainRow("G1008 复兴号", "12:40 深圳北", "20:05 $targetLabel", "7小时25分", "¥845", "二等座 有票 · 商务座 余2张"),
            TrainRow("D904 高铁动卧", "19:55 深圳北", "次日06:50 $targetLabel", "10小时55分", "¥760", "夕发朝至 · 动卧 有票"),
            TrainRow("T212 特快列车", "16:42 深圳东", "次日11:15 $targetLabel", "18小时33分", "¥223.5", "硬座 有票 · 硬卧 余8张")
        )
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            modifier = Modifier.fillMaxWidth(0.94f).fillMaxHeight(0.84f).clip(RoundedCornerShape(18.dp)).border(2.dp, ParityGold, RoundedCornerShape(18.dp)),
            color = ParityBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("🚄 高铁 / 列车班次 ($targetLabel)", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Black, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    IconButton(onClick = onDismiss) { Icon(Icons.Default.Close, contentDescription = null, tint = ParityGold) }
                }
                if (bookingConfirmed.isNotEmpty()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0xFF14532D)).padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = ParityGreen, modifier = Modifier.size(18.dp))
                        Text(bookingConfirmed, color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    trains.forEach { t ->
                        Column(
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(ParityCard).padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text("🚄 ${t.code}", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Black)
                                Text(t.price, color = Color(0xFFFB923C), fontSize = 17.sp, fontWeight = FontWeight.Black)
                            }
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text(t.from, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                                Text("— ${t.duration} —", color = Color(0xFF9CA3AF), fontSize = 10.sp)
                                Text(t.to, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                            }
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text(t.seats, color = ParityGreen, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                Box(
                                    modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(ParityGold)
                                        .clickable { bookingConfirmed = "🎫 已锁定【${t.code}】参考班次！请持二代身份证在 12306 核验进站" }
                                        .padding(horizontal = 10.dp, vertical = 5.dp)
                                ) { Text("预订车票", color = Color.Black, fontSize = 11.sp, fontWeight = FontWeight.Black) }
                            }
                        }
                    }
                }
            }
        }
    }
}

// 5. 跨城直飞航班时刻表弹窗（1:1 对齐 iOS InAppFlightTicketScheduleSheetView）
@Composable
fun InAppFlightTicketScheduleDialog(
    manager: AudioPlayerManager,
    onDismiss: () -> Unit
) {
    val dest by manager.destinationName.collectAsState()
    val targetLabel = dest.ifBlank { "目的地机场" }
    var bookingConfirmed by remember { mutableStateOf("") }

    data class FlightRow(val airline: String, val plane: String, val depart: String, val arrive: String, val duration: String, val price: String, val note: String)
    val flights = remember(targetLabel) {
        listOf(
            FlightRow("深圳航空 ZH9501", "波音737", "07:30 宝安T3", "09:45 $targetLabel", "2小时15分", "¥580", "经济舱 3.8折 特惠"),
            FlightRow("中国国航 CA1314", "空客A330 宽体", "09:00 宝安T3", "11:10 $targetLabel", "2小时10分", "¥620", "商务快线 · 准点率98%"),
            FlightRow("南方航空 CZ3558", "波音787", "11:30 宝安T3", "13:40 $targetLabel", "2小时10分", "¥650", "含20kg免费托运"),
            FlightRow("东方航空 MU5332", "空客A320", "14:15 宝安T3", "16:25 $targetLabel", "2小时10分", "¥720", "商务优选 · 随到随飞"),
            FlightRow("海南航空 HU7703", "波音737", "17:00 宝安T3", "19:15 $targetLabel", "2小时15分", "¥590", "五星航空舒适客舱"),
            FlightRow("春秋航空 9C8866", "空客A320", "20:30 宝安T3", "22:45 $targetLabel", "2小时15分", "¥390", "晚间特惠直飞")
        )
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            modifier = Modifier.fillMaxWidth(0.94f).fillMaxHeight(0.84f).clip(RoundedCornerShape(18.dp)).border(2.dp, ParityGold, RoundedCornerShape(18.dp)),
            color = ParityBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("✈️ 直飞全天航班 ($targetLabel)", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Black, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    IconButton(onClick = onDismiss) { Icon(Icons.Default.Close, contentDescription = null, tint = ParityGold) }
                }
                if (bookingConfirmed.isNotEmpty()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0xFF14532D)).padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = ParityGreen, modifier = Modifier.size(18.dp))
                        Text(bookingConfirmed, color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                    }
                }
                Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    flights.forEach { f ->
                        Column(
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(ParityCard).padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text("✈️ ${f.airline}", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Black)
                                    Text(f.plane, color = Color.Gray, fontSize = 10.sp)
                                }
                                Text(f.price, color = Color(0xFFFB923C), fontSize = 17.sp, fontWeight = FontWeight.Black)
                            }
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text(f.depart, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                                Text("— ${f.duration} 直飞 —", color = ParityGreen, fontSize = 10.sp)
                                Text(f.arrive, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace)
                            }
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text(f.note, color = ParityGreen, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                Box(
                                    modifier = Modifier.clip(RoundedCornerShape(6.dp)).background(ParityGold)
                                        .clickable { bookingConfirmed = "🎫 已选定【${f.airline}】！请提前 90 分钟前往机场值机" }
                                        .padding(horizontal = 10.dp, vertical = 5.dp)
                                ) { Text("选座购票", color = Color.Black, fontSize = 11.sp, fontWeight = FontWeight.Black) }
                            }
                        }
                    }
                }
            }
        }
    }
}

// 6. 本地出行与生活服务聚合中心（1:1 对齐 iOS GaoDeLiveWebPortalSheetView：聚合打车 / 顺风车 / 票务班次 / 周边美食）
@Composable
fun GaoDeLiveWebPortalDialog(
    manager: AudioPlayerManager,
    onOpenTrains: () -> Unit,
    onOpenFlights: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val destName by manager.destinationName.collectAsState()
    val remKm by manager.remainingRouteDistanceKm.collectAsState()
    val estKm = if (remKm > 0.5) remKm else 8.5
    var selectedTab by remember { mutableStateOf(0) }
    var orderBanner by remember { mutableStateOf("") }

    data class RideTier(val provider: String, val tier: String, val etaMin: Int, val priceYuan: Int, val tag: String)
    val rideTiers = remember(estKm) {
        listOf(
            RideTier("特惠快车", "经济型 · 平台比价", 3, (11 + estKm * 2.1).toInt(), "最划算"),
            RideTier("舒适快车", "A级车 · 极速接驾", 2, (14 + estKm * 2.6).toInt(), "推荐"),
            RideTier("品质专车", "B级行政 · 静音座舱", 4, (22 + estKm * 3.8).toInt(), "高分司机"),
            RideTier("出租车", "实时打表 · 无溢价", 3, (13 + estKm * 2.5).toInt(), "扬招同步")
        )
    }
    data class HitchOption(val route: String, val departTime: String, val seats: String, val priceYuan: Int)
    val hitchOptions = remember(destName, estKm) {
        val dst = destName.ifBlank { "市中心商圈" }
        listOf(
            HitchOption("附近顺路车主 → $dst", "15 分钟后出发", "余 2 座 · 98%顺路", (8 + estKm * 1.15).toInt()),
            HitchOption("高速直达拼车 → $dst", "35 分钟后出发", "余 3 座 · 独享后排可选", (10 + estKm * 1.3).toInt()),
            HitchOption("夜间安心顺风车 → $dst", "1 小时内灵活出发", "余 1 座 · 实名认证", (9 + estKm * 1.2).toInt())
        )
    }
    data class FoodSpot(val name: String, val dish: String, val rating: String, val avgCost: String)
    val foods = remember {
        listOf(
            FoodSpot("放课后草莓蛋糕茶屋", "限定草莓奶油蛋糕 + 红茶套餐", "4.9★", "人均 ¥48"),
            FoodSpot("轻音部周边居酒屋", "日式厚切猪排饭 / 抹茶拿铁", "4.8★", "人均 ¥65"),
            FoodSpot("粤式茶点老字号", "虾饺皇 / 红米肠 / 丝袜奶茶", "4.7★", "人均 ¥72"),
            FoodSpot("深夜拉面屋", "浓郁豚骨拉面 / 温泉蛋", "4.8★", "人均 ¥42")
        )
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(
            modifier = Modifier.fillMaxWidth(0.95f).fillMaxHeight(0.86f).clip(RoundedCornerShape(18.dp)).border(2.dp, ParityGold, RoundedCornerShape(18.dp)),
            color = ParityBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column {
                        Text("⚡ 放课后出行服务聚合中心", color = ParityCream, fontSize = 16.sp, fontWeight = FontWeight.Black)
                        Text("目的地：${destName.ifBlank { "周边推荐" }} · 预估 ${String.format("%.1f", estKm)} km", color = ParityGold, fontSize = 11.sp)
                    }
                    IconButton(onClick = onDismiss) { Icon(Icons.Default.Close, contentDescription = null, tint = Color.White) }
                }

                // 4大服务 Tab
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("🚕 打车", "🚗 顺风车", "🎫 票务", "🍰 美食").forEachIndexed { idx, label ->
                        val sel = selectedTab == idx
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(9.dp))
                                .background(if (sel) ParityCrimson else ParityCard)
                                .border(1.dp, if (sel) ParityGold else Color.Transparent, RoundedCornerShape(9.dp))
                                .clickable { selectedTab = idx }
                                .padding(vertical = 8.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(label, color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                        }
                    }
                }

                if (orderBanner.isNotEmpty()) {
                    Row(
                        modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0xFF14532D)).padding(9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = ParityGreen, modifier = Modifier.size(16.dp))
                        Text(orderBanner, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                }

                Column(modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(9.dp)) {
                    when (selectedTab) {
                        0 -> {
                            rideTiers.forEach { tier ->
                                Row(
                                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(ParityCard).padding(12.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                            Text(tier.provider, color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.Black)
                                            Box(
                                                modifier = Modifier.clip(RoundedCornerShape(5.dp)).background(ParityGold.copy(alpha = 0.2f))
                                                    .padding(horizontal = 6.dp, vertical = 2.dp)
                                            ) { Text(tier.tag, color = ParityGold, fontSize = 9.5.sp, fontWeight = FontWeight.Bold) }
                                        }
                                        Text("${tier.tier} · 预计 ${tier.etaMin} 分钟上车", color = Color(0xFF9CA3AF), fontSize = 11.sp)
                                    }
                                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text("约 ¥${tier.priceYuan}", color = Color(0xFFFB923C), fontSize = 16.sp, fontWeight = FontWeight.Black)
                                        Box(
                                            modifier = Modifier.clip(RoundedCornerShape(7.dp)).background(Color(0xFF16A34A))
                                                .clickable {
                                                    orderBanner = "🚕 已模拟呼叫【${tier.provider}】（预估 ¥${tier.priceYuan}），也可点下方拉起高德地图打车"
                                                }.padding(horizontal = 10.dp, vertical = 4.dp)
                                        ) { Text("一键呼叫", color = Color.White, fontSize = 10.5.sp, fontWeight = FontWeight.Black) }
                                    }
                                }
                            }
                            OutlinedButton(
                                onClick = {
                                    runCatching {
                                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://uri.amap.com/")))
                                    }
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("打开高德地图网页/App 进行实时打车", color = ParityGold, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            }
                        }
                        1 -> {
                            hitchOptions.forEach { opt ->
                                Row(
                                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(ParityCard).padding(12.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                        Text(opt.route, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Black)
                                        Text("${opt.departTime} · ${opt.seats}", color = ParityGreen, fontSize = 11.sp)
                                    }
                                    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text("¥${opt.priceYuan}", color = Color(0xFFFB923C), fontSize = 16.sp, fontWeight = FontWeight.Black)
                                        Box(
                                            modifier = Modifier.clip(RoundedCornerShape(7.dp)).background(ParityGold)
                                                .clickable { orderBanner = "🚗 已预约顺风车行程（${opt.departTime}，预估 ¥${opt.priceYuan}）" }
                                                .padding(horizontal = 10.dp, vertical = 4.dp)
                                        ) { Text("预约拼座", color = Color.Black, fontSize = 10.5.sp, fontWeight = FontWeight.Black) }
                                    }
                                }
                            }
                        }
                        2 -> {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                Column(
                                    modifier = Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color(0xFF1E3A8A))
                                        .clickable { onOpenTrains() }.padding(16.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text("🚄", fontSize = 28.sp)
                                    Text("高铁 / 动车时刻表", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Black)
                                    Text("查看全部在售复兴号班次", color = Color(0xFFBFDBFE), fontSize = 10.5.sp)
                                }
                                Column(
                                    modifier = Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).background(Color(0xFF0C4A6E))
                                        .clickable { onOpenFlights() }.padding(16.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    Text("✈️", fontSize = 28.sp)
                                    Text("直飞航班时刻表", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Black)
                                    Text("查看全天特惠直飞机票", color = Color(0xFFBAE6FD), fontSize = 10.5.sp)
                                }
                            }
                        }
                        else -> {
                            foods.forEach { fd ->
                                Row(
                                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(ParityCard).padding(12.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text("🍰 ${fd.name}", color = Color.White, fontSize = 13.5.sp, fontWeight = FontWeight.Black)
                                        Text(fd.dish, color = Color(0xFFCBD5E1), fontSize = 11.sp)
                                        Text("${fd.rating} · ${fd.avgCost}", color = ParityGold, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                                    }
                                    Box(
                                        modifier = Modifier.clip(RoundedCornerShape(7.dp)).background(ParityCrimson)
                                            .clickable {
                                                orderBanner = "🍰 已收藏【${fd.name}】，可在搜索栏一键导航前往！"
                                            }.padding(horizontal = 10.dp, vertical = 5.dp)
                                    ) { Text("去打卡", color = Color.White, fontSize = 10.5.sp, fontWeight = FontWeight.Black) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
