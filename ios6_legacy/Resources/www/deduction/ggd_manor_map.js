/* ============================================================================
 * 1:1 Goose Goose Duck — Mallard Manor (宅邸上层) + Pre-Game Lobby Room
 * iOS 6-9 Legacy Optimized & 100% Strict ES5 Edition:
 * - Static Floor+Wall Offscreen Cache (0.75x = 1800x1200 <= SGX543 2048px limit)
 * - Viewport-Sliced Blitting (draws only visible camera rect each frame)
 * - Cached 2D Raycast LoS Shadow (recomputed only on >4px move or door change,
 *   rendered at 0.5x shadow buffer for smooth FPS on Apple A5 / 512MB RAM)
 * - Zero Math.hypot, Zero ctx.roundRect, Zero ctx.ellipse, Zero unguarded setLineDash
 * ============================================================================ */
(function (global) {
  "use strict";

  var WORLD_W = 2400;
  var WORLD_H = 1600;
  var LOBBY_W = 1100;
  var LOBBY_H = 740;
  var MANOR_CACHE_SCALE = 0.75; // 1800x1200 fits Apple A5 SGX543MP2 2048x2048 max texture!
  var LOBBY_CACHE_SCALE = 1.0;  // 1100x740 fits easily

  function hypot2(dx, dy) {
    return Math.sqrt(dx * dx + dy * dy);
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    var rad = r || 0;
    if (rad > w * 0.5) rad = w * 0.5;
    if (rad > h * 0.5) rad = h * 0.5;
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function ellipsePath(ctx, x, y, rx, ry, rot) {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.scale(rx, ry);
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2, false);
    ctx.restore();
  }

  function setDashSafe(ctx, arr) {
    if (ctx.setLineDash) {
      try { ctx.setLineDash(arr); } catch (e) {}
    }
  }

  // ── 13 Mallard Manor Regions (1:1 topology & coordinates matching Android/iOS 15+) ──
  var ROOMS = [
    { id: "observatory", name: "观象台",   x: 200,  y: 120,  w: 660, h: 400, mapColor: "#9c6d3e", floor: "crimson_wood" },
    { id: "upper_hall",  name: "走廊",     x: 860,  y: 120,  w: 700, h: 240, mapColor: "#784c35", floor: "crimson_runner" },
    { id: "study",       name: "书房",     x: 1560, y: 120,  w: 420, h: 440, mapColor: "#634c88", floor: "study_crimson" },
    { id: "stage",       name: "舞台",     x: 1980, y: 160,  w: 280, h: 420, mapColor: "#8b5e83", floor: "stage_blue" },
    { id: "gallery",     name: "陈列馆",   x: 160,  y: 520,  w: 680, h: 400, mapColor: "#7c7b72", floor: "gallery_gold" },
    { id: "bar",         name: "酒吧",     x: 860,  y: 360,  w: 320, h: 330, mapColor: "#7b4056", floor: "bar_mahogany" },
    { id: "courtyard",   name: "院子",     x: 1180, y: 360,  w: 380, h: 330, mapColor: "#8b3b2d", floor: "courtyard_stone" },
    { id: "billiards",   name: "桌球室",   x: 840,  y: 690,  w: 720, h: 360, mapColor: "#9e883c", floor: "billiard_crimson" },
    { id: "master",      name: "主卧室",   x: 1560, y: 560,  w: 620, h: 490, mapColor: "#6f8a36", floor: "master_wood" },
    { id: "attic",       name: "阁楼",     x: 260,  y: 920,  w: 420, h: 480, mapColor: "#5a7c3a", floor: "attic_planks" },
    { id: "lower_hall",  name: "走廊",     x: 680,  y: 1050, w: 1000, h: 190, mapColor: "#8c694a", floor: "lower_runner" },
    { id: "guest",       name: "客房",     x: 680,  y: 1240, w: 400, h: 250, mapColor: "#5278a8", floor: "guest_wood" },
    { id: "tea_room",    name: "茶室",     x: 1680, y: 1180, w: 500, h: 310, mapColor: "#9a4b73", floor: "tea_crimson" }
  ];

  var STAIRWELL_BALCONY = { x: 1080, y: 1240, w: 600, h: 250 };

  var T = 20;
  var WALLS = [
    { x: 180,  y: 100,  w: 1820, h: T },
    { x: 1980, y: 140,  w: 300,  h: T },
    { x: 2260, y: 140,  w: T,    h: 460 },
    { x: 1980, y: 580,  w: 300,  h: T },
    { x: 2180, y: 580,  w: T,    h: 930 },
    { x: 1680, y: 1490, w: 520,  h: T },
    { x: 1080, y: 1490, w: 600,  h: T },
    { x: 660,  y: 1490, w: 440,  h: T },
    { x: 240,  y: 1400, w: 440,  h: T },
    { x: 240,  y: 920,  w: T,    h: 500 },
    { x: 140,  y: 520,  w: T,    h: 420 },
    { x: 140,  y: 920,  w: 120,  h: T },
    { x: 180,  y: 100,  w: T,    h: 440 },
    { x: 140,  y: 520,  w: 60,   h: T },

    { x: 850,  y: 120,  w: T,    h: 90 },
    { x: 850,  y: 330,  w: T,    h: 200 },

    { x: 180,  y: 510,  w: 330,  h: T },
    { x: 650,  y: 510,  w: 220,  h: T },

    { x: 850,  y: 350,  w: 70,   h: T },
    { x: 1040, y: 350,  w: 220,  h: T },
    { x: 1390, y: 350,  w: 180,  h: T },

    { x: 1550, y: 120,  w: T,    h: 65 },
    { x: 1550, y: 305,  w: T,    h: 65 },

    { x: 1970, y: 120,  w: T,    h: 140 },
    { x: 1970, y: 390,  w: T,    h: 200 },

    { x: 1550, y: 550,  w: 140,  h: T },
    { x: 1820, y: 550,  w: 170,  h: T },

    { x: 1170, y: 360,  w: T,    h: 100 },
    { x: 1170, y: 580,  w: T,    h: 120 },

    { x: 1550, y: 360,  w: T,    h: 220 },

    { x: 830,  y: 680,  w: 130,  h: T },
    { x: 1090, y: 680,  w: 220,  h: T },
    { x: 1440, y: 680,  w: 130,  h: T },

    { x: 830,  y: 520,  w: T,    h: 220 },
    { x: 830,  y: 870,  w: T,    h: 190 },

    { x: 240,  y: 910,  w: 150,  h: T },
    { x: 520,  y: 910,  w: 330,  h: T },

    { x: 1550, y: 690,  w: T,    h: 55 },
    { x: 1550, y: 865,  w: T,    h: 195 },

    { x: 1900, y: 560,  w: T,    h: 180 },
    { x: 1900, y: 860,  w: T,    h: 190 },

    { x: 670,  y: 1040, w: 240,  h: T },
    { x: 1040, y: 1040, w: 310,  h: T },
    { x: 1480, y: 1040, w: 220,  h: T },
    { x: 1830, y: 1040, w: 360,  h: T },

    { x: 670,  y: 920,  w: T,    h: 155 },
    { x: 670,  y: 1200, w: T,    h: 290 },

    { x: 680,  y: 1230, w: 140,  h: T },
    { x: 950,  y: 1230, w: 140,  h: T },

    { x: 1070, y: 1240, w: T,    h: 250 },

    { x: 1080, y: 1230, w: 600,  h: T, transparent: true },

    { x: 1670, y: 1360, w: T,    h: 140 },
    { x: 1670, y: 1170, w: 190,  h: T },
    { x: 1990, y: 1170, w: 200,  h: T }
  ];

  var DOORS = [
    { id: "d_obs_uh",  x: 850,  y: 210,  w: T,   h: 120, vert: true,  rooms: ["observatory", "upper_hall"] },
    { id: "d_obs_gal", x: 510,  y: 510,  w: 140, h: T,   vert: false, rooms: ["observatory", "gallery"] },
    { id: "d_uh_bar",  x: 920,  y: 350,  w: 120, h: T,   vert: false, rooms: ["upper_hall", "bar"] },
    { id: "d_uh_cy",   x: 1260, y: 350,  w: 130, h: T,   vert: false, rooms: ["upper_hall", "courtyard"] },
    { id: "d_uh_stu",  x: 1550, y: 185,  w: T,   h: 120, vert: true,  rooms: ["upper_hall", "study"] },
    { id: "d_stu_stg", x: 1970, y: 260,  w: T,   h: 130, vert: true,  rooms: ["study", "stage"] },
    { id: "d_stu_mas", x: 1690, y: 550,  w: 130, h: T,   vert: false, rooms: ["study", "master"] },
    { id: "d_gal_bil", x: 830,  y: 740,  w: T,   h: 130, vert: true,  rooms: ["gallery", "billiards"] },
    { id: "d_gal_att", x: 390,  y: 910,  w: 130, h: T,   vert: false, rooms: ["gallery", "attic"] },
    { id: "d_bil_mas", x: 1550, y: 745,  w: T,   h: 120, vert: true,  rooms: ["billiards", "master"] },
    { id: "d_bil_lh1", x: 910,  y: 1040, w: 130, h: T,   vert: false, rooms: ["billiards", "lower_hall"] },
    { id: "d_bil_lh2", x: 1350, y: 1040, w: 130, h: T,   vert: false, rooms: ["billiards", "lower_hall"] },
    { id: "d_mas_lh",  x: 1700, y: 1040, w: 130, h: T,   vert: false, rooms: ["master", "lower_hall"] },
    { id: "d_lh_gue",  x: 820,  y: 1230, w: 130, h: T,   vert: false, rooms: ["lower_hall", "guest"] },
    { id: "d_lh_tea",  x: 1670, y: 1240, w: T,   h: 120, vert: true,  rooms: ["lower_hall", "tea_room"] },
    { id: "d_mas_tea", x: 1860, y: 1170, w: 130, h: T,   vert: false, rooms: ["master", "tea_room"] }
  ];

  var HIDING_SPOTS = [
    { id: "hide_knight_hall", kind: "knight",  name: "走廊盔甲骑士", x: 1630, y: 1105, room: "lower_hall" },
    { id: "hide_closet_mas",  kind: "closet",  name: "主卧衣帽暗柜", x: 1860, y: 620,  room: "master" },
    { id: "hide_trunk_attic", kind: "closet",  name: "阁楼旧衣柜",   x: 325,  y: 1020, room: "attic" },
    { id: "hide_knight_obs",  kind: "knight",  name: "观象台盔甲",   x: 790,  y: 175,  room: "observatory" }
  ];

  var PORTALS = [
    { id: "portal_mirror", kind: "mirror", name: "舞台穿行镜", x: 2130, y: 370, room: "stage",       links: [1, 2] },
    { id: "portal_obs",    kind: "vent",   name: "观象台密道", x: 320,  y: 205, room: "observatory", links: [0, 2] },
    { id: "portal_attic",  kind: "vent",   name: "阁楼暗门",   x: 340,  y: 1320, room: "attic",      links: [0, 1] }
  ];

  var BELL_POS = { x: 1210, y: 1135, room: "lower_hall", name: "大厅摇铃" };

  var SABOTAGE_POINTS = {
    lights: { x: 1640, y: 185, standX: 1645, standY: 222, room: "study",    name: "书房配电箱" },
    fireA:  { x: 1030, y: 440, standX: 1068, standY: 448, room: "bar",      name: "酒吧灭火栓" },
    fireB:  { x: 1930, y: 1245, standX: 1925, standY: 1228, room: "tea_room", name: "茶室灭火栓" }
  };

  var TASK_SPOTS = [
    { id: "t_billiards", game: "polish_billiards", title: "抛光台球",     room: "billiards",   x: 1230, y: 845,  standX: 1230, standY: 928 },
    { id: "t_shrub",     game: "trim_shrub",       title: "修剪灌木",     room: "lower_hall",  x: 1085, y: 1095, standX: 1085, standY: 1146 },
    { id: "t_candles",   game: "light_candles",    title: "点燃蜡烛",     room: "guest",       x: 995,  y: 1325, standX: 955,  standY: 1345 },
    { id: "t_planets",   game: "align_planets",    title: "对齐行星",     room: "observatory", x: 635,  y: 335,  standX: 635,  standY: 424 },
    { id: "t_fossil",    game: "clean_fossil",     title: "擦拭恐龙化石", room: "gallery",     x: 330,  y: 720,  standX: 358,  standY: 720 },
    { id: "t_fountain",  game: "unclog_fountain",  title: "疏通喷泉",     room: "courtyard",   x: 1370, y: 545,  standX: 1370, standY: 632 },
    { id: "t_tea",       game: "serve_tea",        title: "摆盘下午茶",   room: "tea_room",    x: 1935, y: 1335, standX: 1834, standY: 1335 },
    { id: "t_papers",    game: "sort_papers",      title: "整理书房文件", room: "study",       x: 1755, y: 380,  standX: 1755, standY: 452 }
  ];

  var PROPS = [
    { id: "p_telescope", kind: "telescope", x: 295,  y: 340, ySort: 396, col: { x: 215, y: 270, w: 152, h: 128 } },
    { id: "p_orrery",    kind: "orrery",    x: 635,  y: 335, ySort: 390, col: { x: 578, y: 280, w: 114, h: 112 } },
    { id: "p_study_desk", kind: "study_desk", x: 1755, y: 380, ySort: 420, col: { x: 1679, y: 341, w: 152, h: 80 } },
    { id: "p_mirror",     kind: "mirror",     x: 2130, y: 370, ySort: 422, col: { x: 2092, y: 338, w: 76, h: 84 } },
    { id: "p_trex",       kind: "trex",       x: 245,  y: 710, ySort: 826, col: { x: 165, y: 585, w: 148, h: 244 } },
    { id: "p_case1",      kind: "glass_case", x: 480,  y: 745, ySort: 789, col: { x: 442, y: 722, w: 76, h: 68 } },
    { id: "p_case2",      kind: "glass_case", x: 675,  y: 745, ySort: 789, col: { x: 637, y: 722, w: 76, h: 68 } },
    { id: "p_bar",        kind: "bar_counter", x: 965, y: 515, ySort: 586, col: { x: 900, y: 452, w: 132, h: 134 } },
    { id: "p_fountain",   kind: "fountain",   x: 1370, y: 545, ySort: 599, col: { x: 1315, y: 490, w: 110, h: 110 } },
    { id: "p_piano",      kind: "piano",      x: 925,  y: 935, ySort: 988, col: { x: 856,  y: 880, w: 150, h: 110 } },
    { id: "p_billiards",  kind: "billiards",  x: 1230, y: 845, ySort: 896, col: { x: 1128, y: 794, w: 204, h: 102 } },
    { id: "p_fireplace",  kind: "fireplace",  x: 1515, y: 940, ySort: 995, col: { x: 1485, y: 884, w: 62,  h: 112 } },
    { id: "p_master_bed", kind: "bed_master", x: 1655, y: 955, ySort: 1020, col: { x: 1579, y: 892, w: 152, h: 128 } },
    { id: "p_bathtub",    kind: "bathtub",    x: 2055, y: 955, ySort: 990,  col: { x: 1990, y: 920, w: 130, h: 70 } },
    { id: "p_sink",       kind: "bath_sink",  x: 2035, y: 630, ySort: 658,  col: { x: 2006, y: 602, w: 58,  h: 56 } },
    { id: "p_crates",     kind: "attic_crates", x: 465, y: 1180, ySort: 1226, col: { x: 416, y: 1136, w: 98, h: 90 } },
    { id: "p_buffet",     kind: "buffet_bush",  x: 1085, y: 1092, ySort: 1114, col: { x: 1026, y: 1066, w: 118, h: 48 } },
    { id: "p_bell",       kind: "meeting_bell", x: 1210, y: 1135, ySort: 1160, col: { x: 1184, y: 1110, w: 52,  h: 50 } },
    { id: "p_knight1",    kind: "knight_armor", x: 1630, y: 1100, ySort: 1124, col: { x: 1608, y: 1072, w: 44,  h: 50 } },
    { id: "p_knight2",    kind: "knight_armor", x: 790,  y: 170,  ySort: 194,  col: { x: 768,  y: 144,  w: 44,  h: 50 } },
    { id: "p_guest_bed",  kind: "bed_guest",   x: 775,  y: 1365, ySort: 1430, col: { x: 700,  y: 1302, w: 150, h: 128 } },
    { id: "p_candelabra", kind: "candelabra",  x: 1015, y: 1325, ySort: 1348, col: { x: 990,  y: 1304, w: 50,  h: 44 } },
    { id: "p_tea_sofa_n", kind: "tea_sofa",    x: 1935, y: 1280, ySort: 1295, col: { x: 1877, y: 1265, w: 116, h: 30 } },
    { id: "p_tea_table",  kind: "tea_table",   x: 1935, y: 1335, ySort: 1378, col: { x: 1852, y: 1298, w: 166, h: 80 } },
    { id: "p_tea_sofa_s", kind: "tea_sofa",    x: 1935, y: 1392, ySort: 1406, col: { x: 1877, y: 1378, w: 116, h: 28 } }
  ];

  var LOBBY_WALLS = [
    { x: 100, y: 90,  w: 900, h: 20 },
    { x: 100, y: 630, w: 900, h: 20 },
    { x: 100, y: 90,  w: 20,  h: 560 },
    { x: 980, y: 90,  w: 20,  h: 560 },
    { x: 120, y: 110, w: 860, h: 82, colliderOnly: true },
    { x: 120, y: 390, w: 230, h: 18 },
    { x: 350, y: 390, w: 18,  h: 70 },
    { x: 350, y: 560, w: 18,  h: 70 },
    { x: 120, y: 408, w: 224, h: 52, colliderOnly: true }
  ];
  var LOBBY_PROPS = [
    { id: "lp_owl",    kind: "lobby_statue", x: 215, y: 265, ySort: 324, col: { x: 142, y: 206, w: 148, h: 120 } },
    { id: "lp_desk",   kind: "lobby_desk",   x: 565, y: 365, ySort: 412, col: { x: 478, y: 318, w: 174, h: 94 } },
    { id: "lp_table2", kind: "lobby_table",  x: 590, y: 548, ySort: 584, col: { x: 518, y: 508, w: 144, h: 78 } },
    { id: "lp_piano",  kind: "lobby_organ",  x: 865, y: 330, ySort: 382, col: { x: 804, y: 274, w: 124, h: 112 } }
  ];
  var LOBBY_WARDROBE_ZONE = { x: 135, y: 468, w: 205, h: 150 };

  var LOBBY_SPAWNS = [
    [432, 442], [420, 560], [708, 442], [728, 560], [392, 488],
    [762, 488], [848, 468], [852, 566], [492, 476], [656, 476],
    [336, 372], [798, 412]
  ];
  var LOBBY_WAYPOINTS = [
    { x: 398, y: 350 }, { x: 432, y: 445 }, { x: 565, y: 458 }, { x: 716, y: 445 },
    { x: 746, y: 350 }, { x: 422, y: 554 }, { x: 736, y: 554 }, { x: 852, y: 470 },
    { x: 856, y: 564 }, { x: 332, y: 345 }, { x: 420, y: 274 }, { x: 720, y: 274 }
  ];
  var LOBBY_NAV_EDGES = [
    [9, 0], [0, 10], [0, 1], [1, 2], [2, 3], [3, 4], [4, 11],
    [1, 5], [3, 6], [3, 7], [7, 8], [6, 8]
  ];
  var LOBBY_NAV_ADJ = [];
  for (var li = 0; li < LOBBY_WAYPOINTS.length; li++) LOBBY_NAV_ADJ.push([]);
  for (var le = 0; le < LOBBY_NAV_EDGES.length; le++) {
    var la = LOBBY_NAV_EDGES[le][0], lb = LOBBY_NAV_EDGES[le][1];
    var lcost = hypot2(LOBBY_WAYPOINTS[la].x - LOBBY_WAYPOINTS[lb].x, LOBBY_WAYPOINTS[la].y - LOBBY_WAYPOINTS[lb].y);
    LOBBY_NAV_ADJ[la].push({ to: lb, cost: lcost });
    LOBBY_NAV_ADJ[lb].push({ to: la, cost: lcost });
  }

  var NAV_NODES = [
    { id: "obs_c",    x: 490,  y: 355,  room: "observatory" },
    { id: "obs_ne",   x: 745,  y: 265,  room: "observatory" },
    { id: "obs_s",    x: 580,  y: 465,  room: "observatory" },
    { id: "uh_w",     x: 965,  y: 265,  room: "upper_hall" },
    { id: "uh_c",     x: 1325, y: 260,  room: "upper_hall" },
    { id: "uh_e",     x: 1480, y: 245,  room: "upper_hall" },
    { id: "stu_nw",   x: 1645, y: 245,  room: "study" },
    { id: "stu_ne",   x: 1895, y: 325,  room: "study" },
    { id: "stu_s",    x: 1755, y: 495,  room: "study" },
    { id: "stg_c",    x: 2045, y: 325,  room: "stage" },
    { id: "gal_n",    x: 580,  y: 635,  room: "gallery" },
    { id: "gal_w",    x: 380,  y: 675,  room: "gallery" },
    { id: "gal_s",    x: 455,  y: 860,  room: "gallery" },
    { id: "gal_e",    x: 775,  y: 805,  room: "gallery" },
    { id: "bar_n",    x: 985,  y: 410,  room: "bar" },
    { id: "bar_e",    x: 1110, y: 520,  room: "bar" },
    { id: "bar_s",    x: 1030, y: 635,  room: "bar" },
    { id: "cy_n",     x: 1325, y: 425,  room: "courtyard" },
    { id: "cy_w",     x: 1235, y: 550,  room: "courtyard" },
    { id: "cy_s",     x: 1375, y: 638,  room: "courtyard" },
    { id: "cy_e",     x: 1495, y: 625,  room: "courtyard" },
    { id: "bil_nw",   x: 1025, y: 760,  room: "billiards" },
    { id: "bil_ne",   x: 1380, y: 755,  room: "billiards" },
    { id: "bil_sw",   x: 1040, y: 975,  room: "billiards" },
    { id: "bil_se",   x: 1410, y: 965,  room: "billiards" },
    { id: "bil_e",    x: 1455, y: 760,  room: "billiards" },
    { id: "mas_n",    x: 1755, y: 635,  room: "master" },
    { id: "mas_c",    x: 1790, y: 805,  room: "master" },
    { id: "mas_s",    x: 1765, y: 990,  room: "master" },
    { id: "bath_c",   x: 2015, y: 805,  room: "master" },
    { id: "att_n",    x: 455,  y: 1010, room: "attic" },
    { id: "att_e",    x: 610,  y: 1135, room: "attic" },
    { id: "att_s",    x: 420,  y: 1320, room: "attic" },
    { id: "lh_w",     x: 780,  y: 1150, room: "lower_hall" },
    { id: "lh_m1",    x: 975,  y: 1165, room: "lower_hall" },
    { id: "lh_c",     x: 1295, y: 1185, room: "lower_hall" },
    { id: "lh_m2",    x: 1415, y: 1150, room: "lower_hall" },
    { id: "lh_e",     x: 1765, y: 1120, room: "lower_hall" },
    { id: "lh_se",    x: 1620, y: 1155, room: "lower_hall" },
    { id: "gue_n",    x: 885,  y: 1300, room: "guest" },
    { id: "gue_e",    x: 945,  y: 1380, room: "guest" },
    { id: "tea_w",    x: 1755, y: 1300, room: "tea_room" },
    { id: "tea_n",    x: 1925, y: 1228, room: "tea_room" },
    { id: "tea_e",    x: 2095, y: 1345, room: "tea_room" },
    { id: "tea_s",    x: 1925, y: 1446, room: "tea_room" },
    { id: "obs_n",    x: 615,  y: 220,  room: "observatory" },
    { id: "stu_w",    x: 1635, y: 455,  room: "study" },
    { id: "stu_e",    x: 1895, y: 455,  room: "study" },
    { id: "gal_m",    x: 580,  y: 830,  room: "gallery" },
    { id: "cy_ne",    x: 1485, y: 465,  room: "courtyard" },
    { id: "att_w",    x: 345,  y: 1190, room: "attic" },
    { id: "lh_mid",   x: 1140, y: 1190, room: "lower_hall" },
    { id: "tea_nw",   x: 1755, y: 1228, room: "tea_room" },
    { id: "tea_sw",   x: 1785, y: 1444, room: "tea_room" },
    { id: "tea_ne",   x: 2085, y: 1228, room: "tea_room" },
    { id: "tea_se",   x: 2085, y: 1444, room: "tea_room" },
    { id: "lh_tean",  x: 1925, y: 1120, room: "lower_hall" },
    { id: "obs_se",   x: 755,  y: 440,  room: "observatory" },
    { id: "cy_sw",    x: 1255, y: 638,  room: "courtyard" }
  ];

  var NAV_EDGES = [
    [0, 45], [45, 1], [0, 2], [2, 57], [57, 1], [1, 3], [2, 10],
    [3, 4], [3, 14], [4, 5], [4, 17], [5, 6],
    [6, 7], [6, 46], [46, 8], [7, 47], [47, 8], [7, 9], [8, 26],
    [10, 11], [11, 12], [10, 48], [48, 12], [48, 13], [12, 30], [13, 21],
    [14, 15], [15, 16], [15, 18], [16, 21],
    [17, 18], [17, 49], [49, 20], [18, 58], [58, 19], [19, 20], [19, 22], [20, 26],
    [21, 22], [21, 23], [22, 25], [22, 24], [23, 24], [23, 34], [24, 36], [25, 27],
    [26, 27], [27, 28], [27, 29], [28, 37],
    [30, 31], [30, 50], [50, 32], [31, 33],
    [33, 34], [33, 39], [34, 51], [51, 35], [35, 36], [36, 38], [38, 37],
    [39, 40],
    [37, 56], [56, 42], [52, 41], [52, 42], [41, 53], [53, 44], [42, 54], [54, 43], [43, 55], [55, 44]
  ];

  var NAV_ADJ = [];
  for (var ni = 0; ni < NAV_NODES.length; ni++) NAV_ADJ.push([]);
  for (var ei = 0; ei < NAV_EDGES.length; ei++) {
    var a = NAV_EDGES[ei][0], b = NAV_EDGES[ei][1];
    var d = hypot2(NAV_NODES[a].x - NAV_NODES[b].x, NAV_NODES[a].y - NAV_NODES[b].y);
    NAV_ADJ[a].push({ to: b, cost: d });
    NAV_ADJ[b].push({ to: a, cost: d });
  }

  // ── Prebuilt Static Collider Lists (Avoids per-frame GC allocations on iPhone 4s!) ──
  var STATIC_LOBBY_COLS = [];
  for (var lw = 0; lw < LOBBY_WALLS.length; lw++) STATIC_LOBBY_COLS.push(LOBBY_WALLS[lw]);
  for (var lp = 0; lp < LOBBY_PROPS.length; lp++) if (LOBBY_PROPS[lp].col) STATIC_LOBBY_COLS.push(LOBBY_PROPS[lp].col);

  var STATIC_MANOR_COLS = [];
  for (var mw = 0; mw < WALLS.length; mw++) STATIC_MANOR_COLS.push(WALLS[mw]);
  for (var mp = 0; mp < PROPS.length; mp++) if (PROPS[mp].col) STATIC_MANOR_COLS.push(PROPS[mp].col);

  function resolveCircleCollision(x, y, r, isLobby, nowMs, doorStates, isGhost) {
    if (isGhost) {
      var minX = isLobby ? 130 : 165, maxX = isLobby ? 970 : 2245;
      var minY = isLobby ? 120 : 130, maxY = isLobby ? 620 : 1475;
      return {
        x: Math.max(minX, Math.min(maxX, x)),
        y: Math.max(minY, Math.min(maxY, y))
      };
    }
    var baseCols = isLobby ? STATIC_LOBBY_COLS : STATIC_MANOR_COLS;
    var hasDoors = (!isLobby && !!doorStates);
    var px = x, py = y;
    var rSq = r * r;
    for (var iter = 0; iter < 3; iter++) {
      for (var i = 0; i < baseCols.length; i++) {
        var c = baseCols[i];
        var cx = Math.max(c.x, Math.min(px, c.x + c.w));
        var cy = Math.max(c.y, Math.min(py, c.y + c.h));
        var dx = px - cx;
        var dy = py - cy;
        var distSq = dx * dx + dy * dy;
        if (distSq < rSq) {
          if (distSq > 0.0001) {
            var dist = Math.sqrt(distSq);
            var push = r - dist;
            px += (dx / dist) * push;
            py += (dy / dist) * push;
          } else {
            var left = px - c.x;
            var right = (c.x + c.w) - px;
            var top = py - c.y;
            var bot = (c.y + c.h) - py;
            var m = Math.min(left, right, top, bot);
            if (m === left) px = c.x - r;
            else if (m === right) px = c.x + c.w + r;
            else if (m === top) py = c.y - r;
            else py = c.y + c.h + r;
          }
        }
      }
      if (hasDoors) {
        for (var k = 0; k < DOORS.length; k++) {
          var dr = DOORS[k];
          if (!doorStates[dr.id] || doorStates[dr.id] <= nowMs) continue;
          var dcx = Math.max(dr.x, Math.min(px, dr.x + dr.w));
          var dcy = Math.max(dr.y, Math.min(py, dr.y + dr.h));
          var ddx = px - dcx, ddy = py - dcy;
          var ddSq = ddx * ddx + ddy * ddy;
          if (ddSq < rSq) {
            if (ddSq > 0.0001) {
              var dd = Math.sqrt(ddSq);
              var dp = r - dd;
              px += (ddx / dd) * dp;
              py += (ddy / dd) * dp;
            } else {
              var dl = px - dr.x, drr = (dr.x + dr.w) - px, dt = py - dr.y, db = (dr.y + dr.h) - py;
              var dm = Math.min(dl, drr, dt, db);
              if (dm === dl) px = dr.x - r;
              else if (dm === drr) px = dr.x + dr.w + r;
              else if (dm === dt) py = dr.y - r;
              else py = dr.y + dr.h + r;
            }
          }
        }
      }
    }
    return { x: px, y: py };
  }

  function getRoomAt(x, y, isLobby) {
    if (isLobby) return { id: "lobby", name: "准备大厅" };
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    var best = ROOMS[10], bestD = 1e12;
    for (var j = 0; j < ROOMS.length; j++) {
      var rr = ROOMS[j];
      var cx = rr.x + rr.w * 0.5, cy = rr.y + rr.h * 0.5;
      var d = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d < bestD) { bestD = d; best = rr; }
    }
    return best;
  }

  function isPointBlocked(x, y, r, isLobby, nowMs, doorStates) {
    var baseCols = isLobby ? STATIC_LOBBY_COLS : STATIC_MANOR_COLS;
    var rSq = r * r;
    for (var i = 0; i < baseCols.length; i++) {
      var c = baseCols[i];
      var cx = Math.max(c.x, Math.min(x, c.x + c.w));
      var cy = Math.max(c.y, Math.min(y, c.y + c.h));
      var dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy < rSq) return true;
    }
    if (!isLobby && doorStates) {
      for (var k = 0; k < DOORS.length; k++) {
        var d = DOORS[k];
        if (!doorStates[d.id] || doorStates[d.id] <= nowMs) continue;
        var dcx = Math.max(d.x, Math.min(x, d.x + d.w));
        var dcy = Math.max(d.y, Math.min(y, d.y + d.h));
        var ddx = x - dcx, ddy = y - dcy;
        if (ddx * ddx + ddy * ddy < rSq) return true;
      }
    }
    return false;
  }

  function findLobbyPath(sx, sy, targetIdx) {
    var start = 0, bestD = 1e12;
    for (var i = 0; i < LOBBY_WAYPOINTS.length; i++) {
      var d = hypot2(sx - LOBBY_WAYPOINTS[i].x, sy - LOBBY_WAYPOINTS[i].y);
      if (d < bestD) { bestD = d; start = i; }
    }
    var goal = (targetIdx >= 0 && targetIdx < LOBBY_WAYPOINTS.length) ? targetIdx : Math.floor(Math.random() * LOBBY_WAYPOINTS.length);
    if (start === goal) return [{ x: LOBBY_WAYPOINTS[goal].x, y: LOBBY_WAYPOINTS[goal].y }];
    var open = [start], came = {}, g = {}, f = {}, closed = {};
    g[start] = 0;
    f[start] = hypot2(LOBBY_WAYPOINTS[start].x - LOBBY_WAYPOINTS[goal].x, LOBBY_WAYPOINTS[start].y - LOBBY_WAYPOINTS[goal].y);
    while (open.length > 0) {
      var bi = 0;
      for (var k = 1; k < open.length; k++) if ((f[open[k]] || 1e9) < (f[open[bi]] || 1e9)) bi = k;
      var cur = open.splice(bi, 1)[0];
      if (cur === goal) {
        var path = [];
        var u = cur;
        while (u !== undefined) {
          path.unshift({ x: LOBBY_WAYPOINTS[u].x, y: LOBBY_WAYPOINTS[u].y });
          u = came[u];
        }
        if (path.length > 1) path.shift();
        return path;
      }
      closed[cur] = true;
      var edges = LOBBY_NAV_ADJ[cur];
      for (var e = 0; e < edges.length; e++) {
        var nb = edges[e].to;
        if (closed[nb]) continue;
        var tg = g[cur] + edges[e].cost;
        if (g[nb] === undefined || tg < g[nb]) {
          came[nb] = cur; g[nb] = tg;
          f[nb] = tg + hypot2(LOBBY_WAYPOINTS[nb].x - LOBBY_WAYPOINTS[goal].x, LOBBY_WAYPOINTS[nb].y - LOBBY_WAYPOINTS[goal].y);
          if (open.indexOf(nb) === -1) open.push(nb);
        }
      }
    }
    return [{ x: LOBBY_WAYPOINTS[goal].x, y: LOBBY_WAYPOINTS[goal].y }];
  }

  function nearestNavNode(x, y) {
    var best = 0, bestD = 1e12;
    for (var i = 0; i < NAV_NODES.length; i++) {
      var dx = x - NAV_NODES[i].x, dy = y - NAV_NODES[i].y;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function findPath(sx, sy, tx, ty) {
    var start = nearestNavNode(sx, sy);
    var goal = nearestNavNode(tx, ty);
    if (start === goal) return [{ x: tx, y: ty }];
    var open = [start];
    var came = {};
    var g = {}; g[start] = 0;
    var f = {}; f[start] = hypot2(NAV_NODES[start].x - NAV_NODES[goal].x, NAV_NODES[start].y - NAV_NODES[goal].y);
    var closed = {};
    while (open.length > 0) {
      var bestIdx = 0;
      for (var i = 1; i < open.length; i++) {
        if ((f[open[i]] || 1e9) < (f[open[bestIdx]] || 1e9)) bestIdx = i;
      }
      var cur = open.splice(bestIdx, 1)[0];
      if (cur === goal) {
        var path = [{ x: tx, y: ty }];
        var u = cur;
        while (u !== undefined) {
          path.unshift({ x: NAV_NODES[u].x, y: NAV_NODES[u].y });
          u = came[u];
        }
        if (path.length > 2) path.shift();
        return path;
      }
      closed[cur] = true;
      var edges = NAV_ADJ[cur];
      for (var j = 0; j < edges.length; j++) {
        var nb = edges[j].to;
        if (closed[nb]) continue;
        var tg = g[cur] + edges[j].cost;
        if (g[nb] === undefined || tg < g[nb]) {
          came[nb] = cur;
          g[nb] = tg;
          f[nb] = tg + hypot2(NAV_NODES[nb].x - NAV_NODES[goal].x, NAV_NODES[nb].y - NAV_NODES[goal].y);
          if (open.indexOf(nb) === -1) open.push(nb);
        }
      }
    }
    return [{ x: tx, y: ty }];
  }

  // ── Low-Overhead 2D Raycast Line-of-Sight Shadow Engine (Cached >4px threshold!) ──
  function getOpaqueSegments(ox, oy, maxDist, nowMs, doorStates) {
    var segs = [];
    var pad = maxDist + 60;
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (w.transparent) continue;
      if (w.x + w.w < ox - pad || w.x > ox + pad || w.y + w.h < oy - pad || w.y > oy + pad) continue;
      segs.push([w.x, w.y, w.x + w.w, w.y]);
      segs.push([w.x + w.w, w.y, w.x + w.w, w.y + w.h]);
      segs.push([w.x + w.w, w.y + w.h, w.x, w.y + w.h]);
      segs.push([w.x, w.y + w.h, w.x, w.y]);
    }
    if (doorStates) {
      for (var k = 0; k < DOORS.length; k++) {
        var d = DOORS[k];
        if (!doorStates[d.id] || doorStates[d.id] <= nowMs) continue;
        if (d.x + d.w < ox - pad || d.x > ox + pad || d.y + d.h < oy - pad || d.y > oy + pad) continue;
        segs.push([d.x, d.y, d.x + d.w, d.y]);
        segs.push([d.x + d.w, d.y, d.x + d.w, d.y + d.h]);
        segs.push([d.x + d.w, d.y + d.h, d.x, d.y + d.h]);
        segs.push([d.x, d.y + d.h, d.x, d.y]);
      }
    }
    var bx0 = ox - maxDist, by0 = oy - maxDist, bx1 = ox + maxDist, by1 = oy + maxDist;
    segs.push([bx0, by0, bx1, by0]);
    segs.push([bx1, by0, bx1, by1]);
    segs.push([bx1, by1, bx0, by1]);
    segs.push([bx0, by1, bx0, by0]);
    return segs;
  }

  function raySegmentIntersect(ox, oy, dx, dy, x1, y1, x2, y2) {
    var sx = x2 - x1, sy = y2 - y1;
    var denom = dx * sy - dy * sx;
    if (Math.abs(denom) < 1e-8) return null;
    var qpx = x1 - ox, qpy = y1 - oy;
    var t = (qpx * sy - qpy * sx) / denom;
    var u = (qpx * dy - qpy * dx) / denom;
    if (t >= 0 && u >= -0.0001 && u <= 1.0001) return t;
    return null;
  }

  function computeVisibilityPolygon(ox, oy, maxDist, nowMs, doorStates) {
    var segs = getOpaqueSegments(ox, oy, maxDist, nowMs, doorStates);
    var seenPts = {};
    var angles = [];
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      var k1 = (s[0] | 0) + "," + (s[1] | 0);
      if (!seenPts[k1]) {
        seenPts[k1] = true;
        var a1 = Math.atan2(s[1] - oy, s[0] - ox);
        angles.push(a1 - 0.00035, a1 + 0.00035);
      }
      var k2 = (s[2] | 0) + "," + (s[3] | 0);
      if (!seenPts[k2]) {
        seenPts[k2] = true;
        var a2 = Math.atan2(s[3] - oy, s[2] - ox);
        angles.push(a2 - 0.00035, a2 + 0.00035);
      }
    }
    var pts = [];
    for (var j = 0; j < angles.length; j++) {
      var ang = angles[j];
      var dx = Math.cos(ang), dy = Math.sin(ang);
      var minT = maxDist * 1.45;
      for (var k = 0; k < segs.length; k++) {
        var sg = segs[k];
        var t = raySegmentIntersect(ox, oy, dx, dy, sg[0], sg[1], sg[2], sg[3]);
        if (t !== null && t < minT) minT = t;
      }
      pts.push({ x: ox + dx * minT, y: oy + dy * minT, a: ang });
    }
    pts.sort(function (p1, p2) { return p1.a - p2.a; });
    return pts;
  }

  function hasLineOfSight(x1, y1, x2, y2, nowMs, doorStates) {
    var dx = x2 - x1, dy = y2 - y1;
    var dist = hypot2(dx, dy);
    if (dist < 4) return true;
    var ux = dx / dist, uy = dy / dist;
    var minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
    var minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (w.transparent) continue;
      if (maxX < w.x || minX > w.x + w.w || maxY < w.y || minY > w.y + w.h) continue;
      var t;
      t = raySegmentIntersect(x1, y1, ux, uy, w.x, w.y, w.x + w.w, w.y);
      if (t !== null && t > 2 && t < dist - 4) return false;
      t = raySegmentIntersect(x1, y1, ux, uy, w.x + w.w, w.y, w.x + w.w, w.y + w.h);
      if (t !== null && t > 2 && t < dist - 4) return false;
      t = raySegmentIntersect(x1, y1, ux, uy, w.x + w.w, w.y + w.h, w.x, w.y + w.h);
      if (t !== null && t > 2 && t < dist - 4) return false;
      t = raySegmentIntersect(x1, y1, ux, uy, w.x, w.y + w.h, w.x, w.y);
      if (t !== null && t > 2 && t < dist - 4) return false;
    }
    if (doorStates) {
      for (var k = 0; k < DOORS.length; k++) {
        var d = DOORS[k];
        if (!doorStates[d.id] || doorStates[d.id] <= nowMs) continue;
        var t2;
        t2 = raySegmentIntersect(x1, y1, ux, uy, d.x, d.y, d.x + d.w, d.y);
        if (t2 !== null && t2 > 2 && t2 < dist - 4) return false;
        t2 = raySegmentIntersect(x1, y1, ux, uy, d.x + d.w, d.y, d.x + d.w, d.y + d.h);
        if (t2 !== null && t2 > 2 && t2 < dist - 4) return false;
        t2 = raySegmentIntersect(x1, y1, ux, uy, d.x + d.w, d.y + d.h, d.x, d.y + d.h);
        if (t2 !== null && t2 > 2 && t2 < dist - 4) return false;
        t2 = raySegmentIntersect(x1, y1, ux, uy, d.x, d.y + d.h, d.x, d.y);
        if (t2 !== null && t2 > 2 && t2 < dist - 4) return false;
      }
    }
    return true;
  }

  // ── Cached Offscreen Static Floor + Wall Backdrop (SGX543MP2 <= 2048px Safe!) ──
  var manorFloorCanvas = null;
  var lobbyFloorCanvas = null;
  var shadowCanvas = null;

  // Visibility polygon cache (only recomputes when moved >4px or door/lights change!)
  var visCache = { x: -9999, y: -9999, maxDist: 0, doorSig: "", poly: null };

  function getDoorSignature(nowMs, doorStates) {
    if (!doorStates) return "0";
    var bits = 0;
    for (var i = 0; i < DOORS.length; i++) {
      if (doorStates[DOORS[i].id] && doorStates[DOORS[i].id] > nowMs) {
        bits |= (1 << i);
      }
    }
    return String(bits);
  }

  function drawWoodPlanks(ctx, x, y, w, h, base, line, spacing) {
    ctx.fillStyle = base;
    ctx.fillRect(x, y, w, h);
    var row = 0;
    for (var py0 = y; py0 < y + h; py0 += spacing) {
      var rh = Math.min(spacing, y + h - py0);
      if (row % 3 === 0) {
        ctx.fillStyle = "rgba(255,236,204,0.035)";
        ctx.fillRect(x, py0, w, rh);
      } else if (row % 3 === 2) {
        ctx.fillStyle = "rgba(0,0,0,0.045)";
        ctx.fillRect(x, py0, w, rh);
      }
      row++;
    }
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.5;
    for (var py = y + spacing; py < y + h; py += spacing) {
      ctx.beginPath(); ctx.moveTo(x, py); ctx.lineTo(x + w, py); ctx.stroke();
    }
    for (var px = x + 64; px < x + w; px += 96) {
      for (var py2 = y; py2 < y + h; py2 += spacing * 2) {
        ctx.beginPath(); ctx.moveTo(px, py2); ctx.lineTo(px, Math.min(y + h, py2 + spacing)); ctx.stroke();
      }
    }
  }

  function drawCarpet(ctx, x, y, w, h, mainColor, borderColor) {
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(x + 3, y + 3, w, h);
    ctx.strokeStyle = "#d9c28a";
    ctx.lineWidth = 1.6;
    for (var fy = y + 5; fy < y + h - 4; fy += 7) {
      ctx.beginPath(); ctx.moveTo(x - 6, fy); ctx.lineTo(x, fy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + w, fy); ctx.lineTo(x + w + 6, fy); ctx.stroke();
    }
    ctx.fillStyle = mainColor;
    ctx.fillRect(x, y, w, h);
    var cg = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, Math.min(w, h) * 0.1, x + w * 0.5, y + h * 0.5, Math.max(w, h) * 0.65);
    cg.addColorStop(0, "rgba(255,220,175,0.09)");
    cg.addColorStop(1, "rgba(0,0,0,0.14)");
    ctx.fillStyle = cg;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 5;
    ctx.strokeRect(x + 7, y + 7, w - 14, h - 14);
    ctx.strokeStyle = "rgba(250,224,140,0.32)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 14, y + 14, Math.max(2, w - 28), Math.max(2, h - 28));
    ctx.strokeStyle = "rgba(0,0,0,0.34)";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
  }

  function drawWallPicture(ctx, x, y, w, h, frameColor, bgColor, artType) {
    ctx.fillStyle = frameColor;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#1a120e";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = bgColor;
    ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    if (artType === "portrait") {
      ctx.fillStyle = "#d9c2a3";
      ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.42, Math.min(w, h) * 0.18, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#3a2c26";
      ctx.fillRect(x + w * 0.3, y + h * 0.58, w * 0.4, h * 0.3);
    } else if (artType === "landscape") {
      ctx.fillStyle = "#3a5a40";
      ctx.fillRect(x + 4, y + h * 0.55, w - 8, h * 0.45 - 4);
      ctx.fillStyle = "#e9c46a";
      ctx.beginPath(); ctx.arc(x + w * 0.72, y + h * 0.32, 4, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawWainscoting(ctx, x, y, w, h, wallColor, trimColor) {
    ctx.fillStyle = wallColor;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = trimColor;
    ctx.fillRect(x, y + h - 14, w, 14);
    ctx.strokeStyle = "#16100d";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + w, y + h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, y + h - 14); ctx.lineTo(x + w, y + h - 14); ctx.stroke();
  }

  function buildManorFloorCache() {
    var c = document.createElement("canvas");
    c.width = Math.round(WORLD_W * MANOR_CACHE_SCALE);
    c.height = Math.round(WORLD_H * MANOR_CACHE_SCALE);
    var ctx = c.getContext("2d");
    ctx.save();
    ctx.scale(MANOR_CACHE_SCALE, MANOR_CACHE_SCALE);

    ctx.fillStyle = "#0e1522";
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    ctx.fillStyle = "#142030";
    var trees = [[85, 1080], [140, 1280], [110, 1440], [2335, 340], [2315, 760], [2325, 1120]];
    for (var ti = 0; ti < trees.length; ti++) {
      var tx = trees[ti][0], ty = trees[ti][1];
      ctx.beginPath(); ctx.arc(tx, ty, 52, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#091019"; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.fillStyle = "#1e2736";
    ctx.fillRect(660, 1500, 1540, 95);
    for (var wx = 720; wx <= 2120; wx += 155) {
      ctx.fillStyle = "#12161e";
      ctx.fillRect(wx, 1525, 58, 55);
      ctx.fillStyle = "#4c3f26";
      ctx.fillRect(wx + 5, 1530, 21, 21);
      ctx.fillRect(wx + 32, 1530, 21, 21);
      ctx.fillRect(wx + 5, 1555, 21, 21);
      ctx.fillRect(wx + 32, 1555, 21, 21);
    }

    // Observatory
    drawWoodPlanks(ctx, 200, 120, 660, 400, "#4c3424", "rgba(0,0,0,0.25)", 24);
    ctx.fillStyle = "#5f412c";
    ctx.beginPath(); ctx.arc(270, 325, 175, -Math.PI * 0.55, Math.PI * 0.55); ctx.fill();
    ctx.strokeStyle = "#1c120d"; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = "#7a5337";
    ctx.beginPath(); ctx.arc(270, 325, 130, -Math.PI * 0.55, Math.PI * 0.55); ctx.fill();
    ctx.stroke();
    drawCarpet(ctx, 470, 195, 360, 290, "#7b1825", "#a3333d");
    drawWainscoting(ctx, 200, 120, 650, 48, "#4b3828", "#2f2116");
    drawWallPicture(ctx, 495, 126, 56, 32, "#b58d3d", "#24344d", "landscape");
    drawWallPicture(ctx, 640, 126, 56, 32, "#b58d3d", "#3a2844", "portrait");

    // Upper Corridor
    drawWoodPlanks(ctx, 860, 120, 700, 240, "#4b3322", "rgba(0,0,0,0.22)", 22);
    drawCarpet(ctx, 860, 205, 700, 115, "#831827", "#b53c45");
    drawWainscoting(ctx, 870, 120, 680, 48, "#513a29", "#302016");
    drawWallPicture(ctx, 960, 126, 44, 34, "#c59d45", "#2b384c", "portrait");
    drawWallPicture(ctx, 1160, 126, 58, 34, "#c59d45", "#2d4332", "landscape");
    drawWallPicture(ctx, 1390, 126, 44, 34, "#c59d45", "#4c2b35", "portrait");

    // Study
    drawWoodPlanks(ctx, 1560, 120, 420, 440, "#4a3022", "rgba(0,0,0,0.24)", 24);
    drawCarpet(ctx, 1595, 185, 345, 345, "#8a1b2b", "#b23743");
    drawWainscoting(ctx, 1570, 120, 400, 48, "#473528", "#2d1f16");
    ctx.fillStyle = "#5c3b22"; ctx.fillRect(1710, 124, 115, 42);
    ctx.strokeStyle = "#17100c"; ctx.lineWidth = 2.5; ctx.strokeRect(1710, 124, 115, 42);
    var bookCols = ["#a63a3a", "#3a6ea5", "#c9a227", "#4a7c59", "#7b4b94"];
    for (var bx = 1716; bx < 1816; bx += 11) {
      ctx.fillStyle = bookCols[(bx / 11 | 0) % bookCols.length];
      ctx.fillRect(bx, 130, 8, 13);
      ctx.fillRect(bx, 147, 8, 13);
    }
    ctx.fillStyle = "#64748b"; ctx.fillRect(1622, 132, 34, 34);
    ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 2.5; ctx.strokeRect(1622, 132, 34, 34);
    ctx.fillStyle = "#facc15"; ctx.beginPath(); ctx.moveTo(1641, 137); ctx.lineTo(1632, 150); ctx.lineTo(1639, 150); ctx.lineTo(1636, 161); ctx.lineTo(1647, 147); ctx.lineTo(1640, 147); ctx.closePath(); ctx.fill();

    // Stage
    drawWoodPlanks(ctx, 1980, 160, 280, 420, "#374963", "rgba(10,18,30,0.34)", 26);
    drawWainscoting(ctx, 1990, 160, 270, 42, "#2a3950", "#1b2638");
    ctx.fillStyle = "rgba(186,230,253,0.45)";
    var shards = [[2030, 310], [2065, 445], [2185, 480], [2145, 260], [2200, 330]];
    for (var si = 0; si < shards.length; si++) {
      ctx.beginPath();
      ctx.moveTo(shards[si][0], shards[si][1]);
      ctx.lineTo(shards[si][0] + 18, shards[si][1] + 6);
      ctx.lineTo(shards[si][0] + 7, shards[si][1] + 19);
      ctx.closePath(); ctx.fill();
    }

    // Gallery
    drawWoodPlanks(ctx, 160, 520, 680, 400, "#997834", "rgba(50,35,10,0.22)", 26);
    ctx.fillStyle = "#3f3224";
    ctx.beginPath(); ctx.arc(225, 720, 155, -Math.PI * 0.52, Math.PI * 0.52); ctx.fill();
    ctx.strokeStyle = "#1b140e"; ctx.lineWidth = 4; ctx.stroke();
    drawWainscoting(ctx, 170, 520, 660, 52, "#6c562c", "#403118");
    drawWallPicture(ctx, 360, 528, 48, 36, "#d4af37", "#3d5a58", "portrait");
    drawWallPicture(ctx, 440, 528, 48, 36, "#d4af37", "#52364c", "landscape");
    drawWallPicture(ctx, 680, 528, 52, 36, "#d4af37", "#3a4d39", "portrait");
    drawWallPicture(ctx, 755, 528, 48, 36, "#d4af37", "#4f3c2d", "landscape");

    // Bar
    drawWoodPlanks(ctx, 860, 360, 320, 330, "#5c2732", "rgba(0,0,0,0.26)", 24);
    drawWainscoting(ctx, 870, 360, 300, 44, "#4b2d22", "#2b1912");

    // Courtyard
    ctx.fillStyle = "#2b303a";
    ctx.fillRect(1180, 360, 380, 330);
    ctx.strokeStyle = "rgba(0,0,0,0.34)";
    ctx.lineWidth = 1.5;
    for (var cx = 1180; cx < 1560; cx += 38) {
      for (var cy = 360; cy < 690; cy += 34) {
        ctx.strokeRect(cx + ((cy / 34) % 2 ? 12 : 0), cy, 38, 34);
      }
    }
    ctx.fillStyle = "#3c4352";
    ctx.fillRect(1190, 370, 360, 76);
    ctx.strokeStyle = "#161920"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(1190, 446); ctx.lineTo(1550, 446); ctx.stroke();

    // Billiard Room
    drawWoodPlanks(ctx, 840, 690, 720, 360, "#543825", "rgba(0,0,0,0.24)", 24);
    drawCarpet(ctx, 1020, 735, 450, 275, "#7d1826", "#aa3741");
    drawWainscoting(ctx, 850, 690, 700, 44, "#4d3523", "#2b1c12");
    ctx.fillStyle = "#5c3b22"; ctx.fillRect(1165, 696, 86, 36);
    ctx.strokeStyle = "#18100c"; ctx.lineWidth = 2; ctx.strokeRect(1165, 696, 86, 36);
    for (var qx = 1178; qx <= 1238; qx += 12) {
      ctx.strokeStyle = "#d9b37c"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(qx, 699); ctx.lineTo(qx, 729); ctx.stroke();
    }

    // Master Bedroom & Bathroom
    drawWoodPlanks(ctx, 1560, 560, 350, 490, "#62432a", "rgba(0,0,0,0.22)", 24);
    drawCarpet(ctx, 1690, 560, 125, 165, "#831827", "#b13c45");
    drawCarpet(ctx, 1575, 795, 185, 180, "#594836", "#8c7253");
    for (var bx2 = 1920; bx2 < 2180; bx2 += 26) {
      for (var by2 = 570; by2 < 1045; by2 += 26) {
        ctx.fillStyle = (((bx2 / 26 | 0) + (by2 / 26 | 0)) % 2 === 0) ? "#dfd4be" : "#c8ba9f";
        ctx.fillRect(bx2, by2, 26, 26);
      }
    }
    drawWainscoting(ctx, 1920, 560, 260, 44, "#857a67", "#5a5143");

    // Attic
    drawWoodPlanks(ctx, 260, 920, 420, 480, "#5a3d28", "rgba(0,0,0,0.32)", 22);
    drawWainscoting(ctx, 260, 920, 410, 46, "#462f1e", "#2b1c12");
    ctx.strokeStyle = "rgba(226,232,240,0.35)"; ctx.lineWidth = 1.4;
    for (var wa = 0; wa <= 5; wa++) {
      var ang = (wa / 5) * Math.PI * 0.5;
      ctx.beginPath(); ctx.moveTo(260, 925); ctx.lineTo(260 + Math.cos(ang) * 75, 925 + Math.sin(ang) * 75); ctx.stroke();
    }

    // Lower Corridor
    drawWoodPlanks(ctx, 680, 1050, 1000, 190, "#4f3422", "rgba(0,0,0,0.22)", 22);
    drawCarpet(ctx, 690, 1110, 980, 96, "#8a1828", "#ba3c47");
    drawWainscoting(ctx, 690, 1050, 980, 42, "#513926", "#2f1f14");

    // Stairwell Balcony
    ctx.fillStyle = "#191210";
    ctx.fillRect(STAIRWELL_BALCONY.x, STAIRWELL_BALCONY.y, STAIRWELL_BALCONY.w, STAIRWELL_BALCONY.h);
    for (var st = 0; st < 8; st++) {
      ctx.fillStyle = st % 2 === 0 ? "#473021" : "#3a2619";
      ctx.fillRect(1110 + st * 14, 1270 + st * 22, 160, 22);
      ctx.fillRect(1480 - st * 14, 1270 + st * 22, 160, 22);
    }
    ctx.fillStyle = "rgba(250,204,21,0.14)";
    ctx.beginPath(); ctx.arc(1380, 1340, 82, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ca9a2e"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(1380, 1340, 38, 0, Math.PI * 2); ctx.stroke();
    for (var ca = 0; ca < 6; ca++) {
      var cang = (ca / 6) * Math.PI * 2;
      ctx.fillStyle = "#fef08a";
      ctx.beginPath(); ctx.arc(1380 + Math.cos(cang) * 38, 1340 + Math.sin(cang) * 38, 6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = "#5c3921";
    ctx.fillRect(1080, 1226, 600, 18);
    ctx.strokeStyle = "#1a100a"; ctx.lineWidth = 2.5;
    ctx.strokeRect(1080, 1226, 600, 18);
    for (var rx = 1096; rx < 1670; rx += 22) {
      ctx.fillStyle = "#3a2213";
      ctx.fillRect(rx, 1244, 6, 18);
    }

    // Guest Room
    drawWoodPlanks(ctx, 680, 1240, 400, 250, "#66362d", "rgba(0,0,0,0.22)", 24);
    drawCarpet(ctx, 735, 1280, 240, 175, "#9c8260", "#c2a985");
    drawWainscoting(ctx, 690, 1240, 380, 44, "#4b2c25", "#2d1914");
    drawWallPicture(ctx, 725, 1246, 46, 32, "#c29b3f", "#27374d", "portrait");
    drawWallPicture(ctx, 975, 1246, 46, 32, "#c29b3f", "#453328", "landscape");

    // Tea Room
    drawWoodPlanks(ctx, 1680, 1180, 500, 310, "#5e2a34", "rgba(0,0,0,0.22)", 24);
    drawCarpet(ctx, 1745, 1230, 380, 225, "#7d2236", "#b84556");
    drawWainscoting(ctx, 1690, 1180, 480, 44, "#4e2d34", "#2c171c");
    drawWallPicture(ctx, 1740, 1186, 54, 32, "#d4af37", "#314e44", "landscape");
    drawWallPicture(ctx, 2040, 1186, 54, 32, "#d4af37", "#4c2c42", "portrait");

    // Subtle Floor Shadows along North Wall bases
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    for (var wi = 0; wi < WALLS.length; wi++) {
      var ww = WALLS[wi];
      if (!ww.transparent) ctx.fillRect(ww.x, ww.y + ww.h, ww.w, 12);
    }

    ctx.restore();
    manorFloorCanvas = c;
    return c;
  }

  function buildLobbyFloorCache() {
    var c = document.createElement("canvas");
    c.width = LOBBY_W;
    c.height = LOBBY_H;
    var ctx = c.getContext("2d");

    var bg = ctx.createRadialGradient(LOBBY_W * 0.5, LOBBY_H * 0.5, 80, LOBBY_W * 0.5, LOBBY_H * 0.5, 580);
    bg.addColorStop(0, "#3a1e59");
    bg.addColorStop(0.65, "#1b0d2c");
    bg.addColorStop(1, "#090410");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, LOBBY_W, LOBBY_H);

    ctx.fillStyle = "#5b21b6";
    ctx.beginPath();
    ctx.moveTo(95, 645); ctx.lineTo(220, 695); ctx.lineTo(440, 665);
    ctx.lineTo(680, 705); ctx.lineTo(910, 665); ctx.lineTo(1005, 625);
    ctx.lineTo(1005, 115); ctx.lineTo(95, 115); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#12071f"; ctx.lineWidth = 5; ctx.stroke();

    ctx.fillStyle = "#3a2e4d";
    ctx.fillRect(120, 110, 860, 520);
    ctx.fillStyle = "#6c4327";
    ellipsePath(ctx, 565, 375, 220, 130, 0);
    ctx.fill();
    ctx.strokeStyle = "#2a190e"; ctx.lineWidth = 4; ctx.stroke();

    drawWoodPlanks(ctx, 120, 405, 232, 225, "#745c50", "rgba(0,0,0,0.22)", 22);
    for (var lx = 138; lx < 325; lx += 36) {
      ctx.fillStyle = "#5b5563";
      ctx.fillRect(lx, 412, 32, 46);
      ctx.strokeStyle = "#1a1621"; ctx.lineWidth = 2.5; ctx.strokeRect(lx, 412, 32, 46);
      ctx.fillStyle = "#2e2a35";
      ctx.fillRect(lx + 6, 420, 20, 4);
      ctx.fillRect(lx + 6, 428, 20, 4);
    }
    ctx.fillStyle = "rgba(250, 204, 21, 0.18)";
    ctx.fillRect(160, 485, 155, 100);
    ctx.strokeStyle = "rgba(250, 204, 21, 0.55)";
    setDashSafe(ctx, [6, 4]); ctx.lineWidth = 2;
    ctx.strokeRect(160, 485, 155, 100);
    setDashSafe(ctx, []);
    ctx.fillStyle = "#fef08a";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("👗 换装 / 配色间", 237, 540);

    ctx.fillStyle = "#4c3b64";
    ctx.fillRect(120, 110, 860, 68);
    ctx.strokeStyle = "#171122"; ctx.lineWidth = 3;
    ctx.strokeRect(120, 110, 860, 68);

    var notes = [[360, 210, "#fde047"], [720, 240, "#f9a8d4"], [755, 485, "#93c5fd"], [430, 560, "#86efac"]];
    for (var ni2 = 0; ni2 < notes.length; ni2++) {
      ctx.save();
      ctx.translate(notes[ni2][0], notes[ni2][1]);
      ctx.rotate((ni2 - 1.5) * 0.35);
      ctx.fillStyle = notes[ni2][2];
      ctx.fillRect(-10, -7, 20, 14);
      ctx.strokeStyle = "#1e1b2e"; ctx.lineWidth = 1.5; ctx.strokeRect(-10, -7, 20, 14);
      ctx.restore();
    }

    lobbyFloorCanvas = c;
    return c;
  }

  // ── Viewport-Sliced Floor Cache Blit (Massive fill-rate savings on Apple A5!) ──
  function drawFloorSlice(ctx, isLobby, camX, camY, viewW, viewH, zoom) {
    var cache = isLobby ? (lobbyFloorCanvas || buildLobbyFloorCache()) : (manorFloorCanvas || buildManorFloorCache());
    var scale = isLobby ? LOBBY_CACHE_SCALE : MANOR_CACHE_SCALE;
    var worldW = isLobby ? LOBBY_W : WORLD_W;
    var worldH = isLobby ? LOBBY_H : WORLD_H;

    var halfW = (viewW * 0.5) / zoom + 24;
    var halfH = (viewH * 0.5) / zoom + 24;
    var wx0 = Math.max(0, Math.floor(camX - halfW));
    var wy0 = Math.max(0, Math.floor(camY - halfH));
    var wx1 = Math.min(worldW, Math.ceil(camX + halfW));
    var wy1 = Math.min(worldH, Math.ceil(camY + halfH));
    if (wx1 <= wx0 || wy1 <= wy0) return;

    var sx = wx0 * scale;
    var sy = wy0 * scale;
    var sw = (wx1 - wx0) * scale;
    var sh = (wy1 - wy0) * scale;
    ctx.drawImage(cache, sx, sy, sw, sh, wx0, wy0, wx1 - wx0, wy1 - wy0);
  }

  // ── Draw Y-Sorted Props (100% iOS 6-9 Canvas 2D Compatible) ──
  function drawProp(ctx, p, time, state) {
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    var k = p.kind;
    if (k === "billiards") {
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.fillRect(p.x - 102, p.y - 44, 204, 104);
      ctx.fillStyle = "#5a321b";
      ctx.fillRect(p.x - 100, p.y - 50, 200, 98);
      ctx.strokeStyle = "#150e0a"; ctx.lineWidth = 3.5;
      ctx.strokeRect(p.x - 100, p.y - 50, 200, 98);
      ctx.fillStyle = "#1d7a42";
      ctx.fillRect(p.x - 86, p.y - 36, 172, 70);
      ctx.strokeRect(p.x - 86, p.y - 36, 172, 70);
      ctx.fillStyle = "#0e1210";
      var pk = [[-86, -36], [0, -37], [86, -36], [-86, 34], [0, 35], [86, 34]];
      for (var i = 0; i < pk.length; i++) {
        ctx.beginPath(); ctx.arc(p.x + pk[i][0], p.y + pk[i][1], 7, 0, Math.PI * 2); ctx.fill();
      }
      var balls = [[-45, 0, "#ef4444"], [-56, -7, "#facc15"], [-56, 7, "#22c55e"], [-67, -14, "#3b82f6"], [-67, 0, "#111827"], [-67, 14, "#f97316"], [36, 2, "#ffffff"]];
      for (var b = 0; b < balls.length; b++) {
        ctx.fillStyle = balls[b][2];
        ctx.beginPath(); ctx.arc(p.x + balls[b][0], p.y + balls[b][1], 5.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#111"; ctx.lineWidth = 1.4; ctx.stroke();
      }
      ctx.strokeStyle = "#e2c08d"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(p.x + 8, p.y - 16); ctx.lineTo(p.x + 88, p.y - 22); ctx.stroke();
      ctx.strokeStyle = "#150e0a"; ctx.lineWidth = 1.2; ctx.stroke();
    } else if (k === "piano") {
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(p.x - 68, p.y - 45, 134, 108);
      ctx.fillStyle = "#2b1d17";
      ctx.beginPath();
      ctx.moveTo(p.x - 66, p.y - 52);
      ctx.lineTo(p.x + 56, p.y - 52);
      ctx.lineTo(p.x + 56, p.y + 8);
      ctx.quadraticCurveTo(p.x + 50, p.y + 55, p.x - 10, p.y + 52);
      ctx.lineTo(p.x - 66, p.y + 52);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "#100a08"; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(p.x + 36, p.y - 44, 16, 48);
      ctx.strokeStyle = "#111"; ctx.lineWidth = 1.8; ctx.strokeRect(p.x + 36, p.y - 44, 16, 48);
      ctx.fillStyle = "#111";
      for (var ky = -40; ky <= -4; ky += 8) ctx.fillRect(p.x + 36, p.y + ky, 9, 4);
      ctx.fillStyle = "#8f1d2c";
      ctx.fillRect(p.x + 58, p.y - 32, 22, 30);
      ctx.strokeStyle = "#150a0a"; ctx.lineWidth = 2.5; ctx.strokeRect(p.x + 58, p.y - 32, 22, 30);
    } else if (k === "trex") {
      ctx.strokeStyle = "#d9cdb8"; ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(p.x + 12, p.y - 82);
      ctx.bezierCurveTo(p.x - 42, p.y - 20, p.x - 58, p.y + 55, p.x + 36, p.y + 98);
      ctx.stroke();
      ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 2.5; ctx.stroke();
      for (var r = 0; r < 6; r++) {
        var ry = p.y - 46 + r * 17;
        ctx.strokeStyle = "#e6dcc8"; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(p.x - 16, ry, 28 - r * 2, -0.7, 1.3); ctx.stroke();
        ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 1.8; ctx.stroke();
      }
      ctx.strokeStyle = "#e6dcc8"; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(p.x + 2, p.y - 38); ctx.lineTo(p.x + 28, p.y - 26); ctx.lineTo(p.x + 34, p.y - 14); ctx.stroke();
      ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 2; ctx.stroke();
      ctx.strokeStyle = "#e6dcc8"; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(p.x - 16, p.y + 38); ctx.lineTo(p.x + 24, p.y + 52); ctx.lineTo(p.x + 12, p.y + 84); ctx.stroke();
      ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = "#ebe3d0";
      ellipsePath(ctx, p.x + 18, p.y - 95, 42, 28, 0.25);
      ctx.fill(); ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = "#2b211a";
      ellipsePath(ctx, p.x + 12, p.y - 102, 11, 9, 0.2); ctx.fill();
      ctx.fillStyle = "#fff8eb";
      for (var tt = 0; tt < 5; tt++) {
        ctx.beginPath();
        ctx.moveTo(p.x + 8 + tt * 9, p.y - 72);
        ctx.lineTo(p.x + 12 + tt * 9, p.y - 61);
        ctx.lineTo(p.x + 16 + tt * 9, p.y - 72);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    } else if (k === "glass_case") {
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.fillRect(p.x - 38, p.y - 25, 76, 70);
      ctx.fillStyle = "#5c3b20";
      ctx.fillRect(p.x - 36, p.y + 8, 72, 34);
      ctx.strokeStyle = "#150e0a"; ctx.lineWidth = 3; ctx.strokeRect(p.x - 36, p.y + 8, 72, 34);
      ctx.fillStyle = "#d4af37";
      ctx.beginPath(); ctx.arc(p.x, p.y - 8, 16, 0, Math.PI * 2); ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(186,230,253,0.28)";
      ctx.fillRect(p.x - 32, p.y - 38, 64, 52);
      ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 2.5; ctx.strokeRect(p.x - 32, p.y - 38, 64, 52);
    } else if (k === "orrery") {
      ctx.fillStyle = "#6c4829";
      ctx.beginPath(); ctx.arc(p.x, p.y, 54, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#1a110b"; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.strokeStyle = "#d4af37"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, 40, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(p.x, p.y, 24, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#facc15";
      ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      var a1 = time * 0.8, a2 = -time * 0.5 + 2.1;
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath(); ctx.arc(p.x + Math.cos(a1) * 24, p.y + Math.sin(a1) * 24, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f97316";
      ctx.beginPath(); ctx.arc(p.x + Math.cos(a2) * 40, p.y + Math.sin(a2) * 40, 7.5, 0, Math.PI * 2); ctx.fill();
    } else if (k === "telescope") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-0.42);
      ctx.fillStyle = "#b08942";
      ctx.fillRect(-56, -20, 116, 40);
      ctx.strokeStyle = "#1a110a"; ctx.lineWidth = 3.5; ctx.strokeRect(-56, -20, 116, 40);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(-62, -23, 14, 46); ctx.strokeRect(-62, -23, 14, 46);
      ctx.restore();
    } else if (k === "fountain") {
      ctx.fillStyle = "#4b5563";
      ctx.beginPath(); ctx.arc(p.x, p.y, 54, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#111827"; ctx.lineWidth = 4; ctx.stroke();
      var glow = ctx.createRadialGradient(p.x, p.y, 6, p.x, p.y, 44);
      glow.addColorStop(0, "#60a5fa");
      glow.addColorStop(0.6, "#1d4ed8");
      glow.addColorStop(1, "#0f172a");
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, 43, 0, Math.PI * 2); ctx.fill();
      var rr = 14 + ((time * 22) % 26);
      ctx.strokeStyle = "rgba(191,219,254," + (1 - rr / 44).toFixed(2) + ")";
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "#93c5fd";
      ctx.beginPath(); ctx.arc(p.x, p.y - 4, 13, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#1e3a8a"; ctx.lineWidth = 2.5; ctx.stroke();
    } else if (k === "bar_counter") {
      ctx.fillStyle = "#6c341f";
      roundRectPath(ctx, p.x - 62, p.y - 62, 100, 130, 16);
      ctx.fill(); ctx.strokeStyle = "#180d08"; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = "#482112";
      ctx.fillRect(p.x - 54, p.y - 50, 62, 106);
      for (var sy = -38; sy <= 42; sy += 38) {
        ctx.fillStyle = "#991b1b";
        ctx.beginPath(); ctx.arc(p.x + 52, p.y + sy, 13, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#1a0a0a"; ctx.lineWidth = 2.5; ctx.stroke();
      }
    } else if (k === "study_desk") {
      ctx.fillStyle = "#5c3921";
      ctx.fillRect(p.x - 74, p.y - 38, 148, 76);
      ctx.strokeStyle = "#150e0a"; ctx.lineWidth = 3.5; ctx.strokeRect(p.x - 74, p.y - 38, 148, 76);
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(p.x - 55, p.y - 20, 26, 20);
      ctx.fillRect(p.x + 22, p.y - 14, 24, 18);
      ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x - 4, p.y - 6, 16, 0, Math.PI * 1.5); ctx.stroke();
    } else if (k === "mirror") {
      ctx.fillStyle = "#7c5a2b";
      roundRectPath(ctx, p.x - 36, p.y - 62, 72, 114, 18); ctx.fill();
      ctx.strokeStyle = "#151118"; ctx.lineWidth = 3.5; ctx.stroke();
      var mg = ctx.createLinearGradient(p.x - 28, p.y - 54, p.x + 28, p.y + 44);
      mg.addColorStop(0, "#93c5fd"); mg.addColorStop(0.5, "#60a5fa"); mg.addColorStop(1, "#1e3a8a");
      ctx.fillStyle = mg;
      roundRectPath(ctx, p.x - 27, p.y - 53, 54, 96, 12); ctx.fill();
      ctx.strokeStyle = "#e0f2fe"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(p.x - 16, p.y - 25); ctx.lineTo(p.x + 5, p.y + 4); ctx.lineTo(p.x + 18, p.y - 10); ctx.stroke();
    } else if (k === "fireplace") {
      ctx.fillStyle = "#573c2e";
      ctx.fillRect(p.x - 28, p.y - 55, 56, 110);
      ctx.strokeStyle = "#160d0a"; ctx.lineWidth = 3.5; ctx.strokeRect(p.x - 28, p.y - 55, 56, 110);
      var fl = 0.85 + Math.sin(time * 9) * 0.15;
      ctx.fillStyle = "rgba(251,146,60," + (0.28 * fl).toFixed(2) + ")";
      ctx.beginPath(); ctx.arc(p.x - 28, p.y, 44, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#f97316";
      ctx.beginPath(); ctx.arc(p.x - 14, p.y, 13 * fl, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fde047";
      ctx.beginPath(); ctx.arc(p.x - 14, p.y, 7 * fl, 0, Math.PI * 2); ctx.fill();
    } else if (k === "bed_master" || k === "bed_guest") {
      ctx.fillStyle = "#4d2f1a";
      ctx.fillRect(p.x - 74, p.y - 62, 148, 126);
      ctx.strokeStyle = "#150d08"; ctx.lineWidth = 3.5; ctx.strokeRect(p.x - 74, p.y - 62, 148, 126);
      ctx.fillStyle = k === "bed_master" ? "#7c6b3a" : "#7c6048";
      ctx.fillRect(p.x - 42, p.y - 54, 108, 110);
      ctx.strokeRect(p.x - 42, p.y - 54, 108, 110);
      ctx.fillStyle = "#e7dfd1";
      ctx.fillRect(p.x - 66, p.y - 48, 22, 42); ctx.strokeRect(p.x - 66, p.y - 48, 22, 42);
      ctx.fillRect(p.x - 66, p.y + 4, 22, 42); ctx.strokeRect(p.x - 66, p.y + 4, 22, 42);
    } else if (k === "bathtub") {
      ctx.fillStyle = "#e5dccb";
      roundRectPath(ctx, p.x - 64, p.y - 34, 128, 68, 24); ctx.fill();
      ctx.strokeStyle = "#1e1b18"; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = "#93c5fd";
      roundRectPath(ctx, p.x - 52, p.y - 24, 104, 48, 18); ctx.fill();
    } else if (k === "bath_sink") {
      ctx.fillStyle = "#e5dccb";
      ctx.beginPath(); ctx.arc(p.x, p.y, 26, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#1e1b18"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#bae6fd";
      ctx.beginPath(); ctx.arc(p.x, p.y, 14, 0, Math.PI * 2); ctx.fill();
    } else if (k === "attic_crates") {
      ctx.fillStyle = "#7a5230";
      ctx.fillRect(p.x - 46, p.y - 42, 52, 52); ctx.strokeStyle = "#1a1109"; ctx.lineWidth = 3; ctx.strokeRect(p.x - 46, p.y - 42, 52, 52);
      ctx.beginPath(); ctx.moveTo(p.x - 46, p.y - 42); ctx.lineTo(p.x + 6, p.y + 10); ctx.stroke();
      ctx.fillStyle = "#694324";
      ctx.fillRect(p.x + 2, p.y - 20, 44, 52); ctx.strokeRect(p.x + 2, p.y - 20, 44, 52);
    } else if (k === "buffet_bush") {
      ctx.fillStyle = "#5c3720";
      ctx.fillRect(p.x - 58, p.y - 22, 116, 44);
      ctx.strokeStyle = "#160d08"; ctx.lineWidth = 3; ctx.strokeRect(p.x - 58, p.y - 22, 116, 44);
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath(); ctx.arc(p.x - 32, p.y - 6, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#4d7c2b";
      ctx.beginPath(); ctx.arc(p.x + 24, p.y - 12, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#c084fc";
      ctx.beginPath(); ctx.arc(p.x + 17, p.y - 18, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x + 31, p.y - 8, 4.5, 0, Math.PI * 2); ctx.fill();
    } else if (k === "meeting_bell") {
      ctx.fillStyle = "#5c2b29";
      ctx.beginPath(); ctx.arc(p.x, p.y, 26, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#160c0b"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#facc15";
      ctx.beginPath(); ctx.arc(p.x, p.y - 6, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fef08a";
      ctx.beginPath(); ctx.arc(p.x - 4, p.y - 10, 4.5, 0, Math.PI * 2); ctx.fill();
    } else if (k === "knight_armor") {
      ctx.fillStyle = "#475569";
      roundRectPath(ctx, p.x - 18, p.y - 36, 36, 54, 10); ctx.fill();
      ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.beginPath(); ctx.arc(p.x, p.y - 42, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(p.x - 9, p.y - 45, 18, 4);
      ctx.fillStyle = "#6366f1";
      ellipsePath(ctx, p.x, p.y - 59, 6, 9, 0.2); ctx.fill();
    } else if (k === "candelabra") {
      ctx.fillStyle = "#5c3920";
      ctx.fillRect(p.x - 22, p.y - 18, 44, 38);
      ctx.strokeStyle = "#160d08"; ctx.lineWidth = 2.5; ctx.strokeRect(p.x - 22, p.y - 18, 44, 38);
      ctx.strokeStyle = "#eab308"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(p.x, p.y + 4); ctx.lineTo(p.x, p.y - 26); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x - 14, p.y - 14); ctx.lineTo(p.x + 14, p.y - 14); ctx.stroke();
      var flick = 4.5 + Math.sin(time * 12) * 1.2;
      ctx.fillStyle = "#fde047";
      ctx.beginPath(); ctx.arc(p.x - 14, p.y - 24, flick, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y - 30, flick, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x + 14, p.y - 24, flick, 0, Math.PI * 2); ctx.fill();
    } else if (k === "tea_sofa") {
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      roundRectPath(ctx, p.x - 58, p.y - 11, 116, 28, 8); ctx.fill();
      ctx.fillStyle = "#4d5d2b";
      roundRectPath(ctx, p.x - 56, p.y - 14, 112, 26, 8); ctx.fill();
      ctx.strokeStyle = "#151a0c"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#627637";
      roundRectPath(ctx, p.x - 48, p.y - 9, 96, 15, 5); ctx.fill();
    } else if (k === "tea_table") {
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      roundRectPath(ctx, p.x - 84, p.y - 30, 168, 78, 10); ctx.fill();
      ctx.fillStyle = "#5c321c";
      roundRectPath(ctx, p.x - 82, p.y - 36, 164, 76, 10); ctx.fill();
      ctx.strokeStyle = "#151a0c"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#f1e8d6";
      ctx.fillRect(p.x - 66, p.y - 20, 132, 44);
      ctx.fillStyle = "#f472b6";
      ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fef9c3";
      ctx.beginPath(); ctx.arc(p.x, p.y - 3, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(p.x - 42, p.y - 4, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(p.x + 42, p.y + 4, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (k === "lobby_statue") {
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ellipsePath(ctx, p.x, p.y + 8, 68, 52, 0); ctx.fill();
      ctx.fillStyle = "#595066";
      ellipsePath(ctx, p.x, p.y, 64, 52, 0); ctx.fill();
      ctx.strokeStyle = "#14101a"; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = "#7a6f8a";
      ctx.beginPath(); ctx.arc(p.x, p.y - 42, 46, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      var lg = 0.8 + Math.sin(time * 4) * 0.2;
      ctx.fillStyle = "rgba(251,191,36," + (0.35 * lg).toFixed(2) + ")";
      ctx.beginPath(); ctx.arc(p.x + 12, p.y + 12, 42, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(p.x, p.y, 24, 28); ctx.strokeRect(p.x, p.y, 24, 28);
    } else if (k === "lobby_desk") {
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.fillRect(p.x - 84, p.y - 34, 168, 84);
      ctx.fillStyle = "#4d2f22";
      ctx.fillRect(p.x - 78, p.y + 30, 156, 16);
      ctx.strokeStyle = "#181018"; ctx.lineWidth = 3; ctx.strokeRect(p.x - 78, p.y + 30, 156, 16);
      ctx.fillStyle = "#6e4736";
      ctx.fillRect(p.x - 80, p.y - 38, 160, 74);
      ctx.strokeStyle = "#181018"; ctx.lineWidth = 3.5; ctx.strokeRect(p.x - 80, p.y - 38, 160, 74);
      ctx.fillStyle = "#334155";
      ctx.fillRect(p.x - 24, p.y - 26, 48, 34); ctx.strokeRect(p.x - 24, p.y - 26, 48, 34);
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(p.x - 18, p.y - 20, 36, 20);
    } else if (k === "lobby_table") {
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.fillRect(p.x - 68, p.y - 26, 136, 68);
      ctx.fillStyle = "#463752";
      ctx.fillRect(p.x - 62, p.y + 24, 124, 14);
      ctx.strokeStyle = "#18101e"; ctx.lineWidth = 2.5; ctx.strokeRect(p.x - 62, p.y + 24, 124, 14);
      ctx.fillStyle = "#5d4c68";
      ctx.fillRect(p.x - 64, p.y - 30, 128, 58);
      ctx.strokeStyle = "#18101e"; ctx.lineWidth = 3; ctx.strokeRect(p.x - 64, p.y - 30, 128, 58);
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(p.x - 36, p.y - 16, 28, 22);
      ctx.fillRect(p.x + 12, p.y - 10, 24, 20);
    } else if (k === "lobby_organ") {
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.fillRect(p.x - 58, p.y - 44, 116, 104);
      ctx.fillStyle = "#5c3921";
      ctx.fillRect(p.x - 54, p.y - 48, 108, 96);
      ctx.strokeStyle = "#181018"; ctx.lineWidth = 3.5; ctx.strokeRect(p.x - 54, p.y - 48, 108, 96);
      ctx.fillStyle = "#facc15";
      ctx.fillRect(p.x - 30, p.y + 8, 60, 18); ctx.strokeRect(p.x - 30, p.y + 8, 60, 18);
    }
    ctx.restore();
  }

  function drawWallTops(ctx, isLobby, nowMs, doorStates, roomCode, hideCode) {
    var walls = isLobby ? LOBBY_WALLS : WALLS;
    ctx.save();
    for (var i = 0; i < walls.length; i++) {
      var w = walls[i];
      if (w.transparent || w.colliderOnly) continue;
      ctx.fillStyle = isLobby ? "#1a1026" : "#151110";
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeStyle = isLobby ? "#3b2358" : "#3a2e26";
      ctx.lineWidth = 2;
      ctx.strokeRect(w.x + 1, w.y + 1, w.w - 2, w.h - 2);
    }
    if (isLobby) {
      ctx.fillStyle = "#1e1b2e";
      ctx.fillRect(435, 118, 240, 48);
      ctx.strokeStyle = "#7c3aed"; ctx.lineWidth = 3; ctx.strokeRect(435, 118, 240, 48);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 26px monospace";
      ctx.textAlign = "center";
      ctx.fillText(hideCode ? "••••••" : String(roomCode || "104826"), 555, 151);
    } else if (doorStates) {
      for (var k = 0; k < DOORS.length; k++) {
        var d = DOORS[k];
        var locked = doorStates[d.id] && doorStates[d.id] > nowMs;
        if (locked) {
          ctx.fillStyle = "#6c361d";
          ctx.fillRect(d.x, d.y, d.w, d.h);
          ctx.strokeStyle = "#f87171"; ctx.lineWidth = 3; ctx.strokeRect(d.x, d.y, d.w, d.h);
          ctx.fillStyle = "#fef08a";
          ctx.font = "bold 14px sans-serif"; ctx.textAlign = "center";
          ctx.fillText("🔒", d.x + d.w * 0.5, d.y + d.h * 0.5 + 5);
        } else {
          ctx.fillStyle = "#3f2718";
          if (d.vert) {
            ctx.fillRect(d.x + 2, d.y - 3, d.w - 4, 8);
            ctx.fillRect(d.x + 2, d.y + d.h - 5, d.w - 4, 8);
          } else {
            ctx.fillRect(d.x - 3, d.y + 2, 8, d.h - 4);
            ctx.fillRect(d.x + d.w - 5, d.y + 2, 8, d.h - 4);
          }
        }
      }
    }
    ctx.restore();
  }

  // ── Half-Res Shadow Canvas + Cached Polygon (>4px move / door state trigger) ──
  function renderVisibilityShadow(ctx, viewW, viewH, camX, camY, zoom, eyeX, eyeY, opts) {
    if (opts.isGhost || opts.isLobby) return;
    if (!shadowCanvas) shadowCanvas = document.createElement("canvas");
    var sScale = 0.5;
    var sw = Math.max(1, Math.ceil(viewW * sScale));
    var sh = Math.max(1, Math.ceil(viewH * sScale));
    if (shadowCanvas.width !== sw || shadowCanvas.height !== sh) {
      shadowCanvas.width = sw;
      shadowCanvas.height = sh;
    }
    var sctx = shadowCanvas.getContext("2d");
    sctx.clearRect(0, 0, sw, sh);

    var sz = zoom * sScale;
    var sx = (eyeX - camX) * sz + sw * 0.5;
    var sy = (eyeY - camY) * sz + sh * 0.5;

    sctx.globalCompositeOperation = "source-over";
    sctx.fillStyle = opts.lightsOut ? "rgba(3, 5, 10, 0.96)" : "rgba(5, 7, 13, 0.88)";
    sctx.fillRect(0, 0, sw, sh);

    sctx.globalCompositeOperation = "destination-out";
    var visionRad = (opts.lightsOut ? 145 : (opts.isDuck ? 460 : 390)) * sz;

    if (opts.birdwatcherActive) {
      var ang = opts.lookAngle || 0;
      var spread = 0.30;
      var bLen = 680 * sz;
      var bg = sctx.createRadialGradient(sx, sy, 20 * sz, sx, sy, bLen);
      bg.addColorStop(0, "rgba(0,0,0,1)");
      bg.addColorStop(0.82, "rgba(0,0,0,0.95)");
      bg.addColorStop(1, "rgba(0,0,0,0)");
      sctx.fillStyle = bg;
      sctx.beginPath();
      sctx.moveTo(sx, sy);
      sctx.arc(sx, sy, bLen, ang - spread, ang + spread);
      sctx.closePath();
      sctx.fill();
      sctx.beginPath(); sctx.arc(sx, sy, 75 * sz, 0, Math.PI * 2); sctx.fill();
    } else {
      var maxDist = opts.lightsOut ? 220 : 620;
      var doorSig = getDoorSignature(opts.nowMs, opts.doorStates);
      var movedDist = hypot2(eyeX - visCache.x, eyeY - visCache.y);
      if (!visCache.poly || movedDist > 4 || visCache.maxDist !== maxDist || visCache.doorSig !== doorSig) {
        visCache.x = eyeX;
        visCache.y = eyeY;
        visCache.maxDist = maxDist;
        visCache.doorSig = doorSig;
        visCache.poly = computeVisibilityPolygon(eyeX, eyeY, maxDist, opts.nowMs, opts.doorStates);
      }
      var poly = visCache.poly;
      if (poly && poly.length >= 3) {
        sctx.save();
        sctx.beginPath();
        sctx.moveTo((poly[0].x - camX) * sz + sw * 0.5, (poly[0].y - camY) * sz + sh * 0.5);
        for (var i = 1; i < poly.length; i++) {
          sctx.lineTo((poly[i].x - camX) * sz + sw * 0.5, (poly[i].y - camY) * sz + sh * 0.5);
        }
        sctx.closePath();
        var grad = sctx.createRadialGradient(sx, sy, visionRad * 0.55, sx, sy, visionRad);
        grad.addColorStop(0, "rgba(0,0,0,1)");
        grad.addColorStop(0.84, "rgba(0,0,0,0.95)");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        sctx.fillStyle = grad;
        sctx.fill();
        sctx.restore();
      }
    }

    sctx.globalCompositeOperation = "source-over";
    ctx.drawImage(shadowCanvas, 0, 0, viewW, viewH);
  }

  function drawManorMapCanvas(ctx, w, h, opts) {
    ctx.save();
    ctx.clearRect(0, 0, w, h);

    var isFull = !!opts.full;
    if (isFull) {
      ctx.fillStyle = "#2b2019";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#c9b38f";
      ctx.fillRect(8, 8, w - 16, h - 16);
      ctx.strokeStyle = "#4b3423";
      ctx.lineWidth = 4;
      ctx.strokeRect(8, 8, w - 16, h - 16);
    } else {
      ctx.fillStyle = "#1d1815";
      ctx.fillRect(0, 0, w, h);
    }

    var pad = isFull ? 22 : 4;
    var scaleX = (w - pad * 2) / (WORLD_W - 220);
    var scaleY = (h - pad * 2) / (WORLD_H - 120);
    var sc = Math.min(scaleX, scaleY);
    var offX = (w - (WORLD_W - 220) * sc) * 0.5 - 120 * sc;
    var offY = (h - (WORLD_H - 120) * sc) * 0.5 - 80 * sc;

    if (!isFull && opts.me) {
      sc = (w / 1050);
      offX = w * 0.5 - opts.me.x * sc;
      offY = h * 0.5 - opts.me.y * sc;
    }

    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      var rx = r.x * sc + offX, ry = r.y * sc + offY, rw = r.w * sc, rh = r.h * sc;
      ctx.fillStyle = r.mapColor;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = "#1c1410";
      ctx.lineWidth = isFull ? 2.5 : 1.5;
      ctx.strokeRect(rx, ry, rw, rh);
    }
    ctx.fillStyle = "#9c6d3e";
    ctx.beginPath(); ctx.arc(250 * sc + offX, 320 * sc + offY, 130 * sc, Math.PI * 0.5, Math.PI * 1.5); ctx.fill();
    ctx.fillStyle = "#7c7b72";
    ctx.beginPath(); ctx.arc(200 * sc + offX, 720 * sc + offY, 100 * sc, Math.PI * 0.5, Math.PI * 1.5); ctx.fill();

    var markerPts = [];
    if (opts.tasks) {
      for (var t = 0; t < opts.tasks.length; t++) {
        var tk = opts.tasks[t];
        if (tk.done) continue;
        var tx = tk.x * sc + offX, ty = tk.y * sc + offY;
        markerPts.push({ x: tx, y: ty });
        ctx.fillStyle = "#facc15";
        ctx.strokeStyle = "#1a120a";
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(tx, ty, isFull ? 6.5 : 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }

    if (opts.sabPoints && opts.sabPoints.length) {
      var pulse = 0.65 + Math.sin(Date.now() * 0.01) * 0.35;
      for (var s = 0; s < opts.sabPoints.length; s++) {
        var sp = opts.sabPoints[s];
        var spx = sp.x * sc + offX, spy = sp.y * sc + offY;
        ctx.fillStyle = "rgba(239, 68, 68, " + (0.35 * pulse).toFixed(2) + ")";
        ctx.beginPath(); ctx.arc(spx, spy, isFull ? 20 : 11, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#ef4444";
        ctx.beginPath(); ctx.arc(spx, spy, isFull ? 8 : 5, 0, Math.PI * 2); ctx.fill();
      }
    }

    if (opts.engineerPing && opts.engineerPing.until > Date.now()) {
      var epx = opts.engineerPing.x * sc + offX, epy = opts.engineerPing.y * sc + offY;
      ctx.strokeStyle = "#f97316"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(epx, epy, isFull ? 28 : 14, 0, Math.PI * 2); ctx.stroke();
    }

    if (opts.me) {
      var mx = opts.me.x * sc + offX, my = opts.me.y * sc + offY;
      markerPts.push({ x: mx, y: my });
      ctx.fillStyle = "#22c55e";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(mx, my, isFull ? 7 : 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    if (isFull) {
      var fontSize = Math.max(10, Math.round(13 * (w / 620)));
      ctx.font = "bold " + fontSize + "px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (var li2 = 0; li2 < ROOMS.length; li2++) {
        var lr = ROOMS[li2];
        var lrx = lr.x * sc + offX, lry = lr.y * sc + offY, lrw = lr.w * sc, lrh = lr.h * sc;
        var lx = lrx + lrw * 0.5;
        var ly = lry + lrh * 0.5;
        for (var mp = 0; mp < markerPts.length; mp++) {
          var mdx = Math.abs(markerPts[mp].x - lx);
          var mdy = markerPts[mp].y - ly;
          if (mdx < 26 && Math.abs(mdy) < 16) {
            ly += (mdy >= 0 ? -15 : 15);
            ly = Math.max(lry + fontSize * 0.8, Math.min(lry + lrh - fontSize * 0.8, ly));
            break;
          }
        }
        ctx.strokeStyle = "rgba(15, 10, 8, 0.94)";
        ctx.lineWidth = 4;
        ctx.strokeText(lr.name, lx, ly);
        ctx.fillStyle = "#fff8eb";
        ctx.fillText(lr.name, lx, ly);
      }
    }
    ctx.restore();
  }

  global.GGD_MAP = {
    WORLD_W: WORLD_W,
    WORLD_H: WORLD_H,
    LOBBY_W: LOBBY_W,
    LOBBY_H: LOBBY_H,
    ROOMS: ROOMS,
    WALLS: WALLS,
    DOORS: DOORS,
    PROPS: PROPS,
    HIDING_SPOTS: HIDING_SPOTS,
    PORTALS: PORTALS,
    BELL_POS: BELL_POS,
    SABOTAGE_POINTS: SABOTAGE_POINTS,
    TASK_SPOTS: TASK_SPOTS,
    LOBBY_WALLS: LOBBY_WALLS,
    LOBBY_PROPS: LOBBY_PROPS,
    LOBBY_WARDROBE_ZONE: LOBBY_WARDROBE_ZONE,
    LOBBY_SPAWNS: LOBBY_SPAWNS,
    LOBBY_WAYPOINTS: LOBBY_WAYPOINTS,
    NAV_NODES: NAV_NODES,
    NAV_EDGES: NAV_EDGES,
    hypot2: hypot2,
    roundRectPath: roundRectPath,
    ellipsePath: ellipsePath,
    resolveCircleCollision: resolveCircleCollision,
    isPointBlocked: isPointBlocked,
    getRoomAt: getRoomAt,
    findLobbyPath: findLobbyPath,
    findPath: findPath,
    hasLineOfSight: hasLineOfSight,
    computeVisibilityPolygon: computeVisibilityPolygon,
    getManorFloorCanvas: function () { return manorFloorCanvas || buildManorFloorCache(); },
    getLobbyFloorCanvas: function () { return lobbyFloorCanvas || buildLobbyFloorCache(); },
    drawFloorSlice: drawFloorSlice,
    drawProp: drawProp,
    drawWallTops: drawWallTops,
    renderVisibilityShadow: renderVisibilityShadow,
    drawManorMapCanvas: drawManorMapCanvas
  };
})(window);
