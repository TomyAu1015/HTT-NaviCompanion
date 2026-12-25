import SwiftUI
import UIKit
import Combine
import AVFoundation
import CoreLocation
import MapKit
import Network
import AudioToolbox

// ============================================================================
// Shared Speech Helper (优先调用云端 CosyVoice2 / Sherpa 轻音少女声线，彻底告别机器人音)
// ============================================================================
final class KOnCreativeSpeechHelper: NSObject, AVSpeechSynthesizerDelegate {
    static let shared = KOnCreativeSpeechHelper()
    private let synth = AVSpeechSynthesizer()

    private override init() {
        super.init()
        synth.delegate = self
    }

    func speak(_ text: String) {
        stop()
        let hasCloudOrPack = !KOnLocalLLMManager.shared.effectiveCloudTtsEndpoint().isEmpty ||
                             !KOnLocalLLMManager.shared.activeVoicePackName.isEmpty
        if hasCloudOrPack {
            KOnLocalLLMManager.shared.speakPartyLine(text)
            return
        }
        AudioSessionCoordinator.shared.acquireDuck(reason: "creative_speech")
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: "zh-CN")
        u.rate = 0.50
        synth.speak(u)
    }

    func stop() {
        KOnLocalLLMManager.shared.stopPartyVoice()
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        AudioSessionCoordinator.shared.releaseDuck(reason: "creative_speech")
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        AudioSessionCoordinator.shared.releaseDuck(reason: "creative_speech")
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        AudioSessionCoordinator.shared.releaseDuck(reason: "creative_speech")
    }
}

private func konHaversineMeters(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
    CLLocation(latitude: lat1, longitude: lon1).distance(from: CLLocation(latitude: lat2, longitude: lon2))
}

// ============================================================================
// 1. 客厅大屏计分板 局域网 HTTP 投屏服务
// ============================================================================
final class KOnPartyLiveBoardServer: ObservableObject {
    static let shared = KOnPartyLiveBoardServer()
    @Published var isRunning: Bool = false
    @Published var castURL: String = ""
    @Published var currentGameTitle: String = "放课后派对" { didSet { syncSnapshot() } }
    @Published var currentRoundInfo: String = "等待开局" { didSet { syncSnapshot() } }
    @Published var currentBanner: String = "欢迎来到放课后茶会派对！" { didSet { syncSnapshot() } }
    @Published var alivePlayers: [String] = [] { didSet { syncSnapshot() } }
    @Published var eliminatedLog: [String] = [] { didSet { syncSnapshot() } }
    @Published var lastPunishment: String = "暂无惩罚记录" { didSet { syncSnapshot() } }
    @Published var pendingPunishmentPlayer: String = ""

    private struct BoardSnapshot {
        var title: String = "放课后派对"
        var roundInfo: String = "等待开局"
        var banner: String = "欢迎来到放课后茶会派对！"
        var alive: [String] = []
        var eliminated: [String] = []
        var punishment: String = "暂无惩罚记录"
    }
    private let snapLock = NSLock()
    private var snapshot = BoardSnapshot()

    private func syncSnapshot() {
        snapLock.lock()
        snapshot = BoardSnapshot(
            title: currentGameTitle,
            roundInfo: currentRoundInfo,
            banner: currentBanner,
            alive: alivePlayers,
            eliminated: eliminatedLog,
            punishment: lastPunishment
        )
        snapLock.unlock()
    }

    private var listener: NWListener?
    private let queue = DispatchQueue(label: "com.tomy.htt.liveboard")

    deinit {
        listener?.cancel()
    }

    func getLocalIP() -> String {
        var address = "127.0.0.1"
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        if getifaddrs(&ifaddr) == 0, let first = ifaddr {
            var ptr: UnsafeMutablePointer<ifaddrs>? = first
            while let cur = ptr {
                let flags = Int32(cur.pointee.ifa_flags)
                if let ifaAddr = cur.pointee.ifa_addr {
                    let addr = ifaAddr.pointee
                    if (flags & (IFF_UP | IFF_RUNNING | IFF_LOOPBACK)) == (IFF_UP | IFF_RUNNING),
                       addr.sa_family == UInt8(AF_INET) {
                        var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                        if getnameinfo(ifaAddr, socklen_t(addr.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
                            let ip = String(cString: host)
                            if ip.hasPrefix("192.168.") || ip.hasPrefix("10.") || ip.hasPrefix("172.") {
                                address = ip
                                break
                            }
                        }
                    }
                }
                ptr = cur.pointee.ifa_next
            }
            freeifaddrs(ifaddr)
        }
        return address
    }

    func start() {
        guard !isRunning else { return }
        syncSnapshot()
        guard let port = NWEndpoint.Port(rawValue: 8765) else { return }
        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            let l = try NWListener(using: params, on: port)
            l.stateUpdateHandler = { [weak self] st in
                guard let self = self else { return }
                DispatchQueue.main.async {
                    switch st {
                    case .ready:
                        self.isRunning = true
                        self.castURL = "http://\(self.getLocalIP()):8765"
                    case .failed, .cancelled:
                        self.isRunning = false
                        self.castURL = ""
                    default:
                        break
                    }
                }
            }
            l.newConnectionHandler = { [weak self] conn in self?.handle(conn) }
            l.start(queue: queue)
            listener = l
        } catch {
            DispatchQueue.main.async {
                self.isRunning = false
                self.castURL = ""
            }
        }
    }

    func stop() {
        listener?.cancel()
        listener = nil
        DispatchQueue.main.async {
            self.isRunning = false
            self.castURL = ""
        }
    }

    private func handle(_ conn: NWConnection) {
        conn.start(queue: queue)
        conn.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] _, _, _, _ in
            guard let self = self else { conn.cancel(); return }
            let html = self.buildHtml()
            let body = html.data(using: .utf8) ?? Data()
            let header = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
            var resp = header.data(using: .utf8) ?? Data()
            resp.append(body)
            conn.send(content: resp, completion: .contentProcessed { _ in conn.cancel() })
        }
    }

    private func esc(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
    }

    private func buildHtml() -> String {
        snapLock.lock()
        let snap = snapshot
        snapLock.unlock()
        let aliveHtml = snap.alive.isEmpty ? "<span class='tag'>暂无玩家</span>" : snap.alive.map { "<span class='tag alive'>\(esc($0))</span>" }.joined()
        let elimHtml = snap.eliminated.isEmpty ? "<li style='opacity:.6'>暂无淘汰记录</li>" : snap.eliminated.map { "<li>\(esc($0))</li>" }.joined()
        return """
        <!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="2"><title>放课后派对 · 客厅大屏计分板</title><style>body{margin:0;background:#140b24;color:#fff;font-family:-apple-system,sans-serif;padding:24px}.card{background:#23133d;border:2px solid #fad048;border-radius:18px;padding:20px;margin-bottom:18px}h1{color:#fad048;margin:0 0 8px;font-size:28px}.sub{font-size:18px;opacity:.9}.tag{display:inline-block;padding:8px 16px;margin:6px;border-radius:20px;background:#3e2469;font-weight:bold;font-size:18px}.alive{border:1px solid #81c784;color:#c8e6c9}ul{padding-left:20px;font-size:18px;line-height:1.7}.punish{color:#ff8a80;font-size:20px;font-weight:bold}</style></head><body><div class="card"><h1>🎉 \(esc(snap.title))</h1><div class="sub">\(esc(snap.roundInfo)) · \(esc(snap.banner))</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">👥 当前存活玩家</h2><div>\(aliveHtml)</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">📋 淘汰与战况记录</h2><ul>\(elimHtml)</ul></div><div class="card"><h2 style="color:#fad048;margin-top:0">🎡 最新惩罚转盘</h2><div class="punish">\(esc(snap.punishment))</div></div></body></html>
        """
    }
}

// ============================================================================
// 2. 放课后惩罚转盘（已移除一键登记扣20QQ金币）
// ============================================================================
struct KOnPartyPunishmentWheelView: View {
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    private let kItemsKey = "htt_party_wheel_items_v1"
    private let defaultItems = [
        "模仿平泽唯喊一句「我是笨蛋唯！」",
        "模仿田井中律元气敲空气架子鼓 10 秒",
        "清唱 10 秒轻音歌曲《Don't say lazy》",
        "给右手边玩家倒一杯红茶或饮料",
        "真心话：说出最近一次社死经历",
        "摆一个轻音部经典 Pose 合影",
        "用轻音角色口吻夸奖全桌每个人一句",
        "安全过关！免除本次惩罚 🎉"
    ]
    @State private var wheelItems: [String] = []
    @State private var customInput: String = ""
    @State private var targetPlayer: String = "本局输家"
    @State private var isSpinning: Bool = false
    @State private var spinGeneration: Int = 0
    @State private var highlightedIdx: Int = 0
    @State private var resultText: String = "点击启动转盘，决定本局输家惩罚！"

    private func loadItems() {
        if let saved = UserDefaults.standard.stringArray(forKey: kItemsKey), !saved.isEmpty {
            wheelItems = saved
        } else {
            wheelItems = defaultItems
        }
        let pending = KOnPartyLiveBoardServer.shared.pendingPunishmentPlayer
        if !pending.isEmpty { targetPlayer = pending }
    }

    private func spinWheel() {
        guard !isSpinning, !wheelItems.isEmpty else { return }
        isSpinning = true
        spinGeneration += 1
        let myGen = spinGeneration
        let totalSteps = 18 + Int.random(in: 0..<wheelItems.count)
        var step = 0
        func tick() {
            guard myGen == spinGeneration, !wheelItems.isEmpty else {
                isSpinning = false
                return
            }
            if step < totalSteps {
                highlightedIdx = (highlightedIdx + 1) % wheelItems.count
                step += 1
                let delaySec = 0.05 + Double(step) * 0.011
                DispatchQueue.main.asyncAfter(deadline: .now() + delaySec) { tick() }
            } else {
                let safeIdx = max(0, min(wheelItems.count - 1, highlightedIdx))
                let chosen = wheelItems[safeIdx]
                resultText = "🎯 \(targetPlayer) 抽中：\(chosen)"
                KOnPartyLiveBoardServer.shared.lastPunishment = resultText
                KOnCreativeSpeechHelper.shared.speak("\(targetPlayer) 抽中惩罚：\(chosen)")
                isSpinning = false
            }
        }
        tick()
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                KOnPartyWheelHeaderCardView(
                    httGold: httGold,
                    resultText: resultText,
                    targetPlayer: $targetPlayer,
                    isSpinning: isSpinning,
                    onSpin: spinWheel
                )
                KOnPartyWheelPoolCardView(
                    httGold: httGold,
                    wheelItems: $wheelItems,
                    highlightedIdx: $highlightedIdx,
                    customInput: $customInput,
                    isSpinning: isSpinning,
                    kItemsKey: kItemsKey
                )
            }
            .padding(14)
        }
        .onAppear { loadItems() }
        .onDisappear {
            spinGeneration += 1
            isSpinning = false
            KOnCreativeSpeechHelper.shared.stop()
        }
    }
}

private struct KOnPartyWheelHeaderCardView: View {
    let httGold: Color
    let resultText: String
    @Binding var targetPlayer: String
    let isSpinning: Bool
    let onSpin: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            Text("🎡 放课后派对惩罚转盘")
                .font(.system(size: 16, weight: .heavy))
                .foregroundColor(httGold)
            Text(resultText)
                .font(.system(size: 14, weight: .bold))
                .foregroundColor(.white)
                .multilineTextAlignment(.center)
            TextField("受罚玩家昵称", text: $targetPlayer)
                .textFieldStyle(RoundedBorderTextFieldStyle())
                .foregroundColor(.primary)
            Button(action: onSpin) {
                Text(isSpinning ? "🎰 转盘高速旋转中..." : "🎲 启动惩罚转盘")
                    .font(.system(size: 15, weight: .heavy))
                    .foregroundColor(.black)
                    .frame(maxWidth: .infinity)
                    .frame(height: 46)
                    .background(httGold)
                    .cornerRadius(12)
            }
            .disabled(isSpinning)
        }
        .padding(14)
        .background(Color(red: 0.17, green: 0.08, blue: 0.27))
        .cornerRadius(16)
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(httGold, lineWidth: 1.5))
    }
}

private struct KOnPartyWheelPoolCardView: View {
    let httGold: Color
    @Binding var wheelItems: [String]
    @Binding var highlightedIdx: Int
    @Binding var customInput: String
    let isSpinning: Bool
    let kItemsKey: String

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("📝 惩罚词条池（可自定义增删）")
                .font(.system(size: 13, weight: .bold))
                .foregroundColor(httGold)
            ForEach(Array(wheelItems.enumerated()), id: \.offset) { idx, item in
                KOnPartyWheelItemRowView(
                    idx: idx,
                    item: item,
                    isHighlighted: idx == highlightedIdx,
                    canDelete: wheelItems.count > 2,
                    isSpinning: isSpinning,
                    httGold: httGold,
                    onDelete: {
                        guard !isSpinning, wheelItems.indices.contains(idx) else { return }
                        wheelItems.remove(at: idx)
                        if highlightedIdx >= wheelItems.count { highlightedIdx = max(0, wheelItems.count - 1) }
                        UserDefaults.standard.set(wheelItems, forKey: kItemsKey)
                    }
                )
            }
            HStack(spacing: 8) {
                TextField("添加自定义惩罚词条", text: $customInput)
                    .textFieldStyle(RoundedBorderTextFieldStyle())
                    .foregroundColor(.primary)
                Button("添加") {
                    let c = customInput.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !c.isEmpty && wheelItems.count < 20 {
                        wheelItems.append(c)
                        UserDefaults.standard.set(wheelItems, forKey: kItemsKey)
                        customInput = ""
                    }
                }
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(httGold).foregroundColor(.black).cornerRadius(8).font(.system(size: 12, weight: .bold))
            }
        }
        .padding(12).background(Color.white.opacity(0.08)).cornerRadius(14)
    }
}

private struct KOnPartyWheelItemRowView: View {
    let idx: Int
    let item: String
    let isHighlighted: Bool
    let canDelete: Bool
    let isSpinning: Bool
    let httGold: Color
    let onDelete: () -> Void

    var body: some View {
        HStack {
            Text("\(idx + 1). \(item)").font(.system(size: 12)).foregroundColor(.white)
            Spacer()
            if canDelete {
                Button("✕", action: onDelete)
                    .disabled(isSpinning)
                    .foregroundColor(isSpinning ? .gray : .red)
                    .font(.system(size: 12, weight: .bold))
            }
        }
        .padding(.horizontal, 10).padding(.vertical, 8)
        .background(isHighlighted ? Color.purple.opacity(0.75) : Color.white.opacity(0.06))
        .cornerRadius(10)
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(isHighlighted ? httGold : Color.clear, lineWidth: 1.5))
    }
}

// ============================================================================
// 3. 主页当前定位实时天气管理器 (替代限速播报条)
// ============================================================================
struct KOnHourlyWeatherItem: Identifiable {
    let id = UUID()
    let time: String
    let emoji: String
    let tempText: String
    let desc: String
}

final class KOnHomeWeatherManager: ObservableObject {
    static let shared = KOnHomeWeatherManager()
    @Published var emoji: String = "🌤️"
    @Published var tempText: String = "--°C"
    @Published var conditionLabel: String = "定位天气"
    @Published var summaryText: String = "点击获取定位天气"
    @Published var tipText: String = "出发前看看天气吧～"
    @Published var isRefreshing: Bool = false
    @Published var showDetailSheet: Bool = false

    // Today's Weather Details
    @Published var feelsLikeText: String = "--°C"
    @Published var highLowText: String = "--° / --°"
    @Published var humidityText: String = "--%"
    @Published var windText: String = "-- km/h"
    @Published var precipProbText: String = "--%"
    @Published var sunriseText: String = "--:--"
    @Published var sunsetText: String = "--:--"
    @Published var updateTimeText: String = "--:--"
    @Published var hourlyForecast: [KOnHourlyWeatherItem] = []

    private var lastFetchTime: Date = .distantPast
    private var lastFetchedCoord: CLLocationCoordinate2D? = nil
    private var tipCycleIndex: Int = 0

    static func mapWeatherCode(_ code: Int) -> (emoji: String, label: String, isRain: Bool) {
        switch code {
        case 0: return ("☀️", "晴朗", false)
        case 1: return ("🌤️", "晴间少云", false)
        case 2: return ("⛅", "多云", false)
        case 3: return ("☁️", "阴天", false)
        case 45, 48: return ("🌫️", "有雾", false)
        case 51, 53, 55, 56, 57: return ("🌦️", "毛毛雨", true)
        case 61, 63, 66: return ("🌧️", "小雨", true)
        case 65, 67: return ("🌧️", "大雨", true)
        case 71, 73, 75, 77, 85, 86: return ("❄️", "降雪", true)
        case 80, 81, 82: return ("🌦️", "阵雨", true)
        case 95, 96, 99: return ("⛈️", "雷阵雨", true)
        default: return ("🌤️", "多云", false)
        }
    }

    func refreshIfNeeded(coord: CLLocationCoordinate2D, force: Bool = false) {
        let movedDist = lastFetchedCoord.map { konHaversineMeters($0.latitude, $0.longitude, coord.latitude, coord.longitude) } ?? 99999.0
        if !force && movedDist < 2000.0 && Date().timeIntervalSince(lastFetchTime) < 600 { return }
        if isRefreshing && !force { return }
        DispatchQueue.main.async {
            self.isRefreshing = true
            if force { self.summaryText = "刷新天气中..." }
        }
        let urlStr = "https://api.open-meteo.com/v1/forecast?latitude=\(coord.latitude)&longitude=\(coord.longitude)&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&forecast_days=1"
        guard let url = URL(string: urlStr) else {
            DispatchQueue.main.async { self.isRefreshing = false }
            return
        }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, err in
            guard let self = self else { return }
            DispatchQueue.main.async {
                self.isRefreshing = false
                guard let d = data,
                      let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                      let cur = o["current"] as? [String: Any],
                      let t = cur["temperature_2m"] as? Double,
                      let code = cur["weather_code"] as? Int else {
                    if force {
                        self.summaryText = "天气刷新失败"
                        self.tipText = err?.localizedDescription ?? "请检查网络后重试"
                    }
                    return
                }
                self.lastFetchTime = Date()
                self.lastFetchedCoord = coord
                self.tipCycleIndex += 1
                let mapped = Self.mapWeatherCode(code)
                let wind = cur["wind_speed_10m"] as? Double ?? 0
                let hum = cur["relative_humidity_2m"] as? Int ?? 0
                let appT = cur["apparent_temperature"] as? Double ?? t
                let windStr = wind > 0 ? " · 风速\(Int(round(wind)))km/h" : ""

                self.emoji = mapped.emoji
                self.conditionLabel = mapped.label
                self.tempText = "\(Int(round(t)))°C"
                self.feelsLikeText = "\(Int(round(appT)))°C"
                self.humidityText = "\(hum)%"
                self.windText = "\(Int(round(wind))) km/h"
                self.summaryText = "\(mapped.label) \(self.tempText)"

                if let daily = o["daily"] as? [String: Any] {
                    let tMax = (daily["temperature_2m_max"] as? [Double])?.first
                    let tMin = (daily["temperature_2m_min"] as? [Double])?.first
                    if let mx = tMax, let mn = tMin {
                        self.highLowText = "\(Int(round(mx)))° / \(Int(round(mn)))°"
                    }
                    if let pp = (daily["precipitation_probability_max"] as? [Int])?.first {
                        self.precipProbText = "\(pp)%"
                    }
                    if let sr = (daily["sunrise"] as? [String])?.first, sr.count >= 5 {
                        self.sunriseText = String(sr.suffix(5))
                    }
                    if let ss = (daily["sunset"] as? [String])?.first, ss.count >= 5 {
                        self.sunsetText = String(ss.suffix(5))
                    }
                }

                // Parse next 8 hours from hourly forecast
                if let hourly = o["hourly"] as? [String: Any],
                   let times = hourly["time"] as? [String],
                   let temps = hourly["temperature_2m"] as? [Double],
                   let codes = hourly["weather_code"] as? [Int] {
                    let df = DateFormatter()
                    df.dateFormat = "yyyy-MM-dd'T'HH:00"
                    let nowPrefix = df.string(from: Date())
                    let startIdx = times.firstIndex(where: { $0 >= nowPrefix }) ?? 0
                    var items: [KOnHourlyWeatherItem] = []
                    for i in startIdx..<min(times.count, startIdx + 8) {
                        if i < temps.count && i < codes.count {
                            let hm = String(times[i].suffix(5))
                            let m = Self.mapWeatherCode(codes[i])
                            items.append(KOnHourlyWeatherItem(time: hm, emoji: m.emoji, tempText: "\(Int(round(temps[i])))°", desc: m.label))
                        }
                    }
                    self.hourlyForecast = items
                }

                let dfNow = DateFormatter(); dfNow.dateFormat = "HH:mm"
                self.updateTimeText = dfNow.string(from: Date())

                if mapped.isRain {
                    let tips = [
                        "唯：下雨天记得带伞、减速慢行哦！\(windStr)",
                        "澪：路面有点湿滑，注意安全距离呀。\(windStr)",
                        "梓：雨天听点轻音慢慢开吧！\(windStr)"
                    ]
                    self.tipText = tips[self.tipCycleIndex % tips.count]
                } else if code == 45 || code == 48 {
                    self.tipText = "澪：今天有雾，能见度较低注意开启雾灯哦！\(windStr)"
                } else if t <= 14 {
                    let tips = [
                        "澪：气温偏低，记得多穿件外套呀。\(windStr)",
                        "紬：我带了热红茶，出门暖暖身子吧！\(windStr)",
                        "唯：好冷呀～记得戴好围巾再出发！\(windStr)"
                    ]
                    self.tipText = tips[self.tipCycleIndex % tips.count]
                } else if t >= 28 {
                    let tips = [
                        "律：热起来了！提前开空调补水哦～\(windStr)",
                        "唯：想吃冰淇淋了！记得防晒呀～\(windStr)",
                        "梓：太阳好大，开车注意防晒补水！\(windStr)"
                    ]
                    self.tipText = tips[self.tipCycleIndex % tips.count]
                } else {
                    let tips = [
                        "紬：天气超棒，一起放学后兜风吧！\(windStr)",
                        "唯：今天微风正好，放首歌出发吧！\(windStr)",
                        "律：路况和气温都超赞，随时可以冲！\(windStr)",
                        "梓：气温刚合适，今天也一起加油吧！\(windStr)",
                        "澪：风和日丽，注意看路平安抵达哦～\(windStr)"
                    ]
                    self.tipText = tips[self.tipCycleIndex % tips.count]
                }
            }
        }.resume()
    }
}

struct KOnTodayWeatherDetailSheet: View {
    @ObservedObject var weatherMgr = KOnHomeWeatherManager.shared
    let coord: CLLocationCoordinate2D
    @Environment(\.dismiss) private var dismiss
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)

    var body: some View {
        NavigationView {
            KOnTodayWeatherDetailContentView(weatherMgr: weatherMgr, coord: coord, httGold: httGold)
                .navigationTitle("今日天气详情")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button("关闭") { dismiss() }.foregroundColor(httGold)
                    }
                }
        }
        .navigationViewStyle(.stack)
    }
}

private struct KOnTodayWeatherDetailContentView: View {
    @ObservedObject var weatherMgr: KOnHomeWeatherManager
    let coord: CLLocationCoordinate2D
    let httGold: Color

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(red: 0.08, green: 0.09, blue: 0.16), Color(red: 0.15, green: 0.10, blue: 0.22)], startPoint: .top, endPoint: .bottom).ignoresSafeArea()
            ScrollView {
                VStack(spacing: 14) {
                    KOnWeatherHeroCardView(weatherMgr: weatherMgr, httGold: httGold)
                    HStack(spacing: 8) {
                        Text("🎀").font(.system(size: 18))
                        Text(weatherMgr.tipText).font(.system(size: 12.5, weight: .semibold)).foregroundColor(.white)
                        Spacer()
                    }
                    .padding(12).background(Color.purple.opacity(0.24)).cornerRadius(12)

                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                        KOnWeatherMetricCardView(title: "💧 相对湿度", val: weatherMgr.humidityText)
                        KOnWeatherMetricCardView(title: "🌬️ 当前风速", val: weatherMgr.windText)
                        KOnWeatherMetricCardView(title: "☔ 降水概率", val: weatherMgr.precipProbText)
                        KOnWeatherMetricCardView(title: "🌅 日出 / 日落", val: "\(weatherMgr.sunriseText) / \(weatherMgr.sunsetText)")
                    }

                    KOnWeatherHourlyForecastCardView(items: weatherMgr.hourlyForecast, httGold: httGold)

                    Button(action: { weatherMgr.refreshIfNeeded(coord: coord, force: true) }) {
                        HStack {
                            if weatherMgr.isRefreshing { ProgressView().tint(.black) }
                            Text(weatherMgr.isRefreshing ? "正在同步最新实况..." : "🔄 立即刷新定位天气")
                                .font(.system(size: 13.5, weight: .black))
                        }
                        .frame(maxWidth: .infinity).frame(height: 44)
                        .background(httGold).foregroundColor(.black).cornerRadius(12)
                    }
                }
                .padding(14)
            }
        }
    }
}

private struct KOnWeatherHeroCardView: View {
    @ObservedObject var weatherMgr: KOnHomeWeatherManager
    let httGold: Color

    var body: some View {
        VStack(spacing: 6) {
            Text(weatherMgr.emoji).font(.system(size: 48))
            Text(weatherMgr.tempText).font(.system(size: 44, weight: .black, design: .rounded)).foregroundColor(.white)
            Text("\(weatherMgr.conditionLabel) · 今日 \(weatherMgr.highLowText)")
                .font(.system(size: 14, weight: .bold)).foregroundColor(httGold)
            Text("体感 \(weatherMgr.feelsLikeText) · 更新于 \(weatherMgr.updateTimeText)")
                .font(.system(size: 11.5)).foregroundColor(.white.opacity(0.75))
        }
        .frame(maxWidth: .infinity).padding(16)
        .background(Color.white.opacity(0.07)).cornerRadius(18)
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(httGold.opacity(0.45), lineWidth: 1.2))
    }
}

private struct KOnWeatherMetricCardView: View {
    let title: String
    let val: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.system(size: 11, weight: .bold)).foregroundColor(.white.opacity(0.7))
            Text(val).font(.system(size: 15, weight: .black)).foregroundColor(.white)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(12)
        .background(Color.white.opacity(0.07)).cornerRadius(12)
    }
}

private struct KOnWeatherHourlyForecastCardView: View {
    let items: [KOnHourlyWeatherItem]
    let httGold: Color

    var body: some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text("⏱️ 今日逐小时预报").font(.system(size: 13, weight: .heavy)).foregroundColor(httGold)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 10) {
                        ForEach(items) { item in
                            VStack(spacing: 5) {
                                Text(item.time).font(.system(size: 10.5, weight: .bold)).foregroundColor(.white.opacity(0.78))
                                Text(item.emoji).font(.system(size: 20))
                                Text(item.tempText).font(.system(size: 13, weight: .black)).foregroundColor(.white)
                                Text(item.desc).font(.system(size: 9.5)).foregroundColor(httGold)
                            }
                            .frame(width: 64, height: 92)
                            .background(Color.white.opacity(0.08)).cornerRadius(12)
                        }
                    }
                }
            }
            .padding(12).background(Color.white.opacity(0.06)).cornerRadius(14)
        }
    }
}

// ============================================================================
// 4. 公交/地铁 防坐过站地理围栏闹钟管理器 (直接融入地图公交模式)
// ============================================================================
final class KOnTransitNapManager: ObservableObject {
    static let shared = KOnTransitNapManager()
    @Published var isArmed: Bool = false
    @Published var stationName: String = ""
    @Published var targetLat: Double = 0.0
    @Published var targetLon: Double = 0.0
    @Published var radiusMeters: Int = 500
    @Published var statusLine: String = "在公交/地铁模式下可一键开启防坐过站"
    @Published var showConfigSheet: Bool = false

    func arm(name: String, lat: Double, lon: Double, radius: Int = 500) {
        stationName = name.isEmpty ? "目标下车点" : name
        targetLat = lat
        targetLon = lon
        radiusMeters = radius
        isArmed = true
        statusLine = "😴 已开启防坐过站（\(radius)m）→ \(stationName)"
        KOnCreativeSpeechHelper.shared.speak("已开启防坐过站，到达 \(stationName) 前 \(radius) 米会叫醒你哦！")
    }

    func disarm() {
        isArmed = false
        statusLine = "已关闭防坐过站闹钟"
    }

    func checkLocation(_ coord: CLLocationCoordinate2D) {
        guard isArmed, targetLat != 0 || targetLon != 0 else { return }
        let dist = konHaversineMeters(coord.latitude, coord.longitude, targetLat, targetLon)
        statusLine = "😴 距「\(stationName)」还有 \(Int(dist)) 米"
        if dist <= Double(radiusMeters) {
            isArmed = false
            statusLine = "🚨 马上到「\(stationName)」了！快准备下车！"
            AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
            KOnCreativeSpeechHelper.shared.speak("醒醒啦！马上就到 \(stationName) 站了，距离不到 \(radiusMeters) 米，请准备下车别坐过站！")
        }
    }
}

// ============================================================================
// 4.5 专业 PCM 合成木鱼/节拍器 + 对讲机提示音引擎（无视静音键，修复 iOS 排练室无声）
// ============================================================================
final class KOnMetronomeAudioEngine {
    static let shared = KOnMetronomeAudioEngine()
    private var strongPool: [AVAudioPlayer] = []
    private var subStrongPool: [AVAudioPlayer] = []
    private var weakPool: [AVAudioPlayer] = []
    private var rogerHighPlayer: AVAudioPlayer?
    private var rogerLowPlayer: AVAudioPlayer?
    private var poolIdx = 0
    private var isPrepared = false

    private func makeWoodblockWav(freq: Double, harmonicFreq: Double, durationSec: Double, gain: Double) -> Data {
        let sampleRate = 44100
        let count = Int(Double(sampleRate) * durationSec)
        var pcm = [Int16](repeating: 0, count: count)
        for i in 0..<count {
            let t = Double(i) / Double(sampleRate)
            let attack = min(1.0, t / 0.0015)
            let decay = exp(-t * 48.0)
            let env = attack * decay
            let s1 = sin(2.0 * Double.pi * freq * t)
            let s2 = 0.42 * sin(2.0 * Double.pi * harmonicFreq * t)
            let clickNoise = (t < 0.003) ? (0.18 * sin(2.0 * Double.pi * 3400.0 * t)) : 0.0
            let sample = max(-1.0, min(1.0, (s1 + s2 + clickNoise) * env * gain))
            pcm[i] = Int16(sample * 32767.0)
        }
        return wrapPCMAsWav(pcm: pcm, sampleRate: sampleRate)
    }

    private func makeBeepWav(f1: Double, f2: Double) -> Data {
        let sampleRate = 44100
        let halfCount = Int(Double(sampleRate) * 0.065)
        let total = halfCount * 2
        var pcm = [Int16](repeating: 0, count: total)
        for i in 0..<total {
            let isSecond = i >= halfCount
            let localIdx = isSecond ? (i - halfCount) : i
            let t = Double(localIdx) / Double(sampleRate)
            let freq = isSecond ? f2 : f1
            let attack = min(1.0, t / 0.004)
            let release = min(1.0, Double(halfCount - localIdx) / (Double(sampleRate) * 0.01))
            let env = attack * release
            let sample = sin(2.0 * Double.pi * freq * t) * env * 0.55
            pcm[i] = Int16(max(-1.0, min(1.0, sample)) * 32767.0)
        }
        return wrapPCMAsWav(pcm: pcm, sampleRate: sampleRate)
    }

    private func wrapPCMAsWav(pcm: [Int16], sampleRate: Int) -> Data {
        let dataSize = UInt32(pcm.count * 2)
        let chunkSize = UInt32(36) + dataSize
        var data = Data()
        func appendLE<T: FixedWidthInteger>(_ v: T) {
            var le = v.littleEndian
            withUnsafeBytes(of: &le) { data.append(contentsOf: $0) }
        }
        data.append("RIFF".data(using: .ascii)!)
        appendLE(chunkSize)
        data.append("WAVE".data(using: .ascii)!)
        data.append("fmt ".data(using: .ascii)!)
        appendLE(UInt32(16))
        appendLE(UInt16(1)) // PCM
        appendLE(UInt16(1)) // Mono
        appendLE(UInt32(sampleRate))
        appendLE(UInt32(sampleRate * 2))
        appendLE(UInt16(2))
        appendLE(UInt16(16))
        data.append("data".data(using: .ascii)!)
        appendLE(dataSize)
        pcm.withUnsafeBufferPointer { buf in
            data.append(UnsafeBufferPointer(start: UnsafeRawPointer(buf.baseAddress)?.assumingMemoryBound(to: UInt8.self), count: pcm.count * 2))
        }
        return data
    }

    func prepareIfNeeded() {
        guard !isPrepared else { return }
        isPrepared = true
        let strongWav = makeWoodblockWav(freq: 1580, harmonicFreq: 3160, durationSec: 0.085, gain: 0.96)
        let subWav = makeWoodblockWav(freq: 1180, harmonicFreq: 2360, durationSec: 0.080, gain: 0.85)
        let weakWav = makeWoodblockWav(freq: 860, harmonicFreq: 1720, durationSec: 0.075, gain: 0.72)
        for _ in 0..<3 {
            if let p = try? AVAudioPlayer(data: strongWav) { p.prepareToPlay(); strongPool.append(p) }
            if let p = try? AVAudioPlayer(data: subWav) { p.prepareToPlay(); subStrongPool.append(p) }
            if let p = try? AVAudioPlayer(data: weakWav) { p.prepareToPlay(); weakPool.append(p) }
        }
        if let rh = try? AVAudioPlayer(data: makeBeepWav(f1: 988, f2: 1318)) { rh.prepareToPlay(); rogerHighPlayer = rh }
        if let rl = try? AVAudioPlayer(data: makeBeepWav(f1: 1318, f2: 880)) { rl.prepareToPlay(); rogerLowPlayer = rl }
    }

    func activatePlaybackSession() {
        AudioSessionCoordinator.shared.ensurePlaybackSession()
    }

    func playBeat(isStrong: Bool, isSubStrong: Bool) {
        prepareIfNeeded()
        let pool = isStrong ? strongPool : (isSubStrong ? subStrongPool : weakPool)
        guard !pool.isEmpty else { return }
        let p = pool[poolIdx % pool.count]
        poolIdx = (poolIdx + 1) % 300
        p.currentTime = 0
        p.volume = isStrong ? 1.0 : (isSubStrong ? 0.85 : 0.68)
        p.play()
    }

    func playRogerBeep(high: Bool) {
        prepareIfNeeded()
        let p = high ? rogerHighPlayer : rogerLowPlayer
        p?.currentTime = 0
        p?.volume = 0.75
        p?.play()
    }
}

// ============================================================================
// 5. 放课后车队 1-99999 共享管理器（可配置服务器 + 实时地图定位 + 真实按住对讲机）
// ============================================================================
struct KOnConvoyMember: Identifiable, Equatable {
    let id: String
    let name: String
    let character: String
    let lat: Double
    let lon: Double
    let speed: Int
    let msg: String
    let lastUpdated: Date
}

final class KOnConvoyManager: NSObject, ObservableObject, URLSessionWebSocketDelegate {
    static let shared = KOnConvoyManager()
    @Published var customServerURL: String = ""
    @Published var roomCode: String = "1015"
    @Published var myNick: String = "轻音车主"
    @Published var isConnected: Bool = false          // 是否在车队房间内（锁屏/重连期间保持 true，不踢出用户）
    @Published var isSocketOpen: Bool = false         // 底层 WebSocket 当前是否在线
    @Published var pingRttMs: Int = -1                // 实时中继延迟 (ms)
    @Published var serverAckMembers: Int = 0          // 服务端 roomAck 权威房间人数
    @Published var statusText: String = "配置车队服务器并输入 1-99999 房号加入，实时查看自己与队友位置 + 实时对讲"
    @Published var members: [String: KOnConvoyMember] = [:]
    @Published var showSetupSheet: Bool = false
    @Published var lastShoutBubble: String = ""
    @Published var isRecordingPTT: Bool = false
    @Published var isPlayingPTT: Bool = false
    @Published var activeSpeakerName: String = ""
    @Published var pttHint: String = "按住对讲键对方实时听到，松开即停（支持锁屏后台保活）"
    @Published var pttLogs: [String] = []
    @Published var focusedCoordinate: CLLocationCoordinate2D? = nil
    @Published var focusTrigger: Int = 0

    private var shouldStayConnected: Bool = false
    private var reconnectAttempt: Int = 0
    private var reconnectWorkItem: DispatchWorkItem? = nil
    private var wsSession: URLSession? = nil
    private var wsTask: URLSessionWebSocketTask? = nil
    private var heartbeatTimer: Timer? = nil
    private var pingTimer: Timer? = nil
    private var pttMaxTimer: Timer? = nil
    private var keepAlivePlayer: AVAudioPlayer? = nil
    private var pttFallbackPlayer: AVAudioPlayer? = nil

    // 实时流式对讲 TX / RX 引擎（8kHz 16-bit Mono PCM，250ms 低延迟实时流）
    private var txEngine: AVAudioEngine? = nil
    private var txPcmAccum: [Int16] = []
    private let txLock = NSLock()
    private var txStreamId: String = ""
    private var txSeq: Int = 0
    private var pttStartDate: Date? = nil
    private var rxEngine: AVAudioEngine? = nil
    private var rxPlayerNode: AVAudioPlayerNode? = nil
    private var rxFormat: AVAudioFormat? = nil
    private var rxEndWorkItem: DispatchWorkItem? = nil

    private let myId = "convoy_" + UUID().uuidString.prefix(8).description

    private override init() {
        super.init()
        if KOnServerConfig.isConfigured {
            customServerURL = KOnServerConfig.wssDdzURL
        }
        if let savedNick = UserDefaults.standard.string(forKey: "kon_convoy_nick"), !savedNick.isEmpty {
            myNick = savedNick
        }
        if let savedRoom = UserDefaults.standard.string(forKey: "kon_convoy_room"), !savedRoom.isEmpty {
            roomCode = savedRoom
        }
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppWillEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppWillEnterForeground),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        reconnectWorkItem?.cancel()
        heartbeatTimer?.invalidate()
        pingTimer?.invalidate()
        pttMaxTimer?.invalidate()
        wsTask?.cancel(with: .goingAway, reason: nil)
        wsSession?.invalidateAndCancel()
    }

    @objc private func handleAppWillEnterForeground() {
        guard shouldStayConnected else { return }
        startBackgroundKeepAliveAudio()
        if !isSocketOpen {
            reconnectAttempt = 0
            openWebSocket(isReconnect: true)
        } else {
            sendPayload("convoy_pos")
        }
    }

    var isValidRoomCode: Bool {
        if let n = Int(roomCode.trimmingCharacters(in: .whitespaces)), (1...99999).contains(n) {
            return true
        }
        return false
    }

    func saveServerSetting() {
        let trimmed = customServerURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !trimmed.contains("<"), !trimmed.contains("VPS_DOMAIN") else {
            statusText = "⚠️ 请输入有效的车队服务器地址（例：wss://你的域名/ddz 或域名）"
            return
        }
        KOnServerConfig.saveServerURL(trimmed)
        customServerURL = KOnServerConfig.wssDdzURL
        statusText = "✅ 已保存车队服务器：\(customServerURL)"
    }

    func focusOn(coordinate: CLLocationCoordinate2D) {
        focusedCoordinate = coordinate
        focusTrigger += 1
    }

    // MARK: - 锁屏/后台保活（静音循环会话，防止 iOS 挂起 WebSocket 与对讲接收）
    private func makeSilentKeepAliveWav() -> Data {
        let sr = 8000
        let count = sr // 1.0 秒静音
        let dataSize = UInt32(count * 2)
        var data = Data()
        func put<T: FixedWidthInteger>(_ v: T) {
            var le = v.littleEndian
            withUnsafeBytes(of: &le) { data.append(contentsOf: $0) }
        }
        data.append("RIFF".data(using: .ascii)!)
        put(UInt32(36) + dataSize)
        data.append("WAVE".data(using: .ascii)!)
        data.append("fmt ".data(using: .ascii)!)
        put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
        put(UInt32(sr)); put(UInt32(sr * 2)); put(UInt16(2)); put(UInt16(16))
        data.append("data".data(using: .ascii)!)
        put(dataSize)
        data.append(Data(count: Int(dataSize)))
        return data
    }

    private func startBackgroundKeepAliveAudio() {
        do {
            let session = AVAudioSession.sharedInstance()
            if !isRecordingPTT {
                try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
                try session.setActive(true)
            }
            if keepAlivePlayer == nil {
                let p = try AVAudioPlayer(data: makeSilentKeepAliveWav())
                p.numberOfLoops = -1
                p.volume = 0.005
                p.prepareToPlay()
                keepAlivePlayer = p
            }
            if keepAlivePlayer?.isPlaying == false {
                keepAlivePlayer?.play()
            }
        } catch {}
    }

    private func stopBackgroundKeepAliveAudio() {
        keepAlivePlayer?.stop()
        keepAlivePlayer = nil
    }

    func joinRoom() {
        let digits = roomCode.filter { $0.isNumber }
        guard let num = Int(digits), (1...99999).contains(num) else {
            statusText = "⚠️ 房号必须是 1～99999 之间的纯数字"
            return
        }
        roomCode = "\(num)"
        UserDefaults.standard.set(roomCode, forKey: "kon_convoy_room")
        let cleanNick = myNick.trimmingCharacters(in: .whitespacesAndNewlines)
        if !cleanNick.isEmpty {
            myNick = cleanNick
            UserDefaults.standard.set(cleanNick, forKey: "kon_convoy_nick")
        }

        let trimmedInput = customServerURL.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmedInput.isEmpty && !trimmedInput.contains("<") && !trimmedInput.contains("VPS_DOMAIN") {
            KOnServerConfig.saveServerURL(trimmedInput)
            customServerURL = KOnServerConfig.wssDdzURL
        } else if KOnServerConfig.isConfigured {
            customServerURL = KOnServerConfig.wssDdzURL
        }

        leaveRoom(clearStatus: false)
        guard KOnServerConfig.isConfigured, URL(string: KOnServerConfig.wssDdzURL) != nil else {
            statusText = "⚠️ 请先在上方填写车队服务器地址（例：wss://你的域名/ddz）并保存后再试哦♪"
            return
        }

        shouldStayConnected = true
        reconnectAttempt = 0
        isConnected = true
        isSocketOpen = false
        statusText = "🌐 正在连接车队 #\(num) (\(KOnServerConfig.domain))..."
        startBackgroundKeepAliveAudio()
        openWebSocket(isReconnect: false)
    }

    private func openWebSocket(isReconnect: Bool) {
        reconnectWorkItem?.cancel()
        reconnectWorkItem = nil
        heartbeatTimer?.invalidate(); heartbeatTimer = nil
        pingTimer?.invalidate(); pingTimer = nil
        wsTask?.cancel(with: .goingAway, reason: nil)
        wsTask = nil
        wsSession?.invalidateAndCancel()
        wsSession = nil

        guard shouldStayConnected, let url = URL(string: KOnServerConfig.wssDdzURL) else { return }
        let cfg = URLSessionConfiguration.default
        cfg.waitsForConnectivity = true
        let session = URLSession(configuration: cfg, delegate: self, delegateQueue: .main)
        wsSession = session
        let ws = session.webSocketTask(with: url)
        wsTask = ws
        ws.resume()
        receiveLoop(ws)

        if isReconnect {
            DispatchQueue.main.async {
                self.statusText = "🔄 车队 #\(self.roomCode) 正在自动重连..."
            }
        }
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didOpenWithProtocol protocol: String?) {
        guard webSocketTask === self.wsTask else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.shouldStayConnected else { return }
            let wasReconnect = self.reconnectAttempt > 0
            self.reconnectAttempt = 0
            self.isSocketOpen = true
            self.isConnected = true
            self.statusText = "✅ 已连接车队 #\(self.roomCode) · 实时共享自己与队友位置（后台保活已开启）"
            self.sendPayload("joinRequest", forceKind: "joinRequest")
            self.sendPayload("convoy_pos")
            self.focusOn(coordinate: AudioPlayerManager.shared.userCoordinate)
            if !wasReconnect {
                AudioPlayerManager.shared.playVoicePackEvent("convoy_join", bubbleText: "🚗 已加入放课后车队 #\(self.roomCode)！")
            }
            // 1.2秒后再次广播入房与坐标，确保双端同时进房零漏接
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { [weak self] in
                guard let self = self, self.shouldStayConnected, self.isSocketOpen else { return }
                self.sendPayload("joinRequest", forceKind: "joinRequest")
                self.sendPayload("convoy_pos")
            }

            self.heartbeatTimer?.invalidate()
            var tickCount = 0
            let hb = Timer(timeInterval: 2.5, repeats: true) { [weak self] _ in
                guard let self = self, self.shouldStayConnected, self.isSocketOpen else { return }
                tickCount += 1
                self.sendPayload("convoy_pos")
                // 每 5 秒测一次实时 Ping RTT（兼容新版 server/ddz_convoy_relay.js）
                if tickCount % 2 == 0 {
                    let pingMs = Int(Date().timeIntervalSince1970 * 1000)
                    let pingJson = "{\"kind\":\"convoy_ping\",\"t\":\(pingMs)}"
                    self.wsTask?.send(.string(pingJson)) { _ in }
                }
                // 若房间暂未收到队友，每 10 秒补发一次 joinRequest 握手确保服务端路由就绪
                if self.members.isEmpty && tickCount % 4 == 0 {
                    self.sendPayload("joinRequest", forceKind: "joinRequest")
                }
                // 清理超过 60 秒无心跳的离线队友
                let now = Date()
                for (k, m) in self.members where now.timeIntervalSince(m.lastUpdated) > 60.0 {
                    self.members.removeValue(forKey: k)
                }
            }
            RunLoop.main.add(hb, forMode: .common)
            self.heartbeatTimer = hb

            self.pingTimer?.invalidate()
            let pt = Timer(timeInterval: 12.0, repeats: true) { [weak self] _ in
                self?.wsTask?.sendPing { [weak self] err in
                    if err != nil {
                        DispatchQueue.main.async { self?.scheduleReconnectIfNeeded() }
                    }
                }
            }
            RunLoop.main.add(pt, forMode: .common)
            self.pingTimer = pt
        }
    }

    func urlSession(_ session: URLSession, webSocketTask: URLSessionWebSocketTask, didCloseWith closeCode: URLSessionWebSocketTask.CloseCode, reason: Data?) {
        guard webSocketTask === self.wsTask else { return }
        DispatchQueue.main.async { [weak self] in
            self?.scheduleReconnectIfNeeded()
        }
    }

    private func scheduleReconnectIfNeeded() {
        guard shouldStayConnected else { return }
        isSocketOpen = false
        heartbeatTimer?.invalidate(); heartbeatTimer = nil
        pingTimer?.invalidate(); pingTimer = nil
        reconnectWorkItem?.cancel()
        reconnectAttempt += 1
        let delay = min(5.0, 1.5 * Double(reconnectAttempt))
        statusText = "🟡 网络波动/后台唤醒中，\(String(format: "%.1f", delay))秒后自动重连车队 #\(roomCode)..."
        let work = DispatchWorkItem { [weak self] in
            guard let self = self, self.shouldStayConnected else { return }
            self.openWebSocket(isReconnect: true)
        }
        reconnectWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    func leaveRoom(clearStatus: Bool = true) {
        shouldStayConnected = false
        reconnectWorkItem?.cancel()
        reconnectWorkItem = nil
        cancelPTT()
        stopRxEngine()
        stopBackgroundKeepAliveAudio()
        if isSocketOpen {
            sendPayload("leaveRoom", forceKind: "leaveRoom")
        }
        heartbeatTimer?.invalidate(); heartbeatTimer = nil
        pingTimer?.invalidate(); pingTimer = nil
        wsTask?.cancel(with: .goingAway, reason: nil)
        wsTask = nil
        wsSession?.invalidateAndCancel()
        wsSession = nil
        isConnected = false
        isSocketOpen = false
        members.removeAll()
        if clearStatus { statusText = "已退出车队频道" }
    }

    func sendShout(_ text: String) {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, isConnected else { return }
        sendPayload("convoy_shout", msg: clean)
        let entry = "📣 我：\(clean)"
        lastShoutBubble = entry
        statusText = entry
        appendLog(entry)
    }

    private func appendLog(_ line: String) {
        let df = DateFormatter()
        df.dateFormat = "HH:mm:ss"
        pttLogs.insert("[\(df.string(from: Date()))] \(line)", at: 0)
        if pttLogs.count > 8 { pttLogs.removeLast(pttLogs.count - 8) }
    }

    // MARK: - 真·实时流式对讲机（按住对方立刻听到，松开即停止）
    func startPTT() {
        guard isConnected else {
            pttHint = "⚠️ 请先加入车队房间后再使用对讲机"
            return
        }
        guard isSocketOpen else {
            pttHint = "🟡 车队正在重连，请稍候 1 秒后再按住说话"
            return
        }
        guard !isRecordingPTT else { return }
        let session = AVAudioSession.sharedInstance()
        switch session.recordPermission {
        case .denied:
            pttHint = "⚠️ 未授予麦克风权限，请在系统设置中开启"
            return
        case .undetermined:
            session.requestRecordPermission { [weak self] granted in
                DispatchQueue.main.async {
                    self?.pttHint = granted ? "✅ 麦克风已授权，请重新按住说话" : "⚠️ 未授予麦克风权限"
                }
            }
            return
        case .granted:
            break
        @unknown default:
            break
        }

        // 0ms 即时视觉 + 触感反馈：手指按下瞬间立刻变红发声提示，绝不阻塞主线程！
        let startGen = UUID().uuidString.prefix(8).description
        txLock.lock()
        txPcmAccum.removeAll(keepingCapacity: true)
        txStreamId = startGen
        txSeq = 0
        txLock.unlock()
        pttStartDate = Date()
        isRecordingPTT = true
        pttHint = "🔴 实时对讲发射中！队友正同步收听... 松开即停止"
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        KOnMetronomeAudioEngine.shared.playRogerBeep(high: true)
        sendPayload("convoy_ptt_start", msg: "实时对讲中", extra: [
            "streamId": startGen,
            "sr": 8000
        ])

        pttMaxTimer?.invalidate()
        let t = Timer(timeInterval: 30.0, repeats: false) { [weak self] _ in
            self?.stopAndSendPTT()
        }
        RunLoop.main.add(t, forMode: .common)
        pttMaxTimer = t

        // 音频硬件初始化放到高优先级后台线程，彻底消除 0.5~1s 按键卡顿不跟手
        DispatchQueue.global(qos: .userInteractive).async { [weak self] in
            guard let self = self else { return }
            do {
                try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth, .mixWithOthers])
                try? session.overrideOutputAudioPort(.speaker)
                try session.setActive(true)
                guard self.isRecordingPTT, self.txStreamId == startGen else { return }
                let engine = AVAudioEngine()
                let inputNode = engine.inputNode
                let hwFormat = inputNode.outputFormat(forBus: 0)
                guard hwFormat.sampleRate > 0 else {
                    DispatchQueue.main.async { self.pttHint = "⚠️ 麦克风暂不可用，请重试"; self.isRecordingPTT = false }
                    return
                }

                let targetSr = 8000.0
                let step = hwFormat.sampleRate / targetSr
                let chunkSamples = 2000 // 250ms @ 8kHz = 4KB raw

                inputNode.installTap(onBus: 0, bufferSize: 4096, format: hwFormat) { [weak self] buf, _ in
                    guard let self = self, let ch0 = buf.floatChannelData?[0] else { return }
                    let frameCount = Int(buf.frameLength)
                    guard frameCount > 0 else { return }

                    var downsampled: [Int16] = []
                    downsampled.reserveCapacity(Int(Double(frameCount) / step) + 2)
                    var pos = 0.0
                    while Int(pos) < frameCount {
                        let s = max(-1.0, min(1.0, ch0[Int(pos)] * 1.35))
                        downsampled.append(Int16(s * 32767.0))
                        pos += step
                    }

                    var toSend: [Data] = []
                    var seqs: [Int] = []
                    var sid = ""
                    self.txLock.lock()
                    self.txPcmAccum.append(contentsOf: downsampled)
                    while self.txPcmAccum.count >= chunkSamples {
                        let slice = Array(self.txPcmAccum.prefix(chunkSamples))
                        self.txPcmAccum.removeFirst(chunkSamples)
                        let data = slice.withUnsafeBufferPointer { Data(buffer: $0) }
                        self.txSeq += 1
                        toSend.append(data)
                        seqs.append(self.txSeq)
                        sid = self.txStreamId
                    }
                    self.txLock.unlock()

                    for (idx, chunkData) in toSend.enumerated() {
                        let b64 = chunkData.base64EncodedString()
                        let seqNum = seqs[idx]
                        let streamIdCopy = sid
                        // Never touch main-thread @Published AudioPlayerManager/Convoy state on CoreAudio's real-time tap thread
                        DispatchQueue.main.async { [weak self] in
                            self?.sendPayload("convoy_ptt_chunk", msg: "", extra: [
                                "streamId": streamIdCopy,
                                "seq": seqNum,
                                "sr": 8000,
                                "pcm": b64
                            ])
                        }
                    }
                }

                engine.prepare()
                guard self.isRecordingPTT, self.txStreamId == startGen else {
                    inputNode.removeTap(onBus: 0)
                    return
                }
                try engine.start()
                DispatchQueue.main.async {
                    if self.isRecordingPTT && self.txStreamId == startGen {
                        self.txEngine = engine
                    } else {
                        engine.inputNode.removeTap(onBus: 0)
                        engine.stop()
                    }
                }
            } catch {
                DispatchQueue.main.async {
                    self.isRecordingPTT = false
                    self.pttHint = "⚠️ 实时对讲启动失败：\(error.localizedDescription)"
                }
            }
        }
    }

    func cancelPTT() {
        pttMaxTimer?.invalidate(); pttMaxTimer = nil
        if let eng = txEngine {
            eng.inputNode.removeTap(onBus: 0)
            eng.stop()
            txEngine = nil
        }
        txLock.lock()
        txPcmAccum.removeAll()
        txLock.unlock()
        isRecordingPTT = false
        if shouldStayConnected { startBackgroundKeepAliveAudio() }
    }

    func stopAndSendPTT() {
        guard isRecordingPTT else { return }
        pttMaxTimer?.invalidate(); pttMaxTimer = nil
        let dur = Date().timeIntervalSince(pttStartDate ?? Date())

        if let eng = txEngine {
            eng.inputNode.removeTap(onBus: 0)
            eng.stop()
            txEngine = nil
        }
        isRecordingPTT = false

        // 刷出最后不足 250ms 的尾音
        txLock.lock()
        let rem = txPcmAccum
        txPcmAccum.removeAll()
        let sid = txStreamId
        txSeq += 1
        let lastSeq = txSeq
        txLock.unlock()

        if rem.count > 200 {
            let tailData = rem.withUnsafeBufferPointer { Data(buffer: $0) }
            sendPayload("convoy_ptt_chunk", msg: "", extra: [
                "streamId": sid,
                "seq": lastSeq,
                "sr": 8000,
                "pcm": tailData.base64EncodedString()
            ])
        }
        sendPayload("convoy_ptt_end", msg: "实时对讲结束", extra: [
            "streamId": sid,
            "duration": Double(round(dur * 10) / 10)
        ])
        KOnMetronomeAudioEngine.shared.playRogerBeep(high: false)
        let entry = "🎙️ 我实时对讲了 \(String(format: "%.1fs", max(0.3, dur)))"
        lastShoutBubble = entry
        pttHint = "✅ 对讲结束（\(String(format: "%.1fs", max(0.3, dur)))），按住随时继续说话"
        appendLog(entry)
        if shouldStayConnected { startBackgroundKeepAliveAudio() }
    }

    // MARK: - 实时流式对讲接收引擎（锁屏/后台直接扬声器大声出声）
    private func ensureRxEngineReady(sampleRate: Double = 8000.0) {
        if let eng = rxEngine, eng.isRunning, let fmt = rxFormat, abs(fmt.sampleRate - sampleRate) < 1 {
            return
        }
        stopRxEngine()
        do {
            let session = AVAudioSession.sharedInstance()
            if !isRecordingPTT {
                // 注意：.playback 模式默认即为扬声器输出，切不可调用 overrideOutputAudioPort(.speaker)（会抛 -50 异常导致 AVAudioEngine 无法创建！）
                try session.setCategory(.playback, mode: .default, options: [.duckOthers, .mixWithOthers])
                try session.setActive(true)
            }
            let engine = AVAudioEngine()
            let player = AVAudioPlayerNode()
            guard let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false) else { return }
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: fmt)
            engine.mainMixerNode.outputVolume = 1.0
            engine.prepare()
            try engine.start()
            player.volume = 1.0
            player.play()
            rxEngine = engine
            rxPlayerNode = player
            rxFormat = fmt
        } catch {
            print("[ConvoyPTT] RX engine init error: \(error)")
        }
    }

    private func stopRxEngine() {
        rxEndWorkItem?.cancel()
        rxEndWorkItem = nil
        rxPlayerNode?.stop()
        rxEngine?.stop()
        rxPlayerNode = nil
        rxEngine = nil
        rxFormat = nil
        isPlayingPTT = false
        activeSpeakerName = ""
    }

    private func handleIncomingPttChunk(base64Pcm: String, sampleRate: Double, senderName: String) {
        guard let raw = Data(base64Encoded: base64Pcm), raw.count >= 2 else { return }
        DispatchQueue.main.async {
            self.ensureRxEngineReady(sampleRate: sampleRate)
            guard let fmt = self.rxFormat, let player = self.rxPlayerNode else { return }
            let sampleCount = raw.count / 2
            guard let pcmBuf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: AVAudioFrameCount(sampleCount)) else { return }
            pcmBuf.frameLength = AVAudioFrameCount(sampleCount)
            if let dst = pcmBuf.floatChannelData?[0] {
                raw.withUnsafeBytes { rawPtr in
                    let i16 = rawPtr.bindMemory(to: Int16.self)
                    for i in 0..<sampleCount {
                        let v = Float(i16[i]) / 32768.0 * 1.45
                        dst[i] = max(-0.98, min(0.98, v))
                    }
                }
            }
            if !player.isPlaying { player.play() }
            player.scheduleBuffer(pcmBuf, completionHandler: nil)
            self.isPlayingPTT = true
            self.activeSpeakerName = senderName
            // 安全超时：若 2.5 秒无后续切片自动恢复状态
            self.rxEndWorkItem?.cancel()
            let w = DispatchWorkItem { [weak self] in
                self?.isPlayingPTT = false
                self?.activeSpeakerName = ""
                if self?.shouldStayConnected == true { self?.startBackgroundKeepAliveAudio() }
            }
            self.rxEndWorkItem = w
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.5, execute: w)
        }
    }

    private func playReceivedLegacyPTT(base64: String, senderName: String, duration: Double) {
        guard let data = Data(base64Encoded: base64), !data.isEmpty else { return }
        DispatchQueue.main.async {
            do {
                let session = AVAudioSession.sharedInstance()
                // Note: never call overrideOutputAudioPort(.speaker) on .playback (throws OSStatus -50 and drops all audio!)
                try session.setCategory(.playback, mode: .default, options: [.duckOthers, .mixWithOthers, .allowBluetoothA2DP])
                try session.setActive(true)
                AudioSessionCoordinator.shared.invalidateCachedCategory()
                KOnMetronomeAudioEngine.shared.playRogerBeep(high: true)
                let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("kon_ptt_rx_\(UUID().uuidString.prefix(6)).m4a")
                try data.write(to: tmp)
                let player = try AVAudioPlayer(contentsOf: tmp)
                player.volume = 1.0
                player.prepareToPlay()
                self.pttFallbackPlayer = player
                self.isPlayingPTT = true
                self.activeSpeakerName = senderName
                player.play()
                let entry = "📻 收到 \(senderName) 的对讲语音（\(String(format: "%.1fs", max(0.5, duration)))）"
                self.lastShoutBubble = entry
                self.statusText = entry
                self.appendLog(entry)
                DispatchQueue.main.asyncAfter(deadline: .now() + max(1.0, player.duration + 0.35)) { [weak self] in
                    self?.isPlayingPTT = false
                    self?.activeSpeakerName = ""
                    try? FileManager.default.removeItem(at: tmp)
                    if self?.shouldStayConnected == true { self?.startBackgroundKeepAliveAudio() }
                }
            } catch {}
        }
    }

    private func sendPayload(_ eventType: String, msg: String = "", extra: [String: Any] = [:], forceKind: String? = nil) {
        guard let ws = wsTask else { return }
        let mgr = AudioPlayerManager.shared
        // 统一以 WGS-84 发送坐标，确保 iOS 与 Android 跨平台车队 0m 精准对齐
        let wgs = CoordinateConverter.gcj02ToWGS84(mgr.userCoordinate)
        // 使用 /ddz 联机网关标准 kind ("joinRequest" / "stateSync" / "leaveRoom")，确保所有中继服务器 100% 转发！
        let wireKind = forceKind ?? (eventType == "joinRequest" ? "joinRequest" : "stateSync")
        var dict: [String: Any] = [
            "kind": wireKind,
            "type": eventType,
            "convoyEvent": eventType,
            "room": "convoy_\(roomCode)",
            "roomCode": "convoy_\(roomCode)",
            "senderPeerName": myId,
            "senderCharId": mgr.selectedCharacter.charId,
            "sender": myId,
            "name": myNick,
            "char": mgr.selectedCharacter.rawValue,
            "lat": wgs.latitude,
            "lon": wgs.longitude,
            "coordSys": "wgs84",
            "speed": Int(mgr.currentSpeedKmh),
            "msg": msg
        ]
        if let qtok = KOnQQCoinBinder.shared.onlineTokenOrNil {
            dict["qqToken"] = qtok
        }
        for (k, v) in extra { dict[k] = v }
        if let d = try? JSONSerialization.data(withJSONObject: dict), let str = String(data: d, encoding: .utf8) {
            ws.send(.string(str)) { _ in }
        }
    }

    private func receiveLoop(_ ws: URLSessionWebSocketTask) {
        ws.receive { [weak self] result in
            guard let self = self else { return }
            switch result {
            case .success(let message):
                var rawData: Data? = nil
                if case .data(let d) = message { rawData = d }
                else if case .string(let txt) = message { rawData = txt.data(using: .utf8) }
                if let d = rawData,
                   let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
                    let t = (o["convoyEvent"] as? String) ?? (o["type"] as? String) ?? (o["kind"] as? String) ?? ""
                    if t == "convoy_pong" {
                        if let sentMs = o["t"] as? Int {
                            let nowMs = Int(Date().timeIntervalSince1970 * 1000)
                            let rtt = max(1, nowMs - sentMs)
                            let cnt = o["memberCount"] as? Int ?? 0
                            DispatchQueue.main.async {
                                self.pingRttMs = rtt
                                if cnt > 0 { self.serverAckMembers = cnt }
                            }
                        }
                    } else if t == "roomAck" {
                        let cnt = o["memberCount"] as? Int ?? 0
                        DispatchQueue.main.async {
                            if cnt > 0 { self.serverAckMembers = cnt }
                        }
                    } else if t == "roomFull" {
                        let banner = (o["statusBanner"] as? String) ?? "🔒 服务器拒绝加入房间，请先绑定 QQ 账号或在 VPS 放行 convoy_ 房间"
                        DispatchQueue.main.async {
                            self.statusText = banner
                            self.appendLog(banner)
                        }
                    }
                    let sid = (o["sender"] as? String) ?? (o["senderPeerName"] as? String) ?? ""
                    if !sid.isEmpty, sid != self.myId {
                        let rawLat = o["lat"] as? Double
                        let rawLon = o["lon"] as? Double
                        let coordSys = (o["coordSys"] as? String) ?? "wgs84"
                        let displayCoord: CLLocationCoordinate2D? = {
                            if let la = rawLat, let lo = rawLon, abs(la) > 0.01 || abs(lo) > 0.01 {
                                let c = CLLocationCoordinate2D(latitude: la, longitude: lo)
                                return (coordSys == "gcj02") ? c : CoordinateConverter.wgs84ToGCJ02(c)
                            }
                            return nil
                        }()

                        if t == "leaveRoom" {
                            DispatchQueue.main.async {
                                if let gone = self.members.removeValue(forKey: sid) {
                                    self.appendLog("👋 \(gone.name) 离开了车队")
                                }
                            }
                        } else if t == "convoy_pos" || t == "convoy_shout" || t == "joinRequest" {
                            let nameVal = o["name"] as? String
                            let charVal = o["char"] as? String
                            let speedVal = o["speed"] as? Int
                            let msgVal = o["msg"] as? String ?? ""
                            DispatchQueue.main.async {
                                guard ws === self.wsTask else { return }
                                let existing = self.members[sid]
                                let fallbackCoord = AudioPlayerManager.shared.userCoordinate
                                let finalLat = displayCoord?.latitude ?? existing?.lat ?? fallbackCoord.latitude
                                let finalLon = displayCoord?.longitude ?? existing?.lon ?? fallbackCoord.longitude
                                let m = KOnConvoyMember(
                                    id: sid,
                                    name: nameVal ?? existing?.name ?? "队友",
                                    character: charVal ?? existing?.character ?? "YUI",
                                    lat: finalLat,
                                    lon: finalLon,
                                    speed: speedVal ?? existing?.speed ?? 0,
                                    msg: msgVal,
                                    lastUpdated: Date()
                                )
                                self.members[sid] = m
                                if t == "joinRequest" {
                                    self.sendPayload("convoy_pos")
                                    self.appendLog("👋 \(m.name) 加入了车队")
                                }
                                if t == "convoy_shout", !m.msg.isEmpty {
                                    let entry = "📣 \(m.name)：\(m.msg)"
                                    self.lastShoutBubble = entry
                                    self.statusText = entry
                                    self.appendLog(entry)
                                    // 仅播放清脆对讲提示音 + 单声道朗读队友文字，避免与导航语音包同时发声混音！
                                    KOnMetronomeAudioEngine.shared.playRogerBeep(high: true)
                                    KOnCreativeSpeechHelper.shared.speak("车队队友 \(m.name) 说：\(m.msg)")
                                }
                            }
                        } else if t == "convoy_ptt_start" {
                            let senderName = o["name"] as? String ?? "队友"
                            let sr = Double(o["sr"] as? Int ?? 8000)
                            DispatchQueue.main.async {
                                self.ensureRxEngineReady(sampleRate: sr)
                                KOnMetronomeAudioEngine.shared.playRogerBeep(high: true)
                                self.isPlayingPTT = true
                                self.activeSpeakerName = senderName
                                self.statusText = "📻 \(senderName) 正在实时对讲中..."
                            }
                        } else if t == "convoy_ptt_chunk" {
                            let senderName = o["name"] as? String ?? "队友"
                            let pcmB64 = o["pcm"] as? String ?? ""
                            let sr = Double(o["sr"] as? Int ?? 8000)
                            if !pcmB64.isEmpty {
                                self.handleIncomingPttChunk(base64Pcm: pcmB64, sampleRate: sr, senderName: senderName)
                            }
                        } else if t == "convoy_ptt_end" {
                            let senderName = o["name"] as? String ?? "队友"
                            let dur = o["duration"] as? Double ?? 0.5
                            DispatchQueue.main.async {
                                KOnMetronomeAudioEngine.shared.playRogerBeep(high: false)
                                let entry = "📻 收到 \(senderName) 实时对讲（\(String(format: "%.1fs", max(0.3, dur)))）"
                                self.lastShoutBubble = entry
                                self.statusText = entry
                                self.appendLog(entry)
                                DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { [weak self] in
                                    self?.isPlayingPTT = false
                                    self?.activeSpeakerName = ""
                                    if self?.shouldStayConnected == true { self?.startBackgroundKeepAliveAudio() }
                                }
                            }
                        } else if t == "convoy_ptt" {
                            let senderName = o["name"] as? String ?? "队友"
                            let b64 = o["audio"] as? String ?? ""
                            let dur = o["duration"] as? Double ?? 1.0
                            if !b64.isEmpty {
                                self.playReceivedLegacyPTT(base64: b64, senderName: senderName, duration: dur)
                            }
                        }
                    }
                }
                if self.shouldStayConnected && ws === self.wsTask { self.receiveLoop(ws) }
            case .failure:
                DispatchQueue.main.async {
                    if self.shouldStayConnected && ws === self.wsTask {
                        self.scheduleReconnectIfNeeded()
                    }
                }
            }
        }
    }
}

// ============================================================================
// 5.1 车队实时定位小地图（同屏显示自己 + 所有联机队友）
// ============================================================================
struct KOnConvoyLiveMapView: UIViewRepresentable {
    let myCoord: CLLocationCoordinate2D
    let myNick: String
    let members: [KOnConvoyMember]
    let focusedCoord: CLLocationCoordinate2D?
    let focusTrigger: Int

    class Coordinator: NSObject, MKMapViewDelegate {
        var lastFocusTrigger: Int = -1
        var hasFittedInitial: Bool = false
        var lastMemberSig: String = ""

        func mapView(_ mapView: MKMapView, viewFor annotation: MKAnnotation) -> MKAnnotationView? {
            if annotation is MKUserLocation { return nil }
            let id = "ConvoyMiniPin"
            let view = (mapView.dequeueReusableAnnotationView(withIdentifier: id) as? MKMarkerAnnotationView)
                ?? MKMarkerAnnotationView(annotation: annotation, reuseIdentifier: id)
            view.annotation = annotation
            view.canShowCallout = true
            view.displayPriority = .required
            if (annotation.title ?? "")?.hasPrefix("📍 我") == true {
                view.markerTintColor = UIColor.systemBlue
                view.glyphText = "我"
            } else {
                view.markerTintColor = UIColor.systemOrange
                view.glyphText = "🚗"
            }
            return view
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> MKMapView {
        let mv = MKMapView()
        mv.delegate = context.coordinator
        mv.showsUserLocation = true
        mv.showsCompass = true
        mv.showsScale = true
        mv.layer.cornerRadius = 12
        mv.clipsToBounds = true
        let region = MKCoordinateRegion(center: myCoord, latitudinalMeters: 1200, longitudinalMeters: 1200)
        mv.setRegion(region, animated: false)
        return mv
    }

    func updateUIView(_ mv: MKMapView, context: Context) {
        let sig = "\(String(format: "%.5f,%.5f", myCoord.latitude, myCoord.longitude))|" +
            members.sorted(by: { $0.id < $1.id })
                .map { "\($0.id):\(String(format: "%.5f,%.5f", $0.lat, $0.lon)):\($0.speed)" }
                .joined(separator: ";")
        if context.coordinator.lastMemberSig != sig {
            context.coordinator.lastMemberSig = sig
            let old = mv.annotations.filter { !($0 is MKUserLocation) }
            mv.removeAnnotations(old)

            let mePin = MKPointAnnotation()
            mePin.coordinate = myCoord
            mePin.title = "📍 我（\(myNick)）"
            mePin.subtitle = String(format: "%.5f, %.5f", myCoord.latitude, myCoord.longitude)
            mv.addAnnotation(mePin)

            for m in members {
                let p = MKPointAnnotation()
                p.coordinate = CLLocationCoordinate2D(latitude: m.lat, longitude: m.lon)
                p.title = "🚗 \(m.name) (\(m.character))"
                p.subtitle = "\(m.speed) km/h · " + String(format: "%.5f, %.5f", m.lat, m.lon)
                mv.addAnnotation(p)
            }

            if !context.coordinator.hasFittedInitial || members.count > 0 {
                var rect = MKMapRect.null
                let myPt = MKMapPoint(myCoord)
                rect = rect.union(MKMapRect(x: myPt.x, y: myPt.y, width: 1, height: 1))
                for m in members {
                    let pt = MKMapPoint(CLLocationCoordinate2D(latitude: m.lat, longitude: m.lon))
                    rect = rect.union(MKMapRect(x: pt.x, y: pt.y, width: 1, height: 1))
                }
                if members.isEmpty {
                    mv.setRegion(MKCoordinateRegion(center: myCoord, latitudinalMeters: 900, longitudinalMeters: 900), animated: true)
                } else if !context.coordinator.hasFittedInitial {
                    mv.setVisibleMapRect(rect, edgePadding: UIEdgeInsets(top: 40, left: 40, bottom: 40, right: 40), animated: true)
                }
                context.coordinator.hasFittedInitial = true
            }
        }

        if context.coordinator.lastFocusTrigger != focusTrigger, let fc = focusedCoord {
            context.coordinator.lastFocusTrigger = focusTrigger
            mv.setRegion(MKCoordinateRegion(center: fc, latitudinalMeters: 650, longitudinalMeters: 650), animated: true)
        }
    }
}

// ============================================================================
// 5.2 共用车队面板内容（服务器配置持久化 + 实时地图 + 自己/队友精确定位 + 按住对讲）
// ============================================================================
private struct KOnConvoyPanelBody: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var convoy = KOnConvoyManager.shared
    let onOpenMainMap: (() -> Void)?
    @State private var shoutInput: String = ""
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)

    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            KOnConvoySetupControlsSectionView(convoy: convoy, httGold: httGold)
            if convoy.isConnected {
                KOnConvoyConnectedSectionView(
                    manager: manager,
                    convoy: convoy,
                    shoutInput: $shoutInput,
                    httGold: httGold,
                    onOpenMainMap: onOpenMainMap
                )
            }
        }
    }
}

private struct KOnConvoySetupControlsSectionView: View {
    @ObservedObject var convoy: KOnConvoyManager
    let httGold: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            Text("🚗 放课后车队 · 实时定位 + 对讲机（房号 1～99999）")
                .font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
            Text(convoy.statusText)
                .font(.system(size: 12)).foregroundColor(.white.opacity(0.88))

            VStack(alignment: .leading, spacing: 6) {
                Text("🌐 车队联机服务器地址（自动保存，支持域名或 wss://.../ddz）")
                    .font(.system(size: 11, weight: .bold)).foregroundColor(httGold.opacity(0.95))
                HStack(spacing: 8) {
                    TextField("输入服务器地址，如 wss://你的域名/ddz", text: $convoy.customServerURL)
                        .autocapitalization(.none)
                        .disableAutocorrection(true)
                        .textFieldStyle(RoundedBorderTextFieldStyle())
                    Button("💾 保存") { convoy.saveServerSetting() }
                        .padding(.horizontal, 10).padding(.vertical, 8)
                        .background(Color.blue).foregroundColor(.white).cornerRadius(8)
                        .font(.system(size: 12, weight: .bold))
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.07))
            .cornerRadius(10)

            HStack(spacing: 8) {
                TextField("房号 1-99999", text: $convoy.roomCode)
                    .keyboardType(.numberPad)
                    .textFieldStyle(RoundedBorderTextFieldStyle())
                    .onChange(of: convoy.roomCode) { v in
                        let d = String(v.filter { $0.isNumber }.prefix(5))
                        if d != v { convoy.roomCode = d }
                    }
                Button("随机") { convoy.roomCode = "\(Int.random(in: 1000...99999))" }
                    .padding(.horizontal, 10).padding(.vertical, 8)
                    .background(Color.purple).foregroundColor(.white).cornerRadius(8)
                    .font(.system(size: 12, weight: .bold))
            }
            TextField("我的车队昵称", text: $convoy.myNick).textFieldStyle(RoundedBorderTextFieldStyle())

            Button(action: {
                if convoy.isConnected { convoy.leaveRoom() } else { convoy.joinRoom() }
            }) {
                Text(convoy.isConnected ? "🚪 退出车队" : "📡 加入车队（同步自己与队友位置）")
                    .font(.system(size: 14, weight: .heavy))
                    .foregroundColor(convoy.isConnected ? .white : .black)
                    .frame(maxWidth: .infinity).frame(height: 44)
                    .background(convoy.isConnected ? Color.red : httGold).cornerRadius(12)
            }
        }
    }
}

private struct KOnConvoyConnectedSectionView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var convoy: KOnConvoyManager
    @Binding var shoutInput: String
    let httGold: Color
    let onOpenMainMap: (() -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 11) {
            KOnConvoyConnectionBadgeView(convoy: convoy)
            KOnConvoyLiveMapView(
                myCoord: manager.userCoordinate,
                myNick: convoy.myNick,
                members: Array(convoy.members.values),
                focusedCoord: convoy.focusedCoordinate,
                focusTrigger: convoy.focusTrigger
            )
            .frame(height: 210)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(httGold.opacity(0.5), lineWidth: 1))

            if let openMain = onOpenMainMap {
                Button(action: openMain) {
                    Text("🗺️ 返回主导航大地图查看车队")
                        .font(.system(size: 13, weight: .heavy)).foregroundColor(.white)
                        .frame(maxWidth: .infinity).frame(height: 38)
                        .background(Color.green.opacity(0.85)).cornerRadius(10)
                }
            }

            KOnConvoyMyLocationCardView(manager: manager, convoy: convoy)
            KOnConvoyPTTCardView(convoy: convoy, shoutInput: $shoutInput, httGold: httGold)
            KOnConvoyMembersListView(manager: manager, convoy: convoy, httGold: httGold)
        }
    }
}

private struct KOnConvoyConnectionBadgeView: View {
    @ObservedObject var convoy: KOnConvoyManager

    var body: some View {
        let onlineTotal = max(convoy.members.count + 1, convoy.serverAckMembers)
        let dot = convoy.isSocketOpen ? (convoy.pingRttMs > 400 ? "🟡" : "🟢") : "🟠"
        let rttLabel = convoy.pingRttMs > 0 ? "\(convoy.pingRttMs)ms" : "已连通"
        HStack(spacing: 8) {
            Text(convoy.isSocketOpen
                 ? "\(dot) \(rttLabel) · 房间 #\(convoy.roomCode) · 车队 \(onlineTotal) 人"
                 : "🟠 正在后台自动重连房间 #\(convoy.roomCode)...")
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(.white)
            Spacer()
        }
        .padding(.horizontal, 10).padding(.vertical, 6)
        .background(convoy.isSocketOpen ? Color.green.opacity(0.22) : Color.orange.opacity(0.28))
        .cornerRadius(8)
    }
}

private struct KOnConvoyMyLocationCardView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var convoy: KOnConvoyManager

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 3) {
                Text("📍 我的实时位置 · \(convoy.myNick) (\(manager.selectedCharacter.rawValue))")
                    .font(.system(size: 12, weight: .heavy)).foregroundColor(.cyan)
                Text(String(format: "经纬度 %.5f, %.5f · 车速 %d km/h",
                            manager.userCoordinate.latitude,
                            manager.userCoordinate.longitude,
                            Int(manager.currentSpeedKmh)))
                    .font(.system(size: 11, design: .monospaced)).foregroundColor(.white.opacity(0.88))
            }
            Spacer()
            Button("🎯 定位我") { convoy.focusOn(coordinate: manager.userCoordinate) }
                .font(.system(size: 11, weight: .bold)).foregroundColor(.black)
                .padding(.horizontal, 9).padding(.vertical, 6)
                .background(Color.cyan).cornerRadius(8)
        }
        .padding(10)
        .background(Color.cyan.opacity(0.14))
        .cornerRadius(10)
    }
}

private struct KOnConvoyPTTCardView: View {
    @ObservedObject var convoy: KOnConvoyManager
    @Binding var shoutInput: String
    let httGold: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("📻 车队实时对讲机").font(.system(size: 13, weight: .heavy)).foregroundColor(httGold)
                Spacer()
                if convoy.isPlayingPTT {
                    Text("🔊 正在播放队友语音...").font(.system(size: 11, weight: .bold)).foregroundColor(.green)
                }
            }
            Text(convoy.pttHint).font(.system(size: 11)).foregroundColor(.white.opacity(0.8))

            Text(convoy.isRecordingPTT ? "🔴 实时发射中 · 队友正同步听您说话（松开即停）" : "🎙️ 按住实时对讲 · 对方立刻听到（松开停止）")
                .font(.system(size: 15, weight: .heavy))
                .foregroundColor(.white)
                .frame(maxWidth: .infinity).frame(height: 54)
                .background(convoy.isRecordingPTT ? Color.red : Color.orange)
                .cornerRadius(14)
                .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.white.opacity(0.4), lineWidth: 1.5))
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { _ in if !convoy.isRecordingPTT { convoy.startPTT() } }
                        .onEnded { _ in if convoy.isRecordingPTT { convoy.stopAndSendPTT() } }
                )

            HStack(spacing: 8) {
                TextField("快捷文字喊话（例：前方服务区集合）", text: $shoutInput)
                    .textFieldStyle(RoundedBorderTextFieldStyle())
                Button("发送") {
                    convoy.sendShout(shoutInput)
                    shoutInput = ""
                }
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(Color.green).foregroundColor(.white).cornerRadius(8)
                .font(.system(size: 12, weight: .bold))
            }

            if !convoy.pttLogs.isEmpty {
                VStack(alignment: .leading, spacing: 3) {
                    ForEach(convoy.pttLogs.prefix(4), id: \.self) { line in
                        Text(line).font(.system(size: 11)).foregroundColor(.white.opacity(0.82))
                    }
                }
                .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.black.opacity(0.28)).cornerRadius(8)
            }
        }
        .padding(10)
        .background(Color.white.opacity(0.07))
        .cornerRadius(12)
    }
}

private struct KOnConvoyMembersListView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var convoy: KOnConvoyManager
    let httGold: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("👥 在线联机队友（\(convoy.members.count) 人）")
                .font(.system(size: 13, weight: .bold)).foregroundColor(httGold)
            if convoy.members.isEmpty {
                Text("房间 #\(convoy.roomCode) 暂无其他队友加入，分享房号给好友即可同屏查看位置与对讲♪")
                    .font(.system(size: 11)).foregroundColor(.white.opacity(0.7))
                    .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.white.opacity(0.05)).cornerRadius(10)
            } else {
                ForEach(Array(convoy.members.values).sorted(by: { $0.name < $1.name })) { m in
                    KOnConvoyMemberRowView(manager: manager, convoy: convoy, member: m, httGold: httGold)
                }
            }
        }
    }
}

private struct KOnConvoyMemberRowView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var convoy: KOnConvoyManager
    let member: KOnConvoyMember
    let httGold: Color

    var body: some View {
        let d = konHaversineMeters(manager.userCoordinate.latitude, manager.userCoordinate.longitude, member.lat, member.lon)
        let dStr = d < 1000 ? "\(Int(d))m" : String(format: "%.2fkm", d / 1000.0)
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 3) {
                Text("🚗 \(member.name) (\(member.character))")
                    .foregroundColor(.white).font(.system(size: 12, weight: .heavy))
                Text(String(format: "📍 %.5f, %.5f · 距你 %@ · %d km/h", member.lat, member.lon, dStr, member.speed))
                    .foregroundColor(httGold).font(.system(size: 11, design: .monospaced))
            }
            Spacer()
            Button("📍 定位") {
                convoy.focusOn(coordinate: CLLocationCoordinate2D(latitude: member.lat, longitude: member.lon))
            }
            .font(.system(size: 11, weight: .bold)).foregroundColor(.black)
            .padding(.horizontal, 9).padding(.vertical, 6)
            .background(httGold).cornerRadius(8)
        }
        .padding(10).background(Color.white.opacity(0.08)).cornerRadius(10)
    }
}

struct KOnConvoySetupSheetView: View {
    @ObservedObject var manager = AudioPlayerManager.shared
    @Environment(\.dismiss) var dismiss
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)

    var body: some View {
        NavigationView {
            ZStack {
                Color(red: 0.10, green: 0.06, blue: 0.18).ignoresSafeArea()
                ScrollView {
                    KOnConvoyPanelBody(manager: manager, onOpenMainMap: {
                        manager.isMapEnlarged = true
                        dismiss()
                    })
                    .padding(14)
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) { Text("🚗 放课后车队对讲").font(.system(size: 15, weight: .heavy)).foregroundColor(httGold) }
                ToolbarItem(placement: .navigationBarTrailing) { Button("完成") { dismiss() }.foregroundColor(.white) }
            }
        }
        .navigationViewStyle(.stack)
    }
}

// ============================================================================
// Main Creative Hub Sheet (保留并升级：巡礼雷达、车队同行、几几拍排练室、轻音手账、吃啥盲盒)
// ============================================================================
struct KOnCreativeHubSheetView: View {
    @ObservedObject var manager: AudioPlayerManager
    @Environment(\.dismiss) var dismiss
    @State private var selectedTab: Int = 0
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    private let tabs = ["⛩️ 巡礼雷达", "🚗 车队同行", "🎸 排练室", "📒 轻音手账", "🍜 吃啥盲盒"]

    var body: some View {
        NavigationView {
            ZStack {
                LinearGradient(
                    colors: [Color(red: 0.10, green: 0.06, blue: 0.18), Color(red: 0.06, green: 0.04, blue: 0.12)],
                    startPoint: .topLeading, endPoint: .bottomTrailing
                ).ignoresSafeArea()

                VStack(spacing: 0) {
                    KOnCreativeHubTabStripView(tabs: tabs, selectedTab: $selectedTab, httGold: httGold)
                    KOnCreativeHubTabBodyView(manager: manager, selectedTab: selectedTab, onDismiss: { dismiss() })
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Text("✨ 放课后创意工坊").font(.system(size: 16, weight: .heavy)).foregroundColor(httGold)
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("关闭") { KOnCreativeSpeechHelper.shared.stop(); dismiss() }.foregroundColor(.white)
                }
            }
        }
        .navigationViewStyle(.stack)
    }
}

private struct KOnCreativeHubTabStripView: View {
    let tabs: [String]
    @Binding var selectedTab: Int
    let httGold: Color

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(Array(tabs.enumerated()), id: \.offset) { idx, label in
                    Button(action: { selectedTab = idx }) {
                        Text(label)
                            .font(.system(size: 12, weight: .bold))
                            .foregroundColor(selectedTab == idx ? .black : .white)
                            .padding(.horizontal, 12).padding(.vertical, 6)
                            .background(selectedTab == idx ? httGold : Color.white.opacity(0.1))
                            .cornerRadius(14)
                    }
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 8)
        }
        .background(Color.black.opacity(0.25))
    }
}

private struct KOnCreativeHubTabBodyView: View {
    @ObservedObject var manager: AudioPlayerManager
    let selectedTab: Int
    let onDismiss: () -> Void

    var body: some View {
        switch selectedTab {
        case 0: KOnPilgrimageRadarSubView(manager: manager, onDismiss: onDismiss)
        case 1: KOnConvoyHubSubView(manager: manager, onDismiss: onDismiss)
        case 2: KOnRehearsalStudioSubView()
        case 3: KOnTravelJournalSubView(manager: manager)
        default: KOnFoodBlindBoxSubView(manager: manager, onDismiss: onDismiss)
        }
    }
}

// --- 华丽轻音圣地巡礼雷达 ---
private struct KOnPilgrimageSpot: Identifiable, Codable {
    let id: String
    let name: String
    let subtitle: String
    let lat: Double
    let lon: Double
    let character: String
    let accentHex: String
    let voiceLine: String
}

private struct KOnPilgrimageRadarSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    let onDismiss: () -> Void
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    private let httPink = Color(red: 0.98, green: 0.56, blue: 0.72)
    private let builtIn: [KOnPilgrimageSpot] = [
        KOnPilgrimageSpot(id: "toyosato", name: "丰乡小学校旧校舍群", subtitle: "樱丘高中原型 · 轻音部室 & 乌龟楼梯", lat: 35.2028, lon: 136.2297, character: "平泽唯", accentHex: "#F59E0B", voiceLine: "哇！终于来到樱丘高中部室啦，快喝一口小紬泡的红茶吧！"),
        KOnPilgrimageSpot(id: "demachiyanagi", name: "京都 · 出町柳站 / 鸭川跳乌龟", subtitle: "第1季OP & 放学散步经典取景地", lat: 35.0297, lon: 135.7725, character: "秋山澪", accentHex: "#3B82F6", voiceLine: "这里就是鸭川三角洲哦，小心别滑进水里啦！"),
        KOnPilgrimageSpot(id: "shugakuin", name: "京都 · 修学院站", subtitle: "轻音五人每天放学必经路线", lat: 35.0493, lon: 135.7908, character: "中野梓", accentHex: "#EC4899", voiceLine: "前辈，修学院站附近可是我们每天放学必经之路呢！"),
        KOnPilgrimageSpot(id: "nanzenji", name: "京都 · 南禅寺水路阁", subtitle: "《Cagayake! GIRLS》红砖拱门取景地", lat: 35.0113, lon: 135.7937, character: "琴吹紬", accentHex: "#FACC15", voiceLine: "红砖水路阁拍照太有氛围了，大家一起比个剪刀手吧～"),
        KOnPilgrimageSpot(id: "shirakawa", name: "京都 · 白川南通", subtitle: "片尾散步与京都夜色圣地", lat: 35.0055, lon: 135.7753, character: "田井中律", accentHex: "#F97316", voiceLine: "白川夜景超棒的！打卡盖章留念！"),
        KOnPilgrimageSpot(id: "jeugia", name: "京都 · JEUGIA 三条本店", subtitle: "平泽唯邂逅吉太(Gibson Les Paul)乐器店", lat: 35.0086, lon: 135.7681, character: "平泽唯", accentHex: "#EF4444", voiceLine: "就是在这里遇见吉太的！一见钟情的感觉到现在还记得呢！"),
        KOnPilgrimageSpot(id: "kyoto_art", name: "京都艺术大学 · 大台阶", subtitle: "OP 开头五人跳跃定格名场面", lat: 35.0339, lon: 135.7885, character: "秋山澪", accentHex: "#6366F1", voiceLine: "一口气跑上大台阶的感觉，就像轻音部排练一样充满元气！"),
        KOnPilgrimageSpot(id: "budokan", name: "东京 · 日本武道馆", subtitle: "放课后茶会梦想的终极舞台", lat: 35.6933, lon: 139.7498, character: "五人同台", accentHex: "#A855F7", voiceLine: "有一天我们五个人一定要站上武道馆的舞台，大声喊出 One Two Three Four！")
    ]
    @State private var customSpots: [KOnPilgrimageSpot] = []
    @State private var stampedIds: Set<String> = []
    @State private var newSpotName: String = ""
    @State private var statusBanner: String = "轻音圣地声纳已启动 · 实时追踪全球 8 大圣地与自建地标"
    @State private var sweepAngle: Double = 0

    var body: some View {
        let allSpots = builtIn + customSpots
        let progress = allSpots.isEmpty ? 0.0 : Double(stampedIds.count) / Double(allSpots.count)
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                KOnPilgrimageRadarHeaderCardView(
                    allSpots: allSpots,
                    stampedIds: stampedIds,
                    progress: progress,
                    statusBanner: statusBanner,
                    sweepAngle: sweepAngle,
                    httGold: httGold,
                    httPink: httPink
                )

                HStack(spacing: 8) {
                    TextField("将当前位置收录为专属轻音地标", text: $newSpotName)
                        .textFieldStyle(RoundedBorderTextFieldStyle())
                    Button("✨ 收录") {
                        let n = newSpotName.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !n.isEmpty else { return }
                        let sp = KOnPilgrimageSpot(id: UUID().uuidString, name: n, subtitle: "我的专属二次元巡礼地标", lat: manager.userCoordinate.latitude, lon: manager.userCoordinate.longitude, character: "平泽唯", accentHex: "#F59E0B", voiceLine: "已抵达你的专属地标「\(n)」，巡礼打卡成功！")
                        customSpots.append(sp)
                        if let d = try? JSONEncoder().encode(customSpots) { UserDefaults.standard.set(d, forKey: "htt_custom_pilgrimage_v1") }
                        newSpotName = ""
                        statusBanner = "✅ 已收录当前位置为新巡礼地标：\(n)"
                    }
                    .padding(.horizontal, 12).padding(.vertical, 8).background(httGold).foregroundColor(.black).cornerRadius(8).font(.system(size: 12, weight: .bold))
                }

                ForEach(allSpots) { spot in
                    KOnPilgrimageSpotCardView(
                        manager: manager,
                        spot: spot,
                        stamped: stampedIds.contains(spot.id),
                        httGold: httGold,
                        httPink: httPink,
                        onStamp: {
                            stampedIds.insert(spot.id)
                            UserDefaults.standard.set(Array(stampedIds), forKey: "htt_stamped_pilgrimage_v1")
                            statusBanner = "💮 已点亮「\(spot.name)」轻音圣地纪念章！"
                            KOnCreativeSpeechHelper.shared.speak(spot.voiceLine)
                        },
                        onNavigate: {
                            manager.calculateAndStartRoute(to: CLLocationCoordinate2D(latitude: spot.lat, longitude: spot.lon), title: spot.name)
                            onDismiss()
                        }
                    )
                }
            }
            .padding(14)
        }
        .onAppear {
            if let d = UserDefaults.standard.data(forKey: "htt_custom_pilgrimage_v1"),
               let arr = try? JSONDecoder().decode([KOnPilgrimageSpot].self, from: d) { customSpots = arr }
            stampedIds = Set(UserDefaults.standard.stringArray(forKey: "htt_stamped_pilgrimage_v1") ?? [])
            withAnimation(.linear(duration: 3.6).repeatForever(autoreverses: false)) {
                sweepAngle = 360
            }
        }
    }
}

private struct KOnPilgrimageRadarHeaderCardView: View {
    let allSpots: [KOnPilgrimageSpot]
    let stampedIds: Set<String>
    let progress: Double
    let statusBanner: String
    let sweepAngle: Double
    let httGold: Color
    let httPink: Color

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 18)
                .fill(LinearGradient(colors: [Color(red: 0.12, green: 0.06, blue: 0.22), Color(red: 0.22, green: 0.08, blue: 0.28), Color(red: 0.09, green: 0.05, blue: 0.16)], startPoint: .topLeading, endPoint: .bottomTrailing))
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(LinearGradient(colors: [httGold, httPink.opacity(0.75), httGold], startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 1.5))

            HStack(spacing: 14) {
                KOnPilgrimageRadarDialView(allSpots: allSpots, stampedIds: stampedIds, sweepAngle: sweepAngle, httGold: httGold, httPink: httPink)
                VStack(alignment: .leading, spacing: 6) {
                    Text("⛩️ HTT 圣地巡礼雷达")
                        .font(.system(size: 15, weight: .black))
                        .foregroundColor(httGold)
                    Text("已收集纪念章：\(stampedIds.count) / \(allSpots.count) 枚")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundColor(.white)
                    ProgressView(value: progress).tint(httPink)
                    Text(statusBanner)
                        .font(.system(size: 10.5))
                        .foregroundColor(.white.opacity(0.78))
                        .lineLimit(2)
                }
            }
            .padding(14)
        }
    }
}

private struct KOnPilgrimageRadarDialView: View {
    let allSpots: [KOnPilgrimageSpot]
    let stampedIds: Set<String>
    let sweepAngle: Double
    let httGold: Color
    let httPink: Color

    var body: some View {
        ZStack {
            Circle().stroke(httGold.opacity(0.25), lineWidth: 1).frame(width: 96, height: 96)
            Circle().stroke(httGold.opacity(0.35), lineWidth: 1).frame(width: 66, height: 66)
            Circle().stroke(httPink.opacity(0.45), lineWidth: 1).frame(width: 34, height: 34)
            Circle()
                .trim(from: 0.0, to: 0.22)
                .stroke(AngularGradient(colors: [httGold.opacity(0.0), httGold.opacity(0.85)], center: .center), lineWidth: 46)
                .frame(width: 48, height: 48)
                .rotationEffect(.degrees(sweepAngle))
            ForEach(Array(allSpots.prefix(6).enumerated()), id: \.offset) { idx, sp in
                let ang = Double(idx) * 60.0 * .pi / 180.0
                let rad: CGFloat = idx % 2 == 0 ? 34 : 20
                Circle()
                    .fill(stampedIds.contains(sp.id) ? Color.green : httPink)
                    .frame(width: 6, height: 6)
                    .shadow(color: stampedIds.contains(sp.id) ? .green : httPink, radius: 4)
                    .offset(x: CGFloat(cos(ang)) * rad, y: CGFloat(sin(ang)) * rad)
            }
            Text("🎸").font(.system(size: 16))
        }
        .frame(width: 102, height: 102)
    }
}

private struct KOnPilgrimageSpotCardView: View {
    @ObservedObject var manager: AudioPlayerManager
    let spot: KOnPilgrimageSpot
    let stamped: Bool
    let httGold: Color
    let httPink: Color
    let onStamp: () -> Void
    let onNavigate: () -> Void

    var body: some View {
        let distM = konHaversineMeters(manager.userCoordinate.latitude, manager.userCoordinate.longitude, spot.lat, spot.lon)
        let distStr = distM < 1000 ? "\(Int(distM)) m" : String(format: "%.1f km", distM / 1000.0)
        VStack(alignment: .leading, spacing: 7) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(stamped ? "💮" : "🌸")
                        Text(spot.name)
                            .font(.system(size: 13.5, weight: .heavy))
                            .foregroundColor(.white)
                    }
                    Text(spot.subtitle)
                        .font(.system(size: 10.5, weight: .semibold))
                        .foregroundColor(httPink.opacity(0.95))
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 3) {
                    Text(distStr)
                        .font(.system(size: 12, weight: .black, design: .monospaced))
                        .foregroundColor(httGold)
                    Text("🎀 \(spot.character)")
                        .font(.system(size: 9.5, weight: .bold))
                        .foregroundColor(.white.opacity(0.85))
                        .padding(.horizontal, 6).padding(.vertical, 2)
                        .background(Color.white.opacity(0.12)).cornerRadius(6)
                }
            }
            Text("「\(spot.voiceLine)」")
                .font(.system(size: 11, design: .serif))
                .foregroundColor(.white.opacity(0.76))
            HStack(spacing: 8) {
                Button(stamped ? "💮 已盖章 · 重温语音" : "📸 巡礼盖章领印章", action: onStamp)
                    .padding(.horizontal, 11).padding(.vertical, 6)
                    .background(stamped ? Color.green.opacity(0.8) : Color(red: 0.72, green: 0.25, blue: 0.56))
                    .foregroundColor(.white).cornerRadius(8).font(.system(size: 11, weight: .bold))
                Button("🧭 一键导航", action: onNavigate)
                    .padding(.horizontal, 11).padding(.vertical, 6)
                    .background(httGold).foregroundColor(.black).cornerRadius(8).font(.system(size: 11, weight: .bold))
            }
        }
        .padding(13)
        .background(
            RoundedRectangle(cornerRadius: 14)
                .fill(LinearGradient(colors: [Color.white.opacity(stamped ? 0.13 : 0.08), Color.purple.opacity(0.14)], startPoint: .topLeading, endPoint: .bottomTrailing))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(stamped ? httGold.opacity(0.75) : Color.white.opacity(0.14), lineWidth: stamped ? 1.5 : 1)
        )
    }
}

private struct KOnConvoyHubSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    let onDismiss: () -> Void
    var body: some View {
        ScrollView {
            KOnConvoyPanelBody(manager: manager, onOpenMainMap: {
                manager.isMapEnlarged = true
                onDismiss()
            })
            .padding(14)
        }
    }
}

// --- 排练室：支持几几拍（2/4、3/4、4/4、6/8）跟练琴一样 ---
private struct KOnRehearsalStudioSubView: View {
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var bpm: Int = 120
    @State private var beatsPerBar: Int = 4
    @State private var beatUnit: Int = 4
    @State private var isRunning: Bool = false
    @State private var beatIdx: Int = 0
    @State private var colorIdx: Int = 0
    @State private var beatTimer: Timer? = nil

    private let signatures: [(String, Int, Int, String)] = [
        ("2/4 拍", 2, 4, "强 · 弱（进行曲）"),
        ("3/4 拍", 3, 4, "强 · 弱 · 弱（华尔兹）"),
        ("4/4 拍", 4, 4, "强 · 弱 · 次强 · 弱（轻音摇滚常用）"),
        ("6/8 拍", 6, 8, "强 · 弱 · 弱 · 次强 · 弱 · 弱")
    ]
    private let presets: [(String, Int, Int, Int)] = [
        ("平泽唯 · 吉他 4/4", 136, 4, 4),
        ("秋山澪 · 贝斯 4/4", 128, 4, 4),
        ("田井中律 · 鼓点 6/8", 112, 6, 8),
        ("琴吹紬 · 键盘 3/4", 96, 3, 4)
    ]
    private let palette: [(String, Color)] = [
        ("平泽唯 · 暖橙", .orange), ("秋山澪 · 冰蓝", .blue),
        ("田井中律 · 活力黄", .yellow), ("琴吹紬 · 樱花粉", .pink), ("中野梓 · 薄荷绿", .mint)
    ]

    private func restartIfRunning() {
        if isRunning { toggleMetro(); toggleMetro() }
    }

    private func toggleMetro() {
        if isRunning {
            beatTimer?.invalidate(); beatTimer = nil; isRunning = false
        } else {
            isRunning = true; beatIdx = 0
            KOnMetronomeAudioEngine.shared.prepareIfNeeded()
            KOnMetronomeAudioEngine.shared.activatePlaybackSession()
            let factor = (beatUnit == 8) ? 0.5 : 1.0
            let interval = (60.0 / Double(max(40, min(220, bpm)))) * factor
            let safeBar = max(1, beatsPerBar)
            // 立刻敲响第一拍强音，灯阵与拍声完全同步
            KOnMetronomeAudioEngine.shared.playBeat(isStrong: true, isSubStrong: false)
            let t = Timer(timeInterval: interval, repeats: true) { _ in
                beatIdx = (beatIdx + 1) % safeBar
                let cur = beatIdx
                let isStrong = (cur == 0)
                let isSubStrong = (safeBar == 4 && cur == 2) || (safeBar == 6 && cur == 3)
                KOnMetronomeAudioEngine.shared.playBeat(isStrong: isStrong, isSubStrong: isSubStrong)
            }
            RunLoop.main.add(t, forMode: .common)
            beatTimer = t
        }
    }

    var body: some View {
        let glow = palette[colorIdx].1
        let activeBeat = beatIdx % max(1, beatsPerBar)
        ScrollView {
            VStack(spacing: 12) {
                Text("🎸 轻音部排练室 · 几几拍专业练琴节拍器").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)

                // 几几拍选择器
                HStack(spacing: 6) {
                    ForEach(signatures, id: \.0) { sig in
                        let sel = (beatsPerBar == sig.1 && beatUnit == sig.2)
                        Button(sig.0) {
                            beatsPerBar = sig.1; beatUnit = sig.2; beatIdx = 0
                            restartIfRunning()
                        }
                        .font(.system(size: 12, weight: .bold))
                        .foregroundColor(sel ? .black : .white)
                        .frame(maxWidth: .infinity).padding(.vertical, 8)
                        .background(sel ? httGold : Color.white.opacity(0.1)).cornerRadius(10)
                    }
                }

                // 节拍灯阵
                VStack(spacing: 8) {
                    Text("\(bpm) BPM · \(beatsPerBar)/\(beatUnit) 拍").font(.system(size: 36, weight: .black, design: .rounded)).foregroundColor(.white)
                    HStack(spacing: 10) {
                        ForEach(0..<beatsPerBar, id: \.self) { b in
                            let isCur = isRunning && activeBeat == b
                            let isAccent = (b == 0)
                            Circle()
                                .fill(isCur ? (isAccent ? Color.yellow : glow) : Color.white.opacity(0.22))
                                .frame(width: isAccent ? 24 : 18, height: isAccent ? 24 : 18)
                                .overlay(Circle().stroke(Color.white.opacity(0.5), lineWidth: isCur ? 2 : 0.5))
                        }
                    }
                    Text(signatures.first(where: { $0.1 == beatsPerBar && $0.2 == beatUnit })?.3 ?? "")
                        .font(.system(size: 11, weight: .bold)).foregroundColor(.white.opacity(0.85))
                }
                .frame(maxWidth: .infinity).frame(height: 165)
                .background(glow.opacity(isRunning && activeBeat == 0 ? 0.85 : 0.35))
                .cornerRadius(20).overlay(RoundedRectangle(cornerRadius: 20).stroke(glow, lineWidth: 2))

                HStack(spacing: 12) {
                    Button("-5 BPM") { bpm = max(40, bpm - 5); restartIfRunning() }
                        .padding(.horizontal, 14).padding(.vertical, 10).background(Color.purple).foregroundColor(.white).cornerRadius(10)
                    Button(isRunning ? "⏹ 停止节拍" : "▶️ 启动练琴") { toggleMetro() }
                        .padding(.horizontal, 18).padding(.vertical, 10).background(isRunning ? Color.red : httGold)
                        .foregroundColor(isRunning ? .white : .black).cornerRadius(10).font(.system(size: 14, weight: .heavy))
                    Button("+5 BPM") { bpm = min(220, bpm + 5); restartIfRunning() }
                        .padding(.horizontal, 14).padding(.vertical, 10).background(Color.purple).foregroundColor(.white).cornerRadius(10)
                }

                // 轻音部乐器练琴预设
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(presets, id: \.0) { p in
                            Button(p.0) {
                                bpm = p.1; beatsPerBar = p.2; beatUnit = p.3; beatIdx = 0
                                restartIfRunning()
                            }
                            .font(.system(size: 11, weight: .bold)).foregroundColor(.white)
                            .padding(.horizontal, 10).padding(.vertical, 6).background(Color.white.opacity(0.12)).cornerRadius(14)
                        }
                    }
                }

                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(Array(palette.enumerated()), id: \.offset) { idx, item in
                            Button(item.0) { colorIdx = idx }
                                .font(.system(size: 11, weight: .bold)).foregroundColor(.white)
                                .padding(.horizontal, 10).padding(.vertical, 6)
                                .background(colorIdx == idx ? item.1 : item.1.opacity(0.3)).cornerRadius(14)
                        }
                    }
                }
            }.padding(14)
        }
        .onDisappear {
            beatTimer?.invalidate()
            beatTimer = nil
            isRunning = false
        }
    }
}

// --- 华丽轻音少女 · 放课后珍藏出行手账 ---
private enum KOnJournalTheme: String, CaseIterable, Identifiable {
    case sakura = "樱丘茶会"
    case budokan = "武道馆Live"
    case toyosato = "丰乡红砖"
    case london = "伦敦旅行"
    var id: String { rawValue }
    var bgColor: UIColor {
        switch self {
        case .sakura: return UIColor(red: 1.0, green: 0.96, blue: 0.94, alpha: 1.0)
        case .budokan: return UIColor(red: 0.09, green: 0.08, blue: 0.18, alpha: 1.0)
        case .toyosato: return UIColor(red: 0.97, green: 0.93, blue: 0.85, alpha: 1.0)
        case .london: return UIColor(red: 0.96, green: 0.97, blue: 0.99, alpha: 1.0)
        }
    }
    var bannerColor: UIColor {
        switch self {
        case .sakura: return UIColor(red: 0.14, green: 0.30, blue: 0.23, alpha: 1.0)
        case .budokan: return UIColor(red: 0.25, green: 0.11, blue: 0.44, alpha: 1.0)
        case .toyosato: return UIColor(red: 0.56, green: 0.18, blue: 0.15, alpha: 1.0)
        case .london: return UIColor(red: 0.11, green: 0.20, blue: 0.42, alpha: 1.0)
        }
    }
    var accentColor: UIColor {
        switch self {
        case .sakura: return UIColor(red: 0.92, green: 0.44, blue: 0.58, alpha: 1.0)
        case .budokan: return UIColor(red: 0.98, green: 0.80, blue: 0.28, alpha: 1.0)
        case .toyosato: return UIColor(red: 0.78, green: 0.48, blue: 0.22, alpha: 1.0)
        case .london: return UIColor(red: 0.80, green: 0.18, blue: 0.24, alpha: 1.0)
        }
    }
    var isDark: Bool { self == .budokan }
    var subtitleJP: String {
        switch self {
        case .sakura: return "桜が丘高校 軽音部 · 放課後ティータイム"
        case .budokan: return "LIVE AT BUDOKAN · 放課後ティータイム"
        case .toyosato: return "豊郷小学校旧校舎群 · 聖地巡礼記録"
        case .london: return "K-ON! THE MOVIE · LONDON TRIP"
        }
    }
    var dessertText: String {
        switch self {
        case .sakura: return "草莓奶油蛋糕 & 大吉岭红茶"
        case .budokan: return "Live 后台能量棒 & 冰柠檬茶"
        case .toyosato: return "部室小圆饼干 & 绸缎红茶"
        case .london: return "英式司康饼 & 伯爵下午茶"
        }
    }
    var quoteJP: String {
        switch self {
        case .sakura: return "「大切なのは、楽しんで演奏すること！」"
        case .budokan: return "「うちらは一生、放課後ティータイムだよ！」"
        case .toyosato: return "「またみんなで、この部室でお茶しようね♪」"
        case .london: return "「音楽があれば、どこへだって行けるよ！」"
        }
    }
}

private struct KOnTravelJournalSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var selectedTheme: KOnJournalTheme = .sakura
    @State private var selectedMemberSticker: String = "平泽唯 🎸"
    @State private var favoriteSong: String = "Don't say \"lazy\""
    @State private var noteText: String = "放学后一起喝红茶、弹吉他，今天也是闪闪发光的一天！"
    @State private var previewImage: UIImage? = nil
    @State private var statusMsg: String = "支持 4 套轻音华丽主题 + 人物等比不压扁立绘 + 烫金五线谱印章"
    private let memberStickers = ["平泽唯 🎸", "秋山澪 🎸", "田井中律 🥁", "琴吹紬 🎹", "中野梓 🐱"]

    private func aspectFitRect(imageSize: CGSize, in box: CGRect) -> CGRect {
        guard imageSize.width > 0 && imageSize.height > 0 else { return box }
        let scale = min(box.width / imageSize.width, box.height / imageSize.height)
        let w = imageSize.width * scale
        let h = imageSize.height * scale
        return CGRect(x: box.midX - w / 2.0, y: box.midY - h / 2.0, width: w, height: h)
    }

    private func renderJournal() -> UIImage {
        let size = CGSize(width: 960, height: 1420)
        // Explicitly pin scale = 1.0 (960x1420 = 5.4 MB) instead of default 3x screen scale (2880x4260 = 49 MB bitmap spike!)
        let fmt = UIGraphicsImageRendererFormat()
        fmt.scale = 1.0
        fmt.opaque = true
        let renderer = UIGraphicsImageRenderer(size: size, format: fmt)
        let theme = selectedTheme
        return renderer.image { ctx in
            let cg = ctx.cgContext
            // 1. 背景纸张底色
            theme.bgColor.setFill()
            ctx.fill(CGRect(origin: .zero, size: size))

            // 2. 细腻手账方格底纹
            (theme.isDark ? UIColor.white.withAlphaComponent(0.05) : theme.accentColor.withAlphaComponent(0.09)).setStroke()
            let grid = UIBezierPath()
            for x in stride(from: 36, through: 924, by: 36) {
                grid.move(to: CGPoint(x: x, y: 24)); grid.addLine(to: CGPoint(x: x, y: 1396))
            }
            for y in stride(from: 36, through: 1384, by: 36) {
                grid.move(to: CGPoint(x: 24, y: y)); grid.addLine(to: CGPoint(x: 936, y: y))
            }
            grid.lineWidth = 1.0
            grid.stroke()

            // 3. 华丽双层烫金外框
            let goldColor = UIColor(red: 0.88, green: 0.68, blue: 0.24, alpha: 1.0)
            goldColor.setStroke()
            let outerFrame = UIBezierPath(roundedRect: CGRect(x: 18, y: 18, width: 924, height: 1384), cornerRadius: 30)
            outerFrame.lineWidth = 4
            outerFrame.stroke()
            theme.accentColor.withAlphaComponent(0.65).setStroke()
            let innerFrame = UIBezierPath(roundedRect: CGRect(x: 30, y: 30, width: 900, height: 1360), cornerRadius: 24)
            innerFrame.lineWidth = 2
            innerFrame.stroke()

            // 4. 顶部放课后茶会黑板 / 舞台横幅
            theme.bannerColor.setFill()
            let bannerRect = CGRect(x: 46, y: 48, width: 868, height: 215)
            UIBezierPath(roundedRect: bannerRect, cornerRadius: 24).fill()
            goldColor.setStroke()
            let bannerStroke = UIBezierPath(roundedRect: bannerRect, cornerRadius: 24)
            bannerStroke.lineWidth = 5
            bannerStroke.stroke()

            let jpAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 22), .foregroundColor: UIColor(red: 1.0, green: 0.85, blue: 0.45, alpha: 0.92)]
            "🌸 \(theme.subtitleJP) 🌸".draw(at: CGPoint(x: 74, y: 68), withAttributes: jpAttr)

            let titleAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 44), .foregroundColor: UIColor.white]
            "🎸 放課後ティータイム · 珍藏手账 ♪".draw(at: CGPoint(x: 72, y: 108), withAttributes: titleAttr)

            let df = DateFormatter(); df.dateFormat = "yyyy-MM-dd HH:mm"
            let subAttr: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 24, weight: .semibold), .foregroundColor: UIColor(red: 1.0, green: 0.93, blue: 0.82, alpha: 0.95)]
            "📅 \(df.string(from: Date()))   |   🎀 伴侣：\(manager.selectedCharacter.displayName(.zhHans))   |   ✨ \(theme.rawValue)".draw(at: CGPoint(x: 74, y: 184), withAttributes: subAttr)

            // 5. 拍立得精装卡片（严格等比立绘，绝不压扁！）
            let cardBg = theme.isDark ? UIColor(red: 0.16, green: 0.14, blue: 0.28, alpha: 1.0) : UIColor.white
            cardBg.setFill()
            let cardRect = CGRect(x: 48, y: 292, width: 864, height: 420)
            UIBezierPath(roundedRect: cardRect, cornerRadius: 26).fill()
            theme.accentColor.setStroke()
            let cardStroke = UIBezierPath(roundedRect: cardRect, cornerRadius: 26)
            cardStroke.lineWidth = 3.5
            cardStroke.stroke()

            // 拍立得内框 + 柔和光晕底
            let photoFrame = CGRect(x: 74, y: 318, width: 278, height: 368)
            (theme.isDark ? UIColor(red: 0.24, green: 0.18, blue: 0.38, alpha: 1.0) : UIColor(red: 1.0, green: 0.94, blue: 0.96, alpha: 1.0)).setFill()
            UIBezierPath(roundedRect: photoFrame, cornerRadius: 18).fill()
            goldColor.withAlphaComponent(0.8).setStroke()
            let pfStroke = UIBezierPath(roundedRect: photoFrame, cornerRadius: 18)
            pfStroke.lineWidth = 2.5
            pfStroke.stroke()

            if let mascot = manager.currentSpriteFrame {
                let targetBox = CGRect(x: photoFrame.minX + 14, y: photoFrame.minY + 14, width: photoFrame.width - 28, height: photoFrame.height - 64)
                let drawRect = aspectFitRect(imageSize: mascot.size, in: targetBox)
                mascot.draw(in: drawRect)
            }
            let capAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 22), .foregroundColor: theme.isDark ? UIColor(red: 1.0, green: 0.85, blue: 0.45, alpha: 1.0) : theme.bannerColor]
            "★ \(selectedMemberSticker) ★".draw(at: CGPoint(x: photoFrame.minX + 54, y: photoFrame.maxY - 40), withAttributes: capAttr)

            // 右侧四维数据徽章
            let primaryText = theme.isDark ? UIColor.white : UIColor(red: 0.24, green: 0.13, blue: 0.26, alpha: 1.0)
            let secondaryText = theme.isDark ? UIColor(red: 1.0, green: 0.86, blue: 0.48, alpha: 1.0) : theme.accentColor
            let infoItems: [(String, String)] = [
                ("🎵 今日主打 BGM", favoriteSong),
                ("📍 巡礼坐标", String(format: "%.4f, %.4f", manager.userCoordinate.latitude, manager.userCoordinate.longitude)),
                ("🍰 茶会限定甜点", theme.dessertText),
                ("🎼 成员打卡签章", "\(selectedMemberSticker) · 樱丘轻音部认证")
            ]
            for (idx, item) in infoItems.enumerated() {
                let rowY = CGFloat(326 + idx * 92)
                let rowRect = CGRect(x: 376, y: rowY, width: 508, height: 78)
                (theme.isDark ? UIColor.white.withAlphaComponent(0.08) : UIColor(red: 0.99, green: 0.96, blue: 0.92, alpha: 1.0)).setFill()
                UIBezierPath(roundedRect: rowRect, cornerRadius: 14).fill()
                let kAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 20), .foregroundColor: secondaryText]
                let vAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 24), .foregroundColor: primaryText]
                item.0.draw(at: CGPoint(x: 394, y: rowY + 10), withAttributes: kAttr)
                item.1.draw(in: CGRect(x: 394, y: rowY + 38, width: 476, height: 34), withAttributes: vAttr)
            }

            // 6. 放课后手记便签区（虚线边框 + 胶带装饰）
            let noteBg = theme.isDark ? UIColor(red: 0.15, green: 0.14, blue: 0.24, alpha: 1.0) : UIColor(red: 1.0, green: 0.99, blue: 0.90, alpha: 1.0)
            noteBg.setFill()
            let noteRect = CGRect(x: 48, y: 744, width: 864, height: 270)
            UIBezierPath(roundedRect: noteRect, cornerRadius: 22).fill()
            cg.saveGState()
            goldColor.setStroke()
            let dashPath = UIBezierPath(roundedRect: noteRect, cornerRadius: 22)
            dashPath.lineWidth = 3
            dashPath.setLineDash([10, 8], count: 2, phase: 0)
            dashPath.stroke()
            cg.restoreGState()

            let noteHeaderAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 26), .foregroundColor: secondaryText]
            "📝 放课后茶会手记 · After School Diary".draw(at: CGPoint(x: 78, y: 768), withAttributes: noteHeaderAttr)
            let noteBodyAttr: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 30), .foregroundColor: primaryText]
            noteText.draw(in: CGRect(x: 78, y: 816, width: 804, height: 180), withAttributes: noteBodyAttr)

            // 7. 精致五线谱 & 轻音日文金句
            theme.accentColor.withAlphaComponent(0.45).setStroke()
            let staffPath = UIBezierPath()
            for row in 0..<5 {
                let y = CGFloat(1058 + row * 18)
                staffPath.move(to: CGPoint(x: 56, y: y)); staffPath.addLine(to: CGPoint(x: 904, y: y))
            }
            staffPath.lineWidth = 2.0
            staffPath.stroke()

            let quoteAttr: [NSAttributedString.Key: Any] = [.font: UIFont.italicSystemFont(ofSize: 30), .foregroundColor: theme.isDark ? UIColor(red: 1.0, green: 0.85, blue: 0.45, alpha: 1.0) : theme.bannerColor]
            "♪ ♫ \(theme.quoteJP) ♬ ♩".draw(at: CGPoint(x: 78, y: 1076), withAttributes: quoteAttr)

            // 8. 底部左侧樱丘部室编号 + 右侧双圈朱红茶会印章
            let footAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 22), .foregroundColor: primaryText.withAlphaComponent(0.75)]
            "SAKURA HIGH SCHOOL · LIGHT MUSIC CLUB\nHO-KAGO TEA TIME OFFICIAL LOG".draw(at: CGPoint(x: 72, y: 1245), withAttributes: footAttr)

            let sealRed = UIColor(red: 0.88, green: 0.18, blue: 0.22, alpha: 0.92)
            sealRed.setStroke()
            let sealOuter = UIBezierPath(ovalIn: CGRect(x: 688, y: 1170, width: 196, height: 196))
            sealOuter.lineWidth = 6
            sealOuter.stroke()
            let sealInner = UIBezierPath(ovalIn: CGRect(x: 702, y: 1184, width: 168, height: 168))
            sealInner.lineWidth = 2.5
            sealInner.stroke()
            let sealTopAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 22), .foregroundColor: sealRed]
            let sealMidAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 34), .foregroundColor: sealRed]
            "放課後茶会".draw(at: CGPoint(x: 730, y: 1212), withAttributes: sealTopAttr)
            "HTT".draw(at: CGPoint(x: 750, y: 1248), withAttributes: sealMidAttr)
            "認証済 ♪".draw(at: CGPoint(x: 742, y: 1296), withAttributes: sealTopAttr)
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("📒 轻音少女 · 放课后珍藏手账")
                    .font(.system(size: 15, weight: .black))
                    .foregroundColor(httGold)
                Text(statusMsg)
                    .font(.system(size: 11.5))
                    .foregroundColor(.white.opacity(0.82))

                // 主题皮肤选择器
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(KOnJournalTheme.allCases) { t in
                            Button(action: {
                                selectedTheme = t
                                previewImage = renderJournal()
                            }) {
                                Text("✨ \(t.rawValue)")
                                    .font(.system(size: 11.5, weight: .bold))
                                    .foregroundColor(selectedTheme == t ? .black : .white)
                                    .padding(.horizontal, 12).padding(.vertical, 6)
                                    .background(selectedTheme == t ? httGold : Color.white.opacity(0.12))
                                    .cornerRadius(14)
                            }
                        }
                    }
                }

                // 成员贴纸选择器
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(memberStickers, id: \.self) { st in
                            Button(action: {
                                selectedMemberSticker = st
                                previewImage = renderJournal()
                            }) {
                                Text(st)
                                    .font(.system(size: 11, weight: .bold))
                                    .foregroundColor(selectedMemberSticker == st ? .white : .white.opacity(0.75))
                                    .padding(.horizontal, 10).padding(.vertical, 5)
                                    .background(selectedMemberSticker == st ? Color.pink.opacity(0.85) : Color.white.opacity(0.08))
                                    .cornerRadius(12)
                            }
                        }
                    }
                }

                TextField("今日主打轻音歌曲", text: $favoriteSong).textFieldStyle(RoundedBorderTextFieldStyle())
                TextField("手账寄语", text: $noteText).textFieldStyle(RoundedBorderTextFieldStyle())

                Button(action: {
                    let img = renderJournal()
                    previewImage = img
                    let saver = PhotoAlbumSaver()
                    statusMsg = "⏳ 正在保存轻音手账到相册..."
                    saver.save(img) { ok in
                        DispatchQueue.main.async {
                            saver.onComplete = nil
                            if ok {
                                statusMsg = "✅ 华丽轻音手账长图已保存到相册，快去 QQ 群晒图吧！"
                                KOnCreativeSpeechHelper.shared.speak("放课后珍藏出行手账已经画好并保存到相册啦！")
                            } else {
                                statusMsg = "⚠️ 保存失败，请在系统设置中允许访问照片权限后重试"
                            }
                        }
                    }
                }) {
                    Text("🖼️ 生成华丽轻音手账并保存相册")
                        .font(.system(size: 14, weight: .heavy)).foregroundColor(.black)
                        .frame(maxWidth: .infinity).frame(height: 46).background(httGold).cornerRadius(12)
                }

                if let img = previewImage {
                    Image(uiImage: img)
                        .resizable()
                        .scaledToFit()
                        .cornerRadius(16)
                        .overlay(RoundedRectangle(cornerRadius: 16).stroke(httGold.opacity(0.6), lineWidth: 1.5))
                }
            }
            .padding(14)
        }
        .onAppear {
            if previewImage == nil { previewImage = renderJournal() }
        }
    }
}

// --- 修复后的「今天吃什么」附近探店盲盒（多源POI + 去重不重抽 + 云端轻音语音） ---
private struct KOnFoodPlace: Equatable {
    let name: String; let cuisine: String; let lat: Double; let lon: Double; let distMeters: Int
}

private struct KOnFoodBlindBoxSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    let onDismiss: () -> Void
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var selectedCuisine: String = "全部"
    @State private var isSearching: Bool = false
    @State private var searchToken: Int = 0
    @State private var drawn: KOnFoodPlace? = nil
    @State private var candidatesList: [KOnFoodPlace] = []
    @State private var recentNames: Set<String> = []
    @State private var statusText: String = "基于高德与地图 POI 搜索附近真实好店，可随机抽也可直接点选"

    private func drawFood() {
        KOnCreativeSpeechHelper.shared.stop()
        searchToken += 1
        let myToken = searchToken
        isSearching = true
        statusText = "正在搜寻附近 3km 内的「\(selectedCuisine)」美食..."
        let lat = manager.userCoordinate.latitude
        let lon = manager.userCoordinate.longitude
        let cuisine = selectedCuisine

        DispatchQueue.global(qos: .userInitiated).async {
            let foundLock = NSLock()
            var found: [KOnFoodPlace] = []
            func appendFound(_ place: KOnFoodPlace) {
                foundLock.lock()
                found.append(place)
                foundLock.unlock()
            }
            func currentFoundCount() -> Int {
                foundLock.lock()
                let c = found.count
                foundLock.unlock()
                return c
            }
            // 0. Primary: Optional self-hosted Amap POI Proxy (when VPS domain is configured)
            let amapKw = cuisine == "全部" ? "餐厅" : cuisine
            if let encKw = amapKw.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
               let amapUrl = KOnServerConfig.urlIfConfigured("/api/poi/search?keywords=\(encKw)&location=\(lon),\(lat)") {
                let req = URLRequest(url: amapUrl, timeoutInterval: 5.5)
                let sem = DispatchSemaphore(value: 0)
                URLSession.shared.dataTask(with: req) { data, _, _ in
                    if let d = data, let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                       (obj["status"] as? String) == "1",
                       let pois = obj["pois"] as? [[String: Any]] {
                        for poi in pois {
                            let name = (poi["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                            let locStr = poi["location"] as? String ?? ""
                            let parts = locStr.split(separator: ",")
                            if !name.isEmpty, parts.count == 2,
                               let lo = Double(parts[0]), let la = Double(parts[1]) {
                                let dist = Int(poi["distance"] as? String ?? "") ?? Int(konHaversineMeters(lat, lon, la, lo))
                                appendFound(KOnFoodPlace(name: name, cuisine: cuisine, lat: la, lon: lo, distMeters: dist))
                            }
                        }
                    }
                    sem.signal()
                }.resume()
                _ = sem.wait(timeout: .now() + 6.0)
            }

            // 0.5 Retry with generic "餐厅" if specific cuisine returned 0 from Amap proxy
            if currentFoundCount() == 0 && cuisine != "全部" {
                if let encFb = "餐厅".addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
                   let fbUrl = KOnServerConfig.urlIfConfigured("/api/poi/search?keywords=\(encFb)&location=\(lon),\(lat)") {
                    let req = URLRequest(url: fbUrl, timeoutInterval: 5.0)
                    let sem = DispatchSemaphore(value: 0)
                    URLSession.shared.dataTask(with: req) { data, _, _ in
                        if let d = data, let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                           (obj["status"] as? String) == "1",
                           let pois = obj["pois"] as? [[String: Any]] {
                            for poi in pois {
                                let name = (poi["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                                let parts = (poi["location"] as? String ?? "").split(separator: ",")
                                if !name.isEmpty, parts.count == 2,
                                   let lo = Double(parts[0]), let la = Double(parts[1]) {
                                    let dist = Int(poi["distance"] as? String ?? "") ?? Int(konHaversineMeters(lat, lon, la, lo))
                                    appendFound(KOnFoodPlace(name: name, cuisine: "餐厅推荐", lat: la, lon: lo, distMeters: dist))
                                }
                            }
                        }
                        sem.signal()
                    }.resume()
                    _ = sem.wait(timeout: .now() + 5.5)
                }
            }

            // 0.8 Native Apple MapKit MKLocalSearch (fast & reliable inside Mainland China & HK)
            if currentFoundCount() < 5 {
                let mkReq = MKLocalSearch.Request()
                mkReq.naturalLanguageQuery = (cuisine == "全部") ? "餐厅" : cuisine
                mkReq.region = MKCoordinateRegion(
                    center: CLLocationCoordinate2D(latitude: lat, longitude: lon),
                    latitudinalMeters: 3500, longitudinalMeters: 3500
                )
                let sem = DispatchSemaphore(value: 0)
                MKLocalSearch(request: mkReq).start { resp, _ in
                    if let items = resp?.mapItems {
                        for item in items {
                            let name = (item.name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                            let c = item.placemark.coordinate
                            if !name.isEmpty {
                                let dist = Int(konHaversineMeters(lat, lon, c.latitude, c.longitude))
                                appendFound(KOnFoodPlace(name: name, cuisine: cuisine, lat: c.latitude, lon: c.longitude, distMeters: dist))
                            }
                        }
                    }
                    sem.signal()
                }
                _ = sem.wait(timeout: .now() + 4.5)
            }

            // 1. Fallback: Overpass real nearby amenity=restaurant/cafe/fast_food
            if currentFoundCount() < 3 {
            let qAmenity = (cuisine == "奶茶" || cuisine == "咖啡" || cuisine == "甜品") ? "cafe|ice_cream|fast_food" : "restaurant|fast_food|cafe"
            let overpassQuery = "[out:json][timeout:6];(node(around:2500,\(lat),\(lon))[\"amenity\"~\"\(qAmenity)\"][\"name\"];way(around:2500,\(lat),\(lon))[\"amenity\"~\"\(qAmenity)\"][\"name\"];);out center 25;"
            if let opUrl = URL(string: "https://overpass-api.de/api/interpreter") {
                var req = URLRequest(url: opUrl, timeoutInterval: 6.5)
                req.httpMethod = "POST"
                req.httpBody = ("data=" + (overpassQuery.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")).data(using: .utf8)
                let sem = DispatchSemaphore(value: 0)
                URLSession.shared.dataTask(with: req) { data, _, _ in
                    if let d = data, let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                       let elems = obj["elements"] as? [[String: Any]] {
                        for el in elems {
                            let tags = el["tags"] as? [String: Any] ?? [:]
                            let name = (tags["name"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                            let la = (el["lat"] as? Double) ?? ((el["center"] as? [String: Any])?["lat"] as? Double)
                            let lo = (el["lon"] as? Double) ?? ((el["center"] as? [String: Any])?["lon"] as? Double)
                            if !name.isEmpty, let la = la, let lo = lo {
                                let aligned = CoordinateConverter.wgs84ToGCJ02(CLLocationCoordinate2D(latitude: la, longitude: lo))
                                let dist = Int(konHaversineMeters(lat, lon, aligned.latitude, aligned.longitude))
                                appendFound(KOnFoodPlace(name: name, cuisine: cuisine, lat: aligned.latitude, lon: aligned.longitude, distMeters: dist))
                            }
                        }
                    }
                    sem.signal()
                }.resume()
                _ = sem.wait(timeout: .now() + 7.0)
            }

            // 2. Fallback / Supplement: Nominatim with expanded keyword
            if currentFoundCount() < 5 {
                let kw = cuisine == "全部" ? "餐厅 美食" : "\(cuisine) 美食"
                let enc = kw.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "restaurant"
                let d = 0.025
                if let url = URL(string: "https://nominatim.openstreetmap.org/search?q=\(enc)&format=json&limit=15&accept-language=zh-CN&viewbox=\(lon - d),\(lat + d),\(lon + d),\(lat - d)&bounded=1") {
                    var req = URLRequest(url: url, timeoutInterval: 6.0)
                    req.setValue("HTT-NaviCompanion/2.8", forHTTPHeaderField: "User-Agent")
                    let sem = DispatchSemaphore(value: 0)
                    URLSession.shared.dataTask(with: req) { data, _, _ in
                        if let data = data, let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
                            for o in arr {
                                if let laStr = o["lat"] as? String, let loStr = o["lon"] as? String,
                                   let la = Double(laStr), let lo = Double(loStr) {
                                    let name: String
                                    if let rawName = o["name"] as? String, !rawName.isEmpty {
                                        name = rawName
                                    } else {
                                        name = (o["display_name"] as? String)?.components(separatedBy: ",").first ?? ""
                                    }
                                    if !name.isEmpty {
                                        let aligned = CoordinateConverter.wgs84ToGCJ02(CLLocationCoordinate2D(latitude: la, longitude: lo))
                                        appendFound(KOnFoodPlace(name: name, cuisine: cuisine, lat: aligned.latitude, lon: aligned.longitude, distMeters: Int(konHaversineMeters(lat, lon, aligned.latitude, aligned.longitude))))
                                    }
                                }
                            }
                        }
                        sem.signal()
                    }.resume()
                    _ = sem.wait(timeout: .now() + 6.5)
                }
            }

            }

            // Deduplicate and filter by cuisine if possible
            foundLock.lock()
            let snapshotFound = found
            foundLock.unlock()
            var seen = Set<String>()
            let unique = snapshotFound.filter { seen.insert($0.name).inserted }
            let pool = unique

            DispatchQueue.main.async {
                guard myToken == searchToken else { return }
                isSearching = false
                candidatesList = Array(pool.sorted { $0.distMeters < $1.distMeters }.prefix(8))
                if pool.isEmpty {
                    statusText = "⚠️ 附近暂无「\(cuisine)」搜索结果，请换个分类或切换「全部」重试"
                    return
                }
                var candidates = pool.filter { !recentNames.contains($0.name) }
                if candidates.isEmpty {
                    recentNames.removeAll()
                    candidates = pool
                }
                if let p = candidates.randomElement() {
                    recentNames.insert(p.name)
                    drawn = p
                    statusText = "🎉 共找到 \(pool.count) 家店，已抽中：「\(p.name)」（约 \(p.distMeters)m）"
                    KOnCreativeSpeechHelper.shared.speak("今天吃什么盲盒抽中啦！小唯推荐去 \(p.name)，距离大约 \(p.distMeters) 米！")
                }
            }
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("🍜 今天吃什么 · 附近探店盲盒导航").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusText).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                KOnFoodCuisineStripView(selectedCuisine: $selectedCuisine, httGold: httGold, onSelect: drawFood)
                Button(action: drawFood) {
                    Text(isSearching ? "🎰 正在搜寻附近真实好店..." : "🎲 抽取今天吃什么盲盒")
                        .font(.system(size: 14, weight: .heavy)).foregroundColor(.black)
                        .frame(maxWidth: .infinity).frame(height: 46).background(httGold).cornerRadius(12)
                }
                .disabled(isSearching)

                if let p = drawn {
                    KOnFoodDrawnResultCardView(place: p, httGold: httGold) {
                        manager.calculateAndStartRoute(to: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lon), title: p.name)
                        onDismiss()
                    }
                }

                KOnFoodCandidatesListView(
                    candidates: candidatesList,
                    selectedName: drawn?.name,
                    httGold: httGold,
                    onPick: { item in
                        drawn = item
                        statusText = "✅ 已选定：「\(item.name)」（约 \(item.distMeters)m）"
                    }
                )
            }
            .padding(14)
        }
    }
}

private struct KOnFoodCuisineStripView: View {
    @Binding var selectedCuisine: String
    let httGold: Color
    let onSelect: () -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(["全部", "火锅", "拉面", "奶茶", "咖啡", "烧烤", "甜品"], id: \.self) { c in
                    Button(action: { selectedCuisine = c; onSelect() }) {
                        Text(c)
                            .font(.system(size: 12, weight: .bold))
                            .foregroundColor(selectedCuisine == c ? .black : .white)
                            .padding(.horizontal, 12).padding(.vertical, 6)
                            .background(selectedCuisine == c ? httGold : Color.white.opacity(0.12))
                            .cornerRadius(14)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

private struct KOnFoodDrawnResultCardView: View {
    let place: KOnFoodPlace
    let httGold: Color
    let onNavigate: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("🍽️ \(place.name)").font(.system(size: 16, weight: .heavy)).foregroundColor(httGold)
            Text("距离约 \(place.distMeters) 米 · 分类：\(place.cuisine)").font(.system(size: 12)).foregroundColor(.white.opacity(0.8))
            Button("🧭 立即一键导航前往", action: onNavigate)
                .frame(maxWidth: .infinity).padding(.vertical, 10)
                .background(Color.green.opacity(0.8)).foregroundColor(.white).cornerRadius(10).font(.system(size: 13, weight: .bold))
        }
        .padding(14).background(Color(red: 0.16, green: 0.09, blue: 0.26)).cornerRadius(14)
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(httGold, lineWidth: 1.5))
    }
}

private struct KOnFoodCandidatesListView: View {
    let candidates: [KOnFoodPlace]
    let selectedName: String?
    let httGold: Color
    let onPick: (KOnFoodPlace) -> Void

    var body: some View {
        if !candidates.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text("📍 附近真店候选（点选可直接切换）").font(.system(size: 12, weight: .bold)).foregroundColor(httGold)
                ForEach(candidates, id: \.name) { item in
                    Button(action: { onPick(item) }) {
                        HStack {
                            Text(item.name).font(.system(size: 13, weight: .semibold)).foregroundColor(.white).lineLimit(1)
                            Spacer()
                            Text("\(item.distMeters)m").font(.system(size: 11)).foregroundColor(httGold)
                        }
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(selectedName == item.name ? httGold.opacity(0.22) : Color.white.opacity(0.08))
                        .cornerRadius(10)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }
}

struct KOnTransitNapSheetView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var nap = KOnTransitNapManager.shared
    @Environment(\.dismiss) var dismiss
    @State private var stationInput: String = ""
    @State private var radiusMeters: Int = 500
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)

    var body: some View {
        NavigationView {
            ZStack {
                Color(red: 0.10, green: 0.06, blue: 0.18).ignoresSafeArea()
                VStack(alignment: .leading, spacing: 14) {
                    Text("😴 公交/地铁 防坐过站").font(.system(size: 16, weight: .heavy)).foregroundColor(httGold)
                    Text(nap.statusLine).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                    TextField("下车站点名称", text: $stationInput)
                        .textFieldStyle(RoundedBorderTextFieldStyle())
                    HStack(spacing: 8) {
                        ForEach([300, 500, 1000], id: \.self) { r in
                            Button("\(r)米提醒") { radiusMeters = r }
                                .font(.system(size: 12, weight: .bold))
                                .foregroundColor(radiusMeters == r ? .black : .white)
                                .padding(.horizontal, 12).padding(.vertical, 6)
                                .background(radiusMeters == r ? httGold : Color.white.opacity(0.12))
                                .cornerRadius(10)
                        }
                    }
                    Button(action: {
                        if nap.isArmed {
                            nap.disarm()
                        } else if let target = manager.destinationCoord {
                            nap.arm(name: stationInput, lat: target.latitude, lon: target.longitude, radius: radiusMeters)
                        } else {
                            nap.statusLine = "⚠️ 请先在导航搜索中设定目标下车站点或终点，再开启防坐过站闹钟！"
                        }
                    }) {
                        Text(nap.isArmed ? "🛑 关闭闹钟" : "⏰ 以当前导航终点开启守护")
                            .font(.system(size: 14, weight: .heavy))
                            .foregroundColor(nap.isArmed ? .white : .black)
                            .frame(maxWidth: .infinity).frame(height: 46)
                            .background(nap.isArmed ? Color.red : httGold)
                            .cornerRadius(12)
                    }
                    Spacer()
                }
                .padding(16)
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) { Text("😴 防坐过站").font(.system(size: 15, weight: .heavy)).foregroundColor(httGold) }
                ToolbarItem(placement: .navigationBarTrailing) { Button("完成") { dismiss() }.foregroundColor(.white) }
            }
        }
        .navigationViewStyle(.stack)
        .onAppear {
            stationInput = nap.stationName.isEmpty ? (manager.destinationName.isEmpty ? "目标下车点" : manager.destinationName) : nap.stationName
            radiusMeters = nap.radiusMeters
        }
    }
}
