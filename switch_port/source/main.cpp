#include <switch.h>
#include <SDL2/SDL.h>
#include <SDL2/SDL_image.h>
#include <SDL2/SDL_ttf.h>

#include <string>
#include <vector>
#include <map>
#include <ctime>
#include <cstdlib>
#include <algorithm>
#include <cmath>
#include <random>

#include "ws_client.hpp"
#include "game_logic.hpp"

// ============================================================================
// Constants & Theme Palette (1:1 K-ON! Ho-kago Tea Time Game Room)
// ============================================================================
static const int SCREEN_W = 1280;
static const int SCREEN_H = 720;

static const SDL_Color COL_BG_DDZ      = {14, 68, 40, 255};
static const SDL_Color COL_BG_MJ       = {11, 56, 35, 255};
static const SDL_Color COL_PANEL       = {7, 30, 19, 218};
static const SDL_Color COL_PANEL_INNER = {14, 52, 33, 235};
static const SDL_Color COL_GOLD        = {232, 184, 72, 255};
static const SDL_Color COL_GOLD_DIM    = {160, 125, 52, 180};
static const SDL_Color COL_CRIMSON     = {204, 46, 58, 255};
static const SDL_Color COL_CRIMSON_HI  = {235, 64, 76, 255};
static const SDL_Color COL_CRIMSON_DIM = {138, 32, 42, 225};
static const SDL_Color COL_GREEN_BTN   = {38, 142, 72, 255};
static const SDL_Color COL_HUMAN_GREEN = {46, 229, 130, 255};
static const SDL_Color COL_BLUE_BTN    = {30, 126, 220, 255};
static const SDL_Color COL_WHITE       = {255, 255, 255, 255};
static const SDL_Color COL_CREAM       = {252, 245, 230, 255};
static const SDL_Color COL_GRAY        = {148, 156, 152, 255};
static const SDL_Color COL_BLACK       = {20, 20, 20, 255};
static const SDL_Color COL_CYAN_GLOW   = {48, 224, 255, 255};

// ============================================================================
// Global App State
// ============================================================================
enum AppScreenMode {
    MODE_LOBBY = 0,
    MODE_DDZ_TABLE = 1,
    MODE_MJ_TABLE = 2,
    MODE_RMK_TABLE = 3,
    MODE_HTT_SUITE = 4,
    MODE_GD_DEDUCTION = 5
};

static SDL_Window*   gWindow = nullptr;
static SDL_Renderer* gRenderer = nullptr;
static TTF_Font*     gFontSmall = nullptr;
static TTF_Font*     gFontMed = nullptr;
static TTF_Font*     gFontLarge = nullptr;
static TTF_Font*     gFontHuge = nullptr;

static std::map<std::string, SDL_Texture*> gTexCache;
static SwitchWsClient gWs;

static AppScreenMode gScreen = MODE_LOBBY;
static int gSelectedGame = 0; // 0 = 放课后斗地主(3P), 1 = 广东红中麻将(4P), 2 = 拉密数字牌(2-4P)
static int gMyCharId = 1;     // 1..5
static std::string gRoomCode = "";
static std::string gMyDisplayName = "Switch";
static std::string gMyPeerName = "Switch#101";
static std::string gStatusBanner = "欢迎来到放课后棋牌室！按 [L/R] 切换游戏，按 [Y] 填写房号后按 [X] 跨平台联机";

static bool gIsOnlineRoom = false;
static bool gIsRoomAuthority = true;
static std::vector<RoomPeer> gRoomPeers;

// QQ 群金币绑定状态 (持久化在 sdmc:/switch/htt_club_qq.cfg)
static std::string gQqUid = "";
static std::string gQqToken = "";
static int gQqCoins = -1;
static int gLocalCoins = 1000;
static int gCoinAnte = 5;

// 防重复结算与中途强退确认弹窗状态
static bool gDdzSettledThisRound = false;
static bool gMjSettledThisRound = false;
static bool gRmkSettledThisRound = false;
static bool gQuitConfirmOpen = false;
static bool gQuitConfirmExitApp = false;
static int  gDdzHintIdx = 0;
static bool gMjShowTingPopup = false;
static uint32_t gMjClaimStartTick = 0;

static int myCurrentCoins() {
    return (gQqCoins >= 0) ? gQqCoins : gLocalCoins;
}

static void saveQqBindingToDisk();

static void applyMyCoinDelta(int delta) {
    if (delta == 0) return;
    if (gQqCoins >= 0) {
        gQqCoins = std::max(0, gQqCoins + delta);
        saveQqBindingToDisk();
    } else {
        gLocalCoins = std::max(0, gLocalCoins + delta);
    }
}

static int seatDisplayCoins(bool isAI, int qqCoins, int seatScore, bool isMe) {
    // AI players ALWAYS default to displaying 1000 coins and never settle coins with real humans
    if (isAI) return 1000;
    if (isMe) return myCurrentCoins();
    if (qqCoins >= 0) return qqCoins;
    return std::max(0, seatScore);
}

static std::string formatCoinDelta(int delta) {
    if (delta > 0) return "+" + std::to_string(delta) + " 金币";
    if (delta < 0) return std::to_string(delta) + " 金币";
    return "0 金币";
}

template <typename SeatVec>
static int countRealHumansInSeats(const SeatVec& seats) {
    int cnt = 0;
    for (const auto& s : seats) if (!s.isAI) cnt++;
    return cnt;
}

// 60fps 平滑动画状态 (斗地主/麻将提起插值 + 出牌飞行动画)
static std::map<std::string, float> gCardLiftAnim;
static std::vector<DdzCard> gDdzPlayFlightCards;
static int gDdzPlayFlightSeat = -1;
static uint32_t gDdzPlayFlightTick = 0;
static std::string gDdzVfxText;
static uint32_t gDdzVfxTick = 0;
static uint32_t gMjLastTapTick = 0;
static int gMjLastTapIdx = -1;

static float smoothLiftOffset(const std::string& key, bool lifted, float targetPx) {
    float& cur = gCardLiftAnim[key];
    float target = lifted ? targetPx : 0.0f;
    cur += (target - cur) * 0.28f;
    if (std::abs(cur - target) < 0.4f) cur = target;
    return cur;
}

static void loadQqBindingFromDisk() {
    FILE* f = fopen("sdmc:/switch/htt_club_qq.cfg", "r");
    if (!f) return;
    char buf[512] = {0};
    size_t n = fread(buf, 1, sizeof(buf) - 1, f);
    fclose(f);
    std::string raw(buf, n);
    gQqUid = MiniJson::getStr(raw, "qq");
    gQqToken = MiniJson::getStr(raw, "token");
    gQqCoins = MiniJson::getInt(raw, "coins", -1);
}

static void saveQqBindingToDisk() {
    FILE* f = fopen("sdmc:/switch/htt_club_qq.cfg", "w");
    if (!f) return;
    std::string raw = "{\"qq\":\"" + MiniJson::esc(gQqUid) + "\",\"token\":\"" + MiniJson::esc(gQqToken) + "\",\"coins\":" + std::to_string(gQqCoins) + "}";
    fwrite(raw.data(), 1, raw.size(), f);
    fclose(f);
}

static void refreshQqCoinsOnline() {
    if (gQqToken.empty()) return;
    std::string path = "/club/coins?token=" + gQqToken + "&_t=" + std::to_string((long long)time(nullptr));
    std::string resp = switchHttpsRequest("GET", "azusa.online", "443", path);
    if (MiniJson::getBool(resp, "ok", false)) {
        gQqCoins = MiniJson::getInt(resp, "coins", gQqCoins);
        saveQqBindingToDisk();
    }
}

static void openSwitchQqBindFlow() {
    refreshQqCoinsOnline();
    SwkbdConfig kbd;
    if (R_FAILED(swkbdCreate(&kbd, 0))) return;
    swkbdConfigMakePresetDefault(&kbd);
    swkbdConfigSetHeaderText(&kbd, "绑定 QQ 群金币（第1步：输入你的 QQ 号）");
    swkbdConfigSetSubText(&kbd, "机器人在群里会私聊发送 6 位验证码");
    swkbdConfigSetInitialText(&kbd, gQqUid.c_str());
    swkbdConfigSetStringLenMax(&kbd, 16);
    char qqBuf[32] = {0};
    bool gotQq = R_SUCCEEDED(swkbdShow(&kbd, qqBuf, sizeof(qqBuf))) && strlen(qqBuf) >= 5;
    swkbdClose(&kbd);
    if (!gotQq) return;

    std::string qqStr(qqBuf);
    std::string reqResp = switchHttpsRequest("POST", "azusa.online", "443", "/club/bind_code", "{\"qq\":\"" + MiniJson::esc(qqStr) + "\"}");
    if (!MiniJson::getBool(reqResp, "ok", false)) {
        std::string err = MiniJson::getStr(reqResp, "error", "发送验证码失败，请确认已在群里或允许临时会话");
        gStatusBanner = "[注意] " + err;
        return;
    }

    SwkbdConfig kbd2;
    if (R_FAILED(swkbdCreate(&kbd2, 0))) return;
    swkbdConfigMakePresetDefault(&kbd2);
    swkbdConfigSetHeaderText(&kbd2, "绑定 QQ 群金币（第2步：输入 6 位验证码）");
    swkbdConfigSetSubText(&kbd2, "请查看 QQ 机器人私聊发来的 6 位数字");
    swkbdConfigSetStringLenMax(&kbd2, 8);
    char codeBuf[16] = {0};
    bool gotCode = R_SUCCEEDED(swkbdShow(&kbd2, codeBuf, sizeof(codeBuf))) && strlen(codeBuf) >= 4;
    swkbdClose(&kbd2);
    if (!gotCode) return;

    std::string vResp = switchHttpsRequest("POST", "azusa.online", "443", "/club/bind_verify",
        "{\"qq\":\"" + MiniJson::esc(qqStr) + "\",\"code\":\"" + MiniJson::esc(codeBuf) + "\"}");
    if (MiniJson::getBool(vResp, "ok", false)) {
        gQqUid = qqStr;
        gQqToken = MiniJson::getStr(vResp, "token");
        gQqCoins = MiniJson::getInt(vResp, "coins", 0);
        saveQqBindingToDisk();
        gStatusBanner = "QQ " + gQqUid + " 绑定成功！当前群金币：" + std::to_string(gQqCoins) + " 金币";
    } else {
        gStatusBanner = "[注意] " + MiniJson::getStr(vResp, "error", "验证码错误或已过期");
    }
}

// Lobby focus index for D-Pad / Stick navigation
// 0..4: Character selection, 5: Room Code input, 6: Connect/Leave Server, 7: Start Game,
// 8..10: Rummikub Player Count (2/3/4P), 11..13: Base Ante (1/3/5), 14..18: Multiplier Cap (8/16/32/64/0)
static int gLobbyFocus = 7;

// ============================================================================
// Doudizhu Runtime State
// ============================================================================
static std::string gDdzPhase = "lobby"; // lobby, bidding, playing, roundOver
static std::vector<DdzSeat> gDdzSeats(3);
static std::vector<DdzCard> gDdzHoleCards;
static int gDdzMySeat = 0;
static int gDdzTurnSeat = 0;
static int gDdzHighestBid = 0;
static int gDdzHighestBidder = -1;
static int gDdzBidsCount = 0;
static int gDdzMultiplier = 1;
static int gDdzMaxMultiplier = 32; // 8, 16, 32, 64, 0 (0 = 不封顶)
static int gDdzBaseScore = 5;
static int gDdzRound = 1;
static int gDdzTotalRounds = 3;
static int gDdzTurnLimit = 25;
static uint32_t gDdzTurnStartTick = 0;
static int gDdzWinnerSeat = -1;
static DdzEvalHand gDdzLastValid;
static int gDdzLastPlaySeat = -1;
static int gDdzCursor = 0;
static bool gDdzShowCounter = true;
static uint32_t gDdzDealStartTick = 0;
static uint32_t gDdzAiNextTick = 0;

// ============================================================================
// Mahjong Runtime State
// ============================================================================
static std::string gMjPhase = "lobby"; // lobby, playing, claimWindow, roundOver
static std::vector<MjSeat> gMjSeats(4);
static std::vector<MjTile> gMjWall;
static int gMjWallCount = 0;
static int gMjMySeat = 0;
static int gMjTurnSeat = 0;
static int gMjMultiplier = 1;
static int gMjMaxMultiplier = 32; // 8, 16, 32, 64, 0 (0 = 不封顶)
static int gMjBaseScore = 5;
static int gMjRound = 1;
static int gMjTotalRounds = 4;
static int gMjTurnLimit = 25;
static uint32_t gMjTurnStartTick = 0;
static int gMjWinnerSeat = -1;
static std::string gMjWinReason;
static std::string gMjDrawnTileId;
static int gMjCursor = 0;
static int gMjSelectedIdx = -1;
static bool gMjHasClaim = false;
static bool gMjCanSelfHuTurn = false;
static int gMjClaimFromSeat = -1;
static MjTile gMjClaimTile;
static bool gMjCanHu = false, gMjCanKong = false, gMjCanPong = false;
static uint32_t gMjDealStartTick = 0;
static int gMjAiDifficulty = 1; // 0=休闲, 1=标准, 2=大师
static std::string gMjClaimBannerText;
static int gMjClaimBannerCharId = 1;
static MjTile gMjClaimBannerTile;
static uint32_t gMjClaimBannerTick = 0;
static std::vector<MjTile> gMjHorseTiles;
static std::set<std::string> gMjHitHorseIds;
static bool gMjLastWinHasRedDragon = true;
static int gMjLastWinScoreDelta = 0;
static uint32_t gMjDiscardFlightTick = 0;
static int gMjDiscardFlightSeat = -1;
static MjTile gMjDiscardFlightTile;
static std::string cleanPeerLabel(const std::string& rawName);
static void triggerMjClaimBanner(int seatIdx, const std::string& label, const MjTile& tile) {
    if (seatIdx >= 0 && seatIdx < (int)gMjSeats.size()) {
        gMjClaimBannerText = cleanPeerLabel(gMjSeats[seatIdx].name) + " " + label + "!";
        gMjClaimBannerCharId = gMjSeats[seatIdx].characterId;
        gMjClaimBannerTile = tile;
        gMjClaimBannerTick = SDL_GetTicks();
    }
}
static uint32_t gMjAiNextTick = 0;

// ============================================================================
// Rummikub Runtime State (106 Tiles · 2~4 Players · 30-Pt Icebreak · 60s Timer)
// ============================================================================
static std::string gRmkPhase = "lobby";
static int gRmkRoomPlayerCount = 4; // 2, 3, or 4 players selectable!
static std::vector<RmkSeat> gRmkSeats(4);
static std::vector<RmkTile> gRmkPool;
static int gRmkPoolCount = 0;
static int gRmkEmptyPoolPasses = 0;
static std::vector<RmkMeld> gRmkTableMelds;
static int gRmkMySeat = 0;
static int gRmkTurnSeat = 0;
static int gRmkWinnerSeat = -1;
static int gRmkRound = 1;
static int gRmkCursor = 0;
static bool gRmkSortByColor = false;
static uint32_t gRmkTurnStartTick = 0;
static uint32_t gRmkAiNextTick = 0;
static bool gRmkEditing = false;
static std::vector<RmkMeld> gRmkWorkMelds, gRmkSnapMelds;
static std::vector<RmkTile> gRmkWorkHand, gRmkSnapHand;
static int gRmkRackCols = 10;
static std::vector<RmkTile> gRmkRackSlots;
static int gRmkLiftedSlot = -1;
static uint32_t gRmkDealStartTick = 0;
static uint32_t gRmkDrawAnimStartTick = 0;
static RmkTile gRmkDrawAnimTile;
static bool gRmkDrawAnimActive = false;
static int gRmkDragSlot = -1;
static bool gRmkDragMoved = false;
static int gRmkDragCurX = 0, gRmkDragCurY = 0;
static int gRmkDragStartX = 0, gRmkDragStartY = 0;
static std::set<std::string> gRmkHighlightedIds;
static int gRmkDragTableMeldIdx = -1;
static int gRmkDragTableTileIdx = -1;
static bool gRmkDragTableMoved = false;
static int gRmkSelectedTableMeldIdx = -1;
static int gRmkSelectedTableTileIdx = -1;

static bool isActiveMultiHumanMatch() {
    if (gScreen == MODE_DDZ_TABLE) {
        return (gDdzPhase == "bidding" || gDdzPhase == "playing") && countRealHumansInSeats(gDdzSeats) > 1;
    }
    if (gScreen == MODE_MJ_TABLE) {
        return (gMjPhase == "playing" || gMjPhase == "claimWindow") && countRealHumansInSeats(gMjSeats) > 1;
    }
    if (gScreen == MODE_RMK_TABLE) {
        return (gRmkPhase == "playing") && countRealHumansInSeats(gRmkSeats) > 1;
    }
    return false;
}

static int computeForfeitPenaltyForMe() {
    int stake = RoomRulesHelper::normalizeAnte(gCoinAnte);
    int humans = 0;
    if (gScreen == MODE_DDZ_TABLE) humans = countRealHumansInSeats(gDdzSeats);
    else if (gScreen == MODE_MJ_TABLE) humans = countRealHumansInSeats(gMjSeats);
    else if (gScreen == MODE_RMK_TABLE) humans = countRealHumansInSeats(gRmkSeats);
    int others = std::max(1, humans - 1);
    return stake * others;
}

static SDL_Color rmkTileColor(const std::string& c) {
    if (c == "R") return {220, 40, 50, 255};
    if (c == "B") return {30, 122, 230, 255};
    if (c == "Y") return {230, 149, 12, 255};
    if (c == "K") return {32, 146, 98, 255};
    return {126, 72, 198, 255};
}

// ============================================================================
// UTF-8 Sanitizer & Name Cleaners (Zero Missing Glyph Boxes & No '#365')
// ============================================================================
static std::string sanitizeForSwitchFont(const std::string& s) {
    std::string out;
    out.reserve(s.size());
    size_t i = 0;
    while (i < s.size()) {
        unsigned char c = (unsigned char)s[i];
        if (c < 0x80) {
            out.push_back((char)c);
            i += 1;
        } else if ((c & 0xE0) == 0xC0 && i + 1 < s.size()) {
            out.append(s, i, 2);
            i += 2;
        } else if ((c & 0xF0) == 0xE0 && i + 2 < s.size()) {
            unsigned int b1 = (unsigned char)s[i + 1];
            unsigned int b2 = (unsigned char)s[i + 2];
            unsigned int cp = ((c & 0x0F) << 12) | ((b1 & 0x3F) << 6) | (b2 & 0x3F);
            // Filter out unsupported Miscellaneous Symbols, Dingbats, Variation Selectors & Replacement Chars
            // Keep arrows/triangles (U+25A0..U+25FF) and standard CJK/punctuation
            bool skip = false;
            if (cp >= 0x2300 && cp <= 0x23FF) skip = true; // Misc technical symbols
            if (cp >= 0x2600 && cp <= 0x27BF && cp != 0x2605 && cp != 0x2660 && cp != 0x2663 && cp != 0x2665 && cp != 0x2666) skip = true; // Dingbats/symbols
            if (cp >= 0xFE00 && cp <= 0xFE0F) skip = true; // Variation selectors
            if (cp == 0xFFFD) skip = true;
            if (!skip) out.append(s, i, 3);
            i += 3;
        } else if ((c & 0xF8) == 0xF0 && i + 3 < s.size()) {
            // Skip all 4-byte supplementary plane emojis
            i += 4;
        } else {
            i += 1;
        }
    }
    // Trim leading spaces and collapse double spaces left by removed emojis
    std::string trimmed;
    bool prevSpace = true;
    for (char ch : out) {
        if (ch == ' ') {
            if (!prevSpace) trimmed.push_back(ch);
            prevSpace = true;
        } else {
            trimmed.push_back(ch);
            prevSpace = false;
        }
    }
    while (!trimmed.empty() && trimmed.back() == ' ') trimmed.pop_back();
    return trimmed;
}

// Strips '#365' device suffix and emojis from any peer name or seat name
static std::string cleanPeerLabel(const std::string& rawName) {
    std::string s = sanitizeForSwitchFont(rawName);
    // If string has trailing "(角色)" like "iPhone13pro#365 (田井中律)", strip '#365' before '(' or at end
    size_t hashPos = s.find('#');
    while (hashPos != std::string::npos) {
        // Check if '#2 ' is a seat prefix at index 0
        if (hashPos == 0 && s.size() > 2 && isdigit((unsigned char)s[1]) && s[2] == ' ') {
            s = s.substr(1, 1) + "号 " + s.substr(3);
            hashPos = s.find('#');
            continue;
        }
        size_t endDigit = hashPos + 1;
        while (endDigit < s.size() && isdigit((unsigned char)s[endDigit])) endDigit++;
        if (endDigit > hashPos + 1) {
            s.erase(hashPos, endDigit - hashPos);
        } else {
            break;
        }
        hashPos = s.find('#', hashPos);
    }
    // Also strip redundant "[房主] " if "房主" already present
    size_t brk = s.find("[房主] ");
    if (brk != std::string::npos) s.replace(brk, strlen("[房主] "), "房主 ");
    return sanitizeForSwitchFont(s);
}

// Truncates a UTF-8 string cleanly to maxChars codepoints so long names never overflow badges
static std::string truncateUtf8(const std::string& s, int maxCodepoints) {
    std::string clean = cleanPeerLabel(s);
    int count = 0;
    size_t i = 0;
    while (i < clean.size()) {
        if (count >= maxCodepoints) {
            return clean.substr(0, i) + "..";
        }
        unsigned char c = (unsigned char)clean[i];
        if (c < 0x80) i += 1;
        else if ((c & 0xE0) == 0xC0) i += 2;
        else if ((c & 0xF0) == 0xE0) i += 3;
        else i += 4;
        count++;
    }
    return clean;
}

// ============================================================================
// Helper: Texture & Smooth Scanline Anti-Aliased Geometry Rendering
// ============================================================================
static SDL_Texture* getTexture(const std::string& path) {
    auto it = gTexCache.find(path);
    if (it != gTexCache.end()) return it->second;
    SDL_Surface* surf = IMG_Load(path.c_str());
    if (!surf) {
        gTexCache[path] = nullptr;
        return nullptr;
    }
    SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "1");
    SDL_Texture* tex = SDL_CreateTextureFromSurface(gRenderer, surf);
    SDL_FreeSurface(surf);
    gTexCache[path] = tex;
    return tex;
}

static void drawImage(const std::string& path, int x, int y, int w, int h) {
    SDL_Texture* tex = getTexture(path);
    if (tex) {
        SDL_Rect dst = {x, y, w, h};
        SDL_RenderCopy(gRenderer, tex, nullptr, &dst);
    }
}

static void drawRoundedRectFill(int x, int y, int w, int h, int rad, SDL_Color c) {
    if (w <= 0 || h <= 0) return;
    int r = std::min(rad, std::min(w / 2, h / 2));
    SDL_SetRenderDrawBlendMode(gRenderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(gRenderer, c.r, c.g, c.b, c.a);
    if (r <= 1) {
        SDL_Rect rc = {x, y, w, h};
        SDL_RenderFillRect(gRenderer, &rc);
        return;
    }
    SDL_Rect mid = {x, y + r, w, h - 2 * r};
    SDL_RenderFillRect(gRenderer, &mid);
    for (int dy = 0; dy < r; ++dy) {
        double yd = (double)r - 0.5 - (double)dy;
        int dx = (int)std::round((double)r - std::sqrt(std::max(0.0, (double)(r * r) - yd * yd)));
        SDL_RenderDrawLine(gRenderer, x + dx, y + dy, x + w - 1 - dx, y + dy);
        SDL_RenderDrawLine(gRenderer, x + dx, y + h - 1 - dy, x + w - 1 - dx, y + h - 1 - dy);
    }
}

// Smooth scanline-filled rounded border (ZERO gaps along corners!)
static void drawRoundedRectOutline(int x, int y, int w, int h, int rad, SDL_Color c, int thickness = 2) {
    if (w <= 0 || h <= 0 || thickness <= 0) return;
    int r = std::min(rad, std::min(w / 2, h / 2));
    SDL_SetRenderDrawBlendMode(gRenderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(gRenderer, c.r, c.g, c.b, c.a);
    if (r <= 1) {
        for (int t = 0; t < thickness; ++t) {
            SDL_Rect rc = {x + t, y + t, w - 2 * t, h - 2 * t};
            SDL_RenderDrawRect(gRenderer, &rc);
        }
        return;
    }
    // Top, Bottom, Left, Right straight bars
    SDL_Rect topBar = {x + r, y, w - 2 * r, thickness};
    SDL_Rect botBar = {x + r, y + h - thickness, w - 2 * r, thickness};
    SDL_Rect lftBar = {x, y + r, thickness, h - 2 * r};
    SDL_Rect rgtBar = {x + w - thickness, y + r, thickness, h - 2 * r};
    SDL_RenderFillRect(gRenderer, &topBar);
    SDL_RenderFillRect(gRenderer, &botBar);
    SDL_RenderFillRect(gRenderer, &lftBar);
    SDL_RenderFillRect(gRenderer, &rgtBar);

    // 4 Corner rings filled with horizontal scanlines so there are never any pixel gaps
    int rIn = std::max(0, r - thickness);
    for (int dy = 0; dy < r; ++dy) {
        double ydOut = (double)r - 0.5 - (double)dy;
        int xOut = (int)std::round((double)r - std::sqrt(std::max(0.0, (double)(r * r) - ydOut * ydOut)));
        int xIn = r;
        if (dy >= thickness && rIn > 0) {
            double ydIn = (double)rIn - 0.5 - (double)(dy - thickness);
            if (ydIn > 0.0) {
                xIn = thickness + (int)std::round((double)rIn - std::sqrt(std::max(0.0, (double)(rIn * rIn) - ydIn * ydIn)));
            } else {
                xIn = thickness;
            }
        }
        if (xIn < xOut) xIn = xOut;
        // Top-left & Top-right corner scanlines
        SDL_RenderDrawLine(gRenderer, x + xOut, y + dy, x + xIn, y + dy);
        SDL_RenderDrawLine(gRenderer, x + w - 1 - xIn, y + dy, x + w - 1 - xOut, y + dy);
        // Bottom-left & Bottom-right corner scanlines
        SDL_RenderDrawLine(gRenderer, x + xOut, y + h - 1 - dy, x + xIn, y + h - 1 - dy);
        SDL_RenderDrawLine(gRenderer, x + w - 1 - xIn, y + h - 1 - dy, x + w - 1 - xOut, y + h - 1 - dy);
    }
}

[[maybe_unused]] static void drawRectFill(int x, int y, int w, int h, SDL_Color c) {
    drawRoundedRectFill(x, y, w, h, 10, c);
}

[[maybe_unused]] static void drawRectOutline(int x, int y, int w, int h, SDL_Color c, int thickness = 2) {
    drawRoundedRectOutline(x, y, w, h, 10, c, thickness);
}

struct MainCachedText {
    SDL_Texture* tex = nullptr;
    int w = 0;
    int h = 0;
};
static std::map<std::string, MainCachedText> gMainTextCache;

static void clearMainTextCache() {
    for (auto& kv : gMainTextCache) {
        if (kv.second.tex) SDL_DestroyTexture(kv.second.tex);
    }
    gMainTextCache.clear();
}

static int drawText(TTF_Font* font, const std::string& rawText, int x, int y, SDL_Color col, bool center = false, bool rightAlign = false) {
    if (!font) return 0;
    std::string text = sanitizeForSwitchFont(rawText);
    if (text.empty()) return 0;
    int fTag = (font == gFontSmall) ? 0 : ((font == gFontMed) ? 1 : ((font == gFontLarge) ? 2 : 3));
    char kbuf[48];
    snprintf(kbuf, sizeof(kbuf), "%d_%u_%u_%u_", fTag, (unsigned)col.r, (unsigned)col.g, (unsigned)col.b);
    std::string key = std::string(kbuf) + text;

    auto it = gMainTextCache.find(key);
    if (it == gMainTextCache.end()) {
        if (gMainTextCache.size() > 380) clearMainTextCache();
        SDL_Surface* surf = TTF_RenderUTF8_Blended(font, text.c_str(), {col.r, col.g, col.b, 255});
        if (!surf) return 0;
        SDL_Texture* tex = SDL_CreateTextureFromSurface(gRenderer, surf);
        MainCachedText ct{tex, surf->w, surf->h};
        SDL_FreeSurface(surf);
        auto ins = gMainTextCache.emplace(std::move(key), ct);
        it = ins.first;
    }
    const MainCachedText& ct = it->second;
    if (!ct.tex) return 0;
    SDL_SetTextureAlphaMod(ct.tex, col.a);
    SDL_Rect dst = {x, y, ct.w, ct.h};
    if (center) dst.x -= ct.w / 2;
    else if (rightAlign) dst.x -= ct.w;
    SDL_RenderCopy(gRenderer, ct.tex, nullptr, &dst);
    return ct.w;
}

// ============================================================================
// Rummikub Crisp Audio Synthesizer (SDL2 QueueAudio) + Fixed Special Joker Sound
// ============================================================================
namespace RmkSoundFX {
    static SDL_AudioDeviceID sAudioDev = 0;

    inline void initAudio() {
        if (sAudioDev != 0) return;
        SDL_AudioSpec want, have;
        SDL_zero(want);
        want.freq = 44100;
        want.format = AUDIO_S16SYS;
        want.channels = 1;
        want.samples = 1024;
        want.callback = nullptr;
        sAudioDev = SDL_OpenAudioDevice(nullptr, 0, &want, &have, 0);
        if (sAudioDev != 0) {
            SDL_PauseAudioDevice(sAudioDev, 0);
        }
    }

    struct NoteSeg {
        double freq;
        double durSec;
        double gapSec;
        double vol;
        bool harmonic;
    };

    inline void playNotes(const std::vector<NoteSeg>& notes) {
        initAudio();
        if (sAudioDev == 0) return;
        const int sr = 44100;
        std::vector<int16_t> pcm;
        for (const auto& n : notes) {
            int nSamp = std::max(1, (int)(n.durSec * sr));
            int gSamp = std::max(0, (int)(n.gapSec * sr));
            for (int i = 0; i < nSamp; ++i) {
                double t = (double)i / (double)sr;
                double attack = std::min(1.0, (double)i / (0.004 * sr));
                double decay = std::exp(-4.2 * (double)i / (double)nSamp);
                double env = attack * decay;
                double sig = std::sin(2.0 * M_PI * n.freq * t);
                if (n.harmonic) {
                    sig = 0.62 * sig
                        + 0.26 * std::sin(2.0 * M_PI * (n.freq * 2.0) * t)
                        + 0.12 * std::sin(2.0 * M_PI * (n.freq * 3.0) * t);
                }
                int val = (int)(sig * env * n.vol * 32767.0);
                pcm.push_back((int16_t)std::max(-32767, std::min(32767, val)));
            }
            for (int i = 0; i < gSamp; ++i) pcm.push_back(0);
        }
        if (!pcm.empty()) {
            SDL_ClearQueuedAudio(sAudioDev);
            SDL_QueueAudio(sAudioDev, pcm.data(), (Uint32)(pcm.size() * sizeof(int16_t)));
        }
    }

    inline void shutdownAudio() {
        if (sAudioDev != 0) {
            SDL_CloseAudioDevice(sAudioDev);
            sAudioDev = 0;
        }
    }

    inline void playClick()    { playNotes({{980.0, 0.032, 0.0, 0.25, false}}); }
    inline void playSnap()     { playNotes({{660.0, 0.040, 0.008, 0.28, true}, {880.0, 0.065, 0.0, 0.30, true}}); }
    inline void playSplit()    { playNotes({{784.0, 0.045, 0.010, 0.28, true}, {587.33, 0.045, 0.010, 0.28, true}, {1046.5, 0.075, 0.0, 0.32, true}}); }
    inline void playDraw()     { playNotes({{523.25, 0.048, 0.008, 0.26, true}, {659.25, 0.070, 0.0, 0.28, true}}); }
    inline void playOrganize() { playNotes({{523.25, 0.040, 0.008, 0.24, true}, {659.25, 0.040, 0.008, 0.26, true}, {783.99, 0.065, 0.0, 0.28, true}}); }
    inline void playUndo()     { playNotes({{659.25, 0.045, 0.008, 0.25, false}, {493.88, 0.065, 0.0, 0.25, false}}); }
    inline void playCommit()   { playNotes({{523.25, 0.055, 0.010, 0.30, true}, {659.25, 0.055, 0.010, 0.32, true}, {783.99, 0.055, 0.010, 0.34, true}, {1046.5, 0.140, 0.0, 0.38, true}}); }
    inline void playWin()      { playNotes({{523.25, 0.07, 0.015, 0.34, true}, {659.25, 0.07, 0.015, 0.34, true}, {783.99, 0.07, 0.015, 0.36, true}, {1046.5, 0.11, 0.02, 0.38, true}, {1318.5, 0.22, 0.0, 0.42, true}}); }

    // Fixed Special Sound Effect Exclusively for Acquiring a Joker Tile (拿到百搭牌固定专属音效)
    // Signature 6-note sparkling crystal bell fanfare (C5 -> E5 -> G5 -> B5 -> C6 -> E6)
    inline void playJokerAcquired() {
        playNotes({
            {523.25, 0.055, 0.010, 0.38, true},
            {659.25, 0.055, 0.010, 0.40, true},
            {783.99, 0.055, 0.010, 0.42, true},
            {987.77, 0.065, 0.010, 0.44, true},
            {1046.50, 0.080, 0.012, 0.46, true},
            {1318.51, 0.240, 0.000, 0.50, true}
        });
    }
}

// ============================================================================
// Crisp Vector Icons for Switch UI (6-Point Snowflake, 5-Point Star, Ring, Chevron)
// ============================================================================
static void drawThickLine(int x1, int y1, int x2, int y2, SDL_Color col, int thickness = 2) {
    SDL_SetRenderDrawBlendMode(gRenderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(gRenderer, col.r, col.g, col.b, col.a);
    SDL_RenderDrawLine(gRenderer, x1, y1, x2, y2);
    for (int t = 1; t < thickness; ++t) {
        int off = (t % 2 == 1) ? ((t + 1) / 2) : -(t / 2);
        if (std::abs(x2 - x1) >= std::abs(y2 - y1)) {
            SDL_RenderDrawLine(gRenderer, x1, y1 + off, x2, y2 + off);
        } else {
            SDL_RenderDrawLine(gRenderer, x1 + off, y1, x2 + off, y2);
        }
    }
}

static void drawSnowflakeIcon(int cx, int cy, int r, SDL_Color col) {
    SDL_SetRenderDrawBlendMode(gRenderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(gRenderer, col.r, col.g, col.b, col.a);
    for (int i = 0; i < 6; ++i) {
        double ang = i * M_PI / 3.0 - M_PI / 2.0;
        int ex = cx + (int)std::round(std::cos(ang) * r);
        int ey = cy + (int)std::round(std::sin(ang) * r);
        drawThickLine(cx, cy, ex, ey, col, 2);
        // Chevron V-branches at 60% radius
        double bx = cx + std::cos(ang) * (r * 0.58);
        double by = cy + std::sin(ang) * (r * 0.58);
        double bLen = r * 0.38;
        int lx = (int)std::round(bx + std::cos(ang - M_PI / 3.2) * bLen);
        int ly = (int)std::round(by + std::sin(ang - M_PI / 3.2) * bLen);
        int rx = (int)std::round(bx + std::cos(ang + M_PI / 3.2) * bLen);
        int ry = (int)std::round(by + std::sin(ang + M_PI / 3.2) * bLen);
        SDL_RenderDrawLine(gRenderer, (int)std::round(bx), (int)std::round(by), lx, ly);
        SDL_RenderDrawLine(gRenderer, (int)std::round(bx), (int)std::round(by), rx, ry);
    }
    SDL_Rect core = {cx - 1, cy - 1, 3, 3};
    SDL_RenderFillRect(gRenderer, &core);
}

static void drawStarIcon(int cx, int cy, int rOuter, int rInner, SDL_Color col) {
    SDL_SetRenderDrawBlendMode(gRenderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(gRenderer, col.r, col.g, col.b, col.a);
    int vx[10], vy[10];
    for (int i = 0; i < 10; ++i) {
        double ang = -M_PI / 2.0 + i * M_PI / 5.0;
        double rad = (i % 2 == 0) ? rOuter : rInner;
        vx[i] = cx + (int)std::round(std::cos(ang) * rad);
        vy[i] = cy + (int)std::round(std::sin(ang) * rad);
    }
    for (int y = cy - rOuter; y <= cy + rOuter; ++y) {
        std::vector<int> nodes;
        int j = 9;
        for (int i = 0; i < 10; ++i) {
            if ((vy[i] < y && vy[j] >= y) || (vy[j] < y && vy[i] >= y)) {
                nodes.push_back(vx[i] + (y - vy[i]) * (vx[j] - vx[i]) / (vy[j] - vy[i]));
            }
            j = i;
        }
        std::sort(nodes.begin(), nodes.end());
        for (size_t k = 0; k + 1 < nodes.size(); k += 2) {
            SDL_RenderDrawLine(gRenderer, nodes[k], y, nodes[k + 1], y);
        }
    }
}

static void drawCircularProgressRing(int cx, int cy, int r, int thickness, float progress, SDL_Color ringCol, SDL_Color trackCol) {
    SDL_SetRenderDrawBlendMode(gRenderer, SDL_BLENDMODE_BLEND);
    int steps = 96;
    int activeSteps = (int)std::round(std::max(0.0f, std::min(1.0f, progress)) * steps);
    for (int s = 0; s < steps; ++s) {
        double a1 = -M_PI / 2.0 + (2.0 * M_PI * s) / steps;
        double a2 = -M_PI / 2.0 + (2.0 * M_PI * (s + 1)) / steps;
        SDL_Color c = (s < activeSteps) ? ringCol : trackCol;
        for (int dr = 0; dr < thickness; ++dr) {
            double rad = r - dr;
            int x1 = cx + (int)std::round(std::cos(a1) * rad);
            int y1 = cy + (int)std::round(std::sin(a1) * rad);
            int x2 = cx + (int)std::round(std::cos(a2) * rad);
            int y2 = cy + (int)std::round(std::sin(a2) * rad);
            SDL_SetRenderDrawColor(gRenderer, c.r, c.g, c.b, c.a);
            SDL_RenderDrawLine(gRenderer, x1, y1, x2, y2);
        }
    }
}

static void drawDoubleChevronLeft(int cx, int cy, int sz, SDL_Color col) {
    drawThickLine(cx, cy - sz, cx - sz, cy, col, 2);
    drawThickLine(cx - sz, cy, cx, cy + sz, col, 2);
    drawThickLine(cx + sz, cy - sz, cx, cy, col, 2);
    drawThickLine(cx, cy, cx + sz, cy + sz, col, 2);
}

// ============================================================================
// Switch System On-Screen Keyboard (Swkbd) for Room Code & Nickname Input
// ============================================================================
static void openSwitchRoomCodeKeyboard() {
    SwkbdConfig kbd;
    Result rc = swkbdCreate(&kbd, 0);
    if (R_SUCCEEDED(rc)) {
        swkbdConfigMakePresetDefault(&kbd);
        swkbdConfigSetHeaderText(&kbd, "请输入放课后棋牌室房间号 (与 iOS / Android 相同)");
        swkbdConfigSetSubText(&kbd, "例如: 900 或 888");
        swkbdConfigSetInitialText(&kbd, gRoomCode.c_str());
        swkbdConfigSetStringLenMax(&kbd, 12);
        char outBuf[32] = {0};
        if (R_SUCCEEDED(swkbdShow(&kbd, outBuf, sizeof(outBuf)))) {
            if (strlen(outBuf) > 0) {
                gRoomCode = outBuf;
                gStatusBanner = "已设置房间号: " + gRoomCode;
            }
        }
        swkbdClose(&kbd);
    }
}

static void openSwitchNicknameKeyboard() {
    SwkbdConfig kbd;
    Result rc = swkbdCreate(&kbd, 0);
    if (R_SUCCEEDED(rc)) {
        swkbdConfigMakePresetDefault(&kbd);
        swkbdConfigSetHeaderText(&kbd, "请输入 Switch 联机昵称");
        swkbdConfigSetSubText(&kbd, "例如: TomySwitch");
        swkbdConfigSetInitialText(&kbd, gMyDisplayName.c_str());
        swkbdConfigSetStringLenMax(&kbd, 16);
        char outBuf[32] = {0};
        if (R_SUCCEEDED(swkbdShow(&kbd, outBuf, sizeof(outBuf)))) {
            std::string cleaned = cleanPeerLabel(outBuf);
            if (!cleaned.empty()) {
                std::string oldPeer = gMyPeerName;
                gMyDisplayName = cleaned;
                size_t hPos = oldPeer.rfind('#');
                std::string suffix = (hPos != std::string::npos) ? oldPeer.substr(hPos) : ("#" + std::to_string(100 + (rand() % 900)));
                gMyPeerName = gMyDisplayName + suffix;
                for (auto& rp : gRoomPeers) {
                    if (rp.name == oldPeer) {
                        rp.name = gMyPeerName;
                        rp.displayName = gMyDisplayName;
                    }
                }
                gStatusBanner = "已修改本机昵称: " + gMyDisplayName;
            }
        }
        swkbdClose(&kbd);
    }
}

// ============================================================================
// Cross-Platform WebSocket Sync (wss://azusa.online/ddz)
// ============================================================================
static std::string wireRoomCode() {
    return (gSelectedGame == 1) ? ("MJ_" + gRoomCode) : ((gSelectedGame == 2) ? ("RMK_" + gRoomCode) : gRoomCode);
}

static void sendJoinRequestPacket() {
    std::string rc = wireRoomCode();
    int maxP = (gSelectedGame == 0) ? 3 : ((gSelectedGame == 1) ? 4 : gRmkRoomPlayerCount);
    std::string gType = (gSelectedGame == 0) ? "doudizhu" : ((gSelectedGame == 1) ? "mahjong" : "rummikub");
    std::string j = "{\"kind\":\"joinRequest\",\"roomCode\":\"" + MiniJson::esc(rc) +
                    "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                    "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                    ",\"maxPlayers\":" + std::to_string(maxP) +
                    ",\"gameType\":\"" + gType + "\"" +
                    ",\"senderQQCoins\":" + std::to_string(myCurrentCoins()) +
                    (!gQqToken.empty() ? (",\"qqToken\":\"" + MiniJson::esc(gQqToken) + "\"") : "") + "}";
    gWs.sendText(j);
}

static int activeLobbyCapMultiplier() {
    return (gSelectedGame == 1) ? gMjMaxMultiplier : gDdzMaxMultiplier;
}

static void broadcastRoomRoster() {
    if (!gIsOnlineRoom || !gWs.isConnected() || !gIsRoomAuthority) return;
    std::string peersArr = "[";
    for (size_t i = 0; i < gRoomPeers.size(); ++i) {
        if (i > 0) peersArr += ",";
        std::string disp = cleanPeerLabel(gRoomPeers[i].displayName.empty() ? gRoomPeers[i].name : gRoomPeers[i].displayName);
        peersArr += "{\"name\":\"" + MiniJson::esc(gRoomPeers[i].name) +
                    "\",\"charId\":" + std::to_string(gRoomPeers[i].charId) +
                    ",\"displayName\":\"" + MiniJson::esc(disp) + "\"}";
    }
    peersArr += "]";
    int activeAnte = RoomRulesHelper::normalizeAnte(gCoinAnte);
    int activeCap = RoomRulesHelper::normalizeCap(activeLobbyCapMultiplier());
    std::string pkt = "{\"kind\":\"roomRoster\",\"roomCode\":\"" + MiniJson::esc(wireRoomCode()) +
                      "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                      "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                      ",\"hostPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                      "\",\"ante\":" + std::to_string(activeAnte) +
                      ",\"coinAnte\":" + std::to_string(activeAnte) +
                      ",\"baseScore\":" + std::to_string(activeAnte) +
                      ",\"maxMultiplier\":" + std::to_string(activeCap) +
                      ",\"capMultiplier\":" + std::to_string(activeCap) +
                      ",\"roomPeers\":" + peersArr + "}";
    gWs.sendText(pkt);
}

static void broadcastDdzState() {
    if (!gIsOnlineRoom || !gWs.isConnected()) return;
    std::string peersArr = "[";
    for (size_t i = 0; i < gRoomPeers.size(); ++i) {
        if (i > 0) peersArr += ",";
        std::string disp = cleanPeerLabel(gRoomPeers[i].displayName.empty() ? gRoomPeers[i].name : gRoomPeers[i].displayName);
        peersArr += "{\"name\":\"" + MiniJson::esc(gRoomPeers[i].name) +
                    "\",\"charId\":" + std::to_string(gRoomPeers[i].charId) +
                    ",\"displayName\":\"" + MiniJson::esc(disp) + "\"}";
    }
    peersArr += "]";

    std::string seatsArr = "[";
    for (size_t i = 0; i < gDdzSeats.size(); ++i) {
        if (i > 0) seatsArr += ",";
        seatsArr += gDdzSeats[i].toJson();
    }
    seatsArr += "]";

    std::string holeArr = "[";
    for (size_t i = 0; i < gDdzHoleCards.size(); ++i) {
        if (i > 0) holeArr += ",";
        holeArr += gDdzHoleCards[i].toJson();
    }
    holeArr += "]";

    int activeAnte = RoomRulesHelper::normalizeAnte(gCoinAnte);
    int activeCap = RoomRulesHelper::normalizeCap(gDdzMaxMultiplier);
    std::string pkt = "{\"kind\":\"stateSync\",\"roomCode\":\"" + MiniJson::esc(gRoomCode) +
                      "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                      "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                      ",\"hostPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                      "\",\"roomPeers\":" + peersArr +
                      ",\"seats\":" + seatsArr +
                      ",\"holeCards\":" + holeArr +
                      ",\"phase\":\"" + gDdzPhase + "\"" +
                      ",\"currentTurnSeat\":" + std::to_string(gDdzTurnSeat) +
                      ",\"highestBid\":" + std::to_string(gDdzHighestBid) +
                      ",\"highestBidderSeat\":" + std::to_string(gDdzHighestBidder) +
                      ",\"bidsCount\":" + std::to_string(gDdzBidsCount) +
                      ",\"multiplier\":" + std::to_string(gDdzMultiplier) +
                      ",\"maxMultiplier\":" + std::to_string(activeCap) +
                      ",\"capMultiplier\":" + std::to_string(activeCap) +
                      ",\"lastPlaySeat\":" + std::to_string(gDdzLastPlaySeat) +
                      (gDdzLastValid.category != "invalid" ? (",\"lastValidHand\":" + gDdzLastValid.toJson()) : "") +
                      (gDdzWinnerSeat >= 0 ? (",\"winnerSeat\":" + std::to_string(gDdzWinnerSeat)) : "") +
                      ",\"currentRound\":" + std::to_string(gDdzRound) +
                      ",\"totalRounds\":" + std::to_string(gDdzTotalRounds) +
                      ",\"baseScore\":" + std::to_string(activeAnte) +
                      ",\"ante\":" + std::to_string(activeAnte) +
                      ",\"coinAnte\":" + std::to_string(activeAnte) +
                      ",\"statusBanner\":\"" + MiniJson::esc(gStatusBanner) + "\"}";
    gWs.sendText(pkt);
}

static void broadcastMjState() {
    if (!gIsOnlineRoom || !gWs.isConnected()) return;
    std::string peersArr = "[";
    for (size_t i = 0; i < gRoomPeers.size(); ++i) {
        if (i > 0) peersArr += ",";
        std::string disp = cleanPeerLabel(gRoomPeers[i].displayName.empty() ? gRoomPeers[i].name : gRoomPeers[i].displayName);
        peersArr += "{\"name\":\"" + MiniJson::esc(gRoomPeers[i].name) +
                    "\",\"charId\":" + std::to_string(gRoomPeers[i].charId) +
                    ",\"displayName\":\"" + MiniJson::esc(disp) + "\"}";
    }
    peersArr += "]";

    std::string seatsArr = "[";
    for (size_t i = 0; i < gMjSeats.size(); ++i) {
        if (i > 0) seatsArr += ",";
        seatsArr += gMjSeats[i].toJson();
    }
    seatsArr += "]";

    int activeAnte = RoomRulesHelper::normalizeAnte(gCoinAnte);
    int activeCap = RoomRulesHelper::normalizeCap(gMjMaxMultiplier);
    std::string pkt = "{\"kind\":\"stateSync\",\"roomCode\":\"MJ_" + MiniJson::esc(gRoomCode) +
                      "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                      "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                      ",\"maxPlayers\":4,\"gameType\":\"mahjong\"" +
                      ",\"hostPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                      "\",\"roomPeers\":" + peersArr +
                      ",\"seats\":" + seatsArr +
                      ",\"wallCount\":" + std::to_string(gMjWallCount) +
                      ",\"phase\":\"" + gMjPhase + "\"" +
                      ",\"currentTurnSeat\":" + std::to_string(gMjTurnSeat) +
                      (!gMjDrawnTileId.empty() ? (",\"drawnTileId\":\"" + MiniJson::esc(gMjDrawnTileId) + "\"") : "") +
                      (gMjWinnerSeat >= 0 ? (",\"winnerSeat\":" + std::to_string(gMjWinnerSeat)) : "") +
                      ",\"winReason\":\"" + MiniJson::esc(gMjWinReason) + "\"" +
                      ",\"multiplier\":" + std::to_string(gMjMultiplier) +
                      ",\"maxMultiplier\":" + std::to_string(activeCap) +
                      ",\"capMultiplier\":" + std::to_string(activeCap) +
                      ",\"currentRound\":" + std::to_string(gMjRound) +
                      ",\"totalRounds\":" + std::to_string(gMjTotalRounds) +
                      ",\"baseScore\":" + std::to_string(activeAnte) +
                      ",\"ante\":" + std::to_string(activeAnte) +
                      ",\"coinAnte\":" + std::to_string(activeAnte) +
                      ",\"statusBanner\":\"" + MiniJson::esc(gStatusBanner) + "\"}";
    gWs.sendText(pkt);
}

static void syncLobbyRulesIfAuthority() {
    if (!gIsOnlineRoom || !gWs.isConnected() || !gIsRoomAuthority) return;
    broadcastRoomRoster();
    if (gSelectedGame == 0) broadcastDdzState();
    else if (gSelectedGame == 1) broadcastMjState();
}

static void selectLobbyAnte(int ante) {
    if (gIsOnlineRoom && gWs.isConnected() && !gIsRoomAuthority) {
        gStatusBanner = "[提示] 仅房主可修改底注与封顶倍数，当前已同步房主规则";
        RmkSoundFX::playUndo();
        return;
    }
    int norm = RoomRulesHelper::normalizeAnte(ante);
    gCoinAnte = norm;
    gDdzBaseScore = norm;
    gMjBaseScore = norm;
    RmkSoundFX::playClick();
    gStatusBanner = "已设置房间规则：底注 " + RoomRulesHelper::formatAnteZh(gCoinAnte) +
                    " · 封顶 " + RoomRulesHelper::formatCapZh(activeLobbyCapMultiplier());
    syncLobbyRulesIfAuthority();
}

static void selectLobbyCapMultiplier(int cap) {
    if (gIsOnlineRoom && gWs.isConnected() && !gIsRoomAuthority) {
        gStatusBanner = "[提示] 仅房主可修改底注与封顶倍数，当前已同步房主规则";
        RmkSoundFX::playUndo();
        return;
    }
    int norm = RoomRulesHelper::normalizeCap(cap);
    if (gSelectedGame == 1) gMjMaxMultiplier = norm;
    else gDdzMaxMultiplier = norm;
    RmkSoundFX::playClick();
    gStatusBanner = "已设置房间规则：底注 " + RoomRulesHelper::formatAnteZh(gCoinAnte) +
                    " · 封顶 " + RoomRulesHelper::formatCapZh(norm);
    syncLobbyRulesIfAuthority();
}

// ============================================================================
// Lobby Seat Builder (Uses cleanPeerLabel so '#365' never appears!)
// ============================================================================
static void rebuildLobbySeats() {
    if (gRoomPeers.empty()) {
        gRoomPeers.push_back({gMyPeerName, gMyCharId, gMyDisplayName});
    } else {
        for (auto& rp : gRoomPeers) {
            if (rp.name == gMyPeerName) {
                rp.charId = gMyCharId;
                rp.displayName = gMyDisplayName;
            } else if (rp.displayName.empty()) {
                rp.displayName = cleanPeerLabel(rp.name);
            } else {
                rp.displayName = cleanPeerLabel(rp.displayName);
            }
        }
    }
    gIsRoomAuthority = (gRoomPeers.front().name == gMyPeerName);

    // Doudizhu 3 seats (AI always displays 1000 coins and never settles coins with humans)
    std::set<int> usedChars;
    for (int i = 0; i < 3; ++i) {
        int prevScore = (i < (int)gDdzSeats.size()) ? gDdzSeats[i].score : 1000;
        int prevQq = (i < (int)gDdzSeats.size()) ? gDdzSeats[i].qqCoins : -1;
        int prevSess = (i < (int)gDdzSeats.size()) ? gDdzSeats[i].sessionCoinDelta : 0;
        if (i < (int)gRoomPeers.size()) {
            bool isMe = (gRoomPeers[i].name == gMyPeerName);
            if (isMe) gDdzMySeat = i;
            usedChars.insert(gRoomPeers[i].charId);
            std::string cleanDisp = cleanPeerLabel(gRoomPeers[i].displayName.empty() ? gRoomPeers[i].name : gRoomPeers[i].displayName);
            std::string roleTag = (i == 0) ? "房主 " : (std::to_string(i + 1) + "号 ");
            int myC = isMe ? myCurrentCoins() : ((prevQq >= 0) ? prevQq : prevScore);
            gDdzSeats[i] = {i, roleTag + cleanDisp,
                            gRoomPeers[i].charId, false, gRoomPeers[i].name, {}, false, "", {}, myC, myC, prevSess, 0};
        } else {
            int aiChar = 1;
            for (int c = 1; c <= 5; ++c) if (!usedChars.count(c)) { aiChar = c; usedChars.insert(c); break; }
            gDdzSeats[i] = {i, getCharacterName(aiChar) + " (AI)", aiChar, true, "AI_" + std::to_string(i), {}, false, "", {}, 1000, -1, 0, 0};
        }
    }

    // Mahjong 4 seats (AI always displays 1000 coins and never settles coins with humans)
    usedChars.clear();
    for (int i = 0; i < 4; ++i) {
        int prevScore = (i < (int)gMjSeats.size()) ? gMjSeats[i].score : 1000;
        int prevQq = (i < (int)gMjSeats.size()) ? gMjSeats[i].qqCoins : -1;
        int prevSess = (i < (int)gMjSeats.size()) ? gMjSeats[i].sessionCoinDelta : 0;
        if (i < (int)gRoomPeers.size()) {
            bool isMe = (gRoomPeers[i].name == gMyPeerName);
            if (isMe) gMjMySeat = i;
            usedChars.insert(gRoomPeers[i].charId);
            std::string cleanDisp = cleanPeerLabel(gRoomPeers[i].displayName.empty() ? gRoomPeers[i].name : gRoomPeers[i].displayName);
            std::string roleTag = (i == 0) ? "房主 " : (std::to_string(i + 1) + "号 ");
            int myC = isMe ? myCurrentCoins() : ((prevQq >= 0) ? prevQq : prevScore);
            gMjSeats[i] = {i, roleTag + cleanDisp, gRoomPeers[i].charId, false, gRoomPeers[i].name, {}, {}, {}, myC, (i == 0), "", myC, prevSess, 0};
        } else {
            int aiChar = 1;
            for (int c = 1; c <= 5; ++c) if (!usedChars.count(c)) { aiChar = c; usedChars.insert(c); break; }
            gMjSeats[i] = {i, getCharacterName(aiChar) + " (AI)", aiChar, true, "AI_" + std::to_string(i), {}, {}, {}, 1000, (i == 0), "", -1, 0, 0};
        }
    }

    // Rummikub 2..4 seats (Dynamic gRmkRoomPlayerCount, humans replace AI; AI always displays 1000 coins!)
    usedChars.clear();
    int rmkCnt = std::max(2, std::min(4, gRmkRoomPlayerCount));
    std::vector<RmkSeat> newRmk(rmkCnt);
    for (int i = 0; i < rmkCnt; ++i) {
        int prevScore = (i < (int)gRmkSeats.size()) ? gRmkSeats[i].score : 1000;
        int prevQq = (i < (int)gRmkSeats.size()) ? gRmkSeats[i].qqCoins : -1;
        int prevSess = (i < (int)gRmkSeats.size()) ? gRmkSeats[i].sessionCoinDelta : 0;
        if (i < (int)gRoomPeers.size()) {
            bool isMe = (gRoomPeers[i].name == gMyPeerName);
            if (isMe) gRmkMySeat = i;
            usedChars.insert(gRoomPeers[i].charId);
            std::string cleanDisp = cleanPeerLabel(gRoomPeers[i].displayName.empty() ? gRoomPeers[i].name : gRoomPeers[i].displayName);
            std::string roleTag = (i == 0) ? "房主 " : (std::to_string(i + 1) + "号 ");
            int myC = isMe ? myCurrentCoins() : ((prevQq >= 0) ? prevQq : prevScore);
            newRmk[i] = {i, roleTag + cleanDisp, gRoomPeers[i].charId, false, gRoomPeers[i].name, {}, false, myC, myC, prevSess, 0};
        } else {
            int aiChar = 1;
            for (int c = 1; c <= 5; ++c) if (!usedChars.count(c)) { aiChar = c; usedChars.insert(c); break; }
            newRmk[i] = {i, getCharacterName(aiChar) + " (AI)", aiChar, true, "AI_" + std::to_string(i), {}, false, 1000, -1, 0, 0};
        }
    }
    gRmkSeats = newRmk;
    if (gRmkMySeat >= (int)gRmkSeats.size()) gRmkMySeat = 0;
}

static void startNewDoudizhuRound() {
    if (gIsOnlineRoom && !gIsRoomAuthority) return;
    loadQqBindingFromDisk();
    if (gIsOnlineRoom) refreshQqCoinsOnline();
    rebuildLobbySeats();
    gCardLiftAnim.clear();
    gDdzSettledThisRound = false;
    gDdzHintIdx = 0;

    std::vector<DdzCard> deck;
    const char* suits[] = {"♠", "♥", "♣", "♦"};
    for (int r = 3; r <= 15; ++r) {
        for (int s = 0; s < 4; ++s) {
            deck.push_back({std::string(suits[s]) + "_" + std::to_string(r), r, suits[s], false});
        }
    }
    deck.push_back({"joker_16", 16, "JOKER", false});
    deck.push_back({"joker_17", 17, "JOKER", false});

    std::mt19937 rng((unsigned int)time(nullptr) ^ SDL_GetTicks());
    std::shuffle(deck.begin(), deck.end(), rng);

    for (int i = 0; i < 3; ++i) {
        gDdzSeats[i].hand.assign(deck.begin() + i * 17, deck.begin() + (i + 1) * 17);
        std::sort(gDdzSeats[i].hand.begin(), gDdzSeats[i].hand.end(), [](const DdzCard& a, const DdzCard& b) {
            return a.rank > b.rank;
        });
        gDdzSeats[i].isLandlord = false;
        gDdzSeats[i].lastActionText = "";
        gDdzSeats[i].lastPlayedCards.clear();
        gDdzSeats[i].lastRoundCoinDelta = 0;
        if (gDdzSeats[i].isAI) {
            gDdzSeats[i].score = 1000;
            gDdzSeats[i].qqCoins = -1;
            gDdzSeats[i].sessionCoinDelta = 0;
        }
    }
    gDdzHoleCards.assign(deck.begin() + 51, deck.end());

    gDdzPhase = "bidding";
    gDdzTurnSeat = (gDdzRound - 1) % 3;
    gDdzHighestBid = 0;
    gDdzHighestBidder = -1;
    gDdzBidsCount = 0;
    gDdzMultiplier = 1;
    gDdzLastValid = DdzEvalHand();
    gDdzLastPlaySeat = -1;
    gDdzWinnerSeat = -1;
    gDdzCursor = 0;
    gDdzDealStartTick = SDL_GetTicks();
    gDdzTurnStartTick = SDL_GetTicks();
    gDdzAiNextTick = SDL_GetTicks() + 1800;
    gScreen = MODE_DDZ_TABLE;
    gStatusBanner = "发牌完成！轮到 [" + cleanPeerLabel(gDdzSeats[gDdzTurnSeat].name) + "] 叫地主";
    broadcastDdzState();
}

static void handleDdzBid(int seatIdx, int score) {
    if (gDdzPhase != "bidding" || seatIdx != gDdzTurnSeat || seatIdx < 0 || seatIdx >= 3) return;
    if (score > 0 && score <= gDdzHighestBid) {
        if (seatIdx == gDdzMySeat) gStatusBanner = "[注意] 必须叫比当前最高分 (" + std::to_string(gDdzHighestBid) + "分) 更高的分，或选不叫！";
        return;
    }
    if (gIsOnlineRoom && !gIsRoomAuthority && seatIdx == gDdzMySeat) {
        std::string pkt = "{\"kind\":\"bidAction\",\"roomCode\":\"" + MiniJson::esc(gRoomCode) +
                          "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                          "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                          ",\"bidScore\":" + std::to_string(score) + "}";
        gWs.sendText(pkt);
        return;
    }

    gDdzSeats[seatIdx].lastActionText = (score == 0) ? "不叫" : ("叫 " + std::to_string(score) + " 分");
    if (score > gDdzHighestBid) {
        gDdzHighestBid = score;
        gDdzHighestBidder = seatIdx;
        gDdzMultiplier = RoomRulesHelper::applyMultiplierCap(std::max(1, gDdzHighestBid), gDdzMaxMultiplier);
    }
    gDdzBidsCount++;

    if (score == 3 || gDdzBidsCount >= 3) {
        int landlord = (gDdzHighestBidder >= 0) ? gDdzHighestBidder : 0;
        if (gDdzHighestBid == 0) gDdzHighestBid = 1;
        gDdzMultiplier = RoomRulesHelper::applyMultiplierCap(gDdzHighestBid, gDdzMaxMultiplier);
        for (int i = 0; i < 3; ++i) {
            gDdzSeats[i].isLandlord = (i == landlord);
            gDdzSeats[i].lastActionText = "";
            gDdzSeats[i].lastPlayedCards.clear();
        }
        for (const auto& hc : gDdzHoleCards) {
            gDdzSeats[landlord].hand.push_back(hc);
        }
        std::sort(gDdzSeats[landlord].hand.begin(), gDdzSeats[landlord].hand.end(), [](const DdzCard& a, const DdzCard& b) {
            return a.rank > b.rank;
        });
        gDdzPhase = "playing";
        gDdzTurnSeat = landlord;
        gDdzTurnStartTick = SDL_GetTicks();
        gStatusBanner = "[" + cleanPeerLabel(gDdzSeats[landlord].name) + "] 成为地主！获得3张底牌，请先出牌";
    } else {
        gDdzTurnSeat = (gDdzTurnSeat + 1) % 3;
        gDdzTurnStartTick = SDL_GetTicks();
        gStatusBanner = "轮到 [" + cleanPeerLabel(gDdzSeats[gDdzTurnSeat].name) + "] 叫分 (当前最高: " + std::to_string(gDdzHighestBid) + "分)";
    }
    gDdzAiNextTick = SDL_GetTicks() + 1800;
    broadcastDdzState();
}

static void settleDdzCoinsHumanOnly(bool landlordWon) {
    if (gDdzSettledThisRound) return;
    gDdzSettledThisRound = true;
    gDdzMultiplier = RoomRulesHelper::applyMultiplierCap(gDdzMultiplier, gDdzMaxMultiplier);
    int humanCount = countRealHumansInSeats(gDdzSeats);
    for (int i = 0; i < 3; ++i) {
        gDdzSeats[i].lastRoundCoinDelta = 0;
        if (gDdzSeats[i].isAI) {
            // AI NEVER settles coins (no deduction, no reward) and always displays 1000 coins
            gDdzSeats[i].score = 1000;
            gDdzSeats[i].qqCoins = -1;
            gDdzSeats[i].sessionCoinDelta = 0;
        }
    }
    if (humanCount > 1) {
        int ante = RoomRulesHelper::normalizeAnte(gCoinAnte);
        int effMult = RoomRulesHelper::applyMultiplierCap(gDdzMultiplier, gDdzMaxMultiplier);
        int stake = ante * effMult;
        std::vector<int> winH, loseH;
        for (int i = 0; i < 3; ++i) {
            if (gDdzSeats[i].isAI) continue;
            if (gDdzSeats[i].isLandlord == landlordWon) winH.push_back(i);
            else loseH.push_back(i);
        }
        if (!winH.empty() && !loseH.empty()) {
            if (loseH.size() == 1 && winH.size() == 2) {
                gDdzSeats[loseH[0]].lastRoundCoinDelta = -(stake * 2);
                for (int w : winH) gDdzSeats[w].lastRoundCoinDelta = stake;
            } else if (winH.size() == 1 && loseH.size() == 2) {
                gDdzSeats[winH[0]].lastRoundCoinDelta = stake * 2;
                for (int l : loseH) gDdzSeats[l].lastRoundCoinDelta = -stake;
            } else {
                gDdzSeats[winH[0]].lastRoundCoinDelta = stake;
                gDdzSeats[loseH[0]].lastRoundCoinDelta = -stake;
            }
            for (int i = 0; i < 3; ++i) {
                if (gDdzSeats[i].isAI) continue;
                int d = gDdzSeats[i].lastRoundCoinDelta;
                gDdzSeats[i].sessionCoinDelta += d;
                if (i == gDdzMySeat) {
                    applyMyCoinDelta(d);
                    gDdzSeats[i].qqCoins = myCurrentCoins();
                    gDdzSeats[i].score = myCurrentCoins();
                } else {
                    int base = (gDdzSeats[i].qqCoins >= 0) ? gDdzSeats[i].qqCoins : gDdzSeats[i].score;
                    int nxt = std::max(0, base + d);
                    gDdzSeats[i].qqCoins = nxt;
                    gDdzSeats[i].score = nxt;
                }
            }
        }
    }
}

static void executeDdzPlay(int seatIdx, const DdzEvalHand& eval) {
    if (gDdzPhase != "playing" || seatIdx < 0 || seatIdx >= 3) return;
    auto& hand = gDdzSeats[seatIdx].hand;
    for (const auto& pc : eval.cards) {
        auto it = std::find_if(hand.begin(), hand.end(), [&](const DdzCard& c) { return c.id == pc.id; });
        if (it != hand.end()) hand.erase(it);
    }
    if (eval.category == "bomb" || eval.category == "rocket") {
        int doubled = (gDdzMultiplier > 500000000) ? gDdzMultiplier : (gDdzMultiplier * 2);
        int cappedNext = RoomRulesHelper::applyMultiplierCap(doubled, gDdzMaxMultiplier);
        bool hitCap = (gDdzMaxMultiplier > 0 && doubled >= gDdzMaxMultiplier);
        gDdzMultiplier = cappedNext;
        std::string prefix = (eval.category == "rocket") ? "王炸!" : "炸弹!";
        gDdzVfxText = hitCap ? (prefix + " 封顶x" + std::to_string(gDdzMultiplier))
                             : (prefix + " 倍率x" + std::to_string(gDdzMultiplier));
        gDdzVfxTick = SDL_GetTicks();
    } else if (eval.category == "airplane") {
        gDdzVfxText = "飞机起飞!";
        gDdzVfxTick = SDL_GetTicks();
    }
    gDdzSeats[seatIdx].lastPlayedCards = eval.cards;
    gDdzSeats[seatIdx].lastActionText = eval.labelZh();
    gDdzLastValid = eval;
    gDdzLastPlaySeat = seatIdx;
    gDdzHintIdx = 0;

    // Trigger 60fps card flight animation for local and AI plays
    gDdzPlayFlightCards = eval.cards;
    gDdzPlayFlightSeat = seatIdx;
    gDdzPlayFlightTick = SDL_GetTicks();
    RmkSoundFX::playSnap();

    if (seatIdx == gDdzMySeat && gDdzCursor >= (int)hand.size()) {
        gDdzCursor = std::max(0, (int)hand.size() - 1);
    }

    if (hand.empty()) {
        gDdzPhase = "roundOver";
        gDdzWinnerSeat = seatIdx;
        bool landlordWon = gDdzSeats[seatIdx].isLandlord;
        settleDdzCoinsHumanOnly(landlordWon);
        RmkSoundFX::playWin();
        int humanCount = countRealHumansInSeats(gDdzSeats);
        if (humanCount > 1) {
            int myDelta = (gDdzMySeat >= 0 && gDdzMySeat < 3) ? gDdzSeats[gDdzMySeat].lastRoundCoinDelta : 0;
            gStatusBanner = "本局结束！[" + cleanPeerLabel(gDdzSeats[seatIdx].name) + "] 获胜 (" + (landlordWon ? "地主胜" : "农民胜") + ") · 真人金币 " + formatCoinDelta(myDelta);
        } else {
            gStatusBanner = "本局结束！[" + cleanPeerLabel(gDdzSeats[seatIdx].name) + "] 获胜 (" + (landlordWon ? "地主胜" : "农民胜") + ") · 练习局不扣不加金币";
        }
    } else {
        gDdzTurnSeat = (seatIdx + 1) % 3;
        gDdzSeats[gDdzTurnSeat].lastPlayedCards.clear();
        gDdzSeats[gDdzTurnSeat].lastActionText = "";
        gDdzTurnStartTick = SDL_GetTicks();
        gStatusBanner = "[" + cleanPeerLabel(gDdzSeats[seatIdx].name) + "] 打出 " + eval.labelZh() + " · 轮到 [" + cleanPeerLabel(gDdzSeats[gDdzTurnSeat].name) + "]";
    }
    gDdzAiNextTick = SDL_GetTicks() + 1800;
    broadcastDdzState();
}

static void handleDdzPass(int seatIdx) {
    if (gDdzPhase != "playing" || seatIdx != gDdzTurnSeat || seatIdx < 0 || seatIdx >= 3) return;
    if (gDdzLastPlaySeat == seatIdx || gDdzLastPlaySeat == -1) {
        gStatusBanner = "[注意] 您是本轮首发出牌，不能选择不出！";
        return;
    }
    if (gIsOnlineRoom && !gIsRoomAuthority && seatIdx == gDdzMySeat) {
        std::string pkt = "{\"kind\":\"passAction\",\"roomCode\":\"" + MiniJson::esc(gRoomCode) +
                          "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                          "\",\"senderCharId\":" + std::to_string(gMyCharId) + "}";
        gWs.sendText(pkt);
        return;
    }
    gDdzSeats[seatIdx].lastPlayedCards.clear();
    gDdzSeats[seatIdx].lastActionText = "不出";
    gDdzTurnSeat = (seatIdx + 1) % 3;
    if (gDdzTurnSeat == gDdzLastPlaySeat) {
        gDdzLastValid = DdzEvalHand();
        for (int i = 0; i < 3; ++i) {
            gDdzSeats[i].lastPlayedCards.clear();
            gDdzSeats[i].lastActionText = "";
        }
    } else {
        gDdzSeats[gDdzTurnSeat].lastPlayedCards.clear();
        gDdzSeats[gDdzTurnSeat].lastActionText = "";
    }
    gDdzTurnStartTick = SDL_GetTicks();
    gStatusBanner = "[" + cleanPeerLabel(gDdzSeats[seatIdx].name) + "] 不出 · 轮到 [" + cleanPeerLabel(gDdzSeats[gDdzTurnSeat].name) + "]";
    gDdzAiNextTick = SDL_GetTicks() + 1800;
    broadcastDdzState();
}

static void selectDdzHintForMe() {
    if (gDdzMySeat < 0 || gDdzMySeat >= 3) return;
    auto& hand = gDdzSeats[gDdzMySeat].hand;
    for (auto& c : hand) c.selected = false;
    if (hand.empty()) return;

    bool freeLead = (gDdzLastPlaySeat == gDdzMySeat || gDdzLastPlaySeat == -1);
    auto hints = DdzEvaluator::findHints(hand, gDdzLastValid, freeLead);
    if (hints.empty()) {
        gStatusBanner = "[提示] 当前手牌没有能管上的牌，请按 [B] 不出";
        return;
    }
    const auto& pick = hints[gDdzHintIdx % hints.size()];
    gDdzHintIdx = (gDdzHintIdx + 1) % (int)hints.size();
    std::set<std::string> ids;
    for (const auto& c : pick) ids.insert(c.id);
    int firstIdx = -1;
    for (int i = 0; i < (int)hand.size(); ++i) {
        if (ids.count(hand[i].id)) {
            hand[i].selected = true;
            if (firstIdx < 0) firstIdx = i;
        }
    }
    if (firstIdx >= 0) gDdzCursor = firstIdx;
    DdzEvalHand ev = DdzEvaluator::evaluate(pick);
    gStatusBanner = "[提示] 已选推荐牌型: " + ev.labelZh() + "，按 [A] 出牌或再按 [X] 换一组";
}

// ============================================================================
// Mahjong Game Flow (136 Tiles · 红中赖子 · 自摸胡 · 4马奖马)
// ============================================================================
static void startNewMahjongRound() {
    if (gIsOnlineRoom && !gIsRoomAuthority) return;
    loadQqBindingFromDisk();
    if (gIsOnlineRoom) refreshQqCoinsOnline();
    rebuildLobbySeats();
    gCardLiftAnim.clear();
    gMjSettledThisRound = false;
    gMjShowTingPopup = false;

    gMjWall.clear();
    const char* suits[] = {"W", "T", "D"};
    const char* suitPrefix[] = {"w", "t", "d"};
    for (int s = 0; s < 3; ++s) {
        for (int r = 1; r <= 9; ++r) {
            for (int c = 1; c <= 4; ++c) {
                gMjWall.push_back({std::string(suitPrefix[s]) + "_" + std::to_string(r) + "_" + std::to_string(c), suits[s], r});
            }
        }
    }
    for (int r = 1; r <= 6; ++r) {
        for (int c = 1; c <= 4; ++c) {
            gMjWall.push_back({"h_" + std::to_string(r) + "_" + std::to_string(c), "H", r});
        }
    }
    for (int c = 1; c <= 4; ++c) {
        gMjWall.push_back({"z_5_" + std::to_string(c), "Z", 0});
    }

    std::mt19937 rng((unsigned int)time(nullptr) ^ SDL_GetTicks());
    std::shuffle(gMjWall.begin(), gMjWall.end(), rng);

    int dealer = (gMjRound - 1) % 4;
    for (int i = 0; i < 4; ++i) {
        gMjSeats[i].hand.assign(gMjWall.begin() + i * 13, gMjWall.begin() + (i + 1) * 13);
        MjEvaluator::sortHand(gMjSeats[i].hand);
        gMjSeats[i].melds.clear();
        gMjSeats[i].discards.clear();
        gMjSeats[i].isDealer = (i == dealer);
        gMjSeats[i].lastActionText = "";
        gMjSeats[i].lastRoundCoinDelta = 0;
        if (gMjSeats[i].isAI) {
            gMjSeats[i].score = 1000;
            gMjSeats[i].qqCoins = -1;
            gMjSeats[i].sessionCoinDelta = 0;
        }
    }
    gMjWall.erase(gMjWall.begin(), gMjWall.begin() + 52);

    // Dealer draws 14th tile placed on far right (unsorted until discard!)
    MjTile drawn = gMjWall.front();
    gMjWall.erase(gMjWall.begin());
    gMjSeats[dealer].hand.push_back(drawn);
    gMjDrawnTileId = drawn.id;
    gMjWallCount = (int)gMjWall.size();

    gMjPhase = "playing";
    gMjTurnSeat = dealer;
    gMjMultiplier = 1;
    gMjCanSelfHuTurn = true; // Dealer starts with 14 tiles (天胡 / 自摸 eligible!)
    gMjWinnerSeat = -1;
    gMjWinReason = "";
    gMjHorseTiles.clear();
    gMjHitHorseIds.clear();
    gMjLastWinScoreDelta = 0;
    gMjDiscardFlightTick = 0;
    gMjHasClaim = false;
    gMjSelectedIdx = -1;
    gMjCursor = std::max(0, (int)gMjSeats[gMjMySeat].hand.size() - 1);
    gMjDealStartTick = SDL_GetTicks();
    gMjTurnStartTick = SDL_GetTicks();
    gMjAiNextTick = SDL_GetTicks() + 1850;
    gScreen = MODE_MJ_TABLE;
    gStatusBanner = "广东红中麻将开局！庄家 [" + cleanPeerLabel(gMjSeats[dealer].name) + "] 先出牌";
    broadcastMjState();
}

static void executeMjWin(int winner, int loser, const std::string& reason) {
    if (gMjPhase == "roundOver" || gMjSettledThisRound) return;
    if (winner < 0 || winner >= 4) return;
    gMjSettledThisRound = true;
    gMjPhase = "roundOver";
    gMjWinnerSeat = winner;
    gMjHasClaim = false;
    gMjShowTingPopup = false;
    int laiziCnt = 0;
    for (const auto& t : gMjSeats[winner].hand) if (t.isLaizi()) laiziCnt++;
    for (const auto& m : gMjSeats[winner].melds) if (m.tile.isLaizi()) laiziCnt++;
    gMjLastWinHasRedDragon = (laiziCnt > 0);

    // 广东红中麻将摸马规则：有红中摸4马，无红中摸6马（1、5、9、红中为中马）！
    int targetHorses = gMjLastWinHasRedDragon ? 4 : 6;
    int drawCount = std::min(targetHorses, (int)gMjWall.size());
    gMjHorseTiles.clear();
    gMjHitHorseIds.clear();
    int horseHits = 0;
    for (int i = 0; i < drawCount; ++i) {
        MjTile ht = gMjWall.front();
        gMjWall.erase(gMjWall.begin());
        gMjHorseTiles.push_back(ht);
        if (ht.isLaizi() || ((ht.suit == "W" || ht.suit == "T" || ht.suit == "D") && (ht.rank == 1 || ht.rank == 5 || ht.rank == 9))) {
            horseHits++;
            gMjHitHorseIds.insert(ht.id);
        }
    }
    gMjWallCount = (int)gMjWall.size();
    int kongCount = 0;
    for (const auto& m : gMjSeats[winner].melds) {
        if (m.kind == "明杠" || m.kind == "暗杠") kongCount++;
    }
    int baseMult = (2 + horseHits) * ((laiziCnt >= 4 || !gMjLastWinHasRedDragon) ? 2 : 1);
    int rawMult = baseMult;
    for (int k = 0; k < kongCount; ++k) {
        if (rawMult <= 500000000) rawMult *= 2;
    }
    int effMult = RoomRulesHelper::applyMultiplierCap(rawMult, gMjMaxMultiplier);
    bool wasCapped = (gMjMaxMultiplier > 0 && rawMult > gMjMaxMultiplier);
    gMjMultiplier = effMult;

    std::string ruleTag = gMjLastWinHasRedDragon ? "有红中摸4马" : "无红中摸6马";
    std::string multTag = "x" + std::to_string(effMult) +
                          (wasCapped ? (" 封顶" + RoomRulesHelper::formatCapZh(gMjMaxMultiplier)) : "");
    gMjWinReason = (laiziCnt >= 4 ? "四红中自摸" : reason) + " (" + multTag + ") · " + ruleTag + " · 中" + std::to_string(horseHits) + "马";

    // Coin settlement: AI NEVER settles coins (always 1000 金币); only real humans settle when >1 real humans!
    int humanCount = countRealHumansInSeats(gMjSeats);
    for (int i = 0; i < 4; ++i) {
        gMjSeats[i].lastRoundCoinDelta = 0;
        if (gMjSeats[i].isAI) {
            gMjSeats[i].score = 1000;
            gMjSeats[i].qqCoins = -1;
            gMjSeats[i].sessionCoinDelta = 0;
        }
    }
    gMjLastWinScoreDelta = 0;
    if (humanCount > 1 && !gMjSeats[winner].isAI) {
        int ante = RoomRulesHelper::normalizeAnte(gCoinAnte);
        int stake = ante * effMult;
        int totalGain = 0;
        if (loser >= 0 && loser < 4 && !gMjSeats[loser].isAI && loser != winner) {
            gMjSeats[loser].lastRoundCoinDelta = -stake;
            totalGain = stake;
        } else {
            for (int i = 0; i < 4; ++i) {
                if (i == winner || gMjSeats[i].isAI) continue;
                gMjSeats[i].lastRoundCoinDelta = -stake;
                totalGain += stake;
            }
        }
        gMjSeats[winner].lastRoundCoinDelta = totalGain;
        gMjLastWinScoreDelta = totalGain;
        for (int i = 0; i < 4; ++i) {
            if (gMjSeats[i].isAI) continue;
            int d = gMjSeats[i].lastRoundCoinDelta;
            gMjSeats[i].sessionCoinDelta += d;
            if (i == gMjMySeat) {
                applyMyCoinDelta(d);
                gMjSeats[i].qqCoins = myCurrentCoins();
                gMjSeats[i].score = myCurrentCoins();
            } else {
                int base = (gMjSeats[i].qqCoins >= 0) ? gMjSeats[i].qqCoins : gMjSeats[i].score;
                int nxt = std::max(0, base + d);
                gMjSeats[i].qqCoins = nxt;
                gMjSeats[i].score = nxt;
            }
        }
    }
    RmkSoundFX::playWin();
    if (humanCount > 1) {
        if (gMjSeats[winner].isAI) {
            gStatusBanner = "[" + cleanPeerLabel(gMjSeats[winner].name) + "] " + gMjWinReason + " · AI 获胜不扣真人金币";
        } else {
            int myD = (gMjMySeat >= 0 && gMjMySeat < 4) ? gMjSeats[gMjMySeat].lastRoundCoinDelta : 0;
            gStatusBanner = "[" + cleanPeerLabel(gMjSeats[winner].name) + "] " + gMjWinReason + " · 真人金币 " + formatCoinDelta(myD);
        }
    } else {
        gStatusBanner = "[" + cleanPeerLabel(gMjSeats[winner].name) + "] " + gMjWinReason + " · 练习局不扣不加金币";
    }
    broadcastMjState();
}

static void drawMjTileForSeat(int seatIdx) {
    if (seatIdx < 0 || seatIdx >= 4) return;
    if (gMjWall.empty()) {
        gMjPhase = "roundOver";
        gMjSettledThisRound = true;
        gMjWinnerSeat = -1;
        gMjWinReason = "荒庄流局（牌山已摸空 · 不扣金币）";
        for (int i = 0; i < 4; ++i) gMjSeats[i].lastRoundCoinDelta = 0;
        gStatusBanner = "牌山摸空，本局荒庄流局（不扣金币）！按 [A] 开始下一局";
        broadcastMjState();
        return;
    }
    MjTile t = gMjWall.front();
    gMjWall.erase(gMjWall.begin());
    gMjWallCount = (int)gMjWall.size();
    // Place newly drawn tile on far right (unsorted until discard!)
    gMjSeats[seatIdx].hand.push_back(t);
    gMjDrawnTileId = t.id;
    gMjTurnSeat = seatIdx;
    gMjPhase = "playing";
    gMjCanSelfHuTurn = true; // Self-draw Hu is now eligible!
    gMjHasClaim = false;
    gMjSelectedIdx = -1;
    if (seatIdx == gMjMySeat) {
        gMjCursor = std::max(0, (int)gMjSeats[seatIdx].hand.size() - 1);
    }
    gMjTurnStartTick = SDL_GetTicks();
    gMjAiNextTick = SDL_GetTicks() + 1850;
    gStatusBanner = "轮到 [" + cleanPeerLabel(gMjSeats[seatIdx].name) + "] 摸牌出牌 (余 " + std::to_string(gMjWallCount) + " 张)";
    broadcastMjState();
}

static void executeMjSelfKong(int seatIdx, const MjTile& tile) {
    if (gMjPhase != "playing" || seatIdx != gMjTurnSeat || seatIdx < 0 || seatIdx >= 4) return;
    auto& s = gMjSeats[seatIdx];
    int inHand = 0;
    for (const auto& t : s.hand) if (t.suit == tile.suit && t.rank == tile.rank) inHand++;
    if (inHand >= 4) {
        int rem = 0;
        for (auto it = s.hand.begin(); it != s.hand.end() && rem < 4;) {
            if (it->suit == tile.suit && it->rank == tile.rank) { it = s.hand.erase(it); rem++; }
            else ++it;
        }
        s.melds.push_back({tile.id, "暗杠", tile});
        s.lastActionText = "暗杠 " + tile.fullName();
        triggerMjClaimBanner(seatIdx, "暗杠", tile);
        RmkSoundFX::playCommit();
        drawMjTileForSeat(seatIdx);
        return;
    }
    for (auto& m : s.melds) {
        if (m.kind == "碰" && m.tile.suit == tile.suit && m.tile.rank == tile.rank && inHand >= 1) {
            for (auto it = s.hand.begin(); it != s.hand.end(); ++it) {
                if (it->suit == tile.suit && it->rank == tile.rank) { s.hand.erase(it); break; }
            }
            m.kind = "明杠";
            s.lastActionText = "补杠 " + tile.fullName();
            triggerMjClaimBanner(seatIdx, "补杠", tile);
            RmkSoundFX::playCommit();
            drawMjTileForSeat(seatIdx);
            return;
        }
    }
}

static void executeMjDiscard(int seatIdx, const std::string& tileId) {
    if (gMjPhase != "playing" || seatIdx < 0 || seatIdx >= 4) return;
    auto& hand = gMjSeats[seatIdx].hand;
    auto it = std::find_if(hand.begin(), hand.end(), [&](const MjTile& t) { return t.id == tileId; });
    if (it == hand.end() && !hand.empty()) it = hand.end() - 1;
    if (it == hand.end()) return;

    MjTile discarded = *it;
    hand.erase(it);
    MjEvaluator::sortHand(hand);
    gMjDrawnTileId = "";
    gMjCanSelfHuTurn = false;
    gMjSeats[seatIdx].discards.push_back(discarded);
    gMjSeats[seatIdx].lastActionText = "打出 " + discarded.fullName();
    gMjDiscardFlightTick = SDL_GetTicks();
    gMjDiscardFlightSeat = seatIdx;
    gMjDiscardFlightTile = discarded;
    if (seatIdx == gMjMySeat) {
        gMjSelectedIdx = -1;
        if (gMjCursor >= (int)hand.size()) gMjCursor = std::max(0, (int)hand.size() - 1);
    }

    // Check Pong/Kong for local human seat (Self-draw only rule: no 点炮胡 on discard!)
    if (seatIdx != gMjMySeat && !discarded.isLaizi() && gMjMySeat >= 0 && gMjMySeat < 4) {
        int sameCount = 0;
        for (const auto& t : gMjSeats[gMjMySeat].hand) {
            if (t.suit == discarded.suit && t.rank == discarded.rank) sameCount++;
        }
        bool canHu = false;
        bool canKong = (sameCount >= 3);
        bool canPong = (sameCount >= 2);
        if (canHu || canKong || canPong) {
            gMjPhase = "claimWindow";
            gMjHasClaim = true;
            gMjClaimFromSeat = seatIdx;
            gMjClaimTile = discarded;
            gMjCanHu = canHu;
            gMjCanKong = canKong;
            gMjCanPong = canPong;
            gMjClaimStartTick = SDL_GetTicks();
            gStatusBanner = "[" + cleanPeerLabel(gMjSeats[seatIdx].name) + "] 打出 [" + discarded.fullName() + "]！请选择 碰 / 杠 / 过";
            broadcastMjState();
            return;
        }
    }

    // Check AI Kong / Pong
    for (int step = 1; step <= 3; ++step) {
        int s = (seatIdx + step) % 4;
        if (!gMjSeats[s].isAI || discarded.isLaizi()) continue;
        int sameCount = 0;
        for (const auto& t : gMjSeats[s].hand) {
            if (t.suit == discarded.suit && t.rank == discarded.rank) sameCount++;
        }
        if (sameCount >= 3) {
            if (!gMjSeats[seatIdx].discards.empty()) gMjSeats[seatIdx].discards.pop_back();
            int removed = 0;
            auto& aiH = gMjSeats[s].hand;
            for (auto ait = aiH.begin(); ait != aiH.end() && removed < 3;) {
                if (ait->suit == discarded.suit && ait->rank == discarded.rank) { ait = aiH.erase(ait); removed++; }
                else ++ait;
            }
            gMjSeats[s].melds.push_back({discarded.id, "明杠", discarded});
            gMjSeats[s].lastActionText = "明杠 " + discarded.fullName();
            triggerMjClaimBanner(s, "明杠", discarded);
            drawMjTileForSeat(s);
            return;
        }
        bool shouldPong = (sameCount >= 2) && (gMjAiDifficulty == 0 ? (rand() % 3 == 0) : (gMjAiDifficulty == 1 ? (rand() % 2 == 0) : true));
        if (shouldPong) {
            if (!gMjSeats[seatIdx].discards.empty()) gMjSeats[seatIdx].discards.pop_back();
            int removed = 0;
            auto& aiH = gMjSeats[s].hand;
            for (auto ait = aiH.begin(); ait != aiH.end() && removed < 2;) {
                if (ait->suit == discarded.suit && ait->rank == discarded.rank) { ait = aiH.erase(ait); removed++; }
                else ++ait;
            }
            gMjSeats[s].melds.push_back({discarded.id, "碰", discarded});
            gMjSeats[s].lastActionText = "碰 " + discarded.fullName();
            triggerMjClaimBanner(s, "碰牌", discarded);
            gMjTurnSeat = s;
            gMjPhase = "playing";
            gMjCanSelfHuTurn = false;
            gMjTurnStartTick = SDL_GetTicks();
            gMjAiNextTick = SDL_GetTicks() + 1850;
            gStatusBanner = "[" + cleanPeerLabel(gMjSeats[s].name) + "] 碰了 [" + discarded.fullName() + "]！";
            broadcastMjState();
            return;
        }
    }

    drawMjTileForSeat((seatIdx + 1) % 4);
}


static void sortRmkHand(std::vector<RmkTile>& h) {
    std::sort(h.begin(), h.end(), [](const RmkTile& a, const RmkTile& b) {
        if (a.isJoker() != b.isJoker()) return !a.isJoker();
        if (gRmkSortByColor) {
            if (a.color != b.color) return a.color < b.color;
            return a.number < b.number;
        }
        if (a.number != b.number) return a.number < b.number;
        return a.color < b.color;
    });
}

static std::vector<RmkTile>& activeRmkHandRef() {
    if (gRmkEditing) return gRmkWorkHand;
    int sIdx = (gRmkMySeat >= 0 && gRmkMySeat < (int)gRmkSeats.size()) ? gRmkMySeat : 0;
    return gRmkSeats[sIdx].hand;
}

static void syncRmkHandFromRackSlots() {
    auto& hand = activeRmkHandRef();
    std::vector<RmkTile> ordered;
    for (const auto& sl : gRmkRackSlots) {
        if (!sl.id.empty()) ordered.push_back(sl);
    }
    if (ordered.size() == hand.size()) {
        hand = ordered;
    }
}

// Strictly 10 columns per row (2 rows = 20 slots total); ONLY expands beyond 10 columns when > 20 tiles!
static void syncRmkRackFromHand(bool preserveLayout = true) {
    auto& hand = activeRmkHandRef();
    int targetCols = ((int)hand.size() <= 20) ? 10 : (((int)hand.size() + 1) / 2);
    if (!preserveLayout || gRmkRackSlots.empty()) {
        gRmkRackCols = targetCols;
        gRmkRackSlots.assign(targetCols * 2, RmkTile{});
        int topCnt = std::min(targetCols, ((int)hand.size() + 1) / 2);
        for (int i = 0; i < (int)hand.size(); ++i) {
            if (i < topCnt) gRmkRackSlots[i] = hand[i];
            else {
                int bIdx = targetCols + (i - topCnt);
                if (bIdx < (int)gRmkRackSlots.size()) gRmkRackSlots[bIdx] = hand[i];
            }
        }
        gRmkLiftedSlot = -1;
        return;
    }

    std::map<std::string, RmkTile> byId;
    for (const auto& t : hand) byId[t.id] = t;
    std::set<std::string> placed;
    int oldCols = std::max(1, (int)gRmkRackSlots.size() / 2);
    int finalCols = std::max(targetCols, (int)hand.size() > 20 ? oldCols : 10);
    std::vector<RmkTile> updated(finalCols * 2, RmkTile{});

    for (int r = 0; r < 2; ++r) {
        for (int c = 0; c < std::min(oldCols, finalCols); ++c) {
            int oldIdx = r * oldCols + c;
            int newIdx = r * finalCols + c;
            if (oldIdx < (int)gRmkRackSlots.size() && !gRmkRackSlots[oldIdx].id.empty()) {
                auto it = byId.find(gRmkRackSlots[oldIdx].id);
                if (it != byId.end() && placed.insert(it->first).second) {
                    updated[newIdx] = it->second;
                }
            }
        }
    }
    for (const auto& sl : gRmkRackSlots) {
        if (!sl.id.empty()) {
            auto it = byId.find(sl.id);
            if (it != byId.end() && !placed.count(it->first)) {
                for (size_t i = 0; i < updated.size(); ++i) {
                    if (updated[i].id.empty()) {
                        updated[i] = it->second;
                        placed.insert(it->first);
                        break;
                    }
                }
            }
        }
    }
    for (const auto& t : hand) {
        if (placed.count(t.id)) continue;
        int emptyIdx = -1;
        for (size_t i = 0; i < updated.size(); ++i) {
            if (updated[i].id.empty()) { emptyIdx = (int)i; break; }
        }
        if (emptyIdx >= 0) {
            updated[emptyIdx] = t;
            placed.insert(t.id);
        } else {
            updated.insert(updated.begin() + finalCols, RmkTile{});
            updated.push_back(RmkTile{});
            finalCols += 1;
            updated[finalCols - 1] = t;
            placed.insert(t.id);
        }
    }
    gRmkRackCols = std::max(10, (int)updated.size() / 2);
    gRmkRackSlots = updated;
}

static void moveRmkRackSlot(int fromIdx, int toIdx) {
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= (int)gRmkRackSlots.size() || toIdx >= (int)gRmkRackSlots.size()) {
        gRmkLiftedSlot = -1;
        return;
    }
    if (fromIdx == toIdx) { gRmkLiftedSlot = -1; return; }
    std::swap(gRmkRackSlots[fromIdx], gRmkRackSlots[toIdx]);
    gRmkLiftedSlot = -1;
    syncRmkHandFromRackSlots();
}

static void shuffleRmkRackRandomly() {
    auto& hand = activeRmkHandRef();
    std::mt19937 rng((unsigned int)time(nullptr) ^ SDL_GetTicks());
    std::shuffle(hand.begin(), hand.end(), rng);
    syncRmkRackFromHand(false);
    gRmkLiftedSlot = -1;
    gStatusBanner = "已随机打乱双层牌架上的牌（点选任意牌可跨槽位移动换位）";
}

static void organizeRmkRack(bool preferRuns) {
    gRmkSortByColor = preferRuns;
    auto& hand = activeRmkHandRef();
    std::vector<std::vector<RmkTile>> rawMelds;
    std::vector<RmkTile> leftovers;
    RmkEvaluator::organizeHandIntoGroups(hand, preferRuns, rawMelds, leftovers);

    int targetCols = ((int)hand.size() <= 20) ? 10 : (((int)hand.size() + 1) / 2);
    int spareGaps = std::max(0, targetCols * 2 - (int)hand.size());
    std::vector<RmkTile> row0, row1;

    for (const auto& rm : rawMelds) {
        auto m = RmkEvaluator::sortMeldForDisplay(rm);
        if ((int)row0.size() + (int)m.size() <= targetCols) {
            for (const auto& t : m) row0.push_back(t);
            if (spareGaps > 0 && (int)row0.size() < targetCols) { row0.push_back(RmkTile{}); spareGaps--; }
        } else if ((int)row1.size() + (int)m.size() <= targetCols) {
            for (const auto& t : m) row1.push_back(t);
            if (spareGaps > 0 && (int)row1.size() < targetCols) { row1.push_back(RmkTile{}); spareGaps--; }
        } else {
            for (const auto& t : m) {
                if ((int)row0.size() < targetCols) row0.push_back(t);
                else row1.push_back(t);
            }
            if (spareGaps > 0 && (int)row1.size() < targetCols) { row1.push_back(RmkTile{}); spareGaps--; }
        }
    }
    for (const auto& t : leftovers) {
        if ((int)row0.size() < targetCols) row0.push_back(t);
        else if ((int)row1.size() < targetCols) row1.push_back(t);
        else {
            bool placedInGap = false;
            for (int i = (int)row0.size() - 1; i >= 0 && !placedInGap; --i) {
                if (row0[i].id.empty()) { row0[i] = t; placedInGap = true; }
            }
            for (int i = (int)row1.size() - 1; i >= 0 && !placedInGap; --i) {
                if (row1[i].id.empty()) { row1[i] = t; placedInGap = true; }
            }
            if (!placedInGap) row1.push_back(t);
        }
    }
    int finalCols = ((int)hand.size() <= 20) ? 10 : std::max({targetCols, (int)row0.size(), (int)row1.size()});
    while ((int)row0.size() < finalCols) row0.push_back(RmkTile{});
    while ((int)row1.size() < finalCols) row1.push_back(RmkTile{});
    gRmkRackCols = finalCols;
    gRmkRackSlots.clear();
    gRmkRackSlots.insert(gRmkRackSlots.end(), row0.begin(), row0.begin() + finalCols);
    gRmkRackSlots.insert(gRmkRackSlots.end(), row1.begin(), row1.begin() + finalCols);
    gRmkLiftedSlot = -1;
    syncRmkHandFromRackSlots();
    if (!rawMelds.empty()) {
        gStatusBanner = std::string(preferRuns ? "[789类型组合] " : "[777(888)类型组合] ") + "已整理出 " + std::to_string(rawMelds.size()) + " 组可出牌型，并用空位与其他牌隔开！";
    } else {
        gStatusBanner = std::string(preferRuns ? "[789类型组合] " : "[777(888)类型组合] ") + "当前暂无对应类型可出牌组（未混入其他类型）";
    }
}

static void resetRmkWorkspace() {
    gRmkEditing = false;
    gRmkSelectedTableMeldIdx = -1;
    gRmkSelectedTableTileIdx = -1;
    gRmkDragTableMeldIdx = -1;
    gRmkDragTableTileIdx = -1;
    gRmkDragTableMoved = false;
    if (gRmkMySeat >= 0 && gRmkMySeat < (int)gRmkSeats.size()) {
        gRmkSnapHand = gRmkSeats[gRmkMySeat].hand;
        for (auto& t : gRmkSeats[gRmkMySeat].hand) t.selected = false;
    } else {
        gRmkSnapHand.clear();
    }
    gRmkWorkHand = gRmkSnapHand;
    gRmkSnapMelds = gRmkTableMelds;
    gRmkWorkMelds = gRmkSnapMelds;
    for (auto& t : gRmkWorkHand) t.selected = false;
    syncRmkRackFromHand(true);
}

static void selectRmkHintForMe() {
    auto& rack = activeRmkHandRef();
    for (auto& t : rack) t.selected = false;
    auto best = RmkEvaluator::findBestMeld(rack);
    if (best.empty()) {
        syncRmkRackFromHand(true);
        gStatusBanner = "[提示] 当前牌架暂无可直出的3张以上顺组或群组，建议点击右侧【+ 摸牌】";
        return;
    }
    std::set<std::string> ids;
    for (const auto& b : best) ids.insert(b.id);
    for (size_t i = 0; i < rack.size(); ++i) {
        if (ids.count(rack[i].id)) rack[i].selected = true;
    }
    syncRmkRackFromHand(true);
    for (size_t i = 0; i < gRmkRackSlots.size(); ++i) {
        if (!gRmkRackSlots[i].id.empty() && ids.count(gRmkRackSlots[i].id)) {
            gRmkCursor = (int)i;
            break;
        }
    }
    int pts = RmkEvaluator::evaluateMeld(best);
    gStatusBanner = "[提示] 已为您选中一组有效牌型 (" + std::to_string(pts) + "分)，点击【放上桌面】即可摆出！";
}

static void ensureRmkWorkspaceStarted() {
    if (!gRmkEditing) {
        if (gRmkMySeat < 0 || gRmkMySeat >= (int)gRmkSeats.size()) return;
        gRmkSnapHand = gRmkSeats[gRmkMySeat].hand;
        gRmkWorkHand = gRmkSnapHand;
        gRmkSnapMelds = gRmkTableMelds;
        gRmkWorkMelds = gRmkSnapMelds;
        gRmkEditing = true;
        for (const auto& sl : gRmkRackSlots) {
            if (!sl.id.empty() && sl.selected) {
                for (auto& wt : gRmkWorkHand) if (wt.id == sl.id) wt.selected = true;
            }
        }
    }
}

static bool hasRmkUncommittedChanges() {
    if (!gRmkEditing) return false;
    if (gRmkWorkHand.size() != gRmkSnapHand.size() || gRmkWorkMelds.size() != gRmkSnapMelds.size()) return true;
    for (size_t i = 0; i < gRmkWorkMelds.size(); ++i) {
        if (gRmkWorkMelds[i].tiles.size() != gRmkSnapMelds[i].tiles.size()) return true;
    }
    return false;
}

struct SwitchMeldLayoutItem {
    int idx;
    int x, y, w, h;
};

static std::vector<SwitchMeldLayoutItem> computeSwitchMeldLayout(const std::vector<RmkMeld>& melds, int& outTw, int& outTh) {
    outTw = 50; outTh = 68;
    for (int candW = 50; candW >= 28; candW -= 4) {
        int candH = (candW * 68) / 50;
        int tx = 172, ty = 52;
        for (size_t i = 0; i < melds.size(); ++i) {
            int mw = (int)melds[i].tiles.size() * (candW + 2) + 14;
            if (tx > 172 && tx + mw > 1118) { tx = 172; ty += candH + 12; }
            tx += mw + 12;
        }
        outTw = candW; outTh = candH;
        if (ty + candH + 8 <= 478) break;
    }
    std::vector<SwitchMeldLayoutItem> items;
    int mx = 172, my = 52;
    for (size_t i = 0; i < melds.size(); ++i) {
        int mw = (int)melds[i].tiles.size() * (outTw + 2) + 14;
        if (mx > 172 && mx + mw > 1118) { mx = 172; my += outTh + 12; }
        items.push_back({(int)i, mx, my, mw, outTh + 8});
        mx += mw + 12;
    }
    return items;
}

static int computeSwitchOpenTableInsertIndex(const std::vector<RmkMeld>& melds, int dropX, int dropY) {
    if (melds.empty()) return 0;
    int tw = 50, th = 68;
    auto items = computeSwitchMeldLayout(melds, tw, th);
    if (items.empty()) return 0;

    std::vector<std::vector<SwitchMeldLayoutItem>> rows;
    for (const auto& it : items) {
        if (!rows.empty() && std::abs((it.y + it.h / 2) - (rows.back()[0].y + rows.back()[0].h / 2)) < 28) {
            rows.back().push_back(it);
        } else {
            rows.push_back({it});
        }
    }
    if (dropY < rows.front().front().y - 16) return 0;
    if (dropY > rows.back().front().y + rows.back().front().h + 24) return (int)melds.size();

    int bestRowIdx = 0;
    int bestRowDist = 999999;
    for (size_t r = 0; r < rows.size(); ++r) {
        int midY = rows[r][0].y + rows[r][0].h / 2;
        int d = std::abs(dropY - midY);
        if (d < bestRowDist) { bestRowDist = d; bestRowIdx = (int)r; }
    }
    const auto& row = rows[bestRowIdx];
    for (const auto& it : row) {
        if (dropX < it.x + it.w / 2) return it.idx;
    }
    return std::min((int)melds.size(), row.back().idx + 1);
}

static void dropRmkSlotToTable(int slotIdx, int dropX, int dropY) {
    if (gRmkPhase != "playing" || gRmkTurnSeat != gRmkMySeat) {
        gStatusBanner = "当前不是您的回合，无法拖上桌面出牌";
        return;
    }
    if (slotIdx < 0 || slotIdx >= (int)gRmkRackSlots.size() || gRmkRackSlots[slotIdx].id.empty()) return;
    gRmkRackSlots[slotIdx].selected = true;
    ensureRmkWorkspaceStarted();

    std::set<std::string> selIds;
    for (const auto& sl : gRmkRackSlots) if (!sl.id.empty() && sl.selected) selIds.insert(sl.id);
    std::vector<RmkTile> picked;
    for (const auto& t : gRmkWorkHand) if (selIds.count(t.id)) picked.push_back(t);
    if (picked.empty()) return;
    for (const auto& pt : picked) gRmkHighlightedIds.insert(pt.id);

    // 1. Check if dropped directly onto a specific table meld bounding box (tight 6px padding so open space isn't hijacked)
    int tw = 50, th = 68;
    auto layoutItems = computeSwitchMeldLayout(gRmkWorkMelds, tw, th);
    for (const auto& item : layoutItems) {
        size_t i = (size_t)item.idx;
        if (dropX >= item.x - 6 && dropX <= item.x + item.w + 6 && dropY >= item.y - 6 && dropY <= item.y + item.h + 6) {
            if (gRmkSeats[gRmkMySeat].hasBrokenIce || i >= gRmkSnapMelds.size()) {
                std::vector<RmkTile> comb = gRmkWorkMelds[i].tiles;
                if (dropX < item.x + item.w / 2) {
                    comb.insert(comb.begin(), picked.begin(), picked.end());
                } else {
                    comb.insert(comb.end(), picked.begin(), picked.end());
                }
                auto splitGroups = RmkEvaluator::autoSplitMeldTiles(comb);
                if (splitGroups.size() >= 2) {
                    gRmkWorkMelds[i].tiles = splitGroups[0];
                    for (size_t s = 1; s < splitGroups.size(); ++s) {
                        gRmkWorkMelds.insert(gRmkWorkMelds.begin() + i + s, {"m_" + std::to_string(SDL_GetTicks()) + "_" + std::to_string(s), splitGroups[s]});
                    }
                    RmkSoundFX::playSplit();
                    gStatusBanner = "已插入顺子并自动拆分为两组有效牌组！（按 [X] 确认出牌）";
                } else {
                    gRmkWorkMelds[i].tiles = splitGroups[0];
                    RmkSoundFX::playSnap();
                    gStatusBanner = "已拖放并入桌面牌组（点右侧[OK]或按[X]确认出牌，点[复原]或按[R]撤回）";
                }
                gRmkWorkHand.erase(std::remove_if(gRmkWorkHand.begin(), gRmkWorkHand.end(), [&](const RmkTile& t){ return selIds.count(t.id) > 0; }), gRmkWorkHand.end());
                for (auto& sl : gRmkRackSlots) if (!sl.id.empty() && selIds.count(sl.id)) sl = RmkTile{};
                for (auto& wt : gRmkWorkHand) wt.selected = false;
                for (auto& sl : gRmkRackSlots) sl.selected = false;
                gRmkLiftedSlot = -1;
                gRmkSelectedTableMeldIdx = -1;
                gRmkSelectedTableTileIdx = -1;
                return;
            }
        }
    }

    // 2. Place in open table space at the exact dropped slot (never jumping to the end or hijacked by a distant group!)
    int insIdx = computeSwitchOpenTableInsertIndex(gRmkWorkMelds, dropX, dropY);
    auto splitPicked = RmkEvaluator::autoSplitMeldTiles(picked);
    gRmkWorkHand.erase(std::remove_if(gRmkWorkHand.begin(), gRmkWorkHand.end(), [&](const RmkTile& t){ return selIds.count(t.id) > 0; }), gRmkWorkHand.end());
    for (auto& sl : gRmkRackSlots) if (!sl.id.empty() && selIds.count(sl.id)) sl = RmkTile{};
    for (auto& wt : gRmkWorkHand) wt.selected = false;
    for (auto& sl : gRmkRackSlots) sl.selected = false;
    for (size_t s = 0; s < splitPicked.size(); ++s) {
        int pos = std::min((int)gRmkWorkMelds.size(), insIdx + (int)s);
        gRmkWorkMelds.insert(gRmkWorkMelds.begin() + pos, {"m_" + std::to_string(SDL_GetTicks()) + "_" + std::to_string(s), splitPicked[s]});
    }
    gRmkLiftedSlot = -1;
    RmkSoundFX::playSnap();
    gStatusBanner = (RmkEvaluator::evaluateMeld(picked) >= 0)
        ? "已放置到指定桌面位置成组（点右侧绿色[OK]或按[X]确认出牌）"
        : "已放置到指定桌面位置（可继续拖其他牌与它合并，或拖回下方牌架取消）";
}

static void dropRmkTableTileToTarget(int srcMeldIdx, int srcTileIdx, int dropX, int dropY) {
    if (gRmkPhase != "playing" || gRmkTurnSeat != gRmkMySeat) return;
    ensureRmkWorkspaceStarted();
    if (srcMeldIdx < 0 || srcMeldIdx >= (int)gRmkWorkMelds.size()) return;
    if (srcTileIdx < 0 || srcTileIdx >= (int)gRmkWorkMelds[srcMeldIdx].tiles.size()) return;
    if (!gRmkSeats[gRmkMySeat].hasBrokenIce && srcMeldIdx < (int)gRmkSnapMelds.size()) {
        gStatusBanner = "[注意] 尚未破冰，不能拆解其他玩家的桌面牌组！";
        return;
    }

    RmkTile movingTile = gRmkWorkMelds[srcMeldIdx].tiles[srcTileIdx];
    gRmkHighlightedIds.insert(movingTile.id);

    // 1. If dragged down onto the wooden rack (dropY >= 475): cancel & return tile to rack!
    if (dropY >= 475) {
        bool cameFromRackThisTurn = false;
        for (const auto& st : gRmkSnapHand) if (st.id == movingTile.id) { cameFromRackThisTurn = true; break; }
        if (cameFromRackThisTurn) {
            auto remTiles = gRmkWorkMelds[srcMeldIdx].tiles;
            remTiles.erase(remTiles.begin() + srcTileIdx);
            if (remTiles.empty()) {
                gRmkWorkMelds.erase(gRmkWorkMelds.begin() + srcMeldIdx);
            } else {
                auto splitRem = RmkEvaluator::autoSplitMeldTiles(remTiles);
                gRmkWorkMelds[srcMeldIdx].tiles = splitRem[0];
                for (size_t s = 1; s < splitRem.size(); ++s) {
                    gRmkWorkMelds.insert(gRmkWorkMelds.begin() + srcMeldIdx + s, {"m_" + std::to_string(SDL_GetTicks()) + "_r" + std::to_string(s), splitRem[s]});
                }
            }
            movingTile.selected = false;
            gRmkWorkHand.push_back(movingTile);
            int cols = std::max(10, gRmkRackCols);
            int slotPitch = std::max(44, std::min(94, 944 / cols));
            int rackStartX = 162 + (960 - cols * slotPitch) / 2;
            int dstR = (dropY >= 596) ? 1 : 0;
            int dstC = std::max(0, std::min(cols - 1, (dropX - rackStartX) / slotPitch));
            int prefSlot = dstR * cols + dstC;
            if (prefSlot >= 0 && prefSlot < (int)gRmkRackSlots.size() && gRmkRackSlots[prefSlot].id.empty()) {
                gRmkRackSlots[prefSlot] = movingTile;
                syncRmkHandFromRackSlots();
            } else {
                syncRmkRackFromHand(true);
            }
            gRmkSelectedTableMeldIdx = -1;
            gRmkSelectedTableTileIdx = -1;
            RmkSoundFX::playUndo();
            gStatusBanner = "已将该牌拉回牌架取消出牌";
            return;
        } else {
            RmkSoundFX::playUndo();
            gStatusBanner = "[注意] 桌面原有的公共牌不能收回自己的牌架！";
            return;
        }
    }

    // 2. Check if dropped onto another table meld
    int tw = 50, th = 68;
    auto layoutItems = computeSwitchMeldLayout(gRmkWorkMelds, tw, th);
    for (const auto& item : layoutItems) {
        int i = item.idx;
        if (i != srcMeldIdx && dropX >= item.x - 6 && dropX <= item.x + item.w + 6 && dropY >= item.y - 6 && dropY <= item.y + item.h + 6) {
            auto srcTiles = gRmkWorkMelds[srcMeldIdx].tiles;
            srcTiles.erase(srcTiles.begin() + srcTileIdx);
            int targetIdx = i;
            if (srcTiles.empty()) {
                gRmkWorkMelds.erase(gRmkWorkMelds.begin() + srcMeldIdx);
                if (targetIdx > srcMeldIdx) targetIdx--;
            } else {
                auto splitSrc = RmkEvaluator::autoSplitMeldTiles(srcTiles);
                gRmkWorkMelds[srcMeldIdx].tiles = splitSrc[0];
                for (size_t s = 1; s < splitSrc.size(); ++s) {
                    gRmkWorkMelds.insert(gRmkWorkMelds.begin() + srcMeldIdx + s, {"m_" + std::to_string(SDL_GetTicks()) + "_s" + std::to_string(s), splitSrc[s]});
                    if (targetIdx > srcMeldIdx) targetIdx++;
                }
            }
            auto comb = gRmkWorkMelds[targetIdx].tiles;
            if (dropX < item.x + item.w / 2) comb.insert(comb.begin(), movingTile);
            else comb.push_back(movingTile);
            auto splitTarget = RmkEvaluator::autoSplitMeldTiles(comb);
            gRmkWorkMelds[targetIdx].tiles = splitTarget[0];
            for (size_t s = 1; s < splitTarget.size(); ++s) {
                gRmkWorkMelds.insert(gRmkWorkMelds.begin() + targetIdx + s, {"m_" + std::to_string(SDL_GetTicks()) + "_t" + std::to_string(s), splitTarget[s]});
            }
            gRmkSelectedTableMeldIdx = -1;
            gRmkSelectedTableTileIdx = -1;
            if (splitTarget.size() >= 2) RmkSoundFX::playSplit();
            else RmkSoundFX::playSnap();
            gStatusBanner = (splitTarget.size() >= 2) ? "已插入顺子并自动拆分为两组有效牌组！" : "已将桌面牌拖入目标牌组重组！";
            return;
        }
    }

    // 3. Dropped onto open table space -> auto-split source if needed, and place at the exact open-space position!
    auto origTiles = gRmkWorkMelds[srcMeldIdx].tiles;
    if (origTiles.size() == 1) {
        RmkMeld singleMeld = gRmkWorkMelds[srcMeldIdx];
        gRmkWorkMelds.erase(gRmkWorkMelds.begin() + srcMeldIdx);
        int insIdx = computeSwitchOpenTableInsertIndex(gRmkWorkMelds, dropX, dropY);
        gRmkWorkMelds.insert(gRmkWorkMelds.begin() + std::min((int)gRmkWorkMelds.size(), insIdx), singleMeld);
        gRmkSelectedTableMeldIdx = -1;
        gRmkSelectedTableTileIdx = -1;
        RmkSoundFX::playClick();
        gStatusBanner = "已移动桌面牌到指定位置";
        return;
    }

    origTiles.erase(origTiles.begin() + srcTileIdx);
    auto splitOrig = RmkEvaluator::autoSplitMeldTiles(origTiles);
    gRmkWorkMelds[srcMeldIdx].tiles = splitOrig[0];
    for (size_t s = 1; s < splitOrig.size(); ++s) {
        gRmkWorkMelds.insert(gRmkWorkMelds.begin() + srcMeldIdx + s, {"m_" + std::to_string(SDL_GetTicks()) + "_r" + std::to_string(s), splitOrig[s]});
    }
    int insIdx = computeSwitchOpenTableInsertIndex(gRmkWorkMelds, dropX, dropY);
    gRmkWorkMelds.insert(gRmkWorkMelds.begin() + std::min((int)gRmkWorkMelds.size(), insIdx), {"m_" + std::to_string(SDL_GetTicks()), {movingTile}});
    gRmkSelectedTableMeldIdx = -1;
    gRmkSelectedTableTileIdx = -1;
    RmkSoundFX::playSnap();
    gStatusBanner = "已从牌组拆出单牌到指定位置（拖到其他牌组可合并，本回合手牌拖回下方牌架可取消）";
}

static void broadcastRmkState() {
    if (!gIsOnlineRoom || !gWs.isConnected()) return;
    std::string peersArr = "[";
    for (size_t i = 0; i < gRoomPeers.size(); ++i) {
        if (i > 0) peersArr += ",";
        std::string disp = cleanPeerLabel(gRoomPeers[i].displayName.empty() ? gRoomPeers[i].name : gRoomPeers[i].displayName);
        peersArr += "{\"name\":\"" + MiniJson::esc(gRoomPeers[i].name) + "\",\"charId\":" + std::to_string(gRoomPeers[i].charId) + ",\"displayName\":\"" + MiniJson::esc(disp) + "\"}";
    }
    peersArr += "]";
    std::string seatsArr = "[";
    for (size_t i = 0; i < gRmkSeats.size(); ++i) {
        if (i > 0) seatsArr += ",";
        const auto& s = gRmkSeats[i];
        std::string hArr = "[";
        for (size_t k = 0; k < s.hand.size(); ++k) { if (k > 0) hArr += ","; hArr += s.hand[k].toJson(); }
        hArr += "]";
        seatsArr += "{\"id\":" + std::to_string(s.id) + ",\"name\":\"" + MiniJson::esc(s.name) + "\",\"characterId\":" + std::to_string(s.characterId) +
                    ",\"isAI\":" + std::string(s.isAI ? "true" : "false") + ",\"peerDisplayName\":\"" + MiniJson::esc(s.peerDisplayName) +
                    "\",\"hand\":" + hArr + ",\"hasBrokenIce\":" + std::string(s.hasBrokenIce ? "true" : "false") +
                    ",\"score\":" + std::to_string(s.score) +
                    (s.qqCoins >= 0 ? (",\"qqCoins\":" + std::to_string(s.qqCoins)) : "") +
                    ",\"sessionCoinDelta\":" + std::to_string(s.sessionCoinDelta) +
                    ",\"lastRoundCoinDelta\":" + std::to_string(s.lastRoundCoinDelta) + "}";
    }
    seatsArr += "]";
    std::string meldsArr = "[";
    for (size_t i = 0; i < gRmkTableMelds.size(); ++i) { if (i > 0) meldsArr += ","; meldsArr += gRmkTableMelds[i].toJson(); }
    meldsArr += "]";
    std::string pkt = "{\"kind\":\"stateSync\",\"roomCode\":\"RMK_" + MiniJson::esc(gRoomCode) +
                      "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) + "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                      ",\"maxPlayers\":" + std::to_string(gRmkRoomPlayerCount) + ",\"gameType\":\"rummikub\"" +
                      ",\"hostPeerName\":\"" + MiniJson::esc(gMyPeerName) + "\",\"roomPeers\":" + peersArr +
                      ",\"seats\":" + seatsArr + ",\"tableMelds\":" + meldsArr + ",\"poolCount\":" + std::to_string(gRmkPoolCount) +
                      ",\"phase\":\"" + gRmkPhase + "\",\"currentTurnSeat\":" + std::to_string(gRmkTurnSeat) +
                      (gRmkWinnerSeat >= 0 ? (",\"winnerSeat\":" + std::to_string(gRmkWinnerSeat)) : "") +
                      ",\"ante\":" + std::to_string(RoomRulesHelper::normalizeAnte(gCoinAnte)) +
                      ",\"coinAnte\":" + std::to_string(RoomRulesHelper::normalizeAnte(gCoinAnte)) +
                      ",\"currentRound\":" + std::to_string(gRmkRound) + ",\"statusBanner\":\"" + MiniJson::esc(gStatusBanner) + "\"}";
    gWs.sendText(pkt);
}

static void settleRmkCoinsHumanOnly(int winnerIdx) {
    if (gRmkSettledThisRound) return;
    gRmkSettledThisRound = true;
    int pCnt = (int)gRmkSeats.size();
    int humanCount = countRealHumansInSeats(gRmkSeats);
    for (int i = 0; i < pCnt; ++i) {
        gRmkSeats[i].lastRoundCoinDelta = 0;
        if (gRmkSeats[i].isAI) {
            gRmkSeats[i].score = 1000;
            gRmkSeats[i].qqCoins = -1;
            gRmkSeats[i].sessionCoinDelta = 0;
        }
    }
    if (humanCount > 1 && winnerIdx >= 0 && winnerIdx < pCnt && !gRmkSeats[winnerIdx].isAI) {
        int stake = RoomRulesHelper::normalizeAnte(gCoinAnte);
        int gain = 0;
        for (int i = 0; i < pCnt; ++i) {
            if (i == winnerIdx || gRmkSeats[i].isAI) continue;
            gRmkSeats[i].lastRoundCoinDelta = -stake;
            gain += stake;
        }
        gRmkSeats[winnerIdx].lastRoundCoinDelta = gain;
        for (int i = 0; i < pCnt; ++i) {
            if (gRmkSeats[i].isAI) continue;
            int d = gRmkSeats[i].lastRoundCoinDelta;
            gRmkSeats[i].sessionCoinDelta += d;
            if (i == gRmkMySeat) {
                applyMyCoinDelta(d);
                gRmkSeats[i].qqCoins = myCurrentCoins();
                gRmkSeats[i].score = myCurrentCoins();
            } else {
                int base = (gRmkSeats[i].qqCoins >= 0) ? gRmkSeats[i].qqCoins : gRmkSeats[i].score;
                int nxt = std::max(0, base + d);
                gRmkSeats[i].qqCoins = nxt;
                gRmkSeats[i].score = nxt;
            }
        }
    }
}

static void startNewRmkRound() {
    if (gIsOnlineRoom && !gIsRoomAuthority) return;
    loadQqBindingFromDisk();
    if (gIsOnlineRoom) refreshQqCoinsOnline();
    rebuildLobbySeats();
    gRmkSettledThisRound = false;
    int pCnt = (int)gRmkSeats.size();
    if (pCnt < 2) return;
    gRmkPool.clear();
    const char* cols[] = {"R", "B", "Y", "K"};
    for (int copy = 1; copy <= 2; ++copy) {
        for (int c = 0; c < 4; ++c) {
            for (int n = 1; n <= 13; ++n) {
                gRmkPool.push_back({std::string(cols[c]) + "_" + std::to_string(n) + "_" + std::to_string(copy), cols[c], n, false});
            }
        }
    }
    gRmkPool.push_back({"J_1", "J", 0, false});
    gRmkPool.push_back({"J_2", "J", 0, false});
    std::mt19937 rng((unsigned int)time(nullptr) ^ SDL_GetTicks());
    std::shuffle(gRmkPool.begin(), gRmkPool.end(), rng);

    for (int i = 0; i < pCnt; ++i) {
        gRmkSeats[i].hand.assign(gRmkPool.begin(), gRmkPool.begin() + 14);
        gRmkPool.erase(gRmkPool.begin(), gRmkPool.begin() + 14);
        if (gRmkSeats[i].isAI) sortRmkHand(gRmkSeats[i].hand);
        gRmkSeats[i].hasBrokenIce = false;
        gRmkSeats[i].lastRoundCoinDelta = 0;
        if (gRmkSeats[i].isAI) {
            gRmkSeats[i].score = 1000;
            gRmkSeats[i].qqCoins = -1;
            gRmkSeats[i].sessionCoinDelta = 0;
        }
    }
    if (gRmkMySeat < 0 || gRmkMySeat >= pCnt) gRmkMySeat = 0;
    gRmkPoolCount = (int)gRmkPool.size();
    gRmkEmptyPoolPasses = 0;
    gRmkTableMelds.clear();
    gRmkHighlightedIds.clear();
    gRmkSelectedTableMeldIdx = -1;
    gRmkSelectedTableTileIdx = -1;
    gRmkTurnSeat = (gRmkRound - 1) % pCnt;
    gRmkWinnerSeat = -1;
    gRmkPhase = "playing";
    gRmkCursor = 0;
    gRmkDealStartTick = SDL_GetTicks();
    gRmkDrawAnimActive = false;
    gRmkTurnStartTick = SDL_GetTicks();
    gRmkAiNextTick = SDL_GetTicks() + 2000;
    gScreen = MODE_RMK_TABLE;
    gRmkEditing = false;
    gRmkSnapHand = gRmkSeats[gRmkMySeat].hand;
    gRmkWorkHand = gRmkSnapHand;
    gRmkSnapMelds.clear();
    gRmkWorkMelds.clear();
    syncRmkRackFromHand(false);
    bool gotJokerInInitHand = false;
    for (const auto& t : gRmkSeats[gRmkMySeat].hand) if (t.isJoker()) { gotJokerInInitHand = true; break; }
    if (gotJokerInInitHand) RmkSoundFX::playJokerAcquired();
    else RmkSoundFX::playOrganize();
    gStatusBanner = "正在派发初始14张拉密牌 (1.5秒动画)... 轮到 [" + cleanPeerLabel(gRmkSeats[gRmkTurnSeat].name) + "] 出牌";
    broadcastRmkState();
}

static void finishRmkRoundByFewestTiles() {
    if (gRmkPhase == "roundOver" || gRmkSettledThisRound) return;
    int pCnt = (int)gRmkSeats.size();
    if (pCnt < 2) return;
    int bestIdx = 0;
    int bestCount = 999999;
    int bestPts = 999999;
    for (int i = 0; i < pCnt; ++i) {
        int cnt = (int)gRmkSeats[i].hand.size();
        int pts = 0;
        for (const auto& t : gRmkSeats[i].hand) pts += t.isJoker() ? 30 : t.number;
        if (cnt < bestCount || (cnt == bestCount && pts < bestPts)) {
            bestCount = cnt;
            bestPts = pts;
            bestIdx = i;
        }
    }
    gRmkPhase = "roundOver";
    gRmkWinnerSeat = bestIdx;
    settleRmkCoinsHumanOnly(bestIdx);
    RmkSoundFX::playWin();
    int humanCount = countRealHumansInSeats(gRmkSeats);
    if (humanCount > 1) {
        if (gRmkSeats[bestIdx].isAI) {
            gStatusBanner = "牌堆已摸空！[" + cleanPeerLabel(gRmkSeats[bestIdx].name) + "] 剩牌最少获胜 · AI 不扣真人金币";
        } else {
            gStatusBanner = "牌堆已摸空！[" + cleanPeerLabel(gRmkSeats[bestIdx].name) + "] 剩牌最少 (" + std::to_string(bestCount) + "张) 获胜 (" + formatCoinDelta(gRmkSeats[bestIdx].lastRoundCoinDelta) + ")！";
        }
    } else {
        gStatusBanner = "牌堆已摸空！[" + cleanPeerLabel(gRmkSeats[bestIdx].name) + "] 剩牌最少 (" + std::to_string(bestCount) + "张) 获胜 · 练习局不扣不加金币";
    }
    broadcastRmkState();
}

static void executeRmkDraw(int seatIdx, const std::string& reason) {
    if (gRmkPhase != "playing" || seatIdx < 0 || seatIdx >= (int)gRmkSeats.size()) return;
    gRmkDealStartTick = 0;
    int pCnt = std::max(2, (int)gRmkSeats.size());
    if (!gRmkPool.empty()) {
        gRmkSeats[seatIdx].hand.push_back(gRmkPool.front());
        gRmkPool.erase(gRmkPool.begin());
        if (gRmkSeats[seatIdx].isAI) sortRmkHand(gRmkSeats[seatIdx].hand);
        gRmkPoolCount = (int)gRmkPool.size();
        gRmkEmptyPoolPasses = 0;
    } else {
        gRmkEmptyPoolPasses++;
        if (gRmkEmptyPoolPasses >= pCnt) {
            finishRmkRoundByFewestTiles();
            return;
        }
    }
    gRmkTurnSeat = (seatIdx + 1) % pCnt;
    gRmkTurnStartTick = SDL_GetTicks();
    gRmkAiNextTick = SDL_GetTicks() + 1500;
    resetRmkWorkspace();
    std::string passText = gRmkPool.empty() ? ("牌堆已空跳过 (" + std::to_string(gRmkEmptyPoolPasses) + "/" + std::to_string(pCnt) + ")") : reason;
    gStatusBanner = "[" + cleanPeerLabel(gRmkSeats[seatIdx].name) + "] " + passText + " · 轮到 [" + cleanPeerLabel(gRmkSeats[gRmkTurnSeat].name) + "]";
    broadcastRmkState();
}

static void startRmkPlayerDrawAnimation() {
    if (gRmkDrawAnimActive) return;
    resetRmkWorkspace();
    gRmkDrawAnimActive = true;
    gRmkDrawAnimStartTick = SDL_GetTicks();
    if (!gRmkPool.empty()) {
        gRmkDrawAnimTile = gRmkPool.front();
    } else {
        gRmkDrawAnimTile = {"TEMP_DRAW", "R", 7, false};
    }
    if (gRmkDrawAnimTile.isJoker()) {
        RmkSoundFX::playJokerAcquired();
        gStatusBanner = "恭喜摸到【百搭牌 JOKER】！正在飞入牌架空槽...";
    } else {
        RmkSoundFX::playDraw();
        gStatusBanner = "正在从摸牌区抽取 1 张新牌飞入牌架空槽...";
    }
}

static void executeRmkCommit(int seatIdx, const std::vector<RmkMeld>& newMelds, const std::set<std::string>& playedIds) {
    if (gRmkPhase != "playing" || seatIdx < 0 || seatIdx >= (int)gRmkSeats.size()) return;
    int pCnt = std::max(2, (int)gRmkSeats.size());
    std::vector<RmkMeld> normalizedMelds;
    int subSeq = 1;
    for (const auto& m : newMelds) {
        if (m.tiles.empty()) continue;
        auto splits = RmkEvaluator::autoSplitMeldTiles(m.tiles);
        if (splits.size() == 1) {
            normalizedMelds.push_back({m.id, splits[0]});
        } else {
            for (const auto& sp : splits) {
                normalizedMelds.push_back({m.id + "_s" + std::to_string(subSeq++), sp});
            }
        }
    }
    gRmkEmptyPoolPasses = 0;
    gRmkTableMelds = normalizedMelds;
    RmkSoundFX::playCommit();
    if (seatIdx == gRmkMySeat || gRmkHighlightedIds.empty()) {
        gRmkHighlightedIds = playedIds;
    }
    auto& h = gRmkSeats[seatIdx].hand;
    h.erase(std::remove_if(h.begin(), h.end(), [&](const RmkTile& t) { return playedIds.count(t.id) > 0; }), h.end());
    gRmkSeats[seatIdx].hasBrokenIce = true;
    if (h.empty()) {
        gRmkPhase = "roundOver";
        gRmkWinnerSeat = seatIdx;
        settleRmkCoinsHumanOnly(seatIdx);
        RmkSoundFX::playWin();
        int humanCount = countRealHumansInSeats(gRmkSeats);
        if (humanCount > 1) {
            if (gRmkSeats[seatIdx].isAI) {
                gStatusBanner = "[" + cleanPeerLabel(gRmkSeats[seatIdx].name) + "] 清空牌架获胜 · AI 不扣真人金币";
            } else {
                gStatusBanner = "[" + cleanPeerLabel(gRmkSeats[seatIdx].name) + "] 清空牌架获胜 (" + formatCoinDelta(gRmkSeats[seatIdx].lastRoundCoinDelta) + ")！按[A]下一局";
            }
        } else {
            gStatusBanner = "[" + cleanPeerLabel(gRmkSeats[seatIdx].name) + "] 清空牌架获胜 · 练习局不扣不加金币！按[A]下一局";
        }
        broadcastRmkState();
        return;
    }
    gRmkTurnSeat = (seatIdx + 1) % pCnt;
    gRmkTurnStartTick = SDL_GetTicks();
    gRmkAiNextTick = SDL_GetTicks() + 1500;
    resetRmkWorkspace();
    gStatusBanner = "[" + cleanPeerLabel(gRmkSeats[seatIdx].name) + "] 出牌 " + std::to_string(playedIds.size()) + " 张！轮到 [" + cleanPeerLabel(gRmkSeats[gRmkTurnSeat].name) + "]";
    broadcastRmkState();
}

// ============================================================================
// Mid-Game Forfeit / Escape Settlement (Closes Multi-Human Quit Exploit!)
// ============================================================================
static void settleForfeitPenaltyOnSeat(AppScreenMode mode, int quitterSeat, bool isLocalQuitter) {
    int stake = RoomRulesHelper::normalizeAnte(gCoinAnte);
    auto applyForfeit = [&](auto& seats, int mySeat, bool& settledFlag, std::string& phase, int& winnerSeat, const std::string& gameLabel) {
        if (settledFlag || quitterSeat < 0 || quitterSeat >= (int)seats.size()) return;
        if (seats[quitterSeat].isAI) return;
        std::vector<int> remainingHumans;
        for (int i = 0; i < (int)seats.size(); ++i) {
            if (i != quitterSeat && !seats[i].isAI) remainingHumans.push_back(i);
        }
        if (remainingHumans.empty()) return;
        settledFlag = true;
        int totalPenalty = stake * (int)remainingHumans.size();
        for (int i = 0; i < (int)seats.size(); ++i) {
            seats[i].lastRoundCoinDelta = 0;
            if (seats[i].isAI) {
                seats[i].score = 1000;
                seats[i].qqCoins = -1;
                seats[i].sessionCoinDelta = 0;
            }
        }
        seats[quitterSeat].lastRoundCoinDelta = -totalPenalty;
        seats[quitterSeat].sessionCoinDelta -= totalPenalty;
        if (quitterSeat == mySeat && isLocalQuitter) {
            applyMyCoinDelta(-totalPenalty);
            seats[quitterSeat].qqCoins = myCurrentCoins();
            seats[quitterSeat].score = myCurrentCoins();
        } else {
            int base = (seats[quitterSeat].qqCoins >= 0) ? seats[quitterSeat].qqCoins : seats[quitterSeat].score;
            int nxt = std::max(0, base - totalPenalty);
            seats[quitterSeat].qqCoins = nxt;
            seats[quitterSeat].score = nxt;
        }
        for (int rh : remainingHumans) {
            seats[rh].lastRoundCoinDelta = stake;
            seats[rh].sessionCoinDelta += stake;
            if (rh == mySeat && !isLocalQuitter) {
                applyMyCoinDelta(stake);
                seats[rh].qqCoins = myCurrentCoins();
                seats[rh].score = myCurrentCoins();
            } else {
                int base = (seats[rh].qqCoins >= 0) ? seats[rh].qqCoins : seats[rh].score;
                int nxt = std::max(0, base + stake);
                seats[rh].qqCoins = nxt;
                seats[rh].score = nxt;
            }
        }
        phase = "roundOver";
        winnerSeat = remainingHumans.front();
        gStatusBanner = "[" + cleanPeerLabel(seats[quitterSeat].name) + "] " + gameLabel + "中途强退判负！扣除 " +
                        std::to_string(totalPenalty) + " 金币赔付在场真人 (+ " + std::to_string(stake) + " 金币/人)";
    };

    if (mode == MODE_DDZ_TABLE) applyForfeit(gDdzSeats, gDdzMySeat, gDdzSettledThisRound, gDdzPhase, gDdzWinnerSeat, "斗地主");
    else if (mode == MODE_MJ_TABLE) applyForfeit(gMjSeats, gMjMySeat, gMjSettledThisRound, gMjPhase, gMjWinnerSeat, "红中麻将");
    else if (mode == MODE_RMK_TABLE) applyForfeit(gRmkSeats, gRmkMySeat, gRmkSettledThisRound, gRmkPhase, gRmkWinnerSeat, "拉密数字牌");
}

static void forfeitAndLeaveCurrentGame(bool exitAppAfter) {
    AppScreenMode prevMode = gScreen;
    bool didForfeit = isActiveMultiHumanMatch();
    int penalty = didForfeit ? computeForfeitPenaltyForMe() : 0;

    if (didForfeit) {
        int mySeat = (prevMode == MODE_DDZ_TABLE) ? gDdzMySeat : ((prevMode == MODE_MJ_TABLE) ? gMjMySeat : gRmkMySeat);
        settleForfeitPenaltyOnSeat(prevMode, mySeat, true);
        if (gIsOnlineRoom && gWs.isConnected()) {
            // Broadcast forfeit settlement before leaving so remaining humans immediately receive their coins!
            if (gIsRoomAuthority) {
                if (prevMode == MODE_DDZ_TABLE) broadcastDdzState();
                else if (prevMode == MODE_MJ_TABLE) broadcastMjState();
                else if (prevMode == MODE_RMK_TABLE) broadcastRmkState();
            }
            std::string forfeitPkt = "{\"kind\":\"forfeitQuit\",\"roomCode\":\"" + MiniJson::esc(wireRoomCode()) +
                                     "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                     "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                     ",\"forfeit\":true,\"forfeitPenalty\":" + std::to_string(penalty) + "}";
            gWs.sendText(forfeitPkt);
        }
    }

    if (gIsOnlineRoom && gWs.isConnected()) {
        std::string leavePkt = "{\"kind\":\"leaveRoom\",\"roomCode\":\"" + MiniJson::esc(wireRoomCode()) +
                               "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                               "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                               (didForfeit ? (",\"forfeit\":true,\"forfeitPenalty\":" + std::to_string(penalty)) : "") + "}";
        gWs.sendText(leavePkt);
        gWs.flushAndDisconnect(120);
        gIsOnlineRoom = false;
        gRoomPeers.clear();
    }

    gQuitConfirmOpen = false;
    gQuitConfirmExitApp = false;
    gDdzPhase = "lobby";
    gMjPhase = "lobby";
    gRmkPhase = "lobby";
    gDdzRound = 1;
    gMjRound = 1;
    gRmkRound = 1;
    gDdzMultiplier = 1;
    gMjMultiplier = 1;
    for (auto& s : gDdzSeats) s.sessionCoinDelta = 0;
    for (auto& s : gMjSeats) s.sessionCoinDelta = 0;
    for (auto& s : gRmkSeats) s.sessionCoinDelta = 0;
    gMjShowTingPopup = false;
    gRmkDrawAnimActive = false;
    gScreen = MODE_LOBBY;
    rebuildLobbySeats();
    if (didForfeit) {
        gStatusBanner = "[强退结算] 您中途退出真人对局，已判负扣除 " + std::to_string(penalty) + " 金币！当前金币: " + std::to_string(myCurrentCoins());
    } else if (!exitAppAfter) {
        gStatusBanner = "已退出牌桌返回大厅";
    }
}

static void requestLeaveActiveGame(bool exitAppAfter = false) {
    if (isActiveMultiHumanMatch()) {
        gQuitConfirmOpen = true;
        gQuitConfirmExitApp = exitAppAfter;
        RmkSoundFX::playUndo();
        return;
    }
    forfeitAndLeaveCurrentGame(exitAppAfter);
}

// ============================================================================
// Network Message Polling (Handles iOS & Android Packets)
// ============================================================================
void forwardGdPacketToNX(const std::string& r, const std::string& k);

static void processIncomingNetworkMessages() {
    auto msgs = gWs.pollMessages();
    for (const auto& raw : msgs) {
        std::string kind = MiniJson::getStr(raw, "kind");
        if (kind.rfind("gd_", 0) == 0) {
            forwardGdPacketToNX(raw, kind);
            continue;
        }
        std::string rc = MiniJson::getStr(raw, "roomCode");
        std::string sender = MiniJson::getStr(raw, "senderPeerName");
        int senderChar = MiniJson::getInt(raw, "senderCharId", 1);
        if (sender == gMyPeerName) continue;

        bool isMjPkt = (rc.rfind("MJ_", 0) == 0);
        bool isRmkPkt = (rc.rfind("RMK_", 0) == 0);
        std::string cleanRc = isMjPkt ? rc.substr(3) : (isRmkPkt ? rc.substr(4) : rc);
        if (cleanRc != gRoomCode) continue;

        if (kind == "roomRoster") {
            int mp = MiniJson::getInt(raw, "maxPlayers", 0);
            if (isRmkPkt && mp >= 2 && mp <= 4) gRmkRoomPlayerCount = mp;
            int rosterAnte = MiniJson::getInt(raw, "coinAnte", -1);
            if (rosterAnte <= 0) rosterAnte = MiniJson::getInt(raw, "ante", -1);
            if (rosterAnte > 0) {
                gCoinAnte = RoomRulesHelper::normalizeAnte(rosterAnte);
                gDdzBaseScore = gCoinAnte;
                gMjBaseScore = gCoinAnte;
            }
            int rosterCap = MiniJson::getInt(raw, "maxMultiplier", -1);
            if (rosterCap < 0) rosterCap = MiniJson::getInt(raw, "capMultiplier", -1);
            if (rosterCap >= 0) {
                int normCap = RoomRulesHelper::normalizeCap(rosterCap);
                if (isMjPkt) gMjMaxMultiplier = normCap;
                else if (!isRmkPkt) gDdzMaxMultiplier = normCap;
            }
            auto rObjs = MiniJson::extractObjectsArray(raw, "roomPeers");
            if (!rObjs.empty()) {
                gRoomPeers.clear();
                for (const auto& ro : rObjs) {
                    std::string pn = MiniJson::getStr(ro, "name");
                    int pc = MiniJson::getInt(ro, "charId", 1);
                    std::string pd = cleanPeerLabel(MiniJson::getStr(ro, "displayName", pn));
                    if (!pn.empty()) gRoomPeers.push_back({pn, pc, pd});
                }
                rebuildLobbySeats();
                std::string hostDisp = cleanPeerLabel(gRoomPeers.front().displayName);
                int cap = isMjPkt ? 4 : (isRmkPkt ? gRmkRoomPlayerCount : 3);
                if (gIsRoomAuthority) {
                    gStatusBanner = "您是房主 (当前 " + std::to_string(gRoomPeers.size()) + "/" + std::to_string(cap) + " 人)";
                } else {
                    gStatusBanner = "已加入房间 " + gRoomCode + " (当前 " + std::to_string(gRoomPeers.size()) + "/" + std::to_string(cap) + " 人) · 房主: " + hostDisp;
                }
            }
        } else if (kind == "joinRequest") {
            int maxP = isMjPkt ? 4 : (isRmkPkt ? gRmkRoomPlayerCount : 3);
            std::string cleanSender = cleanPeerLabel(sender);
            int senderCoins = MiniJson::getInt(raw, "senderQQCoins", -1);
            bool exists = false;
            for (auto& rp : gRoomPeers) {
                if (rp.name == sender) {
                    rp.charId = senderChar;
                    rp.displayName = cleanSender;
                    exists = true;
                }
            }
            if (!exists && (int)gRoomPeers.size() < maxP) {
                gRoomPeers.push_back({sender, senderChar, cleanSender});
                rebuildLobbySeats();
                gStatusBanner = "跨平台玩家 [" + cleanSender + "] 已加入房间 " + gRoomCode + " (自动替换AI座位)！";
            }
            if (senderCoins >= 0) {
                for (auto& s : gDdzSeats) if (s.peerDisplayName == sender && !s.isAI) { s.qqCoins = senderCoins; s.score = senderCoins; }
                for (auto& s : gMjSeats)  if (s.peerDisplayName == sender && !s.isAI) { s.qqCoins = senderCoins; s.score = senderCoins; }
                for (auto& s : gRmkSeats) if (s.peerDisplayName == sender && !s.isAI) { s.qqCoins = senderCoins; s.score = senderCoins; }
            }
            if (gIsRoomAuthority) {
                broadcastRoomRoster();
                if (gSelectedGame == 0) broadcastDdzState();
                else if (gSelectedGame == 1) broadcastMjState();
                else broadcastRmkState();
            }
        } else if (kind == "leaveRoom" || kind == "forfeitQuit") {
            std::string cleanSender = cleanPeerLabel(sender);
            bool midMatchForfeit = false;
            if (gScreen == MODE_DDZ_TABLE && (gDdzPhase == "bidding" || gDdzPhase == "playing")) {
                for (int i = 0; i < (int)gDdzSeats.size(); ++i) {
                    if (gDdzSeats[i].peerDisplayName == sender && !gDdzSeats[i].isAI) {
                        if (countRealHumansInSeats(gDdzSeats) > 1 && !gDdzSettledThisRound) {
                            settleForfeitPenaltyOnSeat(MODE_DDZ_TABLE, i, false);
                            midMatchForfeit = true;
                        }
                        gDdzSeats[i].isAI = true;
                        gDdzSeats[i].score = 1000;
                        gDdzSeats[i].qqCoins = -1;
                        gDdzSeats[i].sessionCoinDelta = 0;
                        std::string orig = cleanPeerLabel(gDdzSeats[i].name);
                        if (orig.find("AI接管") == std::string::npos) gDdzSeats[i].name = orig + " (AI接管)";
                        gDdzSeats[i].lastActionText = midMatchForfeit ? "强退判负" : "AI接管中";
                    }
                }
            } else if (gScreen == MODE_MJ_TABLE && (gMjPhase == "playing" || gMjPhase == "claimWindow")) {
                for (int i = 0; i < (int)gMjSeats.size(); ++i) {
                    if (gMjSeats[i].peerDisplayName == sender && !gMjSeats[i].isAI) {
                        if (countRealHumansInSeats(gMjSeats) > 1 && !gMjSettledThisRound) {
                            settleForfeitPenaltyOnSeat(MODE_MJ_TABLE, i, false);
                            midMatchForfeit = true;
                        }
                        gMjSeats[i].isAI = true;
                        gMjSeats[i].score = 1000;
                        gMjSeats[i].qqCoins = -1;
                        gMjSeats[i].sessionCoinDelta = 0;
                        std::string orig = cleanPeerLabel(gMjSeats[i].name);
                        if (orig.find("AI接管") == std::string::npos) gMjSeats[i].name = orig + " (AI接管)";
                        gMjSeats[i].lastActionText = midMatchForfeit ? "强退判负" : "AI接管中";
                    }
                }
            } else if (gScreen == MODE_RMK_TABLE && gRmkPhase == "playing") {
                for (int i = 0; i < (int)gRmkSeats.size(); ++i) {
                    if (gRmkSeats[i].peerDisplayName == sender && !gRmkSeats[i].isAI) {
                        if (countRealHumansInSeats(gRmkSeats) > 1 && !gRmkSettledThisRound) {
                            settleForfeitPenaltyOnSeat(MODE_RMK_TABLE, i, false);
                            midMatchForfeit = true;
                        }
                        gRmkSeats[i].isAI = true;
                        gRmkSeats[i].score = 1000;
                        gRmkSeats[i].qqCoins = -1;
                        gRmkSeats[i].sessionCoinDelta = 0;
                        std::string orig = cleanPeerLabel(gRmkSeats[i].name);
                        if (orig.find("AI接管") == std::string::npos) gRmkSeats[i].name = orig + " (AI接管)";
                    }
                }
            }

            gRoomPeers.erase(std::remove_if(gRoomPeers.begin(), gRoomPeers.end(), [&](const RoomPeer& p) {
                return p.name == sender;
            }), gRoomPeers.end());
            if (!gRoomPeers.empty() && gRoomPeers.front().name == gMyPeerName) {
                gIsRoomAuthority = true;
            }
            if (gScreen == MODE_LOBBY) {
                rebuildLobbySeats();
                gStatusBanner = "玩家 [" + cleanSender + "] 已离开房间";
            } else if (gScreen == MODE_DDZ_TABLE) {
                if (!midMatchForfeit) gStatusBanner = "玩家 [" + cleanSender + "] 已退出，由AI自动接管出牌！";
                if (gIsRoomAuthority) {
                    broadcastDdzState();
                    gDdzAiNextTick = SDL_GetTicks() + 600;
                }
            } else if (gScreen == MODE_MJ_TABLE) {
                if (!midMatchForfeit) gStatusBanner = "玩家 [" + cleanSender + "] 已退出，由AI自动接管！";
                if (gIsRoomAuthority) {
                    broadcastMjState();
                    gMjAiNextTick = SDL_GetTicks() + 600;
                }
            } else if (gScreen == MODE_RMK_TABLE) {
                if (!midMatchForfeit) gStatusBanner = "玩家 [" + cleanSender + "] 已退出，由AI自动接管！";
                if (gIsRoomAuthority) {
                    broadcastRmkState();
                    gRmkAiNextTick = SDL_GetTicks() + 600;
                }
            }
        } else if (kind == "bidAction" && gIsRoomAuthority && !isMjPkt && !isRmkPkt) {
            if (gDdzTurnSeat >= 0 && gDdzTurnSeat < 3 && gDdzSeats[gDdzTurnSeat].peerDisplayName == sender) {
                int bid = MiniJson::getInt(raw, "bidScore", 0);
                handleDdzBid(gDdzTurnSeat, bid);
            }
        } else if (kind == "passAction" && gIsRoomAuthority && !isMjPkt && !isRmkPkt) {
            if (gDdzTurnSeat >= 0 && gDdzTurnSeat < 3 && gDdzSeats[gDdzTurnSeat].peerDisplayName == sender) {
                handleDdzPass(gDdzTurnSeat);
            }
        } else if (kind == "playCardsAction" && gIsRoomAuthority && !isMjPkt && !isRmkPkt) {
            if (gDdzTurnSeat >= 0 && gDdzTurnSeat < 3 && gDdzSeats[gDdzTurnSeat].peerDisplayName == sender) {
                auto cardObjs = MiniJson::extractObjectsArray(raw, "playedCards");
                std::vector<DdzCard> played;
                for (const auto& co : cardObjs) played.push_back(DdzCard::fromJson(co));
                DdzEvalHand ev = DdzEvaluator::evaluate(played);
                bool freeLead = (gDdzLastPlaySeat == gDdzTurnSeat || gDdzLastPlaySeat == -1);
                if (ev.category != "invalid" && (freeLead || DdzEvaluator::canBeat(ev, gDdzLastValid))) {
                    executeDdzPlay(gDdzTurnSeat, ev);
                }
            }
        } else if (kind == "discardAction" && gIsRoomAuthority && isMjPkt) {
            if (gMjTurnSeat >= 0 && gMjTurnSeat < 4 && gMjSeats[gMjTurnSeat].peerDisplayName == sender) {
                std::string tid = MiniJson::getStr(raw, "tileId");
                executeMjDiscard(gMjTurnSeat, tid);
            }
        } else if (kind == "claimAction" && gIsRoomAuthority && isMjPkt) {
            std::string act = MiniJson::getStr(raw, "actionType");
            int actorSeat = -1;
            for (int i = 0; i < 4; ++i) if (gMjSeats[i].peerDisplayName == sender) actorSeat = i;
            if (actorSeat >= 0 && gMjPhase == "claimWindow" && gMjClaimFromSeat >= 0 && gMjClaimFromSeat < 4) {
                if (act == "hu" && gMjCanHu) {
                    executeMjWin(actorSeat, gMjClaimFromSeat, "接炮胡牌");
                } else if (act == "pong" || act == "kong") {
                    if (!gMjSeats[gMjClaimFromSeat].discards.empty()) gMjSeats[gMjClaimFromSeat].discards.pop_back();
                    int needRem = (act == "kong") ? 3 : 2, rem = 0;
                    auto& h = gMjSeats[actorSeat].hand;
                    for (auto it = h.begin(); it != h.end() && rem < needRem;) {
                        if (it->suit == gMjClaimTile.suit && it->rank == gMjClaimTile.rank) { it = h.erase(it); rem++; }
                        else ++it;
                    }
                    gMjSeats[actorSeat].melds.push_back({gMjClaimTile.id, (act == "kong") ? "明杠" : "碰", gMjClaimTile});
                    gMjHasClaim = false;
                    if (act == "kong") {
                        triggerMjClaimBanner(actorSeat, "明杠", gMjClaimTile);
                        drawMjTileForSeat(actorSeat);
                    } else {
                        triggerMjClaimBanner(actorSeat, "碰牌", gMjClaimTile);
                        gMjPhase = "playing";
                        gMjTurnSeat = actorSeat;
                        gMjCanSelfHuTurn = false;
                        gMjTurnStartTick = SDL_GetTicks();
                        broadcastMjState();
                    }
                } else {
                    gMjHasClaim = false;
                    drawMjTileForSeat((gMjClaimFromSeat + 1) % 4);
                }
            }
        } else if (kind == "selfAction" && gIsRoomAuthority && isMjPkt) {
            int actorSeat = -1;
            for (int i = 0; i < 4; ++i) if (gMjSeats[i].peerDisplayName == sender) actorSeat = i;
            std::string act = MiniJson::getStr(raw, "actionType");
            if (actorSeat >= 0 && actorSeat == gMjTurnSeat && gMjPhase == "playing") {
                if (act == "selfHu" && gMjCanSelfHuTurn && MjEvaluator::canHu(gMjSeats[actorSeat].hand, (int)gMjSeats[actorSeat].melds.size())) {
                    executeMjWin(actorSeat, -1, "自摸胡牌");
                } else if (act == "selfKong") {
                    auto opts = MjEvaluator::selfKongOptions(gMjSeats[actorSeat].hand, gMjSeats[actorSeat].melds);
                    if (!opts.empty()) executeMjSelfKong(actorSeat, opts.front());
                }
            }
        } else if (kind == "drawTileAction" && gIsRoomAuthority && isRmkPkt) {
            if (gRmkTurnSeat >= 0 && gRmkTurnSeat < (int)gRmkSeats.size() && gRmkSeats[gRmkTurnSeat].peerDisplayName == sender) {
                executeRmkDraw(gRmkTurnSeat, "摸牌过");
            }
        } else if (kind == "commitTurnAction" && gIsRoomAuthority && isRmkPkt) {
            if (gRmkTurnSeat >= 0 && gRmkTurnSeat < (int)gRmkSeats.size() && gRmkSeats[gRmkTurnSeat].peerDisplayName == sender) {
                auto mObjs = MiniJson::extractObjectsArray(raw, "tableMelds");
                std::vector<RmkMeld> nms;
                for (const auto& mo : mObjs) {
                    RmkMeld m; m.id = MiniJson::getStr(mo, "id");
                    auto tObjs = MiniJson::extractObjectsArray(mo, "tiles");
                    for (const auto& to : tObjs) m.tiles.push_back(RmkTile::fromJson(to));
                    nms.push_back(m);
                }
                std::set<std::string> pids;
                size_t pPos = raw.find("\"committedHandIds\"");
                if (pPos != std::string::npos) {
                    size_t lb = raw.find('[', pPos), rb = raw.find(']', lb);
                    if (lb != std::string::npos && rb != std::string::npos) {
                        std::string sub = raw.substr(lb + 1, rb - lb - 1);
                        size_t q1 = 0;
                        while ((q1 = sub.find('"', q1)) != std::string::npos) {
                            size_t q2 = sub.find('"', q1 + 1);
                            if (q2 == std::string::npos) break;
                            pids.insert(sub.substr(q1 + 1, q2 - q1 - 1));
                            q1 = q2 + 1;
                        }
                    }
                }
                executeRmkCommit(gRmkTurnSeat, nms, pids);
            }
        } else if (kind == "stateSync") {
            std::string hostName = MiniJson::getStr(raw, "hostPeerName");
            gIsRoomAuthority = (hostName == gMyPeerName);
            std::string banner = sanitizeForSwitchFont(MiniJson::getStr(raw, "statusBanner"));
            if (!banner.empty()) gStatusBanner = banner;
            int syncAnte = MiniJson::getInt(raw, "coinAnte", -1);
            if (syncAnte <= 0) syncAnte = MiniJson::getInt(raw, "ante", -1);
            if (syncAnte > 0) {
                gCoinAnte = RoomRulesHelper::normalizeAnte(syncAnte);
                gDdzBaseScore = gCoinAnte;
                gMjBaseScore = gCoinAnte;
            }

            auto rObjs = MiniJson::extractObjectsArray(raw, "roomPeers");
            if (!rObjs.empty()) {
                gRoomPeers.clear();
                for (const auto& ro : rObjs) {
                    std::string pn = MiniJson::getStr(ro, "name");
                    int pc = MiniJson::getInt(ro, "charId", 1);
                    std::string pd = cleanPeerLabel(MiniJson::getStr(ro, "displayName", pn));
                    if (!pn.empty()) gRoomPeers.push_back({pn, pc, pd});
                }
            }

            if (isRmkPkt) {
                gSelectedGame = 2;
                std::string prevPhase = gRmkPhase;
                gRmkPhase = MiniJson::getStr(raw, "phase", gRmkPhase);
                if (gRmkPhase == "playing") gRmkSettledThisRound = false;
                gRmkTurnSeat = MiniJson::getInt(raw, "currentTurnSeat", gRmkTurnSeat);
                gRmkPoolCount = MiniJson::getInt(raw, "poolCount", gRmkPoolCount);
                gRmkRound = MiniJson::getInt(raw, "currentRound", gRmkRound);
                gRmkWinnerSeat = MiniJson::getInt(raw, "winnerSeat", gRmkWinnerSeat);
                auto sObjs = MiniJson::extractObjectsArray(raw, "seats");
                if (sObjs.size() >= 2 && sObjs.size() <= 4) {
                    gRmkRoomPlayerCount = (int)sObjs.size();
                    gRmkSeats.resize(gRmkRoomPlayerCount);
                    for (int i = 0; i < gRmkRoomPlayerCount; ++i) {
                        gRmkSeats[i].id = i;
                        gRmkSeats[i].name = cleanPeerLabel(MiniJson::getStr(sObjs[i], "name", gRmkSeats[i].name));
                        gRmkSeats[i].characterId = MiniJson::getInt(sObjs[i], "characterId", 1);
                        gRmkSeats[i].isAI = MiniJson::getBool(sObjs[i], "isAI", false);
                        gRmkSeats[i].peerDisplayName = MiniJson::getStr(sObjs[i], "peerDisplayName");
                        gRmkSeats[i].hasBrokenIce = MiniJson::getBool(sObjs[i], "hasBrokenIce", false);
                        gRmkSeats[i].score = gRmkSeats[i].isAI ? 1000 : MiniJson::getInt(sObjs[i], "score", 1000);
                        gRmkSeats[i].qqCoins = gRmkSeats[i].isAI ? -1 : MiniJson::getInt(sObjs[i], "qqCoins", -1);
                        gRmkSeats[i].sessionCoinDelta = gRmkSeats[i].isAI ? 0 : MiniJson::getInt(sObjs[i], "sessionCoinDelta", 0);
                        gRmkSeats[i].lastRoundCoinDelta = gRmkSeats[i].isAI ? 0 : MiniJson::getInt(sObjs[i], "lastRoundCoinDelta", 0);
                        if (gRmkSeats[i].peerDisplayName == gMyPeerName) gRmkMySeat = i;
                        auto hObjs = MiniJson::extractObjectsArray(sObjs[i], "hand");
                        gRmkSeats[i].hand.clear();
                        for (const auto& to : hObjs) gRmkSeats[i].hand.push_back(RmkTile::fromJson(to));
                    }
                    if (gRmkMySeat < 0 || gRmkMySeat >= gRmkRoomPlayerCount) gRmkMySeat = 0;
                    if (gRmkPhase == "roundOver" && prevPhase != "roundOver" && !gRmkSettledThisRound && !gIsRoomAuthority) {
                        gRmkSettledThisRound = true;
                        int myD = gRmkSeats[gRmkMySeat].lastRoundCoinDelta;
                        if (myD != 0 && !gRmkSeats[gRmkMySeat].isAI) applyMyCoinDelta(myD);
                    }
                }
                auto mObjs = MiniJson::extractObjectsArray(raw, "tableMelds");
                gRmkTableMelds.clear();
                for (const auto& mo : mObjs) {
                    RmkMeld m; m.id = MiniJson::getStr(mo, "id");
                    auto tObjs = MiniJson::extractObjectsArray(mo, "tiles");
                    for (const auto& to : tObjs) m.tiles.push_back(RmkTile::fromJson(to));
                    gRmkTableMelds.push_back(m);
                }
                gRmkTurnStartTick = SDL_GetTicks();
                resetRmkWorkspace();
                if (gRmkPhase != "lobby") gScreen = MODE_RMK_TABLE;
                else if (gScreen == MODE_RMK_TABLE) gScreen = MODE_LOBBY;
            } else if (!isMjPkt) {
                gSelectedGame = 0;
                std::string prevPhase = gDdzPhase;
                gDdzPhase = MiniJson::getStr(raw, "phase", gDdzPhase);
                if (gDdzPhase == "bidding" || gDdzPhase == "playing") gDdzSettledThisRound = false;
                gDdzTurnSeat = MiniJson::getInt(raw, "currentTurnSeat", gDdzTurnSeat);
                gDdzHighestBid = MiniJson::getInt(raw, "highestBid", gDdzHighestBid);
                gDdzHighestBidder = MiniJson::getInt(raw, "highestBidderSeat", gDdzHighestBidder);
                gDdzBidsCount = MiniJson::getInt(raw, "bidsCount", gDdzBidsCount);
                int syncDdzCap = MiniJson::getInt(raw, "maxMultiplier", -1);
                if (syncDdzCap < 0) syncDdzCap = MiniJson::getInt(raw, "capMultiplier", -1);
                if (syncDdzCap >= 0) gDdzMaxMultiplier = RoomRulesHelper::normalizeCap(syncDdzCap);
                gDdzMultiplier = RoomRulesHelper::applyMultiplierCap(MiniJson::getInt(raw, "multiplier", gDdzMultiplier), gDdzMaxMultiplier);
                int prevLastPlay = gDdzLastPlaySeat;
                gDdzLastPlaySeat = MiniJson::getInt(raw, "lastPlaySeat", gDdzLastPlaySeat);
                std::string lvhObj = MiniJson::extractObject(raw, "lastValidHand");
                if (!lvhObj.empty()) {
                    DdzEvalHand parsedLvh = DdzEvalHand::fromJson(lvhObj);
                    if (parsedLvh.category != "invalid") {
                        bool isNewPlay = (prevLastPlay != gDdzLastPlaySeat || parsedLvh.cards.size() != gDdzLastValid.cards.size() ||
                                          (!parsedLvh.cards.empty() && !gDdzLastValid.cards.empty() && parsedLvh.cards[0].id != gDdzLastValid.cards[0].id));
                        gDdzLastValid = parsedLvh;
                        if (isNewPlay && gDdzLastPlaySeat >= 0) {
                            gDdzPlayFlightCards = parsedLvh.cards;
                            gDdzPlayFlightSeat = gDdzLastPlaySeat;
                            gDdzPlayFlightTick = SDL_GetTicks();
                            if (parsedLvh.category == "rocket") { gDdzVfxText = "王炸! x2"; gDdzVfxTick = SDL_GetTicks(); }
                            else if (parsedLvh.category == "bomb") { gDdzVfxText = "炸弹! x2"; gDdzVfxTick = SDL_GetTicks(); }
                            else if (parsedLvh.category == "airplane") { gDdzVfxText = "飞机起飞!"; gDdzVfxTick = SDL_GetTicks(); }
                            RmkSoundFX::playSnap();
                        }
                    }
                } else if (gDdzLastPlaySeat == -1 || gDdzPhase == "bidding") {
                    gDdzLastValid = DdzEvalHand{};
                }
                gDdzWinnerSeat = MiniJson::getInt(raw, "winnerSeat", gDdzWinnerSeat);
                gDdzRound = MiniJson::getInt(raw, "currentRound", gDdzRound);
                gDdzTotalRounds = MiniJson::getInt(raw, "totalRounds", gDdzTotalRounds);
                gDdzBaseScore = MiniJson::getInt(raw, "baseScore", gDdzBaseScore);
                gDdzTurnLimit = MiniJson::getInt(raw, "turnTimeLimit", gDdzTurnLimit);
                gDdzTurnStartTick = SDL_GetTicks();

                auto hcObjs = MiniJson::extractObjectsArray(raw, "holeCards");
                if (!hcObjs.empty()) {
                    gDdzHoleCards.clear();
                    for (const auto& ho : hcObjs) gDdzHoleCards.push_back(DdzCard::fromJson(ho));
                }
                auto seatObjs = MiniJson::extractObjectsArray(raw, "seats");
                if (seatObjs.size() == 3) {
                    for (int i = 0; i < 3; ++i) {
                        gDdzSeats[i].name = cleanPeerLabel(MiniJson::getStr(seatObjs[i], "name", gDdzSeats[i].name));
                        gDdzSeats[i].characterId = MiniJson::getInt(seatObjs[i], "characterId", 1);
                        gDdzSeats[i].isAI = MiniJson::getBool(seatObjs[i], "isAI", false);
                        gDdzSeats[i].peerDisplayName = MiniJson::getStr(seatObjs[i], "peerDisplayName");
                        gDdzSeats[i].isLandlord = MiniJson::getBool(seatObjs[i], "isLandlord", false);
                        gDdzSeats[i].lastActionText = sanitizeForSwitchFont(MiniJson::getStr(seatObjs[i], "lastActionText"));
                        gDdzSeats[i].score = gDdzSeats[i].isAI ? 1000 : MiniJson::getInt(seatObjs[i], "score", 1000);
                        gDdzSeats[i].qqCoins = gDdzSeats[i].isAI ? -1 : MiniJson::getInt(seatObjs[i], "qqCoins", -1);
                        gDdzSeats[i].sessionCoinDelta = gDdzSeats[i].isAI ? 0 : MiniJson::getInt(seatObjs[i], "sessionCoinDelta", 0);
                        gDdzSeats[i].lastRoundCoinDelta = gDdzSeats[i].isAI ? 0 : MiniJson::getInt(seatObjs[i], "lastRoundCoinDelta", 0);
                        if (gDdzSeats[i].peerDisplayName == gMyPeerName) gDdzMySeat = i;

                        auto hObjs = MiniJson::extractObjectsArray(seatObjs[i], "hand");
                        gDdzSeats[i].hand.clear();
                        for (const auto& co : hObjs) gDdzSeats[i].hand.push_back(DdzCard::fromJson(co));

                        auto lpObjs = MiniJson::extractObjectsArray(seatObjs[i], "lastPlayedCards");
                        gDdzSeats[i].lastPlayedCards.clear();
                        for (const auto& co : lpObjs) gDdzSeats[i].lastPlayedCards.push_back(DdzCard::fromJson(co));
                    }
                    if (gDdzMySeat < 0 || gDdzMySeat >= 3) gDdzMySeat = 0;
                    if (gDdzCursor >= (int)gDdzSeats[gDdzMySeat].hand.size()) {
                        gDdzCursor = std::max(0, (int)gDdzSeats[gDdzMySeat].hand.size() - 1);
                    }
                    if (gDdzPhase == "roundOver" && prevPhase != "roundOver" && !gDdzSettledThisRound && !gIsRoomAuthority) {
                        gDdzSettledThisRound = true;
                        int myD = gDdzSeats[gDdzMySeat].lastRoundCoinDelta;
                        if (myD != 0 && !gDdzSeats[gDdzMySeat].isAI) applyMyCoinDelta(myD);
                    }
                }
                if (gDdzPhase != "lobby") gScreen = MODE_DDZ_TABLE;
                else if (gScreen == MODE_DDZ_TABLE) gScreen = MODE_LOBBY;
            } else {
                gSelectedGame = 1;
                std::string prevPhase = gMjPhase;
                gMjPhase = MiniJson::getStr(raw, "phase", gMjPhase);
                if (gMjPhase == "playing") gMjSettledThisRound = false;
                gMjTurnSeat = MiniJson::getInt(raw, "currentTurnSeat", gMjTurnSeat);
                gMjWallCount = MiniJson::getInt(raw, "wallCount", gMjWallCount);
                gMjWinnerSeat = MiniJson::getInt(raw, "winnerSeat", gMjWinnerSeat);
                gMjWinReason = sanitizeForSwitchFont(MiniJson::getStr(raw, "winReason", gMjWinReason));
                gMjDrawnTileId = MiniJson::getStr(raw, "drawnTileId", "");
                gMjRound = MiniJson::getInt(raw, "currentRound", gMjRound);
                gMjTotalRounds = MiniJson::getInt(raw, "totalRounds", gMjTotalRounds);
                int syncMjCap = MiniJson::getInt(raw, "maxMultiplier", -1);
                if (syncMjCap < 0) syncMjCap = MiniJson::getInt(raw, "capMultiplier", -1);
                if (syncMjCap >= 0) gMjMaxMultiplier = RoomRulesHelper::normalizeCap(syncMjCap);
                gMjMultiplier = RoomRulesHelper::applyMultiplierCap(MiniJson::getInt(raw, "multiplier", gMjMultiplier), gMjMaxMultiplier);
                gMjBaseScore = MiniJson::getInt(raw, "baseScore", gMjBaseScore);
                gMjTurnLimit = MiniJson::getInt(raw, "turnTimeLimit", gMjTurnLimit);
                gMjTurnStartTick = SDL_GetTicks();

                auto seatObjs = MiniJson::extractObjectsArray(raw, "seats");
                if (seatObjs.size() == 4) {
                    for (int i = 0; i < 4; ++i) {
                        gMjSeats[i].name = cleanPeerLabel(MiniJson::getStr(seatObjs[i], "name", gMjSeats[i].name));
                        gMjSeats[i].characterId = MiniJson::getInt(seatObjs[i], "characterId", 1);
                        gMjSeats[i].isAI = MiniJson::getBool(seatObjs[i], "isAI", false);
                        gMjSeats[i].peerDisplayName = MiniJson::getStr(seatObjs[i], "peerDisplayName");
                        gMjSeats[i].score = gMjSeats[i].isAI ? 1000 : MiniJson::getInt(seatObjs[i], "score", 1000);
                        gMjSeats[i].qqCoins = gMjSeats[i].isAI ? -1 : MiniJson::getInt(seatObjs[i], "qqCoins", -1);
                        gMjSeats[i].sessionCoinDelta = gMjSeats[i].isAI ? 0 : MiniJson::getInt(seatObjs[i], "sessionCoinDelta", 0);
                        gMjSeats[i].lastRoundCoinDelta = gMjSeats[i].isAI ? 0 : MiniJson::getInt(seatObjs[i], "lastRoundCoinDelta", 0);
                        gMjSeats[i].isDealer = MiniJson::getBool(seatObjs[i], "isDealer", false);
                        gMjSeats[i].lastActionText = sanitizeForSwitchFont(MiniJson::getStr(seatObjs[i], "lastActionText"));
                        if (gMjSeats[i].peerDisplayName == gMyPeerName) gMjMySeat = i;

                        auto hObjs = MiniJson::extractObjectsArray(seatObjs[i], "hand");
                        gMjSeats[i].hand.clear();
                        for (const auto& to : hObjs) gMjSeats[i].hand.push_back(MjTile::fromJson(to));

                        auto mObjs = MiniJson::extractObjectsArray(seatObjs[i], "melds");
                        gMjSeats[i].melds.clear();
                        for (const auto& mo : mObjs) gMjSeats[i].melds.push_back(MjMeld::fromJson(mo));

                        auto dObjs = MiniJson::extractObjectsArray(seatObjs[i], "discards");
                        gMjSeats[i].discards.clear();
                        for (const auto& to : dObjs) gMjSeats[i].discards.push_back(MjTile::fromJson(to));
                    }
                    if (gMjMySeat < 0 || gMjMySeat >= 4) gMjMySeat = 0;
                    if (gMjCursor >= (int)gMjSeats[gMjMySeat].hand.size()) {
                        gMjCursor = std::max(0, (int)gMjSeats[gMjMySeat].hand.size() - 1);
                    }
                    gMjCanSelfHuTurn = (gMjPhase == "playing") &&
                        (!gMjDrawnTileId.empty() || (gMjTurnSeat >= 0 && gMjTurnSeat < 4 && (gMjSeats[gMjTurnSeat].hand.size() % 3 == 2)));
                    if (gMjPhase == "roundOver" && prevPhase != "roundOver" && !gMjSettledThisRound && !gIsRoomAuthority) {
                        gMjSettledThisRound = true;
                        int myD = gMjSeats[gMjMySeat].lastRoundCoinDelta;
                        if (myD != 0 && !gMjSeats[gMjMySeat].isAI) applyMyCoinDelta(myD);
                    }
                }
                // Check pendingClaim for my seat
                std::string claimObj = MiniJson::extractObject(raw, "pendingClaim");
                if (!claimObj.empty() && gMjPhase == "claimWindow") {
                    int claimer = MiniJson::getInt(claimObj, "claimerSeat", -1);
                    if (claimer == gMjMySeat) {
                        gMjHasClaim = true;
                        gMjClaimFromSeat = MiniJson::getInt(claimObj, "fromSeat", 0);
                        gMjCanHu = MiniJson::getBool(claimObj, "canHu", false);
                        gMjCanKong = MiniJson::getBool(claimObj, "canKong", false);
                        gMjCanPong = MiniJson::getBool(claimObj, "canPong", true);
                        gMjClaimStartTick = SDL_GetTicks();
                        std::string tObj = MiniJson::extractObject(claimObj, "tile");
                        if (!tObj.empty()) gMjClaimTile = MjTile::fromJson(tObj);
                    } else {
                        gMjHasClaim = false;
                    }
                } else if (gMjPhase != "claimWindow") {
                    gMjHasClaim = false;
                }

                if (gMjPhase != "lobby") gScreen = MODE_MJ_TABLE;
                else if (gScreen == MODE_MJ_TABLE) gScreen = MODE_LOBBY;
            }
        }
    }
}

// ============================================================================
// High-Res K-ON! Rendering Helpers (Animated Mascots, 3D Cards & Tiles, Badges)
// ============================================================================
static void drawCharAvatar(int charId, int x, int y, int w, int h, bool isActive = false) {
    int cid = (charId >= 1 && charId <= 5) ? charId : 1;
    // Use full desktop mascot sprite sheet (sheet_1..5.png) for live animation!
    SDL_Texture* sheet = getTexture("romfs:/cards/sheet_" + std::to_string(cid) + ".png");
    if (sheet) {
        int fw = (cid >= 4) ? 112 : 96;
        int fh = 96;
        int row = isActive ? 2 : 0;
        int maxCols = isActive ? 6 : 4;
        int col = ((SDL_GetTicks() / (isActive ? 150 : 230)) + cid) % maxCols;
        SDL_Rect src = {col * fw, row * fh, fw, fh};
        SDL_Rect dst = {x, y, w, h};
        SDL_RenderCopy(gRenderer, sheet, &src, &dst);
        return;
    }
    SDL_Texture* tex = getTexture("romfs:/cards/char_" + std::to_string(cid) + ".png");
    if (tex) {
        SDL_Rect dst = {x, y, w, h};
        SDL_RenderCopy(gRenderer, tex, nullptr, &dst);
    }
}

static void drawTeaPartyBanner(int x, int y, int w, int h) {
    SDL_Texture* strip = getTexture("romfs:/cards/teaparty_strip.png");
    if (strip) {
        int tick = (SDL_GetTicks() / 260) % 4;
        SDL_Rect src = {tick * 288, 0, 288, 160};
        SDL_Rect dst = {x, y, w, h};
        SDL_RenderCopy(gRenderer, strip, &src, &dst);
    }
}

static void drawActionButton(int x, int y, int w, int h, const std::string& keyTag, const std::string& label, SDL_Color bg, SDL_Color border = COL_GOLD, bool enabled = true) {
    SDL_Color fillCol = enabled ? bg : SDL_Color{55, 62, 60, 210};
    drawRoundedRectFill(x + 2, y + 3, w, h, 12, {0, 0, 0, 110});
    drawRoundedRectFill(x, y, w, h, 12, fillCol);
    drawRoundedRectOutline(x, y, w, h, 12, enabled ? border : COL_GRAY, enabled ? 2 : 1);
    if (!keyTag.empty()) {
        drawRoundedRectFill(x + 10, y + (h - 26) / 2, 34, 26, 7, enabled ? COL_GOLD : COL_GRAY);
        drawText(gFontSmall, keyTag, x + 27, y + (h - 26) / 2 + 3, COL_BLACK, true);
        drawText(gFontMed, label, x + 48 + (w - 54) / 2, y + (h - 22) / 2, enabled ? COL_WHITE : COL_GRAY, true);
    } else {
        drawText(gFontMed, label, x + w / 2, y + (h - 22) / 2, enabled ? COL_WHITE : COL_GRAY, true);
    }
}

static void drawPokerCard(const DdzCard& c, int x, int y, int w, int h, bool isCursor, bool isSelected) {
    int lift = (w >= 70) ? (int)smoothLiftOffset("ddz_" + c.id, isSelected, 24.0f) : (isSelected ? 18 : 0);
    int drawY = y - lift;
    SDL_Texture* baseTex = getTexture("romfs:/cards/poker_front.png");
    if (baseTex) {
        SDL_Rect bDst = {x - 2, drawY - 2, w + 4, h + 4};
        SDL_RenderCopy(gRenderer, baseTex, nullptr, &bDst);
    } else {
        drawRoundedRectFill(x, drawY, w, h, 8, COL_WHITE);
    }

    int headerH = std::max(21, h / 5);
    // Crisp white top header strip (1:1 with iOS/Android K-ON poker cards so rank+suit never cover art)
    drawRoundedRectFill(x + 2, drawY + 2, w - 4, headerH, 5, {252, 250, 246, 255});
    SDL_Color idxCol = c.isRed() ? SDL_Color{215, 25, 35, 255} : COL_BLACK;
    drawText(gFontSmall, c.rankLabel(), x + 5, drawY + 2, idxCol);
    if (c.rank < 16) {
        int sx = x + (c.rank == 10 ? 28 : 21);
        int sy = drawY + 11;
        SDL_SetRenderDrawColor(gRenderer, idxCol.r, idxCol.g, idxCol.b, 255);
        if (c.suit == "♦") {
            for (int dy = -5; dy <= 5; ++dy) {
                int hw = 5 - std::abs(dy);
                SDL_RenderDrawLine(gRenderer, sx - hw, sy + dy, sx + hw, sy + dy);
            }
        } else if (c.suit == "♥") {
            SDL_Rect l1 = {sx - 4, sy - 4, 4, 4}, l2 = {sx + 1, sy - 4, 4, 4};
            SDL_RenderFillRect(gRenderer, &l1);
            SDL_RenderFillRect(gRenderer, &l2);
            for (int dy = 0; dy <= 5; ++dy) {
                int hw = 5 - dy;
                SDL_RenderDrawLine(gRenderer, sx - hw, sy + dy, sx + hw, sy + dy);
            }
        } else if (c.suit == "♣") {
            SDL_Rect c1 = {sx - 2, sy - 5, 4, 4}, c2 = {sx - 5, sy - 1, 4, 4}, c3 = {sx + 1, sy - 1, 4, 4};
            SDL_RenderFillRect(gRenderer, &c1);
            SDL_RenderFillRect(gRenderer, &c2);
            SDL_RenderFillRect(gRenderer, &c3);
            SDL_RenderDrawLine(gRenderer, sx, sy + 1, sx, sy + 5);
        } else {
            for (int dy = -5; dy <= 1; ++dy) {
                int hw = (dy + 5) * 5 / 6;
                SDL_RenderDrawLine(gRenderer, sx - hw, sy + dy, sx + hw, sy + dy);
            }
            SDL_RenderDrawLine(gRenderer, sx, sy + 1, sx, sy + 5);
            SDL_RenderDrawLine(gRenderer, sx - 2, sy + 5, sx + 2, sy + 5);
        }
    }

    SDL_Texture* tex = getTexture(c.romfsImagePath());
    if (tex) {
        SDL_Rect dst = {x + 3, drawY + headerH, w - 6, h - headerH - 4};
        SDL_RenderCopy(gRenderer, tex, nullptr, &dst);
    }
    drawRoundedRectOutline(x, drawY, w, h, 7, {42, 48, 56, 170}, 1);

    if (isCursor) {
        drawRoundedRectOutline(x - 3, drawY - 3, w + 6, h + 6, 9, COL_GOLD, 3);
        drawText(gFontSmall, "▲", x + w / 2, drawY + h + 2, COL_GOLD, true);
    } else if (isSelected) {
        drawRoundedRectOutline(x - 1, drawY - 1, w + 2, h + 2, 8, COL_HUMAN_GREEN, 3);
    }
}

static void drawPokerBack(int x, int y, int w, int h) {
    SDL_Texture* tex = getTexture("romfs:/cards/poker_back.png");
    if (tex) {
        SDL_Rect dst = {x, y, w, h};
        SDL_RenderCopy(gRenderer, tex, nullptr, &dst);
    } else {
        drawRoundedRectFill(x, y, w, h, 6, COL_CRIMSON);
        drawRoundedRectOutline(x, y, w, h, 6, COL_GOLD, 1);
    }
}

static void drawMahjongTile(const MjTile& t, int x, int y, int w, int h, bool isCursor, bool isSelected, bool isHighlight) {
    int lift = (w >= 54) ? (int)smoothLiftOffset("mj_" + t.id, isSelected, 20.0f) : (isSelected ? 16 : 0);
    int drawY = y - lift;
    SDL_Texture* baseTex = getTexture("romfs:/cards/tile_front.png");
    if (baseTex) {
        SDL_Rect bDst = {x - 1, drawY - 1, w + 2, h + 2};
        SDL_RenderCopy(gRenderer, baseTex, nullptr, &bDst);
    } else {
        drawRoundedRectFill(x, drawY, w, h, 6, {252, 249, 240, 255});
    }

    int padX = std::max(2, w / 14);
    int topBevel = std::max(3, h / 14);
    int botPad = std::max(2, h / 18);
    SDL_Texture* tex = getTexture(t.romfsImagePath());
    if (tex) {
        SDL_Rect dst = {x + padX, drawY + topBevel, w - padX * 2, h - topBevel - botPad};
        SDL_RenderCopy(gRenderer, tex, nullptr, &dst);
    } else {
        drawText(gFontSmall, t.fullName(), x + w / 2, drawY + h / 3, COL_BLACK, true);
    }
    if (t.isLaizi() && w >= 40) {
        drawRoundedRectFill(x + w - 18, drawY + 2, 16, 15, 4, COL_GOLD);
        drawText(gFontSmall, "赖", x + w - 10, drawY + 1, COL_BLACK, true);
    }
    if (isCursor) {
        drawRoundedRectOutline(x - 2, drawY - 2, w + 4, h + 4, 8, COL_GOLD, 3);
        drawText(gFontSmall, "▲", x + w / 2, drawY + h + 2, COL_GOLD, true);
    } else if (isSelected || isHighlight) {
        drawRoundedRectOutline(x - 1, drawY - 1, w + 2, h + 2, 7, COL_HUMAN_GREEN, 2);
    }
}

static void drawMahjongBack(int x, int y, int w, int h) {
    const char* path = (w > h) ? "romfs:/cards/tile_back_h.png" : "romfs:/cards/tile_back_v.png";
    SDL_Texture* tex = getTexture(path);
    if (tex) {
        SDL_Rect dst = {x, y, w, h};
        SDL_RenderCopy(gRenderer, tex, nullptr, &dst);
    } else {
        drawRoundedRectFill(x, y, w, h, 4, {28, 150, 88, 255});
    }
}

// Compact 2-Line Seat Badge (Matches iOS 'mjCompactSeatBadge' 1:1 — Green active border, Coins always displayed!)
static void drawCompactSeatBadge(int x, int y, int w, int h, int charId, const std::string& rawName, int coins, int tileCount, bool isAI, bool isTurn, bool isDealerOrHost, const std::string& extraRole = "") {
    drawRoundedRectFill(x, y, w, h, 12, isTurn ? SDL_Color{12, 46, 28, 242} : SDL_Color{7, 28, 18, 232});
    SDL_Color borderCol = isTurn ? COL_HUMAN_GREEN : (isAI ? SDL_Color{120, 140, 130, 140} : COL_GOLD_DIM);
    drawRoundedRectOutline(x, y, w, h, 12, borderCol, isTurn ? 2 : 1);

    int avH = h - 8;
    int avW = std::max(36, avH - 4);
    drawCharAvatar(charId, x + 6, y + 4, avW, avH, isTurn);

    int tx = x + avW + 10;
    std::string cleanN = truncateUtf8(rawName, (w > 260) ? 12 : ((w > 210) ? 9 : 7));
    bool isHostName = (cleanN.find("房主") != std::string::npos);
    std::string iconPath = isHostName ? "romfs:/cards/icon_crown.png" : (isAI ? "romfs:/cards/icon_ai.png" : "romfs:/cards/icon_human.png");
    drawImage(iconPath, tx, y + 7, 18, 18);
    drawText(gFontSmall, cleanN, tx + 21, y + 6, COL_WHITE);

    // Line 2: Coins + Tile count + Dealer/Role pill (AI always shows 1000 金币)
    std::string line2 = std::to_string(isAI ? 1000 : std::max(0, coins)) + " 金币";
    if (tileCount >= 0) line2 += " · 余" + std::to_string(tileCount) + "张";
    if (!extraRole.empty()) line2 = extraRole + " · " + line2;
    drawText(gFontSmall, line2, tx, y + 29, COL_GOLD);

    if (isDealerOrHost) {
        drawRoundedRectFill(x + w - 28, y + 6, 22, 18, 5, COL_CRIMSON);
        drawText(gFontSmall, "庄", x + w - 17, y + 5, COL_WHITE, true);
    }
}

// ============================================================================
// Render Screens
// ============================================================================
static inline bool pointInRect(int px, int py, int x, int y, int w, int h) {
    return px >= x && px <= (x + w) && py >= y && py <= (y + h);
}

static void renderTopBar() {
    if (gScreen == MODE_RMK_TABLE) return;
    drawRoundedRectFill(0, 0, SCREEN_W, 50, 0, {5, 22, 14, 238});
    SDL_SetRenderDrawColor(gRenderer, COL_GOLD.r, COL_GOLD.g, COL_GOLD.b, 140);
    SDL_RenderDrawLine(gRenderer, 0, 50, SCREEN_W, 50);

    if (gScreen != MODE_LOBBY) {
        drawRoundedRectFill(16, 9, 142, 32, 16, {12, 42, 26, 240});
        drawRoundedRectOutline(16, 9, 142, 32, 16, COL_GOLD, 1);
        drawText(gFontSmall, "[-] < 退出房间", 87, 15, COL_GOLD, true);

        // Top-right COINS + ANTE + CAP status pill (Host reset-round button REMOVED per cross-platform anti-cheat rule)
        int activeAnte = RoomRulesHelper::normalizeAnte(gCoinAnte);
        int activeCap = (gScreen == MODE_MJ_TABLE) ? gMjMaxMultiplier : gDdzMaxMultiplier;
        std::string coinPill = "金币:" + std::to_string(myCurrentCoins()) +
                               " · 底注" + std::to_string(activeAnte) +
                               " · 封顶" + RoomRulesHelper::formatCapZh(activeCap);
        int pillTxtW = 0, pillTxtH = 0;
        if (gFontSmall) TTF_SizeUTF8(gFontSmall, sanitizeForSwitchFont(coinPill).c_str(), &pillTxtW, &pillTxtH);
        int pillW = std::max(260, std::min(400, pillTxtW + 28));
        drawRoundedRectFill(SCREEN_W - pillW - 16, 9, pillW, 32, 16, {24, 52, 32, 242});
        drawRoundedRectOutline(SCREEN_W - pillW - 16, 9, pillW, 32, 16, COL_GOLD, 1);
        drawText(gFontSmall, coinPill, SCREEN_W - 16 - pillW / 2, 15, COL_GOLD, true);
    } else {
        drawImage("romfs:/cards/htt_logo.png", 20, 4, 48, 42);
        drawText(gFontSmall, "HTT 轻音部", 74, 16, COL_GOLD);
    }

    drawText(gFontLarge, "放课后茶会 · 放课后棋牌室", SCREEN_W / 2, 10, COL_WHITE, true);

    if (gScreen == MODE_LOBBY) {
        drawRoundedRectFill(176, 9, 224, 32, 16, {88, 28, 135, 240});
        drawRoundedRectOutline(176, 9, 224, 32, 16, COL_GOLD, 1);
        drawText(gFontSmall, "[ZL] 樱高推理(鹅鸭杀)", 288, 15, COL_GOLD, true);

        drawRoundedRectFill(SCREEN_W - 348, 9, 198, 32, 16, {48, 22, 88, 240});
        drawRoundedRectOutline(SCREEN_W - 348, 9, 198, 32, 16, COL_GOLD, 1);
        drawText(gFontSmall, "[-] 轻音10大拓展工坊", SCREEN_W - 249, 15, COL_GOLD, true);

        drawRoundedRectFill(SCREEN_W - 138, 9, 122, 32, 16, {12, 42, 26, 240});
        drawRoundedRectOutline(SCREEN_W - 138, 9, 122, 32, 16, COL_GOLD, 1);
        drawText(gFontSmall, "[+] 退出软件", SCREEN_W - 77, 15, COL_GOLD, true);
    }
}


static constexpr int kLobbyAnteBtnX[3] = {846, 974, 1102};
static constexpr int kLobbyAnteBtnW    = 122;
static constexpr int kLobbyAnteBtnY    = 328;
static constexpr int kLobbyAnteBtnH    = 32;

static constexpr int kLobbyCapBtnX[5]  = {846, 918, 992, 1066, 1140};
static constexpr int kLobbyCapBtnW[5]  = {66,  68,  68,  68,   84};
static constexpr int kLobbyCapBtnY     = 366;
static constexpr int kLobbyCapBtnH     = 32;

static void renderLobbyScreen() {
    bool wsConn = gWs.isConnected();
    bool inJoinedRoom = gIsOnlineRoom && wsConn;

    // 0. Game Switcher Bar (3 Clean Tabs: NO [L]/[R] labels, NO Aeroplane Chess, Consistent Player Count Brackets!)
    if (inJoinedRoom) {
        SDL_Color bgC = (gSelectedGame == 0) ? COL_CRIMSON : ((gSelectedGame == 1) ? COL_GREEN_BTN : SDL_Color{225, 118, 22, 255});
        drawRoundedRectFill(36, 58, 1208, 44, 12, bgC);
        drawRoundedRectOutline(36, 58, 1208, 44, 12, COL_GOLD, 2);
        const char* ic = (gSelectedGame == 0) ? "romfs:/cards/icon_poker.png" : ((gSelectedGame == 1) ? "romfs:/cards/icon_mahjong.png" : "romfs:/cards/icon_rummikub.png");
        drawImage(ic, 52, 62, 36, 36);
        std::string badge = (gSelectedGame == 0 ? "当前房间：放课后斗地主 (3人)" : (gSelectedGame == 1 ? "当前房间：广东红中麻将 (4人 · 136张)" : ("当前房间：拉密数字牌 (" + std::to_string(gRmkRoomPlayerCount) + "人 · 30分破冰)")));
        drawText(gFontMed, badge, 98, 68, COL_WHITE);
        drawText(gFontMed, "房号: " + gRoomCode, 1224, 68, COL_GOLD, false, true);
    } else {
        drawRoundedRectFill(36, 58, 392, 44, 12, gSelectedGame == 0 ? COL_CRIMSON : COL_PANEL);
        drawRoundedRectOutline(36, 58, 392, 44, 12, gSelectedGame == 0 ? COL_GOLD : COL_GOLD_DIM, gSelectedGame == 0 ? 2 : 1);
        drawImage("romfs:/cards/icon_poker.png", 54, 63, 32, 32);
        drawText(gFontMed, "放课后斗地主 (3人)", 246, 68, COL_WHITE, true);

        drawRoundedRectFill(444, 58, 392, 44, 12, gSelectedGame == 1 ? COL_GREEN_BTN : COL_PANEL);
        drawRoundedRectOutline(444, 58, 392, 44, 12, gSelectedGame == 1 ? COL_GOLD : COL_GOLD_DIM, gSelectedGame == 1 ? 2 : 1);
        drawImage("romfs:/cards/icon_mahjong.png", 462, 63, 32, 32);
        drawText(gFontMed, "广东红中麻将 (4人)", 654, 68, COL_WHITE, true);

        drawRoundedRectFill(852, 58, 392, 44, 12, gSelectedGame == 2 ? SDL_Color{225, 118, 22, 255} : COL_PANEL);
        drawRoundedRectOutline(852, 58, 392, 44, 12, gSelectedGame == 2 ? COL_GOLD : COL_GOLD_DIM, gSelectedGame == 2 ? 2 : 1);
        drawImage("romfs:/cards/icon_rummikub.png", 870, 63, 32, 32);
        drawText(gFontMed, "拉密数字牌 (2-4人)", 1062, 68, COL_WHITE, true);
    }

    // Status Banner (with real Game Icon + Crown Icon, zero missing-glyph boxes!)
    drawRoundedRectFill(36, 108, 1208, 38, 10, COL_PANEL);
    drawRoundedRectOutline(36, 108, 1208, 38, 10, COL_GOLD, 1);
    const char* bannerIc = (gSelectedGame == 0) ? "romfs:/cards/icon_poker.png" : ((gSelectedGame == 1) ? "romfs:/cards/icon_mahjong.png" : "romfs:/cards/icon_rummikub.png");
    drawImage(bannerIc, 48, 113, 28, 28);
    int bannerTextX = 82;
    if (gIsRoomAuthority && inJoinedRoom) {
        drawImage("romfs:/cards/icon_crown.png", 80, 115, 24, 24);
        bannerTextX = 110;
    }
    drawText(gFontSmall, gStatusBanner, bannerTextX, 118, COL_GOLD);

    // 1. Character Selector + Animated 5-Member After-School Tea Party Stage
    drawRoundedRectFill(36, 152, 1208, 134, 14, COL_PANEL);
    drawRoundedRectOutline(36, 152, 1208, 134, 14, COL_GOLD_DIM, 1);
    drawText(gFontMed, "1. 昵称与轻音部角色 (摇杆/触屏选择)    本机昵称: " + gMyDisplayName, 54, 160, COL_GOLD);

    drawRoundedRectFill(574, 158, 156, 28, 8, COL_BLUE_BTN);
    drawRoundedRectOutline(574, 158, 156, 28, 8, COL_GOLD, 1);
    drawText(gFontSmall, "[LS] 修改昵称", 652, 163, COL_WHITE, true);

    std::string qqLbl = gQqUid.empty() ? ("[ZR] 金币:" + std::to_string(myCurrentCoins()) + " 绑QQ") : ("[ZR] QQ金币:" + std::to_string(myCurrentCoins()));
    drawRoundedRectFill(740, 158, 198, 28, 8, gQqUid.empty() ? SDL_Color{185, 110, 18, 255} : COL_GREEN_BTN);
    drawRoundedRectOutline(740, 158, 198, 28, 8, COL_GOLD, 1);
    drawText(gFontSmall, qqLbl, 839, 163, COL_WHITE, true);

    for (int i = 0; i < 5; ++i) {
        int bx = 52 + i * 178;
        int by = 194;
        bool isSel = (gMyCharId == kCharacters[i].charId);
        bool isFoc = (gLobbyFocus == i);
        drawRoundedRectFill(bx, by, 168, 82, 12, isSel ? COL_CRIMSON : COL_PANEL_INNER);
        if (isFoc) {
            drawRoundedRectOutline(bx - 2, by - 2, 172, 86, 13, COL_WHITE, 3);
            drawRoundedRectOutline(bx, by, 168, 82, 12, COL_GOLD, 2);
        } else {
            drawRoundedRectOutline(bx, by, 168, 82, 12, isSel ? COL_GOLD : COL_GOLD_DIM, isSel ? 2 : 1);
        }
        drawCharAvatar(kCharacters[i].charId, bx + 10, by + 9, 64, 64, isSel || isFoc);
        drawText(gFontMed, kCharacters[i].nameZh, bx + 116, by + 28, COL_WHITE, true);
    }

    // Right side of Card 1: Animated 5-Member After-School Tea Party Stage
    drawRoundedRectFill(950, 158, 280, 120, 12, {12, 44, 28, 235});
    drawRoundedRectOutline(950, 158, 280, 120, 12, COL_GOLD, 1);
    drawTeaPartyBanner(962, 154, 256, 122);

    // 2. Cross-Platform Online Server & Host Room Rules Card (wss://azusa.online/ddz)
    drawRoundedRectFill(36, 292, 1208, 120, 14, COL_PANEL);
    drawRoundedRectOutline(36, 292, 1208, 120, 14, COL_GOLD_DIM, 1);
    std::string sec2Title = (gSelectedGame == 0 || gSelectedGame == 1)
        ? (std::string("2. 跨平台联机与房间规则 (wss://azusa.online/ddz)   ") +
           (inJoinedRoom ? (gIsRoomAuthority ? "[房主可调底注/封顶]" : "[已同步房主底注/封顶]") : "[摇杆/触屏选择底注与封顶]"))
        : "2. 跨平台在线联机 (Switch / iOS / Android 互通 · wss://azusa.online/ddz)";
    drawText(gFontMed, sec2Title, 54, 298, COL_GOLD);

    // Room Code Input Box (gLobbyFocus == 5)
    bool focRc = (gLobbyFocus == 5);
    drawRoundedRectFill(52, 330, 340, 70, 12, focRc ? SDL_Color{22, 74, 46, 255} : COL_PANEL_INNER);
    if (focRc) {
        drawRoundedRectOutline(50, 328, 344, 74, 13, COL_WHITE, 3);
        drawRoundedRectOutline(52, 330, 340, 70, 12, COL_GOLD, 2);
    } else {
        drawRoundedRectOutline(52, 330, 340, 70, 12, COL_GOLD, 1);
    }
    std::string rcDisplay = gRoomCode.empty() ? "[Y] 房号: 必填 (点击输入)" : ("[Y] 房间号: " + gRoomCode);
    drawText(gFontMed, rcDisplay, 222, 352, gRoomCode.empty() ? COL_GOLD : COL_WHITE, true);

    // Connect / Disconnect Button (gLobbyFocus == 6)
    bool focConn = (gLobbyFocus == 6);
    drawRoundedRectFill(406, 330, 362, 70, 12, wsConn ? COL_BLUE_BTN : COL_GREEN_BTN);
    if (focConn) {
        drawRoundedRectOutline(404, 328, 366, 74, 13, COL_WHITE, 3);
        drawRoundedRectOutline(406, 330, 362, 70, 12, COL_GOLD, 2);
    } else {
        drawRoundedRectOutline(406, 330, 362, 70, 12, COL_GOLD, 1);
    }
    drawText(gFontMed, wsConn ? ("[X] 已连(" + gRoomCode + ") · 退出") : "[X] 连接跨平台联机房间", 587, 352, COL_WHITE, true);

    // Right Panel of Section 2: Selectable Base Ante (1/3/5) & Multiplier Cap (8/16/32/64/不封顶) for DDZ & Guangdong Mahjong!
    if (gSelectedGame == 0 || gSelectedGame == 1) {
        bool canEditRules = (!inJoinedRoom || gIsRoomAuthority);
        int curAnte = RoomRulesHelper::normalizeAnte(gCoinAnte);
        int curCap = RoomRulesHelper::normalizeCap(activeLobbyCapMultiplier());
        drawRoundedRectFill(782, 322, 450, 84, 12, COL_PANEL_INNER);
        drawRoundedRectOutline(782, 322, 450, 84, 12, canEditRules ? COL_GOLD : COL_GOLD_DIM, 1);

        // Row 1: Base Ante (1 金币 / 3 金币 / 5 金币) — Focus 11..13
        drawText(gFontSmall, "底注:", 792, 333, COL_GOLD);
        for (int i = 0; i < 3; ++i) {
            int val = RoomRulesHelper::kAnteOptions[i];
            int bx = kLobbyAnteBtnX[i];
            bool isSel = (curAnte == val);
            bool isFoc = (gLobbyFocus == 11 + i);
            SDL_Color bgCol = isSel ? (gSelectedGame == 0 ? COL_CRIMSON : COL_GREEN_BTN) : SDL_Color{18, 46, 32, 235};
            drawRoundedRectFill(bx, kLobbyAnteBtnY, kLobbyAnteBtnW, kLobbyAnteBtnH, 8, bgCol);
            if (isFoc) {
                drawRoundedRectOutline(bx - 2, kLobbyAnteBtnY - 2, kLobbyAnteBtnW + 4, kLobbyAnteBtnH + 4, 9, COL_CYAN_GLOW, 2);
                drawRoundedRectOutline(bx, kLobbyAnteBtnY, kLobbyAnteBtnW, kLobbyAnteBtnH, 8, COL_WHITE, 2);
            } else {
                drawRoundedRectOutline(bx, kLobbyAnteBtnY, kLobbyAnteBtnW, kLobbyAnteBtnH, 8, isSel ? COL_GOLD : COL_GOLD_DIM, isSel ? 2 : 1);
            }
            drawText(gFontSmall, RoomRulesHelper::formatAnteZh(val), bx + kLobbyAnteBtnW / 2, kLobbyAnteBtnY + 5, isSel ? COL_WHITE : COL_CREAM, true);
        }

        // Row 2: Multiplier Cap (8倍 / 16倍 / 32倍 / 64倍 / 不封顶) — Focus 14..18
        drawText(gFontSmall, "封顶:", 792, 371, COL_GOLD);
        for (int i = 0; i < 5; ++i) {
            int val = RoomRulesHelper::kCapOptions[i];
            int bx = kLobbyCapBtnX[i];
            int bw = kLobbyCapBtnW[i];
            bool isSel = (curCap == val);
            bool isFoc = (gLobbyFocus == 14 + i);
            SDL_Color bgCol = isSel ? SDL_Color{126, 48, 178, 255} : SDL_Color{18, 46, 32, 235};
            drawRoundedRectFill(bx, kLobbyCapBtnY, bw, kLobbyCapBtnH, 8, bgCol);
            if (isFoc) {
                drawRoundedRectOutline(bx - 2, kLobbyCapBtnY - 2, bw + 4, kLobbyCapBtnH + 4, 9, COL_CYAN_GLOW, 2);
                drawRoundedRectOutline(bx, kLobbyCapBtnY, bw, kLobbyCapBtnH, 8, COL_WHITE, 2);
            } else {
                drawRoundedRectOutline(bx, kLobbyCapBtnY, bw, kLobbyCapBtnH, 8, isSel ? COL_GOLD : COL_GOLD_DIM, isSel ? 2 : 1);
            }
            drawText(gFontSmall, RoomRulesHelper::formatCapZh(val), bx + bw / 2, kLobbyCapBtnY + 5, isSel ? COL_WHITE : COL_CREAM, true);
        }
    } else {
        drawText(gFontSmall, "同房号即与 iOS / Android 同桌对局", 796, 340, COL_CREAM);
        drawText(gFontSmall, "联机底注: " + RoomRulesHelper::formatAnteZh(gCoinAnte) + " (App端免费)", 796, 368, COL_GOLD);
    }

    // 3. Seat Preview (Supports 2P / 3P / 4P selector for Rummikub!)
    drawRoundedRectFill(36, 416, 1208, 174, 14, COL_PANEL);
    drawRoundedRectOutline(36, 416, 1208, 174, 14, COL_GOLD_DIM, 1);
    int seatCnt = (gSelectedGame == 0) ? 3 : ((gSelectedGame == 1) ? 4 : gRmkRoomPlayerCount);
    drawText(gFontMed, std::string("3. 牌桌座位预览 (1号为房主，不足") + std::to_string(seatCnt) + "人由轻音AI补位，真人进房自动替换AI)", 54, 424, COL_GOLD);

    // If Rummikub is selected, render [2人局] [3人局] [4人局] selector buttons in header!
    if (gSelectedGame == 2) {
        int pCounts[3] = {2, 3, 4};
        for (int idx = 0; idx < 3; ++idx) {
            int cntVal = pCounts[idx];
            int pbx = 918 + idx * 102;
            bool isCntSel = (gRmkRoomPlayerCount == cntVal);
            bool isFocused = (gLobbyFocus == 8 + idx);
            drawRoundedRectFill(pbx, 421, 94, 28, 8, isCntSel ? SDL_Color{225, 118, 22, 255} : COL_PANEL_INNER);
            drawRoundedRectOutline(pbx, 421, 94, 28, 8, isFocused ? SDL_Color{0, 229, 255, 255} : (isCntSel ? COL_GOLD : COL_GOLD_DIM), (isFocused || isCntSel) ? 2 : 1);
            drawText(gFontSmall, std::to_string(cntVal) + "人局", pbx + 47, 426, COL_WHITE, true);
        }
    }

    int sw = (1172 - (seatCnt - 1) * 14) / seatCnt;
    for (int i = 0; i < seatCnt; ++i) {
        int sx = 54 + i * (sw + 14);
        int sy = 458;
        std::string rawName = (gSelectedGame == 0) ? gDdzSeats[i].name : ((gSelectedGame == 1) ? gMjSeats[i].name : gRmkSeats[i].name);
        std::string sName = truncateUtf8(rawName, (seatCnt <= 3) ? 14 : 10);
        int sChar = (gSelectedGame == 0) ? gDdzSeats[i].characterId : ((gSelectedGame == 1) ? gMjSeats[i].characterId : gRmkSeats[i].characterId);
        bool isAI = (gSelectedGame == 0) ? gDdzSeats[i].isAI : ((gSelectedGame == 1) ? gMjSeats[i].isAI : gRmkSeats[i].isAI);
        int sc = (gSelectedGame == 0)
            ? seatDisplayCoins(gDdzSeats[i].isAI, gDdzSeats[i].qqCoins, gDdzSeats[i].score, i == gDdzMySeat)
            : ((gSelectedGame == 1)
                ? seatDisplayCoins(gMjSeats[i].isAI, gMjSeats[i].qqCoins, gMjSeats[i].score, i == gMjMySeat)
                : seatDisplayCoins(gRmkSeats[i].isAI, gRmkSeats[i].qqCoins, gRmkSeats[i].score, i == gRmkMySeat));

        drawRoundedRectFill(sx, sy, sw, 118, 12, COL_PANEL_INNER);
        drawRoundedRectOutline(sx, sy, sw, 118, 12, isAI ? COL_GOLD_DIM : COL_HUMAN_GREEN, isAI ? 1 : 2);

        drawCharAvatar(sChar, sx + 10, sy + 18, 68, 76, !isAI);

        std::string roleIcon = (i == 0 && !isAI) ? "romfs:/cards/icon_crown.png" : (isAI ? "romfs:/cards/icon_ai.png" : "romfs:/cards/icon_human.png");
        drawImage(roleIcon, sx + 84, sy + 18, 22, 22);
        drawText(gFontMed, sName, sx + 110, sy + 16, COL_WHITE);

        drawImage(isAI ? "romfs:/cards/icon_ai.png" : "romfs:/cards/icon_human.png", sx + 84, sy + 52, 18, 18);
        drawText(gFontSmall, isAI ? "AI 补位" : "真人玩家", sx + 106, sy + 51, isAI ? COL_GOLD : COL_HUMAN_GREEN);

        drawText(gFontSmall, "金币: " + std::to_string(sc), sx + 84, sy + 82, COL_GOLD);
    }

    // 4. Bottom Start Button (gLobbyFocus == 7 -- ZERO missing-glyph boxes, dynamically measured icon + text so it NEVER overlaps!)
    bool canStart = !wsConn || gIsRoomAuthority;
    bool focStart = (gLobbyFocus == 7);
    SDL_Color btnBg = canStart ? (focStart ? COL_CRIMSON_HI : COL_CRIMSON_DIM) : SDL_Color{85, 92, 90, 230};
    drawRoundedRectFill(36, 600, 1208, 68, 14, btnBg);
    if (focStart) {
        drawRoundedRectOutline(33, 597, 1214, 74, 16, COL_WHITE, 3);
        drawRoundedRectOutline(36, 600, 1208, 68, 14, COL_GOLD, 3);
        // Clean Left & Right Highlight Badges (with real PNG icon instead of '▶'/'◀'!)
        drawRoundedRectFill(54, 616, 136, 36, 10, COL_GOLD);
        drawImage("romfs:/cards/icon_crown.png", 62, 623, 20, 20);
        drawText(gFontSmall, "当前选中", 132, 624, COL_BLACK, true);

        drawRoundedRectFill(1090, 616, 136, 36, 10, COL_GOLD);
        drawText(gFontSmall, "按 [A] 确认", 1158, 624, COL_BLACK, true);
    } else {
        drawRoundedRectOutline(36, 600, 1208, 68, 14, COL_GOLD_DIM, 1);
    }

    int curAnteDisp = RoomRulesHelper::normalizeAnte(gCoinAnte);
    std::string startTxt = canStart
        ? (std::string("[A] 开始") +
           (gSelectedGame == 0
                ? ("斗地主 (3人 · 底注" + std::to_string(curAnteDisp) + "金币 · 封顶" + RoomRulesHelper::formatCapZh(gDdzMaxMultiplier) + ")")
                : (gSelectedGame == 1
                       ? ("红中麻将 (4人 · 底注" + std::to_string(curAnteDisp) + "金币 · 封顶" + RoomRulesHelper::formatCapZh(gMjMaxMultiplier) + ")")
                       : ("拉密数字牌 (" + std::to_string(gRmkRoomPlayerCount) + "人 · 底注" + std::to_string(curAnteDisp) + "金币)"))))
        : "等待 1 号房主开始对局...";
    const char* startIc = (gSelectedGame == 0) ? "romfs:/cards/icon_poker.png" : ((gSelectedGame == 1) ? "romfs:/cards/icon_mahjong.png" : "romfs:/cards/icon_rummikub.png");

    TTF_Font* startFont = gFontLarge;
    int txtW = 0, txtH = 0;
    if (startFont) TTF_SizeUTF8(startFont, sanitizeForSwitchFont(startTxt).c_str(), &txtW, &txtH);
    if (txtW + 50 > 860 && gFontMed) {
        startFont = gFontMed;
        TTF_SizeUTF8(startFont, sanitizeForSwitchFont(startTxt).c_str(), &txtW, &txtH);
    }
    int totalGroupW = 38 + 12 + txtW;
    int groupStartX = (SCREEN_W - totalGroupW) / 2;
    drawImage(startIc, groupStartX, 615, 38, 38);
    drawText(startFont, startTxt, groupStartX + 50, (startFont == gFontLarge) ? 618 : 621, focStart ? COL_WHITE : COL_CREAM, false);

    // Subtle Joy-Con Footer Bar
    drawRoundedRectFill(36, 676, 1208, 32, 8, {5, 22, 14, 210});
    std::string footerHint = (gSelectedGame == 0 || gSelectedGame == 1)
        ? ("摇杆/十字键: 选角色/底注/封顶   [A] 确认/开局   [L/R] 切换游戏   [Y] 房号   [X] 联机   [ZR] 绑QQ   当前: 底注" +
           std::to_string(curAnteDisp) + "金币 · 封顶" + RoomRulesHelper::formatCapZh(activeLobbyCapMultiplier()))
        : "摇杆/十字键: 移动焦点   [A] 确认/开局   [L/R] 切换游戏   [Y] 房号   [X] 联机   [ZR] 绑QQ";
    drawText(gFontSmall, footerHint, SCREEN_W / 2, 681, COL_CREAM, true);
}

static void renderDoudizhuTable() {
    // Status Banner
    drawRoundedRectFill(20, 56, 1240, 34, 10, COL_PANEL);
    drawRoundedRectOutline(20, 56, 1240, 34, 10, COL_GOLD, 1);
    drawImage("romfs:/cards/icon_poker.png", 30, 59, 28, 28);
    drawText(gFontSmall, gStatusBanner, 66, 63, COL_GOLD);

    // 2nd HUD Row (1:1 with iOS): Hole Cards + Multiplier + Countdown + Round Pill + Counter Toggle
    drawRoundedRectFill(20, 96, 248, 56, 10, COL_PANEL);
    drawRoundedRectOutline(20, 96, 248, 56, 10, COL_GOLD_DIM, 1);
    drawText(gFontSmall, "底牌:", 32, 114, COL_CREAM);
    for (size_t i = 0; i < gDdzHoleCards.size(); ++i) {
        if (gDdzPhase == "bidding") drawPokerBack(84 + (int)i * 44, 100, 36, 48);
        else drawPokerCard(gDdzHoleCards[i], 84 + (int)i * 44, 100, 36, 48, false, false);
    }
    drawRoundedRectFill(280, 104, 82, 40, 10, COL_CRIMSON);
    drawRoundedRectOutline(280, 104, 82, 40, 10, COL_GOLD, 1);
    drawText(gFontMed, "x" + std::to_string(gDdzMultiplier), 321, 112, COL_GOLD, true);

    int ddzElapsed = (int)((SDL_GetTicks() - gDdzTurnStartTick) / 1000);
    int ddzRemSec = (gDdzPhase == "roundOver") ? 0 : std::max(0, gDdzTurnLimit - ddzElapsed);
    drawRoundedRectFill(372, 104, 96, 40, 10, ddzRemSec <= 5 && gDdzPhase != "roundOver" ? COL_CRIMSON : COL_PANEL);
    drawRoundedRectOutline(372, 104, 96, 40, 10, ddzRemSec <= 5 && gDdzPhase != "roundOver" ? COL_GOLD : COL_GOLD_DIM, 1);
    drawText(gFontMed, std::to_string(ddzRemSec) + "s", 420, 112, ddzRemSec <= 5 && gDdzPhase != "roundOver" ? COL_WHITE : COL_HUMAN_GREEN, true);

    drawRoundedRectFill(478, 104, 134, 40, 10, COL_PANEL);
    drawRoundedRectOutline(478, 104, 134, 40, 10, COL_GOLD_DIM, 1);
    drawText(gFontSmall, "第 " + std::to_string(gDdzRound) + "/" + std::to_string(std::max(1, gDdzTotalRounds)) + " 局", 545, 114, COL_CREAM, true);

    drawRoundedRectFill(622, 104, 310, 40, 10, COL_PANEL);
    drawRoundedRectOutline(622, 104, 310, 40, 10, COL_GOLD_DIM, 1);
    drawText(gFontSmall, "底注 " + RoomRulesHelper::formatAnteZh(gCoinAnte) + " · 封顶 " + RoomRulesHelper::formatCapZh(gDdzMaxMultiplier), 777, 114, COL_GOLD, true);

    drawRoundedRectFill(1110, 104, 150, 40, 10, gDdzShowCounter ? COL_GOLD : COL_PANEL);
    drawRoundedRectOutline(1110, 104, 150, 40, 10, COL_GOLD, 1);
    drawText(gFontSmall, "[R] 记牌器", 1185, 114, gDdzShowCounter ? COL_BLACK : COL_WHITE, true);

    // Card Counter Strip (17..3)
    if (gDdzShowCounter) {
        const int ranks[] = {17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3};
        const char* labels[] = {"大王", "小王", "2", "A", "K", "Q", "J", "10", "9", "8", "7", "6", "5", "4", "3"};
        for (int idx = 0; idx < 15; ++idx) {
            int r = ranks[idx];
            int rem = 0;
            for (int s = 0; s < 3; ++s) {
                if (s != gDdzMySeat) {
                    for (const auto& c : gDdzSeats[s].hand) if (c.rank == r) rem++;
                }
            }
            if (gDdzPhase == "bidding") {
                for (const auto& hc : gDdzHoleCards) if (hc.rank == r) rem++;
            }
            int bx = 20 + idx * 83;
            drawRoundedRectFill(bx, 158, 78, 38, 8, COL_PANEL);
            drawRoundedRectOutline(bx, 158, 78, 38, 8, rem == 4 ? COL_CRIMSON_HI : COL_GOLD_DIM, 1);
            drawText(gFontSmall, labels[idx], bx + 39, 160, idx <= 2 ? COL_GOLD : COL_CREAM, true);
            drawText(gFontSmall, std::to_string(rem), bx + 39, 177, rem == 4 ? SDL_Color{255, 140, 40, 255} : (rem == 0 ? COL_GRAY : COL_WHITE), true);
        }
    }

    int leftIdx = (gDdzMySeat + 2) % 3;
    int rightIdx = (gDdzMySeat + 1) % 3;
    const auto& lSeat = gDdzSeats[leftIdx];
    const auto& rSeat = gDdzSeats[rightIdx];
    const auto& me = gDdzSeats[gDdzMySeat];
    int lCoins = seatDisplayCoins(lSeat.isAI, lSeat.qqCoins, lSeat.score, false);
    int rCoins = seatDisplayCoins(rSeat.isAI, rSeat.qqCoins, rSeat.score, false);
    int myCoins = seatDisplayCoins(me.isAI, me.qqCoins, me.score, true);

    auto drawOpponentPanel = [&](int px, const DdzSeat& st, int stIdx, int stCoins) {
        bool isTurn = (gDdzTurnSeat == stIdx && gDdzPhase != "roundOver");
        std::string role = (gDdzPhase == "bidding") ? "待叫分" : (st.isLandlord ? "地主" : "农民");
        drawRoundedRectFill(px, 206, 226, 194, 12, isTurn ? SDL_Color{12, 48, 28, 240} : COL_PANEL);
        drawRoundedRectOutline(px, 206, 226, 194, 12, isTurn ? COL_HUMAN_GREEN : (st.isAI ? COL_GOLD_DIM : COL_GOLD), isTurn ? 3 : 1);
        drawCompactSeatBadge(px + 6, 212, 214, 56, st.characterId, st.name, stCoins, -1, st.isAI, isTurn, st.isLandlord, role);

        // Clearly visible fanned card-back stack + remaining count pill (matches iOS 1:1!)
        int hCnt = (int)st.hand.size();
        int backs = (hCnt <= 0) ? 0 : std::min(6, std::max(1, (hCnt + 2) / 3));
        for (int k = 0; k < backs; ++k) {
            drawPokerBack(px + 12 + k * 14, 278, 46, 66);
            drawRoundedRectOutline(px + 12 + k * 14, 278, 46, 66, 5, {246, 204, 78, 165}, 1);
        }
        bool lowCards = (hCnt > 0 && hCnt <= 2);
        drawRoundedRectFill(px + 136, 290, 82, 34, 9, lowCards ? COL_CRIMSON : SDL_Color{8, 26, 18, 235});
        drawRoundedRectOutline(px + 136, 290, 82, 34, 9, lowCards ? COL_GOLD : COL_GOLD_DIM, 1);
        drawText(gFontSmall, "余 " + std::to_string(hCnt) + " 张", px + 177, 298, lowCards ? COL_WHITE : COL_GOLD, true);

        if (!st.lastActionText.empty()) {
            drawRoundedRectFill(px + 10, 356, 206, 32, 8, {8, 30, 20, 230});
            drawRoundedRectOutline(px + 10, 356, 206, 32, 8, COL_GOLD_DIM, 1);
            drawText(gFontSmall, truncateUtf8(st.lastActionText, 13), px + 113, 362, COL_GOLD, true);
        }
    };
    drawOpponentPanel(20, lSeat, leftIdx, lCoins);
    drawOpponentPanel(1034, rSeat, rightIdx, rCoins);

    // Center 3-Seat Played Cards Area (strictly clamped to non-overlapping zones!)
    if (!lSeat.lastPlayedCards.empty()) {
        int n = (int)lSeat.lastPlayedCards.size();
        int cw = 60, ch = 84;
        int stp = (n > 1) ? std::min(26, std::max(14, (350 - cw) / (n - 1))) : 0;
        for (int i = 0; i < n; ++i) {
            drawPokerCard(lSeat.lastPlayedCards[i], 260 + i * stp, 218, cw, ch, false, false);
        }
    } else if (!lSeat.lastActionText.empty()) {
        drawRoundedRectFill(264, 244, 164, 38, 10, {8, 32, 20, 225});
        drawRoundedRectOutline(264, 244, 164, 38, 10, COL_GOLD_DIM, 1);
        drawText(gFontMed, truncateUtf8(lSeat.lastActionText, 9), 346, 251, COL_GOLD, true);
    }

    if (!rSeat.lastPlayedCards.empty()) {
        int n = (int)rSeat.lastPlayedCards.size();
        int cw = 60, ch = 84;
        int stp = (n > 1) ? std::min(26, std::max(14, (350 - cw) / (n - 1))) : 0;
        int totalW = cw + std::max(0, n - 1) * stp;
        int startX = 1020 - totalW;
        for (int i = 0; i < n; ++i) {
            drawPokerCard(rSeat.lastPlayedCards[i], startX + i * stp, 218, cw, ch, false, false);
        }
    } else if (!rSeat.lastActionText.empty()) {
        drawRoundedRectFill(852, 244, 164, 38, 10, {8, 32, 20, 225});
        drawRoundedRectOutline(852, 244, 164, 38, 10, COL_GOLD_DIM, 1);
        drawText(gFontMed, truncateUtf8(rSeat.lastActionText, 9), 934, 251, COL_GOLD, true);
    }

    if (!me.lastPlayedCards.empty()) {
        int n = (int)me.lastPlayedCards.size();
        int cw = 64, ch = 88;
        int stp = (n > 1) ? std::min(30, std::max(16, (740 - cw) / (n - 1))) : 0;
        int totalW = cw + std::max(0, n - 1) * stp;
        int startX = (SCREEN_W - totalW) / 2;
        for (int i = 0; i < n; ++i) {
            drawPokerCard(me.lastPlayedCards[i], startX + i * stp, 318, cw, ch, false, false);
        }
    } else if (!me.lastActionText.empty()) {
        drawRoundedRectFill(540, 344, 200, 38, 10, {8, 32, 20, 225});
        drawRoundedRectOutline(540, 344, 200, 38, 10, COL_GOLD_DIM, 1);
        drawText(gFontMed, truncateUtf8(me.lastActionText, 10), SCREEN_W / 2, 351, COL_GOLD, true);
    }

    // Bomb / Rocket / Airplane VFX Callout Banner
    if (!gDdzVfxText.empty() && SDL_GetTicks() - gDdzVfxTick < 1500) {
        drawRoundedRectFill(470, 266, 340, 56, 16, COL_CRIMSON);
        drawRoundedRectOutline(470, 266, 340, 56, 16, COL_GOLD, 3);
        drawText(gFontLarge, gDdzVfxText, SCREEN_W / 2, 279, COL_GOLD, true);
    }

    // Bottom Seat Badge + Action Bar
    std::string myRole = (gDdzPhase == "bidding") ? "待叫分" : (me.isLandlord ? "地主" : "农民");
    drawCompactSeatBadge(20, 426, 420, 54, me.characterId, me.name, myCoins, (int)me.hand.size(), false, gDdzTurnSeat == gDdzMySeat && gDdzPhase != "roundOver", me.isLandlord, myRole);

    if (gDdzPhase == "bidding" && gDdzTurnSeat == gDdzMySeat) {
        drawActionButton(456, 426, 188, 54, "B", "不叫", {100, 108, 118, 245}, COL_GOLD, true);
        drawActionButton(658, 426, 188, 54, "Y", "叫 1 分", COL_BLUE_BTN, COL_GOLD, gDdzHighestBid < 1);
        drawActionButton(860, 426, 188, 54, "X", "叫 2 分", {212, 124, 24, 245}, COL_GOLD, gDdzHighestBid < 2);
        drawActionButton(1062, 426, 198, 54, "A", "叫 3 分", COL_CRIMSON, COL_GOLD, gDdzHighestBid < 3);
    } else if (gDdzPhase == "playing" && gDdzTurnSeat == gDdzMySeat) {
        int selCnt = 0;
        for (const auto& c : me.hand) if (c.selected) selCnt++;
        bool freeLead = (gDdzLastPlaySeat == gDdzMySeat || gDdzLastPlaySeat == -1);
        drawActionButton(456, 426, 184, 54, "Y", "选牌/放下", {62, 78, 92, 245}, COL_GOLD, true);
        drawActionButton(654, 426, 184, 54, "B", selCnt > 0 ? "重选" : "不出", {168, 58, 58, 245}, COL_GOLD, selCnt > 0 || !freeLead);
        drawActionButton(852, 426, 184, 54, "X", "提示", COL_BLUE_BTN, COL_GOLD, true);
        std::string playLbl = (selCnt > 0) ? ("出牌(" + std::to_string(selCnt) + ")") : "确认出牌";
        drawActionButton(1050, 426, 210, 54, "A", playLbl, COL_GREEN_BTN, COL_GOLD, true);
    } else if (gDdzPhase == "roundOver") {
        drawActionButton(540, 426, 320, 54, "A", "再来一局", COL_GREEN_BTN);
        drawActionButton(884, 426, 320, 54, "B", "返回大厅", COL_CRIMSON);
    } else {
        drawRoundedRectFill(456, 426, 804, 54, 12, COL_PANEL);
        drawRoundedRectOutline(456, 426, 804, 54, 12, COL_GOLD_DIM, 1);
        std::string turnName = (gDdzTurnSeat >= 0 && gDdzTurnSeat < 3) ? cleanPeerLabel(gDdzSeats[gDdzTurnSeat].name) : "玩家";
        drawText(gFontMed, "等待 [" + turnName + "] 操作...", 858, 441, COL_GOLD, true);
    }

    // 60fps 顺滑发牌飞入动画 (ease-out cubic)
    uint32_t elapsed = SDL_GetTicks() - gDdzDealStartTick;
    int cardW = 84, cardH = 120;
    int cnt = (int)me.hand.size();
    int step = (cnt > 1) ? std::min(52, (1160 - cardW) / (cnt - 1)) : 0;
    int totalW = cardW + std::max(0, cnt - 1) * step;
    int startX = (SCREEN_W - totalW) / 2;
    for (int i = 0; i < cnt; ++i) {
        int delay = i * 24;
        if ((int)elapsed < delay) continue;
        float t = std::min(1.0f, (float)(elapsed - delay) / 220.0f);
        float ease = 1.0f - (1.0f - t) * (1.0f - t) * (1.0f - t);
        int targetX = startX + i * step;
        int curX = (int)(SCREEN_W / 2 + (targetX - SCREEN_W / 2) * ease);
        int curY = (int)(320 + (512 - 320) * ease);
        drawPokerCard(me.hand[i], curX, curY, cardW, cardH, (i == gDdzCursor), me.hand[i].selected);
    }

    // 60fps 出牌飞向桌面动画
    uint32_t pfEl = SDL_GetTicks() - gDdzPlayFlightTick;
    if (gDdzPlayFlightTick > 0 && pfEl < 260 && !gDdzPlayFlightCards.empty() && gDdzPlayFlightSeat >= 0) {
        float p = std::min(1.0f, (float)pfEl / 260.0f);
        float e = 1.0f - (1.0f - p) * (1.0f - p);
        int sx = SCREEN_W / 2, sy = 520, ex = SCREEN_W / 2, ey = 318;
        if (gDdzPlayFlightSeat == leftIdx) { sx = 120; sy = 280; ex = 265; ey = 218; }
        else if (gDdzPlayFlightSeat == rightIdx) { sx = 1140; sy = 280; ex = 900; ey = 218; }
        int fx = sx + (int)((ex - sx) * e);
        int fy = sy + (int)((ey - sy) * e) - (int)(sinf(p * 3.14159f) * 28.0f);
        for (size_t i = 0; i < std::min<size_t>(5, gDdzPlayFlightCards.size()); ++i) {
            drawPokerCard(gDdzPlayFlightCards[i], fx + (int)i * 26 - 30, fy, 62, 86, false, false);
        }
    }

    // Doudizhu Round-Over Settlement Modal Overlay (1:1 with iOS/Android coin settlement!)
    if (gDdzPhase == "roundOver" && gDdzWinnerSeat >= 0 && gDdzWinnerSeat < 3) {
        const auto& wSeat = gDdzSeats[gDdzWinnerSeat];
        bool landlordWon = wSeat.isLandlord;
        int humanCount = countRealHumansInSeats(gDdzSeats);
        drawRoundedRectFill(0, 0, SCREEN_W, SCREEN_H, 0, {0, 0, 0, 145});
        drawRoundedRectFill(290, 118, 700, 408, 18, {9, 38, 25, 250});
        drawRoundedRectOutline(290, 118, 700, 408, 18, COL_GOLD, 3);

        drawRoundedRectFill(316, 138, 74, 74, 37, landlordWon ? COL_CRIMSON : COL_GREEN_BTN);
        drawRoundedRectOutline(316, 138, 74, 74, 37, COL_GOLD, 2);
        drawCharAvatar(wSeat.characterId, 322, 142, 62, 66, true);

        drawText(gFontLarge, landlordWon ? "地主阵营胜利！" : "农民阵营胜利！", 408, 136, COL_GOLD);
        int curAnte = RoomRulesHelper::normalizeAnte(gCoinAnte);
        int unitStake = curAnte * std::max(1, gDdzMultiplier);
        std::string subLine1 = "胜者: " + truncateUtf8(cleanPeerLabel(wSeat.name), 10) +
                               " · 倍率 x" + std::to_string(gDdzMultiplier) +
                               " (封顶" + RoomRulesHelper::formatCapZh(gDdzMaxMultiplier) + ")";
        std::string subLine2 = (humanCount > 1)
            ? ("底注 " + std::to_string(curAnte) + " 金币 · 单倍结算 " + std::to_string(unitStake) + " 金币 · AI默认1000金币不结算")
            : ("底注 " + std::to_string(curAnte) + " 金币 · 封顶 " + RoomRulesHelper::formatCapZh(gDdzMaxMultiplier) + " · 单人练习局不扣不加金币");
        drawText(gFontSmall, subLine1, 408, 174, COL_WHITE);
        drawText(gFontSmall, subLine2, 408, 198, COL_CREAM);

        for (int i = 0; i < 3; ++i) {
            const auto& st = gDdzSeats[i];
            int ry = 232 + i * 64;
            bool isWinSide = (st.isLandlord == landlordWon);
            drawRoundedRectFill(316, ry, 648, 56, 10, isWinSide ? SDL_Color{20, 66, 42, 240} : SDL_Color{12, 30, 22, 225});
            drawRoundedRectOutline(316, ry, 648, 56, 10, isWinSide ? COL_GOLD : COL_GOLD_DIM, 1);
            drawCharAvatar(st.characterId, 326, ry + 6, 44, 44, isWinSide);
            std::string tag = st.isLandlord ? "[地主]" : "[农民]";
            drawText(gFontMed, tag + " " + truncateUtf8(cleanPeerLabel(st.name), 11), 382, ry + 15, isWinSide ? COL_WHITE : COL_CREAM);
            int dispC = seatDisplayCoins(st.isAI, st.qqCoins, st.score, i == gDdzMySeat);
            std::string deltaStr = st.isAI ? "AI不结算" : ((humanCount > 1) ? formatCoinDelta(st.lastRoundCoinDelta) : "0 金币");
            SDL_Color dCol = st.isAI ? COL_GRAY : (st.lastRoundCoinDelta > 0 ? COL_HUMAN_GREEN : (st.lastRoundCoinDelta < 0 ? COL_CRIMSON_HI : COL_CREAM));
            drawText(gFontMed, deltaStr + "  |  " + std::to_string(dispC) + " 金币", 948, ry + 15, dCol, false, true);
        }

        drawActionButton(346, 450, 260, 52, "A", "再来一局", COL_GREEN_BTN);
        drawActionButton(674, 450, 260, 52, "B", "返回大厅", COL_CRIMSON);
    }
}

struct MjHandLayoutInfo {
    int meldTileW;
    int meldTileH;
    int meldStep;
    int handStartX;
    int tileW;
    int tileH;
    int gap;
    int drawnExtraGap;
};

static MjHandLayoutInfo computeMjHandLayout(int meldCount, int totalMeldTiles, int handCount) {
    MjHandLayoutInfo info = {48, 68, 50, 28, 62, 90, 4, 24};
    int meldW = totalMeldTiles * info.meldStep + meldCount * 12;
    int availW = 1232 - meldW;
    int needW = handCount * (info.tileW + info.gap) + info.drawnExtraGap;
    if (needW > availW) {
        info.meldTileW = 38; info.meldTileH = 54; info.meldStep = 40;
        meldW = totalMeldTiles * info.meldStep + meldCount * 10;
        availW = 1232 - meldW;
        if (handCount > 0) {
            info.drawnExtraGap = 16;
            info.gap = 3;
            int candW = (availW - info.drawnExtraGap) / std::max(1, handCount) - info.gap;
            info.tileW = std::max(44, std::min(62, candW));
            info.tileH = (info.tileW * 90) / 62;
        }
    }
    info.handStartX = 24 + meldW;
    return info;
}

static void renderMahjongTable() {
    int oppIdx = (gMjMySeat + 2) % 4;
    int leftIdx = (gMjMySeat + 3) % 4;
    int rightIdx = (gMjMySeat + 1) % 4;

    // 1. Top Status Banner
    drawRoundedRectFill(20, 54, 1240, 34, 10, COL_PANEL);
    drawRoundedRectOutline(20, 54, 1240, 34, 10, COL_GOLD, 1);
    drawImage("romfs:/cards/icon_mahjong.png", 30, 57, 28, 28);
    drawText(gFontSmall, gStatusBanner, 66, 61, COL_GOLD);

    // 2. Top Row: Opposite Seat Compact Badge + Framed 3D Standing Tile Wall + Right Wall Counter Pill (1:1 with iOS!)
    const auto& opp = gMjSeats[oppIdx];
    int oppCoins = seatDisplayCoins(opp.isAI, opp.qqCoins, opp.score, oppIdx == gMjMySeat);
    drawCompactSeatBadge(64, 94, 214, 52, opp.characterId, opp.name, oppCoins, (int)opp.hand.size(), opp.isAI, gMjTurnSeat == oppIdx && gMjPhase != "roundOver", opp.isDealer);
    int oppCnt = std::min(13, (int)opp.hand.size());
    if (oppCnt > 0) {
        drawRoundedRectFill(286, 98, oppCnt * 26 + 10, 42, 8, {5, 24, 16, 195});
        for (int i = 0; i < oppCnt; ++i) {
            drawMahjongBack(292 + i * 26, 102, 24, 34);
        }
    }

    // Top-Right Wall Stack & Rules Pill (real non-wrapping countdown + ante/cap)
    int elapsedSec = (int)((SDL_GetTicks() - gMjTurnStartTick) / 1000);
    int remSec = (gMjPhase == "roundOver") ? 0 : std::max(0, gMjTurnLimit - elapsedSec);
    drawRoundedRectFill(836, 93, 380, 52, 12, COL_PANEL);
    drawRoundedRectOutline(836, 93, 380, 52, 12, COL_GOLD_DIM, 1);
    for (int i = 0; i < 6; ++i) {
        drawMahjongBack(848 + i * 18, 106, 16, 26);
    }
    drawText(gFontSmall, "余 " + std::to_string(gMjWallCount) + " 张  第" + std::to_string(gMjRound) + "/" + std::to_string(std::max(1, gMjTotalRounds)) + "局  " + std::to_string(remSec) + "s", 964, 97, remSec <= 5 && gMjPhase != "roundOver" ? COL_CRIMSON_HI : COL_GOLD);
    drawText(gFontSmall, "底注" + std::to_string(RoomRulesHelper::normalizeAnte(gCoinAnte)) + "金币 · 封顶" + RoomRulesHelper::formatCapZh(gMjMaxMultiplier), 964, 120, COL_CREAM);

    // 3. Left & Right Seats (Framed Vertical 3D Side-Tiles + Compact Seat Badges)
    const auto& lSeat = gMjSeats[leftIdx];
    int lCoins = seatDisplayCoins(lSeat.isAI, lSeat.qqCoins, lSeat.score, leftIdx == gMjMySeat);
    int lVis = std::min(10, (int)lSeat.hand.size());
    if (lVis > 0) {
        drawRoundedRectFill(16, 158, 42, lVis * 22 + 10, 8, {5, 24, 16, 195});
        for (int i = 0; i < lVis; ++i) drawMahjongBack(20, 164 + i * 22, 34, 20);
    }
    drawCompactSeatBadge(62, 232, 206, 54, lSeat.characterId, lSeat.name, lCoins, (int)lSeat.hand.size(), lSeat.isAI, gMjTurnSeat == leftIdx && gMjPhase != "roundOver", lSeat.isDealer);

    const auto& rSeat = gMjSeats[rightIdx];
    int rCoins = seatDisplayCoins(rSeat.isAI, rSeat.qqCoins, rSeat.score, rightIdx == gMjMySeat);
    int rVis = std::min(10, (int)rSeat.hand.size());
    if (rVis > 0) {
        drawRoundedRectFill(1222, 158, 42, rVis * 22 + 10, 8, {5, 24, 16, 195});
        for (int i = 0; i < rVis; ++i) drawMahjongBack(1226, 164 + i * 22, 34, 20);
    }
    drawCompactSeatBadge(1012, 232, 206, 54, rSeat.characterId, rSeat.name, rCoins, (int)rSeat.hand.size(), rSeat.isAI, gMjTurnSeat == rightIdx && gMjPhase != "roundOver", rSeat.isDealer);

    // 4. Center 4-Direction Wind Compass & Countdown Circle
    int cx = 570, cy = 208, cw = 140, ch = 136;
    drawRoundedRectFill(cx, cy, cw, ch, 16, {7, 40, 48, 242});
    drawRoundedRectOutline(cx, cy, cw, ch, 16, COL_GOLD, 2);

    auto drawWindLabel = [&](const char* label, int wx, int wy, bool active) {
        if (active) {
            drawRoundedRectFill(wx - 18, wy - 2, 36, 24, 6, COL_CRIMSON);
            drawText(gFontSmall, label, wx, wy + 1, COL_WHITE, true);
        } else {
            drawText(gFontSmall, label, wx, wy + 1, COL_GRAY, true);
        }
    };
    drawWindLabel("北", cx + cw / 2, cy + 8,  gMjTurnSeat == oppIdx);
    drawWindLabel("南", cx + cw / 2, cy + ch - 28, gMjTurnSeat == gMjMySeat);
    drawWindLabel("西", cx + 22,     cy + ch / 2 - 10, gMjTurnSeat == leftIdx);
    drawWindLabel("东", cx + cw - 22, cy + ch / 2 - 10, gMjTurnSeat == rightIdx);

    drawRoundedRectFill(cx + cw / 2 - 26, cy + ch / 2 - 26, 52, 52, 26, {10, 56, 66, 255});
    drawRoundedRectOutline(cx + cw / 2 - 26, cy + ch / 2 - 26, 52, 52, 26, COL_GOLD, 2);
    drawText(gFontMed, std::to_string(remSec), cx + cw / 2, cy + ch / 2 - 12, remSec <= 5 ? COL_CRIMSON_HI : COL_HUMAN_GREEN, true);

    // 4b. Opponent Melds (Right seat melds right-aligned from x=1214 leftward so they NEVER overlap right tile wall!)
    auto drawSeatMelds = [&](const MjSeat& st, int sx, int sy, bool rightAlign) {
        if (st.melds.empty()) return;
        int totalW = 0;
        for (const auto& m : st.melds) totalW += ((m.kind == "碰") ? 3 : 4) * 20 + 5;
        int mx = rightAlign ? std::max(1008, sx - totalW) : sx;
        for (const auto& m : st.melds) {
            int cnt = (m.kind == "碰") ? 3 : 4;
            for (int k = 0; k < cnt; ++k) {
                if (m.kind == "暗杠" && k != 2) drawMahjongBack(mx, sy, 19, 27);
                else drawMahjongTile(m.tile, mx, sy, 19, 27, false, false, false);
                mx += 20;
            }
            mx += 5;
        }
    };
    drawSeatMelds(opp, 64, 150, false);
    drawSeatMelds(lSeat, 62, 294, false);
    drawSeatMelds(rSeat, 1216, 294, true);

    // 5. Four Non-Overlapping Discard Rivers around Center Compass
    int dw = 32, dh = 44;
    size_t oppStart = opp.discards.size() > 9 ? opp.discards.size() - 9 : 0;
    for (size_t idx = oppStart; idx < opp.discards.size(); ++idx) {
        int i = (int)(idx - oppStart);
        drawMahjongTile(opp.discards[idx], 486 + i * 34, 152, dw, dh, false, false, idx + 1 == opp.discards.size());
    }
    size_t lStart = lSeat.discards.size() > 14 ? lSeat.discards.size() - 14 : 0;
    for (size_t idx = lStart; idx < lSeat.discards.size(); ++idx) {
        int i = (int)(idx - lStart);
        drawMahjongTile(lSeat.discards[idx], 282 + (i % 7) * 34, 210 + (i / 7) * 48, dw, dh, false, false, idx + 1 == lSeat.discards.size());
    }
    size_t rStart = rSeat.discards.size() > 14 ? rSeat.discards.size() - 14 : 0;
    for (size_t idx = rStart; idx < rSeat.discards.size(); ++idx) {
        int i = (int)(idx - rStart);
        drawMahjongTile(rSeat.discards[idx], 726 + (i % 7) * 34, 210 + (i / 7) * 48, dw, dh, false, false, idx + 1 == rSeat.discards.size());
    }
    const auto& me = gMjSeats[gMjMySeat];
    int myCoins = seatDisplayCoins(me.isAI, me.qqCoins, me.score, true);
    size_t mStart = me.discards.size() > 18 ? me.discards.size() - 18 : 0;
    for (size_t idx = mStart; idx < me.discards.size(); ++idx) {
        int i = (int)(idx - mStart);
        drawMahjongTile(me.discards[idx], 486 + (i % 9) * 34, 350 + (i / 9) * 46, dw, dh, false, false, idx + 1 == me.discards.size());
    }

    // 5b. Animated Pong/Kong/Hu Claim Callout Banner
    if (!gMjClaimBannerText.empty() && SDL_GetTicks() - gMjClaimBannerTick < 1800) {
        drawRoundedRectFill(420, 96, 440, 56, 14, COL_CRIMSON);
        drawRoundedRectOutline(420, 96, 440, 56, 14, COL_GOLD, 2);
        drawCharAvatar(gMjClaimBannerCharId, 432, 102, 42, 42, true);
        drawText(gFontMed, gMjClaimBannerText, 484, 112, COL_GOLD);
        drawMahjongTile(gMjClaimBannerTile, 810, 101, 34, 46, false, false, true);
    }

    // 5c. Ready-Tiles (听牌) Indicator Pill (1:1 with iOS!)
    std::vector<MjTile> tingTiles;
    if (gMjPhase == "playing" && (me.hand.size() % 3 == 1)) {
        tingTiles = MjEvaluator::readyTiles(me.hand, (int)me.melds.size());
    }
    if (!tingTiles.empty()) {
        drawRoundedRectFill(656, 98, 166, 40, 12, gMjShowTingPopup ? COL_GOLD : SDL_Color{26, 86, 140, 240});
        drawRoundedRectOutline(656, 98, 166, 40, 12, COL_GOLD, 2);
        drawText(gFontSmall, "[L] 听牌 (" + std::to_string(tingTiles.size()) + "张)", 739, 109, gMjShowTingPopup ? COL_BLACK : COL_WHITE, true);
    } else {
        gMjShowTingPopup = false;
    }

    // 6. Bottom My Seat Badge + Action Bar (y=446, h=50)
    drawCompactSeatBadge(20, 446, 356, 50, me.characterId, me.name, myCoins, (int)me.hand.size(), false, gMjTurnSeat == gMjMySeat && gMjPhase != "roundOver", me.isDealer);

    if (gMjPhase == "claimWindow" && gMjHasClaim) {
        drawActionButton(390, 446, 200, 50, "B", "过", {110, 118, 128, 245});
        drawActionButton(606, 446, 210, 50, "Y", gMjCanKong ? "明杠" : "碰牌", COL_BLUE_BTN, COL_GOLD, gMjCanKong || gMjCanPong);
        drawActionButton(832, 446, 200, 50, "X", "胡牌!", COL_CRIMSON, COL_GOLD, gMjCanHu);
        drawActionButton(1048, 446, 212, 50, "A", gMjCanHu ? "确认胡牌" : (gMjCanKong ? "确认明杠" : "确认碰牌"), COL_GREEN_BTN);
    } else if (gMjPhase == "playing" && gMjTurnSeat == gMjMySeat) {
        bool canHuNow = (gMjCanSelfHuTurn && MjEvaluator::canHu(me.hand, (int)me.melds.size()));
        auto selfKongs = MjEvaluator::selfKongOptions(me.hand, me.melds);
        if (!selfKongs.empty()) {
            drawActionButton(390, 446, 162, 50, "R", "暗/补杠", {196, 112, 22, 245});
            drawActionButton(562, 446, 162, 50, "B", "取消选牌", {128, 62, 62, 245});
            drawActionButton(734, 446, 168, 50, "X", canHuNow ? "自摸胡!" : "提示", canHuNow ? COL_CRIMSON : COL_BLUE_BTN);
            drawActionButton(912, 446, 164, 50, "Y", "选/放下", {66, 84, 98, 245});
            drawActionButton(1086, 446, 174, 50, "A", "出牌", COL_GREEN_BTN);
        } else {
            drawActionButton(390, 446, 196, 50, "B", "取消选牌", {128, 62, 62, 245});
            drawActionButton(602, 446, 206, 50, "X", canHuNow ? "自摸胡牌!" : "提示出牌", canHuNow ? COL_CRIMSON : COL_BLUE_BTN);
            drawActionButton(824, 446, 206, 50, "Y", "选中/放下", {66, 84, 98, 245});
            drawActionButton(1046, 446, 214, 50, "A", "确认出牌", COL_GREEN_BTN);
        }
    } else if (gMjPhase == "roundOver") {
        drawActionButton(520, 446, 320, 50, "A", "下一局", COL_GREEN_BTN);
        drawActionButton(866, 446, 320, 50, "B", "返回大厅", COL_CRIMSON);
    } else {
        drawRoundedRectFill(390, 446, 870, 50, 12, COL_PANEL);
        drawRoundedRectOutline(390, 446, 870, 50, 12, COL_GOLD_DIM, 1);
        std::string turnName = (gMjTurnSeat >= 0 && gMjTurnSeat < 4) ? cleanPeerLabel(gMjSeats[gMjTurnSeat].name) : "玩家";
        drawText(gFontMed, "等待 [" + turnName + "] 摸牌出牌...", 825, 459, COL_GOLD, true);
    }

    // 7. Bottom Row: Visual Melds + Adaptive Hand Tiles (NEVER overflows past right screen edge!)
    int totalMeldTiles = 0;
    for (const auto& m : me.melds) totalMeldTiles += (m.kind == "碰") ? 3 : 4;
    MjHandLayoutInfo hl = computeMjHandLayout((int)me.melds.size(), totalMeldTiles, (int)me.hand.size());
    int curX = 24;
    int meldY = 526 + (hl.tileH - hl.meldTileH);
    for (const auto& m : me.melds) {
        int cnt = (m.kind == "碰") ? 3 : 4;
        for (int k = 0; k < cnt; ++k) {
            if (m.kind == "暗杠" && k != 2) drawMahjongBack(curX, meldY, hl.meldTileW, hl.meldTileH);
            else drawMahjongTile(m.tile, curX, meldY, hl.meldTileW, hl.meldTileH, false, false, false);
            curX += hl.meldStep;
        }
        curX += (hl.meldTileW >= 48) ? 12 : 10;
    }

    uint32_t elapsed = SDL_GetTicks() - gMjDealStartTick;
    int visCount = std::min((int)me.hand.size(), std::max(1, (int)(elapsed / 40)));
    if (elapsed > 750) visCount = (int)me.hand.size();

    for (int i = 0; i < visCount; ++i) {
        bool isDrawn = (!gMjDrawnTileId.empty() && me.hand[i].id == gMjDrawnTileId) || (i + 1 == visCount && (visCount % 3 == 2));
        int extraGap = (isDrawn && i + 1 == visCount && visCount > 1) ? hl.drawnExtraGap : 0;
        drawMahjongTile(me.hand[i], hl.handStartX + i * (hl.tileW + hl.gap) + extraGap, 526, hl.tileW, hl.tileH,
                        (i == gMjCursor), (i == gMjSelectedIdx), isDrawn);
    }

    // 7b. Floating Ready-Tiles (听牌) Popup
    if (gMjShowTingPopup && !tingTiles.empty()) {
        int showN = std::min<int>(9, (int)tingTiles.size());
        int popW = std::max(260, showN * 54 + 44);
        int popX = (SCREEN_W - popW) / 2;
        drawRoundedRectFill(popX, 344, popW, 102, 14, {8, 34, 24, 246});
        drawRoundedRectOutline(popX, 344, popW, 102, 14, COL_GOLD, 2);
        drawText(gFontSmall, "当前听牌 (摸以下牌即可自摸胡牌 · 按 [L] 关闭)", SCREEN_W / 2, 352, COL_GOLD, true);
        int tx0 = popX + (popW - showN * 52) / 2;
        for (int i = 0; i < showN; ++i) {
            drawMahjongTile(tingTiles[i], tx0 + i * 52, 378, 44, 60, false, false, true);
        }
    }

    // 8. 4-Seat Discard Flight Animation
    uint32_t discElapsed = SDL_GetTicks() - gMjDiscardFlightTick;
    if (gMjDiscardFlightTick > 0 && discElapsed < 420 && gMjDiscardFlightSeat >= 0) {
        float prog = std::min(1.0f, (float)discElapsed / 420.0f);
        int rel = (gMjDiscardFlightSeat - gMjMySeat + 4) % 4;
        int sx = 640, sy = 520, ex = 640, ey = 370;
        if (rel == 1) { sx = 1140; sy = 250; ex = 840; ey = 235; }
        else if (rel == 2) { sx = 640; sy = 105; ex = 640; ey = 165; }
        else if (rel == 3) { sx = 140; sy = 250; ex = 420; ey = 235; }
        int fx = sx + (int)((ex - sx) * prog);
        int fy = sy + (int)((ey - sy) * prog) - (int)(sinf(prog * 3.14159f) * 24.0f);
        drawMahjongTile(gMjDiscardFlightTile, fx - 22, fy - 30, 44, 62, true, false, true);
    }

    // 9. Celebratory Winner / Draw + 4/6 Horse + Coin Settlement Modal Overlay (1:1 with iOS!)
    if (gMjPhase == "roundOver") {
        bool hasWinner = (gMjWinnerSeat >= 0 && gMjWinnerSeat < (int)gMjSeats.size());
        int humanCount = countRealHumansInSeats(gMjSeats);
        drawRoundedRectFill(0, 0, SCREEN_W, SCREEN_H, 0, {0, 0, 0, 145});
        drawRoundedRectFill(240, 86, 800, 456, 18, {9, 38, 25, 250});
        drawRoundedRectOutline(240, 86, 800, 456, 18, COL_GOLD, 3);
        drawRoundedRectOutline(244, 90, 792, 448, 16, COL_GOLD_DIM, 1);

        std::string mjRulePill = "底注 " + RoomRulesHelper::formatAnteZh(gCoinAnte) + " · 封顶 " + RoomRulesHelper::formatCapZh(gMjMaxMultiplier);
        if (hasWinner) {
            const auto& wSeat = gMjSeats[gMjWinnerSeat];
            drawRoundedRectFill(268, 102, 68, 68, 34, COL_CRIMSON);
            drawRoundedRectOutline(268, 102, 68, 68, 34, COL_GOLD, 2);
            drawCharAvatar(wSeat.characterId, 274, 106, 56, 60, true);
            drawText(gFontLarge, "胡牌大吉！", 352, 102, COL_GOLD);
            drawText(gFontSmall, mjRulePill, 1012, 108, COL_GOLD, false, true);
            drawText(gFontSmall, cleanPeerLabel(wSeat.name) + " · " + gMjWinReason, 352, 142, COL_WHITE);

            int hx = 268;
            for (const auto& m : wSeat.melds) {
                int cnt = (m.kind == "碰") ? 3 : 4;
                for (int k = 0; k < cnt; ++k) {
                    drawMahjongTile(m.tile, hx, 178, 24, 34, false, false, false);
                    hx += 25;
                }
                hx += 5;
            }
            for (const auto& t : wSeat.hand) {
                if (hx + 26 > 1018) break;
                drawMahjongTile(t, hx, 176, 26, 36, false, false, t.isLaizi());
                hx += 28;
            }
        } else {
            drawText(gFontLarge, "本局荒庄流局", SCREEN_W / 2, 108, COL_GOLD, true);
            drawText(gFontMed, gMjWinReason, SCREEN_W / 2, 148, COL_CREAM, true);
            drawText(gFontSmall, mjRulePill, SCREEN_W / 2, 182, COL_GOLD, true);
        }

        // 4 / 6 Horse Tiles Visual Display
        int coinListY = 224;
        if (hasWinner && !gMjHorseTiles.empty()) {
            drawRoundedRectFill(268, 220, 744, 92, 12, {5, 22, 14, 235});
            drawRoundedRectOutline(268, 220, 744, 92, 12, COL_GOLD_DIM, 1);
            std::string hTitle = gMjLastWinHasRedDragon ? "摸马开奖（有红中 · 摸 4 马）" : "摸马开奖（无红中 · 摸 6 马）";
            drawText(gFontSmall, hTitle, 284, 226, COL_GOLD);
            drawText(gFontSmall, "中 " + std::to_string(gMjHitHorseIds.size()) + " / " + std::to_string(gMjHorseTiles.size()) + " 马", 996, 226, COL_HUMAN_GREEN, false, true);

            int startHx = 640 - ((int)gMjHorseTiles.size() * 60) / 2;
            for (size_t i = 0; i < gMjHorseTiles.size(); ++i) {
                const auto& ht = gMjHorseTiles[i];
                bool isHit = (gMjHitHorseIds.count(ht.id) > 0);
                int tx = startHx + (int)i * 60;
                drawMahjongTile(ht, tx, 252, 38, 52, isHit, false, isHit);
                if (isHit) {
                    drawRoundedRectFill(tx - 1, 236, 40, 15, 4, COL_CRIMSON);
                    drawText(gFontSmall, "中马", tx + 19, 235, COL_GOLD, true);
                }
            }
            coinListY = 320;
        }

        // 4-Seat Coin Breakdown (2x2 grid — AI stays 1000 金币 / AI不结算)
        for (int i = 0; i < 4; ++i) {
            const auto& st = gMjSeats[i];
            int col = i % 2, row = i / 2;
            int bx = 268 + col * 378, by = coinListY + row * 66;
            bool isWin = (i == gMjWinnerSeat);
            drawRoundedRectFill(bx, by, 366, 56, 10, isWin ? SDL_Color{20, 66, 42, 240} : SDL_Color{10, 28, 20, 225});
            drawRoundedRectOutline(bx, by, 366, 56, 10, isWin ? COL_GOLD : COL_GOLD_DIM, 1);
            drawCharAvatar(st.characterId, bx + 8, by + 6, 42, 42, isWin);
            drawText(gFontSmall, truncateUtf8(cleanPeerLabel(st.name), 9), bx + 58, by + 8, COL_WHITE);
            int dispC = seatDisplayCoins(st.isAI, st.qqCoins, st.score, i == gMjMySeat);
            std::string dStr = st.isAI ? "AI不结算" : ((humanCount > 1) ? formatCoinDelta(st.lastRoundCoinDelta) : "0 金币");
            SDL_Color dCol = st.isAI ? COL_GRAY : (st.lastRoundCoinDelta > 0 ? COL_HUMAN_GREEN : (st.lastRoundCoinDelta < 0 ? COL_CRIMSON_HI : COL_GOLD));
            drawText(gFontSmall, dStr + " · " + std::to_string(dispC) + " 金币", bx + 58, by + 30, dCol);
        }

        drawActionButton(340, 474, 260, 50, "A", "开始下一局", COL_GREEN_BTN);
        drawActionButton(680, 474, 260, 50, "B", "返回大厅", COL_CRIMSON);
    }
}


static void drawRmkTileBox(const RmkTile& t, int x, int y, int w, int h, bool isCursor, bool isSel, bool isHighlighted = false) {
    int dy = y - (isSel ? 12 : 0);
    SDL_Texture* tex = getTexture(t.romfsImagePath());
    if (tex) {
        drawRoundedRectFill(x - 1, dy - 1, w + 2, h + 2, 7, {252, 249, 242, 255});
        SDL_Rect dst = {x, dy, w, h};
        SDL_RenderCopy(gRenderer, tex, nullptr, &dst);
    } else {
        drawRoundedRectFill(x, dy, w, h, 8, {252, 248, 238, 255});
        SDL_Color tc = rmkTileColor(t.color);
        drawText(gFontLarge, t.isJoker() ? "鬼" : std::to_string(t.number), x + w / 2, dy + 6, tc, true);
        drawText(gFontSmall, t.isJoker() ? "百搭" : t.colorZh(), x + w / 2, dy + h - 22, tc, true);
    }
    if (isCursor) {
        drawRoundedRectOutline(x - 2, dy - 2, w + 4, h + 4, 9, COL_GOLD, 3);
        drawText(gFontSmall, "▲", x + w / 2, dy + h + 1, COL_GOLD, true);
    } else if (isSel) {
        drawRoundedRectOutline(x - 2, dy - 2, w + 4, h + 4, 9, COL_CYAN_GLOW, 3);
    } else if (isHighlighted) {
        drawRoundedRectOutline(x - 2, dy - 2, w + 4, h + 4, 8, {255, 145, 25, 255}, 3);
    } else {
        drawRoundedRectOutline(x, dy, w, h, 7, {205, 182, 145, 220}, 1);
    }
}

static void renderRummikubTable() {
    // 0. Deep Royal-Blue Rummikub Video Felt Background over Full 1280x720 Screen
    drawRoundedRectFill(0, 0, SCREEN_W, SCREEN_H, 0, {14, 48, 102, 242});
    drawRoundedRectFill(154, 42, 976, 444, 16, {10, 36, 80, 215});
    drawRoundedRectOutline(154, 42, 976, 444, 16, {55, 110, 185, 110}, 1);

    // Subtle Center K-ON! Rummikub Watermark
    drawText(gFontLarge, "K-ON! Rummikub · 放课后茶会", 642, 236, {255, 255, 255, 24}, true);

    int remSec = std::max(0, 60 - (int)((SDL_GetTicks() - gRmkTurnStartTick) / 1000));
    bool myTurn = (gRmkTurnSeat == gRmkMySeat && gRmkPhase == "playing");

    // 1. LEFT VERTICAL PLAYER COLUMN (x=10..146, 1:1 like Video: Opponents on top, Local Player at bottom-left next to rack!)
    std::vector<int> orderedSeatIndices;
    for (int i = 0; i < (int)gRmkSeats.size(); ++i) {
        if (i != gRmkMySeat) orderedSeatIndices.push_back(i);
    }
    if (gRmkMySeat >= 0 && gRmkMySeat < (int)gRmkSeats.size()) {
        orderedSeatIndices.push_back(gRmkMySeat);
    }
    int seatCnt = (int)orderedSeatIndices.size();
    int vStep = (seatCnt > 1) ? std::min(168, 520 / (seatCnt - 1)) : 0;

    for (int pos = 0; pos < seatCnt; ++pos) {
        int sIdx = orderedSeatIndices[pos];
        const auto& s = gRmkSeats[sIdx];
        bool iturn = (gRmkTurnSeat == sIdx && gRmkPhase == "playing");
        bool isMe = (sIdx == gRmkMySeat);
        int sy = (pos == seatCnt - 1) ? 550 : (14 + pos * vStep);

        // Player Avatar Card with Glowing Border + Coins + Visible Tile-Back Count
        drawRoundedRectFill(10, sy, 136, 152, 16, iturn ? SDL_Color{24, 68, 136, 248} : SDL_Color{9, 26, 56, 228});
        SDL_Color ringCol = iturn ? (remSec <= 10 ? COL_CRIMSON_HI : COL_HUMAN_GREEN) : SDL_Color{90, 130, 185, 120};
        drawRoundedRectOutline(10, sy, 136, 152, 16, ringCol, iturn ? 3 : 1);

        int avCx = 78, avCy = sy + 38;
        drawRoundedRectFill(avCx - 30, avCy - 30, 60, 60, 30, iturn ? SDL_Color{16, 46, 98, 255} : SDL_Color{6, 18, 40, 255});
        drawCharAvatar(s.characterId, avCx - 28, avCy - 28, 56, 56, iturn || !s.isAI);
        float prog = iturn ? std::max(0.0f, std::min(1.0f, (float)remSec / 60.0f)) : 1.0f;
        drawCircularProgressRing(avCx, avCy, 32, iturn ? 3 : 2, prog, ringCol, SDL_Color{255, 255, 255, 42});

        if (iturn) {
            drawRoundedRectFill(14, sy + 5, 40, 22, 8, {6, 16, 36, 235});
            drawRoundedRectOutline(14, sy + 5, 40, 22, 8, ringCol, 1);
            drawText(gFontSmall, std::to_string(remSec) + "s", 34, sy + 6, remSec <= 10 ? COL_CRIMSON_HI : COL_HUMAN_GREEN, true);
        }

        int badgeX = 114, badgeY = sy + 5, badgeW = 26, badgeH = 24;
        drawRoundedRectFill(badgeX, badgeY, badgeW, badgeH, 12, s.hasBrokenIce ? SDL_Color{245, 142, 18, 255} : SDL_Color{36, 86, 156, 255});
        drawRoundedRectOutline(badgeX, badgeY, badgeW, badgeH, 12, {255, 255, 255, 160}, 1);
        if (s.hasBrokenIce) drawStarIcon(badgeX + badgeW / 2, badgeY + badgeH / 2, 7, 3, COL_WHITE);
        else drawSnowflakeIcon(badgeX + badgeW / 2, badgeY + badgeH / 2, 7, {215, 245, 255, 255});

        std::string shortName = cleanPeerLabel(s.name);
        size_t aiPos = shortName.find(" (AI)");
        if (aiPos != std::string::npos) shortName.replace(aiPos, 5, "·AI");
        shortName = truncateUtf8(shortName, 9);
        drawText(gFontSmall, shortName, 78, sy + 72, isMe ? COL_GOLD : COL_WHITE, true);

        // Coins pill (AI always 1000 金币, humans display real coins from start!)
        int dispCoins = seatDisplayCoins(s.isAI, s.qqCoins, s.score, isMe);
        drawRoundedRectFill(18, sy + 96, 120, 22, 7, {18, 42, 72, 235});
        drawText(gFontSmall, std::to_string(dispCoins) + " 金币", 78, sy + 97, COL_GOLD, true);

        // Mini tile-back icon + remaining tiles count pill
        drawRoundedRectFill(18, sy + 122, 120, 24, 7, {6, 16, 36, 228});
        drawRoundedRectOutline(18, sy + 122, 120, 24, 7, COL_CYAN_GLOW, 1);
        drawImage("romfs:/cards/rmk_back.png", 24, sy + 125, 14, 18);
        drawText(gFontSmall, "余 " + std::to_string(s.hand.size()) + " 张", 86, sy + 124, COL_WHITE, true);
    }

    // 2. TOP COMPACT STATUS PILL & QUICK HINT BAR (x=154..1130, y=6..36)
    drawRoundedRectFill(154, 6, 976, 32, 10, {8, 24, 54, 220});
    drawRoundedRectOutline(154, 6, 976, 32, 10, {70, 130, 210, 140}, 1);
    drawImage("romfs:/cards/icon_rummikub.png", 164, 9, 24, 24);
    drawText(gFontSmall, gStatusBanner, 194, 12, COL_GOLD);
    if (myTurn) {
        drawRoundedRectFill(932, 9, 92, 26, 7, {132, 48, 178, 255});
        drawText(gFontSmall, "[L] 提示", 978, 12, COL_WHITE, true);
        drawRoundedRectFill(1030, 9, 94, 26, 7, {235, 132, 18, 255});
        drawText(gFontSmall, "[Y] 出牌", 1077, 12, COL_WHITE, true);
    }

    // 3. CENTER TABLE MELDS AREA WITH LARGE TILES (x=154..1130, y=42..486, Tile Size 50x68!)
    const auto& melds = gRmkEditing ? gRmkWorkMelds : gRmkTableMelds;
    if (melds.empty()) {
        drawText(gFontMed, "桌面暂无牌组 · 首次破冰需 >=30 分 (触屏向上拖牌到桌面出牌，或用摇杆选牌按 [Y] 放上桌面)", 642, 248, COL_CREAM, true);
        drawText(gFontSmall, "提示：按 [ZL]=789顺子理牌  [ZR]=777同数群组  [B]=+摸牌  [X]=OK确认出牌  [R]=复原桌面", 642, 284, COL_GOLD, true);
    } else {
        int tw = 50, th = 68;
        auto items = computeSwitchMeldLayout(melds, tw, th);
        for (const auto& it : items) {
            size_t i = (size_t)it.idx;
            bool ok = (RmkEvaluator::evaluateMeld(melds[i].tiles) >= 0);
            if (!ok) {
                drawRoundedRectFill(it.x, it.y, it.w, it.h, 9, {120, 24, 32, 110});
                drawRoundedRectOutline(it.x, it.y, it.w, it.h, 9, COL_CRIMSON_HI, 3);
            }
            for (size_t k = 0; k < melds[i].tiles.size(); ++k) {
                const auto& t = melds[i].tiles[k];
                bool isBeingDraggedTbl = (gRmkDragTableMoved && gRmkDragTableMeldIdx == (int)i && gRmkDragTableTileIdx == (int)k);
                bool isSelTbl = (gRmkSelectedTableMeldIdx == (int)i && gRmkSelectedTableTileIdx == (int)k);
                bool isHigh = (gRmkHighlightedIds.count(t.id) > 0);
                int txPos = it.x + 7 + (int)k * (tw + 2);
                int tyPos = it.y + 4;
                if (!isBeingDraggedTbl) {
                    drawRmkTileBox(t, txPos, tyPos, tw, th, false, false, isHigh || isSelTbl);
                } else {
                    drawRoundedRectOutline(txPos, tyPos, tw, th, 7, {255, 232, 185, 95}, 1);
                }
            }
        }
    }

    // 4. RIGHT VERTICAL CONTROL COLUMN (x=1142..1268: Clean Non-Overlapping Exit Button, Middle 789/777, Bottom Dynamic Draw/Reset/OK)
    drawRoundedRectFill(1146, 8, 120, 38, 19, {28, 58, 108, 240});
    drawRoundedRectOutline(1146, 8, 120, 38, 19, {140, 190, 255, 175}, 1);
    drawDoubleChevronLeft(1165, 27, 6, COL_WHITE);
    drawText(gFontSmall, "[-] 退房", 1216, 17, COL_GOLD, true);

    drawRoundedRectFill(1146, 148, 120, 58, 14, gRmkSortByColor ? SDL_Color{36, 116, 234, 255} : SDL_Color{24, 48, 92, 240});
    drawRoundedRectOutline(1146, 148, 120, 58, 14, gRmkSortByColor ? COL_CYAN_GLOW : COL_GOLD_DIM, gRmkSortByColor ? 2 : 1);
    drawText(gFontLarge, "789", 1206, 155, COL_WHITE, true);
    drawText(gFontSmall, "[ZL]顺子", 1206, 184, COL_GOLD, true);

    drawRoundedRectFill(1146, 212, 120, 58, 14, !gRmkSortByColor ? SDL_Color{36, 116, 234, 255} : SDL_Color{24, 48, 92, 240});
    drawRoundedRectOutline(1146, 212, 120, 58, 14, !gRmkSortByColor ? COL_CYAN_GLOW : COL_GOLD_DIM, !gRmkSortByColor ? 2 : 1);
    drawText(gFontLarge, "777", 1206, 219, COL_WHITE, true);
    drawText(gFontSmall, "[ZR]群组", 1206, 248, COL_GOLD, true);

    drawRoundedRectFill(1146, 278, 120, 40, 10, {112, 48, 168, 235});
    drawRoundedRectOutline(1146, 278, 120, 40, 10, COL_GOLD_DIM, 1);
    drawText(gFontSmall, "打乱牌架", 1206, 288, COL_WHITE, true);

    bool hasRmkTableChanges = hasRmkUncommittedChanges();
    if (hasRmkTableChanges && myTurn) {
        drawRoundedRectFill(1158, 366, 96, 72, 36, {32, 56, 102, 248});
        drawRoundedRectOutline(1158, 366, 96, 72, 36, {255, 92, 72, 255}, 3);
        drawText(gFontLarge, "复原", 1206, 376, {255, 105, 85, 255}, true);
        drawText(gFontSmall, "[R]撤回", 1206, 408, COL_WHITE, true);

        drawRoundedRectFill(1146, 450, 120, 148, 18, {24, 72, 108, 250});
        drawRoundedRectOutline(1146, 450, 120, 148, 18, COL_HUMAN_GREEN, 3);
        drawText(gFontHuge, "OK", 1206, 476, COL_HUMAN_GREEN, true);
        drawText(gFontMed, "确认出牌", 1206, 526, COL_WHITE, true);
        drawText(gFontSmall, "按 [X] 确认", 1206, 558, COL_GOLD, true);
    } else {
        drawRoundedRectFill(1146, 396, 120, 188, 18, (myTurn && !gRmkDrawAnimActive) ? SDL_Color{38, 72, 124, 250} : SDL_Color{22, 42, 76, 220});
        drawRoundedRectOutline(1146, 396, 120, 188, 18, myTurn ? SDL_Color{255, 152, 28, 255} : COL_GOLD_DIM, myTurn ? 3 : 1);
        drawText(gFontHuge, "+", 1206, 424, myTurn ? SDL_Color{255, 158, 35, 255} : COL_GRAY, true);
        drawText(gFontMed, "余 " + std::to_string(gRmkPoolCount) + " 张", 1206, 492, COL_WHITE, true);
        drawText(gFontSmall, "按 [B] 摸牌", 1206, 532, COL_GOLD, true);
    }

    // 5. BOTTOM CENTERED FIXED 2-ROW × 10-COLUMN WOODEN RACK (x=154..1130, y=492..712, w=976, h=220!)
    if (gRmkRackSlots.empty()) syncRmkRackFromHand(false);
    int cols = std::max(10, gRmkRackCols);
    if ((int)gRmkRackSlots.size() < cols * 2) gRmkRackSlots.resize(cols * 2, RmkTile{});

    drawRoundedRectFill(154, 492, 976, 220, 12, {182, 124, 62, 255});
    drawRoundedRectOutline(154, 492, 976, 220, 12, {228, 174, 102, 255}, 2);
    drawRoundedRectFill(162, 498, 960, 96, 6, {148, 94, 44, 245});
    drawRoundedRectFill(158, 592, 968, 7, 3, {108, 64, 26, 255});
    drawRoundedRectFill(162, 601, 960, 96, 6, {138, 86, 38, 245});
    drawRoundedRectFill(158, 698, 968, 10, 4, {92, 52, 20, 255});

    int availW = 944;
    int slotPitch = std::max(44, std::min(94, availW / cols));
    int tw = std::min(64, slotPitch - 6);
    int th = 86;
    int rackStartX = 162 + (960 - cols * slotPitch) / 2;

    uint32_t nowT = SDL_GetTicks();
    int dealVisLimit = 999;
    if (gRmkDealStartTick > 0 && nowT - gRmkDealStartTick < 1500) {
        dealVisLimit = 1 + (int)((nowT - gRmkDealStartTick) * 14 / 1500);
    }
    int seenTiles = 0;

    for (int r = 0; r < 2; ++r) {
        int rowY = (r == 0) ? 503 : 606;
        for (int c = 0; c < cols; ++c) {
            int sIdx = r * cols + c;
            int sx = rackStartX + c * slotPitch;
            const RmkTile& sl = gRmkRackSlots[sIdx];
            bool isCur = (sIdx == gRmkCursor);
            bool isLift = (sIdx == gRmkLiftedSlot);
            bool isBeingDragged = (gRmkDragMoved && gRmkDragSlot == sIdx);

            if (!sl.id.empty()) {
                seenTiles++;
                if (seenTiles <= dealVisLimit) {
                    if (!isBeingDragged) {
                        bool isHigh = (gRmkHighlightedIds.count(sl.id) > 0);
                        drawRmkTileBox(sl, sx, rowY - (isLift ? 10 : 0), tw, th, isCur || isLift, sl.selected, isHigh);
                        if (isLift) {
                            drawRoundedRectOutline(sx - 3, rowY - 13, tw + 6, th + 6, 9, COL_CYAN_GLOW, 3);
                        }
                    } else {
                        drawRoundedRectOutline(sx, rowY, tw, th, 6, {255, 232, 185, 95}, 1);
                    }
                } else {
                    drawRoundedRectOutline(sx, rowY, tw, th, 6, {255, 232, 185, 65}, 1);
                }
            } else {
                SDL_Color outCol = isCur ? COL_GOLD : (gRmkLiftedSlot >= 0 ? SDL_Color{80, 220, 255, 165} : SDL_Color{255, 232, 185, 65});
                drawRoundedRectOutline(sx, rowY, tw, th, 6, outCol, isCur ? 2 : 1);
            }
        }
    }

    if (gRmkDragMoved && gRmkDragSlot >= 0 && gRmkDragSlot < (int)gRmkRackSlots.size() && !gRmkRackSlots[gRmkDragSlot].id.empty()) {
        drawRmkTileBox(gRmkRackSlots[gRmkDragSlot], gRmkDragCurX - tw / 2, gRmkDragCurY - th / 2, tw + 6, th + 8, true, true);
    }

    if (gRmkDragTableMoved && gRmkDragTableMeldIdx >= 0 && gRmkDragTableMeldIdx < (int)melds.size() &&
        gRmkDragTableTileIdx >= 0 && gRmkDragTableTileIdx < (int)melds[gRmkDragTableMeldIdx].tiles.size()) {
        const auto& dt = melds[gRmkDragTableMeldIdx].tiles[gRmkDragTableTileIdx];
        drawRmkTileBox(dt, gRmkDragCurX - 26, gRmkDragCurY - 36, 54, 72, true, true);
    }

    if (gRmkDrawAnimActive) {
        float prog = std::min(1.0f, (float)(nowT - gRmkDrawAnimStartTick) / 460.0f);
        int startX = 1175, startY = 440;
        int targetSlot = 0;
        for (size_t i = 0; i < gRmkRackSlots.size(); ++i) {
            if (gRmkRackSlots[i].id.empty()) { targetSlot = (int)i; break; }
        }
        int tr = targetSlot / cols;
        int tc = targetSlot % cols;
        int endX = rackStartX + tc * slotPitch;
        int endY = (tr == 0) ? 503 : 606;
        int curX = startX + (int)((endX - startX) * prog);
        int curY = startY + (int)((endY - startY) * prog) - (int)(sinf(prog * 3.14159f) * 65.0f);
        drawRmkTileBox(gRmkDrawAnimTile, curX, curY, tw, th, true, false);
    }

    if (gRmkPhase == "roundOver") {
        int humanCount = countRealHumansInSeats(gRmkSeats);
        drawRoundedRectFill(0, 0, SCREEN_W, SCREEN_H, 0, {0, 0, 0, 155});
        drawRoundedRectFill(310, 118, 660, 456, 20, {18, 42, 86, 250});
        drawRoundedRectOutline(310, 118, 660, 456, 20, COL_GOLD, 2);
        drawText(gFontLarge, "拉密数字牌 · 金币结算", 640, 138, COL_GOLD, true);
        drawText(gFontSmall, humanCount > 1 ? ("真人底注 " + std::to_string(gCoinAnte) + " 金币 · AI 不扣不加真人金币") : "单人练习局 · 不扣不加金币", 640, 174, COL_CREAM, true);

        std::vector<RmkSeat> ranked = gRmkSeats;
        std::sort(ranked.begin(), ranked.end(), [](const RmkSeat& a, const RmkSeat& b) {
            if (a.id == gRmkWinnerSeat && b.id != gRmkWinnerSeat) return true;
            if (b.id == gRmkWinnerSeat && a.id != gRmkWinnerSeat) return false;
            if (a.hand.size() != b.hand.size()) return a.hand.size() < b.hand.size();
            return a.score > b.score;
        });

        for (size_t i = 0; i < ranked.size(); ++i) {
            int ry = 208 + (int)i * 64;
            drawRoundedRectFill(342, ry, 596, 54, 10, (i == 0) ? SDL_Color{36, 82, 148, 240} : SDL_Color{10, 24, 52, 220});
            drawRoundedRectOutline(342, ry, 596, 54, 10, (i == 0) ? COL_GOLD : SDL_Color{70, 110, 170, 120}, 1);
            drawText(gFontMed, std::to_string(i + 1), 366, ry + 14, (i == 0) ? COL_GOLD : COL_WHITE, true);
            drawCharAvatar(ranked[i].characterId, 390, ry + 7, 40, 40, !ranked[i].isAI);
            drawText(gFontMed, truncateUtf8(cleanPeerLabel(ranked[i].name), 10), 442, ry + 14, (i == 0) ? COL_HUMAN_GREEN : COL_WHITE);
            int dispC = seatDisplayCoins(ranked[i].isAI, ranked[i].qqCoins, ranked[i].score, ranked[i].id == gRmkMySeat);
            std::string dStr = ranked[i].isAI ? "AI不结算" : ((humanCount > 1) ? formatCoinDelta(ranked[i].lastRoundCoinDelta) : "0 金币");
            std::string rightTxt = dStr + " · " + std::to_string(dispC) + " 金币 (余" + std::to_string(ranked[i].hand.size()) + "张)";
            drawText(gFontSmall, rightTxt, 924, ry + 17, (i == 0) ? COL_GOLD : COL_CREAM, false, true);
        }

        drawRoundedRectFill(390, 496, 220, 54, 27, {36, 142, 92, 255});
        drawRoundedRectOutline(390, 496, 220, 54, 27, COL_HUMAN_GREEN, 2);
        drawText(gFontMed, "[A] 再玩一次", 500, 510, COL_WHITE, true);

        drawRoundedRectFill(670, 496, 220, 54, 27, {42, 74, 128, 255});
        drawRoundedRectOutline(670, 496, 220, 54, 27, COL_CYAN_GLOW, 2);
        drawText(gFontMed, "[-] 返回菜单", 780, 510, COL_WHITE, true);
    }
}

static void renderQuitConfirmModal() {
    if (!gQuitConfirmOpen) return;
    int penalty = computeForfeitPenaltyForMe();
    drawRoundedRectFill(0, 0, SCREEN_W, SCREEN_H, 0, {0, 0, 0, 175});
    drawRoundedRectFill(310, 200, 660, 290, 18, {42, 16, 22, 252});
    drawRoundedRectOutline(310, 200, 660, 290, 18, COL_GOLD, 3);
    drawText(gFontLarge, "真人对局中途退赛警告", SCREEN_W / 2, 224, COL_GOLD, true);
    drawText(gFontMed, "当前有多位真人正在对局，中途退出将立即判负并结算金币！", SCREEN_W / 2, 280, COL_WHITE, true);
    drawText(gFontMed, "强退将扣除 " + std::to_string(penalty) + " 金币赔付在场真人（当前余额: " + std::to_string(myCurrentCoins()) + " 金币）", SCREEN_W / 2, 322, COL_CRIMSON_HI, true);
    drawActionButton(346, 396, 276, 56, "A", "确认强退并扣金币", COL_CRIMSON);
    drawActionButton(658, 396, 276, 56, "B", "取消继续对局", COL_GREEN_BTN);
}

// ============================================================================
// AI Turn Scheduler (When Switch is Room Authority / Offline)
// ============================================================================
static void updateAiTurns() {
    uint32_t now = SDL_GetTicks();

    // CRITICAL FIX: Rummikub draw animation MUST complete for BOTH host and non-host guests!
    if (gScreen == MODE_RMK_TABLE && gRmkPhase == "playing" && gRmkDrawAnimActive) {
        if (now - gRmkDrawAnimStartTick >= 460) {
            gRmkDrawAnimActive = false;
            if (gIsOnlineRoom && !gIsRoomAuthority) {
                gWs.sendText("{\"kind\":\"drawTileAction\",\"roomCode\":\"RMK_" + MiniJson::esc(gRoomCode) +
                             "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) + "\",\"senderCharId\":" + std::to_string(gMyCharId) + "}");
            } else {
                executeRmkDraw(gRmkMySeat, "摸牌结束回合");
            }
        }
        return;
    }

    if (gIsOnlineRoom && !gIsRoomAuthority) return;

    if (gScreen == MODE_DDZ_TABLE && gDdzTurnSeat >= 0 && gDdzTurnSeat < 3) {
        // Real turn countdown timeout enforcement
        if ((gDdzPhase == "bidding" || gDdzPhase == "playing") && gDdzTurnLimit > 0 &&
            (int)((now - gDdzTurnStartTick) / 1000) >= gDdzTurnLimit) {
            if (gDdzPhase == "bidding") {
                handleDdzBid(gDdzTurnSeat, 0);
            } else {
                bool freeLead = (gDdzLastPlaySeat == gDdzTurnSeat || gDdzLastPlaySeat == -1);
                if (!freeLead) handleDdzPass(gDdzTurnSeat);
                else if (!gDdzSeats[gDdzTurnSeat].hand.empty()) {
                    executeDdzPlay(gDdzTurnSeat, DdzEvaluator::evaluate({gDdzSeats[gDdzTurnSeat].hand.back()}));
                }
            }
            return;
        }
        if (now >= gDdzAiNextTick) {
            if (gDdzPhase == "bidding" && gDdzSeats[gDdzTurnSeat].isAI) {
                int highCards = 0;
                for (const auto& c : gDdzSeats[gDdzTurnSeat].hand) if (c.rank >= 15) highCards++;
                int want = (highCards >= 4) ? 3 : ((highCards >= 2) ? 2 : ((rand() % 3 == 0) ? 1 : 0));
                int score = (want > gDdzHighestBid) ? want : 0;
                handleDdzBid(gDdzTurnSeat, score);
            } else if (gDdzPhase == "playing" && gDdzSeats[gDdzTurnSeat].isAI) {
                auto& aiHand = gDdzSeats[gDdzTurnSeat].hand;
                bool freeLead = (gDdzLastPlaySeat == gDdzTurnSeat || gDdzLastPlaySeat == -1);
                auto hints = DdzEvaluator::findHints(aiHand, gDdzLastValid, freeLead);
                if (!hints.empty()) {
                    bool teammateLead = (!freeLead && gDdzLastPlaySeat >= 0 && gDdzLastPlaySeat < 3 &&
                                         !gDdzSeats[gDdzTurnSeat].isLandlord && !gDdzSeats[gDdzLastPlaySeat].isLandlord);
                    DdzEvalHand chosenEv;
                    for (const auto& cards : hints) {
                        DdzEvalHand ev = DdzEvaluator::evaluate(cards);
                        if (ev.category == "invalid") continue;
                        if (teammateLead && (ev.category == "bomb" || ev.category == "rocket" || ev.primaryRank >= 15)) continue;
                        chosenEv = ev;
                        break;
                    }
                    if (chosenEv.category != "invalid") executeDdzPlay(gDdzTurnSeat, chosenEv);
                    else if (freeLead && !aiHand.empty()) executeDdzPlay(gDdzTurnSeat, DdzEvaluator::evaluate({aiHand.back()}));
                    else handleDdzPass(gDdzTurnSeat);
                } else {
                    if (freeLead && !aiHand.empty()) executeDdzPlay(gDdzTurnSeat, DdzEvaluator::evaluate({aiHand.back()}));
                    else handleDdzPass(gDdzTurnSeat);
                }
            }
        }
    }

    if (gScreen == MODE_MJ_TABLE) {
        if (gMjPhase == "claimWindow" && gMjClaimStartTick > 0 && now - gMjClaimStartTick >= 12000) {
            gMjHasClaim = false;
            int nextSeat = (gMjClaimFromSeat >= 0 && gMjClaimFromSeat < 4) ? ((gMjClaimFromSeat + 1) % 4) : 0;
            drawMjTileForSeat(nextSeat);
            return;
        }
        if (gMjPhase == "playing" && gMjTurnSeat >= 0 && gMjTurnSeat < 4) {
            auto& cur = gMjSeats[gMjTurnSeat];
            if (gMjTurnLimit > 0 && (int)((now - gMjTurnStartTick) / 1000) >= gMjTurnLimit && !cur.hand.empty()) {
                executeMjDiscard(gMjTurnSeat, cur.hand.back().id);
                return;
            }
            if (now >= gMjAiNextTick && cur.isAI) {
                if (gMjCanSelfHuTurn && MjEvaluator::canHu(cur.hand, (int)cur.melds.size())) {
                    executeMjWin(gMjTurnSeat, -1, "自摸胡牌");
                    return;
                }
                auto selfKongs = MjEvaluator::selfKongOptions(cur.hand, cur.melds);
                if (!selfKongs.empty()) {
                    executeMjSelfKong(gMjTurnSeat, selfKongs.front());
                    return;
                }
                if (!cur.hand.empty()) {
                    MjTile bestD = MjEvaluator::bestAiDiscard(cur.hand, (int)cur.melds.size(), gMjAiDifficulty);
                    executeMjDiscard(gMjTurnSeat, bestD.id);
                }
            }
        }
    }

    if (gScreen == MODE_RMK_TABLE && gRmkPhase == "playing" && gRmkTurnSeat >= 0 && gRmkTurnSeat < (int)gRmkSeats.size()) {
        if (now - gRmkTurnStartTick >= 60000) {
            resetRmkWorkspace();
            executeRmkDraw(gRmkTurnSeat, "60秒超时复原并罚抽1张");
            return;
        }
        if (now >= gRmkAiNextTick && gRmkSeats[gRmkTurnSeat].isAI) {
            std::vector<RmkMeld> aiNewMelds;
            std::set<std::string> aiPlayedIds;
            std::set<std::string> aiHighIds;
            if (RmkEvaluator::findAITableCombinationMove(
                    gRmkSeats[gRmkTurnSeat].hand,
                    gRmkTableMelds,
                    gRmkSeats[gRmkTurnSeat].hasBrokenIce,
                    SDL_GetTicks(),
                    aiNewMelds,
                    aiPlayedIds,
                    aiHighIds
                )) {
                gRmkHighlightedIds = aiHighIds;
                executeRmkCommit(gRmkTurnSeat, aiNewMelds, aiPlayedIds);
            } else {
                executeRmkDraw(gRmkTurnSeat, "从共用牌堆摸1张牌");
            }
        }
    }
}

// ============================================================================
// Main Entry Point
// ============================================================================
#include "htt_switch_suite.hpp"
#include "sakuragaoka_deduction_nx.hpp"

void forwardGdPacketToNX(const std::string& r, const std::string& k) {
    HttDeductionNX::onWsPacket(r, k);
}

int main(int argc, char* argv[]) {
    romfsInit();
    socketInitializeDefault();
    srand((unsigned int)time(nullptr));
    gMyDisplayName = "Switch";
    gMyPeerName = gMyDisplayName + "#" + std::to_string(100 + (rand() % 900));

    SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO | SDL_INIT_GAMECONTROLLER | SDL_INIT_TIMER);
    RmkSoundFX::initAudio();
    IMG_Init(IMG_INIT_JPG | IMG_INIT_PNG);
    TTF_Init();

    gWindow = SDL_CreateWindow("HTT_GameRoom_Switch", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED, SCREEN_W, SCREEN_H, SDL_WINDOW_SHOWN);
    gRenderer = SDL_CreateRenderer(gWindow, -1, SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC);

    plInitialize(PlServiceType_User);
    PlFontData fontData;
    if (R_SUCCEEDED(plGetSharedFontByType(&fontData, PlSharedFontType_ChineseSimplified))) {
        gFontSmall = TTF_OpenFontRW(SDL_RWFromConstMem(fontData.address, fontData.size), 1, 18);
        gFontMed   = TTF_OpenFontRW(SDL_RWFromConstMem(fontData.address, fontData.size), 1, 22);
        gFontLarge = TTF_OpenFontRW(SDL_RWFromConstMem(fontData.address, fontData.size), 1, 28);
        gFontHuge  = TTF_OpenFontRW(SDL_RWFromConstMem(fontData.address, fontData.size), 1, 38);
    }

    loadQqBindingFromDisk();
    rebuildLobbySeats();

    PadState pad;
    padConfigureInput(1, HidNpadStyleSet_NpadStandard);
    padInitializeDefault(&pad);
    hidInitializeTouchScreen();
    bool wasTouching = false;
    bool wasWsConnected = false;
    uint32_t lastSlideTick = 0;

    bool running = true;
    while (running && appletMainLoop()) {
        SDL_Event ev;
        while (SDL_PollEvent(&ev)) {
            if (ev.type == SDL_QUIT) running = false;
        }

        padUpdate(&pad);
        u64 kDown = padGetButtonsDown(&pad);
        u64 kHeld = padGetButtons(&pad);

        bool nowWsConnected = gWs.isConnected();
        static uint32_t lastJoinHbTick = 0;
        if (nowWsConnected && !wasWsConnected && gIsOnlineRoom) {
            gStatusBanner = "已连接跨平台服务器 azusa.online，房间号: " + gRoomCode + "（等待同房好友或按[A]开始）";
            sendJoinRequestPacket();
            lastJoinHbTick = SDL_GetTicks();
        } else if (!nowWsConnected && wasWsConnected && gIsOnlineRoom) {
            gIsOnlineRoom = false;
            gIsRoomAuthority = true;
            // Prevent mid-game deadlock on disconnect: AI takes over disconnected remote human seats
            if (gScreen == MODE_DDZ_TABLE) {
                for (int i = 0; i < (int)gDdzSeats.size(); ++i) {
                    if (i != gDdzMySeat && !gDdzSeats[i].isAI) {
                        gDdzSeats[i].isAI = true;
                        gDdzSeats[i].score = 1000;
                        gDdzSeats[i].qqCoins = -1;
                        gDdzSeats[i].name = cleanPeerLabel(gDdzSeats[i].name) + " (AI接管)";
                    }
                }
                gDdzAiNextTick = SDL_GetTicks() + 600;
            } else if (gScreen == MODE_MJ_TABLE) {
                for (int i = 0; i < (int)gMjSeats.size(); ++i) {
                    if (i != gMjMySeat && !gMjSeats[i].isAI) {
                        gMjSeats[i].isAI = true;
                        gMjSeats[i].score = 1000;
                        gMjSeats[i].qqCoins = -1;
                        gMjSeats[i].name = cleanPeerLabel(gMjSeats[i].name) + " (AI接管)";
                    }
                }
                gMjAiNextTick = SDL_GetTicks() + 600;
            } else if (gScreen == MODE_RMK_TABLE) {
                for (int i = 0; i < (int)gRmkSeats.size(); ++i) {
                    if (i != gRmkMySeat && !gRmkSeats[i].isAI) {
                        gRmkSeats[i].isAI = true;
                        gRmkSeats[i].score = 1000;
                        gRmkSeats[i].qqCoins = -1;
                        gRmkSeats[i].name = cleanPeerLabel(gRmkSeats[i].name) + " (AI接管)";
                    }
                }
                gRmkAiNextTick = SDL_GetTicks() + 600;
            }
            gStatusBanner = "[注意] 服务器连接已断开，远程座位已由AI接管；返回大厅后可按 [X] 重连";
        } else if (nowWsConnected && gIsOnlineRoom && gScreen == MODE_LOBBY && gRoomPeers.size() < 2 && SDL_GetTicks() - lastJoinHbTick > 4000) {
            sendJoinRequestPacket();
            lastJoinHbTick = SDL_GetTicks();
        }
        wasWsConnected = nowWsConnected;

        HidTouchScreenState touchState = {0};
        hidGetTouchScreenStates(&touchState, 1);
        bool isTouchingNow = (touchState.count > 0);
        bool tapped = (isTouchingNow && !wasTouching);
        bool touchReleased = (!isTouchingNow && wasTouching);
        static int prevTouchX = -1, prevTouchY = -1;
        int tx = isTouchingNow ? (int)touchState.touches[0].x : prevTouchX;
        int ty = isTouchingNow ? (int)touchState.touches[0].y : prevTouchY;
        if (isTouchingNow) { prevTouchX = tx; prevTouchY = ty; }
        wasTouching = isTouchingNow;

        // Touch-Drag release handler for Rummikub (Rack Tile Drag & Table Tile Drag)!
        if (gScreen == MODE_RMK_TABLE && gRmkDragSlot >= 0) {
            if (isTouchingNow) {
                gRmkDragCurX = tx;
                gRmkDragCurY = ty;
                if (abs(tx - gRmkDragStartX) > 6 || abs(ty - gRmkDragStartY) > 6) {
                    gRmkDragMoved = true;
                }
            } else if (touchReleased) {
                int sSlot = gRmkDragSlot;
                bool didMove = gRmkDragMoved;
                gRmkDragSlot = -1;
                gRmkDragMoved = false;
                if (didMove) {
                    if (ty < 486) {
                        dropRmkSlotToTable(sSlot, tx, ty);
                    } else if (ty >= 492) {
                        int cols = std::max(10, gRmkRackCols);
                        int slotPitch = std::max(44, std::min(94, 944 / cols));
                        int rackStartX = 162 + (960 - cols * slotPitch) / 2;
                        int dstR = (ty >= 596) ? 1 : 0;
                        int dstC = std::max(0, std::min(cols - 1, (tx - rackStartX) / slotPitch));
                        int dstIdx = dstR * cols + dstC;
                        moveRmkRackSlot(sSlot, dstIdx);
                        gStatusBanner = "已移动牌架位置";
                    }
                } else {
                    if (!gRmkRackSlots[sSlot].id.empty()) {
                        gRmkRackSlots[sSlot].selected = !gRmkRackSlots[sSlot].selected;
                        gRmkLiftedSlot = gRmkRackSlots[sSlot].selected ? sSlot : -1;
                        syncRmkHandFromRackSlots();
                    } else if (gRmkLiftedSlot >= 0) {
                        moveRmkRackSlot(gRmkLiftedSlot, sSlot);
                        gStatusBanner = "已移动牌架位置";
                    }
                }
            }
        }

        if (gScreen == MODE_RMK_TABLE && gRmkDragTableMeldIdx >= 0) {
            if (isTouchingNow) {
                gRmkDragCurX = tx;
                gRmkDragCurY = ty;
                if (abs(tx - gRmkDragStartX) > 6 || abs(ty - gRmkDragStartY) > 6) {
                    gRmkDragTableMoved = true;
                }
            } else if (touchReleased) {
                int sMeld = gRmkDragTableMeldIdx;
                int sTile = gRmkDragTableTileIdx;
                bool didMove = gRmkDragTableMoved;
                gRmkDragTableMeldIdx = -1;
                gRmkDragTableTileIdx = -1;
                gRmkDragTableMoved = false;
                if (didMove) {
                    dropRmkTableTileToTarget(sMeld, sTile, tx, ty);
                } else {
                    ensureRmkWorkspaceStarted();
                    std::vector<RmkTile> handSel;
                    for (const auto& wt : gRmkWorkHand) if (wt.selected) handSel.push_back(wt);
                    if (!handSel.empty() && sMeld >= 0 && sMeld < (int)gRmkWorkMelds.size() &&
                        (gRmkSeats[gRmkMySeat].hasBrokenIce || sMeld >= (int)gRmkSnapMelds.size())) {
                        std::vector<RmkTile> comb = gRmkWorkMelds[sMeld].tiles;
                        for (auto ht : handSel) { ht.selected = false; comb.push_back(ht); }
                        auto splits = RmkEvaluator::autoSplitMeldTiles(comb);
                        bool validMerge = (RmkEvaluator::evaluateMeld(comb) >= 0) ||
                            (splits.size() >= 2 && RmkEvaluator::evaluateMeld(splits[0]) >= 0 && RmkEvaluator::evaluateMeld(splits[1]) >= 0);
                        if (validMerge) {
                            gRmkWorkMelds[sMeld].tiles = splits[0];
                            for (size_t s = 1; s < splits.size(); ++s) {
                                gRmkWorkMelds.insert(gRmkWorkMelds.begin() + sMeld + s, {"m_" + std::to_string(SDL_GetTicks()) + "_sp" + std::to_string(s), splits[s]});
                            }
                            std::set<std::string> rmIds;
                            for (const auto& ht : handSel) { rmIds.insert(ht.id); gRmkHighlightedIds.insert(ht.id); }
                            gRmkWorkHand.erase(std::remove_if(gRmkWorkHand.begin(), gRmkWorkHand.end(), [&](const RmkTile& t){ return rmIds.count(t.id) > 0; }), gRmkWorkHand.end());
                            for (auto& sl : gRmkRackSlots) if (!sl.id.empty() && rmIds.count(sl.id)) sl = RmkTile{};
                            if (splits.size() >= 2) RmkSoundFX::playSplit();
                            else RmkSoundFX::playSnap();
                            gStatusBanner = (splits.size() >= 2) ? "已插入顺子并自动拆分为两组有效牌组！" : "已将选牌并入桌面牌组（点击右侧[OK]或按[X]确认出牌）";
                        } else {
                            gStatusBanner = "[注意] 拼接后不符合顺组或群组规则";
                        }
                    } else {
                        gRmkSelectedTableMeldIdx = -1;
                        gRmkSelectedTableTileIdx = -1;
                        gStatusBanner = "请直接按住桌面牌拖动到目标位置，或拖回下方木质牌架取消本回合出牌";
                    }
                }
            }
        }

        processIncomingNetworkMessages();
        updateAiTurns();

        // Modal Priority: Mid-Game Multi-Human Forfeit Confirmation Dialog
        if (gQuitConfirmOpen) {
            if ((kDown & HidNpadButton_A) || (tapped && pointInRect(tx, ty, 346, 396, 276, 56))) {
                bool exitAfter = gQuitConfirmExitApp;
                forfeitAndLeaveCurrentGame(exitAfter);
                if (exitAfter) running = false;
            } else if ((kDown & HidNpadButton_B) || (tapped && pointInRect(tx, ty, 658, 396, 276, 56))) {
                gQuitConfirmOpen = false;
                gQuitConfirmExitApp = false;
                RmkSoundFX::playClick();
            }
            kDown = 0;
            tapped = false;
        }

        // Touch Top Bar Leave / Exit (ONLY on DDZ & MJ where Top Bar is rendered; NEVER on RMK!)
        if (tapped && (gScreen == MODE_DDZ_TABLE || gScreen == MODE_MJ_TABLE) && pointInRect(tx, ty, 16, 9, 142, 32)) {
            requestLeaveActiveGame(false);
            tapped = false;
        }
        if (tapped && gScreen == MODE_LOBBY && pointInRect(tx, ty, SCREEN_W - 348, 9, 198, 32)) {
            gScreen = MODE_HTT_SUITE;
            RmkSoundFX::playClick();
            tapped = false;
        }
        if (tapped && gScreen == MODE_LOBBY && pointInRect(tx, ty, SCREEN_W - 138, 9, 122, 32)) {
            running = false;
            tapped = false;
        }
        // Touch mapping for Lobby, Doudizhu, Mahjong, and Rummikub
        if (tapped) {
            if (gScreen == MODE_LOBBY) {
                bool inJoinedRoom = gIsOnlineRoom && gWs.isConnected();
                if (!inJoinedRoom && pointInRect(tx, ty, 36, 58, 392, 44)) { gSelectedGame = 0; if (gLobbyFocus >= 8) gLobbyFocus = 7; rebuildLobbySeats(); }
                else if (!inJoinedRoom && pointInRect(tx, ty, 444, 58, 392, 44)) { gSelectedGame = 1; if (gLobbyFocus >= 8) gLobbyFocus = 7; rebuildLobbySeats(); }
                else if (!inJoinedRoom && pointInRect(tx, ty, 852, 58, 392, 44)) { gSelectedGame = 2; if (gLobbyFocus >= 8) gLobbyFocus = 7; rebuildLobbySeats(); }
                else if (gSelectedGame == 2 && pointInRect(tx, ty, 918, 421, 94, 28)) { gRmkRoomPlayerCount = 2; rebuildLobbySeats(); if (gIsRoomAuthority) broadcastRoomRoster(); }
                else if (gSelectedGame == 2 && pointInRect(tx, ty, 1020, 421, 94, 28)) { gRmkRoomPlayerCount = 3; rebuildLobbySeats(); if (gIsRoomAuthority) broadcastRoomRoster(); }
                else if (gSelectedGame == 2 && pointInRect(tx, ty, 1122, 421, 94, 28)) { gRmkRoomPlayerCount = 4; rebuildLobbySeats(); if (gIsRoomAuthority) broadcastRoomRoster(); }
                else if (pointInRect(tx, ty, 574, 158, 156, 28)) { openSwitchNicknameKeyboard(); rebuildLobbySeats(); }
                else if (pointInRect(tx, ty, 740, 158, 198, 28)) { openSwitchQqBindFlow(); rebuildLobbySeats(); }
                else if (pointInRect(tx, ty, 52, 330, 340, 70)) { gLobbyFocus = 5; kDown |= HidNpadButton_Y; }
                else if (pointInRect(tx, ty, 406, 330, 362, 70)) { gLobbyFocus = 6; kDown |= HidNpadButton_X; }
                else if (pointInRect(tx, ty, 36, 600, 1208, 68)) { gLobbyFocus = 7; kDown |= HidNpadButton_A; }
                else {
                    bool hitRuleBtn = false;
                    if (gSelectedGame == 0 || gSelectedGame == 1) {
                        for (int i = 0; i < 3; ++i) {
                            if (pointInRect(tx, ty, kLobbyAnteBtnX[i], kLobbyAnteBtnY, kLobbyAnteBtnW, kLobbyAnteBtnH)) {
                                gLobbyFocus = 11 + i;
                                selectLobbyAnte(RoomRulesHelper::kAnteOptions[i]);
                                hitRuleBtn = true;
                                break;
                            }
                        }
                        if (!hitRuleBtn) {
                            for (int i = 0; i < 5; ++i) {
                                if (pointInRect(tx, ty, kLobbyCapBtnX[i], kLobbyCapBtnY, kLobbyCapBtnW[i], kLobbyCapBtnH)) {
                                    gLobbyFocus = 14 + i;
                                    selectLobbyCapMultiplier(RoomRulesHelper::kCapOptions[i]);
                                    hitRuleBtn = true;
                                    break;
                                }
                            }
                        }
                    }
                    if (!hitRuleBtn) {
                        for (int i = 0; i < 5; ++i) {
                            if (pointInRect(tx, ty, 52 + i * 178, 194, 168, 82)) {
                                gLobbyFocus = i;
                                gMyCharId = kCharacters[i].charId;
                                rebuildLobbySeats();
                                break;
                            }
                        }
                    }
                }
            } else if (gScreen == MODE_DDZ_TABLE) {
                if (gDdzPhase == "roundOver") {
                    if (pointInRect(tx, ty, 346, 450, 260, 52)) kDown |= HidNpadButton_A;
                    else if (pointInRect(tx, ty, 674, 450, 260, 52)) kDown |= HidNpadButton_B;
                } else if (pointInRect(tx, ty, 1110, 104, 150, 40)) {
                    kDown |= HidNpadButton_R;
                } else if (pointInRect(tx, ty, 456, 426, 804, 54)) {
                    if (gDdzPhase == "bidding") {
                        if (tx < 650) kDown |= HidNpadButton_B;
                        else if (tx < 852) kDown |= HidNpadButton_Y;
                        else if (tx < 1054) kDown |= HidNpadButton_X;
                        else kDown |= HidNpadButton_A;
                    } else if (gDdzPhase == "playing") {
                        if (tx < 648) kDown |= HidNpadButton_Y;
                        else if (tx < 846) kDown |= HidNpadButton_B;
                        else if (tx < 1044) kDown |= HidNpadButton_X;
                        else kDown |= HidNpadButton_A;
                    }
                } else if (ty >= 490) {
                    auto& myHand = gDdzSeats[gDdzMySeat].hand;
                    int cnt = (int)myHand.size();
                    if (cnt > 0) {
                        int cardW = 84;
                        int step = (cnt > 1) ? std::min(52, (1160 - cardW) / (cnt - 1)) : 0;
                        int totalW = cardW + std::max(0, cnt - 1) * step;
                        int startX = (SCREEN_W - totalW) / 2;
                        for (int i = cnt - 1; i >= 0; --i) {
                            int cx = startX + i * step;
                            if (tx >= cx && tx <= cx + cardW) {
                                gDdzCursor = i;
                                myHand[i].selected = !myHand[i].selected;
                                RmkSoundFX::playClick();
                                break;
                            }
                        }
                    }
                }
            } else if (gScreen == MODE_MJ_TABLE) {
                if (gMjPhase == "roundOver") {
                    if (pointInRect(tx, ty, 340, 474, 260, 50)) kDown |= HidNpadButton_A;
                    else if (pointInRect(tx, ty, 680, 474, 260, 50)) kDown |= HidNpadButton_B;
                } else if (pointInRect(tx, ty, 656, 98, 166, 40)) {
                    gMjShowTingPopup = !gMjShowTingPopup;
                    RmkSoundFX::playClick();
                } else if (pointInRect(tx, ty, 390, 446, 870, 50)) {
                    if (gMjPhase == "claimWindow") {
                        if (tx < 598) kDown |= HidNpadButton_B;
                        else if (tx < 824) kDown |= HidNpadButton_Y;
                        else if (tx < 1040) kDown |= HidNpadButton_X;
                        else kDown |= HidNpadButton_A;
                    } else if (gMjPhase == "playing") {
                        auto selfKongs = MjEvaluator::selfKongOptions(gMjSeats[gMjMySeat].hand, gMjSeats[gMjMySeat].melds);
                        if (!selfKongs.empty()) {
                            if (tx < 556) kDown |= HidNpadButton_R;
                            else if (tx < 728) kDown |= HidNpadButton_B;
                            else if (tx < 906) kDown |= HidNpadButton_X;
                            else if (tx < 1080) kDown |= HidNpadButton_Y;
                            else kDown |= HidNpadButton_A;
                        } else {
                            if (tx < 594) kDown |= HidNpadButton_B;
                            else if (tx < 816) kDown |= HidNpadButton_X;
                            else if (tx < 1038) kDown |= HidNpadButton_Y;
                            else kDown |= HidNpadButton_A;
                        }
                    }
                } else if (ty >= 510) {
                    auto& myHand = gMjSeats[gMjMySeat].hand;
                    int cnt = (int)myHand.size();
                    int totalMeldTiles = 0;
                    for (const auto& m : gMjSeats[gMjMySeat].melds) totalMeldTiles += (m.kind == "碰") ? 3 : 4;
                    MjHandLayoutInfo hl = computeMjHandLayout((int)gMjSeats[gMjMySeat].melds.size(), totalMeldTiles, cnt);
                    for (int i = cnt - 1; i >= 0; --i) {
                        bool isDrawn = (!gMjDrawnTileId.empty() && myHand[i].id == gMjDrawnTileId) || (i + 1 == cnt && (cnt % 3 == 2));
                        int extraGap = (isDrawn && i + 1 == cnt && cnt > 1) ? hl.drawnExtraGap : 0;
                        int mx = hl.handStartX + i * (hl.tileW + hl.gap) + extraGap;
                        if (tx >= mx && tx <= mx + hl.tileW) {
                            gMjCursor = i;
                            RmkSoundFX::playClick();
                            if (gMjPhase == "playing" && gMjTurnSeat == gMjMySeat) {
                                uint32_t nowTap = SDL_GetTicks();
                                if (gMjSelectedIdx == i && gMjLastTapIdx == i && nowTap - gMjLastTapTick < 650) {
                                    kDown |= HidNpadButton_A;
                                } else {
                                    gMjSelectedIdx = (gMjSelectedIdx == i) ? -1 : i;
                                }
                                gMjLastTapIdx = i;
                                gMjLastTapTick = nowTap;
                            }
                            break;
                        }
                    }
                }
            } else if (gScreen == MODE_RMK_TABLE) {
                bool myTurn = (gRmkTurnSeat == gRmkMySeat && gRmkPhase == "playing");
                bool hasChanges = hasRmkUncommittedChanges();
                if (gRmkPhase == "roundOver") {
                    if (pointInRect(tx, ty, 390, 496, 220, 54)) {
                        kDown |= HidNpadButton_A;
                    } else if (pointInRect(tx, ty, 670, 496, 220, 54) || pointInRect(tx, ty, 1142, 4, 128, 48)) {
                        kDown |= HidNpadButton_Minus;
                    }
                } else if (pointInRect(tx, ty, 1142, 4, 128, 48)) {
                    kDown |= HidNpadButton_Minus;
                } else if (pointInRect(tx, ty, 932, 9, 92, 26)) {
                    kDown |= HidNpadButton_L;
                } else if (pointInRect(tx, ty, 1030, 9, 94, 26)) {
                    kDown |= HidNpadButton_Y;
                } else if (pointInRect(tx, ty, 1146, 148, 120, 58)) {
                    organizeRmkRack(true);
                } else if (pointInRect(tx, ty, 1146, 212, 120, 58)) {
                    organizeRmkRack(false);
                } else if (pointInRect(tx, ty, 1146, 278, 120, 40)) {
                    shuffleRmkRackRandomly();
                } else if (hasChanges && myTurn && pointInRect(tx, ty, 1158, 366, 96, 72)) {
                    kDown |= HidNpadButton_R;
                } else if (hasChanges && myTurn && pointInRect(tx, ty, 1146, 450, 120, 148)) {
                    kDown |= HidNpadButton_X;
                } else if ((!hasChanges || !myTurn) && pointInRect(tx, ty, 1146, 396, 120, 188)) {
                    kDown |= HidNpadButton_B;
                } else if (ty >= 492 && pointInRect(tx, ty, 154, 492, 976, 220)) {
                    int cols = std::max(10, gRmkRackCols);
                    int slotPitch = std::max(44, std::min(94, 944 / cols));
                    int rackStartX = 162 + (960 - cols * slotPitch) / 2;
                    int r = (ty >= 596) ? 1 : 0;
                    int c = std::max(0, std::min(cols - 1, (tx - rackStartX) / slotPitch));
                    int sIdx = r * cols + c;
                    if (sIdx >= 0 && sIdx < (int)gRmkRackSlots.size()) {
                        gRmkCursor = sIdx;
                        if (!gRmkRackSlots[sIdx].id.empty()) {
                            gRmkDragSlot = sIdx;
                            gRmkDragMoved = false;
                            gRmkDragStartX = tx; gRmkDragStartY = ty;
                            gRmkDragCurX = tx; gRmkDragCurY = ty;
                        } else if (gRmkLiftedSlot >= 0) {
                            moveRmkRackSlot(gRmkLiftedSlot, sIdx);
                            gStatusBanner = "已移动牌架位置";
                        }
                    }
                } else if (pointInRect(tx, ty, 154, 42, 976, 444) && myTurn) {
                    const auto& dispMelds = gRmkEditing ? gRmkWorkMelds : gRmkTableMelds;
                    int tw = 50, th = 68;
                    auto items = computeSwitchMeldLayout(dispMelds, tw, th);
                    bool hitTile = false;
                    for (const auto& it : items) {
                        if (hitTile) break;
                        size_t i = (size_t)it.idx;
                        if (pointInRect(tx, ty, it.x, it.y, it.w, it.h)) {
                            for (size_t k = 0; k < dispMelds[i].tiles.size(); ++k) {
                                int trx = it.x + 7 + (int)k * (tw + 2);
                                if (pointInRect(tx, ty, trx, it.y + 4, tw, th)) {
                                    ensureRmkWorkspaceStarted();
                                    gRmkDragTableMeldIdx = (int)i;
                                    gRmkDragTableTileIdx = (int)k;
                                    gRmkDragTableMoved = false;
                                    gRmkDragStartX = tx; gRmkDragStartY = ty;
                                    gRmkDragCurX = tx; gRmkDragCurY = ty;
                                    hitTile = true;
                                    break;
                                }
                            }
                        }
                    }
                }
            }
        }

        if (gScreen == MODE_GD_DEDUCTION) {
            bool exitGd = false;
            HidAnalogStickState stickL = padGetStickPos(&pad, 0);
            HidAnalogStickState stickR = padGetStickPos(&pad, 1);
            HttDeductionNX::updateAndHandleInput(kDown, kHeld, stickL, stickR, touchState, exitGd);
            if (exitGd) {
                gScreen = MODE_LOBBY;
                gStatusBanner = "已从樱高推理返回棋牌室大厅";
            }
        } else if (gScreen == MODE_HTT_SUITE) {
            bool exitSuite = false;
            HttSwitchSuite::updateAndHandleInput(kDown, kHeld, tapped, tx, ty, exitSuite);
            if (exitSuite) {
                gScreen = MODE_LOBBY;
                gStatusBanner = "已从 Switch 10大拓展工坊返回棋牌室大厅";
            }
        } else if (gScreen == MODE_LOBBY) {
            bool enteredGd = false;
            if ((kDown & HidNpadButton_ZL) || (tapped && pointInRect(tx, ty, 176, 9, 224, 32))) {
                gScreen = MODE_GD_DEDUCTION;
                RmkSoundFX::playClick();
                enteredGd = true;
            }
            if (!enteredGd) {
            if (kDown & HidNpadButton_Minus) {
                gScreen = MODE_HTT_SUITE;
                RmkSoundFX::playClick();
            }
            if (kDown & HidNpadButton_Plus) {
                running = false;
            }
            if (!gIsOnlineRoom || !gWs.isConnected()) {
                if (kDown & HidNpadButton_L) { gSelectedGame = (gSelectedGame + 2) % 3; if (gLobbyFocus >= 8) gLobbyFocus = 7; rebuildLobbySeats(); }
                if (kDown & HidNpadButton_R) { gSelectedGame = (gSelectedGame + 1) % 3; if (gLobbyFocus >= 8) gLobbyFocus = 7; rebuildLobbySeats(); }
            }
            if (kDown & HidNpadButton_StickL) {
                openSwitchNicknameKeyboard();
                rebuildLobbySeats();
            }
            if (kDown & HidNpadButton_ZR) {
                openSwitchQqBindFlow();
                rebuildLobbySeats();
            }
            bool hasRulesRow = (gSelectedGame == 0 || gSelectedGame == 1);
            if (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft)) {
                if (gLobbyFocus <= 4) {
                    gLobbyFocus = (gLobbyFocus + 4) % 5;
                    gMyCharId = kCharacters[gLobbyFocus].charId;
                    rebuildLobbySeats();
                } else if (gLobbyFocus == 6) {
                    gLobbyFocus = 5;
                } else if (gLobbyFocus >= 8 && gLobbyFocus <= 10 && gSelectedGame == 2) {
                    gLobbyFocus = (gLobbyFocus == 8) ? 10 : (gLobbyFocus - 1);
                    gRmkRoomPlayerCount = 2 + (gLobbyFocus - 8);
                    rebuildLobbySeats();
                    if (gIsOnlineRoom && gIsRoomAuthority) broadcastRoomRoster();
                } else if (hasRulesRow && gLobbyFocus >= 11 && gLobbyFocus <= 13) {
                    if (gLobbyFocus == 11) {
                        gLobbyFocus = 6;
                    } else {
                        gLobbyFocus--;
                        selectLobbyAnte(RoomRulesHelper::kAnteOptions[gLobbyFocus - 11]);
                    }
                } else if (hasRulesRow && gLobbyFocus >= 14 && gLobbyFocus <= 18) {
                    if (gLobbyFocus == 14) {
                        gLobbyFocus = 6;
                    } else {
                        gLobbyFocus--;
                        selectLobbyCapMultiplier(RoomRulesHelper::kCapOptions[gLobbyFocus - 14]);
                    }
                }
            }
            if (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) {
                if (gLobbyFocus <= 4) {
                    gLobbyFocus = (gLobbyFocus + 1) % 5;
                    gMyCharId = kCharacters[gLobbyFocus].charId;
                    rebuildLobbySeats();
                } else if (gLobbyFocus == 5) {
                    gLobbyFocus = 6;
                } else if (gLobbyFocus == 6 && hasRulesRow) {
                    gLobbyFocus = 11 + RoomRulesHelper::anteIndex(gCoinAnte);
                } else if (gLobbyFocus >= 8 && gLobbyFocus <= 10 && gSelectedGame == 2) {
                    gLobbyFocus = (gLobbyFocus == 10) ? 8 : (gLobbyFocus + 1);
                    gRmkRoomPlayerCount = 2 + (gLobbyFocus - 8);
                    rebuildLobbySeats();
                    if (gIsOnlineRoom && gIsRoomAuthority) broadcastRoomRoster();
                } else if (hasRulesRow && gLobbyFocus >= 11 && gLobbyFocus <= 12) {
                    gLobbyFocus++;
                    selectLobbyAnte(RoomRulesHelper::kAnteOptions[gLobbyFocus - 11]);
                } else if (hasRulesRow && gLobbyFocus >= 14 && gLobbyFocus <= 17) {
                    gLobbyFocus++;
                    selectLobbyCapMultiplier(RoomRulesHelper::kCapOptions[gLobbyFocus - 14]);
                }
            }
            if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp)) {
                if (gLobbyFocus == 7) {
                    if (gSelectedGame == 2) gLobbyFocus = 8 + std::max(0, std::min(2, gRmkRoomPlayerCount - 2));
                    else if (hasRulesRow) gLobbyFocus = 14 + RoomRulesHelper::capIndex(activeLobbyCapMultiplier());
                    else gLobbyFocus = 5;
                } else if (hasRulesRow && gLobbyFocus >= 14 && gLobbyFocus <= 18) {
                    gLobbyFocus = 11 + RoomRulesHelper::anteIndex(gCoinAnte);
                } else if (hasRulesRow && gLobbyFocus >= 11 && gLobbyFocus <= 13) {
                    gLobbyFocus = std::max(0, std::min(4, gMyCharId - 1));
                } else if (gLobbyFocus >= 8 && gLobbyFocus <= 10) {
                    gLobbyFocus = 5;
                } else if (gLobbyFocus == 5 || gLobbyFocus == 6) {
                    gLobbyFocus = std::max(0, std::min(4, gMyCharId - 1));
                }
            }
            if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) {
                if (gLobbyFocus <= 4) {
                    if (hasRulesRow && gLobbyFocus == 4) gLobbyFocus = 11 + RoomRulesHelper::anteIndex(gCoinAnte);
                    else if (gLobbyFocus >= 2) gLobbyFocus = 6;
                    else gLobbyFocus = 5;
                } else if (hasRulesRow && gLobbyFocus >= 11 && gLobbyFocus <= 13) {
                    gLobbyFocus = 14 + RoomRulesHelper::capIndex(activeLobbyCapMultiplier());
                } else if (hasRulesRow && gLobbyFocus >= 14 && gLobbyFocus <= 18) {
                    gLobbyFocus = 7;
                } else if (gLobbyFocus == 5 || gLobbyFocus == 6) {
                    gLobbyFocus = (gSelectedGame == 2) ? (8 + std::max(0, std::min(2, gRmkRoomPlayerCount - 2))) : 7;
                } else if (gLobbyFocus >= 8 && gLobbyFocus <= 10) {
                    gLobbyFocus = 7;
                }
            }
            if (kDown & HidNpadButton_Y) {
                openSwitchRoomCodeKeyboard();
            }
            if (kDown & HidNpadButton_X) {
                if (gWs.isConnected()) {
                    std::string leavePkt = "{\"kind\":\"leaveRoom\",\"roomCode\":\"" + MiniJson::esc(wireRoomCode()) +
                                           "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                           "\",\"senderCharId\":" + std::to_string(gMyCharId) + "}";
                    gWs.sendText(leavePkt);
                    HttDeductionNX::disconnectGdNetwork();
                    gWs.flushAndDisconnect(80);
                    gIsOnlineRoom = false;
                    gRoomPeers.clear();
                    rebuildLobbySeats();
                    gStatusBanner = "已退出在线房间，恢复单人+轻音AI模式";
                } else {
                    if (gRoomCode.empty()) {
                        openSwitchRoomCodeKeyboard();
                    }
                    if (gQqToken.empty()) {
                        gStatusBanner = "[锁定] 远程联机需先按 [ZR] 绑定登录 QQ 账号，未登录仅可面对面/AI！";
                        openSwitchQqBindFlow();
                    }
                    if (gQqToken.empty()) {
                        gStatusBanner = "[锁定] 请先完成 QQ 账号绑定后再使用远程联机！";
                    } else if (gRoomCode.empty()) {
                        gStatusBanner = "[注意] 请先按 [Y] 填写房间号后再连接！";
                    } else {
                        gIsOnlineRoom = true;
                        gRoomPeers.clear();
                        gRoomPeers.push_back({gMyPeerName, gMyCharId, gMyDisplayName});
                        rebuildLobbySeats();
                        gWs.connectToRelay("azusa.online", "443", "/ddz");
                        gStatusBanner = "正在连接跨平台服务器 azusa.online，房间号: " + gRoomCode + "...";
                    }
                }
            }
            if (kDown & HidNpadButton_A) {
                if (gLobbyFocus == 5) openSwitchRoomCodeKeyboard();
                else if (hasRulesRow && gLobbyFocus >= 11 && gLobbyFocus <= 13) {
                    selectLobbyAnte(RoomRulesHelper::kAnteOptions[gLobbyFocus - 11]);
                } else if (hasRulesRow && gLobbyFocus >= 14 && gLobbyFocus <= 18) {
                    selectLobbyCapMultiplier(RoomRulesHelper::kCapOptions[gLobbyFocus - 14]);
                } else if (gSelectedGame == 2 && gLobbyFocus >= 8 && gLobbyFocus <= 10) {
                    gRmkRoomPlayerCount = 2 + (gLobbyFocus - 8);
                    rebuildLobbySeats();
                    if (gIsOnlineRoom && gIsRoomAuthority) broadcastRoomRoster();
                } else if (gLobbyFocus == 6) {
                    if (gWs.isConnected()) {
                        std::string leavePkt = "{\"kind\":\"leaveRoom\",\"roomCode\":\"" + MiniJson::esc(wireRoomCode()) +
                                               "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                               "\",\"senderCharId\":" + std::to_string(gMyCharId) + "}";
                        gWs.sendText(leavePkt);
                        HttDeductionNX::disconnectGdNetwork();
                        gWs.flushAndDisconnect(80);
                        gIsOnlineRoom = false;
                        gRoomPeers.clear();
                        rebuildLobbySeats();
                        gStatusBanner = "已退出在线房间，恢复单人+轻音AI模式";
                    } else if (gQqToken.empty()) {
                        gStatusBanner = "[锁定] 远程联机需先按 [ZR] 绑定登录 QQ 账号，未登录仅可面对面/AI！";
                        openSwitchQqBindFlow();
                    } else {
                        if (gRoomCode.empty()) openSwitchRoomCodeKeyboard();
                        if (!gRoomCode.empty()) {
                            gIsOnlineRoom = true;
                            gRoomPeers.clear();
                            gRoomPeers.push_back({gMyPeerName, gMyCharId, gMyDisplayName});
                            rebuildLobbySeats();
                            gWs.connectToRelay("azusa.online", "443", "/ddz");
                            gStatusBanner = "正在连接跨平台服务器 azusa.online，房间号: " + gRoomCode + "...";
                        }
                    }
                } else {
                    if (gSelectedGame == 0) startNewDoudizhuRound();
                    else if (gSelectedGame == 1) startNewMahjongRound();
                    else startNewRmkRound();
                }
            }
            }
        } else if (gScreen == MODE_DDZ_TABLE) {
            auto& myHand = gDdzSeats[gDdzMySeat].hand;
            bool leftTable = false;
            if (kDown & HidNpadButton_Minus) {
                requestLeaveActiveGame(false);
                leftTable = true;
            } else if (kDown & HidNpadButton_Plus) {
                requestLeaveActiveGame(true);
                if (!gQuitConfirmOpen) running = false;
                leftTable = true;
            }
            if (!leftTable) {
            if (kDown & HidNpadButton_R) {
                gDdzShowCounter = !gDdzShowCounter;
            }
            uint32_t nowT = SDL_GetTicks();
            bool slideLeft = (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft)) || ((kHeld & (HidNpadButton_Left | HidNpadButton_StickLLeft)) && nowT - lastSlideTick > 110);
            bool slideRight = (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) || ((kHeld & (HidNpadButton_Right | HidNpadButton_StickLRight)) && nowT - lastSlideTick > 110);
            if (slideLeft && !myHand.empty()) {
                gDdzCursor = (gDdzCursor + (int)myHand.size() - 1) % (int)myHand.size();
                lastSlideTick = nowT;
            } else if (slideRight && !myHand.empty()) {
                gDdzCursor = (gDdzCursor + 1) % (int)myHand.size();
                lastSlideTick = nowT;
            }
            if (gDdzPhase == "bidding" && gDdzTurnSeat == gDdzMySeat) {
                if (kDown & HidNpadButton_B) handleDdzBid(gDdzMySeat, 0);
                if (kDown & HidNpadButton_Y) handleDdzBid(gDdzMySeat, 1);
                if (kDown & HidNpadButton_X) handleDdzBid(gDdzMySeat, 2);
                if (kDown & HidNpadButton_A) handleDdzBid(gDdzMySeat, 3);
            } else if (gDdzPhase == "playing" && gDdzTurnSeat == gDdzMySeat) {
                if (kDown & (HidNpadButton_Y | HidNpadButton_Up | HidNpadButton_Down)) {
                    if (gDdzCursor >= 0 && gDdzCursor < (int)myHand.size()) {
                        myHand[gDdzCursor].selected = !myHand[gDdzCursor].selected;
                        RmkSoundFX::playClick();
                    }
                }
                if (kDown & HidNpadButton_L) {
                    for (auto& c : myHand) c.selected = false;
                }
                if (kDown & HidNpadButton_X) {
                    selectDdzHintForMe();
                    RmkSoundFX::playClick();
                }
                if (kDown & HidNpadButton_B) {
                    bool anySel = false;
                    for (auto& c : myHand) if (c.selected) { c.selected = false; anySel = true; }
                    if (anySel) {
                        RmkSoundFX::playUndo();
                        gStatusBanner = "已取消选牌（再按 [B] 不出）";
                    } else {
                        handleDdzPass(gDdzMySeat);
                    }
                }
                if (kDown & HidNpadButton_A) {
                    std::vector<DdzCard> chosen;
                    for (const auto& c : myHand) if (c.selected) chosen.push_back(c);
                    if (chosen.empty() && gDdzCursor >= 0 && gDdzCursor < (int)myHand.size()) {
                        myHand[gDdzCursor].selected = true;
                        RmkSoundFX::playClick();
                        gStatusBanner = "已选该牌，再按 [A] 确认出牌，或按 [Y]/方向键多选";
                    } else {
                        DdzEvalHand ev = DdzEvaluator::evaluate(chosen);
                        bool freeLead = (gDdzLastPlaySeat == gDdzMySeat || gDdzLastPlaySeat == -1);
                        if (ev.category == "invalid") {
                            gStatusBanner = "[注意] 所选牌型不符合斗地主规则！";
                        } else if (!freeLead && !DdzEvaluator::canBeat(ev, gDdzLastValid)) {
                            gStatusBanner = "[注意] 所选牌型管不上上家的牌！";
                        } else {
                            if (gIsOnlineRoom && !gIsRoomAuthority) {
                                std::string arr = "[";
                                for (size_t i = 0; i < chosen.size(); ++i) { if (i > 0) arr += ","; arr += chosen[i].toJson(); }
                                arr += "]";
                                std::string pkt = "{\"kind\":\"playCardsAction\",\"roomCode\":\"" + MiniJson::esc(gRoomCode) +
                                                  "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                                  "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                                  ",\"playedCards\":" + arr + "}";
                                gWs.sendText(pkt);
                            } else {
                                executeDdzPlay(gDdzMySeat, ev);
                            }
                        }
                    }
                }
            } else if (gDdzPhase == "roundOver") {
                if (kDown & HidNpadButton_A) {
                    if (!gIsOnlineRoom || gIsRoomAuthority) {
                        gDdzRound++;
                        startNewDoudizhuRound();
                    } else {
                        gStatusBanner = "等待房主开启下一局...";
                    }
                } else if (kDown & HidNpadButton_B) {
                    forfeitAndLeaveCurrentGame(false);
                }
            }
            }
        } else if (gScreen == MODE_MJ_TABLE) {
            auto& myHand = gMjSeats[gMjMySeat].hand;
            bool leftTable = false;
            if (kDown & HidNpadButton_Minus) {
                requestLeaveActiveGame(false);
                leftTable = true;
            } else if (kDown & HidNpadButton_Plus) {
                requestLeaveActiveGame(true);
                if (!gQuitConfirmOpen) running = false;
                leftTable = true;
            }
            if (!leftTable) {
            if (kDown & HidNpadButton_L) {
                gMjShowTingPopup = !gMjShowTingPopup;
                RmkSoundFX::playClick();
            }
            uint32_t nowT = SDL_GetTicks();
            bool slideLeft = (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft)) || ((kHeld & (HidNpadButton_Left | HidNpadButton_StickLLeft)) && nowT - lastSlideTick > 110);
            bool slideRight = (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) || ((kHeld & (HidNpadButton_Right | HidNpadButton_StickLRight)) && nowT - lastSlideTick > 110);
            if (slideLeft && !myHand.empty()) {
                gMjCursor = (gMjCursor + (int)myHand.size() - 1) % (int)myHand.size();
                lastSlideTick = nowT;
            } else if (slideRight && !myHand.empty()) {
                gMjCursor = (gMjCursor + 1) % (int)myHand.size();
                lastSlideTick = nowT;
            }
            if (gMjPhase == "claimWindow" && gMjHasClaim) {
                bool wantHu = ((kDown & HidNpadButton_X) && gMjCanHu) || ((kDown & HidNpadButton_A) && gMjCanHu);
                bool wantPongKong = ((kDown & HidNpadButton_Y) && (gMjCanKong || gMjCanPong)) || ((kDown & HidNpadButton_A) && !gMjCanHu && (gMjCanKong || gMjCanPong));
                if (wantHu) {
                    if (gIsOnlineRoom && !gIsRoomAuthority) {
                        std::string pkt = "{\"kind\":\"claimAction\",\"roomCode\":\"MJ_" + MiniJson::esc(gRoomCode) +
                                          "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                          "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                          ",\"actionType\":\"hu\"}";
                        gWs.sendText(pkt);
                        gMjHasClaim = false;
                    } else {
                        gMjHasClaim = false;
                        executeMjWin(gMjMySeat, gMjClaimFromSeat, "接炮胡牌");
                    }
                } else if (wantPongKong) {
                    if (gIsOnlineRoom && !gIsRoomAuthority) {
                        std::string act = gMjCanKong ? "kong" : "pong";
                        std::string pkt = "{\"kind\":\"claimAction\",\"roomCode\":\"MJ_" + MiniJson::esc(gRoomCode) +
                                          "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                          "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                          ",\"actionType\":\"" + act + "\"}";
                        gWs.sendText(pkt);
                        gMjHasClaim = false;
                    } else {
                        if (gMjClaimFromSeat >= 0 && gMjClaimFromSeat < 4 && !gMjSeats[gMjClaimFromSeat].discards.empty()) {
                            gMjSeats[gMjClaimFromSeat].discards.pop_back();
                        }
                        int needRem = gMjCanKong ? 3 : 2;
                        int rem = 0;
                        for (auto it = myHand.begin(); it != myHand.end() && rem < needRem;) {
                            if (it->suit == gMjClaimTile.suit && it->rank == gMjClaimTile.rank) { it = myHand.erase(it); rem++; }
                            else ++it;
                        }
                        gMjSeats[gMjMySeat].melds.push_back({gMjClaimTile.id, gMjCanKong ? "明杠" : "碰", gMjClaimTile});
                        gMjHasClaim = false;
                        if (gMjCanKong) {
                            triggerMjClaimBanner(gMjMySeat, "明杠", gMjClaimTile);
                            drawMjTileForSeat(gMjMySeat);
                        } else {
                            triggerMjClaimBanner(gMjMySeat, "碰牌", gMjClaimTile);
                            gMjPhase = "playing";
                            gMjTurnSeat = gMjMySeat;
                            gMjCanSelfHuTurn = false;
                            gMjTurnStartTick = SDL_GetTicks();
                            gStatusBanner = "已碰 [" + gMjClaimTile.fullName() + "]！请选一张手牌按 [A] 确认打出";
                            broadcastMjState();
                        }
                    }
                } else if (kDown & HidNpadButton_B) {
                    if (gIsOnlineRoom && !gIsRoomAuthority) {
                        std::string pkt = "{\"kind\":\"claimAction\",\"roomCode\":\"MJ_" + MiniJson::esc(gRoomCode) +
                                          "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                          "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                          ",\"actionType\":\"pass\"}";
                        gWs.sendText(pkt);
                        gMjHasClaim = false;
                    } else {
                        gMjHasClaim = false;
                        drawMjTileForSeat((gMjClaimFromSeat + 1) % 4);
                    }
                }
            } else if (gMjPhase == "playing" && gMjTurnSeat == gMjMySeat) {
                if (kDown & (HidNpadButton_Y | HidNpadButton_Up | HidNpadButton_Down)) {
                    gMjSelectedIdx = (gMjSelectedIdx == gMjCursor) ? -1 : gMjCursor;
                    RmkSoundFX::playClick();
                }
                if (kDown & HidNpadButton_R) {
                    auto selfKongs = MjEvaluator::selfKongOptions(myHand, gMjSeats[gMjMySeat].melds);
                    if (!selfKongs.empty()) {
                        if (gIsOnlineRoom && !gIsRoomAuthority) {
                            std::string pkt = "{\"kind\":\"selfAction\",\"roomCode\":\"MJ_" + MiniJson::esc(gRoomCode) +
                                              "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                              "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                              ",\"actionType\":\"selfKong\"}";
                            gWs.sendText(pkt);
                        } else {
                            executeMjSelfKong(gMjMySeat, selfKongs.front());
                        }
                    }
                }
                if (kDown & HidNpadButton_B) {
                    if (gMjSelectedIdx >= 0) {
                        gMjSelectedIdx = -1;
                        RmkSoundFX::playUndo();
                    } else if (gMjShowTingPopup) {
                        gMjShowTingPopup = false;
                        RmkSoundFX::playUndo();
                    } else {
                        gStatusBanner = "如需退出房间请按 [-] 键";
                    }
                }
                if (kDown & HidNpadButton_A) {
                    int idx = (gMjSelectedIdx >= 0 && gMjSelectedIdx < (int)myHand.size()) ? gMjSelectedIdx : gMjCursor;
                    if (idx >= 0 && idx < (int)myHand.size()) {
                        std::string tid = myHand[idx].id;
                        RmkSoundFX::playSnap();
                        if (gIsOnlineRoom && !gIsRoomAuthority) {
                            std::string pkt = "{\"kind\":\"discardAction\",\"roomCode\":\"MJ_" + MiniJson::esc(gRoomCode) +
                                              "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                              "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                              ",\"tileId\":\"" + MiniJson::esc(tid) + "\"}";
                            gWs.sendText(pkt);
                            gMjSelectedIdx = -1;
                        } else {
                            executeMjDiscard(gMjMySeat, tid);
                        }
                    }
                }
                if (kDown & HidNpadButton_X) {
                    if (gMjCanSelfHuTurn && MjEvaluator::canHu(myHand, (int)gMjSeats[gMjMySeat].melds.size())) {
                        if (gIsOnlineRoom && !gIsRoomAuthority) {
                            std::string pkt = "{\"kind\":\"selfAction\",\"roomCode\":\"MJ_" + MiniJson::esc(gRoomCode) +
                                              "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) +
                                              "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                              ",\"actionType\":\"selfHu\"}";
                            gWs.sendText(pkt);
                        } else {
                            executeMjWin(gMjMySeat, -1, "自摸胡牌");
                        }
                    } else if (!myHand.empty()) {
                        // 智能提示：挑选最孤立的非红中牌高亮
                        int bestIdx = (int)myHand.size() - 1;
                        int bestIso = 999;
                        for (int i = 0; i < (int)myHand.size(); ++i) {
                            if (myHand[i].isLaizi()) continue;
                            int score = 0;
                            for (int j = 0; j < (int)myHand.size(); ++j) {
                                if (i == j || myHand[j].suit != myHand[i].suit) continue;
                                int diff = std::abs(myHand[j].rank - myHand[i].rank);
                                if (diff == 0) score += 3;
                                else if (diff == 1 && myHand[i].suit != "H") score += 2;
                                else if (diff == 2 && myHand[i].suit != "H") score += 1;
                            }
                            if (score < bestIso) { bestIso = score; bestIdx = i; }
                        }
                        gMjCursor = bestIdx;
                        gMjSelectedIdx = bestIdx;
                        RmkSoundFX::playClick();
                        gStatusBanner = "提示：建议打出 [" + myHand[bestIdx].fullName() + "]，按 [A] 确认出牌";
                    }
                }
            } else if (gMjPhase == "roundOver") {
                if (kDown & HidNpadButton_A) {
                    if (!gIsOnlineRoom || gIsRoomAuthority) {
                        gMjRound++;
                        startNewMahjongRound();
                    } else {
                        gStatusBanner = "等待房主开启下一局...";
                    }
                } else if (kDown & HidNpadButton_B) {
                    forfeitAndLeaveCurrentGame(false);
                }
            }
            }
        } else if (gScreen == MODE_RMK_TABLE) {
            bool leftTable = false;
            if (kDown & HidNpadButton_Minus) {
                requestLeaveActiveGame(false);
                leftTable = true;
            } else if (kDown & HidNpadButton_Plus) {
                requestLeaveActiveGame(true);
                if (!gQuitConfirmOpen) running = false;
                leftTable = true;
            }
            if (!leftTable) {
            if (kDown & HidNpadButton_ZL) {
                organizeRmkRack(true);  // [ZL] = 789 同色顺子理牌
            }
            if (kDown & HidNpadButton_ZR) {
                organizeRmkRack(false); // [ZR] = 777 同数群组理牌
            }
            if (gRmkRackSlots.empty()) syncRmkRackFromHand(false);
            int totalSlots = std::max(20, (int)gRmkRackSlots.size());
            int cols = std::max(10, gRmkRackCols);
            uint32_t nowT = SDL_GetTicks();
            bool slideL = (kDown & (HidNpadButton_Left | HidNpadButton_StickLLeft)) || ((kHeld & (HidNpadButton_Left | HidNpadButton_StickLLeft)) && nowT - lastSlideTick > 110);
            bool slideR = (kDown & (HidNpadButton_Right | HidNpadButton_StickLRight)) || ((kHeld & (HidNpadButton_Right | HidNpadButton_StickLRight)) && nowT - lastSlideTick > 110);
            bool slideU = (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp));
            bool slideD = (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown));
            if (slideL) { gRmkCursor = (gRmkCursor + totalSlots - 1) % totalSlots; lastSlideTick = nowT; }
            if (slideR) { gRmkCursor = (gRmkCursor + 1) % totalSlots; lastSlideTick = nowT; }
            if (slideU || slideD) { gRmkCursor = (gRmkCursor + cols) % totalSlots; }

            if (gRmkPhase == "roundOver" && (kDown & HidNpadButton_A)) {
                if (!gIsOnlineRoom || gIsRoomAuthority) {
                    gRmkRound++;
                    startNewRmkRound();
                } else {
                    gStatusBanner = "等待房主开启下一局...";
                }
            } else if (gRmkPhase == "playing" && gRmkTurnSeat == gRmkMySeat && !gRmkDrawAnimActive) {
                if (kDown & HidNpadButton_A && gRmkCursor >= 0 && gRmkCursor < (int)gRmkRackSlots.size()) {
                    if (!gRmkRackSlots[gRmkCursor].id.empty()) {
                        gRmkRackSlots[gRmkCursor].selected = !gRmkRackSlots[gRmkCursor].selected;
                        syncRmkHandFromRackSlots();
                    } else if (gRmkLiftedSlot >= 0) {
                        moveRmkRackSlot(gRmkLiftedSlot, gRmkCursor);
                    }
                }
                if (kDown & HidNpadButton_L) {
                    selectRmkHintForMe();
                }
                if (kDown & HidNpadButton_R) {
                    resetRmkWorkspace();
                    gStatusBanner = "已复原牌架与桌面";
                }
                if (kDown & HidNpadButton_Y) {
                    ensureRmkWorkspaceStarted();
                    std::vector<RmkTile> picked;
                    std::set<std::string> selIds;
                    for (const auto& t : gRmkWorkHand) if (t.selected) { picked.push_back(t); selIds.insert(t.id); }
                    if (picked.empty()) {
                        gStatusBanner = "[注意] 请先用摇杆+[A]键在牌架选牌后再按 [Y] 放上桌面！";
                    } else if (RmkEvaluator::evaluateMeld(picked) >= 0) {
                        auto orderedPicked = RmkEvaluator::sortMeldForDisplay(picked);
                        for (const auto& pt : orderedPicked) gRmkHighlightedIds.insert(pt.id);
                        gRmkWorkHand.erase(std::remove_if(gRmkWorkHand.begin(), gRmkWorkHand.end(), [](const RmkTile& t){ return t.selected; }), gRmkWorkHand.end());
                        for (auto& sl : gRmkRackSlots) if (sl.selected) sl = RmkTile{};
                        gRmkWorkMelds.push_back({"m_" + std::to_string(SDL_GetTicks()), orderedPicked});
                        gRmkLiftedSlot = -1;
                        gStatusBanner = "已放上桌面成组！按 [X] 确认出牌，按 [R] 复原";
                    } else {
                        bool mergedToTable = false;
                        if (gRmkSeats[gRmkMySeat].hasBrokenIce) {
                            for (size_t i = 0; i < gRmkWorkMelds.size(); ++i) {
                                auto comb = gRmkWorkMelds[i].tiles;
                                comb.insert(comb.end(), picked.begin(), picked.end());
                                if (RmkEvaluator::evaluateMeld(comb) >= 0) {
                                    gRmkWorkMelds[i].tiles = RmkEvaluator::sortMeldForDisplay(comb);
                                    for (const auto& pt : picked) gRmkHighlightedIds.insert(pt.id);
                                    gRmkWorkHand.erase(std::remove_if(gRmkWorkHand.begin(), gRmkWorkHand.end(), [&](const RmkTile& t){ return selIds.count(t.id) > 0; }), gRmkWorkHand.end());
                                    for (auto& sl : gRmkRackSlots) if (!sl.id.empty() && selIds.count(sl.id)) sl = RmkTile{};
                                    gRmkLiftedSlot = -1;
                                    mergedToTable = true;
                                    gStatusBanner = "已自动并入桌面牌组！按 [X] 确认出牌，按 [R] 复原";
                                    break;
                                }
                            }
                        }
                        if (!mergedToTable) {
                            gStatusBanner = "[注意] 所选牌需满>=3张成组，或触屏直接拖到桌面目标牌组上合并！";
                        }
                    }
                }
                if (kDown & HidNpadButton_B) {
                    startRmkPlayerDrawAnimation();
                }
                if (kDown & HidNpadButton_X && hasRmkUncommittedChanges()) {
                    std::set<std::string> remIds;
                    for (const auto& t : gRmkWorkHand) remIds.insert(t.id);
                    std::set<std::string> playedIds;
                    for (const auto& t : gRmkSnapHand) if (!remIds.count(t.id)) playedIds.insert(t.id);
                    bool allOk = !playedIds.empty();
                    for (const auto& m : gRmkWorkMelds) if (RmkEvaluator::evaluateMeld(m.tiles) < 0) allOk = false;
                    if (!gRmkSeats[gRmkMySeat].hasBrokenIce) {
                        int icePts = 0;
                        for (size_t i = gRmkSnapMelds.size(); i < gRmkWorkMelds.size(); ++i) {
                            int p = RmkEvaluator::evaluateMeld(gRmkWorkMelds[i].tiles);
                            if (p > 0) icePts += p;
                        }
                        if (icePts < 30) { allOk = false; gStatusBanner = "[注意] 破冰总分需 >=30 分！(当前 " + std::to_string(icePts) + " 分)"; }
                    }
                    if (allOk) {
                        if (gIsOnlineRoom && !gIsRoomAuthority) {
                            std::string mArr = "[";
                            for (size_t i = 0; i < gRmkWorkMelds.size(); ++i) { if (i > 0) mArr += ","; mArr += gRmkWorkMelds[i].toJson(); }
                            mArr += "]";
                            std::string pArr = "[";
                            bool first = true;
                            for (const auto& pid : playedIds) { if (!first) pArr += ","; first = false; pArr += "\"" + MiniJson::esc(pid) + "\""; }
                            pArr += "]";
                            gWs.sendText("{\"kind\":\"commitTurnAction\",\"roomCode\":\"RMK_" + MiniJson::esc(gRoomCode) +
                                         "\",\"senderPeerName\":\"" + MiniJson::esc(gMyPeerName) + "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                                         ",\"tableMelds\":" + mArr + ",\"committedHandIds\":" + pArr + "}");
                            gRmkEditing = false;
                        } else {
                            executeRmkCommit(gRmkMySeat, gRmkWorkMelds, playedIds);
                        }
                    }
                }
            }
            }
        }

        // Render Frame with High-Res K-ON! Velvet & Star Background
        SDL_Color bg = (gSelectedGame == 0) ? COL_BG_DDZ : COL_BG_MJ;
        SDL_SetRenderDrawColor(gRenderer, bg.r, bg.g, bg.b, 255);
        SDL_RenderClear(gRenderer);

        if (gScreen == MODE_GD_DEDUCTION) {
            HttDeductionNX::render();
        } else if (gScreen == MODE_HTT_SUITE) {
            HttSwitchSuite::render();
        } else {
            drawImage((gScreen == MODE_LOBBY) ? "romfs:/cards/ui_bg_lobby.jpg" : "romfs:/cards/ui_bg_table.jpg", 0, 0, SCREEN_W, SCREEN_H);

            renderTopBar();
            if (gScreen == MODE_LOBBY) renderLobbyScreen();
            else if (gScreen == MODE_DDZ_TABLE) renderDoudizhuTable();
            else if (gScreen == MODE_MJ_TABLE) renderMahjongTable();
            else if (gScreen == MODE_RMK_TABLE) renderRummikubTable();
            renderQuitConfirmModal();
        }

        SDL_RenderPresent(gRenderer);
    }

    if (isActiveMultiHumanMatch()) {
        forfeitAndLeaveCurrentGame(true);
    }
    HttDeductionNX::disconnectGdNetwork();
    HttGdRender::destroyResources();
    gWs.flushAndDisconnect(80);
    clearMainTextCache();
    RmkSoundFX::shutdownAudio();
    for (auto& kv : gTexCache) if (kv.second) SDL_DestroyTexture(kv.second);
    if (gFontSmall) TTF_CloseFont(gFontSmall);
    if (gFontMed)   TTF_CloseFont(gFontMed);
    if (gFontLarge) TTF_CloseFont(gFontLarge);
    if (gFontHuge)  TTF_CloseFont(gFontHuge);
    SDL_DestroyRenderer(gRenderer);
    SDL_DestroyWindow(gWindow);
    TTF_Quit();
    IMG_Quit();
    SDL_Quit();
    plExit();
    socketExit();
    romfsExit();
    return 0;
}
