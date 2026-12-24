/* ============================================================================
 * 1:1 Goose Goose Duck — Mallard Manor (宅邸上层) + Pre-Game Lobby Room
 * Pure 2D Top-Down Layered Renderer, Y-Sorted Props, Foot-Circle Collision,
 * Real-Time 2D Raycast Line-of-Sight Shadows, & A* Waypoint Navigation Graph
 * ============================================================================ */
(function (global) {
  "use strict";

  // iOS 15 / older WebView polyfill for CanvasRenderingContext2D.prototype.roundRect (Safari 16+)
  if (global.CanvasRenderingContext2D && !global.CanvasRenderingContext2D.prototype.roundRect) {
    global.CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, radii) {
      var r = 0;
      if (typeof radii === "number") r = radii;
      else if (Array.isArray(radii) && radii.length > 0) r = Number(radii[0]) || 0;
      r = Math.max(0, Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5));
      var x2 = x + w, y2 = y + h;
      this.moveTo(x + r, y);
      this.lineTo(x2 - r, y);
      this.quadraticCurveTo(x2, y, x2, y + r);
      this.lineTo(x2, y2 - r);
      this.quadraticCurveTo(x2, y2, x2 - r, y2);
      this.lineTo(x + r, y2);
      this.quadraticCurveTo(x, y2, x, y2 - r);
      this.lineTo(x, y + r);
      this.quadraticCurveTo(x, y, x + r, y);
      this.closePath();
      return this;
    };
  }

  var WORLD_W = 2400;
  var WORLD_H = 1600;
  var LOBBY_W = 1100;
  var LOBBY_H = 740;

  // ── 12 Iconic Mallard Manor Rooms (1:1 topology matching official GGD v4.13) ──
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

  // Visual-only stairwell balcony below lower_hall (not walkable, looks down to chandelier!)
  var STAIRWELL_BALCONY = { x: 1080, y: 1240, w: 600, h: 250 };

  // ── Architectural Walls (Exact non-overlapping thickness 20px, doorways clean & wide >= 110px) ──
  var T = 20;
  var WALLS = [
    // Outer perimeter
    { x: 180,  y: 100,  w: 1820, h: T },    // North outer (Observatory -> Study)
    { x: 1980, y: 140,  w: 300,  h: T },    // Stage North outer
    { x: 2260, y: 140,  w: T,    h: 460 },  // Stage East outer
    { x: 1980, y: 580,  w: 300,  h: T },    // Stage South outer
    { x: 2180, y: 580,  w: T,    h: 930 },  // Master/Bathroom + Tea Room East outer
    { x: 1680, y: 1490, w: 520,  h: T },    // Tea Room South outer
    { x: 1080, y: 1490, w: 600,  h: T },    // Stairwell South outer
    { x: 660,  y: 1490, w: 440,  h: T },    // Guest Room South outer
    { x: 240,  y: 1400, w: 440,  h: T },    // Attic South outer
    { x: 240,  y: 920,  w: T,    h: 500 },  // Attic West outer
    { x: 140,  y: 520,  w: T,    h: 420 },  // Gallery West outer
    { x: 140,  y: 920,  w: 120,  h: T },    // Gallery-Attic West step
    { x: 180,  y: 100,  w: T,    h: 440 },  // Observatory West outer
    { x: 140,  y: 520,  w: 60,   h: T },    // Observatory-Gallery West step

    // Observatory | Upper Hall vertical wall (x=860, y=120..520) — Door at y=210..330
    { x: 850,  y: 120,  w: T,    h: 90 },
    { x: 850,  y: 330,  w: T,    h: 200 },

    // Observatory | Gallery horizontal wall (y=520, x=200..860) — Door at x=510..650
    { x: 180,  y: 510,  w: 330,  h: T },
    { x: 650,  y: 510,  w: 220,  h: T },

    // Upper Hall | Bar & Courtyard horizontal wall (y=360, x=860..1560) — Doors at x=920..1040 (Bar) & x=1260..1390 (Courtyard)
    { x: 850,  y: 350,  w: 70,   h: T },
    { x: 1040, y: 350,  w: 220,  h: T },
    { x: 1390, y: 350,  w: 180,  h: T },

    // Upper Hall | Study vertical wall (x=1560, y=120..360) — Door at y=185..305
    { x: 1550, y: 120,  w: T,    h: 65 },
    { x: 1550, y: 305,  w: T,    h: 65 },

    // Study | Stage vertical wall (x=1980, y=120..580) — Door at y=260..390
    { x: 1970, y: 120,  w: T,    h: 140 },
    { x: 1970, y: 390,  w: T,    h: 200 },

    // Study | Master Bedroom horizontal wall (y=560, x=1560..1980) — Door (Walk-in Closet) at x=1690..1820
    { x: 1550, y: 550,  w: 140,  h: T },
    { x: 1820, y: 550,  w: 170,  h: T },

    // Bar | Courtyard vertical wall (x=1180, y=360..690) — Door at y=460..580
    { x: 1170, y: 360,  w: T,    h: 100 },
    { x: 1170, y: 580,  w: T,    h: 120 },

    // Courtyard | Study & Master vertical wall (x=1560, y=360..690) — Door at y=580..680 (Master Closet)
    { x: 1550, y: 360,  w: T,    h: 220 },

    // Bar & Courtyard | Billiards horizontal wall (y=690, x=840..1560) — Doors at x=960..1090 (Bar) & x=1310..1440 (Courtyard)
    { x: 830,  y: 680,  w: 130,  h: T },
    { x: 1090, y: 680,  w: 220,  h: T },
    { x: 1440, y: 680,  w: 130,  h: T },

    // Gallery | Bar & Billiards vertical wall (x=840, y=520..1050) — Door at y=740..870
    { x: 830,  y: 520,  w: T,    h: 220 },
    { x: 830,  y: 870,  w: T,    h: 190 },

    // Gallery | Attic horizontal wall (y=920, x=240..840) — Door at x=390..520
    { x: 240,  y: 910,  w: 150,  h: T },
    { x: 520,  y: 910,  w: 330,  h: T },

    // Billiards | Master Bedroom vertical wall (x=1560, y=690..1050) — Door at y=745..865
    { x: 1550, y: 690,  w: T,    h: 55 },
    { x: 1550, y: 865,  w: T,    h: 195 },

    // Master Bedroom | Bathroom internal wall (x=1910, y=560..1050) — Door at y=740..860
    { x: 1900, y: 560,  w: T,    h: 180 },
    { x: 1900, y: 860,  w: T,    h: 190 },

    // Billiards & Master | Lower Hall horizontal wall (y=1050, x=680..2180)
    // Doors: Billiards West (x=910..1040), Billiards East (x=1350..1480), Master South (x=1700..1830)
    { x: 670,  y: 1040, w: 240,  h: T },
    { x: 1040, y: 1040, w: 310,  h: T },
    { x: 1480, y: 1040, w: 220,  h: T },
    { x: 1830, y: 1040, w: 360,  h: T },

    // Attic | Lower Hall & Guest Room vertical wall (x=680, y=920..1490)
    // Doors: Attic -> Lower Hall (y=1075..1200)
    { x: 670,  y: 920,  w: T,    h: 155 },
    { x: 670,  y: 1200, w: T,    h: 290 },

    // Lower Hall | Guest Room horizontal wall (y=1240, x=680..1080) — Door at x=820..950
    { x: 680,  y: 1230, w: 140,  h: T },
    { x: 950,  y: 1230, w: 140,  h: T },

    // Guest Room | Stairwell Balcony vertical wall (x=1080, y=1240..1490)
    { x: 1070, y: 1240, w: T,    h: 250 },

    // Lower Hall | Stairwell Balcony Railing (blocks walking, allows sight over balcony!)
    { x: 1080, y: 1230, w: 600,  h: T, transparent: true },

    // Lower Hall / Stairwell | Tea Room vertical wall (x=1680, y=1180..1490) — Door at y=1060..1230 is open hall, Tea Room west door at y=1240..1360
    { x: 1670, y: 1360, w: T,    h: 140 },
    // Master South Hall -> Tea Room horizontal wall (y=1180, x=1680..2180) — Door at x=1860..1990
    { x: 1670, y: 1170, w: 190,  h: T },
    { x: 1990, y: 1170, w: 200,  h: T }
  ];

  // ── Lockable Doors (Sabotage: 门禁 locks all doors for 12s, blocking movement & LoS!) ──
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

  // ── Hiding Spots (盔甲骑士 & 暗柜) + Secret Passages / Through-Mirror (穿行镜/暗道) ──
  var HIDING_SPOTS = [
    { id: "hide_knight_hall", kind: "knight",  name: "走廊盔甲骑士", x: 1630, y: 1105, room: "lower_hall" },
    { id: "hide_closet_mas",  kind: "closet",  name: "主卧衣帽暗柜", x: 1860, y: 620,  room: "master" },
    { id: "hide_trunk_attic", kind: "closet",  name: "阁楼旧衣柜",   x: 325,  y: 1020, room: "attic" },
    { id: "hide_knight_obs",  kind: "knight",  name: "观象台盔甲",   x: 790,  y: 175,  room: "observatory" }
  ];

  var PORTALS = [
    { id: "portal_mirror", kind: "mirror", name: "舞台穿行镜", x: 2130, y: 370, exitX: 2050, exitY: 370, room: "stage",       links: [1, 2] },
    { id: "portal_obs",    kind: "vent",   name: "观象台密道", x: 320,  y: 205, exitX: 350,  exitY: 225, room: "observatory", links: [0, 2] },
    { id: "portal_attic",  kind: "vent",   name: "阁楼暗门",   x: 340,  y: 1320, exitX: 365, exitY: 1320, room: "attic",      links: [0, 1] }
  ];

  // ── Emergency Meeting Bell Location ──
  var BELL_POS = { x: 1210, y: 1135, room: "lower_hall", name: "大厅摇铃" };

  // ── Sabotage Repair Stations (with verified open-floor standX/standY for AI!) ──
  var SABOTAGE_POINTS = {
    lights: { x: 1640, y: 185, standX: 1645, standY: 222, room: "study",    name: "书房配电箱" },
    fireA:  { x: 1030, y: 440, standX: 1068, standY: 448, room: "bar",      name: "酒吧灭火栓" },
    fireB:  { x: 1930, y: 1245, standX: 1925, standY: 1228, room: "tea_room", name: "茶室灭火栓" }
  };

  // ── Interactive Task Stations (8 Authentic GGD Mini-Games + collision-free stand points) ──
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

  // ── Furniture & Prop Colliders + Y-Sort Draw Descriptors ──
  // Every prop has an exact footprint `col` matching its visual extent + accurate `ySort` bottom edge!
  var PROPS = [
    // Observatory: Brass telescope dome + Golden Planetary Orrery
    { id: "p_telescope", kind: "telescope", x: 295,  y: 340, ySort: 396, col: { x: 215, y: 270, w: 152, h: 128 } },
    { id: "p_orrery",    kind: "orrery",    x: 635,  y: 335, ySort: 390, col: { x: 578, y: 280, w: 114, h: 112 } },

    // Study: Messy coil desk
    { id: "p_study_desk", kind: "study_desk", x: 1755, y: 380, ySort: 420, col: { x: 1679, y: 341, w: 152, h: 80 } },

    // Stage: Giant Broken Through-Mirror
    { id: "p_mirror",     kind: "mirror",     x: 2130, y: 370, ySort: 422, col: { x: 2092, y: 338, w: 76, h: 84 } },

    // Gallery: Huge T-Rex Skeleton + 2 Glass Display Pedestals
    { id: "p_trex",       kind: "trex",       x: 245,  y: 710, ySort: 826, col: { x: 165, y: 585, w: 148, h: 244 } },
    { id: "p_case1",      kind: "glass_case", x: 480,  y: 745, ySort: 789, col: { x: 442, y: 722, w: 76, h: 68 } },
    { id: "p_case2",      kind: "glass_case", x: 675,  y: 745, ySort: 789, col: { x: 637, y: 722, w: 76, h: 68 } },

    // Bar: Curved Mahogany Bar Counter + Red Stools
    { id: "p_bar",        kind: "bar_counter", x: 965, y: 515, ySort: 586, col: { x: 900, y: 452, w: 132, h: 134 } },

    // Courtyard: Glowing Blue Stone Fountain
    { id: "p_fountain",   kind: "fountain",   x: 1370, y: 545, ySort: 599, col: { x: 1315, y: 490, w: 110, h: 110 } },

    // Billiard Room: Grand Black Piano (+ Red Stool) + Iconic Green Billiard Table + Fireplace
    { id: "p_piano",      kind: "piano",      x: 925,  y: 935, ySort: 988, col: { x: 856,  y: 880, w: 150, h: 110 } },
    { id: "p_billiards",  kind: "billiards",  x: 1230, y: 845, ySort: 896, col: { x: 1128, y: 794, w: 204, h: 102 } },
    { id: "p_fireplace",  kind: "fireplace",  x: 1515, y: 940, ySort: 995, col: { x: 1485, y: 884, w: 62,  h: 112 } },

    // Master Bedroom & Bathroom: Large Bed + Bathtub + Sink
    { id: "p_master_bed", kind: "bed_master", x: 1655, y: 955, ySort: 1020, col: { x: 1579, y: 892, w: 152, h: 128 } },
    { id: "p_bathtub",    kind: "bathtub",    x: 2055, y: 955, ySort: 990,  col: { x: 1990, y: 920, w: 130, h: 70 } },
    { id: "p_sink",       kind: "bath_sink",  x: 2035, y: 630, ySort: 658,  col: { x: 2006, y: 602, w: 58,  h: 56 } },

    // Attic: Cluttered Trunk + Crates + Barrel
    { id: "p_crates",     kind: "attic_crates", x: 465, y: 1180, ySort: 1226, col: { x: 416, y: 1136, w: 98, h: 90 } },

    // Lower Hall: Buffet Console with Rose Topiary + Emergency Bell Table + Suit of Armor
    { id: "p_buffet",     kind: "buffet_bush",  x: 1085, y: 1092, ySort: 1114, col: { x: 1026, y: 1066, w: 118, h: 48 } },
    { id: "p_bell",       kind: "meeting_bell", x: 1210, y: 1135, ySort: 1160, col: { x: 1184, y: 1110, w: 52,  h: 50 } },
    { id: "p_knight1",    kind: "knight_armor", x: 1630, y: 1100, ySort: 1124, col: { x: 1608, y: 1072, w: 44,  h: 50 } },
    { id: "p_knight2",    kind: "knight_armor", x: 790,  y: 170,  ySort: 194,  col: { x: 768,  y: 144,  w: 44,  h: 50 } },

    // Guest Room: Bed + 3-Branch Golden Candelabra Stand
    { id: "p_guest_bed",  kind: "bed_guest",   x: 775,  y: 1365, ySort: 1430, col: { x: 700,  y: 1302, w: 150, h: 128 } },
    { id: "p_candelabra", kind: "candelabra",  x: 1015, y: 1325, ySort: 1348, col: { x: 990,  y: 1304, w: 50,  h: 44 } },

    // Tea Room: Separate North Sofa + Mahogany Tea Table + South Sofa (accurate collision & Y-sorting!)
    { id: "p_tea_sofa_n", kind: "tea_sofa",    x: 1935, y: 1280, ySort: 1295, col: { x: 1877, y: 1265, w: 116, h: 30 } },
    { id: "p_tea_table",  kind: "tea_table",   x: 1935, y: 1335, ySort: 1378, col: { x: 1852, y: 1298, w: 166, h: 80 } },
    { id: "p_tea_sofa_s", kind: "tea_sofa",    x: 1935, y: 1392, ySort: 1406, col: { x: 1877, y: 1378, w: 116, h: 28 } }
  ];

  // ── Pre-Game Waiting Lobby Room Geometry (GGD Floating Purple Lodge 1:1) ──
  var LOBBY_BOUNDS = { x: 120, y: 110, w: 860, h: 520 };
  var LOBBY_WALLS = [
    { x: 100, y: 90,  w: 900, h: 20 },
    { x: 100, y: 630, w: 900, h: 20 },
    { x: 100, y: 90,  w: 20,  h: 560 },
    { x: 980, y: 90,  w: 20,  h: 560 },
    // Back-wall wainscoting & room-code monitor foot barrier (keeps heads clear of top HUD capsule!)
    { x: 120, y: 110, w: 860, h: 82, colliderOnly: true },
    // Wardrobe / Locker Room partition on bottom-left (walk in from east opening!)
    { x: 120, y: 390, w: 230, h: 18 },
    { x: 350, y: 390, w: 18,  h: 70 },
    { x: 350, y: 560, w: 18,  h: 70 },
    // Locker bank inside Wardrobe Room (prevents stepping onto lockers)
    { x: 120, y: 408, w: 224, h: 52, colliderOnly: true }
  ];
  var LOBBY_PROPS = [
    { id: "lp_owl",    kind: "lobby_statue", x: 215, y: 265, ySort: 324, col: { x: 142, y: 206, w: 148, h: 120 } },
    { id: "lp_desk",   kind: "lobby_desk",   x: 565, y: 365, ySort: 412, col: { x: 478, y: 318, w: 174, h: 94 } },
    { id: "lp_table2", kind: "lobby_table",  x: 590, y: 548, ySort: 584, col: { x: 518, y: 508, w: 144, h: 78 } },
    { id: "lp_piano",  kind: "lobby_organ",  x: 865, y: 330, ySort: 382, col: { x: 804, y: 274, w: 124, h: 112 } }
  ];
  var LOBBY_WARDROBE_ZONE = { x: 135, y: 468, w: 205, h: 150 };

  // Strictly verified open-floor spawn & patrol coordinates (16 slots, 0 overlap with desks/walls/top HUD!)
  var LOBBY_SPAWNS = [
    [432, 442], [420, 560], [708, 442], [728, 560],
    [392, 488], [762, 488], [848, 468], [852, 566],
    [492, 476], [656, 476], [336, 372], [798, 412],
    [420, 274], [720, 274], [575, 456], [910, 520]
  ];
  var LOBBY_WAYPOINTS = [
    /* 0  */ { x: 398, y: 350 },
    /* 1  */ { x: 432, y: 445 },
    /* 2  */ { x: 565, y: 458 },
    /* 3  */ { x: 716, y: 445 },
    /* 4  */ { x: 746, y: 350 },
    /* 5  */ { x: 422, y: 554 },
    /* 6  */ { x: 736, y: 554 },
    /* 7  */ { x: 852, y: 470 },
    /* 8  */ { x: 856, y: 564 },
    /* 9  */ { x: 332, y: 345 },
    /* 10 */ { x: 420, y: 274 },
    /* 11 */ { x: 720, y: 274 }
  ];
  var LOBBY_NAV_EDGES = [
    [9, 0], [0, 10], [0, 1], [1, 2], [2, 3], [3, 4], [4, 11],
    [1, 5], [3, 6], [3, 7], [7, 8], [6, 8]
  ];
  var LOBBY_NAV_ADJ = [];
  for (var li = 0; li < LOBBY_WAYPOINTS.length; li++) LOBBY_NAV_ADJ.push([]);
  for (var le = 0; le < LOBBY_NAV_EDGES.length; le++) {
    var la = LOBBY_NAV_EDGES[le][0], lb = LOBBY_NAV_EDGES[le][1];
    var lcost = Math.hypot(LOBBY_WAYPOINTS[la].x - LOBBY_WAYPOINTS[lb].x, LOBBY_WAYPOINTS[la].y - LOBBY_WAYPOINTS[lb].y);
    LOBBY_NAV_ADJ[la].push({ to: lb, cost: lcost });
    LOBBY_NAV_ADJ[lb].push({ to: la, cost: lcost });
  }

  // ── Clean Collision-Free Waypoint Graph for Mallard Manor AI (0-stuck guarantee!) ──
  var NAV_NODES = [
    /* 0  */ { id: "obs_c",    x: 490,  y: 355,  room: "observatory" },
    /* 1  */ { id: "obs_ne",   x: 745,  y: 265,  room: "observatory" },
    /* 2  */ { id: "obs_s",    x: 580,  y: 465,  room: "observatory" },
    /* 3  */ { id: "uh_w",     x: 965,  y: 265,  room: "upper_hall" },
    /* 4  */ { id: "uh_c",     x: 1325, y: 260,  room: "upper_hall" },
    /* 5  */ { id: "uh_e",     x: 1480, y: 245,  room: "upper_hall" },
    /* 6  */ { id: "stu_nw",   x: 1645, y: 245,  room: "study" },
    /* 7  */ { id: "stu_ne",   x: 1895, y: 325,  room: "study" },
    /* 8  */ { id: "stu_s",    x: 1755, y: 495,  room: "study" },
    /* 9  */ { id: "stg_c",    x: 2045, y: 325,  room: "stage" },
    /* 10 */ { id: "gal_n",    x: 580,  y: 635,  room: "gallery" },
    /* 11 */ { id: "gal_w",    x: 380,  y: 675,  room: "gallery" },
    /* 12 */ { id: "gal_s",    x: 455,  y: 860,  room: "gallery" },
    /* 13 */ { id: "gal_e",    x: 775,  y: 805,  room: "gallery" },
    /* 14 */ { id: "bar_n",    x: 985,  y: 410,  room: "bar" },
    /* 15 */ { id: "bar_e",    x: 1110, y: 520,  room: "bar" },
    /* 16 */ { id: "bar_s",    x: 1030, y: 635,  room: "bar" },
    /* 17 */ { id: "cy_n",     x: 1325, y: 425,  room: "courtyard" },
    /* 18 */ { id: "cy_w",     x: 1235, y: 550,  room: "courtyard" },
    /* 19 */ { id: "cy_s",     x: 1375, y: 638,  room: "courtyard" },
    /* 20 */ { id: "cy_e",     x: 1495, y: 625,  room: "courtyard" },
    /* 21 */ { id: "bil_nw",   x: 1025, y: 760,  room: "billiards" },
    /* 22 */ { id: "bil_ne",   x: 1380, y: 755,  room: "billiards" },
    /* 23 */ { id: "bil_sw",   x: 1040, y: 975,  room: "billiards" },
    /* 24 */ { id: "bil_se",   x: 1410, y: 965,  room: "billiards" },
    /* 25 */ { id: "bil_e",    x: 1455, y: 760,  room: "billiards" },
    /* 26 */ { id: "mas_n",    x: 1755, y: 635,  room: "master" },
    /* 27 */ { id: "mas_c",    x: 1790, y: 805,  room: "master" },
    /* 28 */ { id: "mas_s",    x: 1765, y: 990,  room: "master" },
    /* 29 */ { id: "bath_c",   x: 2015, y: 805,  room: "master" },
    /* 30 */ { id: "att_n",    x: 455,  y: 1010, room: "attic" },
    /* 31 */ { id: "att_e",    x: 610,  y: 1135, room: "attic" },
    /* 32 */ { id: "att_s",    x: 420,  y: 1320, room: "attic" },
    /* 33 */ { id: "lh_w",     x: 780,  y: 1150, room: "lower_hall" },
    /* 34 */ { id: "lh_m1",    x: 975,  y: 1165, room: "lower_hall" },
    /* 35 */ { id: "lh_c",     x: 1295, y: 1185, room: "lower_hall" },
    /* 36 */ { id: "lh_m2",    x: 1415, y: 1150, room: "lower_hall" },
    /* 37 */ { id: "lh_e",     x: 1765, y: 1120, room: "lower_hall" },
    /* 38 */ { id: "lh_se",    x: 1620, y: 1155, room: "lower_hall" },
    /* 39 */ { id: "gue_n",    x: 885,  y: 1300, room: "guest" },
    /* 40 */ { id: "gue_e",    x: 945,  y: 1380, room: "guest" },
    /* 41 */ { id: "tea_w",    x: 1755, y: 1300, room: "tea_room" },
    /* 42 */ { id: "tea_n",    x: 1925, y: 1228, room: "tea_room" },
    /* 43 */ { id: "tea_e",    x: 2095, y: 1345, room: "tea_room" },
    /* 44 */ { id: "tea_s",    x: 1925, y: 1446, room: "tea_room" },
    /* 45 */ { id: "obs_n",    x: 615,  y: 220,  room: "observatory" },
    /* 46 */ { id: "stu_w",    x: 1635, y: 455,  room: "study" },
    /* 47 */ { id: "stu_e",    x: 1895, y: 455,  room: "study" },
    /* 48 */ { id: "gal_m",    x: 580,  y: 830,  room: "gallery" },
    /* 49 */ { id: "cy_ne",    x: 1485, y: 465,  room: "courtyard" },
    /* 50 */ { id: "att_w",    x: 345,  y: 1190, room: "attic" },
    /* 51 */ { id: "lh_mid",   x: 1140, y: 1190, room: "lower_hall" },
    /* 52 */ { id: "tea_nw",   x: 1755, y: 1228, room: "tea_room" },
    /* 53 */ { id: "tea_sw",   x: 1785, y: 1444, room: "tea_room" },
    /* 54 */ { id: "tea_ne",   x: 2085, y: 1228, room: "tea_room" },
    /* 55 */ { id: "tea_se",   x: 2085, y: 1444, room: "tea_room" },
    /* 56 */ { id: "lh_tean",  x: 1925, y: 1120, room: "lower_hall" },
    /* 57 */ { id: "obs_se",   x: 755,  y: 440,  room: "observatory" },
    /* 58 */ { id: "cy_sw",    x: 1255, y: 638,  room: "courtyard" }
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

  // Build adjacency list
  var NAV_ADJ = [];
  for (var ni = 0; ni < NAV_NODES.length; ni++) NAV_ADJ.push([]);
  for (var ei = 0; ei < NAV_EDGES.length; ei++) {
    var a = NAV_EDGES[ei][0], b = NAV_EDGES[ei][1];
    var dx = NAV_NODES[a].x - NAV_NODES[b].x, dy = NAV_NODES[a].y - NAV_NODES[b].y;
    var d = Math.sqrt(dx * dx + dy * dy);
    NAV_ADJ[a].push({ to: b, cost: d });
    NAV_ADJ[b].push({ to: a, cost: d });
  }

  // ── Cached Collision & LoS Helpers ──
  function getActiveColliders(isLobby, nowMs, doorStates) {
    var list = [];
    var walls = isLobby ? LOBBY_WALLS : WALLS;
    var props = isLobby ? LOBBY_PROPS : PROPS;
    for (var i = 0; i < walls.length; i++) list.push(walls[i]);
    for (var j = 0; j < props.length; j++) if (props[j].col) list.push(props[j].col);
    if (!isLobby && doorStates) {
      for (var k = 0; k < DOORS.length; k++) {
        var d = DOORS[k];
        if (doorStates[d.id] && doorStates[d.id] > nowMs) list.push(d);
      }
    }
    return list;
  }

  // Smooth Circle-vs-AABB sliding collision resolution (Zero wall/furniture clipping!)
  function resolveCircleCollision(x, y, r, isLobby, nowMs, doorStates, isGhost) {
    if (isGhost) {
      var minX = isLobby ? 130 : 165, maxX = isLobby ? 970 : 2245;
      var minY = isLobby ? 120 : 130, maxY = isLobby ? 620 : 1475;
      return {
        x: Math.max(minX, Math.min(maxX, x)),
        y: Math.max(minY, Math.min(maxY, y))
      };
    }
    var cols = getActiveColliders(isLobby, nowMs, doorStates);
    var px = x, py = y;
    for (var iter = 0; iter < 3; iter++) {
      for (var i = 0; i < cols.length; i++) {
        var c = cols[i];
        var cx = Math.max(c.x, Math.min(px, c.x + c.w));
        var cy = Math.max(c.y, Math.min(py, c.y + c.h));
        var dx = px - cx;
        var dy = py - cy;
        var distSq = dx * dx + dy * dy;
        if (distSq < r * r) {
          if (distSq > 0.0001) {
            var dist = Math.sqrt(distSq);
            var push = r - dist;
            px += (dx / dist) * push;
            py += (dy / dist) * push;
          } else {
            // Inside rect: push out along nearest edge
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
    }
    var bMinX = isLobby ? 136 : 165, bMaxX = isLobby ? 964 : 2245;
    var bMinY = isLobby ? 198 : 130, bMaxY = isLobby ? 614 : 1475;
    px = Math.max(bMinX, Math.min(bMaxX, px));
    py = Math.max(bMinY, Math.min(bMaxY, py));
    return { x: px, y: py };
  }

  // ── Room Lookup ──
  function getRoomAt(x, y, isLobby) {
    if (isLobby) return { id: "lobby", name: "准备大厅" };
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
    }
    // Nearest room fallback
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
    var cols = getActiveColliders(isLobby, nowMs, doorStates);
    for (var i = 0; i < cols.length; i++) {
      var c = cols[i];
      var cx = Math.max(c.x, Math.min(x, c.x + c.w));
      var cy = Math.max(c.y, Math.min(y, c.y + c.h));
      var dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy < r * r) return true;
    }
    return false;
  }

  function findLobbyPath(sx, sy, targetIdx) {
    var start = 0, bestD = 1e12;
    for (var i = 0; i < LOBBY_WAYPOINTS.length; i++) {
      var d = Math.hypot(sx - LOBBY_WAYPOINTS[i].x, sy - LOBBY_WAYPOINTS[i].y);
      if (d < bestD) { bestD = d; start = i; }
    }
    var goal = (targetIdx >= 0 && targetIdx < LOBBY_WAYPOINTS.length) ? targetIdx : Math.floor(Math.random() * LOBBY_WAYPOINTS.length);
    if (start === goal) return [{ x: LOBBY_WAYPOINTS[goal].x, y: LOBBY_WAYPOINTS[goal].y }];
    var open = [start], came = {}, g = {}, f = {}, closed = {};
    g[start] = 0;
    f[start] = Math.hypot(LOBBY_WAYPOINTS[start].x - LOBBY_WAYPOINTS[goal].x, LOBBY_WAYPOINTS[start].y - LOBBY_WAYPOINTS[goal].y);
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
          f[nb] = tg + Math.hypot(LOBBY_WAYPOINTS[nb].x - LOBBY_WAYPOINTS[goal].x, LOBBY_WAYPOINTS[nb].y - LOBBY_WAYPOINTS[goal].y);
          if (open.indexOf(nb) === -1) open.push(nb);
        }
      }
    }
    return [{ x: LOBBY_WAYPOINTS[goal].x, y: LOBBY_WAYPOINTS[goal].y }];
  }

  // ── A* Pathfinding on Manor Waypoints ──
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
    var f = {}; f[start] = Math.hypot(NAV_NODES[start].x - NAV_NODES[goal].x, NAV_NODES[start].y - NAV_NODES[goal].y);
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
          f[nb] = tg + Math.hypot(NAV_NODES[nb].x - NAV_NODES[goal].x, NAV_NODES[nb].y - NAV_NODES[goal].y);
          if (open.indexOf(nb) === -1) open.push(nb);
        }
      }
    }
    return [{ x: tx, y: ty }];
  }

  // ── Real-Time 2D Raycast Line-of-Sight Shadow Engine ──
  function getOpaqueSegments(ox, oy, maxDist, nowMs, doorStates) {
    var segs = [];
    var pad = maxDist + 80;
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (w.transparent) continue;
      if (w.x + w.w < ox - pad || w.x > ox + pad || w.y + w.h < oy - pad || w.y > oy + pad) continue;
      // Add 4 edges of solid wall rect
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
    // Outer viewport clamp box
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
    var angles = [];
    for (var i = 0; i < segs.length; i++) {
      var s = segs[i];
      var a1 = Math.atan2(s[1] - oy, s[0] - ox);
      var a2 = Math.atan2(s[3] - oy, s[2] - ox);
      angles.push(a1 - 0.00025, a1 + 0.00025, a2 - 0.00025, a2 + 0.00025);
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
    var dist = Math.hypot(dx, dy);
    if (dist < 4) return true;
    var ux = dx / dist, uy = dy / dist;
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (w.transparent) continue;
      if (Math.max(x1, x2) < w.x || Math.min(x1, x2) > w.x + w.w || Math.max(y1, y2) < w.y || Math.min(y1, y2) > w.y + w.h) continue;
      var edges = [
        [w.x, w.y, w.x + w.w, w.y],
        [w.x + w.w, w.y, w.x + w.w, w.y + w.h],
        [w.x + w.w, w.y + w.h, w.x, w.y + w.h],
        [w.x, w.y + w.h, w.x, w.y]
      ];
      for (var e = 0; e < 4; e++) {
        var t = raySegmentIntersect(x1, y1, ux, uy, edges[e][0], edges[e][1], edges[e][2], edges[e][3]);
        if (t !== null && t > 2 && t < dist - 4) return false;
      }
    }
    if (doorStates) {
      for (var k = 0; k < DOORS.length; k++) {
        var d = DOORS[k];
        if (!doorStates[d.id] || doorStates[d.id] <= nowMs) continue;
        var de = [
          [d.x, d.y, d.x + d.w, d.y],
          [d.x + d.w, d.y, d.x + d.w, d.y + d.h],
          [d.x + d.w, d.y + d.h, d.x, d.y + d.h],
          [d.x, d.y + d.h, d.x, d.y]
        ];
        for (var e2 = 0; e2 < 4; e2++) {
          var t2 = raySegmentIntersect(x1, y1, ux, uy, de[e2][0], de[e2][1], de[e2][2], de[e2][3]);
          if (t2 !== null && t2 > 2 && t2 < dist - 4) return false;
        }
      }
    }
    return true;
  }

  // ── Cached Offscreen Static Floor + Wall Backdrop (Crisp 1:1 Victorian Mallard Manor Art!) ──
  var manorFloorCanvas = null;
  var lobbyFloorCanvas = null;
  var shadowCanvas = null;

  function drawWoodPlanks(ctx, x, y, w, h, base, line, spacing) {
    ctx.fillStyle = base;
    ctx.fillRect(x, y, w, h);
    // Subtle hand-painted plank tonal warmth variation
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
    // Subtle drop shadow under carpet
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(x + 3, y + 3, w, h);
    // Golden woven fringe tassels on left & right carpet edges (classic Victorian GGD detail!)
    ctx.strokeStyle = "#d9c28a";
    ctx.lineWidth = 1.6;
    for (var fy = y + 5; fy < y + h - 4; fy += 7) {
      ctx.beginPath(); ctx.moveTo(x - 6, fy); ctx.lineTo(x, fy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + w, fy); ctx.lineTo(x + w + 6, fy); ctx.stroke();
    }
    ctx.fillStyle = mainColor;
    ctx.fillRect(x, y, w, h);
    // Soft center vignette sheen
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
    c.width = WORLD_W;
    c.height = WORLD_H;
    var ctx = c.getContext("2d");

    // 0. Moonlit Night Manor Grounds Background
    ctx.fillStyle = "#0e1522";
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);
    // Moonlit pine silhouettes outside Attic & Stage
    ctx.fillStyle = "#142030";
    var trees = [[85, 1080], [140, 1280], [110, 1440], [2335, 340], [2315, 760], [2325, 1120]];
    for (var ti = 0; ti < trees.length; ti++) {
      var tx = trees[ti][0], ty = trees[ti][1];
      ctx.beginPath(); ctx.arc(tx, ty, 52, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#091019"; ctx.lineWidth = 3; ctx.stroke();
    }
    // Lower manor facade windows below Guest Room / Stairwell / Tea Room (matches video 00:03 & 11:05!)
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

    // 1. Render Every Room Floor with Rich GGD Victorian Detail
    // Observatory
    drawWoodPlanks(ctx, 200, 120, 660, 400, "#4c3424", "rgba(0,0,0,0.25)", 24);
    // Observatory curved dome wooden dais on left
    ctx.fillStyle = "#5f412c";
    ctx.beginPath(); ctx.arc(270, 325, 175, -Math.PI * 0.55, Math.PI * 0.55); ctx.fill();
    ctx.strokeStyle = "#1c120d"; ctx.lineWidth = 4; ctx.stroke();
    ctx.fillStyle = "#7a5337";
    ctx.beginPath(); ctx.arc(270, 325, 130, -Math.PI * 0.55, Math.PI * 0.55); ctx.fill();
    ctx.stroke();
    // Observatory red carpet right side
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

    // Study (crimson carpet + strewn static paper pieces)
    drawWoodPlanks(ctx, 1560, 120, 420, 440, "#4a3022", "rgba(0,0,0,0.24)", 24);
    drawCarpet(ctx, 1595, 185, 345, 345, "#8a1b2b", "#b23743");
    drawWainscoting(ctx, 1570, 120, 400, 48, "#473528", "#2d1f16");
    // Bookshelves along Study north wall
    ctx.fillStyle = "#5c3b22"; ctx.fillRect(1710, 124, 115, 42);
    ctx.strokeStyle = "#17100c"; ctx.lineWidth = 2.5; ctx.strokeRect(1710, 124, 115, 42);
    var bookCols = ["#a63a3a", "#3a6ea5", "#c9a227", "#4a7c59", "#7b4b94"];
    for (var bx = 1716; bx < 1816; bx += 11) {
      ctx.fillStyle = bookCols[(bx / 11 | 0) % bookCols.length];
      ctx.fillRect(bx, 130, 8, 13);
      ctx.fillRect(bx, 147, 8, 13);
    }
    // Fuse box on Study NW wall (Lights Sabotage Repair Point)
    ctx.fillStyle = "#64748b"; ctx.fillRect(1622, 132, 34, 34);
    ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 2.5; ctx.strokeRect(1622, 132, 34, 34);
    ctx.fillStyle = "#facc15"; ctx.beginPath(); ctx.moveTo(1641, 137); ctx.lineTo(1632, 150); ctx.lineTo(1639, 150); ctx.lineTo(1636, 161); ctx.lineTo(1647, 147); ctx.lineTo(1640, 147); ctx.closePath(); ctx.fill();

    // Stage / Mirror Hall (moonlit blue planks + broken glass shards)
    drawWoodPlanks(ctx, 1980, 160, 280, 420, "#374963", "rgba(10,18,30,0.34)", 26);
    drawWainscoting(ctx, 1990, 160, 270, 42, "#2a3950", "#1b2638");
    // Glass shards on floor
    ctx.fillStyle = "rgba(186,230,253,0.45)";
    var shards = [[2030, 310], [2065, 445], [2185, 480], [2145, 260], [2200, 330]];
    for (var si = 0; si < shards.length; si++) {
      ctx.beginPath();
      ctx.moveTo(shards[si][0], shards[si][1]);
      ctx.lineTo(shards[si][0] + 18, shards[si][1] + 6);
      ctx.lineTo(shards[si][0] + 7, shards[si][1] + 19);
      ctx.closePath(); ctx.fill();
    }

    // Gallery (golden ochre floor + fossil bay)
    drawWoodPlanks(ctx, 160, 520, 680, 400, "#997834", "rgba(50,35,10,0.22)", 26);
    // Curved dark fossil pedestal on far left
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

    // Courtyard (dark stone tiles + upper stone walkway)
    ctx.fillStyle = "#2b303a";
    ctx.fillRect(1180, 360, 380, 330);
    ctx.strokeStyle = "rgba(0,0,0,0.34)";
    ctx.lineWidth = 1.5;
    for (var cx = 1180; cx < 1560; cx += 38) {
      for (var cy = 360; cy < 690; cy += 34) {
        ctx.strokeRect(cx + ((cy / 34) % 2 ? 12 : 0), cy, 38, 34);
      }
    }
    // Upper courtyard stone ledge
    ctx.fillStyle = "#3c4352";
    ctx.fillRect(1190, 370, 360, 76);
    ctx.strokeStyle = "#161920"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(1190, 446); ctx.lineTo(1550, 446); ctx.stroke();

    // Billiard Room
    drawWoodPlanks(ctx, 840, 690, 720, 360, "#543825", "rgba(0,0,0,0.24)", 24);
    drawCarpet(ctx, 1020, 735, 450, 275, "#7d1826", "#aa3741");
    drawWainscoting(ctx, 850, 690, 700, 44, "#4d3523", "#2b1c12");
    // Cue rack on north wall
    ctx.fillStyle = "#5c3b22"; ctx.fillRect(1165, 696, 86, 36);
    ctx.strokeStyle = "#18100c"; ctx.lineWidth = 2; ctx.strokeRect(1165, 696, 86, 36);
    for (var qx = 1178; qx <= 1238; qx += 12) {
      ctx.strokeStyle = "#d9b37c"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(qx, 699); ctx.lineTo(qx, 729); ctx.stroke();
    }

    // Master Bedroom + Walk-in Closet + Tiled Bathroom
    drawWoodPlanks(ctx, 1560, 560, 350, 490, "#62432a", "rgba(0,0,0,0.22)", 24);
    drawCarpet(ctx, 1690, 560, 125, 165, "#831827", "#b13c45");
    // Rug under master bed
    drawCarpet(ctx, 1575, 795, 185, 180, "#594836", "#8c7253");
    // Checkerboard bathroom tile (east of x=1910)
    for (var bx2 = 1920; bx2 < 2180; bx2 += 26) {
      for (var by2 = 570; by2 < 1045; by2 += 26) {
        ctx.fillStyle = (((bx2 / 26 | 0) + (by2 / 26 | 0)) % 2 === 0) ? "#dfd4be" : "#c8ba9f";
        ctx.fillRect(bx2, by2, 26, 26);
      }
    }
    drawWainscoting(ctx, 1920, 560, 260, 44, "#857a67", "#5a5143");

    // Attic (dusty rustic wood planks + cobwebs)
    drawWoodPlanks(ctx, 260, 920, 420, 480, "#5a3d28", "rgba(0,0,0,0.32)", 22);
    drawWainscoting(ctx, 260, 920, 410, 46, "#462f1e", "#2b1c12");
    // Cobweb in corner
    ctx.strokeStyle = "rgba(226,232,240,0.35)"; ctx.lineWidth = 1.4;
    for (var wa = 0; wa <= 5; wa++) {
      var ang = (wa / 5) * Math.PI * 0.5;
      ctx.beginPath(); ctx.moveTo(260, 925); ctx.lineTo(260 + Math.cos(ang) * 75, 925 + Math.sin(ang) * 75); ctx.stroke();
    }

    // Lower Corridor (grand red runner!)
    drawWoodPlanks(ctx, 680, 1050, 1000, 190, "#4f3422", "rgba(0,0,0,0.22)", 22);
    drawCarpet(ctx, 690, 1110, 980, 96, "#8a1828", "#ba3c47");
    drawWainscoting(ctx, 690, 1050, 980, 42, "#513926", "#2f1f14");

    // Grand Stairwell Balcony (visual depth below Lower Corridor!)
    ctx.fillStyle = "#191210";
    ctx.fillRect(STAIRWELL_BALCONY.x, STAIRWELL_BALCONY.y, STAIRWELL_BALCONY.w, STAIRWELL_BALCONY.h);
    // Lower lobby steps & grand staircase
    for (var st = 0; st < 8; st++) {
      ctx.fillStyle = st % 2 === 0 ? "#473021" : "#3a2619";
      ctx.fillRect(1110 + st * 14, 1270 + st * 22, 160, 22);
      ctx.fillRect(1480 - st * 14, 1270 + st * 22, 160, 22);
    }
    // Hanging Golden Chandelier over stairwell
    ctx.fillStyle = "rgba(250,204,21,0.14)";
    ctx.beginPath(); ctx.arc(1380, 1340, 82, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ca9a2e"; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(1380, 1340, 38, 0, Math.PI * 2); ctx.stroke();
    for (var ca = 0; ca < 6; ca++) {
      var cang = (ca / 6) * Math.PI * 2;
      ctx.fillStyle = "#fef08a";
      ctx.beginPath(); ctx.arc(1380 + Math.cos(cang) * 38, 1340 + Math.sin(cang) * 38, 6, 0, Math.PI * 2); ctx.fill();
    }
    // Carved wooden balcony railing along y=1230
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

    // 2. Subtle Floor Shadows along North Wall bases
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    for (var wi = 0; wi < WALLS.length; wi++) {
      var ww = WALLS[wi];
      if (!ww.transparent) ctx.fillRect(ww.x, ww.y + ww.h, ww.w, 12);
    }

    manorFloorCanvas = c;
    return c;
  }

  function buildLobbyFloorCache() {
    var c = document.createElement("canvas");
    c.width = LOBBY_W;
    c.height = LOBBY_H;
    var ctx = c.getContext("2d");

    // Deep purple floating void (matching GGD Pre-Game Lobby video 05:49–07:31!)
    var bg = ctx.createRadialGradient(LOBBY_W * 0.5, LOBBY_H * 0.5, 80, LOBBY_W * 0.5, LOBBY_H * 0.5, 580);
    bg.addColorStop(0, "#3a1e59");
    bg.addColorStop(0.65, "#1b0d2c");
    bg.addColorStop(1, "#090410");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, LOBBY_W, LOBBY_H);

    // Floating jagged purple cliff edge under lodge
    ctx.fillStyle = "#5b21b6";
    ctx.beginPath();
    ctx.moveTo(95, 645); ctx.lineTo(220, 695); ctx.lineTo(440, 665);
    ctx.lineTo(680, 705); ctx.lineTo(910, 665); ctx.lineTo(1005, 625);
    ctx.lineTo(1005, 115); ctx.lineTo(95, 115); ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#12071f"; ctx.lineWidth = 5; ctx.stroke();

    // Main Lobby Room Floor (cozy violet-slate lodge!)
    ctx.fillStyle = "#3a2e4d";
    ctx.fillRect(120, 110, 860, 520);
    // Warm central wooden rug under the computer desk
    ctx.fillStyle = "#6c4327";
    ctx.beginPath();
    ctx.ellipse(565, 375, 220, 130, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#2a190e"; ctx.lineWidth = 4; ctx.stroke();

    // Wardrobe / Locker Room Floor (bottom-left — matches video 06:10 & 06:46!)
    drawWoodPlanks(ctx, 120, 405, 232, 225, "#745c50", "rgba(0,0,0,0.22)", 22);
    // Lockers along north wall of wardrobe room
    for (var lx = 138; lx < 325; lx += 36) {
      ctx.fillStyle = "#5b5563";
      ctx.fillRect(lx, 412, 32, 46);
      ctx.strokeStyle = "#1a1621"; ctx.lineWidth = 2.5; ctx.strokeRect(lx, 412, 32, 46);
      ctx.fillStyle = "#2e2a35";
      ctx.fillRect(lx + 6, 420, 20, 4);
      ctx.fillRect(lx + 6, 428, 20, 4);
    }
    // Glowing wardrobe sign on floor
    ctx.fillStyle = "rgba(250, 204, 21, 0.18)";
    ctx.fillRect(160, 485, 155, 100);
    ctx.strokeStyle = "rgba(250, 204, 21, 0.55)";
    ctx.setLineDash([6, 4]); ctx.lineWidth = 2;
    ctx.strokeRect(160, 485, 155, 100);
    ctx.setLineDash([]);
    ctx.fillStyle = "#fef08a";
    ctx.font = "900 13px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("👗 换装 / 配色间", 237, 540);

    // Back wall of lobby with giant digital room code board (drawn dynamically too!)
    ctx.fillStyle = "#4c3b64";
    ctx.fillRect(120, 110, 860, 68);
    ctx.strokeStyle = "#171122"; ctx.lineWidth = 3;
    ctx.strokeRect(120, 110, 860, 68);
    // Scattered colorful notes on lobby floor
    var notes = [[360, 210, "#fde047"], [720, 240, "#f9a8d4"], [755, 485, "#93c5fd"], [430, 560, "#86efac"]];
    for (var ni = 0; ni < notes.length; ni++) {
      ctx.save();
      ctx.translate(notes[ni][0], notes[ni][1]);
      ctx.rotate((ni - 1.5) * 0.35);
      ctx.fillStyle = notes[ni][2];
      ctx.fillRect(-10, -7, 20, 14);
      ctx.strokeStyle = "#1e1b2e"; ctx.lineWidth = 1.5; ctx.strokeRect(-10, -7, 20, 14);
      ctx.restore();
    }

    lobbyFloorCanvas = c;
    return c;
  }

  // ── Draw Y-Sorted Props (Rich Hand-Crafted Cartoon Outlines Matching GGD!) ──
  function drawProp(ctx, p, time, state) {
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    var k = p.kind;
    if (k === "billiards") {
      // Iconic Green Felt Billiard Table (video 00:15 & 07:45!)
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.fillRect(p.x - 102, p.y - 44, 204, 104);
      ctx.fillStyle = "#5a321b";
      ctx.fillRect(p.x - 100, p.y - 50, 200, 98);
      ctx.strokeStyle = "#150e0a"; ctx.lineWidth = 3.5;
      ctx.strokeRect(p.x - 100, p.y - 50, 200, 98);
      ctx.fillStyle = "#1d7a42";
      ctx.fillRect(p.x - 86, p.y - 36, 172, 70);
      ctx.strokeRect(p.x - 86, p.y - 36, 172, 70);
      // 6 pockets
      ctx.fillStyle = "#0e1210";
      var pk = [[-86, -36], [0, -37], [86, -36], [-86, 34], [0, 35], [86, 34]];
      for (var i = 0; i < pk.length; i++) {
        ctx.beginPath(); ctx.arc(p.x + pk[i][0], p.y + pk[i][1], 7, 0, Math.PI * 2); ctx.fill();
      }
      // Racked colorful balls
      var balls = [[-45, 0, "#ef4444"], [-56, -7, "#facc15"], [-56, 7, "#22c55e"], [-67, -14, "#3b82f6"], [-67, 0, "#111827"], [-67, 14, "#f97316"], [36, 2, "#ffffff"]];
      for (var b = 0; b < balls.length; b++) {
        ctx.fillStyle = balls[b][2];
        ctx.beginPath(); ctx.arc(p.x + balls[b][0], p.y + balls[b][1], 5.5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#111"; ctx.lineWidth = 1.4; ctx.stroke();
      }
      // Cue stick
      ctx.strokeStyle = "#e2c08d"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(p.x + 8, p.y - 16); ctx.lineTo(p.x + 88, p.y - 22); ctx.stroke();
      ctx.strokeStyle = "#150e0a"; ctx.lineWidth = 1.2; ctx.stroke();
    } else if (k === "piano") {
      // Grand Black Piano + Red Velvet Stool (video 00:47 & 09:00!)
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
      // White/Black Keys
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(p.x + 36, p.y - 44, 16, 48);
      ctx.strokeStyle = "#111"; ctx.lineWidth = 1.8; ctx.strokeRect(p.x + 36, p.y - 44, 16, 48);
      ctx.fillStyle = "#111";
      for (var ky = -40; ky <= -4; ky += 8) ctx.fillRect(p.x + 36, p.y + ky, 9, 4);
      // Red stool beside keys (tightly aligned with piano collider)
      ctx.fillStyle = "#8f1d2c";
      ctx.fillRect(p.x + 58, p.y - 32, 22, 30);
      ctx.strokeStyle = "#150a0a"; ctx.lineWidth = 2.5; ctx.strokeRect(p.x + 58, p.y - 32, 22, 30);
    } else if (k === "trex") {
      // Massive T-Rex Dinosaur Skeleton Fossil in Gallery (video 10:47 & 11:28!)
      ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 3;
      // Spine & tail curving down
      ctx.strokeStyle = "#d9cdb8"; ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(p.x + 12, p.y - 82);
      ctx.bezierCurveTo(p.x - 42, p.y - 20, p.x - 58, p.y + 55, p.x + 36, p.y + 98);
      ctx.stroke();
      ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 2.5;
      ctx.stroke();
      // Ribcage arcs
      for (var r = 0; r < 6; r++) {
        var ry = p.y - 46 + r * 17;
        ctx.strokeStyle = "#e6dcc8"; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.arc(p.x - 16, ry, 28 - r * 2, -0.7, 1.3); ctx.stroke();
        ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 1.8; ctx.stroke();
      }
      // T-Rex tiny front claws & strong hind leg bone
      ctx.strokeStyle = "#e6dcc8"; ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(p.x + 2, p.y - 38); ctx.lineTo(p.x + 28, p.y - 26); ctx.lineTo(p.x + 34, p.y - 14); ctx.stroke();
      ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 2; ctx.stroke();
      ctx.strokeStyle = "#e6dcc8"; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(p.x - 16, p.y + 38); ctx.lineTo(p.x + 24, p.y + 52); ctx.lineTo(p.x + 12, p.y + 84); ctx.stroke();
      ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 2.5; ctx.stroke();
      // Big iconic T-Rex Skull!
      ctx.fillStyle = "#ebe3d0";
      ctx.beginPath();
      ctx.ellipse(p.x + 18, p.y - 95, 42, 28, 0.25, 0, Math.PI * 2);
      ctx.fill(); ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 3.5; ctx.stroke();
      // Eye socket & teeth
      ctx.fillStyle = "#2b211a";
      ctx.beginPath(); ctx.ellipse(p.x + 12, p.y - 102, 11, 9, 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff8eb";
      for (var tt = 0; tt < 5; tt++) {
        ctx.beginPath();
        ctx.moveTo(p.x + 8 + tt * 9, p.y - 72);
        ctx.lineTo(p.x + 12 + tt * 9, p.y - 61);
        ctx.lineTo(p.x + 16 + tt * 9, p.y - 72);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    } else if (k === "glass_case") {
      // Gallery Display Pedestal + Glass Vitrine
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.fillRect(p.x - 38, p.y - 25, 76, 70);
      ctx.fillStyle = "#5c3b20";
      ctx.fillRect(p.x - 36, p.y + 8, 72, 34);
      ctx.strokeStyle = "#150e0a"; ctx.lineWidth = 3; ctx.strokeRect(p.x - 36, p.y + 8, 72, 34);
      // Golden artifact inside
      ctx.fillStyle = "#d4af37";
      ctx.beginPath(); ctx.arc(p.x, p.y - 8, 16, 0, Math.PI * 2); ctx.fill();
      ctx.stroke();
      // Translucent glass box
      ctx.fillStyle = "rgba(186,230,253,0.28)";
      ctx.fillRect(p.x - 32, p.y - 38, 64, 52);
      ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 2.5; ctx.strokeRect(p.x - 32, p.y - 38, 64, 52);
    } else if (k === "orrery") {
      // Observatory Spinning Planetary Orrery (video 10:59!)
      ctx.fillStyle = "#6c4829";
      ctx.beginPath(); ctx.arc(p.x, p.y, 54, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#1a110b"; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.strokeStyle = "#d4af37"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, 40, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(p.x, p.y, 24, 0, Math.PI * 2); ctx.stroke();
      // Sun
      ctx.fillStyle = "#facc15";
      ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Orbiting planets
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
      // Glowing Blue Courtyard Fountain (video 00:22 & 13:34!)
      ctx.fillStyle = "#4b5563";
      ctx.beginPath(); ctx.arc(p.x, p.y, 54, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#111827"; ctx.lineWidth = 4; ctx.stroke();
      var glow = ctx.createRadialGradient(p.x, p.y, 6, p.x, p.y, 44);
      glow.addColorStop(0, "#60a5fa");
      glow.addColorStop(0.6, "#1d4ed8");
      glow.addColorStop(1, "#0f172a");
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, 43, 0, Math.PI * 2); ctx.fill();
      // Animated water ripple ring
      var rr = 14 + ((time * 22) % 26);
      ctx.strokeStyle = "rgba(191,219,254," + (1 - rr / 44).toFixed(2) + ")";
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, Math.PI * 2); ctx.stroke();
      // Center spout statue
      ctx.fillStyle = "#93c5fd";
      ctx.beginPath(); ctx.arc(p.x, p.y - 4, 13, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#1e3a8a"; ctx.lineWidth = 2.5; ctx.stroke();
    } else if (k === "bar_counter") {
      ctx.fillStyle = "#6c341f";
      ctx.beginPath();
      ctx.roundRect(p.x - 62, p.y - 62, 100, 130, 16);
      ctx.fill(); ctx.strokeStyle = "#180d08"; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = "#482112";
      ctx.fillRect(p.x - 54, p.y - 50, 62, 106);
      // Red stools
      for (var sy = -38; sy <= 42; sy += 38) {
        ctx.fillStyle = "#991b1b";
        ctx.beginPath(); ctx.arc(p.x + 52, p.y + sy, 13, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#1a0a0a"; ctx.lineWidth = 2.5; ctx.stroke();
      }
    } else if (k === "study_desk") {
      ctx.fillStyle = "#5c3921";
      ctx.fillRect(p.x - 74, p.y - 38, 148, 76);
      ctx.strokeStyle = "#150e0a"; ctx.lineWidth = 3.5; ctx.strokeRect(p.x - 74, p.y - 38, 148, 76);
      // Messy papers & glowing coil
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(p.x - 55, p.y - 20, 26, 20);
      ctx.fillRect(p.x + 22, p.y - 14, 24, 18);
      ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x - 4, p.y - 6, 16, 0, Math.PI * 1.5); ctx.stroke();
    } else if (k === "mirror") {
      // Cracked Ornate Through-Mirror in Stage (video 00:32 & 05:29!)
      ctx.fillStyle = "#7c5a2b";
      ctx.beginPath(); ctx.roundRect(p.x - 36, p.y - 62, 72, 114, 18); ctx.fill();
      ctx.strokeStyle = "#151118"; ctx.lineWidth = 3.5; ctx.stroke();
      var mg = ctx.createLinearGradient(p.x - 28, p.y - 54, p.x + 28, p.y + 44);
      mg.addColorStop(0, "#93c5fd"); mg.addColorStop(0.5, "#60a5fa"); mg.addColorStop(1, "#1e3a8a");
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.roundRect(p.x - 27, p.y - 53, 54, 96, 12); ctx.fill();
      // Shimmering portal crack
      ctx.strokeStyle = "#e0f2fe"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(p.x - 16, p.y - 25); ctx.lineTo(p.x + 5, p.y + 4); ctx.lineTo(p.x + 18, p.y - 10); ctx.stroke();
    } else if (k === "fireplace") {
      ctx.fillStyle = "#573c2e";
      ctx.fillRect(p.x - 28, p.y - 55, 56, 110);
      ctx.strokeStyle = "#160d0a"; ctx.lineWidth = 3.5; ctx.strokeRect(p.x - 28, p.y - 55, 56, 110);
      // Warm animated flame glow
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
      // Blanket
      ctx.fillStyle = k === "bed_master" ? "#7c6b3a" : "#7c6048";
      ctx.fillRect(p.x - 42, p.y - 54, 108, 110);
      ctx.strokeRect(p.x - 42, p.y - 54, 108, 110);
      // Pillows
      ctx.fillStyle = "#e7dfd1";
      ctx.fillRect(p.x - 66, p.y - 48, 22, 42); ctx.strokeRect(p.x - 66, p.y - 48, 22, 42);
      ctx.fillRect(p.x - 66, p.y + 4, 22, 42); ctx.strokeRect(p.x - 66, p.y + 4, 22, 42);
    } else if (k === "bathtub") {
      ctx.fillStyle = "#e5dccb";
      ctx.beginPath(); ctx.roundRect(p.x - 64, p.y - 34, 128, 68, 24); ctx.fill();
      ctx.strokeStyle = "#1e1b18"; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = "#93c5fd";
      ctx.beginPath(); ctx.roundRect(p.x - 52, p.y - 24, 104, 48, 18); ctx.fill();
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
      // Lower Corridor Buffet Table + Rose Topiary Bush (video 00:12 & 08:04!)
      ctx.fillStyle = "#5c3720";
      ctx.fillRect(p.x - 58, p.y - 22, 116, 44);
      ctx.strokeStyle = "#160d08"; ctx.lineWidth = 3; ctx.strokeRect(p.x - 58, p.y - 22, 116, 44);
      // Porcelain teapots on left
      ctx.fillStyle = "#e2e8f0";
      ctx.beginPath(); ctx.arc(p.x - 32, p.y - 6, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Potted purple-rose topiary bush on right
      ctx.fillStyle = "#4d7c2b";
      ctx.beginPath(); ctx.arc(p.x + 24, p.y - 12, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#c084fc";
      ctx.beginPath(); ctx.arc(p.x + 17, p.y - 18, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(p.x + 31, p.y - 8, 4.5, 0, Math.PI * 2); ctx.fill();
    } else if (k === "meeting_bell") {
      // Emergency Meeting Pedestal + Golden Bell!
      ctx.fillStyle = "#5c2b29";
      ctx.beginPath(); ctx.arc(p.x, p.y, 26, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#160c0b"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#facc15";
      ctx.beginPath(); ctx.arc(p.x, p.y - 6, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fef08a";
      ctx.beginPath(); ctx.arc(p.x - 4, p.y - 10, 4.5, 0, Math.PI * 2); ctx.fill();
    } else if (k === "knight_armor") {
      // Hideable Suit of Knight Armor (video 00:54 & 01:06!)
      ctx.fillStyle = "#475569";
      ctx.beginPath(); ctx.roundRect(p.x - 18, p.y - 36, 36, 54, 10); ctx.fill();
      ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 3; ctx.stroke();
      // Helmet + Visor
      ctx.fillStyle = "#64748b";
      ctx.beginPath(); ctx.arc(p.x, p.y - 42, 15, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(p.x - 9, p.y - 45, 18, 4);
      // Plume
      ctx.fillStyle = "#6366f1";
      ctx.beginPath(); ctx.ellipse(p.x, p.y - 59, 6, 9, 0.2, 0, Math.PI * 2); ctx.fill();
    } else if (k === "candelabra") {
      // Golden 3-Branch Candelabra in Guest Room (video 08:22!)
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
      // Tea Room Green Velvet Sofa (independently Y-sorted & solid!)
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.beginPath(); ctx.roundRect(p.x - 58, p.y - 11, 116, 28, 8); ctx.fill();
      ctx.fillStyle = "#4d5d2b";
      ctx.beginPath(); ctx.roundRect(p.x - 56, p.y - 14, 112, 26, 8); ctx.fill();
      ctx.strokeStyle = "#151a0c"; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#627637";
      ctx.beginPath(); ctx.roundRect(p.x - 48, p.y - 9, 96, 15, 5); ctx.fill();
    } else if (k === "tea_table") {
      // Tea Room Mahogany Table + Tiered Cake Stand (video 01:00!)
      ctx.fillStyle = "rgba(0,0,0,0.32)";
      ctx.beginPath(); ctx.roundRect(p.x - 84, p.y - 30, 168, 78, 10); ctx.fill();
      ctx.fillStyle = "#5c321c";
      ctx.beginPath(); ctx.roundRect(p.x - 82, p.y - 36, 164, 76, 10); ctx.fill();
      ctx.strokeStyle = "#151a0c"; ctx.lineWidth = 3; ctx.stroke();
      // White tablecloth runner
      ctx.fillStyle = "#f1e8d6";
      ctx.fillRect(p.x - 66, p.y - 20, 132, 44);
      // 3-tier cake stand & teacups
      ctx.fillStyle = "#f472b6";
      ctx.beginPath(); ctx.arc(p.x, p.y, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fef9c3";
      ctx.beginPath(); ctx.arc(p.x, p.y - 3, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath(); ctx.arc(p.x - 42, p.y - 4, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(p.x + 42, p.y + 4, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (k === "lobby_statue") {
      // Giant Hooded Owl / K-ON Lantern Statue in Pre-Game Lobby (video 05:49!)
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.beginPath(); ctx.ellipse(p.x, p.y + 8, 68, 52, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#595066";
      ctx.beginPath(); ctx.ellipse(p.x, p.y, 64, 52, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#14101a"; ctx.lineWidth = 4; ctx.stroke();
      ctx.fillStyle = "#7a6f8a";
      ctx.beginPath(); ctx.arc(p.x, p.y - 42, 46, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Glowing amber lantern
      var lg = 0.8 + Math.sin(time * 4) * 0.2;
      ctx.fillStyle = "rgba(251,191,36," + (0.35 * lg).toFixed(2) + ")";
      ctx.beginPath(); ctx.arc(p.x + 12, p.y + 12, 42, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(p.x, p.y, 24, 28); ctx.strokeRect(p.x, p.y, 24, 28);
    } else if (k === "lobby_desk") {
      // Floor shadow + wooden front apron so desk sits firmly on the ground
      ctx.fillStyle = "rgba(0,0,0,0.34)";
      ctx.fillRect(p.x - 84, p.y - 34, 168, 84);
      ctx.fillStyle = "#4d2f22";
      ctx.fillRect(p.x - 78, p.y + 30, 156, 16);
      ctx.strokeStyle = "#181018"; ctx.lineWidth = 3; ctx.strokeRect(p.x - 78, p.y + 30, 156, 16);
      ctx.fillStyle = "#6e4736";
      ctx.fillRect(p.x - 80, p.y - 38, 160, 74);
      ctx.strokeStyle = "#181018"; ctx.lineWidth = 3.5; ctx.strokeRect(p.x - 80, p.y - 38, 160, 74);
      // Retro computer terminal on desk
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

  // ── Render Wall Top Caps + Doors + Lobby Code Monitor ──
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
      // Giant wall-mounted Room Code Board (matches video 05:49 "120282"!)
      ctx.fillStyle = "#1e1b2e";
      ctx.fillRect(435, 118, 240, 48);
      ctx.strokeStyle = "#7c3aed"; ctx.lineWidth = 3; ctx.strokeRect(435, 118, 240, 48);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "900 26px monospace";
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
          ctx.font = "900 14px sans-serif"; ctx.textAlign = "center";
          ctx.fillText("🔒", d.x + d.w * 0.5, d.y + d.h * 0.5 + 5);
        } else {
          // Subtle open doorway frame posts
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

  // ── Render Real-Time 2D Raycast Vision Shadow Overlay ──
  function renderVisibilityShadow(ctx, viewW, viewH, camX, camY, zoom, eyeX, eyeY, opts) {
    if (opts.isGhost || opts.isLobby) return;
    if (!shadowCanvas) shadowCanvas = document.createElement("canvas");
    var sw = Math.max(1, Math.floor(viewW));
    var sh = Math.max(1, Math.floor(viewH));
    if (shadowCanvas.width !== sw || shadowCanvas.height !== sh) {
      shadowCanvas.width = sw;
      shadowCanvas.height = sh;
    }
    var sctx = shadowCanvas.getContext("2d");
    sctx.clearRect(0, 0, sw, sh);

    var sx = (eyeX - camX) * zoom + sw * 0.5;
    var sy = (eyeY - camY) * zoom + sh * 0.5;

    // 1. Fill full darkness
    sctx.globalCompositeOperation = "source-over";
    sctx.fillStyle = opts.lightsOut ? "rgba(3, 5, 10, 0.96)" : "rgba(5, 7, 13, 0.88)";
    sctx.fillRect(0, 0, sw, sh);

    // 2. Punch out exact visibility polygon (or Birdwatcher piercing cone!)
    sctx.globalCompositeOperation = "destination-out";
    var visionRad = (opts.lightsOut ? 145 : (opts.isDuck ? 460 : 390)) * zoom;

    if (opts.birdwatcherActive) {
      // Birdwatcher: pierces walls in a narrow directional cone!
      var ang = opts.lookAngle || 0;
      var spread = 0.30;
      var bLen = 680 * zoom;
      var bg = sctx.createRadialGradient(sx, sy, 20 * zoom, sx, sy, bLen);
      bg.addColorStop(0, "rgba(0,0,0,1)");
      bg.addColorStop(0.82, "rgba(0,0,0,0.95)");
      bg.addColorStop(1, "rgba(0,0,0,0)");
      sctx.fillStyle = bg;
      sctx.beginPath();
      sctx.moveTo(sx, sy);
      sctx.arc(sx, sy, bLen, ang - spread, ang + spread);
      sctx.closePath();
      sctx.fill();
      // Tiny personal aura
      sctx.beginPath(); sctx.arc(sx, sy, 75 * zoom, 0, Math.PI * 2); sctx.fill();
    } else {
      var poly = computeVisibilityPolygon(eyeX, eyeY, opts.lightsOut ? 220 : 620, opts.nowMs, opts.doorStates);
      if (poly.length >= 3) {
        sctx.save();
        sctx.beginPath();
        sctx.moveTo((poly[0].x - camX) * zoom + sw * 0.5, (poly[0].y - camY) * zoom + sh * 0.5);
        for (var i = 1; i < poly.length; i++) {
          sctx.lineTo((poly[i].x - camX) * zoom + sw * 0.5, (poly[i].y - camY) * zoom + sh * 0.5);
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

  // ── Draw Authentic Mallard Manor Minimap / Full Map (Matches video 00:07 & 10:02!) ──
  function drawManorMapCanvas(ctx, w, h, opts) {
    ctx.save();
    ctx.clearRect(0, 0, w, h);

    var isFull = !!opts.full;
    if (isFull) {
      // Warm parchment map board background (video 00:07)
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

    // For circular radar minimap, zoom in centered around player like GGD!
    if (!isFull && opts.me) {
      sc = (w / 1050);
      offX = w * 0.5 - opts.me.x * sc;
      offY = h * 0.5 - opts.me.y * sc;
    }

    // 1. Draw rooms colored like official Mallard Manor map!
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      var rx = r.x * sc + offX, ry = r.y * sc + offY, rw = r.w * sc, rh = r.h * sc;
      ctx.fillStyle = r.mapColor;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeStyle = "#1c1410";
      ctx.lineWidth = isFull ? 2.5 : 1.5;
      ctx.strokeRect(rx, ry, rw, rh);
    }
    // Observatory dome semicircle & Gallery fossil curve on map
    ctx.fillStyle = "#9c6d3e";
    ctx.beginPath(); ctx.arc(250 * sc + offX, 320 * sc + offY, 130 * sc, Math.PI * 0.5, Math.PI * 1.5); ctx.fill();
    ctx.fillStyle = "#7c7b72";
    ctx.beginPath(); ctx.arc(200 * sc + offX, 720 * sc + offY, 100 * sc, Math.PI * 0.5, Math.PI * 1.5); ctx.fill();

    // 2. Task yellow markers on map (drawn BEFORE room name labels so labels are NEVER occluded!)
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

    // 3. Active Sabotage pulsing red icon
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

    // 4. Engineer Sabotage Origin Radar Estimate
    if (opts.engineerPing && opts.engineerPing.until > Date.now()) {
      var epx = opts.engineerPing.x * sc + offX, epy = opts.engineerPing.y * sc + offY;
      ctx.strokeStyle = "#f97316"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(epx, epy, isFull ? 28 : 14, 0, Math.PI * 2); ctx.stroke();
    }

    // 5. Player self marker (bright green dot with white ring)
    if (opts.me) {
      var mx = opts.me.x * sc + offX, my = opts.me.y * sc + offY;
      markerPts.push({ x: mx, y: my });
      ctx.fillStyle = "#22c55e";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(mx, my, isFull ? 7 : 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }

    // 5b. Last reported corpse pin on Full Map during meetings
    if (isFull && opts.bodyPin && typeof opts.bodyPin.x === "number" && typeof opts.bodyPin.y === "number") {
      var bx = opts.bodyPin.x * sc + offX, by = opts.bodyPin.y * sc + offY;
      markerPts.push({ x: bx, y: by });
      ctx.fillStyle = "rgba(239, 68, 68, 0.34)";
      ctx.beginPath(); ctx.arc(bx, by, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#dc2626";
      ctx.strokeStyle = "#fef08a";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(bx, by, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.font = "900 11px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#ffffff";
      ctx.fillText("✕", bx, by + 0.5);
    }

    // 6. All 13 Room Name Labels drawn ON TOP with crisp dark outline & smart anti-dot nudge!
    if (isFull) {
      var fontSize = Math.max(10, Math.round(13 * (w / 620)));
      ctx.font = "900 " + fontSize + "px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      for (var li2 = 0; li2 < ROOMS.length; li2++) {
        var lr = ROOMS[li2];
        var lrx = lr.x * sc + offX, lry = lr.y * sc + offY, lrw = lr.w * sc, lrh = lr.h * sc;
        var lx = lrx + lrw * 0.5;
        var ly = lry + lrh * 0.5;
        // If any task/player dot sits close to center, nudge label cleanly upward (or downward if dot is above)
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
    resolveCircleCollision: resolveCircleCollision,
    isPointBlocked: isPointBlocked,
    getRoomAt: getRoomAt,
    findLobbyPath: findLobbyPath,
    findPath: findPath,
    hasLineOfSight: hasLineOfSight,
    computeVisibilityPolygon: computeVisibilityPolygon,
    getManorFloorCanvas: function () { return manorFloorCanvas || buildManorFloorCache(); },
    getLobbyFloorCanvas: function () { return lobbyFloorCanvas || buildLobbyFloorCache(); },
    releaseCaches: function () {
      if (manorFloorCanvas) { manorFloorCanvas.width = 1; manorFloorCanvas.height = 1; manorFloorCanvas = null; }
      if (lobbyFloorCanvas) { lobbyFloorCanvas.width = 1; lobbyFloorCanvas.height = 1; lobbyFloorCanvas = null; }
      if (shadowCanvas) { shadowCanvas.width = 1; shadowCanvas.height = 1; shadowCanvas = null; }
    },
    drawProp: drawProp,
    drawWallTops: drawWallTops,
    renderVisibilityShadow: renderVisibilityShadow,
    drawManorMapCanvas: drawManorMapCanvas
  };
})(window);
