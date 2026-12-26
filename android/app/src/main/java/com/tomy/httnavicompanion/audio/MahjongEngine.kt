package com.tomy.httnavicompanion.audio

import android.annotation.SuppressLint
import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

enum class MahjongSuit(val code: String, val unit: String, val sortOrder: Int) {
    ZHONG("Z", "中", 0),
    WAN("W", "万", 1),
    TIAO("T", "条", 2),
    TONG("D", "筒", 3),
    HONOR("H", "字", 4);

    companion object {
        fun fromCode(code: String): MahjongSuit = values().firstOrNull { it.code == code } ?: WAN
    }
}

data class MahjongTile(
    val id: String,
    val suit: MahjongSuit,
    val rank: Int
) {
    val isLaizi: Boolean get() = suit == MahjongSuit.ZHONG
    val typeKey: Int
        get() = when (suit) {
            MahjongSuit.WAN -> rank - 1
            MahjongSuit.TIAO -> 9 + (rank - 1)
            MahjongSuit.TONG -> 18 + (rank - 1)
            MahjongSuit.HONOR -> 27 + (rank - 1)
            MahjongSuit.ZHONG -> 33
        }
    val shortLabel: String
        get() {
            if (suit == MahjongSuit.ZHONG) return "中"
            if (suit == MahjongSuit.HONOR) {
                val honors = listOf("", "东", "南", "西", "北", "发", "白")
                return if (rank in 1..6) honors[rank] else "字"
            }
            val nums = listOf("", "一", "二", "三", "四", "五", "六", "七", "八", "九")
            return if (suit == MahjongSuit.WAN && rank in 1..9) nums[rank] else rank.toString()
        }
    val fullName: String get() = when (suit) {
        MahjongSuit.ZHONG -> "红中"
        MahjongSuit.HONOR -> shortLabel
        else -> "$rank${suit.unit}"
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("suit", suit.code)
        put("rank", rank)
    }

    companion object {
        fun fromJson(obj: JSONObject): MahjongTile = MahjongTile(
            id = obj.optString("id"),
            suit = MahjongSuit.fromCode(obj.optString("suit", "W")),
            rank = obj.optInt("rank", 1)
        )
    }
}

enum class MahjongMeldKind(val label: String) {
    PONG("碰"),
    EXPOSED_KONG("明杠"),
    CONCEALED_KONG("暗杠");

    companion object {
        fun fromLabel(lbl: String): MahjongMeldKind = values().firstOrNull { it.label == lbl } ?: PONG
    }
}

data class MahjongMeld(
    val id: String,
    val kind: MahjongMeldKind,
    val tile: MahjongTile
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("kind", kind.label)
        put("tile", tile.toJson())
    }

    companion object {
        fun fromJson(obj: JSONObject): MahjongMeld = MahjongMeld(
            id = obj.optString("id", UUID.randomUUID().toString()),
            kind = MahjongMeldKind.fromLabel(obj.optString("kind", "碰")),
            tile = MahjongTile.fromJson(obj.optJSONObject("tile") ?: JSONObject())
        )
    }
}

data class MahjongSeat(
    val id: Int,
    val name: String,
    val character: CharacterFilter,
    val isAI: Boolean,
    val peerDisplayName: String,
    val hand: List<MahjongTile> = emptyList(),
    val melds: List<MahjongMeld> = emptyList(),
    val discards: List<MahjongTile> = emptyList(),
    val score: Int = 1000,
    val isDealer: Boolean = false,
    val lastActionText: String = "",
    val qqCoins: Int? = null,
    val sessionCoinDelta: Int = 0,
    val lastRoundCoinDelta: Int = 0,
    val isReady: Boolean = isAI
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("name", name)
        put("characterId", character.charId)
        put("isAI", isAI)
        put("peerDisplayName", peerDisplayName)
        put("hand", JSONArray().apply { hand.forEach { put(it.toJson()) } })
        put("melds", JSONArray().apply { melds.forEach { put(it.toJson()) } })
        put("discards", JSONArray().apply { discards.forEach { put(it.toJson()) } })
        put("score", score)
        put("isDealer", isDealer)
        put("lastActionText", lastActionText)
        if (qqCoins != null) put("qqCoins", qqCoins)
        put("sessionCoinDelta", sessionCoinDelta)
        put("lastRoundCoinDelta", lastRoundCoinDelta)
        put("isReady", isReady)
    }

    companion object {
        fun fromJson(obj: JSONObject): MahjongSeat {
            val cid = obj.optInt("characterId", 1)
            val ch = CharacterFilter.fiveIndividuals.firstOrNull { it.charId == cid } ?: CharacterFilter.YUI
            val hArr = obj.optJSONArray("hand") ?: JSONArray()
            val mArr = obj.optJSONArray("melds") ?: JSONArray()
            val dArr = obj.optJSONArray("discards") ?: JSONArray()
            val qqCoins = if (obj.has("qqCoins") && !obj.isNull("qqCoins")) obj.optInt("qqCoins") else null
            val isAI = obj.optBoolean("isAI", false)
            return MahjongSeat(
                id = obj.optInt("id", 0),
                name = obj.optString("name", "玩家"),
                character = ch,
                isAI = isAI,
                peerDisplayName = obj.optString("peerDisplayName", ""),
                hand = (0 until hArr.length()).map { MahjongTile.fromJson(hArr.getJSONObject(it)) },
                melds = (0 until mArr.length()).map { MahjongMeld.fromJson(mArr.getJSONObject(it)) },
                discards = (0 until dArr.length()).map { MahjongTile.fromJson(dArr.getJSONObject(it)) },
                score = obj.optInt("score", 1000),
                isDealer = obj.optBoolean("isDealer", false),
                lastActionText = obj.optString("lastActionText", ""),
                qqCoins = qqCoins,
                sessionCoinDelta = obj.optInt("sessionCoinDelta", 0),
                lastRoundCoinDelta = obj.optInt("lastRoundCoinDelta", 0),
                isReady = obj.optBoolean("isReady", isAI)
            )
        }
    }
}

enum class MahjongGamePhase(val wire: String) {
    LOBBY("lobby"),
    PLAYING("playing"),
    CLAIM_WINDOW("claimWindow"),
    ROUND_OVER("roundOver"),
    MATCH_OVER("roundOver")
}

data class MahjongPendingClaim(
    val discarderSeat: Int,
    val tile: MahjongTile,
    val eligibleHuSeats: List<Int>,
    val eligibleKongSeats: List<Int>,
    val eligiblePongSeats: List<Int>,
    val passedSeats: List<Int>
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("discarderSeat", discarderSeat)
        put("tile", tile.toJson())
        put("eligibleHuSeats", JSONArray(eligibleHuSeats))
        put("eligibleKongSeats", JSONArray(eligibleKongSeats))
        put("eligiblePongSeats", JSONArray(eligiblePongSeats))
        put("passedSeats", JSONArray(passedSeats))
    }

    companion object {
        private fun arrToInts(a: JSONArray?): List<Int> =
            if (a == null) emptyList() else (0 until a.length()).map { a.getInt(it) }

        fun fromJson(obj: JSONObject?): MahjongPendingClaim? {
            if (obj == null) return null
            return MahjongPendingClaim(
                discarderSeat = obj.optInt("discarderSeat", 0),
                tile = MahjongTile.fromJson(obj.optJSONObject("tile") ?: return null),
                eligibleHuSeats = arrToInts(obj.optJSONArray("eligibleHuSeats")),
                eligibleKongSeats = arrToInts(obj.optJSONArray("eligibleKongSeats")),
                eligiblePongSeats = arrToInts(obj.optJSONArray("eligiblePongSeats")),
                passedSeats = arrToInts(obj.optJSONArray("passedSeats"))
            )
        }
    }
}

object MahjongEvaluator {
    fun sortHand(tiles: List<MahjongTile>): List<MahjongTile> =
        tiles.sortedWith(compareBy<MahjongTile> { it.suit.sortOrder }.thenBy { it.rank }.thenBy { it.id })

    fun canWin(hand: List<MahjongTile>, meldsCount: Int, extraTile: MahjongTile? = null): Boolean {
        val all = if (extraTile != null) hand + extraTile else hand
        if (all.size != 14 - meldsCount * 3) return false
        val counts = IntArray(33)
        var laizi = 0
        for (t in all) {
            if (t.isLaizi) laizi += 1 else if (t.typeKey in 0 until 33) counts[t.typeKey] += 1
        }
        if (laizi >= 4) return true
        if (meldsCount == 0 && all.size == 14) {
            var singles = 0
            for (c in counts) if (c % 2 == 1) singles += 1
            if (laizi >= singles && (laizi - singles) % 2 == 0) return true
        }
        if (laizi >= 2 && canFormMelds(counts, laizi - 2)) return true
        if (laizi >= 1) {
            for (i in 0 until 33) {
                if (counts[i] >= 1) {
                    counts[i] -= 1
                    val ok = canFormMelds(counts, laizi - 1)
                    counts[i] += 1
                    if (ok) return true
                }
            }
        }
        for (i in 0 until 33) {
            if (counts[i] >= 2) {
                counts[i] -= 2
                val ok = canFormMelds(counts, laizi)
                counts[i] += 2
                if (ok) return true
            }
        }
        return false
    }

    private fun canFormMelds(counts: IntArray, laizi: Int): Boolean {
        val firstIdx = counts.indexOfFirst { it > 0 }
        if (firstIdx < 0) return laizi % 3 == 0
        val c = counts[firstIdx]

        // 1. Triplet (independent branches so 3/4-of-a-kind can also split with Laizi)
        if (c >= 3) {
            counts[firstIdx] -= 3
            val ok = canFormMelds(counts, laizi)
            counts[firstIdx] += 3
            if (ok) return true
        }
        if (c >= 2 && laizi >= 1) {
            counts[firstIdx] -= 2
            val ok = canFormMelds(counts, laizi - 1)
            counts[firstIdx] += 2
            if (ok) return true
        }
        if (c >= 1 && laizi >= 2) {
            counts[firstIdx] -= 1
            val ok = canFormMelds(counts, laizi - 2)
            counts[firstIdx] += 1
            if (ok) return true
        }

        // 2. Sequence across all 3 windows containing firstIdx
        if (firstIdx < 27) {
            val suitBase = (firstIdx / 9) * 9
            for (start in (firstIdx - 2)..firstIdx) {
                if (start >= suitBase && start + 2 <= suitBase + 8) {
                    var need = 0
                    val used = IntArray(3)
                    var usedCnt = 0
                    for (k in start..(start + 2)) {
                        if (counts[k] > 0) {
                            counts[k]--
                            used[usedCnt++] = k
                        } else {
                            need++
                        }
                    }
                    val ok = laizi >= need && canFormMelds(counts, laizi - need)
                    for (u in 0 until usedCnt) counts[used[u]]++
                    if (ok) return true
                }
            }
        }
        return false
    }

    fun readyTiles(hand: List<MahjongTile>, meldsCount: Int): List<MahjongTile> {
        if (hand.size != 13 - meldsCount * 3) return emptyList()
        val res = mutableListOf<MahjongTile>()
        for (s in listOf(MahjongSuit.WAN, MahjongSuit.TIAO, MahjongSuit.TONG)) {
            for (r in 1..9) {
                val cand = MahjongTile("ting_${s.code}_$r", s, r)
                if (canWin(hand, meldsCount, cand)) res.add(cand)
            }
        }
        for (r in 1..6) {
            val cand = MahjongTile("ting_H_$r", MahjongSuit.HONOR, r)
            if (canWin(hand, meldsCount, cand)) res.add(cand)
        }
        val z = MahjongTile("ting_Z_0", MahjongSuit.ZHONG, 0)
        if (canWin(hand, meldsCount, z)) res.add(z)
        return res
    }

    fun bestAIDiscard(hand: List<MahjongTile>, meldsCount: Int = 0, difficulty: MahjongAIDifficulty = MahjongAIDifficulty.STANDARD): MahjongTile {
        val nonLaizi = hand.filter { !it.isLaizi }
        if (nonLaizi.isEmpty()) return hand.last()
        val counts = IntArray(33)
        nonLaizi.forEach { if (it.typeKey in 0 until 33) counts[it.typeKey] += 1 }
        if (difficulty == MahjongAIDifficulty.MASTER) {
            var bestMasterTile: MahjongTile? = null
            var bestReadyCount = 0
            for (idx in hand.indices) {
                val cand = hand[idx]
                if (cand.isLaizi) continue
                val rem = hand.toMutableList().apply { removeAt(idx) }
                val ready = readyTiles(rem, meldsCount)
                if (ready.size > bestReadyCount) {
                    bestReadyCount = ready.size
                    bestMasterTile = cand
                }
            }
            if (bestMasterTile != null) return bestMasterTile
        }
        var best = nonLaizi[0]
        var lowest = Int.MAX_VALUE
        for (t in nonLaizi) {
            val k = t.typeKey
            var score = (counts[k] - 1) * (if (difficulty == MahjongAIDifficulty.MASTER) 18 else 14)
            if (difficulty == MahjongAIDifficulty.MASTER && counts[k] >= 3) score += 16
            if (k < 27) {
                val pos = k % 9
                if (pos > 0 && counts[k - 1] > 0) score += (if (difficulty == MahjongAIDifficulty.MASTER) 10 else 7)
                if (pos < 8 && counts[k + 1] > 0) score += (if (difficulty == MahjongAIDifficulty.MASTER) 10 else 7)
                if (pos > 1 && counts[k - 2] > 0) score += 3
                if (pos < 7 && counts[k + 2] > 0) score += 3
                if (pos == 0 || pos == 8) score -= (if (difficulty == MahjongAIDifficulty.MASTER) 4 else 2)
            } else {
                score -= (if (difficulty == MahjongAIDifficulty.MASTER) 5 else 3)
            }
            if (difficulty == MahjongAIDifficulty.CASUAL) score += (-4..6).random()
            if (score < lowest) {
                lowest = score
                best = t
            }
        }
        return best
    }
}

enum class MahjongAIDifficulty(val label: String) {
    CASUAL("休闲 AI"),
    STANDARD("标准 AI"),
    MASTER("大师 AI")
}

data class MahjongClaimEvent(
    val id: String,
    val seatIndex: Int,
    val seatName: String,
    val character: CharacterFilter,
    val actionLabel: String,
    val tile: MahjongTile
)

class MahjongEngine(private val context: Context, private val audioMgr: AudioPlayerManager) {
    private val TAG = "MahjongEngine"
    private val mainHandler = Handler(Looper.getMainLooper())
    private val tcpPort = 47791
    private val udpPort = 47792

    private val _networkMode = MutableStateFlow(DoudizhuNetworkMode.FACE_TO_FACE_P2P)
    val networkMode: StateFlow<DoudizhuNetworkMode> = _networkMode

    private val _serverUrl = MutableStateFlow(com.tomy.httnavicompanion.data.ServerConfig.savedGameWsUrl(context))
    val serverUrl: StateFlow<String> = _serverUrl

    private val _directConnectIp = MutableStateFlow("")
    val directConnectIp: StateFlow<String> = _directConnectIp

    private val _localIpAddress = MutableStateFlow("127.0.0.1")
    val localIpAddress: StateFlow<String> = _localIpAddress

    private val _roomCode = MutableStateFlow("")
    val roomCode: StateFlow<String> = _roomCode

    private val _myNickname = MutableStateFlow(Build.MODEL.ifBlank { "轻音雀友" })
    val myNickname: StateFlow<String> = _myNickname

    private val _myChar = MutableStateFlow(CharacterFilter.YUI)
    val myChar: StateFlow<CharacterFilter> = _myChar

    private val _isHostingRoom = MutableStateFlow(false)
    val isHostingRoom: StateFlow<Boolean> = _isHostingRoom

    private val _isScanningRooms = MutableStateFlow(false)
    val isScanningRooms: StateFlow<Boolean> = _isScanningRooms

    private val _isServerConnected = MutableStateFlow(false)
    val isServerConnected: StateFlow<Boolean> = _isServerConnected

    private val _isRoomAuthority = MutableStateFlow(true)
    val isRoomAuthority: StateFlow<Boolean> = _isRoomAuthority
    private val isRoomAuthorityVal: Boolean get() = _isRoomAuthority.value

    private val _discoveredRooms = MutableStateFlow<List<DiscoveredP2PRoom>>(emptyList())
    val discoveredRooms: StateFlow<List<DiscoveredP2PRoom>> = _discoveredRooms

    private val _connectedPeerNames = MutableStateFlow<List<String>>(emptyList())
    val connectedPeerNames: StateFlow<List<String>> = _connectedPeerNames

    private val _aiDifficulty = MutableStateFlow(MahjongAIDifficulty.STANDARD)
    val aiDifficulty: StateFlow<MahjongAIDifficulty> = _aiDifficulty
    fun setAiDifficulty(d: MahjongAIDifficulty) { _aiDifficulty.value = d }

    private val _lastClaimEvent = MutableStateFlow<MahjongClaimEvent?>(null)
    val lastClaimEvent: StateFlow<MahjongClaimEvent?> = _lastClaimEvent

    private val _activeDiscardFlight = MutableStateFlow<MahjongClaimEvent?>(null)
    val activeDiscardFlight: StateFlow<MahjongClaimEvent?> = _activeDiscardFlight

    private val _horseTiles = MutableStateFlow<List<MahjongTile>>(emptyList())
    val horseTiles: StateFlow<List<MahjongTile>> = _horseTiles

    private val _hitHorseIds = MutableStateFlow<Set<String>>(emptySet())
    val hitHorseIds: StateFlow<Set<String>> = _hitHorseIds

    private val _lastWinScoreDelta = MutableStateFlow(0)
    val lastWinScoreDelta: StateFlow<Int> = _lastWinScoreDelta

    private val _lastWinMultiplier = MutableStateFlow(1)
    val lastWinMultiplier: StateFlow<Int> = _lastWinMultiplier

    private val _lastWinHasRedDragon = MutableStateFlow(true)
    val lastWinHasRedDragon: StateFlow<Boolean> = _lastWinHasRedDragon

    private fun triggerClaimEvent(seatIdx: Int, actionLabel: String, tile: MahjongTile) {
        val seat = _seats.value.getOrNull(seatIdx) ?: return
        val ev = MahjongClaimEvent(UUID.randomUUID().toString(), seatIdx, seat.name, seat.character, actionLabel, tile)
        _lastClaimEvent.value = ev
        mainHandler.postDelayed({
            if (_lastClaimEvent.value?.id == ev.id) {
                _lastClaimEvent.value = null
            }
        }, 1850L)
    }

    private fun triggerDiscardFlight(seatIdx: Int, tile: MahjongTile) {
        val seat = _seats.value.getOrNull(seatIdx) ?: return
        val ev = MahjongClaimEvent(UUID.randomUUID().toString(), seatIdx, seat.name, seat.character, "打出", tile)
        _activeDiscardFlight.value = ev
        mainHandler.postDelayed({
            if (_activeDiscardFlight.value?.id == ev.id) {
                _activeDiscardFlight.value = null
            }
        }, 520L)
    }

    private val _totalRounds = MutableStateFlow(3)
    val totalRounds: StateFlow<Int> = _totalRounds

    private val _myReady = MutableStateFlow(false)
    val myReady: StateFlow<Boolean> = _myReady

    private val _currentRound = MutableStateFlow(1)
    val currentRound: StateFlow<Int> = _currentRound

    private val _ante = MutableStateFlow(QQCoinBinder.normalizeAnte(QQCoinBinder.coinAnte.value)) // 1, 3, 5 金币
    val ante: StateFlow<Int> = _ante

    private val _baseScore = MutableStateFlow(_ante.value)
    val baseScore: StateFlow<Int> = _baseScore

    private val _maxMultiplier = MutableStateFlow(32) // 8, 16, 32, 64, 0=不封顶
    val maxMultiplier: StateFlow<Int> = _maxMultiplier
    val capMultiplier: StateFlow<Int> get() = _maxMultiplier

    private val _turnTimeLimit = MutableStateFlow(25)
    val turnTimeLimit: StateFlow<Int> = _turnTimeLimit

    private val _turnRemainingSeconds = MutableStateFlow(20)
    val turnRemainingSeconds: StateFlow<Int> = _turnRemainingSeconds

    private val _statusBanner = MutableStateFlow("欢迎来到广东红中麻将！红中为赖子，不能吃，可碰杠胡")
    val statusBanner: StateFlow<String> = _statusBanner

    private val _phase = MutableStateFlow(MahjongGamePhase.LOBBY)
    val phase: StateFlow<MahjongGamePhase> = _phase

    private val _seats = MutableStateFlow<List<MahjongSeat>>(emptyList())
    val seats: StateFlow<List<MahjongSeat>> = _seats

    private val _mySeatIndex = MutableStateFlow(0)
    val mySeatIndex: StateFlow<Int> = _mySeatIndex

    private val _wallCount = MutableStateFlow(0)
    val wallCount: StateFlow<Int> = _wallCount

    private val _currentTurnSeat = MutableStateFlow(0)
    val currentTurnSeat: StateFlow<Int> = _currentTurnSeat

    private val _selectedTileId = MutableStateFlow<String?>(null)
    val selectedTileId: StateFlow<String?> = _selectedTileId

    private val _drawnTileId = MutableStateFlow<String?>(null)
    val drawnTileId: StateFlow<String?> = _drawnTileId

    private val _pendingClaim = MutableStateFlow<MahjongPendingClaim?>(null)
    val pendingClaim: StateFlow<MahjongPendingClaim?> = _pendingClaim

    private val _winnerSeat = MutableStateFlow<Int?>(null)
    val winnerSeat: StateFlow<Int?> = _winnerSeat

    private val _winReason = MutableStateFlow("")
    val winReason: StateFlow<String> = _winReason

    private val deviceShortTag: String by lazy {
        val prefs = context.getSharedPreferences("kon_mj_prefs", Context.MODE_PRIVATE)
        val saved = prefs.getString("device_tag", null)
        if (!saved.isNullOrBlank()) saved else {
            val g = (100..999).random().toString()
            prefs.edit().putString("device_tag", g).apply()
            g
        }
    }
    private fun cleanNickname(): String = _myNickname.value.trim().ifBlank { "轻音雀友" }
    private fun myPeerKey(): String = "${cleanNickname()}#$deviceShortTag"
    private fun cleanPeerLabel(raw: String): String {
        val idx = raw.lastIndexOf("#")
        return if (idx > 0) raw.substring(0, idx).trim().ifBlank { raw } else raw
    }
    private fun wireRoomCode(): String {
        val c = _roomCode.value.trim()
        return if (c.isEmpty()) "" else "MJ_$c"
    }

    private var activeConnectedRoomCode = ""
    private var lastHitMaCount = 0
    private var lastKongFromSeat = -1
    private val peerCharMap = mutableMapOf<String, CharacterFilter>()
    private val orderedRoomPeers = mutableListOf<Pair<String, Int>>()
    private val wall = mutableListOf<MahjongTile>()

    private interface PeerChannel {
        fun sendJson(raw: String)
        fun close()
    }
    private val activeChannels = CopyOnWriteArrayList<PeerChannel>()
    private var tcpServerSocket: ServerSocket? = null
    private var clientSocket: Socket? = null
    private var udpSocket: DatagramSocket? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    private var nsdManager: NsdManager? = null
    private var nsdRegListener: NsdManager.RegistrationListener? = null
    private var nsdDiscListener: NsdManager.DiscoveryListener? = null
    private var webSocket: WebSocket? = null
    private val okHttpClient = OkHttpClient.Builder().pingInterval(15, TimeUnit.SECONDS).build()
    private var aiRunnable: Runnable? = null
    @Volatile private var roundSettled: Boolean = false
    private val peerReadyMap = ConcurrentHashMap<String, Boolean>()
    private var autoStartRunnable: Runnable? = null

    @Volatile private var shouldMaintainOnlineConnection: Boolean = false
    @Volatile private var savedOnlineServerUrl: String = ""
    @Volatile private var reconnectAttempt: Int = 0
    private var reconnectRunnable: Runnable? = null
    private var disconnectGraceRunnable: Runnable? = null
    private var heartbeatRunnable: Runnable? = null

    private fun cancelPendingAI() {
        aiRunnable?.let { mainHandler.removeCallbacks(it) }
        aiRunnable = null
    }

    private fun cancelAutoStart() {
        autoStartRunnable?.let { mainHandler.removeCallbacks(it) }
        autoStartRunnable = null
    }

    private fun cancelReconnectTimers() {
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        reconnectRunnable = null
        disconnectGraceRunnable?.let { mainHandler.removeCallbacks(it) }
        disconnectGraceRunnable = null
    }

    private fun startOnlineHeartbeat() {
        stopOnlineHeartbeat()
        val r = object : Runnable {
            override fun run() {
                if (!shouldMaintainOnlineConnection) return
                val ws = webSocket
                if (ws != null) {
                    val ping = JSONObject().apply {
                        put("kind", "convoy_ping")
                        put("t", System.currentTimeMillis())
                        put("roomCode", wireRoomCode())
                    }.toString()
                    runCatching { ws.send(ping) }
                }
                if (heartbeatRunnable === this) {
                    mainHandler.postDelayed(this, 15_000L)
                }
            }
        }
        heartbeatRunnable = r
        mainHandler.postDelayed(r, 15_000L)
    }

    private fun stopOnlineHeartbeat() {
        heartbeatRunnable?.let { mainHandler.removeCallbacks(it) }
        heartbeatRunnable = null
    }

    fun toggleMyReady() {
        if (_phase.value != MahjongGamePhase.LOBBY) return
        val newReady = !_myReady.value
        _myReady.value = newReady
        val myKey = myPeerKey()
        peerReadyMap[myKey] = newReady
        _seats.value = _seats.value.map { s ->
            if (!s.isAI && (s.peerDisplayName == myKey || s.id == _mySeatIndex.value)) {
                s.copy(isReady = newReady)
            } else s
        }
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.UI_CLICK)
        val inRoom = _isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection || _connectedPeerNames.value.isNotEmpty() || orderedRoomPeers.size > 1
        if (inRoom && wireRoomCode().isNotEmpty()) {
            sendPacketJson(JSONObject().apply {
                put("kind", "readyAction")
                put("roomCode", wireRoomCode())
                put("senderPeerName", myKey)
                put("senderCharId", _myChar.value.charId)
                put("isReady", newReady)
                put("ready", newReady)
            })
        }
        val readyCnt = _seats.value.count { it.isAI || it.isReady }
        _statusBanner.value = if (newReady) {
            "✅ 您已准备 ($readyCnt/${_seats.value.size})，全员准备后将自动开始麻将！"
        } else {
            "ℹ️ 您已取消准备 ($readyCnt/${_seats.value.size})"
        }
        if (!newReady) cancelAutoStart()
        if (isRoomAuthorityVal) {
            if (inRoom) broadcastFullStateSync()
            if (newReady) checkAllReadyAndAutoStart()
        }
    }

    private fun checkAllReadyAndAutoStart() {
        if (_phase.value != MahjongGamePhase.LOBBY || !isRoomAuthorityVal) return
        cancelAutoStart()
        val curSeats = _seats.value
        if (curSeats.size >= 4 && curSeats.any { !it.isAI } && curSeats.all { it.isAI || it.isReady }) {
            _statusBanner.value = "✅ 全员已准备 (${curSeats.size}/${curSeats.size})！即将自动开始广东红中麻将..."
            val r = Runnable {
                autoStartRunnable = null
                val latest = _seats.value
                if (_phase.value == MahjongGamePhase.LOBBY && isRoomAuthorityVal && latest.size >= 4 && latest.any { !it.isAI } && latest.all { it.isAI || it.isReady }) {
                    startNewGame()
                }
            }
            autoStartRunnable = r
            mainHandler.postDelayed(r, 450L)
        }
    }

    init {
        refreshLocalIpAddress()
        rebuildLobbySeats(forceRebuild = true)
        startTimerLoop()
    }

    private fun startTimerLoop() {
        val r = object : Runnable {
            override fun run() {
                if ((_phase.value == MahjongGamePhase.PLAYING || _phase.value == MahjongGamePhase.CLAIM_WINDOW) && _turnTimeLimit.value > 0) {
                    if (_turnRemainingSeconds.value > 0) {
                        _turnRemainingSeconds.value -= 1
                    } else {
                        _turnRemainingSeconds.value = _turnTimeLimit.value
                        if (isRoomAuthorityVal) handleTimeout()
                    }
                }
                mainHandler.postDelayed(this, 1000L)
            }
        }
        mainHandler.postDelayed(r, 1000L)
    }

    fun refreshLocalIpAddress(): String {
        var bestIp = "127.0.0.1"
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces != null && ifaces.hasMoreElements()) {
                val nif = ifaces.nextElement()
                if (!nif.isUp || nif.isLoopback) continue
                val addrs = nif.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        if (ip.startsWith("192.168.") || ip.startsWith("172.20.") || ip.startsWith("10.")) {
                            bestIp = ip; break
                        } else if (bestIp == "127.0.0.1") bestIp = ip
                    }
                }
            }
        } catch (_: Exception) {}
        _localIpAddress.value = bestIp
        return bestIp
    }

    fun setNetworkMode(mode: DoudizhuNetworkMode) {
        if (_networkMode.value != mode) {
            leaveRoomAndResetLobby()
            _networkMode.value = mode
        }
    }
    fun setServerUrl(url: String) {
        _serverUrl.value = url
        val trimmed = url.trim()
        if (com.tomy.httnavicompanion.data.ServerConfig.isUsableUrl(trimmed) && (trimmed.contains(".") || trimmed.startsWith("ws"))) {
            com.tomy.httnavicompanion.data.ServerConfig.saveServerUrl(trimmed, context)
        }
    }
    fun setDirectConnectIp(ip: String) { _directConnectIp.value = ip }
    fun setRoomCode(code: String) {
        val trimmed = code.trim()
        if (trimmed != activeConnectedRoomCode && (_isHostingRoom.value || _isServerConnected.value || _isScanningRooms.value || _connectedPeerNames.value.isNotEmpty())) {
            leaveRoomAndResetLobby()
        }
        _roomCode.value = code
    }
    fun setMyNickname(name: String) {
        _myNickname.value = name
        val idx = orderedRoomPeers.indexOfFirst { cleanPeerLabel(it.first) == cleanNickname() || it.first == myPeerKey() }
        if (idx >= 0) orderedRoomPeers[idx] = myPeerKey() to _myChar.value.charId
        rebuildLobbySeats()
        if (_phase.value == MahjongGamePhase.LOBBY) {
            if (_isServerConnected.value) sendJoinRequestPacket()
            else if (_isHostingRoom.value && isRoomAuthorityVal) broadcastFullStateSync()
        }
    }
    fun setMyCharacter(char: CharacterFilter) {
        _myChar.value = if (char == CharacterFilter.ALL) CharacterFilter.YUI else char
        val key = myPeerKey()
        val idx = orderedRoomPeers.indexOfFirst { it.first == key }
        if (idx >= 0) orderedRoomPeers[idx] = key to _myChar.value.charId
        rebuildLobbySeats()
        if (_phase.value == MahjongGamePhase.LOBBY) {
            if (_isServerConnected.value) sendJoinRequestPacket()
            else if (_isHostingRoom.value && isRoomAuthorityVal) broadcastFullStateSync()
        }
    }
    fun setTotalRounds(r: Int) { _totalRounds.value = r; syncRulesIfHost() }
    fun setAnte(anteVal: Int) {
        val valid = QQCoinBinder.normalizeAnte(anteVal)
        _ante.value = valid
        _baseScore.value = valid
        syncedCoinAnte = valid
        QQCoinBinder.setAnte(context, valid)
        syncRulesIfHost()
    }
    fun setAnteIfLobbyAuthority(anteVal: Int) {
        if (_phase.value == MahjongGamePhase.LOBBY && isRoomAuthorityVal) {
            val valid = QQCoinBinder.normalizeAnte(anteVal)
            _ante.value = valid
            _baseScore.value = valid
            syncedCoinAnte = valid
            syncRulesIfHost()
        }
    }
    fun setBaseScore(b: Int) { setAnte(b) }
    fun setMaxMultiplier(maxM: Int) {
        _maxMultiplier.value = QQCoinBinder.normalizeMultiplierCap(maxM)
        syncRulesIfHost()
    }
    fun setCapMultiplier(cap: Int) { setMaxMultiplier(cap) }
    fun setTurnTimeLimit(t: Int) { _turnTimeLimit.value = t; _turnRemainingSeconds.value = t; syncRulesIfHost() }

    private fun clampMultiplier(raw: Int): Int {
        val safe = maxOf(1, raw)
        val cap = _maxMultiplier.value
        return if (cap > 0) minOf(safe, cap) else safe
    }

    private fun effectiveAnte(): Int {
        val raw = when {
            _ante.value > 0 -> _ante.value
            syncedCoinAnte > 0 -> syncedCoinAnte
            else -> QQCoinBinder.coinAnte.value
        }
        return QQCoinBinder.normalizeAnte(raw)
    }

    private fun syncRulesIfHost() {
        if (isRoomAuthorityVal && (_isHostingRoom.value || _isServerConnected.value)) broadcastFullStateSync()
    }

    private fun currentLang(): AppLanguage = try { audioMgr.language.value } catch (_: Throwable) { AppLanguage.ZH_HANS }

    private val peerQQCoins = ConcurrentHashMap<String, Int>()
    private var syncedCoinAnte: Int = QQCoinBinder.coinAnte.value

    val isRemoteOnlineServer: Boolean
        get() {
            val u = _serverUrl.value.trim().lowercase()
            val isLan = u.contains("://192.168.") || u.contains("://10.") || u.contains("://172.") || u.contains("://127.") || u.contains("://localhost")
            return _isServerConnected.value && !isLan
        }

    val humanSeatsCount: Int
        get() {
            val seatHumans = _seats.value.count { !it.isAI }
            val peerHumans = maxOf(1, orderedRoomPeers.size)
            return if (_phase.value == MahjongGamePhase.LOBBY) maxOf(seatHumans, peerHumans) else seatHumans
        }

    /** 仅在通过远程在线服务器联机且真人数量 > 1（至少 2 名真人）时启用 QQ 群金币显示与真人专属结算 */
    val isOnlineMultiHumanCoinMatch: Boolean
        get() = isRemoteOnlineServer && humanSeatsCount > 1

    private fun refreshQQCoinsAsync() {
        mainHandler.postDelayed({
            Thread {
                runCatching { kotlinx.coroutines.runBlocking { QQCoinBinder.refreshCoins(context) } }
            }.start()
        }, 1500L)
    }

    private fun rebuildLobbySeats(forceRebuild: Boolean = false) {
        if (!forceRebuild && _phase.value != MahjongGamePhase.LOBBY && _phase.value != MahjongGamePhase.ROUND_OVER && _phase.value != MahjongGamePhase.MATCH_OVER) return
        val lang = currentLang()
        val myKey = myPeerKey()
        val aiPool = CharacterFilter.fiveIndividuals.filter { it != _myChar.value }
        val prevScores = _seats.value.associate { it.peerDisplayName to it.score }
        val prevSessionDeltas = _seats.value.associate { it.peerDisplayName to it.sessionCoinDelta }
        val prevQQCoins = _seats.value.mapNotNull { s -> s.qqCoins?.let { s.peerDisplayName to it } }.toMap()
        val roster = if (orderedRoomPeers.isNotEmpty()) orderedRoomPeers.toList() else listOf(myKey to _myChar.value.charId)
        val winds = listOf("东", "南", "西", "北")
        val built = (0..3).map { slot ->
            val rp = roster.getOrNull(slot)
            if (rp != null) {
                val isMe = (rp.first == myKey || rp.first == _myNickname.value)
                val ch = if (isMe) _myChar.value else (CharacterFilter.fiveIndividuals.firstOrNull { it.charId == rp.second } ?: aiPool[slot % aiPool.size])
                val role = if (slot == 0) "👑房主" else "🎮${slot + 1}号"
                if (isMe) _mySeatIndex.value = slot
                val realCoins = if (isMe) {
                    if (QQCoinBinder.isBound) QQCoinBinder.coins.value else 1000
                } else {
                    peerQQCoins[rp.first] ?: prevQQCoins[rp.first] ?: 1000
                }
                MahjongSeat(
                    slot, "$role ${cleanPeerLabel(rp.first)}", ch, false, rp.first,
                    score = prevScores[rp.first] ?: 1000, isDealer = slot == 0,
                    lastActionText = "${winds[slot]}家", qqCoins = realCoins,
                    sessionCoinDelta = prevSessionDeltas[rp.first] ?: 0, lastRoundCoinDelta = 0,
                    isReady = if (isMe) _myReady.value else (peerReadyMap[rp.first] ?: false)
                )
            } else {
                val aiCh = aiPool[slot % aiPool.size]
                val aiKey = "MJ_AI_$slot"
                MahjongSeat(
                    slot, "${aiCh.displayName(lang)}(AI)", aiCh, true, aiKey,
                    score = 1000, isDealer = slot == 0, lastActionText = "${winds[slot]}家",
                    qqCoins = 1000, sessionCoinDelta = 0, lastRoundCoinDelta = 0, isReady = true
                )
            }
        }
        _seats.value = built
    }

    // MARK: - Networking
    fun startHostingFaceToFaceRoom() {
        val code = _roomCode.value.trim()
        if (code.isEmpty()) { _statusBanner.value = "⚠️ 请先填写房号，未填写无法创建麻将房间！"; return }
        stopNetworking()
        activeConnectedRoomCode = code
        _roomCode.value = code
        _currentRound.value = 1
        val ip = refreshLocalIpAddress()
        _isHostingRoom.value = true
        _isRoomAuthority.value = true
        orderedRoomPeers.clear()
        orderedRoomPeers.add(myPeerKey() to _myChar.value.charId)
        _isScanningRooms.value = false
        _mySeatIndex.value = 0
        rebuildLobbySeats(forceRebuild = true)

        Thread {
            try {
                val srv = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(tcpPort)) }
                tcpServerSocket = srv
                while (_isHostingRoom.value && !srv.isClosed) {
                    val sock = srv.accept()
                    attachRawLineChannel(sock.getInputStream(), sock.getOutputStream())
                }
            } catch (_: Exception) {}
        }.start()

        Thread {
            try {
                val ds = DatagramSocket().apply { broadcast = true }
                udpSocket = ds
                while (_isHostingRoom.value && !ds.isClosed) {
                    val payload = JSONObject().apply {
                        put("type", "kon_mj_room")
                        put("code", _roomCode.value)
                        put("host", cleanNickname())
                        put("char", _myChar.value.charId)
                        put("ip", refreshLocalIpAddress())
                        put("port", tcpPort)
                    }.toString().toByteArray(Charsets.UTF_8)
                    try { ds.send(DatagramPacket(payload, payload.size, InetAddress.getByName("255.255.255.255"), udpPort)) } catch (_: Exception) {}
                    Thread.sleep(1200)
                }
            } catch (_: Exception) {}
        }.start()

        try {
            val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
            nsdManager = nsd
            val info = NsdServiceInfo().apply {
                serviceName = "HTTMJ-${_roomCode.value}-${cleanNickname().take(8)}"
                serviceType = "_kon-mj._tcp."
                port = tcpPort
            }
            val regL = object : NsdManager.RegistrationListener {
                override fun onServiceRegistered(NsdServiceInfo: NsdServiceInfo) {}
                override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
                override fun onServiceUnregistered(arg0: NsdServiceInfo) {}
                override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
            }
            nsdRegListener = regL
            nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, regL)
        } catch (_: Exception) {}

        _statusBanner.value = "🀄 麻将房间 [$code] 已创建！本机IP: $ip (最多4人)"
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.UI_CLICK)
    }

    fun startScanningFaceToFaceRooms() {
        val code = _roomCode.value.trim()
        if (code.isEmpty()) { _statusBanner.value = "⚠️ 请先填写房号再扫描！"; return }
        stopNetworking()
        activeConnectedRoomCode = code
        _roomCode.value = code
        _isHostingRoom.value = false
        _isScanningRooms.value = true
        _discoveredRooms.value = emptyList()

        Thread {
            try {
                val ds = DatagramSocket(null).apply { reuseAddress = true; bind(InetSocketAddress(udpPort)); soTimeout = 1500 }
                udpSocket = ds
                val buf = ByteArray(2048)
                while (_isScanningRooms.value && !ds.isClosed) {
                    try {
                        val pkt = DatagramPacket(buf, buf.size)
                        ds.receive(pkt)
                        val json = JSONObject(String(pkt.data, 0, pkt.length, Charsets.UTF_8))
                        if (json.optString("type") == "kon_mj_room" && json.optString("code").trim() == _roomCode.value.trim()) {
                            val ip = json.optString("ip").ifBlank { pkt.address.hostAddress ?: "" }
                            val r = DiscoveredP2PRoom("$ip:$tcpPort", json.optString("code"), "${json.optString("host")} ($ip)", json.optInt("char", 1), ip, tcpPort)
                            mainHandler.post {
                                val cur = _discoveredRooms.value.toMutableList()
                                if (cur.none { it.id == r.id }) { cur.add(r); _discoveredRooms.value = cur }
                            }
                        }
                    } catch (_: SocketTimeoutException) {}
                }
            } catch (_: Exception) {}
        }.start()
        _statusBanner.value = "🔍 正在扫描房号 [$code] 的面对面麻将房间..."
    }

    fun connectDirectToHostIp() {
        val raw = _directConnectIp.value.trim()
        if (raw.isEmpty()) { _statusBanner.value = "⚠️ 请输入房主 IP"; return }
        val host = raw.substringBefore(":")
        val port = raw.substringAfter(":", "$tcpPort").toIntOrNull() ?: tcpPort
        joinDiscoveredRoom(DiscoveredP2PRoom("$host:$port", _roomCode.value, "IP直连($host)", 1, host, port))
    }

    fun joinDiscoveredRoom(room: DiscoveredP2PRoom) {
        val code = _roomCode.value.trim()
        if (code.isEmpty() || room.roomCode != code) { _statusBanner.value = "⚠️ 房号不匹配！"; return }
        _isScanningRooms.value = false
        _isRoomAuthority.value = false
        Thread {
            try {
                val sock = Socket()
                sock.connect(InetSocketAddress(room.hostAddress, room.port), 5000)
                clientSocket = sock
                attachRawLineChannel(sock.getInputStream(), sock.getOutputStream())
                sendJoinRequestPacket()
            } catch (e: Exception) {
                mainHandler.post { _statusBanner.value = "⚠️ 加入失败: ${e.message}" }
            }
        }.start()
    }

    private fun attachRawLineChannel(ins: InputStream, outs: OutputStream) {
        val ch = object : PeerChannel {
            override fun sendJson(raw: String) {
                synchronized(outs) { outs.write((raw + "\n").toByteArray(Charsets.UTF_8)); outs.flush() }
            }
            override fun close() {
                try { ins.close() } catch (_: Exception) {}
                try { outs.close() } catch (_: Exception) {}
            }
        }
        activeChannels.add(ch)
        Thread {
            try {
                val r = ins.bufferedReader(Charsets.UTF_8)
                while (true) {
                    val line = r.readLine() ?: break
                    if (line.isNotBlank()) mainHandler.post { handleReceivedPacketJson(line) }
                }
            } catch (_: Exception) {} finally { activeChannels.remove(ch) }
        }.start()
    }

    fun connectOnlineServerRoom() {
        QQCoinBinder.init(context)
        if (!QQCoinBinder.isBound) {
            _statusBanner.value = "🔒 远程服务器联机需先绑定登录 QQ 账号，未登录仅可使用面对面或 AI 游玩！"
            return
        }
        val code = _roomCode.value.trim()
        if (code.isEmpty()) { _statusBanner.value = "⚠️ 请先填写房号！"; return }
        val rawUrl = _serverUrl.value.trim()
        if (!com.tomy.httnavicompanion.data.ServerConfig.isUsableUrl(rawUrl)) {
            _statusBanner.value = "⚠️ 请先填写有效的联机服务器地址（ws:// 或 wss://，不能含占位符）"
            return
        }
        val url = com.tomy.httnavicompanion.data.ServerConfig.saveServerUrl(rawUrl, context)
        if (!url.startsWith("ws://") && !url.startsWith("wss://")) {
            _statusBanner.value = "⚠️ 请先填写有效的联机服务器地址（ws:// 或 wss://，不能含占位符）"
            return
        }
        _serverUrl.value = url
        stopNetworking()
        activeConnectedRoomCode = code
        savedOnlineServerUrl = url
        shouldMaintainOnlineConnection = true
        reconnectAttempt = 0
        _currentRound.value = 1
        _myReady.value = false
        peerReadyMap.clear()
        orderedRoomPeers.clear()
        orderedRoomPeers.add(myPeerKey() to _myChar.value.charId)
        _isRoomAuthority.value = false
        _statusBanner.value = "🌐 正在连接麻将房间 [$code]..."
        openOnlineWebSocket(url, isReconnect = false)
    }

    private fun openOnlineWebSocket(url: String, isReconnect: Boolean) {
        val req = runCatching { Request.Builder().url(url).build() }.getOrElse {
            if (!isReconnect) {
                shouldMaintainOnlineConnection = false
                _statusBanner.value = "⚠️ 麻将服务器地址格式无效，请检查后重试"
            }
            return
        }
        val stale = webSocket
        webSocket = null
        if (stale != null) runCatching { stale.cancel() }
        val newWs = okHttpClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                mainHandler.post {
                    if (ws !== webSocket) return@post
                    cancelReconnectTimers()
                    reconnectAttempt = 0
                    _isServerConnected.value = true
                    startOnlineHeartbeat()
                    sendJoinRequestPacket(isReconnect = isReconnect)
                    if (isReconnect) {
                        if (isRoomAuthorityVal) {
                            broadcastFullStateSync()
                        } else {
                            sendPacketJson(JSONObject().apply {
                                put("kind", "resyncRequest")
                                put("roomCode", wireRoomCode())
                                put("senderPeerName", myPeerKey())
                                put("senderCharId", _myChar.value.charId)
                            })
                        }
                    }
                }
            }
            override fun onMessage(ws: WebSocket, text: String) {
                mainHandler.post {
                    if (ws !== webSocket) return@post
                    handleReceivedPacketJson(text)
                }
            }
            override fun onMessage(ws: WebSocket, bytes: okio.ByteString) {
                mainHandler.post {
                    if (ws !== webSocket) return@post
                    handleReceivedPacketJson(bytes.utf8())
                }
            }
            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                mainHandler.post {
                    if (ws !== webSocket) return@post
                    webSocket = null
                    handleUnexpectedOnlineDisconnect()
                }
            }
            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                mainHandler.post {
                    if (ws !== webSocket) return@post
                    webSocket = null
                    handleUnexpectedOnlineDisconnect()
                }
            }
        })
        webSocket = newWs
    }

    private fun handleUnexpectedOnlineDisconnect() {
        stopOnlineHeartbeat()
        if (!shouldMaintainOnlineConnection || activeConnectedRoomCode.isEmpty() || savedOnlineServerUrl.isEmpty()) {
            _isServerConnected.value = false
            return
        }
        // Grace window (~4.5s): silently auto-reconnect first without flashing disconnect banners on brief app switch
        if (disconnectGraceRunnable == null) {
            val grace = Runnable {
                disconnectGraceRunnable = null
                if (shouldMaintainOnlineConnection && webSocket == null) {
                    _isServerConnected.value = false
                    _statusBanner.value = "🔄 网络波动，正在自动重连麻将房间 [$activeConnectedRoomCode]..."
                }
            }
            disconnectGraceRunnable = grace
            mainHandler.postDelayed(grace, 4500L)
        }
        scheduleSilentOnlineReconnect()
    }

    private fun scheduleSilentOnlineReconnect() {
        if (!shouldMaintainOnlineConnection || activeConnectedRoomCode.isEmpty() || savedOnlineServerUrl.isEmpty()) return
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        val delays = longArrayOf(600L, 1200L, 2400L, 4500L, 8000L, 15000L)
        val delayMs = delays[reconnectAttempt.coerceIn(0, delays.lastIndex)]
        reconnectAttempt = (reconnectAttempt + 1).coerceAtMost(delays.size)
        val r = Runnable {
            reconnectRunnable = null
            if (!shouldMaintainOnlineConnection || activeConnectedRoomCode.isEmpty() || savedOnlineServerUrl.isEmpty()) return@Runnable
            if (webSocket == null) {
                openOnlineWebSocket(savedOnlineServerUrl, isReconnect = true)
            }
        }
        reconnectRunnable = r
        mainHandler.postDelayed(r, delayMs)
    }

    /** Called on Activity ON_RESUME: seamlessly verify WS health and silently reconnect if Android paused/dropped the socket. */
    fun onAppForegroundResume() {
        mainHandler.post {
            if (!shouldMaintainOnlineConnection || activeConnectedRoomCode.isEmpty() || savedOnlineServerUrl.isEmpty()) return@post
            val ws = webSocket
            if (ws == null) {
                reconnectAttempt = 0
                reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
                reconnectRunnable = null
                openOnlineWebSocket(savedOnlineServerUrl, isReconnect = true)
            } else {
                val ping = JSONObject().apply {
                    put("kind", "convoy_ping")
                    put("t", System.currentTimeMillis())
                    put("roomCode", wireRoomCode())
                }.toString()
                val sent = runCatching { ws.send(ping) }.getOrDefault(false)
                if (!sent) {
                    webSocket = null
                    reconnectAttempt = 0
                    openOnlineWebSocket(savedOnlineServerUrl, isReconnect = true)
                }
            }
        }
    }

    fun returnRoomToLobby() {
        val inRoom = _isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection || _connectedPeerNames.value.isNotEmpty() || orderedRoomPeers.size > 1
        if (inRoom && isRoomAuthorityVal) {
            cancelPendingAI()
            cancelAutoStart()
            _myReady.value = false
            peerReadyMap.clear()
            _phase.value = MahjongGamePhase.LOBBY
            rebuildLobbySeats(forceRebuild = true)
            _statusBanner.value = "⚙️ 已返回麻将准备大厅，请各位玩家点击【准备】开启对局"
            broadcastFullStateSync()
        } else leaveRoomAndResetLobby()
    }

    /** After 3-round Final Match Settlement: cleanly return to lobby ready state for a fresh match without disconnecting. */
    fun returnToLobbyForNewMatch() {
        val inRoom = _isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection || _connectedPeerNames.value.isNotEmpty() || orderedRoomPeers.size > 1
        cancelPendingAI()
        cancelAutoStart()
        if (inRoom && !isRoomAuthorityVal) {
            sendPacketJson(JSONObject().apply {
                put("kind", "rematchLobbyAction")
                put("roomCode", wireRoomCode())
                put("senderPeerName", myPeerKey())
                put("senderCharId", _myChar.value.charId)
            })
            _statusBanner.value = "🔄 已通知房主回到准备大厅，即将开启新一轮对局..."
            return
        }
        roundSettled = false
        _currentRound.value = 1
        _myReady.value = false
        peerReadyMap.clear()
        _pendingClaim.value = null
        _drawnTileId.value = null
        _selectedTileId.value = null
        _winnerSeat.value = null
        _winReason.value = ""
        _lastWinMultiplier.value = 1
        _horseTiles.value = emptyList()
        _hitHorseIds.value = emptySet()
        _seats.value = _seats.value.map { s ->
            s.copy(
                hand = emptyList(),
                melds = emptyList(),
                discards = emptyList(),
                score = 1000,
                sessionCoinDelta = 0,
                lastRoundCoinDelta = 0,
                isReady = s.isAI
            )
        }
        _phase.value = MahjongGamePhase.LOBBY
        rebuildLobbySeats(forceRebuild = true)
        _statusBanner.value = "🔄 已回到准备大厅！请各位玩家点击【准备】，全员准备后自动开始新一轮"
        if (inRoom) broadcastFullStateSync()
    }

    /** 强退/逃跑认负结算（仅对 >1 真人对局生效，AI 保持 1000 金币永不参与结算） */
    private fun settleForfeit(quitterSeatIdx: Int, quitterName: String, broadcast: Boolean) {
        if (roundSettled) return
        if (_phase.value != MahjongGamePhase.PLAYING && _phase.value != MahjongGamePhase.CLAIM_WINDOW) return
        val cur = _seats.value
        val quitter = cur.getOrNull(quitterSeatIdx) ?: return
        if (quitter.isAI) return
        val remainingHumans = cur.filter { !it.isAI && it.id != quitterSeatIdx }.map { it.id }
        if (remainingHumans.isEmpty()) return

        roundSettled = true
        cancelPendingAI()
        val unitAnte = effectiveAnte()
        val stake = unitAnte
        val penalty = stake * remainingHumans.size
        val settled = cur.map { s ->
            if (s.isAI) {
                s.copy(qqCoins = 1000, score = 1000, sessionCoinDelta = 0, lastRoundCoinDelta = 0)
            } else {
                val d = if (s.id == quitterSeatIdx) -penalty else stake
                val baseBal = s.qqCoins ?: (if (s.id == _mySeatIndex.value && QQCoinBinder.isBound) QQCoinBinder.coins.value else 1000)
                s.copy(
                    qqCoins = maxOf(0, baseBal + d),
                    sessionCoinDelta = s.sessionCoinDelta + d,
                    lastRoundCoinDelta = d,
                    lastActionText = if (s.id == quitterSeatIdx) "🚨 逃跑认负" else s.lastActionText
                )
            }
        }
        _seats.value = settled
        _pendingClaim.value = null
        _winnerSeat.value = remainingHumans.first()
        _lastWinScoreDelta.value = stake
        _winReason.value = "逃跑认负结算（扣罚 $penalty 金币）"
        _phase.value = MahjongGamePhase.ROUND_OVER
        _statusBanner.value = "🚨 玩家 [$quitterName] 中途强退逃跑！已判定认负并扣罚 $penalty 金币结算给剩余真人"
        audioMgr.gameRoomAudio.playSfx(if (_mySeatIndex.value == quitterSeatIdx) GameRoomSfx.DDZ_LOSE else GameRoomSfx.MJ_HU)
        if (isOnlineMultiHumanCoinMatch) {
            if (_mySeatIndex.value == quitterSeatIdx) {
                QQCoinBinder.applyLocalCoinDelta(context, -penalty)
            }
            refreshQQCoinsAsync()
        }
        if (broadcast) {
            broadcastFullStateSync(forfeit = true, forfeitSeat = quitterSeatIdx)
        }
    }

    fun leaveRoomAndResetLobby() {
        val isActiveMultiHuman = (_phase.value == MahjongGamePhase.PLAYING || _phase.value == MahjongGamePhase.CLAIM_WINDOW) &&
            _seats.value.count { !it.isAI } > 1 && !roundSettled
        val myIdx = _mySeatIndex.value
        val mySeat = _seats.value.getOrNull(myIdx)
        if (isActiveMultiHuman && mySeat != null && !mySeat.isAI) {
            val unitAnte = effectiveAnte()
            val stake = unitAnte
            val otherHumans = _seats.value.count { !it.isAI && it.id != myIdx }.coerceAtLeast(1)
            val penalty = stake * otherHumans
            if (isRoomAuthorityVal) {
                settleForfeit(myIdx, cleanNickname(), broadcast = true)
            } else {
                roundSettled = true
                if (isOnlineMultiHumanCoinMatch) {
                    QQCoinBinder.applyLocalCoinDelta(context, -penalty)
                }
            }
            if (activeConnectedRoomCode.isNotEmpty()) {
                val fRaw = JSONObject().apply {
                    put("kind", "forfeitAction"); put("roomCode", "MJ_$activeConnectedRoomCode")
                    put("senderPeerName", myPeerKey()); put("senderCharId", _myChar.value.charId)
                    if (QQCoinBinder.token.isNotEmpty()) put("qqToken", QQCoinBinder.token)
                    put("ante", unitAnte); put("coinAnte", unitAnte)
                    put("maxMultiplier", _maxMultiplier.value); put("capMultiplier", _maxMultiplier.value)
                    put("forfeit", true); put("forfeitSeat", myIdx)
                }.toString()
                try { webSocket?.send(fRaw) } catch (_: Exception) {}
                Thread { activeChannels.forEach { try { it.sendJson(fRaw) } catch (_: Exception) {} } }.start()
            }
            if (isOnlineMultiHumanCoinMatch) refreshQQCoinsAsync()
        }
        stopNetworking(forfeited = isActiveMultiHuman, forfeitedSeat = myIdx)
        _phase.value = MahjongGamePhase.LOBBY
        _currentRound.value = 1
        _mySeatIndex.value = 0
        _pendingClaim.value = null
        _drawnTileId.value = null
        _selectedTileId.value = null
        _winnerSeat.value = null
        _winReason.value = ""
        _lastWinMultiplier.value = 1
        _wallCount.value = 0
        val restoredAnte = QQCoinBinder.normalizeAnte(QQCoinBinder.coinAnte.value)
        _ante.value = restoredAnte
        _baseScore.value = restoredAnte
        syncedCoinAnte = restoredAnte
        roundSettled = false
        rebuildLobbySeats(forceRebuild = true)
        _statusBanner.value = if (isActiveMultiHuman) {
            "🚨 您在中途强退，已按逃跑认负结算金币"
        } else {
            "✨ 已退出麻将房间，返回大厅"
        }
    }

    @SuppressLint("MissingPermission")
    fun stopNetworking(forfeited: Boolean = false, forfeitedSeat: Int = -1) {
        shouldMaintainOnlineConnection = false
        savedOnlineServerUrl = ""
        reconnectAttempt = 0
        cancelReconnectTimers()
        stopOnlineHeartbeat()
        cancelAutoStart()
        cancelPendingAI()
        val closingWs = webSocket
        val closingChannels = activeChannels.toList()
        if (activeConnectedRoomCode.isNotEmpty() && (_isHostingRoom.value || _isServerConnected.value || _connectedPeerNames.value.isNotEmpty())) {
            val raw = JSONObject().apply {
                put("kind", "leaveRoom"); put("roomCode", "MJ_$activeConnectedRoomCode")
                put("senderPeerName", myPeerKey()); put("senderCharId", _myChar.value.charId)
                if (QQCoinBinder.token.isNotEmpty()) put("qqToken", QQCoinBinder.token)
                if (forfeited) {
                    put("forfeit", true)
                    if (forfeitedSeat >= 0) put("forfeitSeat", forfeitedSeat)
                }
            }.toString()
            try { closingWs?.send(raw) } catch (_: Exception) {}
            Thread { closingChannels.forEach { try { it.sendJson(raw) } catch (_: Exception) {} } }.start()
        }
        activeConnectedRoomCode = ""
        peerCharMap.clear()
        peerReadyMap.clear()
        _myReady.value = false
        orderedRoomPeers.clear()
        _isHostingRoom.value = false
        _isScanningRooms.value = false
        _isServerConnected.value = false
        _isRoomAuthority.value = true
        _mySeatIndex.value = 0
        _connectedPeerNames.value = emptyList()
        val sockTcp = tcpServerSocket; tcpServerSocket = null
        val sockCli = clientSocket; clientSocket = null
        val sockUdp = udpSocket; udpSocket = null
        val closeAllBlocking = {
            try { sockTcp?.close() } catch (_: Exception) {}
            try { sockCli?.close() } catch (_: Exception) {}
            try { sockUdp?.close() } catch (_: Exception) {}
            try { closingWs?.close(1000, if (forfeited) "Forfeit" else "Leave") } catch (_: Exception) {}
            closingChannels.forEach { try { it.close() } catch (_: Exception) {} }
        }
        if (forfeited) {
            mainHandler.postDelayed({
                Thread(closeAllBlocking, "MjNetClose").apply { isDaemon = true; start() }
            }, 180L)
        } else {
            Thread(closeAllBlocking, "MjNetClose").apply { isDaemon = true; start() }
        }
        webSocket = null
        activeChannels.clear()
        try { nsdRegListener?.let { nsdManager?.unregisterService(it) } } catch (_: Exception) {}
        try { nsdDiscListener?.let { nsdManager?.stopServiceDiscovery(it) } } catch (_: Exception) {}
        rebuildLobbySeats(forceRebuild = true)
    }

    private val packetSendExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "MjPacketSender").apply { isDaemon = true }
    }

    private fun sendPacketJson(pkt: JSONObject) {
        val raw = pkt.toString()
        packetSendExecutor.execute {
            activeChannels.forEach { try { it.sendJson(raw) } catch (_: Exception) {} }
            try { webSocket?.send(raw) } catch (_: Exception) {}
        }
    }

    private fun sendJoinRequestPacket(isReconnect: Boolean = false) {
        sendPacketJson(JSONObject().apply {
            put("kind", "joinRequest"); if (QQCoinBinder.token.isNotEmpty()) put("qqToken", QQCoinBinder.token)
            if ((_isServerConnected.value || shouldMaintainOnlineConnection) && QQCoinBinder.isBound) put("senderQQCoins", QQCoinBinder.coins.value)
            put("roomCode", wireRoomCode())
            put("senderPeerName", myPeerKey())
            put("senderCharId", _myChar.value.charId)
            put("maxPlayers", 4)
            put("gameType", "mahjong")
            put("isReady", _myReady.value)
            put("ready", _myReady.value)
            if (isReconnect) put("reconnect", true)
        })
    }

    private fun broadcastFullStateSync(forfeit: Boolean = false, forfeitSeat: Int = -1) {
        if (!isRoomAuthorityVal) return
        val myKey = myPeerKey()
        val curAnte = effectiveAnte()
        val pkt = JSONObject().apply {
            put("kind", "stateSync")
            put("ante", curAnte)
            put("coinAnte", curAnte)
            if (forfeit) {
                put("forfeit", true)
                if (forfeitSeat >= 0) put("forfeitSeat", forfeitSeat)
            }
            put("roomCode", wireRoomCode())
            put("senderPeerName", myKey)
            put("senderCharId", _myChar.value.charId)
            put("maxPlayers", 4)
            put("gameType", "mahjong")
            put("hostPeerName", myKey)
            if (orderedRoomPeers.isNotEmpty()) {
                put("roomPeers", JSONArray().apply {
                    orderedRoomPeers.forEach { (n, cid) ->
                        put(JSONObject().apply {
                            put("name", n); put("charId", cid); put("displayName", cleanPeerLabel(n))
                            put("isReady", if (n == myKey) _myReady.value else (peerReadyMap[n] ?: false))
                        })
                    }
                })
            }
            put("seats", JSONArray().apply { _seats.value.forEach { put(it.toJson()) } })
            put("wallCount", _wallCount.value)
            put("phase", _phase.value.wire)
            put("matchOver", _phase.value == MahjongGamePhase.MATCH_OVER)
            put("currentTurnSeat", _currentTurnSeat.value)
            _drawnTileId.value?.let { put("drawnTileId", it) }
            _pendingClaim.value?.let { put("pendingClaim", it.toJson()) }
            _winnerSeat.value?.let { put("winnerSeat", it) }
            put("winReason", _winReason.value)
            put("statusBanner", _statusBanner.value)
            put("totalRounds", _totalRounds.value)
            put("currentRound", _currentRound.value)
            put("baseScore", curAnte)
            put("maxMultiplier", _maxMultiplier.value)
            put("capMultiplier", _maxMultiplier.value)
            put("multiplier", _lastWinMultiplier.value)
            put("turnTimeLimit", _turnTimeLimit.value)
            put("hitMaCount", lastHitMaCount)
            put("lastKongFromSeat", lastKongFromSeat)
        }
        sendPacketJson(pkt)
    }

    private fun promoteAuthorityIfNeeded() {
        val prev = isRoomAuthorityVal
        val myKey = myPeerKey()
        val newAuth = when {
            orderedRoomPeers.isNotEmpty() -> orderedRoomPeers.first().first == myKey || orderedRoomPeers.first().first == _myNickname.value
            _seats.value.any { !it.isAI } -> _seats.value.indexOfFirst { !it.isAI } == _mySeatIndex.value
            else -> true
        }
        _isRoomAuthority.value = newAuth
        if (newAuth) {
            if (!prev) _statusBanner.value = "👑 原房主已离开，您已自动接任麻将房主！"
            if (_phase.value == MahjongGamePhase.PLAYING || _phase.value == MahjongGamePhase.CLAIM_WINDOW) {
                broadcastFullStateSync(); scheduleAIActionIfNeeded(); scheduleAIClaimIfNeeded()
            } else if (_phase.value == MahjongGamePhase.LOBBY) {
                rebuildLobbySeats(forceRebuild = true); broadcastFullStateSync()
            }
        }
    }

    private fun handleReceivedPacketJson(raw: String) {
        try {
            val obj = JSONObject(raw)
            val wCode = wireRoomCode()
            if (wCode.isEmpty() || obj.optString("roomCode").trim() != wCode) return
            val kind = obj.optString("kind")
            val senderName = obj.optString("senderPeerName", "玩家")
            val senderCid = obj.optInt("senderCharId", 1)
            val myKey = myPeerKey()

            when (kind) {
                "forfeitAction" -> {
                    val leftPeer = obj.optString("senderPeerName", "")
                    if (leftPeer.isBlank() || leftPeer == myPeerKey() || leftPeer == _myNickname.value) return
                    val cleanLeft = cleanPeerLabel(leftPeer)
                    val explicitSeat = if (obj.has("forfeitSeat") && !obj.isNull("forfeitSeat")) obj.optInt("forfeitSeat", -1) else -1
                    val leftIdx = if (explicitSeat in _seats.value.indices && !_seats.value[explicitSeat].isAI) explicitSeat else _seats.value.indexOfFirst {
                        !it.isAI && (it.peerDisplayName == leftPeer || cleanPeerLabel(it.peerDisplayName) == cleanLeft)
                    }
                    orderedRoomPeers.removeAll { it.first == leftPeer || cleanPeerLabel(it.first) == cleanLeft }
                    _connectedPeerNames.value = orderedRoomPeers.map { it.first }.filter { it != myPeerKey() && it != _myNickname.value }
                    val newAuth = orderedRoomPeers.isEmpty() || orderedRoomPeers.first().first == myPeerKey() || orderedRoomPeers.first().first == _myNickname.value
                    _isRoomAuthority.value = newAuth
                    if (leftIdx >= 0 && (_phase.value == MahjongGamePhase.PLAYING || _phase.value == MahjongGamePhase.CLAIM_WINDOW) && _seats.value.count { !it.isAI } > 1 && !roundSettled) {
                        if (newAuth) {
                            settleForfeit(leftIdx, cleanLeft, broadcast = true)
                        } else {
                            _statusBanner.value = "🚨 玩家 [$cleanLeft] 中途强退逃跑，正在结算认负金币..."
                        }
                    }
                }
                "leaveRoom" -> {
                    val leftPeer = obj.optString("senderPeerName", "")
                    if (leftPeer.isBlank() || leftPeer == myPeerKey() || leftPeer == _myNickname.value) return
                    val cleanLeft = cleanPeerLabel(leftPeer)
                    val hadMultiHuman = _seats.value.count { !it.isAI } > 1
                    val explicitSeat = if (obj.has("forfeitSeat") && !obj.isNull("forfeitSeat")) obj.optInt("forfeitSeat", -1) else -1
                    val leftIdx = if (explicitSeat in _seats.value.indices && !_seats.value[explicitSeat].isAI) explicitSeat else _seats.value.indexOfFirst {
                        !it.isAI && (it.peerDisplayName == leftPeer || cleanPeerLabel(it.peerDisplayName) == cleanLeft)
                    }
                    orderedRoomPeers.removeAll { it.first == leftPeer || cleanPeerLabel(it.first) == cleanLeft }
                    peerReadyMap.remove(leftPeer)
                    cancelAutoStart()
                    _connectedPeerNames.value = orderedRoomPeers.map { it.first }.filter { it != myPeerKey() && it != _myNickname.value }
                    val newAuth = orderedRoomPeers.isEmpty() || orderedRoomPeers.first().first == myPeerKey() || orderedRoomPeers.first().first == _myNickname.value
                    _isRoomAuthority.value = newAuth
                    if (_phase.value == MahjongGamePhase.LOBBY || _phase.value == MahjongGamePhase.ROUND_OVER || _phase.value == MahjongGamePhase.MATCH_OVER) {
                        if (_phase.value == MahjongGamePhase.LOBBY) rebuildLobbySeats(forceRebuild = true)
                        promoteAuthorityIfNeeded()
                        _statusBanner.value = "玩家 [$cleanLeft] 已离开麻将房间"
                    } else if (hadMultiHuman && leftIdx >= 0 && !roundSettled) {
                        if (newAuth) {
                            settleForfeit(leftIdx, cleanLeft, broadcast = true)
                        } else {
                            _statusBanner.value = "🚨 玩家 [$cleanLeft] 中途强退逃跑，正在结算认负金币..."
                        }
                    } else {
                        val list = _seats.value.toMutableList()
                        var leftSeatIdx: Int? = null
                        for (i in list.indices) {
                            if (list[i].peerDisplayName == leftPeer || cleanPeerLabel(list[i].peerDisplayName) == cleanLeft) {
                                val orig = cleanPeerLabel(list[i].name)
                                val aiLabel = if (orig.contains("AI接管")) orig else "$orig (AI接管)"
                                list[i] = list[i].copy(isAI = true, qqCoins = 1000, name = aiLabel)
                                leftSeatIdx = i
                            }
                        }
                        _seats.value = list
                        _statusBanner.value = "🤖 玩家 [$cleanLeft] 已退房，由 AI 自动接管摸打！"
                        promoteAuthorityIfNeeded()
                        if (_isRoomAuthority.value) {
                            val pc = _pendingClaim.value
                            val isWaitingOnLeft = leftSeatIdx != null && pc != null &&
                                (pc.eligibleHuSeats.contains(leftSeatIdx) || pc.eligibleKongSeats.contains(leftSeatIdx) || pc.eligiblePongSeats.contains(leftSeatIdx)) &&
                                !pc.passedSeats.contains(leftSeatIdx)
                            if (isWaitingOnLeft && leftSeatIdx != null) {
                                handleClaimResponse("pass", leftSeatIdx)
                            } else {
                                broadcastFullStateSync()
                                scheduleAIActionIfNeeded()
                                scheduleAIClaimIfNeeded()
                            }
                        }
                    }
                }
                "roomFull" -> {
                    stopNetworking()
                    _phase.value = MahjongGamePhase.LOBBY
                    _statusBanner.value = obj.optString("statusBanner").ifBlank { "⚠️ 麻将房间已满 (4/4人)" }
                }
                "roomRoster" -> {
                    val rArr = obj.optJSONArray("roomPeers") ?: return
                    if (rArr.length() == 0) return
                    orderedRoomPeers.clear()
                    for (i in 0 until rArr.length()) {
                        val it = rArr.getJSONObject(i)
                        orderedRoomPeers.add(it.optString("name") to it.optInt("charId", 1))
                    }
                    _connectedPeerNames.value = orderedRoomPeers.map { it.first }.filter { it != myKey && it != _myNickname.value }
                    val prev = isRoomAuthorityVal
                    val newAuth = orderedRoomPeers.first().first == myKey || orderedRoomPeers.first().first == _myNickname.value
                    _isRoomAuthority.value = newAuth
                    if (_phase.value == MahjongGamePhase.LOBBY || _phase.value == MahjongGamePhase.ROUND_OVER || _phase.value == MahjongGamePhase.MATCH_OVER) {
                        if (_phase.value == MahjongGamePhase.LOBBY) rebuildLobbySeats(forceRebuild = true)
                        if (newAuth && (!prev || orderedRoomPeers.size > 1)) broadcastFullStateSync()
                    } else {
                        val activeSet = orderedRoomPeers.map { it.first }.toSet()
                        val vanishedHumans = _seats.value.filter { !it.isAI && !activeSet.contains(it.peerDisplayName) }
                        val hadMultiHuman = _seats.value.count { !it.isAI } > 1
                        if (hadMultiHuman && vanishedHumans.isNotEmpty() && !roundSettled) {
                            val q = vanishedHumans.first()
                            val qName = cleanPeerLabel(q.peerDisplayName)
                            if (newAuth) {
                                settleForfeit(q.id, qName, broadcast = true)
                            } else {
                                _statusBanner.value = "🚨 玩家 [$qName] 中途断线逃跑，正在结算认负金币..."
                            }
                            return
                        }
                        var changed = false
                        _seats.value = _seats.value.map { s ->
                            if (!s.isAI && !activeSet.contains(s.peerDisplayName)) {
                                changed = true; s.copy(isAI = true, qqCoins = 1000, name = "${s.character.displayName(currentLang())}(AI接管)")
                            } else s
                        }
                        if (changed || (!prev && newAuth)) promoteAuthorityIfNeeded()
                    }
                }
                "readyAction", "playerReady" -> {
                    if (senderName == myKey) return
                    val rdy = if (obj.has("isReady")) obj.optBoolean("isReady", false) else obj.optBoolean("ready", false)
                    peerReadyMap[senderName] = rdy
                    _seats.value = _seats.value.map { s ->
                        if (!s.isAI && (s.peerDisplayName == senderName || cleanPeerLabel(s.peerDisplayName) == cleanPeerLabel(senderName))) {
                            s.copy(isReady = rdy)
                        } else s
                    }
                    if (!rdy) cancelAutoStart()
                    val readyCnt = _seats.value.count { it.isAI || it.isReady }
                    _statusBanner.value = if (rdy) {
                        "✅ [${cleanPeerLabel(senderName)}] 已准备 ($readyCnt/${_seats.value.size})"
                    } else {
                        "ℹ️ [${cleanPeerLabel(senderName)}] 取消了准备 ($readyCnt/${_seats.value.size})"
                    }
                    if (isRoomAuthorityVal) {
                        broadcastFullStateSync()
                        if (rdy) checkAllReadyAndAutoStart()
                    }
                }
                "rematchLobbyAction" -> {
                    if (isRoomAuthorityVal && (_phase.value == MahjongGamePhase.MATCH_OVER || _phase.value == MahjongGamePhase.ROUND_OVER)) {
                        returnToLobbyForNewMatch()
                    }
                }
                "resyncRequest" -> {
                    if (isRoomAuthorityVal) {
                        broadcastFullStateSync()
                    }
                }
                "joinRequest" -> {
                    if (senderName == myKey) return
                    val incomingReady = if (obj.has("isReady")) obj.optBoolean("isReady", false) else obj.optBoolean("ready", false)
                    if (isRoomAuthorityVal && (_isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection)) {
                        val already = orderedRoomPeers.any { it.first == senderName || cleanPeerLabel(it.first) == cleanPeerLabel(senderName) }
                        if (!already && orderedRoomPeers.size >= 4) {
                            sendPacketJson(JSONObject().apply {
                                put("kind", "roomFull"); put("roomCode", wCode); put("senderPeerName", myKey); put("senderCharId", _myChar.value.charId)
                                put("statusBanner", "⚠️ 麻将房间已满 (4/4人)，无法加入！")
                            })
                            return
                        }
                        if (!already) {
                            orderedRoomPeers.add(senderName to senderCid)
                            peerReadyMap[senderName] = incomingReady
                            cancelAutoStart()
                        } else if (_phase.value == MahjongGamePhase.LOBBY) {
                            peerReadyMap[senderName] = incomingReady
                        }
                        if (obj.has("senderQQCoins") && !obj.isNull("senderQQCoins")) {
                            peerQQCoins[senderName] = obj.optInt("senderQQCoins")
                        }
                        if (_phase.value == MahjongGamePhase.LOBBY) {
                            rebuildLobbySeats(forceRebuild = true)
                        }
                        sendPacketJson(JSONObject().apply {
                            put("kind", "roomRoster"); put("roomCode", wCode); put("senderPeerName", myKey); put("senderCharId", _myChar.value.charId)
                            put("hostPeerName", myKey)
                            put("roomPeers", JSONArray().apply {
                                orderedRoomPeers.forEach { (n, cid) ->
                                    put(JSONObject().apply { put("name", n); put("charId", cid); put("displayName", cleanPeerLabel(n)) })
                                }
                            })
                        })
                        broadcastFullStateSync()
                    }
                }
                "stateSync" -> {
                    if (senderName == myKey) return
                    val rArr = obj.optJSONArray("roomPeers")
                    if (rArr != null && rArr.length() > 0) {
                        orderedRoomPeers.clear()
                        for (i in 0 until rArr.length()) {
                            val it = rArr.getJSONObject(i)
                            orderedRoomPeers.add(it.optString("name") to it.optInt("charId", 1))
                        }
                        _connectedPeerNames.value = orderedRoomPeers.map { it.first }.filter { it != myKey && it != _myNickname.value }
                    }
                    val hName = obj.optString("hostPeerName")
                    _isRoomAuthority.value = hName.isNotEmpty() && (hName == myKey || hName == _myNickname.value)
                    val parsedAnte = when {
                        obj.has("ante") && !obj.isNull("ante") -> obj.optInt("ante", -1)
                        obj.has("coinAnte") && !obj.isNull("coinAnte") -> obj.optInt("coinAnte", -1)
                        obj.has("baseScore") && !obj.isNull("baseScore") -> {
                            val bs = obj.optInt("baseScore", -1)
                            if (bs in QQCoinBinder.VALID_ANTES) bs else -1
                        }
                        else -> -1
                    }
                    if (parsedAnte > 0) {
                        val normalizedAnte = QQCoinBinder.normalizeAnte(parsedAnte)
                        _ante.value = normalizedAnte
                        _baseScore.value = normalizedAnte
                        syncedCoinAnte = normalizedAnte
                    }
                    val parsedCap = when {
                        obj.has("maxMultiplier") && !obj.isNull("maxMultiplier") -> obj.optInt("maxMultiplier", -1)
                        obj.has("capMultiplier") && !obj.isNull("capMultiplier") -> obj.optInt("capMultiplier", -1)
                        else -> -1
                    }
                    if (parsedCap >= 0) {
                        _maxMultiplier.value = QQCoinBinder.normalizeMultiplierCap(parsedCap)
                    }
                    if (obj.has("multiplier") && !obj.isNull("multiplier")) {
                        _lastWinMultiplier.value = maxOf(0, obj.optInt("multiplier", _lastWinMultiplier.value))
                    }
                    val prevSeats = _seats.value
                    val prevPhase = _phase.value
                    val sArr = obj.optJSONArray("seats")
                    if (sArr != null) {
                        val parsed = (0 until sArr.length()).map { MahjongSeat.fromJson(sArr.getJSONObject(it)) }
                        parsed.filter { !it.isAI }.forEach { ps -> peerReadyMap[ps.peerDisplayName] = ps.isReady }
                        for (i in 0 until minOf(prevSeats.size, parsed.size)) {
                            if (parsed[i].discards.size > prevSeats[i].discards.size) {
                                audioMgr.gameRoomAudio.playSfx(GameRoomSfx.MJ_DISCARD)
                            } else if (parsed[i].melds.size > prevSeats[i].melds.size) {
                                val lastM = parsed[i].melds.lastOrNull()
                                audioMgr.gameRoomAudio.playSfx(if (lastM?.kind == MahjongMeldKind.PONG) GameRoomSfx.MJ_PONG else GameRoomSfx.MJ_KONG)
                            }
                        }
                        _seats.value = parsed
                        val idx = parsed.indexOfFirst { it.peerDisplayName == myKey || cleanPeerLabel(it.peerDisplayName) == cleanNickname() }
                        if (idx >= 0) _mySeatIndex.value = idx
                    }
                    _wallCount.value = obj.optInt("wallCount", _wallCount.value)
                    if (obj.has("totalRounds")) _totalRounds.value = obj.optInt("totalRounds")
                    if (obj.has("currentRound")) _currentRound.value = obj.optInt("currentRound")
                    if (obj.has("turnTimeLimit")) {
                        val t = obj.optInt("turnTimeLimit")
                        _turnTimeLimit.value = t; _turnRemainingSeconds.value = t
                    }
                    val wirePhase = obj.optString("phase")
                    val isMatchOverWire = obj.optBoolean("matchOver", false) ||
                        (wirePhase == "roundOver" && _totalRounds.value > 0 && _currentRound.value >= _totalRounds.value)
                    val newPhase = when {
                        wirePhase == "roundOver" && isMatchOverWire -> MahjongGamePhase.MATCH_OVER
                        wirePhase == "roundOver" -> MahjongGamePhase.ROUND_OVER
                        wirePhase == "playing" -> MahjongGamePhase.PLAYING
                        wirePhase == "claimWindow" -> MahjongGamePhase.CLAIM_WINDOW
                        wirePhase == "lobby" -> MahjongGamePhase.LOBBY
                        else -> _phase.value
                    }
                    if (newPhase == MahjongGamePhase.LOBBY) {
                        if (prevPhase != MahjongGamePhase.LOBBY) roundSettled = false
                        _myReady.value = _seats.value.getOrNull(_mySeatIndex.value)?.isReady ?: false
                    }
                    if (newPhase == MahjongGamePhase.PLAYING && (prevPhase == MahjongGamePhase.LOBBY || prevPhase == MahjongGamePhase.ROUND_OVER || prevPhase == MahjongGamePhase.MATCH_OVER)) {
                        roundSettled = false
                        _myReady.value = false
                        peerReadyMap.clear()
                    }
                    _phase.value = newPhase
                    _currentTurnSeat.value = obj.optInt("currentTurnSeat", _currentTurnSeat.value)
                    _drawnTileId.value = if (obj.has("drawnTileId") && !obj.isNull("drawnTileId")) obj.optString("drawnTileId").takeIf { it.isNotEmpty() && it != "null" } else null
                    _pendingClaim.value = MahjongPendingClaim.fromJson(obj.optJSONObject("pendingClaim"))
                    _winnerSeat.value = if (obj.has("winnerSeat") && !obj.isNull("winnerSeat")) obj.optInt("winnerSeat") else null
                    _winReason.value = obj.optString("winReason", _winReason.value)
                    _statusBanner.value = obj.optString("statusBanner", _statusBanner.value)
                    val isNowSettled = (newPhase == MahjongGamePhase.ROUND_OVER || newPhase == MahjongGamePhase.MATCH_OVER)
                    val wasSettled = (prevPhase == MahjongGamePhase.ROUND_OVER || prevPhase == MahjongGamePhase.MATCH_OVER)
                    if (isNowSettled && !wasSettled) {
                        roundSettled = true
                        val isForfeit = obj.optBoolean("forfeit", false)
                        val fSeat = obj.optInt("forfeitSeat", -1)
                        audioMgr.gameRoomAudio.playSfx(if (isForfeit && fSeat == _mySeatIndex.value) GameRoomSfx.DDZ_LOSE else if (_winnerSeat.value != null) GameRoomSfx.MJ_HU else GameRoomSfx.MJ_DRAW_GAME)
                        if (isOnlineMultiHumanCoinMatch) {
                            val myDelta = _seats.value.getOrNull(_mySeatIndex.value)?.lastRoundCoinDelta ?: 0
                            if (myDelta != 0) QQCoinBinder.applyLocalCoinDelta(context, myDelta)
                            refreshQQCoinsAsync()
                        }
                    }
                }
                "discardAction" -> {
                    if (isRoomAuthorityVal) {
                        val idx = _seats.value.indexOfFirst { it.peerDisplayName == senderName || cleanPeerLabel(it.peerDisplayName) == cleanPeerLabel(senderName) }
                        if (idx >= 0) executeDiscard(obj.optString("tileId"), idx)
                    }
                }
                "claimAction" -> {
                    if (isRoomAuthorityVal) {
                        val idx = _seats.value.indexOfFirst { it.peerDisplayName == senderName || cleanPeerLabel(it.peerDisplayName) == cleanPeerLabel(senderName) }
                        if (idx >= 0) handleClaimResponse(obj.optString("actionType"), idx)
                    }
                }
                "selfAction" -> {
                    if (isRoomAuthorityVal) {
                        val idx = _seats.value.indexOfFirst { it.peerDisplayName == senderName || cleanPeerLabel(it.peerDisplayName) == cleanPeerLabel(senderName) }
                        if (idx >= 0) {
                            val act = obj.optString("actionType")
                            if (act == "selfHu" && canDeclareSelfHu(idx)) executeWin(idx, null, null, true)
                            else if (act == "selfKong") {
                                val tile = _seats.value[idx].hand.firstOrNull { it.id == obj.optString("tileId") }
                                if (tile != null) executeSelfKong(tile, idx)
                            }
                        }
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Mahjong packet error: ${e.message}")
        }
    }

    // MARK: - Game Play
    fun startNewGame() {
        val inRoom = _isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection || _connectedPeerNames.value.isNotEmpty() || orderedRoomPeers.size > 1
        if (inRoom && !isRoomAuthorityVal) { _statusBanner.value = "⏳ 只有1号房主可以开启下一局"; return }
        // NEVER wrap back to round 1 automatically after final round (e.g. 3/3) finishes!
        if (_phase.value == MahjongGamePhase.MATCH_OVER ||
            (_phase.value == MahjongGamePhase.ROUND_OVER && _totalRounds.value > 0 && _currentRound.value >= _totalRounds.value)
        ) {
            returnToLobbyForNewMatch()
            return
        }
        cancelPendingAI()
        cancelAutoStart()
        roundSettled = false
        _myReady.value = false
        peerReadyMap.clear()
        if (!inRoom) { _isRoomAuthority.value = true; _mySeatIndex.value = 0 }
        if (_phase.value == MahjongGamePhase.ROUND_OVER) {
            _currentRound.value += 1
        }
        rebuildLobbySeats(forceRebuild = true)

        val deck = mutableListOf<MahjongTile>()
        for (s in listOf(MahjongSuit.WAN, MahjongSuit.TIAO, MahjongSuit.TONG)) {
            for (r in 1..9) for (c in 0 until 4) deck.add(MahjongTile("${s.code}_${r}_$c", s, r))
        }
        for (r in 1..6) for (c in 0 until 4) deck.add(MahjongTile("H_${r}_$c", MahjongSuit.HONOR, r))
        for (c in 0 until 4) deck.add(MahjongTile("Z_0_$c", MahjongSuit.ZHONG, 0))
        deck.shuffle()

        val dealerIdx = (_currentRound.value - 1) % 4
        var ptr = 0
        val dealtSeats = _seats.value.mapIndexed { idx, s ->
            val cnt = if (idx == dealerIdx) 14 else 13
            val h = if (idx == dealerIdx) {
                MahjongEvaluator.sortHand(deck.subList(ptr, ptr + 13)) + deck[ptr + 13]
            } else {
                MahjongEvaluator.sortHand(deck.subList(ptr, ptr + 13))
            }
            ptr += cnt
            s.copy(hand = h, melds = emptyList(), discards = emptyList(), isDealer = idx == dealerIdx, lastActionText = "")
        }
        wall.clear()
        wall.addAll(deck.subList(ptr, deck.size))
        _wallCount.value = wall.size
        _seats.value = dealtSeats
        _selectedTileId.value = null
        _drawnTileId.value = dealtSeats[dealerIdx].hand.lastOrNull()?.id
        _pendingClaim.value = null
        _winnerSeat.value = null
        _winReason.value = ""
        _horseTiles.value = emptyList()
        _hitHorseIds.value = emptySet()
        _lastWinScoreDelta.value = 0
        _lastWinMultiplier.value = 1
        _activeDiscardFlight.value = null
        _phase.value = MahjongGamePhase.PLAYING
        _currentTurnSeat.value = dealerIdx
        _turnRemainingSeconds.value = if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 25
        _statusBanner.value = "🀄 第 ${_currentRound.value} 局开始！[${dealtSeats[dealerIdx].name}] 坐庄先出牌 (红中=赖子)"
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.MJ_DRAW)
        broadcastFullStateSync()
        scheduleAIActionIfNeeded()
    }

    fun selectOrDiscardTile(tile: MahjongTile) {
        if (_phase.value != MahjongGamePhase.PLAYING || _currentTurnSeat.value != _mySeatIndex.value) return
        if (_selectedTileId.value == tile.id) _selectedTileId.value = null else _selectedTileId.value = tile.id
    }

    fun discardTile(tile: MahjongTile) {
        if (_phase.value != MahjongGamePhase.PLAYING || _currentTurnSeat.value != _mySeatIndex.value) return
        if (!isRoomAuthorityVal) {
            sendPacketJson(JSONObject().apply {
                put("kind", "discardAction"); put("roomCode", wireRoomCode())
                put("senderPeerName", myPeerKey()); put("senderCharId", _myChar.value.charId); put("tileId", tile.id)
            })
            _selectedTileId.value = null
            return
        }
        executeDiscard(tile.id, _mySeatIndex.value)
        _selectedTileId.value = null
    }

    fun canDeclareSelfHu(seatIdx: Int = _mySeatIndex.value): Boolean {
        // 广东红中麻将：只能摸牌自摸胡，碰牌后 _drawnTileId == null 禁止直接胡牌，必须先打出一张牌！
        if (_phase.value != MahjongGamePhase.PLAYING || _currentTurnSeat.value != seatIdx || _drawnTileId.value == null) return false
        val s = _seats.value.getOrNull(seatIdx) ?: return false
        return MahjongEvaluator.canWin(s.hand, s.melds.size)
    }

    fun selfKongOptions(seatIdx: Int = _mySeatIndex.value): List<MahjongTile> {
        if (_phase.value != MahjongGamePhase.PLAYING || _currentTurnSeat.value != seatIdx) return emptyList()
        val s = _seats.value.getOrNull(seatIdx) ?: return emptyList()
        val res = mutableListOf<MahjongTile>()
        s.hand.filter { !it.isLaizi }.groupBy { "${it.suit.code}_${it.rank}" }.values.forEach { if (it.size == 4) res.add(it[0]) }
        s.melds.filter { it.kind == MahjongMeldKind.PONG }.forEach { m ->
            s.hand.firstOrNull { it.suit == m.tile.suit && it.rank == m.tile.rank }?.let { res.add(it) }
        }
        return res
    }

    fun declareSelfHu() {
        if (!canDeclareSelfHu(_mySeatIndex.value)) return
        if (!isRoomAuthorityVal) {
            sendPacketJson(JSONObject().apply {
                put("kind", "selfAction"); put("roomCode", wireRoomCode())
                put("senderPeerName", myPeerKey()); put("senderCharId", _myChar.value.charId); put("actionType", "selfHu")
            })
            return
        }
        executeWin(_mySeatIndex.value, null, null, true)
    }

    fun declareSelfKong(tile: MahjongTile) {
        if (_phase.value != MahjongGamePhase.PLAYING || _currentTurnSeat.value != _mySeatIndex.value) return
        if (!isRoomAuthorityVal) {
            sendPacketJson(JSONObject().apply {
                put("kind", "selfAction"); put("roomCode", wireRoomCode())
                put("senderPeerName", myPeerKey()); put("senderCharId", _myChar.value.charId); put("tileId", tile.id); put("actionType", "selfKong")
            })
            return
        }
        executeSelfKong(tile, _mySeatIndex.value)
    }

    fun sendClaimResponse(action: String) {
        if (_phase.value != MahjongGamePhase.CLAIM_WINDOW) return
        if (!isRoomAuthorityVal) {
            sendPacketJson(JSONObject().apply {
                put("kind", "claimAction"); put("roomCode", wireRoomCode())
                put("senderPeerName", myPeerKey()); put("senderCharId", _myChar.value.charId); put("actionType", action)
            })
            return
        }
        handleClaimResponse(action, _mySeatIndex.value)
    }

    private fun handleTimeout() {
        if (_phase.value == MahjongGamePhase.CLAIM_WINDOW) resolveClaimAsAllPass()
        else if (_phase.value == MahjongGamePhase.PLAYING) {
            val actor = _currentTurnSeat.value
            val s = _seats.value.getOrNull(actor) ?: return
            if (s.hand.isNotEmpty()) executeDiscard(MahjongEvaluator.bestAIDiscard(s.hand, s.melds.size, _aiDifficulty.value).id, actor)
        }
    }

    private fun executeSelfKong(tile: MahjongTile, actor: Int) {
        val cur = _seats.value.toMutableList()
        val s = cur.getOrNull(actor) ?: return
        val inHand = s.hand.filter { it.suit == tile.suit && it.rank == tile.rank }
        val kongLabel = if (inHand.size == 4) "暗杠" else "补杠"
        val isOnlineCoins = isOnlineMultiHumanCoinMatch
        val newSeats = if (inHand.size == 4) {
            val rem = s.hand.filterNot { it.suit == tile.suit && it.rank == tile.rank }
            val melds = s.melds + MahjongMeld(UUID.randomUUID().toString(), MahjongMeldKind.CONCEALED_KONG, tile)
            cur.mapIndexed { idx, seat ->
                val sc = if (isOnlineCoins) seat.score else (seat.score + if (idx == actor) 3 else -1)
                if (idx == actor) seat.copy(hand = rem, melds = melds, score = sc, lastActionText = "暗杠 ${tile.fullName}") else seat.copy(score = sc)
            }
        } else {
            val rem = s.hand.toMutableList()
            val hIdx = rem.indexOfFirst { it.suit == tile.suit && it.rank == tile.rank }
            if (hIdx >= 0) rem.removeAt(hIdx)
            val melds = s.melds.map { if (it.kind == MahjongMeldKind.PONG && it.tile.suit == tile.suit && it.tile.rank == tile.rank) it.copy(kind = MahjongMeldKind.EXPOSED_KONG) else it }
            cur.mapIndexed { idx, seat ->
                val sc = if (isOnlineCoins) seat.score else (seat.score + if (idx == actor) 3 else -1)
                if (idx == actor) seat.copy(hand = rem, melds = melds, score = sc, lastActionText = "补杠 ${tile.fullName}") else seat.copy(score = sc)
            }
        }
        _seats.value = newSeats
        triggerClaimEvent(actor, kongLabel, tile)
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.MJ_KONG)
        drawTileForSeat(actor, "🔥 [${s.name}] 杠牌补摸")
    }

    private fun executeDiscard(tileId: String, actor: Int) {
        if (_phase.value != MahjongGamePhase.PLAYING || _currentTurnSeat.value != actor) return
        val cur = _seats.value.toMutableList()
        val s = cur.getOrNull(actor) ?: return
        val tile = s.hand.firstOrNull { it.id == tileId } ?: return
        val newHand = MahjongEvaluator.sortHand(s.hand.filterNot { it.id == tileId })
        cur[actor] = s.copy(hand = newHand, discards = s.discards + tile, lastActionText = "打出 ${tile.fullName}")
        _seats.value = cur
        _drawnTileId.value = null
        triggerDiscardFlight(actor, tile)
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.MJ_DISCARD)

        val huSeats = mutableListOf<Int>()
        val kongSeats = mutableListOf<Int>()
        val pongSeats = mutableListOf<Int>()
        if (!tile.isLaizi) {
            for (off in 1..3) {
                val sIdx = (actor + off) % 4
                val cand = cur[sIdx]
                // 只能自摸，不能点炮
                val same = cand.hand.count { it.suit == tile.suit && it.rank == tile.rank }
                if (same >= 3) kongSeats.add(sIdx)
                if (same >= 2) pongSeats.add(sIdx)
            }
        }
        if (huSeats.isNotEmpty() || kongSeats.isNotEmpty() || pongSeats.isNotEmpty()) {
            _pendingClaim.value = MahjongPendingClaim(actor, tile, huSeats, kongSeats, pongSeats, emptyList())
            _phase.value = MahjongGamePhase.CLAIM_WINDOW
            _turnRemainingSeconds.value = minOf(12, if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 12)
            _statusBanner.value = "⚡ [${s.name}] 打出 ${tile.fullName}！等待响应 胡/杠/碰"
            broadcastFullStateSync()
            scheduleAIClaimIfNeeded()
        } else {
            drawTileForSeat((actor + 1) % 4)
        }
    }

    private fun handleClaimResponse(action: String, seatIdx: Int) {
        val cl = _pendingClaim.value ?: return
        if (action == "hu" && cl.eligibleHuSeats.contains(seatIdx)) {
            val cur = _seats.value.toMutableList()
            cur[cl.discarderSeat] = cur[cl.discarderSeat].copy(discards = cur[cl.discarderSeat].discards.dropLast(1))
            _seats.value = cur
            executeWin(seatIdx, cl.discarderSeat, cl.tile, false)
            return
        }
        if (action == "kong" && cl.eligibleKongSeats.contains(seatIdx)) {
            if (cl.eligibleHuSeats.any { !cl.passedSeats.contains(it) && it != seatIdx }) return
            val cur = _seats.value.toMutableList()
            val isOnlineCoins = isOnlineMultiHumanCoinMatch
            lastKongFromSeat = cl.discarderSeat
            cur[cl.discarderSeat] = cur[cl.discarderSeat].copy(
                discards = cur[cl.discarderSeat].discards.dropLast(1),
                score = if (isOnlineCoins) cur[cl.discarderSeat].score else cur[cl.discarderSeat].score - 3
            )
            val s = cur[seatIdx]
            cur[seatIdx] = s.copy(
                hand = s.hand.filterNot { it.suit == cl.tile.suit && it.rank == cl.tile.rank },
                melds = s.melds + MahjongMeld(UUID.randomUUID().toString(), MahjongMeldKind.EXPOSED_KONG, cl.tile),
                score = if (isOnlineCoins) s.score else s.score + 3,
                lastActionText = "明杠 ${cl.tile.fullName}"
            )
            triggerClaimEvent(seatIdx, "明杠", cl.tile)
            _seats.value = cur
            _pendingClaim.value = null
            _phase.value = MahjongGamePhase.PLAYING
            audioMgr.gameRoomAudio.playSfx(GameRoomSfx.MJ_KONG)
            drawTileForSeat(seatIdx, "🔥 [${s.name}] 明杠 ${cl.tile.fullName} 补牌")
            return
        }
        if (action == "pong" && cl.eligiblePongSeats.contains(seatIdx)) {
            if (cl.eligibleHuSeats.any { !cl.passedSeats.contains(it) && it != seatIdx }) return
            val cur = _seats.value.toMutableList()
            cur[cl.discarderSeat] = cur[cl.discarderSeat].copy(discards = cur[cl.discarderSeat].discards.dropLast(1))
            val s = cur[seatIdx]
            var remCnt = 0
            val newH = s.hand.filterNot {
                if (remCnt < 2 && it.suit == cl.tile.suit && it.rank == cl.tile.rank) { remCnt++; true } else false
            }
            cur[seatIdx] = s.copy(hand = newH, melds = s.melds + MahjongMeld(UUID.randomUUID().toString(), MahjongMeldKind.PONG, cl.tile), lastActionText = "碰 ${cl.tile.fullName}")
            triggerClaimEvent(seatIdx, "碰", cl.tile)
            _seats.value = cur
            _pendingClaim.value = null
            _phase.value = MahjongGamePhase.PLAYING
            _currentTurnSeat.value = seatIdx
            _turnRemainingSeconds.value = if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 25
            _statusBanner.value = "💥 [${s.name}] 碰了 ${cl.tile.fullName}！请出牌"
            audioMgr.gameRoomAudio.playSfx(GameRoomSfx.MJ_PONG)
            broadcastFullStateSync()
            scheduleAIActionIfNeeded()
            return
        }
        if (action == "pass") {
            val newPassed = (cl.passedSeats + seatIdx).distinct()
            val updated = cl.copy(passedSeats = newPassed)
            _pendingClaim.value = updated
            val rem = (cl.eligibleHuSeats + cl.eligibleKongSeats + cl.eligiblePongSeats).toSet() - newPassed.toSet()
            if (rem.isEmpty()) resolveClaimAsAllPass() else { broadcastFullStateSync(); scheduleAIClaimIfNeeded() }
        }
    }

    private fun resolveClaimAsAllPass() {
        val cl = _pendingClaim.value ?: return
        _pendingClaim.value = null
        drawTileForSeat((cl.discarderSeat + 1) % 4)
    }

    private fun drawTileForSeat(seatIdx: Int, bannerPrefix: String? = null) {
        if (wall.isEmpty()) {
            val isMatchComplete = (_totalRounds.value > 0 && _currentRound.value >= _totalRounds.value)
            _phase.value = if (isMatchComplete) MahjongGamePhase.MATCH_OVER else MahjongGamePhase.ROUND_OVER
            _winnerSeat.value = null
            _lastWinMultiplier.value = 0
            _winReason.value = "荒庄流局（牌墙已摸完）"
            _statusBanner.value = if (isMatchComplete) {
                "🏆 整场结束 (${_totalRounds.value}/${_totalRounds.value}局) · 末局荒庄流局"
            } else {
                "🌊 本局流局，无人胡牌！"
            }
            _seats.value = _seats.value.map { it.copy(lastRoundCoinDelta = 0) }
            audioMgr.gameRoomAudio.playSfx(GameRoomSfx.MJ_DRAW_GAME)
            broadcastFullStateSync()
            return
        }
        val drawn = wall.removeAt(0)
        _wallCount.value = wall.size
        val cur = _seats.value.toMutableList()
        val s = cur[seatIdx]
        cur[seatIdx] = s.copy(hand = s.hand + drawn)
        _seats.value = cur
        _drawnTileId.value = drawn.id
        if (seatIdx == _mySeatIndex.value) {
            audioMgr.gameRoomAudio.playSfx(GameRoomSfx.MJ_DRAW)
        }
        _phase.value = MahjongGamePhase.PLAYING
        _currentTurnSeat.value = seatIdx
        _turnRemainingSeconds.value = if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 25
        _statusBanner.value = bannerPrefix ?: "🀄 轮到 [${s.name}] 摸牌出牌 (余 ${wall.size} 张)"
        broadcastFullStateSync()
        scheduleAIActionIfNeeded()
    }

    private fun executeWin(winner: Int, loser: Int?, winningTile: MahjongTile?, isSelfDrawn: Boolean) {
        if (roundSettled) return
        roundSettled = true
        cancelPendingAI()
        val cur = _seats.value.toMutableList()
        if (winningTile != null) {
            cur[winner] = cur[winner].copy(hand = MahjongEvaluator.sortHand(cur[winner].hand + winningTile))
        }
        val laizi = cur[winner].hand.count { it.isLaizi } + cur[winner].melds.count { it.tile.isLaizi }
        val hasRedDragon = (laizi > 0)
        _lastWinHasRedDragon.value = hasRedDragon

        // 广东红中麻将摸马规则：有红中摸4个马，无红中摸6个马（1、5、9、红中为中马）！
        val targetHorses = if (hasRedDragon) 4 else 6
        val horseCount = minOf(targetHorses, wall.size)
        val drawnHorses = mutableListOf<MahjongTile>()
        val hitIds = mutableSetOf<String>()
        val horseNames = mutableListOf<String>()
        var horseHits = 0
        repeat(horseCount) {
            val h = wall.removeAt(0)
            drawnHorses.add(h)
            val isHit = h.isLaizi || ((h.suit == MahjongSuit.WAN || h.suit == MahjongSuit.TIAO || h.suit == MahjongSuit.TONG) && (h.rank == 1 || h.rank == 5 || h.rank == 9))
            if (isHit) {
                horseHits++
                hitIds.add(h.id)
                horseNames.add(h.fullName)
            }
        }
        _horseTiles.value = drawnHorses
        _hitHorseIds.value = hitIds
        _wallCount.value = wall.size

        val rawMult = (2 + horseHits) * (if (laizi >= 4) 2 else if (hasRedDragon) 1 else 2)
        val mult = clampMultiplier(rawMult)
        _lastWinMultiplier.value = mult
        lastHitMaCount = horseHits
        val unitAnte = effectiveAnte()
        val stake = unitAnte * mult
        val capLabel = QQCoinBinder.formatMultiplierCap(_maxMultiplier.value)
        val isMultiHuman = cur.count { !it.isAI } > 1
        val isOnlineCoins = isOnlineMultiHumanCoinMatch
        val settled = if (isMultiHuman) {
            val winnerIsHuman = !cur[winner].isAI
            val otherHumanCount = cur.indices.count { !cur[it].isAI && it != winner }
            _lastWinScoreDelta.value = if (winnerIsHuman) stake * otherHumanCount else 0
            cur.mapIndexed { idx, s ->
                if (s.isAI) {
                    s.copy(
                        qqCoins = 1000,
                        score = 1000,
                        sessionCoinDelta = 0,
                        lastRoundCoinDelta = 0,
                        lastActionText = if (idx == winner) "🎉 自摸胡!" else s.lastActionText
                    )
                } else {
                    val d = if (!winnerIsHuman) 0 else if (idx == winner) stake * otherHumanCount else -stake
                    val baseBal = s.qqCoins ?: (if (s.id == _mySeatIndex.value && QQCoinBinder.isBound) QQCoinBinder.coins.value else 1000)
                    s.copy(
                        qqCoins = maxOf(0, baseBal + d),
                        sessionCoinDelta = s.sessionCoinDelta + d,
                        lastRoundCoinDelta = d,
                        lastActionText = if (idx == winner) "🎉 自摸胡!" else s.lastActionText
                    )
                }
            }
        } else {
            _lastWinScoreDelta.value = 0
            cur.mapIndexed { idx, s ->
                if (s.isAI) {
                    s.copy(qqCoins = 1000, score = 1000, sessionCoinDelta = 0, lastRoundCoinDelta = 0, lastActionText = if (idx == winner) "🎉 自摸胡!" else s.lastActionText)
                } else {
                    s.copy(lastRoundCoinDelta = 0, lastActionText = if (idx == winner) "🎉 自摸胡!" else s.lastActionText)
                }
            }
        }
        _seats.value = settled
        _pendingClaim.value = null
        _winnerSeat.value = winner
        val ruleTag = if (hasRedDragon) "有红中摸4马" else "无红中摸6马"
        val capTag = if (_maxMultiplier.value > 0 && rawMult > mult) "·封顶${_maxMultiplier.value}倍" else "·$capLabel"
        val horseDesc = if (horseCount > 0) " · $ruleTag · 摸马中${horseHits}匹${if (horseNames.isNotEmpty()) "[${horseNames.joinToString(",")}]" else ""}" else ""
        _winReason.value = (if (laizi >= 4) "四红中自摸" else "自摸胡牌") + " (底注${unitAnte}🪙·x$mult$capTag)" + horseDesc
        val isMatchComplete = (_totalRounds.value > 0 && _currentRound.value >= _totalRounds.value)
        _phase.value = if (isMatchComplete) MahjongGamePhase.MATCH_OVER else MahjongGamePhase.ROUND_OVER
        _statusBanner.value = if (isMatchComplete) {
            "🏆 整场结束 (${_totalRounds.value}/${_totalRounds.value}局)！[${settled[winner].name}] ${_winReason.value}"
        } else {
            "🎉 恭喜 [${settled[winner].name}] ${_winReason.value}！"
        }
        audioMgr.gameRoomAudio.playSfx(if (isSelfDrawn) GameRoomSfx.MJ_ZIMO else GameRoomSfx.MJ_HU)
        if (isOnlineCoins) {
            val myDelta = settled.getOrNull(_mySeatIndex.value)?.lastRoundCoinDelta ?: 0
            if (myDelta != 0) QQCoinBinder.applyLocalCoinDelta(context, myDelta)
            refreshQQCoinsAsync()
        }
        runCatching {
            val myCoinDelta = settled.getOrNull(_mySeatIndex.value)?.lastRoundCoinDelta ?: 0
            val detail = if (isMultiHuman) {
                "${_winReason.value}，真人金币 ${if (myCoinDelta >= 0) "+$myCoinDelta" else "$myCoinDelta"}"
            } else {
                "${_winReason.value}"
            }
            com.tomy.httnavicompanion.HTTNaviApp.instance.localLLMManager.recordGameOutcome(
                "广东红中麻将",
                winner == _mySeatIndex.value,
                detail
            )
        }
        broadcastFullStateSync()
    }

    private fun scheduleAIActionIfNeeded() {
        cancelPendingAI()
        if (!isRoomAuthorityVal || _phase.value != MahjongGamePhase.PLAYING) return
        val turn = _currentTurnSeat.value
        val s = _seats.value.getOrNull(turn) ?: return
        if (!s.isAI) return
        val r = Runnable {
            aiRunnable = null
            if (!isRoomAuthorityVal || _phase.value != MahjongGamePhase.PLAYING || _currentTurnSeat.value != turn) return@Runnable
            if (canDeclareSelfHu(turn)) { executeWin(turn, null, null, true); return@Runnable }
            val k = selfKongOptions(turn).firstOrNull()
            if (k != null) { executeSelfKong(k, turn); return@Runnable }
            val d = MahjongEvaluator.bestAIDiscard(_seats.value[turn].hand, _seats.value[turn].melds.size, _aiDifficulty.value)
            executeDiscard(d.id, turn)
        }
        aiRunnable = r
        mainHandler.postDelayed(r, 1650L)
    }

    private fun scheduleAIClaimIfNeeded() {
        cancelPendingAI()
        if (!isRoomAuthorityVal || _phase.value != MahjongGamePhase.CLAIM_WINDOW) return
        val cl = _pendingClaim.value ?: return
        val humanPending = (cl.eligibleHuSeats + cl.eligibleKongSeats + cl.eligiblePongSeats).toSet() - cl.passedSeats.toSet()
        if (humanPending.any { _seats.value.getOrNull(it)?.isAI == false }) return
        val r = Runnable {
            aiRunnable = null
            val c = _pendingClaim.value ?: return@Runnable
            if (!isRoomAuthorityVal || _phase.value != MahjongGamePhase.CLAIM_WINDOW) return@Runnable
            val hu = c.eligibleHuSeats.firstOrNull { _seats.value.getOrNull(it)?.isAI == true && !c.passedSeats.contains(it) }
            val kong = c.eligibleKongSeats.firstOrNull { _seats.value.getOrNull(it)?.isAI == true && !c.passedSeats.contains(it) }
            val pong = c.eligiblePongSeats.firstOrNull { _seats.value.getOrNull(it)?.isAI == true && !c.passedSeats.contains(it) }
            when {
                hu != null -> handleClaimResponse("hu", hu)
                kong != null -> handleClaimResponse("kong", kong)
                pong != null -> if (_aiDifficulty.value == MahjongAIDifficulty.CASUAL && (0..2).random() == 0) handleClaimResponse("pass", pong) else handleClaimResponse("pong", pong)
                else -> resolveClaimAsAllPass()
            }
        }
        aiRunnable = r
        mainHandler.postDelayed(r, 750L)
    }
}
