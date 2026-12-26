package com.tomy.httnavicompanion.audio

import android.annotation.SuppressLint
import android.bluetooth.*
import android.bluetooth.le.*
import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.util.Base64
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import okhttp3.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.*
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

enum class CardSuit(val symbol: String, val isRed: Boolean) {
    SPADE("♠", false),
    HEART("♥", true),
    CLUB("♣", false),
    DIAMOND("♦", true),
    JOKER("🃏", true)
}

data class DoudizhuCard(
    val id: String,
    val rank: Int, // 3..15 (11=J,12=Q,13=K,14=A,15=2), 16=SmallJoker, 17=BigJoker
    val suit: CardSuit
) {
    val rankLabel: String
        get() = when (rank) {
            11 -> "J"
            12 -> "Q"
            13 -> "K"
            14 -> "A"
            15 -> "2"
            16 -> "小王"
            17 -> "大王"
            else -> rank.toString()
        }

    val isRedCard: Boolean
        get() = when (rank) {
            17 -> true
            16 -> false
            else -> suit.isRed
        }

    val cardImageKey: String
        get() = when (rank) {
            16 -> "joker_16"
            17 -> "joker_17"
            else -> "${suit.symbol}_$rank"
        }

    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("rank", rank)
        put("suit", suit.symbol)
    }

    companion object {
        fun fromJson(obj: JSONObject): DoudizhuCard {
            val rank = obj.optInt("rank")
            val sSym = obj.optString("suit", "♠")
            val suit = CardSuit.values().firstOrNull { it.symbol == sSym }
                ?: if (rank >= 16) CardSuit.JOKER else CardSuit.SPADE
            val defaultId = if (rank >= 16) "joker_$rank" else "${suit.symbol}_$rank"
            val rawId = obj.optString("id").ifBlank { defaultId }
            return DoudizhuCard(rawId, rank, suit)
        }
    }
}

enum class DoudizhuHandType(val wireName: String, val label: String) {
    INVALID("invalid", "无效牌型"),
    SINGLE("single", "单张"),
    PAIR("pair", "对子"),
    TRIPLE("triple", "三张"),
    TRIPLE_ONE("tripleWithOne", "三带一"),
    TRIPLE_PAIR("tripleWithPair", "三带二"),
    STRAIGHT("straight", "顺子"),
    DOUBLE_STRAIGHT("consecutivePairs", "连对"),
    AIRPLANE("airplane", "飞机"),
    FOUR_WITH_TWO("fourWithTwo", "四带二"),
    BOMB("bomb", "💥 炸弹!"),
    ROCKET("rocket", "🚀 王炸!!")
}

data class EvaluatedDoudizhuHand(
    val type: DoudizhuHandType,
    val mainRank: Int,
    val length: Int,
    val cards: List<DoudizhuCard>
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("category", type.wireName)
        put("primaryRank", mainRank)
        put("length", length)
        put("cards", JSONArray().apply { cards.forEach { put(it.toJson()) } })
    }

    companion object {
        fun fromJson(obj: JSONObject?): EvaluatedDoudizhuHand? {
            if (obj == null) return null
            val catStr = obj.optString("category", "invalid")
            val t = DoudizhuHandType.values().firstOrNull { it.wireName == catStr } ?: DoudizhuHandType.INVALID
            if (t == DoudizhuHandType.INVALID) return null
            val pRank = obj.optInt("primaryRank")
            val len = obj.optInt("length")
            val arr = obj.optJSONArray("cards") ?: JSONArray()
            val list = (0 until arr.length()).map { DoudizhuCard.fromJson(arr.getJSONObject(it)) }
            return EvaluatedDoudizhuHand(t, pRank, len, list)
        }
    }
}

enum class DoudizhuGamePhase(val wireName: String) {
    LOBBY("lobby"),
    BIDDING("bidding"),
    PLAYING("playing"),
    FINISHED("roundOver"),
    MATCH_OVER("roundOver")
}

enum class DoudizhuNetworkMode {
    FACE_TO_FACE_P2P,
    ONLINE_SERVER
}

enum class DoudizhuAIDifficulty(val label: String) {
    CASUAL("休闲 AI"),
    STANDARD("标准 AI"),
    MASTER("大师 AI")
}

data class DiscoveredP2PRoom(
    val id: String,
    val roomCode: String,
    val hostName: String,
    val hostCharId: Int,
    val hostAddress: String,
    val port: Int,
    val isBluetooth: Boolean = false,
    val isBle: Boolean = false,
    val bleDevice: BluetoothDevice? = null
)

data class DoudizhuPlayerSeat(
    val seatIndex: Int,
    val name: String,
    val character: CharacterFilter,
    val isAI: Boolean,
    val peerDisplayName: String = "",
    val isLandlord: Boolean = false,
    val hand: List<DoudizhuCard> = emptyList(),
    val lastPlayed: List<DoudizhuCard> = emptyList(),
    val lastActionText: String = "",
    val passedLast: Boolean = false,
    val score: Int = 1000,
    val qqCoins: Int? = null,
    val sessionCoinDelta: Int = 0,
    val lastRoundCoinDelta: Int = 0,
    val isReady: Boolean = isAI
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", seatIndex)
        put("name", name)
        put("characterId", character.charId)
        put("isAI", isAI)
        put("peerDisplayName", peerDisplayName)
        put("isLandlord", isLandlord)
        put("lastActionText", lastActionText)
        put("score", score)
        if (qqCoins != null) put("qqCoins", qqCoins)
        put("sessionCoinDelta", sessionCoinDelta)
        put("lastRoundCoinDelta", lastRoundCoinDelta)
        put("isReady", isReady)
        put("hand", JSONArray().apply { hand.forEach { put(it.toJson()) } })
        put("lastPlayedCards", JSONArray().apply { lastPlayed.forEach { put(it.toJson()) } })
    }

    companion object {
        fun fromJson(obj: JSONObject): DoudizhuPlayerSeat {
            val sid = obj.optInt("id")
            val name = obj.optString("name")
            val cid = obj.optInt("characterId", 1)
            val ch = CharacterFilter.fiveIndividuals.firstOrNull { it.charId == cid } ?: CharacterFilter.YUI
            val isAI = obj.optBoolean("isAI", false)
            val peer = obj.optString("peerDisplayName", "")
            val isL = obj.optBoolean("isLandlord", false)
            val lastAct = obj.optString("lastActionText", "")
            val score = obj.optInt("score", 1000)
            val qqCoins = if (obj.has("qqCoins") && !obj.isNull("qqCoins")) obj.optInt("qqCoins") else null
            val sessionCoinDelta = obj.optInt("sessionCoinDelta", 0)
            val lastRoundCoinDelta = obj.optInt("lastRoundCoinDelta", 0)
            val isReady = obj.optBoolean("isReady", isAI)
            val hArr = obj.optJSONArray("hand") ?: JSONArray()
            val hand = (0 until hArr.length()).map { DoudizhuCard.fromJson(hArr.getJSONObject(it)) }
            val lpArr = obj.optJSONArray("lastPlayedCards") ?: JSONArray()
            val lastPlayed = (0 until lpArr.length()).map { DoudizhuCard.fromJson(lpArr.getJSONObject(it)) }
            return DoudizhuPlayerSeat(sid, name, ch, isAI, peer, isL, hand, lastPlayed, lastAct, lastAct == "不出", score, qqCoins, sessionCoinDelta, lastRoundCoinDelta, isReady)
        }
    }
}

class DoudizhuEngine(private val context: Context, private val audioMgr: AudioPlayerManager) {
    private val TAG = "DoudizhuEngine"
    private val mainHandler = Handler(Looper.getMainLooper())
    private val btSppUuid: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    private val bleServiceUuid: UUID = UUID.fromString("E0B86100-3510-4B2C-9000-4B4F4E44445A")
    private val bleCharUuid: UUID = UUID.fromString("E0B86101-3510-4B2C-9000-4B4F4E44445A")
    private val tcpPort = 47789
    private val wsPort = 47790
    private val udpBroadcastPort = 47788

    // Network Mode & Server Settings (matches iOS v1.6.3)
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

    private val _myNickname = MutableStateFlow(Build.MODEL.ifBlank { "轻音车友" })
    val myNickname: StateFlow<String> = _myNickname

    private val _myChar = MutableStateFlow(CharacterFilter.YUI)
    val myChar: StateFlow<CharacterFilter> = _myChar

    private val _isHostingRoom = MutableStateFlow(false)
    val isHostingRoom: StateFlow<Boolean> = _isHostingRoom

    private val _isScanningRooms = MutableStateFlow(false)
    val isScanningRooms: StateFlow<Boolean> = _isScanningRooms

    private val _isServerConnected = MutableStateFlow(false)
    val isServerConnected: StateFlow<Boolean> = _isServerConnected

    private val _connectedPeerNames = MutableStateFlow<List<String>>(emptyList())
    val connectedPeerNames: StateFlow<List<String>> = _connectedPeerNames

    private val _discoveredRooms = MutableStateFlow<List<DiscoveredP2PRoom>>(emptyList())
    val discoveredRooms: StateFlow<List<DiscoveredP2PRoom>> = _discoveredRooms

    private val _mySeatIndex = MutableStateFlow(0)
    val mySeatIndex: StateFlow<Int> = _mySeatIndex

    // Room Rules (1:1 match with iOS screenshots)
    private val _totalRounds = MutableStateFlow(3) // 3, 5, 10, 0=无限局
    val totalRounds: StateFlow<Int> = _totalRounds

    private val _currentRound = MutableStateFlow(1)
    val currentRound: StateFlow<Int> = _currentRound

    private val _ante = MutableStateFlow(QQCoinBinder.normalizeAnte(QQCoinBinder.coinAnte.value)) // 1, 3, 5 金币
    val ante: StateFlow<Int> = _ante

    private val _baseScore = MutableStateFlow(_ante.value)
    val baseScore: StateFlow<Int> = _baseScore

    private val _maxMultiplier = MutableStateFlow(32) // 8, 16, 32, 64, 0=不封顶
    val maxMultiplier: StateFlow<Int> = _maxMultiplier
    val capMultiplier: StateFlow<Int> get() = _maxMultiplier

    private val _turnTimeLimit = MutableStateFlow(25) // 15, 25, 30, 0=不限时
    val turnTimeLimit: StateFlow<Int> = _turnTimeLimit

    private val _turnRemainingSeconds = MutableStateFlow(25)
    val turnRemainingSeconds: StateFlow<Int> = _turnRemainingSeconds

    private val _allowCardCounter = MutableStateFlow(true)
    val allowCardCounter: StateFlow<Boolean> = _allowCardCounter

    private val _aiDifficulty = MutableStateFlow(DoudizhuAIDifficulty.STANDARD)
    val aiDifficulty: StateFlow<DoudizhuAIDifficulty> = _aiDifficulty

    // Game State
    private val _phase = MutableStateFlow(DoudizhuGamePhase.LOBBY)
    val phase: StateFlow<DoudizhuGamePhase> = _phase

    private val _seats = MutableStateFlow<List<DoudizhuPlayerSeat>>(emptyList())
    val seats: StateFlow<List<DoudizhuPlayerSeat>> = _seats

    private val _holeCards = MutableStateFlow<List<DoudizhuCard>>(emptyList())
    val holeCards: StateFlow<List<DoudizhuCard>> = _holeCards

    private val _selectedCardIds = MutableStateFlow<Set<String>>(emptySet())
    val selectedCardIds: StateFlow<Set<String>> = _selectedCardIds

    private val _currentTurnSeat = MutableStateFlow(0)
    val currentTurnSeat: StateFlow<Int> = _currentTurnSeat

    private val _highestBid = MutableStateFlow(0)
    val highestBid: StateFlow<Int> = _highestBid

    private val _highestBidderSeat = MutableStateFlow(-1)
    val highestBidderSeat: StateFlow<Int> = _highestBidderSeat

    private val _bidsCount = MutableStateFlow(0)
    val bidsCount: StateFlow<Int> = _bidsCount

    private val _multiplier = MutableStateFlow(1)
    val multiplier: StateFlow<Int> = _multiplier

    private val _lastSpringLabel = MutableStateFlow("")
    val lastSpringLabel: StateFlow<String> = _lastSpringLabel

    private val playCountsBySeat = IntArray(3)

    private val _lastValidHand = MutableStateFlow<EvaluatedDoudizhuHand?>(null)
    val lastValidHand: StateFlow<EvaluatedDoudizhuHand?> = _lastValidHand

    private val _lastPlaySeat = MutableStateFlow(-1)
    val lastPlaySeat: StateFlow<Int> = _lastPlaySeat

    private val _winnerSeat = MutableStateFlow<Int?>(null)
    val winnerSeat: StateFlow<Int?> = _winnerSeat

    private val _statusBanner = MutableStateFlow("欢迎来到放课后茶会斗地主！支持与 iOS / 安卓面对面或局域网联机")
    val statusBanner: StateFlow<String> = _statusBanner

    private val _playedCardsHistory = MutableStateFlow<List<DoudizhuCard>>(emptyList())
    val playedCardsHistory: StateFlow<List<DoudizhuCard>> = _playedCardsHistory

    private val _myReady = MutableStateFlow(false)
    val myReady: StateFlow<Boolean> = _myReady

    private var hintIndex = 0
    private var hasUnmodifiedIosWsPeer = false
    private val _isRoomAuthority = MutableStateFlow(true)
    val isRoomAuthority: StateFlow<Boolean> = _isRoomAuthority
    private val isRoomAuthorityVal: Boolean get() = _isRoomAuthority.value

    private val peerReadyMap = ConcurrentHashMap<String, Boolean>()
    private var autoStartRunnable: Runnable? = null

    @Volatile private var shouldMaintainOnlineConnection: Boolean = false
    @Volatile private var savedOnlineServerUrl: String = ""
    @Volatile private var reconnectAttempt: Int = 0
    private var reconnectRunnable: Runnable? = null
    private var disconnectGraceRunnable: Runnable? = null
    private var heartbeatRunnable: Runnable? = null

    // Transport handles
    private interface PeerChannel {
        fun sendJson(raw: String)
        fun close()
    }

    private val activeChannels = CopyOnWriteArrayList<PeerChannel>()
    private var tcpServerSocket: ServerSocket? = null
    private var wsServerSocket: ServerSocket? = null
    private var clientSocket: Socket? = null
    private var udpSocket: DatagramSocket? = null
    private var btServerSocket: BluetoothServerSocket? = null
    private var btClientSocket: BluetoothSocket? = null
    private var gattServer: BluetoothGattServer? = null
    private var bleAdvertiser: BluetoothLeAdvertiser? = null
    private var bleScanner: BluetoothLeScanner? = null
    private var bleClientGatt: BluetoothGatt? = null
    private val bleConnectedDevices = CopyOnWriteArrayList<BluetoothDevice>()
    private var bleCharacteristic: BluetoothGattCharacteristic? = null
    private var multicastLock: WifiManager.MulticastLock? = null
    private var nsdManager: NsdManager? = null
    private var nsdRegListener: NsdManager.RegistrationListener? = null
    private var nsdDiscListener: NsdManager.DiscoveryListener? = null
    private var webSocket: WebSocket? = null
    private val okHttpClient = OkHttpClient.Builder()
        .pingInterval(15, java.util.concurrent.TimeUnit.SECONDS)
        .build()
    private var timerRunnable: Runnable? = null
    private var aiRunnable: Runnable? = null
    @Volatile private var roundSettled: Boolean = false

    private val deviceShortTag: String by lazy {
        val prefs = context.getSharedPreferences("kon_ddz_prefs", Context.MODE_PRIVATE)
        val saved = prefs.getString("device_tag", null)
        if (!saved.isNullOrBlank()) {
            saved
        } else {
            val gen = (100..999).random().toString()
            prefs.edit().putString("device_tag", gen).apply()
            gen
        }
    }
    private var activeConnectedRoomCode: String = ""
    private val peerCharMap = mutableMapOf<String, CharacterFilter>()
    private val orderedRoomPeers = mutableListOf<Pair<String, Int>>()

    private fun cleanNickname(): String = _myNickname.value.trim().ifBlank { "轻音车友" }
    private fun myPeerKey(): String = "${cleanNickname()}#$deviceShortTag"
    private fun cleanPeerLabel(rawName: String): String {
        val idx = rawName.lastIndexOf("#")
        return if (idx > 0) rawName.substring(0, idx).trim().ifBlank { rawName } else rawName
    }

    init {
        refreshLocalIpAddress()
        rebuildLobbySeats()
        startTurnTimerLoop()
    }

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
                        put("roomCode", activeConnectedRoomCode.ifEmpty { _roomCode.value.trim() })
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
        if (_phase.value != DoudizhuGamePhase.LOBBY) return
        val newReady = !_myReady.value
        _myReady.value = newReady
        val myKey = myPeerKey()
        peerReadyMap[myKey] = newReady
        _seats.value = _seats.value.map { s ->
            if (!s.isAI && (s.peerDisplayName == myKey || s.seatIndex == _mySeatIndex.value)) {
                s.copy(isReady = newReady)
            } else s
        }
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.UI_CLICK)
        val inRoom = _isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection || _connectedPeerNames.value.isNotEmpty() || orderedRoomPeers.size > 1
        if (inRoom) {
            sendPacketJson(JSONObject().apply {
                put("kind", "readyAction")
                put("roomCode", activeConnectedRoomCode.ifEmpty { _roomCode.value.trim() })
                put("senderPeerName", myKey)
                put("senderCharId", _myChar.value.charId)
                put("isReady", newReady)
                put("ready", newReady)
            })
        }
        val readyCnt = _seats.value.count { it.isAI || it.isReady }
        _statusBanner.value = if (newReady) {
            "✅ 您已准备 ($readyCnt/${_seats.value.size})，全员准备后将自动开局！"
        } else {
            "ℹ️ 您已取消准备 ($readyCnt/${_seats.value.size})"
        }
        if (!newReady) {
            cancelAutoStart()
        }
        if (isRoomAuthorityVal) {
            if (inRoom) broadcastFullStateSync()
            if (newReady) checkAllReadyAndAutoStart()
        }
    }

    private fun checkAllReadyAndAutoStart() {
        if (_phase.value != DoudizhuGamePhase.LOBBY || !isRoomAuthorityVal) return
        cancelAutoStart()
        val curSeats = _seats.value
        if (curSeats.size >= 3 && curSeats.any { !it.isAI } && curSeats.all { it.isAI || it.isReady }) {
            _statusBanner.value = "✅ 全员已准备 (${curSeats.size}/${curSeats.size})！即将自动开始牌局..."
            val r = Runnable {
                autoStartRunnable = null
                val latest = _seats.value
                if (_phase.value == DoudizhuGamePhase.LOBBY && isRoomAuthorityVal && latest.size >= 3 && latest.any { !it.isAI } && latest.all { it.isAI || it.isReady }) {
                    startNewGame()
                }
            }
            autoStartRunnable = r
            mainHandler.postDelayed(r, 450L)
        }
    }

    private fun ensureTurnTimerRunning() {
        if (timerRunnable == null) {
            startTurnTimerLoop()
        }
    }

    private fun startTurnTimerLoop() {
        timerRunnable?.let { mainHandler.removeCallbacks(it) }
        val r = object : Runnable {
            override fun run() {
                if ((_phase.value == DoudizhuGamePhase.BIDDING || _phase.value == DoudizhuGamePhase.PLAYING) && _turnTimeLimit.value > 0) {
                    if (_turnRemainingSeconds.value > 0) {
                        _turnRemainingSeconds.value -= 1
                        if (isRoomAuthorityVal && _seats.value.getOrNull(_currentTurnSeat.value)?.isAI == true && aiRunnable == null) {
                            if (_phase.value == DoudizhuGamePhase.PLAYING) runAITurnsIfNeeded()
                        }
                    } else {
                        if (!isRoomAuthorityVal) {
                            val firstHuman = _seats.value.indexOfFirst { !it.isAI }
                            if (firstHuman == _mySeatIndex.value) {
                                _isRoomAuthority.value = true
                            }
                        }
                        _turnRemainingSeconds.value = if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 25
                        if (isRoomAuthorityVal) {
                            handleTurnTimeout()
                        } else if (_currentTurnSeat.value == _mySeatIndex.value) {
                            if (_phase.value == DoudizhuGamePhase.BIDDING) {
                                submitBid(0)
                            } else if (_phase.value == DoudizhuGamePhase.PLAYING) {
                                if (_lastPlaySeat.value == _mySeatIndex.value || _lastPlaySeat.value == -1) {
                                    _seats.value.getOrNull(_mySeatIndex.value)?.hand?.lastOrNull()?.let { c ->
                                        _selectedCardIds.value = setOf(c.id)
                                        playSelectedCards()
                                    }
                                } else {
                                    passTurn()
                                }
                            }
                        }
                    }
                }
                if (timerRunnable === this) {
                    mainHandler.postDelayed(this, 1000L)
                }
            }
        }
        timerRunnable = r
        mainHandler.postDelayed(r, 1000L)
    }

    fun refreshLocalIpAddress(): String {
        var bestIp = "127.0.0.1"
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces != null && interfaces.hasMoreElements()) {
                val nif = interfaces.nextElement()
                if (!nif.isUp || nif.isLoopback) continue
                val addrs = nif.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        if (ip.startsWith("192.168.") || ip.startsWith("172.20.") || ip.startsWith("10.")) {
                            bestIp = ip
                            break
                        } else if (bestIp == "127.0.0.1") {
                            bestIp = ip
                        }
                    }
                }
            }
        } catch (_: Exception) {}
        _localIpAddress.value = bestIp
        return bestIp
    }

    private fun getAllBroadcastAddresses(): List<InetAddress> {
        val list = mutableListOf<InetAddress>()
        try {
            list.add(InetAddress.getByName("255.255.255.255"))
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces != null && interfaces.hasMoreElements()) {
                val nif = interfaces.nextElement()
                if (!nif.isUp || nif.isLoopback) continue
                for (ia in nif.interfaceAddresses) {
                    val bcast = ia.broadcast
                    if (bcast != null && !list.contains(bcast)) {
                        list.add(bcast)
                    }
                }
            }
        } catch (_: Exception) {}
        return list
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
            stopNetworking()
            _phase.value = DoudizhuGamePhase.LOBBY
            _mySeatIndex.value = 0
            rebuildLobbySeats()
            _statusBanner.value = "ℹ️ 房号已变更为 [$trimmed]，旧房间连接与座位已重置"
        }
        _roomCode.value = code
    }
    fun setMyNickname(name: String) {
        val oldKey = myPeerKey()
        _myNickname.value = name
        val newKey = myPeerKey()
        val idx = orderedRoomPeers.indexOfFirst { it.first == oldKey || it.first == newKey }
        if (idx >= 0) {
            orderedRoomPeers[idx] = newKey to _myChar.value.charId
        }
        rebuildLobbySeats()
        if (_phase.value == DoudizhuGamePhase.LOBBY) {
            if (_isServerConnected.value) sendJoinRequestPacket()
            else if (_isHostingRoom.value && isRoomAuthorityVal) broadcastFullStateSync()
        }
    }
    fun setMyCharacter(char: CharacterFilter) {
        _myChar.value = if (char == CharacterFilter.ALL) CharacterFilter.YUI else char
        val key = myPeerKey()
        val idx = orderedRoomPeers.indexOfFirst { it.first == key }
        if (idx >= 0) {
            orderedRoomPeers[idx] = key to _myChar.value.charId
        }
        rebuildLobbySeats()
        if (_phase.value == DoudizhuGamePhase.LOBBY) {
            if (_isServerConnected.value) sendJoinRequestPacket()
            else if (_isHostingRoom.value && isRoomAuthorityVal) broadcastFullStateSync()
        }
    }
    fun setTotalRounds(rounds: Int) { _totalRounds.value = rounds ; syncRulesIfHost() }
    fun setAnte(anteVal: Int) {
        val valid = QQCoinBinder.normalizeAnte(anteVal)
        _ante.value = valid
        _baseScore.value = valid
        syncedCoinAnte = valid
        QQCoinBinder.setAnte(context, valid)
        syncRulesIfHost()
    }
    fun setAnteIfLobbyAuthority(anteVal: Int) {
        if (_phase.value == DoudizhuGamePhase.LOBBY && isRoomAuthorityVal) {
            val valid = QQCoinBinder.normalizeAnte(anteVal)
            _ante.value = valid
            _baseScore.value = valid
            syncedCoinAnte = valid
            syncRulesIfHost()
        }
    }
    fun setBaseScore(score: Int) { setAnte(score) }
    fun setMaxMultiplier(maxM: Int) {
        _maxMultiplier.value = QQCoinBinder.normalizeMultiplierCap(maxM)
        syncRulesIfHost()
    }
    fun setCapMultiplier(cap: Int) { setMaxMultiplier(cap) }
    fun setTurnTimeLimit(secs: Int) { _turnTimeLimit.value = secs; _turnRemainingSeconds.value = secs ; syncRulesIfHost() }
    fun setAllowCardCounter(allow: Boolean) { _allowCardCounter.value = allow ; syncRulesIfHost() }
    fun setAIDifficulty(diff: DoudizhuAIDifficulty) { _aiDifficulty.value = diff ; syncRulesIfHost() }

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

    private fun currentLang(): AppLanguage {
        return try {
            audioMgr.language.value
        } catch (_: Throwable) {
            AppLanguage.ZH_HANS
        }
    }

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
            return if (_phase.value == DoudizhuGamePhase.LOBBY) maxOf(seatHumans, peerHumans) else seatHumans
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
        if (!forceRebuild && _phase.value != DoudizhuGamePhase.LOBBY && _phase.value != DoudizhuGamePhase.FINISHED && _phase.value != DoudizhuGamePhase.MATCH_OVER) return
        val lang = currentLang()
        val myKey = myPeerKey()
        val aiPool = CharacterFilter.fiveIndividuals.filter { it != _myChar.value }
        val prevScores = _seats.value.associate { it.peerDisplayName to it.score }
        val prevSessionDeltas = _seats.value.associate { it.peerDisplayName to it.sessionCoinDelta }
        val prevQQCoins = _seats.value.mapNotNull { s -> s.qqCoins?.let { s.peerDisplayName to it } }.toMap()

        if (hasUnmodifiedIosWsPeer) {
            val iosChar = aiPool.firstOrNull() ?: CharacterFilter.MIO
            val aiChar = aiPool.getOrNull(1) ?: CharacterFilter.RITSU
            val s0 = DoudizhuPlayerSeat(0, "iOS 玩家 (${iosChar.displayName(lang)})", iosChar, isAI = false, peerDisplayName = "iOS_Host", score = prevScores["iOS_Host"] ?: 1000)
            val s1 = DoudizhuPlayerSeat(1, "${cleanNickname()} (${_myChar.value.displayName(lang)})", _myChar.value, isAI = false, peerDisplayName = myKey, score = prevScores[myKey] ?: 1000)
            val s2 = DoudizhuPlayerSeat(2, "${aiChar.displayName(lang)} (AI)", aiChar, isAI = true, peerDisplayName = "AI_2", score = prevScores["AI_2"] ?: 1000)
            _mySeatIndex.value = 1
            _seats.value = listOf(s0, s1, s2)
            return
        }
        val roster = if (orderedRoomPeers.isNotEmpty()) {
            orderedRoomPeers.toList()
        } else {
            val list = mutableListOf(myKey to _myChar.value.charId)
            _connectedPeerNames.value.forEach { p ->
                if (list.none { it.first == p } && list.size < 3) {
                    list.add(p to (peerCharMap[p]?.charId ?: 2))
                }
            }
            list
        }
        val built = (0..2).map { slot ->
            val rp = roster.getOrNull(slot)
            if (rp != null) {
                val isMe = (rp.first == myKey || rp.first == _myNickname.value)
                val ch = if (isMe) _myChar.value else (CharacterFilter.fiveIndividuals.firstOrNull { it.charId == rp.second } ?: aiPool[slot % aiPool.size])
                val roleTag = if (slot == 0) "🏠房主" else "🎮${slot + 1}号"
                val disp = cleanPeerLabel(rp.first)
                if (isMe) _mySeatIndex.value = slot
                val savedScore = prevScores[rp.first] ?: (_seats.value.getOrNull(slot)?.score ?: 1000)
                val realCoins = if (isMe) {
                    if (QQCoinBinder.isBound) QQCoinBinder.coins.value else 1000
                } else {
                    peerQQCoins[rp.first] ?: prevQQCoins[rp.first] ?: 1000
                }
                DoudizhuPlayerSeat(
                    seatIndex = slot,
                    name = "$roleTag $disp (${ch.displayName(lang)})",
                    character = ch,
                    isAI = false,
                    peerDisplayName = rp.first,
                    score = savedScore,
                    qqCoins = realCoins,
                    sessionCoinDelta = prevSessionDeltas[rp.first] ?: 0,
                    lastRoundCoinDelta = 0,
                    isReady = if (isMe) _myReady.value else (peerReadyMap[rp.first] ?: false)
                )
            } else {
                val aiChar = aiPool[slot % aiPool.size]
                val aiKey = "AI_$slot"
                DoudizhuPlayerSeat(
                    seatIndex = slot,
                    name = "${aiChar.displayName(lang)} (AI)",
                    character = aiChar,
                    isAI = true,
                    peerDisplayName = aiKey,
                    score = 1000,
                    qqCoins = 1000,
                    sessionCoinDelta = 0,
                    lastRoundCoinDelta = 0,
                    isReady = true
                )
            }
        }
        _seats.value = built
    }

    // =========================================================================
    // 1. Face-to-Face P2P (BLE + Bluetooth RFCOMM + Wi-Fi UDP/TCP + Embedded iOS WS)
    // =========================================================================
    @SuppressLint("MissingPermission")
    fun startHostingFaceToFaceRoom() {
        val code = _roomCode.value.trim()
        if (code.isEmpty()) {
            _statusBanner.value = "⚠️ 请先填写房号，未填写无法创建房间！"
            return
        }
        stopNetworking()
        activeConnectedRoomCode = code
        _roomCode.value = code
        val ip = refreshLocalIpAddress()
        _isHostingRoom.value = true
        _isRoomAuthority.value = true
        _currentRound.value = 1
        orderedRoomPeers.clear()
        orderedRoomPeers.add(myPeerKey() to _myChar.value.charId)
        _isScanningRooms.value = false
        _mySeatIndex.value = 0
        rebuildLobbySeats()
        acquireWifiMulticastLock()

        // A1. Start Dual-Protocol Server on tcpPort (47789) - accepts both raw JSON lines AND WebSocket upgrades!
        Thread {
            try {
                val srv = ServerSocket()
                srv.reuseAddress = true
                srv.bind(InetSocketAddress(tcpPort))
                tcpServerSocket = srv
                while (_isHostingRoom.value && !srv.isClosed) {
                    val sock = srv.accept()
                    handleAcceptedSocket(sock)
                }
            } catch (e: Exception) {
                Log.w(TAG, "TCP Server 47789 stopped: ${e.message}")
            }
        }.start()

        // A2. Start Dedicated Embedded WebSocket Server on wsPort (47790) for unmodified iOS App compatibility
        Thread {
            try {
                val wsSrv = ServerSocket()
                wsSrv.reuseAddress = true
                wsSrv.bind(InetSocketAddress(wsPort))
                wsServerSocket = wsSrv
                while (_isHostingRoom.value && !wsSrv.isClosed) {
                    val sock = wsSrv.accept()
                    handleAcceptedSocket(sock)
                }
            } catch (e: Exception) {
                Log.w(TAG, "WS Server 47790 stopped: ${e.message}")
            }
        }.start()

        // B. Start UDP Broadcast Advertiser (every 1.2s across 255.255.255.255 + all subnet broadcast IPs)
        Thread {
            try {
                val ds = DatagramSocket()
                ds.broadcast = true
                udpSocket = ds
                while (_isHostingRoom.value && !ds.isClosed) {
                    try {
                        val curIp = refreshLocalIpAddress()
                        val payload = JSONObject().apply {
                            put("type", "kon_ddz_room")
                            put("code", _roomCode.value)
                            put("host", _myNickname.value)
                            put("char", _myChar.value.charId)
                            put("ip", curIp)
                            put("port", tcpPort)
                            put("wsPort", wsPort)
                        }.toString().toByteArray(Charsets.UTF_8)
                        for (bcastAddr in getAllBroadcastAddresses()) {
                            try {
                                ds.send(DatagramPacket(payload, payload.size, bcastAddr, udpBroadcastPort))
                            } catch (_: Exception) {}
                        }
                    } catch (_: Exception) {}
                    Thread.sleep(1200)
                }
            } catch (_: Exception) {}
        }.start()

        // C. Register NSD Bonjour Service (_kon-ddz._tcp.) for cross-platform iOS/Android discovery
        try {
            val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
            nsdManager = nsd
            val info = NsdServiceInfo().apply {
                serviceName = "HTT-${_roomCode.value}-${_myNickname.value.take(8)}"
                serviceType = "_kon-ddz._tcp."
                port = tcpPort
                setAttribute("code", _roomCode.value)
                setAttribute("host", _myNickname.value)
                setAttribute("char", "${_myChar.value.charId}")
                setAttribute("wsPort", "$wsPort")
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

        // D. Start Bluetooth RFCOMM Server + BLE GATT Server for pure Bluetooth face-to-face play
        Thread {
            try {
                val btMgr = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
                val adapter = btMgr?.adapter
                if (adapter != null && adapter.isEnabled) {
                    val bSrv = adapter.listenUsingRfcommWithServiceRecord("KOnDoudizhu_${_roomCode.value}", btSppUuid)
                    btServerSocket = bSrv
                    while (_isHostingRoom.value) {
                        val bSock = bSrv.accept()
                        handleIncomingBluetoothSocket(bSock)
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Bluetooth RFCOMM server note: ${e.message}")
            }
        }.start()

        startBleGattServerAndAdvertising()

        _statusBanner.value = "📡 房间 [${_roomCode.value}] 已创建！本机IP: $ip | iOS免重装联机可填 ws://$ip:$wsPort"
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.UI_CLICK)
    }

    @SuppressLint("MissingPermission")
    private fun startBleGattServerAndAdvertising() {
        try {
            val btMgr = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager ?: return
            val adapter = btMgr.adapter ?: return
            if (!adapter.isEnabled) return

            val rxBuffers = mutableMapOf<String, ByteArrayOutputStream>()
            val gattCallback = object : BluetoothGattServerCallback() {
                override fun onConnectionStateChange(device: BluetoothDevice, status: Int, newState: Int) {
                    if (newState == BluetoothProfile.STATE_CONNECTED) {
                        if (!bleConnectedDevices.contains(device)) bleConnectedDevices.add(device)
                    } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                        bleConnectedDevices.remove(device)
                    }
                }

                override fun onCharacteristicWriteRequest(
                    device: BluetoothDevice,
                    requestId: Int,
                    characteristic: BluetoothGattCharacteristic,
                    preparedWrite: Boolean,
                    responseNeeded: Boolean,
                    offset: Int,
                    value: ByteArray?
                ) {
                    if (responseNeeded) {
                        try { gattServer?.sendResponse(device, requestId, BluetoothGatt.GATT_SUCCESS, 0, null) } catch (_: Exception) {}
                    }
                    if (value != null && characteristic.uuid == bleCharUuid) {
                        val buf = rxBuffers.getOrPut(device.address) { ByteArrayOutputStream() }
                        for (b in value) {
                            if (b == '\n'.code.toByte()) {
                                val line = buf.toString("UTF-8").trim()
                                buf.reset()
                                if (line.isNotEmpty()) {
                                    mainHandler.post { handleReceivedPacketJson(line) }
                                }
                            } else {
                                buf.write(b.toInt())
                            }
                        }
                    }
                }
            }

            val server = btMgr.openGattServer(context, gattCallback) ?: return
            val service = BluetoothGattService(bleServiceUuid, BluetoothGattService.SERVICE_TYPE_PRIMARY)
            val char = BluetoothGattCharacteristic(
                bleCharUuid,
                BluetoothGattCharacteristic.PROPERTY_READ or
                    BluetoothGattCharacteristic.PROPERTY_WRITE or
                    BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE or
                    BluetoothGattCharacteristic.PROPERTY_NOTIFY,
                BluetoothGattCharacteristic.PERMISSION_READ or BluetoothGattCharacteristic.PERMISSION_WRITE
            )
            service.addCharacteristic(char)
            server.addService(service)
            gattServer = server
            bleCharacteristic = char

            val advertiser = adapter.bluetoothLeAdvertiser ?: return
            bleAdvertiser = advertiser
            val settings = AdvertiseSettings.Builder()
                .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
                .setConnectable(true)
                .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
                .build()
            val data = AdvertiseData.Builder()
                .setIncludeDeviceName(false)
                .addServiceUuid(ParcelUuid(bleServiceUuid))
                .build()
            advertiser.startAdvertising(settings, data, bleAdvCallback)
        } catch (e: Exception) {
            Log.w(TAG, "BLE GATT server warning: ${e.message}")
        }
    }

    private val bleAdvCallback = object : AdvertiseCallback() {}

    @SuppressLint("MissingPermission")
    fun startScanningFaceToFaceRooms() {
        val code = _roomCode.value.trim()
        if (code.isEmpty()) {
            _statusBanner.value = "⚠️ 请先填写房号，未填写无法扫描加入房间！"
            return
        }
        stopNetworking()
        activeConnectedRoomCode = code
        _roomCode.value = code
        refreshLocalIpAddress()
        _isHostingRoom.value = false
        _isScanningRooms.value = true
        _discoveredRooms.value = emptyList()
        acquireWifiMulticastLock()

        // A. Listen for UDP Broadcasts on port 47788
        Thread {
            try {
                val ds = DatagramSocket(null)
                ds.reuseAddress = true
                ds.bind(InetSocketAddress(udpBroadcastPort))
                ds.soTimeout = 1500
                udpSocket = ds
                val buf = ByteArray(2048)
                while (_isScanningRooms.value && !ds.isClosed) {
                    try {
                        val pkt = DatagramPacket(buf, buf.size)
                        ds.receive(pkt)
                        val json = JSONObject(String(pkt.data, 0, pkt.length, Charsets.UTF_8))
                        if (json.optString("type") == "kon_ddz_room" && json.optString("code").trim() == _roomCode.value.trim()) {
                            val hostIp = json.optString("ip").ifBlank { pkt.address.hostAddress ?: "" }
                            val room = DiscoveredP2PRoom(
                                id = "$hostIp:${json.optInt("port", tcpPort)}",
                                roomCode = json.optString("code", "8888"),
                                hostName = "${json.optString("host", "房主")} ($hostIp)",
                                hostCharId = json.optInt("char", 1),
                                hostAddress = hostIp,
                                port = json.optInt("port", tcpPort)
                            )
                            mainHandler.post { addDiscoveredRoom(room) }
                        }
                    } catch (_: SocketTimeoutException) {}
                }
            } catch (e: Exception) {
                Log.w(TAG, "UDP scan note: ${e.message}")
            }
        }.start()

        // B. NSD Bonjour Discovery (_kon-ddz._tcp.) to discover iOS & Android hosts
        try {
            val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
            nsdManager = nsd
            val discL = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(regType: String) {}
                override fun onServiceFound(service: NsdServiceInfo) {
                    if (service.serviceType.contains("kon-ddz")) {
                        nsd.resolveService(service, object : NsdManager.ResolveListener {
                            override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
                            override fun onServiceResolved(resolved: NsdServiceInfo) {
                                val hostIp = resolved.host?.hostAddress ?: return
                                // If resolved port is dynamic (iOS MCSession), also offer port 47789 cross-play port
                                val targetPort = if (resolved.port == tcpPort) tcpPort else resolved.port
                                val r = DiscoveredP2PRoom(
                                    id = "$hostIp:$targetPort",
                                    roomCode = resolved.serviceName.substringAfter("HTT-").substringBefore("-").ifBlank { _roomCode.value },
                                    hostName = "${resolved.serviceName} ($hostIp)",
                                    hostCharId = 1,
                                    hostAddress = hostIp,
                                    port = targetPort
                                )
                                mainHandler.post { addDiscoveredRoom(r) }
                            }
                        })
                    }
                }
                override fun onServiceLost(service: NsdServiceInfo) {}
                override fun onDiscoveryStopped(serviceType: String) {}
                override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
                override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
            }
            nsdDiscListener = discL
            nsd.discoverServices("_kon-ddz._tcp.", NsdManager.PROTOCOL_DNS_SD, discL)
        } catch (_: Exception) {}

        // C. Scan BLE GATT Rooms (iOS & Android BLE advertisers)
        try {
            val btMgr = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            val scanner = btMgr?.adapter?.bluetoothLeScanner
            if (scanner != null && btMgr.adapter.isEnabled) {
                bleScanner = scanner
                val filter = ScanFilter.Builder().setServiceUuid(ParcelUuid(bleServiceUuid)).build()
                val settings = ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build()
                scanner.startScan(listOf(filter), settings, bleScanCallback)
            }
        } catch (_: Exception) {}

        // D. Also list Paired Bluetooth Devices as Bluetooth P2P Candidates
        try {
            val btMgr = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
            val adapter = btMgr?.adapter
            if (adapter != null && adapter.isEnabled) {
                adapter.bondedDevices?.forEach { dev ->
                    addDiscoveredRoom(
                        DiscoveredP2PRoom(
                            id = "bt_${dev.address}",
                            roomCode = _roomCode.value,
                            hostName = "${dev.name ?: "蓝牙设备"} (蓝牙直连)",
                            hostCharId = 2,
                            hostAddress = dev.address,
                            port = 0,
                            isBluetooth = true
                        )
                    )
                }
            }
        } catch (_: Exception) {}

        _statusBanner.value = "🔍 正在通过蓝牙 BLE + P2P Wi-Fi 扫描附近房间（也可直接输入房主IP连接）..."
    }

    private val bleScanCallback = object : ScanCallback() {
        @SuppressLint("MissingPermission")
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            val dev = result.device ?: return
            val name = dev.name ?: result.scanRecord?.deviceName ?: "轻音蓝牙房主"
            val room = DiscoveredP2PRoom(
                id = "ble_${dev.address}",
                roomCode = _roomCode.value,
                hostName = "$name (BLE蓝牙免配对)",
                hostCharId = 1,
                hostAddress = dev.address,
                port = 0,
                isBle = true,
                bleDevice = dev
            )
            mainHandler.post { addDiscoveredRoom(room) }
        }
    }

    private fun addDiscoveredRoom(room: DiscoveredP2PRoom) {
        val cur = _discoveredRooms.value.toMutableList()
        if (cur.none { it.id == room.id }) {
            cur.add(room)
            _discoveredRooms.value = cur
        }
    }

    fun connectDirectToHostIp() {
        val raw = _directConnectIp.value.trim()
        if (raw.isEmpty()) {
            _statusBanner.value = "⚠️ 请先输入房主局域网/热点 IP 地址（例如 192.168.1.100）"
            return
        }
        if (raw.startsWith("ws://") || raw.startsWith("wss://")) {
            _serverUrl.value = raw
            connectOnlineServerRoom()
            return
        }
        val host = raw.substringBefore(":")
        val port = raw.substringAfter(":", "$tcpPort").toIntOrNull() ?: tcpPort
        joinDiscoveredRoom(
            DiscoveredP2PRoom(
                id = "$host:$port",
                roomCode = _roomCode.value,
                hostName = "IP直连 ($host)",
                hostCharId = 1,
                hostAddress = host,
                port = port
            )
        )
    }

    @SuppressLint("MissingPermission")
    fun joinDiscoveredRoom(room: DiscoveredP2PRoom) {
        val code = _roomCode.value.trim()
        if (code.isEmpty()) {
            _statusBanner.value = "⚠️ 请先填写房号再加入房间！"
            return
        }
        if (!room.isBle && !room.isBluetooth && room.roomCode != code) {
            _statusBanner.value = "⚠️ 房号不匹配（您填写的是 $code，该房间房号为 ${room.roomCode}）！"
            return
        }
        _isScanningRooms.value = false
        _isRoomAuthority.value = false
        _statusBanner.value = "🔗 正在加入 [${room.hostName}] 的房间 (${room.roomCode})..."
        Thread {
            try {
                if (room.isBle && room.bleDevice != null) {
                    connectToBleRoom(room.bleDevice)
                } else if (room.isBluetooth) {
                    val btMgr = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
                    val dev = btMgr?.adapter?.getRemoteDevice(room.hostAddress)
                    val sock = dev?.createRfcommSocketToServiceRecord(btSppUuid)
                    sock?.connect()
                    if (sock != null) {
                        btClientSocket = sock
                        attachRawLineChannel(sock.inputStream, sock.outputStream)
                        sendJoinRequestPacket()
                    }
                } else {
                    val sock = Socket()
                    sock.connect(InetSocketAddress(room.hostAddress, room.port), 5000)
                    clientSocket = sock
                    attachRawLineChannel(sock.inputStream, sock.outputStream)
                    sendJoinRequestPacket()
                }
            } catch (e: Exception) {
                mainHandler.post {
                    _statusBanner.value = "⚠️ 加入房间失败 (${e.message})，若对方为原版iOS请在iOS端填本机 ws://${_localIpAddress.value}:$wsPort"
                }
            }
        }.start()
    }

    @SuppressLint("MissingPermission")
    private fun connectToBleRoom(device: BluetoothDevice) {
        val rxBuf = ByteArrayOutputStream()
        val gatt = device.connectGatt(context, false, object : BluetoothGattCallback() {
            override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
                if (newState == BluetoothProfile.STATE_CONNECTED) {
                    g.requestMtu(247)
                    g.discoverServices()
                }
            }

            override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
                g.discoverServices()
            }

            override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
                val svc = g.getService(bleServiceUuid) ?: return
                val ch = svc.getCharacteristic(bleCharUuid) ?: return
                g.setCharacteristicNotification(ch, true)
                val channel = object : PeerChannel {
                    override fun sendJson(raw: String) {
                        val bytes = (raw + "\n").toByteArray(Charsets.UTF_8)
                        var offset = 0
                        while (offset < bytes.size) {
                            val end = minOf(offset + 180, bytes.size)
                            ch.value = bytes.copyOfRange(offset, end)
                            g.writeCharacteristic(ch)
                            offset = end
                            Thread.sleep(18)
                        }
                    }
                    override fun close() {
                        try { g.close() } catch (_: Exception) {}
                    }
                }
                activeChannels.add(channel)
                sendJoinRequestPacket()
            }

            @Deprecated("Deprecated in Java")
            override fun onCharacteristicChanged(g: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
                val value = characteristic.value ?: return
                for (b in value) {
                    if (b == '\n'.code.toByte()) {
                        val line = rxBuf.toString("UTF-8").trim()
                        rxBuf.reset()
                        if (line.isNotEmpty()) {
                            mainHandler.post { handleReceivedPacketJson(line) }
                        }
                    } else {
                        rxBuf.write(b.toInt())
                    }
                }
            }
        })
        bleClientGatt = gatt
    }

    // =========================================================================
    // 2. Dual-Protocol Socket Handler (Raw JSON Line + RFC-6455 WebSocket Server for iOS)
    // =========================================================================
    private fun handleAcceptedSocket(sock: Socket) {
        Thread {
            try {
                val ins = BufferedInputStream(sock.getInputStream())
                val outs = BufferedOutputStream(sock.getOutputStream())
                ins.mark(16)
                val firstBytes = ByteArray(4)
                val n = ins.read(firstBytes)
                ins.reset()
                if (n >= 4 && String(firstBytes, 0, 4, Charsets.US_ASCII) == "GET ") {
                    handleIncomingWebSocketUpgrade(sock, ins, outs)
                } else {
                    attachRawLineChannel(ins, outs)
                }
            } catch (e: Exception) {
                Log.w(TAG, "Accepted socket error: ${e.message}")
            }
        }.start()
    }

    private fun attachRawLineChannel(ins: InputStream, outs: OutputStream) {
        val channel = object : PeerChannel {
            override fun sendJson(raw: String) {
                synchronized(outs) {
                    outs.write((raw + "\n").toByteArray(Charsets.UTF_8))
                    outs.flush()
                }
            }
            override fun close() {
                try { ins.close() } catch (_: Exception) {}
                try { outs.close() } catch (_: Exception) {}
            }
        }
        activeChannels.add(channel)
        Thread {
            try {
                val reader = ins.bufferedReader(Charsets.UTF_8)
                while (true) {
                    val line = reader.readLine() ?: break
                    if (line.isNotBlank()) {
                        mainHandler.post { handleReceivedPacketJson(line) }
                    }
                }
            } catch (_: Exception) {
            } finally {
                activeChannels.remove(channel)
            }
        }.start()
    }

    private fun handleIncomingWebSocketUpgrade(sock: Socket, ins: InputStream, outs: OutputStream) {
        try {
            // Read HTTP Upgrade headers byte-by-byte until \r\n\r\n so we never over-read WebSocket frames!
            val headerBuf = ByteArrayOutputStream()
            var state = 0
            while (state < 4) {
                val b = ins.read()
                if (b == -1) return
                headerBuf.write(b)
                state = when {
                    state == 0 && b == '\r'.code -> 1
                    state == 1 && b == '\n'.code -> 2
                    state == 2 && b == '\r'.code -> 3
                    state == 3 && b == '\n'.code -> 4
                    b == '\r'.code -> 1
                    else -> 0
                }
            }
            val headersText = headerBuf.toString("UTF-8")
            var secKey = ""
            for (line in headersText.split("\r\n")) {
                if (line.startsWith("Sec-WebSocket-Key:", ignoreCase = true)) {
                    secKey = line.substringAfter(":").trim()
                }
            }
            if (secKey.isEmpty()) return

            val acceptSeed = secKey + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
            val sha1 = MessageDigest.getInstance("SHA-1").digest(acceptSeed.toByteArray(Charsets.US_ASCII))
            val acceptKey = Base64.encodeToString(sha1, Base64.NO_WRAP)

            val response = "HTTP/1.1 101 Switching Protocols\r\n" +
                "Upgrade: websocket\r\n" +
                "Connection: Upgrade\r\n" +
                "Sec-WebSocket-Accept: $acceptKey\r\n\r\n"
            synchronized(outs) {
                outs.write(response.toByteArray(Charsets.US_ASCII))
                outs.flush()
            }

            val wsChannel = object : PeerChannel {
                override fun sendJson(raw: String) {
                    val payload = raw.toByteArray(Charsets.UTF_8)
                    synchronized(outs) {
                        // Send as unmasked Text Frame (0x81) which URLSessionWebSocketTask & OkHttp both decode
                        outs.write(0x81)
                        when {
                            payload.size <= 125 -> {
                                outs.write(payload.size)
                            }
                            payload.size <= 65535 -> {
                                outs.write(126)
                                outs.write((payload.size shr 8) and 0xFF)
                                outs.write(payload.size and 0xFF)
                            }
                            else -> {
                                outs.write(127)
                                val len = payload.size.toLong()
                                for (shift in 56 downTo 0 step 8) {
                                    outs.write(((len shr shift) and 0xFF).toInt())
                                }
                            }
                        }
                        outs.write(payload)
                        outs.flush()
                    }
                }
                override fun close() {
                    try { sock.close() } catch (_: Exception) {}
                }
            }
            activeChannels.add(wsChannel)

            // Unmodified iOS KOnDoudizhuManager connects via WebSocket without sending joinRequest.
            // Register iOS peer immediately so iOS <-> Android works with zero iOS modifications!
            // Wait for standard joinRequest from iOS/Android client

            // Read incoming RFC-6455 frames from iOS / Android WebSocket client
            while (!sock.isClosed) {
                val b0 = ins.read()
                val b1 = ins.read()
                if (b0 == -1 || b1 == -1) break
                val opcode = b0 and 0x0F
                if (opcode == 0x08) break // Close frame
                val isMasked = (b1 and 0x80) != 0
                var payloadLen = (b1 and 0x7F).toLong()
                if (payloadLen == 126L) {
                    val hi = ins.read(); val lo = ins.read()
                    if (hi == -1 || lo == -1) break
                    payloadLen = (((hi and 0xFF) shl 8) or (lo and 0xFF)).toLong()
                } else if (payloadLen == 127L) {
                    payloadLen = 0L
                    var eof = false
                    for (i in 0 until 8) {
                        val b = ins.read()
                        if (b == -1) { eof = true; break }
                        payloadLen = (payloadLen shl 8) or (b and 0xFF).toLong()
                    }
                    if (eof) break
                }
                if (payloadLen < 0L || payloadLen > 512L * 1024L) break
                val maskKey = ByteArray(4)
                if (isMasked) {
                    var readM = 0
                    while (readM < 4) {
                        val r = ins.read(maskKey, readM, 4 - readM)
                        if (r == -1) break
                        readM += r
                    }
                    if (readM < 4) break
                }
                val payload = ByteArray(payloadLen.toInt())
                var readP = 0
                while (readP < payload.size) {
                    val r = ins.read(payload, readP, payload.size - readP)
                    if (r == -1) break
                    readP += r
                }
                if (readP < payload.size) break
                if (isMasked) {
                    for (i in payload.indices) {
                        payload[i] = (payload[i].toInt() xor maskKey[i % 4].toInt()).toByte()
                    }
                }
                if (opcode == 0x01 || opcode == 0x02) {
                    val text = String(payload, Charsets.UTF_8).trim()
                    if (text.isNotEmpty()) {
                        mainHandler.post { handleReceivedPacketJson(text) }
                    }
                } else if (opcode == 0x09) {
                    // Reply Pong (0x8A)
                    synchronized(outs) {
                        outs.write(0x8A)
                        outs.write(payload.size)
                        outs.write(payload)
                        outs.flush()
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "WS client disconnected: ${e.message}")
        }
    }

    // =========================================================================
    // 3. Online WebSocket Client (`ws://` or `wss://`) with Silent Reconnect
    // =========================================================================
    fun connectOnlineServerRoom() {
        QQCoinBinder.init(context)
        if (!QQCoinBinder.isBound) {
            _statusBanner.value = "🔒 远程服务器联机需先绑定登录 QQ 账号，未登录仅可使用面对面或 AI 游玩！"
            return
        }
        val code = _roomCode.value.trim()
        if (code.isEmpty()) {
            _statusBanner.value = "⚠️ 请先填写房间号，不填写无法进入在线房间！"
            return
        }
        _roomCode.value = code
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
        _statusBanner.value = "🌐 正在连接服务器 ($url) 房间 [${_roomCode.value}]..."
        openOnlineWebSocket(url, isReconnect = false)
    }

    private fun openOnlineWebSocket(url: String, isReconnect: Boolean) {
        val req = runCatching { Request.Builder().url(url).build() }.getOrElse {
            if (!isReconnect) {
                shouldMaintainOnlineConnection = false
                _statusBanner.value = "⚠️ 服务器地址格式无效，请检查后重试"
            }
            return
        }
        val stale = webSocket
        webSocket = null
        if (stale != null) {
            runCatching { stale.cancel() }
        }
        val newWs = okHttpClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                mainHandler.post {
                    if (ws !== webSocket) return@post
                    cancelReconnectTimers()
                    reconnectAttempt = 0
                    _isServerConnected.value = true
                    startOnlineHeartbeat()
                    if (!isReconnect || _phase.value == DoudizhuGamePhase.LOBBY) {
                        if (!isReconnect) {
                            _statusBanner.value = "✅ 已连接服务器 ($url)，房间号：${_roomCode.value}"
                        }
                    }
                    sendJoinRequestPacket(isReconnect = isReconnect)
                    if (isReconnect) {
                        if (isRoomAuthorityVal) {
                            broadcastFullStateSync()
                        } else {
                            sendPacketJson(JSONObject().apply {
                                put("kind", "resyncRequest")
                                put("roomCode", activeConnectedRoomCode.ifEmpty { _roomCode.value.trim() })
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
        // Grace window (~4.5s): silently auto-reconnect first without flashing disconnect banners when switching apps
        if (disconnectGraceRunnable == null) {
            val grace = Runnable {
                disconnectGraceRunnable = null
                if (shouldMaintainOnlineConnection && webSocket == null) {
                    _isServerConnected.value = false
                    _statusBanner.value = "🔄 网络波动，正在自动重连房间 [$activeConnectedRoomCode]..."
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
                    put("roomCode", activeConnectedRoomCode)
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

    private fun acquireWifiMulticastLock() {
        try {
            val wm = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager ?: return
            if (multicastLock == null) {
                multicastLock = wm.createMulticastLock("kon_ddz_multicast_lock").apply {
                    setReferenceCounted(false)
                }
            }
            if (multicastLock?.isHeld == false) {
                multicastLock?.acquire()
            }
        } catch (_: Exception) {}
    }

    fun returnRoomToLobby() {
        val inRoom = _isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection || _connectedPeerNames.value.isNotEmpty() || orderedRoomPeers.size > 1
        if (inRoom && isRoomAuthorityVal) {
            cancelPendingAI()
            cancelAutoStart()
            _myReady.value = false
            peerReadyMap.clear()
            _phase.value = DoudizhuGamePhase.LOBBY
            rebuildLobbySeats(forceRebuild = true)
            _statusBanner.value = "⚙️ 已返回房间准备大厅，请各位玩家点击【准备】开启对局"
            broadcastFullStateSync()
        } else {
            leaveRoomAndResetLobby()
        }
    }

    /** After 3-round Final Match Settlement: cleanly return to lobby ready state for a fresh match without disconnecting. */
    fun returnToLobbyForNewMatch() {
        val inRoom = _isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection || _connectedPeerNames.value.isNotEmpty() || orderedRoomPeers.size > 1
        cancelPendingAI()
        cancelAutoStart()
        if (inRoom && !isRoomAuthorityVal) {
            sendPacketJson(JSONObject().apply {
                put("kind", "rematchLobbyAction")
                put("roomCode", activeConnectedRoomCode.ifEmpty { _roomCode.value.trim() })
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
        _winnerSeat.value = null
        _lastValidHand.value = null
        _lastPlaySeat.value = -1
        _selectedCardIds.value = emptySet()
        _multiplier.value = 1
        _lastSpringLabel.value = ""
        playCountsBySeat.fill(0)
        _seats.value = _seats.value.map { s ->
            s.copy(
                score = 1000,
                sessionCoinDelta = 0,
                lastRoundCoinDelta = 0,
                hand = emptyList(),
                lastPlayed = emptyList(),
                lastActionText = "",
                passedLast = false,
                isReady = s.isAI
            )
        }
        _phase.value = DoudizhuGamePhase.LOBBY
        rebuildLobbySeats(forceRebuild = true)
        _statusBanner.value = "🔄 已回到准备大厅！请各位玩家点击【准备】，全员准备后自动开始新一轮"
        if (inRoom) broadcastFullStateSync()
    }

    /** 强退/逃跑认负结算（仅对 >1 真人对局生效，AI 永不参与金币结算） */
    private fun settleForfeit(quitterSeatIdx: Int, quitterName: String, broadcast: Boolean) {
        if (roundSettled) return
        if (_phase.value != DoudizhuGamePhase.BIDDING && _phase.value != DoudizhuGamePhase.PLAYING) return
        val cur = _seats.value
        val quitter = cur.getOrNull(quitterSeatIdx) ?: return
        if (quitter.isAI) return
        val remainingHumans = cur.filter { !it.isAI && it.seatIndex != quitterSeatIdx }.map { it.seatIndex }
        if (remainingHumans.isEmpty()) return

        roundSettled = true
        cancelPendingAI()
        val unitAnte = effectiveAnte()
        val curMult = clampMultiplier(_multiplier.value)
        val stake = unitAnte * curMult
        val penalty = stake * remainingHumans.size
        val settled = cur.map { s ->
            if (s.isAI) {
                s.copy(qqCoins = 1000, score = 1000, sessionCoinDelta = 0, lastRoundCoinDelta = 0)
            } else {
                val d = if (s.seatIndex == quitterSeatIdx) -penalty else stake
                val baseBal = s.qqCoins ?: (if (s.seatIndex == _mySeatIndex.value && QQCoinBinder.isBound) QQCoinBinder.coins.value else 1000)
                s.copy(
                    qqCoins = maxOf(0, baseBal + d),
                    sessionCoinDelta = s.sessionCoinDelta + d,
                    lastRoundCoinDelta = d,
                    lastActionText = if (s.seatIndex == quitterSeatIdx) "🚨 逃跑认负" else s.lastActionText
                )
            }
        }
        _seats.value = settled
        _winnerSeat.value = remainingHumans.first()
        _phase.value = DoudizhuGamePhase.FINISHED
        _statusBanner.value = "🚨 玩家 [$quitterName] 中途强退逃跑！已判定认负并扣罚 $penalty 金币结算给剩余真人"
        audioMgr.gameRoomAudio.playSfx(if (_mySeatIndex.value == quitterSeatIdx) GameRoomSfx.DDZ_LOSE else GameRoomSfx.DDZ_WIN)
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
        val isActiveMultiHuman = (_phase.value == DoudizhuGamePhase.BIDDING || _phase.value == DoudizhuGamePhase.PLAYING) &&
            _seats.value.count { !it.isAI } > 1 && !roundSettled
        val myIdx = _mySeatIndex.value
        val mySeat = _seats.value.getOrNull(myIdx)
        if (isActiveMultiHuman && mySeat != null && !mySeat.isAI) {
            val unitAnte = effectiveAnte()
            val curMult = clampMultiplier(_multiplier.value)
            val stake = unitAnte * curMult
            val otherHumans = _seats.value.count { !it.isAI && it.seatIndex != myIdx }.coerceAtLeast(1)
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
                    put("kind", "forfeitAction")
                    put("roomCode", activeConnectedRoomCode)
                    put("senderPeerName", myPeerKey())
                    put("senderCharId", _myChar.value.charId)
                    if (QQCoinBinder.token.isNotEmpty()) put("qqToken", QQCoinBinder.token)
                    put("ante", unitAnte)
                    put("coinAnte", unitAnte)
                    put("maxMultiplier", _maxMultiplier.value)
                    put("capMultiplier", _maxMultiplier.value)
                    put("multiplier", curMult)
                    put("forfeit", true)
                    put("forfeitSeat", myIdx)
                }.toString()
                try { webSocket?.send(fRaw) } catch (_: Exception) {}
                Thread { activeChannels.forEach { ch -> try { ch.sendJson(fRaw) } catch (_: Exception) {} } }.start()
            }
            if (isOnlineMultiHumanCoinMatch) refreshQQCoinsAsync()
        }
        stopNetworking(forfeited = isActiveMultiHuman, forfeitedSeat = myIdx)
        _phase.value = DoudizhuGamePhase.LOBBY
        _currentRound.value = 1
        _mySeatIndex.value = 0
        _myReady.value = false
        _multiplier.value = 1
        _lastSpringLabel.value = ""
        playCountsBySeat.fill(0)
        val restoredAnte = QQCoinBinder.normalizeAnte(QQCoinBinder.coinAnte.value)
        _ante.value = restoredAnte
        _baseScore.value = restoredAnte
        syncedCoinAnte = restoredAnte
        peerReadyMap.clear()
        roundSettled = false
        rebuildLobbySeats(forceRebuild = true)
        _statusBanner.value = if (isActiveMultiHuman) {
            "🚨 您在中途强退，已按逃跑认负结算金币"
        } else {
            "✨ 🏠 您已离开并关闭当前房间，返回房间大厅"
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
            val leaveRaw = JSONObject().apply {
                put("kind", "leaveRoom")
                put("roomCode", activeConnectedRoomCode)
                put("senderPeerName", myPeerKey())
                put("senderCharId", _myChar.value.charId)
                if (QQCoinBinder.token.isNotEmpty()) put("qqToken", QQCoinBinder.token)
                if (forfeited) {
                    put("forfeit", true)
                    if (forfeitedSeat >= 0) put("forfeitSeat", forfeitedSeat)
                }
            }.toString()
            try { closingWs?.send(leaveRaw) } catch (_: Exception) {}
            Thread {
                closingChannels.forEach { ch ->
                    try { ch.sendJson(leaveRaw) } catch (_: Exception) {}
                }
            }.start()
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
        hasUnmodifiedIosWsPeer = false
        _mySeatIndex.value = 0
        _connectedPeerNames.value = emptyList()
        val sockTcp = tcpServerSocket; tcpServerSocket = null
        val sockWs = wsServerSocket; wsServerSocket = null
        val sockCli = clientSocket; clientSocket = null
        val sockUdp = udpSocket; udpSocket = null
        val sockBtSrv = btServerSocket; btServerSocket = null
        val sockBtCli = btClientSocket; btClientSocket = null
        try { bleAdvertiser?.stopAdvertising(bleAdvCallback) } catch (_: Exception) {}
        try { bleScanner?.stopScan(bleScanCallback) } catch (_: Exception) {}
        try { gattServer?.close() } catch (_: Exception) {}
        try { bleClientGatt?.close() } catch (_: Exception) {}
        val closeAllBlocking = {
            try { sockTcp?.close() } catch (_: Exception) {}
            try { sockWs?.close() } catch (_: Exception) {}
            try { sockCli?.close() } catch (_: Exception) {}
            try { sockUdp?.close() } catch (_: Exception) {}
            try { sockBtSrv?.close() } catch (_: Exception) {}
            try { sockBtCli?.close() } catch (_: Exception) {}
            try { closingWs?.close(1000, if (forfeited) "Forfeit" else "Leave") } catch (_: Exception) {}
            closingChannels.forEach { try { it.close() } catch (_: Exception) {} }
        }
        if (forfeited) {
            mainHandler.postDelayed({
                Thread(closeAllBlocking, "DdzNetClose").apply { isDaemon = true; start() }
            }, 180L)
        } else {
            Thread(closeAllBlocking, "DdzNetClose").apply { isDaemon = true; start() }
        }
        webSocket = null
        try { if (multicastLock?.isHeld == true) multicastLock?.release() } catch (_: Exception) {}
        activeChannels.clear()
        bleConnectedDevices.clear()
        try { nsdRegListener?.let { nsdManager?.unregisterService(it) } } catch (_: Exception) {}
        try { nsdDiscListener?.let { nsdManager?.stopServiceDiscovery(it) } } catch (_: Exception) {}
        nsdRegListener = null
        nsdDiscListener = null
        rebuildLobbySeats()
    }

    private fun handleIncomingBluetoothSocket(sock: BluetoothSocket) {
        attachRawLineChannel(sock.inputStream, sock.outputStream)
    }

    private val packetSendExecutor = Executors.newSingleThreadExecutor { r ->
        Thread(r, "DdzPacketSender").apply { isDaemon = true }
    }

    @SuppressLint("MissingPermission")
    private fun sendPacketJson(pkt: JSONObject) {
        val raw = pkt.toString()
        packetSendExecutor.execute {
            activeChannels.forEach { ch ->
                try { ch.sendJson(raw) } catch (_: Exception) {}
            }
            try { webSocket?.send(raw) } catch (_: Exception) {}
            val gSrv = gattServer
            val gChar = bleCharacteristic
            if (gSrv != null && gChar != null && bleConnectedDevices.isNotEmpty()) {
                val bytes = (raw + "\n").toByteArray(Charsets.UTF_8)
                for (dev in bleConnectedDevices) {
                    var offset = 0
                    while (offset < bytes.size) {
                        val end = minOf(offset + 180, bytes.size)
                        gChar.value = bytes.copyOfRange(offset, end)
                        try { gSrv.notifyCharacteristicChanged(dev, gChar, false) } catch (_: Exception) {}
                        offset = end
                        Thread.sleep(15)
                    }
                }
            }
        }
    }

    private fun sendJoinRequestPacket(isReconnect: Boolean = false) {
        val pkt = JSONObject().apply {
            put("kind", "joinRequest"); if (QQCoinBinder.token.isNotEmpty()) put("qqToken", QQCoinBinder.token)
            if ((_isServerConnected.value || shouldMaintainOnlineConnection) && QQCoinBinder.isBound) put("senderQQCoins", QQCoinBinder.coins.value)
            put("roomCode", activeConnectedRoomCode.ifEmpty { _roomCode.value.trim() })
            put("senderPeerName", myPeerKey())
            put("senderCharId", _myChar.value.charId)
            put("isReady", _myReady.value)
            put("ready", _myReady.value)
            if (isReconnect) put("reconnect", true)
        }
        sendPacketJson(pkt)
    }

    private fun syncRulesIfHost() {
        if (isRoomAuthorityVal && (_isHostingRoom.value || _isServerConnected.value)) {
            broadcastFullStateSync()
        }
    }

    private fun broadcastFullStateSync(forfeit: Boolean = false, forfeitSeat: Int = -1) {
        if (!isRoomAuthorityVal && !hasUnmodifiedIosWsPeer) return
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
            put("roomCode", activeConnectedRoomCode.ifEmpty { _roomCode.value.trim() })
            put("senderPeerName", myKey)
            put("senderCharId", _myChar.value.charId)
            put("hostPeerName", myKey)
            if (orderedRoomPeers.isNotEmpty()) {
                put("roomPeers", JSONArray().apply {
                    orderedRoomPeers.forEach { (n, cid) ->
                        put(JSONObject().apply {
                            put("name", n)
                            put("charId", cid)
                            put("displayName", cleanPeerLabel(n))
                            put("isReady", if (n == myKey) _myReady.value else (peerReadyMap[n] ?: false))
                        })
                    }
                })
            }
            put("seats", JSONArray().apply { _seats.value.forEach { put(it.toJson()) } })
            put("holeCards", JSONArray().apply { _holeCards.value.forEach { put(it.toJson()) } })
            put("phase", _phase.value.wireName)
            put("matchOver", _phase.value == DoudizhuGamePhase.MATCH_OVER)
            put("currentTurnSeat", _currentTurnSeat.value)
            put("highestBid", _highestBid.value)
            put("highestBidderSeat", _highestBidderSeat.value)
            put("multiplier", _multiplier.value)
            if (_lastSpringLabel.value.isNotEmpty()) put("springLabel", _lastSpringLabel.value)
            _lastValidHand.value?.let { put("lastValidHand", it.toJson()) }
            put("lastPlaySeat", _lastPlaySeat.value)
            _winnerSeat.value?.let { put("winnerSeat", it) }
            put("statusBanner", _statusBanner.value)
            put("totalRounds", _totalRounds.value)
            put("currentRound", _currentRound.value)
            put("baseScore", curAnte)
            put("maxMultiplier", _maxMultiplier.value)
            put("capMultiplier", _maxMultiplier.value)
            put("turnTimeLimit", _turnTimeLimit.value)
            put("allowCardCounter", _allowCardCounter.value)
            put("aiDifficulty", _aiDifficulty.value.label)
        }
        sendPacketJson(pkt)
    }

    private fun promoteAuthorityIfNeededAndResumeAI() {
        val prevAuth = isRoomAuthorityVal
        val myKey = myPeerKey()
        val newAuth = when {
            orderedRoomPeers.isNotEmpty() -> {
                val first = orderedRoomPeers.first().first
                first == myKey || first == _myNickname.value
            }
            _seats.value.any { !it.isAI } -> _seats.value.indexOfFirst { !it.isAI } == _mySeatIndex.value
            else -> true
        }
        _isRoomAuthority.value = newAuth
        if (newAuth) {
            if (!prevAuth) {
                _statusBanner.value = "👑 原房主已离开，您已自动接任 [${_roomCode.value}] 房主！"
            }
            if (_phase.value == DoudizhuGamePhase.BIDDING || _phase.value == DoudizhuGamePhase.PLAYING) {
                broadcastFullStateSync()
                runAITurnsIfNeeded()
            } else if (_phase.value == DoudizhuGamePhase.LOBBY || _phase.value == DoudizhuGamePhase.FINISHED || _phase.value == DoudizhuGamePhase.MATCH_OVER) {
                if (_phase.value == DoudizhuGamePhase.LOBBY) {
                    rebuildLobbySeats(forceRebuild = true)
                }
                broadcastFullStateSync()
            }
        }
    }

    private fun handleReceivedPacketJson(raw: String) {
        try {
            val obj = JSONObject(raw)
            val pktRoom = obj.optString("roomCode").trim()
            val myCode = _roomCode.value.trim()
            if (myCode.isEmpty() || pktRoom != myCode) return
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
                    val leftIdx = if (explicitSeat in _seats.value.indices) explicitSeat else _seats.value.indexOfFirst {
                        !it.isAI && (it.peerDisplayName == leftPeer || cleanPeerLabel(it.peerDisplayName) == cleanLeft)
                    }
                    orderedRoomPeers.removeAll { it.first == leftPeer || cleanPeerLabel(it.first) == cleanLeft }
                    _connectedPeerNames.value = orderedRoomPeers.map { it.first }.filter { it != myPeerKey() && it != _myNickname.value }
                    val newAuth = orderedRoomPeers.isEmpty() || orderedRoomPeers.first().first == myPeerKey() || orderedRoomPeers.first().first == _myNickname.value
                    _isRoomAuthority.value = newAuth
                    if (leftIdx >= 0 && (_phase.value == DoudizhuGamePhase.BIDDING || _phase.value == DoudizhuGamePhase.PLAYING) && _seats.value.count { !it.isAI } > 1 && !roundSettled) {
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
                    peerCharMap.remove(leftPeer)
                    peerReadyMap.remove(leftPeer)
                    cancelAutoStart()
                    _connectedPeerNames.value = orderedRoomPeers.map { it.first }.filter { it != myPeerKey() && it != _myNickname.value }
                    val newAuth = orderedRoomPeers.isEmpty() || orderedRoomPeers.first().first == myPeerKey() || orderedRoomPeers.first().first == _myNickname.value
                    _isRoomAuthority.value = newAuth
                    if (_phase.value == DoudizhuGamePhase.LOBBY || _phase.value == DoudizhuGamePhase.FINISHED || _phase.value == DoudizhuGamePhase.MATCH_OVER) {
                        if (_phase.value == DoudizhuGamePhase.LOBBY) {
                            rebuildLobbySeats(forceRebuild = true)
                        }
                        promoteAuthorityIfNeededAndResumeAI()
                        _statusBanner.value = "ℹ️ 玩家 [$cleanLeft] 已离开房间 $myCode${if (isRoomAuthorityVal) "，您当前为房主" else ""}"
                    } else if (hadMultiHuman && leftIdx >= 0 && !roundSettled) {
                        if (newAuth) {
                            settleForfeit(leftIdx, cleanLeft, broadcast = true)
                        } else {
                            _statusBanner.value = "🚨 玩家 [$cleanLeft] 中途强退逃跑，正在结算认负金币..."
                        }
                    } else {
                        val list = _seats.value.toMutableList()
                        for (i in list.indices) {
                            if (list[i].peerDisplayName == leftPeer || cleanPeerLabel(list[i].peerDisplayName) == cleanLeft) {
                                val orig = cleanPeerLabel(list[i].name)
                                val aiLabel = if (orig.contains("AI接管")) orig else "$orig (AI接管)"
                                list[i] = list[i].copy(isAI = true, qqCoins = 1000, name = aiLabel, lastActionText = "🤖 AI接管")
                            }
                        }
                        _seats.value = list
                        _statusBanner.value = "🤖 玩家 [$cleanLeft] 已退房，由 AI 自动接管出牌！"
                        promoteAuthorityIfNeededAndResumeAI()
                    }
                }
                "roomFull" -> {
                    val msg = obj.optString("statusBanner").ifBlank { "⚠️ 房间 [$myCode] 人数已满 (3/3人)，无法进入！请更换其他房号" }
                    stopNetworking()
                    _phase.value = DoudizhuGamePhase.LOBBY
                    _statusBanner.value = msg
                }
                "roomRoster" -> {
                    val rArr = obj.optJSONArray("roomPeers") ?: return
                    if (rArr.length() == 0) return
                    orderedRoomPeers.clear()
                    for (i in 0 until rArr.length()) {
                        val item = rArr.getJSONObject(i)
                        val pName = item.optString("name")
                        val pCid = item.optInt("charId", 1)
                        orderedRoomPeers.add(pName to pCid)
                        val ch = CharacterFilter.fiveIndividuals.firstOrNull { it.charId == pCid } ?: CharacterFilter.MIO
                        peerCharMap[pName] = ch
                    }
                    _connectedPeerNames.value = orderedRoomPeers.map { it.first }.filter { it != myKey && it != _myNickname.value }
                    val prevAuth = isRoomAuthorityVal
                    val firstKey = orderedRoomPeers.first().first
                    val newAuth = (firstKey == myKey || firstKey == _myNickname.value)
                    _isRoomAuthority.value = newAuth

                    if (_phase.value == DoudizhuGamePhase.LOBBY || _phase.value == DoudizhuGamePhase.FINISHED || _phase.value == DoudizhuGamePhase.MATCH_OVER) {
                        if (_phase.value == DoudizhuGamePhase.LOBBY) {
                            rebuildLobbySeats(forceRebuild = true)
                        }
                        if (newAuth) {
                            _statusBanner.value = "👑 您是房间 [$myCode] 的房主 (当前 ${orderedRoomPeers.size}/3 人)，全员点击【准备】后自动开局"
                            if (!prevAuth || orderedRoomPeers.size > 1) {
                                broadcastFullStateSync()
                            }
                        } else {
                            val hostName = cleanPeerLabel(orderedRoomPeers.first().first)
                            _statusBanner.value = "✅ 已进入房间 [$myCode] (当前 ${orderedRoomPeers.size}/3 人)，房主: [$hostName]"
                        }
                    } else {
                        val activeSet = orderedRoomPeers.map { it.first }.toSet()
                        val vanishedHumans = _seats.value.filter { !it.isAI && !activeSet.contains(it.peerDisplayName) }
                        val hadMultiHuman = _seats.value.count { !it.isAI } > 1
                        if (hadMultiHuman && vanishedHumans.isNotEmpty() && !roundSettled) {
                            val q = vanishedHumans.first()
                            val qName = cleanPeerLabel(q.peerDisplayName)
                            if (newAuth) {
                                settleForfeit(q.seatIndex, qName, broadcast = true)
                            } else {
                                _statusBanner.value = "🚨 玩家 [$qName] 中途断线逃跑，正在结算认负金币..."
                            }
                            return
                        }
                        var anyTurnedAI = false
                        _seats.value = _seats.value.map { s ->
                            if (!s.isAI && !activeSet.contains(s.peerDisplayName)) {
                                anyTurnedAI = true
                                s.copy(isAI = true, qqCoins = 1000, name = "${s.character.displayName(currentLang())} (AI接管)")
                            } else s
                        }
                        if (anyTurnedAI || (!prevAuth && newAuth)) {
                            promoteAuthorityIfNeededAndResumeAI()
                        }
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
                    if (isRoomAuthorityVal && (_phase.value == DoudizhuGamePhase.MATCH_OVER || _phase.value == DoudizhuGamePhase.FINISHED)) {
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
                    hasUnmodifiedIosWsPeer = false
                    val isReconn = obj.optBoolean("reconnect", false)
                    val incomingReady = if (obj.has("isReady")) obj.optBoolean("isReady", false) else obj.optBoolean("ready", false)
                    if (isRoomAuthorityVal && (_isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection)) {
                        val alreadyIn = orderedRoomPeers.any { it.first == senderName || cleanPeerLabel(it.first) == cleanPeerLabel(senderName) }
                        if (!alreadyIn && orderedRoomPeers.size >= 3) {
                            sendPacketJson(JSONObject().apply {
                                put("kind", "roomFull")
                                put("roomCode", myCode)
                                put("senderPeerName", myKey)
                                put("senderCharId", _myChar.value.charId)
                                put("statusBanner", "⚠️ 房间 [$myCode] 人数已满 (3/3人)，无法加入！")
                            })
                            return
                        }
                        val ch = CharacterFilter.fiveIndividuals.firstOrNull { it.charId == senderCid } ?: CharacterFilter.MIO
                        peerCharMap[senderName] = ch
                        if (obj.has("senderQQCoins") && !obj.isNull("senderQQCoins")) {
                            peerQQCoins[senderName] = obj.optInt("senderQQCoins")
                        }
                        if (!alreadyIn) {
                            orderedRoomPeers.add(senderName to senderCid)
                            peerReadyMap[senderName] = incomingReady
                            cancelAutoStart()
                        } else {
                            val idx = orderedRoomPeers.indexOfFirst { it.first == senderName || cleanPeerLabel(it.first) == cleanPeerLabel(senderName) }
                            if (idx >= 0) orderedRoomPeers[idx] = senderName to senderCid
                            if (_phase.value == DoudizhuGamePhase.LOBBY) peerReadyMap[senderName] = incomingReady
                        }
                        val peers = _connectedPeerNames.value.toMutableList()
                        peers.removeAll { it == "iOS 玩家" }
                        if (!peers.contains(senderName)) {
                            peers.add(senderName)
                        }
                        _connectedPeerNames.value = peers
                        if (_phase.value == DoudizhuGamePhase.LOBBY) {
                            rebuildLobbySeats(forceRebuild = true)
                            if (!isReconn) {
                                _statusBanner.value = "🎉 [${cleanPeerLabel(senderName)}] 已加入房间 $myCode！(当前 ${orderedRoomPeers.size}/3 人)"
                            }
                        }
                        sendPacketJson(JSONObject().apply {
                            put("kind", "roomRoster")
                            put("roomCode", myCode)
                            put("senderPeerName", myKey)
                            put("senderCharId", _myChar.value.charId)
                            put("hostPeerName", myKey)
                            put("roomPeers", JSONArray().apply {
                                orderedRoomPeers.forEach { (n, cid) ->
                                    put(JSONObject().apply {
                                        put("name", n)
                                        put("charId", cid)
                                        put("displayName", cleanPeerLabel(n))
                                    })
                                }
                            })
                        })
                        broadcastFullStateSync()
                    }
                }
                "stateSync" -> {
                    if (senderName == myKey && !hasUnmodifiedIosWsPeer) return
                    val rArr = obj.optJSONArray("roomPeers")
                    if (rArr != null && rArr.length() > 0) {
                        orderedRoomPeers.clear()
                        for (i in 0 until rArr.length()) {
                            val item = rArr.getJSONObject(i)
                            orderedRoomPeers.add(item.optString("name") to item.optInt("charId", 1))
                        }
                        _connectedPeerNames.value = orderedRoomPeers.map { it.first }.filter { it != myKey && it != _myNickname.value }
                    }
                    val hostName = obj.optString("hostPeerName")
                    _isRoomAuthority.value = if (hostName.isNotEmpty()) (hostName == myKey || hostName == _myNickname.value) else false

                    val sArr = obj.optJSONArray("seats")
                    var parsedSeats: List<DoudizhuPlayerSeat> = emptyList()
                    if (sArr != null) {
                        parsedSeats = (0 until sArr.length()).map { DoudizhuPlayerSeat.fromJson(sArr.getJSONObject(it)) }
                    }
                    val hArr = obj.optJSONArray("holeCards")
                    if (hArr != null) {
                        _holeCards.value = (0 until hArr.length()).map { DoudizhuCard.fromJson(hArr.getJSONObject(it)) }
                    }
                    val phStr = obj.optString("phase", "lobby")
                    val incomingTotalRounds = if (obj.has("totalRounds")) obj.optInt("totalRounds", _totalRounds.value) else _totalRounds.value
                    val incomingCurrentRound = if (obj.has("currentRound")) obj.optInt("currentRound", _currentRound.value) else _currentRound.value
                    val isMatchOverWire = obj.optBoolean("matchOver", false) ||
                        (phStr == "roundOver" && incomingTotalRounds > 0 && incomingCurrentRound >= incomingTotalRounds)
                    val newPhase = when {
                        phStr == "roundOver" && isMatchOverWire -> DoudizhuGamePhase.MATCH_OVER
                        phStr == "roundOver" -> DoudizhuGamePhase.FINISHED
                        phStr == "bidding" -> DoudizhuGamePhase.BIDDING
                        phStr == "playing" -> DoudizhuGamePhase.PLAYING
                        else -> DoudizhuGamePhase.LOBBY
                    }
                    var newTurn = obj.optInt("currentTurnSeat", 0)
                    _highestBid.value = obj.optInt("highestBid", 0)
                    _highestBidderSeat.value = obj.optInt("highestBidderSeat", -1)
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
                    _multiplier.value = clampMultiplier(obj.optInt("multiplier", 1))
                    _lastSpringLabel.value = obj.optString("springLabel", "")
                    val prevPhase = _phase.value
                    val prevHand = _lastValidHand.value
                    val newHand = EvaluatedDoudizhuHand.fromJson(obj.optJSONObject("lastValidHand"))
                    _lastValidHand.value = newHand
                    _lastPlaySeat.value = obj.optInt("lastPlaySeat", -1)
                    _winnerSeat.value = if (obj.has("winnerSeat") && !obj.isNull("winnerSeat")) obj.optInt("winnerSeat") else null
                    _statusBanner.value = obj.optString("statusBanner", _statusBanner.value)
                    if (obj.has("totalRounds")) _totalRounds.value = obj.optInt("totalRounds", _totalRounds.value)
                    if (obj.has("currentRound")) _currentRound.value = obj.optInt("currentRound", _currentRound.value)
                    if (obj.has("turnTimeLimit")) {
                        val ttl = obj.optInt("turnTimeLimit", _turnTimeLimit.value)
                        _turnTimeLimit.value = ttl
                        _turnRemainingSeconds.value = ttl
                    }
                    if (obj.has("allowCardCounter")) _allowCardCounter.value = obj.optBoolean("allowCardCounter", _allowCardCounter.value)
                    if (obj.has("aiDifficulty")) {
                        val lbl = obj.optString("aiDifficulty")
                        DoudizhuAIDifficulty.values().firstOrNull { it.label == lbl }?.let { _aiDifficulty.value = it }
                    }

                    if (parsedSeats.isNotEmpty()) {
                        _seats.value = parsedSeats
                        parsedSeats.filter { !it.isAI }.forEach { ps -> peerReadyMap[ps.peerDisplayName] = ps.isReady }
                        val exactIdx = parsedSeats.indexOfFirst { it.peerDisplayName == myKey }
                        if (exactIdx >= 0) {
                            _mySeatIndex.value = exactIdx
                        } else if (!isRoomAuthorityVal) {
                            val guestIdx = (1 until parsedSeats.size).firstOrNull { idx ->
                                !parsedSeats[idx].isAI && cleanPeerLabel(parsedSeats[idx].peerDisplayName) == cleanNickname()
                            } ?: orderedRoomPeers.indexOfFirst { it.first == myKey || cleanPeerLabel(it.first) == cleanNickname() }
                            if (guestIdx >= 0 && guestIdx < parsedSeats.size) {
                                _mySeatIndex.value = guestIdx
                            }
                        } else {
                            val fallbackIdx = parsedSeats.indexOfFirst { cleanPeerLabel(it.peerDisplayName) == cleanNickname() }
                            if (fallbackIdx >= 0) _mySeatIndex.value = fallbackIdx
                        }
                        if (newPhase == DoudizhuGamePhase.LOBBY) {
                            _myReady.value = parsedSeats.getOrNull(_mySeatIndex.value)?.isReady ?: false
                        }
                    }
                    if (newPhase == DoudizhuGamePhase.LOBBY && prevPhase != DoudizhuGamePhase.LOBBY) {
                        roundSettled = false
                        _myReady.value = parsedSeats.getOrNull(_mySeatIndex.value)?.isReady ?: false
                    }
                    if (newPhase == DoudizhuGamePhase.BIDDING && prevPhase != DoudizhuGamePhase.BIDDING) {
                        _selectedCardIds.value = emptySet()
                        _playedCardsHistory.value = emptyList()
                        hintIndex = 0
                        roundSettled = false
                        _myReady.value = false
                        peerReadyMap.clear()
                    }
                    if (newHand != null && newHand != prevHand) {
                        val sfx = when (newHand.type) {
                            DoudizhuHandType.ROCKET -> GameRoomSfx.DDZ_ROCKET
                            DoudizhuHandType.BOMB -> GameRoomSfx.DDZ_BOMB
                            DoudizhuHandType.AIRPLANE -> GameRoomSfx.DDZ_AIRPLANE
                            DoudizhuHandType.STRAIGHT, DoudizhuHandType.DOUBLE_STRAIGHT -> GameRoomSfx.DDZ_STRAIGHT
                            else -> GameRoomSfx.DDZ_PLAY
                        }
                        audioMgr.gameRoomAudio.playSfx(sfx)
                    }
                    val isNowSettled = (newPhase == DoudizhuGamePhase.FINISHED || newPhase == DoudizhuGamePhase.MATCH_OVER)
                    val wasSettled = (prevPhase == DoudizhuGamePhase.FINISHED || prevPhase == DoudizhuGamePhase.MATCH_OVER)
                    if (isNowSettled && !wasSettled) {
                        roundSettled = true
                        val isForfeit = obj.optBoolean("forfeit", false)
                        val forfeitSeat = obj.optInt("forfeitSeat", -1)
                        val wIdx = _winnerSeat.value ?: -1
                        val wSeat = _seats.value.getOrNull(wIdx)
                        val mySeat = _seats.value.getOrNull(_mySeatIndex.value)
                        val myWon = if (isForfeit) {
                            forfeitSeat != _mySeatIndex.value
                        } else {
                            wSeat != null && mySeat != null && mySeat.isLandlord == wSeat.isLandlord
                        }
                        audioMgr.gameRoomAudio.playSfx(if (myWon) GameRoomSfx.DDZ_WIN else GameRoomSfx.DDZ_LOSE)
                        if (isOnlineMultiHumanCoinMatch) {
                            val myDelta = mySeat?.lastRoundCoinDelta ?: 0
                            if (myDelta != 0) QQCoinBinder.applyLocalCoinDelta(context, myDelta)
                            refreshQQCoinsAsync()
                        }
                    }
                    _phase.value = newPhase
                    _currentTurnSeat.value = newTurn
                    _turnRemainingSeconds.value = if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 25
                    if (newPhase == DoudizhuGamePhase.BIDDING || newPhase == DoudizhuGamePhase.PLAYING) {
                        ensureTurnTimerRunning()
                    }
                }
                "bidAction" -> {
                    if (isRoomAuthorityVal && _phase.value == DoudizhuGamePhase.BIDDING) {
                        val seatIdx = _seats.value.indexOfFirst { it.peerDisplayName == senderName || cleanPeerLabel(it.peerDisplayName) == cleanPeerLabel(senderName) }
                        if (seatIdx >= 0 && seatIdx == _currentTurnSeat.value) {
                            processBid(seatIdx, obj.optInt("bidScore", 0))
                        }
                    }
                }
                "playCardsAction" -> {
                    if (isRoomAuthorityVal && _phase.value == DoudizhuGamePhase.PLAYING) {
                        val seatIdx = _seats.value.indexOfFirst { it.peerDisplayName == senderName || cleanPeerLabel(it.peerDisplayName) == cleanPeerLabel(senderName) }
                        val cArr = obj.optJSONArray("playedCards")
                        if (seatIdx >= 0 && seatIdx == _currentTurnSeat.value && cArr != null) {
                            val cards = (0 until cArr.length()).map { DoudizhuCard.fromJson(cArr.getJSONObject(it)) }
                            val eval = evaluateHand(cards)
                            val prev = if (_lastPlaySeat.value == seatIdx || _lastPlaySeat.value == -1) null else _lastValidHand.value
                            if (eval.type != DoudizhuHandType.INVALID && (prev == null || canBeat(eval, prev))) {
                                executePlay(seatIdx, eval)
                            }
                        }
                    }
                }
                "passAction" -> {
                    if (isRoomAuthorityVal && _phase.value == DoudizhuGamePhase.PLAYING) {
                        val seatIdx = _seats.value.indexOfFirst { it.peerDisplayName == senderName || cleanPeerLabel(it.peerDisplayName) == cleanPeerLabel(senderName) }
                        if (seatIdx >= 0 && seatIdx == _currentTurnSeat.value && _lastPlaySeat.value != seatIdx && _lastPlaySeat.value != -1) {
                            executePass(seatIdx)
                        }
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Packet parse error: ${e.message}")
        }
    }

    // =========================================================================
    // 4. Game Play & Complete Doudizhu Rules Engine (1:1 with iOS)
    // =========================================================================
    private fun handleTurnTimeout() {
        val actor = _currentTurnSeat.value
        val seat = _seats.value.getOrNull(actor) ?: return
        if (_phase.value == DoudizhuGamePhase.BIDDING) {
            processBid(actor, 0)
        } else if (_phase.value == DoudizhuGamePhase.PLAYING) {
            val target = if (_lastPlaySeat.value == actor || _lastPlaySeat.value == -1) null else _lastValidHand.value
            if (seat.isAI) {
                val chosen = findHints(seat.hand, target).firstOrNull()
                if (chosen != null) {
                    executePlay(actor, evaluateHand(chosen))
                    return
                }
            }
            if (_lastPlaySeat.value == actor || _lastPlaySeat.value == -1) {
                seat.hand.lastOrNull()?.let { c -> executePlay(actor, evaluateHand(listOf(c))) }
            } else {
                executePass(actor)
            }
        }
    }

    fun startNewGame() {
        val inRoom = _isHostingRoom.value || _isServerConnected.value || shouldMaintainOnlineConnection || _connectedPeerNames.value.isNotEmpty() || orderedRoomPeers.size > 1
        if (inRoom && !isRoomAuthorityVal) {
            _statusBanner.value = "⏳ 只有1号房主可以开启下一局，请等待房主发牌..."
            return
        }
        // NEVER wrap back to round 1 automatically after final round (e.g. 3/3) finishes!
        if (_phase.value == DoudizhuGamePhase.MATCH_OVER ||
            (_phase.value == DoudizhuGamePhase.FINISHED && _totalRounds.value > 0 && _currentRound.value >= _totalRounds.value)
        ) {
            returnToLobbyForNewMatch()
            return
        }
        cancelPendingAI()
        cancelAutoStart()
        roundSettled = false
        _myReady.value = false
        peerReadyMap.clear()
        if (!inRoom) {
            _isRoomAuthority.value = true
            _mySeatIndex.value = 0
        }
        if (_phase.value == DoudizhuGamePhase.FINISHED) {
            _currentRound.value += 1
        }
        // Rebuild seats from orderedRoomPeers so connected human players never get replaced by AI on Round 2+!
        rebuildLobbySeats(forceRebuild = true)

        val deck = createShuffledDeck()
        val p0 = deck.subList(0, 17).sortedWith(compareByDescending<DoudizhuCard> { it.rank }.thenBy { it.suit.ordinal })
        val p1 = deck.subList(17, 34).sortedWith(compareByDescending<DoudizhuCard> { it.rank }.thenBy { it.suit.ordinal })
        val p2 = deck.subList(34, 51).sortedWith(compareByDescending<DoudizhuCard> { it.rank }.thenBy { it.suit.ordinal })
        val hole = deck.subList(51, 54).sortedWith(compareByDescending<DoudizhuCard> { it.rank }.thenBy { it.suit.ordinal })

        val cur = _seats.value
        val s0 = cur.getOrNull(0)?.copy(hand = p0, isLandlord = false, lastPlayed = emptyList(), lastActionText = "", passedLast = false)
            ?: DoudizhuPlayerSeat(0, "${cleanNickname()} (${_myChar.value.displayName(currentLang())})", _myChar.value, false, myPeerKey(), hand = p0)
        val s1 = cur.getOrNull(1)?.copy(hand = p1, isLandlord = false, lastPlayed = emptyList(), lastActionText = "", passedLast = false)
            ?: DoudizhuPlayerSeat(1, "秋山澪 (AI)", CharacterFilter.MIO, true, hand = p1)
        val s2 = cur.getOrNull(2)?.copy(hand = p2, isLandlord = false, lastPlayed = emptyList(), lastActionText = "", passedLast = false)
            ?: DoudizhuPlayerSeat(2, "田井中律 (AI)", CharacterFilter.RITSU, true, hand = p2)

        _seats.value = listOf(s0, s1, s2)
        _holeCards.value = hole
        _selectedCardIds.value = emptySet()
        _highestBid.value = 0
        _highestBidderSeat.value = -1
        _bidsCount.value = 0
        _multiplier.value = 1
        _lastSpringLabel.value = ""
        playCountsBySeat.fill(0)
        _lastValidHand.value = null
        _lastPlaySeat.value = -1
        _winnerSeat.value = null
        _playedCardsHistory.value = emptyList()
        hintIndex = 0
        // Randomly pick starting bidder (0, 1, or 2) instead of always host (0)
        _currentTurnSeat.value = (0..2).random()
        _turnRemainingSeconds.value = if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 25
        _phase.value = DoudizhuGamePhase.BIDDING
        _statusBanner.value = "🃏 发牌完成！轮到 [${_seats.value[_currentTurnSeat.value].name}] 叫地主"
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.DDZ_PLAY)
        ensureTurnTimerRunning()
        broadcastFullStateSync()
        val firstSeat = _seats.value.getOrNull(_currentTurnSeat.value)
        if (firstSeat != null && firstSeat.isAI) {
            val r = Runnable {
                aiRunnable = null
                if (_phase.value == DoudizhuGamePhase.BIDDING && _currentTurnSeat.value == firstSeat.seatIndex) {
                    val aiScore = evaluateHandStrength(firstSeat.hand)
                    val aiBid = when {
                        aiScore >= 80 -> 3
                        aiScore >= 55 -> 2
                        aiScore >= 35 -> 1
                        else -> 0
                    }
                    processBid(firstSeat.seatIndex, aiBid)
                }
            }
            aiRunnable = r
            mainHandler.postDelayed(r, 800L)
        }
    }

    fun submitBid(bid: Int) {
        val myIdx = _mySeatIndex.value
        if (_phase.value != DoudizhuGamePhase.BIDDING || _currentTurnSeat.value != myIdx) return
        if (!isRoomAuthorityVal && !hasUnmodifiedIosWsPeer) {
            sendPacketJson(JSONObject().apply {
                put("kind", "bidAction")
                put("roomCode", _roomCode.value)
                put("senderPeerName", myPeerKey())
                put("senderCharId", _myChar.value.charId)
                put("bidScore", bid)
            })
            return
        }
        processBid(myIdx, bid)
    }

    private fun processBid(seatIdx: Int, bid: Int) {
        val curSeats = _seats.value.toMutableList()
        curSeats[seatIdx] = curSeats[seatIdx].copy(lastActionText = if (bid == 0) "不叫" else "叫 $bid 分")
        _seats.value = curSeats

        if (bid > _highestBid.value) {
            _highestBid.value = bid
            _highestBidderSeat.value = seatIdx
            _multiplier.value = clampMultiplier(maxOf(1, bid))
        }
        _bidsCount.value += 1
        audioMgr.gameRoomAudio.playSfx(if (bid > 0) GameRoomSfx.DDZ_BID else GameRoomSfx.DDZ_PASS)

        if (_highestBid.value == 3 || _bidsCount.value >= 3) {
            val landlord = if (_highestBidderSeat.value >= 0) _highestBidderSeat.value else 0
            assignLandlord(landlord)
        } else {
            val next = (seatIdx + 1) % 3
            _currentTurnSeat.value = next
            _turnRemainingSeconds.value = _turnTimeLimit.value
            val nextSeat = _seats.value[next]
            _statusBanner.value = "✨ 轮到 [${nextSeat.name}] 叫分 (当前最高: ${_highestBid.value}分)"
            broadcastFullStateSync()

            if (nextSeat.isAI) {
                cancelPendingAI()
                val r = Runnable {
                    aiRunnable = null
                    if (_phase.value != DoudizhuGamePhase.BIDDING || _currentTurnSeat.value != next) return@Runnable
                    val aiScore = evaluateHandStrength(nextSeat.hand)
                    val aiBid = when {
                        aiScore >= 80 && _highestBid.value < 3 -> 3
                        aiScore >= 55 && _highestBid.value < 2 -> 2
                        aiScore >= 35 && _highestBid.value < 1 -> 1
                        else -> 0
                    }
                    processBid(next, aiBid)
                }
                aiRunnable = r
                mainHandler.postDelayed(r, 700L)
            }
        }
    }

    private fun assignLandlord(landlordIdx: Int) {
        val updated = _seats.value.map { s ->
            if (s.seatIndex == landlordIdx) {
                val combined = (s.hand + _holeCards.value).sortedWith(compareByDescending<DoudizhuCard> { it.rank }.thenBy { it.suit.ordinal })
                s.copy(isLandlord = true, hand = combined, lastActionText = "🎩 地主")
            } else {
                s.copy(isLandlord = false, lastActionText = "🌾 农民")
            }
        }
        _seats.value = updated
        playCountsBySeat.fill(0)
        _lastSpringLabel.value = ""
        _currentTurnSeat.value = landlordIdx
        _turnRemainingSeconds.value = _turnTimeLimit.value
        _lastValidHand.value = null
        _lastPlaySeat.value = landlordIdx
        _phase.value = DoudizhuGamePhase.PLAYING
        _statusBanner.value = "👑 [${updated[landlordIdx].name}] 成为地主！获得三张底牌并优先出牌"
        broadcastFullStateSync()

        if (updated[landlordIdx].isAI) {
            runAITurnsIfNeeded()
        }
    }

    fun toggleSelectCard(cardId: String) {
        val cur = _selectedCardIds.value.toMutableSet()
        if (cur.contains(cardId)) cur.remove(cardId) else cur.add(cardId)
        _selectedCardIds.value = cur
    }

    fun clearSelection() {
        _selectedCardIds.value = emptySet()
    }

    fun playSelectedCards() {
        val myIdx = _mySeatIndex.value
        if (_phase.value != DoudizhuGamePhase.PLAYING || _currentTurnSeat.value != myIdx) return
        val mySeat = _seats.value[myIdx]
        val chosen = mySeat.hand.filter { _selectedCardIds.value.contains(it.id) }
        if (chosen.isEmpty()) {
            _statusBanner.value = "⚠️ 请先点选要出的扑克牌！"
            return
        }
        val eval = evaluateHand(chosen)
        if (eval.type == DoudizhuHandType.INVALID) {
            _statusBanner.value = "⚠️ 所选牌型不合法（支持单张/对子/三带一/三带二/顺子/连对/飞机/四带二/炸弹/王炸）"
            return
        }
        val prev = if (_lastPlaySeat.value == myIdx || _lastPlaySeat.value == -1) null else _lastValidHand.value
        if (prev != null && !canBeat(eval, prev)) {
            _statusBanner.value = "⚠️ 所选牌型无法大过上家的 [${prev.type.label}]！"
            return
        }
        if (!isRoomAuthorityVal && !hasUnmodifiedIosWsPeer) {
            sendPacketJson(JSONObject().apply {
                put("kind", "playCardsAction")
                put("roomCode", _roomCode.value)
                put("senderPeerName", myPeerKey())
                put("senderCharId", _myChar.value.charId)
                put("playedCards", JSONArray().apply { chosen.forEach { put(it.toJson()) } })
            })
            _selectedCardIds.value = emptySet()
            return
        }
        executePlay(myIdx, eval)
    }

    fun passTurn() {
        val myIdx = _mySeatIndex.value
        if (_phase.value != DoudizhuGamePhase.PLAYING || _currentTurnSeat.value != myIdx) return
        if (_lastPlaySeat.value == -1 || _lastPlaySeat.value == myIdx) {
            _statusBanner.value = "⚠️ 当前由您自由领出，不能选择【不出】！"
            return
        }
        if (!isRoomAuthorityVal && !hasUnmodifiedIosWsPeer) {
            sendPacketJson(JSONObject().apply {
                put("kind", "passAction")
                put("roomCode", _roomCode.value)
                put("senderPeerName", myPeerKey())
                put("senderCharId", _myChar.value.charId)
            })
            return
        }
        executePass(myIdx)
    }

    fun hintCards() {
        val myIdx = _mySeatIndex.value
        if (_phase.value != DoudizhuGamePhase.PLAYING || _currentTurnSeat.value != myIdx) return
        val myHand = _seats.value[myIdx].hand
        val target = if (_lastPlaySeat.value == myIdx || _lastPlaySeat.value == -1) null else _lastValidHand.value
        val candidates = findHints(myHand, target)
        if (candidates.isNotEmpty()) {
            val chosen = candidates[hintIndex % candidates.size]
            hintIndex += 1
            _selectedCardIds.value = chosen.map { it.id }.toSet()
        } else {
            _statusBanner.value = "💡 没有能大过上家的牌，建议点击【不出】"
        }
    }

    private fun executePlay(seatIdx: Int, eval: EvaluatedDoudizhuHand) {
        cancelPendingAI()
        if (seatIdx in playCountsBySeat.indices) {
            playCountsBySeat[seatIdx] += 1
        }
        if (eval.type == DoudizhuHandType.BOMB || eval.type == DoudizhuHandType.ROCKET) {
            _multiplier.value = clampMultiplier(_multiplier.value * 2)
        }
        _lastValidHand.value = eval
        _lastPlaySeat.value = seatIdx
        _playedCardsHistory.value = _playedCardsHistory.value + eval.cards
        hintIndex = 0

        val updated = _seats.value.map { s ->
            if (s.seatIndex == seatIdx) {
                val rem = s.hand.filterNot { c -> eval.cards.any { it.id == c.id } }
                s.copy(hand = rem, lastPlayed = eval.cards, lastActionText = eval.type.label, passedLast = false)
            } else {
                s
            }
        }
        _seats.value = updated
        if (seatIdx == _mySeatIndex.value) _selectedCardIds.value = emptySet()

        val playSfx = when (eval.type) {
            DoudizhuHandType.ROCKET -> GameRoomSfx.DDZ_ROCKET
            DoudizhuHandType.BOMB -> GameRoomSfx.DDZ_BOMB
            DoudizhuHandType.AIRPLANE -> GameRoomSfx.DDZ_AIRPLANE
            DoudizhuHandType.STRAIGHT, DoudizhuHandType.DOUBLE_STRAIGHT -> GameRoomSfx.DDZ_STRAIGHT
            else -> GameRoomSfx.DDZ_PLAY
        }
        audioMgr.gameRoomAudio.playSfx(playSfx)

        val winner = updated[seatIdx]
        if (winner.hand.isEmpty()) {
            if (roundSettled) return
            roundSettled = true
            _winnerSeat.value = seatIdx
            // Spring (春天) / Anti-Spring (反春) doubles multiplier, clamped only when cap > 0
            val landlordIdx = updated.indexOfFirst { it.isLandlord }
            val isSpring = winner.isLandlord && updated.filter { !it.isLandlord }.all { playCountsBySeat[it.seatIndex] == 0 }
            val isAntiSpring = !winner.isLandlord && landlordIdx >= 0 && playCountsBySeat[landlordIdx] <= 1
            if (isSpring) {
                _multiplier.value = clampMultiplier(_multiplier.value * 2)
                _lastSpringLabel.value = "春天"
            } else if (isAntiSpring) {
                _multiplier.value = clampMultiplier(_multiplier.value * 2)
                _lastSpringLabel.value = "反春"
            } else {
                _multiplier.value = clampMultiplier(_multiplier.value)
                _lastSpringLabel.value = ""
            }
            val finalMult = _multiplier.value
            val unitAnte = effectiveAnte()
            val stake = unitAnte * finalMult
            val capLabel = QQCoinBinder.formatMultiplierCap(_maxMultiplier.value)
            val springTag = if (_lastSpringLabel.value.isNotEmpty()) " · 🌸${_lastSpringLabel.value}" else ""

            val isMatchComplete = (_totalRounds.value > 0 && _currentRound.value >= _totalRounds.value)
            _phase.value = if (isMatchComplete) DoudizhuGamePhase.MATCH_OVER else DoudizhuGamePhase.FINISHED
            val isMultiHuman = updated.count { !it.isAI } > 1
            val isOnlineCoins = isOnlineMultiHumanCoinMatch
            val settled = if (isMultiHuman) {
                val winHumans = updated.filter { !it.isAI && it.isLandlord == winner.isLandlord }.map { it.seatIndex }
                val loseHumans = updated.filter { !it.isAI && it.isLandlord != winner.isLandlord }.map { it.seatIndex }
                val deltas = HashMap<Int, Int>()
                if (winHumans.isNotEmpty() && loseHumans.isNotEmpty()) {
                    if (loseHumans.size == 1 && winHumans.size == 2) {
                        deltas[loseHumans[0]] = -(stake * 2)
                        winHumans.forEach { deltas[it] = stake }
                    } else if (winHumans.size == 1 && loseHumans.size == 2) {
                        deltas[winHumans[0]] = stake * 2
                        loseHumans.forEach { deltas[it] = -stake }
                    } else {
                        deltas[winHumans[0]] = stake
                        deltas[loseHumans[0]] = -stake
                    }
                }
                updated.map { s ->
                    if (s.isAI) {
                        s.copy(qqCoins = 1000, score = 1000, sessionCoinDelta = 0, lastRoundCoinDelta = 0)
                    } else {
                        val d = deltas[s.seatIndex] ?: 0
                        val baseBal = s.qqCoins ?: (if (s.seatIndex == _mySeatIndex.value && QQCoinBinder.isBound) QQCoinBinder.coins.value else 1000)
                        s.copy(
                            qqCoins = maxOf(0, baseBal + d),
                            sessionCoinDelta = s.sessionCoinDelta + d,
                            lastRoundCoinDelta = d
                        )
                    }
                }
            } else {
                updated.map { s ->
                    if (s.isAI) {
                        s.copy(qqCoins = 1000, score = 1000, sessionCoinDelta = 0, lastRoundCoinDelta = 0)
                    } else {
                        s.copy(lastRoundCoinDelta = 0)
                    }
                }
            }
            _seats.value = settled
            val mySeat = settled.getOrNull(_mySeatIndex.value)
            val myWon = mySeat != null && mySeat.isLandlord == winner.isLandlord
            val myCoinDelta = mySeat?.lastRoundCoinDelta ?: 0
            val mySessionDelta = mySeat?.sessionCoinDelta ?: 0
            _statusBanner.value = when {
                isMatchComplete && isMultiHuman -> "🏆 整场结束 (${_totalRounds.value}/${_totalRounds.value}局)！底注${unitAnte}🪙·x$finalMult($capLabel)$springTag · 最终真人金币 ${if (mySessionDelta >= 0) "+$mySessionDelta" else "$mySessionDelta"}"
                isMatchComplete -> "🏆 整场结束 (${_totalRounds.value}/${_totalRounds.value}局)！[${winner.name}] 赢得收官局 (底注${unitAnte}🪙·x$finalMult/$capLabel$springTag)"
                isMultiHuman -> "🎉 第${_currentRound.value}局结束！[${winner.name}] (${if (winner.isLandlord) "🎩 地主" else "🌾 农民"}) 获胜 · 底注${unitAnte}🪙×${finalMult}倍($capLabel)$springTag · 真人金币 ${if (myCoinDelta >= 0) "+$myCoinDelta" else "$myCoinDelta"}"
                else -> "🎉 第${_currentRound.value}局结束！[${winner.name}] (${if (winner.isLandlord) "🎩 地主" else "🌾 农民"}) 获胜！(底注${unitAnte}🪙·倍数 x$finalMult/$capLabel$springTag · 金币不变)"
            }
            audioMgr.gameRoomAudio.playSfx(if (myWon) GameRoomSfx.DDZ_WIN else GameRoomSfx.DDZ_LOSE)
            if (isOnlineCoins) {
                if (myCoinDelta != 0) QQCoinBinder.applyLocalCoinDelta(context, myCoinDelta)
                refreshQQCoinsAsync()
            }
            runCatching {
                val detail = if (isMultiHuman) {
                    "底注${unitAnte}🪙 x$finalMult($capLabel)$springTag 真人金币 ${if (myCoinDelta >= 0) "+$myCoinDelta" else "$myCoinDelta"}"
                } else {
                    "底注${unitAnte}🪙 倍数 x$finalMult($capLabel)$springTag"
                }
                com.tomy.httnavicompanion.HTTNaviApp.instance.localLLMManager.recordGameOutcome("放课后斗地主", myWon, detail)
            }
            broadcastFullStateSync()
            return
        }

        val next = (seatIdx + 1) % 3
        _currentTurnSeat.value = next
        _turnRemainingSeconds.value = if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 25
        _statusBanner.value = "[${updated[seatIdx].name}] 打出 ${eval.type.label}，轮到 [${updated[next].name}]"
        broadcastFullStateSync()
        runAITurnsIfNeeded()
    }

    private fun executePass(seatIdx: Int) {
        cancelPendingAI()
        audioMgr.gameRoomAudio.playSfx(GameRoomSfx.DDZ_PASS)
        val updated = _seats.value.map { s ->
            if (s.seatIndex == seatIdx) s.copy(lastPlayed = emptyList(), lastActionText = "不出", passedLast = true) else s
        }
        _seats.value = updated
        val next = (seatIdx + 1) % 3
        _currentTurnSeat.value = next
        _turnRemainingSeconds.value = if (_turnTimeLimit.value > 0) _turnTimeLimit.value else 25
        if (_lastPlaySeat.value == next) {
            _lastValidHand.value = null
            _seats.value = _seats.value.map { it.copy(lastPlayed = emptyList(), lastActionText = "", passedLast = false) }
        }
        _statusBanner.value = "[${updated[seatIdx].name}] 选择不出，轮到 [${_seats.value[next].name}] 出牌"
        broadcastFullStateSync()
        runAITurnsIfNeeded()
    }

    private fun runAITurnsIfNeeded() {
        cancelPendingAI()
        val cur = _currentTurnSeat.value
        val seat = _seats.value.getOrNull(cur) ?: return
        if (_phase.value != DoudizhuGamePhase.PLAYING || !seat.isAI) return

        val delayMs = if (hasUnmodifiedIosWsPeer) 1150L else 750L
        val r = Runnable {
            aiRunnable = null
            if (_phase.value != DoudizhuGamePhase.PLAYING || _currentTurnSeat.value != cur) return@Runnable
            val activeSeat = _seats.value.getOrNull(cur) ?: return@Runnable
            if (!activeSeat.isAI) return@Runnable
            val target = if (_lastPlaySeat.value == cur || _lastPlaySeat.value == -1) null else _lastValidHand.value
            val hints = findHints(activeSeat.hand, target)
            val chosen = hints.firstOrNull()
            if (chosen != null) {
                val ev = evaluateHand(chosen)
                // Farmer cooperation: don't bomb teammate farmer's high hand
                if (target != null && _lastPlaySeat.value >= 0 && !activeSeat.isLandlord && !_seats.value[_lastPlaySeat.value].isLandlord) {
                    if (ev.type == DoudizhuHandType.BOMB || ev.type == DoudizhuHandType.ROCKET || target.mainRank >= 13) {
                        executePass(cur)
                        return@Runnable
                    }
                }
                executePlay(cur, ev)
            } else {
                executePass(cur)
            }
        }
        aiRunnable = r
        mainHandler.postDelayed(r, delayMs)
    }

    // Complete 1:1 Hint Finder matching iOS DoudizhuHandEvaluator.findHints
    private fun findHints(hand: List<DoudizhuCard>, target: EvaluatedDoudizhuHand?): List<List<DoudizhuCard>> {
        val asc = hand.sortedBy { it.rank }
        if (asc.isEmpty()) return emptyList()
        val byRank = asc.groupBy { it.rank }
        val uniqueRanks = byRank.keys.sorted()
        val hints = mutableListOf<List<DoudizhuCard>>()

        if (target == null || target.type == DoudizhuHandType.INVALID) {
            for (r in uniqueRanks) {
                val arr = byRank[r] ?: continue
                when (arr.size) {
                    1 -> hints.add(arr)
                    2 -> hints.add(arr)
                    3 -> {
                        val kickerR = uniqueRanks.firstOrNull { it != r && (byRank[it]?.isNotEmpty() == true) }
                        val k = kickerR?.let { byRank[it]?.firstOrNull() }; if (k != null) hints.add(arr + k) else hints.add(arr)
                    }
                }
            }
            if (hints.isEmpty()) hints.add(listOf(asc.first()))
            return hints
        }

        if (target.type == DoudizhuHandType.ROCKET) return emptyList()

        when (target.type) {
            DoudizhuHandType.SINGLE -> {
                for (r in uniqueRanks) {
                    if (r > target.mainRank) {
                        byRank[r]?.firstOrNull()?.let { hints.add(listOf(it)) }
                    }
                }
            }
            DoudizhuHandType.PAIR -> {
                for (r in uniqueRanks) {
                    val arr = byRank[r] ?: continue
                    if (r > target.mainRank && arr.size >= 2) hints.add(arr.take(2))
                }
            }
            DoudizhuHandType.TRIPLE -> {
                for (r in uniqueRanks) {
                    val arr = byRank[r] ?: continue
                    if (r > target.mainRank && arr.size >= 3) hints.add(arr.take(3))
                }
            }
            DoudizhuHandType.TRIPLE_ONE -> {
                for (r in uniqueRanks) {
                    val arr = byRank[r] ?: continue
                    if (r > target.mainRank && arr.size >= 3) {
                        val kickerR = uniqueRanks.firstOrNull { it != r }
                        val k = kickerR?.let { byRank[it]?.firstOrNull() }; if (k != null) hints.add(arr.take(3) + k)
                    }
                }
            }
            DoudizhuHandType.TRIPLE_PAIR -> {
                for (r in uniqueRanks) {
                    val arr = byRank[r] ?: continue
                    if (r > target.mainRank && arr.size >= 3) {
                        val kickerR = uniqueRanks.firstOrNull { it != r && (byRank[it]?.size ?: 0) >= 2 }
                        if (kickerR != null) hints.add(arr.take(3) + byRank[kickerR].orEmpty().take(2))
                    }
                }
            }
            DoudizhuHandType.STRAIGHT -> {
                val len = target.length
                val validSingleRanks = uniqueRanks.filter { it <= 14 }
                if (validSingleRanks.size >= len) {
                    for (startIdx in 0..(validSingleRanks.size - len)) {
                        val slice = validSingleRanks.subList(startIdx, startIdx + len)
                        if (slice.last() - slice.first() == len - 1 && slice.last() > target.mainRank) {
                            val straight = slice.mapNotNull { byRank[it]?.firstOrNull() }; if (straight.size == len) hints.add(straight)
                        }
                    }
                }
            }
            DoudizhuHandType.DOUBLE_STRAIGHT -> {
                val pairCount = target.length / 2
                val validPairRanks = uniqueRanks.filter { it <= 14 && (byRank[it]?.size ?: 0) >= 2 }
                if (validPairRanks.size >= pairCount) {
                    for (startIdx in 0..(validPairRanks.size - pairCount)) {
                        val slice = validPairRanks.subList(startIdx, startIdx + pairCount)
                        if (slice.last() - slice.first() == pairCount - 1 && slice.last() > target.mainRank) {
                            val combo = mutableListOf<DoudizhuCard>()
                            slice.forEach { r -> combo.addAll(byRank[r].orEmpty().take(2)) }
                            hints.add(combo)
                        }
                    }
                }
            }
            else -> {}
        }

        for (r in uniqueRanks) {
            val arr = byRank[r] ?: continue
            if (arr.size == 4 && (target.type != DoudizhuHandType.BOMB || r > target.mainRank)) {
                hints.add(arr)
            }
        }
        val j1 = byRank[16]?.firstOrNull()
        val j2 = byRank[17]?.firstOrNull()
        if (j1 != null && j2 != null) {
            hints.add(listOf(j2, j1))
        }
        return hints
    }

    private fun evaluateHandStrength(hand: List<DoudizhuCard>): Int {
        var s = 0
        hand.forEach {
            when (it.rank) {
                17 -> s += 20
                16 -> s += 15
                15 -> s += 10
                14 -> s += 5
            }
        }
        s += hand.groupBy { it.rank }.count { it.value.size == 4 } * 25
        return s
    }

    // Complete 1:1 Hand Evaluator matching iOS DoudizhuHandEvaluator.evaluate
    fun evaluateHand(cards: List<DoudizhuCard>): EvaluatedDoudizhuHand {
        if (cards.isEmpty()) return EvaluatedDoudizhuHand(DoudizhuHandType.INVALID, 0, 0, emptyList())
        val counts = cards.groupingBy { it.rank }.eachCount()
        // Order cards by (group frequency desc, rank desc, suit ordinal asc) so triples/quads appear before kickers
        val ordered = cards.sortedWith(
            compareByDescending<DoudizhuCard> { counts[it.rank] ?: 0 }
                .thenByDescending { it.rank }
                .thenBy { it.suit.ordinal }
        )
        val sortedByRankDesc = cards.sortedWith(compareByDescending<DoudizhuCard> { it.rank }.thenBy { it.suit.ordinal })
        val n = cards.size
        val groups = counts.entries.sortedWith(compareByDescending<Map.Entry<Int, Int>> { it.value }.thenByDescending { it.key })

        if (n == 1) return EvaluatedDoudizhuHand(DoudizhuHandType.SINGLE, sortedByRankDesc[0].rank, 1, ordered)
        if (n == 2) {
            if (sortedByRankDesc[0].rank == 17 && sortedByRankDesc[1].rank == 16) {
                return EvaluatedDoudizhuHand(DoudizhuHandType.ROCKET, 99, 2, sortedByRankDesc)
            }
            if (groups.size == 1 && groups[0].value == 2) {
                return EvaluatedDoudizhuHand(DoudizhuHandType.PAIR, groups[0].key, 2, ordered)
            }
            return EvaluatedDoudizhuHand(DoudizhuHandType.INVALID, 0, n, ordered)
        }
        if (n == 3) {
            if (groups.size == 1 && groups[0].value == 3) {
                return EvaluatedDoudizhuHand(DoudizhuHandType.TRIPLE, groups[0].key, 3, ordered)
            }
            return EvaluatedDoudizhuHand(DoudizhuHandType.INVALID, 0, n, ordered)
        }
        if (n == 4) {
            if (groups.size == 1 && groups[0].value == 4) {
                return EvaluatedDoudizhuHand(DoudizhuHandType.BOMB, groups[0].key, 4, ordered)
            }
            if (groups.size == 2 && groups[0].value == 3) {
                return EvaluatedDoudizhuHand(DoudizhuHandType.TRIPLE_ONE, groups[0].key, 4, ordered)
            }
            return EvaluatedDoudizhuHand(DoudizhuHandType.INVALID, 0, n, ordered)
        }
        if (n == 5 && groups.size == 2 && groups[0].value == 3 && groups[1].value == 2) {
            return EvaluatedDoudizhuHand(DoudizhuHandType.TRIPLE_PAIR, groups[0].key, 5, ordered)
        }
        if (n == 6 && groups[0].value == 4) {
            return EvaluatedDoudizhuHand(DoudizhuHandType.FOUR_WITH_TWO, groups[0].key, 6, ordered)
        }
        if (n == 8 && groups[0].value == 4 && groups.size == 3 && groups[1].value == 2 && groups[2].value == 2) {
            return EvaluatedDoudizhuHand(DoudizhuHandType.FOUR_WITH_TWO, groups[0].key, 8, ordered)
        }
        if (n >= 5 && groups.size == n) {
            val maxR = sortedByRankDesc.first().rank
            val minR = sortedByRankDesc.last().rank
            if (maxR <= 14 && (maxR - minR == n - 1)) {
                return EvaluatedDoudizhuHand(DoudizhuHandType.STRAIGHT, maxR, n, sortedByRankDesc)
            }
        }
        if (n >= 6 && n % 2 == 0 && groups.size == n / 2 && groups.all { it.value == 2 && it.key <= 14 }) {
            val pairRanks = groups.map { it.key }.sorted()
            if (pairRanks.last() - pairRanks.first() == (n / 2 - 1)) {
                return EvaluatedDoudizhuHand(DoudizhuHandType.DOUBLE_STRAIGHT, pairRanks.last(), n, sortedByRankDesc)
            }
        }
        val tripleRanks = groups.filter { it.value >= 3 && it.key <= 14 }.map { it.key }.sorted()
        if (tripleRanks.size >= 2) {
            var maxConsec = 1
            var bestHigh = tripleRanks.last()
            var curConsec = 1
            for (i in 1 until tripleRanks.size) {
                if (tripleRanks[i] == tripleRanks[i - 1] + 1) {
                    curConsec += 1
                    if (curConsec >= maxConsec) {
                        maxConsec = curConsec
                        bestHigh = tripleRanks[i]
                    }
                } else {
                    curConsec = 1
                }
            }
            if (maxConsec >= 2) {
                if (n == maxConsec * 3 || n == maxConsec * 4 || (n == maxConsec * 5 && groups.count { it.value == 2 } >= maxConsec)) {
                    return EvaluatedDoudizhuHand(DoudizhuHandType.AIRPLANE, bestHigh, n, ordered)
                }
            }
        }
        return EvaluatedDoudizhuHand(DoudizhuHandType.INVALID, 0, n, ordered)
    }

    private fun canBeat(challenger: EvaluatedDoudizhuHand, prev: EvaluatedDoudizhuHand): Boolean {
        if (challenger.type == DoudizhuHandType.ROCKET) return true
        if (prev.type == DoudizhuHandType.ROCKET) return false
        if (challenger.type == DoudizhuHandType.BOMB && prev.type != DoudizhuHandType.BOMB) return true
        if (challenger.type != DoudizhuHandType.BOMB && prev.type == DoudizhuHandType.BOMB) return false
        if (challenger.type == prev.type && challenger.length == prev.length) return challenger.mainRank > prev.mainRank
        return false
    }

    private fun createShuffledDeck(): List<DoudizhuCard> {
        val list = ArrayList<DoudizhuCard>(54)
        for (r in 3..15) {
            for (s in listOf(CardSuit.SPADE, CardSuit.HEART, CardSuit.CLUB, CardSuit.DIAMOND)) {
                list.add(DoudizhuCard("${s.symbol}_$r", r, s))
            }
        }
        list.add(DoudizhuCard("joker_16", 16, CardSuit.JOKER))
        list.add(DoudizhuCard("joker_17", 17, CardSuit.JOKER))
        list.shuffle()
        return list
    }
}
