package com.tomy.httnavicompanion.audio

import com.tomy.httnavicompanion.data.KOnDiagnostics
import com.tomy.httnavicompanion.data.KOnMusicError

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.util.Log
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

enum class MusicCategoryFilter(val label: String) {
    ALL("全部"),
    IMPORTED("我导入"),
    YOUTUBE("YT歌单"),
    NETEASE("网易云"),
    KUGOU("酷狗"),
    READY("已就绪")
}

enum class MusicPlayMode(val label: String) {
    LOOP_ALL("列表循环"),
    LOOP_SINGLE("单曲循环"),
    SHUFFLE("随机播放")
}

data class KOnSongItem(
    val trackNumber: Int,
    val title: String,
    val titleRomaji: String,
    val artist: String,
    val album: String,
    val category: MusicCategoryFilter,
    val vocalistChar: String,
    val durationFormatted: String,
    val approxDurationSeconds: Int,
    var encryptedOffset: Int = -1,
    var encryptedLength: Int = 0,
    var rawFilename: String = "",
    var localFilePath: String? = null,
    var isCustomImport: Boolean = false,
    var youtubeVideoId: String? = null,
    var neteaseSongId: String? = null,
    var kugouHash: String? = null,
    var kugouAlbumId: String? = null
) {
    val isAvailable: Boolean
        get() = encryptedOffset >= 0 || localFilePath != null || youtubeVideoId != null || neteaseSongId != null || kugouHash != null
}

class KOnMusicManager(private val context: Context) {
    private val TAG = "KOnMusicManager"
    private val xorKey = "K-On!AfterSchoolTeaTimeNavi2026".toByteArray(Charsets.UTF_8)

    private var mediaPlayer: MediaPlayer? = null
    private var activeYtProxy: YtLocalRangeProxy? = null
    private var currentTempFile: File? = null
    @Volatile private var playSeq: Long = 0L
    private val mainHandler = Handler(Looper.getMainLooper())
    private val authPrefs = context.getSharedPreferences("htt_online_music_auth", Context.MODE_PRIVATE)

    private val _neteaseCookie = MutableStateFlow(authPrefs.getString("ne_cookie", "") ?: "")
    val neteaseCookie: StateFlow<String> = _neteaseCookie
    private val _neteaseNick = MutableStateFlow(authPrefs.getString("ne_nick", "") ?: "")
    val neteaseNick: StateFlow<String> = _neteaseNick
    private val _neteaseUid = MutableStateFlow(authPrefs.getString("ne_uid", "") ?: "")
    val neteaseUid: StateFlow<String> = _neteaseUid
    private val _neteasePlaylists = MutableStateFlow<List<Pair<String, String>>>(emptyList())
    val neteasePlaylists: StateFlow<List<Pair<String, String>>> = _neteasePlaylists

    private val _ytCookie = MutableStateFlow(authPrefs.getString("yt_cookie", "") ?: "")
    val ytCookie: StateFlow<String> = _ytCookie
    private val _ytSapisid = MutableStateFlow(authPrefs.getString("yt_sapisid", "") ?: "")
    val ytSapisid: StateFlow<String> = _ytSapisid
    private val _ytPlaylists = MutableStateFlow<List<Pair<String, String>>>(emptyList())
    val ytPlaylists: StateFlow<List<Pair<String, String>>> = _ytPlaylists

    private val _kugouCookie = MutableStateFlow(authPrefs.getString("kg_cookie", "") ?: "")
    val kugouCookie: StateFlow<String> = _kugouCookie
    private val _kugouPlaylists = MutableStateFlow<List<Pair<String, String>>>(emptyList())
    val kugouPlaylists: StateFlow<List<Pair<String, String>>> = _kugouPlaylists

    private val _apiHealthSummary = MutableStateFlow("")
    val apiHealthSummary: StateFlow<String> = _apiHealthSummary
    private val _isCheckingApiHealth = MutableStateFlow(false)
    val isCheckingApiHealth: StateFlow<Boolean> = _isCheckingApiHealth
    @Volatile private var lastFallbackSongKey: String = ""

    @Volatile private var ytVisitorData: String = ""
    private data class ResolvedYtStream(
        val url: String,
        val headers: Map<String, String>,
        val contentLength: Long = -1L,
        val mimeType: String = "audio/mp4",
        val fromWebResolver: Boolean = false
    )
    private data class CachedYTStream(
        val stream: ResolvedYtStream,
        val expiresAtMs: Long
    )
    private val ytStreamCache = java.util.concurrent.ConcurrentHashMap<String, CachedYTStream>()

    private fun skipFullyExactly(stream: java.io.InputStream, bytesToSkip: Long) {
        var remaining = bytesToSkip
        val skipBuf = ByteArray(8192)
        while (remaining > 0) {
            val chunk = minOf(remaining, skipBuf.size.toLong()).toInt()
            val n = stream.read(skipBuf, 0, chunk)
            if (n <= 0) break
            remaining -= n.toLong()
        }
    }
    private var containerPayloadOffset: Long = 0L
    private var containerAssetPath: String? = null
    private var containerLocalFile: File? = null

    val musicImportDir: File
        get() = File(context.filesDir, "Music").apply { if (!exists()) mkdirs() }

    private val _playlist = MutableStateFlow(canonicalSongs())
    val playlist: StateFlow<List<KOnSongItem>> = _playlist

    private val _currentTrack = MutableStateFlow(_playlist.value.first())
    val currentTrack: StateFlow<KOnSongItem> = _currentTrack

    private val _isPlaying = MutableStateFlow(false)
    val isPlaying: StateFlow<Boolean> = _isPlaying

    private val _currentTimeSec = MutableStateFlow(0)
    val currentTimeSec: StateFlow<Int> = _currentTimeSec

    private val _durationSec = MutableStateFlow(250)
    val durationSec: StateFlow<Int> = _durationSec

    private val _playMode = MutableStateFlow(MusicPlayMode.LOOP_ALL)
    val playMode: StateFlow<MusicPlayMode> = _playMode

    private val _selectedCategory = MutableStateFlow(MusicCategoryFilter.ALL)
    val selectedCategory: StateFlow<MusicCategoryFilter> = _selectedCategory
    private val _isSearchPaginationActive = MutableStateFlow(false)
    val isSearchPaginationActive: StateFlow<Boolean> = _isSearchPaginationActive
    private val _searchResultPage = MutableStateFlow(0)
    val searchResultPage: StateFlow<Int> = _searchResultPage
    val searchPageSize: Int = 15

    fun setSearchResultPage(page: Int) { _searchResultPage.value = page.coerceAtLeast(0) }

    private val _libraryStatusMessage = MutableStateFlow("轻音音乐馆 · 支持内置曲库与本地导入音乐")
    val libraryStatusMessage: StateFlow<String> = _libraryStatusMessage

    private var baseVolume = 0.85f
    private var isDucked = false
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var musicFocusRequest: AudioFocusRequest? = null
    @Volatile private var pausedByFocusLoss = false

    private val audioFocusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        mainHandler.post {
            when (focusChange) {
                AudioManager.AUDIOFOCUS_LOSS -> {
                    pausedByFocusLoss = false
                    if (_isPlaying.value) {
                        runCatching { mediaPlayer?.pause() }
                        _isPlaying.value = false
                        _libraryStatusMessage.value = "已暂停播放（其他应用接管音频）"
                    }
                }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                    if (_isPlaying.value) {
                        pausedByFocusLoss = true
                        runCatching { mediaPlayer?.pause() }
                        _isPlaying.value = false
                    }
                }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                    runCatching { mediaPlayer?.setVolume(0.16f, 0.16f) }
                }
                AudioManager.AUDIOFOCUS_GAIN -> {
                    val v = if (isDucked) 0.16f else baseVolume
                    runCatching { mediaPlayer?.setVolume(v, v) }
                    if (pausedByFocusLoss) {
                        pausedByFocusLoss = false
                        runCatching {
                            mediaPlayer?.start()
                            _isPlaying.value = true
                        }
                    }
                }
            }
        }
    }

    private val becomingNoisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY && _isPlaying.value) {
                mainHandler.post {
                    runCatching { mediaPlayer?.pause() }
                    _isPlaying.value = false
                    pausedByFocusLoss = false
                    _libraryStatusMessage.value = "🎧 耳机已断开，已自动暂停播放"
                }
            }
        }
    }

    private fun requestMusicAudioFocus() {
        pausedByFocusLoss = false
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = musicFocusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    .setOnAudioFocusChangeListener(audioFocusChangeListener)
                    .build().also { musicFocusRequest = it }
                audioManager.requestAudioFocus(req)
            } else {
                @Suppress("DEPRECATION")
                audioManager.requestAudioFocus(
                    audioFocusChangeListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
                )
            }
        }
    }

    private fun releaseMediaPlayerSafely() {
        val old = mediaPlayer
        mediaPlayer = null
        if (old != null) {
            runCatching { old.stop() }
            runCatching { old.release() }
        }
    }

    init {
        runCatching {
            ContextCompat.registerReceiver(
                context.applicationContext,
                becomingNoisyReceiver,
                IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
        }
        loadCachedOnlineState()
        val savedCat = authPrefs.getString("music_selected_cat", null)
        if (!savedCat.isNullOrBlank()) {
            MusicCategoryFilter.values().firstOrNull { it.name == savedCat }?.let { _selectedCategory.value = it }
        }
        val savedMode = authPrefs.getString("music_play_mode", null)
        if (!savedMode.isNullOrBlank()) {
            MusicPlayMode.values().firstOrNull { it.name == savedMode }?.let { _playMode.value = it }
        }
        restoreLastSelectedSong()
        if (_neteaseUid.value.isNotBlank() && _neteaseCookie.value.isNotBlank()) {
            fetchMyNeteasePlaylists()
        }
        if (_ytSapisid.value.isNotBlank() && _ytCookie.value.isNotBlank()) {
            fetchMyYouTubePlaylists()
        }
        if (_kugouCookie.value.isNotBlank()) {
            fetchMyKugouPlaylists()
        }
        Thread {
            scanAndLoadLibrary()
        }.start()
        startProgressTimer()
    }

    private fun saveCachedPlaylists() {
        val neArr = JSONArray().apply {
            _neteasePlaylists.value.forEach { put(org.json.JSONObject().put("id", it.first).put("name", it.second)) }
        }
        val ytArr = JSONArray().apply {
            _ytPlaylists.value.forEach { put(org.json.JSONObject().put("id", it.first).put("name", it.second)) }
        }
        authPrefs.edit()
            .putString("ne_playlists_cache", neArr.toString())
            .putString("yt_playlists_cache", ytArr.toString())
            .apply()
    }

    private fun saveCachedTracks(cat: MusicCategoryFilter) {
        val key = when (cat) {
            MusicCategoryFilter.NETEASE -> "ne_last_tracks"
            MusicCategoryFilter.KUGOU -> "kg_last_tracks"
            else -> "yt_last_tracks"
        }
        val arr = JSONArray()
        _playlist.value.filter { it.category == cat }.forEach { s ->
            val id = when (cat) {
                MusicCategoryFilter.NETEASE -> s.neteaseSongId
                MusicCategoryFilter.KUGOU -> s.kugouHash
                else -> s.youtubeVideoId
            } ?: return@forEach
            arr.put(
                org.json.JSONObject()
                    .put("id", id)
                    .put("albumId", s.kugouAlbumId ?: "")
                    .put("title", s.title)
                    .put("artist", s.artist)
                    .put("album", s.album)
                    .put("durFmt", s.durationFormatted)
                    .put("durSec", s.approxDurationSeconds)
            )
        }
        authPrefs.edit().putString(key, arr.toString()).apply()
    }

    private fun loadCachedOnlineState() {
        try {
            authPrefs.getString("ne_playlists_cache", null)?.let { s ->
                val a = JSONArray(s)
                _neteasePlaylists.value = (0 until a.length()).mapNotNull { i ->
                    val o = a.optJSONObject(i) ?: return@mapNotNull null
                    val id = o.optString("id"); val nm = o.optString("name")
                    if (id.isNotBlank() && nm.isNotBlank()) id to nm else null
                }
            }
            authPrefs.getString("yt_playlists_cache", null)?.let { s ->
                val a = JSONArray(s)
                _ytPlaylists.value = (0 until a.length()).mapNotNull { i ->
                    val o = a.optJSONObject(i) ?: return@mapNotNull null
                    val id = o.optString("id"); val nm = o.optString("name")
                    if (id.isNotBlank() && nm.isNotBlank()) id to nm else null
                }
            }
            val restored = mutableListOf<KOnSongItem>()
            fun restoreTracks(prefKey: String, cat: MusicCategoryFilter, vChar: String) {
                val raw = authPrefs.getString(prefKey, null) ?: return
                val a = JSONArray(raw)
                for (i in 0 until a.length()) {
                    val o = a.optJSONObject(i) ?: continue
                    val id = o.optString("id"); val title = o.optString("title")
                    if (id.isBlank() || title.isBlank()) continue
                    restored.add(
                        KOnSongItem(
                            trackNumber = i + 1,
                            title = title,
                            titleRomaji = title,
                            artist = o.optString("artist", vChar),
                            album = o.optString("album", vChar),
                            category = cat,
                            vocalistChar = vChar,
                            durationFormatted = o.optString("durFmt", "--:--"),
                            approxDurationSeconds = o.optInt("durSec", 210),
                            youtubeVideoId = if (cat == MusicCategoryFilter.YOUTUBE) id else null,
                            neteaseSongId = if (cat == MusicCategoryFilter.NETEASE) id else null,
                            kugouHash = if (cat == MusicCategoryFilter.KUGOU) id else null,
                            kugouAlbumId = if (cat == MusicCategoryFilter.KUGOU) o.optString("albumId", "") else null
                        )
                    )
                }
            }
            restoreTracks("ne_last_tracks", MusicCategoryFilter.NETEASE, "网易云")
            restoreTracks("yt_last_tracks", MusicCategoryFilter.YOUTUBE, "YTM")
            restoreTracks("kg_last_tracks", MusicCategoryFilter.KUGOU, "酷狗")
            if (restored.isNotEmpty()) {
                _playlist.value = _playlist.value + restored
            }
        } catch (_: Exception) {}
    }

    private var progressRunnable: Runnable? = null

    private fun startProgressTimer() {
        progressRunnable?.let { mainHandler.removeCallbacks(it) }
        val runnable = object : Runnable {
            override fun run() {
                try {
                    val mp = mediaPlayer
                    if (mp != null && _isPlaying.value && mp.isPlaying) {
                        _currentTimeSec.value = mp.currentPosition / 1000
                        val dur = mp.duration / 1000
                        if (dur > 0) _durationSec.value = dur
                    }
                } catch (e: Exception) {
                    KOnDiagnostics.log("MusicPlayer", "progress tick warn: ${e.javaClass.simpleName}")
                }
                mainHandler.postDelayed(this, 500L)
            }
        }
        progressRunnable = runnable
        mainHandler.post(runnable)
    }

    private fun matchesCanonicalSong(song: KOnSongItem, lowerFilename: String): Boolean {
        val t = song.title.lowercase()
        val r = song.titleRomaji.lowercase()
        return lowerFilename.contains(t) || lowerFilename.contains(r) ||
            (t.contains("cagayake") && lowerFilename.contains("cagayake")) ||
            (t.contains("lazy") && lowerFilename.contains("lazy")) ||
            (t.contains("maniac") && lowerFilename.contains("maniac")) ||
            (t.contains("listen") && lowerFilename.contains("listen")) ||
            (t.contains("miracle") && lowerFilename.contains("miracle")) ||
            (t.contains("thank") && lowerFilename.contains("thank")) ||
            (t.contains("singing") && lowerFilename.contains("singing")) ||
            (t.contains("endless") && lowerFilename.contains("endless")) ||
            (t.contains("fuwa") && (lowerFilename.contains("fuwa") || lowerFilename.contains("ふわふわ") || lowerFilename.contains("滑滑"))) ||
            (t.contains("u&i") && (lowerFilename.contains("u&i") || lowerFilename.contains("u and i"))) ||
            (t.contains("天使") && lowerFilename.contains("天使")) ||
            (t.contains("ホッチキス") && (lowerFilename.contains("ホッチキス") || lowerFilename.contains("stapler") || lowerFilename.contains("订书机"))) ||
            (t.contains("ふでペン") && (lowerFilename.contains("ふでペン") || lowerFilename.contains("fude") || lowerFilename.contains("圆珠笔"))) ||
            (t.contains("ぴゅあ") && (lowerFilename.contains("ぴゅあ") || lowerFilename.contains("pure"))) ||
            (t.contains("ごはん") && (lowerFilename.contains("ごはん") || lowerFilename.contains("gohan") || lowerFilename.contains("米饭")))
    }

    fun scanAndLoadLibrary() {
        val updatedList = canonicalSongs().map { it.copy() }.toMutableList()
        var matchedCount = 0

        // 1. Check encrypted music_assets.dat in assets or imported Music folder
        val importedDat = File(musicImportDir, "music_assets.dat")
        if (importedDat.exists()) {
            try {
                FileInputStream(importedDat).use { stream ->
                    if (parseEncryptedContainerHeader(stream, updatedList)) {
                        containerLocalFile = importedDat
                        containerAssetPath = null
                    }
                }
            } catch (_: Exception) {}
        } else {
            val pathsToTry = listOf("music_assets.dat", "Music/music_assets.dat")
            for (path in pathsToTry) {
                var loadedFromAsset = false
                try {
                    context.assets.open(path).use { stream ->
                        if (parseEncryptedContainerHeader(stream, updatedList)) {
                            containerAssetPath = path
                            containerLocalFile = null
                            loadedFromAsset = true
                        }
                    }
                } catch (_: Exception) {}
                if (loadedFromAsset) break
            }
        }

        // 2. Scan user-imported audio files in filesDir/Music
        val audioExts = setOf("mp3", "m4a", "mp4", "m4b", "m4r", "flac", "wav", "aac", "ogg", "caf", "aiff")
        val localFiles = musicImportDir.listFiles()?.filter {
            it.isFile && audioExts.contains(it.extension.lowercase())
        }?.sortedBy { it.name } ?: emptyList()

        val usedFiles = HashSet<String>()
        for (song in updatedList) {
            val match = localFiles.firstOrNull { file ->
                !usedFiles.contains(file.absolutePath) && matchesCanonicalSong(song, file.nameWithoutExtension.lowercase())
            }
            if (match != null) {
                song.localFilePath = match.absolutePath
                usedFiles.add(match.absolutePath)
            }
        }

        // Append extra custom imported songs not in canonical 27 list
        for (file in localFiles) {
            if (usedFiles.contains(file.absolutePath)) continue
            val cleanTitle = file.nameWithoutExtension
            var durSecs = 240
            var durFmt = "04:00"
            var mmr: MediaMetadataRetriever? = null
            try {
                mmr = MediaMetadataRetriever()
                mmr.setDataSource(file.absolutePath)
                val durStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                val ms = durStr?.toLongOrNull() ?: 0L
                if (ms > 0L) {
                    durSecs = (ms / 1000L).toInt()
                    durFmt = String.format(java.util.Locale.US, "%02d:%02d", durSecs / 60, durSecs % 60)
                }
            } catch (_: Exception) {
            } finally {
                runCatching { mmr?.release() }
            }

            updatedList.add(
                KOnSongItem(
                    trackNumber = updatedList.size + 1,
                    title = cleanTitle,
                    titleRomaji = cleanTitle,
                    artist = "放课后茶会 / 本地导入",
                    album = "轻音少女导入曲库",
                    category = MusicCategoryFilter.ALL,
                    vocalistChar = "放课后茶会",
                    durationFormatted = durFmt,
                    approxDurationSeconds = durSecs,
                    localFilePath = file.absolutePath,
                    isCustomImport = true
                )
            )
        }

        matchedCount = updatedList.count { it.isAvailable }
        mainHandler.post {
            val preservedOnline = _playlist.value.filter {
            it.category == MusicCategoryFilter.NETEASE ||
                it.category == MusicCategoryFilter.YOUTUBE ||
                it.category == MusicCategoryFilter.KUGOU
        }
        _playlist.value = updatedList + preservedOnline
            if (!_isPlaying.value && !restoreLastSelectedSong()) {
                val firstAvail = updatedList.firstOrNull { it.isAvailable } ?: updatedList.first()
                _currentTrack.value = firstAvail
                _durationSec.value = firstAvail.approxDurationSeconds
            }
            _libraryStatusMessage.value = if (matchedCount > 0) {
                "轻音音乐库已载入 $matchedCount 首可播放曲目 (支持「导入音乐」添加)"
            } else {
                "27首名曲索引已就绪 · 请点击右上角「导入音乐」放入音频文件"
            }
        }
    }

    private fun parseEncryptedContainerHeader(
        stream: java.io.InputStream,
        updatedList: MutableList<KOnSongItem>
    ): Boolean {
        val headerBuf = ByteArray(16384)
        val readBytes = stream.read(headerBuf)
        if (readBytes <= 0) return false
        val text = String(headerBuf, 0, readBytes, Charsets.ISO_8859_1)
        if (!text.startsWith("KON_ENC_MUSIC_V1\n")) return false

        val marker = "\nHEADER_END\n"
        val markerIdx = text.indexOf(marker)
        if (markerIdx == -1) return false

        val jsonStrBytes = headerBuf.copyOfRange("KON_ENC_MUSIC_V1\n".length, markerIdx)
        val jsonStr = String(jsonStrBytes, Charsets.UTF_8)
        containerPayloadOffset = (markerIdx + marker.length).toLong()

        val arr = JSONArray(jsonStr)
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            val fname = obj.getString("filename")
            val off = obj.getInt("offset")
            val len = obj.getInt("length")
            val lower = fname.lowercase()

            val matchIdx = updatedList.indexOfFirst { song -> matchesCanonicalSong(song, lower) }
            if (matchIdx != -1) {
                updatedList[matchIdx].encryptedOffset = off
                updatedList[matchIdx].encryptedLength = len
                updatedList[matchIdx].rawFilename = fname
            } else {
                val cleanTitle = fname.substringBeforeLast(".")
                updatedList.add(
                    KOnSongItem(
                        trackNumber = updatedList.size + 1,
                        title = cleanTitle,
                        titleRomaji = cleanTitle,
                        artist = "放課後ティータイム",
                        album = "放课后茶会 独立音乐馆",
                        category = MusicCategoryFilter.ALL,
                        vocalistChar = "放課後ティータイム",
                        durationFormatted = "04:00",
                        approxDurationSeconds = 240,
                        encryptedOffset = off,
                        encryptedLength = len,
                        rawFilename = fname
                    )
                )
            }
        }
        return true
    }

    fun importAudioUris(uris: List<Uri>) {
        if (uris.isEmpty()) return
        Thread {
            var importedCount = 0
            val dir = musicImportDir
            for (uri in uris) {
                try {
                    var displayName = "kon_track_${System.currentTimeMillis()}.mp3"
                    context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                        val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                        if (nameIdx >= 0 && cursor.moveToFirst()) {
                            val n = cursor.getString(nameIdx)
                            if (!n.isNullOrBlank()) displayName = n
                        }
                    }
                    val destFile = File(dir, displayName)
                    context.contentResolver.openInputStream(uri)?.use { input ->
                        FileOutputStream(destFile).use { output ->
                            input.copyTo(output)
                        }
                        importedCount++
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "Failed importing audio uri $uri", e)
                }
            }
            scanAndLoadLibrary()
            mainHandler.post {
                _libraryStatusMessage.value = if (importedCount > 0) {
                    "✅ 成功导入 $importedCount 首轻音音乐！"
                } else {
                    "⚠️ 导入失败，请检查文件权限或格式"
                }
            }
        }.start()
    }

    fun deleteSongFile(song: KOnSongItem) {
        val path = song.localFilePath ?: return
        if (_currentTrack.value.trackNumber == song.trackNumber && _isPlaying.value) {
            releaseMediaPlayerSafely()
            _isPlaying.value = false
        }
        try {
            File(path).delete()
        } catch (_: Exception) {}
        Thread {
            scanAndLoadLibrary()
            mainHandler.post {
                _libraryStatusMessage.value = "已移除本地导入歌曲: ${song.title}"
            }
        }.start()
    }

    private fun persistenceKey(song: KOnSongItem): String {
        if (!song.neteaseSongId.isNullOrBlank()) return "ne:${song.neteaseSongId}"
        if (!song.kugouHash.isNullOrBlank()) return "kg:${song.kugouHash}"
        if (!song.youtubeVideoId.isNullOrBlank()) return "yt:${song.youtubeVideoId}"
        return "local:${song.category.name}::${song.title}"
    }

    private fun saveLastSelectedSong(song: KOnSongItem) {
        authPrefs.edit().putString("music_last_song_key", persistenceKey(song)).apply()
    }

    private fun restoreLastSelectedSong(): Boolean {
        val savedKey = authPrefs.getString("music_last_song_key", null) ?: return false
        if (savedKey.isBlank()) return false
        val matched = _playlist.value.firstOrNull { persistenceKey(it) == savedKey } ?: return false
        _currentTrack.value = matched
        _durationSec.value = matched.approxDurationSeconds
        return true
    }

    fun selectCategory(cat: MusicCategoryFilter) {
        _selectedCategory.value = cat
        authPrefs.edit().putString("music_selected_cat", cat.name).apply()
    }

    fun cyclePlayMode() {
        val all = MusicPlayMode.values()
        val next = all[(_playMode.value.ordinal + 1) % all.size]
        _playMode.value = next
        authPrefs.edit().putString("music_play_mode", next.name).apply()
    }

    fun seekToFraction(fraction: Float) {
        val mp = mediaPlayer ?: return
        try {
            val durMs = mp.duration
            if (durMs > 0) {
                val targetMs = (durMs * fraction.coerceIn(0f, 1f)).toInt()
                mp.seekTo(targetMs)
                _currentTimeSec.value = targetMs / 1000
            }
        } catch (_: Exception) {}
    }

    fun togglePlayPause() {
        val mp = mediaPlayer
        if (_isPlaying.value && mp != null) {
            try {
                mp.pause()
            } catch (_: Exception) {}
            _isPlaying.value = false
        } else if (mp != null && !_isPlaying.value) {
            try {
                requestMusicAudioFocus()
                mp.start()
                _isPlaying.value = true
            } catch (_: Exception) {
                playSong(_currentTrack.value)
            }
        } else {
            playSong(_currentTrack.value)
        }
    }

    fun playSong(song: KOnSongItem) {
        val mySeq = ++playSeq
        _currentTrack.value = song
        saveLastSelectedSong(song)
        _currentTimeSec.value = 0
        _durationSec.value = song.approxDurationSeconds

        // 0. Play online direct stream (Netease / Kugou / YouTube Music) inside built-in MediaPlayer
        val neId = song.neteaseSongId
        if (!neId.isNullOrBlank()) {
            playNeteaseTrackWithAuth(neId, song, mySeq)
            return
        }
        val kgHash = song.kugouHash
        if (!kgHash.isNullOrBlank()) {
            playKugouTrack(kgHash, song.kugouAlbumId ?: "", song, mySeq)
            return
        }
        val ytId = song.youtubeVideoId
        if (!ytId.isNullOrBlank()) {
            val localFile = findCachedYtFile(ytId)
            if (localFile != null) {
                playLocalAudioFile(localFile, song, mySeq)
                prefetchNextYouTubeStreams(song)
                return
            }
            _libraryStatusMessage.value = "正在极速连接 YT 音频：${song.title}..."
            kotlin.concurrent.thread(isDaemon = true) {
                var resolved = ytStreamCache[ytId]?.takeIf { it.expiresAtMs > System.currentTimeMillis() }?.stream
                    ?: resolveYouTubeStreamUrl(ytId)
                if (resolved == null && mySeq == playSeq) {
                    mainHandler.post {
                        if (mySeq == playSeq) {
                            _libraryStatusMessage.value = "正在通过网页解码器提取 YT 音频：${song.title}..."
                        }
                    }
                    resolved = resolveYouTubeViaHiddenWebView(ytId)
                }
                if (resolved != null && !resolved.url.contains(".m3u8")) {
                    val destFile = ytCacheFileForMime(ytId, resolved.mimeType)
                    val proxy = YtLocalRangeProxy(
                        videoId = ytId,
                        remoteUrl = resolved.url,
                        headers = resolved.headers,
                        cacheDest = destFile,
                        knownLength = resolved.contentLength,
                        contentType = resolved.mimeType
                    )
                    val localProxyUrl = proxy.start()
                    if (localProxyUrl != null) {
                        val picked = resolved
                        mainHandler.post {
                            if (mySeq != playSeq) {
                                proxy.stop()
                                return@post
                            }
                            activeYtProxy?.stop()
                            activeYtProxy = proxy
                            playRemoteStreamUrl(
                                url = localProxyUrl,
                                song = song,
                                mySeq = mySeq,
                                headers = emptyMap(),
                                ytFallbackVideoId = ytId,
                                ytDirectStream = picked
                            )
                            prefetchNextYouTubeStreams(song)
                        }
                        return@thread
                    }
                }
                mainHandler.post {
                    if (mySeq != playSeq) return@post
                    if (resolved != null) {
                        playRemoteStreamUrl(
                            url = resolved.url,
                            song = song,
                            mySeq = mySeq,
                            headers = resolved.headers,
                            ytFallbackVideoId = if (resolved.fromWebResolver) null else ytId
                        )
                        prefetchNextYouTubeStreams(song)
                    } else {
                        _isPlaying.value = false
                        _libraryStatusMessage.value = "⚠️ YT 音频解析失败（请检查网络或重新登录 YT Music）"
                    }
                }
            }
            return
        }

        // 1. Play local imported file if present
        val localPath = song.localFilePath
        if (localPath != null && File(localPath).exists()) {
            try {
                releaseMediaPlayerSafely()
                requestMusicAudioFocus()
                currentTempFile?.delete()
                currentTempFile = null
                mediaPlayer = MediaPlayer().apply {
                    FileInputStream(localPath).use { fis -> setDataSource(fis.fd) }
                    setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    val vol = if (isDucked) 0.18f else baseVolume
                    setVolume(vol, vol)
                    setOnErrorListener { _, what, extra ->
                        Log.e(TAG, "Local MediaPlayer error what=$what extra=$extra")
                        _isPlaying.value = false
                        true
                    }
                    setOnCompletionListener {
                        if (mySeq == playSeq) onTrackEnded()
                    }
                    prepare()
                    start()
                }
                _isPlaying.value = true
                val realDur = (mediaPlayer?.duration ?: 0) / 1000
                if (realDur > 0) _durationSec.value = realDur
                _libraryStatusMessage.value = "正在播放: ${song.title}"
                return
            } catch (e: Exception) {
                Log.e(TAG, "Error playing local file $localPath", e)
                _isPlaying.value = false
                _libraryStatusMessage.value = "⚠️ 无法解码本地音频：${song.title}（${e.localizedMessage ?: "格式不支持"}）"
                return
            }
        }

        // 2. Play from encrypted container (assets or imported music_assets.dat)
        val cPath = containerAssetPath
        val cFile = containerLocalFile
        if ((cPath == null && cFile == null) || song.encryptedOffset < 0) {
            val avail = _playlist.value.firstOrNull { it.isAvailable }
            if (avail != null && avail.trackNumber != song.trackNumber) {
                playSong(avail)
            } else {
                _isPlaying.value = false
                _libraryStatusMessage.value = "【${song.title}】尚未导入音频文件，请点击右上角「导入音乐」放入歌曲"
            }
            return
        }

        Thread {
            try {
                if (mySeq != playSeq) return@Thread
                val inputStream = if (cFile != null && cFile.exists()) {
                    FileInputStream(cFile)
                } else if (cPath != null) {
                    context.assets.open(cPath)
                } else {
                    throw IllegalStateException("Encrypted audio container unavailable")
                }
                inputStream.use { stream ->
                    skipFullyExactly(stream, containerPayloadOffset + song.encryptedOffset.toLong())
                    if (mySeq != playSeq) return@Thread

                    val buf = ByteArray(song.encryptedLength)
                    var readTotal = 0
                    while (readTotal < buf.size) {
                        val r = stream.read(buf, readTotal, buf.size - readTotal)
                        if (r == -1) break
                        readTotal += r
                    }
                    if (readTotal <= 0) {
                        throw IllegalStateException("Empty audio payload read for ${song.title}")
                    }
                    for (i in 0 until readTotal) {
                        buf[i] = (buf[i].toInt() xor xorKey[i % xorKey.size].toInt()).toByte()
                    }
                    if (mySeq != playSeq) return@Thread

                    val ext = song.rawFilename.substringAfterLast(".", "mp3")
                    val tempFile = File.createTempFile("kon_music_", ".$ext", context.cacheDir)
                    FileOutputStream(tempFile).use { it.write(buf, 0, readTotal) }

                    mainHandler.post {
                        if (mySeq != playSeq) {
                            tempFile.delete()
                            return@post
                        }
                        try {
                            releaseMediaPlayerSafely()
                            requestMusicAudioFocus()
                            currentTempFile?.delete()
                            currentTempFile = tempFile

                            mediaPlayer = MediaPlayer().apply {
                                FileInputStream(tempFile).use { fis -> setDataSource(fis.fd) }
                                setAudioAttributes(
                                    AudioAttributes.Builder()
                                        .setUsage(AudioAttributes.USAGE_MEDIA)
                                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                        .build()
                                )
                                val vol = if (isDucked) 0.18f else baseVolume
                                setVolume(vol, vol)
                                setOnErrorListener { _, what, extra ->
                                    Log.e(TAG, "MediaPlayer error what=$what extra=$extra for ${song.title}")
                                    _isPlaying.value = false
                                    _libraryStatusMessage.value = "⚠️ 音频解码失败: ${song.title}"
                                    true
                                }
                                setOnCompletionListener {
                                    if (mySeq == playSeq) {
                                        tempFile.delete()
                                        if (currentTempFile == tempFile) currentTempFile = null
                                        onTrackEnded()
                                    }
                                }
                                prepare()
                                start()
                            }
                            _isPlaying.value = true
                            val realDur = (mediaPlayer?.duration ?: 0) / 1000
                            if (realDur > 0) _durationSec.value = realDur
                            _libraryStatusMessage.value = "正在播放: ${song.title}"
                        } catch (e: Exception) {
                            Log.e(TAG, "Playback error", e)
                            tempFile.delete()
                            if (currentTempFile == tempFile) currentTempFile = null
                            _isPlaying.value = false
                            _libraryStatusMessage.value = "⚠️ 播放失败: ${song.title}"
                        }
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "Decrypt music error", e)
                mainHandler.post {
                    if (mySeq == playSeq) {
                        _isPlaying.value = false
                        _libraryStatusMessage.value = "⚠️ 音频读取失败: ${song.title}"
                    }
                }
            }
        }.start()
    }

    private fun onTrackEnded() {
        when (_playMode.value) {
            MusicPlayMode.LOOP_SINGLE -> playSong(_currentTrack.value)
            MusicPlayMode.SHUFFLE -> {
                val avail = _playlist.value.filter { it.isAvailable }.ifEmpty { _playlist.value }
                playSong(avail.random())
            }
            MusicPlayMode.LOOP_ALL -> nextTrack()
        }
    }

    fun nextTrack() {
        val list = _playlist.value.filter { it.isAvailable }.ifEmpty { _playlist.value }
        if (list.isEmpty()) return
        val curKey = persistenceKey(_currentTrack.value)
        val idx = list.indexOfFirst { persistenceKey(it) == curKey }
        val next = list[if (idx < 0) 0 else (idx + 1) % list.size]
        playSong(next)
    }

    fun prevTrack() {
        val list = _playlist.value.filter { it.isAvailable }.ifEmpty { _playlist.value }
        if (list.isEmpty()) return
        val curKey = persistenceKey(_currentTrack.value)
        val idx = list.indexOfFirst { persistenceKey(it) == curKey }
        val prev = list[if (idx <= 0) list.lastIndex else idx - 1]
        playSong(prev)
    }


    fun removeSongCache(song: KOnSongItem) {
        if (persistenceKey(_currentTrack.value) == persistenceKey(song)) {
            playSeq++
            activeYtProxy?.stop(); activeYtProxy = null
            releaseMediaPlayerSafely()
            _isPlaying.value = false
        }
        song.localFilePath?.let { path ->
            if (path.contains(context.filesDir.absolutePath)) {
                try { File(path).delete() } catch (_: Exception) {}
            }
        }
        song.youtubeVideoId?.takeIf { it.isNotBlank() }?.let { ytId ->
            ytStreamCache.remove(ytId)
            runCatching { File(context.cacheDir, "yt_$ytId.m4a").delete() }
            runCatching { File(context.cacheDir, "yt_$ytId.webm").delete() }
        }
        _playlist.value = _playlist.value.mapNotNull { item ->
            if (item == song) {
                if (item.isCustomImport || item.youtubeVideoId != null || item.neteaseSongId != null || item.kugouHash != null) null
                else item.copy(localFilePath = null, encryptedOffset = -1, encryptedLength = 0)
            } else item
        }
        _libraryStatusMessage.value = "🗑️ 已删除缓存: ${song.title}"
    }

    private fun ytCacheFileForMime(videoId: String, mimeType: String): File {
        val ext = if (mimeType.contains("webm", ignoreCase = true)) "webm" else "m4a"
        return File(context.cacheDir, "yt_${videoId}.$ext")
    }

    private fun findCachedYtFile(videoId: String): File? {
        for (ext in listOf("m4a", "webm")) {
            val f = File(context.cacheDir, "yt_${videoId}.$ext")
            if (f.exists() && f.length() > 32_768L) {
                f.setLastModified(System.currentTimeMillis())
                return f
            }
        }
        return null
    }

    private fun downloadYouTubeToCache(videoId: String, stream: ResolvedYtStream): File? {
        val dest = ytCacheFileForMime(videoId, stream.mimeType)
        val saved = YtLocalRangeProxy.downloadInRangeChunks(stream.url, stream.headers, dest)
        if (saved != null) YtLocalRangeProxy.pruneOldCacheFiles(context.cacheDir, maxFiles = 25)
        return saved
    }

    private fun playLocalAudioFile(file: File, song: KOnSongItem, mySeq: Long) {
        activeYtProxy?.stop(); activeYtProxy = null
        try {
            releaseMediaPlayerSafely()
            requestMusicAudioFocus()
            mediaPlayer = MediaPlayer().apply {
                FileInputStream(file).use { fis -> setDataSource(fis.fd) }
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                val v = if (isDucked) 0.16f else baseVolume
                setVolume(v, v)
                setOnCompletionListener {
                    if (mySeq != playSeq) return@setOnCompletionListener
                    if (_playMode.value == MusicPlayMode.LOOP_SINGLE) playSong(song) else nextTrack()
                }
                prepare()
                start()
            }
            _isPlaying.value = true
            _durationSec.value = maxOf(1, (mediaPlayer?.duration ?: 0) / 1000)
            _libraryStatusMessage.value = "正在播放: ${song.title}"
            startProgressTimer()
        } catch (e: Exception) {
            _isPlaying.value = false
            _libraryStatusMessage.value = "⚠️ 播放失败: ${song.title}"
        }
    }

    private fun playRemoteStreamUrl(
        url: String,
        song: KOnSongItem,
        mySeq: Long,
        headers: Map<String, String>? = null,
        ytFallbackVideoId: String? = null,
        ytDirectStream: ResolvedYtStream? = null
    ) {
        try {
            releaseMediaPlayerSafely()
            requestMusicAudioFocus()
            currentTempFile?.delete()
            currentTempFile = null
            _libraryStatusMessage.value = "正在缓冲直连播放：${song.title}..."
            mediaPlayer = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                if (!headers.isNullOrEmpty()) {
                    setDataSource(context, Uri.parse(url), headers)
                } else {
                    setDataSource(url)
                }
                setOnPreparedListener { mp ->
                    if (mySeq != playSeq) { mp.release(); return@setOnPreparedListener }
                    val v = if (isDucked) 0.16f else baseVolume
                    mp.setVolume(v, v)
                    mp.start()
                    _isPlaying.value = true
                    _durationSec.value = maxOf(1, mp.duration / 1000)
                    _libraryStatusMessage.value = "正在直连播放：${song.title}"
                    startProgressTimer()
                }
                setOnCompletionListener {
                    if (mySeq != playSeq) return@setOnCompletionListener
                    if (_playMode.value == MusicPlayMode.LOOP_SINGLE) playSong(song) else nextTrack()
                }
                setOnErrorListener { _, what, extra ->
                    if (mySeq != playSeq) return@setOnErrorListener true
                    Log.w(TAG, "Remote MediaPlayer error what=$what extra=$extra url=${url.take(80)}")
                    if (ytDirectStream != null && url.startsWith("http://127.0.0.1:")) {
                        activeYtProxy?.stop(); activeYtProxy = null
                        _libraryStatusMessage.value = "正在切换 YT 直连通道：${song.title}..."
                        mainHandler.post {
                            if (mySeq == playSeq) {
                                playRemoteStreamUrl(
                                    url = ytDirectStream.url,
                                    song = song,
                                    mySeq = mySeq,
                                    headers = ytDirectStream.headers,
                                    ytFallbackVideoId = if (ytDirectStream.fromWebResolver) null else ytFallbackVideoId,
                                    ytDirectStream = null
                                )
                            }
                        }
                        return@setOnErrorListener true
                    }
                    if (!ytFallbackVideoId.isNullOrBlank()) {
                        activeYtProxy?.stop(); activeYtProxy = null
                        ytStreamCache.remove(ytFallbackVideoId)
                        _libraryStatusMessage.value = "正在启用 YT 网页解码兜底：${song.title}..."
                        kotlin.concurrent.thread(isDaemon = true) {
                            val webRes = resolveYouTubeViaHiddenWebView(ytFallbackVideoId)
                            mainHandler.post {
                                if (mySeq != playSeq) return@post
                                if (webRes != null) {
                                    playRemoteStreamUrl(
                                        url = webRes.url,
                                        song = song,
                                        mySeq = mySeq,
                                        headers = webRes.headers,
                                        ytFallbackVideoId = null,
                                        ytDirectStream = null
                                    )
                                } else {
                                    _isPlaying.value = false
                                    _libraryStatusMessage.value = "⚠️ YT 音频解码失败，请确认网络或重新登录 YT Music"
                                }
                            }
                        }
                        return@setOnErrorListener true
                    }
                    _isPlaying.value = false
                    _libraryStatusMessage.value = "⚠️ 该曲目受版权/网络限制，无法直连播放"
                    true
                }
                prepareAsync()
            }
        } catch (e: Exception) {
            _isPlaying.value = false
            _libraryStatusMessage.value = "⚠️ 播放失败：${e.localizedMessage ?: "未知错误"}"
        }
    }

    private fun playNeteaseTrackWithAuth(sid: String, song: KOnSongItem, mySeq: Long) {
        val ck = _neteaseCookie.value
        if (ck.isNotBlank()) {
            kotlin.concurrent.thread(isDaemon = true) {
                var resolved: String? = null
                var conn: java.net.HttpURLConnection? = null
                try {
                    val u = java.net.URL("https://interface.music.163.com/api/song/enhance/player/url?ids=%5B$sid%5D&br=320000")
                    conn = (u.openConnection() as java.net.HttpURLConnection).apply {
                        connectTimeout = 4500; readTimeout = 4500
                        setRequestProperty("User-Agent", "Mozilla/5.0")
                        setRequestProperty("Referer", "https://music.163.com/")
                        setRequestProperty("Cookie", ck)
                    }
                    val root = org.json.JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
                    val arr = root.optJSONArray("data")
                    val firstUrl = arr?.optJSONObject(0)?.optString("url", "") ?: ""
                    if (firstUrl.isNotBlank()) resolved = firstUrl
                } catch (_: Exception) {
                } finally {
                    conn?.disconnect()
                }
                mainHandler.post {
                    if (mySeq != playSeq) return@post
                    playRemoteStreamUrl(resolved ?: "https://music.163.com/song/media/outer/url?id=$sid.mp3", song, mySeq, mapOf("Referer" to "https://music.163.com/", "User-Agent" to "Mozilla/5.0"))
                }
            }
        } else {
            playRemoteStreamUrl("https://music.163.com/song/media/outer/url?id=$sid.mp3", song, mySeq)
        }
    }

    fun saveNeteaseLogin(cookie: String) {
        _neteaseCookie.value = cookie
        authPrefs.edit().putString("ne_cookie", cookie).apply()
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val conn = (java.net.URL("https://music.163.com/api/nuser/account/get").openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 10000; readTimeout = 10000
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                    setRequestProperty("Referer", "https://music.163.com/")
                    setRequestProperty("Cookie", cookie)
                }
                val root = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                val prof = root.optJSONObject("profile")
                if (prof != null) {
                    val nick = prof.optString("nickname", "网易云用户")
                    val uid = prof.optString("userId", "")
                    mainHandler.post {
                        _neteaseNick.value = nick
                        _neteaseUid.value = uid
                        authPrefs.edit().putString("ne_nick", nick).putString("ne_uid", uid).apply()
                        _libraryStatusMessage.value = "✅ 已登录网易云：$nick"
                        if (uid.isNotBlank()) fetchMyNeteasePlaylists()
                    }
                }
            } catch (_: Exception) {}
        }
    }

    fun logoutNetease() {
        _neteaseCookie.value = ""; _neteaseNick.value = ""; _neteaseUid.value = ""; _neteasePlaylists.value = emptyList()
        authPrefs.edit().remove("ne_cookie").remove("ne_nick").remove("ne_uid").remove("ne_playlists_cache").remove("ne_last_tracks").apply()
        _playlist.value = _playlist.value.filter { it.category != MusicCategoryFilter.NETEASE }
        _libraryStatusMessage.value = "已退出网易云账号"
    }

    fun fetchMyNeteasePlaylists() {
        val uid = _neteaseUid.value
        if (uid.isBlank()) return
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val conn = (java.net.URL("https://music.163.com/api/user/playlist?uid=$uid&limit=30").openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 10000; readTimeout = 10000
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                    setRequestProperty("Referer", "https://music.163.com/")
                    if (_neteaseCookie.value.isNotBlank()) setRequestProperty("Cookie", "${_neteaseCookie.value}; os=pc; appver=2.9.7")
                }
                val root = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                val arr = root.optJSONArray("playlist")
                val res = mutableListOf<Pair<String, String>>()
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val p = arr.getJSONObject(i)
                        val pid = p.optString("id", "")
                        val nm = p.optString("name", "歌单")
                        if (pid.isNotBlank()) res.add(pid to nm)
                    }
                }
                mainHandler.post { _neteasePlaylists.value = res; saveCachedPlaylists() }
            } catch (_: Exception) {}
        }
    }

    fun fetchEmbeddedNetease(rawInput: String) {
        val raw = rawInput.trim()
        if (raw.isEmpty()) return
        val idMatch = Regex("\\d{5,15}").find(raw)
        if ((raw.contains("playlist") || raw.matches(Regex("^\\d{5,15}$"))) && idMatch != null) {
            fetchEmbeddedNeteasePlaylist(idMatch.value)
        } else {
            searchNeteaseSongs(raw)
        }
    }

    fun fetchEmbeddedNeteasePlaylist(pid: String) {
        _libraryStatusMessage.value = "正在拉取网易云歌单 $pid..."
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val conn = (java.net.URL("https://music.163.com/api/playlist/detail?id=$pid").openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 10000; readTimeout = 10000
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                    setRequestProperty("Referer", "https://music.163.com/")
                    if (_neteaseCookie.value.isNotBlank()) setRequestProperty("Cookie", _neteaseCookie.value)
                }
                val root = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                val container = root.optJSONObject("result") ?: root.optJSONObject("playlist")
                val arr = container?.optJSONArray("tracks")
                applyNeteaseJsonTracks(arr, "网易云歌单")
            } catch (e: Exception) {
                mainHandler.post { _libraryStatusMessage.value = "⚠️ 网易云拉取失败：${e.localizedMessage ?: "请检查网络"}" }
            }
        }
    }

    private fun searchNeteaseSongs(keyword: String) {
        _isSearchPaginationActive.value = true; _searchResultPage.value = 0
        _libraryStatusMessage.value = "正在搜索网易云：$keyword..."
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val enc = java.net.URLEncoder.encode(keyword, "UTF-8")
                val conn = (java.net.URL("https://music.163.com/api/search/get/web?s=$enc&type=1&limit=50").openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 10000; readTimeout = 10000
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                    setRequestProperty("Referer", "https://music.163.com/")
                    if (_neteaseCookie.value.isNotBlank()) setRequestProperty("Cookie", _neteaseCookie.value)
                }
                val root = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                val arr = root.optJSONObject("result")?.optJSONArray("songs")
                applyNeteaseJsonTracks(arr, "网易云搜索")
            } catch (e: Exception) {
                mainHandler.post { _libraryStatusMessage.value = "⚠️ 搜索失败：${e.localizedMessage ?: "请重试"}" }
            }
        }
    }

    private fun applyNeteaseJsonTracks(arr: org.json.JSONArray?, sourceLabel: String) {
        val addedList = mutableListOf<KOnSongItem>()
        if (arr != null) {
            val limit = minOf(arr.length(), 80)
            for (i in 0 until limit) {
                val obj = arr.getJSONObject(i)
                val sid = obj.optString("id", "")
                if (sid.isBlank()) continue
                val name = obj.optString("name", "Unknown")
                val ars = obj.optJSONArray("artists") ?: obj.optJSONArray("ar")
                val arNames = mutableListOf<String>()
                if (ars != null) {
                    for (j in 0 until ars.length()) {
                        val an = ars.optJSONObject(j)?.optString("name", "") ?: ""
                        if (an.isNotBlank()) arNames.add(an)
                    }
                }
                val durSec = maxOf(30, (obj.optInt("duration", obj.optInt("dt", 210000))) / 1000)
                val durFmt = String.format("%02d:%02d", durSec / 60, durSec % 60)
                addedList.add(
                    KOnSongItem(
                        trackNumber = addedList.size + 1,
                        title = name,
                        titleRomaji = name,
                        artist = if (arNames.isEmpty()) "网易云音乐" else arNames.joinToString("/"),
                        album = sourceLabel,
                        category = MusicCategoryFilter.NETEASE,
                        vocalistChar = "网易云",
                        durationFormatted = durFmt,
                        approxDurationSeconds = durSec,
                        neteaseSongId = sid
                    )
                )
            }
        }
        mainHandler.post {
            val kept = _playlist.value.filter { it.category != MusicCategoryFilter.NETEASE }
            _playlist.value = kept + addedList
            if (addedList.isNotEmpty()) saveCachedTracks(MusicCategoryFilter.NETEASE)
            _libraryStatusMessage.value = if (addedList.isEmpty()) "⚠️ 未找到可播放曲目" else "✅ ${sourceLabel}已加载 ${addedList.size} 首歌曲，点击即播"
        }
    }

    private fun sha1Hex(input: String): String {
        val md = java.security.MessageDigest.getInstance("SHA-1")
        val bytes = md.digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    private val ytWebUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    private fun applyYouTubeAuthHeaders(conn: java.net.HttpURLConnection) {
        conn.setRequestProperty("User-Agent", ytWebUserAgent)
        conn.setRequestProperty("Origin", "https://music.youtube.com")
        conn.setRequestProperty("Referer", "https://music.youtube.com/")
        conn.setRequestProperty("X-Origin", "https://music.youtube.com")
        conn.setRequestProperty("X-Youtube-Client-Name", "67")
        conn.setRequestProperty("X-Youtube-Client-Version", "1.20241120.01.00")
        val ck = _ytCookie.value
        val sap = _ytSapisid.value
        if (ck.isNotBlank() && sap.isNotBlank()) {
            conn.setRequestProperty("Cookie", ck)
            val ts = System.currentTimeMillis() / 1000L
            val h = sha1Hex("$ts $sap https://music.youtube.com")
            conn.setRequestProperty("Authorization", "SAPISIDHASH ${ts}_$h")
            conn.setRequestProperty("X-Goog-AuthUser", "0")
            conn.setRequestProperty("X-Youtube-Bootstrap-Logged-In", "true")
        }
    }

    fun saveYouTubeLogin(cookie: String, sapisid: String) {
        if (sapisid.isBlank()) {
            _libraryStatusMessage.value = "⚠️ 未检测到 Google 登录凭证，请完成登录后再同步"
            return
        }
        _ytCookie.value = cookie
        _ytSapisid.value = sapisid
        authPrefs.edit().putString("yt_cookie", cookie).putString("yt_sapisid", sapisid).apply()
        _libraryStatusMessage.value = "✅ 已同步 Google / YT Music 账号，正在拉取歌单..."
        fetchMyYouTubePlaylists()
    }

    fun logoutYouTube() {
        _ytCookie.value = ""; _ytSapisid.value = ""; _ytPlaylists.value = emptyList()
        authPrefs.edit().remove("yt_cookie").remove("yt_sapisid").remove("yt_playlists_cache").remove("yt_last_tracks").apply()
        _playlist.value = _playlist.value.filter { it.category != MusicCategoryFilter.YOUTUBE }
        _libraryStatusMessage.value = "已退出 YouTube Music 账号"
    }

    fun fetchMyYouTubePlaylists() {
        if (_ytSapisid.value.isBlank() || _ytCookie.value.isBlank()) return
        kotlin.concurrent.thread(isDaemon = true) {
            val found = mutableListOf("LM" to "我点赞的音乐")
            val seen = hashSetOf("LM")
            fun runsText(obj: org.json.JSONObject?): String {
                if (obj == null) return ""
                val runs = obj.optJSONArray("runs")
                if (runs != null) {
                    return (0 until runs.length()).joinToString("") { runs.optJSONObject(it)?.optString("text", "") ?: "" }
                }
                return obj.optString("simpleText", "")
            }
            fun walk(node: Any?) {
                when (node) {
                    is org.json.JSONObject -> {
                        val bid = node.optJSONObject("navigationEndpoint")?.optJSONObject("browseEndpoint")?.optString("browseId", "")
                            ?: node.optJSONObject("browseEndpoint")?.optString("browseId", "") ?: ""
                        if ((bid.startsWith("VL") || bid.startsWith("PL")) && !seen.contains(bid)) {
                            var nm = runsText(node.optJSONObject("title"))
                            if (nm.isBlank()) {
                                val fc0 = node.optJSONArray("flexColumns")?.optJSONObject(0)?.optJSONObject("musicResponsiveListItemFlexColumnRenderer")?.optJSONObject("text")
                                nm = runsText(fc0)
                            }
                            if (nm.isBlank()) nm = node.optString("text", "")
                            if (nm.isNotBlank()) { seen.add(bid); found.add(bid to nm) }
                        }
                        val it = node.keys(); while (it.hasNext()) walk(node.opt(it.next()))
                    }
                    is org.json.JSONArray -> for (i in 0 until node.length()) walk(node.opt(i))
                }
            }
            for (browseId in listOf("FEmusic_liked_playlists", "FEmusic_library_landing")) {
                try {
                    val payload = org.json.JSONObject().apply {
                        put("context", org.json.JSONObject().put("client", org.json.JSONObject()
                            .put("clientName", "WEB_REMIX")
                            .put("clientVersion", "1.20241120.01.00")
                            .put("hl", "zh-TW")
                            .put("gl", "HK")))
                        put("browseId", browseId)
                    }
                    val conn = (java.net.URL("https://music.youtube.com/youtubei/v1/browse").openConnection() as java.net.HttpURLConnection).apply {
                        requestMethod = "POST"; doOutput = true; connectTimeout = 12000; readTimeout = 12000
                        setRequestProperty("Content-Type", "application/json")
                        applyYouTubeAuthHeaders(this)
                    }
                    conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                    val root = org.json.JSONTokener(conn.inputStream.bufferedReader().readText()).nextValue()
                    if (root is org.json.JSONObject) {
                        val vd = root.optJSONObject("responseContext")?.optString("visitorData", "") ?: ""
                        if (vd.isNotBlank()) ytVisitorData = vd
                    }
                    walk(root)
                } catch (_: Exception) {}
            }
            mainHandler.post {
                _ytPlaylists.value = found
                saveCachedPlaylists()
                _libraryStatusMessage.value = "✅ 已同步 ${found.size} 个 YT 个人歌单"
            }
        }
    }

    private fun extractYouTubeTracks(root: Any?, listMode: Boolean): List<KOnSongItem> {
        val seen = HashSet<String>()
        val addedList = mutableListOf<KOnSongItem>()

        fun runsText(obj: org.json.JSONObject?): String {
            if (obj == null) return ""
            val runs = obj.optJSONArray("runs")
            if (runs != null) {
                return (0 until runs.length()).joinToString("") { runs.optJSONObject(it)?.optString("text", "") ?: "" }
            }
            return obj.optString("simpleText", "")
        }

        fun parseDuration(raw: String): Pair<String, Int>? {
            val m = Regex("""(?:(\d{1,2}):)?(\d{1,2}):(\d{2})""").find(raw) ?: return null
            val parts = m.value.split(":").mapNotNull { it.toIntOrNull() }
            val sec = when (parts.size) {
                2 -> parts[0] * 60 + parts[1]
                3 -> parts[0] * 3600 + parts[1] * 60 + parts[2]
                else -> return null
            }
            val fmt = if (parts.size == 2) String.format("%02d:%02d", parts[0], parts[1]) else m.value
            return fmt to maxOf(1, sec)
        }

        fun findWatchVideoId(node: Any?): String? {
            when (node) {
                is org.json.JSONObject -> {
                    val v = node.optString("videoId", "")
                    if (v.isNotBlank()) return v
                    val it = node.keys(); while (it.hasNext()) {
                        findWatchVideoId(node.opt(it.next()))?.let { return it }
                    }
                }
                is org.json.JSONArray -> {
                    for (i in 0 until node.length()) {
                        findWatchVideoId(node.opt(i))?.let { return it }
                    }
                }
            }
            return null
        }

        fun addTrack(vid: String?, title: String, artist: String, rawDur: String = "") {
            if (vid.isNullOrBlank() || seen.contains(vid)) return
            val t = title.trim()
            if (t.isBlank() || t == "[Deleted video]" || t == "[Private video]") return
            seen.add(vid)
            val parsed = parseDuration(rawDur) ?: parseDuration(artist)
            addedList.add(
                KOnSongItem(
                    trackNumber = addedList.size + 1,
                    title = t,
                    titleRomaji = t,
                    artist = artist.trim().ifBlank { "YouTube Music" },
                    album = if (listMode) "YT 歌单" else "YT 搜索",
                    category = MusicCategoryFilter.YOUTUBE,
                    vocalistChar = "YTM",
                    durationFormatted = parsed?.first ?: "--:--",
                    approxDurationSeconds = parsed?.second ?: 210,
                    youtubeVideoId = vid
                )
            )
        }

        fun walk(node: Any?) {
            if (addedList.size >= 60) return
            when (node) {
                is org.json.JSONObject -> {
                    val flex = node.optJSONArray("flexColumns")
                    if (flex != null && flex.length() > 0) {
                        val titleObj = flex.optJSONObject(0)?.optJSONObject("musicResponsiveListItemFlexColumnRenderer")?.optJSONObject("text")
                        val title = runsText(titleObj)
                        val artistObj = if (flex.length() > 1) flex.optJSONObject(1)?.optJSONObject("musicResponsiveListItemFlexColumnRenderer")?.optJSONObject("text") else null
                        val artist = runsText(artistObj)
                        var fixedDur = ""
                        val fixed = node.optJSONArray("fixedColumns")
                        if (fixed != null) {
                            for (i in 0 until fixed.length()) {
                                val ft = runsText(fixed.optJSONObject(i)?.optJSONObject("musicResponsiveListItemFixedColumnRenderer")?.optJSONObject("text"))
                                if (parseDuration(ft) != null) { fixedDur = ft; break }
                            }
                        }
                        val vid = node.optJSONObject("playlistItemData")?.optString("videoId", "")?.takeIf { it.isNotBlank() }
                            ?: findWatchVideoId(node.opt("overlay"))
                            ?: findWatchVideoId(titleObj)
                        if (!vid.isNullOrBlank() && title.isNotBlank()) {
                            addTrack(vid, title, artist, fixedDur)
                        }
                    }
                    val watchVid = node.optJSONObject("navigationEndpoint")?.optJSONObject("watchEndpoint")?.optString("videoId", "")
                    if (!watchVid.isNullOrBlank()) {
                        val t = runsText(node.optJSONObject("title"))
                        val ar = runsText(node.optJSONObject("subtitle"))
                        if (t.isNotBlank()) addTrack(watchVid, t, ar)
                    }
                    val directVid = node.optString("videoId", "")
                    if (directVid.isNotBlank() && node.has("title")) {
                        val t = runsText(node.optJSONObject("title"))
                        val ar = runsText(node.optJSONObject("ownerText") ?: node.optJSONObject("shortBylineText") ?: node.optJSONObject("longBylineText"))
                        val len = runsText(node.optJSONObject("lengthText"))
                        addTrack(directVid, t, ar, len)
                    }
                    val it = node.keys(); while (it.hasNext()) walk(node.opt(it.next()))
                }
                is org.json.JSONArray -> for (i in 0 until node.length()) walk(node.opt(i))
            }
        }
        walk(root)
        return addedList
    }

    private fun extractContinuationToken(node: Any?): String? {
        when (node) {
            is org.json.JSONObject -> {
                val t1 = node.optJSONObject("nextContinuationData")?.optString("continuation", "")
                if (!t1.isNullOrBlank()) return t1
                val t2 = node.optJSONObject("continuationCommand")?.optString("token", "")
                if (!t2.isNullOrBlank()) return t2
                val it = node.keys(); while (it.hasNext()) {
                    extractContinuationToken(node.opt(it.next()))?.let { return it }
                }
            }
            is org.json.JSONArray -> {
                for (i in 0 until node.length()) {
                    extractContinuationToken(node.opt(i))?.let { return it }
                }
            }
        }
        return null
    }

    fun fetchEmbeddedYouTubePlaylist(rawInput: String) {
        val raw = rawInput.trim()
        if (raw.isEmpty()) return
        _libraryStatusMessage.value = "正在直连 YouTube Music..."
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val listMatch = Regex("list=([A-Za-z0-9_-]+)").find(raw)
                val listId = when {
                    listMatch != null -> listMatch.groupValues[1]
                    raw == "LM" || raw.startsWith("PL") || raw.startsWith("VL") || raw.startsWith("OLAK") -> raw
                    else -> null
                }
                val endpoint = if (listId != null) "https://music.youtube.com/youtubei/v1/browse" else "https://music.youtube.com/youtubei/v1/search"
                val payload = org.json.JSONObject().apply {
                    put("context", org.json.JSONObject().put("client", org.json.JSONObject()
                        .put("clientName", "WEB_REMIX")
                        .put("clientVersion", "1.20241120.01.00")
                        .put("hl", "zh-TW")
                        .put("gl", "HK")))
                    if (listId != null) put("browseId", if (listId == "LM" || listId.startsWith("VL")) listId else "VL$listId")
                    else {
                        put("query", raw)
                        put("params", "EgWKAQIIAWoMEAMQBBAJEAoQBRAV")
                    }
                }
                val conn = (java.net.URL(endpoint).openConnection() as java.net.HttpURLConnection).apply {
                    requestMethod = "POST"; doOutput = true; connectTimeout = 12000; readTimeout = 12000
                    setRequestProperty("Content-Type", "application/json")
                    applyYouTubeAuthHeaders(this)
                }
                conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                val root = org.json.JSONTokener(conn.inputStream.bufferedReader().readText()).nextValue()
                if (root is org.json.JSONObject) {
                    val vd = root.optJSONObject("responseContext")?.optString("visitorData", "") ?: ""
                    if (vd.isNotBlank()) ytVisitorData = vd
                }
                val merged = extractYouTubeTracks(root, listId != null).toMutableList()
                if (merged.isNotEmpty()) {
                    mainHandler.post {
                        val kept = _playlist.value.filter { it.category != MusicCategoryFilter.YOUTUBE }
                        _playlist.value = kept + merged
                        saveCachedTracks(MusicCategoryFilter.YOUTUBE)
                        _libraryStatusMessage.value = "✅ 已加载 ${merged.size} 首 YT Music 歌曲，点击即播"
                    }
                }
                val seenIds = merged.mapNotNull { it.youtubeVideoId }.toHashSet()
                var nextTok = if (merged.size < 50) extractContinuationToken(root) else null
                var pagesLeft = 2
                while (!nextTok.isNullOrBlank() && merged.size < 60 && pagesLeft > 0) {
                    pagesLeft--
                    val cConn = (java.net.URL("$endpoint?continuation=$nextTok&ctoken=$nextTok&type=next").openConnection() as java.net.HttpURLConnection).apply {
                        requestMethod = "POST"; doOutput = true; connectTimeout = 10000; readTimeout = 10000
                        setRequestProperty("Content-Type", "application/json")
                        applyYouTubeAuthHeaders(this)
                    }
                    val cPayload = org.json.JSONObject().apply {
                        put("context", org.json.JSONObject().put("client", org.json.JSONObject()
                            .put("clientName", "WEB_REMIX")
                            .put("clientVersion", "1.20241120.01.00")
                            .put("hl", "zh-TW")
                            .put("gl", "HK")))
                        put("continuation", nextTok)
                    }
                    cConn.outputStream.use { it.write(cPayload.toString().toByteArray(Charsets.UTF_8)) }
                    val cRoot = org.json.JSONTokener(cConn.inputStream.bufferedReader().readText()).nextValue()
                    for (t in extractYouTubeTracks(cRoot, listId != null)) {
                        val vid = t.youtubeVideoId ?: continue
                        if (!seenIds.contains(vid) && merged.size < 60) {
                            seenIds.add(vid)
                            merged.add(t.copy(trackNumber = merged.size + 1))
                        }
                    }
                    nextTok = extractContinuationToken(cRoot)
                }

                // Fallback to standard YouTube WEB search if YTM search returned empty
                if (merged.isEmpty() && listId == null) {
                    val fbConn = (java.net.URL("https://www.youtube.com/youtubei/v1/search").openConnection() as java.net.HttpURLConnection).apply {
                        requestMethod = "POST"; doOutput = true; connectTimeout = 12000; readTimeout = 12000
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("User-Agent", ytWebUserAgent)
                        setRequestProperty("Origin", "https://www.youtube.com")
                    }
                    val fbPayload = org.json.JSONObject().apply {
                        put("context", org.json.JSONObject().put("client", org.json.JSONObject()
                            .put("clientName", "WEB").put("clientVersion", "2.20241120.01.00").put("hl", "zh-TW").put("gl", "HK")))
                        put("query", raw)
                    }
                    fbConn.outputStream.use { it.write(fbPayload.toString().toByteArray(Charsets.UTF_8)) }
                    val fbRoot = org.json.JSONTokener(fbConn.inputStream.bufferedReader().readText()).nextValue()
                    merged.addAll(extractYouTubeTracks(fbRoot, false))
                }

                mainHandler.post {
                    val kept = _playlist.value.filter { it.category != MusicCategoryFilter.YOUTUBE }
                    _playlist.value = kept + merged
                    if (merged.isNotEmpty()) saveCachedTracks(MusicCategoryFilter.YOUTUBE)
                    _libraryStatusMessage.value = if (merged.isEmpty()) "⚠️ 未找到可播放曲目" else "✅ 已加载 ${merged.size} 首 YT Music 歌曲，点击即播"
                }
            } catch (e: Exception) {
                mainHandler.post { _libraryStatusMessage.value = "⚠️ YT 解析失败：${e.localizedMessage ?: "请检查网络"}" }
            }
        }
    }

    private fun prefetchNextYouTubeStreams(song: KOnSongItem) {
        val ytList = _playlist.value.filter { it.category == MusicCategoryFilter.YOUTUBE && !it.youtubeVideoId.isNullOrBlank() }
        val idx = ytList.indexOfFirst { it.youtubeVideoId == song.youtubeVideoId }
        if (idx < 0 || ytList.isEmpty()) return
        for (offset in 1..2) {
            val vid = ytList[(idx + offset) % ytList.size].youtubeVideoId ?: continue
            if (findCachedYtFile(vid) != null) continue
            kotlin.concurrent.thread(isDaemon = true) {
                val res = resolveYouTubeStreamUrl(vid)
                if (offset == 1 && res != null && !res.url.contains(".m3u8")) {
                    downloadYouTubeToCache(vid, res)
                }
            }
        }
    }

    private fun resolveYouTubeStreamUrl(videoId: String): ResolvedYtStream? {
        ytStreamCache[videoId]?.let { if (it.expiresAtMs > System.currentTimeMillis()) return it.stream }
        data class YtClient(
            val name: String,
            val ver: String,
            val cid: String,
            val ua: String,
            val extra: Map<String, Any>,
            val useAuth: Boolean = false,
            val endpoint: String = "https://www.youtube.com/youtubei/v1/player",
            val origin: String = "https://m.youtube.com"
        )
        val hasAuth = _ytCookie.value.isNotBlank() && _ytSapisid.value.isNotBlank()
        val clients = buildList {
            // 1. Authenticated MWEB & WEB_REMIX first when logged in (matches iOS 15+ parity for age/region/music-licensed tracks)
            if (hasAuth) {
                add(
                    YtClient(
                        name = "MWEB",
                        ver = "2.20241120.01.00",
                        cid = "2",
                        ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
                        extra = mapOf("platform" to "MOBILE"),
                        useAuth = true,
                        endpoint = "https://m.youtube.com/youtubei/v1/player",
                        origin = "https://m.youtube.com"
                    )
                )
                add(
                    YtClient(
                        name = "WEB_REMIX",
                        ver = "1.20241120.01.00",
                        cid = "67",
                        ua = ytWebUserAgent,
                        extra = mapOf("platform" to "DESKTOP"),
                        useAuth = true,
                        endpoint = "https://music.youtube.com/youtubei/v1/player",
                        origin = "https://music.youtube.com"
                    )
                )
            }
            // 2. Fast PoToken-exempt / direct-URL clients (parity with iOS 15+)
            add(
                YtClient(
                    name = "ANDROID_VR",
                    ver = "1.60.19",
                    cid = "28",
                    ua = "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
                    extra = mapOf("deviceMake" to "Oculus", "deviceModel" to "Quest 3", "osName" to "Android", "osVersion" to "12L", "androidSdkVersion" to 32)
                )
            )
            add(
                YtClient(
                    name = "IOS",
                    ver = "19.45.4",
                    cid = "5",
                    ua = "com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X)",
                    extra = mapOf("deviceMake" to "Apple", "deviceModel" to "iPhone16,2", "osName" to "iPhone", "osVersion" to "18.1.0.22B83")
                )
            )
            add(
                YtClient(
                    name = "ANDROID",
                    ver = "19.44.38",
                    cid = "3",
                    ua = "com.google.android.youtube/19.44.38 (Linux; U; Android 14) gzip",
                    extra = mapOf("androidSdkVersion" to 34)
                )
            )
            add(
                YtClient(
                    name = "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
                    ver = "2.0",
                    cid = "85",
                    ua = "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version",
                    extra = mapOf("platform" to "TV"),
                    useAuth = hasAuth,
                    endpoint = "https://www.youtube.com/youtubei/v1/player",
                    origin = "https://www.youtube.com"
                )
            )
        }
        for (c in clients) {
            var conn: java.net.HttpURLConnection? = null
            try {
                val clientObj = org.json.JSONObject().apply {
                    put("clientName", c.name); put("clientVersion", c.ver); put("hl", "zh-TW"); put("gl", "HK")
                    c.extra.forEach { (k, v) -> put(k, v) }
                    if (ytVisitorData.isNotBlank()) put("visitorData", ytVisitorData)
                }
                val ctxObj = org.json.JSONObject().put("client", clientObj)
                if (c.name == "TVHTML5_SIMPLY_EMBEDDED_PLAYER") {
                    ctxObj.put("thirdParty", org.json.JSONObject().put("embedUrl", "https://www.youtube.com/"))
                }
                val payload = org.json.JSONObject().apply {
                    put("videoId", videoId); put("contentCheckOk", true); put("racyCheckOk", true)
                    put("context", ctxObj)
                }
                conn = (java.net.URL(c.endpoint).openConnection() as java.net.HttpURLConnection).apply {
                    requestMethod = "POST"; doOutput = true; connectTimeout = 9000; readTimeout = 9000
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("User-Agent", c.ua)
                    setRequestProperty("X-Youtube-Client-Name", c.cid)
                    setRequestProperty("X-Youtube-Client-Version", c.ver)
                    if (ytVisitorData.isNotBlank()) setRequestProperty("X-Goog-Visitor-Id", ytVisitorData)
                    if (c.useAuth && hasAuth) {
                        val ck = _ytCookie.value
                        val sap = _ytSapisid.value
                        val ts = System.currentTimeMillis() / 1000L
                        val h = sha1Hex("$ts $sap ${c.origin}")
                        setRequestProperty("Cookie", ck)
                        setRequestProperty("Origin", c.origin)
                        setRequestProperty("Referer", "${c.origin}/")
                        setRequestProperty("X-Origin", c.origin)
                        setRequestProperty("Authorization", "SAPISIDHASH ${ts}_$h")
                        setRequestProperty("X-Goog-AuthUser", "0")
                        setRequestProperty("X-Youtube-Bootstrap-Logged-In", "true")
                    }
                }
                conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                if (conn.responseCode !in 200..299) continue
                val root = org.json.JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
                val sd = root.optJSONObject("streamingData") ?: continue
                val list = mutableListOf<org.json.JSONObject>()
                sd.optJSONArray("adaptiveFormats")?.let { a -> for (i in 0 until a.length()) list.add(a.getJSONObject(i)) }
                sd.optJSONArray("formats")?.let { a -> for (i in 0 until a.length()) list.add(a.getJSONObject(i)) }

                val audioMp4s = list.filter { f ->
                    val mime = f.optString("mimeType", "").lowercase()
                    f.optString("url", "").isNotBlank() && (mime.contains("audio/mp4") || mime.contains("audio/m4a"))
                }
                val audioWebms = list.filter { f ->
                    val mime = f.optString("mimeType", "").lowercase()
                    f.optString("url", "").isNotBlank() && mime.contains("audio/webm")
                }
                var pickedObj: org.json.JSONObject? =
                    audioMp4s.firstOrNull { it.optInt("itag", 0) == 140 }
                        ?: audioMp4s.minByOrNull { it.optInt("bitrate", 999_999) }
                        ?: audioWebms.firstOrNull { it.optInt("itag", 0) == 251 }
                        ?: audioWebms.minByOrNull { it.optInt("bitrate", 999_999) }
                        ?: list.firstOrNull { it.optString("mimeType", "").lowercase().contains("mp4") && it.optString("url", "").isNotBlank() }

                val pickedUrl = pickedObj?.optString("url", "")?.takeIf { it.isNotBlank() }
                    ?: sd.optString("hlsManifestUrl", "").takeIf { it.isNotBlank() }

                if (!pickedUrl.isNullOrBlank()) {
                    val clen = pickedObj?.optString("contentLength", "")?.toLongOrNull() ?: -1L
                    val rawMime = pickedObj?.optString("mimeType", "")?.substringBefore(";")?.trim().orEmpty()
                    val cleanMime = when {
                        rawMime.contains("audio/webm", ignoreCase = true) -> "audio/webm"
                        rawMime.contains("video/mp4", ignoreCase = true) -> "video/mp4"
                        else -> "audio/mp4"
                    }
                    val hdrs = buildMap {
                        put("User-Agent", c.ua)
                        if (c.useAuth && hasAuth) {
                            put("Origin", c.origin)
                            put("Referer", "${c.origin}/")
                            put("Cookie", _ytCookie.value)
                        }
                    }
                    val resolved = ResolvedYtStream(
                        url = pickedUrl,
                        headers = hdrs,
                        contentLength = clen,
                        mimeType = cleanMime,
                        fromWebResolver = false
                    )
                    ytStreamCache[videoId] = CachedYTStream(resolved, System.currentTimeMillis() + 1500_000L)
                    KOnDiagnostics.log("YTMusic", "Resolved $videoId via ${c.name} ($cleanMime, len=$clen)")
                    return resolved
                }
            } catch (e: Exception) {
                KOnDiagnostics.log("YTMusic", "Client ${c.name} failed for $videoId: ${e.message}")
            } finally {
                conn?.disconnect()
            }
        }
        return null
    }

    /**
     * Hidden Android WebView YouTube Stream Resolver (iOS 15+ KOnYTStreamWebResolver parity).
     * Lets YouTube's official JS player generate BotGuard PoToken and decipher `signatureCipher` + `n`
     * using the logged-in CookieManager session, capturing direct audio URLs from both
     * `shouldInterceptRequest` (googlevideo.com/videoplayback) and `<video>.currentSrc`.
     */
    private fun resolveYouTubeViaHiddenWebView(videoId: String): ResolvedYtStream? {
        val latch = java.util.concurrent.CountDownLatch(1)
        val resultRef = java.util.concurrent.atomic.AtomicReference<ResolvedYtStream?>(null)
        val fallbackMuxedRef = java.util.concurrent.atomic.AtomicReference<ResolvedYtStream?>(null)
        val finished = java.util.concurrent.atomic.AtomicBoolean(false)
        val webViewRef = java.util.concurrent.atomic.AtomicReference<android.webkit.WebView?>(null)
        val mobileSafariUa = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"

        fun cleanGooglevideoUrl(rawUrl: String): String {
            return runCatching {
                val uri = Uri.parse(rawUrl)
                val b = uri.buildUpon().clearQuery()
                val dropKeys = setOf("range", "rn", "rbuf", "ump", "srfvp")
                for (name in uri.queryParameterNames) {
                    if (name.lowercase() !in dropKeys) {
                        for (v in uri.getQueryParameters(name)) {
                            b.appendQueryParameter(name, v)
                        }
                    }
                }
                b.build().toString()
            }.getOrDefault(rawUrl)
        }

        fun destroyWebViewOnMain() {
            mainHandler.post {
                val wv = webViewRef.getAndSet(null) ?: return@post
                runCatching { wv.stopLoading() }
                runCatching { wv.onPause() }
                runCatching { wv.loadUrl("about:blank") }
                runCatching { wv.destroy() }
            }
        }

        fun completeWith(stream: ResolvedYtStream?) {
            if (!finished.compareAndSet(false, true)) return
            resultRef.set(stream)
            latch.countDown()
            destroyWebViewOnMain()
        }

        mainHandler.post {
            try {
                val cm = android.webkit.CookieManager.getInstance()
                cm.setAcceptCookie(true)
                val savedCk = _ytCookie.value
                if (savedCk.isNotBlank()) {
                    for (pair in savedCk.split(";")) {
                        val trimmed = pair.trim()
                        if (trimmed.contains("=")) {
                            cm.setCookie("https://m.youtube.com", trimmed)
                            cm.setCookie("https://www.youtube.com", trimmed)
                        }
                    }
                    cm.flush()
                }
                val wv = android.webkit.WebView(context.applicationContext)
                webViewRef.set(wv)
                wv.layout(0, 0, 360, 640)
                wv.settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    userAgentString = mobileSafariUa
                }
                cm.setAcceptThirdPartyCookies(wv, true)
                wv.webViewClient = object : android.webkit.WebViewClient() {
                    override fun shouldInterceptRequest(
                        view: android.webkit.WebView?,
                        request: android.webkit.WebResourceRequest?
                    ): android.webkit.WebResourceResponse? {
                        val rawUrl = request?.url?.toString() ?: return null
                        if (!finished.get() && rawUrl.contains("googlevideo.com/videoplayback")) {
                            val lower = rawUrl.lowercase()
                            val isAudioMp4 = lower.contains("mime=audio%2fmp4") || lower.contains("mime=audio/mp4") || lower.contains("itag=140") || lower.contains("itag=139")
                            val isAudioWebm = lower.contains("mime=audio%2fwebm") || lower.contains("mime=audio/webm") || lower.contains("itag=251") || lower.contains("itag=250") || lower.contains("itag=249")
                            val isMuxedMp4 = lower.contains("itag=18") || lower.contains("mime=video%2fmp4") || lower.contains("mime=video/mp4")
                            if (isAudioMp4 || isAudioWebm || isMuxedMp4) {
                                val cleaned = cleanGooglevideoUrl(rawUrl)
                                val clen = Regex("[?&]clen=(\\d+)").find(cleaned)?.groupValues?.get(1)?.toLongOrNull() ?: -1L
                                val mime = when {
                                    isAudioMp4 -> "audio/mp4"
                                    isAudioWebm -> "audio/webm"
                                    else -> "video/mp4"
                                }
                                val hdrs = buildMap {
                                    put("User-Agent", request.requestHeaders["User-Agent"] ?: mobileSafariUa)
                                    put("Referer", "https://m.youtube.com/")
                                    put("Origin", "https://m.youtube.com")
                                    val liveCk = cm.getCookie("https://m.youtube.com") ?: _ytCookie.value
                                    if (liveCk.isNotBlank()) put("Cookie", liveCk)
                                }
                                val candidate = ResolvedYtStream(cleaned, hdrs, clen, mime, fromWebResolver = true)
                                if (isAudioMp4 || isAudioWebm) {
                                    completeWith(candidate)
                                } else {
                                    fallbackMuxedRef.compareAndSet(null, candidate)
                                }
                            }
                        }
                        return super.shouldInterceptRequest(view, request)
                    }

                    override fun onRenderProcessGone(
                        view: android.webkit.WebView?,
                        detail: android.webkit.RenderProcessGoneDetail?
                    ): Boolean {
                        completeWith(fallbackMuxedRef.get())
                        return true
                    }
                }
                wv.loadUrl("https://m.youtube.com/watch?v=$videoId&app=m")

                var polls = 0
                val pollRunnable = object : Runnable {
                    override fun run() {
                        if (finished.get()) return
                        polls += 1
                        val cur = webViewRef.get()
                        if (cur == null || polls > 28) {
                            completeWith(fallbackMuxedRef.get())
                            return
                        }
                        // If we already captured a muxed MP4 stream and waited >= 3s for pure audio, use it
                        if (polls >= 8 && fallbackMuxedRef.get() != null) {
                            completeWith(fallbackMuxedRef.get())
                            return
                        }
                        val js = """
                            (function(){
                              try {
                                var v = document.querySelector('video');
                                if (v) {
                                  v.muted = true;
                                  if (v.paused) { try { v.play().catch(function(){}); } catch(e){} }
                                  var s = v.currentSrc || v.src || '';
                                  if (s && s.indexOf('http') === 0) return s;
                                }
                                var btn = document.querySelector('.ytp-large-play-button, button[aria-label*="Play"], button[aria-label*="播放"]');
                                if (btn) { try { btn.click(); } catch(e){} }
                                var pr = window.ytInitialPlayerResponse;
                                if (pr && pr.streamingData) {
                                  var af = pr.streamingData.adaptiveFormats || [];
                                  for (var i = 0; i < af.length; i++) {
                                    var m = (af[i].mimeType || '').toLowerCase();
                                    if (af[i].url && (m.indexOf('audio/mp4') >= 0 || m.indexOf('audio/webm') >= 0)) return af[i].url;
                                  }
                                  var fm = pr.streamingData.formats || [];
                                  for (var j = 0; j < fm.length; j++) {
                                    if (fm[j].url) return fm[j].url;
                                  }
                                  if (pr.streamingData.hlsManifestUrl) return pr.streamingData.hlsManifestUrl;
                                }
                              } catch(e) {}
                              return '';
                            })();
                        """.trimIndent()
                        runCatching {
                            cur.evaluateJavascript(js) { raw ->
                                if (finished.get() || raw.isNullOrBlank() || raw == "null") return@evaluateJavascript
                                val unquoted = runCatching { org.json.JSONArray("[$raw]").optString(0, "") }.getOrDefault("")
                                if (unquoted.startsWith("http")) {
                                    val cleaned = cleanGooglevideoUrl(unquoted)
                                    val clen = Regex("[?&]clen=(\\d+)").find(cleaned)?.groupValues?.get(1)?.toLongOrNull() ?: -1L
                                    val lower = cleaned.lowercase()
                                    val mime = when {
                                        lower.contains("audio%2fwebm") || lower.contains("audio/webm") -> "audio/webm"
                                        lower.contains("video%2fmp4") || lower.contains("video/mp4") -> "video/mp4"
                                        else -> "audio/mp4"
                                    }
                                    val hdrs = buildMap {
                                        put("User-Agent", mobileSafariUa)
                                        put("Referer", "https://m.youtube.com/")
                                        put("Origin", "https://m.youtube.com")
                                        val liveCk = cm.getCookie("https://m.youtube.com") ?: _ytCookie.value
                                        if (liveCk.isNotBlank()) put("Cookie", liveCk)
                                    }
                                    completeWith(ResolvedYtStream(cleaned, hdrs, clen, mime, fromWebResolver = true))
                                }
                            }
                        }
                        mainHandler.postDelayed(this, 420L)
                    }
                }
                mainHandler.postDelayed(pollRunnable, 750L)
            } catch (e: Exception) {
                KOnDiagnostics.log("YTMusic", "Hidden WebView resolver error: ${e.message}")
                completeWith(null)
            }
        }

        latch.await(13_500L, java.util.concurrent.TimeUnit.MILLISECONDS)
        if (!finished.get()) {
            completeWith(fallbackMuxedRef.get())
        }
        val finalRes = resultRef.get()
        if (finalRes != null) {
            ytStreamCache[videoId] = CachedYTStream(finalRes, System.currentTimeMillis() + 1500_000L)
            KOnDiagnostics.log("YTMusic", "Resolved $videoId via HiddenWebView (${finalRes.mimeType})")
        }
        return finalRes
    }

    // --- 酷狗音乐直连搜歌、播放与登录 ---
    private fun extractKugouCookieParam(key: String): String {
        for (part in _kugouCookie.value.split(";")) {
            val tr = part.trim()
            if (tr.startsWith("$key=")) return tr.substring(key.length + 1)
        }
        return ""
    }

    private fun kugouDeviceDfid(): String {
        val ck = extractKugouCookieParam("dfid")
        if (ck.length >= 16) return ck
        val saved = authPrefs.getString("kg_dfid", "") ?: ""
        if (saved.length == 24) return saved
        val seed = "htt_kg_dfid_${java.util.UUID.randomUUID()}".toByteArray(Charsets.UTF_8)
        val md = java.security.MessageDigest.getInstance("MD5").digest(seed)
        val df = md.joinToString("") { "%02X".format(it) }.take(24)
        authPrefs.edit().putString("kg_dfid", df).apply()
        return df
    }

    private fun kugouDeviceMid(): String {
        val ck = extractKugouCookieParam("kg_mid")
        if (ck.length >= 16) return ck
        val saved = authPrefs.getString("kg_mid", "") ?: ""
        if (saved.length >= 16) return saved
        val seed = "htt_kg_mid_${java.util.UUID.randomUUID()}".toByteArray(Charsets.UTF_8)
        val md = java.security.MessageDigest.getInstance("MD5").digest(seed)
        val mid = md.joinToString("") { "%02x".format(it) }
        authPrefs.edit().putString("kg_mid", mid).apply()
        return mid
    }

    private fun signedKugouUrl(base: String, params: Map<String, String>): String {
        val sorted = params.keys.sorted()
        val raw = StringBuilder("NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt")
        val qParts = mutableListOf<String>()
        for (k in sorted) {
            val v = params[k] ?: ""
            raw.append(k).append("=").append(v)
            qParts.add("$k=${java.net.URLEncoder.encode(v, "UTF-8")}")
        }
        raw.append("NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt")
        val md = java.security.MessageDigest.getInstance("MD5").digest(raw.toString().toByteArray(Charsets.UTF_8))
        val sig = md.joinToString("") { "%02x".format(it) }
        qParts.add("signature=$sig")
        return "$base?${qParts.joinToString("&")}"
    }

    private fun signedKugouAndroidUrl(base: String, params: Map<String, String>, bodyStr: String = "", isLite: Boolean = false): String {
        val salt = if (isLite) "LnT6xpN3khm36zse0QzvmgTZ3waWdRSA" else "OIlwieks28dk2k092lksi2UIkp"
        val sorted = params.keys.sorted()
        val raw = StringBuilder(salt)
        val qParts = mutableListOf<String>()
        for (k in sorted) {
            val v = params[k] ?: ""
            raw.append(k).append("=").append(v)
            qParts.add("$k=${java.net.URLEncoder.encode(v, "UTF-8")}")
        }
        raw.append(bodyStr)
        raw.append(salt)
        val md = java.security.MessageDigest.getInstance("MD5").digest(raw.toString().toByteArray(Charsets.UTF_8))
        val sig = md.joinToString("") { "%02x".format(it) }
        qParts.add("signature=$sig")
        return "$base?${qParts.joinToString("&")}"
    }

    /** 酷狗概念版 / 酷狗音乐 App 扫码登录：生成二维码 key 与图片 URL */
    fun createKugouQrCode(onResult: (key: String?, imgUrl: String?, error: String?) -> Unit) {
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val ts = System.currentTimeMillis().toString()
                val params = mapOf(
                    "appid" to "1001",
                    "type" to "1",
                    "plat" to "4",
                    "qrcode_txt" to "https://h5.kugou.com/apps/loginQRCode/html/index.html?appid=3116&",
                    "srcappid" to "2919",
                    "clientver" to "1000",
                    "mid" to kugouDeviceMid(),
                    "uuid" to kugouDeviceMid(),
                    "dfid" to "-",
                    "clienttime" to ts
                )
                val url = signedKugouUrl("https://login-user.kugou.com/v2/qrcode", params)
                val conn = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 9000; readTimeout = 9000
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36")
                }
                val root = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                val data = root.optJSONObject("data")
                val key = data?.optString("qrcode", "") ?: ""
                val img = data?.optString("qrcode_img", "") ?: ""
                mainHandler.post {
                    if (key.isNotBlank() && img.isNotBlank()) onResult(key, img, null)
                    else onResult(null, null, "二维码生成失败，请重试或切换网页登录")
                }
            } catch (e: Exception) {
                mainHandler.post { onResult(null, null, "网络请求失败：${e.localizedMessage ?: "请重试"}") }
            }
        }
    }

    /** 轮询酷狗概念版 App 扫码状态：0=过期, 1=待扫, 2=待确认, 4=登录成功 */
    fun pollKugouQrStatus(qrKey: String, onStatus: (status: Int, cookie: String?, nickname: String?) -> Unit) {
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val ts = System.currentTimeMillis().toString()
                val params = mapOf(
                    "plat" to "4",
                    "appid" to "3116",
                    "srcappid" to "2919",
                    "qrcode" to qrKey,
                    "clientver" to "1000",
                    "mid" to kugouDeviceMid(),
                    "uuid" to kugouDeviceMid(),
                    "dfid" to "-",
                    "clienttime" to ts
                )
                val url = signedKugouUrl("https://login-user.kugou.com/v2/get_userinfo_qrcode", params)
                val conn = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 8000; readTimeout = 8000
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36")
                }
                val root = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                val data = root.optJSONObject("data")
                val st = data?.optInt("status", 1) ?: 1
                if (st == 4 && data != null) {
                    val tok = data.optString("token", "")
                    val uid = data.optString("userid", "").ifBlank { data.optLong("userid", 0L).takeIf { it > 0 }?.toString() ?: "" }
                    val nick = data.optString("nickname", "酷狗VIP")
                    val ck = if (tok.isNotBlank() && uid.isNotBlank()) "t=$tok; token=$tok; KugooID=$uid; userid=$uid; kg_lite=1" else null
                    mainHandler.post { onStatus(4, ck, nick) }
                } else {
                    mainHandler.post { onStatus(st, null, null) }
                }
            } catch (_: Exception) {
                mainHandler.post { onStatus(1, null, null) }
            }
        }
    }

    fun saveKugouLogin(cookie: String) {
        _kugouCookie.value = cookie
        authPrefs.edit().putString("kg_cookie", cookie).apply()
        _libraryStatusMessage.value = "✅ 已同步酷狗音乐账号，正在获取歌单..."
        fetchMyKugouPlaylists()
    }

    fun logoutKugou() {
        _kugouCookie.value = ""
        _kugouPlaylists.value = emptyList()
        authPrefs.edit().remove("kg_cookie").remove("kg_last_tracks").apply()
        _playlist.value = _playlist.value.filter { it.category != MusicCategoryFilter.KUGOU }
        _libraryStatusMessage.value = "已退出酷狗账号"
    }

    fun fetchMyKugouPlaylists() {
        val tok = extractKugouCookieParam("t").ifBlank { extractKugouCookieParam("token") }
        val uid = extractKugouCookieParam("KugooID").ifBlank { extractKugouCookieParam("userid") }
        if (tok.isBlank() || uid.isBlank()) return
        kotlin.concurrent.thread(isDaemon = true) {
            val dfid = kugouDeviceDfid()
            val mid = kugouDeviceMid()
            val tsSec = "${System.currentTimeMillis() / 1000L}"
            val bodyStr = "{\"userid\":\"$uid\",\"token\":\"$tok\",\"type\":2,\"total_ver\":0}"
            val ckHeader = "token=$tok; userid=$uid; KUGOU_API_MID=$mid; dfid=$dfid"
            val attempts = listOf(
                Triple("https://gateway.kugou.com/v7/get_all_list", "3116" to "11440", "cloudlist.service.kugou.com"),
                Triple("https://cloudlist.service.kugou.com/v7/get_all_list", "3116" to "11440", ""),
                Triple("https://gateway.kugou.com/v7/get_all_list", "1005" to "12569", "cloudlist.service.kugou.com"),
                Triple("https://cloudlist.service.kugou.com/v7/get_all_list", "1005" to "12569", ""),
                Triple("https://cloudlist.service.kugou.com/v7/get_all_list", "1014" to "8131", "")
            )
            for ((baseUrl, verPair, router) in attempts) {
                try {
                    val isLite = (verPair.first == "3116")
                    val url = signedKugouAndroidUrl(
                        baseUrl,
                        mapOf(
                            "appid" to verPair.first, "clienttime" to tsSec, "clientver" to verPair.second,
                            "dfid" to dfid, "mid" to mid, "token" to tok, "userid" to uid, "uuid" to "-"
                        ),
                        bodyStr,
                        isLite = isLite
                    )
                    val conn = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                        requestMethod = "POST"; doOutput = true
                        connectTimeout = 8000; readTimeout = 8000
                        setRequestProperty("Content-Type", "application/json")
                        setRequestProperty("User-Agent", "Android15-1070-11083-46-0-DiscoveryCache-wifi")
                        setRequestProperty("kg-rc", "1")
                        setRequestProperty("kg-thash", "5d816a0")
                        setRequestProperty("dfid", dfid)
                        setRequestProperty("clienttime", tsSec)
                        setRequestProperty("mid", mid)
                        setRequestProperty("Cookie", ckHeader)
                        if (router.isNotBlank()) setRequestProperty("x-router", router)
                    }
                    conn.outputStream.use { it.write(bodyStr.toByteArray(Charsets.UTF_8)) }
                    val root = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                    val errCode = root.optInt("error_code", root.optInt("errcode", 0))
                    if (errCode != 0) {
                        KOnDiagnostics.log("Kugou", "get_all_list errcode=$errCode")
                        if (baseUrl == attempts.last().first) {
                            mainHandler.post {
                                _libraryStatusMessage.value = KOnMusicError.RiskControl(errCode, "酷狗").userMessage
                            }
                        }
                    }
                    val info = root.optJSONObject("data")?.optJSONArray("info") ?: continue
                    val list = mutableListOf<Pair<String, String>>()
                    for (i in 0 until info.length()) {
                        val item = info.getJSONObject(i)
                        val name = item.optString("name", "").ifBlank { item.optString("list_name", "") }
                        val gid = item.optString("global_collection_id", "").ifBlank { item.optString("listid", "") }
                        if (name.isNotBlank() && gid.isNotBlank()) list.add(gid to name)
                    }
                    if (list.isNotEmpty()) {
                        mainHandler.post {
                            _kugouPlaylists.value = list
                            _libraryStatusMessage.value = "✅ 已同步酷狗歌单（${list.size} 个）"
                        }
                        return@thread
                    }
                } catch (_: Exception) {}
            }
        }
    }

    fun fetchKugouPlaylistById(gid: String) {
        _isSearchPaginationActive.value = false; _searchResultPage.value = 0
        _libraryStatusMessage.value = "正在加载酷狗歌单..."
        val tok = extractKugouCookieParam("t").ifBlank { extractKugouCookieParam("token") }
        val uid = extractKugouCookieParam("KugooID").ifBlank { extractKugouCookieParam("userid") }
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val dfid = kugouDeviceDfid()
                val mid = kugouDeviceMid()
                val tsSec = "${System.currentTimeMillis() / 1000L}"
                val url = signedKugouAndroidUrl(
                    "https://gateway.kugou.com/pubsongs/v2/get_other_list_file_nofilt",
                    mapOf(
                        "appid" to "1005", "clienttime" to tsSec, "clientver" to "12569", "dfid" to dfid,
                        "global_collection_id" to gid, "mid" to mid,
                        "page" to "1", "pagesize" to "50", "token" to tok, "userid" to uid, "uuid" to "-"
                    )
                )
                val conn = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 10000; readTimeout = 10000
                    setRequestProperty("User-Agent", "Android15-1070-11083-46-0-DiscoveryCache-wifi")
                    setRequestProperty("x-router", "pubsongs.kugou.com")
                    setRequestProperty("Cookie", "token=$tok; userid=$uid; KUGOU_API_MID=$mid; dfid=$dfid")
                }
                val root = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                val info = root.optJSONObject("data")?.optJSONArray("info")
                val songs = mutableListOf<KOnSongItem>()
                if (info != null) {
                    for (i in 0 until info.length()) {
                        val item = info.getJSONObject(i)
                        val hash = item.optString("hash", "")
                        if (hash.isBlank()) continue
                        val nm = item.optString("name", "酷狗音乐").trim()
                        val singer = item.optString("singername", "酷狗").trim()
                        val sec = (item.optInt("timelen", 240000) / 1000).let { if (it > 0) it else 240 }
                        val aid = item.optString("album_id", "")
                        songs.add(
                            KOnSongItem(
                                trackNumber = songs.size + 1, title = nm, titleRomaji = nm,
                                artist = singer, album = "酷狗我的歌单",
                                category = MusicCategoryFilter.KUGOU, vocalistChar = "酷狗",
                                durationFormatted = String.format("%02d:%02d", sec / 60, sec % 60),
                                approxDurationSeconds = sec, kugouHash = hash, kugouAlbumId = aid
                            )
                        )
                    }
                }
                mainHandler.post {
                    if (songs.isNotEmpty()) {
                        _playlist.value = _playlist.value.filter { it.category != MusicCategoryFilter.KUGOU } + songs
                        saveCachedTracks(MusicCategoryFilter.KUGOU)
                        _libraryStatusMessage.value = "✅ 已加载 ${songs.size} 首酷狗歌单曲目"
                    } else {
                        _libraryStatusMessage.value = "⚠️ 酷狗歌单暂无曲目或登录已过期"
                    }
                }
            } catch (_: Exception) {
                mainHandler.post { _libraryStatusMessage.value = "⚠️ 酷狗歌单加载失败" }
            }
        }
    }

    fun searchKugouSongs(rawInput: String) {
        _isSearchPaginationActive.value = true; _searchResultPage.value = 0
        val kw = rawInput.trim()
        if (kw.isEmpty()) return
        _libraryStatusMessage.value = "正在搜索酷狗音乐：$kw..."
        kotlin.concurrent.thread(isDaemon = true) {
            try {
                val enc = java.net.URLEncoder.encode(kw, "UTF-8")
                val urls = listOf(
                    "http://mobilesearch.kugou.com/api/v3/search/song?format=json&keyword=$enc&page=1&pagesize=50&showtype=1",
                    "http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=$enc&page=1&pagesize=50&showtype=1",
                    "http://songsearch.kugou.com/song_search_v2?keyword=$enc&page=1&pagesize=50&platform=WebFilter"
                )
                var info: org.json.JSONArray? = null
                for (u in urls) {
                    try {
                        val conn = (java.net.URL(u).openConnection() as java.net.HttpURLConnection).apply {
                            connectTimeout = 8000; readTimeout = 8000
                            setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36")
                        }
                        val d = org.json.JSONObject(conn.inputStream.bufferedReader().readText()).optJSONObject("data")
                        val arr = d?.optJSONArray("info") ?: d?.optJSONArray("lists")
                        if (arr != null && arr.length() > 0) { info = arr; break }
                    } catch (_: Exception) {}
                }
                val added = mutableListOf<KOnSongItem>()
                if (info != null) {
                    for (i in 0 until minOf(info.length(), 60)) {
                        val obj = info.getJSONObject(i)
                        val hash = obj.optString("hash", "").ifBlank { obj.optString("FileHash", "").ifBlank { obj.optString("320hash", "") } }
                        if (hash.isBlank()) continue
                        val title = obj.optString("songname", "").ifBlank { obj.optString("SongName", "Unknown") }.replace("<em>", "").replace("</em>", "")
                        val singer = obj.optString("singername", "").ifBlank { obj.optString("SingerName", "酷狗音乐") }.replace("<em>", "").replace("</em>", "")
                        val album = obj.optString("album_name", "酷狗搜索").ifBlank { "酷狗搜索" }
                        val albumId = obj.optString("album_id", "")
                        val dur = maxOf(10, obj.optInt("duration", 210))
                        added.add(
                            KOnSongItem(
                                trackNumber = added.size + 1,
                                title = title,
                                titleRomaji = title,
                                artist = singer,
                                album = album,
                                category = MusicCategoryFilter.KUGOU,
                                vocalistChar = "酷狗",
                                durationFormatted = String.format("%02d:%02d", dur / 60, dur % 60),
                                approxDurationSeconds = dur,
                                kugouHash = hash,
                                kugouAlbumId = albumId
                            )
                        )
                    }
                }
                mainHandler.post {
                    val kept = _playlist.value.filter { it.category != MusicCategoryFilter.KUGOU }
                    _playlist.value = kept + added
                    if (added.isNotEmpty()) saveCachedTracks(MusicCategoryFilter.KUGOU)
                    _libraryStatusMessage.value = if (added.isEmpty()) "⚠️ 酷狗未找到相关歌曲" else "✅ 酷狗音乐已加载 ${added.size} 首歌曲，点击即播"
                }
            } catch (e: Exception) {
                mainHandler.post { _libraryStatusMessage.value = "⚠️ 酷狗搜索失败：${e.localizedMessage ?: "请重试"}" }
            }
        }
    }

    private fun kgMd5Hex(str: String): String {
        val md = java.security.MessageDigest.getInstance("MD5").digest(str.toByteArray(Charsets.UTF_8))
        return md.joinToString("") { "%02x".format(it) }
    }

    private fun playKugouTrack(hash: String, albumId: String, song: KOnSongItem, mySeq: Long) {
        _libraryStatusMessage.value = "正在直连酷狗音频：${song.title}..."
        val tok = extractKugouCookieParam("t").ifBlank { extractKugouCookieParam("token") }
        val uid = extractKugouCookieParam("KugooID").ifBlank { extractKugouCookieParam("userid") }
        val dfid = kugouDeviceDfid()
        val mid = kugouDeviceMid()
        val lowerHash = hash.lowercase()

        kotlin.concurrent.thread(isDaemon = true) {
            var playUrl: String? = null

            // Stage 1: 实测通过的酷狗概念版 (appid=3116, x-router=trackercdn.kugou.com, dfid="-") + 标准版 (1005) 级联拉取
            var isFreePartFallback = false
            val safeDfid = "-"
            val hasVipAuth = tok.isNotBlank() && uid.isNotBlank()
            class KgProfile(val appid: String, val ver: String, val pid: String, val isLite: Boolean, val freePart: String, val useAuth: Boolean)
            val profiles = mutableListOf<KgProfile>()
            if (hasVipAuth) {
                profiles.add(KgProfile("3116", "11430", "411", true, "0", true))
                profiles.add(KgProfile("3116", "11440", "411", true, "0", true))
                profiles.add(KgProfile("1005", "12569", "2", false, "0", true))
                profiles.add(KgProfile("3116", "11430", "411", true, "1", true))
            }
            profiles.add(KgProfile("3116", "11430", "411", true, "1", false))

            for (prof in profiles) {
                if (!playUrl.isNullOrBlank()) break
                try {
                    val tsSec = "${System.currentTimeMillis() / 1000L}"
                    val uidVal = if (prof.useAuth) uid else "0"
                    val keySalt = if (prof.isLite) "185672dd44712f60bb1736df5a377e82" else "57ae12eb6890223e355ccfcb74edf70d"
                    val v5Key = kgMd5Hex("${lowerHash}${keySalt}${prof.appid}${mid}${uidVal}")
                    val pageId = if (prof.isLite) "967177915" else "151369488"
                    val ppageId = if (prof.isLite) "356753938,823673182,967485191" else "463467626,350369493,788954147"
                    val pMap = mutableMapOf(
                        "IsFreePart" to prof.freePart,
                        "album_audio_id" to "0",
                        "album_id" to (if (albumId.isBlank()) "0" else albumId),
                        "appid" to prof.appid,
                        "area_code" to "1",
                        "behavior" to "play",
                        "cdnBackup" to "1",
                        "clienttime" to tsSec,
                        "clientver" to prof.ver,
                        "cmd" to "26",
                        "dfid" to safeDfid,
                        "hash" to lowerHash,
                        "key" to v5Key,
                        "mid" to mid,
                        "module" to "",
                        "page_id" to pageId,
                        "pid" to prof.pid,
                        "pidversion" to "3001",
                        "ppage_id" to ppageId,
                        "quality" to "128",
                        "ssa_flag" to "is_fromtrack",
                        "uuid" to "-",
                        "version" to prof.ver
                    )
                    if (prof.useAuth) {
                        pMap["token"] = tok
                        pMap["userid"] = uid
                    }
                    val v5Url = signedKugouAndroidUrl("https://gateway.kugou.com/v5/url", pMap, isLite = prof.isLite)
                    val conn = (java.net.URL(v5Url).openConnection() as java.net.HttpURLConnection).apply {
                        connectTimeout = 9000; readTimeout = 9000
                        setRequestProperty("User-Agent", "Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi")
                        setRequestProperty("x-router", "trackercdn.kugou.com")
                        setRequestProperty("kg-rc", "1")
                        setRequestProperty("kg-thash", "5d816a0")
                        setRequestProperty("kg-rec", "1")
                        setRequestProperty("kg-rf", "B9EDA08A64250DEFFBCADDEE00F8F25F")
                        setRequestProperty("dfid", safeDfid)
                        setRequestProperty("mid", mid)
                        setRequestProperty("clienttime", tsSec)
                        if (prof.useAuth) {
                            setRequestProperty("Cookie", "token=$tok; userid=$uid; KUGOU_API_MID=$mid; dfid=$safeDfid")
                        }
                    }
                    val obj = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                    val arr = obj.optJSONArray("url")
                    if (arr != null) {
                        for (i in 0 until arr.length()) {
                            val u = arr.optString(i, "")
                            if (u.isNotBlank()) { playUrl = u; break }
                        }
                    } else {
                        val single = obj.optString("url", "")
                        if (single.isNotBlank()) playUrl = single
                    }
                    if (playUrl.isNullOrBlank()) {
                        val bak = obj.optJSONArray("backupUrl")
                        if (bak != null) {
                            for (i in 0 until bak.length()) {
                                val u = bak.optString(i, "")
                                if (u.isNotBlank()) { playUrl = u; break }
                            }
                        }
                    }
                    if (!playUrl.isNullOrBlank() && prof.freePart == "1") {
                        isFreePartFallback = true
                    }
                } catch (_: Exception) {}
            }

            // Stage 2: trackercdn v2 VIP (依次尝试概念版 3116 / 标准版 1005 / 网页版 1014)
            if (playUrl.isNullOrBlank() && tok.isNotBlank() && uid.isNotBlank()) {
                for (aid in listOf("3116", "1005", "1014")) {
                    if (!playUrl.isNullOrBlank()) break
                    try {
                        val tkKey = kgMd5Hex("${lowerHash}kgcloudv2")
                        val tkUrl = "http://trackercdn.kugou.com/i/v2/?cmd=26&pid=${if (aid == "3116") "411" else "4"}&hash=$hash&key=$tkKey&appid=$aid&vip=1&userid=$uid&token=$tok&behavior=play&mid=$mid&dfid=$dfid"
                        val conn = (java.net.URL(tkUrl).openConnection() as java.net.HttpURLConnection).apply {
                            connectTimeout = 8000; readTimeout = 8000
                            setRequestProperty("User-Agent", "Android15-1070-11440-130-0-DiscoveryCache-wifi")
                        }
                        val obj = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                        val arr = obj.optJSONArray("url")
                        if (arr != null) {
                            for (i in 0 until arr.length()) {
                                val u = arr.optString(i, "")
                                if (u.isNotBlank()) { playUrl = u; break }
                            }
                        } else {
                            val single = obj.optString("url", "")
                            if (single.isNotBlank()) playUrl = single
                        }
                    } catch (_: Exception) {}
                }
            }

            // Stage 3: wwwapi play/getdata with real dfid + mid (若为试听段也先正常播并提示概念版扫码)
            if (playUrl.isNullOrBlank()) {
                try {
                    val vipParams = if (tok.isNotBlank() && uid.isNotBlank()) "&token=$tok&userid=$uid" else ""
                    val conn2 = (java.net.URL("https://wwwapi.kugou.com/yy/index.php?r=play/getdata&hash=$hash&dfid=$dfid&mid=$mid&platid=4&album_id=$albumId$vipParams").openConnection() as java.net.HttpURLConnection).apply {
                        connectTimeout = 10000; readTimeout = 10000
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14)")
                        val ck = if (_kugouCookie.value.isNotBlank()) "${_kugouCookie.value}; token=$tok; userid=$uid; dfid=$dfid; kg_mid=$mid" else "kg_mid=$mid; dfid=$dfid"
                        setRequestProperty("Cookie", ck)
                    }
                    val dataObj = org.json.JSONObject(conn2.inputStream.bufferedReader().readText()).optJSONObject("data")
                    val u2 = dataObj?.optString("play_url", "") ?: ""
                    val isFreePart = dataObj?.optInt("is_free_part", 0) == 1
                    if (u2.isNotBlank()) {
                        playUrl = u2
                        if (isFreePart) isFreePartFallback = true
                    }
                } catch (_: Exception) {}
            }

            // Stage 4: anonymous m.kugou.com fallback
            if (playUrl.isNullOrBlank()) {
                try {
                    val conn = (java.net.URL("http://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=$hash").openConnection() as java.net.HttpURLConnection).apply {
                        connectTimeout = 10000; readTimeout = 10000
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) Mobile Safari/537.36")
                        if (_kugouCookie.value.isNotBlank()) setRequestProperty("Cookie", _kugouCookie.value)
                    }
                    val obj = org.json.JSONObject(conn.inputStream.bufferedReader().readText())
                    val u = obj.optString("url", "")
                    if (u.isNotBlank()) playUrl = u
                    else {
                        val bArr = obj.optJSONArray("backup_url")
                        if (bArr != null) {
                            for (i in 0 until bArr.length()) {
                                val b = bArr.optString(i, "")
                                if (b.isNotBlank()) { playUrl = b; break }
                            }
                        }
                    }
                } catch (_: Exception) {}
            }

            mainHandler.post {
                if (mySeq != playSeq) return@post
                val safeUrl = playUrl
                if (!safeUrl.isNullOrBlank()) {
                    playRemoteStreamUrl(safeUrl, song, mySeq)
                    if (isFreePartFallback) {
                        _libraryStatusMessage.value = "🎵 当前为试听片段，建议点击酷狗登录切换「概念版扫码」获取完整 VIP 权益"
                    }
                } else {
                    attemptCrossSourceFallback(song, failedSource = "kugou", mySeq = mySeq, fallbackError = "⚠️ 酷狗该曲目暂无可用音源（酷狗概念版 VIP 请点击登录 → 使用「概念版扫码登录」）")
                }
            }
        }
    }

    /** 网易云原生二维码生成（零 VPS，直连 music.163.com，POST + os=pc 标准协议） */
    fun createNeteaseQrCode(onResult: (key: String?, qrUrl: String?, error: String?) -> Unit) {
        Thread {
            try {
                val ts = System.currentTimeMillis()
                val conn = (URL("https://music.163.com/api/login/qrcode/unikey?_t=$ts").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    doOutput = true
                    connectTimeout = 8000; readTimeout = 8000
                    useCaches = false
                    setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                    setRequestProperty("Referer", "https://music.163.com/")
                    setRequestProperty("Cookie", "os=pc; appver=2.9.7")
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
                }
                conn.outputStream.use { it.write("type=1".toByteArray(Charsets.UTF_8)) }
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                conn.disconnect()
                val key = JSONObject(body).optString("unikey", "")
                if (key.isNotBlank()) {
                    mainHandler.post { onResult(key, "https://music.163.com/login?codekey=$key", null) }
                } else {
                    mainHandler.post { onResult(null, null, "未获取到网易云二维码 Key") }
                }
            } catch (e: Exception) {
                mainHandler.post { onResult(null, null, e.message ?: "网络异常") }
            }
        }.start()
    }

    /** 网易云原生二维码轮询（POST + 防缓存，完整提取 Set-Cookie 中 MUSIC_U） */
    fun pollNeteaseQrStatus(qrKey: String, onResult: (code: Int, cookie: String?) -> Unit) {
        Thread {
            try {
                val ts = System.currentTimeMillis()
                val conn = (URL("https://music.163.com/api/login/qrcode/client/login?_t=$ts").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    doOutput = true
                    connectTimeout = 7000; readTimeout = 7000
                    useCaches = false
                    setRequestProperty("Content-Type", "application/x-www-form-urlencoded")
                    setRequestProperty("Referer", "https://music.163.com/")
                    setRequestProperty("Cookie", "os=pc; appver=2.9.7")
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36")
                }
                conn.outputStream.use { it.write("key=${URLEncoder.encode(qrKey, "UTF-8")}&type=1".toByteArray(Charsets.UTF_8)) }
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                val setCookies = conn.headerFields.entries
                    .filter { it.key.equals("Set-Cookie", ignoreCase = true) }
                    .flatMap { it.value }
                conn.disconnect()
                val obj = JSONObject(body)
                val code = obj.optInt("code", 0)
                if (code == 803) {
                    val ckMap = LinkedHashMap<String, String>()
                    setCookies.forEach { sc ->
                        val pair = sc.substringBefore(";").trim()
                        val eq = pair.indexOf('=')
                        if (eq > 0) ckMap[pair.substring(0, eq).trim()] = pair.substring(eq + 1).trim()
                    }
                    val bodyCk = obj.optString("cookie", "")
                    if (bodyCk.isNotBlank()) {
                        bodyCk.split(";").forEach { part ->
                            val eq = part.indexOf('=')
                            if (eq > 0) ckMap[part.substring(0, eq).trim()] = part.substring(eq + 1).trim()
                        }
                    }
                    val merged = ckMap.entries.joinToString("; ") { "${it.key}=${it.value}" }
                    mainHandler.post { onResult(803, merged) }
                } else {
                    mainHandler.post { onResult(code, null) }
                }
            } catch (_: Exception) {
                mainHandler.post { onResult(-1, null) }
            }
        }.start()
    }

    /** 跨源自动兜底降级（酷狗 <-> 网易云 <-> 本地曲库） */
    private fun attemptCrossSourceFallback(song: KOnSongItem, failedSource: String, mySeq: Long, fallbackError: String) {
        val songKey = persistenceKey(song)
        if (lastFallbackSongKey == songKey) {
            _isPlaying.value = false
            _libraryStatusMessage.value = fallbackError
            return
        }
        lastFallbackSongKey = songKey

        val cleanTitle = song.title.trim().lowercase()
        val localHit = _playlist.value.firstOrNull {
            persistenceKey(it) != songKey && (it.localFilePath != null || it.encryptedOffset >= 0) &&
                (it.title.lowercase().contains(cleanTitle) || cleanTitle.contains(it.title.lowercase()))
        }
        if (localHit != null) {
            _libraryStatusMessage.value = "🔄 音源受限，已自动切换本地曲库：${localHit.title}"
            playSong(localHit)
            return
        }

        if (failedSource == "kugou") {
            _libraryStatusMessage.value = "🔄 酷狗暂受限，正在自动寻找网易云同名音源：${song.title}..."
            Thread {
                var neId: String? = null
                var conn: HttpURLConnection? = null
                try {
                    val q = URLEncoder.encode("${song.title} ${song.artist}".trim(), "UTF-8")
                    conn = (URL("https://music.163.com/api/search/get?s=$q&type=1&limit=3").openConnection() as HttpURLConnection).apply {
                        connectTimeout = 7000
                        readTimeout = 7000
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14)")
                        setRequestProperty("Referer", "https://music.163.com/")
                    }
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val songs = JSONObject(body).optJSONObject("result")?.optJSONArray("songs")
                    if (songs != null && songs.length() > 0) {
                        neId = songs.optJSONObject(0)?.optLong("id", 0L)?.takeIf { it > 0L }?.toString()
                    }
                } catch (_: Exception) {
                } finally {
                    conn?.disconnect()
                }

                mainHandler.post {
                    if (mySeq != playSeq) return@post
                    val hit = neId
                    if (!hit.isNullOrBlank()) {
                        _libraryStatusMessage.value = "🔄 酷狗暂受限，已自动切至网易云同名音源：${song.title}"
                        playNeteaseTrackWithAuth(hit, song, mySeq)
                    } else {
                        _isPlaying.value = false
                        _libraryStatusMessage.value = fallbackError
                    }
                }
            }.start()
            return
        }

        _isPlaying.value = false
        _libraryStatusMessage.value = fallbackError
    }

    /** 一键音乐接口健康体检（酷狗概念版 / 网易云 / YouTube Music） */
    fun runMusicApiHealthCheck() {
        if (_isCheckingApiHealth.value) return
        _isCheckingApiHealth.value = true
        _apiHealthSummary.value = "🩺 正在检测各大音源接口连通性与延迟..."
        Thread {
            val targets = listOf(
                "酷狗概念版" to "https://login-user.kugou.com/v2/qrcode?appid=3116&type=1&plat=4",
                "网易云" to "https://music.163.com/api/search/get?s=k-on&type=1&limit=1",
                "YT Music" to "https://music.youtube.com/"
            )
            val parts = targets.map { (name, urlStr) ->
                val t0 = System.currentTimeMillis()
                try {
                    val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 5000
                        readTimeout = 5000
                        setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14)")
                    }
                    val code = conn.responseCode
                    val ms = System.currentTimeMillis() - t0
                    conn.disconnect()
                    if (code in 200..499) {
                        val dot = if (ms < 900) "🟢" else "🟡"
                        "$name $dot${ms}ms"
                    } else {
                        "$name 🔴HTTP$code"
                    }
                } catch (_: Exception) {
                    "$name 🔴不可达"
                }
            }
            mainHandler.post {
                _isCheckingApiHealth.value = false
                _apiHealthSummary.value = "🩺 " + parts.joinToString(" · ")
            }
        }.start()
    }

    fun duckForVoice(duck: Boolean) {
        isDucked = duck
        val targetVol = if (duck) 0.16f else baseVolume
        try {
            mediaPlayer?.setVolume(targetVol, targetVol)
        } catch (_: Exception) {}
    }

    companion object {
        fun canonicalSongs(): List<KOnSongItem> = listOf(
            KOnSongItem(1, "Cagayake! GIRLS", "Cagayake! GIRLS", "放课后茶会 / 平泽唯", "K-ON! 1st Season OP", MusicCategoryFilter.ALL, "平泽唯", "04:10", 250),
            KOnSongItem(2, "Don't say \"lazy\"", "Don't say lazy", "放课后茶会 / 秋山澪", "K-ON! 1st Season ED", MusicCategoryFilter.ALL, "秋山澪", "04:24", 264),
            KOnSongItem(3, "GO! GO! MANIAC", "GO! GO! MANIAC", "放课后茶会 / 平泽唯", "K-ON!! 2nd Season OP1", MusicCategoryFilter.ALL, "平泽唯", "04:11", 251),
            KOnSongItem(4, "Listen!!", "Listen!!", "放课后茶会 / 秋山澪", "K-ON!! 2nd Season ED1", MusicCategoryFilter.ALL, "秋山澪", "03:47", 227),
            KOnSongItem(5, "Utauyo!!MIRACLE", "Utauyo!! MIRACLE", "放课后茶会 / 平泽唯", "K-ON!! 2nd Season OP2", MusicCategoryFilter.ALL, "平泽唯", "04:02", 242),
            KOnSongItem(6, "NO,Thank You!", "NO, Thank You!", "放课后茶会 / 秋山澪", "K-ON!! 2nd Season ED2", MusicCategoryFilter.ALL, "秋山澪", "04:17", 257),
            KOnSongItem(7, "Singing!", "Singing!", "放课后茶会 / 秋山澪", "K-ON! 剧场版 ED", MusicCategoryFilter.ALL, "秋山澪", "03:54", 234),
            KOnSongItem(8, "Unmei♪wa♪Endless!", "Unmei wa Endless!", "放课后茶会 / 平泽唯", "K-ON! 剧场版 OP", MusicCategoryFilter.ALL, "平泽唯", "03:52", 232),
            KOnSongItem(9, "ふわふわ時間 (Fuwa Fuwa Time)", "Fuwa Fuwa Time", "放课后茶会 / 秋山澪·平泽唯", "放课后茶会 经典舞台曲", MusicCategoryFilter.ALL, "放课后茶会", "03:59", 239),
            KOnSongItem(10, "わたしの恋はホッチキス", "Watashi no Koi wa Hotchkiss", "放课后茶会 / 平泽唯·秋山澪", "放课后茶会 I", MusicCategoryFilter.ALL, "平泽唯·秋山澪", "04:24", 264),
            KOnSongItem(11, "ふでペン 〜ボールペン〜", "Fude Pen Ballpoint Pen", "放课后茶会 / 秋山澪·平泽唯", "放课后茶会 I", MusicCategoryFilter.ALL, "秋山澪", "03:58", 238),
            KOnSongItem(12, "ぴゅあぴゅあはーと (Pure Pure Heart)", "Pure Pure Heart", "放课后茶会 / 秋山澪", "放课后茶会 II", MusicCategoryFilter.ALL, "秋山澪", "04:35", 275),
            KOnSongItem(13, "ごはんはおかず (米饭是小菜)", "Gohan wa Okazu", "放课后茶会 / 平泽唯", "放课后茶会 II", MusicCategoryFilter.ALL, "平泽唯", "03:12", 192),
            KOnSongItem(14, "U&I", "U and I", "放课后茶会 / 平泽唯", "放课后茶会 II (献给忧)", MusicCategoryFilter.ALL, "平泽唯", "04:36", 276),
            KOnSongItem(15, "天使にふれたよ! (相遇天使)", "Tenshi ni Fureta yo!", "放课后茶会 (毕业赠歌)", "放课后茶会 II 最终话", MusicCategoryFilter.ALL, "放课后茶会四人", "04:42", 282),
            KOnSongItem(16, "カレーのちライス", "Curry Nochi Rice", "放课后茶会 / 平泽唯", "放课后茶会 I", MusicCategoryFilter.ALL, "平泽唯", "03:16", 196),
            KOnSongItem(17, "いちばんいっぱい", "Ichiban Ippai", "平泽唯", "K-ON! 剧场版 主题曲", MusicCategoryFilter.ALL, "平泽唯", "03:10", 190),
            KOnSongItem(18, "ギー太に首ったけ", "Giita ni Kubittake", "平泽唯 (CV: 丰崎爱生)", "平泽唯 Character Single", MusicCategoryFilter.ALL, "平泽唯", "03:33", 213),
            KOnSongItem(19, "Sunday Siesta", "Sunday Siesta", "平泽唯 (CV: 丰崎爱生)", "平泽唯 Character Single", MusicCategoryFilter.ALL, "平泽唯", "03:38", 218),
            KOnSongItem(20, "Heart Goes Boom!!", "Heart Goes Boom!!", "秋山澪 (CV: 日笠阳子)", "秋山澪 Character Single", MusicCategoryFilter.ALL, "秋山澪", "03:56", 236),
            KOnSongItem(21, "Hello Little Girl", "Hello Little Girl", "秋山澪 (CV: 日笠阳子)", "秋山澪 Character Single", MusicCategoryFilter.ALL, "秋山澪", "04:42", 282),
            KOnSongItem(22, "Girly Storm 疾走 Style", "Girly Storm Shissou Style", "田井中律 (CV: 佐藤聪美)", "田井中律 Character Single", MusicCategoryFilter.ALL, "田井中律", "03:52", 232),
            KOnSongItem(23, "目指せハッピー100%↑↑↑", "Mezase Happy 100%", "田井中律 (CV: 佐藤聪美)", "田井中律 Character Single", MusicCategoryFilter.ALL, "田井中律", "03:17", 197),
            KOnSongItem(24, "Dear My Keys 〜鍵盤の魔法〜", "Dear My Keys", "琴吹紬 (CV: 寿美菜子)", "琴吹紬 Character Single", MusicCategoryFilter.ALL, "琴吹紬", "04:39", 279),
            KOnSongItem(25, "Humming Bird", "Humming Bird", "琴吹紬 (CV: 寿美菜子)", "琴吹紬 Character Single", MusicCategoryFilter.ALL, "琴吹紬", "03:48", 228),
            KOnSongItem(26, "じゃじゃ馬Way To Go", "Jajauma Way To Go", "中野梓 (CV: 竹达彩奈)", "中野梓 Character Single", MusicCategoryFilter.ALL, "中野梓", "04:29", 269),
            KOnSongItem(27, "私は私の道を行く", "Watashi wa Watashi no Michi wo Yuku", "中野梓 (CV: 竹达彩奈)", "中野梓 Character Single", MusicCategoryFilter.ALL, "中野梓", "03:18", 198)
        )
    }
}


private class YtLocalRangeProxy(
    private val videoId: String,
    private val remoteUrl: String,
    private val headers: Map<String, String>,
    private val cacheDest: File,
    private val knownLength: Long = -1L,
    private val contentType: String = "audio/mp4"
) {
    private val chunkSize = 524_288
    private var serverSocket: java.net.ServerSocket? = null
    @Volatile private var stopped = false
    @Volatile private var fatalUpstreamError = false
    @Volatile private var totalLength: Long = knownLength
    private val chunks = java.util.concurrent.ConcurrentHashMap<Int, ByteArray>()
    private val inflight = java.util.concurrent.ConcurrentHashMap.newKeySet<Int>()

    fun start(): String? {
        return try {
            val ss = java.net.ServerSocket(0, 8, java.net.InetAddress.getByName("127.0.0.1"))
            serverSocket = ss
            val port = ss.localPort
            kotlin.concurrent.thread(isDaemon = true) { fetchChunk(0); if (totalLength <= 0 || totalLength > chunkSize) fetchChunk(1) }
            kotlin.concurrent.thread(isDaemon = true) {
                while (!stopped) {
                    try {
                        val client = ss.accept()
                        kotlin.concurrent.thread(isDaemon = true) { handleClient(client) }
                    } catch (_: Exception) { break }
                }
            }
            val ext = if (contentType.contains("webm", ignoreCase = true)) "webm" else "m4a"
            "http://127.0.0.1:$port/yt_${videoId}.$ext"
        } catch (_: Exception) { null }
    }

    fun stop() {
        stopped = true
        try { serverSocket?.close() } catch (_: Exception) {}
        serverSocket = null
    }

    private fun handleClient(socket: java.net.Socket) {
        try {
            socket.soTimeout = 15000
            val reader = java.io.BufferedReader(java.io.InputStreamReader(socket.getInputStream()))
            val reqLine = reader.readLine() ?: return
            val isHead = reqLine.startsWith("HEAD ", ignoreCase = true)
            var rangeHeader: String? = null
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
                if (line.startsWith("Range:", ignoreCase = true)) {
                    rangeHeader = line.substringAfter(":").trim()
                }
            }
            // Wait up to 6s for chunk 0 so totalLength is known (abort immediately on 403/410)
            val deadline = System.currentTimeMillis() + 6000L
            while (totalLength <= 0 && !stopped && !fatalUpstreamError && System.currentTimeMillis() < deadline) {
                Thread.sleep(25)
            }
            val total = totalLength
            if (total <= 0 || fatalUpstreamError) {
                runCatching {
                    socket.getOutputStream().write("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII))
                    socket.getOutputStream().flush()
                }
                return
            }

            var start = 0L
            var end = total - 1L
            var isPartial = false
            if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
                isPartial = true
                val spec = rangeHeader.removePrefix("bytes=").split("-")
                start = spec.getOrNull(0)?.toLongOrNull() ?: 0L
                end = spec.getOrNull(1)?.takeIf { it.isNotBlank() }?.toLongOrNull() ?: (total - 1L)
                if (end >= total) end = total - 1L
            }
            val contentLen = (end - start + 1L).coerceAtLeast(0L)
            val out = socket.getOutputStream()
            val headerStr = if (isPartial) {
                "HTTP/1.1 206 Partial Content\r\nContent-Type: $contentType\r\nAccept-Ranges: bytes\r\nContent-Range: bytes $start-$end/$total\r\nContent-Length: $contentLen\r\nConnection: close\r\n\r\n"
            } else {
                "HTTP/1.1 200 OK\r\nContent-Type: $contentType\r\nAccept-Ranges: bytes\r\nContent-Length: $contentLen\r\nConnection: close\r\n\r\n"
            }
            out.write(headerStr.toByteArray(Charsets.US_ASCII))
            if (isHead) {
                out.flush()
                return
            }

            var pos = start
            while (pos <= end && !stopped && !fatalUpstreamError) {
                val idx = (pos / chunkSize).toInt()
                val chunk = getOrWaitChunk(idx) ?: break
                val chunkStart = idx.toLong() * chunkSize
                val offsetInChunk = (pos - chunkStart).toInt()
                if (offsetInChunk >= chunk.size) break
                val toWrite = minOf((chunk.size - offsetInChunk).toLong(), end - pos + 1L).toInt()
                out.write(chunk, offsetInChunk, toWrite)
                pos += toWrite
            }
            out.flush()
        } catch (_: Exception) {
        } finally {
            try { socket.close() } catch (_: Exception) {}
        }
    }

    private fun getOrWaitChunk(idx: Int): ByteArray? {
        chunks[idx]?.let { return it }
        if (fatalUpstreamError) return null
        fetchChunk(idx)
        val deadline = System.currentTimeMillis() + 8000L
        while (!stopped && !fatalUpstreamError && System.currentTimeMillis() < deadline) {
            chunks[idx]?.let { return it }
            Thread.sleep(25)
        }
        return null
    }

    private fun fetchChunk(idx: Int) {
        if (stopped || fatalUpstreamError || chunks.containsKey(idx) || !inflight.add(idx)) return
        val start = idx.toLong() * chunkSize
        if (totalLength > 0 && start >= totalLength) { inflight.remove(idx); return }
        kotlin.concurrent.thread(isDaemon = true) {
            var conn: java.net.HttpURLConnection? = null
            try {
                val end = if (totalLength > 0) minOf(totalLength - 1L, start + chunkSize - 1L) else (start + chunkSize - 1L)
                conn = (java.net.URL(remoteUrl).openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 6000; readTimeout = 8000
                    headers.forEach { (k, v) -> setRequestProperty(k, v) }
                    setRequestProperty("Range", "bytes=$start-$end")
                }
                val code = conn.responseCode
                if (code == 401 || code == 403 || code == 404 || code == 410) {
                    fatalUpstreamError = true
                    return@thread
                }
                if (code !in 200..299) return@thread
                val cr = conn.getHeaderField("Content-Range")
                if (!cr.isNullOrBlank() && cr.contains("/")) {
                    val parsed = cr.substringAfterLast("/").trim().toLongOrNull() ?: -1L
                    if (parsed > 0) totalLength = parsed
                } else if (code == 200 && idx == 0 && totalLength <= 0 && conn.contentLengthLong > 0) {
                    totalLength = conn.contentLengthLong
                }
                val data = conn.inputStream.use { it.readBytes() }
                if (data.isNotEmpty()) {
                    if (code == 200 && idx == 0 && data.size > chunkSize) {
                        // Upstream ignored Range and returned full body: split cleanly into chunkSize slices
                        totalLength = data.size.toLong()
                        var off = 0
                        var cIdx = 0
                        while (off < data.size) {
                            val sliceEnd = minOf(off + chunkSize, data.size)
                            chunks[cIdx] = data.copyOfRange(off, sliceEnd)
                            off = sliceEnd
                            cIdx += 1
                        }
                        saveIfComplete()
                    } else {
                        chunks[idx] = data
                        if (totalLength <= 0 && code == 200 && idx == 0) {
                            totalLength = data.size.toLong()
                        }
                        if (totalLength > 0) {
                            val nextIdx = idx + 1
                            if (nextIdx.toLong() * chunkSize < totalLength && inflight.size < 2) {
                                fetchChunk(nextIdx)
                            }
                            saveIfComplete()
                        }
                    }
                }
            } catch (_: Exception) {
            } finally {
                conn?.disconnect()
                inflight.remove(idx)
            }
        }
    }

    private fun saveIfComplete() {
        val total = totalLength
        if (total <= 0 || total > 18_000_000L || cacheDest.exists()) return
        val totalChunks = ((total + chunkSize - 1L) / chunkSize).toInt()
        if (chunks.size < totalChunks) return
        try {
            val tmp = File(cacheDest.parentFile, "${cacheDest.name}.tmp")
            FileOutputStream(tmp).use { out ->
                for (i in 0 until totalChunks) {
                    val c = chunks[i] ?: return
                    out.write(c)
                }
            }
            if (tmp.renameTo(cacheDest)) {
                cacheDest.parentFile?.let { pruneOldCacheFiles(it, maxFiles = 25) }
            }
        } catch (_: Exception) {}
    }

    companion object {
        fun pruneOldCacheFiles(cacheDir: File, maxFiles: Int = 25) {
            runCatching {
                val ytFiles = cacheDir.listFiles { f ->
                    f.isFile && f.name.startsWith("yt_") && (f.name.endsWith(".m4a") || f.name.endsWith(".webm"))
                }?.sortedBy { it.lastModified() } ?: return
                if (ytFiles.size > maxFiles) {
                    val toDelete = ytFiles.size - maxFiles
                    for (i in 0 until toDelete) {
                        runCatching { ytFiles[i].delete() }
                    }
                }
            }
        }
        fun downloadInRangeChunks(url: String, headers: Map<String, String>, dest: File): File? {
            if (dest.exists() && dest.length() > 32_768L) return dest
            return try {
                val chunkSize = 524_288L
                val c0 = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                    connectTimeout = 6000; readTimeout = 8000
                    headers.forEach { (k, v) -> setRequestProperty(k, v) }
                    setRequestProperty("Range", "bytes=0-${chunkSize - 1}")
                }
                val code0: Int
                val cr: String
                val clen: Long
                val d0: ByteArray
                try {
                    code0 = c0.responseCode
                    cr = c0.getHeaderField("Content-Range") ?: ""
                    clen = c0.contentLengthLong
                    d0 = c0.inputStream.use { it.readBytes() }
                } finally {
                    c0.disconnect()
                }
                if (code0 == 200 && cr.isEmpty() && d0.size > 32_768) {
                    val tmp = File(dest.parentFile, "${dest.name}.tmp")
                    tmp.writeBytes(d0)
                    if (dest.exists()) dest.delete()
                    tmp.renameTo(dest)
                    return dest
                }
                val total = cr.substringAfterLast("/", "").trim().toLongOrNull() ?: clen
                if (total <= 0 || total > 18_000_000L) return null
                val totalChunks = ((total + chunkSize - 1L) / chunkSize).toInt()
                val parts = arrayOfNulls<ByteArray>(totalChunks)
                parts[0] = d0
                val pool = java.util.concurrent.Executors.newFixedThreadPool(4)
                try {
                    val latch = java.util.concurrent.CountDownLatch((totalChunks - 1).coerceAtLeast(0))
                    for (i in 1 until totalChunks) {
                        pool.execute {
                            var conn: java.net.HttpURLConnection? = null
                            try {
                                val s = i * chunkSize
                                val e = minOf(total - 1L, s + chunkSize - 1L)
                                conn = (java.net.URL(url).openConnection() as java.net.HttpURLConnection).apply {
                                    connectTimeout = 6000; readTimeout = 8000
                                    headers.forEach { (k, v) -> setRequestProperty(k, v) }
                                    setRequestProperty("Range", "bytes=$s-$e")
                                }
                                parts[i] = conn.inputStream.use { it.readBytes() }
                            } catch (_: Exception) {
                            } finally {
                                conn?.disconnect()
                                latch.countDown()
                            }
                        }
                    }
                    latch.await(20, java.util.concurrent.TimeUnit.SECONDS)
                } finally {
                    pool.shutdownNow()
                }
                if (parts.any { it == null || it.isEmpty() }) return null
                val tmp = File(dest.parentFile, "${dest.name}.tmp")
                FileOutputStream(tmp).use { out -> parts.forEach { part -> if (part != null) out.write(part) } }
                if (dest.exists()) dest.delete()
                tmp.renameTo(dest)
                dest
            } catch (_: Exception) { null }
        }
    }
}
