package com.tomy.httnavicompanion

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import android.provider.Settings
import android.util.Log
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.google.android.gms.location.*
import com.tomy.httnavicompanion.ui.cockpit.CockpitScreen
import com.tomy.httnavicompanion.ui.overlay.FloatingMascotService
import com.tomy.httnavicompanion.ui.theme.HTTNaviCompanionTheme

class MainActivity : ComponentActivity() {

    private var fusedLocationClient: FusedLocationProviderClient? = null
    private var locationCallback: LocationCallback? = null
    private var systemLocationManager: LocationManager? = null
    private var systemLocationListener: LocationListener? = null
    @Volatile private var hasReceivedRealLocation = false
    @Volatile private var locationUpdatesStarted = false
    private val mainHandler = Handler(Looper.getMainLooper())
    private val ipFallbackRunnable = Runnable { triggerDomesticIpFallbackIfNeeded() }
    private var isInPipModeState by mutableStateOf(false)

    private val requestLocationPermission = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { perms ->
        val granted = perms[android.Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            perms[android.Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) {
            startRealLocationUpdates()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Synchronously load persisted server URL and QQ binding BEFORE any Compose UI renders
        com.tomy.httnavicompanion.data.ServerConfig.init(applicationContext)
        com.tomy.httnavicompanion.audio.QQCoinBinder.init(applicationContext)

        try {
            fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)
        } catch (t: Throwable) {
            Log.w("MainActivity", "FusedLocationProvider unavailable, using system LocationManager", t)
        }

        setContent {
            HTTNaviCompanionTheme {
                CockpitScreen(
                    onStartFloatingPet = { startOverlayService() },
                    isInPipMode = isInPipModeState
                )
            }
        }

        HTTNaviApp.instance.audioPlayerManager.onRequestRelocate = {
            runOnUiThread {
                if (hasLocationPermission()) {
                    requestSingleFreshLocation()
                    if (!hasReceivedRealLocation) {
                        triggerDomesticIpFallbackIfNeeded()
                    }
                } else {
                    triggerDomesticIpFallbackIfNeeded()
                }
            }
        }
        if (hasLocationPermission()) {
            startRealLocationUpdates()
        } else {
            triggerDomesticIpFallbackIfNeeded()
        }

        window.decorView.post {
            try {
                val perms = mutableListOf(
                    android.Manifest.permission.ACCESS_FINE_LOCATION,
                    android.Manifest.permission.ACCESS_COARSE_LOCATION
                )
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    perms.add(android.Manifest.permission.BLUETOOTH_SCAN)
                    perms.add(android.Manifest.permission.BLUETOOTH_CONNECT)
                    perms.add(android.Manifest.permission.BLUETOOTH_ADVERTISE)
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    perms.add(android.Manifest.permission.POST_NOTIFICATIONS)
                }
                requestLocationPermission.launch(perms.toTypedArray())
            } catch (t: Throwable) {
                Log.w("MainActivity", "Permission launch warning", t)
            }
        }
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    @SuppressLint("MissingPermission")
    private fun startRealLocationUpdates() {
        if (!hasLocationPermission() || locationUpdatesStarted) return
        locationUpdatesStarted = true

        // 1. Try Google Play Services FusedLocationProviderClient
        try {
            val client = fusedLocationClient
            if (client != null) {
                client.lastLocation.addOnSuccessListener { loc ->
                    if (loc != null && kotlin.math.abs(System.currentTimeMillis() - loc.time) < 45000L) {
                        HTTNaviApp.instance.audioPlayerManager.updateRealLocation(
                            loc.latitude, loc.longitude, loc.speed, loc.bearing, if (loc.hasAccuracy()) loc.accuracy else 25f
                        )
                    }
                }

                val req = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000L)
                    .setMinUpdateIntervalMillis(800L)
                    .build()

                val cb = object : LocationCallback() {
                    override fun onLocationResult(result: LocationResult) {
                        result.lastLocation?.let { loc ->
                            hasReceivedRealLocation = true
                            val spd = if (loc.hasSpeed()) loc.speed else -1f
                            HTTNaviApp.instance.audioPlayerManager.updateRealLocation(
                                loc.latitude, loc.longitude, spd, loc.bearing, if (loc.hasAccuracy()) loc.accuracy else 25f
                            )
                        }
                    }
                }
                locationCallback = cb
                client.requestLocationUpdates(req, cb, Looper.getMainLooper())
            }
        } catch (t: Throwable) {
            Log.w("MainActivity", "GMS location failed, falling back to system LocationManager", t)
        }

        // 2. Also register native Android LocationManager (works on HarmonyOS, MuMu & non-GMS Chinese ROMs)
        try {
            val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return
            systemLocationManager = lm
            val listener = object : LocationListener {
                override fun onLocationChanged(loc: Location) {
                    hasReceivedRealLocation = true
                    val spd = if (loc.hasSpeed()) loc.speed else -1f
                    HTTNaviApp.instance.audioPlayerManager.updateRealLocation(
                        loc.latitude, loc.longitude, spd, loc.bearing, if (loc.hasAccuracy()) loc.accuracy else 25f
                    )
                }
                @Deprecated("Deprecated in Java")
                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
                override fun onProviderEnabled(provider: String) {}
                override fun onProviderDisabled(provider: String) {}
            }
            systemLocationListener = listener
            var bestCached: Location? = null
            val providers = LinkedHashSet<String>()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                providers.add(LocationManager.FUSED_PROVIDER)
            }
            providers.add("fused")
            providers.add(LocationManager.GPS_PROVIDER)
            providers.add(LocationManager.NETWORK_PROVIDER)
            providers.add(LocationManager.PASSIVE_PROVIDER)
            try { providers.addAll(lm.allProviders) } catch (_: Throwable) {}

            for (prov in providers) {
                try {
                    lm.getLastKnownLocation(prov)?.let { loc ->
                        if (kotlin.math.abs(System.currentTimeMillis() - loc.time) < 7 * 86400_000L) {
                            val prevBest = bestCached
                            if (prevBest == null || loc.time > prevBest.time) {
                                bestCached = loc
                            }
                        }
                    }
                    try {
                        lm.requestLocationUpdates(prov, 1000L, 1.0f, listener, Looper.getMainLooper())
                    } catch (_: Throwable) {}
                } catch (_: Throwable) {}
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                for (prov in listOf(LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER)) {
                    try {
                        lm.getCurrentLocation(prov, null, mainExecutor) { loc ->
                            if (loc != null) {
                                hasReceivedRealLocation = true
                                val spd = if (loc.hasSpeed()) loc.speed else -1f
                                HTTNaviApp.instance.audioPlayerManager.updateRealLocation(
                                    loc.latitude, loc.longitude, spd, loc.bearing, if (loc.hasAccuracy()) loc.accuracy else 25f
                                )
                            }
                        }
                    } catch (_: Throwable) {}
                }
            }
            bestCached?.let { loc ->
                val spd = if (loc.hasSpeed()) loc.speed else -1f
                HTTNaviApp.instance.audioPlayerManager.updateRealLocation(
                    loc.latitude, loc.longitude, spd, loc.bearing, if (loc.hasAccuracy()) loc.accuracy else 35f
                )
            }
        } catch (t: Throwable) {
            Log.w("MainActivity", "System LocationManager error", t)
        }

        // 3. Indoor / HarmonyOS fast domestic IP geolocation fallback (1.2s if no live GPS/Network fix yet)
        mainHandler.removeCallbacks(ipFallbackRunnable)
        mainHandler.postDelayed(ipFallbackRunnable, 1200L)
    }

    @SuppressLint("MissingPermission")
    private fun requestSingleFreshLocation() {
        if (!hasLocationPermission()) return
        if (!locationUpdatesStarted) {
            startRealLocationUpdates()
            return
        }
        try {
            fusedLocationClient?.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)?.addOnSuccessListener { loc ->
                if (loc != null) {
                    hasReceivedRealLocation = true
                    val spd = if (loc.hasSpeed()) loc.speed else -1f
                    HTTNaviApp.instance.audioPlayerManager.updateRealLocation(
                        loc.latitude, loc.longitude, spd, loc.bearing, if (loc.hasAccuracy()) loc.accuracy else 25f
                    )
                }
            }
        } catch (_: Throwable) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                val lm = systemLocationManager ?: (getSystemService(Context.LOCATION_SERVICE) as? LocationManager)
                lm?.getCurrentLocation(LocationManager.GPS_PROVIDER, null, mainExecutor) { loc ->
                    if (loc != null) {
                        hasReceivedRealLocation = true
                        val spd = if (loc.hasSpeed()) loc.speed else -1f
                        HTTNaviApp.instance.audioPlayerManager.updateRealLocation(
                            loc.latitude, loc.longitude, spd, loc.bearing, if (loc.hasAccuracy()) loc.accuracy else 25f
                        )
                    }
                }
            } catch (_: Throwable) {}
        }
    }

    private fun stopRealLocationUpdates() {
        locationUpdatesStarted = false
        locationCallback?.let {
            try { fusedLocationClient?.removeLocationUpdates(it) } catch (_: Throwable) {}
        }
        locationCallback = null
        systemLocationListener?.let {
            try { systemLocationManager?.removeUpdates(it) } catch (_: Throwable) {}
        }
        systemLocationListener = null
    }

    private fun triggerDomesticIpFallbackIfNeeded() {
        if (hasReceivedRealLocation) return
        Thread {
            if (hasReceivedRealLocation) return@Thread
            // Source 1: Baidu Cloud IP Geo (returns exact lat/lng for domestic counties e.g. 尤溪县)
            var conn1: HttpURLConnection? = null
            try {
                conn1 = (URL("https://qifu-api.baidubce.com/ip/local/geo/v1/district").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 3500; readTimeout = 3500
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36")
                }
                val root = JSONObject(conn1.inputStream.bufferedReader().use { it.readText() })
                val data = root.optJSONObject("data")
                val la = data?.optString("lat")?.toDoubleOrNull() ?: Double.NaN
                val lo = data?.optString("lng")?.toDoubleOrNull() ?: Double.NaN
                if (!la.isNaN() && !lo.isNaN() && kotlin.math.abs(la) > 1.0 && !hasReceivedRealLocation) {
                    Handler(Looper.getMainLooper()).post {
                        HTTNaviApp.instance.audioPlayerManager.updateRealLocation(la, lo, -1f, 0f, 1500f)
                    }
                    return@Thread
                }
            } catch (_: Throwable) {
            } finally {
                conn1?.disconnect()
            }

            // Source 2: PConline IP -> City name -> Amap POI geocode
            var conn2: HttpURLConnection? = null
            var geoConn2: HttpURLConnection? = null
            try {
                conn2 = (URL("https://whois.pconline.com.cn/ipJson.jsp?json=true").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 3500; readTimeout = 3500
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36")
                }
                val raw = conn2.inputStream.use { it.readBytes() }.toString(java.nio.charset.Charset.forName("GBK"))
                val obj = JSONObject(raw)
                val city = obj.optString("city", "").ifBlank { obj.optString("pro", "") }.trim()
                if (city.isNotBlank() && !hasReceivedRealLocation && com.tomy.httnavicompanion.data.ServerConfig.isConfigured) {
                    val enc = java.net.URLEncoder.encode(city, "UTF-8")
                    geoConn2 = (URL(com.tomy.httnavicompanion.data.ServerConfig.httpUrl("/api/poi/search?keywords=$enc")).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 3500; readTimeout = 3500
                    }
                    val gObj = JSONObject(geoConn2.inputStream.bufferedReader().use { it.readText() })
                    val pois = gObj.optJSONArray("pois")
                    val locStr = pois?.optJSONObject(0)?.optString("location", "") ?: ""
                    val parts = locStr.split(",")
                    if (parts.size == 2) {
                        val lo = parts[0].toDoubleOrNull() ?: Double.NaN
                        val la = parts[1].toDoubleOrNull() ?: Double.NaN
                        if (!la.isNaN() && !lo.isNaN() && !hasReceivedRealLocation) {
                            val wgs = com.tomy.httnavicompanion.data.CoordinateConverter.gcj02ToWGS84(com.tomy.httnavicompanion.data.LatLng(la, lo))
                            Handler(Looper.getMainLooper()).post {
                                HTTNaviApp.instance.audioPlayerManager.updateRealLocation(wgs.latitude, wgs.longitude, -1f, 0f, 2000f)
                            }
                            return@Thread
                        }
                    }
                }
            } catch (_: Throwable) {
            } finally {
                geoConn2?.disconnect()
                conn2?.disconnect()
            }

            // Source 3: ip.useragentinfo.com
            var conn3: HttpURLConnection? = null
            var geoConn3: HttpURLConnection? = null
            try {
                conn3 = (URL("https://ip.useragentinfo.com/json").openConnection() as HttpURLConnection).apply {
                    connectTimeout = 3500; readTimeout = 3500
                    setRequestProperty("User-Agent", "Mozilla/5.0")
                }
                val obj = JSONObject(conn3.inputStream.bufferedReader().use { it.readText() })
                val city = obj.optString("city", "").ifBlank { obj.optString("province", "") }.trim()
                if (city.isNotBlank() && !hasReceivedRealLocation && com.tomy.httnavicompanion.data.ServerConfig.isConfigured) {
                    val enc = java.net.URLEncoder.encode(city, "UTF-8")
                    geoConn3 = (URL(com.tomy.httnavicompanion.data.ServerConfig.httpUrl("/api/poi/search?keywords=$enc")).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 3500; readTimeout = 3500
                    }
                    val gObj = JSONObject(geoConn3.inputStream.bufferedReader().use { it.readText() })
                    val locStr = gObj.optJSONArray("pois")?.optJSONObject(0)?.optString("location", "") ?: ""
                    val parts = locStr.split(",")
                    if (parts.size == 2) {
                        val lo = parts[0].toDoubleOrNull() ?: Double.NaN
                        val la = parts[1].toDoubleOrNull() ?: Double.NaN
                        if (!la.isNaN() && !lo.isNaN() && !hasReceivedRealLocation) {
                            val wgs = com.tomy.httnavicompanion.data.CoordinateConverter.gcj02ToWGS84(com.tomy.httnavicompanion.data.LatLng(la, lo))
                            Handler(Looper.getMainLooper()).post {
                                HTTNaviApp.instance.audioPlayerManager.updateRealLocation(wgs.latitude, wgs.longitude, -1f, 0f, 2000f)
                            }
                        }
                    }
                }
            } catch (_: Throwable) {
            } finally {
                geoConn3?.disconnect()
                conn3?.disconnect()
            }
        }.start()
    }

    private var lastVolUpTapMs: Long = 0L
    private var volDownPttActive: Boolean = false

    override fun onKeyDown(keyCode: Int, event: android.view.KeyEvent?): Boolean {
        if (com.tomy.httnavicompanion.data.KOnPrefsStore.volumeBlindControlEnabled) {
            if (keyCode == android.view.KeyEvent.KEYCODE_VOLUME_DOWN && com.tomy.httnavicompanion.ui.cockpit.KOnConvoyManager.isConnected) {
                if (!volDownPttActive) {
                    volDownPttActive = true
                    com.tomy.httnavicompanion.ui.cockpit.KOnConvoyManager.startPtt(this, HTTNaviApp.instance.audioPlayerManager)
                }
                return true
            }
            if (keyCode == android.view.KeyEvent.KEYCODE_VOLUME_UP) {
                val now = System.currentTimeMillis()
                if (now - lastVolUpTapMs < 480L) {
                    lastVolUpTapMs = 0L
                    HTTNaviApp.instance.musicManager.nextTrack()
                    Toast.makeText(this, "⏭️ 盲操切歌", Toast.LENGTH_SHORT).show()
                    return true
                } else {
                    lastVolUpTapMs = now
                }
            }
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onKeyUp(keyCode: Int, event: android.view.KeyEvent?): Boolean {
        if (keyCode == android.view.KeyEvent.KEYCODE_VOLUME_DOWN && volDownPttActive) {
            volDownPttActive = false
            com.tomy.httnavicompanion.ui.cockpit.KOnConvoyManager.stopAndSendPtt(HTTNaviApp.instance.audioPlayerManager)
            return true
        }
        return super.onKeyUp(keyCode, event)
    }

    @Suppress("DEPRECATION")
    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode)
        isInPipModeState = isInPictureInPictureMode
    }

    override fun onStart() {
        super.onStart()
        if (hasLocationPermission()) {
            startRealLocationUpdates()
        }
        try { HTTNaviApp.instance.audioPlayerManager.onAppForegroundChanged(true) } catch (_: Throwable) {}
    }

    override fun onResume() {
        super.onResume()
        // Silently verify/reconnect any active game room WebSocket without flashing disconnect errors
        try { HTTNaviApp.instance.audioPlayerManager.onAppForegroundResume() } catch (_: Throwable) {}
    }

    override fun onStop() {
        super.onStop()
        // NOTE: Do NOT close game WebSockets or trigger forfeit on backgrounding!
        try {
            val mgr = HTTNaviApp.instance.audioPlayerManager
            mgr.onAppForegroundChanged(false)
            val needBackgroundGps = mgr.hasActiveNavigation.value ||
                mgr.isCruiseModeActive.value ||
                com.tomy.httnavicompanion.ui.cockpit.KOnTransitNapManager.isArmed ||
                com.tomy.httnavicompanion.ui.cockpit.KOnConvoyManager.isConnected
            if (!needBackgroundGps) {
                stopRealLocationUpdates()
            }
        } catch (_: Throwable) {}
    }

    override fun onDestroy() {
        super.onDestroy()
        mainHandler.removeCallbacks(ipFallbackRunnable)
        try { HTTNaviApp.instance.audioPlayerManager.onRequestRelocate = null } catch (_: Throwable) {}
        stopRealLocationUpdates()
    }

    private fun startOverlayService() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "请先授予悬浮窗权限以显示桌面桌宠", Toast.LENGTH_LONG).show()
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
        } else {
            val intent = Intent(this, FloatingMascotService::class.java)
            startService(intent)
            Toast.makeText(this, "桌面悬浮桌宠已启动！可在系统桌面或任意App上互动", Toast.LENGTH_SHORT).show()
        }
    }
}
