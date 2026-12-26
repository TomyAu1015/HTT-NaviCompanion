/* ============================================================================
 * 1:1 Goose Goose Duck × K-ON! — Complete Game Engine
 * - Playable Pre-Game Waiting Lobby Room + Wardrobe Customizer
 * - Pure 2D Mallard Manor (12 Rooms) + Real-Time Raycast LoS Shadows + Y-Sort
 * - 23 Official GGD Roles + 8 Touch Mini-Games + Sabotages + Hiding/Portals
 * - Adaptive Floating Joystick (Inward Comfort Zone) + 1:1 GGD HUD
 * - 2-Column Meeting + Real Typing Chat + Smart AI Replies + Assassin Snipe
 * - Online (wss://azusa.online/ddz convoy_GD_*) & iOS/Android LAN Relay Sync
 * ============================================================================ */
(function () {
  "use strict";

  var MAP = window.GGD_MAP;
  var DATA = window.GGD_DATA;
  DATA.ensureAllChibiSprites();

  // ── URL Params & LocalStorage Helpers ──
  function parseQuery() {
    var out = {};
    var q = (location.search || "").replace(/^\?/, "");
    if (!q) return out;
    q.split("&").forEach(function (kv) {
      var p = kv.split("=");
      if (p[0]) out[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || "");
    });
    return out;
  }
  function lsGet(k, def) { try { var v = localStorage.getItem(k); return v !== null ? v : def; } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} }

  var params = parseQuery();
  var initWs = params.ws || lsGet("htt_gd_ws", "wss://azusa.online/ddz");
  var initLan = (params.mode === "local" || params.mode === "lan") || (initWs.indexOf("ws://") === 0 && initWs.indexOf("azusa.online") === -1);

  // ── WebAudio Synthesized High-Clarity GGD SFX (Zero Pop, iOS WKWebView & Android WebView Safe) ──
  var audioCtx = null;
  var noiseBuffer = null;
  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
    }
    if (audioCtx && (audioCtx.state === "suspended" || audioCtx.state === "interrupted")) {
      try {
        var res = audioCtx.resume();
        if (res && typeof res.catch === "function") res.catch(function () {});
      } catch (e) {}
    }
    if (audioCtx && !noiseBuffer) {
      try {
        var sr = audioCtx.sampleRate || 44100;
        var len = Math.floor(sr * 0.5);
        noiseBuffer = audioCtx.createBuffer(1, len, sr);
        var ch = noiseBuffer.getChannelData(0);
        for (var i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
      } catch (e) {}
    }
  }
  function unlockAudioOnce() { ensureAudio(); }
  window.addEventListener("pointerdown", unlockAudioOnce, { passive: true });
  window.addEventListener("touchstart", unlockAudioOnce, { passive: true });
  window.addEventListener("keydown", unlockAudioOnce, { passive: true });
  document.addEventListener("visibilitychange", function () {
    // NEVER disconnect or send gd_forfeit when backgrounded!
    if (!document.hidden) {
      if (audioCtx && (audioCtx.state === "suspended" || audioCtx.state === "interrupted")) {
        ensureAudio();
      }
      if (typeof window.__httAppForeground === "function") {
        window.__httAppForeground();
      }
    }
  });
  window.addEventListener("pageshow", function () {
    if (typeof window.__httAppForeground === "function") {
      window.__httAppForeground();
    }
  });
  window.addEventListener("focus", function () {
    if (typeof window.__httAppForeground === "function") {
      window.__httAppForeground();
    }
  });
  window.addEventListener("online", function () {
    if (typeof window.__httAppForeground === "function") {
      window.__httAppForeground();
    }
  });

  function toneBurst(oscType, f0, f1, tStart, dur, peakGain) {
    if (!audioCtx || peakGain <= 0.0008) return;
    var osc = audioCtx.createOscillator();
    var g = audioCtx.createGain();
    osc.type = oscType;
    osc.frequency.setValueAtTime(Math.max(20, f0), tStart);
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), tStart + dur);
    g.gain.setValueAtTime(0.0005, tStart);
    g.gain.linearRampToValueAtTime(peakGain, tStart + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0005, tStart + dur);
    osc.connect(g); g.connect(audioCtx.destination);
    osc.start(tStart); osc.stop(tStart + dur + 0.02);
  }

  function noiseBurst(tStart, dur, peakGain, filterType, freqStart, freqEnd, qVal) {
    if (!audioCtx || !noiseBuffer || peakGain <= 0.0008) return;
    var src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    var flt = audioCtx.createBiquadFilter();
    flt.type = filterType || "bandpass";
    flt.frequency.setValueAtTime(freqStart || 1200, tStart);
    if (freqEnd) flt.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), tStart + dur);
    if (qVal) flt.Q.setValueAtTime(qVal, tStart);
    var g = audioCtx.createGain();
    g.gain.setValueAtTime(0.0005, tStart);
    g.gain.linearRampToValueAtTime(peakGain, tStart + Math.min(0.015, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0005, tStart + dur);
    src.connect(flt); flt.connect(g); g.connect(audioCtx.destination);
    src.start(tStart); src.stop(tStart + dur + 0.02);
  }

  function playSfx(type) {
    if (!state.settings.sfxVol || !state.settings.masterVol) return;
    ensureAudio();
    if (!audioCtx) return;
    try {
      var now = audioCtx.currentTime;
      var vol = (state.settings.masterVol / 100) * (state.settings.sfxVol / 100) * 0.30;
      if (vol <= 0.003) return;
      if (type === "click") {
        toneBurst("triangle", 620, 920, now, 0.055, vol * 0.55);
      } else if (type === "kill") {
        // Metallic blade slash + deep visceral impact punch
        noiseBurst(now, 0.14, vol * 1.15, "highpass", 3400, 900, 1.2);
        toneBurst("sawtooth", 210, 44, now + 0.02, 0.28, vol * 1.25);
        toneBurst("sine", 130, 36, now + 0.01, 0.32, vol * 1.35);
      } else if (type === "bell") {
        // Emergency meeting triple brass bell clang
        for (var bi = 0; bi < 3; bi++) {
          var bt = now + bi * 0.16;
          toneBurst("triangle", 880, 860, bt, 0.18, vol * 0.9);
          toneBurst("sine", 1340, 1310, bt, 0.15, vol * 0.65);
          toneBurst("sine", 2120, 2060, bt, 0.12, vol * 0.35);
        }
      } else if (type === "report" || type === "alarm") {
        // Urgent corpse discovery horn & dramatic alert blast
        toneBurst("sawtooth", 587, 554, now, 0.20, vol * 0.85);
        toneBurst("square", 293, 277, now, 0.20, vol * 0.55);
        toneBurst("sawtooth", 659, 622, now + 0.22, 0.28, vol * 0.95);
        toneBurst("square", 330, 311, now + 0.22, 0.28, vol * 0.60);
      } else if (type === "sabotage") {
        // Urgent two-tone sabotage warning siren (lights / fire / locked doors)
        for (var si = 0; si < 2; si++) {
          var st = now + si * 0.30;
          toneBurst("square", 740, 720, st, 0.14, vol * 0.65);
          toneBurst("square", 520, 500, st + 0.15, 0.14, vol * 0.65);
        }
      } else if (type === "task") {
        // Crisp joyful ding-dong task completion chime
        toneBurst("sine", 1046.5, 1046.5, now, 0.14, vol * 0.85);
        toneBurst("triangle", 1568, 1568, now + 0.09, 0.24, vol * 0.95);
        toneBurst("sine", 2093, 2093, now + 0.11, 0.22, vol * 0.45);
      } else if (type === "vent") {
        // Metallic hatch/cabinet creak + hollow air whoosh
        noiseBurst(now, 0.20, vol * 0.75, "bandpass", 650, 240, 2.2);
        toneBurst("sawtooth", 240, 118, now, 0.18, vol * 0.55);
      } else if (type === "vote_tick") {
        // Crisp countdown woodblock tick
        toneBurst("triangle", 980, 740, now, 0.045, vol * 0.60);
      } else if (type === "eject") {
        // Suspenseful descending ejection chime
        toneBurst("sine", 440, 415, now, 0.18, vol * 0.8);
        toneBurst("sine", 330, 311, now + 0.17, 0.20, vol * 0.8);
        toneBurst("triangle", 220, 196, now + 0.34, 0.28, vol * 0.85);
      } else if (type === "coin" || type === "egg") {
        // Bright golden QQ coin jingle
        toneBurst("sine", 1318.5, 1318.5, now, 0.11, vol * 0.85);
        toneBurst("sine", 1760, 1760, now + 0.08, 0.14, vol * 0.90);
        toneBurst("triangle", 2093, 2093, now + 0.16, 0.24, vol * 0.80);
      } else if (type === "win") {
        // Triumphant victory arpeggio
        [523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) {
          toneBurst("triangle", f, f, now + i * 0.09, 0.28, vol * 0.85);
        });
      } else if (type === "lose") {
        // Dramatic descending minor cadence
        [392, 349.23, 311.13, 261.63].forEach(function (f, i) {
          toneBurst("sawtooth", f, f * 0.98, now + i * 0.11, 0.24, vol * 0.55);
        });
      }
    } catch (e) {}
  }
  // Character voice playback is intentionally disabled across all Game Room games (replaced by K-ON! BGM + crisp SFX).
  function playNativeVoice() {}

  function notifyNativeBgmSettings() {
    var enabled = !!state.settings.bgmEnabled;
    var vol = Math.max(0, Math.min(1, (state.settings.masterVol / 100) * (state.settings.bgmVol / 100)));
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "bgm_settings", enabled: enabled, volume: vol });
      } else if (window.HttDeductionBridge && window.HttDeductionBridge.setBgmSettings) {
        window.HttDeductionBridge.setBgmSettings(enabled, vol);
      }
    } catch (e) {}
  }

  function requestNativeQQCoinRefresh() {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "qq_coin_query" });
      } else if (window.HttDeductionBridge && window.HttDeductionBridge.refreshQQCoins) {
        window.HttDeductionBridge.refreshQQCoins();
      }
    } catch (e) {}
  }

  function submitNativeCoinSettlement(settlement) {
    if (!settlement || !settlement.eligible) return;
    var payload = {
      action: "qq_coin_settle",
      roomCode: state.roomNum,
      mode: settlement.mode,
      entryFee: settlement.entryFee,
      pool: settlement.pool,
      humanCount: settlement.humanCount,
      winnerHumanCount: settlement.winnerHumanCount,
      myDelta: settlement.myDelta,
      myPayout: settlement.myPayout,
      summary: settlement.headline
    };
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage(payload);
      } else if (window.HttDeductionBridge && window.HttDeductionBridge.submitCoinResult) {
        window.HttDeductionBridge.submitCoinResult(JSON.stringify(payload));
      }
    } catch (e) {}
    if (state.wsConnected && state.netMode === "online") {
      sendWs("gd_coin_settle", {
        mode: settlement.mode,
        entryFee: settlement.entryFee,
        pool: settlement.pool,
        humanCount: settlement.humanCount,
        rows: settlement.humanRows.map(function (r) {
          return { id: r.id, name: r.name, paid: r.paid, payout: r.payout, delta: r.delta, won: r.won };
        })
      });
    }
  }

  // ── Authentic PSP Ho-kago Live!! 3D Sprite Accessors (Zero Desktop Pets!) ──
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
  var isMpRoomEntry = !!(params.room || initLan);
  var hasSavedAiCount = (savedCfg.aiCount !== undefined && savedCfg.aiCount !== null && !isNaN(Number(savedCfg.aiCount)));
  var initialAiCount = hasSavedAiCount
    ? Math.max(0, Math.min(15, Math.floor(Number(savedCfg.aiCount))))
    : (isMpRoomEntry ? 0 : 5);
  var initialAiCustomized = hasSavedAiCount ? (savedCfg.aiCountCustomized !== false) : false;

  var state = {
    phase: "lobby", // "lobby" | "reveal" | "playing" | "meeting" | "eject" | "victory"
    myId: "p_" + Math.random().toString(36).slice(2, 8),
    myName: params.nick || lsGet("htt_gd_nick", "TOMY"),
    myChar: params.charKey || lsGet("htt_gd_char", "yui"),
    mySwatch: lsGet("htt_gd_swatch", "#f59e0b"),
    platform: params.plat || "web",
    roomNum: params.room || lsGet("htt_gd_room", String(104000 + Math.floor(Math.random() * 899))),
    hideCode: false,
    netMode: initLan ? "local" : "online",
    serverUrl: initLan ? "wss://azusa.online/ddz" : initWs,
    lanUrl: initLan ? initWs : lsGet("htt_gd_lan_ws", ""),
    ws: null,
    wsConnected: false,
    wsManualClose: false,
    wsDesired: false,
    wsRetryCount: 0,
    wsRetryTimer: null,
    wsPingInterval: null,
    wsDisconnectGraceTimer: null,
    wsFgCheckTimer: null,
    wsLastActivityAt: 0,
    lanHostActive: false,
    lanHostUrl: "",
    lanHostLocalUrl: "",
    lanRooms: [],
    lanScanning: false,

    // Lobby Rules Config (Customizable in Pre-Game Room!)
    rules: {
      aiCount: initialAiCount,
      aiCountCustomized: initialAiCustomized,
      targetPlayers: initialAiCount + 1,
      duckCount: savedCfg.duckCount !== undefined ? Math.max(1, Math.min(3, parseInt(savedCfg.duckCount, 10) || 1)) : 1,
      neutralCount: savedCfg.neutralCount !== undefined ? Math.max(0, Math.min(2, parseInt(savedCfg.neutralCount, 10) || 0)) : 1,
      tasksPerPlayer: savedCfg.tasksPerPlayer || 4,
      enabledRoles: Object.keys(DATA.ROLES)
    },
    settings: {
      masterVol: savedCfg.masterVol !== undefined ? savedCfg.masterVol : 90,
      bgmEnabled: savedCfg.bgmEnabled !== undefined ? savedCfg.bgmEnabled : (params.bgmOn !== "0"),
      bgmVol: savedCfg.bgmVol !== undefined ? savedCfg.bgmVol : (function () {
        var raw = parseFloat(params.bgmVol);
        if (isNaN(raw)) return 45;
        if ((raw > 0 && raw < 1) || (raw === 1 && String(params.bgmVol).indexOf(".") !== -1)) {
          return Math.round(raw * 100);
        }
        return Math.max(0, Math.min(100, Math.round(raw)));
      })(),
      sfxVol: savedCfg.sfxVol !== undefined ? savedCfg.sfxVol : 85,
      floatingJoy: savedCfg.floatingJoy !== undefined ? savedCfg.floatingJoy : true
    },

    // Native QQ Group Coin Account State (synced from iOS KOnQQCoinBinder / Android QQCoinBinder)
    qqCoin: {
      bound: params.qqBound === "1" || params.qqBound === "true",
      coins: (params.qqBound === "1" || params.qqBound === "true")
        ? Math.max(0, parseInt(params.qqCoins || "0", 10) || 0)
        : ((params.qqCoins !== undefined && parseInt(params.qqCoins, 10) > 0) ? parseInt(params.qqCoins, 10) : 1000),
      uid: params.qqUid || ""
    },
    matchWasOnlineServer: false,
    matchSettled: false,
    lastWinInfo: null,

    // Live Match Entities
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

    // Personal Role Timers & Abilities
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

    // Match / Meeting Generation Counters (prevents stale cross-match timers!)
    matchGen: 0,
    meetingGen: 0,
    lastAiReplyText: "",
    lastAiReplyAt: 0,

    // Meeting State
    meeting: null,
    chatLog: [],
    unreadChat: 0,

    // Ambient World Particles (Study flying papers, footsteps dust)
    studyPapers: [],
    camera: { x: 550, y: 370, zoom: 1.0 },
    lastWinInfo: null,
    matchWasOnlineServer: false,
    lastVoteTickSec: -1,

    // Input State
    joy: { active: false, pointerId: null, dx: 0, dy: 0, ox: 0, oy: 0 },
    keys: {}
  };

  // Seed Study floating papers (just like video 00:29!)
  for (var sp = 0; sp < 14; sp++) {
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
      aiCount: state.rules.aiCount,
      aiCountCustomized: !!state.rules.aiCountCustomized,
      targetPlayers: state.rules.targetPlayers,
      duckCount: state.rules.duckCount,
      neutralCount: state.rules.neutralCount,
      tasksPerPlayer: state.rules.tasksPerPlayer,
      masterVol: state.settings.masterVol,
      bgmEnabled: state.settings.bgmEnabled,
      bgmVol: state.settings.bgmVol,
      sfxVol: state.settings.sfxVol,
      floatingJoy: state.settings.floatingJoy
    }));
  }

  function getDisplayMyCoins() {
    if (state.qqCoin.bound) return Math.max(0, Math.floor(Number(state.qqCoin.coins) || 0));
    return Math.max(0, Math.floor(Number(state.qqCoin.coins) || 1000));
  }

  function isActiveMultiHumanMatch() {
    var activePhase = (state.phase === "playing" || state.phase === "meeting" || state.phase === "reveal" || state.phase === "eject");
    return activePhase && getHumanCount() > 1 && !state.matchSettled;
  }

  function buildForfeitCoinSettlement(quitterId, quitterName) {
    var allPlayers = Object.keys(state.players).map(function (k) { return state.players[k]; });
    var humanPlayers = allPlayers.filter(function (p) { return p && !p.isBot; });
    var aiCount = allPlayers.length - humanPlayers.length;
    if (humanPlayers.length < 2) return null;
    var remainingHumans = humanPlayers.filter(function (p) { return p.id !== quitterId; });
    var penalty = Math.max(1, remainingHumans.length);
    var share = Math.floor(penalty / Math.max(1, remainingHumans.length));
    var rem = penalty - share * remainingHumans.length;
    var humanRows = humanPlayers.map(function (p) {
      var isQuitter = (p.id === quitterId);
      var rIdx = remainingHumans.indexOf(p);
      var bonus = (!isQuitter && rIdx >= 0 && rIdx < rem) ? 1 : 0;
      var payout = isQuitter ? 0 : (share + bonus);
      var delta = isQuitter ? -penalty : payout;
      return {
        id: p.id,
        name: p.name || (isQuitter ? (quitterName || "逃跑玩家") : "玩家"),
        charKey: p.charKey || "yui",
        role: p.role || "goose",
        won: !isQuitter,
        paid: isQuitter ? penalty : 0,
        payout: payout,
        delta: delta,
        remainderBonus: bonus
      };
    });
    var myRow = humanRows.find(function (r) { return r.id === state.myId; }) || { delta: 0, payout: 0, paid: 0 };
    return {
      eligible: true,
      forfeit: true,
      quitterId: quitterId,
      quitterName: quitterName || "逃跑玩家",
      mode: "forfeit_settlement",
      entryFee: penalty,
      pool: penalty,
      humanCount: humanPlayers.length,
      aiCount: aiCount,
      winnerHumanCount: remainingHumans.length,
      baseShare: share,
      remainder: rem,
      headline: "🚨 " + (quitterName || "玩家") + " 中途逃跑认负 · 已强制扣除 " + penalty + " 金币结算给其余真人",
      ruleNote: "多人真人对局中途强退/离开视为逃跑认负，立即结算金币；AI 默认 1000 金币不参与结算。",
      humanRows: humanRows,
      myDelta: myRow.delta,
      myPayout: myRow.payout,
      myPaid: myRow.paid
    };
  }

  function enforceMidGameForfeit(quitterId, quitterName, isLocalSelf) {
    if (state.matchSettled) return null;
    var st = buildForfeitCoinSettlement(quitterId, quitterName);
    if (!st) return null;
    state.matchSettled = true;
    state.qqCoin.coins = Math.max(0, getDisplayMyCoins() + st.myDelta);
    if (state.players[state.myId]) state.players[state.myId].coins = state.qqCoin.coins;
    if (state.players[quitterId] && !state.players[quitterId].isBot) {
      state.players[quitterId].coins = Math.max(0, (state.players[quitterId].coins || 1000) - st.entryFee);
    }
    var isOnlineSrv = !!state.matchWasOnlineServer || (state.netMode === "online" && state.wsConnected && isRemoteOnlineServerUrl(state.serverUrl));
    if (isOnlineSrv) {
      submitNativeCoinSettlement(st);
    }
    if (isLocalSelf) {
      sendWs("gd_forfeit", {
        quitterId: state.myId,
        quitterName: state.myName,
        penalty: st.entryFee,
        settlement: st
      });
    }
    updateLobbyHud();
    return st;
  }

  // ── Pure QQ Group Coin Settlement Calculator (AI Excluded · 1 Coin Entry · Winners Split Pool) ──
  function isRemoteOnlineServerUrl(url) {
    var u = String(url || "").trim().toLowerCase();
    if (!u || (u.indexOf("ws://") !== 0 && u.indexOf("wss://") !== 0)) return false;
    if (u.indexOf("://192.168.") >= 0 || u.indexOf("://10.") >= 0 || u.indexOf("://172.") >= 0 ||
        u.indexOf("://127.") >= 0 || u.indexOf("://localhost") >= 0) {
      return false;
    }
    return true;
  }

  function computeQQCoinSettlement(opts) {
    var playersList = Array.isArray(opts.players) ? opts.players : [];
    var winnersList = Array.isArray(opts.winners) ? opts.winners : [];
    var myId = opts.myId || "";
    var isOnlineServer = !!(opts.isOnlineServer);
    var humanPlayers = playersList.filter(function (p) { return p && !p.isBot; });
    var aiCount = playersList.length - humanPlayers.length;
    var winnerIds = {};
    winnersList.forEach(function (w) { if (w && w.id) winnerIds[w.id] = true; });

    var humanCount = humanPlayers.length;
    var eligible = humanCount >= 2;

    if (!eligible) {
      var mode = "ai_practice";
      var practiceRows = humanPlayers.map(function (p) {
        return {
          id: p.id,
          name: p.name,
          charKey: p.charKey || "yui",
          role: p.role || "goose",
          won: !!winnerIds[p.id],
          paid: 0,
          payout: 0,
          delta: 0,
          remainderBonus: 0
        };
      });
      return {
        eligible: false,
        mode: mode,
        entryFee: 0,
        pool: 0,
        humanCount: humanCount,
        aiCount: aiCount,
        winnerHumanCount: humanPlayers.filter(function (p) { return !!winnerIds[p.id]; }).length,
        baseShare: 0,
        remainder: 0,
        headline: "单人 AI 局 · 当前金币 " + getDisplayMyCoins() + " 金币（AI 默认 1000 金币）",
        ruleNote: "≥2 名真人同局时按金币结算（每人 1 金币，赢家真人平分；AI 默认 1000 金币且不参与金币增减）。",
        humanRows: practiceRows,
        myDelta: 0,
        myPayout: 0,
        myPaid: 0
      };
    }

    var entryFee = 1;
    var pool = humanCount * entryFee;
    var winningHumans = humanPlayers.filter(function (p) { return !!winnerIds[p.id]; });
    var losingHumans = humanPlayers.filter(function (p) { return !winnerIds[p.id]; });

    if (winningHumans.length === 0) {
      // Pure AI won: refund all human entry fees so no human loses coins to AI!
      var refundRows = humanPlayers.map(function (p) {
        return {
          id: p.id,
          name: p.name,
          charKey: p.charKey || "yui",
          role: p.role || "goose",
          won: false,
          paid: entryFee,
          payout: entryFee,
          delta: 0,
          remainderBonus: 0
        };
      });
      return {
        eligible: true,
        mode: "ai_won_refund",
        entryFee: entryFee,
        pool: pool,
        humanCount: humanCount,
        aiCount: aiCount,
        winnerHumanCount: 0,
        baseShare: entryFee,
        remainder: 0,
        headline: "本局获胜方均为 AI · 真人投入的 1 金币已全额退回",
        ruleNote: "AI 不扣也不领 QQ 群金币，所有真人净盈亏均为 0 金币。",
        humanRows: refundRows,
        myDelta: 0,
        myPayout: entryFee,
        myPaid: entryFee
      };
    }

    // Deterministic fair integer split among winning real humans (sum(payout) === pool, sum(delta) === 0)
    var sortedWinners = winningHumans.slice().sort(function (a, b) {
      var aliveDiff = (b.alive ? 1 : 0) - (a.alive ? 1 : 0);
      if (aliveDiff !== 0) return aliveDiff;
      var taskDiff = (b.tasksDone || 0) - (a.tasksDone || 0);
      if (taskDiff !== 0) return taskDiff;
      return String(a.id).localeCompare(String(b.id));
    });
    var baseShare = Math.floor(pool / sortedWinners.length);
    var remainder = pool % sortedWinners.length;
    var payoutMap = {};
    var remMap = {};
    for (var wi = 0; wi < sortedWinners.length; wi++) {
      var extra = wi < remainder ? 1 : 0;
      payoutMap[sortedWinners[wi].id] = baseShare + extra;
      remMap[sortedWinners[wi].id] = extra;
    }

    var settledRows = [];
    sortedWinners.forEach(function (p) {
      var pay = payoutMap[p.id];
      settledRows.push({
        id: p.id,
        name: p.name,
        charKey: p.charKey || "yui",
        role: p.role || "goose",
        won: true,
        paid: entryFee,
        payout: pay,
        delta: pay - entryFee,
        remainderBonus: remMap[p.id] || 0
      });
    });
    losingHumans.forEach(function (p) {
      settledRows.push({
        id: p.id,
        name: p.name,
        charKey: p.charKey || "yui",
        role: p.role || "goose",
        won: false,
        paid: entryFee,
        payout: 0,
        delta: -entryFee,
        remainderBonus: 0
      });
    });

    var myRow = settledRows.find(function (r) { return r.id === myId; }) || { delta: 0, payout: 0, paid: 0 };
    return {
      eligible: true,
      mode: "online_settled",
      entryFee: entryFee,
      pool: pool,
      humanCount: humanCount,
      aiCount: aiCount,
      winnerHumanCount: sortedWinners.length,
      baseShare: baseShare,
      remainder: remainder,
      headline: "在线真人 QQ 群金币结算 · 共 " + humanCount + " 名真人 · 奖池 " + pool + " 金币",
      ruleNote: remainder > 0
        ? "每人投入 1 金币，赢家 " + sortedWinners.length + " 名真人平分 " + pool + " 金币（整除余 " + remainder + " 金币按存活/任务优先分配，AI 不参与）。"
        : "每人投入 1 金币，赢家 " + sortedWinners.length + " 名真人平分 " + pool + " 金币（AI 不扣也不领金币）。",
      humanRows: settledRows,
      myDelta: myRow.delta,
      myPayout: myRow.payout,
      myPaid: myRow.paid
    };
  }

  // ── Toast Banner ──
  var toastTimer = null;
  function showToast(msg, ms) {
    var el = document.getElementById("ggd-toast");
    if (!el) return;
    el.textContent = msg;
    el.style.display = "block";
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.style.display = "none"; }, ms || 2600);
  }

  // ── Player Management & AI Spawning ──
  function makePlayer(id, name, charKey, swatch, isBot) {
    return {
      id: id,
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
      // AI brain fields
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

  function getHumanCount() {
    var n = 0;
    for (var k in state.players) if (state.players[k] && !state.players[k].isBot) n++;
    return Math.max(1, n);
  }
  function getBotCount() {
    var n = 0;
    for (var k in state.players) if (state.players[k] && state.players[k].isBot) n++;
    return n;
  }
  function getMaxAiCount() {
    return Math.max(0, 16 - getHumanCount());
  }
  function getRoleLimits(totalPlayers) {
    var total = Math.max(0, Math.floor(Number(totalPlayers) || 0));
    if (total < 3) {
      return { total: total, canStart: false, maxDucks: 1, maxNeuts: 0 };
    }
    var maxDucks = Math.max(1, Math.min(3, Math.floor((total - 1) / 2)));
    var clampedDucks = Math.max(1, Math.min(maxDucks, parseInt(state.rules.duckCount, 10) || 1));
    var maxNeuts = Math.max(0, Math.min(2, total - 2 * clampedDucks - 1));
    return { total: total, canStart: true, maxDucks: maxDucks, maxNeuts: maxNeuts };
  }
  function rebalanceRoleCounts() {
    var humans = getHumanCount();
    var maxAi = Math.max(0, 16 - humans);
    state.rules.aiCount = Math.max(0, Math.min(maxAi, Math.floor(Number(state.rules.aiCount) || 0)));
    var total = humans + state.rules.aiCount;
    state.rules.targetPlayers = total;
    var lim = getRoleLimits(total);
    if (lim.canStart) {
      state.rules.duckCount = Math.max(1, Math.min(lim.maxDucks, parseInt(state.rules.duckCount, 10) || 1));
      var maxN = Math.max(0, Math.min(2, total - 2 * state.rules.duckCount - 1));
      state.rules.neutralCount = Math.max(0, Math.min(maxN, parseInt(state.rules.neutralCount, 10) || 0));
    } else {
      state.rules.duckCount = 1;
      state.rules.neutralCount = 0;
    }
    var geese = Math.max(0, total - state.rules.duckCount - state.rules.neutralCount);
    return {
      humans: humans,
      aiCount: state.rules.aiCount,
      total: total,
      maxAi: maxAi,
      canStart: lim.canStart,
      maxDucks: lim.maxDucks,
      maxNeuts: lim.canStart ? Math.max(0, Math.min(2, total - 2 * state.rules.duckCount - 1)) : 0,
      ducks: state.rules.duckCount,
      neuts: state.rules.neutralCount,
      geese: geese
    };
  }
  function broadcastRoomCfg() {
    if (!state.wsConnected || !isHost()) return;
    sendWs("gd_room_cfg", {
      aiCount: state.rules.aiCount,
      duckCount: state.rules.duckCount,
      neutralCount: state.rules.neutralCount,
      tasksPerPlayer: state.rules.tasksPerPlayer
    });
  }
  function applyRemoteRoomCfg(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    if (cfg.aiCount !== undefined && !isNaN(Number(cfg.aiCount))) {
      state.rules.aiCount = Math.max(0, Math.min(15, Math.floor(Number(cfg.aiCount))));
    }
    if (cfg.duckCount !== undefined && !isNaN(Number(cfg.duckCount))) {
      state.rules.duckCount = Math.max(1, Math.min(3, Math.floor(Number(cfg.duckCount))));
    }
    if (cfg.neutralCount !== undefined && !isNaN(Number(cfg.neutralCount))) {
      state.rules.neutralCount = Math.max(0, Math.min(2, Math.floor(Number(cfg.neutralCount))));
    }
    if (cfg.tasksPerPlayer !== undefined && !isNaN(Number(cfg.tasksPerPlayer))) {
      state.rules.tasksPerPlayer = Math.max(2, Math.min(8, Math.floor(Number(cfg.tasksPerPlayer))));
    }
    if (state.phase === "lobby") {
      ensureLobbyPlayers();
      if (currentModalKind === "room_settings") renderRoomSettingsModal();
      else if (currentModalKind === "multiplayer") renderMultiplayerModal();
    }
  }
  function clearRemoteHumans() {
    var removed = false;
    for (var k in state.players) {
      if (state.players[k] && !state.players[k].isBot && k !== state.myId) {
        delete state.players[k];
        removed = true;
      }
    }
    if (removed && state.phase === "lobby") ensureLobbyPlayers();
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

    var existingBots = [];
    for (var k in state.players) {
      if (state.players[k].isBot) existingBots.push(k);
    }
    existingBots.sort(function (a, b) {
      var na = parseInt(a.replace("bot_", ""), 10) || 0;
      var nb = parseInt(b.replace("bot_", ""), 10) || 0;
      return na - nb;
    });
    var info = rebalanceRoleCounts();
    var desiredBots = info.aiCount;
    while (existingBots.length > desiredBots) {
      delete state.players[existingBots.pop()];
    }
    var usedChars = {};
    var usedNames = {};
    for (var k2 in state.players) {
      usedChars[state.players[k2].charKey] = (usedChars[state.players[k2].charKey] || 0) + 1;
      usedNames[state.players[k2].name] = true;
    }
    var botIdx = 1;
    while (existingBots.length < desiredBots) {
      var bid = "bot_" + botIdx++;
      if (state.players[bid]) continue;
      // Pick the least-used K-ON! character so all 8 PSP models appear cleanly before repeating
      var pickChar = DATA.CHARACTERS[0];
      var minUse = 1e9;
      for (var ci = 0; ci < DATA.CHARACTERS.length; ci++) {
        var cObj = DATA.CHARACTERS[ci];
        var cnt = usedChars[cObj.key] || 0;
        if (cnt < minUse) { minUse = cnt; pickChar = cObj; }
      }
      usedChars[pickChar.key] = (usedChars[pickChar.key] || 0) + 1;
      var botName = pickChar.name;
      if (usedNames[botName]) {
        var suffix = 2;
        while (usedNames[pickChar.name + " (" + suffix + ")"]) suffix++;
        botName = pickChar.name + " (" + suffix + ")";
      }
      usedNames[botName] = true;
      var sw = DATA.SWATCH_COLORS[(existingBots.length + 2) % DATA.SWATCH_COLORS.length].hex;
      var bp = makePlayer(bid, botName, pickChar.key, sw, true);
      var sp = lobbySpots[(existingBots.length + 1) % lobbySpots.length];
      var safeSp = MAP.resolveCircleCollision(sp[0], sp[1], 18, true, 0, null, false);
      bp.x = safeSp.x; bp.y = safeSp.y;
      bp.ai.waitUntil = Date.now() + 1400 + Math.random() * 2400;
      state.players[bid] = bp;
      existingBots.push(bid);
    }
    rebalanceRoleCounts();
    updateLobbyHud();
  }

  function isHost() {
    var ids = [];
    for (var k in state.players) if (!state.players[k].isBot) ids.push(k);
    ids.sort();
    return ids.length === 0 || ids[0] === state.myId;
  }

  // ── Online & Face-to-Face LAN WebSocket Sync (100% Compatible with azusa.online & LAN Relays!) ──
  function wireRoomCode() {
    var clean = String(state.roomNum || "104826").replace(/[^a-zA-Z0-9_]/g, "");
    return "convoy_GD_" + (clean || "104826");
  }
  function sendWs(kind, payload) {
    if (!state.ws || state.ws.readyState !== 1) return;
    var msg = { kind: kind, roomCode: wireRoomCode(), senderPeerName: state.myName, senderCharId: 1, pid: state.myId };
    if (payload) for (var k in payload) msg[k] = payload[k];
    try { state.ws.send(JSON.stringify(msg)); } catch (e) {}
  }
  function normalizeLanWsUrl(raw) {
    var s = String(raw || "").trim();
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
  function startWsPingInterval() {
    if (state.wsPingInterval) { clearInterval(state.wsPingInterval); state.wsPingInterval = null; }
    state.wsPingInterval = setInterval(function () {
      if (state.ws && state.ws.readyState === 1) {
        sendWs("convoy_ping", { t: Date.now() });
      }
    }, 12000);
  }
  function stopWsPingInterval() {
    if (state.wsPingInterval) { clearInterval(state.wsPingInterval); state.wsPingInterval = null; }
  }
  function clearWsDisconnectGraceTimer() {
    if (state.wsDisconnectGraceTimer) { clearTimeout(state.wsDisconnectGraceTimer); state.wsDisconnectGraceTimer = null; }
  }
  function clearWsFgCheckTimer() {
    if (state.wsFgCheckTimer) { clearTimeout(state.wsFgCheckTimer); state.wsFgCheckTimer = null; }
  }
  function armWsDisconnectGraceTimer() {
    if (state.wsDisconnectGraceTimer) return;
    // 4.5s silent foreground reconnect grace window so briefly switching apps never flashes disconnect errors
    state.wsDisconnectGraceTimer = setTimeout(function () {
      state.wsDisconnectGraceTimer = null;
      if (!state.wsManualClose && state.wsDesired && (!state.ws || state.ws.readyState !== 1)) {
        state.wsConnected = false;
        updateLobbyHud();
        if (!document.hidden) {
          showToast("⚠️ 网络波动，正在自动重连房间 #" + state.roomNum + "...", 2800);
        }
      }
    }, 4500);
  }
  function connectWs(isRetry) {
    if (state.wsRetryTimer) { clearTimeout(state.wsRetryTimer); state.wsRetryTimer = null; }
    clearWsFgCheckTimer();
    // Silently close any stale socket without marking wsManualClose or clearing remote players
    if (state.ws) {
      var prevWs = state.ws;
      state.ws = null;
      try { prevWs.onopen = prevWs.onmessage = prevWs.onclose = prevWs.onerror = null; prevWs.close(); } catch (e) {}
    }
    stopWsPingInterval();
    state.wsManualClose = false;
    state.wsDesired = true;
    if (!isRetry) state.wsRetryCount = 0;
    lsSet("htt_gd_nick", state.myName);
    lsSet("htt_gd_char", state.myChar);
    lsSet("htt_gd_room", state.roomNum);
    if (state.netMode === "online") {
      lsSet("htt_gd_ws", state.serverUrl);
      try {
        if (window.HttDeductionBridge && window.HttDeductionBridge.saveServerUrl) {
          window.HttDeductionBridge.saveServerUrl(state.serverUrl);
        }
      } catch (e) {}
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
        var wasRetry = !!isRetry;
        clearWsDisconnectGraceTimer();
        clearWsFgCheckTimer();
        state.wsConnected = true;
        state.wsRetryCount = 0;
        state.wsLastActivityAt = Date.now();
        startWsPingInterval();
        sendWs("gd_hello", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady, coins: getDisplayMyCoins(), rejoin: wasRetry, reconnect: wasRetry, phase: state.phase });
        sendWs("convoy_ping", { t: Date.now() });
        if (state.phase !== "lobby") {
          sendWs("gd_resync_req", { phase: state.phase });
        }
        if (!wasRetry) {
          pushChat("系统", "✅ 已连接" + (state.netMode === "local" ? "面对面局域网" : "在线跨端房") + " #" + state.roomNum, true);
          showToast("✅ 已连接房间 #" + state.roomNum);
        }
        updateLobbyHud();
      };
      ws.onmessage = function (ev) {
        if (state.ws !== ws) return;
        state.wsLastActivityAt = Date.now();
        try { var obj = JSON.parse(ev.data); if (obj && obj.kind) handleWsMsg(obj); } catch (e) {}
      };
      ws.onclose = function () {
        if (state.ws !== ws) return;
        stopWsPingInterval();
        clearWsFgCheckTimer();
        state.ws = null;
        if (state.wsManualClose || !state.wsDesired) {
          clearWsDisconnectGraceTimer();
          state.wsConnected = false;
          updateLobbyHud();
          return;
        }
        // Do NOT immediately flash disconnect error when briefly switching apps!
        // Hold UI steady during the 4.5s grace window while silently reconnecting with bounded backoff.
        armWsDisconnectGraceTimer();
        if (document.hidden) {
          state.wsRetryCount = 0;
          state.wsRetryTimer = setTimeout(function () {
            if (!state.wsManualClose && state.wsDesired && (!state.ws || state.ws.readyState !== 1)) {
              connectWs(true);
            }
          }, 4000);
        } else {
          var delays = [600, 1200, 2400, 4500, 8000, 15000];
          var delayMs = delays[Math.min(state.wsRetryCount, delays.length - 1)];
          state.wsRetryCount++;
          state.wsRetryTimer = setTimeout(function () {
            if (!state.wsManualClose && state.wsDesired && (!state.ws || state.ws.readyState !== 1)) {
              connectWs(true);
            }
          }, delayMs);
        }
      };
      ws.onerror = function () {
        if (state.ws !== ws) return;
        // Let onclose handle silent auto-reconnect without immediately flashing error UI
      };
    } catch (e) {
      if (!state.wsManualClose && state.wsDesired) {
        armWsDisconnectGraceTimer();
        var delaysErr = [600, 1200, 2400, 4500, 8000, 15000];
        var errDelay = delaysErr[Math.min(state.wsRetryCount, delaysErr.length - 1)];
        state.wsRetryCount++;
        state.wsRetryTimer = setTimeout(function () {
          if (!state.wsManualClose && state.wsDesired && (!state.ws || state.ws.readyState !== 1)) {
            connectWs(true);
          }
        }, errDelay);
      }
    }
  }
  function disconnectWs(silent) {
    stopWsPingInterval();
    clearWsDisconnectGraceTimer();
    clearWsFgCheckTimer();
    if (!silent) {
      state.wsManualClose = true;
      state.wsDesired = false;
    }
    if (state.wsRetryTimer) { clearTimeout(state.wsRetryTimer); state.wsRetryTimer = null; }
    if (state.ws) {
      var old = state.ws; state.ws = null;
      try {
        old.onopen = old.onmessage = old.onclose = old.onerror = null;
        // Only send gd_leave/leaveRoom on explicit disconnect, NEVER during silent reconnect!
        if (!silent && old.readyState === 1) {
          old.send(JSON.stringify({ kind: "gd_leave", roomCode: wireRoomCode(), pid: state.myId }));
          old.send(JSON.stringify({ kind: "leaveRoom", roomCode: wireRoomCode(), pid: state.myId }));
        }
        old.close();
      } catch (e) {}
    }
    if (!silent) {
      state.wsConnected = false;
      clearRemoteHumans();
    }
  }
  window.__httAppForeground = function () {
    ensureAudio();
    if (state.wsManualClose || !state.wsDesired) return;
    if (!state.ws || state.ws.readyState === 2 || state.ws.readyState === 3) {
      state.wsRetryCount = 0;
      if (state.wsRetryTimer) { clearTimeout(state.wsRetryTimer); state.wsRetryTimer = null; }
      connectWs(true);
    } else if (state.ws.readyState === 1) {
      var fgCheckAt = Date.now();
      sendWs("convoy_ping", { t: fgCheckAt });
      sendWs("gd_hello", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady, coins: getDisplayMyCoins(), rejoin: true, reconnect: true, phase: state.phase });
      if (state.phase !== "lobby") {
        sendWs("gd_resync_req", { phase: state.phase });
      }
      clearWsFgCheckTimer();
      state.wsFgCheckTimer = setTimeout(function () {
        state.wsFgCheckTimer = null;
        if (state.wsManualClose || !state.wsDesired || document.hidden) return;
        if (state.wsLastActivityAt < fgCheckAt || !state.ws || state.ws.readyState !== 1) {
          state.wsRetryCount = 0;
          connectWs(true);
        }
      }, 3000);
    }
  };
  window.__httAppVisibility = function (visible) {
    // NEVER trigger gd_forfeit or close WebSocket on transient backgrounding!
    if (visible) {
      window.__httAppForeground();
    }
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
    state.lanRooms = Array.isArray(rooms) ? rooms : [];
    if (currentModalKind === "multiplayer") renderMultiplayerModal();
  };
  window.__httQQCoinState = function (info) {
    if (typeof info === "string") { try { info = JSON.parse(info); } catch (e) { return; } }
    if (!info) return;
    if (info.bound !== undefined) state.qqCoin.bound = !!info.bound;
    if (info.coins !== undefined && !isNaN(Number(info.coins))) {
      var nc = Math.max(0, Math.floor(Number(info.coins)));
      if (state.qqCoin.bound || nc > 0) state.qqCoin.coins = nc;
    }
    if (info.uid !== undefined) state.qqCoin.uid = String(info.uid || "");
    if (state.players[state.myId]) state.players[state.myId].coins = getDisplayMyCoins();
    updateLobbyHud();
    if (state.phase === "playing") updateInGameHud();
    if (currentModalKind === "coin_settlement") renderCoinSettlementModal(true);
    if (currentModalKind === "multiplayer") renderMultiplayerModal();
  };
  window.__httBgmState = function (info) {
    if (typeof info === "string") { try { info = JSON.parse(info); } catch (e) { return; } }
    if (!info) return;
    if (info.enabled !== undefined) state.settings.bgmEnabled = !!info.enabled;
    if (info.volume !== undefined && !isNaN(Number(info.volume))) {
      state.settings.bgmVol = Math.max(0, Math.min(100, Math.round(Number(info.volume) * 100)));
    }
    saveCfg();
    if (currentModalKind === "settings") renderSettingsModal();
  };
  window.__httForceResize = function (w, h) {
    resizeCanvas(w, h);
    resetJoyVisual();
  };
  window.addEventListener("beforeunload", function () {
    // Only clean up local timers & GPU caches on WebView unload; explicit exit handles forfeit in onExitApp().
    // NEVER send gd_forfeit or gd_leave on passive visibilitychange/pagehide/blur/beforeunload!
    stopWsPingInterval();
    clearWsDisconnectGraceTimer();
    clearWsFgCheckTimer();
    if (MAP && MAP.releaseCaches) { try { MAP.releaseCaches(); } catch (e) {} }
    if (window.HTT_PSP_BAKER && window.HTT_PSP_BAKER.release) { try { window.HTT_PSP_BAKER.release(); } catch (e) {} }
  });

  function handleWsMsg(obj) {
    if (obj.kind === "convoy_pong") return;
    var pid = obj.pid;
    if (!pid || pid === state.myId) return;
    if (obj.kind === "gd_hello") {
      if (!state.players[pid]) {
        state.players[pid] = makePlayer(pid, obj.name || "轻音玩家", obj.charKey || "mio", obj.swatch || "#38bdf8", false);
        state.players[pid].coins = (typeof obj.coins === "number" && !isNaN(obj.coins)) ? Math.max(0, Math.floor(obj.coins)) : 1000;
        pushChat("系统", obj.name + " 加入游戏！", true);
        ensureLobbyPlayers();
      } else {
        state.players[pid].name = obj.name || state.players[pid].name;
        state.players[pid].charKey = obj.charKey || state.players[pid].charKey;
        state.players[pid].swatch = obj.swatch || state.players[pid].swatch;
        state.players[pid].ready = !!obj.ready;
        if (typeof obj.coins === "number" && !isNaN(obj.coins)) state.players[pid].coins = Math.max(0, Math.floor(obj.coins));
      }
      var ackPayload = { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady, coins: getDisplayMyCoins() };
      if (isHost()) {
        ackPayload.roomCfg = {
          aiCount: state.rules.aiCount,
          duckCount: state.rules.duckCount,
          neutralCount: state.rules.neutralCount,
          tasksPerPlayer: state.rules.tasksPerPlayer
        };
      }
      sendWs("gd_hello_ack", ackPayload);
      updateLobbyHud();
    } else if (obj.kind === "gd_hello_ack") {
      if (!state.players[pid]) {
        state.players[pid] = makePlayer(pid, obj.name || "轻音玩家", obj.charKey || "mio", obj.swatch || "#38bdf8", false);
        state.players[pid].coins = (typeof obj.coins === "number" && !isNaN(obj.coins)) ? Math.max(0, Math.floor(obj.coins)) : 1000;
        ensureLobbyPlayers();
      } else {
        state.players[pid].name = obj.name || state.players[pid].name;
        state.players[pid].charKey = obj.charKey || state.players[pid].charKey;
        state.players[pid].swatch = obj.swatch || state.players[pid].swatch;
        if (typeof obj.coins === "number" && !isNaN(obj.coins)) state.players[pid].coins = Math.max(0, Math.floor(obj.coins));
      }
      state.players[pid].ready = !!obj.ready;
      if (obj.roomCfg && !isHost()) applyRemoteRoomCfg(obj.roomCfg);
      updateLobbyHud();
    } else if (obj.kind === "gd_room_cfg") {
      if (!isHost()) applyRemoteRoomCfg(obj);
    } else if (obj.kind === "gd_resync_req" || obj.kind === "gd_sync_req") {
      if (isHost() && state.phase !== "lobby") {
        var snapPlayers = {};
        for (var sk in state.players) {
          var sp = state.players[sk];
          snapPlayers[sk] = { id: sp.id, name: sp.name, charKey: sp.charKey, swatch: sp.swatch, isBot: !!sp.isBot, alive: !!sp.alive, x: sp.x, y: sp.y, role: sp.role, tasksDone: sp.tasksDone || 0, coins: sp.coins || 1000 };
        }
        sendWs("gd_resync_state", { targetPid: pid, phase: state.phase, roundNum: state.roundNum, players: snapPlayers });
      }
      if (obj.kind === "gd_sync_req") {
        sendWs("gd_hello_ack", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady, coins: getDisplayMyCoins() });
        var meSync = state.players[state.myId];
        if (meSync) {
          sendWs("gd_pos", { x: Math.round(meSync.x), y: Math.round(meSync.y), dir: meSync.dir, vx: Math.round(meSync.vx || 0), vy: Math.round(meSync.vy || 0), hiddenIn: meSync.hiddenIn });
        }
      }
    } else if (obj.kind === "gd_resync_state") {
      if (obj.targetPid && obj.targetPid !== state.myId) return;
      if (obj.players) {
        for (var rk in obj.players) {
          var rp = obj.players[rk];
          if (state.players[rk]) {
            state.players[rk].alive = !!rp.alive;
            state.players[rk].x = rp.x;
            state.players[rk].y = rp.y;
            if (rp.role) state.players[rk].role = rp.role;
            if (typeof rp.tasksDone === "number") state.players[rk].tasksDone = rp.tasksDone;
          }
        }
        if (state.phase === "playing") updateInGameHud();
      }
    } else if (obj.kind === "gd_forfeit") {
      var qId = obj.quitterId || pid;
      var qName = obj.quitterName || (state.players[qId] ? state.players[qId].name : "玩家");
      if (isActiveMultiHumanMatch()) {
        var fSt = enforceMidGameForfeit(qId, qName, false);
        pushChat("系统", "🚨 " + qName + " 中途强退逃跑，已按认负扣除金币结算给其余真人！", true);
        showToast("🚨 " + qName + " 中途逃跑认负，金币已结算！", 3800);
        if (fSt) {
          var remainingWinPlayers = Object.keys(state.players).map(function (k) { return state.players[k]; }).filter(function (p) { return p && !p.isBot && p.id !== qId; });
          triggerVictory("goose", "逃跑判负 · 金币结算", qName + " 中途强退逃跑，已强制扣除金币赔付给其余真人玩家！", remainingWinPlayers);
          state.lastWinInfo.settlement = fSt;
          state.lastWinInfo.submitted = true;
        }
      }
      if (state.players[qId]) { delete state.players[qId]; }
    } else if (obj.kind === "gd_leave") {
      if (state.players[pid]) {
        var leftName = state.players[pid].name;
        var leftIsHuman = !state.players[pid].isBot;
        if (leftIsHuman && isActiveMultiHumanMatch()) {
          var lSt = enforceMidGameForfeit(pid, leftName, false);
          pushChat("系统", "🚨 " + leftName + " 中途强退逃跑，已按认负扣除金币结算给其余真人！", true);
          showToast("🚨 " + leftName + " 中途逃跑认负，金币已结算！", 3800);
          if (lSt) {
            var remHumans = Object.keys(state.players).map(function (k) { return state.players[k]; }).filter(function (p) { return p && !p.isBot && p.id !== pid; });
            triggerVictory("goose", "逃跑判负 · 金币结算", leftName + " 中途强退逃跑，已强制扣除金币赔付给其余真人玩家！", remHumans);
            state.lastWinInfo.settlement = lSt;
            state.lastWinInfo.submitted = true;
          }
          delete state.players[pid];
        } else {
          pushChat("系统", leftName + " 离开游戏！", true);
          delete state.players[pid];
          ensureLobbyPlayers();
        }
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

  // ── Chat System (Unified Across Lobby, In-Game, and Meeting + Smart AI Replies!) ──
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

  // Smart AI responds naturally to whatever the human types in Meeting or Lobby (with anti-spam dedup!)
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
    var txt = String(userText || "").trim();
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
        var pickL = lobbyReplies.filter(function (s) { return s !== state.lastAiReplyText; });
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
          var other = bots.find(function (x) { return x.id !== responder.id && DATA.ROLES[x.role].faction === "goose"; }) || bots[0];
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
        var pickG = generic.filter(function (s) { return s !== state.lastAiReplyText; });
        reply = pickG[Math.floor(Math.random() * pickG.length)] || generic[0];
      }
      if (reply === state.lastAiReplyText) reply = "收到，" + responder.name + " 正在" + roomNow + "这边核对线索。";
      state.lastAiReplyText = reply;
      pushChat(responder.name, reply, false, responder.charKey);
    }, delay);
  }

  // ── Match Start & Role Assignment (Full 23-Role Authentic Distribution) ──
  function startMatch() {
    var pids = Object.keys(state.players);
    if (pids.length < 3) {
      showToast("⚠️ 当前共 " + pids.length + " 人，至少需要 3 人（2 鹅 + 1 鸭）才可开局！请点「+」加 AI 或邀请好友", 3600);
      return;
    }
    var roleInfo = rebalanceRoleCounts();
    state.matchGen++;
    state.meetingGen++;
    var myMatchGen = state.matchGen;
    state.matchWasOnlineServer = (state.netMode === "online" && state.wsConnected && isRemoteOnlineServerUrl(state.serverUrl));
    state.matchSettled = false;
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
    state.killCd = 12;
    state.skillCd = 10;
    state.sabCd = 14;
    state.birdwatchOn = false;
    state.astralActive = false;
    state.astralEndMs = 0;
    state.spectateMode = false;
    state.spectateTargetId = null;
    state.emergencyLeft = 1;

    // Shuffle players for role assignment
    var shuffled = pids.slice().sort(function () { return Math.random() - 0.5; });
    var duckPool = ["professional", "assassin", "morphling", "invisible", "cannibal", "demolitionist", "duck"].sort(function () { return Math.random() - 0.5; });
    var neutPool = ["vulture", "dodo", "pelican", "falcon", "pigeon"].sort(function () { return Math.random() - 0.5; });
    var goosePool = ["sheriff", "detective", "canadian", "celebrity", "engineer", "vigilante", "birdwatcher", "medium", "gravy", "astral", "goose"].sort(function () { return Math.random() - 0.5; });

    var nDucks = roleInfo.ducks;
    var nNeuts = roleInfo.neuts;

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

    // Spawn everyone around the Grand Lower Corridor & Billiard Hall (16 verified collision-free slots!)
    var spawns = [
      [1150, 1155], [1260, 1155], [1345, 1150], [1040, 1155],
      [1425, 1145], [965, 1160],  [1230, 965],  [1040, 965],
      [1390, 965],  [1490, 1155], [880, 1155],  [1585, 1155],
      [1120, 965],  [1310, 965],  [1030, 760],  [1380, 760]
    ];
    state.tasksTotal = 0;
    state.tasksDone = 0;
    for (var i = 0; i < pids.length; i++) {
      var p = state.players[pids[i]];
      var sp = spawns[i % spawns.length];
      var safeM = MAP.resolveCircleCollision(sp[0], sp[1], 15, false, 0, null, false);
      p.x = safeM.x; p.y = safeM.y;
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

    // Assign my personal task list (4 tasks from Mallard Manor's 8 touch mini-games)
    var shuffledTasks = MAP.TASK_SPOTS.slice().sort(function () { return Math.random() - 0.5; });
    state.myTasks = shuffledTasks.slice(0, state.rules.tasksPerPlayer).map(function (t) {
      return { id: t.id, game: t.game, title: t.title, room: t.room, x: t.x, y: t.y, done: false };
    });

    // Show 1:1 GGD Full-Screen Role Reveal Splash!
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

  // ── Kill, Swallowing, Corpse & Cutscene Handling ──
  function executeKill(killer, victim, opts) {
    if (!victim || !victim.alive) return;
    opts = opts || {};
    var kr = DATA.ROLES[killer.role];
    var vr = DATA.ROLES[victim.role];

    // Gravy (肉汁) protection: cannot be killed unless alone with killer (verified with LoS & visibility)!
    if (victim.role === "gravy" && !opts.ignoreGravy) {
      var witnesses = 0;
      var nowG = Date.now();
      for (var k in state.players) {
        var o = state.players[k];
        if (o.alive && o.id !== killer.id && o.id !== victim.id && !o.swallowedBy && !o.hiddenIn &&
            Math.hypot(o.x - victim.x, o.y - victim.y) < 235 &&
            MAP.hasLineOfSight(o.x, o.y, victim.x, victim.y, nowG, state.doorStates)) {
          witnesses++;
        }
      }
      if (witnesses > 0) {
        if (killer.id === state.myId) showToast("💰 目标是肉汁！有其他玩家在场时无法击杀！");
        return;
      }
    }

    // Sheriff misfire check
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
      window.HTT_GD && window.HTT_GD.onCycleSpectate();
    }
    if (killer.role === "vigilante") killer.vigilanteUsed = true;

    // Free anyone swallowed by victim if victim was Pelican!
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

    // Celebrity alert to all living Geese!
    if (victim.role === "celebrity") {
      var me = state.players[state.myId];
      if (me && DATA.ROLES[me.role].faction === "goose") {
        showToast("🌟 网红警报：" + victim.name + " 刚刚遇害了！", 4000);
        playSfx("alarm");
      }
    }

    // Canadian Goose auto-report after 1.1s!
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

  function pelicanSwallow(pelican, victim) {
    if (!pelican || !victim || !victim.alive || victim.swallowedBy) return;
    victim.swallowedBy = pelican.id;
    victim.bombUntil = 0;
    victim.bombPlanter = null;
    if (victim.id === state.myId) {
      state.birdwatchOn = false; state.astralActive = false;
      showToast("🦤 你被鹈鹕吞进了肚子里！等开会或队友击败鹈鹕！");
    } else if (pelican.id === state.myId) {
      playSfx("kill");
      showToast("🦤 已整吞 " + victim.name + "！开会前别被干掉！");
    }
    // Canadian Goose auto-report also triggers on Pelican swallow (matches official role description!)
    if (victim.role === "canadian" && pelican.alive) {
      var cgGen = state.matchGen;
      setTimeout(function () {
        if (state.matchGen === cgGen && state.phase === "playing" && pelican.alive && victim.swallowedBy === pelican.id) {
          startMeeting(pelican, "吞掉了加拿大鹅 " + victim.name + "（自动报警）", true);
        }
      }, 1100);
    }
    checkVictoryConditions();
  }

  var killSplashTimer = null;
  function showKillCutscene(killer, victim) {
    document.getElementById("ks-killer-img").src = getAvatarUrl(killer.charKey, true);
    document.getElementById("ks-killer-name").textContent = killer.name;
    document.getElementById("ks-victim-img").src = getAvatarUrl(victim.charKey, true);
    document.getElementById("ks-victim-name").textContent = victim.name;
    var el = document.getElementById("kill-splash");
    el.classList.add("show");
    if (killSplashTimer) clearTimeout(killSplashTimer);
    killSplashTimer = setTimeout(function () {
      killSplashTimer = null;
      el.classList.remove("show");
    }, 1450);
  }

  // ── Victory Condition Checks (1:1 GGD Rules Including Neutrals!) ──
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
    // Pigeon wins if every other living player is infected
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
    // Tasks complete -> Goose wins!
    if (state.tasksTotal > 0 && state.tasksDone >= state.tasksTotal) {
      triggerVictory("goose", "鹅 胜利", "所有宅邸任务已 100% 完成！", getFactionPlayers("goose"));
      return true;
    }
    // Falcon / Pelican last survivor
    if (aliveFalcon > 0 && aliveTotal <= 2 && aliveDuck === 0) {
      triggerVictory("neutral", "猎鹰 胜利", "猎鹰笑到最后统治了宅邸！", getRolePlayers("falcon"));
      return true;
    }
    if (alivePelican > 0 && aliveTotal <= 1) {
      triggerVictory("neutral", "鹈鹕 胜利", "鹈鹕吞噬了所有竞争对手！", getRolePlayers("pelican"));
      return true;
    }
    // Duck numerical superiority (when no Falcon alive)
    if (aliveDuck > 0 && aliveFalcon === 0 && aliveDuck >= (aliveTotal - aliveDuck)) {
      triggerVictory("duck", "鸭子 胜利", "鸭子阵营掌控了鹅鸭杀宅邸！", getFactionPlayers("duck"));
      return true;
    }
    // All Ducks & Killer Neutrals eliminated -> Goose wins!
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
    state.meetingGen++;
    closeModal();
    resetJoyVisual();
    document.getElementById("meeting-screen").classList.remove("show");
    document.getElementById("eject-screen").classList.remove("show");
    document.getElementById("report-banner").classList.remove("show");
    document.getElementById("game-hud").classList.remove("show");
    state.meeting = null;
    state.phase = "victory";
    state.matchSettled = true;
    syncJoystickVisibility();
    var winArr = (winners || []).slice();
    state.lastWinInfo = {
      winClass: winClass,
      title: title,
      sub: sub,
      winners: winArr,
      settlement: null,
      submitted: false
    };

    var vs = document.getElementById("victory-screen");
    vs.className = "show win-" + winClass;
    document.getElementById("vic-title").textContent = title;
    document.getElementById("vic-sub").textContent = sub;

    var rosterHtml = "";
    for (var k in state.players) {
      var p = state.players[k];
      var r = DATA.ROLES[p.role];
      rosterHtml += '<div class="vic-chip"><img src="' + getAvatarUrl(p.charKey) + '" />' +
        '<div class="vn">' + escHtml(p.name) + '</div>' +
        '<div class="vr" style="color:' + r.color + '">' + escHtml(r.name) + '</div></div>';
    }
    document.getElementById("vic-roster").innerHTML = rosterHtml;

    var winHtml = "";
    winArr.slice(0, 5).forEach(function (w) {
      winHtml += '<div style="display:flex;flex-direction:column;align-items:center">' +
        '<div style="font-size:11px;font-weight:900;color:#fef08a">' + escHtml(w.name) + '</div>' +
        '<img src="' + getAvatarUrl(w.charKey, true) + '" /></div>';
    });
    document.getElementById("vic-winners").innerHTML = winHtml;
    var iWon = winArr.some(function (w) { return w && w.id === state.myId; });
    playSfx(iWon ? "win" : "lose");
    requestNativeQQCoinRefresh();
  }

  // ── 1:1 GGD Meeting Flow (开幕词 -> 讨论 -> 投票 -> 等待中 -> 跳过投票 -> Ejection) ──
  function startMeeting(caller, reasonText, isBodyReport) {
    if (state.phase === "meeting" || state.phase === "victory" || state.phase === "lobby" || state.phase === "reveal" || state.phase === "eject") return;
    state.meetingGen++;
    var myMeetGen = state.meetingGen;
    var myMatchGen = state.matchGen;
    closeModal();
    resetJoyVisual();
    DATA.stopActiveMiniGame();
    document.getElementById("float-chat-panel").classList.remove("show");

    // Clear active fire / door sabotages when meeting is triggered (prevents post-meeting instant fire loss)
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

    // Any players inside Pelican belly die when a meeting is called!
    for (var k in state.players) {
      var p = state.players[k];
      if (p.swallowedBy) {
        p.alive = false; p.diedThisRound = true; p.swallowedBy = null;
      }
      p.hiddenIn = null;
      p.infected = false;
      p.bombUntil = 0;
    }

    // Show full-screen red Report Banner (video 03:08 / 09:08!)
    document.getElementById("rb-ava").src = getAvatarUrl(caller ? caller.charKey : state.myChar, true);
    document.getElementById("rb-text").textContent = isBodyReport ? "发现鸟类尸体" : "召开紧急会议";
    document.getElementById("report-banner").classList.add("show");
    playSfx(isBodyReport ? "report" : "bell");
    state.lastVoteTickSec = -1;

    var lastBody = state.bodies.length ? state.bodies[state.bodies.length - 1] : null;
    state.bodies = []; // Clear bodies once reported

    setTimeout(function () {
      document.getElementById("report-banner").classList.remove("show");
      if (state.matchGen !== myMatchGen || state.meetingGen !== myMeetGen) return;
      if (checkVictoryConditions()) return;

      state.phase = "meeting";
      syncJoystickVisibility();
      state.meeting = {
        callerId: caller ? caller.id : state.myId,
        reason: reasonText,
        stage: "opening", // opening (4s) -> discuss (16s) -> voting (24s) -> tally (4s)
        stageStart: Date.now(),
        openingSec: 4,
        discussSec: 16,
        voteSec: 24,
        selectedTarget: null,
        votes: {},
        aiChatQueue: [],
        revealed: false,
        lastBody: lastBody ? { x: lastBody.x, y: lastBody.y, name: lastBody.name, roomName: lastBody.roomName } : null
      };

      pushChat("系统", "📢 " + (caller ? caller.name : "玩家") + " " + reasonText, true);
      scheduleAiMeetingSpeech(caller, lastBody, myMatchGen, myMeetGen);

      // Falcon auto-skips immediately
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
    if (currentModalKind === "assassin_guess") closeModal();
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

    closeModal();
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

    // Reset per-round flags
    for (var rk in state.players) {
      state.players[rk].diedThisRound = false;
      state.players[rk].killedThisRound = false;
      state.players[rk].infected = false;
    }
    state.roundNum++;

    document.getElementById("eject-text").textContent = ejectText;
    document.getElementById("eject-screen").classList.add("show");
    playSfx("eject");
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
      // Reposition alive players back in Lower Hall / Billiards cleanly (16 collision-free slots)
      var idx = 0;
      var spots = [
        [1150, 1155], [1260, 1155], [1345, 1150], [1040, 1155],
        [1425, 1145], [965, 1160],  [1230, 965],  [1040, 965],
        [1390, 965],  [1490, 1155], [880, 1155],  [1585, 1155],
        [1120, 965],  [1310, 965],  [1030, 760],  [1380, 760]
      ];
      for (var k in state.players) {
        if (state.players[k].alive) {
          var s = spots[idx++ % spots.length];
          var safeP = MAP.resolveCircleCollision(s[0], s[1], 15, false, 0, null, false);
          state.players[k].x = safeP.x; state.players[k].y = safeP.y;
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

    // Build reverse vote map for tally reveal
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
        '<div style="min-width:0;flex:1">' +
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
        votersByTarget[p.id].forEach(function (vp) {
          if (vp) html += '<img class="m-voter-mini" src="' + getAvatarUrl(vp.charKey) + '" title="' + escHtml(vp.name) + '" />';
        });
        html += '</div>';
      }
      html += '</div>';
    }
    grid.innerHTML = html;
  }

  // ── HUD Updaters ──
  function updateLobbyHud() {
    var count = Object.keys(state.players).length;
    var humans = getHumanCount();
    var aiCnt = getBotCount();
    var maxAi = Math.max(0, 16 - humans);
    var hostCanEdit = !state.wsConnected || isHost();
    var codeEl = document.getElementById("lobby-code-txt");
    if (codeEl) codeEl.textContent = state.hideCode ? "••••••" : state.roomNum;
    var cntEl = document.getElementById("lobby-count-txt");
    if (cntEl) cntEl.textContent = count + "/16";
    var badgeEl = document.getElementById("lobby-players-badge");
    if (badgeEl) badgeEl.textContent = String(count);
    var aiValEl = document.getElementById("lobby-ai-val");
    if (aiValEl) aiValEl.textContent = String(aiCnt);
    var aiMinus = document.getElementById("btn-ai-minus");
    if (aiMinus) aiMinus.disabled = !hostCanEdit || aiCnt <= 0;
    var aiPlus = document.getElementById("btn-ai-plus");
    if (aiPlus) aiPlus.disabled = !hostCanEdit || aiCnt >= maxAi;
    var netEl = document.getElementById("lobby-net-badge");
    if (netEl) {
      netEl.textContent = state.wsConnected
        ? (state.netMode === "local" ? "📡 局域网已连" : "🌐 在线已连")
        : "🌐 在线 / 局域网联机";
    }
    var coinEl = document.getElementById("lobby-coin-pill");
    if (coinEl) {
      coinEl.textContent = "🪙 " + getDisplayMyCoins() + " 金币";
    }
    var gameCoinEl = document.getElementById("game-coin-pill");
    if (gameCoinEl) {
      gameCoinEl.textContent = "🪙 " + getDisplayMyCoins() + " 金币";
    }
    var rBtn = document.getElementById("btn-lobby-ready");
    if (rBtn) {
      if (count < 3) {
        rBtn.classList.remove("is-ready");
        rBtn.innerHTML = "需≥3人 (" + count + "/3)";
      } else if (state.myReady) {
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
      var rmObj = MAP.ROOMS.find(function (rm) { return rm.id === tk.room; });
      var rmName = rmObj ? rmObj.name : "";
      listHtml += '<div class="duty-item' + (tk.done ? ' done' : (r.fakeTasks ? ' fake' : '')) + '">' +
        (tk.done ? "✓ " : "• ") + prefix + escHtml(tk.title) + (rmName ? " (" + rmName + ")" : "") + '</div>';
    }
    document.getElementById("duties-list").innerHTML = listHtml;

    // Room name + coins below minimap
    var curRoom = MAP.getRoomAt(me.x, me.y, false);
    document.getElementById("hud-room-name").textContent = curRoom ? curRoom.name : "宅邸";
    var gCoinEl = document.getElementById("game-coin-pill");
    if (gCoinEl) gCoinEl.textContent = "🪙 " + getDisplayMyCoins() + " 金币";

    // Sabotage alarm banner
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

    // Bottom-Right Action Buttons
    var btnUse = document.getElementById("btn-act-use");
    var btnRep = document.getElementById("btn-act-report");
    var btnSkl = document.getElementById("btn-act-skill");
    var btnRole = document.getElementById("btn-act-role");
    var btnSab = document.getElementById("btn-act-sab");
    var btnEye = document.getElementById("btn-act-ghost-eye");
    var btnNxt = document.getElementById("btn-act-ghost-next");

    if (!me.alive) {
      btnUse.style.display = "none";
      btnRep.style.display = "none";
      btnSkl.style.display = "none";
      if (btnRole) btnRole.style.display = "none";
      btnSab.style.display = "none";
      btnEye.style.display = "flex";
      btnNxt.style.display = state.spectateMode ? "flex" : "none";
      return;
    }
    btnUse.style.display = "flex";
    btnRep.style.display = "flex";
    btnEye.style.display = "none";
    btnNxt.style.display = "none";

    // Contextual Use button (Fix Sabotage > Task > Emergency Bell > Hide > Portal)
    var useCtx = getUseContext(me);
    document.getElementById("ab-use-ico").textContent = useCtx ? useCtx.ico : "🖐️";
    document.getElementById("ab-use-lbl").textContent = useCtx ? useCtx.lbl : "使用";
    btnUse.className = "arc-btn " + (useCtx ? "lit-use" : "disabled");

    // Report button
    var nearBody = findReportableBody(me);
    btnRep.className = "arc-btn " + (nearBody && me.role !== "professional" ? "lit-report" : "disabled");

    // Sabotage button (Ducks only)
    if (r.canSabotage) {
      btnSab.style.display = "flex";
      btnSab.className = "arc-btn " + (state.sabCd <= 0 && !state.sabotage.type ? "lit-sab" : "disabled");
    } else {
      btnSab.style.display = "none";
    }

    // Primary Skill / Kill button
    var skillMeta = getSkillMeta(me, r);
    if (skillMeta) {
      btnSkl.style.display = "flex";
      document.getElementById("ab-skill-ico").textContent = skillMeta.ico;
      document.getElementById("ab-skill-lbl").textContent = skillMeta.lbl;
      var cdVal = skillMeta.cd > 0 ? Math.ceil(skillMeta.cd) : 0;
      var cdEl = document.getElementById("ab-skill-cd");
      if (cdVal > 0) { cdEl.style.display = "flex"; cdEl.textContent = String(cdVal); }
      else { cdEl.style.display = "none"; }
      btnSkl.className = "arc-btn " + (skillMeta.ready ? skillMeta.cls : "disabled");
    } else {
      btnSkl.style.display = "none";
    }

    // Secondary Role Ability button (for dual-ability roles: Invisible / Morphling / Cannibal)
    if (btnRole) {
      var roleMeta = getRoleSkillMeta(me, r);
      if (roleMeta) {
        btnRole.style.display = "flex";
        document.getElementById("ab-role-ico").textContent = roleMeta.ico;
        document.getElementById("ab-role-lbl").textContent = roleMeta.lbl;
        var rCdVal = roleMeta.cd > 0 ? Math.ceil(roleMeta.cd) : 0;
        var rCdEl = document.getElementById("ab-role-cd");
        if (rCdVal > 0) { rCdEl.style.display = "flex"; rCdEl.textContent = String(rCdVal); }
        else { rCdEl.style.display = "none"; }
        btnRole.className = "arc-btn " + (roleMeta.ready ? roleMeta.cls : "disabled");
      } else {
        btnRole.style.display = "none";
      }
    }
  }

  function getUseContext(me) {
    if (me.hiddenIn) return { type: "unhide", ico: "🚪", lbl: "出来" };
    // Sabotage fixes
    if (state.sabotage.type === "lights" && Math.hypot(me.x - MAP.SABOTAGE_POINTS.lights.x, me.y - MAP.SABOTAGE_POINTS.lights.y) < 110) {
      return { type: "fix_lights", ico: "💡", lbl: "修灯光" };
    }
    if (state.sabotage.type === "fire") {
      if (!state.sabotage.fireA && Math.hypot(me.x - MAP.SABOTAGE_POINTS.fireA.x, me.y - MAP.SABOTAGE_POINTS.fireA.y) < 115) {
        return { type: "fix_fireA", ico: "🧯", lbl: "灭火A" };
      }
      if (!state.sabotage.fireB && Math.hypot(me.x - MAP.SABOTAGE_POINTS.fireB.x, me.y - MAP.SABOTAGE_POINTS.fireB.y) < 115) {
        return { type: "fix_fireB", ico: "🧯", lbl: "灭火B" };
      }
    }
    // Tasks
    for (var i = 0; i < state.myTasks.length; i++) {
      var tk = state.myTasks[i];
      if (!tk.done && Math.hypot(me.x - tk.x, me.y - tk.y) < 118) {
        return { type: "task", task: tk, ico: "🛠️", lbl: tk.title.slice(0, 4) };
      }
    }
    // Emergency Bell
    if (state.emergencyLeft > 0 && state.sabotage.type !== "fire" && Math.hypot(me.x - MAP.BELL_POS.x, me.y - MAP.BELL_POS.y) < 95) {
      return { type: "bell", ico: "🔔", lbl: "开会" };
    }
    // Hiding / Portals for Ducks & Engineers
    var r = DATA.ROLES[me.role];
    if (r && r.canVent) {
      for (var h = 0; h < MAP.HIDING_SPOTS.length; h++) {
        var hs = MAP.HIDING_SPOTS[h];
        if (Math.hypot(me.x - hs.x, me.y - hs.y) < 88) return { type: "hide", spot: hs, ico: "🛡️", lbl: "躲藏" };
      }
      for (var p = 0; p < MAP.PORTALS.length; p++) {
        var po = MAP.PORTALS[p];
        if (Math.hypot(me.x - po.x, me.y - po.y) < 95) return { type: "portal", idx: p, spot: po, ico: "🪞", lbl: "穿行" };
      }
    }
    return null;
  }

  function findReportableBody(me) {
    for (var i = 0; i < state.bodies.length; i++) {
      var b = state.bodies[i];
      if (b.hiddenToGeese && DATA.ROLES[me.role].faction === "goose") continue;
      if (Math.hypot(me.x - b.x, me.y - b.y) < 125) return b;
    }
    return null;
  }

  function findNearestAliveTarget(me, range, excludeSameDuck) {
    var best = null, bestD = range;
    for (var k in state.players) {
      var o = state.players[k];
      if (o.id === me.id || !o.alive || o.swallowedBy || o.hiddenIn) continue;
      if (excludeSameDuck && DATA.ROLES[me.role].faction === "duck" && DATA.ROLES[o.role].faction === "duck") continue;
      var d = Math.hypot(me.x - o.x, me.y - o.y);
      if (d < bestD) { bestD = d; best = o; }
    }
    return best;
  }

  function getSkillMeta(me, r) {
    if (r.canKill && !(me.role === "vigilante" && me.vigilanteUsed)) {
      var tgt = findNearestAliveTarget(me, 118, true);
      return { action: "kill", ico: "🔪", lbl: "击杀", cd: state.killCd, ready: !!tgt && state.killCd <= 0, cls: "lit-kill" };
    }
    if (me.role === "vulture") {
      var nearB = null;
      for (var i = 0; i < state.bodies.length; i++) {
        if (Math.hypot(me.x - state.bodies[i].x, me.y - state.bodies[i].y) < 115) { nearB = state.bodies[i]; break; }
      }
      return { action: "eat", ico: "🍗", lbl: "吃尸", cd: state.skillCd, ready: !!nearB && state.skillCd <= 0, cls: "lit-kill" };
    }
    if (me.role === "pelican") {
      var pt = findNearestAliveTarget(me, 118, false);
      return { action: "pelican", ico: "🐦", lbl: "吞噬", cd: state.skillCd, ready: !!pt && state.skillCd <= 0, cls: "lit-kill" };
    }
    if (me.role === "pigeon") {
      var gt = findNearestAliveTarget(me, 118, false);
      return { action: "pigeon", ico: "🦠", lbl: "感染", cd: state.skillCd, ready: !!(gt && !gt.infected) && state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "demolitionist") {
      var bt = findNearestAliveTarget(me, 118, true);
      return { action: "bomb", ico: "💣", lbl: "放弹", cd: state.skillCd, ready: !!bt && state.skillCd <= 0, cls: "lit-kill" };
    }
    if (me.role === "detective") {
      var dt = findNearestAliveTarget(me, 145, false);
      return { action: "detective", ico: "🔍", lbl: "查验", cd: state.skillCd, ready: !!dt && state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "birdwatcher") {
      return { action: "birdwatcher", ico: "🔭", lbl: state.birdwatchOn ? "关闭" : "远视", cd: 0, ready: true, cls: "lit-skill" };
    }
    if (me.role === "medium") {
      return { action: "medium", ico: "👻", lbl: "通灵", cd: state.skillCd, ready: state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "astral") {
      return { action: "astral", ico: "✨", lbl: state.astralActive ? "回体" : "出窍", cd: state.skillCd, ready: state.skillCd <= 0 || state.astralActive, cls: "lit-skill" };
    }
    return null;
  }

  function getRoleSkillMeta(me, r) {
    if (!me || !r || !r.canKill) return null;
    if (me.role === "invisible") {
      return { action: "invisible", ico: "🌫️", lbl: "隐形", cd: state.skillCd, ready: state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "morphling") {
      var mt = findNearestAliveTarget(me, 150, false);
      return { action: "morph", ico: "🎭", lbl: "变形", cd: state.skillCd, ready: !!mt && state.skillCd <= 0, cls: "lit-skill" };
    }
    if (me.role === "cannibal" && me.eatenCount < 1) {
      var nearB = null;
      for (var i = 0; i < state.bodies.length; i++) {
        if (Math.hypot(me.x - state.bodies[i].x, me.y - state.bodies[i].y) < 115) { nearB = state.bodies[i]; break; }
      }
      return { action: "eat", ico: "🍗", lbl: "吃尸", cd: state.skillCd, ready: !!nearB && state.skillCd <= 0, cls: "lit-skill" };
    }
    return null;
  }

  // ── Universal Purple Modal Helpers (4-Tab Encyclopedia, Map, Mini-Game, Wardrobe, Settings, Multiplayer, Egg, Exit) ──
  var currentModalKind = "";
  function openModal(kind, title, maxWidth) {
    resetJoyVisual();
    currentModalKind = kind;
    var ov = document.getElementById("modal-overlay");
    var card = document.getElementById("modal-card");
    card.style.maxWidth = (maxWidth || 580) + "px";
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

  // Light-dismiss backdrop (press & release outside modal card) + Escape key dismissal
  (function bindModalDismiss() {
    var ov = document.getElementById("modal-overlay");
    var card = document.getElementById("modal-card");
    if (!ov || !card) return;
    var pressedOutside = false;
    function isOutsideCard(e) {
      var r = card.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    }
    ov.addEventListener("pointerdown", function (e) {
      pressedOutside = isOutsideCard(e);
    });
    ov.addEventListener("pointerup", function (e) {
      if (pressedOutside && isOutsideCard(e) && currentModalKind !== "" && currentModalKind !== "exit_confirm") {
        pressedOutside = false;
        if (window.HTT_GD) window.HTT_GD.onCloseModal();
      } else {
        pressedOutside = false;
      }
    });
    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (currentModalKind !== "") {
          if (window.HTT_GD) window.HTT_GD.onCloseModal();
        } else {
          var fc = document.getElementById("float-chat-panel");
          if (fc && fc.classList.contains("show")) fc.classList.remove("show");
        }
      }
    });
  })();

  // 1:1 Official 4-Tab Purple Encyclopedia Modal (Video 01:56-04:45!)
  function renderEncyclopedia(tabIdx, selRoleId) {
    openModal("encyclopedia", "鹅鸭杀 · 规则与全职业图鉴", 620);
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
        '<div style="text-align:center;padding:8px 6px">' +
        '<div style="font-size:16px;font-weight:900;color:#fef08a;margin-bottom:6px">放课后茶会宅邸 · 经典版 [' + Object.keys(state.players).length + '/16]</div>' +
        '<div style="font-size:13px;color:#e2e8f0;line-height:1.6;background:#2e2450;padding:12px;border-radius:12px;border:2px solid #8b7ec8">' +
        '在鸭子破坏或杀死足够多的鹅来结束任务之前完成所有宅邸任务，并在会议中查清鸭子的身份投票将其赶走！<br/><br/>' +
        '<b>当前配置：</b>鸭子 ' + state.rules.duckCount + ' · 中立 ' + state.rules.neutralCount + ' · 每人任务 ' + state.rules.tasksPerPlayer + ' 项 · 地图：<b>鹅鸭杀宅邸上层 (Mallard Manor)</b>' +
        '</div></div>';
    } else if (tabIdx === 1) {
      var allIds = Object.keys(DATA.ROLES);
      var pick = selRoleId || allIds[0];
      var grid = '<div style="text-align:center;font-size:11.5px;color:#fde047;font-weight:900;margin-bottom:6px">鸭子 ' + state.rules.duckCount + ' · 中立 ' + state.rules.neutralCount + ' · 完整 23 职业池（点击查看详情）</div><div class="role-icon-grid">';
      allIds.forEach(function (rid) {
        var r = DATA.ROLES[rid];
        grid += '<div class="role-tile' + (pick === rid ? ' active' : '') + '" onclick="HTT_GD.onOpenEncyclopedia(1,\'' + rid + '\')">' +
          '<div class="role-circle" style="background:' + r.color + '33;border-color:' + r.color + '">' + r.badge + '</div>' +
          '<span style="color:' + r.color + '">' + escHtml(r.name) + '</span></div>';
      });
      grid += '</div>';
      var sr = DATA.ROLES[pick];
      var facLabel = sr.faction === "goose" ? "鹅阵营" : (sr.faction === "duck" ? "鸭子阵营" : "中立阵营");
      grid += '<div class="role-detail-box"><div style="font-size:14px;font-weight:900;color:' + sr.color + ';margin-bottom:4px">' + sr.badge + ' ' + escHtml(sr.name) + ' [' + facLabel + ']</div><div>' + escHtml(sr.desc) + '</div></div>';
      body.innerHTML = grid;
    } else if (tabIdx === 2) {
      var sHtml = "";
      DATA.SABOTAGE_INFO.forEach(function (s) {
        sHtml += '<div class="role-detail-box" style="margin-top:0;margin-bottom:8px;display:flex;gap:10px;align-items:center">' +
          '<div style="font-size:28px">' + s.icon + '</div>' +
          '<div><div style="font-size:14px;font-weight:900;color:#fca5a5">' + escHtml(s.name) + '</div><div>' + escHtml(s.desc) + '</div></div></div>';
      });
      body.innerHTML = sHtml;
    } else {
      var mHtml = "";
      DATA.MECHANICS_INFO.forEach(function (m) {
        mHtml += '<div class="role-detail-box" style="margin-top:0;margin-bottom:8px;display:flex;gap:10px;align-items:center">' +
          '<div style="font-size:28px">' + m.icon + '</div>' +
          '<div><div style="font-size:14px;font-weight:900;color:#c4b5fd">' + escHtml(m.name) + '</div><div>' + escHtml(m.desc) + '</div></div></div>';
      });
      body.innerHTML = mHtml;
    }
  }

  function renderFullMapModal() {
    openModal("full_map", "🗺️ 鹅鸭杀宅邸上层地图 (Mallard Manor)", 590);
    var body = document.getElementById("modal-body");
    body.style.padding = "6px 8px";
    body.style.overflow = "hidden";
    body.innerHTML = '<canvas id="full-map-canvas" width="560" height="300" style="width:100%;max-height:295px;object-fit:contain;border-radius:10px;display:block;margin:0 auto"></canvas>';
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
      engineerPing: state.players[state.myId] && state.players[state.myId].role === "engineer" ? state.engineerPing : null,
      bodyPin: (state.phase === "meeting" && state.meeting && state.meeting.lastBody) ? state.meeting.lastBody : null
    });
  }

  function renderWardrobeModal() {
    openModal("wardrobe", "👗 轻音角色与配色衣柜", 610);
    var body = document.getElementById("modal-body");
    var html = '<div style="display:flex;gap:14px;align-items:center;margin-bottom:10px">' +
      '<div style="text-align:center;background:#2e2450;padding:10px 14px;border-radius:12px;border:2px solid #8b7ec8">' +
      '<img src="' + getAvatarUrl(state.myChar, true) + '" style="width:76px;height:76px;display:block;margin:0 auto" />' +
      '<div style="margin-top:4px;font-size:12px;font-weight:900;color:' + state.mySwatch + '">' + escHtml(state.myName) + '</div></div>' +
      '<div style="flex:1"><div style="font-size:12px;font-weight:900;color:#fef08a;margin-bottom:5px">昵称</div>' +
      '<input id="wardrobe-nick" class="ggd-text-input" style="width:100%;margin-bottom:8px" value="' + escHtml(state.myName) + '" onchange="HTT_GD.onSetNick(this.value)" />' +
      '<div style="font-size:12px;font-weight:900;color:#fef08a;margin-bottom:5px">选择光环/徽章配色（12色）</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px">';
    DATA.SWATCH_COLORS.forEach(function (sw) {
      var act = state.mySwatch === sw.hex;
      html += '<button onclick="HTT_GD.onPickSwatch(\'' + sw.hex + '\')" style="width:28px;height:28px;border-radius:7px;background:' + sw.hex + ';border:' + (act ? '3px solid #fff' : '2px solid #161026') + ';cursor:pointer" title="' + sw.name + '"></button>';
    });
    html += '</div></div></div>';
    html += '<div style="font-size:12px;font-weight:900;color:#fef08a;margin-bottom:6px">选择轻音少女角色（8名角色）</div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:7px">';
    DATA.CHARACTERS.forEach(function (ch) {
      var sel = state.myChar === ch.key;
      html += '<button onclick="HTT_GD.onPickChar(\'' + ch.key + '\')" style="display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:10px;background:' + (sel ? '#facc15' : '#2e2450') + ';color:' + (sel ? '#1c1917' : '#f8fafc') + ';border:2px solid #161026;font-size:11.5px;font-weight:900;cursor:pointer">' +
        '<img src="' + getAvatarUrl(ch.key) + '" style="width:28px;height:28px" />' + escHtml(ch.name) + '</button>';
    });
    html += '</div>';
    body.innerHTML = html;
  }

  function renderRoomSettingsModal() {
    openModal("room_settings", "📋 经典版对局规则设置", 560);
    var info = rebalanceRoleCounts();
    var hostCanEdit = !state.wsConnected || isHost();
    var quickAi = [0, 3, 5, 7, 11].filter(function (n) { return n <= info.maxAi; });
    var body = document.getElementById("modal-body");
    var summaryColor = info.canStart ? "#86efac" : "#fca5a5";
    var summaryTxt = info.canStart
      ? ("真人 " + info.humans + " + AI " + info.aiCount + " = 共 " + info.total + " 人 · 🦢鹅 " + info.geese + " / 🦆鸭 " + info.ducks + " / 🦅中立 " + info.neuts)
      : ("当前共 " + info.total + " 人（真人 " + info.humans + " + AI " + info.aiCount + "），至少需要 3 人（2 鹅 + 1 鸭）才可开局！");

    body.innerHTML =
      '<div style="text-align:center;font-size:11.5px;font-weight:900;color:' + summaryColor + ';background:#241b40;border:1.5px solid #8b7ec8;border-radius:9px;padding:4px 8px;margin-bottom:6px">' + summaryTxt + '</div>' +
      '<div class="role-detail-box" style="margin-top:0;margin-bottom:6px;padding:7px 10px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:5px">' +
      '<span>🤖 AI 人机数量（0 = 纯真人联机，上限 ' + info.maxAi + '）</span>' +
      '<div class="ai-stepper">' +
      '<button type="button" class="ai-step-btn" ' + ((!hostCanEdit || info.aiCount <= 0) ? 'disabled ' : '') + 'onclick="HTT_GD.onAdjustAiCount(-1)">−</button>' +
      '<span class="ai-val">' + info.aiCount + '</span>' +
      '<button type="button" class="ai-step-btn" ' + ((!hostCanEdit || info.aiCount >= info.maxAi) ? 'disabled ' : '') + 'onclick="HTT_GD.onAdjustAiCount(1)">+</button>' +
      '</div></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"><span style="font-size:11px;color:#cbd5e1">快捷：</span>' +
      quickAi.map(function (n) {
        var lbl = n === 0 ? "0 (纯真人)" : (n + " AI");
        return '<button type="button" class="ggd-btn ' + (info.aiCount === n ? 'gold' : 'slate') + '" style="padding:2px 9px;font-size:11px" ' + (!hostCanEdit ? 'disabled ' : '') + 'onclick="HTT_GD.onSetAiCount(' + n + ')">' + lbl + '</button>';
      }).join("") + '</div></div>' +
      '<div class="role-detail-box" style="margin-top:0;padding:6px 10px;display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
      '<span>🦆 鸭子阵营数量（当前最多 ' + info.maxDucks + '）</span>' +
      '<div style="display:flex;gap:6px">' + [1, 2, 3].map(function (n) {
        var dis = !hostCanEdit || !info.canStart || n > info.maxDucks;
        return '<button type="button" class="ggd-btn ' + (state.rules.duckCount === n ? 'red' : 'slate') + '" style="padding:3px 11px;font-size:12px" ' + (dis ? 'disabled ' : '') + 'onclick="HTT_GD.onSetRule(\'duckCount\',' + n + ')">' + n + '</button>';
      }).join("") + '</div></div>' +
      '<div class="role-detail-box" style="margin-top:0;padding:6px 10px;display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">' +
      '<span>🦅 中立职业数量（当前最多 ' + info.maxNeuts + '）</span>' +
      '<div style="display:flex;gap:6px">' + [0, 1, 2].map(function (n) {
        var dis = !hostCanEdit || !info.canStart || n > info.maxNeuts;
        return '<button type="button" class="ggd-btn ' + (state.rules.neutralCount === n ? 'gold' : 'slate') + '" style="padding:3px 11px;font-size:12px" ' + (dis ? 'disabled ' : '') + 'onclick="HTT_GD.onSetRule(\'neutralCount\',' + n + ')">' + n + '</button>';
      }).join("") + '</div></div>' +
      '<div style="text-align:center;margin-top:6px"><button type="button" class="ggd-btn green" style="padding:5px 16px;font-size:12.5px" onclick="HTT_GD.onCloseModal()">保存并返回大厅</button></div>';
  }

  function renderMultiplayerModal() {
    openModal("multiplayer", "👥 房间玩家 & 在线/面对面局域网联机", 600);
    var body = document.getElementById("modal-body");
    var pHtml = '<div style="display:flex;gap:8px;margin-bottom:8px">' +
      '<button class="ggd-btn ' + (state.netMode === "online" ? "gold" : "slate") + '" style="flex:1" onclick="HTT_GD.onSetNetMode(\'online\')">🌐 在线跨端房 (wss://azusa.online/ddz)</button>' +
      '<button class="ggd-btn ' + (state.netMode === "local" ? "gold" : "slate") + '" style="flex:1" onclick="HTT_GD.onSetNetMode(\'local\')">📡 面对面局域网直连 (iOS / Android)</button></div>';

    pHtml += '<div class="role-detail-box" style="margin-top:0;margin-bottom:8px">';
    if (state.netMode === "online") {
      pHtml += '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
        '<span>房间代码:</span><input id="mp-room" class="ggd-text-input" style="width:92px" value="' + escHtml(state.roomNum) + '" />' +
        '<input id="mp-ws" class="ggd-text-input" style="flex:1;min-width:140px" value="' + escHtml(state.serverUrl) + '" />' +
        '<button class="ggd-btn green" style="padding:5px 12px" onclick="HTT_GD.onConnectOnline()">连接在线房</button></div>';
    } else {
      pHtml += '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:6px">' +
        '<button class="ggd-btn ' + (state.lanHostActive ? 'red' : 'green') + '" style="padding:5px 10px" onclick="HTT_GD.onToggleLanHost()">' + (state.lanHostActive ? '🛑 关闭面对面房' : '🏠 创建面对面房间') + '</button>' +
        '<button class="ggd-btn slate" style="padding:5px 10px" onclick="HTT_GD.onScanLanRooms()">🔍 扫描附近房间</button></div>' +
        '<div style="display:flex;gap:6px;align-items:center">' +
        '<input id="mp-lan-ws" class="ggd-text-input" placeholder="ws://192.168.x.x:47810" value="' + escHtml(state.lanUrl) + '" />' +
        '<button class="ggd-btn gold" style="padding:5px 12px" onclick="HTT_GD.onJoinLanDirect()">⚡ 直连</button></div>';
      if (state.lanRooms.length) {
        state.lanRooms.forEach(function (lr) {
          var safeUrl = escHtml(String(lr.wsUrl || "").replace(/'/g, ""));
          var safeCode = escHtml(String(lr.code || "").replace(/'/g, ""));
          pHtml += '<div style="margin-top:5px;display:flex;justify-content:space-between;align-items:center;background:#1e1633;padding:4px 8px;border-radius:7px">' +
            '<span>📡 ' + escHtml(lr.host || "房主") + ' (#' + safeCode + ')</span>' +
            '<button class="ggd-btn green" style="padding:3px 9px;font-size:11px" onclick="HTT_GD.onJoinDiscoveredLan(\'' + safeUrl + '\',\'' + safeCode + '\')">加入</button></div>';
        });
      }
    }
    pHtml += '</div>';

    var mpInfo = rebalanceRoleCounts();
    var hostCanEdit = !state.wsConnected || isHost();
    pHtml += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;flex-wrap:wrap">' +
      '<div style="font-size:12px;font-weight:900;color:#fef08a">当前大厅玩家 (' + mpInfo.total + '/16 · 真人 ' + mpInfo.humans + ' / AI ' + mpInfo.aiCount + ')</div>' +
      '<div class="ai-stepper" style="background:#241b40;border:1.5px solid #facc15;border-radius:9px;padding:2px 6px">' +
      '<span style="font-size:11px;font-weight:900;color:#fef08a">🤖 AI</span>' +
      '<button type="button" class="ai-step-btn" style="width:24px;height:24px;font-size:15px" ' + ((!hostCanEdit || mpInfo.aiCount <= 0) ? 'disabled ' : '') + 'onclick="HTT_GD.onAdjustAiCount(-1)">−</button>' +
      '<span class="ai-val" style="font-size:13px">' + mpInfo.aiCount + '</span>' +
      '<button type="button" class="ai-step-btn" style="width:24px;height:24px;font-size:15px" ' + ((!hostCanEdit || mpInfo.aiCount >= mpInfo.maxAi) ? 'disabled ' : '') + 'onclick="HTT_GD.onAdjustAiCount(1)">+</button>' +
      '</div></div>';
    pHtml += '<div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px">';
    for (var k in state.players) {
      var p = state.players[k];
      var pCoins = p.isBot ? 1000 : (p.id === state.myId ? getDisplayMyCoins() : (typeof p.coins === "number" ? p.coins : 1000));
      pHtml += '<div style="display:flex;align-items:center;gap:7px;background:#2e2450;padding:5px 8px;border-radius:9px">' +
        '<img src="' + getAvatarUrl(p.charKey) + '" style="width:28px;height:28px" />' +
        '<div style="flex:1;min-width:0"><div style="font-size:12px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + escHtml(p.name) + (p.isBot ? ' <span style="color:#94a3b8;font-size:10px">[AI]</span>' : ' <span style="color:#4ade80;font-size:10px">[真人]</span>') + '</div>' +
        '<div style="font-size:10px;color:#fde047;font-weight:800">🪙 ' + pCoins + ' 金币' + (p.isBot ? ' · 不结算' : '') + '</div></div>' +
        '<span style="font-size:11px;color:' + (p.ready ? '#4ade80' : '#fde047') + '">' + (p.ready ? '✓ 已准备' : '等待中') + '</span></div>';
    }
    pHtml += '</div>';
    body.innerHTML = pHtml;
  }

  function renderSettingsModal() {
    openModal("settings", "⚙️ 声音与操作设置", 520);
    var body = document.getElementById("modal-body");
    body.innerHTML =
      '<div class="role-detail-box" style="margin-top:0;margin-bottom:6px;padding:7px 11px">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;font-size:12px"><span>🎶 轻音少女背景音乐 (BGM)</span>' +
      '<button class="ggd-btn ' + (state.settings.bgmEnabled ? 'green' : 'slate') + '" style="padding:2px 10px;font-size:11px" onclick="HTT_GD.onToggleBgm()">' + (state.settings.bgmEnabled ? '已开启' : '已静音') + '</button></div>' +
      '<div style="display:flex;justify-content:space-between;margin-bottom:1px;font-size:11.5px"><span>🎵 音乐音量</span><b id="val-bgmVol">' + state.settings.bgmVol + '</b></div>' +
      '<input type="range" min="0" max="100" value="' + state.settings.bgmVol + '" style="width:100%;height:16px;accent-color:#facc15" oninput="HTT_GD.onSetVol(\'bgmVol\',this.value)" />' +
      '<div style="display:flex;justify-content:space-between;margin:3px 0 1px;font-size:11.5px"><span>🔊 总音量</span><b id="val-masterVol">' + state.settings.masterVol + '</b></div>' +
      '<input type="range" min="0" max="100" value="' + state.settings.masterVol + '" style="width:100%;height:16px;accent-color:#4ade80" oninput="HTT_GD.onSetVol(\'masterVol\',this.value)" />' +
      '<div style="display:flex;justify-content:space-between;margin:3px 0 1px;font-size:11.5px"><span>🔔 音效音量 (击杀/按铃/任务/破坏)</span><b id="val-sfxVol">' + state.settings.sfxVol + '</b></div>' +
      '<input type="range" min="0" max="100" value="' + state.settings.sfxVol + '" style="width:100%;height:16px;accent-color:#4ade80" oninput="HTT_GD.onSetVol(\'sfxVol\',this.value)" /></div>' +
      '<div class="role-detail-box" style="margin-top:0;padding:6px 11px;display:flex;justify-content:space-between;align-items:center;margin-bottom:7px;font-size:12px">' +
      '<span>🕹️ 自适应浮动摇杆（点击左下区域动态跟随拇指）</span>' +
      '<button class="ggd-btn ' + (state.settings.floatingJoy ? 'green' : 'slate') + '" style="padding:3px 10px;font-size:11px" onclick="HTT_GD.onToggleFloatJoy()">' + (state.settings.floatingJoy ? '已开启' : '固定位置') + '</button></div>' +
      '<div style="display:flex;justify-content:center;gap:10px">' +
      (state.phase !== "lobby" ? '<button class="ggd-btn gold" style="padding:5px 14px;font-size:12px" onclick="HTT_GD.onReturnToLobby()">' + (isActiveMultiHumanMatch() ? '认负回到大厅 (扣金币)' : '回到准备房间') + '</button>' : '') +
      '<button class="ggd-btn red" style="padding:5px 14px;font-size:12px" onclick="HTT_GD.onConfirmExit()">离开小游戏</button></div>';
  }

  function renderExitConfirmModal() {
    var willForfeit = isActiveMultiHumanMatch();
    openModal("exit_confirm", willForfeit ? "⚠️ 确认中途逃跑认负？" : "离开？", 390);
    document.getElementById("modal-body").innerHTML =
      '<div style="text-align:center;padding:10px 6px">' +
      '<div style="font-size:15px;font-weight:900;margin-bottom:8px">你将回到主菜单。</div>' +
      (willForfeit ? '<div style="font-size:12px;font-weight:900;color:#fca5a5;background:rgba(127,29,29,0.55);border:1.5px solid #ef4444;border-radius:9px;padding:7px 10px;margin-bottom:12px">⚠️ 多人真人对局进行中！现在退出将判定逃跑认负并立即扣除金币结算给其他真人玩家。</div>' : '') +
      '<div style="display:flex;flex-direction:column;gap:8px;align-items:center">' +
      '<button class="ggd-btn ' + (willForfeit ? 'red' : 'green') + '" style="width:190px" onclick="HTT_GD.onExitApp()">' + (willForfeit ? '确认认负退出 (扣金币)' : '继续') + '</button>' +
      '<button class="ggd-btn" style="width:190px" onclick="HTT_GD.onCloseModal()">取消</button>' +
      '</div></div>';
  }

  function formatCoinDelta(delta) {
    if (delta > 0) return "+" + delta + " 金币";
    if (delta < 0) return delta + " 金币";
    return "0 金币";
  }

  function renderCoinSettlementModal(isRefreshOnly) {
    document.getElementById("victory-screen").classList.remove("show");
    var winInfo = state.lastWinInfo || { winClass: "goose", title: "对局结束", sub: "", winners: [], settlement: null, submitted: false };
    var allPlayers = Object.keys(state.players).map(function (k) { return state.players[k]; });
    var isOnlineSrv = !!state.matchWasOnlineServer || (state.netMode === "online" && state.wsConnected && isRemoteOnlineServerUrl(state.serverUrl));
    if (!winInfo.settlement) {
      winInfo.settlement = computeQQCoinSettlement({
        isOnlineServer: isOnlineSrv,
        players: allPlayers,
        winners: winInfo.winners || [],
        myId: state.myId
      });
      state.lastWinInfo = winInfo;
    }
    var st = winInfo.settlement;
    if (!winInfo.submitted && st.eligible) {
      winInfo.submitted = true;
      state.qqCoin.coins = Math.max(0, getDisplayMyCoins() + st.myDelta);
      if (state.players[state.myId]) state.players[state.myId].coins = state.qqCoin.coins;
      if (isOnlineSrv) {
        submitNativeCoinSettlement(st);
      }
      updateLobbyHud();
    }
    if (!isRefreshOnly) {
      openModal("coin_settlement", "💰 QQ 群金币结算", 560);
      playSfx("coin");
      requestNativeQQCoinRefresh();
    }

    var pillCls = st.eligible ? "online" : "practice";
    var pillTxt = st.eligible ? ("🌐 在线结算 · 奖池 " + st.pool + " 金币") : "🤖 练习局 · 不计金币";
    var rowsHtml = "";
    st.humanRows.forEach(function (r) {
      var roleObj = DATA.ROLES[r.role] || DATA.ROLES.goose;
      var deltaCls = r.delta > 0 ? "pos" : (r.delta < 0 ? "neg" : "zero");
      var isMe = (r.id === state.myId);
      var tag = r.won ? '<span style="color:#4ade80;font-size:10px;font-weight:900">🏆 胜方</span>' : '<span style="color:#94a3b8;font-size:10px;font-weight:800">败方</span>';
      var remTag = r.remainderBonus > 0 ? ' <span style="color:#fde047;font-size:9.5px">(含余数+1)</span>' : '';
      rowsHtml +=
        '<div class="coin-row' + (isMe ? ' is-me' : '') + '">' +
        '<div style="display:flex;align-items:center;gap:8px;min-width:0">' +
        '<img src="' + getAvatarUrl(r.charKey) + '" style="width:28px;height:28px;border-radius:6px;background:rgba(255,255,255,0.08)" />' +
        '<div style="min-width:0">' +
        '<div style="font-size:12px;font-weight:900;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' +
        escHtml(r.name) + (isMe ? ' (你)' : '') + ' ' + tag + '</div>' +
        '<div style="font-size:10px;color:' + roleObj.color + ';font-weight:800">' + escHtml(roleObj.name) + (st.eligible ? (' · 投入 ' + r.paid + ' / 获 ' + r.payout + ' 金币') : ' · 练习局不扣不加') + remTag + '</div>' +
        '</div></div>' +
        '<div class="coin-delta ' + deltaCls + '">' + formatCoinDelta(r.delta) + '</div>' +
        '</div>';
    });

    var aiNote = st.aiCount > 0
      ? '<div style="font-size:10.5px;color:#94a3b8;text-align:center">🤖 本局 ' + st.aiCount + ' 名 AI 玩家默认显示 1000 金币，不扣除也不增加金币。</div>'
      : '';
    var balText = '当前金币：<span class="qq-coin-icon">🪙</span><b style="color:#fde047">' + getDisplayMyCoins() + ' 金币</b>' + (state.qqCoin.bound ? ' <span style="color:#86efac;font-size:10px">(QQ已绑定)</span>' : '');

    document.getElementById("modal-body").innerHTML =
      '<div id="coin-modal-body">' +
      '<div class="coin-banner' + (st.eligible ? '' : ' practice') + '">' +
      '<div style="min-width:0">' +
      '<div style="font-size:14px;font-weight:900;color:#fef08a">' + escHtml(winInfo.title || "对局结束") + '</div>' +
      '<div style="font-size:11px;color:#e2e8f0;margin-top:2px">' + escHtml(st.headline) + '</div>' +
      '</div>' +
      '<span class="coin-pill ' + pillCls + '">' + pillTxt + '</span>' +
      '</div>' +
      '<div style="font-size:11px;color:#cbd5e1;line-height:1.4">' + escHtml(st.ruleNote) + '</div>' +
      '<div class="coin-list">' + rowsHtml + '</div>' +
      aiNote +
      '<div class="coin-footer">' +
      '<div style="font-size:11.5px;color:#e2e8f0">' + balText + '</div>' +
      '<button id="btn-coin-return-lobby" class="ggd-btn green" onclick="HTT_GD.onReturnToLobby()">返回准备房间 →</button>' +
      '</div></div>';
  }

  function renderSabotageMenu() {
    openModal("sabotage", "💥 鸭子破坏行动", 460);
    document.getElementById("modal-body").innerHTML =
      '<div style="display:flex;flex-direction:column;gap:8px">' +
      DATA.SABOTAGE_INFO.map(function (s) {
        return '<button class="role-detail-box" style="margin:0;text-align:left;cursor:pointer;display:flex;gap:10px;align-items:center;color:#fff" onclick="HTT_GD.onTriggerSabotage(\'' + s.id + '\')">' +
          '<span style="font-size:26px">' + s.icon + '</span>' +
          '<div><div style="font-size:14px;font-weight:900;color:#fca5a5">' + s.name + '</div><div style="font-size:11.5px;color:#cbd5e1">' + s.desc + '</div></div></button>';
      }).join("") + '</div>';
  }

  function renderAssassinGuessModal(targetId) {
    var tgt = state.players[targetId];
    if (!tgt || !tgt.alive) return;
    openModal("assassin_guess", "🎯 刺客狙击：猜测 " + tgt.name + " 的身份", 560);
    var html = '<div style="font-size:12px;color:#fecaca;margin-bottom:8px;text-align:center">猜对立即击杀目标，猜错将自爆身亡！</div><div class="role-icon-grid">';
    Object.keys(DATA.ROLES).forEach(function (rid) {
      var r = DATA.ROLES[rid];
      if (r.faction === "duck") return;
      html += '<div class="role-tile" onclick="HTT_GD.onConfirmAssassinGuess(\'' + targetId + '\',\'' + rid + '\')">' +
        '<div class="role-circle" style="background:' + r.color + '33;border-color:' + r.color + '">' + r.badge + '</div>' +
        '<span style="color:' + r.color + '">' + escHtml(r.name) + '</span></div>';
    });
    html += '</div>';
    document.getElementById("modal-body").innerHTML = html;
  }

  // ── Adaptive Floating Virtual Joystick (Never Jammed Left + Smooth Dynamic Thumb Centering!) ──
  var joyPad = document.getElementById("joy-touch-pad");
  var joyBase = document.getElementById("joy-base");
  var joyKnob = document.getElementById("joy-knob");
  var JOY_MAX_R = 36;

  function syncJoystickVisibility() {
    var show = (state.phase === "lobby" || state.phase === "playing");
    if (joyBase) joyBase.style.display = show ? "flex" : "none";
    if (joyPad) joyPad.style.display = show ? "block" : "none";
    if (!show) resetJoyVisual();
  }

  function resetJoyVisual() {
    joyBase.classList.remove("dragging");
    joyBase.style.left = "";
    joyBase.style.bottom = "";
    joyBase.style.top = "";
    joyKnob.style.transform = "translate(0px, 0px)";
    state.joy.active = false;
    state.joy.pointerId = null;
    state.joy.dx = 0;
    state.joy.dy = 0;
  }

  function isFloatChatOpen() {
    var fc = document.getElementById("float-chat-panel");
    return !!(fc && fc.classList.contains("show"));
  }

  joyPad.addEventListener("pointerdown", function (e) {
    if (state.phase !== "lobby" && state.phase !== "playing") return;
    if (currentModalKind !== "" || isFloatChatOpen()) return;
    e.preventDefault();
    ensureAudio();
    try { if (joyPad.setPointerCapture) joyPad.setPointerCapture(e.pointerId); } catch (err) {}
    var rect = joyBase.getBoundingClientRect();
    var cx = rect.left + rect.width * 0.5;
    var cy = rect.top + rect.height * 0.5;
    if (state.settings.floatingJoy) {
      // Clamp dynamic center nicely inside bottom-left comfort zone (never jammed against edge!)
      var minCx = Math.max(76, rect.width * 0.5 + 26);
      var maxCx = Math.max(minCx + 20, window.innerWidth * 0.36);
      var clampedX = Math.max(minCx, Math.min(maxCx, e.clientX));
      var clampedY = Math.max(window.innerHeight * 0.48, Math.min(window.innerHeight - 62, e.clientY));
      cx = clampedX; cy = clampedY;
      joyBase.style.left = (cx - rect.width * 0.5) + "px";
      joyBase.style.top = (cy - rect.height * 0.5) + "px";
      joyBase.style.bottom = "auto";
    }
    joyBase.classList.add("dragging");
    state.joy.active = true;
    state.joy.pointerId = e.pointerId;
    state.joy.ox = cx;
    state.joy.oy = cy;
    updateJoyMove(e.clientX, e.clientY);
  });

  function updateJoyMove(px, py) {
    var dx = px - state.joy.ox;
    var dy = py - state.joy.oy;
    var dist = Math.hypot(dx, dy);
    if (dist > JOY_MAX_R) { dx = (dx / dist) * JOY_MAX_R; dy = (dy / dist) * JOY_MAX_R; }
    joyKnob.style.transform = "translate(" + dx.toFixed(1) + "px, " + dy.toFixed(1) + "px)";
    state.joy.dx = dist > 5 ? (dx / JOY_MAX_R) : 0;
    state.joy.dy = dist > 5 ? (dy / JOY_MAX_R) : 0;
  }

  window.addEventListener("pointermove", function (e) {
    if (!state.joy.active || e.pointerId !== state.joy.pointerId) return;
    e.preventDefault();
    updateJoyMove(e.clientX, e.clientY);
  });
  window.addEventListener("pointerup", function (e) {
    if (state.joy.active && e.pointerId === state.joy.pointerId) resetJoyVisual();
  });
  window.addEventListener("pointercancel", function (e) {
    if (state.joy.active && e.pointerId === state.joy.pointerId) resetJoyVisual();
  });
  window.addEventListener("blur", function () {
    resetJoyVisual();
    state.keys = {};
  });
  window.addEventListener("orientationchange", function () {
    setTimeout(function () { resizeCanvas(); resetJoyVisual(); }, 120);
  });

  // Keyboard Support (WASD / Arrow keys for desktop & Chrome E2E testing)
  window.addEventListener("keydown", function (e) {
    if (document.activeElement && (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA")) return;
    state.keys[e.key.toLowerCase()] = true;
  });
  window.addEventListener("keyup", function (e) {
    state.keys[e.key.toLowerCase()] = false;
  });

  // ── High-IQ AI Simulation Loop (Zero-Stuck A* Pathing Across All 13 Rooms!) ──
  function updateBotAI(p, dt, nowMs, isLobby) {
    if (p.swallowedBy) return;
    var r = DATA.ROLES[p.role];
    // Ghost Goose bots keep finishing remaining tasks so Goose task victory stays achievable!
    if (!p.alive) {
      if (isLobby || !r || r.faction !== "goose" || p.tasksDone >= state.rules.tasksPerPlayer) return;
      if (nowMs < p.ai.waitUntil) { p.vx = 0; p.vy = 0; return; }
      if (!p.ai.targetTask) {
        p.ai.targetTask = MAP.TASK_SPOTS[Math.floor(Math.random() * MAP.TASK_SPOTS.length)];
      }
      var gx = p.ai.targetTask.x - p.x, gy = p.ai.targetTask.y - p.y, gd = Math.hypot(gx, gy);
      if (gd < 24) {
        p.tasksDone++;
        state.tasksDone++;
        p.ai.targetTask = null;
        p.ai.waitUntil = nowMs + 2200 + Math.random() * 2400;
        p.vx = 0; p.vy = 0;
        checkVictoryConditions();
      } else {
        var gSpd = 160;
        p.vx = (gx / gd) * gSpd;
        p.vy = (gy / gd) * gSpd;
        moveEntity(p, p.vx * dt, p.vy * dt, false, nowMs);
      }
      return;
    }
    var speed = isLobby ? 145 : 194; // 1:1 GGD natural walking pace!

    if (isLobby) {
      if (nowMs < p.ai.waitUntil) { p.vx = 0; p.vy = 0; return; }
      if (!p.ai.path.length) {
        // Path cleanly along verified open-floor Lobby corridors (prefer mid/lower open spots, avoiding stacking!)
        var bestWp = Math.floor(Math.random() * 10);
        for (var tries = 0; tries < 6; tries++) {
          var cand = Math.floor(Math.random() * 10);
          var cw = MAP.LOBBY_WAYPOINTS[cand];
          var crowded = false;
          for (var ok2 in state.players) {
            var o2 = state.players[ok2];
            if (o2.id !== p.id && Math.hypot(o2.x - cw.x, o2.y - cw.y) < 58) { crowded = true; break; }
          }
          if (!crowded) { bestWp = cand; break; }
        }
        p.ai.path = MAP.findLobbyPath(p.x, p.y, bestWp);
      }
      var wpL = p.ai.path[0];
      if (!wpL) return;
      var dlx = wpL.x - p.x, dly = wpL.y - p.y, dl = Math.hypot(dlx, dly);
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
        if (Math.hypot(p.x - prevLX, p.y - prevLY) < speed * dt * 0.25) {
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

    // Playing Mode AI
    p.ai.killCd = Math.max(0, p.ai.killCd - dt);
    p.ai.skillCd = Math.max(0, p.ai.skillCd - dt);

    // Check if bot sees a reportable corpse!
    if (p.role !== "professional" && p.role !== "vulture" && r.faction !== "duck") {
      for (var bi = 0; bi < state.bodies.length; bi++) {
        var b = state.bodies[bi];
        if (b.hiddenToGeese && r.faction === "goose") continue;
        if (Math.hypot(p.x - b.x, p.y - b.y) < 175 && MAP.hasLineOfSight(p.x, p.y, b.x, b.y, nowMs, state.doorStates)) {
          startMeeting(p, "在【" + b.roomName + "】发现了 " + b.name + " 的尸体！", true);
          return;
        }
      }
    }

    // Vulture / Cannibal eats nearest nearby corpse
    if ((p.role === "vulture" || (p.role === "cannibal" && p.eatenCount < 1)) && state.bodies.length) {
      var bestBi = -1, bestBd = 92;
      for (var ci2 = 0; ci2 < state.bodies.length; ci2++) {
        var bd = Math.hypot(p.x - state.bodies[ci2].x, p.y - state.bodies[ci2].y);
        if (bd < bestBd) { bestBd = bd; bestBi = ci2; }
      }
      if (bestBi >= 0) {
        state.bodies.splice(bestBi, 1);
        p.eatenCount++;
        checkVictoryConditions();
        return;
      }
    }

    // Killer AI (Ducks / Falcon / Pelican / Sheriff)
    if (p.ai.killCd <= 0 && (r.faction === "duck" || p.role === "falcon" || p.role === "pelican")) {
      var victim = findNearestAliveTarget(p, 108, true);
      if (victim) {
        // Count nearby witnesses with true Line-of-Sight (ignore players behind walls/hidden/swallowed)
        var wit = 0;
        for (var wk in state.players) {
          var o = state.players[wk];
          if (o.alive && !o.swallowedBy && !o.hiddenIn && o.id !== p.id && o.id !== victim.id &&
              Math.hypot(o.x - p.x, o.y - p.y) < 280 &&
              MAP.hasLineOfSight(o.x, o.y, p.x, p.y, nowMs, state.doorStates)) {
            wit++;
          }
        }
        if (wit === 0 || state.sabotage.type === "lights") {
          p.ai.killCd = 22 + Math.random() * 8;
          if (p.role === "pelican") {
            pelicanSwallow(p, victim);
          } else if (p.role === "demolitionist") {
            victim.bombUntil = nowMs + 12000;
            victim.bombPlanter = p.id;
          } else {
            executeKill(p, victim);
          }
          // Flee away after kill!
          var away = MAP.NAV_NODES[Math.floor(Math.random() * MAP.NAV_NODES.length)];
          p.ai.path = MAP.findPath(p.x, p.y, away.x, away.y);
          return;
        }
      }
    }

    // Duck AI occasionally triggers sabotages!
    if (r.canSabotage && !state.sabotage.type && nowMs > state.sabotage.cooldownUntil && Math.random() < dt * 0.045) {
      var pickSab = ["lights", "doors", "fire"][Math.floor(Math.random() * 3)];
      triggerSabotage(pickSab, p);
    }

    // Waiting / Doing task pause
    if (nowMs < p.ai.waitUntil) { p.vx = 0; p.vy = 0; return; }

    // Choose next destination if path is empty
    if (!p.ai.path.length) {
      var dest = null;
      if (state.sabotage.type === "fire" && r.faction === "goose") {
        dest = !state.sabotage.fireA ? MAP.SABOTAGE_POINTS.fireA : MAP.SABOTAGE_POINTS.fireB;
      } else if (state.sabotage.type === "lights" && r.faction === "goose" && Math.random() < 0.55) {
        dest = MAP.SABOTAGE_POINTS.lights;
      } else if (p.role === "vulture" && state.bodies.length) {
        var nearV = state.bodies[0], nearVd = 1e9;
        for (var vi = 0; vi < state.bodies.length; vi++) {
          var vd = Math.hypot(p.x - state.bodies[vi].x, p.y - state.bodies[vi].y);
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

    // Follow A* waypoints smoothly
    var wp = p.ai.path[0];
    if (wp) {
      var dx = wp.x - p.x, dy = wp.y - p.y;
      var dist = Math.hypot(dx, dy);
      if (dist < 22) {
        p.ai.path.shift();
        if (!p.ai.path.length) {
          // Reached destination! Fix sabotage or complete task
          if (state.sabotage.type === "lights" && Math.hypot(p.x - MAP.SABOTAGE_POINTS.lights.x, p.y - MAP.SABOTAGE_POINTS.lights.y) < 120) {
            state.sabotage.type = null; state.sabotage.cooldownUntil = nowMs + 22000;
            showToast("💡 " + p.name + " 修复了宅邸灯光！");
          } else if (state.sabotage.type === "fire") {
            if (!state.sabotage.fireA && Math.hypot(p.x - MAP.SABOTAGE_POINTS.fireA.x, p.y - MAP.SABOTAGE_POINTS.fireA.y) < 125) state.sabotage.fireA = true;
            if (!state.sabotage.fireB && Math.hypot(p.x - MAP.SABOTAGE_POINTS.fireB.x, p.y - MAP.SABOTAGE_POINTS.fireB.y) < 125) state.sabotage.fireB = true;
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
        // Anti-stuck watchdog (e.g. if a door closed in front of bot)
        if (Math.hypot(p.x - prevX, p.y - prevY) < speed * dt * 0.25) {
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
    var moved = Math.hypot(res.x - p.x, res.y - p.y);
    p.x = res.x;
    p.y = res.y;
    if (Math.abs(dx) > 0.2) p.dir = dx >= 0 ? 1 : -1;
    // Frame-rate independent stride animation (smooth across 30/60/120Hz displays!)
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
    // Engineer sabotage radar ping!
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
    playSfx("sabotage");
  }

  // ── Main Canvas & Rendering Engine (Pure 2D Layered + Y-Sorted + Raycast LoS!) ──
  var canvas = document.getElementById("game-canvas");
  var ctx = canvas.getContext("2d");
  var maxDpr = (state.platform === "ios") ? 1.5 : 2;
  var dpr = Math.min(maxDpr, window.devicePixelRatio || 1);

  function resizeCanvas(optW, optH) {
    dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
    var w = (typeof optW === "number" && optW > 10) ? optW : (window.innerWidth || 844);
    var h = (typeof optH === "number" && optH > 10) ? optH : (window.innerHeight || 390);
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
  }
  function syncVisualViewportLayout() {
    if (!window.visualViewport) return;
    var vv = window.visualViewport;
    var meetEl = document.getElementById("meeting-screen");
    if (meetEl) {
      if (vv.height > 120 && vv.height < window.innerHeight - 40) {
        meetEl.style.height = Math.floor(vv.height) + "px";
        meetEl.style.top = Math.max(0, Math.floor(vv.offsetTop)) + "px";
        meetEl.style.bottom = "auto";
      } else {
        meetEl.style.height = "";
        meetEl.style.top = "";
        meetEl.style.bottom = "";
      }
    }
    var fcEl = document.getElementById("float-chat-panel");
    if (fcEl) {
      if (vv.height > 120 && vv.height < window.innerHeight - 40) {
        fcEl.style.top = Math.floor(vv.offsetTop + vv.height * 0.5) + "px";
        fcEl.style.maxHeight = Math.max(120, Math.floor(vv.height - 16)) + "px";
      } else {
        fcEl.style.top = "";
        fcEl.style.maxHeight = "";
      }
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncVisualViewportLayout);
    window.visualViewport.addEventListener("scroll", syncVisualViewportLayout);
  }
  window.addEventListener("resize", function () { resizeCanvas(); resetJoyVisual(); syncVisualViewportLayout(); });
  resizeCanvas();

  function drawCharacterEntity(ctx, p, time, isLocal) {
    if (p.hiddenIn || p.swallowedBy) return;
    if (p.invisUntil > Date.now() && !isLocal && DATA.ROLES[state.players[state.myId].role].faction !== "duck") return;

    var showChar = (p.morphUntil > Date.now() && p.morphChar) ? p.morphChar : p.charKey;
    var showName = (p.morphUntil > Date.now() && p.morphName) ? p.morphName : p.name;
    var psp = getPspEntry(showChar);
    var moving = Math.hypot(p.vx, p.vy) > 12;
    var frameIdx = moving ? (Math.floor(p.animPhase) % 6) : 0;
    var spriteCanvas = null;
    if (!window.HTT_PSP_BAKER || !window.HTT_PSP_BAKER.drawSprite) {
      spriteCanvas = psp ? (moving ? (p.dir >= 0 ? (psp.walkR && psp.walkR[frameIdx]) : (psp.walkL && psp.walkL[frameIdx])) : psp.idle) : null;
    }

    ctx.save();
    var isGhost = !p.alive || (isLocal && state.astralActive);
    var floatY = isGhost ? Math.sin(time * 4 + p.x * 0.02) * 5 - 6 : (moving ? Math.abs(Math.sin(p.animPhase * 1.15)) * -4.5 : 0);
    if (isGhost) ctx.globalAlpha = 0.56;
    else if (p.invisUntil > Date.now()) ctx.globalAlpha = 0.32;

    // Color swatch foot ring (makes every PSP K-ON! player instantly distinguishable!)
    ctx.fillStyle = "rgba(0,0,0,0.36)";
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 3, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = p.swatch || "#f59e0b";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 19, 6.5, 0, 0, Math.PI * 2); ctx.stroke();

    // Draw crisp Retina-baked PSP Ho-kago Live!! 3D character anchored at foot center (p.x, p.y) — ZERO CLIPPING!
    var size = 94;
    var drawX = p.x - size * 0.5;
    var drawY = p.y - size + 10 + floatY;
    var poseName = moving ? (p.dir >= 0 ? "walkR" : "walkL") : "idle";
    if (window.HTT_PSP_BAKER && window.HTT_PSP_BAKER.drawSprite) {
      window.HTT_PSP_BAKER.drawSprite(ctx, showChar, poseName, frameIdx, drawX, drawY, size, size);
    } else if (spriteCanvas) {
      ctx.drawImage(spriteCanvas, drawX, drawY, size, size);
    }

    // Bomb ticking icon over head
    if (p.bombUntil > Date.now()) {
      ctx.globalAlpha = 1;
      ctx.font = "22px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("💣", p.x, p.y - size - 2);
    }

    // Nameplate above head (matching GGD crisp white/outlined floating tag!)
    ctx.globalAlpha = isGhost ? 0.85 : 1;
    ctx.font = "900 12px sans-serif";
    ctx.textAlign = "center";
    var me = state.players[state.myId];
    var nameCol = "#ffffff";
    if (me && DATA.ROLES[me.role].faction === "duck" && DATA.ROLES[p.role].faction === "duck" && state.phase === "playing") {
      nameCol = "#f87171"; // Ducks see fellow Ducks in red!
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
    // Red ink puddle + authentic downed PSP 3D character!
    ctx.fillStyle = "rgba(185, 28, 28, 0.84)";
    ctx.beginPath(); ctx.ellipse(b.x, b.y + 4, 30, 14, 0, 0, Math.PI * 2); ctx.fill();
    var psp = getPspEntry(b.charKey);
    if (window.HTT_PSP_BAKER && window.HTT_PSP_BAKER.drawSprite) {
      window.HTT_PSP_BAKER.drawSprite(ctx, b.charKey, "dead", 0, b.x - 42, b.y - 46, 84, 84);
    } else if (psp && psp.dead) {
      ctx.drawImage(psp.dead, b.x - 42, b.y - 46, 84, 84);
    }
    ctx.font = "900 10.5px sans-serif"; ctx.textAlign = "center";
    ctx.strokeStyle = "rgba(0,0,0,0.9)"; ctx.lineWidth = 3;
    ctx.strokeText(b.name, b.x, b.y + 24);
    ctx.fillStyle = "#fecaca";
    ctx.fillText(b.name, b.x, b.y + 24);
    ctx.restore();
  }

  // ── Main Frame Tick ──
  var lastFrameMs = performance.now();
  var lastPosBroadcast = 0;
  var lastHudTick = 0;

  function gameLoop(nowPerf) {
    var dt = Math.min(0.05, (nowPerf - lastFrameMs) * 0.001);
    lastFrameMs = nowPerf;
    var nowMs = Date.now();
    var timeSec = nowPerf * 0.001;

    var me = state.players[state.myId];
    var isLobby = (state.phase === "lobby");

    // 1. Update Local Player Movement (Lobby & Playing)
    if (me && (isLobby || state.phase === "playing") && currentModalKind === "" && !isFloatChatOpen()) {
      var mx = state.joy.dx, my = state.joy.dy;
      if (state.keys["w"] || state.keys["arrowup"]) my -= 1;
      if (state.keys["s"] || state.keys["arrowdown"]) my += 1;
      if (state.keys["a"] || state.keys["arrowleft"]) mx -= 1;
      if (state.keys["d"] || state.keys["arrowright"]) mx += 1;
      var mag = Math.hypot(mx, my);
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

      // Broadcast multiplayer position at ~12Hz
      if (state.wsConnected && nowMs - lastPosBroadcast > 85) {
        lastPosBroadcast = nowMs;
        sendWs("gd_pos", { x: Math.round(me.x), y: Math.round(me.y), dir: me.dir, vx: Math.round(me.vx), vy: Math.round(me.vy), hiddenIn: me.hiddenIn });
      }
    }

    // 2. Cooldowns, Sabotage Timers, Bomb Passing, Professional Auto-Report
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

      // Professional killer invisible corpse auto-report when Goose walks right over it!
      if (me.alive && DATA.ROLES[me.role].faction === "goose") {
        for (var bi = 0; bi < state.bodies.length; bi++) {
          var bb = state.bodies[bi];
          if (bb.hiddenToGeese && Math.hypot(me.x - bb.x, me.y - bb.y) < 50) {
            startMeeting(me, "不小心踩到了专业杀手留下的 " + bb.name + " 的尸体（自动报警）！", true);
            break;
          }
        }
      }

      // Bomb pass & explode check
      for (var bk in state.players) {
        var bp = state.players[bk];
        if (!bp.alive || bp.swallowedBy || bp.bombUntil <= 0) continue;
        if (nowMs >= bp.bombUntil) {
          bp.bombUntil = 0;
          var planter = state.players[bp.bombPlanter] || bp;
          executeKill(planter, bp, { isBomb: true, ignoreGravy: true });
          showToast("💥 定时炸弹在 " + bp.name + " 身上引爆了！");
        } else {
          // Pass bomb if touching another player
          for (var ok in state.players) {
            var op = state.players[ok];
            if (op.id !== bp.id && op.alive && !op.swallowedBy && !op.hiddenIn && op.id !== bp.bombPlanter && Math.hypot(op.x - bp.x, op.y - bp.y) < 42) {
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

    // 3. Update AI Bots
    if (isLobby || state.phase === "playing") {
      for (var ak in state.players) {
        if (state.players[ak].isBot) updateBotAI(state.players[ak], dt, nowMs, isLobby);
      }
    }

    // 4. Update Meeting Timer Stages & AI Voting
    if (state.phase === "meeting" && state.meeting) {
      var m = state.meeting;
      var elapsed = (nowMs - m.stageStart) * 0.001;
      var bar = document.getElementById("meet-bar-fill");
      var titleEl = document.getElementById("meet-phase-title");
      if (m.stage === "opening") {
        var remOpen = Math.max(0, Math.ceil(m.openingSec - elapsed));
        if (elapsed >= m.openingSec) {
          m.stage = "discuss"; m.stageStart = nowMs;
          titleEl.textContent = "讨论 · " + m.discussSec + "s";
          bar.style.background = "#4ade80"; bar.style.width = "100%";
          renderMeetingGrid();
        } else {
          titleEl.textContent = "开幕词 · " + remOpen + "s";
          bar.style.background = "#22c55e";
          bar.style.width = Math.max(0, 100 - (elapsed / m.openingSec) * 100) + "%";
        }
      } else if (m.stage === "discuss") {
        var remDisc = Math.max(0, Math.ceil(m.discussSec - elapsed));
        if (elapsed >= m.discussSec) {
          m.stage = "voting"; m.stageStart = nowMs;
          titleEl.textContent = "投票 · " + m.voteSec + "s";
          bar.style.background = "#eab308"; bar.style.width = "100%";
          renderMeetingGrid();
          // Schedule smart AI votes (guarded by matchGen + meetingGen!)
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
        } else {
          titleEl.textContent = "讨论 · " + remDisc + "s";
          bar.style.background = "#4ade80";
          bar.style.width = Math.max(0, 100 - (elapsed / m.discussSec) * 100) + "%";
        }
      } else if (m.stage === "voting") {
        var frac = Math.max(0, 1 - elapsed / m.voteSec);
        var remVoteSec = Math.max(0, Math.ceil(m.voteSec - elapsed));
        if (remVoteSec >= 1 && remVoteSec <= 5 && remVoteSec !== state.lastVoteTickSec) {
          state.lastVoteTickSec = remVoteSec;
          playSfx("vote_tick");
        }
        titleEl.textContent = "投票 · " + remVoteSec + "s";
        bar.style.background = frac > 0.35 ? "#eab308" : "#ef4444";
        bar.style.width = (frac * 100) + "%";
        if (elapsed >= m.voteSec) beginMeetingTally();
      } else if (m.stage === "tally") {
        titleEl.textContent = "跳过投票 / 计票结果";
        bar.style.background = "#ffffff";
        bar.style.width = "100%";
      }
    }

    // 5. Render 2D Scene (Layered Floor -> Y-Sorted Props/Bodies/Players -> Wall Caps -> Raycast LoS!)
    var vw = window.innerWidth, vh = window.innerHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = isLobby ? "#0b0514" : "#0e1522";
    ctx.fillRect(0, 0, vw, vh);

    // Camera target (smooth follow player or spectated target!)
    var camTarget = me;
    if (me && !me.alive && state.spectateMode && state.spectateTargetId && state.players[state.spectateTargetId]) {
      camTarget = state.players[state.spectateTargetId];
    }
    if (camTarget) {
      state.camera.x += (camTarget.x - state.camera.x) * Math.min(1, dt * 10);
      state.camera.y += (camTarget.y - state.camera.y) * Math.min(1, dt * 10);
    }
    var zoom = Math.max(0.75, Math.min(1.22, Math.min(vw / 780, vh / 390)));
    state.camera.zoom = zoom;

    ctx.save();
    ctx.translate(vw * 0.5, vh * 0.5);
    ctx.scale(zoom, zoom);
    ctx.translate(-state.camera.x, -state.camera.y);

    // Layer 1: Pre-cached rich Mallard Manor or Pre-Game Lobby floor
    ctx.drawImage(isLobby ? MAP.getLobbyFloorCanvas() : MAP.getManorFloorCanvas(), 0, 0);

    // Animated floating white papers in Study (matches video 00:29!)
    if (!isLobby) {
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

    // Highlight active task sparkles on floor
    if (!isLobby && me && me.alive) {
      for (var ti = 0; ti < state.myTasks.length; ti++) {
        var tk = state.myTasks[ti];
        if (tk.done) continue;
        var gl = 0.55 + Math.sin(timeSec * 5 + ti) * 0.35;
        ctx.strokeStyle = "rgba(250, 204, 21, " + gl.toFixed(2) + ")";
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.arc(tk.x, tk.y, 28 + Math.sin(timeSec * 4) * 3, 0, Math.PI * 2); ctx.stroke();
      }
    }

    // Layer 2 & 3: STRICT Y-SORTED Props + Corpses + Characters (Zero Clipping Guaranteed!)
    var drawList = [];
    var props = isLobby ? MAP.LOBBY_PROPS : MAP.PROPS;
    for (var pi = 0; pi < props.length; pi++) {
      drawList.push({ kind: "prop", ySort: props[pi].ySort, obj: props[pi] });
    }
    var eyeX = camTarget ? camTarget.x : 1200;
    var eyeY = camTarget ? camTarget.y : 850;
    var viewerGhost = !me || !me.alive || state.astralActive;

    if (!isLobby) {
      for (var bi2 = 0; bi2 < state.bodies.length; bi2++) {
        var b = state.bodies[bi2];
        if (b.hiddenToGeese && me && me.alive && DATA.ROLES[me.role].faction === "goose") continue;
        if (viewerGhost || state.birdwatchOn || MAP.hasLineOfSight(eyeX, eyeY, b.x, b.y, nowMs, state.doorStates)) {
          drawList.push({ kind: "body", ySort: b.y, obj: b });
        }
      }
    }
    for (var pk in state.players) {
      var pl = state.players[pk];
      if (!pl.alive && !viewerGhost && pl.id !== state.myId) continue;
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

    // Layer 4: Architectural Wall Top Caps & Lockable Doors
    MAP.drawWallTops(ctx, isLobby, nowMs, state.doorStates, state.roomNum, state.hideCode);

    // Fire sabotage flickering flames at Bar & Tea Room
    if (!isLobby && state.sabotage.type === "fire") {
      [MAP.SABOTAGE_POINTS.fireA, MAP.SABOTAGE_POINTS.fireB].forEach(function (fp, idx) {
        if ((idx === 0 && state.sabotage.fireA) || (idx === 1 && state.sabotage.fireB)) return;
        ctx.fillStyle = "rgba(249,115,22,0.55)";
        ctx.beginPath(); ctx.arc(fp.x, fp.y, 34 + Math.sin(timeSec * 12 + idx) * 6, 0, Math.PI * 2); ctx.fill();
        ctx.font = "30px sans-serif"; ctx.textAlign = "center";
        ctx.fillText("🔥", fp.x, fp.y + 8);
      });
    }

    // Vulture Blue Directional Corpse Pointer Arrow (points to NEAREST corpse!)
    if (!isLobby && me && me.alive && me.role === "vulture" && state.bodies.length) {
      var vb = state.bodies[0], vbDist = Math.hypot(vb.x - me.x, vb.y - me.y);
      for (var vbi = 1; vbi < state.bodies.length; vbi++) {
        var d2 = Math.hypot(state.bodies[vbi].x - me.x, state.bodies[vbi].y - me.y);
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

    // Layer 5: Real-Time 2D Raycast Line-of-Sight Shadow Cone!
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

    // Check Lobby Wardrobe Walk-In Prompt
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

    // 6. Periodic HUD & Minimap Update (~10Hz)
    if (nowMs - lastHudTick > 100) {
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
          MAP.drawManorMapCanvas(mc.getContext("2d"), mc.width, mc.height, {
            full: false,
            me: camTarget,
            tasks: state.myTasks,
            sabPoints: sabPts,
            engineerPing: me && me.role === "engineer" ? state.engineerPing : null
          });
        }
      }
    }

    requestAnimationFrame(gameLoop);
  }

  // ── IME-Safe Enter Tracking (WebKit bug 165004: Safari fires compositionend before confirming Enter) ──
  var lastCompEndTs = { meet: -1e9, float: -1e9 };
  (function bindImeTracking() {
    var mInp = document.getElementById("meet-chat-input");
    var fInp = document.getElementById("float-chat-input");
    if (mInp) mInp.addEventListener("compositionend", function (e) { lastCompEndTs.meet = e.timeStamp; });
    if (fInp) fInp.addEventListener("compositionend", function (e) { lastCompEndTs.float = e.timeStamp; });
  })();

  function setAiCountInternal(nextCount, opts) {
    opts = opts || {};
    if (state.phase !== "lobby") return;
    if (state.wsConnected && !isHost() && !opts.fromRemote) {
      showToast("👑 仅房主可调整房间 AI 人机数量");
      return;
    }
    var maxAi = getMaxAiCount();
    var clamped = Math.max(0, Math.min(maxAi, Math.floor(Number(nextCount) || 0)));
    state.rules.aiCount = clamped;
    if (!opts.silentCustomize) state.rules.aiCountCustomized = true;
    rebalanceRoleCounts();
    saveCfg();
    ensureLobbyPlayers();
    broadcastRoomCfg();
    if (currentModalKind === "room_settings") renderRoomSettingsModal();
    else if (currentModalKind === "multiplayer") renderMultiplayerModal();
  }

  function prepareMultiplayerConnectDefaultAi() {
    clearRemoteHumans();
    if (!state.rules.aiCountCustomized && state.rules.aiCount > 0 && state.phase === "lobby") {
      state.rules.aiCount = 0;
      ensureLobbyPlayers();
      showToast("🌐 联机模式默认 0 人机，房主可随时点「+」添加 AI 补位", 3200);
    }
  }

  function executeRoleAction(actionName) {
    var me = state.players[state.myId];
    if (!me || !me.alive || state.phase !== "playing" || !actionName) return;
    var r = DATA.ROLES[me.role];
    if (actionName === "birdwatcher") {
      state.birdwatchOn = !state.birdwatchOn;
      showToast(state.birdwatchOn ? "🔭 观鸟者远视已开启（可穿墙查看远方）" : "🔭 已恢复正常视野");
    } else if (actionName === "astral") {
      if (state.astralActive) {
        state.astralActive = false; me.x = state.astralBodyX; me.y = state.astralBodyY;
        showToast("✨ 灵魂回归本体！");
      } else if (state.skillCd <= 0) {
        state.astralActive = true; state.astralBodyX = me.x; state.astralBodyY = me.y;
        state.astralEndMs = Date.now() + 7000; state.skillCd = 22;
        showToast("✨ 灵魂出窍 7 秒！可穿墙侦查全图！");
      }
    } else if (actionName === "medium" && state.skillCd <= 0) {
      state.skillCd = 14;
      var gCount = 0; for (var k in state.players) if (!state.players[k].alive) gCount++;
      showToast("👻 通灵感知：当前宅邸共有 " + gCount + " 只幽灵！");
    } else if (actionName === "invisible" && state.skillCd <= 0) {
      state.skillCd = 22; me.invisUntil = Date.now() + 8000;
      showToast("🫥 已隐身 8 秒，趁机潜行接近目标！");
    } else if (actionName === "eat" && state.skillCd <= 0) {
      for (var i = 0; i < state.bodies.length; i++) {
        if (Math.hypot(me.x - state.bodies[i].x, me.y - state.bodies[i].y) < 115) {
          var eb = state.bodies.splice(i, 1)[0];
          me.eatenCount++;
          state.skillCd = 6;
          playSfx("kill");
          showToast("🍗 已吃掉 " + eb.name + " 的尸体！(" + me.eatenCount + (me.role === "vulture" ? "/2" : "/1") + ")");
          checkVictoryConditions();
          break;
        }
      }
    } else if (actionName === "kill" && r.canKill && state.killCd <= 0 && !(me.role === "vigilante" && me.vigilanteUsed)) {
      var kt = findNearestAliveTarget(me, 118, true);
      if (kt) {
        state.killCd = r.killCd || 20;
        executeKill(me, kt);
      }
    } else if (actionName === "pelican" && state.skillCd <= 0) {
      var pt = findNearestAliveTarget(me, 118, false);
      if (pt) {
        state.skillCd = 20;
        pelicanSwallow(me, pt);
      }
    } else if (actionName === "pigeon" && state.skillCd <= 0) {
      var gt = findNearestAliveTarget(me, 118, false);
      if (gt && !gt.infected) {
        state.skillCd = 6; gt.infected = true;
        showToast("🦠 已感染 " + gt.name + "！");
        checkVictoryConditions();
      }
    } else if (actionName === "bomb" && state.skillCd <= 0) {
      var bt = findNearestAliveTarget(me, 118, true);
      if (bt) {
        state.skillCd = 22; bt.bombUntil = Date.now() + 12000; bt.bombPlanter = me.id;
        showToast("💣 已在 " + bt.name + " 身上放置 12 秒定时炸弹！");
      }
    } else if (actionName === "detective" && state.skillCd <= 0) {
      var dt = findNearestAliveTarget(me, 145, false);
      if (dt) {
        state.skillCd = 18;
        showToast(dt.killedThisRound ? ("🚨 查验结果：" + dt.name + " 本回合杀过人！") : ("✅ 查验结果：" + dt.name + " 本回合未杀人。"), 3600);
      }
    } else if (actionName === "morph" && state.skillCd <= 0) {
      var mt = findNearestAliveTarget(me, 150, false);
      if (mt) {
        state.skillCd = 18; me.morphChar = mt.charKey; me.morphName = mt.name; me.morphUntil = Date.now() + 16000;
        showToast("🎭 已变身为 " + mt.name + "（持续 16 秒）！");
      }
    }
    updateInGameHud();
  }

  // ── Public UI Event Handlers (window.HTT_GD) ──
  window.HTT_GD = {
    // Expose minimal read-only debug/QA helpers & pure settlement function for unit tests
    _getState: function () { return state; },
    computeQQCoinSettlement: computeQQCoinSettlement,
    _playSfx: playSfx,
    _forceOpenMeeting: function () {
      var me = state.players[state.myId];
      startMeeting(me, "在桌球室发现了尸体！", true);
    },
    _forceWin: function (fac) {
      triggerVictory(fac || "goose", fac === "duck" ? "鸭子 胜利" : "鹅 胜利", "测试对局结算！", getFactionPlayers(fac || "goose"));
    },

    onToggleHideCode: function () {
      playSfx("click");
      state.hideCode = !state.hideCode;
      updateLobbyHud();
    },
    onToggleReadyOrStart: function () {
      playSfx("click");
      var totalNow = Object.keys(state.players).length;
      if (totalNow < 3) {
        showToast("⚠️ 当前共 " + totalNow + " 人，至少需要 3 人（2 鹅 + 1 鸭）才可开局！请点「+」增加 AI 或等待好友", 3400);
        return;
      }
      if (!state.myReady) {
        state.myReady = true;
        if (state.players[state.myId]) state.players[state.myId].ready = true;
        sendWs("gd_hello", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: true });
        updateLobbyHud();
        showToast("✅ 已准备！再次点击绿色按钮立即开始对局！");
      } else {
        startMatch();
      }
    },
    onAdjustAiCount: function (delta) {
      playSfx("click");
      setAiCountInternal((state.rules.aiCount || 0) + (parseInt(delta, 10) || 0));
    },
    onSetAiCount: function (n) {
      playSfx("click");
      setAiCountInternal(n);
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
    onCloseModal: function () {
      playSfx("click");
      var wasSettlementOrVictory = (currentModalKind === "coin_settlement" || currentModalKind === "egg_reward" || state.phase === "victory");
      closeModal();
      if (wasSettlementOrVictory) {
        HTT_GD.onReturnToLobby();
      }
    },
    onOpenCoinSettlement: function () { playSfx("click"); renderCoinSettlementModal(false); },
    onOpenEggReward: function () { playSfx("click"); renderCoinSettlementModal(false); },

    onReturnToLobby: function () {
      if (isActiveMultiHumanMatch()) {
        enforceMidGameForfeit(state.myId, state.myName, true);
        showToast("🚨 你中途退回大厅，已按逃跑认负扣除金币！", 3200);
      }
      state.matchSettled = false;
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
        var sp = spots[idx++ % spots.length];
        var safeSp = MAP.resolveCircleCollision(sp[0], sp[1], 18, true, 0, null, false);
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
      var didForfeit = false;
      if (isActiveMultiHumanMatch()) {
        enforceMidGameForfeit(state.myId, state.myName, true);
        didForfeit = true;
      }
      var finishExit = function () {
        state.wsDesired = false;
        disconnectWs(false);
        stopNativeLan();
        try {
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
        showToast(didForfeit ? "🚨 已按逃跑认负结算金币并退出" : "🚪 已触发退出（在原生 iOS/Android App 中会返回主菜单）");
      };
      if (didForfeit) {
        setTimeout(finishExit, 150);
      } else {
        finishExit();
      }
    },

    onSetNick: function (v) {
      state.myName = (v || "TOMY").trim().slice(0, 14) || "TOMY";
      lsSet("htt_gd_nick", state.myName);
      if (state.players[state.myId]) state.players[state.myId].name = state.myName;
      sendWs("gd_hello", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady });
    },
    onPickChar: function (ck) {
      playSfx("click");
      state.myChar = ck;
      lsSet("htt_gd_char", ck);
      if (state.players[state.myId]) state.players[state.myId].charKey = ck;
      sendWs("gd_hello", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady });
      renderWardrobeModal();
    },
    onPickSwatch: function (hex) {
      playSfx("click");
      state.mySwatch = hex;
      lsSet("htt_gd_swatch", hex);
      if (state.players[state.myId]) state.players[state.myId].swatch = hex;
      sendWs("gd_hello", { name: state.myName, charKey: state.myChar, swatch: state.mySwatch, ready: state.myReady });
      renderWardrobeModal();
    },
    onSetRule: function (k, v) {
      if (state.wsConnected && !isHost()) {
        showToast("👑 仅房主可修改对局规则");
        return;
      }
      playSfx("click");
      if (k === "targetPlayers") {
        setAiCountInternal(Math.max(0, (parseInt(v, 10) || 0) - getHumanCount()));
        return;
      }
      state.rules[k] = v;
      rebalanceRoleCounts();
      saveCfg();
      ensureLobbyPlayers();
      broadcastRoomCfg();
      renderRoomSettingsModal();
    },
    onSetVol: function (k, v) {
      state.settings[k] = parseInt(v, 10) || 0;
      saveCfg();
      var lbl = document.getElementById("val-" + k);
      if (lbl) lbl.textContent = String(state.settings[k]);
      if (k === "bgmVol" || k === "masterVol") notifyNativeBgmSettings();
    },
    onToggleBgm: function () {
      state.settings.bgmEnabled = !state.settings.bgmEnabled;
      saveCfg();
      notifyNativeBgmSettings();
      renderSettingsModal();
    },
    onToggleFloatJoy: function () {
      state.settings.floatingJoy = !state.settings.floatingJoy;
      saveCfg();
      resetJoyVisual();
      renderSettingsModal();
    },
    onToggleDuties: function () {
      var box = document.getElementById("duties-box");
      box.classList.toggle("collapsed");
      document.getElementById("duties-arrow").textContent = box.classList.contains("collapsed") ? "▸" : "▾";
    },
    onToggleFloatChat: function () {
      playSfx("click");
      document.getElementById("float-chat-panel").classList.toggle("show");
      renderChatStreams();
    },
    onChatKeyDown: function (event, src) {
      if (!event || event.key !== "Enter") return;
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      var tsKey = src === "meet" ? "meet" : "float";
      if (Math.abs(event.timeStamp - lastCompEndTs[tsKey]) < 50) return;
      this.onSendChat(tsKey);
    },
    onSendChat: function (src) {
      var inp = document.getElementById(src === "meet" ? "meet-chat-input" : "float-chat-input");
      if (!inp) return;
      var txt = (inp.value || "").trim();
      if (!txt) return;
      inp.value = "";
      playSfx("click");
      var me = state.players[state.myId];
      var isGhostChat = (state.phase !== "lobby" && me && !me.alive);
      var senderLabel = isGhostChat ? (state.myName + " [幽灵]") : state.myName;
      pushChat(senderLabel, txt, false, state.myChar);
      sendWs("gd_chat", { name: senderLabel, charKey: state.myChar, text: txt, ghost: isGhostChat });
      if (!isGhostChat) triggerAiChatReplies(txt);
    },
    onQuickChatHint: function () {
      playSfx("click");
      var inp = document.getElementById("meet-chat-input");
      if (!inp) return;
      var me = state.players[state.myId];
      if (state.phase === "meeting" && me && !me.alive) {
        showToast("👻 你已阵亡，发言仅显示在幽灵频道");
        inp.focus();
        return;
      }
      var roomNm = me ? (me.lastSeenRoom || "桌球室") : "桌球室";
      var presets = [
        "我刚才在" + roomNm + "做任务，大家报下位置！",
        "先别急着乱投，谁刚才在案发房间附近？",
        "这一轮信息不够实锤，建议先跳过！"
      ];
      var cur = (inp.value || "").trim();
      var idx = presets.indexOf(cur);
      // Preserve custom typed draft! Only populate or cycle presets when empty or already a preset.
      if (!cur) {
        inp.value = presets[0];
      } else if (idx >= 0) {
        inp.value = presets[(idx + 1) % presets.length];
      } else {
        showToast("💬 已保留你的发言草稿，可直接点击「发送」");
      }
      inp.focus();
    },

    // Multiplayer & LAN Handlers
    onSetNetMode: function (m) {
      state.netMode = m === "local" ? "local" : "online";
      if (state.netMode === "online" && state.lanHostActive) stopNativeLan();
      renderMultiplayerModal();
    },
    onConnectOnline: function () {
      var ri = document.getElementById("mp-room");
      var wi = document.getElementById("mp-ws");
      if (ri && ri.value.trim()) state.roomNum = ri.value.trim().replace(/[^a-zA-Z0-9_]/g, "").slice(0, 16) || state.roomNum;
      if (wi && wi.value.trim()) state.serverUrl = wi.value.trim();
      state.netMode = "online";
      prepareMultiplayerConnectDefaultAi();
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
      prepareMultiplayerConnectDefaultAi();
      if (window.HttDeductionBridge && window.HttDeductionBridge.startLanHost) {
        window.__httLanHostState(window.HttDeductionBridge.startLanHost(state.roomNum, state.myName));
      } else if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.httDeduction) {
        window.webkit.messageHandlers.httDeduction.postMessage({ action: "lan_host_start", roomCode: state.roomNum, hostName: state.myName });
        showToast("📡 正在开启 iOS 面对面局域网房...");
      } else {
        showToast("💡 请在手机端开启面对面房，或直接填写局域网 ws:// 地址连接");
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
      prepareMultiplayerConnectDefaultAi();
      connectWs(false);
      closeModal();
    },
    onJoinDiscoveredLan: function (wsUrl, code) {
      if (code) state.roomNum = String(code);
      state.lanUrl = normalizeLanWsUrl(wsUrl);
      state.netMode = "local";
      prepareMultiplayerConnectDefaultAi();
      connectWs(false);
      closeModal();
    },

    // In-Game Actions
    onUse: function () {
      var me = state.players[state.myId];
      if (!me || !me.alive || state.phase !== "playing") return;
      var ctxU = getUseContext(me);
      if (!ctxU) return;
      playSfx("click");
      if (ctxU.type === "unhide") {
        me.hiddenIn = null;
        playSfx("vent");
        showToast("🚪 已离开躲藏处");
      } else if (ctxU.type === "hide") {
        me.hiddenIn = ctxU.spot.id;
        playSfx("vent");
        showToast("🛡️ 已躲入【" + ctxU.spot.name + "】观察四周！");
      } else if (ctxU.type === "portal") {
        var nextIdx = ctxU.spot.links[Math.floor(Math.random() * ctxU.spot.links.length)];
        var dst = MAP.PORTALS[nextIdx];
        var ex = dst.exitX !== undefined ? dst.exitX : dst.x;
        var ey = dst.exitY !== undefined ? dst.exitY : (dst.y + 24);
        var safeDst = MAP.resolveCircleCollision(ex, ey, 15, false, Date.now(), state.doorStates, false);
        me.x = safeDst.x; me.y = safeDst.y;
        playSfx("vent");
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
        openModal("minigame", "🛠️ " + ctxU.task.title, 490);
        DATA.launchMiniGame(document.getElementById("modal-body"), ctxU.task, function (tk) {
          closeModal();
          tk.done = true;
          playSfx("task");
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
      var meta = getSkillMeta(me, DATA.ROLES[me.role]);
      if (meta && meta.action) executeRoleAction(meta.action);
    },
    onRoleSkill: function () {
      var me = state.players[state.myId];
      if (!me || !me.alive || state.phase !== "playing") return;
      var meta = getRoleSkillMeta(me, DATA.ROLES[me.role]);
      if (meta && meta.action) executeRoleAction(meta.action);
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

    // Meeting Actions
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

  // ── Boot: Bake Authentic PSP 3D Ho-kago Live!! Models -> Enter Playable Pre-Game Lobby! ──
  ensureLobbyPlayers();
  pushChat("系统", "欢迎来到鹅鸭杀 · 放课后茶会宅邸！自由走动、走进左下衣柜换装，或点底部「准备？」立即发车！", true);
  if (window.HTT_PSP_BAKER) {
    window.HTT_PSP_BAKER.init(function () {
      renderChatStreams();
      if (currentModalKind === "wardrobe") renderWardrobeModal();
      if (state.phase === "meeting") renderMeetingGrid();
    });
  }
  requestAnimationFrame(gameLoop);
})();
