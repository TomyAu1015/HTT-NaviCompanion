package com.tomy.httnavicompanion.ui.cockpit

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.Toast
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.zIndex
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.audio.*
import kotlinx.coroutines.launch

private val DdzBgGreen = Color(0xFF104B2C)
private val DdzCardGreen = Color(0xFF0A331D)
private val DdzGold = Color(0xFFE0B861)
private val DdzRed = Color(0xFFCC2D34)
private val DdzBlue = Color(0xFF1877F2)
private val DdzCream = Color(0xFFFAF2E0)
private val CardRedColor = Color(0xFFD91924)

@Composable
fun KOnDoudizhuSheetDialog(onDismiss: () -> Unit, embeddedInGameRoom: Boolean = false) {
    val context = LocalContext.current
    val app = HTTNaviApp.instance
    val manager = app.audioPlayerManager
    val engine = manager.doudizhuEngine
    val lang by manager.language.collectAsState()
    val allMemberFrames by manager.allMemberFrames.collectAsState()

    val phase by engine.phase.collectAsState()
    val networkMode by engine.networkMode.collectAsState()
    val serverUrl by engine.serverUrl.collectAsState()
    val directIp by engine.directConnectIp.collectAsState()
    val localIp by engine.localIpAddress.collectAsState()
    val roomCode by engine.roomCode.collectAsState()
    val nickname by engine.myNickname.collectAsState()
    val myChar by engine.myChar.collectAsState()
    val isHosting by engine.isHostingRoom.collectAsState()
    val isScanning by engine.isScanningRooms.collectAsState()
    val isServerConn by engine.isServerConnected.collectAsState()
    val isRoomAuthority by engine.isRoomAuthority.collectAsState()
    val discoveredRooms by engine.discoveredRooms.collectAsState()
    val connectedPeers by engine.connectedPeerNames.collectAsState()

    val totalRounds by engine.totalRounds.collectAsState()
    val currentRound by engine.currentRound.collectAsState()
    val ante by engine.ante.collectAsState()
    val maxMult by engine.maxMultiplier.collectAsState()
    val capLabel = QQCoinBinder.formatMultiplierCap(maxMult)
    val lastSpringLabel by engine.lastSpringLabel.collectAsState()
    val turnLimit by engine.turnTimeLimit.collectAsState()
    val turnRem by engine.turnRemainingSeconds.collectAsState()
    val allowCounter by engine.allowCardCounter.collectAsState()
    val aiDiff by engine.aiDifficulty.collectAsState()

    val seats by engine.seats.collectAsState()
    val mySeatIdx by engine.mySeatIndex.collectAsState()
    val holeCards by engine.holeCards.collectAsState()
    val selectedIds by engine.selectedCardIds.collectAsState()
    val currentTurn by engine.currentTurnSeat.collectAsState()
    val highestBid by engine.highestBid.collectAsState()
    val multiplier by engine.multiplier.collectAsState()
    val lastValidHand by engine.lastValidHand.collectAsState()
    val lastPlaySeat by engine.lastPlaySeat.collectAsState()
    val winnerSeat by engine.winnerSeat.collectAsState()
    val statusBanner by engine.statusBanner.collectAsState()
    val playedHistory by engine.playedCardsHistory.collectAsState()
    val myReady by engine.myReady.collectAsState()
    val qqCoins by QQCoinBinder.coins.collectAsState()
    val qqUid by QQCoinBinder.qqUid.collectAsState()
    val qqBoundFlow by QQCoinBinder.isBoundFlow.collectAsState()
    val qqBound = qqBoundFlow || (qqUid.isNotEmpty() && QQCoinBinder.isBound)
    val isOnlineCoins = engine.isOnlineMultiHumanCoinMatch

    fun ddzDeltaText(delta: Int): String = when {
        delta > 0 -> "+$delta 金币"
        delta < 0 -> "$delta 金币"
        else -> "0 金币"
    }

    fun ddzSeatCoinLabel(seat: DoudizhuPlayerSeat): String {
        if (seat.isAI) {
            return "🪙 1000 金币"
        }
        val bal = if (seat.seatIndex == mySeatIdx && qqBound) qqCoins else (seat.qqCoins ?: 1000)
        val delta = if (seats.count { !it.isAI } > 1) seat.sessionCoinDelta else 0
        val dTxt = if (delta == 0) "" else " (${if (delta > 0) "+$delta" else "$delta"})"
        return "🪙 $bal 金币$dTxt"
    }

    var showCardCounter by remember { mutableStateOf(true) }
    var showStandaloneExitConfirm by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        QQCoinBinder.init(context)
        launch { while (true) { QQCoinBinder.refreshCoins(context); kotlinx.coroutines.delay(12000) } }
        engine.refreshLocalIpAddress()
    }

    // Only leave room on explicit user exit confirmation, NEVER on transient lifecycle recompositions
    if (!embeddedInGameRoom) {
        DisposableEffect(Unit) {
            onDispose {
                val p = engine.phase.value
                if (p == DoudizhuGamePhase.LOBBY) {
                    engine.leaveRoomAndResetLobby()
                }
            }
        }
    }

    val contentBody: @Composable () -> Unit = {
            Column(modifier = Modifier.fillMaxSize().padding(horizontal = 8.dp, vertical = 2.dp)) {
                if (!embeddedInGameRoom) {
                // Top Bar (matches iOS 1:1)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(16.dp))
                            .background(DdzCardGreen)
                            .clickable {
                                if (phase == DoudizhuGamePhase.BIDDING || phase == DoudizhuGamePhase.PLAYING) {
                                    showStandaloneExitConfirm = true
                                } else {
                                    engine.leaveRoomAndResetLobby()
                                }
                            }
                            .padding(horizontal = 10.dp, vertical = 5.dp)
                    ) {
                        val canLeaveRoom = (phase != DoudizhuGamePhase.LOBBY || isHosting || isServerConn || connectedPeers.isNotEmpty())
                        Text(
                            if (canLeaveRoom) "< 退出房间" else "♠ 房间大厅",
                            color = DdzGold,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }

                    Text(
                        HTTGameRoomLocalizer.localize("放课后茶会 · 面对面斗地主", lang),
                        color = Color.White,
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Black,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )

                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        KOnQQBindPillButton(compact = true)
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(16.dp))
                                .background(DdzCardGreen)
                                .clickable {
                                    engine.leaveRoomAndResetLobby()
                                    onDismiss()
                                }
                                .padding(horizontal = 10.dp, vertical = 5.dp)
                        ) {
                            Text("✕ 关闭", color = DdzGold, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
                }

                Spacer(Modifier.height(2.dp))

                // Status Banner (compact 1-line matching iOS 1:1)
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(Color.Black.copy(alpha = 0.50f))
                        .border(1.dp, DdzGold.copy(alpha = 0.65f), RoundedCornerShape(8.dp))
                        .padding(horizontal = 10.dp, vertical = 3.dp)
                ) {
                    Text("✨ " + HTTGameRoomLocalizer.localize(statusBanner, lang), color = DdzCream, fontSize = 10.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }

                Spacer(Modifier.height(3.dp))

                if (phase == DoudizhuGamePhase.LOBBY) {
                    // =====================================================
                    // LOBBY VIEW (1:1 match with iOS + iOS Cross-Play Helper)
                    // =====================================================
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        // Mode Switcher Tabs
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            val isP2P = networkMode == DoudizhuNetworkMode.FACE_TO_FACE_P2P
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (isP2P) DdzRed else DdzCardGreen)
                                    .border(1.5.dp, if (isP2P) DdzGold else Color.Transparent, RoundedCornerShape(10.dp))
                                    .clickable { engine.setNetworkMode(DoudizhuNetworkMode.FACE_TO_FACE_P2P) }
                                    .padding(vertical = 8.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text("📡 面对面开房联机 (免流量)", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Black)
                            }
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(if (!isP2P) DdzBlue else DdzCardGreen)
                                    .border(1.5.dp, if (!isP2P) DdzGold else Color.Transparent, RoundedCornerShape(10.dp))
                                    .clickable { engine.setNetworkMode(DoudizhuNetworkMode.ONLINE_SERVER) }
                                    .padding(vertical = 8.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text("☁️ 在线服务器联机", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Black)
                            }
                        }
                        Text(
                            "💡 联机说明：面对面(免流量)仅限安卓设备之间局域网/蓝牙直连；与 iOS / Switch 跨平台同桌请用【在线服务器联机】(可开热点共享网络)",
                            color = DdzGold.copy(alpha = 0.95f),
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(7.dp)).background(Color.Black.copy(alpha = 0.35f)).padding(horizontal = 8.dp, vertical = 5.dp)
                        )

                        // 1. Personal Nickname & Character Selection
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(DdzCardGreen)
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text("1. 个人昵称与出战轻音角色选择", color = DdzGold, fontSize = 12.sp, fontWeight = FontWeight.Black)
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text("昵称:", color = Color.LightGray, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                OutlinedTextField(
                                    value = nickname,
                                    onValueChange = { engine.setMyNickname(it) },
                                    singleLine = true,
                                    colors = OutlinedTextFieldDefaults.colors(
                                        focusedTextColor = Color.White,
                                        unfocusedTextColor = Color.White,
                                        focusedBorderColor = DdzGold,
                                        unfocusedBorderColor = Color.White.copy(alpha = 0.2f)
                                    ),
                                    modifier = Modifier.weight(1f)
                                )
                            }
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                CharacterFilter.fiveIndividuals.forEach { ch ->
                                    val sel = myChar == ch
                                    Column(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(if (sel) DdzRed else Color.Black.copy(alpha = 0.25f))
                                            .border(1.5.dp, if (sel) DdzGold else Color.White.copy(alpha = 0.12f), RoundedCornerShape(8.dp))
                                            .clickable { engine.setMyCharacter(ch) }
                                            .padding(vertical = 6.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        allMemberFrames[ch.charId]?.let { bmp ->
                                            Image(
                                                bitmap = bmp.asImageBitmap(),
                                                contentDescription = null,
                                                filterQuality = FilterQuality.None,
                                                modifier = Modifier.size(40.dp)
                                            )
                                        }
                                        Text(ch.displayName(lang), color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                                    }
                                }
                            }
                        }

                        // 2. Network Section (P2P Bluetooth+Wi-Fi+iOS Bridge OR Online Server)
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(DdzCardGreen)
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            if (networkMode == DoudizhuNetworkMode.FACE_TO_FACE_P2P) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("2. 面对面开房联机 (蓝牙 BLE + P2P Wi-Fi 直连)", color = DdzGold, fontSize = 12.sp, fontWeight = FontWeight.Black, modifier = Modifier.weight(1f))
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text("房号:", color = Color.LightGray, fontSize = 11.sp)
                                        OutlinedTextField(
                                            value = roomCode,
                                            onValueChange = { engine.setRoomCode(it) },
                                            placeholder = { Text("必填", color = Color.Gray, fontSize = 10.sp) },
                                            singleLine = true,
                                            colors = OutlinedTextFieldDefaults.colors(
                                                focusedTextColor = DdzGold,
                                                unfocusedTextColor = DdzGold,
                                                focusedBorderColor = DdzGold,
                                                unfocusedBorderColor = Color.White.copy(alpha = 0.2f)
                                            ),
                                            modifier = Modifier.width(80.dp)
                                        )
                                    }
                                }

                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        onClick = { engine.startHostingFaceToFaceRoom() },
                                        colors = ButtonDefaults.buttonColors(containerColor = if (isHosting) Color(0xFF2E7D32) else DdzRed),
                                        shape = RoundedCornerShape(10.dp),
                                        modifier = Modifier.weight(1f),
                                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp)
                                    ) {
                                        Text(if (isHosting) "📡 房间已开启" else "🏠 创建面对面房间(房主)", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Black, maxLines = 1)
                                    }
                                    Button(
                                        onClick = { engine.startScanningFaceToFaceRooms() },
                                        colors = ButtonDefaults.buttonColors(containerColor = if (isScanning) DdzBlue else Color(0xFF1B5E20)),
                                        shape = RoundedCornerShape(10.dp),
                                        modifier = Modifier.weight(1f),
                                        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp)
                                    ) {
                                        Text(if (isScanning) "🔍 正在扫描中..." else "📡 扫描并加入附近房间", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Black, maxLines = 1)
                                    }
                                }

                                // Cross-platform iOS / Hotspot Quick Connect Bar
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(Color.Black.copy(alpha = 0.32f))
                                        .border(1.dp, DdzGold.copy(alpha = 0.45f), RoundedCornerShape(8.dp))
                                        .padding(8.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp)
                                ) {
                                    val wsBridgeAddr = "ws://$localIp:47790"
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            "📱 本机IP: $localIp  |  原版iOS直连地址: $wsBridgeAddr",
                                            color = DdzGold,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.weight(1f)
                                        )
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(6.dp))
                                                .background(DdzGold)
                                                .clickable {
                                                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                                                    cm?.setPrimaryClip(ClipData.newPlainText("ws_url", wsBridgeAddr))
                                                    Toast.makeText(context, "已复制 $wsBridgeAddr", Toast.LENGTH_SHORT).show()
                                                }
                                                .padding(horizontal = 6.dp, vertical = 3.dp)
                                        ) {
                                            Text("复制地址", color = Color.Black, fontSize = 9.sp, fontWeight = FontWeight.Black)
                                        }
                                    }
                                    Text(
                                        "💡 与 iOS 联机说明：①若 iOS 为未更新原版，在本机点击【创建面对面房间】后，在 iOS 切到【在线服务器联机】输入 $wsBridgeAddr 点连接即可免流量直连；②若已更新双端，直接扫描或下方输入房主 IP 即可秒连。",
                                        color = Color.LightGray,
                                        fontSize = 9.sp
                                    )
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        OutlinedTextField(
                                            value = directIp,
                                            onValueChange = { engine.setDirectConnectIp(it) },
                                            placeholder = { Text("输入房主IP直连 (如 192.168.1.x 或 172.20.10.1)", color = Color.Gray, fontSize = 10.sp) },
                                            singleLine = true,
                                            colors = OutlinedTextFieldDefaults.colors(
                                                focusedTextColor = Color.White,
                                                unfocusedTextColor = Color.White,
                                                focusedBorderColor = DdzGold,
                                                unfocusedBorderColor = Color.White.copy(alpha = 0.2f)
                                            ),
                                            modifier = Modifier.weight(1f)
                                        )
                                        Button(
                                            onClick = { engine.connectDirectToHostIp() },
                                            colors = ButtonDefaults.buttonColors(containerColor = DdzBlue),
                                            shape = RoundedCornerShape(8.dp),
                                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp)
                                        ) {
                                            Text("IP直连", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Black)
                                        }
                                    }
                                }

                                if (connectedPeers.isNotEmpty()) {
                                    Text("✅ 已连入玩家: ${connectedPeers.joinToString(", ")}", color = Color(0xFF00E676), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }

                                if (discoveredRooms.isNotEmpty()) {
                                    discoveredRooms.forEach { room ->
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(RoundedCornerShape(8.dp))
                                                .background(Color.Black.copy(alpha = 0.35f))
                                                .border(1.dp, DdzGold, RoundedCornerShape(8.dp))
                                                .clickable { engine.joinDiscoveredRoom(room) }
                                                .padding(horizontal = 10.dp, vertical = 7.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text("${room.hostName} (房号:${room.roomCode})", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                            Text("点击加入 >", color = DdzGold, fontSize = 11.sp, fontWeight = FontWeight.Black)
                                        }
                                    }
                                }
                            } else {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text("2. 在线服务器联机配置", color = DdzGold, fontSize = 12.sp, fontWeight = FontWeight.Black, modifier = Modifier.weight(1f))
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text("房号:", color = Color.LightGray, fontSize = 11.sp)
                                        OutlinedTextField(
                                            value = roomCode,
                                            onValueChange = { engine.setRoomCode(it) },
                                            placeholder = { Text("必填", color = Color.Gray, fontSize = 10.sp) },
                                            singleLine = true,
                                            colors = OutlinedTextFieldDefaults.colors(
                                                focusedTextColor = DdzGold,
                                                unfocusedTextColor = DdzGold,
                                                focusedBorderColor = DdzGold,
                                                unfocusedBorderColor = Color.White.copy(alpha = 0.2f)
                                            ),
                                            modifier = Modifier.width(80.dp)
                                        )
                                    }
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    OutlinedTextField(
                                        value = serverUrl,
                                        onValueChange = { engine.setServerUrl(it) },
                                        singleLine = true,
                                        colors = OutlinedTextFieldDefaults.colors(
                                            focusedTextColor = Color.White,
                                            unfocusedTextColor = Color.White,
                                            focusedBorderColor = DdzGold,
                                            unfocusedBorderColor = Color.White.copy(alpha = 0.2f)
                                        ),
                                        modifier = Modifier.weight(1f)
                                    )
                                    Button(
                                        onClick = { engine.connectOnlineServerRoom() },
                                        colors = ButtonDefaults.buttonColors(containerColor = if (isServerConn) Color(0xFF2E7D32) else DdzBlue),
                                        shape = RoundedCornerShape(10.dp)
                                    ) {
                                        Text(if (isServerConn) "已连($roomCode)" else "连接服务器", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                    }
                                    if (isServerConn || connectedPeers.isNotEmpty()) {
                                        Button(
                                            onClick = { engine.leaveRoomAndResetLobby() },
                                            colors = ButtonDefaults.buttonColors(containerColor = DdzRed),
                                            shape = RoundedCornerShape(10.dp)
                                        ) {
                                            Text("断开", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                            }
                        }

                        // 3. Host Room Rules Settings
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(DdzCardGreen)
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                val canEditRules = isRoomAuthority || (!isHosting && !isServerConn && connectedPeers.isEmpty())
                                Text("3. 房主房间规则设置 (局数/底注/封顶/倒计时/AI难度)", color = DdzGold, fontSize = 11.sp, fontWeight = FontWeight.Black, modifier = Modifier.weight(1f))
                                Text(if (canEditRules) "第 $currentRound / ${if (totalRounds == 0) "∞" else totalRounds} 局" else "🔒 仅房主可改", color = if (canEditRules) Color(0xFF00E676) else Color(0xFFFFB74D), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                            }

                            val canEditRulesRow = isRoomAuthority || (!isHosting && !isServerConn && connectedPeers.isEmpty())
                            RuleOptionRow("对局局数:", listOf(3 to "3局", 5 to "5局", 10 to "10局", 0 to "无限局"), totalRounds, DdzRed) { if (canEditRulesRow) engine.setTotalRounds(it) }
                            RuleOptionRow("基础底注:", listOf(1 to "1金币", 3 to "3金币", 5 to "5金币"), ante, Color(0xFFD99426)) { if (canEditRulesRow) engine.setAnte(it) }
                            RuleOptionRow("倍数封顶:", listOf(8 to "8倍", 16 to "16倍", 32 to "32倍", 64 to "64倍", 0 to "不封顶"), maxMult, Color(0xFF9C27B0)) { if (canEditRulesRow) engine.setMaxMultiplier(it) }
                            RuleOptionRow("出牌限时:", listOf(15 to "15秒", 25 to "25秒", 30 to "30秒", 0 to "不限时"), turnLimit, DdzBlue) { if (canEditRulesRow) engine.setTurnTimeLimit(it) }

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                Text("辅助与AI:", color = Color.LightGray, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(56.dp))
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(7.dp))
                                        .background(if (allowCounter) Color(0xFF2E7D32) else Color.Black.copy(alpha = 0.35f))
                                        .clickable { if (isRoomAuthority || (!isHosting && !isServerConn && connectedPeers.isEmpty())) engine.setAllowCardCounter(!allowCounter) }
                                        .padding(horizontal = 7.dp, vertical = 5.dp)
                                ) {
                                    Text(if (allowCounter) "✓ 记牌器" else "记牌器", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                }
                                DoudizhuAIDifficulty.values().forEach { diff ->
                                    val sel = aiDiff == diff
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(7.dp))
                                            .background(if (sel) Color(0xFFD99426) else Color.Black.copy(alpha = 0.35f))
                                            .clickable { if (isRoomAuthority || (!isHosting && !isServerConn && connectedPeers.isEmpty())) engine.setAIDifficulty(diff) }
                                            .padding(vertical = 5.dp),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Text(diff.label, color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                                    }
                                }
                            }
                        }

                        // 4. Current Table Seat Preview
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(DdzCardGreen)
                                .padding(10.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text("4. 当前牌桌座位预览 (不足3人将由轻音少女 AI 自动补位)", color = DdzGold, fontSize = 11.sp, fontWeight = FontWeight.Black)
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                seats.forEach { seat ->
                                    Column(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(Color.Black.copy(alpha = 0.28f))
                                            .border(1.dp, if (!seat.isAI) Color(0xFF00E676) else Color.White.copy(alpha = 0.15f), RoundedCornerShape(10.dp))
                                            .padding(8.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        allMemberFrames[seat.character.charId]?.let { bmp ->
                                            Image(
                                                bitmap = bmp.asImageBitmap(),
                                                contentDescription = null,
                                                filterQuality = FilterQuality.None,
                                                modifier = Modifier.size(44.dp)
                                            )
                                        }
                                        Text(seat.name, color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Text(if (seat.isAI) "🤖 轻音AI补位" else "📱 真机玩家", color = if (seat.isAI) Color(0xFF64B5F6) else Color(0xFF00E676), fontSize = 9.sp)
                                        val seatReady = seat.isAI || seat.isReady
                                        Box(
                                            modifier = Modifier
                                                .padding(top = 2.dp)
                                                .clip(RoundedCornerShape(5.dp))
                                                .background(if (seatReady) Color(0xFF1B5E20) else Color(0xFF424242))
                                                .border(0.8.dp, if (seatReady) Color(0xFF00E676) else Color.White.copy(alpha = 0.25f), RoundedCornerShape(5.dp))
                                                .padding(horizontal = 6.dp, vertical = 1.dp)
                                        ) {
                                            Text(
                                                if (seatReady) "✅ 已准备" else "⏳ 未准备",
                                                color = if (seatReady) Color(0xFF69F0AE) else Color(0xFFFFD54F),
                                                fontSize = 8.5.sp,
                                                fontWeight = FontWeight.Black
                                            )
                                        }
                                        Text(
                                            ddzSeatCoinLabel(seat),
                                            color = if (seat.isAI && isOnlineCoins) Color.Gray else Color.LightGray,
                                            fontSize = 8.5.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(6.dp))

                    // Per-Player Ready / Cancel Ready Toggle Button (ALL real human players including host; auto-starts when all ready!)
                    val readyCount = seats.count { it.isAI || it.isReady }
                    val totalSeats = seats.size.coerceAtLeast(3)
                    val roundTxt = if (totalRounds == 0) "无限局" else "${totalRounds}局制"
                    Button(
                        onClick = { engine.toggleMyReady() },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (myReady) Color(0xFF455A64) else Color(0xFF2E7D32)
                        ),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(44.dp)
                            .border(1.5.dp, if (myReady) Color(0xFFFFB74D) else Color(0xFF69F0AE), RoundedCornerShape(12.dp))
                    ) {
                        Text(
                            if (myReady) "✖ 取消准备 (已准备 $readyCount/$totalSeats · 等待全员自动开局)" else "✅ 准备 ($roundTxt · 已准备 $readyCount/$totalSeats)",
                            color = Color.White,
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                } else {
                    // =====================================================
                    // ACTIVE GAME TABLE VIEW (1:1 match with iOS ContentView.swift)
                    // =====================================================
                    // Top Hole Cards + Multiplier + Timer + Round + Card Counter Toggle (NO reset button!)
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        // 3 Hole Cards in dark pill matching iOS 1:1
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color.Black.copy(alpha = 0.45f))
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                            horizontalArrangement = Arrangement.spacedBy(3.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("底牌:", color = DdzCream, fontSize = 9.5.sp, fontWeight = FontWeight.Bold)
                            val showHole = phase != DoudizhuGamePhase.BIDDING
                            holeCards.forEach { card ->
                                MiniPokerCardView(card = card, faceUp = showHole, app = app)
                            }
                        }

                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color(0xFF8C5A0B))
                                .padding(horizontal = 7.dp, vertical = 4.dp)
                        ) {
                            Text("底注${ante}🪙", color = Color.White, fontSize = 10.5.sp, fontWeight = FontWeight.Black)
                        }

                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(DdzRed)
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        ) {
                            Text("x$multiplier · $capLabel", color = DdzGold, fontSize = 10.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Black)
                        }

                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color.Black.copy(alpha = 0.45f))
                                .padding(horizontal = 7.dp, vertical = 4.dp)
                        ) {
                            Text(
                                if (turnLimit == 0) "⏱∞" else "⏱${turnRem}s",
                                color = if (turnLimit > 0 && turnRem <= 5) Color(0xFFFF5252) else DdzGold,
                                fontSize = 10.5.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold
                            )
                        }

                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(Color.Black.copy(alpha = 0.45f))
                                .padding(horizontal = 7.dp, vertical = 4.dp)
                        ) {
                            Text("第$currentRound/${if (totalRounds == 0) "∞" else totalRounds}局", color = DdzCream, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                        }

                        Spacer(Modifier.weight(1f))

                        if (allowCounter) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (showCardCounter) DdzGold else Color.Black.copy(alpha = 0.45f))
                                    .clickable { showCardCounter = !showCardCounter }
                                    .padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Text("# 记牌器", color = if (showCardCounter) Color.Black else DdzCream, fontSize = 10.5.sp, fontWeight = FontWeight.Black)
                            }
                        }
                    }

                    // Card Counter Strip (15 crisp rounded dark cells matching iOS 1:1!)
                    if (allowCounter && showCardCounter) {
                        Spacer(Modifier.height(2.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(2.dp)
                        ) {
                            (17 downTo 3).forEach { r ->
                                val otherHandsCount = seats.filterIndexed { idx, _ -> idx != mySeatIdx }.sumOf { s -> s.hand.count { it.rank == r } }
                                val holeCount = if (phase == DoudizhuGamePhase.BIDDING) holeCards.count { it.rank == r } else 0
                                val rem = (otherHandsCount + holeCount).coerceAtLeast(0)
                                val lbl = when (r) {
                                    17 -> if (lang == AppLanguage.EN) "BG" else "大王"
                                    16 -> if (lang == AppLanguage.EN) "SM" else "小王"
                                    15 -> "2"; 14 -> "A"; 13 -> "K"; 12 -> "Q"; 11 -> "J"; else -> r.toString()
                                }
                                Column(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(Color.Black.copy(alpha = 0.45f))
                                        .padding(vertical = 1.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Text(lbl, color = if (r >= 15) DdzGold else Color.White, fontSize = 7.5.sp, fontWeight = FontWeight.Black, lineHeight = 8.5.sp, maxLines = 1)
                                    Text(
                                        "$rem",
                                        color = when {
                                            rem == 0 -> Color.Gray.copy(alpha = 0.4f)
                                            rem == 4 -> Color(0xFFFFA726)
                                            else -> DdzCream
                                        },
                                        fontSize = 9.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Black,
                                        lineHeight = 10.sp
                                    )
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(3.dp))

                    // Opponents Row + Center Table Played Combination Stage
                    if (seats.size == 3) {
                        val prevIdx = (mySeatIdx + 2) % 3
                        val nextIdx = (mySeatIdx + 1) % 3
                        val leftSeat = seats[prevIdx]
                        val rightSeat = seats[nextIdx]
                        val isMultiHumanNow = seats.count { !it.isAI } > 1

                        Row(
                            modifier = Modifier.fillMaxWidth().weight(1f),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.Top
                        ) {
                            OpponentSeatBox(
                                seat = leftSeat,
                                isTurn = (currentTurn == prevIdx && phase != DoudizhuGamePhase.FINISHED && phase != DoudizhuGamePhase.MATCH_OVER),
                                phase = phase,
                                spriteBmp = allMemberFrames[leftSeat.character.charId],
                                coinLabel = ddzSeatCoinLabel(leftSeat),
                                isAiMuted = false,
                                app = app
                            )

                            // Open Center Green Felt: 3-Zone Horizontal Arena (上家 | 我方 | 下家) matching iOS 1:1
                            val mySeatNow = seats.getOrNull(mySeatIdx)
                            if (phase == DoudizhuGamePhase.FINISHED || phase == DoudizhuGamePhase.MATCH_OVER) {
                                val wSeat = winnerSeat?.let { seats.getOrNull(it) }
                                val isSeriesDone = (phase == DoudizhuGamePhase.MATCH_OVER) || (totalRounds > 0 && currentRound >= totalRounds)
                                val humanRanked = seats.filter { !it.isAI }.sortedByDescending {
                                    if (isSeriesDone) it.sessionCoinDelta else it.lastRoundCoinDelta
                                }
                                Column(
                                    modifier = Modifier
                                        .weight(1f)
                                        .fillMaxHeight()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(Color(0xFF2B1214).copy(alpha = 0.94f))
                                        .border(2.dp, DdzGold, RoundedCornerShape(12.dp))
                                        .padding(horizontal = 10.dp, vertical = 6.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.Center
                                ) {
                                    if (isMultiHumanNow) {
                                        val titleTxt = when {
                                            isSeriesDone -> "🏆 整场最终结算 (共${totalRounds}局)"
                                            wSeat?.isLandlord == true -> "🎉 第${currentRound}局 · 地主胜利"
                                            else -> "🎉 第${currentRound}局 · 农民胜利"
                                        }
                                        Text(titleTxt, color = Color.Yellow, fontSize = 12.5.sp, fontWeight = FontWeight.Black, maxLines = 1)
                                        Text(
                                            "底注 ${ante}金币 · 本局 x$multiplier (封顶: $capLabel)${if (lastSpringLabel.isNotEmpty()) " · 🌸$lastSpringLabel" else ""}",
                                            color = DdzGold,
                                            fontSize = 9.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1
                                        )
                                        Spacer(Modifier.height(2.dp))
                                        humanRanked.forEachIndexed { idx, hs ->
                                            val shownDelta = if (isSeriesDone) hs.sessionCoinDelta else hs.lastRoundCoinDelta
                                            val bal = if (hs.seatIndex == mySeatIdx && qqBound) qqCoins else (hs.qqCoins ?: 1000)
                                            val medal = when (idx) { 0 -> "🥇"; 1 -> "🥈"; else -> "🥉" }
                                            Text(
                                                "$medal ${hs.name}: ${ddzDeltaText(shownDelta)} · 🪙$bal 金币",
                                                color = when { shownDelta > 0 -> Color(0xFF00E676); shownDelta < 0 -> Color(0xFFFF8A80); else -> DdzGold },
                                                fontSize = 10.5.sp,
                                                fontWeight = FontWeight.Bold,
                                                maxLines = 1
                                            )
                                        }
                                        if (seats.any { it.isAI }) {
                                            Text("🤖 AI 默认 1000 金币 · 不参与真人金币结算", color = Color.LightGray, fontSize = 8.5.sp)
                                        }
                                    } else {
                                        val titleTxt = when {
                                            isSeriesDone -> "🏆 整场最终结算 (共${totalRounds}局)"
                                            wSeat?.isLandlord == true -> "🎉 第${currentRound}局 · 地主胜利!"
                                            else -> "🎉 第${currentRound}局 · 农民胜利!"
                                        }
                                        Text(titleTxt, color = Color.Yellow, fontSize = 13.sp, fontWeight = FontWeight.Black, maxLines = 1)
                                        Text(
                                            "底注 ${ante}金币 · 本局 x$multiplier (封顶: $capLabel)${if (lastSpringLabel.isNotEmpty()) " · 🌸$lastSpringLabel" else ""}",
                                            color = DdzGold,
                                            fontSize = 9.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1
                                        )
                                        Spacer(Modifier.height(2.dp))
                                        val myBal = if (qqBound) qqCoins else (mySeatNow?.qqCoins ?: 1000)
                                        Text("🪙 当前金币：$myBal 金币（单人 AI 陪打不扣不加）", color = DdzCream, fontSize = 9.5.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            } else Row(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                                    .padding(horizontal = 2.dp, vertical = 2.dp),
                                horizontalArrangement = Arrangement.spacedBy(4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                // Left Opponent Played Cards (上家)
                                Box(modifier = Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.CenterStart) {
                                    AnimatedContent(
                                        targetState = leftSeat.lastPlayed.map { it.id } to leftSeat.lastActionText,
                                        transitionSpec = {
                                            (scaleIn(initialScale = 0.76f, animationSpec = spring(dampingRatio = 0.72f, stiffness = 420f)) + fadeIn(tween(160))) togetherWith fadeOut(tween(110))
                                        },
                                        label = "ddz_left_play"
                                    ) { _ ->
                                        if (leftSeat.lastPlayed.isNotEmpty()) {
                                            FittedTablePlayedCardsView(cards = leftSeat.lastPlayed, app = app, compact = true)
                                        } else if (leftSeat.lastActionText.isNotEmpty()) {
                                            ActionBadge(HTTGameRoomLocalizer.localize("上家:", lang), HTTGameRoomLocalizer.localize(leftSeat.lastActionText, lang))
                                        }
                                    }
                                }

                                // My Own Played Cards / Status (Center)
                                Box(modifier = Modifier.weight(1.15f).fillMaxHeight(), contentAlignment = Alignment.Center) {
                                    AnimatedContent(
                                        targetState = (mySeatNow?.lastPlayed?.map { it.id } ?: emptyList()) to (mySeatNow?.lastActionText ?: ""),
                                        transitionSpec = {
                                            (scaleIn(initialScale = 0.76f, animationSpec = spring(dampingRatio = 0.72f, stiffness = 420f)) + fadeIn(tween(160))) togetherWith fadeOut(tween(110))
                                        },
                                        label = "ddz_my_play"
                                    ) { _ ->
                                        if (mySeatNow != null && mySeatNow.lastPlayed.isNotEmpty()) {
                                            FittedTablePlayedCardsView(cards = mySeatNow.lastPlayed, app = app, compact = true)
                                        } else if (phase == DoudizhuGamePhase.BIDDING) {
                                            Text("正在叫地主阶段...", color = Color.White.copy(alpha = 0.75f), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                        } else if (mySeatNow != null && mySeatNow.lastActionText.isNotEmpty()) {
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .background(Color.Black.copy(alpha = 0.50f))
                                                    .padding(horizontal = 8.dp, vertical = 2.dp)
                                            ) {
                                                Text(HTTGameRoomLocalizer.localize("我方: ${mySeatNow.lastActionText}", lang), color = DdzGold, fontSize = 10.5.sp, fontWeight = FontWeight.Black)
                                            }
                                        }
                                    }
                                }

                                // Right Opponent Played Cards (下家)
                                Box(modifier = Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.CenterEnd) {
                                    AnimatedContent(
                                        targetState = rightSeat.lastPlayed.map { it.id } to rightSeat.lastActionText,
                                        transitionSpec = {
                                            (scaleIn(initialScale = 0.76f, animationSpec = spring(dampingRatio = 0.72f, stiffness = 420f)) + fadeIn(tween(160))) togetherWith fadeOut(tween(110))
                                        },
                                        label = "ddz_right_play"
                                    ) { _ ->
                                        if (rightSeat.lastPlayed.isNotEmpty()) {
                                            FittedTablePlayedCardsView(cards = rightSeat.lastPlayed, app = app, compact = true)
                                        } else if (rightSeat.lastActionText.isNotEmpty()) {
                                            ActionBadge(HTTGameRoomLocalizer.localize("下家:", lang), HTTGameRoomLocalizer.localize(rightSeat.lastActionText, lang))
                                        }
                                    }
                                }
                            }

                            OpponentSeatBox(
                                seat = rightSeat,
                                isTurn = (currentTurn == nextIdx && phase != DoudizhuGamePhase.FINISHED && phase != DoudizhuGamePhase.MATCH_OVER),
                                phase = phase,
                                spriteBmp = allMemberFrames[rightSeat.character.charId],
                                coinLabel = ddzSeatCoinLabel(rightSeat),
                                isAiMuted = false,
                                app = app
                            )
                        }
                    }

                    Spacer(Modifier.height(3.dp))

                    // Compact Single-Row My Info Badge + Action Buttons (iOS 1:1 order: 不出 | 重选 | 💡提示 | 👆出牌)
                    val mySeat = seats.getOrNull(mySeatIdx)
                    if (mySeat != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color.Black.copy(alpha = 0.58f))
                                    .border(1.dp, if (currentTurn == mySeatIdx) DdzGold else Color.White.opacityCompat(0.22f), RoundedCornerShape(8.dp))
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                allMemberFrames[mySeat.character.charId]?.let { bmp ->
                                    Image(
                                        bitmap = bmp.asImageBitmap(),
                                        contentDescription = null,
                                        filterQuality = FilterQuality.None,
                                        modifier = Modifier.size(22.dp, 26.dp)
                                    )
                                }
                                Column {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(
                                            mySeat.name,
                                            color = Color.White,
                                            fontSize = 10.sp,
                                            fontWeight = FontWeight.Black,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        if (phase != DoudizhuGamePhase.BIDDING) {
                                            Text(
                                                if (mySeat.isLandlord) "🎩地主" else "🌾农民",
                                                color = if (mySeat.isLandlord) Color.Black else Color.White,
                                                fontSize = 8.5.sp,
                                                fontWeight = FontWeight.Black,
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(3.dp))
                                                    .background(if (mySeat.isLandlord) DdzGold else Color(0xFF2E7D32))
                                                    .padding(horizontal = 4.dp, vertical = 0.5.dp)
                                            )
                                        }
                                    }
                                    Text(
                                        "手牌:${mySeat.hand.size} · ${ddzSeatCoinLabel(mySeat)}",
                                        color = DdzGold,
                                        fontSize = 9.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1
                                    )
                                }
                            }

                            Row(
                                modifier = Modifier.weight(1f),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                when (phase) {
                                    DoudizhuGamePhase.BIDDING -> {
                                        if (currentTurn == mySeatIdx) {
                                            listOf(0 to "不叫", 1 to "1分", 2 to "2分", 3 to "3分").forEach { (b, lbl) ->
                                                val enabled = (b == 0 || b > highestBid)
                                                Button(
                                                    onClick = { if (enabled) engine.submitBid(b) },
                                                    enabled = enabled,
                                                    colors = ButtonDefaults.buttonColors(
                                                        containerColor = when (b) {
                                                            0 -> Color(0xFF616161)
                                                            else -> DdzRed
                                                        },
                                                        disabledContainerColor = Color.White.copy(alpha = 0.12f)
                                                    ),
                                                    shape = RoundedCornerShape(9.dp),
                                                    contentPadding = PaddingValues(vertical = 3.dp),
                                                    modifier = Modifier.weight(1f).height(32.dp)
                                                ) {
                                                    Text(lbl, color = if (enabled) Color.White else Color.Gray, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                                                }
                                            }
                                        } else {
                                            Text(
                                                "等待 [${seats.getOrNull(currentTurn)?.name ?: "其他玩家"}] 叫地主...",
                                                color = DdzGold,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                    DoudizhuGamePhase.PLAYING -> {
                                        if (currentTurn == mySeatIdx) {
                                            val canPass = (lastPlaySeat != mySeatIdx && lastPlaySeat != -1)
                                            if (canPass) {
                                                Button(
                                                    onClick = { engine.passTurn() },
                                                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF757575)),
                                                    shape = RoundedCornerShape(9.dp),
                                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 3.dp),
                                                    modifier = Modifier.height(32.dp)
                                                ) { Text("不出", color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Black) }
                                            }
                                            Button(
                                                onClick = { engine.clearSelection() },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color.White.copy(alpha = 0.20f)),
                                                shape = RoundedCornerShape(9.dp),
                                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 3.dp),
                                                modifier = Modifier.height(32.dp)
                                            ) { Text("重选", color = DdzCream, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                            Button(
                                                onClick = { engine.hintCards() },
                                                colors = ButtonDefaults.buttonColors(containerColor = DdzBlue),
                                                shape = RoundedCornerShape(9.dp),
                                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 3.dp),
                                                modifier = Modifier
                                                    .height(32.dp)
                                                    .border(1.dp, DdzGold.copy(alpha = 0.7f), RoundedCornerShape(9.dp))
                                            ) { Text("💡 提示", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Black) }
                                            Button(
                                                onClick = { engine.playSelectedCards() },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF33C759)),
                                                shape = RoundedCornerShape(9.dp),
                                                contentPadding = PaddingValues(vertical = 3.dp),
                                                modifier = Modifier
                                                    .weight(1f)
                                                    .height(32.dp)
                                                    .border(1.5.dp, DdzGold, RoundedCornerShape(9.dp))
                                            ) { Text("👆 出牌" + if (selectedIds.isNotEmpty()) " (${selectedIds.size})" else "", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Black) }
                                        } else {
                                            Text(
                                                "等待 [${seats.getOrNull(currentTurn)?.name ?: "对手"}] 出牌...",
                                                color = DdzGold,
                                                fontSize = 11.sp,
                                                fontWeight = FontWeight.Bold
                                            )
                                        }
                                    }
                                    DoudizhuGamePhase.MATCH_OVER -> {
                                        // Final 3-round Match Settlement: NEVER auto-wrap to round 1!
                                        Button(
                                            onClick = { engine.returnToLobbyForNewMatch() },
                                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2E7D32)),
                                            shape = RoundedCornerShape(9.dp),
                                            contentPadding = PaddingValues(vertical = 3.dp),
                                            modifier = Modifier.weight(1f).height(34.dp).border(1.2.dp, DdzGold, RoundedCornerShape(9.dp))
                                        ) {
                                            Text("🔄 再来一局 (回到准备)", color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                                        }
                                        Button(
                                            onClick = { engine.leaveRoomAndResetLobby() },
                                            colors = ButtonDefaults.buttonColors(containerColor = Color.Black.copy(alpha = 0.60f)),
                                            shape = RoundedCornerShape(9.dp),
                                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 3.dp),
                                            modifier = Modifier.height(34.dp).border(1.dp, DdzGold.copy(alpha = 0.65f), RoundedCornerShape(9.dp))
                                        ) { Text("退出房间", color = DdzGold, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                    }
                                    DoudizhuGamePhase.FINISHED -> {
                                        val isSeriesDone = (totalRounds > 0 && currentRound >= totalRounds)
                                        val inRoom = isServerConn || isHosting || connectedPeers.isNotEmpty()
                                        val isGuestWaiting = inRoom && !isRoomAuthority
                                        if (isSeriesDone) {
                                            Button(
                                                onClick = { engine.returnToLobbyForNewMatch() },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF2E7D32)),
                                                shape = RoundedCornerShape(9.dp),
                                                contentPadding = PaddingValues(vertical = 3.dp),
                                                modifier = Modifier.weight(1f).height(34.dp).border(1.2.dp, DdzGold, RoundedCornerShape(9.dp))
                                            ) {
                                                Text("🔄 再来一局 (回到准备)", color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Black)
                                            }
                                            Button(
                                                onClick = { engine.leaveRoomAndResetLobby() },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color.Black.copy(alpha = 0.60f)),
                                                shape = RoundedCornerShape(9.dp),
                                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 3.dp),
                                                modifier = Modifier.height(34.dp).border(1.dp, DdzGold.copy(alpha = 0.65f), RoundedCornerShape(9.dp))
                                            ) { Text("退出房间", color = DdzGold, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                        } else {
                                            Button(
                                                onClick = { if (!isGuestWaiting) engine.startNewGame() },
                                                enabled = !isGuestWaiting,
                                                colors = ButtonDefaults.buttonColors(containerColor = if (isGuestWaiting) Color.DarkGray else DdzRed),
                                                shape = RoundedCornerShape(9.dp),
                                                contentPadding = PaddingValues(vertical = 3.dp),
                                                modifier = Modifier.weight(1f).height(34.dp).border(1.2.dp, DdzGold, RoundedCornerShape(9.dp))
                                            ) {
                                                val nextLbl = if (totalRounds > 0) "▶ 下一局 (第${currentRound + 1}/${totalRounds}局)" else "▶ 下一局"
                                                Text(
                                                    if (isGuestWaiting) "⏳ 等待1号房主开启下一局..." else nextLbl,
                                                    color = Color.White,
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.Black
                                                )
                                            }
                                            if (inRoom && isRoomAuthority) {
                                                Button(
                                                    onClick = { engine.returnRoomToLobby() },
                                                    colors = ButtonDefaults.buttonColors(containerColor = Color.Black.copy(alpha = 0.55f)),
                                                    shape = RoundedCornerShape(9.dp),
                                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 3.dp),
                                                    modifier = Modifier.height(34.dp).border(1.dp, DdzGold.copy(alpha = 0.6f), RoundedCornerShape(9.dp))
                                                ) { Text("返回准备", color = DdzGold, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                            }
                                        }
                                    }
                                    else -> {}
                                }
                            }
                        }

                        Spacer(Modifier.height(3.dp))

                        var ddzDealtCount by remember(currentRound) { mutableIntStateOf(mySeat.hand.size) }
                        var ddzDealingOrder by remember(currentRound) { mutableStateOf<List<DoudizhuCard>>(emptyList()) }
                        var isDdzDealing by remember(currentRound) { mutableStateOf(false) }
                        LaunchedEffect(phase, currentRound) {
                            if (phase == DoudizhuGamePhase.BIDDING && mySeat.hand.isNotEmpty() && ddzDealingOrder.isEmpty()) {
                                ddzDealingOrder = mySeat.hand.shuffled()
                                isDdzDealing = true
                                ddzDealtCount = 0
                                for (i in 1..mySeat.hand.size) {
                                    kotlinx.coroutines.delay(38L)
                                    ddzDealtCount = i
                                }
                                kotlinx.coroutines.delay(160L)
                                isDdzDealing = false
                            } else if (phase == DoudizhuGamePhase.LOBBY) {
                                isDdzDealing = false
                                ddzDealingOrder = emptyList()
                            }
                        }
                        AdaptivePlayerHandView(
                            hand = if (isDdzDealing) ddzDealingOrder.take(ddzDealtCount) else mySeat.hand,
                            selectedIds = selectedIds,
                            app = app,
                            onToggle = { engine.toggleSelectCard(it) }
                        )
                    }
                }
            }
    }
    if (showStandaloneExitConfirm) {
        AlertDialog(
            onDismissRequest = { showStandaloneExitConfirm = false },
            containerColor = DdzCardGreen,
            title = { Text("确认退出房间？", color = DdzGold, fontWeight = FontWeight.Black) },
            text = {
                val warn = seats.count { !it.isAI } > 1 && (phase == DoudizhuGamePhase.BIDDING || phase == DoudizhuGamePhase.PLAYING)
                Text(
                    if (warn) "多人真人对局进行中！现在退出将判定逃跑认负并扣除金币结算给其他真人。" else "确定要离开当前斗地主牌局并返回大厅吗？",
                    color = Color.White,
                    fontSize = 13.sp
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        showStandaloneExitConfirm = false
                        engine.leaveRoomAndResetLobby()
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = DdzRed)
                ) { Text("确认退出", color = Color.White, fontWeight = FontWeight.Black) }
            },
            dismissButton = {
                TextButton(onClick = { showStandaloneExitConfirm = false }) {
                    Text("继续游玩", color = DdzGold, fontWeight = FontWeight.Bold)
                }
            }
        )
    }
    if (embeddedInGameRoom) {
        contentBody()
    } else {
        Dialog(
            onDismissRequest = onDismiss,
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth(0.98f)
                    .fillMaxHeight(0.96f)
                    .clip(RoundedCornerShape(18.dp))
                    .border(2.dp, DdzGold, RoundedCornerShape(18.dp)),
                color = DdzBgGreen
            ) {
                contentBody()
            }
        }
    }
}

// ============================================================================
// Adaptive Player Hand View & Center Played Cards View (1:1 with iOS ContentView.swift)
// ============================================================================
@Composable
private fun AdaptivePlayerHandView(
    hand: List<DoudizhuCard>,
    selectedIds: Set<String>,
    app: HTTNaviApp,
    onToggle: (String) -> Unit
) {
    BoxWithConstraints(
        modifier = Modifier.fillMaxWidth(),
        contentAlignment = Alignment.Center
    ) {
        val usableWidth = (maxWidth - 4.dp).coerceAtLeast(240.dp)
        FittedHandCardRow(
            cards = hand,
            selectedIds = selectedIds,
            usableWidth = usableWidth,
            app = app,
            onToggle = onToggle
        )
    }
}

@Composable
private fun FittedHandCardRow(
    cards: List<DoudizhuCard>,
    selectedIds: Set<String>,
    usableWidth: Dp,
    app: HTTNaviApp,
    onToggle: (String) -> Unit
) {
    val count = cards.size
    if (count == 0) return
    val cardH = 56.dp
    val cardW = (cardH * 0.72f) // ~40.3dp matching iOS 1:1

    val rawStep = if (count > 1) (usableWidth - cardW - 4.dp) / (count - 1) else 36.dp
    val step = if (count > 1) rawStep.coerceIn(20.dp, 36.dp) else 0.dp
    val totalRowWidth = if (count > 1) cardW + step * (count - 1) else cardW

    Box(
        modifier = Modifier
            .width(totalRowWidth)
            .height(cardH + 14.dp),
        contentAlignment = Alignment.TopStart
    ) {
        cards.forEachIndexed { idx, card ->
            val isSel = selectedIds.contains(card.id)
            Box(
                modifier = Modifier
                    .offset(x = step * idx, y = if (isSel) 0.dp else 14.dp)
                    .zIndex(idx.toFloat())
            ) {
                HandPokerCardView(
                    card = card,
                    isSelected = isSel,
                    cardW = cardW,
                    cardH = cardH,
                    app = app,
                    onClick = { onToggle(card.id) }
                )
            }
        }
    }
}

@Composable
private fun FittedTablePlayedCardsView(
    cards: List<DoudizhuCard>,
    app: HTTNaviApp,
    compact: Boolean = false
) {
    BoxWithConstraints(
        modifier = Modifier.fillMaxWidth(),
        contentAlignment = Alignment.Center
    ) {
        val usableW = (maxWidth - 4.dp).coerceAtLeast(120.dp)
        if (cards.size > 7 && maxWidth < 320.dp) {
            val topCount = (cards.size + 1) / 2
            val r1 = cards.subList(0, topCount)
            val r2 = cards.subList(topCount, cards.size)
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy((-14).dp)
            ) {
                SingleFittedTableRow(r1, usableW, app, compact)
                SingleFittedTableRow(r2, usableW, app, compact)
            }
        } else {
            SingleFittedTableRow(cards, usableW, app, compact)
        }
    }
}

@Composable
private fun SingleFittedTableRow(
    cards: List<DoudizhuCard>,
    usableW: Dp,
    app: HTTNaviApp,
    compact: Boolean = false
) {
    val cardW = if (compact) 39.dp else 44.dp
    val cardH = if (compact) 54.dp else 62.dp
    val count = cards.size
    if (count == 0) return

    val rawStep = if (count > 1) (usableW - cardW) / (count - 1) else 0.dp
    val step = if (count > 1) rawStep.coerceIn(15.dp, 26.dp) else 0.dp
    val totalW = if (count > 1) cardW + step * (count - 1) else cardW

    Box(
        modifier = Modifier
            .width(totalW)
            .height(cardH),
        contentAlignment = Alignment.TopStart
    ) {
        cards.forEachIndexed { idx, card ->
            Box(
                modifier = Modifier
                    .offset(x = step * idx)
                    .zIndex(idx.toFloat())
            ) {
                TablePokerCardView(card = card, cardW = cardW, cardH = cardH, app = app)
            }
        }
    }
}

// ============================================================================
// Poker Card Components with Crisp Top-Left Rank & Suit Index Badges (1:1 iOS)
// ============================================================================
@Composable
private fun HandPokerCardView(
    card: DoudizhuCard,
    isSelected: Boolean,
    cardW: Dp,
    cardH: Dp,
    app: HTTNaviApp,
    onClick: () -> Unit
) {
    val bmp = app.assetDecryptor.getDoudizhuCardBitmap(card.cardImageKey)
    val indexColor = if (card.isRedCard) CardRedColor else Color.Black

    Column(
        modifier = Modifier
            .size(cardW, cardH)
            .shadow(3.dp, RoundedCornerShape(7.dp))
            .clip(RoundedCornerShape(7.dp))
            .background(Color.White)
            .border(
                width = if (isSelected) 2.5.dp else 1.dp,
                color = if (isSelected) DdzGold else Color.White.copy(alpha = 0.88f),
                shape = RoundedCornerShape(7.dp)
            )
            .clickable { onClick() }
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(16.dp)
                .background(Color.White)
                .padding(horizontal = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(1.5.dp)
        ) {
            Text(
                text = card.rankLabel,
                color = indexColor,
                fontSize = if (card.rank >= 16) 8.5.sp else 11.sp,
                fontWeight = FontWeight.Black,
                lineHeight = 11.sp
            )
            if (card.rank < 16) {
                Text(
                    text = card.suit.symbol,
                    color = indexColor,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    lineHeight = 10.sp
                )
            }
        }
        if (bmp != null) {
            Image(
                bitmap = bmp.asImageBitmap(),
                contentDescription = card.rankLabel,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().weight(1f)
            )
        } else {
            Spacer(modifier = Modifier.fillMaxWidth().weight(1f))
        }
    }
}

@Composable
private fun TablePokerCardView(
    card: DoudizhuCard,
    cardW: Dp,
    cardH: Dp,
    app: HTTNaviApp
) {
    val bmp = app.assetDecryptor.getDoudizhuCardBitmap(card.cardImageKey)
    val indexColor = if (card.isRedCard) CardRedColor else Color.Black

    Column(
        modifier = Modifier
            .size(cardW, cardH)
            .shadow(2.dp, RoundedCornerShape(6.dp))
            .clip(RoundedCornerShape(6.dp))
            .background(Color.White)
            .border(1.dp, Color.White.copy(alpha = 0.85f), RoundedCornerShape(6.dp))
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(14.dp)
                .background(Color.White)
                .padding(horizontal = 2.5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(1.dp)
        ) {
            Text(
                text = card.rankLabel,
                color = indexColor,
                fontSize = if (card.rank >= 16) 7.5.sp else 9.5.sp,
                fontWeight = FontWeight.Black,
                lineHeight = 10.sp
            )
            if (card.rank < 16) {
                Text(
                    text = card.suit.symbol,
                    color = indexColor,
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    lineHeight = 9.sp
                )
            }
        }
        if (bmp != null) {
            Image(
                bitmap = bmp.asImageBitmap(),
                contentDescription = card.rankLabel,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().weight(1f)
            )
        } else {
            Spacer(modifier = Modifier.fillMaxWidth().weight(1f))
        }
    }
}

@Composable
private fun MiniPokerCardView(
    card: DoudizhuCard,
    faceUp: Boolean,
    app: HTTNaviApp
) {
    val bmp = app.assetDecryptor.getDoudizhuCardBitmap(if (faceUp) card.cardImageKey else "back")
    val indexColor = if (card.isRedCard) CardRedColor else Color.Black

    Column(
        modifier = Modifier
            .size(26.dp, 36.dp)
            .clip(RoundedCornerShape(4.dp))
            .background(Color.White)
            .border(1.dp, DdzGold, RoundedCornerShape(4.dp))
    ) {
        if (faceUp) {
            Row(
                modifier = Modifier.fillMaxWidth().height(10.dp).background(Color.White).padding(horizontal = 1.5.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = if (card.rank >= 16) card.rankLabel else "${card.rankLabel}${card.suit.symbol}",
                    color = indexColor,
                    fontSize = if (card.rank >= 16) 5.5.sp else 6.5.sp,
                    fontWeight = FontWeight.Black,
                    lineHeight = 8.sp
                )
            }
        }
        if (bmp != null) {
            Image(
                bitmap = bmp.asImageBitmap(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxWidth().weight(1f)
            )
        } else {
            Spacer(modifier = Modifier.fillMaxWidth().weight(1f))
        }
    }
}

@Composable
private fun RuleOptionRow(
    label: String,
    options: List<Pair<Int, String>>,
    selectedVal: Int,
    activeColor: Color,
    onSelect: (Int) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Text(label, color = Color.LightGray, fontSize = 10.sp, fontWeight = FontWeight.Bold, modifier = Modifier.width(56.dp))
        options.forEach { (v, txt) ->
            val sel = v == selectedVal
            Box(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(7.dp))
                    .background(if (sel) activeColor else Color.Black.copy(alpha = 0.35f))
                    .clickable { onSelect(v) }
                    .padding(vertical = 5.dp),
                contentAlignment = Alignment.Center
            ) {
                Text(txt, color = Color.White, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false)
            }
        }
    }
}

@Composable
private fun OpponentSeatBox(
    seat: DoudizhuPlayerSeat,
    isTurn: Boolean,
    phase: DoudizhuGamePhase,
    spriteBmp: android.graphics.Bitmap?,
    coinLabel: String,
    isAiMuted: Boolean,
    app: HTTNaviApp
) {
    val backBmp = app.assetDecryptor.getDoudizhuCardBitmap("back")
    val stackCount = minOf(5, maxOf(1, (seat.hand.size + 3) / 4))
    Column(
        modifier = Modifier
            .width(116.dp)
            .clip(RoundedCornerShape(11.dp))
            .background(Color.Black.copy(alpha = 0.52f))
            .border(if (isTurn) 2.dp else 1.dp, if (isTurn) Color(0xFF00E676) else Color.White.copy(alpha = 0.20f), RoundedCornerShape(11.dp))
            .padding(horizontal = 6.dp, vertical = 4.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            Box(contentAlignment = Alignment.TopEnd) {
                if (spriteBmp != null) {
                    Image(
                        bitmap = spriteBmp.asImageBitmap(),
                        contentDescription = null,
                        filterQuality = FilterQuality.None,
                        modifier = Modifier.size(28.dp, 32.dp)
                    )
                }
                if (phase != DoudizhuGamePhase.BIDDING) {
                    Text(if (seat.isLandlord) "🎩" else "🌾", fontSize = 11.sp)
                }
            }
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    seat.name,
                    color = Color.White,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Black,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    coinLabel,
                    color = if (isAiMuted) Color.Gray else DdzCream.copy(alpha = 0.90f),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp)
        ) {
            if (seat.hand.isNotEmpty()) {
                Box(modifier = Modifier.width((15 + (stackCount - 1) * 4).dp).height(22.dp)) {
                    for (idx in 0 until stackCount) {
                        if (backBmp != null) {
                            Image(
                                bitmap = backBmp.asImageBitmap(),
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .offset(x = (idx * 4).dp)
                                    .size(15.dp, 22.dp)
                                    .clip(RoundedCornerShape(3.dp))
                                    .border(0.8.dp, DdzGold, RoundedCornerShape(3.dp))
                            )
                        } else {
                            Box(
                                modifier = Modifier
                                    .offset(x = (idx * 4).dp)
                                    .size(15.dp, 22.dp)
                                    .clip(RoundedCornerShape(3.dp))
                                    .background(DdzRed)
                                    .border(0.8.dp, DdzGold, RoundedCornerShape(3.dp))
                            )
                        }
                    }
                }
            }
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (seat.hand.size <= 2) Color(0xFFD32F2F) else Color.Black.copy(alpha = 0.65f))
                    .border(0.8.dp, DdzGold.copy(alpha = 0.55f), RoundedCornerShape(6.dp))
                    .padding(horizontal = 5.dp, vertical = 2.dp)
            ) {
                Text(
                    "余${seat.hand.size}张",
                    color = if (seat.hand.size <= 2) Color.White else DdzGold,
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Black,
                    maxLines = 1,
                    softWrap = false
                )
            }
        }
        if (seat.lastActionText.isNotEmpty()) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(Color.Black.copy(alpha = 0.62f))
                    .padding(horizontal = 6.dp, vertical = 1.dp)
            ) {
                Text(
                    seat.lastActionText,
                    color = DdzGold,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Black,
                    maxLines = 1,
                    softWrap = false
                )
            }
        }
    }
}

private fun Color.opacityCompat(alpha: Float): Color = this.copy(alpha = alpha)

@Composable
private fun ActionBadge(direction: String, action: String) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(DdzCardGreen)
            .padding(horizontal = 6.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Text(direction, color = Color.LightGray, fontSize = 9.sp)
        Text(action, color = DdzGold, fontSize = 10.sp, fontWeight = FontWeight.Black, maxLines = 1)
    }
}
