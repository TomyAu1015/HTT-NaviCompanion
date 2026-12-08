package com.tomy.httnavicompanion.ui.cockpit

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.audio.LocalLLMManager
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.UUID
import kotlin.concurrent.thread
import kotlin.math.max
import kotlin.math.min

data class UndercoverWordPair(
    val civilian: String,
    val undercover: String,
    val category: String
) {
    val symmetricKey: String
        get() {
            val a = civilian.trim()
            val b = undercover.trim()
            return if (a <= b) "$a|$b" else "$b|$a"
        }
}

enum class UndercoverRole(val label: String) {
    CIVILIAN("平民"),
    UNDERCOVER("卧底"),
    BLANK("白板")
}

data class UndercoverPlayerState(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val role: UndercoverRole,
    val word: String,
    val alive: Boolean = true,
    val isBot: Boolean = false
)

enum class UndercoverPhase {
    SETUP, DEALING, SPEAKING, FINISHED
}

private object UndercoverWordBank {
    private const val PREFS_NAME = "htt_undercover_wordbank_v1"
    private const val KEY_CUSTOM_WORDS = "custom_words_json"
    private const val KEY_USED_KEYS = "used_pair_keys"
    private const val KEY_LAST_SYNC_MS = "last_sync_ms"

    private val REMOTE_URLS: List<String> = listOfNotNull(
        if (com.tomy.httnavicompanion.data.ServerConfig.isConfigured) {
            com.tomy.httnavicompanion.data.ServerConfig.httpUrl("/party/undercover_words.json")
        } else null,
        "https://raw.githubusercontent.com/TomyAu1015/HTT-NaviCompanion/main/party_words/undercover_words.json"
    )

    val builtInPairs: List<UndercoverWordPair> = listOf(
        // 美食
        UndercoverWordPair("奶茶", "咖啡", "美食"),
        UndercoverWordPair("饺子", "馄饨", "美食"),
        UndercoverWordPair("包子", "馒头", "美食"),
        UndercoverWordPair("可乐", "雪碧", "美食"),
        UndercoverWordPair("火锅", "麻辣烫", "美食"),
        UndercoverWordPair("烤肉", "铁板烧", "美食"),
        UndercoverWordPair("米线", "螺蛳粉", "美食"),
        UndercoverWordPair("汉堡", "肉夹馍", "美食"),
        UndercoverWordPair("西瓜", "哈密瓜", "美食"),
        UndercoverWordPair("草莓", "蓝莓", "美食"),
        UndercoverWordPair("薯片", "锅巴", "美食"),
        UndercoverWordPair("豆浆", "牛奶", "美食"),
        UndercoverWordPair("油条", "麻花", "美食"),
        UndercoverWordPair("蛋挞", "泡芙", "美食"),
        UndercoverWordPair("寿司", "饭团", "美食"),
        UndercoverWordPair("披萨", "煎饼果子", "美食"),
        UndercoverWordPair("红茶", "绿茶", "美食"),
        UndercoverWordPair("冰淇淋", "酸奶", "美食"),
        // 日常
        UndercoverWordPair("电梯", "扶梯", "日常"),
        UndercoverWordPair("空调", "电风扇", "日常"),
        UndercoverWordPair("眼镜", "墨镜", "日常"),
        UndercoverWordPair("枕头", "抱枕", "日常"),
        UndercoverWordPair("牙刷", "牙线", "日常"),
        UndercoverWordPair("雨伞", "雨衣", "日常"),
        UndercoverWordPair("自行车", "电动车", "日常"),
        UndercoverWordPair("地铁", "高铁", "日常"),
        UndercoverWordPair("微信", "QQ", "日常"),
        UndercoverWordPair("抖音", "快手", "日常"),
        UndercoverWordPair("微博", "小红书", "日常"),
        UndercoverWordPair("耳机", "音响", "日常"),
        UndercoverWordPair("充电宝", "数据线", "日常"),
        UndercoverWordPair("笔记本", "平板电脑", "日常"),
        UndercoverWordPair("闹钟", "秒表", "日常"),
        UndercoverWordPair("镜子", "玻璃", "日常"),
        UndercoverWordPair("拖鞋", "凉鞋", "日常"),
        UndercoverWordPair("背包", "手提包", "日常"),
        UndercoverWordPair("信用卡", "储蓄卡", "日常"),
        UndercoverWordPair("电影院", "KTV", "日常"),
        // 娱乐 & 游戏
        UndercoverWordPair("斗地主", "麻将", "娱乐"),
        UndercoverWordPair("狼人杀", "剧本杀", "娱乐"),
        UndercoverWordPair("王者荣耀", "和平精英", "娱乐"),
        UndercoverWordPair("Switch", "PS5", "娱乐"),
        UndercoverWordPair("演唱会", "音乐节", "娱乐"),
        UndercoverWordPair("相声", "小品", "娱乐"),
        UndercoverWordPair("魔术", "杂技", "娱乐"),
        UndercoverWordPair("小说", "漫画", "娱乐"),
        UndercoverWordPair("电影", "电视剧", "娱乐"),
        UndercoverWordPair("吉他", "贝斯", "娱乐"),
        UndercoverWordPair("架子鼓", "电子琴", "娱乐"),
        UndercoverWordPair("合唱", "独唱", "娱乐"),
        // 二次元 & 轻音
        UndercoverWordPair("平泽唯", "秋山澪", "二次元"),
        UndercoverWordPair("田井中律", "琴吹紬", "二次元"),
        UndercoverWordPair("中野梓", "平泽忧", "二次元"),
        UndercoverWordPair("轻音部", "音乐社", "二次元"),
        UndercoverWordPair("手办", "徽章", "二次元"),
        UndercoverWordPair("漫展", "同人展", "二次元"),
        UndercoverWordPair("番剧", "剧场版", "二次元"),
        UndercoverWordPair("初音未来", "洛天依", "二次元"),
        UndercoverWordPair("Cosplay", "JK制服", "二次元"),
        UndercoverWordPair("弹幕", "评论区", "二次元"),
        // 校园 & 动物
        UndercoverWordPair("作业", "试卷", "校园"),
        UndercoverWordPair("图书馆", "自习室", "校园"),
        UndercoverWordPair("班主任", "辅导员", "校园"),
        UndercoverWordPair("同桌", "室友", "校园"),
        UndercoverWordPair("黑板", "白板", "校园"),
        UndercoverWordPair("奖学金", "压岁钱", "校园"),
        UndercoverWordPair("熊猫", "考拉", "动物"),
        UndercoverWordPair("猫咪", "小狗", "动物"),
        UndercoverWordPair("老虎", "狮子", "动物"),
        UndercoverWordPair("企鹅", "海豚", "动物"),
        UndercoverWordPair("蝴蝶", "蜜蜂", "动物"),
        UndercoverWordPair("金鱼", "锦鲤", "动物")
    )

    fun loadCustomPairs(ctx: Context): List<UndercoverWordPair> {
        return try {
            val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val raw = prefs.getString(KEY_CUSTOM_WORDS, null) ?: return emptyList()
            parseWordPairsJson(raw, defaultCat = "在线更新")
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun getAllPairs(ctx: Context): List<UndercoverWordPair> {
        val map = LinkedHashMap<String, UndercoverWordPair>()
        for (p in builtInPairs) {
            map[p.symmetricKey] = p
        }
        for (p in loadCustomPairs(ctx)) {
            if (!map.containsKey(p.symmetricKey)) {
                map[p.symmetricKey] = p
            }
        }
        return map.values.toList()
    }

    fun mergeAndSaveCustomPairs(ctx: Context, incoming: List<UndercoverWordPair>): Int {
        if (incoming.isEmpty()) return 0
        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existingKeys = getAllPairs(ctx).map { it.symmetricKey }.toMutableSet()
        val currentCustom = loadCustomPairs(ctx).toMutableList()
        var added = 0
        for (p in incoming) {
            val c = p.civilian.trim()
            val u = p.undercover.trim()
            if (c.isEmpty() || u.isEmpty() || c == u || c.length > 14 || u.length > 14) continue
            val clean = UndercoverWordPair(c, u, p.category.ifBlank { "在线更新" })
            if (existingKeys.add(clean.symmetricKey)) {
                currentCustom.add(clean)
                added++
            }
        }
        if (added > 0) {
            val arr = JSONArray()
            // Cap stored custom words at 500 to keep SharedPreferences lightweight
            val toSave = if (currentCustom.size > 500) currentCustom.takeLast(500) else currentCustom
            for (item in toSave) {
                arr.put(JSONObject().apply {
                    put("c", item.civilian)
                    put("u", item.undercover)
                    put("cat", item.category)
                })
            }
            prefs.edit().putString(KEY_CUSTOM_WORDS, arr.toString()).apply()
        }
        return added
    }

    fun getUsedKeys(ctx: Context): MutableSet<String> {
        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return (prefs.getStringSet(KEY_USED_KEYS, emptySet()) ?: emptySet()).toMutableSet()
    }

    fun markPairUsed(ctx: Context, pair: UndercoverWordPair) {
        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val used = getUsedKeys(ctx)
        used.add(pair.symmetricKey)
        prefs.edit().putStringSet(KEY_USED_KEYS, used).apply()
    }

    fun pickNextPair(ctx: Context, categoryFilter: String): UndercoverWordPair {
        val all = getAllPairs(ctx)
        val pool = if (categoryFilter == "全部") all else all.filter { it.category == categoryFilter }.ifEmpty { all }
        val used = getUsedKeys(ctx)
        var unused = pool.filter { !used.contains(it.symmetricKey) }
        if (unused.isEmpty()) {
            // Reset only keys belonging to this pool so other categories keep history
            val poolKeys = pool.map { it.symmetricKey }.toSet()
            val updatedUsed = used.filterNot { poolKeys.contains(it) }.toSet()
            ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putStringSet(KEY_USED_KEYS, updatedUsed).apply()
            unused = pool
        }
        val chosen = unused.random()
        markPairUsed(ctx, chosen)
        // Randomly swap civilian / undercover direction 50% of the time for freshness
        return if ((0..1).random() == 0) chosen else chosen.copy(civilian = chosen.undercover, undercover = chosen.civilian)
    }

    fun shouldAutoSync(ctx: Context): Boolean {
        val prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val last = prefs.getLong(KEY_LAST_SYNC_MS, 0L)
        return System.currentTimeMillis() - last > 12L * 3600L * 1000L
    }

    fun recordSyncTime(ctx: Context) {
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putLong(KEY_LAST_SYNC_MS, System.currentTimeMillis()).apply()
    }

    fun parseWordPairsJson(raw: String, defaultCat: String): List<UndercoverWordPair> {
        val out = mutableListOf<UndercoverWordPair>()
        val trimmed = raw.trim()
        val arr: JSONArray? = when {
            trimmed.startsWith("[") -> JSONArray(trimmed)
            trimmed.startsWith("{") -> {
                val obj = JSONObject(trimmed)
                obj.optJSONArray("words") ?: obj.optJSONArray("pairs") ?: obj.optJSONArray("data")
            }
            else -> {
                val sIdx = trimmed.indexOf('[')
                val eIdx = trimmed.lastIndexOf(']')
                if (sIdx >= 0 && eIdx > sIdx) JSONArray(trimmed.substring(sIdx, eIdx + 1)) else null
            }
        }
        if (arr != null) {
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val c = (item.optString("c").ifBlank { item.optString("civilian") }).trim()
                val u = (item.optString("u").ifBlank { item.optString("undercover") }).trim()
                val cat = (item.optString("cat").ifBlank { item.optString("category") }).ifBlank { defaultCat }
                if (c.isNotEmpty() && u.isNotEmpty() && c != u) {
                    out.add(UndercoverWordPair(c, u, cat))
                }
            }
        }
        return out
    }

    fun fetchRemoteWordsAsync(ctx: Context, onDone: (Int, Boolean) -> Unit) {
        thread(name = "UndercoverSync") {
            var addedTotal = 0
            var anySuccess = false
            for (urlStr in REMOTE_URLS) {
                try {
                    val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 6000
                        readTimeout = 8000
                        requestMethod = "GET"
                        setRequestProperty("Accept", "application/json")
                    }
                    if (conn.responseCode in 200..299) {
                        val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                        val parsed = parseWordPairsJson(body, defaultCat = "在线更新")
                        if (parsed.isNotEmpty()) {
                            addedTotal += mergeAndSaveCustomPairs(ctx, parsed)
                            anySuccess = true
                            break
                        }
                    }
                    conn.disconnect()
                } catch (_: Exception) {
                }
            }
            if (anySuccess) {
                recordSyncTime(ctx)
            }
            Handler(Looper.getMainLooper()).post { onDone(addedTotal, anySuccess) }
        }
    }

    fun expandWithAIAsync(ctx: Context, llmManager: LocalLLMManager, onDone: (Int, Boolean) -> Unit) {
        val existingSample = getAllPairs(ctx).shuffled().take(15).joinToString("、") { "${it.civilian}/${it.undercover}" }
        val sys = "你是「谁是卧底」中文词库策划专家。请严格只输出纯JSON数组（不要markdown代码块，不要任何多余解释），格式：[{\"c\":\"平民词\",\"u\":\"卧底词\",\"cat\":\"在线更新\"}]. 要求：1) 生成12组高质量、生活中常见、意思相近但有明显区分度的中文词对；2) 每词2到6个汉字；3) 不要与这些已有词重复：$existingSample。"
        llmManager.askCloudAIForPartyGame(sys, "请生成12组全新有趣的「谁是卧底」词对。") { raw ->
            var added = 0
            var ok = false
            if (!raw.isNullOrBlank()) {
                try {
                    val parsed = parseWordPairsJson(raw, defaultCat = "在线更新")
                    if (parsed.isNotEmpty()) {
                        added = mergeAndSaveCustomPairs(ctx, parsed)
                        ok = true
                        recordSyncTime(ctx)
                    }
                } catch (_: Exception) {
                }
            }
            Handler(Looper.getMainLooper()).post { onDone(added, ok) }
        }
    }
}

@Composable
fun KOnUndercoverContent(llmManager: LocalLLMManager? = null, stopSignal: Int = 0) {
    val ctx = LocalContext.current
    val effectiveLlm = llmManager ?: remember { (ctx.applicationContext as HTTNaviApp).localLLMManager }

    var phase by remember { mutableStateOf(UndercoverPhase.SETUP) }
    var players by remember { mutableStateOf(listOf("大强", "冰冰", "小唯", "阿梓")) }
    var newPlayerInput by remember { mutableStateOf("") }
    var spyCount by remember { mutableIntStateOf(1) }
    var includeBlank by remember { mutableStateOf(false) }
    var selectedCategory by remember { mutableStateOf("全部") }
    var voiceHostEnabled by remember { mutableStateOf(true) }

    // Word bank state
    var allPairsCount by remember { mutableIntStateOf(UndercoverWordBank.getAllPairs(ctx).size) }
    var syncStatus by remember { mutableStateOf("已就绪（离线+自动更新）") }
    var isSyncing by remember { mutableStateOf(false) }

    // Active game state
    var currentPair by remember { mutableStateOf<UndercoverWordPair?>(null) }
    var playerStates by remember { mutableStateOf<List<UndercoverPlayerState>>(emptyList()) }
    var dealIndex by remember { mutableIntStateOf(0) }
    var isWordRevealed by remember { mutableStateOf(false) }
    var roundNum by remember { mutableIntStateOf(1) }
    var speakerIndex by remember { mutableIntStateOf(0) }
    var pendingEliminateId by remember { mutableStateOf<String?>(null) }
    var gameBanner by remember { mutableStateOf("请大家依次查看词语") }
    var winnerMessage by remember { mutableStateOf("") }

    // TTS Engine
    var ttsReady by remember { mutableStateOf(false) }
    val tts = remember {
        var engine: TextToSpeech? = null
        engine = TextToSpeech(ctx) { status ->
            if (status == TextToSpeech.SUCCESS) {
                engine?.language = Locale.CHINA
                ttsReady = true
            }
        }
        engine
    }

    fun speak(text: String) {
        if (!voiceHostEnabled) return
        KOnCreativeSpeechHelper.speak(ctx, text)
    }

    fun stopVoice() {
        KOnCreativeSpeechHelper.stop(ctx)
        try {
            tts?.stop()
        } catch (_: Exception) {
        }
    }

    LaunchedEffect(stopSignal) {
        if (stopSignal > 0) stopVoice()
    }

    DisposableEffect(Unit) {
        onDispose {
            try {
                tts?.stop()
                tts?.shutdown()
            } catch (_: Exception) {
            }
        }
    }

    fun runWordBankSync(forceAI: Boolean) {
        if (isSyncing) return
        isSyncing = true
        syncStatus = "正在同步在线题库..."
        UndercoverWordBank.fetchRemoteWordsAsync(ctx) { addedRemote, remoteOk ->
            allPairsCount = UndercoverWordBank.getAllPairs(ctx).size
            if (forceAI || !remoteOk) {
                if (effectiveLlm.hasSavedCloudKey()) {
                    syncStatus = "正在用 AI 扩充新词..."
                    UndercoverWordBank.expandWithAIAsync(ctx, effectiveLlm) { addedAi, aiOk ->
                        allPairsCount = UndercoverWordBank.getAllPairs(ctx).size
                        isSyncing = false
                        val totalAdded = addedRemote + addedAi
                        syncStatus = when {
                            totalAdded > 0 -> "已更新 +$totalAdded 组新词（共 $allPairsCount 组）"
                            remoteOk || aiOk -> "题库已是最新（共 $allPairsCount 组）"
                            else -> "离线词库就绪（共 $allPairsCount 组）"
                        }
                    }
                } else {
                    isSyncing = false
                    syncStatus = if (remoteOk) {
                        if (addedRemote > 0) "在线同步 +$addedRemote 组（共 $allPairsCount 组）" else "题库已是最新（共 $allPairsCount 组）"
                    } else {
                        "本地题库就绪（共 $allPairsCount 组）"
                    }
                }
            } else {
                isSyncing = false
                syncStatus = if (addedRemote > 0) "在线同步 +$addedRemote 组（共 $allPairsCount 组）" else "题库已是最新（共 $allPairsCount 组）"
            }
        }
    }

    // Auto-sync once every 12h on entry
    LaunchedEffect(Unit) {
        if (UndercoverWordBank.shouldAutoSync(ctx)) {
            runWordBankSync(forceAI = false)
        }
    }

    // Enforce valid spy/blank invariants whenever player count changes
    val maxSpies = max(1, (players.size - 1) / 3).coerceAtMost(3)
    LaunchedEffect(players.size, spyCount, includeBlank) {
        if (spyCount > maxSpies) spyCount = maxSpies
        if (spyCount < 1) spyCount = 1
        val canHaveBlank = players.size - spyCount - 1 >= 2
        if (includeBlank && !canHaveBlank) includeBlank = false
    }

    fun startNewDeal() {
        if (players.size < 3) return
        val pair = UndercoverWordBank.pickNextPair(ctx, selectedCategory)
        val safeSpies = spyCount.coerceIn(1, max(1, (players.size - 1) / 3))
        val useBlank = includeBlank && (players.size - safeSpies - 1 >= 2)

        val roles = mutableListOf<UndercoverRole>()
        repeat(safeSpies) { roles.add(UndercoverRole.UNDERCOVER) }
        if (useBlank) roles.add(UndercoverRole.BLANK)
        while (roles.size < players.size) roles.add(UndercoverRole.CIVILIAN)
        roles.shuffle()

        playerStates = players.mapIndexed { idx, name ->
            val r = roles[idx]
            val w = when (r) {
                UndercoverRole.CIVILIAN -> pair.civilian
                UndercoverRole.UNDERCOVER -> pair.undercover
                UndercoverRole.BLANK -> ""
            }
            UndercoverPlayerState(name = name, role = r, word = w, alive = true, isBot = name.startsWith("🤖"))
        }
        currentPair = pair
        val firstHumanIdx = playerStates.indexOfFirst { !it.isBot }
        isWordRevealed = false
        roundNum = 1
        speakerIndex = 0
        pendingEliminateId = null
        winnerMessage = ""
        KOnPartyLiveBoardServer.currentGameTitle = "🕵️ 放课后派对 · 谁是卧底"
        KOnPartyLiveBoardServer.currentRoundInfo = "发牌阶段"
        KOnPartyLiveBoardServer.alivePlayers = playerStates.map { it.name }
        KOnPartyLiveBoardServer.eliminatedLog = emptyList()
        if (firstHumanIdx >= 0) {
            dealIndex = firstHumanIdx
            gameBanner = "请 ${playerStates[firstHumanIdx].name} 查看词语（AI 角色已自动记词）"
            phase = UndercoverPhase.DEALING
            speak("谁是卧底开始发牌，轻音 AI 角色已悄悄记词，请 ${playerStates[firstHumanIdx].name} 查看词语")
        } else {
            dealIndex = 0
            gameBanner = "全员 AI 表演赛开始！"
            phase = UndercoverPhase.SPEAKING
        }

        // Background auto-refresh if unused words running low
        val allCount = UndercoverWordBank.getAllPairs(ctx).size
        val usedCount = UndercoverWordBank.getUsedKeys(ctx).size
        if (allCount - usedCount <= 10 && !isSyncing && effectiveLlm.hasSavedCloudKey()) {
            runWordBankSync(forceAI = true)
        }
    }

    fun eliminatePlayer(targetId: String) {
        val target = playerStates.find { it.id == targetId && it.alive } ?: return
        val updated = playerStates.map {
            if (it.id == targetId) it.copy(alive = false) else it
        }
        playerStates = updated
        pendingEliminateId = null

        val aliveList = updated.filter { it.alive }
        KOnPartyLiveBoardServer.alivePlayers = aliveList.map { it.name }
        KOnPartyLiveBoardServer.eliminatedLog = KOnPartyLiveBoardServer.eliminatedLog + "第${roundNum}轮淘汰：${target.name}（${target.role.label}）"
        KOnPartyLiveBoardServer.pendingPunishmentPlayer = target.name
        val aliveSpies = aliveList.count { it.role == UndercoverRole.UNDERCOVER }
        val aliveBlanks = aliveList.count { it.role == UndercoverRole.BLANK }
        val aliveCivilians = aliveList.count { it.role == UndercoverRole.CIVILIAN }

        when {
            aliveSpies == 0 && aliveBlanks == 0 -> {
                winnerMessage = "🎉 平民阵营胜利！"
                gameBanner = "${target.name}（${target.role.label}）出局，卧底已全部找出！"
                phase = UndercoverPhase.FINISHED
                speak("${target.name} 出局，身份是${target.role.label}。恭喜平民阵营获胜！")
            }
            aliveSpies + aliveBlanks >= aliveCivilians -> {
                winnerMessage = if (aliveBlanks > 0 && aliveSpies == 0) "⬜ 白板胜利！" else "🕵️ 卧底阵营胜利！"
                gameBanner = "${target.name}（${target.role.label}）出局，卧底人数已占优！"
                phase = UndercoverPhase.FINISHED
                speak("${target.name} 出局，身份是${target.role.label}。游戏结束，卧底阵营获胜！")
            }
            else -> {
                roundNum += 1
                val firstAliveIdx = updated.indexOfFirst { it.alive }
                speakerIndex = if (firstAliveIdx >= 0) firstAliveIdx else 0
                val nextSpeaker = updated.getOrNull(speakerIndex)?.name ?: ""
                gameBanner = "${target.name}（${target.role.label}）已淘汰！进入第 $roundNum 轮"
                speak("${target.name} 出局，身份是${target.role.label}。游戏继续，第 $roundNum 轮请 $nextSpeaker 先发言")
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        // Top Status Card
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(
                    when (phase) {
                        UndercoverPhase.FINISHED -> Color(0xFF3E1E5A)
                        else -> Color.Black.copy(alpha = 0.35f)
                    }
                )
                .border(1.5.dp, Color(0xFFFAD048).copy(alpha = 0.6f), RoundedCornerShape(16.dp))
                .padding(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Text(
                text = when (phase) {
                    UndercoverPhase.SETUP -> "🕵️ 放课后派对 · 谁是卧底"
                    UndercoverPhase.DEALING -> "🃏 秘密发牌中 (${dealIndex + 1} / ${playerStates.size})"
                    UndercoverPhase.SPEAKING -> "🎙️ 第 $roundNum 轮发言与投票"
                    UndercoverPhase.FINISHED -> winnerMessage
                },
                color = Color(0xFFFAD048),
                fontSize = 15.sp,
                fontWeight = FontWeight.ExtraBold
            )
            Text(
                text = if (phase == UndercoverPhase.SETUP) syncStatus else gameBanner,
                color = Color.White.copy(alpha = 0.9f),
                fontSize = 12.sp,
                textAlign = TextAlign.Center
            )
        }

        when (phase) {
            UndercoverPhase.SETUP -> {
                // Word Bank Sync Bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(Color.White.copy(alpha = 0.08f))
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("📚 智能题库：$allPairsCount 组词对", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                        Text("每次开局不重样 · 支持在线/AI 自动扩充", color = Color.White.copy(alpha = 0.65f), fontSize = 11.sp)
                    }
                    Button(
                        onClick = { runWordBankSync(forceAI = true) },
                        enabled = !isSyncing,
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4A2B7A)),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp)
                    ) {
                        Text(if (isSyncing) "更新中..." else "🔄 更新题库", fontSize = 11.sp, color = Color.White)
                    }
                }

                // Category Chips
                val categories = listOf("全部", "美食", "日常", "娱乐", "二次元", "校园", "动物", "在线更新")
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    for (cat in categories) {
                        val selected = selectedCategory == cat
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = if (selected) Color(0xFFFAD048) else Color.White.copy(alpha = 0.1f),
                            modifier = Modifier.clickable { selectedCategory = cat }
                        ) {
                            Text(
                                text = cat,
                                color = if (selected) Color.Black else Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                            )
                        }
                    }
                }

                // Players Setup
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.White.copy(alpha = 0.08f))
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    val botCnt = players.count { it.startsWith("🤖") }
                    val humanCnt = players.size - botCnt
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("👥 参与 ${players.size}/12（真人$humanCnt + AI$botCnt，≥3人开局）", color = Color(0xFFFAD048), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        if (players.isNotEmpty()) {
                            Text("清空", color = Color(0xFFFF8A80), fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.clickable { players = emptyList() })
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        for (name in players) {
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = Color(0xFF3E2469)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                ) {
                                    Text(name, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                    Spacer(Modifier.width(6.dp))
                                    Text(
                                        "✕",
                                        color = Color(0xFFFF8A80),
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.clickable {
                                            players = players.filterNot { it == name }
                                        }
                                    )
                                }
                            }
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        listOf("🤖平泽唯", "🤖秋山澪", "🤖田井中律", "🤖琴吹紬", "🤖中野梓").forEach { botName ->
                            val joined = players.contains(botName)
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = if (joined) Color(0xFF2E7D32) else Color(0xFF4A2B7A),
                                modifier = Modifier.clickable {
                                    if (!joined && players.size < 12) {
                                        players = players + botName
                                    } else if (joined) {
                                        players = players.filterNot { it == botName }
                                    }
                                }
                            ) {
                                Text(
                                    if (joined) "✓ $botName" else "+ $botName",
                                    color = Color.White,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                                )
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedTextField(
                            value = newPlayerInput,
                            onValueChange = { if (it.length <= 12) newPlayerInput = it },
                            placeholder = { Text("输入玩家昵称", fontSize = 12.sp, color = Color.Gray) },
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedTextColor = Color.White,
                                unfocusedTextColor = Color.White,
                                focusedBorderColor = Color(0xFFFAD048),
                                unfocusedBorderColor = Color.White.copy(alpha = 0.3f)
                            )
                        )
                        Button(
                            onClick = {
                                val clean = newPlayerInput.trim()
                                if (clean.isNotEmpty() && !players.contains(clean) && players.size < 12) {
                                    players = players + clean
                                    newPlayerInput = ""
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
                        ) {
                            Text("添加", color = Color.Black, fontWeight = FontWeight.Bold)
                        }
                    }
                }

                // Rules Setup
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.White.copy(alpha = 0.08f))
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("🕵️ 卧底数量", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (cnt in 1..3) {
                                val allowed = cnt <= maxSpies
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = when {
                                        spyCount == cnt -> Color(0xFFFAD048)
                                        allowed -> Color.White.copy(alpha = 0.14f)
                                        else -> Color.White.copy(alpha = 0.04f)
                                    },
                                    modifier = Modifier.clickable(enabled = allowed) { spyCount = cnt }
                                ) {
                                    Text(
                                        "${cnt}人",
                                        color = if (spyCount == cnt) Color.Black else if (allowed) Color.White else Color.Gray,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                                    )
                                }
                            }
                        }
                    }

                    val canBlank = players.size - spyCount - 1 >= 2
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("⬜ 加入 1 名白板玩家", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                            Text(if (canBlank) "白板没有词语，需靠听描述猜测自保" else "至少需要 4 人且保留 2 名平民", color = Color.White.copy(alpha = 0.6f), fontSize = 11.sp)
                        }
                        Switch(
                            checked = includeBlank,
                            onCheckedChange = { if (canBlank) includeBlank = it },
                            enabled = canBlank
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("🔊 语音法官播报", color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                        Switch(checked = voiceHostEnabled, onCheckedChange = { voiceHostEnabled = it })
                    }
                }

                Button(
                    onClick = { startNewDeal() },
                    enabled = players.size >= 3,
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
                ) {
                    Text("🃏 开始发牌", color = Color.Black, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold)
                }
            }

            UndercoverPhase.DEALING -> {
                val curPlayer = playerStates.getOrNull(dealIndex)
                if (curPlayer != null) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(18.dp))
                            .background(Color(0xFF281642))
                            .border(1.5.dp, Color(0xFFFAD048).copy(alpha = 0.5f), RoundedCornerShape(18.dp))
                            .padding(20.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Text("请把手机交给", color = Color.White.copy(alpha = 0.7f), fontSize = 13.sp)
                        Text(curPlayer.name, color = Color(0xFFFAD048), fontSize = 26.sp, fontWeight = FontWeight.Black)

                        if (!isWordRevealed) {
                            Button(
                                onClick = { isWordRevealed = true },
                                modifier = Modifier.fillMaxWidth().height(110.dp),
                                shape = RoundedCornerShape(16.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4A2B7A))
                            ) {
                                Text("👆 点击查看我的词语\n（请勿让旁人看到）", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                            }
                        } else {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(Color.Black.copy(alpha = 0.45f))
                                    .border(2.dp, Color(0xFFFAD048), RoundedCornerShape(16.dp))
                                    .padding(vertical = 26.dp, horizontal = 16.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    text = if (curPlayer.role == UndercoverRole.BLANK) "⬜ 你是白板（无词语）" else curPlayer.word,
                                    color = Color.White,
                                    fontSize = 28.sp,
                                    fontWeight = FontWeight.Black,
                                    textAlign = TextAlign.Center
                                )
                            }

                            Button(
                                onClick = {
                                    isWordRevealed = false
                                    val nextHuman = playerStates.indices.firstOrNull { it > dealIndex && !playerStates[it].isBot }
                                    if (nextHuman != null) {
                                        dealIndex = nextHuman
                                        val nextName = playerStates[dealIndex].name
                                        gameBanner = "请 $nextName 查看词语"
                                        speak("请下一位玩家 $nextName 查看词语")
                                    } else {
                                        val firstAlive = playerStates.indexOfFirst { it.alive }.coerceAtLeast(0)
                                        speakerIndex = firstAlive
                                        val firstSpeaker = playerStates.getOrNull(firstAlive)?.name ?: ""
                                        gameBanner = "全员看词完毕！请 $firstSpeaker 先描述词语"
                                        phase = UndercoverPhase.SPEAKING
                                        speak("全员看词完毕！第 1 轮发言开始，请 $firstSpeaker 先描述你的词语")
                                    }
                                },
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                                shape = RoundedCornerShape(14.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
                            ) {
                                Text(
                                    if (dealIndex + 1 < playerStates.size) "🙈 记住了，传给下一位" else "🎙️ 记住了，开始发言",
                                    color = Color.Black,
                                    fontSize = 15.sp,
                                    fontWeight = FontWeight.ExtraBold
                                )
                            }
                        }
                    }
                }
                TextButton(
                    onClick = { stopVoice(); phase = UndercoverPhase.SETUP },
                    modifier = Modifier.align(Alignment.CenterHorizontally)
                ) {
                    Text("返回重新设置", color = Color.White.copy(alpha = 0.7f))
                }
            }

            UndercoverPhase.SPEAKING -> {
                val alivePlayers = playerStates.filter { it.alive }
                val currentSpeaker = playerStates.getOrNull(speakerIndex)?.takeIf { it.alive } ?: alivePlayers.firstOrNull()

                // Speaker Banner
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color(0xFF281642))
                        .padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("当前发言：${currentSpeaker?.name ?: "-"}", color = Color(0xFFFAD048), fontSize = 15.sp, fontWeight = FontWeight.ExtraBold)
                        Text("存活 ${alivePlayers.size} 人 · 描述后点击玩家淘汰", color = Color.White.copy(alpha = 0.7f), fontSize = 11.sp)
                    }
                    Button(
                        onClick = {
                            if (alivePlayers.isNotEmpty()) {
                                val nextAlive = playerStates.indices.firstOrNull { idx ->
                                    idx > speakerIndex && playerStates[idx].alive
                                } ?: playerStates.indexOfFirst { it.alive }
                                if (nextAlive >= 0) {
                                    speakerIndex = nextAlive
                                    val sp = playerStates[nextAlive]
                                    KOnPartyLiveBoardServer.currentRoundInfo = "第 $roundNum 轮 · ${sp.name} 发言"
                                    KOnPartyLiveBoardServer.alivePlayers = alivePlayers.map { it.name }
                                    if (sp.isBot) {
                                        val w = if (sp.role == UndercoverRole.BLANK) "一个常见事物" else sp.word
                                        val persona = when {
                                            sp.name.contains("唯") -> "呆萌容易说漏嘴"
                                            sp.name.contains("澪") -> "害羞认真"
                                            sp.name.contains("律") -> "大大咧咧爱搞笑"
                                            sp.name.contains("紬") -> "温柔大小姐"
                                            else -> "冷静有逻辑"
                                        }
                                        if (effectiveLlm.hasSavedCloudKey()) {
                                            gameBanner = "🤖 ${sp.name} 正在思考发言..."
                                            val sys = "你正在玩「谁是卧底」，扮演轻音少女「${sp.name}」（性格：$persona）。你的词语是「$w」。请用1句话（12~25字）含蓄描述这个词，绝对不能直接说出词里的任何字！"
                                            effectiveLlm.askCloudAIForPartyGame(sys, "现在是第${roundNum}轮，请你发言。") { raw ->
                                                val line = raw?.trim()?.take(40)?.ifBlank { null }
                                                    ?: "这个东西平时大家应该都挺熟悉的，很有特点哦！"
                                                Handler(Looper.getMainLooper()).post {
                                                    gameBanner = "🤖 ${sp.name} 说：「$line」"
                                                    KOnPartyLiveBoardServer.currentBanner = gameBanner
                                                    speak("${sp.name.removePrefix("🤖")}说：$line")
                                                }
                                            }
                                        } else {
                                            val fallback = when {
                                                sp.name.contains("唯") -> "唔…这个东西感觉很好玩，平时经常能看到呢！"
                                                sp.name.contains("梓") -> "从特征来看，它和日常生活中某类物品非常相似。"
                                                else -> "这个词大家一定不陌生，特点挺明显的哦！"
                                            }
                                            gameBanner = "🤖 ${sp.name} 说：「$fallback」"
                                            KOnPartyLiveBoardServer.currentBanner = gameBanner
                                            speak("${sp.name.removePrefix("🤖")}说：$fallback")
                                        }
                                    } else {
                                        gameBanner = "请 ${sp.name} 描述自己的词语"
                                        KOnPartyLiveBoardServer.currentBanner = gameBanner
                                        speak("请 ${sp.name} 发言")
                                    }
                                }
                            }
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4A2B7A))
                    ) {
                        Text("下一位 ▶", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                }

                // Player List with Vote-Out
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (p in playerStates) {
                        val isCurrent = p.id == currentSpeaker?.id && p.alive
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(
                                    when {
                                        !p.alive -> Color.White.copy(alpha = 0.04f)
                                        isCurrent -> Color(0xFF432372)
                                        else -> Color.White.copy(alpha = 0.09f)
                                    }
                                )
                                .border(
                                    width = if (isCurrent) 1.5.dp else 0.5.dp,
                                    color = if (isCurrent) Color(0xFFFAD048) else Color.White.copy(alpha = 0.15f),
                                    shape = RoundedCornerShape(12.dp)
                                )
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Column {
                                Text(
                                    text = if (p.alive) p.name else "${p.name}（已出局 · ${p.role.label}）",
                                    color = if (p.alive) Color.White else Color.Gray,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            if (p.alive) {
                                if (pendingEliminateId == p.id) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Button(
                                            onClick = { eliminatePlayer(p.id) },
                                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFD32F2F)),
                                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)
                                        ) {
                                            Text("确认淘汰", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                                        }
                                        TextButton(onClick = { pendingEliminateId = null }) {
                                            Text("取消", color = Color.LightGray, fontSize = 11.sp)
                                        }
                                    }
                                } else {
                                    Button(
                                        onClick = { pendingEliminateId = p.id },
                                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFE65100)),
                                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                                    ) {
                                        Text("投票淘汰", color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceEvenly
                ) {
                    TextButton(onClick = { startNewDeal() }) {
                        Text("🔄 换词重发", color = Color(0xFFFAD048))
                    }
                    TextButton(onClick = { stopVoice(); phase = UndercoverPhase.SETUP }) {
                        Text("⚙️ 返回设置", color = Color.White.copy(alpha = 0.7f))
                    }
                }
            }

            UndercoverPhase.FINISHED -> {
                currentPair?.let { pair ->
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(Color.White.copy(alpha = 0.08f))
                            .padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text("📖 本局词牌揭晓（${pair.category}）", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Box(
                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(Color(0xFF1B5E20).copy(alpha = 0.55f)).padding(10.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text("平民词：${pair.civilian}", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            }
                            Box(
                                modifier = Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(Color(0xFFB71C1C).copy(alpha = 0.55f)).padding(10.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text("卧底词：${pair.undercover}", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                            }
                        }
                    }
                }

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(Color.White.copy(alpha = 0.06f))
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Text("🎭 玩家身份总览", color = Color(0xFFFAD048), fontSize = 13.sp, fontWeight = FontWeight.Bold)
                    for (p in playerStates) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text(
                                "${p.name} ${if (p.alive) "(存活)" else "(已淘汰)"}",
                                color = if (p.alive) Color.White else Color.Gray,
                                fontSize = 13.sp
                            )
                            Text(
                                text = when (p.role) {
                                    UndercoverRole.CIVILIAN -> "平民 · ${p.word}"
                                    UndercoverRole.UNDERCOVER -> "🕵️ 卧底 · ${p.word}"
                                    UndercoverRole.BLANK -> "⬜ 白板"
                                },
                                color = when (p.role) {
                                    UndercoverRole.CIVILIAN -> Color(0xFF81C784)
                                    UndercoverRole.UNDERCOVER -> Color(0xFFFF8A80)
                                    UndercoverRole.BLANK -> Color(0xFFFFD54F)
                                },
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }

                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(
                        onClick = { startNewDeal() },
                        modifier = Modifier.weight(1f).height(48.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFFAD048))
                    ) {
                        Text("🔄 再来一局", color = Color.Black, fontWeight = FontWeight.ExtraBold)
                    }
                    Button(
                        onClick = { stopVoice(); phase = UndercoverPhase.SETUP },
                        modifier = Modifier.weight(1f).height(48.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF4A2B7A))
                    ) {
                        Text("⚙️ 返回设置", color = Color.White, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }
}

