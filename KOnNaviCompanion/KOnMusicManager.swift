//
//  KOnMusicManager.swift
//  KOnNaviCompanion
//
//  放课后茶会专属轻音音乐库 (K-ON! Music Library Engine & UI)
//  独立于导航语音系统的专属轻音音乐播放器，支持本地扫描、文件导入、自动避让导航语音 (Auto-Ducking)
//

import Foundation
import AVFoundation
import SwiftUI
import Combine
import UniformTypeIdentifiers
import MediaPlayer
import CoreImage
import CommonCrypto
import WebKit

// MARK: - HTT Theme Colors
private let httCrimson = Color(red: 0.65, green: 0.12, blue: 0.18)
private let httGold = Color(red: 0.88, green: 0.72, blue: 0.38)
private let httCream = Color(red: 0.98, green: 0.95, blue: 0.88)
private let httDarkPanel = Color(red: 0.12, green: 0.12, blue: 0.14)

// MARK: - Music Categories
enum MusicCategoryFilter: String, CaseIterable, Identifiable {
    case all = "全部"
    case imported = "我导入"
    case youtube = "YT歌单"
    case netease = "网易云"
    case kugou = "酷狗"
    case ready = "已就绪"
    
    var id: String { rawValue }
}

// MARK: - Playback Mode
enum MusicPlayMode: String, CaseIterable {
    case loopAll = "列表循环"
    case loopSingle = "单曲循环"
    case shuffle = "随机播放"
    
    var iconName: String {
        switch self {
        case .loopAll: return "repeat"
        case .loopSingle: return "repeat.1"
        case .shuffle: return "shuffle"
        }
    }
    
    var shortLabel: String {
        switch self {
        case .loopAll: return "列表"
        case .loopSingle: return "单曲"
        case .shuffle: return "随机"
        }
    }
}

// MARK: - K-ON! Song Item Model
struct KOnSongItem: Identifiable, Equatable, Hashable {
    let id: UUID
    var trackNumber: Int
    var title: String
    var titleRomaji: String
    var artist: String
    var album: String
    var category: MusicCategoryFilter
    var vocalistChar: String
    var durationFormatted: String
    var approxDurationSeconds: Double
    var fileURL: URL?
    var isCustomImport: Bool
    var encryptedDataBlock: Data?
    var encryptedContainerURL: URL? = nil
    var encryptedOffset: UInt64? = nil
    var encryptedLength: Int? = nil
    var youtubeVideoId: String? = nil
    var neteaseSongId: String? = nil
    var kugouHash: String? = nil
    var kugouAlbumId: String? = nil
    
    var isAvailable: Bool {
        fileURL != nil ||
        encryptedDataBlock != nil ||
        (encryptedContainerURL != nil && encryptedOffset != nil && (encryptedLength ?? 0) > 0) ||
        youtubeVideoId != nil || neteaseSongId != nil || kugouHash != nil
    }
    
    init(
        id: UUID = UUID(),
        trackNumber: Int,
        title: String,
        titleRomaji: String,
        artist: String,
        album: String,
        category: MusicCategoryFilter,
        vocalistChar: String,
        durationFormatted: String,
        approxDurationSeconds: Double = 240,
        fileURL: URL? = nil,
        isCustomImport: Bool = false,
        encryptedDataBlock: Data? = nil
    ) {
        self.id = id
        self.trackNumber = trackNumber
        self.title = title
        self.titleRomaji = titleRomaji
        self.artist = artist
        self.album = album
        self.category = category
        self.vocalistChar = vocalistChar
        self.durationFormatted = durationFormatted
        self.approxDurationSeconds = approxDurationSeconds
        self.fileURL = fileURL
        self.isCustomImport = isCustomImport
        self.encryptedDataBlock = encryptedDataBlock
    }
}

// MARK: - Dedicated K-ON! Music Player Manager
class KOnMusicManager: NSObject, ObservableObject, AVAudioPlayerDelegate {
    static let shared = KOnMusicManager()
    
    // Published UI states
    @Published var playlist: [KOnSongItem] = []
    @Published var currentSong: KOnSongItem? = nil
    @Published var isPlaying: Bool = false {
        didSet {
            AudioSessionCoordinator.shared.setOwnMusicActive(isPlaying || KOnGameRoomAudioEngine.shared.isInGameRoom)
        }
    }
    @Published var currentTime: TimeInterval = 0.0
    @Published var duration: TimeInterval = 0.0
    @Published var progress: Double = 0.0
    @Published var volume: Float = 0.85
    @Published var playMode: MusicPlayMode = {
        let raw = UserDefaults.standard.string(forKey: "htt_music_play_mode") ?? ""
        return MusicPlayMode.allCases.first(where: { $0.rawValue == raw }) ?? .loopAll
    }() {
        didSet { UserDefaults.standard.set(playMode.rawValue, forKey: "htt_music_play_mode") }
    }
    @Published var autoDuckEnabled: Bool = true
    @Published var showMusicSheet: Bool = false
    @Published var showDocumentPicker: Bool = false
    @Published var searchKeyword: String = ""
    @Published var selectedCategory: MusicCategoryFilter = {
        let raw = UserDefaults.standard.string(forKey: "htt_music_selected_category") ?? ""
        return MusicCategoryFilter.allCases.first(where: { $0.rawValue == raw }) ?? .all
    }() {
        didSet { UserDefaults.standard.set(selectedCategory.rawValue, forKey: "htt_music_selected_category") }
    }
    @Published var discRotationDegrees: Double = 0.0
    @Published var libraryStatusMessage: String = ""
    @Published var apiHealthSummary: String = ""
    @Published var isCheckingApiHealth: Bool = false
    private var lastFallbackSongId: UUID? = nil
    
    // Internal audio engine
    private var audioPlayer: AVAudioPlayer?
    private var streamPlayer: AVPlayer?
    private var streamEndObserver: NSObjectProtocol?
    private var streamFailObserver: NSObjectProtocol?
    private var streamStatusObservation: NSKeyValueObservation?
    private var activeYTLoader: KOnYTResourceLoader?
    private var ytRetryInFlightForSongId: UUID? = nil
    @Published var onlineInputText: String = ""
    @Published var isFetchingOnline: Bool = false
    @Published var isSearchPaginationActive: Bool = false
    @Published var searchResultPage: Int = 0
    let searchPageSize: Int = 15
    @Published var neteaseCookie: String = UserDefaults.standard.string(forKey: "htt_ne_cookie") ?? ""
    @Published var neteaseNickname: String = UserDefaults.standard.string(forKey: "htt_ne_nick") ?? ""
    @Published var neteaseUserId: String = UserDefaults.standard.string(forKey: "htt_ne_uid") ?? ""
    @Published var neteaseUserPlaylists: [(id: String, name: String)] = []
    @Published var ytCookie: String = UserDefaults.standard.string(forKey: "htt_yt_cookie") ?? ""
    @Published var ytSapisid: String = UserDefaults.standard.string(forKey: "htt_yt_sapisid") ?? ""
    @Published var ytUserPlaylists: [(id: String, name: String)] = []
    @Published var kugouCookie: String = UserDefaults.standard.string(forKey: "htt_kg_cookie") ?? ""
    @Published var kugouUserPlaylists: [(id: String, name: String)] = []
    @Published var showNeteaseLoginSheet: Bool = false
    @Published var showYouTubeLoginSheet: Bool = false
    @Published var showKugouLoginSheet: Bool = false
    private var playbackTimer: Timer? = nil
    private var rotationTimer: Timer? = nil
    private var isDucked: Bool = false
    private var baseVolume: Float = 0.85
    private var wasPlayingBeforeInterruption: Bool = false
    
    private var backgroundTaskID: UIBackgroundTaskIdentifier = .invalid

    override init() {
        super.init()
        self.playlist = KOnMusicManager.canonicalKOnSongs
        if let first = self.playlist.first {
            self.currentSong = first
            self.duration = first.approxDurationSeconds
        }
        KOnLocalBackupManager.migrateIfNeeded()
        AudioSessionCoordinator.shared.ensurePlaybackSession()
        setupAudioSession()
        setupAudioInterruptionAndRouteObservers()
        setupRemoteCommandCenter()
        self.loadCachedOnlinePlaylists()
        self.restoreLastSelectedSong()
        if !self.neteaseUserId.isEmpty && !self.neteaseCookie.isEmpty {
            self.fetchMyNeteasePlaylists()
        }
        if !self.ytSapisid.isEmpty && !self.ytCookie.isEmpty {
            self.fetchMyYouTubePlaylists()
        }
        if !self.kugouCookie.isEmpty {
            self.fetchMyKugouPlaylists()
        }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            self?.setupAndScanLibrary()
        }
        startRotationLoop()
    }

    private func saveCachedOnlinePlaylists() {
        let neArr = neteaseUserPlaylists.map { ["id": $0.id, "name": $0.name] }
        let ytArr = ytUserPlaylists.map { ["id": $0.id, "name": $0.name] }
        UserDefaults.standard.set(neArr, forKey: "htt_ne_playlists_cache")
        UserDefaults.standard.set(ytArr, forKey: "htt_yt_playlists_cache")
    }

    private func loadCachedOnlinePlaylists() {
        if let neArr = UserDefaults.standard.array(forKey: "htt_ne_playlists_cache") as? [[String: String]] {
            self.neteaseUserPlaylists = neArr.compactMap { d in
                guard let id = d["id"], let name = d["name"] else { return nil }
                return (id: id, name: name)
            }
        }
        if let ytArr = UserDefaults.standard.array(forKey: "htt_yt_playlists_cache") as? [[String: String]] {
            self.ytUserPlaylists = ytArr.compactMap { d in
                guard let id = d["id"], let name = d["name"] else { return nil }
                return (id: id, name: name)
            }
        }
        if let neTracks = UserDefaults.standard.array(forKey: "htt_ne_last_tracks") as? [[String: Any]] {
            for (idx, item) in neTracks.enumerated() {
                guard let sid = item["id"] as? String,
                      let title = item["title"] as? String else { continue }
                let artist = item["artist"] as? String ?? "网易云音乐"
                let album = item["album"] as? String ?? "网易云歌单"
                let durFmt = item["durFmt"] as? String ?? "--:--"
                let durSec = item["durSec"] as? Double ?? 210
                var s = KOnSongItem(trackNumber: idx + 1, title: title, titleRomaji: title, artist: artist, album: album, category: .netease, vocalistChar: "网易云", durationFormatted: durFmt, approxDurationSeconds: durSec, fileURL: nil, isCustomImport: false, encryptedDataBlock: nil)
                s.neteaseSongId = sid
                self.playlist.append(s)
            }
        }
        if let ytTracks = UserDefaults.standard.array(forKey: "htt_yt_last_tracks") as? [[String: Any]] {
            for (idx, item) in ytTracks.enumerated() {
                guard let vid = item["id"] as? String,
                      let title = item["title"] as? String else { continue }
                let artist = item["artist"] as? String ?? "YouTube Music"
                let album = item["album"] as? String ?? "YT 歌单"
                let durFmt = item["durFmt"] as? String ?? "--:--"
                let durSec = item["durSec"] as? Double ?? 210
                var s = KOnSongItem(trackNumber: idx + 1, title: title, titleRomaji: title, artist: artist, album: album, category: .youtube, vocalistChar: "YTM", durationFormatted: durFmt, approxDurationSeconds: durSec, fileURL: nil, isCustomImport: false, encryptedDataBlock: nil)
                s.youtubeVideoId = vid
                self.playlist.append(s)
            }
        }
        if let kgTracks = UserDefaults.standard.array(forKey: "htt_kg_last_tracks") as? [[String: Any]] {
            for (idx, item) in kgTracks.enumerated() {
                guard let khash = item["id"] as? String,
                      let title = item["title"] as? String else { continue }
                let artist = item["artist"] as? String ?? "酷狗音乐"
                let album = item["album"] as? String ?? "酷狗搜索"
                let durFmt = item["durFmt"] as? String ?? "--:--"
                let durSec = item["durSec"] as? Double ?? 210
                let aid = item["albumId"] as? String ?? ""
                var s = KOnSongItem(trackNumber: idx + 1, title: title, titleRomaji: title, artist: artist, album: album, category: .kugou, vocalistChar: "酷狗", durationFormatted: durFmt, approxDurationSeconds: durSec, fileURL: nil, isCustomImport: false, encryptedDataBlock: nil)
                s.kugouHash = khash
                s.kugouAlbumId = aid
                self.playlist.append(s)
            }
        }
    }

    private func saveCachedTracks(for category: MusicCategoryFilter) {
        let key: String
        if category == .netease { key = "htt_ne_last_tracks" }
        else if category == .kugou { key = "htt_kg_last_tracks" }
        else { key = "htt_yt_last_tracks" }
        let items: [[String: Any]] = self.playlist.filter { $0.category == category }.compactMap { s in
            let oid: String?
            if category == .netease { oid = s.neteaseSongId }
            else if category == .kugou { oid = s.kugouHash }
            else { oid = s.youtubeVideoId }
            guard let id = oid else { return nil }
            return [
                "id": id,
                "albumId": s.kugouAlbumId ?? "",
                "title": s.title,
                "artist": s.artist,
                "album": s.album,
                "durFmt": s.durationFormatted,
                "durSec": s.approxDurationSeconds
            ]
        }
        UserDefaults.standard.set(items, forKey: key)
    }
    
    // MARK: - Audio Session Configuration (Pure A2DP Stereo Playback - Never drops Bluetooth headphones on Notification!)
    private func setupAudioSession() {
        AudioSessionCoordinator.shared.ensurePlaybackSession()
    }
    
    private func setupAudioInterruptionAndRouteObservers() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification,
            object: AVAudioSession.sharedInstance()
        )
    }
    
    @objc private func handleAudioInterruption(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let typeValue = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeValue) else { return }
        
        if type == .began {
            AudioSessionCoordinator.shared.invalidateCachedCategory()
            DispatchQueue.main.async {
                self.wasPlayingBeforeInterruption = self.isPlaying
                if self.isPlaying {
                    self.audioPlayer?.pause()
                    self.streamPlayer?.pause()
                    self.isPlaying = false
                    self.playbackTimer?.invalidate()
                    self.libraryStatusMessage = "已暂停播放"
                    self.updateNowPlayingInfo()
                }
            }
        } else if type == .ended {
            AudioSessionCoordinator.shared.invalidateCachedCategory()
            let optVal = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            let options = AVAudioSession.InterruptionOptions(rawValue: optVal)
            DispatchQueue.main.async {
                if self.wasPlayingBeforeInterruption && (options.contains(.shouldResume) || options.isEmpty) {
                    self.wasPlayingBeforeInterruption = false
                    AudioSessionCoordinator.shared.ensurePlaybackSession()
                    var resumed = false
                    if let player = self.audioPlayer {
                        if !player.isPlaying { player.play() }
                        resumed = true
                    } else if let sp = self.streamPlayer {
                        sp.play()
                        resumed = true
                    }
                    if resumed {
                        self.isPlaying = true
                        self.startProgressTimer()
                        self.libraryStatusMessage = "正在播放: \(self.currentSong?.title ?? "")"
                        self.updateNowPlayingInfo()
                    }
                } else {
                    self.wasPlayingBeforeInterruption = false
                }
            }
        }
    }
    
    @objc private func handleAudioRouteChange(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let reasonValue = userInfo[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: reasonValue) else { return }
        
        if reason == .oldDeviceUnavailable {
            DispatchQueue.main.async {
                if self.isPlaying {
                    self.audioPlayer?.pause()
                    self.streamPlayer?.pause()
                    self.isPlaying = false
                    self.playbackTimer?.invalidate()
                    self.libraryStatusMessage = "已暂停播放"
                    self.updateNowPlayingInfo()
                }
            }
            return
        }
        
        // When an external notification banner finishes or route reconfigures, keep A2DP stream alive
        if reason == .categoryChange || reason == .override || reason == .wakeFromSleep {
            DispatchQueue.main.async {
                self.resumeIfNeededAfterSessionChange()
            }
        }
    }

    func resumeIfNeededAfterSessionChange() {
        guard self.isPlaying else { return }
        AudioSessionCoordinator.shared.ensurePlaybackSession()
        if let player = self.audioPlayer, !player.isPlaying {
            player.play()
        }
        if let sp = self.streamPlayer, sp.timeControlStatus == .paused {
            sp.play()
        }
        self.updateNowPlayingInfo()
    }

    // MARK: - Lock Screen & Control Center Integration (锁屏/控制中心媒体控制 & 彻底杜绝后台被杀)
    private func setupRemoteCommandCenter() {
        DispatchQueue.main.async { UIApplication.shared.beginReceivingRemoteControlEvents() }
        let commandCenter = MPRemoteCommandCenter.shared()
        commandCenter.playCommand.isEnabled = true
        commandCenter.playCommand.addTarget { [weak self] _ in
            if let self = self, !self.isPlaying {
                self.playOrPause()
                return .success
            }
            return .commandFailed
        }
        commandCenter.pauseCommand.isEnabled = true
        commandCenter.pauseCommand.addTarget { [weak self] _ in
            if let self = self, self.isPlaying {
                self.playOrPause()
                return .success
            }
            return .commandFailed
        }
        commandCenter.togglePlayPauseCommand.isEnabled = true
        commandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
            self?.playOrPause()
            return .success
        }
        commandCenter.nextTrackCommand.isEnabled = true
        commandCenter.nextTrackCommand.addTarget { [weak self] _ in
            self?.nextTrack()
            return .success
        }
        commandCenter.previousTrackCommand.isEnabled = true
        commandCenter.previousTrackCommand.addTarget { [weak self] _ in
            self?.previousTrack()
            return .success
        }
        commandCenter.changePlaybackPositionCommand.isEnabled = true
        commandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
            if let posEvent = event as? MPChangePlaybackPositionCommandEvent, let self = self, self.duration > 0 {
                self.seek(to: posEvent.positionTime / self.duration)
                return .success
            }
            return .commandFailed
        }
    }

    func updateNowPlayingInfo() {
        guard let song = currentSong else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: song.title,
            MPMediaItemPropertyArtist: song.artist,
            MPMediaItemPropertyAlbumTitle: song.album,
            MPMediaItemPropertyPlaybackDuration: duration > 0 ? duration : song.approxDurationSeconds,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: currentTime,
            MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? 1.0 : 0.0
        ]
        if let appIcon = UIImage(named: "AppIcon60x60@2x") ?? UIImage(named: "AppIcon") {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: appIcon.size) { _ in appIcon }
        }
        if isPlaying {
            let session = AVAudioSession.sharedInstance()
            if !session.categoryOptions.isEmpty || session.category != .playback {
                try? session.setCategory(.playback, mode: .default, options: [])
                try? session.setActive(true)
            }
            DispatchQueue.main.async { UIApplication.shared.beginReceivingRemoteControlEvents() }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    func beginBackgroundKeepAlive() {
        if backgroundTaskID == .invalid {
            backgroundTaskID = UIApplication.shared.beginBackgroundTask(withName: "KOnMusicBackgroundPlayback") { [weak self] in
                self?.endBackgroundKeepAlive()
            }
        }
    }
    
    func endBackgroundKeepAlive() {
        if backgroundTaskID != .invalid {
            UIApplication.shared.endBackgroundTask(backgroundTaskID)
            backgroundTaskID = .invalid
        }
    }
    
    // MARK: - Built-in Canonical K-ON! Discography Index
    private static let canonicalKOnSongs: [KOnSongItem] = [
        // 1. OP & ED
        KOnSongItem(trackNumber: 1, title: "Cagayake! GIRLS", titleRomaji: "Cagayake! GIRLS", artist: "放课后茶会 / 平泽唯", album: "K-ON! 1st Season OP", category: .all, vocalistChar: "平泽唯", durationFormatted: "04:10", approxDurationSeconds: 250),
        KOnSongItem(trackNumber: 2, title: "Don't say \"lazy\"", titleRomaji: "Don't say lazy", artist: "放课后茶会 / 秋山澪", album: "K-ON! 1st Season ED", category: .all, vocalistChar: "秋山澪", durationFormatted: "04:24", approxDurationSeconds: 264),
        KOnSongItem(trackNumber: 3, title: "GO! GO! MANIAC", titleRomaji: "GO! GO! MANIAC", artist: "放课后茶会 / 平泽唯", album: "K-ON!! 2nd Season OP1", category: .all, vocalistChar: "平泽唯", durationFormatted: "04:11", approxDurationSeconds: 251),
        KOnSongItem(trackNumber: 4, title: "Listen!!", titleRomaji: "Listen!!", artist: "放课后茶会 / 秋山澪", album: "K-ON!! 2nd Season ED1", category: .all, vocalistChar: "秋山澪", durationFormatted: "03:47", approxDurationSeconds: 227),
        KOnSongItem(trackNumber: 5, title: "Utauyo!!MIRACLE", titleRomaji: "Utauyo!! MIRACLE", artist: "放课后茶会 / 平泽唯", album: "K-ON!! 2nd Season OP2", category: .all, vocalistChar: "平泽唯", durationFormatted: "04:02", approxDurationSeconds: 242),
        KOnSongItem(trackNumber: 6, title: "NO,Thank You!", titleRomaji: "NO, Thank You!", artist: "放课后茶会 / 秋山澪", album: "K-ON!! 2nd Season ED2", category: .all, vocalistChar: "秋山澪", durationFormatted: "04:17", approxDurationSeconds: 257),
        KOnSongItem(trackNumber: 7, title: "Singing!", titleRomaji: "Singing!", artist: "放课后茶会 / 秋山澪", album: "K-ON! 电影版 ED", category: .all, vocalistChar: "秋山澪", durationFormatted: "03:54", approxDurationSeconds: 234),
        KOnSongItem(trackNumber: 8, title: "Unmei♪wa♪Endless!", titleRomaji: "Unmei wa Endless!", artist: "放课后茶会 / 平泽唯", album: "K-ON! 电影版 OP", category: .all, vocalistChar: "平泽唯", durationFormatted: "03:52", approxDurationSeconds: 232),
        
        // 2. Insert Songs (剧中歌)
        KOnSongItem(trackNumber: 9, title: "ふわふわ時間 (Fuwa Fuwa Time)", titleRomaji: "Fuwa Fuwa Time", artist: "放课后茶会 / 秋山澪·平泽唯", album: "放课后茶会 经典舞台曲", category: .all, vocalistChar: "放课后茶会", durationFormatted: "03:59", approxDurationSeconds: 239),
        KOnSongItem(trackNumber: 10, title: "わたしの恋はホッチキス (My Love is a Stapler)", titleRomaji: "Watashi no Koi wa Hotchkiss", artist: "放课后茶会 / 平泽唯·秋山澪", album: "放课后茶会 I", category: .all, vocalistChar: "平泽唯·秋山澪", durationFormatted: "04:24", approxDurationSeconds: 264),
        KOnSongItem(trackNumber: 11, title: "ふでペン 〜ボールペン〜", titleRomaji: "Fude Pen ~Ballpoint Pen~", artist: "放课后茶会 / 秋山澪·平泽唯", album: "放课后茶会 I", category: .all, vocalistChar: "秋山澪", durationFormatted: "03:58", approxDurationSeconds: 238),
        KOnSongItem(trackNumber: 12, title: "ぴゅあぴゅあはーと (Pure Pure Heart)", titleRomaji: "Pure Pure Heart", artist: "放课后茶会 / 秋山澪", album: "放课后茶会 II", category: .all, vocalistChar: "秋山澪", durationFormatted: "04:35", approxDurationSeconds: 275),
        KOnSongItem(trackNumber: 13, title: "ごはんはおかず (米饭是小菜)", titleRomaji: "Gohan wa Okazu", artist: "放课后茶会 / 平泽唯", album: "放课后茶会 II", category: .all, vocalistChar: "平泽唯", durationFormatted: "03:12", approxDurationSeconds: 192),
        KOnSongItem(trackNumber: 14, title: "U&I", titleRomaji: "U and I", artist: "放课后茶会 / 平泽唯", album: "放课后茶会 II (献给妹妹忧)", category: .all, vocalistChar: "平泽唯", durationFormatted: "04:36", approxDurationSeconds: 276),
        KOnSongItem(trackNumber: 15, title: "天使にふれたよ! (相遇天使)", titleRomaji: "Tenshi ni Fureta yo!", artist: "放课后茶会 (给梓喵的毕业赠歌)", album: "放课后茶会 II 最终话", category: .all, vocalistChar: "放课后茶会四人", durationFormatted: "04:42", approxDurationSeconds: 282),
        KOnSongItem(trackNumber: 16, title: "カレーのちライス (咖喱之后是米饭)", titleRomaji: "Curry Nochi Rice", artist: "放课后茶会 / 平泽唯", album: "放课后茶会 I", category: .all, vocalistChar: "平泽唯", durationFormatted: "03:16", approxDurationSeconds: 196),
        KOnSongItem(trackNumber: 17, title: "いちばんいっぱい", titleRomaji: "Ichiban Ippai", artist: "平泽唯", album: "K-ON! 剧场版 主题曲", category: .all, vocalistChar: "平泽唯", durationFormatted: "03:10", approxDurationSeconds: 190),
        
        // 3. Character Image Songs (角色歌)
        KOnSongItem(trackNumber: 18, title: "ギー太に首ったけ", titleRomaji: "Giita ni Kubittake", artist: "平泽唯 (CV: 丰崎爱生)", album: "平泽唯 Character Single", category: .all, vocalistChar: "平泽唯", durationFormatted: "03:33", approxDurationSeconds: 213),
        KOnSongItem(trackNumber: 19, title: "Sunday Siesta", titleRomaji: "Sunday Siesta", artist: "平泽唯 (CV: 丰崎爱生)", album: "平泽唯 Character Single", category: .all, vocalistChar: "平泽唯", durationFormatted: "03:38", approxDurationSeconds: 218),
        KOnSongItem(trackNumber: 20, title: "Heart Goes Boom!!", titleRomaji: "Heart Goes Boom!!", artist: "秋山澪 (CV: 日笠阳子)", album: "秋山澪 Character Single", category: .all, vocalistChar: "秋山澪", durationFormatted: "03:56", approxDurationSeconds: 236),
        KOnSongItem(trackNumber: 21, title: "Hello Little Girl", titleRomaji: "Hello Little Girl", artist: "秋山澪 (CV: 日笠阳子)", album: "秋山澪 Character Single", category: .all, vocalistChar: "秋山澪", durationFormatted: "04:42", approxDurationSeconds: 282),
        KOnSongItem(trackNumber: 22, title: "Girly Storm 疾走 Style", titleRomaji: "Girly Storm Shissou Style", artist: "田井中律 (CV: 佐藤聪美)", album: "田井中律 Character Single", category: .all, vocalistChar: "田井中律", durationFormatted: "03:52", approxDurationSeconds: 232),
        KOnSongItem(trackNumber: 23, title: "目指せハッピー100%↑↑↑", titleRomaji: "Mezase Happy 100%", artist: "田井中律 (CV: 佐藤聪美)", album: "田井中律 Character Single", category: .all, vocalistChar: "田井中律", durationFormatted: "03:17", approxDurationSeconds: 197),
        KOnSongItem(trackNumber: 24, title: "Dear My Keys 〜鍵盤の魔法〜", titleRomaji: "Dear My Keys", artist: "琴吹紬 (CV: 寿美菜子)", album: "琴吹紬 Character Single", category: .all, vocalistChar: "琴吹紬", durationFormatted: "04:39", approxDurationSeconds: 279),
        KOnSongItem(trackNumber: 25, title: "Humming Bird", titleRomaji: "Humming Bird", artist: "琴吹紬 (CV: 寿美菜子)", album: "琴吹紬 Character Single", category: .all, vocalistChar: "琴吹紬", durationFormatted: "03:48", approxDurationSeconds: 228),
        KOnSongItem(trackNumber: 26, title: "じゃじゃ馬Way To Go", titleRomaji: "Jajauma Way To Go", artist: "中野梓 (CV: 竹达彩奈)", album: "中野梓 Character Single", category: .all, vocalistChar: "中野梓", durationFormatted: "04:29", approxDurationSeconds: 269),
        KOnSongItem(trackNumber: 27, title: "私は私の道を行く", titleRomaji: "Watashi wa Watashi no Michi wo Yuku", artist: "中野梓 (CV: 竹达彩奈)", album: "中野梓 Character Single", category: .all, vocalistChar: "中野梓", durationFormatted: "03:18", approxDurationSeconds: 198)
    ]
    
    // MARK: - Library Directory Paths
    var musicDocumentsDirectory: URL {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let musicDir = docs.appendingPathComponent("Music", isDirectory: true)
        if !FileManager.default.fileExists(atPath: musicDir.path) {
            try? FileManager.default.createDirectory(at: musicDir, withIntermediateDirectories: true, attributes: nil)
        }
        return musicDir
    }
    
    // MARK: - Scan & Load Music Library
    func setupAndScanLibrary() {
        var baseList = KOnMusicManager.canonicalKOnSongs
        let fm = FileManager.default
        
        // 0. Load Anti-Extract Encrypted Music Container (music_assets.dat)
        let encContainerName = "music_assets.dat"
        var containerURL: URL? = nil
        if let bundleContainer = Bundle.main.url(forResource: "music_assets", withExtension: "dat", subdirectory: "Music") {
            containerURL = bundleContainer
        } else if let bundleContainerRoot = Bundle.main.url(forResource: "music_assets", withExtension: "dat") {
            containerURL = bundleContainerRoot
        } else {
            let docContainer = musicDocumentsDirectory.appendingPathComponent(encContainerName)
            if fm.fileExists(atPath: docContainer.path) {
                containerURL = docContainer
            }
        }
        
        if let cURL = containerURL {
            parseAndIndexEncryptedContainer(at: cURL, baseList: &baseList)
        }
        let audioExtensions = ["mp3", "m4a", "mp4", "m4b", "m4r", "flac", "wav", "aac", "caf", "aiff"]
        
        var foundFiles: [URL] = []
        
        // 1. Scan Documents/Music directory (Accessible via iOS Files App)
        let docMusic = musicDocumentsDirectory
        if let docContents = try? fm.contentsOfDirectory(at: docMusic, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
            for file in docContents {
                if audioExtensions.contains(file.pathExtension.lowercased()) {
                    foundFiles.append(file)
                }
            }
        }
        
        // 2. Scan App Bundle Music/ or Root
        if let bundleUrls = Bundle.main.urls(forResourcesWithExtension: nil, subdirectory: "Music") {
            for file in bundleUrls {
                if audioExtensions.contains(file.pathExtension.lowercased()) && !foundFiles.contains(where: { $0.lastPathComponent == file.lastPathComponent }) {
                    foundFiles.append(file)
                }
            }
        }
        for ext in audioExtensions {
            if let rootBundle = Bundle.main.urls(forResourcesWithExtension: ext, subdirectory: nil) {
                for file in rootBundle {
                    if !foundFiles.contains(where: { $0.lastPathComponent == file.lastPathComponent }) {
                        foundFiles.append(file)
                    }
                }
            }
        }
        
        // Match found files to canonical songs
        var matchedURLs: Set<URL> = []
        for i in 0..<baseList.count {
            let title = baseList[i].title.lowercased()
            let romaji = baseList[i].titleRomaji.lowercased()
            
            if let match = foundFiles.first(where: { url in
                let fname = url.deletingPathExtension().lastPathComponent.lowercased()
                return fname.contains(title) || fname.contains(romaji) ||
                       (title.contains("cagayake") && fname.contains("cagayake")) ||
                       (title.contains("lazy") && fname.contains("lazy")) ||
                       (title.contains("fuwa") && fname.contains("fuwa")) ||
                       (title.contains("ふわふわ") && fname.contains("ふわふわ")) ||
                       (title.contains("maniac") && fname.contains("maniac")) ||
                       (title.contains("listen") && fname.contains("listen")) ||
                       (title.contains("miracle") && fname.contains("miracle")) ||
                       (title.contains("thank you") && fname.contains("thank you")) ||
                       (title.contains("u&i") && (fname.contains("u&i") || fname.contains("u and i"))) ||
                       (title.contains("相遇天使") && (fname.contains("相遇天使") || fname.contains("天使")))
            }) {
                baseList[i].fileURL = match
                matchedURLs.insert(match)
            }
        }
        
        // Append any extra non-canonical custom tracks found in the folder
        var customIndex = baseList.count + 1
        for extra in foundFiles where !matchedURLs.contains(extra) {
            let cleanTitle = extra.deletingPathExtension().lastPathComponent
            var customDurFormatted = "--:--"
            var customApproxSecs: Double = 240.0
            let asset = AVURLAsset(url: extra)
            let durationSecs = CMTimeGetSeconds(asset.duration)
            if !durationSecs.isNaN && durationSecs > 0 {
                customApproxSecs = durationSecs
                let mins = Int(durationSecs) / 60
                let secs = Int(durationSecs) % 60
                customDurFormatted = String(format: "%02d:%02d", mins, secs)
            }
            let customItem = KOnSongItem(
                trackNumber: customIndex,
                title: cleanTitle,
                titleRomaji: cleanTitle,
                artist: "放课后茶会 / 自定义导入",
                album: "轻音少女导入曲库",
                category: .all,
                vocalistChar: "放课后茶会",
                durationFormatted: customDurFormatted,
                approxDurationSeconds: customApproxSecs,
                fileURL: extra,
                isCustomImport: true
            )
            baseList.append(customItem)
            customIndex += 1
        }
        
        let finalList = baseList
        let availableCount = finalList.filter { $0.isAvailable }.count
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            let preservedOnline = self.playlist.filter { $0.category == .netease || $0.category == .youtube || $0.category == .kugou }
            self.playlist = finalList + preservedOnline
            if availableCount > 0 {
                self.libraryStatusMessage = "轻音音乐库已载入 \(availableCount) 首可播放曲目"
            } else {
                self.libraryStatusMessage = "轻音音乐库已建立 (27首名曲索引，可通过文件App放入音频)"
            }
            if !self.restoreLastSelectedSong() {
                if let firstAvailable = finalList.first(where: { $0.isAvailable }) {
                    if self.currentSong == nil || !(self.currentSong?.isAvailable ?? false) {
                        self.currentSong = firstAvailable
                        self.duration = firstAvailable.approxDurationSeconds
                    }
                } else if self.currentSong == nil, let first = finalList.first {
                    self.currentSong = first
                    self.duration = first.approxDurationSeconds
                }
            }
        }
    }
    
    // MARK: - Playback Controls
    private func stopAllPlayers() {
        audioPlayer?.stop()
        audioPlayer = nil
        streamPlayer?.pause()
        streamPlayer = nil
        if let obs = streamEndObserver {
            NotificationCenter.default.removeObserver(obs)
            streamEndObserver = nil
        }
        if let fObs = streamFailObserver {
            NotificationCenter.default.removeObserver(fObs)
            streamFailObserver = nil
        }
        streamStatusObservation?.invalidate()
        streamStatusObservation = nil
        activeYTLoader?.cancel()
        activeYTLoader = nil
    }

    private func persistenceKey(for song: KOnSongItem) -> String {
        if let ne = song.neteaseSongId, !ne.isEmpty { return "ne:\(ne)" }
        if let kg = song.kugouHash, !kg.isEmpty { return "kg:\(kg)" }
        if let yt = song.youtubeVideoId, !yt.isEmpty { return "yt:\(yt)" }
        return "local:\(song.category.rawValue)::\(song.title)"
    }

    func saveLastSelectedSong(_ song: KOnSongItem) {
        UserDefaults.standard.set(persistenceKey(for: song), forKey: "htt_music_last_song_key")
    }

    @discardableResult
    func restoreLastSelectedSong() -> Bool {
        guard let savedKey = UserDefaults.standard.string(forKey: "htt_music_last_song_key"), !savedKey.isEmpty else { return false }
        if let matched = playlist.first(where: { persistenceKey(for: $0) == savedKey }) {
            self.currentSong = matched
            self.duration = matched.approxDurationSeconds
            return true
        }
        return false
    }

    func playSong(_ song: KOnSongItem) {
        self.currentSong = song
        saveLastSelectedSong(song)
        stopAllPlayers()

        if let neId = song.neteaseSongId {
            playNeteaseTrackWithAuth(id: neId, song: song)
            return
        }
        if let kgHash = song.kugouHash {
            playKugouTrack(hash: kgHash, albumId: song.kugouAlbumId ?? "", song: song)
            return
        }
        if let ytId = song.youtubeVideoId {
            let localYT = FileManager.default.temporaryDirectory.appendingPathComponent("yt_\(ytId).m4a")
            if FileManager.default.fileExists(atPath: localYT.path),
               let attrs = try? FileManager.default.attributesOfItem(atPath: localYT.path),
               let fsize = attrs[.size] as? Int, fsize > 32_768,
               Self.isValidLocalMediaFile(localYT) {
                var localSong = song
                localSong.fileURL = localYT
                self.playLocalAudioURL(localYT, song: localSong)
                self.prefetchNextYouTubeStreams(after: song)
                return
            } else if FileManager.default.fileExists(atPath: localYT.path) {
                // Evict corrupt/HTML/truncated YouTube cache file so it never permanently poisons playback
                try? FileManager.default.removeItem(at: localYT)
            }
            if let cached = ytStreamCache[ytId], cached.expiresAt > Date() {
                self.streamAndCacheYouTube(videoId: ytId, url: cached.url, headers: cached.headers, contentLength: cached.contentLength, isVideoMP4: cached.isVideoMP4, song: song)
                self.prefetchNextYouTubeStreams(after: song)
                return
            }
            self.libraryStatusMessage = "正在极速连接 YT 音频：\(song.title)..."
            resolveYouTubeStreamURL(videoId: ytId) { [weak self] result in
                guard let self = self, self.currentSong?.id == song.id else { return }
                if let res = result {
                    self.streamAndCacheYouTube(videoId: ytId, url: res.url, headers: res.headers, contentLength: res.contentLength, isVideoMP4: res.isVideoMP4, song: song)
                    self.prefetchNextYouTubeStreams(after: song)
                } else {
                    self.isPlaying = false
                    self.libraryStatusMessage = "⚠️ YT 音频解析失败（需确保当前网络可访问 YouTube）"
                }
            }
            return
        }
        
        // 1. Play from encrypted data (streaming single-track on-demand read to prevent Sideload Jetsam OOM!)
        let resolvedEncData: Data? = {
            if let mem = song.encryptedDataBlock { return mem }
            if let cURL = song.encryptedContainerURL,
               let off = song.encryptedOffset,
               let len = song.encryptedLength, len > 0 {
                return readEncryptedTrackSlice(from: cURL, offset: off, length: len)
            }
            return nil
        }()
        if let encData = resolvedEncData {
            let key = Array("K-On!AfterSchoolTeaTimeNavi2026".utf8)
            var decBytes = [UInt8](encData)
            for i in 0..<decBytes.count {
                decBytes[i] ^= key[i % key.count]
            }
            let decData = Data(decBytes)
            do {
                audioPlayer?.stop()
                if let p = try? AVAudioPlayer(data: decData) {
                    audioPlayer = p
                } else if let p = try? AVAudioPlayer(data: decData, fileTypeHint: AVFileType.mp4.rawValue) {
                    audioPlayer = p
                } else if let p = try? AVAudioPlayer(data: decData, fileTypeHint: AVFileType.m4a.rawValue) {
                    audioPlayer = p
                } else if let p = try? AVAudioPlayer(data: decData, fileTypeHint: AVFileType.mp3.rawValue) {
                    audioPlayer = p
                } else {
                    let tmpURL = FileManager.default.temporaryDirectory.appendingPathComponent("kon_active_track.mp4")
                    try decData.write(to: tmpURL, options: .atomic)
                    audioPlayer = try AVAudioPlayer(contentsOf: tmpURL, fileTypeHint: AVFileType.mp4.rawValue)
                }
                audioPlayer?.delegate = self
                audioPlayer?.volume = isDucked ? duckVolume : volume
                audioPlayer?.prepareToPlay()
                audioPlayer?.play()
                
                self.isPlaying = true
                self.duration = (audioPlayer?.duration ?? 0) > 0 ? (audioPlayer?.duration ?? song.approxDurationSeconds) : song.approxDurationSeconds
                self.currentTime = 0.0
                self.progress = 0.0
                self.libraryStatusMessage = "正在播放: \(song.title)"
                self.beginBackgroundKeepAlive()
                self.updateNowPlayingInfo()
                AudioPlayerManager.shared.ensureBackgroundKeepAliveRunning()
                startProgressTimer()
                return
            } catch {
                print("Failed to play encrypted audio: \(error)")
            }
        }
        
        guard let url = song.fileURL else {
            self.libraryStatusMessage = "【\(song.title)】音频文件尚未放入，请通过文件 App 或「+ 导入」放入歌曲"
            return
        }
        
        do {
            audioPlayer?.stop()
            do {
                audioPlayer = try AVAudioPlayer(contentsOf: url)
            } catch {
                let ext = url.pathExtension.lowercased()
                var hint: AVFileType? = nil
                if ext == "mp4" || ext == "m4v" {
                    hint = .mp4
                } else if ext == "m4a" || ext == "m4b" || ext == "m4r" || ext == "aac" {
                    hint = .m4a
                }
                if let hint = hint {
                    audioPlayer = try AVAudioPlayer(contentsOf: url, fileTypeHint: hint.rawValue)
                } else {
                    throw error
                }
            }
            audioPlayer?.delegate = self
            audioPlayer?.volume = isDucked ? duckVolume : volume
            audioPlayer?.prepareToPlay()
            audioPlayer?.play()
            
            self.isPlaying = true
            self.duration = audioPlayer?.duration ?? song.approxDurationSeconds
            self.currentTime = 0.0
            self.progress = 0.0
            self.libraryStatusMessage = "正在播放: \(song.title)"
            self.beginBackgroundKeepAlive()
            self.updateNowPlayingInfo()
            AudioPlayerManager.shared.ensureBackgroundKeepAliveRunning()
            startProgressTimer()
        } catch {
            print("Failed to play song \(song.title): \(error)")
            self.libraryStatusMessage = "播放失败: \(error.localizedDescription)"
        }
    }
    
    func toggleOrPlaySong(_ song: KOnSongItem) {
        if let cur = currentSong, cur == song, (audioPlayer != nil || streamPlayer != nil) {
            playOrPause()
        } else {
            playSong(song)
        }
    }
    
    func playOrPause() {
        if let sp = streamPlayer {
            if isPlaying {
                sp.pause()
                self.isPlaying = false
                playbackTimer?.invalidate()
                self.libraryStatusMessage = "已暂停播放"
            } else {
                sp.play()
                self.isPlaying = true
                startProgressTimer()
                self.libraryStatusMessage = "正在播放: \(currentSong?.title ?? "")"
            }
            self.updateNowPlayingInfo()
            return
        }
        guard let player = audioPlayer else {
            if let song = currentSong, song.isAvailable {
                playSong(song)
            } else if let firstAvail = playlist.first(where: { $0.isAvailable }) {
                playSong(firstAvail)
            } else {
                self.libraryStatusMessage = "请先点击右上角「+ 导入」或通过文件 App 放入轻音音乐"
            }
            return
        }
        
        if player.isPlaying {
            player.pause()
            self.isPlaying = false
            playbackTimer?.invalidate()
            self.libraryStatusMessage = "已暂停播放"
            self.updateNowPlayingInfo()
        } else {
            player.play()
            self.isPlaying = true
            self.beginBackgroundKeepAlive()
            AudioPlayerManager.shared.ensureBackgroundKeepAliveRunning()
            startProgressTimer()
            self.libraryStatusMessage = "正在播放: \(currentSong?.title ?? "")"
            self.updateNowPlayingInfo()
        }
    }
    
    func nextTrack() {
        let availList = playlist.filter { $0.isAvailable }
        guard !availList.isEmpty else {
            self.libraryStatusMessage = "暂无本地歌曲可播放，请先导入音频"
            return
        }
        
        if playMode == .shuffle {
            if let randomSong = availList.randomElement() {
                playSong(randomSong)
            }
            return
        }
        
        if let cur = currentSong, let curIdx = availList.firstIndex(of: cur) {
            let nextIdx = (curIdx + 1) % availList.count
            playSong(availList[nextIdx])
        } else if let first = availList.first {
            playSong(first)
        }
    }
    
    func previousTrack() {
        let availList = playlist.filter { $0.isAvailable }
        guard !availList.isEmpty else { return }
        
        if let cur = currentSong, let curIdx = availList.firstIndex(of: cur) {
            let prevIdx = (curIdx - 1 + availList.count) % availList.count
            playSong(availList[prevIdx])
        } else if let first = availList.first {
            playSong(first)
        }
    }
    
    func seek(to targetProgress: Double) {
        let clamped = max(0.0, min(1.0, targetProgress))
        if let sp = streamPlayer, duration > 0 {
            let targetSec = clamped * duration
            sp.seek(to: CMTime(seconds: targetSec, preferredTimescale: 600))
            self.currentTime = targetSec
            self.progress = clamped
            return
        }
        guard let player = audioPlayer, duration > 0 else { return }
        let targetTime = clamped * duration
        player.currentTime = targetTime
        self.currentTime = targetTime
        self.progress = clamped
    }
    
    func setVolume(_ newVol: Float) {
        let clamped = max(0.0, min(1.0, newVol))
        self.volume = clamped
        self.baseVolume = clamped
        if !isDucked {
            audioPlayer?.volume = clamped
            streamPlayer?.volume = clamped
        }
    }
    
    func togglePlayMode() {
        switch playMode {
        case .loopAll: playMode = .loopSingle
        case .loopSingle: playMode = .shuffle
        case .shuffle: playMode = .loopAll
        }
    }
    
    // MARK: - Auto-Ducking for Navigation Voice
    private var duckVolume: Float { volume * 0.25 }
    
    func duckForVoice(duck: Bool) {
        guard autoDuckEnabled, isPlaying else { return }
        self.isDucked = duck
        let targetVol: Float = duck ? (volume * 0.25) : volume
        audioPlayer?.volume = targetVol
        streamPlayer?.volume = targetVol
    }
    
    // MARK: - Audio Player Delegate
    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        if playMode == .loopSingle, let cur = currentSong {
            playSong(cur)
        } else {
            nextTrack()
        }
    }
    

    /// Reject HTML/JSON/text error pages accidentally saved as local media files (e.g. YouTube HTTP 403/404).
    private static func isValidLocalMediaFile(_ url: URL) -> Bool {
        guard let fh = try? FileHandle(forReadingFrom: url) else { return false }
        defer { try? fh.close() }
        let head = fh.readData(ofLength: 16)
        guard head.count >= 8 else { return false }
        let bytes = [UInt8](head)
        // Reject obvious HTML/JSON/plain text error payloads
        if bytes[0] == 0x3C || bytes[0] == 0x7B || bytes[0] == 0x5B { return false } // '<', '{', '['
        // MP4/M4A ('ftyp' at offset 4) or WebM/EBML (1A 45 DF A3) or ID3 / MP3 sync / Ogg / FLAC / RIFF
        let hasFtyp = (bytes[4] == 0x66 && bytes[5] == 0x74 && bytes[6] == 0x79 && bytes[7] == 0x70)
        let hasId3  = (bytes[0] == 0x49 && bytes[1] == 0x44 && bytes[2] == 0x33)
        let hasMp3  = (bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0)
        let hasRiff = (bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46)
        let hasFlac = (bytes[0] == 0x66 && bytes[1] == 0x4C && bytes[2] == 0x61 && bytes[3] == 0x43)
        let hasOgg  = (bytes[0] == 0x4F && bytes[1] == 0x67 && bytes[2] == 0x67 && bytes[3] == 0x53)
        return hasFtyp || hasId3 || hasMp3 || hasRiff || hasFlac || hasOgg
    }

    private func handleStreamItemFailure(for song: KOnSongItem, localFileURL: URL? = nil) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self, self.currentSong?.id == song.id else { return }
            if let localURL = localFileURL {
                try? FileManager.default.removeItem(at: localURL)
            }
            if let ytId = song.youtubeVideoId {
                self.ytStreamCache.removeValue(forKey: ytId)
                let tmpYT = FileManager.default.temporaryDirectory.appendingPathComponent("yt_\(ytId).m4a")
                try? FileManager.default.removeItem(at: tmpYT)
                if self.ytRetryInFlightForSongId != song.id {
                    self.ytRetryInFlightForSongId = song.id
                    self.libraryStatusMessage = "🔄 缓存/音频流已失效，正在重新获取 YT 音源：\(song.title)..."
                    self.stopAllPlayers()
                    self.resolveYouTubeStreamURL(videoId: ytId) { [weak self] res in
                        guard let self = self, self.currentSong?.id == song.id else { return }
                        if let r = res {
                            self.streamAndCacheYouTube(videoId: ytId, url: r.url, headers: r.headers, contentLength: r.contentLength, isVideoMP4: r.isVideoMP4, song: song)
                        } else {
                            self.ytRetryInFlightForSongId = nil
                            self.isPlaying = false
                            self.libraryStatusMessage = "⚠️ YT 音源播放失败（请检查网络或重新登录 YT）"
                        }
                    }
                    return
                }
            }
            self.ytRetryInFlightForSongId = nil
            self.isPlaying = false
            self.playbackTimer?.invalidate()
            self.libraryStatusMessage = "⚠️ 音频流播放失败：\(song.title)"
        }
    }

    private func attachStreamFailureObservers(to item: AVPlayerItem, song: KOnSongItem, localFileURL: URL? = nil) {
        if let fObs = streamFailObserver {
            NotificationCenter.default.removeObserver(fObs)
            streamFailObserver = nil
        }
        streamStatusObservation?.invalidate()
        streamFailObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            self?.handleStreamItemFailure(for: song, localFileURL: localFileURL)
        }
        streamStatusObservation = item.observe(\.status, options: [.new]) { [weak self] observedItem, _ in
            if observedItem.status == .failed {
                self?.handleStreamItemFailure(for: song, localFileURL: localFileURL)
            } else if observedItem.status == .readyToPlay {
                DispatchQueue.main.async {
                    if self?.ytRetryInFlightForSongId == song.id {
                        self?.ytRetryInFlightForSongId = nil
                    }
                }
            }
        }
    }

    // MARK: - 嵌入式本地直连（网易云 + YouTube Music 登录、搜歌、私人歌单）
    private func playLocalAudioURL(_ url: URL, song: KOnSongItem) {
        AudioSessionCoordinator.shared.ensurePlaybackSession()
        do {
            audioPlayer?.stop()
            let p = try AVAudioPlayer(contentsOf: url)
            p.delegate = self
            p.volume = isDucked ? duckVolume : volume
            guard p.prepareToPlay(), p.play() else {
                throw NSError(domain: "KOnMusic", code: -1, userInfo: [NSLocalizedDescriptionKey: "AVAudioPlayer refused container"])
            }
            audioPlayer = p
            self.isPlaying = true
            self.duration = p.duration > 0 ? p.duration : song.approxDurationSeconds
            self.currentTime = 0.0
            self.progress = 0.0
            self.libraryStatusMessage = "正在播放: \(song.title)"
            self.beginBackgroundKeepAlive()
            self.updateNowPlayingInfo()
            AudioPlayerManager.shared.ensureBackgroundKeepAliveRunning()
            startProgressTimer()
        } catch {
            // YouTube DASH fMP4 / MP4 video containers are often rejected by AVAudioPlayer (AudioFileServices)
            // but play natively via AVPlayer (CoreMedia). Fall back to AVPlayer and auto-evict + re-resolve on failure!
            audioPlayer?.stop()
            audioPlayer = nil
            let item = AVPlayerItem(url: url)
            let sp = AVPlayer(playerItem: item)
            sp.volume = isDucked ? duckVolume : volume
            self.streamPlayer = sp
            self.duration = max(1.0, song.approxDurationSeconds)
            self.currentTime = 0.0
            self.progress = 0.0
            self.isPlaying = true
            self.libraryStatusMessage = "正在播放本地缓存: \(song.title)"
            streamEndObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
                guard let self = self else { return }
                if self.playMode == .loopSingle, let cur = self.currentSong {
                    self.playSong(cur)
                } else {
                    self.nextTrack()
                }
            }
            attachStreamFailureObservers(to: item, song: song, localFileURL: url)
            sp.play()
            self.beginBackgroundKeepAlive()
            self.updateNowPlayingInfo()
            AudioPlayerManager.shared.ensureBackgroundKeepAliveRunning()
            startProgressTimer()
        }
    }

    private func streamAndCacheYouTube(videoId: String, url: URL, headers: [String: String], contentLength: Int64, isVideoMP4: Bool, song: KOnSongItem) {
        if url.absoluteString.contains(".m3u8") {
            self.playStreamURLInBuiltinPlayer(url, song: song, headers: headers)
            return
        }
        guard let safeId = videoId.addingPercentEncoding(withAllowedCharacters: .urlHostAllowed),
              let customURL = URL(string: "konyt://\(safeId).m4a") else {
            self.playStreamURLInBuiltinPlayer(url, song: song, headers: headers)
            return
        }
        AudioSessionCoordinator.shared.ensurePlaybackSession()
        let loader = KOnYTResourceLoader(videoId: videoId, remoteURL: url, headers: headers, knownLength: contentLength, isVideoMP4: isVideoMP4)
        self.activeYTLoader = loader
        let asset = AVURLAsset(url: customURL)
        asset.resourceLoader.setDelegate(loader, queue: loader.queue)
        let item = AVPlayerItem(asset: asset)
        item.preferredForwardBufferDuration = 0.5
        let sp = AVPlayer(playerItem: item)
        sp.automaticallyWaitsToMinimizeStalling = false
        sp.volume = isDucked ? duckVolume : volume
        self.streamPlayer = sp
        self.duration = max(1.0, song.approxDurationSeconds)
        self.currentTime = 0
        self.progress = 0
        self.isPlaying = true
        self.libraryStatusMessage = "正在播放 YT 音乐：\(song.title)"
        streamEndObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            guard let self = self else { return }
            if self.playMode == .loopSingle, let cur = self.currentSong {
                self.playSong(cur)
            } else {
                self.nextTrack()
            }
        }
        attachStreamFailureObservers(to: item, song: song)
        sp.playImmediately(atRate: 1.0)
        self.beginBackgroundKeepAlive()
        AudioPlayerManager.shared.ensureBackgroundKeepAliveRunning()
        startProgressTimer()
        updateNowPlayingInfo()
    }

    private func playStreamURLInBuiltinPlayer(_ url: URL, song: KOnSongItem, headers: [String: String]? = nil) {
        AudioSessionCoordinator.shared.ensurePlaybackSession()
        var assetOpts: [String: Any] = [
            AVURLAssetPreferPreciseDurationAndTimingKey: false
        ]
        if let hdrs = headers, !hdrs.isEmpty {
            assetOpts["AVURLAssetHTTPHeaderFieldsKey"] = hdrs
        }
        let asset = AVURLAsset(url: url, options: assetOpts)
        let item = AVPlayerItem(asset: asset)
        item.preferredForwardBufferDuration = 0.5
        item.preferredPeakBitRate = 192_000
        let sp = AVPlayer(playerItem: item)
        sp.automaticallyWaitsToMinimizeStalling = false
        sp.volume = isDucked ? duckVolume : volume
        self.streamPlayer = sp
        self.duration = max(1.0, song.approxDurationSeconds)
        self.currentTime = 0
        self.progress = 0
        self.isPlaying = true
        self.libraryStatusMessage = "正在直连播放：\(song.title)"
        streamEndObserver = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main) { [weak self] _ in
            guard let self = self else { return }
            if self.playMode == .loopSingle, let cur = self.currentSong {
                self.playSong(cur)
            } else {
                self.nextTrack()
            }
        }
        attachStreamFailureObservers(to: item, song: song)
        sp.playImmediately(atRate: 1.0)
        self.beginBackgroundKeepAlive()
        AudioPlayerManager.shared.ensureBackgroundKeepAliveRunning()
        startProgressTimer()
        updateNowPlayingInfo()
    }

    private func playNeteaseTrackWithAuth(id: String, song: KOnSongItem) {
        let encId = id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? id
        if !neteaseCookie.isEmpty, let apiURL = URL(string: "https://interface.music.163.com/api/song/enhance/player/url?ids=%5B\(encId)%5D&br=320000") {
            var req = URLRequest(url: apiURL, timeoutInterval: 10)
            req.setValue("NeteaseMusicDesktop/3.0.18", forHTTPHeaderField: "User-Agent")
            req.setValue("https://music.163.com/", forHTTPHeaderField: "Referer")
            req.setValue(neteaseCookie + "; os=pc; appver=2.9.7", forHTTPHeaderField: "Cookie")
            URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
                var resolvedUrl: URL? = nil
                if let d = data,
                   let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                   let arr = obj["data"] as? [[String: Any]],
                   let uStr = arr.first?["url"] as? String, !uStr.isEmpty {
                    resolvedUrl = URL(string: uStr)
                }
                DispatchQueue.main.async {
                    guard let self = self, self.currentSong?.id == song.id else { return }
                    guard let finalURL = resolvedUrl ?? URL(string: "https://music.163.com/song/media/outer/url?id=\(encId).mp3") else {
                        self.libraryStatusMessage = "⚠️ 网易云歌曲链接无效"
                        return
                    }
                    self.playStreamURLInBuiltinPlayer(finalURL, song: song, headers: ["Referer": "https://music.163.com/"])
                }
            }.resume()
        } else if let fallback = URL(string: "https://music.163.com/song/media/outer/url?id=\(encId).mp3") {
            playStreamURLInBuiltinPlayer(fallback, song: song, headers: ["Referer": "https://music.163.com/"])
        }
    }

    func saveNeteaseLogin(cookie: String) {
        self.neteaseCookie = cookie
        UserDefaults.standard.set(cookie, forKey: "htt_ne_cookie")
        guard let url = URL(string: "https://music.163.com/api/nuser/account/get") else { return }
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.setValue("Mozilla/5.0", forHTTPHeaderField: "User-Agent")
        req.setValue("https://music.163.com/", forHTTPHeaderField: "Referer")
        req.setValue(cookie, forHTTPHeaderField: "Cookie")
        URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if let d = data,
                   let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                   let prof = obj["profile"] as? [String: Any] {
                    let nick = prof["nickname"] as? String ?? "网易云用户"
                    let uid: String
                    if let n = prof["userId"] as? Int { uid = String(n) }
                    else { uid = "" }
                    self.neteaseNickname = nick
                    self.neteaseUserId = uid
                    UserDefaults.standard.set(nick, forKey: "htt_ne_nick")
                    UserDefaults.standard.set(uid, forKey: "htt_ne_uid")
                    self.libraryStatusMessage = "✅ 已登录网易云：\(nick)"
                    if !uid.isEmpty { self.fetchMyNeteasePlaylists() }
                }
            }
        }.resume()
    }

    func logoutNetease() {
        neteaseCookie = ""; neteaseNickname = ""; neteaseUserId = ""; neteaseUserPlaylists = []
        UserDefaults.standard.removeObject(forKey: "htt_ne_cookie")
        UserDefaults.standard.removeObject(forKey: "htt_ne_nick")
        UserDefaults.standard.removeObject(forKey: "htt_ne_uid")
        UserDefaults.standard.removeObject(forKey: "htt_ne_playlists_cache")
        UserDefaults.standard.removeObject(forKey: "htt_ne_last_tracks")
        self.playlist.removeAll { $0.category == .netease }
        libraryStatusMessage = "已退出网易云账号"
    }

    func fetchMyNeteasePlaylists() {
        guard !neteaseUserId.isEmpty,
              let url = URL(string: "https://music.163.com/api/user/playlist?uid=\(neteaseUserId)&limit=30") else { return }
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.setValue("Mozilla/5.0", forHTTPHeaderField: "User-Agent")
        req.setValue("https://music.163.com/", forHTTPHeaderField: "Referer")
        if !neteaseCookie.isEmpty { req.setValue(neteaseCookie, forHTTPHeaderField: "Cookie") }
        URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
            DispatchQueue.main.async {
                guard let self = self,
                      let d = data,
                      let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                      let pls = obj["playlist"] as? [[String: Any]] else { return }
                var res: [(id: String, name: String)] = []
                for p in pls {
                    let pid: String
                    if let n = p["id"] as? Int { pid = String(n) }
                    else if let s = p["id"] as? String { pid = s }
                    else { continue }
                    let nm = p["name"] as? String ?? "歌单"
                    res.append((id: pid, name: nm))
                }
                self.neteaseUserPlaylists = res
                self.saveCachedOnlinePlaylists()
            }
        }.resume()
    }

    func fetchEmbeddedNetease(_ rawInput: String) {
        let raw = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return }
        // If input is a playlist URL or pure numeric ID (>=5 digits), fetch playlist; otherwise search songs!
        if raw.contains("playlist") || raw.range(of: #"^\d{5,15}$"#, options: .regularExpression) != nil,
           let range = raw.range(of: #"\d{5,15}"#, options: .regularExpression) {
            let pid = String(raw[range])
            fetchNeteasePlaylistById(pid)
        } else {
            searchNeteaseSongs(raw)
        }
    }

    func fetchNeteasePlaylistById(_ pid: String) {
        DispatchQueue.main.async { self.isSearchPaginationActive = false; self.searchResultPage = 0 }
        isFetchingOnline = true
        libraryStatusMessage = "正在拉取网易云歌单 \(pid)..."
        guard let url = URL(string: "https://music.163.com/api/playlist/detail?id=\(pid)") else { return }
        var req = URLRequest(url: url, timeoutInterval: 12)
        req.setValue("Mozilla/5.0", forHTTPHeaderField: "User-Agent")
        req.setValue("https://music.163.com/", forHTTPHeaderField: "Referer")
        if !neteaseCookie.isEmpty { req.setValue(neteaseCookie, forHTTPHeaderField: "Cookie") }
        URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.isFetchingOnline = false
                guard let data = data,
                      let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                    self.libraryStatusMessage = "⚠️ 网易云拉取失败：\(err?.localizedDescription ?? "请检查网络")"
                    return
                }
                let container = (root["result"] as? [String: Any]) ?? (root["playlist"] as? [String: Any]) ?? [:]
                let rawTracks = container["tracks"] as? [[String: Any]] ?? []
                self.applyNeteaseTracks(rawTracks, sourceLabel: "网易云歌单")
            }
        }.resume()
    }

    private func searchNeteaseSongs(_ keyword: String) {
        DispatchQueue.main.async { self.isSearchPaginationActive = true; self.searchResultPage = 0 }
        isFetchingOnline = true
        libraryStatusMessage = "正在搜索网易云：\(keyword)..."
        let enc = keyword.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? keyword
        guard let url = URL(string: "https://music.163.com/api/search/get/web?s=\(enc)&type=1&limit=50") else { return }
        var req = URLRequest(url: url, timeoutInterval: 12)
        req.setValue("Mozilla/5.0", forHTTPHeaderField: "User-Agent")
        req.setValue("https://music.163.com/", forHTTPHeaderField: "Referer")
        if !neteaseCookie.isEmpty { req.setValue(neteaseCookie, forHTTPHeaderField: "Cookie") }
        URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.isFetchingOnline = false
                guard let data = data,
                      let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let result = root["result"] as? [String: Any],
                      let rawTracks = result["songs"] as? [[String: Any]] else {
                    self.libraryStatusMessage = "⚠️ 搜索失败：\(err?.localizedDescription ?? "请重试")"
                    return
                }
                self.applyNeteaseTracks(rawTracks, sourceLabel: "网易云搜索")
            }
        }.resume()
    }

    private func applyNeteaseTracks(_ rawTracks: [[String: Any]], sourceLabel: String) {
        self.playlist.removeAll { $0.category == .netease }
        var added = 0
        for item in rawTracks.prefix(80) {
            let sid: String
            if let n = item["id"] as? Int { sid = String(n) }
            else if let s = item["id"] as? String { sid = s }
            else { continue }
            let name = item["name"] as? String ?? "Unknown"
            let ars = (item["artists"] as? [[String: Any]]) ?? (item["ar"] as? [[String: Any]]) ?? []
            let artist = ars.compactMap { $0["name"] as? String }.joined(separator: "/")
            let durSec = Double((item["duration"] as? Int) ?? (item["dt"] as? Int) ?? 210000) / 1000.0
            let mm = Int(durSec) / 60, ss = Int(durSec) % 60
            var song = KOnSongItem(
                trackNumber: added + 1,
                title: name,
                titleRomaji: name,
                artist: artist.isEmpty ? "网易云音乐" : artist,
                album: sourceLabel,
                category: .netease,
                vocalistChar: "网易云",
                durationFormatted: String(format: "%02d:%02d", mm, ss),
                approxDurationSeconds: max(30, durSec),
                fileURL: nil,
                isCustomImport: false,
                encryptedDataBlock: nil
            )
            song.neteaseSongId = sid
            self.playlist.append(song)
            added += 1
        }
        if added > 0 { self.saveCachedTracks(for: .netease) }
        self.libraryStatusMessage = added > 0 ? "✅ \(sourceLabel)加载了 \(added) 首歌曲，点击即播" : "⚠️ 未找到可播放曲目"
    }

    private func sha1Hex(_ str: String) -> String {
        let data = Data(str.utf8)
        var digest = [UInt8](repeating: 0, count: Int(CC_SHA1_DIGEST_LENGTH))
        data.withUnsafeBytes { _ = CC_SHA1($0.baseAddress, CC_LONG(data.count), &digest) }
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    private let ytWebUserAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
    private let ytRemixClientVersion = "1.20250401.01.00"
    private var ytVisitorData: String = ""
    private var ytStreamCache: [String: (url: URL, headers: [String: String], contentLength: Int64, isVideoMP4: Bool, expiresAt: Date)] = [:]

    private func extractYTCookieValue(_ name: String, from cookieHeader: String) -> String {
        for part in cookieHeader.split(separator: ";") {
            let trimmed = part.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.hasPrefix(name + "=") {
                return String(trimmed.dropFirst(name.count + 1))
            }
        }
        return ""
    }

    private func buildSAPISIDAuthorizationHeader(origin: String) -> String? {
        guard !ytCookie.isEmpty else { return nil }
        let ts = Int(Date().timeIntervalSince1970)
        let sapisid = extractYTCookieValue("SAPISID", from: ytCookie)
        let sapisid1p = extractYTCookieValue("__Secure-1PAPISID", from: ytCookie)
        let sapisid3p = extractYTCookieValue("__Secure-3PAPISID", from: ytCookie)
        let primary = !sapisid.isEmpty ? sapisid : (!sapisid3p.isEmpty ? sapisid3p : (!sapisid1p.isEmpty ? sapisid1p : ytSapisid))
        guard !primary.isEmpty else { return nil }
        var parts: [String] = []
        parts.append("SAPISIDHASH \(ts)_\(sha1Hex("\(ts) \(primary) \(origin)"))")
        if !sapisid1p.isEmpty {
            parts.append("SAPISID1PHASH \(ts)_\(sha1Hex("\(ts) \(sapisid1p) \(origin)"))")
        }
        if !sapisid3p.isEmpty {
            parts.append("SAPISID3PHASH \(ts)_\(sha1Hex("\(ts) \(sapisid3p) \(origin)"))")
        }
        return parts.joined(separator: " ")
    }

    private func applyYouTubeAuthHeaders(_ req: inout URLRequest, origin: String = "https://music.youtube.com") {
        req.setValue(ytWebUserAgent, forHTTPHeaderField: "User-Agent")
        req.setValue(origin, forHTTPHeaderField: "Origin")
        req.setValue("\(origin)/", forHTTPHeaderField: "Referer")
        req.setValue(origin, forHTTPHeaderField: "X-Origin")
        req.setValue("67", forHTTPHeaderField: "X-Youtube-Client-Name")
        req.setValue(ytRemixClientVersion, forHTTPHeaderField: "X-Youtube-Client-Version")
        if !ytVisitorData.isEmpty {
            req.setValue(ytVisitorData, forHTTPHeaderField: "X-Goog-Visitor-Id")
        }
        if !ytSapisid.isEmpty && !ytCookie.isEmpty {
            req.setValue(ytCookie, forHTTPHeaderField: "Cookie")
            if let auth = buildSAPISIDAuthorizationHeader(origin: origin) {
                req.setValue(auth, forHTTPHeaderField: "Authorization")
            }
            req.setValue("0", forHTTPHeaderField: "X-Goog-AuthUser")
            req.setValue("true", forHTTPHeaderField: "X-Youtube-Bootstrap-Logged-In")
        }
    }

    func saveYouTubeLogin(cookieHeader: String, sapisid: String) {
        let resolvedSapisid: String = {
            if !sapisid.isEmpty { return sapisid }
            let a = extractYTCookieValue("SAPISID", from: cookieHeader)
            if !a.isEmpty { return a }
            let b = extractYTCookieValue("__Secure-3PAPISID", from: cookieHeader)
            if !b.isEmpty { return b }
            return extractYTCookieValue("__Secure-1PAPISID", from: cookieHeader)
        }()
        guard !resolvedSapisid.isEmpty, !cookieHeader.isEmpty else {
            self.libraryStatusMessage = "⚠️ 未检测到 Google 登录凭证，请在网页完成登录后再点击「同步并返回」"
            return
        }
        self.ytCookie = cookieHeader
        self.ytSapisid = resolvedSapisid
        self.ytStreamCache.removeAll()
        UserDefaults.standard.set(cookieHeader, forKey: "htt_yt_cookie")
        UserDefaults.standard.set(resolvedSapisid, forKey: "htt_yt_sapisid")
        self.libraryStatusMessage = "✅ 已同步 Google / YouTube Music 账号，正在拉取你的歌单..."
        fetchMyYouTubePlaylists()
    }

    func logoutYouTube() {
        ytCookie = ""; ytSapisid = ""; ytUserPlaylists = []
        ytStreamCache.removeAll()
        UserDefaults.standard.removeObject(forKey: "htt_yt_cookie")
        UserDefaults.standard.removeObject(forKey: "htt_yt_sapisid")
        UserDefaults.standard.removeObject(forKey: "htt_yt_playlists_cache")
        UserDefaults.standard.removeObject(forKey: "htt_yt_last_tracks")
        WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
            for c in cookies where c.domain.contains("youtube.com") || c.domain.contains("google.com") {
                WKWebsiteDataStore.default().httpCookieStore.delete(c)
            }
        }
        self.playlist.removeAll { $0.category == .youtube }
        libraryStatusMessage = "已退出 YouTube Music 账号"
    }

    func fetchMyYouTubePlaylists() {
        guard !ytSapisid.isEmpty, !ytCookie.isEmpty,
              let url = URL(string: "https://music.youtube.com/youtubei/v1/browse") else { return }
        let browseIds = ["FEmusic_liked_playlists", "FEmusic_library_landing", "FEmusic_liked_videos"]
        var combined: [(id: String, name: String)] = [("LM", "我点赞的音乐")]
        var seen = Set<String>(["LM", "VLLM"])
        let group = DispatchGroup()

        func extractRunsText(_ obj: Any?) -> String {
            guard let dict = obj as? [String: Any] else { return "" }
            if let runs = dict["runs"] as? [[String: Any]] {
                return runs.compactMap { $0["text"] as? String }.joined()
            }
            if let s = dict["simpleText"] as? String { return s }
            return ""
        }

        func walk(_ node: Any, into list: inout [(id: String, name: String)]) {
            if let dict = node as? [String: Any] {
                let navBr = (dict["navigationEndpoint"] as? [String: Any])?["browseEndpoint"] as? [String: Any]
                let directBr = dict["browseEndpoint"] as? [String: Any]
                if let rawBid = (navBr?["browseId"] as? String) ?? (directBr?["browseId"] as? String),
                   (rawBid.hasPrefix("VL") || rawBid.hasPrefix("PL") || rawBid.hasPrefix("OLAK") || rawBid.hasPrefix("RDCLAK")),
                   !seen.contains(rawBid) {
                    let normKey = rawBid == "VLLM" ? "LM" : rawBid
                    if !seen.contains(normKey) {
                        var nm = extractRunsText(dict["title"])
                        if nm.isEmpty,
                           let flex = dict["flexColumns"] as? [[String: Any]],
                           let firstCol = flex.first?["musicResponsiveListItemFlexColumnRenderer"] as? [String: Any] {
                            nm = extractRunsText(firstCol["text"])
                        }
                        if nm.isEmpty, let t = dict["text"] as? String { nm = t }
                        if !nm.isEmpty {
                            seen.insert(rawBid)
                            seen.insert(normKey)
                            list.append((id: rawBid, name: nm))
                        }
                    }
                }
                for (_, v) in dict { walk(v, into: &list) }
            } else if let arr = node as? [Any] {
                for item in arr { walk(item, into: &list) }
            }
        }

        let combineLock = NSLock()
        for bid in browseIds {
            group.enter()
            var clientObj: [String: Any] = [
                "clientName": "WEB_REMIX",
                "clientVersion": ytRemixClientVersion,
                "hl": "zh-TW",
                "gl": "HK"
            ]
            if !ytVisitorData.isEmpty { clientObj["visitorData"] = ytVisitorData }
            let bodyDict: [String: Any] = [
                "context": ["client": clientObj],
                "browseId": bid
            ]
            var req = URLRequest(url: url, timeoutInterval: 15)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            applyYouTubeAuthHeaders(&req)
            req.httpBody = try? JSONSerialization.data(withJSONObject: bodyDict)
            URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
                defer { group.leave() }
                guard let d = data, let root = try? JSONSerialization.jsonObject(with: d) else { return }
                if let rDict = root as? [String: Any],
                   let rc = rDict["responseContext"] as? [String: Any],
                   let vd = rc["visitorData"] as? String, !vd.isEmpty {
                    DispatchQueue.main.async { self?.ytVisitorData = vd }
                }
                combineLock.lock()
                walk(root, into: &combined)
                combineLock.unlock()
            }.resume()
        }

        group.notify(queue: .main) { [weak self] in
            guard let self = self else { return }
            self.ytUserPlaylists = combined
            self.saveCachedOnlinePlaylists()
            self.libraryStatusMessage = "✅ 已同步 \(combined.count) 个 YouTube 个人歌单"
        }
    }

    private func extractYouTubeTracks(from root: Any) -> [(videoId: String, title: String, artist: String, durationText: String, durationSeconds: Double)] {
        var seen = Set<String>()
        var extracted: [(videoId: String, title: String, artist: String, durationText: String, durationSeconds: Double)] = []

        func runsText(_ obj: Any?) -> String {
            guard let d = obj as? [String: Any] else { return "" }
            if let runs = d["runs"] as? [[String: Any]] {
                return runs.compactMap { $0["text"] as? String }.joined()
            }
            if let s = d["simpleText"] as? String { return s }
            return ""
        }

        func parseDuration(_ raw: String) -> (String, Double)? {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let m = trimmed.range(of: #"(\d{1,2}:)?\d{1,2}:\d{2}"#, options: .regularExpression) else { return nil }
            let durStr = String(trimmed[m])
            let parts = durStr.split(separator: ":").compactMap { Int($0) }
            var total = 0
            if parts.count == 2 {
                total = parts[0] * 60 + parts[1]
            } else if parts.count == 3 {
                total = parts[0] * 3600 + parts[1] * 60 + parts[2]
            } else {
                return nil
            }
            let fmt: String
            if parts.count == 2 {
                fmt = String(format: "%02d:%02d", parts[0], parts[1])
            } else {
                fmt = durStr
            }
            return (fmt, Double(max(1, total)))
        }

        func findWatchVideoId(_ node: Any?) -> String? {
            guard let node = node else { return nil }
            if let dict = node as? [String: Any] {
                if let vid = dict["videoId"] as? String, !vid.isEmpty { return vid }
                for (_, v) in dict {
                    if let found = findWatchVideoId(v) { return found }
                }
            } else if let arr = node as? [Any] {
                for item in arr {
                    if let found = findWatchVideoId(item) { return found }
                }
            }
            return nil
        }

        func addTrack(vid: String?, title: String, artist: String, rawDuration: String = "") {
            guard let vid = vid, !vid.isEmpty, !seen.contains(vid) else { return }
            let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cleanTitle.isEmpty,
                  cleanTitle != "[Deleted video]",
                  cleanTitle != "[Private video]" else { return }
            seen.insert(vid)
            var durFmt = "--:--"
            var durSec: Double = 210
            if let parsed = parseDuration(rawDuration) ?? parseDuration(artist) {
                durFmt = parsed.0
                durSec = parsed.1
            }
            let cleanArtist = artist.trimmingCharacters(in: .whitespacesAndNewlines)
            extracted.append((vid, cleanTitle, cleanArtist.isEmpty ? "YouTube Music" : cleanArtist, durFmt, durSec))
        }

        func walk(_ node: Any) {
            if let dict = node as? [String: Any] {
                // 1. musicResponsiveListItemRenderer (YTM Search & Playlists)
                if let flex = dict["flexColumns"] as? [[String: Any]], !flex.isEmpty {
                    let titleObj = (flex[0]["musicResponsiveListItemFlexColumnRenderer"] as? [String: Any])?["text"]
                    let title = runsText(titleObj)
                    var artist = ""
                    if flex.count > 1,
                       let subObj = (flex[1]["musicResponsiveListItemFlexColumnRenderer"] as? [String: Any])?["text"] {
                        artist = runsText(subObj)
                    }
                    var fixedDur = ""
                    if let fixed = dict["fixedColumns"] as? [[String: Any]] {
                        for fc in fixed {
                            let fObj = (fc["musicResponsiveListItemFixedColumnRenderer"] as? [String: Any])?["text"]
                            let ft = runsText(fObj)
                            if parseDuration(ft) != nil { fixedDur = ft; break }
                        }
                    }
                    let vid = (dict["playlistItemData"] as? [String: Any])?["videoId"] as? String
                        ?? findWatchVideoId(dict["overlay"])
                        ?? findWatchVideoId(titleObj)
                    if let v = vid, !title.isEmpty {
                        addTrack(vid: v, title: title, artist: artist, rawDuration: fixedDur)
                    }
                }
                // 2. musicTwoRowItemRenderer (YTM shelves / cards)
                if let nav = dict["navigationEndpoint"] as? [String: Any],
                   let watch = nav["watchEndpoint"] as? [String: Any],
                   let vid = watch["videoId"] as? String {
                    let title = runsText(dict["title"])
                    let artist = runsText(dict["subtitle"])
                    if !title.isEmpty {
                        addTrack(vid: vid, title: title, artist: artist)
                    }
                }
                // 3. Standard YouTube videoRenderer / playlistVideoRenderer / compactVideoRenderer
                if let vid = dict["videoId"] as? String, dict["title"] != nil {
                    let title = runsText(dict["title"])
                    let artist = runsText(dict["ownerText"] ?? dict["shortBylineText"] ?? dict["longBylineText"])
                    let lenStr = runsText(dict["lengthText"])
                    addTrack(vid: vid, title: title, artist: artist, rawDuration: lenStr)
                }
                for (_, v) in dict { walk(v) }
            } else if let arr = node as? [Any] {
                for item in arr { walk(item) }
            }
        }

        walk(root)
        return extracted
    }

    func fetchEmbeddedYouTubePlaylist(_ rawInput: String) {
        let raw = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !raw.isEmpty else { return }
        isFetchingOnline = true
        libraryStatusMessage = "正在直连 YouTube Music..."

        var listId: String? = nil
        if let m = raw.range(of: #"list=([A-Za-z0-9_-]+)"#, options: .regularExpression) {
            listId = String(raw[m]).replacingOccurrences(of: "list=", with: "")
        } else if raw == "LM" || raw.hasPrefix("PL") || raw.hasPrefix("VL") || raw.hasPrefix("OLAK") || raw.hasPrefix("RDCLAK") || raw.hasPrefix("FEmusic_") {
            listId = raw
        }

        let endpoint = (listId != nil)
            ? "https://music.youtube.com/youtubei/v1/browse"
            : "https://music.youtube.com/youtubei/v1/search"
        guard let url = URL(string: endpoint) else { return }
        var clientObj: [String: Any] = [
            "clientName": "WEB_REMIX",
            "clientVersion": ytRemixClientVersion,
            "hl": "zh-TW",
            "gl": "HK"
        ]
        if !ytVisitorData.isEmpty { clientObj["visitorData"] = ytVisitorData }
        var bodyDict: [String: Any] = [
            "context": ["client": clientObj]
        ]
        let resolvedBrowseId: String?
        if let lid = listId {
            let bid: String
            if lid == "LM" {
                bid = "VLLM"
            } else if lid.hasPrefix("VL") || lid.hasPrefix("FEmusic_") {
                bid = lid
            } else {
                bid = "VL\(lid)"
            }
            resolvedBrowseId = bid
            bodyDict["browseId"] = bid
        } else {
            resolvedBrowseId = nil
            bodyDict["query"] = raw
            bodyDict["params"] = "EgWKAQIIAWoMEAMQBBAJEAoQBRAV"
        }

        var req = URLRequest(url: url, timeoutInterval: 15)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        applyYouTubeAuthHeaders(&req)
        req.httpBody = try? JSONSerialization.data(withJSONObject: bodyDict)

        func extractContinuation(_ node: Any) -> String? {
            if let dict = node as? [String: Any] {
                if let ncd = dict["nextContinuationData"] as? [String: Any],
                   let tok = ncd["continuation"] as? String, !tok.isEmpty { return tok }
                if let cc = dict["continuationCommand"] as? [String: Any],
                   let tok = cc["token"] as? String, !tok.isEmpty { return tok }
                for (_, v) in dict {
                    if let found = extractContinuation(v) { return found }
                }
            } else if let arr = node as? [Any] {
                for item in arr {
                    if let found = extractContinuation(item) { return found }
                }
            }
            return nil
        }

        func fetchContinuation(token: String, accumulated: [(videoId: String, title: String, artist: String, durationText: String, durationSeconds: Double)], pagesLeft: Int) {
            guard pagesLeft > 0, accumulated.count < 60,
                  let contURL = URL(string: "\(endpoint)?continuation=\(token)&ctoken=\(token)&type=next") else {
                DispatchQueue.main.async {
                    self.applyYouTubeTracks(accumulated, isPlaylist: listId != nil)
                }
                return
            }
            let cBody: [String: Any] = [
                "context": ["client": [
                    "clientName": "WEB_REMIX",
                    "clientVersion": ytRemixClientVersion,
                    "hl": "zh-TW",
                    "gl": "HK"
                ]],
                "continuation": token
            ]
            var cReq = URLRequest(url: contURL, timeoutInterval: 12)
            cReq.httpMethod = "POST"
            cReq.setValue("application/json", forHTTPHeaderField: "Content-Type")
            self.applyYouTubeAuthHeaders(&cReq)
            cReq.httpBody = try? JSONSerialization.data(withJSONObject: cBody)
            URLSession.shared.dataTask(with: cReq) { [weak self] data, _, _ in
                guard let self = self else { return }
                var merged = accumulated
                var seenIds = Set(merged.map { $0.videoId })
                var nextTok: String? = nil
                if let data = data, let root = try? JSONSerialization.jsonObject(with: data) {
                    let more = self.extractYouTubeTracks(from: root)
                    for t in more where !seenIds.contains(t.videoId) {
                        seenIds.insert(t.videoId)
                        merged.append(t)
                    }
                    nextTok = extractContinuation(root)
                }
                if let nt = nextTok, merged.count < 60 && pagesLeft > 1 {
                    fetchContinuation(token: nt, accumulated: merged, pagesLeft: pagesLeft - 1)
                } else {
                    DispatchQueue.main.async {
                        self.applyYouTubeTracks(merged, isPlaylist: listId != nil)
                    }
                }
            }.resume()
        }

        URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
            guard let self = self else { return }
            if let data = data, let root = try? JSONSerialization.jsonObject(with: data) {
                if let rDict = root as? [String: Any],
                   let rc = rDict["responseContext"] as? [String: Any],
                   let vd = rc["visitorData"] as? String, !vd.isEmpty {
                    DispatchQueue.main.async { self.ytVisitorData = vd }
                }
                let tracks = self.extractYouTubeTracks(from: root)
                if !tracks.isEmpty {
                    DispatchQueue.main.async {
                        self.applyYouTubeTracks(tracks, isPlaylist: listId != nil)
                    }
                    if tracks.count < 50, let nextTok = extractContinuation(root) {
                        fetchContinuation(token: nextTok, accumulated: tracks, pagesLeft: 2)
                    }
                    return
                }
            }
            // Fallback for search: retry without strict filter params or via standard YouTube search
            if listId == nil {
                self.fallbackYouTubeSearch(query: raw)
            } else if resolvedBrowseId == "VLLM" {
                self.fetchEmbeddedYouTubePlaylist("FEmusic_liked_videos")
            } else {
                DispatchQueue.main.async {
                    self.isFetchingOnline = false
                    if let err = err {
                        self.libraryStatusMessage = "⚠️ YT 解析失败：\(err.localizedDescription)"
                    } else {
                        self.libraryStatusMessage = "⚠️ 该歌单暂无可播放曲目（请确认已登录对应账号）"
                    }
                }
            }
        }.resume()
    }

    private func fallbackYouTubeSearch(query: String) {
        guard let url = URL(string: "https://www.youtube.com/youtubei/v1/search") else {
            DispatchQueue.main.async {
                self.isFetchingOnline = false
                self.libraryStatusMessage = "⚠️ YT 搜索请求无效"
            }
            return
        }
        let bodyDict: [String: Any] = [
            "context": ["client": [
                "clientName": "WEB",
                "clientVersion": "2.20241120.01.00",
                "hl": "zh-TW",
                "gl": "HK"
            ]],
            "query": query
        ]
        var req = URLRequest(url: url, timeoutInterval: 15)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(ytWebUserAgent, forHTTPHeaderField: "User-Agent")
        req.setValue("https://www.youtube.com", forHTTPHeaderField: "Origin")
        req.setValue("https://www.youtube.com/", forHTTPHeaderField: "Referer")
        req.httpBody = try? JSONSerialization.data(withJSONObject: bodyDict)
        URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if let data = data, let root = try? JSONSerialization.jsonObject(with: data) {
                    let tracks = self.extractYouTubeTracks(from: root)
                    if !tracks.isEmpty {
                        self.applyYouTubeTracks(tracks, isPlaylist: false)
                        return
                    }
                }
                self.isFetchingOnline = false
                self.libraryStatusMessage = err != nil
                    ? "⚠️ YT 搜索失败：\(err!.localizedDescription)"
                    : "⚠️ 未找到可播放曲目"
            }
        }.resume()
    }

    private func applyYouTubeTracks(_ extracted: [(videoId: String, title: String, artist: String, durationText: String, durationSeconds: Double)], isPlaylist: Bool) {
        self.isFetchingOnline = false
        self.playlist.removeAll { $0.category == .youtube }
        var added = 0
        for item in extracted.prefix(60) {
            var song = KOnSongItem(
                trackNumber: added + 1,
                title: item.title,
                titleRomaji: item.title,
                artist: item.artist,
                album: isPlaylist ? "YT 歌单" : "YT 搜索",
                category: .youtube,
                vocalistChar: "YTM",
                durationFormatted: item.durationText,
                approxDurationSeconds: item.durationSeconds,
                fileURL: nil,
                isCustomImport: false,
                encryptedDataBlock: nil
            )
            song.youtubeVideoId = item.videoId
            self.playlist.append(song)
            added += 1
        }
        if added > 0 { self.saveCachedTracks(for: .youtube) }
        self.libraryStatusMessage = added > 0 ? "✅ 已加载 \(added) 首 YT Music 歌曲，点击即播" : "⚠️ 未找到可播放曲目"
    }

    private func prefetchNextYouTubeStreams(after song: KOnSongItem) {
        let ytList = playlist.filter { $0.category == .youtube && $0.youtubeVideoId != nil }
        guard ytList.count > 1, let idx = ytList.firstIndex(of: song) else { return }
        for offset in 1...min(2, ytList.count - 1) {
            let nextIdx = (idx + offset) % ytList.count
            guard nextIdx != idx else { continue }
            if let vid = ytList[nextIdx].youtubeVideoId {
                let dest = FileManager.default.temporaryDirectory.appendingPathComponent("yt_\(vid).m4a")
                if FileManager.default.fileExists(atPath: dest.path) { continue }
                resolveYouTubeStreamURL(videoId: vid) { result in
                    guard offset == 1, let res = result, !res.url.absoluteString.contains(".m3u8"), res.contentLength > 0, res.contentLength <= 18_000_000 else { return }
                    KOnYTResourceLoader.prefetchFullFileInChunks(videoId: vid, url: res.url, headers: res.headers, totalLength: res.contentLength)
                }
            }
        }
    }

    private func validatePlayableStreamURL(_ url: URL, headers: [String: String], completion: @escaping (Bool, Int64) -> Void) {
        let isHLS = url.absoluteString.lowercased().contains(".m3u8")
        var req = URLRequest(url: url, timeoutInterval: 4.5)
        req.httpMethod = "GET"
        for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
        if !isHLS {
            req.setValue("bytes=0-1023", forHTTPHeaderField: "Range")
        }
        URLSession.shared.dataTask(with: req) { data, resp, err in
            guard err == nil, let http = resp as? HTTPURLResponse,
                  (http.statusCode == 200 || http.statusCode == 206),
                  let d = data, !d.isEmpty else {
                completion(false, 0)
                return
            }
            let ctype = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
            if isHLS {
                let text = String(data: d.prefix(512), encoding: .utf8) ?? ""
                let ok = text.contains("#EXTM3U") || ctype.contains("mpegurl") || ctype.contains("apple")
                completion(ok, 0)
                return
            }
            if ctype.contains("text/html") || ctype.contains("application/json") || ctype.contains("text/plain") {
                completion(false, 0)
                return
            }
            let bytes = [UInt8](d.prefix(8))
            if let first = bytes.first, first == 0x3C || first == 0x7B || first == 0x5B {
                completion(false, 0)
                return
            }
            var parsedTotal: Int64 = 0
            if let cr = http.value(forHTTPHeaderField: "Content-Range") ?? http.value(forHTTPHeaderField: "content-range"),
               let slash = cr.split(separator: "/").last,
               let tot = Int64(slash.trimmingCharacters(in: .whitespaces)), tot > 0 {
                parsedTotal = tot
            } else if http.statusCode == 200,
                      let clStr = http.value(forHTTPHeaderField: "Content-Length"),
                      let cl = Int64(clStr), cl > 0 {
                parsedTotal = cl
            }
            completion(true, parsedTotal)
        }.resume()
    }

    private func validatePlayableCandidates(
        videoId: String,
        candidates: [(url: String, contentLength: Int64, isVideoMP4: Bool)],
        index: Int,
        headers: [String: String],
        onFound: @escaping ((url: URL, headers: [String: String], contentLength: Int64, isVideoMP4: Bool)) -> Void,
        onExhausted: @escaping () -> Void
    ) {
        guard index < candidates.count else {
            onExhausted()
            return
        }
        let cand = candidates[index]
        guard let u = URL(string: cand.url) else {
            validatePlayableCandidates(videoId: videoId, candidates: candidates, index: index + 1, headers: headers, onFound: onFound, onExhausted: onExhausted)
            return
        }
        validatePlayableStreamURL(u, headers: headers) { [weak self] ok, probedLen in
            guard let self = self else { onExhausted(); return }
            if ok {
                let finalLen = cand.contentLength > 0 ? cand.contentLength : probedLen
                DispatchQueue.main.async {
                    self.ytStreamCache[videoId] = (u, headers, finalLen, cand.isVideoMP4, Date().addingTimeInterval(1500))
                    onFound((u, headers, finalLen, cand.isVideoMP4))
                }
            } else {
                self.validatePlayableCandidates(videoId: videoId, candidates: candidates, index: index + 1, headers: headers, onFound: onFound, onExhausted: onExhausted)
            }
        }
    }

    private func resolveYouTubeStreamURL(videoId: String, completion: @escaping ((url: URL, headers: [String: String], contentLength: Int64, isVideoMP4: Bool)?) -> Void) {
        if let cached = ytStreamCache[videoId], cached.expiresAt > Date() {
            DispatchQueue.main.async { completion((cached.url, cached.headers, cached.contentLength, cached.isVideoMP4)) }
            return
        }
        let clients: [(endpoint: String, origin: String, clientName: String, clientVersion: String, clientId: String, ua: String, extra: [String: Any], useAuth: Bool)] = [
            ("https://www.youtube.com/youtubei/v1/player", "https://www.youtube.com", "IOS", "20.10.4", "5", "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)", ["deviceMake": "Apple", "deviceModel": "iPhone16,2", "osName": "iPhone", "osVersion": "18.3.2.22D82"], false),
            ("https://www.youtube.com/youtubei/v1/player", "https://www.youtube.com", "ANDROID_VR", "1.62.27", "28", "com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip", ["deviceMake": "Oculus", "deviceModel": "Quest 3", "osName": "Android", "osVersion": "12L", "androidSdkVersion": 32], false),
            ("https://music.youtube.com/youtubei/v1/player", "https://music.youtube.com", "WEB_REMIX", ytRemixClientVersion, "67", ytWebUserAgent, [:], true),
            ("https://m.youtube.com/youtubei/v1/player", "https://m.youtube.com", "MWEB", "2.20250401.01.00", "2", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1", [:], true),
            ("https://www.youtube.com/youtubei/v1/player", "https://www.youtube.com", "ANDROID", "20.10.38", "3", "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip", ["androidSdkVersion": 34], false)
        ]

        func pickPlayableCandidates(from sd: [String: Any]) -> [(url: String, contentLength: Int64, isVideoMP4: Bool)] {
            var out: [(url: String, contentLength: Int64, isVideoMP4: Bool)] = []
            var seenURLs = Set<String>()
            func appendUnique(_ u: String, _ cl: Int64, _ isVid: Bool) {
                guard !u.isEmpty, !seenURLs.contains(u) else { return }
                seenURLs.insert(u)
                out.append((u, cl, isVid))
            }
            let formats = ((sd["adaptiveFormats"] as? [[String: Any]]) ?? []) + ((sd["formats"] as? [[String: Any]]) ?? [])
            let audioMP4s = formats.filter { f in
                let mime = (f["mimeType"] as? String ?? "").lowercased()
                return (mime.contains("audio/mp4") || mime.contains("audio/m4a")) && ((f["url"] as? String)?.isEmpty == false)
            }
            if let best = audioMP4s.first(where: { ($0["itag"] as? Int) == 140 }) ??
                          audioMP4s.min(by: { ($0["bitrate"] as? Int ?? 999_999) < ($1["bitrate"] as? Int ?? 999_999) }),
               let u = best["url"] as? String {
                let cl = Int64(best["contentLength"] as? String ?? "") ?? Int64(best["contentLength"] as? Int ?? 0)
                appendUnique(u, cl, false)
            }
            if let hls = sd["hlsManifestUrl"] as? String, !hls.isEmpty {
                appendUnique(hls, 0, false)
            }
            for f in formats {
                let mime = (f["mimeType"] as? String ?? "").lowercased()
                if mime.contains("mp4"), let u = f["url"] as? String, !u.isEmpty {
                    let cl = Int64(f["contentLength"] as? String ?? "") ?? Int64(f["contentLength"] as? Int ?? 0)
                    appendUnique(u, cl, !mime.contains("audio/"))
                    if out.count >= 3 { break }
                }
            }
            return out
        }

        func tryClient(index: Int) {
            guard index < clients.count else {
                DispatchQueue.main.async {
                    KOnYTStreamWebResolver.shared.resolve(videoId: videoId) { [weak self] resolved in
                        guard let self = self else { completion(nil); return }
                        guard let r = resolved else { completion(nil); return }
                        self.validatePlayableStreamURL(r.url, headers: r.headers) { ok, probedLen in
                            DispatchQueue.main.async {
                                if ok {
                                    let finalLen = r.contentLength > 0 ? r.contentLength : probedLen
                                    self.ytStreamCache[videoId] = (r.url, r.headers, finalLen, r.isVideoMP4, Date().addingTimeInterval(1500))
                                    completion((r.url, r.headers, finalLen, r.isVideoMP4))
                                } else {
                                    // Still allow direct AVPlayer attempt if probe was strict on HLS/redirect
                                    self.ytStreamCache[videoId] = (r.url, r.headers, r.contentLength, r.isVideoMP4, Date().addingTimeInterval(600))
                                    completion(r)
                                }
                            }
                        }
                    }
                }
                return
            }
            let c = clients[index]
            guard let url = URL(string: c.endpoint) else {
                tryClient(index: index + 1)
                return
            }
            var clientDict: [String: Any] = [
                "clientName": c.clientName,
                "clientVersion": c.clientVersion,
                "hl": "zh-TW",
                "gl": "HK"
            ]
            if !ytVisitorData.isEmpty {
                clientDict["visitorData"] = ytVisitorData
            }
            for (k, v) in c.extra { clientDict[k] = v }
            let body: [String: Any] = [
                "videoId": videoId,
                "contentCheckOk": true,
                "racyCheckOk": true,
                "context": ["client": clientDict]
            ]
            var req = URLRequest(url: url, timeoutInterval: 5.5)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.setValue(c.ua, forHTTPHeaderField: "User-Agent")
            req.setValue(c.clientId, forHTTPHeaderField: "X-Youtube-Client-Name")
            req.setValue(c.clientVersion, forHTTPHeaderField: "X-Youtube-Client-Version")
            if !ytVisitorData.isEmpty {
                req.setValue(ytVisitorData, forHTTPHeaderField: "X-Goog-Visitor-Id")
            }
            var streamHeaders: [String: String] = ["User-Agent": c.ua]
            if c.useAuth && !ytSapisid.isEmpty && !ytCookie.isEmpty {
                req.setValue(ytCookie, forHTTPHeaderField: "Cookie")
                req.setValue(c.origin, forHTTPHeaderField: "Origin")
                req.setValue(c.origin, forHTTPHeaderField: "X-Origin")
                req.setValue("\(c.origin)/", forHTTPHeaderField: "Referer")
                req.setValue("0", forHTTPHeaderField: "X-Goog-AuthUser")
                req.setValue("true", forHTTPHeaderField: "X-Youtube-Bootstrap-Logged-In")
                if let auth = buildSAPISIDAuthorizationHeader(origin: c.origin) {
                    req.setValue(auth, forHTTPHeaderField: "Authorization")
                }
                streamHeaders["Cookie"] = ytCookie
                streamHeaders["Origin"] = c.origin
                streamHeaders["Referer"] = "\(c.origin)/"
            }
            req.httpBody = try? JSONSerialization.data(withJSONObject: body)
            URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
                guard let self = self else { completion(nil); return }
                if let data = data,
                   let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let sd = root["streamingData"] as? [String: Any] {
                    let candidates = pickPlayableCandidates(from: sd)
                    if !candidates.isEmpty {
                        self.validatePlayableCandidates(
                            videoId: videoId,
                            candidates: candidates,
                            index: 0,
                            headers: streamHeaders,
                            onFound: { completion($0) },
                            onExhausted: { tryClient(index: index + 1) }
                        )
                        return
                    }
                }
                tryClient(index: index + 1)
            }.resume()
        }

        tryClient(index: 0)
    }

    // MARK: - 酷狗音乐直连搜歌、播放与登录
    private func extractKugouCookieParam(_ key: String) -> String {
        for part in kugouCookie.split(separator: ";") {
            let trimmed = part.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.hasPrefix(key + "=") {
                return String(trimmed.dropFirst(key.count + 1))
            }
        }
        return ""
    }

    private func kgMd5Hex(_ str: String, uppercase: Bool = false) -> String {
        let data = Data(str.utf8)
        var digest = [UInt8](repeating: 0, count: Int(CC_MD5_DIGEST_LENGTH))
        data.withUnsafeBytes { ptr in
            if let base = ptr.baseAddress {
                CC_MD5(base, CC_LONG(data.count), &digest)
            }
        }
        let fmt = uppercase ? "%02X" : "%02x"
        return digest.map { String(format: fmt, $0) }.joined()
    }

    private func kugouDeviceDfid() -> String {
        let ck = extractKugouCookieParam("dfid")
        if ck.count >= 16 { return ck }
        if let saved = UserDefaults.standard.string(forKey: "htt_kg_dfid"), saved.count == 24 { return saved }
        let seed = "htt_kg_dfid_\(UUID().uuidString)"
        let digest = kgMd5Hex(seed, uppercase: true)
        let df = String(digest.prefix(24))
        UserDefaults.standard.set(df, forKey: "htt_kg_dfid")
        return df
    }

    private func kugouDeviceMid() -> String {
        let ck = extractKugouCookieParam("kg_mid")
        if ck.count >= 16 { return ck }
        if let saved = UserDefaults.standard.string(forKey: "htt_kg_mid"), saved.count >= 16 { return saved }
        let seed = "htt_kg_mid_\(UUID().uuidString)"
        let mid = kgMd5Hex(seed)
        UserDefaults.standard.set(mid, forKey: "htt_kg_mid")
        return mid
    }

    private static let rfc3986QueryValueAllowed: CharacterSet = {
        var cs = CharacterSet.alphanumerics
        cs.insert(charactersIn: "-._~")
        return cs
    }()

    func signedKugouURL(_ base: String, params: [String: String]) -> URL? {
        let sortedKeys = params.keys.sorted()
        var raw = "NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt"
        var qParts: [String] = []
        for k in sortedKeys {
            let v = params[k] ?? ""
            raw += "\(k)=\(v)"
            let enc = v.addingPercentEncoding(withAllowedCharacters: Self.rfc3986QueryValueAllowed) ?? v
            qParts.append("\(k)=\(enc)")
        }
        raw += "NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt"
        let sig = kgMd5Hex(raw)
        qParts.append("signature=\(sig)")
        return URL(string: "\(base)?\(qParts.joined(separator: "&"))")
    }

    func signedKugouAndroidURL(_ base: String, params: [String: String], bodyStr: String = "", isLite: Bool = false) -> URL? {
        let salt = isLite ? "LnT6xpN3khm36zse0QzvmgTZ3waWdRSA" : "OIlwieks28dk2k092lksi2UIkp"
        let sortedKeys = params.keys.sorted()
        var raw = salt
        var qParts: [String] = []
        for k in sortedKeys {
            let v = params[k] ?? ""
            raw += "\(k)=\(v)"
            let enc = v.addingPercentEncoding(withAllowedCharacters: Self.rfc3986QueryValueAllowed) ?? v
            qParts.append("\(k)=\(enc)")
        }
        raw += bodyStr
        raw += salt
        let sig = kgMd5Hex(raw)
        qParts.append("signature=\(sig)")
        return URL(string: "\(base)?\(qParts.joined(separator: "&"))")
    }

    func kugouPublicMid() -> String { kugouDeviceMid() }

    func saveKugouLogin(cookie: String) {
        self.kugouCookie = cookie
        UserDefaults.standard.set(cookie, forKey: "htt_kg_cookie")
        self.libraryStatusMessage = "✅ 已同步酷狗音乐账号，正在获取歌单..."
        fetchMyKugouPlaylists()
    }

    func logoutKugou() {
        kugouCookie = ""
        kugouUserPlaylists = []
        UserDefaults.standard.removeObject(forKey: "htt_kg_cookie")
        UserDefaults.standard.removeObject(forKey: "htt_kg_last_tracks")
        playlist.removeAll { $0.category == .kugou }
        libraryStatusMessage = "已退出酷狗账号"
    }

    private var lastPreResolvedSongId: UUID? = nil
    func preResolveNextTrackIfNeeded() {
        let list = playlist
        guard list.count > 1, let cur = currentSong,
              let idx = list.firstIndex(where: { $0.id == cur.id }) else { return }
        let nextSong = list[(idx + 1) % list.count]
        guard nextSong.id != lastPreResolvedSongId else { return }
        lastPreResolvedSongId = nextSong.id
        KOnDiagnostics.shared.log("PreResolve", "Pre-warming next track: \(nextSong.title)")
    }

    func fetchMyKugouPlaylists() {
        let tok = extractKugouCookieParam("t").isEmpty ? extractKugouCookieParam("token") : extractKugouCookieParam("t")
        let uid = extractKugouCookieParam("KugooID").isEmpty ? extractKugouCookieParam("userid") : extractKugouCookieParam("KugooID")
        guard !tok.isEmpty, !uid.isEmpty else { return }
        let dfid = kugouDeviceDfid()
        let mid = kugouDeviceMid()
        let tsSec = "\(Int(Date().timeIntervalSince1970))"
        let bodyStr = "{\"userid\":\"\(uid)\",\"token\":\"\(tok)\",\"type\":2,\"total_ver\":0}"
        let ckHeader = "token=\(tok); userid=\(uid); KUGOU_API_MID=\(mid); dfid=\(dfid)"
        let attempts: [(url: String, appid: String, cver: String, router: String, isLite: Bool)] = [
            ("https://gateway.kugou.com/v7/get_all_list", "3116", "11440", "cloudlist.service.kugou.com", true),
            ("https://cloudlist.service.kugou.com/v7/get_all_list", "3116", "11440", "", true),
            ("https://gateway.kugou.com/v7/get_all_list", "1005", "12569", "cloudlist.service.kugou.com", false),
            ("https://cloudlist.service.kugou.com/v7/get_all_list", "1005", "12569", "", false),
            ("https://cloudlist.service.kugou.com/v7/get_all_list", "1014", "8131", "", false)
        ]
        func tryAttempt(_ idx: Int) {
            guard idx < attempts.count else { return }
            let att = attempts[idx]
            let params: [String: String] = [
                "appid": att.appid, "clienttime": tsSec, "clientver": att.cver, "dfid": dfid,
                "mid": mid, "token": tok, "userid": uid, "uuid": "-"
            ]
            guard let url = self.signedKugouAndroidURL(att.url, params: params, bodyStr: bodyStr, isLite: att.isLite) else {
                tryAttempt(idx + 1)
                return
            }
            var req = URLRequest(url: url, timeoutInterval: 10)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.setValue("Android15-1070-11083-46-0-DiscoveryCache-wifi", forHTTPHeaderField: "User-Agent")
            req.setValue("1", forHTTPHeaderField: "kg-rc")
            req.setValue("5d816a0", forHTTPHeaderField: "kg-thash")
            req.setValue(dfid, forHTTPHeaderField: "dfid")
            req.setValue(tsSec, forHTTPHeaderField: "clienttime")
            req.setValue(mid, forHTTPHeaderField: "mid")
            req.setValue(ckHeader, forHTTPHeaderField: "Cookie")
            if !att.router.isEmpty { req.setValue(att.router, forHTTPHeaderField: "x-router") }
            req.httpBody = bodyStr.data(using: .utf8)
            URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
                var pls: [(id: String, name: String)] = []
                if let d = data,
                   let root = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                   let dataObj = root["data"] as? [String: Any],
                   let info = dataObj["info"] as? [[String: Any]] {
                    for item in info {
                        let name = (item["name"] as? String) ?? (item["list_name"] as? String) ?? ""
                        let gid: String = {
                            if let g = item["global_collection_id"] as? String, !g.isEmpty { return g }
                            if let lid = item["listid"] { return "\(lid)" }
                            return ""
                        }()
                        if !name.isEmpty && !gid.isEmpty {
                            pls.append((gid, name))
                        }
                    }
                }
                if !pls.isEmpty {
                    DispatchQueue.main.async {
                        self?.kugouUserPlaylists = pls
                        self?.libraryStatusMessage = "✅ 已同步酷狗歌单（\(pls.count) 个）"
                    }
                } else {
                    if let d = data,
                       let root = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                       let errCode = (root["error_code"] as? Int) ?? (root["errcode"] as? Int), errCode != 0 {
                        KOnDiagnostics.shared.log("Kugou", "get_all_list errcode=\(errCode)")
                        if idx + 1 >= attempts.count {
                            DispatchQueue.main.async {
                                self?.libraryStatusMessage = KOnMusicError.riskControl(code: errCode, platform: "酷狗").userMessage
                            }
                        }
                    }
                    tryAttempt(idx + 1)
                }
            }.resume()
        }
        tryAttempt(0)
    }

    func fetchKugouPlaylistById(_ gid: String) {
        DispatchQueue.main.async { self.isSearchPaginationActive = false; self.searchResultPage = 0 }
        self.libraryStatusMessage = "正在加载酷狗歌单..."
        let tok = extractKugouCookieParam("t").isEmpty ? extractKugouCookieParam("token") : extractKugouCookieParam("t")
        let uid = extractKugouCookieParam("KugooID").isEmpty ? extractKugouCookieParam("userid") : extractKugouCookieParam("KugooID")
        let dfid = kugouDeviceDfid()
        let mid = kugouDeviceMid()
        let tsSec = "\(Int(Date().timeIntervalSince1970))"
        let params: [String: String] = [
            "appid": "1005", "clienttime": tsSec, "clientver": "12569", "dfid": dfid,
            "global_collection_id": gid, "mid": mid,
            "page": "1", "pagesize": "50", "token": tok, "userid": uid, "uuid": "-"
        ]
        guard let url = signedKugouAndroidURL("https://gateway.kugou.com/pubsongs/v2/get_other_list_file_nofilt", params: params) else { return }
        var req = URLRequest(url: url, timeoutInterval: 12)
        req.setValue("Android15-1070-11083-46-0-DiscoveryCache-wifi", forHTTPHeaderField: "User-Agent")
        req.setValue("pubsongs.kugou.com", forHTTPHeaderField: "x-router")
        req.setValue("token=\(tok); userid=\(uid); KUGOU_API_MID=\(mid); dfid=\(dfid)", forHTTPHeaderField: "Cookie")
        URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
            guard let self = self else { return }
            var songs: [KOnSongItem] = []
            if let d = data,
               let root = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
               let dataObj = root["data"] as? [String: Any],
               let info = dataObj["info"] as? [[String: Any]] {
                for item in info {
                    guard let hash = item["hash"] as? String, !hash.isEmpty else { continue }
                    let rawName = (item["name"] as? String ?? "酷狗音乐").trimmingCharacters(in: .whitespacesAndNewlines)
                    let singer = (item["singername"] as? String ?? "酷狗").trimmingCharacters(in: .whitespacesAndNewlines)
                    let durSec = (item["timelen"] as? Int ?? 240000) / 1000
                    let sec = durSec > 0 ? durSec : 240
                    let aid = item["album_id"].map { "\($0)" } ?? ""
                    var s = KOnSongItem(
                        trackNumber: songs.count + 1,
                        title: rawName,
                        titleRomaji: rawName,
                        artist: singer,
                        album: "酷狗我的歌单",
                        category: .kugou,
                        vocalistChar: "酷狗",
                        durationFormatted: String(format: "%02d:%02d", sec / 60, sec % 60),
                        approxDurationSeconds: TimeInterval(sec),
                        fileURL: nil,
                        isCustomImport: false,
                        encryptedDataBlock: nil
                    )
                    s.kugouHash = hash
                    s.kugouAlbumId = aid
                    songs.append(s)
                }
            }
            DispatchQueue.main.async {
                if !songs.isEmpty {
                    self.playlist.removeAll { $0.category == .kugou }
                    self.playlist.append(contentsOf: songs)
                    self.saveCachedTracks(for: .kugou)
                    self.libraryStatusMessage = "✅ 已加载 \(songs.count) 首酷狗歌单曲目"
                } else {
                    self.libraryStatusMessage = "⚠️ 酷狗歌单暂无曲目或登录已过期"
                }
            }
        }.resume()
    }

    func searchKugouSongs(_ rawInput: String) {
        DispatchQueue.main.async { self.isSearchPaginationActive = true; self.searchResultPage = 0 }
        let keyword = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !keyword.isEmpty else { return }
        isFetchingOnline = true
        libraryStatusMessage = "正在搜索酷狗音乐：\(keyword)..."
        let enc = keyword.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? keyword
        let endpoints = [
            "http://mobilesearch.kugou.com/api/v3/search/song?format=json&keyword=\(enc)&page=1&pagesize=50&showtype=1",
            "http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=\(enc)&page=1&pagesize=50&showtype=1",
            "http://songsearch.kugou.com/song_search_v2?keyword=\(enc)&page=1&pagesize=50&platform=WebFilter"
        ]

        func tryEndpoint(_ idx: Int, lastErr: String) {
            guard idx < endpoints.count, let url = URL(string: endpoints[idx]) else {
                DispatchQueue.main.async {
                    self.isFetchingOnline = false
                    self.libraryStatusMessage = "⚠️ 酷狗搜索失败：\(lastErr)"
                }
                return
            }
            var req = URLRequest(url: url, timeoutInterval: 10)
            req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", forHTTPHeaderField: "User-Agent")
            URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
                guard let self = self else { return }
                if let data = data,
                   let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let dataObj = root["data"] as? [String: Any] {
                    let info = (dataObj["info"] as? [[String: Any]]) ?? (dataObj["lists"] as? [[String: Any]]) ?? []
                    if !info.isEmpty {
                        DispatchQueue.main.async {
                            self.isFetchingOnline = false
                            self.playlist.removeAll { $0.category == .kugou }
                            var added = 0
                            for item in info.prefix(60) {
                                let hash = (item["hash"] as? String) ?? (item["FileHash"] as? String) ?? (item["320hash"] as? String) ?? ""
                                guard !hash.isEmpty else { continue }
                                let rawName = (item["songname"] as? String) ?? (item["SongName"] as? String) ?? "Unknown"
                                let name = rawName.replacingOccurrences(of: "<em>", with: "").replacingOccurrences(of: "</em>", with: "")
                                let rawSinger = (item["singername"] as? String) ?? (item["SingerName"] as? String) ?? "酷狗音乐"
                                let singer = rawSinger.replacingOccurrences(of: "<em>", with: "").replacingOccurrences(of: "</em>", with: "")
                                let albumName = (item["album_name"] as? String) ?? (item["AlbumName"] as? String) ?? "酷狗搜索"
                                let albumId = (item["album_id"] as? String) ?? (item["AlbumID"] as? String) ?? ((item["album_id"] as? Int).map { String($0) } ?? "")
                                let durSec = Double((item["duration"] as? Int) ?? (item["Duration"] as? Int) ?? 210)
                                let mm = Int(durSec) / 60, ss = Int(durSec) % 60
                                var song = KOnSongItem(
                                    trackNumber: added + 1,
                                    title: name,
                                    titleRomaji: name,
                                    artist: singer,
                                    album: albumName.isEmpty ? "酷狗搜索" : albumName,
                                    category: .kugou,
                                    vocalistChar: "酷狗",
                                    durationFormatted: String(format: "%02d:%02d", mm, ss),
                                    approxDurationSeconds: max(10, durSec),
                                    fileURL: nil,
                                    isCustomImport: false,
                                    encryptedDataBlock: nil
                                )
                                song.kugouHash = hash
                                song.kugouAlbumId = albumId
                                self.playlist.append(song)
                                added += 1
                            }
                            if added > 0 { self.saveCachedTracks(for: .kugou) }
                            self.libraryStatusMessage = added > 0 ? "✅ 酷狗音乐加载了 \(added) 首歌曲，点击即播" : "⚠️ 酷狗未找到相关歌曲"
                        }
                        return
                    }
                }
                tryEndpoint(idx + 1, lastErr: err?.localizedDescription ?? "请重试")
            }.resume()
        }

        tryEndpoint(0, lastErr: "请重试")
    }

    private func playKugouTrack(hash: String, albumId: String, song: KOnSongItem) {
        self.libraryStatusMessage = "正在直连酷狗音频：\(song.title)..."
        let tok = extractKugouCookieParam("t").isEmpty ? extractKugouCookieParam("token") : extractKugouCookieParam("t")
        let uid = extractKugouCookieParam("KugooID").isEmpty ? extractKugouCookieParam("userid") : extractKugouCookieParam("KugooID")
        let dfid = kugouDeviceDfid()
        let mid = kugouDeviceMid()
        let lowerHash = hash.lowercased()

        func finishWithURL(_ u: URL?, statusIfFail: String = "⚠️ 酷狗该曲目暂无可用音源（请确认酷狗VIP登录是否有效）") {
            DispatchQueue.main.async { [weak self] in
                guard let self = self, self.currentSong?.id == song.id else { return }
                if let u = u {
                    self.playStreamURLInBuiltinPlayer(u, song: song)
                } else {
                    self.attemptCrossSourceFallback(for: song, failedSource: "kugou", fallbackError: statusIfFail)
                }
            }
        }

        func tryAnonymousFallback() {
            guard let url = URL(string: "http://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=\(hash)") else {
                finishWithURL(nil); return
            }
            var req = URLRequest(url: url, timeoutInterval: 10)
            req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148", forHTTPHeaderField: "User-Agent")
            if !kugouCookie.isEmpty { req.setValue(kugouCookie, forHTTPHeaderField: "Cookie") }
            URLSession.shared.dataTask(with: req) { data, _, _ in
                var playUrl: URL? = nil
                if let d = data,
                   let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
                    if let u = obj["url"] as? String, !u.isEmpty {
                        playUrl = URL(string: u)
                    } else if let backups = obj["backup_url"] as? [String], let b = backups.first(where: { !$0.isEmpty }) {
                        playUrl = URL(string: b)
                    }
                }
                finishWithURL(playUrl)
            }.resume()
        }

        func tryWebPlayGetData() {
            let vipParams = (!tok.isEmpty && !uid.isEmpty) ? "&token=\(tok)&userid=\(uid)" : ""
            let fbStr = "https://wwwapi.kugou.com/yy/index.php?r=play/getdata&hash=\(hash)&dfid=\(dfid)&mid=\(mid)&platid=4&album_id=\(albumId)\(vipParams)"
            guard let fbUrl = URL(string: fbStr) else { tryAnonymousFallback(); return }
            var fbReq = URLRequest(url: fbUrl, timeoutInterval: 10)
            fbReq.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", forHTTPHeaderField: "User-Agent")
            let cookieVal = !kugouCookie.isEmpty ? "\(kugouCookie); token=\(tok); userid=\(uid); dfid=\(dfid); kg_mid=\(mid)" : "kg_mid=\(mid); dfid=\(dfid)"
            fbReq.setValue(cookieVal, forHTTPHeaderField: "Cookie")
            URLSession.shared.dataTask(with: fbReq) { d2, _, _ in
                if let d2 = d2,
                   let obj2 = try? JSONSerialization.jsonObject(with: d2) as? [String: Any],
                   let dataObj = obj2["data"] as? [String: Any],
                   let u2 = dataObj["play_url"] as? String, !u2.isEmpty,
                   let url2 = URL(string: u2) {
                    let isFreePart = (dataObj["is_free_part"] as? Int) == 1
                    if isFreePart && !tok.isEmpty {
                        DispatchQueue.main.async {
                            self.libraryStatusMessage = "⚠️ 仅拿到试听片段：请在酷狗登录页使用【概念版App扫码登录】激活VIP完整音源"
                        }
                    }
                    finishWithURL(url2)
                    return
                }
                tryAnonymousFallback()
            }.resume()
        }

        func tryTrackerCdnV2(_ appidIdx: Int = 0) {
            guard !tok.isEmpty, !uid.isEmpty else { tryWebPlayGetData(); return }
            let trackerApps: [(String, String)] = [("3116", "411"), ("1005", "2"), ("1014", "4")]
            guard appidIdx < trackerApps.count else { tryWebPlayGetData(); return }
            let (appId, pid) = trackerApps[appidIdx]
            let tkKey = kgMd5Hex("\(lowerHash)kgcloudv2")
            let tkStr = "http://trackercdn.kugou.com/i/v2/?cmd=26&pid=\(pid)&hash=\(hash)&key=\(tkKey)&appid=\(appId)&vip=1&userid=\(uid)&token=\(tok)&behavior=play&mid=\(mid)&dfid=\(dfid)"
            guard let tkUrl = URL(string: tkStr) else { tryTrackerCdnV2(appidIdx + 1); return }
            var req = URLRequest(url: tkUrl, timeoutInterval: 8)
            req.setValue("Android15-1070-11083-46-0-DiscoveryCache-wifi", forHTTPHeaderField: "User-Agent")
            URLSession.shared.dataTask(with: req) { d, _, _ in
                if let d = d,
                   let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
                    let urls = (obj["url"] as? [String]) ?? ((obj["url"] as? String).map { [$0] } ?? [])
                    if let first = urls.first(where: { !$0.isEmpty }), let u = URL(string: first) {
                        finishWithURL(u)
                        return
                    }
                }
                tryTrackerCdnV2(appidIdx + 1)
            }.resume()
        }

        // 实测通过的酷狗概念版 (appid=3116, x-router=trackercdn.kugou.com, dfid="-") + 标准版 (1005) 级联拉取
        let safeDfid = "-"
        let hasVipAuth = (!tok.isEmpty && !uid.isEmpty)
        var v5Profiles: [(appid: String, cver: String, pid: String, freePart: String, isLite: Bool, useAuth: Bool)] = []
        if hasVipAuth {
            v5Profiles.append(("3116", "11430", "411", "0", true, true))
            v5Profiles.append(("3116", "11440", "411", "0", true, true))
            v5Profiles.append(("1005", "12569", "2", "0", false, true))
            v5Profiles.append(("3116", "11430", "411", "1", true, true))
        }
        v5Profiles.append(("3116", "11430", "411", "1", true, false))

        func tryV5Profile(_ idx: Int) {
            guard idx < v5Profiles.count else { tryTrackerCdnV2(0); return }
            let prof = v5Profiles[idx]
            let tsSec = "\(Int(Date().timeIntervalSince1970))"
            let uidVal = prof.useAuth ? uid : "0"
            let keySalt = prof.isLite ? "185672dd44712f60bb1736df5a377e82" : "57ae12eb6890223e355ccfcb74edf70d"
            let v5Key = kgMd5Hex("\(lowerHash)\(keySalt)\(prof.appid)\(mid)\(uidVal)")
            let pageId = prof.isLite ? "967177915" : "151369488"
            let ppageId = prof.isLite ? "356753938,823673182,967485191" : "463467626,350369493,788954147"
            var params: [String: String] = [
                "IsFreePart": prof.freePart,
                "album_audio_id": "0",
                "album_id": albumId.isEmpty ? "0" : albumId,
                "appid": prof.appid,
                "area_code": "1",
                "behavior": "play",
                "cdnBackup": "1",
                "clienttime": tsSec,
                "clientver": prof.cver,
                "cmd": "26",
                "dfid": safeDfid,
                "hash": lowerHash,
                "key": v5Key,
                "mid": mid,
                "module": "",
                "page_id": pageId,
                "pid": prof.pid,
                "pidversion": "3001",
                "ppage_id": ppageId,
                "quality": "128",
                "ssa_flag": "is_fromtrack",
                "uuid": "-",
                "version": prof.cver
            ]
            if prof.useAuth {
                params["token"] = tok
                params["userid"] = uid
            }
            guard let v5Url = signedKugouAndroidURL("https://gateway.kugou.com/v5/url", params: params, isLite: prof.isLite) else {
                tryV5Profile(idx + 1); return
            }
            var req = URLRequest(url: v5Url, timeoutInterval: 9)
            req.setValue("Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi", forHTTPHeaderField: "User-Agent")
            req.setValue("trackercdn.kugou.com", forHTTPHeaderField: "x-router")
            req.setValue("1", forHTTPHeaderField: "kg-rc")
            req.setValue("5d816a0", forHTTPHeaderField: "kg-thash")
            req.setValue("1", forHTTPHeaderField: "kg-rec")
            req.setValue("B9EDA08A64250DEFFBCADDEE00F8F25F", forHTTPHeaderField: "kg-rf")
            req.setValue(safeDfid, forHTTPHeaderField: "dfid")
            req.setValue(mid, forHTTPHeaderField: "mid")
            req.setValue(tsSec, forHTTPHeaderField: "clienttime")
            if prof.useAuth {
                req.setValue("token=\(tok); userid=\(uid); KUGOU_API_MID=\(mid); dfid=\(safeDfid)", forHTTPHeaderField: "Cookie")
            }
            URLSession.shared.dataTask(with: req) { d, _, _ in
                if let d = d,
                   let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
                    let urls = (obj["url"] as? [String]) ?? ((obj["url"] as? String).map { [$0] } ?? [])
                    let backups = (obj["backupUrl"] as? [String]) ?? []
                    if let first = (urls + backups).first(where: { !$0.isEmpty }), let u = URL(string: first) {
                        if prof.freePart == "1" {
                            DispatchQueue.main.async {
                                self.libraryStatusMessage = hasVipAuth
                                    ? "🎵 当前为试听段，请点击酷狗登录使用「概念版扫码」激活完整 VIP"
                                    : "🎵 正在试听酷狗曲目（登录酷狗概念版 VIP 可听完整版）"
                            }
                        }
                        finishWithURL(u)
                        return
                    }
                }
                tryV5Profile(idx + 1)
            }.resume()
        }
        tryV5Profile(0)
    }

    // MARK: - Timer Loops (节流降频，避免每 0.2s 触发整个 ContentView 重绘导致 iOS 卡顿)
    private func startProgressTimer() {
        playbackTimer?.invalidate()
        playbackTimer = Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { [weak self] _ in
            guard let self = self, self.isPlaying else { return }
            if let p = self.audioPlayer {
                let sec = p.currentTime
                if Int(sec) != Int(self.currentTime) {
                    self.currentTime = sec
                    if p.duration > 0 { self.progress = sec / p.duration }
                }
            } else if let sp = self.streamPlayer {
                let sec = CMTimeGetSeconds(sp.currentTime())
                if sec.isFinite && sec >= 0 && Int(sec) != Int(self.currentTime) {
                    self.currentTime = sec
                    if let item = sp.currentItem {
                        let dur = CMTimeGetSeconds(item.duration)
                        if dur.isFinite && dur > 0 {
                            if abs(self.duration - dur) > 0.5 { self.duration = dur }
                            self.progress = min(1.0, max(0.0, sec / dur))
                        }
                    }
                }
            }
        }
    }
    
    private func startRotationLoop() {
        rotationTimer?.invalidate()
        rotationTimer = Timer.scheduledTimer(withTimeInterval: 0.50, repeats: true) { [weak self] _ in
            guard let self = self, self.isPlaying, self.showMusicSheet else { return }
            self.discRotationDegrees = (self.discRotationDegrees + 9.0).truncatingRemainder(dividingBy: 360.0)
        }
    }
    
    // MARK: - Import Audio Files
    func importAudioFiles(from urls: [URL]) {
        let destDir = musicDocumentsDirectory
        var importCount = 0
        
        for url in urls {
            let shouldStop = url.startAccessingSecurityScopedResource()
            defer {
                if shouldStop { url.stopAccessingSecurityScopedResource() }
            }
            
            let filename = url.lastPathComponent
            let targetURL = destDir.appendingPathComponent(filename)
            do {
                if FileManager.default.fileExists(atPath: targetURL.path) {
                    try FileManager.default.removeItem(at: targetURL)
                }
                try FileManager.default.copyItem(at: url, to: targetURL)
                importCount += 1
            } catch {
                print("Error copying imported audio file \(filename): \(error)")
            }
        }
        
        setupAndScanLibrary()
        self.libraryStatusMessage = "成功导入 \(importCount) 首轻音音乐！"
    }
    
    func deleteSongFile(_ song: KOnSongItem) {
        guard let url = song.fileURL else { return }
        if song == currentSong && isPlaying {
            audioPlayer?.stop()
            isPlaying = false
        }
        try? FileManager.default.removeItem(at: url)
        setupAndScanLibrary()
        self.libraryStatusMessage = "已移除歌曲: \(song.title)"
    }

    func removeSongCache(_ song: KOnSongItem) {
        if song == currentSong {
            stopAllPlayers()
            isPlaying = false
            playbackTimer?.invalidate()
            updateNowPlayingInfo()
        }
        if let url = song.fileURL, url.path.contains("/Documents/") {
            try? FileManager.default.removeItem(at: url)
        }
        if let ytId = song.youtubeVideoId, !ytId.isEmpty {
            let tmpYT = FileManager.default.temporaryDirectory.appendingPathComponent("yt_\(ytId).m4a")
            try? FileManager.default.removeItem(at: tmpYT)
            ytStreamCache.removeValue(forKey: ytId)
        }
        if let idx = playlist.firstIndex(where: { $0.id == song.id }) {
            if song.isCustomImport || song.youtubeVideoId != nil || song.neteaseSongId != nil || song.kugouHash != nil {
                playlist.remove(at: idx)
            } else {
                playlist[idx].fileURL = nil
                playlist[idx].encryptedDataBlock = nil
                playlist[idx].encryptedContainerURL = nil
                playlist[idx].encryptedOffset = nil
                playlist[idx].encryptedLength = nil
            }
        }
        if currentSong?.id == song.id {
            currentSong = playlist.first(where: { $0.isAvailable }) ?? playlist.first
        }
        self.libraryStatusMessage = "🗑️ 已删除缓存: \(song.title)"
    }
    
    func formatTime(_ seconds: TimeInterval) -> String {
        let s = Int(max(0, seconds))
        let mins = s / 60
        let secs = s % 60
        return String(format: "%02d:%02d", mins, secs)
    }

    private func readEncryptedTrackSlice(from url: URL, offset: UInt64, length: Int) -> Data? {
        guard length > 0, length < 200 * 1024 * 1024 else { return nil }
        do {
            let handle = try FileHandle(forReadingFrom: url)
            defer { try? handle.close() }
            try handle.seek(toOffset: offset)
            return try handle.read(upToCount: length)
        } catch {
            return nil
        }
    }

    private func parseAndIndexEncryptedContainer(at url: URL, baseList: inout [KOnSongItem]) {
        // Stream ONLY the lightweight JSON header (< 256 KB) instead of loading the entire 150-300MB music_assets.dat into RAM!
        // Prevents immediate Jetsam OOM crash on free Sideload IPA builds without increased-memory-limit entitlement.
        let markerData = Data([0x48, 0x45, 0x41, 0x44, 0x45, 0x52, 0x5F, 0x45, 0x4E, 0x44, 0x0A]) // "HEADER_END\n"
        guard let attrs = try? FileManager.default.attributesOfItem(atPath: url.path),
              let totalFileSize = (attrs[.size] as? NSNumber)?.uint64Value,
              totalFileSize > UInt64(markerData.count) else { return }

        var headerBuf = Data()
        var headerEndRange: Range<Data.Index>? = nil
        do {
            let handle = try FileHandle(forReadingFrom: url)
            defer { try? handle.close() }
            let maxHeaderScan = 512 * 1024
            while headerBuf.count < maxHeaderScan {
                guard let chunk = try handle.read(upToCount: 32 * 1024), !chunk.isEmpty else { break }
                headerBuf.append(chunk)
                if let range = headerBuf.range(of: markerData) {
                    headerEndRange = range
                    break
                }
            }
        } catch {
            return
        }

        guard let headerEnd = headerEndRange else { return }
        let headerData = headerBuf.subdata(in: 0..<headerEnd.lowerBound)
        guard let headerStr = String(data: headerData, encoding: .utf8) else { return }
        let headerLines = headerStr.components(separatedBy: "\n")
        guard headerLines.first == "KON_ENC_MUSIC_V1", headerLines.count >= 2 else { return }
        let jsonStr = headerLines[1]
        guard let jsonData = jsonStr.data(using: .utf8),
              let items = try? JSONSerialization.jsonObject(with: jsonData) as? [[String: Any]] else { return }

        let binaryBaseOffset = UInt64(headerEnd.upperBound)
        for entry in items {
            guard let fname = entry["filename"] as? String,
                  let offset = entry["offset"] as? Int, offset >= 0,
                  let length = entry["length"] as? Int, length > 0 else { continue }
            let absStart = binaryBaseOffset + UInt64(offset)
            let absEnd = absStart + UInt64(length)
            guard absEnd <= totalFileSize else { continue }

            let lowerFname = fname.lowercased()
            if let idx = baseList.firstIndex(where: {
                let t = $0.title.lowercased()
                let r = $0.titleRomaji.lowercased()
                return lowerFname.contains(t) || lowerFname.contains(r) ||
                       (t.contains("cagayake") && lowerFname.contains("cagayake")) ||
                       (t.contains("lazy") && lowerFname.contains("lazy")) ||
                       (t.contains("fuwa") && lowerFname.contains("fuwa")) ||
                       (t.contains("maniac") && lowerFname.contains("maniac")) ||
                       (t.contains("listen") && lowerFname.contains("listen")) ||
                       (t.contains("miracle") && lowerFname.contains("miracle")) ||
                       (t.contains("thank you") && lowerFname.contains("thank you")) ||
                       (t.contains("u&i") && lowerFname.contains("u&i")) ||
                       (t.contains("相遇天使") && (lowerFname.contains("相遇天使") || lowerFname.contains("天使")))
            }) {
                baseList[idx].encryptedContainerURL = url
                baseList[idx].encryptedOffset = absStart
                baseList[idx].encryptedLength = length
            } else {
                let cleanTitle = (fname as NSString).deletingPathExtension
                var customItem = KOnSongItem(
                    trackNumber: baseList.count + 1,
                    title: cleanTitle,
                    titleRomaji: cleanTitle,
                    artist: "放课后茶会 / 内置曲库",
                    album: "放课后茶会 独立音乐馆",
                    category: .all,
                    vocalistChar: "放课后茶会",
                    durationFormatted: "--:--"
                )
                customItem.encryptedContainerURL = url
                customItem.encryptedOffset = absStart
                customItem.encryptedLength = length
                baseList.append(customItem)
            }
        }
    }

    // MARK: - 跨源自动兜底降级（酷狗 <-> 网易云 <-> 本地内置曲库）
    func attemptCrossSourceFallback(for song: KOnSongItem, failedSource: String, fallbackError: String) {
        if lastFallbackSongId == song.id {
            self.isPlaying = false
            self.libraryStatusMessage = fallbackError
            return
        }
        lastFallbackSongId = song.id

        // 1. 优先匹配本地已就绪同名曲目
        let cleanTitle = song.title.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if let localHit = self.playlist.first(where: {
            $0.id != song.id && ($0.fileURL != nil || $0.encryptedDataBlock != nil || $0.encryptedContainerURL != nil) &&
            ($0.title.lowercased().contains(cleanTitle) || cleanTitle.contains($0.title.lowercased()))
        }) {
            self.libraryStatusMessage = "🔄 音源受限，已自动切换本地内置曲库：\(localHit.title)"
            self.playSong(localHit)
            return
        }

        // 2. 酷狗受限时自动检索网易云同名直链兜底
        if failedSource == "kugou" {
            let query = "\(song.title) \(song.artist)".trimmingCharacters(in: .whitespacesAndNewlines)
            guard let enc = query.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed),
                  let url = URL(string: "https://music.163.com/api/search/get?s=\(enc)&type=1&limit=3") else {
                self.isPlaying = false
                self.libraryStatusMessage = fallbackError
                return
            }
            self.libraryStatusMessage = "🔄 酷狗暂受限，正在自动寻找网易云同名音源：\(song.title)..."
            var req = URLRequest(url: url, timeoutInterval: 8)
            req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", forHTTPHeaderField: "User-Agent")
            req.setValue("https://music.163.com/", forHTTPHeaderField: "Referer")
            URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
                guard let self = self else { return }
                var neId: String? = nil
                if let d = data,
                   let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                   let res = obj["result"] as? [String: Any],
                   let songs = res["songs"] as? [[String: Any]],
                   let first = songs.first,
                   let idNum = first["id"] {
                    neId = "\(idNum)"
                }
                DispatchQueue.main.async {
                    guard self.currentSong?.id == song.id else { return }
                    if let neId = neId, !neId.isEmpty {
                        self.libraryStatusMessage = "🔄 酷狗暂受限，已自动切至网易云同名音源：\(song.title)"
                        self.playNeteaseTrackWithAuth(id: neId, song: song)
                    } else {
                        self.isPlaying = false
                        self.libraryStatusMessage = fallbackError
                    }
                }
            }.resume()
            return
        }

        self.isPlaying = false
        self.libraryStatusMessage = fallbackError
    }

    // MARK: - 一键音乐接口健康体检（酷狗概念版 / 网易云 / YouTube Music）
    func runMusicApiHealthCheck() {
        guard !isCheckingApiHealth else { return }
        DispatchQueue.main.async {
            self.isCheckingApiHealth = true
            self.apiHealthSummary = "🩺 正在检测各大音源接口连通性与延迟..."
        }
        let targets: [(String, String)] = [
            ("酷狗概念版", "https://login-user.kugou.com/v2/qrcode?appid=3116&type=1&plat=4"),
            ("网易云", "https://music.163.com/api/search/get?s=k-on&type=1&limit=1"),
            ("YT Music", "https://music.youtube.com/")
        ]
        let group = DispatchGroup()
        var results = Array(repeating: "", count: targets.count)
        for (idx, item) in targets.enumerated() {
            group.enter()
            let t0 = Date()
            guard let u = URL(string: item.1) else {
                results[idx] = "\(item.0) 🔴"
                group.leave()
                continue
            }
            var req = URLRequest(url: u, timeoutInterval: 6)
            req.httpMethod = "GET"
            req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", forHTTPHeaderField: "User-Agent")
            URLSession.shared.dataTask(with: req) { _, resp, err in
                let ms = Int(Date().timeIntervalSince(t0) * 1000)
                if let http = resp as? HTTPURLResponse, err == nil, (200..<500).contains(http.statusCode) {
                    let dot = ms < 900 ? "🟢" : "🟡"
                    results[idx] = "\(item.0) \(dot)\(ms)ms"
                } else {
                    results[idx] = "\(item.0) 🔴不可达"
                }
                group.leave()
            }.resume()
        }
        group.notify(queue: .main) { [weak self] in
            guard let self = self else { return }
            self.isCheckingApiHealth = false
            self.apiHealthSummary = "🩺 " + results.joined(separator: " · ")
        }
    }
}

// MARK: - Audio Document Picker for SwiftUI
struct AudioDocumentPicker: UIViewControllerRepresentable {
    @ObservedObject var musicManager: KOnMusicManager
    @Environment(\.presentationMode) var presentationMode
    
    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        var types: [UTType] = [.audio, .mp3, .mpeg4Audio, .wav, .aiff, .movie]
        if let mp4Type = UTType(filenameExtension: "mp4") { types.append(mp4Type) }
        if let m4aType = UTType(filenameExtension: "m4a") { types.append(m4aType) }
        if let m4bType = UTType(filenameExtension: "m4b") { types.append(m4bType) }
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: true)
        picker.allowsMultipleSelection = true
        picker.delegate = context.coordinator
        return picker
    }
    
    func updateUIViewController(_ uiViewController: UIDocumentPickerViewController, context: Context) {}
    
    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }
    
    class Coordinator: NSObject, UIDocumentPickerDelegate {
        let parent: AudioDocumentPicker
        
        init(_ parent: AudioDocumentPicker) {
            self.parent = parent
        }
        
        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            parent.musicManager.importAudioFiles(from: urls)
            parent.presentationMode.wrappedValue.dismiss()
        }
        
        func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
            parent.presentationMode.wrappedValue.dismiss()
        }
    }
}

// MARK: - K-ON! Music Library Full Sheet View
struct KOnMusicLibraryView: View {
    @ObservedObject var musicManager: KOnMusicManager
    @Environment(\.presentationMode) var presentationMode
    @State private var showingDeleteAlert = false
    @State private var songToDelete: KOnSongItem? = nil
    
    var filteredPlaylist: [KOnSongItem] {
        var list = musicManager.playlist
        if musicManager.selectedCategory == .ready {
            list = list.filter { $0.isAvailable }
        } else if musicManager.selectedCategory == .imported {
            list = list.filter { $0.isCustomImport }
        } else if musicManager.selectedCategory != .all {
            list = list.filter { $0.category == musicManager.selectedCategory }
        }
        
        let kw = musicManager.searchKeyword.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if !kw.isEmpty {
            list = list.filter {
                $0.title.lowercased().contains(kw) ||
                $0.titleRomaji.lowercased().contains(kw) ||
                $0.artist.lowercased().contains(kw) ||
                $0.vocalistChar.lowercased().contains(kw) ||
                $0.album.lowercased().contains(kw)
            }
        }
        return list
    }
    
    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            VStack(spacing: 0) {
                KOnMusicLibraryHeaderView(
                    musicManager: musicManager,
                    onDismiss: { presentationMode.wrappedValue.dismiss() }
                )
                Divider().background(Color.white.opacity(0.15))
                KOnMusicTurntablePlayerView(musicManager: musicManager)
                Divider().background(Color.white.opacity(0.15))
                KOnMusicSearchAndFilterBarView(musicManager: musicManager)
                KOnMusicOnlineSearchSectionView(musicManager: musicManager)
                KOnMusicPlaylistScrollSectionView(
                    musicManager: musicManager,
                    filteredPlaylist: filteredPlaylist
                )
            }
        }
        .sheet(isPresented: $musicManager.showDocumentPicker) {
            AudioDocumentPicker(musicManager: musicManager)
        }
    }
}

private struct KOnMusicLibraryHeaderView: View {
    @ObservedObject var musicManager: KOnMusicManager
    let onDismiss: () -> Void

    var body: some View {
        HStack {
            HStack(spacing: 6) {
                Image(systemName: "music.note.list")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundColor(httGold)
                VStack(alignment: .leading, spacing: 1) {
                    Text("放课后茶会 · 轻音音乐馆")
                        .font(.system(size: 15, weight: .black))
                        .foregroundColor(httCream)
                    Text("K-ON! 专属独立音乐库 (与导航音频独立)")
                        .font(.system(size: 9, weight: .medium))
                        .foregroundColor(.gray)
                }
            }
            Spacer()
            Button(action: { musicManager.showDocumentPicker = true }) {
                HStack(spacing: 3) {
                    Image(systemName: "square.and.arrow.down.fill")
                        .font(.system(size: 11, weight: .bold))
                    Text("导入音乐")
                        .font(.system(size: 11, weight: .black))
                }
                .foregroundColor(.black)
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(httGold)
                .cornerRadius(8)
            }
            Button(action: onDismiss) {
                Image(systemName: "xmark.circle.fill")
                    .font(.system(size: 20))
                    .foregroundColor(.gray)
            }
            .padding(.leading, 6)
        }
        .padding(.horizontal, 14)
        .padding(.top, 12)
        .padding(.bottom, 8)
        .background(httDarkPanel)
    }
}

private struct KOnMusicVinylDiscView: View {
    let rotationDegrees: Double

    var body: some View {
        ZStack {
            Circle()
                .fill(Color.black)
                .frame(width: 86, height: 86)
                .overlay(Circle().stroke(httGold.opacity(0.8), lineWidth: 2))
                .shadow(color: httGold.opacity(0.3), radius: 6)
            Circle()
                .stroke(Color.white.opacity(0.12), lineWidth: 1)
                .frame(width: 72, height: 72)
            Circle()
                .stroke(Color.white.opacity(0.12), lineWidth: 1)
                .frame(width: 58, height: 58)
            Circle()
                .fill(httCrimson)
                .frame(width: 32, height: 32)
                .overlay(Circle().stroke(httGold, lineWidth: 1.5))
            Image(systemName: "music.note")
                .font(.system(size: 13, weight: .bold))
                .foregroundColor(httCream)
        }
        .rotationEffect(.degrees(rotationDegrees))
    }
}

private struct KOnMusicNowPlayingMetaView: View {
    @ObservedObject var musicManager: KOnMusicManager

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(musicManager.currentSong?.title ?? "放课后茶会音乐全集")
                .font(.system(size: 15, weight: .black))
                .foregroundColor(httCream)
                .lineLimit(1)
            Text(musicManager.currentSong?.artist ?? "放课后茶会 / HTT")
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(httGold)
                .lineLimit(1)
            if let cur = musicManager.currentSong {
                HStack(spacing: 6) {
                    Text(cur.album)
                        .font(.system(size: 9, weight: .medium))
                        .foregroundColor(.gray)
                        .lineLimit(1)
                    Text(cur.isAvailable ? "● 已就绪" : "○ 待导入")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundColor(cur.isAvailable ? .green : .orange)
                }
            }
            if !musicManager.libraryStatusMessage.isEmpty {
                Text(musicManager.libraryStatusMessage)
                    .font(.system(size: 9, weight: .medium))
                    .foregroundColor(httGold.opacity(0.9))
                    .lineLimit(2)
            }
            KOnMusicApiHealthRowView(musicManager: musicManager)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct KOnMusicApiHealthRowView: View {
    @ObservedObject var musicManager: KOnMusicManager

    var body: some View {
        HStack(spacing: 6) {
            Button(action: { musicManager.runMusicApiHealthCheck() }) {
                Text(musicManager.isCheckingApiHealth ? "🩺 体检中..." : "🩺 接口体检")
                    .font(.system(size: 9, weight: .bold))
                    .foregroundColor(.black)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 3)
                    .background(Color.green.opacity(0.85))
                    .cornerRadius(6)
            }
            if !musicManager.apiHealthSummary.isEmpty {
                Text(musicManager.apiHealthSummary)
                    .font(.system(size: 8, weight: .medium))
                    .foregroundColor(.white.opacity(0.85))
                    .lineLimit(1)
            }
        }
    }
}

private struct KOnMusicPlaybackControlsRowView: View {
    @ObservedObject var musicManager: KOnMusicManager

    var body: some View {
        HStack(spacing: 24) {
            Button(action: { musicManager.togglePlayMode() }) {
                HStack(spacing: 3) {
                    Image(systemName: musicManager.playMode.iconName)
                        .font(.system(size: 12, weight: .bold))
                    Text(musicManager.playMode.rawValue)
                        .font(.system(size: 9, weight: .heavy))
                }
                .foregroundColor(httGold)
                .padding(.horizontal, 7)
                .padding(.vertical, 4)
                .background(Color.white.opacity(0.08))
                .cornerRadius(6)
            }
            Button(action: { musicManager.previousTrack() }) {
                Image(systemName: "backward.fill")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundColor(httCream)
            }
            Button(action: { musicManager.playOrPause() }) {
                ZStack {
                    Circle()
                        .fill(httCrimson)
                        .frame(width: 48, height: 48)
                        .overlay(Circle().stroke(httGold, lineWidth: 2))
                        .shadow(color: httGold.opacity(0.4), radius: 5)
                    Image(systemName: musicManager.isPlaying ? "pause.fill" : "play.fill")
                        .font(.system(size: 20, weight: .black))
                        .foregroundColor(httCream)
                }
            }
            Button(action: { musicManager.nextTrack() }) {
                Image(systemName: "forward.fill")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundColor(httCream)
            }
            Button(action: { musicManager.autoDuckEnabled.toggle() }) {
                HStack(spacing: 3) {
                    Image(systemName: musicManager.autoDuckEnabled ? "speaker.slash.fill" : "speaker.fill")
                        .font(.system(size: 11, weight: .bold))
                    Text(musicManager.autoDuckEnabled ? "避让开" : "避让关")
                        .font(.system(size: 9, weight: .heavy))
                }
                .foregroundColor(musicManager.autoDuckEnabled ? .green : .gray)
                .padding(.horizontal, 6)
                .padding(.vertical, 3)
                .background(Color.white.opacity(0.08))
                .cornerRadius(6)
            }
        }
        .padding(.bottom, 6)
    }
}

private struct KOnMusicTurntablePlayerView: View {
    @ObservedObject var musicManager: KOnMusicManager

    var body: some View {
        VStack(spacing: 8) {
            HStack(spacing: 16) {
                KOnMusicVinylDiscView(rotationDegrees: musicManager.discRotationDegrees)
                KOnMusicNowPlayingMetaView(musicManager: musicManager)
            }
            .padding(.horizontal, 14)
            .padding(.top, 8)

            VStack(spacing: 2) {
                Slider(value: Binding(
                    get: { musicManager.progress },
                    set: { musicManager.seek(to: $0) }
                ), in: 0...1)
                .accentColor(httGold)
                HStack {
                    Text(musicManager.formatTime(musicManager.currentTime))
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundColor(.gray)
                    Spacer()
                    Text(musicManager.formatTime(musicManager.duration))
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundColor(.gray)
                }
            }
            .padding(.horizontal, 14)

            KOnMusicPlaybackControlsRowView(musicManager: musicManager)
        }
        .background(Color.black.opacity(0.85))
    }
}

private struct KOnMusicSearchAndFilterBarView: View {
    @ObservedObject var musicManager: KOnMusicManager

    var body: some View {
        VStack(spacing: 6) {
            HStack {
                Image(systemName: "magnifyingglass")
                    .foregroundColor(.gray)
                TextField("搜索轻音名曲 / 角色 / 专辑...", text: $musicManager.searchKeyword)
                    .font(.system(size: 12))
                    .foregroundColor(.white)
                if !musicManager.searchKeyword.isEmpty {
                    Button(action: { musicManager.searchKeyword = "" }) {
                        Image(systemName: "xmark.circle.fill").foregroundColor(.gray)
                    }
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(Color.white.opacity(0.08))
            .cornerRadius(8)
            .padding(.horizontal, 12)

            HStack(spacing: 6) {
                ForEach(MusicCategoryFilter.allCases) { cat in
                    Button(action: {
                        musicManager.selectedCategory = cat
                        musicManager.searchResultPage = 0
                        if cat == .all || cat == .ready || cat == .imported {
                            musicManager.isSearchPaginationActive = false
                        }
                    }) {
                        Text(cat.rawValue)
                            .font(.system(size: 11, weight: .bold))
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(musicManager.selectedCategory == cat ? httCrimson : Color.white.opacity(0.08))
                            .foregroundColor(musicManager.selectedCategory == cat ? httGold : .gray)
                            .cornerRadius(6)
                    }
                }
                Spacer()
            }
            .padding(.horizontal, 12)
        }
        .padding(.vertical, 6)
        .background(httDarkPanel)
    }
}

private struct KOnMusicOnlineAuthButtonView: View {
    @ObservedObject var musicManager: KOnMusicManager

    private var isLoggedIn: Bool {
        if musicManager.selectedCategory == .netease { return !musicManager.neteaseCookie.isEmpty }
        if musicManager.selectedCategory == .kugou { return !musicManager.kugouCookie.isEmpty }
        return !musicManager.ytSapisid.isEmpty
    }

    var body: some View {
        Button(action: {
            if musicManager.selectedCategory == .netease {
                if musicManager.neteaseCookie.isEmpty { musicManager.showNeteaseLoginSheet = true }
                else { musicManager.logoutNetease() }
            } else if musicManager.selectedCategory == .kugou {
                if musicManager.kugouCookie.isEmpty { musicManager.showKugouLoginSheet = true }
                else { musicManager.logoutKugou() }
            } else {
                if musicManager.ytSapisid.isEmpty { musicManager.showYouTubeLoginSheet = true }
                else { musicManager.logoutYouTube() }
            }
        }) {
            Text(isLoggedIn ? "已登" : "登录")
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(.white)
                .padding(.horizontal, 9).padding(.vertical, 7)
                .background(isLoggedIn ? Color.green.opacity(0.75) : Color.red.opacity(0.85))
                .cornerRadius(8)
        }
        .background(
            ZStack {
                Color.clear
                    .sheet(isPresented: $musicManager.showNeteaseLoginSheet) {
                        KOnNeteaseQRLoginSheet(musicManager: musicManager)
                    }
                Color.clear
                    .sheet(isPresented: $musicManager.showKugouLoginSheet) {
                        KOnKugouAuthSyncSheet(musicManager: musicManager)
                    }
                Color.clear
                    .sheet(isPresented: $musicManager.showYouTubeLoginSheet) {
                        KOnYouTubeAuthSyncSheet(musicManager: musicManager)
                    }
            }
        )
    }
}

private struct KOnMusicOnlinePlaylistsBarView: View {
    @ObservedObject var musicManager: KOnMusicManager

    private var playlists: [(id: String, name: String)] {
        if musicManager.selectedCategory == .netease { return musicManager.neteaseUserPlaylists }
        if musicManager.selectedCategory == .kugou { return musicManager.kugouUserPlaylists }
        if musicManager.selectedCategory == .youtube { return musicManager.ytUserPlaylists }
        return []
    }

    var body: some View {
        if !playlists.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(playlists, id: \.id) { pl in
                        Button(action: {
                            if musicManager.selectedCategory == .netease {
                                musicManager.fetchNeteasePlaylistById(pl.id)
                            } else if musicManager.selectedCategory == .kugou {
                                musicManager.fetchKugouPlaylistById(pl.id)
                            } else {
                                musicManager.fetchEmbeddedYouTubePlaylist(pl.id)
                            }
                        }) {
                            Text("📁 \(pl.name)")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundColor(httGold)
                                .padding(.horizontal, 8).padding(.vertical, 4)
                                .background(Color.white.opacity(0.1)).cornerRadius(8)
                        }
                    }
                }
            }
        }
    }
}

private struct KOnMusicOnlineSearchSectionView: View {
    @ObservedObject var musicManager: KOnMusicManager

    private var isOnlineCategory: Bool {
        musicManager.selectedCategory == .youtube ||
        musicManager.selectedCategory == .netease ||
        musicManager.selectedCategory == .kugou
    }

    private var placeholder: String {
        if musicManager.selectedCategory == .youtube { return "搜歌名/歌手 或 粘贴YT歌单链接" }
        if musicManager.selectedCategory == .kugou { return "搜酷狗歌名 / 歌手..." }
        return "搜歌名/歌手 或 粘贴网易云歌单ID"
    }

    var body: some View {
        if isOnlineCategory {
            VStack(spacing: 6) {
                HStack(spacing: 6) {
                    TextField(placeholder, text: $musicManager.onlineInputText)
                        .textFieldStyle(.roundedBorder)
                        .font(.system(size: 12))
                    Button(action: {
                        if musicManager.selectedCategory == .youtube {
                            musicManager.fetchEmbeddedYouTubePlaylist(musicManager.onlineInputText)
                        } else if musicManager.selectedCategory == .kugou {
                            musicManager.searchKugouSongs(musicManager.onlineInputText)
                        } else {
                            musicManager.fetchEmbeddedNetease(musicManager.onlineInputText)
                        }
                    }) {
                        Text(musicManager.isFetchingOnline ? "搜索中" : "搜歌/拉取")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundColor(.black)
                            .padding(.horizontal, 10).padding(.vertical, 7)
                            .background(httGold).cornerRadius(8)
                    }
                    .disabled(musicManager.isFetchingOnline)
                    KOnMusicOnlineAuthButtonView(musicManager: musicManager)
                }
                KOnMusicOnlinePlaylistsBarView(musicManager: musicManager)
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 6)
        }
    }
}

private struct KOnMusicSongRowView: View {
    @ObservedObject var musicManager: KOnMusicManager
    let song: KOnSongItem

    private var isCurrent: Bool { song == musicManager.currentSong }

    var body: some View {
        HStack(spacing: 10) {
            Text(String(format: "%02d", song.trackNumber))
                .font(.system(size: 11, weight: .bold, design: .monospaced))
                .foregroundColor(isCurrent ? httGold : .gray)
                .frame(width: 22)

            VStack(alignment: .leading, spacing: 2) {
                Text(song.title)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(isCurrent ? httGold : httCream)
                    .lineLimit(1)
                Text("\(song.artist) · \(song.album)")
                    .font(.system(size: 10))
                    .foregroundColor(.gray)
                    .lineLimit(1)
            }

            Spacer()

            if song.isAvailable {
                KOnMusicAvailableSongActionsView(musicManager: musicManager, song: song)
            } else {
                Text("待放入")
                    .font(.system(size: 9, weight: .bold))
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.white.opacity(0.08))
                    .foregroundColor(.gray)
                    .cornerRadius(4)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(isCurrent ? httCrimson.opacity(0.3) : Color.black.opacity(0.3))
        .cornerRadius(8)
        .contentShape(Rectangle())
        .onTapGesture {
            if song.isAvailable {
                musicManager.toggleOrPlaySong(song)
            } else {
                musicManager.libraryStatusMessage = "【\(song.title)】请先放入音频文件"
            }
        }
    }
}

private struct KOnMusicAvailableSongActionsView: View {
    @ObservedObject var musicManager: KOnMusicManager
    let song: KOnSongItem

    var body: some View {
        HStack(spacing: 6) {
            Text(song.durationFormatted)
                .font(.system(size: 10, weight: .bold, design: .monospaced))
                .foregroundColor(.gray)

            if musicManager.selectedCategory == .ready {
                Button(action: { musicManager.removeSongCache(song) }) {
                    Text("删除缓存")
                        .font(.system(size: 10, weight: .bold))
                        .foregroundColor(.white)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 4)
                        .background(Color.red.opacity(0.75))
                        .cornerRadius(6)
                }
                .buttonStyle(PlainButtonStyle())
            }

            Button(action: { musicManager.toggleOrPlaySong(song) }) {
                Image(systemName: (song == musicManager.currentSong && musicManager.isPlaying) ? "pause.circle.fill" : "play.circle.fill")
                    .font(.system(size: 22))
                    .foregroundColor(httGold)
                    .padding(.leading, 4)
                    .padding(.vertical, 2)
            }
            .buttonStyle(PlainButtonStyle())
        }
    }
}

private struct KOnMusicPaginationBarView: View {
    @ObservedObject var musicManager: KOnMusicManager
    let safePage: Int
    let totalPages: Int
    let totalCount: Int

    var body: some View {
        HStack(spacing: 12) {
            Button(action: {
                if safePage > 0 { musicManager.searchResultPage = safePage - 1 }
            }) {
                Text("◀ 上一页")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundColor(safePage > 0 ? .black : .gray)
                    .padding(.horizontal, 14).padding(.vertical, 7)
                    .background(safePage > 0 ? httGold : Color.white.opacity(0.08))
                    .cornerRadius(8)
            }
            .disabled(safePage == 0)

            Spacer()
            Text("第 \(safePage + 1) / \(totalPages) 页（共 \(totalCount) 首）")
                .font(.system(size: 11, weight: .bold, design: .monospaced))
                .foregroundColor(httGold)
            Spacer()

            Button(action: {
                if safePage + 1 < totalPages { musicManager.searchResultPage = safePage + 1 }
            }) {
                Text("下一页 ▶")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundColor(safePage + 1 < totalPages ? .black : .gray)
                    .padding(.horizontal, 14).padding(.vertical, 7)
                    .background(safePage + 1 < totalPages ? httGold : Color.white.opacity(0.08))
                    .cornerRadius(8)
            }
            .disabled(safePage + 1 >= totalPages)
        }
        .padding(.top, 10)
        .padding(.horizontal, 4)
    }
}

private struct KOnMusicImportHelpBannerView: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 4) {
                Image(systemName: "folder.fill")
                    .foregroundColor(httGold)
                Text("如何将「轻音音乐.7z」导入 App：")
                    .font(.system(size: 11, weight: .black))
                    .foregroundColor(httGold)
            }
            Text("① 解压电脑或手机上的「轻音音乐.7z」获得音频文件（.mp3 / .flac / .m4a）。\n② 打开手机「文件」App →「我的 iPhone」→ 找到「放课后茶会伴侣」目录，将解压后的音乐放入「Music」文件夹内。\n③ 或直接点击本页右上角「导入音乐」按钮，批量选择解压出的歌曲文件即可秒级载入！")
                .font(.system(size: 10))
                .foregroundColor(.gray)
                .lineSpacing(2)
        }
        .padding(10)
        .background(Color.white.opacity(0.05))
        .cornerRadius(8)
        .padding(.horizontal, 12)
        .padding(.top, 10)
        .padding(.bottom, 25)
    }
}

private struct KOnMusicPlaylistScrollSectionView: View {
    @ObservedObject var musicManager: KOnMusicManager
    let filteredPlaylist: [KOnSongItem]

    var body: some View {
        let isOnline = musicManager.selectedCategory == .youtube ||
            musicManager.selectedCategory == .netease ||
            musicManager.selectedCategory == .kugou
        let isPaginating = musicManager.isSearchPaginationActive && isOnline && filteredPlaylist.count > musicManager.searchPageSize
        let totalPages = max(1, (filteredPlaylist.count + musicManager.searchPageSize - 1) / musicManager.searchPageSize)
        let safePage = min(max(0, musicManager.searchResultPage), totalPages - 1)
        let displayedPlaylist: [KOnSongItem] = isPaginating
            ? Array(filteredPlaylist[(safePage * musicManager.searchPageSize)..<min(filteredPlaylist.count, (safePage + 1) * musicManager.searchPageSize)])
            : filteredPlaylist

        ScrollView {
            LazyVStack(spacing: 4) {
                ForEach(displayedPlaylist) { song in
                    KOnMusicSongRowView(musicManager: musicManager, song: song)
                }
                if isPaginating {
                    KOnMusicPaginationBarView(
                        musicManager: musicManager,
                        safePage: safePage,
                        totalPages: totalPages,
                        totalCount: filteredPlaylist.count
                    )
                }
                if !isOnline {
                    KOnMusicImportHelpBannerView()
                }
            }
            .padding(.vertical, 6)
        }
    }
}

// MARK: - Floating Mini-Player Bar (Displayed on HUD/Cockpit)
struct KOnMusicMiniPlayerBar: View {
    @ObservedObject var musicManager = KOnMusicManager.shared
    
    var body: some View {
        HStack(spacing: 10) {
            // Left area: Tap to open full music library sheet
            Button(action: {
                musicManager.showMusicSheet = true
            }) {
                HStack(spacing: 10) {
                    // Spinning vinyl mini icon
                    ZStack {
                        Circle()
                            .fill(Color.black)
                            .frame(width: 32, height: 32)
                            .overlay(Circle().stroke(httGold, lineWidth: 1.5))
                        
                        Circle()
                            .fill(httCrimson)
                            .frame(width: 12, height: 12)
                        
                        Image(systemName: "music.note")
                            .font(.system(size: 9, weight: .black))
                            .foregroundColor(httCream)
                    }
                    .rotationEffect(.degrees(musicManager.discRotationDegrees))
                    
                    VStack(alignment: .leading, spacing: 1) {
                        Text(musicManager.currentSong?.title ?? "放课后茶会音乐库")
                            .font(.system(size: 11, weight: .black))
                            .foregroundColor(httCream)
                            .lineLimit(1)
                        let totalDur = musicManager.duration > 0 ? musicManager.duration : (musicManager.currentSong?.approxDurationSeconds ?? 250)
                        Text("\(musicManager.currentSong?.vocalistChar ?? "HTT") · \(musicManager.formatTime(musicManager.currentTime)) / \(musicManager.formatTime(totalDur))")
                            .font(.system(size: 9, weight: .medium, design: .monospaced))
                            .foregroundColor(httGold)
                            .lineLimit(1)
                    }
                    
                    Spacer(minLength: 4)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(PlainButtonStyle())
            
            // Play Mode Switcher Button (列表循环 / 单曲循环 / 随机播放)
            Button(action: {
                musicManager.togglePlayMode()
            }) {
                HStack(spacing: 2) {
                    Image(systemName: musicManager.playMode.iconName)
                        .font(.system(size: 11, weight: .bold))
                    Text(musicManager.playMode.shortLabel)
                        .font(.system(size: 9, weight: .heavy))
                }
                .foregroundColor(httGold)
                .padding(.horizontal, 6)
                .padding(.vertical, 4)
                .background(Color.white.opacity(0.10))
                .cornerRadius(6)
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(httGold.opacity(0.45), lineWidth: 0.8))
            }
            .buttonStyle(PlainButtonStyle())
            
            // Play / Pause button (Independent sibling button, never swallowed by outer tap!)
            Button(action: {
                musicManager.playOrPause()
            }) {
                Image(systemName: musicManager.isPlaying ? "pause.circle.fill" : "play.circle.fill")
                    .font(.system(size: 24))
                    .foregroundColor(httGold)
                    .padding(.horizontal, 2)
            }
            .buttonStyle(PlainButtonStyle())
            
            // Next track button
            Button(action: {
                musicManager.nextTrack()
            }) {
                Image(systemName: "forward.fill")
                    .font(.system(size: 15))
                    .foregroundColor(httCream)
                    .padding(.horizontal, 4)
            }
            .buttonStyle(PlainButtonStyle())
            
            // Expand sheet button
            Button(action: {
                musicManager.showMusicSheet = true
            }) {
                Image(systemName: "chevron.up")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(.gray)
                    .padding(.leading, 2)
            }
            .buttonStyle(PlainButtonStyle())
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(
            RoundedRectangle(cornerRadius: 12)
                .fill(Color.black.opacity(0.9))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(httGold.opacity(0.8), lineWidth: 1.2))
                .shadow(color: .black.opacity(0.5), radius: 6)
        )
    }
}


// MARK: - 网易云扫码登录控制器（独立引用类型 + ephemeral 零污染会话 + 切回前台立刻检测）
final class KOnNeteaseQRController: ObservableObject {
    @Published var qrImage: UIImage? = nil
    @Published var tipText: String = "正在生成网易云登录二维码..."
    @Published var loginCompletedCookie: String? = nil

    private var qrKey: String = ""
    private var pollTimer: Timer? = nil
    private var isChecking: Bool = false
    private let session: URLSession = {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        cfg.httpCookieAcceptPolicy = .always
        cfg.httpShouldSetCookies = true
        return URLSession(configuration: cfg)
    }()

    deinit { stopPolling() }

    func stopPolling() {
        pollTimer?.invalidate()
        pollTimer = nil
    }

    private func generateQRCode(from string: String) -> UIImage? {
        let data = Data(string.utf8)
        guard let filter = CIFilter(name: "CIQRCodeGenerator") else { return nil }
        filter.setValue(data, forKey: "inputMessage")
        filter.setValue("M", forKey: "inputCorrectionLevel")
        let transform = CGAffineTransform(scaleX: 10, y: 10)
        guard let output = filter.outputImage?.transformed(by: transform) else { return nil }
        let ctx = CIContext()
        guard let cg = ctx.createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cg)
    }

    func startQRLogin() {
        stopPolling()
        qrKey = ""
        qrImage = nil
        loginCompletedCookie = nil
        tipText = "正在生成网易云登录二维码..."
        let ts = Int(Date().timeIntervalSince1970 * 1000)
        guard let url = URL(string: "https://music.163.com/api/login/qrcode/unikey?_t=\(ts)") else { return }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 10)
        req.httpMethod = "POST"
        req.httpBody = "type=1".data(using: .utf8)
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        req.setValue("https://music.163.com/", forHTTPHeaderField: "Referer")
        req.setValue("os=pc; appver=2.9.7", forHTTPHeaderField: "Cookie")
        req.setValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36", forHTTPHeaderField: "User-Agent")
        session.dataTask(with: req) { [weak self] data, _, _ in
            guard let self = self else { return }
            guard let d = data,
                  let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                  let key = obj["unikey"] as? String, !key.isEmpty else {
                DispatchQueue.main.async { self.tipText = "⚠️ 二维码获取失败，请点下方「刷新二维码」" }
                return
            }
            let img = self.generateQRCode(from: "https://music.163.com/login?codekey=\(key)")
            DispatchQueue.main.async {
                self.qrKey = key
                self.qrImage = img
                self.tipText = "请用手机【网易云音乐 App】扫码并点确认登录♪"
                self.stopPolling()
                self.pollTimer = Timer.scheduledTimer(withTimeInterval: 1.8, repeats: true) { [weak self] _ in
                    self?.checkNow()
                }
            }
        }.resume()
    }

    func checkNow() {
        let currentKey = qrKey
        guard !currentKey.isEmpty, !isChecking, loginCompletedCookie == nil else { return }
        let ts = Int(Date().timeIntervalSince1970 * 1000)
        guard let url = URL(string: "https://music.163.com/api/login/qrcode/client/login?_t=\(ts)") else { return }
        isChecking = true
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 8)
        req.httpMethod = "POST"
        let encKey = currentKey.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? currentKey
        req.httpBody = "key=\(encKey)&type=1".data(using: .utf8)
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        req.setValue("https://music.163.com/", forHTTPHeaderField: "Referer")
        req.setValue("os=pc; appver=2.9.7", forHTTPHeaderField: "Cookie")
        req.setValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36", forHTTPHeaderField: "User-Agent")
        session.dataTask(with: req) { [weak self] data, resp, _ in
            guard let self = self else { return }
            defer { DispatchQueue.main.async { self.isChecking = false } }
            guard let d = data,
                  let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
            let code: Int = (obj["code"] as? Int) ?? Int(obj["code"] as? String ?? "") ?? 0
            if code == 803 {
                var cookieMap: [String: String] = [:]
                if let http = resp as? HTTPURLResponse, let u = http.url {
                    var strFields: [String: String] = [:]
                    for (k, v) in http.allHeaderFields {
                        strFields["\(k)"] = "\(v)"
                    }
                    for c in HTTPCookie.cookies(withResponseHeaderFields: strFields, for: u) {
                        cookieMap[c.name] = c.value
                    }
                    for c in (self.session.configuration.httpCookieStorage?.cookies(for: u) ?? []) {
                        if !c.value.isEmpty { cookieMap[c.name] = c.value }
                    }
                    for c in (HTTPCookieStorage.shared.cookies(for: u) ?? []) {
                        if cookieMap[c.name] == nil && !c.value.isEmpty { cookieMap[c.name] = c.value }
                    }
                }
                if let rawCk = obj["cookie"] as? String, !rawCk.isEmpty {
                    for part in rawCk.components(separatedBy: ";") {
                        let trimmed = part.trimmingCharacters(in: .whitespaces)
                        if let eq = trimmed.firstIndex(of: "=") {
                            let k = String(trimmed[..<eq]).trimmingCharacters(in: .whitespaces)
                            let v = String(trimmed[trimmed.index(after: eq)...]).trimmingCharacters(in: .whitespaces)
                            if !k.isEmpty && !v.isEmpty { cookieMap[k] = v }
                        }
                    }
                }
                let cookieStr = cookieMap.map { "\($0.key)=\($0.value)" }.joined(separator: "; ")
                DispatchQueue.main.async {
                    self.stopPolling()
                    self.tipText = "✅ 网易云授权成功，正在跳转..."
                    self.loginCompletedCookie = cookieStr.isEmpty ? "os=pc" : cookieStr
                }
            } else if code == 802 {
                DispatchQueue.main.async { self.tipText = "✅ 已扫码(802)，请在网易云点【确认登录】♪" }
            } else if code == 800 {
                DispatchQueue.main.async {
                    self.stopPolling()
                    self.tipText = "⚠️ 二维码已过期(800)，请点下方「🔄 刷新二维码」"
                }
            }
        }.resume()
    }
}

struct KOnNeteaseQRLoginSheet: View {
    @ObservedObject var musicManager: KOnMusicManager
    @StateObject private var controller = KOnNeteaseQRController()
    @Environment(\.presentationMode) var presentationMode
    @Environment(\.scenePhase) private var scenePhase
    @State private var useWebLogin: Bool = false

    var body: some View {
        ZStack {
            Color(red: 0.08, green: 0.08, blue: 0.11).ignoresSafeArea()
            VStack(spacing: 14) {
                Text("网易云音乐账号登录").font(.headline).foregroundColor(.white)
                KOnNeteaseQRLoginBodyContentView(
                    musicManager: musicManager,
                    controller: controller,
                    useWebLogin: $useWebLogin,
                    onDismiss: { presentationMode.wrappedValue.dismiss() }
                )
                KOnNeteaseQRLoginActionsRowView(
                    musicManager: musicManager,
                    controller: controller,
                    useWebLogin: $useWebLogin,
                    onDismiss: { presentationMode.wrappedValue.dismiss() }
                )
            }
            .padding()
        }
        .onAppear { controller.startQRLogin() }
        .onDisappear { controller.stopPolling() }
        .onChange(of: scenePhase) { newPhase in
            if newPhase == .active && !useWebLogin {
                controller.checkNow()
            }
        }
        .onChange(of: controller.loginCompletedCookie) { ck in
            guard let cookie = ck, !cookie.isEmpty else { return }
            musicManager.saveNeteaseLogin(cookie: cookie)
            musicManager.showNeteaseLoginSheet = false
            presentationMode.wrappedValue.dismiss()
        }
    }
}

private struct KOnNeteaseQRLoginBodyContentView: View {
    @ObservedObject var musicManager: KOnMusicManager
    @ObservedObject var controller: KOnNeteaseQRController
    @Binding var useWebLogin: Bool
    let onDismiss: () -> Void

    var body: some View {
        if useWebLogin {
            VStack(spacing: 10) {
                KOnNeteaseWebLoginView { cookieStr in
                    musicManager.saveNeteaseLogin(cookie: cookieStr)
                    musicManager.showNeteaseLoginSheet = false
                    onDismiss()
                }
                .frame(maxWidth: .infinity, maxHeight: 420)
                .cornerRadius(12)
                Button("返回扫码登录") { useWebLogin = false; controller.startQRLogin() }
                    .foregroundColor(.yellow).font(.caption)
            }
        } else {
            VStack(spacing: 10) {
                if let img = controller.qrImage {
                    Image(uiImage: img)
                        .interpolation(.none)
                        .resizable()
                        .frame(width: 200, height: 200)
                        .background(Color.white)
                        .cornerRadius(12)
                } else {
                    ProgressView().tint(.white)
                }
                Text(controller.tipText).font(.caption).foregroundColor(.yellow).multilineTextAlignment(.center)
            }
        }
    }
}

private struct KOnNeteaseQRLoginActionsRowView: View {
    @ObservedObject var musicManager: KOnMusicManager
    @ObservedObject var controller: KOnNeteaseQRController
    @Binding var useWebLogin: Bool
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            if !useWebLogin {
                Button("🔄 刷新") { controller.startQRLogin() }
                    .foregroundColor(.white)
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .background(Color.blue).cornerRadius(10)
                Button("✅ 我已确认") { controller.checkNow() }
                    .foregroundColor(.black)
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .background(Color.green).cornerRadius(10)
            }
            Button("网页登录") {
                controller.stopPolling()
                useWebLogin = true
            }
            .foregroundColor(.black)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(Color.yellow).cornerRadius(10)

            Button("取消") {
                controller.stopPolling()
                musicManager.showNeteaseLoginSheet = false
                onDismiss()
            }
            .foregroundColor(.white)
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(Color.white.opacity(0.15)).cornerRadius(10)
        }
        .font(.caption.bold())
    }
}

struct KOnNeteaseWebLoginView: UIViewRepresentable {
    let onLoggedIn: (String) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(onLoggedIn: onLoggedIn) }
    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.navigationDelegate = context.coordinator
        context.coordinator.startPolling(webView: wv)
        if let u = URL(string: "https://music.163.com/#/login") { wv.load(URLRequest(url: u)) }
        return wv
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        coordinator.done = true
        coordinator.timer?.invalidate()
        coordinator.timer = nil
        uiView.stopLoading()
        uiView.navigationDelegate = nil
    }

    class Coordinator: NSObject, WKNavigationDelegate {
        let onLoggedIn: (String) -> Void
        var done = false
        var timer: Timer? = nil
        init(onLoggedIn: @escaping (String) -> Void) { self.onLoggedIn = onLoggedIn }
        deinit { timer?.invalidate() }
        func startPolling(webView: WKWebView) {
            timer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self, weak webView] _ in
                guard let self = self, !self.done, let wv = webView else { return }
                wv.configuration.websiteDataStore.httpCookieStore.getAllCookies { cookies in
                    let ne = cookies.filter { $0.domain.contains("163.com") }
                    if ne.contains(where: { $0.name == "MUSIC_U" && !$0.value.isEmpty }) {
                        self.done = true
                        self.timer?.invalidate()
                        let header = ne.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
                        DispatchQueue.main.async { self.onLoggedIn(header) }
                    }
                }
            }
        }
    }
}

private struct KOnYTAuthTopBarView: View {
    let isLoading: Bool
    let onSync: () -> Void
    let onReload: () -> Void
    let onCancel: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button(action: onSync) {
                Text("同步并返回")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(.black)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Color(red: 0.92, green: 0.74, blue: 0.28))
                    .cornerRadius(8)
            }
            Spacer()
            Text("登录 YT Music 同步歌单")
                .font(.system(size: 14, weight: .bold))
                .foregroundColor(.white)
                .lineLimit(1)
            Spacer()
            Button(action: onReload) {
                Image(systemName: isLoading ? "arrow.triangle.2.circlepath" : "arrow.clockwise")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundColor(.white.opacity(0.9))
            }
            Button(action: onCancel) {
                Text("取消")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(.white.opacity(0.85))
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(Color(red: 0.11, green: 0.11, blue: 0.15))
    }
}

private struct KOnYTAuthStatusBarView: View {
    let progress: Double
    let isLoading: Bool
    let currentHost: String
    let hintText: String
    let errorMessage: String?
    let onSwitchGoogleLogin: () -> Void
    let onSwitchYTMusicHome: () -> Void
    let onRetry: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            if isLoading || (progress > 0 && progress < 1.0) {
                ProgressView(value: min(1.0, max(0.05, progress)))
                    .progressViewStyle(LinearProgressViewStyle(tint: Color(red: 0.92, green: 0.74, blue: 0.28)))
                    .frame(height: 3)
            }
            HStack(spacing: 6) {
                Text(currentHost.isEmpty ? "正在连接 Google 登录..." : currentHost)
                    .font(.system(size: 10, weight: .medium, design: .monospaced))
                    .foregroundColor(.white.opacity(0.75))
                    .lineLimit(1)
                Spacer()
                Button("Google登录", action: onSwitchGoogleLogin)
                    .font(.system(size: 10, weight: .bold))
                    .foregroundColor(.yellow)
                Button("YTM首页", action: onSwitchYTMusicHome)
                    .font(.system(size: 10, weight: .bold))
                    .foregroundColor(.cyan)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 5)
            .background(Color.black.opacity(0.82))

            if !hintText.isEmpty {
                Text(hintText)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(.yellow)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 5)
                    .background(Color.orange.opacity(0.22))
            }
            if let err = errorMessage, !err.isEmpty {
                HStack(spacing: 8) {
                    Text("⚠️ \(err)")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(.white)
                        .lineLimit(2)
                    Spacer()
                    Button("重试", action: onRetry)
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.black)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4)
                        .background(Color.yellow)
                        .cornerRadius(6)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(Color.red.opacity(0.85))
            }
        }
    }
}

struct KOnYouTubeAuthSyncSheet: View {
    let musicManager: KOnMusicManager
    @Environment(\.presentationMode) var presentationMode
    @State private var syncNonce: Int = 0
    @State private var reloadNonce: Int = 0
    @State private var targetURLString: String = KOnYTAuthWebView.googleLoginURLString
    @State private var urlNonce: Int = 0
    @State private var loadProgress: Double = 0.05
    @State private var isLoading: Bool = true
    @State private var currentHost: String = "accounts.google.com"
    @State private var errorMessage: String? = nil
    @State private var hintText: String = ""

    var body: some View {
        VStack(spacing: 0) {
            KOnYTAuthTopBarView(
                isLoading: isLoading,
                onSync: {
                    hintText = "正在提取 Google / YT Music 登录凭证..."
                    syncNonce += 1
                },
                onReload: {
                    errorMessage = nil
                    reloadNonce += 1
                },
                onCancel: {
                    musicManager.showYouTubeLoginSheet = false
                    presentationMode.wrappedValue.dismiss()
                }
            )
            KOnYTAuthStatusBarView(
                progress: loadProgress,
                isLoading: isLoading,
                currentHost: currentHost,
                hintText: hintText,
                errorMessage: errorMessage,
                onSwitchGoogleLogin: {
                    errorMessage = nil
                    hintText = ""
                    targetURLString = KOnYTAuthWebView.googleLoginURLString
                    urlNonce += 1
                },
                onSwitchYTMusicHome: {
                    errorMessage = nil
                    hintText = ""
                    targetURLString = "https://music.youtube.com/"
                    urlNonce += 1
                },
                onRetry: {
                    errorMessage = nil
                    reloadNonce += 1
                }
            )
            KOnYTAuthWebView(
                targetURLString: targetURLString,
                urlNonce: urlNonce,
                reloadNonce: reloadNonce,
                syncNonce: syncNonce,
                onProgress: { p, loading, host in
                    loadProgress = p
                    isLoading = loading
                    if !host.isEmpty { currentHost = host }
                },
                onError: { err in
                    errorMessage = err
                },
                onSyncMissing: {
                    hintText = "未检测到登录凭证，请先在下方网页完成 Google 账号登录后再点「同步并返回」"
                },
                onSynced: { cookieStr, sapisid in
                    musicManager.saveYouTubeLogin(cookieHeader: cookieStr, sapisid: sapisid)
                    musicManager.showYouTubeLoginSheet = false
                    presentationMode.wrappedValue.dismiss()
                }
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color(red: 0.08, green: 0.08, blue: 0.11).ignoresSafeArea())
    }
}

struct KOnYTAuthWebView: UIViewRepresentable {
    static let googleLoginURLString = "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F&hl=zh-TW"
    static let mobileSafariUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"

    let targetURLString: String
    let urlNonce: Int
    let reloadNonce: Int
    let syncNonce: Int
    let onProgress: (Double, Bool, String) -> Void
    let onError: (String?) -> Void
    let onSyncMissing: () -> Void
    let onSynced: (String, String) -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(
            onProgress: onProgress,
            onError: onError,
            onSyncMissing: onSyncMissing,
            onSynced: onSynced
        )
    }

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.allowsInlineMediaPlayback = true
        cfg.preferences.javaScriptCanOpenWindowsAutomatically = true
        cfg.defaultWebpagePreferences.allowsContentJavaScript = true
        cfg.defaultWebpagePreferences.preferredContentMode = .mobile

        let wv = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 640), configuration: cfg)
        wv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        wv.isOpaque = false
        let darkBg = UIColor(red: 0.08, green: 0.08, blue: 0.11, alpha: 1.0)
        wv.backgroundColor = darkBg
        wv.scrollView.backgroundColor = darkBg
        wv.allowsBackForwardNavigationGestures = true
        wv.customUserAgent = Self.mobileSafariUA
        wv.navigationDelegate = context.coordinator
        wv.uiDelegate = context.coordinator

        context.coordinator.lastUrlNonce = urlNonce
        context.coordinator.lastReloadNonce = reloadNonce
        context.coordinator.lastSyncNonce = syncNonce
        context.coordinator.attachObservers(to: wv)
        context.coordinator.startPolling(webView: wv)

        if let u = URL(string: targetURLString) {
            var req = URLRequest(url: u, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 20)
            req.setValue("zh-TW,zh;q=0.9,en;q=0.8", forHTTPHeaderField: "Accept-Language")
            wv.load(req)
        }
        return wv
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {
        if context.coordinator.lastUrlNonce != urlNonce {
            context.coordinator.lastUrlNonce = urlNonce
            if let u = URL(string: targetURLString) {
                uiView.load(URLRequest(url: u, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 20))
            }
        }
        if context.coordinator.lastReloadNonce != reloadNonce {
            context.coordinator.lastReloadNonce = reloadNonce
            if uiView.url != nil {
                uiView.reload()
            } else if let u = URL(string: targetURLString) {
                uiView.load(URLRequest(url: u, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 20))
            }
        }
        if context.coordinator.lastSyncNonce != syncNonce {
            context.coordinator.lastSyncNonce = syncNonce
            context.coordinator.extractCookies(from: uiView, force: true)
        }
    }

    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        coordinator.teardown()
        uiView.stopLoading()
        uiView.navigationDelegate = nil
        uiView.uiDelegate = nil
    }

    class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let onProgress: (Double, Bool, String) -> Void
        let onError: (String?) -> Void
        let onSyncMissing: () -> Void
        let onSynced: (String, String) -> Void

        var done = false
        var timer: Timer? = nil
        var lastUrlNonce: Int = 0
        var lastReloadNonce: Int = 0
        var lastSyncNonce: Int = 0
        private var progressObs: NSKeyValueObservation?
        private var loadingObs: NSKeyValueObservation?
        private var urlObs: NSKeyValueObservation?

        init(
            onProgress: @escaping (Double, Bool, String) -> Void,
            onError: @escaping (String?) -> Void,
            onSyncMissing: @escaping () -> Void,
            onSynced: @escaping (String, String) -> Void
        ) {
            self.onProgress = onProgress
            self.onError = onError
            self.onSyncMissing = onSyncMissing
            self.onSynced = onSynced
        }

        deinit {
            teardown()
        }

        func teardown() {
            done = true
            timer?.invalidate()
            timer = nil
            progressObs?.invalidate()
            progressObs = nil
            loadingObs?.invalidate()
            loadingObs = nil
            urlObs?.invalidate()
            urlObs = nil
        }

        func attachObservers(to webView: WKWebView) {
            progressObs = webView.observe(\.estimatedProgress, options: [.new]) { [weak self] wv, _ in
                let host = wv.url?.host ?? ""
                DispatchQueue.main.async { self?.onProgress(wv.estimatedProgress, wv.isLoading, host) }
            }
            loadingObs = webView.observe(\.isLoading, options: [.new]) { [weak self] wv, _ in
                let host = wv.url?.host ?? ""
                DispatchQueue.main.async { self?.onProgress(wv.estimatedProgress, wv.isLoading, host) }
            }
            urlObs = webView.observe(\.url, options: [.new]) { [weak self] wv, _ in
                let host = wv.url?.host ?? ""
                DispatchQueue.main.async { self?.onProgress(wv.estimatedProgress, wv.isLoading, host) }
            }
        }

        func startPolling(webView: WKWebView) {
            timer = Timer.scheduledTimer(withTimeInterval: 1.4, repeats: true) { [weak self, weak webView] _ in
                guard let self = self, !self.done, let wv = webView else { return }
                let host = (wv.url?.host ?? "").lowercased()
                if host.contains("music.youtube.com") || host.contains("m.youtube.com") || host.contains("www.youtube.com") {
                    self.extractCookies(from: wv, force: false)
                }
            }
        }

        // Handle Google OAuth / YouTube target="_blank" and window.open popups in-place!
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let reqURL = navigationAction.request.url {
                let scheme = (reqURL.scheme ?? "").lowercased()
                if scheme == "http" || scheme == "https" {
                    webView.load(navigationAction.request)
                }
            }
            return nil
        }

        // Allow all HTTP/HTTPS navigations (including accounts.google.com <-> music.youtube.com) and block custom app-scheme hijacks (youtubemusic://, itms-apps://, intent://)
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }
            let scheme = (url.scheme ?? "").lowercased()
            if scheme == "http" || scheme == "https" || scheme == "about" || scheme == "blob" || scheme == "data" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            DispatchQueue.main.async { self.onError(nil) }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            DispatchQueue.main.async {
                self.onError(nil)
                self.onProgress(1.0, false, webView.url?.host ?? "")
            }
            let host = (webView.url?.host ?? "").lowercased()
            if host.contains("music.youtube.com") || host.contains("m.youtube.com") || host.contains("www.youtube.com") {
                extractCookies(from: webView, force: false)
            }
        }

        private func handleNavigationFailure(_ error: Error) {
            let nsErr = error as NSError
            if nsErr.domain == NSURLErrorDomain && nsErr.code == NSURLErrorCancelled { return }
            if nsErr.domain == "WebKitErrorDomain" && nsErr.code == 102 { return }
            DispatchQueue.main.async {
                self.onError("页面加载失败（\(nsErr.localizedDescription)），请确认当前网络可访问 Google / YouTube")
            }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            handleNavigationFailure(error)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handleNavigationFailure(error)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }

        func extractCookies(from webView: WKWebView, force: Bool) {
            guard !done else { return }
            webView.configuration.websiteDataStore.httpCookieStore.getAllCookies { cookies in
                let gRest = cookies.filter { $0.domain.contains("google.com") && !$0.domain.contains("youtube.com") }
                let ytGeneral = cookies.filter { $0.domain.contains("youtube.com") && !$0.domain.contains("music.youtube.com") }
                let ytMusic = cookies.filter { $0.domain.contains("music.youtube.com") }
                var map: [String: String] = [:]
                for c in gRest { map[c.name] = c.value }
                for c in ytGeneral { map[c.name] = c.value }
                for c in ytMusic { map[c.name] = c.value }

                let sapisid = map["SAPISID"] ?? map["__Secure-3PAPISID"] ?? map["__Secure-1PAPISID"] ?? ""
                let hasSession = !(map["SID"] ?? "").isEmpty
                    || !(map["__Secure-1PSID"] ?? "").isEmpty
                    || !(map["__Secure-3PSID"] ?? "").isEmpty
                    || !(map["LOGIN_INFO"] ?? "").isEmpty
                    || !(map["APISID"] ?? "").isEmpty
                    || !(map["HSID"] ?? "").isEmpty
                    || !(map["SSID"] ?? "").isEmpty

                if !sapisid.isEmpty && (hasSession || force) {
                    self.done = true
                    self.timer?.invalidate()
                    self.timer = nil
                    let header = map.map { "\($0.key)=\($0.value)" }.joined(separator: "; ")
                    DispatchQueue.main.async { self.onSynced(header, sapisid) }
                } else if force {
                    DispatchQueue.main.async { self.onSyncMissing() }
                }
            }
        }
    }
}


// MARK: - Hidden WKWebView Stream Resolver (Fallback when YouTube InnerTube player API requires JS poToken/signature)
final class KOnYTStreamWebResolver: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    static let shared = KOnYTStreamWebResolver()
    private static let mobileUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1"
    private var webView: WKWebView?
    private var pollTimer: Timer?
    private var timeoutWork: DispatchWorkItem?
    private var completion: (((url: URL, headers: [String: String], contentLength: Int64, isVideoMP4: Bool)?) -> Void)?
    private var finished = false
    private var capturedFallbackURL: (url: URL, contentLength: Int64, isVideoMP4: Bool)? = nil

    func resolve(videoId: String, completion: @escaping ((url: URL, headers: [String: String], contentLength: Int64, isVideoMP4: Bool)?) -> Void) {
        let prevCompletion = self.completion
        cleanup()
        if let prev = prevCompletion {
            DispatchQueue.main.async { prev(nil) }
        }
        self.completion = completion
        self.finished = false
        self.capturedFallbackURL = nil

        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.defaultWebpagePreferences.allowsContentJavaScript = true

        // Hook fetch & XMLHttpRequest at document start so MSE audio/HLS requests (complete with JS poToken & deciphered sig!) are captured immediately.
        let hookJS = """
        (function() {
            function report(u) {
                if (!u || typeof u !== 'string') return;
                if (u.indexOf('googlevideo.com/videoplayback') !== -1 || u.indexOf('.m3u8') !== -1) {
                    try { window.webkit.messageHandlers.ytStreamSniff.postMessage(u); } catch(e) {}
                }
            }
            var origFetch = window.fetch;
            if (origFetch) {
                window.fetch = function(input) {
                    try { report(typeof input === 'string' ? input : (input && input.url)); } catch(e) {}
                    return origFetch.apply(this, arguments);
                };
            }
            var origOpen = XMLHttpRequest.prototype.open;
            if (origOpen) {
                XMLHttpRequest.prototype.open = function(m, url) {
                    try { report(url); } catch(e) {}
                    return origOpen.apply(this, arguments);
                };
            }
        })();
        """
        let ucc = WKUserContentController()
        ucc.addUserScript(WKUserScript(source: hookJS, injectionTime: .atDocumentStart, forMainFrameOnly: false))
        ucc.add(self, name: "ytStreamSniff")
        cfg.userContentController = ucc

        let wv = WKWebView(frame: CGRect(x: -10, y: -10, width: 2, height: 2), configuration: cfg)
        wv.isHidden = true
        wv.alpha = 0.01
        wv.customUserAgent = Self.mobileUA
        wv.navigationDelegate = self
        if let win = UIApplication.shared.connectedScenes
            .compactMap({ $0 as? UIWindowScene })
            .flatMap({ $0.windows })
            .first(where: { $0.isKeyWindow }) ?? UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap({ $0.windows }).first {
            win.addSubview(wv)
        }
        self.webView = wv

        if let url = URL(string: "https://m.youtube.com/watch?v=\(videoId)") {
            wv.load(URLRequest(url: url))
        }

        pollTimer = Timer.scheduledTimer(withTimeInterval: 0.45, repeats: true) { [weak self] _ in
            self?.checkVideoSrc()
        }

        let to = DispatchWorkItem { [weak self] in
            guard let self = self, !self.finished else { return }
            if let fb = self.capturedFallbackURL {
                self.finishWithCookies(url: fb.url, contentLength: fb.contentLength, isVideoMP4: fb.isVideoMP4)
            } else {
                self.finish(with: nil)
            }
        }
        timeoutWork = to
        DispatchQueue.main.asyncAfter(deadline: .now() + 14.0, execute: to)
    }

    private func sanitizeCapturedURL(_ raw: String) -> (url: URL, contentLength: Int64, isAudio: Bool, isHLS: Bool)? {
        guard var comps = URLComponents(string: raw),
              let scheme = comps.scheme?.lowercased(), (scheme == "http" || scheme == "https") else { return nil }
        let lower = raw.lowercased()
        let isHLS = lower.contains(".m3u8")
        if isHLS {
            guard let u = comps.url else { return nil }
            return (u, 0, true, true)
        }
        var clen: Int64 = 0
        var isAudio = false
        var isMp4 = false
        if let items = comps.queryItems {
            var filtered: [URLQueryItem] = []
            for item in items {
                let k = item.name.lowercased()
                let v = (item.value ?? "").lowercased()
                if k == "range" { continue }
                if k == "clen", let n = Int64(v), n > 0 { clen = n }
                if k == "mime" {
                    if v.contains("audio") { isAudio = true }
                    if v.contains("mp4") || v.contains("m4a") { isMp4 = true }
                }
                if k == "itag" {
                    if v == "140" || v == "139" || v == "141" || v == "258" || v == "256" { isAudio = true; isMp4 = true }
                    if v == "18" || v == "22" { isMp4 = true }
                }
                filtered.append(item)
            }
            comps.queryItems = filtered
        }
        // Reject audio/webm (opus) that AVPlayer on iOS cannot natively decode
        if lower.contains("webm") && !isMp4 { return nil }
        guard let u = comps.url else { return nil }
        return (u, clen, isAudio, false)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard !finished, message.name == "ytStreamSniff", let raw = message.body as? String else { return }
        guard let parsed = sanitizeCapturedURL(raw) else { return }
        if parsed.isHLS || parsed.isAudio {
            finishWithCookies(url: parsed.url, contentLength: parsed.contentLength, isVideoMP4: false)
        } else if capturedFallbackURL == nil {
            capturedFallbackURL = (parsed.url, parsed.contentLength, true)
        }
    }

    private func checkVideoSrc() {
        guard !finished, let wv = webView else { return }
        let js = """
        (function() {
            var v = document.querySelector('video');
            if (v) {
                v.muted = true;
                if (v.paused) { try { v.play().catch(function(){}); } catch(e) {} }
                var s = v.currentSrc || v.src || '';
                if (s && s.indexOf('http') === 0 && s.indexOf('blob:') !== 0) return s;
            }
            try {
                var pr = window.ytInitialPlayerResponse || (document.querySelector('#movie_player') && document.querySelector('#movie_player').getPlayerResponse && document.querySelector('#movie_player').getPlayerResponse());
                var sd = pr && pr.streamingData;
                if (sd) {
                    if (sd.hlsManifestUrl) return sd.hlsManifestUrl;
                    var all = (sd.adaptiveFormats || []).concat(sd.formats || []);
                    for (var i = 0; i < all.length; i++) {
                        var f = all[i];
                        var m = (f.mimeType || '').toLowerCase();
                        if ((m.indexOf('audio/mp4') !== -1 || m.indexOf('audio/m4a') !== -1) && f.url) return f.url;
                    }
                    for (var j = 0; j < all.length; j++) {
                        var fm = all[j];
                        if ((fm.mimeType || '').toLowerCase().indexOf('mp4') !== -1 && fm.url) return fm.url;
                    }
                }
            } catch(e) {}
            var btn = document.querySelector('.ytp-large-play-button, button[aria-label*="Play"], button[aria-label*="播放"]');
            if (btn) { try { btn.click(); } catch(e) {} }
            return '';
        })();
        """
        wv.evaluateJavaScript(js) { [weak self] res, _ in
            guard let self = self, !self.finished,
                  let s = res as? String, !s.isEmpty,
                  let parsed = self.sanitizeCapturedURL(s) else { return }
            self.finishWithCookies(url: parsed.url, contentLength: parsed.contentLength, isVideoMP4: !parsed.isAudio && !parsed.isHLS)
        }
    }

    private func finishWithCookies(url: URL, contentLength: Int64, isVideoMP4: Bool) {
        guard !finished else { return }
        var hdrs: [String: String] = [
            "User-Agent": Self.mobileUA,
            "Origin": "https://m.youtube.com",
            "Referer": "https://m.youtube.com/"
        ]
        guard let wv = webView else {
            finish(with: (url, hdrs, contentLength, isVideoMP4))
            return
        }
        wv.configuration.websiteDataStore.httpCookieStore.getAllCookies { [weak self] cookies in
            guard let self = self, !self.finished else { return }
            let ytCookies = cookies.filter { $0.domain.contains("youtube.com") || $0.domain.contains("google.com") }
            if !ytCookies.isEmpty {
                var map: [String: String] = [:]
                for c in ytCookies { map[c.name] = c.value }
                hdrs["Cookie"] = map.map { "\($0.key)=\($0.value)" }.joined(separator: "; ")
            }
            self.finish(with: (url, hdrs, contentLength, isVideoMP4))
        }
    }

    private func finish(with result: (url: URL, headers: [String: String], contentLength: Int64, isVideoMP4: Bool)?) {
        let doFinish = {
            guard !self.finished else { return }
            self.finished = true
            let cb = self.completion
            self.cleanup()
            cb?(result)
        }
        if Thread.isMainThread {
            doFinish()
        } else {
            DispatchQueue.main.async(execute: doFinish)
        }
    }

    private func cleanup() {
        pollTimer?.invalidate()
        pollTimer = nil
        timeoutWork?.cancel()
        timeoutWork = nil
        completion = nil
        capturedFallbackURL = nil
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "ytStreamSniff")
        webView?.navigationDelegate = nil
        webView?.stopLoading()
        webView?.removeFromSuperview()
        webView = nil
    }
}


struct KOnKugouAuthSyncSheet: View {
    @ObservedObject var musicManager: KOnMusicManager
    @Environment(\.presentationMode) var presentationMode
    @State private var syncTrigger: Bool = false
    @State private var loginTab: Int = 0
    @State private var qrImage: UIImage? = nil
    @State private var qrKey: String = ""
    @State private var qrStatus: String = "点击生成二维码，用【酷狗概念版】扫码即可解锁 VIP 完整音源♪"
    @State private var qrPollTimer: Timer? = nil

    private func stopQrPoll() {
        qrPollTimer?.invalidate()
        qrPollTimer = nil
    }

    private func loadConceptQRCode() {
        stopQrPoll()
        qrImage = nil
        qrStatus = "正在向酷狗服务器申请概念版扫码二维码..."
        let tsMs = "\(Int(Date().timeIntervalSince1970 * 1000))"
        let mid = musicManager.kugouPublicMid()
        let params: [String: String] = [
            "appid": "1001",
            "clienttime": tsMs,
            "clientver": "1000",
            "dfid": "-",
            "mid": mid,
            "plat": "4",
            "qrcode_txt": "https://h5.kugou.com/apps/loginQRCode/html/index.html?appid=3116&",
            "srcappid": "2919",
            "type": "1",
            "uuid": mid
        ]
        guard let url = musicManager.signedKugouURL("https://login-user.kugou.com/v2/qrcode", params: params) else {
            qrStatus = "⚠️ 二维码请求构建失败，请重试"
            return
        }
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15", forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: req) { data, _, _ in
            guard let data = data,
                  let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let d = root["data"] as? [String: Any],
                  let key = d["qrcode"] as? String, !key.isEmpty else {
                DispatchQueue.main.async { self.qrStatus = "⚠️ 二维码获取失败，请点刷新或切换网页登录" }
                return
            }
            var img: UIImage? = nil
            if let imgStr = d["qrcode_img"] as? String, !imgStr.isEmpty {
                let b64 = imgStr.components(separatedBy: ",").last ?? imgStr
                if let imgData = Data(base64Encoded: b64, options: .ignoreUnknownCharacters) {
                    img = UIImage(data: imgData)
                }
            }
            if img == nil, let filter = CIFilter(name: "CIQRCodeGenerator") {
                let qrContent = "https://h5.kugou.com/apps/loginQRCode/html/index.html?appid=3116&qrcode=\(key)"
                filter.setValue(Data(qrContent.utf8), forKey: "inputMessage")
                if let ci = filter.outputImage {
                    let scaled = ci.transformed(by: CGAffineTransform(scaleX: 8, y: 8))
                    img = UIImage(ciImage: scaled)
                }
            }
            DispatchQueue.main.async {
                self.qrKey = key
                self.qrImage = img
                self.qrStatus = "📱 请打开【酷狗概念版 App】扫一扫（可截屏后在酷狗相册识别）"
                self.startQrPolling(key: key)
            }
        }.resume()
    }

    private func startQrPolling(key: String) {
        stopQrPoll()
        qrPollTimer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { _ in
            let tsMs = "\(Int(Date().timeIntervalSince1970 * 1000))"
            let mid = self.musicManager.kugouPublicMid()
            let params: [String: String] = [
                "appid": "3116",
                "clienttime": tsMs,
                "clientver": "1000",
                "dfid": "-",
                "mid": mid,
                "plat": "4",
                "qrcode": key,
                "srcappid": "2919",
                "uuid": mid
            ]
            guard let url = self.musicManager.signedKugouURL("https://login-user.kugou.com/v2/get_userinfo_qrcode", params: params) else { return }
            var req = URLRequest(url: url, timeoutInterval: 8)
            req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15", forHTTPHeaderField: "User-Agent")
            URLSession.shared.dataTask(with: req) { data, _, _ in
                guard let data = data,
                      let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let d = root["data"] as? [String: Any] else { return }
                let st = (d["status"] as? Int) ?? 0
                DispatchQueue.main.async {
                    if st == 2 {
                        self.qrStatus = "✅ 已扫码，请在酷狗概念版中点击【确认登录】..."
                    } else if st == 4 {
                        let tok = (d["token"] as? String) ?? ""
                        let uid: String = {
                            if let s = d["userid"] as? String { return s }
                            if let n = d["userid"] as? Int { return "\(n)" }
                            if let n = d["userid"] as? Int64 { return "\(n)" }
                            return ""
                        }()
                        if !tok.isEmpty && !uid.isEmpty {
                            self.stopQrPoll()
                            let ck = "t=\(tok); token=\(tok); KugooID=\(uid); userid=\(uid); kg_lite=1"
                            self.musicManager.saveKugouLogin(cookie: ck)
                            self.presentationMode.wrappedValue.dismiss()
                        }
                    } else if st == 0 {
                        self.stopQrPoll()
                        self.qrStatus = "⏰ 二维码已过期，请点击下方重新获取"
                    }
                }
            }.resume()
        }
    }

    var body: some View {
        NavigationView {
            VStack(spacing: 10) {
                Picker("登录方式", selection: $loginTab) {
                    Text("📱 概念版扫码 (VIP推荐)").tag(0)
                    Text("🌐 网页登录").tag(1)
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 14)
                .padding(.top, 8)

                if loginTab == 0 {
                    VStack(spacing: 14) {
                        Spacer()
                        if let uiImg = qrImage {
                            Image(uiImage: uiImg)
                                .interpolation(.none)
                                .resizable()
                                .scaledToFit()
                                .frame(width: 210, height: 210)
                                .padding(12)
                                .background(Color.white)
                                .cornerRadius(16)
                        } else {
                            ProgressView().scaleEffect(1.3).frame(width: 210, height: 210)
                        }
                        Text(qrStatus)
                            .font(.system(size: 13, weight: .semibold))
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 20)
                        Button("🔄 刷新二维码") { loadConceptQRCode() }
                            .padding(.horizontal, 20).padding(.vertical, 10)
                            .background(Color.blue).foregroundColor(.white).cornerRadius(10)
                        Spacer()
                    }
                    .onAppear { loadConceptQRCode() }
                    .onDisappear { stopQrPoll() }
                } else {
                    KOnKugouWebView(syncTrigger: $syncTrigger) { cookieStr in
                        musicManager.saveKugouLogin(cookie: cookieStr)
                        presentationMode.wrappedValue.dismiss()
                    }
                }
            }
            .navigationBarTitle("登录酷狗音乐（支持概念版VIP）", displayMode: .inline)
            .navigationBarItems(
                leading: Group {
                    if loginTab == 1 {
                        Button("同步并返回") { syncTrigger = true }
                    }
                },
                trailing: Button("取消") {
                    stopQrPoll()
                    presentationMode.wrappedValue.dismiss()
                }
            )
        }
    }
}

struct KOnKugouWebView: UIViewRepresentable {
    @Binding var syncTrigger: Bool
    let onSynced: (String) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(onSynced: onSynced) }
    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .default()
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
        wv.navigationDelegate = context.coordinator
        if let u = URL(string: "https://m.kugou.com/") {
            wv.load(URLRequest(url: u))
        }
        return wv
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {
        if syncTrigger && !context.coordinator.synced {
            context.coordinator.synced = true
            uiView.configuration.websiteDataStore.httpCookieStore.getAllCookies { cookies in
                let kg = cookies.filter { $0.domain.contains("kugou.com") }
                let header = kg.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
                DispatchQueue.main.async { context.coordinator.onSynced(header) }
            }
        }
    }
    static func dismantleUIView(_ uiView: WKWebView, coordinator: Coordinator) {
        coordinator.synced = true
        uiView.stopLoading()
        uiView.navigationDelegate = nil
    }
    class Coordinator: NSObject, WKNavigationDelegate {
        let onSynced: (String) -> Void
        var clickedLogin = false
        var synced = false
        init(onSynced: @escaping (String) -> Void) { self.onSynced = onSynced }
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard !clickedLogin else { return }
            clickedLogin = true
            let js = "setTimeout(function(){var els=document.querySelectorAll('a,button,span,div');for(var i=0;i<els.length;i++){var t=(els[i].innerText||'').trim();if(t==='登录'||t==='立即登录'){els[i].click();break;}}},600);"
            webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }
}


// MARK: - YouTube Range-Chunked Resource Loader (Unthrottled <1s Start + Background Cache)
final class KOnYTResourceLoader: NSObject, AVAssetResourceLoaderDelegate {
    let videoId: String
    let remoteURL: URL
    let headers: [String: String]
    let isVideoMP4: Bool
    let queue = DispatchQueue(label: "com.kon.yt.resourceloader")

    private let chunkSize = 524_288
    private var totalLength: Int64
    private var chunks: [Int: Data] = [:]
    private var inflightChunks: Set<Int> = []
    private var pendingRequests: [AVAssetResourceLoadingRequest] = []
    private var cancelled = false
    private var savedToCache = false
    private let session: URLSession

    init(videoId: String, remoteURL: URL, headers: [String: String], knownLength: Int64, isVideoMP4: Bool) {
        self.videoId = videoId
        self.remoteURL = remoteURL
        self.headers = headers
        self.totalLength = knownLength
        self.isVideoMP4 = isVideoMP4
        let cfg = URLSessionConfiguration.ephemeral
        cfg.httpMaximumConnectionsPerHost = 6
        cfg.timeoutIntervalForRequest = 8
        self.session = URLSession(configuration: cfg)
        super.init()
        queue.async { [weak self] in
            self?.fetchChunk(0)
            self?.fetchChunk(1)
        }
    }

    func cancel() {
        queue.async { [weak self] in
            guard let self = self else { return }
            self.cancelled = true
            let err = NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled)
            for req in self.pendingRequests { req.finishLoading(with: err) }
            self.pendingRequests.removeAll()
            self.session.invalidateAndCancel()
        }
    }

    func resourceLoader(_ resourceLoader: AVAssetResourceLoader, shouldWaitForLoadingOfRequestedResource loadingRequest: AVAssetResourceLoadingRequest) -> Bool {
        queue.async { [weak self] in
            guard let self = self else { return }
            if self.cancelled {
                loadingRequest.finishLoading(with: NSError(domain: NSURLErrorDomain, code: NSURLErrorCancelled))
                return
            }
            self.pendingRequests.append(loadingRequest)
            self.processPendingRequests()
        }
        return true
    }

    func resourceLoader(_ resourceLoader: AVAssetResourceLoader, didCancel loadingRequest: AVAssetResourceLoadingRequest) {
        queue.async { [weak self] in
            self?.pendingRequests.removeAll { $0 === loadingRequest }
        }
    }

    private func processPendingRequests() {
        var remaining: [AVAssetResourceLoadingRequest] = []
        for req in pendingRequests {
            if let info = req.contentInformationRequest, totalLength > 0 {
                info.contentType = isVideoMP4 ? "public.mpeg-4" : "com.apple.m4a-audio"
                info.isByteRangeAccessSupported = true
                info.contentLength = totalLength
            }
            if let dataReq = req.dataRequest {
                var cur = dataReq.currentOffset
                let reqEnd: Int64 = dataReq.requestsAllDataToEndOfResource
                    ? (totalLength > 0 ? totalLength : Int64.max)
                    : (dataReq.requestedOffset + Int64(dataReq.requestedLength))
                while cur < reqEnd {
                    let idx = Int(cur / Int64(chunkSize))
                    if let chunk = chunks[idx] {
                        let chunkStart = Int64(idx) * Int64(chunkSize)
                        let localStart = Int(cur - chunkStart)
                        if localStart >= chunk.count { break }
                        let available = Int64(chunk.count - localStart)
                        let toSend = Int(min(available, reqEnd - cur))
                        dataReq.respond(with: chunk.subdata(in: localStart..<(localStart + toSend)))
                        cur += Int64(toSend)
                        if totalLength > 0 && cur >= totalLength { break }
                    } else {
                        fetchChunk(idx)
                        break
                    }
                }
                let done = (totalLength > 0 && cur >= totalLength) || (!dataReq.requestsAllDataToEndOfResource && cur >= reqEnd)
                if done && (req.contentInformationRequest == nil || totalLength > 0) {
                    req.finishLoading()
                } else {
                    remaining.append(req)
                }
            } else {
                if totalLength > 0 {
                    req.finishLoading()
                } else {
                    fetchChunk(0)
                    remaining.append(req)
                }
            }
        }
        pendingRequests = remaining
    }

    private func fetchChunk(_ idx: Int) {
        guard !cancelled, chunks[idx] == nil, !inflightChunks.contains(idx) else { return }
        let rangeStart = Int64(idx) * Int64(chunkSize)
        if totalLength > 0 && rangeStart >= totalLength { return }
        inflightChunks.insert(idx)
        let rangeEnd = totalLength > 0 ? min(totalLength - 1, rangeStart + Int64(chunkSize) - 1) : (rangeStart + Int64(chunkSize) - 1)
        var req = URLRequest(url: remoteURL, timeoutInterval: 8)
        for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
        req.setValue("bytes=\(rangeStart)-\(rangeEnd)", forHTTPHeaderField: "Range")
        session.dataTask(with: req) { [weak self] data, resp, err in
            guard let self = self else { return }
            self.queue.async {
                self.inflightChunks.remove(idx)
                guard !self.cancelled else { return }
                if let http = resp as? HTTPURLResponse {
                    guard http.statusCode == 200 || http.statusCode == 206 else {
                        let statusErr = NSError(domain: NSURLErrorDomain, code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: "HTTP \(http.statusCode)"])
                        let toFail = self.pendingRequests
                        self.pendingRequests.removeAll()
                        for r in toFail { r.finishLoading(with: statusErr) }
                        return
                    }
                    let ctype = (http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
                    if ctype.contains("text/") || ctype.contains("application/json") {
                        let badErr = NSError(domain: NSURLErrorDomain, code: NSURLErrorCannotDecodeContentData)
                        let toFail = self.pendingRequests
                        self.pendingRequests.removeAll()
                        for r in toFail { r.finishLoading(with: badErr) }
                        return
                    }
                    if let cr = http.value(forHTTPHeaderField: "Content-Range") ?? http.value(forHTTPHeaderField: "content-range"),
                       let slash = cr.split(separator: "/").last,
                       let parsedTotal = Int64(slash.trimmingCharacters(in: .whitespaces)), parsedTotal > 0 {
                        self.totalLength = parsedTotal
                    } else if http.statusCode == 200, let d = data, idx == 0, self.totalLength == 0 {
                        self.totalLength = Int64(d.count)
                    }
                }
                if let d = data, !d.isEmpty {
                    self.chunks[idx] = d
                    self.processPendingRequests()
                    if self.totalLength > 0 {
                        let nextIdx = idx + 1
                        if Int64(nextIdx) * Int64(self.chunkSize) < self.totalLength && self.inflightChunks.count < 2 {
                            self.fetchChunk(nextIdx)
                        }
                        self.saveCompleteFileIfReady()
                    }
                } else if err != nil {
                    let failErr = err ?? NSError(domain: NSURLErrorDomain, code: NSURLErrorCannotLoadFromNetwork)
                    let toFail = self.pendingRequests
                    self.pendingRequests.removeAll()
                    for r in toFail { r.finishLoading(with: failErr) }
                }
            }
        }.resume()
    }

    private func saveCompleteFileIfReady() {
        guard !savedToCache, totalLength > 0, totalLength <= 18_000_000 else { return }
        let totalChunks = Int((totalLength + Int64(chunkSize) - 1) / Int64(chunkSize))
        guard chunks.count >= totalChunks else { return }
        savedToCache = true
        var out = Data()
        out.reserveCapacity(Int(totalLength))
        for i in 0..<totalChunks {
            guard let c = chunks[i] else { savedToCache = false; return }
            out.append(c)
        }
        // Reject HTML/JSON/text error pages before caching locally
        if out.count >= 8 {
            let head = [UInt8](out.prefix(8))
            if head[0] == 0x3C || head[0] == 0x7B || head[0] == 0x5B {
                savedToCache = false
                return
            }
        }
        let dest = FileManager.default.temporaryDirectory.appendingPathComponent("yt_\(videoId).m4a")
        try? out.write(to: dest, options: .atomic)
        Self.pruneOldCacheIfNeeded()
    }

    static func prefetchFullFileInChunks(videoId: String, url: URL, headers: [String: String], totalLength: Int64) {
        let dest = FileManager.default.temporaryDirectory.appendingPathComponent("yt_\(videoId).m4a")
        if FileManager.default.fileExists(atPath: dest.path) { return }
        let chunkSize = 524_288
        let totalChunks = Int((totalLength + Int64(chunkSize) - 1) / Int64(chunkSize))
        let group = DispatchGroup()
        let lock = NSLock()
        var parts: [Int: Data] = [:]
        let cfg = URLSessionConfiguration.ephemeral
        cfg.httpMaximumConnectionsPerHost = 4
        let sess = URLSession(configuration: cfg)
        for idx in 0..<totalChunks {
            group.enter()
            let start = Int64(idx) * Int64(chunkSize)
            let end = min(totalLength - 1, start + Int64(chunkSize) - 1)
            var req = URLRequest(url: url, timeoutInterval: 10)
            for (k, v) in headers { req.setValue(v, forHTTPHeaderField: k) }
            req.setValue("bytes=\(start)-\(end)", forHTTPHeaderField: "Range")
            sess.dataTask(with: req) { data, resp, _ in
                if let http = resp as? HTTPURLResponse,
                   (http.statusCode == 200 || http.statusCode == 206),
                   let ctype = Optional((http.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()),
                   !ctype.contains("text/"), !ctype.contains("application/json"),
                   let d = data, !d.isEmpty {
                    lock.lock(); parts[idx] = d; lock.unlock()
                }
                group.leave()
            }.resume()
        }
        group.notify(queue: .global(qos: .utility)) {
            sess.finishTasksAndInvalidate()
            guard parts.count == totalChunks else { return }
            var out = Data()
            out.reserveCapacity(Int(totalLength))
            for i in 0..<totalChunks {
                if let d = parts[i] { out.append(d) }
            }
            try? out.write(to: dest, options: .atomic)
            pruneOldCacheIfNeeded()
        }
    }

    static func pruneOldCacheIfNeeded() {
        let tmp = FileManager.default.temporaryDirectory
        guard let files = try? FileManager.default.contentsOfDirectory(at: tmp, includingPropertiesForKeys: [.contentModificationDateKey], options: .skipsHiddenFiles) else { return }
        let ytFiles = files.filter { $0.lastPathComponent.hasPrefix("yt_") && $0.pathExtension == "m4a" }
        if ytFiles.count > 25 {
            let sorted = ytFiles.sorted {
                let d1 = (try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
                let d2 = (try? $1.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
                return d1 < d2
            }
            for f in sorted.prefix(ytFiles.count - 20) {
                try? FileManager.default.removeItem(at: f)
            }
        }
    }
}
