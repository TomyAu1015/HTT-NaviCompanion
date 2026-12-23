package com.tomy.httnavicompanion.audio

import android.content.Context
import com.tomy.httnavicompanion.data.ServerConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

object QQCoinBinder {
    private const val PREFS = "htt_qq_coins"
    @Volatile private var initialized = false
    private val _qqUid = MutableStateFlow("")
    val qqUid: StateFlow<String> = _qqUid
    private val _qqToken = MutableStateFlow("")
    val qqToken: StateFlow<String> = _qqToken
    private val _coins = MutableStateFlow(0)
    val coins: StateFlow<Int> = _coins
    private val _coinAnte = MutableStateFlow(10)
    val coinAnte: StateFlow<Int> = _coinAnte
    private val _status = MutableStateFlow("")
    val status: StateFlow<String> = _status
    private val _isBusy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = _isBusy

    val token: String get() = _qqToken.value
    val isBound: Boolean get() = _qqToken.value.isNotEmpty() && _qqUid.value.isNotEmpty()

    fun init(context: Context) {
        if (initialized) return
        initialized = true
        val sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        _qqUid.value = sp.getString("qq", "")?.trim() ?: ""
        _qqToken.value = sp.getString("token", "")?.trim() ?: ""
        _coins.value = sp.getInt("coins", 0)
        val savedAnte = sp.getInt("ante", 10)
        _coinAnte.value = if (savedAnte >= 5) savedAnte else 10
    }

    private fun save(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString("qq", _qqUid.value)
            .putString("token", _qqToken.value)
            .putInt("coins", _coins.value)
            .putInt("ante", _coinAnte.value)
            .apply()
    }

    fun setAnte(context: Context, amt: Int) {
        _coinAnte.value = amt.coerceAtLeast(5)
        save(context)
    }

    fun applyLocalCoinDelta(context: Context, delta: Int) {
        if (!isBound || delta == 0) return
        _coins.value = (_coins.value + delta).coerceAtLeast(0)
        save(context)
    }

    fun unbind(context: Context) {
        _qqUid.value = ""
        _qqToken.value = ""
        _coins.value = 0
        _status.value = "已解除 QQ 群金币绑定"
        save(context)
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
            val tok = obj.optString("token", "")
            if (obj.optBoolean("ok", false) && tok.isNotEmpty()) {
                _qqUid.value = cleanQq
                _qqToken.value = tok
                _coins.value = obj.optInt("coins", 0)
                _status.value = "🎉 绑定成功！当前 QQ 群金币：${_coins.value}"
                save(context)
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
        if (_qqToken.value.isEmpty() || !ServerConfig.isConfigured) return@withContext
        if (manual) {
            _isBusy.value = true
            _status.value = "🔄 正在同步最新 QQ 群金币..."
        }
        var conn: HttpURLConnection? = null
        try {
            val enc = URLEncoder.encode(_qqToken.value, "UTF-8")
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
                _coins.value = obj.optInt("coins", _coins.value)
                save(context)
                if (manual) _status.value = "✅ 已同步最新 QQ 群金币：${_coins.value} 🪙"
            } else if (manual) {
                _status.value = "⚠️ 刷新失败：" + obj.optString("error", "请检查网络或重新绑定")
            }
        } catch (e: Exception) {
            if (manual) _status.value = "⚠️ 刷新失败：${e.message ?: "请检查网络或重新绑定"}"
        } finally {
            conn?.disconnect()
            if (manual) _isBusy.value = false
        }
    }
}
