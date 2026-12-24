package com.tomy.httnavicompanion.ui.cockpit

import com.tomy.httnavicompanion.data.KOnAudioDiskCache
import com.tomy.httnavicompanion.data.KOnDiagnostics
import com.tomy.httnavicompanion.data.KOnLanSyncServer
import com.tomy.httnavicompanion.data.KOnLocalBackupManager

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import kotlinx.coroutines.delay
import android.net.Uri
import android.widget.Toast
import kotlin.concurrent.thread
import androidx.compose.ui.viewinterop.AndroidView
import android.webkit.WebViewClient
import android.webkit.WebView
import android.webkit.WebSettings
import android.webkit.CookieManager
import android.media.MediaPlayer
import android.media.AudioAttributes
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.IntOffset
import kotlin.math.roundToInt
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.audio.*

private val SheetCrimson = Color(0xFFA61E2E)
private val SheetGold = Color(0xFFE0B861)
private val SheetCream = Color(0xFFFAF2E0)
private val SheetDarkBg = Color(0xFF161821)
private val SheetCardBg = Color(0xFF202431)

// 1. Music Library Sheet Dialog (1:1 with iOS v1.6.3 KOnMusicLibraryView including Import Music Button!)
@Composable
fun MusicLibrarySheetDialog(onDismiss: () -> Unit) {
    val context = LocalContext.current
    val app = HTTNaviApp.instance
    val musicMgr = app.musicManager
    val playlist by musicMgr.playlist.collectAsState()
    val currentTrack by musicMgr.currentTrack.collectAsState()
    val isPlaying by musicMgr.isPlaying.collectAsState()
    val currentTime by musicMgr.currentTimeSec.collectAsState()
    val duration by musicMgr.durationSec.collectAsState()
    val playMode by musicMgr.playMode.collectAsState()
    val selectedCat by musicMgr.selectedCategory.collectAsState()
    val statusMsg by musicMgr.libraryStatusMessage.collectAsState()
    val apiHealthMsg by musicMgr.apiHealthSummary.collectAsState()
    val isCheckingHealth by musicMgr.isCheckingApiHealth.collectAsState()
    val isSearchPaginating by musicMgr.isSearchPaginationActive.collectAsState()
    val searchPage by musicMgr.searchResultPage.collectAsState()

    val importMusicLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenMultipleDocuments()
    ) { uris ->
        if (uris.isNotEmpty()) {
            musicMgr.importAudioUris(uris)
            Toast.makeText(context, "正在导入 ${uris.size} 个音频文件...", Toast.LENGTH_SHORT).show()
        }
    }

    val filteredList = remember(playlist, selectedCat) {
        when (selectedCat) {
            MusicCategoryFilter.ALL -> playlist
            MusicCategoryFilter.IMPORTED -> playlist.filter { it.isCustomImport }
            MusicCategoryFilter.READY -> playlist.filter { it.isAvailable }
            else -> playlist.filter { it.category == selectedCat }
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .fillMaxHeight(0.88f)
                .clip(RoundedCornerShape(18.dp))
                .border(2.dp, SheetGold, RoundedCornerShape(18.dp)),
            color = SheetDarkBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
                // Header with iOS-matching Gold "导入音乐" Button!
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(Icons.Default.MusicNote, contentDescription = null, tint = SheetGold)
                        Column {
                            Text("放课后茶会 · 轻音音乐馆", color = SheetCream, fontSize = 15.sp, fontWeight = FontWeight.Black, maxLines = 1)
                            Text(statusMsg, color = SheetGold, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Row(
                                modifier = Modifier.padding(top = 3.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(Color(0xFF2E7D32))
                                        .clickable { musicMgr.runMusicApiHealthCheck() }
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                ) {
                                    Text(
                                        if (isCheckingHealth) "🩺 体检中..." else "🩺 接口体检",
                                        color = Color.White,
                                        fontSize = 9.sp,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                                if (apiHealthMsg.isNotBlank()) {
                                    Text(apiHealthMsg, color = Color.White.copy(alpha = 0.85f), fontSize = 9.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }

                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        // Gold "导入音乐" Button matching iOS KOnMusicLibraryView
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(SheetGold)
                                .clickable {
                                    importMusicLauncher.launch(arrayOf("audio/*", "video/mp4", "application/octet-stream", "*/*"))
                                }
                                .padding(horizontal = 10.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Icon(Icons.Default.FileUpload, contentDescription = "导入音乐", tint = Color.Black, modifier = Modifier.size(14.dp))
                            Text("导入音乐", color = Color.Black, fontSize = 11.sp, fontWeight = FontWeight.Black)
                        }

                        IconButton(onClick = onDismiss, modifier = Modifier.size(32.dp)) {
                            Icon(Icons.Default.Close, contentDescription = null, tint = Color.White)
                        }
                    }
                }

                Spacer(Modifier.height(8.dp))

                // Current Playing Card
                Card(
                    colors = CardDefaults.cardColors(containerColor = SheetCardBg),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth().border(1.dp, SheetGold.copy(alpha = 0.5f), RoundedCornerShape(14.dp))
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(44.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(SheetCrimson)
                                    .border(1.5.dp, SheetGold, RoundedCornerShape(10.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                Icon(Icons.Default.MusicNote, contentDescription = null, tint = SheetGold, modifier = Modifier.size(24.dp))
                            }
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(currentTrack.title, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Black, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text("${currentTrack.artist} · ${currentTrack.album}", color = SheetGold, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                                    Text(
                                        if (currentTrack.isAvailable) "● 已就绪" else "○ 待导入",
                                        color = if (currentTrack.isAvailable) Color(0xFF4CAF50) else Color(0xFFFF9800),
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        softWrap = false
                                    )
                                }
                            }
                        }

                        val progressFraction = if (duration > 0) (currentTime.toFloat() / duration.toFloat()).coerceIn(0f, 1f) else 0f
                        Slider(
                            value = progressFraction,
                            onValueChange = { musicMgr.seekToFraction(it) },
                            colors = SliderDefaults.colors(
                                thumbColor = SheetGold,
                                activeTrackColor = SheetCrimson,
                                inactiveTrackColor = Color.White.copy(alpha = 0.22f)
                            ),
                            modifier = Modifier.fillMaxWidth().height(26.dp)
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 2.dp),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(String.format("%02d:%02d", currentTime / 60, currentTime % 60), color = SheetCream.copy(alpha = 0.85f), fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                            Text(String.format("%02d:%02d", duration / 60, duration % 60), color = SheetCream.copy(alpha = 0.85f), fontSize = 10.sp, fontFamily = FontFamily.Monospace)
                        }

                        Spacer(Modifier.height(4.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(Color.White.copy(alpha = 0.08f))
                                    .clickable { musicMgr.cyclePlayMode() }
                                    .padding(horizontal = 8.dp, vertical = 6.dp)
                            ) {
                                Text(playMode.label, color = SheetGold, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false)
                            }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                IconButton(onClick = { musicMgr.prevTrack() }, modifier = Modifier.size(36.dp)) {
                                    Icon(Icons.Default.SkipPrevious, contentDescription = null, tint = Color.White, modifier = Modifier.size(26.dp))
                                }
                                Box(
                                    modifier = Modifier
                                        .size(44.dp)
                                        .clip(CircleShape)
                                        .background(SheetCrimson)
                                        .border(1.5.dp, SheetGold, CircleShape)
                                        .clickable { musicMgr.togglePlayPause() },
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                        contentDescription = null,
                                        tint = Color.White,
                                        modifier = Modifier.size(24.dp)
                                    )
                                }
                                IconButton(onClick = { musicMgr.nextTrack() }, modifier = Modifier.size(36.dp)) {
                                    Icon(Icons.Default.SkipNext, contentDescription = null, tint = Color.White, modifier = Modifier.size(26.dp))
                                }
                            }
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(SheetGold.copy(alpha = 0.16f))
                                    .border(1.dp, SheetGold.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                                    .clickable {
                                        importMusicLauncher.launch(arrayOf("audio/*", "video/mp4", "application/octet-stream", "*/*"))
                                    }
                                    .padding(horizontal = 8.dp, vertical = 6.dp)
                            ) {
                                Text("+ 导入", color = SheetGold, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false)
                            }
                        }
                    }
                }

                Spacer(Modifier.height(8.dp))

                // Category Filter Tabs
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    MusicCategoryFilter.values().forEach { cat ->
                        val sel = cat == selectedCat
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (sel) SheetCrimson else SheetCardBg)
                                .border(1.dp, if (sel) SheetGold else Color.Transparent, RoundedCornerShape(8.dp))
                                .clickable { musicMgr.selectCategory(cat) }
                                .padding(vertical = 6.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(cat.label, color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                        }
                    }
                }

                Spacer(Modifier.height(8.dp))

                // Track List
                val neCookie by musicMgr.neteaseCookie.collectAsState()
                val nePlaylists by musicMgr.neteasePlaylists.collectAsState()
                val ytSapisid by musicMgr.ytSapisid.collectAsState()
                val ytPlaylists by musicMgr.ytPlaylists.collectAsState()
                    val kgPlaylists by musicMgr.kugouPlaylists.collectAsState()
                val kgCookie by musicMgr.kugouCookie.collectAsState()
                var onlineInput by remember { mutableStateOf("") }
                var showAuthSyncType by remember { mutableStateOf<String?>(null) } // "ne", "yt", "kg"

                if (selectedCat == MusicCategoryFilter.YOUTUBE || selectedCat == MusicCategoryFilter.NETEASE || selectedCat == MusicCategoryFilter.KUGOU) {
                    Column(modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            OutlinedTextField(
                                value = onlineInput,
                                onValueChange = { onlineInput = it },
                                placeholder = {
                                    Text(
                                        when (selectedCat) {
                                            MusicCategoryFilter.YOUTUBE -> "搜歌名/歌手 或 粘贴YT歌单链接"
                                            MusicCategoryFilter.KUGOU -> "搜酷狗歌名 / 歌手..."
                                            else -> "搜歌名/歌手 或 粘贴网易云歌单ID"
                                        },
                                        fontSize = 11.sp
                                    )
                                },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Button(
                                onClick = {
                                    when (selectedCat) {
                                        MusicCategoryFilter.YOUTUBE -> musicMgr.fetchEmbeddedYouTubePlaylist(onlineInput)
                                        MusicCategoryFilter.KUGOU -> musicMgr.searchKugouSongs(onlineInput)
                                        else -> musicMgr.fetchEmbeddedNetease(onlineInput)
                                    }
                                },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = SheetGold, contentColor = Color.Black)
                            ) { Text("搜歌/拉取", fontWeight = FontWeight.Bold, fontSize = 11.sp) }
                            Spacer(modifier = Modifier.width(4.dp))
                            when (selectedCat) {
                                MusicCategoryFilter.NETEASE -> {
                                    Button(
                                        onClick = { if (neCookie.isBlank()) showAuthSyncType = "ne" else musicMgr.logoutNetease() },
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = if (neCookie.isBlank()) Color(0xFFB82F42) else Color(0xFF238F54),
                                            contentColor = Color.White
                                        )
                                    ) { Text(if (neCookie.isBlank()) "登录" else "已登", fontWeight = FontWeight.Bold, fontSize = 11.sp) }
                                }
                                MusicCategoryFilter.KUGOU -> {
                                    Button(
                                        onClick = { if (kgCookie.isBlank()) showAuthSyncType = "kg" else musicMgr.logoutKugou() },
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = if (kgCookie.isBlank()) Color(0xFFB82F42) else Color(0xFF238F54),
                                            contentColor = Color.White
                                        )
                                    ) { Text(if (kgCookie.isBlank()) "登录" else "已登", fontWeight = FontWeight.Bold, fontSize = 11.sp) }
                                }
                                else -> {
                                    Button(
                                        onClick = { if (ytSapisid.isBlank()) showAuthSyncType = "yt" else musicMgr.logoutYouTube() },
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = if (ytSapisid.isBlank()) Color(0xFFB82F42) else Color(0xFF238F54),
                                            contentColor = Color.White
                                        )
                                    ) { Text(if (ytSapisid.isBlank()) "登录" else "已登", fontWeight = FontWeight.Bold, fontSize = 11.sp) }
                                }
                            }
                        }

                        val activePls = when (selectedCat) {
                            MusicCategoryFilter.NETEASE -> nePlaylists
                            MusicCategoryFilter.YOUTUBE -> ytPlaylists
                            MusicCategoryFilter.KUGOU -> kgPlaylists
                            else -> emptyList()
                        }
                        if (activePls.isNotEmpty()) {
                            Spacer(modifier = Modifier.height(4.dp))
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                items(activePls.size) { idx ->
                                    val pl = activePls[idx]
                                    Text(
                                        text = "📁 ${pl.second}",
                                        color = SheetGold,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(Color.White.copy(alpha = 0.1f))
                                            .clickable {
                                                when (selectedCat) {
                                                    MusicCategoryFilter.NETEASE -> musicMgr.fetchEmbeddedNeteasePlaylist(pl.first)
                                                    MusicCategoryFilter.KUGOU -> musicMgr.fetchKugouPlaylistById(pl.first)
                                                    else -> musicMgr.fetchEmbeddedYouTubePlaylist(pl.first)
                                                }
                                            }
                                            .padding(horizontal = 8.dp, vertical = 4.dp)
                                    )
                                }
                            }
                        }
                    }
                }

                showAuthSyncType?.let { authMode ->
                    Dialog(onDismissRequest = { showAuthSyncType = null }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
                        Surface(
                            modifier = Modifier.fillMaxWidth(0.92f).fillMaxHeight(0.82f).clip(RoundedCornerShape(14.dp)),
                            color = SheetDarkBg
                        ) {
                            Column(modifier = Modifier.fillMaxSize()) {
                                var kgUseQrMode by remember(authMode) { mutableStateOf(authMode == "kg") }
                                var kgQrKey by remember(authMode) { mutableStateOf<String?>(null) }
                                var kgQrBmp by remember(authMode) { mutableStateOf<Bitmap?>(null) }
                                var kgQrStatus by remember(authMode) { mutableStateOf("正在生成酷狗概念版 VIP 扫码二维码...") }
                                var kgQrRefreshSeq by remember(authMode) { mutableIntStateOf(0) }

                                if (authMode == "kg" && kgUseQrMode) {
                                    LaunchedEffect(kgQrRefreshSeq) {
                                        kgQrStatus = "正在生成酷狗概念版 VIP 二维码..."
                                        kgQrKey = null
                                        kgQrBmp = null
                                        musicMgr.createKugouQrCode { key, imgUrl, err ->
                                            if (err != null || key.isNullOrBlank() || imgUrl.isNullOrBlank()) {
                                                kgQrStatus = "⚠️ ${err ?: "二维码生成失败"}"
                                            } else {
                                                kgQrKey = key
                                                kgQrStatus = "请用「酷狗概念版」或「酷狗音乐」App 扫描二维码（可截屏到相册扫码）"
                                                thread(isDaemon = true) {
                                                    val bmp = runCatching {
                                                        if (imgUrl.startsWith("data:", ignoreCase = true)) {
                                                            val b64 = imgUrl.substringAfter(",", imgUrl)
                                                            val raw = android.util.Base64.decode(b64, android.util.Base64.DEFAULT)
                                                            BitmapFactory.decodeByteArray(raw, 0, raw.size)
                                                        } else {
                                                            val conn = java.net.URL(imgUrl).openConnection() as java.net.HttpURLConnection
                                                            conn.connectTimeout = 8000; conn.readTimeout = 8000
                                                            BitmapFactory.decodeStream(conn.inputStream)
                                                        }
                                                    }.getOrNull()
                                                    android.os.Handler(android.os.Looper.getMainLooper()).post {
                                                        kgQrBmp = bmp
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    LaunchedEffect(kgQrKey, kgUseQrMode) {
                                        val activeKey = kgQrKey ?: return@LaunchedEffect
                                        while (kgUseQrMode && showAuthSyncType == "kg" && kgQrKey == activeKey) {
                                            delay(2000L)
                                            musicMgr.pollKugouQrStatus(activeKey) { st, ck, nick ->
                                                when (st) {
                                                    0 -> kgQrStatus = "⚠️ 二维码已过期，请点击下方「刷新二维码」"
                                                    2 -> kgQrStatus = "📱 已扫码，请在酷狗概念版 App 上点击「确认登录」"
                                                    4 -> {
                                                        if (!ck.isNullOrBlank()) {
                                                            kgQrStatus = "✅ 扫码成功（${nick ?: "酷狗VIP"}），正在同步 VIP 权益..."
                                                            musicMgr.saveKugouLogin(ck)
                                                            showAuthSyncType = null
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }

                                var neUseQrMode by remember(authMode) { mutableStateOf(true) }
                                var neQrRefreshSeq by remember(authMode) { mutableStateOf(0) }
                                var neQrActiveKey by remember(authMode) { mutableStateOf("") }
                                var neQrBmp by remember(authMode) { mutableStateOf<android.graphics.Bitmap?>(null) }
                                var neQrStatus by remember(authMode) { mutableStateOf("正在生成网易云登录二维码...") }

                                LaunchedEffect(authMode, neUseQrMode, neQrRefreshSeq) {
                                    if (authMode == "ne" && neUseQrMode) {
                                        neQrBmp = null
                                        neQrActiveKey = ""
                                        neQrStatus = "正在生成网易云登录二维码..."
                                        musicMgr.createNeteaseQrCode { key, qrUrl, err ->
                                            if (key != null && qrUrl != null) {
                                                neQrActiveKey = key
                                                neQrStatus = "请用手机【网易云音乐 App】扫码并确认登录♪"
                                                Thread {
                                                    runCatching {
                                                        val enc = java.net.URLEncoder.encode(qrUrl, "UTF-8")
                                                        val imgConn = java.net.URL("https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=$enc").openConnection() as java.net.HttpURLConnection
                                                        imgConn.connectTimeout = 7000; imgConn.readTimeout = 7000
                                                        val b = android.graphics.BitmapFactory.decodeStream(imgConn.inputStream)
                                                        imgConn.disconnect()
                                                        android.os.Handler(android.os.Looper.getMainLooper()).post { neQrBmp = b }
                                                    }
                                                }.start()
                                            } else {
                                                neQrStatus = "⚠️ 二维码获取失败（${err ?: "请点刷新"}）"
                                            }
                                        }
                                        while (showAuthSyncType == "ne" && neUseQrMode) {
                                            kotlinx.coroutines.delay(1800L)
                                            if (neQrActiveKey.isNotBlank()) {
                                                musicMgr.pollNeteaseQrStatus(neQrActiveKey) { code, cookie ->
                                                    when (code) {
                                                        803 -> {
                                                            neQrStatus = "✅ 授权成功，正在同步歌单..."
                                                            if (!cookie.isNullOrBlank()) musicMgr.saveNeteaseLogin(cookie)
                                                            showAuthSyncType = null
                                                        }
                                                        802 -> neQrStatus = "✅ 已扫码(802)，请在手机网易云点【确认登录】♪"
                                                        800 -> {
                                                            neQrActiveKey = ""
                                                            neQrStatus = "⚠️ 二维码已过期(800)，请点击下方「🔄 刷新二维码」"
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    } else if (authMode == "ne" && !neUseQrMode) {
                                        // 网页 SPA 登录不触发 onPageFinished，每 1.5s 主动轮询 Cookie 自动转跳！
                                        while (showAuthSyncType == "ne" && !neUseQrMode) {
                                            kotlinx.coroutines.delay(1500L)
                                            val ck = CookieManager.getInstance().getCookie("https://music.163.com") ?: ""
                                            if (ck.contains("MUSIC_U=")) {
                                                musicMgr.saveNeteaseLogin(ck)
                                                showAuthSyncType = null
                                                break
                                            }
                                        }
                                    }
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    TextButton(onClick = {
                                        if (authMode == "ne") {
                                            val ck = CookieManager.getInstance().getCookie("https://music.163.com") ?: ""
                                            if (ck.isNotBlank()) musicMgr.saveNeteaseLogin(ck)
                                        } else if (authMode == "kg") {
                                            if (!kgUseQrMode) {
                                                val ck = CookieManager.getInstance().getCookie("https://m.kugou.com") ?: ""
                                                if (ck.isNotBlank()) musicMgr.saveKugouLogin(ck)
                                            }
                                        } else {
                                            val cm = CookieManager.getInstance()
                                            cm.flush()
                                            val mergedMap = LinkedHashMap<String, String>()
                                            for (domainUrl in listOf(
                                                "https://accounts.google.com",
                                                "https://www.youtube.com",
                                                "https://m.youtube.com",
                                                "https://music.youtube.com"
                                            )) {
                                                val raw = cm.getCookie(domainUrl) ?: continue
                                                for (part in raw.split(";")) {
                                                    val eq = part.indexOf('=')
                                                    if (eq > 0) {
                                                        val k = part.substring(0, eq).trim()
                                                        val v = part.substring(eq + 1).trim()
                                                        if (k.isNotEmpty()) mergedMap[k] = v
                                                    }
                                                }
                                            }
                                            val ck = mergedMap.entries.joinToString("; ") { "${it.key}=${it.value}" }
                                            val sap = mergedMap["__Secure-3PAPISID"]
                                                ?: mergedMap["SAPISID"]
                                                ?: mergedMap["__Secure-1PAPISID"]
                                                ?: ""
                                            musicMgr.saveYouTubeLogin(ck, sap)
                                        }
                                        showAuthSyncType = null
                                    }) { Text(if (authMode == "kg" && kgUseQrMode) "完成" else "同步并返回", color = SheetGold, fontWeight = FontWeight.Bold) }
                                    Text(
                                        when (authMode) {
                                            "ne" -> "登录网易云"
                                            "kg" -> "登录酷狗 / 概念版 VIP"
                                            else -> "登录 YT Music"
                                        },
                                        color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold
                                    )
                                    TextButton(onClick = { showAuthSyncType = null }) { Text("取消", color = Color.White) }
                                }

                                if (authMode == "ne") {
                                    Row(
                                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Button(
                                            onClick = { neUseQrMode = true },
                                            colors = ButtonDefaults.buttonColors(containerColor = if (neUseQrMode) SheetGold else Color.White.copy(alpha = 0.12f)),
                                            modifier = Modifier.weight(1f)
                                        ) { Text("📱 网易云扫码 (推荐)", color = if (neUseQrMode) Color.Black else Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                        Button(
                                            onClick = { neUseQrMode = false },
                                            colors = ButtonDefaults.buttonColors(containerColor = if (!neUseQrMode) SheetGold else Color.White.copy(alpha = 0.12f)),
                                            modifier = Modifier.weight(1f)
                                        ) { Text("🌐 网页登录", color = if (!neUseQrMode) Color.Black else Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold) }
                                    }
                                }
                                if (authMode == "kg") {
                                    Row(
                                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Button(
                                            onClick = { kgUseQrMode = true },
                                            colors = ButtonDefaults.buttonColors(containerColor = if (kgUseQrMode) SheetGold else Color.White.copy(alpha = 0.12f)),
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Text("📱 概念版扫码 (VIP推荐)", color = if (kgUseQrMode) Color.Black else Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                        }
                                        Button(
                                            onClick = { kgUseQrMode = false },
                                            colors = ButtonDefaults.buttonColors(containerColor = if (!kgUseQrMode) SheetGold else Color.White.copy(alpha = 0.12f)),
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Text("🌐 网页登录", color = if (!kgUseQrMode) Color.Black else Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }

                                if (authMode == "ne" && neUseQrMode) {
                                    Column(
                                        modifier = Modifier.fillMaxWidth().weight(1f).padding(18.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.Center
                                    ) {
                                        Box(
                                            modifier = Modifier.size(216.dp).clip(RoundedCornerShape(14.dp)).background(Color.White).padding(10.dp),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            val bmp = neQrBmp
                                            if (bmp != null) {
                                                Image(bitmap = bmp.asImageBitmap(), contentDescription = "网易云登录二维码", modifier = Modifier.fillMaxSize())
                                            } else {
                                                CircularProgressIndicator(color = SheetCrimson)
                                            }
                                        }
                                        Spacer(Modifier.height(14.dp))
                                        Text(neQrStatus, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                                        Spacer(Modifier.height(14.dp))
                                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                            Button(
                                                onClick = { neQrRefreshSeq += 1 },
                                                colors = ButtonDefaults.buttonColors(containerColor = SheetGold)
                                            ) { Text("🔄 刷新二维码", color = Color.Black, fontWeight = FontWeight.Bold) }
                                            Button(
                                                onClick = {
                                                    if (neQrActiveKey.isNotBlank()) {
                                                        neQrStatus = "正在检查网易云授权状态..."
                                                        musicMgr.pollNeteaseQrStatus(neQrActiveKey) { code, cookie ->
                                                            when (code) {
                                                                803 -> {
                                                                    neQrStatus = "✅ 授权成功，正在同步歌单..."
                                                                    if (!cookie.isNullOrBlank()) musicMgr.saveNeteaseLogin(cookie)
                                                                    showAuthSyncType = null
                                                                }
                                                                802 -> neQrStatus = "✅ 已扫码(802)，请在网易云点【确认登录】"
                                                                800 -> { neQrActiveKey = ""; neQrStatus = "⚠️ 二维码已过期，请点刷新" }
                                                                else -> neQrStatus = "当前状态($code)：尚未检测到确认，请再点一次或刷新"
                                                            }
                                                        }
                                                    }
                                                },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF22C55E))
                                            ) { Text("✅ 我已确认", color = Color.Black, fontWeight = FontWeight.Bold) }
                                        }
                                    }
                                } else if (authMode == "kg" && kgUseQrMode) {
                                    Column(
                                        modifier = Modifier.fillMaxWidth().weight(1f).padding(18.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.Center
                                    ) {
                                        Box(
                                            modifier = Modifier.size(216.dp).clip(RoundedCornerShape(14.dp)).background(Color.White).padding(10.dp),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            val bmp = kgQrBmp
                                            if (bmp != null) {
                                                Image(bitmap = bmp.asImageBitmap(), contentDescription = "酷狗概念版登录二维码", modifier = Modifier.fillMaxSize())
                                            } else {
                                                CircularProgressIndicator(color = SheetCrimson)
                                            }
                                        }
                                        Spacer(Modifier.height(14.dp))
                                        Text(kgQrStatus, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                                        Spacer(Modifier.height(8.dp))
                                        Text(
                                            "💡 酷狗概念版 VIP 必须使用 App 扫码获取客户端 Token（网页版 m.kugou.com 无概念版 VIP 播歌权限）。扫码后自动保存并同步歌单！",
                                            color = Color.White.copy(alpha = 0.72f),
                                            fontSize = 11.sp
                                        )
                                        Spacer(Modifier.height(14.dp))
                                        Button(
                                            onClick = { kgQrRefreshSeq += 1 },
                                            colors = ButtonDefaults.buttonColors(containerColor = SheetGold)
                                        ) { Text("🔄 刷新二维码", color = Color.Black, fontWeight = FontWeight.Bold) }
                                    }
                                } else {
                                    AndroidView(
                                        modifier = Modifier.fillMaxWidth().weight(1f),
                                        factory = { ctx ->
                                            WebView(ctx).apply {
                                                settings.javaScriptEnabled = true
                                                settings.domStorageEnabled = true
                                                settings.userAgentString = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
                                                CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                                                webViewClient = object : WebViewClient() {
                                                    override fun onPageFinished(view: WebView?, url: String?) {
                                                        super.onPageFinished(view, url)
                                                        val u = url ?: return
                                                        if (authMode == "ne" && u.contains("music.163.com")) {
                                                            val ck = CookieManager.getInstance().getCookie("https://music.163.com") ?: ""
                                                            if (ck.contains("MUSIC_U=")) {
                                                                musicMgr.saveNeteaseLogin(ck)
                                                                showAuthSyncType = null
                                                            }
                                                        } else if (authMode == "kg" && u.contains("kugou.com")) {
                                                            view?.evaluateJavascript("setTimeout(function(){var els=document.querySelectorAll('a,button,span,div');for(var i=0;i<els.length;i++){var t=(els[i].innerText||'').trim();if(t==='登录'||t==='立即登录'){els[i].click();break;}}},600);", null)
                                                        } else if (authMode == "yt" && u.contains("music.youtube.com")) {
                                                            val cm = CookieManager.getInstance()
                                                            cm.flush()
                                                            val mergedMap = LinkedHashMap<String, String>()
                                                            for (domainUrl in listOf(
                                                                "https://accounts.google.com",
                                                                "https://www.youtube.com",
                                                                "https://m.youtube.com",
                                                                "https://music.youtube.com"
                                                            )) {
                                                                val raw = cm.getCookie(domainUrl) ?: continue
                                                                for (part in raw.split(";")) {
                                                                    val eq = part.indexOf('=')
                                                                    if (eq > 0) {
                                                                        val k = part.substring(0, eq).trim()
                                                                        val v = part.substring(eq + 1).trim()
                                                                        if (k.isNotEmpty()) mergedMap[k] = v
                                                                    }
                                                                }
                                                            }
                                                            val ck = mergedMap.entries.joinToString("; ") { "${it.key}=${it.value}" }
                                                            val sap = mergedMap["__Secure-3PAPISID"]
                                                                ?: mergedMap["SAPISID"]
                                                                ?: mergedMap["__Secure-1PAPISID"]
                                                                ?: ""
                                                            if (sap.isNotBlank()) {
                                                                musicMgr.saveYouTubeLogin(ck, sap)
                                                                showAuthSyncType = null
                                                            }
                                                        }
                                                    }
                                                }
                                                loadUrl(
                                                    when (authMode) {
                                                        "ne" -> "https://music.163.com/#/login"
                                                        "kg" -> "https://m.kugou.com/"
                                                        else -> "https://music.youtube.com/"
                                                    }
                                                )
                                            }
                                        },
                                        onRelease = { wv ->
                                            runCatching { wv.stopLoading() }
                                            runCatching { wv.loadUrl("about:blank") }
                                            runCatching { wv.destroy() }
                                        }
                                    )
                                }
                            }
                        }
                    }
                }

                val paginating = isSearchPaginating &&
                    (selectedCat == MusicCategoryFilter.YOUTUBE || selectedCat == MusicCategoryFilter.NETEASE || selectedCat == MusicCategoryFilter.KUGOU) &&
                    filteredList.size > musicMgr.searchPageSize
                val totalPages = if (paginating) ((filteredList.size + musicMgr.searchPageSize - 1) / musicMgr.searchPageSize).coerceAtLeast(1) else 1
                val safePage = searchPage.coerceIn(0, (totalPages - 1).coerceAtLeast(0))
                val displayedList = if (paginating) {
                    val startIdx = safePage * musicMgr.searchPageSize
                    val endIdx = minOf(filteredList.size, startIdx + musicMgr.searchPageSize)
                    filteredList.subList(startIdx, endIdx)
                } else filteredList

                LazyColumn(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    items(displayedList) { song ->
                        val isCur = song.trackNumber == currentTrack.trackNumber
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (isCur) SheetCrimson.copy(alpha = 0.32f) else SheetCardBg)
                                .border(1.dp, if (isCur) SheetGold.copy(alpha = 0.7f) else Color.White.copy(alpha = 0.06f), RoundedCornerShape(10.dp))
                                .clickable { musicMgr.playSong(song) }
                                .padding(horizontal = 10.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                String.format("%02d", song.trackNumber),
                                color = if (isCur) SheetGold else Color.Gray,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 11.sp,
                                softWrap = false
                            )
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                                Text(
                                    song.title,
                                    color = if (isCur) SheetGold else Color.White,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    "${song.artist} · ${song.album}",
                                    color = Color.LightGray,
                                    fontSize = 10.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .background(if (song.isAvailable) Color(0xFF4CAF50).copy(alpha = 0.16f) else Color(0xFFFF9800).copy(alpha = 0.14f))
                                        .padding(horizontal = 6.dp, vertical = 2.dp)
                                ) {
                                    Text(
                                        if (song.isAvailable) "已就绪" else "待放入",
                                        color = if (song.isAvailable) Color(0xFF4CAF50) else Color(0xFFFF9800),
                                        fontSize = 9.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        softWrap = false
                                    )
                                }
                                Text(song.durationFormatted, color = SheetCream.copy(alpha = 0.8f), fontSize = 10.sp, fontFamily = FontFamily.Monospace, softWrap = false)
                                if (song.localFilePath != null) {
                                    IconButton(
                                        onClick = { musicMgr.deleteSongFile(song) },
                                        modifier = Modifier.size(22.dp)
                                    ) {
                                        Icon(Icons.Default.Delete, contentDescription = "移除", tint = Color(0xFFFF5252), modifier = Modifier.size(15.dp))
                                    }
                                } else if (selectedCat == MusicCategoryFilter.READY && song.isAvailable) {
                                    Text(
                                        text = "删除缓存",
                                        color = Color.White,
                                        fontSize = 10.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .background(Color(0xFFC62828))
                                            .clickable { musicMgr.removeSongCache(song) }
                                            .padding(horizontal = 6.dp, vertical = 3.dp)
                                    )
                                }
                            }
                        }
                    }
                    if (paginating) {
                        item {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(top = 8.dp, bottom = 6.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                TextButton(
                                    onClick = { if (safePage > 0) musicMgr.setSearchResultPage(safePage - 1) },
                                    enabled = safePage > 0
                                ) {
                                    Text("◀ 上一页", color = if (safePage > 0) SheetGold else Color.Gray, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                }
                                Text(
                                    "第 ${safePage + 1} / $totalPages 页（共 ${filteredList.size} 首）",
                                    color = SheetGold,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold
                                )
                                TextButton(
                                    onClick = { if (safePage + 1 < totalPages) musicMgr.setSearchResultPage(safePage + 1) },
                                    enabled = safePage + 1 < totalPages
                                ) {
                                    Text("下一页 ▶", color = if (safePage + 1 < totalPages) SheetGold else Color.Gray, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

// 2. RM-500HTT Album & Outfit Sheet Dialog
@Composable
fun RM500AlbumAndOutfitSheetDialog(
    initialTab: Int = 0,
    onDismiss: () -> Unit
) {
    val app = HTTNaviApp.instance
    val manager = app.audioPlayerManager
    val lang by manager.language.collectAsState()
    val currentOutfit by manager.arrowOutfit.collectAsState()
    val selectedChar by manager.selectedCharacter.collectAsState()
    val activeAllChar by manager.activeAllMemberChar.collectAsState()
    val navArrowBmp by manager.currentNavArrowBitmap.collectAsState()

    var selectedTab by remember { mutableStateOf(initialTab) }
    var selectedCGIndex by remember { mutableStateOf(1) }

    val episodeTitles = remember {
        listOf(
            "けいおん！ #1 廃部！", "けいおん！ #2 楽器！", "けいおん！ #3 特訓！", "けいおん！ #4 合宿！",
            "けいおん！ #5 顧問！", "けいおん！ #6 学園祭！", "けいおん！ #7 クリスマス！", "けいおん！ #8 新歓！",
            "けいおん！ #9 新入部員！", "けいおん！ #10 また合宿！", "けいおん！ #11 ピンチ！", "けいおん！ 最終回 軽音！",
            "けいおん！！ #1 高3！", "けいおん！！ #2 整頓！", "けいおん！！ #3 ドラマー！", "けいおん！！ #4 修学旅行！",
            "けいおん！！ #5 お留守番！", "けいおん！！ #6 梅雨！", "けいおん！！ #7 お茶会！", "けいおん！！ #8 進路！",
            "けいおん！！ #9 期末試験！", "けいおん！！ #10 先生！", "けいおん！！ #11 暑い！", "けいおん！！ #12 夏フェス！",
            "けいおん！！ #13 残暑見舞い！", "けいおん！！ #14 夏期講習！", "けいおん！！ #15 マラソン大会！", "けいおん！！ #16 先輩！",
            "けいおん！！ #17 部室がない！", "けいおん！！ #18 主役！", "けいおん！！ #19 ロミジュリ！", "けいおん！！ #20 またまた学園祭！",
            "けいおん！！ #21 卒業アルバム！", "けいおん！！ #22 受験！", "けいおん！！ #23 放課後！", "けいおん！！ 最終回 卒業式！"
        )
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .fillMaxHeight(0.90f)
                .clip(RoundedCornerShape(18.dp))
                .border(2.dp, SheetGold, RoundedCornerShape(18.dp)),
            color = SheetDarkBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
                // Top Segmented Tabs + Close
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(modifier = Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("导航车标换装", "RM-500HTT纪念相册", "作者与BUG反馈").forEachIndexed { idx, title ->
                            val sel = selectedTab == idx
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (sel) SheetCrimson else SheetCardBg)
                                    .border(1.dp, if (sel) SheetGold else Color.Transparent, RoundedCornerShape(8.dp))
                                    .clickable { selectedTab = idx }
                                    .padding(vertical = 8.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(title, color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                            }
                        }
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = null, tint = Color.White)
                    }
                }

                Spacer(Modifier.height(10.dp))

                when (selectedTab) {
                    0 -> {
                        // Outfit Tab
                        Column(
                            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Card(
                                colors = CardDefaults.cardColors(containerColor = SheetCardBg),
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.fillMaxWidth().border(1.dp, SheetGold, RoundedCornerShape(14.dp))
                            ) {
                                Column(
                                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally
                                ) {
                                    Text("当前地图自车导航箭头与立绘预览", color = SheetGold, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                    Spacer(Modifier.height(8.dp))
                                    Row(
                                        horizontalArrangement = Arrangement.spacedBy(24.dp),
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        val arrowBmp = navArrowBmp
                                        if (arrowBmp != null) {
                                            Image(
                                                bitmap = arrowBmp.asImageBitmap(),
                                                contentDescription = null,
                                                filterQuality = FilterQuality.None,
                                                modifier = Modifier.size(90.dp, 115.dp)
                                            )
                                        }
                                        val stgBmp = remember(selectedChar, activeAllChar, currentOutfit) {
                                            app.assetDecryptor.getRM500StageIcon(selectedChar, activeAllChar, currentOutfit, 0)
                                        }
                                        if (stgBmp != null) {
                                            Image(
                                                bitmap = stgBmp.asImageBitmap(),
                                                contentDescription = null,
                                                modifier = Modifier.size(95.dp).clip(RoundedCornerShape(12.dp))
                                            )
                                        }
                                    }
                                    Spacer(Modifier.height(6.dp))
                                    Text(
                                        "${selectedChar.displayName(lang)} · ${currentOutfit.title(lang)}",
                                        color = Color.White,
                                        fontWeight = FontWeight.Black,
                                        fontSize = 14.sp
                                    )
                                }
                            }

                            Text("选择 RM-500HTT 官方角色车标造型：", color = SheetCream, fontSize = 12.sp, fontWeight = FontWeight.Bold)

                            RM500ArrowOutfit.values().forEach { outfit ->
                                val isSel = currentOutfit == outfit
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(if (isSel) SheetCrimson else SheetCardBg)
                                        .border(1.5.dp, if (isSel) SheetGold else Color.White.copy(alpha = 0.12f), RoundedCornerShape(10.dp))
                                        .clickable { manager.selectArrowOutfit(outfit) }
                                        .padding(horizontal = 14.dp, vertical = 10.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(outfit.title(lang), color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    if (isSel) {
                                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = SheetGold)
                                    }
                                }
                            }
                        }
                    }

                    1 -> {
                        // 36 Episode CG Album Tab (1:1 iOS RM-500HTT Album Grid)
                        Column(
                            modifier = Modifier.fillMaxSize(),
                            horizontalAlignment = Alignment.CenterHorizontally
                        ) {
                            val cgName = String.format("rm_cg_%02d", selectedCGIndex)
                            val cgBmp = remember(selectedCGIndex) {
                                app.assetDecryptor.getSpriteBitmap(cgName)
                            }
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .height(175.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(Color.Black.copy(alpha = 0.45f))
                                    .border(1.5.dp, SheetGold, RoundedCornerShape(12.dp)),
                                contentAlignment = Alignment.Center
                            ) {
                                if (cgBmp != null) {
                                    Image(
                                        bitmap = cgBmp.asImageBitmap(),
                                        contentDescription = null,
                                        contentScale = ContentScale.Fit,
                                        modifier = Modifier.fillMaxSize().padding(4.dp)
                                    )
                                } else {
                                    Text("CG #$selectedCGIndex", color = SheetGold, fontSize = 14.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                TextButton(
                                    onClick = { selectedCGIndex = if (selectedCGIndex <= 1) 36 else selectedCGIndex - 1 },
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                                ) {
                                    Text("◀ 上一张", color = SheetGold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                                Text(
                                    "$selectedCGIndex / 36 · ${episodeTitles.getOrElse(selectedCGIndex - 1) { "K-ON! #$selectedCGIndex" }}",
                                    color = SheetCream,
                                    fontWeight = FontWeight.Black,
                                    fontSize = 11.5.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f)
                                )
                                TextButton(
                                    onClick = { selectedCGIndex = if (selectedCGIndex >= 36) 1 else selectedCGIndex + 1 },
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                                ) {
                                    Text("下一张 ▶", color = SheetGold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                            Spacer(Modifier.height(4.dp))

                            LazyVerticalGrid(
                                columns = GridCells.Fixed(3),
                                modifier = Modifier.weight(1f),
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                items((1..36).toList()) { idx ->
                                    val sel = idx == selectedCGIndex
                                    val thumbName = String.format("rm_cg_%02d", idx)
                                    val thumbBmp = remember(idx) { app.assetDecryptor.getSpriteBitmap(thumbName) }
                                    val epTitle = episodeTitles.getOrElse(idx - 1) { "#$idx" }
                                    Column(
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(if (sel) SheetCrimson.copy(alpha = 0.65f) else SheetCardBg)
                                            .border(if (sel) 1.5.dp else 1.dp, if (sel) SheetGold else Color.White.copy(alpha = 0.14f), RoundedCornerShape(8.dp))
                                            .clickable { selectedCGIndex = idx }
                                            .padding(4.dp),
                                        horizontalAlignment = Alignment.CenterHorizontally
                                    ) {
                                        if (thumbBmp != null) {
                                            Image(
                                                bitmap = thumbBmp.asImageBitmap(),
                                                contentDescription = epTitle,
                                                contentScale = ContentScale.Crop,
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .height(54.dp)
                                                    .clip(RoundedCornerShape(6.dp))
                                            )
                                        } else {
                                            Box(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .height(54.dp)
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .background(Color.Black.copy(alpha = 0.35f)),
                                                contentAlignment = Alignment.Center
                                            ) {
                                                Text("#$idx", color = SheetGold, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                        Spacer(Modifier.height(3.dp))
                                        Text(
                                            epTitle,
                                            color = if (sel) SheetGold else Color.White,
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 9.5.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }
                        }
                    }

                    2 -> {
                        // Author & P1/P2/P3/P4 Feedback Tab
                        AboutAndFeedbackContent(manager = manager)
                    }
                }
            }
        }
    }
}

// 3. About & P1/P2/P3/P4 QR Feedback View
data class SocialQRPlatform(
    val title: String,
    val accountLabel: String,
    val copyValue: String,
    val assetImageName: String,
    val appUri: String,
    val webUrl: String,
    val badgeColor: Color
)

@Composable
fun AboutAndFeedbackContent(manager: AudioPlayerManager) {
    val context = LocalContext.current
    val app = HTTNaviApp.instance
    var previewBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var previewTitle by remember { mutableStateOf("") }

    val platforms = remember {
        listOf(
            SocialQRPlatform(
                title = "抖音 (Douyin)",
                accountLabel = "不懂二次元的君殇 · 抖音号: 363314224",
                copyValue = "363314224",
                assetImageName = "qr_douyin_square.jpg",
                appUri = "snssdk1128://user/profile/94609777686",
                webUrl = "https://www.douyin.com",
                badgeColor = Color(0xFFFE2C55)
            ),
            SocialQRPlatform(
                title = "Instagram",
                accountLabel = "@tomy.au1015",
                copyValue = "tomy.au1015",
                assetImageName = "qr_instagram_square.jpg",
                appUri = "instagram://user?username=tomy.au1015",
                webUrl = "https://www.instagram.com/tomy.au1015",
                badgeColor = Color(0xFFE1306C)
            ),
            SocialQRPlatform(
                title = "哔哩哔哩 (Bilibili)",
                accountLabel = "小君殇 · UID: 239899475",
                copyValue = "239899475",
                assetImageName = "qr_bilibili_square.jpg",
                appUri = "bilibili://space/239899475",
                webUrl = "https://space.bilibili.com/239899475",
                badgeColor = Color(0xFFFB7299)
            ),
            SocialQRPlatform(
                title = "小红书 (Xiaohongshu)",
                accountLabel = "小君殇 · 小红书号: 638021380",
                copyValue = "638021380",
                assetImageName = "qr_xiaohongshu_square.jpg",
                appUri = "xhsdiscover://user/638021380",
                webUrl = "https://www.xiaohongshu.com",
                badgeColor = Color(0xFFFF2442)
            )
        )
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // App Author Header
            Card(
                colors = CardDefaults.cardColors(containerColor = SheetCardBg),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth().border(1.dp, SheetGold, RoundedCornerShape(14.dp))
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text("放课后茶会伴侣 (HTT-NaviCompanion)", color = Color.White, fontWeight = FontWeight.Black, fontSize = 16.sp)
                    Spacer(Modifier.height(4.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            "版本 ${manager.appShortVersion} (v${manager.appVersion})",
                            color = SheetGold,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier
                                .background(Color.White.copy(alpha = 0.1f), RoundedCornerShape(6.dp))
                                .padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                        Text(
                            manager.appAuthorLabel(),
                            color = SheetCream,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier
                                .background(SheetCrimson, RoundedCornerShape(6.dp))
                                .padding(horizontal = 8.dp, vertical = 3.dp)
                        )
                    }
                    Spacer(Modifier.height(4.dp))
                    Text("点击任意二维码图片可放大全屏预览，或点击按钮一键复制账号/跳转App", color = Color.LightGray, fontSize = 10.sp, textAlign = TextAlign.Center)
                }
            }

            // 4 QR Cards
            platforms.forEach { pf ->
                val bmp = remember(pf.assetImageName) {
                    app.assetDecryptor.getAssetBitmap(pf.assetImageName)
                }
                Card(
                    colors = CardDefaults.cardColors(containerColor = SheetCardBg),
                    shape = RoundedCornerShape(14.dp),
                    modifier = Modifier.fillMaxWidth().border(1.dp, pf.badgeColor.copy(alpha = 0.6f), RoundedCornerShape(14.dp))
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        if (bmp != null) {
                            Image(
                                bitmap = bmp.asImageBitmap(),
                                contentDescription = pf.title,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .size(86.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .border(1.5.dp, SheetGold, RoundedCornerShape(10.dp))
                                    .clickable {
                                        previewBitmap = bmp
                                        previewTitle = "${pf.title} · ${pf.accountLabel}"
                                    }
                            )
                        }
                        Column(
                            modifier = Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text(pf.title, color = pf.badgeColor, fontWeight = FontWeight.Black, fontSize = 14.sp)
                            Text(pf.accountLabel, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = {
                                        val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                        cb.setPrimaryClip(ClipData.newPlainText("account", pf.copyValue))
                                        Toast.makeText(context, "已复制: ${pf.copyValue}", Toast.LENGTH_SHORT).show()
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = Color.White.copy(alpha = 0.14f)),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier.height(30.dp)
                                ) {
                                    Text("复制账号", color = SheetGold, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                                Button(
                                    onClick = {
                                        try {
                                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(pf.appUri)))
                                        } catch (_: Exception) {
                                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(pf.webUrl)))
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = pf.badgeColor),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                    shape = RoundedCornerShape(8.dp),
                                    modifier = Modifier.height(30.dp)
                                ) {
                                    Text("打开App", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }

            // 端侧黑匣子诊断、局域网互传、自定义语音包与本地缓存工具箱（1:1 对齐 iOS KOnCoreModules）
            val lanRunning by KOnLanSyncServer.isRunning.collectAsState()
            val lanPin by KOnLanSyncServer.pinCode.collectAsState()
            val lanEndpoint by KOnLanSyncServer.localEndpointText.collectAsState()
            val lanLog by KOnLanSyncServer.lastSyncLog.collectAsState()
            var cacheStats by remember { mutableStateOf(KOnAudioDiskCache.cacheStatsText(context)) }
            var voicePackStatus by remember { mutableStateOf("") }
            var showBackupImportDialog by remember { mutableStateOf(false) }
            var backupImportDraft by remember { mutableStateOf("") }
            var showSelfCheckInAbout by remember { mutableStateOf(false) }

            val voiceZipLauncher = rememberLauncherForActivityResult(
                contract = ActivityResultContracts.OpenDocument()
            ) { uri: Uri? ->
                if (uri != null) {
                    thread {
                        val (_, msg) = KOnVoiceStitcher.importCustomVoicePack(context, uri)
                        android.os.Handler(android.os.Looper.getMainLooper()).post {
                            voicePackStatus = msg
                            Toast.makeText(context, msg, Toast.LENGTH_LONG).show()
                        }
                    }
                }
            }

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.White.copy(alpha = 0.06f))
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text("端侧工具箱 · 局域网互传 / 语音包 / 黑匣子诊断", color = SheetGold, fontWeight = FontWeight.Black, fontSize = 12.sp)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("本地音频缓存：$cacheStats", color = Color.LightGray, fontSize = 10.5.sp)
                    Text(
                        "清空缓存",
                        color = Color(0xFFFF9AA5),
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Bold,
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(Color.White.copy(alpha = 0.08f))
                            .clickable {
                                val n = KOnAudioDiskCache.clearAll(context)
                                cacheStats = KOnAudioDiskCache.cacheStatsText(context)
                                Toast.makeText(context, "已清理 $n 个缓存音频文件", Toast.LENGTH_SHORT).show()
                            }
                            .padding(horizontal = 8.dp, vertical = 3.dp)
                    )
                }

                // 局域网零服务器互传（18923 端口 + 4 位 PIN，对齐 iOS KOnLanSyncServer）
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(Color(0xFF152033))
                        .border(1.dp, if (lanRunning) Color(0xFF5EE394) else SheetGold.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("📡 局域网零服务器互传 (端口 18923)", color = Color.White, fontSize = 11.5.sp, fontWeight = FontWeight.Bold)
                            Text("同 Wi-Fi 下向怀旧机/副机同步歌单与登录态", color = Color(0xFF9CA3AF), fontSize = 10.sp)
                        }
                        Button(
                            onClick = { KOnLanSyncServer.toggle() },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = if (lanRunning) Color(0xFFB91C1C) else Color(0xFF15803D),
                                contentColor = Color.White
                            ),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                            modifier = Modifier.height(30.dp)
                        ) {
                            Text(if (lanRunning) "停止主机" else "开启互传", fontSize = 10.5.sp, fontWeight = FontWeight.Black)
                        }
                    }
                    if (lanRunning) {
                        Text("地址：$lanEndpoint   ·   4位PIN：$lanPin", color = Color(0xFF5EE394), fontSize = 11.sp, fontWeight = FontWeight.Black, fontFamily = FontFamily.Monospace)
                    }
                    if (lanLog.isNotEmpty()) {
                        Text(lanLog, color = Color(0xFFCBD5E1), fontSize = 10.sp)
                    }
                }

                // 30 秒开箱自检卡入口（对齐 iOS ContentView.swift AboutAndFeedbackContentView）
                Button(
                    onClick = { showSelfCheckInAbout = true },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF14532D), contentColor = Color(0xFF5EE394)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("✅ 打开 30 秒开箱自检卡（定位 / 语音避让 / 音乐账号）", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }

                // 自定义离线语音包 ZIP 导入（对齐 iOS KOnVoiceStitcher.importCustomVoicePack）
                Button(
                    onClick = { voiceZipLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*")) },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF6D28D9), contentColor = Color.White),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("🎙️ 导入自定义离线语音包 (.zip · 支持 manifest.json)", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
                if (voicePackStatus.isNotEmpty()) {
                    Text(voicePackStatus, color = SheetGold, fontSize = 10.5.sp, fontWeight = FontWeight.Bold)
                }

                Button(
                    onClick = {
                        val txt = KOnDiagnostics.exportReportText(context)
                        val share = Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, txt)
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        context.startActivity(Intent.createChooser(share, "导出脱敏诊断日志").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF1E56A0), contentColor = Color.White),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("导出脱敏诊断日志（自动抹除 Cookie/Token）", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = {
                            val bak = KOnLocalBackupManager.exportBackupJson(context)
                            val share = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, bak)
                                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            }
                            context.startActivity(Intent.createChooser(share, "导出 .httbackup 本地备份").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF196F6B), contentColor = Color.White),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("导出 .httbackup", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                    Button(
                        onClick = { showBackupImportDialog = true },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF334155), contentColor = SheetGold),
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("导入恢复备份", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    }
                }
            }

            if (showBackupImportDialog) {
                AlertDialog(
                    onDismissRequest = { showBackupImportDialog = false },
                    title = { Text("导入 .httbackup JSON 配置") },
                    text = {
                        OutlinedTextField(
                            value = backupImportDraft,
                            onValueChange = { backupImportDraft = it },
                            label = { Text("粘贴 .httbackup JSON 内容") },
                            minLines = 4,
                            maxLines = 8,
                            modifier = Modifier.fillMaxWidth()
                        )
                    },
                    confirmButton = {
                        TextButton(onClick = {
                            val ok = KOnLocalBackupManager.importBackupJson(context, backupImportDraft)
                            Toast.makeText(
                                context,
                                if (ok) "✅ 配置已恢复，重启或切换页面即可生效" else "⚠️ JSON 格式无效，导入失败",
                                Toast.LENGTH_LONG
                            ).show()
                            if (ok) {
                                backupImportDraft = ""
                                showBackupImportDialog = false
                            }
                        }) { Text("确认恢复") }
                    },
                    dismissButton = {
                        TextButton(onClick = { showBackupImportDialog = false }) { Text("取消") }
                    }
                )
            }
            if (showSelfCheckInAbout) {
                KOnSelfCheckDialog(
                    manager = HTTNaviApp.instance.audioPlayerManager,
                    onOpenMusic = { showSelfCheckInAbout = false },
                    onDismiss = { showSelfCheckInAbout = false }
                )
            }
        }

        // Fullscreen QR Lightbox Overlay
        if (previewBitmap != null) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.88f))
                    .clickable { previewBitmap = null },
                contentAlignment = Alignment.Center
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(previewTitle, color = SheetGold, fontWeight = FontWeight.Black, fontSize = 14.sp)
                    Spacer(Modifier.height(10.dp))
                    val prevBmp = previewBitmap
                    if (prevBmp != null) Image(
                        bitmap = prevBmp.asImageBitmap(),
                        contentDescription = null,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .size(260.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .border(2.dp, SheetGold, RoundedCornerShape(14.dp))
                    )
                    Spacer(Modifier.height(10.dp))
                    Text("点击任意空白处关闭预览", color = Color.LightGray, fontSize = 12.sp)
                }
            }
        }
    }
}

// 4. Destination Search & Route Sheet Dialog (Domestic Amap POI + 60+ Built-in Landmarks + Clipboard Smart Parse)
@Composable
fun DestinationSearchSheetDialog(onDismiss: () -> Unit) {
    val context = LocalContext.current
    val app = HTTNaviApp.instance
    val manager = app.audioPlayerManager
    val lang by manager.language.collectAsState()
    val travelMode by manager.travelMode.collectAsState()
    val onlineResults by manager.onlineSearchResults.collectAsState()
    val recentDests by manager.recentDestinations.collectAsState()
    val isSearching by manager.isSearchingPlaces.collectAsState()
    val userCoord by manager.userCoordinate.collectAsState()
    var queryText by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        manager.loadAndPruneRecentDestinations()
    }

    val builtInLandmarks = remember(userCoord) {
        com.tomy.httnavicompanion.data.MapAndRouteEngine.domesticLandmarksDatabase.map { item ->
            val dKm = com.tomy.httnavicompanion.data.CoordinateConverter.distanceMeters(userCoord, item.coordinate) / 1000.0
            item.copy(distanceKm = dKm)
        }.sortedBy { it.distanceKm }
    }

    val recentWithDist = remember(recentDests, userCoord) {
        recentDests.map { item ->
            val dKm = com.tomy.httnavicompanion.data.CoordinateConverter.distanceMeters(userCoord, item.coordinate) / 1000.0
            item.copy(distanceKm = dKm, category = "🕒 最近导航")
        }
    }

    val displayList = remember(queryText, onlineResults, builtInLandmarks, recentWithDist) {
        val q = queryText.trim()
        val merged = ArrayList<PlaceSearchItem>()
        val seen = HashSet<String>()
        if (q.isEmpty()) {
            (recentWithDist + builtInLandmarks).forEach { item ->
                if (seen.add(item.name.lowercase())) merged.add(item)
            }
            merged
        } else {
            val recentMatches = recentWithDist.filter {
                it.name.contains(q, ignoreCase = true) || it.address.contains(q, ignoreCase = true)
            }
            val localMatches = builtInLandmarks.filter {
                it.name.contains(q, ignoreCase = true) ||
                    it.address.contains(q, ignoreCase = true) ||
                    it.category.contains(q, ignoreCase = true)
            }
            (recentMatches + localMatches + onlineResults).forEach { item ->
                if (seen.add(item.name.lowercase())) {
                    merged.add(item)
                }
            }
            merged
        }
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .fillMaxHeight(0.90f)
                .clip(RoundedCornerShape(18.dp))
                .border(2.dp, SheetGold, RoundedCornerShape(18.dp)),
            color = SheetDarkBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("目的地搜索与真实路口导航 (适配国内高德)", color = SheetCream, fontSize = 15.sp, fontWeight = FontWeight.Black)
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = null, tint = Color.White)
                    }
                }

                // Travel Mode Switcher
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    NavigationTravelMode.values().forEach { mode ->
                        val sel = mode == travelMode
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (sel) SheetCrimson else SheetCardBg)
                                .border(1.dp, if (sel) SheetGold else Color.Transparent, RoundedCornerShape(8.dp))
                                .clickable { manager.setTravelMode(mode) }
                                .padding(vertical = 7.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(mode.title(lang), color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                Spacer(Modifier.height(6.dp))

                // One-Click Clipboard Smart Address Recognition Bar (matches iOS v1.6.3!)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(8.dp))
                        .background(Color(0xFF1976D2).copy(alpha = 0.22f))
                        .border(1.dp, Color(0xFF64B5F6).copy(alpha = 0.5f), RoundedCornerShape(8.dp))
                        .clickable {
                            val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            val rawClip = cb.primaryClip?.getItemAt(0)?.text?.toString()?.trim() ?: ""
                            if (rawClip.isNotEmpty()) {
                                // Check for embedded WeChat / Tencent / Amap coordinates first (e.g. coord:22.54,114.05 or dlat=..&dlon=..)
                                val coordMatch = Regex("(?:coord[:=]|tocoord=|latlng:)\\s*(-?\\d+\\.\\d+)\\s*,\\s*(-?\\d+\\.\\d+)", RegexOption.IGNORE_CASE).find(rawClip)
                                if (coordMatch != null) {
                                    val la = coordMatch.groupValues[1].toDoubleOrNull()
                                    val lo = coordMatch.groupValues[2].toDoubleOrNull()
                                    if (la != null && lo != null) {
                                        val titleMatch = Regex("(?:title[:=]|dname=|name=|poiname=)([^;&\\s]+)", RegexOption.IGNORE_CASE).find(rawClip)
                                        val title = titleMatch?.groupValues?.getOrNull(1)?.let { runCatching { java.net.URLDecoder.decode(it, "UTF-8") }.getOrDefault(it) } ?: "微信分享目的地"
                                        val wgs = com.tomy.httnavicompanion.data.CoordinateConverter.gcj02ToWGS84(com.tomy.httnavicompanion.data.LatLng(la, lo))
                                        manager.startRouteToPlace(title, wgs)
                                        onDismiss()
                                        Toast.makeText(context, "已识别微信坐标，开始导航: $title", Toast.LENGTH_SHORT).show()
                                        return@clickable
                                    }
                                }
                                var cleaned = rawClip.substringBefore("http").substringBefore("HTTP")
                                listOf("【", "】", "「", "」", "位置：", "位置:", "地址：", "地址:", "分享位置：", "导航到：", "我在", "高德地图", "腾讯地图", "百度地图").forEach {
                                    cleaned = cleaned.replace(it, " ")
                                }
                                cleaned = cleaned.lines().map { it.trim() }.firstOrNull { it.isNotEmpty() } ?: cleaned.trim()
                                queryText = cleaned
                                manager.performOnlineSearch(cleaned)
                                Toast.makeText(context, "已识别剪贴板地址: $cleaned", Toast.LENGTH_SHORT).show()
                            } else {
                                Toast.makeText(context, "剪贴板为空，请先复制地址或地点名称", Toast.LENGTH_SHORT).show()
                            }
                        }
                        .padding(horizontal = 10.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text("📋 一键识别剪贴板复制的地址 / 分享地名并搜索", color = Color(0xFF64B5F6), fontSize = 11.sp, fontWeight = FontWeight.Bold)
                    Text("点按粘贴 >", color = SheetGold, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                }

                Spacer(Modifier.height(6.dp))

                LaunchedEffect(queryText) {
                    val q = queryText.trim()
                    if (q.isNotEmpty()) {
                        kotlinx.coroutines.delay(280L)
                        manager.performOnlineSearch(q)
                    }
                }
                OutlinedTextField(
                    value = queryText,
                    onValueChange = {
                        queryText = it
                        if (it.trim().isEmpty()) {
                            manager.performOnlineSearch("")
                        }
                    },
                    placeholder = { Text("输入目的地 (如：广州南站、罗湖口岸、万象城、华强北)...", color = Color.Gray, fontSize = 12.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedTextColor = Color.White,
                        unfocusedTextColor = Color.White,
                        focusedBorderColor = SheetGold,
                        unfocusedBorderColor = Color.Gray,
                        cursorColor = SheetGold
                    ),
                    trailingIcon = {
                        if (isSearching) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), color = SheetGold, strokeWidth = 2.dp)
                        } else if (queryText.isNotEmpty()) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                TextButton(onClick = { manager.performOnlineSearch(queryText) }) {
                                    Text("搜索", color = SheetGold, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                )

                Spacer(Modifier.height(6.dp))

                // Quick City/Hot Tag Chips for 1-Tap Search
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                    items(listOf("罗湖口岸", "福田口岸", "深圳北站", "万象城", "华强北", "广州南站", "松山湖", "旺角信和", "西九龙", "轻音部圣地")) { tag ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(Color.White.copy(alpha = 0.1f))
                                .clickable {
                                    queryText = tag
                                    manager.performOnlineSearch(tag)
                                }
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        ) {
                            Text(tag, color = SheetGold, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                Spacer(Modifier.height(8.dp))

                LazyColumn(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(7.dp)
                ) {
                    items(displayList, key = { "${it.category}_${it.name}_${it.coordinate.latitude}" }) { item ->
                        val isRecent = item.category.contains("最近")
                        var swipeOffsetX by remember(item.name) { mutableStateOf(0f) }
                        val deleteRevealPx = 150f

                        Box(modifier = Modifier.fillMaxWidth()) {
                            if (isRecent) {
                                Box(
                                    modifier = Modifier
                                        .matchParentSize()
                                        .padding(vertical = 2.dp),
                                    contentAlignment = Alignment.CenterEnd
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .width(64.dp)
                                            .fillMaxHeight()
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(Color(0xFFD32F2F))
                                            .clickable {
                                                manager.deleteRecentDestination(item.name, item.coordinate)
                                            },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                            Icon(Icons.Default.Delete, contentDescription = "删除", tint = Color.White, modifier = Modifier.size(18.dp))
                                            Text("删除", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                            }
                        Card(
                            colors = CardDefaults.cardColors(containerColor = SheetCardBg),
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier
                                .fillMaxWidth()
                                .offset { IntOffset(if (isRecent) swipeOffsetX.roundToInt() else 0, 0) }
                                .then(
                                    if (isRecent) {
                                        Modifier.pointerInput(item.name) {
                                            detectHorizontalDragGestures(
                                                onDragEnd = {
                                                    swipeOffsetX = if (swipeOffsetX < -deleteRevealPx * 0.4f) -deleteRevealPx else 0f
                                                },
                                                onHorizontalDrag = { change, dragAmount ->
                                                    change.consume()
                                                    swipeOffsetX = (swipeOffsetX + dragAmount).coerceIn(-deleteRevealPx - 20f, 0f)
                                                }
                                            )
                                        }
                                    } else Modifier
                                )
                                .border(1.dp, SheetGold.copy(alpha = 0.35f), RoundedCornerShape(12.dp))
                                .clickable {
                                    if (isRecent && swipeOffsetX < -20f) {
                                        swipeOffsetX = 0f
                                    } else {
                                        manager.startRouteToPlace(item.name, item.coordinate)
                                        onDismiss()
                                    }
                                }
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(11.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text(item.name, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(4.dp))
                                                .background(SheetCrimson.copy(alpha = 0.5f))
                                                .padding(horizontal = 5.dp, vertical = 1.dp)
                                        ) {
                                            Text(item.category, color = SheetGold, fontSize = 9.sp, fontWeight = FontWeight.Bold)
                                        }
                                    }
                                    Spacer(Modifier.height(2.dp))
                                    Text(
                                        "${String.format("%.1f km", item.distanceKm)} · ${item.address}",
                                        color = Color.LightGray,
                                        fontSize = 11.sp,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Spacer(Modifier.width(8.dp))
                                Button(
                                    onClick = {
                                        manager.startRouteToPlace(item.name, item.coordinate)
                                        onDismiss()
                                    },
                                    colors = ButtonDefaults.buttonColors(containerColor = SheetCrimson),
                                    shape = RoundedCornerShape(8.dp),
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                                ) {
                                    Text("去这里", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                        }
                    }
                }
            }
        }
    }
}

// 5. Soundboard 984 Original Voice Sheet Dialog
@Composable
fun SoundboardSheetDialog(onDismiss: () -> Unit) {
    val app = HTTNaviApp.instance
    val manager = app.audioPlayerManager
    val lang by manager.language.collectAsState()
    val currentPlayingId by manager.currentPlayingId.collectAsState()
    var selectedSection by remember { mutableStateOf(0) }

    val sections = remember(lang) {
        listOf(
            Pair("${CharacterFilter.YUI.displayName(lang)} (192)", CharacterFilter.YUI.verifiedVoiceIds),
            Pair("${CharacterFilter.MIO.displayName(lang)} (192)", CharacterFilter.MIO.verifiedVoiceIds),
            Pair("${CharacterFilter.RITSU.displayName(lang)} (192)", CharacterFilter.RITSU.verifiedVoiceIds),
            Pair("${CharacterFilter.MUGI.displayName(lang)} (192)", CharacterFilter.MUGI.verifiedVoiceIds),
            Pair("${CharacterFilter.AZUSA.displayName(lang)} (192)", CharacterFilter.AZUSA.verifiedVoiceIds),
            Pair("全员生日与纪念彩蛋 (11)", (1112..1122).toList())
        )
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .fillMaxHeight(0.88f)
                .clip(RoundedCornerShape(18.dp))
                .border(2.dp, SheetGold, RoundedCornerShape(18.dp)),
            color = SheetDarkBg
        ) {
            Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text("RM-500HTT 全角色 984 句原声鉴赏", color = SheetCream, fontSize = 16.sp, fontWeight = FontWeight.Black)
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = null, tint = Color.White)
                    }
                }

                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(vertical = 8.dp)) {
                    items(sections.indices.toList()) { idx ->
                        val sel = idx == selectedSection
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (sel) SheetCrimson else SheetCardBg)
                                .border(1.dp, if (sel) SheetGold else Color.Transparent, RoundedCornerShape(8.dp))
                                .clickable { selectedSection = idx }
                                .padding(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Text(sections[idx].first, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                LazyColumn(
                    modifier = Modifier.weight(1f),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    items(sections[selectedSection].second) { vid ->
                        val isCur = currentPlayingId == vid
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(if (isCur) SheetCrimson.copy(alpha = 0.4f) else SheetCardBg)
                                .border(1.dp, if (isCur) SheetGold else Color.White.copy(alpha = 0.08f), RoundedCornerShape(10.dp))
                                .clickable { manager.playVoice(vid) }
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                "[${manager.characterForVoiceId(vid).displayName(lang)}] 原声语音 #$vid",
                                color = Color.White,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp
                            )
                            Icon(
                                if (isCur) Icons.Default.VolumeUp else Icons.Default.PlayCircleFilled,
                                contentDescription = null,
                                tint = SheetGold
                            )
                        }
                    }
                }
            }
        }
    }
}
