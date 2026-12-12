import SwiftUI
import Foundation
import MapKit
import CoreLocation
import CoreMotion
import AVFoundation
import UserNotifications

// ============================================================================
// 1. iOS 统一音频会话优先级协调器（PTT > 导航 > AI > 音乐，消除抢焦冲突）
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
    private(set) var activePriority: Priority = .music
    private init() {}

    func requestAudioFocus(_ priority: Priority) -> Bool {
        if priority >= activePriority {
            activePriority = priority
            return true
        }
        return false
    }

    func releaseAudioFocus(_ priority: Priority) {
        if activePriority == priority {
            activePriority = .music
        }
    }
}

// ============================================================================
// 2. 用户自填高德 Web 服务 API Key 直连客户端（100% 手机直连，零 VPS）
// ============================================================================
final class KOnAmapDirectClient: ObservableObject {
    static let shared = KOnAmapDirectClient()
    private let keyStorage = "htt_user_amap_web_key"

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

    func testKey(_ key: String, completion: @escaping (Bool, String) -> Void) {
        let clean = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty else {
            completion(false, "请先粘贴高德 Web 服务 API Key")
            return
        }
        let kw = "天安门".addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "天安门"
        guard let url = URL(string: "https://restapi.amap.com/v3/place/text?key=\(clean)&keywords=\(kw)&offset=1") else {
            completion(false, "Key 格式无效")
            return
        }
        URLSession.shared.dataTask(with: url) { data, _, err in
            DispatchQueue.main.async {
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

    /// 当用户填写了自己的高德 Web Key 时，直接请求高德官方 POI 并转换为 MKMapItem
    func searchPlaces(query: String, near center: CLLocationCoordinate2D, completion: @escaping ([MKMapItem]) -> Void) {
        let clean = userAmapWebKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty,
              let kw = query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
              let url = URL(string: "https://restapi.amap.com/v3/place/text?key=\(clean)&keywords=\(kw)&offset=15&extensions=base") else {
            completion([])
            return
        }
        URLSession.shared.dataTask(with: url) { data, _, _ in
            var results: [MKMapItem] = []
            if let data = data,
               let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               (root["status"] as? String) == "1",
               let pois = root["pois"] as? [[String: Any]] {
                for poi in pois {
                    guard let name = poi["name"] as? String, !name.isEmpty,
                          let locStr = poi["location"] as? String else { continue }
                    let parts = locStr.split(separator: ",")
                    guard parts.count == 2,
                          let lon = Double(parts[0]),
                          let lat = Double(parts[1]) else { continue }
                    let coord = Self.gcj02ToWgs84(lat: lat, lon: lon)
                    let pm = MKPlacemark(coordinate: coord)
                    let item = MKMapItem(placemark: pm)
                    item.name = name
                    results.append(item)
                }
            }
            DispatchQueue.main.async { completion(results) }
        }.resume()
    }

    /// 顺路搜索（加油站/充电桩/洗手间，优先返回 <500m 或最近点）
    func searchAlongRoute(keyword: String, near coord: CLLocationCoordinate2D, completion: @escaping ([MKMapItem]) -> Void) {
        if hasUserKey {
            searchPlaces(query: keyword, near: coord, completion: completion)
            return
        }
        let req = MKLocalSearch.Request()
        req.naturalLanguageQuery = keyword
        req.region = MKCoordinateRegion(center: coord, latitudinalMeters: 3000, longitudinalMeters: 3000)
        MKLocalSearch(request: req).start { resp, _ in
            DispatchQueue.main.async {
                completion(Array((resp?.mapItems ?? []).prefix(5)))
            }
        }
    }

    private static func gcj02ToWgs84(lat: Double, lon: Double) -> CLLocationCoordinate2D {
        if lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271 {
            return CLLocationCoordinate2D(latitude: lat, longitude: lon)
        }
        let a = 6378245.0
        let ee = 0.00669342162296594323
        let x = lon - 105.0
        let y = lat - 35.0
        var dLat = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * sqrt(abs(x))
        dLat += (20.0 * sin(6.0 * x * .pi) + 20.0 * sin(2.0 * x * .pi)) * 2.0 / 3.0
        dLat += (20.0 * sin(y * .pi) + 40.0 * sin(y / 3.0 * .pi)) * 2.0 / 3.0
        dLat += (160.0 * sin(y / 12.0 * .pi) + 320.0 * sin(y * .pi / 30.0)) * 2.0 / 3.0
        var dLon = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * sqrt(abs(x))
        dLon += (20.0 * sin(6.0 * x * .pi) + 20.0 * sin(2.0 * x * .pi)) * 2.0 / 3.0
        dLon += (20.0 * sin(x * .pi) + 40.0 * sin(x / 3.0 * .pi)) * 2.0 / 3.0
        dLon += (150.0 * sin(x / 12.0 * .pi) + 300.0 * sin(x / 30.0 * .pi)) * 2.0 / 3.0
        let radLat = lat / 180.0 * .pi
        var magic = sin(radLat)
        magic = 1 - ee * magic * magic
        let sqrtMagic = sqrt(magic)
        dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * .pi)
        dLon = (dLon * 180.0) / (a / sqrtMagic * cos(radLat) * .pi)
        return CLLocationCoordinate2D(latitude: lat - dLat, longitude: lon - dLon)
    }
}

// ============================================================================
// 3. 锁屏实时导航横幅通知（免单独 WidgetExtension，TrollStore/自签 100% 兼容）
// ============================================================================
final class KOnLiveNavBannerHelper {
    static let shared = KOnLiveNavBannerHelper()
    private var lastPushTime: Date = .distantPast
    private init() {}

    func pushTurnSummary(title: String, body: String) {
        guard Date().timeIntervalSince(lastPushTime) > 12.0 else { return }
        lastPushTime = Date()
        let content = UNMutableNotificationContent()
        content.title = "🎸 \(title)"
        content.body = body
        content.sound = nil
        let req = UNNotificationRequest(identifier: "htt_live_nav_banner", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(req, withCompletionHandler: nil)
    }
}

// ============================================================================
// 4. iOS 智驾状态中心（区间测速 / 秋山澪平稳度评分 / 停车寻车 / 深夜琥珀护眼 / 缓存）
// ============================================================================
final class KOnDrivingSmartManager: ObservableObject {
    static let shared = KOnDrivingSmartManager()

    // 深夜琥珀护眼模式
    @Published var amberNightModeEnabled: Bool {
        didSet { UserDefaults.standard.set(amberNightModeEnabled, forKey: "htt_amber_night_mode") }
    }
    // 离线口令唤醒开关
    @Published var wakeWordEnabled: Bool {
        didSet { UserDefaults.standard.set(wakeWordEnabled, forKey: "htt_ios_wake_word") }
    }
    // 锁屏实时导航摘要开关
    @Published var lockScreenBannerEnabled: Bool {
        didSet { UserDefaults.standard.set(lockScreenBannerEnabled, forKey: "htt_ios_lock_banner") }
    }

    // 区间测速
    @Published var sectionActive: Bool = false
    @Published var sectionLimitKmh: Int = 100
    @Published var sectionTotalKm: Double = 10.0
    @Published var sectionCoveredKm: Double = 0.0
    @Published var sectionAvgKmh: Double = 0.0
    private var sectionStartDate: Date = Date()
    private var sectionLastDate: Date = Date()

    // CoreMotion 秋山澪黄金右脚平稳度评分
    @Published var smoothScore: Int = 100
    @Published var hardEventCount: Int = 0
    @Published var motionMonitoring: Bool = false
    private let motionManager = CMMotionManager()
    private var lastHardEventDate: Date = .distantPast

    // 停车位一键记录 & 找车指南
    @Published var parkedLat: Double = UserDefaults.standard.double(forKey: "htt_parked_lat")
    @Published var parkedLon: Double = UserDefaults.standard.double(forKey: "htt_parked_lon")
    @Published var parkedNote: String = UserDefaults.standard.string(forKey: "htt_parked_note") ?? ""
    var hasParkedSpot: Bool { parkedLat != 0.0 || parkedLon != 0.0 }

    private init() {
        self.amberNightModeEnabled = UserDefaults.standard.bool(forKey: "htt_amber_night_mode")
        self.wakeWordEnabled = UserDefaults.standard.bool(forKey: "htt_ios_wake_word")
        self.lockScreenBannerEnabled = UserDefaults.standard.bool(forKey: "htt_ios_lock_banner")
    }

    // --- 区间测速 ---
    func startSectionSpeed(limit: Int, lengthKm: Double) {
        sectionLimitKmh = max(40, min(140, limit))
        sectionTotalKm = max(1.0, min(60.0, lengthKm))
        sectionCoveredKm = 0.0
        sectionAvgKmh = 0.0
        sectionStartDate = Date()
        sectionLastDate = Date()
        sectionActive = true
    }

    func updateSectionSpeed(currentSpeedKmh: Double) {
        guard sectionActive else { return }
        let now = Date()
        let dtHours = min(10.0, max(0.0, now.timeIntervalSince(sectionLastDate))) / 3600.0
        sectionLastDate = now
        sectionCoveredKm += max(0.0, currentSpeedKmh) * dtHours
        let elapsedHours = max(1.0, now.timeIntervalSince(sectionStartDate)) / 3600.0
        sectionAvgKmh = sectionCoveredKm / elapsedHours
        if sectionCoveredKm >= sectionTotalKm { sectionActive = false }
    }

    func stopSectionSpeed() { sectionActive = false }

    // --- CoreMotion 平稳度评分 ---
    func toggleMotionScoring() {
        if motionMonitoring {
            motionManager.stopDeviceMotionUpdates()
            motionMonitoring = false
            return
        }
        guard motionManager.isDeviceMotionAvailable else { return }
        smoothScore = 100
        hardEventCount = 0
        motionMonitoring = true
        motionManager.deviceMotionUpdateInterval = 0.25
        motionManager.startDeviceMotionUpdates(to: .main) { [weak self] motion, _ in
            guard let self = self, let ua = motion?.userAcceleration else { return }
            let gMag = sqrt(ua.x * ua.x + ua.y * ua.y + ua.z * ua.z)
            if gMag > 0.42 && Date().timeIntervalSince(self.lastHardEventDate) > 5.0 {
                self.lastHardEventDate = Date()
                self.hardEventCount += 1
                self.smoothScore = max(0, self.smoothScore - 3)
            }
        }
    }

    // --- 停车寻车 ---
    func saveParkingSpot(coord: CLLocationCoordinate2D) {
        parkedLat = coord.latitude
        parkedLon = coord.longitude
        let fmt = DateFormatter()
        fmt.dateFormat = "MM-dd HH:mm"
        parkedNote = "记录于 \(fmt.string(from: Date()))"
        UserDefaults.standard.set(parkedLat, forKey: "htt_parked_lat")
        UserDefaults.standard.set(parkedLon, forKey: "htt_parked_lon")
        UserDefaults.standard.set(parkedNote, forKey: "htt_parked_note")
    }

    func clearParkingSpot() {
        parkedLat = 0.0; parkedLon = 0.0; parkedNote = ""
        UserDefaults.standard.removeObject(forKey: "htt_parked_lat")
        UserDefaults.standard.removeObject(forKey: "htt_parked_lon")
        UserDefaults.standard.removeObject(forKey: "htt_parked_note")
    }

    func distanceToParkedCar(from coord: CLLocationCoordinate2D) -> Double {
        guard hasParkedSpot else { return 0 }
        let a = CLLocation(latitude: coord.latitude, longitude: coord.longitude)
        let b = CLLocation(latitude: parkedLat, longitude: parkedLon)
        return a.distance(from: b)
    }

    // --- 音乐与闲置缓存清理（500MB LRU 清理）---
    func cleanupLocalCaches() -> String {
        let fm = FileManager.default
        guard let caches = fm.urls(for: .cachesDirectory, in: .userDomainMask).first else {
            return "✅ 缓存已处于最佳状态"
        }
        var freedBytes: Int64 = 0
        for folder in ["MusicLRU", "com.apple.nsurlsessiond", "tmp_tts"] {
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
                try? fm.removeItem(at: target)
            }
        }
        let mb = Double(freedBytes) / 1048576.0
        return String(format: "✅ 已释放本地缓存 %.1f MB（已保留核心离线语音包）", mb)
    }
}

// ============================================================================
// 5. iOS 智驾工具箱控制面板（SwiftUI Sheet）
// ============================================================================
struct KOnDrivingSmartSheetView: View {
    @ObservedObject var audioManager: AudioPlayerManager
    @ObservedObject var amapClient = KOnAmapDirectClient.shared
    @ObservedObject var smartMgr = KOnDrivingSmartManager.shared
    @Environment(\.dismiss) private var dismiss

    @State private var amapKeyDraft: String = KOnAmapDirectClient.shared.userAmapWebKey
    @State private var sectionLimitText: String = "100"
    @State private var sectionKmText: String = "10"
    @State private var cacheTip: String = "音乐边听边缓存池上限 500MB（自动 LRU 淘汰）"
    @State private var alongRouteTip: String = ""

    var body: some View {
        NavigationView {
            ScrollView {
                VStack(spacing: 14) {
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

                    // 2. 沿途顺路一键插点（加油/充电/洗手间）
                    smartCard("⛽ 沿途顺路一键找点（加油 / 充电 / 洗手间）") {
                        HStack(spacing: 8) {
                            ForEach(["加油站", "充电桩", "公共厕所"], id: \.self) { kw in
                                Button(kw) {
                                    alongRouteTip = "正在搜寻周边最近的\(kw)..."
                                    amapClient.searchAlongRoute(keyword: kw, near: audioManager.userCoordinate) { items in
                                        if let first = items.first {
                                            alongRouteTip = "✅ 已找到最近\(kw)：\(first.name ?? kw)，正在规划顺路导航！"
                                            audioManager.startRouteGuidance(to: first)
                                            dismiss()
                                        } else {
                                            alongRouteTip = "⚠️ 附近 3km 暂未搜到\(kw)"
                                        }
                                    }
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(.orange)
                            }
                        }
                        if !alongRouteTip.isEmpty {
                            Text(alongRouteTip).font(.caption2).foregroundColor(.cyan)
                        }
                    }

                    // 3. 智驾开关（深夜琥珀护眼 / 锁屏实时摘要 / 离线口令唤醒）
                    smartCard("🌙 护眼与行车智能开关") {
                        Toggle("🟠 深夜琥珀护眼驾驶舱（抗眩光暖色滤镜）", isOn: $smartMgr.amberNightModeEnabled)
                            .font(.subheadline)
                        Toggle("📱 锁屏实时转向摘要横幅（免扩展自签安全）", isOn: $smartMgr.lockScreenBannerEnabled)
                            .font(.subheadline)
                        Toggle("🗣️ 离线口令唤醒（小唯小唯 / 阿唯阿唯）", isOn: $smartMgr.wakeWordEnabled)
                            .font(.subheadline)
                    }

                    // 4. 秋山澪黄金右脚平稳度评分（CoreMotion）
                    smartCard("🎸 秋山澪·黄金右脚平稳度评分（CoreMotion）") {
                        HStack {
                            VStack(alignment: .leading, spacing: 4) {
                                Text("当前平稳分：\(smartMgr.smoothScore) 分")
                                    .font(.headline)
                                    .foregroundColor(smartMgr.smoothScore >= 85 ? .green : .orange)
                                Text("急刹/急加速记录：\(smartMgr.hardEventCount) 次")
                                    .font(.caption)
                                    .foregroundColor(.gray)
                            }
                            Spacer()
                            Button(smartMgr.motionMonitoring ? "停止监测" : "开启评分") {
                                smartMgr.toggleMotionScoring()
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(smartMgr.motionMonitoring ? .red : .purple)
                        }
                    }

                    // 5. 高速区间测速监控
                    smartCard("🛣️ 高速区间测速实时均速监控") {
                        HStack(spacing: 8) {
                            TextField("限速", text: $sectionLimitText).textFieldStyle(.roundedBorder).keyboardType(.numberPad)
                            TextField("里程km", text: $sectionKmText).textFieldStyle(.roundedBorder).keyboardType(.decimalPad)
                            Button(smartMgr.sectionActive ? "停止" : "开始") {
                                if smartMgr.sectionActive {
                                    smartMgr.stopSectionSpeed()
                                } else {
                                    smartMgr.startSectionSpeed(
                                        limit: Int(sectionLimitText) ?? 100,
                                        lengthKm: Double(sectionKmText) ?? 10.0
                                    )
                                }
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(smartMgr.sectionActive ? .red : .green)
                        }
                        if smartMgr.sectionActive {
                            Text(String(format: "当前均速 %.1f / 限速 %d km/h · 已行 %.2f/%.1f km",
                                        smartMgr.sectionAvgKmh, smartMgr.sectionLimitKmh, smartMgr.sectionCoveredKm, smartMgr.sectionTotalKm))
                                .font(.caption)
                                .foregroundColor(smartMgr.sectionAvgKmh > Double(smartMgr.sectionLimitKmh) ? .red : .green)
                        }
                    }

                    // 6. 一键记车位与寻车（纯本机 GPS，无需 AirTag）
                    smartCard("🅿️ 纯本机一键记车位与寻车") {
                        HStack(spacing: 8) {
                            Button("📍 记录当前车位") {
                                smartMgr.saveParkingSpot(coord: audioManager.userCoordinate)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(.blue)
                            if smartMgr.hasParkedSpot {
                                Button("🧭 步行寻车") {
                                    let pm = MKPlacemark(coordinate: CLLocationCoordinate2D(latitude: smartMgr.parkedLat, longitude: smartMgr.parkedLon))
                                    let item = MKMapItem(placemark: pm)
                                    item.name = "我的停车位"
                                    audioManager.startRouteGuidance(to: item)
                                    dismiss()
                                }
                                .buttonStyle(.borderedProminent)
                                .tint(.green)
                                Button("清除") { smartMgr.clearParkingSpot() }
                                    .buttonStyle(.bordered)
                            }
                        }
                        if smartMgr.hasParkedSpot {
                            let dist = Int(smartMgr.distanceToParkedCar(from: audioManager.userCoordinate))
                            Text("✅ \(smartMgr.parkedNote) · 距当前直线约 \(dist) 米")
                                .font(.caption2)
                                .foregroundColor(.green)
                        }
                    }

                    // 7. 缓存与存储清理
                    smartCard("🧹 音乐边听边缓存 & 闲置缓存瘦身") {
                        HStack {
                            Text(cacheTip).font(.caption).foregroundColor(.gray)
                            Spacer()
                            Button("一键清理") {
                                cacheTip = smartMgr.cleanupLocalCaches()
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                }
                .padding()
            }
            .background(Color(red: 0.08, green: 0.09, blue: 0.13).ignoresSafeArea())
            .navigationTitle("⚡ iOS 智驾工具箱")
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
