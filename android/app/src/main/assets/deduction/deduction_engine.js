/* ============================================================================
 * 放课后茶会伴侣 · 樱高推理 (HTT Sakuragaoka Deduction — Goose Goose Duck Edition)
 * 2.5D Three.js Detailed Toyosato Schoolhouse + 2D Canvas Legacy Fallback (iOS 6-9 ES5)
 * Singapore VPS WebSocket Multiplayer (convoy_GD_<room>) + Smart AI Bots Fill
 * ============================================================================ */
(function () {
  "use strict";

  // ── 1. Character & Role Definitions ────────────────────────────────────────
  var CHAR_CATALOG = [
    { key: "yui",    id: 1, name: "平泽唯",     en: "Yui",     color: "#f97316", hair: "#7c3f23",
      bio: "樱高轻音部主音吉他兼主唱｜天然呆吃货少女，戴着两枚标志性黄色发夹，爱琴是「吉太」，最喜欢喝茶吃蛋糕。" },
    { key: "mio",    id: 2, name: "秋山澪",     en: "Mio",     color: "#38bdf8", hair: "#1e293b",
      bio: "樱高轻音部左手贝斯手兼作词｜黑长直优等生，容易害羞怕鬼，关键时刻极其可靠，担任乐队灵魂。" },
    { key: "ritsu",  id: 3, name: "田井中律",   en: "Ritsu",   color: "#facc15", hair: "#925228",
      bio: "樱高轻音部部长兼架子鼓手｜标志性黄色发箍，元气十足爱捉弄澪，总能把放课后气氛炒热。" },
    { key: "mugi",   id: 4, name: "琴吹紬",     en: "Tsumugi", color: "#f472b6", hair: "#fde047",
      bio: "樱高轻音部键盘手｜琴吹财团温柔大小姐，金发粗眉力气超大，每天准备顶级红茶与精美点心。" },
    { key: "azusa",  id: 5, name: "中野梓",     en: "Azusa",   color: "#a855f7", hair: "#1e1b4b",
      bio: "樱高轻音部节奏吉他手（后辈）｜黑发双马尾，认真敬业常督促前辈练琴，被唯爱称为「梓喵」。" },
    { key: "ui",     id: 6, name: "平泽忧",     en: "Ui",      color: "#fb923c", hair: "#854d27",
      bio: "平泽唯的妹妹｜樱高一年级生，栗色外翘短发+温柔圆眼，家务料理全能、极度宠爱姐姐，吉他天赋惊人。" },
    { key: "sawako", id: 7, name: "山中佐和子", en: "Sawako",  color: "#ef4444", hair: "#5c341e",
      bio: "樱高音乐老师兼轻音部顾问｜棕色长卷发+红框眼镜+白色教师外袍；表面温柔淑女，实为前重金属乐队主唱兼 Cosplay 服装狂魔。" },
    { key: "nodoka", id: 8, name: "真锅和",     en: "Nodoka",  color: "#22c55e", hair: "#4a1d2e",
      bio: "樱高学生会干事｜平泽唯的青梅竹马，暗酒红齐耳短发+红框下边眼镜+学生会臂章，冷静严谨，常帮轻音部审批经费。" }
  ];

  var ROLES = {
    crew_member: {
      id: "crew_member", faction: "good", badge: "🎸 轻音部员 (好人阵营)", color: "#4ade80",
      desc: "完成社团任务攒满顶部进度条，或在茶会会议中投票找出所有捣蛋鬼获胜。"
    },
    sheriff_mio: {
      id: "sheriff_mio", faction: "good", badge: "⚔️ 风纪警长·澪 (好人阵营)", color: "#38bdf8",
      desc: "拥有【正义执剑】技能：可主动淘汰可疑对象！若对方是坏人或中立则成功除害；若误伤好人部员，你自己会引咎出局！"
    },
    canadian_nodoka: {
      id: "canadian_nodoka", faction: "good", badge: "🍁 学生会长·和 (加拿大鹅)", color: "#34d399",
      desc: "被动技能：任何偷袭淘汰你的凶手，会在 1 秒后被迫自动报警召集全员紧急茶会！"
    },
    detective_yui: {
      id: "detective_yui", faction: "good", badge: "🔍 天然侦探·唯 (好人阵营)", color: "#fb923c",
      desc: "每回合可使用一次【灵感查验】，检测身边最近的一名角色本回合是否干过坏事，且视野比常人更广。"
    },
    tea_mugi: {
      id: "tea_mugi", faction: "good", badge: "🍵 茶点大小姐·紬 (护盾好人)", color: "#f472b6",
      desc: "自带一层【红茶护盾】，可免疫本局第一次被偷袭（消耗护盾并弹开凶手），且操作社团任务时读条速度提升 20%。"
    },
    duck_sawako: {
      id: "duck_sawako", faction: "bad", badge: "😈 狂野顾问·佐和子 (坏人刺客)", color: "#ef4444",
      desc: "可【偷袭淘汰】部员、【钻器材柜暗道】跨房间转移，并发动【拉闸断电 / 反锁房门 / 音响暴走】破坏！"
    },
    duck_morph: {
      id: "duck_morph", faction: "bad", badge: "🎭 轻音怪盗 (变形鸭·坏人)", color: "#f43f5e",
      desc: "除偷袭、钻柜子与破坏外，可【取样变装】伪装成另一名部员的外观持续 15 秒混淆视听！"
    },
    dodo_ui: {
      id: "dodo_ui", faction: "neutral", badge: "🐤 呆呆鸟·小忧 (中立独赢)", color: "#facc15",
      desc: "无法攻击他人；但只要在茶会投票中【被大家投票淘汰出局】，你将直接独自赢得整局胜利！"
    },
    pelican_cosplay: {
      id: "pelican_cosplay", faction: "neutral", badge: "🐢 玩偶换装师 (中立鹈鹕)", color: "#c084fc",
      desc: "可给身边角色套上笨重的【吨酱巨型玩偶服】；当场上所有其他幸存者都被套上玩偶服时，你立刻独自获胜！"
    }
  };

  var TASKS_PER_GOOD = 5;

  // ── 2. 9-Room 《轻音少女》樱丘女子高校全校舍 (丰乡旧校舍原型 80m x 58m) ───────
  var ROOMS = [
    { id: "prep",       name: "演奏室杂物房",     x1: -40, z1: -30, x2: -16, z2: -12, floor: 0x9b7049, style: "wood",       labelX: -28, labelZ: -21 },
    { id: "music",      name: "轻音部演奏室",     x1: -14, z1: -30, x2:  14, z2: -12, floor: 0xb07f4f, style: "wood",       labelX:   0, labelZ: -21 },
    { id: "corridor",   name: "演奏室外三楼走廊", x1:  16, z1: -30, x2:  40, z2: -12, floor: 0x9e7a54, style: "corridor",   labelX:  28, labelZ: -21 },
    { id: "elec",       name: "社团配电室",       x1: -40, z1: -10, x2: -16, z2:   8, floor: 0x4b5563, style: "tile",       labelX: -28, labelZ:  -1 },
    { id: "hall",       name: "龟兔铜像楼梯厅",   x1: -14, z1: -10, x2:  14, z2:   8, floor: 0x96826b, style: "hall",       labelX:   0, labelZ:  -1 },
    { id: "classroom",  name: "樱高三年二班课室", x1:  16, z1: -10, x2:  40, z2:   8, floor: 0xa67c52, style: "wood",       labelX:  28, labelZ:  -1 },
    { id: "auditorium", name: "樱高大讲堂舞台",   x1: -40, z1:  10, x2: -16, z2:  28, floor: 0x7c4338, style: "stage",      labelX: -28, labelZ:  19 },
    { id: "playground", name: "樱高大操场",       x1: -14, z1:  10, x2:  14, z2:  28, floor: 0x4d8b4f, style: "playground", labelX:   0, labelZ:  19 },
    { id: "cafeteria",  name: "学生食堂小卖部",   x1:  16, z1:  10, x2:  40, z2:  28, floor: 0xc2a882, style: "checker",    labelX:  28, labelZ:  19 }
  ];

  var PASSAGES = [
    { x1: -16.2, z1: -23, x2: -13.8, z2: -18, floor: 0x8a6d4f, horiz: false },
    { x1:  13.8, z1: -23, x2:  16.2, z2: -18, floor: 0x8a6d4f, horiz: false },
    { x1: -30.5, z1: -12.2, x2: -25.5, z2: -9.8, floor: 0x73695c, horiz: true },
    { x1:  -3.2, z1: -12.2, x2:   3.2, z2: -9.8, floor: 0x73695c, horiz: true, isDoor: true },
    { x1:  25.5, z1: -12.2, x2:  30.5, z2: -9.8, floor: 0x73695c, horiz: true },
    { x1: -16.2, z1:  -3.2, x2: -13.8, z2:  2.2, floor: 0x73695c, horiz: false, isDoor: true },
    { x1:  13.8, z1:  -3.2, x2:  16.2, z2:  2.2, floor: 0x73695c, horiz: false, isDoor: true },
    { x1: -30.5, z1:   7.8, x2: -25.5, z2: 10.2, floor: 0x73695c, horiz: true },
    { x1:  -3.2, z1:   7.8, x2:   3.2, z2: 10.2, floor: 0x73695c, horiz: true },
    { x1:  25.5, z1:   7.8, x2:  30.5, z2: 10.2, floor: 0x73695c, horiz: true },
    { x1: -16.2, z1:  16.5, x2: -13.8, z2: 21.5, floor: 0x7c705a, horiz: false },
    { x1:  13.8, z1:  16.5, x2:  16.2, z2: 21.5, floor: 0x7c705a, horiz: false }
  ];

  // Build AABB Wall Segments + Furniture Collision Boxes (separated from visual models!)
  var WALLS = [];
  function addWall(x1, z1, x2, z2, h, color, blocksSight, renderWall) {
    WALLS.push({
      x1: Math.min(x1, x2), z1: Math.min(z1, z2),
      x2: Math.max(x1, x2), z2: Math.max(z1, z2),
      h: h || 2.6, color: color || 0xe5dcc9,
      sight: blocksSight !== false,
      renderWall: renderWall !== false
    });
  }

  function buildCampusWalls() {
    WALLS.length = 0;
    // Outer boundary architectural walls (North & West taller back walls, South & East cutaway for clear 2.5D sightlines!)
    addWall(-41, -31, 41, -30, 2.75, 0xe8e0cf, true, true);
    addWall(-41,  28, 41,  29, 1.55, 0xddd3be, true, true);
    addWall(-41, -31, -40, 29, 2.75, 0xe8e0cf, true, true);
    addWall( 40, -31,  41, 29, 1.55, 0xddd3be, true, true);

    // Vertical dividers X = -16..-14
    addWall(-16, -30, -14, -23, 1.85, 0xe4dbc7, true, true);
    addWall(-16, -18, -14, -3.2, 1.85, 0xe4dbc7, true, true);
    addWall(-16,  2.2, -14, 16.5, 1.85, 0xe4dbc7, true, true);
    addWall(-16, 21.5, -14,  28, 1.85, 0xe4dbc7, true, true);

    // Vertical dividers X = 14..16
    addWall(14, -30, 16, -23, 1.85, 0xe4dbc7, true, true);
    addWall(14, -18, 16, -3.2, 1.85, 0xe4dbc7, true, true);
    addWall(14,  2.2, 16, 16.5, 1.85, 0xe4dbc7, true, true);
    addWall(14, 21.5, 16,  28, 1.85, 0xe4dbc7, true, true);

    // Horizontal dividers Z = -12..-10
    addWall(-40, -12, -30.5, -10, 1.75, 0xe4dbc7, true, true);
    addWall(-25.5, -12, -3.2, -10, 1.75, 0xe4dbc7, true, true);
    addWall( 3.2, -12, 25.5, -10, 1.75, 0xe4dbc7, true, true);
    addWall(30.5, -12,   40, -10, 1.75, 0xe4dbc7, true, true);

    // Horizontal dividers Z = 8..10
    addWall(-40, 8, -30.5, 10, 1.75, 0xe4dbc7, true, true);
    addWall(-25.5, 8, -3.2, 10, 1.75, 0xe4dbc7, true, true);
    addWall( 3.2, 8, 25.5, 10, 1.75, 0xe4dbc7, true, true);
    addWall(30.5, 8,   40, 10, 1.75, 0xe4dbc7, true, true);

    // Furniture Collision Hulls (renderWall = false -> bespoke sculpted 3D meshes render instead!)
    addWall(-3.2, -22.2, 3.2, -19.2, 1.1, 0xa86b3c, false, false); // Music Room Tea Table
    addWall( 4.0, -29.2, 8.8, -25.6, 1.6, 0x1e1e24, false, false); // Upright/Grand Piano
    addWall(-9.2, -29.0, -4.8, -25.8, 1.4, 0xb91c1c, false, false); // Ritsu Drum Kit
    addWall(-32, -29, -25, -26.8, 2.3, 0x7c2d12, true, false);      // Prep Room Cosplay Wardrobe
    addWall(24, -29, 32, -27.2, 2.1, 0x2563eb, false, false);       // 3F Corridor Lockers
    addWall(-31, -4, -26, -1, 2.2, 0x374151, true, false);          // Electrical Breaker Bank
    addWall(-1.8, -1.8, 1.8, 1.8, 2.4, 0xd97706, true, false);      // Tortoise & Hare Statue Pedestal
    addWall(34.5, -4.5, 37.5, 2.5, 1.3, 0x8b5a2b, false, false);    // Classroom 3-2 Podium
    addWall(-38.5, 13, -35.5, 16, 2.4, 0x1f2937, false, false);     // Auditorium Speaker L
    addWall(-38.5, 22, -35.5, 25, 2.4, 0x1f2937, false, false);     // Auditorium Speaker R
    addWall(22, 16, 27, 19, 1.1, 0xd97706, false, false);           // Cafeteria Table 1
    addWall(30, 21, 35, 24, 1.1, 0xd97706, false, false);           // Cafeteria Table 2
    addWall(33.5, 11.2, 38.8, 13.0, 1.3, 0xb45309, false, false);   // Bakery Counter

    // Goose Goose Duck Tactical Sightline Partitions & Ambush Blind Corners (blocksSight = true!)
    addWall(-23.2, -9.6, -21.8, -4.8, 2.15, 0x475569, true, false); // Electrical North Baffle Wall
    addWall(24.6, -23.6, 31.4, -22.2, 2.05, 0x2563eb, true, false); // 3F Corridor Split-Lane Locker Island
    addWall(-9.2, -3.6, -7.8,  2.2, 2.25, 0xd6cfc2, true, false);   // Hall West Marble Colonnade Wing
    addWall( 7.8, -3.6,  9.2,  2.2, 2.25, 0xd6cfc2, true, false);   // Hall East Marble Colonnade Wing
    addWall(-25.4, 12.6, -24.2, 17.2, 2.25, 0x881337, true, false); // Auditorium Backstage Velvet Partition
    addWall(-8.4, 22.8, -4.0, 24.2, 1.95, 0x7c4d25, true, false);   // Playground Sports Equipment Kiosk
    addWall( 4.0, 13.2,  8.4, 14.6, 1.95, 0x7c4d25, true, false);   // Playground Scoreboard Pavilion
  }
  buildCampusWalls();

  // 6 Regional Lockable Partition Doors (Goose Goose Duck Zone Lock System)
  var LOCKED_DOOR_BOXES = [
    { id: "d_prep_music", zone: "north",  x1: -15.6, z1: -23.1, x2: -14.4, z2: -17.9 },
    { id: "d_music_cor",  zone: "north",  x1:  14.4, z1: -23.1, x2:  15.6, z2: -17.9 },
    { id: "d_music_hall", zone: "center", x1:  -3.3, z1: -11.6, x2:   3.3, z2: -10.4 },
    { id: "d_elec_hall",  zone: "center", x1: -15.6, z1:  -3.3, x2: -14.4, z2:   2.3 },
    { id: "d_hall_class", zone: "center", x1:  14.4, z1:  -3.3, x2:  15.6, z2:   2.3 },
    { id: "d_hall_play",  zone: "south",  x1:  -3.3, z1:   8.4, x2:   3.3, z2:   9.6 },
    { id: "d_aud_play",   zone: "south",  x1: -15.6, z1:  16.4, x2: -14.4, z2:  21.6 },
    { id: "d_play_cafe",  zone: "south",  x1:  14.4, z1:  16.4, x2:  15.6, z2:  21.6 }
  ];

  // 8 Distinct Multi-Step Club Tasks (10~30s each)
  var TASKS = [
    { id: "tea",     name: "泡红茶",             room: "轻音部演奏室",     x: -3.6, z: -20.6, kind: "tea",     icon: "🍵" },
    { id: "guitar",  name: "给吉他调音",         room: "轻音部演奏室",     x: 11.2, z: -16.0, kind: "guitar",  icon: "🎸" },
    { id: "sheet",   name: "整理音乐室乐谱",     room: "轻音部演奏室",     x:-11.5, z: -25.0, kind: "sheet",   icon: "🎼" },
    { id: "tonchan", name: "给杂物房吨酱喂食",   room: "演奏室杂物房",     x:-36.5, z: -15.5, kind: "tonchan", icon: "🐢" },
    { id: "power",   name: "配电室巡检合闸",     room: "社团配电室",       x:-37.2, z:  -1.0, kind: "power",   icon: "⚡" },
    { id: "mixer",   name: "课室黑板值日擦拭",   room: "樱高三年二班课室", x: 24.5, z:  -1.0, kind: "mixer",   icon: "✏️" },
    { id: "lyrics",  name: "大讲堂舞台调音校准", room: "樱高大讲堂舞台",   x:-37.0, z:  24.0, kind: "lyrics",  icon: "🎤" },
    { id: "bread",   name: "抢购食堂炒面面包",   room: "学生食堂小卖部",   x: 36.0, z:  14.2, kind: "bread",   icon: "🥖" }
  ];

  // Goose Goose Duck 3 Connected Campus Tunnel / Locker Vent Networks (9 Nodes across ALL 9 Zones!)
  var VENT_NET_META = {
    west:   { name: "西翼校舍暗道网", color: "#f97316", hex: 0xf97316 },
    east:   { name: "东翼校舍暗道网", color: "#38bdf8", hex: 0x38bdf8 },
    center: { name: "中轴地下通道网", color: "#a855f7", hex: 0xa855f7 }
  };
  var VENTS = [
    // Network A (West Wing: Prep <-> Electrical <-> Auditorium)
    { id: 0, net: "west",   roomId: "prep",       name: "杂物房·服装暗柜",   x: -36.5, z: -27.0, links: [1, 2] },
    { id: 1, net: "west",   roomId: "elec",       name: "配电室·通风检修口", x: -36.8, z:   5.5, links: [0, 2] },
    { id: 2, net: "west",   roomId: "auditorium", name: "大讲堂·舞台地窖口", x: -34.2, z:  12.4, links: [0, 1] },
    // Network B (East Wing: 3F Corridor <-> Classroom 3-2 <-> Cafeteria Kitchen)
    { id: 3, net: "east",   roomId: "corridor",   name: "三楼走廊·清洁暗柜", x:  36.5, z: -27.0, links: [4, 5] },
    { id: 4, net: "east",   roomId: "classroom",  name: "三年二班·后门储柜", x:  36.5, z:   5.5, links: [3, 5] },
    { id: 5, net: "east",   roomId: "cafeteria",  name: "食堂后厨·传菜暗道", x:  36.5, z:  25.2, links: [3, 4] },
    // Network C (Central Axis: Music Room <-> Hall Stairs <-> Playground Shed)
    { id: 6, net: "center", roomId: "music",      name: "演奏室·乐器暗柜",   x:  11.8, z: -27.5, links: [7, 8] },
    { id: 7, net: "center", roomId: "hall",       name: "龟兔大厅·楼梯暗门", x:  10.8, z:   5.4, links: [6, 8] },
    { id: 8, net: "center", roomId: "playground", name: "操场器材·地下井盖", x: -10.8, z:  25.2, links: [6, 7] }
  ];

  var BELL_POS = { x: 0.0, z: -18.2 };
  var ELEC_FIX_POS = { x: -37.2, z: -1.0 };
  var AMP_FIX_POS  = { x: -37.0, z: 24.0 };
  var AMP_FIX_POS_B = { x: -20.0, z: -7.0 }; // Dual-point Meltdown Node B (Electrical East Amp Relay)

  var QUICK_PHRASES = [
    "刚看TA在器材室附近鬼鬼祟祟！",
    "我在音乐室泡红茶做任务，有证人！",
    "快去西侧配电室修电闸，看不清了！",
    "礼堂舞台那边刚才有人倒下了！",
    "注意！场上可能有呆呆鸟小忧骗票！",
    "我是风纪警长，大家报一下刚才的位置！",
    "这一轮信息不足，建议先弃票跳过！"
  ];

  // ── 3. State, Settings & Lightweight Audio SFX ─────────────────────────────
  var params = {};
  try {
    var q = window.location.search.substring(1).split("&");
    for (var qi = 0; qi < q.length; qi++) {
      var kv = q[qi].split("=");
      if (kv[0]) params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
    }
  } catch (e) {}

  function safeStorageGet(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return (v !== null && v !== undefined && v !== "") ? v : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function safeStorageSet(key, val) {
    try { localStorage.setItem(key, val); } catch (e) {}
  }

  var savedSettings = {};
  try {
    var rawS = safeStorageGet("htt_gd_settings", "");
    if (rawS) savedSettings = JSON.parse(rawS) || {};
  } catch (e) {}

  var initialWs = params.ws || safeStorageGet("htt_gd_ws", "wss://azusa.online/ddz");
  var initialIsLan = (params.mode === "local") || (initialWs.indexOf("ws://") === 0 && initialWs.indexOf("azusa.online") === -1);

  var state = {
    myId: "p_" + Math.random().toString(36).substring(2, 8),
    myName: params.nick || safeStorageGet("htt_gd_nick", "轻音部员"),
    myChar: params.charKey || safeStorageGet("htt_gd_char", "yui"),
    serverUrl: initialIsLan ? "wss://azusa.online/ddz" : initialWs,
    lanUrl: initialIsLan ? initialWs : safeStorageGet("htt_gd_lan_ws", ""),
    netMode: initialIsLan ? "local" : "online", // "online" | "local"
    lanHostActive: false,
    lanHostUrl: "",
    lanHostLocalUrl: "",
    lanIp: "",
    lanRooms: [],
    lanScanning: false,
    roomNum: params.room || safeStorageGet("htt_gd_room", "104"),
    platform: params.plat || "web",
    ws: null,
    wsConnected: false,
    wsManualClose: false,
    wsRetryCount: 0,
    wsRetryTimer: null,
    pingMs: 28,
    lastPingSent: 0,

    hostId: "",
    phase: "lobby",
    botFillTarget: 6,
    players: {},
    bodies: [],
    myTasks: [],
    taskDone: 0,
    taskTotal: 20,
    completedTaskKeys: {},
    sabotage: { type: "", timer: 0, doorUntil: 0, doorZone: "", doorCd: 0, cd: 0, ampA: false, ampB: false },
    meeting: null,
    winner: null,
    matchGraceUntil: 0,
    matchSeed: Math.floor(Math.random() * 1000000),
    matchCounter: 0,

    killCd: 15,
    skillCd: 12,
    ventCd: 0,
    ventAnimTimer: 0,
    ventAnimIdx: -1,
    ventEffects: {}, // ventIdx -> expiresAtMs
    emergencyLeft: 1,
    sampledChar: "",
    morphTimer: 0,
    ventIdx: -1,
    joyX: 0,
    joyZ: 0,
    keys: {},
    activeModal: null, // "task" | "map" | "sabotage" | "role" | "settings" | "confirm_exit" | "confirm_lobby"
    chatLogs: [],
    chatUnread: false,
    aiEvents: [],

    settings: {
      voiceEnabled: savedSettings.voiceEnabled !== false,
      sfxEnabled: savedSettings.sfxEnabled !== false,
      zoomMode: savedSettings.zoomMode || "normal", // "near" | "normal" | "wide"
      tasksCollapsed: !!savedSettings.tasksCollapsed,
      chatOpen: false,
      showGuide: savedSettings.showGuide !== false
    }
  };

  function saveSettings() {
    try {
      safeStorageSet("htt_gd_settings", JSON.stringify({
        voiceEnabled: state.settings.voiceEnabled,
        sfxEnabled: state.settings.sfxEnabled,
        zoomMode: state.settings.zoomMode,
        tasksCollapsed: state.settings.tasksCollapsed,
        showGuide: state.settings.showGuide
      }));
    } catch (e) {}
  }

  var audioCtx = null;
  function playSfx(kind) {
    if (!state.settings.sfxEnabled) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended" && audioCtx.resume) audioCtx.resume();
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      var now = audioCtx.currentTime;
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      if (kind === "step") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(780, now + 0.08);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.start(now); osc.stop(now + 0.13);
      } else if (kind === "done") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(587, now);
        osc.frequency.setValueAtTime(784, now + 0.08);
        osc.frequency.setValueAtTime(1046, now + 0.16);
        gain.gain.setValueAtTime(0.10, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.start(now); osc.stop(now + 0.35);
      } else if (kind === "err") {
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(210, now);
        osc.frequency.linearRampToValueAtTime(140, now + 0.14);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now); osc.stop(now + 0.17);
      } else {
        osc.type = "sine";
        osc.frequency.setValueAtTime(440, now);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.start(now); osc.stop(now + 0.08);
      }
    } catch (e) {}
  }

  function playVoice(charKey, eventType) {
    if (!state.settings.voiceEnabled) return;
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "voice", charKey: charKey, event: eventType });
      } else if (window.HttDeductionBridge && window.HttDeductionBridge.playVoice) {
        window.HttDeductionBridge.playVoice(charKey, eventType);
      } else if (state.platform === "ios6") {
        var cidMap = { yui: 1, mio: 2, ritsu: 3, mugi: 4, azusa: 5 };
        var cid = cidMap[charKey] || 1;
        var ifr = document.createElement("iframe");
        ifr.style.display = "none";
        ifr.src = "httlegacy://charvoice?id=" + cid;
        document.body.appendChild(ifr);
        setTimeout(function () { if (ifr.parentNode) ifr.parentNode.removeChild(ifr); }, 200);
      }
    } catch (e) {}
  }

  function exitToHostApp() {
    disconnectWs();
    stopNativeLanServices();
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "exit" });
        return;
      }
      if (window.HttDeductionBridge && window.HttDeductionBridge.closeGame) {
        window.HttDeductionBridge.closeGame();
        return;
      }
      if (window.parent && window.parent !== window && window.parent.closeIos6Deduction) {
        window.parent.closeIos6Deduction();
        return;
      }
    } catch (e) {}
    if (window.history.length > 1) window.history.back();
  }

  function isHost() {
    return !state.wsConnected || state.hostId === state.myId;
  }

  function ensureMyPlayer() {
    if (!state.players[state.myId]) {
      state.players[state.myId] = {
        id: state.myId, name: state.myName, charKey: state.myChar,
        x: 0, z: -16.5, vx: 0, vz: 0, dir: 1, anim: 0,
        alive: true, isBot: false, role: "crew_member",
        disguise: "", cosplayed: false, shield: false, actedBad: false,
        tasksDoneCount: 0, bubble: "", bubbleUntil: 0, lastSeen: Date.now()
      };
    } else {
      state.players[state.myId].name = state.myName;
      if (state.phase === "lobby") state.players[state.myId].charKey = state.myChar;
    }
  }

  function recomputeHost() {
    var humanIds = [];
    for (var pid in state.players) {
      if (!state.players[pid].isBot) humanIds.push(pid);
    }
    humanIds.sort();
    if (humanIds.length > 0) {
      if (!state.hostId || humanIds.indexOf(state.hostId) === -1) {
        state.hostId = humanIds[0];
      }
    } else {
      state.hostId = state.myId;
    }
  }

  // ── 4. Singapore VPS WebSocket Client (`convoy_GD_<room>`) ─────────────────
  function wireRoomCode() {
    var clean = String(state.roomNum || "104").replace(/[^a-zA-Z0-9_]/g, "");
    return "convoy_GD_" + (clean || "104");
  }

  function sendWs(kind, payload) {
    if (!state.ws || state.ws.readyState !== 1) return;
    var msg = {
      kind: kind,
      roomCode: wireRoomCode(),
      senderPeerName: state.myName,
      senderCharId: 1,
      pid: state.myId
    };
    if (payload) {
      for (var k in payload) msg[k] = payload[k];
    }
    try { state.ws.send(JSON.stringify(msg)); } catch (e) {}
  }

  function activeWsEndpoint() {
    if (state.netMode === "local") {
      if (state.lanHostActive && state.lanHostLocalUrl) return state.lanHostLocalUrl;
      return normalizeLanWsUrl(state.lanUrl || "");
    }
    return state.serverUrl || "wss://azusa.online/ddz";
  }

  function normalizeLanWsUrl(raw) {
    var s = String(raw || "").trim();
    if (!s) return "";
    if (s.indexOf("ws://") === 0 || s.indexOf("wss://") === 0) return s;
    if (s.indexOf("http://") === 0) return "ws://" + s.substring(7);
    if (s.indexOf(":") === -1) return "ws://" + s + ":47810";
    return "ws://" + s;
  }

  function connectWs(isRetry) {
    if (state.wsRetryTimer) { clearTimeout(state.wsRetryTimer); state.wsRetryTimer = null; }
    disconnectWs(true);
    state.wsManualClose = false;
    if (!isRetry) state.wsRetryCount = 0;
    ensureMyPlayer();
    safeStorageSet("htt_gd_nick", state.myName);
    safeStorageSet("htt_gd_char", state.myChar);
    if (state.netMode === "online") safeStorageSet("htt_gd_ws", state.serverUrl);
    else if (state.lanUrl) safeStorageSet("htt_gd_lan_ws", state.lanUrl);
    safeStorageSet("htt_gd_room", state.roomNum);

    var targetUrl = activeWsEndpoint();
    if (!targetUrl) {
      addChatLog("系统", "⚠️ 请先创建面对面房间或输入房主局域网地址");
      updateLobbyUI();
      return;
    }

    try {
      var ws = new WebSocket(targetUrl);
      state.ws = ws;
      ws.onopen = function () {
        if (state.ws !== ws) return;
        state.wsConnected = true;
        state.wsRetryCount = 0;
        recomputeHost();
        sendWs("gd_hello", { name: state.myName, charKey: state.myChar, plat: state.platform });
        state.lastPingSent = Date.now();
        sendWs("convoy_ping", { t: state.lastPingSent });
        var modeTag = (state.netMode === "local") ? "面对面局域网房" : "新加坡在线节点";
        addChatLog("系统", "✅ 已连通" + modeTag + " · 房间 #" + state.roomNum);
        updateLobbyUI();
      };
      ws.onmessage = function (ev) {
        if (state.ws !== ws) return;
        var obj = null;
        try { obj = JSON.parse(ev.data); } catch (e) { return; }
        if (!obj || !obj.kind) return;
        handleWsMessage(obj);
      };
      ws.onclose = function () {
        if (state.ws !== ws) return;
        state.wsConnected = false;
        updateLobbyUI();
        if (!state.wsManualClose && state.wsRetryCount < 5 && (state.phase === "playing" || state.phase === "meeting" || state.lanHostActive)) {
          state.wsRetryCount++;
          var delay = Math.min(8000, 1200 * state.wsRetryCount);
          addChatLog("系统", "🔄 网络波动，正在第 " + state.wsRetryCount + " 次自动重连...");
          state.wsRetryTimer = setTimeout(function () { connectWs(true); }, delay);
        }
      };
      ws.onerror = function () {
        if (state.ws !== ws) return;
        state.wsConnected = false;
        updateLobbyUI();
      };
    } catch (e) {
      addChatLog("系统", "⚠️ 连接失败，可使用单机+高智商AI模式游玩");
    }
  }

  function disconnectWs(silent) {
    state.wsManualClose = !silent;
    if (state.wsRetryTimer) { clearTimeout(state.wsRetryTimer); state.wsRetryTimer = null; }
    if (state.ws) {
      var oldWs = state.ws;
      state.ws = null;
      try {
        if (oldWs.readyState === 1) {
          oldWs.send(JSON.stringify({ kind: "gd_leave", roomCode: wireRoomCode(), pid: state.myId }));
          oldWs.send(JSON.stringify({ kind: "leaveRoom", roomCode: wireRoomCode(), pid: state.myId }));
        }
        oldWs.close();
      } catch (e) {}
    }
    state.wsConnected = false;
  }

  function stopNativeLanServices() {
    state.lanHostActive = false;
    state.lanHostUrl = "";
    state.lanHostLocalUrl = "";
    state.lanScanning = false;
    try {
      if (window.HttDeductionBridge && window.HttDeductionBridge.stopLanHost) {
        window.HttDeductionBridge.stopLanHost();
      }
      if (window.HttDeductionBridge && window.HttDeductionBridge.stopLanScan) {
        window.HttDeductionBridge.stopLanScan();
      }
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "lan_host_stop" });
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "lan_scan_stop" });
      }
    } catch (e) {}
  }

  function hasNativeLanBridge() {
    return !!(
      (window.HttDeductionBridge && window.HttDeductionBridge.startLanHost) ||
      (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction)
    );
  }

  window.__httLanHostState = function (info) {
    if (!info) return;
    if (typeof info === "string") {
      try { info = JSON.parse(info); } catch (e) { return; }
    }
    state.lanHostActive = !!info.active;
    state.lanIp = info.ip || state.lanIp;
    state.lanHostUrl = info.wsUrl || "";
    state.lanHostLocalUrl = info.localWsUrl || info.wsUrl || "";
    if (info.room) {
      state.roomNum = String(info.room);
      var rInp = document.getElementById("inp-room");
      if (rInp) rInp.value = state.roomNum;
    }
    if (state.lanHostActive && state.lanHostUrl) {
      state.netMode = "local";
      state.lanUrl = state.lanHostUrl;
      var lInp = document.getElementById("inp-lan-ws");
      if (lInp) lInp.value = state.lanHostUrl;
      showToast("🏠 面对面房间已建好！局域网地址：" + state.lanHostUrl);
      connectWs(false);
    } else if (info.error) {
      showToast("⚠️ " + info.error);
    }
    updateLobbyUI();
  };

  window.__httLanRoomsUpdated = function (rooms) {
    if (typeof rooms === "string") {
      try { rooms = JSON.parse(rooms); } catch (e) { rooms = []; }
    }
    state.lanRooms = Array.isArray(rooms) ? rooms : [];
    updateLobbyUI();
  };

  function handleWsMessage(obj) {
    if (obj.kind === "convoy_pong") {
      if (state.lastPingSent > 0) {
        state.pingMs = Math.max(12, Math.min(999, Date.now() - state.lastPingSent));
      }
      return;
    }
    var pid = obj.pid;
    if (!pid) return;

    if (obj.kind === "gd_hello") {
      if (!state.players[pid]) {
        state.players[pid] = {
          id: pid, name: obj.name || "部员", charKey: obj.charKey || "mio",
          x: (Math.random() - 0.5) * 4, z: -16.5, vx: 0, vz: 0, dir: 1, anim: 0,
          alive: state.phase === "lobby", isBot: false, role: "crew_member",
          disguise: "", cosplayed: false, shield: false, actedBad: false,
          tasksDoneCount: 0, bubble: "", bubbleUntil: 0, lastSeen: Date.now()
        };
        addChatLog("系统", "🎸 " + state.players[pid].name + " 加入了樱丘社团房间！");
      } else {
        state.players[pid].name = obj.name || state.players[pid].name;
        if (state.phase === "lobby" && obj.charKey) state.players[pid].charKey = obj.charKey;
        state.players[pid].lastSeen = Date.now();
      }
      recomputeHost();
      updateLobbyUI();
      if (isHost()) broadcastRoomSync();
      return;
    }

    if (obj.kind === "gd_leave" && pid !== state.myId) {
      if (state.players[pid] && !state.players[pid].isBot) {
        var leftName = state.players[pid].name;
        if (state.phase === "lobby") {
          delete state.players[pid];
        } else {
          state.players[pid].alive = false;
          state.players[pid].disconnected = true;
        }
        addChatLog("系统", "👋 " + leftName + " 离开了房间");
        var prevHost = state.hostId;
        recomputeHost();
        if (prevHost !== state.hostId && state.hostId === state.myId) {
          addChatLog("系统", "👑 房主已切换为 " + state.myName + "，对局继续同步！");
          broadcastRoomSync();
        }
        updateLobbyUI();
      }
      return;
    }

    if (obj.kind === "gd_pos" && pid !== state.myId) {
      var p = state.players[pid];
      if (p) {
        p.tx = obj.x; p.tz = obj.z;
        p.vx = obj.vx || 0; p.vz = obj.vz || 0;
        p.dir = obj.dir || p.dir;
        p.disguise = obj.disguise || "";
        p.inVent = !!obj.inVent;
        p.lastSeen = Date.now();
      }
      return;
    }

    if (obj.kind === "gd_vent_fx") {
      if (typeof obj.ventIdx === "number" && obj.ventIdx >= 0) {
        state.ventEffects[obj.ventIdx] = Date.now() + 900;
      }
      return;
    }

    if (obj.kind === "gd_chat") {
      var sp = state.players[pid];
      var sname = obj.name || (sp ? sp.name : "部员");
      if (sp) {
        sp.bubble = obj.text;
        sp.bubbleUntil = Date.now() + 4500;
      }
      addChatLog(sname, obj.text);
      return;
    }

    if (obj.kind === "gd_room_sync" && pid !== state.myId) {
      applyRoomSync(obj);
      return;
    }

    if (obj.kind === "gd_action") {
      if (isHost()) processAuthoritativeAction(pid, obj);
      return;
    }

    if (obj.kind === "gd_fx") {
      if (obj.voiceChar && obj.voiceEv) playVoice(obj.voiceChar, obj.voiceEv);
      if (obj.banner) showToast(obj.banner);
    }
  }

  // ── 5. Collision & Vision Raycasting ───────────────────────────────────────
  function getRoomAt(x, z) {
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      if (x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) return r;
    }
    return null;
  }

  function isDoorBoxLocked(db) {
    if (!state.sabotage || state.sabotage.doorUntil <= Date.now()) return false;
    var z = state.sabotage.doorZone || "center";
    if (z === "all") return true;
    return db.zone === z;
  }

  function collidesAt(nx, nz, ignoreDoors) {
    var rad = 0.62;
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (nx + rad > w.x1 && nx - rad < w.x2 && nz + rad > w.z1 && nz - rad < w.z2) {
        return true;
      }
    }
    if (!ignoreDoors && state.sabotage.doorUntil > Date.now()) {
      for (var d = 0; d < LOCKED_DOOR_BOXES.length; d++) {
        var db = LOCKED_DOOR_BOXES[d];
        if (!isDoorBoxLocked(db)) continue;
        if (nx + rad > db.x1 && nx - rad < db.x2 && nz + rad > db.z1 && nz - rad < db.z2) {
          return true;
        }
      }
    }
    return (nx < -39.2 || nx > 39.2 || nz < -29.2 || nz > 27.2);
  }

  function hasClearLine(ax, az, bx, bz, ignoreDoors) {
    var dx = bx - ax, dz = bz - az;
    var dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < 0.05) return !collidesAt(bx, bz, ignoreDoors);
    var steps = Math.max(2, Math.ceil(dist / 0.42));
    for (var s = 1; s <= steps; s++) {
      var t = s / steps;
      if (collidesAt(ax + dx * t, az + dz * t, ignoreDoors)) return false;
    }
    return true;
  }

  function resolveWalkablePoint(x, z, ignoreDoors) {
    var cx = Math.max(-38.8, Math.min(38.8, x));
    var cz = Math.max(-28.8, Math.min(26.8, z));
    if (!collidesAt(cx, cz, ignoreDoors)) return { x: cx, z: cz };
    var radii = [0.7, 1.3, 1.9, 2.5, 3.2, 4.0];
    for (var ri = 0; ri < radii.length; ri++) {
      var r = radii[ri];
      for (var ai = 0; ai < 12; ai++) {
        var ang = (ai / 12) * Math.PI * 2;
        var tx = Math.max(-38.8, Math.min(38.8, cx + Math.cos(ang) * r));
        var tz = Math.max(-28.8, Math.min(26.8, cz + Math.sin(ang) * r));
        if (!collidesAt(tx, tz, ignoreDoors)) return { x: tx, z: tz };
      }
    }
    return { x: 0.0, z: -15.5 };
  }

  // ── 5B. 9-Zone Campus Navigation Graph & A* Pathfinder (Tactical Partition-Aware!) ─
  var NAV_NODES = [
    // 12 Doorway nodes (tagged with regional doorZone for selective GGD locks)
    { id: "d_prep_music",  x: -15.0, z: -20.5, room: "music",      doorZone: "north"  },
    { id: "d_music_cor",   x:  15.0, z: -20.5, room: "music",      doorZone: "north"  },
    { id: "d_prep_elec",   x: -28.0, z: -11.0, room: "prep",       doorZone: ""       },
    { id: "d_music_hall",  x:   0.0, z: -11.0, room: "music",      doorZone: "center" },
    { id: "d_cor_class",   x:  28.0, z: -11.0, room: "corridor",   doorZone: ""       },
    { id: "d_elec_hall",   x: -15.0, z:  -0.5, room: "hall",       doorZone: "center" },
    { id: "d_hall_class",  x:  15.0, z:  -0.5, room: "hall",       doorZone: "center" },
    { id: "d_elec_aud",    x: -28.0, z:   9.0, room: "elec",       doorZone: ""       },
    { id: "d_hall_play",   x:   0.0, z:   9.0, room: "hall",       doorZone: "south"  },
    { id: "d_class_cafe",  x:  28.0, z:   9.0, room: "classroom",  doorZone: ""       },
    { id: "d_aud_play",    x: -15.0, z:  19.0, room: "playground", doorZone: "south"  },
    { id: "d_play_cafe",   x:  15.0, z:  19.0, room: "playground", doorZone: "south"  },

    // Room 0: prep
    { id: "prep_c",   x: -28.0, z: -20.5, room: "prep", patrol: true },
    { id: "prep_w",   x: -35.5, z: -20.5, room: "prep", patrol: true },
    { id: "prep_sw",  x: -35.5, z: -15.5, room: "prep" },
    { id: "prep_nw",  x: -36.0, z: -26.5, room: "prep" },

    // Room 1: music
    { id: "music_w",  x:  -8.0, z: -20.5, room: "music", patrol: true },
    { id: "music_e",  x:   8.0, z: -20.5, room: "music", patrol: true },
    { id: "music_s",  x:   0.0, z: -15.5, room: "music", patrol: true },
    { id: "music_n",  x:   0.0, z: -24.0, room: "music", patrol: true },
    { id: "music_nw", x: -11.5, z: -24.5, room: "music" },
    { id: "music_ne", x:  11.5, z: -25.0, room: "music" },
    { id: "music_se", x:  10.8, z: -16.0, room: "music" },
    { id: "music_sw", x:  -8.0, z: -15.5, room: "music" },

    // Room 2: corridor (split into North & South lanes around locker island!)
    { id: "cor_w",    x:  21.0, z: -20.5, room: "corridor", patrol: true },
    { id: "cor_n",    x:  28.0, z: -25.6, room: "corridor", patrol: true },
    { id: "cor_s",    x:  28.0, z: -17.0, room: "corridor", patrol: true },
    { id: "cor_e",    x:  35.5, z: -20.5, room: "corridor", patrol: true },
    { id: "cor_ne",   x:  36.2, z: -26.5, room: "corridor" },

    // Room 3: elec (with north baffle + east amp relay point B!)
    { id: "elec_n",   x: -28.0, z:  -7.2, room: "elec", patrol: true },
    { id: "elec_ne",  x: -19.6, z:  -7.0, room: "elec", patrol: true },
    { id: "elec_s",   x: -28.0, z:   4.2, room: "elec", patrol: true },
    { id: "elec_e",   x: -20.5, z:  -0.5, room: "elec", patrol: true },
    { id: "elec_w",   x: -35.8, z:  -0.5, room: "elec", patrol: true },
    { id: "elec_sw",  x: -36.2, z:   5.2, room: "elec" },

    // Room 4: hall (routes cleanly around West/East marble colonnade wings + central statue!)
    { id: "hall_n",   x:   0.0, z:  -6.2, room: "hall", patrol: true },
    { id: "hall_s",   x:   0.0, z:   5.4, room: "hall", patrol: true },
    { id: "hall_nw",  x: -11.4, z:  -6.2, room: "hall", patrol: true },
    { id: "hall_sw",  x: -11.4, z:   5.2, room: "hall", patrol: true },
    { id: "hall_w",   x: -11.8, z:  -0.5, room: "hall", patrol: true },
    { id: "hall_ne",  x:  11.4, z:  -6.2, room: "hall", patrol: true },
    { id: "hall_se",  x:  11.0, z:   5.2, room: "hall", patrol: true },
    { id: "hall_e",   x:  11.8, z:  -0.5, room: "hall", patrol: true },
    { id: "hall_iw",  x:  -5.0, z:  -0.5, room: "hall" },
    { id: "hall_ie",  x:   5.0, z:  -0.5, room: "hall" },

    // Room 5: classroom
    { id: "cls_w",    x:  21.0, z:  -0.5, room: "classroom", patrol: true },
    { id: "cls_c",    x:  28.0, z:  -0.5, room: "classroom", patrol: true },
    { id: "cls_n",    x:  28.0, z:  -7.2, room: "classroom", patrol: true },
    { id: "cls_s",    x:  28.0, z:   5.2, room: "classroom", patrol: true },
    { id: "cls_se",   x:  36.0, z:   5.5, room: "classroom" },

    // Room 6: auditorium (routes around backstage velvet curtain divider!)
    { id: "aud_n",    x: -28.0, z:  12.0, room: "auditorium", patrol: true },
    { id: "aud_nw",   x: -33.6, z:  12.4, room: "auditorium" },
    { id: "aud_c",    x: -28.0, z:  19.8, room: "auditorium", patrol: true },
    { id: "aud_e",    x: -20.5, z:  19.0, room: "auditorium", patrol: true },
    { id: "aud_w",    x: -33.6, z:  19.0, room: "auditorium", patrol: true },
    { id: "aud_sw",   x: -34.2, z:  23.8, room: "auditorium" },

    // Room 7: playground (routes around sports kiosk & scoreboard pavilion!)
    { id: "play_n",   x:   0.0, z:  13.5, room: "playground", patrol: true },
    { id: "play_c",   x:   0.0, z:  19.0, room: "playground", patrol: true },
    { id: "play_w",   x:  -9.8, z:  19.0, room: "playground", patrol: true },
    { id: "play_e",   x:   9.8, z:  19.0, room: "playground", patrol: true },
    { id: "play_s",   x:   0.0, z:  25.2, room: "playground", patrol: true },
    { id: "play_sw",  x: -10.8, z:  25.2, room: "playground" },

    // Room 8: cafeteria
    { id: "cafe_w",   x:  19.0, z:  19.0, room: "cafeteria", patrol: true },
    { id: "cafe_nw",  x:  19.5, z:  13.5, room: "cafeteria", patrol: true },
    { id: "cafe_n",   x:  28.0, z:  13.5, room: "cafeteria", patrol: true },
    { id: "cafe_ne",  x:  35.6, z:  15.2, room: "cafeteria" },
    { id: "cafe_sw",  x:  19.5, z:  24.8, room: "cafeteria", patrol: true },
    { id: "cafe_s",   x:  28.0, z:  25.6, room: "cafeteria", patrol: true },
    { id: "cafe_se",  x:  36.5, z:  25.2, room: "cafeteria" }
  ];

  var NAV_EDGE_PAIRS = [
    // prep
    ["prep_c", "d_prep_music"], ["prep_c", "d_prep_elec"], ["prep_c", "prep_w"],
    ["prep_w", "prep_sw"], ["prep_w", "prep_nw"], ["prep_c", "prep_sw"],
    // music
    ["d_prep_music", "music_w"], ["d_music_cor", "music_e"], ["d_music_hall", "music_s"],
    ["music_w", "music_sw"], ["music_sw", "music_s"], ["music_s", "music_se"], ["music_se", "music_e"],
    ["music_w", "music_nw"], ["music_nw", "music_n"], ["music_n", "music_ne"], ["music_ne", "music_e"],
    ["music_w", "music_s"], ["music_e", "music_s"], ["music_w", "music_n"], ["music_e", "music_n"],
    // corridor (dual split lanes!)
    ["d_music_cor", "cor_w"], ["cor_w", "cor_n"], ["cor_w", "cor_s"],
    ["cor_n", "cor_e"], ["cor_s", "cor_e"], ["cor_s", "d_cor_class"], ["cor_e", "cor_ne"],
    // elec (with north baffle & east amp relay!)
    ["d_prep_elec", "elec_n"], ["d_elec_aud", "elec_s"], ["d_elec_hall", "elec_e"],
    ["elec_n", "elec_w"], ["elec_w", "elec_s"], ["elec_s", "elec_e"], ["elec_e", "elec_ne"],
    ["elec_w", "elec_sw"], ["elec_s", "elec_sw"],
    // hall (ring around colonnade wings & central statue!)
    ["d_music_hall", "hall_n"], ["d_hall_play", "hall_s"], ["d_elec_hall", "hall_w"], ["d_hall_class", "hall_e"],
    ["hall_n", "hall_nw"], ["hall_nw", "hall_w"], ["hall_w", "hall_sw"], ["hall_sw", "hall_s"],
    ["hall_n", "hall_ne"], ["hall_ne", "hall_e"], ["hall_e", "hall_se"], ["hall_se", "hall_s"],
    ["hall_n", "hall_iw"], ["hall_s", "hall_iw"], ["hall_n", "hall_ie"], ["hall_s", "hall_ie"],
    // classroom
    ["d_hall_class", "cls_w"], ["cls_w", "cls_c"], ["d_cor_class", "cls_n"], ["d_class_cafe", "cls_s"],
    ["cls_n", "cls_c"], ["cls_c", "cls_s"], ["cls_w", "cls_n"], ["cls_w", "cls_s"], ["cls_s", "cls_se"],
    // auditorium (routes around velvet backstage divider!)
    ["d_elec_aud", "aud_n"], ["aud_n", "aud_nw"], ["aud_nw", "aud_w"], ["aud_n", "aud_c"],
    ["aud_c", "aud_e"], ["aud_e", "d_aud_play"], ["aud_c", "aud_w"], ["aud_w", "aud_sw"], ["aud_c", "aud_sw"],
    // playground (routes around sports kiosk & scoreboard!)
    ["d_hall_play", "play_n"], ["d_aud_play", "play_w"], ["d_play_cafe", "play_e"],
    ["play_n", "play_c"], ["play_w", "play_c"], ["play_e", "play_c"], ["play_s", "play_c"],
    ["play_n", "play_w"], ["play_w", "play_sw"], ["play_sw", "play_s"], ["play_s", "play_e"],
    // cafeteria
    ["d_play_cafe", "cafe_w"], ["cafe_w", "cafe_nw"], ["cafe_nw", "cafe_n"],
    ["d_class_cafe", "cafe_n"], ["cafe_n", "cafe_ne"], ["cafe_w", "cafe_sw"],
    ["cafe_sw", "cafe_s"], ["cafe_s", "cafe_se"], ["cafe_ne", "cafe_se"]
  ];

  var NAV_ID_TO_IDX = {};
  var NAV_ADJ = [];
  var ROOM_PATROL_NODES = {};

  function buildNavGraph() {
    NAV_ID_TO_IDX = {};
    NAV_ADJ = [];
    ROOM_PATROL_NODES = {};
    for (var i = 0; i < NAV_NODES.length; i++) {
      var n = NAV_NODES[i];
      NAV_ID_TO_IDX[n.id] = i;
      NAV_ADJ.push([]);
      if (n.patrol && n.room) {
        if (!ROOM_PATROL_NODES[n.room]) ROOM_PATROL_NODES[n.room] = [];
        ROOM_PATROL_NODES[n.room].push(i);
      }
    }
    for (var e = 0; e < NAV_EDGE_PAIRS.length; e++) {
      var ia = NAV_ID_TO_IDX[NAV_EDGE_PAIRS[e][0]];
      var ib = NAV_ID_TO_IDX[NAV_EDGE_PAIRS[e][1]];
      if (ia === undefined || ib === undefined) continue;
      var na = NAV_NODES[ia], nb = NAV_NODES[ib];
      if (!hasClearLine(na.x, na.z, nb.x, nb.z, true)) continue;
      var w = Math.sqrt((na.x - nb.x) * (na.x - nb.x) + (na.z - nb.z) * (na.z - nb.z));
      NAV_ADJ[ia].push({ to: ib, cost: w });
      NAV_ADJ[ib].push({ to: ia, cost: w });
    }
  }
  buildNavGraph();

  function isNavNodeDoorLocked(node) {
    if (!node || !node.doorZone) return false;
    if (!state.sabotage || state.sabotage.doorUntil <= Date.now()) return false;
    var z = state.sabotage.doorZone || "center";
    return z === "all" || node.doorZone === z;
  }

  function nearestNavNodeIdx(x, z, ignoreDoors) {
    var bestVis = -1, bestVisD = 1e9;
    var bestAny = 0, bestAnyD = 1e9;
    for (var i = 0; i < NAV_NODES.length; i++) {
      var n = NAV_NODES[i];
      if (!ignoreDoors && isNavNodeDoorLocked(n)) continue;
      var d2 = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d2 < bestAnyD) { bestAnyD = d2; bestAny = i; }
      if (d2 < bestVisD && hasClearLine(x, z, n.x, n.z, ignoreDoors)) {
        bestVisD = d2; bestVis = i;
      }
    }
    return bestVis >= 0 ? bestVis : bestAny;
  }

  function computeNavPath(sx, sz, gx, gz) {
    var goal = resolveWalkablePoint(gx, gz, false);
    if (hasClearLine(sx, sz, goal.x, goal.z, false)) {
      return [{ x: goal.x, z: goal.z }];
    }
    var startIdx = nearestNavNodeIdx(sx, sz, false);
    var endIdx = nearestNavNodeIdx(goal.x, goal.z, false);
    var nCount = NAV_NODES.length;
    var gScore = [], fScore = [], cameFrom = [], closed = [], open = [];
    for (var i = 0; i < nCount; i++) {
      gScore.push(1e9);
      fScore.push(1e9);
      cameFrom.push(-1);
      closed.push(false);
    }
    gScore[startIdx] = 0;
    var h0 = Math.sqrt(
      (NAV_NODES[startIdx].x - NAV_NODES[endIdx].x) * (NAV_NODES[startIdx].x - NAV_NODES[endIdx].x) +
      (NAV_NODES[startIdx].z - NAV_NODES[endIdx].z) * (NAV_NODES[startIdx].z - NAV_NODES[endIdx].z)
    );
    fScore[startIdx] = h0;
    open.push(startIdx);

    var found = false;
    while (open.length > 0) {
      var bestPos = 0;
      for (var oi = 1; oi < open.length; oi++) {
        if (fScore[open[oi]] < fScore[open[bestPos]]) bestPos = oi;
      }
      var cur = open[bestPos];
      open.splice(bestPos, 1);
      if (cur === endIdx) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = true;

      var edges = NAV_ADJ[cur];
      for (var ei = 0; ei < edges.length; ei++) {
        var nb = edges[ei].to;
        if (closed[nb]) continue;
        if (isNavNodeDoorLocked(NAV_NODES[nb])) continue;
        var tentG = gScore[cur] + edges[ei].cost;
        if (tentG < gScore[nb]) {
          cameFrom[nb] = cur;
          gScore[nb] = tentG;
          var hn = Math.sqrt(
            (NAV_NODES[nb].x - NAV_NODES[endIdx].x) * (NAV_NODES[nb].x - NAV_NODES[endIdx].x) +
            (NAV_NODES[nb].z - NAV_NODES[endIdx].z) * (NAV_NODES[nb].z - NAV_NODES[endIdx].z)
          );
          fScore[nb] = tentG + hn;
          if (open.indexOf(nb) === -1) open.push(nb);
        }
      }
    }

    var path = [];
    if (found) {
      var rev = [];
      var curN = endIdx;
      while (curN !== -1) {
        rev.push(curN);
        curN = cameFrom[curN];
      }
      for (var ri = rev.length - 1; ri >= 0; ri--) {
        var node = NAV_NODES[rev[ri]];
        path.push({ x: node.x, z: node.z });
      }
    } else {
      var fb = NAV_NODES[startIdx];
      path.push({ x: fb.x, z: fb.z });
    }
    path.push({ x: goal.x, z: goal.z });

    // Prune redundant first waypoint if second waypoint is already directly visible
    if (path.length >= 2 && hasClearLine(sx, sz, path[1].x, path[1].z, false)) {
      path.shift();
    }
    return path;
  }

  function segmentHitsAABB(ax, az, bx, bz, b) {
    var t0 = 0, t1 = 1;
    var dx = bx - ax, dz = bz - az;
    var p = [-dx, dx, -dz, dz];
    var q = [ax - b.x1, b.x2 - ax, az - b.z1, b.z2 - az];
    for (var i = 0; i < 4; i++) {
      if (Math.abs(p[i]) < 1e-6) {
        if (q[i] < 0) return false;
      } else {
        var t = q[i] / p[i];
        if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else          { if (t < t0) return false; if (t < t1) t1 = t; }
      }
    }
    return t0 < t1;
  }

  function canSeePoint(me, tx, tz) {
    if (!me) return true;
    if (!me.alive || state.phase !== "playing") return true;
    var roleObj = ROLES[me.role] || ROLES.crew_member;
    var radius = 14.5;
    if (roleObj.faction === "bad") {
      radius = 17.0;
    } else if (state.sabotage.type === "lights") {
      radius = 4.6;
    } else if (me.role === "detective_yui") {
      radius = 17.0;
    }
    var dx = tx - me.x, dz = tz - me.z;
    if (dx * dx + dz * dz > radius * radius) return false;
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (w.sight && segmentHitsAABB(me.x, me.z, tx, tz, w)) return false;
    }
    return true;
  }

  // ── 6. Authoritative Game Rules & Accurate Task Progress Accounting ────────
  function assignRolesForCount(pids) {
    var n = pids.length;
    var pool = [];
    if (n <= 4) {
      pool = ["duck_sawako", "sheriff_mio", "dodo_ui", "crew_member"];
    } else if (n === 5) {
      pool = ["duck_sawako", "sheriff_mio", "dodo_ui", "tea_mugi", "crew_member"];
    } else if (n === 6) {
      pool = ["duck_sawako", "sheriff_mio", "canadian_nodoka", "dodo_ui", "detective_yui", "tea_mugi"];
    } else if (n === 7) {
      pool = ["duck_sawako", "duck_morph", "sheriff_mio", "canadian_nodoka", "dodo_ui", "detective_yui", "tea_mugi"];
    } else {
      pool = ["duck_sawako", "duck_morph", "sheriff_mio", "canadian_nodoka", "dodo_ui", "pelican_cosplay", "detective_yui", "tea_mugi"];
      while (pool.length < n) pool.push("crew_member");
    }
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool;
  }

  function makeShuffledTaskIndices(count) {
    var arr = [];
    for (var i = 0; i < TASKS.length; i++) arr.push(i);
    for (var a = arr.length - 1; a > 0; a--) {
      var b = Math.floor(Math.random() * (a + 1));
      var t = arr[a]; arr[a] = arr[b]; arr[b] = t;
    }
    return arr.slice(0, Math.min(count, arr.length));
  }

  function startNewMatch() {
    ensureMyPlayer();
    recomputeHost();
    if (!isHost()) {
      sendWs("gd_action", { sub: "start_game" });
      return;
    }
    for (var k in state.players) {
      if (state.players[k].isBot) delete state.players[k];
    }
    var usedChars = {};
    var humanCount = 0;
    for (var hk in state.players) {
      usedChars[state.players[hk].charKey] = true;
      humanCount++;
    }
    var targetTotal = Math.max(humanCount, state.botFillTarget);
    if (targetTotal < 4) targetTotal = 5;
    for (var ci = 0; ci < CHAR_CATALOG.length && Object.keys(state.players).length < targetTotal; ci++) {
      var c = CHAR_CATALOG[ci];
      if (!usedChars[c.key]) {
        var bid = "bot_" + c.key;
        state.players[bid] = {
          id: bid, name: c.name + "(AI)", charKey: c.key,
          x: 0, z: -16.5, vx: 0, vz: 0, dir: 1, anim: 0,
          alive: true, isBot: true, role: "crew_member",
          disguise: "", cosplayed: false, shield: false, actedBad: false,
          tasksDoneCount: 0, bubble: "", bubbleUntil: 0,
          botGoalX: 0, botGoalZ: -16, botWait: 2.0, botAtTask: false
        };
        usedChars[c.key] = true;
      }
    }

    var allIds = Object.keys(state.players);
    var roles = assignRolesForCount(allIds);
    var goodCount = 0;
    var goodBotOrder = 0;
    state.aiEvents = [];
    for (var idx = 0; idx < allIds.length; idx++) {
      var p = state.players[allIds[idx]];
      var angle = (idx / allIds.length) * Math.PI * 2 + 0.35;
      var spPt = resolveWalkablePoint(Math.cos(angle) * 5.2, -20.7 + Math.sin(angle) * 4.2, true);
      p.x = spPt.x;
      p.z = spPt.z;
      p.tx = p.x; p.tz = p.z;
      p.vx = 0; p.vz = 0;
      p.alive = true;
      p.role = roles[idx];
      p.disguise = "";
      p.cosplayed = false;
      p.actedBad = false;
      p.tasksDoneCount = 0;
      p.shield = (p.role === "tea_mugi");
      var fac = (ROLES[p.role] || ROLES.crew_member).faction;
      if (fac === "good") goodCount++;

      if (p.isBot) {
        initBotAI(p, fac, goodBotOrder);
        if (fac === "good") goodBotOrder++;
      }
    }

    state.bodies = [];
    state.taskDone = 0;
    state.completedTaskKeys = {};
    // Exact quota: every good player contributes TASKS_PER_GOOD (5) tasks -> smooth +5% per task in 6P!
    state.taskTotal = Math.max(TASKS_PER_GOOD * 2, goodCount * TASKS_PER_GOOD);
    state.sabotage = { type: "", timer: 0, doorUntil: 0, doorZone: "", doorCd: 12, cd: 20, ampA: false, ampB: false };
    state.meeting = null;
    state.winner = null;
    state.ventEffects = {};
    state.matchCounter = (state.matchCounter || 0) + 1;
    state.matchSeed = ((Date.now() ^ (state.matchCounter * 2654435761)) >>> 0) % 1000000;
    state.matchGraceUntil = Date.now() + 15000;
    state.phase = "playing";
    setupLocalRoundRole();
    broadcastRoomSync();
    sendWs("gd_fx", { voiceChar: state.myChar, voiceEv: "start", banner: "🎸 樱高推理正式开局！请查看你的秘密身份！" });
    playVoice(state.myChar, "start");
    syncViewportSize(true);
  }

  function setupLocalRoundRole() {
    var me = state.players[state.myId];
    if (!me) return;
    state.killCd = 16;
    state.skillCd = 12;
    state.ventCd = 0;
    state.emergencyLeft = 1;
    state.ventIdx = -1;
    renderVentNavBar();
    state.sampledChar = "";
    state.morphTimer = 0;
    var idxs = makeShuffledTaskIndices(TASKS_PER_GOOD);
    state.myTasks = [];
    for (var k = 0; k < idxs.length; k++) {
      var tk = TASKS[idxs[k]];
      state.myTasks.push({
        id: tk.id, name: tk.name, room: tk.room,
        x: tk.x, z: tk.z, kind: tk.kind, icon: tk.icon, done: false
      });
    }
    document.getElementById("lobby-overlay").style.display = "none";
    document.getElementById("end-overlay").style.display = "none";
    document.getElementById("meeting-overlay").style.display = "none";
    showRoleRevealModal();
  }

  function checkVictoryConditions() {
    if (!isHost() || state.phase === "ended") return;
    if (state.matchGraceUntil && Date.now() < state.matchGraceUntil) return;
    if (state.taskTotal > 0 && state.taskDone >= state.taskTotal) {
      declareWinner("good", "🎉 轻音部好人阵营胜利！", "全员齐心完成了所有樱丘社团任务，学园祭演出圆满成功！");
      return;
    }
    var goodAlive = 0, badAlive = 0, otherAlive = 0, unCosplayedOthers = 0;
    var pelicanAlive = null;
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.alive) continue;
      var fac = (ROLES[p.role] || ROLES.crew_member).faction;
      if (fac === "good") goodAlive++;
      else if (fac === "bad") badAlive++;
      else otherAlive++;
      if (p.role === "pelican_cosplay") pelicanAlive = p;
    }
    if (pelicanAlive) {
      for (var pid2 in state.players) {
        var p2 = state.players[pid2];
        if (p2.alive && p2.id !== pelicanAlive.id && !p2.cosplayed) unCosplayedOthers++;
      }
      if (unCosplayedOthers === 0 && (goodAlive + badAlive + otherAlive) >= 2) {
        declareWinner("neutral", "🐢 玩偶换装师独自获胜！", pelicanAlive.name + " 把所有幸存部员都套上了巨型吨酱玩偶服！");
        return;
      }
    }
    if (badAlive === 0) {
      declareWinner("good", "🎉 轻音部好人阵营胜利！", "所有潜伏的捣蛋鬼均已被揪出，音乐室恢复了和平下午茶！");
      return;
    }
    if (badAlive >= (goodAlive + otherAlive)) {
      declareWinner("bad", "😈 捣蛋鬼阵营获胜！", "佐和子老师的狂野重金属军团彻底占领了轻音部活动室！");
    }
  }

  function declareWinner(faction, title, detail) {
    state.phase = "ended";
    state.meeting = null;
    state.ventIdx = -1;
    renderVentNavBar();
    state.winner = { faction: faction, title: title, detail: detail };
    closeModal();
    broadcastRoomSync();
    renderEndOverlay();
    playVoice(state.myChar, faction === "good" ? "win" : "alert");
  }

  function processAuthoritativeAction(actorId, msg) {
    if (state.phase !== "playing" && state.phase !== "meeting" && msg.sub !== "start_game") return;
    var actor = state.players[actorId];
    if (msg.sub === "start_game") {
      startNewMatch();
      return;
    }
    if (!actor) return;

    if (msg.sub === "task_done" && state.phase === "playing") {
      // Only good-faction players advance the club task bar; strictly deduplicate by actor + taskId!
      var actorFac = (ROLES[actor.role] || ROLES.crew_member).faction;
      if (actorFac !== "good") return;
      var tid = String(msg.taskId || "");
      if (!tid) return;
      var tKey = actorId + ":" + tid;
      if (state.completedTaskKeys[tKey]) return;
      if ((actor.tasksDoneCount || 0) >= TASKS_PER_GOOD) return;

      state.completedTaskKeys[tKey] = true;
      actor.tasksDoneCount = (actor.tasksDoneCount || 0) + 1;
      state.taskDone = Math.min(state.taskTotal, state.taskDone + 1);
      recordAiEvent("task_done", actor.name, "完成任务 " + tid + " (" + state.taskDone + "/" + state.taskTotal + ")");
      checkVictoryConditions();
      broadcastRoomSync();
      return;
    }

    if (msg.sub === "kill" && state.phase === "playing" && actor.alive) {
      var target = state.players[msg.targetId];
      if (!target || !target.alive || target.id === actor.id) return;
      var dx = target.x - actor.x, dz = target.z - actor.z;
      if (dx * dx + dz * dz > 18.0) return;

      actor.actedBad = true;
      if (msg.isSheriff && actor.role === "sheriff_mio") {
        var tfac = (ROLES[target.role] || ROLES.crew_member).faction;
        if (tfac === "good") {
          actor.alive = false;
          state.bodies.push({ id: "b_" + Date.now() + "_" + Math.floor(Math.random() * 999), victimId: actor.id, name: actor.name, charKey: actor.charKey, x: actor.x, z: actor.z });
          recordAiEvent("sheriff_misfire", actor.name, "误伤好人 " + target.name + " 引咎倒地");
          sendWs("gd_fx", { voiceChar: "mio", voiceEv: "alert", banner: "💥 警长误伤好人部员，引咎倒地！" });
        } else {
          target.alive = false;
          state.bodies.push({ id: "b_" + Date.now() + "_" + Math.floor(Math.random() * 999), victimId: target.id, name: target.name, charKey: target.charKey, x: target.x, z: target.z });
          recordAiEvent("sheriff_kill", actor.name, "正义执剑淘汰 " + target.name);
        }
        checkVictoryConditions();
        broadcastRoomSync();
        return;
      }

      if (target.shield) {
        target.shield = false;
        recordAiEvent("shield_block", target.name, "红茶护盾挡下 " + actor.name + " 的偷袭");
        if (target.isBot && target.ai) {
          var seenAttackerId = resolveDisguiseOwnerId(actor);
          target.ai.suspicion[seenAttackerId] = (target.ai.suspicion[seenAttackerId] || 0) + 100;
          target.ai.witnessedKill = {
            killerId: seenAttackerId,
            killerName: (state.players[seenAttackerId] ? state.players[seenAttackerId].name : actor.name),
            victimName: target.name,
            roomName: getRoomNameAt(target.x, target.z),
            isSelfShield: true
          };
          startBotFlee(target, actor.x, actor.z);
        }
        sendWs("gd_fx", { voiceChar: "mugi", voiceEv: "tea", banner: "🍵 红茶护盾抵挡了一次偷袭！" });
        broadcastRoomSync();
        return;
      }

      var kPt = resolveWalkablePoint(target.x, target.z, false);
      actor.x = kPt.x; actor.z = kPt.z;
      target.alive = false;
      var bodyObj = { id: "b_" + Date.now() + "_" + Math.floor(Math.random() * 999), victimId: target.id, name: target.name, charKey: target.charKey, x: target.x, z: target.z };
      state.bodies.push(bodyObj);
      recordAiEvent("kill", actor.name, "在【" + getRoomNameAt(target.x, target.z) + "】偷袭淘汰 " + target.name);
      onKillWitnessCheck(actor, target, bodyObj);
      checkVictoryConditions();
      broadcastRoomSync();

      if (target.role === "canadian_nodoka" && state.phase === "playing") {
        setTimeout(function () {
          if (state.phase === "playing" && actor.alive) {
            triggerMeeting(actor.name + " (加拿大鹅被动触发!)", "发现了 " + target.name + " 倒在地上！", actor.id);
          }
        }, 1100);
      }
      return;
    }

    if (msg.sub === "cosplay" && state.phase === "playing" && actor.alive && actor.role === "pelican_cosplay") {
      var ct = state.players[msg.targetId];
      if (ct && ct.alive && !ct.cosplayed) {
        ct.cosplayed = true;
        actor.actedBad = true;
        recordAiEvent("cosplay", actor.name, "给 " + ct.name + " 套上巨型吨酱玩偶服");
        checkVictoryConditions();
        broadcastRoomSync();
      }
      return;
    }

    if (msg.sub === "sabotage" && state.phase === "playing") {
      if (msg.sabType === "doors") {
        var zKey = msg.doorZone || "center";
        if (zKey !== "north" && zKey !== "center" && zKey !== "south" && zKey !== "all") zKey = "center";
        var zNames = { north: "北翼音乐室隔断门", center: "中庭铜像大厅隔断门", south: "南翼礼堂/食堂隔断门", all: "全校通道隔断门" };
        state.sabotage.doorZone = zKey;
        state.sabotage.doorUntil = Date.now() + 14000;
        state.sabotage.doorCd = 24;
        recordAiEvent("sabotage", actor.name, "发动区域反锁（" + zNames[zKey] + " 14s）");
        sendWs("gd_fx", { voiceChar: "sawako", voiceEv: "alert", banner: "🚪 " + zNames[zKey] + "已被反锁 14 秒！" });
        onSabotageStarted("doors");
      } else if (msg.sabType === "lights" && !state.sabotage.type) {
        state.sabotage.cd = 32;
        state.sabotage.type = "lights";
        recordAiEvent("sabotage", actor.name, "发动全校拉闸断电");
        sendWs("gd_fx", { voiceChar: "mio", voiceEv: "alert", banner: "💡 全校拉闸断电！视野骤降，快去配电室合闸！" });
        onSabotageStarted("lights");
      } else if (msg.sabType === "meltdown" && !state.sabotage.type) {
        state.sabotage.cd = 36;
        state.sabotage.type = "meltdown";
        state.sabotage.timer = 45;
        state.sabotage.ampA = false;
        state.sabotage.ampB = false;
        recordAiEvent("sabotage", actor.name, "发动大讲堂双点音响暴走");
        sendWs("gd_fx", { voiceChar: "ritsu", voiceEv: "alert", banner: "🚨 音响暴走 45s！需解除【大讲堂舞台】+【配电室功放闸】双节点！" });
        onSabotageStarted("meltdown");
      }
      broadcastRoomSync();
      return;
    }

    if (msg.sub === "fix_sabotage" && state.phase === "playing") {
      var fixedType = state.sabotage.type || "sabotage";
      if (fixedType === "meltdown") {
        var nodeKey = msg.node || "A";
        if (nodeKey === "B") state.sabotage.ampB = true;
        else state.sabotage.ampA = true;
        if (state.sabotage.ampA && state.sabotage.ampB) {
          state.sabotage.type = "";
          state.sabotage.timer = 0;
          state.sabotage.ampA = false;
          state.sabotage.ampB = false;
          recordAiEvent("fix_sabotage", actor.name, "完成最后节点解除双点音响暴走");
          sendWs("gd_fx", { voiceChar: "yui", voiceEv: "task", banner: "✅ " + actor.name + " 彻底关闭了暴走音响双节点！" });
        } else {
          var remLabel = state.sabotage.ampA ? "【配电室东侧功放稳压闸】" : "【大讲堂舞台主调音台】";
          recordAiEvent("fix_sabotage", actor.name, "解除音响节点" + nodeKey + "，剩余" + remLabel);
          sendWs("gd_fx", { voiceChar: "yui", voiceEv: "task", banner: "⚡ 已解除 1/2 节点！还需关闭" + remLabel + "！" });
        }
        broadcastRoomSync();
        return;
      }
      state.sabotage.type = "";
      state.sabotage.timer = 0;
      recordAiEvent("fix_sabotage", actor.name, "修复了破坏 (" + fixedType + ")");
      sendWs("gd_fx", { voiceChar: "yui", voiceEv: "task", banner: "✅ " + actor.name + " 解除了校园破坏危机！" });
      broadcastRoomSync();
      return;
    }

    if (msg.sub === "vent_fx" && state.phase === "playing" && actor.alive) {
      var vIdx = typeof msg.ventIdx === "number" ? msg.ventIdx : -1;
      if (vIdx >= 0 && vIdx < VENTS.length) {
        state.ventEffects[vIdx] = Date.now() + 900;
        actor.inVent = !!msg.inVent;
        sendWs("gd_vent_fx", { ventIdx: vIdx, inVent: !!msg.inVent });
        onVentWitnessCheck(actor, vIdx, msg.kind || "use");
      }
      return;
    }

    if (msg.sub === "report" && state.phase === "playing" && actor.alive) {
      recordAiEvent("report", actor.name, msg.reason || "紧急茶会报警");
      triggerMeeting(actor.name, msg.reason || "在音乐室敲响了紧急茶会警铃！", actor.id);
      return;
    }

    if (msg.sub === "vote" && state.phase === "meeting" && state.meeting && actor.alive) {
      var vt = msg.targetId || "skip";
      state.meeting.votes[actorId] = vt;
      var vtName = (vt === "skip") ? "弃票(Skip)" : (state.players[vt] ? state.players[vt].name : vt);
      recordAiEvent("meeting_vote", actor.name, "投票给 " + vtName);
      checkMeetingVotesComplete();
      broadcastRoomSync();
    }
  }

  function triggerMeeting(callerName, reasonText, callerId) {
    state.phase = "meeting";
    state.bodies = [];
    state.ventIdx = -1;
    renderVentNavBar();
    if (state.sabotage.type === "meltdown") {
      state.sabotage.type = "";
      state.sabotage.timer = 0;
    }
    state.meeting = {
      caller: callerName,
      callerId: callerId || "",
      reason: reasonText,
      startedAt: Date.now(),
      endTs: Date.now() + 45000,
      votes: {},
      chat: [],
      tallied: false,
      resultText: ""
    };
    var ids = Object.keys(state.players);
    for (var i = 0; i < ids.length; i++) {
      var p = state.players[ids[i]];
      var ang = (i / ids.length) * Math.PI * 2 + 0.35;
      var mPt = resolveWalkablePoint(Math.cos(ang) * 5.2, -20.7 + Math.sin(ang) * 4.2, true);
      p.x = mPt.x;
      p.z = mPt.z;
      p.tx = p.x; p.tz = p.z;
      p.vx = 0; p.vz = 0;
      p.disguise = "";
      p.inVent = false;
    }
    prepareBotsForMeeting(callerId || "", reasonText);
    closeModal();
    broadcastRoomSync();
    renderMeetingOverlay();
    playVoice(state.myChar, "meeting");
  }

  function checkMeetingVotesComplete() {
    if (!isHost() || !state.meeting || state.meeting.tallied) return;
    var aliveHumansAndBots = 0, votedCount = 0;
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.alive) continue;
      aliveHumansAndBots++;
      if (state.meeting.votes[pid]) votedCount++;
    }
    if (votedCount >= aliveHumansAndBots || Date.now() >= state.meeting.endTs) {
      tallyMeetingVotes();
    }
  }

  function tallyMeetingVotes() {
    if (!state.meeting || state.meeting.tallied) return;
    state.meeting.tallied = true;
    var counts = { skip: 0 };
    for (var voter in state.meeting.votes) {
      var tv = state.meeting.votes[voter] || "skip";
      counts[tv] = (counts[tv] || 0) + 1;
    }
    var bestId = "skip", bestCnt = counts.skip || 0, tie = false;
    for (var cand in counts) {
      if (cand === "skip") continue;
      if (counts[cand] > bestCnt) {
        bestCnt = counts[cand]; bestId = cand; tie = false;
      } else if (counts[cand] === bestCnt && bestCnt > 0) {
        tie = true;
      }
    }
    if (bestId === "skip" || tie || !state.players[bestId]) {
      state.meeting.resultText = "⚖️ 票数平局或多数弃票，本次茶会无人被请出社团！";
    } else {
      var ejected = state.players[bestId];
      ejected.alive = false;
      var rInfo = ROLES[ejected.role] || ROLES.crew_member;
      state.meeting.resultText = "🗳️ " + ejected.name + " 被投票请出了活动室！【真实身份：" + rInfo.badge + "】";
      if (ejected.role === "dodo_ui") {
        broadcastRoomSync();
        setTimeout(function () {
          declareWinner("neutral", "🐤 呆呆鸟·平泽忧独自获胜！", ejected.name + " 成功骗取大家将自己投出局，触发呆呆鸟逆转独赢！");
        }, 2800);
        return;
      }
    }
    recordAiEvent("meeting_result", "茶会审判", state.meeting.resultText);
    broadcastRoomSync();
    setTimeout(function () {
      if (state.phase !== "meeting") return;
      for (var pid in state.players) state.players[pid].actedBad = false;
      checkVictoryConditions();
      if (state.phase !== "ended") {
        state.phase = "playing";
        state.meeting = null;
        state.killCd = 18;
        resetBotsAfterMeeting();
        broadcastRoomSync();
      }
    }, 3600);
  }

  function broadcastRoomSync() {
    var prevPhase = state.phase;
    var pList = [];
    for (var pid in state.players) {
      var p = state.players[pid];
      pList.push({
        id: p.id, name: p.name, charKey: p.charKey,
        x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100,
        alive: p.alive, isBot: p.isBot, role: p.role,
        disguise: p.disguise, cosplayed: p.cosplayed, shield: p.shield,
        inVent: !!p.inVent
      });
    }
    sendWs("gd_room_sync", {
      hostId: state.hostId,
      phase: prevPhase,
      taskDone: state.taskDone,
      taskTotal: state.taskTotal,
      sabotage: state.sabotage,
      players: pList,
      bodies: state.bodies,
      meeting: state.meeting,
      winner: state.winner
    });
    syncUIFromState(false);
  }

  function applyRoomSync(msg) {
    var oldPhase = state.phase;
    state.hostId = msg.hostId || state.hostId;
    state.phase = msg.phase || state.phase;
    state.taskDone = msg.taskDone || 0;
    state.taskTotal = msg.taskTotal || 20;
    if (msg.sabotage) state.sabotage = msg.sabotage;
    if (msg.bodies) state.bodies = msg.bodies;
    state.meeting = msg.meeting || null;
    state.winner = msg.winner || null;

    if (msg.players) {
      var seen = {};
      for (var i = 0; i < msg.players.length; i++) {
        var sp = msg.players[i];
        seen[sp.id] = true;
        var loc = state.players[sp.id];
        if (!loc) {
          state.players[sp.id] = {
            id: sp.id, name: sp.name, charKey: sp.charKey,
            x: sp.x, z: sp.z, tx: sp.x, tz: sp.z, vx: 0, vz: 0, dir: 1, anim: 0,
            alive: sp.alive, isBot: sp.isBot, role: sp.role,
            disguise: sp.disguise || "", cosplayed: !!sp.cosplayed, shield: !!sp.shield,
            inVent: !!sp.inVent,
            tasksDoneCount: 0, bubble: "", bubbleUntil: 0, lastSeen: Date.now()
          };
        } else {
          loc.name = sp.name; loc.charKey = sp.charKey;
          loc.alive = sp.alive; loc.isBot = sp.isBot; loc.role = sp.role;
          loc.disguise = sp.disguise || ""; loc.cosplayed = !!sp.cosplayed; loc.shield = !!sp.shield;
          loc.inVent = !!sp.inVent;
          if (sp.id !== state.myId || oldPhase !== state.phase) {
            loc.tx = sp.x; loc.tz = sp.z;
            if (oldPhase !== state.phase) { loc.x = sp.x; loc.z = sp.z; }
          }
        }
      }
      for (var k in state.players) {
        if (!seen[k] && k !== state.myId) delete state.players[k];
      }
    }
    syncUIFromState(oldPhase !== "playing" && state.phase === "playing" && oldPhase === "lobby");
  }

  function syncUIFromState(justStarted) {
    if (justStarted) setupLocalRoundRole();
    if (state.phase === "lobby") {
      document.getElementById("lobby-overlay").style.display = "flex";
      document.getElementById("meeting-overlay").style.display = "none";
      document.getElementById("end-overlay").style.display = "none";
      updateLobbyUI();
    } else if (state.phase === "meeting") {
      document.getElementById("lobby-overlay").style.display = "none";
      closeModal();
      renderMeetingOverlay();
    } else if (state.phase === "ended") {
      document.getElementById("meeting-overlay").style.display = "none";
      closeModal();
      renderEndOverlay();
    } else if (state.phase === "playing") {
      document.getElementById("lobby-overlay").style.display = "none";
      document.getElementById("meeting-overlay").style.display = "none";
      document.getElementById("end-overlay").style.display = "none";
    }
  }

  // ── 7. Goose Goose Duck Autonomous AI (9-Zone A*, Stuck Recovery & Social Deduction) ─
  function recordAiEvent(type, actorName, detail) {
    if (!state.aiEvents) state.aiEvents = [];
    state.aiEvents.push({
      t: Date.now(),
      type: type,
      actor: actorName || "",
      detail: detail || ""
    });
    if (state.aiEvents.length > 160) state.aiEvents.shift();
  }

  function getRoomNameAt(x, z) {
    var rm = getRoomAt(x, z);
    return rm ? rm.name : "校舍走廊通道";
  }

  function getTaskStandPoint(tk) {
    if (!tk) return { x: 0, z: -15.5 };
    if (tk.id === "tea") return { x: -5.2, z: -20.6 };
    if (tk.id === "lyrics") return { x: -34.2, z: 23.8 };
    if (tk.id === "bread") return { x: 35.6, z: 15.2 };
    return resolveWalkablePoint(tk.x, tk.z, false);
  }

  function findPlayerByCharKey(ck) {
    for (var pid in state.players) {
      if (state.players[pid].charKey === ck) return state.players[pid];
    }
    return null;
  }

  function resolveDisguiseOwnerId(p) {
    if (!p) return "";
    if (p.disguise) {
      var owner = findPlayerByCharKey(p.disguise);
      if (owner) return owner.id;
    }
    return p.id;
  }

  function getDisplayedNameFor(p) {
    if (!p) return "神秘部员";
    if (p.disguise) {
      var owner = findPlayerByCharKey(p.disguise);
      if (owner) return owner.name;
    }
    return p.name;
  }

  function humanGoodHasPendingTasks() {
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.isBot && (ROLES[p.role] || ROLES.crew_member).faction === "good") {
        if ((p.tasksDoneCount || 0) < TASKS_PER_GOOD) return true;
      }
    }
    return false;
  }

  var GOOD_PERSONAS = ["buddy_cautious", "task_rusher", "detective_watcher", "brave_fixer"];
  var BAD_PERSONAS  = ["master_actor", "vent_assassin", "chaos_instigator"];
  var PERSONA_LABELS = {
    buddy_cautious: "谨慎抱团型",
    task_rusher: "高效任务狂",
    detective_watcher: "蹲点侦探型",
    brave_fixer: "热心修闸先锋",
    master_actor: "演技影帝型",
    vent_assassin: "暗道刺客型",
    chaos_instigator: "挑拨离间型",
    dodo_actor: "钓鱼呆呆鸟",
    pelican_hunter: "潜行换装师"
  };

  function pickBotPersona(bot, fac, goodBotOrder) {
    var seed = ((state.matchSeed || 0) + (goodBotOrder || 0) * 37 + bot.charKey.charCodeAt(0) * 19 + Math.floor(Math.random() * 997)) >>> 0;
    if (fac === "good") {
      if (bot.role === "detective_yui" && (seed % 3 !== 0)) return "detective_watcher";
      return GOOD_PERSONAS[seed % GOOD_PERSONAS.length];
    }
    if (fac === "bad") {
      return BAD_PERSONAS[seed % BAD_PERSONAS.length];
    }
    if (bot.role === "dodo_ui") return "dodo_actor";
    return "pelican_hunter";
  }

  function isBadTeammate(bot, other) {
    if (!bot || !other || bot.id === other.id) return false;
    var f1 = (ROLES[bot.role] || ROLES.crew_member).faction;
    var f2 = (ROLES[other.role] || ROLES.crew_member).faction;
    return f1 === "bad" && f2 === "bad";
  }

  function getZoneForRoomId(rmId) {
    if (rmId === "prep" || rmId === "music" || rmId === "corridor") return "north";
    if (rmId === "elec" || rmId === "hall" || rmId === "classroom") return "center";
    return "south";
  }

  function initBotAI(bot, fac, goodBotOrder) {
    var persona = pickBotPersona(bot, fac, goodBotOrder);
    bot.botTaskList = makeShuffledTaskIndices(TASKS_PER_GOOD);
    bot.botTaskPtr = 0;
    bot.botAtTask = false;
    bot.botTargetTaskId = "";
    bot.botWait = 0.4 + Math.random() * 1.3;
    if (fac === "bad") {
      // Master actor delays early kills to establish rock-solid trust!
      bot.botCd = (persona === "master_actor") ? (21 + Math.random() * 9) : (15 + Math.random() * 7);
      bot.botTaskCd = 9999;
    } else if (bot.role === "sheriff_mio") {
      bot.botCd = 18 + Math.random() * 7;
      bot.botTaskCd = 7 + goodBotOrder * 6 + Math.random() * 4;
    } else if (fac === "good") {
      bot.botCd = 30;
      bot.botTaskCd = (persona === "task_rusher" ? 5 : 8) + goodBotOrder * 6 + Math.random() * 4;
    } else {
      bot.botCd = 22;
      bot.botTaskCd = 9999;
    }

    var startRm = getRoomAt(bot.x, bot.z);
    var startRoomId = startRm ? startRm.id : "music";
    var visited = {};
    visited[startRoomId] = true;

    // Assign randomized favorite patrol rooms per match so bots never walk the same script twice!
    var favRooms = [];
    var rPool = [];
    for (var ri = 0; ri < ROOMS.length; ri++) rPool.push(ROOMS[ri].id);
    for (var s = rPool.length - 1; s > 0; s--) {
      var sw = Math.floor(Math.random() * (s + 1));
      var tm = rPool[s]; rPool[s] = rPool[sw]; rPool[sw] = tm;
    }
    favRooms = rPool.slice(0, 3);

    bot.ai = {
      persona: persona,
      personaLabel: PERSONA_LABELS[persona] || persona,
      favRooms: favRooms,
      state: "patrol",
      stateTimer: 0,
      navPath: [],
      navIdx: 0,
      goalX: bot.x,
      goalZ: bot.z,
      targetTaskIdx: -1,
      targetTaskId: "",
      targetTaskName: "",
      isFakeTask: false,
      sabFixType: "",
      sabFixNode: "A",
      stuckX: bot.x,
      stuckZ: bot.z,
      stuckTimer: 0,
      unstuckStep: 0,
      stuckRecoveries: 0,
      distTraveled: 0,
      visitedRooms: visited,
      lastRoomId: startRoomId,
      sightings: [],
      roomPairs: [], // { aId, aName, bId, bName, roomName, time }
      suspicion: {},
      trust: {},
      buddyId: "",
      buddyTime: 0,
      loiterTrack: {}, // pid -> { x, z, sec }
      alibiHistory: [{ roomName: getRoomNameAt(bot.x, bot.z), taskName: "集合开局", time: Date.now() }],
      witnessedKill: null,
      witnessedVent: null,
      reportedBody: null,
      detectedBad: null,
      detectedClean: {},
      chaseTargetId: "",
      chaseTimer: 0,
      repathTimer: 0,
      ventTargetIdx: -1,
      senseTimer: 0.25 + Math.random() * 0.35,
      sabotageCd: (persona === "chaos_instigator" ? 14 : 22) + Math.random() * 10,
      doorLockCd: 14 + Math.random() * 10,
      ventCd: (persona === "vent_assassin" ? 6 : 12) + Math.random() * 8,
      morphCd: 11 + Math.random() * 8,
      morphTimer: 0,
      cosplayCd: 15 + Math.random() * 8,
      detectCd: 9 + Math.random() * 7,
      baitCd: 10 + Math.random() * 7,
      preferTaskNext: (persona === "task_rusher" || persona === "master_actor" || Math.random() < 0.7),
      tasksSimulated: 0,
      fakeTasksDone: 0,
      killsDone: 0,
      ventsUsed: 0,
      doorsLocked: 0,
      sabotagesDone: 0,
      reportsDone: 0,
      speechesDone: 0,
      meetSpoke: false,
      meetSpeakAt: 0,
      meetVoteAt: 0,
      meetAccusedId: ""
    };

    assignNextBotObjective(bot);
  }

  function ensureBotAI(bot) {
    if (!bot.ai) {
      var fac = (ROLES[bot.role] || ROLES.crew_member).faction;
      initBotAI(bot, fac, 0);
    }
    return bot.ai;
  }

  function setBotPathTo(bot, gx, gz, keepStuck) {
    var ai = ensureBotAI(bot);
    var path = computeNavPath(bot.x, bot.z, gx, gz);
    ai.navPath = path;
    ai.navIdx = 0;
    var last = path[path.length - 1];
    ai.goalX = last.x;
    ai.goalZ = last.z;
    bot.botGoalX = last.x;
    bot.botGoalZ = last.z;
    if (!keepStuck) {
      ai.stuckX = bot.x;
      ai.stuckZ = bot.z;
      ai.stuckTimer = 0;
    }
  }

  function pickPatrolDestination(bot, awayX, awayZ) {
    var ai = ensureBotAI(bot);
    var curR = getRoomAt(bot.x, bot.z);
    var curId = curR ? curR.id : ai.lastRoomId;
    var bestRoom = ROOMS[Math.floor(Math.random() * ROOMS.length)];
    var bestScore = -1e9;
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      var sc = Math.random() * 28;
      if (r.id === curId) sc -= 36;
      if (!ai.visitedRooms[r.id]) sc += 44;
      if (ai.favRooms && ai.favRooms.indexOf(r.id) !== -1) sc += 14;
      // Detective watcher favors high-traffic junctions; vent assassin favors vent-rich blind rooms!
      if (ai.persona === "detective_watcher" && (r.id === "hall" || r.id === "corridor" || r.id === "music")) sc += 18;
      if (ai.persona === "vent_assassin" && (r.id === "elec" || r.id === "auditorium" || r.id === "prep" || r.id === "cafeteria")) sc += 16;
      if (awayX !== undefined && awayZ !== undefined) {
        var dFar = Math.sqrt((r.labelX - awayX) * (r.labelX - awayX) + (r.labelZ - awayZ) * (r.labelZ - awayZ));
        sc += dFar * 1.15;
      }
      if (sc > bestScore) { bestScore = sc; bestRoom = r; }
    }
    var pNodes = ROOM_PATROL_NODES[bestRoom.id];
    var pt;
    if (pNodes && pNodes.length > 0) {
      var pickNode = NAV_NODES[pNodes[Math.floor(Math.random() * pNodes.length)]];
      pt = resolveWalkablePoint(pickNode.x + (Math.random() - 0.5) * 2.2, pickNode.z + (Math.random() - 0.5) * 2.2, false);
    } else {
      pt = resolveWalkablePoint(bestRoom.labelX, bestRoom.labelZ, false);
    }
    setBotPathTo(bot, pt.x, pt.z);
    return bestRoom;
  }

  function startBotFlee(bot, fromX, fromZ) {
    var ai = ensureBotAI(bot);
    ai.state = "flee";
    ai.stateTimer = 8.0;
    ai.chaseTargetId = "";
    pickPatrolDestination(bot, fromX, fromZ);
  }

  function startBotPostKillEscape(bot) {
    var ai = ensureBotAI(bot);
    // Smart Impostor: Optionally seal nearby zone doors to block incoming witnesses before escaping!
    var curR = getRoomAt(bot.x, bot.z);
    var curZone = curR ? getZoneForRoomId(curR.id) : "center";
    if (ai.doorLockCd <= 0 && (state.sabotage.doorCd || 0) <= 0 && state.sabotage.doorUntil < Date.now()) {
      if (ai.persona === "vent_assassin" || Math.random() < 0.52) {
        ai.doorLockCd = 28 + Math.random() * 10;
        ai.doorsLocked++;
        processAuthoritativeAction(bot.id, { sub: "sabotage", sabType: "doors", doorZone: curZone });
      }
    }
    // Check nearest safe vent in any connected network (within 14m)
    if (ai.ventCd <= 0) {
      var bestVi = -1, bestD2 = 196.0;
      for (var vi = 0; vi < VENTS.length; vi++) {
        var vd2 = distSq(bot.x, bot.z, VENTS[vi].x, VENTS[vi].z);
        if (vd2 < bestD2) { bestD2 = vd2; bestVi = vi; }
      }
      if (bestVi >= 0) {
        // Ensure no good witness is staring right at that vent before diving in
        var ventWatched = false;
        for (var wpid in state.players) {
          var wp = state.players[wpid];
          if (!wp.alive || wpid === bot.id) continue;
          if ((ROLES[wp.role] || ROLES.crew_member).faction === "bad") continue;
          if (canSeePoint(wp, VENTS[bestVi].x, VENTS[bestVi].z)) { ventWatched = true; break; }
        }
        if (!ventWatched) {
          ai.state = "vent_escape";
          ai.ventTargetIdx = bestVi;
          ai.stateTimer = 6.5;
          var vPt = resolveWalkablePoint(VENTS[bestVi].x, VENTS[bestVi].z, false);
          setBotPathTo(bot, vPt.x, vPt.z);
          return;
        }
      }
    }
    startBotFlee(bot, bot.x, bot.z);
  }

  function assignNextBotObjective(bot) {
    var ai = ensureBotAI(bot);
    var fac = (ROLES[bot.role] || ROLES.crew_member).faction;
    ai.chaseTargetId = "";
    ai.isFakeTask = false;
    ai.targetTaskId = "";
    ai.targetTaskName = "";
    ai.sabFixType = "";
    bot.botAtTask = false;

    // Good faction prioritizes active critical sabotage (splitting smartly across Dual-Point Meltdown A/B!)
    if (fac === "good" && (state.sabotage.type === "meltdown" || state.sabotage.type === "lights")) {
      var fixPos = ELEC_FIX_POS;
      var fixNode = "A";
      if (state.sabotage.type === "meltdown") {
        if (!state.sabotage.ampA && !state.sabotage.ampB) {
          var dA = distSq(bot.x, bot.z, AMP_FIX_POS.x, AMP_FIX_POS.z);
          var dB = distSq(bot.x, bot.z, AMP_FIX_POS_B.x, AMP_FIX_POS_B.z);
          if (dB < dA * 1.15) { fixPos = AMP_FIX_POS_B; fixNode = "B"; }
          else { fixPos = AMP_FIX_POS; fixNode = "A"; }
        } else if (!state.sabotage.ampA) {
          fixPos = AMP_FIX_POS; fixNode = "A";
        } else {
          fixPos = AMP_FIX_POS_B; fixNode = "B";
        }
      }
      ai.state = "fix_sabotage";
      ai.sabFixType = state.sabotage.type;
      ai.sabFixNode = fixNode;
      setBotPathTo(bot, fixPos.x, fixPos.z);
      return;
    }

    if (fac === "good") {
      // Cautious Buddy Persona: occasionally pair up with a low-suspicion player to walk together safely!
      if (ai.persona === "buddy_cautious" && Math.random() < 0.34) {
        var bestBuddy = null, bestBD2 = 420.0;
        for (var bpid in state.players) {
          var bp = state.players[bpid];
          if (!bp.alive || bpid === bot.id || bp.inVent) continue;
          if ((ai.suspicion[bpid] || 0) >= 20) continue;
          var bd2 = distSq(bot.x, bot.z, bp.x, bp.z);
          if (bd2 > 6.0 && bd2 < bestBD2) { bestBD2 = bd2; bestBuddy = bp; }
        }
        if (bestBuddy) {
          ai.state = "buddy_follow";
          ai.buddyId = bestBuddy.id;
          ai.stateTimer = 7.5 + Math.random() * 4.0;
          setBotPathTo(bot, bestBuddy.x, bestBuddy.z);
          return;
        }
      }
      if (bot.botTaskPtr < bot.botTaskList.length && ai.preferTaskNext) {
        // Task Rusher picks nearest remaining task in their list for optimal human pathing!
        var tListIdx = bot.botTaskPtr;
        if (ai.persona === "task_rusher") {
          var bestTD2 = 1e9;
          for (var ti2 = bot.botTaskPtr; ti2 < bot.botTaskList.length; ti2++) {
            var candT = TASKS[bot.botTaskList[ti2]];
            var td2 = distSq(bot.x, bot.z, candT.x, candT.z);
            if (td2 < bestTD2) { bestTD2 = td2; tListIdx = ti2; }
          }
          if (tListIdx !== bot.botTaskPtr) {
            var swT = bot.botTaskList[bot.botTaskPtr];
            bot.botTaskList[bot.botTaskPtr] = bot.botTaskList[tListIdx];
            bot.botTaskList[tListIdx] = swT;
          }
        }
        var tIdx = bot.botTaskList[bot.botTaskPtr];
        var tk = TASKS[tIdx];
        var sp = getTaskStandPoint(tk);
        ai.state = "goto_task";
        ai.targetTaskIdx = tIdx;
        ai.targetTaskId = tk.id;
        ai.targetTaskName = tk.name;
        ai.preferTaskNext = (ai.persona === "task_rusher") ? (Math.random() < 0.78) : (Math.random() < 0.56);
        bot.botTargetTaskId = tk.id;
        setBotPathTo(bot, sp.x, sp.z);
        return;
      }
      ai.state = "patrol";
      ai.preferTaskNext = true;
      bot.botTargetTaskId = "";
      pickPatrolDestination(bot);
      return;
    }

    if (fac === "bad") {
      // Master Actor fakes tasks frequently (~65%) and occasionally shadows a good player to build trust!
      var fakeChance = (ai.persona === "master_actor") ? 0.65 : ((ai.persona === "vent_assassin") ? 0.36 : 0.45);
      if (ai.persona === "master_actor" && Math.random() < 0.28) {
        var goodCands = [];
        for (var gpid in state.players) {
          var gp = state.players[gpid];
          if (gp.alive && gpid !== bot.id && !isBadTeammate(bot, gp)) goodCands.push(gp);
        }
        if (goodCands.length > 0) {
          var gPick = goodCands[Math.floor(Math.random() * goodCands.length)];
          ai.state = "buddy_follow";
          ai.buddyId = gPick.id;
          ai.stateTimer = 6.5 + Math.random() * 3.5;
          setBotPathTo(bot, gPick.x, gPick.z);
          return;
        }
      }
      if (Math.random() < fakeChance) {
        var curRm = getRoomAt(bot.x, bot.z);
        var candTasks = [];
        for (var ti = 0; ti < TASKS.length; ti++) {
          if (!curRm || TASKS[ti].room !== curRm.name) candTasks.push(ti);
        }
        var fIdx = candTasks.length ? candTasks[Math.floor(Math.random() * candTasks.length)] : Math.floor(Math.random() * TASKS.length);
        var ftk = TASKS[fIdx];
        var fsp = getTaskStandPoint(ftk);
        ai.state = "goto_task";
        ai.isFakeTask = true;
        ai.targetTaskIdx = fIdx;
        ai.targetTaskId = ftk.id;
        ai.targetTaskName = ftk.name;
        setBotPathTo(bot, fsp.x, fsp.z);
        return;
      }
      ai.state = "patrol";
      pickPatrolDestination(bot);
      return;
    }

    // Neutral: Dodo Ui
    if (bot.role === "dodo_ui") {
      if (ai.baitCd <= 0 && Math.random() < 0.5) {
        // Move toward a random alive player or body to look shifty
        var baitPt = null;
        if (state.bodies.length > 0 && Math.random() < 0.65) {
          baitPt = { x: state.bodies[0].x, z: state.bodies[0].z };
        } else {
          var others = [];
          for (var op in state.players) {
            if (op !== bot.id && state.players[op].alive) others.push(state.players[op]);
          }
          if (others.length > 0) {
            var opPick = others[Math.floor(Math.random() * others.length)];
            baitPt = { x: opPick.x, z: opPick.z };
          }
        }
        if (baitPt) {
          ai.state = "bait";
          ai.stateTimer = 7.0;
          ai.baitCd = 14 + Math.random() * 8;
          setBotPathTo(bot, baitPt.x, baitPt.z);
          return;
        }
      }
      if (Math.random() < 0.35) {
        var dIdx = Math.floor(Math.random() * TASKS.length);
        var dtk = TASKS[dIdx];
        var dsp = getTaskStandPoint(dtk);
        ai.state = "goto_task";
        ai.isFakeTask = true;
        ai.targetTaskIdx = dIdx;
        ai.targetTaskId = dtk.id;
        ai.targetTaskName = dtk.name;
        setBotPathTo(bot, dsp.x, dsp.z);
        return;
      }
      ai.state = "patrol";
      pickPatrolDestination(bot);
      return;
    }

    // Neutral: Pelican Cosplay
    if (bot.role === "pelican_cosplay") {
      if (ai.cosplayCd <= 0) {
        var unCos = [];
        for (var cp in state.players) {
          var cpl = state.players[cp];
          if (cp !== bot.id && cpl.alive && !cpl.cosplayed) unCos.push(cpl);
        }
        if (unCos.length > 0) {
          var tgt = unCos[Math.floor(Math.random() * unCos.length)];
          ai.state = "patrol";
          setBotPathTo(bot, tgt.x, tgt.z);
          return;
        }
      }
      ai.state = "patrol";
      pickPatrolDestination(bot);
      return;
    }

    ai.state = "patrol";
    pickPatrolDestination(bot);
  }

  function onKillWitnessCheck(actor, target, bodyObj) {
    var rName = getRoomNameAt(bodyObj.x, bodyObj.z);
    var seenKillerId = resolveDisguiseOwnerId(actor);
    var seenKillerName = getDisplayedNameFor(actor);
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.isBot || !p.alive || pid === actor.id || pid === target.id) continue;
      var ai = ensureBotAI(p);
      var fac = (ROLES[p.role] || ROLES.crew_member).faction;
      if (canSeePoint(p, bodyObj.x, bodyObj.z)) {
        if (fac === "good") {
          ai.suspicion[seenKillerId] = (ai.suspicion[seenKillerId] || 0) + 100;
          ai.witnessedKill = {
            killerId: seenKillerId,
            killerName: seenKillerName,
            victimName: target.name,
            roomName: rName
          };
          ai.reportedBody = {
            victimName: target.name,
            roomName: rName,
            suspectId: seenKillerId,
            suspectName: seenKillerName
          };
          if (p.role === "sheriff_mio" && p.botCd <= 0 && Date.now() > state.matchGraceUntil + 4000) {
            ai.state = "hunt";
            ai.chaseTargetId = seenKillerId;
            ai.chaseTimer = 7.0;
          } else {
            ai.state = "report_body";
            setBotPathTo(p, bodyObj.x, bodyObj.z);
          }
          p.botWait = 0;
          p.bubble = "呀！亲眼看到作案了！";
          p.bubbleUntil = Date.now() + 3400;
        } else if (p.role === "pelican_cosplay") {
          ai.suspicion[seenKillerId] = (ai.suspicion[seenKillerId] || 0) + 80;
          startBotFlee(p, actor.x, actor.z);
        }
      }
    }
  }

  function onVentWitnessCheck(actor, ventIdx, kind) {
    if (ventIdx < 0 || ventIdx >= VENTS.length || kind === "hop") return;
    var vt = VENTS[ventIdx];
    var rName = getRoomNameAt(vt.x, vt.z);
    var seenId = resolveDisguiseOwnerId(actor);
    var seenName = getDisplayedNameFor(actor);
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.isBot || !p.alive || pid === actor.id) continue;
      var fac = (ROLES[p.role] || ROLES.crew_member).faction;
      if (fac !== "good") continue;
      if (canSeePoint(p, vt.x, vt.z)) {
        var ai = ensureBotAI(p);
        ai.suspicion[seenId] = (ai.suspicion[seenId] || 0) + 95;
        ai.witnessedVent = {
          suspectId: seenId,
          suspectName: seenName,
          ventName: vt.name,
          roomName: rName
        };
        recordAiEvent("vent_witness", p.name, "目击 " + seenName + " 在【" + vt.name + "】钻暗道！");
        p.bubble = "呀！我看到" + seenName + "钻暗道了！";
        p.bubbleUntil = Date.now() + 3600;
        if (p.role === "sheriff_mio" && p.botCd <= 0 && Date.now() > state.matchGraceUntil + 4000) {
          ai.state = "hunt";
          ai.chaseTargetId = seenId;
          ai.chaseTimer = 7.5;
          p.botWait = 0;
        }
      }
    }
  }

  function onSabotageStarted(sabType) {
    if (sabType === "doors") {
      for (var dpid in state.players) {
        var db = state.players[dpid];
        if (!db.isBot || !db.alive || !db.ai) continue;
        if (db.ai.navPath && db.ai.navPath.length > 0 && db.ai.state !== "do_task") {
          setBotPathTo(db, db.ai.goalX, db.ai.goalZ);
        }
      }
      return;
    }
    var goodBots = [];
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.isBot || !p.alive) continue;
      var fac = (ROLES[p.role] || ROLES.crew_member).faction;
      if (fac === "good") goodBots.push(p);
    }
    if (sabType === "lights") {
      goodBots.sort(function (a, b) {
        var pa = (a.ai && a.ai.persona === "brave_fixer") ? -100 : 0;
        var pb = (b.ai && b.ai.persona === "brave_fixer") ? -100 : 0;
        return (distSq(a.x, a.z, ELEC_FIX_POS.x, ELEC_FIX_POS.z) + pa) - (distSq(b.x, b.z, ELEC_FIX_POS.x, ELEC_FIX_POS.z) + pb);
      });
      var sendL = Math.min(goodBots.length, 2);
      for (var i = 0; i < sendL; i++) {
        var gb = goodBots[i], gai = ensureBotAI(gb);
        if (gai.state === "report_body") continue;
        gai.state = "fix_sabotage";
        gai.sabFixType = "lights";
        gai.sabFixNode = "A";
        gb.botWait = 0;
        setBotPathTo(gb, ELEC_FIX_POS.x, ELEC_FIX_POS.z);
      }
      return;
    }
    // Dual-point Meltdown: split closest bots across Node A (Auditorium) and Node B (Electrical East)!
    if (sabType === "meltdown" && goodBots.length > 0) {
      var assigned = {};
      // Assign 1-2 closest to Node A
      goodBots.sort(function (a, b) { return distSq(a.x, a.z, AMP_FIX_POS.x, AMP_FIX_POS.z) - distSq(b.x, b.z, AMP_FIX_POS.x, AMP_FIX_POS.z); });
      for (var ia = 0; ia < Math.min(goodBots.length, 2); ia++) {
        var ba = goodBots[ia], aia = ensureBotAI(ba);
        if (aia.state === "report_body") continue;
        aia.state = "fix_sabotage"; aia.sabFixType = "meltdown"; aia.sabFixNode = "A";
        ba.botWait = 0; setBotPathTo(ba, AMP_FIX_POS.x, AMP_FIX_POS.z);
        assigned[ba.id] = true;
        if (ia === 0 && goodBots.length >= 2) break;
      }
      // Assign 1-2 closest unassigned to Node B
      goodBots.sort(function (a, b) { return distSq(a.x, a.z, AMP_FIX_POS_B.x, AMP_FIX_POS_B.z) - distSq(b.x, b.z, AMP_FIX_POS_B.x, AMP_FIX_POS_B.z); });
      var cntB = 0;
      for (var ib = 0; ib < goodBots.length && cntB < 2; ib++) {
        var bb = goodBots[ib];
        if (assigned[bb.id]) continue;
        var aib = ensureBotAI(bb);
        if (aib.state === "report_body") continue;
        aib.state = "fix_sabotage"; aib.sabFixType = "meltdown"; aib.sabFixNode = "B";
        bb.botWait = 0; setBotPathTo(bb, AMP_FIX_POS_B.x, AMP_FIX_POS_B.z);
        cntB++;
      }
    }
  }

  function moveBotAlongPath(bot, dt, speed, arriveDist) {
    var ai = ensureBotAI(bot);
    if (!ai.navPath || ai.navPath.length === 0) {
      bot.vx = 0; bot.vz = 0;
      return true;
    }
    if (ai.navIdx >= ai.navPath.length) ai.navIdx = ai.navPath.length - 1;

    // Advance waypoints when reached
    while (ai.navIdx < ai.navPath.length - 1) {
      var wpMid = ai.navPath[ai.navIdx];
      var mdx = wpMid.x - bot.x, mdz = wpMid.z - bot.z;
      if (mdx * mdx + mdz * mdz < 0.95 * 0.95) {
        ai.navIdx++;
      } else {
        break;
      }
    }

    var wp = ai.navPath[ai.navIdx];
    var isFinal = (ai.navIdx === ai.navPath.length - 1);
    var gx = wp.x - bot.x;
    var gz = wp.z - bot.z;
    var dist = Math.sqrt(gx * gx + gz * gz);
    var thresh = isFinal ? (arriveDist || 1.45) : 0.9;
    if (dist <= thresh) {
      if (isFinal) {
        bot.vx = 0; bot.vz = 0;
        return true;
      }
      ai.navIdx++;
      wp = ai.navPath[ai.navIdx];
      gx = wp.x - bot.x;
      gz = wp.z - bot.z;
      dist = Math.sqrt(gx * gx + gz * gz);
      if (dist < 0.05) {
        bot.vx = 0; bot.vz = 0;
        return true;
      }
    }

    var oldX = bot.x, oldZ = bot.z;
    var ux = gx / dist, uz = gz / dist;
    var step = Math.min(dist, speed * dt);
    var nx = bot.x + ux * step;
    var nz = bot.z + uz * step;
    var moved = false;

    if (!collidesAt(nx, nz, false)) {
      bot.x = nx; bot.z = nz;
      moved = true;
    } else {
      // Axis slide with full tangential speed boost
      var slideX = Math.abs(ux) > 0.08 ? (ux > 0 ? 1 : -1) * step * 0.88 : 0;
      var slideZ = Math.abs(uz) > 0.08 ? (uz > 0 ? 1 : -1) * step * 0.88 : 0;
      if (slideX !== 0 && !collidesAt(bot.x + slideX, bot.z, false)) {
        bot.x += slideX; moved = true;
      }
      if (slideZ !== 0 && !collidesAt(bot.x, bot.z + slideZ, false)) {
        bot.z += slideZ; moved = true;
      }
      if (!moved) {
        // Fan-angle obstacle avoidance around corners/furniture
        var baseAng = Math.atan2(uz, ux);
        var offsets = [0.62, -0.62, 1.18, -1.18, 1.85, -1.85];
        for (var oi = 0; oi < offsets.length; oi++) {
          var a = baseAng + offsets[oi];
          var tx = bot.x + Math.cos(a) * step * 0.85;
          var tz = bot.z + Math.sin(a) * step * 0.85;
          if (!collidesAt(tx, tz, false)) {
            bot.x = tx; bot.z = tz;
            moved = true;
            break;
          }
        }
      }
    }

    var movedDx = bot.x - oldX;
    var movedDz = bot.z - oldZ;
    var actualDist = Math.sqrt(movedDx * movedDx + movedDz * movedDz);
    var denom = Math.max(0.001, speed * dt);
    if (actualDist > 0.002) {
      bot.vx = movedDx / denom;
      bot.vz = movedDz / denom;
      if (Math.abs(movedDx) > 0.002) bot.dir = movedDx < 0 ? -1 : 1;
      ai.distTraveled += actualDist;
    } else {
      bot.vx = 0;
      bot.vz = 0;
    }

    var rm = getRoomAt(bot.x, bot.z);
    if (rm) {
      ai.lastRoomId = rm.id;
      ai.visitedRooms[rm.id] = true;
    }

    // 1.5s Stuck Detection & Progressive Unstuck Recovery
    var anchorDist = Math.sqrt((bot.x - ai.stuckX) * (bot.x - ai.stuckX) + (bot.z - ai.stuckZ) * (bot.z - ai.stuckZ));
    if (anchorDist >= 0.85) {
      ai.stuckX = bot.x;
      ai.stuckZ = bot.z;
      ai.stuckTimer = 0;
      ai.unstuckStep = 0;
    } else {
      ai.stuckTimer += dt;
      if (ai.stuckTimer >= 1.5) {
        ai.stuckRecoveries++;
        recordAiEvent("unstuck", bot.name, "脱困重算(" + ai.state + ", step=" + ai.unstuckStep + ")");
        if (collidesAt(bot.x, bot.z, false) || ai.unstuckStep >= 2) {
          var safePt = resolveWalkablePoint(bot.x, bot.z, false);
          bot.x = safePt.x;
          bot.z = safePt.z;
          ai.state = "patrol";
          pickPatrolDestination(bot);
        } else if (ai.unstuckStep === 0) {
          setBotPathTo(bot, ai.goalX, ai.goalZ);
        } else {
          ai.state = "patrol";
          pickPatrolDestination(bot);
        }
        ai.unstuckStep++;
        ai.stuckTimer = 0;
        ai.stuckX = bot.x;
        ai.stuckZ = bot.z;
      }
    }

    return false;
  }

  function updateBotPerception(bot) {
    var ai = ensureBotAI(bot);
    var now = Date.now();
    var fac = (ROLES[bot.role] || ROLES.crew_member).faction;
    var visibleNow = [];

    // Record player sightings + Buddy Trust + Loitering / Stalking Suspicion
    for (var pid in state.players) {
      if (pid === bot.id) continue;
      var other = state.players[pid];
      if (!other.alive || other.inVent) continue;
      if (!canSeePoint(bot, other.x, other.z)) continue;

      var seenId = resolveDisguiseOwnerId(other);
      var seenName = getDisplayedNameFor(other);
      var oRm = getRoomAt(other.x, other.z);
      var oRoomId = oRm ? oRm.id : "corridor";
      var oRoomName = oRm ? oRm.name : "走廊";
      visibleNow.push({ id: seenId, name: seenName, roomId: oRoomId, roomName: oRoomName, p: other });

      var lastS = ai.sightings.length ? ai.sightings[ai.sightings.length - 1] : null;
      if (!lastS || lastS.id !== seenId || lastS.roomId !== oRoomId || (now - lastS.time) > 5500) {
        ai.sightings.push({ id: seenId, name: seenName, roomId: oRoomId, roomName: oRoomName, time: now });
        if (ai.sightings.length > 20) ai.sightings.shift();
      }

      if (fac === "good") {
        var d2Me = distSq(bot.x, bot.z, other.x, other.z);
        // Track mutual walking buddy trust
        if (d2Me < 28.0 && (ai.suspicion[seenId] || 0) < 18) {
          ai.trust[seenId] = Math.min(35, (ai.trust[seenId] || 0) + 3);
          if (ai.trust[seenId] >= 12) {
            ai.buddyId = seenId;
            ai.buddyTime = now;
          }
        }
        // Track suspicious loitering near a non-task spot or prolonged stalking
        var lt = ai.loiterTrack[seenId];
        if (!lt) {
          ai.loiterTrack[seenId] = { x: other.x, z: other.z, sec: 0 };
        } else if (distSq(lt.x, lt.z, other.x, other.z) < 2.2) {
          lt.sec += 0.55;
          if (lt.sec > 18 && (!other.isBot || !other.botAtTask)) {
            ai.suspicion[seenId] = Math.min(55, (ai.suspicion[seenId] || 0) + 8);
            lt.sec = 8;
          }
        } else {
          lt.x = other.x; lt.z = other.z; lt.sec = 0;
        }
        // Suspicion if someone runs AWAY from an active sabotage
        if (ai.persona === "brave_fixer" && state.sabotage.type === "lights") {
          var movingAway = (other.vx > 0.35 && other.x > -24);
          if (movingAway) ai.suspicion[seenId] = Math.min(50, (ai.suspicion[seenId] || 0) + 7);
        }
        if (other.isBot && other.ai && other.ai.state === "do_task") {
          ai.suspicion[seenId] = Math.max(-25, (ai.suspicion[seenId] || 0) - 2);
        }
        if (other.role === "dodo_ui" && other.ai && other.ai.state === "bait") {
          ai.suspicion[seenId] = Math.min(52, (ai.suspicion[seenId] || 0) + 10);
        }
        // Cautious good bot pulls away if a high-suspicion player gets uncomfortably close!
        if (ai.persona === "buddy_cautious" && (ai.suspicion[seenId] || 0) >= 35 && d2Me < 24.0 && ai.state !== "flee" && ai.state !== "report_body") {
          bot.bubble = "咦？先保持距离…";
          bot.bubbleUntil = now + 2200;
          startBotFlee(bot, other.x, other.z);
        }
      }
    }

    // Record Room-Pair Memory (who entered / stayed in the same room together!)
    if (fac === "good" && visibleNow.length >= 2) {
      for (var va = 0; va < visibleNow.length; va++) {
        for (var vb = va + 1; vb < visibleNow.length; vb++) {
          if (visibleNow[va].roomId === visibleNow[vb].roomId && distSq(visibleNow[va].p.x, visibleNow[va].p.z, visibleNow[vb].p.x, visibleNow[vb].p.z) < 42.0) {
            var lastP = ai.roomPairs.length ? ai.roomPairs[ai.roomPairs.length - 1] : null;
            if (!lastP || (now - lastP.time) > 5000 || lastP.roomName !== visibleNow[va].roomName) {
              ai.roomPairs.push({
                aId: visibleNow[va].id, aName: visibleNow[va].name,
                bId: visibleNow[vb].id, bName: visibleNow[vb].name,
                roomName: visibleNow[va].roomName, time: now
              });
              if (ai.roomPairs.length > 12) ai.roomPairs.shift();
            }
          }
        }
      }
    }

    // Check visible downed bodies
    if (state.bodies.length > 0) {
      for (var bi = 0; bi < state.bodies.length; bi++) {
        var bd = state.bodies[bi];
        if (!canSeePoint(bot, bd.x, bd.z)) continue;

        if (fac === "good" && ai.state !== "report_body") {
          var bRoom = getRoomNameAt(bd.x, bd.z);
          var suspectId = "", suspectName = "";
          var bestSusD2 = 81.0; // within 9m of body
          for (var spid in state.players) {
            if (spid === bot.id) continue;
            var sp = state.players[spid];
            if (!sp.alive || sp.inVent) continue;
            var sd2 = distSq(sp.x, sp.z, bd.x, bd.z);
            if (sd2 < bestSusD2 && canSeePoint(bot, sp.x, sp.z)) {
              bestSusD2 = sd2;
              suspectId = resolveDisguiseOwnerId(sp);
              suspectName = getDisplayedNameFor(sp);
            }
          }
          if (suspectId) {
            ai.suspicion[suspectId] = (ai.suspicion[suspectId] || 0) + 48;
          }
          // Cross-reference roomPairs: who was last seen with the victim?!
          for (var rpi = ai.roomPairs.length - 1; rpi >= 0; rpi--) {
            var rp = ai.roomPairs[rpi];
            if (now - rp.time > 38000) continue;
            var partnerId = "";
            if (rp.aId === bd.victimId) partnerId = rp.bId;
            else if (rp.bId === bd.victimId) partnerId = rp.aId;
            if (partnerId && partnerId !== bot.id && state.players[partnerId] && state.players[partnerId].alive) {
              ai.suspicion[partnerId] = (ai.suspicion[partnerId] || 0) + 38;
              if (!suspectId) {
                suspectId = partnerId;
                suspectName = state.players[partnerId].name;
              }
              break;
            }
          }
          ai.reportedBody = {
            victimId: bd.victimId,
            victimName: bd.name,
            roomName: bRoom,
            suspectId: suspectId,
            suspectName: suspectName
          };
          ai.state = "report_body";
          bot.botWait = 0;
          setBotPathTo(bot, bd.x, bd.z);
          bot.bubble = "糟糕！发现倒地部员了！";
          bot.bubbleUntil = now + 3000;
          break;
        } else if (bot.role === "dodo_ui" && ai.state !== "bait") {
          ai.state = "bait";
          ai.stateTimer = 5.5;
          bot.botWait = 0;
          setBotPathTo(bot, bd.x + (Math.random() - 0.5) * 2.5, bd.z + (Math.random() - 0.5) * 2.5);
          bot.bubble = "诶嘿…我只是路过这里哦…";
          bot.bubbleUntil = now + 3500;
          break;
        }
      }
    }
  }

  function countWitnessesAround(actor, target) {
    var cnt = 0;
    var lightsOut = (state.sabotage.type === "lights");
    var maxW2 = lightsOut ? (5.2 * 5.2) : (13.5 * 13.5);
    var approachingW2 = lightsOut ? (6.5 * 6.5) : (10.5 * 10.5);
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.alive || p.inVent || pid === actor.id || pid === target.id) continue;
      var fac = (ROLES[p.role] || ROLES.crew_member).faction;
      if (fac === "bad") continue;
      var d2 = distSq(p.x, p.z, target.x, target.z);
      if (d2 < maxW2 && canSeePoint(p, target.x, target.z)) {
        cnt++;
      } else if (d2 < approachingW2 && state.sabotage.doorUntil < Date.now() && !lightsOut) {
        // Third party approaching through nearby corridor -> risky unless doors locked or lights out!
        if (Math.abs(p.vx || 0) + Math.abs(p.vz || 0) > 0.25) cnt++;
      }
    }
    return cnt;
  }

  function addMeetingChat(senderName, text, speakerId) {
    if (state.meeting) {
      if (!state.meeting.chat) state.meeting.chat = [];
      var spObj = speakerId ? state.players[speakerId] : null;
      state.meeting.chat.push({ s: senderName, t: text, pid: speakerId || "", ck: spObj ? spObj.charKey : "" });
      if (state.meeting.chat.length > 20) state.meeting.chat.shift();
    }
    if (speakerId && state.players[speakerId]) {
      state.players[speakerId].bubble = text;
      state.players[speakerId].bubbleUntil = Date.now() + 5000;
    }
    addChatLog(senderName, text);
    if (state.wsConnected && speakerId && state.players[speakerId] && state.players[speakerId].isBot) {
      sendWs("gd_chat", { name: senderName, text: text });
    }
    renderMeetingChatUI();
  }

  function renderMeetingChatUI() {
    var box = document.getElementById("meet-chat");
    if (!box || !state.meeting) return;
    var list = state.meeting.chat || [];
    if (!list.length) {
      box.innerHTML = '<div class="meet-chat-line" style="color:#94a3b8">💬 等待部员依次发言推理...</div>';
      return;
    }
    var h = "";
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var avaHtml = item.ck ? ('<img class="meet-ava" style="width:16px;height:16px;margin-right:4px" src="' + getCharAvatarSrc(item.ck) + '" alt="" />') : "";
      h += '<div class="meet-chat-line">' + avaHtml + '<b>' + item.s + ':</b> ' + item.t + '</div>';
    }
    box.innerHTML = h;
    box.scrollTop = box.scrollHeight;
  }

  function prepareBotsForMeeting(callerId, reasonText) {
    var now = Date.now();
    var bots = [];
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.isBot || !p.alive) continue;
      var ai = ensureBotAI(p);
      ai.meetSpoke = false;
      ai.meetAccusedId = "";
      bots.push(p);
    }
    var order = [];
    for (var i = 0; i < bots.length; i++) {
      if (bots[i].id === callerId) order.unshift(bots[i]);
      else order.push(bots[i]);
    }
    var startIdx = (order.length > 0 && order[0].id === callerId) ? 1 : 0;
    for (var s = order.length - 1; s > startIdx; s--) {
      var r = startIdx + Math.floor(Math.random() * (s - startIdx + 1));
      var tmp = order[s]; order[s] = order[r]; order[r] = tmp;
    }
    for (var k = 0; k < order.length; k++) {
      var b = order[k];
      var bai = ensureBotAI(b);
      var speakDelay = (k === 0 && b.id === callerId)
        ? (1200 + Math.random() * 700)
        : (2600 + k * 2100 + Math.random() * 800);
      bai.meetSpeakAt = now + speakDelay;
      bai.meetVoteAt = now + Math.max(speakDelay + 3000, 9200 + k * 1300 + Math.random() * 1300);
    }
    if (state.meeting) {
      state.meeting.accusations = {};
      state.meeting.accusedBy = {}; // targetId -> { accuserId, accuserName, hard }
      state.meeting.vouches = {};   // targetId -> count
    }
  }

  function resetBotsAfterMeeting() {
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.isBot || !p.alive) continue;
      var ai = ensureBotAI(p);
      ai.witnessedKill = null;
      ai.witnessedVent = null;
      ai.reportedBody = null;
      ai.detectedBad = null;
      ai.chaseTargetId = "";
      ai.stuckTimer = 0;
      ai.unstuckStep = 0;
      ai.stuckX = p.x;
      ai.stuckZ = p.z;
      p.inVent = false;
      p.botWait = 0.5 + Math.random() * 1.2;
      if ((ROLES[p.role] || ROLES.crew_member).faction === "bad") {
        p.botCd = Math.max(p.botCd || 0, 15);
      }
      assignNextBotObjective(p);
    }
  }

  function generateBotMeetingSpeech(bot) {
    var ai = ensureBotAI(bot);
    var fac = (ROLES[bot.role] || ROLES.crew_member).faction;
    var lastAlibi = ai.alibiHistory.length ? ai.alibiHistory[ai.alibiHistory.length - 1] : null;
    var lastSight = ai.sightings.length ? ai.sightings[ai.sightings.length - 1] : null;
    var accMap = (state.meeting && state.meeting.accusations) ? state.meeting.accusations : {};
    var accByMap = (state.meeting && state.meeting.accusedBy) ? state.meeting.accusedBy : {};
    var accusedId = "";
    var isHardEvidence = false;
    var text = "";

    if (fac === "good") {
      if (ai.witnessedKill && state.players[ai.witnessedKill.killerId] && state.players[ai.witnessedKill.killerId].alive) {
        accusedId = ai.witnessedKill.killerId;
        isHardEvidence = true;
        text = ai.witnessedKill.isSelfShield
          ? ("实锤！刚才【" + ai.witnessedKill.killerName + "】在" + ai.witnessedKill.roomName + "偷袭我，幸好我的红茶护盾弹开了TA！直接出TA！")
          : ("我亲眼目击【" + ai.witnessedKill.killerName + "】在" + ai.witnessedKill.roomName + "放倒了" + ai.witnessedKill.victimName + "！铁狼，全员归票出TA！");
      } else if (ai.witnessedVent && state.players[ai.witnessedVent.suspectId] && state.players[ai.witnessedVent.suspectId].alive) {
        accusedId = ai.witnessedVent.suspectId;
        isHardEvidence = true;
        text = "抓到现行了！我亲眼看到【" + ai.witnessedVent.suspectName + "】在" + ai.witnessedVent.roomName + "钻「" + ai.witnessedVent.ventName + "」暗道！好人钻不了管道，必出TA！";
      } else if (bot.role === "detective_yui" && ai.detectedBad && state.players[ai.detectedBad.id] && state.players[ai.detectedBad.id].alive) {
        accusedId = ai.detectedBad.id;
        isHardEvidence = true;
        text = "我是天然侦探！刚才贴身灵感查验了【" + ai.detectedBad.name + "】，TA这回合动过手，强烈建议归票出TA！";
      } else if (ai.reportedBody && state.meeting && state.meeting.callerId === bot.id) {
        if (ai.reportedBody.suspectId && state.players[ai.reportedBody.suspectId] && state.players[ai.reportedBody.suspectId].alive) {
          accusedId = ai.reportedBody.suspectId;
          text = "我在" + ai.reportedBody.roomName + "发现倒地的" + ai.reportedBody.victimName + "，【" + ai.reportedBody.suspectName + "】刚才和TA同区或从现场溜走，你解释一下行踪！";
        } else {
          text = "我在" + ai.reportedBody.roomName + "发现了" + ai.reportedBody.victimName + "的倒地现场，周围没人影，可能是钻暗道跑了！大家快报位置！";
        }
      } else {
        // Check if someone accused ME -> defend with genuine alibi & buddy!
        var whoHitMe = accByMap[bot.id];
        if (whoHitMe && state.players[whoHitMe.accuserId] && state.players[whoHitMe.accuserId].alive) {
          var myBud = (ai.buddyId && state.players[ai.buddyId] && state.players[ai.buddyId].alive) ? state.players[ai.buddyId] : null;
          text = "@" + whoHitMe.accuserName + " 你看错了吧！我一直在" + (lastAlibi ? (lastAlibi.roomName + "做「" + lastAlibi.taskName + "」") : "做社团任务") +
            (myBud ? ("，而且刚才和" + myBud.name + "一起走可以互保！") : "，根本没靠近现场，反倒是你急着带节奏很可疑！");
          ai.suspicion[whoHitMe.accuserId] = (ai.suspicion[whoHitMe.accuserId] || 0) + 16;
        } else {
          // Check strong existing accusation from earlier speaker to react conversationally
          var topAccId = "", topAccVal = 28;
          for (var aid in accMap) {
            if (aid !== bot.id && state.players[aid] && state.players[aid].alive && accMap[aid] > topAccVal && !ai.detectedClean[aid]) {
              topAccVal = accMap[aid]; topAccId = aid;
            }
          }
          var bestSusId = "", bestSusScore = 30;
          for (var sid in ai.suspicion) {
            if (sid !== bot.id && state.players[sid] && state.players[sid].alive && ai.suspicion[sid] > bestSusScore) {
              bestSusScore = ai.suspicion[sid]; bestSusId = sid;
            }
          }
          if (bestSusId) {
            accusedId = bestSusId;
            text = (lastAlibi ? ("我刚在" + lastAlibi.roomName + "做「" + lastAlibi.taskName + "」，") : "") +
              "我一直留意着【" + state.players[bestSusId].name + "】，TA刚才走位和停留时间特别反常，重点投TA！";
          } else if (topAccId && accByMap[topAccId]) {
            accusedId = topAccId;
            var accInfo = accByMap[topAccId];
            text = "同意" + accInfo.accuserName + "的判断！我刚才在" + (lastAlibi ? lastAlibi.roomName : "走廊") + "也没见到【" + state.players[topAccId].name + "】做正经任务，这轮跟票出TA！";
          } else if (ai.buddyId && state.players[ai.buddyId] && state.players[ai.buddyId].alive && (Date.now() - ai.buddyTime) < 28000) {
            var budObj = state.players[ai.buddyId];
            if (state.meeting && state.meeting.vouches) state.meeting.vouches[ai.buddyId] = (state.meeting.vouches[ai.buddyId] || 0) + 1;
            text = "我可以先保一下【" + budObj.name + "】，刚才我们一直结伴在" + (lastAlibi ? lastAlibi.roomName : "校舍") + "行动；其余人线索还少，建议先弃票！";
          } else if (lastAlibi && lastSight && state.players[lastSight.id] && state.players[lastSight.id].alive) {
            text = "报个点：我刚在" + lastAlibi.roomName + "做「" + lastAlibi.taskName + "」，路过看到" + lastSight.name + "往" + lastSight.roomName + "走了，暂时没实锤可以先Skip。";
          } else {
            text = "我一直在" + (lastAlibi ? (lastAlibi.roomName + "做「" + lastAlibi.taskName + "」") : "巡逻做任务") + "，信息不够别盲投，小心投出呆呆鸟，先弃票！";
          }
        }
      }
    } else if (fac === "bad") {
      // Mastermind Impostor Speech:
      // 1) Fabricate credible alibi from a SAFE room (avoiding murder room!)
      var murderRoom = (state.meeting && state.meeting.reason) ? state.meeting.reason : "";
      var safeTasks = [];
      for (var sti = 0; sti < TASKS.length; sti++) {
        if (murderRoom.indexOf(TASKS[sti].room) === -1) safeTasks.push(TASKS[sti]);
      }
      var fakeTk = safeTasks.length ? safeTasks[Math.floor(Math.random() * safeTasks.length)] : TASKS[0];
      var alibiStr = (lastAlibi && murderRoom.indexOf(lastAlibi.roomName) === -1 && lastAlibi.taskName !== "集合开局")
        ? ("我刚才一直在" + lastAlibi.roomName + "做「" + lastAlibi.taskName + "」")
        : ("我刚才一直在" + fakeTk.room + "做「" + fakeTk.name + "」");

      // 2) Check if I am under fire -> sharp counter-accusation!
      var attackerOnMe = accByMap[bot.id];
      // 3) Check if my bad teammate is under fire -> deflect heat!
      var endangeredMate = null;
      for (var mpid in state.players) {
        var mp = state.players[mpid];
        if (mp.alive && isBadTeammate(bot, mp) && (accMap[mpid] || 0) >= 18) {
          endangeredMate = mp; break;
        }
      }
      // Pick best non-bad frame target (prefer someone already suspected or a lone good player)
      var frameTarget = null, bestFrameSc = -1;
      for (var pid in state.players) {
        var cp = state.players[pid];
        if (!cp.alive || pid === bot.id || isBadTeammate(bot, cp)) continue;
        var fSc = (accMap[pid] || 0) * 1.4 + Math.random() * 14;
        if (cp.role === "dodo_ui") fSc -= 15; // Smart bad AI avoids handing free win to obvious Dodo!
        if (fSc > bestFrameSc) { bestFrameSc = fSc; frameTarget = cp; }
      }

      if (attackerOnMe && state.players[attackerOnMe.accuserId] && state.players[attackerOnMe.accuserId].alive && !isBadTeammate(bot, state.players[attackerOnMe.accuserId])) {
        accusedId = attackerOnMe.accuserId;
        text = "@" + attackerOnMe.accuserName + " 你别血口喷人！"+ alibiStr + "，根本没去过现场！你这么急着咬我，该不会是自刀自报或者乱带节奏吧？大家投【" + attackerOnMe.accuserName + "】！";
      } else if (endangeredMate && frameTarget) {
        accusedId = frameTarget.id;
        text = "等等，我觉得【" + endangeredMate.name + "】刚才和我错身过不像凶手啊，" + alibiStr + "，反倒是【" + frameTarget.name + "】刚才一个人往暗角溜，别被带偏了，考虑出【" + frameTarget.name + "】或先弃票！";
      } else if (frameTarget && (ai.persona === "chaos_instigator" || Math.random() < 0.68)) {
        accusedId = frameTarget.id;
        text = alibiStr + "，刚才路过走廊看到【" + frameTarget.name + "】急匆匆避开大家走，时间线完全对不上，这轮先出TA试试！";
      } else {
        text = alibiStr + "，完全没听到动静，感觉目前证据太模糊了，不如先弃票继续观察一轮？";
      }
    } else if (bot.role === "dodo_ui") {
      // Subtle self-contradictory Dodo lines to bait suspicion
      var dodoLines = [
        "呃…我刚才在食堂…啊不对！好像是在配电室发呆来着！总之真的不是我干的哦，千万别投我！",
        "我只是路过现场看了两眼而已，忘记按报告键了…你们干嘛都盯着我看呀！",
        "刚才器材柜那边发出响声我好奇凑近看了一下，我什么技能都没有，求求别投我出局嘛！"
      ];
      text = dodoLines[Math.floor(Math.random() * dodoLines.length)];
      for (var gpid in state.players) {
        var gp = state.players[gpid];
        if (gp.isBot && gp.alive && gpid !== bot.id && (ROLES[gp.role] || ROLES.crew_member).faction === "good") {
          var gai = ensureBotAI(gp);
          gai.suspicion[bot.id] = (gai.suspicion[bot.id] || 0) + 19;
        }
      }
    } else {
      text = (lastAlibi ? ("我刚才一直在" + lastAlibi.roomName + "附近转悠，") : "我一直在操场那边看樱花，") +
        "没看到谁动的手，信息太少我先弃票吧。";
    }

    ai.meetSpoke = true;
    ai.speechesDone++;
    ai.meetAccusedId = accusedId;
    if (accusedId && state.meeting) {
      if (!state.meeting.accusations) state.meeting.accusations = {};
      if (!state.meeting.accusedBy) state.meeting.accusedBy = {};
      state.meeting.accusations[accusedId] = (state.meeting.accusations[accusedId] || 0) + (isHardEvidence ? 45 : 22);
      if (!state.meeting.accusedBy[accusedId] || isHardEvidence) {
        state.meeting.accusedBy[accusedId] = { accuserId: bot.id, accuserName: bot.name, hard: isHardEvidence };
      }
      for (var opid in state.players) {
        var op = state.players[opid];
        if (op.isBot && op.alive && opid !== bot.id && opid !== accusedId) {
          var oFac = (ROLES[op.role] || ROLES.crew_member).faction;
          if (oFac === "good") {
            var oai = ensureBotAI(op);
            oai.suspicion[accusedId] = (oai.suspicion[accusedId] || 0) + (isHardEvidence ? 34 : 14);
          }
        }
      }
    }
    recordAiEvent("meeting_chat", bot.name + "[" + (ai.personaLabel || "") + "]", text);
    addMeetingChat(bot.name, text, bot.id);
  }

  function chooseBotMeetingVote(bot) {
    var ai = ensureBotAI(bot);
    var fac = (ROLES[bot.role] || ROLES.crew_member).faction;
    var acc = (state.meeting && state.meeting.accusations) ? state.meeting.accusations : {};
    var vouches = (state.meeting && state.meeting.vouches) ? state.meeting.vouches : {};

    if (fac === "good") {
      // Consolidate votes when evidence is solid; Skip cleanly when evidence is weak!
      var bestId = "skip", bestScore = 38;
      for (var pid in state.players) {
        var p = state.players[pid];
        if (!p.alive || pid === bot.id) continue;
        var sc = (ai.suspicion[pid] || 0) + (acc[pid] || 0) * 0.62 - (vouches[pid] || 0) * 14 - (ai.trust[pid] || 0) * 0.4;
        if (ai.detectedClean[pid]) sc -= 48;
        if (sc > bestScore) { bestScore = sc; bestId = pid; }
      }
      return bestId;
    }

    if (fac === "bad") {
      // Never vote out a bad teammate! Coordinate vote onto highest-accused non-bad target, or Skip to tie/save mate!
      var mateUnderFire = false;
      for (var mpid in state.players) {
        if (state.players[mpid].alive && isBadTeammate(bot, state.players[mpid]) && (acc[mpid] || 0) >= 25) {
          mateUnderFire = true; break;
        }
      }
      if (ai.meetAccusedId && state.players[ai.meetAccusedId] && state.players[ai.meetAccusedId].alive && !isBadTeammate(bot, state.players[ai.meetAccusedId])) {
        return ai.meetAccusedId;
      }
      var bBest = "skip", bScore = mateUnderFire ? 10 : 18;
      for (var bpid in state.players) {
        var bp = state.players[bpid];
        if (!bp.alive || bpid === bot.id || isBadTeammate(bot, bp)) continue;
        var sc2 = (acc[bpid] || 0) * 1.15 + Math.random() * 10;
        if (bp.role === "dodo_ui") sc2 -= 12;
        if (sc2 > bScore) { bScore = sc2; bBest = bpid; }
      }
      return bBest;
    }

    if (bot.role === "dodo_ui") return "skip";

    var pBest = "skip", pScore = 44;
    for (var ppid in state.players) {
      var pp = state.players[ppid];
      if (!pp.alive || ppid === bot.id) continue;
      var sc3 = (ai.suspicion[ppid] || 0) + (acc[ppid] || 0) * 0.45;
      if (sc3 > pScore) { pScore = sc3; pBest = ppid; }
    }
    return pBest;
  }

  function updateBotsAI(dt) {
    if (!isHost()) return;
    var now = Date.now();

    // ── Meeting Phase: Staggered Deduction Discussion & Rational Voting ──
    if (state.phase === "meeting" && state.meeting && !state.meeting.tallied) {
      for (var bpid in state.players) {
        var bp = state.players[bpid];
        if (!bp.isBot || !bp.alive) continue;
        var bai = ensureBotAI(bp);
        if (!bai.meetSpoke && now >= bai.meetSpeakAt) {
          generateBotMeetingSpeech(bp);
        }
        if (!state.meeting.votes[bpid] && bai.meetSpoke && now >= bai.meetVoteAt) {
          var vTarget = chooseBotMeetingVote(bp);
          processAuthoritativeAction(bpid, { sub: "vote", targetId: vTarget });
        }
      }
      return;
    }

    if (state.phase !== "playing") return;

    // ── Playing Phase: Autonomous Multi-Room Navigation & Role Intelligence ──
    for (var pid in state.players) {
      var bot = state.players[pid];
      if (!bot.isBot || !bot.alive) continue;
      var ai = ensureBotAI(bot);
      var fac = (ROLES[bot.role] || ROLES.crew_member).faction;

      // Update cooldowns
      bot.botCd = Math.max(0, (bot.botCd || 0) - dt);
      bot.botTaskCd = Math.max(0, (bot.botTaskCd || 0) - dt);
      ai.sabotageCd = Math.max(0, ai.sabotageCd - dt);
      ai.doorLockCd = Math.max(0, (ai.doorLockCd || 0) - dt);
      ai.ventCd = Math.max(0, ai.ventCd - dt);
      ai.morphCd = Math.max(0, ai.morphCd - dt);
      ai.cosplayCd = Math.max(0, ai.cosplayCd - dt);
      ai.detectCd = Math.max(0, ai.detectCd - dt);
      ai.baitCd = Math.max(0, ai.baitCd - dt);
      if (ai.morphTimer > 0) {
        ai.morphTimer = Math.max(0, ai.morphTimer - dt);
        if (ai.morphTimer <= 0) bot.disguise = "";
      }

      // Periodic vision & memory update (~every 0.55s)
      ai.senseTimer -= dt;
      if (ai.senseTimer <= 0) {
        ai.senseTimer = 0.5 + Math.random() * 0.2;
        updateBotPerception(bot);
      }

      // Detective Yui passive proximity intuition check
      if (bot.role === "detective_yui" && ai.detectCd <= 0 && now > state.matchGraceUntil) {
        for (var dpid in state.players) {
          if (dpid === bot.id) continue;
          var dp = state.players[dpid];
          if (!dp.alive || ai.detectedClean[dpid]) continue;
          if (distSq(bot.x, bot.z, dp.x, dp.z) < 18.0 && canSeePoint(bot, dp.x, dp.z)) {
            ai.detectCd = 24;
            if (dp.actedBad) {
              ai.suspicion[dpid] = (ai.suspicion[dpid] || 0) + 95;
              ai.detectedBad = { id: dpid, name: dp.name };
              bot.bubble = "咦？刚才直觉警报响了！";
              bot.bubbleUntil = now + 3200;
              recordAiEvent("detect", bot.name, "灵感查验 " + dp.name + " -> 可疑!");
            } else {
              ai.suspicion[dpid] = Math.max(-40, (ai.suspicion[dpid] || 0) - 35);
              ai.detectedClean[dpid] = true;
              recordAiEvent("detect", bot.name, "灵感查验 " + dp.name + " -> 清白");
            }
            break;
          }
        }
      }

      // Sheriff Mio cautious enforcement: ONLY hunt when suspicion >= 75 (witnessed kill / caught red-handed)
      if (bot.role === "sheriff_mio" && bot.botCd <= 0 && now > state.matchGraceUntil + 4000 && ai.state !== "hunt" && ai.state !== "report_body") {
        for (var spid in state.players) {
          if (spid === bot.id) continue;
          var sp = state.players[spid];
          if (!sp.alive) continue;
          if ((ai.suspicion[spid] || 0) >= 75 && distSq(bot.x, bot.z, sp.x, sp.z) < 144.0 && canSeePoint(bot, sp.x, sp.z)) {
            ai.state = "hunt";
            ai.chaseTargetId = spid;
            ai.chaseTimer = 6.5;
            bot.botWait = 0;
            break;
          }
        }
      }

      // Bad Faction active tactical sabotage, regional door traps & isolated-target hunting
      if (fac === "bad") {
        if (ai.sabotageCd <= 0 && (state.sabotage.cd || 0) <= 0 && !state.sabotage.type && now > state.matchGraceUntil + 5000) {
          var rSab = Math.random();
          var sabPick = (ai.persona === "chaos_instigator")
            ? (rSab < 0.50 ? "lights" : "meltdown")
            : (rSab < 0.62 ? "lights" : "meltdown");
          ai.sabotagesDone++;
          ai.sabotageCd = (ai.persona === "chaos_instigator" ? 28 : 36) + Math.random() * 14;
          processAuthoritativeAction(bot.id, { sub: "sabotage", sabType: sabPick });
        } else if (ai.doorLockCd <= 0 && (state.sabotage.doorCd || 0) <= 0 && state.sabotage.doorUntil < now && now > state.matchGraceUntil + 8000 && Math.random() < 0.025) {
          var myRmD = getRoomAt(bot.x, bot.z);
          var zPick = myRmD ? getZoneForRoomId(myRmD.id) : "center";
          ai.doorLockCd = 28 + Math.random() * 12;
          ai.doorsLocked++;
          processAuthoritativeAction(bot.id, { sub: "sabotage", sabType: "doors", doorZone: zPick });
        }

        if (bot.botCd <= 0 && now > state.matchGraceUntil && ai.state !== "hunt" && ai.state !== "flee" && ai.state !== "vent_escape") {
          var bestVic = null, bestVicD2 = 156.0; // within 12.5m
          for (var vpid in state.players) {
            var vp = state.players[vpid];
            if (!vp.alive || vp.inVent || vpid === bot.id) continue;
            if ((ROLES[vp.role] || ROLES.crew_member).faction === "bad") continue;
            // Master Actor avoids reckless kills right by the central bell unless lights are out!
            if (ai.persona === "master_actor" && state.sabotage.type !== "lights" && distSq(vp.x, vp.z, BELL_POS.x, BELL_POS.z) < 36.0) continue;
            var vd2 = distSq(bot.x, bot.z, vp.x, vp.z);
            if (vd2 < bestVicD2 && canSeePoint(bot, vp.x, vp.z) && countWitnessesAround(bot, vp) === 0) {
              bestVicD2 = vd2;
              bestVic = vp;
            }
          }
          if (bestVic) {
            if (bot.role === "duck_morph" && ai.morphCd <= 0 && !bot.disguise) {
              var mCands = [];
              for (var mpid in state.players) {
                if (mpid !== bot.id && mpid !== bestVic.id && state.players[mpid].alive && !isBadTeammate(bot, state.players[mpid])) mCands.push(state.players[mpid]);
              }
              if (mCands.length > 0) {
                var mPick = mCands[Math.floor(Math.random() * mCands.length)];
                bot.disguise = mPick.charKey;
                ai.morphTimer = 15;
                ai.morphCd = 28;
                recordAiEvent("morph", bot.name, "变装伪装成 " + mPick.name);
              }
            }
            ai.state = "hunt";
            ai.chaseTargetId = bestVic.id;
            ai.chaseTimer = 7.0;
            bot.botWait = 0;
          }
        }
      }

      // Pelican Cosplay opportunistic hunt & danger evasion
      if (bot.role === "pelican_cosplay" && now > state.matchGraceUntil) {
        // Evade known high-suspicion killers
        var danger = null;
        for (var dng in state.players) {
          var dp2 = state.players[dng];
          if (dng !== bot.id && dp2.alive && (ai.suspicion[dng] || 0) >= 40 && distSq(bot.x, bot.z, dp2.x, dp2.z) < 36.0) {
            danger = dp2; break;
          }
        }
        if (danger && ai.state !== "flee") {
          startBotFlee(bot, danger.x, danger.z);
          bot.botWait = 0;
        } else if (ai.cosplayCd <= 0 && ai.state !== "cosplay_hunt" && ai.state !== "flee") {
          var bestCp = null, bestCpD2 = 132.0;
          for (var cpid in state.players) {
            var cp = state.players[cpid];
            if (cpid !== bot.id && cp.alive && !cp.cosplayed && canSeePoint(bot, cp.x, cp.z)) {
              var cd2 = distSq(bot.x, bot.z, cp.x, cp.z);
              if (cd2 < bestCpD2) { bestCpD2 = cd2; bestCp = cp; }
            }
          }
          if (bestCp) {
            ai.state = "cosplay_hunt";
            ai.chaseTargetId = bestCp.id;
            ai.chaseTimer = 6.5;
            bot.botWait = 0;
          }
        }
      }

      // Brief pause / waiting timer (e.g., initial disperse, patrol look-around, task stay)
      if (bot.botWait > 0) {
        bot.botWait -= dt;
        bot.vx = 0; bot.vz = 0;
        if (bot.botWait <= 0) {
          if (ai.state === "do_task") {
            ai.tasksSimulated++;
            if (ai.isFakeTask) ai.fakeTasksDone = (ai.fakeTasksDone || 0) + 1;
            ai.alibiHistory.push({
              roomName: getRoomNameAt(bot.x, bot.z),
              taskName: ai.targetTaskName || "社团任务",
              time: now
            });
            if (ai.alibiHistory.length > 6) ai.alibiHistory.shift();

            if (!ai.isFakeTask && fac === "good" && ai.targetTaskId) {
              var capLimit = humanGoodHasPendingTasks() ? Math.max(1, state.taskTotal - 2) : state.taskTotal;
              if (bot.botTaskCd <= 0 && (bot.tasksDoneCount || 0) < TASKS_PER_GOOD && state.taskDone < capLimit) {
                bot.botTaskCd = 16 + Math.random() * 10;
                processAuthoritativeAction(bot.id, { sub: "task_done", taskId: ai.targetTaskId });
                bot.botTaskPtr = (bot.botTaskPtr || 0) + 1;
              } else {
                ai.preferTaskNext = false;
              }
            }
            bot.botAtTask = false;
            assignNextBotObjective(bot);
          } else if (ai.state === "fix_sabotage") {
            if (state.sabotage.type === ai.sabFixType && state.sabotage.type) {
              bot.bubble = (state.sabotage.type === "lights") ? "电闸合上啦！恢复照明！" : ("节点" + (ai.sabFixNode || "A") + "音响已解除！");
              bot.bubbleUntil = now + 3200;
              processAuthoritativeAction(bot.id, { sub: "fix_sabotage", node: ai.sabFixNode || "A" });
            }
            assignNextBotObjective(bot);
          } else {
            assignNextBotObjective(bot);
          }
        }
        continue;
      }

      // ── State Execution ──
      if (ai.state === "report_body") {
        if (state.bodies.length === 0) {
          assignNextBotObjective(bot);
          continue;
        }
        var targetBody = state.bodies[0];
        var bestBD2 = distSq(bot.x, bot.z, targetBody.x, targetBody.z);
        for (var rbi = 1; rbi < state.bodies.length; rbi++) {
          var rd2 = distSq(bot.x, bot.z, state.bodies[rbi].x, state.bodies[rbi].z);
          if (rd2 < bestBD2) { bestBD2 = rd2; targetBody = state.bodies[rbi]; }
        }
        if (bestBD2 < 10.5) {
          ai.reportsDone++;
          var repRoom = getRoomNameAt(targetBody.x, targetBody.z);
          processAuthoritativeAction(bot.id, { sub: "report", reason: "在【" + repRoom + "】发现了倒地的 " + targetBody.name + "！" });
          return;
        }
        if (!ai.navPath || ai.navPath.length === 0) setBotPathTo(bot, targetBody.x, targetBody.z);
        moveBotAlongPath(bot, dt, 4.7, 2.5);
        continue;
      }

      if (ai.state === "hunt") {
        ai.chaseTimer -= dt;
        var tgt = state.players[ai.chaseTargetId];
        if (!tgt || !tgt.alive || ai.chaseTimer <= 0 || bot.botCd > 0) {
          assignNextBotObjective(bot);
          continue;
        }
        var hDist2 = distSq(bot.x, bot.z, tgt.x, tgt.z);
        if (hDist2 > 225.0) { assignNextBotObjective(bot); continue; }
        if (fac === "bad" && countWitnessesAround(bot, tgt) >= 2) {
          assignNextBotObjective(bot);
          continue;
        }
        if (hDist2 < 7.8) {
          if (bot.role === "sheriff_mio") {
            bot.botCd = 24;
            processAuthoritativeAction(bot.id, { sub: "kill", targetId: tgt.id, isSheriff: true });
            assignNextBotObjective(bot);
            continue;
          } else if (fac === "bad" && countWitnessesAround(bot, tgt) === 0) {
            bot.botCd = 26 + Math.random() * 10;
            ai.killsDone++;
            processAuthoritativeAction(bot.id, { sub: "kill", targetId: tgt.id, isSheriff: false });
            if (state.phase === "playing" && bot.alive) {
              startBotPostKillEscape(bot);
            }
            continue;
          }
        }
        ai.repathTimer = (ai.repathTimer || 0) - dt;
        if (ai.repathTimer <= 0 || !ai.navPath || ai.navPath.length === 0) {
          ai.repathTimer = 0.45;
          setBotPathTo(bot, tgt.x, tgt.z, true);
        }
        moveBotAlongPath(bot, dt, 4.7, 1.2);
        continue;
      }

      if (ai.state === "cosplay_hunt") {
        ai.chaseTimer -= dt;
        var ctgt = state.players[ai.chaseTargetId];
        if (!ctgt || !ctgt.alive || ctgt.cosplayed || ai.chaseTimer <= 0 || ai.cosplayCd > 0) {
          assignNextBotObjective(bot);
          continue;
        }
        var cDist2 = distSq(bot.x, bot.z, ctgt.x, ctgt.z);
        if (cDist2 < 8.5) {
          ai.cosplayCd = 20 + Math.random() * 8;
          processAuthoritativeAction(bot.id, { sub: "cosplay", targetId: ctgt.id });
          bot.bubble = "嘿嘿~套上吨酱玩偶服啦！";
          bot.bubbleUntil = now + 2800;
          startBotFlee(bot, ctgt.x, ctgt.z);
          continue;
        }
        ai.repathTimer = (ai.repathTimer || 0) - dt;
        if (ai.repathTimer <= 0 || !ai.navPath || ai.navPath.length === 0) {
          ai.repathTimer = 0.45;
          setBotPathTo(bot, ctgt.x, ctgt.z, true);
        }
        moveBotAlongPath(bot, dt, 4.6, 1.4);
        continue;
      }

      if (ai.state === "vent_escape") {
        ai.stateTimer -= dt;
        if (ai.stateTimer <= 0 || ai.ventTargetIdx < 0 || ai.ventTargetIdx >= VENTS.length) {
          startBotFlee(bot, bot.x, bot.z);
          continue;
        }
        var vReached = moveBotAlongPath(bot, dt, 4.9, 1.85);
        if (vReached) {
          // Travel strictly along the CONNECTED Goose Goose Duck vent network (`links`) to the farthest node!
          var entryV = VENTS[ai.ventTargetIdx];
          state.ventEffects[ai.ventTargetIdx] = now + 900;
          onVentWitnessCheck(bot, ai.ventTargetIdx, "enter");
          var links = (entryV && entryV.links && entryV.links.length) ? entryV.links : [0];
          var destIdx = links[0], maxFar = -1;
          for (var lki = 0; lki < links.length; lki++) {
            var candV = VENTS[links[lki]];
            var dFar = distSq(bot.x, bot.z, candV.x, candV.z) + Math.random() * 25;
            if (dFar > maxFar) { maxFar = dFar; destIdx = links[lki]; }
          }
          var destV = resolveWalkablePoint(VENTS[destIdx].x, VENTS[destIdx].z, false);
          bot.x = destV.x;
          bot.z = destV.z;
          state.ventEffects[destIdx] = now + 900;
          sendWs("gd_vent_fx", { ventIdx: destIdx, inVent: false });
          onVentWitnessCheck(bot, destIdx, "exit");
          ai.ventCd = 18 + Math.random() * 9;
          ai.ventsUsed = (ai.ventsUsed || 0) + 1;
          ai.alibiHistory.push({ roomName: getRoomNameAt(bot.x, bot.z), taskName: "整理器材", time: now });
          if (ai.alibiHistory.length > 6) ai.alibiHistory.shift();
          recordAiEvent("vent", bot.name, "经[" + (VENT_NET_META[entryV.net] ? VENT_NET_META[entryV.net].name : "暗道") + "]从 " + entryV.name + " 穿梭至 " + VENTS[destIdx].name);
          // Immediately fake a task or patrol calmly in the destination room to craft an alibi!
          assignNextBotObjective(bot);
        }
        continue;
      }

      if (ai.state === "buddy_follow") {
        ai.stateTimer -= dt;
        var bud = state.players[ai.buddyId];
        if (!bud || !bud.alive || bud.inVent || ai.stateTimer <= 0) {
          assignNextBotObjective(bot);
          continue;
        }
        var bd2 = distSq(bot.x, bot.z, bud.x, bud.z);
        if (bd2 < 7.0) {
          bot.vx = 0; bot.vz = 0;
          ai.trust[bud.id] = Math.min(35, (ai.trust[bud.id] || 0) + dt * 2.5);
        } else {
          ai.repathTimer = (ai.repathTimer || 0) - dt;
          if (ai.repathTimer <= 0 || !ai.navPath || ai.navPath.length === 0) {
            ai.repathTimer = 0.85;
            setBotPathTo(bot, bud.x, bud.z, true);
          }
          moveBotAlongPath(bot, dt, 4.35, 2.2);
        }
        continue;
      }

      if (ai.state === "flee") {
        ai.stateTimer -= dt;
        var fArr = moveBotAlongPath(bot, dt, 4.75, 1.8);
        if (fArr || ai.stateTimer <= 0) {
          ai.alibiHistory.push({ roomName: getRoomNameAt(bot.x, bot.z), taskName: "路过巡查", time: now });
          if (ai.alibiHistory.length > 6) ai.alibiHistory.shift();
          assignNextBotObjective(bot);
        }
        continue;
      }

      if (ai.state === "fix_sabotage") {
        if (!state.sabotage.type || state.sabotage.type !== ai.sabFixType) {
          assignNextBotObjective(bot);
          continue;
        }
        if (state.sabotage.type === "meltdown") {
          if (ai.sabFixNode === "A" && state.sabotage.ampA && !state.sabotage.ampB) {
            ai.sabFixNode = "B"; setBotPathTo(bot, AMP_FIX_POS_B.x, AMP_FIX_POS_B.z);
          } else if (ai.sabFixNode === "B" && state.sabotage.ampB && !state.sabotage.ampA) {
            ai.sabFixNode = "A"; setBotPathTo(bot, AMP_FIX_POS.x, AMP_FIX_POS.z);
          }
        }
        var fixArr = moveBotAlongPath(bot, dt, 4.7, 2.2);
        if (fixArr) {
          bot.botWait = 2.2 + Math.random() * 1.4;
          bot.bubble = (state.sabotage.type === "lights") ? "正在紧急合闸..." : ("正在关闭节点" + (ai.sabFixNode || "A") + "音响...");
          bot.bubbleUntil = now + 2600;
        }
        continue;
      }

      if (ai.state === "goto_task") {
        var tkArr = moveBotAlongPath(bot, dt, 4.25, 1.75);
        if (tkArr) {
          ai.state = "do_task";
          bot.botAtTask = true;
          if (ai.isFakeTask) {
            // Realistic 10~19s fake task stay so impostors blend in seamlessly like real human players!
            bot.botWait = (ai.persona === "master_actor" ? 11.5 : 9.5) + Math.random() * 8.0;
          } else if (bot.role === "tea_mugi") {
            bot.botWait = 9.0 + Math.random() * 8.0;
          } else {
            bot.botWait = 10.5 + Math.random() * 11.5;
          }
          recordAiEvent("task_start", bot.name, (ai.isFakeTask ? "假装做任务「" : "开始做任务「") + (ai.targetTaskName || "社团任务") + "」");
          if (Math.random() < 0.65 && ai.targetTaskName) {
            bot.bubble = ai.targetTaskName + "中...";
            bot.bubbleUntil = now + 3000;
          }
        }
        continue;
      }

      if (ai.state === "bait") {
        ai.stateTimer -= dt;
        var bArr = moveBotAlongPath(bot, dt, 4.35, 2.0);
        if (bArr || ai.stateTimer <= 0) {
          bot.bubble = "唔…我只是路过看看啦…";
          bot.bubbleUntil = now + 2800;
          bot.botWait = 1.6 + Math.random() * 1.5;
          ai.state = "patrol";
        }
        continue;
      }

      // Default: "patrol"
      var pArr = moveBotAlongPath(bot, dt, 4.2, 1.8);
      if (pArr) {
        ai.alibiHistory.push({ roomName: getRoomNameAt(bot.x, bot.z), taskName: "巡逻观察", time: now });
        if (ai.alibiHistory.length > 6) ai.alibiHistory.shift();
        bot.botWait = 1.2 + Math.random() * 1.8;
      }
    }
  }

  // ── 8. Three.js 2.5D Upgraded Schoolhouse Art + PSP 3D Characters + 2D Fallback ─
  var renderer3D = null, scene3D = null, camera3D = null;
  var use2DFallback = false;
  var canvas2D = null, ctx2D = null;
  var spriteTextures = {};
  var spriteImages2D = {};
  var pspModelCache = {};
  var softShadowTex = null;
  var playerMeshes = {};
  var bodyMeshes = {};
  var taskBeacons = [];
  var lockedDoorMeshes = [];
  var ventMeshes = [];
  var ampNodeBBeacon = null;
  var sakuraPetals3D = [];
  var sakuraPetals2D = [];
  var elecBeaconLight = null;
  var ambientLight = null, hemiLight = null, dirLight = null, rimLight = null;
  var navArrowMesh = null;
  var lastViewW = 0, lastViewH = 0, lastDpr = 0, lastFrustum = 0;

  var PSP_CHAR_SCALE = 0.062;
  var PSP_ARM_DROP = 1.15;

  function getTargetFrustum() {
    if (state.settings.zoomMode === "near") return 8.6;
    if (state.settings.zoomMode === "wide") return 13.8;
    return 10.8;
  }

  function getViewportDims() {
    var wrap = document.getElementById("stage-wrap");
    var w = (wrap && wrap.clientWidth > 60) ? wrap.clientWidth : (window.innerWidth || document.documentElement.clientWidth || 844);
    var h = (wrap && wrap.clientHeight > 60) ? wrap.clientHeight : (window.innerHeight || document.documentElement.clientHeight || 390);
    if (window.visualViewport && window.visualViewport.width > 60 && window.visualViewport.height > 60) {
      w = Math.max(w, Math.round(window.visualViewport.width));
      h = Math.max(h, Math.round(window.visualViewport.height));
    }
    return { w: Math.max(100, Math.round(w)), h: Math.max(100, Math.round(h)) };
  }

  function syncModalLayout(dims) {
    var d = dims || getViewportDims();
    var vh = (d && d.h > 60) ? d.h : (window.innerHeight || 390);
    var padY = vh <= 450 ? 16 : 24;
    var maxH = Math.max(120, Math.min(vh - padY, Math.round(vh * 0.92)));
    var minH = vh >= 280 ? Math.min(220, maxH) : 0;
    var cards = document.querySelectorAll(".panel-card");
    for (var i = 0; i < cards.length; i++) {
      cards[i].style.maxHeight = maxH + "px";
      cards[i].style.minHeight = minH > 0 ? (minH + "px") : "";
    }
  }

  function syncViewportSize(force) {
    var dims = getViewportDims();
    syncModalLayout(dims);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var frustum = getTargetFrustum();
    if (!force && dims.w === lastViewW && dims.h === lastViewH && dpr === lastDpr && frustum === lastFrustum) {
      return;
    }
    lastViewW = dims.w;
    lastViewH = dims.h;
    lastDpr = dpr;
    lastFrustum = frustum;

    if (use2DFallback && canvas2D) {
      canvas2D.width = dims.w;
      canvas2D.height = dims.h;
    } else if (renderer3D && camera3D) {
      var aspect = dims.w / Math.max(1, dims.h);
      camera3D.left = -frustum * aspect;
      camera3D.right = frustum * aspect;
      camera3D.top = frustum;
      camera3D.bottom = -frustum;
      camera3D.near = -140;
      camera3D.far = 260;
      camera3D.updateProjectionMatrix();
      renderer3D.setPixelRatio(dpr);
      renderer3D.setSize(dims.w, dims.h, false);
      renderer3D.setViewport(0, 0, dims.w, dims.h);
    }
  }

  window.__httForceResize = function () {
    syncViewportSize(true);
  };

  function makeProceduralChibiDataURL(cInfo, pose) {
    var cv = document.createElement("canvas");
    cv.width = 160; cv.height = 196;
    var g = cv.getContext("2d");
    var legOff = pose === 1 ? -6 : (pose === 2 ? 6 : 0);
    g.fillStyle = cInfo.hair;
    if (cInfo.key === "sawako") {
      g.beginPath(); g.ellipse(80, 96, 44, 58, 0, 0, Math.PI * 2); g.fill();
    } else if (cInfo.key === "ui") {
      g.beginPath(); g.arc(80, 62, 42, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(42, 92, 14, 10, -0.4, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(118, 92, 14, 10, 0.4, 0, Math.PI * 2); g.fill();
    } else if (cInfo.key === "nodoka") {
      g.beginPath(); g.arc(80, 62, 40, 0, Math.PI * 2); g.fill();
      g.fillRect(42, 62, 76, 36);
    } else {
      g.beginPath(); g.arc(80, 60, 40, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = cInfo.key === "sawako" ? "#ffe4d6" : "#f8fafc";
    g.fillRect(58, 148 + legOff, 14, 28);
    g.fillRect(88, 148 - legOff, 14, 28);
    g.fillStyle = cInfo.key === "sawako" ? "#7f1d1d" : "#451a03";
    g.fillRect(55, 172 + legOff, 20, 10);
    g.fillRect(85, 172 - legOff, 20, 10);
    if (cInfo.key === "sawako") {
      g.fillStyle = "#581c87";
      g.beginPath(); g.moveTo(50, 126); g.lineTo(110, 126); g.lineTo(118, 160); g.lineTo(42, 160); g.closePath(); g.fill();
      g.fillStyle = "#f8fafc"; g.fillRect(46, 92, 68, 44);
      g.fillStyle = "#7e22ce"; g.fillRect(66, 94, 28, 38);
    } else {
      g.fillStyle = "#475569";
      g.beginPath(); g.moveTo(50, 126); g.lineTo(110, 126); g.lineTo(118, 154); g.lineTo(42, 154); g.closePath(); g.fill();
      g.fillStyle = "#1e3a5f"; g.fillRect(48, 92, 64, 40);
      g.fillStyle = "#ffffff";
      g.beginPath(); g.moveTo(64, 92); g.lineTo(96, 92); g.lineTo(80, 112); g.closePath(); g.fill();
      g.fillStyle = cInfo.key === "ui" ? "#fb923c" : "#dc2626";
      g.beginPath(); g.arc(80, 102, 7, 0, Math.PI * 2); g.fill();
      if (cInfo.key === "nodoka") {
        g.fillStyle = "#dc2626"; g.fillRect(46, 108, 12, 10);
        g.fillStyle = "#facc15"; g.fillRect(48, 112, 8, 2);
      }
    }
    g.fillStyle = "#ffeadc";
    g.beginPath(); g.arc(80, 66, 30, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(251, 113, 133, 0.35)";
    g.beginPath(); g.ellipse(60, 74, 6, 3.5, 0, 0, Math.PI * 2); g.ellipse(100, 74, 6, 3.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = cInfo.hair;
    g.beginPath(); g.arc(80, 48, 32, Math.PI, Math.PI * 2); g.fill();
    g.fillRect(52, 44, 56, 14);
    g.fillStyle = "rgba(255,255,255,0.28)";
    g.beginPath(); g.ellipse(68, 38, 12, 4, -0.2, 0, Math.PI * 2); g.ellipse(94, 38, 10, 4, 0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = cInfo.key === "ui" ? "#9a3412" : (cInfo.key === "sawako" ? "#451a03" : "#3b0764");
    g.beginPath(); g.ellipse(67, 68, 5, 6.5, 0, 0, Math.PI * 2); g.ellipse(93, 68, 5, 6.5, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffffff";
    g.beginPath(); g.arc(65, 65, 2.3, 0, Math.PI * 2); g.arc(91, 65, 2.3, 0, Math.PI * 2); g.fill();
    g.strokeStyle = "#b45309"; g.lineWidth = 2;
    g.beginPath(); g.arc(80, 76, 5, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
    if (cInfo.key === "sawako") {
      g.strokeStyle = "#dc2626"; g.lineWidth = 2.6;
      g.strokeRect(56, 61, 20, 13); g.strokeRect(84, 61, 20, 13);
      g.beginPath(); g.moveTo(76, 67); g.lineTo(84, 67); g.stroke();
    } else if (cInfo.key === "nodoka") {
      g.strokeStyle = "#e11d48"; g.lineWidth = 2.8;
      g.beginPath();
      g.moveTo(57, 73); g.lineTo(75, 73); g.lineTo(75, 65);
      g.moveTo(85, 65); g.lineTo(85, 73); g.lineTo(103, 73);
      g.moveTo(75, 69); g.lineTo(85, 69);
      g.stroke();
    }
    return cv.toDataURL("image/png");
  }

  function loadCharImages2D() {
    var atlas = window.HTT_CHIBI_SPRITES || {};
    for (var i = 0; i < CHAR_CATALOG.length; i++) {
      var c = CHAR_CATALOG[i];
      var src = (atlas[c.key] && atlas[c.key].idle) ? atlas[c.key].idle : makeProceduralChibiDataURL(c, 0);
      var img = new Image();
      img.src = src;
      spriteImages2D[c.key] = img;
    }
    sakuraPetals2D = [];
    for (var pi = 0; pi < 36; pi++) {
      sakuraPetals2D.push({
        x: (Math.random() - 0.5) * 84,
        z: (Math.random() - 0.5) * 62,
        vx: 0.45 + Math.random() * 0.65,
        vz: 0.35 + Math.random() * 0.55,
        ph: Math.random() * Math.PI * 2,
        sz: 0.24 + Math.random() * 0.16
      });
    }
  }

  function initRenderer() {
    var container = document.getElementById("stage-wrap");
    var force2D = (params.mode === "2d" || state.platform === "ios6" || typeof window.THREE === "undefined");
    if (!force2D) {
      try {
        renderer3D = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
        renderer3D.setClearColor(0x283a4e, 1);
        container.appendChild(renderer3D.domElement);
        buildThreeScene();
      } catch (e) {
        if (window.console && console.error) console.error("Three.js init error:", e);
        renderer3D = null;
        use2DFallback = true;
      }
    } else {
      use2DFallback = true;
    }

    if (use2DFallback) {
      container.innerHTML = "";
      canvas2D = document.createElement("canvas");
      canvas2D.style.width = "100%";
      canvas2D.style.height = "100%";
      container.appendChild(canvas2D);
      ctx2D = canvas2D.getContext("2d");
      loadCharImages2D();
    }

    syncViewportSize(true);
    setTimeout(function () { syncViewportSize(true); }, 120);
    setTimeout(function () { syncViewportSize(true); }, 420);

    var onResizeEvt = function () { syncViewportSize(true); };
    window.addEventListener("resize", onResizeEvt);
    window.addEventListener("orientationchange", function () {
      syncViewportSize(true);
      setTimeout(function () { syncViewportSize(true); }, 100);
      setTimeout(function () { syncViewportSize(true); }, 320);
      setTimeout(function () { syncViewportSize(true); }, 650);
    });
    if (window.visualViewport && window.visualViewport.addEventListener) {
      window.visualViewport.addEventListener("resize", onResizeEvt);
    }
  }

  // ── 8A. PSP K-ON! Ho-kago Live!! SD 3D Character Decoder & Articulation (ES5) ──
  function pspB64ToBytes(b64) {
    var bin = window.atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function decodePspMeshPart(part) {
    var pb = pspB64ToBytes(part.p);
    var pv = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
    var pos = new Float32Array(part.nv * 3);
    for (var i = 0; i < pos.length; i++) pos[i] = pv.getInt16(i * 2, true) / 100.0;

    var ub = pspB64ToBytes(part.u);
    var uvView = new DataView(ub.buffer, ub.byteOffset, ub.byteLength);
    var uvs = new Float32Array(part.nv * 2);
    for (var j = 0; j < uvs.length; j++) uvs[j] = uvView.getUint16(j * 2, true) / 65535.0;

    var ib = pspB64ToBytes(part.i);
    var iv = new DataView(ib.buffer, ib.byteOffset, ib.byteLength);
    var idx = new Uint16Array(part.nt * 3);
    for (var k = 0; k < idx.length; k++) idx[k] = iv.getUint16(k * 2, true);

    var skin = part.s ? pspB64ToBytes(part.s) : null;
    return { pos: pos, uvs: uvs, idx: idx, skin: skin, nv: part.nv };
  }

  function rotPspPoint(x, y, z, cx, cy, cz, rz, rx) {
    var dx = x - cx, dy = y - cy, dz = z - cz;
    var czr = Math.cos(rz), szr = Math.sin(rz);
    var x1 = dx * czr - dy * szr;
    var y1 = dx * szr + dy * czr;
    var cxr = Math.cos(rx), sxr = Math.sin(rx);
    var y2 = y1 * cxr - dz * sxr;
    var z2 = y1 * sxr + dz * cxr;
    return [x1 + cx, y2 + cy, z2 + cz];
  }

  function applyPspBodyPose(basePos, skin, joints, dstPos, armDrop, swingL, swingR, legL, legR) {
    var rSh = joints.rSh, lSh = joints.lSh, rHip = joints.rHip, lHip = joints.lHip;
    var nv = basePos.length / 3;
    for (var v = 0; v < nv; v++) {
      var bx = basePos[v * 3], by = basePos[v * 3 + 1], bz = basePos[v * 3 + 2];
      var b0 = skin[v * 3], b1 = skin[v * 3 + 1], w0 = skin[v * 3 + 2] / 255.0;
      var w1 = 1.0 - w0;
      var rx = 0, ry = 0, rz = 0;
      for (var pass = 0; pass < 2; pass++) {
        var b = (pass === 0) ? b0 : b1;
        var w = (pass === 0) ? w0 : w1;
        if (w <= 0.001) continue;
        var pt;
        if (b === 1 || b === 2) {
          pt = rotPspPoint(bx, by, bz, rSh[0], rSh[1], rSh[2], armDrop, swingR);
        } else if (b === 3 || b === 4) {
          pt = rotPspPoint(bx, by, bz, lSh[0], lSh[1], lSh[2], -armDrop, swingL);
        } else if (b === 5) {
          pt = rotPspPoint(bx, by, bz, rHip[0], rHip[1], rHip[2], 0, legR);
        } else if (b === 6) {
          pt = rotPspPoint(bx, by, bz, lHip[0], lHip[1], lHip[2], 0, legL);
        } else {
          pt = [bx, by, bz];
        }
        rx += pt[0] * w;
        ry += pt[1] * w;
        rz += pt[2] * w;
      }
      dstPos[v * 3] = rx;
      dstPos[v * 3 + 1] = ry;
      dstPos[v * 3 + 2] = rz;
    }
  }

  function getCachedPspModel(charKey) {
    if (!window.HTT_PSP_MODELS || !window.DataView || !window.Uint8Array) return null;
    var key = window.HTT_PSP_MODELS[charKey] ? charKey : "yui";
    if (pspModelCache[key]) return pspModelCache[key];
    var raw = window.HTT_PSP_MODELS[key];
    if (!raw) return null;

    var loader = new THREE.TextureLoader();
    function makePspTex(url) {
      var t = loader.load(url);
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearFilter;
      return t;
    }

    var faceDec = decodePspMeshPart(raw.face);
    var hairDec = decodePspMeshPart(raw.hair);
    var bodyDec = decodePspMeshPart(raw.body);

    // Offset face & hair vertices relative to neck pivot for natural head bob/tilt
    var nk = raw.joints.neck;
    var faceRel = new Float32Array(faceDec.pos.length);
    for (var fi = 0; fi < faceDec.nv; fi++) {
      faceRel[fi * 3]     = faceDec.pos[fi * 3]     - nk[0];
      faceRel[fi * 3 + 1] = faceDec.pos[fi * 3 + 1] - nk[1];
      faceRel[fi * 3 + 2] = faceDec.pos[fi * 3 + 2] - nk[2];
    }
    var hairRel = new Float32Array(hairDec.pos.length);
    for (var hi = 0; hi < hairDec.nv; hi++) {
      hairRel[hi * 3]     = hairDec.pos[hi * 3]     - nk[0];
      hairRel[hi * 3 + 1] = hairDec.pos[hi * 3 + 1] - nk[1];
      hairRel[hi * 3 + 2] = hairDec.pos[hi * 3 + 2] - nk[2];
    }

    var faceGeo = new THREE.BufferGeometry();
    faceGeo.setAttribute("position", new THREE.BufferAttribute(faceRel, 3));
    faceGeo.setAttribute("uv", new THREE.BufferAttribute(faceDec.uvs, 2));
    faceGeo.setIndex(new THREE.BufferAttribute(faceDec.idx, 1));
    faceGeo.computeVertexNormals();

    var hairGeo = new THREE.BufferGeometry();
    hairGeo.setAttribute("position", new THREE.BufferAttribute(hairRel, 3));
    hairGeo.setAttribute("uv", new THREE.BufferAttribute(hairDec.uvs, 2));
    hairGeo.setIndex(new THREE.BufferAttribute(hairDec.idx, 1));
    hairGeo.computeVertexNormals();

    var cached = {
      key: key,
      joints: raw.joints,
      faceGeo: faceGeo,
      hairGeo: hairGeo,
      bodyDec: bodyDec,
      texFace: makePspTex(raw.tex.face),
      texHair: makePspTex(raw.tex.hair),
      texBody: makePspTex(raw.tex.body)
    };
    pspModelCache[key] = cached;
    return cached;
  }

  function makeTonchanSuit3D() {
    var g = new THREE.Group();
    var mShell = new THREE.MeshLambertMaterial({ color: 0x16a34a });
    var mBelly = new THREE.MeshLambertMaterial({ color: 0xfef08a });
    var mSkin = new THREE.MeshLambertMaterial({ color: 0x4ade80 });
    var mEye = new THREE.MeshBasicMaterial({ color: 0x111827 });
    var mBlush = new THREE.MeshBasicMaterial({ color: 0xfb7185 });
    var body = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 14), mShell);
    body.scale.set(1.0, 1.15, 0.92);
    body.position.set(0, 1.38, -0.05);
    g.add(body);
    var belly = new THREE.Mesh(new THREE.SphereGeometry(0.76, 14, 12), mBelly);
    belly.scale.set(0.92, 1.05, 0.55);
    belly.position.set(0, 1.32, 0.48);
    g.add(belly);
    var head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 14, 12), mSkin);
    head.position.set(0, 2.48, 0.25);
    g.add(head);
    var e1 = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), mEye);
    e1.position.set(-0.22, 2.55, 0.78); g.add(e1);
    var e2 = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), mEye);
    e2.position.set( 0.22, 2.55, 0.78); g.add(e2);
    var b1 = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), mBlush);
    b1.position.set(-0.34, 2.42, 0.72); g.add(b1);
    var b2 = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), mBlush);
    b2.position.set( 0.34, 2.42, 0.72); g.add(b2);
    var f1 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.55, 10), mSkin);
    f1.position.set(-0.42, 0.30, 0.08); g.add(f1);
    var f2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.55, 10), mSkin);
    f2.position.set( 0.42, 0.30, 0.08); g.add(f2);
    return g;
  }

  function createPspRigInstance(charKey, tintHex) {
    var cached = getCachedPspModel(charKey);
    if (!cached) return null;
    var visual = new THREE.Group();
    visual.scale.set(PSP_CHAR_SCALE, PSP_CHAR_SCALE, PSP_CHAR_SCALE);

    var matColor = tintHex ? new THREE.Color(tintHex) : new THREE.Color(0xfefcf8);
    var matEmissive = new THREE.Color(0x16120e);
    var matFace = new THREE.MeshLambertMaterial({ map: cached.texFace, color: matColor, emissive: matEmissive, side: THREE.DoubleSide });
    var matHair = new THREE.MeshLambertMaterial({ map: cached.texHair, color: matColor, emissive: matEmissive, side: THREE.DoubleSide });
    var matBody = new THREE.MeshLambertMaterial({ map: cached.texBody, color: matColor, emissive: matEmissive, side: THREE.DoubleSide });

    var nk = cached.joints.neck;
    var headGroup = new THREE.Group();
    headGroup.position.set(nk[0], nk[1], nk[2]);
    headGroup.add(new THREE.Mesh(cached.faceGeo, matFace));
    headGroup.add(new THREE.Mesh(cached.hairGeo, matHair));
    visual.add(headGroup);

    var bodyPos = new Float32Array(cached.bodyDec.pos.length);
    applyPspBodyPose(cached.bodyDec.pos, cached.bodyDec.skin, cached.joints, bodyPos, PSP_ARM_DROP, 0, 0, 0, 0);
    var bodyGeo = new THREE.BufferGeometry();
    var bodyPosAttr = new THREE.BufferAttribute(bodyPos, 3);
    bodyGeo.setAttribute("position", bodyPosAttr);
    bodyGeo.setAttribute("uv", new THREE.BufferAttribute(cached.bodyDec.uvs, 2));
    bodyGeo.setIndex(new THREE.BufferAttribute(cached.bodyDec.idx, 1));
    bodyGeo.computeVertexNormals();
    var bodyMesh = new THREE.Mesh(bodyGeo, matBody);
    visual.add(bodyMesh);

    return {
      charKey: cached.key,
      cached: cached,
      visual: visual,
      headGroup: headGroup,
      bodyMesh: bodyMesh,
      bodyPos: bodyPos,
      bodyPosAttr: bodyPosAttr,
      mats: [matFace, matHair, matBody]
    };
  }

  function loadCharTextures() {
    var loader = new THREE.TextureLoader();
    var atlas = window.HTT_CHIBI_SPRITES || {};
    for (var i = 0; i < CHAR_CATALOG.length; i++) {
      var c = CHAR_CATALOG[i];
      var src = atlas[c.key];
      if (src) {
        spriteTextures[c.key] = {
          idle: loader.load(src.idle),
          walkL: [loader.load(src.walkL[0]), loader.load(src.walkL[1]), loader.load(src.walkL[2]), loader.load(src.walkL[3])],
          walkR: [loader.load(src.walkR[0]), loader.load(src.walkR[1]), loader.load(src.walkR[2]), loader.load(src.walkR[3])]
        };
      } else {
        var t0 = loader.load(makeProceduralChibiDataURL(c, 0));
        var t1 = loader.load(makeProceduralChibiDataURL(c, 1));
        var t2 = loader.load(makeProceduralChibiDataURL(c, 2));
        spriteTextures[c.key] = { idle: t0, walkL: [t1, t0, t2, t0], walkR: [t1, t0, t2, t0] };
      }
    }
    softShadowTex = makeCanvasTex(64, 64, function (g, w, h) {
      var grd = g.createRadialGradient(32, 32, 4, 32, 32, 30);
      grd.addColorStop(0, "rgba(15, 23, 42, 0.50)");
      grd.addColorStop(0.55, "rgba(15, 23, 42, 0.24)");
      grd.addColorStop(1, "rgba(15, 23, 42, 0.0)");
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    });
    // Pre-warm PSP 3D character models for all 8 characters synchronously
    if (window.HTT_PSP_MODELS) {
      for (var pi = 0; pi < CHAR_CATALOG.length; pi++) {
        getCachedPspModel(CHAR_CATALOG[pi].key);
      }
    }
  }

  // Procedural Canvas Textures for Rich Non-Boxy Toyosato Schoolhouse Visuals
  function makeCanvasTex(w, h, drawFn, repX, repY) {
    var cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    var g = cv.getContext("2d");
    drawFn(g, w, h);
    var tex = new THREE.CanvasTexture(cv);
    if (repX || repY) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repX || 1, repY || 1);
    }
    return tex;
  }

  function buildThreeScene() {
    scene3D = new THREE.Scene();
    var dims = getViewportDims();
    var aspect = dims.w / Math.max(1, dims.h);
    var frustum = getTargetFrustum();
    camera3D = new THREE.OrthographicCamera(-frustum * aspect, frustum * aspect, frustum, -frustum, -140, 260);

    // Warm Golden-Hour Kyoto-Animation Toyosato Lighting (balanced for vibrant PSP anime models!)
    ambientLight = new THREE.AmbientLight(0xfff1dc, 0.46);
    scene3D.add(ambientLight);
    hemiLight = new THREE.HemisphereLight(0xfff8eb, 0x4c5d78, 0.44);
    scene3D.add(hemiLight);
    dirLight = new THREE.DirectionalLight(0xffe0ad, 0.62);
    dirLight.position.set(24, 38, 22);
    scene3D.add(dirLight);
    rimLight = new THREE.DirectionalLight(0xdbeafe, 0.22);
    rimLight.position.set(-22, 18, -18);
    scene3D.add(rimLight);

    loadCharTextures();

    // ── A. Extended Scenic Campus Grounds (Springtime Sakuragaoka Lawn & Stone Courtyard) ──
    var lawnTex = makeCanvasTex(256, 256, function (g, w, h) {
      g.fillStyle = "#4d7d4e"; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 65; i++) {
        g.fillStyle = (i % 3 === 0) ? "rgba(116,184,102,0.28)" : ((i % 3 === 1) ? "rgba(44,96,52,0.24)" : "rgba(251,207,232,0.22)");
        g.beginPath();
        g.arc((i * 53 + 17) % w, (i * 89 + 29) % h, (i % 3 === 2) ? 4 : (12 + (i % 10)), 0, Math.PI * 2);
        g.fill();
      }
    }, 10, 8);
    var outerGround = new THREE.Mesh(new THREE.PlaneGeometry(184, 154), new THREE.MeshLambertMaterial({ map: lawnTex }));
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.set(0, -0.14, 0);
    scene3D.add(outerGround);

    // Warm Sandstone Perimeter Walkway framing the Toyosato Schoolhouse
    var stoneTex = makeCanvasTex(256, 256, function (g, w, h) {
      g.fillStyle = "#9b9387"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#766e64"; g.lineWidth = 2;
      for (var y = 0; y < h; y += 32) {
        var rowOff = ((y / 32) % 2) * 16;
        for (var x = -16; x < w; x += 32) {
          g.fillStyle = (((x + y) / 32) % 2 === 0) ? "#a79f92" : "#91897d";
          g.fillRect(x + rowOff + 1, y + 1, 30, 30);
          g.strokeRect(x + rowOff, y, 32, 32);
        }
      }
    }, 12, 10);
    var stoneApron = new THREE.Mesh(new THREE.PlaneGeometry(92, 70), new THREE.MeshLambertMaterial({ map: stoneTex }));
    stoneApron.rotation.x = -Math.PI / 2;
    stoneApron.position.set(0, -0.07, -1);
    scene3D.add(stoneApron);

    // ── B. 9 High-Resolution Bespoke Procedural Room Floor Textures (512px!) ──
    var woodTex = makeCanvasTex(512, 512, function (g, w, h) {
      g.fillStyle = "#ba8652"; g.fillRect(0, 0, w, h);
      var pColors = ["#c48f58", "#b47f4a", "#bf8a54", "#ac7642"];
      for (var py = 0; py < h; py += 32) {
        var row = py / 32;
        g.fillStyle = pColors[row % 4];
        g.fillRect(0, py, w, 30);
        // Subtle sunlit sheen band
        g.fillStyle = "rgba(255, 245, 220, 0.08)";
        g.fillRect(0, py + 3, w, 8);
        // Flowing cedar wood grain curves
        g.strokeStyle = "rgba(105, 62, 26, 0.22)"; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(0, py + 9); g.bezierCurveTo(140, py + 4, 340, py + 15, w, py + 9); g.stroke();
        g.beginPath(); g.moveTo(0, py + 21); g.bezierCurveTo(180, py + 27, 360, py + 16, w, py + 21); g.stroke();
        // Plank seams & staggered end-joints
        g.fillStyle = "#764b24"; g.fillRect(0, py + 30, w, 2);
        var jx1 = (row * 97 + 64) % w;
        var jx2 = (jx1 + 256) % w;
        g.fillRect(jx1, py, 2, 30);
        g.fillRect(jx2, py, 2, 30);
      }
    }, 5, 4);

    var corrTex = makeCanvasTex(512, 512, function (g, w, h) {
      g.fillStyle = "#ab8056"; g.fillRect(0, 0, w, h);
      for (var cy = 0; cy < h; cy += 24) {
        g.fillStyle = ((cy / 24) % 2 === 0) ? "#b88c61" : "#a3784e";
        g.fillRect(0, cy, w, 22);
        g.fillStyle = "rgba(255,248,225,0.12)"; g.fillRect(0, cy + 3, w, 6);
        g.fillStyle = "#6e4b28"; g.fillRect(0, cy + 22, w, 2);
      }
      // Subtle floorboard reflection strips along corridor
      var gl = g.createLinearGradient(0, 0, 0, h);
      gl.addColorStop(0, "rgba(254,243,199,0.14)");
      gl.addColorStop(0.5, "rgba(254,243,199,0.0)");
      gl.addColorStop(1, "rgba(15,23,42,0.10)");
      g.fillStyle = gl; g.fillRect(0, 0, w, h);
    }, 4, 3);

    var hallTex = makeCanvasTex(512, 384, function (g, w, h) {
      // Toyosato warm herringbone marble-framed parquet + crimson ceremonial runner + ornate stair landing
      g.fillStyle = "#b09474"; g.fillRect(0, 0, w, h);
      for (var y = 0; y < h; y += 24) {
        for (var x = 0; x < w; x += 24) {
          g.fillStyle = (((x + y) / 24) % 2 === 0) ? "#b99e7d" : "#a78b6b";
          g.fillRect(x, y, 23, 23);
        }
      }
      // Cream marble decorative inlay border
      g.strokeStyle = "#ede4d3"; g.lineWidth = 12; g.strokeRect(18, 18, w - 36, h - 36);
      g.strokeStyle = "#8a6d4f"; g.lineWidth = 2; g.strokeRect(25, 25, w - 50, h - 50);
      // Royal crimson carpet runners + woven gold filigree edges
      g.fillStyle = "#8c1d2b"; g.fillRect(w / 2 - 48, 0, 96, h); g.fillRect(0, h / 2 - 40, w, 80);
      g.fillStyle = "#a32435"; g.fillRect(w / 2 - 36, 0, 72, h); g.fillRect(0, h / 2 - 28, w, 56);
      g.strokeStyle = "#facc15"; g.lineWidth = 3;
      g.strokeRect(w / 2 - 42, 2, 84, h - 4); g.strokeRect(2, h / 2 - 34, w - 4, 68);
      // Central brass compass medallion around statue base
      g.strokeStyle = "rgba(250,204,21,0.75)"; g.lineWidth = 4;
      g.beginPath(); g.arc(w / 2, h / 2, 68, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(w / 2, h / 2, 58, 0, Math.PI * 2); g.stroke();
    });

    var pgTex = makeCanvasTex(512, 384, function (g, w, h) {
      g.fillStyle = "#4d9150"; g.fillRect(0, 0, w, h);
      function roundTrack(pad, strokeCol, fillCol, lw) {
        var r = 74 - pad * 0.45;
        if (r < 24) r = 24;
        var x1 = pad, y1 = pad, x2 = w - pad, y2 = h - pad;
        g.beginPath();
        g.moveTo(x1 + r, y1); g.lineTo(x2 - r, y1);
        g.arcTo(x2, y1, x2, y1 + r, r); g.lineTo(x2, y2 - r);
        g.arcTo(x2, y2, x2 - r, y2, r); g.lineTo(x1 + r, y2);
        g.arcTo(x1, y2, x1, y2 - r, r); g.lineTo(x1, y1 + r);
        g.arcTo(x1, y1, x1 + r, y1, r); g.closePath();
        if (fillCol) { g.fillStyle = fillCol; g.fill(); }
        if (strokeCol) { g.strokeStyle = strokeCol; g.lineWidth = lw || 3; g.stroke(); }
      }
      roundTrack(12, "rgba(255,255,255,0.75)", "#c45f47", 3);
      roundTrack(26, "rgba(255,255,255,0.55)", null, 1.8);
      roundTrack(40, "rgba(255,255,255,0.55)", null, 1.8);
      roundTrack(54, "rgba(255,255,255,0.82)", "#3e9144", 3);
      // Start/finish white chalk line on south straight
      g.fillStyle = "rgba(255,255,255,0.85)";
      g.fillRect(w / 2 - 2, h - 54, 5, 42);
      // Striped mowed soccer field inside track
      g.save();
      roundTrack(56, null, null, 0);
      g.clip();
      for (var sx = 56; sx < w - 56; sx += 36) {
        g.fillStyle = (((sx / 36) | 0) % 2 === 0) ? "#4fa855" : "#3f9145";
        g.fillRect(sx, 56, 36, h - 112);
      }
      g.restore();
      // Crisp white soccer pitch lines
      g.strokeStyle = "rgba(255,255,255,0.94)"; g.lineWidth = 3.2;
      g.strokeRect(86, 78, w - 172, h - 156);
      g.beginPath(); g.moveTo(w / 2, 78); g.lineTo(w / 2, h - 78); g.stroke();
      g.beginPath(); g.arc(w / 2, h / 2, 38, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#ffffff"; g.beginPath(); g.arc(w / 2, h / 2, 4, 0, Math.PI * 2); g.fill();
      g.strokeRect(86, h / 2 - 46, 40, 92);
      g.strokeRect(w - 126, h / 2 - 46, 40, 92);
    });

    var chkTex = makeCanvasTex(512, 512, function (g, w, h) {
      for (var ty = 0; ty < 8; ty++) {
        for (var tx = 0; tx < 8; tx++) {
          var even = ((tx + ty) % 2 === 0);
          g.fillStyle = even ? "#efe1ca" : "#cfa97e";
          g.fillRect(tx * 64, ty * 64, 64, 64);
          g.fillStyle = even ? "rgba(255,255,255,0.22)" : "rgba(255,245,220,0.10)";
          g.fillRect(tx * 64 + 4, ty * 64 + 4, 56, 12);
          g.strokeStyle = "rgba(120,86,52,0.26)"; g.lineWidth = 2;
          g.strokeRect(tx * 64, ty * 64, 64, 64);
        }
      }
    }, 3, 2);

    var stgTex = makeCanvasTex(512, 384, function (g, w, h) {
      // Plush royal crimson theater carpet + woven gold aisle + polished cedar concert stage
      g.fillStyle = "#6c1c28"; g.fillRect(0, 0, w, h);
      for (var cy = 0; cy < h; cy += 16) {
        g.fillStyle = "rgba(255,200,150,0.03)"; g.fillRect(220, cy, w - 220, 4);
      }
      g.fillStyle = "#8f2737"; g.fillRect(220, h / 2 - 38, w - 220, 76);
      g.fillStyle = "#facc15"; g.fillRect(220, h / 2 - 40, w - 220, 5); g.fillRect(220, h / 2 + 35, w - 220, 5);
      // Warm cedar concert stage on left
      g.fillStyle = "#9c643b"; g.fillRect(0, 0, 214, h);
      for (var py = 0; py < h; py += 20) {
        g.fillStyle = ((py / 20) % 2 === 0) ? "#a66c41" : "#915b34";
        g.fillRect(0, py, 214, 18);
        g.fillStyle = "rgba(255,244,214,0.09)"; g.fillRect(0, py + 2, 214, 4);
      }
      g.fillStyle = "#facc15"; g.fillRect(208, 0, 12, h);
      for (var fy = 32; fy < h; fy += 54) {
        g.fillStyle = "rgba(254,240,138,0.42)"; g.beginPath(); g.arc(214, fy, 12, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#fef9c3"; g.beginPath(); g.arc(214, fy, 6, 0, Math.PI * 2); g.fill();
      }
    });

    var tileTex = makeCanvasTex(512, 512, function (g, w, h) {
      g.fillStyle = "#475262"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#313b47"; g.lineWidth = 3;
      for (var y = 0; y < h; y += 64) {
        for (var x = 0; x < w; x += 64) {
          g.fillStyle = (((x + y) / 64) % 2 === 0) ? "#4f5b6c" : "#444f5e";
          g.fillRect(x + 2, y + 2, 60, 60);
          g.strokeRect(x, y, 64, 64);
          // Diamond tread plate dots
          g.fillStyle = "rgba(203,213,225,0.12)";
          g.fillRect(x + 18, y + 20, 8, 3);
          g.fillRect(x + 38, y + 40, 8, 3);
        }
      }
      // Yellow/black industrial safety border strip
      g.fillStyle = "#facc15"; g.fillRect(0, 0, w, 16);
      g.fillStyle = "#111827";
      for (var hx = 0; hx < w; hx += 32) {
        g.beginPath(); g.moveTo(hx, 0); g.lineTo(hx + 16, 0); g.lineTo(hx + 8, 16); g.lineTo(hx - 8, 16); g.closePath(); g.fill();
      }
    }, 3, 2);

    for (var ri = 0; ri < ROOMS.length; ri++) {
      var r = ROOMS[ri];
      var rw = r.x2 - r.x1, rd = r.z2 - r.z1;
      var fm;
      if (r.style === "wood") fm = new THREE.MeshLambertMaterial({ map: woodTex, color: 0xfff0d8 });
      else if (r.style === "corridor") fm = new THREE.MeshLambertMaterial({ map: corrTex, color: 0xffecd0 });
      else if (r.style === "hall") fm = new THREE.MeshLambertMaterial({ map: hallTex });
      else if (r.style === "playground") fm = new THREE.MeshLambertMaterial({ map: pgTex });
      else if (r.style === "checker") fm = new THREE.MeshLambertMaterial({ map: chkTex });
      else if (r.style === "stage") fm = new THREE.MeshLambertMaterial({ map: stgTex });
      else if (r.style === "tile") fm = new THREE.MeshLambertMaterial({ map: tileTex });
      else fm = new THREE.MeshLambertMaterial({ color: r.floor });
      var fmesh = new THREE.Mesh(new THREE.PlaneGeometry(rw, rd), fm);
      fmesh.rotation.x = -Math.PI / 2;
      fmesh.position.set((r.x1 + r.x2) / 2, 0, (r.z1 + r.z2) / 2);
      scene3D.add(fmesh);
    }

    // Passages + Wooden Doorway Thresholds, Jamb Pillars & Brass Kickplates
    var jambMat = new THREE.MeshLambertMaterial({ color: 0x6b4423 });
    var threshMat = new THREE.MeshLambertMaterial({ color: 0x8f663c });
    for (var pi = 0; pi < PASSAGES.length; pi++) {
      var ps = PASSAGES[pi];
      var pm = new THREE.MeshLambertMaterial({ color: ps.floor });
      var pmesh = new THREE.Mesh(new THREE.PlaneGeometry(ps.x2 - ps.x1, ps.z2 - ps.z1), pm);
      pmesh.rotation.x = -Math.PI / 2;
      pmesh.position.set((ps.x1 + ps.x2) / 2, 0.01, (ps.z1 + ps.z2) / 2);
      scene3D.add(pmesh);
      if (ps.horiz) {
        var thH = new THREE.Mesh(new THREE.BoxGeometry(ps.x2 - ps.x1, 0.04, 0.28), threshMat);
        thH.position.set((ps.x1 + ps.x2) / 2, 0.02, (ps.z1 + ps.z2) / 2); scene3D.add(thH);
        var jp1 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 2.05, 10), jambMat);
        jp1.position.set(ps.x1 + 0.16, 1.02, (ps.z1 + ps.z2) / 2); scene3D.add(jp1);
        var jp2 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 2.05, 10), jambMat);
        jp2.position.set(ps.x2 - 0.16, 1.02, (ps.z1 + ps.z2) / 2); scene3D.add(jp2);
      } else {
        var thV = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, ps.z2 - ps.z1), threshMat);
        thV.position.set((ps.x1 + ps.x2) / 2, 0.02, (ps.z1 + ps.z2) / 2); scene3D.add(thV);
        var jp3 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 2.05, 10), jambMat);
        jp3.position.set((ps.x1 + ps.x2) / 2, 1.02, ps.z1 + 0.16); scene3D.add(jp3);
        var jp4 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 2.05, 10), jambMat);
        jp4.position.set((ps.x1 + ps.x2) / 2, 1.02, ps.z2 - 0.16); scene3D.add(jp4);
      }
    }

    // Dynamic Locked Door Barrier Bars (visible during Door Sabotage)
    lockedDoorMeshes = [];
    var lockBarMat = new THREE.MeshLambertMaterial({ color: 0xdc2626 });
    for (var ldi = 0; ldi < LOCKED_DOOR_BOXES.length; ldi++) {
      var ldb = LOCKED_DOOR_BOXES[ldi];
      var lbm = new THREE.Mesh(
        new THREE.BoxGeometry(ldb.x2 - ldb.x1, 1.5, ldb.z2 - ldb.z1),
        lockBarMat
      );
      lbm.position.set((ldb.x1 + ldb.x2) / 2, 0.78, (ldb.z1 + ldb.z2) / 2);
      lbm.visible = false;
      scene3D.add(lbm);
      lockedDoorMeshes.push(lbm);
    }

    // ── C. High-Res Schoolhouse Wainscoting Walls + Molding & Baseboard ──
    var wallTex = makeCanvasTex(512, 256, function (g, w, h) {
      g.fillStyle = "#f4ecdc"; g.fillRect(0, 0, w, h * 0.54);
      // Subtle plaster warmth gradient
      var pg = g.createLinearGradient(0, 0, 0, h * 0.54);
      pg.addColorStop(0, "rgba(255,250,240,0.35)");
      pg.addColorStop(1, "rgba(180,150,110,0.12)");
      g.fillStyle = pg; g.fillRect(0, 0, w, h * 0.54);
      // Top cornice & mahogany chair rail
      g.fillStyle = "#7c4e29"; g.fillRect(0, 0, w, 10);
      g.fillStyle = "#8a5830"; g.fillRect(0, h * 0.53, w, 12);
      g.fillStyle = "#a36c3e"; g.fillRect(0, h * 0.54, w, 4);
      // Honey oak vertical wainscot paneling
      g.fillStyle = "#b8824e"; g.fillRect(0, h * 0.58, w, h * 0.34);
      for (var wx = 0; wx < w; wx += 32) {
        g.fillStyle = ((wx / 32) % 2 === 0) ? "rgba(255,244,220,0.08)" : "rgba(80,45,16,0.06)";
        g.fillRect(wx + 2, h * 0.58, 28, h * 0.34);
        g.fillStyle = "rgba(88,52,22,0.38)";
        g.fillRect(wx, h * 0.58, 2, h * 0.34);
      }
      // Dark mahogany baseboard kickplate
      g.fillStyle = "#543218"; g.fillRect(0, h * 0.92, w, h * 0.08);
    }, 3, 1);
    var wallSideMat = new THREE.MeshLambertMaterial({ map: wallTex });
    var wallTopMat = new THREE.MeshLambertMaterial({ color: 0x6b4729 });
    var wallMats = [wallSideMat, wallSideMat, wallTopMat, wallTopMat, wallSideMat, wallSideMat];

    for (var wi = 0; wi < WALLS.length; wi++) {
      var w = WALLS[wi];
      if (!w.renderWall) continue;
      var ww = w.x2 - w.x1, wd = w.z2 - w.z1;
      var wmesh = new THREE.Mesh(new THREE.BoxGeometry(ww, w.h, wd), wallMats);
      wmesh.position.set((w.x1 + w.x2) / 2, w.h / 2, (w.z1 + w.z2) / 2);
      scene3D.add(wmesh);
    }

    function addMesh(geo, mat, x, y, z, rx, ry, rz) {
      var m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx) m.rotation.x = rx;
      if (ry) m.rotation.y = ry;
      if (rz) m.rotation.z = rz;
      scene3D.add(m);
      return m;
    }

    var matWoodDark  = new THREE.MeshLambertMaterial({ color: 0x5c381d });
    var matWoodWarm  = new THREE.MeshLambertMaterial({ color: 0xa66b38 });
    var matWoodLight = new THREE.MeshLambertMaterial({ color: 0xce985d });
    var matBrass     = new THREE.MeshPhongMaterial({ color: 0xfacc15, shininess: 90 });
    var matChrome    = new THREE.MeshPhongMaterial({ color: 0xe2e8f0, shininess: 95 });
    var matEbony     = new THREE.MeshPhongMaterial({ color: 0x1a1d26, shininess: 80 });
    var matPorcelain = new THREE.MeshPhongMaterial({ color: 0xf8fafc, shininess: 92 });
    var matBlueSeat  = new THREE.MeshLambertMaterial({ color: 0x3b82f6 });
    var matCrimson   = new THREE.MeshLambertMaterial({ color: 0x991b1b });
    var matNavyBag   = new THREE.MeshLambertMaterial({ color: 0x1e3a5f });
    var matGlass     = new THREE.MeshPhongMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.42, shininess: 100 });
    var matSunGlow   = new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.24, depthWrite: false });

    // Framed School Windows with Paned Mullions + Golden Sunbeam Floor Patches
    var winTex = makeCanvasTex(192, 128, function (g, w, h) {
      var grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, "#7dd3fc");
      grd.addColorStop(0.55, "#bae6fd");
      grd.addColorStop(1, "#fef3c7");
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      // Soft cherry blossom branches peeking outside window!
      g.fillStyle = "rgba(249,168,212,0.55)";
      g.beginPath(); g.arc(38, 30, 18, 0, Math.PI * 2); g.arc(58, 24, 15, 0, Math.PI * 2); g.arc(150, 34, 16, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#784922"; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
      g.lineWidth = 5;
      g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    });
    var winMat = new THREE.MeshBasicMaterial({ map: winTex });
    var winXs = [-23.5, -2.0, 10.5, 22.0, 33.5];
    for (var wxi = 0; wxi < winXs.length; wxi++) {
      addMesh(new THREE.PlaneGeometry(3.8, 1.65), winMat, winXs[wxi], 1.78, -29.86, 0, 0, 0);
      // Warm diagonal floor sunbeam patch with mullion bars
      addMesh(new THREE.PlaneGeometry(4.2, 5.4), matSunGlow, winXs[wxi] + 0.5, 0.026, -25.6, -Math.PI / 2, 0, 0);
    }
    // Classroom North Windows
    addMesh(new THREE.PlaneGeometry(3.8, 1.4), winMat, 22.0, 1.15, -9.88, 0, 0, 0);
    addMesh(new THREE.PlaneGeometry(4.0, 4.6), matSunGlow, 22.4, 0.026, -6.2, -Math.PI / 2, 0, 0);

    // ── ROOM 1: 轻音部演奏室 (Music Room — Tea Table, Rug, 3 Guitars, Piano+Synth, Drums, Amps, Chalkboard) ──
    // Warm cream & pastel floral rug beneath the afternoon tea table
    var rugTex = makeCanvasTex(256, 160, function (g, w, h) {
      g.fillStyle = "#fce7f3"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#f472b6"; g.lineWidth = 10; g.strokeRect(10, 10, w - 20, h - 20);
      g.strokeStyle = "#fde047"; g.lineWidth = 4; g.strokeRect(20, 20, w - 40, h - 40);
      g.fillStyle = "#fffbeb"; g.fillRect(26, 26, w - 52, h - 52);
    });
    addMesh(new THREE.PlaneGeometry(9.6, 6.2), new THREE.MeshLambertMaterial({ map: rugTex }), 0, 0.018, -20.7, -Math.PI / 2);

    // 1) Sculpted Afternoon Tea Table with Embroidered Lace Tablecloth + Tea Set + 2-Tier Strawberry Cake + Bell
    var clothTex = makeCanvasTex(512, 256, function (g, w, h) {
      g.fillStyle = "#fff9ef"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#f3c79b"; g.lineWidth = 10; g.strokeRect(12, 12, w - 24, h - 24);
      g.strokeStyle = "#f9a8d4"; g.lineWidth = 3; g.strokeRect(24, 24, w - 48, h - 48);
      // Embroidered lace scallops
      g.fillStyle = "#fde68a";
      for (var lx = 18; lx < w - 18; lx += 22) {
        g.beginPath(); g.arc(lx, 16, 4.5, 0, Math.PI * 2); g.arc(lx, h - 16, 4.5, 0, Math.PI * 2); g.fill();
      }
      // Subtle center tea doily
      g.strokeStyle = "rgba(244,114,182,0.35)"; g.lineWidth = 3;
      g.beginPath(); g.ellipse(w / 2, h / 2, 120, 56, 0, 0, Math.PI * 2); g.stroke();
    });
    var teaTop = addMesh(new THREE.BoxGeometry(6.0, 0.16, 2.8), new THREE.MeshLambertMaterial({ map: clothTex }), 0, 0.98, -20.7);
    var teaEdges = new THREE.LineSegments(new THREE.EdgesGeometry(teaTop.geometry), new THREE.LineBasicMaterial({ color: 0xfde047 }));
    teaEdges.position.copy(teaTop.position); scene3D.add(teaEdges);
    var legOffs = [[-2.6, -21.8], [2.6, -21.8], [-2.6, -19.6], [2.6, -19.6]];
    for (var li = 0; li < legOffs.length; li++) {
      addMesh(new THREE.CylinderGeometry(0.11, 0.08, 0.92, 8), matWoodDark, legOffs[li][0], 0.46, legOffs[li][1]);
    }
    // Porcelain Teapot with Gold Rim & Lid
    addMesh(new THREE.SphereGeometry(0.34, 14, 12), matPorcelain, -1.15, 1.33, -20.7);
    addMesh(new THREE.TorusGeometry(0.32, 0.025, 8, 16), matBrass, -1.15, 1.38, -20.7, Math.PI / 2);
    addMesh(new THREE.CylinderGeometry(0.16, 0.22, 0.14, 12), matPorcelain, -1.15, 1.60, -20.7);
    addMesh(new THREE.SphereGeometry(0.06, 8, 8), matBrass, -1.15, 1.70, -20.7);
    addMesh(new THREE.TorusGeometry(0.19, 0.045, 8, 12, Math.PI), matPorcelain, -1.42, 1.36, -20.7, 0, 0, Math.PI / 2);
    addMesh(new THREE.ConeGeometry(0.08, 0.36, 8), matPorcelain, -0.78, 1.40, -20.7, 0, 0, -0.9);
    // 5 HTT-Themed Teacups & Saucers (Orange/Blue/Yellow/Pink/Purple rims!)
    var cupSpecs = [
      [-2.15, -21.35, 0xf97316], [-2.15, -20.05, 0x38bdf8],
      [ 2.15, -21.35, 0xfacc15], [ 2.15, -20.05, 0xf472b6], [0.0, -21.55, 0xa855f7]
    ];
    for (var cpi = 0; cpi < cupSpecs.length; cpi++) {
      var cs = cupSpecs[cpi];
      addMesh(new THREE.CylinderGeometry(0.22, 0.16, 0.04, 12), matPorcelain, cs[0], 1.09, cs[1]);
      addMesh(new THREE.CylinderGeometry(0.13, 0.10, 0.16, 12), new THREE.MeshPhongMaterial({ color: cs[2], shininess: 80 }), cs[0], 1.18, cs[1]);
      addMesh(new THREE.CircleGeometry(0.10, 10), new THREE.MeshBasicMaterial({ color: 0x92400e }), cs[0], 1.268, cs[1], -Math.PI / 2);
    }
    // 2-Tier Strawberry Shortcake with Whipped Cream & Ruby Strawberries
    addMesh(new THREE.CylinderGeometry(0.58, 0.54, 0.05, 16), matPorcelain, 1.0, 1.09, -20.7);
    addMesh(new THREE.CylinderGeometry(0.46, 0.46, 0.24, 16), new THREE.MeshLambertMaterial({ color: 0xfff1f2 }), 1.0, 1.23, -20.7);
    addMesh(new THREE.CylinderGeometry(0.47, 0.47, 0.06, 16), new THREE.MeshLambertMaterial({ color: 0xfb7185 }), 1.0, 1.24, -20.7);
    addMesh(new THREE.CylinderGeometry(0.28, 0.30, 0.16, 14), new THREE.MeshLambertMaterial({ color: 0xfffbeb }), 1.0, 1.43, -20.7);
    for (var sbi = 0; sbi < 6; sbi++) {
      var sba = (sbi / 6) * Math.PI * 2;
      addMesh(new THREE.SphereGeometry(0.075, 8, 8), new THREE.MeshLambertMaterial({ color: 0xe11d48 }), 1.0 + Math.cos(sba) * 0.28, 1.41, -20.7 + Math.sin(sba) * 0.28);
    }
    addMesh(new THREE.SphereGeometry(0.09, 8, 8), new THREE.MeshLambertMaterial({ color: 0xe11d48 }), 1.0, 1.56, -20.7);
    // Golden Tea-Time Meeting Bell on Crimson Velvet Coaster
    addMesh(new THREE.CylinderGeometry(0.32, 0.34, 0.04, 14), matCrimson, 0.0, 1.08, -19.7);
    addMesh(new THREE.CylinderGeometry(0.24, 0.26, 0.05, 14), matWoodDark, 0.0, 1.12, -19.7);
    addMesh(new THREE.SphereGeometry(0.20, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2), matBrass, 0.0, 1.15, -19.7);
    addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 8), matBrass, 0.0, 1.36, -19.7);

    // 2) 6 Sculpted Chairs around Tea Table
    function addChair(x, z, rotY, seatMat) {
      var g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = rotY;
      var lg = new THREE.CylinderGeometry(0.05, 0.045, 0.48, 6);
      var lpos = [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]];
      for (var i = 0; i < 4; i++) {
        var lm = new THREE.Mesh(lg, matWoodDark);
        lm.position.set(lpos[i][0], 0.24, lpos[i][1]); g.add(lm);
      }
      var seat = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.44, 0.12, 10), seatMat || matBlueSeat);
      seat.position.set(0, 0.50, 0); g.add(seat);
      var back = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.54, 0.09), seatMat || matBlueSeat);
      back.position.set(0, 0.84, -0.36); back.rotation.x = -0.14; g.add(back);
      scene3D.add(g);
    }
    addChair(-2.0, -23.1, 0, matBlueSeat);
    addChair( 0.0, -23.1, 0, matBlueSeat);
    addChair( 2.0, -23.1, 0, matBlueSeat);
    addChair(-2.0, -18.3, Math.PI, matBlueSeat);
    addChair( 0.0, -18.3, Math.PI, matBlueSeat);
    addChair( 2.0, -18.3, Math.PI, matBlueSeat);

    // 3) Grand/Upright Piano + Mugi's Silver Korg Triton Synthesizer on X-Stand!
    var keyTex = makeCanvasTex(256, 64, function (g, w, h) {
      g.fillStyle = "#f8fafc"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#cbd5e1"; g.lineWidth = 1;
      for (var kx = 0; kx < w; kx += 12) { g.strokeRect(kx, 0, 12, h); }
      g.fillStyle = "#0f172a";
      for (var bx = 8; bx < w - 8; bx += 12) {
        var idx = Math.floor(bx / 12) % 7;
        if (idx !== 2 && idx !== 6) g.fillRect(bx, 0, 7, h * 0.62);
      }
    });
    var pianoBody = addMesh(new THREE.BoxGeometry(4.4, 1.55, 1.7), matEbony, 6.4, 0.78, -28.0);
    addMesh(new THREE.CylinderGeometry(1.5, 1.5, 0.55, 16), matEbony, 7.2, 0.95, -26.8);
    var pEdges = new THREE.LineSegments(new THREE.EdgesGeometry(pianoBody.geometry), new THREE.LineBasicMaterial({ color: 0xfde047 }));
    pEdges.position.copy(pianoBody.position); scene3D.add(pEdges);
    addMesh(new THREE.BoxGeometry(4.0, 0.14, 0.72), new THREE.MeshBasicMaterial({ map: keyTex }), 6.4, 1.02, -26.4);
    addMesh(new THREE.BoxGeometry(1.8, 0.52, 0.06), matPorcelain, 6.4, 1.72, -27.2, -0.22);
    addMesh(new THREE.CylinderGeometry(0.08, 0.06, 0.85, 8), matEbony, 5.0, 0.42, -26.3);
    addMesh(new THREE.CylinderGeometry(0.08, 0.06, 0.85, 8), matEbony, 7.8, 0.42, -26.3);
    addMesh(new THREE.BoxGeometry(0.6, 0.12, 0.3), matBrass, 6.4, 0.08, -26.6);
    addMesh(new THREE.BoxGeometry(2.1, 0.14, 0.75), matEbony, 6.4, 0.56, -24.5);
    addMesh(new THREE.CylinderGeometry(0.06, 0.05, 0.52, 6), matEbony, 5.5, 0.26, -24.5);
    addMesh(new THREE.CylinderGeometry(0.06, 0.05, 0.52, 6), matEbony, 7.3, 0.26, -24.5);
    // Mugi's Korg Triton Keyboard on Chrome X-Stand (near East wall of Music Room)
    addMesh(new THREE.BoxGeometry(2.6, 0.16, 0.78), matChrome, 11.4, 1.06, -24.6, 0, -Math.PI / 2);
    addMesh(new THREE.BoxGeometry(2.3, 0.08, 0.45), new THREE.MeshBasicMaterial({ map: keyTex }), 11.3, 1.15, -24.6, 0, -Math.PI / 2);
    addMesh(new THREE.CylinderGeometry(0.04, 0.04, 1.25, 6), matEbony, 11.4, 0.52, -24.6, 0.55, 0, 0);
    addMesh(new THREE.CylinderGeometry(0.04, 0.04, 1.25, 6), matEbony, 11.4, 0.52, -24.6, -0.55, 0, 0);

    // 4) Ritsu's Yellow/Red HTT Drum Kit (Bass Drum + Toms + Snare + 3 Brass Cymbals + Hi-hat)
    var drumRed = new THREE.MeshPhongMaterial({ color: 0xdc2626, shininess: 75 });
    var drumGold = new THREE.MeshPhongMaterial({ color: 0xf59e0b, shininess: 85 });
    var drumHeadTex = makeCanvasTex(128, 128, function (g, w, h) {
      g.fillStyle = "#fef9c3"; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#b91c1c"; g.lineWidth = 6; g.stroke();
      g.fillStyle = "#b91c1c"; g.font = "bold 28px sans-serif"; g.textAlign = "center"; g.fillText("HTT", 64, 74);
    });
    var bassMats = [drumGold, new THREE.MeshBasicMaterial({ map: drumHeadTex }), new THREE.MeshBasicMaterial({ map: drumHeadTex })];
    addMesh(new THREE.CylinderGeometry(0.95, 0.95, 1.1, 18), bassMats, -7.0, 0.95, -27.2, Math.PI / 2, 0, 0);
    addMesh(new THREE.CylinderGeometry(0.45, 0.45, 0.36, 14), drumRed, -8.3, 1.05, -26.9);
    addMesh(new THREE.CylinderGeometry(0.42, 0.42, 0.38, 14), drumRed, -7.5, 1.68, -27.3, 0.28);
    addMesh(new THREE.CylinderGeometry(0.44, 0.44, 0.40, 14), drumRed, -6.5, 1.68, -27.3, 0.28);
    addMesh(new THREE.CylinderGeometry(0.55, 0.55, 0.75, 14), drumRed, -5.6, 0.65, -26.9);
    addMesh(new THREE.CylinderGeometry(0.04, 0.05, 1.95, 6), matChrome, -8.8, 0.98, -27.5);
    addMesh(new THREE.ConeGeometry(0.68, 0.14, 16), matBrass, -8.8, 1.98, -27.5, 0.18);
    addMesh(new THREE.CylinderGeometry(0.04, 0.05, 2.05, 6), matChrome, -5.1, 1.02, -27.4);
    addMesh(new THREE.ConeGeometry(0.72, 0.14, 16), matBrass, -5.1, 2.08, -27.4, -0.18);
    addMesh(new THREE.CylinderGeometry(0.035, 0.04, 1.55, 6), matChrome, -9.1, 0.78, -26.4);
    addMesh(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 14), matBrass, -9.1, 1.52, -26.4);
    addMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 12), matEbony, -7.0, 0.64, -28.4);
    addMesh(new THREE.CylinderGeometry(0.06, 0.08, 0.60, 8), matChrome, -7.0, 0.30, -28.4);

    // 5) 3 Iconic HTT Guitars on Stands (Yui's Giita + Mio's Elizabass + Azusa's Muttan) + Twin Marshall Amps
    function addGuitarProp(x, z, bodyCol, neckCol, rotY) {
      var g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = rotY !== undefined ? rotY : -0.5;
      var bodyM = new THREE.MeshPhongMaterial({ color: bodyCol, shininess: 85 });
      var lowBout = new THREE.Mesh(new THREE.CylinderGeometry(0.40, 0.40, 0.14, 14), bodyM);
      lowBout.rotation.x = Math.PI / 2; lowBout.position.set(0, 0.56, 0); g.add(lowBout);
      var upBout = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.14, 14), bodyM);
      upBout.rotation.x = Math.PI / 2; upBout.position.set(0, 1.02, 0); g.add(upBout);
      var pick = new THREE.Mesh(new THREE.CircleGeometry(0.16, 10), matPorcelain);
      pick.position.set(0.11, 0.78, 0.08); g.add(pick);
      var neck = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.05, 0.08), new THREE.MeshLambertMaterial({ color: neckCol }));
      neck.position.set(0, 1.65, 0); g.add(neck);
      var head = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.28, 0.09), bodyM);
      head.position.set(0, 2.25, 0); g.add(head);
      var st1 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), matChrome);
      st1.position.set(-0.24, 0.45, -0.15); st1.rotation.z = -0.25; g.add(st1);
      var st2 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), matChrome);
      st2.position.set(0.24, 0.45, -0.15); st2.rotation.z = 0.25; g.add(st2);
      scene3D.add(g);
    }
    addGuitarProp(11.6, -15.4, 0xd97706, 0x5c381d, -0.5); // Yui's Giita
    addGuitarProp(10.5, -16.6, 0x7c2d12, 0x3b1f12, -0.4); // Mio's Elizabass
    addGuitarProp( 9.5, -15.2, 0xdc2626, 0x6b4423, -0.6); // Azusa's Muttan

    var ampTex = makeCanvasTex(192, 192, function (g, w, h) {
      g.fillStyle = "#181e28"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#d97706"; g.lineWidth = 4; g.strokeRect(4, 4, w - 8, h - 8);
      g.fillStyle = "#facc15"; g.fillRect(10, 12, w - 20, 30);
      g.fillStyle = "#111827";
      for (var k = 24; k < w - 24; k += 24) { g.beginPath(); g.arc(k, 27, 7, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = "#2d3748"; g.fillRect(12, 52, w - 24, h - 64);
      g.strokeStyle = "#4a5568"; g.lineWidth = 2;
      for (var gy = 58; gy < h - 14; gy += 10) { g.beginPath(); g.moveTo(12, gy); g.lineTo(w - 12, gy); g.stroke(); }
      g.fillStyle = "#f8fafc"; g.font = "bold 18px sans-serif"; g.textAlign = "center"; g.fillText("HTT AMP", w / 2, 122);
    });
    var ampMat = new THREE.MeshLambertMaterial({ map: ampTex });
    addMesh(new THREE.BoxGeometry(1.55, 1.45, 0.95), ampMat, 12.2, 0.72, -19.8);
    addMesh(new THREE.BoxGeometry(1.40, 0.65, 0.85), ampMat, 12.2, 1.75, -19.8);
    // Sheet Music Stand (near sheet music task!)
    addMesh(new THREE.CylinderGeometry(0.04, 0.06, 1.35, 8), matEbony, -11.8, 0.68, -25.8);
    addMesh(new THREE.BoxGeometry(0.95, 0.62, 0.05), matPorcelain, -11.8, 1.42, -25.8, -0.45, 0.4, 0);

    // 6) High-Res 512px Green Chalkboard with HTT Chalk Art + Wall Clock
    var bbTex = makeCanvasTex(512, 192, function (g, w, h) {
      g.fillStyle = "#1a4732"; g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,0.04)";
      g.fillRect(18, 22, w - 36, h - 44);
      g.strokeStyle = "#7c4d25"; g.lineWidth = 14; g.strokeRect(7, 7, w - 14, h - 14);
      g.fillStyle = "rgba(255,255,255,0.94)"; g.font = "bold 34px sans-serif"; g.textAlign = "center";
      g.fillText("放課後ティータイム ♪", w / 2, 74);
      g.fillStyle = "#fef08a"; g.font = "bold 22px sans-serif";
      g.fillText("桜が丘高校 軽音部 · 学園祭LIVE!", w / 2, 122);
      g.fillStyle = "#f9a8d4"; g.font = "17px sans-serif";
      g.fillText("♪ ふわふわ時間  ·  Don't say \"lazy\"  ·  お茶会 15:30 ♪", w / 2, 160);
    });
    addMesh(new THREE.BoxGeometry(7.6, 2.0, 0.16), new THREE.MeshBasicMaterial({ map: bbTex }), -8.2, 1.65, -29.8);
    addMesh(new THREE.BoxGeometry(7.7, 0.12, 0.34), matWoodWarm, -8.2, 0.64, -29.65);
    // School Wall Clock
    var clkTex = makeCanvasTex(96, 96, function (g, w, h) {
      g.fillStyle = "#fffbeb"; g.beginPath(); g.arc(48, 48, 44, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#784922"; g.lineWidth = 7; g.stroke();
      g.strokeStyle = "#1e293b"; g.lineWidth = 4;
      g.beginPath(); g.moveTo(48, 48); g.lineTo(48, 20); g.moveTo(48, 48); g.lineTo(70, 52); g.stroke();
    });
    addMesh(new THREE.CircleGeometry(0.55, 16), new THREE.MeshBasicMaterial({ map: clkTex }), 2.8, 2.1, -29.84);

    // ── ROOM 2: 演奏室杂物房 (Prep Room — Ton-chan Aquarium + Cosplay Wardrobe + Guitar Hardcases) ──
    addMesh(new THREE.BoxGeometry(2.8, 0.64, 1.55), matWoodWarm, -36.5, 0.32, -13.6);
    addMesh(new THREE.BoxGeometry(2.5, 0.98, 1.32), matGlass, -36.5, 1.13, -13.6);
    addMesh(new THREE.BoxGeometry(2.36, 0.38, 1.18), new THREE.MeshLambertMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.68 }), -36.5, 0.83, -13.6);
    addMesh(new THREE.DodecahedronGeometry(0.34), new THREE.MeshLambertMaterial({ color: 0x78716c }), -37.1, 0.88, -13.7);
    var tonShell = new THREE.MeshLambertMaterial({ color: 0x16a34a });
    var tonSkin = new THREE.MeshLambertMaterial({ color: 0x4ade80 });
    addMesh(new THREE.SphereGeometry(0.32, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), tonShell, -36.05, 0.96, -13.5);
    addMesh(new THREE.SphereGeometry(0.14, 10, 10), tonSkin, -35.68, 1.06, -13.5);
    addMesh(new THREE.CylinderGeometry(0.04, 0.04, 1.15, 6), matChrome, -37.8, 1.18, -13.6);
    addMesh(new THREE.ConeGeometry(0.30, 0.36, 12), matBrass, -37.35, 1.82, -13.6, 0, 0, 0.5);
    addMesh(new THREE.CircleGeometry(0.95, 14), matSunGlow, -36.4, 1.05, -13.6, -Math.PI / 2);

    var wardTex = makeCanvasTex(256, 256, function (g, w, h) {
      g.fillStyle = "#6c361c"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#451f0e"; g.lineWidth = 8;
      g.strokeRect(12, 14, 108, h - 28); g.strokeRect(136, 14, 108, h - 28);
      g.fillStyle = "#facc15"; g.beginPath(); g.arc(106, h / 2, 7, 0, Math.PI * 2); g.arc(150, h / 2, 7, 0, Math.PI * 2); g.fill();
    });
    addMesh(new THREE.BoxGeometry(5.6, 2.25, 1.85), new THREE.MeshLambertMaterial({ map: wardTex }), -28.5, 1.12, -27.9);
    // Chrome Cosplay Rack + Maid/Stage Dresses
    addMesh(new THREE.CylinderGeometry(0.05, 0.05, 3.6, 8), matChrome, -21.0, 1.68, -27.8, 0, 0, Math.PI / 2);
    addMesh(new THREE.CylinderGeometry(0.05, 0.05, 1.68, 6), matChrome, -22.7, 0.84, -27.8);
    addMesh(new THREE.CylinderGeometry(0.05, 0.05, 1.68, 6), matChrome, -19.3, 0.84, -27.8);
    addMesh(new THREE.ConeGeometry(0.46, 1.18, 12), new THREE.MeshLambertMaterial({ color: 0xf472b6 }), -22.0, 1.02, -27.8);
    addMesh(new THREE.ConeGeometry(0.46, 1.18, 12), new THREE.MeshLambertMaterial({ color: 0x38bdf8 }), -20.9, 1.02, -27.8);
    addMesh(new THREE.ConeGeometry(0.46, 1.18, 12), new THREE.MeshLambertMaterial({ color: 0xfacc15 }), -19.8, 1.02, -27.8);
    addMesh(new THREE.BoxGeometry(1.5, 1.25, 1.0), ampMat, -18.0, 0.62, -27.8);
    // Stacked Instrument Hardcases
    addMesh(new THREE.BoxGeometry(2.2, 0.45, 0.95), matEbony, -35.8, 0.23, -23.5, 0, 0.25);
    addMesh(new THREE.BoxGeometry(2.0, 0.42, 0.88), matWoodDark, -35.7, 0.66, -23.5, 0, 0.12);

    // ── ROOM 3: 演奏室外三楼走廊 (3F Corridor — Lockers, Notice Board, Hall Bench, Plants) ──
    var lockerTex = makeCanvasTex(512, 256, function (g, w, h) {
      g.fillStyle = "#2563eb"; g.fillRect(0, 0, w, h);
      for (var lx = 0; lx < w; lx += 64) {
        g.strokeStyle = "#1d4ed8"; g.lineWidth = 4; g.strokeRect(lx + 3, 6, 58, h - 12);
        g.fillStyle = "#1e3a8a";
        for (var sy = 24; sy < 66; sy += 8) g.fillRect(lx + 14, sy, 36, 4);
        g.fillStyle = "#f1f5f9"; g.fillRect(lx + 46, h / 2 - 12, 6, 26);
        g.fillStyle = "#facc15"; g.fillRect(lx + 22, 76, 20, 10);
      }
    });
    addMesh(new THREE.BoxGeometry(7.8, 2.08, 1.45), new THREE.MeshLambertMaterial({ map: lockerTex }), 28.0, 1.04, -28.1);
    var noticeTex = makeCanvasTex(384, 144, function (g, w, h) {
      g.fillStyle = "#78350f"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#d97706"; g.fillRect(10, 10, w - 20, h - 20);
      g.fillStyle = "#fef3c7"; g.fillRect(22, 20, 152, 104); g.fillRect(194, 20, 166, 104);
      g.fillStyle = "#dc2626"; g.beginPath(); g.arc(98, 28, 5, 0, Math.PI * 2); g.arc(277, 28, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#b91c1c"; g.font = "bold 20px sans-serif"; g.textAlign = "center";
      g.fillText("軽音部員募集中!", 98, 76);
      g.fillStyle = "#1d4ed8"; g.fillText("桜高 学園祭 LIVE!", 277, 76);
    });
    addMesh(new THREE.BoxGeometry(4.9, 1.6, 0.16), new THREE.MeshBasicMaterial({ map: noticeTex }), 19.8, 1.68, -29.8);
    function addPottedPlant(x, z) {
      addMesh(new THREE.CylinderGeometry(0.44, 0.28, 0.66, 10), new THREE.MeshLambertMaterial({ color: 0xb45309 }), x, 0.33, z);
      addMesh(new THREE.SphereGeometry(0.60, 10, 8), new THREE.MeshLambertMaterial({ color: 0x15803d }), x, 1.02, z);
      addMesh(new THREE.SphereGeometry(0.44, 8, 8), new THREE.MeshLambertMaterial({ color: 0x22c55e }), x + 0.24, 1.34, z - 0.14);
      addMesh(new THREE.SphereGeometry(0.34, 8, 8), new THREE.MeshLambertMaterial({ color: 0x4ade80 }), x - 0.20, 1.24, z + 0.16);
    }
    addPottedPlant(34.5, -27.8);
    addPottedPlant(18.0, -14.2);
    // Corridor Wooden Rest Bench
    addMesh(new THREE.BoxGeometry(3.4, 0.14, 0.95), matWoodWarm, 34.5, 0.56, -15.0);
    addMesh(new THREE.BoxGeometry(0.18, 0.52, 0.80), matWoodDark, 33.1, 0.26, -15.0);
    addMesh(new THREE.BoxGeometry(0.18, 0.52, 0.80), matWoodDark, 35.9, 0.26, -15.0);

    // ── ROOM 4: 社团配电室 (Electrical Room — Gauges, Knife Switches, Transformers, Cable Trays, Beacon) ──
    var elecTex = makeCanvasTex(384, 256, function (g, w, h) {
      g.fillStyle = "#334155"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#64748b"; g.lineWidth = 8; g.strokeRect(10, 10, w - 20, h - 20);
      for (var gi = 0; gi < 3; gi++) {
        var gx = 76 + gi * 116;
        g.fillStyle = "#f8fafc"; g.beginPath(); g.arc(gx, 72, 34, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "#0f172a"; g.lineWidth = 3; g.stroke();
        g.strokeStyle = "#dc2626"; g.lineWidth = 3;
        g.beginPath(); g.moveTo(gx, 72); g.lineTo(gx + 18, 50); g.stroke();
      }
      var leds = ["#22c55e", "#4ade80", "#facc15", "#ef4444"];
      for (var li = 0; li < leds.length; li++) {
        g.fillStyle = leds[li]; g.beginPath(); g.arc(64 + li * 42, 146, 10, 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = "#facc15"; g.fillRect(18, 194, w - 36, 36);
      g.fillStyle = "#111827";
      for (var hx = 18; hx < w - 30; hx += 36) g.fillRect(hx, 194, 18, 36);
    });
    addMesh(new THREE.BoxGeometry(4.6, 2.2, 2.5), new THREE.MeshLambertMaterial({ map: elecTex }), -28.5, 1.1, -2.5);
    // Red Knife-Switch Levers on Breaker Front
    addMesh(new THREE.BoxGeometry(0.24, 0.55, 0.25), matCrimson, -29.6, 1.35, -1.15, 0.35);
    addMesh(new THREE.BoxGeometry(0.24, 0.55, 0.25), matCrimson, -27.4, 1.35, -1.15, -0.35);
    var matCopper = new THREE.MeshPhongMaterial({ color: 0xd97706, shininess: 92 });
    var matSteel = new THREE.MeshLambertMaterial({ color: 0x475569 });
    for (var tfi = 0; tfi < 2; tfi++) {
      var tfz = tfi === 0 ? -6.0 : -3.2;
      addMesh(new THREE.CylinderGeometry(0.56, 0.56, 1.65, 16), matSteel, -37.6, 0.82, tfz);
      addMesh(new THREE.TorusGeometry(0.60, 0.08, 8, 18), matCopper, -37.6, 1.25, tfz, Math.PI / 2);
      addMesh(new THREE.TorusGeometry(0.60, 0.08, 8, 18), matCopper, -37.6, 0.80, tfz, Math.PI / 2);
      addMesh(new THREE.TorusGeometry(0.60, 0.08, 8, 18), matCopper, -37.6, 0.38, tfz, Math.PI / 2);
    }
    // Overhead Steel Cable Bridge & Conduit Pipes
    addMesh(new THREE.BoxGeometry(10.5, 0.14, 0.65), matSteel, -33.5, 2.25, -4.5);
    addMesh(new THREE.CylinderGeometry(0.10, 0.10, 12.0, 8), matChrome, -39.3, 2.1, -1.0, Math.PI / 2);
    addMesh(new THREE.CylinderGeometry(0.08, 0.08, 12.0, 8), matCopper, -39.0, 1.7, -1.0, Math.PI / 2);
    elecBeaconLight = addMesh(new THREE.SphereGeometry(0.26, 12, 10), new THREE.MeshBasicMaterial({ color: 0xf59e0b }), -28.5, 2.38, -2.5);

    // ── ROOM 5: 龟兔铜像楼梯厅 (Toyosato Tortoise & Hare Statue + Real 3D Stepped Staircase Flights!) ──
    var matGranite = new THREE.MeshLambertMaterial({ color: 0xa8a29e });
    var matBronze = new THREE.MeshPhongMaterial({ color: 0xb45309, shininess: 95 });
    addMesh(new THREE.CylinderGeometry(1.80, 2.02, 0.44, 8), matGranite, 0, 0.22, 0);
    addMesh(new THREE.CylinderGeometry(1.38, 1.54, 1.38, 8), matWoodDark, 0, 1.12, 0);
    addMesh(new THREE.CylinderGeometry(1.52, 1.42, 0.24, 8), matGranite, 0, 1.90, 0);
    // Brass Commemorative Plaque on front of pedestal
    addMesh(new THREE.BoxGeometry(0.95, 0.46, 0.08), matBrass, 0, 1.12, 1.46);
    // Bronze Tortoise (left) & Standing Hare (right)
    addMesh(new THREE.SphereGeometry(0.54, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), matBronze, -0.45, 2.04, 0.2);
    addMesh(new THREE.SphereGeometry(0.21, 10, 10), matBronze, -0.04, 2.24, 0.46);
    addMesh(new THREE.SphereGeometry(0.37, 12, 10), matBronze, 0.52, 2.34, -0.15);
    addMesh(new THREE.SphereGeometry(0.25, 10, 10), matBronze, 0.56, 2.78, -0.08);
    addMesh(new THREE.CylinderGeometry(0.05, 0.07, 0.50, 8), matBronze, 0.48, 3.16, -0.12, 0, 0, 0.14);
    addMesh(new THREE.CylinderGeometry(0.05, 0.07, 0.50, 8), matBronze, 0.64, 3.16, -0.12, 0, 0, -0.14);
    // Actual 3D Stepped Staircase Wings + Mahogany Balustrades & Brass Railings!
    var stairWings = [-9.2, 9.2];
    for (var swi = 0; swi < stairWings.length; swi++) {
      var swx = stairWings[swi];
      for (var st = 0; st < 5; st++) {
        addMesh(new THREE.BoxGeometry(4.2, 0.18 + st * 0.14, 0.62), (st % 2 === 0 ? matWoodWarm : matWoodLight), swx, (0.18 + st * 0.14) / 2, -6.4 - st * 0.62);
      }
      addMesh(new THREE.CylinderGeometry(0.16, 0.20, 1.4, 8), matWoodDark, swx - 1.95, 0.70, -6.2);
      addMesh(new THREE.CylinderGeometry(0.16, 0.20, 1.4, 8), matWoodDark, swx + 1.95, 0.70, -6.2);
      addMesh(new THREE.SphereGeometry(0.22, 10, 10), matBrass, swx - 1.95, 1.48, -6.2);
      addMesh(new THREE.SphereGeometry(0.22, 10, 10), matBrass, swx + 1.95, 1.48, -6.2);
      addMesh(new THREE.CylinderGeometry(0.07, 0.07, 3.8, 8), matBrass, swx, 1.28, -6.2, 0, 0, Math.PI / 2);
    }

    // ── ROOM 6: 樱高三年二班课室 (Classroom 3-2 — 512px Chalkboard, Podium, Desks + Hanging Schoolbags!) ──
    var clsTex = makeCanvasTex(512, 192, function (g, w, h) {
      g.fillStyle = "#1a4732"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#7c4d25"; g.lineWidth = 14; g.strokeRect(7, 7, w - 14, h - 14);
      g.fillStyle = "#ffffff"; g.font = "bold 30px sans-serif"; g.textAlign = "center";
      g.fillText("3年2組 · 桜が丘高校", w / 2, 62);
      g.fillStyle = "#fde047"; g.font = "bold 20px sans-serif";
      g.fillText("日直：平沢唯 / 秋山澪", w / 2, 108);
      g.fillStyle = "rgba(255,255,255,0.75)"; g.font = "17px sans-serif";
      g.fillText("数学：y = sin(2x) + cos(x)   |   放課後は軽音部へ!", w / 2, 152);
    });
    addMesh(new THREE.BoxGeometry(0.18, 1.9, 7.8), new THREE.MeshBasicMaterial({ map: clsTex }), 39.75, 1.55, -1.0);
    addMesh(new THREE.BoxGeometry(2.2, 0.96, 4.4), matWoodWarm, 36.0, 0.48, -1.0);
    addMesh(new THREE.BoxGeometry(2.45, 0.12, 4.65), matWoodDark, 36.0, 1.02, -1.0);
    addMesh(new THREE.CylinderGeometry(0.14, 0.10, 0.36, 10), matPorcelain, 36.0, 1.25, -2.5);
    addMesh(new THREE.SphereGeometry(0.22, 8, 8), new THREE.MeshLambertMaterial({ color: 0xf472b6 }), 36.0, 1.52, -2.5);
    // Open textbook on teacher podium
    addMesh(new THREE.BoxGeometry(0.65, 0.08, 0.90), matPorcelain, 36.0, 1.12, -0.5);
    var deskCoords = [[21, -6], [26.5, -6], [21, -1], [26.5, -1], [21, 4], [26.5, 4]];
    for (var dki = 0; dki < deskCoords.length; dki++) {
      var dxp = deskCoords[dki][0], dzp = deskCoords[dki][1];
      addMesh(new THREE.BoxGeometry(1.78, 0.10, 1.28), matWoodLight, dxp, 0.80, dzp);
      addMesh(new THREE.BoxGeometry(1.58, 0.18, 1.08), matWoodWarm, dxp, 0.66, dzp);
      addMesh(new THREE.BoxGeometry(0.68, 0.05, 0.50), matPorcelain, dxp + 0.1, 0.87, dzp);
      addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), matChrome, dxp - 0.74, 0.39, dzp - 0.48);
      addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), matChrome, dxp + 0.74, 0.39, dzp - 0.48);
      addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), matChrome, dxp - 0.74, 0.39, dzp + 0.48);
      addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), matChrome, dxp + 0.74, 0.39, dzp + 0.48);
      // Hanging Japanese navy leather schoolbag (通学鞄) on side hook!
      addMesh(new THREE.BoxGeometry(0.24, 0.54, 0.68), (dki % 2 === 0 ? matNavyBag : matWoodDark), dxp, 0.48, dzp + 0.74);
      addChair(dxp - 1.25, dzp, Math.PI / 2, matWoodWarm);
    }

    // ── ROOM 7: 樱高大讲堂舞台 (Auditorium — Pleated Velvet Curtains, PA Speakers, Volumetric Spotlights, Seats) ──
    for (var cvz = 11.2; cvz <= 26.8; cvz += 1.15) {
      addMesh(new THREE.CylinderGeometry(0.46, 0.52, 2.75, 10), matCrimson, -39.4, 1.38, cvz);
    }
    // Top crimson stage valance banner
    addMesh(new THREE.BoxGeometry(0.95, 0.55, 16.4), matCrimson, -39.1, 2.68, 19.0);
    addMesh(new THREE.BoxGeometry(1.0, 0.12, 16.4), matBrass, -39.05, 2.40, 19.0);
    var spkTex = makeCanvasTex(160, 224, function (g, w, h) {
      g.fillStyle = "#111827"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#475569"; g.lineWidth = 7; g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = "#334155"; g.beginPath(); g.arc(80, 68, 40, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0f172a"; g.beginPath(); g.arc(80, 68, 16, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#334155"; g.beginPath(); g.arc(80, 156, 50, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0f172a"; g.beginPath(); g.arc(80, 156, 22, 0, Math.PI * 2); g.fill();
    });
    var spkMat = new THREE.MeshLambertMaterial({ map: spkTex });
    addMesh(new THREE.BoxGeometry(2.2, 2.55, 2.4), spkMat, -37.0, 1.28, 14.5);
    addMesh(new THREE.BoxGeometry(2.2, 2.55, 2.4), spkMat, -37.0, 1.28, 23.5);
    // Stage Vocal Mic Stand + Floor Monitor Wedges
    addMesh(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 12), matEbony, -32.2, 0.04, 19.0);
    addMesh(new THREE.CylinderGeometry(0.04, 0.04, 1.65, 8), matChrome, -32.2, 0.86, 19.0);
    addMesh(new THREE.SphereGeometry(0.14, 10, 10), matChrome, -32.2, 1.72, 19.0);
    addMesh(new THREE.BoxGeometry(0.85, 0.42, 1.25), matEbony, -30.5, 0.22, 16.4, 0, 0, -0.35);
    addMesh(new THREE.BoxGeometry(0.85, 0.42, 1.25), matEbony, -30.5, 0.22, 21.6, 0, 0, -0.35);
    // Translucent 3D Volumetric Stage Spotlight Cones + Floor Glows!
    var spotGold = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.24, depthWrite: false });
    var spotPink = new THREE.MeshBasicMaterial({ color: 0xf9a8d4, transparent: true, opacity: 0.20, depthWrite: false });
    var coneGold = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
    var conePink = new THREE.MeshBasicMaterial({ color: 0xf9a8d4, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false });
    addMesh(new THREE.CircleGeometry(2.8, 20), spotGold, -32.2, 0.03, 19.0, -Math.PI / 2);
    addMesh(new THREE.ConeGeometry(2.7, 5.2, 16, 1, true), coneGold, -32.2, 2.65, 19.0);
    addMesh(new THREE.CircleGeometry(2.2, 18), spotPink, -34.5, 0.03, 14.8, -Math.PI / 2);
    addMesh(new THREE.ConeGeometry(2.1, 4.8, 14, 1, true), conePink, -34.5, 2.45, 14.8);
    addMesh(new THREE.CircleGeometry(2.2, 18), spotPink, -34.5, 0.03, 23.2, -Math.PI / 2);
    addMesh(new THREE.ConeGeometry(2.1, 4.8, 14, 1, true), conePink, -34.5, 2.45, 23.2);
    // Plush Auditorium Audience Seating Rows
    for (var srz = 13.5; srz <= 24.5; srz += 3.6) {
      if (Math.abs(srz - 19.0) < 1.5) continue;
      addMesh(new THREE.BoxGeometry(1.15, 0.72, 2.9), matCrimson, -22.5, 0.36, srz);
      addMesh(new THREE.BoxGeometry(0.18, 0.95, 2.9), matWoodDark, -21.95, 0.50, srz);
      addMesh(new THREE.BoxGeometry(1.15, 0.72, 2.9), matCrimson, -19.2, 0.36, srz);
      addMesh(new THREE.BoxGeometry(0.18, 0.95, 2.9), matWoodDark, -18.65, 0.50, srz);
    }

    // ── ROOM 8: 樱高大操场 (Playground — Bleachers, Goals + Soccer Ball, Lush Sakura Trees) ──
    var matTrunk = new THREE.MeshLambertMaterial({ color: 0x5c3a21 });
    var matSak1 = new THREE.MeshLambertMaterial({ color: 0xf9a8d4 });
    var matSak2 = new THREE.MeshLambertMaterial({ color: 0xfbcfe8 });
    var matSak3 = new THREE.MeshLambertMaterial({ color: 0xf472b6 });
    function addSakuraTree(x, z, sc) {
      var s = sc || 1.0;
      var g = new THREE.Group();
      g.position.set(x, 0, z);
      var tr = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * s, 0.44 * s, 2.35 * s, 8), matTrunk);
      tr.position.y = 1.18 * s; g.add(tr);
      var puffs = [
        [0, 2.82, 0, 1.40, matSak1],
        [-0.88, 2.48, 0.48, 0.98, matSak2],
        [0.88, 2.52, -0.38, 1.02, matSak2],
        [0.18, 2.42, 0.88, 0.94, matSak3],
        [-0.36, 3.32, -0.34, 0.90, matSak2]
      ];
      for (var i = 0; i < puffs.length; i++) {
        var pf = puffs[i];
        var sm = new THREE.Mesh(new THREE.SphereGeometry(pf[3] * s, 10, 8), pf[4]);
        sm.position.set(pf[0] * s, pf[1] * s, pf[2] * s);
        g.add(sm);
      }
      var petal = new THREE.Mesh(new THREE.CircleGeometry(1.7 * s, 14), new THREE.MeshBasicMaterial({ color: 0xfbcfe8, transparent: true, opacity: 0.36, depthWrite: false }));
      petal.rotation.x = -Math.PI / 2; petal.position.y = 0.03; g.add(petal);
      scene3D.add(g);
    }
    var innerTrees = [[-11.8, 12.2], [11.8, 12.2], [-11.8, 25.8], [11.8, 25.8]];
    for (var ti = 0; ti < innerTrees.length; ti++) addSakuraTree(innerTrees[ti][0], innerTrees[ti][1], 1.05);
    var outerTrees = [
      [-45, -34], [-22, -35], [0, -35], [22, -35], [45, -34],
      [-45, -10], [-45, 12], [-45, 33], [45, -10], [45, 12], [45, 33],
      [-22, 34], [0, 34], [22, 34]
    ];
    for (var oti = 0; oti < outerTrees.length; oti++) addSakuraTree(outerTrees[oti][0], outerTrees[oti][1], 1.25);

    // Tiered Wooden Spectator Bleachers along North Playground Edge (left & right of doorway)
    var bleacherXs = [-7.2, 7.2];
    for (var bli = 0; bli < bleacherXs.length; bli++) {
      var blx = bleacherXs[bli];
      addMesh(new THREE.BoxGeometry(5.6, 0.35, 0.55), matWoodLight, blx, 0.18, 11.4);
      addMesh(new THREE.BoxGeometry(5.6, 0.65, 0.55), matWoodWarm,  blx, 0.33, 10.8);
      addMesh(new THREE.BoxGeometry(5.6, 0.95, 0.55), matWoodDark,  blx, 0.48, 10.25);
    }
    // Tubular White Soccer Goals + Center Soccer Ball
    function addSoccerGoal(gx) {
      var g = new THREE.Group();
      g.position.set(gx, 0, 19.0);
      var p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.0, 8), matPorcelain); p1.position.set(0, 1.0, -2.1); g.add(p1);
      var p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.0, 8), matPorcelain); p2.position.set(0, 1.0,  2.1); g.add(p2);
      var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.3, 8), matPorcelain); bar.rotation.x = Math.PI / 2; bar.position.set(0, 2.0, 0); g.add(bar);
      var net = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.0), new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.28, side: THREE.DoubleSide }));
      net.rotation.y = Math.PI / 2; net.position.set(gx < 0 ? -0.45 : 0.45, 1.0, 0); g.add(net);
      scene3D.add(g);
    }
    addSoccerGoal(-10.2);
    addSoccerGoal( 10.2);
    addMesh(new THREE.SphereGeometry(0.32, 12, 10), matPorcelain, 0.0, 0.32, 19.0);

    // ── ROOM 9: 学生食堂小卖部 (Cafeteria — Striped Awning Bakery + Menu Board + Café Tables & Trays) ──
    var awningTex = makeCanvasTex(192, 64, function (g, w, h) {
      for (var ax = 0; ax < w; ax += 24) {
        g.fillStyle = (((ax / 24) % 2) === 0) ? "#dc2626" : "#fff7ed";
        g.fillRect(ax, 0, 24, h);
      }
    });
    addMesh(new THREE.BoxGeometry(5.2, 1.05, 1.65), matWoodWarm, 36.1, 0.52, 12.1);
    addMesh(new THREE.BoxGeometry(4.6, 0.55, 1.15), matGlass, 36.1, 1.32, 12.1);
    var matBread = new THREE.MeshLambertMaterial({ color: 0xd97706 });
    var matNoodle = new THREE.MeshLambertMaterial({ color: 0x78350f });
    for (var bri = 0; bri < 4; bri++) {
      addMesh(new THREE.CylinderGeometry(0.18, 0.18, 0.55, 10), matBread, 34.6 + bri * 1.0, 1.18, 12.1, 0, 0, Math.PI / 2);
      addMesh(new THREE.CylinderGeometry(0.10, 0.10, 0.50, 8), matNoodle, 34.6 + bri * 1.0, 1.30, 12.1, 0, 0, Math.PI / 2);
    }
    addMesh(new THREE.BoxGeometry(5.5, 0.14, 1.9), new THREE.MeshLambertMaterial({ map: awningTex }), 36.1, 2.28, 12.4, 0.35);
    // Cafeteria Daily Menu Signboard
    var menuTex = makeCanvasTex(256, 128, function (g, w, h) {
      g.fillStyle = "#1c4a35"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#d97706"; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
      g.fillStyle = "#fef08a"; g.font = "bold 22px sans-serif"; g.textAlign = "center";
      g.fillText("購買部 · 本日限定", w / 2, 46);
      g.fillStyle = "#ffffff"; g.font = "bold 18px sans-serif";
      g.fillText("焼きそばパン ¥150  🍓牛乳 ¥110", w / 2, 90);
    });
    addMesh(new THREE.BoxGeometry(4.4, 1.25, 0.14), new THREE.MeshBasicMaterial({ map: menuTex }), 36.1, 1.85, 10.15);
    function addCafeTable(cx, cz) {
      addMesh(new THREE.CylinderGeometry(0.22, 0.45, 0.92, 12), matWoodDark, cx, 0.46, cz);
      addMesh(new THREE.CylinderGeometry(1.78, 1.78, 0.14, 20), matWoodLight, cx, 0.96, cz);
      // Cafeteria meal tray & drink cup on table
      addMesh(new THREE.BoxGeometry(0.85, 0.05, 0.58), new THREE.MeshLambertMaterial({ color: 0xf472b6 }), cx - 0.35, 1.06, cz - 0.25, 0, 0.2);
      addMesh(new THREE.CylinderGeometry(0.11, 0.09, 0.22, 10), matPorcelain, cx + 0.45, 1.14, cz + 0.25);
      var sAngles = [0.4, 2.0, 3.6, 5.2];
      for (var si = 0; si < sAngles.length; si++) {
        var sx = cx + Math.cos(sAngles[si]) * 2.15;
        var sz = cz + Math.sin(sAngles[si]) * 2.15;
        addMesh(new THREE.CylinderGeometry(0.08, 0.14, 0.52, 8), matChrome, sx, 0.26, sz);
        addMesh(new THREE.CylinderGeometry(0.36, 0.34, 0.10, 12), new THREE.MeshLambertMaterial({ color: si % 2 === 0 ? 0xf59e0b : 0xfb7185 }), sx, 0.56, sz);
      }
    }
    addCafeTable(24.5, 17.5);
    addCafeTable(32.5, 22.5);

    // ── D. Drifting 3D Sakura Petals Particle System (48 Gentle Spring Petals!) ──
    sakuraPetals3D = [];
    var petalGeo = new THREE.PlaneGeometry(0.26, 0.16);
    var petalMat1 = new THREE.MeshBasicMaterial({ color: 0xfbcfe8, side: THREE.DoubleSide, transparent: true, opacity: 0.88 });
    var petalMat2 = new THREE.MeshBasicMaterial({ color: 0xf9a8d4, side: THREE.DoubleSide, transparent: true, opacity: 0.82 });
    for (var spi = 0; spi < 48; spi++) {
      var pMesh = new THREE.Mesh(petalGeo, (spi % 2 === 0) ? petalMat1 : petalMat2);
      var px = (Math.random() - 0.5) * 86;
      var py = 0.8 + Math.random() * 6.5;
      var pz = (Math.random() - 0.5) * 64;
      pMesh.position.set(px, py, pz);
      scene3D.add(pMesh);
      sakuraPetals3D.push({
        mesh: pMesh,
        vx: 0.55 + Math.random() * 0.65,
        vy: -(0.35 + Math.random() * 0.35),
        vz: 0.40 + Math.random() * 0.55,
        ph: Math.random() * Math.PI * 2,
        sp: 1.5 + Math.random() * 2.2
      });
    }

    // ── E. Golden 3D Navigation Arrow, Tactical Partitions, RM-500HTT Wall Posters, 9 Vents & Beacons ──
    // 1) 7 Bespoke 3D Tactical Sightline Partitions (matching Goose Goose Duck cover & blind corners!)
    addMesh(new THREE.BoxGeometry(1.4, 2.15, 4.8), new THREE.MeshLambertMaterial({ color: 0x334155 }), -22.5, 1.075, -7.2); // Elec North Baffle
    addMesh(new THREE.BoxGeometry(1.46, 0.22, 4.82), new THREE.MeshBasicMaterial({ color: 0xfacc15 }), -22.5, 0.32, -7.2);
    // Elec East Amp Relay Box (Dual-Point Meltdown Node B!)
    addMesh(new THREE.BoxGeometry(1.4, 1.75, 1.2), ampMat, -20.0, 0.88, -8.3);
    addMesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: 0xef4444 }), -20.0, 1.92, -8.3);
    // 3F Corridor Split-Lane Locker Island
    addMesh(new THREE.BoxGeometry(6.8, 2.05, 1.4), new THREE.MeshLambertMaterial({ map: lockerTex }), 28.0, 1.025, -22.9);
    // Hall West & East Marble Colonnade Wings
    var matMarble = new THREE.MeshLambertMaterial({ color: 0xe7dfd1 });
    addMesh(new THREE.BoxGeometry(1.35, 2.25, 5.8), matMarble, -8.5, 1.125, -0.7);
    addMesh(new THREE.BoxGeometry(1.48, 0.16, 5.95), matBrass, -8.5, 2.26, -0.7);
    addMesh(new THREE.BoxGeometry(1.35, 2.25, 5.8), matMarble,  8.5, 1.125, -0.7);
    addMesh(new THREE.BoxGeometry(1.48, 0.16, 5.95), matBrass,  8.5, 2.26, -0.7);
    // Auditorium Backstage Velvet Partition Curtain
    addMesh(new THREE.BoxGeometry(1.15, 2.25, 4.6), matCrimson, -24.8, 1.125, 14.9);
    addMesh(new THREE.BoxGeometry(1.22, 0.14, 4.66), matBrass, -24.8, 2.26, 14.9);
    // Playground Sports Equipment Kiosk & Scoreboard Pavilion
    addMesh(new THREE.BoxGeometry(4.4, 1.95, 1.4), matWoodWarm, -6.2, 0.975, 23.5);
    addMesh(new THREE.BoxGeometry(4.6, 0.18, 1.65), matCrimson, -6.2, 2.02, 23.5);
    addMesh(new THREE.BoxGeometry(4.4, 1.95, 1.4), matWoodDark, 6.2, 0.975, 13.9);
    addMesh(new THREE.BoxGeometry(4.6, 0.18, 1.65), matBrass, 6.2, 2.02, 13.9);

    // 2) 9 Curated RM-500HTT Official K-ON! Framed Wall Posters across Sakuragaoka Campus!
    var konArt = window.HTT_KON_ART || null;
    if (konArt && konArt.posters) {
      var posterLoader = new THREE.TextureLoader();
      var posterSpecs = [
        { key: "music_band",   x:  -0.2, y: 1.78, z: -29.82, w: 3.1, h: 1.78, ry: 0 },
        { key: "music_group",  x:   6.8, y: 1.78, z: -29.82, w: 2.9, h: 1.66, ry: 0 },
        { key: "prep_tea",     x: -35.8, y: 1.75, z: -29.82, w: 2.8, h: 1.60, ry: 0 },
        { key: "sawako_mask",  x: -39.82, y: 1.68, z: -20.5, w: 2.6, h: 1.50, ry: Math.PI / 2 },
        { key: "corridor_duo", x:  28.2, y: 1.72, z: -29.82, w: 3.0, h: 1.70, ry: 0 },
        { key: "class_sunset", x:  31.2, y: 1.18, z:  -9.82, w: 2.7, h: 1.52, ry: 0 },
        { key: "aud_live",     x: -32.2, y: 1.25, z:  10.18, w: 3.1, h: 1.75, ry: 0 },
        { key: "play_cheer",   x:   6.2, y: 1.15, z:  14.66, w: 3.2, h: 1.65, ry: 0 },
        { key: "cafe_welcome", x:  23.5, y: 1.22, z:  10.18, w: 2.8, h: 1.60, ry: 0 }
      ];
      for (var psi = 0; psi < posterSpecs.length; psi++) {
        var psp = posterSpecs[psi];
        var pUrl = konArt.posters[psp.key];
        if (!pUrl) continue;
        var pTex = posterLoader.load(pUrl);
        pTex.magFilter = THREE.LinearFilter;
        pTex.minFilter = THREE.LinearFilter;
        // Golden oak picture frame backing
        addMesh(new THREE.BoxGeometry(psp.w + 0.22, psp.h + 0.22, 0.08), matWoodDark, psp.x, psp.y, psp.z, 0, psp.ry, 0);
        var pOffX = Math.sin(psp.ry) * 0.06;
        var pOffZ = Math.cos(psp.ry) * 0.06;
        addMesh(new THREE.PlaneGeometry(psp.w, psp.h), new THREE.MeshBasicMaterial({ map: pTex }), psp.x + pOffX, psp.y, psp.z + pOffZ, 0, psp.ry, 0);
      }
    }

    // 3) Golden 3D Navigation Arrow
    var arrowGeo = new THREE.ConeGeometry(0.40, 1.12, 8);
    arrowGeo.rotateX(Math.PI / 2);
    navArrowMesh = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: 0xfde047 }));
    navArrowMesh.visible = false;
    scene3D.add(navArrowMesh);

    // 4) 9 Connected Goose Goose Duck Vent / Tunnel Hatches with Hinged Lids & Network Rings
    var ventTex = makeCanvasTex(96, 96, function (g, w, h) {
      g.fillStyle = "#334155"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#94a3b8"; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
      g.fillStyle = "#0f172a";
      for (var vy = 16; vy < h - 14; vy += 13) g.fillRect(14, vy, w - 28, 7);
      g.fillStyle = "#facc15";
      g.fillRect(w - 18, h / 2 - 6, 8, 12);
    });
    var ventMat = new THREE.MeshLambertMaterial({ map: ventTex });
    var ventHoleMat = new THREE.MeshBasicMaterial({ color: 0x050814 });
    ventMeshes = [];
    for (var vi = 0; vi < VENTS.length; vi++) {
      var vt = VENTS[vi];
      var vMeta = VENT_NET_META[vt.net] || VENT_NET_META.west;
      var vGroup = new THREE.Group();
      vGroup.position.set(vt.x, 0, vt.z);
      var darkPit = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 1.38), ventHoleMat);
      darkPit.rotation.x = -Math.PI / 2; darkPit.position.y = 0.03; vGroup.add(darkPit);
      var lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.08, -0.72);
      var lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.11, 1.52), ventMat);
      lidMesh.position.set(0, 0, 0.72);
      lidPivot.add(lidMesh);
      vGroup.add(lidPivot);
      var netRing = new THREE.Mesh(
        new THREE.RingGeometry(0.95, 1.18, 20),
        new THREE.MeshBasicMaterial({ color: vMeta.hex, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
      );
      netRing.rotation.x = -Math.PI / 2; netRing.position.y = 0.04;
      netRing.visible = false;
      vGroup.add(netRing);
      scene3D.add(vGroup);
      ventMeshes.push({ group: vGroup, lidPivot: lidPivot, ring: netRing, netHex: vMeta.hex });
    }

    var ringGeo = new THREE.RingGeometry(0.68, 0.98, 24);
    for (var ki = 0; ki < TASKS.length; ki++) {
      var tk = TASKS[ki];
      var rmat = new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide });
      var rmesh = new THREE.Mesh(ringGeo, rmat);
      rmesh.rotation.x = -Math.PI / 2;
      rmesh.position.set(tk.x, 0.06, tk.z);
      scene3D.add(rmesh);
      taskBeacons.push({ id: tk.id, mesh: rmesh });
    }
    // Dual-point Amp Meltdown Node B Beacon (Electrical East)
    ampNodeBBeacon = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide }));
    ampNodeBBeacon.rotation.x = -Math.PI / 2;
    ampNodeBBeacon.position.set(AMP_FIX_POS_B.x, 0.07, AMP_FIX_POS_B.z);
    ampNodeBBeacon.visible = false;
    scene3D.add(ampNodeBBeacon);
  }

  function attachRigVisualToEntry(entry, visChar) {
    if (entry.activeVisChar === visChar) return;
    if (entry.rig && entry.rig.visual) {
      entry.root.remove(entry.rig.visual);
      if (entry.rig.bodyMesh && entry.rig.bodyMesh.geometry) entry.rig.bodyMesh.geometry.dispose();
    }
    if (entry.tonchanMesh) {
      entry.root.remove(entry.tonchanMesh);
      entry.tonchanMesh = null;
    }
    if (entry.fallbackSpr) {
      entry.root.remove(entry.fallbackSpr);
      entry.fallbackSpr = null;
    }
    entry.rig = null;
    entry.activeVisChar = visChar;

    if (visChar === "tonchan") {
      entry.tonchanMesh = makeTonchanSuit3D();
      entry.root.add(entry.tonchanMesh);
      return;
    }
    var rig = createPspRigInstance(visChar, 0);
    if (rig) {
      entry.rig = rig;
      entry.root.add(rig.visual);
    } else {
      var texSet = spriteTextures[visChar] || spriteTextures.yui;
      var spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: texSet.idle, transparent: true }));
      spr.scale.set(2.35, 2.95, 1);
      spr.position.set(0, 1.48, 0);
      entry.fallbackSpr = spr;
      entry.root.add(spr);
    }
  }

  function getOrCreatePlayerMesh(p) {
    if (playerMeshes[p.id]) return playerMeshes[p.id];
    var root = new THREE.Group();
    // Default facing toward isometric camera (+X, +Z) so PSP faces look directly at the player on spawn!
    var initYaw = Math.PI * 0.25;
    root.rotation.y = initYaw;
    scene3D.add(root);

    var shGeo = new THREE.PlaneGeometry(1.95, 1.95);
    var shMat = new THREE.MeshBasicMaterial({
      map: softShadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    });
    var shadow = new THREE.Mesh(shGeo, shMat);
    shadow.rotation.x = -Math.PI / 2;
    scene3D.add(shadow);

    var lcv = document.createElement("canvas");
    lcv.width = 288; lcv.height = 88;
    var lctx = lcv.getContext("2d");
    var ltex = new THREE.CanvasTexture(lcv);
    var lspr = new THREE.Sprite(new THREE.SpriteMaterial({ map: ltex, transparent: true, depthTest: false }));
    lspr.scale.set(3.55, 1.08, 1);
    lspr.renderOrder = 20;
    scene3D.add(lspr);

    var entry = {
      root: root,
      rig: null,
      tonchanMesh: null,
      fallbackSpr: null,
      activeVisChar: "",
      shadow: shadow,
      lcv: lcv, lctx: lctx, ltex: ltex, lspr: lspr,
      lastTag: "",
      yaw: initYaw,
      walkPhase: Math.random() * 6.28,
      idleSeed: Math.random() * 6.28,
      lastSwing: 99,
      lastAlive: true
    };
    attachRigVisualToEntry(entry, p.cosplayed ? "tonchan" : (p.disguise || p.charKey));
    playerMeshes[p.id] = entry;
    return entry;
  }

  function createDownedBodyEntry(bd) {
    var grp = new THREE.Group();
    grp.position.set(bd.x, 0, bd.z);

    var rig = createPspRigInstance(bd.charKey, 0xffd2d2);
    if (rig) {
      // Lay PSP 3D character horizontally on the floor with splayed arms!
      applyPspBodyPose(rig.cached.bodyDec.pos, rig.cached.bodyDec.skin, rig.cached.joints, rig.bodyPos, 0.55, 0.25, -0.25, 0.15, -0.15);
      rig.bodyPosAttr.needsUpdate = true;
      rig.visual.rotation.x = -Math.PI / 2;
      rig.visual.position.set(0, 0.44, 0.9);
      grp.add(rig.visual);
    } else {
      var bset = spriteTextures[bd.charKey] || spriteTextures.yui;
      var bspr = new THREE.Sprite(new THREE.SpriteMaterial({ map: bset.idle, color: 0xff8888 }));
      bspr.scale.set(2.3, 1.35, 1);
      bspr.position.set(0, 0.55, 0);
      grp.add(bspr);
    }

    // Soft red alert puddle / highlight ring under downed body
    var ring = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.25, 20),
      new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.05, 0);
    grp.add(ring);

    // Orbiting dizzy golden stars halo above head
    var starHalo = new THREE.Group();
    starHalo.position.set(0, 1.25, -0.35);
    var starMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    for (var si = 0; si < 3; si++) {
      var sa = (si / 3) * Math.PI * 2;
      var st = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), starMat);
      st.position.set(Math.cos(sa) * 0.65, 0, Math.sin(sa) * 0.65);
      starHalo.add(st);
    }
    grp.add(starHalo);

    // Floating alert badge ("💫 倒地! [报告]")
    var bcv = document.createElement("canvas");
    bcv.width = 256; bcv.height = 64;
    var bg = bcv.getContext("2d");
    bg.fillStyle = "rgba(185, 28, 28, 0.92)";
    bg.fillRect(16, 10, 224, 42);
    bg.strokeStyle = "#fde047"; bg.lineWidth = 3;
    bg.strokeRect(16, 10, 224, 42);
    bg.fillStyle = "#ffffff"; bg.font = "bold 19px sans-serif"; bg.textAlign = "center";
    bg.fillText("💫 " + (bd.name || "部员") + " 倒地!", 128, 38);
    var btex = new THREE.CanvasTexture(bcv);
    var badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: btex, transparent: true, depthTest: false }));
    badge.scale.set(3.4, 0.85, 1);
    badge.position.set(0, 2.05, 0);
    badge.renderOrder = 22;
    grp.add(badge);

    scene3D.add(grp);
    return { group: grp, rig: rig, starHalo: starHalo, ring: ring };
  }

  function renderFrame3D(dt) {
    var stepDt = dt || 0.016;
    var me = state.players[state.myId];
    if (!me) return;
    var nowMs = Date.now();
    var nowSec = nowMs * 0.001;

    // Smooth Isometric Camera Follow (35° elevation showcases adorable PSP 3D faces + full room clarity!)
    var focusX = Math.max(-35.5, Math.min(35.5, me.x));
    var focusZ = Math.max(-25.5, Math.min(23.5, me.z));
    var targetX = focusX + 20.0, targetY = 20.5, targetZ = focusZ + 20.0;
    if (camera3D.position.y === 0) {
      camera3D.position.set(targetX, targetY, targetZ);
    } else {
      camera3D.position.x += (targetX - camera3D.position.x) * 0.18;
      camera3D.position.y = targetY;
      camera3D.position.z += (targetZ - camera3D.position.z) * 0.18;
    }
    camera3D.lookAt(camera3D.position.x - 20.0, 0.85, camera3D.position.z - 20.0);

    var lightsOut = (state.sabotage.type === "lights" && me.alive && (ROLES[me.role] || ROLES.crew_member).faction !== "bad");
    ambientLight.intensity = lightsOut ? 0.16 : 0.46;
    if (hemiLight) hemiLight.intensity = lightsOut ? 0.10 : 0.44;
    dirLight.intensity = lightsOut ? 0.10 : 0.62;
    if (rimLight) rimLight.intensity = lightsOut ? 0.05 : 0.22;

    var vigEl = document.getElementById("vision-vignette");
    if (vigEl) {
      var vCls = state.ventIdx >= 0 ? "in-vent" : (lightsOut ? "lights-out" : "");
      if (vigEl.className !== vCls) vigEl.className = vCls;
    }

    // Animate Electrical Room warning beacon
    if (elecBeaconLight) {
      var bPulse = 0.5 + 0.5 * Math.sin(nowSec * (state.sabotage.type === "lights" ? 12.0 : 3.0));
      elecBeaconLight.material.color.setHex(state.sabotage.type === "lights" ? 0xef4444 : 0xf59e0b);
      elecBeaconLight.scale.set(0.85 + bPulse * 0.35, 0.85 + bPulse * 0.35, 0.85 + bPulse * 0.35);
    }

    // Animate 48 Drifting 3D Sakura Petals
    for (var spi = 0; spi < sakuraPetals3D.length; spi++) {
      var sp = sakuraPetals3D[spi];
      var pmsh = sp.mesh;
      pmsh.position.x += (sp.vx + Math.sin(nowSec * 1.4 + sp.ph) * 0.32) * stepDt;
      pmsh.position.y += sp.vy * stepDt;
      pmsh.position.z += (sp.vz + Math.cos(nowSec * 1.1 + sp.ph) * 0.28) * stepDt;
      pmsh.rotation.x = nowSec * sp.sp + sp.ph;
      pmsh.rotation.y = nowSec * (sp.sp * 0.7) + sp.ph;
      pmsh.rotation.z = Math.sin(nowSec * 2.0 + sp.ph) * 0.8;
      if (pmsh.position.y < 0.12 || pmsh.position.x > 44 || pmsh.position.z > 34) {
        pmsh.position.set((Math.random() - 0.5) * 84, 5.5 + Math.random() * 2.8, (Math.random() - 0.5) * 62);
      }
    }

    for (var dmi = 0; dmi < lockedDoorMeshes.length; dmi++) {
      lockedDoorMeshes[dmi].visible = isDoorBoxLocked(LOCKED_DOOR_BOXES[dmi]);
    }

    // Animate 9 Vent / Tunnel Hatches (open lid rattle on jump + role-gated network rings!)
    var meCanVent = canRoleVent(me.role) && me.alive;
    var pulse = 0.85 + Math.sin(nowMs * 0.007) * 0.18;
    for (var vmi = 0; vmi < ventMeshes.length; vmi++) {
      var vm = ventMeshes[vmi];
      vm.ring.visible = meCanVent;
      if (meCanVent) {
        var activeThis = (state.ventIdx === vmi);
        vm.ring.scale.set(activeThis ? 1.25 : pulse, activeThis ? 1.25 : pulse, 1);
      }
      var fxUntil = state.ventEffects[vmi] || 0;
      var targetLid = (fxUntil > nowMs) ? -1.15 : (state.ventIdx === vmi ? -0.35 : 0);
      vm.lidPivot.rotation.x += (targetLid - vm.lidPivot.rotation.x) * Math.min(1, stepDt * 14);
    }

    for (var bi = 0; bi < taskBeacons.length; bi++) {
      var bc = taskBeacons[bi];
      var myT = null;
      for (var ti = 0; ti < state.myTasks.length; ti++) {
        if (state.myTasks[ti].id === bc.id) myT = state.myTasks[ti];
      }
      bc.mesh.visible = !!(myT && !myT.done) || (bc.id === "power" && state.sabotage.type === "lights") || (bc.id === "lyrics" && state.sabotage.type === "meltdown" && !state.sabotage.ampA);
      bc.mesh.scale.set(pulse, pulse, 1);
    }
    if (ampNodeBBeacon) {
      ampNodeBBeacon.visible = (state.sabotage.type === "meltdown" && !state.sabotage.ampB);
      ampNodeBBeacon.scale.set(pulse, pulse, 1);
    }

    if (navArrowMesh) {
      var navGoal = getNearestObjective(me);
      if (navGoal && distSq(me.x, me.z, navGoal.x, navGoal.z) > 5.0) {
        var ang = Math.atan2(navGoal.x - me.x, navGoal.z - me.z);
        navArrowMesh.visible = true;
        navArrowMesh.position.set(me.x + Math.sin(ang) * 2.1, 0.58 + Math.sin(nowMs * 0.008) * 0.12, me.z + Math.cos(ang) * 2.1);
        navArrowMesh.rotation.y = ang;
        navArrowMesh.material.color.setHex(state.sabotage.type ? 0xef4444 : 0xfde047);
      } else {
        navArrowMesh.visible = false;
      }
    }

    var activeIds = {};
    for (var pid in state.players) {
      var p = state.players[pid];
      activeIds[pid] = true;
      var pm = getOrCreatePlayerMesh(p);
      var hiddenInVent = !!p.inVent || (pid === state.myId && state.ventIdx >= 0);
      var visible = (pid === state.myId) || (!hiddenInVent && canSeePoint(me, p.x, p.z));
      if (!p.alive && me.alive && state.phase === "playing") visible = false;
      if (pid === state.myId && state.ventIdx >= 0) visible = false;

      pm.root.visible = visible;
      pm.shadow.visible = visible && p.alive;
      pm.lspr.visible = visible;
      if (!visible) continue;

      var visChar = p.cosplayed ? "tonchan" : (p.disguise || p.charKey);
      if (pm.activeVisChar !== visChar) {
        attachRigVisualToEntry(pm, visChar);
        pm.lastSwing = 99;
      }

      var moving = Math.abs(p.vx) + Math.abs(p.vz) > 0.05;
      if (moving) {
        var targetYaw = Math.atan2(p.vx, p.vz);
        var diff = targetYaw - pm.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        pm.yaw += diff * Math.min(1, stepDt * 12.0);
        pm.walkPhase += stepDt * 11.2;
      }
      pm.root.rotation.y = pm.yaw;

      var bob = moving ? Math.abs(Math.sin(pm.walkPhase)) * 0.15 : Math.sin(nowSec * 2.6 + pm.idleSeed) * 0.035;
      var ghostHover = p.alive ? 0 : (0.35 + Math.sin(nowSec * 3.0 + pm.idleSeed) * 0.12);
      pm.root.position.set(p.x, Math.max(0, bob) + ghostHover, p.z);
      pm.shadow.position.set(p.x, 0.035, p.z);
      var shScale = moving ? (0.94 - bob * 0.35) : 1.0;
      pm.shadow.scale.set(shScale, shScale, 1);
      pm.lspr.position.set(p.x, 3.72 + bob + ghostHover, p.z);

      // Update PSP 3D skeletal arm/leg swing & idle head nod
      if (pm.rig) {
        var swing = moving ? Math.sin(pm.walkPhase) * 0.44 : 0;
        var legSwing = moving ? Math.sin(pm.walkPhase) * 0.50 : 0;
        var breathArm = moving ? 0 : Math.sin(nowSec * 2.6 + pm.idleSeed) * 0.035;
        if (moving || Math.abs(pm.lastSwing) > 0.005 || pm.lastSwing > 10) {
          applyPspBodyPose(
            pm.rig.cached.bodyDec.pos,
            pm.rig.cached.bodyDec.skin,
            pm.rig.cached.joints,
            pm.rig.bodyPos,
            PSP_ARM_DROP + breathArm,
            swing, -swing, -legSwing, legSwing
          );
          pm.rig.bodyPosAttr.needsUpdate = true;
          pm.lastSwing = swing;
        }
        // Subtle adorable head tilt/nod
        pm.rig.headGroup.rotation.z = moving ? (Math.sin(pm.walkPhase) * 0.055) : (Math.sin(nowSec * 1.8 + pm.idleSeed) * 0.04);
        pm.rig.headGroup.rotation.x = moving ? 0.04 : (Math.sin(nowSec * 2.6 + pm.idleSeed) * 0.03);

        // Update ghost opacity only when alive state changes
        if (pm.lastAlive !== p.alive) {
          pm.lastAlive = p.alive;
          for (var mi = 0; mi < pm.rig.mats.length; mi++) {
            pm.rig.mats[mi].transparent = !p.alive;
            pm.rig.mats[mi].opacity = p.alive ? 1.0 : 0.48;
            pm.rig.mats[mi].needsUpdate = true;
          }
        }
      } else if (pm.tonchanMesh) {
        pm.tonchanMesh.rotation.z = moving ? Math.sin(pm.walkPhase) * 0.08 : 0;
      }

      var bubbleActive = (p.bubble && p.bubbleUntil > nowMs) ? p.bubble : "";
      var cMeta = null;
      for (var cmi = 0; cmi < CHAR_CATALOG.length; cmi++) {
        if (CHAR_CATALOG[cmi].key === (p.disguise || p.charKey)) { cMeta = CHAR_CATALOG[cmi]; break; }
      }
      var dispName = p.disguise
        ? (cMeta ? (cMeta.en + " · " + cMeta.name) : "神秘部员")
        : (cMeta ? (cMeta.en + " · " + cMeta.name) : p.name);
      var tagKey = dispName + "|" + (pid === state.myId ? "YOU" : "") + "|" + bubbleActive + "|" + p.alive;
      if (pm.lastTag !== tagKey) {
        pm.lastTag = tagKey;
        var g = pm.lctx;
        g.clearRect(0, 0, 288, 88);
        if (bubbleActive) {
          g.fillStyle = "rgba(255,255,255,0.96)";
          g.fillRect(14, 2, 260, 26);
          g.strokeStyle = "#facc15"; g.lineWidth = 2;
          g.strokeRect(14, 2, 260, 26);
          g.fillStyle = "#111827";
          g.font = "bold 14px sans-serif";
          g.textAlign = "center";
          g.fillText(bubbleActive.substring(0, 15), 144, 20);
        }
        // Crisp dark frosted nameplate pill with character accent dot
        var pillY = 34, pillH = (pid === state.myId) ? 48 : 30;
        g.fillStyle = "rgba(15, 23, 42, 0.78)";
        g.fillRect(28, pillY, 232, pillH);
        g.strokeStyle = (pid === state.myId) ? "#fde047" : (cMeta ? cMeta.color : "#94a3b8");
        g.lineWidth = 2;
        g.strokeRect(28, pillY, 232, pillH);
        if (cMeta) {
          g.fillStyle = cMeta.color;
          g.beginPath(); g.arc(44, pillY + 15, 5, 0, Math.PI * 2); g.fill();
        }
        g.font = "bold 16px sans-serif";
        g.textAlign = "center";
        g.fillStyle = p.alive ? "#ffffff" : "#94a3b8";
        g.fillText(dispName, 148, pillY + 21);
        if (pid === state.myId) {
          g.font = "bold 13px sans-serif";
          g.fillStyle = "#fde047";
          g.fillText("★ [You]", 144, pillY + 41);
        }
        pm.ltex.needsUpdate = true;
      }
    }
    for (var oldId in playerMeshes) {
      if (!activeIds[oldId]) {
        scene3D.remove(playerMeshes[oldId].root);
        scene3D.remove(playerMeshes[oldId].shadow);
        scene3D.remove(playerMeshes[oldId].lspr);
        delete playerMeshes[oldId];
      }
    }

    var seenBodies = {};
    for (var k = 0; k < state.bodies.length; k++) {
      var bd = state.bodies[k];
      seenBodies[bd.id] = true;
      if (!bodyMeshes[bd.id]) {
        bodyMeshes[bd.id] = createDownedBodyEntry(bd);
      }
      var bEnt = bodyMeshes[bd.id];
      bEnt.group.position.set(bd.x, 0, bd.z);
      bEnt.group.visible = canSeePoint(me, bd.x, bd.z);
      if (bEnt.starHalo) bEnt.starHalo.rotation.y = nowSec * 3.4;
      if (bEnt.ring) {
        var bp = 0.92 + Math.sin(nowSec * 5.0) * 0.12;
        bEnt.ring.scale.set(bp, bp, 1);
      }
    }
    for (var ob in bodyMeshes) {
      if (!seenBodies[ob]) {
        scene3D.remove(bodyMeshes[ob].group);
        delete bodyMeshes[ob];
      }
    }

    renderer3D.render(scene3D, camera3D);
  }

  function getNearestObjective(me) {
    if (state.phase !== "playing" || !me) return null;
    if (state.sabotage.type === "lights") return ELEC_FIX_POS;
    if (state.sabotage.type === "meltdown") {
      if (!state.sabotage.ampA && !state.sabotage.ampB) {
        var dA = distSq(me.x, me.z, AMP_FIX_POS.x, AMP_FIX_POS.z);
        var dB = distSq(me.x, me.z, AMP_FIX_POS_B.x, AMP_FIX_POS_B.z);
        return dA <= dB ? AMP_FIX_POS : AMP_FIX_POS_B;
      }
      return !state.sabotage.ampA ? AMP_FIX_POS : AMP_FIX_POS_B;
    }
    var bestD = 1e9, navGoal = null;
    for (var nti = 0; nti < state.myTasks.length; nti++) {
      var ntObj = state.myTasks[nti];
      if (ntObj.done) continue;
      var nd = distSq(me.x, me.z, ntObj.x, ntObj.z);
      if (nd < bestD) { bestD = nd; navGoal = ntObj; }
    }
    return navGoal;
  }

  // Upgraded Legacy iOS 6-9 2D Top-Down Canvas Renderer (Detailed 9-room K-ON! campus + character portraits + sakura petals!)
  function renderFrame2D(dt) {
    if (!ctx2D || !canvas2D) return;
    var stepDt = dt || 0.016;
    var w = canvas2D.width, h = canvas2D.height;
    var me = state.players[state.myId];
    // Scenic Spring Lawn background
    ctx2D.fillStyle = "#3f6a42";
    ctx2D.fillRect(0, 0, w, h);
    if (!me) return;
    var zoomFactor = state.settings.zoomMode === "near" ? 20 : (state.settings.zoomMode === "wide" ? 32 : 25);
    var scale = Math.min(w, h) / zoomFactor;
    var focusX = Math.max(-35.5, Math.min(35.5, me.x));
    var focusZ = Math.max(-25.5, Math.min(23.5, me.z));
    ctx2D.save();
    ctx2D.translate(w / 2 - focusX * scale, h / 2 - focusZ * scale);

    // Stone courtyard apron
    ctx2D.fillStyle = "#8f877b";
    ctx2D.fillRect(-43.5 * scale, -33.5 * scale, 87 * scale, 65 * scale);

    // Rooms + rich architectural floor art
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      var rx = r.x1 * scale, rz = r.z1 * scale, rw = (r.x2 - r.x1) * scale, rh = (r.z2 - r.z1) * scale;
      ctx2D.fillStyle = "#" + ("000000" + r.floor.toString(16)).slice(-6);
      ctx2D.fillRect(rx, rz, rw, rh);

      if (r.style === "wood" || r.style === "corridor") {
        ctx2D.strokeStyle = "rgba(92,54,24,0.22)"; ctx2D.lineWidth = 1;
        for (var wy = r.z1 + 1.5; wy < r.z2; wy += 1.5) {
          ctx2D.beginPath(); ctx2D.moveTo(rx, wy * scale); ctx2D.lineTo(rx + rw, wy * scale); ctx2D.stroke();
        }
      } else if (r.style === "checker") {
        var ts = 2.0;
        for (var cy = r.z1; cy < r.z2; cy += ts) {
          for (var cx = r.x1; cx < r.x2; cx += ts) {
            if (((Math.floor(cx / ts) + Math.floor(cy / ts)) & 1) === 0) {
              ctx2D.fillStyle = "rgba(255,248,232,0.34)";
              ctx2D.fillRect(cx * scale, cy * scale, ts * scale, ts * scale);
            }
          }
        }
      } else if (r.style === "tile") {
        ctx2D.fillStyle = "rgba(250,204,21,0.35)";
        ctx2D.fillRect(rx, rz, rw, 0.7 * scale);
        ctx2D.strokeStyle = "rgba(30,41,59,0.45)"; ctx2D.lineWidth = 1;
        for (var tx = r.x1; tx < r.x2; tx += 3) { ctx2D.beginPath(); ctx2D.moveTo(tx * scale, rz); ctx2D.lineTo(tx * scale, rz + rh); ctx2D.stroke(); }
      } else if (r.style === "playground") {
        ctx2D.strokeStyle = "#c45f47"; ctx2D.lineWidth = scale * 2.1;
        ctx2D.strokeRect(rx + scale * 1.5, rz + scale * 1.5, rw - scale * 3.0, rh - scale * 3.0);
        ctx2D.strokeStyle = "rgba(255,255,255,0.75)"; ctx2D.lineWidth = 1.6;
        ctx2D.strokeRect(rx + scale * 3.0, rz + scale * 3.0, rw - scale * 6.0, rh - scale * 6.0);
        ctx2D.beginPath(); ctx2D.moveTo(r.labelX * scale, rz + scale * 3.0); ctx2D.lineTo(r.labelX * scale, rz + rh - scale * 3.0); ctx2D.stroke();
        ctx2D.beginPath(); ctx2D.arc(r.labelX * scale, r.labelZ * scale, scale * 2.4, 0, Math.PI * 2); ctx2D.stroke();
      } else if (r.style === "hall") {
        ctx2D.strokeStyle = "#e7decb"; ctx2D.lineWidth = 4;
        ctx2D.strokeRect(rx + 0.8 * scale, rz + 0.8 * scale, rw - 1.6 * scale, rh - 1.6 * scale);
        ctx2D.fillStyle = "#8c1d2b";
        ctx2D.fillRect((r.labelX - 2.3) * scale, rz, 4.6 * scale, rh);
        ctx2D.fillRect(rx, (r.labelZ - 1.9) * scale, rw, 3.8 * scale);
        ctx2D.strokeStyle = "#facc15"; ctx2D.lineWidth = 1.5;
        ctx2D.strokeRect((r.labelX - 2.0) * scale, rz, 4.0 * scale, rh);
      } else if (r.style === "stage") {
        ctx2D.fillStyle = "#9c643b";
        ctx2D.fillRect(rx, rz, rw * 0.44, rh);
        ctx2D.fillStyle = "#facc15";
        ctx2D.fillRect(rx + rw * 0.44, rz, 4, rh);
        ctx2D.fillStyle = "#8f2737";
        ctx2D.fillRect(rx + rw * 0.46, (r.labelZ - 1.8) * scale, rw * 0.54, 3.6 * scale);
      }

      // Subtle room title watermark
      ctx2D.fillStyle = "rgba(255,255,255,0.46)";
      ctx2D.font = "bold 12px sans-serif";
      ctx2D.textAlign = "center";
      ctx2D.fillText(r.name, r.labelX * scale, (r.z1 + 1.5) * scale);
    }

    for (var pi = 0; pi < PASSAGES.length; pi++) {
      var ps = PASSAGES[pi];
      ctx2D.fillStyle = "#8f6d4c";
      ctx2D.fillRect(ps.x1 * scale, ps.z1 * scale, (ps.x2 - ps.x1) * scale, (ps.z2 - ps.z1) * scale);
    }

    // Walls with warm wood cap & wainscoting shadow
    for (var wi = 0; wi < WALLS.length; wi++) {
      var wl = WALLS[wi];
      ctx2D.fillStyle = wl.renderWall ? "#8c5c33" : "#" + ("000000" + wl.color.toString(16)).slice(-6);
      ctx2D.fillRect(wl.x1 * scale, wl.z1 * scale, (wl.x2 - wl.x1) * scale, (wl.z2 - wl.z1) * scale);
      if (wl.renderWall) {
        ctx2D.strokeStyle = "#f4ecdc"; ctx2D.lineWidth = 1.5;
        ctx2D.strokeRect(wl.x1 * scale, wl.z1 * scale, (wl.x2 - wl.x1) * scale, (wl.z2 - wl.z1) * scale);
      }
    }

    // Bespoke 2D Campus Props (Music Room Tea Table + Cake + Piano + Drums, Statue, Sakura Trees, Bakery)
    ctx2D.fillStyle = "#fce7f3"; ctx2D.fillRect(-4.6 * scale, -23.6 * scale, 9.2 * scale, 5.8 * scale);
    ctx2D.fillStyle = "#fff9ef"; ctx2D.fillRect(-3.0 * scale, -22.1 * scale, 6.0 * scale, 2.8 * scale);
    ctx2D.strokeStyle = "#f472b6"; ctx2D.lineWidth = 2; ctx2D.strokeRect(-3.0 * scale, -22.1 * scale, 6.0 * scale, 2.8 * scale);
    ctx2D.fillStyle = "#fb7185"; ctx2D.beginPath(); ctx2D.arc(1.0 * scale, -20.7 * scale, 0.45 * scale, 0, Math.PI * 2); ctx2D.fill();
    ctx2D.fillStyle = "#facc15"; ctx2D.beginPath(); ctx2D.arc(0, -19.7 * scale, 0.28 * scale, 0, Math.PI * 2); ctx2D.fill();
    // Piano keys & Ritsu drum kit
    ctx2D.fillStyle = "#18181b"; ctx2D.fillRect(4.2 * scale, -28.8 * scale, 4.4 * scale, 2.2 * scale);
    ctx2D.fillStyle = "#f8fafc"; ctx2D.fillRect(4.4 * scale, -26.8 * scale, 4.0 * scale, 0.55 * scale);
    ctx2D.fillStyle = "#dc2626"; ctx2D.beginPath(); ctx2D.arc(-7.0 * scale, -27.2 * scale, 1.0 * scale, 0, Math.PI * 2); ctx2D.fill();
    ctx2D.fillStyle = "#facc15"; ctx2D.beginPath(); ctx2D.arc(-8.6 * scale, -27.5 * scale, 0.55 * scale, 0, Math.PI * 2); ctx2D.arc(-5.3 * scale, -27.4 * scale, 0.58 * scale, 0, Math.PI * 2); ctx2D.fill();
    // Tortoise & Hare bronze statue
    ctx2D.fillStyle = "#78716c"; ctx2D.beginPath(); ctx2D.arc(0, 0, 1.7 * scale, 0, Math.PI * 2); ctx2D.fill();
    ctx2D.fillStyle = "#b45309"; ctx2D.beginPath(); ctx2D.arc(0, 0, 1.15 * scale, 0, Math.PI * 2); ctx2D.fill();
    // Sakura canopies
    var t2d = [[-11.8, 12.2], [11.8, 12.2], [-11.8, 25.8], [11.8, 25.8]];
    for (var t2i = 0; t2i < t2d.length; t2i++) {
      ctx2D.fillStyle = "rgba(249,168,212,0.88)";
      ctx2D.beginPath(); ctx2D.arc(t2d[t2i][0] * scale, t2d[t2i][1] * scale, 1.9 * scale, 0, Math.PI * 2); ctx2D.fill();
      ctx2D.fillStyle = "rgba(251,207,232,0.75)";
      ctx2D.beginPath(); ctx2D.arc((t2d[t2i][0] - 0.5) * scale, (t2d[t2i][1] - 0.4) * scale, 1.1 * scale, 0, Math.PI * 2); ctx2D.fill();
    }

    // Active Task Beacons + 9 Vent Hatches + Locked Doors in 2D Fallback
    var lightsOut2D = (state.sabotage.type === "lights" && me.alive && (ROLES[me.role] || ROLES.crew_member).faction !== "bad");
    var vig2 = document.getElementById("vision-vignette");
    if (vig2) {
      var v2c = state.ventIdx >= 0 ? "in-vent" : (lightsOut2D ? "lights-out" : "");
      if (vig2.className !== v2c) vig2.className = v2c;
    }
    var meCanVent2D = canRoleVent(me.role) && me.alive;
    for (var v2i = 0; v2i < VENTS.length; v2i++) {
      var v2 = VENTS[v2i];
      var v2m = VENT_NET_META[v2.net] || VENT_NET_META.west;
      ctx2D.fillStyle = "#1e293b";
      ctx2D.fillRect((v2.x - 0.72) * scale, (v2.z - 0.72) * scale, 1.44 * scale, 1.44 * scale);
      ctx2D.strokeStyle = meCanVent2D ? v2m.color : "#64748b";
      ctx2D.lineWidth = meCanVent2D ? 2.5 : 1.2;
      ctx2D.strokeRect((v2.x - 0.72) * scale, (v2.z - 0.72) * scale, 1.44 * scale, 1.44 * scale);
    }
    for (var ld2 = 0; ld2 < LOCKED_DOOR_BOXES.length; ld2++) {
      var db2 = LOCKED_DOOR_BOXES[ld2];
      if (!isDoorBoxLocked(db2)) continue;
      ctx2D.fillStyle = "rgba(220,38,38,0.88)";
      ctx2D.fillRect(db2.x1 * scale, db2.z1 * scale, (db2.x2 - db2.x1) * scale, (db2.z2 - db2.z1) * scale);
    }
    for (var ti = 0; ti < state.myTasks.length; ti++) {
      var tk = state.myTasks[ti];
      if (!tk.done) {
        ctx2D.strokeStyle = "#facc15"; ctx2D.lineWidth = 3;
        ctx2D.beginPath(); ctx2D.arc(tk.x * scale, tk.z * scale, 0.95 * scale, 0, Math.PI * 2); ctx2D.stroke();
      }
    }

    // Golden Nav Arrow in 2D
    var navG = getNearestObjective(me);
    if (navG && distSq(me.x, me.z, navG.x, navG.z) > 5.0) {
      var a2 = Math.atan2(navG.z - me.z, navG.x - me.x);
      var ax = (me.x + Math.cos(a2) * 2.0) * scale;
      var az = (me.z + Math.sin(a2) * 2.0) * scale;
      ctx2D.fillStyle = state.sabotage.type ? "#ef4444" : "#fde047";
      ctx2D.beginPath(); ctx2D.arc(ax, az, 0.38 * scale, 0, Math.PI * 2); ctx2D.fill();
    }

    // Downed Bodies (tilted portrait + red warning ring)
    for (var bi = 0; bi < state.bodies.length; bi++) {
      var bd = state.bodies[bi];
      if (!canSeePoint(me, bd.x, bd.z)) continue;
      var bx = bd.x * scale, bz = bd.z * scale;
      ctx2D.fillStyle = "rgba(239,68,68,0.85)";
      ctx2D.beginPath(); ctx2D.arc(bx, bz, 0.92 * scale, 0, Math.PI * 2); ctx2D.fill();
      var bImg = spriteImages2D[bd.charKey] || spriteImages2D.yui;
      if (bImg && bImg.complete && bImg.naturalWidth > 0) {
        ctx2D.save();
        ctx2D.translate(bx, bz);
        ctx2D.rotate(-Math.PI / 2);
        ctx2D.drawImage(bImg, -0.8 * scale, -0.9 * scale, 1.6 * scale, 1.8 * scale);
        ctx2D.restore();
      }
      ctx2D.fillStyle = "#fde047"; ctx2D.font = "bold 11px sans-serif"; ctx2D.textAlign = "center";
      ctx2D.fillText("💫 " + bd.name + " 倒地!", bx, bz - 1.15 * scale);
    }

    // Players (Crisp Character Portraits inside Colored Badges!)
    for (var pid in state.players) {
      var p = state.players[pid];
      if (p.inVent || (pid === state.myId && state.ventIdx >= 0)) continue;
      if (pid !== state.myId && !canSeePoint(me, p.x, p.z)) continue;
      if (!p.alive && me.alive && state.phase === "playing") continue;
      var px = p.x * scale, pz = p.z * scale;
      var visKey = p.disguise || p.charKey;
      var cm = null;
      for (var ci = 0; ci < CHAR_CATALOG.length; ci++) { if (CHAR_CATALOG[ci].key === visKey) { cm = CHAR_CATALOG[ci]; break; } }
      ctx2D.save();
      if (!p.alive) ctx2D.globalAlpha = 0.5;
      // Soft ground shadow
      ctx2D.fillStyle = "rgba(15,23,42,0.35)";
      ctx2D.beginPath(); ctx2D.ellipse(px, pz + 0.55 * scale, 0.78 * scale, 0.36 * scale, 0, 0, Math.PI * 2); ctx2D.fill();
      // Accent ring
      ctx2D.fillStyle = (pid === state.myId) ? "#facc15" : (cm ? cm.color : "#38bdf8");
      ctx2D.beginPath(); ctx2D.arc(px, pz, 0.96 * scale, 0, Math.PI * 2); ctx2D.fill();
      ctx2D.fillStyle = "#0f172a";
      ctx2D.beginPath(); ctx2D.arc(px, pz, 0.84 * scale, 0, Math.PI * 2); ctx2D.fill();
      var img2 = spriteImages2D[visKey] || spriteImages2D.yui;
      if (img2 && img2.complete && img2.naturalWidth > 0) {
        ctx2D.save();
        ctx2D.beginPath(); ctx2D.arc(px, pz, 0.82 * scale, 0, Math.PI * 2); ctx2D.clip();
        ctx2D.drawImage(img2, px - 0.92 * scale, pz - 1.05 * scale, 1.84 * scale, 2.05 * scale);
        ctx2D.restore();
      }
      ctx2D.restore();
      // Name pill
      var nm = cm ? (cm.en + " · " + cm.name) : p.name;
      ctx2D.font = "bold 10px sans-serif"; ctx2D.textAlign = "center";
      ctx2D.fillStyle = "rgba(15,23,42,0.84)";
      ctx2D.fillRect(px - 39, pz - 1.55 * scale, 78, 14);
      ctx2D.fillStyle = (pid === state.myId) ? "#fde047" : "#ffffff";
      ctx2D.fillText(nm, px, pz - 1.55 * scale + 11);
    }

    // Gentle Drifting 2D Sakura Petals
    var tNow2 = Date.now() * 0.001;
    ctx2D.fillStyle = "rgba(251, 207, 232, 0.82)";
    for (var s2i = 0; s2i < sakuraPetals2D.length; s2i++) {
      var sp2 = sakuraPetals2D[s2i];
      sp2.x += sp2.vx * stepDt;
      sp2.z += sp2.vz * stepDt;
      if (sp2.x > 44 || sp2.z > 34) {
        sp2.x = -42 + Math.random() * 60;
        sp2.z = -32 + Math.random() * 40;
      }
      ctx2D.beginPath();
      ctx2D.ellipse(sp2.x * scale, sp2.z * scale, sp2.sz * scale, sp2.sz * 0.55 * scale, Math.sin(tNow2 + sp2.ph), 0, Math.PI * 2);
      ctx2D.fill();
    }
    ctx2D.restore();
  }

  // ── 9. Mini-Map Radar & Main Loop ──────────────────────────────────────────
  function drawMiniMap() {
    var cv = document.getElementById("radar-canvas");
    if (!cv) return;
    var g = cv.getContext("2d");
    g.clearRect(0, 0, cv.width, cv.height);
    var sx = cv.width / 88, sz = cv.height / 66;
    var ox = 44, oz = 33;
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      g.fillStyle = "rgba(148,163,184,0.34)";
      g.fillRect((r.x1 + ox) * sx, (r.z1 + oz) * sz, (r.x2 - r.x1) * sx, (r.z2 - r.z1) * sz);
    }
    // Locked door highlights on radar
    for (var di = 0; di < LOCKED_DOOR_BOXES.length; di++) {
      if (!isDoorBoxLocked(LOCKED_DOOR_BOXES[di])) continue;
      var db = LOCKED_DOOR_BOXES[di];
      g.fillStyle = "#ef4444";
      g.fillRect((db.x1 + ox) * sx - 1, (db.z1 + oz) * sz - 1, Math.max(3, (db.x2 - db.x1) * sx + 2), Math.max(3, (db.z2 - db.z1) * sz + 2));
    }
    var me = state.players[state.myId];
    // Vent network lines on radar for vent-capable roles
    if (me && canRoleVent(me.role)) {
      g.lineWidth = 1;
      for (var vi = 0; vi < VENTS.length; vi++) {
        var v = VENTS[vi];
        var vm = VENT_NET_META[v.net] || VENT_NET_META.west;
        g.strokeStyle = vm.color;
        for (var li = 0; li < v.links.length; li++) {
          if (v.links[li] > vi) {
            var v2 = VENTS[v.links[li]];
            g.beginPath();
            g.moveTo((v.x + ox) * sx, (v.z + oz) * sz);
            g.lineTo((v2.x + ox) * sx, (v2.z + oz) * sz);
            g.stroke();
          }
        }
      }
    }
    // Meeting bell golden square
    g.fillStyle = "#fef08a";
    g.fillRect((BELL_POS.x + ox) * sx - 2, (BELL_POS.z + oz) * sz - 2, 4, 4);
    for (var ti = 0; ti < state.myTasks.length; ti++) {
      var t = state.myTasks[ti];
      if (!t.done) {
        g.fillStyle = "#facc15";
        g.beginPath(); g.arc((t.x + ox) * sx, (t.z + oz) * sz, 2.5, 0, Math.PI * 2); g.fill();
      }
    }
    // Active sabotage red pulse dots
    if (state.sabotage.type === "lights") {
      g.fillStyle = "#ef4444";
      g.beginPath(); g.arc((ELEC_FIX_POS.x + ox) * sx, (ELEC_FIX_POS.z + oz) * sz, 3.8, 0, Math.PI * 2); g.fill();
    } else if (state.sabotage.type === "meltdown") {
      g.fillStyle = "#ef4444";
      if (!state.sabotage.ampA) { g.beginPath(); g.arc((AMP_FIX_POS.x + ox) * sx, (AMP_FIX_POS.z + oz) * sz, 3.8, 0, Math.PI * 2); g.fill(); }
      if (!state.sabotage.ampB) { g.beginPath(); g.arc((AMP_FIX_POS_B.x + ox) * sx, (AMP_FIX_POS_B.z + oz) * sz, 3.8, 0, Math.PI * 2); g.fill(); }
    }
    if (me) {
      g.fillStyle = "#4ade80";
      g.beginPath(); g.arc((me.x + ox) * sx, (me.z + oz) * sz, 3.6, 0, Math.PI * 2); g.fill();
    }
  }

  var lastPosSync = 0, lastHostSync = 0, lastPingLoop = 0;
  function mainTick(dt) {
    syncViewportSize(false);
    ensureMyPlayer();
    var me = state.players[state.myId];

    if (state.wsConnected && Date.now() - lastPingLoop > 4000) {
      lastPingLoop = Date.now();
      state.lastPingSent = lastPingLoop;
      sendWs("convoy_ping", { t: state.lastPingSent });
    }

    if (state.phase === "playing" && me) {
      state.killCd = Math.max(0, state.killCd - dt);
      state.skillCd = Math.max(0, state.skillCd - dt);
      state.ventCd = Math.max(0, (state.ventCd || 0) - dt);
      if (state.morphTimer > 0) {
        state.morphTimer = Math.max(0, state.morphTimer - dt);
        if (state.morphTimer <= 0) me.disguise = "";
      }
      if (isHost()) {
        state.sabotage.cd = Math.max(0, (state.sabotage.cd || 0) - dt);
        state.sabotage.doorCd = Math.max(0, (state.sabotage.doorCd || 0) - dt);
        if (state.sabotage.type === "meltdown") {
          state.sabotage.timer -= dt;
          if (state.sabotage.timer <= 0) {
            state.sabotage.type = "";
            declareWinner("bad", "💥 礼堂音响暴走引爆！", "未能在 45 秒内解除双点暴走音响，捣蛋鬼阵营直接获胜！");
          }
        }
      }

      var ix = state.joyX, iz = state.joyZ;
      if (state.keys[65] || state.keys[37]) ix -= 1;
      if (state.keys[68] || state.keys[39]) ix += 1;
      if (state.keys[87] || state.keys[38]) iz -= 1;
      if (state.keys[83] || state.keys[40]) iz += 1;
      var len = Math.sqrt(ix * ix + iz * iz);
      if (len > 0.05 && state.ventIdx < 0 && !state.activeModal) {
        if (len > 1) { ix /= len; iz /= len; }
        var wx = ix, wz = iz;
        if (!use2DFallback) {
          wx = (ix + iz) * 0.7071;
          wz = (iz - ix) * 0.7071;
        }
        var spd = me.alive ? (me.cosplayed ? 5.2 : 6.2) : 8.0;
        var nx = me.x + wx * spd * dt;
        var nz = me.z + wz * spd * dt;
        if (!me.alive || !collidesAt(nx, me.z)) me.x = nx;
        if (!me.alive || !collidesAt(me.x, nz)) me.z = nz;
        me.vx = wx; me.vz = wz;
        if (Math.abs(ix) > 0.08) me.dir = ix < 0 ? -1 : 1;
      } else {
        me.vx = 0; me.vz = 0;
      }

      for (var pid in state.players) {
        if (pid === state.myId) continue;
        var rp = state.players[pid];
        if (!rp.isBot && rp.tx !== undefined) {
          rp.x += (rp.tx - rp.x) * Math.min(1, dt * 11);
          rp.z += (rp.tz - rp.z) * Math.min(1, dt * 11);
        }
      }

      if (state.wsConnected && Date.now() - lastPosSync > 95) {
        lastPosSync = Date.now();
        sendWs("gd_pos", {
          x: Math.round(me.x * 100) / 100,
          z: Math.round(me.z * 100) / 100,
          vx: Math.round(me.vx * 10) / 10,
          vz: Math.round(me.vz * 10) / 10,
          dir: me.dir,
          disguise: me.disguise || "",
          inVent: state.ventIdx >= 0
        });
      }
      // Host stale-peer watchdog (15s silence -> clean host migration / disconnect cleanup)
      if (state.wsConnected && state.hostId !== state.myId) {
        var hostP = state.players[state.hostId];
        if (hostP && !hostP.isBot && hostP.lastSeen && (Date.now() - hostP.lastSeen > 15000)) {
          hostP.disconnected = true;
          recomputeHost();
          if (state.hostId === state.myId) {
            addChatLog("系统", "👑 原房主断线，已自动接管房主继续对局！");
            broadcastRoomSync();
          }
        }
      }
    }

    updateBotsAI(dt);
    if (isHost() && state.wsConnected && state.phase === "playing" && Date.now() - lastHostSync > 1800) {
      lastHostSync = Date.now();
      broadcastRoomSync();
    }
    if (state.phase === "meeting" && state.meeting) {
      updateMeetingTimerUI();
      if (isHost() && Date.now() >= state.meeting.endTs) tallyMeetingVotes();
    }

    updateHUDAndButtons();
    drawMiniMap();
    if (use2DFallback) renderFrame2D(dt);
    else renderFrame3D(dt);
  }

  // ── 10. HUD, Vent Network UI, Collapsible Panels & Action Proximity ────────
  function canRoleVent(role) {
    var r = ROLES[role] || ROLES.crew_member;
    return r.faction === "bad";
  }

  function getCharAvatarSrc(charKey) {
    var art = window.HTT_KON_ART;
    if (art && art.avatars && art.avatars[charKey]) return art.avatars[charKey];
    if (window.HTT_CHIBI_SPRITES && window.HTT_CHIBI_SPRITES[charKey] && window.HTT_CHIBI_SPRITES[charKey].idle) {
      return window.HTT_CHIBI_SPRITES[charKey].idle[0];
    }
    var cm = null;
    for (var i = 0; i < CHAR_CATALOG.length; i++) {
      if (CHAR_CATALOG[i].key === charKey) { cm = CHAR_CATALOG[i]; break; }
    }
    return makeProceduralChibiDataURL(cm || CHAR_CATALOG[0], "idle");
  }

  function renderVentNavBar() {
    var bar = document.getElementById("vent-nav-bar");
    if (!bar) return;
    var me = state.players[state.myId];
    if (state.phase !== "playing" || !me || !me.alive || state.ventIdx < 0 || state.ventIdx >= VENTS.length) {
      bar.style.display = "none";
      return;
    }
    var cur = VENTS[state.ventIdx];
    var netM = VENT_NET_META[cur.net] || VENT_NET_META.west;
    var html = '<div class="vent-bar-head" style="color:' + netM.color + '">🕳️ [' + netM.name + '] 当前藏身：' + cur.name + '（点击节点穿梭或钻出）</div><div class="vent-bar-btns">';
    for (var li = 0; li < cur.links.length; li++) {
      var targetIdx = cur.links[li];
      var tv = VENTS[targetIdx];
      if (!tv) continue;
      var arrow = (tv.z < cur.z - 4) ? "⬆️ " : ((tv.z > cur.z + 4) ? "⬇️ " : (tv.x < cur.x ? "⬅️ " : "➡️ "));
      html += '<button class="vent-hop-btn" style="border-color:' + netM.color + '" onclick="HTT_GD.onHopVent(' + targetIdx + ')">' + arrow + tv.name + '</button>';
    }
    html += '<button class="vent-hop-btn exit-btn" onclick="HTT_GD.onExitVent()">🚪 钻出暗道 (EXIT)</button></div>';
    bar.innerHTML = html;
    bar.style.borderColor = netM.color;
    bar.style.display = "block";
  }

  function enterVentLocal(vi) {
    var me = state.players[state.myId];
    if (!me || !me.alive || vi < 0 || vi >= VENTS.length) return;
    if (state.ventCd > 0) {
      showToast("⏳ 暗道盖板冷却中 (" + Math.ceil(state.ventCd) + "s)");
      return;
    }
    state.ventIdx = vi;
    me.x = VENTS[vi].x;
    me.z = VENTS[vi].z;
    me.inVent = true;
    state.ventEffects[vi] = Date.now() + 900;
    playSfx("step");
    sendOrRunAction({ sub: "vent_fx", ventIdx: vi, inVent: true, kind: "enter" });
    renderVentNavBar();
    showToast("🕳️ 已钻入【" + VENTS[vi].name + "】！点击下方节点穿梭，注意出口风险！");
  }

  function hopVentLocal(targetIdx) {
    var me = state.players[state.myId];
    if (!me || !me.alive || state.ventIdx < 0) return;
    var cur = VENTS[state.ventIdx];
    if (!cur || cur.links.indexOf(targetIdx) === -1) return;
    state.ventIdx = targetIdx;
    me.x = VENTS[targetIdx].x;
    me.z = VENTS[targetIdx].z;
    state.ventEffects[targetIdx] = Date.now() + 700;
    playSfx("click");
    sendOrRunAction({ sub: "vent_fx", ventIdx: targetIdx, inVent: true, kind: "hop" });
    renderVentNavBar();
    showToast("🕳️ 地下暗道潜行至：" + VENTS[targetIdx].name);
  }

  function exitVentLocal() {
    var me = state.players[state.myId];
    if (!me || state.ventIdx < 0) return;
    var outIdx = state.ventIdx;
    var outPt = resolveWalkablePoint(VENTS[outIdx].x, VENTS[outIdx].z, false);
    me.x = outPt.x;
    me.z = outPt.z;
    me.inVent = false;
    state.ventIdx = -1;
    state.ventCd = 2.8;
    state.ventEffects[outIdx] = Date.now() + 900;
    playSfx("step");
    sendOrRunAction({ sub: "vent_fx", ventIdx: outIdx, inVent: false, kind: "exit" });
    renderVentNavBar();
    showToast("💨 已从【" + VENTS[outIdx].name + "】钻出！");
  }

  function findNearestTask(me) {
    if (state.sabotage.type === "lights" && distSq(me.x, me.z, ELEC_FIX_POS.x, ELEC_FIX_POS.z) < 9.5) {
      return { id: "fix_lights", name: "紧急合闸恢复供电", kind: "fix_lights", icon: "⚡", isSabFix: true };
    }
    if (state.sabotage.type === "meltdown") {
      if (!state.sabotage.ampA && distSq(me.x, me.z, AMP_FIX_POS.x, AMP_FIX_POS.z) < 9.5) {
        return { id: "fix_amp", name: "关闭大讲堂主调音台 (节点A)", kind: "fix_amp", icon: "🚨", isSabFix: true, sabNode: "A" };
      }
      if (!state.sabotage.ampB && distSq(me.x, me.z, AMP_FIX_POS_B.x, AMP_FIX_POS_B.z) < 9.5) {
        return { id: "fix_amp", name: "关闭配电室功放稳压闸 (节点B)", kind: "fix_amp", icon: "🚨", isSabFix: true, sabNode: "B" };
      }
    }
    for (var i = 0; i < state.myTasks.length; i++) {
      var t = state.myTasks[i];
      if (!t.done && distSq(me.x, me.z, t.x, t.z) < 8.5) return t;
    }
    return null;
  }

  function findNearestTarget(me, maxDist) {
    var best = null, bestD = maxDist * maxDist;
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.alive || pid === me.id) continue;
      var d = distSq(me.x, me.z, p.x, p.z);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  function findNearestVent(me) {
    for (var i = 0; i < VENTS.length; i++) {
      if (distSq(me.x, me.z, VENTS[i].x, VENTS[i].z) < 6.0) return i;
    }
    return -1;
  }

  function findNearestBody(me) {
    for (var i = 0; i < state.bodies.length; i++) {
      var b = state.bodies[i];
      if (distSq(me.x, me.z, b.x, b.z) < 12.0) return b;
    }
    return null;
  }

  function distSq(x1, z1, x2, z2) { return (x1 - x2) * (x1 - x2) + (z1 - z2) * (z1 - z2); }

  function applyHudLayoutSettings() {
    var tBox = document.getElementById("hud-task-box");
    var tBtn = document.getElementById("btn-toggle-tasks");
    if (tBox) {
      tBox.className = "task-box" + (state.settings.tasksCollapsed ? " collapsed" : "");
    }
    if (tBtn) {
      tBtn.textContent = state.settings.tasksCollapsed ? "▸" : "▾";
    }
    var cDrawer = document.getElementById("chat-drawer");
    var cBtn = document.getElementById("btn-toggle-chat");
    var cDot = document.getElementById("chat-unread-dot");
    var cPrev = document.getElementById("chat-preview-pill");
    if (cDrawer) cDrawer.className = "chat-drawer" + (state.settings.chatOpen ? " open" : "");
    if (cBtn) cBtn.className = "mini-hud-btn" + (state.settings.chatOpen ? " active" : "");
    if (state.settings.chatOpen) state.chatUnread = false;
    if (cDot) cDot.style.display = state.chatUnread ? "block" : "none";
    if (cPrev && state.settings.chatOpen) cPrev.style.display = "none";
  }

  function updateHUDAndButtons() {
    var me = state.players[state.myId];
    if (!me) return;
    var aliveCnt = 0, totalCnt = 0;
    for (var k in state.players) { totalCnt++; if (state.players[k].alive) aliveCnt++; }

    var roomPrefix = state.netMode === "local" ? "📡面对面#" : "#";
    var connLabel = state.wsConnected ? (state.netMode === "local" ? "局域网直连" : (state.pingMs + "ms")) : "本地AI";
    document.getElementById("hud-room").textContent = roomPrefix + state.roomNum + " · " + connLabel;
    document.getElementById("hud-alive").textContent = "幸存 " + aliveCnt + "/" + totalCnt;
    var rm = getRoomAt(me.x, me.z);
    var rInfo = ROLES[me.role] || ROLES.crew_member;
    var roleEl = document.getElementById("hud-role-pill");
    roleEl.textContent = (rm ? "📍" + rm.name + " · " : "") + rInfo.badge + (me.alive ? "" : " (幽灵)");
    roleEl.style.color = rInfo.color;

    var safeTotal = Math.max(1, state.taskTotal);
    var safeDone = Math.max(0, Math.min(safeTotal, state.taskDone));
    var pct = Math.round((safeDone / safeTotal) * 100);
    document.getElementById("hud-task-pct").textContent = "社团任务: " + safeDone + "/" + safeTotal + " (" + pct + "%)";
    var barFill = document.getElementById("task-bar-fill");
    if (barFill) barFill.style.width = pct + "%";

    var tHtml = "";
    for (var i = 0; i < state.myTasks.length; i++) {
      var t = state.myTasks[i];
      tHtml += '<div class="' + (t.done ? "t-done" : "t-todo") + '">' + (t.done ? "✔ " : "• ") + t.name + " (" + t.room.replace("樱高", "").replace("演奏室外", "") + ")</div>";
    }
    var tBox = document.getElementById("hud-task-list");
    if (tBox && tBox.dataset.sig !== tHtml) { tBox.dataset.sig = tHtml; tBox.innerHTML = tHtml; }

    var sabBanner = document.getElementById("sab-alarm");
    if (state.sabotage.type === "lights") {
      sabBanner.style.display = "block";
      sabBanner.textContent = "💡 全校断电！快去【社团配电室】合闸！";
    } else if (state.sabotage.type === "meltdown") {
      sabBanner.style.display = "block";
      var doneNodes = (state.sabotage.ampA ? 1 : 0) + (state.sabotage.ampB ? 1 : 0);
      var remTxt = !state.sabotage.ampA && !state.sabotage.ampB ? "大讲堂+配电室" : (!state.sabotage.ampA ? "大讲堂舞台" : "配电室东闸");
      sabBanner.textContent = "🚨 音响暴走 " + Math.ceil(state.sabotage.timer) + "s (" + doneNodes + "/2)！快去【" + remTxt + "】";
    } else if (state.sabotage.doorUntil > Date.now()) {
      var zLabels = { north: "北翼音乐室", center: "中庭大厅", south: "南翼礼堂食堂", all: "全校" };
      var zl = zLabels[state.sabotage.doorZone || "center"] || "中庭";
      sabBanner.style.display = "block";
      sabBanner.textContent = "🚪 " + zl + "隔断门已反锁 (" + Math.ceil((state.sabotage.doorUntil - Date.now()) / 1000) + "s)";
    } else {
      sabBanner.style.display = "none";
    }

    var nearTask = findNearestTask(me);
    var nearBody = me.alive ? findNearestBody(me) : null;
    var nearBell = me.alive && !state.sabotage.type && state.emergencyLeft > 0 && distSq(me.x, me.z, BELL_POS.x, BELL_POS.z) < 13.0;
    var nearVent = (me.alive && canRoleVent(me.role)) ? findNearestVent(me) : -1;

    var guideEl = document.getElementById("hud-guide-tip");
    if (guideEl) {
      if (state.phase !== "playing" || !state.settings.showGuide || state.ventIdx >= 0) {
        guideEl.style.display = "none";
      } else {
        guideEl.style.display = "block";
        if (state.sabotage.type === "lights") {
          guideEl.textContent = "⚡ 全校断电！跟红色箭头去【社团配电室】点【互动】合闸";
        } else if (state.sabotage.type === "meltdown") {
          var nextAmp = !state.sabotage.ampA ? "大讲堂舞台(A)" : "配电室东侧功放闸(B)";
          guideEl.textContent = "🚨 双点音响暴走！冲向【" + nextAmp + "】点【互动】拆解";
        } else if (nearBody) {
          guideEl.textContent = "⚠️ 发现倒地部员！立即点右下角【报告】召开茶会！";
        } else if (nearTask) {
          guideEl.textContent = "✨ 已到达【" + nearTask.name + "】！点右下角【互动 / 任务】开始操作";
        } else if (rInfo.faction === "bad") {
          guideEl.textContent = nearVent >= 0
            ? ("🕳️ 旁边有【" + VENTS[nearVent].name + "】暗道！点【钻入暗道】可跨房间潜行")
            : "😈 捣蛋鬼：假装做任务博信任，趁落单偷袭后钻暗道逃离！";
        } else {
          var nextT = getNearestObjective(me);
          if (nextT && nextT.room) {
            guideEl.textContent = "🎯 跟金色箭头去【" + nextT.room + "】做「" + nextT.name + "」";
          } else {
            guideEl.textContent = "✅ 个人任务全满！去巡逻观察谁走位可疑，或回演奏室按警铃开会";
          }
        }
      }
    }

    var ventBtnLbl = state.ventIdx >= 0
      ? "钻出暗道\n(EXIT)"
      : (nearVent >= 0 && !nearTask ? (state.ventCd > 0 ? ("暗道 " + Math.ceil(state.ventCd) + "s\n(VENT)") : "钻入暗道\n(VENT)") : "互动 / 任务\n(USE)");
    setBtnState("btn-use", !!(nearTask || (nearVent >= 0 && state.ventCd <= 0) || state.ventIdx >= 0), ventBtnLbl);
    setBtnState("btn-report", !!nearBody, "报告\n(REPORT)");
    setBtnState("btn-meet", nearBell, "开会 / 警铃\n(MEETING)");

    var btnSab = document.getElementById("btn-sab");
    var btnSkill = document.getElementById("btn-skill");
    if (rInfo.faction === "bad" && me.alive) {
      btnSab.style.display = "flex";
      setBtnState("btn-sab", true, "破坏\n(SABOTAGE)");
      btnSkill.style.display = "flex";
      var nt = findNearestTarget(me, 3.3);
      var cdTxt = state.killCd > 0 ? ("冷却 " + Math.ceil(state.killCd) + "s") : (me.role === "duck_morph" && !nt ? "变装潜行" : "偷袭淘汰");
      setBtnState("btn-skill", state.killCd <= 0 && (!!nt || me.role === "duck_morph"), cdTxt + "\n(SKILL)");
    } else if (me.role === "sheriff_mio" && me.alive) {
      btnSab.style.display = "none";
      btnSkill.style.display = "flex";
      var st = findNearestTarget(me, 3.3);
      setBtnState("btn-skill", state.killCd <= 0 && !!st, (state.killCd > 0 ? "执剑 " + Math.ceil(state.killCd) + "s" : "正义执剑") + "\n(SHERIFF)");
    } else if (me.role === "detective_yui" && me.alive) {
      btnSab.style.display = "none";
      btnSkill.style.display = "flex";
      var dt = findNearestTarget(me, 4.2);
      setBtnState("btn-skill", state.skillCd <= 0 && !!dt, (state.skillCd > 0 ? "洞察 " + Math.ceil(state.skillCd) + "s" : "灵感查验") + "\n(DETECT)");
    } else if (me.role === "pelican_cosplay" && me.alive) {
      btnSab.style.display = "none";
      btnSkill.style.display = "flex";
      var pt = findNearestTarget(me, 3.4);
      setBtnState("btn-skill", state.skillCd <= 0 && !!pt && !pt.cosplayed, (state.skillCd > 0 ? "换装 " + Math.ceil(state.skillCd) + "s" : "套吨酱服") + "\n(COSPLAY)");
    } else {
      btnSab.style.display = "none";
      btnSkill.style.display = "none";
    }
  }

  function setBtnState(id, enabled, label) {
    var el = document.getElementById(id);
    if (!el) return;
    if (el.dataset.lbl !== label) { el.dataset.lbl = label; el.innerText = label; }
    el.className = "act-btn" + (enabled ? " active" : " disabled");
  }

  // ── 11. Settings, Exit Confirmation & Modal Lifecycle Management ───────────
  var activeTaskCleanups = [];
  function addTaskCleanup(fn) { activeTaskCleanups.push(fn); }
  function addTaskInterval(fn, ms) {
    var id = setInterval(fn, ms);
    activeTaskCleanups.push(function () { clearInterval(id); });
    return id;
  }
  function addTaskTimeout(fn, ms) {
    var id = setTimeout(fn, ms);
    activeTaskCleanups.push(function () { clearTimeout(id); });
    return id;
  }
  function clearTaskCleanups() {
    for (var i = 0; i < activeTaskCleanups.length; i++) {
      try { activeTaskCleanups[i](); } catch (e) {}
    }
    activeTaskCleanups = [];
  }

  function openModalBase(mode, title, closeLabel) {
    clearTaskCleanups();
    state.activeModal = mode;
    document.getElementById("modal-title").textContent = title;
    var cb = document.getElementById("modal-close-btn");
    if (cb) cb.textContent = closeLabel || "关闭 ✕";
    syncModalLayout();
    document.getElementById("modal-overlay").style.display = "flex";
    var card = document.getElementById("modal-card");
    if (card) card.scrollTop = 0;
    return document.getElementById("modal-body");
  }

  function closeModal() {
    clearTaskCleanups();
    state.activeModal = null;
    document.getElementById("modal-overlay").style.display = "none";
  }

  function openSettingsModal() {
    var box = openModalBase("settings", "⚙️ 游戏设置 · 樱高推理", "返回对局 ✕");
    var z = state.settings.zoomMode;
    function segCls(active) { return "char-chip" + (active ? " sel" : ""); }
    box.innerHTML =
      '<div class="setting-row"><span>🔊 角色离线语音播报</span><button class="' + segCls(state.settings.voiceEnabled) + '" onclick="HTT_GD.onToggleSetting(\'voiceEnabled\')">' + (state.settings.voiceEnabled ? "已开启" : "已静音") + '</button></div>' +
      '<div class="setting-row"><span>🎵 任务交互音效</span><button class="' + segCls(state.settings.sfxEnabled) + '" onclick="HTT_GD.onToggleSetting(\'sfxEnabled\')">' + (state.settings.sfxEnabled ? "已开启" : "已关闭") + '</button></div>' +
      '<div class="setting-row"><span>📷 视角缩放调节</span><div class="setting-seg">' +
        '<button class="' + segCls(z === "near") + '" onclick="HTT_GD.onSetZoom(\'near\')">近景</button>' +
        '<button class="' + segCls(z === "normal") + '" onclick="HTT_GD.onSetZoom(\'normal\')">标准</button>' +
        '<button class="' + segCls(z === "wide") + '" onclick="HTT_GD.onSetZoom(\'wide\')">广角</button>' +
      '</div></div>' +
      '<div class="setting-row"><span>📋 左上角任务列表</span><button class="' + segCls(!state.settings.tasksCollapsed) + '" onclick="HTT_GD.onToggleTasks(true)">' + (state.settings.tasksCollapsed ? "已折叠" : "已展开") + '</button></div>' +
      '<div class="setting-row"><span>🎯 底部目标引导条</span><button class="' + segCls(state.settings.showGuide) + '" onclick="HTT_GD.onToggleSetting(\'showGuide\')">' + (state.settings.showGuide ? "显示中" : "已隐藏") + '</button></div>' +
      '<div style="display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap;-webkit-justify-content:space-between;justify-content:space-between;margin-top:10px">' +
        '<button class="big-gold-btn" style="background:#38bdf8;color:#0f172a;margin:3px" onclick="HTT_GD.onShowRole()">📖 身份与玩法</button>' +
        '<button class="big-gold-btn" style="background:#f59e0b;color:#111827;margin:3px" onclick="HTT_GD.onConfirmBackToLobby()">🔄 返回大厅</button>' +
        '<button class="big-gold-btn" style="background:#dc2626;color:#ffffff;margin:3px" onclick="HTT_GD.onConfirmExit()">🚪 退出游戏</button>' +
      '</div>';
  }

  function openConfirmModal(kind) {
    var isExit = (kind === "exit");
    var box = openModalBase(isExit ? "confirm_exit" : "confirm_lobby", isExit ? "🚪 确认退出樱高推理？" : "🔄 确认返回房间大厅？", "取消 ✕");
    box.innerHTML =
      '<div class="task-stage-box">' +
        '<p style="margin:6px 0 12px;font-size:13px;line-height:1.5;color:#e2e8f0">' +
        (isExit
          ? '确定要退出「樱高推理」并返回放课后棋牌室吗？<br/><span style="color:#94a3b8;font-size:11.5px">当前对局进度将不会保留。</span>'
          : '确定要结束当前对局并返回房间大厅吗？<br/><span style="color:#94a3b8;font-size:11.5px">你可以在大厅重新选择角色、房号与 AI 人数。</span>') +
        '</p>' +
        '<div class="task-btn-row">' +
          '<button class="big-gold-btn" style="background:#334155;color:#f8fafc" onclick="HTT_GD.onCloseModal()">继续游玩</button>' +
          (isExit ? '<button class="big-gold-btn" style="background:#f59e0b;color:#111827" onclick="HTT_GD.onBackToLobby()">仅返回大厅</button>' : '') +
          '<button class="big-gold-btn" style="background:#dc2626;color:#ffffff" onclick="' + (isExit ? 'HTT_GD.onExitApp()' : 'HTT_GD.onBackToLobby()') + '">' + (isExit ? '确认退出' : '确认返回大厅') + '</button>' +
        '</div>' +
      '</div>';
  }

  // ── 12. 8 Bespoke 10–30s Multi-Step Interactive Club Tasks ─────────────────
  function sendOrRunAction(payload) {
    if (isHost()) processAuthoritativeAction(state.myId, payload);
    else sendWs("gd_action", payload);
  }

  function openTaskMiniGame(task) {
    var box = openModalBase("task", (task.icon || "🎸") + " " + task.name, "取消离开 ✕");
    var me = state.players[state.myId];
    var mugiSpd = (me && me.role === "tea_mugi") ? 1.2 : 1.0;
    var isGood = !me || (ROLES[me.role] || ROLES.crew_member).faction === "good";
    var finished = false;

    function finishTask() {
      if (finished) return;
      finished = true;
      playSfx("done");
      closeModal();
      playVoice(state.myChar, "task");
      if (task.isSabFix) {
        sendOrRunAction({ sub: "fix_sabotage", node: task.sabNode || "A" });
      } else {
        task.done = true;
        if (isGood) {
          showToast("✅ 完成社团任务：" + task.name + "！社团进度 +1");
          sendOrRunAction({ sub: "task_done", taskId: task.id });
        } else {
          showToast("🎭 伪装任务完成：" + task.name + "（坏人/中立不计入好人总进度）");
        }
      }
    }

    function bindHoldButton(btn, onDown, onUp) {
      var pressed = false;
      var downFn = function (e) {
        if (e && e.preventDefault) e.preventDefault();
        if (pressed) return;
        pressed = true;
        onDown();
      };
      var upFn = function () {
        if (!pressed) return;
        pressed = false;
        onUp();
      };
      btn.addEventListener("mousedown", downFn);
      btn.addEventListener("touchstart", downFn);
      window.addEventListener("mouseup", upFn);
      window.addEventListener("touchend", upFn);
      window.addEventListener("touchcancel", upFn);
      addTaskCleanup(function () {
        window.removeEventListener("mouseup", upFn);
        window.removeEventListener("touchend", upFn);
        window.removeEventListener("touchcancel", upFn);
      });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TASK 1: 🍵 泡红茶 (3-Step Darjeeling Tea Ceremony ~15s)
    // ─────────────────────────────────────────────────────────────────────────
    if (task.kind === "tea") {
      var teaStep = 1;
      function renderTeaStep1() {
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 1/3 · 烧水控温</span><span id="tea-s1-st">保持在 88°C~96°C 达 3.0 秒</span></div>' +
          '<div class="task-stage-box">' +
            '<div style="font-size:22px;font-weight:900;color:#fde047" id="tea-temp">62°C</div>' +
            '<div style="position:relative;width:100%;height:20px;background:#1e293b;border-radius:10px;margin:8px 0;overflow:hidden;border:1px solid #475569">' +
              '<div style="position:absolute;left:76%;width:16%;top:0;bottom:0;background:rgba(34,197,94,0.45);border-left:2px solid #4ade80;border-right:2px solid #4ade80"></div>' +
              '<div id="tea-tbar" style="width:24%;height:100%;background:linear-gradient(90deg,#38bdf8,#f59e0b,#ef4444)"></div>' +
            '</div>' +
            '<div class="task-prog-bg"><div id="tea-hold-p" class="task-prog-fill"></div></div>' +
            '<button id="tea-heat-btn" class="big-gold-btn" style="padding:10px 22px;font-size:13px">🔥 按住加热水壶（松开降温）</button>' +
          '</div>';
        var temp = 62, holdSec = 0, heating = false;
        var hBtn = document.getElementById("tea-heat-btn");
        bindHoldButton(hBtn, function () { heating = true; }, function () { heating = false; });
        var iv = addTaskInterval(function () {
          temp += heating ? (1.15 * mugiSpd) : -0.68;
          if (temp < 50) temp = 50;
          if (temp > 100) temp = 100;
          var pctT = ((temp - 50) / 50) * 100;
          var tb = document.getElementById("tea-tbar");
          var tt = document.getElementById("tea-temp");
          if (tb) tb.style.width = pctT + "%";
          if (tt) {
            tt.textContent = Math.round(temp) + "°C" + (temp >= 88 && temp <= 96 ? " ✨ 黄金水温！" : (temp > 96 ? " 🔥 过烫快松手！" : " 💧 升温中"));
            tt.style.color = (temp >= 88 && temp <= 96) ? "#4ade80" : (temp > 96 ? "#f87171" : "#fde047");
          }
          if (temp >= 88 && temp <= 96) {
            holdSec += 0.08 * mugiSpd;
            var hp = document.getElementById("tea-hold-p");
            if (hp) hp.style.width = Math.min(100, (holdSec / 3.0) * 100) + "%";
            if (holdSec >= 3.0) {
              clearInterval(iv);
              playSfx("step");
              teaStep = 2;
              renderTeaStep2();
            }
          }
        }, 80);
      }

      function renderTeaStep2() {
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 2/3 · 匀速注入大吉岭红茶</span><span id="tea-s2-pct">0%</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 8px;font-size:12px;color:#cbd5e1">按住茶壶缓缓注茶，倒满优雅瓷杯（约 5 秒）♪</p>' +
            '<div class="task-prog-bg" style="height:22px"><div id="tea-pour-bar" class="task-prog-fill" style="background:linear-gradient(90deg,#b45309,#f59e0b,#fde047)"></div></div>' +
            '<button id="tea-pour-btn" class="big-gold-btn" style="padding:10px 24px;font-size:13px">🫖 按住倾倒红茶</button>' +
          '</div>';
        var pour = 0, pouring = false;
        bindHoldButton(document.getElementById("tea-pour-btn"), function () { pouring = true; }, function () { pouring = false; });
        var iv = addTaskInterval(function () {
          if (!pouring) return;
          pour += 1.65 * mugiSpd;
          var pb = document.getElementById("tea-pour-bar");
          var pt = document.getElementById("tea-s2-pct");
          if (pb) pb.style.width = Math.min(100, pour) + "%";
          if (pt) pt.textContent = Math.min(100, Math.round(pour)) + "%";
          if (pour >= 100) {
            clearInterval(iv);
            playSfx("step");
            teaStep = 3;
            renderTeaStep3();
          }
        }, 80);
      }

      function renderTeaStep3() {
        var items = [
          { lbl: "🍰 1. 切下海绵蛋糕", done: false },
          { lbl: "🍓 2. 点缀新鲜草莓", done: false },
          { lbl: "🥄 3. 摆好银质茶匙", done: false }
        ];
        var nextIdx = 0;
        var busy = false;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 3/3 · 摆放放课后下午茶点</span><span id="tea-s3-st">0 / 3</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 6px;font-size:12px;color:#cbd5e1">按顺序点击完成精致茶点摆盘（每步需稍候装盘）</p>' +
            '<div class="task-prog-bg"><div id="tea-s3-bar" class="task-prog-fill"></div></div>' +
            '<div id="tea-s3-row" class="task-btn-row"></div>' +
          '</div>';
        var row = document.getElementById("tea-s3-row");
        for (var i = 0; i < items.length; i++) {
          (function (idx) {
            var b = document.createElement("button");
            b.className = "big-gold-btn";
            b.textContent = items[idx].lbl;
            b.onclick = function () {
              if (busy || items[idx].done) return;
              if (idx !== nextIdx) { playSfx("err"); showToast("⚠️ 请按 1 → 2 → 3 顺序摆盘哦！"); return; }
              busy = true;
              b.textContent = "⏳ 摆盘中...";
              b.style.background = "#38bdf8";
              addTaskTimeout(function () {
                items[idx].done = true;
                busy = false;
                nextIdx++;
                b.style.background = "#22c55e";
                b.style.color = "#fff";
                b.textContent = "✔ " + items[idx].lbl;
                b.disabled = true;
                var stEl = document.getElementById("tea-s3-st");
                var barEl = document.getElementById("tea-s3-bar");
                if (stEl) stEl.textContent = nextIdx + " / 3";
                if (barEl) barEl.style.width = Math.round((nextIdx / 3) * 100) + "%";
                playSfx("step");
                if (nextIdx >= 3) addTaskTimeout(finishTask, 350);
              }, Math.round(1050 / mugiSpd));
            };
            row.appendChild(b);
          })(i);
        }
      }
      renderTeaStep1();
      return;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TASK 2: 🎸 给吉他调音 (4-String Pitch Calibration ~15–20s)
    // ─────────────────────────────────────────────────────────────────────────
    if (task.kind === "guitar") {
      var strings = [
        { name: "6弦 (低音 E)", target: 62, cur: 24 },
        { name: "5弦 (A 弦)",   target: 44, cur: 78 },
        { name: "4弦 (D 弦)",   target: 72, cur: 30 },
        { name: "3弦 (G 弦)",   target: 36, cur: 74 }
      ];
      var sIdx = 0, lockSec = 0;
      box.innerHTML =
        '<div class="task-step-bar"><span id="gt-title">正在校准 1/4：6弦 (低音 E)</span><span id="gt-lock">稳音锁定: 0%</span></div>' +
        '<div class="task-stage-box">' +
          '<p style="margin:2px 0 6px;font-size:11.5px;color:#cbd5e1">拖动调音旋钮或点微调按钮，将音高保持在绿色准音区 1.8 秒！</p>' +
          '<div style="position:relative;width:100%;height:22px;background:#1e293b;border-radius:10px;border:1px solid #475569;margin:6px 0">' +
            '<div id="gt-zone" style="position:absolute;top:0;bottom:0;background:rgba(34,197,94,0.42);border-left:2px solid #4ade80;border-right:2px solid #4ade80"></div>' +
            '<div id="gt-needle" style="position:absolute;top:-2px;width:8px;height:26px;background:#facc15;border-radius:4px;margin-left:-4px"></div>' +
          '</div>' +
          '<input id="gt-slider" type="range" min="0" max="100" value="24" style="width:100%;margin:4px 0" />' +
          '<div class="task-prog-bg"><div id="gt-hold-bar" class="task-prog-fill"></div></div>' +
          '<div class="task-btn-row">' +
            '<button id="gt-m5" class="char-chip">-5 降半音</button>' +
            '<button id="gt-m1" class="char-chip">-1 微降</button>' +
            '<button id="gt-p1" class="char-chip">+1 微升</button>' +
            '<button id="gt-p5" class="char-chip">+5 升半音</button>' +
          '</div>' +
        '</div>';

      var slider = document.getElementById("gt-slider");
      function syncGuitarUI() {
        var st = strings[sIdx];
        document.getElementById("gt-title").textContent = "校准 " + (sIdx + 1) + "/4：" + st.name;
        var zEl = document.getElementById("gt-zone");
        zEl.style.left = (st.target - 6) + "%";
        zEl.style.width = "12%";
        slider.value = st.cur;
        document.getElementById("gt-needle").style.left = st.cur + "%";
      }
      function nudge(delta) {
        var st = strings[sIdx];
        st.cur = Math.max(0, Math.min(100, st.cur + delta));
        slider.value = st.cur;
        document.getElementById("gt-needle").style.left = st.cur + "%";
      }
      slider.oninput = function () {
        strings[sIdx].cur = parseInt(slider.value, 10) || 0;
        document.getElementById("gt-needle").style.left = strings[sIdx].cur + "%";
      };
      document.getElementById("gt-m5").onclick = function () { nudge(-5); };
      document.getElementById("gt-m1").onclick = function () { nudge(-1); };
      document.getElementById("gt-p1").onclick = function () { nudge(1); };
      document.getElementById("gt-p5").onclick = function () { nudge(5); };
      syncGuitarUI();

      var gtIv = addTaskInterval(function () {
        var st = strings[sIdx];
        var inZone = Math.abs(st.cur - st.target) <= 6;
        if (inZone) {
          lockSec += 0.08 * mugiSpd;
        } else {
          lockSec = Math.max(0, lockSec - 0.05);
        }
        var p = Math.min(100, Math.round((lockSec / 1.8) * 100));
        var lb = document.getElementById("gt-hold-bar");
        var lt = document.getElementById("gt-lock");
        if (lb) lb.style.width = p + "%";
        if (lt) lt.textContent = inZone ? ("✨ 音准锁定: " + p + "%") : "请对准绿色准音区";
        if (lockSec >= 1.8) {
          lockSec = 0;
          sIdx++;
          playSfx("step");
          if (sIdx >= strings.length) {
            clearInterval(gtIv);
            addTaskTimeout(finishTask, 220);
          } else {
            syncGuitarUI();
          }
        }
      }, 80);
      return;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TASK 3: 🎼 整理音乐室乐谱 (2-Phase Sort 6 Measures + Hold-Bind 3 Rings ~15s)
    // ─────────────────────────────────────────────────────────────────────────
    if (task.kind === "sheet") {
      function renderSheetPhase1() {
        var nums = [1, 2, 3, 4, 5, 6];
        for (var a = nums.length - 1; a > 0; a--) {
          var b = Math.floor(Math.random() * (a + 1));
          var tmp = nums[a]; nums[a] = nums[b]; nums[b] = tmp;
        }
        var nextN = 1;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 1/2 · 排序《轻飘飘时间》乐谱</span><span id="sh-st">请点第 1 小节</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 6px;font-size:12px;color:#cbd5e1">按 <b>1 → 2 → 3 → 4 → 5 → 6</b> 顺序整理散落谱页：</p>' +
            '<div class="task-prog-bg"><div id="sh-p1" class="task-prog-fill"></div></div>' +
            '<div id="sh-grid" class="task-btn-row"></div>' +
          '</div>';
        var grid = document.getElementById("sh-grid");
        for (var i = 0; i < nums.length; i++) {
          (function (n) {
            var btn = document.createElement("button");
            btn.className = "big-gold-btn";
            btn.style.minWidth = "88px";
            btn.textContent = "🎼 第 " + n + " 小节";
            btn.onclick = function () {
              if (btn.disabled) return;
              if (n === nextN) {
                btn.disabled = true; btn.style.background = "#22c55e"; btn.style.color = "#fff";
                playSfx("step");
                nextN++;
                document.getElementById("sh-p1").style.width = Math.round(((nextN - 1) / 6) * 100) + "%";
                document.getElementById("sh-st").textContent = nextN <= 6 ? ("请点第 " + nextN + " 小节") : "排序完成！";
                if (nextN > 6) addTaskTimeout(renderSheetPhase2, 350);
              } else {
                playSfx("err");
                showToast("⚠️ 顺序不对，请找第 " + nextN + " 小节！");
              }
            };
            grid.appendChild(btn);
          })(nums[i]);
        }
      }

      function renderSheetPhase2() {
        var ringNames = ["上装订环", "中装订环", "下装订环"];
        var ringIdx = 0, clampPct = 0, holding = false;
        box.innerHTML =
          '<div class="task-step-bar"><span id="sh-rtitle">阶段 2/2 · 压紧乐谱夹 (1/3: 上装订环)</span><span id="sh-rpct">0%</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 8px;font-size:12px;color:#cbd5e1">按住装订机将 3 个活页环依次扣紧（每个需按住约 2 秒）</p>' +
            '<div class="task-prog-bg" style="height:20px"><div id="sh-rbar" class="task-prog-fill"></div></div>' +
            '<button id="sh-bind-btn" class="big-gold-btn" style="padding:10px 24px">📎 按住压紧【上装订环】</button>' +
          '</div>';
        var bBtn = document.getElementById("sh-bind-btn");
        bindHoldButton(bBtn, function () { holding = true; }, function () { holding = false; });
        var rIv = addTaskInterval(function () {
          if (!holding) return;
          clampPct += 4.2 * mugiSpd;
          document.getElementById("sh-rbar").style.width = Math.min(100, clampPct) + "%";
          document.getElementById("sh-rpct").textContent = Math.min(100, Math.round(clampPct)) + "%";
          if (clampPct >= 100) {
            clampPct = 0;
            holding = false;
            ringIdx++;
            playSfx("step");
            if (ringIdx >= 3) {
              clearInterval(rIv);
              addTaskTimeout(finishTask, 260);
            } else {
              document.getElementById("sh-rbar").style.width = "0%";
              document.getElementById("sh-rpct").textContent = "0%";
              document.getElementById("sh-rtitle").textContent = "阶段 2/2 · 压紧乐谱夹 (" + (ringIdx + 1) + "/3: " + ringNames[ringIdx] + ")";
              bBtn.textContent = "📎 按住压紧【" + ringNames[ringIdx] + "】";
            }
          }
        }, 80);
      }
      renderSheetPhase1();
      return;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TASK 4: 🐢 给杂物房吨酱喂食 (3-Step Terrarium Water + Moving Feed + Lamp ~16s)
    // ─────────────────────────────────────────────────────────────────────────
    if (task.kind === "tonchan") {
      function renderTonStep1() {
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 1/3 · 龟缸换水过滤</span><span id="tc-w-pct">0%</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 8px;font-size:12px;color:#cbd5e1">按住虹吸管为吨酱更换清澈温水（约 5 秒）</p>' +
            '<div class="task-prog-bg" style="height:20px"><div id="tc-w-bar" class="task-prog-fill" style="background:linear-gradient(90deg,#0284c7,#38bdf8,#4ade80)"></div></div>' +
            '<button id="tc-w-btn" class="big-gold-btn" style="background:#38bdf8;color:#0f172a;padding:10px 22px">💧 按住过滤换水</button>' +
          '</div>';
        var prog = 0, pumping = false;
        bindHoldButton(document.getElementById("tc-w-btn"), function () { pumping = true; }, function () { pumping = false; });
        var iv = addTaskInterval(function () {
          if (!pumping) return;
          prog += 1.65 * mugiSpd;
          document.getElementById("tc-w-bar").style.width = Math.min(100, prog) + "%";
          document.getElementById("tc-w-pct").textContent = Math.min(100, Math.round(prog)) + "%";
          if (prog >= 100) { clearInterval(iv); playSfx("step"); renderTonStep2(); }
        }, 80);
      }

      function renderTonStep2() {
        var hits = 0, pos = 15, dir = 1;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 2/3 · 精准投喂龟粮</span><span id="tc-f-st">已吃饱 0 / 4 粒</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 6px;font-size:12px;color:#cbd5e1">等吨酱游到中间绿色投喂区时，点击投喂龟粮！</p>' +
            '<div style="position:relative;width:100%;height:42px;background:#0c4a6e;border-radius:10px;border:1.5px solid #38bdf8;overflow:hidden;margin:8px 0">' +
              '<div style="position:absolute;left:38%;width:24%;top:0;bottom:0;background:rgba(74,222,128,0.28);border-left:2px dashed #4ade80;border-right:2px dashed #4ade80"></div>' +
              '<div id="tc-swim" style="position:absolute;top:6px;left:15%;font-size:24px;margin-left:-14px">🐢</div>' +
            '</div>' +
            '<button id="tc-drop-btn" class="big-gold-btn" style="padding:9px 24px">🥬 投喂一粒龟粮</button>' +
          '</div>';
        var iv = addTaskInterval(function () {
          pos += dir * 3.1;
          if (pos >= 90) { pos = 90; dir = -1; }
          if (pos <= 10) { pos = 10; dir = 1; }
          var sw = document.getElementById("tc-swim");
          if (sw) sw.style.left = pos + "%";
        }, 55);
        document.getElementById("tc-drop-btn").onclick = function () {
          if (pos >= 36 && pos <= 64) {
            hits++;
            playSfx("step");
            document.getElementById("tc-f-st").textContent = "已吃饱 " + hits + " / 4 粒";
            if (hits >= 4) { clearInterval(iv); addTaskTimeout(renderTonStep3, 300); }
          } else {
            playSfx("err");
            showToast("💨 没投中！等吨酱游进中间绿色区域再点！");
          }
        };
      }

      function renderTonStep3() {
        var lampTemp = 21, holdOk = 0;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 3/3 · 调节晒背灯温</span><span id="tc-l-st">目标: 27°C~29°C 保持 2.5s</span></div>' +
          '<div class="task-stage-box">' +
            '<div id="tc-l-val" style="font-size:20px;font-weight:900;color:#fde047">当前灯温：21°C</div>' +
            '<input id="tc-l-rng" type="range" min="18" max="36" value="21" style="width:100%;margin:8px 0" />' +
            '<div class="task-prog-bg"><div id="tc-l-bar" class="task-prog-fill"></div></div>' +
          '</div>';
        var rng = document.getElementById("tc-l-rng");
        rng.oninput = function () { lampTemp = parseInt(rng.value, 10) || 21; };
        var iv = addTaskInterval(function () {
          var ok = (lampTemp >= 27 && lampTemp <= 29);
          var vEl = document.getElementById("tc-l-val");
          if (vEl) {
            vEl.textContent = "当前灯温：" + lampTemp + "°C" + (ok ? " ☀️ 吨酱很舒适♪" : (lampTemp > 29 ? " 🔥 太热了" : " ❄️ 偏凉"));
            vEl.style.color = ok ? "#4ade80" : "#fde047";
          }
          if (ok) {
            holdOk += 0.08 * mugiSpd;
            document.getElementById("tc-l-bar").style.width = Math.min(100, (holdOk / 2.5) * 100) + "%";
            if (holdOk >= 2.5) { clearInterval(iv); addTaskTimeout(finishTask, 220); }
          }
        }, 80);
      }
      renderTonStep1();
      return;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TASK 5: ⚡ 配电室巡检合闸 (3-Step Wire Pair + Sequence Breakers + Voltage Sync ~16s)
    // Also handles fast emergency `fix_lights` sabotage (~9s)
    // ─────────────────────────────────────────────────────────────────────────
    if (task.kind === "power" || task.kind === "fix_lights") {
      var isSabLights = (task.kind === "fix_lights");
      function renderPowerStep1() {
        var colors = [
          { id: "r", name: "红线", hex: "#ef4444" },
          { id: "b", name: "蓝线", hex: "#38bdf8" },
          { id: "y", name: "黄线", hex: "#facc15" },
          { id: "g", name: "绿线", hex: "#22c55e" }
        ];
        if (isSabLights) colors.pop();
        var rightOrder = colors.slice();
        for (var a = rightOrder.length - 1; a > 0; a--) {
          var b = Math.floor(Math.random() * (a + 1));
          var t = rightOrder[a]; rightOrder[a] = rightOrder[b]; rightOrder[b] = t;
        }
        var selLeft = null, matched = {}, matchCnt = 0;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 1/' + (isSabLights ? "2" : "3") + ' · 配对保险丝线路</span><span id="pw-m-st">已接通 0/' + colors.length + '</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 6px;font-size:11.5px;color:#cbd5e1">先点左侧颜色端子，再点右侧相同颜色端子接通电路：</p>' +
            '<div style="display:-webkit-flex;display:flex;-webkit-justify-content:space-around;justify-content:space-around">' +
              '<div id="pw-left" style="display:-webkit-flex;display:flex;-webkit-flex-direction:column;flex-direction:column"></div>' +
              '<div id="pw-right" style="display:-webkit-flex;display:flex;-webkit-flex-direction:column;flex-direction:column"></div>' +
            '</div>' +
          '</div>';
        var lCol = document.getElementById("pw-left");
        var rCol = document.getElementById("pw-right");
        var lBtns = {};
        for (var i = 0; i < colors.length; i++) {
          (function (c) {
            var lb = document.createElement("button");
            lb.className = "char-chip";
            lb.style.margin = "3px 0"; lb.style.minWidth = "110px";
            lb.style.background = c.hex; lb.style.color = "#0f172a"; lb.style.borderColor = "#fff";
            lb.textContent = "左 · " + c.name;
            lb.onclick = function () {
              if (matched[c.id]) return;
              selLeft = c.id;
              for (var k in lBtns) lBtns[k].style.opacity = (k === selLeft || matched[k]) ? "1" : "0.55";
              playSfx("click");
            };
            lBtns[c.id] = lb;
            lCol.appendChild(lb);
          })(colors[i]);
        }
        for (var j = 0; j < rightOrder.length; j++) {
          (function (rc) {
            var rb = document.createElement("button");
            rb.className = "char-chip";
            rb.style.margin = "3px 0"; rb.style.minWidth = "110px";
            rb.style.background = rc.hex; rb.style.color = "#0f172a"; rb.style.borderColor = "#fff";
            rb.textContent = "右 · " + rc.name;
            rb.onclick = function () {
              if (!selLeft || matched[rc.id]) return;
              if (selLeft === rc.id) {
                matched[rc.id] = true;
                matchCnt++;
                rb.textContent = "✔ 已接通"; rb.disabled = true; rb.style.opacity = "0.5";
                lBtns[rc.id].textContent = "✔ " + rc.name; lBtns[rc.id].disabled = true; lBtns[rc.id].style.opacity = "0.5";
                selLeft = null;
                for (var k in lBtns) if (!matched[k]) lBtns[k].style.opacity = "1";
                playSfx("step");
                document.getElementById("pw-m-st").textContent = "已接通 " + matchCnt + "/" + colors.length;
                if (matchCnt >= colors.length) addTaskTimeout(renderPowerStep2, 300);
              } else {
                playSfx("err");
                showToast("⚠️ 线色不匹配！请连接相同颜色端子！");
              }
            };
            rCol.appendChild(rb);
          })(rightOrder[j]);
        }
      }

      function renderPowerStep2() {
        var seq = [2, 4, 1, 3];
        var sPtr = 0;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 2/' + (isSabLights ? "2" : "3") + ' · 按安全顺序合闸</span><span>顺序: 2 → 4 → 1 → 3</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 8px;font-size:12px;color:#cbd5e1">请严格按 <b>#2 → #4 → #1 → #3</b> 顺序推上空气开关：</p>' +
            '<div id="pw-sw-row" class="task-btn-row"></div>' +
          '</div>';
        var row = document.getElementById("pw-sw-row");
        for (var k = 1; k <= 4; k++) {
          (function (num) {
            var b = document.createElement("button");
            b.className = "big-gold-btn";
            b.style.background = "#dc2626"; b.style.color = "#fff"; b.style.minWidth = "88px";
            b.textContent = "闸刀 #" + num + " OFF";
            b.onclick = function () {
              if (b.disabled) return;
              if (num === seq[sPtr]) {
                b.disabled = true; b.style.background = "#22c55e"; b.textContent = "闸刀 #" + num + " ON";
                sPtr++;
                playSfx("step");
                if (sPtr >= 4) {
                  if (isSabLights) addTaskTimeout(finishTask, 260);
                  else addTaskTimeout(renderPowerStep3, 300);
                }
              } else {
                playSfx("err");
                showToast("⚠️ 合闸顺序错误！下一个应推 闸刀 #" + seq[sPtr]);
              }
            };
            row.appendChild(b);
          })(k);
        }
      }

      function renderPowerStep3() {
        var volt = 185, holdOk = 0, boosting = false;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 3/3 · 220V 稳压校验</span><span id="pw-v-st">保持 212V~228V 达 3.0s</span></div>' +
          '<div class="task-stage-box">' +
            '<div id="pw-v-num" style="font-size:20px;font-weight:900;color:#fde047">185 V</div>' +
            '<div style="position:relative;width:100%;height:20px;background:#1e293b;border-radius:10px;border:1px solid #475569;margin:7px 0;overflow:hidden">' +
              '<div style="position:absolute;left:52%;width:16%;top:0;bottom:0;background:rgba(34,197,94,0.45);border-left:2px solid #4ade80;border-right:2px solid #4ade80"></div>' +
              '<div id="pw-v-bar" style="width:25%;height:100%;background:#f59e0b"></div>' +
            '</div>' +
            '<div class="task-prog-bg"><div id="pw-v-prog" class="task-prog-fill"></div></div>' +
            '<button id="pw-v-btn" class="big-gold-btn" style="padding:9px 22px">⚡ 按住升压稳频（松开降压）</button>' +
          '</div>';
        bindHoldButton(document.getElementById("pw-v-btn"), function () { boosting = true; }, function () { boosting = false; });
        var iv = addTaskInterval(function () {
          volt += boosting ? 2.4 : -1.55;
          if (volt < 160) volt = 160;
          if (volt > 260) volt = 260;
          var ok = (volt >= 212 && volt <= 228);
          var nEl = document.getElementById("pw-v-num");
          if (nEl) { nEl.textContent = Math.round(volt) + " V" + (ok ? " ✅ 电压稳定" : ""); nEl.style.color = ok ? "#4ade80" : "#fde047"; }
          var vb = document.getElementById("pw-v-bar");
          if (vb) vb.style.width = ((volt - 160) / 100) * 100 + "%";
          if (ok) {
            holdOk += 0.08 * mugiSpd;
            document.getElementById("pw-v-prog").style.width = Math.min(100, (holdOk / 3.0) * 100) + "%";
            if (holdOk >= 3.0) { clearInterval(iv); addTaskTimeout(finishTask, 220); }
          }
        }, 80);
      }
      renderPowerStep1();
      return;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TASK 6: ✏️ 课室黑板值日擦拭 (Real Finger/Mouse Canvas Eraser + Chalk Tray ~16s)
    // ─────────────────────────────────────────────────────────────────────────
    if (task.kind === "mixer") {
      function renderBoardStep1() {
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 1/2 · 擦拭三年二班黑板</span><span id="bd-pct">洁净度: 0% (需 ≥ 86%)</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:0 0 6px;font-size:11.5px;color:#cbd5e1">用手指或鼠标在黑板上反复来回擦拭粉笔字迹！</p>' +
            '<canvas id="chalk-cv" width="380" height="135" style="width:100%;max-width:380px;height:135px;border-radius:8px;border:4px solid #8b5a2b;background:#1c4a35;touch-action:none;cursor:crosshair;display:block;margin:0 auto"></canvas>' +
            '<div class="task-prog-bg"><div id="bd-prog" class="task-prog-fill"></div></div>' +
          '</div>';
        var cv = document.getElementById("chalk-cv");
        var g = cv.getContext("2d");
        // Track erased cells on a 19x7 grid so calculation is ultra-fast & works in iOS 6-9!
        var cols = 19, rows = 7;
        var dirty = [];
        var totalCells = cols * rows;
        var cleanCount = 0;
        for (var i = 0; i < totalCells; i++) dirty.push(1);

        // Draw rich chalk markings on green board
        g.fillStyle = "#1c4a35"; g.fillRect(0, 0, cv.width, cv.height);
        g.fillStyle = "rgba(255,255,255,0.85)"; g.font = "bold 20px sans-serif";
        g.fillText("3年2組 数学：y = sin(2x) + cos(x)", 24, 42);
        g.fillStyle = "rgba(254,240,138,0.85)"; g.font = "bold 17px sans-serif";
        g.fillText("放課後ティータイム ♪ 学園祭 LIVE!", 32, 82);
        g.fillStyle = "rgba(249,168,212,0.85)"; g.font = "16px sans-serif";
        g.fillText("日直：平沢唯 / 秋山澪  值日记得擦黑板~", 28, 116);
        // Chalk smudges
        g.strokeStyle = "rgba(255,255,255,0.38)"; g.lineWidth = 5;
        g.beginPath(); g.moveTo(15, 22); g.lineTo(360, 22); g.moveTo(15, 62); g.lineTo(360, 62); g.moveTo(15, 100); g.lineTo(360, 100); g.stroke();

        var wiping = false, stepDone = false;
        function wipeAt(clientX, clientY) {
          if (stepDone) return;
          var rect = cv.getBoundingClientRect();
          var x = (clientX - rect.left) * (cv.width / Math.max(1, rect.width));
          var y = (clientY - rect.top) * (cv.height / Math.max(1, rect.height));
          g.fillStyle = "#1c4a35";
          g.beginPath(); g.arc(x, y, 22, 0, Math.PI * 2); g.fill();
          var cw = cv.width / cols, ch = cv.height / rows;
          for (var ry = 0; ry < rows; ry++) {
            for (var cx = 0; cx < cols; cx++) {
              var idx = ry * cols + cx;
              if (!dirty[idx]) continue;
              var px = (cx + 0.5) * cw, py = (ry + 0.5) * ch;
              if ((px - x) * (px - x) + (py - y) * (py - y) <= 25 * 25) {
                dirty[idx] = 0;
                cleanCount++;
              }
            }
          }
          var pct = Math.min(100, Math.round((cleanCount / totalCells) * 100));
          document.getElementById("bd-pct").textContent = "洁净度: " + pct + "% (需 ≥ 86%)";
          document.getElementById("bd-prog").style.width = pct + "%";
          if (pct >= 86) {
            stepDone = true;
            playSfx("step");
            addTaskTimeout(renderBoardStep2, 320);
          }
        }
        cv.addEventListener("mousedown", function (e) { wiping = true; wipeAt(e.clientX, e.clientY); });
        cv.addEventListener("mousemove", function (e) { if (wiping) wipeAt(e.clientX, e.clientY); });
        var stopWipe = function () { wiping = false; };
        window.addEventListener("mouseup", stopWipe);
        addTaskCleanup(function () { window.removeEventListener("mouseup", stopWipe); });
        cv.addEventListener("touchstart", function (e) { e.preventDefault(); wiping = true; wipeAt(e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
        cv.addEventListener("touchmove", function (e) { e.preventDefault(); if (wiping && e.touches[0]) wipeAt(e.touches[0].clientX, e.touches[0].clientY); }, { passive: false });
        cv.addEventListener("touchend", stopWipe);
      }

      function renderBoardStep2() {
        var chalks = [
          { name: "白色粉笔", hex: "#f8fafc" },
          { name: "黄色粉笔", hex: "#fde047" },
          { name: "樱花粉笔", hex: "#f9a8d4" },
          { name: "天空蓝笔", hex: "#7dd3fc" }
        ];
        var nextIdx = 0;
        var shuffled = [2, 0, 3, 1];
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 2/2 · 整理讲台粉笔盒</span><span id="ck-st">请放入：白色粉笔</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 6px;font-size:12px;color:#cbd5e1">按 <b>白 → 黄 → 粉 → 蓝</b> 顺序将粉笔放回粉笔槽：</p>' +
            '<div class="task-prog-bg"><div id="ck-bar" class="task-prog-fill"></div></div>' +
            '<div id="ck-row" class="task-btn-row"></div>' +
          '</div>';
        var row = document.getElementById("ck-row");
        for (var i = 0; i < shuffled.length; i++) {
          (function (ci) {
            var ch = chalks[ci];
            var b = document.createElement("button");
            b.className = "big-gold-btn";
            b.style.background = ch.hex; b.style.color = "#0f172a";
            b.textContent = "✏️ " + ch.name;
            b.onclick = function () {
              if (b.disabled) return;
              if (ci === nextIdx) {
                b.disabled = true; b.style.opacity = "0.45"; b.textContent = "✔ 已归位";
                nextIdx++;
                playSfx("step");
                document.getElementById("ck-bar").style.width = Math.round((nextIdx / 4) * 100) + "%";
                document.getElementById("ck-st").textContent = nextIdx < 4 ? ("请放入：" + chalks[nextIdx].name) : "全部归位！";
                if (nextIdx >= 4) addTaskTimeout(finishTask, 280);
              } else {
                playSfx("err");
                showToast("⚠️ 请先放回【" + chalks[nextIdx].name + "】！");
              }
            };
            row.appendChild(b);
          })(shuffled[i]);
        }
      }
      renderBoardStep1();
      return;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TASK 7: 🎤 大讲堂舞台调音校准 (3-Band EQ Faders + Rhythm Beat Timing ~16s)
    // Also handles urgent `fix_amp` meltdown sabotage (~9s)
    // ─────────────────────────────────────────────────────────────────────────
    if (task.kind === "lyrics" || task.kind === "fix_amp") {
      var isSabAmp = (task.kind === "fix_amp");
      function renderAmpStep1() {
        var bands = isSabAmp
          ? [{ lbl: "低音过载", target: 25, cur: 92 }, { lbl: "主唱啸叫", target: 25, cur: 88 }, { lbl: "高音爆破", target: 25, cur: 95 }]
          : [{ lbl: "低音 Bass", target: 35, cur: 80 }, { lbl: "主唱 Vocal", target: 70, cur: 20 }, { lbl: "吉他 Treble", target: 55, cur: 90 }];
        var lockHold = 0, locking = false;
        var html = '<div class="task-step-bar"><span>阶段 1/' + (isSabAmp ? "1" : "2") + ' · ' + (isSabAmp ? "紧急拉低暴走音轨" : "三段调音台 EQ 校准") + '</span><span id="eq-st">请先对齐全部 3 条推子</span></div><div class="task-stage-box">';
        for (var i = 0; i < bands.length; i++) {
          html += '<div style="margin-bottom:6px;text-align:left">' +
            '<div style="display:-webkit-flex;display:flex;-webkit-justify-content:space-between;justify-content:space-between;font-size:11px;margin-bottom:2px"><span>' + bands[i].lbl + ' (目标: ' + bands[i].target + '±8)</span><span id="eq-v-' + i + '" style="color:#fde047">' + bands[i].cur + '</span></div>' +
            '<input id="eq-r-' + i + '" type="range" min="0" max="100" value="' + bands[i].cur + '" style="width:100%" />' +
            '</div>';
        }
        html += '<div class="task-prog-bg"><div id="eq-lock-bar" class="task-prog-fill"></div></div>' +
          '<button id="eq-lock-btn" class="big-gold-btn">🎚️ 对齐后按住锁定混音 (2.2s)</button></div>';
        box.innerHTML = html;

        for (var j = 0; j < bands.length; j++) {
          (function (idx) {
            var r = document.getElementById("eq-r-" + idx);
            r.oninput = function () {
              bands[idx].cur = parseInt(r.value, 10) || 0;
              var ok = Math.abs(bands[idx].cur - bands[idx].target) <= 8;
              var ve = document.getElementById("eq-v-" + idx);
              ve.textContent = bands[idx].cur + (ok ? " ✔" : "");
              ve.style.color = ok ? "#4ade80" : "#fde047";
            };
          })(j);
        }
        bindHoldButton(document.getElementById("eq-lock-btn"), function () { locking = true; }, function () { locking = false; });
        var iv = addTaskInterval(function () {
          var allOk = true;
          for (var k = 0; k < bands.length; k++) {
            if (Math.abs(bands[k].cur - bands[k].target) > 8) allOk = false;
          }
          var stEl = document.getElementById("eq-st");
          if (stEl) stEl.textContent = allOk ? "✨ 全部对齐！请按住按钮锁定" : "请拖动推子进入目标误差 ±8 内";
          if (allOk && locking) {
            lockHold += 0.08 * mugiSpd;
            document.getElementById("eq-lock-bar").style.width = Math.min(100, (lockHold / 2.2) * 100) + "%";
            if (lockHold >= 2.2) {
              clearInterval(iv);
              playSfx("step");
              if (isSabAmp) addTaskTimeout(finishTask, 220);
              else addTaskTimeout(renderAmpStep2, 260);
            }
          }
        }, 80);
      }

      function renderAmpStep2() {
        var hits = 0, curX = 10, dir = 1;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 2/2 · 舞台节拍踩点试音</span><span id="ry-st">踩中节拍 0 / 4</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 8px;font-size:12px;color:#cbd5e1">光标划过中间金色节拍区时，点击【🎤 试音打拍】4 次！</p>' +
            '<div style="position:relative;width:100%;height:28px;background:#1e293b;border-radius:14px;border:1.5px solid #64748b;overflow:hidden;margin:8px 0">' +
              '<div style="position:absolute;left:39%;width:22%;top:0;bottom:0;background:rgba(250,204,21,0.45);border-left:2px solid #fde047;border-right:2px solid #fde047"></div>' +
              '<div id="ry-cur" style="position:absolute;top:2px;width:10px;height:22px;border-radius:5px;background:#38bdf8;left:10%;margin-left:-5px"></div>' +
            '</div>' +
            '<button id="ry-btn" class="big-gold-btn" style="padding:10px 26px;font-size:13px">🎤 试音打拍！</button>' +
          '</div>';
        var iv = addTaskInterval(function () {
          curX += dir * 3.4;
          if (curX >= 94) { curX = 94; dir = -1; }
          if (curX <= 6) { curX = 6; dir = 1; }
          var el = document.getElementById("ry-cur");
          if (el) el.style.left = curX + "%";
        }, 45);
        document.getElementById("ry-btn").onclick = function () {
          if (curX >= 37 && curX <= 63) {
            hits++;
            playSfx("step");
            document.getElementById("ry-st").textContent = "踩中节拍 " + hits + " / 4";
            if (hits >= 4) { clearInterval(iv); addTaskTimeout(finishTask, 240); }
          } else {
            playSfx("err");
            showToast("🎵 拍子偏了！等蓝色光标进入金色区再点！");
          }
        };
      }
      renderAmpStep1();
      return;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // TASK 8: 🥖 抢购食堂炒面面包 (3-Step Queue Rush + Tray Picking + Exact Coin Pay ~16s)
    // ─────────────────────────────────────────────────────────────────────────
    if (task.kind === "bread") {
      function renderBreadStep1() {
        var prog = 0, pushing = false;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 1/3 · 午休小卖部排队</span><span id="br-q-pct">0%</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 8px;font-size:12px;color:#cbd5e1">午休铃响啦！按住向前挤进小卖部柜台前排（松手会被挤回哦）</p>' +
            '<div class="task-prog-bg" style="height:20px"><div id="br-q-bar" class="task-prog-fill"></div></div>' +
            '<button id="br-q-btn" class="big-gold-btn" style="padding:10px 24px">🏃 按住冲向小卖部柜台</button>' +
          '</div>';
        bindHoldButton(document.getElementById("br-q-btn"), function () { pushing = true; }, function () { pushing = false; });
        var iv = addTaskInterval(function () {
          prog += pushing ? (1.25 * mugiSpd) : -0.5;
          if (prog < 0) prog = 0;
          document.getElementById("br-q-bar").style.width = Math.min(100, prog) + "%";
          document.getElementById("br-q-pct").textContent = Math.min(100, Math.round(prog)) + "%";
          if (prog >= 100) { clearInterval(iv); playSfx("step"); renderBreadStep2(); }
        }, 80);
      }

      function renderBreadStep2() {
        var tray = [
          { lbl: "🥖 热炒面面包", ok: true },
          { lbl: "🍈 菠萝包", ok: false },
          { lbl: "🥖 酱汁炒面面包", ok: true },
          { lbl: "🍓 草莓牛奶", ok: false },
          { lbl: "🥐 咖喱面包", ok: false },
          { lbl: "🥖 限量炒面面包", ok: true }
        ];
        for (var a = tray.length - 1; a > 0; a--) {
          var b = Math.floor(Math.random() * (a + 1));
          var t = tray[a]; tray[a] = tray[b]; tray[b] = t;
        }
        var picked = 0;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 2/3 · 挑选 3 个炒面面包</span><span id="br-p-st">已选 0 / 3</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 6px;font-size:12px;color:#cbd5e1">从面包柜中挑出全部 <b>3 个炒面面包</b>（别拿错别的点心！）</p>' +
            '<div id="br-tray" class="task-btn-row"></div>' +
          '</div>';
        var row = document.getElementById("br-tray");
        for (var i = 0; i < tray.length; i++) {
          (function (it) {
            var btn = document.createElement("button");
            btn.className = "big-gold-btn";
            btn.textContent = it.lbl;
            btn.onclick = function () {
              if (btn.disabled) return;
              if (it.ok) {
                btn.disabled = true; btn.style.background = "#22c55e"; btn.style.color = "#fff";
                picked++;
                playSfx("step");
                document.getElementById("br-p-st").textContent = "已选 " + picked + " / 3";
                if (picked >= 3) addTaskTimeout(renderBreadStep3, 320);
              } else {
                playSfx("err");
                btn.style.background = "#991b1b"; btn.style.color = "#fff";
                showToast("⚠️ 不是这个！律队只要炒面面包哦！");
              }
            };
            row.appendChild(btn);
          })(tray[i]);
        }
      }

      function renderBreadStep3() {
        var paid = 0;
        var targetYen = 450;
        box.innerHTML =
          '<div class="task-step-bar"><span>阶段 3/3 · 食堂零钱结账</span><span id="br-y-st">应付 ¥450 · 已投 ¥0</span></div>' +
          '<div class="task-stage-box">' +
            '<p style="margin:2px 0 8px;font-size:12px;color:#cbd5e1">3 个炒面面包共 <b>¥450</b>，点击硬币凑齐准确金额后付款：</p>' +
            '<div id="br-y-big" style="font-size:20px;font-weight:900;color:#fde047;margin-bottom:6px">已投：¥0 / ¥450</div>' +
            '<div class="task-btn-row">' +
              '<button id="coin-100" class="char-chip" style="background:#facc15;color:#111">+ ¥100</button>' +
              '<button id="coin-50" class="char-chip" style="background:#cbd5e1;color:#111">+ ¥50</button>' +
              '<button id="coin-10" class="char-chip" style="background:#d97706;color:#fff">+ ¥10</button>' +
              '<button id="coin-rst" class="char-chip">重投</button>' +
            '</div>' +
            '<div style="margin-top:10px"><button id="br-pay-btn" class="big-gold-btn" style="background:#22c55e;color:#fff;padding:8px 22px">💴 确认付款拿走面包</button></div>' +
          '</div>';
        function updYen() {
          document.getElementById("br-y-st").textContent = "应付 ¥" + targetYen + " · 已投 ¥" + paid;
          var big = document.getElementById("br-y-big");
          big.textContent = "已投：¥" + paid + " / ¥" + targetYen;
          big.style.color = (paid === targetYen) ? "#4ade80" : (paid > targetYen ? "#f87171" : "#fde047");
        }
        document.getElementById("coin-100").onclick = function () { paid += 100; playSfx("click"); updYen(); };
        document.getElementById("coin-50").onclick = function () { paid += 50; playSfx("click"); updYen(); };
        document.getElementById("coin-10").onclick = function () { paid += 10; playSfx("click"); updYen(); };
        document.getElementById("coin-rst").onclick = function () { paid = 0; playSfx("click"); updYen(); };
        document.getElementById("br-pay-btn").onclick = function () {
          if (paid === targetYen) {
            finishTask();
          } else {
            playSfx("err");
            showToast(paid > targetYen ? "⚠️ 投多啦！点【重投】凑齐 ¥450" : "⚠️ 金额还差 ¥" + (targetYen - paid) + " 哦！");
          }
        };
      }
      renderBreadStep1();
      return;
    }

    // Fallback safety (should never hit since all 8+2 kinds are implemented above)
    finishTask();
  }

  function openSabotageModal() {
    var box = openModalBase("sabotage", "😈 鹅鸭杀破坏面板 · 区域反锁 & 全校危机", "关闭 ✕");
    var mainCd = Math.ceil(state.sabotage.cd || 0);
    var doorCd = Math.ceil(state.sabotage.doorCd || 0);
    var mainDis = (mainCd > 0 || !!state.sabotage.type);
    var doorDis = (doorCd > 0 || state.sabotage.doorUntil > Date.now());
    box.innerHTML =
      '<div style="font-size:11px;color:#cbd5e1;margin-bottom:6px">⚡ <b>全校重大破坏</b>（与区域关门独立冷却）</div>' +
      '<div style="display:-webkit-flex;display:flex;-webkit-flex-direction:column;flex-direction:column;margin-bottom:9px">' +
        '<button class="big-gold-btn" style="background:' + (mainDis ? '#475569' : '#ef4444') + ';color:#fff;margin-bottom:6px" id="sab-lights"' + (mainDis ? ' disabled' : '') + '>💡 全校拉闸断电（好人视野骤降，需去配电室修闸）' + (mainCd > 0 ? ' [' + mainCd + 's]' : '') + '</button>' +
        '<button class="big-gold-btn" style="background:' + (mainDis ? '#475569' : '#9333ea') + ';color:#fff" id="sab-melt"' + (mainDis ? ' disabled' : '') + '>🚨 双点音响暴走（45s 限时拆解大讲堂+配电室双节点！）' + (mainCd > 0 ? ' [' + mainCd + 's]' : '') + '</button>' +
      '</div>' +
      '<div style="font-size:11px;color:#fde047;margin-bottom:5px">🚪 <b>区域反锁隔断门</b>（封锁 14s 隔离目击者，独立冷却' + (doorCd > 0 ? (' ' + doorCd + 's') : '就绪') + '）</div>' +
      '<div class="lobby-row" style="margin-bottom:2px">' +
        '<button class="big-gold-btn" style="-webkit-flex:1;flex:1;background:' + (doorDis ? '#475569' : '#d97706') + ';color:#fff;font-size:11px" id="sab-d-north"' + (doorDis ? ' disabled' : '') + '>🔒 北翼演奏室门</button>' +
        '<button class="big-gold-btn" style="-webkit-flex:1;flex:1;background:' + (doorDis ? '#475569' : '#ea580c') + ';color:#fff;font-size:11px" id="sab-d-center"' + (doorDis ? ' disabled' : '') + '>🔒 中庭大厅门</button>' +
        '<button class="big-gold-btn" style="-webkit-flex:1;flex:1;background:' + (doorDis ? '#475569' : '#b45309') + ';color:#fff;font-size:11px" id="sab-d-south"' + (doorDis ? ' disabled' : '') + '>🔒 南翼操场门</button>' +
      '</div>';
    document.getElementById("sab-lights").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "lights" }); };
    document.getElementById("sab-melt").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "meltdown" }); };
    document.getElementById("sab-d-north").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "doors", doorZone: "north" }); };
    document.getElementById("sab-d-center").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "doors", doorZone: "center" }); };
    document.getElementById("sab-d-south").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "doors", doorZone: "south" }); };
  }

  function openCampusMapModal() {
    var me = state.players[state.myId];
    var showVents = me && canRoleVent(me.role);
    var box = openModalBase("map", "🗺️ 樱丘女子高校全图 · 走廊/暗道/警铃/任务导航", "关闭 ✕");
    box.innerHTML =
      '<canvas id="full-map-cv" width="460" height="264" style="width:100%;max-width:460px;background:#0b1220;border:1.5px solid #475569;border-radius:10px;display:block;margin:0 auto"></canvas>' +
      '<div style="display:-webkit-flex;display:flex;-webkit-flex-wrap:wrap;flex-wrap:wrap;-webkit-justify-content:center;justify-content:center;font-size:10px;color:#cbd5e1;margin-top:6px">' +
        '<span style="margin:2px 6px"><b style="color:#4ade80">●</b> 我</span>' +
        '<span style="margin:2px 6px"><b style="color:#facc15">★</b> 待做任务</span>' +
        '<span style="margin:2px 6px"><b style="color:#fef08a">🔔</b> 紧急茶会铃</span>' +
        '<span style="margin:2px 6px"><b style="color:#ef4444">▬</b> 反锁隔断门/破坏点</span>' +
        (showVents
          ? '<span style="margin:2px 6px"><b style="color:#f97316">┈</b> 西翼暗道 <b style="color:#38bdf8">┈</b> 东翼暗道 <b style="color:#a855f7">┈</b> 中轴暗道</span>'
          : '<span style="margin:2px 6px"><b style="color:#94a3b8">▮</b> 视野隔断墙</span>') +
      '</div>';
    var cv = document.getElementById("full-map-cv");
    var g = cv.getContext("2d");
    var sx = 460 / 88, sz = 264 / 66, ox = 44, oz = 33;
    function mx(x) { return (x + ox) * sx; }
    function mz(z) { return (z + oz) * sz; }

    // 1) Draw connecting passages first
    for (var pi = 0; pi < PASSAGES.length; pi++) {
      var ps = PASSAGES[pi];
      g.fillStyle = "#334155";
      g.fillRect(mx(ps.x1), mz(ps.z1), (ps.x2 - ps.x1) * sx, (ps.z2 - ps.z1) * sz);
    }

    // 2) Draw 9 Rooms with subtle themed floor tint + crisp labels
    var roomTints = {
      prep: "#2d2538", music: "#362b22", corridor: "#2a2730",
      elec: "#1e293b", hall: "#33262b", classroom: "#2e2b22",
      auditorium: "#351e26", playground: "#1c3326", cafeteria: "#352e22"
    };
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      g.fillStyle = roomTints[r.id] || "#1e293b";
      g.fillRect(mx(r.x1), mz(r.z1), (r.x2 - r.x1) * sx, (r.z2 - r.z1) * sz);
      g.strokeStyle = "#64748b"; g.lineWidth = 1.5;
      g.strokeRect(mx(r.x1), mz(r.z1), (r.x2 - r.x1) * sx, (r.z2 - r.z1) * sz);
      g.fillStyle = "rgba(226,232,240,0.92)"; g.font = "bold 10.5px sans-serif"; g.textAlign = "center";
      g.fillText(r.name, mx(r.labelX), mz(r.labelZ) + 3);
    }

    // 3) Draw tactical sightline partitions (inside rooms)
    g.fillStyle = "rgba(148,163,184,0.48)";
    for (var wi = 0; wi < WALLS.length; wi++) {
      var wl = WALLS[wi];
      if (!wl.renderWall && wl.sight) {
        g.fillRect(mx(wl.x1), mz(wl.z1), Math.max(2, (wl.x2 - wl.x1) * sx), Math.max(2, (wl.z2 - wl.z1) * sz));
      }
    }

    // 4) Draw 8 Lockable Partition Doors (amber unlocked indicator / bold red when locked!)
    for (var di = 0; di < LOCKED_DOOR_BOXES.length; di++) {
      var db = LOCKED_DOOR_BOXES[di];
      var locked = isDoorBoxLocked(db);
      g.fillStyle = locked ? "#ef4444" : "rgba(251,191,36,0.45)";
      g.fillRect(mx(db.x1) - 1, mz(db.z1) - 1, Math.max(4, (db.x2 - db.x1) * sx + 2), Math.max(4, (db.z2 - db.z1) * sz + 2));
    }

    // 5) Draw 3 Connected Goose Goose Duck Vent/Tunnel Networks (dashed color lines + nodes for bad/vent roles!)
    if (showVents) {
      g.save();
      if (g.setLineDash) g.setLineDash([5, 4]);
      g.lineWidth = 2;
      for (var vi = 0; vi < VENTS.length; vi++) {
        var vt = VENTS[vi];
        var vm = VENT_NET_META[vt.net] || VENT_NET_META.west;
        g.strokeStyle = vm.color;
        for (var li = 0; li < vt.links.length; li++) {
          if (vt.links[li] > vi) {
            var vt2 = VENTS[vt.links[li]];
            g.beginPath();
            g.moveTo(mx(vt.x), mz(vt.z));
            g.lineTo(mx(vt2.x), mz(vt2.z));
            g.stroke();
          }
        }
      }
      g.restore();
      for (var vni = 0; vni < VENTS.length; vni++) {
        var vn = VENTS[vni];
        var vnm = VENT_NET_META[vn.net] || VENT_NET_META.west;
        g.fillStyle = "#0f172a";
        g.beginPath(); g.arc(mx(vn.x), mz(vn.z), 5.5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = vnm.color; g.lineWidth = 2;
        g.stroke();
        g.fillStyle = vnm.color;
        g.beginPath(); g.arc(mx(vn.x), mz(vn.z), 2.3, 0, Math.PI * 2); g.fill();
      }
    }

    // 6) Draw Emergency Tea Bell marker
    g.fillStyle = "#fef08a";
    g.font = "bold 12px sans-serif"; g.textAlign = "center";
    g.fillText("🔔", mx(BELL_POS.x), mz(BELL_POS.z) + 4);

    // 7) Draw Active Sabotage Alert Markers
    if (state.sabotage.type === "lights") {
      g.strokeStyle = "#ef4444"; g.lineWidth = 2.5;
      g.beginPath(); g.arc(mx(ELEC_FIX_POS.x), mz(ELEC_FIX_POS.z), 9, 0, Math.PI * 2); g.stroke();
      g.fillStyle = "#fca5a5"; g.font = "bold 10px sans-serif";
      g.fillText("⚡合闸", mx(ELEC_FIX_POS.x) + 18, mz(ELEC_FIX_POS.z) + 3);
    } else if (state.sabotage.type === "meltdown") {
      if (!state.sabotage.ampA) {
        g.strokeStyle = "#ef4444"; g.lineWidth = 2.5;
        g.beginPath(); g.arc(mx(AMP_FIX_POS.x), mz(AMP_FIX_POS.z), 9, 0, Math.PI * 2); g.stroke();
        g.fillStyle = "#fca5a5"; g.font = "bold 10px sans-serif";
        g.fillText("🚨节点A", mx(AMP_FIX_POS.x) + 20, mz(AMP_FIX_POS.z) + 3);
      }
      if (!state.sabotage.ampB) {
        g.strokeStyle = "#ef4444"; g.lineWidth = 2.5;
        g.beginPath(); g.arc(mx(AMP_FIX_POS_B.x), mz(AMP_FIX_POS_B.z), 9, 0, Math.PI * 2); g.stroke();
        g.fillStyle = "#fca5a5"; g.font = "bold 10px sans-serif";
        g.fillText("🚨节点B", mx(AMP_FIX_POS_B.x), mz(AMP_FIX_POS_B.z) - 10);
      }
    }

    // 8) Draw Remaining Tasks
    for (var ti = 0; ti < state.myTasks.length; ti++) {
      var t = state.myTasks[ti];
      if (!t.done) {
        g.fillStyle = "#facc15";
        g.beginPath(); g.arc(mx(t.x), mz(t.z), 5, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "#111827"; g.lineWidth = 1.2; g.stroke();
      }
    }

    // 9) Draw Local Player Marker
    if (me) {
      g.fillStyle = "#22c55e";
      g.beginPath(); g.arc(mx(me.x), mz(me.z), 6.5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#ffffff"; g.lineWidth = 1.8; g.stroke();
      g.fillStyle = "#ffffff"; g.font = "bold 10px sans-serif";
      g.fillText("我", mx(me.x), mz(me.z) - 9);
    }
  }

  function showRoleRevealModal() {
    var me = state.players[state.myId];
    if (!me) return;
    var r = ROLES[me.role] || ROLES.crew_member;
    var box = openModalBase("role", "🎭 你的本局秘密身份", "关闭 ✕");
    var teammates = [];
    if (r.faction === "bad") {
      for (var k in state.players) {
        if ((ROLES[state.players[k].role] || ROLES.crew_member).faction === "bad") teammates.push(state.players[k].name);
      }
    }
    var avaSrc = getCharAvatarSrc(me.charKey);
    box.innerHTML =
      '<div class="task-stage-box" style="padding:12px">' +
      '<img src="' + avaSrc + '" alt="" style="width:62px;height:62px;border-radius:14px;border:2px solid ' + r.color + ';margin-bottom:6px;object-fit:cover" />' +
      '<div style="font-size:19px;font-weight:900;color:' + r.color + ';margin-bottom:6px">' + r.badge + '</div>' +
      '<p style="font-size:12.5px;line-height:1.55;color:#e2e8f0;margin:5px 0">' + r.desc + '</p>' +
      (r.faction === "bad" ? '<p style="color:#fdba74;font-size:11.5px;margin:4px 0">🕳️ 提示：打开地图 (MAP) 可查看 3 组彩色互联暗道网！</p>' : '') +
      (teammates.length ? '<p style="color:#fca5a5;font-size:12px;margin-top:5px">😈 坏人同伙：' + teammates.join("、") + '</p>' : '') +
      '<button class="big-gold-btn" style="margin-top:10px;padding:9px 22px;font-size:13px" onclick="HTT_GD.onCloseModal()">🎸 明白，开始行动！</button></div>';
  }

  // ── 13. Public UI Action Handlers (HTT_GD) ─────────────────────────────────
  window.HTT_GD = {
    onUse: function () {
      var me = state.players[state.myId];
      if (!me || state.phase !== "playing") return;
      if (state.ventIdx >= 0) { exitVentLocal(); return; }
      var t = findNearestTask(me);
      if (t) { openTaskMiniGame(t); return; }
      if (canRoleVent(me.role) && me.alive) {
        var vi = findNearestVent(me);
        if (vi >= 0) enterVentLocal(vi);
      }
    },
    onHopVent: function (targetIdx) {
      hopVentLocal(targetIdx);
    },
    onExitVent: function () {
      exitVentLocal();
    },
    onSetNetMode: function (mode) {
      var nextMode = (mode === "local") ? "local" : "online";
      if (state.netMode === nextMode) return;
      state.netMode = nextMode;
      if (nextMode === "online" && state.lanHostActive) {
        stopNativeLanServices();
      }
      updateLobbyUI();
    },
    onToggleLanHost: function () {
      state.myName = (document.getElementById("inp-nick").value || "轻音部员").trim();
      state.roomNum = (document.getElementById("inp-room").value || "104").trim();
      state.netMode = "local";
      if (state.lanHostActive) {
        stopNativeLanServices();
        disconnectWs(false);
        showToast("🛑 已关闭面对面局域网房间");
        updateLobbyUI();
        return;
      }
      if (window.HttDeductionBridge && window.HttDeductionBridge.startLanHost) {
        try {
          var resStr = window.HttDeductionBridge.startLanHost(state.roomNum, state.myName);
          window.__httLanHostState(resStr);
        } catch (e) {
          showToast("⚠️ 启动安卓局域网建房失败");
        }
      } else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({
          action: "lan_host_start",
          roomCode: state.roomNum,
          hostName: state.myName
        });
        showToast("📡 正在开启 iOS 面对面局域网房间...");
      } else {
        showToast("💡 网页预览模式：请填写手机房主显示的 ws://192.168.x.x:47810 直连");
      }
      updateLobbyUI();
    },
    onScanLanRooms: function () {
      state.netMode = "local";
      state.lanScanning = true;
      if (window.HttDeductionBridge && window.HttDeductionBridge.startLanScan) {
        try { window.HttDeductionBridge.startLanScan(); } catch (e) {}
        showToast("🔍 正在扫描同一 Wi-Fi / 热点下的面对面房间...");
      } else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "lan_scan_start" });
        showToast("🔍 正在扫描附近 iOS / Android 面对面房间...");
      } else {
        showToast("💡 请直接输入房主局域网地址（例如 192.168.1.8）点击直连");
      }
      updateLobbyUI();
    },
    onJoinLanDirect: function () {
      state.myName = (document.getElementById("inp-nick").value || "轻音部员").trim();
      state.roomNum = (document.getElementById("inp-room").value || "104").trim();
      state.botFillTarget = parseInt(document.getElementById("sel-bots").value, 10) || 0;
      state.netMode = "local";
      var raw = (document.getElementById("inp-lan-ws").value || "").trim();
      var norm = normalizeLanWsUrl(raw);
      if (!norm) {
        showToast("⚠️ 请输入房主局域网 IP 或 ws:// 地址");
        return;
      }
      state.lanUrl = norm;
      document.getElementById("inp-lan-ws").value = norm;
      connectWs(false);
    },
    onJoinDiscoveredLan: function (wsUrl, roomCode) {
      state.netMode = "local";
      if (roomCode) {
        state.roomNum = String(roomCode);
        var ri = document.getElementById("inp-room");
        if (ri) ri.value = state.roomNum;
      }
      state.lanUrl = normalizeLanWsUrl(wsUrl);
      var li = document.getElementById("inp-lan-ws");
      if (li) li.value = state.lanUrl;
      connectWs(false);
    },
    onReport: function () {
      var me = state.players[state.myId];
      if (!me || !me.alive || state.phase !== "playing") return;
      var b = findNearestBody(me);
      if (b) sendOrRunAction({ sub: "report", reason: "发现了倒地的 " + b.name + "！" });
    },
    onMeeting: function () {
      var me = state.players[state.myId];
      if (!me || !me.alive || state.phase !== "playing" || state.emergencyLeft <= 0 || state.sabotage.type) return;
      if (distSq(me.x, me.z, BELL_POS.x, BELL_POS.z) < 13.0) {
        state.emergencyLeft--;
        sendOrRunAction({ sub: "report", reason: "在轻音部茶桌敲响了紧急茶会警铃！" });
      }
    },
    onSkill: function () {
      var me = state.players[state.myId];
      if (!me || !me.alive || state.phase !== "playing") return;
      var rInfo = ROLES[me.role] || ROLES.crew_member;
      if (rInfo.faction === "bad") {
        if (state.killCd > 0) return;
        var nt = findNearestTarget(me, 3.3);
        if (nt) {
          state.killCd = 22;
          playVoice(me.charKey, "attack");
          sendOrRunAction({ sub: "kill", targetId: nt.id, isSheriff: false });
        } else if (me.role === "duck_morph") {
          var others = [];
          for (var k in state.players) if (k !== me.id && state.players[k].alive) others.push(state.players[k]);
          if (others.length > 0) {
            var pick = others[Math.floor(Math.random() * others.length)];
            me.disguise = pick.charKey;
            state.morphTimer = 15;
            state.killCd = 16;
            showToast("🎭 已伪装成【" + pick.name + "】外观，持续 15 秒！");
          }
        }
      } else if (me.role === "sheriff_mio" && state.killCd <= 0) {
        var st = findNearestTarget(me, 3.3);
        if (st) {
          state.killCd = 22;
          sendOrRunAction({ sub: "kill", targetId: st.id, isSheriff: true });
        }
      } else if (me.role === "detective_yui" && state.skillCd <= 0) {
        var dt = findNearestTarget(me, 4.2);
        if (dt) {
          state.skillCd = 25;
          showToast(dt.actedBad ? ("🚨 直觉警报：【" + dt.name + "】本轮干过危险举动！") : ("✅ 直觉清白：【" + dt.name + "】本轮老实喝茶无异常♪"));
        }
      } else if (me.role === "pelican_cosplay" && state.skillCd <= 0) {
        var pt = findNearestTarget(me, 3.4);
        if (pt && !pt.cosplayed) {
          state.skillCd = 20;
          sendOrRunAction({ sub: "cosplay", targetId: pt.id });
          showToast("🐢 已给 " + pt.name + " 套上巨型吨酱玩偶服！");
        }
      }
    },
    onSabotageMenu: function () { openSabotageModal(); },
    onMap: function () { openCampusMapModal(); },
    onShowRole: function () { if (state.phase === "playing") showRoleRevealModal(); },
    onOpenSettings: function () { openSettingsModal(); },
    onConfirmExit: function () { openConfirmModal("exit"); },
    onConfirmBackToLobby: function () { openConfirmModal("lobby"); },
    onToggleSetting: function (key) {
      state.settings[key] = !state.settings[key];
      saveSettings();
      if (state.activeModal === "settings") openSettingsModal();
    },
    onSetZoom: function (mode) {
      state.settings.zoomMode = mode;
      saveSettings();
      syncViewportSize(true);
      if (state.activeModal === "settings") openSettingsModal();
    },
    onToggleTasks: function (fromSettings) {
      state.settings.tasksCollapsed = !state.settings.tasksCollapsed;
      saveSettings();
      applyHudLayoutSettings();
      if (fromSettings && state.activeModal === "settings") openSettingsModal();
    },
    onToggleChat: function () {
      state.settings.chatOpen = !state.settings.chatOpen;
      applyHudLayoutSettings();
    },
    onCloseModal: function () { closeModal(); },
    onConnectLobby: function () {
      state.myName = (document.getElementById("inp-nick").value || "轻音部员").trim();
      state.roomNum = (document.getElementById("inp-room").value || "104").trim();
      state.serverUrl = (document.getElementById("inp-ws").value || "wss://azusa.online/ddz").trim();
      state.botFillTarget = parseInt(document.getElementById("sel-bots").value, 10) || 0;
      connectWs();
    },
    onStartMatch: function () {
      state.myName = (document.getElementById("inp-nick").value || "轻音部员").trim();
      state.botFillTarget = parseInt(document.getElementById("sel-bots").value, 10) || 0;
      startNewMatch();
    },
    onSelectChar: function (ck) {
      state.myChar = ck;
      ensureMyPlayer();
      if (state.wsConnected) sendWs("gd_hello", { name: state.myName, charKey: state.myChar, plat: state.platform });
      updateLobbyUI();
    },
    onSendChat: function (txt) {
      var msg = (txt || document.getElementById("chat-input").value || "").trim();
      if (!msg) return;
      document.getElementById("chat-input").value = "";
      var me = state.players[state.myId];
      if (me) { me.bubble = msg; me.bubbleUntil = Date.now() + 4500; }
      if (state.phase === "meeting" && state.meeting) {
        addMeetingChat(state.myName, msg, state.myId);
      } else {
        addChatLog(state.myName, msg);
      }
      sendWs("gd_chat", { name: state.myName, text: msg });
      if (state.phase === "meeting") renderMeetingOverlay();
    },
    onVote: function (targetId) {
      var me = state.players[state.myId];
      if (!me || !me.alive || !state.meeting || state.meeting.votes[state.myId]) return;
      sendOrRunAction({ sub: "vote", targetId: targetId });
      if (!isHost()) { state.meeting.votes[state.myId] = targetId; renderMeetingOverlay(); }
    },
    onBackToLobby: function () {
      closeModal();
      state.phase = "lobby";
      document.getElementById("end-overlay").style.display = "none";
      document.getElementById("meeting-overlay").style.display = "none";
      document.getElementById("lobby-overlay").style.display = "flex";
      updateLobbyUI();
    },
    onExitApp: function () { closeModal(); exitToHostApp(); },
    getDebugSnapshot: function () {
      var bots = [];
      for (var pid in state.players) {
        var p = state.players[pid];
        if (!p.isBot) continue;
        var ai = p.ai || {};
        var vr = [];
        if (ai.visitedRooms) {
          for (var rk in ai.visitedRooms) { if (ai.visitedRooms[rk]) vr.push(rk); }
        }
        var pm = playerMeshes[pid];
        var rm = getRoomAt(p.x, p.z);
        bots.push({
          id: p.id,
          name: p.name,
          charKey: p.charKey,
          role: p.role,
          faction: (ROLES[p.role] || ROLES.crew_member).faction,
          alive: p.alive,
          x: Math.round(p.x * 100) / 100,
          z: Math.round(p.z * 100) / 100,
          vx: Math.round((p.vx || 0) * 100) / 100,
          vz: Math.round((p.vz || 0) * 100) / 100,
          room: rm ? rm.id : "passage",
          aiState: ai.state || "",
          botWait: Math.round((p.botWait || 0) * 10) / 10,
          distTraveled: Math.round((ai.distTraveled || 0) * 10) / 10,
          visitedRooms: vr,
          stuckRecoveries: ai.stuckRecoveries || 0,
          persona: ai.persona || "",
          personaLabel: ai.personaLabel || "",
          tasksDoneCount: p.tasksDoneCount || 0,
          tasksSimulated: ai.tasksSimulated || 0,
          fakeTasksDone: ai.fakeTasksDone || 0,
          killsDone: ai.killsDone || 0,
          ventsUsed: ai.ventsUsed || 0,
          doorsLocked: ai.doorsLocked || 0,
          sabotagesDone: ai.sabotagesDone || 0,
          reportsDone: ai.reportsDone || 0,
          speechesDone: ai.speechesDone || 0,
          hasPspRig: !!(pm && pm.rig),
          walkPhase: pm ? Math.round((pm.walkPhase || 0) * 100) / 100 : 0,
          yaw: pm ? Math.round((pm.yaw || 0) * 100) / 100 : 0
        });
      }
      var meSnap = state.players[state.myId] || null;
      return {
        phase: state.phase,
        myRole: meSnap ? meSnap.role : "",
        myFaction: meSnap ? (ROLES[meSnap.role] || ROLES.crew_member).faction : "",
        myX: meSnap ? Math.round(meSnap.x * 100) / 100 : 0,
        myZ: meSnap ? Math.round(meSnap.z * 100) / 100 : 0,
        netMode: state.netMode,
        lanUrl: state.lanUrl,
        ventIdx: state.ventIdx,
        ventCount: VENTS.length,
        matchSeed: state.matchSeed,
        use2DFallback: use2DFallback,
        navNodeCount: NAV_NODES.length,
        taskDone: state.taskDone,
        taskTotal: state.taskTotal,
        bodiesCount: state.bodies.length,
        sabotage: {
          type: state.sabotage.type,
          timer: Math.round((state.sabotage.timer || 0) * 10) / 10,
          doorsLocked: state.sabotage.doorUntil > Date.now(),
          doorZone: state.sabotage.doorZone || "",
          ampA: !!state.sabotage.ampA,
          ampB: !!state.sabotage.ampB
        },
        meeting: state.meeting ? {
          caller: state.meeting.caller,
          reason: state.meeting.reason,
          chatCount: (state.meeting.chat || []).length,
          chat: (state.meeting.chat || []).slice(0),
          votes: state.meeting.votes,
          tallied: state.meeting.tallied,
          resultText: state.meeting.resultText
        } : null,
        winner: state.winner,
        bots: bots,
        events: (state.aiEvents || []).slice(0)
      };
    }
  };

  function renderMeetingOverlay() {
    var m = state.meeting;
    if (!m) return;
    syncModalLayout();
    document.getElementById("meeting-overlay").style.display = "flex";
    document.getElementById("meet-sub").textContent = "🔔 发起人：" + m.caller + " — " + m.reason;
    document.getElementById("meet-result").textContent = m.resultText || "";
    renderMeetingChatUI();

    var me = state.players[state.myId];
    var myVote = m.votes[state.myId];
    var grid = document.getElementById("meet-seats");
    var html = "";
      for (var pid in state.players) {
        var p = state.players[pid];
        var voted = !!m.votes[pid];
        var canClick = me && me.alive && p.alive && !myVote && !m.tallied;
        var ava = getCharAvatarSrc(p.charKey);
        html += '<div class="vote-card' + (p.alive ? "" : " dead") + '">' +
          '<div style="display:-webkit-flex;display:flex;-webkit-align-items:center;align-items:center">' +
            '<img class="meet-ava" src="' + ava + '" alt="" />' +
            '<div><b>' + p.name + (pid === state.myId ? " (我)" : "") + '</b> ' +
            (p.alive ? (voted ? '<span style="color:#4ade80;font-size:10.5px">✔已投</span>' : '<span style="color:#94a3b8;font-size:10.5px">推理中</span>') : '<span style="color:#ef4444;font-size:10.5px">💫已出局</span>') +
            '</div>' +
          '</div>' +
          (canClick ? '<button class="vote-btn" onclick="HTT_GD.onVote(\'' + pid + '\')">投TA</button>' : '') +
          (myVote === pid ? '<span style="color:#facc15;font-size:11px;font-weight:bold">🎯已选</span>' : '') +
          '</div>';
      }
    grid.innerHTML = html;
    var skipBtn = document.getElementById("btn-skip-vote");
    skipBtn.disabled = !(me && me.alive && !myVote && !m.tallied);
    skipBtn.textContent = myVote === "skip" ? "✔ 已选择弃票跳过" : "🕊️ 弃票跳过 (Skip)";
  }

  function updateMeetingTimerUI() {
    if (!state.meeting) return;
    var rem = Math.max(0, Math.ceil((state.meeting.endTs - Date.now()) / 1000));
    document.getElementById("meet-timer").textContent = "剩余投票时间: " + rem + "s";
  }

  function renderEndOverlay() {
    if (!state.winner) return;
    syncModalLayout();
    document.getElementById("end-overlay").style.display = "flex";
    document.getElementById("end-title").textContent = state.winner.title;
    document.getElementById("end-detail").textContent = state.winner.detail;
    var rolesHtml = "";
    for (var pid in state.players) {
      var p = state.players[pid];
      var r = ROLES[p.role] || ROLES.crew_member;
      rolesHtml += '<div style="margin:3px 0">' + p.name + ' — <span style="color:' + r.color + '">' + r.badge + '</span></div>';
    }
    document.getElementById("end-roles").innerHTML = rolesHtml;
  }

  function updateLobbyUI() {
    ensureMyPlayer();
    syncModalLayout();
    var isLan = (state.netMode === "local");
    var tabOn = document.getElementById("tab-mode-online");
    var tabLan = document.getElementById("tab-mode-lan");
    var onRow = document.getElementById("online-net-row");
    var lanBox = document.getElementById("lan-net-box");
    if (tabOn) tabOn.className = "mode-tab" + (!isLan ? " active-online" : "");
    if (tabLan) tabLan.className = "mode-tab" + (isLan ? " active-lan" : "");
    if (onRow) onRow.style.display = isLan ? "none" : "flex";
    if (lanBox) lanBox.style.display = isLan ? "block" : "none";

    var hostBtn = document.getElementById("btn-lan-host");
    if (hostBtn) {
      hostBtn.textContent = state.lanHostActive ? ("🟢 已建面对面房 #" + state.roomNum + " (点关闭)") : "🏠 创建面对面房间(房主)";
      hostBtn.style.background = state.lanHostActive ? "#16a34a" : "#ea580c";
    }
    var hostInfo = document.getElementById("lan-host-info");
    if (hostInfo) {
      if (state.lanHostActive && state.lanHostUrl) {
        hostInfo.innerHTML = '✅ <b>面对面直连房已开启！</b>同 Wi-Fi / 热点好友选【面对面开房】扫描或填 <b style="color:#fde047">' + state.lanHostUrl + '</b>（房号 <b>' + state.roomNum + '</b>）秒连！';
      } else if (state.wsConnected && isLan) {
        hostInfo.innerHTML = '🟢 已直连面对面局域网房间 <b style="color:#fde047">' + (state.lanUrl || "") + '</b>（房号 <b>#' + state.roomNum + '</b>）';
      } else {
        hostInfo.innerHTML = hasNativeLanBridge()
          ? '💡 支持 iOS 15+ 与 Android 跨平台免流量局域网/个人热点面对面开房！'
          : '💡 输入手机房主的局域网地址（如 192.168.1.8:47810）即可直连同玩！';
      }
    }
    var rList = document.getElementById("lan-rooms-list");
    if (rList) {
      if (state.lanRooms && state.lanRooms.length > 0) {
        var rh = "";
        for (var lri = 0; lri < state.lanRooms.length; lri++) {
          var rm = state.lanRooms[lri];
          var rWs = rm.wsUrl || ("ws://" + rm.ip + ":" + (rm.wsPort || 47810));
          rh += '<div class="lan-room-pill"><span>📡 房#' + (rm.code || "104") + ' · ' + (rm.host || "房主") + ' (' + (rm.ip || "") + ')</span>' +
            '<button class="big-gold-btn" style="padding:3px 8px;font-size:10.5px" onclick="HTT_GD.onJoinDiscoveredLan(\'' + rWs + '\',\'' + (rm.code || "104") + '\')">加入</button></div>';
        }
        rList.innerHTML = rh;
      } else {
        rList.innerHTML = state.lanScanning ? '<div style="color:#93c5fd;margin-top:3px">🔎 正在搜索附近局域网面对面房间...</div>' : "";
      }
    }

    var cGrid = document.getElementById("char-picker");
    var selCharObj = CHAR_CATALOG[0];
    if (cGrid) {
      var ch = "";
      for (var i = 0; i < CHAR_CATALOG.length; i++) {
        var c = CHAR_CATALOG[i];
        var sel = (state.myChar === c.key);
        if (sel) selCharObj = c;
        var cAva = getCharAvatarSrc(c.key);
        ch += '<button class="char-chip' + (sel ? " sel" : "") + '" onclick="HTT_GD.onSelectChar(\'' + c.key + '\')"><img src="' + cAva + '" alt="" />' + c.en + '(' + c.name + ')</button>';
      }
      cGrid.innerHTML = ch;
    }
    var bioBox = document.getElementById("char-bio-box");
    if (bioBox && selCharObj) {
      bioBox.innerHTML = '<b>✨ ' + selCharObj.en + ' (' + selCharObj.name + ')：</b>' + (selCharObj.bio || "");
    }
    var list = [];
    for (var pid in state.players) {
      if (!state.players[pid].isBot) list.push(state.players[pid].name + (pid === state.hostId ? "(房主)" : ""));
    }
    var st = document.getElementById("lobby-status");
    if (st) {
      var badge = state.wsConnected
        ? (isLan ? ("🟠 面对面局域网直连 · 房#" + state.roomNum + " (" + state.pingMs + "ms)") : ("🟢 新加坡在线节点 " + state.pingMs + "ms · 房#" + state.roomNum))
        : (isLan ? "📡 面对面模式：建房/扫码直连或直接AI开局" : "⚪ 本地高智商AI可秒开 / 点【连在线房】跨端同玩");
      st.textContent = badge + " | 真人: " + list.join("、");
    }
  }

  var chatPreviewTimer = null;
  function addChatLog(sender, text) {
    state.chatLogs.push({ s: sender, t: text });
    if (state.chatLogs.length > 8) state.chatLogs.shift();
    var box = document.getElementById("chat-feed");
    if (box) {
      var h = "";
      for (var i = 0; i < state.chatLogs.length; i++) {
        h += '<div><b>' + state.chatLogs[i].s + ':</b> ' + state.chatLogs[i].t + '</div>';
      }
      box.innerHTML = h;
      box.scrollTop = box.scrollHeight;
    }
    if (!state.settings.chatOpen) {
      state.chatUnread = true;
      var cDot = document.getElementById("chat-unread-dot");
      if (cDot) cDot.style.display = "block";
      var prev = document.getElementById("chat-preview-pill");
      if (prev && state.phase === "playing") {
        prev.textContent = "💬 " + sender + ": " + text;
        prev.style.display = "block";
        if (chatPreviewTimer) clearTimeout(chatPreviewTimer);
        chatPreviewTimer = setTimeout(function () { prev.style.display = "none"; }, 3800);
      }
    }
  }

  var toastTimer = null;
  function showToast(msg) {
    var el = document.getElementById("gd-toast");
    if (!el) return;
    el.textContent = msg;
    el.style.display = "block";
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.display = "none"; }, 3200);
  }

  // ── 14. Virtual Thumbstick Joystick + Keyboard Input ───────────────────────
  function initControls() {
    var zone = document.getElementById("joy-zone");
    var knob = document.getElementById("joy-knob");
    var activeTouch = null;
    var cx = 0, cy = 0, maxR = 38;

    function updateKnob(clientX, clientY) {
      var dx = clientX - cx, dy = clientY - cy;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
      knob.style.webkitTransform = "translate(" + dx + "px," + dy + "px)";
      knob.style.transform = "translate(" + dx + "px," + dy + "px)";
      state.joyX = dx / maxR;
      state.joyZ = dy / maxR;
      if (state.ventIdx >= 0 && d > 22) {
        exitVentLocal();
      }
    }
    function resetKnob() {
      activeTouch = null;
      knob.style.webkitTransform = "translate(0px,0px)";
      knob.style.transform = "translate(0px,0px)";
      state.joyX = 0; state.joyZ = 0;
    }

    zone.addEventListener("touchstart", function (e) {
      e.preventDefault();
      var t = e.changedTouches[0];
      activeTouch = t.identifier;
      var rect = zone.getBoundingClientRect();
      cx = rect.left + rect.width / 2; cy = rect.top + rect.height / 2;
      maxR = Math.max(26, rect.width * 0.34);
      updateKnob(t.clientX, t.clientY);
    }, { passive: false });

    zone.addEventListener("touchmove", function (e) {
      e.preventDefault();
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === activeTouch) {
          updateKnob(e.changedTouches[i].clientX, e.changedTouches[i].clientY);
        }
      }
    }, { passive: false });

    zone.addEventListener("touchend", resetKnob);
    zone.addEventListener("touchcancel", resetKnob);

    var mouseDown = false;
    zone.addEventListener("mousedown", function (e) {
      mouseDown = true;
      var rect = zone.getBoundingClientRect();
      cx = rect.left + rect.width / 2; cy = rect.top + rect.height / 2;
      maxR = Math.max(26, rect.width * 0.34);
      updateKnob(e.clientX, e.clientY);
    });
    window.addEventListener("mousemove", function (e) { if (mouseDown) updateKnob(e.clientX, e.clientY); });
    window.addEventListener("mouseup", function () { if (mouseDown) { mouseDown = false; resetKnob(); } });

    window.addEventListener("keydown", function (e) { state.keys[e.keyCode] = true; });
    window.addEventListener("keyup", function (e) { state.keys[e.keyCode] = false; });

    var qpBar = document.getElementById("quick-phrases");
    if (qpBar) {
      for (var qi = 0; qi < QUICK_PHRASES.length; qi++) {
        (function (ph) {
          var b = document.createElement("button");
          b.className = "qp-chip";
          b.textContent = ph;
          b.onclick = function () { window.HTT_GD.onSendChat(ph); };
          qpBar.appendChild(b);
        })(QUICK_PHRASES[qi]);
      }
    }
  }

  // ── 15. Boot ───────────────────────────────────────────────────────────────
  window.addEventListener("load", function () {
    document.getElementById("inp-nick").value = state.myName;
    document.getElementById("inp-room").value = state.roomNum;
    document.getElementById("inp-ws").value = state.serverUrl;
    var lanInp = document.getElementById("inp-lan-ws");
    if (lanInp) lanInp.value = state.lanUrl || "";

    // Mount curated RM-500HTT & Desktop Pet brand art badges into UI headers
    var art = window.HTT_KON_ART;
    if (art) {
      var lb = document.getElementById("lobby-htt-badge");
      if (lb && art.badges && art.badges.htt_heart) { lb.src = art.badges.htt_heart; lb.style.display = "inline-block"; }
      var ltb = document.getElementById("lobby-tea-banner");
      if (ltb && art.pet && art.pet.tea_party) { ltb.src = art.pet.tea_party; ltb.style.display = "inline-block"; }
      var mti = document.getElementById("meet-tea-icon");
      if (mti && art.badges && art.badges.tea_cup) { mti.src = art.badges.tea_cup; mti.style.display = "inline-block"; }
      var mtp = document.getElementById("meet-tea-party");
      if (mtp && art.pet && art.pet.tea_party) { mtp.src = art.pet.tea_party; mtp.style.display = "inline-block"; }
    }

    ensureMyPlayer();
    initRenderer();
    initControls();
    applyHudLayoutSettings();
    updateLobbyUI();
    if (params.autoconnect === "1" || (state.netMode === "local" && state.lanUrl)) connectWs(false);

    var lastTs = Date.now();
    function loop() {
      var now = Date.now();
      var dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      mainTick(dt);
      if (window.requestAnimationFrame) window.requestAnimationFrame(loop);
      else setTimeout(loop, 33);
    }
    loop();
  });
})();
