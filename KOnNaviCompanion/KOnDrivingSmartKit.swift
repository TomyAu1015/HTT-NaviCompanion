import SwiftUI
import Foundation
import MapKit
import CoreLocation
import Network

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

    private static let queryValueAllowed: CharacterSet = {
        var cs = CharacterSet.urlQueryAllowed
        cs.remove(charactersIn: "&=+#")
        return cs
    }()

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

    /// 当用户填写了自己的高德 Web Key 时，直接请求高德官方 POI 并转换为 MKMapItem（中国大陆 Apple MapKit 使用 GCJ-02，直接保留高德坐标避免 500m 偏移）
    func searchPlaces(query: String, near center: CLLocationCoordinate2D, completion: @escaping ([MKMapItem]) -> Void) {
        let clean = userAmapWebKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !clean.isEmpty,
              let encKey = clean.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed),
              let kw = query.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) else {
            completion([])
            return
        }
        let locBias = CoordinateConverter.isInMainlandChina(center)
            ? "&location=\(String(format: "%.6f,%.6f", center.longitude, center.latitude))"
            : ""
        guard let url = URL(string: "https://restapi.amap.com/v3/place/text?key=\(encKey)&keywords=\(kw)\(locBias)&offset=15&extensions=base") else {
            completion([])
            return
        }
        let req = URLRequest(url: url, timeoutInterval: 6.0)
        URLSession.shared.dataTask(with: req) { data, _, _ in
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
                          let lat = Double(parts[1]),
                          lat > 0.5, lon > 70.0 else { continue }
                    let coord = CLLocationCoordinate2D(latitude: lat, longitude: lon)
                    var addrDict: [String: Any] = [:]
                    if let addr = poi["address"] as? String, !addr.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        addrDict["Street"] = addr.trimmingCharacters(in: .whitespacesAndNewlines)
                    }
                    if let city = poi["cityname"] as? String, !city.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        addrDict["City"] = city.trimmingCharacters(in: .whitespacesAndNewlines)
                    }
                    let pm = MKPlacemark(coordinate: coord, addressDictionary: addrDict.isEmpty ? nil : addrDict)
                    let item = MKMapItem(placemark: pm)
                    item.name = name
                    results.append(item)
                }
            }
            DispatchQueue.main.async { completion(results) }
        }.resume()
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
// 3. iOS 精简设置面板（高德直连 Key + 缓存清理，零后台开销）
// ============================================================================
struct KOnDrivingSmartSheetView: View {
    @ObservedObject var audioManager: AudioPlayerManager
    @ObservedObject var amapClient = KOnAmapDirectClient.shared
    @Environment(\.dismiss) private var dismiss

    @State private var amapKeyDraft: String = KOnAmapDirectClient.shared.userAmapWebKey
    @State private var cacheTip: String = "清理音乐与临时缓存，释放 iPhone 存储空间"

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
import WebKit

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
    private var listener: NWListener?
    private var browser: NWBrowser?
    private var udpAdvTimer: DispatchSourceTimer?
    private var udpSocketFd: Int32 = -1
    private var udpScanFd: Int32 = -1
    private var isScanning: Bool = false
    private var peers: [UUID: PeerConn] = [:]
    private var discovered: [String: DiscoveredLanRoom] = [:]
    private var currentRoomCode: String = "104"
    private var currentHostName: String = "房主"

    var onHostStateChanged: (([String: Any]) -> Void)?
    var onRoomsUpdated: (([[String: Any]]) -> Void)?

    func startHost(roomCode: String, hostName: String) {
        stopHost()
        let cleanRoom = roomCode.trimmingCharacters(in: .whitespacesAndNewlines)
        currentRoomCode = cleanRoom.isEmpty ? "104" : cleanRoom
        let cleanHost = hostName.trimmingCharacters(in: .whitespacesAndNewlines)
        currentHostName = cleanHost.isEmpty ? "轻音房主" : cleanHost

        let wsOpts = NWProtocolWebSocket.Options()
        wsOpts.autoReplyPing = true
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.defaultProtocolStack.applicationProtocols.insert(wsOpts, at: 0)

        guard let port = NWEndpoint.Port(rawValue: Self.wsPort) else { return }
        do {
            let l = try NWListener(using: params, on: port)
            let svcName = "HTT-GD-\(currentRoomCode)-\(String(currentHostName.prefix(8)))"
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
            l.start(queue: queue)
            self.listener = l
        } catch {
            let payload: [String: Any] = ["active": false, "error": "iOS 局域网建房失败: \(error.localizedDescription)"]
            DispatchQueue.main.async { self.onHostStateChanged?(payload) }
        }
    }

    func stopHost() {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.udpAdvTimer?.cancel()
            self.udpAdvTimer = nil
            if self.udpSocketFd >= 0 { close(self.udpSocketFd); self.udpSocketFd = -1 }
            self.listener?.cancel()
            self.listener = nil
            for (_, p) in self.peers { p.conn.cancel() }
            self.peers.removeAll()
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
                addr.sin_addr.s_addr = INADDR_ANY.bigEndian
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
            if self.udpScanFd >= 0 { close(self.udpScanFd); self.udpScanFd = -1 }
        }
    }

    func shutdown() {
        stopHost()
        stopScan()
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
            bcast.sin_addr.s_addr = INADDR_BROADCAST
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
        var buf = [UInt8](repeating: 0, count: 1024)
        while isScanning {
            var srcAddr = sockaddr_in()
            var srcLen = socklen_t(MemoryLayout<sockaddr_in>.size)
            let n = withUnsafeMutablePointer(to: &srcAddr) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    recvfrom(fd, &buf, buf.count, 0, $0, &srcLen)
                }
            }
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

    override func layoutSubviews() {
        super.layoutSubviews()
        notifyResizeIfNeeded()
    }

    func notifyResizeIfNeeded() {
        let sz = bounds.size
        guard sz.width > 10, sz.height > 10 else { return }
        if abs(sz.width - lastReportedSize.width) > 0.5 || abs(sz.height - lastReportedSize.height) > 0.5 {
            lastReportedSize = sz
            let w = Int(round(sz.width))
            let h = Int(round(sz.height))
            let js = "window.__httForceResize && window.__httForceResize(\(w), \(h));"
            evaluateJavaScript(js, completionHandler: nil)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { [weak self] in
                guard let self = self else { return }
                let s2 = self.bounds.size
                let js2 = "window.__httForceResize && window.__httForceResize(\(Int(round(s2.width))), \(Int(round(s2.height))));"
                self.evaluateJavaScript(js2, completionHandler: nil)
            }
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
    @ObservedObject var manager: AudioPlayerManager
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
        cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")
        let wv = HttDeductionWebView(frame: UIScreen.main.bounds, configuration: cfg)
        context.coordinator.webView = wv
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
        let savedWs = (UserDefaults.standard.string(forKey: "kon_ddz_server_url") ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let wsUrl = (savedWs.hasPrefix("ws://") || savedWs.hasPrefix("wss://")) ? savedWs : "wss://azusa.online/ddz"
        let encWs = wsUrl.addingPercentEncoding(withAllowedCharacters: Self.queryValueAllowed) ?? ""

        if let htmlURL = Bundle.main.url(forResource: "sakuragaoka_deduction", withExtension: "html", subdirectory: "deduction") {
            let dirURL = htmlURL.deletingLastPathComponent()
            var comps = URLComponents(url: htmlURL, resolvingAgainstBaseURL: false)
            comps?.percentEncodedQuery = "plat=ios&nick=\(nick)&charKey=\(charRaw)&ws=\(encWs)"
            if let finalURL = comps?.url {
                wv.loadFileURL(finalURL, allowingReadAccessTo: dirURL)
            } else {
                wv.loadFileURL(htmlURL, allowingReadAccessTo: dirURL)
            }
        }
        return wv
    }

    func updateUIView(_ uiView: HttDeductionWebView, context: Context) {
        uiView.notifyResizeIfNeeded()
    }

    static func dismantleUIView(_ uiView: HttDeductionWebView, coordinator: Coordinator) {
        coordinator.shutdownLan()
        uiView.stopLoading()
        uiView.configuration.userContentController.removeScriptMessageHandler(forName: "httDeduction")
        uiView.loadHTMLString("", baseURL: nil)
    }

    final class Coordinator: NSObject, WKScriptMessageHandler {
        let manager: AudioPlayerManager
        let onExit: () -> Void
        weak var webView: HttDeductionWebView?
        private var lanRelay: AnyObject?

        init(manager: AudioPlayerManager, onExit: @escaping () -> Void) {
            self.manager = manager
            self.onExit = onExit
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
            if action == "voice" {
                let ck = (body["charKey"] as? String) ?? "yui"
                let ev = (body["event"] as? String) ?? "start"
                let cf: AudioPlayerManager.CharacterFilter = {
                    switch ck {
                    case "mio": return .mio
                    case "ritsu": return .ritsu
                    case "mugi": return .mugi
                    case "azusa": return .azusa
                    default: return .yui
                    }
                }()
                let voiceKey: String = {
                    switch ev {
                    case "start": return "start_trip"
                    case "task": return "go_straight"
                    case "meeting": return "pedestrian_cross"
                    case "win": return "arrive"
                    default: return "speed_warn"
                    }
                }()
                DispatchQueue.main.async {
                    _ = self.manager.playVoicePackEvent(voiceKey, character: cf, fallbackToMascot: true)
                }
            }
        }
    }
}
