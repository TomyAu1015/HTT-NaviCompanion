package com.tomy.httnavicompanion.audio

import android.content.Context
import android.graphics.Bitmap
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.tomy.httnavicompanion.MainActivity
import com.tomy.httnavicompanion.R
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.data.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.File
import java.io.FileOutputStream
import kotlin.random.Random

enum class AppLanguage(val label: String) {
    ZH_HANS("简体中文"),
    ZH_HANT("繁體中文"),
    EN("English")
}

enum class CharacterFilter(
    val id: String,
    val charId: Int,
    val mainSheetName: String,
    val cakeSheetName: String,
    val navBaseId: Int,
    val menuStartId: Int,
    val bonusId: Int
) {
    ALL("all", 0, "yui01", "yui00", 157, 877, 1112),
    YUI("yui", 1, "yui01", "yui00", 157, 877, 1112),
    MIO("mio", 2, "mio01", "mio00", 301, 924, 1113),
    RITSU("ritsu", 3, "ritsu01", "ritsu00", 445, 971, 1114),
    MUGI("mugi", 4, "tsumugi01", "tsumugi00", 589, 1018, 1115),
    AZUSA("azusa", 5, "azusa01", "azusa00", 733, 1065, 1116);

    fun displayName(lang: AppLanguage): String = when (this) {
        ALL -> when (lang) {
            AppLanguage.ZH_HANS, AppLanguage.ZH_HANT -> "五人同台"
            AppLanguage.EN -> "All 5 HTT"
        }
        YUI -> if (lang == AppLanguage.EN) "Yui" else "平泽唯"
        MIO -> if (lang == AppLanguage.EN) "Mio" else "秋山澪"
        RITSU -> if (lang == AppLanguage.EN) "Ritsu" else "田井中律"
        MUGI -> if (lang == AppLanguage.EN) "Mugi" else "琴吹紬"
        AZUSA -> if (lang == AppLanguage.EN) "Azusa" else "中野梓"
    }

    fun roleTag(lang: AppLanguage): String = when (this) {
        YUI -> when (lang) {
            AppLanguage.ZH_HANS -> "平泽唯 · 主音吉他 (CV: 丰崎爱生)"
            AppLanguage.ZH_HANT -> "平澤唯 · 主音吉他 (CV: 豐崎愛生)"
            AppLanguage.EN -> "Yui Hirasawa · Lead Guitar"
        }
        MIO -> when (lang) {
            AppLanguage.ZH_HANS -> "秋山澪 · 贝斯手 (CV: 日笠阳子)"
            AppLanguage.ZH_HANT -> "秋山澪 · 貝斯手 (CV: 日笠陽子)"
            AppLanguage.EN -> "Mio Akiyama · Bass"
        }
        RITSU -> when (lang) {
            AppLanguage.ZH_HANS -> "田井中律 · 架子鼓部长 (CV: 佐藤聪美)"
            AppLanguage.ZH_HANT -> "田井中律 · 爵士鼓部長 (CV: 佐藤聰美)"
            AppLanguage.EN -> "Ritsu Tainaka · Drums"
        }
        MUGI -> when (lang) {
            AppLanguage.ZH_HANS -> "琴吹紬 · 键盘手 (CV: 寿美菜子)"
            AppLanguage.ZH_HANT -> "琴吹紬 · 鍵盤手 (CV: 壽美菜子)"
            AppLanguage.EN -> "Tsumugi Kotobuki · Keyboard"
        }
        AZUSA -> when (lang) {
            AppLanguage.ZH_HANS -> "中野梓 · 节奏吉他 (CV: 竹达彩奈)"
            AppLanguage.ZH_HANT -> "中野梓 · 節奏吉他 (CV: 竹達彩奈)"
            AppLanguage.EN -> "Azusa Nakano · Rhythm Guitar"
        }
        ALL -> when (lang) {
            AppLanguage.ZH_HANS -> "放课后茶会 (HTT 全员同台模式)"
            AppLanguage.ZH_HANT -> "放課後茶會 (HTT 全員同台模式)"
            AppLanguage.EN -> "Ho-kago Tea Time (All 5 Members)"
        }
    }

    val verifiedVoiceIds: List<Int>
        get() = if (this == ALL) {
            (157..1122).toList()
        } else {
            (navBaseId..(navBaseId + 143)).toList() + (menuStartId..(menuStartId + 46)).toList() + listOf(bonusId)
        }

    companion object {
        val fiveIndividuals = listOf(YUI, MIO, RITSU, MUGI, AZUSA)
    }
}

enum class MascotActionState {
    IDLE, WALK_LEFT, WALK_RIGHT, SPECIAL, GRABBED, PANIC, TEA_CAKE;

    fun localizedTitle(lang: AppLanguage): String = when (this) {
        IDLE -> when (lang) {
            AppLanguage.ZH_HANS -> "待机互动"
            AppLanguage.ZH_HANT -> "待機互動"
            AppLanguage.EN -> "Idle"
        }
        WALK_LEFT, WALK_RIGHT -> when (lang) {
            AppLanguage.ZH_HANS, AppLanguage.ZH_HANT -> "散步中"
            AppLanguage.EN -> "Walking"
        }
        SPECIAL -> when (lang) {
            AppLanguage.ZH_HANS -> "招牌动作"
            AppLanguage.ZH_HANT -> "招牌動作"
            AppLanguage.EN -> "Dance"
        }
        GRABBED -> when (lang) {
            AppLanguage.ZH_HANS -> "提起挣扎"
            AppLanguage.ZH_HANT -> "提起掙扎"
            AppLanguage.EN -> "Lifted!"
        }
        PANIC -> when (lang) {
            AppLanguage.ZH_HANS -> "超速惊慌"
            AppLanguage.ZH_HANT -> "超速驚慌"
            AppLanguage.EN -> "Overspeed!"
        }
        TEA_CAKE -> when (lang) {
            AppLanguage.ZH_HANS -> "喝下午茶"
            AppLanguage.ZH_HANT -> "喝下午茶"
            AppLanguage.EN -> "Tea & Cake"
        }
    }
}

enum class RM500ArrowOutfit(val rawValue: Int) {
    WINTER_UNIFORM(0),
    SUMMER_UNIFORM(1),
    MAID(2),
    HTT_SHIRT(3),
    KIGURUMI(4),
    TONCHAN(5),
    CLASSIC_3D(6);

    fun title(lang: AppLanguage): String = when (this) {
        WINTER_UNIFORM -> if (lang == AppLanguage.EN) "Winter Uniform" else "冬季制服"
        SUMMER_UNIFORM -> if (lang == AppLanguage.EN) "Summer Uniform" else "夏季制服"
        MAID -> when (lang) {
            AppLanguage.ZH_HANS -> "女仆装"
            AppLanguage.ZH_HANT -> "女僕裝"
            AppLanguage.EN -> "Maid Outfit"
        }
        HTT_SHIRT -> if (lang == AppLanguage.EN) "HTT T-Shirt" else "HTT文化衫"
        KIGURUMI -> when (lang) {
            AppLanguage.ZH_HANS -> "布偶装"
            AppLanguage.ZH_HANT -> "布偶裝"
            AppLanguage.EN -> "Animal Suit"
        }
        TONCHAN -> when (lang) {
            AppLanguage.ZH_HANS -> "小猪(猪鼻龟)"
            AppLanguage.ZH_HANT -> "小豬(豬鼻龜)"
            AppLanguage.EN -> "Ton-chan"
        }
        CLASSIC_3D -> when (lang) {
            AppLanguage.ZH_HANS -> "经典3D箭头"
            AppLanguage.ZH_HANT -> "經典3D箭頭"
            AppLanguage.EN -> "3D Arrow"
        }
    }
}

enum class NavigationTravelMode {
    DRIVING, EBIKE, WALKING, TRANSIT;

    fun title(lang: AppLanguage): String = when (this) {
        DRIVING -> when (lang) {
            AppLanguage.ZH_HANS -> "开车"
            AppLanguage.ZH_HANT -> "開車"
            AppLanguage.EN -> "Drive"
        }
        EBIKE -> when (lang) {
            AppLanguage.ZH_HANS -> "骑车"
            AppLanguage.ZH_HANT -> "騎車"
            AppLanguage.EN -> "Ride"
        }
        WALKING -> if (lang == AppLanguage.EN) "Walk" else "步行"
        TRANSIT -> when (lang) {
            AppLanguage.ZH_HANS -> "公交/地铁"
            AppLanguage.ZH_HANT -> "公車/地鐵"
            AppLanguage.EN -> "Transit"
        }
    }

    val defaultSpeedLimit: Int
        get() = when (this) {
            DRIVING -> 60
            EBIKE -> 25
            WALKING -> 0
            TRANSIT -> 0
        }

    val supportsSpeedLimit: Boolean
        get() = this == DRIVING || this == EBIKE
}

enum class NavigationCameraMode {
    HEADING_UP, NORTH_UP;

    fun title(lang: AppLanguage): String = when (this) {
        HEADING_UP -> when (lang) {
            AppLanguage.ZH_HANS -> "车头朝上(地图动)"
            AppLanguage.ZH_HANT -> "車頭朝上(地圖動)"
            AppLanguage.EN -> "Heading Up"
        }
        NORTH_UP -> when (lang) {
            AppLanguage.ZH_HANS -> "正北朝上(车标动)"
            AppLanguage.ZH_HANT -> "正北朝上(車標動)"
            AppLanguage.EN -> "North Up"
        }
    }

    fun shortTitle(lang: AppLanguage): String = when (this) {
        HEADING_UP -> when (lang) {
            AppLanguage.ZH_HANS -> "地图动"
            AppLanguage.ZH_HANT -> "地圖動"
            AppLanguage.EN -> "Map Rot"
        }
        NORTH_UP -> when (lang) {
            AppLanguage.ZH_HANS -> "车标动"
            AppLanguage.ZH_HANT -> "車標動"
            AppLanguage.EN -> "Icon Mov"
        }
    }
}

enum class MapTileSourceMode(val label: String) {
    AUTO("智能切换 (中国大陆高德 / 港澳海外Google)"),
    AMAP_CHINA("高德矢量地图 (中国大陆 GCJ-02)"),
    OSM_GLOBAL("Google 地图 (港澳台及海外 WGS-84)"),
    CARTODB_DARK("暗夜车载地图 (Dark)")
}

enum class VehicleEnergyType(val label: String) {
    FUEL("蓝牌燃油车"),
    EV_GREEN("绿牌纯电车"),
    HYBRID("混动新能源")
}

enum class VehicleBodyType(val label: String) {
    SEDAN("轿车"),
    SUV("SUV / 越野"),
    MPV("MPV / 商务")
}

enum class DrivingAvoidanceOption(val label: String) {
    AVOID_HIGHWAY("不走高速"),
    AVOID_TOLL("少收费"),
    AVOID_CONGESTION("躲避拥堵"),
    AVOID_FERRY("不走轮渡")
}

// 对齐 iOS CyclingVehicleType（单车 / 电动单车）
enum class CyclingVehicleType(val code: String, val speedKmh: Double) {
    BICYCLE("bicycle", 14.5),
    ELECTRIC_SCOOTER("electricScooter", 24.0);

    fun title(lang: AppLanguage): String = when (this) {
        BICYCLE -> when (lang) {
            AppLanguage.ZH_HANS -> "单车"
            AppLanguage.ZH_HANT -> "單車"
            AppLanguage.EN -> "Bicycle"
        }
        ELECTRIC_SCOOTER -> when (lang) {
            AppLanguage.ZH_HANS -> "电动单车"
            AppLanguage.ZH_HANT -> "電動單車"
            AppLanguage.EN -> "E-Bike"
        }
    }

    companion object {
        fun fromCode(code: String?): CyclingVehicleType =
            values().firstOrNull { it.code == code } ?: BICYCLE
    }
}

// 对齐 iOS RouteStrategyPreference（高德推荐 / 不走高速 / 高速优先 / 距离最短）
enum class RouteStrategyPreference(val code: String) {
    RECOMMENDED("recommended"),
    AVOID_HIGHWAY("avoidHighway"),
    HIGHWAY_FIRST("highwayFirst"),
    SHORTEST("shortest");

    fun title(lang: AppLanguage): String = when (this) {
        RECOMMENDED -> when (lang) {
            AppLanguage.ZH_HANS -> "智能推荐"
            AppLanguage.ZH_HANT -> "智能推薦"
            AppLanguage.EN -> "Recommended"
        }
        AVOID_HIGHWAY -> when (lang) {
            AppLanguage.ZH_HANS -> "不走高速"
            AppLanguage.ZH_HANT -> "不走高速"
            AppLanguage.EN -> "No Highway"
        }
        HIGHWAY_FIRST -> when (lang) {
            AppLanguage.ZH_HANS -> "高速优先"
            AppLanguage.ZH_HANT -> "高速優先"
            AppLanguage.EN -> "Highway First"
        }
        SHORTEST -> when (lang) {
            AppLanguage.ZH_HANS -> "距离最短"
            AppLanguage.ZH_HANT -> "距離最短"
            AppLanguage.EN -> "Shortest"
        }
    }

    companion object {
        fun fromCode(code: String?): RouteStrategyPreference =
            values().firstOrNull { it.code == code } ?: RECOMMENDED
    }
}

// 对齐 iOS TransitSortStrategy & TransitVehicleMode
enum class TransitSortStrategy {
    RECOMMENDED, FEWEST_TRANSFERS, LEAST_WALKING, SHORTEST_TIME;

    fun title(lang: AppLanguage): String = when (this) {
        RECOMMENDED -> if (lang == AppLanguage.EN) "Recommended" else if (lang == AppLanguage.ZH_HANT) "推薦方案" else "推荐方案"
        FEWEST_TRANSFERS -> if (lang == AppLanguage.EN) "Fewest Transfers" else if (lang == AppLanguage.ZH_HANT) "少換乘" else "少换乘"
        LEAST_WALKING -> if (lang == AppLanguage.EN) "Less Walking" else if (lang == AppLanguage.ZH_HANT) "少步行" else "少步行"
        SHORTEST_TIME -> if (lang == AppLanguage.EN) "Fastest" else if (lang == AppLanguage.ZH_HANT) "時間短" else "时间短"
    }
}

enum class TransitVehicleMode {
    ALL, SUBWAY_ONLY, BUS_ONLY, SUBWAY_AND_BUS;

    fun title(lang: AppLanguage): String = when (this) {
        ALL -> if (lang == AppLanguage.EN) "All" else "全部"
        SUBWAY_ONLY -> if (lang == AppLanguage.EN) "Subway" else if (lang == AppLanguage.ZH_HANT) "僅地鐵" else "仅地铁"
        BUS_ONLY -> if (lang == AppLanguage.EN) "Bus" else if (lang == AppLanguage.ZH_HANT) "僅公車" else "仅公交"
        SUBWAY_AND_BUS -> if (lang == AppLanguage.EN) "Subway+Bus" else if (lang == AppLanguage.ZH_HANT) "地鐵+公車" else "地铁+公交"
    }
}

enum class TransitStepKind { WALK, BIKE, SUBWAY, BUS, INTERCITY }

data class TransitStepItem(
    val kind: TransitStepKind,
    val title: String,
    val detail: String,
    val lineBadge: String = "",
    val lineColorHex: Long = 0xFF1976D2,
    val durationMinutes: Int = 5,
    val stopCount: Int = 0,
    val stops: List<String> = emptyList(),
    val exitHint: String = "",
    val entranceHint: String = "",
    val departureStop: String = "",
    val arrivalStop: String = "",
    val departureCoord: LatLng? = null,
    val arrivalCoord: LatLng? = null,
    val stopCoords: List<LatLng> = emptyList(),
    val firstLastTime: String = ""
)

data class TransitPlanOption(
    val id: String,
    val title: String,
    val badge: String,
    val totalMinutes: Int,
    val walkMinutes: Int,
    val transferCount: Int,
    val fareYuan: Int,
    val lineBadges: List<Pair<String, Long>>,
    val steps: List<TransitStepItem>,
    val vehicleMode: TransitVehicleMode = TransitVehicleMode.ALL,
    val walkMeters: Int = 0,
    val fareText: String = "",
    val isAmapReal: Boolean = false,
    val routeIndex: Int = -1
)

// 对齐 iOS RoadLaneItem（多车道方向引导）
data class RoadLaneItem(
    val label: String,
    val isRecommended: Boolean,
    val arrowCode: String // "L", "S", "R", "SL", "SR", "U"
)

data class PlaceSearchItem(
    val name: String,
    val address: String,
    val distanceKm: Double,
    val coordinate: LatLng,
    val category: String
)

class AudioPlayerManager(
    private val context: Context,
    val assetDecryptor: AssetDecryptor
) {
    private val TAG = "AudioPlayerManager"
    private val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var mediaPlayer: MediaPlayer? = null
    private var activeAudioFocusRequest: AudioFocusRequest? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val routeRequestSeq = java.util.concurrent.atomic.AtomicInteger(0)
    private val audioPlaySeq = java.util.concurrent.atomic.AtomicInteger(0)
    private val voiceQueueLock = Any()

    // App & Language State
    private val _language = MutableStateFlow(AppLanguage.ZH_HANS)
    val language: StateFlow<AppLanguage> = _language

    private val _navVoiceLanguage = MutableStateFlow(
        NavVoiceLanguage.fromCode(context.getSharedPreferences("htt_cockpit_prefs", Context.MODE_PRIVATE).getString("htt_nav_voice_language", "ja"))
    )
    val navVoiceLanguage: StateFlow<NavVoiceLanguage> = _navVoiceLanguage

    fun setNavVoiceLanguage(lang: NavVoiceLanguage) {
        _navVoiceLanguage.value = lang
        context.getSharedPreferences("htt_cockpit_prefs", Context.MODE_PRIVATE)
            .edit()
            .putString("htt_nav_voice_language", lang.code)
            .commit()
        // Immediately stop any playing Japanese/previous voice and purge cached temp voice clips
        stopAudio()
        runCatching {
            context.cacheDir.listFiles { _, name -> name.startsWith("htt_voice_") }?.forEach { it.delete() }
        }
        if (lang == NavVoiceLanguage.JAPANESE) {
            triggerDepartureGreeting()
        } else {
            val msg = if (lang == NavVoiceLanguage.CANTONESE) "已切換為粵語導航與桌寵語音♪" else "已切换为国语导航与桌宠语音♪"
            _currentSpeechBubble.value = msg
            // 后台确保目标语种语音包解压完成后立即播报，避免主线程卡顿掉帧或首播无声
            Thread {
                KOnVoiceStitcher.ensureBuiltInVoicePackExtracted(context, lang.code)
                mainHandler.post {
                    if (_navVoiceLanguage.value == lang) {
                        speakClonedNavigation(0, "start_trip", msg)
                    }
                }
            }.start()
        }
    }

    private fun activeClonedSpeaker(): CharacterFilter {
        return if (_selectedCharacter.value == CharacterFilter.ALL) {
            CharacterFilter.fiveIndividuals.random()
        } else {
            _selectedCharacter.value
        }
    }

    private var lastTripStartVoiceMs: Long = 0L
    private var pendingPostStartVoice: Triple<Int, String, String>? = null

    fun playVoicePackEvent(
        key: String,
        character: CharacterFilter? = null,
        bubbleText: String? = null,
        fallbackToMascot: Boolean = true
    ): Boolean {
        val navLang = _navVoiceLanguage.value
        val spk = if (character != null && character != CharacterFilter.ALL) character else activeClonedSpeaker()
        if (navLang != NavVoiceLanguage.JAPANESE) {
            val ok = KOnVoiceStitcher.playEvent(
                context = context,
                lang = navLang.code,
                charId = spk.id,
                eventKey = key,
                allowVariant = true
            ) {
                _isPlaying.value = false
            }
            if (ok) {
                _activeAllMemberChar.value = spk
                refreshThemeBackground()
                _isPlaying.value = true
                if (!bubbleText.isNullOrBlank()) {
                    _currentSpeechBubble.value = "[${spk.displayName(_language.value)} · ${navLang.shortLabel(_language.value)}] $bubbleText"
                }
                return true
            }
        }
        if (fallbackToMascot) {
            playMascotVoice(spk)
        }
        return false
    }

    fun speakClonedNavigation(distanceMeters: Int = 0, key: String, bubbleText: String): Boolean {
        val navLang = _navVoiceLanguage.value
        if (navLang == NavVoiceLanguage.JAPANESE) return false
        val nowMs = System.currentTimeMillis()
        if (key == "start_trip") {
            lastTripStartVoiceMs = nowMs
            pendingPostStartVoice = null
        } else if (nowMs - lastTripStartVoiceMs < 4500L && KOnVoiceStitcher.isPlaying) {
            if (key == "go_straight" && distanceMeters == 0) return true
            if (distanceMeters <= 250) {
                pendingPostStartVoice = Triple(distanceMeters, key, bubbleText)
            }
            return true
        }
        val spk = activeClonedSpeaker()
        val ok = KOnVoiceStitcher.speakNavigation(
            context = context,
            lang = navLang.code,
            charId = spk.id,
            distanceMeters = distanceMeters,
            maneuverKey = key
        ) {
            _isPlaying.value = false
            val pending = pendingPostStartVoice
            if (pending != null) {
                pendingPostStartVoice = null
                speakClonedNavigation(pending.first, pending.second, pending.third)
            }
        }
        if (ok) {
            _activeAllMemberChar.value = spk
            refreshThemeBackground()
            _isPlaying.value = true
            _currentSpeechBubble.value = "[${spk.displayName(_language.value)} · ${navLang.shortLabel(_language.value)}] $bubbleText"
        }
        return ok
    }

    private val cockpitPrefs by lazy { context.getSharedPreferences("HTT_CockpitPrefs", Context.MODE_PRIVATE) }

    private val _showMapMode = MutableStateFlow(cockpitPrefs.getBoolean("show_map_mode", false))
    val showMapMode: StateFlow<Boolean> = _showMapMode

    private val _isMapEnlarged = MutableStateFlow(false) // Always launch on Main Cockpit Page!
    val isMapEnlarged: StateFlow<Boolean> = _isMapEnlarged

    private val _isHUDMirrored = MutableStateFlow(false)
    val isHUDMirrored: StateFlow<Boolean> = _isHUDMirrored

    // Character & Mascot State (Remember last selected Stage Mode!)
    private val _selectedCharacter = MutableStateFlow(
        CharacterFilter.entries.firstOrNull { it.charId == cockpitPrefs.getInt("stage_char_id", CharacterFilter.ALL.charId) } ?: CharacterFilter.ALL
    )
    val selectedCharacter: StateFlow<CharacterFilter> = _selectedCharacter

    private val _activeAllMemberChar = MutableStateFlow(CharacterFilter.YUI)
    val activeAllMemberChar: StateFlow<CharacterFilter> = _activeAllMemberChar

    private val _mascotAction = MutableStateFlow(MascotActionState.TEA_CAKE)
    val mascotAction: StateFlow<MascotActionState> = _mascotAction

    private val _mascotOffsetX = MutableStateFlow(0f)
    val mascotOffsetX: StateFlow<Float> = _mascotOffsetX

    private val _mascotOffsetY = MutableStateFlow(0f)
    val mascotOffsetY: StateFlow<Float> = _mascotOffsetY

    private val _isDraggingMascot = MutableStateFlow(false)
    val isDraggingMascot: StateFlow<Boolean> = _isDraggingMascot

    private val _draggedMemberId = MutableStateFlow<Int?>(null)
    val draggedMemberId: StateFlow<Int?> = _draggedMemberId

    private val _memberPositions = MutableStateFlow<Map<Int, Pair<Float, Float>>>(emptyMap())
    val memberPositions: StateFlow<Map<Int, Pair<Float, Float>>> = _memberPositions

    private val _unseatedTeaMemberIds = MutableStateFlow<Set<Int>>(emptySet())
    val unseatedTeaMemberIds: StateFlow<Set<Int>> = _unseatedTeaMemberIds

    private val _memberSpecificActions = MutableStateFlow<Map<Int, MascotActionState>>(emptyMap())
    val memberSpecificActions: StateFlow<Map<Int, MascotActionState>> = _memberSpecificActions

    private var dragLastActiveTick = 0

    private val _currentSpeechBubble = MutableStateFlow("[五人同台] 放课后茶会 (HTT) v1.6.3 专属导航与桌面伴侣已就绪♪")
    val currentSpeechBubble: StateFlow<String> = _currentSpeechBubble

    private val _isPlaying = MutableStateFlow(false)
    val isPlaying: StateFlow<Boolean> = _isPlaying

    private val _currentPlayingId = MutableStateFlow<Int?>(null)
    val currentPlayingId: StateFlow<Int?> = _currentPlayingId

    // Sprites State
    private val _allMemberFrames = MutableStateFlow<Map<Int, Bitmap>>(emptyMap())
    val allMemberFrames: StateFlow<Map<Int, Bitmap>> = _allMemberFrames

    private val _currentSpriteFrame = MutableStateFlow<Bitmap?>(null)
    val currentSpriteFrame: StateFlow<Bitmap?> = _currentSpriteFrame

    private val _teaPartyCompositedFrame = MutableStateFlow<Bitmap?>(null)
    val teaPartyCompositedFrame: StateFlow<Bitmap?> = _teaPartyCompositedFrame

    private val _currentNavArrowBitmap = MutableStateFlow<Bitmap?>(null)
    val currentNavArrowBitmap: StateFlow<Bitmap?> = _currentNavArrowBitmap

    private val _themeBackgroundBitmap = MutableStateFlow<Bitmap?>(null)
    val themeBackgroundBitmap: StateFlow<Bitmap?> = _themeBackgroundBitmap

    // Outfit & Camera & Map Tiles
    private val _arrowOutfit = MutableStateFlow(RM500ArrowOutfit.WINTER_UNIFORM)
    val arrowOutfit: StateFlow<RM500ArrowOutfit> = _arrowOutfit

    private val _travelMode = MutableStateFlow(NavigationTravelMode.DRIVING)
    val travelMode: StateFlow<NavigationTravelMode> = _travelMode

    private val _cameraMode = MutableStateFlow(NavigationCameraMode.HEADING_UP)
    val cameraMode: StateFlow<NavigationCameraMode> = _cameraMode

    private val _mapTileMode = MutableStateFlow(MapTileSourceMode.AUTO)
    val mapTileMode: StateFlow<MapTileSourceMode> = _mapTileMode

    // Vehicle & Plate Settings (v1.6.3)
    private val _vehicleLicensePlate = MutableStateFlow("粤B·HTT01")
    val vehicleLicensePlate: StateFlow<String> = _vehicleLicensePlate

    private val _vehicleEnergyType = MutableStateFlow(VehicleEnergyType.FUEL)
    val vehicleEnergyType: StateFlow<VehicleEnergyType> = _vehicleEnergyType

    private val _vehicleBodyType = MutableStateFlow(VehicleBodyType.SEDAN)
    val vehicleBodyType: StateFlow<VehicleBodyType> = _vehicleBodyType

    private val _drivingAvoidOptions = MutableStateFlow<Set<DrivingAvoidanceOption>>(emptySet())
    val drivingAvoidOptions: StateFlow<Set<DrivingAvoidanceOption>> = _drivingAvoidOptions

    // Speed, Real GPS Location & Telemetry (Defaults to Hong Kong / Shenzhen Bay)
    private val _userCoordinate = MutableStateFlow(
        LatLng(
            cockpitPrefs.getFloat("last_real_lat", 22.3193f).toDouble(),
            cockpitPrefs.getFloat("last_real_lon", 114.1694f).toDouble()
        )
    )
    val userCoordinate: StateFlow<LatLng> = _userCoordinate

    private val _mapTrackingUser = MutableStateFlow(true)
    val mapTrackingUser: StateFlow<Boolean> = _mapTrackingUser

    private val _recenterTrigger = MutableStateFlow(0)
    val recenterTrigger: StateFlow<Int> = _recenterTrigger

    private val _zoomCommandTrigger = MutableStateFlow(0) // +1 zoom in, -1 zoom out
    val zoomCommandTrigger: StateFlow<Int> = _zoomCommandTrigger

    private val _currentSpeedKmh = MutableStateFlow(0)
    val currentSpeedKmh: StateFlow<Int> = _currentSpeedKmh

    private val _isPureDrivingMode = MutableStateFlow(false)
    val isPureDrivingMode: StateFlow<Boolean> = _isPureDrivingMode

    private val _autoPureDrivingEnabled = MutableStateFlow(
        context.getSharedPreferences("htt_prefs", Context.MODE_PRIVATE).getBoolean("auto_pure_driving", false)
    )
    val autoPureDrivingEnabled: StateFlow<Boolean> = _autoPureDrivingEnabled
    private var userDismissedPureDrivingThisMove: Boolean = false

    fun setPureDrivingMode(enabled: Boolean, manual: Boolean = true) {
        _isPureDrivingMode.value = enabled
        if (manual && !enabled && _currentSpeedKmh.value >= 15) {
            userDismissedPureDrivingThisMove = true
        } else if (enabled) {
            userDismissedPureDrivingThisMove = false
        }
    }

    fun toggleAutoPureDriving() {
        val next = !_autoPureDrivingEnabled.value
        _autoPureDrivingEnabled.value = next
        context.getSharedPreferences("htt_prefs", Context.MODE_PRIVATE).edit()
            .putBoolean("auto_pure_driving", next).apply()
    }

    private val _maxSpeedKmh = MutableStateFlow(0)
    val maxSpeedKmh: StateFlow<Int> = _maxSpeedKmh

    private val _speedLimitKmh = MutableStateFlow(80)
    val speedLimitKmh: StateFlow<Int> = _speedLimitKmh

    private val _isGPSSignalPoor = MutableStateFlow(false)
    val isGPSSignalPoor: StateFlow<Boolean> = _isGPSSignalPoor

    private val _tripDistanceKm = MutableStateFlow(0.0)
    val tripDistanceKm: StateFlow<Double> = _tripDistanceKm

    private val _drivingSeconds = MutableStateFlow(0)
    val drivingSeconds: StateFlow<Int> = _drivingSeconds

    private val _headingDegrees = MutableStateFlow(0.0)
    val headingDegrees: StateFlow<Double> = _headingDegrees

    // Cruise Mode
    private val _isCruiseModeActive = MutableStateFlow(false)
    val isCruiseModeActive: StateFlow<Boolean> = _isCruiseModeActive

    private val _cruiseIntervalMinutes = MutableStateFlow(10)
    val cruiseIntervalMinutes: StateFlow<Int> = _cruiseIntervalMinutes

    private val _cruiseRemainingSeconds = MutableStateFlow(600)
    val cruiseRemainingSeconds: StateFlow<Int> = _cruiseRemainingSeconds

    // Real Navigation, Search & Route State
    private val _isDemoSimulating = MutableStateFlow(false)
    val isDemoSimulating: StateFlow<Boolean> = _isDemoSimulating

    private val _hasActiveNavigation = MutableStateFlow(false)
    val hasActiveNavigation: StateFlow<Boolean> = _hasActiveNavigation

    private val _destinationName = MutableStateFlow("")
    val destinationName: StateFlow<String> = _destinationName

    private val _destinationCoord = MutableStateFlow<LatLng?>(null)
    val destinationCoord: StateFlow<LatLng?> = _destinationCoord

    private val _candidateRoutes = MutableStateFlow<List<ComputedRoute>>(emptyList())
    val candidateRoutes: StateFlow<List<ComputedRoute>> = _candidateRoutes

    private val _isTouchingMap = MutableStateFlow(false)
    val isTouchingMap: StateFlow<Boolean> = _isTouchingMap

    private val _isRoutePreviewing = MutableStateFlow(false)
    val isRoutePreviewing: StateFlow<Boolean> = _isRoutePreviewing

    private val _transitFirstLegUseBike = MutableStateFlow(false)
    val transitFirstLegUseBike: StateFlow<Boolean> = _transitFirstLegUseBike

    // 对齐 iOS：骑行双子型、路线策略、计划出发时间、公交详细方案与多车道引导
    private val _cyclingVehicleType = MutableStateFlow(
        CyclingVehicleType.fromCode(cockpitPrefs.getString("kon_cycling_vehicle_type", CyclingVehicleType.BICYCLE.code))
    )
    val cyclingVehicleType: StateFlow<CyclingVehicleType> = _cyclingVehicleType

    private val _routeStrategy = MutableStateFlow(
        RouteStrategyPreference.fromCode(cockpitPrefs.getString("kon_route_strategy", RouteStrategyPreference.RECOMMENDED.code))
    )
    val routeStrategy: StateFlow<RouteStrategyPreference> = _routeStrategy

    private val _transitSortStrategy = MutableStateFlow(TransitSortStrategy.RECOMMENDED)
    val transitSortStrategy: StateFlow<TransitSortStrategy> = _transitSortStrategy

    private val _transitVehicleMode = MutableStateFlow(TransitVehicleMode.ALL)
    val transitVehicleMode: StateFlow<TransitVehicleMode> = _transitVehicleMode

    private val _transitPlanOptions = MutableStateFlow<List<TransitPlanOption>>(emptyList())
    val transitPlanOptions: StateFlow<List<TransitPlanOption>> = _transitPlanOptions

    private val _selectedTransitPlanIndex = MutableStateFlow(0)
    val selectedTransitPlanIndex: StateFlow<Int> = _selectedTransitPlanIndex

    private val _isCustomDepartureTime = MutableStateFlow(false)
    val isCustomDepartureTime: StateFlow<Boolean> = _isCustomDepartureTime

    private val _routeDepartureEpochMs = MutableStateFlow(System.currentTimeMillis())
    val routeDepartureEpochMs: StateFlow<Long> = _routeDepartureEpochMs

    private val _currentRoadLanes = MutableStateFlow(
        listOf(
            RoadLaneItem("左转", false, "L"),
            RoadLaneItem("直行", true, "S"),
            RoadLaneItem("直行", true, "S"),
            RoadLaneItem("直右", false, "SR")
        )
    )
    val currentRoadLanes: StateFlow<List<RoadLaneItem>> = _currentRoadLanes

    private val _upcomingRoadFacility = MutableStateFlow("")
    val upcomingRoadFacility: StateFlow<String> = _upcomingRoadFacility

    private val _isIntercityRoute = MutableStateFlow(false)
    val isIntercityRoute: StateFlow<Boolean> = _isIntercityRoute

    private val _selectedRouteIndex = MutableStateFlow(0)
    val selectedRouteIndex: StateFlow<Int> = _selectedRouteIndex

    private val _activeRoutePoints = MutableStateFlow<List<LatLng>>(emptyList())
    val activeRoutePoints: StateFlow<List<LatLng>> = _activeRoutePoints

    private val _transitSegments = MutableStateFlow<List<RouteSegment>>(emptyList())
    val transitSegments: StateFlow<List<RouteSegment>> = _transitSegments

    private val _remainingRouteDistanceKm = MutableStateFlow(0.0)
    val remainingRouteDistanceKm: StateFlow<Double> = _remainingRouteDistanceKm

    private val _remainingRouteMinutes = MutableStateFlow(0)
    val remainingRouteMinutes: StateFlow<Int> = _remainingRouteMinutes

    private val _currentStepInstruction = MutableStateFlow("准备出发 · 请选择目的地或点按地图")
    val currentStepInstruction: StateFlow<String> = _currentStepInstruction

    private val _distanceToNextStepMeters = MutableStateFlow(0)
    val distanceToNextStepMeters: StateFlow<Int> = _distanceToNextStepMeters

    private val _trafficLightCountdown = MutableStateFlow(18)
    val trafficLightCountdown: StateFlow<Int> = _trafficLightCountdown

    private val _trafficLightColor = MutableStateFlow(2) // 0=Red, 1=Yellow, 2=Green
    val trafficLightColor: StateFlow<Int> = _trafficLightColor

    private val _trafficLightIsHighwayNonStop = MutableStateFlow(true)
    val trafficLightIsHighwayNonStop: StateFlow<Boolean> = _trafficLightIsHighwayNonStop

    private var routeTrafficSignals: List<LatLng> = emptyList()
    private val _routeTrafficSignalPoints = MutableStateFlow<List<LatLng>>(emptyList())
    val routeTrafficSignalPoints: StateFlow<List<LatLng>> = _routeTrafficSignalPoints
    private val searchSeq = java.util.concurrent.atomic.AtomicInteger(0)
    private var trafficLightCalibrationOffset: Int = 0
    private val announcedStepThresholds = HashSet<String>()
    @Volatile private var isRecalculatingRoute = false

    private val _upcomingCameraDistance = MutableStateFlow(0)
    val upcomingCameraDistance: StateFlow<Int> = _upcomingCameraDistance

    private val _upcomingServiceAreaDist = MutableStateFlow(2400)
    val upcomingServiceAreaDist: StateFlow<Int> = _upcomingServiceAreaDist

    private val _upcomingServiceAreaName = MutableStateFlow("樱丘高速服务区(SA)")
    val upcomingServiceAreaName: StateFlow<String> = _upcomingServiceAreaName

    // Map Tap POI Card State
    private val _tappedCoord = MutableStateFlow<LatLng?>(null)
    val tappedCoord: StateFlow<LatLng?> = _tappedCoord

    private val _tappedTitle = MutableStateFlow("")
    val tappedTitle: StateFlow<String> = _tappedTitle

    private val _tappedAddress = MutableStateFlow("")
    val tappedAddress: StateFlow<String> = _tappedAddress

    private val _tappedCategory = MutableStateFlow("")
    val tappedCategory: StateFlow<String> = _tappedCategory

    private val _isReverseGeocoding = MutableStateFlow(false)
    val isReverseGeocoding: StateFlow<Boolean> = _isReverseGeocoding

    // Online Place Search Results
    private val _onlineSearchResults = MutableStateFlow<List<PlaceSearchItem>>(emptyList())
    val onlineSearchResults: StateFlow<List<PlaceSearchItem>> = _onlineSearchResults

    private val _recentDestinations = MutableStateFlow<List<PlaceSearchItem>>(emptyList())
    val recentDestinations: StateFlow<List<PlaceSearchItem>> = _recentDestinations
    private val recentPrefs by lazy { context.getSharedPreferences("HTT_RecentDest", Context.MODE_PRIVATE) }

    fun loadAndPruneRecentDestinations() {
        val raw = recentPrefs.getString("items_json", null) ?: return
        val now = System.currentTimeMillis()
        val sevenDaysMs = 7L * 86400_000L
        val validList = ArrayList<PlaceSearchItem>()
        val validJson = org.json.JSONArray()
        try {
            val arr = org.json.JSONArray(raw)
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val ts = o.optLong("ts", 0L)
                if (now - ts <= sevenDaysMs) {
                    val lat = o.optDouble("lat", 0.0)
                    val lon = o.optDouble("lon", 0.0)
                    val name = o.optString("name", "")
                    val addr = o.optString("addr", "")
                    if (name.isNotBlank()) {
                        validList.add(PlaceSearchItem(name, addr, 0.0, LatLng(lat, lon), "🕒 最近导航"))
                        validJson.put(o)
                    }
                }
            }
            if (validJson.length() != arr.length()) {
                recentPrefs.edit().putString("items_json", validJson.toString()).apply()
            }
        } catch (_: Exception) {}
        _recentDestinations.value = validList
    }

    fun deleteRecentDestination(name: String, coord: LatLng) {
        val current = _recentDestinations.value.filterNot {
            it.name.equals(name, ignoreCase = true) &&
                CoordinateConverter.distanceMeters(it.coordinate, coord) <= 50.0
        }
        _recentDestinations.value = current
        val oldRaw = recentPrefs.getString("items_json", null) ?: return
        try {
            val arr = org.json.JSONArray(oldRaw)
            val kept = org.json.JSONArray()
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val oName = o.optString("name", "").trim()
                val oLat = o.optDouble("lat", 0.0)
                val oLon = o.optDouble("lon", 0.0)
                val same = oName.equals(name.trim(), ignoreCase = true) &&
                    CoordinateConverter.distanceMeters(LatLng(oLat, oLon), coord) <= 50.0
                if (!same) kept.put(o)
            }
            recentPrefs.edit().putString("items_json", kept.toString()).apply()
        } catch (_: Exception) {}
    }

    fun recordRecentDestination(name: String, address: String, coord: LatLng) {
        val cleanName = name.trim()
        if (cleanName.isEmpty() || cleanName == "目的地") return
        val now = System.currentTimeMillis()
        val sevenDaysMs = 7L * 86400_000L
        val oldRaw = recentPrefs.getString("items_json", null)
        val kept = ArrayList<org.json.JSONObject>()
        if (oldRaw != null) {
            try {
                val arr = org.json.JSONArray(oldRaw)
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val ts = o.optLong("ts", 0L)
                    if (now - ts > sevenDaysMs) continue
                    val oldName = o.optString("name", "").trim()
                    val oldLat = o.optDouble("lat", 0.0)
                    val oldLon = o.optDouble("lon", 0.0)
                    val sameName = oldName.equals(cleanName, ignoreCase = true)
                    val dist = CoordinateConverter.distanceMeters(coord, LatLng(oldLat, oldLon))
                    if (!sameName && dist > 150.0) {
                        kept.add(o)
                    }
                }
            } catch (_: Exception) {}
        }
        val newObj = org.json.JSONObject().apply {
            put("name", cleanName)
            put("addr", address.trim())
            put("lat", coord.latitude)
            put("lon", coord.longitude)
            put("ts", now)
        }
        val outArr = org.json.JSONArray()
        outArr.put(newObj)
        for (i in 0 until minOf(19, kept.size)) outArr.put(kept[i])
        recentPrefs.edit().putString("items_json", outArr.toString()).apply()
        loadAndPruneRecentDestinations()
    }

    private val _isSearchingPlaces = MutableStateFlow(false)
    val isSearchingPlaces: StateFlow<Boolean> = _isSearchingPlaces

    private var animTick = 0
    private var walkStepFrame = 0
    private var nextAllMemberSwitchTick = 45
    private val voiceQueue = ArrayList<Pair<Int, String>>()
    private var demoStepCounter = 0
    private var lastRealLoc: LatLng? = null

    @Volatile private var _doudizhuEngine: DoudizhuEngine? = null
    @Volatile private var _mahjongEngine: MahjongEngine? = null
    @Volatile private var _rummikubEngine: RummikubEngine? = null

    val doudizhuEngine: DoudizhuEngine
        get() = _doudizhuEngine ?: synchronized(this) {
            _doudizhuEngine ?: DoudizhuEngine(context, this).also { _doudizhuEngine = it }
        }
    val mahjongEngine: MahjongEngine
        get() = _mahjongEngine ?: synchronized(this) {
            _mahjongEngine ?: MahjongEngine(context, this).also { _mahjongEngine = it }
        }
    val rummikubEngine: RummikubEngine
        get() = _rummikubEngine ?: synchronized(this) {
            _rummikubEngine ?: RummikubEngine(context, this).also { _rummikubEngine = it }
        }
    val gameRoomAudio: GameRoomAudioEngine by lazy { GameRoomAudioEngine(context, this) }

    fun onAppForegroundResume() {
        _doudizhuEngine?.onAppForegroundResume()
        _mahjongEngine?.onAppForegroundResume()
        _rummikubEngine?.onAppForegroundResume()
    }

    @Volatile var isAppInForeground: Boolean = true
    private var lastBgNotifStep: String = ""
    private var lastBgNotifAtMs: Long = 0L

    fun onAppForegroundChanged(inForeground: Boolean) {
        isAppInForeground = inForeground
        if (inForeground) {
            gameRoomAudio.onHostResume()
        } else {
            gameRoomAudio.onHostPause()
        }
        val ctx = HTTNaviApp.instance
        if (inForeground) {
            cancelBackgroundNavNotification()
            runCatching { ctx.stopService(Intent(ctx, com.tomy.httnavicompanion.ui.overlay.FloatingNavCardService::class.java)) }
        } else if (_hasActiveNavigation.value && !_isRoutePreviewing.value) {
            postOrUpdateBackgroundNavNotification(forceAlert = true)
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || android.provider.Settings.canDrawOverlays(ctx)) {
                runCatching {
                    ContextCompat.startForegroundService(
                        ctx,
                        Intent(ctx, com.tomy.httnavicompanion.ui.overlay.FloatingNavCardService::class.java)
                    )
                }
            }
        }
    }

    private fun postOrUpdateBackgroundNavNotification(forceAlert: Boolean = false) {
        if (isAppInForeground || !_hasActiveNavigation.value) return
        val ctx = HTTNaviApp.instance
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                return
            }
        }
        val step = _currentStepInstruction.value.ifBlank { "沿当前路线继续前行" }
        val now = System.currentTimeMillis()
        if (!forceAlert && step == lastBgNotifStep && (now - lastBgNotifAtMs) < 5000L) return
        lastBgNotifStep = step
        lastBgNotifAtMs = now

        val channelId = "htt_bg_nav_channel"
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(channelId, "高德风后台实时导航弹窗", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "App 退入后台时实时推送高德风转向、公交站点与 ETA 卡片"
                enableVibration(false)
            }
            nm.createNotificationChannel(ch)
        }

        val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
        val stopIntent = Intent(ctx, com.tomy.httnavicompanion.ui.overlay.NavNotificationActionReceiver::class.java).apply {
            action = com.tomy.httnavicompanion.ui.overlay.NavNotificationActionReceiver.ACTION_STOP_NAV
        }
        val stopPending = PendingIntent.getBroadcast(ctx, 20263, stopIntent, piFlags)

        val launchIntent = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPending = PendingIntent.getActivity(ctx, 20261, launchIntent, piFlags)
        // Android 10+ BAL-safe Activity PendingIntent for "返回导航" button (BroadcastReceiver.startActivity is blocked!)
        val returnPending = PendingIntent.getActivity(ctx, 20262, launchIntent, piFlags)

        val mode = _travelMode.value
        val distStr = com.tomy.httnavicompanion.ui.overlay.GaoDeTurnIconRenderer.formatSmartDistance(_distanceToNextStepMeters.value)
        val remKm = String.format(java.util.Locale.US, "%.1f", _remainingRouteDistanceKm.value)
        val remMin = maxOf(1, _remainingRouteMinutes.value)
        val etaStr = com.tomy.httnavicompanion.ui.overlay.GaoDeTurnIconRenderer.formatEtaHHmm(remMin)
        val modeTag = com.tomy.httnavicompanion.ui.overlay.GaoDeTurnIconRenderer.modeLabel(mode)
        val speedPart = if (mode == NavigationTravelMode.DRIVING || mode == NavigationTravelMode.EBIKE) " · ${_currentSpeedKmh.value}km/h" else " · $modeTag"
        val metaLine = "剩 ${remKm}公里 · ${remMin}分钟 · 预计 ${etaStr} 到达$speedPart"
        val turnBmp = com.tomy.httnavicompanion.ui.overlay.GaoDeTurnIconRenderer.renderTurnBitmap(step, mode, 112)
        val avatarBmp = _currentSpriteFrame.value

        val compactView = android.widget.RemoteViews(ctx.packageName, R.layout.notif_gaode_nav_compact).apply {
            setImageViewBitmap(R.id.iv_notif_turn, turnBmp)
            setTextViewText(R.id.tv_notif_distance, distStr)
            setTextViewText(R.id.tv_notif_instruction, step)
            setTextViewText(R.id.tv_notif_meta, metaLine)
            if (avatarBmp != null) setImageViewBitmap(R.id.iv_notif_avatar, avatarBmp)
        }
        val expandedView = android.widget.RemoteViews(ctx.packageName, R.layout.notif_gaode_nav_expanded).apply {
            setImageViewBitmap(R.id.iv_notif_turn, turnBmp)
            setTextViewText(R.id.tv_notif_distance, distStr)
            setTextViewText(R.id.tv_notif_instruction, step)
            setTextViewText(R.id.tv_notif_meta, metaLine)
            setTextViewText(R.id.tv_notif_mode, modeTag)
            if (avatarBmp != null) setImageViewBitmap(R.id.iv_notif_avatar, avatarBmp)
            setOnClickPendingIntent(R.id.btn_notif_return, returnPending)
            setOnClickPendingIntent(R.id.btn_notif_stop, stopPending)
        }

        val notif = NotificationCompat.Builder(ctx, channelId)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("$distStr · $step")
            .setContentText(metaLine)
            .setCustomContentView(compactView)
            .setCustomBigContentView(expandedView)
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(!forceAlert)
            .setContentIntent(contentPending)
            .build()

        try {
            NotificationManagerCompat.from(ctx).notify(20261, notif)
        } catch (_: Throwable) {}
    }

    fun cancelBackgroundNavNotification() {
        lastBgNotifStep = ""
        val ctx = HTTNaviApp.instance
        try {
            NotificationManagerCompat.from(ctx).cancel(20261)
        } catch (_: Throwable) {}
        runCatching { ctx.stopService(Intent(ctx, com.tomy.httnavicompanion.ui.overlay.FloatingNavCardService::class.java)) }
    }
    val appVersion: String = com.tomy.httnavicompanion.BuildConfig.APP_BUILD_DATE
    val appShortVersion: String = com.tomy.httnavicompanion.BuildConfig.APP_SHORT_VER

    fun appAuthorLabel(): String = when (_language.value) {
        AppLanguage.ZH_HANS -> "制作作者: 君殇"
        AppLanguage.ZH_HANT -> "製作作者: Tomy"
        AppLanguage.EN -> "Author: Tomy"
    }

    fun compassDirectionString(): String {
        val h = ((_headingDegrees.value % 360.0) + 360.0) % 360.0
        return when {
            h < 22.5 || h >= 337.5 -> "北 N"
            h < 67.5 -> "东北 NE"
            h < 112.5 -> "东 E"
            h < 157.5 -> "东南 SE"
            h < 202.5 -> "南 S"
            h < 247.5 -> "西南 SW"
            h < 292.5 -> "西 W"
            else -> "西北 NW"
        }
    }

    fun formattedDrivingTime(): String {
        val hrs = _drivingSeconds.value / 3600
        val mins = (_drivingSeconds.value % 3600) / 60
        val secs = _drivingSeconds.value % 60
        return if (hrs > 0) String.format("%d:%02d:%02d", hrs, mins, secs)
        else String.format("%02d:%02d", mins, secs)
    }

    fun formattedCruiseCountdown(): String {
        val m = _cruiseRemainingSeconds.value / 60
        val s = _cruiseRemainingSeconds.value % 60
        return String.format("%02d:%02d", m, s)
    }

    fun initVoicePackage() {
        // 异步解码立绘与主题背景，彻底消除老款安卓冷启动首屏主线程掉帧
        Thread {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
            refreshThemeBackground()
            updateAllSpriteFrames()
            mainHandler.post {
                loadAndPruneRecentDestinations()
                startSpriteAnimatorLoop()
                startMasterClockLoop()
            }
        }.start()
        // 延迟 2.2s 在最低优先级后台按需解压当前选中语种语音包，不与首帧 UI 抢 CPU/IO
        mainHandler.postDelayed({
            Thread {
                android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_LOWEST)
                KOnVoiceStitcher.ensureBuiltInVoicePackExtracted(context)
            }.start()
        }, 2200L)
    }

    private var currentRouteStepIdx: Int = 0
    private var routeMaxSpeedPoints: List<Pair<LatLng, Int>> = emptyList()

    fun recommendedZoomLevel(): Double {
        val mode = _travelMode.value
        if (mode == NavigationTravelMode.WALKING) return 17.6
        if (mode == NavigationTravelMode.EBIKE) {
            return if (_hasActiveNavigation.value && _distanceToNextStepMeters.value in 1..120) 17.8 else 16.9
        }
        if (_hasActiveNavigation.value && _distanceToNextStepMeters.value in 1..180) return 17.8
        val spd = _currentSpeedKmh.value
        return when {
            spd < 24 -> 17.1
            spd >= 80 -> 15.2
            spd >= 60 -> 15.8
            else -> 16.5
        }
    }

    private fun refreshRoadSpeedLimit(coord: LatLng, roadHint: String) {
        val mode = _travelMode.value
        if (mode != NavigationTravelMode.DRIVING && mode != NavigationTravelMode.EBIKE) {
            _speedLimitKmh.value = 0
            return
        }
        var bestDist = 180.0
        var osmLim: Int? = null
        for ((pt, lim) in routeMaxSpeedPoints) {
            val d = CoordinateConverter.distanceMeters(coord, pt)
            if (d < bestDist) {
                bestDist = d
                osmLim = lim
            }
        }
        val detected = osmLim ?: MapAndRouteEngine.detectRoadSpeedLimit(roadHint, mode.name)
        if (detected > 0) _speedLimitKmh.value = detected
    }
    private var offRouteStrikeCount: Int = 0
    private var lastRerouteMillis: Long = 0L

    private var lastGpsFixMillis: Long = 0L
    private var lastGpsAccuracyMeters: Float = 999f
    private var lastRealLocTimeMs: Long = 0L
    private var smoothedSpeedKmh: Double = 0.0
    private var consecutiveLowSpeedFixes: Int = 0
    private var lastValidSpeedMs: Long = 0L

    var onRequestRelocate: (() -> Unit)? = null

    fun triggerRecenter() {
        _mapTrackingUser.value = true
        _recenterTrigger.value += 1
        onRequestRelocate?.invoke()
    }

    fun setMapTracking(enabled: Boolean) {
        _mapTrackingUser.value = enabled
    }

    fun updateRealLocation(lat: Double, lon: Double, speedMps: Float, bearingDeg: Float, accuracyMeters: Float = 15f) {
        val nowMs = System.currentTimeMillis()
        if (accuracyMeters > 30f && (nowMs - lastGpsFixMillis) < 12000L && lastGpsAccuracyMeters <= 25f) {
            return // Ignore coarse network/IP fix when a fresh high-accuracy GPS/Fused fix is active
        }
        if (accuracyMeters > 1000f && lastRealLoc != null && lastGpsAccuracyMeters <= 500f) {
            return // Never let coarse IP overwrite an existing real GPS/Network fix
        }
        if (accuracyMeters in 0.1f..35f) {
            lastGpsFixMillis = nowMs
            lastGpsAccuracyMeters = accuracyMeters
        }
        if (accuracyMeters in 0.1f..300f) {
            cockpitPrefs.edit()
                .putFloat("last_real_lat", lat.toFloat())
                .putFloat("last_real_lon", lon.toFloat())
                .apply()
        }
        val newCoord = LatLng(lat, lon)
        if (!_isDemoSimulating.value) {
            var movedMeters = 0.0
            val dtSec = if (lastRealLocTimeMs > 0L) ((nowMs - lastRealLocTimeMs) / 1000.0).coerceAtLeast(0.05) else 1.0
            lastRealLoc?.let { prev ->
                val moved = CoordinateConverter.distanceMeters(prev, newCoord)
                movedMeters = moved
                if (_hasActiveNavigation.value && !_isRoutePreviewing.value && moved in 2.5..1500.0) {
                    _tripDistanceKm.value += moved / 1000.0
                }
            }
            val shouldAutoCenter = (lastRealLoc == null) || (movedMeters > 2000.0 && accuracyMeters <= 250f)
            lastRealLoc = newCoord
            lastRealLocTimeMs = nowMs
            _userCoordinate.value = newCoord
            if (shouldAutoCenter) {
                _mapTrackingUser.value = true
                _recenterTrigger.value += 1
            }
            if (_hasActiveNavigation.value && (_travelMode.value == NavigationTravelMode.DRIVING || _travelMode.value == NavigationTravelMode.EBIKE)) {
                val stepRem = _distanceToNextStepMeters.value.toInt()
                _upcomingCameraDistance.value = if (stepRem in 30..1000) stepRem else 0
            } else {
                _upcomingCameraDistance.value = 0
            }

            // Stationary anti-jitter + responsive EMA aligned 1:1 with iOS
            val rawKmh: Double? = when {
                accuracyMeters in 0.1f..45f && speedMps >= 0f -> (speedMps * 3.6).coerceIn(0.0, 260.0)
                accuracyMeters in 0.1f..18f && dtSec >= 0.9 && movedMeters >= 2.5 && movedMeters <= 75.0 * dtSec ->
                    ((movedMeters / dtSec) * 3.6).coerceIn(0.0, 260.0)
                else -> null
            }
            val sampleKmh = if (rawKmh != null && rawKmh < 6.5 && movedMeters < 2.2 && accuracyMeters > 12f) 0.0 else rawKmh
            if (sampleKmh != null) {
                if (sampleKmh < 3.0) {
                    consecutiveLowSpeedFixes += 1
                    if (consecutiveLowSpeedFixes >= 2 || smoothedSpeedKmh < 6.0) {
                        smoothedSpeedKmh = 0.0
                    }
                } else {
                    consecutiveLowSpeedFixes = 0
                    smoothedSpeedKmh = if (smoothedSpeedKmh < 1.0 || kotlin.math.abs(sampleKmh - smoothedSpeedKmh) > 12.0) {
                        sampleKmh
                    } else {
                        smoothedSpeedKmh * 0.25 + sampleKmh * 0.75
                    }
                    lastValidSpeedMs = nowMs
                }
            } else if (nowMs - lastValidSpeedMs > 2500L) {
                smoothedSpeedKmh = 0.0
            }
            val kmh = kotlin.math.round(smoothedSpeedKmh).toInt().coerceAtLeast(0)
            _currentSpeedKmh.value = kmh
            // 导航期间不再自动切入纯净驾驶模式，仅保留用户手动点击顶部「🚗 纯净」切换
            if (kmh > _maxSpeedKmh.value) _maxSpeedKmh.value = kmh
            // 对齐 iOS KOnHeadingStabilizer & KOnTunnelDeadReckoning（低速冻结航向防磁吸乱转 + 记录隧道推算基点）
            val stabilizedHeading = com.tomy.httnavicompanion.data.KOnHeadingStabilizer.stabilize(
                speedKmh = kmh.toDouble(),
                gpsBearing = if (bearingDeg in 0f..360f) bearingDeg.toDouble() else -1.0,
                compassHeading = _headingDegrees.value
            )
            if (kmh >= 5 || bearingDeg in 0f..360f) {
                _headingDegrees.value = stabilizedHeading
            }
            if (accuracyMeters in 0.1f..45f) {
                com.tomy.httnavicompanion.data.KOnTunnelDeadReckoning.recordValidGps(
                    coord = newCoord,
                    speedMps = if (speedMps >= 0f) speedMps.toDouble() else (kmh / 3.6)
                )
            }
            _isGPSSignalPoor.value = accuracyMeters > 45f
            // 后台/息屏防坐过站闹钟实时检查（不依赖 Compose 前台重组）
            com.tomy.httnavicompanion.ui.cockpit.KOnTransitNapManager.checkLocation(context, newCoord)
            updateAndroidNavigationProgress(newCoord)
        }
    }

    private fun pointToSegmentMeters(p: LatLng, a: LatLng, b: LatLng): Double {
        val ax = a.longitude
        val ay = a.latitude
        val bx = b.longitude
        val by = b.latitude
        val px = p.longitude
        val py = p.latitude
        val dx = bx - ax
        val dy = by - ay
        val lenSq = dx * dx + dy * dy
        val t = if (lenSq > 1e-12) (((px - ax) * dx + (py - ay) * dy) / lenSq).coerceIn(0.0, 1.0) else 0.0
        val proj = LatLng(ay + t * dy, ax + t * dx)
        return CoordinateConverter.distanceMeters(p, proj)
    }

    private fun updateAndroidNavigationProgress(coord: LatLng) {
        if (!_hasActiveNavigation.value || _isRoutePreviewing.value) return
        val routes = _candidateRoutes.value
        val rIdx = _selectedRouteIndex.value
        val route = routes.getOrNull(rIdx) ?: return
        val pts = route.points
        if (pts.isEmpty()) return

        val dest = _destinationCoord.value
        if (dest != null && CoordinateConverter.distanceMeters(coord, dest) <= 38.0) {
            val arrivedDestName = _destinationName.value.ifBlank { "目的地" }
            if (!announcedStepThresholds.contains("ARRIVED")) {
                announcedStepThresholds.add("ARRIVED")
                val bubble = "🎉 目的地 $arrivedDestName 到达啦！一路辛苦了，前辈♪"
                if (_navVoiceLanguage.value == NavVoiceLanguage.JAPANESE ||
                    !speakClonedNavigation(0, "arrived_dest", bubble)
                ) {
                    playVoice(id = activeBaseId() + 38, customQuote = bubble, clearQueue = true)
                }
            }
            _distanceToNextStepMeters.value = 0
            _remainingRouteDistanceKm.value = 0.0
            _remainingRouteMinutes.value = 0
            _currentStepInstruction.value = "🎉 已抵达目的地：$arrivedDestName ♪"
            _hasActiveNavigation.value = false
            _isRoutePreviewing.value = false
            _activeRoutePoints.value = emptyList()
            _transitSegments.value = emptyList()
            _candidateRoutes.value = emptyList()
            _transitPlanOptions.value = emptyList()
            routeTrafficSignals = emptyList()
            _routeTrafficSignalPoints.value = emptyList()
            _upcomingCameraDistance.value = 0
            _upcomingRoadFacility.value = ""
            _isIntercityRoute.value = false
            _destinationCoord.value = null
            _isDemoSimulating.value = false
            cancelBackgroundNavNotification()
            return
        }

        var minSegDist = Double.MAX_VALUE
        if (pts.size >= 2) {
            for (i in 0 until pts.size - 1) {
                val d = pointToSegmentMeters(coord, pts[i], pts[i + 1])
                if (d < minSegDist) minSegDist = d
            }
        } else {
            minSegDist = CoordinateConverter.distanceMeters(coord, pts[0])
        }

        val isRidingTransitLeg = _travelMode.value == NavigationTravelMode.TRANSIT &&
            (route.steps.getOrNull(currentRouteStepIdx)?.transitLineName?.isNotBlank() == true)
        val offLimit = when (_travelMode.value) {
            NavigationTravelMode.WALKING -> 32.0
            NavigationTravelMode.EBIKE -> 45.0
            NavigationTravelMode.TRANSIT -> 85.0
            else -> com.tomy.httnavicompanion.data.NavHysteresisSpec.OFF_ROUTE_DIST_M
        }
        val requiredStrikes = 2
        val accuracyReliable = _isDemoSimulating.value || (lastGpsAccuracyMeters <= com.tomy.httnavicompanion.data.NavHysteresisSpec.MIN_ACCURACY_M)
        val isActuallyMoving = (_currentSpeedKmh.value >= com.tomy.httnavicompanion.data.NavHysteresisSpec.MIN_SPEED_KMH.toInt()) ||
            _travelMode.value == NavigationTravelMode.WALKING ||
            _isDemoSimulating.value ||
            (minSegDist > 65.0)
        if (!isRidingTransitLeg && accuracyReliable && minSegDist > offLimit && isActuallyMoving && !_isRoutePreviewing.value && !isRecalculatingRoute) {
            offRouteStrikeCount += 1
            val now = System.currentTimeMillis()
            if (offRouteStrikeCount >= requiredStrikes && dest != null && now - lastRerouteMillis > 8000L) {
                offRouteStrikeCount = 0
                lastRerouteMillis = now
                playVoice(id = activeBaseId() + 43, customQuote = "🔄 哎呀，好像走偏啦！正在重新规划路线，别着急哦♪", clearQueue = true)
                startRouteToPlace(_destinationName.value, dest, isReroute = true)
                return
            }
        } else {
            offRouteStrikeCount = 0
        }

        val steps = route.steps
        if (steps.isNotEmpty()) {
            if (currentRouteStepIdx >= steps.size) currentRouteStepIdx = steps.lastIndex
            val step = steps[currentRouteStepIdx]
            val distToManeuver = CoordinateConverter.distanceMeters(coord, step.maneuverLocation).toInt()
            _distanceToNextStepMeters.value = distToManeuver
            // 实时公交/地铁乘车段：根据真实 via_stops 坐标动态推进站点与剩余站数、下车/出站口提醒！
            val displayInstruction = if (_travelMode.value == NavigationTravelMode.TRANSIT && step.transitStopCoords.size >= 2 && step.transitStopNames.size == step.transitStopCoords.size) {
                var nearestStopIdx = 0
                var bestStopDist = Double.MAX_VALUE
                for (si in step.transitStopCoords.indices) {
                    val sd = CoordinateConverter.distanceMeters(coord, step.transitStopCoords[si])
                    if (sd < bestStopDist) { bestStopDist = sd; nearestStopIdx = si }
                }
                val remStops = (step.transitStopNames.lastIndex - nearestStopIdx).coerceAtLeast(0)
                val arrStop = step.transitStopNames.last()
                val exitSuffix = if (step.exitHint.isNotBlank()) " · ${step.exitHint}出" else ""
                if (remStops <= 1 && distToManeuver <= 500) {
                    val alightWarnKey = "${currentRouteStepIdx}_ALIGHT_SOON"
                    if (!announcedStepThresholds.contains(alightWarnKey)) {
                        announcedStepThresholds.add(alightWarnKey)
                        playVoice(id = activeBaseId() + 39, customQuote = "🔔 即将到达 ${arrStop}，请准备下车${exitSuffix}！", clearQueue = false)
                    }
                    "🚇 ${step.transitLineName} · 即将到站 ${arrStop}${exitSuffix}"
                } else {
                    val nextStopName = step.transitStopNames.getOrNull((nearestStopIdx + 1).coerceAtMost(step.transitStopNames.lastIndex)) ?: arrStop
                    "🚇 ${step.transitLineName} · ${remStops}站后下车（下一站 $nextStopName${exitSuffix}）"
                }
            } else {
                step.instruction
            }
            _currentStepInstruction.value = displayInstruction
            refreshRoadSpeedLimit(coord, displayInstruction)
            if (!isAppInForeground && _hasActiveNavigation.value) { postOrUpdateBackgroundNavNotification(forceAlert = false) }
            var futureDist = distToManeuver.toDouble()
            for (idx in (currentRouteStepIdx + 1) until steps.size) {
                futureDist += steps[idx].distanceMeters
            }
            _remainingRouteDistanceKm.value = (futureDist / 1000.0).coerceAtLeast(0.01)
            val ratio = if (route.totalDistanceMeters > 1.0) (futureDist / route.totalDistanceMeters).coerceIn(0.02, 1.0) else 1.0
            var estSec = route.durationSeconds * ratio
            val elapsedSec = _drivingSeconds.value
            val traveledKm = _tripDistanceKm.value
            if (_travelMode.value == NavigationTravelMode.DRIVING && elapsedSec >= 90 && traveledKm >= 0.35) {
                val avgPaceKmh = (traveledKm / (elapsedSec / 3600.0)).coerceIn(12.0, 95.0)
                val remIntersections = (steps.size - currentRouteStepIdx - 1).coerceAtLeast(0)
                val paceSec = (_remainingRouteDistanceKm.value / avgPaceKmh) * 3600.0 + remIntersections * 22.0
                val weight = ((elapsedSec / 300.0) * 0.70).coerceAtMost(0.70)
                estSec = estSec * (1.0 - weight) + paceSec * weight
            }
            _remainingRouteMinutes.value = (estSec / 60.0).toInt().coerceAtLeast(1)

            // Turn-by-Turn Junction Voice Announcements (500m / 300m / 100m / 35m + Arrival!)
            val thresholds = listOf(
                Triple(360, 580, "500米"),
                Triple(170, 355, "300米"),
                Triple(60, 165, "100米"),
                Triple(0, 59, "前方路口")
            )
            for ((minD, maxD, label) in thresholds) {
                val key = "${currentRouteStepIdx}_$label"
                if (distToManeuver in minD..maxD && !announcedStepThresholds.contains(key)) {
                    announcedStepThresholds.add(key)
                    val mergedInstr = com.tomy.httnavicompanion.data.KOnComboTurnHelper.mergeInstruction(steps, currentRouteStepIdx).ifBlank { step.instruction }
                    val quote = if (label == "前方路口") "↪️ 前方路口要注意哦：$mergedInstr ♪" else "📍 前方约${label}：${mergedInstr} ♪"
                    if (_navVoiceLanguage.value != NavVoiceLanguage.JAPANESE) {
                        val mKey = KOnVoiceStitcher.maneuverKey(step.instruction)
                        if (speakClonedNavigation(distToManeuver, mKey, quote)) break
                    }
                    val turnOffset = when {
                        step.instruction.contains("调头") || step.instruction.contains("掉头") -> 21
                        step.instruction.contains("左") -> 32
                        step.instruction.contains("右") -> 33
                        else -> 34
                    }
                    playVoice(id = activeBaseId() + turnOffset, customQuote = quote, clearQueue = false)
                    break
                }
            }

            if (currentRouteStepIdx == steps.lastIndex && distToManeuver <= 40 && !announcedStepThresholds.contains("ARRIVED")) {
                announcedStepThresholds.add("ARRIVED")
                playVoice(id = activeBaseId() + 38, customQuote = "🎉 已到达目的地 ${_destinationName.value} 附近，本次导航结束！", clearQueue = true)
            }

            val advanceRadius = if (_travelMode.value == NavigationTravelMode.TRANSIT && step.transitLineName.isNotBlank()) 110 else 32
            var targetAdvanceIdx = -1
            if (currentRouteStepIdx < steps.lastIndex) {
                if (distToManeuver <= advanceRadius) {
                    targetAdvanceIdx = currentRouteStepIdx + 1
                } else {
                    // Look ahead up to 3 steps so missed/fast-passed intersections never freeze step progression
                    val lookMax = minOf(steps.lastIndex, currentRouteStepIdx + 3)
                    for (candIdx in (currentRouteStepIdx + 1)..lookMax) {
                        val candDist = CoordinateConverter.distanceMeters(coord, steps[candIdx].maneuverLocation)
                        if (candDist <= advanceRadius.toDouble() || (candDist < distToManeuver * 0.55 && distToManeuver > 90 && candDist < 120.0)) {
                            targetAdvanceIdx = candIdx
                            break
                        }
                    }
                }
            }
            if (targetAdvanceIdx in (currentRouteStepIdx + 1)..steps.lastIndex) {
                currentRouteStepIdx = targetAdvanceIdx
                val nextStep = steps[currentRouteStepIdx]
                if (_travelMode.value == NavigationTravelMode.DRIVING) {
                    updateRoadLanesAndFacility(nextStep.instruction, _remainingRouteDistanceKm.value)
                }
                val enterKey = "${currentRouteStepIdx}_ENTER"
                if (!announcedStepThresholds.contains(enterKey) && nextStep.instruction.isNotBlank()) {
                    announcedStepThresholds.add(enterKey)
                    if (_navVoiceLanguage.value == NavVoiceLanguage.JAPANESE ||
                        !speakClonedNavigation(0, KOnVoiceStitcher.maneuverKey(nextStep.instruction), "↪️ ${nextStep.instruction}")
                    ) {
                        playVoice(id = activeBaseId() + 34, customQuote = "↪️ ${nextStep.instruction}", clearQueue = false)
                    }
                }
            }
        }
    }

    private val mapTapSeq = java.util.concurrent.atomic.AtomicInteger(0)

    fun handleMapTap(coord: LatLng) {
        val myTapSeq = mapTapSeq.incrementAndGet()
        _tappedCoord.value = coord
        val nearestLocal = MapAndRouteEngine.domesticLandmarksDatabase.minByOrNull {
            CoordinateConverter.distanceMeters(coord, it.coordinate)
        }
        val nearDist = nearestLocal?.let { CoordinateConverter.distanceMeters(coord, it.coordinate) } ?: 999999.0
        if (nearestLocal != null && nearDist <= 260.0) {
            _tappedTitle.value = nearestLocal.name
            _tappedAddress.value = nearestLocal.address
            _tappedCategory.value = nearestLocal.category
            _isReverseGeocoding.value = false
            return
        }
        _tappedTitle.value = String.format("地图选点 (%.4f, %.4f)", coord.latitude, coord.longitude)
        _tappedAddress.value = String.format("坐标: %.5f, %.5f (可立即点击导航)", coord.latitude, coord.longitude)
        _tappedCategory.value = "地图兴趣点"
        _isReverseGeocoding.value = true

        Thread {
            val res = MapAndRouteEngine.reverseGeocode(context, coord)
            mainHandler.post {
                if (mapTapSeq.get() != myTapSeq || _tappedCoord.value == null) return@post
                _isReverseGeocoding.value = false
                _tappedTitle.value = res.title
                _tappedAddress.value = res.address
                _tappedCategory.value = res.category
            }
        }.start()
    }

    fun clearTappedPOI() {
        mapTapSeq.incrementAndGet()
        _tappedCoord.value = null
        _isReverseGeocoding.value = false
    }

    fun performOnlineSearch(query: String) {
        val seq = searchSeq.incrementAndGet()
        if (query.isBlank()) {
            _isSearchingPlaces.value = false
            _onlineSearchResults.value = emptyList()
            return
        }
        _isSearchingPlaces.value = true
        val origin = _userCoordinate.value
        Thread {
            val items = MapAndRouteEngine.searchPlacesOnline(context, query, origin)
            mainHandler.post {
                if (searchSeq.get() != seq) return@post
                _isSearchingPlaces.value = false
                _onlineSearchResults.value = items
            }
        }.start()
    }

    private var recalcTimeoutRunnable: Runnable? = null

    fun startRouteToPlace(destName: String, destCoord: LatLng, isReroute: Boolean = false) {
        if (isReroute && isRecalculatingRoute) return
        recalcTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        isRecalculatingRoute = true
        val myRouteSeq = routeRequestSeq.incrementAndGet()
        val timeoutRun = Runnable {
            if (routeRequestSeq.get() == myRouteSeq) isRecalculatingRoute = false
        }
        recalcTimeoutRunnable = timeoutRun
        mainHandler.postDelayed(timeoutRun, 12000L)
        val recAddr = if (_tappedTitle.value == destName && _tappedAddress.value.isNotBlank()) _tappedAddress.value else String.format("%.4f, %.4f", destCoord.latitude, destCoord.longitude)
        recordRecentDestination(destName, recAddr, destCoord)
        _tappedCoord.value = null
        _destinationName.value = destName
        _destinationCoord.value = destCoord
        _isRoutePreviewing.value = !isReroute
        _hasActiveNavigation.value = true
        _showMapMode.value = true
        _isMapEnlarged.value = true
        _mapTrackingUser.value = true
        cockpitPrefs.edit().putBoolean("show_map_mode", true).apply()
        _currentStepInstruction.value = "正在规划前往 $destName 的路线..."

        val start = _userCoordinate.value
        val mode = _travelMode.value
        val curStrategy = _routeStrategy.value
        val curTransitSort = _transitSortStrategy.value
        val curTransitVehicle = _transitVehicleMode.value

        Thread {
            try {
                val avoids = _drivingAvoidOptions.value
                val routes = MapAndRouteEngine.calculateRoute(
                    startWgs = start,
                    destWgs = destCoord,
                    travelMode = mode,
                    avoidHighways = avoids.contains(DrivingAvoidanceOption.AVOID_HIGHWAY),
                    avoidTolls = avoids.contains(DrivingAvoidanceOption.AVOID_TOLL),
                    transitFirstLegUseBike = _transitFirstLegUseBike.value,
                    routeStrategy = curStrategy,
                    transitSortStrategy = curTransitSort,
                    transitVehicleMode = curTransitVehicle,
                    destName = destName
                )
                mainHandler.post {
                    if (myRouteSeq != routeRequestSeq.get()) return@post
                    recalcTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
                    isRecalculatingRoute = false
                    val adjustedRoutes = if (mode == NavigationTravelMode.EBIKE) {
                        applyCyclingVehicleSpeed(routes, _cyclingVehicleType.value)
                    } else {
                        routes
                    }
                    _candidateRoutes.value = adjustedRoutes
                    selectRoute(0)
                    val firstDistKm = (adjustedRoutes.firstOrNull()?.totalDistanceMeters ?: 0.0) / 1000.0
                    _isIntercityRoute.value = firstDistKm >= 60.0
                    if (mode == NavigationTravelMode.TRANSIT) {
                        val realAmapPlans = adjustedRoutes.mapNotNull { it.transitPlan }
                        _transitPlanOptions.value = if (realAmapPlans.isNotEmpty()) {
                            realAmapPlans
                        } else {
                            MapAndRouteEngine.buildTransitPlanOptions(
                                startWgs = start,
                                destWgs = destCoord,
                                destName = destName,
                                firstLegUseBike = _transitFirstLegUseBike.value,
                                sortStrategy = curTransitSort,
                                vehicleMode = curTransitVehicle
                            )
                        }
                        _selectedTransitPlanIndex.value = 0
                    } else {
                        _transitPlanOptions.value = emptyList()
                    }
                    if (!isReroute) {
                        _isRoutePreviewing.value = true
                    } else {
                        _mapTrackingUser.value = true
                        _recenterTrigger.value += 1
                    }
                }
            } catch (_: Throwable) {
                mainHandler.post {
                    if (myRouteSeq == routeRequestSeq.get()) {
                        recalcTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
                        isRecalculatingRoute = false
                    }
                }
            }
        }.start()
    }

    fun selectRoute(index: Int) {
        val routes = _candidateRoutes.value
        if (index !in routes.indices) return
        _selectedRouteIndex.value = index
        val r = routes[index]
        _activeRoutePoints.value = r.points
        _transitSegments.value = r.segments
        _remainingRouteDistanceKm.value = r.totalDistanceMeters / 1000.0
        _remainingRouteMinutes.value = (r.durationSeconds / 60.0).toInt().coerceAtLeast(1)
        offRouteStrikeCount = 0
        lastRerouteMillis = 0L
        announcedStepThresholds.clear()
        val ptsCopy = r.points.toList()
        val myRouteSeq = routeRequestSeq.get()
        routeMaxSpeedPoints = emptyList()
        Thread {
            val midPt = ptsCopy.getOrNull(ptsCopy.size / 2) ?: ptsCopy.firstOrNull()
            val cachedSignals = midPt?.let { com.tomy.httnavicompanion.data.KOnTrafficGridCache.load(context, it.latitude, it.longitude) }
            val realSignals = if (!cachedSignals.isNullOrEmpty()) {
                cachedSignals
            } else {
                val fetched = MapAndRouteEngine.fetchTrafficSignalsAlongRoute(ptsCopy)
                if (fetched.isNotEmpty() && midPt != null) {
                    com.tomy.httnavicompanion.data.KOnTrafficGridCache.save(context, midPt.latitude, midPt.longitude, fetched)
                }
                fetched
            }
            val maxSpeeds = MapAndRouteEngine.fetchMaxSpeedAlongRoute(ptsCopy)
            mainHandler.post {
                if (myRouteSeq != routeRequestSeq.get() || !_hasActiveNavigation.value) return@post
                if (maxSpeeds.isNotEmpty()) {
                    routeMaxSpeedPoints = maxSpeeds
                    refreshRoadSpeedLimit(_userCoordinate.value, _currentStepInstruction.value)
                }
                routeTrafficSignals = realSignals
                _routeTrafficSignalPoints.value = routeTrafficSignals
            }
        }.start()
        currentRouteStepIdx = if (r.steps.size > 1 && (r.steps[0].instruction.contains("出发"))) 1 else 0
        val activeStep = r.steps.getOrNull(currentRouteStepIdx) ?: r.steps.firstOrNull()
        val instr = activeStep?.instruction ?: "沿规划路线前往 ${_destinationName.value}"
        _currentStepInstruction.value = instr
        _distanceToNextStepMeters.value = activeStep?.distanceMeters?.toInt() ?: r.totalDistanceMeters.toInt()
        updateRoadLanesAndFacility(instr, r.totalDistanceMeters / 1000.0)
    }

    private fun applyCyclingVehicleSpeed(routes: List<ComputedRoute>, type: CyclingVehicleType): List<ComputedRoute> {
        val mps = (type.speedKmh * 1000.0) / 3600.0
        val label = type.title(_language.value)
        return routes.mapIndexed { idx, r ->
            val secs = (r.totalDistanceMeters / mps).coerceAtLeast(60.0)
            val badge = when (idx) {
                0 -> "建议路线 · $label"
                1 -> "最快 · $label"
                else -> "最简单 · $label"
            }
            r.copy(name = badge, durationSeconds = secs)
        }
    }

    private fun updateRoadLanesAndFacility(instruction: String, totalKm: Double) {
        val isUturn = instruction.contains("调头") || instruction.contains("掉头")
        val isLeft = instruction.contains("左") && !instruction.contains("右")
        val isRight = instruction.contains("右") && !instruction.contains("左")
        _currentRoadLanes.value = when {
            isUturn -> listOf(
                RoadLaneItem("掉头/左", true, "U"),
                RoadLaneItem("直行", false, "S"),
                RoadLaneItem("直行", false, "S"),
                RoadLaneItem("右转", false, "R")
            )
            isLeft -> listOf(
                RoadLaneItem("左转", true, "L"),
                RoadLaneItem("左直", true, "SL"),
                RoadLaneItem("直行", false, "S"),
                RoadLaneItem("右转", false, "R")
            )
            isRight -> listOf(
                RoadLaneItem("左转", false, "L"),
                RoadLaneItem("直行", false, "S"),
                RoadLaneItem("直右", true, "SR"),
                RoadLaneItem("右转", true, "R")
            )
            else -> listOf(
                RoadLaneItem("左转", false, "L"),
                RoadLaneItem("直行", true, "S"),
                RoadLaneItem("直行", true, "S"),
                RoadLaneItem("直右", false, "SR")
            )
        }
        _upcomingRoadFacility.value = when {
            _travelMode.value != NavigationTravelMode.DRIVING -> ""
            totalKm >= 35.0 -> "⛽ 前方高速服务区 · 收费站提醒已开启"
            totalKm >= 12.0 -> "🛣️ 快速路/主辅路车道监控中"
            else -> ""
        }
    }

    fun setCyclingVehicleType(type: CyclingVehicleType) {
        _cyclingVehicleType.value = type
        cockpitPrefs.edit().putString("kon_cycling_vehicle_type", type.code).apply()
        if (_travelMode.value == NavigationTravelMode.EBIKE && _candidateRoutes.value.isNotEmpty()) {
            val updated = applyCyclingVehicleSpeed(_candidateRoutes.value, type)
            _candidateRoutes.value = updated
            val cur = updated.getOrNull(_selectedRouteIndex.value) ?: updated.first()
            _remainingRouteMinutes.value = (cur.durationSeconds / 60.0).toInt().coerceAtLeast(1)
        }
    }

    fun setRouteStrategy(strategy: RouteStrategyPreference) {
        _routeStrategy.value = strategy
        cockpitPrefs.edit().putString("kon_route_strategy", strategy.code).apply()
        val avoids = _drivingAvoidOptions.value.toMutableSet()
        when (strategy) {
            RouteStrategyPreference.AVOID_HIGHWAY -> avoids.add(DrivingAvoidanceOption.AVOID_HIGHWAY)
            RouteStrategyPreference.HIGHWAY_FIRST -> avoids.remove(DrivingAvoidanceOption.AVOID_HIGHWAY)
            else -> {}
        }
        _drivingAvoidOptions.value = avoids
        val dest = _destinationCoord.value
        if (dest != null && _hasActiveNavigation.value && _travelMode.value == NavigationTravelMode.DRIVING) {
            startRouteToPlace(_destinationName.value, dest)
        }
    }

    fun setTransitSortStrategy(strategy: TransitSortStrategy) {
        if (_transitSortStrategy.value == strategy) return
        _transitSortStrategy.value = strategy
        val dest = _destinationCoord.value
        if (dest != null && _travelMode.value == NavigationTravelMode.TRANSIT && com.tomy.httnavicompanion.data.KOnPrefsStore.amapWebKey.isNotBlank()) {
            startRouteToPlace(_destinationName.value.ifBlank { "目的地" }, dest)
        } else {
            refreshTransitPlanOptions()
        }
    }

    fun setTransitVehicleMode(mode: TransitVehicleMode) {
        if (_transitVehicleMode.value == mode) return
        _transitVehicleMode.value = mode
        val dest = _destinationCoord.value
        if (dest != null && _travelMode.value == NavigationTravelMode.TRANSIT && com.tomy.httnavicompanion.data.KOnPrefsStore.amapWebKey.isNotBlank()) {
            startRouteToPlace(_destinationName.value.ifBlank { "目的地" }, dest)
        } else {
            refreshTransitPlanOptions()
        }
    }

    fun selectTransitPlan(index: Int) {
        val list = _transitPlanOptions.value
        if (index in list.indices) {
            _selectedTransitPlanIndex.value = index
            val chosen = list[index]
            if (chosen.routeIndex in _candidateRoutes.value.indices) {
                selectRoute(chosen.routeIndex)
            }
            _remainingRouteMinutes.value = chosen.totalMinutes.coerceAtLeast(1)
        }
    }

    private fun refreshTransitPlanOptions() {
        val dest = _destinationCoord.value ?: return
        _transitPlanOptions.value = MapAndRouteEngine.buildTransitPlanOptions(
            startWgs = _userCoordinate.value,
            destWgs = dest,
            destName = _destinationName.value.ifBlank { "目的地" },
            firstLegUseBike = _transitFirstLegUseBike.value,
            sortStrategy = _transitSortStrategy.value,
            vehicleMode = _transitVehicleMode.value
        )
        _selectedTransitPlanIndex.value = 0
    }

    fun applyDepartureTimeSelection(customEpochMs: Long?) {
        if (customEpochMs == null) {
            _isCustomDepartureTime.value = false
            _routeDepartureEpochMs.value = System.currentTimeMillis()
        } else {
            _isCustomDepartureTime.value = true
            _routeDepartureEpochMs.value = customEpochMs
        }
    }

    fun formattedDepartureLabel(): String {
        if (!_isCustomDepartureTime.value) {
            return when (_language.value) {
                AppLanguage.ZH_HANS -> "现在出发"
                AppLanguage.ZH_HANT -> "現在出發"
                AppLanguage.EN -> "Depart Now"
            }
        }
        val fmt = java.text.SimpleDateFormat("MM/dd HH:mm", java.util.Locale.getDefault())
        return fmt.format(java.util.Date(_routeDepartureEpochMs.value))
    }

    fun playRandomCharacterGreeting() {
        triggerDepartureGreeting()
    }

    fun calibrateTrafficLight() {
        val cycleSecs = 60
        val userPt = _userCoordinate.value
        val nearestSig = routeTrafficSignals.minByOrNull { CoordinateConverter.distanceMeters(userPt, it) }
        val seed = nearestSig?.let { kotlin.math.abs((it.latitude * 10000 + it.longitude * 10000).toInt()) } ?: 0
        val baseNow = (System.currentTimeMillis() / 1000L).toInt() + seed
        val targetSec = if (_trafficLightColor.value == 0) 0 else 35
        val currentMod = ((baseNow + trafficLightCalibrationOffset) % cycleSecs + cycleSecs) % cycleSecs
        trafficLightCalibrationOffset += (targetSec - currentMod)
        if (targetSec == 0) {
            _trafficLightColor.value = 2
            _trafficLightCountdown.value = 32
        } else {
            _trafficLightColor.value = 0
            _trafficLightCountdown.value = 25
        }
        playVoice(id = activeBaseId() + 39, customQuote = "🚦 已为您校准当前路口红绿灯倒计时！", clearQueue = true)
    }

    fun setTouchingMap(touching: Boolean) {
        _isTouchingMap.value = touching
    }

    fun confirmStartNavigation() {
        _isRoutePreviewing.value = false
        isRecalculatingRoute = false
        // 仅保留真实 OSM 红绿灯坐标，不伪造转向点红绿灯
        announcedStepThresholds.clear()
        triggerDepartureGreeting()
    }

    fun setTransitFirstLegUseBike(useBike: Boolean) {
        if (_transitFirstLegUseBike.value == useBike) return
        _transitFirstLegUseBike.value = useBike
        val dest = _destinationCoord.value
        if (dest != null && _hasActiveNavigation.value && _travelMode.value == NavigationTravelMode.TRANSIT) {
            startRouteToPlace(_destinationName.value, dest)
        }
    }

    fun switchTransitToDirectMode(mode: NavigationTravelMode) {
        _transitFirstLegUseBike.value = false
        setTravelMode(mode)
    }

    fun stopNavigation() {
        routeRequestSeq.incrementAndGet()
        recalcTimeoutRunnable?.let { mainHandler.removeCallbacks(it) }
        recalcTimeoutRunnable = null
        isRecalculatingRoute = false
        offRouteStrikeCount = 0
        announcedStepThresholds.clear()
        stopAudio()
        _hasActiveNavigation.value = false
        _isRoutePreviewing.value = false
        _activeRoutePoints.value = emptyList()
        routeTrafficSignals = emptyList()
        routeMaxSpeedPoints = emptyList()
        _routeTrafficSignalPoints.value = emptyList()
        _transitSegments.value = emptyList()
        _transitPlanOptions.value = emptyList()
        _candidateRoutes.value = emptyList()
        _currentRoadLanes.value = emptyList()
        _upcomingRoadFacility.value = ""
        _upcomingCameraDistance.value = 0
        _isIntercityRoute.value = false
        _selectedRouteIndex.value = 0
        _selectedTransitPlanIndex.value = 0
        currentRouteStepIdx = 0
        _drivingSeconds.value = 0
        _tripDistanceKm.value = 0.0
        pendingPostStartVoice = null
        _distanceToNextStepMeters.value = 0
        _destinationCoord.value = null
        _destinationName.value = "目的地"
        _currentStepInstruction.value = "準備OK！出発進行～！"
        _remainingRouteDistanceKm.value = 0.0
        _remainingRouteMinutes.value = 0
        _isDemoSimulating.value = false
        _isMapEnlarged.value = false
        cancelBackgroundNavNotification()
    }

    fun triggerFastRecenter() {
        _mapTrackingUser.value = true
        _recenterTrigger.value += 1
    }

    fun setMapTrackingUser(tracking: Boolean) {
        _mapTrackingUser.value = tracking
    }

    fun triggerZoom(delta: Int) {
        _zoomCommandTrigger.value = delta
    }

    fun setMapTileMode(mode: MapTileSourceMode) {
        _mapTileMode.value = mode
    }

    fun setVehicleLicensePlate(plate: String) {
        _vehicleLicensePlate.value = plate
    }

    fun setVehicleEnergyType(energy: VehicleEnergyType) {
        _vehicleEnergyType.value = energy
    }

    fun setVehicleBodyType(body: VehicleBodyType) {
        _vehicleBodyType.value = body
    }

    fun toggleDrivingAvoidOption(opt: DrivingAvoidanceOption) {
        val cur = _drivingAvoidOptions.value.toMutableSet()
        if (cur.contains(opt)) cur.remove(opt) else cur.add(opt)
        _drivingAvoidOptions.value = cur
    }

    private fun startSpriteAnimatorLoop() {
        val runnable = object : Runnable {
            override fun run() {
                animTick += 1
                stepMascotBehavior()
                updateAllSpriteFrames()
                mainHandler.postDelayed(this, 180L)
            }
        }
        mainHandler.post(runnable)
    }

    private fun startMasterClockLoop() {
        val runnable = object : Runnable {
            override fun run() {
                if (_hasActiveNavigation.value && !_isRoutePreviewing.value && _currentSpeedKmh.value > 3) {
                    _drivingSeconds.value += 1
                }
                // 长隧道断星端侧惯性推算（3s~120s 沿活跃路线 Polyline 平滑推进）
                if (_hasActiveNavigation.value && !_isRoutePreviewing.value && !_isDemoSimulating.value) {
                    val activePts = _activeRoutePoints.value
                    val drCoord = com.tomy.httnavicompanion.data.KOnTunnelDeadReckoning.extrapolateIfBlackout(activePts)
                    if (drCoord != null) {
                        _userCoordinate.value = drCoord
                        updateAndroidNavigationProgress(drCoord)
                    }
                }

                val userPt = _userCoordinate.value
                val nearestSig = routeTrafficSignals.minByOrNull { CoordinateConverter.distanceMeters(userPt, it) }
                val sigDist = nearestSig?.let { CoordinateConverter.distanceMeters(userPt, it) } ?: 9999.0
                val curInstr = _currentStepInstruction.value
                val isHwy = curInstr.contains("高速") || curInstr.contains("高架") || curInstr.contains("匝道")
                if (!_hasActiveNavigation.value || isHwy || (sigDist > 380.0 && _distanceToNextStepMeters.value > 380)) {
                    _trafficLightIsHighwayNonStop.value = true
                    _trafficLightColor.value = 2
                    _trafficLightCountdown.value = 99
                } else {
                    _trafficLightIsHighwayNonStop.value = false
                    val seed = nearestSig?.let { kotlin.math.abs((it.latitude * 10000 + it.longitude * 10000).toInt()) } ?: 0
                    val nowSec = (System.currentTimeMillis() / 1000L).toInt() + trafficLightCalibrationOffset + seed
                    val secInCycle = ((nowSec % 60) + 60) % 60
                    when {
                        secInCycle < 32 -> {
                            _trafficLightColor.value = 2
                            _trafficLightCountdown.value = 32 - secInCycle
                        }
                        secInCycle < 35 -> {
                            _trafficLightColor.value = 1
                            _trafficLightCountdown.value = 35 - secInCycle
                        }
                        else -> {
                            _trafficLightColor.value = 0
                            _trafficLightCountdown.value = 60 - secInCycle
                        }
                    }
                }

                if (_isCruiseModeActive.value) {
                    if (_cruiseRemainingSeconds.value > 1) {
                        _cruiseRemainingSeconds.value -= 1
                    } else {
                        _cruiseRemainingSeconds.value = _cruiseIntervalMinutes.value * 60
                        playRandomCruiseVoice()
                    }
                }

                if (_isDemoSimulating.value && _drivingSeconds.value % 7 == 0) {
                    advanceDemoSimulationStep()
                }

                mainHandler.postDelayed(this, 1000L)
            }
        }
        mainHandler.postDelayed(runnable, 1000L)
    }

    private fun stepMascotBehavior() {
        if (_isDraggingMascot.value) {
            if (animTick - dragLastActiveTick > 40) {
                _isDraggingMascot.value = false
                _draggedMemberId.value = null
            } else {
                return
            }
        }
        val limit = _speedLimitKmh.value
        val isOverLimit = _travelMode.value.supportsSpeedLimit && limit > 0 && _currentSpeedKmh.value > limit
        if (isOverLimit) {
            _mascotAction.value = MascotActionState.PANIC
            return
        } else if (_mascotAction.value == MascotActionState.PANIC) {
            _mascotAction.value = MascotActionState.IDLE
        }
        val act = _mascotAction.value
        if (act == MascotActionState.WALK_LEFT) {
            _mascotOffsetX.value -= 4.5f
            if (_mascotOffsetX.value < -65f) _mascotAction.value = MascotActionState.WALK_RIGHT
        } else if (act == MascotActionState.WALK_RIGHT) {
            _mascotOffsetX.value += 4.5f
            if (_mascotOffsetX.value > 65f) _mascotAction.value = MascotActionState.WALK_LEFT
        }
    }

    fun markDragActive(memberId: Int? = null, fromDesktopOverlay: Boolean = false) {
        dragLastActiveTick = animTick
        val wasDragging = _isDraggingMascot.value && _draggedMemberId.value == memberId
        _isDraggingMascot.value = true
        _draggedMemberId.value = memberId
        updateAllSpriteFrames()
        if (!wasDragging) {
            val target = memberId?.let { id -> CharacterFilter.fiveIndividuals.firstOrNull { it.charId == id } }
            playMascotVoice(target, allowBackgroundOverlay = fromDesktopOverlay)
        }
    }

    fun finishDraggingMascot(memberId: Int? = null, dropX: Float = 0f, dropY: Float = 0f) {
        val randomPool = listOf(MascotActionState.IDLE, MascotActionState.WALK_RIGHT, MascotActionState.SPECIAL)
        val chosenAction = randomPool.random()
        _isDraggingMascot.value = false
        _draggedMemberId.value = null

        if (_selectedCharacter.value == CharacterFilter.ALL && memberId != null) {
            val posMap = _memberPositions.value.toMutableMap()
            posMap[memberId] = Pair(dropX, dropY)
            _memberPositions.value = posMap
            if (_mascotAction.value == MascotActionState.TEA_CAKE) {
                _unseatedTeaMemberIds.value = _unseatedTeaMemberIds.value + memberId
            }
            val actMap = _memberSpecificActions.value.toMutableMap()
            actMap[memberId] = chosenAction
            _memberSpecificActions.value = actMap
        } else {
            _mascotOffsetX.value = dropX
            _mascotOffsetY.value = dropY
            _mascotAction.value = chosenAction
        }
        updateAllSpriteFrames()
    }

    private fun updateAllSpriteFrames() {
        if (!assetDecryptor.isInitialized) return
        val newFrames = HashMap<Int, Bitmap>()
        val isPlay = _isPlaying.value
        val dragging = _isDraggingMascot.value
        val draggedId = _draggedMemberId.value
        val specActions = _memberSpecificActions.value
        val unseatedIds = _unseatedTeaMemberIds.value

        for (member in CharacterFilter.fiveIndividuals) {
            val phaseTick = animTick + (member.charId * 3)
            val memberAction: MascotActionState = when {
                dragging && (draggedId == null || draggedId == member.charId) -> MascotActionState.GRABBED
                _selectedCharacter.value == CharacterFilter.ALL -> {
                    specActions[member.charId]
                        ?: if (unseatedIds.contains(member.charId)) MascotActionState.IDLE
                        else if (_hasActiveNavigation.value && _currentSpeedKmh.value > 3) MascotActionState.WALK_RIGHT
                        else _mascotAction.value
                }
                _hasActiveNavigation.value && _currentSpeedKmh.value > 3 -> MascotActionState.WALK_RIGHT
                else -> _mascotAction.value
            }
            val bmp = assetDecryptor.sliceMascotFrame(member, memberAction, phaseTick, isPlay)
            if (bmp != null) {
                newFrames[member.charId] = bmp
                if (member == _selectedCharacter.value) {
                    _currentSpriteFrame.value = bmp
                }
            }
        }
        _allMemberFrames.value = newFrames

        if (_selectedCharacter.value == CharacterFilter.ALL) {
            if (animTick >= nextAllMemberSwitchTick && !isPlay && !dragging) {
                val others = CharacterFilter.fiveIndividuals.filter { it != _activeAllMemberChar.value }
                _activeAllMemberChar.value = others.random()
                nextAllMemberSwitchTick = animTick + Random.nextInt(46, 138)
                refreshThemeBackground()
            }
            val activeCharId = if (dragging && draggedId != null) draggedId else _activeAllMemberChar.value.charId
            _currentSpriteFrame.value = newFrames[activeCharId] ?: newFrames[1]
        }

        // Update Tea Party composited frame (excluding any lifted/unseated members!)
        val seatedIds = if (_selectedCharacter.value == CharacterFilter.ALL) {
            val base = setOf(1, 2, 3, 4, 5) - unseatedIds
            if (dragging && draggedId != null) base - draggedId else base
        } else {
            if (dragging) emptySet() else setOf(_selectedCharacter.value.charId)
        }
        _teaPartyCompositedFrame.value = assetDecryptor.renderTeaPartySceneFrame(seatedIds, animTick / 2)

        walkStepFrame = (animTick / 2) % 2
        val camHeading = if (_cameraMode.value == NavigationCameraMode.HEADING_UP) _headingDegrees.value else 0.0
        val isMoving = (_currentSpeedKmh.value > 2 || _isDemoSimulating.value)
        _currentNavArrowBitmap.value = assetDecryptor.getRM500NavigationArrowFrame(
            selectedChar = _selectedCharacter.value,
            activeAllChar = _activeAllMemberChar.value,
            outfit = _arrowOutfit.value,
            travelMode = _travelMode.value,
            walkStep = walkStepFrame,
            headingDeg = _headingDegrees.value,
            cameraHeadingDeg = camHeading,
            isMoving = isMoving
        )
    }

    fun refreshThemeBackground() {
        val eff = if (_selectedCharacter.value == CharacterFilter.ALL) _activeAllMemberChar.value else _selectedCharacter.value
        val bgName = when (eff) {
            CharacterFilter.YUI, CharacterFilter.ALL -> "rm_bg_yui"
            CharacterFilter.MIO -> "rm_bg_mio"
            CharacterFilter.RITSU -> "rm_bg_ritsu"
            CharacterFilter.MUGI -> "rm_bg_mugi"
            CharacterFilter.AZUSA -> "rm_bg_azusa"
        }
        _themeBackgroundBitmap.value = assetDecryptor.getSpriteBitmap(bgName)
    }

    fun setLanguage(lang: AppLanguage) { _language.value = lang }
    fun toggleMapMode() { val nv = !_showMapMode.value; _showMapMode.value = nv; cockpitPrefs.edit().putBoolean("show_map_mode", nv).apply() }
    fun setMapEnlarged(enlarged: Boolean) { _isMapEnlarged.value = enlarged }
    fun toggleHUDMirror() { _isHUDMirrored.value = !_isHUDMirrored.value }

    fun setMascotPose(pose: MascotActionState, fromDesktopOverlay: Boolean = false) {
        val wasTeaTime = (_mascotAction.value == MascotActionState.TEA_CAKE)
        _isDraggingMascot.value = false
        _draggedMemberId.value = null
        _memberSpecificActions.value = emptyMap()
        if (pose == MascotActionState.TEA_CAKE || wasTeaTime) {
            _unseatedTeaMemberIds.value = emptySet()
            _memberPositions.value = emptyMap()
            _mascotOffsetX.value = 0f
            _mascotOffsetY.value = 0f
        }
        _mascotAction.value = pose
        updateAllSpriteFrames()
        if (pose == MascotActionState.TEA_CAKE) {
            triggerTeaTimeReminder(fromDesktopOverlay = fromDesktopOverlay)
        } else {
            playMascotVoice(null, allowBackgroundOverlay = fromDesktopOverlay)
        }
    }

    fun resetPositions() {
        _isDraggingMascot.value = false
        _draggedMemberId.value = null
        _mascotOffsetX.value = 0f
        _mascotOffsetY.value = 0f
        _memberPositions.value = emptyMap()
        _unseatedTeaMemberIds.value = emptySet()
        _memberSpecificActions.value = emptyMap()
        updateAllSpriteFrames()
    }

    fun selectCharacter(char: CharacterFilter) {
        _selectedCharacter.value = char
        cockpitPrefs.edit().putInt("stage_char_id", char.charId).apply()
        if (char == CharacterFilter.ALL) {
            _mascotAction.value = MascotActionState.TEA_CAKE
        }
        _mascotOffsetX.value = 0f
        refreshThemeBackground()
        updateAllSpriteFrames()
        playMascotVoice(char)
    }

    fun setSpeedLimit(limit: Int) {
        _speedLimitKmh.value = limit
        triggerSpeedLimitPrompt()
    }

    fun setTravelMode(mode: NavigationTravelMode) {
        _travelMode.value = mode
        _speedLimitKmh.value = mode.defaultSpeedLimit
        val base = activeBaseId()
        val msg = "[${mode.title(_language.value)}] モード切替完了！制限速度: ${mode.defaultSpeedLimit} km/h"
        playVoice(base + 39, msg)
        // Recalculate route if destination exists: keep preview mode if not yet started!
        _destinationCoord.value?.let { dest ->
            val wasActivelyNav = _hasActiveNavigation.value && !_isRoutePreviewing.value
            startRouteToPlace(_destinationName.value, dest, isReroute = wasActivelyNav)
        }
    }

    fun toggleCameraMode() {
        _cameraMode.value = if (_cameraMode.value == NavigationCameraMode.HEADING_UP) {
            NavigationCameraMode.NORTH_UP
        } else {
            NavigationCameraMode.HEADING_UP
        }
        val camH = if (_cameraMode.value == NavigationCameraMode.HEADING_UP) _headingDegrees.value else 0.0
        _currentNavArrowBitmap.value = assetDecryptor.getRM500NavigationArrowFrame(
            selectedChar = _selectedCharacter.value,
            activeAllChar = _activeAllMemberChar.value,
            outfit = _arrowOutfit.value,
            travelMode = _travelMode.value,
            walkStep = walkStepFrame,
            headingDeg = _headingDegrees.value,
            cameraHeadingDeg = camH,
            isMoving = (_currentSpeedKmh.value > 2 || _isDemoSimulating.value)
        )
    }

    fun cycleNextArrowOutfit() {
        val all = RM500ArrowOutfit.values()
        _arrowOutfit.value = all[(_arrowOutfit.value.ordinal + 1) % all.size]
        triggerCharacterTap(null)
    }

    fun selectArrowOutfit(outfit: RM500ArrowOutfit) {
        _arrowOutfit.value = outfit
        triggerCharacterTap(null)
    }

    fun toggleCruiseMode() {
        _isCruiseModeActive.value = !_isCruiseModeActive.value
        if (_isCruiseModeActive.value) {
            _cruiseRemainingSeconds.value = _cruiseIntervalMinutes.value * 60
            playRandomCruiseVoice()
        }
    }

    fun setCruiseInterval(mins: Int) {
        _cruiseIntervalMinutes.value = mins
        _cruiseRemainingSeconds.value = mins * 60
    }

    private fun playRandomCruiseVoice() {
        val base = activeBaseId()
        val offsets = listOf(1, 5, 12, 28, 39, 67, 73, 84, 94)
        playVoice(base + offsets.random(), "🚗 巡航陪伴播报 · 注意保持安全车距哦♪")
    }

    fun triggerCharacterTap(member: CharacterFilter? = null, fromDesktopOverlay: Boolean = false) {
        _mascotAction.value = MascotActionState.SPECIAL
        val target = member ?: if (_selectedCharacter.value == CharacterFilter.ALL) _activeAllMemberChar.value else _selectedCharacter.value
        playMascotVoice(target, allowBackgroundOverlay = fromDesktopOverlay)
    }

    fun triggerDepartureGreeting() {
        _mascotAction.value = MascotActionState.SPECIAL
        val base = activeBaseId()
        val offsets = if (_selectedCharacter.value == CharacterFilter.ALL) listOf(135, 142) else listOf(39, 87, 94)
        val msg = when (_language.value) {
            AppLanguage.ZH_HANS -> "ルート案内を始めるよ！出発進行～！(开始路线引导，出发咯！)"
            AppLanguage.ZH_HANT -> "ルート案内を始めるよ！出発進行～！(開始路線引導，出發囉！)"
            AppLanguage.EN -> "Starting route guidance! Let's roll!"
        }
        playVoice(base + offsets.random(), msg)
    }

    fun triggerBanter() {
        _mascotAction.value = MascotActionState.SPECIAL
        val base = activeBaseId()
        val banterOffsets = listOf(67, 68, 69, 70, 73, 84, 85, 86, 87, 91, 94, 95, 115, 116, 118, 121, 132, 135, 140, 142, 143)
        val chosenId = if (Random.nextInt(5) == 0) (1112..1122).random() else (base + banterOffsets.random())
        val msg = when (_language.value) {
            AppLanguage.ZH_HANS -> "【放課後掛け合い】轻音部多人互动对话彩蛋♪"
            AppLanguage.ZH_HANT -> "【放課後掛け合い】輕音部多人互動對話彩蛋♪"
            AppLanguage.EN -> "[HTT Banter] K-ON! Multi-Character Dialogue Event ♪"
        }
        playVoice(chosenId, msg)
    }

    fun triggerTeaTimeReminder(fromDesktopOverlay: Boolean = false) {
        _mascotAction.value = MascotActionState.TEA_CAKE
        val msg = when (_language.value) {
            AppLanguage.ZH_HANS -> "🍰 疲れてるなら休憩しよう♪ (放课后下午茶时间，吃块蛋糕休息一下吧！)"
            AppLanguage.ZH_HANT -> "🍰 疲れてるなら休憩しよう♪ (放學後下午茶時間，吃塊蛋糕休息一下吧！)"
            AppLanguage.EN -> "🍰 Tired from driving? Let's take a Tea & Cake break ♪"
        }
        if (_navVoiceLanguage.value != NavVoiceLanguage.JAPANESE) {
            val spk = activeClonedSpeaker()
            if (playVoicePackEvent("greet_afternoon_tea", character = spk, bubbleText = msg, fallbackToMascot = false)) {
                return
            }
            playMascotVoice(spk, allowBackgroundOverlay = fromDesktopOverlay)
            return
        }
        val base = activeBaseId()
        val offset = listOf(73, 121).random()
        playVoice(base + offset, msg)
    }

    fun triggerBirthdaySpecialVoice() {
        _mascotAction.value = MascotActionState.SPECIAL
        val chosenId = (1112..1122).random()
        val msg = when (_language.value) {
            AppLanguage.ZH_HANS -> "🎂 【RM-500HTT 生日与全员纪念特典】放课后茶会特别祝福原声♪"
            AppLanguage.ZH_HANT -> "🎂 【RM-500HTT 生日與全員紀念特典】放學後茶會特別祝福原聲♪"
            AppLanguage.EN -> "🎂 [RM-500HTT Special Event] K-ON! Birthday & Celebration Voice ♪"
        }
        playVoice(chosenId, msg)
    }

    fun triggerGPSSignalAlert() {
        val base = activeBaseId()
        val offset = if (_selectedCharacter.value == CharacterFilter.ALL) 140 else listOf(44, 92, 140).random()
        val msg = when (_language.value) {
            AppLanguage.ZH_HANS -> "📡 えっと、GPS信号が… (GPS信号状态播报，请检查卫星接收！)"
            AppLanguage.ZH_HANT -> "📡 えっと、GPS信号が… (GPS訊號狀態播報，請檢查衛星接收！)"
            AppLanguage.EN -> "📡 Checking GPS satellite signal reception...!"
        }
        playVoice(base + offset, msg)
    }

    fun triggerSpeedLimitPrompt() {
        val base = activeBaseId()
        val msg = "⚠️ 制限速度は ${_speedLimitKmh.value} km/h です！安全運転でいこう♪"
        playVoice(base + 42, msg)
    }

    fun toggleDemoSimulation() {
        if (_isDemoSimulating.value) stopDemoSimulation() else startDemoSimulation()
    }

    fun startDemoSimulation() {
        _isDemoSimulating.value = true
        _hasActiveNavigation.value = true
        if (_activeRoutePoints.value.isEmpty()) {
            val start = _userCoordinate.value
            val dest = LatLng(start.latitude + 0.015, start.longitude + 0.018)
            _destinationName.value = "模拟巡航路线"
            _destinationCoord.value = dest
            startRouteToPlace("模拟巡航路线", dest)
        }
        val simSpeed = when (_travelMode.value) {
            NavigationTravelMode.DRIVING -> 52
            NavigationTravelMode.EBIKE -> 18
            NavigationTravelMode.WALKING -> 5
            NavigationTravelMode.TRANSIT -> 34
        }
        _currentSpeedKmh.value = simSpeed
        if (_maxSpeedKmh.value < simSpeed) _maxSpeedKmh.value = simSpeed
        demoStepCounter = 0
    }

    fun stopDemoSimulation() {
        _isDemoSimulating.value = false
        _currentSpeedKmh.value = 0
        if (_destinationCoord.value == null || _destinationName.value == "模拟巡航路线") {
            _hasActiveNavigation.value = false
            _activeRoutePoints.value = emptyList()
            _routeTrafficSignalPoints.value = emptyList()
            _currentStepInstruction.value = "导航已结束 · 放课后茶会伴侣待机中"
        }
        stopAudio()
    }

    private fun advanceDemoSimulationStep() {
        demoStepCounter += 1
        val b = activeBaseId()
        val pts = _activeRoutePoints.value
        val mode = _travelMode.value
        val simSpeed = when (mode) {
            NavigationTravelMode.DRIVING -> Random.nextInt(44, 68)
            NavigationTravelMode.EBIKE -> Random.nextInt(15, 22)
            NavigationTravelMode.WALKING -> Random.nextInt(4, 6)
            NavigationTravelMode.TRANSIT -> Random.nextInt(24, 46)
        }
        _currentSpeedKmh.value = simSpeed
        if (simSpeed > _maxSpeedKmh.value) _maxSpeedKmh.value = simSpeed

        if (pts.size >= 2) {
            val totalSteps = 20
            val frac = (demoStepCounter.coerceAtMost(totalSteps)).toDouble() / totalSteps.toDouble()
            val idx = (frac * (pts.size - 1)).toInt().coerceIn(0, pts.lastIndex)
            val nextPt = pts[idx]
            val stepMeters = CoordinateConverter.distanceMeters(_userCoordinate.value, nextPt)
            _headingDegrees.value = CoordinateConverter.bearingDegrees(_userCoordinate.value, nextPt)
            _userCoordinate.value = nextPt
            _tripDistanceKm.value += (stepMeters / 1000.0).coerceAtLeast(0.05)
            updateAndroidNavigationProgress(nextPt)
            if (idx >= pts.lastIndex || !_hasActiveNavigation.value) {
                enqueueVoiceCombo(listOf(Pair(b + 37, "🎉 目的地周辺に到着したよ！"), Pair(b + 38, "✨ お疲れ様♪")))
                stopDemoSimulation()
            } else if (demoStepCounter % 4 == 1) {
                enqueueVoiceCombo(listOf(Pair(b + 13, "📍 およそ 300m先"), Pair(b + 18, "⬆️ そのまま道なりだよ！")))
            }
        } else {
            _tripDistanceKm.value += 0.12
            if (demoStepCounter % 4 == 0) {
                playVoice(b + 12, "📍 およそ 300m先 直進だよ♪")
            }
        }
    }

    private fun enqueueVoiceCombo(items: List<Pair<Int, String>>) {
        if (items.isEmpty()) return
        synchronized(voiceQueueLock) {
            voiceQueue.clear()
            for (i in 1 until items.size) voiceQueue.add(items[i])
        }
        playVoice(items[0].first, items[0].second, clearQueue = false)
    }

    fun activeBaseId(): Int {
        return if (_selectedCharacter.value == CharacterFilter.ALL) {
            CharacterFilter.fiveIndividuals.random().navBaseId
        } else {
            _selectedCharacter.value.navBaseId
        }
    }

    fun characterForVoiceId(id: Int): CharacterFilter = when (id) {
        in 157..300, in 877..923, 1112 -> CharacterFilter.YUI
        in 301..444, in 924..970, 1113 -> CharacterFilter.MIO
        in 445..588, in 971..1017, 1114 -> CharacterFilter.RITSU
        in 589..732, in 1018..1064, 1115 -> CharacterFilter.MUGI
        in 733..876, in 1065..1111, 1116 -> CharacterFilter.AZUSA
        else -> CharacterFilter.ALL
    }

    fun playVoice(id: Int, customQuote: String? = null, clearQueue: Boolean = true) {
        if (!isAppInForeground && !_hasActiveNavigation.value && !_isCruiseModeActive.value) return
        val safeId = if (id < 157) (157 + (id % 144)) else id
        val quoteText = customQuote ?: "放课后茶会原版导航语音播报中♪"
        if (clearQueue) {
            synchronized(voiceQueueLock) { voiceQueue.clear() }
        } else if (try { mediaPlayer?.isPlaying == true } catch (_: Exception) { false }) {
            synchronized(voiceQueueLock) {
                if (voiceQueue.size < 2) {
                    voiceQueue.add(Pair(safeId, quoteText))
                }
            }
            return
        }
        val spk = characterForVoiceId(safeId)
        if (spk != CharacterFilter.ALL) {
            _activeAllMemberChar.value = spk
            refreshThemeBackground()
        }
        val quote = customQuote ?: "放课后茶会原版导航语音播报中♪"
        _currentPlayingId.value = safeId
        _currentSpeechBubble.value = "[${spk.displayName(_language.value)}] $quote (#$safeId)"

        // 若用户选择了内置粤语/国语导航语音，优先使用离线 1250 条语音包自动识别播报
        if (_navVoiceLanguage.value != NavVoiceLanguage.JAPANESE) {
            val offset = if (safeId in 157..876) (safeId - 157) % 48 else -1
            val q = customQuote ?: ""
            val mappedKey = when {
                q.contains("学校") || q.contains("學校") -> "school_zone"
                q.contains("隧道") -> "tunnel_ahead"
                q.contains("收费站") || q.contains("收費站") -> "toll_station"
                q.contains("服务区") || q.contains("服務區") -> "service_area"
                q.contains("电子眼") || q.contains("測速") || q.contains("测速") -> "camera_ahead"
                q.contains("闯红灯") || q.contains("衝紅燈") -> "red_light_cam"
                q.contains("斑马线") || q.contains("斑馬線") || q.contains("行人") -> "pedestrian_cross"
                q.contains("停车") || q.contains("停車") || q.contains("泊车") -> "parking_found"
                q.contains("疲劳") || q.contains("疲勞") || q.contains("休息") -> "fatigue_2h"
                q.contains("信号弱") || q.contains("訊號弱") -> "gps_weak"
                q.contains("信号恢复") || q.contains("訊號恢復") -> "gps_recovered"
                q.contains("拥堵") || q.contains("塞车") || q.contains("塞車") -> "traffic_jam"
                q.contains("大雨") || q.contains("暴雨") -> "weather_heavy_rain"
                q.contains("下雨") || q.contains("雨天") -> "weather_rain"
                q.contains("起雾") || q.contains("大雾") -> "weather_fog"
                q.contains("早安") || q.contains("早上好") -> "greet_morning"
                q.contains("中午") || q.contains("午安") -> "greet_noon"
                q.contains("下午茶") -> "greet_afternoon_tea"
                q.contains("晚上好") || q.contains("傍晚") -> "greet_evening"
                q.contains("深夜") || q.contains("夜宵") -> "greet_late_night"
                q.contains("下车") || q.contains("落車") -> "prepare_alight"
                q.contains("换乘") || q.contains("轉車") -> "transit_metro_transfer"
                q.contains("生日") -> "birthday_wish"
                q.contains("掛け合い") || q.contains("互动") || q.contains("互動") || q.contains("彩蛋") || q.contains("巡航陪伴") || q.contains("安全车距") -> listOf("encourage_1", "encourage_2", "mascot_tap_1", "mascot_tap_2", "mascot_tap_3").random()
                q.contains("GPS") || q.contains("信号") || q.contains("訊號") -> "gps_weak"
                q.contains("休憩") || q.contains("蛋糕") -> "greet_afternoon_tea"
                q.contains("モード切替") -> "start_trip"
                q.contains("制限速度") -> "speed_warn"
                offset == 43 || q.contains("偏离") || q.contains("走偏") || q.contains("重新规划") -> "reroute"
                offset == 37 || offset == 38 || q.contains("到达") || q.contains("抵達") -> "arrived_dest"
                offset == 39 || q.contains("出发") || q.contains("出發") -> "start_trip"
                offset == 42 || offset == 47 || q.contains("限速") || q.contains("超速") -> "speed_warn"
                offset == 18 || q.contains("红绿灯") || q.contains("紅綠燈") -> "red_light"
                offset == 21 || q.contains("调头") || q.contains("掉头") -> "turn_uturn"
                offset == 32 -> "turn_left"
                offset == 33 -> "turn_right"
                offset == 34 -> "go_straight"
                else -> null
            }
            if (mappedKey != null) {
                val targetSpk = if (spk != CharacterFilter.ALL) spk else activeClonedSpeaker()
                if (playVoicePackEvent(mappedKey, character = targetSpk, bubbleText = quoteText, fallbackToMascot = false)) {
                    return
                }
            }
        }

        // 中文导航转弯/偏航/到达指令优先用已配置的云端 CosyVoice2 / Sherpa 轻音语音清晰读出
        val rawCustom = customQuote
        val isCnNavPrompt = rawCustom != null && (
            rawCustom.contains("前方") || rawCustom.contains("右转") || rawCustom.contains("左转") ||
            rawCustom.contains("调头") || rawCustom.contains("偏离") || rawCustom.contains("到达") ||
            rawCustom.contains("红绿灯")
        )
        val llm = try { HTTNaviApp.instance.localLLMManager } catch (_: Exception) { null }
        if (isCnNavPrompt && rawCustom != null && llm != null && (llm.effectiveCloudTtsEndpoint().isNotBlank() || llm.activeVoicePackName.value.isNotBlank())) {
            val cleanText = rawCustom.replace(Regex("[📍↪️🎉🔄🚦✨]"), "").trim()
            llm.speakPartyLine(cleanText)
            return
        }

        val audioBytes = assetDecryptor.decryptVoiceChunk(safeId)
        if (audioBytes != null) {
            playAudioData(audioBytes)
        } else if (isCnNavPrompt && rawCustom != null && llm != null) {
            llm.speakPartyLine(rawCustom.replace(Regex("[📍↪️🎉🔄🚦✨]"), "").trim())
        }
    }

    fun playMascotVoice(character: CharacterFilter? = null, allowBackgroundOverlay: Boolean = false) {
        if (!allowBackgroundOverlay && !isAppInForeground && !_hasActiveNavigation.value && !_isCruiseModeActive.value) return
        synchronized(voiceQueueLock) { voiceQueue.clear() }
        val target = character ?: if (_selectedCharacter.value == CharacterFilter.ALL) _activeAllMemberChar.value else _selectedCharacter.value
        val activeVoiceLang = _navVoiceLanguage.value

        // 自动识别当前语音包语种：切换粤语/国语时，立即停止任何旧日语播放并路由至 zh/ 或 yue/ 克隆语音包！
        if (activeVoiceLang != NavVoiceLanguage.JAPANESE) {
            audioPlaySeq.incrementAndGet()
            try { mediaPlayer?.stop() } catch (_: Exception) {}
            try { mediaPlayer?.release() } catch (_: Exception) {}
            mediaPlayer = null
            val spk = if (target == CharacterFilter.ALL) CharacterFilter.fiveIndividuals.random() else target
            val mascotKeys = listOf(
                "mascot_tap_1", "mascot_tap_2", "mascot_tap_3",
                "encourage_1", "encourage_2",
                "greet_morning", "greet_afternoon_tea", "start_trip"
            ).shuffled()
            for (chosenKey in mascotKeys) {
                val ok = KOnVoiceStitcher.playEvent(
                    context = context,
                    lang = activeVoiceLang.code,
                    charId = spk.id,
                    eventKey = chosenKey,
                    allowVariant = true
                ) {
                    _isPlaying.value = false
                }
                if (ok) {
                    _activeAllMemberChar.value = spk
                    refreshThemeBackground()
                    _isPlaying.value = true
                    val langTag = activeVoiceLang.shortLabel(_language.value)
                    val zhQuote = when (spk) {
                        CharacterFilter.YUI -> if (activeVoiceLang == NavVoiceLanguage.CANTONESE) "嗯哒♪ 今日都要开开心心一齐出发呀！" else "嗯哒♪ 今天也要开开心心一起出发哦！"
                        CharacterFilter.MIO -> if (activeVoiceLang == NavVoiceLanguage.CANTONESE) "唔好突然笃我啦…注意安全驾驶啊！" else "别突然戳我啦…要注意安全驾驶哦！"
                        CharacterFilter.RITSU -> if (activeVoiceLang == NavVoiceLanguage.CANTONESE) "好耶！充满干劲咁出发啦～！" else "好耶！元气满满地出发吧～！"
                        CharacterFilter.MUGI -> if (activeVoiceLang == NavVoiceLanguage.CANTONESE) "呵呵，我已经准备咗红茶同蛋糕啦♪" else "呵呵，已经准备好红茶和蛋糕了哦♪"
                        else -> if (activeVoiceLang == NavVoiceLanguage.CANTONESE) "前辈！要专心睇住前面路况啊！" else "前辈！要认真看前方路况哦！"
                    }
                    _currentSpeechBubble.value = "[${spk.displayName(_language.value)} · $langTag] $zhQuote"
                    return
                }
            }
            // If ZH/YUE is active, do NOT silently revert to Japanese original voice!
            _currentSpeechBubble.value = "[${spk.displayName(_language.value)} · ${activeVoiceLang.shortLabel(_language.value)}] 正在准备${activeVoiceLang.shortLabel(_language.value)}桌宠语音包♪"
            Thread { KOnVoiceStitcher.ensureBuiltInVoicePackExtracted(context, activeVoiceLang.code, force = true) }.start()
            return
        }

        val entries = if (target == CharacterFilter.ALL) {
            assetDecryptor.mascotVoiceEntries
        } else {
            assetDecryptor.mascotVoiceEntries.filter { it.charId == target.charId }
        }

        if (entries.isEmpty()) {
            playVoice(target.navBaseId + 39)
            return
        }
        val chosen = entries.random()
        val audioBytes = assetDecryptor.decryptMascotVoice(chosen) ?: return
        val speakerChar = CharacterFilter.fiveIndividuals.find { it.charId == chosen.charId } ?: CharacterFilter.YUI
        _activeAllMemberChar.value = speakerChar
        refreshThemeBackground()

        val quote = when (chosen.charId) {
            1 -> "うんたん♪ 今日も楽しくドライブしようね！(平泽唯桌宠原声)"
            2 -> "もう、急に触るなよ…安全運転で行こう！(秋山澪桌宠原声)"
            3 -> "よっしゃー！ノリノリで出発だぜ～！(田井中律桌宠原声)"
            4 -> "ふふっ、紅茶とケーキを用意しましたよ♪ (琴吹紬桌宠原声)"
            else -> "先輩！ちゃんと前を見て運転してくださいね！(中野梓桌宠原声)"
        }
        _currentSpeechBubble.value = "[${speakerChar.displayName(_language.value)}] $quote"
        playAudioData(audioBytes)
    }

    fun stopAudio() {
        audioPlaySeq.incrementAndGet()
        synchronized(voiceQueueLock) { voiceQueue.clear() }
        KOnVoiceStitcher.stop()
        val stopWork = Runnable {
            try { mediaPlayer?.stop() } catch (_: Exception) {}
            try { mediaPlayer?.release() } catch (_: Exception) {}
            mediaPlayer = null
            _isPlaying.value = false
            _currentPlayingId.value = null
            abandonAudioFocus()
            AudioFocusCoordinator.releaseDuck("nav_voice")
        }
        if (Looper.myLooper() == Looper.getMainLooper()) {
            stopWork.run()
        } else {
            mainHandler.post(stopWork)
        }
    }

    private fun buildCaptureSafeSpeechAttributes(): AudioAttributes {
        val builder = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            builder.setAllowedCapturePolicy(AudioAttributes.ALLOW_CAPTURE_BY_ALL)
        }
        return builder.build()
    }

    private fun playAudioData(audioBytes: ByteArray) {
        val mySeq = audioPlaySeq.incrementAndGet()
        KOnVoiceStitcher.stop()
        mainHandler.post {
            if (mySeq != audioPlaySeq.get()) return@post
            try {
                requestAudioFocus()
                AudioFocusCoordinator.acquireDuck("nav_voice")

                context.cacheDir.listFiles { _, name -> name.startsWith("htt_voice_") }?.forEach { if (System.currentTimeMillis() - it.lastModified() > 30000L) it.delete() }
                val tempFile = File.createTempFile("htt_voice_", ".mp3", context.cacheDir)
                FileOutputStream(tempFile).use { it.write(audioBytes) }

                try { mediaPlayer?.stop() } catch (_: Exception) {}
                try { mediaPlayer?.release() } catch (_: Exception) {}
                mediaPlayer = MediaPlayer().apply {
                    setDataSource(tempFile.absolutePath)
                    setAudioAttributes(buildCaptureSafeSpeechAttributes())
                    setOnCompletionListener { player ->
                        try { tempFile.delete() } catch (_: Exception) {}
                        try { player.release() } catch (_: Exception) {}
                        if (mediaPlayer === player) mediaPlayer = null
                        val next = synchronized(voiceQueueLock) {
                            if (voiceQueue.isNotEmpty()) voiceQueue.removeAt(0) else null
                        }
                        if (next != null && mySeq == audioPlaySeq.get()) {
                            playVoice(next.first, next.second, clearQueue = false)
                        } else {
                            _isPlaying.value = false
                            _currentPlayingId.value = null
                            abandonAudioFocus()
                            AudioFocusCoordinator.releaseDuck("nav_voice")
                        }
                    }
                    setOnErrorListener { player, _, _ ->
                        try { tempFile.delete() } catch (_: Exception) {}
                        try { player.release() } catch (_: Exception) {}
                        if (mediaPlayer === player) mediaPlayer = null
                        _isPlaying.value = false
                        abandonAudioFocus()
                        AudioFocusCoordinator.releaseDuck("nav_voice")
                        true
                    }
                    prepare()
                    start()
                }
                _isPlaying.value = true
            } catch (e: Exception) {
                Log.e(TAG, "Error playing voice audio", e)
                _isPlaying.value = false
                abandonAudioFocus()
                AudioFocusCoordinator.releaseDuck("nav_voice")
            }
        }
    }

    private fun requestAudioFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            abandonAudioFocus()
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(buildCaptureSafeSpeechAttributes())
                .build()
            activeAudioFocusRequest = req
            audioManager.requestAudioFocus(req)
        }
    }

    private fun abandonAudioFocus() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            activeAudioFocusRequest?.let { req ->
                runCatching { audioManager.abandonAudioFocusRequest(req) }
            }
            activeAudioFocusRequest = null
        }
    }
}
