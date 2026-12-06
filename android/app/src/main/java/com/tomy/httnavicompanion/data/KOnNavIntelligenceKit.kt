package com.tomy.httnavicompanion.data

import android.content.Context
import org.osmdroid.util.GeoPoint
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.sin

// 1. 低速防磁吸乱转稳定器（< 5 km/h 冻结旋转角度）
object KOnHeadingStabilizer {
    private var lastStableHeading = 0.0
    private var hasStable = false

    fun stabilize(speedKmh: Double, gpsBearing: Double, compassHeading: Double): Double {
        if (speedKmh >= 5.0 && gpsBearing in 0.0..360.0) {
            if (!hasStable) {
                lastStableHeading = gpsBearing
                hasStable = true
            } else {
                var diff = gpsBearing - lastStableHeading
                while (diff > 180.0) diff -= 360.0
                while (diff < -180.0) diff += 360.0
                lastStableHeading = (lastStableHeading + diff * 0.35 + 360.0) % 360.0
            }
            return lastStableHeading
        }
        if (hasStable) return lastStableHeading
        if (compassHeading in 0.0..360.0) {
            lastStableHeading = compassHeading
            hasStable = true
        }
        return lastStableHeading
    }
}

// 2. 长隧道端侧惯性推算（断星 3s~120s 沿路线 Polyline 平滑推进）
object KOnTunnelDeadReckoning {
    private var lastGpsMs = 0L
    private var lastSpeedMps = 0.0
    private var lastCoord: LatLng? = null

    fun recordValidGps(coord: LatLng, speedMps: Double) {
        lastGpsMs = System.currentTimeMillis()
        if (speedMps > 2.0) lastSpeedMps = speedMps
        lastCoord = coord
    }

    fun extrapolateIfBlackout(routePoints: List<LatLng>): LatLng? {
        if (routePoints.size < 2 || lastSpeedMps < 3.0) return null
        val elapsedSec = (System.currentTimeMillis() - lastGpsMs) / 1000.0
        if (elapsedSec < 3.0 || elapsedSec > 120.0) return null
        val last = lastCoord ?: return null
        var bestIdx = 0
        var bestDist = Double.MAX_VALUE
        for (i in routePoints.indices) {
            val d = CoordinateConverter.distanceMeters(last, routePoints[i])
            if (d < bestDist) {
                bestDist = d
                bestIdx = i
            }
        }
        var remain = lastSpeedMps * elapsedSec
        var idx = bestIdx
        while (idx + 1 < routePoints.size && remain > 0.0) {
            val c1 = routePoints[idx]
            val c2 = routePoints[idx + 1]
            val seg = CoordinateConverter.distanceMeters(c1, c2)
            if (seg >= remain && seg > 0.1) {
                val r = remain / seg
                return LatLng(c1.latitude + (c2.latitude - c1.latitude) * r, c1.longitude + (c2.longitude - c1.longitude) * r)
            }
            remain -= seg
            idx++
        }
        return routePoints.last()
    }
}

// 3. 连续急转路口（< 80m）合并播报器
object KOnComboTurnHelper {
    fun mergeInstruction(steps: List<RouteStepInfo>, idx: Int): String {
        if (idx !in steps.indices) return ""
        val cur = steps[idx].instruction.trim()
        if (idx + 1 < steps.size) {
            val nxt = steps[idx + 1]
            if (nxt.distanceMeters in 1.0..80.0 && nxt.instruction.isNotBlank()) {
                return "$cur，随后 ${nxt.distanceMeters.toInt()} 米立即 ${nxt.instruction.trim()}"
            }
        }
        return cur
    }
}

// 4. 车速 + 路口距离双曲线 Auto-Zoom
object KOnAutoZoomCalculator {
    fun recommendedZoom(speedKmh: Double, distToNextTurnM: Double): Double {
        if (distToNextTurnM in 1.0..250.0) return 18.0
        if (speedKmh >= 75.0) return 15.8
        if (speedKmh >= 45.0) return 16.8
        return 17.5
    }
}

// 5. 0.1° 本地网格红绿灯缓存（防止 Overpass 429 限流，7 天有效）
object KOnTrafficGridCache {
    private const val TTL_MS = 7L * 24L * 3600L * 1000L

    private fun key(lat: Double, lon: Double): String =
        "tl_grid_${floor(lat * 10.0).toInt()}_${floor(lon * 10.0).toInt()}"

    fun load(context: Context, lat: Double, lon: Double): List<LatLng>? {
        val sp = context.getSharedPreferences("htt_traffic_grid_cache", Context.MODE_PRIVATE)
        val raw = sp.getString(key(lat, lon), null) ?: return null
        return runCatching {
            val obj = org.json.JSONObject(raw)
            if (System.currentTimeMillis() - obj.optLong("ts", 0L) > TTL_MS) return null
            val arr = obj.optJSONArray("pts") ?: return null
            val out = ArrayList<LatLng>(arr.length())
            for (i in 0 until arr.length()) {
                val p = arr.getJSONArray(i)
                out.add(LatLng(p.getDouble(0), p.getDouble(1)))
            }
            out
        }.getOrNull()
    }

    fun save(context: Context, lat: Double, lon: Double, points: List<LatLng>) {
        if (points.isEmpty()) return
        val sp = context.getSharedPreferences("htt_traffic_grid_cache", Context.MODE_PRIVATE)
        val arr = org.json.JSONArray()
        for (p in points.take(200)) {
            arr.put(org.json.JSONArray().put(p.latitude).put(p.longitude))
        }
        val obj = org.json.JSONObject().put("ts", System.currentTimeMillis()).put("pts", arr)
        sp.edit().putString(key(lat, lon), obj.toString()).apply()
    }
}

// 6. 步行转弯步骤提取器（补齐公交/地铁进出站步行转向导航）
object KOnWalkTurnStepBuilder {
    private fun bearingDeg(a: LatLng, b: LatLng): Double {
        val lat1 = Math.toRadians(a.latitude)
        val lat2 = Math.toRadians(b.latitude)
        val dLon = Math.toRadians(b.longitude - a.longitude)
        val y = sin(dLon) * cos(lat2)
        val x = cos(lat1) * sin(lat2) - sin(lat1) * cos(lat2) * cos(dLon)
        return (Math.toDegrees(atan2(y, x)) + 360.0) % 360.0
    }

    fun buildWalkingSteps(pts: List<LatLng>, targetLabel: String, useBike: Boolean = false): List<RouteStepInfo> {
        val verb = if (useBike) "骑行" else "步行"
        if (pts.size < 3) {
            val d = if (pts.size == 2) CoordinateConverter.distanceMeters(pts[0], pts[1]) else 50.0
            return listOf(RouteStepInfo("$verb ${d.roundToInt()}米 前往 $targetLabel", d, pts.last()))
        }
        val steps = mutableListOf<RouteStepInfo>()
        var accDist = 0.0
        var prevBearing = bearingDeg(pts[0], pts[1])
        for (i in 1 until pts.size - 1) {
            val seg = CoordinateConverter.distanceMeters(pts[i - 1], pts[i])
            accDist += seg
            val nextBearing = bearingDeg(pts[i], pts[i + 1])
            var turn = nextBearing - prevBearing
            while (turn > 180.0) turn -= 360.0
            while (turn < -180.0) turn += 360.0
            if (abs(turn) >= 38.0 && accDist >= 25.0) {
                val dir = when {
                    turn > 125.0 || turn < -125.0 -> "掉头"
                    turn > 38.0 -> "右转"
                    else -> "左转"
                }
                steps.add(RouteStepInfo("$verb ${accDist.roundToInt()}米后$dir（前往 $targetLabel）", accDist, pts[i]))
                accDist = 0.0
                prevBearing = nextBearing
            }
        }
        val tail = accDist + CoordinateConverter.distanceMeters(pts[pts.size - 2], pts.last())
        steps.add(RouteStepInfo("继续$verb ${tail.roundToInt()}米 到达 $targetLabel", tail, pts.last()))
        return steps
    }
}
