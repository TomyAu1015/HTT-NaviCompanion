package com.tomy.httnavicompanion.ui.overlay

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.ImageView
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.tomy.httnavicompanion.HTTNaviApp
import com.tomy.httnavicompanion.MainActivity
import com.tomy.httnavicompanion.R
import com.tomy.httnavicompanion.audio.NavigationTravelMode
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Renders crisp GaoDe-style white/cyan directional maneuver icons (straight, left, right,
 * slight-left/right, U-turn, roundabout, overpass, subway/bus, walk, arrival) onto a Bitmap
 * so both RemoteViews custom notifications and the floating background mini-card match GaoDe 1:1.
 */
object GaoDeTurnIconRenderer {
    fun renderTurnBitmap(instruction: String, mode: NavigationTravelMode, sizePx: Int = 112): Bitmap {
        val sz = sizePx.coerceAtLeast(64)
        val bmp = Bitmap.createBitmap(sz, sz, Bitmap.Config.ARGB_8888)
        val cv = Canvas(bmp)
        val w = sz.toFloat()
        val h = sz.toFloat()

        // Deep cyan-rimmed GaoDe icon badge background
        val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(16, 46, 82)
            style = Paint.Style.FILL
        }
        val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(56, 189, 248)
            style = Paint.Style.STROKE
            strokeWidth = sz * 0.045f
        }
        val pad = sz * 0.05f
        cv.drawRoundRect(RectF(pad, pad, w - pad, h - pad), sz * 0.24f, sz * 0.24f, bgPaint)
        cv.drawRoundRect(RectF(pad, pad, w - pad, h - pad), sz * 0.24f, sz * 0.24f, ringPaint)

        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            style = Paint.Style.STROKE
            strokeWidth = sz * 0.115f
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        val headPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(34, 211, 238)
            style = Paint.Style.FILL
        }

        val lower = instruction.lowercase(Locale.ROOT)
        val isTransitRide = mode == NavigationTravelMode.TRANSIT &&
            (instruction.contains("地铁") || instruction.contains("号线") || instruction.contains("公交") || instruction.contains("乘") || instruction.contains("站后下车") || instruction.contains("铁路"))

        when {
            isTransitRide -> {
                // Metro / Transit Train front silhouette in GaoDe cyan-white
                val trainPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.WHITE
                    style = Paint.Style.STROKE
                    strokeWidth = sz * 0.075f
                }
                val bodyRect = RectF(w * 0.27f, h * 0.20f, w * 0.73f, h * 0.72f)
                cv.drawRoundRect(bodyRect, sz * 0.12f, sz * 0.12f, trainPaint)
                val winPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(56, 189, 248) }
                cv.drawRoundRect(RectF(w * 0.34f, h * 0.28f, w * 0.66f, h * 0.48f), sz * 0.05f, sz * 0.05f, winPaint)
                cv.drawCircle(w * 0.38f, h * 0.60f, sz * 0.045f, headPaint)
                cv.drawCircle(w * 0.62f, h * 0.60f, sz * 0.045f, headPaint)
                cv.drawLine(w * 0.34f, h * 0.74f, w * 0.26f, h * 0.85f, trainPaint)
                cv.drawLine(w * 0.66f, h * 0.74f, w * 0.74f, h * 0.85f, trainPaint)
            }
            lower.contains("到达") || lower.contains("抵達") || lower.contains("终点") -> {
                // Destination pin/flag
                val pinPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(34, 211, 238) }
                cv.drawCircle(w * 0.5f, h * 0.42f, sz * 0.20f, pinPaint)
                val inner = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
                cv.drawCircle(w * 0.5f, h * 0.42f, sz * 0.09f, inner)
                val tip = Path().apply {
                    moveTo(w * 0.34f, h * 0.53f)
                    lineTo(w * 0.66f, h * 0.53f)
                    lineTo(w * 0.50f, h * 0.82f)
                    close()
                }
                cv.drawPath(tip, pinPaint)
            }
            lower.contains("掉头") || lower.contains("调头") || lower.contains("u-turn") -> {
                val p = Path().apply {
                    moveTo(w * 0.64f, h * 0.80f)
                    lineTo(w * 0.64f, h * 0.40f)
                    arcTo(RectF(w * 0.34f, h * 0.24f, w * 0.64f, h * 0.56f), 0f, -180f, false)
                    lineTo(w * 0.34f, h * 0.66f)
                }
                cv.drawPath(p, strokePaint)
                drawArrowHead(cv, w * 0.34f, h * 0.76f, w * 0.21f, h * 0.58f, w * 0.47f, h * 0.58f, headPaint)
            }
            lower.contains("环岛") || lower.contains("環島") || lower.contains("roundabout") -> {
                cv.drawCircle(w * 0.5f, h * 0.52f, sz * 0.18f, strokePaint)
                cv.drawLine(w * 0.5f, h * 0.84f, w * 0.5f, h * 0.70f, strokePaint)
                cv.drawLine(w * 0.5f, h * 0.34f, w * 0.5f, h * 0.22f, strokePaint)
                drawArrowHead(cv, w * 0.5f, h * 0.14f, w * 0.38f, h * 0.28f, w * 0.62f, h * 0.28f, headPaint)
            }
            lower.contains("左前方") || lower.contains("靠左") || lower.contains("稍向左") -> {
                val p = Path().apply {
                    moveTo(w * 0.58f, h * 0.82f)
                    lineTo(w * 0.58f, h * 0.52f)
                    lineTo(w * 0.34f, h * 0.28f)
                }
                cv.drawPath(p, strokePaint)
                drawArrowHead(cv, w * 0.26f, h * 0.20f, w * 0.46f, h * 0.23f, w * 0.29f, h * 0.40f, headPaint)
            }
            lower.contains("右前方") || lower.contains("靠右") || lower.contains("稍向右") || lower.contains("匝道") || lower.contains("出口") -> {
                val p = Path().apply {
                    moveTo(w * 0.42f, h * 0.82f)
                    lineTo(w * 0.42f, h * 0.52f)
                    lineTo(w * 0.66f, h * 0.28f)
                }
                cv.drawPath(p, strokePaint)
                drawArrowHead(cv, w * 0.74f, h * 0.20f, w * 0.54f, h * 0.23f, w * 0.71f, h * 0.40f, headPaint)
            }
            lower.contains("左转") || lower.contains("左轉") || (lower.contains("左") && !lower.contains("右")) -> {
                val p = Path().apply {
                    moveTo(w * 0.62f, h * 0.80f)
                    lineTo(w * 0.62f, h * 0.42f)
                    lineTo(w * 0.34f, h * 0.42f)
                }
                cv.drawPath(p, strokePaint)
                drawArrowHead(cv, w * 0.20f, h * 0.42f, w * 0.38f, h * 0.27f, w * 0.38f, h * 0.57f, headPaint)
            }
            lower.contains("右转") || lower.contains("右轉") || (lower.contains("右") && !lower.contains("左")) -> {
                val p = Path().apply {
                    moveTo(w * 0.38f, h * 0.80f)
                    lineTo(w * 0.38f, h * 0.42f)
                    lineTo(w * 0.66f, h * 0.42f)
                }
                cv.drawPath(p, strokePaint)
                drawArrowHead(cv, w * 0.80f, h * 0.42f, w * 0.62f, h * 0.27f, w * 0.62f, h * 0.57f, headPaint)
            }
            else -> {
                // Straight ahead arrow
                cv.drawLine(w * 0.50f, h * 0.82f, w * 0.50f, h * 0.32f, strokePaint)
                drawArrowHead(cv, w * 0.50f, h * 0.16f, w * 0.33f, h * 0.38f, w * 0.67f, h * 0.38f, headPaint)
            }
        }
        return bmp
    }

    private fun drawArrowHead(cv: Canvas, tipX: Float, tipY: Float, x1: Float, y1: Float, x2: Float, y2: Float, paint: Paint) {
        val tri = Path().apply {
            moveTo(tipX, tipY)
            lineTo(x1, y1)
            lineTo(x2, y2)
            close()
        }
        cv.drawPath(tri, paint)
    }

    fun formatSmartDistance(meters: Int): String = when {
        meters >= 1000 -> String.format(Locale.US, "%.1f公里", meters / 1000.0)
        meters > 0 -> "${meters}米"
        else -> "前方"
    }

    fun formatEtaHHmm(remainingMinutes: Int): String {
        val etaMs = System.currentTimeMillis() + maxOf(1, remainingMinutes) * 60_000L
        return SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(etaMs))
    }

    fun modeLabel(mode: NavigationTravelMode): String = when (mode) {
        NavigationTravelMode.DRIVING -> "驾车"
        NavigationTravelMode.EBIKE -> "骑行"
        NavigationTravelMode.WALKING -> "步行"
        NavigationTravelMode.TRANSIT -> "公交地铁"
    }
}

class NavNotificationActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        when (intent?.action) {
            ACTION_STOP_NAV -> {
                try {
                    HTTNaviApp.instance.audioPlayerManager.stopNavigation()
                } catch (_: Throwable) {}
                try {
                    context.stopService(Intent(context, FloatingNavCardService::class.java))
                } catch (_: Throwable) {}
            }
            ACTION_RETURN_NAV -> {
                try {
                    val launch = Intent(context, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    }
                    context.startActivity(launch)
                } catch (_: Throwable) {}
            }
        }
    }

    companion object {
        const val ACTION_STOP_NAV = "com.tomy.httnavicompanion.ACTION_STOP_BG_NAV"
        const val ACTION_RETURN_NAV = "com.tomy.httnavicompanion.ACTION_RETURN_BG_NAV"
    }
}

/**
 * GaoDe-style Floating Background Navigation Mini-Card Overlay Service.
 * Automatically shown when active navigation runs in background AND overlay permission is granted;
 * gracefully bypassed when permission is absent (high-priority GaoDe custom notification still runs!).
 * Destroyed immediately upon returning to foreground or ending navigation.
 */
class FloatingNavCardService : Service() {
    private var windowManager: WindowManager? = null
    private var cardView: View? = null
    private val handler = Handler(Looper.getMainLooper())
    private var refreshRunnable: Runnable? = null
    private var lastTurnKey: String = ""

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureForegroundStarted()
        val mgr = HTTNaviApp.instance.audioPlayerManager
        if (!mgr.hasActiveNavigation.value || mgr.isAppInForeground) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (cardView == null) {
            setupFloatingNavCard()
        }
        return START_NOT_STICKY
    }

    private fun ensureForegroundStarted() {
        runCatching {
            val channelId = "htt_bg_nav_channel"
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                val ch = NotificationChannel(channelId, "高德风后台实时导航弹窗", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "后台实时导航悬浮窗保活通道"
                    enableVibration(false)
                }
                nm?.createNotificationChannel(ch)
            }
            val piFlags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0)
            val launchIntent = Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pending = PendingIntent.getActivity(this, 20269, launchIntent, piFlags)
            val notif = NotificationCompat.Builder(this, channelId)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("放课后茶会导航中")
                .setContentText("正在后台为您实时播报转向与路况")
                .setOngoing(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
                .setContentIntent(pending)
                .build()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val hasLocPerm = ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                    ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                val fgsType = if (hasLocPerm) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION or ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                } else {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                }
                startForeground(20262, notif, fgsType)
            } else {
                startForeground(20262, notif)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        windowManager = getSystemService(Context.WINDOW_SERVICE) as? WindowManager
    }

    private fun setupFloatingNavCard() {
        val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            layoutType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            x = 0
            y = (resources.displayMetrics.density * 46f).toInt()
        }

        val root = LayoutInflater.from(this).inflate(R.layout.layout_floating_nav_card, null)
        cardView = root
        val ivTurn = root.findViewById<ImageView>(R.id.iv_float_nav_turn)
        val tvDist = root.findViewById<TextView>(R.id.tv_float_nav_distance)
        val tvInstr = root.findViewById<TextView>(R.id.tv_float_nav_instruction)
        val ivAvatar = root.findViewById<ImageView>(R.id.iv_float_nav_avatar)
        val tvMode = root.findViewById<TextView>(R.id.tv_float_nav_mode)
        val tvMeta = root.findViewById<TextView>(R.id.tv_float_nav_meta)
        val btnReturn = root.findViewById<TextView>(R.id.btn_float_nav_return)
        val btnStop = root.findViewById<TextView>(R.id.btn_float_nav_stop)

        val mgr = HTTNaviApp.instance.audioPlayerManager

        fun openMainNav() {
            runCatching {
                val launch = Intent(this, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                startActivity(launch)
            }
            stopSelf()
        }

        btnReturn?.setOnClickListener { openMainNav() }
        btnStop?.setOnClickListener {
            mgr.stopNavigation()
            stopSelf()
        }

        root.setOnTouchListener(object : View.OnTouchListener {
            private var startX = 0
            private var startY = 0
            private var touchX = 0f
            private var touchY = 0f
            private var moved = false
            override fun onTouch(v: View?, ev: MotionEvent): Boolean {
                when (ev.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        startX = params.x
                        startY = params.y
                        touchX = ev.rawX
                        touchY = ev.rawY
                        moved = false
                        return true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        val dx = (ev.rawX - touchX).toInt()
                        val dy = (ev.rawY - touchY).toInt()
                        if (kotlin.math.abs(dx) > 8 || kotlin.math.abs(dy) > 8) moved = true
                        params.x = startX + dx
                        params.y = startY + dy
                        runCatching { windowManager?.updateViewLayout(cardView, params) }
                        return true
                    }
                    MotionEvent.ACTION_UP -> {
                        if (!moved) openMainNav()
                        return true
                    }
                }
                return false
            }
        })

        val task = object : Runnable {
            override fun run() {
                if (!mgr.hasActiveNavigation.value || mgr.isAppInForeground) {
                    stopSelf()
                    return
                }
                val instr = mgr.currentStepInstruction.value.ifBlank { "沿当前路线前行" }
                val mode = mgr.travelMode.value
                val distM = mgr.distanceToNextStepMeters.value
                val remKm = mgr.remainingRouteDistanceKm.value
                val remMin = maxOf(1, mgr.remainingRouteMinutes.value)
                val speed = mgr.currentSpeedKmh.value
                val eta = GaoDeTurnIconRenderer.formatEtaHHmm(remMin)

                tvDist?.text = GaoDeTurnIconRenderer.formatSmartDistance(distM)
                tvInstr?.text = instr
                tvMode?.text = GaoDeTurnIconRenderer.modeLabel(mode)
                val speedSuffix = if (mode == NavigationTravelMode.DRIVING || mode == NavigationTravelMode.EBIKE) " · ${speed}km/h" else ""
                tvMeta?.text = String.format(Locale.US, "剩%.1f公里 · %d分 · 预计%s%s", remKm, remMin, eta, speedSuffix)

                val turnKey = "${mode.name}|$instr"
                if (turnKey != lastTurnKey) {
                    lastTurnKey = turnKey
                    ivTurn?.setImageBitmap(GaoDeTurnIconRenderer.renderTurnBitmap(instr, mode, 112))
                }
                mgr.currentSpriteFrame.value?.let { bmp ->
                    ivAvatar?.setImageBitmap(bmp)
                }
                handler.postDelayed(this, 600L)
            }
        }
        refreshRunnable = task
        handler.post(task)

        try {
            windowManager?.addView(cardView, params)
        } catch (_: Throwable) {
            cardView = null
            stopSelf()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        refreshRunnable?.let { handler.removeCallbacks(it) }
        refreshRunnable = null
        cardView?.let { v ->
            runCatching { windowManager?.removeView(v) }
        }
        cardView = null
    }
}
