//
//  KOnCoreModules.swift
//  KOnNaviCompanion
//
//  Modular core services: Diagnostics Blackbox, Keychain BYOK Store,
//  100MB LRU Audio Cache, Zero-Server LAN Sync (to Legacy iOS),
//  Typed Music Errors, and 30-Second First-Launch Self-Check Card.
//

import Foundation
import SwiftUI
import Security
import Network
import CoreLocation
import AVFoundation

// MARK: - 0. Centralized Configurable Server Endpoint (Security Sanitized)
enum KOnServerConfig {
    static let placeholderDomain = "<VPS_DOMAIN>"
    private static let domainDefaultsKey = "htt_vps_domain"
    private static let sharedWssKey = "kon_ddz_server_url"

    private static func isValidValue(_ raw: String?) -> String? {
        guard let s = raw?.trimmingCharacters(in: .whitespacesAndNewlines),
              !s.isEmpty, !s.contains("<"), !s.contains("VPS_DOMAIN") else { return nil }
        return s
    }

    static var domain: String {
        if let saved = isValidValue(UserDefaults.standard.string(forKey: domainDefaultsKey)) {
            return saved
        }
        if let kcDomain = isValidValue(KOnKeychainStore.load(key: domainDefaultsKey)) {
            UserDefaults.standard.set(kcDomain, forKey: domainDefaultsKey)
            UserDefaults.standard.synchronize()
            return kcDomain
        }
        if let wss = isValidValue(UserDefaults.standard.string(forKey: sharedWssKey))
            ?? isValidValue(KOnKeychainStore.load(key: sharedWssKey)),
           let host = extractHost(from: wss), !host.isEmpty {
            UserDefaults.standard.set(host, forKey: domainDefaultsKey)
            KOnKeychainStore.save(key: domainDefaultsKey, value: host)
            UserDefaults.standard.synchronize()
            return host
        }
        return placeholderDomain
    }

    static var isConfigured: Bool {
        let d = domain
        return !d.isEmpty && !d.contains("<") && !d.contains("VPS_DOMAIN")
    }

    static var httpsBase: String { "https://\(domain)" }

    static var wssDdzURL: String {
        if let saved = isValidValue(UserDefaults.standard.string(forKey: sharedWssKey)) {
            return normalizeWssURL(saved)
        }
        if let kcWss = isValidValue(KOnKeychainStore.load(key: sharedWssKey)) {
            let norm = normalizeWssURL(kcWss)
            UserDefaults.standard.set(norm, forKey: sharedWssKey)
            UserDefaults.standard.synchronize()
            return norm
        }
        return isConfigured ? "wss://\(domain)/ddz" : "wss://\(placeholderDomain)/ddz"
    }

    static func restorePersistedIfNeeded() {
        let savedWss = isValidValue(UserDefaults.standard.string(forKey: sharedWssKey))
            ?? isValidValue(KOnKeychainStore.load(key: sharedWssKey))
        if let wss = savedWss {
            saveServerURL(wss)
            return
        }
        let savedDomain = isValidValue(UserDefaults.standard.string(forKey: domainDefaultsKey))
            ?? isValidValue(KOnKeychainStore.load(key: domainDefaultsKey))
        if let dom = savedDomain {
            saveServerURL("wss://\(dom)/ddz")
        }
    }

    static func extractHost(from raw: String) -> String? {
        let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty, !s.contains("<"), !s.contains("VPS_DOMAIN") else { return nil }
        let withScheme = (s.contains("://")) ? s : "wss://\(s)"
        if let comps = URLComponents(string: withScheme), let host = comps.host, !host.isEmpty {
            if let port = comps.port { return "\(host):\(port)" }
            return host
        }
        return nil
    }

    static func normalizeWssURL(_ raw: String, defaultPath: String = "/ddz") -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { return "" }
        if s.hasPrefix("https://") { s = "wss://" + s.dropFirst("https://".count) }
        else if s.hasPrefix("http://") { s = "ws://" + s.dropFirst("http://".count) }
        else if !s.hasPrefix("wss://") && !s.hasPrefix("ws://") {
            s = "wss://" + s
        }
        if let comps = URLComponents(string: s), comps.path.isEmpty || comps.path == "/" {
            s = s.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + defaultPath
        }
        return s
    }

    static func saveServerURL(_ raw: String) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !trimmed.contains("<"), !trimmed.contains("VPS_DOMAIN") else { return }
        let normalized = normalizeWssURL(trimmed)
        UserDefaults.standard.set(normalized, forKey: sharedWssKey)
        KOnKeychainStore.save(key: sharedWssKey, value: normalized)
        if let host = extractHost(from: normalized), !host.isEmpty {
            UserDefaults.standard.set(host, forKey: domainDefaultsKey)
            KOnKeychainStore.save(key: domainDefaultsKey, value: host)
        }
        UserDefaults.standard.synchronize()
    }

    static func urlIfConfigured(_ pathAndQuery: String) -> URL? {
        guard isConfigured else { return nil }
        return URL(string: "\(httpsBase)\(pathAndQuery)")
    }

    static func undercoverWordsURLs() -> [String] {
        var list: [String] = []
        if isConfigured {
            list.append("\(httpsBase)/party/undercover_words.json")
        }
        list.append("https://raw.githubusercontent.com/TomyAu1015/HTT-NaviCompanion/main/party_words/undercover_words.json")
        return list
    }
}

// MARK: - 1. Typed Music Result & Explicit Error Mapping (一.3)
enum KOnMusicError: Error {
    case notLoggedIn(String)
    case riskControl(code: Int, platform: String)
    case networkTimeout(String)
    case noFreeSource(String)
    case parseFailed(String)

    var userMessage: String {
        switch self {
        case .notLoggedIn(let p):
            return "未登录\(p)，请先登录后再同步个人歌单"
        case .riskControl(let code, let p):
            return "⚠️ \(p)风控校验 (\(code))，请重新登录/扫码后再试"
        case .networkTimeout(let p):
            return "⏳ \(p)网络请求超时，请检查网络后重试"
        case .noFreeSource(let title):
            return "⚠️ 「\(title)」暂无免费/会员可播音源"
        case .parseFailed(let detail):
            return "⚠️ 数据解析失败：\(detail)"
        }
    }
}

enum KOnMusicResult<T> {
    case success(T)
    case failure(KOnMusicError)
}

// MARK: - 2. On-Device Sanitized Blackbox Diagnostics Logger (五.1)
final class KOnDiagnostics {
    static let shared = KOnDiagnostics()
    private let queue = DispatchQueue(label: "com.htt.diagnostics", qos: .utility)
    private var entries: [String] = []
    private let maxEntries = 100
    private let timeFormatter: DateFormatter = {
        let df = DateFormatter()
        df.dateFormat = "HH:mm:ss"
        return df
    }()

    private init() {}

    func log(_ tag: String, _ message: String) {
        let safeMsg = sanitize(message)
        let now = Date()
        queue.async {
            let line = "[\(self.timeFormatter.string(from: now))] [\(tag)] \(safeMsg)"
            self.entries.append(line)
            if self.entries.count > self.maxEntries {
                self.entries.removeFirst(self.entries.count - self.maxEntries)
            }
        }
    }

    func sanitize(_ text: String) -> String {
        var out = text
        let rules: [(String, String)] = [
            (#"(MUSIC_U|__csrf|SAPISID|__Secure-3PAPISID|token|t|KugooID|dfid|kg_mid)=([^;\s&]+)"#, "$1=***"),
            (#"sk-[A-Za-z0-9_-]{8,}"#, "sk-***"),
            (#"(Bearer\s+)[A-Za-z0-9._-]+"#, "$1***")
        ]
        for (pat, tmpl) in rules {
            if let rx = try? NSRegularExpression(pattern: pat, options: .caseInsensitive) {
                let range = NSRange(out.startIndex..., in: out)
                out = rx.stringByReplacingMatches(in: out, options: [], range: range, withTemplate: tmpl)
            }
        }
        return out
    }

    func exportReportText() -> String {
        var snapshot: [String] = []
        queue.sync { snapshot = self.entries }
        let ver = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "unknown"
        let build = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "0"
        let sys = "\(UIDevice.current.model) · iOS \(UIDevice.current.systemVersion)"
        let header = [
            "=== HTT-NaviCompanion 脱敏诊断日志 ===",
            "设备: \(sys)",
            "版本: \(ver) (\(build))",
            "音频缓存: \(KOnAudioDiskCache.shared.cacheStatsText())",
            "记录条数: \(snapshot.count)",
            "----------------------------------------"
        ]
        return (header + snapshot).joined(separator: "\n")
    }
}

// MARK: - 3. Keychain Secure BYOK Store (三.3)
enum KOnKeychainStore {
    private static let service = "com.htt.navicompanion.byok"

    @discardableResult
    static func save(key: String, value: String) -> Bool {
        guard let data = value.data(using: .utf8) else { return false }
        delete(key: key)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: data
        ]
        let status = SecItemAdd(query as CFDictionary, nil)
        return status == errSecSuccess
    }

    static func load(key: String) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var ref: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &ref)
        guard status == errSecSuccess, let data = ref as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete(key: String) {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: key
        ]
        SecItemDelete(query as CFDictionary)
    }
}

// MARK: - 4. 100MB Local LRU Audio Disk Cache (三.1)
final class KOnAudioDiskCache {
    static let shared = KOnAudioDiskCache()
    private let maxBytes: UInt64 = 100 * 1024 * 1024
    private let queue = DispatchQueue(label: "com.htt.audiocache", qos: .utility)
    private let cacheDir: URL

    private init() {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        self.cacheDir = base.appendingPathComponent("KOnAudioLRU", isDirectory: true)
        try? FileManager.default.createDirectory(at: cacheDir, withIntermediateDirectories: true)
    }

    private func fileURL(forKey key: String, ext: String = "mp3") -> URL {
        // Append deterministic FNV-1a 64-bit hash so non-ASCII/Chinese keys never collide after sanitization
        var h: UInt64 = 14695981039346656037
        for b in key.utf8 {
            h ^= UInt64(b)
            h = h &* 1099511628211
        }
        let prefix = String(key.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "_", options: .regularExpression).prefix(32))
        let hex = String(format: "%016llx", h)
        return cacheDir.appendingPathComponent("\(prefix)_\(hex).\(ext)")
    }

    func cachedFileURL(forKey key: String) -> URL? {
        return queue.sync {
            for ext in ["mp3", "m4a", "flac", "bin"] {
                let u = self.fileURL(forKey: key, ext: ext)
                if FileManager.default.fileExists(atPath: u.path) {
                    try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: u.path)
                    return u
                }
            }
            return nil
        }
    }

    func store(data: Data, forKey key: String, ext: String = "mp3") {
        guard !data.isEmpty else { return }
        queue.async {
            let u = self.fileURL(forKey: key, ext: ext)
            try? data.write(to: u, options: .atomic)
            self.trimIfNeeded()
        }
    }

    func cacheStatsText() -> String {
        var total: UInt64 = 0
        var count = 0
        if let files = try? FileManager.default.contentsOfDirectory(at: cacheDir, includingPropertiesForKeys: [.fileSizeKey]) {
            for f in files {
                if let sz = try? f.resourceValues(forKeys: [.fileSizeKey]).fileSize {
                    total += UInt64(sz)
                    count += 1
                }
            }
        }
        let mb = Double(total) / (1024.0 * 1024.0)
        return String(format: "%.1f MB (%d 首)", mb, count)
    }

    func clearAll() {
        queue.async {
            if let files = try? FileManager.default.contentsOfDirectory(at: self.cacheDir, includingPropertiesForKeys: nil) {
                for f in files { try? FileManager.default.removeItem(at: f) }
            }
        }
    }

    private func trimIfNeeded() {
        guard let files = try? FileManager.default.contentsOfDirectory(
            at: cacheDir,
            includingPropertiesForKeys: [.fileSizeKey, .contentModificationDateKey]
        ) else { return }
        var items: [(url: URL, size: UInt64, date: Date)] = []
        var total: UInt64 = 0
        for f in files {
            if let rv = try? f.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey]),
               let sz = rv.fileSize {
                let u = UInt64(sz)
                total += u
                items.append((f, u, rv.contentModificationDate ?? Date.distantPast))
            }
        }
        guard total > maxBytes else { return }
        items.sort { $0.date < $1.date }
        for item in items {
            if total <= maxBytes * 80 / 100 { break }
            try? FileManager.default.removeItem(at: item.url)
            total -= item.size
        }
    }
}

// MARK: - 5. Zero-Server Wi-Fi LAN Sync Server for Legacy iOS 6-9 (二.2)
final class KOnLanSyncServer: ObservableObject {
    static let shared = KOnLanSyncServer()
    @Published var isRunning: Bool = false
    @Published var pinCode: String = ""
    @Published var localEndpointText: String = ""

    private var listener: NWListener?
    private let queue = DispatchQueue(label: "com.htt.lansync", qos: .userInitiated)
    private var failedPinAttempts: Int = 0
    private let maxFailedPinAttempts: Int = 5

    private init() {}

    deinit {
        listener?.cancel()
    }

    func toggle() {
        if isRunning { stop() } else { start() }
    }

    func start() {
        stop()
        failedPinAttempts = 0
        let pin = String(format: "%04d", Int.random(in: 1000...9999))
        guard let port = NWEndpoint.Port(rawValue: 18923) else { return }
        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            let l = try NWListener(using: params, on: port)
            l.stateUpdateHandler = { [weak self] st in
                DispatchQueue.main.async {
                    if case .ready = st {
                        self?.isRunning = true
                        self?.pinCode = pin
                        let ip = Self.getLocalWiFiIP() ?? "请查看手机Wi-Fi IP"
                        self?.localEndpointText = "http://\(ip):18923"
                        KOnDiagnostics.shared.log("LANSync", "Started on \(ip):18923")
                    } else if case .failed = st {
                        self?.isRunning = false
                    }
                }
            }
            l.newConnectionHandler = { [weak self] conn in
                self?.handleConnection(conn, expectedPin: pin)
            }
            l.start(queue: queue)
            self.listener = l
        } catch {
            KOnDiagnostics.shared.log("LANSync", "Start failed: \(error.localizedDescription)")
        }
    }

    func stop() {
        listener?.cancel()
        listener = nil
        DispatchQueue.main.async {
            self.isRunning = false
            self.pinCode = ""
            self.localEndpointText = ""
        }
    }

    private func handleConnection(_ conn: NWConnection, expectedPin: String) {
        conn.start(queue: queue)
        conn.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] data, _, _, _ in
            guard let self = self else { conn.cancel(); return }
            let sendJSON: ([String: Any]) -> Void = { payload in
                let bodyData = (try? JSONSerialization.data(withJSONObject: payload)) ?? Data("{}".utf8)
                let header = "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: \(bodyData.count)\r\nConnection: close\r\n\r\n"
                var resp = Data(header.utf8)
                resp.append(bodyData)
                conn.send(content: resp, completion: .contentProcessed { _ in
                    conn.cancel()
                })
            }
            let reqStr = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
            let firstLine = reqStr.components(separatedBy: "\r\n").first ?? ""
            var authorized = false
            if self.failedPinAttempts < self.maxFailedPinAttempts, let pinRange = firstLine.range(of: "pin=") {
                let rest = String(firstLine[pinRange.upperBound...])
                let supplied = String(rest.prefix(4))
                authorized = (supplied == expectedPin)
            }
            if authorized {
                self.failedPinAttempts = 0
                DispatchQueue.main.async {
                    let mm = KOnMusicManager.shared
                    let nePls = mm.neteaseUserPlaylists.map { ["id": $0.id, "name": $0.name] }
                    let kgPls = mm.kugouUserPlaylists.map { ["id": $0.id, "name": $0.name] }
                    let snapshot: [String: Any] = [
                        "ok": true,
                        "ne_cookie": mm.neteaseCookie,
                        "ne_nick": mm.neteaseNickname,
                        "ne_uid": mm.neteaseUserId,
                        "ne_playlists": nePls,
                        "kg_cookie": mm.kugouCookie,
                        "kg_playlists": kgPls
                    ]
                    KOnDiagnostics.shared.log("LANSync", "Synced session snapshot to legacy client")
                    self.queue.async { sendJSON(snapshot) }
                }
            } else {
                self.failedPinAttempts += 1
                let locked = self.failedPinAttempts >= self.maxFailedPinAttempts
                sendJSON(["ok": false, "error": locked ? "PIN 错误次数过多，已自动停止服务" : "PIN 不匹配"])
                if locked {
                    self.stop()
                }
            }
        }
    }

    static func getLocalWiFiIP() -> String? {
        var address: String?
        var ifaddr: UnsafeMutablePointer<ifaddrs>?
        if getifaddrs(&ifaddr) == 0, let firstAddr = ifaddr {
            for ptr in sequence(first: firstAddr, next: { $0.pointee.ifa_next }) {
                let iface = ptr.pointee
                guard let ifaAddr = iface.ifa_addr else { continue }
                let addrFamily = ifaAddr.pointee.sa_family
                if addrFamily == UInt8(AF_INET) {
                    let name = String(cString: iface.ifa_name)
                    if name == "en0" || name == "bridge100" {
                        var hostname = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                        getnameinfo(ifaAddr, socklen_t(ifaAddr.pointee.sa_len),
                                    &hostname, socklen_t(hostname.count), nil, socklen_t(0), NI_NUMERICHOST)
                        address = String(cString: hostname)
                        if name == "en0" { break }
                    }
                }
            }
            freeifaddrs(ifaddr)
        }
        return address
    }
}

// MARK: - 6. 30-Second First-Launch Self-Check Card (五.2)
struct KOnSelfCheckSheetView: View {
    @Environment(\.presentationMode) var presentationMode
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var musicManager = KOnMusicManager.shared
    @State private var audioTested: Bool = false

    private var locReady: Bool {
        let st = CLLocationManager().authorizationStatus
        return st == .authorizedAlways || st == .authorizedWhenInUse
    }

    private var musicReady: Bool {
        !musicManager.neteaseCookie.isEmpty || !musicManager.kugouCookie.isEmpty || !musicManager.ytSapisid.isEmpty
    }

    var body: some View {
        NavigationView {
            VStack(spacing: 16) {
                VStack(spacing: 6) {
                    Text("放课后茶会 · 30秒开箱自检")
                        .font(.system(size: 19, weight: .black))
                    Text("确认下面三盏灯就绪，上车即可直接开跑")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
                .padding(.top, 10)

                VStack(spacing: 12) {
                    selfCheckRow(
                        ok: locReady,
                        title: "1. 定位与导航权限",
                        desc: locReady ? "已授权，实时速度与天气已就绪" : "未授权，请开启定位权限以启用导航与天气",
                        actionTitle: locReady ? "已就绪" : "去开启",
                        action: {
                            if !locReady, let u = URL(string: UIApplication.openSettingsURLString) {
                                UIApplication.shared.open(u)
                            }
                        }
                    )

                    selfCheckRow(
                        ok: audioTested,
                        title: "2. 轻音语音 & 音频避让",
                        desc: audioTested ? "语音播报正常，导航时会自动压低音乐" : "点右侧试听一句，检查音量与避让通道",
                        actionTitle: audioTested ? "已试听" : "试听测试",
                        action: {
                            manager.playRandomCharacterGreeting()
                            audioTested = true
                        }
                    )

                    selfCheckRow(
                        ok: musicReady,
                        title: "3. 在线音乐馆账号",
                        desc: musicReady ? "已同步至少 1 个音乐平台账号" : "未登录，可前往轻音音乐馆扫码或登录同步歌单",
                        actionTitle: musicReady ? "已同步" : "去登录",
                        action: {
                            UserDefaults.standard.set(true, forKey: "htt_first_check_done")
                            presentationMode.wrappedValue.dismiss()
                            if !musicReady {
                                KOnDiagnostics.shared.log("SelfCheck", "User navigated to login music library")
                            }
                        }
                    )
                }
                .padding(.horizontal)

                Spacer()

                Button(action: {
                    UserDefaults.standard.set(true, forKey: "htt_first_check_done")
                    presentationMode.wrappedValue.dismiss()
                }) {
                    Text("完成自检，开始使用")
                        .font(.headline.bold())
                        .foregroundColor(.black)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                        .background(Color(red: 0.88, green: 0.68, blue: 0.24))
                        .cornerRadius(12)
                }
                .padding(.horizontal)
                .padding(.bottom, 16)
            }
            .navigationBarTitle("开箱自检", displayMode: .inline)
            .navigationBarItems(trailing: Button("关闭") {
                UserDefaults.standard.set(true, forKey: "htt_first_check_done")
                presentationMode.wrappedValue.dismiss()
            })
        }
    }

    private func selfCheckRow(ok: Bool, title: String, desc: String, actionTitle: String, action: @escaping () -> Void) -> some View {
        HStack(spacing: 12) {
            Image(systemName: ok ? "checkmark.circle.fill" : "exclamationmark.circle.fill")
                .font(.title2)
                .foregroundColor(ok ? .green : .orange)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.subheadline.bold())
                Text(desc).font(.caption).foregroundColor(.secondary)
            }
            Spacer()
            Button(action: action) {
                Text(actionTitle)
                    .font(.caption.bold())
                    .padding(.horizontal, 10).padding(.vertical, 6)
                    .background(ok ? Color.green.opacity(0.16) : Color.orange.opacity(0.2))
                    .foregroundColor(ok ? .green : .orange)
                    .cornerRadius(8)
            }
        }
        .padding(12)
        .background(Color(UIColor.secondarySystemBackground))
        .cornerRadius(12)
    }
}
