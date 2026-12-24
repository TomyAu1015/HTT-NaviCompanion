//
//  KOnGameRoomAudioEngine.swift
//  KOnNaviCompanion
//
//  放课后棋牌室专属音频引擎：
//  1. 轻音少女 (K-ON!) 原声带 BGM 柔和随机轮播，独立于主音乐馆与导航语音，退后台/退出棋牌室优雅暂停释放；
//  2. 高清零延迟 PCM 合成音效 (斗地主炸弹/王炸/飞机/顺子/出牌/叫地主/胜负 + 广东麻将胡了/自摸/碰/杠/摸牌/出牌/流局)；
//  3. 棋牌室全游戏彻底关闭角色人声播报，确保不与 BGM 和音效冲突。
//

import Foundation
import AVFoundation
import UIKit

enum KOnGameRoomSfx: String, CaseIterable {
    case uiClick
    case coin
    // Doudizhu
    case ddzPlay
    case ddzPass
    case ddzBid
    case ddzStraight
    case ddzAirplane
    case ddzBomb
    case ddzRocket
    case ddzWin
    case ddzLose
    // Mahjong
    case mjDraw
    case mjDiscard
    case mjPong
    case mjKong
    case mjHu
    case mjZimo
    case mjDrawGame
    // Rummikub
    case rmkTile
}

final class KOnGameRoomAudioEngine: NSObject, ObservableObject, AVAudioPlayerDelegate {
    static let shared = KOnGameRoomAudioEngine()

    private let kBgmEnabled = "htt_gr_bgm_enabled"
    private let kBgmVolume  = "htt_gr_bgm_volume"
    private let kSfxEnabled = "htt_gr_sfx_enabled"
    private let kSfxVolume  = "htt_gr_sfx_volume"

    @Published var bgmEnabled: Bool {
        didSet {
            UserDefaults.standard.set(bgmEnabled, forKey: kBgmEnabled)
            applyBgmPlaybackState()
        }
    }
    @Published var bgmVolume: Float {
        didSet {
            let clamped = max(0.0, min(1.0, bgmVolume))
            UserDefaults.standard.set(clamped, forKey: kBgmVolume)
            bgmPlayer?.volume = clamped
        }
    }
    @Published var sfxEnabled: Bool {
        didSet { UserDefaults.standard.set(sfxEnabled, forKey: kSfxEnabled) }
    }
    @Published var sfxVolume: Float {
        didSet {
            let clamped = max(0.0, min(1.0, sfxVolume))
            UserDefaults.standard.set(clamped, forKey: kSfxVolume)
        }
    }
    @Published private(set) var currentTrackTitle: String = ""
    @Published private(set) var isInGameRoom: Bool = false

    private var bgmPlayer: AVAudioPlayer?
    private var bgmQueue: [URL] = []
    private var bgmIndex: Int = 0
    private var pausedMainMusicOnEnter: Bool = false
    private var isAppActive: Bool = true

    private var sfxCache: [KOnGameRoomSfx: Data] = [:]
    private var activeSfxPlayers: [AVAudioPlayer] = []
    private let sfxQueue = DispatchQueue(label: "com.kon.gameroom.sfx", qos: .userInteractive)

    override init() {
        let ud = UserDefaults.standard
        self.bgmEnabled = ud.object(forKey: kBgmEnabled) as? Bool ?? true
        let savedBgmVol = ud.object(forKey: kBgmVolume) as? Float ?? 0.38
        self.bgmVolume = max(0.0, min(1.0, savedBgmVol))
        self.sfxEnabled = ud.object(forKey: kSfxEnabled) as? Bool ?? true
        let savedSfxVol = ud.object(forKey: kSfxVolume) as? Float ?? 0.85
        self.sfxVolume = max(0.0, min(1.0, savedSfxVol))
        super.init()
        setupLifecycleObservers()
    }

    private func setupLifecycleObservers() {
        let nc = NotificationCenter.default
        nc.addObserver(self, selector: #selector(handleWillResignActive), name: UIApplication.willResignActiveNotification, object: nil)
        nc.addObserver(self, selector: #selector(handleDidEnterBackground), name: UIApplication.didEnterBackgroundNotification, object: nil)
        nc.addObserver(self, selector: #selector(handleDidBecomeActive), name: UIApplication.didBecomeActiveNotification, object: nil)
        nc.addObserver(self, selector: #selector(handleAudioInterruption(_:)), name: AVAudioSession.interruptionNotification, object: AVAudioSession.sharedInstance())
    }

    @objc private func handleWillResignActive() {
        isAppActive = false
        bgmPlayer?.pause()
    }

    @objc private func handleDidEnterBackground() {
        isAppActive = false
        bgmPlayer?.pause()
    }

    @objc private func handleDidBecomeActive() {
        isAppActive = true
        if isInGameRoom && bgmEnabled {
            resumeOrStartBgm()
        }
    }

    @objc private func handleAudioInterruption(_ notification: Notification) {
        guard let info = notification.userInfo,
              let typeVal = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeVal) else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            if type == .began {
                self.bgmPlayer?.pause()
            } else if type == .ended && self.isInGameRoom && self.bgmEnabled && self.isAppActive {
                self.resumeOrStartBgm()
            }
        }
    }

    // MARK: - Game Room Session Lifecycle

    func enterGameRoom() {
        DispatchQueue.main.async {
            if self.isInGameRoom {
                if self.bgmEnabled && self.isAppActive { self.resumeOrStartBgm() }
                return
            }
            self.isInGameRoom = true
            self.isAppActive = (UIApplication.shared.applicationState == .active)
            AudioSessionCoordinator.shared.setOwnMusicActive(true)

            // Pause main K-ON! music library player cleanly so audio streams never fight
            if KOnMusicManager.shared.isPlaying {
                KOnMusicManager.shared.playOrPause()
                self.pausedMainMusicOnEnter = true
            } else {
                self.pausedMainMusicOnEnter = false
            }

            AudioSessionCoordinator.shared.ensurePlaybackSession()
            self.loadBgmTrackListIfNeeded()
            if self.bgmEnabled && self.isAppActive {
                self.startNextBgmTrack(resetShuffle: self.bgmQueue.isEmpty)
            }
            self.prewarmCoreSfx()
        }
    }

    func exitGameRoom() {
        DispatchQueue.main.async {
            guard self.isInGameRoom || self.bgmPlayer != nil else { return }
            self.isInGameRoom = false
            AudioSessionCoordinator.shared.setOwnMusicActive(KOnMusicManager.shared.isPlaying)
            self.bgmPlayer?.stop()
            self.bgmPlayer?.delegate = nil
            self.bgmPlayer = nil
            self.currentTrackTitle = ""
            self.activeSfxPlayers.forEach { $0.stop() }
            self.activeSfxPlayers.removeAll()
            self.pausedMainMusicOnEnter = false
        }
    }

    func setBgmFromWeb(enabled: Bool, volume: Float) {
        DispatchQueue.main.async {
            self.bgmEnabled = enabled
            self.bgmVolume = max(0.0, min(1.0, volume))
        }
    }

    func nextTrack() {
        DispatchQueue.main.async {
            guard self.isInGameRoom else { return }
            self.loadBgmTrackListIfNeeded()
            self.startNextBgmTrack(resetShuffle: false)
        }
    }

    private func applyBgmPlaybackState() {
        guard isInGameRoom else { return }
        if !bgmEnabled {
            bgmPlayer?.pause()
        } else if isAppActive {
            resumeOrStartBgm()
        }
    }

    private func resumeOrStartBgm() {
        guard isInGameRoom && bgmEnabled && isAppActive else { return }
        AudioSessionCoordinator.shared.ensurePlaybackSession()
        if let p = bgmPlayer {
            p.volume = bgmVolume
            if !p.isPlaying { p.play() }
        } else {
            loadBgmTrackListIfNeeded()
            startNextBgmTrack(resetShuffle: false)
        }
    }

    private func loadBgmTrackListIfNeeded() {
        if !bgmQueue.isEmpty { return }
        var urls: [URL] = []
        if let sub = Bundle.main.urls(forResourcesWithExtension: "m4a", subdirectory: "GameRoomBGM") {
            urls.append(contentsOf: sub)
        }
        if urls.isEmpty, let root = Bundle.main.urls(forResourcesWithExtension: "m4a", subdirectory: nil) {
            urls.append(contentsOf: root.filter { $0.lastPathComponent.hasPrefix("kon_bgm_") })
        }
        if urls.isEmpty, let resDir = Bundle.main.resourceURL?.appendingPathComponent("GameRoomBGM"),
           let items = try? FileManager.default.contentsOfDirectory(at: resDir, includingPropertiesForKeys: nil) {
            urls.append(contentsOf: items.filter { ["m4a", "mp3"].contains($0.pathExtension.lowercased()) })
        }
        bgmQueue = urls.shuffled()
        bgmIndex = 0
    }

    private func startNextBgmTrack(resetShuffle: Bool) {
        guard isInGameRoom && bgmEnabled && isAppActive else { return }
        if resetShuffle || bgmQueue.isEmpty {
            loadBgmTrackListIfNeeded()
        }
        guard !bgmQueue.isEmpty else { return }
        if bgmIndex >= bgmQueue.count {
            bgmQueue.shuffle()
            bgmIndex = 0
        }
        let url = bgmQueue[bgmIndex]
        bgmIndex += 1
        do {
            bgmPlayer?.stop()
            bgmPlayer?.delegate = nil
            let player = try AVAudioPlayer(contentsOf: url)
            player.delegate = self
            player.volume = bgmVolume
            player.numberOfLoops = 0
            player.prepareToPlay()
            player.play()
            bgmPlayer = player
            let num = url.deletingPathExtension().lastPathComponent.replacingOccurrences(of: "kon_bgm_", with: "")
            currentTrackTitle = "K-ON! OST #\(num)"
        } catch {
            print("[GameRoomAudio] BGM play error for \(url.lastPathComponent): \(error)")
        }
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            if player === self.bgmPlayer {
                if self.isInGameRoom && self.bgmEnabled && self.isAppActive {
                    self.startNextBgmTrack(resetShuffle: false)
                }
            } else {
                self.activeSfxPlayers.removeAll { $0 === player || !$0.isPlaying }
            }
        }
    }

    // MARK: - Crisp Zero-Pop Procedural PCM SFX Engine

    private func prewarmCoreSfx() {
        sfxQueue.async { [weak self] in
            guard let self = self else { return }
            let preload: [KOnGameRoomSfx] = [.ddzPlay, .ddzBomb, .ddzRocket, .ddzBid, .ddzWin, .mjDiscard, .mjPong, .mjKong, .mjHu, .mjZimo]
            for s in preload {
                if self.sfxCache[s] == nil {
                    self.sfxCache[s] = Self.synthesizeWav(for: s)
                }
            }
        }
    }

    func playSfx(_ sfx: KOnGameRoomSfx) {
        let dispatchPlay: () -> Void = { [weak self] in
            guard let self = self, self.isInGameRoom, self.sfxEnabled, self.sfxVolume > 0.01 else { return }
            let vol = max(0.0, min(1.0, self.sfxVolume))
            self.sfxQueue.async { [weak self] in
                guard let self = self else { return }
                let wavData: Data
                if let cached = self.sfxCache[sfx] {
                    wavData = cached
                } else {
                    let gen = Self.synthesizeWav(for: sfx)
                    self.sfxCache[sfx] = gen
                    wavData = gen
                }
                DispatchQueue.main.async { [weak self] in
                    guard let self = self, self.isInGameRoom, self.sfxEnabled else { return }
                    do {
                        let p = try AVAudioPlayer(data: wavData, fileTypeHint: AVFileType.wav.rawValue)
                        p.delegate = self
                        p.volume = vol
                        p.prepareToPlay()
                        p.play()
                        self.activeSfxPlayers.removeAll { !$0.isPlaying }
                        if self.activeSfxPlayers.count > 10 {
                            self.activeSfxPlayers.removeFirst().stop()
                        }
                        self.activeSfxPlayers.append(p)
                    } catch {
                        print("[GameRoomAudio] SFX error (\(sfx.rawValue)): \(error)")
                    }
                }
            }
        }
        if Thread.isMainThread {
            dispatchPlay()
        } else {
            DispatchQueue.main.async(execute: dispatchPlay)
        }
    }

    // MARK: - High-Quality PCM WAV Synthesizer (22050 Hz, 16-bit Mono, Smooth Envelopes, Zero Pop)

    private static func synthesizeWav(for sfx: KOnGameRoomSfx) -> Data {
        let sr = 22050
        let duration: Double
        switch sfx {
        case .uiClick: duration = 0.055
        case .ddzPlay, .mjDiscard: duration = 0.095
        case .mjDraw, .rmkTile: duration = 0.08
        case .ddzPass: duration = 0.11
        case .ddzBid: duration = 0.22
        case .mjPong: duration = 0.18
        case .mjKong: duration = 0.30
        case .ddzStraight: duration = 0.32
        case .ddzAirplane: duration = 0.42
        case .coin: duration = 0.38
        case .ddzBomb: duration = 0.56
        case .ddzRocket: duration = 0.72
        case .ddzWin: duration = 0.75
        case .ddzLose: duration = 0.60
        case .mjHu, .mjZimo: duration = 0.85
        case .mjDrawGame: duration = 0.50
        }

        let totalSamples = max(256, Int(Double(sr) * duration))
        var buf = [Double](repeating: 0.0, count: totalSamples)
        var rng: UInt64 = 0x5DEECE66D ^ UInt64(sfx.rawValue.hashValue & 0x7fffffff)
        func nextNoise() -> Double {
            rng = rng &* 6364136223846793005 &+ 1442695040888963407
            return Double(Int64(bitPattern: rng) >> 33) / Double(Int32.max)
        }

        func addTone(f0: Double, f1: Double, start: Double, dur: Double, amp: Double, wave: Int = 0) {
            let s0 = max(0, Int(start * Double(sr)))
            let len = max(1, Int(dur * Double(sr)))
            let s1 = min(totalSamples, s0 + len)
            var phase = 0.0
            let atk = max(1.0, min(Double(len) * 0.12, 0.008 * Double(sr)))
            for i in s0..<s1 {
                let local = Double(i - s0)
                let u = local / Double(len)
                let freq = f0 * pow(max(1.0, f1 / max(1.0, f0)), u)
                phase += (2.0 * Double.pi * freq) / Double(sr)
                let raw: Double
                switch wave {
                case 1: // triangle
                    raw = (2.0 / Double.pi) * asin(sin(phase))
                case 2: // soft saw
                    let p = (phase / (2.0 * Double.pi)).truncatingRemainder(dividingBy: 1.0)
                    raw = 2.0 * p - 1.0
                case 3: // bell/FM overtone
                    raw = sin(phase) * 0.7 + sin(phase * 2.756) * 0.3
                default: // sine
                    raw = sin(phase)
                }
                let envAtk = min(1.0, local / atk)
                let envDec = exp(-3.8 * u) * (1.0 - pow(u, 6.0))
                buf[i] += raw * amp * envAtk * envDec
            }
        }

        func addNoise(start: Double, dur: Double, amp: Double, lpAlpha: Double = 0.35) {
            let s0 = max(0, Int(start * Double(sr)))
            let len = max(1, Int(dur * Double(sr)))
            let s1 = min(totalSamples, s0 + len)
            var lp = 0.0
            let atk = max(1.0, 0.004 * Double(sr))
            for i in s0..<s1 {
                let local = Double(i - s0)
                let u = local / Double(len)
                let n = nextNoise()
                lp = lp + lpAlpha * (n - lp)
                let env = min(1.0, local / atk) * exp(-4.8 * u)
                buf[i] += lp * amp * env
            }
        }

        switch sfx {
        case .uiClick:
            addTone(f0: 660, f1: 980, start: 0, dur: 0.048, amp: 0.36, wave: 1)
        case .coin:
            addTone(f0: 1318.5, f1: 1318.5, start: 0.00, dur: 0.14, amp: 0.42, wave: 0)
            addTone(f0: 1760.0, f1: 1760.0, start: 0.08, dur: 0.18, amp: 0.45, wave: 0)
            addTone(f0: 2093.0, f1: 2093.0, start: 0.16, dur: 0.20, amp: 0.40, wave: 1)
        case .ddzPlay:
            // Crisp poker card snap
            addNoise(start: 0.0, dur: 0.065, amp: 0.55, lpAlpha: 0.55)
            addTone(f0: 420, f1: 180, start: 0.0, dur: 0.055, amp: 0.32, wave: 1)
        case .ddzPass:
            addTone(f0: 330, f1: 210, start: 0.0, dur: 0.09, amp: 0.34, wave: 0)
        case .ddzBid:
            addTone(f0: 784, f1: 784, start: 0.0, dur: 0.10, amp: 0.42, wave: 1)
            addTone(f0: 1046.5, f1: 1046.5, start: 0.08, dur: 0.13, amp: 0.46, wave: 1)
        case .ddzStraight:
            let notes = [523.25, 659.25, 783.99, 1046.5]
            for (idx, f) in notes.enumerated() {
                addTone(f0: f, f1: f * 1.01, start: Double(idx) * 0.055, dur: 0.14, amp: 0.38, wave: 1)
            }
        case .ddzAirplane:
            addNoise(start: 0.0, dur: 0.28, amp: 0.30, lpAlpha: 0.28)
            let notes = [587.33, 739.99, 880.0, 1174.66, 1479.98]
            for (idx, f) in notes.enumerated() {
                addTone(f0: f, f1: f * 1.03, start: Double(idx) * 0.055, dur: 0.16, amp: 0.38, wave: 1)
            }
        case .ddzBomb:
            // Deep punchy explosion impact + shockwave noise
            addTone(f0: 185, f1: 34, start: 0.0, dur: 0.48, amp: 0.78, wave: 0)
            addTone(f0: 110, f1: 28, start: 0.01, dur: 0.50, amp: 0.55, wave: 2)
            addNoise(start: 0.0, dur: 0.46, amp: 0.72, lpAlpha: 0.24)
            addNoise(start: 0.0, dur: 0.14, amp: 0.55, lpAlpha: 0.72)
        case .ddzRocket:
            // Rocket whistle launch -> massive dual-stage boom
            addTone(f0: 320, f1: 1580, start: 0.0, dur: 0.22, amp: 0.40, wave: 0)
            addNoise(start: 0.0, dur: 0.20, amp: 0.28, lpAlpha: 0.65)
            addTone(f0: 210, f1: 30, start: 0.20, dur: 0.50, amp: 0.85, wave: 0)
            addTone(f0: 120, f1: 26, start: 0.21, dur: 0.48, amp: 0.58, wave: 2)
            addNoise(start: 0.20, dur: 0.48, amp: 0.80, lpAlpha: 0.22)
        case .ddzWin:
            let notes = [523.25, 659.25, 783.99, 1046.5, 1318.5]
            for (idx, f) in notes.enumerated() {
                addTone(f0: f, f1: f, start: Double(idx) * 0.085, dur: 0.34, amp: 0.42, wave: 1)
                addTone(f0: f * 0.5, f1: f * 0.5, start: Double(idx) * 0.085, dur: 0.30, amp: 0.22, wave: 0)
            }
        case .ddzLose:
            let notes = [392.0, 369.99, 349.23, 293.66]
            for (idx, f) in notes.enumerated() {
                addTone(f0: f, f1: f * 0.96, start: Double(idx) * 0.11, dur: 0.24, amp: 0.38, wave: 1)
            }
        case .mjDraw:
            addNoise(start: 0.0, dur: 0.04, amp: 0.35, lpAlpha: 0.65)
            addTone(f0: 1650, f1: 1120, start: 0.0, dur: 0.05, amp: 0.26, wave: 1)
        case .mjDiscard:
            // Crisp authentic mahjong tile clack on table
            addNoise(start: 0.0, dur: 0.045, amp: 0.50, lpAlpha: 0.70)
            addTone(f0: 1480, f1: 920, start: 0.0, dur: 0.055, amp: 0.38, wave: 3)
            addTone(f0: 540, f1: 260, start: 0.0, dur: 0.05, amp: 0.32, wave: 0)
        case .mjPong:
            // Heavy double ivory tile clack
            addNoise(start: 0.0, dur: 0.04, amp: 0.55, lpAlpha: 0.72)
            addTone(f0: 1560, f1: 1020, start: 0.0, dur: 0.06, amp: 0.44, wave: 3)
            addNoise(start: 0.065, dur: 0.05, amp: 0.62, lpAlpha: 0.68)
            addTone(f0: 1780, f1: 1180, start: 0.065, dur: 0.085, amp: 0.48, wave: 3)
        case .mjKong:
            // Triple clack + rising festive brass chime
            addTone(f0: 1480, f1: 1020, start: 0.0, dur: 0.055, amp: 0.40, wave: 3)
            addTone(f0: 1680, f1: 1140, start: 0.055, dur: 0.055, amp: 0.44, wave: 3)
            addTone(f0: 783.99, f1: 783.99, start: 0.10, dur: 0.16, amp: 0.42, wave: 1)
            addTone(f0: 1174.66, f1: 1174.66, start: 0.16, dur: 0.14, amp: 0.44, wave: 1)
        case .mjHu, .mjZimo:
            // Festive celebratory Hu chord + golden gong/bell shimmer
            addTone(f0: 261.63, f1: 256.0, start: 0.0, dur: 0.72, amp: 0.38, wave: 3)
            addNoise(start: 0.0, dur: 0.12, amp: 0.30, lpAlpha: 0.45)
            let chord = sfx == .mjZimo ? [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98] : [523.25, 659.25, 783.99, 1046.5, 1318.5]
            for (idx, f) in chord.enumerated() {
                addTone(f0: f, f1: f, start: 0.03 + Double(idx) * 0.065, dur: 0.44, amp: 0.36, wave: 3)
            }
        case .mjDrawGame:
            addTone(f0: 659.25, f1: 640.0, start: 0.0, dur: 0.18, amp: 0.36, wave: 0)
            addTone(f0: 523.25, f1: 510.0, start: 0.14, dur: 0.18, amp: 0.34, wave: 0)
            addTone(f0: 440.0, f1: 420.0, start: 0.28, dur: 0.22, amp: 0.32, wave: 0)
        case .rmkTile:
            addNoise(start: 0.0, dur: 0.035, amp: 0.42, lpAlpha: 0.72)
            addTone(f0: 1920, f1: 1280, start: 0.0, dur: 0.048, amp: 0.34, wave: 3)
        }

        // Soft limiter + fade edges -> 16-bit PCM WAV
        let dataSize = totalSamples * 2
        var wav = Data(capacity: 44 + dataSize)
        func appendStr(_ s: String) { wav.append(contentsOf: s.utf8) }
        func appendU32(_ v: UInt32) { var le = v.littleEndian; wav.append(Data(bytes: &le, count: 4)) }
        func appendU16(_ v: UInt16) { var le = v.littleEndian; wav.append(Data(bytes: &le, count: 2)) }

        appendStr("RIFF")
        appendU32(UInt32(36 + dataSize))
        appendStr("WAVE")
        appendStr("fmt ")
        appendU32(16)
        appendU16(1) // PCM
        appendU16(1) // mono
        appendU32(UInt32(sr))
        appendU32(UInt32(sr * 2))
        appendU16(2)
        appendU16(16)
        appendStr("data")
        appendU32(UInt32(dataSize))

        for i in 0..<totalSamples {
            var v = tanh(buf[i])
            if i < 32 { v *= Double(i) / 32.0 }
            if i > totalSamples - 64 { v *= Double(totalSamples - 1 - i) / 64.0 }
            let clamped = max(-1.0, min(1.0, v))
            var s = Int16(clamped * 32700.0).littleEndian
            wav.append(Data(bytes: &s, count: 2))
        }
        return wav
    }
}
