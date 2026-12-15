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
  }
  buildCampusWalls();

  var LOCKED_DOOR_BOXES = [
    { x1: -3.3, z1: -11.6, x2: 3.3, z2: -10.4 },
    { x1: -15.6, z1: -3.3, x2: -14.4, z2: 2.3 },
    { x1:  14.4, z1: -3.3, x2:  15.6, z2: 2.3 }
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

  var VENTS = [
    { id: 0, name: "杂物房服装柜", x: -36.5, z: -27.0 },
    { id: 1, name: "演奏室储物柜", x:  11.8, z: -27.5 },
    { id: 2, name: "三楼走廊清洁柜", x:  36.5, z: -27.0 },
    { id: 3, name: "三年二班后门柜", x:  36.5, z:   5.5 },
    { id: 4, name: "配电室检修口", x: -36.8, z:   5.5 }
  ];

  var BELL_POS = { x: 0.0, z: -18.2 };
  var ELEC_FIX_POS = { x: -37.2, z: -1.0 };
  var AMP_FIX_POS  = { x: -37.0, z: 24.0 };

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

  var state = {
    myId: "p_" + Math.random().toString(36).substring(2, 8),
    myName: params.nick || safeStorageGet("htt_gd_nick", "轻音部员"),
    myChar: params.charKey || safeStorageGet("htt_gd_char", "yui"),
    serverUrl: params.ws || safeStorageGet("htt_gd_ws", "wss://azusa.online/ddz"),
    roomNum: params.room || safeStorageGet("htt_gd_room", "104"),
    platform: params.plat || "web",
    ws: null,
    wsConnected: false,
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
    sabotage: { type: "", timer: 0, doorUntil: 0, cd: 0 },
    meeting: null,
    winner: null,
    matchGraceUntil: 0,

    killCd: 15,
    skillCd: 12,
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

  function connectWs() {
    disconnectWs();
    ensureMyPlayer();
    safeStorageSet("htt_gd_nick", state.myName);
    safeStorageSet("htt_gd_char", state.myChar);
    safeStorageSet("htt_gd_ws", state.serverUrl);
    safeStorageSet("htt_gd_room", state.roomNum);

    try {
      var ws = new WebSocket(state.serverUrl);
      state.ws = ws;
      ws.onopen = function () {
        state.wsConnected = true;
        recomputeHost();
        sendWs("gd_hello", { name: state.myName, charKey: state.myChar, plat: state.platform });
        state.lastPingSent = Date.now();
        sendWs("convoy_ping", { t: state.lastPingSent });
        addChatLog("系统", "✅ 已连通新加坡节点 · 房间 #" + state.roomNum);
        updateLobbyUI();
      };
      ws.onmessage = function (ev) {
        var obj = null;
        try { obj = JSON.parse(ev.data); } catch (e) { return; }
        if (!obj || !obj.kind) return;
        handleWsMessage(obj);
      };
      ws.onclose = function () {
        state.wsConnected = false;
        updateLobbyUI();
      };
      ws.onerror = function () {
        state.wsConnected = false;
        updateLobbyUI();
      };
    } catch (e) {
      addChatLog("系统", "⚠️ 连接失败，可使用单机+AI部员模式游玩");
    }
  }

  function disconnectWs() {
    if (state.ws) {
      try { sendWs("leaveRoom", {}); state.ws.close(); } catch (e) {}
      state.ws = null;
    }
    state.wsConnected = false;
  }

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

    if (obj.kind === "gd_pos" && pid !== state.myId) {
      var p = state.players[pid];
      if (p) {
        p.tx = obj.x; p.tz = obj.z;
        p.vx = obj.vx || 0; p.vz = obj.vz || 0;
        p.dir = obj.dir || p.dir;
        p.disguise = obj.disguise || "";
        p.lastSeen = Date.now();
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

  function collidesAt(nx, nz) {
    var rad = 0.62;
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (nx + rad > w.x1 && nx - rad < w.x2 && nz + rad > w.z1 && nz - rad < w.z2) {
        return true;
      }
    }
    if (state.sabotage.doorUntil > Date.now()) {
      for (var d = 0; d < LOCKED_DOOR_BOXES.length; d++) {
        var db = LOCKED_DOOR_BOXES[d];
        if (nx + rad > db.x1 && nx - rad < db.x2 && nz + rad > db.z1 && nz - rad < db.z2) {
          return true;
        }
      }
    }
    return (nx < -39.2 || nx > 39.2 || nz < -29.2 || nz > 27.2);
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
    for (var idx = 0; idx < allIds.length; idx++) {
      var p = state.players[allIds[idx]];
      var angle = (idx / allIds.length) * Math.PI * 2;
      p.x = Math.cos(angle) * 4.5;
      p.z = -18.5 + Math.sin(angle) * 2.4;
      p.tx = p.x; p.tz = p.z;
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
        p.botCd = 34 + Math.random() * 14;
        p.botTaskList = makeShuffledTaskIndices(TASKS_PER_GOOD);
        p.botTaskPtr = 0;
        p.botAtTask = false;
        p.botTargetTaskId = "";
        p.botWait = 2.0 + Math.random() * 3.0;
        if (fac === "good") {
          // Stagger AI task cooldowns so bots never complete tasks in simultaneous bursts
          p.botTaskCd = 38 + goodBotOrder * 18 + Math.random() * 12;
          goodBotOrder++;
        } else {
          p.botTaskCd = 9999;
        }
        var firstTk = TASKS[p.botTaskList[0]];
        p.botGoalX = firstTk.x;
        p.botGoalZ = firstTk.z;
        p.botTargetTaskId = firstTk.id;
      }
    }

    state.bodies = [];
    state.taskDone = 0;
    state.completedTaskKeys = {};
    // Exact quota: every good player contributes TASKS_PER_GOOD (5) tasks -> smooth +5% per task in 6P!
    state.taskTotal = Math.max(TASKS_PER_GOOD * 2, goodCount * TASKS_PER_GOOD);
    state.sabotage = { type: "", timer: 0, doorUntil: 0, cd: 20 };
    state.meeting = null;
    state.winner = null;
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
    state.emergencyLeft = 1;
    state.ventIdx = -1;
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
          state.bodies.push({ id: "b_" + Date.now(), victimId: actor.id, name: actor.name, charKey: actor.charKey, x: actor.x, z: actor.z });
          sendWs("gd_fx", { voiceChar: "mio", voiceEv: "alert", banner: "💥 警长误伤好人部员，引咎倒地！" });
        } else {
          target.alive = false;
          state.bodies.push({ id: "b_" + Date.now(), victimId: target.id, name: target.name, charKey: target.charKey, x: target.x, z: target.z });
        }
        checkVictoryConditions();
        broadcastRoomSync();
        return;
      }

      if (target.shield) {
        target.shield = false;
        sendWs("gd_fx", { voiceChar: "mugi", voiceEv: "tea", banner: "🍵 红茶护盾抵挡了一次偷袭！" });
        broadcastRoomSync();
        return;
      }

      actor.x = target.x; actor.z = target.z;
      target.alive = false;
      var bodyObj = { id: "b_" + Date.now(), victimId: target.id, name: target.name, charKey: target.charKey, x: target.x, z: target.z };
      state.bodies.push(bodyObj);
      checkVictoryConditions();
      broadcastRoomSync();

      if (target.role === "canadian_nodoka" && state.phase === "playing") {
        setTimeout(function () {
          if (state.phase === "playing" && actor.alive) {
            triggerMeeting(actor.name + " (加拿大鹅被动触发!)", "发现了 " + target.name + " 倒在地上！");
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
        checkVictoryConditions();
        broadcastRoomSync();
      }
      return;
    }

    if (msg.sub === "sabotage" && state.phase === "playing") {
      if (msg.sabType === "doors") {
        state.sabotage.doorUntil = Date.now() + 15000;
        sendWs("gd_fx", { voiceChar: "sawako", voiceEv: "alert", banner: "🚪 教室大门被反锁 15 秒！" });
      } else if (msg.sabType === "lights" && !state.sabotage.type) {
        state.sabotage.type = "lights";
        sendWs("gd_fx", { voiceChar: "mio", voiceEv: "alert", banner: "💡 全校拉闸断电！视野骤降，快去配电室合闸！" });
      } else if (msg.sabType === "meltdown" && !state.sabotage.type) {
        state.sabotage.type = "meltdown";
        state.sabotage.timer = 45;
        sendWs("gd_fx", { voiceChar: "ritsu", voiceEv: "alert", banner: "🚨 礼堂音响暴走 45 秒倒计时！快去大讲堂调音台关闭！" });
      }
      broadcastRoomSync();
      return;
    }

    if (msg.sub === "fix_sabotage" && state.phase === "playing") {
      state.sabotage.type = "";
      state.sabotage.timer = 0;
      sendWs("gd_fx", { voiceChar: "yui", voiceEv: "task", banner: "✅ 校园破坏危机已解除！" });
      broadcastRoomSync();
      return;
    }

    if (msg.sub === "report" && state.phase === "playing" && actor.alive) {
      triggerMeeting(actor.name, msg.reason || "在音乐室敲响了紧急茶会警铃！");
      return;
    }

    if (msg.sub === "vote" && state.phase === "meeting" && state.meeting && actor.alive) {
      state.meeting.votes[actorId] = msg.targetId || "skip";
      checkMeetingVotesComplete();
      broadcastRoomSync();
    }
  }

  function triggerMeeting(callerName, reasonText) {
    state.phase = "meeting";
    state.bodies = [];
    if (state.sabotage.type === "meltdown") {
      state.sabotage.type = "";
      state.sabotage.timer = 0;
    }
    state.meeting = {
      caller: callerName,
      reason: reasonText,
      endTs: Date.now() + 45000,
      votes: {},
      tallied: false,
      resultText: ""
    };
    var ids = Object.keys(state.players);
    for (var i = 0; i < ids.length; i++) {
      var p = state.players[ids[i]];
      var ang = (i / ids.length) * Math.PI * 2;
      p.x = Math.cos(ang) * 4.2;
      p.z = -18.5 + Math.sin(ang) * 2.2;
      p.tx = p.x; p.tz = p.z;
      p.disguise = "";
    }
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
    broadcastRoomSync();
    setTimeout(function () {
      if (state.phase !== "meeting") return;
      for (var pid in state.players) state.players[pid].actedBad = false;
      checkVictoryConditions();
      if (state.phase !== "ended") {
        state.phase = "playing";
        state.meeting = null;
        state.killCd = 18;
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
        disguise: p.disguise, cosplayed: p.cosplayed, shield: p.shield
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
            tasksDoneCount: 0, bubble: "", bubbleUntil: 0, lastSeen: Date.now()
          };
        } else {
          loc.name = sp.name; loc.charKey = sp.charKey;
          loc.alive = sp.alive; loc.isBot = sp.isBot; loc.role = sp.role;
          loc.disguise = sp.disguise || ""; loc.cosplayed = !!sp.cosplayed; loc.shield = !!sp.shield;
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

  // ── 7. Smart AI Club Bots Behaviour (Realistic Pacing & Quota-Safe) ────────
  function humanGoodHasPendingTasks() {
    for (var pid in state.players) {
      var p = state.players[pid];
      if (!p.isBot && (ROLES[p.role] || ROLES.crew_member).faction === "good") {
        if ((p.tasksDoneCount || 0) < TASKS_PER_GOOD) return true;
      }
    }
    return false;
  }

  function pickNextBotGoal(bot) {
    if (!bot.botTaskList || !bot.botTaskList.length) {
      bot.botTaskList = makeShuffledTaskIndices(TASKS_PER_GOOD);
      bot.botTaskPtr = 0;
    }
    if (bot.botTaskPtr < bot.botTaskList.length) {
      var tk = TASKS[bot.botTaskList[bot.botTaskPtr]];
      bot.botGoalX = tk.x + (Math.random() - 0.5) * 1.4;
      bot.botGoalZ = tk.z + (Math.random() - 0.5) * 1.4;
      bot.botTargetTaskId = tk.id;
    } else {
      var rndTk = TASKS[Math.floor(Math.random() * TASKS.length)];
      bot.botGoalX = rndTk.x + (Math.random() - 0.5) * 3.0;
      bot.botGoalZ = rndTk.z + (Math.random() - 0.5) * 3.0;
      bot.botTargetTaskId = "";
    }
  }

  function updateBotsAI(dt) {
    if (!isHost()) return;
    if (state.phase === "meeting" && state.meeting && !state.meeting.tallied) {
      for (var bpid in state.players) {
        var bp = state.players[bpid];
        if (bp.isBot && bp.alive && !state.meeting.votes[bpid]) {
          if (Math.random() < dt * 0.42) {
            var cands = ["skip", "skip"];
            for (var opid in state.players) {
              if (state.players[opid].alive && opid !== bpid) cands.push(opid);
            }
            state.meeting.votes[bpid] = cands[Math.floor(Math.random() * cands.length)];
            checkMeetingVotesComplete();
            broadcastRoomSync();
          }
        }
      }
      return;
    }
    if (state.phase !== "playing") return;

    for (var pid in state.players) {
      var bot = state.players[pid];
      if (!bot.isBot || !bot.alive) continue;
      if (bot.botCd === undefined) bot.botCd = 36;
      bot.botCd = Math.max(0, bot.botCd - dt);
      if (bot.botTaskCd === undefined) bot.botTaskCd = 42 + Math.random() * 20;
      bot.botTaskCd = Math.max(0, bot.botTaskCd - dt);

      if (bot.botWait > 0) {
        bot.botWait -= dt;
        bot.vx = 0; bot.vz = 0;
        if (bot.botWait <= 0) {
          var bFac = (ROLES[bot.role] || ROLES.crew_member).faction;
          if (bot.botAtTask && bot.botTargetTaskId && bFac === "good" && bot.botTaskCd <= 0) {
            // Respect per-bot quota & never finish the match before a good human player has played
            var capLimit = humanGoodHasPendingTasks() ? Math.max(1, state.taskTotal - 2) : state.taskTotal;
            if ((bot.tasksDoneCount || 0) < TASKS_PER_GOOD && state.taskDone < capLimit) {
              bot.botTaskCd = 46 + Math.random() * 26;
              processAuthoritativeAction(bot.id, { sub: "task_done", taskId: bot.botTargetTaskId });
              bot.botTaskPtr = (bot.botTaskPtr || 0) + 1;
            }
          }
          bot.botAtTask = false;
          pickNextBotGoal(bot);
        }
        continue;
      }

      var gx = (bot.botGoalX !== undefined ? bot.botGoalX : 0) - bot.x;
      var gz = (bot.botGoalZ !== undefined ? bot.botGoalZ : -18) - bot.z;
      var dist = Math.sqrt(gx * gx + gz * gz);
      if (dist < 2.2) {
        bot.botAtTask = !!bot.botTargetTaskId;
        // Realistic 14~22s pause at task station matching human task duration!
        bot.botWait = bot.botAtTask ? (14.0 + Math.random() * 8.0) : (3.0 + Math.random() * 4.0);
        continue;
      }
      var spd = 4.1;
      var stepX = (gx / dist) * spd * dt;
      var stepZ = (gz / dist) * spd * dt;
      var moved = false;
      if (!collidesAt(bot.x + stepX, bot.z)) { bot.x += stepX; bot.vx = gx / dist; moved = true; }
      if (!collidesAt(bot.x, bot.z + stepZ)) { bot.z += stepZ; bot.vz = gz / dist; moved = true; }
      if (!moved) {
        bot.botAtTask = false;
        var curR = getRoomAt(bot.x, bot.z) || ROOMS[1];
        bot.botGoalX = curR.labelX + (Math.random() - 0.5) * 10;
        bot.botGoalZ = curR.labelZ + (Math.random() - 0.5) * 8;
        bot.botTargetTaskId = "";
        bot.botWait = 1.1;
      }
      if (Math.abs(stepX) > 0.001) bot.dir = stepX < 0 ? -1 : 1;

      if ((ROLES[bot.role] || ROLES.crew_member).faction === "bad" && bot.botCd <= 0) {
        var victim = null, witnesses = 0;
        for (var op in state.players) {
          var other = state.players[op];
          if (!other.alive || other.id === bot.id) continue;
          var d2 = (other.x - bot.x) * (other.x - bot.x) + (other.z - bot.z) * (other.z - bot.z);
          if (d2 < 7.5 && (ROLES[other.role] || ROLES.crew_member).faction !== "bad") victim = other;
          else if (d2 < 81.0) witnesses++;
        }
        if (victim && witnesses === 0) {
          bot.botCd = 38;
          processAuthoritativeAction(bot.id, { sub: "kill", targetId: victim.id });
        }
      }

      if ((ROLES[bot.role] || ROLES.crew_member).faction === "good" && state.bodies.length > 0) {
        for (var bi = 0; bi < state.bodies.length; bi++) {
          var bd = state.bodies[bi];
          var bd2 = (bd.x - bot.x) * (bd.x - bot.x) + (bd.z - bot.z) * (bd.z - bot.z);
          if (bd2 < 14.0 && Math.random() < dt * 0.75) {
            processAuthoritativeAction(bot.id, { sub: "report", reason: "发现了倒地的 " + bd.name + "！" });
            break;
          }
        }
      }
    }
  }

  // ── 8. Three.js 2.5D Upgraded Schoolhouse Art + Viewport Sync + 2D Fallback ─
  var renderer3D = null, scene3D = null, camera3D = null;
  var use2DFallback = false;
  var canvas2D = null, ctx2D = null;
  var spriteTextures = {};
  var playerMeshes = {};
  var bodyMeshes = {};
  var taskBeacons = [];
  var lockedDoorMeshes = [];
  var ambientLight = null, hemiLight = null, dirLight = null;
  var navArrowMesh = null;
  var lastViewW = 0, lastViewH = 0, lastDpr = 0, lastFrustum = 0;

  function getTargetFrustum() {
    if (state.settings.zoomMode === "near") return 10.0;
    if (state.settings.zoomMode === "wide") return 15.0;
    return 12.2;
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

  function syncViewportSize(force) {
    var dims = getViewportDims();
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

  function initRenderer() {
    var container = document.getElementById("stage-wrap");
    var force2D = (params.mode === "2d" || state.platform === "ios6" || typeof window.THREE === "undefined");
    if (!force2D) {
      try {
        renderer3D = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
        renderer3D.setClearColor(0x283848, 1);
        container.appendChild(renderer3D.domElement);
        buildThreeScene();
      } catch (e) {
        use2DFallback = true;
      }
    } else {
      use2DFallback = true;
    }

    if (use2DFallback) {
      canvas2D = document.createElement("canvas");
      canvas2D.style.width = "100%";
      canvas2D.style.height = "100%";
      container.appendChild(canvas2D);
      ctx2D = canvas2D.getContext("2d");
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
    var tc = document.createElement("canvas"); tc.width = 128; tc.height = 160;
    var tg = tc.getContext("2d");
    tg.fillStyle = "#15803d"; tg.beginPath(); tg.arc(64, 92, 42, 0, Math.PI * 2); tg.fill();
    tg.fillStyle = "#4ade80"; tg.beginPath(); tg.arc(64, 48, 26, 0, Math.PI * 2); tg.fill();
    tg.fillStyle = "#fef08a"; tg.beginPath(); tg.arc(64, 98, 28, 0, Math.PI * 2); tg.fill();
    tg.fillStyle = "#000"; tg.beginPath(); tg.arc(54, 44, 4, 0, Math.PI * 2); tg.arc(74, 44, 4, 0, Math.PI * 2); tg.fill();
    spriteTextures.tonchan = { idle: loader.load(tc.toDataURL()), walkL: [], walkR: [] };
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

    // Warm Golden-Hour Toyosato Lighting
    ambientLight = new THREE.AmbientLight(0xfff4e0, 0.56);
    scene3D.add(ambientLight);
    hemiLight = new THREE.HemisphereLight(0xfff7e6, 0x3b4963, 0.45);
    scene3D.add(hemiLight);
    dirLight = new THREE.DirectionalLight(0xffe4b8, 0.72);
    dirLight.position.set(22, 42, 26);
    scene3D.add(dirLight);

    loadCharTextures();

    // ── A. Extended Scenic Campus Grounds (Eliminates dark edge void!) ──
    var lawnTex = makeCanvasTex(256, 256, function (g, w, h) {
      g.fillStyle = "#48764b"; g.fillRect(0, 0, w, h);
      for (var i = 0; i < 40; i++) {
        g.fillStyle = (i % 2 === 0) ? "rgba(92,150,86,0.28)" : "rgba(44,88,52,0.22)";
        g.beginPath();
        g.arc((i * 53) % w, (i * 89) % h, 14 + (i % 10), 0, Math.PI * 2);
        g.fill();
      }
    }, 10, 8);
    var outerGround = new THREE.Mesh(new THREE.PlaneGeometry(180, 150), new THREE.MeshLambertMaterial({ map: lawnTex }));
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.set(0, -0.14, 0);
    scene3D.add(outerGround);

    // Stone Perimeter Walkway framing the Schoolhouse
    var stoneTex = makeCanvasTex(128, 128, function (g, w, h) {
      g.fillStyle = "#8a857b"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#6b665d"; g.lineWidth = 2;
      for (var y = 0; y < h; y += 32) {
        for (var x = 0; x < w; x += 32) {
          g.fillStyle = ((x + y) / 32) % 2 === 0 ? "#959086" : "#827d73";
          g.fillRect(x + 1, y + 1, 30, 30);
          g.strokeRect(x, y, 32, 32);
        }
      }
    }, 14, 11);
    var stoneApron = new THREE.Mesh(new THREE.PlaneGeometry(92, 70), new THREE.MeshLambertMaterial({ map: stoneTex }));
    stoneApron.rotation.x = -Math.PI / 2;
    stoneApron.position.set(0, -0.07, -1);
    scene3D.add(stoneApron);

    // ── B. 9 Bespoke Procedural Room Floor Textures ──
    var woodTex = makeCanvasTex(256, 256, function (g, w, h) {
      g.fillStyle = "#b58250"; g.fillRect(0, 0, w, h);
      for (var py = 0; py < h; py += 32) {
        g.fillStyle = (py / 32) % 2 === 0 ? "#bd8954" : "#a97543";
        g.fillRect(0, py, w, 30);
        // Subtle wood grain waves
        g.strokeStyle = "rgba(110,68,32,0.22)"; g.lineWidth = 1.4;
        g.beginPath(); g.moveTo(0, py + 10); g.bezierCurveTo(80, py + 6, 170, py + 16, w, py + 10); g.stroke();
        g.beginPath(); g.moveTo(0, py + 22); g.bezierCurveTo(90, py + 26, 180, py + 17, w, py + 22); g.stroke();
        g.fillStyle = "#774d28"; g.fillRect(0, py + 30, w, 2);
        g.fillRect(((py * 5 + 40) % w), py, 2, 30);
      }
    }, 6, 5);

    var corrTex = makeCanvasTex(256, 256, function (g, w, h) {
      g.fillStyle = "#a37a52"; g.fillRect(0, 0, w, h);
      for (var cy = 0; cy < h; cy += 22) {
        g.fillStyle = (cy / 22) % 2 === 0 ? "#b0865d" : "#9c734b";
        g.fillRect(0, cy, w, 20);
        g.fillStyle = "rgba(255,244,214,0.08)"; g.fillRect(0, cy + 2, w, 5);
        g.fillStyle = "#6c4a28"; g.fillRect(0, cy + 20, w, 2);
      }
    }, 5, 4);

    var hallTex = makeCanvasTex(512, 384, function (g, w, h) {
      // Warm parquet landing + central crimson ceremonial carpet + grand stair steps
      g.fillStyle = "#a68b6c"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "rgba(92,64,38,0.25)"; g.lineWidth = 2;
      for (var x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (var y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      // Decorative marble border
      g.strokeStyle = "#dfd5c3"; g.lineWidth = 10; g.strokeRect(18, 18, w - 36, h - 36);
      // Crimson runner carpet north-south & east-west
      g.fillStyle = "#881b28"; g.fillRect(w / 2 - 44, 0, 88, h); g.fillRect(0, h / 2 - 38, w, 76);
      g.strokeStyle = "#eab308"; g.lineWidth = 3;
      g.strokeRect(w / 2 - 38, 4, 76, h - 8); g.strokeRect(4, h / 2 - 32, w - 8, 64);
      // Painted stair steps on left & right wings
      for (var s = 0; s < 6; s++) {
        g.fillStyle = s % 2 === 0 ? "#bfa588" : "#9b8164";
        g.fillRect(36, 40 + s * 14, 110, 12);
        g.fillRect(w - 146, 40 + s * 14, 110, 12);
      }
    });

    var pgTex = makeCanvasTex(512, 384, function (g, w, h) {
      g.fillStyle = "#48864b"; g.fillRect(0, 0, w, h);
      // Rounded Stadium Red Clay Running Track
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
      roundTrack(14, "rgba(255,255,255,0.65)", "#bc5b45", 3);
      roundTrack(34, "rgba(255,255,255,0.7)", null, 2.5);
      roundTrack(54, "rgba(255,255,255,0.75)", "#3c8c42", 3);
      // Mowed Striped Soccer Lawn inside track
      g.save();
      roundTrack(56, null, null, 0);
      g.clip();
      for (var sx = 56; sx < w - 56; sx += 44) {
        g.fillStyle = ((sx / 44) | 0) % 2 === 0 ? "#489f4e" : "#3a8840";
        g.fillRect(sx, 56, 44, h - 112);
      }
      g.restore();
      // White soccer pitch markings
      g.strokeStyle = "rgba(255,255,255,0.92)"; g.lineWidth = 3.5;
      g.strokeRect(86, 78, w - 172, h - 156);
      g.beginPath(); g.moveTo(w / 2, 78); g.lineTo(w / 2, h - 78); g.stroke();
      g.beginPath(); g.arc(w / 2, h / 2, 38, 0, Math.PI * 2); g.stroke();
      g.strokeRect(86, h / 2 - 46, 40, 92);
      g.strokeRect(w - 126, h / 2 - 46, 40, 92);
    });

    var chkTex = makeCanvasTex(256, 256, function (g, w, h) {
      for (var ty = 0; ty < 8; ty++) {
        for (var tx = 0; tx < 8; tx++) {
          g.fillStyle = (tx + ty) % 2 === 0 ? "#e4d2b8" : "#c7aa84";
          g.fillRect(tx * 32, ty * 32, 32, 32);
          g.strokeStyle = "rgba(120,90,60,0.22)"; g.lineWidth = 1;
          g.strokeRect(tx * 32, ty * 32, 32, 32);
        }
      }
    }, 4, 3);

    var stgTex = makeCanvasTex(512, 384, function (g, w, h) {
      // Plush crimson theater carpet + aisle gold trim + polished stage cedar deck
      g.fillStyle = "#6e1d28"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#8a2634"; g.fillRect(220, h / 2 - 36, w - 220, 72);
      g.fillStyle = "#eab308"; g.fillRect(220, h / 2 - 38, w - 220, 4); g.fillRect(220, h / 2 + 34, w - 220, 4);
      // Stage deck on left
      g.fillStyle = "#915d36"; g.fillRect(0, 0, 214, h);
      for (var py = 0; py < h; py += 24) {
        g.fillStyle = (py / 24) % 2 === 0 ? "#9b653c" : "#87542f";
        g.fillRect(0, py, 214, 22);
      }
      g.fillStyle = "#facc15"; g.fillRect(210, 0, 10, h);
      // Footlight glow spots along stage lip
      for (var fy = 36; fy < h; fy += 64) {
        g.fillStyle = "#fef08a"; g.beginPath(); g.arc(215, fy, 7, 0, Math.PI * 2); g.fill();
      }
    });

    var tileTex = makeCanvasTex(256, 256, function (g, w, h) {
      g.fillStyle = "#485260"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#333c48"; g.lineWidth = 2;
      for (var y = 0; y < h; y += 64) {
        for (var x = 0; x < w; x += 64) {
          g.fillStyle = ((x + y) / 64) % 2 === 0 ? "#4e5968" : "#444e5c";
          g.fillRect(x + 2, y + 2, 60, 60);
          g.strokeRect(x, y, 64, 64);
        }
      }
      // Subtle diagonal safety stripe corner
      g.fillStyle = "rgba(250,204,21,0.18)";
      g.fillRect(0, 0, w, 10);
    }, 4, 3);

    for (var ri = 0; ri < ROOMS.length; ri++) {
      var r = ROOMS[ri];
      var rw = r.x2 - r.x1, rd = r.z2 - r.z1;
      var fm;
      if (r.style === "wood") fm = new THREE.MeshLambertMaterial({ map: woodTex, color: 0xffecd2 });
      else if (r.style === "corridor") fm = new THREE.MeshLambertMaterial({ map: corrTex, color: 0xffe8c6 });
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

    // Passages + Wooden Doorway Thresholds & Jamb Pillars
    var jambMat = new THREE.MeshLambertMaterial({ color: 0x6b4423 });
    for (var pi = 0; pi < PASSAGES.length; pi++) {
      var ps = PASSAGES[pi];
      var pm = new THREE.MeshLambertMaterial({ color: ps.floor });
      var pmesh = new THREE.Mesh(new THREE.PlaneGeometry(ps.x2 - ps.x1, ps.z2 - ps.z1), pm);
      pmesh.rotation.x = -Math.PI / 2;
      pmesh.position.set((ps.x1 + ps.x2) / 2, 0.01, (ps.z1 + ps.z2) / 2);
      scene3D.add(pmesh);
      // Doorframe pillars flanking every doorway
      if (ps.horiz) {
        var jp1 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 2.0, 8), jambMat);
        jp1.position.set(ps.x1 + 0.15, 1.0, (ps.z1 + ps.z2) / 2); scene3D.add(jp1);
        var jp2 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 2.0, 8), jambMat);
        jp2.position.set(ps.x2 - 0.15, 1.0, (ps.z1 + ps.z2) / 2); scene3D.add(jp2);
      } else {
        var jp3 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 2.0, 8), jambMat);
        jp3.position.set((ps.x1 + ps.x2) / 2, 1.0, ps.z1 + 0.15); scene3D.add(jp3);
        var jp4 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 2.0, 8), jambMat);
        jp4.position.set((ps.x1 + ps.x2) / 2, 1.0, ps.z2 - 0.15); scene3D.add(jp4);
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

    // ── C. Textured Schoolhouse Wainscoting Walls + Wood Top Coping ──
    var wallTex = makeCanvasTex(256, 128, function (g, w, h) {
      g.fillStyle = "#efe7d6"; g.fillRect(0, 0, w, h * 0.56); // Cream plaster top
      g.fillStyle = "#8a5a32"; g.fillRect(0, h * 0.56, w, 6); // Chair rail
      g.fillStyle = "#b07c4a"; g.fillRect(0, h * 0.60, w, h * 0.34); // Honey wood wainscot
      g.strokeStyle = "rgba(88,52,22,0.35)"; g.lineWidth = 2;
      for (var wx = 0; wx < w; wx += 32) {
        g.beginPath(); g.moveTo(wx, h * 0.60); g.lineTo(wx, h * 0.94); g.stroke();
      }
      g.fillStyle = "#5c391c"; g.fillRect(0, h * 0.94, w, h * 0.06); // Baseboard
    }, 3, 1);
    var wallSideMat = new THREE.MeshLambertMaterial({ map: wallTex });
    var wallTopMat = new THREE.MeshLambertMaterial({ color: 0x6f4b2c });
    var wallMats = [wallSideMat, wallSideMat, wallTopMat, wallTopMat, wallSideMat, wallSideMat];

    for (var wi = 0; wi < WALLS.length; wi++) {
      var w = WALLS[wi];
      if (!w.renderWall) continue;
      var ww = w.x2 - w.x1, wd = w.z2 - w.z1;
      var wmesh = new THREE.Mesh(new THREE.BoxGeometry(ww, w.h, wd), wallMats);
      wmesh.position.set((w.x1 + w.x2) / 2, w.h / 2, (w.z1 + w.z2) / 2);
      scene3D.add(wmesh);
    }

    // Helper constructors for rich non-boxy geometry
    function addMesh(geo, mat, x, y, z, rx, ry, rz) {
      var m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      if (rx) m.rotation.x = rx;
      if (ry) m.rotation.y = ry;
      if (rz) m.rotation.z = rz;
      scene3D.add(m);
      return m;
    }

    // Shared materials
    var matWoodDark  = new THREE.MeshLambertMaterial({ color: 0x5c381d });
    var matWoodWarm  = new THREE.MeshLambertMaterial({ color: 0xa66b38 });
    var matWoodLight = new THREE.MeshLambertMaterial({ color: 0xc89258 });
    var matBrass     = new THREE.MeshPhongMaterial({ color: 0xfacc15, shininess: 85 });
    var matChrome    = new THREE.MeshPhongMaterial({ color: 0xdbeafe, shininess: 95 });
    var matEbony     = new THREE.MeshPhongMaterial({ color: 0x1b1e26, shininess: 75 });
    var matPorcelain = new THREE.MeshPhongMaterial({ color: 0xf8fafc, shininess: 90 });
    var matBlueSeat  = new THREE.MeshLambertMaterial({ color: 0x3b82f6 });
    var matCrimson   = new THREE.MeshLambertMaterial({ color: 0x991b1b });
    var matGlass     = new THREE.MeshPhongMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.45, shininess: 100 });
    var matSunGlow   = new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.22 });

    // School Window Frames along North Walls (Music Room & 3F Corridor)
    var winTex = makeCanvasTex(128, 96, function (g, w, h) {
      var grd = g.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, "#7dd3fc"); grd.addColorStop(1, "#fef3c7");
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#784922"; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
      g.lineWidth = 4;
      g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    });
    var winMat = new THREE.MeshBasicMaterial({ map: winTex });
    var winXs = [-2.5, 11.0, 22.0, 33.5];
    for (var wxi = 0; wxi < winXs.length; wxi++) {
      addMesh(new THREE.PlaneGeometry(3.4, 1.55), winMat, winXs[wxi], 1.75, -29.88, 0, 0, 0);
      addMesh(new THREE.PlaneGeometry(4.0, 5.2), matSunGlow, winXs[wxi], 0.025, -25.8, -Math.PI / 2, 0, 0);
    }

    // ── ROOM 1: 轻音部演奏室 (Music Room — Tea Table, Piano, Drums, Guitars, Chalkboard) ──
    // 1) Sculpted Afternoon Tea Table with Lace Tablecloth + Tea Set + Strawberry Cake + Bell
    var clothTex = makeCanvasTex(256, 128, function (g, w, h) {
      g.fillStyle = "#fff8eb"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#f5d0a9"; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
      g.fillStyle = "#fde68a";
      for (var lx = 12; lx < w - 12; lx += 16) {
        g.beginPath(); g.arc(lx, 12, 3, 0, Math.PI * 2); g.arc(lx, h - 12, 3, 0, Math.PI * 2); g.fill();
      }
    });
    var teaTop = addMesh(new THREE.BoxGeometry(6.0, 0.16, 2.8), new THREE.MeshLambertMaterial({ map: clothTex }), 0, 0.98, -20.7);
    // Golden outline highlight on Tea Table
    var teaEdges = new THREE.LineSegments(new THREE.EdgesGeometry(teaTop.geometry), new THREE.LineBasicMaterial({ color: 0xfde047 }));
    teaEdges.position.copy(teaTop.position); scene3D.add(teaEdges);
    // 4 Tapered Wooden Legs
    var legOffs = [[-2.6, -21.8], [2.6, -21.8], [-2.6, -19.6], [2.6, -19.6]];
    for (var li = 0; li < legOffs.length; li++) {
      addMesh(new THREE.CylinderGeometry(0.11, 0.08, 0.92, 8), matWoodDark, legOffs[li][0], 0.46, legOffs[li][1]);
    }
    // Porcelain Teapot (sphere body + torus handle + cone spout + lid knob)
    addMesh(new THREE.SphereGeometry(0.32, 14, 12), matPorcelain, -1.1, 1.32, -20.7);
    addMesh(new THREE.CylinderGeometry(0.16, 0.22, 0.14, 12), matPorcelain, -1.1, 1.58, -20.7);
    addMesh(new THREE.TorusGeometry(0.18, 0.045, 8, 12, Math.PI), matPorcelain, -1.36, 1.35, -20.7, 0, 0, Math.PI / 2);
    addMesh(new THREE.ConeGeometry(0.08, 0.34, 8), matPorcelain, -0.76, 1.38, -20.7, 0, 0, -0.9);
    // 4 Teacups & Saucers
    var cupCoords = [[-2.0, -21.2], [-2.0, -20.1], [2.0, -21.2], [2.0, -20.1]];
    for (var cpi = 0; cpi < cupCoords.length; cpi++) {
      addMesh(new THREE.CylinderGeometry(0.22, 0.16, 0.04, 12), matPorcelain, cupCoords[cpi][0], 1.09, cupCoords[cpi][1]);
      addMesh(new THREE.CylinderGeometry(0.13, 0.10, 0.16, 12), matPorcelain, cupCoords[cpi][0], 1.18, cupCoords[cpi][1]);
      addMesh(new THREE.CircleGeometry(0.11, 10), new THREE.MeshBasicMaterial({ color: 0xb45309 }), cupCoords[cpi][0], 1.265, cupCoords[cpi][1], -Math.PI / 2);
    }
    // 2-Tier Strawberry Shortcake with Cream & Ruby Strawberries
    addMesh(new THREE.CylinderGeometry(0.55, 0.52, 0.05, 16), matPorcelain, 1.0, 1.09, -20.7);
    addMesh(new THREE.CylinderGeometry(0.44, 0.44, 0.24, 16), new THREE.MeshLambertMaterial({ color: 0xfff1f2 }), 1.0, 1.23, -20.7);
    addMesh(new THREE.CylinderGeometry(0.45, 0.45, 0.06, 16), new THREE.MeshLambertMaterial({ color: 0xfb7185 }), 1.0, 1.24, -20.7);
    for (var sbi = 0; sbi < 5; sbi++) {
      var sba = (sbi / 5) * Math.PI * 2;
      addMesh(new THREE.SphereGeometry(0.08, 8, 8), new THREE.MeshLambertMaterial({ color: 0xe11d48 }), 1.0 + Math.cos(sba) * 0.25, 1.40, -20.7 + Math.sin(sba) * 0.25);
    }
    // Golden Tea-Time Meeting Bell
    addMesh(new THREE.CylinderGeometry(0.26, 0.28, 0.06, 14), matWoodDark, 0.0, 1.09, -19.7);
    addMesh(new THREE.SphereGeometry(0.21, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2), matBrass, 0.0, 1.12, -19.7);
    addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 8), matBrass, 0.0, 1.34, -19.7);

    // 2) 6 Sculpted Chairs around Tea Table (Legs + Seat Cushion + Angled Backrest)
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

    // 3) Sculpted Grand/Upright Piano with 88-Key Textured Keyboard & Bench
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
    var pianoWing = addMesh(new THREE.CylinderGeometry(1.5, 1.5, 0.55, 16), matEbony, 7.2, 0.95, -26.8);
    var pEdges = new THREE.LineSegments(new THREE.EdgesGeometry(pianoBody.geometry), new THREE.LineBasicMaterial({ color: 0xfde047 }));
    pEdges.position.copy(pianoBody.position); scene3D.add(pEdges);
    addMesh(new THREE.BoxGeometry(4.0, 0.14, 0.72), new THREE.MeshBasicMaterial({ map: keyTex }), 6.4, 1.02, -26.4);
    addMesh(new THREE.BoxGeometry(1.8, 0.52, 0.06), matPorcelain, 6.4, 1.72, -27.2, -0.22); // Sheet music stand
    addMesh(new THREE.CylinderGeometry(0.08, 0.06, 0.85, 8), matEbony, 5.0, 0.42, -26.3);
    addMesh(new THREE.CylinderGeometry(0.08, 0.06, 0.85, 8), matEbony, 7.8, 0.42, -26.3);
    addMesh(new THREE.BoxGeometry(0.6, 0.12, 0.3), matBrass, 6.4, 0.08, -26.6); // Brass pedals
    // Cushioned Piano Bench
    addMesh(new THREE.BoxGeometry(2.1, 0.14, 0.75), matEbony, 6.4, 0.56, -24.5);
    addMesh(new THREE.CylinderGeometry(0.06, 0.05, 0.52, 6), matEbony, 5.5, 0.26, -24.5);
    addMesh(new THREE.CylinderGeometry(0.06, 0.05, 0.52, 6), matEbony, 7.3, 0.26, -24.5);

    // 4) Ritsu's Yellow/Red Drum Kit (Cylindrical Bass Drum + Toms + Snare + Brass Cymbals!)
    var drumRed = new THREE.MeshPhongMaterial({ color: 0xdc2626, shininess: 70 });
    var drumGold = new THREE.MeshPhongMaterial({ color: 0xf59e0b, shininess: 80 });
    var drumHeadTex = makeCanvasTex(128, 128, function (g, w, h) {
      g.fillStyle = "#fef9c3"; g.beginPath(); g.arc(64, 64, 60, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#b91c1c"; g.lineWidth = 6; g.stroke();
      g.fillStyle = "#b91c1c"; g.font = "bold 28px sans-serif"; g.textAlign = "center"; g.fillText("HTT", 64, 74);
    });
    var bassMats = [drumGold, new THREE.MeshBasicMaterial({ map: drumHeadTex }), new THREE.MeshBasicMaterial({ map: drumHeadTex })];
    addMesh(new THREE.CylinderGeometry(0.95, 0.95, 1.1, 18), bassMats, -7.0, 0.95, -27.2, Math.PI / 2, 0, 0);
    // Snare & Toms
    addMesh(new THREE.CylinderGeometry(0.45, 0.45, 0.36, 14), drumRed, -8.3, 1.05, -26.9);
    addMesh(new THREE.CylinderGeometry(0.42, 0.42, 0.38, 14), drumRed, -7.5, 1.68, -27.3, 0.28);
    addMesh(new THREE.CylinderGeometry(0.44, 0.44, 0.40, 14), drumRed, -6.5, 1.68, -27.3, 0.28);
    addMesh(new THREE.CylinderGeometry(0.55, 0.55, 0.75, 14), drumRed, -5.6, 0.65, -26.9);
    // Chrome Cymbal Stands & Angled Brass Cymbals
    addMesh(new THREE.CylinderGeometry(0.04, 0.05, 1.95, 6), matChrome, -8.8, 0.98, -27.5);
    addMesh(new THREE.ConeGeometry(0.68, 0.14, 16), matBrass, -8.8, 1.98, -27.5, 0.18);
    addMesh(new THREE.CylinderGeometry(0.04, 0.05, 2.05, 6), matChrome, -5.1, 1.02, -27.4);
    addMesh(new THREE.ConeGeometry(0.72, 0.14, 16), matBrass, -5.1, 2.08, -27.4, -0.18);
    // Round Drum Stool
    addMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 12), matEbony, -7.0, 0.64, -28.4);
    addMesh(new THREE.CylinderGeometry(0.06, 0.08, 0.60, 8), matChrome, -7.0, 0.30, -28.4);

    // 5) Sculpted Guitars (Giita Sunburst + Elizabass) on Tubular Stands + Marshall Amp
    function addGuitarProp(x, z, bodyCol, neckCol) {
      var g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = -0.5;
      var bodyM = new THREE.MeshPhongMaterial({ color: bodyCol, shininess: 80 });
      // Double-bout curved guitar body from overlapping flat cylinders!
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
      // A-frame stand
      var st1 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), matChrome);
      st1.position.set(-0.24, 0.45, -0.15); st1.rotation.z = -0.25; g.add(st1);
      var st2 = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), matChrome);
      st2.position.set(0.24, 0.45, -0.15); st2.rotation.z = 0.25; g.add(st2);
      scene3D.add(g);
    }
    addGuitarProp(11.6, -15.6, 0xd97706, 0x5c381d); // Yui's Giita
    addGuitarProp(10.5, -16.8, 0x7c2d12, 0x3b1f12); // Mio's Elizabass

    var ampTex = makeCanvasTex(128, 128, function (g, w, h) {
      g.fillStyle = "#1f2937"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#facc15"; g.fillRect(8, 10, w - 16, 22);
      g.fillStyle = "#111827";
      for (var k = 18; k < w - 18; k += 18) { g.beginPath(); g.arc(k, 21, 5, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = "#374151"; g.fillRect(10, 40, w - 20, h - 50);
      g.strokeStyle = "#4b5563"; g.lineWidth = 2;
      for (var gy = 46; gy < h - 12; gy += 8) { g.beginPath(); g.moveTo(10, gy); g.lineTo(w - 10, gy); g.stroke(); }
    });
    addMesh(new THREE.BoxGeometry(1.5, 1.35, 0.95), new THREE.MeshLambertMaterial({ map: ampTex }), 12.2, 0.68, -20.0);

    // 6) Green Chalkboard with HTT Chalk Lettering & Wooden Chalk Tray
    var bbTex = makeCanvasTex(320, 120, function (g, w, h) {
      g.fillStyle = "#1c4a35"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#7c4d25"; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = "rgba(255,255,255,0.90)"; g.font = "bold 22px sans-serif"; g.textAlign = "center";
      g.fillText("放課後ティータイム ♪", w / 2, 54);
      g.fillStyle = "#fef08a"; g.font = "15px sans-serif";
      g.fillText("桜が丘高校 軽音部 · 学園祭LIVE!", w / 2, 86);
    });
    addMesh(new THREE.BoxGeometry(7.2, 1.9, 0.16), new THREE.MeshBasicMaterial({ map: bbTex }), -8.2, 1.65, -29.8);
    addMesh(new THREE.BoxGeometry(7.3, 0.12, 0.34), matWoodWarm, -8.2, 0.68, -29.65);

    // ── ROOM 2: 演奏室杂物房 (Prep Room — Ton-chan Terrarium + Wardrobe + Costume Rack) ──
    // Wooden Terrarium Stand + Aqua Tank + Mossy Rock + Detailed Turtle Ton-chan + Gooseneck Lamp
    addMesh(new THREE.BoxGeometry(2.6, 0.62, 1.45), matWoodWarm, -36.5, 0.31, -13.6);
    addMesh(new THREE.BoxGeometry(2.35, 0.95, 1.25), matGlass, -36.5, 1.12, -13.6);
    addMesh(new THREE.BoxGeometry(2.22, 0.36, 1.12), new THREE.MeshLambertMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 }), -36.5, 0.82, -13.6);
    addMesh(new THREE.DodecahedronGeometry(0.32), new THREE.MeshLambertMaterial({ color: 0x78716c }), -37.1, 0.86, -13.7);
    // Cute Sculpted Ton-chan Turtle
    var tonShell = new THREE.MeshLambertMaterial({ color: 0x16a34a });
    var tonSkin = new THREE.MeshLambertMaterial({ color: 0x4ade80 });
    addMesh(new THREE.SphereGeometry(0.30, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), tonShell, -36.1, 0.95, -13.5);
    addMesh(new THREE.SphereGeometry(0.13, 10, 10), tonSkin, -35.75, 1.04, -13.5);
    addMesh(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 6), matChrome, -37.7, 1.15, -13.6);
    addMesh(new THREE.ConeGeometry(0.28, 0.34, 12), matBrass, -37.3, 1.78, -13.6, 0, 0, 0.5);
    // Sawako's Antique Wardrobe & Costume Rack
    var wardTex = makeCanvasTex(192, 192, function (g, w, h) {
      g.fillStyle = "#6c361c"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#451f0e"; g.lineWidth = 6; g.strokeRect(10, 12, 80, h - 24); g.strokeRect(102, 12, 80, h - 24);
      g.fillStyle = "#facc15"; g.beginPath(); g.arc(80, h / 2, 6, 0, Math.PI * 2); g.arc(112, h / 2, 6, 0, Math.PI * 2); g.fill();
    });
    addMesh(new THREE.BoxGeometry(5.6, 2.25, 1.85), new THREE.MeshLambertMaterial({ map: wardTex }), -28.5, 1.12, -27.9);
    // Hanging Cosplay Dresses on Chrome Rail
    addMesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 8), matChrome, -21.0, 1.65, -27.8, 0, 0, Math.PI / 2);
    addMesh(new THREE.ConeGeometry(0.45, 1.15, 10), new THREE.MeshLambertMaterial({ color: 0xf472b6 }), -22.0, 1.0, -27.8);
    addMesh(new THREE.ConeGeometry(0.45, 1.15, 10), new THREE.MeshLambertMaterial({ color: 0x38bdf8 }), -20.9, 1.0, -27.8);
    addMesh(new THREE.ConeGeometry(0.45, 1.15, 10), new THREE.MeshLambertMaterial({ color: 0xfacc15 }), -19.8, 1.0, -27.8);
    addMesh(new THREE.BoxGeometry(1.5, 1.25, 1.0), new THREE.MeshLambertMaterial({ map: ampTex }), -18.0, 0.62, -27.8);

    // ── ROOM 3: 演奏室外三楼走廊 (3F Corridor — Louvered Lockers + Potted Plants + Notice Board) ──
    var lockerTex = makeCanvasTex(256, 128, function (g, w, h) {
      g.fillStyle = "#2563eb"; g.fillRect(0, 0, w, h);
      for (var lx = 0; lx < w; lx += 42) {
        g.strokeStyle = "#1d4ed8"; g.lineWidth = 3; g.strokeRect(lx + 2, 4, 38, h - 8);
        g.fillStyle = "#1e3a8a";
        for (var sy = 16; sy < 36; sy += 5) g.fillRect(lx + 9, sy, 24, 2);
        g.fillStyle = "#e2e8f0"; g.fillRect(lx + 30, h / 2 - 6, 4, 14);
      }
    });
    addMesh(new THREE.BoxGeometry(7.8, 2.05, 1.45), new THREE.MeshLambertMaterial({ map: lockerTex }), 28.0, 1.02, -28.1);
    var noticeTex = makeCanvasTex(256, 96, function (g, w, h) {
      g.fillStyle = "#92400e"; g.fillRect(0, 0, w, h);
      g.fillStyle = "#d97706"; g.fillRect(8, 8, w - 16, h - 16);
      g.fillStyle = "#fef3c7"; g.fillRect(18, 16, 102, 64); g.fillRect(136, 16, 102, 64);
      g.fillStyle = "#b91c1c"; g.font = "bold 14px sans-serif"; g.textAlign = "center";
      g.fillText("軽音部員募集中", 69, 54);
      g.fillStyle = "#1d4ed8"; g.fillText("学園祭 LIVE!", 187, 54);
    });
    addMesh(new THREE.BoxGeometry(4.8, 1.55, 0.16), new THREE.MeshBasicMaterial({ map: noticeTex }), 19.8, 1.65, -29.8);
    // Potted Hallway Plants
    function addPottedPlant(x, z) {
      addMesh(new THREE.CylinderGeometry(0.42, 0.28, 0.65, 10), new THREE.MeshLambertMaterial({ color: 0xb45309 }), x, 0.33, z);
      addMesh(new THREE.SphereGeometry(0.58, 10, 8), new THREE.MeshLambertMaterial({ color: 0x16a34a }), x, 1.02, z);
      addMesh(new THREE.SphereGeometry(0.42, 8, 8), new THREE.MeshLambertMaterial({ color: 0x22c55e }), x + 0.25, 1.32, z - 0.15);
    }
    addPottedPlant(34.5, -27.8);
    addPottedPlant(18.0, -14.2);

    // ── ROOM 4: 社团配电室 (Electrical Room — Gauges, Conduit Pipes, Transformer Coils) ──
    var elecTex = makeCanvasTex(256, 192, function (g, w, h) {
      g.fillStyle = "#334155"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#64748b"; g.lineWidth = 5; g.strokeRect(8, 8, w - 16, h - 16);
      // 3 Analog Gauges
      for (var gi = 0; gi < 3; gi++) {
        var gx = 54 + gi * 74;
        g.fillStyle = "#f8fafc"; g.beginPath(); g.arc(gx, 54, 24, 0, Math.PI * 2); g.fill();
        g.strokeStyle = "#0f172a"; g.lineWidth = 2; g.stroke();
        g.strokeStyle = "#dc2626"; g.beginPath(); g.moveTo(gx, 54); g.lineTo(gx + 14, 40); g.stroke();
      }
      // Status LEDs + Hazard Band
      g.fillStyle = "#22c55e"; g.beginPath(); g.arc(54, 110, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#facc15"; g.beginPath(); g.arc(82, 110, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#ef4444"; g.beginPath(); g.arc(110, 110, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#facc15"; g.fillRect(14, 146, w - 28, 24);
      g.fillStyle = "#111827";
      for (var hx = 14; hx < w - 20; hx += 28) g.fillRect(hx, 146, 14, 24);
    });
    addMesh(new THREE.BoxGeometry(4.6, 2.15, 2.5), new THREE.MeshLambertMaterial({ map: elecTex }), -28.5, 1.08, -2.5);
    // Cylindrical Transformer Coils + Copper Rings + Conduit Pipes
    var matCopper = new THREE.MeshPhongMaterial({ color: 0xd97706, shininess: 90 });
    addMesh(new THREE.CylinderGeometry(0.55, 0.55, 1.6, 14), new THREE.MeshLambertMaterial({ color: 0x475569 }), -37.6, 0.8, -5.5);
    addMesh(new THREE.TorusGeometry(0.58, 0.08, 8, 16), matCopper, -37.6, 1.1, -5.5, Math.PI / 2);
    addMesh(new THREE.TorusGeometry(0.58, 0.08, 8, 16), matCopper, -37.6, 0.65, -5.5, Math.PI / 2);
    addMesh(new THREE.CylinderGeometry(0.10, 0.10, 9.0, 8), matChrome, -39.3, 2.1, -2.0, Math.PI / 2);
    addMesh(new THREE.SphereGeometry(0.24, 10, 10), new THREE.MeshBasicMaterial({ color: 0xf59e0b }), -28.5, 2.32, -2.5);

    // ── ROOM 5: 龟兔铜像楼梯厅 (Central Hall — Sculpted Bronze Tortoise & Hare Statue!) ──
    var matGranite = new THREE.MeshLambertMaterial({ color: 0x9ca3af });
    var matBronze = new THREE.MeshPhongMaterial({ color: 0xb45309, shininess: 90 });
    // Octagonal Tiered Pedestal
    addMesh(new THREE.CylinderGeometry(1.75, 1.95, 0.45, 8), matGranite, 0, 0.22, 0);
    addMesh(new THREE.CylinderGeometry(1.35, 1.50, 1.35, 8), matWoodDark, 0, 1.10, 0);
    addMesh(new THREE.CylinderGeometry(1.48, 1.38, 0.22, 8), matGranite, 0, 1.88, 0);
    // Bronze Tortoise (left side of pedestal)
    addMesh(new THREE.SphereGeometry(0.52, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), matBronze, -0.45, 2.02, 0.2);
    addMesh(new THREE.SphereGeometry(0.20, 10, 10), matBronze, -0.05, 2.22, 0.45);
    // Bronze Hare (right side of pedestal with upright long ears!)
    addMesh(new THREE.SphereGeometry(0.36, 12, 10), matBronze, 0.52, 2.32, -0.15);
    addMesh(new THREE.SphereGeometry(0.24, 10, 10), matBronze, 0.56, 2.75, -0.08);
    addMesh(new THREE.CylinderGeometry(0.05, 0.07, 0.48, 8), matBronze, 0.48, 3.12, -0.12, 0, 0, 0.14);
    addMesh(new THREE.CylinderGeometry(0.05, 0.07, 0.48, 8), matBronze, 0.64, 3.12, -0.12, 0, 0, -0.14);
    // Grand Wooden Staircase Balustrade Posts flanking north stair wings
    var balCoords = [[-10.5, -7.2], [-7.5, -7.2], [7.5, -7.2], [10.5, -7.2]];
    for (var bci = 0; bci < balCoords.length; bci++) {
      addMesh(new THREE.CylinderGeometry(0.16, 0.20, 1.35, 8), matWoodDark, balCoords[bci][0], 0.68, balCoords[bci][1]);
      addMesh(new THREE.SphereGeometry(0.22, 10, 10), matBrass, balCoords[bci][0], 1.44, balCoords[bci][1]);
    }
    addMesh(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 8), matBrass, -9.0, 1.25, -7.2, 0, 0, Math.PI / 2);
    addMesh(new THREE.CylinderGeometry(0.08, 0.08, 3.2, 8), matBrass,  9.0, 1.25, -7.2, 0, 0, Math.PI / 2);

    // ── ROOM 6: 樱高三年二班课室 (Classroom 3-2 — Podium, Chalkboard, 6 School Desk+Chair Sets) ──
    var clsTex = makeCanvasTex(320, 120, function (g, w, h) {
      g.fillStyle = "#1c4a35"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#7c4d25"; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
      g.fillStyle = "#ffffff"; g.font = "bold 22px sans-serif"; g.textAlign = "center";
      g.fillText("3年2組 · 桜が丘高校", w / 2, 52);
      g.fillStyle = "#fde047"; g.font = "15px sans-serif";
      g.fillText("日直：平沢唯 / 秋山澪", w / 2, 84);
    });
    addMesh(new THREE.BoxGeometry(0.18, 1.85, 7.6), new THREE.MeshBasicMaterial({ map: clsTex }), 39.75, 1.55, -1.0);
    // Teacher Podium with Textbook & Flower Vase
    addMesh(new THREE.BoxGeometry(2.2, 0.95, 4.4), matWoodWarm, 36.0, 0.48, -1.0);
    addMesh(new THREE.BoxGeometry(2.4, 0.12, 4.6), matWoodDark, 36.0, 1.0, -1.0);
    addMesh(new THREE.CylinderGeometry(0.14, 0.10, 0.36, 10), matPorcelain, 36.0, 1.24, -2.5);
    addMesh(new THREE.SphereGeometry(0.20, 8, 8), new THREE.MeshLambertMaterial({ color: 0xf472b6 }), 36.0, 1.50, -2.5);
    // 6 Japanese School Desk + Chair Sets
    var deskCoords = [[21, -6], [26.5, -6], [21, -1], [26.5, -1], [21, 4], [26.5, 4]];
    for (var dki = 0; dki < deskCoords.length; dki++) {
      var dxp = deskCoords[dki][0], dzp = deskCoords[dki][1];
      addMesh(new THREE.BoxGeometry(1.75, 0.10, 1.25), matWoodLight, dxp, 0.80, dzp);
      addMesh(new THREE.BoxGeometry(0.65, 0.05, 0.48), matPorcelain, dxp + 0.1, 0.87, dzp); // Open notebook
      addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), matChrome, dxp - 0.74, 0.39, dzp - 0.48);
      addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), matChrome, dxp + 0.74, 0.39, dzp - 0.48);
      addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), matChrome, dxp - 0.74, 0.39, dzp + 0.48);
      addMesh(new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6), matChrome, dxp + 0.74, 0.39, dzp + 0.48);
      addChair(dxp - 1.25, dzp, Math.PI / 2, matWoodWarm);
    }

    // ── ROOM 7: 樱高大讲堂舞台 (Auditorium — Pleated Velvet Curtains, PA Speakers, Mic, Spotlights) ──
    for (var cvz = 11.2; cvz <= 26.8; cvz += 1.2) {
      addMesh(new THREE.CylinderGeometry(0.45, 0.50, 2.7, 10), matCrimson, -39.4, 1.35, cvz);
    }
    var spkTex = makeCanvasTex(128, 192, function (g, w, h) {
      g.fillStyle = "#111827"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#475569"; g.lineWidth = 6; g.strokeRect(4, 4, w - 8, h - 8);
      g.fillStyle = "#334155"; g.beginPath(); g.arc(64, 58, 34, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0f172a"; g.beginPath(); g.arc(64, 58, 14, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#334155"; g.beginPath(); g.arc(64, 134, 42, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#0f172a"; g.beginPath(); g.arc(64, 134, 18, 0, Math.PI * 2); g.fill();
    });
    var spkMat = new THREE.MeshLambertMaterial({ map: spkTex });
    addMesh(new THREE.BoxGeometry(2.2, 2.45, 2.4), spkMat, -37.0, 1.22, 14.5);
    addMesh(new THREE.BoxGeometry(2.2, 2.45, 2.4), spkMat, -37.0, 1.22, 23.5);
    // Vocal Mic Stand & Glowing Stage Spotlights
    addMesh(new THREE.CylinderGeometry(0.32, 0.36, 0.06, 12), matEbony, -32.2, 0.04, 19.0);
    addMesh(new THREE.CylinderGeometry(0.04, 0.04, 1.65, 8), matChrome, -32.2, 0.86, 19.0);
    addMesh(new THREE.SphereGeometry(0.14, 10, 10), matChrome, -32.2, 1.72, 19.0);
    var spotGold = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.24 });
    var spotPink = new THREE.MeshBasicMaterial({ color: 0xf9a8d4, transparent: true, opacity: 0.20 });
    addMesh(new THREE.CircleGeometry(2.8, 20), spotGold, -32.2, 0.03, 19.0, -Math.PI / 2);
    addMesh(new THREE.CircleGeometry(2.2, 18), spotPink, -34.5, 0.03, 14.8, -Math.PI / 2);
    addMesh(new THREE.CircleGeometry(2.2, 18), spotPink, -34.5, 0.03, 23.2, -Math.PI / 2);
    // Auditorium Seating Rows (right half)
    for (var srz = 13.5; srz <= 24.5; srz += 3.6) {
      if (Math.abs(srz - 19.0) < 1.5) continue;
      addMesh(new THREE.BoxGeometry(1.1, 0.65, 2.8), matCrimson, -22.5, 0.34, srz);
      addMesh(new THREE.BoxGeometry(1.1, 0.65, 2.8), matCrimson, -19.2, 0.34, srz);
    }

    // ── ROOM 8: 樱高大操场 (Playground — Layered Sakura Trees + Tubular Soccer Goals + Benches) ──
    var matTrunk = new THREE.MeshLambertMaterial({ color: 0x5c3a21 });
    var matSak1 = new THREE.MeshLambertMaterial({ color: 0xf9a8d4 });
    var matSak2 = new THREE.MeshLambertMaterial({ color: 0xfbcfe8 });
    var matSak3 = new THREE.MeshLambertMaterial({ color: 0xf472b6 });
    function addSakuraTree(x, z, sc) {
      var s = sc || 1.0;
      var g = new THREE.Group();
      g.position.set(x, 0, z);
      var tr = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * s, 0.42 * s, 2.3 * s, 8), matTrunk);
      tr.position.y = 1.15 * s; g.add(tr);
      var puffs = [
        [0, 2.75, 0, 1.35, matSak1],
        [-0.85, 2.45, 0.45, 0.95, matSak2],
        [0.85, 2.50, -0.35, 1.00, matSak2],
        [0.15, 2.40, 0.85, 0.92, matSak3],
        [-0.35, 3.25, -0.35, 0.88, matSak2]
      ];
      for (var i = 0; i < puffs.length; i++) {
        var pf = puffs[i];
        var sm = new THREE.Mesh(new THREE.SphereGeometry(pf[3] * s, 10, 8), pf[4]);
        sm.position.set(pf[0] * s, pf[1] * s, pf[2] * s);
        g.add(sm);
      }
      // Scattered fallen sakura petals around tree base
      var petal = new THREE.Mesh(new THREE.CircleGeometry(1.5 * s, 12), new THREE.MeshBasicMaterial({ color: 0xfbcfe8, transparent: true, opacity: 0.34 }));
      petal.rotation.x = -Math.PI / 2; petal.position.y = 0.03; g.add(petal);
      scene3D.add(g);
    }
    var innerTrees = [[-11.8, 12.2], [11.8, 12.2], [-11.8, 25.8], [11.8, 25.8]];
    for (var ti = 0; ti < innerTrees.length; ti++) addSakuraTree(innerTrees[ti][0], innerTrees[ti][1], 1.0);
    // Outer Perimeter Sakura Trees so edge views look scenic!
    var outerTrees = [
      [-45, -34], [-22, -35], [0, -35], [22, -35], [45, -34],
      [-45, -10], [-45, 12], [-45, 33], [45, -10], [45, 12], [45, 33],
      [-22, 34], [0, 34], [22, 34]
    ];
    for (var oti = 0; oti < outerTrees.length; oti++) addSakuraTree(outerTrees[oti][0], outerTrees[oti][1], 1.2);

    // Tubular White Soccer Goals (Not solid blocks!)
    function addSoccerGoal(gx) {
      var g = new THREE.Group();
      g.position.set(gx, 0, 19.0);
      var p1 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.0, 8), matPorcelain); p1.position.set(0, 1.0, -2.1); g.add(p1);
      var p2 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.0, 8), matPorcelain); p2.position.set(0, 1.0,  2.1); g.add(p2);
      var bar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 4.3, 8), matPorcelain); bar.rotation.x = Math.PI / 2; bar.position.set(0, 2.0, 0); g.add(bar);
      var net = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.0), new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.25, side: THREE.DoubleSide }));
      net.rotation.y = Math.PI / 2; net.position.set(gx < 0 ? -0.45 : 0.45, 1.0, 0); g.add(net);
      scene3D.add(g);
    }
    addSoccerGoal(-10.2);
    addSoccerGoal( 10.2);

    // ── ROOM 9: 学生食堂小卖部 (Cafeteria — Striped Awning Bakery Counter + Round Café Tables) ──
    var awningTex = makeCanvasTex(128, 64, function (g, w, h) {
      for (var ax = 0; ax < w; ax += 16) {
        g.fillStyle = ((ax / 16) % 2 === 0) ? "#dc2626" : "#fff7ed";
        g.fillRect(ax, 0, 16, h);
      }
    });
    addMesh(new THREE.BoxGeometry(5.2, 1.05, 1.65), matWoodWarm, 36.1, 0.52, 12.1);
    addMesh(new THREE.BoxGeometry(4.6, 0.55, 1.15), matGlass, 36.1, 1.32, 12.1);
    // Golden Yakisoba Bread Rolls inside Display Case!
    var matBread = new THREE.MeshLambertMaterial({ color: 0xd97706 });
    var matNoodle = new THREE.MeshLambertMaterial({ color: 0x78350f });
    for (var bri = 0; bri < 4; bri++) {
      addMesh(new THREE.CylinderGeometry(0.18, 0.18, 0.55, 10), matBread, 34.6 + bri * 1.0, 1.18, 12.1, 0, 0, Math.PI / 2);
      addMesh(new THREE.CylinderGeometry(0.10, 0.10, 0.50, 8), matNoodle, 34.6 + bri * 1.0, 1.30, 12.1, 0, 0, Math.PI / 2);
    }
    // Sloped Striped Bakery Awning
    addMesh(new THREE.BoxGeometry(5.5, 0.14, 1.9), new THREE.MeshLambertMaterial({ map: awningTex }), 36.1, 2.25, 12.4, 0.35);
    // Round Wooden Café Dining Tables & Stools
    function addCafeTable(cx, cz) {
      addMesh(new THREE.CylinderGeometry(0.22, 0.45, 0.92, 12), matWoodDark, cx, 0.46, cz);
      addMesh(new THREE.CylinderGeometry(1.75, 1.75, 0.14, 20), matWoodLight, cx, 0.96, cz);
      var sAngles = [0.4, 2.0, 3.6, 5.2];
      for (var si = 0; si < sAngles.length; si++) {
        var sx = cx + Math.cos(sAngles[si]) * 2.15;
        var sz = cz + Math.sin(sAngles[si]) * 2.15;
        addMesh(new THREE.CylinderGeometry(0.08, 0.14, 0.52, 8), matChrome, sx, 0.26, sz);
        addMesh(new THREE.CylinderGeometry(0.36, 0.34, 0.10, 12), new THREE.MeshLambertMaterial({ color: 0xf59e0b }), sx, 0.56, sz);
      }
    }
    addCafeTable(24.5, 17.5);
    addCafeTable(32.5, 22.5);

    // ── D. Golden 3D Navigation Arrow, Vents & Task Beacons ──
    var arrowGeo = new THREE.ConeGeometry(0.40, 1.12, 8);
    arrowGeo.rotateX(Math.PI / 2);
    navArrowMesh = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({ color: 0xfde047 }));
    navArrowMesh.visible = false;
    scene3D.add(navArrowMesh);

    var ventTex = makeCanvasTex(64, 64, function (g, w, h) {
      g.fillStyle = "#334155"; g.fillRect(0, 0, w, h);
      g.strokeStyle = "#64748b"; g.lineWidth = 4; g.strokeRect(3, 3, w - 6, h - 6);
      g.fillStyle = "#0f172a";
      for (var vy = 12; vy < h - 10; vy += 10) g.fillRect(10, vy, w - 20, 5);
    });
    var ventMat = new THREE.MeshLambertMaterial({ map: ventTex });
    for (var vi = 0; vi < VENTS.length; vi++) {
      var vt = VENTS[vi];
      addMesh(new THREE.BoxGeometry(1.5, 0.12, 1.5), ventMat, vt.x, 0.07, vt.z);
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
  }

  function getOrCreatePlayerMesh(p) {
    if (playerMeshes[p.id]) return playerMeshes[p.id];
    var texSet = spriteTextures[p.charKey] || spriteTextures.yui;
    var mat = new THREE.SpriteMaterial({ map: texSet.idle, transparent: true });
    var spr = new THREE.Sprite(mat);
    spr.scale.set(2.35, 2.95, 1);
    scene3D.add(spr);

    var shGeo = new THREE.CircleGeometry(0.76, 16);
    var shMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34 });
    var shadow = new THREE.Mesh(shGeo, shMat);
    shadow.rotation.x = -Math.PI / 2;
    scene3D.add(shadow);

    var lcv = document.createElement("canvas");
    lcv.width = 256; lcv.height = 80;
    var lctx = lcv.getContext("2d");
    var ltex = new THREE.CanvasTexture(lcv);
    var lspr = new THREE.Sprite(new THREE.SpriteMaterial({ map: ltex, transparent: true }));
    lspr.scale.set(4.3, 1.35, 1);
    scene3D.add(lspr);

    var entry = { sprite: spr, shadow: shadow, lcv: lcv, lctx: lctx, ltex: ltex, lspr: lspr, lastTag: "" };
    playerMeshes[p.id] = entry;
    return entry;
  }

  function renderFrame3D() {
    var me = state.players[state.myId];
    if (!me) return;

    // Smooth Isometric Camera Follow with Gentle Edge Clamping (Never clips or shows empty half-screen!)
    var focusX = Math.max(-35.5, Math.min(35.5, me.x));
    var focusZ = Math.max(-25.5, Math.min(23.5, me.z));
    var targetX = focusX + 20.0, targetY = 24.0, targetZ = focusZ + 20.0;
    if (camera3D.position.y === 0) {
      camera3D.position.set(targetX, targetY, targetZ);
    } else {
      camera3D.position.x += (targetX - camera3D.position.x) * 0.18;
      camera3D.position.y = targetY;
      camera3D.position.z += (targetZ - camera3D.position.z) * 0.18;
    }
    camera3D.lookAt(camera3D.position.x - 20.0, 0.5, camera3D.position.z - 20.0);

    var lightsOut = (state.sabotage.type === "lights" && me.alive && (ROLES[me.role] || ROLES.crew_member).faction !== "bad");
    ambientLight.intensity = lightsOut ? 0.18 : 0.56;
    if (hemiLight) hemiLight.intensity = lightsOut ? 0.12 : 0.45;
    dirLight.intensity = lightsOut ? 0.12 : 0.72;

    var doorsLocked = state.sabotage.doorUntil > Date.now();
    for (var dmi = 0; dmi < lockedDoorMeshes.length; dmi++) {
      lockedDoorMeshes[dmi].visible = doorsLocked;
    }

    var pulse = 0.85 + Math.sin(Date.now() * 0.007) * 0.18;
    for (var bi = 0; bi < taskBeacons.length; bi++) {
      var bc = taskBeacons[bi];
      var myT = null;
      for (var ti = 0; ti < state.myTasks.length; ti++) {
        if (state.myTasks[ti].id === bc.id) myT = state.myTasks[ti];
      }
      bc.mesh.visible = !!(myT && !myT.done) || (bc.id === "power" && state.sabotage.type === "lights") || (bc.id === "lyrics" && state.sabotage.type === "meltdown");
      bc.mesh.scale.set(pulse, pulse, 1);
    }

    if (navArrowMesh) {
      var navGoal = getNearestObjective(me);
      if (navGoal && distSq(me.x, me.z, navGoal.x, navGoal.z) > 5.0) {
        var ang = Math.atan2(navGoal.x - me.x, navGoal.z - me.z);
        navArrowMesh.visible = true;
        navArrowMesh.position.set(me.x + Math.sin(ang) * 2.1, 0.58 + Math.sin(Date.now() * 0.008) * 0.12, me.z + Math.cos(ang) * 2.1);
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
      var visible = (pid === state.myId) || canSeePoint(me, p.x, p.z);
      if (!p.alive && me.alive && state.phase === "playing") visible = false;

      pm.sprite.visible = visible;
      pm.shadow.visible = visible && p.alive;
      pm.lspr.visible = visible;
      if (!visible) continue;

      var visChar = p.cosplayed ? "tonchan" : (p.disguise || p.charKey);
      var tset = spriteTextures[visChar] || spriteTextures.yui;
      var moving = Math.abs(p.vx) + Math.abs(p.vz) > 0.05;
      var frame = Math.floor(Date.now() / 135) % 4;
      if (visChar === "tonchan" || !moving) {
        pm.sprite.material.map = tset.idle;
      } else {
        pm.sprite.material.map = (p.dir < 0 ? tset.walkL : tset.walkR)[frame] || tset.idle;
      }
      pm.sprite.material.opacity = p.alive ? 1.0 : 0.45;
      var bob = moving ? Math.abs(Math.sin(Date.now() * 0.016)) * 0.14 : 0;
      pm.sprite.position.set(p.x, 1.45 + bob, p.z);
      pm.shadow.position.set(p.x, 0.04, p.z);
      pm.lspr.position.set(p.x, 3.15 + bob, p.z);

      var bubbleActive = (p.bubble && p.bubbleUntil > Date.now()) ? p.bubble : "";
      var cMeta = null;
      for (var cmi = 0; cmi < CHAR_CATALOG.length; cmi++) {
        if (CHAR_CATALOG[cmi].key === (p.disguise || p.charKey)) { cMeta = CHAR_CATALOG[cmi]; break; }
      }
      var dispName = p.disguise
        ? (cMeta ? (cMeta.en + " (" + cMeta.name + ")") : "神秘部员")
        : (cMeta ? (cMeta.en + " (" + cMeta.name + ")") : p.name);
      var tagKey = dispName + "|" + (pid === state.myId ? "YOU" : "") + "|" + bubbleActive + "|" + p.alive;
      if (pm.lastTag !== tagKey) {
        pm.lastTag = tagKey;
        var g = pm.lctx;
        g.clearRect(0, 0, 256, 80);
        if (bubbleActive) {
          g.fillStyle = "rgba(255,255,255,0.95)";
          g.fillRect(10, 2, 236, 26);
          g.fillStyle = "#111827";
          g.font = "bold 14px sans-serif";
          g.textAlign = "center";
          g.fillText(bubbleActive.substring(0, 14), 128, 20);
        }
        g.font = "bold 16px sans-serif";
        g.textAlign = "center";
        g.fillStyle = "rgba(0,0,0,0.85)";
        g.fillText(dispName, 129, 52);
        g.fillStyle = "#ffffff";
        g.fillText(dispName, 128, 51);
        if (pid === state.myId) {
          g.font = "bold 14px sans-serif";
          g.fillStyle = "rgba(0,0,0,0.85)";
          g.fillText("[You]", 129, 71);
          g.fillStyle = "#fde047";
          g.fillText("[You]", 128, 70);
        }
        pm.ltex.needsUpdate = true;
      }
    }
    for (var oldId in playerMeshes) {
      if (!activeIds[oldId]) {
        scene3D.remove(playerMeshes[oldId].sprite);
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
        var bset = spriteTextures[bd.charKey] || spriteTextures.yui;
        var bspr = new THREE.Sprite(new THREE.SpriteMaterial({ map: bset.idle, color: 0xff8888 }));
        bspr.scale.set(2.3, 1.35, 1);
        scene3D.add(bspr);
        bodyMeshes[bd.id] = bspr;
      }
      bodyMeshes[bd.id].position.set(bd.x, 0.55, bd.z);
      bodyMeshes[bd.id].visible = canSeePoint(me, bd.x, bd.z);
    }
    for (var ob in bodyMeshes) {
      if (!seenBodies[ob]) {
        scene3D.remove(bodyMeshes[ob]);
        delete bodyMeshes[ob];
      }
    }

    renderer3D.render(scene3D, camera3D);
  }

  function getNearestObjective(me) {
    if (state.phase !== "playing" || !me) return null;
    if (state.sabotage.type === "lights") return ELEC_FIX_POS;
    if (state.sabotage.type === "meltdown") return AMP_FIX_POS;
    var bestD = 1e9, navGoal = null;
    for (var nti = 0; nti < state.myTasks.length; nti++) {
      var ntObj = state.myTasks[nti];
      if (ntObj.done) continue;
      var nd = distSq(me.x, me.z, ntObj.x, ntObj.z);
      if (nd < bestD) { bestD = nd; navGoal = ntObj; }
    }
    return navGoal;
  }

  // Upgraded Legacy iOS 6-9 2D Top-Down Canvas Renderer (Crisp rooms, props, nav arrow!)
  function renderFrame2D() {
    if (!ctx2D || !canvas2D) return;
    var w = canvas2D.width, h = canvas2D.height;
    var me = state.players[state.myId];
    ctx2D.fillStyle = "#36583b";
    ctx2D.fillRect(0, 0, w, h);
    if (!me) return;
    var zoomFactor = state.settings.zoomMode === "near" ? 22 : (state.settings.zoomMode === "wide" ? 34 : 27);
    var scale = Math.min(w, h) / zoomFactor;
    var focusX = Math.max(-35.5, Math.min(35.5, me.x));
    var focusZ = Math.max(-25.5, Math.min(23.5, me.z));
    ctx2D.save();
    ctx2D.translate(w / 2 - focusX * scale, h / 2 - focusZ * scale);

    // Rooms + distinct floor details
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      var rx = r.x1 * scale, rz = r.z1 * scale, rw = (r.x2 - r.x1) * scale, rh = (r.z2 - r.z1) * scale;
      ctx2D.fillStyle = "#" + ("000000" + r.floor.toString(16)).slice(-6);
      ctx2D.fillRect(rx, rz, rw, rh);
      if (r.style === "playground") {
        ctx2D.strokeStyle = "#bc5b45"; ctx2D.lineWidth = scale * 1.8;
        ctx2D.strokeRect(rx + scale * 1.4, rz + scale * 1.4, rw - scale * 2.8, rh - scale * 2.8);
        ctx2D.strokeStyle = "rgba(255,255,255,0.65)"; ctx2D.lineWidth = 1.5;
        ctx2D.beginPath(); ctx2D.arc(r.labelX * scale, r.labelZ * scale, scale * 2.2, 0, Math.PI * 2); ctx2D.stroke();
      } else if (r.style === "hall") {
        ctx2D.fillStyle = "#881b28";
        ctx2D.fillRect((r.labelX - 2.2) * scale, rz, 4.4 * scale, rh);
        ctx2D.fillRect(rx, (r.labelZ - 1.8) * scale, rw, 3.6 * scale);
      } else if (r.style === "stage") {
        ctx2D.fillStyle = "#915d36";
        ctx2D.fillRect(rx, rz, rw * 0.45, rh);
        ctx2D.fillStyle = "#facc15";
        ctx2D.fillRect(rx + rw * 0.45, rz, 3, rh);
      }
      ctx2D.fillStyle = "rgba(255,255,255,0.42)";
      ctx2D.font = "bold 12px sans-serif";
      ctx2D.textAlign = "center";
      ctx2D.fillText(r.name, r.labelX * scale, r.labelZ * scale);
    }
    for (var pi = 0; pi < PASSAGES.length; pi++) {
      var ps = PASSAGES[pi];
      ctx2D.fillStyle = "#8a6d4f";
      ctx2D.fillRect(ps.x1 * scale, ps.z1 * scale, (ps.x2 - ps.x1) * scale, (ps.z2 - ps.z1) * scale);
    }
    // Walls & Props
    for (var wi = 0; wi < WALLS.length; wi++) {
      var wl = WALLS[wi];
      ctx2D.fillStyle = wl.renderWall ? "#dfd5c3" : "#" + ("000000" + wl.color.toString(16)).slice(-6);
      ctx2D.fillRect(wl.x1 * scale, wl.z1 * scale, (wl.x2 - wl.x1) * scale, (wl.z2 - wl.z1) * scale);
    }
    // Decorative round icons in 2D (Tea Table cloth, Sakura canopies, Statue)
    ctx2D.fillStyle = "#fff8eb"; ctx2D.fillRect(-3.0 * scale, -22.0 * scale, 6.0 * scale, 2.6 * scale);
    ctx2D.fillStyle = "#b45309"; ctx2D.beginPath(); ctx2D.arc(0, 0, 1.5 * scale, 0, Math.PI * 2); ctx2D.fill();
    var t2d = [[-11.8, 12.2], [11.8, 12.2], [-11.8, 25.8], [11.8, 25.8]];
    ctx2D.fillStyle = "rgba(249,168,212,0.85)";
    for (var t2i = 0; t2i < t2d.length; t2i++) {
      ctx2D.beginPath(); ctx2D.arc(t2d[t2i][0] * scale, t2d[t2i][1] * scale, 1.8 * scale, 0, Math.PI * 2); ctx2D.fill();
    }
    // Active Task Beacons
    for (var ti = 0; ti < state.myTasks.length; ti++) {
      var tk = state.myTasks[ti];
      if (!tk.done) {
        ctx2D.strokeStyle = "#facc15"; ctx2D.lineWidth = 3;
        ctx2D.beginPath(); ctx2D.arc(tk.x * scale, tk.z * scale, 0.9 * scale, 0, Math.PI * 2); ctx2D.stroke();
      }
    }
    // Golden Nav Arrow in 2D
    var navG = getNearestObjective(me);
    if (navG && distSq(me.x, me.z, navG.x, navG.z) > 5.0) {
      var a2 = Math.atan2(navG.z - me.z, navG.x - me.x);
      var ax = (me.x + Math.cos(a2) * 1.9) * scale;
      var az = (me.z + Math.sin(a2) * 1.9) * scale;
      ctx2D.fillStyle = state.sabotage.type ? "#ef4444" : "#fde047";
      ctx2D.beginPath(); ctx2D.arc(ax, az, 0.36 * scale, 0, Math.PI * 2); ctx2D.fill();
    }
    // Bodies & Players
    for (var bi = 0; bi < state.bodies.length; bi++) {
      var bd = state.bodies[bi];
      if (!canSeePoint(me, bd.x, bd.z)) continue;
      ctx2D.fillStyle = "#ef4444";
      ctx2D.beginPath(); ctx2D.arc(bd.x * scale, bd.z * scale, 0.72 * scale, 0, Math.PI * 2); ctx2D.fill();
      ctx2D.fillStyle = "#fff"; ctx2D.fillText("💫" + bd.name, bd.x * scale, (bd.z - 0.9) * scale);
    }
    for (var pid in state.players) {
      var p = state.players[pid];
      if (pid !== state.myId && !canSeePoint(me, p.x, p.z)) continue;
      if (!p.alive && me.alive && state.phase === "playing") continue;
      ctx2D.fillStyle = pid === state.myId ? "#facc15" : "#38bdf8";
      ctx2D.beginPath(); ctx2D.arc(p.x * scale, p.z * scale, 0.75 * scale, 0, Math.PI * 2); ctx2D.fill();
      ctx2D.strokeStyle = "#ffffff"; ctx2D.lineWidth = 2; ctx2D.stroke();
      ctx2D.fillStyle = "#fff";
      ctx2D.font = "bold 11px sans-serif";
      ctx2D.fillText(p.name, p.x * scale, (p.z - 1.0) * scale);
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
      g.fillStyle = "rgba(148,163,184,0.36)";
      g.fillRect((r.x1 + ox) * sx, (r.z1 + oz) * sz, (r.x2 - r.x1) * sx, (r.z2 - r.z1) * sz);
    }
    for (var ti = 0; ti < state.myTasks.length; ti++) {
      var t = state.myTasks[ti];
      if (!t.done) {
        g.fillStyle = "#facc15";
        g.beginPath(); g.arc((t.x + ox) * sx, (t.z + oz) * sz, 2.8, 0, Math.PI * 2); g.fill();
      }
    }
    var me = state.players[state.myId];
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
      if (state.morphTimer > 0) {
        state.morphTimer = Math.max(0, state.morphTimer - dt);
        if (state.morphTimer <= 0) me.disguise = "";
      }
      if (isHost() && state.sabotage.type === "meltdown") {
        state.sabotage.timer -= dt;
        if (state.sabotage.timer <= 0) {
          state.sabotage.type = "";
          declareWinner("bad", "💥 礼堂音响暴走引爆！", "未能在 45 秒内校准暴走音响，捣蛋鬼阵营直接获胜！");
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
          disguise: me.disguise || ""
        });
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
    if (use2DFallback) renderFrame2D();
    else renderFrame3D();
  }

  // ── 10. HUD, Collapsible Panels & Action Proximity ─────────────────────────
  function findNearestTask(me) {
    if (state.sabotage.type === "lights" && distSq(me.x, me.z, ELEC_FIX_POS.x, ELEC_FIX_POS.z) < 9.5) {
      return { id: "fix_lights", name: "紧急合闸恢复供电", kind: "fix_lights", icon: "⚡", isSabFix: true };
    }
    if (state.sabotage.type === "meltdown" && distSq(me.x, me.z, AMP_FIX_POS.x, AMP_FIX_POS.z) < 9.5) {
      return { id: "fix_amp", name: "紧急关闭暴走音响", kind: "fix_amp", icon: "🚨", isSabFix: true };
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

    document.getElementById("hud-room").textContent = "#" + state.roomNum + " · " + (state.wsConnected ? (state.pingMs + "ms") : "本地AI");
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
      sabBanner.textContent = "🚨 音响暴走 " + Math.ceil(state.sabotage.timer) + "s！快去【大讲堂舞台】关闭！";
    } else if (state.sabotage.doorUntil > Date.now()) {
      sabBanner.style.display = "block";
      sabBanner.textContent = "🚪 大门已反锁 (" + Math.ceil((state.sabotage.doorUntil - Date.now()) / 1000) + "s)";
    } else {
      sabBanner.style.display = "none";
    }

    var nearTask = findNearestTask(me);
    var nearBody = me.alive ? findNearestBody(me) : null;
    var nearBell = me.alive && !state.sabotage.type && state.emergencyLeft > 0 && distSq(me.x, me.z, BELL_POS.x, BELL_POS.z) < 13.0;
    var nearVent = (me.alive && rInfo.faction === "bad") ? findNearestVent(me) : -1;

    var guideEl = document.getElementById("hud-guide-tip");
    if (guideEl) {
      if (state.phase !== "playing" || !state.settings.showGuide) {
        guideEl.style.display = "none";
      } else {
        guideEl.style.display = "block";
        if (state.sabotage.type === "lights") {
          guideEl.textContent = "⚡ 全校断电！跟红色箭头去【社团配电室】点【互动】合闸";
        } else if (state.sabotage.type === "meltdown") {
          guideEl.textContent = "🚨 音响暴走！冲向【大讲堂舞台】点【互动】关闭";
        } else if (nearBody) {
          guideEl.textContent = "⚠️ 发现倒地部员！立即点右下角【报告】召开茶会！";
        } else if (nearTask) {
          guideEl.textContent = "✨ 已到达【" + nearTask.name + "】！点右下角【互动 / 任务】开始操作";
        } else if (rInfo.faction === "bad") {
          guideEl.textContent = "😈 捣蛋鬼：趁落单偷袭、钻柜子转移，或点【破坏】制造混乱";
        } else {
          var nextT = getNearestObjective(me);
          if (nextT && nextT.room) {
            guideEl.textContent = "🎯 跟金色箭头去【" + nextT.room + "】做「" + nextT.name + "」";
          } else {
            guideEl.textContent = "✅ 个人任务全满！去巡逻揪出捣蛋鬼，或回演奏室按警铃开会";
          }
        }
      }
    }

    setBtnState("btn-use", !!(nearTask || nearVent >= 0 || state.ventIdx >= 0), state.ventIdx >= 0 ? "钻往下一柜\n(VENT)" : (nearVent >= 0 && !nearTask ? "钻器材柜\n(VENT)" : "互动 / 任务\n(USE)"));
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
    document.getElementById("modal-overlay").style.display = "flex";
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
        sendOrRunAction({ sub: "fix_sabotage" });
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
    var box = openModalBase("sabotage", "😈 发动校园捣蛋破坏", "关闭 ✕");
    box.innerHTML =
      '<div style="display:-webkit-flex;display:flex;-webkit-flex-direction:column;flex-direction:column">' +
      '<button class="big-gold-btn" style="background:#ef4444;color:#fff;margin-bottom:8px" id="sab-1">💡 全校拉闸断电（好人视野缩减至 1/3）</button>' +
      '<button class="big-gold-btn" style="background:#d97706;color:#fff;margin-bottom:8px" id="sab-2">🚪 反锁音乐室与走廊大门（封锁 15 秒）</button>' +
      '<button class="big-gold-btn" style="background:#9333ea;color:#fff" id="sab-3">🚨 礼堂音响暴走（45秒未去舞台拆解则坏人直接赢！）</button>' +
      '</div>';
    document.getElementById("sab-1").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "lights" }); };
    document.getElementById("sab-2").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "doors" }); };
    document.getElementById("sab-3").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "meltdown" }); };
  }

  function openCampusMapModal() {
    var box = openModalBase("map", "🗺️ 樱丘女子高校 9 区全图 & 任务导航", "关闭 ✕");
    box.innerHTML = '<canvas id="full-map-cv" width="440" height="260" style="width:100%;max-width:440px;background:#0f172a;border-radius:10px;display:block;margin:0 auto"></canvas>';
    var cv = document.getElementById("full-map-cv");
    var g = cv.getContext("2d");
    var sx = 440 / 88, sz = 260 / 66, ox = 44, oz = 33;
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      g.fillStyle = "#1e293b";
      g.fillRect((r.x1 + ox) * sx, (r.z1 + oz) * sz, (r.x2 - r.x1) * sx, (r.z2 - r.z1) * sz);
      g.strokeStyle = "#64748b";
      g.strokeRect((r.x1 + ox) * sx, (r.z1 + oz) * sz, (r.x2 - r.x1) * sx, (r.z2 - r.z1) * sz);
      g.fillStyle = "#e2e8f0"; g.font = "bold 11px sans-serif"; g.textAlign = "center";
      g.fillText(r.name, (r.labelX + ox) * sx, (r.labelZ + oz) * sz);
    }
    for (var ti = 0; ti < state.myTasks.length; ti++) {
      var t = state.myTasks[ti];
      if (!t.done) {
        g.fillStyle = "#facc15";
        g.beginPath(); g.arc((t.x + ox) * sx, (t.z + oz) * sz, 5, 0, Math.PI * 2); g.fill();
      }
    }
    var me = state.players[state.myId];
    if (me) {
      g.fillStyle = "#22c55e";
      g.beginPath(); g.arc((me.x + ox) * sx, (me.z + oz) * sz, 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#fff"; g.fillText("我", (me.x + ox) * sx, (me.z + oz) * sz - 8);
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
    box.innerHTML =
      '<div style="text-align:center;padding:6px">' +
      '<div style="font-size:19px;font-weight:900;color:' + r.color + ';margin-bottom:6px">' + r.badge + '</div>' +
      '<p style="font-size:12.5px;line-height:1.5;color:#e2e8f0;margin:4px 0">' + r.desc + '</p>' +
      (teammates.length ? '<p style="color:#fca5a5;font-size:11.5px;margin-top:5px">同伙名单：' + teammates.join("、") + '</p>' : '') +
      '<button class="big-gold-btn" style="margin-top:10px;padding:8px 20px" onclick="HTT_GD.onCloseModal()">🎸 明白，开始行动！</button></div>';
  }

  // ── 13. Public UI Action Handlers (HTT_GD) ─────────────────────────────────
  window.HTT_GD = {
    onUse: function () {
      var me = state.players[state.myId];
      if (!me || state.phase !== "playing") return;
      var t = findNearestTask(me);
      if (t) { openTaskMiniGame(t); return; }
      if ((ROLES[me.role] || ROLES.crew_member).faction === "bad" && me.alive) {
        if (state.ventIdx >= 0) {
          state.ventIdx = (state.ventIdx + 1) % VENTS.length;
          me.x = VENTS[state.ventIdx].x; me.z = VENTS[state.ventIdx].z;
          showToast("🕳️ 暗道转移至：" + VENTS[state.ventIdx].name + "（推摇杆钻出）");
        } else {
          var vi = findNearestVent(me);
          if (vi >= 0) {
            state.ventIdx = vi;
            me.x = VENTS[vi].x; me.z = VENTS[vi].z;
            showToast("🕳️ 已钻入柜中暗道！再点【互动】切换出口，推摇杆钻出");
          }
        }
      }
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
      addChatLog(state.myName, msg);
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
    onExitApp: function () { closeModal(); exitToHostApp(); }
  };

  function renderMeetingOverlay() {
    var m = state.meeting;
    if (!m) return;
    document.getElementById("meeting-overlay").style.display = "flex";
    document.getElementById("meet-sub").textContent = "🔔 发起人：" + m.caller + " — " + m.reason;
    document.getElementById("meet-result").textContent = m.resultText || "";

    var me = state.players[state.myId];
    var myVote = m.votes[state.myId];
    var grid = document.getElementById("meet-seats");
    var html = "";
    for (var pid in state.players) {
      var p = state.players[pid];
      var voted = !!m.votes[pid];
      var canClick = me && me.alive && p.alive && !myVote && !m.tallied;
      html += '<div class="vote-card' + (p.alive ? "" : " dead") + '">' +
        '<div><b>' + p.name + (pid === state.myId ? " (我)" : "") + '</b> ' +
        (p.alive ? (voted ? '<span style="color:#4ade80;font-size:10.5px">✔已投</span>' : '<span style="color:#94a3b8;font-size:10.5px">思考中</span>') : '<span style="color:#ef4444;font-size:10.5px">💫已出局</span>') +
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
    var cGrid = document.getElementById("char-picker");
    var selCharObj = CHAR_CATALOG[0];
    if (cGrid) {
      var ch = "";
      for (var i = 0; i < CHAR_CATALOG.length; i++) {
        var c = CHAR_CATALOG[i];
        var sel = (state.myChar === c.key);
        if (sel) selCharObj = c;
        ch += '<button class="char-chip' + (sel ? " sel" : "") + '" onclick="HTT_GD.onSelectChar(\'' + c.key + '\')">' + c.en + '(' + c.name + ')</button>';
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
      st.textContent = (state.wsConnected ? ("🟢 新加坡节点 " + state.pingMs + "ms · 房#" + state.roomNum) : "⚪ 本地AI可秒开 / 点【连联机房】跨端同玩") +
        " | 真人: " + list.join("、");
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
      if (state.ventIdx >= 0 && d > 18) {
        state.ventIdx = -1;
        showToast("💨 已从暗道钻出！");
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
    ensureMyPlayer();
    initRenderer();
    initControls();
    applyHudLayoutSettings();
    updateLobbyUI();
    if (params.autoconnect === "1") connectWs();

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
