//
//  KOnVoiceStitcher.swift
//  KOnNaviCompanion
//
//  Plan 2 Seamless Offline Atomic Voice Stitcher (Mandarin zh / Cantonese yue)
//  Plays studio-mastered cloned K-ON! character MP3 atoms gaplessly via AVQueuePlayer
//  with zero on-device TTS noise and AudioSessionCoordinator ducking.
//

import Foundation
import AVFoundation

enum KOnVoiceLang: String {
    case mandarin = "zh"
    case cantonese = "yue"
}

enum KOnVoiceChar: String {
    case yui, mio, ritsu, mugi, azusa
}

final class KOnVoiceStitcher {
    static let shared = KOnVoiceStitcher()
    private var queuePlayer: AVQueuePlayer? = nil
    private var endObserver: NSObjectProtocol? = nil

    private init() {}

    /// Base directory where HTT_Cloned_VoicePack_ZH_YUE is unpacked (Documents/ClonedVoices or Bundle/ClonedVoices)
    private func resolveAtomURL(lang: KOnVoiceLang, char: KOnVoiceChar, key: String) -> URL? {
        let rel = "\(lang.rawValue)/\(char.rawValue)/\(key).mp3"
        if let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            let docFile = docs.appendingPathComponent("ClonedVoices/\(rel)")
            if FileManager.default.fileExists(atPath: docFile.path) { return docFile }
        }
        if let bundleURL = Bundle.main.resourceURL?.appendingPathComponent("ClonedVoices/\(rel)"),
           FileManager.default.fileExists(atPath: bundleURL.path) {
            return bundleURL
        }
        return nil
    }

    func hasClonedVoicePack(lang: KOnVoiceLang, char: KOnVoiceChar) -> Bool {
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

    /// Seamlessly stitches [prefix_ahead, dist_XXX, maneuverKey] using AVQueuePlayer.
    /// Returns true if cloned atoms existed and playback started; false to fall back to existing voice.
    @discardableResult
    func speakNavigation(lang: KOnVoiceLang, char: KOnVoiceChar, distanceMeters: Int, maneuverKey: String) -> Bool {
        var keys: [String] = []
        if let dKey = distanceAtomKey(for: distanceMeters) {
            keys.append("prefix_ahead")
            keys.append(dKey)
        }
        keys.append(maneuverKey)
        return playSequence(lang: lang, char: char, keys: keys)
    }

    @discardableResult
    func playSequence(lang: KOnVoiceLang, char: KOnVoiceChar, keys: [String]) -> Bool {
        let urls = keys.compactMap { resolveAtomURL(lang: lang, char: char, key: $0) }
        guard urls.count == keys.count, !urls.isEmpty else { return false }

        DispatchQueue.main.async {
            self.stop()
            AudioSessionCoordinator.shared.acquireDuck(reason: "cloned_voice_stitch")
            let items = urls.map { AVPlayerItem(url: $0) }
            let qp = AVQueuePlayer(items: items)
            self.queuePlayer = qp
            if let lastItem = items.last {
                self.endObserver = NotificationCenter.default.addObserver(
                    forName: .AVPlayerItemDidPlayToEndTime,
                    object: lastItem,
                    queue: .main
                ) { [weak self] _ in
                    self?.stop()
                }
            }
            qp.play()
        }
        return true
    }

    func stop() {
        if let obs = endObserver {
            NotificationCenter.default.removeObserver(obs)
            endObserver = nil
        }
        queuePlayer?.pause()
        queuePlayer?.removeAllItems()
        queuePlayer = nil
        AudioSessionCoordinator.shared.releaseDuck(reason: "cloned_voice_stitch")
    }
}
