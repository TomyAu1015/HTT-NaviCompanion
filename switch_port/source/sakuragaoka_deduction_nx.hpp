#pragma once
// ============================================================================
// 放课后茶会伴侣 · 樱丘大推理 (Nintendo Switch Native SDL2 2D Cross-Play Engine)
// 共用新加坡 VPS (wss://azusa.online/ddz) convoy_GD_<room> 协议，与 iOS/Android/iOS6 同房联机
// 注意：严禁使用 Emoji 字符，避免 Switch 中文字库出现 '☒' 缺字框！
// ============================================================================

#include <switch.h>
#include <SDL2/SDL.h>
#include <string>
#include <vector>
#include <map>
#include <cmath>
#include <algorithm>

namespace HttDeductionNX {

struct GdRoomZone {
    const char* id;
    const char* name;
    float x1, z1, x2, z2;
    SDL_Color col;
};

static const GdRoomZone kGdRooms[] = {
    {"prep",      "器材准备室",     -40, -30, -16, -12, {118, 86, 56, 255}},
    {"music",     "轻音部音乐室",   -14, -30,  14, -12, {146, 102, 62, 255}},
    {"rooftop",   "樱丘天台花园",    16, -30,  40, -12, {104, 115, 132, 255}},
    {"elec",      "社团配电室",     -40, -10, -16,   8, {72, 82, 98, 255}},
    {"hall",      "三楼中央大厅",   -14, -10,  14,   8, {98, 106, 120, 255}},
    {"stage",     "大讲堂Live舞台",  16, -10,  40,   8, {114, 68, 54, 255}},
    {"library",   "二楼古典图书室", -40,  10, -16,  28, {110, 76, 50, 255}},
    {"courtyard", "樱花中庭花园",   -14,  10,  14,  28, {66, 114, 70, 255}},
    {"cafeteria", "学生食堂小卖部",  16,  10,  40,  28, {138, 108, 74, 255}}
};
static const int kGdRoomCount = 9;

struct GdWall { float x1, z1, x2, z2; };
static const GdWall kGdWalls[] = {
    {-41,-31,41,-30}, {-41,28,41,29}, {-41,-31,-40,29}, {40,-31,41,29},
    {-16,-30,-14,-23}, {-16,-18,-14,-3.2f}, {-16,2.2f,-14,16.5f}, {-16,21.5f,-14,28},
    {14,-30,16,-23},   {14,-18,16,-3.2f},   {14,2.2f,16,16.5f},   {14,21.5f,16,28},
    {-40,-12,-30.5f,-10}, {-25.5f,-12,-3.2f,-10}, {3.2f,-12,25.5f,-10}, {30.5f,-12,40,-10},
    {-40,8,-30.5f,10},    {-25.5f,8,-3.2f,10},    {3.2f,8,25.5f,10},    {30.5f,8,40,10},
    {-3.2f,-22.2f,3.2f,-19.2f}, {4.0f,-29.2f,8.8f,-25.6f}, {-9.2f,-29.0f,-4.8f,-25.8f},
    {-35,14,-33,24}, {-26,14,-24,24}, {-2.4f,16.8f,2.4f,21.2f}
};
static const int kGdWallCount = (int)(sizeof(kGdWalls) / sizeof(kGdWalls[0]));

struct GdTaskNode { const char* id; const char* name; float x, z; bool done; };
static GdTaskNode sMyTasks[4] = {
    {"tea",    "冲泡大吉岭红茶", -3.6f, -20.6f, false},
    {"guitar", "给吉太六弦调音", 11.2f, -16.0f, false},
    {"power",  "配电室巡检合闸", -37.2f, -1.0f, false},
    {"bread",  "抢购食堂炒面面包", 36.0f, 13.5f, false}
};

struct GdPeer {
    std::string id;
    std::string name;
    std::string charKey;
    std::string role;
    float x = 0.0f;
    float z = -16.5f;
    bool alive = true;
};

struct GdBody {
    std::string id;
    std::string name;
    float x = 0.0f;
    float z = 0.0f;
};

static std::string sMyPid = "";
static std::string sGdRoom = "104";
static std::string sPhase = "lobby"; // lobby | playing | meeting | ended
static std::string sMyRole = "crew_member";
static std::string sBanner = "按 [Y] 输入房号 · 按 [X] 连接新加坡联机房 · 按 [A] 立即开始/互动";
static std::string sWinTitle = "";
static int sTaskDone = 0;
static int sTaskTotal = 16;
static float sMyX = 0.0f;
static float sMyZ = -16.5f;
static bool sMyAlive = true;
static float sKillCd = 15.0f;
static bool sShowFullMap = false;
static int sVoteCursor = 0;
static bool sHasVoted = false;
static uint32_t sLastTick = 0;
static uint32_t sLastPosSend = 0;
static std::map<std::string, GdPeer> sPeers;
static std::vector<GdBody> sBodies;

static std::string charIdToKey(int cid) {
    switch (cid) {
        case 2: return "mio";
        case 3: return "ritsu";
        case 4: return "mugi";
        case 5: return "azusa";
        default: return "yui";
    }
}

static std::string roleDisplayName(const std::string& r) {
    if (r == "duck_sawako")     return "狂野顾问·佐和子 (坏人刺客)";
    if (r == "duck_morph")      return "轻音怪盗 (变形鸭·坏人)";
    if (r == "sheriff_mio")     return "风纪警长·澪 (误砍好人自爆)";
    if (r == "canadian_nodoka") return "学生会长·和 (被刀自动报警)";
    if (r == "detective_yui")   return "天然侦探·唯 (广域视野)";
    if (r == "tea_mugi")        return "茶点大小姐·紬 (红茶护盾)";
    if (r == "dodo_ui")         return "呆呆鸟·小忧 (被投出局独赢)";
    if (r == "pelican_cosplay") return "玩偶换装师 (中立独赢)";
    return "轻音部员 (好人阵营)";
}

static bool isBadRole(const std::string& r) {
    return r == "duck_sawako" || r == "duck_morph";
}

static std::string wireRoom() {
    return "convoy_GD_" + (sGdRoom.empty() ? std::string("104") : sGdRoom);
}

static void ensureInit() {
    if (sMyPid.empty()) {
        sMyPid = "nx_" + std::to_string((SDL_GetTicks() % 89999) + 10000);
        if (!gRoomCode.empty()) sGdRoom = gRoomCode;
    }
}

static bool hitWall(float nx, float nz) {
    const float rad = 0.65f;
    for (int i = 0; i < kGdWallCount; ++i) {
        const auto& w = kGdWalls[i];
        if (nx + rad > w.x1 && nx - rad < w.x2 && nz + rad > w.z1 && nz - rad < w.z2) return true;
    }
    return (nx < -39.3f || nx > 39.3f || nz < -29.3f || nz > 27.3f);
}

static void sendGdPacket(const std::string& kind, const std::string& extraJsonFields) {
    if (!gWs.isConnected()) return;
    std::string pkt = "{\"kind\":\"" + kind +
                      "\",\"roomCode\":\"" + MiniJson::esc(wireRoom()) +
                      "\",\"senderPeerName\":\"" + MiniJson::esc(gMyDisplayName) +
                      "\",\"senderCharId\":" + std::to_string(gMyCharId) +
                      ",\"pid\":\"" + MiniJson::esc(sMyPid) + "\"";
    if (!extraJsonFields.empty()) pkt += "," + extraJsonFields;
    pkt += "}";
    gWs.sendText(pkt);
}

static void connectSingaporeRoom() {
    ensureInit();
    if (!gWs.isConnected()) {
        gWs.connect("wss://azusa.online/ddz");
    }
    sendGdPacket("gd_hello", "\"name\":\"" + MiniJson::esc(gMyDisplayName) + "\",\"charKey\":\"" + charIdToKey(gMyCharId) + "\",\"plat\":\"switch\"");
    sBanner = "已接入新加坡节点 · 樱丘推理房间 #" + sGdRoom + " (等待房主开局或按 [A] 请求开局)";
}

static void onWsPacket(const std::string& raw, const std::string& kind) {
    ensureInit();
    std::string pid = MiniJson::getStr(raw, "pid");
    if (kind == "gd_hello" && !pid.empty() && pid != sMyPid) {
        auto& p = sPeers[pid];
        p.id = pid;
        p.name = MiniJson::getStr(raw, "name", "部员");
        p.charKey = MiniJson::getStr(raw, "charKey", "yui");
        sBanner = "跨平台部员 [" + p.name + "] 加入了樱丘推理房 #" + sGdRoom;
    } else if (kind == "gd_pos" && !pid.empty() && pid != sMyPid) {
        auto it = sPeers.find(pid);
        if (it != sPeers.end()) {
            it->second.x = (float)MiniJson::getDouble(raw, "x", it->second.x);
            it->second.z = (float)MiniJson::getDouble(raw, "z", it->second.z);
        }
    } else if (kind == "gd_room_sync") {
        std::string oldPhase = sPhase;
        sPhase = MiniJson::getStr(raw, "phase", sPhase);
        sTaskDone = MiniJson::getInt(raw, "taskDone", sTaskDone);
        sTaskTotal = std::max(1, MiniJson::getInt(raw, "taskTotal", sTaskTotal));

        auto pArr = MiniJson::extractObjectsArray(raw, "players");
        if (!pArr.empty()) {
            sPeers.clear();
            for (const auto& po : pArr) {
                std::string id = MiniJson::getStr(po, "id");
                if (id.empty()) continue;
                bool al = (po.find("\"alive\":false") == std::string::npos);
                std::string rl = MiniJson::getStr(po, "role", "crew_member");
                float px = (float)MiniJson::getDouble(po, "x", 0.0);
                float pz = (float)MiniJson::getDouble(po, "z", -16.5);
                if (id == sMyPid) {
                    sMyAlive = al;
                    sMyRole = rl;
                    if (oldPhase != sPhase) { sMyX = px; sMyZ = pz; }
                } else {
                    GdPeer gp;
                    gp.id = id;
                    gp.name = MiniJson::getStr(po, "name", "部员");
                    gp.charKey = MiniJson::getStr(po, "charKey", "yui");
                    gp.role = rl;
                    gp.x = px;
                    gp.z = pz;
                    gp.alive = al;
                    sPeers[id] = gp;
                }
            }
        }
        sBodies.clear();
        auto bArr = MiniJson::extractObjectsArray(raw, "bodies");
        for (const auto& bo : bArr) {
            sBodies.push_back({MiniJson::getStr(bo, "id"), MiniJson::getStr(bo, "name", "部员"),
                               (float)MiniJson::getDouble(bo, "x", 0.0), (float)MiniJson::getDouble(bo, "z", 0.0)});
        }
        if (oldPhase != "playing" && sPhase == "playing") {
            if (oldPhase == "lobby") {
                for (int i = 0; i < 4; ++i) sMyTasks[i].done = false;
            }
            sKillCd = 16.0f;
            sBanner = "你的本局秘密身份: " + roleDisplayName(sMyRole);
        } else if (sPhase == "meeting" && oldPhase != "meeting") {
            sHasVoted = false;
            sVoteCursor = 0;
            sBanner = "紧急茶会投票中！[上下] 选择对象，[A] 确认投票，[X] 弃票跳过";
        } else if (sPhase == "ended") {
            sWinTitle = "对局结束！按 [A] 返回大厅准备下一局";
        }
    }
}

static void updateAndHandleInput(u64 kDown, u64 kHeld, const HidAnalogStickState& stickL, bool& outExit) {
    ensureInit();
    uint32_t now = SDL_GetTicks();
    float dt = (sLastTick == 0) ? 0.016f : std::min(0.08f, (now - sLastTick) / 1000.0f);
    sLastTick = now;

    if (kDown & HidNpadButton_Minus) {
        sendGdPacket("leaveRoom", "");
        outExit = true;
        return;
    }
    if (kDown & HidNpadButton_L) {
        sShowFullMap = !sShowFullMap;
    }

    if (sPhase == "lobby") {
        if (kDown & HidNpadButton_Y) {
            std::string inp = showSwkbd("输入樱丘大推理联机房号 (如 104)", sGdRoom, 12);
            if (!inp.empty()) sGdRoom = inp;
        }
        if (kDown & HidNpadButton_X) {
            connectSingaporeRoom();
        }
        if (kDown & HidNpadButton_A) {
            if (!gWs.isConnected()) connectSingaporeRoom();
            sendGdPacket("gd_action", "\"sub\":\"start_game\"");
            sBanner = "已发送开局指令！(若单机体验请用手机/房主端带AI开局同房，或等待房主同步)";
        }
        return;
    }

    if (sPhase == "ended") {
        if (kDown & HidNpadButton_A) {
            sPhase = "lobby";
        }
        return;
    }

    if (sPhase == "meeting") {
        int totalOpts = (int)sPeers.size() + 1;
        if (kDown & (HidNpadButton_Up | HidNpadButton_StickLUp)) sVoteCursor = (sVoteCursor + totalOpts - 1) % totalOpts;
        if (kDown & (HidNpadButton_Down | HidNpadButton_StickLDown)) sVoteCursor = (sVoteCursor + 1) % totalOpts;
        if (!sHasVoted && sMyAlive) {
            if (kDown & HidNpadButton_X) {
                sHasVoted = true;
                sendGdPacket("gd_action", "\"sub\":\"vote\",\"targetId\":\"skip\"");
                sBanner = "已选择弃票跳过，等待其他部员投票...";
            } else if (kDown & HidNpadButton_A) {
                sHasVoted = true;
                std::string tid = "skip";
                if (sVoteCursor < (int)sPeers.size()) {
                    auto it = sPeers.begin();
                    std::advance(it, sVoteCursor);
                    tid = it->first;
                }
                sendGdPacket("gd_action", "\"sub\":\"vote\",\"targetId\":\"" + MiniJson::esc(tid) + "\"");
                sBanner = "投票已提交，等待茶会唱票结算...";
            }
        }
        return;
    }

    // Playing phase: Joy-Con Analog Stick + D-Pad Movement
    sKillCd = std::max(0.0f, sKillCd - dt);
    float vx = 0.0f, vz = 0.0f;
    if (std::abs(stickL.x) > 4500) vx = stickL.x / 32767.0f;
    if (std::abs(stickL.y) > 4500) vz = -stickL.y / 32767.0f;
    if (kHeld & HidNpadButton_Left)  vx = -1.0f;
    if (kHeld & HidNpadButton_Right) vx =  1.0f;
    if (kHeld & HidNpadButton_Up)    vz = -1.0f;
    if (kHeld & HidNpadButton_Down)  vz =  1.0f;

    float len = std::sqrt(vx * vx + vz * vz);
    if (len > 0.05f) {
        if (len > 1.0f) { vx /= len; vz /= len; }
        float spd = sMyAlive ? 6.2f : 8.0f;
        float nx = sMyX + vx * spd * dt;
        float nz = sMyZ + vz * spd * dt;
        if (!sMyAlive || !hitWall(nx, sMyZ)) sMyX = nx;
        if (!sMyAlive || !hitWall(sMyX, nz)) sMyZ = nz;
    }

    if (gWs.isConnected() && now - sLastPosSend > 95) {
        sLastPosSend = now;
        char buf[160];
        std::snprintf(buf, sizeof(buf), "\"x\":%.2f,\"z\":%.2f,\"vx\":%.1f,\"vz\":%.1f,\"dir\":%d",
                      sMyX, sMyZ, vx, vz, (vx < 0 ? -1 : 1));
        sendGdPacket("gd_pos", buf);
    }

    // [A] Interact / Complete Nearby Club Task
    if (kDown & HidNpadButton_A) {
        for (int i = 0; i < 4; ++i) {
            float dx = sMyTasks[i].x - sMyX, dz = sMyTasks[i].z - sMyZ;
            if (!sMyTasks[i].done && (dx * dx + dz * dz < 9.5f)) {
                sMyTasks[i].done = true;
                sendGdPacket("gd_action", std::string("\"sub\":\"task_done\",\"taskId\":\"") + sMyTasks[i].id + "\"");
                sBanner = "已完成社团任务: " + std::string(sMyTasks[i].name);
                break;
            }
        }
    }
    // [X] Report Nearby Fainted Body
    if ((kDown & HidNpadButton_X) && sMyAlive) {
        for (const auto& b : sBodies) {
            float dx = b.x - sMyX, dz = b.z - sMyZ;
            if (dx * dx + dz * dz < 13.0f) {
                sendGdPacket("gd_action", "\"sub\":\"report\",\"reason\":\"Switch部员报告了倒地现场！\"");
                break;
            }
        }
    }
    // [Y] Emergency Meeting Bell at Music Room Tea Table
    if ((kDown & HidNpadButton_Y) && sMyAlive) {
        float dx = 0.0f - sMyX, dz = -18.2f - sMyZ;
        if (dx * dx + dz * dz < 14.0f) {
            sendGdPacket("gd_action", "\"sub\":\"report\",\"reason\":\"在音乐室敲响了紧急茶会警铃！\"");
        }
    }
    // [R] Attack / Sheriff Strike
    if ((kDown & HidNpadButton_R) && sMyAlive && sKillCd <= 0.0f && (isBadRole(sMyRole) || sMyRole == "sheriff_mio")) {
        for (const auto& kv : sPeers) {
            if (!kv.second.alive) continue;
            float dx = kv.second.x - sMyX, dz = kv.second.z - sMyZ;
            if (dx * dx + dz * dz < 11.5f) {
                sKillCd = 22.0f;
                bool sh = (sMyRole == "sheriff_mio");
                sendGdPacket("gd_action", "\"sub\":\"kill\",\"targetId\":\"" + MiniJson::esc(kv.first) + "\",\"isSheriff\":" + (sh ? "true" : "false"));
                break;
            }
        }
    }
}

static void render() {
    ensureInit();
    SDL_SetRenderDrawColor(gRenderer, 20, 25, 36, 255);
    SDL_RenderClear(gRenderer);

    // 2D Top-Down Camera Viewport
    float scale = sShowFullMap ? 10.5f : 21.0f;
    float camX = sShowFullMap ? 0.0f : sMyX;
    float camZ = sShowFullMap ? -1.0f : sMyZ;

    auto toSX = [&](float wx) { return (int)(640.0f + (wx - camX) * scale); };
    auto toSZ = [&](float wz) { return (int)(370.0f + (wz - camZ) * scale); };

    // Draw 9 Campus Rooms
    for (int i = 0; i < kGdRoomCount; ++i) {
        const auto& r = kGdRooms[i];
        int rx = toSX(r.x1), rz = toSZ(r.z1);
        int rw = (int)((r.x2 - r.x1) * scale), rh = (int)((r.z2 - r.z1) * scale);
        SDL_Rect rc = {rx, rz, rw, rh};
        SDL_SetRenderDrawColor(gRenderer, r.col.r, r.col.g, r.col.b, 255);
        SDL_RenderFillRect(gRenderer, &rc);
        drawText(gFontSmall, r.name, rx + rw / 2, rz + rh / 2 - 8, {230, 235, 245, 190}, true, false);
    }

    // Draw Walls
    SDL_SetRenderDrawColor(gRenderer, 208, 198, 182, 255);
    for (int i = 0; i < kGdWallCount; ++i) {
        const auto& w = kGdWalls[i];
        SDL_Rect wc = {toSX(w.x1), toSZ(w.z1), std::max(2, (int)((w.x2 - w.x1) * scale)), std::max(2, (int)((w.z2 - w.z1) * scale))};
        SDL_RenderFillRect(gRenderer, &wc);
    }

    // Draw Task Nodes
    for (int i = 0; i < 4; ++i) {
        if (sMyTasks[i].done) continue;
        drawRoundedRectFill(toSX(sMyTasks[i].x) - 8, toSZ(sMyTasks[i].z) - 8, 16, 16, 8, {250, 204, 21, 255});
    }

    // Draw Bodies
    for (const auto& b : sBodies) {
        drawRoundedRectFill(toSX(b.x) - 12, toSZ(b.z) - 8, 24, 16, 6, {239, 68, 68, 255});
        drawText(gFontSmall, "倒地:" + b.name, toSX(b.x), toSZ(b.z) - 24, {255, 180, 180, 255}, true, false);
    }

    // Draw Remote Peers
    for (const auto& kv : sPeers) {
        const auto& p = kv.second;
        if (!p.alive && sMyAlive && sPhase == "playing") continue;
        int px = toSX(p.x), pz = toSZ(p.z);
        drawRoundedRectFill(px - 13, pz - 13, 26, 26, 13, p.alive ? SDL_Color{56, 189, 248, 255} : SDL_Color{120, 130, 145, 160});
        drawText(gFontSmall, p.name, px, pz - 28, {255, 255, 255, 255}, true, false);
    }

    // Draw Self
    int mx = toSX(sMyX), mz = toSZ(sMyZ);
    drawRoundedRectFill(mx - 14, mz - 14, 28, 28, 14, {250, 204, 21, 255});
    drawText(gFontSmall, gMyDisplayName + " [我]", mx, mz - 30, {250, 204, 21, 255}, true, false);

    // Top HUD
    drawRoundedRectFill(18, 12, 1244, 52, 12, {15, 23, 42, 235});
    drawRoundedRectOutline(18, 12, 1244, 52, 12, {250, 204, 21, 255}, 2);
    int pct = (sTaskDone * 100) / std::max(1, sTaskTotal);
    drawText(gFontMed, "樱丘大推理 #" + sGdRoom + " | 任务进度: " + std::to_string(pct) + "% | 身份: " + roleDisplayName(sMyRole), 34, 24, {250, 204, 21, 255});
    drawText(gFontSmall, "[-] 退出大厅  [L] 全校地图", 1240, 28, {210, 220, 235, 255}, false, true);

    // Meeting Overlay
    if (sPhase == "meeting") {
        drawRoundedRectFill(180, 110, 920, 480, 16, {15, 23, 42, 245});
        drawRoundedRectOutline(180, 110, 920, 480, 16, {250, 204, 21, 255}, 2);
        drawText(gFontLarge, "放课后紧急茶会 · 投票审判", 640, 132, {250, 204, 21, 255}, true, false);
        int idx = 0;
        for (const auto& kv : sPeers) {
            int ry = 190 + idx * 44;
            bool sel = (idx == sVoteCursor);
            drawRoundedRectFill(240, ry, 800, 38, 8, sel ? SDL_Color{70, 55, 20, 255} : SDL_Color{30, 41, 59, 255});
            drawText(gFontMed, kv.second.name + (kv.second.alive ? "" : " (已出局)"), 264, ry + 7, {255, 255, 255, 255});
            idx++;
        }
        drawText(gFontSmall, "[上下] 选择可疑对象   [A] 确认投票   [X] 弃票跳过", 640, 545, {74, 222, 128, 255}, true, false);
    }

    // Bottom Control Banner
    drawRoundedRectFill(18, 660, 1244, 48, 12, {15, 23, 42, 235});
    drawText(gFontSmall, sBanner + "  |  [左摇杆]移动 [A]任务 [X]报告 [Y]开会 [R]技能", 640, 675, {240, 245, 250, 255}, true, false);
}

} // namespace HttDeductionNX
