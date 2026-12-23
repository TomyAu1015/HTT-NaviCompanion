#pragma once
// ============================================================================
// 1:1 Goose Goose Duck — All 8 Interactive Task Mini-Games for Nintendo Switch
// Dual-Mode Input: Joy-Con Stick/D-Pad + [A]/[B] AND Direct Switch Touch Drag!
// Strict Rule: ZERO Emoji characters anywhere in this file!
// ============================================================================

#include <switch.h>
#include <SDL2/SDL.h>
#include <string>
#include <cmath>
#include <algorithm>
#include <cstdlib>
#include "gd_nx_data.hpp"
#include "gd_nx_render.hpp"

namespace HttGdMiniGames {

using namespace HttGdData;
using namespace HttGdRender;

// Virtual canvas matches mobile 440x248, scaled 1.5x to 660x372 centered in 1280x720!
static constexpr float MG_VW = 440.0f;
static constexpr float MG_VH = 248.0f;
static constexpr float MG_SCALE = 1.5f;
static constexpr int MG_BOX_W = 660;
static constexpr int MG_BOX_H = 372;
static constexpr int MG_BOX_X = (1280 - MG_BOX_W) / 2;
static constexpr int MG_BOX_Y = 205;

struct BilliardBall { float x, y, dirt; SDL_Color col; };
struct ShrubTwig    { float x, y, ang; bool cut; };
struct CandleWick   { float x, y; bool lit; };
struct PlanetRing   { float r, ang; SDL_Color col; bool ok; };
struct DustSpot     { float x, y, dirt; };
struct FountainLeaf { float x, y, rot; bool gone; };
struct TeaItem      { float x, y, tx, ty; const char* label; SDL_Color col; bool placed; };
struct StudyPaper   { float x, y, vx, vy, rot; bool saved; };

struct MiniGameState {
    bool active = false;
    bool completed = false;
    uint32_t completeTick = 0;
    int taskIndex = -1;
    MiniGameKind kind = MG_POLISH_BILLIARDS;
    std::string title;
    std::string hint;

    // Unified cursor (virtual 440x248 coords) for Joy-Con & Touch
    float curX = 220.0f;
    float curY = 124.0f;
    float prevX = 220.0f;
    float prevY = 124.0f;
    bool dragging = false;
    bool touchActive = false;

    // Per-game state
    BilliardBall balls[6];
    ShrubTwig    twigs[6];
    float        scissorSnip = 0.0f;
    CandleWick   wicks[3];
    PlanetRing   rings[3];
    int          grabRing = -1;
    DustSpot     spots[5];
    FountainLeaf leaves[5];
    TeaItem      teaItems[4];
    int          grabTea = -1;
    StudyPaper   papers[6];

    void start(int tIdx, MiniGameKind k, const std::string& ttl) {
        active = true;
        completed = false;
        completeTick = 0;
        taskIndex = tIdx;
        kind = k;
        title = ttl;
        dragging = false;
        touchActive = false;
        grabRing = -1;
        grabTea = -1;
        scissorSnip = 0.0f;

        if (kind == MG_POLISH_BILLIARDS) {
            hint = "拖动蓝色擦布（触屏拖动 或 左摇杆+按住[A]）把 6 颗台球污渍全部擦亮！";
            curX = 88; curY = 184;
            balls[0] = {195, 66,  1.0f, {220, 38, 38, 255}};
            balls[1] = {256, 66,  1.0f, {250, 204, 21, 255}};
            balls[2] = {317, 66,  1.0f, {31, 41, 55, 255}};
            balls[3] = {225, 120, 1.0f, {241, 245, 249, 255}};
            balls[4] = {286, 120, 1.0f, {22, 163, 74, 255}};
            balls[5] = {256, 174, 1.0f, {234, 88, 12, 255}};
        } else if (kind == MG_TRIM_SHRUB) {
            hint = "拖动银色剪刀划过 6 根杂乱树枝，修剪玫瑰灌木！";
            curX = 345; curY = 185;
            twigs[0] = {148, 82,  -2.4f, false};
            twigs[1] = {205, 46,  -1.7f, false};
            twigs[2] = {274, 54,  -0.9f, false};
            twigs[3] = {312, 108, -0.2f, false};
            twigs[4] = {298, 162,  0.4f, false};
            twigs[5] = {136, 146,  2.7f, false};
        } else if (kind == MG_LIGHT_CANDLES) {
            hint = "拖动燃烧的白蜡烛，依次点燃三头金烛台的 3 根烛芯！";
            curX = 365; curY = 155;
            wicks[0] = {132, 92, false};
            wicks[1] = {220, 74, false};
            wicks[2] = {308, 92, false};
        } else if (kind == MG_ALIGN_PLANETS) {
            hint = "拖动或用摇杆+[A]旋转 3 颗行星，将它们全部对齐到正上方金色子午线！";
            curX = 220; curY = 132;
            rings[0] = {42.0f,  1.8f, {56, 189, 248, 255}, false};
            rings[1] = {72.0f,  3.4f, {249, 115, 22, 255}, false};
            rings[2] = {102.0f, 0.9f, {168, 85, 247, 255}, false};
        } else if (kind == MG_CLEAN_FOSSIL) {
            hint = "拖动羽毛掸子，擦净恐龙化石头骨上的 5 块灰尘！";
            curX = 76; curY = 188;
            spots[0] = {175, 88,  1.0f};
            spots[1] = {240, 78,  1.0f};
            spots[2] = {295, 105, 1.0f};
            spots[3] = {215, 148, 1.0f};
            spots[4] = {280, 156, 1.0f};
        } else if (kind == MG_UNCLOG_FOUNTAIN) {
            hint = "点击或划走堵塞蓝色喷泉格栅的 5 片枯叶杂物！";
            curX = 220; curY = 124;
            leaves[0] = {165, 92,  0.4f,  false};
            leaves[1] = {245, 82,  -0.6f, false};
            leaves[2] = {215, 136, 1.1f,  false};
            leaves[3] = {282, 148, -0.3f, false};
            leaves[4] = {158, 162, 0.8f,  false};
        } else if (kind == MG_SERVE_TEA) {
            hint = "拖动 4 份放课后红茶点心到右侧对应的金色茶垫上！";
            curX = 75; curY = 134;
            teaItems[0] = {75,  72,  265, 78,  "蛋糕", {244, 114, 182, 255}, false};
            teaItems[1] = {75,  134, 360, 78,  "红茶", {217, 119, 6, 255},   false};
            teaItems[2] = {75,  196, 265, 174, "布丁", {250, 204, 21, 255},  false};
            teaItems[3] = {145, 196, 360, 174, "抹茶", {74, 222, 128, 255},  false};
        } else {
            hint = "依次点击或按 [A] 将 6 张乱飞的书房文件收入中央卷宗皮夹！";
            curX = 220; curY = 124;
            for (int i = 0; i < 6; ++i) {
                papers[i].x = 68.0f + (float)(i % 3) * 145.0f + ((rand() % 30) - 15);
                papers[i].y = 52.0f + (float)(i / 3) * 135.0f + ((rand() % 20) - 10);
                papers[i].vx = ((rand() % 100) / 100.0f - 0.5f) * 55.0f;
                papers[i].vy = ((rand() % 100) / 100.0f - 0.5f) * 42.0f;
                papers[i].rot = ((rand() % 100) / 100.0f - 0.5f) * 0.8f;
                papers[i].saved = false;
            }
        }
        prevX = curX;
        prevY = curY;
    }

    void markDone(uint32_t nowMs) {
        if (completed) return;
        completed = true;
        completeTick = nowMs;
        hint = "[完成] " + title + " 已搞定！";
        RmkSoundFX::playCommit();
    }

    void updatePlanet(float px, float py, uint32_t nowMs) {
        if (grabRing < 0 || grabRing >= 3) return;
        auto& rg = rings[grabRing];
        float ang = std::atan2(py - (MG_VH * 0.5f + 8.0f), px - MG_VW * 0.5f);
        rg.ang = ang;
        float delta = std::fabs(std::atan2(std::sin(ang + 1.5707963f), std::cos(ang + 1.5707963f)));
        if (delta < 0.25f) {
            rg.ang = -1.5707963f;
            rg.ok = true;
            grabRing = -1;
            RmkSoundFX::playSnap();
            if (rings[0].ok && rings[1].ok && rings[2].ok) markDone(nowMs);
        }
    }

    void onPointerDown(float px, float py, uint32_t nowMs) {
        dragging = true;
        prevX = curX; prevY = curY;
        curX = px; curY = py;
        if (kind == MG_UNCLOG_FOUNTAIN) {
            for (int i = 0; i < 5; ++i) {
                if (!leaves[i].gone && std::hypot(px - leaves[i].x, py - leaves[i].y) < 36.0f) {
                    leaves[i].gone = true;
                    RmkSoundFX::playClick();
                }
            }
            bool all = true; for (int i = 0; i < 5; ++i) if (!leaves[i].gone) all = false;
            if (all) markDone(nowMs);
        } else if (kind == MG_SORT_PAPERS) {
            for (int i = 0; i < 6; ++i) {
                if (!papers[i].saved && std::hypot(px - papers[i].x, py - papers[i].y) < 40.0f) {
                    papers[i].saved = true;
                    RmkSoundFX::playClick();
                }
            }
            bool all = true; for (int i = 0; i < 6; ++i) if (!papers[i].saved) all = false;
            if (all) markDone(nowMs);
        } else if (kind == MG_SERVE_TEA) {
            grabTea = -1;
            for (int i = 0; i < 4; ++i) {
                if (!teaItems[i].placed && std::hypot(px - teaItems[i].x, py - teaItems[i].y) < 36.0f) {
                    grabTea = i;
                    RmkSoundFX::playClick();
                    break;
                }
            }
        } else if (kind == MG_ALIGN_PLANETS) {
            float cx = MG_VW * 0.5f, cy = MG_VH * 0.5f + 8.0f;
            float d = std::hypot(px - cx, py - cy);
            int best = -1;
            float bestDiff = 26.0f;
            for (int r = 0; r < 3; ++r) {
                if (rings[r].ok) continue;
                float diff = std::fabs(d - rings[r].r);
                if (diff < bestDiff) { bestDiff = diff; best = r; }
            }
            grabRing = best;
            if (best >= 0) updatePlanet(px, py, nowMs);
        } else {
            onPointerMove(px, py, nowMs);
        }
    }

    void onPointerMove(float px, float py, uint32_t nowMs) {
        if (!dragging || completed) return;
        float moveDist = std::hypot(px - curX, py - curY);
        prevX = curX; prevY = curY;
        curX = px; curY = py;

        if (kind == MG_POLISH_BILLIARDS) {
            bool allClean = true;
            for (int i = 0; i < 6; ++i) {
                if (balls[i].dirt > 0.0f && std::hypot(px - balls[i].x, py - balls[i].y) < 44.0f) {
                    balls[i].dirt = std::max(0.0f, balls[i].dirt - std::max(0.055f, moveDist * 0.017f));
                }
                if (balls[i].dirt > 0.05f) allClean = false;
            }
            if (allClean) markDone(nowMs);
        } else if (kind == MG_TRIM_SHRUB) {
            for (int i = 0; i < 6; ++i) {
                if (!twigs[i].cut && std::hypot(px - twigs[i].x, py - twigs[i].y) < 36.0f) {
                    twigs[i].cut = true;
                    scissorSnip = 1.0f;
                    RmkSoundFX::playClick();
                }
            }
            bool all = true; for (int i = 0; i < 6; ++i) if (!twigs[i].cut) all = false;
            if (all) markDone(nowMs);
        } else if (kind == MG_LIGHT_CANDLES) {
            float tipX = px - 14.0f, tipY = py - 34.0f;
            for (int i = 0; i < 3; ++i) {
                if (!wicks[i].lit && std::hypot(tipX - wicks[i].x, tipY - wicks[i].y) < 32.0f) {
                    wicks[i].lit = true;
                    RmkSoundFX::playSnap();
                }
            }
            if (wicks[0].lit && wicks[1].lit && wicks[2].lit) markDone(nowMs);
        } else if (kind == MG_CLEAN_FOSSIL) {
            bool allC = true;
            for (int i = 0; i < 5; ++i) {
                if (spots[i].dirt > 0.0f && std::hypot(px - spots[i].x, py - spots[i].y) < 44.0f) {
                    spots[i].dirt = std::max(0.0f, spots[i].dirt - std::max(0.065f, moveDist * 0.018f));
                }
                if (spots[i].dirt > 0.05f) allC = false;
            }
            if (allC) markDone(nowMs);
        } else if (kind == MG_ALIGN_PLANETS) {
            updatePlanet(px, py, nowMs);
        } else if (kind == MG_SERVE_TEA && grabTea >= 0) {
            auto& it = teaItems[grabTea];
            it.x = px; it.y = py;
            if (std::hypot(it.x - it.tx, it.y - it.ty) < 38.0f) {
                it.x = it.tx; it.y = it.ty; it.placed = true; grabTea = -1;
                RmkSoundFX::playSnap();
                bool all = true; for (int i = 0; i < 4; ++i) if (!teaItems[i].placed) all = false;
                if (all) markDone(nowMs);
            }
        } else if (kind == MG_UNCLOG_FOUNTAIN) {
            for (int i = 0; i < 5; ++i) {
                if (!leaves[i].gone && std::hypot(px - leaves[i].x, py - leaves[i].y) < 32.0f) {
                    leaves[i].gone = true;
                    RmkSoundFX::playClick();
                }
            }
            bool all = true; for (int i = 0; i < 5; ++i) if (!leaves[i].gone) all = false;
            if (all) markDone(nowMs);
        }
    }

    // Returns: 0 = ongoing, 1 = finished & ready to reward, -1 = cancelled
    int update(float dt, uint32_t nowMs, u64 kDown, u64 kHeld, const HidAnalogStickState& stickL, bool hasTouch, bool touchDown, bool touchUp, int touchX, int touchY) {
        if (!active) return 0;
        if (completed) {
            if (nowMs - completeTick >= 420) {
                active = false;
                return 1;
            }
            return 0;
        }
        if (kDown & HidNpadButton_B) {
            active = false;
            return -1;
        }
        // Cancel via close button X at top-right of modal
        if (touchDown && touchX >= MG_BOX_X + MG_BOX_W - 38 && touchX <= MG_BOX_X + MG_BOX_W + 24 && touchY >= MG_BOX_Y - 72 && touchY <= MG_BOX_Y - 22) {
            active = false;
            return -1;
        }

        // Flying study papers animation
        if (kind == MG_SORT_PAPERS) {
            for (int i = 0; i < 6; ++i) {
                if (papers[i].saved) continue;
                papers[i].x += papers[i].vx * dt;
                papers[i].y += papers[i].vy * dt;
                if (papers[i].x < 35.0f || papers[i].x > MG_VW - 35.0f) papers[i].vx *= -1.0f;
                if (papers[i].y < 30.0f || papers[i].y > MG_VH - 30.0f) papers[i].vy *= -1.0f;
            }
        }
        if (scissorSnip > 0.0f) scissorSnip = std::max(0.0f, scissorSnip - dt * 6.0f);

        // 1. Direct Switch Touchscreen Drag / Tap
        if (touchDown && touchX >= MG_BOX_X && touchX <= MG_BOX_X + MG_BOX_W && touchY >= MG_BOX_Y && touchY <= MG_BOX_Y + MG_BOX_H) {
            touchActive = true;
            float vx = (touchX - MG_BOX_X) / MG_SCALE;
            float vy = (touchY - MG_BOX_Y) / MG_SCALE;
            onPointerDown(vx, vy, nowMs);
        } else if (touchActive && hasTouch) {
            float vx = std::max(0.0f, std::min(MG_VW, (touchX - MG_BOX_X) / MG_SCALE));
            float vy = std::max(0.0f, std::min(MG_VH, (touchY - MG_BOX_Y) / MG_SCALE));
            onPointerMove(vx, vy, nowMs);
        } else if (touchActive && (touchUp || !hasTouch)) {
            touchActive = false;
            dragging = false;
            grabRing = -1;
            grabTea = -1;
        }

        // 2. Joy-Con / Pro Controller Input (Left Stick / D-Pad + A!)
        if (!touchActive) {
            float jx = 0.0f, jy = 0.0f;
            if (std::abs(stickL.x) > 4500) jx = stickL.x / 32767.0f;
            if (std::abs(stickL.y) > 4500) jy = -stickL.y / 32767.0f;
            if (kHeld & HidNpadButton_Left)  jx = -1.0f;
            if (kHeld & HidNpadButton_Right) jx =  1.0f;
            if (kHeld & HidNpadButton_Up)    jy = -1.0f;
            if (kHeld & HidNpadButton_Down)  jy =  1.0f;

            if (kind == MG_ALIGN_PLANETS) {
                // Super intuitive Joy-Con planet alignment: pick first unaligned ring and rotate with stick/LR or tap A to nudge!
                int targetRing = -1;
                for (int r = 0; r < 3; ++r) if (!rings[r].ok) { targetRing = r; break; }
                if (targetRing >= 0) {
                    if (std::fabs(jx) > 0.15f) {
                        rings[targetRing].ang += jx * dt * 2.8f;
                    } else if (kDown & HidNpadButton_A) {
                        rings[targetRing].ang = -1.5707963f;
                    }
                    float delta = std::fabs(std::atan2(std::sin(rings[targetRing].ang + 1.5707963f), std::cos(rings[targetRing].ang + 1.5707963f)));
                    if (delta < 0.24f) {
                        rings[targetRing].ang = -1.5707963f;
                        rings[targetRing].ok = true;
                        RmkSoundFX::playSnap();
                        if (rings[0].ok && rings[1].ok && rings[2].ok) markDone(nowMs);
                    }
                }
            } else {
                float spd = 250.0f;
                float nx = std::max(8.0f, std::min(MG_VW - 8.0f, curX + jx * spd * dt));
                float ny = std::max(8.0f, std::min(MG_VH - 8.0f, curY + jy * spd * dt));
                if (kDown & HidNpadButton_A) {
                    onPointerDown(nx, ny, nowMs);
                } else if (kHeld & HidNpadButton_A) {
                    dragging = true;
                    onPointerMove(nx, ny, nowMs);
                } else {
                    // For swipe tools (cloth/scissors/candle/brush), moving cursor alone also gently works while holding A or moving
                    bool autoDragTool = (kind == MG_POLISH_BILLIARDS || kind == MG_TRIM_SHRUB || kind == MG_LIGHT_CANDLES || kind == MG_CLEAN_FOSSIL);
                    if (autoDragTool && std::hypot(nx - curX, ny - curY) > 0.2f) {
                        dragging = true;
                        onPointerMove(nx, ny, nowMs);
                    } else {
                        dragging = false;
                        grabTea = -1;
                        curX = nx; curY = ny;
                    }
                }
            }
        }
        return 0;
    }

    void render(float timeSec) const {
        if (!active) return;
        // Dark modal backdrop
        fillRectF(0, 0, 1280, 720, {6, 4, 14, 195});
        // Purple GGD Modal Card
        int mx = MG_BOX_X - 24, my = MG_BOX_Y - 78, mw = MG_BOX_W + 48, mh = MG_BOX_H + 120;
        drawRoundedRectFill(mx, my, mw, mh, 18, {54, 42, 92, 252});
        drawRoundedRectOutline(mx, my, mw, mh, 18, {167, 139, 250, 255}, 3);
        drawCachedText(gFontLarge, 2, "任务小游戏: " + title, mx + 24, my + 14, {254, 240, 138, 255}, false, false);
        // Close [B] badge
        drawRoundedRectFill(mx + mw - 56, my + 12, 40, 34, 8, {220, 38, 38, 255});
        drawCrossIcon(mx + mw - 36, my + 29, 8, {255, 255, 255, 255}, 3);
        drawCachedText(gFontSmall, 0, hint, 640, MG_BOX_Y - 26, completed ? SDL_Color{74, 222, 128, 255} : SDL_Color{254, 240, 138, 255}, true, false);

        // Game Playfield
        auto sx = [](float vx) { return (int)(MG_BOX_X + vx * MG_SCALE); };
        auto sy = [](float vy) { return (int)(MG_BOX_Y + vy * MG_SCALE); };
        auto sc = [](float v)  { return std::max(1, (int)(v * MG_SCALE)); };

        if (kind == MG_POLISH_BILLIARDS) {
            fillRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {43, 147, 72, 255});
            strokeRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {22, 92, 41, 255}, 8);
            for (int i = 0; i < 6; ++i) {
                const auto& b = balls[i];
                fillCircle(sx(b.x), sy(b.y), sc(29), b.col);
                strokeCircle(sx(b.x), sy(b.y), sc(29), {17, 17, 17, 255}, 3);
                fillEllipse(sx(b.x - 10), sy(b.y - 11), sc(8), sc(5), {255, 255, 255, 115});
                if (b.dirt > 0.05f) {
                    Uint8 da = (Uint8)(b.dirt * 185);
                    fillCircle(sx(b.x + 6), sy(b.y + 4), sc(15 * b.dirt + 4), {22, 18, 12, da});
                    fillCircle(sx(b.x - 8), sy(b.y + 10), sc(9 * b.dirt + 2), {22, 18, 12, da});
                } else {
                    drawCheckIcon(sx(b.x + 18), sy(b.y - 14), 8, {254, 240, 138, 255}, 3);
                }
            }
            // Blue cloth
            drawRoundedRectFill(sx(curX - 32), sy(curY - 32), sc(64), sc(64), 12, {79, 126, 201, 235});
            drawRoundedRectOutline(sx(curX - 32), sy(curY - 32), sc(64), sc(64), 12, {30, 41, 59, 255}, 3);
        } else if (kind == MG_TRIM_SHRUB) {
            fillRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {108, 74, 60, 255});
            drawRoundedRectFill(sx(140), sy(198), sc(160), sc(50), 12, {226, 232, 240, 255});
            drawRoundedRectOutline(sx(140), sy(198), sc(160), sc(50), 12, {26, 20, 18, 255}, 3);
            fillCircle(sx(220), sy(138), sc(86), {92, 140, 46, 255});
            strokeCircle(sx(220), sy(138), sc(86), {26, 20, 18, 255}, 3);
            static const float roses[4][2] = {{175,162},{202,86},{264,152},{250,110}};
            for (int i = 0; i < 4; ++i) {
                fillCircle(sx(roses[i][0]), sy(roses[i][1]), sc(14), {168, 85, 247, 255});
                fillCircle(sx(roses[i][0] - 2), sy(roses[i][1] - 2), sc(6), {216, 180, 254, 255});
            }
            for (int i = 0; i < 6; ++i) {
                if (twigs[i].cut) continue;
                float tx = twigs[i].x, ty = twigs[i].y;
                float dx = std::cos(twigs[i].ang) * 20.0f, dy = std::sin(twigs[i].ang) * 20.0f;
                drawThickLineF((float)sx(tx - dx * 0.5f), (float)sy(ty - dy * 0.5f), (float)sx(tx + dx), (float)sy(ty + dy), {63, 98, 18, 255}, 6);
                fillCircle(sx(tx + dx), sy(ty + dy), sc(8), {132, 204, 22, 255});
            }
            // Scissors
            float spread = 0.28f * (1.0f - scissorSnip);
            drawThickLineF((float)sx(curX), (float)sy(curY), (float)sx(curX - 28 * std::cos(spread)), (float)sy(curY - 28 * std::sin(spread) - 20), {203, 213, 225, 255}, 5);
            drawThickLineF((float)sx(curX), (float)sy(curY), (float)sx(curX + 28 * std::cos(spread)), (float)sy(curY - 28 * std::sin(spread) - 20), {203, 213, 225, 255}, 5);
            strokeCircle(sx(curX - 10), sy(curY + 14), sc(9), {148, 163, 184, 255}, 3);
            strokeCircle(sx(curX + 10), sy(curY + 14), sc(9), {148, 163, 184, 255}, 3);
        } else if (kind == MG_LIGHT_CANDLES) {
            fillRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {38, 26, 20, 255});
            drawThickLineF((float)sx(220), (float)sy(222), (float)sx(220), (float)sy(128), {234, 179, 8, 255}, 10);
            drawThickLineF((float)sx(132), (float)sy(154), (float)sx(308), (float)sy(154), {234, 179, 8, 255}, 9);
            fillEllipse(sx(220), sy(224), sc(52), sc(14), {202, 138, 4, 255});
            for (int i = 0; i < 3; ++i) {
                const auto& wk = wicks[i];
                fillRectF((float)sx(wk.x - 16), (float)sy(wk.y + 8), (float)sc(32), (float)sc(54), {248, 250, 252, 255});
                strokeRectF((float)sx(wk.x - 16), (float)sy(wk.y + 8), (float)sc(32), (float)sc(54), {26, 20, 18, 255}, 2);
                drawThickLineF((float)sx(wk.x), (float)sy(wk.y + 8), (float)sx(wk.x), (float)sy(wk.y - 2), {17, 17, 17, 255}, 3);
                if (wk.lit) {
                    float fl = 1.0f + std::sin(timeSec * 14.0f + i) * 0.14f;
                    fillCircle(sx(wk.x), sy(wk.y - 14), sc(26 * fl), {251, 191, 36, 82});
                    fillEllipse(sx(wk.x), sy(wk.y - 12), sc(9 * fl), sc(16 * fl), {249, 115, 22, 255});
                    fillEllipse(sx(wk.x), sy(wk.y - 9), sc(4.5f), sc(9), {254, 240, 138, 255});
                }
            }
            // Draggable lit candle
            fillRectF((float)sx(curX - 10), (float)sy(curY - 24), (float)sc(20), (float)sc(58), {248, 250, 252, 255});
            strokeRectF((float)sx(curX - 10), (float)sy(curY - 24), (float)sc(20), (float)sc(58), {26, 20, 18, 255}, 2);
            fillEllipse(sx(curX - 10), sy(curY - 34), sc(8), sc(15), {249, 115, 22, 255});
            fillEllipse(sx(curX - 10), sy(curY - 31), sc(4), sc(8), {254, 240, 138, 255});
        } else if (kind == MG_ALIGN_PLANETS) {
            fillRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {17, 24, 39, 255});
            float cx = MG_VW * 0.5f, cy = MG_VH * 0.5f + 8.0f;
            drawThickLineF((float)sx(cx), (float)sy(12), (float)sx(cx), (float)sy(cy), {250, 204, 21, 180}, 4);
            fillCircle(sx(cx), sy(cy), sc(18), {250, 204, 21, 255});
            for (int r = 0; r < 3; ++r) {
                const auto& rg = rings[r];
                strokeCircle(sx(cx), sy(cy), sc(rg.r), rg.ok ? SDL_Color{74, 222, 128, 255} : SDL_Color{100, 116, 139, 255}, 3);
                float px = cx + std::cos(rg.ang) * rg.r, py = cy + std::sin(rg.ang) * rg.r;
                fillCircle(sx(px), sy(py), sc(13), rg.col);
                strokeCircle(sx(px), sy(py), sc(13), rg.ok ? SDL_Color{254, 240, 138, 255} : SDL_Color{255, 255, 255, 255}, 2);
            }
        } else if (kind == MG_CLEAN_FOSSIL) {
            fillRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {63, 50, 36, 255});
            fillEllipse(sx(225), sy(118), sc(108), sc(66), {237, 228, 211, 255});
            strokeEllipse(sx(225), sy(118), sc(108), sc(66), {26, 20, 16, 255}, 4);
            fillEllipse(sx(195), sy(104), sc(24), sc(18), {43, 33, 26, 255});
            for (int i = 0; i < 5; ++i) {
                if (spots[i].dirt > 0.05f) {
                    fillCircle(sx(spots[i].x), sy(spots[i].y), sc(24 * spots[i].dirt + 5), {92, 74, 52, (Uint8)(spots[i].dirt * 215)});
                }
            }
            fillCircle(sx(curX), sy(curY), sc(22), {244, 114, 182, 255});
            strokeCircle(sx(curX), sy(curY), sc(22), {26, 20, 16, 255}, 3);
            drawThickLineF((float)sx(curX), (float)sy(curY + 18), (float)sx(curX + 12), (float)sy(curY + 52), {161, 98, 7, 255}, 6);
        } else if (kind == MG_UNCLOG_FOUNTAIN) {
            fillRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {30, 58, 138, 255});
            fillCircle(sx(220), sy(124), sc(96), {96, 165, 250, 255});
            strokeCircle(sx(220), sy(124), sc(96), {30, 41, 59, 255}, 5);
            for (int gx = 150; gx <= 290; gx += 28) {
                drawThickLineF((float)sx((float)gx), (float)sy(45), (float)sx((float)gx), (float)sy(205), {30, 41, 59, 255}, 4);
            }
            for (int i = 0; i < 5; ++i) {
                if (leaves[i].gone) continue;
                fillEllipse(sx(leaves[i].x), sy(leaves[i].y), sc(24), sc(13), {180, 83, 9, 255});
                strokeEllipse(sx(leaves[i].x), sy(leaves[i].y), sc(24), sc(13), {26, 17, 10, 255}, 2);
            }
            strokeCircle(sx(curX), sy(curY), 14, {254, 240, 138, 255}, 3);
        } else if (kind == MG_SERVE_TEA) {
            fillRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {94, 42, 52, 255});
            drawRoundedRectFill(sx(212), sy(26), sc(204), sc(196), 18, {226, 232, 240, 255});
            drawRoundedRectOutline(sx(212), sy(26), sc(204), sc(196), 18, {30, 41, 59, 255}, 3);
            for (int i = 0; i < 4; ++i) {
                const auto& it = teaItems[i];
                fillCircle(sx(it.tx), sy(it.ty), sc(30), it.placed ? SDL_Color{74, 222, 128, 72} : SDL_Color{250, 204, 21, 64});
                strokeCircle(sx(it.tx), sy(it.ty), sc(30), it.placed ? SDL_Color{34, 197, 94, 255} : SDL_Color{202, 138, 4, 255}, 3);
                drawCachedText(gFontSmall, 0, it.label, sx(it.tx), sy(it.ty) - 9, {30, 41, 59, 190}, true, false);
            }
            for (int i = 0; i < 4; ++i) {
                const auto& it = teaItems[i];
                fillCircle(sx(it.x), sy(it.y), sc(25), it.col);
                strokeCircle(sx(it.x), sy(it.y), sc(25), {26, 18, 12, 255}, 3);
                drawCachedText(gFontSmall, 0, it.label, sx(it.x), sy(it.y) - 10, {15, 12, 10, 255}, true, false);
            }
            strokeCircle(sx(curX), sy(curY), 16, {254, 240, 138, 255}, 3);
        } else {
            fillRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {110, 26, 40, 255});
            drawRoundedRectFill(sx(172), sy(86), sc(96), sc(76), 10, {92, 55, 32, 255});
            drawRoundedRectOutline(sx(172), sy(86), sc(96), sc(76), 10, {250, 204, 21, 255}, 3);
            drawCachedText(gFontSmall, 0, "书房卷宗", sx(220), sy(116), {254, 240, 138, 255}, true, false);
            for (int i = 0; i < 6; ++i) {
                if (papers[i].saved) continue;
                int px = sx(papers[i].x), py = sy(papers[i].y);
                fillRectF((float)(px - 24), (float)(py - 28), 48, 56, {248, 250, 252, 255});
                strokeRectF((float)(px - 24), (float)(py - 28), 48, 56, {30, 41, 59, 255}, 2);
                fillRectF((float)(px - 15), (float)(py - 14), 30, 4, {148, 163, 184, 255});
                fillRectF((float)(px - 15), (float)(py - 4),  24, 4, {148, 163, 184, 255});
                fillRectF((float)(px - 15), (float)(py + 6),  28, 4, {148, 163, 184, 255});
            }
            strokeCircle(sx(curX), sy(curY), 16, {254, 240, 138, 255}, 3);
        }

        strokeRectF((float)MG_BOX_X, (float)MG_BOX_Y, (float)MG_BOX_W, (float)MG_BOX_H, {30, 21, 16, 255}, 3);
        drawCachedText(gFontSmall, 0, "操作提示: 直接触屏点击/拖动  或  [左摇杆]移动 + [A]互动/抓取   [B]关闭", 640, MG_BOX_Y + MG_BOX_H + 10, {203, 213, 225, 255}, true, false);
    }
};

} // namespace HttGdMiniGames
