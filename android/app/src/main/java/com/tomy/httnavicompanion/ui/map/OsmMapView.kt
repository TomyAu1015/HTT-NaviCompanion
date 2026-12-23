package com.tomy.httnavicompanion.ui.map

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color as AndroidColor
import android.graphics.DashPathEffect
import android.graphics.drawable.BitmapDrawable
import android.view.MotionEvent
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.tomy.httnavicompanion.audio.AudioPlayerManager
import com.tomy.httnavicompanion.audio.MapTileSourceMode
import com.tomy.httnavicompanion.audio.NavigationCameraMode
import com.tomy.httnavicompanion.audio.NavigationTravelMode
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import com.tomy.httnavicompanion.data.CoordinateConverter
import com.tomy.httnavicompanion.data.LatLng
import com.tomy.httnavicompanion.ui.cockpit.KOnConvoyManager
import org.osmdroid.config.Configuration
import org.osmdroid.events.MapEventsReceiver
import org.osmdroid.tileprovider.tilesource.OnlineTileSourceBase
import org.osmdroid.tileprovider.tilesource.TileSourceFactory
import org.osmdroid.tileprovider.tilesource.XYTileSource
import org.osmdroid.util.GeoPoint
import org.osmdroid.util.MapTileIndex
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.MapEventsOverlay
import org.osmdroid.views.overlay.Marker
import org.osmdroid.views.overlay.Polyline

private object AmapTileSource : OnlineTileSourceBase(
    "AmapVectorHD", 3, 18, 512, ".png",
    arrayOf(
        "https://webrd01.is.autonavi.com/appmaptile",
        "https://webrd02.is.autonavi.com/appmaptile",
        "https://webrd03.is.autonavi.com/appmaptile"
    )
) {
    override fun getTileURLString(pMapTileIndex: Long): String {
        val z = MapTileIndex.getZoom(pMapTileIndex)
        val x = MapTileIndex.getX(pMapTileIndex)
        val y = MapTileIndex.getY(pMapTileIndex)
        return "$baseUrl?lang=zh_cn&size=1&scale=2&style=8&x=$x&y=$y&z=$z"
    }
}

private object GoogleMapsTileSource : OnlineTileSourceBase(
    "GoogleMapsGlobal", 1, 20, 256, ".png",
    arrayOf(
        "https://mt0.google.com/vt/lyrs=m&hl=zh-CN",
        "https://mt1.google.com/vt/lyrs=m&hl=zh-CN",
        "https://mt2.google.com/vt/lyrs=m&hl=zh-CN",
        "https://mt3.google.com/vt/lyrs=m&hl=zh-CN"
    )
) {
    override fun getTileURLString(pMapTileIndex: Long): String {
        val z = MapTileIndex.getZoom(pMapTileIndex)
        val x = MapTileIndex.getX(pMapTileIndex)
        val y = MapTileIndex.getY(pMapTileIndex)
        return "$baseUrl&scale=2&x=$x&y=$y&z=$z"
    }
}

private val CartoDarkTileSource = XYTileSource(
    "CartoDark", 1, 19, 256, ".png",
    arrayOf("https://basemaps.cartocdn.com/dark_all/")
)

private class GaoDeChevronPolyline(
    mapView: MapView,
    private val density: Float
) : Polyline(mapView) {
    var drawChevrons: Boolean = true
    private val chevronPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        color = android.graphics.Color.argb(242, 255, 255, 255)
        style = android.graphics.Paint.Style.STROKE
        strokeCap = android.graphics.Paint.Cap.ROUND
        strokeJoin = android.graphics.Paint.Join.ROUND
        strokeWidth = (2.4f * density).coerceAtLeast(4f)
    }

    override fun draw(canvas: android.graphics.Canvas, mapView: MapView, shadow: Boolean) {
        super.draw(canvas, mapView, shadow)
        if (shadow || !drawChevrons) return
        val pts = actualPoints
        if (pts.size < 2) return
        val pj = mapView.projection ?: return
        val stepPx = (42f * density).toDouble()
        val wingLen = 4.2f * density
        var acc = 0.0
        val p1 = android.graphics.Point()
        val p2 = android.graphics.Point()
        for (i in 0 until pts.size - 1) {
            pj.toPixels(pts[i], p1)
            pj.toPixels(pts[i + 1], p2)
            val dx = (p2.x - p1.x).toDouble()
            val dy = (p2.y - p1.y).toDouble()
            val segLen = hypot(dx, dy)
            if (segLen < 1.0) continue
            while (acc + stepPx < segLen) {
                acc += stepPx
                val ratio = (acc / segLen).toFloat()
                val cx = p1.x + dx.toFloat() * ratio
                val cy = p1.y + dy.toFloat() * ratio
                val angle = atan2(dy, dx)
                val b1 = angle + Math.PI * 0.76
                val b2 = angle - Math.PI * 0.76
                val tipX = cx + cos(angle).toFloat() * (wingLen * 0.45f)
                val tipY = cy + sin(angle).toFloat() * (wingLen * 0.45f)
                val w1x = tipX + cos(b1).toFloat() * wingLen
                val w1y = tipY + sin(b1).toFloat() * wingLen
                val w2x = tipX + cos(b2).toFloat() * wingLen
                val w2y = tipY + sin(b2).toFloat() * wingLen
                canvas.drawLine(w1x, w1y, tipX, tipY, chevronPaint)
                canvas.drawLine(tipX, tipY, w2x, w2y, chevronPaint)
            }
            acc -= segLen
        }
    }
}

private fun makeRouteBadgeDrawable(context: Context, text: String, bgColor: Int): BitmapDrawable {
    val d = context.resources.displayMetrics.density
    val size = (28f * d).toInt().coerceAtLeast(52)
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val cv = android.graphics.Canvas(bmp)
    val p = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
    p.color = AndroidColor.WHITE
    cv.drawCircle(size / 2f, size / 2f, size * 0.46f, p)
    p.color = bgColor
    cv.drawCircle(size / 2f, size / 2f, size * 0.39f, p)
    p.color = AndroidColor.WHITE
    p.textAlign = android.graphics.Paint.Align.CENTER
    p.textSize = 12f * d
    p.isFakeBoldText = true
    val y = size / 2f - (p.descent() + p.ascent()) / 2f
    cv.drawText(text, size / 2f, y, p)
    return BitmapDrawable(context.resources, bmp)
}

@SuppressLint("ClickableViewAccessibility")
@Composable
fun OsmMapView(
    manager: AudioPlayerManager,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val userCoord by manager.userCoordinate.collectAsState()
    val destCoord by manager.destinationCoord.collectAsState()
    val routePoints by manager.activeRoutePoints.collectAsState()
    val transitSegments by manager.transitSegments.collectAsState()
    val navArrowBmp by manager.currentNavArrowBitmap.collectAsState()
    val trafficSignals by manager.routeTrafficSignalPoints.collectAsState()
    val tlColor by manager.trafficLightColor.collectAsState()
    val camMode by manager.cameraMode.collectAsState()
    val travelMode by manager.travelMode.collectAsState()
    val heading by manager.headingDegrees.collectAsState()
    val mapTileMode by manager.mapTileMode.collectAsState()
    val trackingUser by manager.mapTrackingUser.collectAsState()
    val hasActiveNav by manager.hasActiveNavigation.collectAsState()
    val isRoutePreviewing by manager.isRoutePreviewing.collectAsState()
    val recenterTrigger by manager.recenterTrigger.collectAsState()
    val zoomTrigger by manager.zoomCommandTrigger.collectAsState()
    val tappedCoord by manager.tappedCoord.collectAsState()

    val useAmapTiles = remember(mapTileMode, userCoord) {
        when (mapTileMode) {
            MapTileSourceMode.AMAP_CHINA -> true
            MapTileSourceMode.OSM_GLOBAL, MapTileSourceMode.CARTODB_DARK -> false
            MapTileSourceMode.AUTO -> CoordinateConverter.isInMainlandChina(userCoord.latitude, userCoord.longitude)
        }
    }
    val latestUseAmapTiles by rememberUpdatedState(useAmapTiles)
    val lifecycleOwner = LocalLifecycleOwner.current

    LaunchedEffect(Unit) {
        Configuration.getInstance().load(context, context.getSharedPreferences("osmdroid", Context.MODE_PRIVATE))
        Configuration.getInstance().userAgentValue = context.packageName
    }

    val mapViewHolder = remember { arrayOfNulls<MapView>(1) }
    val userMarkerHolder = remember { arrayOfNulls<Marker>(1) }
    val startMarkerHolder = remember { arrayOfNulls<Marker>(1) }
    val destMarkerHolder = remember { arrayOfNulls<Marker>(1) }
    val isTouchingMapHolder = remember { booleanArrayOf(false) }
    val tappedMarkerHolder = remember { arrayOfNulls<Marker>(1) }
    val convoyMarkersHolder = remember { mutableListOf<Marker>() }
    val trafficLightMarkersHolder = remember { mutableListOf<Marker>() }
    val lastSignalKey = remember { arrayOfNulls<Any>(1) }
    val traveledOuterHolder = remember { arrayOfNulls<Polyline>(1) }
    val traveledPolyHolder = remember { arrayOfNulls<Polyline>(1) }
    val altPoly1Holder = remember { arrayOfNulls<Polyline>(1) }
    val altPoly2Holder = remember { arrayOfNulls<Polyline>(1) }
    val outerPolyHolder = remember { arrayOfNulls<Polyline>(1) }
    val lastUserPanMsHolder = remember { longArrayOf(0L) }
    val innerPolyHolder = remember { arrayOfNulls<Polyline>(1) }
    val walkPoly1Holder = remember { arrayOfNulls<Polyline>(1) }
    val walkPoly2Holder = remember { arrayOfNulls<Polyline>(1) }
    val dynamicSegPolysHolder = remember { mutableListOf<Polyline>() }
    val transitStopMarkersHolder = remember { mutableListOf<Marker>() }
    val lastAnimatedCoord = remember { arrayOfNulls<LatLng>(1) }
    val lastArrowBmp = remember { arrayOfNulls<Bitmap>(1) }
    val userZoomOverride = remember { arrayOfNulls<Double>(1) }
    val lastCameraAnimMs = remember { longArrayOf(0L) }
    val lastRouteKey = remember { arrayOfNulls<Any>(1) }
    val lastGraySplitCoord = remember { arrayOfNulls<LatLng>(1) }
    val lastTransitKey = remember { arrayOfNulls<Any>(1) }
    val lastUseAmap = remember { booleanArrayOf(useAmapTiles) }
    val lastDestMarkerKey = remember { arrayOfNulls<Pair<LatLng?, Boolean>>(1) }
    val lastTappedMarkerKey = remember { arrayOfNulls<Pair<LatLng?, Boolean>>(1) }
    val lastConvoyKey = remember { arrayOfNulls<String>(1) }
    val lastMatchedRouteIdx = remember { intArrayOf(0) }

    // Bug #2 Fix: 完整绑定 MapView 生命周期 (onResume / onPause / onDetach)，避免后台耗电与瓦片卡死
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            val mv = mapViewHolder[0] ?: return@LifecycleEventObserver
            when (event) {
                Lifecycle.Event.ON_RESUME -> mv.onResume()
                Lifecycle.Event.ON_PAUSE -> mv.onPause()
                else -> {}
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            mapViewHolder[0]?.onPause()
            mapViewHolder[0]?.onDetach()
        }
    }

    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            Configuration.getInstance().load(ctx, ctx.getSharedPreferences("osmdroid", Context.MODE_PRIVATE))
            Configuration.getInstance().userAgentValue = ctx.packageName
            MapView(ctx).apply {
                setMultiTouchControls(true)
                setBuiltInZoomControls(false)
                // 原生 512px 高清 Retina 瓦片 + 1.0 原比例渲染，彻底消除放大后地图文字模糊！
                isTilesScaledToDpi = false
                tilesScaleFactor = 1.0f
                maxZoomLevel = 18.0
                minZoomLevel = 3.5
                controller.setZoom(16.2)
                val initPt = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(userCoord) else userCoord
                controller.setCenter(GeoPoint(initPt.latitude, initPt.longitude))

                // Pause auto-follow when user manually drags/pans the map
                var downX = 0f
                var downY = 0f
                setOnTouchListener { v, ev ->
                    when (ev.actionMasked) {
                        MotionEvent.ACTION_DOWN -> {
                            v.parent?.requestDisallowInterceptTouchEvent(true)
                            isTouchingMapHolder[0] = true
                            manager.setTouchingMap(true)
                            downX = ev.x
                            downY = ev.y
                        }
                        MotionEvent.ACTION_POINTER_DOWN -> {
                            v.parent?.requestDisallowInterceptTouchEvent(true)
                            isTouchingMapHolder[0] = true
                            manager.setTouchingMap(true)
                            lastUserPanMsHolder[0] = System.currentTimeMillis()
                            manager.setMapTracking(false)
                        }
                        MotionEvent.ACTION_MOVE -> {
                            v.parent?.requestDisallowInterceptTouchEvent(true)
                            val dx = ev.x - downX
                            val dy = ev.y - downY
                            if (dx * dx + dy * dy > 144f) {
                                lastUserPanMsHolder[0] = System.currentTimeMillis()
                                manager.setMapTracking(false)
                            }
                        }
                        MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                            v.parent?.requestDisallowInterceptTouchEvent(false)
                            isTouchingMapHolder[0] = false
                            manager.setTouchingMap(false)
                            userZoomOverride[0] = this@apply.zoomLevelDouble
                            if (!manager.mapTrackingUser.value) {
                                lastUserPanMsHolder[0] = System.currentTimeMillis()
                            }
                        }
                    }
                    false
                }

                val eventsOverlay = MapEventsOverlay(object : MapEventsReceiver {
                    override fun singleTapConfirmedHelper(p: GeoPoint): Boolean {
                        val tappedRaw = LatLng(p.latitude, p.longitude)
                        // Bug #4 Fix: 实时读取最新坐标系状态，切换底图或跨深港边界后点击不偏移 500 米
                        val wgs = if (latestUseAmapTiles) CoordinateConverter.gcj02ToWGS84(tappedRaw) else tappedRaw
                        manager.handleMapTap(wgs)
                        return true
                    }

                    override fun longPressHelper(p: GeoPoint): Boolean = false
                })
                overlays.add(eventsOverlay)

                val density = ctx.resources.displayMetrics.density
                // 对齐 iOS GaoDeArrowRouteRenderer：统一自适应线宽 + 深蓝描边 + 亮青蓝主线 + 白色方向双箭头 + 已驶过同宽灰线
                val altLine1 = Polyline(this).apply {
                    outlinePaint.color = AndroidColor.argb(195, 97, 173, 250)
                    outlinePaint.strokeWidth = (8.5f * density).coerceAtLeast(13f)
                    outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                    outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                }
                val altLine2 = Polyline(this).apply {
                    outlinePaint.color = AndroidColor.argb(195, 97, 173, 250)
                    outlinePaint.strokeWidth = (8.5f * density).coerceAtLeast(13f)
                    outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                    outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                }
                overlays.add(altLine1)
                overlays.add(altLine2)
                altPoly1Holder[0] = altLine1
                altPoly2Holder[0] = altLine2

                val traveledOuterLine = Polyline(this).apply {
                    outlinePaint.color = AndroidColor.rgb(102, 102, 102)
                    outlinePaint.strokeWidth = (13.4f * density).coerceAtLeast(20f)
                    outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                    outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                }
                val traveledLine = Polyline(this).apply {
                    outlinePaint.color = AndroidColor.rgb(158, 158, 158)
                    outlinePaint.strokeWidth = (10.0f * density).coerceAtLeast(15f)
                    outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                    outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                }
                overlays.add(traveledOuterLine)
                overlays.add(traveledLine)
                traveledOuterHolder[0] = traveledOuterLine
                traveledPolyHolder[0] = traveledLine

                val outerLine = Polyline(this).apply {
                    outlinePaint.color = AndroidColor.rgb(0, 82, 173)
                    outlinePaint.strokeWidth = (13.4f * density).coerceAtLeast(20f)
                    outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                    outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                }
                val innerLine = GaoDeChevronPolyline(this, density).apply {
                    outlinePaint.color = AndroidColor.rgb(0, 153, 255)
                    outlinePaint.strokeWidth = (10.0f * density).coerceAtLeast(15f)
                    outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                    outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                }
                overlays.add(outerLine)
                overlays.add(innerLine)
                outerPolyHolder[0] = outerLine
                innerPolyHolder[0] = innerLine
                val w1 = Polyline(this).apply {
                    outlinePaint.color = AndroidColor.rgb(21, 101, 192)
                    outlinePaint.strokeWidth = 10f
                    outlinePaint.pathEffect = DashPathEffect(floatArrayOf(20f, 14f), 0f)
                }
                val w2 = Polyline(this).apply {
                    outlinePaint.color = AndroidColor.rgb(21, 101, 192)
                    outlinePaint.strokeWidth = 10f
                    outlinePaint.pathEffect = DashPathEffect(floatArrayOf(20f, 14f), 0f)
                }
                overlays.add(w1)
                overlays.add(w2)
                walkPoly1Holder[0] = w1
                walkPoly2Holder[0] = w2

                val uMarker = Marker(this).apply {
                    setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
                    title = "当前位置"
                }
                overlays.add(uMarker)
                userMarkerHolder[0] = uMarker

                val sMarker = Marker(this).apply {
                    setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
                    icon = makeRouteBadgeDrawable(ctx, "起", AndroidColor.rgb(16, 185, 129))
                    title = "起点"
                    setVisible(false)
                }
                overlays.add(sMarker)
                startMarkerHolder[0] = sMarker

                val dMarker = Marker(this).apply {
                    setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
                    icon = makeRouteBadgeDrawable(ctx, "終", AndroidColor.rgb(239, 68, 68))
                    title = "目的地"
                    setVisible(false)
                }
                overlays.add(dMarker)
                destMarkerHolder[0] = dMarker

                val tMarker = Marker(this).apply {
                    setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                    title = "选点"
                }
                overlays.add(tMarker)
                tappedMarkerHolder[0] = tMarker

                mapViewHolder[0] = this
            }
        },
        update = { mapView ->
            // 1. Update Tile Source only when changed
            val desiredSource = when {
                mapTileMode == MapTileSourceMode.CARTODB_DARK -> CartoDarkTileSource
                useAmapTiles -> AmapTileSource
                else -> GoogleMapsTileSource
            }
            if (mapView.tileProvider.tileSource.name() != desiredSource.name()) {
                mapView.setTileSource(desiredSource)
            }

            // 2. Update User Marker & Arrow (底图永远正北文字端正不歪斜，平滑旋转车标指向行驶方向)
            val dispUser = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(userCoord) else userCoord
            val userGeo = GeoPoint(dispUser.latitude, dispUser.longitude)
            userMarkerHolder[0]?.apply {
                position = userGeo
                rotation = -heading.toFloat()
                navArrowBmp?.let { arrowBmp ->
                    if (arrowBmp !== lastArrowBmp[0]) {
                        lastArrowBmp[0] = arrowBmp
                        val targetPx = (64f * context.resources.displayMetrics.density).toInt().coerceAtLeast(110)
                        val scaled = android.graphics.Bitmap.createScaledBitmap(arrowBmp, targetPx, targetPx, true)
                        icon = BitmapDrawable(context.resources, scaled)
                    }
                }
            }

            var needsRedraw = false

            // 3. Update Route Polylines ONLY when route/transitSegments/tileCoordSystem actually changed (eliminates GC stutter!)
            val hasNav = manager.hasActiveNavigation.value
            val isPreview = manager.isRoutePreviewing.value
            val hasTransitKinds = transitSegments.any {
                it.kind in setOf("WALK", "BIKE", "SUBWAY", "BUS", "RAILWAY", "TRANSIT")
            }
            val prevSplit = lastGraySplitCoord[0]
            val movedForGraySplit = hasNav && !isPreview && !hasTransitKinds && routePoints.isNotEmpty() && (
                prevSplit == null ||
                CoordinateConverter.distanceMeters(prevSplit, userCoord) >= 2.0
            )
            if (movedForGraySplit) lastGraySplitCoord[0] = userCoord
            if (lastRouteKey[0] !== routePoints || lastTransitKey[0] !== transitSegments || lastUseAmap[0] != useAmapTiles || movedForGraySplit) {
                if (lastRouteKey[0] !== routePoints) {
                    lastMatchedRouteIdx[0] = 0
                }
                lastRouteKey[0] = routePoints
                lastTransitKey[0] = transitSegments
                lastUseAmap[0] = useAmapTiles
                needsRedraw = true
                val hasTransitSegs = transitSegments.any {
                    it.kind in setOf("WALK", "BIKE", "SUBWAY", "BUS", "RAILWAY", "TRANSIT")
                }
                val hasTmcSegs = transitSegments.any { it.kind.startsWith("TMC_") }

                // Clear previous dynamic multi-segment overlays & transit stop pins cleanly
                dynamicSegPolysHolder.forEach { mapView.overlays.remove(it) }
                dynamicSegPolysHolder.clear()
                transitStopMarkersHolder.forEach { mapView.overlays.remove(it) }
                transitStopMarkersHolder.clear()

                if (hasTransitSegs) {
                    // 多段换乘公交/地铁全段渲染（支持任意段数：步行→地铁1→换乘步行→地铁2→公交→步行，彻底修复旧版只画前3段的截断 Bug！）
                    traveledOuterHolder[0]?.setPoints(emptyList())
                    traveledPolyHolder[0]?.setPoints(emptyList())
                    altPoly1Holder[0]?.setPoints(emptyList())
                    altPoly2Holder[0]?.setPoints(emptyList())
                    outerPolyHolder[0]?.setPoints(emptyList())
                    innerPolyHolder[0]?.setPoints(emptyList())
                    walkPoly1Holder[0]?.setPoints(emptyList())
                    walkPoly2Holder[0]?.setPoints(emptyList())

                    val density = context.resources.displayMetrics.density
                    var firstGeo: GeoPoint? = null
                    val insertAnchorIdx = mapView.overlays.indexOf(userMarkerHolder[0]).let { if (it >= 0) it else mapView.overlays.size }
                    var curInsertIdx = insertAnchorIdx

                    for (seg in transitSegments) {
                        if (seg.points.size < 2) continue
                        val gPts = seg.points.map { pt ->
                            val c = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(pt) else pt
                            GeoPoint(c.latitude, c.longitude)
                        }
                        if (firstGeo == null) firstGeo = gPts.first()
                        val poly = Polyline(mapView).apply {
                            setPoints(gPts)
                            outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                            outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                            when (seg.kind) {
                                "WALK" -> {
                                    outlinePaint.color = AndroidColor.rgb(21, 101, 192)
                                    outlinePaint.strokeWidth = (4.5f * density).coerceAtLeast(9f)
                                    outlinePaint.pathEffect = DashPathEffect(floatArrayOf(18f, 12f), 0f)
                                }
                                "BIKE" -> {
                                    outlinePaint.color = AndroidColor.rgb(13, 148, 136)
                                    outlinePaint.strokeWidth = (5.0f * density).coerceAtLeast(10f)
                                    outlinePaint.pathEffect = DashPathEffect(floatArrayOf(22f, 10f), 0f)
                                }
                                "RAILWAY" -> {
                                    outlinePaint.color = AndroidColor.rgb(124, 58, 237)
                                    outlinePaint.strokeWidth = (8.5f * density).coerceAtLeast(14f)
                                }
                                else -> {
                                    val cInt = if (seg.colorHex != 0L) seg.colorHex.toInt() else AndroidColor.rgb(0, 176, 116)
                                    outlinePaint.color = cInt
                                    outlinePaint.strokeWidth = (8.0f * density).coerceAtLeast(13f)
                                }
                            }
                        }
                        mapView.overlays.add(curInsertIdx++, poly)
                        dynamicSegPolysHolder.add(poly)

                        // Add boarding / alighting station pins for real transit legs
                        if (seg.kind == "SUBWAY" || seg.kind == "BUS" || seg.kind == "RAILWAY") {
                            val badgeChar = if (seg.kind == "BUS") "公" else if (seg.kind == "RAILWAY") "铁" else "地"
                            val badgeColor = if (seg.colorHex != 0L) seg.colorHex.toInt() else AndroidColor.rgb(2, 132, 199)
                            val pinIcon = makeRouteBadgeDrawable(context, badgeChar, badgeColor)
                            val boardM = Marker(mapView).apply {
                                position = gPts.first()
                                setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
                                icon = pinIcon
                                title = seg.label.ifBlank { "乘车站" }
                            }
                            val alightM = Marker(mapView).apply {
                                position = gPts.last()
                                setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
                                icon = pinIcon
                                title = "${seg.label.ifBlank { "换乘/下车" }} 下车站"
                            }
                            mapView.overlays.add(curInsertIdx++, boardM)
                            mapView.overlays.add(curInsertIdx++, alightM)
                            transitStopMarkersHolder.add(boardM)
                            transitStopMarkersHolder.add(alightM)
                        }
                    }

                    if (firstGeo != null) {
                        startMarkerHolder[0]?.apply { position = firstGeo; setVisible(true) }
                    } else {
                        startMarkerHolder[0]?.setVisible(false)
                    }
                } else {
                    val dispRoute = routePoints.map { pt ->
                        val c = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(pt) else pt
                        GeoPoint(c.latitude, c.longitude)
                    }
                    // Bug #9 Fix: 前进窗口优先匹配，防止立交桥/掉头折返时已驶过灰线误跳变
                    var closestIdx = 0
                    var bestD = Double.MAX_VALUE
                    if (dispRoute.isNotEmpty()) {
                        val anchor = lastMatchedRouteIdx[0].coerceIn(0, dispRoute.lastIndex)
                        val winStart = (anchor - 5).coerceAtLeast(0)
                        val winEnd = (anchor + 120).coerceAtMost(dispRoute.lastIndex)
                        for (i in winStart..winEnd) {
                            val d = dispRoute[i].distanceToAsDouble(userGeo)
                            if (d < bestD) { bestD = d; closestIdx = i }
                        }
                        if (bestD > 80.0) {
                            for (i in dispRoute.indices) {
                                val d = dispRoute[i].distanceToAsDouble(userGeo)
                                if (d < bestD) { bestD = d; closestIdx = i }
                            }
                        }
                        if (bestD < 120.0) lastMatchedRouteIdx[0] = closestIdx
                    }
                    // 自适应缩放路线粗细（与 iOS GaoDeArrowRouteRenderer 1:1 保持远细近粗且灰蓝同宽）
                    val zFactor = ((mapView.zoomLevelDouble - 13.0) * 0.08 + 0.85).coerceIn(0.74, 1.08).toFloat()
                    val basePx = (10.0f * context.resources.displayMetrics.density * zFactor).coerceAtLeast(12f)
                    val borderPx = basePx * 1.34f
                    traveledOuterHolder[0]?.outlinePaint?.strokeWidth = borderPx
                    traveledPolyHolder[0]?.outlinePaint?.strokeWidth = basePx
                    outerPolyHolder[0]?.outlinePaint?.strokeWidth = borderPx
                    innerPolyHolder[0]?.outlinePaint?.strokeWidth = basePx

                    if (hasNav && closestIdx >= 1 && bestD < 120.0) {
                        val trav = ArrayList<GeoPoint>(closestIdx + 2)
                        trav.addAll(dispRoute.subList(0, closestIdx + 1))
                        trav.add(userGeo)
                        traveledOuterHolder[0]?.setPoints(trav)
                        traveledPolyHolder[0]?.setPoints(trav)
                    } else {
                        traveledOuterHolder[0]?.setPoints(emptyList())
                        traveledPolyHolder[0]?.setPoints(emptyList())
                    }
                    val remPts: List<GeoPoint> = if (hasNav && bestD < 120.0 && closestIdx + 1 < dispRoute.size) {
                        val list = ArrayList<GeoPoint>(dispRoute.size - closestIdx + 1)
                        list.add(userGeo)
                        list.addAll(dispRoute.subList(closestIdx + 1, dispRoute.size))
                        list
                    } else {
                        dispRoute
                    }
                    if (dispRoute.isNotEmpty()) {
                        startMarkerHolder[0]?.apply {
                            position = dispRoute.first()
                            setVisible(true)
                        }
                    } else {
                        startMarkerHolder[0]?.setVisible(false)
                    }
                    // 1:1 对齐 iOS DRIVING_ACTIVE_BLUE：统一使用高德亮青蓝 (#0099FF) + 深海蓝描边 (#0052AD) + 白色导向双箭头
                    // 不再因室内 GPS 慢速漂移误把整条路线染成刺眼红色！
                    outerPolyHolder[0]?.outlinePaint?.color = AndroidColor.rgb(0, 82, 173)
                    innerPolyHolder[0]?.outlinePaint?.color = AndroidColor.rgb(0, 153, 255)
                    outerPolyHolder[0]?.setPoints(remPts)
                    innerPolyHolder[0]?.setPoints(remPts)

                    // 路线预览态同步在地图上绘制备选方案浅蓝线（对齐 iOS ALT_ROUTE）
                    val cands = manager.candidateRoutes.value
                    val selIdx = manager.selectedRouteIndex.value
                    if ((!hasNav || isPreview) && cands.size > 1) {
                        val alts = cands.indices.filter { it != selIdx }.take(2)
                        val altHolders = listOf(altPoly1Holder[0], altPoly2Holder[0])
                        altHolders.forEachIndexed { idx, poly ->
                            val rIdx = alts.getOrNull(idx)
                            if (rIdx != null && rIdx in cands.indices) {
                                val pts = cands[rIdx].points.map { pt ->
                                    val c = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(pt) else pt
                                    GeoPoint(c.latitude, c.longitude)
                                }
                                poly?.setPoints(pts)
                            } else {
                                poly?.setPoints(emptyList())
                            }
                        }
                    } else {
                        altPoly1Holder[0]?.setPoints(emptyList())
                        altPoly2Holder[0]?.setPoints(emptyList())
                    }

                    // 高德实时路况 TMC 拥堵着色叠加（畅通绿 / 缓行黄 / 拥堵红 / 严重拥堵深红）
                    if (hasTmcSegs && travelMode == NavigationTravelMode.DRIVING) {
                        val insertAnchorIdx = mapView.overlays.indexOf(userMarkerHolder[0]).let { if (it >= 0) it else mapView.overlays.size }
                        var curInsertIdx = insertAnchorIdx
                        for (seg in transitSegments) {
                            if (!seg.kind.startsWith("TMC_") || seg.points.size < 2) continue
                            val tColor = when (seg.kind) {
                                "TMC_DARK_RED" -> AndroidColor.rgb(153, 27, 27)
                                "TMC_RED" -> AndroidColor.rgb(229, 57, 53)
                                "TMC_YELLOW" -> AndroidColor.rgb(251, 192, 45)
                                "TMC_GREEN" -> AndroidColor.rgb(0, 200, 83)
                                else -> continue
                            }
                            val gPts = seg.points.map { pt ->
                                val c = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(pt) else pt
                                GeoPoint(c.latitude, c.longitude)
                            }
                            val tPoly = Polyline(mapView).apply {
                                setPoints(gPts)
                                outlinePaint.color = tColor
                                outlinePaint.strokeWidth = basePx * 0.92f
                                outlinePaint.strokeCap = android.graphics.Paint.Cap.ROUND
                                outlinePaint.strokeJoin = android.graphics.Paint.Join.ROUND
                            }
                            mapView.overlays.add(curInsertIdx++, tPoly)
                            dynamicSegPolysHolder.add(tPoly)
                        }
                    }

                    walkPoly1Holder[0]?.setPoints(emptyList())
                    walkPoly2Holder[0]?.setPoints(emptyList())
                }
            }

            // 4. Update Destination Marker (Bug #3 Fix: 纳入 useAmapTiles 防止切换底图时偏移 500 米)
            val dMarker = destMarkerHolder[0]
            val destKey = Pair(destCoord, useAmapTiles)
            if (destKey != lastDestMarkerKey[0]) {
                lastDestMarkerKey[0] = destKey
                val dCoord = destCoord
                if (dCoord != null && dMarker != null) {
                    val dc = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(dCoord) else dCoord
                    dMarker.position = GeoPoint(dc.latitude, dc.longitude)
                    dMarker.setVisible(true)
                } else {
                    dMarker?.setVisible(false)
                }
                needsRedraw = true
            }

            // 5. Update Tapped POI Marker (Bug #3 Fix: 纳入 useAmapTiles)
            val tMarker = tappedMarkerHolder[0]
            val tappedKey = Pair(tappedCoord, useAmapTiles)
            if (tappedKey != lastTappedMarkerKey[0]) {
                lastTappedMarkerKey[0] = tappedKey
                val tCoord = tappedCoord
                if (tCoord != null && tMarker != null) {
                    val tc = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(tCoord) else tCoord
                    tMarker.position = GeoPoint(tc.latitude, tc.longitude)
                    tMarker.setVisible(true)
                } else {
                    tMarker?.setVisible(false)
                }
                needsRedraw = true
            }

            // 6. Throttled Smooth Camera follow + GaoDe Dynamic Zoom + 6s Auto-Recenter
            val nowMs = System.currentTimeMillis()
            if (!trackingUser && !isTouchingMapHolder[0] && manager.hasActiveNavigation.value && lastUserPanMsHolder[0] > 0L && (nowMs - lastUserPanMsHolder[0] >= 6000L)) {
                lastUserPanMsHolder[0] = 0L
                manager.setMapTracking(true)
                manager.triggerRecenter()
            }
            if (trackingUser && !isTouchingMapHolder[0]) {
                val prev = lastAnimatedCoord[0]
                val isMoving = manager.currentSpeedKmh.value >= 4 || manager.isDemoSimulating.value
                val minMoveMeters = if (isMoving) 4.0 else 15.0
                val minIntervalMs = if (isMoving) 450L else 1500L
                val moved = prev == null || CoordinateConverter.distanceMeters(prev, dispUser) >= minMoveMeters
                if (moved && (prev == null || nowMs - lastCameraAnimMs[0] >= minIntervalMs)) {
                    lastAnimatedCoord[0] = dispUser
                    lastCameraAnimMs[0] = nowMs
                    val targetZoom = userZoomOverride[0] ?: if (hasNav) manager.recommendedZoomLevel() else mapView.zoomLevelDouble
                    val curZoom = mapView.zoomLevelDouble
                    // 修复 osmdroid 在地图旋转态调用 animateTo(geo, zoom) 导致视野反复回跳的底层缺陷：
                    // 改为平滑阶梯缩放（死区 0.45 级防 24~30km/h 临界震荡）+ 无跳变中心平移！
                    if (kotlin.math.abs(targetZoom - curZoom) >= 0.45) {
                        val steppedZoom = curZoom + (targetZoom - curZoom).coerceIn(-0.18, 0.18)
                        mapView.controller.setZoom(steppedZoom)
                    }
                    if (isMoving && kotlin.math.abs(mapView.mapOrientation) > 1f) {
                        mapView.controller.setCenter(userGeo)
                    } else {
                        mapView.controller.animateTo(userGeo)
                    }
                    needsRedraw = true
                }
                // 永远保持栅格底图正北（0°），路名文字 100% 端正不歪斜；行驶方向由车标平滑旋转指示
                if (kotlin.math.abs(mapView.mapOrientation) > 0.1f) {
                    mapView.mapOrientation = 0f
                    needsRedraw = true
                }
            }

            // 5.4 Sync Traffic Light Markers along route (matches iOS; includes useAmapTiles in key)
            val sigKey = Triple(trafficSignals, tlColor, useAmapTiles)
            if (lastSignalKey[0] != sigKey) {
                lastSignalKey[0] = sigKey
                trafficLightMarkersHolder.forEach { mapView.overlays.remove(it) }
                trafficLightMarkersHolder.clear()
                if (trafficSignals.isNotEmpty()) {
                    val dPx = (26f * context.resources.displayMetrics.density).toInt().coerceAtLeast(44)
                    val tlBmp = com.tomy.httnavicompanion.data.KOnBitmapPool.getOrCreate("tl_${dPx}_${tlColor}") {
                        val b = android.graphics.Bitmap.createBitmap(dPx, dPx, android.graphics.Bitmap.Config.ARGB_8888)
                        val cv = android.graphics.Canvas(b)
                        val pt = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)
                        pt.color = android.graphics.Color.rgb(24, 24, 32)
                        cv.drawRoundRect(android.graphics.RectF(2f, 2f, dPx - 2f, dPx - 2f), dPx * 0.3f, dPx * 0.3f, pt)
                        pt.color = when (tlColor) {
                            0 -> android.graphics.Color.rgb(239, 68, 68)
                            1 -> android.graphics.Color.rgb(250, 204, 21)
                            else -> android.graphics.Color.rgb(34, 197, 94)
                        }
                        cv.drawCircle(dPx / 2f, dPx / 2f, dPx * 0.32f, pt)
                        b
                    }
                    val tlDrawable = BitmapDrawable(context.resources, tlBmp)
                    trafficSignals.take(16).forEach { sig ->
                        val disp = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(sig) else sig
                        val tm = Marker(mapView).apply {
                            position = GeoPoint(disp.latitude, disp.longitude)
                            setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_CENTER)
                            icon = tlDrawable
                            title = "🚦 信号灯路口"
                        }
                        mapView.overlays.add(tm)
                        trafficLightMarkersHolder.add(tm)
                    }
                }
                needsRedraw = true
            }

            // 5.5 Sync Convoy Teammate Markers (Bug #6 Fix: 快照去重，避免每帧清空重建导致车队图标闪烁)
            val convoySig = if (KOnConvoyManager.isConnected) {
                "$useAmapTiles|" + KOnConvoyManager.members.values
                    .sortedBy { it.id }
                    .joinToString(";") { "${it.id}:${"%.5f".format(it.lat)},${"%.5f".format(it.lon)}:${it.speed}:${it.msg}" }
            } else {
                ""
            }
            if (lastConvoyKey[0] != convoySig) {
                lastConvoyKey[0] = convoySig
                convoyMarkersHolder.forEach { mapView.overlays.remove(it) }
                convoyMarkersHolder.clear()
                if (KOnConvoyManager.isConnected) {
                    val density = context.resources.displayMetrics.density
                    KOnConvoyManager.members.values.forEach { m ->
                        val raw = LatLng(m.lat, m.lon)
                        val disp = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(raw) else raw
                        val badgeLabel = "🚗 ${m.name} · ${m.speed}km/h"
                        val bmp = com.tomy.httnavicompanion.data.KOnBitmapPool.getOrCreate("convoy_${badgeLabel}_${density.toInt()}") {
                            val paintText = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                                color = AndroidColor.WHITE
                                textSize = 12f * density
                                isFakeBoldText = true
                            }
                            val padH = (10f * density).toInt()
                            val txtW = paintText.measureText(badgeLabel).toInt()
                            val boxW = txtW + padH * 2
                            val boxH = (26f * density).toInt()
                            val triH = (8f * density).toInt()
                            val b = android.graphics.Bitmap.createBitmap(boxW.coerceAtLeast(60), boxH + triH, android.graphics.Bitmap.Config.ARGB_8888)
                            val cv = android.graphics.Canvas(b)
                            val bgPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                                color = AndroidColor.rgb(25, 118, 210)
                                style = android.graphics.Paint.Style.FILL
                            }
                            val borderPaint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
                                color = AndroidColor.rgb(250, 208, 72)
                                style = android.graphics.Paint.Style.STROKE
                                strokeWidth = 2f * density
                            }
                            val rect = android.graphics.RectF(1f * density, 1f * density, boxW - 1f * density, boxH - 1f * density)
                            cv.drawRoundRect(rect, 10f * density, 10f * density, bgPaint)
                            cv.drawRoundRect(rect, 10f * density, 10f * density, borderPaint)
                            val tri = android.graphics.Path().apply {
                                moveTo(boxW / 2f - 6f * density, boxH - 1f * density)
                                lineTo(boxW / 2f + 6f * density, boxH - 1f * density)
                                lineTo(boxW / 2f, (boxH + triH).toFloat())
                                close()
                            }
                            cv.drawPath(tri, bgPaint)
                            cv.drawText(badgeLabel, padH.toFloat(), boxH / 2f + 4f * density, paintText)
                            b
                        }

                        val cm = Marker(mapView).apply {
                            position = GeoPoint(disp.latitude, disp.longitude)
                            setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                            icon = BitmapDrawable(context.resources, bmp)
                            title = "🚗 ${m.name} (${m.character})"
                            snippet = "${m.speed} km/h" + if (m.msg.isNotEmpty()) " · ${m.msg}" else ""
                        }
                        mapView.overlays.add(cm)
                        convoyMarkersHolder.add(cm)
                    }
                }
                needsRedraw = true
            }

            if (needsRedraw) {
                mapView.invalidate()
            }
        }
    )

    // Respond to recenter trigger (回中时重置手动缩放、恢复推荐视角与朝向，并防止跟车动画打断)
    LaunchedEffect(recenterTrigger) {
        if (recenterTrigger > 0) {
            userZoomOverride[0] = null
            lastUserPanMsHolder[0] = 0L
            lastCameraAnimMs[0] = System.currentTimeMillis()
            val dispUser = if (useAmapTiles) CoordinateConverter.wgs84ToGCJ02(userCoord) else userCoord
            lastAnimatedCoord[0] = dispUser
            val targetZ = if (manager.hasActiveNavigation.value) manager.recommendedZoomLevel() else 16.2
            val mv = mapViewHolder[0]
            if (mv != null) {
                mv.mapOrientation = 0f
                mv.controller.animateTo(GeoPoint(dispUser.latitude, dispUser.longitude), targetZ, 450L)
            }
        }
    }

    // Respond to zoom trigger (+/- 按钮直接生效且不被跟车动画覆盖)
    LaunchedEffect(zoomTrigger) {
        val mv = mapViewHolder[0]
        if (zoomTrigger > 0 && mv != null) {
            val nextZ = (mv.zoomLevelDouble + 1.0).coerceIn(4.0, 19.5)
            userZoomOverride[0] = nextZ
            mv.controller.setZoom(nextZ)
            manager.triggerZoom(0)
        } else if (zoomTrigger < 0 && mv != null) {
            val nextZ = (mv.zoomLevelDouble - 1.0).coerceIn(4.0, 19.5)
            userZoomOverride[0] = nextZ
            mv.controller.setZoom(nextZ)
            manager.triggerZoom(0)
        }
    }
}
