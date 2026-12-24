package com.tomy.httnavicompanion.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.SoundPool
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.asin
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.tanh

enum class GameRoomSfx(val key: String) {
    UI_CLICK("ui_click"),
    COIN("coin"),
    DDZ_PLAY("ddz_play"),
    DDZ_PASS("ddz_pass"),
    DDZ_BID("ddz_bid"),
    DDZ_STRAIGHT("ddz_straight"),
    DDZ_AIRPLANE("ddz_airplane"),
    DDZ_BOMB("ddz_bomb"),
    DDZ_ROCKET("ddz_rocket"),
    DDZ_WIN("ddz_win"),
    DDZ_LOSE("ddz_lose"),
    MJ_DRAW("mj_draw"),
    MJ_DISCARD("mj_discard"),
    MJ_PONG("mj_pong"),
    MJ_KONG("mj_kong"),
    MJ_HU("mj_hu"),
    MJ_ZIMO("mj_zimo"),
    MJ_DRAW_GAME("mj_draw_game"),
    RMK_TILE("rmk_tile")
}

/**
 * Unified Ho-kago Game Room Audio Engine (Android):
 * 1. Shuffled/looping K-ON! OST BGM loaded from assets/game_bgm/kon_bgm_*.m4a,
 *    with clean AudioFocus management and lifecycle pause/resume (never clashes with main music player).
 * 2. Crisp zero-latency SoundPool SFX synthesized once into cacheDir WAVs (zero pops/clicks).
 * 3. Character voice lines are intentionally disabled in all Game Room games.
 */
class GameRoomAudioEngine(
    private val context: Context,
    private val audioMgr: AudioPlayerManager
) {
    private val TAG = "GameRoomAudioEngine"
    private val prefs = context.getSharedPreferences("htt_game_room_audio", Context.MODE_PRIVATE)
    private val mainHandler = Handler(Looper.getMainLooper())
    private val systemAudio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    private val _bgmEnabled = MutableStateFlow(prefs.getBoolean("bgm_enabled", true))
    val bgmEnabled: StateFlow<Boolean> = _bgmEnabled

    private val _bgmVolume = MutableStateFlow(prefs.getFloat("bgm_volume", 0.38f).coerceIn(0f, 1f))
    val bgmVolume: StateFlow<Float> = _bgmVolume

    private val _sfxEnabled = MutableStateFlow(prefs.getBoolean("sfx_enabled", true))
    val sfxEnabled: StateFlow<Boolean> = _sfxEnabled

    private val _sfxVolume = MutableStateFlow(prefs.getFloat("sfx_volume", 0.85f).coerceIn(0f, 1f))
    val sfxVolume: StateFlow<Float> = _sfxVolume

    private val _currentTrackTitle = MutableStateFlow("")
    val currentTrackTitle: StateFlow<String> = _currentTrackTitle

    @Volatile private var isInGameRoom = false
    @Volatile private var isHostResumed = true
    @Volatile private var pausedByFocusLoss = false

    private var bgmPlayer: MediaPlayer? = null
    private var bgmTracks: MutableList<String> = mutableListOf()
    private var bgmIndex = 0
    private var focusRequest: AudioFocusRequest? = null

    private var soundPool: SoundPool? = null
    private val sfxSoundIds = HashMap<GameRoomSfx, Int>()
    @Volatile private var sfxInitStarted = false

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        mainHandler.post {
            when (change) {
                AudioManager.AUDIOFOCUS_LOSS -> {
                    pausedByFocusLoss = false
                    runCatching { bgmPlayer?.pause() }
                }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                    if (bgmPlayer?.isPlaying == true) {
                        pausedByFocusLoss = true
                        runCatching { bgmPlayer?.pause() }
                    }
                }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                    val v = (_bgmVolume.value * 0.25f).coerceIn(0f, 1f)
                    runCatching { bgmPlayer?.setVolume(v, v) }
                }
                AudioManager.AUDIOFOCUS_GAIN -> {
                    val v = _bgmVolume.value
                    runCatching { bgmPlayer?.setVolume(v, v) }
                    if (pausedByFocusLoss && isInGameRoom && isHostResumed && _bgmEnabled.value) {
                        pausedByFocusLoss = false
                        runCatching { bgmPlayer?.start() }
                    }
                }
            }
        }
    }

    fun enterGameRoom() {
        mainHandler.post {
            if (isInGameRoom) {
                if (_bgmEnabled.value && isHostResumed) resumeOrStartBgm()
                return@post
            }
            isInGameRoom = true
            isHostResumed = true
            // Gracefully pause main music player if active so audio streams never collide
            runCatching {
                val mm = com.tomy.httnavicompanion.HTTNaviApp.instance.musicManager
                if (mm.isPlaying.value) {
                    mm.togglePlayPause()
                }
            }
            ensureSfxPoolInitialized()
            loadBgmTracksIfNeeded()
            if (_bgmEnabled.value) {
                requestFocus()
                startNextBgmTrack()
            }
        }
    }

    fun exitGameRoom() {
        mainHandler.post {
            isInGameRoom = false
            pausedByFocusLoss = false
            releaseBgmPlayer()
            abandonFocus()
            _currentTrackTitle.value = ""
        }
    }

    fun onHostPause() {
        mainHandler.post {
            isHostResumed = false
            runCatching { bgmPlayer?.pause() }
        }
    }

    fun onHostResume() {
        mainHandler.post {
            isHostResumed = true
            if (isInGameRoom && _bgmEnabled.value) {
                resumeOrStartBgm()
            }
        }
    }

    fun setBgmEnabled(enabled: Boolean) {
        _bgmEnabled.value = enabled
        prefs.edit().putBoolean("bgm_enabled", enabled).apply()
        mainHandler.post {
            if (!isInGameRoom) return@post
            if (!enabled) {
                runCatching { bgmPlayer?.pause() }
            } else if (isHostResumed) {
                resumeOrStartBgm()
            }
        }
    }

    fun setBgmVolume(vol: Float) {
        val c = vol.coerceIn(0f, 1f)
        _bgmVolume.value = c
        prefs.edit().putFloat("bgm_volume", c).apply()
        mainHandler.post {
            runCatching { bgmPlayer?.setVolume(c, c) }
        }
    }

    fun setSfxEnabled(enabled: Boolean) {
        _sfxEnabled.value = enabled
        prefs.edit().putBoolean("sfx_enabled", enabled).apply()
    }

    fun setSfxVolume(vol: Float) {
        val c = vol.coerceIn(0f, 1f)
        _sfxVolume.value = c
        prefs.edit().putFloat("sfx_volume", c).apply()
    }

    fun setBgmFromWeb(enabled: Boolean, volume: Float) {
        setBgmEnabled(enabled)
        setBgmVolume(volume)
    }

    fun nextTrack() {
        mainHandler.post {
            if (!isInGameRoom) return@post
            loadBgmTracksIfNeeded()
            startNextBgmTrack()
        }
    }

    private fun resumeOrStartBgm() {
        if (!isInGameRoom || !_bgmEnabled.value || !isHostResumed) return
        requestFocus()
        val mp = bgmPlayer
        if (mp != null) {
            val v = _bgmVolume.value
            runCatching {
                mp.setVolume(v, v)
                if (!mp.isPlaying) mp.start()
            }
        } else {
            loadBgmTracksIfNeeded()
            startNextBgmTrack()
        }
    }

    private fun loadBgmTracksIfNeeded() {
        if (bgmTracks.isNotEmpty()) return
        val listed = runCatching { context.assets.list("game_bgm") }.getOrNull()
        if (listed != null && listed.isNotEmpty()) {
            bgmTracks = listed.filter { it.endsWith(".m4a", true) || it.endsWith(".mp3", true) }
                .shuffled()
                .toMutableList()
            bgmIndex = 0
        }
    }

    private var consecutiveBgmErrors = 0

    private fun startNextBgmTrack() {
        if (!isInGameRoom || !_bgmEnabled.value || !isHostResumed) return
        if (bgmTracks.isEmpty()) loadBgmTracksIfNeeded()
        if (bgmTracks.isEmpty()) return
        if (bgmIndex >= bgmTracks.size) {
            bgmTracks.shuffle()
            bgmIndex = 0
        }
        val fileName = bgmTracks[bgmIndex++]
        releaseBgmPlayer()
        var createdMp: MediaPlayer? = null
        try {
            val mp = MediaPlayer().also { createdMp = it }.apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_GAME)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build()
                )
                context.assets.openFd("game_bgm/$fileName").use { afd ->
                    setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
                }
                val v = _bgmVolume.value
                setVolume(v, v)
                setOnCompletionListener {
                    mainHandler.post {
                        if (isInGameRoom && _bgmEnabled.value && isHostResumed) {
                            startNextBgmTrack()
                        }
                    }
                }
                setOnErrorListener { _, _, _ ->
                    mainHandler.postDelayed({
                        consecutiveBgmErrors += 1
                        if (consecutiveBgmErrors <= 4 && isInGameRoom && _bgmEnabled.value && isHostResumed) {
                            startNextBgmTrack()
                        }
                    }, 600L)
                    true
                }
                prepare()
                start()
            }
            consecutiveBgmErrors = 0
            bgmPlayer = mp
            val num = fileName.removePrefix("kon_bgm_").substringBeforeLast(".")
            _currentTrackTitle.value = "K-ON! OST #$num"
        } catch (e: Exception) {
            runCatching { createdMp?.reset() }
            runCatching { createdMp?.release() }
            Log.w(TAG, "Failed to play BGM $fileName: ${e.message}")
        }
    }

    private fun releaseBgmPlayer() {
        val old = bgmPlayer
        bgmPlayer = null
        if (old != null) {
            runCatching { if (old.isPlaying) old.stop() }
            runCatching { old.reset() }
            runCatching { old.release() }
        }
    }

    private fun requestFocus() {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val req = focusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_GAME)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    .setOnAudioFocusChangeListener(focusListener)
                    .build().also { focusRequest = it }
                systemAudio.requestAudioFocus(req)
            } else {
                @Suppress("DEPRECATION")
                systemAudio.requestAudioFocus(focusListener, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
            }
        }
    }

    private fun abandonFocus() {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest?.let { systemAudio.abandonAudioFocusRequest(it) }
            } else {
                @Suppress("DEPRECATION")
                systemAudio.abandonAudioFocus(focusListener)
            }
        }
    }

    // =========================================================================
    // Crisp Zero-Latency SoundPool SFX Synthesizer
    // =========================================================================

    private fun ensureSfxPoolInitialized() {
        if (sfxInitStarted) return
        sfxInitStarted = true
        Thread {
            try {
                val pool = SoundPool.Builder()
                    .setMaxStreams(8)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_GAME)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build()
                    )
                    .build()
                soundPool = pool
                val dir = File(context.cacheDir, "htt_game_sfx_v1").apply { if (!exists()) mkdirs() }
                for (sfx in GameRoomSfx.values()) {
                    val f = File(dir, "${sfx.key}.wav")
                    if (!f.exists() || f.length() < 128) {
                        val wavBytes = synthesizeWav(sfx)
                        FileOutputStream(f).use { it.write(wavBytes) }
                    }
                    val sid = pool.load(f.absolutePath, 1)
                    synchronized(sfxSoundIds) { sfxSoundIds[sfx] = sid }
                }
            } catch (e: Exception) {
                Log.w(TAG, "SoundPool init warning: ${e.message}")
            }
        }.start()
    }

    fun playSfx(sfx: GameRoomSfx) {
        if (!_sfxEnabled.value || _sfxVolume.value <= 0.01f) return
        if (!sfxInitStarted) ensureSfxPoolInitialized()
        val pool = soundPool ?: return
        val sid = synchronized(sfxSoundIds) { sfxSoundIds[sfx] } ?: return
        val v = _sfxVolume.value
        runCatching { pool.play(sid, v, v, 1, 0, 1.0f) }
    }

    private fun synthesizeWav(sfx: GameRoomSfx): ByteArray {
        val sr = 22050
        val duration = when (sfx) {
            GameRoomSfx.UI_CLICK -> 0.055
            GameRoomSfx.DDZ_PLAY, GameRoomSfx.MJ_DISCARD -> 0.095
            GameRoomSfx.MJ_DRAW, GameRoomSfx.RMK_TILE -> 0.08
            GameRoomSfx.DDZ_PASS -> 0.11
            GameRoomSfx.DDZ_BID -> 0.22
            GameRoomSfx.MJ_PONG -> 0.18
            GameRoomSfx.MJ_KONG -> 0.30
            GameRoomSfx.DDZ_STRAIGHT -> 0.32
            GameRoomSfx.DDZ_AIRPLANE -> 0.42
            GameRoomSfx.COIN -> 0.38
            GameRoomSfx.DDZ_BOMB -> 0.56
            GameRoomSfx.DDZ_ROCKET -> 0.72
            GameRoomSfx.DDZ_WIN -> 0.75
            GameRoomSfx.DDZ_LOSE -> 0.60
            GameRoomSfx.MJ_HU, GameRoomSfx.MJ_ZIMO -> 0.85
            GameRoomSfx.MJ_DRAW_GAME -> 0.50
        }
        val totalSamples = max(256, (sr * duration).toInt())
        val buf = DoubleArray(totalSamples)
        var rng = 0x5DEECE66DL xor sfx.key.hashCode().toLong()
        fun nextNoise(): Double {
            rng = rng * 6364136223846793005L + 1442695040888963407L
            return ((rng shr 33).toInt()).toDouble() / Int.MAX_VALUE.toDouble()
        }

        fun addTone(f0: Double, f1: Double, start: Double, dur: Double, amp: Double, wave: Int = 0) {
            val s0 = max(0, (start * sr).toInt())
            val len = max(1, (dur * sr).toInt())
            val s1 = min(totalSamples, s0 + len)
            var phase = 0.0
            val atk = max(1.0, min(len * 0.12, 0.008 * sr))
            for (i in s0 until s1) {
                val local = (i - s0).toDouble()
                val u = local / len.toDouble()
                val freq = f0 * max(1.0, f1 / max(1.0, f0)).pow(u)
                phase += (2.0 * Math.PI * freq) / sr
                val raw = when (wave) {
                    1 -> (2.0 / Math.PI) * asin(sin(phase))
                    2 -> {
                        val p = (phase / (2.0 * Math.PI)) % 1.0
                        2.0 * p - 1.0
                    }
                    3 -> sin(phase) * 0.7 + sin(phase * 2.756) * 0.3
                    else -> sin(phase)
                }
                val envAtk = min(1.0, local / atk)
                val envDec = exp(-3.8 * u) * (1.0 - u.pow(6.0))
                buf[i] += raw * amp * envAtk * envDec
            }
        }

        fun addNoise(start: Double, dur: Double, amp: Double, lpAlpha: Double = 0.35) {
            val s0 = max(0, (start * sr).toInt())
            val len = max(1, (dur * sr).toInt())
            val s1 = min(totalSamples, s0 + len)
            var lp = 0.0
            val atk = max(1.0, 0.004 * sr)
            for (i in s0 until s1) {
                val local = (i - s0).toDouble()
                val u = local / len.toDouble()
                val n = nextNoise()
                lp += lpAlpha * (n - lp)
                val env = min(1.0, local / atk) * exp(-4.8 * u)
                buf[i] += lp * amp * env
            }
        }

        when (sfx) {
            GameRoomSfx.UI_CLICK -> addTone(660.0, 980.0, 0.0, 0.048, 0.36, 1)
            GameRoomSfx.COIN -> {
                addTone(1318.5, 1318.5, 0.00, 0.14, 0.42, 0)
                addTone(1760.0, 1760.0, 0.08, 0.18, 0.45, 0)
                addTone(2093.0, 2093.0, 0.16, 0.20, 0.40, 1)
            }
            GameRoomSfx.DDZ_PLAY -> {
                addNoise(0.0, 0.065, 0.55, 0.55)
                addTone(420.0, 180.0, 0.0, 0.055, 0.32, 1)
            }
            GameRoomSfx.DDZ_PASS -> addTone(330.0, 210.0, 0.0, 0.09, 0.34, 0)
            GameRoomSfx.DDZ_BID -> {
                addTone(784.0, 784.0, 0.0, 0.10, 0.42, 1)
                addTone(1046.5, 1046.5, 0.08, 0.13, 0.46, 1)
            }
            GameRoomSfx.DDZ_STRAIGHT -> {
                doubleArrayOf(523.25, 659.25, 783.99, 1046.5).forEachIndexed { idx, f ->
                    addTone(f, f * 1.01, idx * 0.055, 0.14, 0.38, 1)
                }
            }
            GameRoomSfx.DDZ_AIRPLANE -> {
                addNoise(0.0, 0.28, 0.30, 0.28)
                doubleArrayOf(587.33, 739.99, 880.0, 1174.66, 1479.98).forEachIndexed { idx, f ->
                    addTone(f, f * 1.03, idx * 0.055, 0.16, 0.38, 1)
                }
            }
            GameRoomSfx.DDZ_BOMB -> {
                addTone(185.0, 34.0, 0.0, 0.48, 0.78, 0)
                addTone(110.0, 28.0, 0.01, 0.50, 0.55, 2)
                addNoise(0.0, 0.46, 0.72, 0.24)
                addNoise(0.0, 0.14, 0.55, 0.72)
            }
            GameRoomSfx.DDZ_ROCKET -> {
                addTone(320.0, 1580.0, 0.0, 0.22, 0.40, 0)
                addNoise(0.0, 0.20, 0.28, 0.65)
                addTone(210.0, 30.0, 0.20, 0.50, 0.85, 0)
                addTone(120.0, 26.0, 0.21, 0.48, 0.58, 2)
                addNoise(0.20, 0.48, 0.80, 0.22)
            }
            GameRoomSfx.DDZ_WIN -> {
                doubleArrayOf(523.25, 659.25, 783.99, 1046.5, 1318.5).forEachIndexed { idx, f ->
                    addTone(f, f, idx * 0.085, 0.34, 0.42, 1)
                    addTone(f * 0.5, f * 0.5, idx * 0.085, 0.30, 0.22, 0)
                }
            }
            GameRoomSfx.DDZ_LOSE -> {
                doubleArrayOf(392.0, 369.99, 349.23, 293.66).forEachIndexed { idx, f ->
                    addTone(f, f * 0.96, idx * 0.11, 0.24, 0.38, 1)
                }
            }
            GameRoomSfx.MJ_DRAW -> {
                addNoise(0.0, 0.04, 0.35, 0.65)
                addTone(1650.0, 1120.0, 0.0, 0.05, 0.26, 1)
            }
            GameRoomSfx.MJ_DISCARD -> {
                addNoise(0.0, 0.045, 0.50, 0.70)
                addTone(1480.0, 920.0, 0.0, 0.055, 0.38, 3)
                addTone(540.0, 260.0, 0.0, 0.05, 0.32, 0)
            }
            GameRoomSfx.MJ_PONG -> {
                addNoise(0.0, 0.04, 0.55, 0.72)
                addTone(1560.0, 1020.0, 0.0, 0.06, 0.44, 3)
                addNoise(0.065, 0.05, 0.62, 0.68)
                addTone(1780.0, 1180.0, 0.065, 0.085, 0.48, 3)
            }
            GameRoomSfx.MJ_KONG -> {
                addTone(1480.0, 1020.0, 0.0, 0.055, 0.40, 3)
                addTone(1680.0, 1140.0, 0.055, 0.055, 0.44, 3)
                addTone(783.99, 783.99, 0.10, 0.16, 0.42, 1)
                addTone(1174.66, 1174.66, 0.16, 0.14, 0.44, 1)
            }
            GameRoomSfx.MJ_HU, GameRoomSfx.MJ_ZIMO -> {
                addTone(261.63, 256.0, 0.0, 0.72, 0.38, 3)
                addNoise(0.0, 0.12, 0.30, 0.45)
                val chord = if (sfx == GameRoomSfx.MJ_ZIMO) {
                    doubleArrayOf(523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98)
                } else {
                    doubleArrayOf(523.25, 659.25, 783.99, 1046.5, 1318.5)
                }
                chord.forEachIndexed { idx, f ->
                    addTone(f, f, 0.03 + idx * 0.065, 0.44, 0.36, 3)
                }
            }
            GameRoomSfx.MJ_DRAW_GAME -> {
                addTone(659.25, 640.0, 0.0, 0.18, 0.36, 0)
                addTone(523.25, 510.0, 0.14, 0.18, 0.34, 0)
                addTone(440.0, 420.0, 0.28, 0.22, 0.32, 0)
            }
            GameRoomSfx.RMK_TILE -> {
                addNoise(0.0, 0.035, 0.42, 0.72)
                addTone(1920.0, 1280.0, 0.0, 0.048, 0.34, 3)
            }
        }

        val dataSize = totalSamples * 2
        val bb = ByteBuffer.allocate(44 + dataSize).order(ByteOrder.LITTLE_ENDIAN)
        bb.put("RIFF".toByteArray(Charsets.US_ASCII))
        bb.putInt(36 + dataSize)
        bb.put("WAVE".toByteArray(Charsets.US_ASCII))
        bb.put("fmt ".toByteArray(Charsets.US_ASCII))
        bb.putInt(16)
        bb.putShort(1)
        bb.putShort(1)
        bb.putInt(sr)
        bb.putInt(sr * 2)
        bb.putShort(2)
        bb.putShort(16)
        bb.put("data".toByteArray(Charsets.US_ASCII))
        bb.putInt(dataSize)
        for (i in 0 until totalSamples) {
            var v = tanh(buf[i])
            if (i < 32) v *= i / 32.0
            if (i > totalSamples - 64) v *= (totalSamples - 1 - i) / 64.0
            val s = (v.coerceIn(-1.0, 1.0) * 32700.0).toInt().toShort()
            bb.putShort(s)
        }
        return bb.array()
    }
}
