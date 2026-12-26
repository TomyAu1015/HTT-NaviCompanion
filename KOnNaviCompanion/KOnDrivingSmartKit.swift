import SwiftUI
import Foundation
import MapKit
import CoreLocation
import Network
import WebKit
import Darwin

// ============================================================================
// 1. iOS 统一音频会话优先级协调器（PTT > 导航 > AI > 音乐，零开销消除抢焦）
// ============================================================================
final class KOnAudioPriorityCoordinator {
    static let shared = KOnAudioPriorityCoordinator()
    enum Priority: Int, Comparable {
        case music = 1
        case aiChat = 2
        case navigation = 3
        case convoyPTT = 4
        static func < (lhs: Priority, rhs: Priority) -> Bool { lhs.rawValue < rhs.rawValue }
    }
    private let lock = NSLock()
    private(set) var activePriority: Priority = .music
    private init() {}

    func requestAudioFocus(_ priority: Priority) -> Bool {
        lock.lock()
        defer { lock.unlock() }
        if priority >= activePriority {
            activePriority = priority
            return true
        }
        return false
    }

    func releaseAudioFocus(_ priority: Priority) {
        lock.lock()
        defer { lock.unlock() }
        if activePriority == priority {
            activePriority = .music
        }
    }
}

// ============================================================================
// 2. 用户自填高德 Web 服务 API Key 直连客户端（100% 手机直连，零 VPS）
//    支持：逆地理城市缓存 + inputtips/place/text 双引擎搜索 + 驾车TMC/步行/骑行v4/综合公交地铁
// ============================================================================
struct KOnAmapCityInfo {
    let citycode: String
    let adcode: String
    let cityName: String
    let district: String
    let formattedAddress: String
    let nearestPoiName: String
    let nearestPoiAddress: String
    let coord: CLLocationCoordinate2D
    let timestamp: Date
}

struct KOnAmapRouteStep {
    let instruction: String
    let road: String
    let action: String
    let distanceMeters: Double
    let durationSeconds: Double
    let coords: [CLLocationCoordinate2D]
}

struct KOnAmapRoutePlan: Identifiable {
    let id = UUID()
    let title: String
    let badge: String
    let distanceMeters: Double
    let durationSeconds: Double
    let trafficLights: Int
    let tollsYuan: Int
    let polyline: MKPolyline
    let tmcPolylines: [MKPolyline]
    let steps: [KOnAmapRouteStep]
}

final class KOnAmapDirectClient: ObservableObject {
    static let shared = KOnAmapDirectClient()
    private let keyStorage = "htt_user_amap_web_key"
    private let cityCacheLock = NSLock()
    private var cityCache: [KOnAmapCityInfo] = []

    @Published var userAmapWebKey: String {
        didSet {
            UserDefaults.standard.set(userAmapWebKey.trimmingCharacters(in: .whitespacesAndNewlines), forKey: keyStorage)
        }
    }
    @Published var statusMessage: String = ""

    var hasUserKey: Bool { !userAmapWebKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private init() {
        let saved = UserDefaults.standard.string(forKey: keyStorage) ?? ""
        self.userAmapWebKey = saved
        self.statusMessage = saved.isEmpty
            ? "当前留空：自动使用 Apple MapKit 免费原生搜索与路线"
            : "✅ 已启用用户自填高德直连（零 VPS）"
    }

    private static let queryValueAllowed: CharacterSet = {
        var cs = CharacterSet.urlQueryAllowed
        cs.remove(charactersIn: "&=+#")
        return cs
    }()

    static func isInAmapCoverage(_ coord: CLLocationCoordinate2D) -> Bool {
        return coord.latitude >= 18.0 && coord.latitude <= 54.5 && coord.longitude >= 73.0 && coord.longitude <= 136.0
    }

    static func optStr(_ dict: [String: Any]?, _ key: String) -> String {
        guard let dict = dict, let raw = dict[key] else { return "" }
        if let s = raw as? String { return s.trimmingCharacters(in: .whitespacesAndNewlines) }
        if let n = raw as? NSNumber { return n.stringValue }
        return "" // 高德空字段常为 []
    }

    static func parseCoord(_ locStr: String) -> CLLocationCoordinate2D? {
        let parts = locStr.split(separator: ",")
        guard parts.count == 2,
              let lon = Double(parts[0].trimmingCharacters(in: .whitespaces)),
              let lat = Double(parts[1].trimmingCharacters(in: .whitespaces)),
              lat > 0.5, lon > 70.0 else { return nil }
        return CLLocationCoordinate2D(latitude: lat, longitude: lon)
    }

    static func parsePolylineCoords(_ polyStr: String) -> [CLLocationCoordinate2D] {
        guard !polyStr.isEmpty else { return [] }
        var out: [CLLocationCoordinate2D] = []
        for pair in polyStr.split(separator: ";") {
            let xy = pair.split(separator: ",")
            guard xy.count == 2,
                  let lon = Double(xy[0]), let lat = Double(xy[1]),
                  lat > 0.5, lon > 70.0 else { continue }
            let c = CLLocationCoordinate2D(latitude: lat, longitude: lon)
            if let last = out.last, abs(last.latitude - c.latitude) < 1e-7 && abs(last.longitude - c.longitude) < 1e-7 {
                continue
            }
            out.append(c)
        }
        return out
    }

    private static func formatTime4(_ raw: String) -> String {
        let digits = raw.filter { $0.isNumber }
        guard digits.count == 4 else { return raw }
        return "\(digits.prefix(2)):\(digits.suffix(2))"
    }

    private static func walkTypeTag(_ wt: String) -> String {
        switch wt.trimmingCharacters(in: .whitespacesAndNewlines) {
        case "1": return "过人行横道"
        case "3": return "走地下通道"
        case "4": return "走过街天桥"
        case "5": return "走地铁通道"
        case "8": return "乘扶梯"
        case "9": return "乘直梯"
        case "11": return "走空中连廊"
        case "20": return "走阶梯"
        case "22": return "过桥"
        case "23": return "过隧道"
        default: return ""
        }
    }

    private static func metroColorHex(for line: String) -> String {
        if line.contains("1号线") { return "#00A650" }
        if line.contains("2号线") { return "#D97706" }
        if line.contains("3号线") { return "#0284C7" }
        if line.contains("4号线") { return "#DC2626" }
        if line.contains("5号线") { return "#9333EA" }
        if line.contains("6号线") { return "#0D9488" }
        if line.contains("7号线") { return "#1D4ED8" }
        if line.contains("10号线") { return "#EC4899" }
        if line.contains("11号线") { return "#6B21A8" }
        if line.contains("14号线") { return "#EAB308" }
        return "#0098D4"
    }

    func testKey(_ key: String, completion: @escaping (Bool, String) -> Void) {
        let clean = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else {
            completion(false, "请先粘贴高德 Web 服务 API Key")
            return
        }
        let encKey = clean.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) ?? clean
        let kw = "天安门".addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) ?? "%E5%A4%A9%E5%AE%89%E9%97%A8"
        guard let url = URL(string: "https://restapi.amap.com/v3/place/text?key=\(encKey)&keywords=\(kw)&offset=1") else {
            completion(false, "Key 格式无效")
            return
        }
        let req = URLRequest(url: url, timeoutInterval: 8.0)
        URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if let err = err {
                    completion(false, "❌ 网络异常：\(err.localizedDescription)")
                    return
                }
                guard let data = data,
                      let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                    completion(false, "❌ 高德返回格式异常")
                    return
                }
                if (obj["status"] as? String) == "1" {
                    self.userAmapWebKey = clean
                    let msg = "✅ 高德直连 Key 验证通过！已切换手机直连高德官方，不经过任何服务器。"
                    self.statusMessage = msg
                    completion(true, msg)
                } else {
                    let info = (obj["info"] as? String) ?? "INVALID_USER_KEY"
                    let msg = "❌ 验证失败：\(info)"
                    self.statusMessage = msg
                    completion(false, msg)
                }
            }
        }.resume()
    }

    /// 缓存的高德逆地理城市解析（iOS 大陆坐标已为 MapKit GCJ-02，严禁二次纠偏！）
    func resolveCityInfo(near coord: CLLocationCoordinate2D, completion: @escaping (KOnAmapCityInfo?) -> Void) {
        let clean = userAmapWebKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, Self.isInAmapCoverage(coord),
              let encKey = clean.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) else {
            completion(nil)
            return
        }
        let now = Date()
        let targetLoc = CLLocation(latitude: coord.latitude, longitude: coord.longitude)
        cityCacheLock.lock()
        if let hit = cityCache.first(where: {
            now.timeIntervalSince($0.timestamp) < 900.0 &&
            CLLocation(latitude: $0.coord.latitude, longitude: $0.coord.longitude).distance(from: targetLoc) < 2500.0
        }) {
            cityCacheLock.unlock()
            completion(hit)
            return
        }
        cityCacheLock.unlock()

        let locStr = String(format: "%.6f,%.6f", coord.longitude, coord.latitude)
        guard let url = URL(string: "https://restapi.amap.com/v3/geocode/regeo?key=\(encKey)&location=\(locStr)&extensions=all&radius=250") else {
            completion(nil)
            return
        }
        URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 4.5)) { [weak self] data, _, _ in
            guard let self = self,
                  let data = data,
                  let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  (root["status"] as? String) == "1",
                  let regeo = root["regeocode"] as? [String: Any] else {
                completion(nil)
                return
            }
            let ac = regeo["addressComponent"] as? [String: Any]
            let citycode = Self.optStr(ac, "citycode")
            let adcode = Self.optStr(ac, "adcode")
            let city = Self.optStr(ac, "city").isEmpty ? Self.optStr(ac, "province") : Self.optStr(ac, "city")
            let district = Self.optStr(ac, "district")
            let formatted = Self.optStr(regeo, "formatted_address")
            let pois = regeo["pois"] as? [[String: Any]]
            let firstPoi = pois?.first
            let info = KOnAmapCityInfo(
                citycode: citycode,
                adcode: adcode,
                cityName: city,
                district: district,
                formattedAddress: formatted,
                nearestPoiName: Self.optStr(firstPoi, "name"),
                nearestPoiAddress: Self.optStr(firstPoi, "address"),
                coord: coord,
                timestamp: Date()
            )
            self.cityCacheLock.lock()
            if self.cityCache.count > 24 { self.cityCache.removeFirst() }
            self.cityCache.append(info)
            self.cityCacheLock.unlock()
            completion(info)
        }.resume()
    }

    /// 对齐高德官方搜索逻辑：先 regeo 取 citycode/adcode，再并行请求 inputtips（实时联想/地铁口）+ place/text（全量POI extensions=all），保持官方相关性 + 同城优先排序
    func searchPlaces(query: String, near center: CLLocationCoordinate2D, completion: @escaping ([MKMapItem]) -> Void) {
        let clean = userAmapWebKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, !trimmed.isEmpty,
              let encKey = clean.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed),
              let kw = trimmed.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) else {
            DispatchQueue.main.async { completion([]) }
            return
        }
        resolveCityInfo(near: center) { cityInfo in
            let cityRaw = {
                if let ci = cityInfo {
                    if !ci.citycode.isEmpty { return ci.citycode }
                    if !ci.adcode.isEmpty { return ci.adcode }
                    if !ci.cityName.isEmpty { return ci.cityName }
                }
                return ""
            }()
            let encCityParam: String = {
                guard !cityRaw.isEmpty, let enc = cityRaw.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) else { return "" }
                return "&city=\(enc)"
            }()
            let locParam = Self.isInAmapCoverage(center)
                ? "&location=\(String(format: "%.6f,%.6f", center.longitude, center.latitude))"
                : ""

            let group = DispatchGroup()
            let lock = NSLock()
            var rankedItems: [(rank: Int, distM: Double, sameCity: Bool, exact: Bool, item: MKMapItem)] = []
            var seenKeys = Set<String>()
            let userLoc = CLLocation(latitude: center.latitude, longitude: center.longitude)
            let userCityShort = (cityInfo?.cityName ?? "").replacingOccurrences(of: "市", with: "")

            func addItem(rank: Int, name: String, coord: CLLocationCoordinate2D, city: String, district: String, addr: String) {
                let gLat = Int(coord.latitude * 2500.0)
                let gLon = Int(coord.longitude * 2500.0)
                let key = "\(name.lowercased())_\(gLat)_\(gLon)"
                var addrDict: [String: Any] = [:]
                let streetStr = [district, addr].filter { !$0.isEmpty }.joined(separator: " · ")
                if !streetStr.isEmpty { addrDict["Street"] = streetStr }
                if !city.isEmpty { addrDict["City"] = city }
                if !district.isEmpty { addrDict["SubLocality"] = district }
                let pm = MKPlacemark(coordinate: coord, addressDictionary: addrDict.isEmpty ? nil : addrDict)
                let mi = MKMapItem(placemark: pm)
                mi.name = name
                let dM = CLLocation(latitude: coord.latitude, longitude: coord.longitude).distance(from: userLoc)
                let sameCity = !userCityShort.isEmpty && (city.contains(userCityShort) || district.contains(userCityShort))
                let exact = name.caseInsensitiveCompare(trimmed) == .orderedSame
                lock.lock()
                if seenKeys.insert(key).inserted {
                    rankedItems.append((rank: rank, distM: dM, sameCity: sameCity, exact: exact, item: mi))
                }
                lock.unlock()
            }

            // 1. v3/assistant/inputtips
            if let tipURL = URL(string: "https://restapi.amap.com/v3/assistant/inputtips?key=\(encKey)&keywords=\(kw)\(encCityParam)\(locParam)&datatype=all") {
                group.enter()
                URLSession.shared.dataTask(with: URLRequest(url: tipURL, timeoutInterval: 4.5)) { data, _, _ in
                    defer { group.leave() }
                    guard let data = data,
                          let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                          (root["status"] as? String) == "1",
                          let tips = root["tips"] as? [[String: Any]] else { return }
                    for (idx, tip) in tips.enumerated() {
                        let name = Self.optStr(tip, "name")
                        guard !name.isEmpty, let coord = Self.parseCoord(Self.optStr(tip, "location")) else { continue }
                        let distStr = Self.optStr(tip, "district")
                        let addr = Self.optStr(tip, "address")
                        addItem(rank: idx * 2 + 1, name: name, coord: coord, city: distStr, district: distStr, addr: addr)
                    }
                }.resume()
            }

            // 2. v3/place/text (extensions=all, sortrule=weight)
            if let textURL = URL(string: "https://restapi.amap.com/v3/place/text?key=\(encKey)&keywords=\(kw)\(encCityParam)\(locParam)&offset=20&page=1&extensions=all&sortrule=weight") {
                group.enter()
                URLSession.shared.dataTask(with: URLRequest(url: textURL, timeoutInterval: 5.0)) { data, _, _ in
                    defer { group.leave() }
                    guard let data = data,
                          let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                          (root["status"] as? String) == "1",
                          let pois = root["pois"] as? [[String: Any]] else { return }
                    for (idx, poi) in pois.enumerated() {
                        let name = Self.optStr(poi, "name")
                        let coord = Self.parseCoord(Self.optStr(poi, "location")) ?? Self.parseCoord(Self.optStr(poi, "entr_location"))
                        guard !name.isEmpty, let c = coord else { continue }
                        let city = Self.optStr(poi, "cityname")
                        let adname = Self.optStr(poi, "adname")
                        let biz = Self.optStr(poi, "business_area")
                        let addr = Self.optStr(poi, "address")
                        let mergedAddr = [biz, addr].filter { !$0.isEmpty }.joined(separator: " ")
                        addItem(rank: idx * 2, name: name, coord: c, city: city, district: adname, addr: mergedAddr)
                    }
                }.resume()
            }

            group.notify(queue: .main) {
                let sorted = rankedItems.sorted { a, b in
                    func bucket(_ x: (rank: Int, distM: Double, sameCity: Bool, exact: Bool, item: MKMapItem)) -> Int {
                        if x.exact && x.sameCity { return 0 }
                        if x.exact { return 1 }
                        if x.sameCity && x.distM <= 60_000 { return 2 }
                        if x.distM <= 80_000 { return 3 }
                        return 4
                    }
                    let ba = bucket(a), bb = bucket(b)
                    if ba != bb { return ba < bb }
                    if a.rank != b.rank { return a.rank < b.rank }
                    return a.distM < b.distM
                }.prefix(25).map { $0.item }
                completion(Array(sorted))
            }
        }
    }

    /// 高德官方直连驾车 (v3 + TMC实时路况 + 红绿灯 + 收费) / 步行 (v3 + 天桥地道) / 骑行 (v4)
    func fetchDirectRoutes(
        from: CLLocationCoordinate2D,
        to: CLLocationCoordinate2D,
        mode: NavigationTravelMode,
        avoidHighways: Bool,
        avoidTolls: Bool,
        routePreference: RouteStrategyPreference,
        completion: @escaping ([KOnAmapRoutePlan]) -> Void
    ) {
        let clean = userAmapWebKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, Self.isInAmapCoverage(from), Self.isInAmapCoverage(to),
              let encKey = clean.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) else {
            DispatchQueue.main.async { completion([]) }
            return
        }
        let origStr = String(format: "%.6f,%.6f", from.longitude, from.latitude)
        let destStr = String(format: "%.6f,%.6f", to.longitude, to.latitude)
        let urlStr: String
        switch mode {
        case .walking:
            urlStr = "https://restapi.amap.com/v3/direction/walking?key=\(encKey)&origin=\(origStr)&destination=\(destStr)"
        case .ebike:
            urlStr = "https://restapi.amap.com/v4/direction/bicycling?key=\(encKey)&origin=\(origStr)&destination=\(destStr)"
        default:
            let st: String = {
                if avoidHighways && avoidTolls { return "7" }
                if avoidHighways || routePreference == .avoidHighway { return "3" }
                if avoidTolls { return "1" }
                if routePreference == .highwayFirst { return "19" }
                if routePreference == .shortest { return "2" }
                return "10" // 高德综合最优多方案（含躲避拥堵）
            }()
            urlStr = "https://restapi.amap.com/v3/direction/driving?key=\(encKey)&origin=\(origStr)&destination=\(destStr)&strategy=\(st)&extensions=all"
        }
        guard let url = URL(string: urlStr) else {
            DispatchQueue.main.async { completion([]) }
            return
        }
        URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 6.5)) { data, _, _ in
            var out: [KOnAmapRoutePlan] = []
            if let data = data,
               let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                let ok: Bool = (mode == .ebike)
                    ? ((root["errcode"] as? Int) == 0 || Self.optStr(root, "errcode") == "0")
                    : (Self.optStr(root, "status") == "1")
                let paths = ok
                    ? ((root["route"] as? [String: Any])?["paths"] as? [[String: Any]]
                       ?? (root["data"] as? [String: Any])?["paths"] as? [[String: Any]])
                    : nil
                if let paths = paths {
                    for (pIdx, path) in paths.prefix(3).enumerated() {
                        let distM = Double(Self.optStr(path, "distance")) ?? 0
                        let durS = Double(Self.optStr(path, "duration")) ?? 0
                        let lights = Int(Self.optStr(path, "traffic_lights")) ?? 0
                        let tolls = Int(Double(Self.optStr(path, "tolls")) ?? 0)
                        let stratDesc = Self.optStr(path, "strategy")
                        let stepsRaw = path["steps"] as? [[String: Any]] ?? []
                        var allCoords: [CLLocationCoordinate2D] = []
                        var parsedSteps: [KOnAmapRouteStep] = []
                        var tmcPolys: [MKPolyline] = []

                        for st in stepsRaw {
                            var instr = Self.optStr(st, "instruction")
                            if instr.isEmpty { instr = "沿当前道路前进" }
                            let road = Self.optStr(st, "road")
                            let action = Self.optStr(st, "action").isEmpty ? Self.optStr(st, "assistant_action") : Self.optStr(st, "action")
                            if mode == .walking {
                                let wt = Self.walkTypeTag(Self.optStr(st, "walk_type"))
                                if !wt.isEmpty && !instr.contains(wt) {
                                    instr = "\(instr)（\(wt)）"
                                }
                            }
                            let sDist = Double(Self.optStr(st, "distance")) ?? 0
                            let sDur = Double(Self.optStr(st, "duration")) ?? 0
                            let sCoords = Self.parsePolylineCoords(Self.optStr(st, "polyline"))
                            for c in sCoords {
                                if let last = allCoords.last, abs(last.latitude - c.latitude) < 1e-7 && abs(last.longitude - c.longitude) < 1e-7 { continue }
                                allCoords.append(c)
                            }
                            if !sCoords.isEmpty {
                                parsedSteps.append(KOnAmapRouteStep(
                                    instruction: instr,
                                    road: road,
                                    action: action,
                                    distanceMeters: sDist,
                                    durationSeconds: sDur,
                                    coords: sCoords
                                ))
                            }
                            if mode == .driving, let tmcs = st["tmcs"] as? [[String: Any]] {
                                for tmc in tmcs {
                                    let tStatus = Self.optStr(tmc, "status")
                                    var tCoords = Self.parsePolylineCoords(Self.optStr(tmc, "polyline"))
                                    if tCoords.count >= 2 {
                                        let tp = MKPolyline(coordinates: &tCoords, count: tCoords.count)
                                        if tStatus.contains("拥堵") {
                                            tp.title = "TRAFFIC_RED"
                                        } else if tStatus.contains("缓行") {
                                            tp.title = "TRAFFIC_YELLOW"
                                        } else {
                                            tp.title = "TRAFFIC_GREEN"
                                        }
                                        tmcPolys.append(tp)
                                    }
                                }
                            }
                        }

                        if allCoords.count >= 2 && durS > 0 {
                            var mutCoords = allCoords
                            let mainPoly = MKPolyline(coordinates: &mutCoords, count: mutCoords.count)
                            mainPoly.title = (mode == .ebike) ? "EBIKE_CYAN_BLUE" : (mode == .walking ? "WALKING_BLUE" : "TRAFFIC_GREEN")
                            let badge: String = {
                                switch mode {
                                case .walking: return pIdx == 0 ? "高德步行推荐" : "步行备选 \(pIdx + 1)"
                                case .ebike: return pIdx == 0 ? "高德骑行推荐" : "骑行备选 \(pIdx + 1)"
                                default:
                                    let base = stratDesc.isEmpty ? (pIdx == 0 ? "高德官方推荐" : "高德备选 \(pIdx + 1)") : stratDesc
                                    var parts = [base]
                                    if lights > 0 { parts.append("🚦\(lights)灯") }
                                    if tolls > 0 { parts.append("¥\(tolls)") }
                                    return parts.joined(separator: " · ")
                                }
                            }()
                            out.append(KOnAmapRoutePlan(
                                title: badge,
                                badge: badge,
                                distanceMeters: distM,
                                durationSeconds: durS,
                                trafficLights: lights,
                                tollsYuan: tolls,
                                polyline: mainPoly,
                                tmcPolylines: tmcPolys,
                                steps: parsedSteps
                            ))
                        }
                    }
                }
            }
            DispatchQueue.main.async { completion(out) }
        }.resume()
    }

    /// 高德官方综合公交/地铁换乘（并行逆地理起点 city + 终点 cityd，解析步行/地铁/公交/铁路段、进出站口、途经站坐标与完整分段折线！）
    func fetchDirectTransitPlans(
        from: CLLocationCoordinate2D,
        to: CLLocationCoordinate2D,
        destTitle: String,
        sortStrategy: TransitSortStrategy,
        preferredVehicles: Set<TransitVehicleMode>,
        completion: @escaping ([TransitPlanOption]) -> Void
    ) {
        let clean = userAmapWebKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, Self.isInAmapCoverage(from), Self.isInAmapCoverage(to),
              let encKey = clean.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) else {
            DispatchQueue.main.async { completion([]) }
            return
        }
        let geoGroup = DispatchGroup()
        var origInfo: KOnAmapCityInfo? = nil
        var destInfo: KOnAmapCityInfo? = nil
        geoGroup.enter()
        resolveCityInfo(near: from) { info in origInfo = info; geoGroup.leave() }
        geoGroup.enter()
        resolveCityInfo(near: to) { info in destInfo = info; geoGroup.leave() }

        geoGroup.notify(queue: .global(qos: .userInitiated)) {
            let city1 = {
                if let c = origInfo {
                    if !c.citycode.isEmpty { return c.citycode }
                    if !c.adcode.isEmpty { return c.adcode }
                    if !c.cityName.isEmpty { return c.cityName }
                }
                return ""
            }()
            guard !city1.isEmpty else {
                DispatchQueue.main.async { completion([]) }
                return
            }
            let city2 = {
                if let c = destInfo {
                    if !c.citycode.isEmpty { return c.citycode }
                    if !c.adcode.isEmpty { return c.adcode }
                    if !c.cityName.isEmpty { return c.cityName }
                }
                return city1
            }()
            let encC1 = city1.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) ?? city1
            let encC2 = city2.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) ?? city2
            let allowSubway = preferredVehicles.contains(.subwayLightRail)
            let allowBus = preferredVehicles.contains(.bus)
            let strategyCode: String = {
                if allowBus && !allowSubway { return "5" } // 不坐地铁
                switch sortStrategy {
                case .fewerTransfers: return "2"
                case .lessWalking: return "3"
                case .suggested, .faster: return "0"
                }
            }()
            let origStr = String(format: "%.6f,%.6f", from.longitude, from.latitude)
            let destStr = String(format: "%.6f,%.6f", to.longitude, to.latitude)
            let urlStr = "https://restapi.amap.com/v3/direction/transit/integrated?key=\(encKey)&origin=\(origStr)&destination=\(destStr)&city=\(encC1)&cityd=\(encC2)&strategy=\(strategyCode)&nightflag=1&extensions=all"
            guard let url = URL(string: urlStr) else {
                DispatchQueue.main.async { completion([]) }
                return
            }
            URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 8.0)) { data, _, _ in
                var realPlans: [TransitPlanOption] = []
                if let data = data,
                   let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   Self.optStr(root, "status") == "1",
                   let routeObj = root["route"] as? [String: Any],
                   let transits = routeObj["transits"] as? [[String: Any]] {
                    for (idx, tr) in transits.prefix(5).enumerated() {
                        let durSec = Double(Self.optStr(tr, "duration")) ?? 0
                        let totalDistM = Double(Self.optStr(tr, "distance")) ?? 0
                        let mins = max(2, Int((durSec / 60.0).rounded()))
                        let walkM = Int(Double(Self.optStr(tr, "walking_distance")) ?? 0)
                        let costRaw = Self.optStr(tr, "cost")
                        let priceClean = costRaw.isEmpty ? "2" : costRaw.replacingOccurrences(of: ".0", with: "")

                        var stepItems: [TransitStepItem] = []
                        var lineSummary: [String] = []
                        var segPolys: [MKPolyline] = []
                        var stopPins: [MKPointAnnotation] = []
                        var allCoords: [CLLocationCoordinate2D] = []
                        var firstBoardCoord: CLLocationCoordinate2D? = nil
                        var lastAlightCoord: CLLocationCoordinate2D? = nil
                        var firstEntranceStr: String = ""
                        var totalStops = 0

                        if let segs = tr["segments"] as? [[String: Any]] {
                            for (sIdx, seg) in segs.enumerated() {
                                let entObj = seg["entrance"] as? [String: Any]
                                let extObj = seg["exit"] as? [String: Any]
                                let entName = Self.optStr(entObj, "name")
                                let extName = Self.optStr(extObj, "name")
                                let entCoord = Self.parseCoord(Self.optStr(entObj, "location"))
                                let extCoord = Self.parseCoord(Self.optStr(extObj, "location"))
                                if firstEntranceStr.isEmpty && !entName.isEmpty { firstEntranceStr = entName }

                                // 1. Walking leg
                                if let walk = seg["walking"] as? [String: Any] {
                                    let wdVal = Double(Self.optStr(walk, "distance")) ?? 0
                                    let wDurVal = Double(Self.optStr(walk, "duration")) ?? (wdVal / 1.25)
                                    var wCoords: [CLLocationCoordinate2D] = []
                                    if let wSteps = walk["steps"] as? [[String: Any]] {
                                        for ws in wSteps {
                                            let sc = Self.parsePolylineCoords(Self.optStr(ws, "polyline"))
                                            wCoords.append(contentsOf: sc)
                                            allCoords.append(contentsOf: sc)
                                        }
                                    }
                                    if wCoords.count >= 2 {
                                        var mutW = wCoords
                                        let wp = MKPolyline(coordinates: &mutW, count: mutW.count)
                                        wp.title = "TRANSIT_WALK_BLUE"
                                        segPolys.append(wp)
                                    }
                                    if wdVal > 12 {
                                        let wd = Int(wdVal)
                                        let wm = max(1, Int((wDurVal / 60.0).rounded()))
                                        let entHint = (sIdx == 0 && !entName.isEmpty) ? "前往进站口（\(entName)进）" : (sIdx == segs.count - 1 ? "步行至 \(destTitle)" : "站内/街头步行换乘")
                                        stepItems.append(TransitStepItem(
                                            kind: .walk,
                                            lineName: "步行",
                                            directionDesc: "\(entHint) · 约 \(wd) 米",
                                            fromStation: "",
                                            toStation: sIdx == segs.count - 1 ? destTitle : "",
                                            passStations: [],
                                            durationMins: wm,
                                            walkMeters: wd,
                                            doorSideDesc: "",
                                            acNotice: "",
                                            exitDesc: entName.isEmpty ? "" : "\(entName)进站",
                                            colorHex: "#888888",
                                            intervalDesc: "步行约 \(wd) 米（\(wm) 分钟）"
                                        ))
                                    }
                                }

                                // 2. Bus / Subway leg
                                if let bus = seg["bus"] as? [String: Any],
                                   let buslines = bus["buslines"] as? [[String: Any]],
                                   let bl = buslines.first {
                                    let fullName = Self.optStr(bl, "name")
                                    let lname = (fullName.components(separatedBy: "(").first ?? fullName).trimmingCharacters(in: .whitespaces)
                                    let finalLine = lname.isEmpty ? "公交/地铁" : lname
                                    let blType = Self.optStr(bl, "type")
                                    let isExplicitBus = blType.contains("公交") || finalLine.contains("公交") || finalLine.contains("专线") || finalLine.contains("快线") || finalLine.contains("高峰") || finalLine.contains("路")
                                    let isSub = !isExplicitBus && (blType.contains("地铁") || blType.contains("轻轨") || blType.contains("有轨电车") || finalLine.contains("地铁") || finalLine.contains("号线") || finalLine.contains("轻轨") || finalLine.contains("APM"))
                                    let depObj = bl["departure_stop"] as? [String: Any]
                                    let arrObj = bl["arrival_stop"] as? [String: Any]
                                    let dep = Self.optStr(depObj, "name").isEmpty ? "上车站" : Self.optStr(depObj, "name")
                                    let arr = Self.optStr(arrObj, "name").isEmpty ? "下车站" : Self.optStr(arrObj, "name")
                                    let depCoord = Self.parseCoord(Self.optStr(depObj, "location")) ?? entCoord
                                    let arrCoord = Self.parseCoord(Self.optStr(arrObj, "location")) ?? extCoord
                                    if firstBoardCoord == nil { firstBoardCoord = entCoord ?? depCoord }
                                    if let ac = arrCoord { lastAlightCoord = ac }

                                    let viaRaw = bl["via_stops"] as? [[String: Any]] ?? []
                                    var viaNames: [String] = []
                                    var viaCoords: [CLLocationCoordinate2D] = []
                                    if let dc = depCoord { viaCoords.append(dc) }
                                    for vs in viaRaw {
                                        let vn = Self.optStr(vs, "name")
                                        if !vn.isEmpty {
                                            viaNames.append(vn)
                                            if let vc = Self.parseCoord(Self.optStr(vs, "location")) { viaCoords.append(vc) }
                                        }
                                    }
                                    if let ac = arrCoord { viaCoords.append(ac) }
                                    let stopCnt = max(1, (Int(Self.optStr(bl, "via_num")) ?? viaNames.count) + 1)
                                    totalStops += stopCnt
                                    let bDur = max(2, Int((Double(Self.optStr(bl, "duration")) ?? 120) / 60.0))
                                    let stTime = Self.formatTime4(Self.optStr(bl, "start_time"))
                                    let edTime = Self.formatTime4(Self.optStr(bl, "end_time"))
                                    let flStr = (!stTime.isEmpty && !edTime.isEmpty) ? " · 首\(stTime) 末\(edTime)" : ""

                                    var bCoords = Self.parsePolylineCoords(Self.optStr(bl, "polyline"))
                                    if bCoords.count >= 2 {
                                        allCoords.append(contentsOf: bCoords)
                                        let bp = MKPolyline(coordinates: &bCoords, count: bCoords.count)
                                        bp.title = isSub ? "TRANSIT_METRO_GREEN" : "TRANSIT_BUS_BLUE"
                                        segPolys.append(bp)
                                    }
                                    if let dc = depCoord {
                                        let pin = MKPointAnnotation()
                                        pin.coordinate = dc
                                        pin.title = entName.isEmpty ? "\(dep) · \(finalLine)" : "\(dep)(\(entName)进) · \(finalLine)"
                                        pin.subtitle = isSub ? "SUBWAY_STOP_PIN" : "BUS_STOP_PIN"
                                        stopPins.append(pin)
                                    }
                                    if let ac = arrCoord {
                                        let pin = MKPointAnnotation()
                                        pin.coordinate = ac
                                        pin.title = extName.isEmpty ? "\(arr) 下车" : "\(arr)(\(extName)出)"
                                        pin.subtitle = isSub ? "SUBWAY_STOP_PIN" : "BUS_STOP_PIN"
                                        stopPins.append(pin)
                                    }

                                    let inTag = entName.isEmpty ? "" : "(\(entName)进)"
                                    let outTag = extName.isEmpty ? "" : "(\(extName)出)"
                                    lineSummary.append(finalLine)
                                    stepItems.append(TransitStepItem(
                                        kind: isSub ? .subway : .bus,
                                        lineName: finalLine,
                                        directionDesc: "\(dep)\(inTag) → \(arr)\(outTag)（\(stopCnt) 站）",
                                        fromStation: entName.isEmpty ? dep : "\(dep) (\(entName)进)",
                                        toStation: extName.isEmpty ? arr : "\(arr) (\(extName)出)",
                                        passStations: viaNames,
                                        durationMins: bDur,
                                        walkMeters: 0,
                                        doorSideDesc: isSub ? "地铁列车" : "前门上车",
                                        acNotice: isSub ? "🚇 高德官方地铁\(flStr)" : "🚌 高德官方公交\(flStr)",
                                        exitDesc: extName.isEmpty ? "\(arr) 下车" : "\(arr) 下车 · \(extName)出站",
                                        colorHex: isSub ? Self.metroColorHex(for: finalLine) : "#1E88E5",
                                        intervalDesc: "约 \(bDur) 分钟 · 途经 \(stopCnt) 站\(flStr)",
                                        departureCoord: entCoord ?? depCoord,
                                        arrivalCoord: arrCoord,
                                        stopCoords: viaCoords
                                    ))
                                }

                                // 3. Railway (城际/高铁)
                                if let rail = seg["railway"] as? [String: Any] {
                                    let rName = Self.optStr(rail, "name")
                                    let rTrip = Self.optStr(rail, "trip")
                                    let label = [rTrip, rName].filter { !$0.isEmpty }.joined(separator: " ")
                                    let depObj = rail["departure_stop"] as? [String: Any]
                                    let arrObj = rail["arrival_stop"] as? [String: Any]
                                    let dep = Self.optStr(depObj, "name")
                                    let arr = Self.optStr(arrObj, "name")
                                    if !dep.isEmpty && !arr.isEmpty {
                                        let dc = Self.parseCoord(Self.optStr(depObj, "location"))
                                        let ac = Self.parseCoord(Self.optStr(arrObj, "location"))
                                        if firstBoardCoord == nil { firstBoardCoord = dc }
                                        if let ac = ac { lastAlightCoord = ac }
                                        var rCoords: [CLLocationCoordinate2D] = []
                                        if let dc = dc { rCoords.append(dc) }
                                        var rViaNames: [String] = []
                                        if let rVias = rail["via_stops"] as? [[String: Any]] {
                                            for vs in rVias {
                                                let vn = Self.optStr(vs, "name")
                                                if !vn.isEmpty { rViaNames.append(vn) }
                                                if let vc = Self.parseCoord(Self.optStr(vs, "location")) { rCoords.append(vc) }
                                            }
                                        }
                                        if let ac = ac { rCoords.append(ac) }
                                        if rCoords.count >= 2 {
                                            allCoords.append(contentsOf: rCoords)
                                            let rp = MKPolyline(coordinates: &rCoords, count: rCoords.count)
                                            rp.title = "TRANSIT_MTR_CYAN"
                                            segPolys.append(rp)
                                        }
                                        let rDur = max(5, Int((Double(Self.optStr(rail, "time")) ?? 1800) / 60.0))
                                        let trainTitle = label.isEmpty ? "城际铁路" : label
                                        lineSummary.append(trainTitle)
                                        stepItems.append(TransitStepItem(
                                            kind: .intercity,
                                            lineName: trainTitle,
                                            directionDesc: "\(dep) → \(arr)",
                                            fromStation: dep,
                                            toStation: arr,
                                            passStations: rViaNames,
                                            durationMins: rDur,
                                            walkMeters: 0,
                                            doorSideDesc: "城际/高铁",
                                            acNotice: "🚄 高德官方城际铁路",
                                            exitDesc: "\(arr) 下车",
                                            colorHex: "#7C3AED",
                                            intervalDesc: "约 \(rDur) 分钟",
                                            departureCoord: dc,
                                            arrivalCoord: ac,
                                            stopCoords: rCoords
                                        ))
                                    }
                                }
                            }
                        }

                        let summary = lineSummary.isEmpty ? "步行直达" : lineSummary.joined(separator: " → ")
                        let startDesc: String = {
                            if let firstRide = stepItems.first(where: { $0.kind != .walk }) {
                                return firstRide.fromStation
                            }
                            return firstEntranceStr.isEmpty ? "步行出发" : "\(firstEntranceStr)进站"
                        }()
                        realPlans.append(TransitPlanOption(
                            title: "\(mins)分钟 · \(summary)",
                            badge: idx == 0 ? "高德官方推荐" : "高德备选 \(idx + 1)",
                            totalMinutes: mins,
                            totalStations: totalStops,
                            transferCount: max(0, lineSummary.count - 1),
                            walkMeters: walkM,
                            priceYuan: priceClean,
                            startExitDesc: startDesc,
                            warningNotice: "✅ 高德官方实时换乘（步行 \(walkM) 米 · ¥\(priceClean)）",
                            realtimeArrivalText: "\(summary) · 约 \(mins) 分钟",
                            steps: stepItems,
                            amapSegmentPolylines: segPolys,
                            amapStopAnnotations: stopPins,
                            amapBoardingCoord: firstBoardCoord,
                            amapAlightingCoord: lastAlightCoord,
                            amapTotalDistanceMeters: totalDistM
                        ))
                    }
                }
                DispatchQueue.main.async { completion(realPlans) }
            }.resume()
        }
    }

    func cleanupLocalCaches() -> String {
        let fm = FileManager.default
        guard let caches = fm.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return "✅ 缓存已处于最佳状态"
        }
        var freedBytes: Int64 = 0
        for folder in ["KOnAudioLRU", "MusicLRU", "com.apple.nsurlsessiond", "tmp_tts"] {
            let target = caches.appendingPathComponent(folder)
            if fm.fileExists(atPath: target.path) {
                if let items = try? fm.subpathsOfDirectory(atPath: target.path) {
                    for p in items {
                        if let attrs = try? fm.attributesOfItem(atPath: target.appendingPathComponent(p).path),
                           let sz = attrs[.size] as? Int64 {
                            freedBytes += sz
                        }
                    }
                }
                if folder == "KOnAudioLRU" {
                    KOnAudioDiskCache.shared.clearAll()
                } else {
                    try? fm.removeItem(at: target)
                }
            }
        }
        let mb = Double(freedBytes) / 1048576.0
        return String(format: "✅ 已释放本地缓存 %.1f MB（已保留核心离线语音包）", mb)
    }
}

// ============================================================================
// 3. iOS 精简设置面板（高德直连 Key + 缓存清理，零后台开销）
// ============================================================================
struct KOnDrivingSmartSheetView: View {
    @ObservedObject var audioManager: AudioPlayerManager
    @ObservedObject var amapClient = KOnAmapDirectClient.shared
    @ObservedObject private var qqBinder = KOnQQCoinBinder.shared
    @Environment(\.dismiss) private var dismiss

    @State private var amapKeyDraft: String = KOnAmapDirectClient.shared.userAmapWebKey
    @State private var cacheTip: String = "清理音乐与临时缓存，释放 iPhone 存储空间"
    @State private var qqInputDraft: String = KOnQQCoinBinder.shared.qqUid
    @State private var qqCodeDraft: String = ""

    var body: some View {
        NavigationView {
            ScrollView {
                VStack(spacing: 14) {
                    // 0. 个人账号：登录 / 绑定 QQ（棋牌室 · 车队 · 群金币）
                    smartCard("🪙 登录 / 绑定 QQ 账号（棋牌室 · 车队 · 群金币）") {
                        if qqBinder.isBound {
                            Text("✅ 已绑定 QQ：\(qqBinder.qqUid) · 当前群金币：\(qqBinder.coins) 🪙")
                                .font(.caption.bold())
                                .foregroundColor(.green)
                        } else {
                            Text("绑定 QQ 账号后可用于在线棋牌室群金币结算与远程车队云端联机。")
                                .font(.caption)
                                .foregroundColor(.gray)
                        }
                        HStack(spacing: 6) {
                            TextField("输入 QQ 号", text: $qqInputDraft)
                                .textFieldStyle(.roundedBorder)
                                .keyboardType(.numberPad)
                            Button("发验证码") { qqBinder.requestCode(qq: qqInputDraft) }
                                .buttonStyle(.borderedProminent)
                                .disabled(qqBinder.isBusy)
                        }
                        HStack(spacing: 6) {
                            TextField("6位机器人私聊验证码", text: $qqCodeDraft)
                                .textFieldStyle(.roundedBorder)
                                .keyboardType(.numberPad)
                            Button("确认绑定") {
                                qqBinder.verifyCode(qq: qqInputDraft, code: qqCodeDraft) { ok in
                                    if ok { qqCodeDraft = "" }
                                }
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(.green)
                            .disabled(qqBinder.isBusy)
                        }
                        if !qqBinder.statusText.isEmpty {
                            Text(qqBinder.statusText)
                                .font(.caption2)
                                .foregroundColor(.yellow)
                        }
                        if qqBinder.isBound {
                            HStack(spacing: 10) {
                                Button("🔄 刷新金币") { qqBinder.refreshCoins(manual: true) }
                                    .buttonStyle(.bordered)
                                    .disabled(qqBinder.isBusy)
                                Button("解除绑定", role: .destructive) { qqBinder.unbind() }
                                    .buttonStyle(.bordered)
                                    .disabled(qqBinder.isBusy)
                            }
                        }
                    }

                    // 1. 高德用户自填 Web Service Key 直连
                    smartCard("🗺️ 高德 Web 服务 API Key（手机直连·零 VPS）") {
                        Text("前往 lbs.amap.com 申请免费「Web服务」Key 填入后，搜索地点将 100% 手机直连高德官方；留空则自动使用 Apple MapKit。")
                            .font(.caption)
                            .foregroundColor(.gray)
                        TextField("粘贴你的高德 Web 服务 Key...", text: $amapKeyDraft)
                            .textFieldStyle(.roundedBorder)
                            .autocapitalization(.none)
                            .disableAutocorrection(true)
                        HStack(spacing: 8) {
                            Button("保存") {
                                amapClient.userAmapWebKey = amapKeyDraft
                                amapClient.statusMessage = amapKeyDraft.trimmingCharacters(in: .whitespaces).isEmpty
                                    ? "已清空，已切回 Apple MapKit"
                                    : "✅ 已保存！搜索地点将直连高德官方"
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(.green)

                            Button("测试直连") {
                                amapClient.statusMessage = "正在直连高德官方校验 Key..."
                                amapClient.testKey(amapKeyDraft) { _, _ in }
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(.blue)

                            Button("清空") {
                                amapKeyDraft = ""
                                amapClient.userAmapWebKey = ""
                                amapClient.statusMessage = "已清空高德 Key"
                            }
                            .buttonStyle(.bordered)
                        }
                        Text(amapClient.statusMessage)
                            .font(.caption2)
                            .foregroundColor(.yellow)
                    }

                    // 2. 缓存与存储清理
                    smartCard("🧹 本地缓存一键瘦身") {
                        HStack {
                            Text(cacheTip).font(.caption).foregroundColor(.gray)
                            Spacer()
                            Button("一键清理") {
                                cacheTip = amapClient.cleanupLocalCaches()
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                }
                .padding()
            }
            .background(Color(red: 0.08, green: 0.09, blue: 0.13).ignoresSafeArea())
            .navigationTitle("⚡ 高德直连与缓存")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("完成") { dismiss() }
                }
            }
        }
        .preferredColorScheme(.dark)
    }

    @ViewBuilder
    private func smartCard<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.subheadline.bold())
                .foregroundColor(.white)
            content()
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(Color(red: 0.13, green: 0.15, blue: 0.21))
        .cornerRadius(12)
    }
}

// ============================================================================
// 4. 樱丘大推理（2.5D Three.js 轻音版鹅鸭杀 · 新加坡 VPS 四端联机 + 五角色离线语音桥接）
// ============================================================================

// ============================================================================
// 5B. iOS 15+ Face-to-Face LAN WebSocket Relay + Bonjour/UDP Discovery
// ============================================================================
@available(iOS 13.0, *)
final class KOnDeductionLanRelay {
    static let wsPort: UInt16 = 47810
    static let udpPort: UInt16 = 47811
    private static let bonjourType = "_kon-gd._tcp"

    private final class PeerConn {
        let id = UUID()
        let conn: NWConnection
        var roomCode: String = ""
        init(_ conn: NWConnection) { self.conn = conn }
    }

    private struct DiscoveredLanRoom {
        let key: String
        let code: String
        let host: String
        let ip: String
        let wsPort: Int
        var lastSeen: TimeInterval
    }

    private let queue = DispatchQueue(label: "com.htt.deduction.lanrelay", qos: .userInitiated)
    private let scanFlagLock = NSLock()
    private var listener: NWListener?
    private var browser: NWBrowser?
    private var udpAdvTimer: DispatchSourceTimer?
    private var udpSocketFd: Int32 = -1
    private var udpScanFd: Int32 = -1
    private var _isScanning: Bool = false
    private var isScanning: Bool {
        get { scanFlagLock.lock(); defer { scanFlagLock.unlock() }; return _isScanning }
        set { scanFlagLock.lock(); _isScanning = newValue; scanFlagLock.unlock() }
    }
    private var peers: [UUID: PeerConn] = [:]
    private var discovered: [String: DiscoveredLanRoom] = [:]
    private var currentRoomCode: String = "104"
    private var currentHostName: String = "房主"

    var onHostStateChanged: (([String: Any]) -> Void)?
    var onRoomsUpdated: (([[String: Any]]) -> Void)?

    private func stopHostLocked() {
        udpAdvTimer?.cancel()
        udpAdvTimer = nil
        if udpSocketFd >= 0 { close(udpSocketFd); udpSocketFd = -1 }
        listener?.cancel()
        listener = nil
        for (_, p) in peers { p.conn.cancel() }
        peers.removeAll()
    }

    func startHost(roomCode: String, hostName: String) {
        let cleanRoom = roomCode.trimmingCharacters(in: .whitespacesAndNewlines)
        let targetRoom = cleanRoom.isEmpty ? "104" : cleanRoom
        let cleanHost = hostName.trimmingCharacters(in: .whitespacesAndNewlines)
        let targetHost = cleanHost.isEmpty ? "轻音房主" : cleanHost

        queue.async { [weak self] in
            guard let self = self else { return }
            self.stopHostLocked()
            self.currentRoomCode = targetRoom
            self.currentHostName = targetHost

            let wsOpts = NWProtocolWebSocket.Options()
            wsOpts.autoReplyPing = true
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            params.defaultProtocolStack.applicationProtocols.insert(wsOpts, at: 0)

            guard let port = NWEndpoint.Port(rawValue: Self.wsPort) else { return }
            do {
                let l = try NWListener(using: params, on: port)
                let svcName = "HTT-GD-\(self.currentRoomCode)-\(String(self.currentHostName.prefix(8)))"
                l.service = NWListener.Service(name: svcName, type: Self.bonjourType)
                l.stateUpdateHandler = { [weak self] st in
                    guard let self = self else { return }
                    switch st {
                    case .ready:
                        let ip = KOnLanSyncServer.getLocalWiFiIP() ?? "127.0.0.1"
                        self.startUdpAdvertiser(ip: ip)
                        let payload: [String: Any] = [
                            "active": true,
                            "ip": ip,
                            "port": Int(Self.wsPort),
                            "room": self.currentRoomCode,
                            "wsUrl": "ws://\(ip):\(Self.wsPort)",
                            "localWsUrl": "ws://127.0.0.1:\(Self.wsPort)"
                        ]
                        DispatchQueue.main.async { self.onHostStateChanged?(payload) }
                    case .failed(let err):
                        let payload: [String: Any] = ["active": false, "error": "iOS 局域网建房失败: \(err.localizedDescription)"]
                        DispatchQueue.main.async { self.onHostStateChanged?(payload) }
                    default:
                        break
                    }
                }
                l.newConnectionHandler = { [weak self] conn in
                    self?.acceptPeer(conn)
                }
                l.start(queue: self.queue)
                self.listener = l
            } catch {
                let payload: [String: Any] = ["active": false, "error": "iOS 局域网建房失败: \(error.localizedDescription)"]
                DispatchQueue.main.async { self.onHostStateChanged?(payload) }
            }
        }
    }

    func stopHost() {
        queue.async { [weak self] in
            self?.stopHostLocked()
        }
    }

    func startScan() {
        stopScan()
        queue.async { [weak self] in
            guard let self = self else { return }
            self.discovered.removeAll()
            self.isScanning = true

            // 1. Bonjour browser (_kon-gd._tcp)
            let desc = NWBrowser.Descriptor.bonjour(type: Self.bonjourType, domain: "local.")
            let b = NWBrowser(for: desc, using: .tcp)
            b.browseResultsChangedHandler = { [weak self] results, _ in
                guard let self = self else { return }
                for r in results {
                    if case .service(let name, _, _, _) = r.endpoint {
                        self.resolveBonjourEndpoint(r.endpoint, serviceName: name)
                    }
                }
            }
            b.start(queue: self.queue)
            self.browser = b

            // 2. UDP listener on 47811 (discovers Android & iOS broadcast beacons)
            let fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
            if fd >= 0 {
                var yes: Int32 = 1
                setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
                setsockopt(fd, SOL_SOCKET, SO_REUSEPORT, &yes, socklen_t(MemoryLayout<Int32>.size))
                var tv = timeval(tv_sec: 1, tv_usec: 0)
                setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
                var addr = sockaddr_in()
                addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
                addr.sin_family = sa_family_t(AF_INET)
                addr.sin_port = Self.udpPort.bigEndian
                addr.sin_addr.s_addr = in_addr_t(0)
                let bound = withUnsafePointer(to: &addr) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                        bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                    }
                }
                if bound == 0 {
                    self.udpScanFd = fd
                    DispatchQueue.global(qos: .utility).async { [weak self] in
                        self?.udpReceiveLoop(fd: fd)
                    }
                } else {
                    close(fd)
                }
            }
        }
    }

    func stopScan() {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.isScanning = false
            self.browser?.cancel()
            self.browser = nil
            // Signal recvfrom() to wake up via shutdown() instead of closing fd out from under udpReceiveLoop
            if self.udpScanFd >= 0 {
                Darwin.shutdown(self.udpScanFd, SHUT_RDWR)
                self.udpScanFd = -1
            }
        }
    }

    func shutdown() {
        stopHost()
        stopScan()
    }

    deinit {
        udpAdvTimer?.cancel()
        if udpSocketFd >= 0 { close(udpSocketFd); udpSocketFd = -1 }
        if udpScanFd >= 0 { Darwin.shutdown(udpScanFd, SHUT_RDWR); udpScanFd = -1 }
        listener?.cancel()
        browser?.cancel()
        for (_, p) in peers { p.conn.cancel() }
    }

    private func startUdpAdvertiser(ip: String) {
        udpAdvTimer?.cancel()
        if udpSocketFd >= 0 { close(udpSocketFd); udpSocketFd = -1 }
        let fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
        guard fd >= 0 else { return }
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_BROADCAST, &yes, socklen_t(MemoryLayout<Int32>.size))
        udpSocketFd = fd

        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now(), repeating: 1.4)
        timer.setEventHandler { [weak self] in
            guard let self = self, self.udpSocketFd >= 0 else { return }
            let curIp = KOnLanSyncServer.getLocalWiFiIP() ?? ip
            let obj: [String: Any] = [
                "type": "kon_gd_room",
                "code": self.currentRoomCode,
                "host": self.currentHostName,
                "ip": curIp,
                "wsPort": Int(Self.wsPort)
            ]
            guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
            var bcast = sockaddr_in()
            bcast.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
            bcast.sin_family = sa_family_t(AF_INET)
            bcast.sin_port = Self.udpPort.bigEndian
            bcast.sin_addr.s_addr = in_addr_t(0xFFFFFFFF)
            data.withUnsafeBytes { rawBuf in
                guard let base = rawBuf.baseAddress else { return }
                withUnsafePointer(to: &bcast) {
                    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                        _ = sendto(self.udpSocketFd, base, data.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                    }
                }
            }
        }
        timer.resume()
        udpAdvTimer = timer
    }

    private func udpReceiveLoop(fd: Int32) {
        defer { close(fd) }
        var buf = [UInt8](repeating: 0, count: 1024)
        while isScanning {
            var srcAddr = sockaddr_in()
            var srcLen = socklen_t(MemoryLayout<sockaddr_in>.size)
            let n = withUnsafeMutablePointer(to: &srcAddr) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    recvfrom(fd, &buf, buf.count, 0, $0, &srcLen)
                }
            }
            if n < 0 {
                if errno == EBADF || errno == EINVAL || errno == ENOTCONN || errno == ESHUTDOWN { break }
                continue
            }
            if n == 0 { break }
            if n > 0 {
                let data = Data(buf[0..<n])
                if let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                   (obj["type"] as? String) == "kon_gd_room" {
                    let ip = (obj["ip"] as? String) ?? ""
                    let port = (obj["wsPort"] as? Int) ?? Int(Self.wsPort)
                    let code = (obj["code"] as? String) ?? "104"
                    let host = (obj["host"] as? String) ?? "房主"
                    if !ip.isEmpty {
                        queue.async { [weak self] in
                            guard let self = self else { return }
                            let key = "\(ip):\(port)"
                            self.discovered[key] = DiscoveredLanRoom(key: key, code: code, host: host, ip: ip, wsPort: port, lastSeen: Date().timeIntervalSince1970)
                            self.emitRooms()
                        }
                    }
                }
            }
        }
    }

    private func resolveBonjourEndpoint(_ endpoint: NWEndpoint, serviceName: String) {
        let conn = NWConnection(to: endpoint, using: .tcp)
        conn.stateUpdateHandler = { [weak self] st in
            guard let self = self else { return }
            if case .ready = st {
                if let remote = conn.currentPath?.remoteEndpoint,
                   case .hostPort(let host, let port) = remote {
                    let ipRaw = "\(host)".components(separatedBy: "%").first ?? ""
                    let parts = serviceName.components(separatedBy: "-")
                    let code = parts.count >= 3 ? parts[2] : "104"
                    let hName = parts.count >= 4 ? parts[3] : serviceName
                    if !ipRaw.isEmpty && !ipRaw.contains(":") {
                        let pInt = Int(port.rawValue)
                        let key = "\(ipRaw):\(pInt)"
                        self.discovered[key] = DiscoveredLanRoom(key: key, code: code, host: hName, ip: ipRaw, wsPort: pInt, lastSeen: Date().timeIntervalSince1970)
                        self.emitRooms()
                    }
                }
                conn.cancel()
            } else if case .failed = st {
                conn.cancel()
            }
        }
        conn.start(queue: queue)
    }

    private func emitRooms() {
        let now = Date().timeIntervalSince1970
        discovered = discovered.filter { now - $0.value.lastSeen < 10.0 }
        let arr: [[String: Any]] = discovered.values.map { r in
            [
                "code": r.code,
                "host": r.host,
                "ip": r.ip,
                "wsPort": r.wsPort,
                "wsUrl": "ws://\(r.ip):\(r.wsPort)"
            ]
        }
        DispatchQueue.main.async { self.onRoomsUpdated?(arr) }
    }

    private func acceptPeer(_ conn: NWConnection) {
        let peer = PeerConn(conn)
        peers[peer.id] = peer
        conn.stateUpdateHandler = { [weak self] st in
            if case .failed = st {
                self?.peers.removeValue(forKey: peer.id)
                conn.cancel()
            } else if case .cancelled = st {
                self?.peers.removeValue(forKey: peer.id)
            }
        }
        conn.start(queue: queue)
        receiveNextMessage(from: peer)
    }

    private func receiveNextMessage(from peer: PeerConn) {
        peer.conn.receiveMessage { [weak self] data, context, _, err in
            guard let self = self else { return }
            if err != nil {
                self.peers.removeValue(forKey: peer.id)
                peer.conn.cancel()
                return
            }
            if let data = data, !data.isEmpty, let raw = String(data: data, encoding: .utf8) {
                self.handleRelayMessage(from: peer, raw: raw)
            }
            if let wsMeta = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata,
               wsMeta.opcode == .close {
                self.peers.removeValue(forKey: peer.id)
                peer.conn.cancel()
                return
            }
            self.receiveNextMessage(from: peer)
        }
    }

    private func sendText(_ text: String, to peer: PeerConn) {
        let meta = NWProtocolWebSocket.Metadata(opcode: .text)
        let ctx = NWConnection.ContentContext(identifier: "text", metadata: [meta])
        peer.conn.send(content: Data(text.utf8), contentContext: ctx, isComplete: true, completion: .idempotent)
    }

    private func handleRelayMessage(from sender: PeerConn, raw: String) {
        guard let data = raw.data(using: .utf8),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
        let kind = (obj["kind"] as? String) ?? (obj["type"] as? String) ?? ""
        let room = ((obj["roomCode"] as? String) ?? (obj["room"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()

        if kind == "convoy_ping" || kind == "ping" {
            let pong: [String: Any] = [
                "kind": "convoy_pong",
                "t": obj["t"] ?? Int(Date().timeIntervalSince1970 * 1000),
                "roomCode": sender.roomCode
            ]
            if let pd = try? JSONSerialization.data(withJSONObject: pong),
               let ps = String(data: pd, encoding: .utf8) {
                sendText(ps, to: sender)
            }
            return
        }
        if kind == "leaveRoom" {
            sender.roomCode = ""
            return
        }
        if !room.isEmpty { sender.roomCode = room }
        guard !sender.roomCode.isEmpty else { return }
        for (id, peer) in peers where id != sender.id && peer.roomCode == sender.roomCode {
            sendText(raw, to: peer)
        }
    }
}

final class HttDeductionWebView: WKWebView {
    private var lastReportedSize: CGSize = .zero
    private var pendingResizeWork: DispatchWorkItem?
    var isPageReady: Bool = false
    var isDismantled: Bool = false

    override func layoutSubviews() {
        super.layoutSubviews()
        notifyResizeIfNeeded()
    }

    func markDismantled() {
        isDismantled = true
        isPageReady = false
        pendingResizeWork?.cancel()
        pendingResizeWork = nil
    }

    func notifyResizeIfNeeded(force: Bool = false) {
        guard isPageReady, !isDismantled else { return }
        let sz = bounds.size
        guard sz.width.isFinite, sz.height.isFinite, sz.width > 10, sz.height > 10 else { return }
        if force || abs(sz.width - lastReportedSize.width) > 0.5 || abs(sz.height - lastReportedSize.height) > 0.5 {
            lastReportedSize = sz
            let w = Int(round(sz.width))
            let h = Int(round(sz.height))
            let js = "window.__httForceResize && window.__httForceResize(\(w), \(h));"
            evaluateJavaScript(js, completionHandler: nil)
            pendingResizeWork?.cancel()
            let item = DispatchWorkItem { [weak self] in
                guard let self = self, self.isPageReady, !self.isDismantled else { return }
                let s2 = self.bounds.size
                guard s2.width.isFinite, s2.height.isFinite, s2.width > 10, s2.height > 10 else { return }
                let js2 = "window.__httForceResize && window.__httForceResize(\(Int(round(s2.width))), \(Int(round(s2.height))));"
                self.evaluateJavaScript(js2, completionHandler: nil)
            }
            pendingResizeWork = item
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.18, execute: item)
        }
    }
}

private final class WeakDeductionScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) {
        self.target = target
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

struct KOnSakuragaokaDeductionView: UIViewRepresentable {
    // Plain reference (not @ObservedObject) so high-frequency GPS/audio publishes never thrash WKWebView updateUIView during WebGL boot
    let manager: AudioPlayerManager
    var onExit: () -> Void

    private static let queryValueAllowed: CharacterSet = {
        var cs = CharacterSet.urlQueryAllowed
        cs.remove(charactersIn: "&=+#")
        return cs
    }()

    func makeCoordinator() -> Coordinator {
        Coordinator(manager: manager, onExit: onExit)
    }

    func makeUIView(context: Context) -> HttDeductionWebView {
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.userContentController.add(WeakDeductionScriptMessageHandler(context.coordinator), name: "httDeduction")
        // Guard private KVC key so WebKit updates can never throw an uncatchable NSUndefinedKeyException
        if cfg.preferences.responds(to: NSSelectorFromString("_setAllowFileAccessFromFileURLs:"))
            || cfg.preferences.responds(to: NSSelectorFromString("setAllowFileAccessFromFileURLs:")) {
            cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")
        }
        let wv = HttDeductionWebView(frame: .zero, configuration: cfg)
        context.coordinator.webView = wv
        wv.navigationDelegate = context.coordinator
        wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        wv.isOpaque = false
        wv.backgroundColor = UIColor(red: 0.08, green: 0.10, blue: 0.14, alpha: 1.0)
        wv.scrollView.isScrollEnabled = false
        wv.scrollView.bounces = false
        if #available(iOS 11.0, *) {
            wv.scrollView.contentInsetAdjustmentBehavior = .never
        }

        let nick = (UserDefaults.standard.string(forKey: "kon_ddz_nickname") ?? "轻音部员")
            .addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) ?? "HTT"
        let charRaw = manager.selectedCharacter == .all ? "yui" : manager.selectedCharacter.rawValue
        KOnServerConfig.restorePersistedIfNeeded()
        let wsUrl = KOnServerConfig.isConfigured ? KOnServerConfig.wssDdzURL : ""
        let encWs = wsUrl.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) ?? ""

        let qqBinder = KOnQQCoinBinder.shared
        let qqBoundStr = qqBinder.isBound ? "1" : "0"
        let qqCoinsStr = "\(qqBinder.coins)"
        let qqUidStr = qqBinder.qqUid.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) ?? ""
        let grAudio = KOnGameRoomAudioEngine.shared
        let bgmOnStr = grAudio.bgmEnabled ? "1" : "0"
        let bgmVolStr = "\(Int(round(grAudio.bgmVolume * 100)))"

        if let htmlURL = Bundle.main.url(forResource: "sakuragaoka_deduction", withExtension: "html", subdirectory: "deduction") {
            let dirURL = htmlURL.deletingLastPathComponent()
            var comps = URLComponents(url: htmlURL, resolvingAgainstBaseURL: false)
            comps?.percentEncodedQuery = "plat=ios&nick=\(nick)&charKey=\(charRaw)&ws=\(encWs)&qqBound=\(qqBoundStr)&qqCoins=\(qqCoinsStr)&qqUid=\(qqUidStr)&bgmOn=\(bgmOnStr)&bgmVol=\(bgmVolStr)"
            if let finalURL = comps?.url {
                context.coordinator.initialLoadURL = finalURL
                context.coordinator.initialReadDirURL = dirURL
                wv.loadFileURL(finalURL, allowingReadAccessTo: dirURL)
            } else {
                context.coordinator.initialLoadURL = htmlURL
                context.coordinator.initialReadDirURL = dirURL
                wv.loadFileURL(htmlURL, allowingReadAccessTo: dirURL)
            }
        } else {
            let fallbackHTML = """
            <!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
            <body style="margin:0;background:#111520;color:#fff;font-family:-apple-system,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px;">
            <h2 style="color:#facc15;margin:0 0 10px;">⚠️ 樱丘大推理资源缺失</h2>
            <p style="opacity:.85;max-width:420px;">未在应用包中找到 deduction/sakuragaoka_deduction.html，请重新安装完整安装包。</p>
            <button onclick="window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.httDeduction.postMessage({action:'exit'})" style="margin-top:16px;padding:12px 28px;border-radius:12px;border:none;background:#facc15;color:#111;font-weight:900;font-size:15px;">返回放课后棋牌室</button>
            </body></html>
            """
            wv.loadHTMLString(fallbackHTML, baseURL: nil)
        }
        qqBinder.refreshCoins { [weak coordinator = context.coordinator] in
            coordinator?.pushQQCoinStateToWeb()
        }
        return wv
    }

    func updateUIView(_ uiView: HttDeductionWebView, context: Context) {
        uiView.notifyResizeIfNeeded()
    }

    static func dismantleUIView(_ uiView: HttDeductionWebView, coordinator: Coordinator) {
        uiView.markDismantled()
        coordinator.shutdownLan()
        uiView.navigationDelegate = nil
        uiView.stopLoading()
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "httDeduction")
        uiView.loadHTMLString("", baseURL: nil)
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        let manager: AudioPlayerManager
        let onExit: () -> Void
        weak var webView: HttDeductionWebView?
        var initialLoadURL: URL?
        var initialReadDirURL: URL?
        private var lanRelay: AnyObject?
        private var crashRecoveryAttempts: Int = 0
        private var backgroundTaskID: UIBackgroundTaskIdentifier = .invalid

        init(manager: AudioPlayerManager, onExit: @escaping () -> Void) {
            self.manager = manager
            self.onExit = onExit
            super.init()
            NotificationCenter.default.addObserver(self, selector: #selector(handleAppDidEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(handleAppWillEnterForeground), name: UIApplication.willEnterForegroundNotification, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(handleAppDidBecomeActive), name: UIApplication.didBecomeActiveNotification, object: nil)
        }

        deinit {
            NotificationCenter.default.removeObserver(self)
            endBackgroundKeepAliveTask()
        }

        private func beginBackgroundKeepAliveTask() {
            guard backgroundTaskID == .invalid else { return }
            backgroundTaskID = UIApplication.shared.beginBackgroundTask(withName: "KOnDeductionKeepAlive") { [weak self] in
                DispatchQueue.main.async { self?.endBackgroundKeepAliveTask() }
            }
        }

        private func endBackgroundKeepAliveTask() {
            guard backgroundTaskID != .invalid else { return }
            let tid = backgroundTaskID
            backgroundTaskID = .invalid
            UIApplication.shared.endBackgroundTask(tid)
        }

        @objc private func handleAppDidEnterBackground() {
            guard let wv = webView, !wv.isDismantled else { return }
            // Keep WKWebView WebSocket + LAN relay alive as long as iOS permits; NEVER disconnect or forfeit!
            beginBackgroundKeepAliveTask()
        }

        @objc private func handleAppWillEnterForeground() {
            endBackgroundKeepAliveTask()
            resumeWebSocketInForeground()
        }

        @objc private func handleAppDidBecomeActive() {
            endBackgroundKeepAliveTask()
            resumeWebSocketInForeground()
        }

        private func resumeWebSocketInForeground() {
            DispatchQueue.main.async { [weak self] in
                guard let self = self, let wv = self.webView, wv.isPageReady, !wv.isDismantled else { return }
                wv.evaluateJavaScript("window.__httAppForeground && window.__httAppForeground();", completionHandler: nil)
                if KOnQQCoinBinder.shared.isBound {
                    KOnQQCoinBinder.shared.refreshCoins { [weak self] in
                        self?.pushQQCoinStateToWeb()
                    }
                }
            }
        }

        func pushQQCoinStateToWeb() {
            DispatchQueue.main.async { [weak self] in
                guard let wv = self?.webView, wv.isPageReady, !wv.isDismantled else { return }
                let qb = KOnQQCoinBinder.shared
                let payload: [String: Any] = ["bound": qb.isBound, "coins": qb.coins, "uid": qb.qqUid]
                if let data = try? JSONSerialization.data(withJSONObject: payload),
                   let json = String(data: data, encoding: .utf8) {
                    wv.evaluateJavaScript("window.__httQQCoinState && window.__httQQCoinState(\(json));", completionHandler: nil)
                }
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            if let hwv = webView as? HttDeductionWebView, !hwv.isDismantled {
                hwv.isPageReady = true
                hwv.notifyResizeIfNeeded(force: true)
            }
            pushQQCoinStateToWeb()
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            if let hwv = webView as? HttDeductionWebView {
                guard !hwv.isDismantled else { return }
                hwv.isPageReady = false
            }
            // Bounded recovery with backoff so iOS Jetsam kills never enter an infinite reload crash loop
            crashRecoveryAttempts += 1
            if crashRecoveryAttempts <= 2 {
                let delay = Double(crashRecoveryAttempts) * 0.45
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self, weak webView] in
                    guard let self = self, let wv = webView else { return }
                    if let hwv = wv as? HttDeductionWebView, hwv.isDismantled { return }
                    if let url = self.initialLoadURL, let dir = self.initialReadDirURL {
                        wv.loadFileURL(url, allowingReadAccessTo: dir)
                    } else {
                        wv.reload()
                    }
                }
            } else {
                let fallbackHTML = """
                <!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
                <body style="margin:0;background:#111520;color:#fff;font-family:-apple-system,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;text-align:center;padding:24px;">
                <h2 style="color:#facc15;margin:0 0 10px;">⚠️ 樱丘大推理渲染进程内存不足</h2>
                <p style="opacity:.85;max-width:440px;">系统内存紧张导致 WebKit 渲染中断，请关闭部分后台应用后重新进入。</p>
                <button onclick="window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.httDeduction.postMessage({action:'exit'})" style="margin-top:16px;padding:12px 28px;border-radius:12px;border:none;background:#facc15;color:#111;font-weight:900;font-size:15px;">返回放课后棋牌室</button>
                </body></html>
                """
                webView.loadHTMLString(fallbackHTML, baseURL: nil)
            }
        }

        private func ensureLanRelay() -> AnyObject? {
            if #available(iOS 13.0, *) {
                if let existing = lanRelay as? KOnDeductionLanRelay { return existing }
                let relay = KOnDeductionLanRelay()
                relay.onHostStateChanged = { [weak self] payload in
                    guard let wv = self?.webView,
                          let data = try? JSONSerialization.data(withJSONObject: payload),
                          let json = String(data: data, encoding: .utf8) else { return }
                    wv.evaluateJavaScript("window.__httLanHostState && window.__httLanHostState(\(json));", completionHandler: nil)
                }
                relay.onRoomsUpdated = { [weak self] rooms in
                    guard let wv = self?.webView,
                          let data = try? JSONSerialization.data(withJSONObject: rooms),
                          let json = String(data: data, encoding: .utf8) else { return }
                    wv.evaluateJavaScript("window.__httLanRoomsUpdated && window.__httLanRoomsUpdated(\(json));", completionHandler: nil)
                }
                lanRelay = relay
                return relay
            }
            return nil
        }

        func shutdownLan() {
            NotificationCenter.default.removeObserver(self)
            endBackgroundKeepAliveTask()
            if #available(iOS 13.0, *) {
                (lanRelay as? KOnDeductionLanRelay)?.shutdown()
            }
            lanRelay = nil
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any],
                  let action = body["action"] as? String else { return }
            if action == "exit" {
                shutdownLan()
                DispatchQueue.main.async { self.onExit() }
                return
            }
            if #available(iOS 13.0, *) {
                if action == "lan_host_start" {
                    let rc = (body["roomCode"] as? String) ?? "104"
                    let hn = (body["hostName"] as? String) ?? "轻音房主"
                    (ensureLanRelay() as? KOnDeductionLanRelay)?.startHost(roomCode: rc, hostName: hn)
                    return
                }
                if action == "lan_host_stop" {
                    (lanRelay as? KOnDeductionLanRelay)?.stopHost()
                    return
                }
                if action == "lan_scan_start" {
                    (ensureLanRelay() as? KOnDeductionLanRelay)?.startScan()
                    return
                }
                if action == "lan_scan_stop" {
                    (lanRelay as? KOnDeductionLanRelay)?.stopScan()
                    return
                }
            }
            if action == "bgm_settings" {
                let enabled = (body["enabled"] as? Bool) ?? true
                let vol = (body["volume"] as? Double).map { Float($0) } ?? KOnGameRoomAudioEngine.shared.bgmVolume
                KOnGameRoomAudioEngine.shared.setBgmFromWeb(enabled: enabled, volume: vol)
                return
            }
            if action == "qq_coin_query" || action == "qq_coin_settle" {
                pushQQCoinStateToWeb()
                KOnQQCoinBinder.shared.refreshCoins { [weak self] in
                    self?.pushQQCoinStateToWeb()
                }
                return
            }
            if action == "voice" {
                // Character voices are intentionally muted in Game Room games (replaced by K-ON! BGM + crisp SFX).
                return
            }
        }
    }
}
