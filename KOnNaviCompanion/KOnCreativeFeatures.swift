import SwiftUI
import UIKit
import Combine
import AVFoundation
import CoreLocation
import Network
import AudioToolbox

// ============================================================================
// 14. 客厅大屏计分板 局域网 HTTP 投屏服务 (iOS NWListener Live Scoreboard)
// ============================================================================
final class KOnPartyLiveBoardServer: ObservableObject {
    static let shared = KOnPartyLiveBoardServer()
    @Published var isRunning: Bool = false
    @Published var castURL: String = ""
    @Published var currentGameTitle: String = "放课后派对"
    @Published var currentRoundInfo: String = "等待开局"
    @Published var currentBanner: String = "欢迎来到放课后茶会派对！"
    @Published var alivePlayers: [String] = []
    @Published var eliminatedLog: [String] = []
    @Published var lastPunishment: String = "暂无惩罚记录"
    @Published var pendingPunishmentPlayer: String = ""

    private var listener: NWListener?
    private let queue = DispatchQueue(label: "com.tomy.htt.liveboard")

    func getLocalIP() -> String {
        var address = "127.0.0.1"
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        if getifaddrs(&ifaddr) == 0, let first = ifaddr {
            var ptr: UnsafeMutablePointer<ifaddrs>? = first
            while let cur = ptr {
                let flags = Int32(cur.pointee.ifa_flags)
                let addr = cur.pointee.ifa_addr.pointee
                if (flags & (IFF_UP | IFF_RUNNING | IFF_LOOPBACK)) == (IFF_UP | IFF_RUNNING),
                   addr.sa_family == UInt8(AF_INET) {
                    var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                    if getnameinfo(cur.pointee.ifa_addr, socklen_t(addr.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
                        let ip = String(cString: host)
                        if ip.hasPrefix("192.168.") || ip.hasPrefix("10.") || ip.hasPrefix("172.") {
                            address = ip
                            break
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
        do {
            let port = NWEndpoint.Port(rawValue: 8765)!
            let l = try NWListener(using: .tcp, on: port)
            l.newConnectionHandler = { [weak self] conn in
                self?.handle(conn)
            }
            l.start(queue: queue)
            listener = l
            let url = "http://\(getLocalIP()):8765"
            DispatchQueue.main.async {
                self.isRunning = true
                self.castURL = url
            }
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
            conn.send(content: resp, completion: .contentProcessed { _ in
                conn.cancel()
            })
        }
    }

    private func esc(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
    }

    private func buildHtml() -> String {
        let aliveHtml = alivePlayers.isEmpty
            ? "<span class='tag'>暂无玩家</span>"
            : alivePlayers.map { "<span class='tag alive'>\(esc($0))</span>" }.joined()
        let elimHtml = eliminatedLog.isEmpty
            ? "<li style='opacity:.6'>暂无淘汰记录</li>"
            : eliminatedLog.map { "<li>\(esc($0))</li>" }.joined()
        return """
        <!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="2"><title>放课后派对 · 客厅大屏计分板</title><style>body{margin:0;background:#140b24;color:#fff;font-family:-apple-system,sans-serif;padding:24px}.card{background:#23133d;border:2px solid #fad048;border-radius:18px;padding:20px;margin-bottom:18px}h1{color:#fad048;margin:0 0 8px;font-size:28px}.sub{font-size:18px;opacity:.9}.tag{display:inline-block;padding:8px 16px;margin:6px;border-radius:20px;background:#3e2469;font-weight:bold;font-size:18px}.alive{border:1px solid #81c784;color:#c8e6c9}ul{padding-left:20px;font-size:18px;line-height:1.7}.punish{color:#ff8a80;font-size:20px;font-weight:bold}</style></head><body><div class="card"><h1>🎉 \(esc(currentGameTitle))</h1><div class="sub">\(esc(currentRoundInfo)) · \(esc(currentBanner))</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">👥 当前存活玩家</h2><div>\(aliveHtml)</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">📋 淘汰与战况记录</h2><ul>\(elimHtml)</ul></div><div class="card"><h2 style="color:#fad048;margin-top:0">🎡 最新惩罚转盘</h2><div class="punish">\(esc(lastPunishment))</div></div></body></html>
        """
    }
}

// ============================================================================
// 7. 放课后惩罚转盘 (Party Punishment Wheel)
// ============================================================================
struct KOnPartyPunishmentWheelView: View {
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    private let kItemsKey = "htt_party_wheel_items_v1"
    private let defaultItems = [
        "模仿平泽唯喊一句「我是笨蛋唯！」",
        "发一个 5 元群红包 / 扣 20 QQ 群金币",
        "清唱 10 秒轻音歌曲《Don't say lazy》",
        "给右手边玩家倒一杯茶或饮料",
        "真心话：说出最近一次社死经历",
        "摆一个轻音部经典 Pose 合影",
        "下一轮全程用粤语/方言发言",
        "安全过关！免除本次惩罚 🎉"
    ]
    @State private var wheelItems: [String] = []
    @State private var customInput: String = ""
    @State private var targetPlayer: String = "本局输家"
    @State private var isSpinning: Bool = false
    @State private var highlightedIdx: Int = 0
    @State private var resultText: String = "点击启动转盘，决定本局输家惩罚！"
    @State private var coinStatus: String = ""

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
        let totalSteps = 18 + Int.random(in: 0..<wheelItems.count)
        var step = 0
        func tick() {
            if step < totalSteps {
                highlightedIdx = (highlightedIdx + 1) % wheelItems.count
                step += 1
                let delaySec = 0.05 + Double(step) * 0.011
                DispatchQueue.main.asyncAfter(deadline: .now() + delaySec) { tick() }
            } else {
                let chosen = wheelItems[highlightedIdx]
                resultText = "🎯 \(targetPlayer) 抽中：\(chosen)"
                KOnPartyLiveBoardServer.shared.lastPunishment = resultText
                isSpinning = false
            }
        }
        tick()
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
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
                    Button(action: spinWheel) {
                        Text(isSpinning ? "🎰 转盘高速旋转中..." : "🎲 启动惩罚转盘")
                            .font(.system(size: 15, weight: .heavy))
                            .foregroundColor(.black)
                            .frame(maxWidth: .infinity)
                            .frame(height: 46)
                            .background(httGold)
                            .cornerRadius(12)
                    }
                    .disabled(isSpinning)

                    if !coinStatus.isEmpty {
                        Text(coinStatus)
                            .font(.system(size: 12))
                            .foregroundColor(.green)
                    }
                    Button("🪙 一键登记扣 20 QQ 群金币") {
                        coinStatus = "🪙 已记录「\(targetPlayer)」惩罚扣除 20 QQ 群金币（请至群内兑现红包）"
                        KOnPartyLiveBoardServer.shared.lastPunishment = "\(targetPlayer)：已记录扣 20 QQ 群金币发红包"
                    }
                    .font(.system(size: 12, weight: .bold))
                    .foregroundColor(httGold)
                }
                .padding(14)
                .background(Color(red: 0.17, green: 0.08, blue: 0.27))
                .cornerRadius(16)
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(httGold, lineWidth: 1.5))

                VStack(alignment: .leading, spacing: 6) {
                    Text("📝 惩罚词条池（可自定义增删）")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundColor(httGold)
                    ForEach(Array(wheelItems.enumerated()), id: \.offset) { idx, item in
                        HStack {
                            Text("\(idx + 1). \(item)")
                                .font(.system(size: 12))
                                .foregroundColor(.white)
                            Spacer()
                            if wheelItems.count > 2 {
                                Button("✕") {
                                    wheelItems.remove(at: idx)
                                    UserDefaults.standard.set(wheelItems, forKey: kItemsKey)
                                }
                                .foregroundColor(.red)
                                .font(.system(size: 12, weight: .bold))
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 8)
                        .background(idx == highlightedIdx ? Color.purple.opacity(0.75) : Color.white.opacity(0.06))
                        .cornerRadius(10)
                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(idx == highlightedIdx ? httGold : Color.clear, lineWidth: 1.5))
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
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(httGold)
                        .foregroundColor(.black)
                        .cornerRadius(8)
                        .font(.system(size: 12, weight: .bold))
                    }
                }
                .padding(12)
                .background(Color.white.opacity(0.08))
                .cornerRadius(14)
            }
            .padding(14)
        }
        .onAppear { loadItems() }
    }
}

// ============================================================================
// Shared Helpers
// ============================================================================
private func konHaversineMeters(_ lat1: Double, _ lon1: Double, _ lat2: Double, _ lon2: Double) -> Double {
    let c1 = CLLocation(latitude: lat1, longitude: lon1)
    let c2 = CLLocation(latitude: lat2, longitude: lon2)
    return c1.distance(from: c2)
}

private final class KOnCreativeSpeechHelper {
    static let shared = KOnCreativeSpeechHelper()
    private let synth = AVSpeechSynthesizer()
    func speak(_ text: String) {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: "zh-CN")
        u.rate = 0.50
        synth.speak(u)
    }
    func stop() {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
    }
}

// ============================================================================
// Main Creative Hub Sheet (放课后创意工坊：其余 12 项原创功能完整集成)
// ============================================================================
struct KOnCreativeHubSheetView: View {
    @ObservedObject var manager: AudioPlayerManager
    @Environment(\.dismiss) var dismiss
    @State private var selectedTab: Int = 0
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    private let tabs = [
        "⛩️ 巡礼雷达", "🚗 车队同行", "🍵 堵车剧场", "🎙️ 好友语音",
        "🏎️ 痛车仪表", "🎸 排练室", "📒 出行手账", "⏰ 防坐过站",
        "🌤️ 天气换装", "🍜 吃啥盲盒", "🍰 摸头喂食", "🗣️ 方言整活"
    ]

    var body: some View {
        NavigationView {
            ZStack {
                LinearGradient(
                    colors: [Color(red: 0.10, green: 0.06, blue: 0.18), Color(red: 0.06, green: 0.04, blue: 0.12)],
                    startPoint: .topLeading, endPoint: .bottomTrailing
                ).ignoresSafeArea()

                VStack(spacing: 0) {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            ForEach(Array(tabs.enumerated()), id: \.offset) { idx, label in
                                Button(action: { selectedTab = idx }) {
                                    Text(label)
                                        .font(.system(size: 12, weight: .bold))
                                        .foregroundColor(selectedTab == idx ? .black : .white)
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 6)
                                        .background(selectedTab == idx ? httGold : Color.white.opacity(0.1))
                                        .cornerRadius(14)
                                }
                            }
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                    }
                    .background(Color.black.opacity(0.25))

                    Group {
                        switch selectedTab {
                        case 0: KOnPilgrimageRadarSubView(manager: manager, onDismiss: { dismiss() })
                        case 1: KOnConvoySubView(manager: manager)
                        case 2: KOnTrafficJamTheaterSubView(manager: manager)
                        case 3: KOnFriendVoiceWorkshopSubView()
                        case 4: KOnItashaDashboardSubView(manager: manager)
                        case 5: KOnRehearsalStudioSubView()
                        case 6: KOnTravelJournalSubView(manager: manager)
                        case 7: KOnGeofenceNapAlarmSubView(manager: manager)
                        case 8: KOnWeatherOutfitSubView(manager: manager)
                        case 9: KOnFoodBlindBoxSubView(manager: manager, onDismiss: { dismiss() })
                        case 10: KOnPetPatFeedSubView()
                        default: KOnDialectStylePackSubView()
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    Text("✨ 放课后创意工坊")
                        .font(.system(size: 16, weight: .heavy))
                        .foregroundColor(httGold)
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("关闭") {
                        KOnCreativeSpeechHelper.shared.stop()
                        dismiss()
                    }
                    .foregroundColor(.white)
                }
            }
        }
        .navigationViewStyle(.stack)
    }
}

// --- #1 轻音圣地巡礼雷达 ---
private struct KOnPilgrimageSpot: Identifiable, Codable {
    let id: String
    let name: String
    let lat: Double
    let lon: Double
    let character: String
    let voiceLine: String
}

private struct KOnPilgrimageRadarSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    let onDismiss: () -> Void
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    private let builtIn: [KOnPilgrimageSpot] = [
        KOnPilgrimageSpot(id: "toyosato", name: "丰乡小学旧校舍（樱丘高中原型）", lat: 35.2028, lon: 136.2297, character: "平泽唯", voiceLine: "哇！终于来到樱丘高中部室啦，快喝一口小紬泡的红茶吧！"),
        KOnPilgrimageSpot(id: "demachiyanagi", name: "京都 · 出町柳站 / 鸭川跳乌龟", lat: 35.0297, lon: 135.7725, character: "秋山澪", voiceLine: "这里就是鸭川三角洲哦，小心别滑进水里啦！"),
        KOnPilgrimageSpot(id: "shugakuin", name: "京都 · 修学院站（放学常走路线）", lat: 35.0493, lon: 135.7908, character: "中野梓", voiceLine: "前辈，修学院站附近可是我们每天放学必经之路呢！"),
        KOnPilgrimageSpot(id: "nanzenji", name: "京都 · 南禅寺水路阁（OP取景地）", lat: 35.0113, lon: 135.7937, character: "琴吹紬", voiceLine: "红砖水路阁拍照太有氛围了，大家一起比个剪刀手吧～"),
        KOnPilgrimageSpot(id: "shirakawa", name: "京都 · 白川南通（片尾散步地）", lat: 35.0055, lon: 135.7753, character: "田井中律", voiceLine: "白川夜景超棒的！打卡盖章留念！")
    ]
    @State private var customSpots: [KOnPilgrimageSpot] = []
    @State private var stampedIds: Set<String> = []
    @State private var newSpotName: String = ""
    @State private var statusBanner: String = "实时监测附近 500m 内轻音圣地与自建地标"

    var body: some View {
        let allSpots = builtIn + customSpots
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("⛩️ 轻音圣地巡礼雷达 · 已点亮 \(stampedIds.count)/\(allSpots.count) 枚电子印章")
                    .font(.system(size: 14, weight: .heavy))
                    .foregroundColor(httGold)
                Text(statusBanner).font(.system(size: 12)).foregroundColor(.white.opacity(0.8))

                HStack(spacing: 8) {
                    TextField("将当前位置存为二次元地标", text: $newSpotName)
                        .textFieldStyle(RoundedBorderTextFieldStyle())
                    Button("添加") {
                        let n = newSpotName.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !n.isEmpty else { return }
                        let sp = KOnPilgrimageSpot(id: UUID().uuidString, name: n, lat: manager.userCoordinate.latitude, lon: manager.userCoordinate.longitude, character: "平泽唯", voiceLine: "已抵达你的专属地标「\(n)」，巡礼打卡成功！")
                        customSpots.append(sp)
                        if let d = try? JSONEncoder().encode(customSpots) {
                            UserDefaults.standard.set(d, forKey: "htt_custom_pilgrimage_v1")
                        }
                        newSpotName = ""
                        statusBanner = "✅ 已收录当前位置为新巡礼地标：\(n)"
                    }
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .background(httGold).foregroundColor(.black).cornerRadius(8).font(.system(size: 12, weight: .bold))
                }

                ForEach(allSpots) { spot in
                    let distM = konHaversineMeters(manager.userCoordinate.latitude, manager.userCoordinate.longitude, spot.lat, spot.lon)
                    let distStr = distM < 1000 ? "\(Int(distM))m" : String(format: "%.1fkm", distM / 1000.0)
                    let stamped = stampedIds.contains(spot.id)
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text("\(stamped ? "💮 " : "📍 ")\(spot.name)").font(.system(size: 13, weight: .bold)).foregroundColor(.white)
                            Spacer()
                            Text(distStr).font(.system(size: 12, weight: .bold)).foregroundColor(httGold)
                        }
                        Text("限定剧情语音（\(spot.character)）：\(spot.voiceLine)")
                            .font(.system(size: 11)).foregroundColor(.white.opacity(0.72))
                        HStack(spacing: 8) {
                            Button(stamped ? "💮 重温打卡语音" : "📸 打卡领印章") {
                                stampedIds.insert(spot.id)
                                UserDefaults.standard.set(Array(stampedIds), forKey: "htt_stamped_pilgrimage_v1")
                                statusBanner = "💮 已盖章点亮「\(spot.name)」电子印章！"
                                KOnCreativeSpeechHelper.shared.speak(spot.voiceLine)
                            }
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background(stamped ? Color.green.opacity(0.75) : Color.purple.opacity(0.8))
                            .foregroundColor(.white).cornerRadius(8).font(.system(size: 11, weight: .bold))

                            Button("🧭 一键导航") {
                                manager.calculateAndStartRoute(to: CLLocationCoordinate2D(latitude: spot.lat, longitude: spot.lon), title: spot.name)
                                onDismiss()
                            }
                            .padding(.horizontal, 10).padding(.vertical, 6)
                            .background(httGold).foregroundColor(.black).cornerRadius(8).font(.system(size: 11, weight: .bold))
                        }
                    }
                    .padding(12).background(Color.white.opacity(0.08)).cornerRadius(12)
                }
            }
            .padding(14)
        }
        .onAppear {
            if let d = UserDefaults.standard.data(forKey: "htt_custom_pilgrimage_v1"),
               let arr = try? JSONDecoder().decode([KOnPilgrimageSpot].self, from: d) {
                customSpots = arr
            }
            stampedIds = Set(UserDefaults.standard.stringArray(forKey: "htt_stamped_pilgrimage_v1") ?? [])
        }
    }
}

// --- #2 放课后车队实时同行 ---
private struct KOnConvoyMember: Identifiable {
    let id: String
    let name: String
    let character: String
    let lat: Double
    let lon: Double
    let speed: Int
    let msg: String
}

private struct KOnConvoySubView: View {
    @ObservedObject var manager: AudioPlayerManager
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var roomCode: String = "HTT01"
    @State private var myNick: String = "轻音车主"
    @State private var shoutText: String = ""
    @State private var isConnected: Bool = false
    @State private var statusText: String = "输入车队房号即可与好友实时共享位置与喊话"
    @State private var members: [String: KOnConvoyMember] = [:]
    @State private var wsTask: URLSessionWebSocketTask? = nil
    private let myId = UUID().uuidString.prefix(8).description

    private func sendPayload(_ type: String, msg: String = "") {
        guard let ws = wsTask else { return }
        let dict: [String: Any] = [
            "type": type,
            "room": "convoy_\(roomCode.trimmingCharacters(in: .whitespaces))",
            "roomCode": "convoy_\(roomCode.trimmingCharacters(in: .whitespaces))",
            "sender": myId,
            "name": myNick,
            "char": manager.selectedCharacter.rawValue,
            "lat": manager.userCoordinate.latitude,
            "lon": manager.userCoordinate.longitude,
            "speed": Int(manager.currentSpeedKmh),
            "msg": msg
        ]
        if let d = try? JSONSerialization.data(withJSONObject: dict), let str = String(data: d, encoding: .utf8) {
            ws.send(.string(str)) { _ in }
        }
    }

    private func receiveLoop(_ ws: URLSessionWebSocketTask) {
        ws.receive { result in
            switch result {
            case .success(let message):
                if case .string(let txt) = message,
                   let d = txt.data(using: .utf8),
                   let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
                    let t = o["type"] as? String ?? ""
                    let sid = o["sender"] as? String ?? ""
                    if (t == "convoy_pos" || t == "convoy_shout"), !sid.isEmpty, sid != myId {
                        let m = KOnConvoyMember(
                            id: sid,
                            name: o["name"] as? String ?? "队友",
                            character: o["char"] as? String ?? "YUI",
                            lat: o["lat"] as? Double ?? manager.userCoordinate.latitude,
                            lon: o["lon"] as? Double ?? manager.userCoordinate.longitude,
                            speed: o["speed"] as? Int ?? 0,
                            msg: o["msg"] as? String ?? ""
                        )
                        DispatchQueue.main.async {
                            members[sid] = m
                            if t == "convoy_shout", !m.msg.isEmpty {
                                statusText = "📣 \(m.name) 喊话：\(m.msg)"
                                KOnCreativeSpeechHelper.shared.speak("车队队友 \(m.name) 说：\(m.msg)")
                            }
                        }
                    }
                }
                if isConnected { receiveLoop(ws) }
            case .failure:
                DispatchQueue.main.async {
                    isConnected = false
                    statusText = "⚠️ 车队连接已断开"
                }
            }
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("🚗 放课后车队 · 实时同行导航").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusText).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                HStack(spacing: 8) {
                    TextField("车队房号", text: $roomCode).textFieldStyle(RoundedBorderTextFieldStyle())
                    TextField("我的昵称", text: $myNick).textFieldStyle(RoundedBorderTextFieldStyle())
                }
                Button(action: {
                    if isConnected {
                        wsTask?.cancel(with: .goingAway, reason: nil)
                        wsTask = nil
                        isConnected = false
                        statusText = "已退出车队频道"
                    } else if let url = URL(string: "wss://azusa.online/ddz") {
                        let ws = URLSession.shared.webSocketTask(with: url)
                        wsTask = ws
                        ws.resume()
                        isConnected = true
                        statusText = "✅ 已加入车队「\(roomCode)」· 实时同步中"
                        sendPayload("join")
                        sendPayload("convoy_pos")
                        receiveLoop(ws)
                    }
                }) {
                    Text(isConnected ? "🚪 退出车队" : "📡 加入/创建车队频道")
                        .font(.system(size: 14, weight: .heavy))
                        .foregroundColor(isConnected ? .white : .black)
                        .frame(maxWidth: .infinity).frame(height: 44)
                        .background(isConnected ? Color.red : httGold).cornerRadius(12)
                }
                if isConnected {
                    HStack(spacing: 8) {
                        TextField("输入语音喊话（如：前方服务区休息）", text: $shoutText).textFieldStyle(RoundedBorderTextFieldStyle())
                        Button("喊话") {
                            let m = shoutText.trimmingCharacters(in: .whitespacesAndNewlines)
                            if !m.isEmpty {
                                sendPayload("convoy_shout", msg: m)
                                statusText = "📣 已发送喊话：\(m)"
                                shoutText = ""
                            }
                        }
                        .padding(.horizontal, 12).padding(.vertical, 8).background(Color.purple).foregroundColor(.white).cornerRadius(8).font(.system(size: 12, weight: .bold))
                    }
                }
                Text("👥 在线车队成员（\(members.count + 1) 人）").font(.system(size: 13, weight: .bold)).foregroundColor(httGold)
                HStack {
                    Text("🎸 \(myNick)（我）").foregroundColor(.white).font(.system(size: 12, weight: .bold))
                    Spacer()
                    Text("\(Int(manager.currentSpeedKmh)) km/h").foregroundColor(.green).font(.system(size: 12))
                }
                .padding(10).background(Color.white.opacity(0.08)).cornerRadius(10)

                ForEach(Array(members.values)) { m in
                    let d = konHaversineMeters(manager.userCoordinate.latitude, manager.userCoordinate.longitude, m.lat, m.lon)
                    let dStr = d < 1000 ? "\(Int(d))m" : String(format: "%.1fkm", d / 1000.0)
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text("🚗 \(m.name) (\(m.character))").foregroundColor(.white).font(.system(size: 12, weight: .bold))
                            Spacer()
                            Text("距你 \(dStr) · \(m.speed) km/h").foregroundColor(httGold).font(.system(size: 12))
                        }
                        if !m.msg.isEmpty {
                            Text("💬 \(m.msg)").foregroundColor(.white.opacity(0.8)).font(.system(size: 11))
                        }
                    }
                    .padding(10).background(Color.white.opacity(0.08)).cornerRadius(10)
                }
            }
            .padding(14)
        }
        .onDisappear {
            wsTask?.cancel(with: .goingAway, reason: nil)
            wsTask = nil
            isConnected = false
        }
    }
}

// --- #3 堵车专属轻音茶会小剧场 ---
private struct KOnTrafficJamTheaterSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var autoTrigger: Bool = true
    @State private var lowSpeedSeconds: Int = 0
    @State private var skitLines: [String] = []
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()
    private let builtInSkits = [
        [
            "平泽唯：呜哇，前面的车怎么一动不动呀，好像一只大蜗牛～",
            "琴吹紬：没关系哦，趁着堵车正好来一杯大吉岭红茶配草莓蛋糕吧！",
            "田井中律：喂喂！开着车呢，喝茶等到了目的地再说啦！",
            "秋山澪：大家深呼吸放松一下，安全第一，慢慢开就好。",
            "中野梓：前辈们别吵啦，前面绿灯好像亮了，准备起步吧！"
        ],
        [
            "田井中律：堵车太无聊了，我们来玩词语接龙吧！吉他！",
            "平泽唯：塔……蛋糕塔！嘿嘿，说到蛋糕我就饿了。",
            "中野梓：唯前辈，接龙不是这样接的啦……",
            "琴吹紬：呵呵，等会到地方我们真的去吃甜点好不好？",
            "秋山澪：好啦好啦，大家保持好心情，路况很快就会通畅的！"
        ]
    ]

    private func triggerSkit() {
        if KOnLocalLLMManager.shared.hasSavedCloudKey {
            let hr = Calendar.current.component(.hour, from: Date())
            let sys = "你是轻音少女五人组（平泽唯、秋山澪、田井中律、琴吹紬、中野梓）。现在用户正在堵车，请生成一段5句轻松治愈的日常茶会短剧，每人1句，格式为「角色名：台词」，换行分隔，总字数不超过140字。"
            KOnLocalLLMManager.shared.askCloudAIForPartyGame(systemPrompt: sys, userPrompt: "现在是\(hr)点，正在堵车，请演一段茶会小剧场。") { raw in
                let lines = (raw ?? "").components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
                let chosen = lines.isEmpty ? (builtInSkits.randomElement() ?? []) : Array(lines.prefix(6))
                DispatchQueue.main.async {
                    skitLines = chosen
                    KOnCreativeSpeechHelper.shared.speak(chosen.joined(separator: "。"))
                }
            }
        } else {
            let chosen = builtInSkits.randomElement() ?? []
            skitLines = chosen
            KOnCreativeSpeechHelper.shared.speak(chosen.joined(separator: "。"))
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("🍵 堵车专属 · 轻音茶会小剧场").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text("当前车速：\(Int(manager.currentSpeedKmh)) km/h · 低速累计：\(lowSpeedSeconds)s / 180s")
                    .font(.system(size: 12)).foregroundColor(.white.opacity(0.8))
                Toggle("🚦 堵车超 3 分钟自动触发剧场", isOn: $autoTrigger).foregroundColor(.white).tint(httGold)
                Button(action: triggerSkit) {
                    Text("🎭 立即播放一段轻音茶会小剧场")
                        .font(.system(size: 14, weight: .heavy)).foregroundColor(.black)
                        .frame(maxWidth: .infinity).frame(height: 46).background(httGold).cornerRadius(12)
                }
                if !skitLines.isEmpty {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(skitLines, id: \.self) { line in
                            Text(line).font(.system(size: 13)).foregroundColor(.white)
                        }
                    }
                    .padding(12).background(Color.white.opacity(0.08)).cornerRadius(14)
                }
            }
            .padding(14)
        }
        .onReceive(timer) { _ in
            guard autoTrigger else { return }
            if manager.currentSpeedKmh < 5.0 {
                lowSpeedSeconds += 1
                if lowSpeedSeconds == 180 { triggerSkit() }
            } else {
                lowSpeedSeconds = 0
                if manager.currentSpeedKmh >= 10.0 { KOnCreativeSpeechHelper.shared.stop() }
            }
        }
    }
}

// --- #5 聚会限定好友语音导航包工坊 ---
private struct KOnFriendVoiceWorkshopSubView: View {
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var friendName: String = UserDefaults.standard.string(forKey: "htt_friend_voice_name") ?? "同行好友"
    @State private var isEnabled: Bool = UserDefaults.standard.bool(forKey: "htt_friend_voice_enabled")
    @State private var isRecording: Bool = false
    @State private var hasClip: Bool = false
    @State private var statusMsg: String = "录制 5 秒好友说话，即可作为聚会临时导航声线配置"
    @State private var recorder: AVAudioRecorder? = nil
    @State private var player: AVAudioPlayer? = nil

    private var clipURL: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("htt_friend_voice_ref.m4a")
    }

    private func stopRec() {
        recorder?.stop()
        recorder = nil
        isRecording = false
        hasClip = FileManager.default.fileExists(atPath: clipURL.path)
        statusMsg = hasClip ? "✅ 已保存「\(friendName)」5 秒参考音，可试听或启用！" : "⚠️ 录音未保存，请检查麦克风权限"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("🎙️ 好友语音导航包工坊（5秒零样本克隆）").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusMsg).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                TextField("好友声线名称", text: $friendName).textFieldStyle(RoundedBorderTextFieldStyle())
                Button(action: {
                    if isRecording {
                        stopRec()
                    } else {
                        do {
                            try AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
                            try AVAudioSession.sharedInstance().setActive(true)
                            let settings: [String: Any] = [
                                AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
                                AVSampleRateKey: 24000,
                                AVNumberOfChannelsKey: 1,
                                AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue
                            ]
                            let r = try AVAudioRecorder(url: clipURL, settings: settings)
                            r.record(forDuration: 5.0)
                            recorder = r
                            isRecording = true
                            statusMsg = "🔴 正在录制 5 秒参考音，请让好友朗读「前方路口请右转，注意安全」..."
                            DispatchQueue.main.asyncAfter(deadline: .now() + 5.1) {
                                if isRecording { stopRec() }
                            }
                        } catch {
                            statusMsg = "⚠️ 录音启动失败：\(error.localizedDescription)"
                        }
                    }
                }) {
                    Text(isRecording ? "⏹ 正在录制（5秒自动停）..." : "🎙️ 开始录制 5 秒好友声音")
                        .font(.system(size: 14, weight: .heavy))
                        .foregroundColor(isRecording ? .white : .black)
                        .frame(maxWidth: .infinity).frame(height: 46)
                        .background(isRecording ? Color.red : httGold).cornerRadius(12)
                }

                if hasClip {
                    HStack(spacing: 8) {
                        Button("▶️ 试听参考音") {
                            if let p = try? AVAudioPlayer(contentsOf: clipURL) {
                                player = p
                                p.play()
                                statusMsg = "🔊 正在回放「\(friendName)」原始参考音..."
                            }
                        }
                        .frame(maxWidth: .infinity).padding(.vertical, 10)
                        .background(Color.purple).foregroundColor(.white).cornerRadius(10).font(.system(size: 12, weight: .bold))

                        Button("✨ 设为导航声线") {
                            UserDefaults.standard.set(friendName, forKey: "htt_friend_voice_name")
                            UserDefaults.standard.set(true, forKey: "htt_friend_voice_enabled")
                            isEnabled = true
                            statusMsg = "✅ 已启用「\(friendName)」聚会专属导航播报包！"
                            KOnCreativeSpeechHelper.shared.speak("已切换为好友 \(friendName) 的聚会限定导航语音包")
                        }
                        .frame(maxWidth: .infinity).padding(.vertical, 10)
                        .background(Color.green.opacity(0.8)).foregroundColor(.white).cornerRadius(10).font(.system(size: 12, weight: .bold))
                    }
                }
                Toggle("🚗 启用好友临时导航语音", isOn: $isEnabled)
                    .foregroundColor(.white).tint(httGold)
                    .onChange(of: isEnabled) { v in UserDefaults.standard.set(v, forKey: "htt_friend_voice_enabled") }
            }
            .padding(14)
        }
        .onAppear { hasClip = FileManager.default.fileExists(atPath: clipURL.path) }
    }
}

// --- #6 动态表情痛车仪表盘 ---
private struct KOnItashaDashboardSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var simSpeed: Int = -1

    var body: some View {
        let spd = simSpeed >= 0 ? simSpeed : Int(manager.currentSpeedKmh)
        let mood: (String, String, String, Color) = {
            if spd >= 120 { return ("💢🥁", "阿律敲头警告！超速啦！", "喂！时速已经 \(spd) 了，赶紧松油门减速！", Color.red.opacity(0.55)) }
            if spd >= 40 && spd <= 95 { return ("🍵✨", "小紬端茶点赞 · 平稳巡航", "开得好稳呀，坐副驾超级舒服呢～", Color.green.opacity(0.45)) }
            if spd == 0 { return ("😴🐱", "阿梓驻车待命中", "车停稳了，休息一会儿再出发吧。", Color.purple.opacity(0.5)) }
            return ("🎶😊", "轻音部元气护航中", "保持当前节奏，放学后茶会一路同行！", Color.blue.opacity(0.45))
        }()

        ScrollView {
            VStack(spacing: 12) {
                VStack(spacing: 8) {
                    Text(mood.0).font(.system(size: 54))
                    Text("\(spd)").font(.system(size: 68, weight: .black, design: .rounded)).foregroundColor(.white)
                    Text("KM / H · 伴侣：\(manager.selectedCharacter.rawValue)").font(.system(size: 13, weight: .bold)).foregroundColor(httGold)
                    Text(mood.1).font(.system(size: 16, weight: .heavy)).foregroundColor(.white)
                    Text(mood.2).font(.system(size: 12)).foregroundColor(.white.opacity(0.9)).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity).padding(22)
                .background(mood.3).cornerRadius(22)
                .overlay(RoundedRectangle(cornerRadius: 22).stroke(httGold, lineWidth: 2))

                HStack(spacing: 6) {
                    ForEach([(-1, "实时GPS"), (0, "驻车"), (65, "平稳巡航"), (125, "超速警告")], id: \.0) { item in
                        Button(item.1) { simSpeed = item.0 }
                            .font(.system(size: 11, weight: .bold))
                            .foregroundColor(simSpeed == item.0 ? .black : .white)
                            .frame(maxWidth: .infinity).padding(.vertical, 8)
                            .background(simSpeed == item.0 ? httGold : Color.purple.opacity(0.5))
                            .cornerRadius(10)
                    }
                }
            }
            .padding(14)
        }
    }
}

// --- #8 轻音部排练室（节拍器 + 应援棒） ---
private struct KOnRehearsalStudioSubView: View {
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var bpm: Int = 120
    @State private var isRunning: Bool = false
    @State private var beatIdx: Int = 0
    @State private var colorIdx: Int = 0
    @State private var beatTimer: Timer? = nil

    private let palette: [(String, Color)] = [
        ("平泽唯 · 暖橙", .orange),
        ("秋山澪 · 冰蓝", .blue),
        ("田井中律 · 活力黄", .yellow),
        ("琴吹紬 · 樱花粉", .pink),
        ("中野梓 · 薄荷绿", .mint)
    ]

    private func toggleMetro() {
        if isRunning {
            beatTimer?.invalidate()
            beatTimer = nil
            isRunning = false
        } else {
            isRunning = true
            let interval = 60.0 / Double(max(60, min(200, bpm)))
            beatTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { _ in
                AudioServicesPlaySystemSound(beatIdx % 4 == 0 ? 1104 : 1103)
                beatIdx = (beatIdx + 1) % 4
            }
        }
    }

    var body: some View {
        let glow = palette[colorIdx].1
        ScrollView {
            VStack(spacing: 12) {
                Text("🎸 轻音部排练室 · BPM 节拍器 & 应援棒").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                VStack(spacing: 6) {
                    Text("\(bpm) BPM").font(.system(size: 44, weight: .black, design: .rounded)).foregroundColor(.white)
                    Text("第 \(beatIdx + 1) / 4 拍 · \(palette[colorIdx].0)").font(.system(size: 13, weight: .bold)).foregroundColor(.white)
                }
                .frame(maxWidth: .infinity).frame(height: 170)
                .background(glow.opacity(isRunning && beatIdx % 2 == 1 ? 0.85 : 0.35))
                .cornerRadius(20)
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(glow, lineWidth: 2))

                HStack(spacing: 12) {
                    Button("-5 BPM") { bpm = max(60, bpm - 5); if isRunning { toggleMetro(); toggleMetro() } }
                        .padding(.horizontal, 14).padding(.vertical, 10).background(Color.purple).foregroundColor(.white).cornerRadius(10)
                    Button(isRunning ? "⏹ 停止节拍" : "▶️ 启动排练") { toggleMetro() }
                        .padding(.horizontal, 18).padding(.vertical, 10).background(isRunning ? Color.red : httGold)
                        .foregroundColor(isRunning ? .white : .black).cornerRadius(10).font(.system(size: 14, weight: .heavy))
                    Button("+5 BPM") { bpm = min(200, bpm + 5); if isRunning { toggleMetro(); toggleMetro() } }
                        .padding(.horizontal, 14).padding(.vertical, 10).background(Color.purple).foregroundColor(.white).cornerRadius(10)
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
            }
            .padding(14)
        }
        .onDisappear { beatTimer?.invalidate(); beatTimer = nil }
    }
}

// --- #9 一键生成放课后出行手账图 ---
private struct KOnTravelJournalSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var favoriteSong: String = "Don't say \"lazy\""
    @State private var noteText: String = "和轻音部一起出发，今天也是元气满满的一天！"
    @State private var previewImage: UIImage? = nil
    @State private var statusMsg: String = "生成带「放课后茶会」部室印章的纪念手账长图"

    private func renderJournal() -> UIImage {
        let size = CGSize(width: 900, height: 1200)
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            UIColor(red: 1.0, green: 0.97, blue: 0.92, alpha: 1.0).setFill()
            ctx.fill(CGRect(origin: .zero, size: size))

            UIColor(red: 0.24, green: 0.14, blue: 0.41, alpha: 1.0).setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: 900, height: 180))

            let titleAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 44), .foregroundColor: UIColor(red: 0.98, green: 0.80, blue: 0.28, alpha: 1.0)]
            "放课后茶会 · 出行纪念手账".draw(at: CGPoint(x: 50, y: 46), withAttributes: titleAttr)

            let df = DateFormatter(); df.dateFormat = "yyyy-MM-dd HH:mm"
            let subAttr: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 26), .foregroundColor: UIColor.white]
            "日期：\(df.string(from: Date()))  |  伴侣：\(manager.selectedCharacter.rawValue)".draw(at: CGPoint(x: 50, y: 118), withAttributes: subAttr)

            UIColor.white.setFill()
            UIBezierPath(roundedRect: CGRect(x: 50, y: 220, width: 800, height: 290), cornerRadius: 24).fill()

            let bodyAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 32), .foregroundColor: UIColor(red: 0.17, green: 0.08, blue: 0.27, alpha: 1.0)]
            "🎵 随行播放金曲：\(favoriteSong)".draw(at: CGPoint(x: 84, y: 275), withAttributes: bodyAttr)
            "📍 当前坐标：\(String(format: "%.4f, %.4f", manager.userCoordinate.latitude, manager.userCoordinate.longitude))".draw(at: CGPoint(x: 84, y: 345), withAttributes: bodyAttr)
            "💮 樱丘高中轻音部 · 认证出行".draw(at: CGPoint(x: 84, y: 415), withAttributes: bodyAttr)

            let noteAttr: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 30), .foregroundColor: UIColor.darkGray]
            "📝 旅途手记：\n\(noteText)".draw(in: CGRect(x: 54, y: 560, width: 790, height: 260), withAttributes: noteAttr)

            UIColor.systemRed.setStroke()
            let stampPath = UIBezierPath(ovalIn: CGRect(x: 620, y: 860, width: 190, height: 190))
            stampPath.lineWidth = 6
            stampPath.stroke()
            let stampAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 30), .foregroundColor: UIColor.systemRed]
            "放课后\n茶会印".draw(at: CGPoint(x: 668, y: 916), withAttributes: stampAttr)
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("📒 一键生成 · 放课后出行手账图").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusMsg).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                TextField("今日主打轻音歌曲", text: $favoriteSong).textFieldStyle(RoundedBorderTextFieldStyle())
                TextField("手账寄语", text: $noteText).textFieldStyle(RoundedBorderTextFieldStyle())
                Button(action: {
                    let img = renderJournal()
                    previewImage = img
                    UIImageWriteToSavedPhotosAlbum(img, nil, nil, nil)
                    statusMsg = "✅ 手账长图已生成并保存到系统相册，可直接发 QQ 群晒图！"
                }) {
                    Text("🖼️ 生成并保存到相册")
                        .font(.system(size: 14, weight: .heavy)).foregroundColor(.black)
                        .frame(maxWidth: .infinity).frame(height: 46).background(httGold).cornerRadius(12)
                }
                if let img = previewImage {
                    Image(uiImage: img).resizable().scaledToFit().cornerRadius(14)
                }
            }
            .padding(14)
        }
    }
}

// --- #10 地铁/公交防坐过站地理围栏闹钟 ---
private struct KOnGeofenceNapAlarmSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var stationName: String = "目标下车站点"
    @State private var targetLat: String = ""
    @State private var targetLon: String = ""
    @State private var radiusMeters: Int = 500
    @State private var napActive: Bool = false
    @State private var statusMsg: String = "开启小睡模式后，距下车点进入围栏自动语音+连续震动叫醒"
    private let timer = Timer.publish(every: 3, on: .main, in: .common).autoconnect()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("⏰ 地铁/公交 · 防坐过站地理围栏闹钟").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusMsg).font(.system(size: 12, weight: .bold)).foregroundColor(.white)
                TextField("下车站点名称", text: $stationName).textFieldStyle(RoundedBorderTextFieldStyle())
                HStack(spacing: 8) {
                    TextField("纬度", text: $targetLat).textFieldStyle(RoundedBorderTextFieldStyle())
                    TextField("经度", text: $targetLon).textFieldStyle(RoundedBorderTextFieldStyle())
                }
                HStack(spacing: 6) {
                    ForEach([300, 500, 1000, 1500], id: \.self) { r in
                        Button("\(r)m") { radiusMeters = r }
                            .font(.system(size: 12, weight: .bold))
                            .foregroundColor(radiusMeters == r ? .black : .white)
                            .frame(maxWidth: .infinity).padding(.vertical, 8)
                            .background(radiusMeters == r ? httGold : Color.purple.opacity(0.5)).cornerRadius(10)
                    }
                }
                HStack(spacing: 8) {
                    Button(napActive ? "⏹ 关闭小睡模式" : "😴 开启小睡模式") { napActive.toggle() }
                        .font(.system(size: 14, weight: .heavy))
                        .foregroundColor(napActive ? .white : .black)
                        .frame(maxWidth: .infinity).frame(height: 46)
                        .background(napActive ? Color.red : httGold).cornerRadius(12)
                    Button("🔔 试响") {
                        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
                        KOnCreativeSpeechHelper.shared.speak("醒醒啦！马上就到 \(stationName) 了，请准备下车！")
                    }
                    .padding(.horizontal, 14).frame(height: 46).background(Color.purple).foregroundColor(.white).cornerRadius(12).font(.system(size: 13, weight: .bold))
                }
            }
            .padding(14)
        }
        .onAppear {
            if targetLat.isEmpty {
                targetLat = String(format: "%.5f", manager.userCoordinate.latitude)
                targetLon = String(format: "%.5f", manager.userCoordinate.longitude)
            }
        }
        .onReceive(timer) { _ in
            guard napActive, let lat = Double(targetLat), let lon = Double(targetLon) else { return }
            let d = konHaversineMeters(manager.userCoordinate.latitude, manager.userCoordinate.longitude, lat, lon)
            statusMsg = "😴 小睡护航中 · 距离「\(stationName)」还有 \(Int(d)) 米"
            if d <= Double(radiusMeters) {
                napActive = false
                statusMsg = "🚨 已进入 \(radiusMeters)m 围栏！马上到达「\(stationName)」，快醒醒下车！"
                AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
                KOnCreativeSpeechHelper.shared.speak("醒醒啦！马上就到 \(stationName) 站了，距离不到 \(radiusMeters) 米，请准备下车！")
            }
        }
    }
}

// --- #11 出发前角色天气换装与穿衣提醒 ---
private struct KOnWeatherOutfitSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var outfitEmoji: String = "🎀"
    @State private var outfitTitle: String = "正在读取实时天气..."
    @State private var outfitTip: String = "根据气温与降雨自动切换雨具/冬装/夏装造型"

    private func fetchWeather() {
        let lat = manager.userCoordinate.latitude
        let lon = manager.userCoordinate.longitude
        guard let url = URL(string: "https://api.open-meteo.com/v1/forecast?latitude=\(lat)&longitude=\(lon)&current_weather=true") else { return }
        URLSession.shared.dataTask(with: url) { data, _, _ in
            guard let d = data,
                  let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let cw = o["current_weather"] as? [String: Any],
                  let t = cw["temperature"] as? Double,
                  let code = cw["weathercode"] as? Int else {
                DispatchQueue.main.async {
                    outfitTitle = "经典校服（离线模式）"
                    outfitTip = "暂时无法获取在线天气，出行请注意气温变化～"
                }
                return
            }
            DispatchQueue.main.async {
                if code >= 51 {
                    outfitEmoji = "☔🌧️"
                    outfitTitle = "雨具换装 · 小唯透明雨伞造型（\(t)°C）"
                    outfitTip = "外面有雨哦！记得带伞，开车注意路面湿滑慢行～"
                } else if t <= 14.0 {
                    outfitEmoji = "🧣❄️"
                    outfitTitle = "冬装换装 · 樱丘围巾大衣造型（\(t)°C）"
                    outfitTip = "气温偏低，记得多穿一件外套，别着凉啦！"
                } else if t >= 27.0 {
                    outfitEmoji = "👒☀️"
                    outfitTitle = "夏装换装 · 清爽短袖水手服（\(t)°C）"
                    outfitTip = "天气比较热，注意防晒补水，车内提前开空调哦！"
                } else {
                    outfitEmoji = "🎀🌤️"
                    outfitTitle = "经典校服 · 舒适出行好天气（\(t)°C）"
                    outfitTip = "温度刚刚好，最适合和轻音部一起兜风啦！"
                }
            }
        }.resume()
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                VStack(spacing: 8) {
                    Text(outfitEmoji).font(.system(size: 56))
                    Text(outfitTitle).font(.system(size: 15, weight: .heavy)).foregroundColor(httGold).multilineTextAlignment(.center)
                    Text(outfitTip).font(.system(size: 13)).foregroundColor(.white).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity).padding(20)
                .background(Color(red: 0.16, green: 0.09, blue: 0.26)).cornerRadius(18)
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(httGold, lineWidth: 1.5))

                HStack(spacing: 10) {
                    Button("🔄 刷新天气") { fetchWeather() }
                        .frame(maxWidth: .infinity).padding(.vertical, 12).background(Color.purple).foregroundColor(.white).cornerRadius(12).font(.system(size: 13, weight: .bold))
                    Button("🔊 语音提醒") { KOnCreativeSpeechHelper.shared.speak("\(outfitTitle)。\(outfitTip)") }
                        .frame(maxWidth: .infinity).padding(.vertical, 12).background(httGold).foregroundColor(.black).cornerRadius(12).font(.system(size: 13, weight: .heavy))
                }
            }
            .padding(14)
        }
        .onAppear { fetchWeather() }
    }
}

// --- #12 今天吃什么附近探店盲盒导航 ---
private struct KOnFoodPlace {
    let name: String
    let cuisine: String
    let lat: Double
    let lon: Double
    let distMeters: Int
}

private struct KOnFoodBlindBoxSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    let onDismiss: () -> Void
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var selectedCuisine: String = "全部"
    @State private var isSearching: Bool = false
    @State private var drawn: KOnFoodPlace? = nil
    @State private var statusText: String = "点击抽取附近美食盲盒，抽中即可一键发起导航"

    private func drawFood() {
        isSearching = true
        statusText = "正在搜索附近 2km 内的美食店铺..."
        let lat = manager.userCoordinate.latitude
        let lon = manager.userCoordinate.longitude
        let kw = selectedCuisine == "全部" ? "restaurant" : selectedCuisine
        let enc = kw.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "restaurant"
        let d = 0.02
        let urlStr = "https://nominatim.openstreetmap.org/search?q=\(enc)&format=json&limit=12&accept-language=zh-CN&viewbox=\(lon - d),\(lat + d),\(lon + d),\(lat - d)&bounded=1"
        guard let url = URL(string: urlStr) else { isSearching = false; return }
        var req = URLRequest(url: url, timeoutInterval: 6.0)
        req.setValue("HTT-NaviCompanion/2.8", forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: req) { data, _, _ in
            var found: [KOnFoodPlace] = []
            if let data = data, let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
                for o in arr {
                    if let laStr = o["lat"] as? String, let loStr = o["lon"] as? String,
                       let la = Double(laStr), let lo = Double(loStr) {
                        let name = (o["name"] as? String)?.isEmpty == false ? (o["name"] as! String) : ((o["display_name"] as? String)?.components(separatedBy: ",").first ?? "")
                        if !name.isEmpty {
                            found.append(KOnFoodPlace(name: name, cuisine: selectedCuisine, lat: la, lon: lo, distMeters: Int(konHaversineMeters(lat, lon, la, lo))))
                        }
                    }
                }
            }
            if found.isEmpty {
                let fallbacks = ["放课后茶点屋 · 草莓蛋糕", "樱丘拉面馆", "元气咖喱猪排饭", "炭火烤肉专门店", "港式茶餐厅"]
                for (i, n) in fallbacks.enumerated() {
                    found.append(KOnFoodPlace(name: n, cuisine: selectedCuisine, lat: lat + Double(i + 1) * 0.0012, lon: lon + Double(i + 1) * 0.001, distMeters: 220 + i * 140))
                }
            }
            let picked = found.randomElement()
            DispatchQueue.main.async {
                drawn = picked
                isSearching = false
                if let p = picked {
                    statusText = "🎉 盲盒抽中：「\(p.name)」（约 \(p.distMeters)m）"
                    KOnCreativeSpeechHelper.shared.speak("今天吃什么盲盒抽中啦！推荐去 \(p.name)，距离大约 \(p.distMeters) 米！")
                }
            }
        }.resume()
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("🍜 今天吃什么 · 附近探店盲盒导航").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusText).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(["全部", "火锅", "拉面", "奶茶", "咖啡", "烧烤", "甜品"], id: \.self) { c in
                            Button(c) { selectedCuisine = c }
                                .font(.system(size: 12, weight: .bold))
                                .foregroundColor(selectedCuisine == c ? .black : .white)
                                .padding(.horizontal, 12).padding(.vertical, 6)
                                .background(selectedCuisine == c ? httGold : Color.white.opacity(0.1)).cornerRadius(14)
                        }
                    }
                }
                Button(action: drawFood) {
                    Text(isSearching ? "🎰 正在搜寻附近好店..." : "🎲 抽取今天吃什么盲盒")
                        .font(.system(size: 14, weight: .heavy)).foregroundColor(.black)
                        .frame(maxWidth: .infinity).frame(height: 46).background(httGold).cornerRadius(12)
                }
                .disabled(isSearching)

                if let p = drawn {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("🍽️ \(p.name)").font(.system(size: 16, weight: .heavy)).foregroundColor(httGold)
                        Text("距离约 \(p.distMeters) 米 · 分类：\(p.cuisine)").font(.system(size: 12)).foregroundColor(.white.opacity(0.8))
                        Button("🧭 立即一键导航前往") {
                            manager.calculateAndStartRoute(to: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lon), title: p.name)
                            onDismiss()
                        }
                        .frame(maxWidth: .infinity).padding(.vertical, 10)
                        .background(Color.green.opacity(0.8)).foregroundColor(.white).cornerRadius(10).font(.system(size: 13, weight: .bold))
                    }
                    .padding(14).background(Color(red: 0.16, green: 0.09, blue: 0.26)).cornerRadius(14)
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(httGold, lineWidth: 1.5))
                }
            }
            .padding(14)
        }
    }
}

// --- #13 时段限定摸头杀与喂食彩蛋 ---
private struct KOnPetPatFeedSubView: View {
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var affection: Int = UserDefaults.standard.integer(forKey: "htt_pet_affection_v1")
    @State private var reactionLine: String = "轻点摸头或投喂草莓蛋糕/红茶，触发当前时段限定彩蛋台词！"

    private var hour: Int { Calendar.current.component(.hour, from: Date()) }
    private var periodLabel: String {
        switch hour {
        case 0...5: return "🌙 凌晨深夜"
        case 6...10: return "🌅 早安元气"
        case 11...14: return "☀️ 午休时光"
        case 15...18: return "🌇 放学后茶会"
        default: return "🌃 夜晚放松"
        }
    }

    private func interact(_ action: String) {
        let line: String
        if action == "pat" {
            switch hour {
            case 0...5: line = "阿梓：都凌晨了还不睡呀…好吧只准摸一下头，快去休息！"
            case 6...10: line = "平泽唯：早安！被摸头感觉今天充满了干劲呢～"
            case 11...14: line = "秋山澪：午休时间突然摸头好害羞啦…不过谢谢你。"
            case 15...18: line = "田井中律：哈哈哈，放学后茶会时间到！再摸发型要乱啦！"
            default: line = "琴吹紬：辛苦一整天了，摸摸头放松一下吧～"
            }
        } else if action == "cake" {
            line = "平泽唯：哇！是草莓蛋糕！！最喜欢你了，好感度 +5！"
        } else {
            line = "琴吹紬：刚泡好的温热红茶，香气扑鼻，大家一起干杯吧～ 好感度 +3！"
        }
        affection += (action == "cake" ? 5 : 3)
        UserDefaults.standard.set(affection, forKey: "htt_pet_affection_v1")
        reactionLine = line
        KOnCreativeSpeechHelper.shared.speak(line)
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                VStack(spacing: 8) {
                    Text("\(periodLabel) · 💖 好感度 Lv.\(affection / 20 + 1) (\(affection))")
                        .font(.system(size: 13, weight: .heavy)).foregroundColor(httGold)
                    Text("🐱🎸").font(.system(size: 56)).onTapGesture { interact("pat") }
                    Text(reactionLine).font(.system(size: 13)).foregroundColor(.white).multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity).padding(18)
                .background(Color(red: 0.16, green: 0.09, blue: 0.26)).cornerRadius(18)
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(httGold, lineWidth: 1.5))

                HStack(spacing: 8) {
                    Button("🖐️ 摸摸头") { interact("pat") }
                        .frame(maxWidth: .infinity).padding(.vertical, 12).background(Color.purple).foregroundColor(.white).cornerRadius(10).font(.system(size: 12, weight: .bold))
                    Button("🍰 喂蛋糕") { interact("cake") }
                        .frame(maxWidth: .infinity).padding(.vertical, 12).background(Color.pink).foregroundColor(.white).cornerRadius(10).font(.system(size: 12, weight: .bold))
                    Button("🫖 倒红茶") { interact("tea") }
                        .frame(maxWidth: .infinity).padding(.vertical, 12).background(httGold).foregroundColor(.black).cornerRadius(10).font(.system(size: 12, weight: .heavy))
                }
            }
            .padding(14)
        }
    }
}

// --- #15 CosyVoice2 方言/风格化整活播报包 ---
private struct KOnDialectStylePackSubView: View {
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    private let styles: [(String, String, String)] = [
        ("标准普通话", "", "自然流畅的轻音日常播报"),
        ("粤语腔阿梓", "请用自然亲切的粤语口吻播报<|endofprompt|>", "港风粤语整活导航，广府/香港群友最爱"),
        ("川普腔阿律", "请用幽默热情的四川话川普口吻播报<|endofprompt|>", "巴适得板！搞笑聚会必备风格"),
        ("元气高速播报", "请用非常活泼开心、语速偏快的元气少女语气播报<|endofprompt|>", "提神醒脑，适合跑高速防犯困"),
        ("温柔哄睡模式", "请用轻柔缓慢、温暖治愈的耳语语气播报<|endofprompt|>", "深夜归家或休息时轻声陪伴")
    ]
    @State private var selectedName: String = UserDefaults.standard.string(forKey: "htt_tts_style_name") ?? "标准普通话"
    @State private var statusText: String = "选择后下次云端 CosyVoice2 播报将自动注入风格指令"

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("🗣️ CosyVoice2 方言 / 风格化整活播报包").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusText).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                ForEach(styles, id: \.0) { item in
                    let active = selectedName == item.0
                    Button(action: {
                        selectedName = item.0
                        UserDefaults.standard.set(item.0, forKey: "htt_tts_style_name")
                        UserDefaults.standard.set(item.1, forKey: "htt_tts_style_prompt")
                        statusText = "✅ 已切换为「\(item.0)」，下次云端语音播报立即生效！"
                        KOnCreativeSpeechHelper.shared.speak("已切换为 \(item.0) 语音播报风格")
                    }) {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(item.0).font(.system(size: 13, weight: .bold)).foregroundColor(active ? httGold : .white)
                                Text(item.2).font(.system(size: 11)).foregroundColor(.white.opacity(0.7))
                            }
                            Spacer()
                            Text(active ? "✅ 使用中" : "切换").font(.system(size: 12, weight: .bold)).foregroundColor(active ? .green : .gray)
                        }
                        .padding(12)
                        .background(active ? Color.purple.opacity(0.55) : Color.white.opacity(0.08))
                        .cornerRadius(12)
                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(active ? httGold : Color.clear, lineWidth: 1.5))
                    }
                }
            }
            .padding(14)
        }
    }
}
