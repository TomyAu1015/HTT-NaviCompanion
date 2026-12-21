#pragma once
// ============================================================================
// 1:1 Goose Goose Duck (Mallard Manor) x K-ON! — 60fps SDL2 Render Engine
// - Offscreen SDL_Texture Static Floor Cache (Manor 2400x1600 & Lobby 1100x740)
// - Pre-baked PSP 3D K-ON! 8-Character Sprite Atlas (romfs:/deduction/psp_atlas.png)
// - 320x180 Scanline-Rasterized 2D Raycast LoS Visibility Shadow Mask
// - Text Texture Cache (Zero per-frame TTF churn) & Crisp Vector Icons (0 Emoji!)
// ============================================================================

#include <SDL2/SDL.h>
#include <SDL2/SDL_image.h>
#include <SDL2/SDL_ttf.h>
#include <string>
#include <vector>
#include <map>
#include <cmath>
#include <algorithm>
#include <cstdio>
#include <cstring>
#include <utility>
#include "gd_nx_data.hpp"

namespace HttGdRender {

using namespace HttGdData;

// ── Cached Text Renderer (Avoids per-frame TTF_RenderUTF8_Blended allocations!) ──
struct CachedTex {
    SDL_Texture* tex = nullptr;
    int w = 0;
    int h = 0;
};

static std::map<std::string, CachedTex> sTextCache;

inline void clearTextCache() {
    for (auto& kv : sTextCache) {
        if (kv.second.tex) SDL_DestroyTexture(kv.second.tex);
    }
    sTextCache.clear();
}

inline int drawCachedText(TTF_Font* font, int fontTag, const std::string& rawText, int x, int y, SDL_Color col, bool center = false, bool rightAlign = false) {
    if (!font) return 0;
    std::string text = sanitizeForSwitchFont(rawText);
    if (text.empty()) return 0;
    char keyBuf[64];
    std::snprintf(keyBuf, sizeof(keyBuf), "%d_%u_%u_%u_", fontTag, (unsigned)col.r, (unsigned)col.g, (unsigned)col.b);
    std::string key = std::string(keyBuf) + text;

    auto it = sTextCache.find(key);
    if (it == sTextCache.end()) {
        if (sTextCache.size() > 360) clearTextCache();
        SDL_Surface* surf = TTF_RenderUTF8_Blended(font, text.c_str(), {col.r, col.g, col.b, 255});
        if (!surf) return 0;
        SDL_Texture* tex = SDL_CreateTextureFromSurface(gRenderer, surf);
        CachedTex ct{tex, surf->w, surf->h};
        SDL_FreeSurface(surf);
        auto ins = sTextCache.emplace(std::move(key), ct);
        it = ins.first;
    }
    const CachedTex& ct = it->second;
    if (!ct.tex) return 0;
    SDL_SetTextureAlphaMod(ct.tex, col.a);
    SDL_Rect dst = {x, y, ct.w, ct.h};
    if (center) dst.x -= ct.w / 2;
    else if (rightAlign) dst.x -= ct.w;
    SDL_RenderCopy(gRenderer, ct.tex, nullptr, &dst);
    return ct.w;
}

inline int drawOutlinedText(TTF_Font* font, int fontTag, const std::string& text, int x, int y, SDL_Color col, SDL_Color outline = {10, 8, 8, 235}, bool center = true) {
    drawCachedText(font, fontTag, text, x - 1, y, outline, center, false);
    drawCachedText(font, fontTag, text, x + 1, y, outline, center, false);
    drawCachedText(font, fontTag, text, x, y - 1, outline, center, false);
    drawCachedText(font, fontTag, text, x, y + 1, outline, center, false);
    return drawCachedText(font, fontTag, text, x, y, col, center, false);
}

// ── Fast SDL2 Geometry Primitives ──
inline void setCol(SDL_Color c) {
    SDL_SetRenderDrawBlendMode(gRenderer, SDL_BLENDMODE_BLEND);
    SDL_SetRenderDrawColor(gRenderer, c.r, c.g, c.b, c.a);
}

inline void fillRectF(float x, float y, float w, float h, SDL_Color c) {
    setCol(c);
    SDL_Rect rc = {(int)std::round(x), (int)std::round(y), std::max(1, (int)std::round(w)), std::max(1, (int)std::round(h))};
    SDL_RenderFillRect(gRenderer, &rc);
}

inline void strokeRectF(float x, float y, float w, float h, SDL_Color c, int thick = 2) {
    setCol(c);
    int ix = (int)std::round(x), iy = (int)std::round(y);
    int iw = std::max(1, (int)std::round(w)), ih = std::max(1, (int)std::round(h));
    for (int t = 0; t < thick; ++t) {
        SDL_Rect rc = {ix + t, iy + t, std::max(1, iw - t * 2), std::max(1, ih - t * 2)};
        SDL_RenderDrawRect(gRenderer, &rc);
    }
}

inline void fillEllipse(int cx, int cy, int rx, int ry, SDL_Color c) {
    if (rx <= 0 || ry <= 0) return;
    setCol(c);
    for (int dy = -ry; dy <= ry; ++dy) {
        float ny = (float)dy / (float)ry;
        float span = 1.0f - ny * ny;
        if (span < 0.0f) continue;
        int dx = (int)std::round(rx * std::sqrt(span));
        SDL_RenderDrawLine(gRenderer, cx - dx, cy + dy, cx + dx, cy + dy);
    }
}

inline void fillCircle(int cx, int cy, int r, SDL_Color c) {
    fillEllipse(cx, cy, r, r, c);
}

inline void strokeEllipse(int cx, int cy, int rx, int ry, SDL_Color c, int thick = 2) {
    if (rx <= 0 || ry <= 0) return;
    setCol(c);
    int segs = std::max(20, std::min(72, (rx + ry)));
    for (int t = 0; t < thick; ++t) {
        int rxt = std::max(1, rx - t);
        int ryt = std::max(1, ry - t);
        for (int i = 0; i < segs; ++i) {
            float a0 = (float)i / (float)segs * 6.2831853f;
            float a1 = (float)(i + 1) / (float)segs * 6.2831853f;
            SDL_RenderDrawLine(gRenderer,
                cx + (int)std::round(std::cos(a0) * rxt), cy + (int)std::round(std::sin(a0) * ryt),
                cx + (int)std::round(std::cos(a1) * rxt), cy + (int)std::round(std::sin(a1) * ryt));
        }
    }
}

inline void strokeCircle(int cx, int cy, int r, SDL_Color c, int thick = 2) {
    strokeEllipse(cx, cy, r, r, c, thick);
}

inline void drawThickLineF(float x1, float y1, float x2, float y2, SDL_Color c, int thick = 2) {
    setCol(c);
    int ix1 = (int)std::round(x1), iy1 = (int)std::round(y1);
    int ix2 = (int)std::round(x2), iy2 = (int)std::round(y2);
    if (thick <= 1) {
        SDL_RenderDrawLine(gRenderer, ix1, iy1, ix2, iy2);
        return;
    }
    float dx = x2 - x1, dy = y2 - y1;
    float len = std::hypot(dx, dy);
    if (len < 0.5f) {
        fillCircle(ix1, iy1, thick / 2, c);
        return;
    }
    float nx = -dy / len, ny = dx / len;
    int half = thick / 2;
    for (int t = -half; t <= half; ++t) {
        SDL_RenderDrawLine(gRenderer,
            (int)std::round(x1 + nx * t), (int)std::round(y1 + ny * t),
            (int)std::round(x2 + nx * t), (int)std::round(y2 + ny * t));
    }
}

inline void fillTriangle(int x1, int y1, int x2, int y2, int x3, int y3, SDL_Color c) {
    if (y2 < y1) { std::swap(x1, x2); std::swap(y1, y2); }
    if (y3 < y1) { std::swap(x1, x3); std::swap(y1, y3); }
    if (y3 < y2) { std::swap(x2, x3); std::swap(y2, y3); }
    setCol(c);
    auto interp = [](int ya, int yb, int xa, int xb, int y) -> int {
        if (yb == ya) return xa;
        return xa + (xb - xa) * (y - ya) / (yb - ya);
    };
    for (int y = y1; y <= y3; ++y) {
        int xa = interp(y1, y3, x1, x3, y);
        int xb = (y < y2) ? interp(y1, y2, x1, x2, y) : interp(y2, y3, x2, x3, y);
        if (xa > xb) std::swap(xa, xb);
        SDL_RenderDrawLine(gRenderer, xa, y, xb, y);
    }
}

// Crisp vector checkmark & cross (ZERO Emoji!)
inline void drawCheckIcon(int cx, int cy, int r, SDL_Color col, int thick = 3) {
    drawThickLineF((float)(cx - r), (float)cy, (float)(cx - r / 3), (float)(cy + r * 2 / 3), col, thick);
    drawThickLineF((float)(cx - r / 3), (float)(cy + r * 2 / 3), (float)(cx + r), (float)(cy - r * 2 / 3), col, thick);
}

inline void drawCrossIcon(int cx, int cy, int r, SDL_Color col, int thick = 3) {
    drawThickLineF((float)(cx - r), (float)(cy - r), (float)(cx + r), (float)(cy + r), col, thick);
    drawThickLineF((float)(cx + r), (float)(cy - r), (float)(cx - r), (float)(cy + r), col, thick);
}

inline void drawPadlockIcon(int cx, int cy, int s, SDL_Color col) {
    strokeCircle(cx, cy - s / 2, s / 2, col, 2);
    fillRectF((float)(cx - s * 2 / 3), (float)(cy - s / 4), (float)(s * 4 / 3), (float)s, col);
}

// ── Pre-baked Authentic PSP 3D K-ON! 8-Character Atlas (2048x1024, 16x8 of 128x128) ──
static SDL_Texture* sPspAtlas = nullptr;
static bool sPspAtlasTried = false;

inline SDL_Texture* getPspAtlas() {
    if (!sPspAtlasTried) {
        sPspAtlasTried = true;
        SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "1");
        SDL_Surface* surf = IMG_Load("romfs:/deduction/psp_atlas.png");
        if (surf) {
            sPspAtlas = SDL_CreateTextureFromSurface(gRenderer, surf);
            SDL_FreeSurface(surf);
            if (sPspAtlas) SDL_SetTextureBlendMode(sPspAtlas, SDL_BLENDMODE_BLEND);
        }
    }
    return sPspAtlas;
}

// col: 0=idle, 1..6=walkR, 7..12=walkL, 13=dead, 14=portrait, 15=ghost
inline void drawPspCell(int charIdx, int col, int dstX, int dstY, int dstW, int dstH, Uint8 alpha = 255) {
    SDL_Texture* tex = getPspAtlas();
    if (!tex) {
        // Fallback badge only if romfs missing (never used in normal builds)
        const auto& cd = kGdChars[std::max(0, std::min(kCharCount - 1, charIdx))];
        fillCircle(dstX + dstW / 2, dstY + dstH / 2, std::min(dstW, dstH) / 3, cd.color);
        return;
    }
    int r = std::max(0, std::min(kCharCount - 1, charIdx));
    int c = std::max(0, std::min(15, col));
    SDL_Rect src = {c * 128, r * 128, 128, 128};
    SDL_Rect dst = {dstX, dstY, dstW, dstH};
    SDL_SetTextureAlphaMod(tex, alpha);
    SDL_RenderCopy(gRenderer, tex, &src, &dst);
    if (alpha != 255) SDL_SetTextureAlphaMod(tex, 255);
}

inline void drawPspPortrait(const std::string& charKey, int dstX, int dstY, int size, SDL_Color borderCol) {
    drawRoundedRectFill(dstX, dstY, size, size, size / 5, {24, 18, 42, 255});
    drawPspCell(findCharIndex(charKey), 14, dstX + 2, dstY + 2, size - 4, size - 4, 255);
    drawRoundedRectOutline(dstX, dstY, size, size, size / 5, borderCol, 2);
}

// ── Offscreen Static Floor Cache (60fps Performance Optimization!) ──
static SDL_Texture* sManorFloorTex = nullptr;
static SDL_Texture* sLobbyFloorTex = nullptr;

inline void drawWoodPlanksRaw(int x, int y, int w, int h, SDL_Color base, SDL_Color line, int spacing) {
    fillRectF((float)x, (float)y, (float)w, (float)h, base);
    int row = 0;
    for (int py0 = y; py0 < y + h; py0 += spacing) {
        int rh = std::min(spacing, y + h - py0);
        if (row % 3 == 0) fillRectF((float)x, (float)py0, (float)w, (float)rh, {255, 236, 204, 10});
        else if (row % 3 == 2) fillRectF((float)x, (float)py0, (float)w, (float)rh, {0, 0, 0, 12});
        row++;
    }
    setCol(line);
    for (int py = y + spacing; py < y + h; py += spacing) {
        SDL_RenderDrawLine(gRenderer, x, py, x + w, py);
    }
    for (int px = x + 64; px < x + w; px += 96) {
        for (int py2 = y; py2 < y + h; py2 += spacing * 2) {
            SDL_RenderDrawLine(gRenderer, px, py2, px, std::min(y + h, py2 + spacing));
        }
    }
}

inline void drawCarpetRaw(int x, int y, int w, int h, SDL_Color mainCol, SDL_Color borderCol) {
    fillRectF((float)(x + 3), (float)(y + 3), (float)w, (float)h, {0, 0, 0, 56});
    setCol({217, 194, 138, 220});
    for (int fy = y + 5; fy < y + h - 4; fy += 7) {
        SDL_RenderDrawLine(gRenderer, x - 6, fy, x, fy);
        SDL_RenderDrawLine(gRenderer, x + w, fy, x + w + 6, fy);
    }
    fillRectF((float)x, (float)y, (float)w, (float)h, mainCol);
    strokeRectF((float)(x + 5), (float)(y + 5), (float)(w - 10), (float)(h - 10), borderCol, 4);
    strokeRectF((float)(x + 13), (float)(y + 13), (float)std::max(2, w - 26), (float)std::max(2, h - 26), {250, 224, 140, 82}, 1);
    strokeRectF((float)x, (float)y, (float)w, (float)h, {0, 0, 0, 90}, 2);
}

inline void drawWainscotingRaw(int x, int y, int w, int h, SDL_Color wallCol, SDL_Color trimCol) {
    fillRectF((float)x, (float)y, (float)w, (float)h, wallCol);
    fillRectF((float)x, (float)(y + h - 14), (float)w, 14.0f, trimCol);
    setCol({22, 16, 13, 255});
    SDL_RenderDrawLine(gRenderer, x, y + h, x + w, y + h);
    SDL_RenderDrawLine(gRenderer, x, y + h - 14, x + w, y + h - 14);
}

inline void drawWallPictureRaw(int x, int y, int w, int h, SDL_Color frameCol, SDL_Color bgCol, bool portrait) {
    fillRectF((float)x, (float)y, (float)w, (float)h, frameCol);
    strokeRectF((float)x, (float)y, (float)w, (float)h, {26, 18, 14, 255}, 2);
    fillRectF((float)(x + 4), (float)(y + 4), (float)(w - 8), (float)(h - 8), bgCol);
    if (portrait) {
        fillCircle(x + w / 2, y + h * 42 / 100, std::min(w, h) * 18 / 100, {217, 194, 163, 255});
        fillRectF((float)(x + w * 30 / 100), (float)(y + h * 58 / 100), (float)(w * 40 / 100), (float)(h * 30 / 100), {58, 44, 38, 255});
    } else {
        fillRectF((float)(x + 4), (float)(y + h * 55 / 100), (float)(w - 8), (float)(h * 45 / 100 - 4), {58, 90, 64, 255});
        fillCircle(x + w * 72 / 100, y + h * 32 / 100, 4, {233, 196, 106, 255});
    }
}

inline SDL_Texture* getManorFloorTexture() {
    if (sManorFloorTex) return sManorFloorTex;
    SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "1");
    sManorFloorTex = SDL_CreateTexture(gRenderer, SDL_PIXELFORMAT_RGBA8888, SDL_TEXTUREACCESS_TARGET, WORLD_W, WORLD_H);
    if (!sManorFloorTex) return nullptr;

    SDL_Texture* prevTarget = SDL_GetRenderTarget(gRenderer);
    SDL_SetRenderTarget(gRenderer, sManorFloorTex);

    // 0. Moonlit Night Manor Grounds
    SDL_SetRenderDrawColor(gRenderer, 14, 21, 34, 255);
    SDL_RenderClear(gRenderer);

    static const int trees[6][2] = {{85, 1080}, {140, 1280}, {110, 1440}, {2335, 340}, {2315, 760}, {2325, 1120}};
    for (int i = 0; i < 6; ++i) {
        fillCircle(trees[i][0], trees[i][1], 52, {20, 32, 48, 255});
        strokeCircle(trees[i][0], trees[i][1], 52, {9, 16, 25, 255}, 3);
    }
    // Lower manor facade windows
    fillRectF(660, 1500, 1540, 95, {30, 39, 54, 255});
    for (int wx = 720; wx <= 2120; wx += 155) {
        fillRectF((float)wx, 1525, 58, 55, {18, 22, 30, 255});
        fillRectF((float)(wx + 5), 1530, 21, 21, {76, 63, 38, 255});
        fillRectF((float)(wx + 32), 1530, 21, 21, {76, 63, 38, 255});
        fillRectF((float)(wx + 5), 1555, 21, 21, {76, 63, 38, 255});
        fillRectF((float)(wx + 32), 1555, 21, 21, {76, 63, 38, 255});
    }

    // 1. Observatory
    drawWoodPlanksRaw(200, 120, 660, 400, {76, 52, 36, 255}, {0, 0, 0, 64}, 24);
    fillCircle(270, 325, 165, {95, 65, 44, 255});
    strokeCircle(270, 325, 165, {28, 18, 13, 255}, 3);
    fillCircle(270, 325, 125, {122, 83, 55, 255});
    strokeCircle(270, 325, 125, {28, 18, 13, 255}, 3);
    drawCarpetRaw(470, 195, 360, 290, {123, 24, 37, 255}, {163, 51, 61, 255});
    drawWainscotingRaw(200, 120, 650, 48, {75, 56, 40, 255}, {47, 33, 22, 255});
    drawWallPictureRaw(495, 126, 56, 32, {181, 141, 61, 255}, {36, 52, 77, 255}, false);
    drawWallPictureRaw(640, 126, 56, 32, {181, 141, 61, 255}, {58, 40, 68, 255}, true);

    // 2. Upper Corridor
    drawWoodPlanksRaw(860, 120, 700, 240, {75, 51, 34, 255}, {0, 0, 0, 56}, 22);
    drawCarpetRaw(860, 205, 700, 115, {131, 24, 39, 255}, {181, 60, 69, 255});
    drawWainscotingRaw(870, 120, 680, 48, {81, 58, 41, 255}, {48, 32, 22, 255});
    drawWallPictureRaw(960, 126, 44, 34, {197, 157, 69, 255}, {43, 56, 76, 255}, true);
    drawWallPictureRaw(1160, 126, 58, 34, {197, 157, 69, 255}, {45, 67, 50, 255}, false);
    drawWallPictureRaw(1390, 126, 44, 34, {197, 157, 69, 255}, {76, 43, 53, 255}, true);

    // 3. Study
    drawWoodPlanksRaw(1560, 120, 420, 440, {74, 48, 34, 255}, {0, 0, 0, 60}, 24);
    drawCarpetRaw(1595, 185, 345, 345, {138, 27, 43, 255}, {178, 55, 67, 255});
    drawWainscotingRaw(1570, 120, 400, 48, {71, 53, 40, 255}, {45, 31, 22, 255});
    fillRectF(1710, 124, 115, 42, {92, 59, 34, 255});
    strokeRectF(1710, 124, 115, 42, {23, 16, 12, 255}, 2);
    static const SDL_Color bookCols[5] = {{166,58,58,255},{58,110,165,255},{201,162,39,255},{74,124,89,255},{123,75,148,255}};
    for (int bx = 1716; bx < 1816; bx += 11) {
        SDL_Color bc = bookCols[(bx / 11) % 5];
        fillRectF((float)bx, 130, 8, 13, bc);
        fillRectF((float)bx, 147, 8, 13, bc);
    }
    // Fuse box (Lights Sabotage Repair Point)
    fillRectF(1622, 132, 34, 34, {100, 116, 139, 255});
    strokeRectF(1622, 132, 34, 34, {15, 23, 42, 255}, 2);
    fillTriangle(1641, 136, 1632, 150, 1642, 150, {250, 204, 21, 255});
    fillTriangle(1636, 162, 1647, 147, 1637, 147, {250, 204, 21, 255});

    // 4. Stage / Mirror Hall
    drawWoodPlanksRaw(1980, 160, 280, 420, {55, 73, 99, 255}, {10, 18, 30, 88}, 26);
    drawWainscotingRaw(1990, 160, 270, 42, {42, 57, 80, 255}, {27, 38, 56, 255});
    static const int shards[5][2] = {{2030, 310}, {2065, 445}, {2185, 480}, {2145, 260}, {2200, 330}};
    for (int i = 0; i < 5; ++i) {
        fillTriangle(shards[i][0], shards[i][1], shards[i][0] + 18, shards[i][1] + 6, shards[i][0] + 7, shards[i][1] + 19, {186, 230, 253, 115});
    }

    // 5. Gallery
    drawWoodPlanksRaw(160, 520, 680, 400, {153, 120, 52, 255}, {50, 35, 10, 56}, 26);
    fillCircle(225, 720, 145, {63, 50, 36, 255});
    strokeCircle(225, 720, 145, {27, 20, 14, 255}, 3);
    drawWainscotingRaw(170, 520, 660, 52, {108, 86, 44, 255}, {64, 49, 24, 255});
    drawWallPictureRaw(360, 528, 48, 36, {212, 175, 55, 255}, {61, 90, 88, 255}, true);
    drawWallPictureRaw(440, 528, 48, 36, {212, 175, 55, 255}, {82, 54, 76, 255}, false);
    drawWallPictureRaw(680, 528, 52, 36, {212, 175, 55, 255}, {58, 77, 57, 255}, true);
    drawWallPictureRaw(755, 528, 48, 36, {212, 175, 55, 255}, {79, 60, 45, 255}, false);

    // 6. Bar
    drawWoodPlanksRaw(860, 360, 320, 330, {92, 39, 50, 255}, {0, 0, 0, 66}, 24);
    drawWainscotingRaw(870, 360, 300, 44, {75, 45, 34, 255}, {43, 25, 18, 255});

    // 7. Courtyard
    fillRectF(1180, 360, 380, 330, {43, 48, 58, 255});
    setCol({0, 0, 0, 86});
    for (int cy = 360; cy < 690; cy += 34) {
        int off = ((cy / 34) % 2) ? 12 : 0;
        for (int cx = 1180; cx < 1560; cx += 38) {
            SDL_Rect tr = {cx + off, cy, 38, 34};
            SDL_RenderDrawRect(gRenderer, &tr);
        }
    }
    fillRectF(1190, 370, 360, 76, {60, 67, 82, 255});
    drawThickLineF(1190, 446, 1550, 446, {22, 25, 32, 255}, 3);

    // 8. Billiard Room
    drawWoodPlanksRaw(840, 690, 720, 360, {84, 56, 37, 255}, {0, 0, 0, 60}, 24);
    drawCarpetRaw(1020, 735, 450, 275, {125, 24, 38, 255}, {170, 55, 65, 255});
    drawWainscotingRaw(850, 690, 700, 44, {77, 53, 35, 255}, {43, 28, 18, 255});
    fillRectF(1165, 696, 86, 36, {92, 59, 34, 255});
    strokeRectF(1165, 696, 86, 36, {24, 16, 12, 255}, 2);
    for (int qx = 1178; qx <= 1238; qx += 12) {
        drawThickLineF((float)qx, 699, (float)qx, 729, {217, 179, 124, 255}, 2);
    }

    // 9. Master Bedroom + Checkerboard Bathroom
    drawWoodPlanksRaw(1560, 560, 350, 490, {98, 67, 42, 255}, {0, 0, 0, 56}, 24);
    drawCarpetRaw(1690, 560, 125, 165, {131, 24, 39, 255}, {177, 60, 69, 255});
    drawCarpetRaw(1575, 795, 185, 180, {89, 72, 54, 255}, {140, 114, 83, 255});
    for (int bx2 = 1920; bx2 < 2180; bx2 += 26) {
        for (int by2 = 570; by2 < 1045; by2 += 26) {
            SDL_Color tc = (((bx2 / 26) + (by2 / 26)) % 2 == 0) ? SDL_Color{223, 212, 190, 255} : SDL_Color{200, 186, 159, 255};
            fillRectF((float)bx2, (float)by2, 26, 26, tc);
        }
    }
    drawWainscotingRaw(1920, 560, 260, 44, {133, 122, 103, 255}, {90, 81, 67, 255});

    // 10. Attic
    drawWoodPlanksRaw(260, 920, 420, 480, {90, 61, 40, 255}, {0, 0, 0, 82}, 22);
    drawWainscotingRaw(260, 920, 410, 46, {70, 47, 30, 255}, {43, 28, 18, 255});
    setCol({226, 232, 240, 90});
    for (int wa = 0; wa <= 5; ++wa) {
        float ang = (float)wa / 5.0f * 1.5707963f;
        SDL_RenderDrawLine(gRenderer, 260, 925, 260 + (int)(std::cos(ang) * 75), 925 + (int)(std::sin(ang) * 75));
    }

    // 11. Lower Corridor + Grand Stairwell Balcony
    drawWoodPlanksRaw(680, 1050, 1000, 190, {79, 52, 34, 255}, {0, 0, 0, 56}, 22);
    drawCarpetRaw(690, 1110, 980, 96, {138, 24, 40, 255}, {186, 60, 71, 255});
    drawWainscotingRaw(690, 1050, 980, 42, {81, 57, 38, 255}, {47, 31, 20, 255});

    fillRectF(kStairwellBalcony.x, kStairwellBalcony.y, kStairwellBalcony.w, kStairwellBalcony.h, {25, 18, 16, 255});
    for (int st = 0; st < 8; ++st) {
        SDL_Color sc = (st % 2 == 0) ? SDL_Color{71, 48, 33, 255} : SDL_Color{58, 38, 25, 255};
        fillRectF((float)(1110 + st * 14), (float)(1270 + st * 22), 160, 22, sc);
        fillRectF((float)(1480 - st * 14), (float)(1270 + st * 22), 160, 22, sc);
    }
    fillCircle(1380, 1340, 78, {250, 204, 21, 32});
    strokeCircle(1380, 1340, 38, {202, 154, 46, 255}, 4);
    for (int ca = 0; ca < 6; ++ca) {
        float cang = (float)ca / 6.0f * 6.2831853f;
        fillCircle(1380 + (int)(std::cos(cang) * 38), 1340 + (int)(std::sin(cang) * 38), 6, {254, 240, 138, 255});
    }
    fillRectF(1080, 1226, 600, 18, {92, 57, 33, 255});
    strokeRectF(1080, 1226, 600, 18, {26, 16, 10, 255}, 2);
    for (int rx = 1096; rx < 1670; rx += 22) {
        fillRectF((float)rx, 1244, 6, 18, {58, 34, 19, 255});
    }

    // 12. Guest Room
    drawWoodPlanksRaw(680, 1240, 400, 250, {102, 54, 45, 255}, {0, 0, 0, 56}, 24);
    drawCarpetRaw(735, 1280, 240, 175, {156, 130, 96, 255}, {194, 169, 133, 255});
    drawWainscotingRaw(690, 1240, 380, 44, {75, 44, 37, 255}, {45, 25, 20, 255});
    drawWallPictureRaw(725, 1246, 46, 32, {194, 155, 63, 255}, {39, 55, 77, 255}, true);
    drawWallPictureRaw(975, 1246, 46, 32, {194, 155, 63, 255}, {69, 51, 40, 255}, false);

    // 13. Tea Room
    drawWoodPlanksRaw(1680, 1180, 500, 310, {94, 42, 52, 255}, {0, 0, 0, 56}, 24);
    drawCarpetRaw(1745, 1230, 380, 225, {125, 34, 54, 255}, {184, 69, 86, 255});
    drawWainscotingRaw(1690, 1180, 480, 44, {78, 45, 52, 255}, {44, 23, 28, 255});
    drawWallPictureRaw(1740, 1186, 54, 32, {212, 175, 55, 255}, {49, 78, 68, 255}, false);
    drawWallPictureRaw(2040, 1186, 54, 32, {212, 175, 55, 255}, {76, 44, 66, 255}, true);

    // Subtle North wall drop shadows
    for (int i = 0; i < kWallCount; ++i) {
        if (!kWalls[i].transparent) {
            fillRectF(kWalls[i].x, kWalls[i].y + kWalls[i].h, kWalls[i].w, 12, {0, 0, 0, 46});
        }
    }

    SDL_SetRenderTarget(gRenderer, prevTarget);
    return sManorFloorTex;
}

inline SDL_Texture* getLobbyFloorTexture() {
    if (sLobbyFloorTex) return sLobbyFloorTex;
    SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "1");
    sLobbyFloorTex = SDL_CreateTexture(gRenderer, SDL_PIXELFORMAT_RGBA8888, SDL_TEXTUREACCESS_TARGET, LOBBY_W, LOBBY_H);
    if (!sLobbyFloorTex) return nullptr;

    SDL_Texture* prevTarget = SDL_GetRenderTarget(gRenderer);
    SDL_SetRenderTarget(gRenderer, sLobbyFloorTex);

    // Deep purple floating void
    SDL_SetRenderDrawColor(gRenderer, 15, 7, 26, 255);
    SDL_RenderClear(gRenderer);
    fillEllipse(LOBBY_W / 2, LOBBY_H / 2, 520, 350, {42, 22, 68, 255});

    // Floating purple cliff silhouette under lodge
    fillRectF(96, 115, 908, 535, {91, 33, 182, 255});
    fillTriangle(96, 648, 220, 695, 440, 648, {91, 33, 182, 255});
    fillTriangle(440, 648, 680, 705, 910, 648, {91, 33, 182, 255});

    // Main Lobby Room Floor
    fillRectF(120, 110, 860, 520, {58, 46, 77, 255});
    fillEllipse(565, 375, 220, 130, {108, 67, 39, 255});
    strokeEllipse(565, 375, 220, 130, {42, 25, 14, 255}, 4);

    // Wardrobe / Locker Room Floor (bottom-left)
    drawWoodPlanksRaw(120, 405, 232, 225, {116, 92, 80, 255}, {0, 0, 0, 56}, 22);
    for (int lx = 138; lx < 325; lx += 36) {
        fillRectF((float)lx, 412, 32, 46, {91, 85, 99, 255});
        strokeRectF((float)lx, 412, 32, 46, {26, 22, 33, 255}, 2);
        fillRectF((float)(lx + 6), 420, 20, 4, {46, 42, 53, 255});
        fillRectF((float)(lx + 6), 428, 20, 4, {46, 42, 53, 255});
    }
    // Wardrobe Zone Highlight (ZERO Emoji!)
    fillRectF(160, 485, 155, 100, {250, 204, 21, 46});
    strokeRectF(160, 485, 155, 100, {250, 204, 21, 165}, 2);
    drawCachedText(gFontSmall, 0, "[换装 / 配色间]", 237, 525, {254, 240, 138, 255}, true, false);

    // Back wall wainscoting
    fillRectF(120, 110, 860, 68, {76, 59, 100, 255});
    strokeRectF(120, 110, 860, 68, {23, 17, 34, 255}, 3);

    // Scattered notes
    static const int notes[4][2] = {{360, 210}, {720, 240}, {755, 485}, {430, 560}};
    static const SDL_Color noteCols[4] = {{253,224,71,255},{249,168,212,255},{147,197,253,255},{134,239,172,255}};
    for (int i = 0; i < 4; ++i) {
        fillRectF((float)(notes[i][0] - 10), (float)(notes[i][1] - 7), 20, 14, noteCols[i]);
        strokeRectF((float)(notes[i][0] - 10), (float)(notes[i][1] - 7), 20, 14, {30, 27, 46, 255}, 1);
    }

    SDL_SetRenderTarget(gRenderer, prevTarget);
    return sLobbyFloorTex;
}

// ── Camera Projection Helpers ──
struct Camera2D {
    float x = 550.0f;
    float y = 370.0f;
    float zoom = 1.0f;
    int viewW = 1280;
    int viewH = 720;

    float sx(float wx) const { return (wx - x) * zoom + viewW * 0.5f; }
    float sy(float wy) const { return (wy - y) * zoom + viewH * 0.5f; }
};

// ── Draw Y-Sorted Props in Screen Space ──
inline void drawPropScreen(const PropDef& p, const Camera2D& cam, float timeSec) {
    float cx = cam.sx(p.x);
    float cy = cam.sy(p.y);
    float z = cam.zoom;
    // Frustum cull
    if (cx < -220 || cx > cam.viewW + 220 || cy < -220 || cy > cam.viewH + 220) return;

    auto rFill = [&](float dx, float dy, float w, float h, SDL_Color c) {
        fillRectF(cx + dx * z, cy + dy * z, w * z, h * z, c);
    };
    auto rStroke = [&](float dx, float dy, float w, float h, SDL_Color c, int th = 2) {
        strokeRectF(cx + dx * z, cy + dy * z, w * z, h * z, c, std::max(1, (int)std::round(th * z)));
    };
    auto cFill = [&](float dx, float dy, float rad, SDL_Color c) {
        fillCircle((int)std::round(cx + dx * z), (int)std::round(cy + dy * z), std::max(1, (int)std::round(rad * z)), c);
    };
    auto cStroke = [&](float dx, float dy, float rad, SDL_Color c, int th = 2) {
        strokeCircle((int)std::round(cx + dx * z), (int)std::round(cy + dy * z), std::max(1, (int)std::round(rad * z)), c, std::max(1, (int)std::round(th * z)));
    };
    auto eFill = [&](float dx, float dy, float rx, float ry, SDL_Color c) {
        fillEllipse((int)std::round(cx + dx * z), (int)std::round(cy + dy * z), std::max(1, (int)std::round(rx * z)), std::max(1, (int)std::round(ry * z)), c);
    };

    switch (p.kind) {
        case PK_BILLIARDS: {
            rFill(-102, -44, 204, 104, {0, 0, 0, 86});
            rFill(-100, -50, 200, 98, {90, 50, 27, 255});
            rStroke(-100, -50, 200, 98, {21, 14, 10, 255}, 3);
            rFill(-86, -36, 172, 70, {29, 122, 66, 255});
            rStroke(-86, -36, 172, 70, {21, 14, 10, 255}, 2);
            static const float pks[6][2] = {{-86,-36},{0,-37},{86,-36},{-86,34},{0,35},{86,34}};
            for (int i = 0; i < 6; ++i) cFill(pks[i][0], pks[i][1], 7, {14, 18, 16, 255});
            static const float bls[7][2] = {{-45,0},{-56,-7},{-56,7},{-67,-14},{-67,0},{-67,14},{36,2}};
            static const SDL_Color bcs[7] = {{239,68,68,255},{250,204,21,255},{34,197,94,255},{59,130,246,255},{17,24,39,255},{249,115,22,255},{255,255,255,255}};
            for (int i = 0; i < 7; ++i) {
                cFill(bls[i][0], bls[i][1], 5.5f, bcs[i]);
                cStroke(bls[i][0], bls[i][1], 5.5f, {17, 17, 17, 255}, 1);
            }
            drawThickLineF(cx + 8 * z, cy - 16 * z, cx + 88 * z, cy - 22 * z, {226, 192, 141, 255}, 3);
            break;
        }
        case PK_PIANO: {
            rFill(-68, -45, 134, 108, {0, 0, 0, 90});
            rFill(-66, -52, 122, 104, {43, 29, 23, 255});
            rStroke(-66, -52, 122, 104, {16, 10, 8, 255}, 3);
            rFill(36, -44, 16, 48, {248, 250, 252, 255});
            rStroke(36, -44, 16, 48, {17, 17, 17, 255}, 2);
            for (int ky = -40; ky <= -4; ky += 8) rFill(36, (float)ky, 9, 4, {17, 17, 17, 255});
            rFill(58, -32, 22, 30, {143, 29, 44, 255});
            rStroke(58, -32, 22, 30, {21, 10, 10, 255}, 2);
            break;
        }
        case PK_TREX: {
            // T-Rex Dinosaur Skeleton Fossil in Gallery
            drawThickLineF(cx + 12 * z, cy - 82 * z, cx - 32 * z, cy - 12 * z, {217, 205, 184, 255}, 10);
            drawThickLineF(cx - 32 * z, cy - 12 * z, cx - 24 * z, cy + 56 * z, {217, 205, 184, 255}, 10);
            drawThickLineF(cx - 24 * z, cy + 56 * z, cx + 36 * z, cy + 98 * z, {217, 205, 184, 255}, 8);
            for (int r = 0; r < 6; ++r) {
                float ry = -46.0f + r * 17.0f;
                drawThickLineF(cx - 26 * z, cy + ry * z, cx + (12 - r * 2) * z, cy + (ry + 8) * z, {230, 220, 200, 255}, 5);
            }
            drawThickLineF(cx - 16 * z, cy + 38 * z, cx + 24 * z, cy + 52 * z, {230, 220, 200, 255}, 7);
            drawThickLineF(cx + 24 * z, cy + 52 * z, cx + 12 * z, cy + 84 * z, {230, 220, 200, 255}, 7);
            eFill(18, -95, 42, 28, {235, 227, 208, 255});
            strokeEllipse((int)(cx + 18 * z), (int)(cy - 95 * z), (int)(42 * z), (int)(28 * z), {26, 20, 16, 255}, 3);
            eFill(12, -102, 11, 9, {43, 33, 26, 255});
            for (int tt = 0; tt < 5; ++tt) {
                fillTriangle((int)(cx + (8 + tt * 9) * z), (int)(cy - 72 * z),
                             (int)(cx + (12 + tt * 9) * z), (int)(cy - 61 * z),
                             (int)(cx + (16 + tt * 9) * z), (int)(cy - 72 * z), {255, 248, 235, 255});
            }
            break;
        }
        case PK_GLASS_CASE: {
            rFill(-38, -25, 76, 70, {0, 0, 0, 76});
            rFill(-36, 8, 72, 34, {92, 59, 32, 255});
            rStroke(-36, 8, 72, 34, {21, 14, 10, 255}, 2);
            cFill(0, -8, 16, {212, 175, 55, 255});
            cStroke(0, -8, 16, {21, 14, 10, 255}, 2);
            rFill(-32, -38, 64, 52, {186, 230, 253, 72});
            rStroke(-32, -38, 64, 52, {148, 163, 184, 255}, 2);
            break;
        }
        case PK_ORRERY: {
            cFill(0, 0, 54, {108, 72, 41, 255});
            cStroke(0, 0, 54, {26, 17, 11, 255}, 3);
            cStroke(0, 0, 40, {212, 175, 55, 255}, 2);
            cStroke(0, 0, 24, {212, 175, 55, 255}, 2);
            cFill(0, 0, 11, {250, 204, 21, 255});
            float a1 = timeSec * 0.8f, a2 = -timeSec * 0.5f + 2.1f;
            cFill(std::cos(a1) * 24.0f, std::sin(a1) * 24.0f, 6, {56, 189, 248, 255});
            cFill(std::cos(a2) * 40.0f, std::sin(a2) * 40.0f, 7.5f, {249, 115, 22, 255});
            break;
        }
        case PK_TELESCOPE: {
            drawThickLineF(cx - 52 * z, cy + 20 * z, cx + 52 * z, cy - 22 * z, {176, 137, 66, 255}, (int)(32 * z));
            cFill(-52, 20, 18, {56, 189, 248, 255});
            cStroke(-52, 20, 18, {26, 17, 10, 255}, 3);
            break;
        }
        case PK_FOUNTAIN: {
            cFill(0, 0, 54, {75, 85, 99, 255});
            cStroke(0, 0, 54, {17, 24, 39, 255}, 3);
            cFill(0, 0, 43, {29, 78, 216, 255});
            cFill(0, 0, 26, {96, 165, 250, 255});
            float rr = 14.0f + std::fmod(timeSec * 22.0f, 26.0f);
            Uint8 ra = (Uint8)std::max(0, std::min(255, (int)((1.0f - rr / 44.0f) * 210.0f)));
            cStroke(0, 0, rr, {191, 219, 254, ra}, 2);
            cFill(0, -4, 13, {147, 197, 253, 255});
            cStroke(0, -4, 13, {30, 58, 138, 255}, 2);
            break;
        }
        case PK_BAR_COUNTER: {
            drawRoundedRectFill((int)(cx - 62 * z), (int)(cy - 62 * z), (int)(100 * z), (int)(130 * z), (int)(14 * z), {108, 52, 31, 255});
            drawRoundedRectOutline((int)(cx - 62 * z), (int)(cy - 62 * z), (int)(100 * z), (int)(130 * z), (int)(14 * z), {24, 13, 8, 255}, 3);
            rFill(-54, -50, 62, 106, {72, 33, 18, 255});
            for (int sy = -38; sy <= 42; sy += 38) {
                cFill(52, (float)sy, 13, {153, 27, 27, 255});
                cStroke(52, (float)sy, 13, {26, 10, 10, 255}, 2);
            }
            break;
        }
        case PK_STUDY_DESK: {
            rFill(-74, -38, 148, 76, {92, 57, 33, 255});
            rStroke(-74, -38, 148, 76, {21, 14, 10, 255}, 3);
            rFill(-55, -20, 26, 20, {241, 245, 249, 255});
            rFill(22, -14, 24, 18, {241, 245, 249, 255});
            cStroke(-4, -6, 16, {203, 213, 225, 255}, 3);
            break;
        }
        case PK_MIRROR: {
            drawRoundedRectFill((int)(cx - 36 * z), (int)(cy - 62 * z), (int)(72 * z), (int)(114 * z), (int)(14 * z), {124, 90, 43, 255});
            drawRoundedRectOutline((int)(cx - 36 * z), (int)(cy - 62 * z), (int)(72 * z), (int)(114 * z), (int)(14 * z), {21, 17, 24, 255}, 3);
            drawRoundedRectFill((int)(cx - 27 * z), (int)(cy - 53 * z), (int)(54 * z), (int)(96 * z), (int)(10 * z), {96, 165, 250, 255});
            drawThickLineF(cx - 16 * z, cy - 25 * z, cx + 5 * z, cy + 4 * z, {224, 242, 254, 255}, 2);
            drawThickLineF(cx + 5 * z, cy + 4 * z, cx + 18 * z, cy - 10 * z, {224, 242, 254, 255}, 2);
            break;
        }
        case PK_FIREPLACE: {
            rFill(-28, -55, 56, 110, {87, 60, 46, 255});
            rStroke(-28, -55, 56, 110, {22, 13, 10, 255}, 3);
            float fl = 0.85f + std::sin(timeSec * 9.0f) * 0.15f;
            cFill(-28, 0, 42, {251, 146, 60, (Uint8)(68 * fl)});
            cFill(-14, 0, 13 * fl, {249, 115, 22, 255});
            cFill(-14, 0, 7 * fl, {253, 224, 71, 255});
            break;
        }
        case PK_BED_MASTER:
        case PK_BED_GUEST: {
            rFill(-74, -62, 148, 126, {77, 47, 26, 255});
            rStroke(-74, -62, 148, 126, {21, 13, 8, 255}, 3);
            SDL_Color blk = (p.kind == PK_BED_MASTER) ? SDL_Color{124, 107, 58, 255} : SDL_Color{124, 96, 72, 255};
            rFill(-42, -54, 108, 110, blk);
            rStroke(-42, -54, 108, 110, {21, 13, 8, 255}, 2);
            rFill(-66, -48, 22, 42, {231, 223, 209, 255}); rStroke(-66, -48, 22, 42, {21, 13, 8, 255}, 2);
            rFill(-66, 4, 22, 42, {231, 223, 209, 255});   rStroke(-66, 4, 22, 42, {21, 13, 8, 255}, 2);
            break;
        }
        case PK_BATHTUB: {
            drawRoundedRectFill((int)(cx - 64 * z), (int)(cy - 34 * z), (int)(128 * z), (int)(68 * z), (int)(20 * z), {229, 220, 203, 255});
            drawRoundedRectOutline((int)(cx - 64 * z), (int)(cy - 34 * z), (int)(128 * z), (int)(68 * z), (int)(20 * z), {30, 27, 24, 255}, 3);
            drawRoundedRectFill((int)(cx - 52 * z), (int)(cy - 24 * z), (int)(104 * z), (int)(48 * z), (int)(14 * z), {147, 197, 253, 255});
            break;
        }
        case PK_BATH_SINK: {
            cFill(0, 0, 26, {229, 220, 203, 255});
            cStroke(0, 0, 26, {30, 27, 24, 255}, 2);
            cFill(0, 0, 14, {186, 230, 253, 255});
            break;
        }
        case PK_ATTIC_CRATES: {
            rFill(-46, -42, 52, 52, {122, 82, 48, 255});
            rStroke(-46, -42, 52, 52, {26, 17, 9, 255}, 2);
            drawThickLineF(cx - 46 * z, cy - 42 * z, cx + 6 * z, cy + 10 * z, {26, 17, 9, 255}, 2);
            rFill(2, -20, 44, 52, {105, 67, 36, 255});
            rStroke(2, -20, 44, 52, {26, 17, 9, 255}, 2);
            break;
        }
        case PK_BUFFET_BUSH: {
            rFill(-58, -22, 116, 44, {92, 55, 32, 255});
            rStroke(-58, -22, 116, 44, {22, 13, 8, 255}, 2);
            cFill(-32, -6, 9, {226, 232, 240, 255}); cStroke(-32, -6, 9, {22, 13, 8, 255}, 2);
            cFill(24, -12, 20, {77, 124, 43, 255}); cStroke(24, -12, 20, {22, 13, 8, 255}, 2);
            cFill(17, -18, 4.5f, {192, 132, 252, 255});
            cFill(31, -8, 4.5f, {192, 132, 252, 255});
            break;
        }
        case PK_MEETING_BELL: {
            cFill(0, 0, 26, {92, 43, 41, 255});
            cStroke(0, 0, 26, {22, 12, 11, 255}, 3);
            cFill(0, -6, 15, {250, 204, 21, 255});
            cStroke(0, -6, 15, {22, 12, 11, 255}, 2);
            cFill(-4, -10, 4.5f, {254, 240, 138, 255});
            break;
        }
        case PK_KNIGHT_ARMOR: {
            drawRoundedRectFill((int)(cx - 18 * z), (int)(cy - 36 * z), (int)(36 * z), (int)(54 * z), (int)(8 * z), {71, 85, 105, 255});
            drawRoundedRectOutline((int)(cx - 18 * z), (int)(cy - 36 * z), (int)(36 * z), (int)(54 * z), (int)(8 * z), {15, 23, 42, 255}, 2);
            cFill(0, -42, 15, {100, 116, 139, 255});
            cStroke(0, -42, 15, {15, 23, 42, 255}, 2);
            rFill(-9, -45, 18, 4, {15, 23, 42, 255});
            eFill(0, -59, 6, 9, {99, 102, 241, 255});
            break;
        }
        case PK_CANDELABRA: {
            rFill(-22, -18, 44, 38, {92, 57, 32, 255});
            rStroke(-22, -18, 44, 38, {22, 13, 8, 255}, 2);
            drawThickLineF(cx, cy + 4 * z, cx, cy - 26 * z, {234, 179, 8, 255}, 3);
            drawThickLineF(cx - 14 * z, cy - 14 * z, cx + 14 * z, cy - 14 * z, {234, 179, 8, 255}, 3);
            float flick = 4.5f + std::sin(timeSec * 12.0f) * 1.2f;
            cFill(-14, -24, flick, {253, 224, 71, 255});
            cFill(0, -30, flick, {253, 224, 71, 255});
            cFill(14, -24, flick, {253, 224, 71, 255});
            break;
        }
        case PK_TEA_SOFA: {
            drawRoundedRectFill((int)(cx - 58 * z), (int)(cy - 11 * z), (int)(116 * z), (int)(28 * z), (int)(7 * z), {0, 0, 0, 72});
            drawRoundedRectFill((int)(cx - 56 * z), (int)(cy - 14 * z), (int)(112 * z), (int)(26 * z), (int)(7 * z), {77, 93, 43, 255});
            drawRoundedRectOutline((int)(cx - 56 * z), (int)(cy - 14 * z), (int)(112 * z), (int)(26 * z), (int)(7 * z), {21, 26, 12, 255}, 2);
            drawRoundedRectFill((int)(cx - 48 * z), (int)(cy - 9 * z), (int)(96 * z), (int)(15 * z), (int)(4 * z), {98, 118, 55, 255});
            break;
        }
        case PK_TEA_TABLE: {
            drawRoundedRectFill((int)(cx - 84 * z), (int)(cy - 30 * z), (int)(168 * z), (int)(78 * z), (int)(8 * z), {0, 0, 0, 82});
            drawRoundedRectFill((int)(cx - 82 * z), (int)(cy - 36 * z), (int)(164 * z), (int)(76 * z), (int)(8 * z), {92, 50, 28, 255});
            drawRoundedRectOutline((int)(cx - 82 * z), (int)(cy - 36 * z), (int)(164 * z), (int)(76 * z), (int)(8 * z), {21, 26, 12, 255}, 3);
            rFill(-66, -20, 132, 44, {241, 232, 214, 255});
            cFill(0, 0, 16, {244, 114, 182, 255}); cStroke(0, 0, 16, {21, 26, 12, 255}, 2);
            cFill(0, -3, 9, {254, 249, 195, 255});
            cFill(-42, -4, 7, {255, 255, 255, 255}); cStroke(-42, -4, 7, {21, 26, 12, 255}, 1);
            cFill(42, 4, 7, {255, 255, 255, 255}); cStroke(42, 4, 7, {21, 26, 12, 255}, 1);
            break;
        }
        case PK_LOBBY_STATUE: {
            eFill(0, 8, 68, 52, {0, 0, 0, 86});
            eFill(0, 0, 64, 52, {89, 80, 102, 255});
            strokeEllipse((int)cx, (int)cy, (int)(64 * z), (int)(52 * z), {20, 16, 26, 255}, 3);
            cFill(0, -42, 46, {122, 111, 138, 255});
            cStroke(0, -42, 46, {20, 16, 26, 255}, 3);
            float lg = 0.8f + std::sin(timeSec * 4.0f) * 0.2f;
            cFill(12, 12, 42, {251, 191, 36, (Uint8)(85 * lg)});
            rFill(0, 0, 24, 28, {251, 191, 36, 255});
            rStroke(0, 0, 24, 28, {20, 16, 26, 255}, 2);
            break;
        }
        case PK_LOBBY_DESK: {
            rFill(-84, -34, 168, 84, {0, 0, 0, 86});
            rFill(-78, 30, 156, 16, {77, 47, 34, 255}); rStroke(-78, 30, 156, 16, {24, 16, 24, 255}, 2);
            rFill(-80, -38, 160, 74, {110, 71, 54, 255}); rStroke(-80, -38, 160, 74, {24, 16, 24, 255}, 3);
            rFill(-24, -26, 48, 34, {51, 65, 85, 255}); rStroke(-24, -26, 48, 34, {24, 16, 24, 255}, 2);
            rFill(-18, -20, 36, 20, {56, 189, 248, 255});
            break;
        }
        case PK_LOBBY_TABLE: {
            rFill(-68, -26, 136, 68, {0, 0, 0, 80});
            rFill(-62, 24, 124, 14, {70, 55, 82, 255}); rStroke(-62, 24, 124, 14, {24, 16, 30, 255}, 2);
            rFill(-64, -30, 128, 58, {93, 76, 104, 255}); rStroke(-64, -30, 128, 58, {24, 16, 30, 255}, 2);
            rFill(-36, -16, 28, 22, {226, 232, 240, 255});
            rFill(12, -10, 24, 20, {226, 232, 240, 255});
            break;
        }
        case PK_LOBBY_ORGAN: {
            rFill(-58, -44, 116, 104, {0, 0, 0, 86});
            rFill(-54, -48, 108, 96, {92, 57, 33, 255}); rStroke(-54, -48, 108, 96, {24, 16, 24, 255}, 3);
            rFill(-30, 8, 60, 18, {250, 204, 21, 255}); rStroke(-30, 8, 60, 18, {24, 16, 24, 255}, 2);
            break;
        }
    }
}

// ── Draw Wall Top Caps, Doors & Lobby Digital Code Board ──
inline void drawWallTopsScreen(const Camera2D& cam, bool isLobby, uint32_t nowMs, const uint32_t doorLockUntil[kDoorCount], const std::string& roomCode, bool hideCode) {
    const RectF* walls = isLobby ? kLobbyWalls : kWalls;
    int wCnt = isLobby ? kLobbyWallCount : kWallCount;
    SDL_Color fillC = isLobby ? SDL_Color{26, 16, 38, 255} : SDL_Color{21, 17, 16, 255};
    SDL_Color edgeC = isLobby ? SDL_Color{59, 35, 88, 255} : SDL_Color{58, 46, 38, 255};
    for (int i = 0; i < wCnt; ++i) {
        if (walls[i].transparent || walls[i].colliderOnly) continue;
        float sx = cam.sx(walls[i].x), sy = cam.sy(walls[i].y);
        float sw = walls[i].w * cam.zoom, sh = walls[i].h * cam.zoom;
        if (sx + sw < -10 || sx > cam.viewW + 10 || sy + sh < -10 || sy > cam.viewH + 10) continue;
        fillRectF(sx, sy, sw, sh, fillC);
        strokeRectF(sx, sy, sw, sh, edgeC, 2);
    }
    if (isLobby) {
        float bx = cam.sx(435), by = cam.sy(118), bw = 240 * cam.zoom, bh = 48 * cam.zoom;
        fillRectF(bx, by, bw, bh, {30, 27, 46, 255});
        strokeRectF(bx, by, bw, bh, {124, 58, 237, 255}, 3);
        std::string shown = hideCode ? "******" : (roomCode.empty() ? "104826" : roomCode);
        drawCachedText(gFontLarge, 2, shown, (int)(bx + bw * 0.5f), (int)(by + bh * 0.18f), {248, 250, 252, 255}, true, false);
    } else if (doorLockUntil) {
        for (int i = 0; i < kDoorCount; ++i) {
            const auto& d = kDoors[i];
            float dx = cam.sx(d.x), dy = cam.sy(d.y), dw = d.w * cam.zoom, dh = d.h * cam.zoom;
            if (dx + dw < -10 || dx > cam.viewW + 10 || dy + dh < -10 || dy > cam.viewH + 10) continue;
            if (doorLockUntil[i] > nowMs) {
                fillRectF(dx, dy, dw, dh, {108, 54, 29, 255});
                strokeRectF(dx, dy, dw, dh, {248, 113, 113, 255}, 3);
                drawPadlockIcon((int)(dx + dw * 0.5f), (int)(dy + dh * 0.5f), std::max(6, (int)(8 * cam.zoom)), {254, 240, 138, 255});
            } else {
                if (d.vert) {
                    fillRectF(dx + 2, dy - 3, dw - 4, 8 * cam.zoom, {63, 39, 24, 255});
                    fillRectF(dx + 2, dy + dh - 5 * cam.zoom, dw - 4, 8 * cam.zoom, {63, 39, 24, 255});
                } else {
                    fillRectF(dx - 3, dy + 2, 8 * cam.zoom, dh - 4, {63, 39, 24, 255});
                    fillRectF(dx + dw - 5 * cam.zoom, dy + 2, 8 * cam.zoom, dh - 4, {63, 39, 24, 255});
                }
            }
        }
    }
}

// ── 320x180 Scanline-Rasterized 2D Raycast Visibility Shadow Overlay (60fps!) ──
static constexpr int SHADOW_W = 320;
static constexpr int SHADOW_H = 180;
static SDL_Texture* sShadowTex = nullptr;
static uint32_t sShadowPixels[SHADOW_W * SHADOW_H];

inline void renderVisibilityShadow(const Camera2D& cam, float eyeX, float eyeY, bool isGhost, bool isLobby, bool lightsOut, bool isDuck, bool birdwatcherActive, float lookAngle, uint32_t nowMs, const uint32_t doorLockUntil[kDoorCount]) {
    if (isGhost || isLobby) return;
    if (!sShadowTex) {
        SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "1");
        sShadowTex = SDL_CreateTexture(gRenderer, SDL_PIXELFORMAT_ABGR8888, SDL_TEXTUREACCESS_STREAMING, SHADOW_W, SHADOW_H);
        if (!sShadowTex) return;
        SDL_SetTextureBlendMode(sShadowTex, SDL_BLENDMODE_BLEND);
    }

    const float scaleX = (float)SHADOW_W / (float)cam.viewW;
    const float scaleY = (float)SHADOW_H / (float)cam.viewH;
    const float sx = cam.sx(eyeX) * scaleX;
    const float sy = cam.sy(eyeY) * scaleY;
    const Uint8 baseAlpha = lightsOut ? 245 : 224;
    const uint32_t darkPx = ((uint32_t)baseAlpha << 24) | ((uint32_t)13 << 16) | ((uint32_t)7 << 8) | 5u;

    for (int i = 0; i < SHADOW_W * SHADOW_H; ++i) sShadowPixels[i] = darkPx;

    auto setAlphaWithFalloff = [&](int x, int y, float dist, float innerR, float outerR) {
        if (dist >= outerR) return;
        float keep = 0.0f;
        if (dist > innerR) {
            keep = (dist - innerR) / std::max(1.0f, outerR - innerR);
            keep = keep * keep;
        }
        Uint8 a = (Uint8)(baseAlpha * keep);
        uint32_t& dst = sShadowPixels[y * SHADOW_W + x];
        Uint8 curA = (Uint8)((dst >> 24) & 0xFF);
        if (a < curA) {
            dst = ((uint32_t)a << 24) | ((uint32_t)13 << 16) | ((uint32_t)7 << 8) | 5u;
        }
    };

    if (birdwatcherActive) {
        // Birdwatcher: pierces walls in a narrow cone + small personal aura
        float bLen = 680.0f * cam.zoom * scaleX;
        float auraR = 78.0f * cam.zoom * scaleX;
        float spread = 0.32f;
        for (int y = 0; y < SHADOW_H; ++y) {
            float dy = (float)y - sy;
            for (int x = 0; x < SHADOW_W; ++x) {
                float dx = (float)x - sx;
                float d = std::hypot(dx, dy);
                if (d < auraR) {
                    setAlphaWithFalloff(x, y, d, auraR * 0.55f, auraR);
                } else if (d < bLen) {
                    float a = std::atan2(dy, dx);
                    float diff = std::fabs(std::atan2(std::sin(a - lookAngle), std::cos(a - lookAngle)));
                    if (diff < spread) {
                        float edgeFade = (diff > spread * 0.78f) ? ((diff - spread * 0.78f) / (spread * 0.22f)) : 0.0f;
                        float radFade = (d > bLen * 0.76f) ? ((d - bLen * 0.76f) / (bLen * 0.24f)) : 0.0f;
                        float keep = std::min(1.0f, std::max(edgeFade, radFade));
                        Uint8 alphaVal = (Uint8)(baseAlpha * keep);
                        sShadowPixels[y * SHADOW_W + x] = ((uint32_t)alphaVal << 24) | ((uint32_t)13 << 16) | ((uint32_t)7 << 8) | 5u;
                    }
                }
            }
        }
    } else {
        static std::vector<VisPt> poly;
        computeVisibilityPolygon(eyeX, eyeY, lightsOut ? 220.0f : 620.0f, nowMs, doorLockUntil, poly);
        int n = (int)poly.size();
        if (n >= 3) {
            static std::vector<Vec2> sp;
            sp.resize(n);
            float minY = (float)SHADOW_H, maxY = 0.0f;
            for (int i = 0; i < n; ++i) {
                sp[i].x = cam.sx(poly[i].x) * scaleX;
                sp[i].y = cam.sy(poly[i].y) * scaleY;
                if (sp[i].y < minY) minY = sp[i].y;
                if (sp[i].y > maxY) maxY = sp[i].y;
            }
            float visionR = (lightsOut ? 145.0f : (isDuck ? 460.0f : 390.0f)) * cam.zoom * scaleX;
            float innerR = visionR * 0.56f;
            int y0 = std::max(0, (int)std::floor(minY));
            int y1 = std::min(SHADOW_H - 1, (int)std::ceil(maxY));
            static std::vector<float> nodesX;
            for (int y = y0; y <= y1; ++y) {
                float fy = (float)y + 0.5f;
                nodesX.clear();
                for (int i = 0, j = n - 1; i < n; j = i++) {
                    float yi = sp[i].y, yj = sp[j].y;
                    if ((yi < fy && yj >= fy) || (yj < fy && yi >= fy)) {
                        float xInt = sp[i].x + (fy - yi) / (yj - yi) * (sp[j].x - sp[i].x);
                        nodesX.push_back(xInt);
                    }
                }
                std::sort(nodesX.begin(), nodesX.end());
                float dy = fy - sy;
                float dy2 = dy * dy;
                for (size_t k = 0; k + 1 < nodesX.size(); k += 2) {
                    int xStart = std::max(0, (int)std::floor(nodesX[k]));
                    int xEnd = std::min(SHADOW_W - 1, (int)std::ceil(nodesX[k + 1]));
                    for (int x = xStart; x <= xEnd; ++x) {
                        float dx = (float)x + 0.5f - sx;
                        float d = std::sqrt(dx * dx + dy2);
                        setAlphaWithFalloff(x, y, d, innerR, visionR);
                    }
                }
            }
        }
    }

    SDL_UpdateTexture(sShadowTex, nullptr, sShadowPixels, SHADOW_W * (int)sizeof(uint32_t));
    SDL_Rect dst = {0, 0, cam.viewW, cam.viewH};
    SDL_RenderCopy(gRenderer, sShadowTex, nullptr, &dst);
}

// ── Draw Mallard Manor Minimap Radar or Full Parchment Map ──
struct MapTaskPin { float x, y; bool done; };

inline void drawManorMap(int bx, int by, int bw, int bh, bool isFull, float meX, float meY, const std::vector<MapTaskPin>& tasks, const std::vector<Vec2>& sabPts, bool showEngPing, float engX, float engY, float timeSec) {
    SDL_Rect clip = {bx, by, bw, bh};
    SDL_RenderSetClipRect(gRenderer, &clip);

    if (isFull) {
        fillRectF((float)bx, (float)by, (float)bw, (float)bh, {43, 32, 25, 255});
        fillRectF((float)(bx + 8), (float)(by + 8), (float)(bw - 16), (float)(bh - 16), {201, 179, 143, 255});
        strokeRectF((float)(bx + 8), (float)(by + 8), (float)(bw - 16), (float)(bh - 16), {75, 52, 35, 255}, 4);
    } else {
        fillRectF((float)bx, (float)by, (float)bw, (float)bh, {29, 24, 21, 238});
    }

    float pad = isFull ? 24.0f : 4.0f;
    float sc = std::min((bw - pad * 2.0f) / (WORLD_W - 220.0f), (bh - pad * 2.0f) / (WORLD_H - 120.0f));
    float offX = bx + (bw - (WORLD_W - 220.0f) * sc) * 0.5f - 120.0f * sc;
    float offY = by + (bh - (WORLD_H - 120.0f) * sc) * 0.5f - 80.0f * sc;
    if (!isFull) {
        sc = (float)bw / 1050.0f;
        offX = bx + bw * 0.5f - meX * sc;
        offY = by + bh * 0.5f - meY * sc;
    }

    for (int i = 0; i < kRoomCount; ++i) {
        const auto& r = kRooms[i];
        float rx = r.x * sc + offX, ry = r.y * sc + offY, rw = r.w * sc, rh = r.h * sc;
        fillRectF(rx, ry, rw, rh, r.mapColor);
        strokeRectF(rx, ry, rw, rh, {28, 20, 16, 255}, isFull ? 2 : 1);
    }

    // Collect markers for anti-dot label nudging
    std::vector<Vec2> markerPts;
    for (const auto& tk : tasks) {
        if (tk.done) continue;
        float tx = tk.x * sc + offX, ty = tk.y * sc + offY;
        markerPts.push_back({tx, ty});
        fillCircle((int)tx, (int)ty, isFull ? 7 : 4, {250, 204, 21, 255});
        strokeCircle((int)tx, (int)ty, isFull ? 7 : 4, {26, 18, 10, 255}, 2);
    }

    // Active Sabotage markers
    float pulse = 0.65f + std::sin(timeSec * 8.0f) * 0.35f;
    for (const auto& sp : sabPts) {
        float spx = sp.x * sc + offX, spy = sp.y * sc + offY;
        fillCircle((int)spx, (int)spy, isFull ? 20 : 11, {239, 68, 68, (Uint8)(95 * pulse)});
        fillCircle((int)spx, (int)spy, isFull ? 8 : 5, {239, 68, 68, 255});
    }

    // Engineer Sabotage Radar Ring
    if (showEngPing) {
        strokeCircle((int)(engX * sc + offX), (int)(engY * sc + offY), isFull ? 26 : 14, {249, 115, 22, 255}, 3);
    }

    // Player green marker
    float mx = meX * sc + offX, my = meY * sc + offY;
    markerPts.push_back({mx, my});
    fillCircle((int)mx, (int)my, isFull ? 8 : 5, {34, 197, 94, 255});
    strokeCircle((int)mx, (int)my, isFull ? 8 : 5, {255, 255, 255, 255}, 2);

    // All 13 Room Labels on top with crisp dark outline & anti-dot nudge!
    if (isFull) {
        for (int i = 0; i < kRoomCount; ++i) {
            const auto& r = kRooms[i];
            float rx = r.x * sc + offX, ry = r.y * sc + offY, rw = r.w * sc, rh = r.h * sc;
            float lx = rx + rw * 0.5f;
            float ly = ry + rh * 0.5f - 9.0f;
            for (const auto& mp : markerPts) {
                if (std::fabs(mp.x - lx) < 28.0f && std::fabs(mp.y - (ly + 9.0f)) < 18.0f) {
                    ly += (mp.y >= ly + 9.0f) ? -17.0f : 17.0f;
                    break;
                }
            }
            drawOutlinedText(gFontSmall, 0, r.name, (int)lx, (int)ly, {255, 248, 235, 255}, {15, 10, 8, 245}, true);
        }
    }

    SDL_RenderSetClipRect(gRenderer, nullptr);
    if (!isFull) {
        strokeRectF((float)bx, (float)by, (float)bw, (float)bh, {212, 175, 55, 255}, 3);
    }
}

inline void destroyResources() {
    clearTextCache();
    if (sPspAtlas) { SDL_DestroyTexture(sPspAtlas); sPspAtlas = nullptr; }
    sPspAtlasTried = false;
    if (sManorFloorTex) { SDL_DestroyTexture(sManorFloorTex); sManorFloorTex = nullptr; }
    if (sLobbyFloorTex) { SDL_DestroyTexture(sLobbyFloorTex); sLobbyFloorTex = nullptr; }
    if (sShadowTex) { SDL_DestroyTexture(sShadowTex); sShadowTex = nullptr; }
}

} // namespace HttGdRender
