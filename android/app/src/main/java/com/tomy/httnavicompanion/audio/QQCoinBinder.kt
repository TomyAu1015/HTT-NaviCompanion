package com.tomy.httnavicompanion.audio

import android.content.Context
import android.util.Log
import com.tomy.httnavicompanion.data.ServerConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

object QQCoinBinder {
    private const val TAG = "QQCoinBinder"
    private const val PREFS = "htt_qq_coins"
    private const val BACKUP_FILE_NAME = "htt_qq_binding_v1.json"
    private val ioLock = Any()

    @Volatile private var initialized = false
    @Volatile private var appContextRef: Context? = null

    private val _qqUid = MutableStateFlow("")
    val qqUid: StateFlow<String> = _qqUid
    private val _qqToken = MutableStateFlow("")
    val qqToken: StateFlow<String> = _qqToken
    private val _isBoundFlow = MutableStateFlow(false)
    val isBoundFlow: StateFlow<Boolean> = _isBoundFlow
    private val _coins = MutableStateFlow(0)
    val coins: StateFlow<Int> = _coins
    val VALID_ANTES = listOf(1, 3, 5)
    val VALID_MULTIPLIER_CAPS = listOf(8, 16, 32, 64, 0)

    fun normalizeAnte(raw: Int): Int = when (raw) {
        1, 3, 5 -> raw
        else -> when {
            raw <= 1 -> 1
            raw <= 3 -> 3
            else -> 5
        }
    }

    fun normalizeMultiplierCap(raw: Int): Int = when (raw) {
        0, 8, 16, 32, 64 -> raw
        else -> if (raw < 0) 0 else when {
            raw <= 8 -> 8
            raw <= 16 -> 16
            raw <= 32 -> 32
            else -> 64
        }
    }

    fun formatMultiplierCap(cap: Int): String = if (cap <= 0) "不封顶" else "${cap}倍"

    private val _coinAnte = MutableStateFlow(1)
    val coinAnte: StateFlow<Int> = _coinAnte
    private val _status = MutableStateFlow("")
    val status: StateFlow<String> = _status
    private val _isBusy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = _isBusy

    val token: String get() = _qqToken.value
    val isBound: Boolean get() = _qqToken.value.isNotEmpty() && _qqUid.value.isNotEmpty()

    private fun backupFile(context: Context): File =
        File(context.applicationContext.filesDir, BACKUP_FILE_NAME)

    private fun updateBoundFlag() {
        _isBoundFlow.value = _qqToken.value.isNotEmpty() && _qqUid.value.isNotEmpty()
    }

    fun init(context: Context) {
        val appCtx = context.applicationContext
        appContextRef = appCtx
        synchronized(ioLock) {
            if (initialized && _qqUid.value.isNotEmpty() && _qqToken.value.isNotEmpty()) return
            val sp = appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            var loadedUid = sp.getString("qq", "")?.trim().orEmpty()
            var loadedToken = sp.getString("token", "")?.trim().orEmpty()
            var loadedCoins = sp.getInt("coins", 0)
            var loadedAnte = sp.getInt("ante", 1)
            var healedFromBackup = false

            // Fallback to redundant JSON backup file in filesDir if SharedPreferences was lost/delayed
            if (loadedUid.isEmpty() || loadedToken.isEmpty()) {
                val bf = backupFile(appCtx)
                if (bf.exists() && bf.length() > 0) {
                    runCatching {
                        val obj = JSONObject(bf.readText(Charsets.UTF_8))
                        val bUid = obj.optString("qq", "").trim()
                        val bTok = obj.optString("token", "").trim()
                        if (bUid.isNotEmpty() && bTok.isNotEmpty()) {
                            loadedUid = bUid
                            loadedToken = bTok
                            loadedCoins = obj.optInt("coins", loadedCoins)
                            loadedAnte = obj.optInt("ante", loadedAnte)
                            healedFromBackup = true
                        }
                    }.onFailure { Log.w(TAG, "Backup read warning: ${it.message}") }
                }
            }

            _qqUid.value = loadedUid
            _qqToken.value = loadedToken
            _coins.value = loadedCoins.coerceAtLeast(0)
            _coinAnte.value = if (loadedAnte in VALID_ANTES) loadedAnte else 1
            updateBoundFlag()
            initialized = true

            // Keep SharedPreferences and backup file in sync if either side was missing
            if (healedFromBackup || (loadedUid.isNotEmpty() && loadedToken.isNotEmpty() && !backupFile(appCtx).exists())) {
                persistLocked(appCtx)
            }
        }
    }

    private fun persistLocked(appCtx: Context) {
        val uid = _qqUid.value.trim()
        val tok = _qqToken.value.trim()
        val coinVal = _coins.value.coerceAtLeast(0)
        val anteVal = normalizeAnte(_coinAnte.value)
        val boundFlag = uid.isNotEmpty() && tok.isNotEmpty()

        // 1. Synchronous SharedPreferences.edit().commit() so killing the app immediately never loses state
        runCatching {
            appCtx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString("qq", uid)
                .putString("token", tok)
                .putBoolean("bound", boundFlag)
                .putInt("coins", coinVal)
                .putInt("ante", anteVal)
                .commit()
        }.onFailure { Log.w(TAG, "SharedPreferences commit error: ${it.message}") }

        // 2. Redundant atomic backup file in filesDir with fsync
        val bf = backupFile(appCtx)
        if (boundFlag) {
            runCatching {
                val tmp = File(appCtx.filesDir, "$BACKUP_FILE_NAME.tmp")
                val payload = JSONObject().apply {
                    put("qq", uid)
                    put("token", tok)
                    put("bound", true)
                    put("coins", coinVal)
                    put("ante", anteVal)
                    put("savedAt", System.currentTimeMillis())
                }.toString().toByteArray(Charsets.UTF_8)
                FileOutputStream(tmp).use { fos ->
                    fos.write(payload)
                    fos.flush()
                    runCatching { fos.fd.sync() }
                }
                if (!tmp.renameTo(bf)) {
                    bf.writeBytes(payload)
                    tmp.delete()
                }
            }.onFailure { Log.w(TAG, "Backup write error: ${it.message}") }
        } else {
            runCatching { if (bf.exists()) bf.delete() }
        }
    }

    private fun save(context: Context) {
        val appCtx = context.applicationContext
        appContextRef = appCtx
        synchronized(ioLock) {
            updateBoundFlag()
            persistLocked(appCtx)
        }
    }

    fun setAnte(context: Context, amt: Int) {
        init(context)
        _coinAnte.value = normalizeAnte(amt)
        save(context)
    }

    fun applyLocalCoinDelta(context: Context, delta: Int) {
        init(context)
        if (!isBound || delta == 0) return
        _coins.value = (_coins.value + delta).coerceAtLeast(0)
        save(context)
    }

    /** Only invoked when the user explicitly clicks Unbind (解除绑定). Never called on network/refresh errors. */
    fun unbind(context: Context) {
        val appCtx = context.applicationContext
        synchronized(ioLock) {
            _qqUid.value = ""
            _qqToken.value = ""
            _coins.value = 0
            _isBoundFlow.value = false
            _status.value = "已解除 QQ 群金币绑定"
            initialized = true
            persistLocked(appCtx)
        }
    }

    suspend fun requestCode(qq: String): Boolean = withContext(Dispatchers.IO) {
        val clean = qq.trim()
        if (!ServerConfig.isConfigured) {
            _status.value = "⚠️ 开源默认构建未配置远程绑定服务器，可直接使用离线与局域网功能♪"
            return@withContext false
        }
        if (clean.length < 5 || !clean.all { it.isDigit() }) {
            _status.value = "请输入正确的 QQ 号"
            return@withContext false
        }
        _isBusy.value = true
        _status.value = "正在通过群机器人私聊发送验证码..."
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(ServerConfig.httpUrl("/club/bind_code")).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000; readTimeout = 8000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            conn.outputStream.use { it.write(JSONObject().put("qq", clean).toString().toByteArray(Charsets.UTF_8)) }
            val text = (if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.readText().orEmpty()
            val obj = JSONObject(text.ifEmpty { "{}" })
            val ok = obj.optBoolean("ok", false)
            _status.value = if (ok) "✅ 验证码已通过群机器人私聊发送，请查收并填写" else "⚠️ " + obj.optString("error", "发送失败，请先在群内发言或开启临时会话")
            ok
        } catch (e: Exception) {
            _status.value = "⚠️ 网络请求失败：${e.message ?: "请稍后重试"}"
            false
        } finally {
            conn?.disconnect()
            _isBusy.value = false
        }
    }

    suspend fun verifyCode(context: Context, qq: String, code: String): Boolean = withContext(Dispatchers.IO) {
        val cleanQq = qq.trim()
        val cleanCode = code.trim()
        if (!ServerConfig.isConfigured) {
            _status.value = "⚠️ 请先配置服务器域名再进行云端绑定♪"
            return@withContext false
        }
        if (cleanQq.length < 5 || cleanCode.isEmpty()) {
            _status.value = "请填写 QQ 号与 6 位私聊验证码"
            return@withContext false
        }
        _isBusy.value = true
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(ServerConfig.httpUrl("/club/bind_verify")).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000; readTimeout = 8000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
            conn.outputStream.use { it.write(JSONObject().put("qq", cleanQq).put("code", cleanCode).toString().toByteArray(Charsets.UTF_8)) }
            val text = (if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.readText().orEmpty()
            val obj = JSONObject(text.ifEmpty { "{}" })
            val tok = obj.optString("token", "").trim()
            if (obj.optBoolean("ok", false) && tok.isNotEmpty()) {
                synchronized(ioLock) {
                    _qqUid.value = cleanQq
                    _qqToken.value = tok
                    _coins.value = obj.optInt("coins", 0).coerceAtLeast(0)
                    _status.value = "🎉 绑定成功！当前 QQ 群金币：${_coins.value}"
                    initialized = true
                    updateBoundFlag()
                    persistLocked(context.applicationContext)
                }
                true
            } else {
                _status.value = "⚠️ " + obj.optString("error", "验证码错误或已过期")
                false
            }
        } catch (e: Exception) {
            _status.value = "⚠️ 验证失败：${e.message ?: "请稍后重试"}"
            false
        } finally {
            conn?.disconnect()
            _isBusy.value = false
        }
    }

    suspend fun refreshCoins(context: Context, manual: Boolean = false) = withContext(Dispatchers.IO) {
        init(context)
        val curToken = _qqToken.value.trim()
        if (curToken.isEmpty() || !ServerConfig.isConfigured) return@withContext
        if (manual) {
            _isBusy.value = true
            _status.value = "🔄 正在同步最新 QQ 群金币..."
        }
        var conn: HttpURLConnection? = null
        try {
            val enc = URLEncoder.encode(curToken, "UTF-8")
            val ts = System.currentTimeMillis()
            conn = (URL(ServerConfig.httpUrl("/club/coins?token=$enc&_t=$ts")).openConnection() as HttpURLConnection).apply {
                useCaches = false
                setRequestProperty("Cache-Control", "no-cache")
                connectTimeout = 6000; readTimeout = 6000
            }
            val stream = if (conn.responseCode in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.readText().orEmpty()
            val obj = JSONObject(text.ifEmpty { "{}" })
            if (obj.optBoolean("ok", false)) {
                _coins.value = obj.optInt("coins", _coins.value).coerceAtLeast(0)
                // Persist refreshed balance synchronously; never clear binding on any failure below
                save(context)
                if (manual) _status.value = "✅ 已同步最新 QQ 群金币：${_coins.value} 🪙"
            } else if (manual) {
                // Transient server error — keep saved QQ binding intact!
                _status.value = "⚠️ 暂未同步成功（已保留本地绑定）：" + obj.optString("error", "请稍后重试")
            }
        } catch (e: Exception) {
            // Network timeout / offline — NEVER clear saved QQ binding!
            if (manual) _status.value = "⚠️ 网络波动（已保留本地绑定）：${e.message ?: "请稍后重试"}"
        } finally {
            conn?.disconnect()
            if (manual) _isBusy.value = false
        }
    }
}
