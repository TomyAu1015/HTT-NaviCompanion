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

        try {
            fusedLocationClient = LocationServices.getFusedLocationProviderClient(this)
        } catch (t: Throwable) {
            Log.w("MainActivity", "FusedLocationProvider unavailable, using system LocationManager", t)
        }

        setContent {
            HTTNaviCompanionTheme {
                CockpitScreen(
                    onStartFloatingPet = { startOverlayService() }
                )
            }
        }

        if (hasLocationPermission()) {
            startRealLocationUpdates()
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
            val providers = mutableListOf(
                LocationManager.GPS_PROVIDER,
                LocationManager.NETWORK_PROVIDER,
                LocationManager.PASSIVE_PROVIDER
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                providers.add(0, LocationManager.FUSED_PROVIDER)
            } else {
                providers.add("fused")
            }
            for (prov in providers) {
                try {
                    lm.getLastKnownLocation(prov)?.let { loc ->
                        if (kotlin.math.abs(System.currentTimeMillis() - loc.time) < 86400_000L) {
                            if (bestCached == null || loc.time > bestCached!!.time) {
                                bestCached = loc
                            }
                        }
                    }
                    if (lm.allProviders.contains(prov) && lm.isProviderEnabled(prov)) {
                        lm.requestLocationUpdates(prov, 1000L, 0.5f, listener, Looper.getMainLooper())
                    }
                } catch (_: Throwable) {}
            }
            bestCached?.let { loc ->
                hasReceivedRealLocation = true
                val spd = if (loc.hasSpeed()) loc.speed else -1f
                HTTNaviApp.instance.audioPlayerManager.updateRealLocation(
                    loc.latitude, loc.longitude, spd, loc.bearing, if (loc.hasAccuracy()) loc.accuracy else 35f
                )
            }
        } catch (t: Throwable) {
            Log.w("MainActivity", "System LocationManager error", t)
        }

        // 3. Indoor / HarmonyOS IP geolocation fallback (domestic accurate IP first; NEVER locks out real GPS/Fused fix!)
        Handler(Looper.getMainLooper()).postDelayed({
            if (!hasReceivedRealLocation) {
                Thread {
                    val urls = listOf(
                        "https://azusa.online/api/ip_location",
                        "https://ip.useragentinfo.com/json",
                        "http://ip-api.com/json/?lang=zh-CN"
                    )
                    for (u in urls) {
                        if (hasReceivedRealLocation) break
                        try {
                            val conn = (URL(u).openConnection() as HttpURLConnection).apply {
                                connectTimeout = 4000; readTimeout = 4000
                                setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/2.15")
                            }
                            val raw = conn.inputStream.bufferedReader().readText()
                            val obj = JSONObject(raw)
                            val la = obj.optDouble("latitude", obj.optDouble("lat", Double.NaN))
                            val lo = obj.optDouble("longitude", obj.optDouble("lon", Double.NaN))
                            if (!la.isNaN() && !lo.isNaN() && !hasReceivedRealLocation) {
                                // Do NOT set hasReceivedRealLocation = true so real GPS/Network/Fused fix immediately overrides coarse IP!
                                Handler(Looper.getMainLooper()).post {
                                    HTTNaviApp.instance.audioPlayerManager.updateRealLocation(la, lo, -1f, 0f, 2000f)
                                }
                                break
                            }
                        } catch (_: Throwable) {}
                    }
                }.start()
            }
        }, 4000L)
    }

    override fun onStart() {
        super.onStart()
        if (hasLocationPermission()) {
            startRealLocationUpdates()
        }
        try { HTTNaviApp.instance.audioPlayerManager.onAppForegroundChanged(true) } catch (_: Throwable) {}
    }

    override fun onStop() {
        super.onStop()
        try { HTTNaviApp.instance.audioPlayerManager.onAppForegroundChanged(false) } catch (_: Throwable) {}
    }

    override fun onDestroy() {
        super.onDestroy()
        locationCallback?.let {
            try { fusedLocationClient?.removeLocationUpdates(it) } catch (_: Throwable) {}
        }
        systemLocationListener?.let {
            try { systemLocationManager?.removeUpdates(it) } catch (_: Throwable) {}
        }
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
