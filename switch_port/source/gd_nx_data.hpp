#pragma once
// ============================================================================
// 1:1 Goose Goose Duck (Mallard Manor) x K-ON! — Data, Map Geometry, Collision,
// A* Waypoint Navigation & 2D Raycast Line-of-Sight Engine for Nintendo Switch
// Strict Rule: ZERO Emoji characters anywhere in this file!
// ============================================================================

#include <SDL2/SDL.h>
#include <string>
#include <vector>
#include <map>
#include <cmath>
#include <algorithm>
#include <limits>
#include <cstdint>

namespace HttGdData {

static constexpr int WORLD_W = 2400;
static constexpr int WORLD_H = 1600;
static constexpr int LOBBY_W = 1100;
static constexpr int LOBBY_H = 740;
static constexpr float WALL_T = 20.0f;

struct Vec2 {
    float x = 0.0f;
    float y = 0.0f;
};

struct RectF {
    float x = 0.0f;
    float y = 0.0f;
    float w = 0.0f;
    float h = 0.0f;
    bool transparent = false;
    bool colliderOnly = false;
};

// ── 8 Authentic PSP Ho-kago Live!! K-ON! Characters ──
struct CharDef {
    const char* key;
    const char* name;
    const char* shortName;
    const char* colorHex;
    SDL_Color color;
    const char* bio;
    int atlasRow;
};

static const CharDef kGdChars[8] = {
    {"yui",    "平泽唯",     "唯",     "#f59e0b", {245, 158, 11, 255},  "轻音部吉他主唱 | 呆萌元气，最爱下午茶甜点。", 0},
    {"mio",    "秋山澪",     "澪",     "#3b82f6", {59, 130, 246, 255},  "轻音部贝斯手 | 冷静理智，偶尔胆小却最擅长推理。", 1},
    {"ritsu",  "田井中律",   "律",     "#eab308", {234, 179, 8, 255},   "轻音部部长兼鼓手 | 活力满满，带头冲锋。", 2},
    {"mugi",   "琴吹紬",     "紬",     "#ec4899", {236, 72, 153, 255},  "轻音部键盘手 | 温柔大小姐，力气超大常备红茶点心。", 3},
    {"azusa",  "中野梓",     "梓",     "#8b5cf6", {139, 92, 246, 255},  "轻音部节奏吉他手 | 认真严谨的后辈梓喵。", 4},
    {"ui",     "平泽忧",     "忧",     "#fb923c", {251, 146, 60, 255},  "唯的能干妹妹 | 家务全能，演技极强甚至能完美伪装姐姐。", 5},
    {"sawako", "山中佐和子", "佐和子", "#ef4444", {239, 68, 68, 255},   "轻音部顾问老师 | 表面温柔淑女，隐藏着重金属摇滚之魂。", 6},
    {"nodoka", "真锅和",     "和",     "#14b8a6", {20, 184, 166, 255},  "学生会干部 | 红框眼镜学霸，洞察全局秩序井然。", 7}
};
static constexpr int kCharCount = 8;

inline int findCharIndex(const std::string& key) {
    for (int i = 0; i < kCharCount; ++i) {
        if (key == kGdChars[i].key) return i;
    }
    return 0;
}

inline const CharDef& getCharDef(const std::string& key) {
    return kGdChars[findCharIndex(key)];
}

// ── 12 GGD Wardrobe Swatch Colors ──
struct SwatchDef {
    const char* id;
    const char* hex;
    const char* name;
    SDL_Color col;
};

static const SwatchDef kSwatches[12] = {
    {"gold",   "#f59e0b", "蜂蜜金", {245, 158, 11, 255}},
    {"rose",   "#f43f5e", "草莓红", {244, 63, 94, 255}},
    {"sky",    "#38bdf8", "晴空蓝", {56, 189, 248, 255}},
    {"mint",   "#22c55e", "薄荷绿", {34, 197, 94, 255}},
    {"violet", "#a855f7", "紫罗兰", {168, 85, 247, 255}},
    {"orange", "#fb923c", "橘子橙", {251, 146, 60, 255}},
    {"pink",   "#ec4899", "樱花粉", {236, 72, 153, 255}},
    {"teal",   "#14b8a6", "青柠青", {20, 184, 166, 255}},
    {"ivory",  "#e2e8f0", "奶油白", {226, 232, 240, 255}},
    {"brown",  "#92400e", "可可棕", {146, 64, 14, 255}},
    {"indigo", "#4f46e5", "星空靛", {79, 70, 229, 255}},
    {"slate",  "#334155", "午夜灰", {51, 65, 85, 255}}
};
static constexpr int kSwatchCount = 12;

inline SDL_Color parseHexColor(const std::string& hex, SDL_Color fallback = {245, 158, 11, 255}) {
    if (hex.size() == 7 && hex[0] == '#') {
        auto hv = [](char c) -> int {
            if (c >= '0' && c <= '9') return c - '0';
            if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
            if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
            return -1;
        };
        int r1 = hv(hex[1]), r2 = hv(hex[2]);
        int g1 = hv(hex[3]), g2 = hv(hex[4]);
        int b1 = hv(hex[5]), b2 = hv(hex[6]);
        if (r1 >= 0 && r2 >= 0 && g1 >= 0 && g2 >= 0 && b1 >= 0 && b2 >= 0) {
            return {(Uint8)(r1 * 16 + r2), (Uint8)(g1 * 16 + g2), (Uint8)(b1 * 16 + b2), 255};
        }
    }
    return fallback;
}

// ── All 23 Official Goose Goose Duck Roles (11 Goose, 7 Duck, 5 Neutral) ──
enum Faction {
    FAC_GOOSE = 0,
    FAC_DUCK = 1,
    FAC_NEUTRAL = 2
};

struct RoleDef {
    const char* id;
    const char* name;
    Faction faction;
    SDL_Color color;
    const char* tag; // Clean 1-2 char Chinese/ASCII badge (ZERO Emoji!)
    const char* desc;
    bool canKill;
    float killCd;
    const char* skillName;
    float skillCd;
    bool canVent;
    bool canSabotage;
    bool fakeTasks;
    int maxKills;
    int maxEat;
};

static const RoleDef kRoles[23] = {
    // 11 Goose
    {"goose",       "鹅",       FAC_GOOSE, {56, 189, 248, 255},  "鹅", "完成任务，保住性命，把鸭子投票出去。", false, 0.0f, "", 0.0f, false, false, false, 0, 0},
    {"sheriff",     "警长",     FAC_GOOSE, {56, 189, 248, 255},  "警", "你能够杀死任何玩家，但错杀鹅的后果是致命的（会同归于尽）。", true, 20.0f, "", 0.0f, false, false, false, 0, 0},
    {"vigilante",   "正义使者", FAC_GOOSE, {56, 189, 248, 255},  "正", "每场游戏你可以无惩罚击杀一只鸟，责任重大哦。", true, 20.0f, "", 0.0f, false, false, false, 1, 0},
    {"canadian",    "加拿大鹅", FAC_GOOSE, {56, 189, 248, 255},  "加", "你的尸体将在你被杀死或被吞掉时自动由对方发起报告。", false, 0.0f, "", 0.0f, false, false, false, 0, 0},
    {"celebrity",   "网红",     FAC_GOOSE, {56, 189, 248, 255},  "红", "所有的鹅在你被杀的时候将会得到警报提示。", false, 0.0f, "", 0.0f, false, false, false, 0, 0},
    {"detective",   "侦探",     FAC_GOOSE, {56, 189, 248, 255},  "侦", "你可以调查玩家来查看他们是否已经在本回合杀过人。", false, 0.0f, "查验", 18.0f, false, false, false, 0, 0},
    {"birdwatcher", "观鸟者",   FAC_GOOSE, {56, 189, 248, 255},  "观", "你可以看穿墙壁远视，但是视野范围将被收窄成锥形。", false, 0.0f, "远视", 6.0f, false, false, false, 0, 0},
    {"medium",      "通灵者",   FAC_GOOSE, {56, 189, 248, 255},  "灵", "你可以随时感知当前宅邸内幽灵（已阵亡玩家）的数量。", false, 0.0f, "通灵", 14.0f, false, false, false, 0, 0},
    {"engineer",    "工程师",   FAC_GOOSE, {56, 189, 248, 255},  "工", "小地图可以暂时估算出启动破坏活动的鸭子来自哪里，你也可以钻入盔甲或暗柜隐藏。", false, 0.0f, "", 0.0f, true, false, false, 0, 0},
    {"gravy",       "肉汁",     FAC_GOOSE, {56, 189, 248, 255},  "肉", "通过完成任务来增加你的赏金，生存到最后才能得到赏金。杀手只能在和你单独相处的时候杀死你。", false, 0.0f, "", 0.0f, false, false, false, 0, 0},
    {"astral",      "星界行者", FAC_GOOSE, {56, 189, 248, 255},  "星", "你可以灵魂出窍并穿越墙壁侦查全图，但本体在原地仍可能被袭击。", false, 0.0f, "出窍", 22.0f, false, false, false, 0, 0},

    // 7 Duck
    {"duck",          "鸭子",     FAC_DUCK, {239, 68, 68, 255},  "鸭", "隐藏身份、干掉鹅或制造致命破坏来获胜。你的任务是假的。", true, 20.0f, "", 0.0f, true, true, true, 0, 0},
    {"professional",  "专业杀手", FAC_DUCK, {239, 68, 68, 255},  "专", "鹅看不到被你杀死的玩家，当它们靠近尸体时会自动报告。专业杀手无法主动报告尸体。你的任务是假的。", true, 20.0f, "", 0.0f, true, true, true, 0, 0},
    {"assassin",      "刺客",     FAC_DUCK, {239, 68, 68, 255},  "刺", "在会议期间，你可以对一个玩家的角色进行猜测，猜对将杀掉该玩家，猜错会杀死自己。每场游戏仅能发动两次。", true, 21.0f, "", 0.0f, true, true, true, 0, 0},
    {"morphling",     "变形者",   FAC_DUCK, {239, 68, 68, 255},  "变", "你可以采样其他玩家并变身为对方的外观与名字。你的任务是假的。", true, 20.0f, "变形", 18.0f, true, true, true, 0, 0},
    {"invisible",     "隐形者",   FAC_DUCK, {239, 68, 68, 255},  "隐", "你可以隐形潜行 8 秒悄悄接近目标。你的任务是假的。", true, 20.0f, "隐形", 22.0f, true, true, true, 0, 0},
    {"cannibal",      "食鸟鸭",   FAC_DUCK, {239, 68, 68, 255},  "食", "每场游戏中，你可以吃下一具尸体以彻底销毁证据。你的任务是假的。", true, 20.0f, "吃尸", 10.0f, true, true, true, 0, 1},
    {"demolitionist", "爆炸王",   FAC_DUCK, {239, 68, 68, 255},  "爆", "你可以在其他玩家身上放置定时炸弹（倒计时 12 秒，携带者可靠近他人传递）。你的任务是假的。", false, 0.0f, "放弹", 22.0f, true, true, true, 0, 0},

    // 5 Neutral
    {"dodo",    "呆呆鸟", FAC_NEUTRAL, {250, 204, 21, 255}, "呆", "在会议中被大家投票放逐即可立即获胜！你的任务是假的。", false, 0.0f, "", 0.0f, false, false, true, 0, 0},
    {"vulture", "秃鹫",   FAC_NEUTRAL, {250, 204, 21, 255}, "鹫", "通过吃掉 2 具尸体来获胜（会出现指向尸体的蓝色箭头）。你的任务是假的。", false, 0.0f, "吃尸", 5.0f, false, false, true, 0, 2},
    {"falcon",  "猎鹰",   FAC_NEUTRAL, {250, 204, 21, 255}, "鹰", "生存到最后获胜。在你活着的情况下，鹅只能通过完成任务获胜，鸭子只能通过破坏获胜。自动跳过投票。", true, 20.0f, "", 0.0f, false, false, true, 0, 0},
    {"pelican", "鹈鹕",   FAC_NEUTRAL, {250, 204, 21, 255}, "鹈", "作为最后一名幸存者获胜。你可以将其他玩家整个吞下，他们不会立即死亡直到召开会议为止。", false, 0.0f, "吞噬", 20.0f, false, false, true, 0, 0},
    {"pigeon",  "鸽子",   FAC_NEUTRAL, {250, 204, 21, 255}, "鸽", "在同一回合中感染每一位存活玩家以获得胜利。你的任务是假的。", false, 0.0f, "感染", 6.0f, false, false, true, 0, 0}
};
static constexpr int kRoleCount = 23;

inline const RoleDef& getRoleDef(const std::string& id) {
    // Also map legacy iOS6 role keys gracefully
    std::string mapped = id;
    if (id == "crew_member" || id == "detective_yui" || id == "tea_mugi") mapped = "goose";
    else if (id == "sheriff_mio") mapped = "sheriff";
    else if (id == "canadian_nodoka") mapped = "canadian";
    else if (id == "duck_sawako") mapped = "assassin";
    else if (id == "duck_morph") mapped = "morphling";
    else if (id == "dodo_ui") mapped = "dodo";
    else if (id == "pelican_cosplay") mapped = "pelican";
    for (int i = 0; i < kRoleCount; ++i) {
        if (mapped == kRoles[i].id) return kRoles[i];
    }
    return kRoles[0];
}

struct InfoItem {
    const char* id;
    const char* tag;
    const char* name;
    const char* desc;
};

static const InfoItem kSabotageInfo[3] = {
    {"lights", "电", "灯光破坏", "限制所有非鸭子阵营玩家的视野，直到在【书房配电箱】被修复为止。"},
    {"fire",   "火", "火灾破坏", "如果未在 45 秒内于【酒吧】和【茶室】灭火，将导致鸭子直接胜利！火灾期间无法召开紧急会议，但仍可报告尸体。"},
    {"doors",  "门", "门禁封锁", "在 12 秒内关闭宅邸中的所有房门，同时阻断通行与视线。"}
};

static const InfoItem kMechanicsInfo[3] = {
    {"hide",   "盾", "躲藏处（盔甲骑士 / 暗柜）", "宅邸中有盔甲骑士与衣帽暗柜，鸭子与工程师可以钻入隐藏，观察路过玩家。"},
    {"mirror", "镜", "穿行镜与秘密通道", "舞台碎裂的穿行镜与观象台、阁楼暗门相连，鸭子与工程师可快速跨区穿梭转移现场。"},
    {"vision", "光", "实时墙壁光线阴影", "墙壁与关闭的房门会实时投出黑色视野阴影，死亡变为幽灵后视野全开且可穿墙漂浮！"}
};

// ── 13 Mallard Manor Rooms (1:1 Exact World Coordinates!) ──
struct RoomDef {
    const char* id;
    const char* name;
    float x, y, w, h;
    SDL_Color mapColor;
};

static const RoomDef kRooms[13] = {
    {"observatory", "观象台",  200,  120,  660, 400, {156, 109, 62, 255}},
    {"upper_hall",  "走廊",    860,  120,  700, 240, {120, 76, 53, 255}},
    {"study",       "书房",   1560,  120,  420, 440, {99, 76, 136, 255}},
    {"stage",       "舞台",   1980,  160,  280, 420, {139, 94, 131, 255}},
    {"gallery",     "陈列馆",  160,  520,  680, 400, {124, 123, 114, 255}},
    {"bar",         "酒吧",    860,  360,  320, 330, {123, 64, 86, 255}},
    {"courtyard",   "院子",   1180,  360,  380, 330, {139, 59, 45, 255}},
    {"billiards",   "桌球室",  840,  690,  720, 360, {158, 136, 60, 255}},
    {"master",      "主卧室", 1560,  560,  620, 490, {111, 138, 54, 255}},
    {"attic",       "阁楼",    260,  920,  420, 480, {90, 124, 58, 255}},
    {"lower_hall",  "走廊",    680, 1050, 1000, 190, {140, 105, 74, 255}},
    {"guest",       "客房",    680, 1240,  400, 250, {82, 120, 168, 255}},
    {"tea_room",    "茶室",   1680, 1180,  500, 310, {154, 75, 115, 255}}
};
static constexpr int kRoomCount = 13;

static const RectF kStairwellBalcony = {1080, 1240, 600, 250, false, false};

// ── Architectural Walls (Exact 1:1 with ggd_manor_map.js) ──
static const RectF kWalls[] = {
    // Outer perimeter
    {180,  100,  1820, WALL_T, false, false},
    {1980, 140,  300,  WALL_T, false, false},
    {2260, 140,  WALL_T, 460,  false, false},
    {1980, 580,  300,  WALL_T, false, false},
    {2180, 580,  WALL_T, 930,  false, false},
    {1680, 1490, 520,  WALL_T, false, false},
    {1080, 1490, 600,  WALL_T, false, false},
    {660,  1490, 440,  WALL_T, false, false},
    {240,  1400, 440,  WALL_T, false, false},
    {240,  920,  WALL_T, 500,  false, false},
    {140,  520,  WALL_T, 420,  false, false},
    {140,  920,  120,  WALL_T, false, false},
    {180,  100,  WALL_T, 440,  false, false},
    {140,  520,  60,   WALL_T, false, false},
    // Observatory | Upper Hall
    {850,  120,  WALL_T, 90,   false, false},
    {850,  330,  WALL_T, 200,  false, false},
    // Observatory | Gallery
    {180,  510,  330,  WALL_T, false, false},
    {650,  510,  220,  WALL_T, false, false},
    // Upper Hall | Bar & Courtyard
    {850,  350,  70,   WALL_T, false, false},
    {1040, 350,  220,  WALL_T, false, false},
    {1390, 350,  180,  WALL_T, false, false},
    // Upper Hall | Study
    {1550, 120,  WALL_T, 65,   false, false},
    {1550, 305,  WALL_T, 65,   false, false},
    // Study | Stage
    {1970, 120,  WALL_T, 140,  false, false},
    {1970, 390,  WALL_T, 200,  false, false},
    // Study | Master
    {1550, 550,  140,  WALL_T, false, false},
    {1820, 550,  170,  WALL_T, false, false},
    // Bar | Courtyard
    {1170, 360,  WALL_T, 100,  false, false},
    {1170, 580,  WALL_T, 120,  false, false},
    // Courtyard | Study & Master
    {1550, 360,  WALL_T, 220,  false, false},
    // Bar & Courtyard | Billiards
    {830,  680,  130,  WALL_T, false, false},
    {1090, 680,  220,  WALL_T, false, false},
    {1440, 680,  130,  WALL_T, false, false},
    // Gallery | Bar & Billiards
    {830,  520,  WALL_T, 220,  false, false},
    {830,  870,  WALL_T, 190,  false, false},
    // Gallery | Attic
    {240,  910,  150,  WALL_T, false, false},
    {520,  910,  330,  WALL_T, false, false},
    // Billiards | Master
    {1550, 690,  WALL_T, 55,   false, false},
    {1550, 865,  WALL_T, 195,  false, false},
    // Master | Bathroom
    {1900, 560,  WALL_T, 180,  false, false},
    {1900, 860,  WALL_T, 190,  false, false},
    // Billiards & Master | Lower Hall
    {670,  1040, 240,  WALL_T, false, false},
    {1040, 1040, 310,  WALL_T, false, false},
    {1480, 1040, 220,  WALL_T, false, false},
    {1830, 1040, 360,  WALL_T, false, false},
    // Attic | Lower Hall & Guest
    {670,  920,  WALL_T, 155,  false, false},
    {670,  1200, WALL_T, 290,  false, false},
    // Lower Hall | Guest
    {680,  1230, 140,  WALL_T, false, false},
    {950,  1230, 140,  WALL_T, false, false},
    // Guest | Stairwell Balcony
    {1070, 1240, WALL_T, 250,  false, false},
    // Lower Hall | Stairwell Balcony Railing (transparent to LoS!)
    {1080, 1230, 600,  WALL_T, true,  false},
    // Tea Room west & north
    {1670, 1360, WALL_T, 140,  false, false},
    {1670, 1170, 190,  WALL_T, false, false},
    {1990, 1170, 200,  WALL_T, false, false}
};
static constexpr int kWallCount = (int)(sizeof(kWalls) / sizeof(kWalls[0]));

// ── 16 Lockable Doors ──
struct DoorDef {
    const char* id;
    float x, y, w, h;
    bool vert;
};

static const DoorDef kDoors[16] = {
    {"d_obs_uh",  850,  210,  WALL_T, 120, true},
    {"d_obs_gal", 510,  510,  140, WALL_T, false},
    {"d_uh_bar",  920,  350,  120, WALL_T, false},
    {"d_uh_cy",   1260, 350,  130, WALL_T, false},
    {"d_uh_stu",  1550, 185,  WALL_T, 120, true},
    {"d_stu_stg", 1970, 260,  WALL_T, 130, true},
    {"d_stu_mas", 1690, 550,  130, WALL_T, false},
    {"d_gal_bil", 830,  740,  WALL_T, 130, true},
    {"d_gal_att", 390,  910,  130, WALL_T, false},
    {"d_bil_mas", 1550, 745,  WALL_T, 120, true},
    {"d_bil_lh1", 910,  1040, 130, WALL_T, false},
    {"d_bil_lh2", 1350, 1040, 130, WALL_T, false},
    {"d_mas_lh",  1700, 1040, 130, WALL_T, false},
    {"d_lh_gue",  820,  1230, 130, WALL_T, false},
    {"d_lh_tea",  1670, 1240, WALL_T, 120, true},
    {"d_mas_tea", 1860, 1170, 130, WALL_T, false}
};
static constexpr int kDoorCount = 16;

// ── Hiding Spots & Portals ──
struct SpotDef {
    const char* id;
    const char* kind;
    const char* name;
    float x, y;
    const char* room;
    int link0, link1;
};

static const SpotDef kHidingSpots[4] = {
    {"hide_knight_hall", "knight", "走廊盔甲骑士", 1630, 1105, "lower_hall", -1, -1},
    {"hide_closet_mas",  "closet", "主卧衣帽暗柜", 1860, 620,  "master",     -1, -1},
    {"hide_trunk_attic", "closet", "阁楼旧衣柜",   325,  1020, "attic",      -1, -1},
    {"hide_knight_obs",  "knight", "观象台盔甲",   790,  175,  "observatory",-1, -1}
};
static constexpr int kHidingCount = 4;

static const SpotDef kPortals[3] = {
    {"portal_mirror", "mirror", "舞台穿行镜", 2130, 370,  "stage",       1, 2},
    {"portal_obs",    "vent",   "观象台密道", 320,  205,  "observatory", 0, 2},
    {"portal_attic",  "vent",   "阁楼暗门",   340,  1320, "attic",       0, 1}
};
static constexpr int kPortalCount = 3;

static constexpr float BELL_X = 1210.0f;
static constexpr float BELL_Y = 1135.0f;

struct SabPoint {
    float x, y, standX, standY;
    const char* room;
    const char* name;
};
static const SabPoint kSabLights = {1640, 185,  1645, 222,  "study",    "书房配电箱"};
static const SabPoint kSabFireA  = {1030, 440,  1068, 448,  "bar",      "酒吧灭火栓"};
static const SabPoint kSabFireB  = {1930, 1245, 1925, 1228, "tea_room", "茶室灭火栓"};

// ── 8 Authentic Interactive Task Stations ──
enum MiniGameKind {
    MG_POLISH_BILLIARDS = 0,
    MG_TRIM_SHRUB       = 1,
    MG_LIGHT_CANDLES    = 2,
    MG_ALIGN_PLANETS    = 3,
    MG_CLEAN_FOSSIL     = 4,
    MG_UNCLOG_FOUNTAIN  = 5,
    MG_SERVE_TEA        = 6,
    MG_SORT_PAPERS      = 7
};

struct TaskSpotDef {
    const char* id;
    MiniGameKind game;
    const char* gameKey;
    const char* title;
    const char* room;
    float x, y, standX, standY;
};

static const TaskSpotDef kTaskSpots[8] = {
    {"t_billiards", MG_POLISH_BILLIARDS, "polish_billiards", "抛光台球",     "billiards",   1230, 845,  1230, 928},
    {"t_shrub",     MG_TRIM_SHRUB,       "trim_shrub",       "修剪灌木",     "lower_hall",  1085, 1095, 1085, 1146},
    {"t_candles",   MG_LIGHT_CANDLES,    "light_candles",    "点燃蜡烛",     "guest",       995,  1325, 955,  1345},
    {"t_planets",   MG_ALIGN_PLANETS,    "align_planets",    "对齐行星",     "observatory", 635,  335,  635,  424},
    {"t_fossil",    MG_CLEAN_FOSSIL,     "clean_fossil",     "擦拭恐龙化石", "gallery",     330,  720,  358,  720},
    {"t_fountain",  MG_UNCLOG_FOUNTAIN,  "unclog_fountain",  "疏通喷泉",     "courtyard",   1370, 545,  1370, 632},
    {"t_tea",       MG_SERVE_TEA,        "serve_tea",        "摆盘下午茶",   "tea_room",    1935, 1335, 1834, 1335},
    {"t_papers",    MG_SORT_PAPERS,      "sort_papers",      "整理书房文件", "study",       1755, 380,  1755, 452}
};
static constexpr int kTaskSpotCount = 8;

// ── Furniture Props (Exact Colliders + Y-Sort Bottom Edge) ──
enum PropKind {
    PK_TELESCOPE = 0, PK_ORRERY, PK_STUDY_DESK, PK_MIRROR,
    PK_TREX, PK_GLASS_CASE, PK_BAR_COUNTER, PK_FOUNTAIN,
    PK_PIANO, PK_BILLIARDS, PK_FIREPLACE,
    PK_BED_MASTER, PK_BATHTUB, PK_BATH_SINK, PK_ATTIC_CRATES,
    PK_BUFFET_BUSH, PK_MEETING_BELL, PK_KNIGHT_ARMOR,
    PK_BED_GUEST, PK_CANDELABRA, PK_TEA_SOFA, PK_TEA_TABLE,
    PK_LOBBY_STATUE, PK_LOBBY_DESK, PK_LOBBY_TABLE, PK_LOBBY_ORGAN
};

struct PropDef {
    PropKind kind;
    float x, y, ySort;
    RectF col;
};

static const PropDef kManorProps[] = {
    {PK_TELESCOPE,    295,  340,  396,  {215,  270,  152, 128, false, false}},
    {PK_ORRERY,       635,  335,  390,  {578,  280,  114, 112, false, false}},
    {PK_STUDY_DESK,  1755,  380,  420,  {1679, 341,  152, 80,  false, false}},
    {PK_MIRROR,      2130,  370,  422,  {2092, 338,  76,  84,  false, false}},
    {PK_TREX,         245,  710,  826,  {165,  585,  148, 244, false, false}},
    {PK_GLASS_CASE,   480,  745,  789,  {442,  722,  76,  68,  false, false}},
    {PK_GLASS_CASE,   675,  745,  789,  {637,  722,  76,  68,  false, false}},
    {PK_BAR_COUNTER,  965,  515,  586,  {900,  452,  132, 134, false, false}},
    {PK_FOUNTAIN,    1370,  545,  599,  {1315, 490,  110, 110, false, false}},
    {PK_PIANO,        925,  935,  988,  {856,  880,  150, 110, false, false}},
    {PK_BILLIARDS,   1230,  845,  896,  {1128, 794,  204, 102, false, false}},
    {PK_FIREPLACE,   1515,  940,  995,  {1485, 884,  62,  112, false, false}},
    {PK_BED_MASTER,  1655,  955,  1020, {1579, 892,  152, 128, false, false}},
    {PK_BATHTUB,     2055,  955,  990,  {1990, 920,  130, 70,  false, false}},
    {PK_BATH_SINK,   2035,  630,  658,  {2006, 602,  58,  56,  false, false}},
    {PK_ATTIC_CRATES, 465, 1180,  1226, {416,  1136, 98,  90,  false, false}},
    {PK_BUFFET_BUSH, 1085, 1092,  1114, {1026, 1066, 118, 48,  false, false}},
    {PK_MEETING_BELL,1210, 1135,  1160, {1184, 1110, 52,  50,  false, false}},
    {PK_KNIGHT_ARMOR,1630, 1100,  1124, {1608, 1072, 44,  50,  false, false}},
    {PK_KNIGHT_ARMOR, 790,  170,  194,  {768,  144,  44,  50,  false, false}},
    {PK_BED_GUEST,    775, 1365,  1430, {700,  1302, 150, 128, false, false}},
    {PK_CANDELABRA,  1015, 1325,  1348, {990,  1304, 50,  44,  false, false}},
    {PK_TEA_SOFA,    1935, 1280,  1295, {1877, 1265, 116, 30,  false, false}},
    {PK_TEA_TABLE,   1935, 1335,  1378, {1852, 1298, 166, 80,  false, false}},
    {PK_TEA_SOFA,    1935, 1392,  1406, {1877, 1378, 116, 28,  false, false}}
};
static constexpr int kManorPropCount = (int)(sizeof(kManorProps) / sizeof(kManorProps[0]));

// ── Pre-Game Waiting Lobby Geometry ──
static const RectF kLobbyWalls[] = {
    {100, 90,  900, 20,  false, false},
    {100, 630, 900, 20,  false, false},
    {100, 90,  20,  560, false, false},
    {980, 90,  20,  560, false, false},
    {120, 110, 860, 82,  false, true},  // back-wall collider
    {120, 390, 230, 18,  false, false},
    {350, 390, 18,  70,  false, false},
    {350, 560, 18,  70,  false, false},
    {120, 408, 224, 52,  false, true}   // locker bank collider
};
static constexpr int kLobbyWallCount = (int)(sizeof(kLobbyWalls) / sizeof(kLobbyWalls[0]));

static const PropDef kLobbyProps[4] = {
    {PK_LOBBY_STATUE, 215, 265, 324, {142, 206, 148, 120, false, false}},
    {PK_LOBBY_DESK,   565, 365, 412, {478, 318, 174, 94,  false, false}},
    {PK_LOBBY_TABLE,  590, 548, 584, {518, 508, 144, 78,  false, false}},
    {PK_LOBBY_ORGAN,  865, 330, 382, {804, 274, 124, 112, false, false}}
};
static constexpr int kLobbyPropCount = 4;

static const RectF kLobbyWardrobeZone = {135, 468, 205, 150, false, false};

static const Vec2 kLobbySpawns[12] = {
    {432, 442}, {420, 560}, {708, 442}, {728, 560}, {392, 488},
    {762, 488}, {848, 468}, {852, 566}, {492, 476}, {656, 476},
    {336, 372}, {798, 412}
};

static const Vec2 kManorSpawns[12] = {
    {1150, 1155}, {1260, 1155}, {1345, 1150}, {1040, 1155},
    {1425, 1145}, {965,  1160}, {1230, 965},  {1040, 965},
    {1390, 965},  {1490, 1155}, {880,  1155}, {1585, 1155}
};

// ── Lobby Waypoints & Edges ──
static const Vec2 kLobbyWaypoints[12] = {
    {398, 350}, {432, 445}, {565, 458}, {716, 445}, {746, 350}, {422, 554},
    {736, 554}, {852, 470}, {856, 564}, {332, 345}, {420, 274}, {720, 274}
};
static constexpr int kLobbyWpCount = 12;

static const int kLobbyEdges[][2] = {
    {9, 0}, {0, 10}, {0, 1}, {1, 2}, {2, 3}, {3, 4}, {4, 11},
    {1, 5}, {3, 6}, {3, 7}, {7, 8}, {6, 8}
};
static constexpr int kLobbyEdgeCount = (int)(sizeof(kLobbyEdges) / sizeof(kLobbyEdges[0]));

// ── Manor 59 Waypoints & 72 Edges (0-Stuck A* Navigation!) ──
static const Vec2 kNavNodes[59] = {
    {490, 355},  {745, 265},  {580, 465},  {965, 265},  {1325, 260}, {1480, 245},
    {1645, 245}, {1895, 325}, {1755, 495}, {2045, 325}, {580, 635},  {380, 675},
    {455, 860},  {775, 805},  {985, 410},  {1110, 520}, {1030, 635}, {1325, 425},
    {1235, 550}, {1375, 638}, {1495, 625}, {1025, 760}, {1380, 755}, {1040, 975},
    {1410, 965}, {1455, 760}, {1755, 635}, {1790, 805}, {1765, 990}, {2015, 805},
    {455, 1010}, {610, 1135}, {420, 1320}, {780, 1150}, {975, 1165}, {1295, 1185},
    {1415, 1150},{1765, 1120},{1620, 1155},{885, 1300}, {945, 1380}, {1755, 1300},
    {1925, 1228},{2095, 1345},{1925, 1446},{615, 220},  {1635, 455}, {1895, 455},
    {580, 830},  {1485, 465}, {345, 1190}, {1140, 1190},{1755, 1228},{1785, 1444},
    {2085, 1228},{2085, 1444},{1925, 1120},{755, 440},  {1255, 638}
};
static constexpr int kNavNodeCount = 59;

static const int kNavEdges[][2] = {
    {0, 45}, {45, 1}, {0, 2}, {2, 57}, {57, 1}, {1, 3}, {2, 10},
    {3, 4}, {3, 14}, {4, 5}, {4, 17}, {5, 6},
    {6, 7}, {6, 46}, {46, 8}, {7, 47}, {47, 8}, {7, 9}, {8, 26},
    {10, 11}, {11, 12}, {10, 48}, {48, 12}, {48, 13}, {12, 30}, {13, 21},
    {14, 15}, {15, 16}, {15, 18}, {16, 21},
    {17, 18}, {17, 49}, {49, 20}, {18, 58}, {58, 19}, {19, 20}, {19, 22}, {20, 26},
    {21, 22}, {21, 23}, {22, 25}, {22, 24}, {23, 24}, {23, 34}, {24, 36}, {25, 27},
    {26, 27}, {27, 28}, {27, 29}, {28, 37},
    {30, 31}, {30, 50}, {50, 32}, {31, 33},
    {33, 34}, {33, 39}, {34, 51}, {51, 35}, {35, 36}, {36, 38}, {38, 37},
    {39, 40},
    {37, 56}, {56, 42}, {52, 41}, {52, 42}, {41, 53}, {53, 44}, {42, 54}, {54, 43}, {43, 55}, {55, 44}
};
static constexpr int kNavEdgeCount = (int)(sizeof(kNavEdges) / sizeof(kNavEdges[0]));

// ── Room Lookup ──
inline const char* getRoomNameAt(float x, float y, bool isLobby) {
    if (isLobby) return "准备大厅";
    for (int i = 0; i < kRoomCount; ++i) {
        const auto& r = kRooms[i];
        if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.name;
    }
    int best = 10;
    float bestD = 1e18f;
    for (int i = 0; i < kRoomCount; ++i) {
        const auto& r = kRooms[i];
        float cx = r.x + r.w * 0.5f, cy = r.y + r.h * 0.5f;
        float d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
        if (d < bestD) { bestD = d; best = i; }
    }
    return kRooms[best].name;
}

inline const char* getRoomNameById(const std::string& rid) {
    for (int i = 0; i < kRoomCount; ++i) {
        if (rid == kRooms[i].id) return kRooms[i].name;
    }
    return "宅邸";
}

// ── Circle-vs-AABB Sliding Collision (Zero Wall/Furniture Clipping!) ──
inline Vec2 resolveCircleCollision(float x, float y, float r, bool isLobby, uint32_t nowMs, const uint32_t doorLockUntil[kDoorCount], bool isGhost) {
    if (isGhost) {
        float minX = isLobby ? 130.0f : 165.0f, maxX = isLobby ? 970.0f : 2245.0f;
        float minY = isLobby ? 120.0f : 130.0f, maxY = isLobby ? 620.0f : 1475.0f;
        return {std::max(minX, std::min(maxX, x)), std::max(minY, std::min(maxY, y))};
    }
    float px = x, py = y;
    auto pushOut = [&](float rx, float ry, float rw, float rh) {
        float cx = std::max(rx, std::min(px, rx + rw));
        float cy = std::max(ry, std::min(py, ry + rh));
        float dx = px - cx, dy = py - cy;
        float d2 = dx * dx + dy * dy;
        if (d2 < r * r) {
            if (d2 > 0.0001f) {
                float d = std::sqrt(d2);
                float push = r - d;
                px += (dx / d) * push;
                py += (dy / d) * push;
            } else {
                float left = px - rx, right = (rx + rw) - px;
                float top = py - ry, bot = (ry + rh) - py;
                float m = std::min(std::min(left, right), std::min(top, bot));
                if (m == left) px = rx - r;
                else if (m == right) px = rx + rw + r;
                else if (m == top) py = ry - r;
                else py = ry + rh + r;
            }
        }
    };
    for (int iter = 0; iter < 3; ++iter) {
        if (isLobby) {
            for (int i = 0; i < kLobbyWallCount; ++i) pushOut(kLobbyWalls[i].x, kLobbyWalls[i].y, kLobbyWalls[i].w, kLobbyWalls[i].h);
            for (int i = 0; i < kLobbyPropCount; ++i) pushOut(kLobbyProps[i].col.x, kLobbyProps[i].col.y, kLobbyProps[i].col.w, kLobbyProps[i].col.h);
        } else {
            for (int i = 0; i < kWallCount; ++i) pushOut(kWalls[i].x, kWalls[i].y, kWalls[i].w, kWalls[i].h);
            for (int i = 0; i < kManorPropCount; ++i) pushOut(kManorProps[i].col.x, kManorProps[i].col.y, kManorProps[i].col.w, kManorProps[i].col.h);
            if (doorLockUntil) {
                for (int i = 0; i < kDoorCount; ++i) {
                    if (doorLockUntil[i] > nowMs) pushOut(kDoors[i].x, kDoors[i].y, kDoors[i].w, kDoors[i].h);
                }
            }
        }
    }
    return {px, py};
}

// ── A* Pathfinding (Lobby & Mallard Manor) ──
struct AdjEdge { int to; float cost; };

inline const std::vector<std::vector<AdjEdge>>& getLobbyAdj() {
    static std::vector<std::vector<AdjEdge>> adj;
    if (adj.empty()) {
        adj.resize(kLobbyWpCount);
        for (int i = 0; i < kLobbyEdgeCount; ++i) {
            int a = kLobbyEdges[i][0], b = kLobbyEdges[i][1];
            float c = std::hypot(kLobbyWaypoints[a].x - kLobbyWaypoints[b].x, kLobbyWaypoints[a].y - kLobbyWaypoints[b].y);
            adj[a].push_back({b, c});
            adj[b].push_back({a, c});
        }
    }
    return adj;
}

inline const std::vector<std::vector<AdjEdge>>& getManorAdj() {
    static std::vector<std::vector<AdjEdge>> adj;
    if (adj.empty()) {
        adj.resize(kNavNodeCount);
        for (int i = 0; i < kNavEdgeCount; ++i) {
            int a = kNavEdges[i][0], b = kNavEdges[i][1];
            float c = std::hypot(kNavNodes[a].x - kNavNodes[b].x, kNavNodes[a].y - kNavNodes[b].y);
            adj[a].push_back({b, c});
            adj[b].push_back({a, c});
        }
    }
    return adj;
}

inline std::vector<Vec2> runAStarGraph(const Vec2* nodes, int nodeCount, const std::vector<std::vector<AdjEdge>>& adj, int start, int goal, bool appendTarget, float tx, float ty) {
    std::vector<Vec2> result;
    if (start == goal) {
        result.push_back(appendTarget ? Vec2{tx, ty} : nodes[goal]);
        return result;
    }
    std::vector<float> gScore(nodeCount, 1e18f), fScore(nodeCount, 1e18f);
    std::vector<int> cameFrom(nodeCount, -1);
    std::vector<bool> closed(nodeCount, false), inOpen(nodeCount, false);
    std::vector<int> open;
    open.reserve(nodeCount);
    gScore[start] = 0.0f;
    fScore[start] = std::hypot(nodes[start].x - nodes[goal].x, nodes[start].y - nodes[goal].y);
    open.push_back(start);
    inOpen[start] = true;

    while (!open.empty()) {
        int bestPos = 0;
        for (size_t i = 1; i < open.size(); ++i) {
            if (fScore[open[i]] < fScore[open[bestPos]]) bestPos = (int)i;
        }
        int cur = open[bestPos];
        open.erase(open.begin() + bestPos);
        inOpen[cur] = false;
        if (cur == goal) {
            std::vector<Vec2> rev;
            if (appendTarget) rev.push_back({tx, ty});
            int u = cur;
            while (u != -1) {
                rev.push_back(nodes[u]);
                u = cameFrom[u];
            }
            std::reverse(rev.begin(), rev.end());
            if (rev.size() > 2 || (!appendTarget && rev.size() > 1)) rev.erase(rev.begin());
            return rev;
        }
        closed[cur] = true;
        for (const auto& e : adj[cur]) {
            if (closed[e.to]) continue;
            float tg = gScore[cur] + e.cost;
            if (tg < gScore[e.to]) {
                cameFrom[e.to] = cur;
                gScore[e.to] = tg;
                fScore[e.to] = tg + std::hypot(nodes[e.to].x - nodes[goal].x, nodes[e.to].y - nodes[goal].y);
                if (!inOpen[e.to]) { open.push_back(e.to); inOpen[e.to] = true; }
            }
        }
    }
    result.push_back(appendTarget ? Vec2{tx, ty} : nodes[goal]);
    return result;
}

inline std::vector<Vec2> findLobbyPath(float sx, float sy, int targetIdx) {
    int start = 0;
    float bestD = 1e18f;
    for (int i = 0; i < kLobbyWpCount; ++i) {
        float d = std::hypot(sx - kLobbyWaypoints[i].x, sy - kLobbyWaypoints[i].y);
        if (d < bestD) { bestD = d; start = i; }
    }
    int goal = std::max(0, std::min(kLobbyWpCount - 1, targetIdx));
    return runAStarGraph(kLobbyWaypoints, kLobbyWpCount, getLobbyAdj(), start, goal, false, 0, 0);
}

inline std::vector<Vec2> findManorPath(float sx, float sy, float tx, float ty) {
    int start = 0, goal = 0;
    float bestS = 1e18f, bestG = 1e18f;
    for (int i = 0; i < kNavNodeCount; ++i) {
        float ds = (sx - kNavNodes[i].x) * (sx - kNavNodes[i].x) + (sy - kNavNodes[i].y) * (sy - kNavNodes[i].y);
        if (ds < bestS) { bestS = ds; start = i; }
        float dg = (tx - kNavNodes[i].x) * (tx - kNavNodes[i].x) + (ty - kNavNodes[i].y) * (ty - kNavNodes[i].y);
        if (dg < bestG) { bestG = dg; goal = i; }
    }
    return runAStarGraph(kNavNodes, kNavNodeCount, getManorAdj(), start, goal, true, tx, ty);
}

// ── 2D Raycast Line-of-Sight & Visibility Polygon ──
struct Seg2D { float x1, y1, x2, y2; };
struct VisPt { float x, y, a; };

inline bool raySegIntersect(float ox, float oy, float dx, float dy, float x1, float y1, float x2, float y2, float& outT) {
    float sx = x2 - x1, sy = y2 - y1;
    float denom = dx * sy - dy * sx;
    if (std::fabs(denom) < 1e-7f) return false;
    float qpx = x1 - ox, qpy = y1 - oy;
    float t = (qpx * sy - qpy * sx) / denom;
    float u = (qpx * dy - qpy * dx) / denom;
    if (t >= 0.0f && u >= -0.0001f && u <= 1.0001f) {
        outT = t;
        return true;
    }
    return false;
}

inline bool hasLineOfSight(float x1, float y1, float x2, float y2, uint32_t nowMs, const uint32_t doorLockUntil[kDoorCount]) {
    float dx = x2 - x1, dy = y2 - y1;
    float dist = std::hypot(dx, dy);
    if (dist < 4.0f) return true;
    float ux = dx / dist, uy = dy / dist;
    float minX = std::min(x1, x2), maxX = std::max(x1, x2);
    float minY = std::min(y1, y2), maxY = std::max(y1, y2);
    auto checkRect = [&](float rx, float ry, float rw, float rh) -> bool {
        if (maxX < rx || minX > rx + rw || maxY < ry || minY > ry + rh) return false;
        float t = 0.0f;
        if (raySegIntersect(x1, y1, ux, uy, rx, ry, rx + rw, ry, t) && t > 2.0f && t < dist - 4.0f) return true;
        if (raySegIntersect(x1, y1, ux, uy, rx + rw, ry, rx + rw, ry + rh, t) && t > 2.0f && t < dist - 4.0f) return true;
        if (raySegIntersect(x1, y1, ux, uy, rx + rw, ry + rh, rx, ry + rh, t) && t > 2.0f && t < dist - 4.0f) return true;
        if (raySegIntersect(x1, y1, ux, uy, rx, ry + rh, rx, ry, t) && t > 2.0f && t < dist - 4.0f) return true;
        return false;
    };
    for (int i = 0; i < kWallCount; ++i) {
        if (kWalls[i].transparent) continue;
        if (checkRect(kWalls[i].x, kWalls[i].y, kWalls[i].w, kWalls[i].h)) return false;
    }
    if (doorLockUntil) {
        for (int i = 0; i < kDoorCount; ++i) {
            if (doorLockUntil[i] > nowMs && checkRect(kDoors[i].x, kDoors[i].y, kDoors[i].w, kDoors[i].h)) return false;
        }
    }
    return true;
}

inline void computeVisibilityPolygon(float ox, float oy, float maxDist, uint32_t nowMs, const uint32_t doorLockUntil[kDoorCount], std::vector<VisPt>& outPoly) {
    outPoly.clear();
    static std::vector<Seg2D> segs;
    static std::vector<float> angles;
    segs.clear();
    angles.clear();
    float pad = maxDist + 80.0f;
    auto addRect = [&](float rx, float ry, float rw, float rh) {
        if (rx + rw < ox - pad || rx > ox + pad || ry + rh < oy - pad || ry > oy + pad) return;
        segs.push_back({rx, ry, rx + rw, ry});
        segs.push_back({rx + rw, ry, rx + rw, ry + rh});
        segs.push_back({rx + rw, ry + rh, rx, ry + rh});
        segs.push_back({rx, ry + rh, rx, ry});
    };
    for (int i = 0; i < kWallCount; ++i) {
        if (!kWalls[i].transparent) addRect(kWalls[i].x, kWalls[i].y, kWalls[i].w, kWalls[i].h);
    }
    if (doorLockUntil) {
        for (int i = 0; i < kDoorCount; ++i) {
            if (doorLockUntil[i] > nowMs) addRect(kDoors[i].x, kDoors[i].y, kDoors[i].w, kDoors[i].h);
        }
    }
    float bx0 = ox - maxDist, by0 = oy - maxDist, bx1 = ox + maxDist, by1 = oy + maxDist;
    segs.push_back({bx0, by0, bx1, by0});
    segs.push_back({bx1, by0, bx1, by1});
    segs.push_back({bx1, by1, bx0, by1});
    segs.push_back({bx0, by1, bx0, by0});

    angles.reserve(segs.size() * 4);
    for (const auto& s : segs) {
        float a1 = std::atan2(s.y1 - oy, s.x1 - ox);
        float a2 = std::atan2(s.y2 - oy, s.x2 - ox);
        angles.push_back(a1 - 0.0003f);
        angles.push_back(a1 + 0.0003f);
        angles.push_back(a2 - 0.0003f);
        angles.push_back(a2 + 0.0003f);
    }
    outPoly.reserve(angles.size());
    for (float ang : angles) {
        float dx = std::cos(ang), dy = std::sin(ang);
        float minT = maxDist * 1.45f;
        for (const auto& sg : segs) {
            float t = 0.0f;
            if (raySegIntersect(ox, oy, dx, dy, sg.x1, sg.y1, sg.x2, sg.y2, t) && t < minT) {
                minT = t;
            }
        }
        outPoly.push_back({ox + dx * minT, oy + dy * minT, ang});
    }
    std::sort(outPoly.begin(), outPoly.end(), [](const VisPt& a, const VisPt& b) { return a.a < b.a; });
}

} // namespace HttGdData
