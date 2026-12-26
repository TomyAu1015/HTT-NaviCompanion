//
//  KOnVoiceStitcher.swift
//  KOnNaviCompanion
//
//  Built-in & Custom Offline Atomic Voice Stitcher (Japanese / Cantonese yue / Mandarin zh)
//  Extracts bundled HTT_Cloned_VoicePack_Emotion_ZH_YUE.zip on first launch into Documents/ClonedVoices
//  and plays studio-mastered K-ON! character MP3 atoms gaplessly via AVQueuePlayer.
//

import Foundation
import AVFoundation
import Compression

enum KOnNavVoiceLanguage: String, CaseIterable, Identifiable {
    case japanese = "ja"
    case cantonese = "yue"
    case mandarin = "zh"

    var id: String { rawValue }

    func displayName(_ uiLang: AppLanguage) -> String {
        switch (self, uiLang) {
        case (.japanese, .zhHans): return "🇯🇵 日语原声"
        case (.japanese, .zhHant): return "🇯🇵 日語原聲"
        case (.japanese, .en): return "🇯🇵 Japanese"
        case (.cantonese, .zhHans): return "🇭🇰 粤语"
        case (.cantonese, .zhHant): return "🇭🇰 粵語"
        case (.cantonese, .en): return "🇭🇰 Cantonese"
        case (.mandarin, .zhHans): return "🇨🇳 国语"
        case (.mandarin, .zhHant): return "🇨🇳 國語"
        case (.mandarin, .en): return "🇨🇳 Mandarin"
        }
    }

    func shortLabel(_ uiLang: AppLanguage) -> String {
        switch (self, uiLang) {
        case (.japanese, .zhHans): return "日语"
        case (.japanese, .zhHant): return "日語"
        case (.japanese, .en): return "JA"
        case (.cantonese, .zhHans): return "粤语"
        case (.cantonese, .zhHant): return "粵語"
        case (.cantonese, .en): return "YUE"
        case (.mandarin, .zhHans): return "国语"
        case (.mandarin, .zhHant): return "國語"
        case (.mandarin, .en): return "ZH"
        }
    }

    var stitchLang: KOnVoiceLang? {
        switch self {
        case .japanese: return nil
        case .cantonese: return .cantonese
        case .mandarin: return .mandarin
        }
    }
}

enum KOnVoiceLang: String {
    case mandarin = "zh"
    case cantonese = "yue"
}

enum KOnVoiceChar: String, CaseIterable {
    case yui, mio, ritsu, mugi, azusa
}

final class KOnVoiceStitcher {
    static let shared = KOnVoiceStitcher()
    private var queuePlayer: AVQueuePlayer? = nil
    var isPlaying: Bool { queuePlayer != nil }
    private var failObservers: [NSObjectProtocol] = []
    private var endObserver: NSObjectProtocol? = nil
    private var onPlaybackFinished: (() -> Void)? = nil
    private let extractLock = NSLock()
    private let genLock = NSLock()
    private var playbackGeneration: UInt64 = 0
    private let packVersion = "v2_1250_seedvc_final"

    private init() {}

    @discardableResult
    func invalidatePendingPlayback() -> UInt64 {
        genLock.lock()
        playbackGeneration &+= 1
        let g = playbackGeneration
        genLock.unlock()
        return g
    }

    private func currentGeneration() -> UInt64 {
        genLock.lock()
        let g = playbackGeneration
        genLock.unlock()
        return g
    }

    func hasBundledVoicePack(for lang: KOnVoiceLang) -> Bool {
        let resName = (lang == .mandarin) ? "HTT_Cloned_VoicePack_ZH" : "HTT_Cloned_VoicePack_YUE"
        return Bundle.main.url(forResource: resName, withExtension: "zip") != nil
    }

    var clonedVoicesDirURL: URL? {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first?
            .appendingPathComponent("ClonedVoices", isDirectory: true)
    }

    func ensureBuiltInVoicePackExtracted(for lang: KOnVoiceLang? = nil) {
        extractLock.lock()
        defer { extractLock.unlock() }
        guard let destDir = clonedVoicesDirURL else { return }

        // 按当前语种惰性按需解压，避免冷启动一次性解压 1,250 条双语音频导致发热与双倍磁盘占用
        let targetLangs: [KOnVoiceLang]
        if let specified = lang {
            targetLangs = [specified]
        } else {
            let saved = UserDefaults.standard.string(forKey: "htt_nav_voice_language") ?? "ja"
            if saved == "zh" {
                targetLangs = [.mandarin]
            } else if saved == "yue" {
                targetLangs = [.cantonese]
            } else {
                // 日语原声直接读加密 .dat，无需冷启动解压 MP3 包
                return
            }
        }

        for target in targetLangs {
            let versionFile = destDir.appendingPathComponent(".pack_version_\(target.rawValue)")
            let probe = destDir.appendingPathComponent("\(target.rawValue)/yui/turn_left.mp3")
            if let cur = try? String(contentsOf: versionFile, encoding: .utf8) {
                let trimmedVer = cur.trimmingCharacters(in: .whitespacesAndNewlines)
                if (trimmedVer == packVersion || trimmedVer.hasPrefix("custom_")),
                   FileManager.default.fileExists(atPath: probe.path) {
                    continue
                }
            }
            let resName = (target == .mandarin) ? "HTT_Cloned_VoicePack_ZH" : "HTT_Cloned_VoicePack_YUE"
            if let bundleZip = Bundle.main.url(forResource: resName, withExtension: "zip") {
                let extracted = extractVoicePackZip(fromZip: bundleZip, to: destDir)
                if extracted >= 200 {
                    try? packVersion.write(to: versionFile, atomically: true, encoding: .utf8)
                }
            }
        }
    }

    /// 清理非当前使用语种的已解压缓存，释放近 50% 磁盘占用
    @discardableResult
    func clearUnusedVoicePackCache(keepLang: KOnNavVoiceLanguage) -> Double {
        extractLock.lock()
        defer { extractLock.unlock() }
        guard let destDir = clonedVoicesDirURL else { return 0 }
        let fm = FileManager.default
        var freedBytes: Int64 = 0
        for code in ["zh", "yue"] {
            if keepLang.stitchLang?.rawValue == code { continue }
            let subDir = destDir.appendingPathComponent(code, isDirectory: true)
            if let enumerator = fm.enumerator(at: subDir, includingPropertiesForKeys: [.fileSizeKey]) {
                for case let url as URL in enumerator {
                    if let sz = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize {
                        freedBytes += Int64(sz)
                    }
                }
            }
            try? fm.removeItem(at: subDir)
            try? fm.removeItem(at: destDir.appendingPathComponent(".pack_version_\(code)"))
        }
        return Double(freedBytes) / 1_048_576.0
    }

    @discardableResult
    func importCustomVoicePack(from zipURL: URL) -> Int {
        extractLock.lock()
        defer { extractLock.unlock() }
        guard let destDir = clonedVoicesDirURL else { return 0 }
        let count = extractVoicePackZip(fromZip: zipURL, to: destDir)
        if count > 0 {
            let stamp = "custom_\(Date().timeIntervalSince1970)"
            let versionFile = destDir.appendingPathComponent(".pack_version")
            try? stamp.write(to: versionFile, atomically: true, encoding: .utf8)
            for code in ["zh", "yue"] {
                let langDir = destDir.appendingPathComponent(code, isDirectory: true)
                if FileManager.default.fileExists(atPath: langDir.path) {
                    try? stamp.write(to: destDir.appendingPathComponent(".pack_version_\(code)"), atomically: true, encoding: .utf8)
                }
            }
        }
        return count
    }

    private func resolveAtomURL(lang: KOnVoiceLang, char: KOnVoiceChar, key: String, allowVariant: Bool = false) -> URL? {
        let candidates: [String]
        if allowVariant {
            let existingVariants = ["_v3", "_v2", ""].compactMap { suffix -> URL? in
                resolveSingleAtomURL(lang: lang, char: char, key: key + suffix)
            }
            if !existingVariants.isEmpty {
                return existingVariants.randomElement()
            }
            return nil
        } else {
            candidates = [key]
            return resolveSingleAtomURL(lang: lang, char: char, key: candidates[0])
        }
    }

    private func resolveSingleAtomURL(lang: KOnVoiceLang, char: KOnVoiceChar, key: String) -> URL? {
        for ext in ["mp3", "wav", "m4a", "ogg"] {
            let rel = "\(lang.rawValue)/\(char.rawValue)/\(key).\(ext)"
            if let docFile = clonedVoicesDirURL?.appendingPathComponent(rel),
               FileManager.default.fileExists(atPath: docFile.path) {
                return docFile
            }
            if let bundleURL = Bundle.main.resourceURL?.appendingPathComponent("ClonedVoices/\(rel)"),
               FileManager.default.fileExists(atPath: bundleURL.path) {
                return bundleURL
            }
        }
        return nil
    }

    func hasClonedVoicePack(lang: KOnVoiceLang, char: KOnVoiceChar) -> Bool {
        if resolveAtomURL(lang: lang, char: char, key: "turn_left") != nil { return true }
        ensureBuiltInVoicePackExtracted(for: lang)
        return resolveAtomURL(lang: lang, char: char, key: "turn_left") != nil
    }

    func distanceAtomKey(for meters: Int) -> String? {
        if meters < 30 { return nil }
        if meters <= 75 { return "dist_50" }
        if meters <= 125 { return "dist_100" }
        if meters <= 175 { return "dist_150" }
        if meters <= 250 { return "dist_200" }
        if meters <= 350 { return "dist_300" }
        if meters <= 450 { return "dist_400" }
        if meters <= 550 { return "dist_500" }
        if meters <= 650 { return "dist_600" }
        if meters <= 750 { return "dist_700" }
        if meters <= 850 { return "dist_800" }
        if meters <= 950 { return "dist_900" }
        if meters <= 1500 { return "dist_1k" }
        if meters <= 2500 { return "dist_2k" }
        if meters <= 4000 { return "dist_3k" }
        return "dist_5k"
    }

    func maneuverKey(from instruction: String) -> String {
        let lower = instruction.lowercased()
        if lower.contains("调头") || lower.contains("掉头") || lower.contains("u-turn") || lower.contains("u turn") {
            return "turn_uturn"
        }
        if lower.contains("环岛") || lower.contains("迴旋處") || lower.contains("roundabout") {
            return "enter_roundabout"
        }
        if lower.contains("出口") || lower.contains("驶出") || lower.contains("駛出") || lower.contains("exit") {
            return "exit_highway"
        }
        if lower.contains("入口") || lower.contains("驶入") || lower.contains("駛入") || lower.contains("汇入") || lower.contains("匯入") || lower.contains("merge") || lower.contains("ramp") {
            return "enter_highway"
        }
        if lower.contains("右后") || lower.contains("右後") || lower.contains("急右") || lower.contains("sharp right") || lower.contains("左后") || lower.contains("左後") || lower.contains("急左") || lower.contains("sharp left") || lower.contains("急弯") || lower.contains("急彎") {
            return "sharp_turn"
        }
        if lower.contains("稍向右") || lower.contains("右前方") || lower.contains("slight right") {
            return "turn_slight_right"
        }
        if lower.contains("稍向左") || lower.contains("左前方") || lower.contains("slight left") {
            return "turn_slight_left"
        }
        if lower.contains("靠右") || lower.contains("keep right") {
            return "keep_right"
        }
        if lower.contains("靠左") || lower.contains("keep left") {
            return "keep_left"
        }
        if lower.contains("右") || lower.contains("right") {
            return "turn_right"
        }
        if lower.contains("左") || lower.contains("left") {
            return "turn_left"
        }
        if lower.contains("红绿灯") || lower.contains("紅綠燈") || lower.contains("traffic light") {
            return "red_light"
        }
        return "go_straight"
    }

    @discardableResult
    func speakNavigation(lang: KOnVoiceLang, char: KOnVoiceChar, distanceMeters: Int, maneuverKey: String, onFinished: (() -> Void)? = nil) -> Bool {
        var keys: [String] = []
        if let dKey = distanceAtomKey(for: distanceMeters) {
            keys.append("prefix_ahead")
            keys.append(dKey)
        }
        keys.append(maneuverKey)
        return playSequence(lang: lang, char: char, keys: keys, allowVariantLast: true, onFinished: onFinished)
    }

    @discardableResult
    func playEvent(lang: KOnVoiceLang, char: KOnVoiceChar, eventKey: String, allowVariant: Bool = true, onFinished: (() -> Void)? = nil) -> Bool {
        return playSequence(lang: lang, char: char, keys: [eventKey], allowVariantLast: allowVariant, onFinished: onFinished)
    }

    @discardableResult
    func playSequence(lang: KOnVoiceLang, char: KOnVoiceChar, keys: [String], allowVariantLast: Bool = false, onFinished: (() -> Void)? = nil) -> Bool {
        func lookup(_ list: [String]) -> [URL] {
            return list.enumerated().compactMap { (idx, key) in
                let useVar = allowVariantLast && (idx == list.count - 1)
                return resolveAtomURL(lang: lang, char: char, key: key, allowVariant: useVar)
            }
        }
        let reqGen = invalidatePendingPlayback()
        var urls = lookup(keys)
        if urls.count != keys.count {
            if Thread.isMainThread {
                guard hasBundledVoicePack(for: lang) else { return false }
                // Extract asynchronously on high-priority queue, then play the target ZH/YUE audio
                // immediately once ready instead of failing back to Japanese original audio!
                DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                    guard let self = self else { return }
                    self.ensureBuiltInVoicePackExtracted(for: lang)
                    guard self.currentGeneration() == reqGen else { return }
                    let resolved = lookup(keys)
                    guard resolved.count == keys.count, !resolved.isEmpty else {
                        DispatchQueue.main.async { onFinished?() }
                        return
                    }
                    self.startQueuePlaybackOnMain(urls: resolved, expectedGen: reqGen, onFinished: onFinished)
                }
                return true
            }
            ensureBuiltInVoicePackExtracted(for: lang)
            urls = lookup(keys)
        }
        guard urls.count == keys.count, !urls.isEmpty else { return false }

        startQueuePlaybackOnMain(urls: urls, expectedGen: reqGen, onFinished: onFinished)
        return true
    }

    private func startQueuePlaybackOnMain(urls: [URL], expectedGen: UInt64, onFinished: (() -> Void)?) {
        DispatchQueue.main.async {
            guard self.currentGeneration() == expectedGen else { return }
            self.stopInternal(invokeCallback: false, bumpGeneration: false)
            self.onPlaybackFinished = onFinished
            AudioSessionCoordinator.shared.acquireDuck(reason: "cloned_voice_stitch")
            KOnMusicManager.shared.duckForVoice(duck: true)
            let items = urls.map { AVPlayerItem(url: $0) }
            let qp = AVQueuePlayer(items: items)
            self.queuePlayer = qp
            if let lastItem = items.last {
                self.endObserver = NotificationCenter.default.addObserver(
                    forName: .AVPlayerItemDidPlayToEndTime,
                    object: lastItem,
                    queue: .main
                ) { [weak self] _ in
                    self?.stop(invokeCallback: true)
                }
            }
            // Observe failure on EVERY item in the sequence so an early-atom failure never leaks audio ducking lock
            self.failObservers = items.map { item in
                NotificationCenter.default.addObserver(
                    forName: .AVPlayerItemFailedToPlayToEndTime,
                    object: item,
                    queue: .main
                ) { [weak self] _ in
                    self?.stop(invokeCallback: true)
                }
            }
            qp.play()
        }
    }

    func stop(invokeCallback: Bool = true) {
        stopInternal(invokeCallback: invokeCallback, bumpGeneration: true)
    }

    private func stopInternal(invokeCallback: Bool, bumpGeneration: Bool) {
        if bumpGeneration {
            _ = invalidatePendingPlayback()
        }
        let work = {
            if let obs = self.endObserver {
                NotificationCenter.default.removeObserver(obs)
                self.endObserver = nil
            }
            if !self.failObservers.isEmpty {
                for fObs in self.failObservers {
                    NotificationCenter.default.removeObserver(fObs)
                }
                self.failObservers.removeAll()
            }
            self.queuePlayer?.pause()
            self.queuePlayer?.removeAllItems()
            self.queuePlayer = nil
            AudioSessionCoordinator.shared.releaseDuck(reason: "cloned_voice_stitch")
            KOnMusicManager.shared.duckForVoice(duck: false)
            let cb = self.onPlaybackFinished
            self.onPlaybackFinished = nil
            if invokeCallback {
                cb?()
            }
        }
        if Thread.isMainThread { work() } else { DispatchQueue.main.async(execute: work) }
    }

    /// 零依赖纯 Swift ZIP 解压（解析 Central Directory + zlib DEFLATE，采用 mappedIfSafe + autoreleasepool 避免自签低内存 Jetsam）
    private func extractVoicePackZip(fromZip zipURL: URL, to destDir: URL) -> Int {
        guard let data = try? Data(contentsOf: zipURL, options: [.mappedIfSafe]) else { return 0 }
        try? FileManager.default.createDirectory(at: destDir, withIntermediateDirectories: true)
        let total = data.count
        guard total >= 22 else { return 0 }

        var extracted = 0
        func writeEntry(entryName: String, method: UInt16, compSize: Int, uncompSize: Int, dataStart: Int) {
            let dataEnd = dataStart + compSize
            guard dataStart >= 0, compSize >= 0, dataEnd <= total else { return }
            let normalizedName = entryName.replacingOccurrences(of: "\\", with: "/")
            let lower = normalizedName.lowercased()
            if normalizedName.hasSuffix("/") || normalizedName.hasPrefix("/") || normalizedName.contains("__MACOSX") || normalizedName.contains("..") { return }
            let isManifest = lower.hasSuffix("manifest.json")
            let isAudio = lower.hasSuffix(".mp3") || lower.hasSuffix(".wav") || lower.hasSuffix(".m4a") || lower.hasSuffix(".ogg")
            guard (isAudio || isManifest), uncompSize > 0, uncompSize < 20_000_000 else { return }

            let compData = data[dataStart..<dataEnd]
            var outData: Data? = nil
            if method == 0 {
                outData = Data(compData)
            } else if method == 8 {
                let cap = uncompSize + 1024
                let dstBuf = UnsafeMutablePointer<UInt8>.allocate(capacity: cap)
                defer { dstBuf.deallocate() }
                let decodedCount = compData.withUnsafeBytes { srcPtr -> Int in
                    guard let base = srcPtr.baseAddress?.assumingMemoryBound(to: UInt8.self) else { return 0 }
                    return compression_decode_buffer(dstBuf, cap, base, compSize, nil, COMPRESSION_ZLIB)
                }
                if decodedCount > 0 {
                    outData = Data(bytes: dstBuf, count: decodedCount)
                }
            }
            if let raw = outData {
                let parts = normalizedName.components(separatedBy: "/").filter { !$0.isEmpty && $0 != "." && $0 != ".." }
                guard !parts.isEmpty else { return }
                let rel = parts.count >= 3 ? parts.suffix(3).joined(separator: "/") : parts.joined(separator: "/")
                let outFile = destDir.appendingPathComponent(rel).standardizedFileURL
                let rootPrefix = destDir.standardizedFileURL.path + "/"
                guard outFile.path.hasPrefix(rootPrefix) else { return }
                try? FileManager.default.createDirectory(at: outFile.deletingLastPathComponent(), withIntermediateDirectories: true)
                try? raw.write(to: outFile)
                extracted += 1
            }
        }

        var eocdOffset = -1
        let searchMin = max(0, total - 65557)
        var pos = total - 22
        while pos >= searchMin {
            let sig = data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: pos, as: UInt32.self) }
            if sig == 0x06054b50 {
                eocdOffset = pos
                break
            }
            pos -= 1
        }

        if eocdOffset >= 0 {
            let cdSize = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: eocdOffset + 12, as: UInt32.self) })
            let cdOffset = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: eocdOffset + 16, as: UInt32.self) })
            guard cdOffset >= 0, cdSize >= 0, cdOffset <= total else { return extracted }
            var cur = cdOffset
            let cdEnd = min(total, cdOffset + min(cdSize, total - cdOffset))
            while cur >= 0 && cur + 46 <= cdEnd {
                let sig = data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: cur, as: UInt32.self) }
                if sig != 0x02014b50 { break }
                let method = data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: cur + 10, as: UInt16.self) }
                let compSize = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: cur + 20, as: UInt32.self) })
                let uncompSize = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: cur + 24, as: UInt32.self) })
                let nameLen = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: cur + 28, as: UInt16.self) })
                let extraLen = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: cur + 30, as: UInt16.self) })
                let commentLen = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: cur + 32, as: UInt16.self) })
                let localHeaderOffset = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: cur + 42, as: UInt32.self) })
                let nameStart = cur + 46
                if nameLen >= 0 && extraLen >= 0 && commentLen >= 0
                    && localHeaderOffset >= 0 && localHeaderOffset <= total - 30
                    && nameStart + nameLen <= cdEnd {
                    let entryName = String(data: data[nameStart..<nameStart + nameLen], encoding: .utf8) ?? ""
                    let lhNameLen = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: localHeaderOffset + 26, as: UInt16.self) })
                    let lhExtraLen = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: localHeaderOffset + 28, as: UInt16.self) })
                    let dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen
                    if dataStart >= 0 && dataStart <= total {
                        autoreleasepool {
                            writeEntry(entryName: entryName, method: method, compSize: compSize, uncompSize: uncompSize, dataStart: dataStart)
                        }
                    }
                }
                let step = 46 + nameLen + extraLen + commentLen
                if step <= 0 { break }
                cur += step
            }
        }
        return extracted
    }
}
