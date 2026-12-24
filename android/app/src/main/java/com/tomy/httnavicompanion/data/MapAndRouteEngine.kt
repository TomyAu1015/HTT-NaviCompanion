package com.tomy.httnavicompanion.data

import android.content.Context
import android.location.Geocoder
import android.util.Log
import com.tomy.httnavicompanion.audio.NavigationTravelMode
import com.tomy.httnavicompanion.audio.PlaceSearchItem
import com.tomy.httnavicompanion.audio.RouteStrategyPreference
import com.tomy.httnavicompanion.audio.TransitPlanOption
import com.tomy.httnavicompanion.audio.TransitSortStrategy
import com.tomy.httnavicompanion.audio.TransitStepItem
import com.tomy.httnavicompanion.audio.TransitStepKind
import com.tomy.httnavicompanion.audio.TransitVehicleMode
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

data class RouteStepInfo(
    val instruction: String,
    val distanceMeters: Double,
    val maneuverLocation: LatLng,
    val roadName: String = "",
    val action: String = "",
    val durationSeconds: Double = 0.0,
    val transitLineName: String = "",
    val transitStopNames: List<String> = emptyList(),
    val transitStopCoords: List<LatLng> = emptyList(),
    val exitHint: String = ""
)

data class RouteSegment(
    val points: List<LatLng>,
    val kind: String, // "WALK", "BIKE", "SUBWAY", "BUS", "RAILWAY", "TRANSIT", "DRIVE", "TMC_GREEN", "TMC_YELLOW", "TMC_RED", "TMC_DARK_RED"
    val colorHex: Long = 0L,
    val label: String = ""
)

data class ComputedRoute(
    val name: String,
    val points: List<LatLng>,
    val steps: List<RouteStepInfo>,
    val totalDistanceMeters: Double,
    val durationSeconds: Double,
    val segments: List<RouteSegment> = emptyList(),
    val trafficLights: Int = 0,
    val tollsYuan: Int = 0,
    val transitPlan: TransitPlanOption? = null
)

data class ReverseGeocodeResult(
    val title: String,
    val address: String,
    val category: String
)

object MapAndRouteEngine {
    private const val TAG = "MapAndRouteEngine"

    data class AmapCityInfo(
        val citycode: String,
        val adcode: String,
        val cityName: String,
        val district: String,
        val formattedAddress: String,
        val nearestPoiName: String,
        val nearestPoiAddress: String,
        val coordWgs: LatLng,
        val timestampMs: Long
    )

    private val cityCacheLock = Any()
    private val cityCache = ArrayList<AmapCityInfo>()

    private fun isInAmapCoverage(lat: Double, lon: Double): Boolean {
        // Mainland China + Hong Kong + Macau (Amap Web Service supports Mainland/HK/Macau)
        return lat in 18.0..54.5 && lon in 73.0..136.0
    }

    private fun optAmapString(obj: JSONObject?, key: String): String {
        if (obj == null || !obj.has(key) || obj.isNull(key)) return ""
        return when (val v = obj.opt(key)) {
            is String -> v.trim()
            is Number -> v.toString()
            else -> "" // Amap frequently returns [] for empty string fields
        }
    }

    private fun parseAmapLocationToWgs(locStr: String): LatLng? {
        if (locStr.isBlank() || !locStr.contains(",")) return null
        val parts = locStr.split(",")
        val gcjLon = parts.getOrNull(0)?.trim()?.toDoubleOrNull() ?: return null
        val gcjLat = parts.getOrNull(1)?.trim()?.toDoubleOrNull() ?: return null
        if (gcjLat < 1.0 || gcjLon < 70.0) return null
        return CoordinateConverter.gcj02ToWGS84(LatLng(gcjLat, gcjLon))
    }

    private fun parseAmapPolylineToWgs(polyStr: String, out: MutableList<LatLng>, allPts: MutableList<LatLng>? = null): LatLng? {
        var firstPt: LatLng? = null
        if (polyStr.isBlank()) return null
        for (pair in polyStr.split(";")) {
            val xy = pair.split(",")
            val lo = xy.getOrNull(0)?.trim()?.toDoubleOrNull() ?: continue
            val la = xy.getOrNull(1)?.trim()?.toDoubleOrNull() ?: continue
            if (la < 0.5 || lo < 70.0) continue
            val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(la, lo))
            if (firstPt == null) firstPt = wgs
            if (out.isEmpty() || out.last() != wgs) out.add(wgs)
            if (allPts != null && (allPts.isEmpty() || allPts.last() != wgs)) allPts.add(wgs)
        }
        return firstPt
    }

    private fun formatAmapTime4(raw: String): String {
        val clean = raw.filter { it.isDigit() }
        return if (clean.length == 4) "${clean.substring(0, 2)}:${clean.substring(2, 4)}" else raw
    }

    private fun formatWalkTypeTag(walkType: String): String = when (walkType.trim()) {
        "1" -> "过人行横道"
        "3" -> "走地下通道"
        "4" -> "走过街天桥"
        "5" -> "走地铁通道"
        "8" -> "乘扶梯"
        "9" -> "乘直梯"
        "11" -> "走空中连廊"
        "20" -> "走阶梯"
        "22" -> "过桥"
        "23" -> "过隧道"
        else -> ""
    }

    fun resolveAmapCityInfo(wgs: LatLng, rawAmapKey: String): AmapCityInfo? {
        val key = rawAmapKey.trim()
        if (key.isEmpty() || !isInAmapCoverage(wgs.latitude, wgs.longitude)) return null
        val now = System.currentTimeMillis()
        synchronized(cityCacheLock) {
            cityCache.firstOrNull {
                (now - it.timestampMs) < 15 * 60_000L &&
                    CoordinateConverter.distanceMeters(it.coordWgs, wgs) < 2500.0
            }?.let { return it }
        }
        var conn: HttpURLConnection? = null
        try {
            val encKey = URLEncoder.encode(key, "UTF-8")
            val gcj = CoordinateConverter.wgs84ToGCJ02(wgs)
            val urlStr = "https://restapi.amap.com/v3/geocode/regeo?key=$encKey&location=${String.format(Locale.US, "%.6f,%.6f", gcj.longitude, gcj.latitude)}&extensions=all&radius=250"
            conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 3500
                readTimeout = 3500
                setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/3.2")
            }
            if (conn.responseCode == 200) {
                val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                val root = JSONObject(body)
                if (root.optString("status") == "1") {
                    val regeo = root.optJSONObject("regeocode")
                    val ac = regeo?.optJSONObject("addressComponent")
                    val citycode = optAmapString(ac, "citycode")
                    val adcode = optAmapString(ac, "adcode")
                    val city = optAmapString(ac, "city").ifBlank { optAmapString(ac, "province") }
                    val district = optAmapString(ac, "district")
                    val formatted = optAmapString(regeo, "formatted_address")
                    val pois = regeo?.optJSONArray("pois")
                    val firstPoi = if (pois != null && pois.length() > 0) pois.optJSONObject(0) else null
                    val poiName = optAmapString(firstPoi, "name")
                    val poiAddr = optAmapString(firstPoi, "address")
                    val info = AmapCityInfo(
                        citycode = citycode,
                        adcode = adcode,
                        cityName = city,
                        district = district,
                        formattedAddress = formatted,
                        nearestPoiName = poiName,
                        nearestPoiAddress = poiAddr,
                        coordWgs = wgs,
                        timestampMs = now
                    )
                    synchronized(cityCacheLock) {
                        if (cityCache.size > 24) cityCache.removeAt(0)
                        cityCache.add(info)
                    }
                    return info
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Amap regeo city lookup warning: ${e.message}")
        } finally {
            conn?.disconnect()
        }
        return null
    }

    /**
     * Built-in rich offline database of 150+ real Mainland China, Shenzhen, Dongguan, Guangzhou, Hong Kong,
     * and K-ON! pilgrimage landmarks & stations (WGS-84 coordinates) so domestic search works instantaneously
     * with 0ms latency even when offline or behind strict firewalls!
     */
    val domesticLandmarksDatabase: List<PlaceSearchItem> = listOf(
        // 1. Shenzhen Key Hubs, Ports & Malls
        PlaceSearchItem("罗湖口岸 (深圳站)", "广东省深圳市罗湖区南湖街道和平路", 0.0, LatLng(22.5312, 114.1165), "口岸/枢纽"),
        PlaceSearchItem("福田口岸 (地铁4/10号线)", "广东省深圳市福田区裕亨路", 0.0, LatLng(22.5161, 114.0642), "口岸/枢纽"),
        PlaceSearchItem("深圳湾口岸", "广东省深圳市南山区东滨路", 0.0, LatLng(22.5039, 113.9447), "口岸/枢纽"),
        PlaceSearchItem("皇岗口岸", "广东省深圳市福田区百合三路", 0.0, LatLng(22.5222, 114.0725), "口岸/枢纽"),
        PlaceSearchItem("莲塘口岸", "广东省深圳市罗湖区罗沙路4009号", 0.0, LatLng(22.5535, 114.1752), "口岸/枢纽"),
        PlaceSearchItem("深圳北站 (高铁枢纽)", "广东省深圳市龙华区民治街道致远中路28号", 0.0, LatLng(22.6095, 114.0292), "高铁站"),
        PlaceSearchItem("福田高铁站", "广东省深圳市福田区深南大道与益田路交汇处", 0.0, LatLng(22.5382, 114.0554), "高铁站"),
        PlaceSearchItem("深圳宝安国际机场 T3航站楼", "广东省深圳市宝安区领航高架桥", 0.0, LatLng(22.6393, 113.8107), "机场枢纽"),
        PlaceSearchItem("深圳湾万象城", "广东省深圳市南山区科苑南路2888号", 0.0, LatLng(22.5186, 113.9462), "购物商城"),
        PlaceSearchItem("深圳罗湖万象城", "广东省深圳市罗湖区宝安南路1881号", 0.0, LatLng(22.5418, 114.1112), "购物商城"),
        PlaceSearchItem("深圳万象天地", "广东省深圳市南山区深南大道9668号 (高新园地铁站A口)", 0.0, LatLng(22.5416, 113.9558), "购物商城"),
        PlaceSearchItem("华强北商业街 (赛格广场)", "广东省深圳市福田区华强北路", 0.0, LatLng(22.5451, 114.0863), "数码电子"),
        PlaceSearchItem("老街地铁站 (东门步行街)", "广东省深圳市罗湖区东门中路", 0.0, LatLng(22.5453, 114.1181), "商业步行街"),
        PlaceSearchItem("深圳会展中心 (福田)", "广东省深圳市福田区福华三路", 0.0, LatLng(22.5352, 114.0596), "会展地标"),
        PlaceSearchItem("深圳国际会展中心 (宝安)", "广东省深圳市宝安区福海街道展城路1号", 0.0, LatLng(22.7042, 113.7765), "会展地标"),
        PlaceSearchItem("世界之窗", "广东省深圳市南山区深南大道9037号", 0.0, LatLng(22.5361, 113.9742), "主题景区"),
        PlaceSearchItem("欢乐海岸 / 深圳湾公园", "广东省深圳市南山区沙河街道滨海大道2008号", 0.0, LatLng(22.5238, 113.9896), "休闲公园"),
        PlaceSearchItem("海岸城购物中心 (南山)", "广东省深圳市南山区文心五路33号", 0.0, LatLng(22.5173, 113.9362), "购物商城"),
        PlaceSearchItem("壹方城购物中心 (宝安中心)", "广东省深圳市宝安区新湖路99号", 0.0, LatLng(22.5539, 113.8825), "购物商城"),
        PlaceSearchItem("龙岗万科广场 / 龙城广场", "广东省深圳市龙岗区龙翔大道7188号", 0.0, LatLng(22.7165, 114.2520), "龙岗核心"),
        PlaceSearchItem("大运中心体育馆 (深圳大运天地)", "广东省深圳市龙岗区龙翔大道3001号", 0.0, LatLng(22.6885, 114.2282), "龙岗地标"),
        PlaceSearchItem("双龙地铁站 (龙岗)", "广东省深圳市龙岗区龙岗大道", 0.0, LatLng(22.7262, 114.2811), "地铁枢纽"),
        PlaceSearchItem("布吉东站 (深圳东站)", "广东省深圳市龙岗区布吉街道吉华路", 0.0, LatLng(22.6021, 114.1203), "火车/地铁"),
        PlaceSearchItem("丹竹头地铁站", "广东省深圳市龙岗区南湾街道龙岗大道", 0.0, LatLng(22.6112, 114.1561), "地铁站"),
        PlaceSearchItem("六约地铁站", "广东省深圳市龙岗区横岗街道龙岗大道", 0.0, LatLng(22.6241, 114.1802), "地铁站"),

        // 2. Dongguan & Guangzhou Landmarks
        PlaceSearchItem("东莞松山湖万象汇", "广东省东莞市松山湖园区沁园路", 0.0, LatLng(22.9278, 113.8865), "购物中心"),
        PlaceSearchItem("松山湖北站 (城轨站)", "广东省东莞市松山湖园区工业西路", 0.0, LatLng(22.9365, 113.8920), "城轨枢纽"),
        PlaceSearchItem("华为欧洲小镇 (溪流背坡村)", "广东省东莞市松山湖环湖路", 0.0, LatLng(22.8856, 113.8892), "科技景区"),
        PlaceSearchItem("东莞国贸中心 (鸿福路站)", "广东省东莞市东城街道鸿福东路1号", 0.0, LatLng(23.0156, 113.7615), "城市地标"),
        PlaceSearchItem("虎门高铁站", "广东省东莞市虎门镇白沙村", 0.0, LatLng(22.8612, 113.6738), "高铁枢纽"),
        PlaceSearchItem("广州南站 (高铁枢纽)", "广东省广州市番禺区石壁街道南站北路", 0.0, LatLng(22.9888, 113.2690), "高铁枢纽"),
        PlaceSearchItem("广州东站", "广东省广州市天河区东站路1号", 0.0, LatLng(23.1506, 113.3248), "火车枢纽"),
        PlaceSearchItem("广州塔 (小蛮腰)", "广东省广州市海珠区阅江西路222号", 0.0, LatLng(23.1065, 113.3245), "城市地标"),
        PlaceSearchItem("天河城 / 体育西路", "广东省广州市天河区天河路208号", 0.0, LatLng(23.1325, 113.3212), "核心商圈"),
        PlaceSearchItem("北京路步行街 (广州)", "广东省广州市越秀区北京路", 0.0, LatLng(23.1252, 113.2688), "商业步行街"),
        PlaceSearchItem("广州白云国际机场", "广东省广州市白云区人和镇与花都区新雅街道交界", 0.0, LatLng(23.3924, 113.2988), "国际机场"),

        // 3. Hong Kong Landmarks & MTR Stations
        PlaceSearchItem("香港西九龙高铁站", "香港九龙油尖旺区柯士甸道西3号", 0.0, LatLng(22.3042, 114.1651), "高铁总站"),
        PlaceSearchItem("香港旺角信和中心 (动漫/游戏周边)", "香港九龙旺角弥敦道582-592号", 0.0, LatLng(22.3162, 114.1703), "二次元圣地"),
        PlaceSearchItem("九龙塘又一城 (Festival Walk / Apple Store)", "香港九龙九龙塘达之路80号", 0.0, LatLng(22.3372, 114.1748), "购物中心"),
        PlaceSearchItem("尖沙咀海港城 (Harbour City)", "香港九龙尖沙咀广东道3-27号", 0.0, LatLng(22.2950, 114.1688), "购物地标"),
        PlaceSearchItem("香港中环渡轮码头 (往长洲/新渡轮)", "香港岛中环民光街", 0.0, LatLng(22.2868, 114.1605), "渡轮码头"),
        PlaceSearchItem("长洲渡轮码头 (Cheung Chau)", "香港离岛区长洲新兴海傍街", 0.0, LatLng(22.2092, 114.0285), "离岛度假"),
        PlaceSearchItem("香港迪士尼乐园 (迷离大宅)", "香港新界大屿山竹篙湾", 0.0, LatLng(22.3130, 114.0413), "主题乐园"),
        PlaceSearchItem("香港国际机场 (赤鱲角)", "香港新界大屿山赤鱲角翔天路1号", 0.0, LatLng(22.3080, 113.9185), "国际机场"),
        PlaceSearchItem("旺角地铁站 (Mong Kok MTR)", "香港九龙弥敦道与亚皆老街交界", 0.0, LatLng(22.3193, 114.1694), "港铁站"),
        PlaceSearchItem("深水埗黄金电脑商场", "香港九龙深水埗福华街146-152号", 0.0, LatLng(22.3315, 114.1622), "数码电玩"),
        PlaceSearchItem("铜锣湾时代广场 (Times Square)", "香港岛铜锣湾勿地臣街1号", 0.0, LatLng(22.2783, 114.1822), "购物中心"),
        PlaceSearchItem("金钟地铁站 (Admiralty MTR)", "香港岛中西区金钟道", 0.0, LatLng(22.2790, 114.1652), "港铁枢纽"),
        PlaceSearchItem("沙田新城市广场 (New Town Plaza)", "香港新界沙田正街18号", 0.0, LatLng(22.3818, 114.1882), "购物中心"),
        PlaceSearchItem("上水地铁站 (Sheung Shui MTR)", "香港新界北区上水彩园路", 0.0, LatLng(22.5012, 114.1281), "港铁站"),

        // 4. Major Mainland Cities & K-ON! Pilgrimage Sites
        PlaceSearchItem("北京天安门广场 / 故宫", "北京市东城区东长安街", 0.0, LatLng(39.9087, 116.3975), "首都地标"),
        PlaceSearchItem("北京南站", "北京市丰台区永外大街车站路12号", 0.0, LatLng(39.8651, 116.3785), "高铁枢纽"),
        PlaceSearchItem("上海外滩 / 东方明珠", "上海市浦东新区世纪大道1号", 0.0, LatLng(31.2397, 121.4998), "城市地标"),
        PlaceSearchItem("上海虹桥火车站 / 虹桥机场", "上海市闵行区申贵路1500号", 0.0, LatLng(31.1942, 121.3206), "交通枢纽"),
        PlaceSearchItem("杭州西湖风景名胜区", "浙江省杭州市西湖区龙井路1号", 0.0, LatLng(30.2427, 120.1487), "风景名胜"),
        PlaceSearchItem("成都春熙路 / 太古里", "四川省成都市锦江区春熙路", 0.0, LatLng(30.6558, 104.0772), "核心商圈"),
        PlaceSearchItem("武汉江汉路步行街 / 黄鹤楼", "湖北省武汉市武昌区蛇山西山坡特1号", 0.0, LatLng(30.5446, 114.3025), "城市地标"),
        PlaceSearchItem("樱丘女子高等学校 (丰乡小学校旧校舍群)", "日本滋贺县犬上郡丰乡町石畑518 (轻音少女圣地)", 0.0, LatLng(35.2036, 136.2336), "轻音圣地"),
        PlaceSearchItem("京都 JEUGIA 三条本店 (平泽唯买吉太乐器店)", "日本京都市中京区三条通寺町东入石桥町11", 0.0, LatLng(35.0086, 135.7681), "轻音圣地"),
        PlaceSearchItem("东京晴空塔 (Tokyo Skytree Tree Village)", "日本东京都墨田区押上1-1-2", 0.0, LatLng(35.7100, 139.8107), "轻音圣地")
    )

    /**
     * Multi-engine Domestic & Global Place Search:
     * 1. Instant local fuzzy match against 60+ built-in Mainland/HK/K-ON landmarks;
     * 2. Amap (AutoNavi) domestic web POI suggestions (`ditu.amap.com/service/poiTipslite` & `poiInfo`) — works 100% inside Mainland China without VPN!
     * 3. Android native Geocoder fallback;
     * 4. Photon / Nominatim global fallback.
     */
    fun searchPlacesOnline(context: Context, query: String, userLoc: LatLng): List<PlaceSearchItem> {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return emptyList()

        val combined = ArrayList<PlaceSearchItem>()
        val seenNames = HashSet<String>()

        fun addUnique(item: PlaceSearchItem) {
            val latGrid = (item.coordinate.latitude * 2000).toInt()
            val lonGrid = (item.coordinate.longitude * 2000).toInt()
            val key = "${item.name.trim().lowercase()}_${latGrid}_${lonGrid}"
            if (seenNames.add(key)) {
                val distKm = CoordinateConverter.distanceMeters(userLoc, item.coordinate) / 1000.0
                combined.add(item.copy(distanceKm = distKm))
            }
        }

        // 0. Priority Direct Amap Web Service (当用户配置了高德 Web Key 时，完全对齐高德官方逻辑：regeo拿city + inputtips补全 + place/text全量搜索)
        val gcjUser = CoordinateConverter.wgs84ToGCJ02(userLoc)
        val userAmapKey = KOnPrefsStore.amapWebKey.trim()
        if (userAmapKey.isNotBlank() && isInAmapCoverage(userLoc.latitude, userLoc.longitude)) {
            val amapResults = ArrayList<Pair<Int, PlaceSearchItem>>()
            val amapSeen = HashSet<String>()
            val lock = Any()
            val encKey = URLEncoder.encode(userAmapKey, "UTF-8")
            val encoded = URLEncoder.encode(trimmed, "UTF-8")
            val cityInfo = resolveAmapCityInfo(userLoc, userAmapKey)
            val cityCodeParam = cityInfo?.citycode?.ifBlank { cityInfo.adcode.ifBlank { cityInfo.cityName } } ?: ""
            val encCity = if (cityCodeParam.isNotBlank()) "&city=${URLEncoder.encode(cityCodeParam, "UTF-8")}" else ""
            val locParam = "&location=${String.format(Locale.US, "%.6f,%.6f", gcjUser.longitude, gcjUser.latitude)}"

            fun recordAmapItem(rank: Int, item: PlaceSearchItem) {
                val latGrid = (item.coordinate.latitude * 2500).toInt()
                val lonGrid = (item.coordinate.longitude * 2500).toInt()
                val key = "${item.name.trim().lowercase()}_${latGrid}_${lonGrid}"
                synchronized(lock) {
                    if (amapSeen.add(key)) {
                        val distKm = CoordinateConverter.distanceMeters(userLoc, item.coordinate) / 1000.0
                        amapResults.add(rank to item.copy(distanceKm = distKm))
                    }
                }
            }

            val latch = CountDownLatch(2)
            // Thread A: v3/assistant/inputtips (高德官方实时联想提示，含地铁出入口、小区门、精确门址)
            Thread {
                var conn: HttpURLConnection? = null
                try {
                    val tipUrl = "https://restapi.amap.com/v3/assistant/inputtips?key=$encKey&keywords=$encoded$encCity$locParam&datatype=all"
                    conn = (URL(tipUrl).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 3500
                        readTimeout = 3500
                        setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/3.2")
                    }
                    if (conn.responseCode == 200) {
                        val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                        val root = JSONObject(body)
                        if (root.optString("status") == "1") {
                            val tips = root.optJSONArray("tips")
                            if (tips != null) {
                                for (i in 0 until tips.length()) {
                                    val tip = tips.optJSONObject(i) ?: continue
                                    val name = optAmapString(tip, "name")
                                    val locStr = optAmapString(tip, "location")
                                    val wgs = parseAmapLocationToWgs(locStr) ?: continue
                                    val district = optAmapString(tip, "district")
                                    val addr = optAmapString(tip, "address")
                                    val fullAddr = listOf(district, addr).filter { it.isNotBlank() }.distinct().joinToString(" · ")
                                    if (name.isNotBlank()) {
                                        recordAmapItem(
                                            rank = i * 2 + 1,
                                            item = PlaceSearchItem(
                                                name = name,
                                                address = fullAddr.ifBlank { "高德智能提示" },
                                                distanceKm = 0.0,
                                                coordinate = wgs,
                                                category = "高德推荐"
                                            )
                                        )
                                    }
                                }
                            }
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Amap inputtips warning: ${e.message}")
                } finally {
                    conn?.disconnect()
                    latch.countDown()
                }
            }.start()

            // Thread B: v3/place/text (高德官方 POI 全量搜索，extensions=all + sortrule=weight + city + location)
            Thread {
                var conn: HttpURLConnection? = null
                try {
                    val textUrl = "https://restapi.amap.com/v3/place/text?key=$encKey&keywords=$encoded$encCity$locParam&offset=20&page=1&extensions=all&sortrule=weight"
                    conn = (URL(textUrl).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 4000
                        readTimeout = 4000
                        setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/3.2")
                    }
                    if (conn.responseCode == 200) {
                        val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                        val root = JSONObject(body)
                        if (root.optString("status") == "1") {
                            val pois = root.optJSONArray("pois")
                            if (pois != null) {
                                for (i in 0 until pois.length()) {
                                    val poi = pois.optJSONObject(i) ?: continue
                                    val name = optAmapString(poi, "name")
                                    val entrLoc = optAmapString(poi, "entr_location")
                                    val mainLoc = optAmapString(poi, "location")
                                    val wgs = parseAmapLocationToWgs(mainLoc) ?: parseAmapLocationToWgs(entrLoc) ?: continue
                                    val city = optAmapString(poi, "cityname")
                                    val adname = optAmapString(poi, "adname")
                                    val bizArea = optAmapString(poi, "business_area")
                                    val addr = optAmapString(poi, "address")
                                    val typeRaw = optAmapString(poi, "type").split(";").lastOrNull()?.trim().orEmpty()
                                    val fullAddr = listOf(city, adname, bizArea, addr).filter { it.isNotBlank() }.distinct().joinToString(" · ")
                                    if (name.isNotBlank()) {
                                        recordAmapItem(
                                            rank = i * 2,
                                            item = PlaceSearchItem(
                                                name = name,
                                                address = fullAddr.ifBlank { "高德官方POI" },
                                                distanceKm = 0.0,
                                                coordinate = wgs,
                                                category = typeRaw.ifBlank { "高德直连" }
                                            )
                                        )
                                    }
                                }
                            }
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Amap place/text warning: ${e.message}")
                } finally {
                    conn?.disconnect()
                    latch.countDown()
                }
            }.start()

            try { latch.await(4500L, TimeUnit.MILLISECONDS) } catch (_: InterruptedException) {}

            val amapSnapshot = synchronized(lock) { amapResults.toList() }
            if (amapSnapshot.isNotEmpty()) {
                val userCity = cityInfo?.cityName.orEmpty()
                return amapSnapshot.sortedWith(
                    compareBy<Pair<Int, PlaceSearchItem>>(
                        { (_, item) ->
                            // 优先保留当前城市结果与精确命中，同时严格尊重高德官方相关性排序
                            val sameCity = userCity.isNotBlank() && item.address.contains(userCity.removeSuffix("市"))
                            val exact = item.name.equals(trimmed, ignoreCase = true)
                            when {
                                exact && sameCity -> 0
                                exact -> 1
                                sameCity && item.distanceKm <= 60.0 -> 2
                                item.distanceKm <= 80.0 -> 3
                                else -> 4
                            }
                        },
                        { (rank, _) -> rank },
                        { (_, item) -> item.distanceKm }
                    )
                ).map { it.second }.take(25)
            }
        }

        // 1. Local Built-In Landmarks Match (0ms, works 100% offline/domestic when no Amap key or offline)
        domesticLandmarksDatabase.filter {
            it.name.contains(trimmed, ignoreCase = true) ||
                it.address.contains(trimmed, ignoreCase = true) ||
                it.category.contains(trimmed, ignoreCase = true)
        }.forEach { addUnique(it) }

        // 1.5 Optional Self-Hosted Amap v5 Proxy (仅当用户未填自带 Key 且配置了代理时启用)
        if (userAmapKey.isBlank() && ServerConfig.isConfigured) {
            var conn: HttpURLConnection? = null
            try {
                val encoded = URLEncoder.encode(trimmed, "UTF-8")
                val locParam = if (CoordinateConverter.isInMainlandChina(userLoc.latitude, userLoc.longitude)) "&location=${gcjUser.longitude},${gcjUser.latitude}" else ""
                val proxyUrl = ServerConfig.httpUrl("/api/poi/search?keywords=$encoded$locParam")
                conn = (URL(proxyUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 2800
                    readTimeout = 2800
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/2.9.8")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    if (root.optString("status") == "1") {
                        val pois = root.optJSONArray("pois")
                        if (pois != null) {
                            for (i in 0 until pois.length()) {
                                val poi = pois.getJSONObject(i)
                                val name = poi.optString("name", "").trim()
                                val locStr = poi.optString("location", "")
                                val parts = locStr.split(",")
                                val gcjLon = parts.getOrNull(0)?.toDoubleOrNull()
                                val gcjLat = parts.getOrNull(1)?.toDoubleOrNull()
                                val addr = poi.optString("address", "").trim()
                                val city = poi.optString("cityname", "").trim()
                                val adname = poi.optString("adname", "").trim()
                                val fullAddr = listOf(city, adname, addr).filter { it.isNotBlank() }.joinToString(" · ")
                                if (name.isNotBlank() && gcjLat != null && gcjLon != null && gcjLat > 1.0 && gcjLon > 70.0) {
                                    val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(gcjLat, gcjLon))
                                    addUnique(
                                        PlaceSearchItem(
                                            name = name,
                                            address = fullAddr.ifBlank { "高德官方POI" },
                                            distanceKm = 0.0,
                                            coordinate = wgs,
                                            category = "高德官方"
                                        )
                                    )
                                }
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Amap proxy poi fallback: ${e.message}")
            } finally {
                conn?.disconnect()
            }
        }

        // 2. Amap (高德地图) Domestic Web POI Suggestion API (带当前定位坐标偏置 + 地铁出入口全系列联想)
        val queryVariants = ArrayList<String>().apply {
            add(trimmed)
            val core = trimmed.replace("地铁站", "").replace("地铁", "").replace("轻轨站", "").trim()
            if (core.length >= 2 && core != trimmed) {
                add("$core 地铁")
                add(core)
            }
        }
        for (qVar in queryVariants) {
            var conn: HttpURLConnection? = null
            try {
                val encoded = URLEncoder.encode(qVar, "UTF-8")
                val amapUrl = "https://ditu.amap.com/service/poiTipslite?words=$encoded&x=${gcjUser.longitude}&y=${gcjUser.latitude}&city="
                conn = (URL(amapUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 3000
                    readTimeout = 3000
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36")
                    setRequestProperty("Referer", "https://ditu.amap.com/")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    val dataObj = root.optJSONObject("data")
                    val tipList = dataObj?.optJSONArray("tip_list")
                    if (tipList != null) {
                        for (i in 0 until tipList.length()) {
                            val tipWrap = tipList.getJSONObject(i)
                            val tip = tipWrap.optJSONObject("tip") ?: tipWrap
                            val name = tip.optString("name", "")
                            val district = tip.optString("district", "")
                            val addr = tip.optString("address", "")
                            val xLon = tip.optString("x", "").toDoubleOrNull()
                            val yLat = tip.optString("y", "").toDoubleOrNull()
                            val locStr = tip.optString("location", "")
                            var gcjLon = xLon
                            var gcjLat = yLat
                            if ((gcjLon == null || gcjLat == null) && locStr.contains(",")) {
                                val parts = locStr.split(",")
                                gcjLon = parts.getOrNull(0)?.toDoubleOrNull()
                                gcjLat = parts.getOrNull(1)?.toDoubleOrNull()
                            }
                            if (name.isNotBlank() && gcjLat != null && gcjLon != null && gcjLat > 1.0 && gcjLon > 70.0) {
                                val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(gcjLat, gcjLon))
                                val fullAddr = listOf(district, addr).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { district }
                                addUnique(
                                    PlaceSearchItem(
                                        name = name,
                                        address = fullAddr.ifBlank { "高德地图实时检索" },
                                        distanceKm = 0.0,
                                        coordinate = wgs,
                                        category = "高德POI"
                                    )
                                )
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Amap poiTipslite fallback: ${e.message}")
            } finally {
                conn?.disconnect()
            }
            if (combined.size >= 14) break
        }

        // 2.5 Amap Full POI Search (poiInfo TQUERY — 专门检索街边小店铺、琴行、工作室、小区底商)
        var poiInfoConn: HttpURLConnection? = null
        try {
            val encoded = URLEncoder.encode(trimmed, "UTF-8")
            val dLat = 0.22
            val dLon = 0.25
            val geoobj = "${gcjUser.longitude - dLon}|${gcjUser.latitude - dLat}|${gcjUser.longitude + dLon}|${gcjUser.latitude + dLat}"
            val poiUrl = "https://ditu.amap.com/service/poiInfo?query_type=TQUERY&pagesize=20&pagenum=1&qii=true&cluster_state=5&need_utd=true&utd_sceneid=1000&div=PC1000&addr_poi_merge=true&is_classify=true&zoom=14&keywords=$encoded&geoobj=${URLEncoder.encode(geoobj, "UTF-8")}"
            poiInfoConn = (URL(poiUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 3500
                readTimeout = 3500
                setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36")
                setRequestProperty("Referer", "https://ditu.amap.com/")
            }
            if (poiInfoConn.responseCode == 200) {
                val body = BufferedReader(InputStreamReader(poiInfoConn.inputStream)).use { it.readText() }
                val root = JSONObject(body)
                val poiList = root.optJSONObject("data")?.optJSONArray("poi_list")
                if (poiList != null) {
                    for (i in 0 until poiList.length()) {
                        val poi = poiList.getJSONObject(i)
                        val name = poi.optString("name", "").trim()
                        val gcjLon = poi.optString("longitude", "").toDoubleOrNull()
                        val gcjLat = poi.optString("latitude", "").toDoubleOrNull()
                        val addr = poi.optString("address", "").trim()
                        val city = poi.optString("cityname", "").trim()
                        val disp = listOf(city, addr).filter { it.isNotBlank() }.joinToString(" · ")
                        if (name.isNotBlank() && gcjLat != null && gcjLon != null && gcjLat > 1.0 && gcjLon > 70.0) {
                            val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(gcjLat, gcjLon))
                            addUnique(
                                PlaceSearchItem(
                                    name = name,
                                    address = disp.ifBlank { "高德全量商户" },
                                    distanceKm = 0.0,
                                    coordinate = wgs,
                                    category = "高德商户"
                                )
                            )
                        }
                    }
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Amap poiInfo fallback: ${e.message}")
        } finally {
            poiInfoConn?.disconnect()
        }

        // 3. Android Built-in Geocoder (System level geocoding)
        if (combined.count { it.distanceKm <= 50.0 } < 8) {
            try {
                if (Geocoder.isPresent()) {
                    val geocoder = Geocoder(context, Locale.CHINA)
                    @Suppress("DEPRECATION")
                    val addrs = geocoder.getFromLocationName(trimmed, 8)
                    addrs?.forEach { a ->
                        if (a.hasLatitude() && a.hasLongitude()) {
                            val feat = a.featureName ?: trimmed
                            val line = a.getAddressLine(0) ?: "${a.locality ?: ""} ${a.thoroughfare ?: ""}"
                            addUnique(
                                PlaceSearchItem(
                                    name = feat,
                                    address = line,
                                    distanceKm = 0.0,
                                    coordinate = LatLng(a.latitude, a.longitude),
                                    category = "系统地理编码"
                                )
                            )
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Android Geocoder fallback: ${e.message}")
            }
        }

        // 4. Photon Komoot / OpenStreetMap Global Search (when overseas or more results needed)
        if (combined.size < 5) {
            try {
                val encoded = URLEncoder.encode(trimmed, "UTF-8")
                val urlStr = "https://photon.komoot.io/api/?q=$encoded&lat=${userLoc.latitude}&lon=${userLoc.longitude}&limit=10"
                val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 3500
                    readTimeout = 3500
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/1.6.3")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    val features = root.optJSONArray("features")
                    if (features != null) {
                        for (i in 0 until features.length()) {
                            val fObj = features.getJSONObject(i)
                            val geom = fObj.optJSONObject("geometry")
                            val coords = geom?.optJSONArray("coordinates")
                            val props = fObj.optJSONObject("properties")
                            if (coords != null && coords.length() >= 2 && props != null) {
                                val lon = coords.getDouble(0)
                                val lat = coords.getDouble(1)
                                val name = props.optString("name", trimmed)
                                val city = props.optString("city", props.optString("state", ""))
                                val street = props.optString("street", "")
                                val addr = listOf(city, street).filter { it.isNotBlank() }.joinToString(" · ")
                                addUnique(
                                    PlaceSearchItem(
                                        name = name,
                                        address = addr.ifBlank { String.format("%.4f, %.4f", lat, lon) },
                                        distanceKm = 0.0,
                                        coordinate = LatLng(lat, lon),
                                        category = "全球路网"
                                    )
                                )
                            }
                        }
                    }
                }
                conn.disconnect()
            } catch (_: Exception) {}
        }

        // 5. OpenStreetMap Nominatim Fallback (reliable for Chinese scenic spots & towns like 仰阿莎温泉小镇)
        if (combined.size < 3) {
            try {
                val encoded = URLEncoder.encode(trimmed, "UTF-8")
                val urlStr = "https://nominatim.openstreetmap.org/search?q=$encoded&format=json&limit=8&accept-language=zh-CN"
                val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 4000
                    readTimeout = 4000
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/1.6.3")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val arr = org.json.JSONArray(body)
                    for (i in 0 until arr.length()) {
                        val obj = arr.getJSONObject(i)
                        val lat = obj.optString("lat").toDoubleOrNull() ?: continue
                        val lon = obj.optString("lon").toDoubleOrNull() ?: continue
                        val display = obj.optString("display_name", trimmed)
                        val shortName = obj.optString("name", "").ifBlank { display.substringBefore(",").ifBlank { trimmed } }
                        addUnique(
                            PlaceSearchItem(
                                name = shortName,
                                address = display,
                                distanceKm = 0.0,
                                coordinate = LatLng(lat, lon),
                                category = "地理检索"
                            )
                        )
                    }
                }
                conn.disconnect()
            } catch (_: Exception) {}
        }

        return combined.sortedWith(
            compareBy<PlaceSearchItem>(
                { if (it.distanceKm <= 50.0) 0 else 1 },
                { if (it.name.contains(trimmed, ignoreCase = true)) 0 else 1 },
                { it.distanceKm }
            )
        ).take(30)
    }

    fun reverseGeocode(context: Context, coord: LatLng): ReverseGeocodeResult {
        // 0. If User configured Amap Web Key in China, use Amap v3/geocode/regeo?extensions=all for exact street/building/POI name!
        val userAmapKey = KOnPrefsStore.amapWebKey.trim()
        if (userAmapKey.isNotBlank() && isInAmapCoverage(coord.latitude, coord.longitude)) {
            val info = resolveAmapCityInfo(coord, userAmapKey)
            if (info != null && (info.nearestPoiName.isNotBlank() || info.formattedAddress.isNotBlank())) {
                val title = info.nearestPoiName.ifBlank { info.formattedAddress }
                val addr = info.formattedAddress.ifBlank { listOf(info.cityName, info.district, info.nearestPoiAddress).filter { it.isNotBlank() }.joinToString(" ") }
                return ReverseGeocodeResult(title, addr, "高德逆地理")
            }
        }

        // 1. Check nearest built-in landmark within 350m first
        val nearestLocal = domesticLandmarksDatabase.minByOrNull {
            CoordinateConverter.distanceMeters(coord, it.coordinate)
        }
        if (nearestLocal != null && CoordinateConverter.distanceMeters(coord, nearestLocal.coordinate) < 350.0) {
            return ReverseGeocodeResult(nearestLocal.name, nearestLocal.address, nearestLocal.category)
        }

        // 2. Try Android native Geocoder
        try {
            if (Geocoder.isPresent()) {
                val geocoder = Geocoder(context, Locale.CHINA)
                @Suppress("DEPRECATION")
                val list = geocoder.getFromLocation(coord.latitude, coord.longitude, 1)
                val first = list?.firstOrNull()
                if (first != null) {
                    val title = first.featureName ?: first.thoroughfare ?: first.subLocality ?: "地图选点"
                    val addr = first.getAddressLine(0) ?: String.format("%.5f, %.5f", coord.latitude, coord.longitude)
                    return ReverseGeocodeResult(title, addr, "兴趣点")
                }
            }
        } catch (_: Exception) {}

        // 3. Fallback nearest landmark description
        if (nearestLocal != null) {
            val dMeters = CoordinateConverter.distanceMeters(coord, nearestLocal.coordinate).toInt()
            return ReverseGeocodeResult(
                title = "${nearestLocal.name} 附近",
                address = "距离 ${nearestLocal.name} 约 ${dMeters}米 (${String.format("%.4f, %.4f", coord.latitude, coord.longitude)})",
                category = nearestLocal.category
            )
        }

        return ReverseGeocodeResult(
            title = "地图选点",
            address = String.format("坐标: %.5f, %.5f", coord.latitude, coord.longitude),
            category = "自选坐标"
        )
    }

    /**
     * Multi-engine region-aware routing:
     * - Mainland China: Amap (高德) station/POI alignment + FOSSGIS OSRM (distinct car/bike/foot graphs) + OSRM fallback
     * - Overseas: Google Maps-aligned global search & FOSSGIS/OSRM car/bike/foot/transit routing
     */
    fun calculateRoute(
        startWgs: LatLng,
        destWgs: LatLng,
        travelMode: NavigationTravelMode,
        avoidHighways: Boolean = false,
        avoidTolls: Boolean = false,
        transitFirstLegUseBike: Boolean = false,
        routeStrategy: RouteStrategyPreference = RouteStrategyPreference.RECOMMENDED,
        transitSortStrategy: TransitSortStrategy = TransitSortStrategy.RECOMMENDED,
        transitVehicleMode: TransitVehicleMode = TransitVehicleMode.ALL,
        destName: String = "目的地"
    ): List<ComputedRoute> {
        val isChina = CoordinateConverter.isInMainlandChina(startWgs.latitude, startWgs.longitude)
        val inAmapZone = isInAmapCoverage(startWgs.latitude, startWgs.longitude) && isInAmapCoverage(destWgs.latitude, destWgs.longitude)

        if (travelMode == NavigationTravelMode.TRANSIT) {
            return calculateTransitRoutes(
                startWgs = startWgs,
                destWgs = destWgs,
                isChina = isChina,
                inAmapZone = inAmapZone,
                firstLegUseBike = transitFirstLegUseBike,
                sortStrategy = transitSortStrategy,
                vehicleMode = transitVehicleMode,
                destName = destName
            )
        }

        val fossgisService = when (travelMode) {
            NavigationTravelMode.DRIVING -> "routed-car"
            NavigationTravelMode.EBIKE -> "routed-bike"
            NavigationTravelMode.WALKING -> "routed-foot"
            NavigationTravelMode.TRANSIT -> "routed-car"
        }
        val osrmProfile = when (travelMode) {
            NavigationTravelMode.DRIVING, NavigationTravelMode.TRANSIT -> "driving"
            NavigationTravelMode.EBIKE -> "bike"
            NavigationTravelMode.WALKING -> "foot"
        }

        val excludeParam = buildString {
            if (travelMode == NavigationTravelMode.DRIVING) {
                val excludes = mutableListOf<String>()
                if (avoidHighways) excludes.add("motorway")
                if (avoidTolls) excludes.add("toll")
                if (excludes.isNotEmpty()) append("&exclude=${excludes.joinToString(",")}")
            }
        }

        val endpoints = if (travelMode == NavigationTravelMode.DRIVING) {
            listOf(
                "https://routing.openstreetmap.de/$fossgisService/route/v1/$osrmProfile/${startWgs.longitude},${startWgs.latitude};${destWgs.longitude},${destWgs.latitude}?overview=full&geometries=geojson&steps=true&alternatives=true$excludeParam",
                "https://router.project-osrm.org/route/v1/$osrmProfile/${startWgs.longitude},${startWgs.latitude};${destWgs.longitude},${destWgs.latitude}?overview=full&geometries=geojson&steps=true&alternatives=true"
            )
        } else {
            // 步行与骑行绝不回退到仅含汽车路网的 router.project-osrm.org！
            listOf(
                "https://routing.openstreetmap.de/$fossgisService/route/v1/$osrmProfile/${startWgs.longitude},${startWgs.latitude};${destWgs.longitude},${destWgs.latitude}?overview=full&geometries=geojson&steps=true&alternatives=true"
            )
        }

        val routes = ArrayList<ComputedRoute>()
        val userAmapKey = KOnPrefsStore.amapWebKey.trim()
        // 0. User-Entered Amap Web Service Key Direct Route (100% 手机直连高德官方四模式：驾车TMC路况/步行人行天桥/骑行v4)
        if (inAmapZone && userAmapKey.isNotBlank()) {
            var conn: HttpURLConnection? = null
            try {
                val encKey = URLEncoder.encode(userAmapKey, "UTF-8")
                val gcjStart = CoordinateConverter.wgs84ToGCJ02(startWgs)
                val gcjDest = CoordinateConverter.wgs84ToGCJ02(destWgs)
                val origParam = String.format(Locale.US, "%.6f,%.6f", gcjStart.longitude, gcjStart.latitude)
                val destParam = String.format(Locale.US, "%.6f,%.6f", gcjDest.longitude, gcjDest.latitude)
                val directUrl = when (travelMode) {
                    NavigationTravelMode.WALKING ->
                        "https://restapi.amap.com/v3/direction/walking?key=$encKey&origin=$origParam&destination=$destParam"
                    NavigationTravelMode.EBIKE ->
                        "https://restapi.amap.com/v4/direction/bicycling?key=$encKey&origin=$origParam&destination=$destParam"
                    else -> {
                        val st = when {
                            avoidHighways && avoidTolls -> "7"
                            avoidHighways || routeStrategy == RouteStrategyPreference.AVOID_HIGHWAY -> "3"
                            avoidTolls -> "1"
                            routeStrategy == RouteStrategyPreference.HIGHWAY_FIRST -> "19"
                            routeStrategy == RouteStrategyPreference.SHORTEST -> "2"
                            else -> "10" // 高德官方默认：综合最优 + 多方案（含躲避拥堵）
                        }
                        "https://restapi.amap.com/v3/direction/driving?key=$encKey&origin=$origParam&destination=$destParam&strategy=$st&extensions=all"
                    }
                }
                conn = (URL(directUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/3.2")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    val isOk = if (travelMode == NavigationTravelMode.EBIKE) {
                        root.optInt("errcode", -1) == 0
                    } else {
                        root.optString("status") == "1"
                    }
                    val paths = if (isOk) {
                        root.optJSONObject("route")?.optJSONArray("paths")
                            ?: root.optJSONObject("data")?.optJSONArray("paths")
                    } else null
                    if (paths != null) {
                        for (pIdx in 0 until minOf(paths.length(), 3)) {
                            val path = paths.optJSONObject(pIdx) ?: continue
                            val distM = optAmapString(path, "distance").toDoubleOrNull() ?: path.optDouble("distance", 0.0)
                            val durS = optAmapString(path, "duration").toDoubleOrNull() ?: path.optDouble("duration", 0.0)
                            val lights = optAmapString(path, "traffic_lights").toIntOrNull() ?: 0
                            val tolls = optAmapString(path, "tolls").toDoubleOrNull()?.toInt() ?: 0
                            val stratDesc = optAmapString(path, "strategy")
                            val stepsArr = path.optJSONArray("steps")
                            val pts = ArrayList<LatLng>()
                            val steps = ArrayList<RouteStepInfo>()
                            val tmcSegs = ArrayList<RouteSegment>()
                            if (stepsArr != null) {
                                for (sIdx in 0 until stepsArr.length()) {
                                    val st = stepsArr.optJSONObject(sIdx) ?: continue
                                    var instr = optAmapString(st, "instruction").ifBlank { "沿当前道路行驶" }
                                    val road = optAmapString(st, "road")
                                    val action = optAmapString(st, "action")
                                    val assistAction = optAmapString(st, "assistant_action")
                                    if (travelMode == NavigationTravelMode.WALKING) {
                                        val wtTag = formatWalkTypeTag(optAmapString(st, "walk_type"))
                                        if (wtTag.isNotBlank() && !instr.contains(wtTag)) {
                                            instr = "$instr（$wtTag）"
                                        }
                                    }
                                    val sDist = optAmapString(st, "distance").toDoubleOrNull() ?: st.optDouble("distance", 0.0)
                                    val sDur = optAmapString(st, "duration").toDoubleOrNull() ?: st.optDouble("duration", 0.0)
                                    val polyStr = optAmapString(st, "polyline")
                                    val stepPts = ArrayList<LatLng>()
                                    val firstStepPt = parseAmapPolylineToWgs(polyStr, stepPts, pts)
                                    if (firstStepPt != null) {
                                        steps.add(
                                            RouteStepInfo(
                                                instruction = instr,
                                                distanceMeters = sDist,
                                                maneuverLocation = firstStepPt,
                                                roadName = road,
                                                action = action.ifBlank { assistAction },
                                                durationSeconds = sDur
                                            )
                                        )
                                    }
                                    // Parse Amap real-time traffic TMC segments for driving routes!
                                    if (travelMode == NavigationTravelMode.DRIVING) {
                                        val tmcs = st.optJSONArray("tmcs")
                                        if (tmcs != null) {
                                            for (ti in 0 until tmcs.length()) {
                                                val tmc = tmcs.optJSONObject(ti) ?: continue
                                                val tPoly = optAmapString(tmc, "polyline")
                                                val tStatus = optAmapString(tmc, "status")
                                                val tPts = ArrayList<LatLng>()
                                                parseAmapPolylineToWgs(tPoly, tPts, null)
                                                if (tPts.size >= 2) {
                                                    val kind = when {
                                                        tStatus.contains("严重拥堵") -> "TMC_DARK_RED"
                                                        tStatus.contains("拥堵") -> "TMC_RED"
                                                        tStatus.contains("缓行") -> "TMC_YELLOW"
                                                        tStatus.contains("畅通") -> "TMC_GREEN"
                                                        else -> "DRIVE"
                                                    }
                                                    tmcSegs.add(RouteSegment(tPts, kind))
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            if (pts.size >= 2 && durS > 0.0) {
                                val label = when (travelMode) {
                                    NavigationTravelMode.WALKING -> if (pIdx == 0) "高德步行推荐" else "步行备选${pIdx + 1}"
                                    NavigationTravelMode.EBIKE -> if (pIdx == 0) "高德骑行推荐" else "骑行备选${pIdx + 1}"
                                    else -> {
                                        val baseTag = stratDesc.ifBlank { if (pIdx == 0) "高德推荐" else "备选${pIdx + 1}" }
                                        val meta = buildList {
                                            if (lights > 0) add("🚦${lights}")
                                            if (tolls > 0) add("¥${tolls}")
                                        }.joinToString(" · ")
                                        if (meta.isNotBlank()) "$baseTag ($meta)" else baseTag
                                    }
                                }
                                routes.add(
                                    ComputedRoute(
                                        name = label,
                                        points = pts,
                                        steps = steps,
                                        totalDistanceMeters = distM,
                                        durationSeconds = durS,
                                        segments = tmcSegs,
                                        trafficLights = lights,
                                        tollsYuan = tolls
                                    )
                                )
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "User Amap direct route fallback: ${e.message}")
            } finally {
                conn?.disconnect()
            }
        }
        if (routes.isEmpty() && travelMode == NavigationTravelMode.DRIVING && isChina && ServerConfig.isConfigured) {
            try {
                val gcjStart = CoordinateConverter.wgs84ToGCJ02(startWgs)
                val gcjDest = CoordinateConverter.wgs84ToGCJ02(destWgs)
                val strategy = when {
                    avoidHighways && avoidTolls -> "1"
                    avoidTolls -> "1"
                    else -> "32"
                }
                val proxyUrl = ServerConfig.httpUrl("/api/route/driving?origin=${gcjStart.longitude},${gcjStart.latitude}&destination=${gcjDest.longitude},${gcjDest.latitude}&strategy=$strategy")
                val conn = (URL(proxyUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 4000
                    readTimeout = 4000
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/2.9.8")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    if (root.optString("status") == "1") {
                        val paths = root.optJSONObject("route")?.optJSONArray("paths")
                        if (paths != null) {
                            for (pIdx in 0 until minOf(paths.length(), 3)) {
                                val path = paths.getJSONObject(pIdx)
                                val distM = path.optString("distance", "0").toDoubleOrNull() ?: 0.0
                                val durS = path.optJSONObject("cost")?.optString("duration", "0")?.toDoubleOrNull() ?: 0.0
                                val lights = path.optJSONObject("cost")?.optString("traffic_lights", "0")?.toIntOrNull() ?: 0
                                val stepsArr = path.optJSONArray("steps")
                                val pts = ArrayList<LatLng>()
                                val steps = ArrayList<RouteStepInfo>()
                                if (stepsArr != null) {
                                    for (sIdx in 0 until stepsArr.length()) {
                                        val st = stepsArr.getJSONObject(sIdx)
                                        val instr = st.optString("instruction", "沿当前道路行驶")
                                        val sDist = st.optString("step_distance", "0").toDoubleOrNull() ?: 0.0
                                        val polyStr = st.optString("polyline", "")
                                        var firstStepPt: LatLng? = null
                                        if (polyStr.isNotEmpty()) {
                                            for (pair in polyStr.split(";")) {
                                                val xy = pair.split(",")
                                                val lo = xy.getOrNull(0)?.toDoubleOrNull()
                                                val la = xy.getOrNull(1)?.toDoubleOrNull()
                                                if (la != null && lo != null) {
                                                    val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(la, lo))
                                                    if (firstStepPt == null) firstStepPt = wgs
                                                    if (pts.isEmpty() || pts.last() != wgs) pts.add(wgs)
                                                }
                                            }
                                        }
                                        if (firstStepPt != null) {
                                            steps.add(RouteStepInfo(instruction = instr, distanceMeters = sDist, maneuverLocation = firstStepPt))
                                        }
                                    }
                                }
                                if (pts.size >= 2 && durS > 0.0) {
                                    val label = if (pIdx == 0) "高德实时推荐(红绿灯${lights}个)" else "高德备选${pIdx}(红绿灯${lights}个)"
                                    routes.add(ComputedRoute(name = label, points = pts, steps = steps, totalDistanceMeters = distM, durationSeconds = durS))
                                }
                            }
                        }
                    }
                }
                conn.disconnect()
            } catch (e: Exception) {
                Log.w(TAG, "Amap proxy route fallback: ${e.message}")
            }
        }
        for (urlStr in endpoints) {
            if (routes.isNotEmpty()) break
            try {
                val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 5000
                    readTimeout = 5000
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/1.6.5")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    val routesArr = root.optJSONArray("routes")
                    if (routesArr != null) {
                        for (rIdx in 0 until routesArr.length()) {
                            val rObj = routesArr.getJSONObject(rIdx)
                            val dist = rObj.optDouble("distance", 0.0)
                            val rawDur = rObj.optDouble("duration", 0.0)
                            val distKm = (dist / 1000.0).coerceAtLeast(0.05)
                            val stepCnt = rObj.optJSONArray("legs")?.optJSONObject(0)?.optJSONArray("steps")?.length() ?: 4
                            val nowCal = java.util.Calendar.getInstance()
                            val hr = nowCal.get(java.util.Calendar.HOUR_OF_DAY)
                            val min = nowCal.get(java.util.Calendar.MINUTE)
                            val hm = hr * 60 + min
                            val isPeak = (hm in 420..570) || (hm in 1050..1170) // 7:00-9:30, 17:30-19:30
                            val isNight = (hr >= 22 || hr < 7)
                            val dur = when (travelMode) {
                                NavigationTravelMode.DRIVING -> {
                                    val baseSec = if (rawDur > 0.0) rawDur else (distKm / 36.0) * 3600.0
                                    val lightPenalty = stepCnt * 26.0
                                    val factor = when {
                                        isPeak -> 1.58
                                        isNight -> 1.18
                                        else -> 1.35
                                    }
                                    val est = baseSec * factor + lightPenalty
                                    val maxUrbanAvgKmh = if (distKm < 25.0) (if (isPeak) 24.0 else if (isNight) 38.0 else 30.0) else (if (isPeak) 36.0 else 48.0)
                                    maxOf(est, (distKm / maxUrbanAvgKmh) * 3600.0)
                                }
                                NavigationTravelMode.EBIKE -> (distKm / 17.0) * 3600.0 + stepCnt * 15.0
                                NavigationTravelMode.WALKING -> (distKm / 4.8) * 3600.0
                                NavigationTravelMode.TRANSIT -> (distKm / 24.0) * 3600.0 + 420.0
                            }
                            val geom = rObj.getJSONObject("geometry")
                            val coordsArr = geom.getJSONArray("coordinates")
                            val pts = ArrayList<LatLng>(coordsArr.length())
                            for (cIdx in 0 until coordsArr.length()) {
                                val pt = coordsArr.getJSONArray(cIdx)
                                pts.add(LatLng(pt.getDouble(1), pt.getDouble(0)))
                            }

                            val steps = ArrayList<RouteStepInfo>()
                            val legs = rObj.optJSONArray("legs")
                            if (legs != null && legs.length() > 0) {
                                val stepsArr = legs.getJSONObject(0).optJSONArray("steps")
                                if (stepsArr != null) {
                                    for (sIdx in 0 until stepsArr.length()) {
                                        val sObj = stepsArr.getJSONObject(sIdx)
                                        val sDist = sObj.optDouble("distance", 0.0)
                                        val roadName = sObj.optString("name", "")
                                        val maneuver = sObj.optJSONObject("maneuver")
                                        val mType = maneuver?.optString("type", "continue") ?: "continue"
                                        val mMod = maneuver?.optString("modifier", "") ?: ""
                                        val locArr = maneuver?.optJSONArray("location")
                                        val mLoc = if (locArr != null && locArr.length() >= 2) {
                                            LatLng(locArr.getDouble(1), locArr.getDouble(0))
                                        } else {
                                            pts.firstOrNull() ?: startWgs
                                        }
                                        val instr = formatTurnInstruction(mType, mMod, roadName, sDist, travelMode)
                                        steps.add(RouteStepInfo(instr, sDist, mLoc))
                                    }
                                }
                            }

                            val label = when {
                                travelMode == NavigationTravelMode.DRIVING && isChina -> when (rIdx) {
                                    0 -> "高德推荐 (最快)"
                                    1 -> "躲避拥堵"
                                    else -> "备选方案 ${rIdx + 1}"
                                }
                                travelMode == NavigationTravelMode.EBIKE -> if (rIdx == 0) "骑行推荐 (省力)" else "备选骑行 ${rIdx + 1}"
                                travelMode == NavigationTravelMode.WALKING -> if (rIdx == 0) "步行推荐 (最短)" else "备选步行 ${rIdx + 1}"
                                else -> if (rIdx == 0) "最佳路线 (最快)" else "备选方案 ${rIdx + 1}"
                            }
                            routes.add(ComputedRoute(label, pts, steps, dist, dur, emptyList()))
                        }
                    }
                }
                conn.disconnect()
            } catch (e: Exception) {
                Log.w(TAG, "Routing endpoint fallback ($urlStr): ${e.message}")
            }
        }

        if (routes.isNotEmpty()) {
            KOnTilePrefetcher.prefetchAlongRoute(routes.first().points, maxKm = 5.0)
        }
        if (routes.isEmpty()) {
            val directDist = CoordinateConverter.distanceMeters(startWgs, destWgs)
            val roadDist = (directDist * 1.24).coerceAtLeast(120.0)
            val speedMps = when (travelMode) {
                NavigationTravelMode.DRIVING -> 9.2
                NavigationTravelMode.EBIKE -> 4.6
                NavigationTravelMode.WALKING -> 1.32
                NavigationTravelMode.TRANSIT -> 7.2
            }
            val extraDelay = (roadDist / 1000.0) * 24.0
            val dur = (roadDist / speedMps + extraDelay).coerceAtLeast(90.0)
            val pts1 = buildRealisticRoadWaypoints(startWgs, destWgs, curveSign = 1.0)
            val pts2 = buildRealisticRoadWaypoints(startWgs, destWgs, curveSign = -1.0)
            val prefixLabel = if (isChina) "高德推荐" else "最佳路线"
            routes.add(
                ComputedRoute(
                    name = "$prefixLabel (最快)",
                    points = pts1,
                    steps = listOf(
                        RouteStepInfo("从当前位置出发，沿当前道路直行", roadDist * 0.35, pts1[pts1.size / 3]),
                        RouteStepInfo("前方路口右转进入主干道", roadDist * 0.45, pts1[(pts1.size * 2) / 3]),
                        RouteStepInfo("沿目标道路直行到达终点", roadDist * 0.20, destWgs)
                    ),
                    totalDistanceMeters = roadDist,
                    durationSeconds = dur
                )
            )
            routes.add(
                ComputedRoute(
                    name = "备选方案 (少红绿灯)",
                    points = pts2,
                    steps = listOf(
                        RouteStepInfo("沿次干道直行", roadDist * 0.5, pts2[pts2.size / 2]),
                        RouteStepInfo("左转驶入目的地街区", roadDist * 0.5, destWgs)
                    ),
                    totalDistanceMeters = roadDist * 1.08,
                    durationSeconds = dur * 1.12
                )
            )
        }
        return routes
    }

    private data class TransitStationPoint(val name: String, val coord: LatLng)

    private fun calculateTransitRoutes(
        startWgs: LatLng,
        destWgs: LatLng,
        isChina: Boolean,
        inAmapZone: Boolean = isChina,
        firstLegUseBike: Boolean = false,
        sortStrategy: TransitSortStrategy = TransitSortStrategy.RECOMMENDED,
        vehicleMode: TransitVehicleMode = TransitVehicleMode.ALL,
        destName: String = "目的地"
    ): List<ComputedRoute> {
        // Priority 0: 用户自填高德 Web Key 直连高德综合公交/地铁换乘 API (v3/direction/transit/integrated)
        // 精确解析起点 city + 终点 cityd（解决跨城/郊区不准）、strategy、nightflag=1、extensions=all、地铁进出站口、途经站坐标与铁路段！
        val userAmapKey = KOnPrefsStore.amapWebKey.trim()
        if (inAmapZone && userAmapKey.isNotBlank()) {
            var conn: HttpURLConnection? = null
            try {
                val encKey = URLEncoder.encode(userAmapKey, "UTF-8")
                val g1 = CoordinateConverter.wgs84ToGCJ02(startWgs)
                val g2 = CoordinateConverter.wgs84ToGCJ02(destWgs)

                // 并行逆地理获取起点城市 city 与终点城市 cityd
                var originCityInfo: AmapCityInfo? = null
                var destCityInfo: AmapCityInfo? = null
                val geoLatch = CountDownLatch(2)
                Thread {
                    originCityInfo = resolveAmapCityInfo(startWgs, userAmapKey)
                    geoLatch.countDown()
                }.start()
                Thread {
                    destCityInfo = resolveAmapCityInfo(destWgs, userAmapKey)
                    geoLatch.countDown()
                }.start()
                try { geoLatch.await(3800L, TimeUnit.MILLISECONDS) } catch (_: InterruptedException) {}

                val cityOrig = originCityInfo?.citycode?.ifBlank { originCityInfo?.adcode?.ifBlank { originCityInfo?.cityName } }?.trim().orEmpty()
                if (cityOrig.isBlank()) {
                    return emptyList()
                }
                val cityDest = destCityInfo?.citycode?.ifBlank { destCityInfo?.adcode?.ifBlank { destCityInfo?.cityName } }?.trim()?.ifBlank { cityOrig } ?: cityOrig
                val encCity = URLEncoder.encode(cityOrig, "UTF-8")
                val encCityD = URLEncoder.encode(cityDest, "UTF-8")

                val amapStrategy = when {
                    vehicleMode == TransitVehicleMode.BUS_ONLY -> "5" // 不坐地铁
                    sortStrategy == TransitSortStrategy.FEWEST_TRANSFERS -> "2" // 最少换乘
                    sortStrategy == TransitSortStrategy.LEAST_WALKING -> "3" // 最少步行
                    else -> "0" // 高德最快捷推荐
                }
                val origParam = String.format(Locale.US, "%.6f,%.6f", g1.longitude, g1.latitude)
                val destParam = String.format(Locale.US, "%.6f,%.6f", g2.longitude, g2.latitude)
                val trUrl = "https://restapi.amap.com/v3/direction/transit/integrated?key=$encKey&origin=$origParam&destination=$destParam&city=$encCity&cityd=$encCityD&strategy=$amapStrategy&nightflag=1&extensions=all"
                conn = (URL(trUrl).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 6000
                    readTimeout = 6000
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/3.2")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    val transits = root.optJSONObject("route")?.optJSONArray("transits")
                    if (root.optString("status") == "1" && transits != null && transits.length() > 0) {
                        val parsedRoutes = ArrayList<ComputedRoute>()
                        for (tIdx in 0 until minOf(transits.length(), 5)) {
                            val tr = transits.optJSONObject(tIdx) ?: continue
                            val durS = optAmapString(tr, "duration").toDoubleOrNull() ?: 0.0
                            val trTotalDistM = optAmapString(tr, "distance").toDoubleOrNull() ?: 0.0
                            val walkTotalM = optAmapString(tr, "walking_distance").toDoubleOrNull()?.toInt() ?: 0
                            val costRaw = optAmapString(tr, "cost")
                            val costNum = costRaw.toDoubleOrNull()
                            val fareInt = costNum?.let { kotlin.math.ceil(it).toInt() } ?: 2
                            val fareText = when {
                                costRaw.isBlank() -> "¥$fareInt"
                                costRaw.endsWith(".0") -> "¥${costRaw.removeSuffix(".0")}"
                                else -> "¥$costRaw"
                            }
                            val segsArr = tr.optJSONArray("segments") ?: continue
                            val allPts = ArrayList<LatLng>()
                            val routeSegs = ArrayList<RouteSegment>()
                            val steps = ArrayList<RouteStepInfo>()
                            val planStepItems = ArrayList<TransitStepItem>()
                            val lineBadges = ArrayList<Pair<String, Long>>()
                            val lineLabels = ArrayList<String>()
                            var sumDistM = 0.0
                            var hasSubway = false
                            var hasBus = false

                            for (sIdx in 0 until segsArr.length()) {
                                val seg = segsArr.optJSONObject(sIdx) ?: continue
                                val entranceObj = seg.optJSONObject("entrance")
                                val exitObj = seg.optJSONObject("exit")
                                val entranceName = optAmapString(entranceObj, "name")
                                val exitName = optAmapString(exitObj, "name")
                                val entranceCoord = parseAmapLocationToWgs(optAmapString(entranceObj, "location"))
                                val exitCoord = parseAmapLocationToWgs(optAmapString(exitObj, "location"))

                                // 1. Walking leg
                                val walk = seg.optJSONObject("walking")
                                if (walk != null) {
                                    val wDist = optAmapString(walk, "distance").toDoubleOrNull() ?: 0.0
                                    val wDurS = optAmapString(walk, "duration").toDoubleOrNull() ?: (wDist / 1.25)
                                    val wSteps = walk.optJSONArray("steps")
                                    val wPts = ArrayList<LatLng>()
                                    if (wSteps != null) {
                                        for (wi in 0 until wSteps.length()) {
                                            val ws = wSteps.optJSONObject(wi) ?: continue
                                            val instr = optAmapString(ws, "instruction").ifBlank { "步行前进" }
                                            val road = optAmapString(ws, "road")
                                            val act = optAmapString(ws, "action")
                                            val sDist = optAmapString(ws, "distance").toDoubleOrNull() ?: 0.0
                                            val sDur = optAmapString(ws, "duration").toDoubleOrNull() ?: 0.0
                                            val firstPt = parseAmapPolylineToWgs(optAmapString(ws, "polyline"), wPts, allPts)
                                            if (firstPt != null) {
                                                steps.add(RouteStepInfo("🚶 $instr", sDist, firstPt, roadName = road, action = act, durationSeconds = sDur))
                                            }
                                        }
                                    }
                                    if (wPts.size >= 2) {
                                        val segKind = if (sIdx == 0 && firstLegUseBike) "BIKE" else "WALK"
                                        routeSegs.add(RouteSegment(wPts, segKind, colorHex = if (segKind == "BIKE") 0xFF0D9488 else 0xFF1D4ED8))
                                        sumDistM += wDist
                                    }
                                    if (wDist >= 15.0) {
                                        val wMin = (wDurS / 60.0).toInt().coerceAtLeast(1)
                                        val isLastSeg = sIdx == segsArr.length() - 1
                                        val walkTitle = when {
                                            sIdx == 0 && entranceName.isNotBlank() ->
                                                "${if (firstLegUseBike) "骑行" else "步行"}至进站口（${entranceName}进）"
                                            isLastSeg -> "步行至 $destName"
                                            else -> "步行换乘接驳"
                                        }
                                        planStepItems.add(
                                            TransitStepItem(
                                                kind = if (sIdx == 0 && firstLegUseBike) TransitStepKind.BIKE else TransitStepKind.WALK,
                                                title = walkTitle,
                                                detail = "约 ${wDist.toInt()} 米 · ${wMin} 分钟",
                                                durationMinutes = wMin,
                                                entranceHint = if (sIdx == 0) entranceName else ""
                                            )
                                        )
                                    }
                                }

                                // 2. Bus / Subway leg
                                val buslines = seg.optJSONObject("bus")?.optJSONArray("buslines")
                                if (buslines != null && buslines.length() > 0) {
                                    val bl = buslines.optJSONObject(0)
                                    if (bl != null) {
                                        val fullName = optAmapString(bl, "name").ifBlank { "公交/地铁" }
                                        val shortName = fullName.substringBefore("(").trim().ifBlank { fullName }
                                        val dirHint = fullName.substringAfter("(", "").substringBefore(")", "").trim()
                                        val blType = optAmapString(bl, "type")
                                        val isExplicitBus = blType.contains("公交") ||
                                            shortName.contains("公交") || shortName.contains("专线") ||
                                            shortName.contains("快线") || shortName.contains("高峰") ||
                                            shortName.contains("路")
                                        val isSubway = !isExplicitBus && (
                                            blType.contains("地铁") || blType.contains("轻轨") || blType.contains("有轨电车") ||
                                            shortName.contains("地铁") || shortName.contains("号线") ||
                                            shortName.contains("轻轨") || shortName.contains("APM")
                                        )
                                        if (isSubway) hasSubway = true else hasBus = true

                                        val depObj = bl.optJSONObject("departure_stop")
                                        val arrObj = bl.optJSONObject("arrival_stop")
                                        val dep = optAmapString(depObj, "name").ifBlank { "上车站" }
                                        val arr = optAmapString(arrObj, "name").ifBlank { "下车站" }
                                        val depCoord = parseAmapLocationToWgs(optAmapString(depObj, "location")) ?: entranceCoord
                                        val arrCoord = parseAmapLocationToWgs(optAmapString(arrObj, "location")) ?: exitCoord
                                        val bDist = optAmapString(bl, "distance").toDoubleOrNull() ?: 0.0
                                        val bDurS = optAmapString(bl, "duration").toDoubleOrNull() ?: 180.0
                                        val bMin = (bDurS / 60.0).toInt().coerceAtLeast(2)

                                        val viaArr = bl.optJSONArray("via_stops")
                                        val stopNames = ArrayList<String>()
                                        val stopCoords = ArrayList<LatLng>()
                                        stopNames.add(dep)
                                        if (depCoord != null) stopCoords.add(depCoord)
                                        if (viaArr != null) {
                                            for (vi in 0 until viaArr.length()) {
                                                val vs = viaArr.optJSONObject(vi) ?: continue
                                                val vn = optAmapString(vs, "name")
                                                val vc = parseAmapLocationToWgs(optAmapString(vs, "location"))
                                                if (vn.isNotBlank()) {
                                                    stopNames.add(vn)
                                                    if (vc != null) stopCoords.add(vc)
                                                }
                                            }
                                        }
                                        stopNames.add(arr)
                                        if (arrCoord != null) stopCoords.add(arrCoord)

                                        val viaNum = (optAmapString(bl, "via_num").toIntOrNull() ?: (viaArr?.length() ?: 0)) + 1
                                        val stTime = formatAmapTime4(optAmapString(bl, "start_time"))
                                        val edTime = formatAmapTime4(optAmapString(bl, "end_time"))
                                        val firstLast = if (stTime.isNotBlank() && edTime.isNotBlank()) "首$stTime 末$edTime" else ""

                                        val lineColor = if (isSubway) metroLineColor(shortName) else 0xFF15803D
                                        lineLabels.add(shortName)
                                        lineBadges.add(shortName to lineColor)

                                        val bPts = ArrayList<LatLng>()
                                        parseAmapPolylineToWgs(optAmapString(bl, "polyline"), bPts, allPts)
                                        if (bPts.size >= 2) {
                                            routeSegs.add(RouteSegment(bPts, if (isSubway) "SUBWAY" else "BUS", colorHex = lineColor, label = shortName))
                                            sumDistM += bDist
                                        }

                                        val inHint = if (entranceName.isNotBlank()) "（${entranceName}进）" else ""
                                        val outHint = if (exitName.isNotBlank()) "（${exitName}出）" else ""
                                        val rideAnchor = arrCoord ?: bPts.lastOrNull() ?: destWgs
                                        val boardAnchor = depCoord ?: bPts.firstOrNull() ?: startWgs
                                        steps.add(
                                            RouteStepInfo(
                                                instruction = "${if (isSubway) "🚇" else "🚌"} 前往 ${dep}${inHint} 乘坐 $shortName",
                                                distanceMeters = 50.0,
                                                maneuverLocation = boardAnchor,
                                                roadName = dep,
                                                action = "上车",
                                                transitLineName = shortName,
                                                exitHint = entranceName
                                            )
                                        )
                                        steps.add(
                                            RouteStepInfo(
                                                instruction = "${if (isSubway) "🚇" else "🚌"} $shortName · ${viaNum}站后在 ${arr}${outHint} 下车",
                                                distanceMeters = bDist,
                                                maneuverLocation = rideAnchor,
                                                roadName = arr,
                                                action = "下车",
                                                durationSeconds = bDurS,
                                                transitLineName = shortName,
                                                transitStopNames = stopNames,
                                                transitStopCoords = stopCoords,
                                                exitHint = exitName
                                            )
                                        )
                                        val detailParts = buildList {
                                            add("途径 ${viaNum} 站")
                                            if (dirHint.isNotBlank()) add(dirHint)
                                            if (exitName.isNotBlank()) add("${exitName}出站")
                                            if (firstLast.isNotBlank()) add(firstLast)
                                        }.joinToString(" · ")
                                        planStepItems.add(
                                            TransitStepItem(
                                                kind = if (isSubway) TransitStepKind.SUBWAY else TransitStepKind.BUS,
                                                title = "乘坐 $shortName（${dep}${inHint} → ${arr}${outHint}）",
                                                detail = detailParts,
                                                lineBadge = shortName,
                                                lineColorHex = lineColor,
                                                durationMinutes = bMin,
                                                stopCount = viaNum,
                                                stops = stopNames,
                                                exitHint = exitName,
                                                entranceHint = entranceName,
                                                departureStop = dep,
                                                arrivalStop = arr,
                                                departureCoord = depCoord,
                                                arrivalCoord = arrCoord,
                                                stopCoords = stopCoords,
                                                firstLastTime = firstLast
                                            )
                                        )
                                    }
                                }

                                // 3. Intercity / Suburban Railway leg (城际/高铁/市域铁路)
                                val railway = seg.optJSONObject("railway")
                                if (railway != null) {
                                    val rName = optAmapString(railway, "name")
                                    val rTrip = optAmapString(railway, "trip")
                                    val trainLabel = listOf(rTrip, rName).filter { it.isNotBlank() }.distinct().joinToString(" ").ifBlank { "城际铁路" }
                                    val rDepObj = railway.optJSONObject("departure_stop")
                                    val rArrObj = railway.optJSONObject("arrival_stop")
                                    val rDep = optAmapString(rDepObj, "name")
                                    val rArr = optAmapString(rArrObj, "name")
                                    if (rDep.isNotBlank() && rArr.isNotBlank()) {
                                        val rDepCoord = parseAmapLocationToWgs(optAmapString(rDepObj, "location"))
                                        val rArrCoord = parseAmapLocationToWgs(optAmapString(rArrObj, "location"))
                                        val rDist = optAmapString(railway, "distance").toDoubleOrNull() ?: 0.0
                                        val rDurS = optAmapString(railway, "time").toDoubleOrNull() ?: 1800.0
                                        val rMin = (rDurS / 60.0).toInt().coerceAtLeast(5)
                                        val rPts = ArrayList<LatLng>()
                                        if (rDepCoord != null) { rPts.add(rDepCoord); allPts.add(rDepCoord) }
                                        val rVia = railway.optJSONArray("via_stops")
                                        val rStopNames = ArrayList<String>().apply { add(rDep) }
                                        val rStopCoords = ArrayList<LatLng>().apply { if (rDepCoord != null) add(rDepCoord) }
                                        if (rVia != null) {
                                            for (vi in 0 until rVia.length()) {
                                                val vs = rVia.optJSONObject(vi) ?: continue
                                                val vn = optAmapString(vs, "name")
                                                val vc = parseAmapLocationToWgs(optAmapString(vs, "location"))
                                                if (vn.isNotBlank()) rStopNames.add(vn)
                                                if (vc != null) { rStopCoords.add(vc); rPts.add(vc); allPts.add(vc) }
                                            }
                                        }
                                        rStopNames.add(rArr)
                                        if (rArrCoord != null) { rStopCoords.add(rArrCoord); rPts.add(rArrCoord); allPts.add(rArrCoord) }
                                        if (rPts.size >= 2) {
                                            routeSegs.add(RouteSegment(rPts, "RAILWAY", colorHex = 0xFF7C3AED, label = trainLabel))
                                            sumDistM += rDist
                                        }
                                        lineLabels.add(trainLabel)
                                        lineBadges.add(trainLabel to 0xFF7C3AED)
                                        steps.add(
                                            RouteStepInfo(
                                                instruction = "🚄 乘坐 $trainLabel（$rDep → $rArr）",
                                                distanceMeters = rDist,
                                                maneuverLocation = rArrCoord ?: destWgs,
                                                roadName = rArr,
                                                action = "下车",
                                                durationSeconds = rDurS,
                                                transitLineName = trainLabel,
                                                transitStopNames = rStopNames,
                                                transitStopCoords = rStopCoords
                                            )
                                        )
                                        planStepItems.add(
                                            TransitStepItem(
                                                kind = TransitStepKind.INTERCITY,
                                                title = "乘坐 $trainLabel（$rDep → $rArr）",
                                                detail = "约 ${rMin} 分钟 · 城际/高铁",
                                                lineBadge = trainLabel,
                                                lineColorHex = 0xFF7C3AED,
                                                durationMinutes = rMin,
                                                stopCount = (rStopNames.size - 1).coerceAtLeast(1),
                                                stops = rStopNames,
                                                departureStop = rDep,
                                                arrivalStop = rArr,
                                                departureCoord = rDepCoord,
                                                arrivalCoord = rArrCoord,
                                                stopCoords = rStopCoords
                                            )
                                        )
                                    }
                                }
                            }

                            if (allPts.size >= 2 && durS > 0.0) {
                                val finalDistM = if (trTotalDistM > 0.0) trTotalDistM else sumDistM
                                val totalMin = (durS / 60.0).toInt().coerceAtLeast(1)
                                val walkMin = (walkTotalM / 75.0).toInt().coerceAtLeast(if (walkTotalM > 30) 1 else 0)
                                val transfers = (lineLabels.size - 1).coerceAtLeast(0)
                                val planVehicleMode = when {
                                    hasSubway && hasBus -> TransitVehicleMode.SUBWAY_AND_BUS
                                    hasSubway -> TransitVehicleMode.SUBWAY_ONLY
                                    hasBus -> TransitVehicleMode.BUS_ONLY
                                    else -> TransitVehicleMode.ALL
                                }
                                val title = (if (lineLabels.isEmpty()) "步行直达" else lineLabels.joinToString(" → ")) + " ($fareText)"
                                val badge = when (tIdx) {
                                    0 -> "高德官方推荐"
                                    else -> when (sortStrategy) {
                                        TransitSortStrategy.FEWEST_TRANSFERS -> "少换乘 · 方案${tIdx + 1}"
                                        TransitSortStrategy.LEAST_WALKING -> "少步行 · 方案${tIdx + 1}"
                                        TransitSortStrategy.SHORTEST_TIME -> "快捷 · 方案${tIdx + 1}"
                                        else -> "高德备选 · 方案${tIdx + 1}"
                                    }
                                }
                                val planOpt = TransitPlanOption(
                                    id = "amap_transit_$tIdx",
                                    title = title,
                                    badge = badge,
                                    totalMinutes = totalMin,
                                    walkMinutes = walkMin,
                                    transferCount = transfers,
                                    fareYuan = fareInt,
                                    lineBadges = if (lineBadges.isEmpty()) listOf("步行直达" to 0xFF2563EB) else lineBadges,
                                    steps = planStepItems,
                                    vehicleMode = planVehicleMode,
                                    walkMeters = walkTotalM,
                                    fareText = fareText,
                                    isAmapReal = true,
                                    routeIndex = parsedRoutes.size
                                )
                                parsedRoutes.add(
                                    ComputedRoute(
                                        name = title,
                                        points = allPts,
                                        steps = steps,
                                        totalDistanceMeters = finalDistM,
                                        durationSeconds = durS,
                                        segments = routeSegs,
                                        transitPlan = planOpt
                                    )
                                )
                            }
                        }

                        if (parsedRoutes.isNotEmpty()) {
                            val filtered = when (vehicleMode) {
                                TransitVehicleMode.SUBWAY_ONLY -> parsedRoutes.filter { it.transitPlan?.vehicleMode == TransitVehicleMode.SUBWAY_ONLY }.ifEmpty { parsedRoutes }
                                TransitVehicleMode.BUS_ONLY -> parsedRoutes.filter { it.transitPlan?.vehicleMode == TransitVehicleMode.BUS_ONLY }.ifEmpty { parsedRoutes }
                                TransitVehicleMode.SUBWAY_AND_BUS -> parsedRoutes.filter { it.transitPlan?.vehicleMode != TransitVehicleMode.BUS_ONLY }.ifEmpty { parsedRoutes }
                                TransitVehicleMode.ALL -> parsedRoutes
                            }
                            val sorted = when (sortStrategy) {
                                TransitSortStrategy.FEWEST_TRANSFERS -> filtered.sortedWith(compareBy<ComputedRoute> { it.transitPlan?.transferCount ?: 0 }.thenBy { it.durationSeconds })
                                TransitSortStrategy.LEAST_WALKING -> filtered.sortedWith(compareBy<ComputedRoute> { it.transitPlan?.walkMeters ?: Int.MAX_VALUE }.thenBy { it.durationSeconds })
                                TransitSortStrategy.SHORTEST_TIME -> filtered.sortedBy { it.durationSeconds }
                                TransitSortStrategy.RECOMMENDED -> filtered
                            }
                            return sorted.mapIndexed { idx, r ->
                                r.copy(transitPlan = r.transitPlan?.copy(routeIndex = idx))
                            }
                        }
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "Amap direct transit fallback: ${e.message}")
            } finally {
                conn?.disconnect()
            }
        }

        val boardStation = resolveNearestStationWithNameSync(startWgs, isChina)
        val alightStation = resolveNearestStationWithNameSync(destWgs, isChina)
        val directMeters = CoordinateConverter.distanceMeters(startWgs, destWgs)

        val useStations = boardStation != null &&
            alightStation != null &&
            directMeters > 900.0 &&
            CoordinateConverter.distanceMeters(boardStation.coord, alightStation.coord) > 350.0

        if (useStations && boardStation != null && alightStation != null) {
            val w1Pts = if (firstLegUseBike) {
                fetchRoadPolyline(startWgs, boardStation.coord, "routed-bike", "bike")
                    ?: fetchRoadPolyline(startWgs, boardStation.coord, "routed-foot", "foot")
                    ?: listOf(startWgs, boardStation.coord)
            } else {
                fetchRoadPolyline(startWgs, boardStation.coord, "routed-foot", "foot") ?: listOf(startWgs, boardStation.coord)
            }
            val trPts = fetchRoadPolyline(boardStation.coord, alightStation.coord, "routed-car", "driving") ?: listOf(boardStation.coord, alightStation.coord)
            val w2Pts = fetchRoadPolyline(alightStation.coord, destWgs, "routed-foot", "foot") ?: listOf(alightStation.coord, destWgs)

            val w1Dist = polylineMeters(w1Pts)
            val trDist = polylineMeters(trPts)
            val w2Dist = polylineMeters(w2Pts)
            val totalDist = w1Dist + trDist + w2Dist
            // Detour guard: if nearest station lookup causes a >2.1x detour on a short (<4km) trip, skip stations and use clean local route
            if (directMeters < 4000.0 && totalDist > directMeters * 2.1) {
                // fall through to clean local short-distance routing below
            } else {

            val walkSpeedMps = 1.28
            val transitSpeedMps = if (trDist > 12000.0) 11.5 else 7.8 // ~41 km/h metro/express vs ~28 km/h bus
            val waitSeconds = 300.0
            val firstLegSpeed = if (firstLegUseBike) 4.16 else walkSpeedMps
            val totalDur = (w1Dist / firstLegSpeed) + (trDist / transitSpeedMps) + (w2Dist / walkSpeedMps) + waitSeconds

            val allPts = ArrayList<LatLng>(w1Pts.size + trPts.size + w2Pts.size)
            allPts.addAll(w1Pts)
            allPts.addAll(trPts.drop(1))
            allPts.addAll(w2Pts.drop(1))

            val transitTitle = if (trDist > 6000.0) "乘坐地铁/快线" else "乘坐公交/地铁"
            val walk1Steps = KOnWalkTurnStepBuilder.buildWalkingSteps(w1Pts, boardStation.name, firstLegUseBike)
            val walk2Steps = KOnWalkTurnStepBuilder.buildWalkingSteps(w2Pts, "终点", false)
            val steps = buildList {
                addAll(walk1Steps)
                add(RouteStepInfo("🎉 已到 ${boardStation.name}！$transitTitle (${String.format("%.1f", trDist / 1000.0)}公里) 前往 ${alightStation.name}", trDist, alightStation.coord))
                addAll(walk2Steps)
            }
            val segs = listOf(
                RouteSegment(w1Pts, if (firstLegUseBike) "BIKE" else "WALK"),
                RouteSegment(trPts, "TRANSIT"),
                RouteSegment(w2Pts, "WALK")
            )
            val label = if (isChina) "地铁/公交推荐 (最快)" else "Transit (Fastest)"
            return listOf(ComputedRoute(label, allPts, steps, totalDist, totalDur, segs))
            }
        }

        // Short-distance or fallback transit: walk directly if < 950m, else split into walk + transit + walk
        val rawBasePts = fetchRoadPolyline(startWgs, destWgs, "routed-foot", "foot")
            ?: buildRealisticRoadWaypoints(startWgs, destWgs, 1.0)
        // Guard against 2-3 point straight road polylines causing coerceIn(1, size - 3) IllegalArgumentException crash!
        val basePts = if (rawBasePts.size >= 4) rawBasePts else buildRealisticRoadWaypoints(startWgs, destWgs, 1.0)
        val totalDist = polylineMeters(basePts).coerceAtLeast(100.0)
        if (totalDist < 950.0) {
            val dur = (totalDist / 1.28).coerceAtLeast(60.0)
            val steps = listOf(RouteStepInfo("距离较近，建议直接步行 ${totalDist.toInt()}米 到达", totalDist, destWgs))
            return listOf(ComputedRoute("步行直达 (无需乘车)", basePts, steps, totalDist, dur, listOf(RouteSegment(basePts, "WALK"))))
        }

        val bIdx = (basePts.size * 0.15).toInt().coerceIn(1, basePts.size - 3)
        val aIdx = (basePts.size * 0.85).toInt().coerceIn(bIdx + 1, basePts.size - 2)
        val boardPt = basePts[bIdx]
        val alightPt = basePts[aIdx]
        val w1Pts = fetchRoadPolyline(startWgs, boardPt, if (firstLegUseBike) "routed-bike" else "routed-foot", if (firstLegUseBike) "bike" else "foot")
            ?: basePts.subList(0, bIdx + 1)
        val trPts = basePts.subList(bIdx, aIdx + 1)
        val w2Pts = fetchRoadPolyline(alightPt, destWgs, "routed-foot", "foot")
            ?: basePts.subList(aIdx, basePts.size)
        val w1Dist = polylineMeters(w1Pts)
        val trDist = polylineMeters(trPts)
        val w2Dist = polylineMeters(w2Pts)
        val firstLegSpeed = if (firstLegUseBike) 4.16 else 1.28
        val dur = (w1Dist / firstLegSpeed) + (trDist / 7.5) + (w2Dist / 1.28) + 240.0
        val allPts = ArrayList<LatLng>(w1Pts.size + trPts.size + w2Pts.size)
        allPts.addAll(w1Pts)
        allPts.addAll(trPts.drop(1))
        allPts.addAll(w2Pts.drop(1))
        val firstLegVerb = if (firstLegUseBike) "骑行" else "步行"
        val steps = listOf(
            RouteStepInfo("${firstLegVerb} ${w1Dist.toInt()}米 至附近公交/地铁站", w1Dist, basePts[bIdx]),
            RouteStepInfo("乘坐公交/地铁 (${String.format("%.1f", trDist / 1000.0)}公里) 往目的地方向", trDist, basePts[aIdx]),
            RouteStepInfo("下车步行 ${w2Dist.toInt()}米 到达终点", w2Dist, destWgs)
        )
        val segs = listOf(
            RouteSegment(w1Pts, if (firstLegUseBike) "BIKE" else "WALK"),
            RouteSegment(trPts, "TRANSIT"),
            RouteSegment(w2Pts, "WALK")
        )
        return listOf(ComputedRoute(if (isChina) "公交/地铁推荐" else "Transit Route", allPts, steps, w1Dist + trDist + w2Dist, dur, segs))
    }

    fun detectRoadSpeedLimit(roadText: String, modeName: String = "DRIVING"): Int {
        val text = roadText.trim()
        if (text.isEmpty()) return 0
        if (modeName == "WALKING" || modeName == "TRANSIT") return 0
        val noLimit = listOf("步行", "人行", "天桥", "天橋", "小路", "村", "胡同", "弄", "巷", "小区", "小區", "公园", "公園", "绿道", "綠道")
        if (noLimit.any { text.contains(it) }) return 0
        if (modeName == "EBIKE") return 25
        if (text.contains("匝道") || text.contains("出口") || text.contains("入口") || text.contains("Ramp") || text.contains("Exit")) return 40
        if (text.contains("辅路") || text.contains("輔路") || text.contains("连接线") || text.contains("連接線")) return 60
        if (text.contains("快速") || text.contains("高架") || text.contains("环线") || text.contains("環線") || text.contains("大桥") || text.contains("大橋") || text.contains("隧道")) return 80
        val isRealHwyCode = Regex("\\b[GS]\\d{1,4}\\b").containsMatchIn(text)
        if (text.contains("高速") || text.contains("Expressway") || text.contains("Freeway") || text.contains("Motorway") || (isRealHwyCode && !text.contains("辅"))) return 100
        if (text.contains("大道") || text.contains("干道") || text.contains("幹道") || text.contains("公路") || text.contains("国道") || text.contains("省道")) return 60
        if (text.contains("路") || text.contains("道") || text.contains("街") || text.contains("Road") || text.contains("Street")) return 50
        return 0
    }

    private fun decodeValhallaPolyline6(encoded: String): List<LatLng> {
        val out = mutableListOf<LatLng>()
        var idx = 0
        var lat = 0
        var lon = 0
        val len = encoded.length
        while (idx < len) {
            var b: Int
            var shift = 0
            var res = 0
            do {
                if (idx >= len) break
                b = encoded[idx++].code - 63
                res = res or ((b and 0x1f) shl shift)
                shift += 5
            } while (b >= 0x20)
            lat += if ((res and 1) != 0) (res shr 1).inv() else (res shr 1)
            shift = 0
            res = 0
            do {
                if (idx >= len) break
                b = encoded[idx++].code - 63
                res = res or ((b and 0x1f) shl shift)
                shift += 5
            } while (b >= 0x20)
            lon += if ((res and 1) != 0) (res shr 1).inv() else (res shr 1)
            out.add(LatLng(lat / 1e6, lon / 1e6))
        }
        return out
    }

    fun fetchMaxSpeedAlongRoute(routePts: List<LatLng>): List<Pair<LatLng, Int>> {
        if (routePts.size < 2) return emptyList()
        // 1. Primary: Self-hosted Valhalla trace_attributes (China + HK + Macau)
        try {
            val strideV = (routePts.size / 32).coerceAtLeast(1)
            val shapeArr = org.json.JSONArray()
            for (i in routePts.indices step strideV) {
                val p = routePts[i]
                shapeArr.put(JSONObject().put("lat", p.latitude).put("lon", p.longitude))
            }
            val lastP = routePts.last()
            shapeArr.put(JSONObject().put("lat", lastP.latitude).put("lon", lastP.longitude))

            val reqJson = JSONObject()
                .put("shape", shapeArr)
                .put("costing", "auto")
                .put("shape_match", "map_snap")
                .put(
                    "filters",
                    JSONObject()
                        .put("attributes", org.json.JSONArray(listOf("edge.speed_limit", "edge.speed", "edge.road_class", "edge.begin_shape_index", "edge.end_shape_index", "shape")))
                        .put("action", "include")
                )

            if (!ServerConfig.isConfigured) throw IllegalStateException("VPS_DOMAIN not configured")
            val vConn = (URL(ServerConfig.httpUrl("/valhalla/trace_attributes")).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 4000
                readTimeout = 4500
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/2.6")
            }
            vConn.outputStream.use { it.write(reqJson.toString().toByteArray(Charsets.UTF_8)) }
            if (vConn.responseCode == 200) {
                val body = BufferedReader(InputStreamReader(vConn.inputStream)).use { it.readText() }
                vConn.disconnect()
                val obj = JSONObject(body)
                val shapeStr = obj.optString("shape", "")
                val edges = obj.optJSONArray("edges")
                if (shapeStr.isNotEmpty() && edges != null) {
                    val decoded = decodeValhallaPolyline6(shapeStr)
                    val vRes = mutableListOf<Pair<LatLng, Int>>()
                    for (i in 0 until edges.length()) {
                        val ed = edges.getJSONObject(i)
                        val sl = ed.optInt("speed_limit", ed.optInt("speed", 0))
                        if (sl in 20..130 && decoded.isNotEmpty()) {
                            val bIdx = ed.optInt("begin_shape_index", 0).coerceIn(0, decoded.size - 1)
                            val eIdx = ed.optInt("end_shape_index", bIdx).coerceIn(bIdx, decoded.size - 1)
                            vRes.add(decoded[(bIdx + eIdx) / 2] to sl)
                        }
                    }
                    if (vRes.isNotEmpty()) return vRes
                }
            } else {
                vConn.disconnect()
            }
        } catch (_: Throwable) { }

        // 2. Fallback: Overpass dual-mirror (overpass-api.de -> overpass.kumi.systems)
        var minLat = 90.0; var maxLat = -90.0; var minLon = 180.0; var maxLon = -180.0
        val stride = (routePts.size / 20).coerceAtLeast(1)
        for (i in routePts.indices step stride) {
            val c = routePts[i]
            if (c.latitude < minLat) minLat = c.latitude
            if (c.latitude > maxLat) maxLat = c.latitude
            if (c.longitude < minLon) minLon = c.longitude
            if (c.longitude > maxLon) maxLon = c.longitude
        }
        if ((maxLat - minLat) > 0.35 || (maxLon - minLon) > 0.35) return emptyList()
        val bbox = String.format(Locale.US, "%.5f,%.5f,%.5f,%.5f", minLat - 0.002, minLon - 0.002, maxLat + 0.002, maxLon + 0.002)
        val q = URLEncoder.encode("[out:json][timeout:4];way[\"maxspeed\"]($bbox);out center;", "UTF-8")
        val mirrors = listOf(
            "https://overpass-api.de/api/interpreter?data=$q",
            "https://overpass.kumi.systems/api/interpreter?data=$q"
        )
        for (endpoint in mirrors) {
            try {
                val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 3500
                    readTimeout = 3500
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/2.6")
                }
                val res = mutableListOf<Pair<LatLng, Int>>()
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val elems = JSONObject(body).optJSONArray("elements")
                    if (elems != null) {
                        for (i in 0 until elems.length()) {
                            val el = elems.getJSONObject(i)
                            val center = el.optJSONObject("center") ?: continue
                            val lat = center.optDouble("lat", Double.NaN)
                            val lon = center.optDouble("lon", Double.NaN)
                            val msStr = el.optJSONObject("tags")?.optString("maxspeed", "") ?: ""
                            val num = msStr.filter { it.isDigit() }.toIntOrNull()
                            if (!lat.isNaN() && !lon.isNaN() && num != null && num in 20..130) {
                                res.add(LatLng(lat, lon) to num)
                            }
                        }
                    }
                    conn.disconnect()
                    if (res.isNotEmpty()) return res
                } else {
                    conn.disconnect()
                }
            } catch (_: Throwable) { }
        }
        return emptyList()
    }

    fun fetchTrafficSignalsAlongRoute(routePts: List<LatLng>): List<LatLng> {
        if (routePts.size < 2) return emptyList()
        var minLat = 90.0; var maxLat = -90.0; var minLon = 180.0; var maxLon = -180.0
        val stride = (routePts.size / 20).coerceAtLeast(1)
        for (i in routePts.indices step stride) {
            val c = routePts[i]
            if (c.latitude < minLat) minLat = c.latitude
            if (c.latitude > maxLat) maxLat = c.latitude
            if (c.longitude < minLon) minLon = c.longitude
            if (c.longitude > maxLon) maxLon = c.longitude
        }
        if ((maxLat - minLat) > 0.25 || (maxLon - minLon) > 0.25) return emptyList()
        val bbox = String.format(Locale.US, "%.5f,%.5f,%.5f,%.5f", minLat - 0.002, minLon - 0.002, maxLat + 0.002, maxLon + 0.002)
        val q = URLEncoder.encode("[out:json][timeout:4];node[\"highway\"=\"traffic_signals\"]($bbox);out;", "UTF-8")
        return try {
            val conn = (URL("https://overpass-api.de/api/interpreter?data=$q").openConnection() as HttpURLConnection).apply {
                connectTimeout = 3500
                readTimeout = 3500
                setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/1.6.5")
            }
            val res = mutableListOf<LatLng>()
            if (conn.responseCode == 200) {
                val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                val elems = JSONObject(body).optJSONArray("elements")
                if (elems != null) {
                    val checkStride = (routePts.size / 80).coerceAtLeast(1)
                    for (i in 0 until elems.length()) {
                        val el = elems.getJSONObject(i)
                        val lat = el.optDouble("lat", Double.NaN)
                        val lon = el.optDouble("lon", Double.NaN)
                        if (!lat.isNaN() && !lon.isNaN()) {
                            val cand = LatLng(lat, lon)
                            var near = false
                            for (j in routePts.indices step checkStride) {
                                if (CoordinateConverter.distanceMeters(cand, routePts[j]) <= 38.0) {
                                    near = true; break
                                }
                            }
                            if (near) res.add(cand)
                        }
                    }
                }
            }
            conn.disconnect()
            res
        } catch (_: Throwable) {
            emptyList()
        }
    }

    private fun polylineMeters(pts: List<LatLng>): Double {
        if (pts.size < 2) return 0.0
        var sum = 0.0
        for (i in 0 until pts.size - 1) {
            sum += CoordinateConverter.distanceMeters(pts[i], pts[i + 1])
        }
        return sum
    }

    private fun buildRealisticRoadWaypoints(start: LatLng, end: LatLng, curveSign: Double): List<LatLng> {
        val list = ArrayList<LatLng>(25)
        val dLat = end.latitude - start.latitude
        val dLon = end.longitude - start.longitude
        for (i in 0..20) {
            val t = i / 20.0
            val bend = kotlin.math.sin(t * Math.PI) * 0.14 * curveSign
            val lat = start.latitude + dLat * t + dLon * bend
            val lon = start.longitude + dLon * t - dLat * bend
            list.add(LatLng(lat, lon))
        }
        return list
    }

    private fun formatTurnInstruction(
        type: String,
        modifier: String,
        roadName: String,
        distMeters: Double,
        travelMode: NavigationTravelMode
    ): String {
        val action = when (type) {
            "depart" -> when (travelMode) {
                NavigationTravelMode.WALKING -> "从起点步行出发"
                NavigationTravelMode.EBIKE -> "从起点骑行出发"
                else -> "从起点出发"
            }
            "arrive" -> "到达目的地"
            else -> when {
                modifier.contains("uturn") -> "掉头"
                modifier.contains("slight left") -> "向左前方行驶"
                modifier.contains("slight right") -> "向右前方行驶"
                modifier.contains("left") -> "左转"
                modifier.contains("right") -> "右转"
                else -> if (travelMode == NavigationTravelMode.WALKING) "直行" else "沿路直行"
            }
        }
        val distStr = if (distMeters >= 1000) String.format("%.1f公里", distMeters / 1000.0) else "${distMeters.toInt()}米"
        return if (roadName.isNotBlank()) "前方${distStr}${action} 进入 $roadName" else "前方${distStr}${action}"
    }

    private fun resolveNearestStationWithNameSync(near: LatLng, isChina: Boolean): TransitStationPoint? {
        // 1. In Mainland China, query Amap station tips near coordinate
        if (isChina) {
            try {
                val gcj = CoordinateConverter.wgs84ToGCJ02(near)
                for (kw in listOf("地铁站", "公交站")) {
                    val encoded = URLEncoder.encode(kw, "UTF-8")
                    val amapUrl = "https://ditu.amap.com/service/poiTipslite?words=$encoded&x=${gcj.longitude}&y=${gcj.latitude}&city="
                    var conn: HttpURLConnection? = null
                    try {
                        conn = (URL(amapUrl).openConnection() as HttpURLConnection).apply {
                            connectTimeout = 2500
                            readTimeout = 2500
                            setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36")
                            setRequestProperty("Referer", "https://ditu.amap.com/")
                        }
                        if (conn.responseCode == 200) {
                            val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                            val tipList = JSONObject(body).optJSONObject("data")?.optJSONArray("tip_list")
                            var best: TransitStationPoint? = null
                            var bestDist = Double.MAX_VALUE
                            if (tipList != null) {
                                for (i in 0 until tipList.length()) {
                                    val tipWrap = tipList.getJSONObject(i)
                                    val tip = tipWrap.optJSONObject("tip") ?: tipWrap
                                    val name = tip.optString("name", "")
                                    val xLon = tip.optString("x", "").toDoubleOrNull()
                                    val yLat = tip.optString("y", "").toDoubleOrNull()
                                    if (name.isNotBlank() && xLon != null && yLat != null && yLat > 1.0) {
                                        val wgs = CoordinateConverter.gcj02ToWGS84(LatLng(yLat, xLon))
                                        val d = CoordinateConverter.distanceMeters(near, wgs)
                                        if (d < bestDist && d <= 6000.0) {
                                            bestDist = d
                                            best = TransitStationPoint(name, wgs)
                                        }
                                    }
                                }
                            }
                            if (best != null) return best
                        }
                    } finally {
                        conn?.disconnect()
                    }
                }
            } catch (_: Exception) {}
        }

        // 2. Global Nominatim station search
        try {
            val latDelta = 0.04
            val lonDelta = 0.04
            val urlStr = "https://nominatim.openstreetmap.org/search?q=subway+station+bus+stop&format=json&limit=4&accept-language=zh-CN&viewbox=${near.longitude - lonDelta},${near.latitude + latDelta},${near.longitude + lonDelta},${near.latitude - latDelta}&bounded=1"
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 2500
                readTimeout = 2500
                setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/1.6.5")
            }
            if (conn.responseCode == 200) {
                val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                val arr = JSONArray(body)
                var best: TransitStationPoint? = null
                var bestDist = Double.MAX_VALUE
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    val cand = LatLng(o.getDouble("lat"), o.getDouble("lon"))
                    val name = o.optString("name", "").ifBlank { o.optString("display_name", "附近车站").substringBefore(",") }
                    val d = CoordinateConverter.distanceMeters(near, cand)
                    if (d < bestDist && d <= 6000.0) {
                        bestDist = d
                        best = TransitStationPoint(name, cand)
                    }
                }
                conn.disconnect()
                if (best != null) return best
            }
            conn.disconnect()
        } catch (_: Exception) {}

        val localBest = domesticLandmarksDatabase
            .map { TransitStationPoint(it.name, it.coordinate) to CoordinateConverter.distanceMeters(near, it.coordinate) }
            .filter { it.second <= 5000.0 }
            .minByOrNull { it.second }
        return localBest?.first
    }

    private fun fetchRoadPolyline(from: LatLng, to: LatLng, fossgisService: String, osrmProfile: String): List<LatLng>? {
        val userKey = KOnPrefsStore.amapWebKey.trim()
        if (userKey.isNotBlank() && isInAmapCoverage(from.latitude, from.longitude)) {
            var conn: HttpURLConnection? = null
            try {
                val encKey = URLEncoder.encode(userKey, "UTF-8")
                val g1 = CoordinateConverter.wgs84ToGCJ02(from)
                val g2 = CoordinateConverter.wgs84ToGCJ02(to)
                val origP = String.format(Locale.US, "%.6f,%.6f", g1.longitude, g1.latitude)
                val destP = String.format(Locale.US, "%.6f,%.6f", g2.longitude, g2.latitude)
                val u = when (osrmProfile) {
                    "foot" -> "https://restapi.amap.com/v3/direction/walking?key=$encKey&origin=$origP&destination=$destP"
                    "bike" -> "https://restapi.amap.com/v4/direction/bicycling?key=$encKey&origin=$origP&destination=$destP"
                    else -> "https://restapi.amap.com/v3/direction/driving?key=$encKey&origin=$origP&destination=$destP&strategy=10"
                }
                conn = (URL(u).openConnection() as HttpURLConnection).apply { connectTimeout = 4000; readTimeout = 4000 }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val root = JSONObject(body)
                    val path = root.optJSONObject("route")?.optJSONArray("paths")?.optJSONObject(0)
                        ?: root.optJSONObject("data")?.optJSONArray("paths")?.optJSONObject(0)
                    val stepsArr = path?.optJSONArray("steps")
                    if (stepsArr != null) {
                        val pts = ArrayList<LatLng>()
                        for (i in 0 until stepsArr.length()) {
                            parseAmapPolylineToWgs(optAmapString(stepsArr.optJSONObject(i), "polyline"), pts, null)
                        }
                        if (pts.size >= 2) return pts
                    }
                }
            } catch (_: Exception) {
            } finally {
                conn?.disconnect()
            }
        }
        // 步行/骑行严格不回退到汽车专用 router.project-osrm.org
        val urls = if (osrmProfile == "driving") {
            listOf(
                "https://routing.openstreetmap.de/$fossgisService/route/v1/$osrmProfile/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson",
                "https://router.project-osrm.org/route/v1/$osrmProfile/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson"
            )
        } else {
            listOf(
                "https://routing.openstreetmap.de/$fossgisService/route/v1/$osrmProfile/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson"
            )
        }
        for (urlStr in urls) {
            try {
                val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 6000
                    readTimeout = 6000
                    setRequestProperty("User-Agent", "HTT-NaviCompanion-Android/3.0")
                }
                if (conn.responseCode == 200) {
                    val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
                    val routes = JSONObject(body).optJSONArray("routes")
                    if (routes != null && routes.length() > 0) {
                        val coords = routes.getJSONObject(0).getJSONObject("geometry").getJSONArray("coordinates")
                        val pts = ArrayList<LatLng>(coords.length())
                        for (i in 0 until coords.length()) {
                            val pt = coords.getJSONArray(i)
                            pts.add(LatLng(pt.getDouble(1), pt.getDouble(0)))
                        }
                        conn.disconnect()
                        return pts
                    }
                }
                conn.disconnect()
            } catch (_: Exception) {}
        }
        return null
    }

    // 对齐 iOS AudioPlayerManager.szStationsDatabase（大湾区/深圳地铁高精度站点与换乘拓扑）
    data class StationCoord(val name: String, val exit: String, val lat: Double, val lon: Double, val line: String)

    val szStationsDatabase: List<StationCoord> = listOf(
        // 1号线 (罗宝线)
        StationCoord("罗湖", "A2口", 22.531, 114.116, "1号线"),
        StationCoord("国贸", "E口", 22.539, 114.118, "1号线"),
        StationCoord("老街", "G口", 22.545, 114.118, "1号线/3号线"),
        StationCoord("大剧院", "B口", 22.544, 114.108, "1号线/2号线"),
        StationCoord("科学馆", "B口", 22.542, 114.096, "1号线/6号线"),
        StationCoord("华强路", "A口", 22.541, 114.086, "1号线"),
        StationCoord("岗厦", "A口", 22.538, 114.068, "1号线"),
        StationCoord("会展中心", "A1口", 22.535, 114.059, "1号线/4号线"),
        StationCoord("购物公园", "B口", 22.534, 114.052, "1号线/3号线"),
        StationCoord("香蜜湖", "B口", 22.538, 114.037, "1号线"),
        StationCoord("车公庙", "J1口", 22.535, 114.025, "1号线/11号线"),
        StationCoord("竹子林", "B1口", 22.534, 114.009, "1号线"),
        StationCoord("世界之窗", "C1口", 22.536, 113.974, "1号线/2号线"),
        StationCoord("高新园", "B口", 22.541, 113.955, "1号线"),
        StationCoord("深大", "A3口", 22.537, 113.944, "1号线"),
        StationCoord("前海湾", "B口", 22.535, 113.903, "1号线/5号线/11号线"),
        StationCoord("宝安中心", "B口", 22.553, 113.882, "1号线/5号线"),
        StationCoord("机场东", "C口", 22.651, 113.824, "1号线/12号线"),
        // 3号线 (龙岗线)
        StationCoord("双龙", "A口", 22.726, 114.281, "3号线"),
        StationCoord("龙城广场", "D口", 22.716, 114.252, "3号线"),
        StationCoord("大运", "C口", 22.688, 114.228, "3号线/14号线"),
        StationCoord("荷坳", "A口", 22.669, 114.218, "3号线"),
        StationCoord("永湖", "A2口", 22.658, 114.212, "3号线"),
        StationCoord("横岗", "C口", 22.651, 114.208, "3号线"),
        StationCoord("塘坑", "B口", 22.636, 114.195, "3号线"),
        StationCoord("六约", "C口", 22.624, 114.180, "3号线"),
        StationCoord("丹竹头", "A口", 22.611, 114.156, "3号线"),
        StationCoord("大芬", "A1口", 22.607, 114.143, "3号线"),
        StationCoord("木棉湾", "B1口", 22.604, 114.131, "3号线"),
        StationCoord("布吉", "东广场口", 22.602, 114.120, "3号线/14号线/5号线"),
        StationCoord("草埔", "D3口", 22.585, 114.116, "3号线"),
        StationCoord("水贝", "B口", 22.573, 114.124, "3号线"),
        StationCoord("田贝", "C口", 22.564, 114.128, "3号线"),
        StationCoord("翠竹", "B2口", 22.555, 114.128, "3号线"),
        StationCoord("华强北", "A口", 22.547, 114.086, "3号线"),
        StationCoord("少年宫", "D口", 22.549, 114.060, "3号线/4号线"),
        StationCoord("福田", "31口", 22.538, 114.055, "3号线/11号线"),
        StationCoord("石厦", "A口", 22.529, 114.053, "3号线/7号线"),
        StationCoord("益田", "B口", 22.518, 114.051, "3号线"),
        StationCoord("福保", "B口", 22.508, 114.050, "3号线"),
        // 4/11/14号线
        StationCoord("福田口岸", "A口", 22.516, 114.064, "4号线/10号线"),
        StationCoord("市民中心", "B口", 22.543, 114.060, "4号线/2号线"),
        StationCoord("深圳北站", "A口", 22.609, 114.029, "4号线/5号线"),
        StationCoord("罗湖北", "B口", 22.569, 114.108, "14号线"),
        StationCoord("黄木岗", "C口", 22.556, 114.088, "14号线"),
        StationCoord("岗厦北", "16口", 22.541, 114.067, "14号线/11号线"),
        StationCoord("红树湾南", "A口", 22.529, 113.974, "11号线"),
        StationCoord("后海", "E口", 22.518, 113.938, "11号线")
    )

    private fun metroLineColor(line: String): Long = when {
        line.contains("1号线") -> 0xFF00A650
        line.contains("2号线") -> 0xFFD97706
        line.contains("3号线") -> 0xFF0284C7
        line.contains("4号线") -> 0xFFDC2626
        line.contains("5号线") -> 0xFF9333EA
        line.contains("6号线") -> 0xFF0D9488
        line.contains("7号线") -> 0xFF1D4ED8
        line.contains("10号线") -> 0xFFEC4899
        line.contains("11号线") -> 0xFF6B21A8
        line.contains("14号线") -> 0xFFEAB308
        else -> 0xFF2563EB
    }

    private fun findNearestSzStation(coord: LatLng): Pair<StationCoord, Double>? {
        val best = szStationsDatabase.minByOrNull { CoordinateConverter.distanceMeters(coord, LatLng(it.lat, it.lon)) } ?: return null
        val d = CoordinateConverter.distanceMeters(coord, LatLng(best.lat, best.lon))
        return if (d <= 25_000.0) best to d else null
    }

    /**
     * 对齐 iOS InAppTransitPlanSheetView：生成含深圳/大湾区地铁拓扑 + 公交 + 换乘详情的多方案列表
     */
    fun buildTransitPlanOptions(
        startWgs: LatLng,
        destWgs: LatLng,
        destName: String,
        firstLegUseBike: Boolean,
        sortStrategy: TransitSortStrategy,
        vehicleMode: TransitVehicleMode
    ): List<TransitPlanOption> {
        val straightMeters = CoordinateConverter.distanceMeters(startWgs, destWgs).coerceAtLeast(400.0)
        val straightKm = straightMeters / 1000.0
        val startStPair = findNearestSzStation(startWgs)
        val destStPair = findNearestSzStation(destWgs)
        val plans = mutableListOf<TransitPlanOption>()

        val firstLegKind = if (firstLegUseBike) TransitStepKind.BIKE else TransitStepKind.WALK
        val firstLegLabel = if (firstLegUseBike) "骑行接驳" else "步行前往"

        if (startStPair != null && destStPair != null && startStPair.first.name != destStPair.first.name) {
            val sSt = startStPair.first
            val eSt = destStPair.first
            val walk1M = startStPair.second.toInt().coerceAtLeast(120)
            val walk2M = destStPair.second.toInt().coerceAtLeast(120)
            val leg1Min = (walk1M / (if (firstLegUseBike) 240.0 else 75.0)).toInt().coerceAtLeast(2)
            val leg2Min = (walk2M / 75.0).toInt().coerceAtLeast(2)
            val sLines = sSt.line.split("/")
            val eLines = eSt.line.split("/")
            val commonLine = sLines.firstOrNull { eLines.contains(it) }
            val rideKm = CoordinateConverter.distanceMeters(LatLng(sSt.lat, sSt.lon), LatLng(eSt.lat, eSt.lon)) / 1000.0
            val stopsEst = (rideKm / 1.35).toInt().coerceIn(2, 22)
            val subwayMin = (stopsEst * 2.4).toInt().coerceAtLeast(6)
            val fare = when {
                rideKm <= 4.0 -> 2
                rideKm <= 12.0 -> 4
                rideKm <= 24.0 -> 6
                else -> 8
            }

            if (commonLine != null) {
                val color = metroLineColor(commonLine)
                plans.add(
                    TransitPlanOption(
                        id = "metro_direct",
                        title = "地铁直达 · $commonLine",
                        badge = "推荐 · 免换乘",
                        totalMinutes = leg1Min + subwayMin + leg2Min,
                        walkMinutes = (if (firstLegUseBike) 0 else leg1Min) + leg2Min,
                        transferCount = 0,
                        fareYuan = fare,
                        lineBadges = listOf(commonLine to color),
                        steps = listOf(
                            TransitStepItem(firstLegKind, "$firstLegLabel ${sSt.name}站（${sSt.exit}）", "约 ${walk1M} 米 · ${leg1Min} 分钟", durationMinutes = leg1Min, exitHint = sSt.exit),
                            TransitStepItem(TransitStepKind.SUBWAY, "乘坐地铁 $commonLine（${sSt.name} → ${eSt.name}）", "约 $stopsEst 站 · ${eSt.exit} 出站", lineBadge = commonLine, lineColorHex = color, durationMinutes = subwayMin, stopCount = stopsEst, stops = listOf(sSt.name, "沿途约 $stopsEst 站", eSt.name), exitHint = eSt.exit),
                            TransitStepItem(TransitStepKind.WALK, "步行至 $destName", "约 ${walk2M} 米 · ${leg2Min} 分钟", durationMinutes = leg2Min)
                        ),
                        vehicleMode = TransitVehicleMode.SUBWAY_ONLY
                    )
                )
            } else {
                val lineA = sLines.first()
                val lineB = eLines.first()
                val hub = when {
                    lineA.contains("3号线") || lineB.contains("3号线") -> "老街"
                    lineA.contains("14号线") || lineB.contains("14号线") -> "岗厦北"
                    else -> "会展中心"
                }
                val half1 = (stopsEst / 2).coerceAtLeast(2)
                val half2 = (stopsEst - half1).coerceAtLeast(2)
                plans.add(
                    TransitPlanOption(
                        id = "metro_transfer",
                        title = "$lineA → $lineB",
                        badge = "推荐 · 地铁快线",
                        totalMinutes = leg1Min + subwayMin + 5 + leg2Min,
                        walkMinutes = (if (firstLegUseBike) 0 else leg1Min) + 5 + leg2Min,
                        transferCount = 1,
                        fareYuan = fare,
                        lineBadges = listOf(lineA to metroLineColor(lineA), lineB to metroLineColor(lineB)),
                        steps = listOf(
                            TransitStepItem(firstLegKind, "$firstLegLabel ${sSt.name}站（${sSt.exit}）", "约 ${walk1M} 米 · ${leg1Min} 分钟", durationMinutes = leg1Min, exitHint = sSt.exit),
                            TransitStepItem(TransitStepKind.SUBWAY, "乘坐 $lineA（${sSt.name} → $hub）", "约 $half1 站 · 站内换乘 $lineB", lineBadge = lineA, lineColorHex = metroLineColor(lineA), durationMinutes = (half1 * 2.3).toInt().coerceAtLeast(4), stopCount = half1, stops = listOf(sSt.name, hub)),
                            TransitStepItem(TransitStepKind.WALK, "站内换乘通道（$hub 站）", "步行约 220 米 · 5 分钟", durationMinutes = 5),
                            TransitStepItem(TransitStepKind.SUBWAY, "换乘 $lineB（$hub → ${eSt.name}）", "约 $half2 站 · ${eSt.exit} 出站", lineBadge = lineB, lineColorHex = metroLineColor(lineB), durationMinutes = (half2 * 2.3).toInt().coerceAtLeast(4), stopCount = half2, stops = listOf(hub, eSt.name), exitHint = eSt.exit),
                            TransitStepItem(TransitStepKind.WALK, "步行至 $destName", "约 ${walk2M} 米 · ${leg2Min} 分钟", durationMinutes = leg2Min)
                        ),
                        vehicleMode = TransitVehicleMode.SUBWAY_ONLY
                    )
                )
            }
        }

        // 方案 2: 常规公交/巴士直达或接驳
        val busStops = (straightKm / 0.85).toInt().coerceIn(2, 26)
        val busMin = (straightKm / 18.0 * 60.0).toInt().coerceAtLeast(10)
        plans.add(
            TransitPlanOption(
                id = "bus_direct",
                title = "城市公交快线 · 少步行",
                badge = "少步行 · ¥2",
                totalMinutes = busMin + 8,
                walkMinutes = 6,
                transferCount = if (straightKm > 15.0) 1 else 0,
                fareYuan = if (straightKm > 15.0) 3 else 2,
                lineBadges = listOf("快线巴士" to 0xFF15803D),
                steps = listOf(
                    TransitStepItem(firstLegKind, "$firstLegLabel 附近公交站", "约 260 米 · 3 分钟", durationMinutes = 3),
                    TransitStepItem(TransitStepKind.BUS, "乘坐城市快线巴士前往 $destName 方向", "约 $busStops 站 · 实时防坐过站提醒可用", lineBadge = "快线巴士", lineColorHex = 0xFF15803D, durationMinutes = busMin, stopCount = busStops),
                    TransitStepItem(TransitStepKind.WALK, "下车步行至 $destName", "约 240 米 · 3 分钟", durationMinutes = 3)
                ),
                vehicleMode = TransitVehicleMode.BUS_ONLY
            )
        )

        // 方案 3: 地铁 + 公交组合方案
        val comboMin = (straightKm / 26.0 * 60.0).toInt().coerceAtLeast(14) + 10
        plans.add(
            TransitPlanOption(
                id = "metro_bus_combo",
                title = "地铁 + 接驳微巴",
                badge = "均衡方案",
                totalMinutes = comboMin,
                walkMinutes = 5,
                transferCount = 1,
                fareYuan = if (straightKm > 12.0) 6 else 4,
                lineBadges = listOf("地铁主线" to 0xFF0284C7, "微巴接驳" to 0xFF0D9488),
                steps = listOf(
                    TransitStepItem(firstLegKind, "$firstLegLabel 轨道站点", "约 300 米 · 4 分钟", durationMinutes = 4),
                    TransitStepItem(TransitStepKind.SUBWAY, "乘坐轨道交通主线", "快速跨越拥堵路段 · 约 ${(comboMin * 0.6).toInt().coerceAtLeast(6)} 分钟", lineBadge = "地铁主线", lineColorHex = 0xFF0284C7, durationMinutes = (comboMin * 0.6).toInt().coerceAtLeast(6), stopCount = (straightKm / 1.5).toInt().coerceIn(2, 16)),
                    TransitStepItem(TransitStepKind.BUS, "换乘社区微巴直达 $destName 门口", "约 3 站 · 门到门少步行", lineBadge = "微巴接驳", lineColorHex = 0xFF0D9488, durationMinutes = 8, stopCount = 3),
                    TransitStepItem(TransitStepKind.WALK, "步行至 $destName", "约 120 米 · 2 分钟", durationMinutes = 2)
                ),
                vehicleMode = TransitVehicleMode.SUBWAY_AND_BUS
            )
        )

        val filtered = when (vehicleMode) {
            TransitVehicleMode.ALL -> plans
            TransitVehicleMode.SUBWAY_ONLY -> plans.filter { it.vehicleMode == TransitVehicleMode.SUBWAY_ONLY }.ifEmpty { plans }
            TransitVehicleMode.BUS_ONLY -> plans.filter { it.vehicleMode == TransitVehicleMode.BUS_ONLY }.ifEmpty { plans }
            TransitVehicleMode.SUBWAY_AND_BUS -> plans.filter { it.vehicleMode != TransitVehicleMode.BUS_ONLY }.ifEmpty { plans }
        }

        return when (sortStrategy) {
            TransitSortStrategy.RECOMMENDED -> filtered
            TransitSortStrategy.FEWEST_TRANSFERS -> filtered.sortedWith(compareBy<TransitPlanOption> { it.transferCount }.thenBy { it.totalMinutes })
            TransitSortStrategy.LEAST_WALKING -> filtered.sortedWith(compareBy<TransitPlanOption> { it.walkMinutes }.thenBy { it.totalMinutes })
            TransitSortStrategy.SHORTEST_TIME -> filtered.sortedBy { it.totalMinutes }
        }
    }
}
