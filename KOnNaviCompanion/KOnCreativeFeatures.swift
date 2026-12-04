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
final class KOnCreativeSpeechHelper {
    static let shared = KOnCreativeSpeechHelper()
    private let synth = AVSpeechSynthesizer()

    func speak(_ text: String) {
        stop()
        let hasCloudOrPack = !KOnLocalLLMManager.shared.effectiveCloudTtsEndpoint().isEmpty ||
                             !KOnLocalLLMManager.shared.activeVoicePackName.isEmpty
        if hasCloudOrPack {
            KOnLocalLLMManager.shared.speakPartyLine(text)
            return
        }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [.duckOthers])
            try session.overrideOutputAudioPort(.speaker)
            try session.setActive(true)
        } catch {}
        let u = AVSpeechUtterance(string: text)
        u.voice = AVSpeechSynthesisVoice(language: "zh-CN")
        u.rate = 0.50
        synth.speak(u)
    }

    func stop() {
        KOnLocalLLMManager.shared.stopPartyVoice()
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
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
            l.newConnectionHandler = { [weak self] conn in self?.handle(conn) }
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
            conn.send(content: resp, completion: .contentProcessed { _ in conn.cancel() })
        }
    }

    private func esc(_ s: String) -> String {
        s.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
    }

    private func buildHtml() -> String {
        let aliveHtml = alivePlayers.isEmpty ? "<span class='tag'>暂无玩家</span>" : alivePlayers.map { "<span class='tag alive'>\(esc($0))</span>" }.joined()
        let elimHtml = eliminatedLog.isEmpty ? "<li style='opacity:.6'>暂无淘汰记录</li>" : eliminatedLog.map { "<li>\(esc($0))</li>" }.joined()
        return """
        <!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="2"><title>放课后派对 · 客厅大屏计分板</title><style>body{margin:0;background:#140b24;color:#fff;font-family:-apple-system,sans-serif;padding:24px}.card{background:#23133d;border:2px solid #fad048;border-radius:18px;padding:20px;margin-bottom:18px}h1{color:#fad048;margin:0 0 8px;font-size:28px}.sub{font-size:18px;opacity:.9}.tag{display:inline-block;padding:8px 16px;margin:6px;border-radius:20px;background:#3e2469;font-weight:bold;font-size:18px}.alive{border:1px solid #81c784;color:#c8e6c9}ul{padding-left:20px;font-size:18px;line-height:1.7}.punish{color:#ff8a80;font-size:20px;font-weight:bold}</style></head><body><div class="card"><h1>🎉 \(esc(currentGameTitle))</h1><div class="sub">\(esc(currentRoundInfo)) · \(esc(currentBanner))</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">👥 当前存活玩家</h2><div>\(aliveHtml)</div></div><div class="card"><h2 style="color:#fad048;margin-top:0">📋 淘汰与战况记录</h2><ul>\(elimHtml)</ul></div><div class="card"><h2 style="color:#fad048;margin-top:0">🎡 最新惩罚转盘</h2><div class="punish">\(esc(lastPunishment))</div></div></body></html>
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
                KOnCreativeSpeechHelper.shared.speak("\(targetPlayer) 抽中惩罚：\(chosen)")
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
                            Text("\(idx + 1). \(item)").font(.system(size: 12)).foregroundColor(.white)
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
                        .padding(.horizontal, 10).padding(.vertical, 8)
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
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(httGold).foregroundColor(.black).cornerRadius(8).font(.system(size: 12, weight: .bold))
                    }
                }
                .padding(12).background(Color.white.opacity(0.08)).cornerRadius(14)
            }
            .padding(14)
        }
        .onAppear { loadItems() }
    }
}

// ============================================================================
// 3. 主页当前定位实时天气管理器 (替代限速播报条)
// ============================================================================
final class KOnHomeWeatherManager: ObservableObject {
    static let shared = KOnHomeWeatherManager()
    @Published var emoji: String = "🌤️"
    @Published var tempText: String = "--°C"
    @Published var summaryText: String = "点击获取定位天气"
    @Published var tipText: String = "出发前看看天气吧～"
    @Published var isRefreshing: Bool = false

    private var lastFetchTime: Date = .distantPast
    private var tipCycleIndex: Int = 0

    func refreshIfNeeded(coord: CLLocationCoordinate2D, force: Bool = false) {
        if !force && Date().timeIntervalSince(lastFetchTime) < 600 { return }
        lastFetchTime = Date()
        if force {
            DispatchQueue.main.async {
                self.isRefreshing = true
                self.summaryText = "刷新天气中..."
            }
        }
        guard let url = URL(string: "https://api.open-meteo.com/v1/forecast?latitude=\(coord.latitude)&longitude=\(coord.longitude)&current_weather=true") else {
            DispatchQueue.main.async { self.isRefreshing = false }
            return
        }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, err in
            guard let self = self else { return }
            DispatchQueue.main.async {
                self.isRefreshing = false
                guard let d = data,
                      let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                      let cw = o["current_weather"] as? [String: Any],
                      let t = cw["temperature"] as? Double,
                      let code = cw["weathercode"] as? Int else {
                    if force {
                        self.summaryText = "天气刷新失败"
                        self.tipText = err?.localizedDescription ?? "请检查网络后重试"
                    }
                    return
                }
                self.tipCycleIndex += 1
                let wind = cw["windspeed"] as? Double ?? 0
                let windStr = wind > 0 ? " · 风速\(Int(round(wind)))km/h" : ""
                self.tempText = "\(Int(round(t)))°C"
                if code >= 51 {
                    self.emoji = "🌧️"
                    self.summaryText = "有雨 \(self.tempText)"
                    let tips = [
                        "唯：下雨天记得带伞、减速慢行哦！\(windStr)",
                        "澪：路面有点湿滑，注意安全距离呀。\(windStr)",
                        "梓：雨天听点轻音慢慢开吧！\(windStr)"
                    ]
                    self.tipText = tips[self.tipCycleIndex % tips.count]
                } else if t <= 14 {
                    self.emoji = "🧣"
                    self.summaryText = "微凉 \(self.tempText)"
                    let tips = [
                        "澪：气温偏低，记得多穿件外套呀。\(windStr)",
                        "紬：我带了热红茶，出门暖暖身子吧！\(windStr)",
                        "唯：好冷呀～记得戴好围巾再出发！\(windStr)"
                    ]
                    self.tipText = tips[self.tipCycleIndex % tips.count]
                } else if t >= 28 {
                    self.emoji = "☀️"
                    self.summaryText = "晴热 \(self.tempText)"
                    let tips = [
                        "律：热起来了！提前开空调补水哦～\(windStr)",
                        "唯：想吃冰淇淋了！记得防晒呀～\(windStr)",
                        "梓：太阳好大，开车注意防晒补水！\(windStr)"
                    ]
                    self.tipText = tips[self.tipCycleIndex % tips.count]
                } else {
                    self.emoji = "🌤️"
                    self.summaryText = "舒适 \(self.tempText)"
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
// 5. 放课后车队 1-99999 共享管理器（直接渲染到导航地图 + 对讲机）
// ============================================================================
struct KOnConvoyMember: Identifiable, Equatable {
    let id: String
    let name: String
    let character: String
    let lat: Double
    let lon: Double
    let speed: Int
    let msg: String
}

final class KOnConvoyManager: ObservableObject {
    static let shared = KOnConvoyManager()
    @Published var roomCode: String = "1015"
    @Published var myNick: String = "轻音车主"
    @Published var isConnected: Bool = false
    @Published var statusText: String = "输入 1-99999 房号加入车队，地图实时可见队友"
    @Published var members: [String: KOnConvoyMember] = [:]
    @Published var showSetupSheet: Bool = false
    @Published var lastShoutBubble: String = ""

    private var wsTask: URLSessionWebSocketTask? = nil
    private var heartbeatTimer: Timer? = nil
    private var pingTimer: Timer? = nil
    private let myId = "convoy_" + UUID().uuidString.prefix(8).description

    var isValidRoomCode: Bool {
        if let n = Int(roomCode.trimmingCharacters(in: .whitespaces)), (1...99999).contains(n) {
            return true
        }
        return false
    }

    func joinRoom() {
        let digits = roomCode.filter { $0.isNumber }
        guard let num = Int(digits), (1...99999).contains(num) else {
            statusText = "⚠️ 房号必须是 1～99999 之间的纯数字"
            return
        }
        roomCode = "\(num)"
        leaveRoom()
        guard let url = URL(string: "wss://azusa.online/ddz") else { return }
        let ws = URLSession.shared.webSocketTask(with: url)
        wsTask = ws
        ws.resume()
        isConnected = true
        statusText = "🌐 正在连接车队 #\(num)..."
        receiveLoop(ws)

        // 按 azusa.online/ddz 协议：先发 kind=joinRequest 注册房间，再发坐标包
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in
            guard let self = self, self.isConnected else { return }
            self.sendPayload("joinRequest")
            self.sendPayload("convoy_pos")
            self.statusText = "✅ 已加入车队 #\(num) · 地图同步中"
        }

        let hb = Timer(timeInterval: 3.5, repeats: true) { [weak self] _ in
            self?.sendPayload("convoy_pos")
        }
        RunLoop.main.add(hb, forMode: .common)
        heartbeatTimer = hb

        let pt = Timer(timeInterval: 15.0, repeats: true) { [weak self] _ in
            self?.wsTask?.sendPing { _ in }
        }
        RunLoop.main.add(pt, forMode: .common)
        pingTimer = pt
    }

    func leaveRoom() {
        heartbeatTimer?.invalidate()
        heartbeatTimer = nil
        pingTimer?.invalidate()
        pingTimer = nil
        wsTask?.cancel(with: .goingAway, reason: nil)
        wsTask = nil
        isConnected = false
        members.removeAll()
        statusText = "已退出车队频道"
    }

    func sendShout(_ text: String) {
        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty, isConnected else { return }
        sendPayload("convoy_shout", msg: clean)
        lastShoutBubble = "📣 我：\(clean)"
        statusText = lastShoutBubble
    }

    private func sendPayload(_ kindName: String, msg: String = "") {
        guard let ws = wsTask else { return }
        let mgr = AudioPlayerManager.shared
        let dict: [String: Any] = [
            "kind": kindName,
            "type": kindName,
            "room": "convoy_\(roomCode)",
            "roomCode": "convoy_\(roomCode)",
            "senderPeerName": myId,
            "senderCharId": mgr.selectedCharacter.charId,
            "sender": myId,
            "name": myNick,
            "char": mgr.selectedCharacter.rawValue,
            "lat": mgr.userCoordinate.latitude,
            "lon": mgr.userCoordinate.longitude,
            "speed": Int(mgr.currentSpeedKmh),
            "msg": msg
        ]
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
                    let t = (o["type"] as? String) ?? (o["kind"] as? String) ?? ""
                    let sid = (o["sender"] as? String) ?? (o["senderPeerName"] as? String) ?? ""
                    if (t == "convoy_pos" || t == "convoy_shout" || t == "joinRequest"), !sid.isEmpty, sid != self.myId {
                        let m = KOnConvoyMember(
                            id: sid,
                            name: o["name"] as? String ?? "队友",
                            character: o["char"] as? String ?? "YUI",
                            lat: o["lat"] as? Double ?? AudioPlayerManager.shared.userCoordinate.latitude,
                            lon: o["lon"] as? Double ?? AudioPlayerManager.shared.userCoordinate.longitude,
                            speed: o["speed"] as? Int ?? 0,
                            msg: o["msg"] as? String ?? ""
                        )
                        DispatchQueue.main.async {
                            self.members[sid] = m
                            if t == "joinRequest" {
                                self.sendPayload("convoy_pos")
                            }
                            if t == "convoy_shout", !m.msg.isEmpty {
                                self.lastShoutBubble = "📣 \(m.name)：\(m.msg)"
                                self.statusText = self.lastShoutBubble
                                KOnCreativeSpeechHelper.shared.speak("车队队友 \(m.name) 说：\(m.msg)")
                            }
                        }
                    }
                }
                if self.isConnected { self.receiveLoop(ws) }
            case .failure:
                DispatchQueue.main.async {
                    if self.isConnected {
                        self.isConnected = false
                        self.statusText = "⚠️ 车队连接已断开，请重试"
                    }
                }
            }
        }
    }
}

struct KOnConvoySetupSheetView: View {
    @ObservedObject var convoy = KOnConvoyManager.shared
    @Environment(\.dismiss) var dismiss
    @State private var shoutInput: String = ""
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)

    var body: some View {
        NavigationView {
            ZStack {
                Color(red: 0.10, green: 0.06, blue: 0.18).ignoresSafeArea()
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("🚗 放课后车队（房号 1～99999）").font(.system(size: 15, weight: .heavy)).foregroundColor(httGold)
                        Text(convoy.statusText).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                        HStack(spacing: 8) {
                            TextField("房号 1-99999", text: $convoy.roomCode)
                                .keyboardType(.numberPad)
                                .textFieldStyle(RoundedBorderTextFieldStyle())
                                .onChange(of: convoy.roomCode) { v in
                                    let d = String(v.filter { $0.isNumber }.prefix(5))
                                    if d != v { convoy.roomCode = d }
                                }
                            Button("随机") { convoy.roomCode = "\(Int.random(in: 1000...99999))" }
                                .padding(.horizontal, 10).padding(.vertical, 8).background(Color.purple).foregroundColor(.white).cornerRadius(8).font(.system(size: 12, weight: .bold))
                        }
                        TextField("我的车队昵称", text: $convoy.myNick).textFieldStyle(RoundedBorderTextFieldStyle())

                        Button(action: {
                            if convoy.isConnected { convoy.leaveRoom() } else { convoy.joinRoom() }
                        }) {
                            Text(convoy.isConnected ? "🚪 退出车队" : "📡 加入车队并在地图显示队友")
                                .font(.system(size: 14, weight: .heavy))
                                .foregroundColor(convoy.isConnected ? .white : .black)
                                .frame(maxWidth: .infinity).frame(height: 46)
                                .background(convoy.isConnected ? Color.red : httGold).cornerRadius(12)
                        }

                        if convoy.isConnected {
                            Button(action: {
                                AudioPlayerManager.shared.isMapEnlarged = true
                                dismiss()
                            }) {
                                Text("🗺️ 查看同行地图（实时定位队友）")
                                    .font(.system(size: 14, weight: .heavy))
                                    .foregroundColor(.white)
                                    .frame(maxWidth: .infinity).frame(height: 44)
                                    .background(Color.green.opacity(0.88)).cornerRadius(12)
                            }
                            HStack(spacing: 8) {
                                TextField("对讲机喊话（例：前方服务区集合）", text: $shoutInput).textFieldStyle(RoundedBorderTextFieldStyle())
                                Button("🎙️ 发送") {
                                    convoy.sendShout(shoutInput)
                                    shoutInput = ""
                                }
                                .padding(.horizontal, 12).padding(.vertical, 8).background(Color.green).foregroundColor(.white).cornerRadius(8).font(.system(size: 12, weight: .bold))
                            }
                            Text("👥 在线队友（\(convoy.members.count) 人）").font(.system(size: 13, weight: .bold)).foregroundColor(httGold)
                            ForEach(Array(convoy.members.values)) { m in
                                let d = konHaversineMeters(AudioPlayerManager.shared.userCoordinate.latitude, AudioPlayerManager.shared.userCoordinate.longitude, m.lat, m.lon)
                                let dStr = d < 1000 ? "\(Int(d))m" : String(format: "%.1fkm", d / 1000.0)
                                HStack {
                                    Text("🚗 \(m.name) (\(m.character))").foregroundColor(.white).font(.system(size: 12, weight: .bold))
                                    Spacer()
                                    Text("距你 \(dStr) · \(m.speed) km/h").foregroundColor(httGold).font(.system(size: 12))
                                }
                                .padding(10).background(Color.white.opacity(0.08)).cornerRadius(10)
                            }
                        }
                    }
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

                    Group {
                        switch selectedTab {
                        case 0: KOnPilgrimageRadarSubView(manager: manager, onDismiss: { dismiss() })
                        case 1: KOnConvoyHubSubView(manager: manager, onDismiss: { dismiss() })
                        case 2: KOnRehearsalStudioSubView()
                        case 3: KOnTravelJournalSubView(manager: manager)
                        default: KOnFoodBlindBoxSubView(manager: manager, onDismiss: { dismiss() })
                        }
                    }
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

// --- 巡礼雷达 ---
private struct KOnPilgrimageSpot: Identifiable, Codable {
    let id: String; let name: String; let lat: Double; let lon: Double; let character: String; let voiceLine: String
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
                Text("⛩️ 轻音圣地巡礼雷达 · 已点亮 \(stampedIds.count)/\(allSpots.count) 枚电子印章").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusBanner).font(.system(size: 12)).foregroundColor(.white.opacity(0.8))

                HStack(spacing: 8) {
                    TextField("将当前位置存为二次元地标", text: $newSpotName).textFieldStyle(RoundedBorderTextFieldStyle())
                    Button("添加") {
                        let n = newSpotName.trimmingCharacters(in: .whitespacesAndNewlines)
                        guard !n.isEmpty else { return }
                        let sp = KOnPilgrimageSpot(id: UUID().uuidString, name: n, lat: manager.userCoordinate.latitude, lon: manager.userCoordinate.longitude, character: "平泽唯", voiceLine: "已抵达你的专属地标「\(n)」，巡礼打卡成功！")
                        customSpots.append(sp)
                        if let d = try? JSONEncoder().encode(customSpots) { UserDefaults.standard.set(d, forKey: "htt_custom_pilgrimage_v1") }
                        newSpotName = ""
                        statusBanner = "✅ 已收录当前位置为新巡礼地标：\(n)"
                    }
                    .padding(.horizontal, 12).padding(.vertical, 8).background(httGold).foregroundColor(.black).cornerRadius(8).font(.system(size: 12, weight: .bold))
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
                        Text("限定剧情语音（\(spot.character)）：\(spot.voiceLine)").font(.system(size: 11)).foregroundColor(.white.opacity(0.72))
                        HStack(spacing: 8) {
                            Button(stamped ? "💮 重温打卡语音" : "📸 打卡领印章") {
                                stampedIds.insert(spot.id)
                                UserDefaults.standard.set(Array(stampedIds), forKey: "htt_stamped_pilgrimage_v1")
                                statusBanner = "💮 已盖章点亮「\(spot.name)」电子印章！"
                                KOnCreativeSpeechHelper.shared.speak(spot.voiceLine)
                            }
                            .padding(.horizontal, 10).padding(.vertical, 6).background(stamped ? Color.green.opacity(0.75) : Color.purple.opacity(0.8)).foregroundColor(.white).cornerRadius(8).font(.system(size: 11, weight: .bold))

                            Button("🧭 一键导航") {
                                manager.calculateAndStartRoute(to: CLLocationCoordinate2D(latitude: spot.lat, longitude: spot.lon), title: spot.name)
                                onDismiss()
                            }
                            .padding(.horizontal, 10).padding(.vertical, 6).background(httGold).foregroundColor(.black).cornerRadius(8).font(.system(size: 11, weight: .bold))
                        }
                    }
                    .padding(12).background(Color.white.opacity(0.08)).cornerRadius(12)
                }
            }
            .padding(14)
        }
        .onAppear {
            if let d = UserDefaults.standard.data(forKey: "htt_custom_pilgrimage_v1"),
               let arr = try? JSONDecoder().decode([KOnPilgrimageSpot].self, from: d) { customSpots = arr }
            stampedIds = Set(UserDefaults.standard.stringArray(forKey: "htt_stamped_pilgrimage_v1") ?? [])
        }
    }
}

private struct KOnConvoyHubSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    let onDismiss: () -> Void
    @ObservedObject var convoy = KOnConvoyManager.shared
    @State private var shoutInput: String = ""
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("🚗 放课后车队 · 地图实时可见 + 对讲机（房号 1～99999）").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(convoy.statusText).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                HStack(spacing: 8) {
                    TextField("房号 1-99999", text: $convoy.roomCode).keyboardType(.numberPad).textFieldStyle(RoundedBorderTextFieldStyle())
                    Button("随机") { convoy.roomCode = "\(Int.random(in: 1000...99999))" }
                        .padding(.horizontal, 10).padding(.vertical, 8).background(Color.purple).foregroundColor(.white).cornerRadius(8).font(.system(size: 12, weight: .bold))
                }
                TextField("我的昵称", text: $convoy.myNick).textFieldStyle(RoundedBorderTextFieldStyle())
                Button(action: { if convoy.isConnected { convoy.leaveRoom() } else { convoy.joinRoom() } }) {
                    Text(convoy.isConnected ? "🚪 退出车队" : "📡 加入车队（导航地图同步显示）")
                        .font(.system(size: 14, weight: .heavy)).foregroundColor(convoy.isConnected ? .white : .black)
                        .frame(maxWidth: .infinity).frame(height: 44).background(convoy.isConnected ? Color.red : httGold).cornerRadius(12)
                }
                if convoy.isConnected {
                    HStack(spacing: 8) {
                        TextField("输入对讲喊话", text: $shoutInput).textFieldStyle(RoundedBorderTextFieldStyle())
                        Button("🎙️ 喊话") { convoy.sendShout(shoutInput); shoutInput = "" }
                            .padding(.horizontal, 12).padding(.vertical, 8).background(Color.green).foregroundColor(.white).cornerRadius(8).font(.system(size: 12, weight: .bold))
                    }
                    ForEach(Array(convoy.members.values)) { m in
                        let d = konHaversineMeters(manager.userCoordinate.latitude, manager.userCoordinate.longitude, m.lat, m.lon)
                        let dStr = d < 1000 ? "\(Int(d))m" : String(format: "%.1fkm", d / 1000.0)
                        HStack {
                            Text("🚗 \(m.name) (\(m.character))").foregroundColor(.white).font(.system(size: 12, weight: .bold))
                            Spacer()
                            Text("距你 \(dStr) · \(m.speed) km/h").foregroundColor(httGold).font(.system(size: 12))
                        }
                        .padding(10).background(Color.white.opacity(0.08)).cornerRadius(10)
                    }
                }
            }.padding(14)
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
            let factor = (beatUnit == 8) ? 0.5 : 1.0
            let interval = (60.0 / Double(max(40, min(220, bpm)))) * factor
            beatTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { _ in
                let cur = beatIdx % beatsPerBar
                let isStrong = (cur == 0)
                let isSubStrong = (beatsPerBar == 4 && cur == 2) || (beatsPerBar == 6 && cur == 3)
                AudioServicesPlaySystemSound(isStrong ? 1104 : (isSubStrong ? 1105 : 1103))
                beatIdx = (beatIdx + 1) % beatsPerBar
            }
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
        .onDisappear { beatTimer?.invalidate(); beatTimer = nil }
    }
}

// --- 轻音少女风格出行手账 ---
private struct KOnTravelJournalSubView: View {
    @ObservedObject var manager: AudioPlayerManager
    private let httGold = Color(red: 0.98, green: 0.80, blue: 0.28)
    @State private var favoriteSong: String = "Don't say \"lazy\""
    @State private var noteText: String = "放学后一起喝红茶、弹吉他，今天也是闪闪发光的一天！"
    @State private var previewImage: UIImage? = nil
    @State private var statusMsg: String = "绘制带樱花五线谱、角色立绘与轻音茶会印章的手账长图"

    private func renderJournal() -> UIImage {
        let size = CGSize(width: 900, height: 1280)
        let renderer = UIGraphicsImageRenderer(size: size)
        return renderer.image { ctx in
            // 1. 樱花奶油手账纸底色
            UIColor(red: 1.0, green: 0.96, blue: 0.93, alpha: 1.0).setFill()
            ctx.fill(CGRect(origin: .zero, size: size))

            // 2. 手账格子纹理 & 五线谱线条
            UIColor(red: 0.95, green: 0.85, blue: 0.88, alpha: 0.7).setStroke()
            let staffPath = UIBezierPath()
            for row in 0..<5 {
                let y = CGFloat(920 + row * 18)
                staffPath.move(to: CGPoint(x: 40, y: y))
                staffPath.addLine(to: CGPoint(x: 860, y: y))
            }
            staffPath.lineWidth = 2.0
            staffPath.stroke()

            // 3. 顶部放课后茶会黑板横幅
            UIColor(red: 0.14, green: 0.28, blue: 0.22, alpha: 1.0).setFill()
            UIBezierPath(roundedRect: CGRect(x: 24, y: 24, width: 852, height: 190), cornerRadius: 24).fill()
            UIColor(red: 0.65, green: 0.44, blue: 0.25, alpha: 1.0).setStroke()
            let boardBorder = UIBezierPath(roundedRect: CGRect(x: 24, y: 24, width: 852, height: 190), cornerRadius: 24)
            boardBorder.lineWidth = 8
            boardBorder.stroke()

            let titleAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 42), .foregroundColor: UIColor(red: 1.0, green: 0.86, blue: 0.40, alpha: 1.0)]
            "🎸 放課後ティータイム · 出行手账 ♪".draw(at: CGPoint(x: 54, y: 58), withAttributes: titleAttr)

            let df = DateFormatter(); df.dateFormat = "yyyy-MM-dd HH:mm"
            let subAttr: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 25), .foregroundColor: UIColor.white]
            "📅 \(df.string(from: Date()))   |   🎀 伴侣：\(manager.selectedCharacter.displayName(.zhHans))".draw(at: CGPoint(x: 56, y: 136), withAttributes: subAttr)

            // 4. 拍立得相框卡片 + 嵌入角色真实立绘
            UIColor.white.setFill()
            UIBezierPath(roundedRect: CGRect(x: 46, y: 245, width: 808, height: 340), cornerRadius: 24).fill()
            UIColor(red: 0.96, green: 0.72, blue: 0.78, alpha: 1.0).setStroke()
            let cardStroke = UIBezierPath(roundedRect: CGRect(x: 46, y: 245, width: 808, height: 340), cornerRadius: 24)
            cardStroke.lineWidth = 4
            cardStroke.stroke()

            if let mascot = manager.currentSpriteFrame {
                mascot.draw(in: CGRect(x: 68, y: 278, width: 220, height: 220))
            }
            let bodyAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 28), .foregroundColor: UIColor(red: 0.28, green: 0.14, blue: 0.30, alpha: 1.0)]
            "🎵 BGM：\(favoriteSong)".draw(at: CGPoint(x: 315, y: 292), withAttributes: bodyAttr)
            "📍 坐标：\(String(format: "%.4f, %.4f", manager.userCoordinate.latitude, manager.userCoordinate.longitude))".draw(at: CGPoint(x: 315, y: 356), withAttributes: bodyAttr)
            "🍰 茶会甜点：草莓蛋糕 & 大吉岭红茶".draw(at: CGPoint(x: 315, y: 420), withAttributes: bodyAttr)
            "🏫 樱丘高中轻音部 · 认证出行".draw(at: CGPoint(x: 315, y: 484), withAttributes: bodyAttr)

            // 5. 手账寄语便签区
            UIColor(red: 1.0, green: 0.99, blue: 0.88, alpha: 1.0).setFill()
            UIBezierPath(roundedRect: CGRect(x: 46, y: 615, width: 808, height: 250), cornerRadius: 20).fill()
            let noteAttr: [NSAttributedString.Key: Any] = [.font: UIFont.systemFont(ofSize: 30), .foregroundColor: UIColor(red: 0.25, green: 0.20, blue: 0.18, alpha: 1.0)]
            "📝 放课后手记：\n\(noteText)".draw(in: CGRect(x: 74, y: 645, width: 750, height: 200), withAttributes: noteAttr)

            // 6. 五线谱上的轻音名言与音符
            let quoteAttr: [NSAttributedString.Key: Any] = [.font: UIFont.italicSystemFont(ofSize: 28), .foregroundColor: UIColor(red: 0.55, green: 0.22, blue: 0.42, alpha: 1.0)]
            "♪ ♫ 「大切なのは、楽しんで演奏すること！」 ♬ ♩".draw(at: CGPoint(x: 70, y: 940), withAttributes: quoteAttr)

            // 7. 红色部室印章
            UIColor.systemRed.setStroke()
            let stampPath = UIBezierPath(ovalIn: CGRect(x: 635, y: 1030, width: 190, height: 190))
            stampPath.lineWidth = 6
            stampPath.stroke()
            let stampAttr: [NSAttributedString.Key: Any] = [.font: UIFont.boldSystemFont(ofSize: 30), .foregroundColor: UIColor.systemRed]
            "HTT\n茶会印".draw(at: CGPoint(x: 682, y: 1086), withAttributes: stampAttr)
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                Text("📒 轻音少女 · 放课后出行手账").font(.system(size: 14, weight: .heavy)).foregroundColor(httGold)
                Text(statusMsg).font(.system(size: 12)).foregroundColor(.white.opacity(0.85))
                TextField("今日主打轻音歌曲", text: $favoriteSong).textFieldStyle(RoundedBorderTextFieldStyle())
                TextField("手账寄语", text: $noteText).textFieldStyle(RoundedBorderTextFieldStyle())
                Button(action: {
                    let img = renderJournal()
                    previewImage = img
                    UIImageWriteToSavedPhotosAlbum(img, nil, nil, nil)
                    statusMsg = "✅ 轻音手账长图已保存到相册，快去 QQ 群晒图吧！"
                    KOnCreativeSpeechHelper.shared.speak("放课后出行手账已经画好并保存到相册啦！")
                }) {
                    Text("🖼️ 生成轻音手账并保存相册")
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
            var found: [KOnFoodPlace] = []
            // 0. Primary: Self-hosted Amap POI Proxy (works reliably in Mainland China & HK)
            let amapKw = cuisine == "全部" ? "餐厅" : cuisine
            if let encKw = amapKw.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
               let amapUrl = URL(string: "https://azusa.online/api/poi/search?keywords=\(encKw)&location=\(lon),\(lat)") {
                var req = URLRequest(url: amapUrl, timeoutInterval: 5.5)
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
                                found.append(KOnFoodPlace(name: name, cuisine: cuisine, lat: la, lon: lo, distMeters: dist))
                            }
                        }
                    }
                    sem.signal()
                }.resume()
                _ = sem.wait(timeout: .now() + 6.0)
            }

            // 0.5 Retry with generic "餐厅" if specific cuisine returned 0 from Amap proxy
            if found.isEmpty && cuisine != "全部" {
                if let encFb = "餐厅".addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
                   let fbUrl = URL(string: "https://azusa.online/api/poi/search?keywords=\(encFb)&location=\(lon),\(lat)") {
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
                                    found.append(KOnFoodPlace(name: name, cuisine: "餐厅推荐", lat: la, lon: lo, distMeters: dist))
                                }
                            }
                        }
                        sem.signal()
                    }.resume()
                    _ = sem.wait(timeout: .now() + 5.5)
                }
            }

            // 0.8 Native Apple MapKit MKLocalSearch (fast & reliable inside Mainland China & HK)
            if found.count < 5 {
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
                                found.append(KOnFoodPlace(name: name, cuisine: cuisine, lat: c.latitude, lon: c.longitude, distMeters: dist))
                            }
                        }
                    }
                    sem.signal()
                }
                _ = sem.wait(timeout: .now() + 4.5)
            }

            // 1. Fallback: Overpass real nearby amenity=restaurant/cafe/fast_food
            if found.count < 3 {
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
                                let dist = Int(konHaversineMeters(lat, lon, la, lo))
                                found.append(KOnFoodPlace(name: name, cuisine: cuisine, lat: la, lon: lo, distMeters: dist))
                            }
                        }
                    }
                    sem.signal()
                }.resume()
                _ = sem.wait(timeout: .now() + 7.0)
            }

            // 2. Fallback / Supplement: Nominatim with expanded keyword
            if found.count < 5 {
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
                                    let name = (o["name"] as? String)?.isEmpty == false ? (o["name"] as! String) : ((o["display_name"] as? String)?.components(separatedBy: ",").first ?? "")
                                    if !name.isEmpty {
                                        found.append(KOnFoodPlace(name: name, cuisine: cuisine, lat: la, lon: lo, distMeters: Int(konHaversineMeters(lat, lon, la, lo))))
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
            var seen = Set<String>()
            let unique = found.filter { seen.insert($0.name).inserted }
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
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(["全部", "火锅", "拉面", "奶茶", "咖啡", "烧烤", "甜品"], id: \.self) { c in
                            Button(action: { selectedCuisine = c; drawFood() }) {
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
                Button(action: drawFood) {
                    Text(isSearching ? "🎰 正在搜寻附近真实好店..." : "🎲 抽取今天吃什么盲盒")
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

                if !candidatesList.isEmpty {
                    Text("📍 附近真店候选（点选可直接切换）").font(.system(size: 12, weight: .bold)).foregroundColor(httGold)
                    ForEach(candidatesList, id: \.name) { item in
                        Button(action: {
                            drawn = item
                            statusText = "✅ 已选定：「\(item.name)」（约 \(item.distMeters)m）"
                        }) {
                            HStack {
                                Text(item.name).font(.system(size: 13, weight: .semibold)).foregroundColor(.white).lineLimit(1)
                                Spacer()
                                Text("\(item.distMeters)m").font(.system(size: 11)).foregroundColor(httGold)
                            }
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .background(drawn?.name == item.name ? httGold.opacity(0.22) : Color.white.opacity(0.08))
                            .cornerRadius(10)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }.padding(14)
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
                        } else {
                            let target = manager.destinationCoord ?? CLLocationCoordinate2D(
                                latitude: manager.userCoordinate.latitude + 0.005,
                                longitude: manager.userCoordinate.longitude + 0.005
                            )
                            nap.arm(name: stationInput, lat: target.latitude, lon: target.longitude, radius: radiusMeters)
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
