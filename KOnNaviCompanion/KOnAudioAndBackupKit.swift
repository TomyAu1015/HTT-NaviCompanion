//
//  KOnAudioAndBackupKit.swift
//  KOnNaviCompanion
//
//  Unified AudioSessionCoordinator, Power/Background Timer Guard,
//  Local ID3 Metadata Extractor, Bilingual LyricParser, and
//  Schema-Versioned .httbackup Local Backup Manager.
//

import Foundation
import AVFoundation
import UIKit

// MARK: - 1. Unified AudioSessionCoordinator (Ref-counted Ducking Lock)
final class AudioSessionCoordinator {
    static let shared = AudioSessionCoordinator()
    private let lock = NSLock()
    private var activeDuckReasons: Set<String> = []
    private var lastConfiguredDuck: Bool? = nil
    private var activeMusicPlaybackFlag: Bool = false

    private init() {}

    func setOwnMusicActive(_ active: Bool) {
        lock.lock()
        activeMusicPlaybackFlag = active
        lock.unlock()
    }

    func ensurePlaybackSession() {
        lock.lock()
        let shouldDuck = !activeDuckReasons.isEmpty
        lock.unlock()
        applyCategory(duckOthers: shouldDuck)
    }

    func acquireDuck(reason: String) {
        lock.lock()
        activeDuckReasons.insert(reason)
        let shouldDuck = !activeDuckReasons.isEmpty
        lock.unlock()
        applyCategory(duckOthers: shouldDuck)
    }

    func releaseDuck(reason: String) {
        lock.lock()
        activeDuckReasons.remove(reason)
        let shouldDuck = !activeDuckReasons.isEmpty
        lock.unlock()
        applyCategory(duckOthers: shouldDuck)
    }

    func invalidateCachedCategory() {
        lock.lock()
        lastConfiguredDuck = nil
        lock.unlock()
    }

    private func applyCategory(duckOthers: Bool) {
        lock.lock()
        let prevDuck = lastConfiguredDuck
        let ownMusicActive = activeMusicPlaybackFlag
        if prevDuck == duckOthers {
            lock.unlock()
            return
        }
        lock.unlock()
        let session = AVAudioSession.sharedInstance()
        // Never include .allowBluetooth here (causes HFP mono drop on earbuds); keep .allowBluetoothA2DP only
        let opts: AVAudioSession.CategoryOptions = duckOthers
            ? [.mixWithOthers, .duckOthers, .allowBluetoothA2DP]
            : [.mixWithOthers, .allowBluetoothA2DP]
        do {
            // On iOS, removing .duckOthers while keeping AVAudioSession active does NOT un-duck third-party music apps
            // (Apple Music / Spotify / QQ Music / NetEase). Deactivate with .notifyOthersOnDeactivation first when
            // transitioning from ducked -> unducked and no local music/BGM is actively playing.
            if prevDuck == true && !duckOthers && !ownMusicActive {
                try? session.setActive(false, options: .notifyOthersOnDeactivation)
            }
            try session.setCategory(.playback, mode: .default, options: opts)
            try session.setActive(true)
            lock.lock()
            lastConfiguredDuck = duckOthers
            lock.unlock()
        } catch {
            lock.lock()
            lastConfiguredDuck = nil
            lock.unlock()
        }
    }
}

// MARK: - 2. Background Power Guard
final class KOnPowerGuard: ObservableObject {
    static let shared = KOnPowerGuard()
    @Published private(set) var isAppInBackground: Bool = false

    private init() {
        NotificationCenter.default.addObserver(
            forName: UIApplication.didEnterBackgroundNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.isAppInBackground = true
        }
        NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.isAppInBackground = false
        }
    }
}

// MARK: - 3. Local ID3 / AVAsset Metadata Extractor
struct KOnLocalAudioMeta {
    let title: String?
    let artist: String?
    let album: String?
}

enum KOnLocalAudioIndexer {
    static func extractMetadata(from url: URL) -> KOnLocalAudioMeta {
        let asset = AVURLAsset(url: url)
        var title: String? = nil
        var artist: String? = nil
        var album: String? = nil
        for item in asset.commonMetadata {
            guard let key = item.commonKey else { continue }
            if key == .commonKeyTitle, let v = item.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !v.isEmpty {
                title = v
            } else if key == .commonKeyArtist, let v = item.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !v.isEmpty {
                artist = v
            } else if key == .commonKeyAlbumName, let v = item.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !v.isEmpty {
                album = v
            }
        }
        return KOnLocalAudioMeta(title: title, artist: artist, album: album)
    }
}

// MARK: - 4. Unified Bilingual LRC Lyric Parser
struct KOnLyricLine: Identifiable, Equatable {
    let id = UUID()
    let timeSeconds: TimeInterval
    let text: String
    let translation: String?
}

enum KOnLyricParser {
    static func parse(lrc: String, translatedLrc: String? = nil) -> [KOnLyricLine] {
        let primary = parseRaw(lrc)
        guard let trans = translatedLrc, !trans.isEmpty else {
            return primary.map { KOnLyricLine(timeSeconds: $0.0, text: $0.1, translation: nil) }
        }
        let transPairs = parseRaw(trans)
        return primary.map { (t, txt) in
            let match = transPairs.first(where: { abs($0.0 - t) < 0.6 })?.1
            return KOnLyricLine(timeSeconds: t, text: txt, translation: match)
        }
    }

    private static func parseRaw(_ raw: String) -> [(TimeInterval, String)] {
        var result: [(TimeInterval, String)] = []
        let rx = try? NSRegularExpression(pattern: #"\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]"#)
        for line in raw.components(separatedBy: .newlines) {
            let trimmed = line.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty, let rx = rx else { continue }
            let ns = trimmed as NSString
            let matches = rx.matches(in: trimmed, range: NSRange(location: 0, length: ns.length))
            guard let lastMatch = matches.last else { continue }
            let lastEnd = lastMatch.range.location + lastMatch.range.length
            let lyricText = ns.substring(from: lastEnd).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !lyricText.isEmpty else { continue }
            for m in matches {
                let min = Double(ns.substring(with: m.range(at: 1))) ?? 0
                let sec = Double(ns.substring(with: m.range(at: 2))) ?? 0
                var ms: Double = 0
                if m.range(at: 3).location != NSNotFound {
                    let frac = ns.substring(with: m.range(at: 3))
                    ms = (Double(frac) ?? 0) / pow(10.0, Double(frac.count))
                }
                result.append((min * 60.0 + sec + ms, lyricText))
            }
        }
        return result.sorted { $0.0 < $1.0 }
    }
}

// MARK: - 5. Schema-Versioned .httbackup Local Backup Manager
enum KOnLocalBackupManager {
    static let currentSchemaVersion = 2

    static func migrateIfNeeded() {
        let ud = UserDefaults.standard
        let ver = ud.integer(forKey: "htt_schema_version")
        if ver < currentSchemaVersion {
            ud.set(currentSchemaVersion, forKey: "htt_schema_version")
            KOnDiagnostics.shared.log("Backup", "Migrated local schema \(ver) -> \(currentSchemaVersion)")
        }
    }

    static func exportBackupJSON() -> String {
        let ud = UserDefaults.standard
        let keys = [
            "htt_ne_nick", "htt_ne_uid", "htt_selected_character",
            "htt_use_rm500_skin", "htt_music_play_mode", "htt_travel_journal_entries"
        ]
        var dict: [String: Any] = [
            "schemaVersion": currentSchemaVersion,
            "exportedAt": ISO8601DateFormatter().string(from: Date())
        ]
        var prefs: [String: Any] = [:]
        for k in keys {
            if let v = ud.object(forKey: k) { prefs[k] = v }
        }
        dict["prefs"] = prefs
        guard let data = try? JSONSerialization.data(withJSONObject: dict, options: [.prettyPrinted]),
              let str = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return str
    }

    private static let allowedImportKeys: Set<String> = [
        "htt_ne_nick", "htt_ne_uid", "htt_selected_character",
        "htt_use_rm500_skin", "htt_music_play_mode", "htt_travel_journal_entries",
        "htt_nav_voice_lang", "htt_active_voice_pack"
    ]

    @discardableResult
    static func importBackupJSON(_ jsonStr: String) -> Bool {
        guard let data = jsonStr.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let prefs = obj["prefs"] as? [String: Any] else {
            return false
        }
        let ud = UserDefaults.standard
        var imported = 0
        for (k, v) in prefs where allowedImportKeys.contains(k) {
            ud.set(v, forKey: k)
            imported += 1
        }
        ud.set(currentSchemaVersion, forKey: "htt_schema_version")
        KOnDiagnostics.shared.log("Backup", "Imported .httbackup with \(imported) whitelisted keys")
        return imported > 0
    }
}
