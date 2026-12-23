/* ============================================================================
 * 1:1 Goose Goose Duck — Full 23 Roles, K-ON! 8-Character Chibi Roster,
 * 4-Tab Encyclopedia Data, & 8 Authentic Touch-Drag Mini-Games
 * ============================================================================ */
(function (global) {
  "use strict";

  // iOS 15 / older WebView polyfill for CanvasRenderingContext2D.prototype.roundRect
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

  // ── 8 K-ON! Characters (Preserving HTT Cast + Matching GGD Crisp Chibi Style) ──
  var CHARACTERS = [
    { key: "yui",    name: "平泽唯",   short: "唯",   color: "#f59e0b", hair: "#7c4a26", ribbon: "#3b82f6", bio: "轻音部吉他主唱｜呆萌元气，最爱下午茶甜点。" },
    { key: "mio",    name: "秋山澪",   short: "澪",   color: "#3b82f6", hair: "#1a1a24", ribbon: "#2563eb", bio: "轻音部贝斯手｜冷静理智，偶尔胆小却最擅长推理。" },
    { key: "ritsu",  name: "田井中律", short: "律",   color: "#eab308", hair: "#9a6328", ribbon: "#facc15", bio: "轻音部部长兼鼓手｜活力满满，带头冲锋。" },
    { key: "mugi",   name: "琴吹紬",   short: "紬",   color: "#ec4899", hair: "#e2b857", ribbon: "#f472b6", bio: "轻音部键盘手｜温柔大小姐，力气超大常备红茶点心。" },
    { key: "azusa",  name: "中野梓",   short: "梓",   color: "#8b5cf6", hair: "#1e1b3a", ribbon: "#ef4444", bio: "轻音部节奏吉他手｜认真严谨的后辈「梓喵」。" },
    { key: "ui",     name: "平泽忧",   short: "忧",   color: "#fb923c", hair: "#8b542b", ribbon: "#22c55e", bio: "唯的能干妹妹｜家务全能，演技极强甚至能完美伪装姐姐。" },
    { key: "sawako", name: "山中佐和子", short: "佐和子", color: "#ef4444", hair: "#6b3e26", ribbon: "#a855f7", bio: "轻音部顾问老师｜表面温柔淑女，隐藏着重金属摇滚之魂。" },
    { key: "nodoka", name: "真锅和",   short: "和",   color: "#14b8a6", hair: "#2b2540", ribbon: "#ef4444", bio: "学生会干部｜红框眼镜学霸，洞察全局秩序井然。" }
  ];

  // 12 GGD-Style Wardrobe Accent Colors (Matches video 07:00 Color Picker!)
  var SWATCH_COLORS = [
    { id: "gold",   hex: "#f59e0b", name: "蜂蜜金" },
    { id: "rose",   hex: "#f43f5e", name: "草莓红" },
    { id: "sky",    hex: "#38bdf8", name: "晴空蓝" },
    { id: "mint",   hex: "#22c55e", name: "薄荷绿" },
    { id: "violet", hex: "#a855f7", name: "紫罗兰" },
    { id: "orange", hex: "#fb923c", name: "橘子橙" },
    { id: "pink",   hex: "#ec4899", name: "樱花粉" },
    { id: "teal",   hex: "#14b8a6", name: "青柠青" },
    { id: "ivory",  hex: "#e2e8f0", name: "奶油白" },
    { id: "brown",  hex: "#92400e", name: "可可棕" },
    { id: "indigo", hex: "#4f46e5", name: "星空靛" },
    { id: "slate",  hex: "#334155", name: "午夜灰" }
  ];

  // ── Authentic PSP Ho-kago Live!! 3D Characters only (Zero desktop pets!) ──
  function ensureAllChibiSprites() {
    // No-op: All 8 K-ON! characters are baked from authentic PSP 3D models in psp_models.js via HTT_PSP_BAKER!
  }

  // ── Complete 23 Official Goose Goose Duck Roles (1:1 Aligned with Video & Official Docs) ──
  var ROLES = {
    // ── GOOSE FACTION (11 Roles) ──
    goose: {
      id: "goose", name: "鹅", faction: "goose", color: "#38bdf8", badge: "🦢",
      desc: "完成任务，保住性命，把鸭子投票出去。",
      canKill: false, canVent: false, fakeTasks: false, defaultOn: true
    },
    sheriff: {
      id: "sheriff", name: "警长", faction: "goose", color: "#38bdf8", badge: "⭐",
      desc: "你能够杀死任何玩家，但错杀鹅的后果是致命的（会同归于尽）。",
      canKill: true, killCd: 20, canVent: false, fakeTasks: false, defaultOn: true
    },
    vigilante: {
      id: "vigilante", name: "正义使者", faction: "goose", color: "#38bdf8", badge: "⚖️",
      desc: "每场游戏你可以无惩罚击杀一只鸟，责任重大哦。",
      canKill: true, killCd: 20, maxKills: 1, canVent: false, fakeTasks: false, defaultOn: true
    },
    canadian: {
      id: "canadian", name: "加拿大鹅", faction: "goose", color: "#38bdf8", badge: "🍁",
      desc: "你的尸体将在你被杀死或被吞掉时自动由对方发起报告。",
      canKill: false, canVent: false, fakeTasks: false, defaultOn: true
    },
    celebrity: {
      id: "celebrity", name: "网红", faction: "goose", color: "#38bdf8", badge: "🌟",
      desc: "所有的鹅在你被杀的时候将会得到警报提示。",
      canKill: false, canVent: false, fakeTasks: false, defaultOn: true
    },
    detective: {
      id: "detective", name: "侦探", faction: "goose", color: "#38bdf8", badge: "🔍",
      desc: "你可以调查玩家来查看他们是否已经在本回合杀过人。",
      canKill: false, skillName: "查验", skillCd: 18, canVent: false, fakeTasks: false, defaultOn: true
    },
    birdwatcher: {
      id: "birdwatcher", name: "观鸟者", faction: "goose", color: "#38bdf8", badge: "🔭",
      desc: "你可以看穿墙壁远视，但是视野范围将被收窄成锥形。",
      canKill: false, skillName: "远视", skillCd: 6, canVent: false, fakeTasks: false, defaultOn: true
    },
    medium: {
      id: "medium", name: "通灵者", faction: "goose", color: "#38bdf8", badge: "👻",
      desc: "你可以随时感知当前宅邸内幽灵（已阵亡玩家）的数量。",
      canKill: false, skillName: "通灵", skillCd: 14, canVent: false, fakeTasks: false, defaultOn: true
    },
    engineer: {
      id: "engineer", name: "工程师", faction: "goose", color: "#38bdf8", badge: "🔧",
      desc: "小地图可以暂时估算出启动破坏活动的鸭子来自哪里，你也可以钻入盔甲/暗柜隐藏。",
      canKill: false, canVent: true, fakeTasks: false, defaultOn: true
    },
    gravy: {
      id: "gravy", name: "肉汁", faction: "goose", color: "#38bdf8", badge: "💰",
      desc: "通过完成任务来增加你的赏金，生存到最后才能得到赏金。杀手只能在和你单独相处的时候杀死你。",
      canKill: false, canVent: false, fakeTasks: false, defaultOn: true
    },
    astral: {
      id: "astral", name: "星界行者", faction: "goose", color: "#38bdf8", badge: "✨",
      desc: "你可以灵魂出窍并穿越墙壁侦查全图，但本体在原地仍可能被袭击。",
      canKill: false, skillName: "出窍", skillCd: 22, canVent: false, fakeTasks: false, defaultOn: true
    },

    // ── DUCK FACTION (7 Roles) ──
    duck: {
      id: "duck", name: "鸭子", faction: "duck", color: "#ef4444", badge: "🦆",
      desc: "隐藏身份、干掉鹅或制造致命破坏来获胜。你的任务是假的。",
      canKill: true, killCd: 20, canVent: true, canSabotage: true, fakeTasks: true, defaultOn: true
    },
    professional: {
      id: "professional", name: "专业杀手", faction: "duck", color: "#ef4444", badge: "🕶️",
      desc: "鹅看不到被你杀死的玩家，当它们靠近尸体时会自动报告。专业杀手无法主动报告尸体。你的任务是假的。",
      canKill: true, killCd: 20, canVent: true, canSabotage: true, fakeTasks: true, defaultOn: true
    },
    assassin: {
      id: "assassin", name: "刺客", faction: "duck", color: "#ef4444", badge: "🎯",
      desc: "在会议期间，你可以对一个玩家的角色进行猜测，猜对将杀掉该玩家，猜错会杀死自己。每场游戏仅能发动两次。你的任务是假的。",
      canKill: true, killCd: 21, canVent: true, canSabotage: true, fakeTasks: true, defaultOn: true
    },
    morphling: {
      id: "morphling", name: "变形者", faction: "duck", color: "#ef4444", badge: "🎭",
      desc: "你可以采样其他玩家并变身为对方的外观与名字。你的任务是假的。",
      canKill: true, killCd: 20, skillName: "变形", skillCd: 18, canVent: true, canSabotage: true, fakeTasks: true, defaultOn: true
    },
    invisible: {
      id: "invisible", name: "隐形者", faction: "duck", color: "#ef4444", badge: "🌫️",
      desc: "你可以隐形潜行 8 秒悄悄接近目标。你的任务是假的。",
      canKill: true, killCd: 20, skillName: "隐形", skillCd: 22, canVent: true, canSabotage: true, fakeTasks: true, defaultOn: true
    },
    cannibal: {
      id: "cannibal", name: "食鸟鸭", faction: "duck", color: "#ef4444", badge: "🍗",
      desc: "每场游戏中，你可以吃下一具尸体以彻底销毁证据。你的任务是假的。",
      canKill: true, killCd: 20, skillName: "吃尸", skillCd: 10, maxEat: 1, canVent: true, canSabotage: true, fakeTasks: true, defaultOn: true
    },
    demolitionist: {
      id: "demolitionist", name: "爆炸王", faction: "duck", color: "#ef4444", badge: "💣",
      desc: "你可以在其他玩家身上放置定时炸弹（倒计时 12 秒，携带者可靠近他人传递）。你的任务是假的。",
      canKill: false, skillName: "放弹", skillCd: 22, canVent: true, canSabotage: true, fakeTasks: true, defaultOn: true
    },

    // ── NEUTRAL FACTION (5 Roles) ──
    dodo: {
      id: "dodo", name: "呆呆鸟", faction: "neutral", color: "#facc15", badge: "🤡",
      desc: "在会议中被大家投票放逐即可立即获胜！你的任务是假的。",
      canKill: false, canVent: false, fakeTasks: true, defaultOn: true
    },
    vulture: {
      id: "vulture", name: "秃鹫", faction: "neutral", color: "#facc15", badge: "🦅",
      desc: "通过吃掉 2 具尸体来获胜（会出现指向尸体的蓝色箭头）。你的任务是假的。",
      canKill: false, skillName: "吃尸", skillCd: 5, canVent: false, fakeTasks: true, defaultOn: true
    },
    falcon: {
      id: "falcon", name: "猎鹰", faction: "neutral", color: "#facc15", badge: "🦅",
      desc: "生存到最后获胜。在你活着的情况下，鹅只能通过完成任务获胜，而鸭子只能通过破坏获胜。自动跳过投票。你的任务是假的。",
      canKill: true, killCd: 20, canVent: false, fakeTasks: true, defaultOn: true
    },
    pelican: {
      id: "pelican", name: "鹈鹕", faction: "neutral", color: "#facc15", badge: "🐦",
      desc: "作为最后一名幸存者获胜。你可以将其他玩家整个吞下，他们不会立即死亡直到召开会议为止。你的任务是假的。",
      canKill: false, skillName: "吞噬", skillCd: 20, canVent: false, fakeTasks: true, defaultOn: true
    },
    pigeon: {
      id: "pigeon", name: "鸽子", faction: "neutral", color: "#facc15", badge: "🕊️",
      desc: "在同一回合中感染每一位存活玩家以获得胜利。你的任务是假的。",
      canKill: false, skillName: "感染", skillCd: 6, canVent: false, fakeTasks: true, defaultOn: true
    }
  };

  var SABOTAGE_INFO = [
    { id: "lights", icon: "💡", name: "灯光", desc: "这种破坏会限制所有非鸭子阵营玩家的视野，直到在【书房配电箱】被修复为止。" },
    { id: "fire",   icon: "🔥", name: "火灾", desc: "如果未在 45 秒内于【酒吧】和【茶室】灭火，将导致鸭子直接胜利！火灾期间无法召开紧急会议，但仍可报告尸体。" },
    { id: "doors",  icon: "🚪", name: "门禁", desc: "这种破坏会在 12 秒内关闭宅邸中的所有房门，同时阻断通行与视线。" }
  ];

  var MECHANICS_INFO = [
    { id: "hide",   icon: "🛡️", name: "躲藏处（盔甲骑士 / 暗柜）", desc: "宅邸中有各种盔甲骑士与衣帽暗柜，鸭子与工程师可以钻入隐藏，在别人不注意的情况下观察路过玩家。" },
    { id: "mirror", icon: "🪞", name: "穿行镜与秘密通道", desc: "舞台碎裂的穿行镜与观象台、阁楼暗门相连，鸭子与工程师可快速跨区穿梭转移作案现场。" },
    { id: "vision", icon: "🔦", name: "实时墙壁光线阴影", desc: "墙壁与关闭的房门会实时投出黑色视野阴影，看不见墙后房间内容；死亡变为幽灵后视野全开且可穿墙漂浮！" }
  ];

  // ── Interactive Touch Mini-Games Renderer (Canvas + Unified Pointer/Touch!) ──
  var activeMiniGame = null;

  function stopActiveMiniGame() {
    if (activeMiniGame && activeMiniGame.cleanup) activeMiniGame.cleanup();
    activeMiniGame = null;
  }

  function launchMiniGame(containerEl, taskObj, onComplete, onCancel) {
    stopActiveMiniGame();
    containerEl.innerHTML = "";
    var wrap = document.createElement("div");
    wrap.style.cssText = "position:relative;width:100%;display:flex;flex-direction:column;align-items:center;";

    var hint = document.createElement("div");
    hint.style.cssText = "font-size:12px;font-weight:900;color:#fef08a;margin-bottom:6px;text-align:center;";
    wrap.appendChild(hint);

    var canvas = document.createElement("canvas");
    var W = 440, H = 248;
    canvas.width = W; canvas.height = H;
    canvas.style.cssText = "width:100%;max-width:440px;height:auto;border-radius:12px;border:3px solid #1e1510;background:#1d7a42;touch-action:none;cursor:pointer;display:block;";
    wrap.appendChild(canvas);
    containerEl.appendChild(wrap);

    var ctx = canvas.getContext("2d");
    var done = false;
    var rafId = 0;
    var finishTimer = null;

    function finishGame() {
      if (done) return;
      done = true;
      hint.textContent = "✅ 完成！" + taskObj.title;
      hint.style.color = "#4ade80";
      finishTimer = setTimeout(function () {
        finishTimer = null;
        stopActiveMiniGame();
        if (onComplete) onComplete(taskObj);
      }, 420);
    }

    function getPt(e) {
      var rect = canvas.getBoundingClientRect();
      var cx = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
      var cy = (e.touches && e.touches[0]) ? e.touches[0].clientY : e.clientY;
      return {
        x: (cx - rect.left) * (W / rect.width),
        y: (cy - rect.top) * (H / rect.height)
      };
    }

    var gType = taskObj.game || "polish_billiards";
    var drag = false;
    var ptr = { x: 88, y: 175 };

    // Per-game state
    var state = {};
    if (gType === "polish_billiards") {
      hint.textContent = "🎱 拖动蓝色擦布，把 6 颗台球表面的污渍全部擦亮！";
      state.cloth = { x: 88, y: 184 };
      state.balls = [
        { x: 195, y: 66,  c: "#dc2626", dirt: 1.0 },
        { x: 256, y: 66,  c: "#facc15", dirt: 1.0 },
        { x: 317, y: 66,  c: "#1f2937", dirt: 1.0 },
        { x: 225, y: 120, c: "#f1f5f9", dirt: 1.0 },
        { x: 286, y: 120, c: "#16a34a", dirt: 1.0 },
        { x: 256, y: 174, c: "#ea580c", dirt: 1.0 }
      ];
    } else if (gType === "trim_shrub") {
      hint.textContent = "✂️ 拖动银色剪刀划过 6 根杂乱树枝，修剪玫瑰灌木！";
      state.scissors = { x: 345, y: 185, snip: 0 };
      state.twigs = [
        { x: 148, y: 82,  a: -2.4, cut: false },
        { x: 205, y: 46,  a: -1.7, cut: false },
        { x: 274, y: 54,  a: -0.9, cut: false },
        { x: 312, y: 108, a: -0.2, cut: false },
        { x: 298, y: 162, a: 0.4,  cut: false },
        { x: 136, y: 146, a: 2.7,  cut: false }
      ];
    } else if (gType === "light_candles") {
      hint.textContent = "🕯️ 拖动燃烧的白蜡烛，依次点燃三头金烛台的 3 根烛芯！";
      state.match = { x: 365, y: 155 };
      state.wicks = [
        { x: 132, y: 92, lit: false },
        { x: 220, y: 74, lit: false },
        { x: 308, y: 92, lit: false }
      ];
    } else if (gType === "align_planets") {
      hint.textContent = "🪐 拖动或点击 3 颗行星，将它们全部对齐到正上方金色子午线！";
      state.rings = [
        { r: 42, a: 1.8, c: "#38bdf8", ok: false },
        { r: 72, a: 3.4, c: "#f97316", ok: false },
        { r: 102, a: 0.9, c: "#a855f7", ok: false }
      ];
      state.grabRing = -1;
    } else if (gType === "clean_fossil") {
      hint.textContent = "🦖 拖动羽毛掸子，擦净恐龙化石头骨上的 5 块灰尘！";
      state.brush = { x: 76, y: 188 };
      state.spots = [
        { x: 175, y: 88, dirt: 1 }, { x: 240, y: 78, dirt: 1 },
        { x: 295, y: 105, dirt: 1 }, { x: 215, y: 148, dirt: 1 },
        { x: 280, y: 156, dirt: 1 }
      ];
    } else if (gType === "unclog_fountain") {
      hint.textContent = "⛲ 点击或拖走堵塞蓝色喷泉格栅的 5 片枯叶杂物！";
      state.leaves = [
        { x: 165, y: 92,  r: 0.4, gone: false },
        { x: 245, y: 82,  r: -0.6, gone: false },
        { x: 215, y: 136, r: 1.1, gone: false },
        { x: 282, y: 148, r: -0.3, gone: false },
        { x: 158, y: 162, r: 0.8, gone: false }
      ];
    } else if (gType === "serve_tea") {
      hint.textContent = "🍰 拖动 4 份放课后红茶点心到对应的金色茶垫上！";
      state.items = [
        { x: 75,  y: 72,  tx: 265, ty: 78,  icon: "🍰", placed: false },
        { x: 75,  y: 134, tx: 360, ty: 78,  icon: "☕", placed: false },
        { x: 75,  y: 196, tx: 265, ty: 174, icon: "🧁", placed: false },
        { x: 145, y: 196, tx: 360, ty: 174, icon: "🍵", placed: false }
      ];
      state.grabIdx = -1;
    } else {
      hint.textContent = "📄 依次点击或将 6 张乱飞的书房文件收入中央皮夹！";
      state.papers = [];
      for (var pi = 0; pi < 6; pi++) {
        state.papers.push({
          x: 68 + (pi % 3) * 145 + (Math.random() - 0.5) * 30,
          y: 52 + Math.floor(pi / 3) * 135 + (Math.random() - 0.5) * 20,
          vx: (Math.random() - 0.5) * 0.9,
          vy: (Math.random() - 0.5) * 0.7,
          rot: (Math.random() - 0.5) * 0.8,
          saved: false
        });
      }
    }

    function handleDown(e) {
      e.preventDefault();
      var p = getPt(e);
      drag = true; ptr = p;
      if (gType === "unclog_fountain") {
        for (var i = 0; i < state.leaves.length; i++) {
          var lf = state.leaves[i];
          if (!lf.gone && Math.hypot(p.x - lf.x, p.y - lf.y) < 34) {
            lf.gone = true;
            if (state.leaves.every(function (x) { return x.gone; })) finishGame();
          }
        }
      } else if (gType === "serve_tea") {
        state.grabIdx = -1;
        for (var k = 0; k < state.items.length; k++) {
          var it = state.items[k];
          if (!it.placed && Math.hypot(p.x - it.x, p.y - it.y) < 34) { state.grabIdx = k; break; }
        }
      } else if (gType === "align_planets") {
        var cx = W * 0.5, cy = H * 0.5 + 8;
        var d = Math.hypot(p.x - cx, p.y - cy);
        var best = -1, bestDiff = 24;
        for (var r = 0; r < state.rings.length; r++) {
          if (state.rings[r].ok) continue;
          var diff = Math.abs(d - state.rings[r].r);
          if (diff < bestDiff) { bestDiff = diff; best = r; }
        }
        state.grabRing = best;
        if (best >= 0) updatePlanetAngle(p);
      } else if (state.papers) {
        for (var j = 0; j < state.papers.length; j++) {
          var pp = state.papers[j];
          if (!pp.saved && Math.hypot(p.x - pp.x, p.y - pp.y) < 38) {
            pp.saved = true;
            if (state.papers.every(function (x) { return x.saved; })) finishGame();
          }
        }
      } else {
        handleMove(e);
      }
    }

    function updatePlanetAngle(p) {
      if (state.grabRing < 0) return;
      var rg = state.rings[state.grabRing];
      var ang = Math.atan2(p.y - (H * 0.5 + 8), p.x - W * 0.5);
      rg.a = ang;
      var delta = Math.abs(Math.atan2(Math.sin(ang + Math.PI * 0.5), Math.cos(ang + Math.PI * 0.5)));
      if (delta < 0.24) {
        rg.a = -Math.PI * 0.5;
        rg.ok = true;
        state.grabRing = -1;
        if (state.rings.every(function (x) { return x.ok; })) finishGame();
      }
    }

    function handleMove(e) {
      if (!drag || done) return;
      e.preventDefault();
      var p = getPt(e);
      var prev = ptr;
      ptr = p;
      var moveDist = Math.hypot(p.x - prev.x, p.y - prev.y);
      if (gType === "polish_billiards") {
        state.cloth.x = p.x; state.cloth.y = p.y;
        var allClean = true;
        for (var i = 0; i < state.balls.length; i++) {
          var b = state.balls[i];
          if (b.dirt > 0 && Math.hypot(p.x - b.x, p.y - b.y) < 42) {
            b.dirt = Math.max(0, b.dirt - Math.max(0.06, moveDist * 0.016));
          }
          if (b.dirt > 0.05) allClean = false;
        }
        if (allClean) finishGame();
      } else if (gType === "trim_shrub") {
        state.scissors.x = p.x; state.scissors.y = p.y;
        for (var j = 0; j < state.twigs.length; j++) {
          var tw = state.twigs[j];
          if (!tw.cut && Math.hypot(p.x - tw.x, p.y - tw.y) < 34) {
            tw.cut = true;
            state.scissors.snip = 1.0;
            if (state.twigs.every(function (x) { return x.cut; })) finishGame();
          }
        }
      } else if (gType === "light_candles") {
        state.match.x = p.x; state.match.y = p.y;
        var tipX = p.x - 14, tipY = p.y - 34;
        for (var k = 0; k < state.wicks.length; k++) {
          var wk = state.wicks[k];
          if (!wk.lit && Math.hypot(tipX - wk.x, tipY - wk.y) < 30) {
            wk.lit = true;
            if (state.wicks.every(function (x) { return x.lit; })) finishGame();
          }
        }
      } else if (gType === "clean_fossil") {
        state.brush.x = p.x; state.brush.y = p.y;
        var allC = true;
        for (var s = 0; s < state.spots.length; s++) {
          var sp = state.spots[s];
          if (sp.dirt > 0 && Math.hypot(p.x - sp.x, p.y - sp.y) < 42) {
            sp.dirt = Math.max(0, sp.dirt - Math.max(0.07, moveDist * 0.018));
          }
          if (sp.dirt > 0.05) allC = false;
        }
        if (allC) finishGame();
      } else if (gType === "align_planets") {
        updatePlanetAngle(p);
      } else if (gType === "serve_tea" && state.grabIdx >= 0) {
        var it = state.items[state.grabIdx];
        it.x = p.x; it.y = p.y;
        if (Math.hypot(it.x - it.tx, it.y - it.ty) < 36) {
          it.x = it.tx; it.y = it.ty; it.placed = true; state.grabIdx = -1;
          if (state.items.every(function (x) { return x.placed; })) finishGame();
        }
      } else if (gType === "unclog_fountain") {
        for (var u = 0; u < state.leaves.length; u++) {
          var lf = state.leaves[u];
          if (!lf.gone && Math.hypot(p.x - lf.x, p.y - lf.y) < 30) {
            lf.gone = true;
            if (state.leaves.every(function (x) { return x.gone; })) finishGame();
          }
        }
      } else if (state.papers) {
        for (var jp = 0; jp < state.papers.length; jp++) {
          var pp2 = state.papers[jp];
          if (!pp2.saved && Math.hypot(p.x - pp2.x, p.y - pp2.y) < 36) {
            pp2.saved = true;
            if (state.papers.every(function (x) { return x.saved; })) finishGame();
          }
        }
      }
    }

    function handleUp() { drag = false; state.grabRing = -1; state.grabIdx = -1; }

    canvas.addEventListener("pointerdown", handleDown);
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);

    function drawLoop(ts) {
      var t = ts * 0.001;
      ctx.clearRect(0, 0, W, H);

      if (gType === "polish_billiards") {
        // 1:1 GGD Billiard Polishing (video 07:50!)
        ctx.fillStyle = "#2b9348"; ctx.fillRect(0, 0, W, H);
        ctx.strokeStyle = "#165c29"; ctx.lineWidth = 10; ctx.strokeRect(5, 5, W - 10, H - 10);
        for (var i = 0; i < state.balls.length; i++) {
          var b = state.balls[i];
          ctx.fillStyle = b.c;
          ctx.beginPath(); ctx.arc(b.x, b.y, 29, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#111"; ctx.lineWidth = 3; ctx.stroke();
          // Shine
          ctx.fillStyle = "rgba(255,255,255,0.45)";
          ctx.beginPath(); ctx.ellipse(b.x - 10, b.y - 11, 8, 5, -0.5, 0, Math.PI * 2); ctx.fill();
          if (b.dirt > 0.05) {
            ctx.fillStyle = "rgba(22, 18, 12, " + (b.dirt * 0.72).toFixed(2) + ")";
            ctx.beginPath(); ctx.arc(b.x + 6, b.y + 4, 15 * b.dirt + 4, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(b.x - 8, b.y + 10, 9 * b.dirt + 2, 0, Math.PI * 2); ctx.fill();
          } else {
            ctx.fillStyle = "#fef08a";
            ctx.font = "900 18px sans-serif"; ctx.textAlign = "center";
            ctx.fillText("✨", b.x + 18, b.y - 14);
          }
        }
        // Blue wiping cloth
        ctx.save();
        ctx.translate(state.cloth.x, state.cloth.y);
        ctx.rotate(-0.14);
        ctx.fillStyle = "#4f7ec9";
        ctx.beginPath(); ctx.roundRect(-34, -34, 68, 68, 10); ctx.fill();
        ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 3; ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 2;
        ctx.strokeRect(-26, -26, 52, 52);
        ctx.restore();
      } else if (gType === "trim_shrub") {
        // 1:1 GGD Trim Rose Bush (video 08:05!)
        ctx.fillStyle = "#6c4a3c"; ctx.fillRect(0, 0, W, H);
        // White ceramic pot
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath(); ctx.roundRect(140, 198, 160, 56, 12); ctx.fill();
        ctx.strokeStyle = "#1a1412"; ctx.lineWidth = 3.5; ctx.stroke();
        // Bush dome
        ctx.fillStyle = "#5c8c2e";
        ctx.beginPath(); ctx.arc(220, 138, 86, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        // Purple roses
        var roses = [[175, 162], [202, 86], [264, 152], [250, 110]];
        for (var ri = 0; ri < roses.length; ri++) {
          ctx.fillStyle = "#a855f7";
          ctx.beginPath(); ctx.arc(roses[ri][0], roses[ri][1], 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
          ctx.fillStyle = "#d8b4fe";
          ctx.beginPath(); ctx.arc(roses[ri][0] - 2, roses[ri][1] - 2, 6, 0, Math.PI * 2); ctx.fill();
        }
        // Unruly twigs
        for (var ti = 0; ti < state.twigs.length; ti++) {
          var tw = state.twigs[ti];
          if (tw.cut) continue;
          ctx.save();
          ctx.translate(tw.x, tw.y);
          ctx.rotate(tw.a);
          ctx.strokeStyle = "#3f6212"; ctx.lineWidth = 6;
          ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(18, 0); ctx.stroke();
          ctx.fillStyle = "#84cc16";
          ctx.beginPath(); ctx.ellipse(16, -6, 10, 5, -0.4, 0, Math.PI * 2); ctx.fill();
          ctx.beginPath(); ctx.ellipse(14, 7, 10, 5, 0.4, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
        // Silver Scissors
        if (state.scissors.snip > 0) state.scissors.snip = Math.max(0, state.scissors.snip - 0.12);
        var spread = 0.28 * (1 - state.scissors.snip);
        ctx.save();
        ctx.translate(state.scissors.x, state.scissors.y);
        ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-28 * Math.cos(spread), -28 * Math.sin(spread) - 20); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(28 * Math.cos(spread), -28 * Math.sin(spread) - 20); ctx.stroke();
        ctx.strokeStyle = "#94a3b8"; ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.arc(-10, 14, 9, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(10, 14, 9, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      } else if (gType === "light_candles") {
        // 1:1 GGD Golden 3-Branch Candelabra (video 08:22!)
        ctx.fillStyle = "#261a14"; ctx.fillRect(0, 0, W, H);
        // Golden stand
        ctx.strokeStyle = "#eab308"; ctx.lineWidth = 10;
        ctx.beginPath(); ctx.moveTo(220, 222); ctx.lineTo(220, 128); ctx.stroke();
        ctx.beginPath(); ctx.arc(220, 144, 88, 0, Math.PI); ctx.stroke();
        ctx.fillStyle = "#ca8a04";
        ctx.beginPath(); ctx.ellipse(220, 224, 52, 14, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#18100a"; ctx.lineWidth = 3; ctx.stroke();
        // 3 white wax candles
        for (var wi = 0; wi < state.wicks.length; wi++) {
          var wk = state.wicks[wi];
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(wk.x - 16, wk.y + 8, 32, 54);
          ctx.strokeStyle = "#1a1412"; ctx.lineWidth = 2.5; ctx.strokeRect(wk.x - 16, wk.y + 8, 32, 54);
          ctx.strokeStyle = "#111"; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(wk.x, wk.y + 8); ctx.lineTo(wk.x, wk.y - 2); ctx.stroke();
          if (wk.lit) {
            var fl = 1 + Math.sin(t * 14 + wi) * 0.14;
            ctx.fillStyle = "rgba(251,191,36,0.32)";
            ctx.beginPath(); ctx.arc(wk.x, wk.y - 14, 28 * fl, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#f97316";
            ctx.beginPath(); ctx.ellipse(wk.x, wk.y - 12, 9 * fl, 16 * fl, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#fef08a";
            ctx.beginPath(); ctx.ellipse(wk.x, wk.y - 9, 4.5, 9, 0, 0, Math.PI * 2); ctx.fill();
          }
        }
        // Draggable lit white candle
        ctx.save();
        ctx.translate(state.match.x, state.match.y);
        ctx.rotate(-0.35);
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(-10, -24, 20, 58);
        ctx.strokeStyle = "#1a1412"; ctx.lineWidth = 2.5; ctx.strokeRect(-10, -24, 20, 58);
        ctx.fillStyle = "#f97316";
        ctx.beginPath(); ctx.ellipse(0, -34, 8, 15, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#fef08a";
        ctx.beginPath(); ctx.ellipse(0, -31, 4, 8, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (gType === "align_planets") {
        ctx.fillStyle = "#111827"; ctx.fillRect(0, 0, W, H);
        var cx = W * 0.5, cy = H * 0.5 + 8;
        // Golden target meridian line
        ctx.strokeStyle = "rgba(250,204,21,0.55)"; ctx.lineWidth = 4; ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(cx, 12); ctx.lineTo(cx, cy); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "#facc15";
        ctx.beginPath(); ctx.arc(cx, cy, 18, 0, Math.PI * 2); ctx.fill();
        for (var r = 0; r < state.rings.length; r++) {
          var rg = state.rings[r];
          ctx.strokeStyle = rg.ok ? "#4ade80" : "#64748b"; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(cx, cy, rg.r, 0, Math.PI * 2); ctx.stroke();
          var px = cx + Math.cos(rg.a) * rg.r, py = cy + Math.sin(rg.a) * rg.r;
          ctx.fillStyle = rg.c;
          ctx.beginPath(); ctx.arc(px, py, 13, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = rg.ok ? "#fef08a" : "#ffffff"; ctx.lineWidth = 2.5; ctx.stroke();
        }
      } else if (gType === "clean_fossil") {
        ctx.fillStyle = "#3f3224"; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#ede4d3"; ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.ellipse(225, 118, 108, 66, 0.08, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#2b211a";
        ctx.beginPath(); ctx.ellipse(195, 104, 24, 18, 0, 0, Math.PI * 2); ctx.fill();
        for (var s = 0; s < state.spots.length; s++) {
          var sp = state.spots[s];
          if (sp.dirt > 0.05) {
            ctx.fillStyle = "rgba(92, 74, 52, " + (sp.dirt * 0.85).toFixed(2) + ")";
            ctx.beginPath(); ctx.arc(sp.x, sp.y, 24 * sp.dirt + 5, 0, Math.PI * 2); ctx.fill();
          }
        }
        // Feather duster
        ctx.fillStyle = "#f472b6";
        ctx.beginPath(); ctx.arc(state.brush.x, state.brush.y, 22, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#1a1410"; ctx.lineWidth = 3; ctx.stroke();
        ctx.strokeStyle = "#a16207"; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.moveTo(state.brush.x, state.brush.y + 18); ctx.lineTo(state.brush.x + 12, state.brush.y + 52); ctx.stroke();
      } else if (gType === "unclog_fountain") {
        ctx.fillStyle = "#1e3a8a"; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = "#60a5fa";
        ctx.beginPath(); ctx.arc(W * 0.5, H * 0.5, 96, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 6; ctx.stroke();
        // Grate bars
        for (var gx = 150; gx <= 290; gx += 28) {
          ctx.beginPath(); ctx.moveTo(gx, 45); ctx.lineTo(gx, 205); ctx.stroke();
        }
        for (var u = 0; u < state.leaves.length; u++) {
          var lf = state.leaves[u];
          if (lf.gone) continue;
          ctx.save(); ctx.translate(lf.x, lf.y); ctx.rotate(lf.r);
          ctx.fillStyle = "#b45309";
          ctx.beginPath(); ctx.ellipse(0, 0, 24, 13, 0, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = "#1a110a"; ctx.lineWidth = 2.5; ctx.stroke();
          ctx.restore();
        }
      } else if (gType === "serve_tea") {
        ctx.fillStyle = "#5e2a34"; ctx.fillRect(0, 0, W, H);
        // Silver tea tray on right
        ctx.fillStyle = "#e2e8f0";
        ctx.beginPath(); ctx.roundRect(212, 26, 204, 196, 18); ctx.fill();
        ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 3.5; ctx.stroke();
        for (var k = 0; k < state.items.length; k++) {
          var it = state.items[k];
          ctx.fillStyle = it.placed ? "rgba(74,222,128,0.28)" : "rgba(250,204,21,0.25)";
          ctx.beginPath(); ctx.arc(it.tx, it.ty, 30, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = it.placed ? "#22c55e" : "#ca8a04"; ctx.lineWidth = 2.5; ctx.stroke();
          ctx.font = "32px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(it.icon, it.x, it.y);
        }
      } else {
        ctx.fillStyle = "#6e1a28"; ctx.fillRect(0, 0, W, H);
        // Central leather folder
        ctx.fillStyle = "#5c3720";
        ctx.beginPath(); ctx.roundRect(172, 86, 96, 76, 8); ctx.fill();
        ctx.strokeStyle = "#facc15"; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.fillStyle = "#fef08a"; ctx.font = "900 12px sans-serif"; ctx.textAlign = "center";
        ctx.fillText("📁 书房卷宗", 220, 128);
        for (var pi = 0; pi < state.papers.length; pi++) {
          var pp = state.papers[pi];
          if (pp.saved) continue;
          pp.x += pp.vx; pp.y += pp.vy;
          if (pp.x < 35 || pp.x > W - 35) pp.vx *= -1;
          if (pp.y < 30 || pp.y > H - 30) pp.vy *= -1;
          ctx.save(); ctx.translate(pp.x, pp.y); ctx.rotate(pp.rot + Math.sin(t * 3 + pi) * 0.12);
          ctx.fillStyle = "#f8fafc";
          ctx.fillRect(-18, -22, 36, 44);
          ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 2; ctx.strokeRect(-18, -22, 36, 44);
          ctx.fillStyle = "#94a3b8";
          ctx.fillRect(-11, -12, 22, 3); ctx.fillRect(-11, -4, 18, 3); ctx.fillRect(-11, 4, 20, 3);
          ctx.restore();
        }
      }

      if (!done) rafId = requestAnimationFrame(drawLoop);
    }
    rafId = requestAnimationFrame(drawLoop);

    activeMiniGame = {
      cleanup: function () {
        if (finishTimer) { clearTimeout(finishTimer); finishTimer = null; }
        cancelAnimationFrame(rafId);
        canvas.removeEventListener("pointerdown", handleDown);
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
        window.removeEventListener("pointercancel", handleUp);
      }
    };
  }

  global.GGD_DATA = {
    CHARACTERS: CHARACTERS,
    SWATCH_COLORS: SWATCH_COLORS,
    ROLES: ROLES,
    SABOTAGE_INFO: SABOTAGE_INFO,
    MECHANICS_INFO: MECHANICS_INFO,
    ensureAllChibiSprites: ensureAllChibiSprites,
    launchMiniGame: launchMiniGame,
    stopActiveMiniGame: stopActiveMiniGame
  };
})(window);
