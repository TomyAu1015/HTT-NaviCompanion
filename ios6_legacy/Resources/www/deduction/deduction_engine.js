/* ============================================================================
 * 1:1 Goose Goose Duck × K-ON! — iOS 6-9 Legacy Strict ES5 & Low-Spec Engine
 * - Pre-Baked Authentic PSP Ho-kago Live!! 3D Cast (Zero WebGL / Zero Desktop Pets!)
 * - DPR <= 1 + Viewport-Sliced Floor Cache + Prop Culling + Cached 2D Raycast Shadows
 * - Unified Classic Touch + Mouse Floating Joystick (Zero PointerEvent!)
 * - 100% Cross-Platform Multiplayer Parity (wss://azusa.online/ddz convoy_GD_* & LAN)
 * - Full iOS 6-9 UIWebView Bridge Support (Safe Exit, Landscape, Native Char Voice)
 * ============================================================================ */
(function () {
  "use strict";

  var MAP = window.GGD_MAP;
  var DATA = window.GGD_DATA;
  DATA.ensureAllChibiSprites();

  var raf = window.requestAnimationFrame || window.webkitRequestAnimationFrame || function (fn) {
    return setTimeout(function () { fn(Date.now()); }, 16);
  };
  function nowPerfMs() {
    return (window.performance && window.performance.now) ? window.performance.now() : Date.now();
  }
  function hypot2(dx, dy) {
    return Math.sqrt(dx * dx + dy * dy);
  }
  function findRoomById(id) {
    for (var i = 0; i < MAP.ROOMS.length; i++) {
      if (MAP.ROOMS[i].id === id) return MAP.ROOMS[i];
    }
    return null;
  }

  // ── URL Params & LocalStorage Helpers ──
  function parseQuery() {
    var out = {};
    var q = (location.search || "").replace(/^\?/, "");
    if (!q) return out;
    var parts = q.split("&");
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].split("=");
      if (p[0]) out[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || "");
    }
    return out;
  }
  function lsGet(k, def) { try { var v = localStorage.getItem(k); return v !== null ? v : def; } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }

  var params = parseQuery();
  var initWs = params.ws || lsGet("htt_gd_ws", "wss://azusa.online/ddz");
  var initLan = (params.mode === "local" || params.mode === "lan") || (initWs.indexOf("ws://") === 0 && initWs.indexOf("azusa.online") === -1);
  var AI_DEFAULT_COINS = 1000;
  var initCoinsRaw = parseInt(params.qqCoins, 10);
  var initLocalCoins = !isNaN(initCoinsRaw) ? Math.max(0, initCoinsRaw) : (parseInt(lsGet("htt_cr_local_coins", "1000"), 10) || AI_DEFAULT_COINS);
  var initAnteRaw = parseInt(params.ante, 10);
  var initAnte = (!isNaN(initAnteRaw) && initAnteRaw > 0) ? initAnteRaw : 10;

  // ── WebAudio Synthesized GGD SFX (iOS 6-9 noteOn/start Compatible!) ──
  var audioCtx = null;
  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
    }
    if (audioCtx && audioCtx.state === "suspended" && audioCtx.resume) {
      try { audioCtx.resume(); } catch (e) {}
    }
  }
  function startOsc(osc, t) {
    if (osc.start) osc.start(t);
    else if (osc.noteOn) osc.noteOn(t);
  }
  function stopOsc(osc, t) {
    if (osc.stop) osc.stop(t);
    else if (osc.noteOff) osc.noteOff(t);
  }
  function playSfx(type) {
    if (!state.settings.sfxVol) return;
    ensureAudio();
    if (!audioCtx) return;
    try {
      var now = audioCtx.currentTime;
      var vol = (state.settings.masterVol / 100) * (state.settings.sfxVol / 100) * 0.25;
      if (vol <= 0.005) return;
      var osc = audioCtx.createOscillator();
      var g = audioCtx.createGain ? audioCtx.createGain() : audioCtx.createGainNode();
      osc.connect(g); g.connect(audioCtx.destination);
      if (type === "click") {
        osc.type = "triangle"; osc.frequency.setValueAtTime(520, now); osc.frequency.exponentialRampToValueAtTime(780, now + 0.06);
        g.gain.setValueAtTime(vol * 0.7, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        startOsc(osc, now); stopOsc(osc, now + 0.08);
      } else if (type === "kill") {
        osc.type = "sawtooth"; osc.frequency.setValueAtTime(240, now); osc.frequency.exponentialRampToValueAtTime(62, now + 0.24);
        g.gain.setValueAtTime(vol * 1.3, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        startOsc(osc, now); stopOsc(osc, now + 0.28);
      } else if (type === "alarm") {
        osc.type = "square"; osc.frequency.setValueAtTime(620, now); osc.frequency.setValueAtTime(460, now + 0.14); osc.frequency.setValueAtTime(640, now + 0.28);
        g.gain.setValueAtTime(vol * 1.0, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
        startOsc(osc, now); stopOsc(osc, now + 0.5);
      } else if (type === "task") {
        osc.type = "sine"; osc.frequency.setValueAtTime(523, now); osc.frequency.setValueAtTime(659, now + 0.08); osc.frequency.setValueAtTime(784, now + 0.16);
        g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        startOsc(osc, now); stopOsc(osc, now + 0.34);
      } else if (type === "egg") {
        osc.type = "triangle"; osc.frequency.setValueAtTime(440, now); osc.frequency.exponentialRampToValueAtTime(880, now + 0.22);
        g.gain.setValueAtTime(vol, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        startOsc(osc, now); stopOsc(osc, now + 0.3);
      }
    } catch (e) {}
  }

  var IOS6_CHAR_IDS = { yui: 1, mio: 2, ritsu: 3, mugi: 4, azusa: 5, ui: 1, sawako: 4, nodoka: 2 };
  function playNativeVoice(charKey, ev) {
    if (!state.settings.voiceVol) return;
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "voice", charKey: charKey, event: ev });
      } else if (window.HttDeductionBridge && window.HttDeductionBridge.playVoice) {
        window.HttDeductionBridge.playVoice(charKey, ev);
      } else if (state.platform === "ios6") {
        var cid = IOS6_CHAR_IDS[charKey] || 1;
        if (window.parent && window.parent !== window && window.parent.callNative) {
          window.parent.callNative("charvoice?id=" + cid);
        } else {
          var ifr = document.createElement("iframe");
          ifr.style.display = "none";
          ifr.src = "httlegacy://charvoice?id=" + cid;
          document.body.appendChild(ifr);
          setTimeout(function () { if (ifr.parentNode) ifr.parentNode.removeChild(ifr); }, 200);
        }
      }
    } catch (e) {}
  }

  // ── Authentic Pre-Baked PSP Ho-kago Live!! 3D Sprite Accessors (Zero Desktop Pets!) ──
  function getPspEntry(charKey) {
    return window.HTT_PSP_BAKER ? window.HTT_PSP_BAKER.get(charKey) : null;
  }
  function getAvatarUrl(charKey, preferFullBody) {
    var ent = getPspEntry(charKey);
    if (!ent) return "";
    return preferFullBody ? ent.idleUrl : ent.portraitUrl;
  }

  // ── Core Game State ──
  var savedCfg = {};
  try { savedCfg = JSON.parse(lsGet("htt_ggd_cfg", "{}")) || {}; } catch (e) {}

  var state = {
    phase: "lobby",
    myId: "p_" + Math.random().toString(36).slice(2, 8),
    myName: params.nick || lsGet("htt_gd_nick", "TOMY"),
    myChar: params.charKey || lsGet("htt_gd_char", "yui"),
    mySwatch: lsGet("htt_gd_swatch", "#f59e0b"),
    platform: params.plat || "ios6",
    roomNum: params.room || lsGet("htt_gd_room", String(104000 + Math.floor(Math.random() * 899))),
    hideCode: false,
    netMode: initLan ? "local" : "online",
    serverUrl: initLan ? "wss://azusa.online/ddz" : initWs,
    lanUrl: initLan ? initWs : lsGet("htt_gd_lan_ws", ""),
    ws: null,
    wsConnected: false,
    wsWasConnected: false,
    wsManualClose: false,
    wsRetryCount: 0,
    wsRetryTimer: null,
    wsPingTimer: null,
    wsGraceTimer: null,
    wsGraceActive: false,
    wsLastPongAt: 0,
    wsForegroundCheckTimer: null,
    lanHostActive: false,
    lanHostUrl: "",
    lanHostLocalUrl: "",
    lanRooms: [],
    lanScanning: false,

    rules: {
      targetPlayers: savedCfg.targetPlayers || 8,
      duckCount: savedCfg.duckCount || 2,
      neutralCount: savedCfg.neutralCount || 1,
      tasksPerPlayer: savedCfg.tasksPerPlayer || 4,
      enabledRoles: Object.keys(DATA.ROLES)
    },
    settings: {
      masterVol: savedCfg.masterVol !== undefined ? savedCfg.masterVol : 90,
      sfxVol: savedCfg.sfxVol !== undefined ? savedCfg.sfxVol : 75,
      voiceVol: savedCfg.voiceVol !== undefined ? savedCfg.voiceVol : 70,
      floatingJoy: savedCfg.floatingJoy !== undefined ? savedCfg.floatingJoy : true
    },

    players: {},
    bodies: [],
    myReady: false,
    startCountdown: 0,
    roundNum: 1,
    matchStartMs: 0,
    tasksTotal: 0,
    tasksDone: 0,
    myTasks: [],
    doorStates: {},
    sabotage: { type: null, endMs: 0, fireA: false, fireB: false, cooldownUntil: 0, originX: 0, originY: 0 },
    engineerPing: { x: 0, y: 0, until: 0 },

    killCd: 0,
    skillCd: 0,
    sabCd: 0,
    birdwatchOn: false,
    lookAngle: 0,
    astralActive: false,
    astralEndMs: 0,
    astralBodyX: 0,
    astralBodyY: 0,
    spectateMode: false,
    spectateTargetId: null,
    emergencyLeft: 1,

    matchGen: 0,
    meetingGen: 0,
    lastAiReplyText: "",
    lastAiReplyAt: 0,

    meeting: null,
    chatLog: [],
    unreadChat: 0,

    studyPapers: [],
    camera: { x: 550, y: 370, zoom: 1.0 },
    xp: parseInt(lsGet("htt_ggd_xp", "415"), 10) || 415,
    level: parseInt(lsGet("htt_ggd_lvl", "8"), 10) || 8,
    qqCoins: initLocalCoins,
    qqBound: params.qqBound === "1",
    qqUid: params.qqUid || "",
    ante: initAnte,
    matchSettled: false,
    matchHumanStartCount: 1,
    lastWinInfo: null,

    joy: { active: false, touchId: null, isMouse: false, dx: 0, dy: 0, ox: 0, oy: 0 },
    keys: {}
  };

  for (var sp = 0; sp < 10; sp++) {
    state.studyPapers.push({
      x: 1590 + Math.random() * 355,
      y: 185 + Math.random() * 335,
      rot: Math.random() * 6.28,
      vx: (Math.random() - 0.5) * 18,
      vy: (Math.random() - 0.5) * 12,
      vr: (Math.random() - 0.5) * 1.4
    });
  }

  function saveCfg() {
    lsSet("htt_ggd_cfg", JSON.stringify({
      targetPlayers: state.rules.targetPlayers,
      duckCount: state.rules.duckCount,
      neutralCount: state.rules.neutralCount,
      tasksPerPlayer: state.rules.tasksPerPlayer,
      masterVol: state.settings.masterVol,
      sfxVol: state.settings.sfxVol,
      voiceVol: state.settings.voiceVol,
      floatingJoy: state.settings.floatingJoy
    }));
  }

  var toastTimer = null;
  function showToast(msg, ms) {
    var el = document.getElementById("ggd-toast");
    if (!el) return;
    el.textContent = msg;
    el.style.display = "block";
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.display = "none"; }, ms || 2600);
  }

  function syncCoinBadges() {
    var txt = "🪙 " + state.qqCoins + " 金币";
    var lb = document.getElementById("lobby-coin-badge");
    if (lb) lb.textContent = txt;
    var hb = document.getElementById("hud-coin-badge");
    if (hb) hb.textContent = txt;
  }

  function applyDeductionCoinDelta(delta) {
    if (!delta) return;
    state.qqCoins = Math.max(0, (parseInt(state.qqCoins, 10) || 0) + delta);
    if (!state.qqBound) {
      lsSet("htt_cr_local_coins", state.qqCoins);
    }
    if (state.players[state.myId]) state.players[state.myId].coins = state.qqCoins;
    syncCoinBadges();
    try {
      if (window.parent && window.parent !== window && typeof window.parent.onDeductionCoinDelta === "function") {
        window.parent.onDeductionCoinDelta(delta);
      }
      if (state.qqBound && window.parent && window.parent !== window && typeof window.parent.callNative === "function") {
        setTimeout(function () { window.parent.callNative("qqcoinsrefresh"); }, 1200);
      }
    } catch (e) {}
  }

  function countRealHumansNow() {
    var n = 0;
    for (var k in state.players) {
      if (state.players.hasOwnProperty(k) && !state.players[k].isBot) n++;
    }
    return n;
  }

  function isMultiHumanActiveMatch() {
    return (state.phase !== "lobby" && state.phase !== "victory" && !state.matchSettled && state.matchHumanStartCount > 1 && countRealHumansNow() > 1);
  }

  function executeMidGameForfeit(isUnload) {
    if (!isMultiHumanActiveMatch()) return;
    state.matchSettled = true;
    var penalty = Math.max(1, state.ante || 10);
    applyDeductionCoinDelta(-penalty);
    sendWs("gd_forfeit", { name: state.myName, ante: penalty });
    if (!isUnload) {
      showToast("⚠️ 中途强退已判负，扣除 " + penalty + " 金币（AI不参与结算）");
    }
  }

  function makePlayer(id, name, charKey, swatch, isBot) {
    return {
      id: id,
      coins: isBot ? AI_DEFAULT_COINS : state.qqCoins,
      name: name,
      charKey: charKey || "yui",
      swatch: swatch || "#f59e0b",
      isBot: !!isBot,
      ready: !!isBot,
      alive: true,
      diedThisRound: false,
      role: "goose",
      x: 422,
      y: 442,
      vx: 0, vy: 0,
      dir: 1,
      animPhase: Math.random() * 6,
      hiddenIn: null,
      morphChar: "",
      morphName: "",
      morphUntil: 0,
      invisUntil: 0,
      swallowedBy: null,
      infected: false,
      bombUntil: 0,
      bombPlanter: null,
      eatenCount: 0,
      vigilanteUsed: false,
      assassinShots: 2,
      killedThisRound: false,
      tasksDone: 0,
      bubble: "",
      bubbleUntil: 0,
      lastSeenRoom: "准备大厅",
      ai: {
        personality: ["detective_mind", "buddy_walker", "quiet_grinder", "sneaky_assassin", "chaos_baiter"][Math.floor(Math.random() * 5)],
        path: [],
        waitUntil: 0,
        targetTask: null,
        killCd: 14 + Math.random() * 8,
        skillCd: 12 + Math.random() * 8,
        witnessLog: [],
        roomLog: [],
        lastMoveCheckX: 0,
        lastMoveCheckY: 0,
        stuckTime: 0
      }
    };
  }

  function ensureLobbyPlayers() {
    var lobbySpots = MAP.LOBBY_SPAWNS || [[422, 442], [412, 272], [716, 272], [724, 446], [442, 548], [734, 548], [344, 312], [744, 362]];
    if (!state.players[state.myId]) {
      state.players[state.myId] = makePlayer(state.myId, state.myName, state.myChar, state.mySwatch, false);
      var mySafe = MAP.resolveCircleCollision(lobbySpots[0][0], lobbySpots[0][1], 18, true, 0, null, false);
      state.players[state.myId].x = mySafe.x;
      state.players[state.myId].y = mySafe.y;
    }
    var me = state.players[state.myId];
    me.name = state.myName;
    me.charKey = state.myChar;
    me.swatch = state.mySwatch;

    var humans = 0;
    var existingBots = [];
    for (var k in state.players) {
      if (state.players[k].isBot) existingBots.push(k);
      else humans++;
    }
    var desiredBots = Math.max(0, state.rules.targetPlayers - humans);
    while (existingBots.length > desiredBots) {
      delete state.players[existingBots.pop()];
    }
    var usedChars = {};
    for (var k2 in state.players) usedChars[state.players[k2].charKey] = true;
    var botIdx = 1;
    while (existingBots.length < desiredBots) {
      var bid = "bot_" + botIdx++;
      if (state.players[bid]) continue;
      var pickChar = DATA.CHARACTERS[(existingBots.length + 1) % DATA.CHARACTERS.length];
      for (var ci = 0; ci < DATA.CHARACTERS.length; ci++) {
        if (!usedChars[DATA.CHARACTERS[ci].key]) { pickChar = DATA.CHARACTERS[ci]; break; }
      }
      usedChars[pickChar.key] = true;
      var sw = DATA.SWATCH_COLORS[(existingBots.length + 2) % DATA.SWATCH_COLORS.length].hex;
      var bp = makePlayer(bid, pickChar.name, pickChar.key, sw, true);
      var sp0 = lobbySpots[(existingBots.length + 1) % lobbySpots.length];
      var safeSp = MAP.resolveCircleCollision(sp0[0], sp0[1], 18, true, 0, null, false);
      bp.x = safeSp.x; bp.y = safeSp.y;
      bp.ai.waitUntil = Date.now() + 1400 + Math.random() * 2400;
      state.players[bid] = bp;
      existingBots.push(bid);
    }
    updateLobbyHud();
  }

  // ── Online & Face-to-Face LAN WebSocket Sync (100% 4-Platform Parity!) ──
  function wireRoomCode() {
    var clean = String(state.roomNum || "104826").replace(/[^a-zA-Z0-9_]/g, "");
    return "convoy_GD_" + (clean || "104826");
  }
  function sendWs(kind, payload) {
    if (!state.ws || state.ws.readyState !== 1) return;
    var msg = { kind: kind, roomCode: wireRoomCode(), senderPeerName: state.myName, senderCharId: 1, pid: state.myId };
    if (payload) {
      for (var k in payload) {
        if (payload.hasOwnProperty(k)) msg[k] = payload[k];
      }
    }
    try { state.ws.send(JSON.stringify(msg)); } catch (e) {}
  }
  function normalizeLanWsUrl(raw) {
    var s = String(raw || "").replace(/^\s+|\s+$/g, "");
    if (!s) return "";
    if (s.indexOf("ws://") === 0 || s.indexOf("wss://") === 0) return s;
    if (s.indexOf("http://") === 0) return "ws://" + s.slice(7);
    if (s.indexOf(":") === -1) return "ws://" + s + ":47810";
    return "ws://" + s;
  }
  function activeWsUrl() {
    if (state.netMode === "local") {
      if (state.lanHostActive && state.lanHostLocalUrl) return state.lanHostLocalUrl;
      return normalizeLanWsUrl(state.lanUrl);
    }
    return state.serverUrl || "wss://azusa.online/ddz";
  }
  function connectWs(isRetry) {
    if (state.wsRetryTimer) { clearTimeout(state.wsRetryTimer); state.wsRetryTimer = null; }
    if (state.wsForegroundCheckTimer) { clearTimeout(state.wsForegroundCheckTimer); state.wsForegroundCheckTimer = null; }
    disconnectWs(true);
    state.wsManualClose = false;
    if (!isRetry) state.wsRetryCount = 0;
    lsSet("htt_gd_nick", state.myName);
    lsSet("htt_gd_char", state.myChar);
    lsSet("htt_gd_room", state.roomNum);
    if (state.netMode === "online") {
      lsSet("htt_gd_ws", state.serverUrl);
      try {
        if (window.parent && window.parent !== window && typeof window.parent.callNative === "function" && state.serverUrl && state.serverUrl.indexOf("<VPS_DOMAIN>") < 0) {
          window.parent.callNative("savecrserver?payload=" + encodeURIComponent(JSON.stringify({ url: state.serverUrl })));
        }
      } catch (eSave) {}
    } else if (state.lanUrl) {
      lsSet("htt_gd_lan_ws", state.lanUrl);
    }

    var url = activeWsUrl();
    if (!url) { showToast("⚠️ 请先创建局域网房或填写房主地址"); return; }
    try {
      var ws = new WebSocket(url);
      state.ws = ws;
      ws.onopen = function () {
        if (state.ws !== ws) return;
        var hadGrace = !!state.wsGraceActive;
        if (state.wsGraceTimer) { clearTimeout(state.wsGraceTimer); state.wsGraceTimer = null; }
        state.wsGraceActive = false;
        state.wsConnected = true;
        state.wsWasConnected = true;
        state.wsRetryCount = 0;
        state.wsLastPongAt = Date.now();
        var meNow = state.players[state.myId];
        sendWs("gd_hello", {
          name: state.myName,
          charKey: state.myChar,
          swatch: state.mySwatch,
          ready: state.myReady,
          coins: state.qqCoins,
          reconnect: !!isRetry
        });
        if (isRetry || state.phase !== "lobby") {
          sendWs("gd_sync_req", {
            phase: state.phase,
            x: meNow ? Math.round(meNow.x) : 422,
            y: meNow ? Math.round(meNow.y) : 442
          });
        }
        sendWs("convoy_ping", { t: Date.now() });
        if (state.wsPingTimer) clearInterval(state.wsPingTimer);
        state.wsPingTimer = setInterval(function () {
          if (state.ws && state.ws.readyState === 1) {
            sendWs("convoy_ping", { t: Date.now() });
          }
        }, 20000);
        if (!isRetry) {
          pushChat("系统", "✅ 已连接" + (state.netMode === "local" ? "面对面局域网" : "在线跨端房") + " #" + state.roomNum, true);
          showToast("✅ 已连接房间 #" + state.roomNum);
        } else if (!hadGrace) {
          showToast("✅ 已自动重连房间 #" + state.roomNum);
        }
        updateLobbyHud();
      };
      ws.onmessage = function (ev) {
        if (state.ws !== ws) return;
        state.wsLastPongAt = Date.now();
        try { var obj = JSON.parse(ev.data); if (obj && obj.kind) handleWsMsg(obj); } catch (e) {}
      };
      ws.onclose = function () {
        if (state.ws !== ws) return;
        state.wsConnected = false;
        if (state.wsPingTimer) { clearInterval(state.wsPingTimer); state.wsPingTimer = null; }
        if (!state.wsManualClose && state.wsWasConnected) {
          // 4.5s silent grace window before surfacing disconnect UI; auto-reconnect with exponential backoff!
          if (!state.wsGraceActive && !state.wsGraceTimer) {
            state.wsGraceActive = true;
            state.wsGraceTimer = setTimeout(function () {
              state.wsGraceTimer = null;
              state.wsGraceActive = false;
              if (!state.wsConnected && !state.wsManualClose) {
                updateLobbyHud();
              }
            }, 4500);
          }
          if (state.wsRetryCount < 30) {
            state.wsRetryCount++;
            var backoff = Math.min(15000, Math.round(1100 * Math.pow(1.45, Math.min(state.wsRetryCount - 1, 6))));
            if (state.wsRetryTimer) clearTimeout(state.wsRetryTimer);
            state.wsRetryTimer = setTimeout(function () {
              state.wsRetryTimer = null;
              if (!state.wsManualClose) connectWs(true);
            }, backoff);
          }
        } else {
          updateLobbyHud();
        }
      };
      ws.onerror = function () {
        if (state.ws !== ws) return;
        state.wsConnected = false;
        if (!state.wsGraceActive && !state.wsWasConnected) updateLobbyHud();
      };
    } catch (e) {}
  }
  function disconnectWs(silent) {
    state.wsManualClose = !silent;
    if (state.wsRetryTimer) { clearTimeout(state.wsRetryTimer); state.wsRetryTimer = null; }
    if (state.wsPingTimer) { clearInterval(state.wsPingTimer); state.wsPingTimer = null; }
    if (state.wsForegroundCheckTimer) { clearTimeout(state.wsForegroundCheckTimer); state.wsForegroundCheckTimer = null; }
    if (!silent) {
      if (state.wsGraceTimer) { clearTimeout(state.wsGraceTimer); state.wsGraceTimer = null; }
      state.wsGraceActive = false;
      state.wsWasConnected = false;
    }
    if (state.ws) {
      var old = state.ws; state.ws = null;
      try {
        if (!silent && old.readyState === 1) {
          old.send(JSON.stringify({ kind: "gd_leave", roomCode: wireRoomCode(), pid: state.myId }));
          old.send(JSON.stringify({ kind: "leaveRoom", roomCode: wireRoomCode(), pid: state.myId }));
        }
        old.close();
      } catch (e) {}
    }
    state.wsConnected = false;
  }
  window.onAppForeground = function () {
    if (state.wsManualClose || !state.wsWasConnected) return;
    state.wsRetryCount = 0;
    if (state.wsRetryTimer) { clearTimeout(state.wsRetryTimer); state.wsRetryTimer = null; }
    if (!state.ws || state.ws.readyState !== 1) {
      state.wsGraceActive = true;
      if (state.wsGraceTimer) clearTimeout(state.wsGraceTimer);
      state.wsGraceTimer = setTimeout(function () {
        state.wsGraceTimer = null;
        state.wsGraceActive = false;
        if (!state.wsConnected && !state.wsManualClose) updateLobbyHud();
      }, 4500);
      connectWs(true);
      return;
    }
    var fgStart = Date.now();
    try {
      sendWs("convoy_ping", { t: fgStart });
      sendWs("gd_hello", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady, coins: state.qqCoins, reconnect: true });
      sendWs("gd_sync_req", { phase: state.phase });
    } catch (e) {
      connectWs(true);
      return;
    }
    if (state.wsForegroundCheckTimer) clearTimeout(state.wsForegroundCheckTimer);
    state.wsForegroundCheckTimer = setTimeout(function () {
      state.wsForegroundCheckTimer = null;
      if (state.wsManualClose || !state.wsWasConnected) return;
      if (state.wsLastPongAt < fgStart || !state.ws || state.ws.readyState !== 1) {
        connectWs(true);
      }
    }, 3000);
  };
  function stopNativeLan() {
    state.lanHostActive = false; state.lanScanning = false;
    try {
      if (window.HttDeductionBridge) {
        if (window.HttDeductionBridge.stopLanHost) window.HttDeductionBridge.stopLanHost();
        if (window.HttDeductionBridge.stopLanScan) window.HttDeductionBridge.stopLanScan();
      }
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "lan_host_stop" });
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "lan_scan_stop" });
      }
    } catch (e) {}
  }
  window.__httLanHostState = function (info) {
    if (typeof info === "string") { try { info = JSON.parse(info); } catch (e) { return; } }
    if (!info) return;
    state.lanHostActive = !!info.active;
    state.lanHostUrl = info.wsUrl || "";
    state.lanHostLocalUrl = info.localWsUrl || info.wsUrl || "";
    if (info.room) state.roomNum = String(info.room);
    if (state.lanHostActive && state.lanHostUrl) {
      state.netMode = "local"; state.lanUrl = state.lanHostUrl;
      showToast("🏠 面对面房已开启：" + state.lanHostUrl);
      connectWs(false);
    } else if (!state.lanHostActive && info.error) {
      showToast("⚠️ " + info.error, 3500);
    }
    updateLobbyHud();
    if (currentModalKind === "multiplayer") renderMultiplayerModal();
  };
  window.__httLanRoomsUpdated = function (rooms) {
    if (typeof rooms === "string") { try { rooms = JSON.parse(rooms); } catch (e) { rooms = []; } }
    state.lanRooms = Object.prototype.toString.call(rooms) === "[object Array]" ? rooms : [];
    if (currentModalKind === "multiplayer") renderMultiplayerModal();
  };
  window.__httForceResize = function (w, h) {
    resizeCanvas(w, h);
    resetJoyVisual();
  };
  // NOTE: NEVER trigger gd_forfeit or disconnect on visibilitychange, pagehide, blur, or beforeunload!
  // Forfeit ONLY executes when the user explicitly taps Exit Room and confirms.
  window.addEventListener("beforeunload", function () {
    stopNativeLan();
  }, false);

  function handleWsMsg(obj) {
    if (obj.kind === "convoy_pong") return;
    var pid = obj.pid;
    if (!pid || pid === state.myId) return;
    if (obj.kind === "gd_hello") {
      if (!state.players[pid]) {
        state.players[pid] = makePlayer(pid, obj.name || "轻音玩家", obj.charKey || "mio", obj.swatch || "#38bdf8", false);
        state.players[pid].coins = (typeof obj.coins === "number") ? obj.coins : AI_DEFAULT_COINS;
        pushChat("系统", (obj.name || "玩家") + " 加入游戏！", true);
        if (state.phase === "lobby") ensureLobbyPlayers();
      } else {
        state.players[pid].name = obj.name || state.players[pid].name;
        state.players[pid].charKey = obj.charKey || state.players[pid].charKey;
        state.players[pid].swatch = obj.swatch || state.players[pid].swatch;
        state.players[pid].ready = !!obj.ready;
        if (typeof obj.coins === "number") state.players[pid].coins = obj.coins;
      }
      sendWs("gd_hello_ack", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady, coins: state.qqCoins });
      updateLobbyHud();
    } else if (obj.kind === "gd_hello_ack") {
      if (!state.players[pid]) {
        state.players[pid] = makePlayer(pid, obj.name || "轻音玩家", obj.charKey || "mio", obj.swatch || "#38bdf8", false);
        state.players[pid].coins = (typeof obj.coins === "number") ? obj.coins : AI_DEFAULT_COINS;
        if (state.phase === "lobby") ensureLobbyPlayers();
      }
      state.players[pid].ready = !!obj.ready;
      if (typeof obj.coins === "number") state.players[pid].coins = obj.coins;
      updateLobbyHud();
    } else if (obj.kind === "gd_forfeit" || obj.kind === "gd_leave") {
      var leaving = state.players[pid];
      if (!leaving) return;
      if (state.phase === "lobby") {
        pushChat("系统", leaving.name + " 离开游戏！", true);
        delete state.players[pid];
        ensureLobbyPlayers();
      } else {
        leaving.alive = false;
        leaving.diedThisRound = true;
        pushChat("系统", "⚠️ " + leaving.name + " 中途强退离开对局！", true);
        if (!leaving.isBot && state.matchHumanStartCount > 1 && !state.matchSettled && state.phase !== "victory") {
          var remHumans = [];
          for (var hk in state.players) {
            if (state.players.hasOwnProperty(hk) && hk !== pid && !state.players[hk].isBot) remHumans.push(state.players[hk]);
          }
          if (remHumans.length > 0) {
            var pen = (obj.ante && obj.ante > 0) ? obj.ante : (state.ante || 10);
            var share = Math.max(1, Math.floor(pen / remHumans.length));
            leaving.coins = Math.max(0, (leaving.coins || AI_DEFAULT_COINS) - pen);
            for (var ri = 0; ri < remHumans.length; ri++) {
              if (remHumans[ri].id === state.myId) applyDeductionCoinDelta(share);
              else remHumans[ri].coins = (remHumans[ri].coins || AI_DEFAULT_COINS) + share;
            }
            showToast("🪙 " + leaving.name + " 中途强退判负，剩余真人平分 +" + share + " 金币！");
          }
        }
        checkVictoryConditions();
      }
    } else if (obj.kind === "gd_sync_req") {
      sendWs("gd_hello_ack", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady, coins: state.qqCoins });
      var meSync = state.players[state.myId];
      if (meSync) {
        sendWs("gd_pos", { x: Math.round(meSync.x), y: Math.round(meSync.y), dir: meSync.dir, vx: Math.round(meSync.vx), vy: Math.round(meSync.vy), hiddenIn: meSync.hiddenIn });
      }
    } else if (obj.kind === "gd_pos" && state.players[pid]) {
      var p = state.players[pid];
      p.x = obj.x; p.y = obj.y; p.dir = obj.dir || 1;
      p.vx = obj.vx || 0; p.vy = obj.vy || 0;
      p.hiddenIn = obj.hiddenIn || null;
    } else if (obj.kind === "gd_chat") {
      pushChat(obj.name || "玩家", obj.text || "", false, obj.charKey);
    } else if (obj.kind === "gd_vote" && state.meeting) {
      castVote(pid, obj.target);
    }
  }

  // ── Chat System ──
  function pushChat(senderName, text, isSys, charKey) {
    var entry = { sender: senderName, text: text, isSys: !!isSys, charKey: charKey || "yui", t: Date.now() };
    state.chatLog.push(entry);
    if (state.chatLog.length > 80) state.chatLog.shift();
    renderChatStreams();
  }

  function renderChatStreams() {
    var ids = ["meet-chat-stream", "float-chat-stream"];
    for (var s = 0; s < ids.length; s++) {
      var el = document.getElementById(ids[s]);
      if (!el) continue;
      var html = "";
      var start = Math.max(0, state.chatLog.length - 40);
      for (var i = start; i < state.chatLog.length; i++) {
        var c = state.chatLog[i];
        if (c.isSys) {
          html += '<div class="mc-sys">' + escHtml(c.text) + '</div>';
        } else {
          html += '<div class="mc-row">' +
            '<img class="mc-ava" src="' + getAvatarUrl(c.charKey) + '" />' +
            '<div class="mc-bubble-col">' +
            '<div class="mc-name">' + escHtml(c.sender) + '</div>' +
            '<div class="mc-bubble">' + escHtml(c.text) + '</div>' +
            '</div></div>';
        }
      }
      el.innerHTML = html;
      el.scrollTop = el.scrollHeight;
    }
  }

  function escHtml(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function triggerAiChatReplies(userText) {
    var now = Date.now();
    if (now - state.lastAiReplyAt < 1100) return;
    state.lastAiReplyAt = now;
    var bots = [];
    for (var k in state.players) {
      var p = state.players[k];
      if (p.isBot && (state.phase === "lobby" || p.alive)) bots.push(p);
    }
    if (!bots.length) return;
    var txt = String(userText || "").replace(/^\s+|\s+$/g, "");
    var mentionedBot = null;
    for (var i = 0; i < bots.length; i++) {
      var b = bots[i];
      var shortN = b.name.slice(-1);
      if (txt.indexOf(b.name) >= 0 || (shortN && txt.indexOf(shortN) >= 0)) { mentionedBot = b; break; }
    }
    var responder = mentionedBot || bots[Math.floor(Math.random() * bots.length)];
    var delay = 750 + Math.floor(Math.random() * 850);
    var genSnap = state.matchGen;
    var meetSnap = state.meetingGen;
    var phaseSnap = state.phase;
    setTimeout(function () {
      if (state.matchGen !== genSnap) return;
      if (phaseSnap === "lobby" && state.phase === "lobby") {
        var lobbyReplies = [
          "好呀！准备好了我们就直接开局吧♪",
          "这次我要在宅邸的桌球室先做任务！",
          "哈哈收到！大家快点绿色准备按钮吧~",
          "我选好轻音角色啦，随时发车！",
          "顺便去左下角换装间换个配色也很可爱哦♪"
        ];
        var pickL = [];
        for (var li = 0; li < lobbyReplies.length; li++) {
          if (lobbyReplies[li] !== state.lastAiReplyText) pickL.push(lobbyReplies[li]);
        }
        var repL = pickL[Math.floor(Math.random() * pickL.length)] || lobbyReplies[0];
        state.lastAiReplyText = repL;
        pushChat(responder.name, repL, false, responder.charKey);
        return;
      }
      if (state.phase !== "meeting" || state.meetingGen !== meetSnap || !state.meeting || !responder.alive) return;
      var rObj = DATA.ROLES[responder.role];
      var reply = "";
      var roomNow = responder.lastSeenRoom || "桌球室";
      if (mentionedBot && (txt.indexOf("投") >= 0 || txt.indexOf("狼") >= 0 || txt.indexOf("鸭") >= 0 || txt.indexOf("杀") >= 0 || txt.indexOf("疑") >= 0)) {
        if (rObj.faction === "neutral" && responder.role === "dodo") {
          reply = "哎呀别查我了，反正我刚才就在尸体附近晃悠，你们投我试试看嘛！";
        } else if (rObj.faction === "duck") {
          var other = bots[0];
          for (var bi = 0; bi < bots.length; bi++) {
            if (bots[bi].id !== responder.id && DATA.ROLES[bots[bi].role].faction === "goose") {
              other = bots[bi]; break;
            }
          }
          reply = "别冤枉好人！我一直在" + roomNow + "做任务，" + (other ? other.name + "刚才跑得飞快才可疑！" : "没去过现场！");
        } else {
          reply = "真不是我呀！我刚一直在" + roomNow + "老实做任务，我可以跟大家抱团走！";
        }
      } else if (txt.indexOf("在哪") >= 0 || txt.indexOf("位置") >= 0 || txt.indexOf("报位置") >= 0) {
        reply = "我在" + roomNow + "，刚做完手头的活就听到警报了。";
      } else if (txt.indexOf("跳过") >= 0 || txt.indexOf("过") >= 0) {
        reply = "同意先过一轮，目前信息还不够实锤，下轮大家结伴走吧。";
      } else if (txt.indexOf("谁") >= 0 || txt.indexOf("凶手") >= 0 || txt.indexOf("尸体") >= 0) {
        var suspect = pickMostSuspiciousForAi(responder);
        reply = suspect ? ("我觉得 " + suspect.name + " 动线很奇怪，刚才一直在偏僻房间转悠。") : ("我在" + roomNow + "没看见凶手，看看大家还有没有目击线索。");
      } else if (txt.indexOf("警长") >= 0 || txt.indexOf("好人") >= 0 || txt.indexOf("任务") >= 0) {
        reply = "收到！我暂且信你一次，那我们重点排查刚才落单的人。";
      } else {
        var generic = [
          "有道理！我刚才在" + roomNow + "也觉得气氛怪怪的。",
          "嗯嗯我记下了，大家投票前再看下宅邸地图核对路线！",
          "先听听大家报位置吧，我在" + roomNow + "没看到异常。",
          "了解！下一轮我们两两抱团走，别给鸭子落单机会。"
        ];
        var pickG = [];
        for (var gi = 0; gi < generic.length; gi++) {
          if (generic[gi] !== state.lastAiReplyText) pickG.push(generic[gi]);
        }
        reply = pickG[Math.floor(Math.random() * pickG.length)] || generic[0];
      }
      if (reply === state.lastAiReplyText) reply = "收到，" + responder.name + " 正在" + roomNow + "这边核对线索。";
      state.lastAiReplyText = reply;
      pushChat(responder.name, reply, false, responder.charKey);
    }, delay);
  }

  // ── Match Start & Role Assignment ──
  function startMatch() {
    state.matchGen++;
    state.meetingGen++;
    var myMatchGen = state.matchGen;
    closeModal();
    resetJoyVisual();
    state.keys = {};
    document.getElementById("float-chat-panel").classList.remove("show");
    document.getElementById("meeting-screen").classList.remove("show");
    document.getElementById("eject-screen").classList.remove("show");
    document.getElementById("victory-screen").classList.remove("show");
    document.getElementById("report-banner").classList.remove("show");
    document.getElementById("kill-splash").classList.remove("show");
    state.meeting = null;
    state.myReady = false;
    state.bodies = [];
    state.doorStates = {};
    state.sabotage = { type: null, endMs: 0, fireA: false, fireB: false, cooldownUntil: Date.now() + 14000, originX: 0, originY: 0 };
    state.engineerPing = { x: 0, y: 0, until: 0 };
    state.roundNum = 1;
    state.matchStartMs = Date.now();
    state.matchSettled = false;
    state.matchHumanStartCount = countRealHumansNow();
    syncCoinBadges();
    state.killCd = 12;
    state.skillCd = 10;
    state.sabCd = 14;
    state.birdwatchOn = false;
    state.astralActive = false;
    state.astralEndMs = 0;
    state.spectateMode = false;
    state.spectateTargetId = null;
    state.emergencyLeft = 1;

    var pids = Object.keys(state.players);
    var shuffled = pids.slice().sort(function () { return Math.random() - 0.5; });
    var duckPool = ["professional", "assassin", "morphling", "invisible", "cannibal", "demolitionist", "duck"].sort(function () { return Math.random() - 0.5; });
    var neutPool = ["vulture", "dodo", "pelican", "falcon", "pigeon"].sort(function () { return Math.random() - 0.5; });
    var goosePool = ["sheriff", "detective", "canadian", "celebrity", "engineer", "vigilante", "birdwatcher", "medium", "gravy", "astral", "goose"].sort(function () { return Math.random() - 0.5; });

    var nDucks = Math.min(Math.max(1, state.rules.duckCount), Math.max(1, Math.floor(pids.length / 3)));
    var nNeuts = Math.min(state.rules.neutralCount, Math.max(0, pids.length - nDucks - 3));

    var idx = 0;
    for (var d = 0; d < nDucks && idx < shuffled.length; d++, idx++) {
      state.players[shuffled[idx]].role = duckPool[d % duckPool.length];
    }
    for (var n = 0; n < nNeuts && idx < shuffled.length; n++, idx++) {
      state.players[shuffled[idx]].role = neutPool[n % neutPool.length];
    }
    for (var g = 0; idx < shuffled.length; g++, idx++) {
      state.players[shuffled[idx]].role = goosePool[g % goosePool.length];
    }

    var spawns = [
      [1150, 1155], [1260, 1155], [1345, 1150], [1040, 1155],
      [1425, 1145], [965, 1160],  [1230, 965],  [1040, 965],
      [1390, 965],  [1490, 1155], [880, 1155],  [1585, 1155]
    ];
    state.tasksTotal = 0;
    state.tasksDone = 0;
    for (var i = 0; i < pids.length; i++) {
      var p = state.players[pids[i]];
      var sp0 = spawns[i % spawns.length];
      p.x = sp0[0]; p.y = sp0[1];
      p.vx = 0; p.vy = 0;
      p.alive = true;
      p.diedThisRound = false;
      p.hiddenIn = null;
      p.morphChar = ""; p.morphName = ""; p.morphUntil = 0;
      p.invisUntil = 0;
      p.swallowedBy = null;
      p.infected = false;
      p.bombUntil = 0; p.bombPlanter = null;
      p.eatenCount = 0;
      p.vigilanteUsed = false;
      p.assassinShots = 2;
      p.killedThisRound = false;
      p.tasksDone = 0;
      p.lastSeenRoom = "走廊";
      p.ai.path = [];
      p.ai.targetTask = null;
      p.ai.witnessLog = [];
      p.ai.roomLog = [];
      p.ai.waitUntil = Date.now() + 1800 + Math.random() * 1400;
      p.ai.killCd = 15 + Math.random() * 9;
      if (DATA.ROLES[p.role].faction === "goose") {
        state.tasksTotal += state.rules.tasksPerPlayer;
      }
    }

    var shuffledTasks = MAP.TASK_SPOTS.slice().sort(function () { return Math.random() - 0.5; });
    state.myTasks = [];
    for (var ti = 0; ti < state.rules.tasksPerPlayer && ti < shuffledTasks.length; ti++) {
      var tk0 = shuffledTasks[ti];
      state.myTasks.push({ id: tk0.id, game: tk0.game, title: tk0.title, room: tk0.room, x: tk0.x, y: tk0.y, done: false });
    }

    var toastEl = document.getElementById("ggd-toast");
    if (toastEl) toastEl.style.display = "none";
    state.phase = "reveal";
    document.getElementById("lobby-hud").classList.add("hidden");
    document.getElementById("game-hud").classList.remove("show");
    var me = state.players[state.myId];
    var r = DATA.ROLES[me.role] || DATA.ROLES.goose;
    document.getElementById("rs-mode").textContent = "游戏模式：经典版 · 鹅鸭杀宅邸";
    var rsTitle = document.getElementById("rs-title");
    rsTitle.textContent = r.name;
    rsTitle.style.color = r.color;
    document.getElementById("rs-desc").textContent = r.desc;
    document.getElementById("rs-sprite").src = getAvatarUrl(me.charKey, true);
    document.getElementById("role-splash").classList.add("show");
    playSfx("task");
    playNativeVoice(me.charKey, "start");

    pushChat("系统", "新游戏开始！鹅鸭杀宅邸上层全员已就位。", true);

    setTimeout(function () {
      if (state.phase !== "reveal" || state.matchGen !== myMatchGen) return;
      document.getElementById("role-splash").classList.remove("show");
      state.phase = "playing";
      document.getElementById("game-hud").classList.add("show");
      syncJoystickVisibility();
      state.camera.x = me.x;
      state.camera.y = me.y;
      updateInGameHud();
    }, 2800);
    syncJoystickVisibility();
  }

  function executeKill(killer, victim, opts) {
    if (!victim || !victim.alive) return;
    opts = opts || {};
    var vr = DATA.ROLES[victim.role];

    if (victim.role === "gravy" && !opts.ignoreGravy) {
      var witnesses = 0;
      for (var k in state.players) {
        var o = state.players[k];
        if (o.alive && o.id !== killer.id && o.id !== victim.id && !o.swallowedBy && hypot2(o.x - victim.x, o.y - victim.y) < 235) {
          witnesses++;
        }
      }
      if (witnesses > 0) {
        if (killer.id === state.myId) showToast("💰 目标是肉汁！有其他玩家在场时无法击杀！");
        return;
      }
    }

    if (killer.role === "sheriff" && vr.faction === "goose" && !opts.isBomb) {
      victim.alive = false; victim.diedThisRound = true;
      killer.alive = false; killer.diedThisRound = true;
      if (victim.id === state.myId || killer.id === state.myId) {
        state.birdwatchOn = false; state.astralActive = false;
      }
      spawnBody(victim, false);
      spawnBody(killer, false);
      if (killer.id === state.myId || victim.id === state.myId) {
        showKillCutscene(killer, victim);
        showToast("⭐ 警长误杀了鹅，两人同归于尽！");
      }
      checkVictoryConditions();
      return;
    }

    victim.alive = false;
    victim.diedThisRound = true;
    killer.killedThisRound = true;
    if (victim.id === state.myId) {
      state.birdwatchOn = false; state.astralActive = false;
    }
    if (state.spectateMode && state.spectateTargetId === victim.id) {
      if (window.HTT_GD) window.HTT_GD.onCycleSpectate();
    }
    if (killer.role === "vigilante") killer.vigilanteUsed = true;

    if (victim.role === "pelican") {
      for (var pk in state.players) {
        if (state.players[pk].swallowedBy === victim.id) {
          state.players[pk].swallowedBy = null;
          state.players[pk].x = victim.x; state.players[pk].y = victim.y;
        }
      }
    }

    var hiddenToGeese = (killer.role === "professional");
    spawnBody(victim, hiddenToGeese);

    if (victim.id === state.myId || killer.id === state.myId) {
      showKillCutscene(killer, victim);
      playSfx("kill");
    }

    if (victim.role === "celebrity") {
      var me = state.players[state.myId];
      if (me && DATA.ROLES[me.role].faction === "goose") {
        showToast("🌟 网红警报：" + victim.name + " 刚刚遇害了！", 4000);
        playSfx("alarm");
      }
    }

    if (victim.role === "canadian" && !opts.isBomb && killer.alive) {
      var cgGen = state.matchGen;
      setTimeout(function () {
        if (state.matchGen === cgGen && state.phase === "playing" && killer.alive) {
          startMeeting(killer, "发现了加拿大鹅 " + victim.name + " 的尸体（自动报警）", true);
        }
      }, 1100);
    }

    checkVictoryConditions();
  }

  function spawnBody(victim, hiddenToGeese) {
    var rm = MAP.getRoomAt(victim.x, victim.y, false);
    state.bodies.push({
      id: "body_" + victim.id + "_" + Date.now(),
      pid: victim.id,
      name: victim.name,
      charKey: victim.charKey,
      swatch: victim.swatch,
      x: victim.x,
      y: victim.y,
      roomName: rm.name,
      hiddenToGeese: !!hiddenToGeese,
      reported: false
    });
  }

  function showKillCutscene(killer, victim) {
    document.getElementById("ks-killer-img").src = getAvatarUrl(killer.charKey, true);
    document.getElementById("ks-killer-name").textContent = killer.name;
    document.getElementById("ks-victim-img").src = getAvatarUrl(victim.charKey, true);
    document.getElementById("ks-victim-name").textContent = victim.name;
    var el = document.getElementById("kill-splash");
    el.classList.add("show");
    setTimeout(function () { el.classList.remove("show"); }, 1450);
  }

  function checkVictoryConditions() {
    if (state.phase !== "playing" && state.phase !== "meeting" && state.phase !== "eject") return false;
    var aliveGoose = 0, aliveDuck = 0, aliveFalcon = 0, alivePelican = 0, aliveTotal = 0;
    var pigeonAlive = null;
    for (var k in state.players) {
      var p = state.players[k];
      if (!p.alive || p.swallowedBy) continue;
      aliveTotal++;
      var f = DATA.ROLES[p.role].faction;
      if (f === "goose") aliveGoose++;
      else if (f === "duck") aliveDuck++;
      if (p.role === "falcon") aliveFalcon++;
      if (p.role === "pelican") alivePelican++;
      if (p.role === "pigeon") pigeonAlive = p;
      if (p.role === "vulture" && p.eatenCount >= 2) {
        triggerVictory("neutral", "秃鹫 胜利", p.name + " 吃掉了 2 具尸体大获全胜！", [p]);
        return true;
      }
    }
    if (pigeonAlive && aliveTotal > 1) {
      var allInf = true;
      for (var k2 in state.players) {
        var o = state.players[k2];
        if (o.alive && !o.swallowedBy && o.id !== pigeonAlive.id && !o.infected) { allInf = false; break; }
      }
      if (allInf) {
        triggerVictory("neutral", "鸽子 胜利", pigeonAlive.name + " 在本回合感染了全场玩家！", [pigeonAlive]);
        return true;
      }
    }
    if (state.tasksTotal > 0 && state.tasksDone >= state.tasksTotal) {
      triggerVictory("goose", "鹅 胜利", "所有宅邸任务已 100% 完成！", getFactionPlayers("goose"));
      return true;
    }
    if (aliveFalcon > 0 && aliveTotal <= 2 && aliveDuck === 0) {
      triggerVictory("neutral", "猎鹰 胜利", "猎鹰笑到最后统治了宅邸！", getRolePlayers("falcon"));
      return true;
    }
    if (alivePelican > 0 && aliveTotal <= 1) {
      triggerVictory("neutral", "鹈鹕 胜利", "鹈鹕吞噬了所有竞争对手！", getRolePlayers("pelican"));
      return true;
    }
    if (aliveDuck > 0 && aliveFalcon === 0 && aliveDuck >= (aliveTotal - aliveDuck)) {
      triggerVictory("duck", "鸭子 胜利", "鸭子阵营掌控了鹅鸭杀宅邸！", getFactionPlayers("duck"));
      return true;
    }
    if (aliveDuck === 0 && aliveFalcon === 0 && alivePelican === 0) {
      triggerVictory("goose", "鹅 胜利", "所有鸭子与危险分子已被成功放逐！", getFactionPlayers("goose"));
      return true;
    }
    return false;
  }

  function getFactionPlayers(fac) {
    var out = [];
    for (var k in state.players) if (DATA.ROLES[state.players[k].role].faction === fac) out.push(state.players[k]);
    return out;
  }
  function getRolePlayers(rid) {
    var out = [];
    for (var k in state.players) if (state.players[k].role === rid) out.push(state.players[k]);
    return out;
  }

  function triggerVictory(winClass, title, sub, winners) {
    if (state.phase === "victory") return;
    state.meetingGen++;
    closeModal();
    resetJoyVisual();
    document.getElementById("meeting-screen").classList.remove("show");
    document.getElementById("eject-screen").classList.remove("show");
    document.getElementById("report-banner").classList.remove("show");
    document.getElementById("game-hud").classList.remove("show");
    state.meeting = null;
    state.phase = "victory";
    syncJoystickVisibility();
    var wIds = {};
    var wArr = winners || [];
    for (var wj = 0; wj < wArr.length; wj++) {
      if (wArr[wj] && wArr[wj].id) wIds[wArr[wj].id] = true;
    }
    state.lastWinInfo = { winClass: winClass, title: title, sub: sub, winnerIds: wIds, submitted: false };

    var vs = document.getElementById("victory-screen");
    vs.className = "show win-" + winClass;
    document.getElementById("vic-title").textContent = title;
    document.getElementById("vic-sub").textContent = sub;

    var rosterHtml = "";
    for (var k in state.players) {
      var p = state.players[k];
      var r = DATA.ROLES[p.role];
      var pCoins = p.isBot ? AI_DEFAULT_COINS : (p.id === state.myId ? state.qqCoins : (p.coins || AI_DEFAULT_COINS));
      rosterHtml += '<div class="vic-chip"><img src="' + getAvatarUrl(p.charKey) + '" />' +
        '<div class="vn">' + escHtml(p.name) + '</div>' +
        '<div class="vr" style="color:' + r.color + '">' + escHtml(r.name) + '</div>' +
        '<div style="font-size:9px;color:#fde047">🪙' + pCoins + '金币</div></div>';
    }
    document.getElementById("vic-roster").innerHTML = rosterHtml;

    var winHtml = "";
    var wList = (winners || []).slice(0, 5);
    for (var wi = 0; wi < wList.length; wi++) {
      var w = wList[wi];
      winHtml += '<div class="vic-win-item">' +
        '<div style="font-size:11px;font-weight:bold;color:#fef08a">' + escHtml(w.name) + '</div>' +
        '<img src="' + getAvatarUrl(w.charKey, true) + '" /></div>';
    }
    document.getElementById("vic-winners").innerHTML = winHtml;
    playSfx("task");
    playNativeVoice(state.myChar, "win");
  }

  // ── Meeting Flow ──
  function startMeeting(caller, reasonText, isBodyReport) {
    if (state.phase === "meeting" || state.phase === "victory" || state.phase === "lobby") return;
    state.meetingGen++;
    var myMeetGen = state.meetingGen;
    var myMatchGen = state.matchGen;
    closeModal();
    resetJoyVisual();
    DATA.stopActiveMiniGame();
    document.getElementById("float-chat-panel").classList.remove("show");

    if (state.sabotage.type === "fire" || state.sabotage.type === "doors") {
      state.sabotage.type = null;
      state.sabotage.endMs = 0;
      state.sabotage.fireA = false;
      state.sabotage.fireB = false;
    }
    state.doorStates = {};
    state.birdwatchOn = false;
    if (state.astralActive && state.players[state.myId]) {
      state.astralActive = false;
      state.players[state.myId].x = state.astralBodyX;
      state.players[state.myId].y = state.astralBodyY;
    }

    for (var k in state.players) {
      var p = state.players[k];
      if (p.swallowedBy) {
        p.alive = false; p.diedThisRound = true; p.swallowedBy = null;
      }
      p.hiddenIn = null;
      p.infected = false;
      p.bombUntil = 0;
    }

    document.getElementById("rb-ava").src = getAvatarUrl(caller ? caller.charKey : state.myChar, true);
    document.getElementById("rb-text").textContent = isBodyReport ? "发现鸟类尸体" : "召开紧急会议";
    document.getElementById("report-banner").classList.add("show");
    playSfx("alarm");
    playNativeVoice(caller ? caller.charKey : state.myChar, "meeting");

    var lastBody = state.bodies.length ? state.bodies[state.bodies.length - 1] : null;
    state.bodies = [];

    setTimeout(function () {
      document.getElementById("report-banner").classList.remove("show");
      if (state.matchGen !== myMatchGen || state.meetingGen !== myMeetGen) return;
      if (checkVictoryConditions()) return;

      state.phase = "meeting";
      syncJoystickVisibility();
      state.meeting = {
        callerId: caller ? caller.id : state.myId,
        reason: reasonText,
        stage: "opening",
        stageStart: Date.now(),
        openingSec: 4,
        discussSec: 16,
        voteSec: 24,
        selectedTarget: null,
        votes: {},
        aiChatQueue: [],
        revealed: false
      };

      pushChat("系统", "📢 " + (caller ? caller.name : "玩家") + " " + reasonText, true);
      scheduleAiMeetingSpeech(caller, lastBody, myMatchGen, myMeetGen);

      for (var fk in state.players) {
        if (state.players[fk].alive && state.players[fk].role === "falcon") {
          state.meeting.votes[fk] = "skip";
        }
      }

      document.getElementById("meeting-screen").classList.add("show");
      renderMeetingGrid();
      renderChatStreams();
    }, 1500);
  }

  function pickMostSuspiciousForAi(aiPlayer) {
    var cands = [];
    for (var k in state.players) {
      var p = state.players[k];
      if (!p.alive || p.id === aiPlayer.id) continue;
      var score = Math.random() * 2;
      if (p.killedThisRound) score += 2.6;
      if (DATA.ROLES[aiPlayer.role].faction === "duck" && DATA.ROLES[p.role].faction === "duck") score -= 10;
      cands.push({ p: p, s: score });
    }
    cands.sort(function (a, b) { return b.s - a.s; });
    return cands.length ? cands[0].p : null;
  }

  function scheduleAiMeetingSpeech(caller, lastBody, genSnap, meetSnap) {
    var aliveBots = [];
    for (var k in state.players) if (state.players[k].isBot && state.players[k].alive) aliveBots.push(state.players[k]);
    aliveBots.sort(function () { return Math.random() - 0.5; });
    var count = Math.min(4, aliveBots.length);
    for (var i = 0; i < count; i++) {
      (function (bot, delay) {
        setTimeout(function () {
          if (state.matchGen !== genSnap || state.meetingGen !== meetSnap || state.phase !== "meeting" || !bot.alive) return;
          var r = DATA.ROLES[bot.role];
          var room = bot.lastSeenRoom || "桌球室";
          var line = "";
          if (caller && bot.id === caller.id && lastBody) {
            line = "尸体在【" + lastBody.roomName + "】，我路过的时候刚好看到了 " + lastBody.name + "！";
          } else if (r.faction === "duck") {
            var frame = pickMostSuspiciousForAi(bot);
            line = "我一直在【" + room + "】做任务，刚才好像看到 " + (frame ? frame.name : "有人") + " 往那边跑。";
          } else if (bot.role === "dodo") {
            line = "呃…其实我刚从现场路过，你们千万别投我哦！";
          } else if (bot.role === "medium") {
            var ghosts = 0; for (var gk in state.players) if (!state.players[gk].alive) ghosts++;
            line = "我是通灵者，目前感知到宅邸里已经有 " + ghosts + " 只幽灵了。";
          } else if (bot.role === "detective") {
            var sus = pickMostSuspiciousForAi(bot);
            line = sus && sus.killedThisRound ? ("我是侦探！我查验到 " + sus.name + " 本轮动过手！") : ("我在【" + room + "】做任务，大家先报下位置吧。");
          } else {
            line = "我在【" + room + "】做任务，没有看到异常，谁在案发房间附近？";
          }
          pushChat(bot.name, line, false, bot.charKey);
        }, delay);
      })(aliveBots[i], 2800 + i * 2600);
    }
  }

  function checkAllVoted() {
    if (!state.meeting || state.meeting.stage !== "voting") return;
    var allVoted = true;
    for (var k in state.players) {
      if (state.players[k].alive && !state.meeting.votes[k]) { allVoted = false; break; }
    }
    if (allVoted) beginMeetingTally();
  }

  function castVote(voterId, targetId) {
    if (!state.meeting || state.meeting.stage !== "voting") return;
    var voter = state.players[voterId];
    if (!voter || !voter.alive) return;
    if (state.meeting.votes[voterId]) return;
    state.meeting.votes[voterId] = targetId;
    if (voterId === state.myId) {
      playSfx("click");
      sendWs("gd_vote", { target: targetId });
      state.meeting.selectedTarget = null;
    }
    renderMeetingGrid();
    checkAllVoted();
  }

  function beginMeetingTally() {
    if (!state.meeting || state.meeting.stage === "tally") return;
    state.meeting.stage = "tally";
    state.meeting.stageStart = Date.now();
    state.meeting.revealed = true;
    renderMeetingGrid();
    var genSnap = state.matchGen, meetSnap = state.meetingGen;
    setTimeout(function () {
      if (state.matchGen !== genSnap || state.meetingGen !== meetSnap) return;
      resolveMeetingVotes();
    }, 3600);
  }

  function resolveMeetingVotes() {
    if (!state.meeting) return;
    var counts = { skip: 0 };
    for (var voter in state.meeting.votes) {
      var t = state.meeting.votes[voter];
      counts[t] = (counts[t] || 0) + 1;
    }
    var topId = "skip", topV = counts.skip || 0, tie = false;
    for (var tid in counts) {
      if (tid === "skip") continue;
      if (counts[tid] > topV) { topV = counts[tid]; topId = tid; tie = false; }
      else if (counts[tid] === topV && topV > 0) { tie = true; }
    }

    document.getElementById("meeting-screen").classList.remove("show");
    state.meeting = null;
    state.phase = "eject";

    var ejectText = "大家暂时……安全。[跳过]";
    var dodoWinner = null;
    if (tie) {
      ejectText = "大家暂时……安全。[平票]";
    } else if (topId !== "skip" && state.players[topId] && state.players[topId].alive) {
      var ej = state.players[topId];
      ej.alive = false;
      ejectText = ej.name + " 被放逐了。";
      if (ej.role === "dodo") dodoWinner = ej;
    }

    for (var rk in state.players) {
      state.players[rk].diedThisRound = false;
      state.players[rk].killedThisRound = false;
      state.players[rk].infected = false;
    }
    state.roundNum++;

    document.getElementById("eject-text").textContent = ejectText;
    document.getElementById("eject-screen").classList.add("show");
    var ejMatchGen = state.matchGen;
    var ejMeetGen = state.meetingGen;

    setTimeout(function () {
      document.getElementById("eject-screen").classList.remove("show");
      if (state.matchGen !== ejMatchGen || state.meetingGen !== ejMeetGen) return;
      if (dodoWinner) {
        triggerVictory("neutral", "呆呆鸟 胜利", dodoWinner.name + " 成功骗票被放逐！", [dodoWinner]);
        return;
      }
      if (checkVictoryConditions()) return;
      state.phase = "playing";
      syncJoystickVisibility();
      state.killCd = Math.max(state.killCd, 12);
      var idx = 0;
      var spots = [[1150, 1155], [1260, 1155], [1345, 1150], [1040, 1155], [1425, 1145], [965, 1160], [1230, 965], [1040, 965], [1390, 965], [1490, 1155]];
      for (var k in state.players) {
        if (state.players[k].alive) {
          var s = spots[idx++ % spots.length];
          state.players[k].x = s[0]; state.players[k].y = s[1];
          state.players[k].ai.path = [];
        }
      }
      updateInGameHud();
    }, 2900);
  }

  function renderMeetingGrid() {
    var grid = document.getElementById("meet-grid");
    if (!grid || !state.meeting) return;
    var me = state.players[state.myId];
    var canVote = state.meeting.stage === "voting" && me && me.alive && !state.meeting.votes[state.myId] && me.role !== "falcon";
    var isAssassin = me && me.alive && me.role === "assassin" && me.assassinShots > 0 && (state.meeting.stage === "discuss" || state.meeting.stage === "voting");

    var skipBtn = document.getElementById("btn-meet-skip");
    if (skipBtn) {
      skipBtn.disabled = !canVote;
      skipBtn.className = (state.meeting.votes[state.myId] === "skip") ? "voted" : "";
      if (state.meeting.revealed) {
        var skipCnt = 0;
        for (var sk in state.meeting.votes) if (state.meeting.votes[sk] === "skip") skipCnt++;
        skipBtn.textContent = "跳过 (" + skipCnt + ")";
      } else {
        skipBtn.textContent = state.meeting.votes[state.myId] === "skip" ? "已跳过 ✓" : "跳过";
      }
    }

    var votersByTarget = {};
    if (state.meeting.revealed) {
      for (var vk in state.meeting.votes) {
        var tgt = state.meeting.votes[vk];
        if (!votersByTarget[tgt]) votersByTarget[tgt] = [];
        votersByTarget[tgt].push(state.players[vk]);
      }
    }

    var pids = Object.keys(state.players);
    var html = "";
    for (var i = 0; i < pids.length; i++) {
      var p = state.players[pids[i]];
      var sel = state.meeting.selectedTarget === p.id;
      var voted = !!state.meeting.votes[p.id];
      var isSelf = p.id === state.myId;
      var cls = "m-card" + (!p.alive ? " dead" : "") + (sel ? " selected" : "");
      html += '<div class="' + cls + '" onclick="HTT_GD.onSelectMeetCard(\'' + p.id + '\')">';
      html += '<div class="m-card-top">' +
        '<img class="m-card-ava" src="' + getAvatarUrl(p.charKey) + '" />' +
        '<div class="m-card-info">' +
        '<div class="m-card-name">' + escHtml(p.name) + (isSelf ? ' (你)' : '') + '</div>' +
        '<div class="m-card-sub">' + (p.alive ? '存活' : (p.diedThisRound ? '本轮遇害' : '已阵亡')) + '</div>' +
        '</div></div>';

      if (!p.alive) {
        html += '<div class="m-card-x' + (p.diedThisRound ? ' new-dead' : '') + '">✕</div>';
      } else if (voted && !state.meeting.revealed) {
        html += '<div class="m-voted-check">✓</div>';
      }

      if (p.alive && sel && canVote) {
        html += '<div class="m-confirm-bar">' +
          '<button class="m-vote-ok" onclick="event.stopPropagation();HTT_GD.onVote(\'' + p.id + '\')" title="确认投票">✓</button>' +
          '<button class="m-vote-no" onclick="event.stopPropagation();HTT_GD.onSelectMeetCard(null)" title="取消">✕</button>' +
          (isAssassin && !isSelf ? '<button class="m-sniper-btn" onclick="event.stopPropagation();HTT_GD.onOpenAssassinGuess(\'' + p.id + '\')" title="刺客猜身份狙击">🎯</button>' : '') +
          '</div>';
      } else if (p.alive && isAssassin && !isSelf && !sel) {
        html += '<div class="m-confirm-bar"><button class="m-sniper-btn" onclick="event.stopPropagation();HTT_GD.onOpenAssassinGuess(\'' + p.id + '\')" title="刺客狙击">🎯</button></div>';
      }

      if (state.meeting.revealed && votersByTarget[p.id]) {
        html += '<div class="m-voters-row">';
        var vList = votersByTarget[p.id];
        for (var vi = 0; vi < vList.length; vi++) {
          var vp = vList[vi];
          if (vp) html += '<img class="m-voter-mini" src="' + getAvatarUrl(vp.charKey) + '" title="' + escHtml(vp.name) + '" />';
        }
        html += '</div>';
      }
      html += '</div>';
    }
    grid.innerHTML = html;
  }

  // ── HUD Updaters ──
  function updateLobbyHud() {
    var count = Object.keys(state.players).length;
    var codeEl = document.getElementById("lobby-code-txt");
    if (codeEl) codeEl.textContent = state.hideCode ? "••••••" : state.roomNum;
    var cntEl = document.getElementById("lobby-count-txt");
    if (cntEl) cntEl.textContent = count + "/16";
    var badgeEl = document.getElementById("lobby-players-badge");
    if (badgeEl) badgeEl.textContent = String(count);
    syncCoinBadges();
    var netEl = document.getElementById("lobby-net-badge");
    if (netEl) {
      var showConnected = state.wsConnected || state.wsGraceActive;
      netEl.textContent = showConnected
        ? (state.netMode === "local" ? "📡 局域网已连" : "🌐 在线已连")
        : "🌐 在线 / 局域网联机";
    }
    var rBtn = document.getElementById("btn-lobby-ready");
    if (rBtn) {
      if (state.myReady) {
        rBtn.classList.add("is-ready");
        rBtn.innerHTML = "准备！ ✓ 开始";
      } else {
        rBtn.classList.remove("is-ready");
        rBtn.innerHTML = "准备？";
      }
    }
  }

  function updateInGameHud() {
    var me = state.players[state.myId];
    if (!me) return;
    var r = DATA.ROLES[me.role] || DATA.ROLES.goose;
    var emb = document.getElementById("hud-role-emblem");
    emb.textContent = me.alive ? r.badge : "👻";
    emb.style.borderColor = r.color;
    var rName = document.getElementById("hud-role-name");
    rName.textContent = me.alive ? r.name : (state.spectateMode ? "观战中..." : r.name + " (幽灵)");
    rName.style.color = me.alive ? r.color : "#94a3b8";

    var pct = state.tasksTotal > 0 ? Math.min(100, Math.round((state.tasksDone / state.tasksTotal) * 100)) : 0;
    document.getElementById("duties-prog-fill").style.width = pct + "%";
    document.getElementById("duties-title").textContent = "职责 (" + pct + "%)";

    var listHtml = "";
    if (me.role === "vulture") {
      listHtml += '<div class="duty-item" style="color:#fde047">🦅 已吃尸体：' + me.eatenCount + '/2</div>';
    }
    for (var i = 0; i < state.myTasks.length; i++) {
      var tk = state.myTasks[i];
      var prefix = r.fakeTasks ? "[伪造的] " : "";
      var rmObj = findRoomById(tk.room);
      var rmName = rmObj ? rmObj.name : "";
      listHtml += '<div class="duty-item' + (tk.done ? ' done' : (r.fakeTasks ? ' fake' : '')) + '">' +
        (tk.done ? "✓ " : "• ") + prefix + escHtml(tk.title) + (rmName ? " (" + rmName + ")" : "") + '</div>';
    }
    document.getElementById("duties-list").innerHTML = listHtml;

    var curRoom = MAP.getRoomAt(me.x, me.y, false);
    document.getElementById("hud-room-name").textContent = curRoom ? curRoom.name : "宅邸";

    var sabEl = document.getElementById("sab-banner");
    if (state.sabotage.type === "fire") {
      var rem = Math.max(0, Math.ceil((state.sabotage.endMs - Date.now()) / 1000));
      sabEl.style.display = "block";
      sabEl.textContent = "🔥 宅邸失火！剩余 " + rem + "s — 快去酒吧与茶室灭火！";
    } else if (state.sabotage.type === "lights") {
      sabEl.style.display = "block";
      sabEl.textContent = "💡 灯光被破坏！快去【书房配电箱】修复！";
    } else if (state.sabotage.type === "doors") {
      var remD = Math.max(0, Math.ceil((state.sabotage.endMs - Date.now()) / 1000));
      sabEl.style.display = "block";
      sabEl.textContent = "🚪 门禁已锁闭 (" + remD + "s)";
    } else if (me.bombUntil > Date.now()) {
      var remB = Math.max(0, Math.ceil((me.bombUntil - Date.now()) / 1000));
      sabEl.style.display = "block";
      sabEl.textContent = "💣 身上有炸弹 (" + remB + "s)！快靠近别人传出去！";
    } else {
      sabEl.style.display = "none";
    }

    var btnUse = document.getElementById("btn-act-use");
    var btnRep = document.getElementById("btn-act-report");
    var btnSkl = document.getElementById("btn-act-skill");
    var btnSab = document.getElementById("btn-act-sab");
    var btnEye = document.getElementById("btn-act-ghost-eye");
    var btnNxt = document.getElementById("btn-act-ghost-next");

    if (!me.alive) {
      btnUse.style.display = "none";
      btnRep.style.display = "none";
      btnSkl.style.display = "none";
      btnSab.style.display = "none";
      btnEye.style.display = "block";
      btnNxt.style.display = state.spectateMode ? "block" : "none";
      return;
    }
    btnUse.style.display = "block";
    btnRep.style.display = "block";
    btnEye.style.display = "none";
    btnNxt.style.display = "none";

    var useCtx = getUseContext(me);
    document.getElementById("ab-use-ico").textContent = useCtx ? useCtx.ico : "🖐️";
    document.getElementById("ab-use-lbl").textContent = useCtx ? useCtx.lbl : "使用";
    btnUse.className = "arc-btn " + (useCtx ? "lit-use" : "disabled");

    var nearBody = findReportableBody(me);
    btnRep.className = "arc-btn " + (nearBody && me.role !== "professional" ? "lit-report" : "disabled");

    if (r.canSabotage) {
      btnSab.style.display = "block";
      btnSab.className = "arc-btn " + (state.sabCd <= 0 && !state.sabotage.type ? "lit-sab" : "disabled");
    } else {
      btnSab.style.display = "none";
    }

    var skillMeta = getSkillMeta(me, r);
    if (skillMeta) {
      btnSkl.style.display = "block";
      document.getElementById("ab-skill-ico").textContent = skillMeta.ico;
      document.getElementById("ab-skill-lbl").textContent = skillMeta.lbl;
      var cdVal = skillMeta.cd > 0 ? Math.ceil(skillMeta.cd) : 0;
      var cdEl = document.getElementById("ab-skill-cd");
      if (cdVal > 0) { cdEl.style.display = "block"; cdEl.textContent = String(cdVal); }
      else { cdEl.style.display = "none"; }
      btnSkl.className = "arc-btn " + (skillMeta.ready ? skillMeta.cls : "disabled");
    } else {
      btnSkl.style.display = "none";
    }
  }

  function getUseContext(me) {
    if (me.hiddenIn) return { type: "unhide", ico: "🚪", lbl: "出来" };
    if (state.sabotage.type === "lights" && hypot2(me.x - MAP.SABOTAGE_POINTS.lights.x, me.y - MAP.SABOTAGE_POINTS.lights.y) < 110) {
      return { type: "fix_lights", ico: "💡", lbl: "修灯光" };
    }
    if (state.sabotage.type === "fire") {
      if (!state.sabotage.fireA && hypot2(me.x - MAP.SABOTAGE_POINTS.fireA.x, me.y - MAP.SABOTAGE_POINTS.fireA.y) < 115) {
        return { type: "fix_fireA", ico: "🧯", lbl: "灭火A" };
      }
      if (!state.sabotage.fireB && hypot2(me.x - MAP.SABOTAGE_POINTS.fireB.x, me.y - MAP.SABOTAGE_POINTS.fireB.y) < 115) {
        return { type: "fix_fireB", ico: "🧯", lbl: "灭火B" };
      }
    }
    for (var i = 0; i < state.myTasks.length; i++) {
      var tk = state.myTasks[i];
      if (!tk.done && hypot2(me.x - tk.x, me.y - tk.y) < 118) {
        return { type: "task", task: tk, ico: "🛠️", lbl: tk.title.slice(0, 4) };
      }
    }
    if (state.emergencyLeft > 0 && state.sabotage.type !== "fire" && hypot2(me.x - MAP.BELL_POS.x, me.y - MAP.BELL_POS.y) < 95) {
      return { type: "bell", ico: "🔔", lbl: "开会" };
    }
    var r = DATA.ROLES[me.role];
    if (r && r.canVent) {
      for (var h = 0; h < MAP.HIDING_SPOTS.length; h++) {
        var hs = MAP.HIDING_SPOTS[h];
        if (hypot2(me.x - hs.x, me.y - hs.y) < 88) return { type: "hide", spot: hs, ico: "🛡️", lbl: "躲藏" };
      }
      for (var p = 0; p < MAP.PORTALS.length; p++) {
        var po = MAP.PORTALS[p];
        if (hypot2(me.x - po.x, me.y - po.y) < 95) return { type: "portal", idx: p, spot: po, ico: "🪞", lbl: "穿行" };
      }
    }
    return null;
  }

  function findReportableBody(me) {
    for (var i = 0; i < state.bodies.length; i++) {
      var b = state.bodies[i];
      if (b.hiddenToGeese && DATA.ROLES[me.role].faction === "goose") continue;
      if (hypot2(me.x - b.x, me.y - b.y) < 125) return b;
    }
    return null;
  }

  function findNearestAliveTarget(me, range, excludeSameDuck) {
    var best = null, bestD = range;
    for (var k in state.players) {
      var o = state.players[k];
      if (o.id === me.id || !o.alive || o.swallowedBy || o.hiddenIn) continue;
      if (excludeSameDuck && DATA.ROLES[me.role].faction === "duck" && DATA.ROLES[o.role].faction === "duck") continue;
      var d = hypot2(me.x - o.x, me.y - o.y);
      if (d < bestD) { bestD = d; best = o; }
    }
    return best;
  }

  function getSkillMeta(me, r) {
    if (me.role === "vulture" || (me.role === "cannibal" && me.eatenCount < 1)) {
      var nearB = null;
      for (var i = 0; i < state.bodies.length; i++) {
        if (hypot2(me.x - state.bodies[i].x, me.y - state.bodies[i].y) < 115) { nearB = state.bodies[i]; break; }
      }
      if (nearB || me.role === "vulture") {
        return { ico: "🍗", lbl: "吃尸", cd: state.skillCd, ready: !!nearB && state.skillCd <= 0, cls: "lit-kill" };
      }
    }
    if (r.canKill && !(me.role === "vigilante" && me.vigilanteUsed)) {
      var tgt = findNearestAliveTarget(me, 118, true);
      if (tgt || !r.skillName) {
        return { ico: "🔪", lbl: "击杀", cd: state.killCd, ready: !!tgt && state.killCd <= 0, cls: "lit-kill" };
      }
    }
    if (me.role === "pelican") {
      var pt = findNearestAliveTarget(me, 118, false);
      return { ico: "🐦", lbl: "吞噬", cd: state.skillCd, ready: !!pt && state.skillCd <= 0, cls: "lit-kill" };
    }
    if (me.role === "pigeon") {
      var gt = findNearestAliveTarget(me, 118, false);
      return { ico: "🦠", lbl: "感染", cd: state.skillCd, ready: !!(gt && !gt.infected) && state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "demolitionist") {
      var bt = findNearestAliveTarget(me, 118, true);
      return { ico: "💣", lbl: "放弹", cd: state.skillCd, ready: !!bt && state.skillCd <= 0, cls: "lit-kill" };
    }
    if (me.role === "detective") {
      var dt = findNearestAliveTarget(me, 145, false);
      return { ico: "🔍", lbl: "查验", cd: state.skillCd, ready: !!dt && state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "birdwatcher") {
      return { ico: "🔭", lbl: state.birdwatchOn ? "关闭" : "远视", cd: 0, ready: true, cls: "lit-skill" };
    }
    if (me.role === "medium") {
      return { ico: "👻", lbl: "通灵", cd: state.skillCd, ready: state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "astral") {
      return { ico: "✨", lbl: state.astralActive ? "回体" : "出窍", cd: state.skillCd, ready: state.skillCd <= 0 || state.astralActive, cls: "lit-skill" };
    }
    if (me.role === "morphling") {
      var mt = findNearestAliveTarget(me, 150, false);
      return { ico: "🎭", lbl: "变形", cd: state.skillCd, ready: !!mt && state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "invisible") {
      return { ico: "🌫️", lbl: "隐形", cd: state.skillCd, ready: state.skillCd <= 0, cls: "lit-skill" };
    }
    return null;
  }

  // ── Universal Purple Modal Helpers (Zero CSS Grid / Zero Flex Gap!) ──
  var currentModalKind = "";
  function openModal(kind, title, maxWidth) {
    resetJoyVisual();
    currentModalKind = kind;
    var ov = document.getElementById("modal-overlay");
    var card = document.getElementById("modal-card");
    card.style.maxWidth = (maxWidth || 560) + "px";
    document.getElementById("modal-title").textContent = title;
    document.getElementById("modal-tabs-slot").innerHTML = "";
    var mb = document.getElementById("modal-body");
    mb.style.padding = "";
    mb.style.overflow = "";
    mb.innerHTML = "";
    ov.classList.add("show");
  }
  function closeModal() {
    DATA.stopActiveMiniGame();
    currentModalKind = "";
    document.getElementById("modal-overlay").classList.remove("show");
  }

  function renderEncyclopedia(tabIdx, selRoleId) {
    openModal("encyclopedia", "鹅鸭杀 · 规则与全职业图鉴", 600);
    var tabs = ["🎮 模式", "⭐ 角色", "💥 破坏", "🛡️ 机制"];
    var tHtml = '<div class="enc-tabs">';
    for (var i = 0; i < tabs.length; i++) {
      tHtml += '<button class="enc-tab' + (tabIdx === i ? ' active' : '') + '" onclick="HTT_GD.onOpenEncyclopedia(' + i + ')">' + tabs[i] + '</button>';
    }
    tHtml += '</div>';
    document.getElementById("modal-tabs-slot").innerHTML = tHtml;

    var body = document.getElementById("modal-body");
    if (tabIdx === 0) {
      body.innerHTML =
        '<div style="text-align:center;padding:6px 4px">' +
        '<div style="font-size:15px;font-weight:bold;color:#fef08a;margin-bottom:6px">放课后茶会宅邸 · 经典版 [' + Object.keys(state.players).length + '/16]</div>' +
        '<div class="role-detail-box" style="margin-top:0">' +
        '在鸭子破坏或杀死足够多的鹅来结束任务之前完成所有宅邸任务，并在会议中查清鸭子的身份投票将其赶走！<br/><br/>' +
        '<b>当前配置：</b>鸭子 ' + state.rules.duckCount + ' · 中立 ' + state.rules.neutralCount + ' · 每人任务 ' + state.rules.tasksPerPlayer + ' 项 · 地图：<b>鹅鸭杀宅邸上层 (Mallard Manor)</b>' +
        '</div></div>';
    } else if (tabIdx === 1) {
      var allIds = Object.keys(DATA.ROLES);
      var pick = selRoleId || allIds[0];
      var grid = '<div style="text-align:center;font-size:11px;color:#fde047;font-weight:bold;margin-bottom:5px">鸭子 ' + state.rules.duckCount + ' · 中立 ' + state.rules.neutralCount + ' · 完整 23 职业池（点击查看详情）</div><div class="role-icon-grid">';
      for (var ri = 0; ri < allIds.length; ri++) {
        var rid = allIds[ri];
        var r = DATA.ROLES[rid];
        grid += '<div class="role-tile' + (pick === rid ? ' active' : '') + '" onclick="HTT_GD.onOpenEncyclopedia(1,\'' + rid + '\')">' +
          '<div class="role-circle" style="background:rgba(255,255,255,0.08);border-color:' + r.color + '">' + r.badge + '</div>' +
          '<span style="color:' + r.color + '">' + escHtml(r.name) + '</span></div>';
      }
      grid += '</div>';
      var sr = DATA.ROLES[pick];
      var facLabel = sr.faction === "goose" ? "鹅阵营" : (sr.faction === "duck" ? "鸭子阵营" : "中立阵营");
      grid += '<div class="role-detail-box"><div style="font-size:13.5px;font-weight:bold;color:' + sr.color + ';margin-bottom:3px">' + sr.badge + ' ' + escHtml(sr.name) + ' [' + facLabel + ']</div><div>' + escHtml(sr.desc) + '</div></div>';
      body.innerHTML = grid;
    } else if (tabIdx === 2) {
      var sHtml = "";
      for (var si = 0; si < DATA.SABOTAGE_INFO.length; si++) {
        var s = DATA.SABOTAGE_INFO[si];
        sHtml += '<div class="role-detail-box flex-row" style="margin-top:0;margin-bottom:7px">' +
          '<div style="font-size:24px;margin-right:10px">' + s.icon + '</div>' +
          '<div><div style="font-size:13.5px;font-weight:bold;color:#fca5a5">' + escHtml(s.name) + '</div><div>' + escHtml(s.desc) + '</div></div></div>';
      }
      body.innerHTML = sHtml;
    } else {
      var mHtml = "";
      for (var mi = 0; mi < DATA.MECHANICS_INFO.length; mi++) {
        var m = DATA.MECHANICS_INFO[mi];
        mHtml += '<div class="role-detail-box flex-row" style="margin-top:0;margin-bottom:7px">' +
          '<div style="font-size:24px;margin-right:10px">' + m.icon + '</div>' +
          '<div><div style="font-size:13.5px;font-weight:bold;color:#c4b5fd">' + escHtml(m.name) + '</div><div>' + escHtml(m.desc) + '</div></div></div>';
      }
      body.innerHTML = mHtml;
    }
  }

  function renderFullMapModal() {
    openModal("full_map", "🗺️ 鹅鸭杀宅邸上层地图 (Mallard Manor)", 560);
    var body = document.getElementById("modal-body");
    body.style.padding = "5px 8px";
    body.style.overflow = "hidden";
    var mapH = window.innerHeight <= 340 ? 226 : 280;
    var mapW = Math.round(mapH * 1.85);
    body.innerHTML = '<canvas id="full-map-canvas" width="' + mapW + '" height="' + mapH + '" style="width:100%;max-width:' + mapW + 'px;height:auto;border-radius:9px;display:block;margin:0 auto"></canvas>';
    var c = document.getElementById("full-map-canvas");
    var sabPts = [];
    if (state.sabotage.type === "lights") sabPts.push(MAP.SABOTAGE_POINTS.lights);
    if (state.sabotage.type === "fire") {
      if (!state.sabotage.fireA) sabPts.push(MAP.SABOTAGE_POINTS.fireA);
      if (!state.sabotage.fireB) sabPts.push(MAP.SABOTAGE_POINTS.fireB);
    }
    MAP.drawManorMapCanvas(c.getContext("2d"), c.width, c.height, {
      full: true,
      me: state.players[state.myId],
      tasks: state.myTasks,
      sabPoints: sabPts,
      engineerPing: state.players[state.myId] && state.players[state.myId].role === "engineer" ? state.engineerPing : null
    });
  }

  function renderWardrobeModal() {
    openModal("wardrobe", "👗 轻音角色与配色衣柜", 590);
    var body = document.getElementById("modal-body");
    var html = '<div class="wardrobe-top">' +
      '<div class="wardrobe-preview">' +
      '<img src="' + getAvatarUrl(state.myChar, true) + '" style="width:68px;height:68px;display:block;margin:0 auto" />' +
      '<div style="margin-top:3px;font-size:11.5px;font-weight:bold;color:' + state.mySwatch + '">' + escHtml(state.myName) + '</div></div>' +
      '<div style="-webkit-box-flex:1;-webkit-flex:1;flex:1;min-width:0">' +
      '<div style="font-size:11.5px;font-weight:bold;color:#fef08a;margin-bottom:4px">昵称</div>' +
      '<input id="wardrobe-nick" class="ggd-text-input" style="width:100%;margin-bottom:7px;margin-right:0" value="' + escHtml(state.myName) + '" onchange="HTT_GD.onSetNick(this.value)" />' +
      '<div style="font-size:11.5px;font-weight:bold;color:#fef08a;margin-bottom:4px">选择光环/徽章配色（12色）</div>' +
      '<div class="swatch-wrap">';
    for (var si = 0; si < DATA.SWATCH_COLORS.length; si++) {
      var sw = DATA.SWATCH_COLORS[si];
      var act = state.mySwatch === sw.hex;
      html += '<button class="swatch-btn" onclick="HTT_GD.onPickSwatch(\'' + sw.hex + '\')" style="background:' + sw.hex + ';border:' + (act ? '3px solid #fff' : '2px solid #161026') + '" title="' + sw.name + '"></button>';
    }
    html += '</div></div></div>';
    html += '<div style="font-size:11.5px;font-weight:bold;color:#fef08a;margin-bottom:5px">选择 PSP 3D 轻音少女角色（8名角色）</div><div class="char-grid-4">';
    for (var ci = 0; ci < DATA.CHARACTERS.length; ci++) {
      var ch = DATA.CHARACTERS[ci];
      var sel = state.myChar === ch.key;
      html += '<button class="char-pick-btn" onclick="HTT_GD.onPickChar(\'' + ch.key + '\')" style="background:' + (sel ? '#facc15' : '#2e2450') + ';color:' + (sel ? '#1c1917' : '#f8fafc') + '">' +
        '<img src="' + getAvatarUrl(ch.key) + '" />' + escHtml(ch.name) + '</button>';
    }
    html += '</div>';
    body.innerHTML = html;
  }

  function renderRoomSettingsModal() {
    openModal("room_settings", "📋 经典版对局规则设置", 520);
    var body = document.getElementById("modal-body");
    var pOpts = [6, 8, 10, 12], dOpts = [1, 2, 3], nOpts = [0, 1, 2];
    var pBtns = "", dBtns = "", nBtns = "";
    for (var i = 0; i < pOpts.length; i++) {
      pBtns += '<button class="ggd-btn ' + (state.rules.targetPlayers === pOpts[i] ? 'gold' : 'slate') + '" style="padding:3px 9px;margin-left:5px" onclick="HTT_GD.onSetRule(\'targetPlayers\',' + pOpts[i] + ')">' + pOpts[i] + '人</button>';
    }
    for (var j = 0; j < dOpts.length; j++) {
      dBtns += '<button class="ggd-btn ' + (state.rules.duckCount === dOpts[j] ? 'red' : 'slate') + '" style="padding:3px 10px;margin-left:5px" onclick="HTT_GD.onSetRule(\'duckCount\',' + dOpts[j] + ')">' + dOpts[j] + '</button>';
    }
    for (var k = 0; k < nOpts.length; k++) {
      nBtns += '<button class="ggd-btn ' + (state.rules.neutralCount === nOpts[k] ? 'gold' : 'slate') + '" style="padding:3px 10px;margin-left:5px" onclick="HTT_GD.onSetRule(\'neutralCount\',' + nOpts[k] + ')">' + nOpts[k] + '</button>';
    }
    body.innerHTML =
      '<div class="role-detail-box flex-between" style="margin-top:0;margin-bottom:7px">' +
      '<span>👥 总玩家人数（含 AI）</span><div>' + pBtns + '</div></div>' +
      '<div class="role-detail-box flex-between" style="margin-top:0;margin-bottom:7px">' +
      '<span>🦆 鸭子阵营数量</span><div>' + dBtns + '</div></div>' +
      '<div class="role-detail-box flex-between" style="margin-top:0;margin-bottom:7px">' +
      '<span>🦅 中立职业数量</span><div>' + nBtns + '</div></div>' +
      '<div style="text-align:center;margin-top:8px"><button class="ggd-btn green" onclick="HTT_GD.onCloseModal()">保存并返回大厅</button></div>';
  }

  function renderMultiplayerModal() {
    openModal("multiplayer", "👥 房间玩家 & 四端联机", 580);
    var body = document.getElementById("modal-body");
    var pHtml = '<div class="flex-row" style="margin-bottom:7px">' +
      '<button class="ggd-btn ' + (state.netMode === "online" ? "gold" : "slate") + '" style="-webkit-box-flex:1;-webkit-flex:1;flex:1;margin-right:6px" onclick="HTT_GD.onSetNetMode(\'online\')">🌐 在线跨端房 (azusa.online)</button>' +
      '<button class="ggd-btn ' + (state.netMode === "local" ? "gold" : "slate") + '" style="-webkit-box-flex:1;-webkit-flex:1;flex:1" onclick="HTT_GD.onSetNetMode(\'local\')">📡 面对面局域网直连</button></div>';

    pHtml += '<div class="role-detail-box" style="margin-top:0;margin-bottom:7px">';
    if (state.netMode === "online") {
      pHtml += '<div class="flex-row">' +
        '<span style="margin-right:5px;white-space:nowrap">房号:</span>' +
        '<input id="mp-room" class="ggd-text-input" style="width:76px;-webkit-flex:0 0 76px;flex:0 0 76px" value="' + escHtml(state.roomNum) + '" />' +
        '<input id="mp-ws" class="ggd-text-input" value="' + escHtml(state.serverUrl) + '" />' +
        '<button class="ggd-btn green" style="padding:4px 10px;white-space:nowrap" onclick="HTT_GD.onConnectOnline()">连接</button></div>';
    } else {
      pHtml += '<div style="margin-bottom:6px">' +
        '<button class="ggd-btn ' + (state.lanHostActive ? 'red' : 'green') + '" style="padding:4px 9px;margin-right:6px" onclick="HTT_GD.onToggleLanHost()">' + (state.lanHostActive ? '🛑 关闭面对面房' : '🏠 创建面对面房') + '</button>' +
        '<button class="ggd-btn slate" style="padding:4px 9px" onclick="HTT_GD.onScanLanRooms()">🔍 扫描附近房间</button></div>' +
        '<div class="flex-row">' +
        '<input id="mp-lan-ws" class="ggd-text-input" placeholder="ws://192.168.x.x:47810" value="' + escHtml(state.lanUrl) + '" />' +
        '<button class="ggd-btn gold" style="padding:4px 10px;white-space:nowrap" onclick="HTT_GD.onJoinLanDirect()">⚡ 直连</button></div>';
      if (state.lanRooms.length) {
        for (var lri = 0; lri < state.lanRooms.length; lri++) {
          var lr = state.lanRooms[lri];
          var safeUrl = escHtml(String(lr.wsUrl || "").replace(/'/g, ""));
          var safeCode = escHtml(String(lr.code || "").replace(/'/g, ""));
          pHtml += '<div class="flex-between" style="margin-top:5px;background:#1e1633;padding:4px 8px;border-radius:7px">' +
            '<span>📡 ' + escHtml(lr.host || "房主") + ' (#' + safeCode + ')</span>' +
            '<button class="ggd-btn green" style="padding:3px 9px;font-size:11px" onclick="HTT_GD.onJoinDiscoveredLan(\'' + safeUrl + '\',\'' + safeCode + '\')">加入</button></div>';
        }
      }
    }
    pHtml += '</div>';

    pHtml += '<div style="font-size:11.5px;font-weight:bold;color:#fef08a;margin-bottom:5px">当前大厅玩家 (' + Object.keys(state.players).length + '/16)</div>';
    pHtml += '<div class="mp-grid-2">';
    for (var k in state.players) {
      var p = state.players[k];
      var cVal = p.isBot ? AI_DEFAULT_COINS : (p.id === state.myId ? state.qqCoins : (p.coins || AI_DEFAULT_COINS));
      pHtml += '<div class="mp-player-chip">' +
        '<img src="' + getAvatarUrl(p.charKey) + '" />' +
        '<b>' + escHtml(p.name) + '</b> ' +
        (p.isBot ? '<span style="color:#94a3b8;font-size:10px">[AI]</span>' : '<span style="color:#4ade80;font-size:10px">[真人]</span>') +
        '<span style="color:#fde047;font-size:10px;margin-left:4px">🪙' + cVal + '金币</span>' +
        '<span style="float:right;font-size:10.5px;color:' + (p.ready ? '#4ade80' : '#fde047') + '">' + (p.ready ? '✓ 已准备' : '等待') + '</span></div>';
    }
    pHtml += '</div>';
    body.innerHTML = pHtml;
  }

  function renderSettingsModal() {
    openModal("settings", "⚙️ 声音与操作设置", 500);
    var body = document.getElementById("modal-body");
    body.innerHTML =
      '<div class="role-detail-box" style="margin-top:0;margin-bottom:7px">' +
      '<div class="flex-between" style="margin-bottom:3px"><span>🔊 总音量</span><b>' + state.settings.masterVol + '</b></div>' +
      '<input type="range" min="0" max="100" value="' + state.settings.masterVol + '" style="width:100%" onchange="HTT_GD.onSetVol(\'masterVol\',this.value)" oninput="HTT_GD.onSetVol(\'masterVol\',this.value)" />' +
      '<div class="flex-between" style="margin:5px 0 3px"><span>🎵 音效音量</span><b>' + state.settings.sfxVol + '</b></div>' +
      '<input type="range" min="0" max="100" value="' + state.settings.sfxVol + '" style="width:100%" onchange="HTT_GD.onSetVol(\'sfxVol\',this.value)" oninput="HTT_GD.onSetVol(\'sfxVol\',this.value)" /></div>' +
      '<div class="role-detail-box flex-between" style="margin-top:0;margin-bottom:9px">' +
      '<span>🕹️ 自适应浮动摇杆</span>' +
      '<button class="ggd-btn ' + (state.settings.floatingJoy ? 'green' : 'slate') + '" style="padding:4px 10px" onclick="HTT_GD.onToggleFloatJoy()">' + (state.settings.floatingJoy ? '已开启' : '固定位置') + '</button></div>' +
      '<div style="text-align:center">' +
      (state.phase !== "lobby" ? '<button class="ggd-btn ' + (isMultiHumanActiveMatch() ? 'red' : 'gold') + '" style="margin-right:8px" onclick="HTT_GD.onReturnToLobby()">' + (isMultiHumanActiveMatch() ? '强退回大厅(判负扣币)' : '回到准备房间') + '</button>' : '') +
      '<button class="ggd-btn red" onclick="HTT_GD.onConfirmExit()">离开小游戏</button></div>';
  }

  function renderExitConfirmModal() {
    var forfeitWarn = isMultiHumanActiveMatch();
    openModal("exit_confirm", forfeitWarn ? "⚠️ 中途退出将判负扣币" : "离开？", 360);
    document.getElementById("modal-body").innerHTML =
      '<div style="text-align:center;padding:8px 4px">' +
      '<div style="font-size:13.5px;font-weight:bold;margin-bottom:12px;color:' + (forfeitWarn ? '#fca5a5' : '#fff') + '">' +
      (forfeitWarn
        ? ('当前为真人联机对局，中途退出将判负并扣除 ' + state.ante + ' 金币给其余真人玩家（AI不参与结算）！确定退出吗？')
        : '你将回到放课后棋牌室主菜单。') +
      '</div>' +
      '<div style="margin-bottom:8px"><button class="ggd-btn ' + (forfeitWarn ? 'red' : 'green') + '" style="width:170px" onclick="HTT_GD.onExitApp()">' + (forfeitWarn ? '确认强退并扣币' : '继续') + '</button></div>' +
      '<div><button class="ggd-btn" style="width:170px" onclick="HTT_GD.onCloseModal()">取消</button></div>' +
      '</div>';
  }

  function renderEggRewardModal() {
    document.getElementById("victory-screen").classList.remove("show");
    openModal("egg_reward", "🪙 QQ 群金币结算", 520);
    playSfx("egg");

    var winInfo = state.lastWinInfo || { winClass: "goose", title: "对局结束", winnerIds: {}, submitted: false };
    var wIds = winInfo.winnerIds || {};
    var humans = [];
    var winHumans = [];
    var allList = [];
    for (var k in state.players) {
      if (!state.players.hasOwnProperty(k)) continue;
      var p = state.players[k];
      allList.push(p);
      if (!p.isBot) {
        humans.push(p);
        if (wIds[p.id]) winHumans.push(p);
      }
    }

    var isMultiHuman = (state.matchHumanStartCount > 1 && humans.length > 1);
    var deltas = {};
    var i;
    for (i = 0; i < allList.length; i++) deltas[allList[i].id] = 0;

    if (isMultiHuman && !state.matchSettled && !winInfo.submitted) {
      state.matchSettled = true;
      winInfo.submitted = true;
      if (winHumans.length > 0 && winHumans.length < humans.length) {
        // Real-human-only zero-sum coin settlement; AI strictly excluded (0 delta, 1000 coins)
        var stake = Math.max(1, state.ante || 10);
        var loseHumans = [];
        for (i = 0; i < humans.length; i++) {
          if (!wIds[humans[i].id]) loseHumans.push(humans[i]);
        }
        var pool = stake * loseHumans.length;
        var baseGain = Math.floor(pool / winHumans.length);
        var rem = pool % winHumans.length;
        for (i = 0; i < loseHumans.length; i++) {
          deltas[loseHumans[i].id] = -stake;
        }
        for (i = 0; i < winHumans.length; i++) {
          deltas[winHumans[i].id] = baseGain + (i < rem ? 1 : 0);
        }
        for (i = 0; i < humans.length; i++) {
          var hp = humans[i];
          var d = deltas[hp.id] || 0;
          if (hp.id === state.myId) applyDeductionCoinDelta(d);
          else hp.coins = Math.max(0, (hp.coins || AI_DEFAULT_COINS) + d);
        }
      }
    }

    var modeTip = isMultiHuman
      ? (winHumans.length === 0
          ? '🤖 纯 AI 阵营获胜 · 本局真人底注原路退还（0 金币，AI 不参与结算）'
          : ('🏆 真人金币结算（底注 ' + state.ante + ' 金币 · AI 玩家不扣也不发金币）'))
      : '🤖 单人练习局（1名真人 + 轻音AI）· 金币不扣不加，AI 默认 1000 金币';

    var rowsHtml = '<div style="background:rgba(250,208,72,0.14);border:1px solid rgba(250,208,72,0.45);border-radius:8px;padding:5px 8px;font-size:11px;font-weight:bold;color:#fde047;text-align:center;margin-bottom:7px">' + modeTip + '</div>';
    for (i = 0; i < allList.length; i++) {
      var pl = allList[i];
      var rl = DATA.ROLES[pl.role] || DATA.ROLES.goose;
      var plCoins = pl.isBot ? AI_DEFAULT_COINS : (pl.id === state.myId ? state.qqCoins : (pl.coins || AI_DEFAULT_COINS));
      var dd = deltas[pl.id] || 0;
      var dStr = pl.isBot
        ? (isMultiHuman ? 'AI 不结算' : '0 金币')
        : (dd > 0 ? ('+' + dd + ' 金币') : (dd < 0 ? (dd + ' 金币') : '0 金币'));
      var dCol = pl.isBot ? '#94a3b8' : (dd > 0 ? '#4ade80' : (dd < 0 ? '#f87171' : '#cbd5e1'));
      rowsHtml += '<div class="flex-between" style="background:' + (pl.id === state.myId ? 'rgba(34,197,94,0.2)' : '#2a214a') + ';border:1px solid ' + (pl.id === state.myId ? '#4ade80' : 'rgba(255,255,255,0.12)') + ';border-radius:8px;padding:4px 8px;margin-bottom:4px;font-size:11.5px">' +
        '<div class="flex-row"><img src="' + getAvatarUrl(pl.charKey) + '" style="width:22px;height:22px;margin-right:6px" />' +
        '<div><b>' + escHtml(pl.name) + '</b> <span style="color:' + rl.color + ';font-size:10px">[' + escHtml(rl.name) + ']</span>' +
        '<div style="font-size:10px;color:#fde047">🪙 ' + plCoins + ' 金币</div></div></div>' +
        '<b style="color:' + dCol + '">' + dStr + '</b></div>';
    }
    rowsHtml += '<div class="flex-between" style="margin-top:8px">' +
      '<span style="font-size:11.5px;color:#fde047;font-weight:bold">我的金币：🪙 ' + state.qqCoins + ' 金币</span>' +
      '<button class="ggd-btn green" onclick="HTT_GD.onReturnToLobby()">返回准备房间 →</button></div>';

    document.getElementById("modal-body").innerHTML = rowsHtml;
  }

  function renderSabotageMenu() {
    openModal("sabotage", "💥 鸭子破坏行动", 440);
    var html = "";
    for (var i = 0; i < DATA.SABOTAGE_INFO.length; i++) {
      var s = DATA.SABOTAGE_INFO[i];
      html += '<button class="role-detail-box flex-row" style="width:100%;margin:0 0 7px 0;text-align:left;cursor:pointer;color:#fff" onclick="HTT_GD.onTriggerSabotage(\'' + s.id + '\')">' +
        '<span style="font-size:24px;margin-right:10px">' + s.icon + '</span>' +
        '<div><div style="font-size:13.5px;font-weight:bold;color:#fca5a5">' + s.name + '</div><div style="font-size:11px;color:#cbd5e1">' + s.desc + '</div></div></button>';
    }
    document.getElementById("modal-body").innerHTML = html;
  }

  function renderAssassinGuessModal(targetId) {
    var tgt = state.players[targetId];
    if (!tgt || !tgt.alive) return;
    openModal("assassin_guess", "🎯 刺客狙击：猜测 " + tgt.name + " 的身份", 540);
    var html = '<div style="font-size:11.5px;color:#fecaca;margin-bottom:6px;text-align:center">猜对立即击杀目标，猜错将自爆身亡！</div><div class="role-icon-grid">';
    var allIds = Object.keys(DATA.ROLES);
    for (var i = 0; i < allIds.length; i++) {
      var rid = allIds[i];
      var r = DATA.ROLES[rid];
      if (r.faction === "duck") continue;
      html += '<div class="role-tile" onclick="HTT_GD.onConfirmAssassinGuess(\'' + targetId + '\',\'' + rid + '\')">' +
        '<div class="role-circle" style="background:rgba(255,255,255,0.08);border-color:' + r.color + '">' + r.badge + '</div>' +
        '<span style="color:' + r.color + '">' + escHtml(r.name) + '</span></div>';
    }
    html += '</div>';
    document.getElementById("modal-body").innerHTML = html;
  }

  // ── Adaptive Floating Virtual Joystick (Classic Touch + Mouse — 100% iOS 6-9 Safe!) ──
  var joyPad = document.getElementById("joy-touch-pad");
  var joyBase = document.getElementById("joy-base");
  var joyKnob = document.getElementById("joy-knob");
  var JOY_MAX_R = 32;

  function syncJoystickVisibility() {
    var show = (state.phase === "lobby" || state.phase === "playing");
    if (joyBase) joyBase.style.display = show ? "" : "none";
    if (joyPad) joyPad.style.display = show ? "block" : "none";
    if (!show) resetJoyVisual();
  }

  function setKnobTransform(tx, ty) {
    var tr = "translate(" + tx.toFixed(1) + "px, " + ty.toFixed(1) + "px)";
    joyKnob.style.webkitTransform = tr;
    joyKnob.style.transform = tr;
  }

  function resetJoyVisual() {
    joyBase.classList.remove("dragging");
    joyBase.style.left = "";
    joyBase.style.bottom = "";
    joyBase.style.top = "";
    setKnobTransform(0, 0);
    state.joy.active = false;
    state.joy.touchId = null;
    state.joy.isMouse = false;
    state.joy.dx = 0;
    state.joy.dy = 0;
  }

  function beginJoy(clientX, clientY, touchId, isMouse) {
    if (state.phase !== "lobby" && state.phase !== "playing") return;
    if (currentModalKind !== "") return;
    ensureAudio();
    var rect = joyBase.getBoundingClientRect();
    var bw = rect.width || 80;
    var bh = rect.height || 80;
    var cx = rect.left + bw * 0.5;
    var cy = rect.top + bh * 0.5;
    if (state.settings.floatingJoy) {
      var minCx = Math.max(58, bw * 0.5 + 18);
      var maxCx = Math.max(minCx + 20, window.innerWidth * 0.36);
      var clampedX = Math.max(minCx, Math.min(maxCx, clientX));
      var clampedY = Math.max(window.innerHeight * 0.48, Math.min(window.innerHeight - 50, clientY));
      cx = clampedX; cy = clampedY;
      joyBase.style.left = (cx - bw * 0.5) + "px";
      joyBase.style.top = (cy - bh * 0.5) + "px";
      joyBase.style.bottom = "auto";
    }
    joyBase.classList.add("dragging");
    state.joy.active = true;
    state.joy.touchId = touchId;
    state.joy.isMouse = !!isMouse;
    state.joy.ox = cx;
    state.joy.oy = cy;
    updateJoyMove(clientX, clientY);
  }

  function updateJoyMove(px, py) {
    var dx = px - state.joy.ox;
    var dy = py - state.joy.oy;
    var dist = hypot2(dx, dy);
    if (dist > JOY_MAX_R) { dx = (dx / dist) * JOY_MAX_R; dy = (dy / dist) * JOY_MAX_R; }
    setKnobTransform(dx, dy);
    state.joy.dx = dist > 5 ? (dx / JOY_MAX_R) : 0;
    state.joy.dy = dist > 5 ? (dy / JOY_MAX_R) : 0;
  }

  joyPad.addEventListener("touchstart", function (e) {
    if (state.phase !== "lobby" && state.phase !== "playing") return;
    if (currentModalKind !== "") return;
    if (e.preventDefault) e.preventDefault();
    if (!state.joy.active && e.changedTouches && e.changedTouches.length > 0) {
      var t = e.changedTouches[0];
      beginJoy(t.clientX, t.clientY, t.identifier, false);
    }
  }, false);

  window.addEventListener("touchmove", function (e) {
    if (!state.joy.active || state.joy.isMouse || !e.changedTouches) return;
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      if (t.identifier === state.joy.touchId) {
        if (e.preventDefault) e.preventDefault();
        updateJoyMove(t.clientX, t.clientY);
        break;
      }
    }
  }, false);

  function handleTouchEnd(e) {
    if (!state.joy.active || state.joy.isMouse || !e.changedTouches) return;
    for (var i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === state.joy.touchId) {
        resetJoyVisual();
        break;
      }
    }
  }
  window.addEventListener("touchend", handleTouchEnd, false);
  window.addEventListener("touchcancel", handleTouchEnd, false);

  joyPad.addEventListener("mousedown", function (e) {
    if (state.phase !== "lobby" && state.phase !== "playing") return;
    if (currentModalKind !== "") return;
    if (e.preventDefault) e.preventDefault();
    beginJoy(e.clientX, e.clientY, null, true);
  }, false);
  window.addEventListener("mousemove", function (e) {
    if (!state.joy.active || !state.joy.isMouse) return;
    if (e.preventDefault) e.preventDefault();
    updateJoyMove(e.clientX, e.clientY);
  }, false);
  window.addEventListener("mouseup", function () {
    if (state.joy.active && state.joy.isMouse) resetJoyVisual();
  }, false);

  window.addEventListener("blur", function () {
    resetJoyVisual();
    state.keys = {};
  }, false);
  window.addEventListener("orientationchange", function () {
    setTimeout(function () { resizeCanvas(); resetJoyVisual(); }, 120);
  }, false);

  function keyNameFromEvent(e) {
    if (e.key) return String(e.key).toLowerCase();
    var c = e.keyCode || e.which;
    if (c === 87 || c === 38) return "w";
    if (c === 83 || c === 40) return "s";
    if (c === 65 || c === 37) return "a";
    if (c === 68 || c === 39) return "d";
    return "";
  }
  window.addEventListener("keydown", function (e) {
    if (document.activeElement && (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA")) return;
    var k = keyNameFromEvent(e);
    if (k) state.keys[k] = true;
  }, false);
  window.addEventListener("keyup", function (e) {
    var k = keyNameFromEvent(e);
    if (k) state.keys[k] = false;
  }, false);

  // ── High-IQ AI Simulation Loop ──
  function updateBotAI(p, dt, nowMs, isLobby) {
    if (!p.alive || p.swallowedBy) return;
    var speed = isLobby ? 145 : 194;

    if (isLobby) {
      if (nowMs < p.ai.waitUntil) { p.vx = 0; p.vy = 0; return; }
      if (!p.ai.path.length) {
        var bestWp = Math.floor(Math.random() * 10);
        for (var tries = 0; tries < 6; tries++) {
          var cand = Math.floor(Math.random() * 10);
          var cw = MAP.LOBBY_WAYPOINTS[cand];
          var crowded = false;
          for (var ok2 in state.players) {
            var o2 = state.players[ok2];
            if (o2.id !== p.id && hypot2(o2.x - cw.x, o2.y - cw.y) < 58) { crowded = true; break; }
          }
          if (!crowded) { bestWp = cand; break; }
        }
        p.ai.path = MAP.findLobbyPath(p.x, p.y, bestWp);
      }
      var wpL = p.ai.path[0];
      if (!wpL) return;
      var dlx = wpL.x - p.x, dly = wpL.y - p.y, dl = hypot2(dlx, dly);
      if (dl < 16) {
        p.ai.path.shift();
        if (!p.ai.path.length) {
          p.ai.waitUntil = nowMs + 1600 + Math.random() * 2800;
          p.vx = 0; p.vy = 0;
        }
      } else {
        p.vx = (dlx / dl) * speed;
        p.vy = (dly / dl) * speed;
        var prevLX = p.x, prevLY = p.y;
        moveEntity(p, p.vx * dt, p.vy * dt, true, nowMs);
        if (hypot2(p.x - prevLX, p.y - prevLY) < speed * dt * 0.25) {
          p.ai.stuckTime += dt;
          if (p.ai.stuckTime > 0.9) {
            p.ai.stuckTime = 0;
            p.ai.path = [];
            p.ai.waitUntil = nowMs + 400;
          }
        } else {
          p.ai.stuckTime = 0;
        }
      }
      return;
    }

    p.ai.killCd = Math.max(0, p.ai.killCd - dt);
    p.ai.skillCd = Math.max(0, p.ai.skillCd - dt);
    var r = DATA.ROLES[p.role];

    if (p.role !== "professional" && p.role !== "vulture" && r.faction !== "duck") {
      for (var bi = 0; bi < state.bodies.length; bi++) {
        var b = state.bodies[bi];
        if (b.hiddenToGeese && r.faction === "goose") continue;
        if (hypot2(p.x - b.x, p.y - b.y) < 175 && MAP.hasLineOfSight(p.x, p.y, b.x, b.y, nowMs, state.doorStates)) {
          startMeeting(p, "在【" + b.roomName + "】发现了 " + b.name + " 的尸体！", true);
          return;
        }
      }
    }

    if ((p.role === "vulture" || (p.role === "cannibal" && p.eatenCount < 1)) && state.bodies.length) {
      var bestBi = -1, bestBd = 92;
      for (var ci2 = 0; ci2 < state.bodies.length; ci2++) {
        var bd = hypot2(p.x - state.bodies[ci2].x, p.y - state.bodies[ci2].y);
        if (bd < bestBd) { bestBd = bd; bestBi = ci2; }
      }
      if (bestBi >= 0) {
        state.bodies.splice(bestBi, 1);
        p.eatenCount++;
        checkVictoryConditions();
        return;
      }
    }

    if (p.ai.killCd <= 0 && (r.faction === "duck" || p.role === "falcon" || p.role === "pelican")) {
      var victim = findNearestAliveTarget(p, 108, true);
      if (victim) {
        var wit = 0;
        for (var wk in state.players) {
          var o = state.players[wk];
          if (o.alive && o.id !== p.id && o.id !== victim.id && hypot2(o.x - p.x, o.y - p.y) < 280) wit++;
        }
        if (wit === 0 || state.sabotage.type === "lights") {
          p.ai.killCd = 22 + Math.random() * 8;
          if (p.role === "pelican") {
            victim.swallowedBy = p.id;
            if (victim.id === state.myId) showToast("🦤 你被鹈鹕吞进了肚子里！等开会或队友击败鹈鹕！");
            checkVictoryConditions();
          } else if (p.role === "demolitionist") {
            victim.bombUntil = nowMs + 12000;
            victim.bombPlanter = p.id;
          } else {
            executeKill(p, victim);
          }
          var away = MAP.NAV_NODES[Math.floor(Math.random() * MAP.NAV_NODES.length)];
          p.ai.path = MAP.findPath(p.x, p.y, away.x, away.y);
          return;
        }
      }
    }

    if (r.canSabotage && !state.sabotage.type && nowMs > state.sabotage.cooldownUntil && Math.random() < dt * 0.045) {
      var pickSab = ["lights", "doors", "fire"][Math.floor(Math.random() * 3)];
      triggerSabotage(pickSab, p);
    }

    if (nowMs < p.ai.waitUntil) { p.vx = 0; p.vy = 0; return; }

    if (!p.ai.path.length) {
      var dest = null;
      if (state.sabotage.type === "fire" && r.faction === "goose") {
        dest = !state.sabotage.fireA ? MAP.SABOTAGE_POINTS.fireA : MAP.SABOTAGE_POINTS.fireB;
      } else if (state.sabotage.type === "lights" && r.faction === "goose" && Math.random() < 0.55) {
        dest = MAP.SABOTAGE_POINTS.lights;
      } else if (p.role === "vulture" && state.bodies.length) {
        var nearV = state.bodies[0], nearVd = 1e9;
        for (var vi = 0; vi < state.bodies.length; vi++) {
          var vd = hypot2(p.x - state.bodies[vi].x, p.y - state.bodies[vi].y);
          if (vd < nearVd) { nearVd = vd; nearV = state.bodies[vi]; }
        }
        dest = nearV;
      } else {
        var tSpot = MAP.TASK_SPOTS[Math.floor(Math.random() * MAP.TASK_SPOTS.length)];
        p.ai.targetTask = tSpot;
        dest = tSpot;
      }
      var destX = dest.standX !== undefined ? dest.standX : dest.x;
      var destY = dest.standY !== undefined ? dest.standY : dest.y;
      p.ai.path = MAP.findPath(p.x, p.y, destX, destY);
    }

    var wp = p.ai.path[0];
    if (wp) {
      var dx = wp.x - p.x, dy = wp.y - p.y;
      var dist = hypot2(dx, dy);
      if (dist < 22) {
        p.ai.path.shift();
        if (!p.ai.path.length) {
          if (state.sabotage.type === "lights" && hypot2(p.x - MAP.SABOTAGE_POINTS.lights.x, p.y - MAP.SABOTAGE_POINTS.lights.y) < 120) {
            state.sabotage.type = null; state.sabotage.cooldownUntil = nowMs + 22000;
            showToast("💡 " + p.name + " 修复了宅邸灯光！");
          } else if (state.sabotage.type === "fire") {
            if (!state.sabotage.fireA && hypot2(p.x - MAP.SABOTAGE_POINTS.fireA.x, p.y - MAP.SABOTAGE_POINTS.fireA.y) < 125) state.sabotage.fireA = true;
            if (!state.sabotage.fireB && hypot2(p.x - MAP.SABOTAGE_POINTS.fireB.x, p.y - MAP.SABOTAGE_POINTS.fireB.y) < 125) state.sabotage.fireB = true;
            if (state.sabotage.fireA && state.sabotage.fireB) {
              state.sabotage.type = null; state.sabotage.cooldownUntil = nowMs + 25000;
              showToast("🧯 宅邸火灾已被彻底扑灭！");
            }
          } else if (r.faction === "goose" && p.tasksDone < state.rules.tasksPerPlayer) {
            p.tasksDone++;
            state.tasksDone++;
            checkVictoryConditions();
          }
          p.ai.waitUntil = nowMs + 1600 + Math.random() * 2400;
          p.vx = 0; p.vy = 0;
        }
      } else {
        p.vx = (dx / dist) * speed;
        p.vy = (dy / dist) * speed;
        var prevX = p.x, prevY = p.y;
        moveEntity(p, p.vx * dt, p.vy * dt, false, nowMs);
        if (hypot2(p.x - prevX, p.y - prevY) < speed * dt * 0.25) {
          p.ai.stuckTime += dt;
          if (p.ai.stuckTime > 1.2) {
            p.ai.stuckTime = 0;
            p.ai.path = [];
            p.ai.waitUntil = nowMs + 500;
          }
        } else {
          p.ai.stuckTime = 0;
        }
      }
    }
  }

  function moveEntity(p, dx, dy, isLobby, nowMs) {
    var isGhost = !p.alive || (p.id === state.myId && state.astralActive);
    var res = MAP.resolveCircleCollision(p.x + dx, p.y + dy, 15, isLobby, nowMs, state.doorStates, isGhost);
    var moved = hypot2(res.x - p.x, res.y - p.y);
    p.x = res.x;
    p.y = res.y;
    if (Math.abs(dx) > 0.2) p.dir = dx >= 0 ? 1 : -1;
    if (moved > 0.15) p.animPhase += moved * 0.068;
    if (!isLobby) {
      var rm = MAP.getRoomAt(p.x, p.y, false);
      if (rm) p.lastSeenRoom = rm.name;
    }
  }

  function triggerSabotage(sabId, actor) {
    var now = Date.now();
    state.sabCd = 25;
    state.sabotage.type = sabId;
    state.sabotage.fireA = false;
    state.sabotage.fireB = false;
    state.sabotage.originX = actor ? actor.x : 1200;
    state.sabotage.originY = actor ? actor.y : 850;
    state.engineerPing = { x: state.sabotage.originX + (Math.random() - 0.5) * 90, y: state.sabotage.originY + (Math.random() - 0.5) * 90, until: now + 10000 };

    if (sabId === "lights") {
      state.sabotage.endMs = 0;
      showToast("💡 宅邸熄灯破坏！非鸭子视野骤降，快去书房配电箱修复！");
    } else if (sabId === "fire") {
      state.sabotage.endMs = now + 45000;
      showToast("🔥 宅邸失火 45s！请前往酒吧与茶室扑灭火灾！");
    } else if (sabId === "doors") {
      state.sabotage.endMs = now + 12000;
      for (var i = 0; i < MAP.DOORS.length; i++) state.doorStates[MAP.DOORS[i].id] = now + 12000;
      showToast("🚪 宅邸所有房门已被反锁 12 秒！");
    }
    playSfx("alarm");
  }

  // ── Main Canvas & Low-Spec Apple A5 Rendering Engine (DPR <= 1!) ──
  var canvas = document.getElementById("game-canvas");
  var ctx = canvas.getContext("2d");
  var dpr = 1; // Capped at 1 for iPhone 4s / iPad 2 512MB RAM & GPU fill-rate!

  function resizeCanvas(optW, optH) {
    dpr = 1;
    var w = (typeof optW === "number" && optW > 10) ? Math.max(window.innerWidth, optW) : window.innerWidth;
    var h = (typeof optH === "number" && optH > 10) ? Math.max(window.innerHeight, optH) : window.innerHeight;
    if (window.innerWidth > 10 && window.innerHeight > 10) {
      w = window.innerWidth;
      h = window.innerHeight;
    }
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
  }
  window.addEventListener("resize", function () { resizeCanvas(); resetJoyVisual(); }, false);
  resizeCanvas();

  function drawCharacterEntity(ctx, p, time, isLocal) {
    if (p.hiddenIn || p.swallowedBy) return;
    if (p.invisUntil > Date.now() && !isLocal && DATA.ROLES[state.players[state.myId].role].faction !== "duck") return;

    var showChar = (p.morphUntil > Date.now() && p.morphChar) ? p.morphChar : p.charKey;
    var showName = (p.morphUntil > Date.now() && p.morphName) ? p.morphName : p.name;
    var moving = hypot2(p.vx, p.vy) > 12;
    var frameIdx = moving ? (Math.floor(p.animPhase) % 6) : 0;

    ctx.save();
    var isGhost = !p.alive || (isLocal && state.astralActive);
    var floatY = isGhost ? Math.sin(time * 4 + p.x * 0.02) * 5 - 6 : (moving ? Math.abs(Math.sin(p.animPhase * 1.15)) * -4.5 : 0);
    if (isGhost) ctx.globalAlpha = 0.72;
    else if (p.invisUntil > Date.now()) ctx.globalAlpha = 0.32;

    ctx.fillStyle = "rgba(0,0,0,0.36)";
    MAP.ellipsePath(ctx, p.x, p.y + 3, 22, 8, 0); ctx.fill();
    ctx.strokeStyle = p.swatch || "#f59e0b";
    ctx.lineWidth = 3;
    MAP.ellipsePath(ctx, p.x, p.y + 2, 19, 6.5, 0); ctx.stroke();

    // Direct zero-WebGL draw from pre-baked PSP 3D PNG sprite atlas!
    var size = 94;
    if (window.HTT_PSP_BAKER && window.HTT_PSP_BAKER.drawFrame) {
      var pose = isGhost ? "ghost" : (moving ? (p.dir >= 0 ? "walkR" : "walkL") : "idle");
      window.HTT_PSP_BAKER.drawFrame(ctx, showChar, pose, frameIdx, p.x - size * 0.5, p.y - size + 10 + floatY, size, size);
    }

    if (p.bombUntil > Date.now()) {
      ctx.globalAlpha = 1;
      ctx.font = "22px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("💣", p.x, p.y - size - 2);
    }

    ctx.globalAlpha = isGhost ? 0.85 : 1;
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "center";
    var me = state.players[state.myId];
    var nameCol = "#ffffff";
    if (me && DATA.ROLES[me.role].faction === "duck" && DATA.ROLES[p.role].faction === "duck" && state.phase === "playing") {
      nameCol = "#f87171";
    } else if (state.phase === "lobby" && p.ready) {
      nameCol = "#86efac";
    }
    ctx.strokeStyle = "rgba(0,0,0,0.88)";
    ctx.lineWidth = 3.5;
    var label = (state.phase === "lobby" && p.ready ? "✓ " : "") + showName;
    ctx.strokeText(label, p.x, p.y - size + 10 + floatY);
    ctx.fillStyle = nameCol;
    ctx.fillText(label, p.x, p.y - size + 10 + floatY);
    ctx.restore();
  }

  function drawCorpseEntity(ctx, b) {
    ctx.save();
    ctx.fillStyle = "rgba(185, 28, 28, 0.84)";
    MAP.ellipsePath(ctx, b.x, b.y + 4, 30, 14, 0); ctx.fill();
    if (window.HTT_PSP_BAKER && window.HTT_PSP_BAKER.drawFrame) {
      window.HTT_PSP_BAKER.drawFrame(ctx, b.charKey, "dead", 0, b.x - 42, b.y - 46, 84, 84);
    }
    ctx.font = "bold 10.5px sans-serif"; ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(0,0,0,0.9)"; ctx.lineWidth = 3;
    ctx.strokeText(b.name, b.x, b.y + 24);
    ctx.fillStyle = "#fecaca";
    ctx.fillText(b.name, b.x, b.y + 24);
    ctx.restore();
  }

  var lastFrameMs = nowPerfMs();
  var lastPosBroadcast = 0;
  var lastHudTick = 0;

  function gameLoop(nowPerf) {
    var curPerf = nowPerf || nowPerfMs();
    var dt = Math.min(0.05, Math.max(0.001, (curPerf - lastFrameMs) * 0.001));
    lastFrameMs = curPerf;
    var nowMs = Date.now();
    var timeSec = curPerf * 0.001;

    var me = state.players[state.myId];
    var isLobby = (state.phase === "lobby");

    if (me && (isLobby || state.phase === "playing") && currentModalKind === "") {
      var mx = state.joy.dx, my = state.joy.dy;
      if (state.keys["w"] || state.keys["arrowup"]) my -= 1;
      if (state.keys["s"] || state.keys["arrowdown"]) my += 1;
      if (state.keys["a"] || state.keys["arrowleft"]) mx -= 1;
      if (state.keys["d"] || state.keys["arrowright"]) mx += 1;
      var mag = hypot2(mx, my);
      if (mag > 1) { mx /= mag; my /= mag; }

      if (!me.hiddenIn && !me.swallowedBy && mag > 0.05) {
        var spd = (!me.alive || state.astralActive) ? 235 : (isLobby ? 196 : 204);
        me.vx = mx * spd;
        me.vy = my * spd;
        state.lookAngle = Math.atan2(my, mx);
        moveEntity(me, me.vx * dt, me.vy * dt, isLobby, nowMs);
      } else {
        me.vx = 0; me.vy = 0;
      }

      if (state.wsConnected && nowMs - lastPosBroadcast > 85) {
        lastPosBroadcast = nowMs;
        sendWs("gd_pos", { x: Math.round(me.x), y: Math.round(me.y), dir: me.dir, vx: Math.round(me.vx), vy: Math.round(me.vy), hiddenIn: me.hiddenIn });
      }
    }

    if (state.phase === "playing" && me) {
      state.killCd = Math.max(0, state.killCd - dt);
      state.skillCd = Math.max(0, state.skillCd - dt);
      state.sabCd = Math.max(0, state.sabCd - dt);

      if (state.astralActive && nowMs > state.astralEndMs) {
        state.astralActive = false;
        me.x = state.astralBodyX; me.y = state.astralBodyY;
        showToast("✨ 灵魂已回归本体！");
      }

      if (state.sabotage.type === "doors" && nowMs > state.sabotage.endMs) {
        state.sabotage.type = null; state.sabotage.cooldownUntil = nowMs + 18000;
      }
      if (state.sabotage.type === "fire" && nowMs > state.sabotage.endMs) {
        triggerVictory("duck", "鸭子 胜利", "宅邸火灾未能及时扑灭，鸭子破坏获胜！", getFactionPlayers("duck"));
      }

      if (me.alive && DATA.ROLES[me.role].faction === "goose") {
        for (var bi = 0; bi < state.bodies.length; bi++) {
          var bb = state.bodies[bi];
          if (bb.hiddenToGeese && hypot2(me.x - bb.x, me.y - bb.y) < 50) {
            startMeeting(me, "不小心踩到了专业杀手留下的 " + bb.name + " 的尸体（自动报警）！", true);
            break;
          }
        }
      }

      for (var bk in state.players) {
        var bp = state.players[bk];
        if (!bp.alive || bp.bombUntil <= 0) continue;
        if (nowMs >= bp.bombUntil) {
          bp.bombUntil = 0;
          var planter = state.players[bp.bombPlanter] || bp;
          executeKill(planter, bp, { isBomb: true, ignoreGravy: true });
          showToast("💥 定时炸弹在 " + bp.name + " 身上引爆了！");
        } else {
          for (var ok in state.players) {
            var op = state.players[ok];
            if (op.id !== bp.id && op.alive && !op.swallowedBy && op.id !== bp.bombPlanter && hypot2(op.x - bp.x, op.y - bp.y) < 42) {
              op.bombUntil = bp.bombUntil;
              op.bombPlanter = bp.bombPlanter;
              bp.bombUntil = 0;
              if (op.id === state.myId) showToast("💣 " + bp.name + " 把定时炸弹传给了你！快传给别人！");
              break;
            }
          }
        }
      }
    }

    if (isLobby || state.phase === "playing") {
      for (var ak in state.players) {
        if (state.players[ak].isBot) updateBotAI(state.players[ak], dt, nowMs, isLobby);
      }
    }

    if (state.phase === "meeting" && state.meeting) {
      var m = state.meeting;
      var elapsed = (nowMs - m.stageStart) * 0.001;
      var bar = document.getElementById("meet-bar-fill");
      var titleEl = document.getElementById("meet-phase-title");
      if (m.stage === "opening") {
        titleEl.textContent = "开幕词";
        bar.style.background = "#22c55e";
        bar.style.width = Math.max(0, 100 - (elapsed / m.openingSec) * 100) + "%";
        if (elapsed >= m.openingSec) { m.stage = "discuss"; m.stageStart = nowMs; }
      } else if (m.stage === "discuss") {
        titleEl.textContent = "讨论";
        bar.style.background = "#4ade80";
        bar.style.width = Math.max(0, 100 - (elapsed / m.discussSec) * 100) + "%";
        if (elapsed >= m.discussSec) {
          m.stage = "voting"; m.stageStart = nowMs;
          renderMeetingGrid();
          var vMatchGen = state.matchGen, vMeetGen = state.meetingGen;
          for (var vk in state.players) {
            var vp = state.players[vk];
            if (vp.isBot && vp.alive && !m.votes[vp.id]) {
              (function (bot) {
                setTimeout(function () {
                  if (state.matchGen !== vMatchGen || state.meetingGen !== vMeetGen) return;
                  if (state.phase !== "meeting" || !state.meeting || state.meeting.stage !== "voting") return;
                  var sus = pickMostSuspiciousForAi(bot);
                  var target = (sus && Math.random() < 0.65) ? sus.id : "skip";
                  castVote(bot.id, target);
                }, 1800 + Math.random() * 9000);
              })(vp);
            }
          }
        }
      } else if (m.stage === "voting") {
        var frac = Math.max(0, 1 - elapsed / m.voteSec);
        titleEl.textContent = "投票";
        bar.style.background = frac > 0.35 ? "#eab308" : "#ef4444";
        bar.style.width = (frac * 100) + "%";
        if (elapsed >= m.voteSec) beginMeetingTally();
      } else if (m.stage === "tally") {
        titleEl.textContent = "跳过投票 / 计票结果";
        bar.style.background = "#ffffff";
        bar.style.width = "100%";
      }
    }

    // ── Render 2D Scene (Skip heavy world draw when covered by full-screen modal/meeting) ──
    var vw = window.innerWidth, vh = window.innerHeight;
    if (state.phase === "lobby" || state.phase === "playing" || state.phase === "reveal") {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = isLobby ? "#0b0514" : "#0e1522";
      ctx.fillRect(0, 0, vw, vh);

      var camTarget = me;
      if (me && !me.alive && state.spectateMode && state.spectateTargetId && state.players[state.spectateTargetId]) {
        camTarget = state.players[state.spectateTargetId];
      }
      if (camTarget) {
        state.camera.x += (camTarget.x - state.camera.x) * Math.min(1, dt * 10);
        state.camera.y += (camTarget.y - state.camera.y) * Math.min(1, dt * 10);
      }
      var zoom = Math.max(0.66, Math.min(1.18, Math.min(vw / 740, vh / 380)));
      state.camera.zoom = zoom;

      var halfVisW = (vw * 0.5) / zoom + 170;
      var halfVisH = (vh * 0.5) / zoom + 170;

      ctx.save();
      ctx.translate(vw * 0.5, vh * 0.5);
      ctx.scale(zoom, zoom);
      ctx.translate(-state.camera.x, -state.camera.y);

      // Layer 1: Viewport-Sliced Floor Cache (Low fill-rate on Apple A5!)
      MAP.drawFloorSlice(ctx, isLobby, state.camera.x, state.camera.y, vw, vh, zoom);

      if (!isLobby && Math.abs(state.camera.x - 1770) < halfVisW + 200 && Math.abs(state.camera.y - 350) < halfVisH + 200) {
        ctx.fillStyle = "#f8fafc";
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 1;
        for (var sp2 = 0; sp2 < state.studyPapers.length; sp2++) {
          var pp = state.studyPapers[sp2];
          pp.x += pp.vx * dt; pp.y += pp.vy * dt; pp.rot += pp.vr * dt;
          if (pp.x < 1595 || pp.x > 1945) pp.vx *= -1;
          if (pp.y < 185 || pp.y > 520) pp.vy *= -1;
          ctx.save();
          ctx.translate(pp.x, pp.y);
          ctx.rotate(pp.rot);
          ctx.fillRect(-7, -5, 14, 10);
          ctx.strokeRect(-7, -5, 14, 10);
          ctx.restore();
        }
      }

      if (!isLobby && me && me.alive) {
        for (var ti = 0; ti < state.myTasks.length; ti++) {
          var tk = state.myTasks[ti];
          if (tk.done) continue;
          if (Math.abs(tk.x - state.camera.x) > halfVisW || Math.abs(tk.y - state.camera.y) > halfVisH) continue;
          var gl = 0.55 + Math.sin(timeSec * 5 + ti) * 0.35;
          ctx.strokeStyle = "rgba(250, 204, 21, " + gl.toFixed(2) + ")";
          ctx.lineWidth = 3.5;
          ctx.beginPath(); ctx.arc(tk.x, tk.y, 28 + Math.sin(timeSec * 4) * 3, 0, Math.PI * 2); ctx.stroke();
        }
      }

      // Layer 2 & 3: Viewport-Culled + Y-Sorted Props, Corpses & PSP 3D Characters
      var drawList = [];
      var props = isLobby ? MAP.LOBBY_PROPS : MAP.PROPS;
      for (var pi = 0; pi < props.length; pi++) {
        var pr = props[pi];
        if (Math.abs(pr.x - state.camera.x) > halfVisW || Math.abs(pr.y - state.camera.y) > halfVisH) continue;
        drawList.push({ kind: "prop", ySort: pr.ySort, obj: pr });
      }
      var eyeX = camTarget ? camTarget.x : 1200;
      var eyeY = camTarget ? camTarget.y : 850;
      var viewerGhost = !me || !me.alive || state.astralActive;

      if (!isLobby) {
        for (var bi2 = 0; bi2 < state.bodies.length; bi2++) {
          var b = state.bodies[bi2];
          if (Math.abs(b.x - state.camera.x) > halfVisW || Math.abs(b.y - state.camera.y) > halfVisH) continue;
          if (b.hiddenToGeese && me && me.alive && DATA.ROLES[me.role].faction === "goose") continue;
          if (viewerGhost || state.birdwatchOn || MAP.hasLineOfSight(eyeX, eyeY, b.x, b.y, nowMs, state.doorStates)) {
            drawList.push({ kind: "body", ySort: b.y, obj: b });
          }
        }
      }
      for (var pk in state.players) {
        var pl = state.players[pk];
        if (!pl.alive && !viewerGhost && pl.id !== state.myId) continue;
        if (Math.abs(pl.x - state.camera.x) > halfVisW || Math.abs(pl.y - state.camera.y) > halfVisH) continue;
        if (!isLobby && pl.id !== state.myId && !viewerGhost && !state.birdwatchOn) {
          if (!MAP.hasLineOfSight(eyeX, eyeY, pl.x, pl.y, nowMs, state.doorStates)) continue;
        }
        drawList.push({ kind: "player", ySort: pl.y, obj: pl });
      }
      drawList.sort(function (a, b) { return a.ySort - b.ySort; });

      for (var di = 0; di < drawList.length; di++) {
        var it = drawList[di];
        if (it.kind === "prop") MAP.drawProp(ctx, it.obj, timeSec, state);
        else if (it.kind === "body") drawCorpseEntity(ctx, it.obj);
        else drawCharacterEntity(ctx, it.obj, timeSec, it.obj.id === state.myId);
      }

      // Layer 4: Wall Caps & Lockable Doors
      MAP.drawWallTops(ctx, isLobby, nowMs, state.doorStates, state.roomNum, state.hideCode);

      if (!isLobby && state.sabotage.type === "fire") {
        var fPts = [MAP.SABOTAGE_POINTS.fireA, MAP.SABOTAGE_POINTS.fireB];
        for (var fi = 0; fi < fPts.length; fi++) {
          if ((fi === 0 && state.sabotage.fireA) || (fi === 1 && state.sabotage.fireB)) continue;
          var fp = fPts[fi];
          ctx.fillStyle = "rgba(249,115,22,0.55)";
          ctx.beginPath(); ctx.arc(fp.x, fp.y, 34 + Math.sin(timeSec * 12 + fi) * 6, 0, Math.PI * 2); ctx.fill();
          ctx.font = "30px sans-serif"; ctx.textAlign = "center";
          ctx.fillText("🔥", fp.x, fp.y + 8);
        }
      }

      if (!isLobby && me && me.alive && me.role === "vulture" && state.bodies.length) {
        var vb = state.bodies[0], vbDist = hypot2(vb.x - me.x, vb.y - me.y);
        for (var vbi = 1; vbi < state.bodies.length; vbi++) {
          var d2 = hypot2(state.bodies[vbi].x - me.x, state.bodies[vbi].y - me.y);
          if (d2 < vbDist) { vbDist = d2; vb = state.bodies[vbi]; }
        }
        var vang = Math.atan2(vb.y - me.y, vb.x - me.x);
        var ax = me.x + Math.cos(vang) * 78, ay = me.y + Math.sin(vang) * 78;
        ctx.save(); ctx.translate(ax, ay); ctx.rotate(vang);
        ctx.fillStyle = "#38bdf8"; ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -11); ctx.lineTo(-5, 0); ctx.lineTo(-10, 11); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.restore();
      }

      ctx.restore();

      // Layer 5: Low-Overhead Cached 2D Raycast Line-of-Sight Shadow!
      if (!isLobby && camTarget) {
        var isDuck = me && DATA.ROLES[me.role].faction === "duck";
        MAP.renderVisibilityShadow(ctx, vw, vh, state.camera.x, state.camera.y, zoom, eyeX, eyeY, {
          isGhost: viewerGhost,
          isLobby: false,
          lightsOut: state.sabotage.type === "lights" && !isDuck,
          isDuck: isDuck,
          birdwatcherActive: state.birdwatchOn && me && me.role === "birdwatcher",
          lookAngle: state.lookAngle,
          nowMs: nowMs,
          doorStates: state.doorStates
        });
      }
    }

    if (isLobby && me && currentModalKind === "") {
      var wz = MAP.LOBBY_WARDROBE_ZONE;
      if (me.x > wz.x && me.x < wz.x + wz.w && me.y > wz.y && me.y < wz.y + wz.h) {
        if (!state._inWardrobeZone) {
          state._inWardrobeZone = true;
          renderWardrobeModal();
        }
      } else {
        state._inWardrobeZone = false;
      }
    }

    if (nowMs - lastHudTick > 140) {
      lastHudTick = nowMs;
      if (state.phase === "playing") {
        updateInGameHud();
        var mc = document.getElementById("minimap-canvas");
        if (mc) {
          var sabPts = [];
          if (state.sabotage.type === "lights") sabPts.push(MAP.SABOTAGE_POINTS.lights);
          if (state.sabotage.type === "fire") {
            if (!state.sabotage.fireA) sabPts.push(MAP.SABOTAGE_POINTS.fireA);
            if (!state.sabotage.fireB) sabPts.push(MAP.SABOTAGE_POINTS.fireB);
          }
          var camT = me;
          if (me && !me.alive && state.spectateMode && state.spectateTargetId && state.players[state.spectateTargetId]) {
            camT = state.players[state.spectateTargetId];
          }
          MAP.drawManorMapCanvas(mc.getContext("2d"), mc.width, mc.height, {
            full: false,
            me: camT,
            tasks: state.myTasks,
            sabPoints: sabPts,
            engineerPing: me && me.role === "engineer" ? state.engineerPing : null
          });
        }
      }
    }

    raf(gameLoop);
  }

  // ── Public UI Event Handlers (window.HTT_GD) ──
  window.HTT_GD = {
    _getState: function () { return state; },
    _forceOpenMeeting: function () {
      var me = state.players[state.myId];
      startMeeting(me, "在桌球室发现了尸体！", true);
    },
    _forceWin: function (fac) {
      triggerVictory(fac || "goose", fac === "duck" ? "鸭子 胜利" : "鹅 胜利", "测试对局结算！", getFactionPlayers(fac || "goose"));
    },

    hasActiveRoom: function () {
      return !!(state.wsConnected || state.wsWasConnected || state.phase !== "lobby");
    },
    onToggleHideCode: function () {
      playSfx("click");
      state.hideCode = !state.hideCode;
      updateLobbyHud();
    },
    onToggleReadyOrStart: function () {
      playSfx("click");
      if (!state.myReady) {
        state.myReady = true;
        if (state.players[state.myId]) state.players[state.myId].ready = true;
        sendWs("gd_hello", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: true, coins: state.qqCoins });
        updateLobbyHud();
        showToast("✅ 已准备！再次点击绿色按钮立即开始对局！");
      } else {
        startMatch();
      }
    },
    onStartNow: function () { startMatch(); },
    onOpenWardrobe: function () { playSfx("click"); renderWardrobeModal(); },
    onOpenRoomSettings: function () { playSfx("click"); renderRoomSettingsModal(); },
    onOpenMultiplayerModal: function () { playSfx("click"); renderMultiplayerModal(); },
    onOpenSettings: function () { playSfx("click"); renderSettingsModal(); },
    onOpenEncyclopedia: function (tab, rid) { playSfx("click"); renderEncyclopedia(tab || 0, rid); },
    onOpenFullMap: function () { playSfx("click"); renderFullMapModal(); },
    onOpenSabotageMenu: function () { playSfx("click"); renderSabotageMenu(); },
    onConfirmExit: function () { playSfx("click"); renderExitConfirmModal(); },
    onCloseModal: function () { playSfx("click"); closeModal(); },
    onOpenEggReward: function () { playSfx("click"); renderEggRewardModal(); },

    onReturnToLobby: function () {
      if (isMultiHumanActiveMatch()) {
        executeMidGameForfeit(false);
      }
      state.matchGen++;
      state.meetingGen++;
      closeModal();
      resetJoyVisual();
      state.keys = {};
      document.getElementById("victory-screen").classList.remove("show");
      document.getElementById("meeting-screen").classList.remove("show");
      document.getElementById("eject-screen").classList.remove("show");
      document.getElementById("report-banner").classList.remove("show");
      document.getElementById("role-splash").classList.remove("show");
      document.getElementById("kill-splash").classList.remove("show");
      document.getElementById("float-chat-panel").classList.remove("show");
      document.getElementById("game-hud").classList.remove("show");
      document.getElementById("lobby-hud").classList.remove("hidden");
      state.phase = "lobby";
      state.meeting = null;
      state.myReady = false;
      state.bodies = [];
      state.doorStates = {};
      state.sabotage = { type: null, endMs: 0, fireA: false, fireB: false, cooldownUntil: 0, originX: 0, originY: 0 };
      state.engineerPing = { x: 0, y: 0, until: 0 };
      state.tasksTotal = 0;
      state.tasksDone = 0;
      state.myTasks = [];
      state.killCd = 0;
      state.skillCd = 0;
      state.sabCd = 0;
      state.birdwatchOn = false;
      state.astralActive = false;
      state.astralEndMs = 0;
      state.spectateMode = false;
      state.spectateTargetId = null;
      state.emergencyLeft = 1;
      state.roundNum = 1;
      state._inWardrobeZone = false;
      var idx = 0;
      var spots = MAP.LOBBY_SPAWNS || [[422, 442], [412, 272], [716, 272], [724, 446], [442, 548], [734, 548], [344, 312], [744, 362]];
      for (var k in state.players) {
        var p = state.players[k];
        p.alive = true;
        p.diedThisRound = false;
        p.role = "goose";
        p.vx = 0; p.vy = 0;
        p.hiddenIn = null;
        p.morphChar = ""; p.morphName = ""; p.morphUntil = 0;
        p.invisUntil = 0;
        p.swallowedBy = null;
        p.infected = false;
        p.bombUntil = 0; p.bombPlanter = null;
        p.eatenCount = 0;
        p.vigilanteUsed = false;
        p.assassinShots = 2;
        p.killedThisRound = false;
        p.tasksDone = 0;
        p.ready = p.isBot;
        p.lastSeenRoom = "准备大厅";
        var sp0 = spots[idx++ % spots.length];
        var safeSp = MAP.resolveCircleCollision(sp0[0], sp0[1], 18, true, 0, null, false);
        p.x = safeSp.x; p.y = safeSp.y;
        p.ai.path = [];
        p.ai.targetTask = null;
        p.ai.witnessLog = [];
        p.ai.roomLog = [];
        p.ai.stuckTime = 0;
        p.ai.waitUntil = Date.now() + 1400 + Math.random() * 2400;
      }
      if (state.players[state.myId]) {
        state.camera.x = state.players[state.myId].x;
        state.camera.y = state.players[state.myId].y;
      }
      syncJoystickVisibility();
      updateLobbyHud();
    },

    onExitApp: function () {
      if (isMultiHumanActiveMatch()) {
        executeMidGameForfeit(false);
      }
      disconnectWs(false);
      stopNativeLan();
      try {
        if (window.parent && window.parent !== window && window.parent.closeIos6Deduction) {
          window.parent.closeIos6Deduction();
          return;
        }
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
          window.webkit.messageHandlers.httDeduction.postMessage({ action: "exit" });
          return;
        }
        if (window.HttDeductionBridge && window.HttDeductionBridge.closeGame) {
          window.HttDeductionBridge.closeGame();
          return;
        }
      } catch (e) {}
      closeModal();
      showToast("🚪 已触发退出（在原生 iOS/Android App 中会返回主菜单）");
    },

    onSetNick: function (v) {
      state.myName = String(v || "TOMY").replace(/^\s+|\s+$/g, "").slice(0, 14) || "TOMY";
      lsSet("htt_gd_nick", state.myName);
      if (state.players[state.myId]) state.players[state.myId].name = state.myName;
    },
    onPickChar: function (ck) {
      playSfx("click");
      state.myChar = ck;
      lsSet("htt_gd_char", ck);
      if (state.players[state.myId]) state.players[state.myId].charKey = ck;
      renderWardrobeModal();
    },
    onPickSwatch: function (hex) {
      playSfx("click");
      state.mySwatch = hex;
      lsSet("htt_gd_swatch", hex);
      if (state.players[state.myId]) state.players[state.myId].swatch = hex;
      renderWardrobeModal();
    },
    onSetRule: function (k, v) {
      playSfx("click");
      state.rules[k] = v;
      saveCfg();
      ensureLobbyPlayers();
      renderRoomSettingsModal();
    },
    onSetVol: function (k, v) {
      state.settings[k] = parseInt(v, 10) || 0;
      saveCfg();
    },
    onToggleFloatJoy: function () {
      state.settings.floatingJoy = !state.settings.floatingJoy;
      saveCfg();
      resetJoyVisual();
      renderSettingsModal();
    },
    onToggleDuties: function () {
      var box = document.getElementById("duties-box");
      if (box.classList.contains("collapsed")) box.classList.remove("collapsed");
      else box.classList.add("collapsed");
      document.getElementById("duties-arrow").textContent = box.classList.contains("collapsed") ? "▸" : "▾";
    },
    onToggleFloatChat: function () {
      playSfx("click");
      var panel = document.getElementById("float-chat-panel");
      if (panel.classList.contains("show")) panel.classList.remove("show");
      else panel.classList.add("show");
      renderChatStreams();
    },
    onSendChat: function (src) {
      var inp = document.getElementById(src === "meet" ? "meet-chat-input" : "float-chat-input");
      if (!inp) return;
      var txt = String(inp.value || "").replace(/^\s+|\s+$/g, "");
      if (!txt) return;
      inp.value = "";
      playSfx("click");
      pushChat(state.myName, txt, false, state.myChar);
      sendWs("gd_chat", { name: state.myName, charKey: state.myChar, text: txt });
      triggerAiChatReplies(txt);
    },
    onQuickChatHint: function () {
      var inp = document.getElementById("meet-chat-input");
      if (!inp) return;
      var me = state.players[state.myId];
      inp.value = "我刚才在" + (me ? me.lastSeenRoom : "桌球室") + "做任务，大家报下位置！";
      inp.focus();
    },

    onSetNetMode: function (m) {
      state.netMode = m === "local" ? "local" : "online";
      if (state.netMode === "online" && state.lanHostActive) stopNativeLan();
      renderMultiplayerModal();
    },
    onConnectOnline: function () {
      var ri = document.getElementById("mp-room");
      var wi = document.getElementById("mp-ws");
      if (ri && ri.value.replace(/^\s+|\s+$/g, "")) state.roomNum = ri.value.replace(/^\s+|\s+$/g, "");
      if (wi && wi.value.replace(/^\s+|\s+$/g, "")) state.serverUrl = wi.value.replace(/^\s+|\s+$/g, "");
      state.netMode = "online";
      connectWs(false);
      closeModal();
    },
    onToggleLanHost: function () {
      state.netMode = "local";
      if (state.lanHostActive) {
        stopNativeLan(); disconnectWs(false);
        showToast("🛑 已关闭面对面房间");
        renderMultiplayerModal();
        return;
      }
      if (window.HttDeductionBridge && window.HttDeductionBridge.startLanHost) {
        window.__httLanHostState(window.HttDeductionBridge.startLanHost(state.roomNum, state.myName));
      } else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "lan_host_start", roomCode: state.roomNum, hostName: state.myName });
        showToast("📡 正在开启 iOS 面对面局域网房...");
      } else {
        showToast("💡 请在 iOS 15+/Android 端开房，或直接填写局域网 ws:// 地址连接");
      }
    },
    onScanLanRooms: function () {
      if (window.HttDeductionBridge && window.HttDeductionBridge.startLanScan) window.HttDeductionBridge.startLanScan();
      else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) window.webkit.messageHandlers.httDeduction.postMessage({ action: "lan_scan_start" });
      showToast("🔍 正在扫描同一 Wi-Fi / 热点下的面对面房间...");
    },
    onJoinLanDirect: function () {
      var li = document.getElementById("mp-lan-ws");
      var url = normalizeLanWsUrl(li ? li.value : "");
      if (!url) { showToast("⚠️ 请输入房主 IP 或 ws:// 地址"); return; }
      state.lanUrl = url; state.netMode = "local";
      connectWs(false);
      closeModal();
    },
    onJoinDiscoveredLan: function (wsUrl, code) {
      if (code) state.roomNum = String(code);
      state.lanUrl = normalizeLanWsUrl(wsUrl);
      state.netMode = "local";
      connectWs(false);
      closeModal();
    },

    onUse: function () {
      var me = state.players[state.myId];
      if (!me || !me.alive || state.phase !== "playing") return;
      var ctxU = getUseContext(me);
      if (!ctxU) return;
      playSfx("click");
      if (ctxU.type === "unhide") {
        me.hiddenIn = null;
        showToast("🚪 已离开躲藏处");
      } else if (ctxU.type === "hide") {
        me.hiddenIn = ctxU.spot.id;
        showToast("🛡️ 已躲入【" + ctxU.spot.name + "】观察四周！");
      } else if (ctxU.type === "portal") {
        var nextIdx = ctxU.spot.links[Math.floor(Math.random() * ctxU.spot.links.length)];
        var dst = MAP.PORTALS[nextIdx];
        me.x = dst.x; me.y = dst.y + 24;
        showToast("🪞 通过穿行镜/暗道传送至【" + dst.name + "】！");
      } else if (ctxU.type === "bell") {
        state.emergencyLeft--;
        startMeeting(me, "在大厅敲响了紧急会议摇铃！", false);
      } else if (ctxU.type === "fix_lights") {
        state.sabotage.type = null; state.sabotage.cooldownUntil = Date.now() + 22000;
        showToast("💡 宅邸灯光已修复！");
        playSfx("task");
      } else if (ctxU.type === "fix_fireA" || ctxU.type === "fix_fireB") {
        if (ctxU.type === "fix_fireA") state.sabotage.fireA = true;
        else state.sabotage.fireB = true;
        if (state.sabotage.fireA && state.sabotage.fireB) {
          state.sabotage.type = null; state.sabotage.cooldownUntil = Date.now() + 25000;
          showToast("🧯 宅邸火灾已彻底扑灭！");
        } else {
          showToast("🧯 已扑灭 1/2 处火源！快去扑灭另一处！");
        }
        playSfx("task");
      } else if (ctxU.type === "task") {
        openModal("minigame", "🛠️ " + ctxU.task.title, 460);
        DATA.launchMiniGame(document.getElementById("modal-body"), ctxU.task, function (tk) {
          closeModal();
          tk.done = true;
          playSfx("task");
          playNativeVoice(me.charKey, "task");
          if (DATA.ROLES[me.role].faction === "goose") {
            me.tasksDone++;
            state.tasksDone++;
            showToast("✅ 完成任务：" + tk.title);
            checkVictoryConditions();
          } else {
            showToast("🎭 已伪装完成任务：" + tk.title);
          }
          updateInGameHud();
        }, closeModal);
      }
      updateInGameHud();
    },

    onReport: function () {
      var me = state.players[state.myId];
      if (!me || !me.alive || state.phase !== "playing" || me.role === "professional") return;
      var b = findReportableBody(me);
      if (b) startMeeting(me, "在【" + b.roomName + "】发现了 " + b.name + " 的尸体！", true);
    },

    onSkill: function () {
      var me = state.players[state.myId];
      if (!me || !me.alive || state.phase !== "playing") return;
      var r = DATA.ROLES[me.role];

      if (me.role === "birdwatcher") {
        state.birdwatchOn = !state.birdwatchOn;
        showToast(state.birdwatchOn ? "🔭 观鸟者远视已开启（可穿墙查看远方）" : "🔭 已恢复正常视野");
        return;
      }
      if (me.role === "astral") {
        if (state.astralActive) {
          state.astralActive = false; me.x = state.astralBodyX; me.y = state.astralBodyY;
          showToast("✨ 灵魂回归本体！");
        } else if (state.skillCd <= 0) {
          state.astralActive = true; state.astralBodyX = me.x; state.astralBodyY = me.y;
          state.astralEndMs = Date.now() + 7000; state.skillCd = 22;
          showToast("✨ 灵魂出窍 7 秒！可穿墙侦查全图！");
        }
        return;
      }
      if (me.role === "medium" && state.skillCd <= 0) {
        state.skillCd = 14;
        var gCount = 0; for (var k in state.players) if (!state.players[k].alive) gCount++;
        showToast("👻 通灵感知：当前宅邸共有 " + gCount + " 只幽灵！");
        return;
      }
      if (me.role === "invisible" && state.skillCd <= 0) {
        state.skillCd = 22; me.invisUntil = Date.now() + 8000;
        showToast("🫥 已隐身 8 秒，趁机潜行接近目标！");
        return;
      }
      if (me.role === "vulture" || (me.role === "cannibal" && me.eatenCount < 1)) {
        for (var i = 0; i < state.bodies.length; i++) {
          if (hypot2(me.x - state.bodies[i].x, me.y - state.bodies[i].y) < 115 && state.skillCd <= 0) {
            var eb = state.bodies.splice(i, 1)[0];
            me.eatenCount++;
            state.skillCd = 6;
            playSfx("kill");
            showToast("🍗 已吃掉 " + eb.name + " 的尸体！(" + me.eatenCount + (me.role === "vulture" ? "/2" : "/1") + ")");
            checkVictoryConditions();
            return;
          }
        }
      }
      if (r.canKill && state.killCd <= 0 && !(me.role === "vigilante" && me.vigilanteUsed)) {
        var kt = findNearestAliveTarget(me, 118, true);
        if (kt) {
          state.killCd = r.killCd || 20;
          executeKill(me, kt);
          return;
        }
      }
      if (me.role === "pelican" && state.skillCd <= 0) {
        var pt = findNearestAliveTarget(me, 118, false);
        if (pt) {
          state.skillCd = 20; pt.swallowedBy = me.id;
          playSfx("kill");
          showToast("🦤 已整吞 " + pt.name + "！开会前别被干掉！");
          checkVictoryConditions();
        }
      } else if (me.role === "pigeon" && state.skillCd <= 0) {
        var gt = findNearestAliveTarget(me, 118, false);
        if (gt && !gt.infected) {
          state.skillCd = 6; gt.infected = true;
          showToast("🦠 已感染 " + gt.name + "！");
          checkVictoryConditions();
        }
      } else if (me.role === "demolitionist" && state.skillCd <= 0) {
        var bt = findNearestAliveTarget(me, 118, true);
        if (bt) {
          state.skillCd = 22; bt.bombUntil = Date.now() + 12000; bt.bombPlanter = me.id;
          showToast("💣 已在 " + bt.name + " 身上放置 12 秒定时炸弹！");
        }
      } else if (me.role === "detective" && state.skillCd <= 0) {
        var dt = findNearestAliveTarget(me, 145, false);
        if (dt) {
          state.skillCd = 18;
          showToast(dt.killedThisRound ? ("🚨 查验结果：" + dt.name + " 本回合杀过人！") : ("✅ 查验结果：" + dt.name + " 本回合未杀人。"), 3600);
        }
      } else if (me.role === "morphling" && state.skillCd <= 0) {
        var mt = findNearestAliveTarget(me, 150, false);
        if (mt) {
          state.skillCd = 18; me.morphChar = mt.charKey; me.morphName = mt.name; me.morphUntil = Date.now() + 16000;
          showToast("🎭 已变身为 " + mt.name + "（持续 16 秒）！");
        }
      }
    },

    onTriggerSabotage: function (sabId) {
      closeModal();
      triggerSabotage(sabId, state.players[state.myId]);
    },

    onToggleSpectate: function () {
      state.spectateMode = !state.spectateMode;
      if (state.spectateMode) this.onCycleSpectate();
      else state.spectateTargetId = null;
      updateInGameHud();
    },
    onCycleSpectate: function () {
      var alive = [];
      for (var k in state.players) if (state.players[k].alive) alive.push(k);
      if (!alive.length) return;
      var cur = alive.indexOf(state.spectateTargetId);
      state.spectateTargetId = alive[(cur + 1) % alive.length];
      showToast("👁️ 正在观战：" + state.players[state.spectateTargetId].name);
    },

    onSelectMeetCard: function (pid) {
      if (!state.meeting || state.meeting.stage !== "voting") return;
      if (pid === null) {
        state.meeting.selectedTarget = null;
        renderMeetingGrid();
        return;
      }
      var tgt = state.players[pid];
      if (!tgt || !tgt.alive) return;
      state.meeting.selectedTarget = (state.meeting.selectedTarget === pid) ? null : pid;
      renderMeetingGrid();
    },
    onVote: function (targetId) {
      castVote(state.myId, targetId);
    },
    onOpenAssassinGuess: function (targetId) {
      if (!state.meeting || (state.meeting.stage !== "discuss" && state.meeting.stage !== "voting")) return;
      renderAssassinGuessModal(targetId);
    },
    onConfirmAssassinGuess: function (targetId, guessedRole) {
      closeModal();
      if (!state.meeting || (state.meeting.stage !== "discuss" && state.meeting.stage !== "voting")) return;
      var me = state.players[state.myId];
      var tgt = state.players[targetId];
      if (!me || !me.alive || !tgt || !tgt.alive || me.assassinShots <= 0) return;
      me.assassinShots--;
      if (tgt.role === guessedRole) {
        tgt.alive = false; tgt.diedThisRound = true;
        playSfx("kill");
        pushChat("系统", "🎯 刺客精准狙杀了 " + tgt.name + "！", true);
      } else {
        me.alive = false; me.diedThisRound = true;
        state.birdwatchOn = false; state.astralActive = false;
        playSfx("kill");
        pushChat("系统", "💥 刺客猜测失误，当场自爆！", true);
      }
      renderMeetingGrid();
      if (!checkVictoryConditions()) {
        checkAllVoted();
      }
    }
  };

  // ── Boot: Instant Pre-Baked PSP 3D Atlas Load -> Playable Pre-Game Lobby! ──
  ensureLobbyPlayers();
  pushChat("系统", "欢迎来到鹅鸭杀 · 放课后茶会宅邸！自由走动、走进左下衣柜换装，或点底部「准备？」立即发车！", true);
  if (window.HTT_PSP_BAKER) {
    window.HTT_PSP_BAKER.init(function () {
      renderChatStreams();
      if (currentModalKind === "wardrobe") renderWardrobeModal();
      if (state.phase === "meeting") renderMeetingGrid();
    });
  }
  raf(gameLoop);
})();
