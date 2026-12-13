/* ============================================================================
 * 放课后茶会伴侣 · 樱丘大推理 (HTT Sakuragaoka Deduction — Goose Goose Duck Edition)
 * 2.5D Three.js Low-Poly Isometric + 2D Canvas Legacy Fallback (iOS 6-9 Compatible)
 * Singapore VPS WebSocket Multiplayer (convoy_GD_<room>) + Smart AI Bots Fill
 * ============================================================================ */
(function () {
  "use strict";

  // ── 1. Character & Role Definitions ────────────────────────────────────────
  var CHAR_CATALOG = [
    { key: "yui",    id: 1, name: "平泽唯",   en: "Yui",     color: "#f97316", hair: "#7c3f23" },
    { key: "mio",    id: 2, name: "秋山澪",   en: "Mio",     color: "#38bdf8", hair: "#1e293b" },
    { key: "ritsu",  id: 3, name: "田井中律", en: "Ritsu",   color: "#facc15", hair: "#925228" },
    { key: "mugi",   id: 4, name: "琴吹紬",   en: "Tsumugi", color: "#f472b6", hair: "#fde047" },
    { key: "azusa",  id: 5, name: "中野梓",   en: "Azusa",   color: "#a855f7", hair: "#1e1b4b" },
    { key: "ui",     id: 6, name: "平泽忧",   en: "Ui",      color: "#fb923c", hair: "#854d27" },
    { key: "sawako", id: 7, name: "山中佐和子", en: "Sawako", color: "#ef4444", hair: "#5c341e" },
    { key: "nodoka", id: 8, name: "真锅和",   en: "Nodoka",  color: "#22c55e", hair: "#3f1d2b" }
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
      desc: "自带一层【红茶护盾】，可免疫本局第一次被偷袭（消耗护盾并弹开凶手），且完成任务进度加成。"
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
      id: "dodo_ui", faction: "neutral", badge: "🦤 呆呆鸟·小忧 (中立独赢)", color: "#facc15",
      desc: "无法攻击他人；但只要在茶会投票中【被大家投票淘汰出局】，你将直接独自赢得整局胜利！"
    },
    pelican_cosplay: {
      id: "pelican_cosplay", faction: "neutral", badge: "🐢 玩偶换装师 (中立鹈鹕)", color: "#c084fc",
      desc: "可给身边角色套上笨重的【吨酱巨型玩偶服】；当场上所有其他幸存者都被套上玩偶服时，你立刻独自获胜！"
    }
  };

  // ── 2. 9-Room Sakuragaoka High School Campus Map (80m x 58m) ───────────────
  var ROOMS = [
    { id: "prep",      name: "器材准备室",   x1: -40, z1: -30, x2: -16, z2: -12, floor: 0x8b6543, labelX: -28, labelZ: -21 },
    { id: "music",     name: "轻音部音乐室", x1: -14, z1: -30, x2:  14, z2: -12, floor: 0x9c6f44, labelX:   0, labelZ: -21 },
    { id: "rooftop",   name: "樱丘天台花园", x1:  16, z1: -30, x2:  40, z2: -12, floor: 0x7c8594, labelX:  28, labelZ: -21 },
    { id: "elec",      name: "社团配电室",   x1: -40, z1: -10, x2: -16, z2:   8, floor: 0x525b6c, labelX: -28, labelZ:  -1 },
    { id: "hall",      name: "三楼中央大厅", x1: -14, z1: -10, x2:  14, z2:   8, floor: 0x6e7685, labelX:   0, labelZ:  -1 },
    { id: "stage",     name: "大讲堂Live舞台", x1: 16, z1: -10, x2:  40, z2:   8, floor: 0x7a4b3a, labelX:  28, labelZ:  -1 },
    { id: "library",   name: "二楼古典图书室", x1: -40, z1:  10, x2: -16, z2:  28, floor: 0x7d5638, labelX: -28, labelZ:  19 },
    { id: "courtyard", name: "樱花中庭花园", x1: -14, z1:  10, x2:  14, z2:  28, floor: 0x4d7c4f, labelX:   0, labelZ:  19 },
    { id: "cafeteria", name: "学生食堂小卖部", x1: 16, z1:  10, x2:  40, z2:  28, floor: 0x9a7b56, labelX:  28, labelZ:  19 }
  ];

  // Connector passages between rooms so walking between adjacent rooms is seamless
  var PASSAGES = [
    { x1: -16.2, z1: -23, x2: -13.8, z2: -18, floor: 0x77624c }, // prep <-> music
    { x1:  13.8, z1: -23, x2:  16.2, z2: -18, floor: 0x77624c }, // music <-> rooftop
    { x1: -30.5, z1: -12.2, x2: -25.5, z2: -9.8, floor: 0x646d7d }, // prep <-> elec
    { x1:  -3.2, z1: -12.2, x2:   3.2, z2: -9.8, floor: 0x646d7d, isDoor: true }, // music <-> hall
    { x1:  25.5, z1: -12.2, x2:  30.5, z2: -9.8, floor: 0x646d7d }, // rooftop <-> stage
    { x1: -16.2, z1:  -3.2, x2: -13.8, z2:  2.2, floor: 0x646d7d, isDoor: true }, // elec <-> hall
    { x1:  13.8, z1:  -3.2, x2:  16.2, z2:  2.2, floor: 0x646d7d, isDoor: true }, // hall <-> stage
    { x1: -30.5, z1:   7.8, x2: -25.5, z2: 10.2, floor: 0x646d7d }, // elec <-> library
    { x1:  -3.2, z1:   7.8, x2:   3.2, z2: 10.2, floor: 0x646d7d }, // hall <-> courtyard
    { x1:  25.5, z1:   7.8, x2:  30.5, z2: 10.2, floor: 0x646d7d }, // stage <-> cafeteria
    { x1: -16.2, z1:  16.5, x2: -13.8, z2: 21.5, floor: 0x6c6552 }, // library <-> courtyard
    { x1:  13.8, z1:  16.5, x2:  16.2, z2: 21.5, floor: 0x6c6552 }  // courtyard <-> cafeteria
  ];

  // Build AABB Wall Segments + Furniture Obstacles
  var WALLS = [];
  function addWall(x1, z1, x2, z2, h, color, blocksSight) {
    WALLS.push({
      x1: Math.min(x1, x2), z1: Math.min(z1, z2),
      x2: Math.max(x1, x2), z2: Math.max(z1, z2),
      h: h || 3.2, color: color || 0xd6cfc2,
      sight: blocksSight !== false
    });
  }

  function buildCampusWalls() {
    WALLS.length = 0;
    // Outer boundary safety walls
    addWall(-41, -31, 41, -30, 3.4, 0xc8c0b0);
    addWall(-41,  28, 41,  29, 3.4, 0xc8c0b0);
    addWall(-41, -31, -40, 29, 3.4, 0xc8c0b0);
    addWall( 40, -31,  41, 29, 3.4, 0xc8c0b0);

    // Vertical dividers X = -16..-14 (with doorways at Z=-23..-18, Z=-3.2..2.2, Z=16.5..21.5)
    addWall(-16, -30, -14, -23, 3.2, 0xc9c2b2);
    addWall(-16, -18, -14, -3.2, 3.2, 0xc9c2b2);
    addWall(-16,  2.2, -14, 16.5, 3.2, 0xc9c2b2);
    addWall(-16, 21.5, -14,  28, 3.2, 0xc9c2b2);

    // Vertical dividers X = 14..16 (same doorways)
    addWall(14, -30, 16, -23, 3.2, 0xc9c2b2);
    addWall(14, -18, 16, -3.2, 3.2, 0xc9c2b2);
    addWall(14,  2.2, 16, 16.5, 3.2, 0xc9c2b2);
    addWall(14, 21.5, 16,  28, 3.2, 0xc9c2b2);

    // Horizontal dividers Z = -12..-10 (doorways at X=-30.5..-25.5, X=-3.2..3.2, X=25.5..30.5)
    addWall(-40, -12, -30.5, -10, 3.2, 0xc9c2b2);
    addWall(-25.5, -12, -3.2, -10, 3.2, 0xc9c2b2);
    addWall( 3.2, -12, 25.5, -10, 3.2, 0xc9c2b2);
    addWall(30.5, -12,   40, -10, 3.2, 0xc9c2b2);

    // Horizontal dividers Z = 8..10 (doorways at X=-30.5..-25.5, X=-3.2..3.2, X=25.5..30.5)
    addWall(-40, 8, -30.5, 10, 3.2, 0xc9c2b2);
    addWall(-25.5, 8, -3.2, 10, 3.2, 0xc9c2b2);
    addWall( 3.2, 8, 25.5, 10, 3.2, 0xc9c2b2);
    addWall(30.5, 8,   40, 10, 3.2, 0xc9c2b2);

    // Furniture Obstacles (Low-Poly Props)
    // Music Room: Tea Table (center), Grand Piano, Drum Kit
    addWall(-3.2, -22.2, 3.2, -19.2, 1.1, 0xa86b3c, false); // Tea Table (Emergency Bell + Tea Task)
    addWall( 4.0, -29.2, 8.8, -25.6, 1.6, 0x1e1e24, false); // Grand Piano
    addWall(-9.2, -29.0, -4.8, -25.8, 1.4, 0xb91c1c, false); // Ritsu Drum Kit
    // Prep Room: Cosplay Wardrobe & Amp Stack
    addWall(-32, -29, -25, -26.8, 2.3, 0x6b442a, true);
    // Rooftop: Bench & Vending Machine
    addWall(24, -29, 31, -27.2, 2.1, 0x2563eb, false);
    // Electrical: Breaker Machinery
    addWall(-31, -4, -26, -1, 2.2, 0x374151, true);
    // Central Hall: Trophy Pillar
    addWall(-2.0, -2.0, 2.0, 2.0, 2.4, 0xd97706, true);
    // Stage: Live Stage Back Speakers
    addWall(34, -6, 38.5, 4, 1.8, 0x1f2937, false);
    // Library: Tall Bookshelf Corridors (Blocks line of sight!)
    addWall(-35, 14, -33, 24, 2.7, 0x5c3a21, true);
    addWall(-26, 14, -24, 24, 2.7, 0x5c3a21, true);
    // Courtyard: Stone Sakura Fountain
    addWall(-2.4, 16.8, 2.4, 21.2, 1.3, 0x94a3b8, false);
    // Cafeteria: Dining Tables
    addWall(22, 16, 27, 19, 1.1, 0xd97706, false);
    addWall(30, 21, 35, 24, 1.1, 0xd97706, false);
  }
  buildCampusWalls();

  // Dynamic Locked Doors during Door Sabotage
  var LOCKED_DOOR_BOXES = [
    { x1: -3.3, z1: -11.6, x2: 3.3, z2: -10.4 },
    { x1: -15.6, z1: -3.3, x2: -14.4, z2: 2.3 },
    { x1:  14.4, z1: -3.3, x2:  15.6, z2: 2.3 }
  ];

  // 8 Interactive Club Tasks + 5 Secret Duck Vents + Meeting Bell
  var TASKS = [
    { id: "tea",     name: "冲泡大吉岭红茶",   room: "轻音部音乐室", x: -3.6, z: -20.6, kind: "hold",   icon: "🍵" },
    { id: "guitar",  name: "给吉太六弦调音",   room: "轻音部音乐室", x: 11.2, z: -16.0, kind: "sliders",icon: "🎸" },
    { id: "sheet",   name: "整理音乐室乐谱",   room: "轻音部音乐室", x:-11.5, z: -25.0, kind: "order",  icon: "🎼" },
    { id: "tonchan", name: "给吨酱换水喂食",   room: "器材准备室",   x:-36.5, z: -15.5, kind: "tap3",   icon: "🐢" },
    { id: "power",   name: "配电室巡检合闸",   room: "社团配电室",   x:-37.2, z:  -1.0, kind: "switch4",icon: "⚡" },
    { id: "mixer",   name: "礼堂舞台试音校准", room: "大讲堂Live舞台",x: 24.5, z:  -1.0, kind: "sliders",icon: "🎤" },
    { id: "lyrics",  name: "归还秋山澪词谱",   room: "二楼古典图书室",x:-37.0, z:  24.0, kind: "order",  icon: "📚" },
    { id: "bread",   name: "抢购食堂炒面面包", room: "学生食堂小卖部",x: 36.0, z:  13.5, kind: "tap3",   icon: "🥖" }
  ];

  var VENTS = [
    { id: 0, name: "准备室服装柜", x: -36.5, z: -27.0 },
    { id: 1, name: "音乐室储物柜", x:  11.8, z: -27.5 },
    { id: 2, name: "天台空调风口", x:  36.5, z: -27.0 },
    { id: 3, name: "大讲堂后台井", x:  36.5, z:   5.5 },
    { id: 4, name: "配电室检修口", x: -36.8, z:   5.5 }
  ];

  var BELL_POS = { x: 0.0, z: -18.2 }; // Music Room Tea Table Bell
  var ELEC_FIX_POS = { x: -37.2, z: -1.0 };
  var AMP_FIX_POS  = { x:  24.5, z: -1.0 };

  var QUICK_PHRASES = [
    "刚看TA在器材室附近鬼鬼祟祟！",
    "我在音乐室泡红茶做任务，有证人！",
    "快去西侧配电室修电闸，看不清了！",
    "礼堂舞台那边刚才有人倒下了！",
    "注意！场上可能有呆呆鸟小忧骗票！",
    "我是风纪警长，大家报一下刚才的位置！",
    "这一轮信息不足，建议先弃票跳过！"
  ];

  // ── 3. State & Networking ──────────────────────────────────────────────────
  var params = {};
  try {
    var q = window.location.search.substring(1).split("&");
    for (var qi = 0; qi < q.length; qi++) {
      var kv = q[qi].split("=");
      if (kv[0]) params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || "");
    }
  } catch (e) {}

  var state = {
    myId: "p_" + Math.random().toString(36).substring(2, 8),
    myName: params.nick || localStorage.getItem("htt_gd_nick") || "轻音部员",
    myChar: params.charKey || localStorage.getItem("htt_gd_char") || "yui",
    serverUrl: params.ws || localStorage.getItem("htt_gd_ws") || "wss://azusa.online/ddz",
    roomNum: params.room || localStorage.getItem("htt_gd_room") || "104",
    platform: params.plat || "web",
    ws: null,
    wsConnected: false,
    pingMs: 28,
    lastPingSent: 0,

    hostId: "",
    phase: "lobby", // lobby | playing | meeting | ended
    botFillTarget: 6, // Fill up to 6 players with smart AI bots (0 = pure human PvP)
    players: {},      // pid -> Player
    bodies: [],       // { id, victimId, name, charKey, x, z }
    myTasks: [],      // [{ id, done }]
    taskDone: 0,
    taskTotal: 16,
    sabotage: { type: "", timer: 0, doorUntil: 0, cd: 0 },
    meeting: null,    // { caller, reason, endTs, votes: { voterId: targetId }, tallied: false, resultText: "" }
    winner: null,     // { faction, title, detail }

    killCd: 15,
    skillCd: 12,
    emergencyLeft: 1,
    sampledChar: "",
    morphTimer: 0,
    ventIdx: -1,
    joyX: 0,
    joyZ: 0,
    keys: {},
    activeModal: null, // "task" | "map" | "sabotage" | "role"
    chatLogs: []
  };

  function playVoice(charKey, eventType) {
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
        bubble: "", bubbleUntil: 0, lastSeen: Date.now()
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
    localStorage.setItem("htt_gd_nick", state.myName);
    localStorage.setItem("htt_gd_char", state.myChar);
    localStorage.setItem("htt_gd_ws", state.serverUrl);
    localStorage.setItem("htt_gd_room", state.roomNum);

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
          bubble: "", bubbleUntil: 0, lastSeen: Date.now()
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
    var rad = 0.65;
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
    return (nx < -39.3 || nx > 39.3 || nz < -29.3 || nz > 27.3);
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
    if (!me.alive || state.phase !== "playing") return true; // Ghosts & lobby see all
    var roleObj = ROLES[me.role] || ROLES.crew_member;
    var radius = 14.0;
    if (roleObj.faction === "bad") {
      radius = 16.5;
    } else if (state.sabotage.type === "lights") {
      radius = 4.3;
    } else if (me.role === "detective_yui") {
      radius = 16.5;
    }
    var dx = tx - me.x, dz = tz - me.z;
    if (dx * dx + dz * dz > radius * radius) return false;
    for (var i = 0; i < WALLS.length; i++) {
      var w = WALLS[i];
      if (w.sight && segmentHitsAABB(me.x, me.z, tx, tz, w)) return false;
    }
    return true;
  }

  // ── 6. Authoritative Goose-Goose-Duck Game Rules (Host / Server) ───────────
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
    // Fisher-Yates shuffle
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    return pool;
  }

  function startNewMatch() {
    ensureMyPlayer();
    recomputeHost();
    if (!isHost()) {
      sendWs("gd_action", { sub: "start_game" });
      return;
    }
    // Remove old bots first
    for (var k in state.players) {
      if (state.players[k].isBot) delete state.players[k];
    }
    var usedChars = {};
    var humanCount = 0;
    for (var hk in state.players) {
      usedChars[state.players[hk].charKey] = true;
      humanCount++;
    }
    // Fill AI Club Bots up to max(4, botFillTarget)
    var targetTotal = Math.max(humanCount, state.botFillTarget);
    if (targetTotal < 4) targetTotal = 5;
    var botIdx = 1;
    for (var ci = 0; ci < CHAR_CATALOG.length && Object.keys(state.players).length < targetTotal; ci++) {
      var c = CHAR_CATALOG[ci];
      if (!usedChars[c.key]) {
        var bid = "bot_" + c.key;
        state.players[bid] = {
          id: bid, name: c.name + "(AI)", charKey: c.key,
          x: 0, z: -16.5, vx: 0, vz: 0, dir: 1, anim: 0,
          alive: true, isBot: true, role: "crew_member",
          disguise: "", cosplayed: false, shield: false, actedBad: false,
          bubble: "", bubbleUntil: 0, botGoalX: 0, botGoalZ: -16, botWait: 1.5
        };
        usedChars[c.key] = true;
        botIdx++;
      }
    }

    var allIds = Object.keys(state.players);
    var roles = assignRolesForCount(allIds);
    var goodCount = 0;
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
      p.shield = (p.role === "tea_mugi");
      if (ROLES[p.role].faction === "good") goodCount++;
    }

    state.bodies = [];
    state.taskDone = 0;
    state.taskTotal = Math.max(8, goodCount * 4);
    state.sabotage = { type: "", timer: 0, doorUntil: 0, cd: 8 };
    state.meeting = null;
    state.winner = null;
    state.matchGraceUntil = Date.now() + 5000;
    state.phase = "playing";
    setupLocalRoundRole();
    broadcastRoomSync();
    sendWs("gd_fx", { voiceChar: state.myChar, voiceEv: "start", banner: "🎸 樱丘大推理正式开局！请查看你的秘密身份！" });
    playVoice(state.myChar, "start");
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
    // Pick 4 random tasks for local player
    var pool = TASKS.slice();
    for (var i = pool.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = pool[i]; pool[i] = pool[j]; pool[j] = t;
    }
    state.myTasks = [];
    for (var k = 0; k < 4; k++) {
      state.myTasks.push({ id: pool[k].id, name: pool[k].name, room: pool[k].room, x: pool[k].x, z: pool[k].z, kind: pool[k].kind, icon: pool[k].icon, done: false });
    }
    document.getElementById("lobby-overlay").style.display = "none";
    document.getElementById("end-overlay").style.display = "none";
    document.getElementById("meeting-overlay").style.display = "none";
    showRoleRevealModal();
  }

  function checkVictoryConditions() {
    if (!isHost() || state.phase === "ended") return;
    if (state.matchGraceUntil && Date.now() < state.matchGraceUntil) return;
    // 1. Task Win for Good Club Crew
    if (state.taskDone >= state.taskTotal) {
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
      var bonus = (actor.role === "tea_mugi") ? 2 : 1;
      state.taskDone = Math.min(state.taskTotal, state.taskDone + bonus);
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
      // Sheriff Mio Check!
      if (msg.isSheriff && actor.role === "sheriff_mio") {
        var tfac = (ROLES[target.role] || ROLES.crew_member).faction;
        if (tfac === "good") {
          // Sheriff misfire rule: Mio eliminates herself!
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

      // Tea Shield Mugi Check!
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

      // Canadian Goose Nodoka Passive: Force killer to auto-report after 1.1s!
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
    // Reset positions around Music Room Tea Table after meeting starts
    var ids = Object.keys(state.players);
    for (var i = 0; i < ids.length; i++) {
      var p = state.players[ids[i]];
      var ang = (i / ids.length) * Math.PI * 2;
      p.x = Math.cos(ang) * 4.2;
      p.z = -18.5 + Math.sin(ang) * 2.2;
      p.tx = p.x; p.tz = p.z;
      p.disguise = "";
    }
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
      // Dodo Bird Ui instant solo victory!
      if (ejected.role === "dodo_ui") {
        broadcastRoomSync();
        setTimeout(function () {
          declareWinner("neutral", "🦤 呆呆鸟·平泽忧独自获胜！", ejected.name + " 成功骗取大家将自己投出局，触发呆呆鸟逆转独赢！");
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
    state.taskTotal = msg.taskTotal || 16;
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
            bubble: "", bubbleUntil: 0, lastSeen: Date.now()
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

  // ── 7. Smart AI Club Bots Behaviour (Host Tick) ────────────────────────────
  function updateBotsAI(dt) {
    if (!isHost()) return;
    if (state.phase === "meeting" && state.meeting && !state.meeting.tallied) {
      for (var bpid in state.players) {
        var bp = state.players[bpid];
        if (bp.isBot && bp.alive && !state.meeting.votes[bpid]) {
          if (Math.random() < dt * 0.45) {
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
      bot.botCd = Math.max(0, (bot.botCd || 14) - dt);

      if (bot.botWait > 0) {
        bot.botWait -= dt;
        bot.vx = 0; bot.vz = 0;
        if (bot.botWait <= 0) {
          var targetSpot = TASKS[Math.floor(Math.random() * TASKS.length)];
          bot.botGoalX = targetSpot.x + (Math.random() - 0.5) * 3;
          bot.botGoalZ = targetSpot.z + (Math.random() - 0.5) * 3;
          // Good bots slowly contribute to tasks
          if ((ROLES[bot.role] || ROLES.crew_member).faction === "good" && Math.random() < 0.42) {
            state.taskDone = Math.min(state.taskTotal, state.taskDone + 1);
            checkVictoryConditions();
          }
        }
        continue;
      }

      var gx = (bot.botGoalX !== undefined ? bot.botGoalX : 0) - bot.x;
      var gz = (bot.botGoalZ !== undefined ? bot.botGoalZ : -18) - bot.z;
      var dist = Math.sqrt(gx * gx + gz * gz);
      if (dist < 1.3) {
        bot.botWait = 2.0 + Math.random() * 3.0;
        continue;
      }
      var spd = 4.6;
      var stepX = (gx / dist) * spd * dt;
      var stepZ = (gz / dist) * spd * dt;
      if (!collidesAt(bot.x + stepX, bot.z)) { bot.x += stepX; bot.vx = gx / dist; }
      else { bot.botWait = 0.2; }
      if (!collidesAt(bot.x, bot.z + stepZ)) { bot.z += stepZ; bot.vz = gz / dist; }
      else { bot.botWait = 0.2; }
      if (Math.abs(stepX) > 0.001) bot.dir = stepX < 0 ? -1 : 1;

      // Bad AI Duck stealth opportunistic attack (only when no 3rd witness nearby!)
      if ((ROLES[bot.role] || ROLES.crew_member).faction === "bad" && bot.botCd <= 0) {
        var victim = null, witnesses = 0;
        for (var op in state.players) {
          var other = state.players[op];
          if (!other.alive || other.id === bot.id) continue;
          var d2 = (other.x - bot.x) * (other.x - bot.x) + (other.z - bot.z) * (other.z - bot.z);
          if (d2 < 7.5 && (ROLES[other.role] || ROLES.crew_member).faction !== "bad") victim = other;
          else if (d2 < 64.0) witnesses++;
        }
        if (victim && witnesses === 0) {
          bot.botCd = 24;
          processAuthoritativeAction(bot.id, { sub: "kill", targetId: victim.id });
        }
      }

      // Good AI reports nearby body
      if ((ROLES[bot.role] || ROLES.crew_member).faction === "good" && state.bodies.length > 0) {
        for (var bi = 0; bi < state.bodies.length; bi++) {
          var bd = state.bodies[bi];
          var bd2 = (bd.x - bot.x) * (bd.x - bot.x) + (bd.z - bot.z) * (bd.z - bot.z);
          if (bd2 < 14.0 && Math.random() < dt * 0.8) {
            processAuthoritativeAction(bot.id, { sub: "report", reason: "发现了倒地的 " + bd.name + "！" });
            break;
          }
        }
      }
    }
  }

  // ── 8. Three.js 2.5D Low-Poly Renderer + 2D Canvas Legacy Fallback ─────────
  var renderer3D = null, scene3D = null, camera3D = null;
  var use2DFallback = false;
  var canvas2D = null, ctx2D = null;
  var spriteTextures = {}; // charKey -> { idle, walkL:[], walkR:[] }
  var playerMeshes = {};   // pid -> { sprite, shadow, labelTex, labelCtx, labelCanvas, labelSprite }
  var bodyMeshes = {};
  var taskBeacons = [];
  var ambientLight = null, dirLight = null;

  function makeProceduralChibiDataURL(cInfo, pose) {
    var cv = document.createElement("canvas");
    cv.width = 128; cv.height = 160;
    var g = cv.getContext("2d");
    var legOff = pose === 1 ? -5 : (pose === 2 ? 5 : 0);
    // Shoes & Legs
    g.fillStyle = "#f8fafc";
    g.fillRect(46, 122 + legOff, 12, 22);
    g.fillRect(70, 122 - legOff, 12, 22);
    g.fillStyle = "#451a03";
    g.fillRect(44, 140 + legOff, 16, 8);
    g.fillRect(68, 140 - legOff, 16, 8);
    // Sakuragaoka Navy Blazer & Pleated Skirt
    g.fillStyle = "#334155";
    g.beginPath(); g.moveTo(40, 102); g.lineTo(88, 102); g.lineTo(94, 126); g.lineTo(34, 126); g.closePath(); g.fill();
    g.fillStyle = cInfo.key === "sawako" ? "#f8fafc" : "#1e3a5f";
    g.beginPath(); g.roundRect ? g.roundRect(38, 72, 52, 36, 10) : g.fillRect(38, 72, 52, 36); g.fill();
    // Red Ribbon
    g.fillStyle = "#ef4444";
    g.beginPath(); g.arc(64, 78, 6, 0, Math.PI * 2); g.fill();
    // Head & Hair
    g.fillStyle = cInfo.hair;
    g.beginPath(); g.arc(64, 44, 32, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffe4d6";
    g.beginPath(); g.arc(64, 48, 24, 0, Math.PI * 2); g.fill();
    // Bangs
    g.fillStyle = cInfo.hair;
    g.beginPath(); g.arc(64, 34, 25, Math.PI, Math.PI * 2); g.fill();
    // Eyes
    g.fillStyle = "#1e293b";
    g.beginPath(); g.arc(54, 50, 4, 0, Math.PI * 2); g.arc(74, 50, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ffffff";
    g.beginPath(); g.arc(55, 48.5, 1.5, 0, Math.PI * 2); g.arc(75, 48.5, 1.5, 0, Math.PI * 2); g.fill();
    // Glasses for Sawako / Nodoka
    if (cInfo.key === "sawako" || cInfo.key === "nodoka") {
      g.strokeStyle = "#dc2626"; g.lineWidth = 2.5;
      g.strokeRect(46, 45, 16, 10); g.strokeRect(66, 45, 16, 10);
    }
    return cv.toDataURL("image/png");
  }

  function initRenderer() {
    var container = document.getElementById("stage-wrap");
    var force2D = (params.mode === "2d" || state.platform === "ios6" || typeof window.THREE === "undefined");
    if (!force2D) {
      try {
        renderer3D = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
        renderer3D.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer3D.setSize(window.innerWidth, window.innerHeight);
        renderer3D.setClearColor(0x1b2230, 1);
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
      canvas2D.width = window.innerWidth;
      canvas2D.height = window.innerHeight;
      canvas2D.style.width = "100%";
      canvas2D.style.height = "100%";
      container.appendChild(canvas2D);
      ctx2D = canvas2D.getContext("2d");
    }

    window.addEventListener("resize", function () {
      if (use2DFallback && canvas2D) {
        canvas2D.width = window.innerWidth;
        canvas2D.height = window.innerHeight;
      } else if (renderer3D && camera3D) {
        var aspect = window.innerWidth / Math.max(1, window.innerHeight);
        var frustum = 17;
        camera3D.left = -frustum * aspect;
        camera3D.right = frustum * aspect;
        camera3D.top = frustum;
        camera3D.bottom = -frustum;
        camera3D.updateProjectionMatrix();
        renderer3D.setSize(window.innerWidth, window.innerHeight);
      }
    });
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
    // Ton-chan Giant Mascot Costume Texture
    var tc = document.createElement("canvas"); tc.width = 128; tc.height = 160;
    var tg = tc.getContext("2d");
    tg.fillStyle = "#15803d"; tg.beginPath(); tg.arc(64, 92, 42, 0, Math.PI * 2); tg.fill();
    tg.fillStyle = "#4ade80"; tg.beginPath(); tg.arc(64, 48, 26, 0, Math.PI * 2); tg.fill();
    tg.fillStyle = "#fef08a"; tg.beginPath(); tg.arc(64, 98, 28, 0, Math.PI * 2); tg.fill();
    tg.fillStyle = "#000"; tg.beginPath(); tg.arc(54, 44, 4, 0, Math.PI * 2); tg.arc(74, 44, 4, 0, Math.PI * 2); tg.fill();
    spriteTextures.tonchan = { idle: loader.load(tc.toDataURL()), walkL: [], walkR: [] };
  }

  function buildThreeScene() {
    scene3D = new THREE.Scene();
    var aspect = window.innerWidth / Math.max(1, window.innerHeight);
    var frustum = 17;
    camera3D = new THREE.OrthographicCamera(-frustum * aspect, frustum * aspect, frustum, -frustum, 0.1, 220);

    ambientLight = new THREE.AmbientLight(0xfff5e4, 0.78);
    scene3D.add(ambientLight);
    dirLight = new THREE.DirectionalLight(0xffe8c2, 0.58);
    dirLight.position.set(18, 36, 22);
    scene3D.add(dirLight);

    loadCharTextures();

    // Base Campus Ground
    var baseGeo = new THREE.PlaneGeometry(110, 90);
    var baseMat = new THREE.MeshLambertMaterial({ color: 0x222a38 });
    var baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.rotation.x = -Math.PI / 2;
    baseMesh.position.y = -0.06;
    scene3D.add(baseMesh);

    // 9 Rooms Floors + Passages
    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      var rw = r.x2 - r.x1, rd = r.z2 - r.z1;
      var fg = new THREE.PlaneGeometry(rw, rd);
      var fm = new THREE.MeshLambertMaterial({ color: r.floor });
      var fmesh = new THREE.Mesh(fg, fm);
      fmesh.rotation.x = -Math.PI / 2;
      fmesh.position.set((r.x1 + r.x2) / 2, 0, (r.z1 + r.z2) / 2);
      scene3D.add(fmesh);
    }
    for (var pi = 0; pi < PASSAGES.length; pi++) {
      var ps = PASSAGES[pi];
      var pg = new THREE.PlaneGeometry(ps.x2 - ps.x1, ps.z2 - ps.z1);
      var pm = new THREE.MeshLambertMaterial({ color: ps.floor });
      var pmesh = new THREE.Mesh(pg, pm);
      pmesh.rotation.x = -Math.PI / 2;
      pmesh.position.set((ps.x1 + ps.x2) / 2, 0.01, (ps.z1 + ps.z2) / 2);
      scene3D.add(pmesh);
    }

    // Low-Poly 3D Walls & Props
    for (var wi = 0; wi < WALLS.length; wi++) {
      var w = WALLS[wi];
      var ww = w.x2 - w.x1, wd = w.z2 - w.z1;
      // Cutaway front walls slightly lower (1.7m vs 3.1m) so 45-deg isometric camera never obscures players!
      var wh = w.sight ? (wd < 2.5 && w.z1 > -15 ? 2.15 : 2.85) : w.h;
      var wg = new THREE.BoxGeometry(ww, wh, wd);
      var wm = new THREE.MeshLambertMaterial({ color: w.color });
      var wmesh = new THREE.Mesh(wg, wm);
      wmesh.position.set((w.x1 + w.x2) / 2, wh / 2, (w.z1 + w.z2) / 2);
      scene3D.add(wmesh);
    }

    // Music Room Tea Set & Cake Prop on Center Tea Table
    var pot = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
    pot.position.set(-0.6, 1.35, -20.6); scene3D.add(pot);
    var cake = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.25, 12), new THREE.MeshLambertMaterial({ color: 0xfda4af }));
    cake.position.set(0.8, 1.25, -20.6); scene3D.add(cake);

    // 4 Blooming Low-Poly Sakura Trees in Sakura Courtyard
    var treeCoords = [[-8, 14], [8, 14], [-8, 24], [8, 24]];
    for (var ti = 0; ti < treeCoords.length; ti++) {
      var tx = treeCoords[ti][0], tz = treeCoords[ti][1];
      var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.4, 2.2, 7), new THREE.MeshLambertMaterial({ color: 0x5c3a21 }));
      trunk.position.set(tx, 1.1, tz); scene3D.add(trunk);
      var crown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.75), new THREE.MeshLambertMaterial({ color: 0xf9a8d4 }));
      crown.position.set(tx, 2.7, tz); scene3D.add(crown);
    }

    // 5 Secret Duck Vent Hatches
    for (var vi = 0; vi < VENTS.length; vi++) {
      var vt = VENTS[vi];
      var vm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 1.5), new THREE.MeshLambertMaterial({ color: 0x475569 }));
      vm.position.set(vt.x, 0.08, vt.z);
      scene3D.add(vm);
    }

    // Golden Glowing Task Rings
    var ringGeo = new THREE.RingGeometry(0.65, 0.92, 20);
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

    var shGeo = new THREE.CircleGeometry(0.75, 14);
    var shMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 });
    var shadow = new THREE.Mesh(shGeo, shMat);
    shadow.rotation.x = -Math.PI / 2;
    scene3D.add(shadow);

    var lcv = document.createElement("canvas");
    lcv.width = 256; lcv.height = 80;
    var lctx = lcv.getContext("2d");
    var ltex = new THREE.CanvasTexture(lcv);
    var lspr = new THREE.Sprite(new THREE.SpriteMaterial({ map: ltex, transparent: true }));
    lspr.scale.set(4.4, 1.38, 1);
    scene3D.add(lspr);

    var entry = { sprite: spr, shadow: shadow, lcv: lcv, lctx: lctx, ltex: ltex, lspr: lspr, lastTag: "" };
    playerMeshes[p.id] = entry;
    return entry;
  }

  function renderFrame3D() {
    var me = state.players[state.myId];
    if (!me) return;

    // Smooth Isometric 45-degree Camera Follow
    var targetX = me.x + 19.5, targetY = 23.5, targetZ = me.z + 19.5;
    camera3D.position.x += (targetX - camera3D.position.x) * 0.16;
    camera3D.position.y = targetY;
    camera3D.position.z += (targetZ - camera3D.position.z) * 0.16;
    camera3D.lookAt(camera3D.position.x - 19.5, 0.5, camera3D.position.z - 19.5);

    // Dim lights during Lights-Out Sabotage
    var lightsOut = (state.sabotage.type === "lights" && me.alive && (ROLES[me.role] || ROLES.crew_member).faction !== "bad");
    ambientLight.intensity = lightsOut ? 0.24 : 0.78;
    dirLight.intensity = lightsOut ? 0.15 : 0.58;

    // Pulse my incomplete task rings
    var pulse = 0.85 + Math.sin(Date.now() * 0.007) * 0.18;
    for (var bi = 0; bi < taskBeacons.length; bi++) {
      var bc = taskBeacons[bi];
      var myT = null;
      for (var ti = 0; ti < state.myTasks.length; ti++) {
        if (state.myTasks[ti].id === bc.id) myT = state.myTasks[ti];
      }
      bc.mesh.visible = !!(myT && !myT.done) || (bc.id === "power" && state.sabotage.type === "lights") || (bc.id === "mixer" && state.sabotage.type === "meltdown");
      bc.mesh.scale.set(pulse, pulse, 1);
    }

    // Sync Players & Billboard Animations
    var activeIds = {};
    for (var pid in state.players) {
      var p = state.players[pid];
      activeIds[pid] = true;
      var pm = getOrCreatePlayerMesh(p);
      var visible = (pid === state.myId) || canSeePoint(me, p.x, p.z);
      if (!p.alive && me.alive && state.phase === "playing") visible = false; // Alive players cannot see ghosts!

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
      pm.shadow.position.set(p.x, 0.03, p.z);
      pm.lspr.position.set(p.x, 3.15 + bob, p.z);

      var bubbleActive = (p.bubble && p.bubbleUntil > Date.now()) ? p.bubble : "";
      var dispName = p.disguise ? "神秘部员" : p.name;
      var tagKey = dispName + "|" + (pid === state.myId ? "YOU" : "") + "|" + bubbleActive + "|" + p.alive;
      if (pm.lastTag !== tagKey) {
        pm.lastTag = tagKey;
        var g = pm.lctx;
        g.clearRect(0, 0, 256, 80);
        if (bubbleActive) {
          g.fillStyle = "rgba(255,255,255,0.95)";
          g.fillRect(10, 2, 236, 30);
          g.fillStyle = "#111827";
          g.font = "bold 15px sans-serif";
          g.textAlign = "center";
          g.fillText(bubbleActive.substring(0, 14), 128, 22);
        }
        g.font = "bold 17px sans-serif";
        g.textAlign = "center";
        g.fillStyle = "rgba(0,0,0,0.75)";
        g.fillText(dispName + (pid === state.myId ? " [You]" : ""), 129, 62);
        g.fillStyle = pid === state.myId ? "#facc15" : "#ffffff";
        g.fillText(dispName + (pid === state.myId ? " [You]" : ""), 128, 61);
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

    // Sync Fainted Bodies on Floor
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

  // Legacy iOS 6-9 2D Top-Down Canvas Renderer (Shares exact same state & coords!)
  function renderFrame2D() {
    if (!ctx2D || !canvas2D) return;
    var w = canvas2D.width, h = canvas2D.height;
    var me = state.players[state.myId];
    ctx2D.fillStyle = "#161b26";
    ctx2D.fillRect(0, 0, w, h);
    if (!me) return;
    var scale = Math.min(w, h) / 28;
    ctx2D.save();
    ctx2D.translate(w / 2 - me.x * scale, h / 2 - me.z * scale);

    for (var i = 0; i < ROOMS.length; i++) {
      var r = ROOMS[i];
      ctx2D.fillStyle = "#" + ("000000" + r.floor.toString(16)).slice(-6);
      ctx2D.fillRect(r.x1 * scale, r.z1 * scale, (r.x2 - r.x1) * scale, (r.z2 - r.z1) * scale);
      ctx2D.fillStyle = "rgba(255,255,255,0.35)";
      ctx2D.font = "bold 13px sans-serif";
      ctx2D.textAlign = "center";
      ctx2D.fillText(r.name, r.labelX * scale, r.labelZ * scale);
    }
    ctx2D.fillStyle = "#c8c0b0";
    for (var wi = 0; wi < WALLS.length; wi++) {
      var wl = WALLS[wi];
      ctx2D.fillRect(wl.x1 * scale, wl.z1 * scale, (wl.x2 - wl.x1) * scale, (wl.z2 - wl.z1) * scale);
    }
    for (var bi = 0; bi < state.bodies.length; bi++) {
      var bd = state.bodies[bi];
      if (!canSeePoint(me, bd.x, bd.z)) continue;
      ctx2D.fillStyle = "#ef4444";
      ctx2D.beginPath(); ctx2D.arc(bd.x * scale, bd.z * scale, 0.7 * scale, 0, Math.PI * 2); ctx2D.fill();
      ctx2D.fillStyle = "#fff"; ctx2D.fillText("💫" + bd.name, bd.x * scale, (bd.z - 0.9) * scale);
    }
    for (var pid in state.players) {
      var p = state.players[pid];
      if (pid !== state.myId && !canSeePoint(me, p.x, p.z)) continue;
      if (!p.alive && me.alive && state.phase === "playing") continue;
      ctx2D.fillStyle = pid === state.myId ? "#facc15" : "#38bdf8";
      ctx2D.beginPath(); ctx2D.arc(p.x * scale, p.z * scale, 0.72 * scale, 0, Math.PI * 2); ctx2D.fill();
      ctx2D.fillStyle = "#fff";
      ctx2D.font = "bold 12px sans-serif";
      ctx2D.fillText(p.name, p.x * scale, (p.z - 1.0) * scale);
    }
    ctx2D.restore();
  }

  // ── 9. Mini-Map Radar & Action Proximity Loop ──────────────────────────────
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
    for (var ti = 0; ti < state.myTasks.length; ti++) {
      var t = state.myTasks[ti];
      if (!t.done) {
        g.fillStyle = "#facc15";
        g.beginPath(); g.arc((t.x + ox) * sx, (t.z + oz) * sz, 3, 0, Math.PI * 2); g.fill();
      }
    }
    var me = state.players[state.myId];
    if (me) {
      g.fillStyle = "#ffffff";
      g.beginPath(); g.arc((me.x + ox) * sx, (me.z + oz) * sz, 3.8, 0, Math.PI * 2); g.fill();
    }
  }

  var lastPosSync = 0, lastHostSync = 0, lastPingLoop = 0;
  function mainTick(dt) {
    ensureMyPlayer();
    var me = state.players[state.myId];

    // Ping Singapore VPS every 4s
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

      // Local Movement (Joystick + Keyboard WASD)
      var ix = state.joyX, iz = state.joyZ;
      if (state.keys[65] || state.keys[37]) ix -= 1;
      if (state.keys[68] || state.keys[39]) ix += 1;
      if (state.keys[87] || state.keys[38]) iz -= 1;
      if (state.keys[83] || state.keys[40]) iz += 1;
      var len = Math.sqrt(ix * ix + iz * iz);
      if (len > 0.05 && state.ventIdx < 0 && !state.activeModal) {
        if (len > 1) { ix /= len; iz /= len; }
        // Isometric joystick remap so "Up-Right" moves cleanly along screen axes!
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

      // Interpolate Remote Players
      for (var pid in state.players) {
        if (pid === state.myId) continue;
        var rp = state.players[pid];
        if (!rp.isBot && rp.tx !== undefined) {
          rp.x += (rp.tx - rp.x) * Math.min(1, dt * 11);
          rp.z += (rp.tz - rp.z) * Math.min(1, dt * 11);
        }
      }

      // 10Hz Position Broadcast (< 1.2 KB/s)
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

  // ── 10. HUD, Interactive Mini-Tasks, Sabotage & Meeting UI ─────────────────
  function findNearestTask(me) {
    if (state.sabotage.type === "lights" && distSq(me.x, me.z, ELEC_FIX_POS.x, ELEC_FIX_POS.z) < 9.5) {
      return { id: "fix_lights", name: "合闸恢复全校供电", kind: "switch4", isSabFix: true };
    }
    if (state.sabotage.type === "meltdown" && distSq(me.x, me.z, AMP_FIX_POS.x, AMP_FIX_POS.z) < 9.5) {
      return { id: "fix_amp", name: "紧急关闭暴走音响", kind: "sliders", isSabFix: true };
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

  function updateHUDAndButtons() {
    var me = state.players[state.myId];
    if (!me) return;
    var aliveCnt = 0, totalCnt = 0;
    for (var k in state.players) { totalCnt++; if (state.players[k].alive) aliveCnt++; }

    document.getElementById("hud-room").textContent = "房间 #" + state.roomNum + " | " + (state.wsConnected ? ("新加坡节点 (" + state.pingMs + "ms)") : "本地/AI练习");
    document.getElementById("hud-alive").textContent = "幸存部员: " + aliveCnt + " / " + totalCnt;
    var rm = getRoomAt(me.x, me.z);
    var rInfo = ROLES[me.role] || ROLES.crew_member;
    document.getElementById("hud-role-pill").textContent = (rm ? "📍" + rm.name + " · " : "") + rInfo.badge + (me.alive ? "" : " (幽灵)");
    document.getElementById("hud-role-pill").style.color = rInfo.color;

    var pct = Math.min(100, Math.round((state.taskDone / Math.max(1, state.taskTotal)) * 100));
    document.getElementById("hud-task-pct").textContent = "社团任务进度 (Tasks): " + pct + "%";
    document.getElementById("hud-task-fill").style.width = pct + "%";

    var tHtml = "";
    for (var i = 0; i < state.myTasks.length; i++) {
      var t = state.myTasks[i];
      tHtml += '<div class="' + (t.done ? "t-done" : "t-todo") + '">【任务】' + t.name + " (" + t.room + ")" + (t.done ? " ✔" : "") + "</div>";
    }
    var tBox = document.getElementById("hud-task-list");
    if (tBox.dataset.sig !== tHtml) { tBox.dataset.sig = tHtml; tBox.innerHTML = tHtml; }

    var sabBanner = document.getElementById("sab-alarm");
    if (state.sabotage.type === "lights") {
      sabBanner.style.display = "block";
      sabBanner.textContent = "💡 全校断电中！好人视野受限，快去【社团配电室】合闸！";
    } else if (state.sabotage.type === "meltdown") {
      sabBanner.style.display = "block";
      sabBanner.textContent = "🚨 礼堂音响暴走倒计时 " + Math.ceil(state.sabotage.timer) + "s！快去【大讲堂舞台】校准关闭！";
    } else if (state.sabotage.doorUntil > Date.now()) {
      sabBanner.style.display = "block";
      sabBanner.textContent = "🚪 音乐室与大厅门已被反锁 (" + Math.ceil((state.sabotage.doorUntil - Date.now()) / 1000) + "s)";
    } else {
      sabBanner.style.display = "none";
    }

    // Action Buttons Enable States
    var nearTask = findNearestTask(me);
    var nearBody = me.alive ? findNearestBody(me) : null;
    var nearBell = me.alive && !state.sabotage.type && state.emergencyLeft > 0 && distSq(me.x, me.z, BELL_POS.x, BELL_POS.z) < 13.0;
    var nearVent = (me.alive && rInfo.faction === "bad") ? findNearestVent(me) : -1;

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

  // ── 11. Interactive Mini-Game Modals & Button Handlers ─────────────────────
  function sendOrRunAction(payload) {
    if (isHost()) processAuthoritativeAction(state.myId, payload);
    else sendWs("gd_action", payload);
  }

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
          showToast("🕳️ 暗道转移至：" + VENTS[state.ventIdx].name + "（移动摇杆即可钻出）");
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
      state.phase = "lobby";
      document.getElementById("end-overlay").style.display = "none";
      document.getElementById("lobby-overlay").style.display = "flex";
      updateLobbyUI();
    },
    onExitApp: function () { exitToHostApp(); }
  };

  // Interactive Mini-Games Modal
  function openTaskMiniGame(task) {
    state.activeModal = "task";
    var box = document.getElementById("modal-body");
    document.getElementById("modal-title").textContent = (task.icon || "🎸") + " " + task.name;
    document.getElementById("modal-overlay").style.display = "flex";

    function finishTask() {
      closeModal();
      playVoice(state.myChar, "task");
      if (task.isSabFix) {
        sendOrRunAction({ sub: "fix_sabotage" });
      } else {
        task.done = true;
        showToast("✅ 已完成社团任务：" + task.name + "！");
        sendOrRunAction({ sub: "task_done", taskId: task.id });
      }
    }

    if (task.kind === "hold") {
      box.innerHTML = '<div style="text-align:center"><p>长按茶壶倾倒红茶至黄金刻度线 (85%~100%)♪</p>' +
        '<div style="width:100%;height:26px;background:#334155;border-radius:13px;overflow:hidden;margin:14px 0"><div id="tea-bar" style="width:0%;height:100%;background:#f59e0b"></div></div>' +
        '<button id="tea-btn" class="big-gold-btn">🍵 按住注入大吉岭红茶</button></div>';
      var val = 0, timer = null;
      var btn = document.getElementById("tea-btn");
      var startHold = function (e) {
        if (e) e.preventDefault();
        if (timer) clearInterval(timer);
        timer = setInterval(function () {
          val += 6;
          var bar = document.getElementById("tea-bar");
          if (bar) bar.style.width = Math.min(100, val) + "%";
          if (val >= 94) { clearInterval(timer); finishTask(); }
        }, 80);
      };
      var endHold = function () { if (timer) clearInterval(timer); };
      btn.addEventListener("mousedown", startHold); btn.addEventListener("touchstart", startHold);
      btn.addEventListener("mouseup", endHold); btn.addEventListener("touchend", endHold);
    } else if (task.kind === "order") {
      var nums = [1, 2, 3, 4].sort(function () { return Math.random() - 0.5; });
      var nextN = 1;
      box.innerHTML = '<p style="text-align:center">请按 <b>1 → 2 → 3 → 4</b> 顺序点击整理散落的谱页：</p><div id="ord-grid" style="display:flex;gap:12px;justify-content:center;margin-top:14px"></div>';
      var grid = document.getElementById("ord-grid");
      nums.forEach(function (n) {
        var b = document.createElement("button");
        b.className = "big-gold-btn";
        b.textContent = "第 " + n + " 页";
        b.onclick = function () {
          if (n === nextN) {
            b.style.background = "#22c55e"; b.disabled = true; nextN++;
            if (nextN > 4) setTimeout(finishTask, 180);
          } else { showToast("⚠️ 请按从小到大顺序整理哦！"); }
        };
        grid.appendChild(b);
      });
    } else if (task.kind === "switch4") {
      var states = [false, false, false, false];
      box.innerHTML = '<p style="text-align:center">请将全部 4 路空气断路器推至【合闸 ON】状态：</p><div id="sw-row" style="display:flex;gap:10px;justify-content:center;margin-top:14px"></div>';
      var row = document.getElementById("sw-row");
      states.forEach(function (_, idx) {
        var b = document.createElement("button");
        b.className = "big-gold-btn";
        b.style.background = "#ef4444";
        b.textContent = "闸刀#" + (idx + 1) + " OFF";
        b.onclick = function () {
          states[idx] = !states[idx];
          b.style.background = states[idx] ? "#22c55e" : "#ef4444";
          b.textContent = "闸刀#" + (idx + 1) + (states[idx] ? " ON" : " OFF");
          if (states[0] && states[1] && states[2] && states[3]) setTimeout(finishTask, 180);
        };
        row.appendChild(b);
      });
    } else {
      // tap3 / sliders quick precision click
      var left = 3;
      box.innerHTML = '<p style="text-align:center">点击校准全部 3 个金色音准节点：</p><div id="tap-row" style="display:flex;gap:14px;justify-content:center;margin-top:14px"></div>';
      var trow = document.getElementById("tap-row");
      for (var k = 0; k < 3; k++) {
        (function (idx) {
          var b = document.createElement("button");
          b.className = "big-gold-btn";
          b.textContent = (task.icon || "🎵") + " 节点 " + (idx + 1);
          b.onclick = function () {
            if (b.disabled) return;
            b.disabled = true; b.style.background = "#22c55e"; b.textContent = "✔ 已完成";
            left--;
            if (left <= 0) setTimeout(finishTask, 180);
          };
          trow.appendChild(b);
        })(k);
      }
    }
  }

  function openSabotageModal() {
    state.activeModal = "sabotage";
    document.getElementById("modal-title").textContent = "😈 发动校园捣蛋破坏";
    var box = document.getElementById("modal-body");
    box.innerHTML =
      '<div style="display:flex;flex-direction:column;gap:10px">' +
      '<button class="big-gold-btn" style="background:#ef4444;color:#fff" id="sab-1">💡 全校拉闸断电（好人视野缩减至 1/3）</button>' +
      '<button class="big-gold-btn" style="background:#d97706;color:#fff" id="sab-2">🚪 反锁音乐室与走廊大门（封锁 15 秒）</button>' +
      '<button class="big-gold-btn" style="background:#9333ea;color:#fff" id="sab-3">🚨 礼堂音响暴走（45秒未去舞台拆解则坏人直接赢！）</button>' +
      '</div>';
    document.getElementById("modal-overlay").style.display = "flex";
    document.getElementById("sab-1").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "lights" }); };
    document.getElementById("sab-2").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "doors" }); };
    document.getElementById("sab-3").onclick = function () { closeModal(); sendOrRunAction({ sub: "sabotage", sabType: "meltdown" }); };
  }

  function openCampusMapModal() {
    state.activeModal = "map";
    document.getElementById("modal-title").textContent = "🗺️ 樱丘女子高校 9 区全图 & 任务导航";
    var box = document.getElementById("modal-body");
    box.innerHTML = '<canvas id="full-map-cv" width="440" height="300" style="width:100%;max-width:440px;background:#0f172a;border-radius:10px;display:block;margin:0 auto"></canvas>';
    document.getElementById("modal-overlay").style.display = "flex";
    var cv = document.getElementById("full-map-cv");
    var g = cv.getContext("2d");
    var sx = 440 / 88, sz = 300 / 66, ox = 44, oz = 33;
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
    state.activeModal = "role";
    document.getElementById("modal-title").textContent = "🎭 你的本局秘密身份";
    var teammates = [];
    if (r.faction === "bad") {
      for (var k in state.players) {
        if ((ROLES[state.players[k].role] || ROLES.crew_member).faction === "bad") teammates.push(state.players[k].name);
      }
    }
    document.getElementById("modal-body").innerHTML =
      '<div style="text-align:center;padding:8px">' +
      '<div style="font-size:21px;font-weight:900;color:' + r.color + ';margin-bottom:8px">' + r.badge + '</div>' +
      '<p style="font-size:13px;line-height:1.55;color:#e2e8f0">' + r.desc + '</p>' +
      (teammates.length ? '<p style="color:#fca5a5;font-size:12px;margin-top:6px">同伙名单：' + teammates.join("、") + '</p>' : '') +
      '<button class="big-gold-btn" style="margin-top:12px" onclick="HTT_GD.onCloseModal()">🎸 明白，开始行动！</button></div>';
    document.getElementById("modal-overlay").style.display = "flex";
  }

  function closeModal() {
    state.activeModal = null;
    document.getElementById("modal-overlay").style.display = "none";
  }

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
        (p.alive ? (voted ? '<span style="color:#4ade80;font-size:11px">✔已投</span>' : '<span style="color:#94a3b8;font-size:11px">思考中</span>') : '<span style="color:#ef4444;font-size:11px">💫已出局</span>') +
        '</div>' +
        (canClick ? '<button class="vote-btn" onclick="HTT_GD.onVote(\'' + pid + '\')">投TA</button>' : '') +
        (myVote === pid ? '<span style="color:#facc15;font-size:12px;font-weight:bold">🎯已选</span>' : '') +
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
    if (cGrid) {
      var ch = "";
      for (var i = 0; i < CHAR_CATALOG.length; i++) {
        var c = CHAR_CATALOG[i];
        var sel = (state.myChar === c.key);
        ch += '<button class="char-chip' + (sel ? " sel" : "") + '" onclick="HTT_GD.onSelectChar(\'' + c.key + '\')">' + c.name + '</button>';
      }
      cGrid.innerHTML = ch;
    }
    var list = [];
    for (var pid in state.players) {
      if (!state.players[pid].isBot) list.push(state.players[pid].name + (pid === state.hostId ? " (房主)" : ""));
    }
    var st = document.getElementById("lobby-status");
    if (st) {
      st.textContent = (state.wsConnected ? ("🟢 已连新加坡节点 (" + state.pingMs + "ms) · 房间 #" + state.roomNum) : "⚪ 未连服务器（点【连接联机房】跨端同玩，或直接点【开始游戏】与 AI 部员开局）") +
        " | 当前真人: " + list.join("、");
    }
  }

  function addChatLog(sender, text) {
    state.chatLogs.push({ s: sender, t: text });
    if (state.chatLogs.length > 5) state.chatLogs.shift();
    var box = document.getElementById("chat-feed");
    if (!box) return;
    var h = "";
    for (var i = 0; i < state.chatLogs.length; i++) {
      h += '<div><b>' + state.chatLogs[i].s + ':</b> ' + state.chatLogs[i].t + '</div>';
    }
    box.innerHTML = h;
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

  // ── 12. Virtual Thumbstick Joystick + Keyboard Input ───────────────────────
  function initControls() {
    var zone = document.getElementById("joy-zone");
    var knob = document.getElementById("joy-knob");
    var activeTouch = null;
    var cx = 0, cy = 0, maxR = 44;

    function updateKnob(clientX, clientY) {
      var dx = clientX - cx, dy = clientY - cy;
      var d = Math.sqrt(dx * dx + dy * dy);
      if (d > maxR) { dx = (dx / d) * maxR; dy = (dy / d) * maxR; }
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
      knob.style.transform = "translate(0px,0px)";
      state.joyX = 0; state.joyZ = 0;
    }

    zone.addEventListener("touchstart", function (e) {
      e.preventDefault();
      var t = e.changedTouches[0];
      activeTouch = t.identifier;
      var rect = zone.getBoundingClientRect();
      cx = rect.left + rect.width / 2; cy = rect.top + rect.height / 2;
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
      updateKnob(e.clientX, e.clientY);
    });
    window.addEventListener("mousemove", function (e) { if (mouseDown) updateKnob(e.clientX, e.clientY); });
    window.addEventListener("mouseup", function () { if (mouseDown) { mouseDown = false; resetKnob(); } });

    window.addEventListener("keydown", function (e) { state.keys[e.keyCode] = true; });
    window.addEventListener("keyup", function (e) { state.keys[e.keyCode] = false; });

    // Quick phrase bar
    var qpBar = document.getElementById("quick-phrases");
    if (qpBar) {
      QUICK_PHRASES.forEach(function (ph) {
        var b = document.createElement("button");
        b.className = "qp-chip";
        b.textContent = ph;
        b.onclick = function () { window.HTT_GD.onSendChat(ph); };
        qpBar.appendChild(b);
      });
    }
  }

  // ── 13. Boot ───────────────────────────────────────────────────────────────
  window.addEventListener("load", function () {
    document.getElementById("inp-nick").value = state.myName;
    document.getElementById("inp-room").value = state.roomNum;
    document.getElementById("inp-ws").value = state.serverUrl;
    ensureMyPlayer();
    initRenderer();
    initControls();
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
