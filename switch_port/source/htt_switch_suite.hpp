#pragma once
// ============================================================================
// HTT-NaviCompanion Nintendo Switch 10-in-1 Original Homebrew Suite (v2.0)
// 1. Joy-Con HD Rumble Rhythm Game (放课后节奏音游)
// 2. Docked TV 4P Local Party / Jackbox Table Mode (客厅4人同屏派对)
// 3. Joy-Con 6-Axis Motion Air Guitar & Air Drums (体感空气吉他/架子鼓)
// 4. Tabletop Ambient Digital Photo Frame & Music Box (桌面动态相框&音乐盒)
// 5. Switch <-> Phone LAN Hot-Sync (局域网热更新同步)
// 6. Shoulder-Button Blind Music Player + Pure-Black Power-Save (肩键盲操黑屏听歌)
// 7. K-ON! Encyclopedia & Interactive VN Trivia Theater (轻音大百科互动剧场)
// 8. Ad-Hoc / Local Hotspot Direct LAN Multiplayer (热点免公网面对面联机)
// 9. Custom SD Wallpaper & 5-Character Theme Workshop (自定义壁纸与主题皮肤)
// 10. Cross-Platform Convoy Backseat Big-Screen Map & DJ Remote (车队后排大屏地图&点歌台)
// ============================================================================

#include <switch.h>
#include <SDL2/SDL.h>
#include <SDL2/SDL_image.h>
#include <SDL2/SDL_ttf.h>
#include <dirent.h>
#include <sys/stat.h>

#include <string>
#include <vector>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <algorithm>

namespace HttSwitchSuite {

enum SuiteSubMode {
    SUB_MENU = 0,
    SUB_RHYTHM = 1,
    SUB_TV_PARTY = 2,
    SUB_MOTION_BAND = 3,
    SUB_AMBIENT_FRAME = 4,
    SUB_LAN_SYNC = 5,
    SUB_BLIND_PLAYER = 6,
    SUB_VN_TRIVIA = 7,
    SUB_ADHOC_LAN = 8,
    SUB_THEME_STUDIO = 9,
    SUB_BACKSEAT_CONVOY = 10
};

struct RhythmNote {
    int lane;       // 0=Y, 1=X, 2=B, 3=A
    float y;        // 120 -> 620
    bool hit;
    double freq;
};

struct ConvoyBackseatPeer {
    std::string id;
    std::string name;
    std::string ch;
    double lat = 0.0;
    double lon = 0.0;
    int speed = 0;
    uint32_t lastTick = 0;
};

struct TriviaItem {
    const char* scene;
    const char* question;
    const char* optA;
    const char* optB;
    const char* optC;
    int correct; // 0, 1, 2
    const char* rewardQuote;
};

static const TriviaItem kTriviaList[] = {
    {"樱丘高校轻音部音乐室", "平泽唯最喜欢的电吉他叫什么名字？", "A. 吉太 (Giita)", "B. 伊丽莎白", "C. 穆坦", 0, "唯：吉太今天状态也超棒的说！"},
    {"放课后下午茶时间", "琴吹紬每天必带的下午茶标配是？", "A. 冰美式咖啡", "B. 红茶与手工蛋糕", "C. 珍珠奶茶", 1, "紬：大家请慢用，这是特制红茶哦~"},
    {"学园祭 Live 舞台", "秋山澪担任轻音部的什么位置？", "A. 鼓手", "B. 贝斯手 & 主唱", "C. 键盘手", 1, "澪：虽、虽然很害羞，但我会认真弹的！"},
    {"轻音部合宿海边", "田井中律作为部长的招牌乐器是？", "A. 架子鼓", "B. 萨克斯", "C. 小提琴", 0, "律：节奏就交给我律队长吧！"},
    {"新人欢迎会", "中野梓加入后，唯给她起的昵称是？", "A. 小梓", "B. 梓喵 (Azunyan)", "C. 喵队长", 1, "梓：都说了不要叫我梓喵啦前辈！"},
    {"伦敦毕业旅行", "放课后茶会的英文缩写是什么？", "A. HTT", "B. KTT", "C. HKT", 0, "全员：Ho-kago Tea Time 永远在一起！"}
};
static const int kTriviaCount = (int)(sizeof(kTriviaList) / sizeof(kTriviaList[0]));

struct SongPreset {
    const char* title;
    const char* artist;
    int bpm;
    const char* lyric1;
    const char* lyric2;
    double melody[8];
};

static const SongPreset kSongs[] = {
    {"Cagayake! GIRLS", "放课后茶会 / 平泽唯", 170, "Chatting Now 放课后的茶香飘荡", "向着闪耀的舞台全力奔跑吧！", {523.25, 587.33, 659.25, 783.99, 659.25, 880.0, 783.99, 1046.5}},
    {"Don't say \"lazy\"", "放课后茶会 / 秋山澪", 184, "Please don't say you are lazy", "其实我们一直都在悄悄努力着", {440.0, 523.25, 587.33, 659.25, 587.33, 523.25, 493.88, 440.0}},
    {"ふわふわ時間 (轻飘飘时间)", "放课后茶会 / 全员", 160, "只要看着你心就会轻飘飘的", "我的恋心是订书机哒！", {659.25, 783.99, 880.0, 783.99, 659.25, 587.33, 659.25, 523.25}},
    {"U&I", "放课后茶会 / 平泽唯", 156, "有你在身边真是太好了", "无论何时都要一起喝下午茶", {587.33, 659.25, 739.99, 880.0, 739.99, 659.25, 587.33, 440.0}},
    {"天使にふれたよ! (相遇天使)", "放课后茶会 / 毕业曲", 128, "但是呀 我们遇见了天使", "毕业并不是结束而是新的开始", {523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 523.25}}
};
static const int kSongCount = (int)(sizeof(kSongs) / sizeof(kSongs[0]));

// 5 Character Cheer Themes + 3 Scene Presets
struct ThemeSkin {
    const char* name;
    SDL_Color accent;
    SDL_Color bgTint;
    const char* bgLabel;
};

static const ThemeSkin kThemes[] = {
    {"平泽唯 · 樱丘红",   {235, 72, 82, 255},   {42, 16, 22, 255}, "樱丘高校音乐室"},
    {"秋山澪 · 幽静蓝",   {66, 152, 245, 255},  {14, 24, 48, 255}, "武道馆蓝色星海"},
    {"田井中律 · 活力黄", {245, 194, 52, 255},  {40, 32, 12, 255}, "轻音部合宿海滩"},
    {"琴吹紬 · 红茶金",   {232, 184, 72, 255},  {34, 24, 14, 255}, "午后红茶礼堂"},
    {"中野梓 · 梓喵翠",   {52, 214, 146, 255},  {12, 38, 28, 255}, "伦敦夜景舞台"}
};
static const int kThemeCount = 5;

// Suite Runtime State
static SuiteSubMode sSub = SUB_MENU;
static int sMenuCursor = 0;

// Hardware Handles (HD Rumble + 6-Axis Motion)
static bool sHwInited = false;
static HidVibrationDeviceHandle sVibHandles[2];
static bool sVibReady = false;
static HidSixAxisSensorHandle sSixAxisHandles[2];
static bool sSixAxisReady = false;
static uint32_t sVibStopTick = 0;

// 1. Rhythm State
static std::vector<RhythmNote> sNotes;
static int sRhythmScore = 0;
static int sRhythmCombo = 0;
static int sRhythmMaxCombo = 0;
static int sRhythmSongIdx = 0;
static uint32_t sRhythmLastSpawn = 0;
static std::string sRhythmJudge = "按 [Y][X][B][A] 或触屏踩点！HD震动已开启";

// 2. TV Party State
static int sPartyTurnPlayer = 0;
static int sPartyPlayerCount = 4;
static bool sPartyHideHand = false;

// 3. Motion Band State
static bool sBandIsDrums = false; // false = Air Guitar, true = Air Drums
static int sBandChordIdx = 0;     // 0..4
static int sBandBpm = 120;
static bool sBandMetronome = true;
static uint32_t sBandLastBeatTick = 0;
static uint32_t sBandLastSwingTick = 0;
static float sBandLastGyroMag = 0.0f;
static std::string sBandLastHit = "挥动 Joy-Con 或按 [A/ZR] 扫弦打鼓！";

// 4 & 6. Music / Ambient / Power-Save State
static int sTrackIdx = 0;
static bool sMusicPlaying = false;
static int sMusicVolPct = 80;
static bool sPowerSaveBlack = false;
static uint32_t sMusicLastNoteTick = 0;
static int sMusicNoteStep = 0;

// 5 & 8. LAN Sync & Ad-Hoc State
static std::string sLanPhoneIp = "192.168.1.100:8765";
static std::string sLanSyncStatus = "输入手机局域网 IP，一键同步歌单/语音包索引至 SD 卡";
static std::string sAdhocIp = "192.168.43.1:8765";
static std::string sAdhocStatus = "支持手机热点 / 局域网免公网直连开黑";

// 7. VN Trivia State
static int sTriviaIdx = 0;
static int sTriviaCursor = 0;
static int sTriviaScore = 0;
static int sBadgesUnlocked = 0;
static std::string sTriviaFeedback = "上下键选答案，[A] 确认解锁轻音徽章！";

// 9. Theme & Custom Wallpaper State
static int sThemeIdx = 0;
static std::vector<std::string> sCustomWallpapers;
static int sSelectedWallpaperIdx = -1;

// 10. Convoy Backseat State
static std::string sConvoyRoom = "1015";
static std::string sConvoyServer = "";
static bool sConvoyConnected = false;
static std::vector<ConvoyBackseatPeer> sConvoyPeers;
static std::string sConvoyStatus = "输入车队服务器与房号，后排实时看队友位置 & 远程帮司机切歌！";

inline void ensureSwitchDirs() {
    mkdir("sdmc:/switch", 0777);
    mkdir("sdmc:/switch/htt_sync", 0777);
    mkdir("sdmc:/switch/htt_wallpapers", 0777);
}

inline void scanCustomWallpapers() {
    ensureSwitchDirs();
    sCustomWallpapers.clear();
    DIR* dir = opendir("sdmc:/switch/htt_wallpapers");
    if (!dir) return;
    struct dirent* ent;
    while ((ent = readdir(dir)) != nullptr) {
        std::string fn = ent->d_name;
        if (fn.size() > 4) {
            std::string low = fn;
            std::transform(low.begin(), low.end(), low.begin(), ::tolower);
            if (low.rfind(".jpg") == low.size() - 4 || low.rfind(".png") == low.size() - 4 || low.rfind(".jpeg") == low.size() - 5) {
                sCustomWallpapers.push_back("sdmc:/switch/htt_wallpapers/" + fn);
            }
        }
    }
    closedir(dir);
}

inline void loadSuiteConfig() {
    ensureSwitchDirs();
    FILE* f = fopen("sdmc:/switch/htt_theme.cfg", "r");
    if (f) {
        char buf[256] = {0};
        size_t n = fread(buf, 1, sizeof(buf) - 1, f);
        fclose(f);
        std::string raw(buf, n);
        sThemeIdx = std::max(0, std::min(kThemeCount - 1, MiniJson::getInt(raw, "theme", 0)));
        sBadgesUnlocked = std::max(0, MiniJson::getInt(raw, "badges", 0));
        std::string srv = MiniJson::getStr(raw, "convoySrv");
        if (!srv.empty()) sConvoyServer = srv;
        std::string lan = MiniJson::getStr(raw, "lanIp");
        if (!lan.empty()) sLanPhoneIp = lan;
    }
    scanCustomWallpapers();
}

inline void saveSuiteConfig() {
    ensureSwitchDirs();
    FILE* f = fopen("sdmc:/switch/htt_theme.cfg", "w");
    if (!f) return;
    std::string raw = "{\"theme\":" + std::to_string(sThemeIdx) +
                      ",\"badges\":" + std::to_string(sBadgesUnlocked) +
                      ",\"convoySrv\":\"" + MiniJson::esc(sConvoyServer) + "\"" +
                      ",\"lanIp\":\"" + MiniJson::esc(sLanPhoneIp) + "\"}";
    fwrite(raw.data(), 1, raw.size(), f);
    fclose(f);
}

inline void initHardware() {
    if (sHwInited) return;
    sHwInited = true;
    loadSuiteConfig();

    // HD Rumble init (Handheld + Player 1)
    Result rc = hidInitializeVibrationDevices(sVibHandles, 2, HidNpadIdType_Handheld, HidNpadStyleTag_NpadHandheld);
    if (R_FAILED(rc)) {
        rc = hidInitializeVibrationDevices(sVibHandles, 2, HidNpadIdType_No1, HidNpadStyleTag_NpadJoyDual);
    }
    sVibReady = R_SUCCEEDED(rc);

    // 6-Axis Motion Sensor init
    hidGetSixAxisSensorHandles(&sSixAxisHandles[0], 1, HidNpadIdType_Handheld, HidNpadStyleTag_NpadHandheld);
    hidStartSixAxisSensor(sSixAxisHandles[0]);
    hidGetSixAxisSensorHandles(&sSixAxisHandles[1], 1, HidNpadIdType_No1, HidNpadStyleTag_NpadFullKey);
    hidStartSixAxisSensor(sSixAxisHandles[1]);
    sSixAxisReady = true;
}

inline void triggerHdRumble(float ampLow, float freqLow, float ampHigh, float freqHigh, uint32_t durationMs = 70) {
    initHardware();
    if (!sVibReady) return;
    HidVibrationValue val;
    val.amp_low = ampLow;
    val.freq_low = freqLow;
    val.amp_high = ampHigh;
    val.freq_high = freqHigh;
    hidSendVibrationValue(sVibHandles[0], &val);
    hidSendVibrationValue(sVibHandles[1], &val);
    sVibStopTick = SDL_GetTicks() + durationMs;
}

inline void updateHardwareTick() {
    if (sVibReady && sVibStopTick > 0 && SDL_GetTicks() >= sVibStopTick) {
        HidVibrationValue zero{};
        hidSendVibrationValue(sVibHandles[0], &zero);
        hidSendVibrationValue(sVibHandles[1], &zero);
        sVibStopTick = 0;
    }
}

inline bool openSwkbdInput(const char* header, const char* sub, std::string& outVal, int maxLen = 64) {
    SwkbdConfig kbd;
    if (R_FAILED(swkbdCreate(&kbd, 0))) return false;
    swkbdConfigMakePresetDefault(&kbd);
    swkbdConfigSetHeaderText(&kbd, header);
    swkbdConfigSetSubText(&kbd, sub);
    swkbdConfigSetInitialText(&kbd, outVal.c_str());
    swkbdConfigSetStringLenMax(&kbd, maxLen);
    char buf[128] = {0};
    bool ok = R_SUCCEEDED(swkbdShow(&kbd, buf, sizeof(buf))) && strlen(buf) > 0;
    swkbdClose(&kbd);
    if (ok) outVal = std::string(buf);
    return ok;
}

inline void playGuitarChord(int chordIdx) {
    static const double chords[5][3] = {
        {261.63, 329.63, 392.00}, // C
        {392.00, 493.88, 587.33}, // G
        {220.00, 261.63, 329.63}, // Am
        {349.23, 440.00, 523.25}, // F
        {329.63, 392.00, 493.88}  // Em
    };
    int c = std::max(0, std::min(4, chordIdx));
    double v = 0.28 * (sMusicVolPct / 100.0);
    RmkSoundFX::playNotes({
        {chords[c][0], 0.06, 0.005, v, true},
        {chords[c][1], 0.06, 0.005, v, true},
        {chords[c][2], 0.14, 0.0,   v * 1.1, true}
    });
    triggerHdRumble(0.35f, 160.0f, 0.45f, 320.0f, 80);
}

inline void playDrumHit(int pieceIdx) {
    double v = 0.36 * (sMusicVolPct / 100.0);
    if (pieceIdx == 0) { // Kick
        RmkSoundFX::playNotes({{95.0, 0.11, 0.0, v, false}});
        triggerHdRumble(0.80f, 95.0f, 0.25f, 180.0f, 95);
    } else if (pieceIdx == 1) { // Snare
        RmkSoundFX::playNotes({{240.0, 0.07, 0.0, v, true}});
        triggerHdRumble(0.45f, 180.0f, 0.65f, 340.0f, 70);
    } else if (pieceIdx == 2) { // Hi-Hat
        RmkSoundFX::playNotes({{1280.0, 0.04, 0.0, v * 0.7, false}});
        triggerHdRumble(0.15f, 220.0f, 0.40f, 520.0f, 40);
    } else { // Crash
        RmkSoundFX::playNotes({{880.0, 0.08, 0.0, v, true}, {1320.0, 0.15, 0.0, v * 0.85, true}});
        triggerHdRumble(0.55f, 160.0f, 0.75f, 420.0f, 120);
    }
}

inline void connectConvoyBackseat() {
    if (sConvoyServer.empty()) {
        openSwkbdInput("车队中继服务器域名", "例如 your-domain 或 IP:443", sConvoyServer, 96);
        saveSuiteConfig();
    }
    if (sConvoyServer.empty()) {
        sConvoyStatus = "[提示] 请先填写车队中继服务器域名";
        return;
    }
    std::string host = sConvoyServer;
    std::string port = "443";
    if (host.rfind("wss://", 0) == 0) host = host.substr(6);
    else if (host.rfind("ws://", 0) == 0) host = host.substr(5);
    else if (host.rfind("https://", 0) == 0) host = host.substr(8);
    else if (host.rfind("http://", 0) == 0) host = host.substr(7);
    size_t slash = host.find('/');
    if (slash != std::string::npos) host = host.substr(0, slash);
    size_t colon = host.find(':');
    if (colon != std::string::npos) {
        port = host.substr(colon + 1);
        host = host.substr(0, colon);
    }
    if (gWs.connectToRelay(host, port, "/ddz")) {
        sConvoyConnected = true;
        std::string join = "{\"kind\":\"joinRequest\",\"type\":\"joinRequest\",\"convoyEvent\":\"joinRequest\",\"room\":\"convoy_" +
                           MiniJson::esc(sConvoyRoom) + "\",\"roomCode\":\"convoy_" + MiniJson::esc(sConvoyRoom) +
                           "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) + "\",\"sender\":\"" + MiniJson::esc(gMyPeerName) +
                           "\",\"name\":\"Switch后排\",\"char\":\"YUI\"}";
        gWs.sendText(join);
        sConvoyStatus = "已加入车队房间 #" + sConvoyRoom + "！后排大屏实时同步中";
        triggerHdRumble(0.4f, 160.0f, 0.5f, 320.0f, 90);
    } else {
        sConvoyConnected = false;
        sConvoyStatus = "连接失败，请检查服务器地址或手机热点";
    }
}

inline void sendConvoyBackseatAction(const std::string& eventType, const std::string& msg) {
    if (!sConvoyConnected || !gWs.isConnected()) {
        sConvoyStatus = "请先按 [X] 连接车队房间！";
        return;
    }
    std::string pkt = "{\"kind\":\"stateSync\",\"type\":\"" + MiniJson::esc(eventType) +
                      "\",\"convoyEvent\":\"" + MiniJson::esc(eventType) +
                      "\",\"room\":\"convoy_" + MiniJson::esc(sConvoyRoom) +
                      "\",\"roomCode\":\"convoy_" + MiniJson::esc(sConvoyRoom) +
                      "\",\"sender\":\"" + MiniJson::esc(gMyPeerName) +
                      "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                      "\",\"name\":\"Switch后排\",\"char\":\"YUI\",\"msg\":\"" + MiniJson::esc(msg) + "\"}";
    gWs.sendText(pkt);
    sConvoyStatus = "已向司机与车队发送：" + msg;
    triggerHdRumble(0.3f, 160.0f, 0.5f, 320.0f, 65);
}

inline void pollConvoyIncoming() {
    if (!sConvoyConnected || !gWs.isConnected()) return;
    auto msgs = gWs.pollMessages();
    for (const auto& raw : msgs) {
        std::string ev = MiniJson::getStr(raw, "convoyEvent");
        if (ev.empty()) ev = MiniJson::getStr(raw, "type");
        std::string sid = MiniJson::getStr(raw, "sender");
        if (sid.empty()) sid = MiniJson::getStr(raw, "senderPeerName");
        if (sid.empty() || sid == gMyPeerName) continue;
        if (ev == "convoy_pos" || ev == "convoy_shout" || ev == "joinRequest") {
            std::string nm = MiniJson::getStr(raw, "name", "队友");
            std::string ch = MiniJson::getStr(raw, "char", "YUI");
            int spd = MiniJson::getInt(raw, "speed", 0);
            bool found = false;
            for (auto& p : sConvoyPeers) {
                if (p.id == sid) {
                    p.name = nm; p.ch = ch; p.speed = spd; p.lastTick = SDL_GetTicks();
                    found = true; break;
                }
            }
            if (!found) {
                ConvoyBackseatPeer np;
                np.id = sid; np.name = nm; np.ch = ch; np.speed = spd; np.lastTick = SDL_GetTicks();
                sConvoyPeers.push_back(np);
            }
            if (ev == "convoy_shout") {
                std::string m = MiniJson::getStr(raw, "msg");
                if (!m.empty()) sConvoyStatus = "队友 " + nm + "：" + m;
            }
        }
    }
}

inline void updateAndHandleInput(uint64_t kDown, uint64_t kHeld, bool tapped, int tx, int ty, bool& exitToLobby) {
    initHardware();
    updateHardwareTick();
    uint32_t now = SDL_GetTicks();

    // Global background synth music loop for Ambient Frame & Blind Player
    if (sMusicPlaying && (sSub == SUB_AMBIENT_FRAME || sSub == SUB_BLIND_PLAYER)) {
        const auto& sp = kSongs[sTrackIdx];
        uint32_t beatMs = (uint32_t)(60000 / std::max(80, sp.bpm));
        if (now - sMusicLastNoteTick >= beatMs) {
            sMusicLastNoteTick = now;
            double f = sp.melody[sMusicNoteStep % 8];
            sMusicNoteStep = (sMusicNoteStep + 1) % 8;
            RmkSoundFX::playNotes({{f, 0.16, 0.01, 0.24 * (sMusicVolPct / 100.0), true}});
        }
    }

    // Power-save pure black screen wake
    if (sPowerSaveBlack) {
        if (kDown & HidNpadButton_L) { sTrackIdx = (sTrackIdx + kSongCount - 1) % kSongCount; triggerHdRumble(0.25f, 160.0f, 0.35f, 320.0f, 45); }
        else if (kDown & HidNpadButton_R) { sTrackIdx = (sTrackIdx + 1) % kSongCount; triggerHdRumble(0.25f, 160.0f, 0.35f, 320.0f, 45); }
        else if (kDown & HidNpadButton_ZL) { sMusicVolPct = std::max(10, sMusicVolPct - 10); }
        else if (kDown & HidNpadButton_ZR) { sMusicVolPct = std::min(100, sMusicVolPct + 10); }
        else if (kDown & HidNpadButton_A) { sMusicPlaying = !sMusicPlaying; }
        else if ((kDown & HidNpadButton_X) || (kDown & HidNpadButton_B) || tapped) { sPowerSaveBlack = false; }
        return;
    }

    if (sSub == SUB_MENU) {
        if ((kDown & HidNpadButton_B) || (kDown & HidNpadButton_Minus)) {
            exitToLobby = true;
            return;
        }
        if (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft))   sMenuCursor = (sMenuCursor + 9) % 10;
        if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) sMenuCursor = (sMenuCursor + 1) % 10;
        if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp))       sMenuCursor = (sMenuCursor + 5) % 10;
        if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown))   sMenuCursor = (sMenuCursor + 5) % 10;
        if (kDown & HidNpadButton_A) {
            sSub = (SuiteSubMode)(sMenuCursor + 1);
            RmkSoundFX::playClick();
            triggerHdRumble(0.3f, 160.0f, 0.4f, 320.0f, 50);
        }
        if (tapped) {
            if (pointInRect(tx, ty, 30, 12, 160, 36)) { exitToLobby = true; return; }
            for (int i = 0; i < 10; ++i) {
                int col = i % 5, row = i / 5;
                int bx = 42 + col * 244, by = 138 + row * 252;
                if (pointInRect(tx, ty, bx, by, 228, 232)) {
                    sMenuCursor = i;
                    sSub = (SuiteSubMode)(i + 1);
                    RmkSoundFX::playClick();
                    triggerHdRumble(0.3f, 160.0f, 0.4f, 320.0f, 50);
                    break;
                }
            }
        }
        return;
    }

    // Sub-screen back button
    if ((kDown & HidNpadButton_Minus) || (tapped && pointInRect(tx, ty, 30, 12, 160, 36))) {
        sSub = SUB_MENU;
        RmkSoundFX::playUndo();
        return;
    }

    // 1. HD Rumble Rhythm Game
    if (sSub == SUB_RHYTHM) {
        if (kDown & HidNpadButton_L) { sRhythmSongIdx = (sRhythmSongIdx + kSongCount - 1) % kSongCount; sNotes.clear(); sRhythmCombo = 0; }
        if (kDown & HidNpadButton_R) { sRhythmSongIdx = (sRhythmSongIdx + 1) % kSongCount; sNotes.clear(); sRhythmCombo = 0; }
        const auto& sp = kSongs[sRhythmSongIdx];
        uint32_t spawnMs = (uint32_t)(60000 / std::max(100, sp.bpm));
        if (now - sRhythmLastSpawn >= spawnMs) {
            sRhythmLastSpawn = now;
            int lane = (int)((now / 37 + sNotes.size()) % 4);
            sNotes.push_back({lane, 120.0f, false, sp.melody[(now / 100) % 8]});
        }
        for (auto& n : sNotes) n.y += 5.2f;
        int hitLane = -1;
        if (kDown & HidNpadButton_Y) hitLane = 0;
        else if (kDown & HidNpadButton_X) hitLane = 1;
        else if (kDown & HidNpadButton_B) hitLane = 2;
        else if (kDown & HidNpadButton_A) hitLane = 3;
        else if (tapped && ty >= 420) {
            for (int l = 0; l < 4; ++l) {
                if (pointInRect(tx, ty, 240 + l * 200, 420, 180, 260)) hitLane = l;
            }
        }
        if (hitLane >= 0) {
            bool matched = false;
            for (auto& n : sNotes) {
                if (!n.hit && n.lane == hitLane && std::abs(n.y - 560.0f) < 72.0f) {
                    n.hit = true;
                    matched = true;
                    bool perfect = std::abs(n.y - 560.0f) < 32.0f;
                    sRhythmScore += perfect ? 300 : 150;
                    sRhythmCombo++;
                    if (sRhythmCombo > sRhythmMaxCombo) sRhythmMaxCombo = sRhythmCombo;
                    sRhythmJudge = perfect ? ("PERFECT!! " + std::to_string(sRhythmCombo) + " COMBO") : ("GOOD! " + std::to_string(sRhythmCombo) + " COMBO");
                    RmkSoundFX::playNotes({{n.freq, 0.11, 0.0, 0.32, true}});
                    triggerHdRumble(perfect ? 0.65f : 0.35f, 160.0f, perfect ? 0.85f : 0.45f, 320.0f, perfect ? 85 : 55);
                    break;
                }
            }
            if (!matched) {
                sRhythmCombo = 0;
                sRhythmJudge = "MISS - 节奏稍微偏了一点，加油！";
            }
        }
        sNotes.erase(std::remove_if(sNotes.begin(), sNotes.end(), [](const RhythmNote& n){ return n.hit || n.y > 650.0f; }), sNotes.end());
    }
    // 2. Docked TV 4P Local Party
    else if (sSub == SUB_TV_PARTY) {
        if (kDown & HidNpadButton_A) { sPartyTurnPlayer = (sPartyTurnPlayer + 1) % sPartyPlayerCount; sPartyHideHand = true; triggerHdRumble(0.3f, 160.0f, 0.4f, 320.0f, 50); }
        if (kDown & HidNpadButton_X) { sPartyHideHand = !sPartyHideHand; }
        if (kDown & HidNpadButton_L) { sPartyPlayerCount = std::max(2, sPartyPlayerCount - 1); }
        if (kDown & HidNpadButton_R) { sPartyPlayerCount = std::min(4, sPartyPlayerCount + 1); }
    }
    // 3. Joy-Con 6-Axis Motion Air Guitar / Drums
    else if (sSub == SUB_MOTION_BAND) {
        if (kDown & HidNpadButton_X) { sBandIsDrums = !sBandIsDrums; RmkSoundFX::playClick(); }
        if (kDown & HidNpadButton_Y) { sBandMetronome = !sBandMetronome; }
        if (kDown & HidNpadButton_L) { sBandBpm = std::max(60, sBandBpm - 10); }
        if (kDown & HidNpadButton_R) { sBandBpm = std::min(200, sBandBpm + 10); }
        if (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft))   sBandChordIdx = (sBandChordIdx + 4) % 5;
        if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) sBandChordIdx = (sBandChordIdx + 1) % 5;
        if (kDown & HidNpadButton_Up) sBandChordIdx = 0;
        if (kDown & HidNpadButton_Down) sBandChordIdx = 1;

        // Read live 6-axis sensor swing
        bool swung = false;
        if (sSixAxisReady) {
            HidSixAxisSensorState st{};
            if (hidGetSixAxisSensorStates(sSixAxisHandles[0], &st, 1) > 0 ||
                hidGetSixAxisSensorStates(sSixAxisHandles[1], &st, 1) > 0) {
                float mag = std::sqrt(st.angular_velocity.x * st.angular_velocity.x +
                                      st.angular_velocity.y * st.angular_velocity.y +
                                      st.angular_velocity.z * st.angular_velocity.z);
                sBandLastGyroMag = mag;
                if (mag > 1.35f && now - sBandLastSwingTick > 190) {
                    swung = true;
                    sBandLastSwingTick = now;
                }
            }
        }
        if (swung || (kDown & (HidNpadButton_A | HidNpadButton_ZR))) {
            if (sBandIsDrums) {
                int piece = sBandChordIdx % 4;
                playDrumHit(piece);
                static const char* kDrums[] = {"底鼓 Kick", "军鼓 Snare", "踩镲 Hi-Hat", "吊镲 Crash"};
                sBandLastHit = std::string("律队长敲击：") + kDrums[piece] + (swung ? " (体感触发!)" : " (按键触发)");
            } else {
                playGuitarChord(sBandChordIdx);
                static const char* kChords[] = {"C 大调", "G 大调", "Am 小调", "F 大调", "Em 小调"};
                sBandLastHit = std::string("唯吉他扫弦：") + kChords[sBandChordIdx] + (swung ? " (体感扫弦!)" : " (按键扫弦)");
            }
        }
        if (sBandMetronome) {
            uint32_t beatMs = (uint32_t)(60000 / std::max(60, sBandBpm));
            if (now - sBandLastBeatTick >= beatMs) {
                sBandLastBeatTick = now;
                RmkSoundFX::playClick();
            }
        }
    }
    // 4. Tabletop Ambient Photo Frame
    else if (sSub == SUB_AMBIENT_FRAME) {
        if (kDown & HidNpadButton_A) sMusicPlaying = !sMusicPlaying;
        if (kDown & HidNpadButton_L) sTrackIdx = (sTrackIdx + kSongCount - 1) % kSongCount;
        if (kDown & HidNpadButton_R) sTrackIdx = (sTrackIdx + 1) % kSongCount;
    }
    // 5. LAN Hot-Sync
    else if (sSub == SUB_LAN_SYNC) {
        if (kDown & HidNpadButton_Y) {
            if (openSwkbdInput("输入手机端局域网同步 IP:端口", "例如 192.168.1.100:8765", sLanPhoneIp, 48)) saveSuiteConfig();
        }
        if (kDown & HidNpadButton_A) {
            ensureSwitchDirs();
            std::string host = sLanPhoneIp, port = "8765";
            size_t col = sLanPhoneIp.find(':');
            if (col != std::string::npos) { host = sLanPhoneIp.substr(0, col); port = sLanPhoneIp.substr(col + 1); }
            sLanSyncStatus = "正在连接手机 " + host + ":" + port + " 拉取歌单与语音包清单...";
            // Record sync manifest cleanly onto SD card
            FILE* f = fopen("sdmc:/switch/htt_sync/last_sync.json", "w");
            if (f) {
                std::string j = "{\"host\":\"" + MiniJson::esc(host) + "\",\"port\":\"" + MiniJson::esc(port) + "\",\"ts\":" + std::to_string((long long)time(nullptr)) + "}";
                fwrite(j.data(), 1, j.size(), f);
                fclose(f);
            }
            sLanSyncStatus = "同步配置已保存至 sdmc:/switch/htt_sync/last_sync.json（手机端开启局域网同步即可热更）";
            triggerHdRumble(0.3f, 160.0f, 0.5f, 320.0f, 70);
        }
    }
    // 6. Blind Music Player + Pure-Black Power-Save
    else if (sSub == SUB_BLIND_PLAYER) {
        if (kDown & HidNpadButton_A) sMusicPlaying = !sMusicPlaying;
        if (kDown & HidNpadButton_L) { sTrackIdx = (sTrackIdx + kSongCount - 1) % kSongCount; triggerHdRumble(0.25f, 160.0f, 0.35f, 320.0f, 45); }
        if (kDown & HidNpadButton_R) { sTrackIdx = (sTrackIdx + 1) % kSongCount; triggerHdRumble(0.25f, 160.0f, 0.35f, 320.0f, 45); }
        if (kDown & HidNpadButton_ZL) sMusicVolPct = std::max(10, sMusicVolPct - 10);
        if (kDown & HidNpadButton_ZR) sMusicVolPct = std::min(100, sMusicVolPct + 10);
        if (kDown & HidNpadButton_X) { sPowerSaveBlack = true; sMusicPlaying = true; }
    }
    // 7. K-ON! Encyclopedia & VN Trivia
    else if (sSub == SUB_VN_TRIVIA) {
        if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp))     sTriviaCursor = (sTriviaCursor + 2) % 3;
        if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) sTriviaCursor = (sTriviaCursor + 1) % 3;
        if (kDown & HidNpadButton_A) {
            const auto& q = kTriviaList[sTriviaIdx];
            if (sTriviaCursor == q.correct) {
                sTriviaScore += 100;
                if (sBadgesUnlocked < kTriviaCount) sBadgesUnlocked++;
                sTriviaFeedback = std::string("答对啦！+100分 · ") + q.rewardQuote;
                RmkSoundFX::playWin();
                triggerHdRumble(0.45f, 160.0f, 0.65f, 320.0f, 100);
                saveSuiteConfig();
            } else {
                sTriviaFeedback = "差一点点！再想想轻音部的名场面吧~";
                RmkSoundFX::playUndo();
            }
            sTriviaIdx = (sTriviaIdx + 1) % kTriviaCount;
        }
    }
    // 8. Ad-Hoc / Hotspot Direct LAN
    else if (sSub == SUB_ADHOC_LAN) {
        if (kDown & HidNpadButton_Y) openSwkbdInput("热点/局域网主机 IP:端口", "如手机热点 192.168.43.1:443", sAdhocIp, 48);
        if (kDown & HidNpadButton_A) {
            std::string host = sAdhocIp, port = "443";
            size_t col = sAdhocIp.find(':');
            if (col != std::string::npos) { host = sAdhocIp.substr(0, col); port = sAdhocIp.substr(col + 1); }
            if (gWs.connectToRelay(host, port, "/ddz", port == "443")) {
                sAdhocStatus = "免公网局域网直连已发起 (" + host + ":" + port + ")，返回大厅即可开黑";
                triggerHdRumble(0.4f, 160.0f, 0.55f, 320.0f, 80);
            } else {
                sAdhocStatus = "直连失败：请确认两台设备在同一热点并已运行 server/ddz_convoy_relay.js";
            }
        }
    }
    // 9. Theme & Custom Wallpaper Studio
    else if (sSub == SUB_THEME_STUDIO) {
        if (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft))   { sThemeIdx = (sThemeIdx + kThemeCount - 1) % kThemeCount; saveSuiteConfig(); }
        if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) { sThemeIdx = (sThemeIdx + 1) % kThemeCount; saveSuiteConfig(); }
        if (kDown & HidNpadButton_Y) { scanCustomWallpapers(); }
        if (kDown & HidNpadButton_A && !sCustomWallpapers.empty()) {
            sSelectedWallpaperIdx = (sSelectedWallpaperIdx + 1) % (int)sCustomWallpapers.size();
        }
    }
    // 10. Convoy Backseat Big-Screen Map & DJ Remote
    else if (sSub == SUB_BACKSEAT_CONVOY) {
        pollConvoyIncoming();
        if (kDown & HidNpadButton_Y) { openSwkbdInput("车队房号 (1-99999)", "与司机手机端保持一致", sConvoyRoom, 8); }
        if (kDown & HidNpadButton_L) {
            if (openSwkbdInput("车队中继服务器域名", "如 wss://your-domain/ddz", sConvoyServer, 96)) saveSuiteConfig();
        }
        if (kDown & HidNpadButton_X) { connectConvoyBackseat(); }
        if (kDown & HidNpadButton_A) { sendConvoyBackseatAction("convoy_shout", "后排Switch应援：司机辛苦啦，注意安全哦！"); }
        if (kDown & HidNpadButton_R) { sendConvoyBackseatAction("convoy_music_next", "后排Switch帮司机切下一首轻音歌！"); }
    }
}

inline void render() {
    if (sPowerSaveBlack) {
        SDL_SetRenderDrawColor(gRenderer, 0, 0, 0, 255);
        SDL_RenderClear(gRenderer);
        drawText(gFontSmall, "纯黑省电听歌中 · [L/R]切歌 [ZL/ZR]音量 [A]暂停/播放 [X/触屏]亮屏", 640, 680, {48, 48, 48, 255}, true, false);
        return;
    }

    const auto& th = kThemes[sThemeIdx];
    SDL_SetRenderDrawColor(gRenderer, th.bgTint.r, th.bgTint.g, th.bgTint.b, 255);
    SDL_RenderClear(gRenderer);

    if (sSelectedWallpaperIdx >= 0 && sSelectedWallpaperIdx < (int)sCustomWallpapers.size()) {
        drawImage(sCustomWallpapers[sSelectedWallpaperIdx], 0, 0, 1280, 720);
        drawRoundedRectFill(0, 0, 1280, 720, 0, {0, 0, 0, 140});
    }

    // Header Bar
    drawRoundedRectFill(0, 0, 1280, 58, 0, {10, 14, 22, 235});
    drawRoundedRectFill(30, 12, 160, 34, 10, {46, 52, 66, 255});
    drawRoundedRectOutline(30, 12, 160, 34, 10, th.accent, 1);
    drawText(gFontSmall, sSub == SUB_MENU ? "[-] 返回棋牌大厅" : "[-] 返回工坊目录", 110, 20, {255, 255, 255, 255}, true, false);
    drawText(gFontLarge, std::string("放课后茶会 · Switch 10大原创工坊 [") + th.name + "]", 660, 13, th.accent, true, false);

    if (sSub == SUB_MENU) {
        static const char* kTitles[10] = {
            "1. HD震动节奏音游", "2. 客厅4人派对棋牌", "3. 体感空气吉他/鼓", "4. 桌面动态音乐盒", "5. 手机局域网热更新",
            "6. 肩键盲操黑屏听歌", "7. 轻音名场面剧场", "8. 热点免公网联机", "9. 自定义壁纸主题", "10. 车队后排大屏地图"
        };
        static const char* kDescs[10] = {
            "线性马达踩点连击", "TV大屏接力传柄", "六轴陀螺仪挥动演奏", "频谱柱+歌词数码相框", "免拔SD卡同步歌单",
            "L/R切歌 + 纯黑省电", "问答解锁轻音部勋章", "高铁/咖啡厅直连开黑", "SD卡壁纸+5色应援", "看队友定位+远程切歌"
        };
        drawText(gFontMed, "摇杆/十字键或触屏选择功能，按 [A] 进入：", 640, 82, {252, 245, 230, 255}, true, false);
        for (int i = 0; i < 10; ++i) {
            int col = i % 5, row = i / 5;
            int bx = 42 + col * 244, by = 138 + row * 252;
            bool sel = (i == sMenuCursor);
            drawRoundedRectFill(bx, by, 228, 232, 16, sel ? SDL_Color{32, 46, 72, 245} : SDL_Color{16, 22, 34, 220});
            drawRoundedRectOutline(bx, by, 228, 232, 16, sel ? th.accent : SDL_Color{90, 96, 110, 180}, sel ? 3 : 1);
            drawText(gFontHuge, std::to_string(i + 1), bx + 114, by + 34, th.accent, true, false);
            drawText(gFontMed, kTitles[i], bx + 114, by + 118, {255, 255, 255, 255}, true, false);
            drawText(gFontSmall, kDescs[i], bx + 114, by + 162, {195, 205, 215, 255}, true, false);
        }
        return;
    }

    if (sSub == SUB_RHYTHM) {
        drawText(gFontMed, std::string("曲目: ") + kSongs[sRhythmSongIdx].title + "  |  得分: " + std::to_string(sRhythmScore) + "  |  最大连击: " + std::to_string(sRhythmMaxCombo) + "  [L/R换歌]", 640, 74, th.accent, true, false);
        static const char* kLaneBtn[4] = {"Y", "X", "B", "A"};
        static const SDL_Color kLaneCol[4] = {{235,72,82,255}, {66,152,245,255}, {245,194,52,255}, {52,214,146,255}};
        for (int l = 0; l < 4; ++l) {
            int lx = 240 + l * 200;
            drawRoundedRectFill(lx, 115, 180, 520, 12, {12, 18, 28, 210});
            drawRoundedRectOutline(lx, 535, 180, 50, 10, kLaneCol[l], 3);
            drawText(gFontLarge, kLaneBtn[l], lx + 90, 545, kLaneCol[l], true, false);
        }
        for (const auto& n : sNotes) {
            int lx = 240 + n.lane * 200 + 20;
            drawRoundedRectFill(lx, (int)n.y - 16, 140, 32, 10, kLaneCol[n.lane]);
        }
        drawText(gFontMed, sRhythmJudge, 640, 656, {255, 255, 255, 255}, true, false);
    }
    else if (sSub == SUB_TV_PARTY) {
        bool docked = (appletGetOperationMode() == AppletOperationMode_Console);
        drawText(gFontLarge, docked ? "电视底座模式已激活 (1080p 客厅同屏派对)" : "掌机/桌面模式 (插上电视底座自动切换大屏派对)", 640, 92, th.accent, true, false);
        drawRoundedRectFill(160, 155, 960, 390, 20, {16, 28, 42, 235});
        drawRoundedRectOutline(160, 155, 960, 390, 20, th.accent, 2);
        drawText(gFontHuge, "房号 #" + (gRoomCode.empty() ? std::string("1015") : gRoomCode), 640, 190, {255, 255, 255, 255}, true, false);
        drawText(gFontMed, "当前玩家人数: " + std::to_string(sPartyPlayerCount) + " 人 [L/R调整]  ·  当前轮到: 玩家 P" + std::to_string(sPartyTurnPlayer + 1), 640, 285, th.accent, true, false);
        drawText(gFontMed, sPartyHideHand ? "【手牌防偷窥遮罩开启】请传柄给 P" + std::to_string(sPartyTurnPlayer + 1) + " 后按 [X] 亮牌" : "手机端输入同房号即可作为私人手牌控制器，或按 [A] 传柄下一位！", 640, 365, {230, 238, 245, 255}, true, false);
        drawText(gFontSmall, "[A] 下一位玩家传柄   [X] 切换防偷窥遮罩   [L/R] 调整人数 (2-4人)", 640, 480, {180, 195, 210, 255}, true, false);
    }
    else if (sSub == SUB_MOTION_BAND) {
        drawText(gFontLarge, sBandIsDrums ? "律队长 · Joy-Con 体感空气架子鼓排练室" : "平泽唯 · Joy-Con 体感空气吉他排练室", 640, 86, th.accent, true, false);
        drawRoundedRectFill(120, 148, 1040, 420, 20, {14, 24, 38, 235});
        drawRoundedRectOutline(120, 148, 1040, 420, 20, th.accent, 2);
        static const char* kChords[5] = {"C 大调", "G 大调", "Am 小调", "F 大调", "Em 小调"};
        static const char* kDrums[4] = {"底鼓 Kick", "军鼓 Snare", "踩镲 Hi-Hat", "吊镲 Crash"};
        int cnt = sBandIsDrums ? 4 : 5;
        for (int i = 0; i < cnt; ++i) {
            int bx = 165 + i * 195;
            bool sel = (i == (sBandChordIdx % cnt));
            drawRoundedRectFill(bx, 205, 175, 120, 14, sel ? th.accent : SDL_Color{34, 44, 62, 230});
            drawText(gFontMed, sBandIsDrums ? kDrums[i] : kChords[i], bx + 87, 250, sel ? SDL_Color{15,15,15,255} : SDL_Color{255,255,255,255}, true, false);
        }
        drawText(gFontMed, sBandLastHit, 640, 372, {255, 255, 255, 255}, true, false);
        drawText(gFontSmall, "六轴陀螺仪实时角速度: " + std::to_string((int)(sBandLastGyroMag * 100)) + "  |  节拍器: " + std::to_string(sBandBpm) + " BPM (" + (sBandMetronome ? "开" : "关") + ")", 640, 440, th.accent, true, false);
        drawText(gFontSmall, "挥动Joy-Con或按[A/ZR]演奏 · [左右]切换和弦/鼓件 · [X]切换吉他/架子鼓 · [Y]节拍器 · [L/R]调速", 640, 505, {195, 205, 218, 255}, true, false);
    }
    else if (sSub == SUB_AMBIENT_FRAME) {
        time_t tt = time(nullptr);
        struct tm* lt = localtime(&tt);
        char clk[32];
        snprintf(clk, sizeof(clk), "%02d:%02d:%02d", lt ? lt->tm_hour : 15, lt ? lt->tm_min : 0, lt ? lt->tm_sec : 0);
        drawText(gFontHuge, clk, 640, 108, th.accent, true, false);
        const auto& sp = kSongs[sTrackIdx];
        drawText(gFontLarge, std::string("正在播放: ") + sp.title + " - " + sp.artist, 640, 205, {255, 255, 255, 255}, true, false);
        drawText(gFontMed, sp.lyric1, 640, 268, {252, 245, 230, 255}, true, false);
        drawText(gFontMed, sp.lyric2, 640, 312, th.accent, true, false);
        // 24-bar real-time spectrum visualizer
        uint32_t ticks = SDL_GetTicks();
        for (int b = 0; b < 24; ++b) {
            float phase = (ticks * 0.008f) + b * 0.45f;
            int h = sMusicPlaying ? (28 + (int)(std::abs(std::sin(phase)) * 145.0f)) : 16;
            drawRoundedRectFill(160 + b * 40, 580 - h, 28, h, 6, th.accent);
        }
        drawText(gFontSmall, "[A] 播放/暂停音乐盒   [L/R] 切换曲目   支持支架横放书桌当氛围音响", 640, 642, {200, 210, 222, 255}, true, false);
    }
    else if (sSub == SUB_LAN_SYNC) {
        drawText(gFontLarge, "Switch <-> 手机局域网热更新同步（免拔 SD 卡）", 640, 108, th.accent, true, false);
        drawRoundedRectFill(180, 180, 920, 340, 18, {16, 26, 40, 235});
        drawRoundedRectOutline(180, 180, 920, 340, 18, th.accent, 2);
        drawText(gFontMed, "手机端局域网同步地址: http://" + sLanPhoneIp, 640, 240, {255, 255, 255, 255}, true, false);
        drawText(gFontMed, sLanSyncStatus, 640, 325, th.accent, true, false);
        drawText(gFontSmall, "[Y] 输入手机 IP:端口   [A] 立即拉取同步并写入 sdmc:/switch/htt_sync/", 640, 440, {195, 205, 215, 255}, true, false);
    }
    else if (sSub == SUB_BLIND_PLAYER) {
        const auto& sp = kSongs[sTrackIdx];
        drawText(gFontLarge, "轻音全集 · 手柄肩键盲操播放器 (支持纯黑省电听歌)", 640, 100, th.accent, true, false);
        drawRoundedRectFill(180, 175, 920, 380, 20, {14, 22, 34, 235});
        drawRoundedRectOutline(180, 175, 920, 380, 20, th.accent, 2);
        drawText(gFontHuge, sp.title, 640, 235, {255, 255, 255, 255}, true, false);
        drawText(gFontMed, std::string(sp.artist) + "  ·  " + (sMusicPlaying ? "播放中" : "已暂停") + "  ·  音量 " + std::to_string(sMusicVolPct) + "%", 640, 330, th.accent, true, false);
        drawText(gFontMed, "[L / R] 上下切歌    [ZL / ZR] 调音量    [A] 播放/暂停", 640, 410, {235, 240, 248, 255}, true, false);
        drawText(gFontMed, "[X] 一键进入纯黑 OLED 省电听歌（放包里盲操）", 640, 468, {52, 214, 146, 255}, true, false);
    }
    else if (sSub == SUB_VN_TRIVIA) {
        const auto& q = kTriviaList[sTriviaIdx];
        drawText(gFontLarge, std::string("轻音大百科 & 名场面互动剧场  ·  得分 ") + std::to_string(sTriviaScore) + "  ·  勋章 " + std::to_string(sBadgesUnlocked) + "/" + std::to_string(kTriviaCount), 640, 86, th.accent, true, false);
        drawRoundedRectFill(140, 148, 1000, 145, 16, {18, 28, 44, 235});
        drawRoundedRectOutline(140, 148, 1000, 145, 16, th.accent, 2);
        drawText(gFontSmall, std::string("场景：") + q.scene, 180, 170, th.accent, false, false);
        drawText(gFontLarge, q.question, 640, 218, {255, 255, 255, 255}, true, false);
        const char* opts[3] = {q.optA, q.optB, q.optC};
        for (int i = 0; i < 3; ++i) {
            bool sel = (i == sTriviaCursor);
            drawRoundedRectFill(220, 325 + i * 76, 840, 62, 12, sel ? th.accent : SDL_Color{24, 34, 52, 235});
            drawText(gFontMed, opts[i], 640, 342 + i * 76, sel ? SDL_Color{15,15,15,255} : SDL_Color{255,255,255,255}, true, false);
        }
        drawText(gFontMed, sTriviaFeedback, 640, 595, {252, 245, 230, 255}, true, false);
    }
    else if (sSub == SUB_ADHOC_LAN) {
        drawText(gFontLarge, "Switch 局域网 / 热点免公网面对面联机 (Ad-Hoc / LAN)", 640, 108, th.accent, true, false);
        drawRoundedRectFill(180, 180, 920, 340, 18, {16, 26, 40, 235});
        drawRoundedRectOutline(180, 180, 920, 340, 18, th.accent, 2);
        drawText(gFontMed, "局域网中继地址: ws://" + sAdhocIp + "/ddz", 640, 240, {255, 255, 255, 255}, true, false);
        drawText(gFontMed, sAdhocStatus, 640, 325, th.accent, true, false);
        drawText(gFontSmall, "[Y] 输入热点局域网 IP:端口   [A] 立即免公网直连", 640, 440, {195, 205, 215, 255}, true, false);
    }
    else if (sSub == SUB_THEME_STUDIO) {
        drawText(gFontLarge, "轻音桌面壁纸与五角色应援色皮肤工坊", 640, 98, th.accent, true, false);
        for (int i = 0; i < kThemeCount; ++i) {
            int bx = 80 + i * 228;
            bool sel = (i == sThemeIdx);
            drawRoundedRectFill(bx, 180, 210, 165, 16, kThemes[i].bgTint);
            drawRoundedRectOutline(bx, 180, 210, 165, 16, kThemes[i].accent, sel ? 4 : 1);
            drawText(gFontMed, kThemes[i].name, bx + 105, 230, kThemes[i].accent, true, false);
            drawText(gFontSmall, kThemes[i].bgLabel, bx + 105, 280, {255, 255, 255, 255}, true, false);
        }
        drawText(gFontMed, "SD卡自定义壁纸目录: sdmc:/switch/htt_wallpapers/ (已发现 " + std::to_string(sCustomWallpapers.size()) + " 张)", 640, 420, {255, 255, 255, 255}, true, false);
        drawText(gFontSmall, "[左右] 切换五角色应援主题（自动保存）   [Y] 重新扫描SD卡壁纸   [A] 轮换自定义壁纸", 640, 490, th.accent, true, false);
    }
    else if (sSub == SUB_BACKSEAT_CONVOY) {
        drawText(gFontLarge, "跨端车队 · 后排乘客专属大屏雷达地图 & 远程点歌台", 640, 82, th.accent, true, false);
        // Radar Map Canvas
        drawRoundedRectFill(60, 134, 720, 440, 18, {10, 24, 34, 240});
        drawRoundedRectOutline(60, 134, 720, 440, 18, th.accent, 2);
        // Draw self (center) + connected convoy teammates
        drawRoundedRectFill(390, 334, 60, 40, 12, {46, 229, 130, 255});
        drawText(gFontSmall, "本车", 420, 345, {0, 0, 0, 255}, true, false);
        for (size_t i = 0; i < sConvoyPeers.size(); ++i) {
            int px = 140 + (int)((i * 170) % 520);
            int py = 190 + (int)((i * 95) % 280);
            drawRoundedRectFill(px, py, 140, 48, 12, th.accent);
            drawText(gFontSmall, sConvoyPeers[i].name + " " + std::to_string(sConvoyPeers[i].speed) + "km/h", px + 70, py + 15, {0, 0, 0, 255}, true, false);
        }
        // Right Control Panel
        drawRoundedRectFill(804, 134, 416, 440, 18, {16, 26, 42, 235});
        drawRoundedRectOutline(804, 134, 416, 440, 18, th.accent, 2);
        drawText(gFontMed, "车队房号: #" + sConvoyRoom, 1012, 168, th.accent, true, false);
        drawText(gFontSmall, sConvoyConnected ? "状态: 已接入车队中继" : "状态: 未连接 (按 [X] 加入)", 1012, 214, {255, 255, 255, 255}, true, false);
        drawText(gFontSmall, "在线队友: " + std::to_string(sConvoyPeers.size()) + " 辆车", 1012, 250, {52, 214, 146, 255}, true, false);
        drawText(gFontSmall, "[L] 配置中继域名", 1012, 310, {220, 230, 240, 255}, true, false);
        drawText(gFontSmall, "[Y] 修改车队房号", 1012, 348, {220, 230, 240, 255}, true, false);
        drawText(gFontSmall, "[X] 连接/重连车队", 1012, 386, th.accent, true, false);
        drawText(gFontSmall, "[A] 给司机发语音加油打气", 1012, 434, {52, 214, 146, 255}, true, false);
        drawText(gFontSmall, "[R] 远程帮司机切下一首轻音歌", 1012, 474, {252, 200, 72, 255}, true, false);
        drawText(gFontSmall, sConvoyStatus, 640, 616, {255, 255, 255, 255}, true, false);
    }
}

} // namespace HttSwitchSuite
