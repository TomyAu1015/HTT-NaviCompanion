#pragma once
// ============================================================================
// 放课后茶会伴侣 · 1:1 鹅鸭杀宅邸上层 (Mallard Manor) x 轻音少女 PSP 3D
// Nintendo Switch 大气层原生引擎 (C++17 / SDL2 / libnx · 1280x720 60fps)
// - 完整 8 位 PSP 3D 轻音角色图集 (romfs:/deduction/psp_atlas.png)
// - 先行准备房间 + 13 区宅邸 + 全部 23 职业 + 8 个双模小游戏 + 2D 视线阴影
// - 双栏投票与 swkbd 中文软键盘聊天 + 高智商动态 AI + 四端跨平台/局域网联机
// 铁律约束：严禁出现任何 Emoji 字符！
// ============================================================================

#include <switch.h>
#include <SDL2/SDL.h>
#include <string>
#include <vector>
#include <map>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstddef>
#include <algorithm>
#include <random>

#include "gd_nx_data.hpp"
#include "gd_nx_render.hpp"
#include "gd_nx_minigames.hpp"

namespace HttDeductionNX {

using namespace HttGdData;
using namespace HttGdRender;
using namespace HttGdMiniGames;

enum GamePhase {
    PHASE_LOBBY = 0,
    PHASE_REVEAL = 1,
    PHASE_PLAYING = 2,
    PHASE_REPORT_BANNER = 3,
    PHASE_MEETING = 4,
    PHASE_EJECT = 5,
    PHASE_VICTORY = 6
};

enum ModalKind {
    MODAL_NONE = 0,
    MODAL_ENCYCLOPEDIA = 1,
    MODAL_FULL_MAP = 2,
    MODAL_WARDROBE = 3,
    MODAL_ROOM_RULES = 4,
    MODAL_MULTIPLAYER = 5,
    MODAL_SETTINGS = 6,
    MODAL_SABOTAGE = 7,
    MODAL_ASSASSIN = 8,
    MODAL_FLOAT_CHAT = 9,
    MODAL_EGG_REWARD = 10,
    MODAL_EXIT_CONFIRM = 11
};

struct MyTaskItem {
    std::string id;
    MiniGameKind game = MG_POLISH_BILLIARDS;
    std::string title;
    std::string room;
    float x = 0.0f, y = 0.0f;
    bool done = false;
};

struct GdPlayer {
    std::string id;
    std::string name;
    std::string charKey = "yui";
    std::string swatchHex = "#f59e0b";
    SDL_Color swatchCol = {245, 158, 11, 255};
    bool isBot = false;
    bool ready = false;
    bool alive = true;
    bool diedThisRound = false;
    std::string role = "goose";
    float x = 432.0f, y = 442.0f;
    float vx = 0.0f, vy = 0.0f;
    int dir = 1;
    float animPhase = 0.0f;
    std::string hiddenIn;
    std::string morphChar;
    std::string morphName;
    uint32_t morphUntil = 0;
    uint32_t invisUntil = 0;
    std::string swallowedBy;
    bool infected = false;
    uint32_t bombUntil = 0;
    std::string bombPlanter;
    int eatenCount = 0;
    bool vigilanteUsed = false;
    int assassinShots = 2;
    bool killedThisRound = false;
    int tasksDone = 0;
    std::string lastSeenRoom = "准备大厅";

    // AI brain
    int personality = 0; // 0..4
    std::vector<Vec2> aiPath;
    uint32_t aiWaitUntil = 0;
    float aiKillCd = 16.0f;
    float aiSkillCd = 12.0f;
    float aiStuckTime = 0.0f;
};

struct GdCorpse {
    std::string id;
    std::string pid;
    std::string name;
    std::string charKey;
    float x = 0.0f, y = 0.0f;
    std::string roomName;
    bool hiddenToGeese = false;
};

struct ChatEntry {
    std::string sender;
    std::string text;
    std::string charKey;
    bool isSys = false;
};

struct PendingSpeech {
    uint32_t fireAt = 0;
    std::string botId;
    std::string text;
    int gen = 0;
    int meetGen = 0;
};

struct PendingVote {
    uint32_t fireAt = 0;
    std::string botId;
    int gen = 0;
    int meetGen = 0;
};

struct StudyPaperFx {
    float x, y, vx, vy;
};

struct UseCtx {
    std::string type; // unhide | fix_lights | fix_fireA | fix_fireB | task | bell | hide | portal
    std::string label;
    int idx = -1;
};

struct SkillCtx {
    std::string label;
    float cd = 0.0f;
    bool ready = false;
    bool isKillStyle = false;
};

// ── Engine Singleton State ──
static bool sInited = false;
static SwitchWsClient sGdWs;
static bool sWasGdWsConnected = false;
static std::string sNetMode = "online"; // "online" | "local"
static std::string sServerUrl = "wss://azusa.online/ddz";
static std::string sLanUrl = "ws://192.168.1.100:47810";
static std::string sRoomNum = "104826";
static bool sHideCode = false;

static std::string sMyId;
static std::string sMyName = "Switch";
static std::string sMyChar = "yui";
static std::string sMySwatchHex = "#f59e0b";
static bool sMyReady = false;

static GamePhase sPhase = PHASE_LOBBY;
static ModalKind sModal = MODAL_NONE;
static int sModalTab = 0;
static int sModalCursor = 0;
static std::string sAssassinTargetId;

static int sRuleTargetPlayers = 8;
static int sRuleDuckCount = 2;
static int sRuleNeutralCount = 1;
static int sRuleTasksPerPlayer = 4;
static bool sFloatingJoy = true;
static int sSfxVol = 80;

static std::map<std::string, GdPlayer> sPlayers;
static std::vector<GdCorpse> sBodies;
static std::vector<MyTaskItem> sMyTasks;
static uint32_t sDoorLockUntil[kDoorCount] = {0};

static std::string sSabType; // "" | "lights" | "fire" | "doors"
static uint32_t sSabEndMs = 0;
static bool sSabFireA = false;
static bool sSabFireB = false;
static uint32_t sSabCooldownUntil = 0;
static float sEngPingX = 0.0f, sEngPingY = 0.0f;
static uint32_t sEngPingUntil = 0;

static int sTasksTotal = 0;
static int sTasksDone = 0;
static int sRoundNum = 1;
static int sMatchGen = 0;
static int sMeetGen = 0;
static int sEmergencyLeft = 1;

static float sKillCd = 0.0f;
static float sSkillCd = 0.0f;
static float sSabCd = 0.0f;
static bool sBirdwatchOn = false;
static float sLookAngle = 0.0f;
static bool sAstralActive = false;
static uint32_t sAstralEndMs = 0;
static float sAstralBodyX = 0.0f, sAstralBodyY = 0.0f;
static bool sSpectateMode = false;
static std::string sSpectateTargetId;
static bool sInWardrobeZone = false;

// Phase timers & overlays
static uint32_t sPhaseStartMs = 0;
static uint32_t sKillSplashUntil = 0;
static std::string sKillSplashKiller, sKillSplashKillerChar;
static std::string sKillSplashVictim, sKillSplashVictimChar;

static uint32_t sCanadianAutoReportAt = 0;
static std::string sCanadianKillerId;
static std::string sCanadianVictimName;
static int sCanadianMatchGen = 0;

static std::string sReportCallerChar = "yui";
static std::string sReportCallerId;
static std::string sReportReason;
static bool sReportIsBody = true;
static GdCorpse sLastReportedBody;
static bool sHasLastReportedBody = false;

// Meeting state
static std::string sMeetStage = "opening"; // opening | discuss | voting | tally
static uint32_t sMeetStageStart = 0;
static std::string sMeetSelectedId;
static int sMeetCursor = 0;
static std::map<std::string, std::string> sMeetVotes;
static bool sMeetRevealed = false;
static std::vector<PendingSpeech> sPendingSpeeches;
static std::vector<PendingVote> sPendingVotes;

static std::string sEjectText;
static std::string sDodoWinnerId;

// Victory & Progression
static std::string sWinFaction = "goose";
static std::string sWinTitle;
static std::string sWinSub;
static std::vector<std::string> sWinnerIds;
static int sXp = 415;
static int sLastCoinReward = 0;
static int sLevel = 8;

// Toast & Chat
static std::string sToastText;
static uint32_t sToastUntil = 0;
static std::vector<ChatEntry> sChatLog;
static uint32_t sLastAiReplyAt = 0;
static std::string sLastAiReplyText;

// Mini-game & Camera & Ambient FX
static MiniGameState sMiniGame;
static Camera2D sCam;
static StudyPaperFx sStudyPapers[14];

// Adaptive Floating Touch Joystick (Multi-Touch aware!)
static bool sJoyTouchActive = false;
static int32_t sJoyFingerId = -1;
static float sJoyOriginX = 165.0f, sJoyOriginY = 565.0f;
static float sJoyDx = 0.0f, sJoyDy = 0.0f;
static bool sPrevActionTouch = false;

static uint32_t sLastTickMs = 0;
static uint32_t sLastPosSendMs = 0;
static uint32_t sLastPingSendMs = 0;

// ── Utility Helpers ──
inline bool hitRect(int px, int py, int x, int y, int w, int h) {
    return px >= x && px <= x + w && py >= y && py <= y + h;
}

inline void showToast(const std::string& msg, uint32_t durMs = 2600) {
    sToastText = msg;
    sToastUntil = SDL_GetTicks() + durMs;
}

inline void playGdSfx(int kind) {
    if (sSfxVol <= 0) return;
    if (kind == 0) RmkSoundFX::playClick();
    else if (kind == 1) RmkSoundFX::playCommit();
    else if (kind == 2) RmkSoundFX::playWin();
    else if (kind == 3) {
        // Kill / alarm sfx
        RmkSoundFX::playNotes({{240.0, 0.07, 0.01, 0.30, true}, {110.0, 0.14, 0.0, 0.32, true}});
    } else if (kind == 4) {
        // Meeting bell alarm
        RmkSoundFX::playNotes({{620.0, 0.09, 0.02, 0.32, true}, {460.0, 0.09, 0.02, 0.32, true}, {640.0, 0.14, 0.0, 0.34, true}});
    }
}

inline void pushChat(const std::string& sender, const std::string& text, bool isSys, const std::string& charKey = "yui") {
    sChatLog.push_back({sender, text, charKey, isSys});
    if (sChatLog.size() > 60) sChatLog.erase(sChatLog.begin());
}

inline std::string gdWireRoomCode() {
    std::string clean;
    for (char c : sRoomNum) {
        if ((c >= '0' && c <= '9') || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c == '_') clean.push_back(c);
    }
    if (clean.empty()) clean = "104826";
    return "convoy_GD_" + clean;
}

inline void sendGdWs(const std::string& kind, const std::string& extraJson = "") {
    if (!sGdWs.isConnected()) return;
    std::string pkt = "{\"kind\":\"" + kind +
                      "\",\"roomCode\":\"" + MiniJson::esc(gdWireRoomCode()) +
                      "\",\"senderPeerName\":\"" + MiniJson::esc(sMyName) +
                      "\",\"senderCharId\":" + std::to_string(findCharIndex(sMyChar) + 1) +
                      ",\"pid\":\"" + MiniJson::esc(sMyId) + "\"";
    if (!extraJson.empty()) pkt += "," + extraJson;
    pkt += "}";
    sGdWs.sendText(pkt);
}

inline int countRealHumansInGd() {
    int cnt = 0;
    for (const auto& kv : sPlayers) if (!kv.second.isBot) cnt++;
    return cnt;
}

inline bool isActiveMultiHumanGdMatch() {
    return (sPhase == PHASE_PLAYING || sPhase == PHASE_MEETING) && countRealHumansInGd() > 1;
}

inline void forfeitMultiHumanGdIfNeeded() {
    if (!isActiveMultiHumanGdMatch()) return;
    int penalty = std::max(5, gCoinAnte);
    applyMyCoinDelta(-penalty);
    sendGdWs("gd_forfeit", "\"penalty\":" + std::to_string(penalty) + ",\"name\":\"" + MiniJson::esc(sMyName) + "\"");
    showToast("[强退结算] 真人对局中途退出判负，已扣除 " + std::to_string(penalty) + " 金币！");
}

inline GdPlayer makePlayer(const std::string& id, const std::string& name, const std::string& charKey, const std::string& swatchHex, bool isBot) {
    GdPlayer p;
    p.id = id;
    p.name = name;
    p.charKey = charKey;
    p.swatchHex = swatchHex;
    p.swatchCol = parseHexColor(swatchHex, getCharDef(charKey).color);
    p.isBot = isBot;
    p.ready = isBot;
    p.alive = true;
    p.role = "goose";
    p.animPhase = (float)(rand() % 600) * 0.01f;
    p.personality = rand() % 5;
    p.aiKillCd = 14.0f + (float)(rand() % 8);
    p.aiSkillCd = 12.0f + (float)(rand() % 8);
    return p;
}

inline void ensureLobbyPlayers() {
    if (sPlayers.find(sMyId) == sPlayers.end()) {
        GdPlayer me = makePlayer(sMyId, sMyName, sMyChar, sMySwatchHex, false);
        Vec2 safe = resolveCircleCollision(kLobbySpawns[0].x, kLobbySpawns[0].y, 18.0f, true, 0, nullptr, false);
        me.x = safe.x; me.y = safe.y;
        sPlayers[sMyId] = me;
    } else {
        auto& me = sPlayers[sMyId];
        me.name = sMyName;
        me.charKey = sMyChar;
        me.swatchHex = sMySwatchHex;
        me.swatchCol = parseHexColor(sMySwatchHex, getCharDef(sMyChar).color);
    }

    int humans = 0;
    std::vector<std::string> bots;
    for (const auto& kv : sPlayers) {
        if (kv.second.isBot) bots.push_back(kv.first);
        else humans++;
    }
    int desiredBots = std::max(0, sRuleTargetPlayers - humans);
    while ((int)bots.size() > desiredBots) {
        sPlayers.erase(bots.back());
        bots.pop_back();
    }
    std::map<std::string, bool> usedChars;
    for (const auto& kv : sPlayers) usedChars[kv.second.charKey] = true;
    int botNum = 1;
    uint32_t now = SDL_GetTicks();
    while ((int)bots.size() < desiredBots) {
        std::string bid = "bot_" + std::to_string(botNum++);
        if (sPlayers.count(bid)) continue;
        int pickIdx = ((int)bots.size() + 1) % kCharCount;
        for (int ci = 0; ci < kCharCount; ++ci) {
            if (!usedChars[kGdChars[ci].key]) { pickIdx = ci; break; }
        }
        usedChars[kGdChars[pickIdx].key] = true;
        const auto& cd = kGdChars[pickIdx];
        const auto& sw = kSwatches[((int)bots.size() + 2) % kSwatchCount];
        GdPlayer bp = makePlayer(bid, cd.name, cd.key, sw.hex, true);
        const auto& sp = kLobbySpawns[((int)bots.size() + 1) % 12];
        Vec2 safe = resolveCircleCollision(sp.x, sp.y, 18.0f, true, 0, nullptr, false);
        bp.x = safe.x; bp.y = safe.y;
        bp.aiWaitUntil = now + 1400 + (rand() % 2400);
        sPlayers[bid] = bp;
        bots.push_back(bid);
    }
}

inline void ensureInit() {
    if (sInited) return;
    sInited = true;
    sMyId = "nx_" + std::to_string((SDL_GetTicks() % 89999) + 10000);
    if (!gMyDisplayName.empty()) sMyName = gMyDisplayName;
    if (!gRoomCode.empty()) sRoomNum = gRoomCode;
    // Map main lobby charId (1..5) to 8-character key
    if (gMyCharId >= 1 && gMyCharId <= 8) sMyChar = kGdChars[gMyCharId - 1].key;
    sMySwatchHex = getCharDef(sMyChar).colorHex;

    for (int i = 0; i < 14; ++i) {
        sStudyPapers[i].x = 1595.0f + (float)(rand() % 345);
        sStudyPapers[i].y = 185.0f + (float)(rand() % 330);
        sStudyPapers[i].vx = ((float)(rand() % 100) / 100.0f - 0.5f) * 18.0f;
        sStudyPapers[i].vy = ((float)(rand() % 100) / 100.0f - 0.5f) * 12.0f;
    }
    ensureLobbyPlayers();
    sCam.x = sPlayers[sMyId].x;
    sCam.y = sPlayers[sMyId].y;
    sCam.zoom = 1.05f;
    pushChat("系统", "欢迎来到鹅鸭杀 · 放课后茶会宅邸！走入左下衣柜换装，或按 [A] 准备并开始对局！", true);
}

// Forward declarations
inline void startMeeting(const std::string& callerId, const std::string& reason, bool isBodyReport);
inline bool checkVictoryConditions();
inline void castVote(const std::string& voterId, const std::string& targetId);
inline void triggerSabotage(const std::string& sabId, const std::string& actorId);
inline void returnToLobby();
inline void startMatch();

// ── Network Connection Helpers (Online Singapore VPS & Face-to-Face LAN ws://) ──
inline void connectGdNetwork() {
    ensureInit();
    std::string url = (sNetMode == "local") ? sLanUrl : sServerUrl;
    if (url.empty()) {
        showToast("[注意] 请先输入服务器或局域网 ws:// 地址");
        return;
    }
    sGdWs.connectToUrl(url);
    showToast(sNetMode == "local" ? ("正在直连局域网: " + url) : ("正在接入跨端房 #" + sRoomNum + " ..."));
}

inline void disconnectGdNetwork() {
    if (sGdWs.isConnected()) {
        sendGdWs("gd_leave");
        sendGdWs("leaveRoom");
    }
    sGdWs.disconnect();
    sWasGdWsConnected = false;
}

inline void broadcastRoomSync() {
    if (!sGdWs.isConnected()) return;
    std::string phaseStr = "lobby";
    if (sPhase == PHASE_PLAYING || sPhase == PHASE_REVEAL) phaseStr = "playing";
    else if (sPhase == PHASE_MEETING || sPhase == PHASE_REPORT_BANNER || sPhase == PHASE_EJECT) phaseStr = "meeting";
    else if (sPhase == PHASE_VICTORY) phaseStr = "ended";

    std::string pArr = "[";
    bool first = true;
    for (const auto& kv : sPlayers) {
        if (!first) pArr += ",";
        first = false;
        const auto& p = kv.second;
        char numBuf[128];
        std::snprintf(numBuf, sizeof(numBuf), "%.1f,\"y\":%.1f,\"z\":%.1f", p.x, p.y, p.y);
        pArr += "{\"id\":\"" + MiniJson::esc(p.id) + "\",\"name\":\"" + MiniJson::esc(p.name) +
                "\",\"charKey\":\"" + MiniJson::esc(p.charKey) + "\",\"swatch\":\"" + MiniJson::esc(p.swatchHex) +
                "\",\"role\":\"" + MiniJson::esc(p.role) + "\",\"alive\":" + (p.alive ? "true" : "false") +
                ",\"x\":" + std::string(numBuf) + "}";
    }
    pArr += "]";

    std::string bArr = "[";
    for (size_t i = 0; i < sBodies.size(); ++i) {
        if (i > 0) bArr += ",";
        char bb[96];
        std::snprintf(bb, sizeof(bb), "%.1f,\"y\":%.1f,\"z\":%.1f", sBodies[i].x, sBodies[i].y, sBodies[i].y);
        bArr += "{\"id\":\"" + MiniJson::esc(sBodies[i].id) + "\",\"name\":\"" + MiniJson::esc(sBodies[i].name) +
                "\",\"charKey\":\"" + MiniJson::esc(sBodies[i].charKey) + "\",\"x\":" + std::string(bb) + "}";
    }
    bArr += "]";

    sendGdWs("gd_room_sync",
             "\"phase\":\"" + phaseStr + "\",\"taskDone\":" + std::to_string(sTasksDone) +
             ",\"taskTotal\":" + std::to_string(std::max(1, sTasksTotal)) +
             ",\"players\":" + pArr + ",\"bodies\":" + bArr);
}

// ── Incoming Wire Protocol Handler (100% Aligned with deduction_engine.js!) ──
inline void onWsPacket(const std::string& raw, const std::string& kind) {
    ensureInit();
    if (kind == "convoy_pong") return;
    std::string pid = MiniJson::getStr(raw, "pid");
    if (pid.empty() || pid == sMyId) return;

    if (kind == "gd_hello" || kind == "gd_hello_ack") {
        std::string nm = MiniJson::getStr(raw, "name", "轻音玩家");
        std::string ck = MiniJson::getStr(raw, "charKey", "mio");
        std::string sw = MiniJson::getStr(raw, "swatch", getCharDef(ck).colorHex);
        bool rdy = MiniJson::getBool(raw, "ready", false);
        if (sPlayers.find(pid) == sPlayers.end()) {
            sPlayers[pid] = makePlayer(pid, nm, ck, sw, false);
            sPlayers[pid].ready = rdy;
            pushChat("系统", nm + " 加入了游戏！", true);
            if (sPhase == PHASE_LOBBY) ensureLobbyPlayers();
        } else {
            auto& p = sPlayers[pid];
            p.name = nm;
            p.charKey = ck;
            p.swatchHex = sw;
            p.swatchCol = parseHexColor(sw, getCharDef(ck).color);
            p.ready = rdy;
            p.isBot = false;
        }
        if (kind == "gd_hello") {
            sendGdWs("gd_hello_ack",
                     "\"name\":\"" + MiniJson::esc(sMyName) + "\",\"charKey\":\"" + MiniJson::esc(sMyChar) +
                     "\",\"swatch\":\"" + MiniJson::esc(sMySwatchHex) + "\",\"ready\":" + (sMyReady ? "true" : "false") +
                     ",\"plat\":\"switch\"");
        }
    } else if (kind == "gd_leave") {
        auto it = sPlayers.find(pid);
        if (it != sPlayers.end()) {
            pushChat("系统", it->second.name + " 离开了游戏。", true);
            sPlayers.erase(it);
            if (sPhase == PHASE_LOBBY) ensureLobbyPlayers();
        }
    } else if (kind == "gd_pos") {
        auto it = sPlayers.find(pid);
        if (it != sPlayers.end()) {
            auto& p = it->second;
            float nx = (float)MiniJson::getDouble(raw, "x", p.x);
            float ny = (float)MiniJson::getDouble(raw, "y", MiniJson::getDouble(raw, "z", p.y));
            float moved = std::hypot(nx - p.x, ny - p.y);
            p.x = nx;
            p.y = ny;
            p.dir = MiniJson::getInt(raw, "dir", p.dir);
            p.vx = (float)MiniJson::getDouble(raw, "vx", 0.0);
            p.vy = (float)MiniJson::getDouble(raw, "vy", MiniJson::getDouble(raw, "vz", 0.0));
            p.hiddenIn = MiniJson::getStr(raw, "hiddenIn", "");
            if (moved > 0.2f) p.animPhase += moved * 0.068f;
            if (sPhase == PHASE_PLAYING) p.lastSeenRoom = getRoomNameAt(p.x, p.y, false);
        }
    } else if (kind == "gd_chat") {
        std::string nm = MiniJson::getStr(raw, "name", "玩家");
        std::string ck = MiniJson::getStr(raw, "charKey", "yui");
        std::string txt = MiniJson::getStr(raw, "text", "");
        if (!txt.empty()) pushChat(nm, txt, false, ck);
    } else if (kind == "gd_vote") {
        if (sPhase == PHASE_MEETING) {
            std::string tgt = MiniJson::getStr(raw, "target", MiniJson::getStr(raw, "targetId", "skip"));
            castVote(pid, tgt);
        }
    } else if (kind == "gd_action") {
        std::string sub = MiniJson::getStr(raw, "sub");
        if (sub == "start_game" && sPhase == PHASE_LOBBY) {
            startMatch();
        } else if (sub == "vote" && sPhase == PHASE_MEETING) {
            castVote(pid, MiniJson::getStr(raw, "targetId", "skip"));
        } else if (sub == "report" && sPhase == PHASE_PLAYING) {
            std::string reason = MiniJson::getStr(raw, "reason", "发起了紧急会议！");
            startMeeting(pid, reason, false);
        } else if (sub == "task_done" && sPhase == PHASE_PLAYING) {
            sTasksDone++;
            checkVictoryConditions();
        } else if (sub == "sabotage" && sPhase == PHASE_PLAYING) {
            triggerSabotage(MiniJson::getStr(raw, "sabId", "lights"), pid);
        }
    } else if (kind == "gd_room_sync") {
        std::string ph = MiniJson::getStr(raw, "phase");
        sTasksDone = MiniJson::getInt(raw, "taskDone", sTasksDone);
        sTasksTotal = std::max(1, MiniJson::getInt(raw, "taskTotal", sTasksTotal));
        auto pArr = MiniJson::extractObjectsArray(raw, "players");
        for (const auto& po : pArr) {
            std::string id = MiniJson::getStr(po, "id");
            if (id.empty()) continue;
            bool al = (po.find("\"alive\":false") == std::string::npos);
            std::string rl = MiniJson::getStr(po, "role", "goose");
            if (id == sMyId) {
                sPlayers[sMyId].alive = al;
                sPlayers[sMyId].role = rl;
            } else {
                auto& gp = sPlayers[id];
                gp.id = id;
                gp.name = MiniJson::getStr(po, "name", gp.name.empty() ? "部员" : gp.name);
                gp.charKey = MiniJson::getStr(po, "charKey", gp.charKey);
                gp.role = rl;
                gp.alive = al;
                gp.x = (float)MiniJson::getDouble(po, "x", gp.x);
                gp.y = (float)MiniJson::getDouble(po, "y", MiniJson::getDouble(po, "z", gp.y));
            }
        }
        if (ph == "playing" && sPhase == PHASE_LOBBY) {
            sPhase = PHASE_PLAYING;
            showToast("已同步加入对局！身份: " + std::string(getRoleDef(sPlayers[sMyId].role).name));
        } else if (ph == "meeting" && sPhase == PHASE_PLAYING) {
            startMeeting(pid, "同步进入紧急会议！", false);
        }
    }
}

// ── Entity Movement & Collision ──
inline void moveEntity(GdPlayer& p, float dx, float dy, bool isLobby, uint32_t nowMs) {
    bool isGhost = !p.alive || (p.id == sMyId && sAstralActive);
    Vec2 res = resolveCircleCollision(p.x + dx, p.y + dy, 15.0f, isLobby, nowMs, sDoorLockUntil, isGhost);
    float moved = std::hypot(res.x - p.x, res.y - p.y);
    p.x = res.x;
    p.y = res.y;
    if (std::fabs(dx) > 0.2f) p.dir = (dx >= 0.0f) ? 1 : -1;
    if (moved > 0.15f) p.animPhase += moved * 0.068f;
    if (!isLobby) p.lastSeenRoom = getRoomNameAt(p.x, p.y, false);
}

// ── AI Deduction & Target Helpers ──
inline GdPlayer* findNearestAliveTarget(const GdPlayer& me, float range, bool excludeSameDuck) {
    GdPlayer* best = nullptr;
    float bestD = range;
    const auto& mr = getRoleDef(me.role);
    for (auto& kv : sPlayers) {
        auto& o = kv.second;
        if (o.id == me.id || !o.alive || !o.swallowedBy.empty() || !o.hiddenIn.empty()) continue;
        if (excludeSameDuck && mr.faction == FAC_DUCK && getRoleDef(o.role).faction == FAC_DUCK) continue;
        float d = std::hypot(me.x - o.x, me.y - o.y);
        if (d < bestD) { bestD = d; best = &o; }
    }
    return best;
}

inline GdPlayer* pickMostSuspiciousForAi(const GdPlayer& ai) {
    GdPlayer* best = nullptr;
    float bestS = -1e9f;
    const auto& ar = getRoleDef(ai.role);
    for (auto& kv : sPlayers) {
        auto& p = kv.second;
        if (!p.alive || p.id == ai.id) continue;
        float s = (float)(rand() % 200) * 0.01f;
        if (p.killedThisRound) s += 2.6f;
        if (ar.faction == FAC_DUCK && getRoleDef(p.role).faction == FAC_DUCK) s -= 10.0f;
        if (s > bestS) { bestS = s; best = &p; }
    }
    return best;
}

inline void triggerAiChatReplies(const std::string& userText) {
    uint32_t now = SDL_GetTicks();
    if (now - sLastAiReplyAt < 1100) return;
    sLastAiReplyAt = now;

    std::vector<GdPlayer*> bots;
    for (auto& kv : sPlayers) {
        auto& p = kv.second;
        if (p.isBot && (sPhase == PHASE_LOBBY || p.alive)) bots.push_back(&p);
    }
    if (bots.empty()) return;

    GdPlayer* mentioned = nullptr;
    for (auto* b : bots) {
        if (userText.find(b->name) != std::string::npos) { mentioned = b; break; }
    }
    GdPlayer* resp = mentioned ? mentioned : bots[rand() % bots.size()];
    std::string reply;
    std::string roomNow = resp->lastSeenRoom.empty() ? "桌球室" : resp->lastSeenRoom;

    if (sPhase == PHASE_LOBBY) {
        static const char* kLobbyRep[5] = {
            "好呀！准备好了我们就直接开局吧！",
            "这次我要在宅邸的桌球室先做任务！",
            "哈哈收到！大家快点绿色准备按钮吧~",
            "我选好轻音角色啦，随时发车！",
            "去左下角换装间换个配色也很可爱哦！"
        };
        reply = kLobbyRep[rand() % 5];
        if (reply == sLastAiReplyText) reply = kLobbyRep[(rand() + 1) % 5];
    } else if (sPhase == PHASE_MEETING) {
        const auto& rObj = getRoleDef(resp->role);
        bool accuse = (userText.find("投") != std::string::npos || userText.find("狼") != std::string::npos ||
                       userText.find("鸭") != std::string::npos || userText.find("杀") != std::string::npos ||
                       userText.find("疑") != std::string::npos);
        if (mentioned && accuse) {
            if (resp->role == "dodo") {
                reply = "哎呀别查我了，反正我刚才就在尸体附近晃悠，你们投我试试看嘛！";
            } else if (rObj.faction == FAC_DUCK) {
                GdPlayer* frame = pickMostSuspiciousForAi(*resp);
                reply = "别冤枉好人！我一直在" + roomNow + "做任务，" + (frame ? (frame->name + "刚才跑得飞快才可疑！") : "没去过现场！");
            } else {
                reply = "真不是我呀！我刚一直在" + roomNow + "老实做任务，下轮可以抱团走！";
            }
        } else if (userText.find("在哪") != std::string::npos || userText.find("位置") != std::string::npos) {
            reply = "我在【" + roomNow + "】，刚做完手头的活就听到警报了。";
        } else if (userText.find("跳过") != std::string::npos || userText.find("先过") != std::string::npos) {
            reply = "同意先过一轮，目前信息还不够实锤，下轮大家结伴走吧。";
        } else if (userText.find("谁") != std::string::npos || userText.find("凶手") != std::string::npos || userText.find("尸体") != std::string::npos) {
            GdPlayer* sus = pickMostSuspiciousForAi(*resp);
            reply = sus ? ("我觉得 " + sus->name + " 动线很奇怪，刚才一直在偏僻房间转悠。") : ("我在【" + roomNow + "】没看见凶手，看看大家还有没有线索。");
        } else {
            static const char* kGen[4] = {
                "有道理！我刚才在宅邸里也觉得气氛怪怪的。",
                "嗯嗯我记下了，大家投票前再看下大地图核对路线！",
                "先听听大家报位置吧，我这边没有看到异常。",
                "了解！下一轮我们两两抱团走，别给鸭子落单机会。"
            };
            reply = kGen[rand() % 4];
        }
    }
    if (!reply.empty()) {
        sLastAiReplyText = reply;
        sPendingSpeeches.push_back({now + 800 + (uint32_t)(rand() % 800), resp->id, reply, sMatchGen, sMeetGen});
    }
}

// ── Victory & Kill Mechanics (1:1 Official 23-Role Rules) ──
inline void triggerVictory(const std::string& fac, const std::string& title, const std::string& sub, const std::vector<std::string>& winners) {
    sMeetGen++;
    sModal = MODAL_NONE;
    sMiniGame.active = false;
    sPhase = PHASE_VICTORY;
    sWinFaction = fac;
    sWinTitle = title;
    sWinSub = sub;
    sWinnerIds = winners;
    playGdSfx(2);
    broadcastRoomSync();
}

inline std::vector<std::string> collectFactionIds(Faction f) {
    std::vector<std::string> out;
    for (const auto& kv : sPlayers) if (getRoleDef(kv.second.role).faction == f) out.push_back(kv.first);
    return out;
}

inline std::vector<std::string> collectRoleIds(const std::string& rid) {
    std::vector<std::string> out;
    for (const auto& kv : sPlayers) if (kv.second.role == rid) out.push_back(kv.first);
    return out;
}

inline bool checkVictoryConditions() {
    if (sPhase != PHASE_PLAYING && sPhase != PHASE_MEETING && sPhase != PHASE_EJECT && sPhase != PHASE_REPORT_BANNER) return false;
    int aliveDuck = 0, aliveFalcon = 0, alivePelican = 0, aliveTotal = 0;
    std::string pigeonId;
    for (const auto& kv : sPlayers) {
        const auto& p = kv.second;
        if (!p.alive || !p.swallowedBy.empty()) continue;
        aliveTotal++;
        const auto& r = getRoleDef(p.role);
        if (r.faction == FAC_DUCK) aliveDuck++;
        if (p.role == "falcon") aliveFalcon++;
        if (p.role == "pelican") alivePelican++;
        if (p.role == "pigeon") pigeonId = p.id;
        if (p.role == "vulture" && p.eatenCount >= 2) {
            triggerVictory("neutral", "秃鹫 胜利", p.name + " 吃掉了 2 具尸体大获全胜！", {p.id});
            return true;
        }
    }
    if (!pigeonId.empty() && aliveTotal > 1) {
        bool allInf = true;
        for (const auto& kv : sPlayers) {
            const auto& o = kv.second;
            if (o.alive && o.swallowedBy.empty() && o.id != pigeonId && !o.infected) { allInf = false; break; }
        }
        if (allInf) {
            triggerVictory("neutral", "鸽子 胜利", sPlayers[pigeonId].name + " 在本回合感染了全场玩家！", {pigeonId});
            return true;
        }
    }
    if (sTasksTotal > 0 && sTasksDone >= sTasksTotal) {
        triggerVictory("goose", "鹅 胜利", "所有宅邸任务已 100% 完成！", collectFactionIds(FAC_GOOSE));
        return true;
    }
    if (aliveFalcon > 0 && aliveTotal <= 2 && aliveDuck == 0) {
        triggerVictory("neutral", "猎鹰 胜利", "猎鹰笑到最后统治了宅邸！", collectRoleIds("falcon"));
        return true;
    }
    if (alivePelican > 0 && aliveTotal <= 1) {
        triggerVictory("neutral", "鹈鹕 胜利", "鹈鹕吞噬了所有竞争对手！", collectRoleIds("pelican"));
        return true;
    }
    if (aliveDuck > 0 && aliveFalcon == 0 && aliveDuck >= (aliveTotal - aliveDuck)) {
        triggerVictory("duck", "鸭子 胜利", "鸭子阵营掌控了鹅鸭杀宅邸！", collectFactionIds(FAC_DUCK));
        return true;
    }
    if (aliveDuck == 0 && aliveFalcon == 0 && alivePelican == 0) {
        triggerVictory("goose", "鹅 胜利", "所有鸭子与危险分子已被成功放逐！", collectFactionIds(FAC_GOOSE));
        return true;
    }
    return false;
}

inline void spawnBody(const GdPlayer& victim, bool hiddenToGeese) {
    GdCorpse c;
    c.id = "body_" + victim.id + "_" + std::to_string(SDL_GetTicks());
    c.pid = victim.id;
    c.name = victim.name;
    c.charKey = victim.charKey;
    c.x = victim.x;
    c.y = victim.y;
    c.roomName = getRoomNameAt(victim.x, victim.y, false);
    c.hiddenToGeese = hiddenToGeese;
    sBodies.push_back(c);
}

inline void executeKill(GdPlayer& killer, GdPlayer& victim, bool isBomb = false, bool ignoreGravy = false) {
    if (!victim.alive) return;
    const auto& vr = getRoleDef(victim.role);

    // Gravy protection
    if (victim.role == "gravy" && !ignoreGravy) {
        int wit = 0;
        for (const auto& kv : sPlayers) {
            const auto& o = kv.second;
            if (o.alive && o.id != killer.id && o.id != victim.id && o.swallowedBy.empty() && std::hypot(o.x - victim.x, o.y - victim.y) < 235.0f) wit++;
        }
        if (wit > 0) {
            if (killer.id == sMyId) showToast("[肉汁保护] 有其他玩家在场时无法击杀肉汁！");
            return;
        }
    }

    // Sheriff misfire
    if (killer.role == "sheriff" && vr.faction == FAC_GOOSE && !isBomb) {
        victim.alive = false; victim.diedThisRound = true;
        killer.alive = false; killer.diedThisRound = true;
        if (victim.id == sMyId || killer.id == sMyId) { sBirdwatchOn = false; sAstralActive = false; }
        spawnBody(victim, false);
        spawnBody(killer, false);
        if (killer.id == sMyId || victim.id == sMyId) {
            sKillSplashKiller = killer.name; sKillSplashKillerChar = killer.charKey;
            sKillSplashVictim = victim.name; sKillSplashVictimChar = victim.charKey;
            sKillSplashUntil = SDL_GetTicks() + 1450;
            playGdSfx(3);
            showToast("警长误杀了鹅，两人同归于尽！");
        }
        checkVictoryConditions();
        return;
    }

    victim.alive = false;
    victim.diedThisRound = true;
    killer.killedThisRound = true;
    if (victim.id == sMyId) { sBirdwatchOn = false; sAstralActive = false; }
    if (killer.role == "vigilante") killer.vigilanteUsed = true;

    // Release Pelican swallowed players
    if (victim.role == "pelican") {
        for (auto& kv : sPlayers) {
            if (kv.second.swallowedBy == victim.id) {
                kv.second.swallowedBy.clear();
                kv.second.x = victim.x; kv.second.y = victim.y;
            }
        }
    }

    spawnBody(victim, killer.role == "professional");
    if (victim.id == sMyId || killer.id == sMyId) {
        sKillSplashKiller = killer.name; sKillSplashKillerChar = killer.charKey;
        sKillSplashVictim = victim.name; sKillSplashVictimChar = victim.charKey;
        sKillSplashUntil = SDL_GetTicks() + 1450;
        playGdSfx(3);
    }

    if (victim.role == "celebrity") {
        if (getRoleDef(sPlayers[sMyId].role).faction == FAC_GOOSE) {
            showToast("[网红警报] " + victim.name + " 刚刚遇害了！", 4000);
            playGdSfx(4);
        }
    }

    if (victim.role == "canadian" && !isBomb && killer.alive) {
        sCanadianAutoReportAt = SDL_GetTicks() + 1100;
        sCanadianKillerId = killer.id;
        sCanadianVictimName = victim.name;
        sCanadianMatchGen = sMatchGen;
    }
    checkVictoryConditions();
}

inline void triggerSabotage(const std::string& sabId, const std::string& actorId) {
    uint32_t now = SDL_GetTicks();
    sSabCd = 25.0f;
    sSabType = sabId;
    sSabFireA = false;
    sSabFireB = false;
    float ox = 1200.0f, oy = 850.0f;
    if (sPlayers.count(actorId)) { ox = sPlayers[actorId].x; oy = sPlayers[actorId].y; }
    sEngPingX = ox + (float)((rand() % 90) - 45);
    sEngPingY = oy + (float)((rand() % 90) - 45);
    sEngPingUntil = now + 10000;

    if (sabId == "lights") {
        sSabEndMs = 0;
        showToast("[灯光破坏] 非鸭子视野骤降，快去书房配电箱修复！");
    } else if (sabId == "fire") {
        sSabEndMs = now + 45000;
        showToast("[火灾警报] 45 秒内前往酒吧与茶室扑灭火灾！");
    } else if (sabId == "doors") {
        sSabEndMs = now + 12000;
        for (int i = 0; i < kDoorCount; ++i) sDoorLockUntil[i] = now + 12000;
        showToast("[门禁封锁] 宅邸所有房门已反锁 12 秒！");
    }
    playGdSfx(4);
    if (actorId == sMyId) sendGdWs("gd_action", "\"sub\":\"sabotage\",\"sabId\":\"" + MiniJson::esc(sabId) + "\"");
}

// ── Start Match & Clean Lobby Reset ──
inline void startMatch() {
    sMatchGen++;
    sMeetGen++;
    sModal = MODAL_NONE;
    sMiniGame.active = false;
    sMyReady = false;
    sBodies.clear();
    sPendingSpeeches.clear();
    sPendingVotes.clear();
    for (int i = 0; i < kDoorCount; ++i) sDoorLockUntil[i] = 0;
    sSabType.clear();
    sSabEndMs = 0; sSabFireA = false; sSabFireB = false;
    sSabCooldownUntil = SDL_GetTicks() + 14000;
    sEngPingUntil = 0;
    sRoundNum = 1;
    sKillCd = 12.0f;
    sSkillCd = 10.0f;
    sSabCd = 14.0f;
    sBirdwatchOn = false;
    sAstralActive = false;
    sSpectateMode = false;
    sSpectateTargetId.clear();
    sEmergencyLeft = 1;
    sCanadianAutoReportAt = 0;

    std::vector<std::string> pids;
    for (const auto& kv : sPlayers) pids.push_back(kv.first);
    std::mt19937 rng((unsigned)SDL_GetTicks() ^ (unsigned)rand());
    std::shuffle(pids.begin(), pids.end(), rng);

    std::vector<std::string> duckPool = {"professional","assassin","morphling","invisible","cannibal","demolitionist","duck"};
    std::vector<std::string> neutPool = {"vulture","dodo","pelican","falcon","pigeon"};
    std::vector<std::string> goosePool = {"sheriff","detective","canadian","celebrity","engineer","vigilante","birdwatcher","medium","gravy","astral","goose"};
    std::shuffle(duckPool.begin(), duckPool.end(), rng);
    std::shuffle(neutPool.begin(), neutPool.end(), rng);
    std::shuffle(goosePool.begin(), goosePool.end(), rng);

    int nDucks = std::min(std::max(1, sRuleDuckCount), std::max(1, (int)pids.size() / 3));
    int nNeuts = std::min(sRuleNeutralCount, std::max(0, (int)pids.size() - nDucks - 3));
    size_t idx = 0;
    for (int d = 0; d < nDucks && idx < pids.size(); ++d, ++idx) sPlayers[pids[idx]].role = duckPool[d % duckPool.size()];
    for (int n = 0; n < nNeuts && idx < pids.size(); ++n, ++idx) sPlayers[pids[idx]].role = neutPool[n % neutPool.size()];
    for (int g = 0; idx < pids.size(); ++g, ++idx) sPlayers[pids[idx]].role = goosePool[g % goosePool.size()];

    sTasksTotal = 0;
    sTasksDone = 0;
    uint32_t now = SDL_GetTicks();
    for (size_t i = 0; i < pids.size(); ++i) {
        auto& p = sPlayers[pids[i]];
        const auto& sp = kManorSpawns[i % 12];
        p.x = sp.x; p.y = sp.y;
        p.vx = 0; p.vy = 0;
        p.alive = true;
        p.diedThisRound = false;
        p.hiddenIn.clear();
        p.morphChar.clear(); p.morphName.clear(); p.morphUntil = 0;
        p.invisUntil = 0;
        p.swallowedBy.clear();
        p.infected = false;
        p.bombUntil = 0; p.bombPlanter.clear();
        p.eatenCount = 0;
        p.vigilanteUsed = false;
        p.assassinShots = 2;
        p.killedThisRound = false;
        p.tasksDone = 0;
        p.lastSeenRoom = "走廊";
        p.aiPath.clear();
        p.aiWaitUntil = now + 1800 + (rand() % 1400);
        p.aiKillCd = 15.0f + (float)(rand() % 9);
        if (getRoleDef(p.role).faction == FAC_GOOSE) sTasksTotal += sRuleTasksPerPlayer;
    }

    // Assign 4 personal tasks from the 8 Mallard Manor mini-games
    std::vector<int> tIdx = {0, 1, 2, 3, 4, 5, 6, 7};
    std::shuffle(tIdx.begin(), tIdx.end(), rng);
    sMyTasks.clear();
    for (int i = 0; i < sRuleTasksPerPlayer && i < 8; ++i) {
        const auto& ts = kTaskSpots[tIdx[i]];
        sMyTasks.push_back({ts.id, ts.game, ts.title, ts.room, ts.x, ts.y, false});
    }

    sPhase = PHASE_REVEAL;
    sPhaseStartMs = now;
    sToastUntil = 0;
    playGdSfx(1);
    pushChat("系统", "新游戏开始！鹅鸭杀宅邸上层全员已就位。", true);
    sendGdWs("gd_action", "\"sub\":\"start_game\"");
    broadcastRoomSync();
}

inline void returnToLobby() {
    sMatchGen++;
    sMeetGen++;
    sModal = MODAL_NONE;
    sMiniGame.active = false;
    sPhase = PHASE_LOBBY;
    sMyReady = false;
    sBodies.clear();
    sPendingSpeeches.clear();
    sPendingVotes.clear();
    for (int i = 0; i < kDoorCount; ++i) sDoorLockUntil[i] = 0;
    sSabType.clear(); sSabEndMs = 0; sSabFireA = false; sSabFireB = false;
    sEngPingUntil = 0;
    sTasksTotal = 0; sTasksDone = 0;
    sMyTasks.clear();
    sKillCd = 0; sSkillCd = 0; sSabCd = 0;
    sBirdwatchOn = false; sAstralActive = false; sSpectateMode = false;
    sEmergencyLeft = 1; sRoundNum = 1;
    sInWardrobeZone = false;

    int idx = 0;
    uint32_t now = SDL_GetTicks();
    for (auto& kv : sPlayers) {
        auto& p = kv.second;
        p.alive = true; p.diedThisRound = false; p.role = "goose";
        p.vx = 0; p.vy = 0; p.hiddenIn.clear();
        p.morphChar.clear(); p.morphName.clear(); p.morphUntil = 0;
        p.invisUntil = 0; p.swallowedBy.clear(); p.infected = false;
        p.bombUntil = 0; p.bombPlanter.clear(); p.eatenCount = 0;
        p.vigilanteUsed = false; p.assassinShots = 2; p.killedThisRound = false;
        p.tasksDone = 0; p.ready = p.isBot; p.lastSeenRoom = "准备大厅";
        const auto& sp = kLobbySpawns[idx++ % 12];
        Vec2 safe = resolveCircleCollision(sp.x, sp.y, 18.0f, true, 0, nullptr, false);
        p.x = safe.x; p.y = safe.y;
        p.aiPath.clear(); p.aiStuckTime = 0.0f;
        p.aiWaitUntil = now + 1400 + (rand() % 2400);
    }
    ensureLobbyPlayers();
    sCam.x = sPlayers[sMyId].x;
    sCam.y = sPlayers[sMyId].y;
    broadcastRoomSync();
}

// ── Meeting Lifecycle (Report Banner -> Opening -> Discuss -> Voting -> Tally -> Eject) ──
inline void beginMeetingTally() {
    if (sMeetStage == "tally") return;
    sMeetStage = "tally";
    sMeetStageStart = SDL_GetTicks();
    sMeetRevealed = true;
}

inline void checkAllVoted() {
    if (sPhase != PHASE_MEETING || sMeetStage != "voting") return;
    for (const auto& kv : sPlayers) {
        if (kv.second.alive && sMeetVotes.find(kv.first) == sMeetVotes.end()) return;
    }
    beginMeetingTally();
}

inline void castVote(const std::string& voterId, const std::string& targetId) {
    if (sPhase != PHASE_MEETING || sMeetStage != "voting") return;
    auto it = sPlayers.find(voterId);
    if (it == sPlayers.end() || !it->second.alive) return;
    if (sMeetVotes.count(voterId)) return;
    sMeetVotes[voterId] = targetId;
    if (voterId == sMyId) {
        playGdSfx(0);
        sendGdWs("gd_vote", "\"target\":\"" + MiniJson::esc(targetId) + "\"");
        sMeetSelectedId.clear();
    }
    checkAllVoted();
}

inline void startMeeting(const std::string& callerId, const std::string& reason, bool isBodyReport) {
    if (sPhase == PHASE_MEETING || sPhase == PHASE_REPORT_BANNER || sPhase == PHASE_VICTORY || sPhase == PHASE_LOBBY) return;
    sMeetGen++;
    sModal = MODAL_NONE;
    sMiniGame.active = false;
    sPendingSpeeches.clear();
    sPendingVotes.clear();
    sCanadianAutoReportAt = 0;

    if (sSabType == "fire" || sSabType == "doors") {
        sSabType.clear(); sSabEndMs = 0; sSabFireA = false; sSabFireB = false;
    }
    for (int i = 0; i < kDoorCount; ++i) sDoorLockUntil[i] = 0;
    sBirdwatchOn = false;
    if (sAstralActive && sPlayers.count(sMyId)) {
        sAstralActive = false;
        sPlayers[sMyId].x = sAstralBodyX;
        sPlayers[sMyId].y = sAstralBodyY;
    }

    for (auto& kv : sPlayers) {
        auto& p = kv.second;
        if (!p.swallowedBy.empty()) { p.alive = false; p.diedThisRound = true; p.swallowedBy.clear(); }
        p.hiddenIn.clear();
        p.infected = false;
        p.bombUntil = 0;
    }

    sReportCallerId = callerId;
    sReportCallerChar = sPlayers.count(callerId) ? sPlayers[callerId].charKey : sMyChar;
    sReportReason = reason;
    sReportIsBody = isBodyReport;
    sHasLastReportedBody = !sBodies.empty();
    if (sHasLastReportedBody) sLastReportedBody = sBodies.back();
    sBodies.clear();

    sPhase = PHASE_REPORT_BANNER;
    sPhaseStartMs = SDL_GetTicks();
    playGdSfx(4);
    if (callerId == sMyId) {
        sendGdWs("gd_action", "\"sub\":\"report\",\"reason\":\"" + MiniJson::esc(reason) + "\"");
    }
}

inline void enterMeetingScreen(uint32_t nowMs) {
    if (checkVictoryConditions()) return;
    sPhase = PHASE_MEETING;
    sMeetStage = "opening";
    sMeetStageStart = nowMs;
    sMeetSelectedId.clear();
    sMeetCursor = 0;
    sMeetVotes.clear();
    sMeetRevealed = false;
    sPendingSpeeches.clear();
    sPendingVotes.clear();

    std::string cname = sPlayers.count(sReportCallerId) ? sPlayers[sReportCallerId].name : "玩家";
    pushChat("系统", "[会议] " + cname + " " + sReportReason, true);

    // Falcon auto-skips immediately
    for (const auto& kv : sPlayers) {
        if (kv.second.alive && kv.second.role == "falcon") sMeetVotes[kv.first] = "skip";
    }

    // Schedule smart AI meeting speeches
    std::vector<GdPlayer*> aliveBots;
    for (auto& kv : sPlayers) if (kv.second.isBot && kv.second.alive) aliveBots.push_back(&kv.second);
    std::mt19937 rng(nowMs);
    std::shuffle(aliveBots.begin(), aliveBots.end(), rng);
    int cnt = std::min(4, (int)aliveBots.size());
    for (int i = 0; i < cnt; ++i) {
        auto* bot = aliveBots[i];
        const auto& r = getRoleDef(bot->role);
        std::string room = bot->lastSeenRoom.empty() ? "桌球室" : bot->lastSeenRoom;
        std::string line;
        if (bot->id == sReportCallerId && sHasLastReportedBody) {
            line = "尸体在【" + sLastReportedBody.roomName + "】，我路过的时候刚好看到了 " + sLastReportedBody.name + "！";
        } else if (r.faction == FAC_DUCK) {
            auto* frame = pickMostSuspiciousForAi(*bot);
            line = "我一直在【" + room + "】做任务，刚才好像看到 " + (frame ? frame->name : std::string("有人")) + " 往那边跑。";
        } else if (bot->role == "dodo") {
            line = "呃...其实我刚从现场路过，你们千万别投我哦！";
        } else if (bot->role == "medium") {
            int ghosts = 0; for (const auto& kv : sPlayers) if (!kv.second.alive) ghosts++;
            line = "我是通灵者，目前感知到宅邸里已经有 " + std::to_string(ghosts) + " 只幽灵了。";
        } else if (bot->role == "detective") {
            auto* sus = pickMostSuspiciousForAi(*bot);
            line = (sus && sus->killedThisRound) ? ("我是侦探！我查验到 " + sus->name + " 本轮动过手！")
                                                 : ("我在【" + room + "】做任务，大家先报下位置吧。");
        } else {
            line = "我在【" + room + "】做任务，没有看到异常，谁在案发房间附近？";
        }
        sPendingSpeeches.push_back({nowMs + 2600 + (uint32_t)i * 2500, bot->id, line, sMatchGen, sMeetGen});
    }
    broadcastRoomSync();
}

inline void resolveMeetingVotes(uint32_t nowMs) {
    std::map<std::string, int> counts;
    counts["skip"] = 0;
    for (const auto& kv : sMeetVotes) counts[kv.second]++;

    std::string topId = "skip";
    int topV = counts["skip"];
    bool tie = false;
    for (const auto& kv : counts) {
        if (kv.first == "skip") continue;
        if (kv.second > topV) { topV = kv.second; topId = kv.first; tie = false; }
        else if (kv.second == topV && topV > 0) tie = true;
    }

    sModal = MODAL_NONE;
    sPhase = PHASE_EJECT;
    sPhaseStartMs = nowMs;
    sDodoWinnerId.clear();

    if (tie) {
        sEjectText = "大家暂时......安全。[平票]";
    } else if (topId != "skip" && sPlayers.count(topId) && sPlayers[topId].alive) {
        auto& ej = sPlayers[topId];
        ej.alive = false;
        sEjectText = ej.name + " 被放逐了。";
        if (ej.role == "dodo") sDodoWinnerId = ej.id;
    } else {
        sEjectText = "大家暂时......安全。[跳过]";
    }

    for (auto& kv : sPlayers) {
        kv.second.diedThisRound = false;
        kv.second.killedThisRound = false;
        kv.second.infected = false;
    }
    sRoundNum++;
}

// ── Context Helpers for Bottom-Right Action Buttons & Joy-Con ──
inline bool getUseContext(const GdPlayer& me, UseCtx& out) {
    if (!me.hiddenIn.empty()) { out = {"unhide", "出来", -1}; return true; }
    if (sSabType == "lights" && std::hypot(me.x - kSabLights.x, me.y - kSabLights.y) < 110.0f) {
        out = {"fix_lights", "修灯光", -1}; return true;
    }
    if (sSabType == "fire") {
        if (!sSabFireA && std::hypot(me.x - kSabFireA.x, me.y - kSabFireA.y) < 115.0f) {
            out = {"fix_fireA", "灭火A", -1}; return true;
        }
        if (!sSabFireB && std::hypot(me.x - kSabFireB.x, me.y - kSabFireB.y) < 115.0f) {
            out = {"fix_fireB", "灭火B", -1}; return true;
        }
    }
    for (size_t i = 0; i < sMyTasks.size(); ++i) {
        if (!sMyTasks[i].done && std::hypot(me.x - sMyTasks[i].x, me.y - sMyTasks[i].y) < 118.0f) {
            out = {"task", sMyTasks[i].title, (int)i}; return true;
        }
    }
    if (sEmergencyLeft > 0 && sSabType != "fire" && std::hypot(me.x - BELL_X, me.y - BELL_Y) < 95.0f) {
        out = {"bell", "摇铃开会", -1}; return true;
    }
    const auto& r = getRoleDef(me.role);
    if (r.canVent) {
        for (int i = 0; i < kHidingCount; ++i) {
            if (std::hypot(me.x - kHidingSpots[i].x, me.y - kHidingSpots[i].y) < 88.0f) {
                out = {"hide", "躲藏", i}; return true;
            }
        }
        for (int i = 0; i < kPortalCount; ++i) {
            if (std::hypot(me.x - kPortals[i].x, me.y - kPortals[i].y) < 95.0f) {
                out = {"portal", "穿行", i}; return true;
            }
        }
    }
    return false;
}

inline int findReportableBodyIndex(const GdPlayer& me) {
    const auto& mr = getRoleDef(me.role);
    for (size_t i = 0; i < sBodies.size(); ++i) {
        if (sBodies[i].hiddenToGeese && mr.faction == FAC_GOOSE) continue;
        if (std::hypot(me.x - sBodies[i].x, me.y - sBodies[i].y) < 125.0f) return (int)i;
    }
    return -1;
}

inline bool getSkillMeta(const GdPlayer& me, SkillCtx& out) {
    const auto& r = getRoleDef(me.role);
    if (me.role == "vulture" || (me.role == "cannibal" && me.eatenCount < 1)) {
        bool nearB = false;
        for (const auto& b : sBodies) if (std::hypot(me.x - b.x, me.y - b.y) < 115.0f) { nearB = true; break; }
        if (nearB || me.role == "vulture") {
            out = {"吃尸", sSkillCd, nearB && sSkillCd <= 0.0f, true};
            return true;
        }
    }
    if (r.canKill && !(me.role == "vigilante" && me.vigilanteUsed)) {
        GdPlayer* tgt = findNearestAliveTarget(me, 118.0f, true);
        if (tgt || r.skillName[0] == '\0') {
            out = {"击杀", sKillCd, tgt != nullptr && sKillCd <= 0.0f, true};
            return true;
        }
    }
    if (me.role == "pelican") {
        GdPlayer* pt = findNearestAliveTarget(me, 118.0f, false);
        out = {"吞噬", sSkillCd, pt != nullptr && sSkillCd <= 0.0f, true}; return true;
    }
    if (me.role == "pigeon") {
        GdPlayer* gt = findNearestAliveTarget(me, 118.0f, false);
        out = {"感染", sSkillCd, (gt && !gt->infected) && sSkillCd <= 0.0f, false}; return true;
    }
    if (me.role == "demolitionist") {
        GdPlayer* bt = findNearestAliveTarget(me, 118.0f, true);
        out = {"放弹", sSkillCd, bt != nullptr && sSkillCd <= 0.0f, true}; return true;
    }
    if (me.role == "detective") {
        GdPlayer* dt = findNearestAliveTarget(me, 145.0f, false);
        out = {"查验", sSkillCd, dt != nullptr && sSkillCd <= 0.0f, false}; return true;
    }
    if (me.role == "birdwatcher") {
        out = {sBirdwatchOn ? "关远视" : "远视", 0.0f, true, false}; return true;
    }
    if (me.role == "medium") {
        out = {"通灵", sSkillCd, sSkillCd <= 0.0f, false}; return true;
    }
    if (me.role == "astral") {
        out = {sAstralActive ? "回体" : "出窍", sSkillCd, sSkillCd <= 0.0f || sAstralActive, false}; return true;
    }
    if (me.role == "morphling") {
        GdPlayer* mt = findNearestAliveTarget(me, 150.0f, false);
        out = {"变形", sSkillCd, mt != nullptr && sSkillCd <= 0.0f, false}; return true;
    }
    if (me.role == "invisible") {
        out = {"隐形", sSkillCd, sSkillCd <= 0.0f, false}; return true;
    }
    return false;
}

// ── Perform Local Player Actions (Use / Report / Skill / Sabotage-Vent / Spectate) ──
inline void doActionUse() {
    auto& me = sPlayers[sMyId];
    if (!me.alive || sPhase != PHASE_PLAYING) return;
    UseCtx u;
    if (!getUseContext(me, u)) return;
    playGdSfx(0);
    if (u.type == "unhide") {
        me.hiddenIn.clear();
        showToast("已离开躲藏处");
    } else if (u.type == "hide" && u.idx >= 0 && u.idx < kHidingCount) {
        me.hiddenIn = kHidingSpots[u.idx].id;
        showToast("已躲入【" + std::string(kHidingSpots[u.idx].name) + "】观察四周！");
    } else if (u.type == "portal" && u.idx >= 0 && u.idx < kPortalCount) {
        const auto& src = kPortals[u.idx];
        int dstIdx = (rand() % 2 == 0) ? src.link0 : src.link1;
        const auto& dst = kPortals[dstIdx];
        me.x = dst.x; me.y = dst.y + 24.0f;
        showToast("通过暗道传送至【" + std::string(dst.name) + "】！");
    } else if (u.type == "bell") {
        sEmergencyLeft--;
        startMeeting(sMyId, "在大厅敲响了紧急会议摇铃！", false);
    } else if (u.type == "fix_lights") {
        sSabType.clear(); sSabCooldownUntil = SDL_GetTicks() + 22000;
        showToast("宅邸灯光已修复！");
        playGdSfx(1);
    } else if (u.type == "fix_fireA" || u.type == "fix_fireB") {
        if (u.type == "fix_fireA") sSabFireA = true; else sSabFireB = true;
        if (sSabFireA && sSabFireB) {
            sSabType.clear(); sSabCooldownUntil = SDL_GetTicks() + 25000;
            showToast("宅邸火灾已彻底扑灭！");
        } else {
            showToast("已扑灭 1/2 处火源！快去扑灭另一处！");
        }
        playGdSfx(1);
    } else if (u.type == "task" && u.idx >= 0 && u.idx < (int)sMyTasks.size()) {
        sMiniGame.start(u.idx, sMyTasks[u.idx].game, sMyTasks[u.idx].title);
    }
}

inline void doActionReport() {
    auto& me = sPlayers[sMyId];
    if (!me.alive || sPhase != PHASE_PLAYING || me.role == "professional") return;
    int bi = findReportableBodyIndex(me);
    if (bi >= 0) {
        startMeeting(sMyId, "在【" + sBodies[bi].roomName + "】发现了 " + sBodies[bi].name + " 的尸体！", true);
    }
}

inline void doActionSkill() {
    auto& me = sPlayers[sMyId];
    if (!me.alive || sPhase != PHASE_PLAYING) return;
    const auto& r = getRoleDef(me.role);
    uint32_t now = SDL_GetTicks();

    if (me.role == "birdwatcher") {
        sBirdwatchOn = !sBirdwatchOn;
        showToast(sBirdwatchOn ? "观鸟者远视已开启（可穿墙查看锥形远方）" : "已恢复正常视野");
        playGdSfx(0);
        return;
    }
    if (me.role == "astral") {
        if (sAstralActive) {
            sAstralActive = false; me.x = sAstralBodyX; me.y = sAstralBodyY;
            showToast("灵魂回归本体！");
        } else if (sSkillCd <= 0.0f) {
            sAstralActive = true; sAstralBodyX = me.x; sAstralBodyY = me.y;
            sAstralEndMs = now + 7000; sSkillCd = 22.0f;
            showToast("灵魂出窍 7 秒！可穿墙侦查全图！");
        }
        playGdSfx(0);
        return;
    }
    if (me.role == "medium" && sSkillCd <= 0.0f) {
        sSkillCd = 14.0f;
        int gCnt = 0; for (const auto& kv : sPlayers) if (!kv.second.alive) gCnt++;
        showToast("通灵感知：当前宅邸共有 " + std::to_string(gCnt) + " 只幽灵！");
        playGdSfx(0);
        return;
    }
    if (me.role == "invisible" && sSkillCd <= 0.0f) {
        sSkillCd = 22.0f; me.invisUntil = now + 8000;
        showToast("已隐身 8 秒，趁机潜行接近目标！");
        playGdSfx(0);
        return;
    }
    if ((me.role == "vulture" || (me.role == "cannibal" && me.eatenCount < 1)) && sSkillCd <= 0.0f) {
        for (size_t i = 0; i < sBodies.size(); ++i) {
            if (std::hypot(me.x - sBodies[i].x, me.y - sBodies[i].y) < 115.0f) {
                std::string bn = sBodies[i].name;
                sBodies.erase(sBodies.begin() + (ptrdiff_t)i);
                me.eatenCount++;
                sSkillCd = 6.0f;
                playGdSfx(3);
                showToast("已吃掉 " + bn + " 的尸体！(" + std::to_string(me.eatenCount) + (me.role == "vulture" ? "/2)" : "/1)"));
                checkVictoryConditions();
                return;
            }
        }
    }
    if (r.canKill && sKillCd <= 0.0f && !(me.role == "vigilante" && me.vigilanteUsed)) {
        GdPlayer* kt = findNearestAliveTarget(me, 118.0f, true);
        if (kt) {
            sKillCd = r.killCd > 0 ? r.killCd : 20.0f;
            executeKill(me, *kt);
            return;
        }
    }
    if (me.role == "pelican" && sSkillCd <= 0.0f) {
        GdPlayer* pt = findNearestAliveTarget(me, 118.0f, false);
        if (pt) {
            sSkillCd = 20.0f; pt->swallowedBy = me.id;
            playGdSfx(3);
            showToast("已整吞 " + pt->name + "！开会前别被干掉！");
            checkVictoryConditions();
        }
    } else if (me.role == "pigeon" && sSkillCd <= 0.0f) {
        GdPlayer* gt = findNearestAliveTarget(me, 118.0f, false);
        if (gt && !gt->infected) {
            sSkillCd = 6.0f; gt->infected = true;
            playGdSfx(0);
            showToast("已感染 " + gt->name + "！");
            checkVictoryConditions();
        }
    } else if (me.role == "demolitionist" && sSkillCd <= 0.0f) {
        GdPlayer* bt = findNearestAliveTarget(me, 118.0f, true);
        if (bt) {
            sSkillCd = 22.0f; bt->bombUntil = now + 12000; bt->bombPlanter = me.id;
            playGdSfx(3);
            showToast("已在 " + bt->name + " 身上放置 12 秒定时炸弹！");
        }
    } else if (me.role == "detective" && sSkillCd <= 0.0f) {
        GdPlayer* dt = findNearestAliveTarget(me, 145.0f, false);
        if (dt) {
            sSkillCd = 18.0f;
            playGdSfx(0);
            showToast(dt->killedThisRound ? ("[查验结果] " + dt->name + " 本回合杀过人！") : ("[查验结果] " + dt->name + " 本回合未杀人。"), 3600);
        }
    } else if (me.role == "morphling" && sSkillCd <= 0.0f) {
        GdPlayer* mt = findNearestAliveTarget(me, 150.0f, false);
        if (mt) {
            sSkillCd = 18.0f; me.morphChar = mt->charKey; me.morphName = mt->name; me.morphUntil = now + 16000;
            playGdSfx(0);
            showToast("已变身为 " + mt->name + "（持续 16 秒）！");
        }
    }
}

inline void doActionSabOrVent() {
    auto& me = sPlayers[sMyId];
    if (!me.alive || sPhase != PHASE_PLAYING) return;
    const auto& r = getRoleDef(me.role);
    // If near hiding spot / portal or already hidden, quick toggle hide/portal!
    if (!me.hiddenIn.empty()) {
        me.hiddenIn.clear();
        showToast("已离开躲藏处");
        playGdSfx(0);
        return;
    }
    if (r.canVent) {
        for (int i = 0; i < kHidingCount; ++i) {
            if (std::hypot(me.x - kHidingSpots[i].x, me.y - kHidingSpots[i].y) < 88.0f) {
                me.hiddenIn = kHidingSpots[i].id;
                showToast("已躲入【" + std::string(kHidingSpots[i].name) + "】！");
                playGdSfx(0);
                return;
            }
        }
        for (int i = 0; i < kPortalCount; ++i) {
            if (std::hypot(me.x - kPortals[i].x, me.y - kPortals[i].y) < 95.0f) {
                int dstIdx = (rand() % 2 == 0) ? kPortals[i].link0 : kPortals[i].link1;
                me.x = kPortals[dstIdx].x; me.y = kPortals[dstIdx].y + 24.0f;
                showToast("穿行至【" + std::string(kPortals[dstIdx].name) + "】！");
                playGdSfx(0);
                return;
            }
        }
    }
    if (r.canSabotage && sSabCd <= 0.0f && sSabType.empty()) {
        sModal = MODAL_SABOTAGE;
        sModalCursor = 0;
        playGdSfx(0);
    }
}

inline void cycleSpectateTarget() {
    std::vector<std::string> alive;
    for (const auto& kv : sPlayers) if (kv.second.alive) alive.push_back(kv.first);
    if (alive.empty()) return;
    int cur = -1;
    for (size_t i = 0; i < alive.size(); ++i) if (alive[i] == sSpectateTargetId) cur = (int)i;
    sSpectateTargetId = alive[(cur + 1) % (int)alive.size()];
    showToast("正在观战: " + sPlayers[sSpectateTargetId].name);
}

inline void openChatSwkbdAndSend() {
    std::string msg;
    if (HttSwitchSuite::openSwkbdInput("鹅鸭杀推理发言 (Switch 中文键盘)", "输入你的推理线索、位置或怀疑对象", msg, 72)) {
        if (!msg.empty()) {
            playGdSfx(0);
            pushChat(sMyName, msg, false, sMyChar);
            sendGdWs("gd_chat", "\"name\":\"" + MiniJson::esc(sMyName) + "\",\"charKey\":\"" + MiniJson::esc(sMyChar) + "\",\"text\":\"" + MiniJson::esc(msg) + "\"");
            triggerAiChatReplies(msg);
        }
    }
}

inline void sendQuickChat(const std::string& msg) {
    if (msg.empty()) return;
    playGdSfx(0);
    pushChat(sMyName, msg, false, sMyChar);
    sendGdWs("gd_chat", "\"name\":\"" + MiniJson::esc(sMyName) + "\",\"charKey\":\"" + MiniJson::esc(sMyChar) + "\",\"text\":\"" + MiniJson::esc(msg) + "\"");
    triggerAiChatReplies(msg);
}

// ── High-IQ Bot AI Simulation (Lobby & All 13 Rooms) ──
inline void updateBotAI(GdPlayer& p, float dt, uint32_t nowMs, bool isLobby) {
    if (!p.alive || !p.swallowedBy.empty()) return;
    float speed = isLobby ? 145.0f : 194.0f;

    if (isLobby) {
        if (nowMs < p.aiWaitUntil) { p.vx = 0; p.vy = 0; return; }
        if (p.aiPath.empty()) {
            int bestWp = rand() % 10;
            for (int tries = 0; tries < 6; ++tries) {
                int cand = rand() % 10;
                bool crowded = false;
                for (const auto& kv : sPlayers) {
                    if (kv.first != p.id && std::hypot(kv.second.x - kLobbyWaypoints[cand].x, kv.second.y - kLobbyWaypoints[cand].y) < 58.0f) {
                        crowded = true; break;
                    }
                }
                if (!crowded) { bestWp = cand; break; }
            }
            p.aiPath = findLobbyPath(p.x, p.y, bestWp);
        }
        if (p.aiPath.empty()) return;
        Vec2 wp = p.aiPath.front();
        float dx = wp.x - p.x, dy = wp.y - p.y, dl = std::hypot(dx, dy);
        if (dl < 16.0f) {
            p.aiPath.erase(p.aiPath.begin());
            if (p.aiPath.empty()) { p.aiWaitUntil = nowMs + 1600 + (rand() % 2800); p.vx = 0; p.vy = 0; }
        } else {
            p.vx = (dx / dl) * speed; p.vy = (dy / dl) * speed;
            float px = p.x, py = p.y;
            moveEntity(p, p.vx * dt, p.vy * dt, true, nowMs);
            if (std::hypot(p.x - px, p.y - py) < speed * dt * 0.25f) {
                p.aiStuckTime += dt;
                if (p.aiStuckTime > 0.9f) { p.aiStuckTime = 0; p.aiPath.clear(); p.aiWaitUntil = nowMs + 400; }
            } else p.aiStuckTime = 0;
        }
        return;
    }

    // Playing Mode AI
    p.aiKillCd = std::max(0.0f, p.aiKillCd - dt);
    p.aiSkillCd = std::max(0.0f, p.aiSkillCd - dt);
    const auto& r = getRoleDef(p.role);

    // See & report corpse
    if (p.role != "professional" && p.role != "vulture" && r.faction != FAC_DUCK) {
        for (const auto& b : sBodies) {
            if (b.hiddenToGeese && r.faction == FAC_GOOSE) continue;
            if (std::hypot(p.x - b.x, p.y - b.y) < 175.0f && hasLineOfSight(p.x, p.y, b.x, b.y, nowMs, sDoorLockUntil)) {
                startMeeting(p.id, "在【" + b.roomName + "】发现了 " + b.name + " 的尸体！", true);
                return;
            }
        }
    }

    // Vulture / Cannibal eats nearby corpse
    if ((p.role == "vulture" || (p.role == "cannibal" && p.eatenCount < 1)) && !sBodies.empty()) {
        int bestBi = -1; float bestBd = 92.0f;
        for (size_t i = 0; i < sBodies.size(); ++i) {
            float d = std::hypot(p.x - sBodies[i].x, p.y - sBodies[i].y);
            if (d < bestBd) { bestBd = d; bestBi = (int)i; }
        }
        if (bestBi >= 0) {
            sBodies.erase(sBodies.begin() + bestBi);
            p.eatenCount++;
            checkVictoryConditions();
            return;
        }
    }

    // Killer AI (Ducks / Falcon / Pelican)
    if (p.aiKillCd <= 0.0f && (r.faction == FAC_DUCK || p.role == "falcon" || p.role == "pelican")) {
        GdPlayer* victim = findNearestAliveTarget(p, 108.0f, true);
        if (victim) {
            int wit = 0;
            for (const auto& kv : sPlayers) {
                const auto& o = kv.second;
                if (o.alive && o.id != p.id && o.id != victim->id && std::hypot(o.x - p.x, o.y - p.y) < 280.0f) wit++;
            }
            if (wit == 0 || sSabType == "lights") {
                p.aiKillCd = 22.0f + (float)(rand() % 8);
                if (p.role == "pelican") {
                    victim->swallowedBy = p.id;
                    if (victim->id == sMyId) showToast("你被鹈鹕吞进了肚子里！等开会或队友击败鹈鹕！");
                    checkVictoryConditions();
                } else if (p.role == "demolitionist") {
                    victim->bombUntil = nowMs + 12000;
                    victim->bombPlanter = p.id;
                } else {
                    executeKill(p, *victim);
                }
                const auto& away = kNavNodes[rand() % kNavNodeCount];
                p.aiPath = findManorPath(p.x, p.y, away.x, away.y);
                return;
            }
        }
    }

    // Duck AI triggers sabotage occasionally
    if (r.canSabotage && sSabType.empty() && nowMs > sSabCooldownUntil && ((float)(rand() % 10000) / 10000.0f) < dt * 0.045f) {
        static const char* kSabs[3] = {"lights", "doors", "fire"};
        triggerSabotage(kSabs[rand() % 3], p.id);
    }

    if (nowMs < p.aiWaitUntil) { p.vx = 0; p.vy = 0; return; }

    if (p.aiPath.empty()) {
        float destX = 1230.0f, destY = 928.0f;
        if (sSabType == "fire" && r.faction == FAC_GOOSE) {
            const auto& sp = !sSabFireA ? kSabFireA : kSabFireB;
            destX = sp.standX; destY = sp.standY;
        } else if (sSabType == "lights" && r.faction == FAC_GOOSE && (rand() % 100) < 55) {
            destX = kSabLights.standX; destY = kSabLights.standY;
        } else if (p.role == "vulture" && !sBodies.empty()) {
            const GdCorpse* nv = &sBodies[0]; float nd = 1e18f;
            for (const auto& b : sBodies) {
                float d = std::hypot(p.x - b.x, p.y - b.y);
                if (d < nd) { nd = d; nv = &b; }
            }
            destX = nv->x; destY = nv->y;
        } else {
            const auto& ts = kTaskSpots[rand() % kTaskSpotCount];
            destX = ts.standX; destY = ts.standY;
        }
        p.aiPath = findManorPath(p.x, p.y, destX, destY);
    }

    if (!p.aiPath.empty()) {
        Vec2 wp = p.aiPath.front();
        float dx = wp.x - p.x, dy = wp.y - p.y, dist = std::hypot(dx, dy);
        if (dist < 22.0f) {
            p.aiPath.erase(p.aiPath.begin());
            if (p.aiPath.empty()) {
                if (sSabType == "lights" && std::hypot(p.x - kSabLights.x, p.y - kSabLights.y) < 120.0f) {
                    sSabType.clear(); sSabCooldownUntil = nowMs + 22000;
                    showToast(p.name + " 修复了宅邸灯光！");
                } else if (sSabType == "fire") {
                    if (!sSabFireA && std::hypot(p.x - kSabFireA.x, p.y - kSabFireA.y) < 125.0f) sSabFireA = true;
                    if (!sSabFireB && std::hypot(p.x - kSabFireB.x, p.y - kSabFireB.y) < 125.0f) sSabFireB = true;
                    if (sSabFireA && sSabFireB) {
                        sSabType.clear(); sSabCooldownUntil = nowMs + 25000;
                        showToast("宅邸火灾已被彻底扑灭！");
                    }
                } else if (r.faction == FAC_GOOSE && p.tasksDone < sRuleTasksPerPlayer) {
                    p.tasksDone++;
                    sTasksDone++;
                    checkVictoryConditions();
                }
                p.aiWaitUntil = nowMs + 1600 + (rand() % 2400);
                p.vx = 0; p.vy = 0;
            }
        } else {
            p.vx = (dx / dist) * speed; p.vy = (dy / dist) * speed;
            float px = p.x, py = p.y;
            moveEntity(p, p.vx * dt, p.vy * dt, false, nowMs);
            if (std::hypot(p.x - px, p.y - py) < speed * dt * 0.25f) {
                p.aiStuckTime += dt;
                if (p.aiStuckTime > 1.2f) { p.aiStuckTime = 0; p.aiPath.clear(); p.aiWaitUntil = nowMs + 500; }
            } else p.aiStuckTime = 0;
        }
    }
}

// ── Modal Input Handling (Joy-Con + Touch) ──
inline void handleModalInput(u64 kDown, bool tapped, int tx, int ty, uint32_t nowMs, bool& outExit) {
    if (kDown & HidNpadButton_B) {
        sModal = MODAL_NONE;
        playGdSfx(0);
        return;
    }
    // Tap top-right red X of modal card (standard 640-centered modal header)
    if (sModal == MODAL_ENCYCLOPEDIA) {
        if (kDown & HidNpadButton_Minus) { sModal = MODAL_NONE; playGdSfx(0); return; }
        if (kDown & HidNpadButton_L) { sModalTab = (sModalTab + 3) % 4; sModalCursor = 0; playGdSfx(0); }
        if (kDown & HidNpadButton_R) { sModalTab = (sModalTab + 1) % 4; sModalCursor = 0; playGdSfx(0); }
        if (sModalTab == 1) {
            if (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft))   sModalCursor = (sModalCursor + kRoleCount - 1) % kRoleCount;
            if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) sModalCursor = (sModalCursor + 1) % kRoleCount;
            if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp))       sModalCursor = (sModalCursor + kRoleCount - 6) % kRoleCount;
            if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown))   sModalCursor = (sModalCursor + 6) % kRoleCount;
        }
        if (tapped) {
            if (hitRect(tx, ty, 1010, 58, 60, 46)) { sModal = MODAL_NONE; return; }
            for (int i = 0; i < 4; ++i) {
                if (hitRect(tx, ty, 232 + i * 204, 118, 194, 40)) { sModalTab = i; sModalCursor = 0; playGdSfx(0); }
            }
            if (sModalTab == 1) {
                for (int r = 0; r < kRoleCount; ++r) {
                    int col = r % 6, row = r / 6;
                    if (hitRect(tx, ty, 238 + col * 134, 176 + row * 82, 124, 74)) {
                        sModalCursor = r; playGdSfx(0);
                    }
                }
            }
        }
    } else if (sModal == MODAL_FULL_MAP) {
        if ((kDown & HidNpadButton_R) || (tapped && hitRect(tx, ty, 1020, 58, 60, 46))) {
            sModal = MODAL_NONE; playGdSfx(0);
        }
    } else if (sModal == MODAL_WARDROBE) {
        if (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft))   { int ci = (findCharIndex(sMyChar) + kCharCount - 1) % kCharCount; sMyChar = kGdChars[ci].key; sPlayers[sMyId].charKey = sMyChar; playGdSfx(0); }
        if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) { int ci = (findCharIndex(sMyChar) + 1) % kCharCount; sMyChar = kGdChars[ci].key; sPlayers[sMyId].charKey = sMyChar; playGdSfx(0); }
        if (kDown & HidNpadButton_L) {
            int si = 0; for (int i = 0; i < kSwatchCount; ++i) if (sMySwatchHex == kSwatches[i].hex) si = i;
            si = (si + kSwatchCount - 1) % kSwatchCount;
            sMySwatchHex = kSwatches[si].hex; sPlayers[sMyId].swatchHex = sMySwatchHex; sPlayers[sMyId].swatchCol = kSwatches[si].col; playGdSfx(0);
        }
        if (kDown & HidNpadButton_R) {
            int si = 0; for (int i = 0; i < kSwatchCount; ++i) if (sMySwatchHex == kSwatches[i].hex) si = i;
            si = (si + 1) % kSwatchCount;
            sMySwatchHex = kSwatches[si].hex; sPlayers[sMyId].swatchHex = sMySwatchHex; sPlayers[sMyId].swatchCol = kSwatches[si].col; playGdSfx(0);
        }
        if (kDown & HidNpadButton_Y) {
            if (HttSwitchSuite::openSwkbdInput("修改推理昵称", "最多 14 字", sMyName, 14)) {
                sPlayers[sMyId].name = sMyName;
            }
        }
        if (tapped) {
            if (hitRect(tx, ty, 994, 70, 60, 46)) { sModal = MODAL_NONE; return; }
            if (hitRect(tx, ty, 470, 168, 340, 42)) {
                if (HttSwitchSuite::openSwkbdInput("修改推理昵称", "最多 14 字", sMyName, 14)) sPlayers[sMyId].name = sMyName;
            }
            for (int i = 0; i < kSwatchCount; ++i) {
                if (hitRect(tx, ty, 470 + (i % 6) * 84, 246 + (i / 6) * 44, 72, 34)) {
                    sMySwatchHex = kSwatches[i].hex; sPlayers[sMyId].swatchHex = sMySwatchHex; sPlayers[sMyId].swatchCol = kSwatches[i].col; playGdSfx(0);
                }
            }
            for (int i = 0; i < kCharCount; ++i) {
                if (hitRect(tx, ty, 242 + (i % 4) * 202, 380 + (i / 4) * 108, 190, 96)) {
                    sMyChar = kGdChars[i].key; sPlayers[sMyId].charKey = sMyChar; playGdSfx(0);
                }
            }
        }
        if (kDown & HidNpadButton_A) {
            sendGdWs("gd_hello", "\"name\":\"" + MiniJson::esc(sMyName) + "\",\"charKey\":\"" + MiniJson::esc(sMyChar) + "\",\"swatch\":\"" + MiniJson::esc(sMySwatchHex) + "\",\"ready\":" + (sMyReady ? "true" : "false") + ",\"plat\":\"switch\"");
            sModal = MODAL_NONE;
            playGdSfx(0);
        }
    } else if (sModal == MODAL_ROOM_RULES) {
        static const int kPCounts[4] = {6, 8, 10, 12};
        if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp))     sModalCursor = (sModalCursor + 2) % 3;
        if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) sModalCursor = (sModalCursor + 1) % 3;
        if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight | HidNpadButton_A)) {
            if (sModalCursor == 0) {
                int idx = 1; for (int i = 0; i < 4; ++i) if (sRuleTargetPlayers == kPCounts[i]) idx = i;
                sRuleTargetPlayers = kPCounts[(idx + 1) % 4];
                ensureLobbyPlayers();
            } else if (sModalCursor == 1) sRuleDuckCount = (sRuleDuckCount % 3) + 1;
            else sRuleNeutralCount = (sRuleNeutralCount + 1) % 3;
            playGdSfx(0);
        }
        if (tapped) {
            if (hitRect(tx, ty, 930, 120, 60, 46) || hitRect(tx, ty, 520, 520, 240, 48)) { sModal = MODAL_NONE; return; }
            for (int i = 0; i < 4; ++i) if (hitRect(tx, ty, 610 + i * 86, 224, 76, 42)) { sRuleTargetPlayers = kPCounts[i]; ensureLobbyPlayers(); playGdSfx(0); }
            for (int i = 1; i <= 3; ++i) if (hitRect(tx, ty, 610 + (i - 1) * 96, 304, 84, 42)) { sRuleDuckCount = i; playGdSfx(0); }
            for (int i = 0; i <= 2; ++i) if (hitRect(tx, ty, 610 + i * 96, 384, 84, 42)) { sRuleNeutralCount = i; playGdSfx(0); }
        }
    } else if (sModal == MODAL_MULTIPLAYER) {
        if (kDown & HidNpadButton_L) { sNetMode = "online"; playGdSfx(0); }
        if (kDown & HidNpadButton_R) { sNetMode = "local"; playGdSfx(0); }
        if (kDown & HidNpadButton_Y) {
            if (sNetMode == "online") {
                HttSwitchSuite::openSwkbdInput("输入跨平台推理房间号", "与 iOS/Android 相同，例如 104826", sRoomNum, 12);
            } else {
                HttSwitchSuite::openSwkbdInput("输入手机端面对面局域网地址", "例如 ws://192.168.1.100:47810", sLanUrl, 64);
            }
        }
        if (kDown & HidNpadButton_A) { connectGdNetwork(); sModal = MODAL_NONE; }
        if (kDown & HidNpadButton_X) { disconnectGdNetwork(); showToast("已断开联机连接"); }
        if (tapped) {
            if (hitRect(tx, ty, 994, 70, 60, 46)) { sModal = MODAL_NONE; return; }
            if (hitRect(tx, ty, 244, 134, 388, 44)) { sNetMode = "online"; playGdSfx(0); }
            if (hitRect(tx, ty, 648, 134, 388, 44)) { sNetMode = "local"; playGdSfx(0); }
            if (hitRect(tx, ty, 244, 198, 480, 48)) {
                if (sNetMode == "online") HttSwitchSuite::openSwkbdInput("输入跨平台推理房间号", "例如 104826", sRoomNum, 12);
                else HttSwitchSuite::openSwkbdInput("输入面对面局域网 ws:// 地址", "例如 ws://192.168.1.100:47810", sLanUrl, 64);
            }
            if (hitRect(tx, ty, 742, 198, 160, 48)) { connectGdNetwork(); sModal = MODAL_NONE; }
            if (hitRect(tx, ty, 914, 198, 122, 48)) { disconnectGdNetwork(); showToast("已断开联机"); }
        }
    } else if (sModal == MODAL_SETTINGS) {
        if (kDown & HidNpadButton_Plus) { sModal = MODAL_NONE; playGdSfx(0); return; }
        if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp))     sModalCursor = (sModalCursor + 3) % 4;
        if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) sModalCursor = (sModalCursor + 1) % 4;
        if (kDown & HidNpadButton_A) {
            if (sModalCursor == 0) sSfxVol = (sSfxVol == 0) ? 80 : 0;
            else if (sModalCursor == 1) sFloatingJoy = !sFloatingJoy;
            else if (sModalCursor == 2) {
                if (sPhase != PHASE_LOBBY) {
                    if (isActiveMultiHumanGdMatch()) { sModal = MODAL_EXIT_CONFIRM; }
                    else returnToLobby();
                } else sModal = MODAL_NONE;
            }
            else { sModal = MODAL_EXIT_CONFIRM; }
            playGdSfx(0);
        }
        if (tapped) {
            if (hitRect(tx, ty, 910, 120, 60, 46)) { sModal = MODAL_NONE; return; }
            if (hitRect(tx, ty, 336, 206, 608, 54)) { sSfxVol = (sSfxVol == 0) ? 80 : 0; playGdSfx(0); }
            if (hitRect(tx, ty, 336, 276, 608, 54)) { sFloatingJoy = !sFloatingJoy; playGdSfx(0); }
            if (hitRect(tx, ty, 336, 366, 290, 56)) {
                if (sPhase != PHASE_LOBBY) {
                    if (isActiveMultiHumanGdMatch()) { sModal = MODAL_EXIT_CONFIRM; playGdSfx(0); }
                    else returnToLobby();
                } else sModal = MODAL_NONE;
            }
            if (hitRect(tx, ty, 654, 366, 290, 56)) { sModal = MODAL_EXIT_CONFIRM; playGdSfx(0); }
        }
    } else if (sModal == MODAL_EXIT_CONFIRM) {
        if (kDown & HidNpadButton_A) {
            forfeitMultiHumanGdIfNeeded();
            sGdWs.flushAndDisconnect(80);
            sModal = MODAL_NONE;
            outExit = true;
        }
        if (tapped) {
            if (hitRect(tx, ty, 450, 360, 175, 52)) {
                forfeitMultiHumanGdIfNeeded();
                sGdWs.flushAndDisconnect(80);
                sModal = MODAL_NONE;
                outExit = true;
            }
            if (hitRect(tx, ty, 655, 360, 175, 52)) { sModal = MODAL_NONE; playGdSfx(0); }
        }
    } else if (sModal == MODAL_SABOTAGE) {
        if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp))     sModalCursor = (sModalCursor + 2) % 3;
        if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) sModalCursor = (sModalCursor + 1) % 3;
        if (kDown & HidNpadButton_A) {
            triggerSabotage(kSabotageInfo[sModalCursor].id, sMyId);
            sModal = MODAL_NONE;
        }
        if (tapped) {
            if (hitRect(tx, ty, 910, 120, 60, 46)) { sModal = MODAL_NONE; return; }
            for (int i = 0; i < 3; ++i) {
                if (hitRect(tx, ty, 336, 206 + i * 106, 608, 92)) {
                    triggerSabotage(kSabotageInfo[i].id, sMyId);
                    sModal = MODAL_NONE;
                }
            }
        }
    } else if (sModal == MODAL_ASSASSIN) {
        std::vector<int> nonDuckRoles;
        for (int i = 0; i < kRoleCount; ++i) if (kRoles[i].faction != FAC_DUCK) nonDuckRoles.push_back(i);
        int n = (int)nonDuckRoles.size();
        if (n <= 0) { sModal = MODAL_NONE; return; }
        sModalCursor = ((sModalCursor % n) + n) % n;
        if (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft))   sModalCursor = (sModalCursor + n - 1) % n;
        if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) sModalCursor = (sModalCursor + 1) % n;
        if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp))       sModalCursor = ((sModalCursor - 4) % n + n) % n;
        if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown))   sModalCursor = (sModalCursor + 4) % n;
        auto fireGuess = [&](int roleIdx) {
            sModal = MODAL_NONE;
            if (sPhase != PHASE_MEETING || (sMeetStage != "discuss" && sMeetStage != "voting")) return;
            auto& me = sPlayers[sMyId];
            if (!me.alive || me.assassinShots <= 0 || !sPlayers.count(sAssassinTargetId)) return;
            auto& tgt = sPlayers[sAssassinTargetId];
            if (!tgt.alive) return;
            me.assassinShots--;
            if (tgt.role == kRoles[roleIdx].id) {
                tgt.alive = false; tgt.diedThisRound = true;
                playGdSfx(3);
                pushChat("系统", "[刺客狙杀] 刺客精准猜中身份，狙杀了 " + tgt.name + "！", true);
            } else {
                me.alive = false; me.diedThisRound = true;
                sBirdwatchOn = false; sAstralActive = false;
                playGdSfx(3);
                pushChat("系统", "[刺客反噬] 刺客猜测失误，当场自爆！", true);
            }
            if (!checkVictoryConditions()) checkAllVoted();
        };
        if (kDown & HidNpadButton_A) fireGuess(nonDuckRoles[sModalCursor % n]);
        if (tapped) {
            if (hitRect(tx, ty, 980, 74, 54, 42)) { sModal = MODAL_NONE; return; }
            for (int i = 0; i < n; ++i) {
                int col = i % 4, row = i / 4;
                if (hitRect(tx, ty, 260 + col * 192, 186 + row * 94, 180, 82)) {
                    fireGuess(nonDuckRoles[i]);
                    return;
                }
            }
        }
    } else if (sModal == MODAL_FLOAT_CHAT) {
        if (kDown & HidNpadButton_Y) openChatSwkbdAndSend();
        if (kDown & HidNpadButton_A) sendQuickChat("我准备好了，大家快开局吧！");
        if (tapped) {
            if (hitRect(tx, ty, 946, 90, 60, 46)) { sModal = MODAL_NONE; return; }
            if (hitRect(tx, ty, 290, 560, 290, 48)) openChatSwkbdAndSend();
            if (hitRect(tx, ty, 596, 560, 185, 48)) sendQuickChat("大家好，我选好角色啦！");
            if (hitRect(tx, ty, 794, 560, 185, 48)) sendQuickChat("快点准备一起进宅邸！");
        }
    } else if (sModal == MODAL_EGG_REWARD) {
        if ((kDown & HidNpadButton_A) || (tapped && hitRect(tx, ty, 490, 470, 300, 54))) {
            returnToLobby();
            playGdSfx(0);
        }
    }
    (void)nowMs;
}

// ── Main Frame Update & Dual-Mode Input (Joy-Con + Multi-Touch) ──
inline void updateAndHandleInput(u64 kDown, u64 kHeld, const HidAnalogStickState& stickL, const HidAnalogStickState& stickR, const HidTouchScreenState& touchState, bool& outExit) {
    ensureInit();
    (void)stickR;
    uint32_t nowMs = SDL_GetTicks();
    float dt = (sLastTickMs == 0) ? 0.016f : std::min(0.05f, (nowMs - sLastTickMs) / 1000.0f);
    sLastTickMs = nowMs;

    // 1. Poll dedicated Crossplay WebSocket & lifecycle
    bool nowConn = sGdWs.isConnected();
    if (nowConn && !sWasGdWsConnected) {
        sendGdWs("gd_hello", "\"name\":\"" + MiniJson::esc(sMyName) + "\",\"charKey\":\"" + MiniJson::esc(sMyChar) +
                             "\",\"swatch\":\"" + MiniJson::esc(sMySwatchHex) + "\",\"ready\":" + (sMyReady ? "true" : "false") +
                             ",\"plat\":\"switch\"");
        sendGdWs("convoy_ping", "\"t\":" + std::to_string(nowMs));
        pushChat("系统", "已连接" + std::string(sNetMode == "local" ? "面对面局域网" : "在线跨端房") + " #" + sRoomNum, true);
        showToast("已连接跨端房 #" + sRoomNum);
    }
    sWasGdWsConnected = nowConn;
    if (nowConn) {
        auto msgs = sGdWs.pollMessages();
        for (const auto& raw : msgs) {
            std::string k = MiniJson::getStr(raw, "kind");
            if (!k.empty()) onWsPacket(raw, k);
        }
        if (nowMs - sLastPingSendMs > 12000) {
            sLastPingSendMs = nowMs;
            sendGdWs("convoy_ping", "\"t\":" + std::to_string(nowMs));
        }
    }

    // 2. Process Multi-Touch into: (a) Primary tap/drag for UI & Minigames, (b) Dedicated Left-Half Floating Joystick finger
    bool hasTouch = (touchState.count > 0);
    int tx = hasTouch ? (int)touchState.touches[0].x : -1;
    int ty = hasTouch ? (int)touchState.touches[0].y : -1;
    static bool sWasTouch0 = false;
    static int sPrevTx0 = -1, sPrevTy0 = -1;
    bool tapped = (hasTouch && !sWasTouch0);
    bool touchUp = (!hasTouch && sWasTouch0);
    if (hasTouch) { sPrevTx0 = tx; sPrevTy0 = ty; }
    else { tx = sPrevTx0; ty = sPrevTy0; }
    sWasTouch0 = hasTouch;

    // Secondary/Right-side tap detector for simultaneous movement + action button tap!
    bool rightTap = false;
    int rtx = -1, rty = -1;
    bool rightFingerNow = false;
    for (int i = 0; i < (int)touchState.count; ++i) {
        int fx = (int)touchState.touches[i].x, fy = (int)touchState.touches[i].y;
        if (!sJoyTouchActive || (int32_t)touchState.touches[i].finger_id != sJoyFingerId) {
            if (fx >= 460 || fy < 260) {
                rightFingerNow = true;
                rtx = fx; rty = fy;
                break;
            }
        }
    }
    if (rightFingerNow && !sPrevActionTouch) rightTap = true;
    sPrevActionTouch = rightFingerNow;

    // 3. Fire scheduled AI chat & votes
    for (size_t i = 0; i < sPendingSpeeches.size();) {
        auto& ps = sPendingSpeeches[i];
        if (ps.gen != sMatchGen || (sPhase == PHASE_MEETING && ps.meetGen != sMeetGen)) {
            sPendingSpeeches.erase(sPendingSpeeches.begin() + (ptrdiff_t)i);
            continue;
        }
        if (nowMs >= ps.fireAt) {
            if (sPlayers.count(ps.botId) && (sPhase == PHASE_LOBBY || sPlayers[ps.botId].alive)) {
                pushChat(sPlayers[ps.botId].name, ps.text, false, sPlayers[ps.botId].charKey);
            }
            sPendingSpeeches.erase(sPendingSpeeches.begin() + (ptrdiff_t)i);
        } else ++i;
    }
    for (size_t i = 0; i < sPendingVotes.size();) {
        auto& pv = sPendingVotes[i];
        if (pv.gen != sMatchGen || pv.meetGen != sMeetGen || sPhase != PHASE_MEETING || sMeetStage != "voting") {
            sPendingVotes.erase(sPendingVotes.begin() + (ptrdiff_t)i);
            continue;
        }
        if (nowMs >= pv.fireAt) {
            if (sPlayers.count(pv.botId) && sPlayers[pv.botId].alive && !sMeetVotes.count(pv.botId)) {
                auto* sus = pickMostSuspiciousForAi(sPlayers[pv.botId]);
                std::string target = (sus && (rand() % 100) < 65) ? sus->id : "skip";
                castVote(pv.botId, target);
            }
            sPendingVotes.erase(sPendingVotes.begin() + (ptrdiff_t)i);
        } else ++i;
    }

    // 4. Active Mini-Game takes exclusive control
    if (sMiniGame.active) {
        sJoyTouchActive = false; sJoyDx = 0; sJoyDy = 0;
        int res = sMiniGame.update(dt, nowMs, kDown, kHeld, stickL, hasTouch, tapped, touchUp, tx, ty);
        if (res == 1 && sMiniGame.taskIndex >= 0 && sMiniGame.taskIndex < (int)sMyTasks.size()) {
            auto& tk = sMyTasks[sMiniGame.taskIndex];
            tk.done = true;
            auto& me = sPlayers[sMyId];
            if (getRoleDef(me.role).faction == FAC_GOOSE) {
                me.tasksDone++;
                sTasksDone++;
                showToast("[完成任务] " + tk.title);
                sendGdWs("gd_action", "\"sub\":\"task_done\",\"taskId\":\"" + MiniJson::esc(tk.id) + "\"");
                checkVictoryConditions();
            } else {
                showToast("[伪装任务] 已伪装完成: " + tk.title);
            }
        }
        return;
    }

    // 5. Active Modal takes input priority
    if (sModal != MODAL_NONE) {
        sJoyTouchActive = false; sJoyDx = 0; sJoyDy = 0;
        handleModalInput(kDown, tapped, tx, ty, nowMs, outExit);
        return;
    }

    // 6. Phase Transitions (Reveal / Report Banner / Eject / Victory)
    if (sPhase == PHASE_REVEAL) {
        if ((nowMs - sPhaseStartMs > 2800) || ((nowMs - sPhaseStartMs > 750) && ((kDown & HidNpadButton_A) || tapped))) {
            sPhase = PHASE_PLAYING;
            sCam.x = sPlayers[sMyId].x;
            sCam.y = sPlayers[sMyId].y;
        }
        return;
    }
    if (sPhase == PHASE_REPORT_BANNER) {
        if (nowMs - sPhaseStartMs >= 1500) {
            enterMeetingScreen(nowMs);
        }
        return;
    }
    if (sPhase == PHASE_EJECT) {
        if (nowMs - sPhaseStartMs >= 2900) {
            if (!sDodoWinnerId.empty() && sPlayers.count(sDodoWinnerId)) {
                triggerVictory("neutral", "呆呆鸟 胜利", sPlayers[sDodoWinnerId].name + " 成功骗票被放逐！", {sDodoWinnerId});
                return;
            }
            if (checkVictoryConditions()) return;
            sPhase = PHASE_PLAYING;
            sKillCd = std::max(sKillCd, 12.0f);
            int idx = 0;
            for (auto& kv : sPlayers) {
                if (kv.second.alive) {
                    const auto& sp = kManorSpawns[idx++ % 12];
                    kv.second.x = sp.x; kv.second.y = sp.y;
                    kv.second.aiPath.clear();
                }
            }
        }
        return;
    }
    if (sPhase == PHASE_VICTORY) {
        if ((kDown & HidNpadButton_A) || (tapped && hitRect(tx, ty, 490, 616, 300, 56))) {
            sXp += 415;
            if (sXp >= 1000) { sXp -= 1000; sLevel++; }
            // AI NEVER settles coins; only multi-human rooms settle real coins!
            sLastCoinReward = 0;
            if (countRealHumansInGd() > 1) {
                bool iWon = (std::find(sWinnerIds.begin(), sWinnerIds.end(), sMyId) != sWinnerIds.end());
                int stake = std::max(5, gCoinAnte);
                sLastCoinReward = iWon ? stake : -stake;
                applyMyCoinDelta(sLastCoinReward);
            }
            sModal = MODAL_EGG_REWARD;
            playGdSfx(1);
        } else if (kDown & HidNpadButton_B) {
            returnToLobby();
        }
        return;
    }

    // Global Quick Modals during Lobby / Playing / Meeting: [+] Settings, [-] Encyclopedia, [R] Full Map
    if (kDown & HidNpadButton_Plus) {
        sModal = MODAL_SETTINGS; sModalCursor = 0; playGdSfx(0); return;
    }
    if (kDown & HidNpadButton_Minus) {
        sModal = MODAL_ENCYCLOPEDIA; sModalTab = 1; sModalCursor = 0; playGdSfx(0); return;
    }
    if (kDown & HidNpadButton_R) {
        sModal = MODAL_FULL_MAP; playGdSfx(0); return;
    }

    // 7. Meeting Phase Update & Input
    if (sPhase == PHASE_MEETING) {
        float elapsed = (nowMs - sMeetStageStart) * 0.001f;
        if (sMeetStage == "opening" && elapsed >= 4.0f) {
            sMeetStage = "discuss"; sMeetStageStart = nowMs;
        } else if (sMeetStage == "discuss" && elapsed >= 16.0f) {
            sMeetStage = "voting"; sMeetStageStart = nowMs;
            for (const auto& kv : sPlayers) {
                if (kv.second.isBot && kv.second.alive && !sMeetVotes.count(kv.first)) {
                    sPendingVotes.push_back({nowMs + 1800 + (uint32_t)(rand() % 8500), kv.first, sMatchGen, sMeetGen});
                }
            }
        } else if (sMeetStage == "voting" && elapsed >= 24.0f) {
            beginMeetingTally();
        } else if (sMeetStage == "tally" && elapsed >= 3.6f) {
            resolveMeetingVotes(nowMs);
            return;
        }

        std::vector<std::string> pids;
        for (const auto& kv : sPlayers) pids.push_back(kv.first);
        int nP = (int)pids.size();
        if (nP > 0) {
            sMeetCursor = ((sMeetCursor % nP) + nP) % nP;
            if (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft))   sMeetCursor = (sMeetCursor + nP - 1) % nP;
            if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) sMeetCursor = (sMeetCursor + 1) % nP;
            if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp))       sMeetCursor = ((sMeetCursor - 3) % nP + nP) % nP;
            if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown))   sMeetCursor = (sMeetCursor + 3) % nP;
        }

        auto& me = sPlayers[sMyId];
        bool canVote = (sMeetStage == "voting" && me.alive && !sMeetVotes.count(sMyId) && me.role != "falcon");
        bool isAssassin = (me.alive && me.role == "assassin" && me.assassinShots > 0 && (sMeetStage == "discuss" || sMeetStage == "voting"));

        if (kDown & HidNpadButton_Y) openChatSwkbdAndSend();
        if (kDown & HidNpadButton_L && canVote) castVote(sMyId, "skip");
        if ((kDown & HidNpadButton_X) && isAssassin && sMeetCursor < nP) {
            std::string tid = pids[sMeetCursor];
            if (tid != sMyId && sPlayers[tid].alive) {
                sAssassinTargetId = tid; sModal = MODAL_ASSASSIN; sModalCursor = 0; playGdSfx(0);
            }
        }
        if ((kDown & HidNpadButton_A) && canVote && sMeetCursor < nP) {
            std::string tid = pids[sMeetCursor];
            if (sPlayers[tid].alive) {
                if (sMeetSelectedId == tid) castVote(sMyId, tid);
                else { sMeetSelectedId = tid; playGdSfx(0); }
            }
        }
        if (kDown & HidNpadButton_B) sMeetSelectedId.clear();

        if (tapped) {
            // Top bar buttons: Skip, Map, Guide, Settings
            if (canVote && hitRect(tx, ty, 824, 18, 128, 44)) castVote(sMyId, "skip");
            if (hitRect(tx, ty, 968, 18, 86, 44)) { sModal = MODAL_FULL_MAP; playGdSfx(0); return; }
            if (hitRect(tx, ty, 1064, 18, 86, 44)) { sModal = MODAL_ENCYCLOPEDIA; sModalTab = 1; playGdSfx(0); return; }
            if (hitRect(tx, ty, 1160, 18, 96, 44)) { sModal = MODAL_SETTINGS; playGdSfx(0); return; }

            // Left 3-column player vote cards
            for (int i = 0; i < nP; ++i) {
                int col = i % 3, row = i / 3;
                int cx = 24 + col * 246, cy = 92 + row * 124;
                if (hitRect(tx, ty, cx, cy, 234, 112)) {
                    sMeetCursor = i;
                    std::string tid = pids[i];
                    if (sPlayers[tid].alive) {
                        if (isAssassin && tid != sMyId && hitRect(tx, ty, cx + 178, cy + 68, 48, 36)) {
                            sAssassinTargetId = tid; sModal = MODAL_ASSASSIN; sModalCursor = 0; playGdSfx(0);
                        } else if (canVote) {
                            if (sMeetSelectedId == tid) castVote(sMyId, tid);
                            else { sMeetSelectedId = tid; playGdSfx(0); }
                        }
                    }
                    break;
                }
            }
            // Right column chat: swkbd input bar + 4 quick phrase buttons
            if (hitRect(tx, ty, 782, 650, 474, 48)) openChatSwkbdAndSend();
            static const char* kQuickPhrases[4] = {
                "我一直在认真做任务，大家先报位置！",
                "目前线索还不够实锤，建议先跳过。",
                "谁刚才在案发现场附近？快说下动线！",
                "我是好人阵营，下轮大家可以和我抱团走。"
            };
            for (int q = 0; q < 4; ++q) {
                int qx = 782 + (q % 2) * 240, qy = 562 + (q / 2) * 40;
                if (hitRect(tx, ty, qx, qy, 232, 34)) sendQuickChat(kQuickPhrases[q]);
            }
        }
        return;
    }

    // 8. Lobby & Playing Phase: Adaptive Floating Touch Joystick + Joy-Con Movement
    bool isLobby = (sPhase == PHASE_LOBBY);
    auto& me = sPlayers[sMyId];

    // Update Touch Joystick (Bottom-Left Zone x < 460, y > 260)
    if (sJoyTouchActive) {
        bool stillDown = false;
        for (int i = 0; i < (int)touchState.count; ++i) {
            if ((int32_t)touchState.touches[i].finger_id == sJoyFingerId) {
                stillDown = true;
                float dx = (float)touchState.touches[i].x - sJoyOriginX;
                float dy = (float)touchState.touches[i].y - sJoyOriginY;
                float dist = std::hypot(dx, dy);
                float maxR = 54.0f;
                if (dist > maxR) { dx = dx / dist * maxR; dy = dy / dist * maxR; }
                sJoyDx = (dist > 6.0f) ? (dx / maxR) : 0.0f;
                sJoyDy = (dist > 6.0f) ? (dy / maxR) : 0.0f;
                break;
            }
        }
        if (!stillDown) { sJoyTouchActive = false; sJoyFingerId = -1; sJoyDx = 0; sJoyDy = 0; }
    } else {
        for (int i = 0; i < (int)touchState.count; ++i) {
            float fx = (float)touchState.touches[i].x, fy = (float)touchState.touches[i].y;
            if (fx < 440.0f && fy > 280.0f) {
                sJoyTouchActive = true;
                sJoyFingerId = (int32_t)touchState.touches[i].finger_id;
                if (sFloatingJoy) {
                    sJoyOriginX = std::max(108.0f, std::min(360.0f, fx));
                    sJoyOriginY = std::max(360.0f, std::min(620.0f, fy));
                } else {
                    sJoyOriginX = 165.0f; sJoyOriginY = 565.0f;
                }
                sJoyDx = 0; sJoyDy = 0;
                break;
            }
        }
    }

    float mx = sJoyDx, my = sJoyDy;
    if (std::abs(stickL.x) > 4500) mx = stickL.x / 32767.0f;
    if (std::abs(stickL.y) > 4500) my = -stickL.y / 32767.0f;
    if (kHeld & HidNpadButton_Left)  mx = -1.0f;
    if (kHeld & HidNpadButton_Right) mx =  1.0f;
    if (kHeld & HidNpadButton_Up)    my = -1.0f;
    if (kHeld & HidNpadButton_Down)  my =  1.0f;
    float mag = std::hypot(mx, my);
    if (mag > 1.0f) { mx /= mag; my /= mag; }

    if (me.hiddenIn.empty() && me.swallowedBy.empty() && mag > 0.05f) {
        float spd = (!me.alive || sAstralActive) ? 235.0f : (isLobby ? 196.0f : 204.0f);
        me.vx = mx * spd; me.vy = my * spd;
        sLookAngle = std::atan2(my, mx);
        moveEntity(me, me.vx * dt, me.vy * dt, isLobby, nowMs);
    } else {
        me.vx = 0; me.vy = 0;
    }

    // Broadcast position at ~12Hz when connected
    if (nowConn && nowMs - sLastPosSendMs > 85) {
        sLastPosSendMs = nowMs;
        char posBuf[180];
        std::snprintf(posBuf, sizeof(posBuf), "\"x\":%.0f,\"y\":%.0f,\"dir\":%d,\"vx\":%.0f,\"vy\":%.0f,\"hiddenIn\":\"%s\"",
                      me.x, me.y, me.dir, me.vx, me.vy, MiniJson::esc(me.hiddenIn).c_str());
        sendGdWs("gd_pos", posBuf);
    }

    // Lobby-specific interactions
    if (isLobby) {
        // Walk into Wardrobe Zone auto-opens Wardrobe Modal!
        if (me.x > kLobbyWardrobeZone.x && me.x < kLobbyWardrobeZone.x + kLobbyWardrobeZone.w &&
            me.y > kLobbyWardrobeZone.y && me.y < kLobbyWardrobeZone.y + kLobbyWardrobeZone.h) {
            if (!sInWardrobeZone) { sInWardrobeZone = true; sModal = MODAL_WARDROBE; playGdSfx(0); return; }
        } else {
            sInWardrobeZone = false;
        }

        if (kDown & HidNpadButton_Y) { sModal = MODAL_WARDROBE; playGdSfx(0); return; }
        if (kDown & HidNpadButton_X) { sModal = MODAL_MULTIPLAYER; playGdSfx(0); return; }
        if (kDown & HidNpadButton_L) { sModal = MODAL_ROOM_RULES; sModalCursor = 0; playGdSfx(0); return; }
        if (kDown & HidNpadButton_A) {
            playGdSfx(0);
            if (!sMyReady) {
                sMyReady = true; me.ready = true;
                sendGdWs("gd_hello", "\"name\":\"" + MiniJson::esc(sMyName) + "\",\"charKey\":\"" + MiniJson::esc(sMyChar) +
                                     "\",\"swatch\":\"" + MiniJson::esc(sMySwatchHex) + "\",\"ready\":true,\"plat\":\"switch\"");
                showToast("已准备！再按 [A] 或点击「准备！开始」立即发车！");
            } else {
                startMatch();
                return;
            }
        }
        int uiX = rightTap ? rtx : (tapped ? tx : -1);
        int uiY = rightTap ? rty : (tapped ? ty : -1);
        if (uiX >= 0) {
            if (hitRect(uiX, uiY, 20, 16, 220, 44)) { sHideCode = !sHideCode; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 254, 16, 200, 44)) { sModal = MODAL_MULTIPLAYER; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 816, 16, 102, 44)) { sModal = MODAL_WARDROBE; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 926, 16, 102, 44)) { sModal = MODAL_ROOM_RULES; sModalCursor = 0; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 1036, 16, 102, 44)) { sModal = MODAL_ENCYCLOPEDIA; sModalTab = 1; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 1146, 16, 114, 44)) { sModal = MODAL_SETTINGS; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 1130, 560, 128, 52)) { sModal = MODAL_FLOAT_CHAT; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 510, 628, 260, 68)) {
                playGdSfx(0);
                if (!sMyReady) { sMyReady = true; me.ready = true; showToast("已准备！再次点击开始对局！"); }
                else { startMatch(); return; }
            }
        }
    } else {
        // Playing Phase Cooldowns & Timers
        sKillCd = std::max(0.0f, sKillCd - dt);
        sSkillCd = std::max(0.0f, sSkillCd - dt);
        sSabCd = std::max(0.0f, sSabCd - dt);

        if (sCanadianAutoReportAt > 0 && nowMs >= sCanadianAutoReportAt && sCanadianMatchGen == sMatchGen) {
            sCanadianAutoReportAt = 0;
            if (sPlayers.count(sCanadianKillerId) && sPlayers[sCanadianKillerId].alive) {
                startMeeting(sCanadianKillerId, "发现了加拿大鹅 " + sCanadianVictimName + " 的尸体（自动报警）", true);
                return;
            }
        }

        if (sAstralActive && nowMs > sAstralEndMs) {
            sAstralActive = false; me.x = sAstralBodyX; me.y = sAstralBodyY;
            showToast("灵魂已回归本体！");
        }
        if (sSabType == "doors" && nowMs > sSabEndMs) {
            sSabType.clear(); sSabCooldownUntil = nowMs + 18000;
        }
        if (sSabType == "fire" && nowMs > sSabEndMs) {
            triggerVictory("duck", "鸭子 胜利", "宅邸火灾未能及时扑灭，鸭子破坏获胜！", collectFactionIds(FAC_DUCK));
            return;
        }

        // Professional Killer hidden corpse auto-report when Goose steps on it
        if (me.alive && getRoleDef(me.role).faction == FAC_GOOSE) {
            for (const auto& b : sBodies) {
                if (b.hiddenToGeese && std::hypot(me.x - b.x, me.y - b.y) < 50.0f) {
                    startMeeting(sMyId, "踩到了专业杀手留下的 " + b.name + " 的尸体（自动报警）！", true);
                    return;
                }
            }
        }

        // Bomb pass & detonate
        for (auto& kv : sPlayers) {
            if (sPhase != PHASE_PLAYING) break;
            auto& bp = kv.second;
            if (!bp.alive || bp.bombUntil == 0) continue;
            if (nowMs >= bp.bombUntil) {
                bp.bombUntil = 0;
                GdPlayer& planter = sPlayers.count(bp.bombPlanter) ? sPlayers[bp.bombPlanter] : bp;
                executeKill(planter, bp, true, true);
                showToast("[炸弹引爆] 定时炸弹在 " + bp.name + " 身上引爆了！");
                if (sPhase != PHASE_PLAYING) break;
            } else {
                for (auto& okv : sPlayers) {
                    auto& op = okv.second;
                    if (op.id != bp.id && op.alive && op.swallowedBy.empty() && op.id != bp.bombPlanter && std::hypot(op.x - bp.x, op.y - bp.y) < 42.0f) {
                        op.bombUntil = bp.bombUntil; op.bombPlanter = bp.bombPlanter;
                        bp.bombUntil = 0;
                        if (op.id == sMyId) showToast("[炸弹警报] " + bp.name + " 把定时炸弹传给了你！快传给别人！");
                        break;
                    }
                }
            }
        }

        // Joy-Con Action Buttons
        if (me.alive) {
            if (kDown & HidNpadButton_A) doActionUse();
            if (kDown & HidNpadButton_X) doActionSkill();
            if (kDown & HidNpadButton_Y) doActionReport();
            if (kDown & HidNpadButton_L) doActionSabOrVent();
        } else {
            if (kDown & HidNpadButton_X) {
                sSpectateMode = !sSpectateMode;
                if (sSpectateMode) cycleSpectateTarget(); else sSpectateTargetId.clear();
            }
            if ((kDown & HidNpadButton_Y) && sSpectateMode) cycleSpectateTarget();
        }

        // Right-side Touch Buttons (supports simultaneous multi-touch with Left Floating Joystick!)
        int uiX = rightTap ? rtx : (tapped ? tx : -1);
        int uiY = rightTap ? rty : (tapped ? ty : -1);
        if (uiX >= 0) {
            // Top-right minimap -> Full Map
            if (hitRect(uiX, uiY, 1086, 14, 178, 132)) { sModal = MODAL_FULL_MAP; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 976, 16, 98, 38)) { sModal = MODAL_SETTINGS; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 976, 62, 98, 38)) { sModal = MODAL_ENCYCLOPEDIA; sModalTab = 1; playGdSfx(0); }
            else if (hitRect(uiX, uiY, 976, 108, 98, 38)) { sModal = MODAL_FLOAT_CHAT; playGdSfx(0); }
            else if (me.alive) {
                // Bottom-Right GGD Arc Action Buttons
                if (std::hypot((float)(uiX - 1185), (float)(uiY - 615)) < 62.0f) doActionUse();
                else if (std::hypot((float)(uiX - 1060), (float)(uiY - 635)) < 56.0f) doActionSkill();
                else if (std::hypot((float)(uiX - 1175), (float)(uiY - 486)) < 54.0f) doActionReport();
                else if (std::hypot((float)(uiX - 1052), (float)(uiY - 512)) < 50.0f) doActionSabOrVent();
            } else {
                if (std::hypot((float)(uiX - 1185), (float)(uiY - 615)) < 60.0f) {
                    sSpectateMode = !sSpectateMode;
                    if (sSpectateMode) cycleSpectateTarget(); else sSpectateTargetId.clear();
                } else if (sSpectateMode && std::hypot((float)(uiX - 1060), (float)(uiY - 615)) < 56.0f) {
                    cycleSpectateTarget();
                }
            }
        }
    }

    // 9. Update AI Bots & Study Papers
    for (auto& kv : sPlayers) {
        if ((isLobby && sPhase != PHASE_LOBBY) || (!isLobby && sPhase != PHASE_PLAYING)) break;
        if (kv.second.isBot) updateBotAI(kv.second, dt, nowMs, isLobby);
    }
    if (!isLobby) {
        for (int i = 0; i < 14; ++i) {
            sStudyPapers[i].x += sStudyPapers[i].vx * dt;
            sStudyPapers[i].y += sStudyPapers[i].vy * dt;
            if (sStudyPapers[i].x < 1595 || sStudyPapers[i].x > 1945) sStudyPapers[i].vx *= -1.0f;
            if (sStudyPapers[i].y < 185  || sStudyPapers[i].y > 520)  sStudyPapers[i].vy *= -1.0f;
        }
    }

    // 10. Smooth Camera Follow
    const GdPlayer* camT = &me;
    if (!me.alive && sSpectateMode && sPlayers.count(sSpectateTargetId)) camT = &sPlayers[sSpectateTargetId];
    sCam.x += (camT->x - sCam.x) * std::min(1.0f, dt * 10.0f);
    sCam.y += (camT->y - sCam.y) * std::min(1.0f, dt * 10.0f);
    sCam.zoom = isLobby ? 1.08f : 1.04f;
}

// ── Draw Character & Corpse Entities (Authentic PSP 3D Atlas!) ──
inline void drawCharacterEntity(const GdPlayer& p, float timeSec, bool isLocal) {
    if (!p.hiddenIn.empty() || !p.swallowedBy.empty()) return;
    uint32_t now = SDL_GetTicks();
    const auto& me = sPlayers[sMyId];
    if (p.invisUntil > now && !isLocal && getRoleDef(me.role).faction != FAC_DUCK) return;

    std::string showChar = (p.morphUntil > now && !p.morphChar.empty()) ? p.morphChar : p.charKey;
    std::string showName = (p.morphUntil > now && !p.morphName.empty()) ? p.morphName : p.name;

    float sx = sCam.sx(p.x), sy = sCam.sy(p.y), z = sCam.zoom;
    if (sx < -120 || sx > 1400 || sy < -120 || sy > 840) return;

    bool isGhost = !p.alive || (isLocal && sAstralActive);
    bool moving = std::hypot(p.vx, p.vy) > 12.0f;
    float floatY = isGhost ? (std::sin(timeSec * 4.0f + p.x * 0.02f) * 5.0f - 6.0f)
                           : (moving ? (std::fabs(std::sin(p.animPhase * 1.15f)) * -4.5f) : 0.0f);

    // Shadow & Swatch Foot Ring
    fillEllipse((int)sx, (int)(sy + 3 * z), (int)(22 * z), (int)(8 * z), {0, 0, 0, isGhost ? (Uint8)45 : (Uint8)92});
    strokeEllipse((int)sx, (int)(sy + 2 * z), (int)(19 * z), (int)(6.5f * z), p.swatchCol, 2);

    // Select exact PSP 3D Atlas Cell (0:idle, 1..6:walkR, 7..12:walkL, 15:ghost)
    int col = 0;
    if (isGhost) {
        col = 15;
    } else if (moving) {
        int f = ((int)std::floor(p.animPhase)) % 6;
        if (f < 0) f += 6;
        col = (p.dir >= 0) ? (1 + f) : (7 + f);
    }
    Uint8 alpha = isGhost ? 155 : ((p.invisUntil > now) ? 85 : 255);
    int sz = (int)(94.0f * z);
    drawPspCell(findCharIndex(showChar), col, (int)(sx - sz * 0.5f), (int)(sy - sz + (10.0f + floatY) * z), sz, sz, alpha);

    // Bomb warning badge over head
    if (p.bombUntil > now) {
        int bx = (int)sx, by = (int)(sy - sz - 10 * z);
        fillCircle(bx, by, 13, {239, 68, 68, 255});
        strokeCircle(bx, by, 13, {254, 240, 138, 255}, 2);
        drawCachedText(gFontSmall, 0, "爆", bx, by - 10, {255, 255, 255, 255}, true, false);
    }

    // Crisp Floating Nameplate
    SDL_Color nameCol = {255, 255, 255, 255};
    if (sPhase == PHASE_PLAYING && getRoleDef(me.role).faction == FAC_DUCK && getRoleDef(p.role).faction == FAC_DUCK) {
        nameCol = {248, 113, 113, 255};
    } else if (sPhase == PHASE_LOBBY && p.ready) {
        nameCol = {134, 239, 172, 255};
    }
    std::string label = (sPhase == PHASE_LOBBY && p.ready ? "[就绪] " : "") + showName;
    drawOutlinedText(gFontSmall, 0, label, (int)sx, (int)(sy - sz - 8 * z + floatY * z), nameCol, {0, 0, 0, 235}, true);
}

inline void drawCorpseEntity(const GdCorpse& b) {
    float sx = sCam.sx(b.x), sy = sCam.sy(b.y), z = sCam.zoom;
    if (sx < -100 || sx > 1380 || sy < -100 || sy > 820) return;
    fillEllipse((int)sx, (int)(sy + 4 * z), (int)(30 * z), (int)(14 * z), {185, 28, 28, 214});
    int sz = (int)(86.0f * z);
    drawPspCell(findCharIndex(b.charKey), 13, (int)(sx - sz * 0.5f), (int)(sy - sz * 0.55f), sz, sz, 255);
    drawOutlinedText(gFontSmall, 0, b.name, (int)sx, (int)(sy + 18 * z), {254, 202, 202, 255}, {0, 0, 0, 235}, true);
}

// ── Draw Modals (4-Tab Encyclopedia, Full Map, Wardrobe, Rules, Multiplayer, Settings, Sabotage, Assassin, Chat, Egg) ──
inline void renderActiveModal(float timeSec) {
    if (sModal == MODAL_NONE) return;
    fillRectF(0, 0, 1280, 720, {6, 4, 16, 188});

    auto drawModalFrame = [&](int x, int y, int w, int h, const std::string& title) {
        drawRoundedRectFill(x, y, w, h, 18, {48, 36, 84, 252});
        drawRoundedRectOutline(x, y, w, h, 18, {167, 139, 250, 255}, 3);
        drawCachedText(gFontLarge, 2, title, x + 26, y + 14, {254, 240, 138, 255}, false, false);
        drawRoundedRectFill(x + w - 66, y + 12, 50, 38, 9, {220, 38, 38, 255});
        drawCrossIcon(x + w - 41, y + 31, 9, {255, 255, 255, 255}, 3);
    };

    if (sModal == MODAL_ENCYCLOPEDIA) {
        drawModalFrame(200, 50, 880, 620, "鹅鸭杀 · 规则与全 23 职业图鉴   [L/R] 切标签  [B] 关闭");
        static const char* kTabs[4] = {"模式规则", "全 23 职业", "破坏行动", "宅邸机制"};
        for (int i = 0; i < 4; ++i) {
            bool act = (sModalTab == i);
            drawRoundedRectFill(232 + i * 204, 118, 194, 40, 10, act ? SDL_Color{250, 204, 21, 255} : SDL_Color{68, 52, 112, 255});
            drawCachedText(gFontMed, 1, kTabs[i], 232 + i * 204 + 97, 126, act ? SDL_Color{24, 20, 18, 255} : SDL_Color{240, 244, 248, 255}, true, false);
        }
        if (sModalTab == 0) {
            drawRoundedRectFill(236, 182, 808, 440, 14, {34, 26, 62, 255});
            drawRoundedRectOutline(236, 182, 808, 440, 14, {139, 126, 200, 255}, 2);
            drawCachedText(gFontLarge, 2, "放课后茶会宅邸 · 经典版 (" + std::to_string(sPlayers.size()) + "/16)", 640, 212, {254, 240, 138, 255}, true, false);
            drawCachedText(gFontMed, 1, "鹅阵营: 完成宅邸全部互动任务，或在会议中查明并投票放逐所有鸭子与中立杀手！", 268, 272, {226, 232, 240, 255});
            drawCachedText(gFontMed, 1, "鸭子阵营: 伪装任务、发动灯光/火灾/门禁破坏、钻入盔甲与穿行镜伏击好人！", 268, 316, {252, 165, 165, 255});
            drawCachedText(gFontMed, 1, "中立阵营: 呆呆鸟骗票、秃鹫吃 2 具尸体、猎鹰/鹈鹕存活至最后、鸽子全场感染！", 268, 360, {253, 224, 71, 255});
            drawCachedText(gFontMed, 1, "当前配置: 鸭子 " + std::to_string(sRuleDuckCount) + " | 中立 " + std::to_string(sRuleNeutralCount) + " | 每人任务 " + std::to_string(sRuleTasksPerPlayer) + " 项", 268, 424, {134, 239, 172, 255});
            drawCachedText(gFontSmall, 0, "Switch 键位: [左摇杆]移动  [A]使用/互动  [X]击杀/技能  [Y]报警/软键盘  [L]破坏/暗道  [R]大地图  [+]设置  [-]图鉴", 640, 560, {203, 213, 225, 255}, true, false);
        } else if (sModalTab == 1) {
            for (int r = 0; r < kRoleCount; ++r) {
                int col = r % 6, row = r / 6;
                int rx = 238 + col * 134, ry = 176 + row * 82;
                bool sel = (sModalCursor == r);
                drawRoundedRectFill(rx, ry, 124, 74, 10, sel ? SDL_Color{82, 62, 138, 255} : SDL_Color{34, 26, 62, 255});
                drawRoundedRectOutline(rx, ry, 124, 74, 10, sel ? SDL_Color{250, 204, 21, 255} : kRoles[r].color, sel ? 3 : 1);
                fillCircle(rx + 62, ry + 26, 17, {kRoles[r].color.r, kRoles[r].color.g, kRoles[r].color.b, 65});
                strokeCircle(rx + 62, ry + 26, 17, kRoles[r].color, 2);
                drawCachedText(gFontSmall, 0, kRoles[r].tag, rx + 62, ry + 16, kRoles[r].color, true, false);
                drawCachedText(gFontSmall, 0, kRoles[r].name, rx + 62, ry + 48, {245, 245, 250, 255}, true, false);
            }
            const auto& sr = kRoles[std::max(0, std::min(kRoleCount - 1, sModalCursor))];
            std::string facStr = (sr.faction == FAC_GOOSE) ? "鹅阵营" : (sr.faction == FAC_DUCK ? "鸭子阵营" : "中立阵营");
            drawRoundedRectFill(236, 516, 808, 128, 12, {28, 20, 52, 255});
            drawRoundedRectOutline(236, 516, 808, 128, 12, sr.color, 2);
            drawCachedText(gFontMed, 1, std::string("[") + sr.tag + "] " + sr.name + "  (" + facStr + ")", 256, 530, sr.color);
            drawCachedText(gFontSmall, 0, sr.desc, 256, 574, {235, 240, 248, 255});
        } else if (sModalTab == 2) {
            for (int i = 0; i < 3; ++i) {
                int iy = 186 + i * 146;
                drawRoundedRectFill(236, iy, 808, 128, 12, {34, 26, 62, 255});
                drawRoundedRectOutline(236, iy, 808, 128, 12, {239, 68, 68, 255}, 2);
                fillCircle(286, iy + 64, 28, {239, 68, 68, 70});
                strokeCircle(286, iy + 64, 28, {248, 113, 113, 255}, 2);
                drawCachedText(gFontLarge, 2, kSabotageInfo[i].tag, 286, iy + 48, {254, 202, 202, 255}, true, false);
                drawCachedText(gFontMed, 1, kSabotageInfo[i].name, 336, iy + 26, {252, 165, 165, 255});
                drawCachedText(gFontSmall, 0, kSabotageInfo[i].desc, 336, iy + 66, {226, 232, 240, 255});
            }
        } else {
            for (int i = 0; i < 3; ++i) {
                int iy = 186 + i * 146;
                drawRoundedRectFill(236, iy, 808, 128, 12, {34, 26, 62, 255});
                drawRoundedRectOutline(236, iy, 808, 128, 12, {168, 85, 247, 255}, 2);
                fillCircle(286, iy + 64, 28, {168, 85, 247, 70});
                strokeCircle(286, iy + 64, 28, {196, 181, 253, 255}, 2);
                drawCachedText(gFontLarge, 2, kMechanicsInfo[i].tag, 286, iy + 48, {233, 213, 255, 255}, true, false);
                drawCachedText(gFontMed, 1, kMechanicsInfo[i].name, 336, iy + 26, {196, 181, 253, 255});
                drawCachedText(gFontSmall, 0, kMechanicsInfo[i].desc, 336, iy + 66, {226, 232, 240, 255});
            }
        }
    } else if (sModal == MODAL_FULL_MAP) {
        drawModalFrame(190, 50, 900, 620, "鹅鸭杀宅邸上层全图 (Mallard Manor · 13 区)   [R/B] 关闭");
        std::vector<MapTaskPin> pins;
        for (const auto& t : sMyTasks) pins.push_back({t.x, t.y, t.done});
        std::vector<Vec2> sabs;
        if (sSabType == "lights") sabs.push_back({kSabLights.x, kSabLights.y});
        if (sSabType == "fire") {
            if (!sSabFireA) sabs.push_back({kSabFireA.x, kSabFireA.y});
            if (!sSabFireB) sabs.push_back({kSabFireB.x, kSabFireB.y});
        }
        const auto& me = sPlayers[sMyId];
        bool showEng = (me.role == "engineer" && sEngPingUntil > SDL_GetTicks());
        drawManorMap(214, 114, 852, 530, true, me.x, me.y, pins, sabs, showEng, sEngPingX, sEngPingY, timeSec);
    } else if (sModal == MODAL_WARDROBE) {
        drawModalFrame(216, 62, 848, 596, "轻音 PSP 3D 角色与 12 色光环衣柜   [Y] 改昵称  [A] 确认");
        // Preview box
        drawRoundedRectFill(244, 134, 200, 218, 14, {34, 26, 62, 255});
        drawRoundedRectOutline(244, 134, 200, 218, 14, parseHexColor(sMySwatchHex), 3);
        drawPspCell(findCharIndex(sMyChar), 0, 272, 148, 144, 144, 255);
        drawCachedText(gFontMed, 1, sMyName, 344, 298, parseHexColor(sMySwatchHex), true, false);
        drawCachedText(gFontSmall, 0, getCharDef(sMyChar).name, 344, 324, {226, 232, 240, 255}, true, false);

        // Nickname & Swatches
        drawCachedText(gFontSmall, 0, "当前昵称 (按 [Y] 或点击打开软键盘):", 470, 140, {254, 240, 138, 255});
        drawRoundedRectFill(470, 168, 340, 42, 10, {24, 18, 44, 255});
        drawRoundedRectOutline(470, 168, 340, 42, 10, {148, 163, 184, 255}, 2);
        drawCachedText(gFontMed, 1, sMyName, 486, 177, {255, 255, 255, 255});

        drawCachedText(gFontSmall, 0, "光环配色 ([L/R] 切换或触屏点击 12 色):", 470, 220, {254, 240, 138, 255});
        for (int i = 0; i < kSwatchCount; ++i) {
            int sx = 470 + (i % 6) * 84, sy = 246 + (i / 6) * 44;
            bool act = (sMySwatchHex == kSwatches[i].hex);
            drawRoundedRectFill(sx, sy, 72, 34, 8, kSwatches[i].col);
            drawRoundedRectOutline(sx, sy, 72, 34, 8, act ? SDL_Color{255, 255, 255, 255} : SDL_Color{22, 16, 38, 255}, act ? 3 : 2);
            drawCachedText(gFontSmall, 0, kSwatches[i].name, sx + 36, sy + 7, {15, 15, 20, 255}, true, false);
        }

        // 8 PSP 3D K-ON! Characters Grid
        drawCachedText(gFontSmall, 0, "选择轻音少女角色 ([左右] 切换，全 8 位真实 PSP 3D 模型):", 244, 354, {254, 240, 138, 255});
        for (int i = 0; i < kCharCount; ++i) {
            int cx = 242 + (i % 4) * 202, cy = 380 + (i / 4) * 108;
            bool sel = (sMyChar == kGdChars[i].key);
            drawRoundedRectFill(cx, cy, 190, 96, 12, sel ? SDL_Color{250, 204, 21, 255} : SDL_Color{34, 26, 62, 255});
            drawRoundedRectOutline(cx, cy, 190, 96, 12, sel ? SDL_Color{255, 255, 255, 255} : kGdChars[i].color, sel ? 3 : 2);
            drawPspCell(i, 14, cx + 8, cy + 12, 72, 72, 255);
            drawCachedText(gFontMed, 1, kGdChars[i].name, cx + 88, cy + 26, sel ? SDL_Color{24, 20, 16, 255} : SDL_Color{255, 255, 255, 255});
            drawCachedText(gFontSmall, 0, kGdChars[i].shortName, cx + 88, cy + 56, sel ? SDL_Color{60, 45, 20, 255} : kGdChars[i].color);
        }
        drawCachedText(gFontSmall, 0, getCharDef(sMyChar).bio, 640, 616, {203, 213, 225, 255}, true, false);
    } else if (sModal == MODAL_ROOM_RULES) {
        drawModalFrame(280, 112, 720, 496, "经典版对局规则设置   [上下] 选行  [A/右] 调整");
        static const int kPCounts[4] = {6, 8, 10, 12};
        auto rowBox = [&](int idx, int y, const char* lbl) {
            drawRoundedRectFill(316, y, 648, 66, 12, (sModalCursor == idx) ? SDL_Color{70, 54, 122, 255} : SDL_Color{34, 26, 62, 255});
            drawRoundedRectOutline(316, y, 648, 66, 12, (sModalCursor == idx) ? SDL_Color{250, 204, 21, 255} : SDL_Color{100, 88, 150, 255}, 2);
            drawCachedText(gFontMed, 1, lbl, 336, y + 20, {245, 245, 250, 255});
        };
        rowBox(0, 212, "总玩家人数 (含 AI 补位)");
        for (int i = 0; i < 4; ++i) {
            bool act = (sRuleTargetPlayers == kPCounts[i]);
            drawRoundedRectFill(610 + i * 86, 224, 76, 42, 9, act ? SDL_Color{250, 204, 21, 255} : SDL_Color{51, 65, 85, 255});
            drawCachedText(gFontMed, 1, std::to_string(kPCounts[i]) + "人", 648 + i * 86, 232, act ? SDL_Color{20, 16, 12, 255} : SDL_Color{255, 255, 255, 255}, true, false);
        }
        rowBox(1, 292, "鸭子阵营数量");
        for (int i = 1; i <= 3; ++i) {
            bool act = (sRuleDuckCount == i);
            drawRoundedRectFill(610 + (i - 1) * 96, 304, 84, 42, 9, act ? SDL_Color{239, 68, 68, 255} : SDL_Color{51, 65, 85, 255});
            drawCachedText(gFontMed, 1, std::to_string(i) + " 鸭", 652 + (i - 1) * 96, 312, {255, 255, 255, 255}, true, false);
        }
        rowBox(2, 372, "中立职业数量");
        for (int i = 0; i <= 2; ++i) {
            bool act = (sRuleNeutralCount == i);
            drawRoundedRectFill(610 + i * 96, 384, 84, 42, 9, act ? SDL_Color{250, 204, 21, 255} : SDL_Color{51, 65, 85, 255});
            drawCachedText(gFontMed, 1, std::to_string(i) + " 中立", 652 + i * 96, 392, act ? SDL_Color{20, 16, 12, 255} : SDL_Color{255, 255, 255, 255}, true, false);
        }
        drawRoundedRectFill(520, 520, 240, 48, 12, {34, 197, 94, 255});
        drawCachedText(gFontMed, 1, "保存并返回 [B]", 640, 532, {12, 24, 16, 255}, true, false);
    } else if (sModal == MODAL_MULTIPLAYER) {
        drawModalFrame(216, 62, 848, 596, "四端跨平台联机 (iOS / Android / iOS6 / Switch)   [L/R] 切模式");
        bool onl = (sNetMode == "online");
        drawRoundedRectFill(244, 134, 388, 44, 10, onl ? SDL_Color{250, 204, 21, 255} : SDL_Color{51, 65, 85, 255});
        drawCachedText(gFontMed, 1, "在线跨端房 (azusa.online)", 438, 144, onl ? SDL_Color{20, 16, 12, 255} : SDL_Color{240, 244, 248, 255}, true, false);
        drawRoundedRectFill(648, 134, 388, 44, 10, !onl ? SDL_Color{250, 204, 21, 255} : SDL_Color{51, 65, 85, 255});
        drawCachedText(gFontMed, 1, "面对面局域网直连 (ws://IP:端口)", 842, 144, !onl ? SDL_Color{20, 16, 12, 255} : SDL_Color{240, 244, 248, 255}, true, false);

        drawRoundedRectFill(244, 198, 480, 48, 10, {24, 18, 44, 255});
        drawRoundedRectOutline(244, 198, 480, 48, 10, {148, 163, 184, 255}, 2);
        std::string fieldVal = onl ? ("房号: #" + sRoomNum + "  (按 [Y] 或点此修改)") : ("局域网: " + sLanUrl + "  ([Y]修改)");
        drawCachedText(gFontSmall, 0, fieldVal, 260, 212, {254, 240, 138, 255});

        drawRoundedRectFill(742, 198, 160, 48, 10, {34, 197, 94, 255});
        drawCachedText(gFontMed, 1, "连接 [A]", 822, 210, {12, 24, 16, 255}, true, false);
        drawRoundedRectFill(914, 198, 122, 48, 10, {220, 38, 38, 255});
        drawCachedText(gFontMed, 1, "断开 [X]", 975, 210, {255, 255, 255, 255}, true, false);

        std::string stStr = sGdWs.isConnected() ? ("连接状态: 已连接 (" + gdWireRoomCode() + ")") : "连接状态: 离线单机 (可随时直接与 AI 开局)";
        drawCachedText(gFontSmall, 0, stStr, 244, 262, sGdWs.isConnected() ? SDL_Color{74, 222, 128, 255} : SDL_Color{203, 213, 225, 255});

        // Player Roster
        drawCachedText(gFontSmall, 0, "当前房间玩家 (" + std::to_string(sPlayers.size()) + "/16):", 244, 294, {254, 240, 138, 255});
        int idx = 0;
        for (const auto& kv : sPlayers) {
            if (idx >= 12) break;
            int px = 244 + (idx % 2) * 402, py = 324 + (idx / 2) * 52;
            drawRoundedRectFill(px, py, 390, 44, 10, {34, 26, 62, 255});
            drawPspCell(findCharIndex(kv.second.charKey), 14, px + 6, py + 4, 36, 36, 255);
            std::string coinTag = kv.second.isBot ? " [AI · 1000金币]" : (" [真人 · " + std::to_string(kv.first == sMyId ? myCurrentCoins() : 1000) + "金币]");
            drawCachedText(gFontSmall, 0, kv.second.name + coinTag, px + 50, py + 12, {255, 255, 255, 255});
            drawCachedText(gFontSmall, 0, kv.second.ready ? "已准备" : "等待中", px + 376, py + 12, kv.second.ready ? SDL_Color{74, 222, 128, 255} : SDL_Color{253, 224, 71, 255}, false, true);
            idx++;
        }
    } else if (sModal == MODAL_SETTINGS) {
        drawModalFrame(300, 112, 680, 456, "声音与掌机操作设置   [上下] 选行  [A] 切换  [B] 返回");
        auto sRow = [&](int i, int y, const std::string& l, const std::string& r, SDL_Color rc) {
            drawRoundedRectFill(336, y, 608, 54, 12, (sModalCursor == i) ? SDL_Color{74, 58, 128, 255} : SDL_Color{34, 26, 62, 255});
            drawRoundedRectOutline(336, y, 608, 54, 12, (sModalCursor == i) ? SDL_Color{250, 204, 21, 255} : SDL_Color{100, 88, 150, 255}, 2);
            drawCachedText(gFontMed, 1, l, 356, y + 14, {245, 245, 250, 255});
            drawCachedText(gFontMed, 1, r, 922, y + 14, rc, false, true);
        };
        sRow(0, 206, "合成音效开关", sSfxVol > 0 ? "已开启" : "已静音", sSfxVol > 0 ? SDL_Color{74, 222, 128, 255} : SDL_Color{248, 113, 113, 255});
        sRow(1, 276, "掌机触屏自适应浮动摇杆", sFloatingJoy ? "动态跟随拇指" : "固定左下位置", {254, 240, 138, 255});
        drawRoundedRectFill(336, 366, 290, 56, 12, (sModalCursor == 2) ? SDL_Color{250, 204, 21, 255} : SDL_Color{180, 130, 32, 255});
        drawCachedText(gFontMed, 1, (sPhase != PHASE_LOBBY) ? "回到准备大厅" : "继续游玩", 481, 382, {20, 16, 12, 255}, true, false);
        drawRoundedRectFill(654, 366, 290, 56, 12, (sModalCursor == 3) ? SDL_Color{239, 68, 68, 255} : SDL_Color{185, 28, 28, 255});
        drawCachedText(gFontMed, 1, "离开鹅鸭杀返回主菜单", 799, 382, {255, 255, 255, 255}, true, false);
        drawCachedText(gFontSmall, 0, "Joy-Con: [左摇杆]移动 [A]使用 [X]技能 [Y]报警 [L]破坏/暗道 [R]大地图 [+]设置 [-]图鉴", 640, 494, {203, 213, 225, 255}, true, false);
    } else if (sModal == MODAL_EXIT_CONFIRM) {
        bool forfeitRisk = isActiveMultiHumanGdMatch();
        drawModalFrame(360, 210, 560, 240, forfeitRisk ? "真人对局强退警告" : "确认离开鹅鸭杀？");
        std::string exitMsg = forfeitRisk
            ? ("中途强退真人对局将立即判负并扣除 " + std::to_string(std::max(5, gCoinAnte)) + " 金币！")
            : "你将断开推理联机并返回棋牌室主菜单。";
        drawCachedText(gFontMed, 1, exitMsg, 640, 294, forfeitRisk ? SDL_Color{248, 113, 113, 255} : SDL_Color{235, 240, 248, 255}, true, false);
        drawRoundedRectFill(450, 360, 175, 52, 12, {220, 38, 38, 255});
        drawCachedText(gFontMed, 1, forfeitRisk ? "强退扣金币 [A]" : "确定离开 [A]", 537, 374, {255, 255, 255, 255}, true, false);
        drawRoundedRectFill(655, 360, 175, 52, 12, {71, 85, 105, 255});
        drawCachedText(gFontMed, 1, "取消 [B]", 742, 374, {255, 255, 255, 255}, true, false);
    } else if (sModal == MODAL_SABOTAGE) {
        drawModalFrame(300, 112, 680, 444, "鸭子破坏行动   [上下] 选择  [A] 立即触发");
        for (int i = 0; i < 3; ++i) {
            int y = 206 + i * 106;
            bool sel = (sModalCursor == i);
            drawRoundedRectFill(336, y, 608, 92, 12, sel ? SDL_Color{120, 34, 42, 255} : SDL_Color{34, 26, 62, 255});
            drawRoundedRectOutline(336, y, 608, 92, 12, sel ? SDL_Color{250, 204, 21, 255} : SDL_Color{239, 68, 68, 255}, sel ? 3 : 2);
            drawCachedText(gFontMed, 1, std::string("[") + kSabotageInfo[i].tag + "] " + kSabotageInfo[i].name, 360, y + 14, {254, 202, 202, 255});
            drawCachedText(gFontSmall, 0, kSabotageInfo[i].desc, 360, y + 48, {226, 232, 240, 255});
        }
    } else if (sModal == MODAL_ASSASSIN) {
        std::string tName = sPlayers.count(sAssassinTargetId) ? sPlayers[sAssassinTargetId].name : "目标";
        drawModalFrame(230, 62, 820, 596, "刺客狙击: 猜测 " + tName + " 的身份 (猜错自爆！)");
        int idx = 0;
        for (int i = 0; i < kRoleCount; ++i) {
            if (kRoles[i].faction == FAC_DUCK) continue;
            int col = idx % 4, row = idx / 4;
            int rx = 260 + col * 192, ry = 186 + row * 94;
            bool sel = (sModalCursor == idx);
            drawRoundedRectFill(rx, ry, 180, 82, 10, sel ? SDL_Color{110, 32, 40, 255} : SDL_Color{34, 26, 62, 255});
            drawRoundedRectOutline(rx, ry, 180, 82, 10, sel ? SDL_Color{250, 204, 21, 255} : kRoles[i].color, sel ? 3 : 2);
            drawCachedText(gFontMed, 1, kRoles[i].name, rx + 90, ry + 18, kRoles[i].color, true, false);
            drawCachedText(gFontSmall, 0, kRoles[i].faction == FAC_GOOSE ? "鹅阵营" : "中立阵营", rx + 90, ry + 50, {203, 213, 225, 255}, true, false);
            idx++;
        }
        drawCachedText(gFontSmall, 0, "使用方向键/触屏选择职业，按 [A] 确认开枪狙击，[B] 取消", 640, 140, {254, 202, 202, 255}, true, false);
    } else if (sModal == MODAL_FLOAT_CHAT) {
        drawModalFrame(264, 82, 752, 556, "放课后茶会聊天室   [Y] 系统软键盘打字  [B] 关闭");
        drawRoundedRectFill(290, 152, 700, 392, 12, {22, 16, 40, 255});
        int start = std::max(0, (int)sChatLog.size() - 9);
        int cy = 166;
        for (int i = start; i < (int)sChatLog.size(); ++i) {
            const auto& c = sChatLog[i];
            if (c.isSys) {
                drawCachedText(gFontSmall, 0, c.text, 640, cy + 6, {253, 224, 71, 255}, true, false);
                cy += 34;
            } else {
                drawPspCell(findCharIndex(c.charKey), 14, 304, cy, 34, 34, 255);
                drawCachedText(gFontSmall, 0, c.sender + ": " + c.text, 348, cy + 7, {245, 248, 255, 255});
                cy += 40;
            }
        }
        drawRoundedRectFill(290, 560, 290, 48, 10, {56, 189, 248, 255});
        drawCachedText(gFontMed, 1, "打开中文软键盘 [Y]", 435, 572, {12, 20, 32, 255}, true, false);
        drawRoundedRectFill(596, 560, 185, 48, 10, {71, 85, 105, 255});
        drawCachedText(gFontSmall, 0, "快捷: 选好角色啦", 688, 574, {255, 255, 255, 255}, true, false);
        drawRoundedRectFill(794, 560, 185, 48, 10, {71, 85, 105, 255});
        drawCachedText(gFontSmall, 0, "快捷: 快点准备!", 886, 574, {255, 255, 255, 255}, true, false);
    } else if (sModal == MODAL_EGG_REWARD) {
        drawModalFrame(330, 150, 620, 400, "对局经验与金币彩蛋结算");
        fillEllipse(446, 310, 54, 68, {250, 204, 21, 255});
        strokeEllipse(446, 310, 54, 68, {255, 255, 255, 255}, 3);
        std::string coinRes = (sLastCoinReward == 0) ? "0 金币 (AI局)" : formatCoinDelta(sLastCoinReward);
        drawCachedText(gFontMed, 1, coinRes, 446, 398, {254, 240, 138, 255}, true, false);
        drawCachedText(gFontMed, 1, "基础经验: +415", 548, 242, {254, 240, 138, 255});
        drawCachedText(gFontMed, 1, "当前等级: Lv." + std::to_string(sLevel) + "  (" + std::to_string(sXp) + "/1000)", 548, 286, {74, 222, 128, 255});
        drawRoundedRectFill(548, 328, 350, 22, 8, {24, 20, 54, 255});
        drawRoundedRectFill(550, 330, std::max(10, (sXp * 346) / 1000), 18, 7, {34, 197, 94, 255});
        drawCachedText(gFontSmall, 0, "当前金币余额: " + std::to_string(myCurrentCoins()) + " 金币", 548, 368, {254, 240, 138, 255});
        drawRoundedRectFill(490, 470, 300, 54, 12, {34, 197, 94, 255});
        drawCachedText(gFontMed, 1, "返回准备大厅 [A]", 640, 484, {12, 24, 16, 255}, true, false);
    }
}

// ── Main 60fps Scene & HUD Renderer ──
inline void render() {
    ensureInit();
    uint32_t nowMs = SDL_GetTicks();
    float timeSec = nowMs * 0.001f;
    bool isLobby = (sPhase == PHASE_LOBBY);
    const auto& me = sPlayers[sMyId];

    // Background clear
    if (isLobby) SDL_SetRenderDrawColor(gRenderer, 11, 5, 20, 255);
    else SDL_SetRenderDrawColor(gRenderer, 14, 21, 34, 255);
    SDL_RenderClear(gRenderer);

    // ── Layer 1: Single-Blit Offscreen Cached Static Floor (60fps!) ──
    SDL_Texture* floorTex = isLobby ? getLobbyFloorTexture() : getManorFloorTexture();
    if (floorTex) {
        int fw = isLobby ? LOBBY_W : WORLD_W;
        int fh = isLobby ? LOBBY_H : WORLD_H;
        SDL_Rect dst = {(int)std::round(sCam.sx(0.0f)), (int)std::round(sCam.sy(0.0f)),
                        (int)std::round((float)fw * sCam.zoom), (int)std::round((float)fh * sCam.zoom)};
        SDL_RenderCopy(gRenderer, floorTex, nullptr, &dst);
    }

    // Study Ambient Flying Papers & Task Sparkle Rings
    if (!isLobby) {
        for (int i = 0; i < 14; ++i) {
            float px = sCam.sx(sStudyPapers[i].x), py = sCam.sy(sStudyPapers[i].y);
            if (px >= -20 && px <= 1300 && py >= -20 && py <= 740) {
                fillRectF(px - 7, py - 5, 14, 10, {248, 250, 252, 225});
                strokeRectF(px - 7, py - 5, 14, 10, {51, 65, 85, 220}, 1);
            }
        }
        if (me.alive) {
            for (size_t i = 0; i < sMyTasks.size(); ++i) {
                if (sMyTasks[i].done) continue;
                float r = 28.0f + std::sin(timeSec * 4.0f + (float)i) * 3.0f;
                Uint8 a = (Uint8)((0.55f + std::sin(timeSec * 5.0f + (float)i) * 0.35f) * 255.0f);
                strokeCircle((int)sCam.sx(sMyTasks[i].x), (int)sCam.sy(sMyTasks[i].y), (int)(r * sCam.zoom), {250, 204, 21, a}, 3);
            }
        }
    }

    // ── Layer 2 & 3: Strict Y-Sorted Props + Corpses + PSP 3D Characters (0 Clipping!) ──
    struct SortItem { int kind; float ySort; int idx; const GdPlayer* pl; };
    static std::vector<SortItem> drawList;
    drawList.clear();

    const PropDef* props = isLobby ? kLobbyProps : kManorProps;
    int pCnt = isLobby ? kLobbyPropCount : kManorPropCount;
    for (int i = 0; i < pCnt; ++i) drawList.push_back({0, props[i].ySort, i, nullptr});

    const GdPlayer* camT = &me;
    if (!me.alive && sSpectateMode && sPlayers.count(sSpectateTargetId)) camT = &sPlayers[sSpectateTargetId];
    float eyeX = camT->x, eyeY = camT->y;
    bool viewerGhost = !me.alive || sAstralActive;

    if (!isLobby) {
        for (size_t i = 0; i < sBodies.size(); ++i) {
            const auto& b = sBodies[i];
            if (b.hiddenToGeese && me.alive && getRoleDef(me.role).faction == FAC_GOOSE) continue;
            if (viewerGhost || sBirdwatchOn || hasLineOfSight(eyeX, eyeY, b.x, b.y, nowMs, sDoorLockUntil)) {
                drawList.push_back({1, b.y, (int)i, nullptr});
            }
        }
    }
    for (const auto& kv : sPlayers) {
        const auto& pl = kv.second;
        if (!pl.alive && !viewerGhost && pl.id != sMyId) continue;
        if (!isLobby && pl.id != sMyId && !viewerGhost && !sBirdwatchOn) {
            if (!hasLineOfSight(eyeX, eyeY, pl.x, pl.y, nowMs, sDoorLockUntil)) continue;
        }
        drawList.push_back({2, pl.y, 0, &pl});
    }
    std::sort(drawList.begin(), drawList.end(), [](const SortItem& a, const SortItem& b) { return a.ySort < b.ySort; });

    for (const auto& it : drawList) {
        if (it.kind == 0) drawPropScreen(props[it.idx], sCam, timeSec);
        else if (it.kind == 1) drawCorpseEntity(sBodies[it.idx]);
        else drawCharacterEntity(*it.pl, timeSec, it.pl->id == sMyId);
    }

    // ── Layer 4: Wall Top Caps, Doors & Fire Sabotage Flames ──
    drawWallTopsScreen(sCam, isLobby, nowMs, sDoorLockUntil, sRoomNum, sHideCode);
    if (!isLobby && sSabType == "fire") {
        auto drawFire = [&](const SabPoint& fp, bool done, int idOff) {
            if (done) return;
            int fx = (int)sCam.sx(fp.x), fy = (int)sCam.sy(fp.y);
            float fr = (30.0f + std::sin(timeSec * 12.0f + idOff) * 6.0f) * sCam.zoom;
            fillCircle(fx, fy, (int)fr, {249, 115, 22, 150});
            fillCircle(fx, fy, (int)(fr * 0.55f), {253, 224, 71, 235});
            drawOutlinedText(gFontMed, 1, "火", fx, fy - 12, {255, 255, 255, 255}, {153, 27, 27, 255}, true);
        };
        drawFire(kSabFireA, sSabFireA, 0);
        drawFire(kSabFireB, sSabFireB, 1);
    }

    // Vulture Blue Corpse Pointer Arrow
    if (!isLobby && me.alive && me.role == "vulture" && !sBodies.empty()) {
        const GdCorpse* nb = &sBodies[0]; float nd = 1e18f;
        for (const auto& b : sBodies) {
            float d = std::hypot(b.x - me.x, b.y - me.y);
            if (d < nd) { nd = d; nb = &b; }
        }
        float ang = std::atan2(nb->y - me.y, nb->x - me.x);
        float ax = sCam.sx(me.x + std::cos(ang) * 78.0f), ay = sCam.sy(me.y + std::sin(ang) * 78.0f);
        float c = std::cos(ang), s = std::sin(ang);
        fillTriangle((int)(ax + c * 16), (int)(ay + s * 16),
                     (int)(ax - c * 10 - s * 10), (int)(ay - s * 10 + c * 10),
                     (int)(ax - c * 10 + s * 10), (int)(ay - s * 10 - c * 10), {56, 189, 248, 255});
    }

    // ── Layer 5: 320x180 Scanline-Rasterized 2D Raycast LoS Visibility Shadow ──
    if (!isLobby) {
        bool isDuck = (getRoleDef(me.role).faction == FAC_DUCK);
        renderVisibilityShadow(sCam, eyeX, eyeY, viewerGhost, false, (sSabType == "lights" && !isDuck), isDuck,
                               (sBirdwatchOn && me.role == "birdwatcher"), sLookAngle, nowMs, sDoorLockUntil);
    }

    // ── Layer 6: Adaptive Floating Touch Joystick Visual (when active) ──
    if ((sPhase == PHASE_LOBBY || sPhase == PHASE_PLAYING) && sModal == MODAL_NONE && !sMiniGame.active) {
        if (sJoyTouchActive) {
            fillCircle((int)sJoyOriginX, (int)sJoyOriginY, 56, {15, 23, 42, 110});
            strokeCircle((int)sJoyOriginX, (int)sJoyOriginY, 56, {250, 204, 21, 185}, 2);
            fillCircle((int)(sJoyOriginX + sJoyDx * 44.0f), (int)(sJoyOriginY + sJoyDy * 44.0f), 22, {250, 204, 21, 215});
        }
    }

    // ── Layer 7: Phase HUDs ──
    if (sPhase == PHASE_LOBBY) {
        // Top-Left Lobby Room Code & Connection Pill
        drawRoundedRectFill(20, 16, 220, 44, 12, {28, 20, 52, 235});
        drawRoundedRectOutline(20, 16, 220, 44, 12, {167, 139, 250, 255}, 2);
        drawCachedText(gFontMed, 1, "房号: " + (sHideCode ? std::string("******") : sRoomNum), 34, 26, {254, 240, 138, 255});

        drawRoundedRectFill(254, 16, 200, 44, 12, sGdWs.isConnected() ? SDL_Color{20, 83, 45, 235} : SDL_Color{30, 41, 59, 235});
        drawRoundedRectOutline(254, 16, 200, 44, 12, sGdWs.isConnected() ? SDL_Color{74, 222, 128, 255} : SDL_Color{148, 163, 184, 255}, 2);
        drawCachedText(gFontSmall, 0, sGdWs.isConnected() ? (sNetMode == "local" ? "局域网已连 [X]" : "在线已连 [X]") : "联机/局域网 [X]", 354, 28, {245, 248, 255, 255}, true, false);

        drawRoundedRectFill(468, 16, 112, 44, 12, {28, 20, 52, 235});
        drawCachedText(gFontMed, 1, std::to_string(sPlayers.size()) + "/16 人", 524, 26, {255, 255, 255, 255}, true, false);

        // Live Coins HUD Pill visible immediately upon entering Sakuragaoka Deduction
        drawRoundedRectFill(590, 16, 196, 44, 12, {46, 34, 14, 238});
        drawRoundedRectOutline(590, 16, 196, 44, 12, {250, 204, 21, 255}, 2);
        drawCachedText(gFontMed, 1, "金币: " + std::to_string(myCurrentCoins()), 688, 26, {254, 240, 138, 255}, true, false);

        // Top-Right Lobby Action Buttons
        auto lBtn = [](int x, int w, const char* txt, SDL_Color bg) {
            drawRoundedRectFill(x, 16, w, 44, 11, bg);
            drawRoundedRectOutline(x, 16, w, 44, 11, {255, 255, 255, 160}, 2);
            drawCachedText(gFontSmall, 0, txt, x + w / 2, 28, {255, 255, 255, 255}, true, false);
        };
        lBtn(816,  102, "换装 [Y]", {124, 58, 237, 235});
        lBtn(926,  102, "规则 [L]", {51, 65, 85, 235});
        lBtn(1036, 102, "图鉴 [-]", {37, 99, 235, 235});
        lBtn(1146, 114, "设置 [+]", {71, 85, 105, 235});

        // Bottom-Right Chat Button
        drawRoundedRectFill(1130, 560, 128, 52, 14, {30, 41, 59, 235});
        drawRoundedRectOutline(1130, 560, 128, 52, 14, {56, 189, 248, 255}, 2);
        drawCachedText(gFontMed, 1, "大厅聊天", 1194, 574, {224, 242, 254, 255}, true, false);

        // Bottom-Center Classic GGD Ready / Start Button
        drawRoundedRectFill(510, 628, 260, 68, 18, sMyReady ? SDL_Color{34, 197, 94, 255} : SDL_Color{22, 163, 74, 240});
        drawRoundedRectOutline(510, 628, 260, 68, 18, {254, 240, 138, 255}, 3);
        drawCachedText(gFontLarge, 2, sMyReady ? "准备！开始 [A]" : "准备？ [A]", 640, 646, {255, 255, 255, 255}, true, false);
        drawCachedText(gFontSmall, 0, "[左摇杆]自由走动  走进左下换装间切8位PSP轻音角色  [R]宅邸地图", 640, 700, {203, 213, 225, 220}, true, false);
    } else if (sPhase == PHASE_PLAYING) {
        // Top-Left Role Emblem + Duties Box
        const auto& mr = getRoleDef(me.role);
        drawRoundedRectFill(16, 14, 290, 56, 14, {18, 16, 30, 230});
        drawRoundedRectOutline(16, 14, 290, 56, 14, mr.color, 2);
        fillCircle(46, 42, 20, {mr.color.r, mr.color.g, mr.color.b, 65});
        strokeCircle(46, 42, 20, mr.color, 2);
        drawCachedText(gFontMed, 1, me.alive ? mr.tag : "灵", 46, 30, mr.color, true, false);
        std::string rTitle = me.alive ? mr.name : (sSpectateMode ? "观战中..." : (std::string(mr.name) + " (幽灵)"));
        drawCachedText(gFontMed, 1, rTitle, 78, 19, me.alive ? mr.color : SDL_Color{148, 163, 184, 255});
        int pct = (sTasksTotal > 0) ? std::min(100, (sTasksDone * 100) / sTasksTotal) : 0;
        drawRoundedRectFill(78, 48, 212, 12, 5, {30, 41, 59, 255});
        drawRoundedRectFill(78, 48, std::max(0, (pct * 212) / 100), 12, 5, {34, 197, 94, 255});

        // Duties task list card
        int dH = 40 + (int)sMyTasks.size() * 24 + (me.role == "vulture" ? 24 : 0);
        drawRoundedRectFill(16, 78, 290, dH, 12, {18, 16, 30, 212});
        drawRoundedRectOutline(16, 78, 290, dH, 12, {100, 116, 139, 180}, 1);
        drawCachedText(gFontSmall, 0, "职责进度 (" + std::to_string(pct) + "%)", 28, 86, {254, 240, 138, 255});
        int ty = 112;
        if (me.role == "vulture") {
            drawCachedText(gFontSmall, 0, "已吃尸体: " + std::to_string(me.eatenCount) + "/2", 28, ty, {253, 224, 71, 255});
            ty += 24;
        }
        for (const auto& tk : sMyTasks) {
            std::string pre = tk.done ? "[完] " : (mr.fakeTasks ? "[伪] " : "- ");
            SDL_Color tc = tk.done ? SDL_Color{74, 222, 128, 255} : (mr.fakeTasks ? SDL_Color{252, 165, 165, 255} : SDL_Color{235, 240, 248, 255});
            drawCachedText(gFontSmall, 0, pre + tk.title + " (" + std::string(getRoomNameById(tk.room)) + ")", 28, ty, tc);
            ty += 24;
        }

        // Top-Center Sabotage / Bomb Banner
        std::string sabBanner;
        if (sSabType == "fire") {
            int rem = std::max(0, (int)((sSabEndMs > nowMs ? sSabEndMs - nowMs : 0) / 1000));
            sabBanner = "[火灾警报] 剩余 " + std::to_string(rem) + "s - 快去酒吧与茶室灭火！";
        } else if (sSabType == "lights") {
            sabBanner = "[灯光破坏] 快去【书房配电箱】修复！";
        } else if (sSabType == "doors") {
            int rem = std::max(0, (int)((sSabEndMs > nowMs ? sSabEndMs - nowMs : 0) / 1000));
            sabBanner = "[门禁封锁] 房门已反锁 (" + std::to_string(rem) + "s)";
        } else if (me.bombUntil > nowMs) {
            int rem = std::max(0, (int)((me.bombUntil - nowMs) / 1000));
            sabBanner = "[定时炸弹] 剩余 " + std::to_string(rem) + "s - 快靠近他人传出去！";
        }
        if (!sabBanner.empty()) {
            drawRoundedRectFill(336, 16, 608, 42, 12, {185, 28, 28, 238});
            drawRoundedRectOutline(336, 16, 608, 42, 12, {254, 240, 138, 255}, 2);
            drawCachedText(gFontMed, 1, sabBanner, 640, 25, {255, 255, 255, 255}, true, false);
        }

        // Top-Right Minimap Radar + Room Label + Utility Pills
        std::vector<MapTaskPin> pins;
        for (const auto& t : sMyTasks) pins.push_back({t.x, t.y, t.done});
        std::vector<Vec2> sabs;
        if (sSabType == "lights") sabs.push_back({kSabLights.x, kSabLights.y});
        if (sSabType == "fire") {
            if (!sSabFireA) sabs.push_back({kSabFireA.x, kSabFireA.y});
            if (!sSabFireB) sabs.push_back({kSabFireB.x, kSabFireB.y});
        }
        bool showEng = (me.role == "engineer" && sEngPingUntil > nowMs);
        drawManorMap(1086, 14, 178, 132, false, camT->x, camT->y, pins, sabs, showEng, sEngPingX, sEngPingY, timeSec);
        drawRoundedRectFill(1086, 150, 178, 30, 8, {18, 16, 30, 230});
        drawCachedText(gFontSmall, 0, std::string(getRoomNameAt(camT->x, camT->y, false)) + " [R]", 1175, 155, {254, 240, 138, 255}, true, false);

        auto rPill = [](int y, const char* lbl) {
            drawRoundedRectFill(976, y, 98, 38, 10, {28, 24, 48, 225});
            drawRoundedRectOutline(976, y, 98, 38, 10, {148, 163, 184, 180}, 1);
            drawCachedText(gFontSmall, 0, lbl, 1025, y + 9, {240, 244, 248, 255}, true, false);
        };
        rPill(16,  "设置 [+]");
        rPill(62,  "图鉴 [-]");
        rPill(108, "聊天");
        drawRoundedRectFill(948, 150, 128, 30, 8, {46, 34, 14, 235});
        drawRoundedRectOutline(948, 150, 128, 30, 8, {250, 204, 21, 255}, 1);
        drawCachedText(gFontSmall, 0, "金币:" + std::to_string(myCurrentCoins()), 1012, 155, {254, 240, 138, 255}, true, false);

        // Bottom-Right GGD Curved Action Buttons (Dual Joy-Con + Touch!)
        auto arcBtn = [](int cx, int cy, int rad, const std::string& lbl, const char* keyTag, bool lit, SDL_Color litBg, int cdSec) {
            SDL_Color bg = lit ? litBg : SDL_Color{38, 44, 58, 195};
            SDL_Color rim = lit ? SDL_Color{254, 240, 138, 255} : SDL_Color{100, 116, 139, 170};
            fillCircle(cx, cy, rad, bg);
            strokeCircle(cx, cy, rad, rim, lit ? 3 : 2);
            drawCachedText(gFontSmall, 0, lbl, cx, cy - 14, lit ? SDL_Color{255, 255, 255, 255} : SDL_Color{148, 163, 184, 255}, true, false);
            drawCachedText(gFontSmall, 0, keyTag, cx, cy + 8, {254, 240, 138, 235}, true, false);
            if (cdSec > 0) {
                fillCircle(cx, cy, rad - 4, {10, 10, 16, 175});
                drawCachedText(gFontLarge, 2, std::to_string(cdSec), cx, cy - 14, {255, 255, 255, 255}, true, false);
            }
        };

        if (me.alive) {
            UseCtx u;
            bool hasU = getUseContext(me, u);
            arcBtn(1185, 615, 56, hasU ? u.label : "使用", "[A]", hasU, {34, 197, 94, 240}, 0);

            int repIdx = findReportableBodyIndex(me);
            bool canRep = (repIdx >= 0 && me.role != "professional");
            arcBtn(1175, 486, 48, "报警", "[Y]", canRep, {239, 68, 68, 240}, 0);

            SkillCtx sk;
            if (getSkillMeta(me, sk)) {
                arcBtn(1060, 635, 52, sk.label, "[X]", sk.ready, sk.isKillStyle ? SDL_Color{220, 38, 38, 240} : SDL_Color{56, 189, 248, 240}, (int)std::ceil(sk.cd));
            }
            if (mr.canSabotage || mr.canVent) {
                bool canSab = (mr.canSabotage && sSabCd <= 0.0f && sSabType.empty());
                arcBtn(1052, 512, 44, mr.canSabotage ? "破坏" : "暗道", "[L]", canSab || !me.hiddenIn.empty(), {234, 88, 12, 235}, mr.canSabotage ? (int)std::ceil(sSabCd) : 0);
            }
        } else {
            arcBtn(1185, 615, 54, sSpectateMode ? "自由飘" : "观战", "[X]", true, {99, 102, 241, 240}, 0);
            if (sSpectateMode) arcBtn(1060, 615, 48, "切视角", "[Y]", true, {56, 189, 248, 240}, 0);
        }
    }

    // ── Full-Screen Overlays (Role Reveal / Kill Cutscene / Report Banner / 2-Col Meeting / Eject / Victory) ──
    if (sPhase == PHASE_REVEAL) {
        fillRectF(0, 0, 1280, 720, {8, 6, 18, 245});
        const auto& mr = getRoleDef(me.role);
        drawCachedText(gFontMed, 1, "游戏模式: 经典版 · 鹅鸭杀宅邸 (Mallard Manor)", 640, 88, {203, 213, 225, 255}, true, false);
        drawCachedText(gFontHuge, 3, mr.name, 640, 146, mr.color, true, false);
        drawPspCell(findCharIndex(me.charKey), 0, 520, 218, 240, 240, 255);
        drawRoundedRectFill(240, 486, 800, 110, 14, {30, 24, 56, 240});
        drawRoundedRectOutline(240, 486, 800, 110, 14, mr.color, 2);
        drawCachedText(gFontMed, 1, mr.desc, 640, 526, {245, 248, 255, 255}, true, false);
        drawCachedText(gFontSmall, 0, "即将进入鹅鸭杀宅邸... (按 [A] 立即开始)", 640, 636, {254, 240, 138, 220}, true, false);
    }

    if (sKillSplashUntil > nowMs && sPhase == PHASE_PLAYING) {
        fillRectF(0, 220, 1280, 280, {127, 29, 29, 232});
        strokeRectF(0, 220, 1280, 280, {254, 240, 138, 255}, 4);
        drawPspCell(findCharIndex(sKillSplashKillerChar), 0, 360, 260, 160, 160, 255);
        drawCachedText(gFontMed, 1, sKillSplashKiller, 440, 434, {254, 240, 138, 255}, true, false);
        drawCachedText(gFontHuge, 3, "KO!", 640, 326, {254, 240, 138, 255}, true, false);
        drawPspCell(findCharIndex(sKillSplashVictimChar), 13, 760, 260, 160, 160, 255);
        drawCachedText(gFontMed, 1, sKillSplashVictim, 840, 434, {254, 202, 202, 255}, true, false);
    }

    if (sPhase == PHASE_REPORT_BANNER) {
        fillRectF(0, 0, 1280, 720, {10, 4, 8, 210});
        fillRectF(0, 210, 1280, 290, {185, 28, 28, 245});
        strokeRectF(0, 210, 1280, 290, {254, 240, 138, 255}, 5);
        drawPspCell(findCharIndex(sReportCallerChar), 0, 240, 255, 200, 200, 255);
        drawCachedText(gFontHuge, 3, sReportIsBody ? "发现鸟类尸体！" : "召开紧急会议！", 740, 290, {255, 255, 255, 255}, true, false);
        drawCachedText(gFontMed, 1, sReportReason, 740, 376, {254, 240, 138, 255}, true, false);
    }

    // ── 1:1 鹅鸭杀经典双栏会议投票与打字聊天 ──
    if (sPhase == PHASE_MEETING) {
        fillRectF(0, 0, 1280, 720, {26, 20, 44, 252});
        // Top Header + Segmented Green/Yellow/Red Timer Bar
        drawRoundedRectFill(16, 12, 1248, 60, 14, {42, 32, 74, 255});
        drawRoundedRectOutline(16, 12, 1248, 60, 14, {139, 126, 200, 255}, 2);

        float elapsed = (nowMs - sMeetStageStart) * 0.001f;
        std::string stageTitle = "开幕词";
        float frac = 1.0f;
        SDL_Color barCol = {34, 197, 94, 255};
        if (sMeetStage == "opening") {
            stageTitle = "开幕词"; frac = std::max(0.0f, 1.0f - elapsed / 4.0f); barCol = {34, 197, 94, 255};
        } else if (sMeetStage == "discuss") {
            stageTitle = "讨论阶段"; frac = std::max(0.0f, 1.0f - elapsed / 16.0f); barCol = {74, 222, 128, 255};
        } else if (sMeetStage == "voting") {
            stageTitle = "投票阶段"; frac = std::max(0.0f, 1.0f - elapsed / 24.0f);
            barCol = (frac > 0.35f) ? SDL_Color{234, 179, 8, 255} : SDL_Color{239, 68, 68, 255};
        } else {
            stageTitle = "计票结果"; frac = 1.0f; barCol = {248, 250, 252, 255};
        }
        drawCachedText(gFontLarge, 2, stageTitle, 38, 24, {254, 240, 138, 255});
        drawRoundedRectFill(210, 26, 590, 28, 10, {18, 14, 34, 255});
        drawRoundedRectFill(212, 28, std::max(4, (int)(586.0f * frac)), 24, 9, barCol);

        bool canVote = (sMeetStage == "voting" && me.alive && !sMeetVotes.count(sMyId) && me.role != "falcon");
        int skipCnt = 0; for (const auto& kv : sMeetVotes) if (kv.second == "skip") skipCnt++;
        std::string skipLbl = sMeetRevealed ? ("跳过 (" + std::to_string(skipCnt) + ")") : (sMeetVotes.count(sMyId) && sMeetVotes[sMyId] == "skip" ? "已跳过" : "跳过 [L]");
        drawRoundedRectFill(824, 18, 128, 44, 10, canVote ? SDL_Color{34, 197, 94, 255} : SDL_Color{51, 65, 85, 255});
        drawCachedText(gFontMed, 1, skipLbl, 888, 28, {255, 255, 255, 255}, true, false);

        auto mTopBtn = [](int x, int w, const char* lbl) {
            drawRoundedRectFill(x, 18, w, 44, 10, {58, 46, 98, 255});
            drawRoundedRectOutline(x, 18, w, 44, 10, {167, 139, 250, 200}, 1);
            drawCachedText(gFontSmall, 0, lbl, x + w / 2, 30, {245, 248, 255, 255}, true, false);
        };
        mTopBtn(968,  86, "地图 [R]");
        mTopBtn(1064, 86, "图鉴 [-]");
        mTopBtn(1160, 96, "设置 [+]");

        // Left Column: 3-Column Player Vote Card Grid
        bool isAssassin = (me.alive && me.role == "assassin" && me.assassinShots > 0 && (sMeetStage == "discuss" || sMeetStage == "voting"));
        std::map<std::string, std::vector<std::string>> votersByTarget;
        if (sMeetRevealed) {
            for (const auto& kv : sMeetVotes) votersByTarget[kv.second].push_back(kv.first);
        }
        int idx = 0;
        for (const auto& kv : sPlayers) {
            const auto& p = kv.second;
            int col = idx % 3, row = idx / 3;
            int cx = 24 + col * 246, cy = 92 + row * 124;
            bool cur = (idx == sMeetCursor);
            bool sel = (sMeetSelectedId == p.id);
            SDL_Color bg = !p.alive ? SDL_Color{40, 34, 52, 220} : (sel ? SDL_Color{76, 56, 128, 255} : SDL_Color{54, 42, 92, 255});
            SDL_Color rim = cur ? SDL_Color{250, 204, 21, 255} : (sel ? SDL_Color{74, 222, 128, 255} : SDL_Color{120, 104, 178, 255});
            drawRoundedRectFill(cx, cy, 234, 112, 12, bg);
            drawRoundedRectOutline(cx, cy, 234, 112, 12, rim, (cur || sel) ? 3 : 2);
            drawPspPortrait(p.charKey, cx + 10, cy + 12, 56, p.swatchCol);
            drawCachedText(gFontMed, 1, p.name + (p.id == sMyId ? "(你)" : ""), cx + 76, cy + 14, p.alive ? SDL_Color{255, 255, 255, 255} : SDL_Color{148, 163, 184, 255});
            drawCachedText(gFontSmall, 0, p.alive ? "存活" : (p.diedThisRound ? "本轮遇害" : "已阵亡"), cx + 76, cy + 44, p.alive ? SDL_Color{134, 239, 172, 255} : SDL_Color{248, 113, 113, 255});

            if (!p.alive) {
                drawCrossIcon(cx + 38, cy + 40, 20, p.diedThisRound ? SDL_Color{239, 68, 68, 255} : SDL_Color{148, 163, 184, 220}, 4);
            } else if (sMeetVotes.count(p.id) && !sMeetRevealed) {
                fillCircle(cx + 210, cy + 24, 14, {34, 197, 94, 255});
                drawCheckIcon(cx + 210, cy + 24, 7, {255, 255, 255, 255}, 3);
            }

            if (p.alive && sel && canVote) {
                drawRoundedRectFill(cx + 12, cy + 72, 154, 32, 8, {34, 197, 94, 255});
                drawCachedText(gFontSmall, 0, "再按[A]/点此投票", cx + 89, cy + 78, {12, 24, 16, 255}, true, false);
            }
            if (p.alive && isAssassin && p.id != sMyId) {
                drawRoundedRectFill(cx + 174, cy + 70, 52, 34, 8, {220, 38, 38, 255});
                drawCachedText(gFontSmall, 0, "狙击", cx + 200, cy + 77, {255, 255, 255, 255}, true, false);
            }
            if (sMeetRevealed && votersByTarget.count(p.id)) {
                int vx = cx + 10;
                for (const auto& vid : votersByTarget[p.id]) {
                    if (sPlayers.count(vid) && vx < cx + 206) {
                        drawPspCell(findCharIndex(sPlayers[vid].charKey), 14, vx, cy + 74, 30, 30, 255);
                        vx += 32;
                    }
                }
            }
            idx++;
        }

        drawCachedText(gFontSmall, 0, "[方向键]选卡  [A]选中/确认投票  [L]跳过  [Y]软键盘打字" + std::string(isAssassin ? "  [X]刺客狙击" : ""), 392, 686, {203, 213, 225, 255}, true, false);

        // Right Column: Live Chat Stream + Quick Phrases + swkbd Input Button
        drawRoundedRectFill(772, 92, 492, 614, 14, {32, 24, 58, 255});
        drawRoundedRectOutline(772, 92, 492, 614, 14, {139, 126, 200, 255}, 2);
        drawCachedText(gFontMed, 1, "实时推理聊天流", 790, 102, {254, 240, 138, 255});

        int startC = std::max(0, (int)sChatLog.size() - 9);
        int chatY = 138;
        for (int i = startC; i < (int)sChatLog.size(); ++i) {
            const auto& c = sChatLog[i];
            if (c.isSys) {
                drawRoundedRectFill(786, chatY, 464, 34, 8, {54, 42, 92, 220});
                drawCachedText(gFontSmall, 0, truncateUtf8(c.text, 25), 1018, chatY + 7, {253, 224, 71, 255}, true, false);
                chatY += 40;
            } else {
                drawPspCell(findCharIndex(c.charKey), 14, 786, chatY + 2, 36, 36, 255);
                drawRoundedRectFill(830, chatY, 420, 42, 9, {46, 36, 80, 255});
                drawCachedText(gFontSmall, 0, c.sender + ": " + truncateUtf8(c.text, 21), 840, chatY + 11, {245, 248, 255, 255});
                chatY += 46;
            }
        }

        // 4 Quick Deduction Phrases
        static const char* kQLbl[4] = {"报位置: 刚在做任务", "建议: 先跳过一轮", "追问: 谁在现场附近?", "表水: 我是好人抱团"};
        for (int q = 0; q < 4; ++q) {
            int qx = 782 + (q % 2) * 240, qy = 562 + (q / 2) * 40;
            drawRoundedRectFill(qx, qy, 232, 34, 8, {58, 46, 98, 255});
            drawRoundedRectOutline(qx, qy, 232, 34, 8, {148, 163, 184, 160}, 1);
            drawCachedText(gFontSmall, 0, kQLbl[q], qx + 116, qy + 7, {226, 232, 240, 255}, true, false);
        }
        // Native Switch swkbd Button
        drawRoundedRectFill(782, 650, 474, 48, 12, {56, 189, 248, 255});
        drawRoundedRectOutline(782, 650, 474, 48, 12, {255, 255, 255, 220}, 2);
        drawCachedText(gFontMed, 1, "点此 或 按 [Y] 弹出 Switch 中文软键盘发言", 1019, 662, {12, 20, 32, 255}, true, false);
    }

    if (sPhase == PHASE_EJECT) {
        fillRectF(0, 0, 1280, 720, {8, 6, 16, 248});
        drawCachedText(gFontHuge, 3, sEjectText, 640, 330, {254, 240, 138, 255}, true, false);
        drawCachedText(gFontMed, 1, "即将返回鹅鸭杀宅邸继续下一回合...", 640, 412, {203, 213, 225, 255}, true, false);
    }

    if (sPhase == PHASE_VICTORY) {
        SDL_Color vBg = (sWinFaction == "duck") ? SDL_Color{56, 16, 24, 250} : (sWinFaction == "neutral" ? SDL_Color{54, 42, 16, 250} : SDL_Color{16, 38, 64, 250});
        SDL_Color vAcc = (sWinFaction == "duck") ? SDL_Color{248, 113, 113, 255} : (sWinFaction == "neutral" ? SDL_Color{250, 204, 21, 255} : SDL_Color{56, 189, 248, 255});
        fillRectF(0, 0, 1280, 720, vBg);
        drawCachedText(gFontHuge, 3, sWinTitle, 640, 42, vAcc, true, false);
        drawCachedText(gFontMed, 1, sWinSub, 640, 96, {245, 248, 255, 255}, true, false);

        // Winner PSP Full-Body Showcase
        int wCnt = std::min(5, (int)sWinnerIds.size());
        int startX = 640 - wCnt * 75;
        for (int i = 0; i < wCnt; ++i) {
            if (!sPlayers.count(sWinnerIds[i])) continue;
            const auto& wp = sPlayers[sWinnerIds[i]];
            drawPspCell(findCharIndex(wp.charKey), 0, startX + i * 150, 136, 140, 140, 255);
            drawCachedText(gFontSmall, 0, wp.name, startX + i * 150 + 70, 278, {254, 240, 138, 255}, true, false);
        }

        // Full Match Role Reveal Roster
        int ri = 0;
        for (const auto& kv : sPlayers) {
            if (ri >= 12) break;
            int rx = 120 + (ri % 4) * 264, ry = 326 + (ri / 4) * 86;
            const auto& rd = getRoleDef(kv.second.role);
            drawRoundedRectFill(rx, ry, 250, 76, 12, {24, 20, 42, 235});
            drawRoundedRectOutline(rx, ry, 250, 76, 12, rd.color, 2);
            drawPspCell(findCharIndex(kv.second.charKey), 14, rx + 8, ry + 10, 56, 56, 255);
            drawCachedText(gFontMed, 1, kv.second.name, rx + 74, ry + 14, {255, 255, 255, 255});
            drawCachedText(gFontSmall, 0, rd.name, rx + 74, ry + 44, rd.color);
            ri++;
        }

        drawRoundedRectFill(490, 616, 300, 56, 14, {34, 197, 94, 255});
        drawRoundedRectOutline(490, 616, 300, 56, 14, {254, 240, 138, 255}, 3);
        drawCachedText(gFontMed, 1, "领取彩蛋奖励 [A]", 640, 632, {12, 24, 16, 255}, true, false);
    }

    // ── Layer 8: Active Modal / Mini-Game / Toast Notification ──
    renderActiveModal(timeSec);
    if (sMiniGame.active) sMiniGame.render(timeSec);

    if (sToastUntil > nowMs && !sToastText.empty()) {
        int tw = std::min(1080, std::max(380, (int)sToastText.size() * 11 + 80));
        int tx = (1280 - tw) / 2;
        drawRoundedRectFill(tx, 74, tw, 44, 12, {18, 16, 32, 242});
        drawRoundedRectOutline(tx, 74, tw, 44, 12, {250, 204, 21, 255}, 2);
        drawCachedText(gFontMed, 1, sToastText, 640, 84, {254, 240, 138, 255}, true, false);
    }
}

} // namespace HttDeductionNX
