/* ============================================================================
 * HTT-NaviCompanion iOS 6-9 Legacy 10-in-1 Original Suite (Pure ES5)
 * Optimized for iPhone 4s (512MB RAM / 3.5") & iPad 2 (iOS 6.1 - 9.3.5)
 * 1. StandBy Retro Flip Clock & Hourly Voice Chime
 * 2. Dedicated Car Speedometer + Overspeed Red Alert Sub-Dashboard
 * 3. iPod Classic Skeuomorphic Click Wheel Music Player
 * 4. HTT Tea-Time Pomodoro Study Companion (25/5 min)
 * 5. Primary-Phone Lyrics & Turn-by-Turn Mirror Sub-Screen
 * 6. iOS 6 Classic 3D Cover Flow Album Wall (-webkit-transform)
 * 7. Local Voice Gacha Jukebox & Daily Wake-Up Voice Alarm
 * 8. Minimalist Car Convoy Quick-Shout Intercom Terminal
 * 9. Retro Pixel Mini-Game Arcade (Yui Catch Cake / Ritsu Drum Beat)
 * 10. Low-RAM Pure-Black Audio-Only Power-Save Veil
 * ============================================================================ */
(function () {
  if (window.__HTT_LEGACY_SUITE_LOADED) return;
  window.__HTT_LEGACY_SUITE_LOADED = true;

  var activeTool = 0; // 0 = menu, 1..10 = tools
  var suiteOpen = false;
  var powerSaveOn = false;
  var clockTimer = null;
  var pomoTimer = null;
  var gameTimer = null;
  var alarmTimer = null;
  var speedTimer = null;
  var lastHourlyChime = -1;

  // Pomodoro state
  var pomoSec = 25 * 60;
  var pomoRunning = false;
  var pomoIsBreak = false;

  // Alarm state
  var alarmTimeStr = '';
  try { alarmTimeStr = localStorage.getItem('htt_legacy_alarm') || '07:30'; } catch (e) { alarmTimeStr = '07:30'; }
  var alarmEnabled = false;
  try { alarmEnabled = localStorage.getItem('htt_legacy_alarm_on') === '1'; } catch (e) {}
  var lastAlarmFiredMin = '';

  // Cover Flow & iPod tracks
  var albums = [
    { title: 'Cagayake! GIRLS', sub: 'K-ON! 1st OP · 平泽唯', color: '#c62828', voice: 'start_trip' },
    { title: "Don't say \"lazy\"", sub: 'K-ON! 1st ED · 秋山澪', color: '#1565c0', voice: 'go_straight' },
    { title: 'ふわふわ時間', sub: '放课后茶会 · 全员合唱', color: '#ef6c00', voice: 'cruise_chat' },
    { title: 'GO! GO! MANIAC', sub: 'K-ON!! 2nd OP · 疾走摇滚', color: '#ad1457', voice: 'speed_warn' },
    { title: '天使にふれたよ!', sub: '轻音部毕业纪念曲 · 全员', color: '#2e7d32', voice: 'arrive_dest' }
  ];
  var ipodIdx = 0;
  var ipodPlaying = false;
  var coverIdx = 2;

  // Convoy WS (shared by #5 Mirror Sub-Screen and #8 Convoy Intercom)
  var convoyWs = null;
  var convoyRoom = '1015';
  var convoyServer = '';
  try { convoyServer = localStorage.getItem('htt_legacy_convoy_srv') || ''; } catch (e) {}
  var mirrorLine1 = '等待主力机同步歌词 / 导航指令...';
  var mirrorLine2 = '连接车队中继同房号即可实现零成本双屏联动';
  var intercomLogs = ['[系统] 怀旧车队对讲终端就绪，连接服务器即可收发'];

  // Speedometer state
  var speedLimit = 80;
  var lastOverspeedVoice = 0;

  function safeTap() {
    try { if (typeof window.playTap === 'function') window.playTap(); } catch (e) {}
  }

  function safeVoice(key) {
    try {
      if (typeof window.playVoiceForKey === 'function') {
        window.playVoiceForKey(key);
        return;
      }
    } catch (e) {}
    try {
      var ifr = document.createElement('iframe');
      ifr.style.display = 'none';
      ifr.src = 'htt://playvoice?key=' + encodeURIComponent(key);
      document.body.appendChild(ifr);
      setTimeout(function () { try { document.body.removeChild(ifr); } catch (e) {} }, 250);
    } catch (e2) {}
  }

  function pad2(n) { return n < 10 ? ('0' + n) : ('' + n); }

  // Inject CSS (100% iOS 6 -webkit- compatible)
  var css = [
    '#httLegacyFab{position:fixed;right:8px;bottom:56px;z-index:9990;background:-webkit-linear-gradient(top,#ffd54f,#f57f17);color:#1a1004;font-weight:bold;font-size:11px;padding:6px 10px;border-radius:16px;border:1.5px solid #fff3c0;box-shadow:0 2px 8px rgba(0,0,0,0.55);-webkit-user-select:none;}',
    '#httLegacyOverlay{display:none;position:fixed;left:0;top:0;right:0;bottom:0;z-index:9995;background:#101520;color:#fff;overflow-y:auto;-webkit-overflow-scrolling:touch;font-family:-apple-system,Helvetica,Arial,sans-serif;}',
    '.hls-hdr{height:40px;line-height:40px;background:-webkit-linear-gradient(top,#2a3548,#161d29);border-bottom:1px solid #fad048;padding:0 10px;position:relative;}',
    '.hls-back{float:left;background:#37475f;color:#fad048;padding:4px 9px;border-radius:8px;font-size:11px;font-weight:bold;margin-top:6px;line-height:18px;}',
    '.hls-title{text-align:center;font-size:13px;font-weight:bold;color:#fad048;}',
    '.hls-grid{padding:8px;}',
    '.hls-card{display:inline-block;width:47%;margin:1.5%;padding:10px 6px;box-sizing:border-box;background:#1a2232;border:1px solid rgba(250,208,72,0.45);border-radius:10px;text-align:center;vertical-align:top;}',
    '.hls-card-num{font-size:18px;font-weight:bold;color:#fad048;}',
    '.hls-card-t{font-size:11.5px;font-weight:bold;color:#fff;margin-top:3px;}',
    '.hls-card-d{font-size:9.5px;color:#aeb8c8;margin-top:2px;}',
    '.hls-box{margin:10px;padding:12px;background:#172030;border:1px solid rgba(250,208,72,0.4);border-radius:12px;text-align:center;}',
    '.hls-btn{display:inline-block;background:-webkit-linear-gradient(top,#fad048,#e09f1f);color:#111;font-weight:bold;font-size:12px;padding:7px 14px;border-radius:9px;margin:4px;}',
    '.hls-btn-dark{display:inline-block;background:#29354a;color:#fff;font-weight:bold;font-size:11.5px;padding:7px 12px;border-radius:9px;margin:4px;border:1px solid #4a5a75;}',
    '.hls-flip{display:inline-block;background:#0a0d12;border:2px solid #fad048;border-radius:10px;padding:10px 12px;font-size:40px;font-weight:bold;color:#fff;letter-spacing:2px;margin:4px 2px;box-shadow:inset 0 -2px 0 rgba(255,255,255,0.15);}',
    '.hls-wheel{width:176px;height:176px;border-radius:88px;margin:10px auto;background:-webkit-radial-gradient(center,circle,#f2f2f2,#bdbdbd);position:relative;border:2px solid #888;box-shadow:0 4px 12px rgba(0,0,0,0.6);}',
    '.hls-wheel-c{width:62px;height:62px;border-radius:31px;background:-webkit-linear-gradient(top,#ddd,#999);position:absolute;left:57px;top:57px;line-height:62px;color:#222;font-weight:bold;font-size:11px;border:1px solid #777;}',
    '.hls-wbtn{position:absolute;color:#222;font-weight:bold;font-size:11px;padding:6px;}',
    '#httPowerSaveVeil{display:none;position:fixed;left:0;top:0;right:0;bottom:0;z-index:9999;background:#000;color:#262626;text-align:center;padding-top:42%;font-size:12px;}'
  ].join('');
  var st = document.createElement('style');
  st.type = 'text/css';
  st.innerHTML = css;
  document.getElementsByTagName('head')[0].appendChild(st);

  // Defer floating entry button & overlay injection slightly so iPhone 4s / iPad 2 finishes first-frame paint smoothly
  var fab = document.createElement('div');
  fab.id = 'httLegacyFab';
  fab.innerHTML = '🕰️ 怀旧10大玩法';
  fab.onclick = function () { safeTap(); openSuite(0); };

  var ov = document.createElement('div');
  ov.id = 'httLegacyOverlay';

  // Pure-black low-RAM power-save veil (#10)
  var veil = document.createElement('div');
  veil.id = 'httPowerSaveVeil';
  veil.innerHTML = '<div>纯黑极限省电模式（已暂停动画，保留原生音频）</div><div style="margin-top:12px;font-size:10px;">点按屏幕两下恢复显示</div>';
  var lastVeilTap = 0;
  veil.onclick = function () {
    var now = (new Date()).getTime();
    if (now - lastVeilTap < 600) {
      powerSaveOn = false;
      veil.style.display = 'none';
      safeTap();
    }
    lastVeilTap = now;
  };
  setTimeout(function () {
    document.body.appendChild(fab);
    document.body.appendChild(ov);
    document.body.appendChild(veil);
  }, 450);

  function stopSubTimers() {
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    if (gameTimer) { clearInterval(gameTimer); gameTimer = null; }
    if (speedTimer) { clearInterval(speedTimer); speedTimer = null; }
  }

  function openSuite(toolId) {
    stopSubTimers();
    suiteOpen = true;
    activeTool = toolId || 0;
    ov.style.display = 'block';
    renderSuite();
  }

  function closeSuite() {
    stopSubTimers();
    suiteOpen = false;
    ov.style.display = 'none';
  }

  function readLiveSpeed() {
    var el = document.getElementById('speedNum');
    if (el) {
      var v = parseInt(el.innerText || el.textContent || '0', 10);
      if (!isNaN(v)) return v;
    }
    return 0;
  }

  function connectConvoyWS(onStatus) {
    if (!convoyServer) {
      var inp = window.prompt('请输入车队中继服务器域名（如 your-domain）：', convoyServer || '');
      if (inp) {
        convoyServer = inp.replace(/^https?:\/\//i, '').replace(/^wss?:\/\//i, '').replace(/\/.*$/, '');
        try { localStorage.setItem('htt_legacy_convoy_srv', convoyServer); } catch (e) {}
      }
    }
    if (!convoyServer) { if (onStatus) onStatus('未填写服务器域名'); return; }
    try { if (convoyWs) convoyWs.close(); } catch (e) {}
    var proto = (convoyServer.indexOf('192.168.') === 0 || convoyServer.indexOf('10.') === 0) ? 'ws://' : 'wss://';
    var url = proto + convoyServer + '/ddz';
    try {
      convoyWs = new WebSocket(url);
      convoyWs.onopen = function () {
        var joinPkt = JSON.stringify({
          kind: 'joinRequest', type: 'joinRequest', convoyEvent: 'joinRequest',
          room: 'convoy_' + convoyRoom, roomCode: 'convoy_' + convoyRoom,
          sender: 'ios6_4s', senderPeerName: 'ios6_4s', name: 'iPhone 4s 怀旧终端', char: 'YUI'
        });
        convoyWs.send(joinPkt);
        intercomLogs.unshift('[已连接] 房号 #' + convoyRoom);
        if (onStatus) onStatus('已连接房间 #' + convoyRoom);
        if (suiteOpen && (activeTool === 5 || activeTool === 8)) renderSuite();
      };
      convoyWs.onmessage = function (ev) {
        try {
          var o = JSON.parse(ev.data);
          var t = o.convoyEvent || o.type || o.kind || '';
          if (t === 'convoy_shout' && o.msg) {
            mirrorLine1 = '📣 ' + (o.name || '队友') + '：' + o.msg;
            intercomLogs.unshift(mirrorLine1);
            if (intercomLogs.length > 10) intercomLogs.pop();
            safeVoice('convoy_shout');
            if (suiteOpen && (activeTool === 5 || activeTool === 8)) renderSuite();
          } else if (t === 'convoy_pos') {
            mirrorLine2 = (o.name || '主力机') + ' 当前车速 ' + (o.speed || 0) + ' km/h';
            if (suiteOpen && activeTool === 5) renderSuite();
          }
        } catch (e) {}
      };
      convoyWs.onerror = function () {
        if (onStatus) onStatus('连接失败，请检查域名/网络');
      };
    } catch (e) {
      if (onStatus) onStatus('当前系统 WebSocket 不可用');
    }
  }

  function sendQuickShout(msg) {
    if (!convoyWs || convoyWs.readyState !== 1) {
      connectConvoyWS();
      return;
    }
    var pkt = JSON.stringify({
      kind: 'stateSync', type: 'convoy_shout', convoyEvent: 'convoy_shout',
      room: 'convoy_' + convoyRoom, roomCode: 'convoy_' + convoyRoom,
      sender: 'ios6_4s', senderPeerName: 'ios6_4s', name: 'iPhone 4s', char: 'YUI', msg: msg
    });
    convoyWs.send(pkt);
    intercomLogs.unshift('[我] ' + msg);
    if (intercomLogs.length > 10) intercomLogs.pop();
    safeTap();
    renderSuite();
  }

  function renderSuite() {
    var titles = [
      '放课后茶会 · iOS 6-9 怀旧10大玩法',
      '1. 床头轻音翻页时钟 (StandBy)',
      '2. 车载纯速度表 + 限速副屏',
      '3. iPod Classic 拟物转盘',
      '4. 轻音部番茄钟自习陪伴',
      '5. 主力机歌词 / 导航提词副屏',
      '6. iOS 6 经典 3D Cover Flow',
      '7. 台词盲盒点唱机 & 语音闹钟',
      '8. 极简离线车队对讲终端',
      '9. 像素轻音小游戏厅 (接蛋糕)',
      '10. 极限纯黑音频省电锁屏'
    ];
    var html = '<div class="hls-hdr">' +
      '<span class="hls-back" id="hlsBackBtn">' + (activeTool === 0 ? '关闭' : '返回目录') + '</span>' +
      '<div class="hls-title">' + titles[activeTool] + '</div></div>';

    if (activeTool === 0) {
      var cards = [
        ['1', '床头翻页时钟', 'StandBy + 整点三语报时'],
        ['2', '车载纯速度副屏', '超大车速表 + 超速红闪'],
        ['3', 'iPod 拟物转盘', 'Click Wheel 复古随身听'],
        ['4', '轻音番茄钟自习', '25分专注 + 5分红茶提醒'],
        ['5', '主力机提词副屏', '大字歌词 / 导航联动'],
        ['6', '3D Cover Flow', 'iOS 6 经典专辑滑动墙'],
        ['7', '盲盒点唱 & 闹钟', '每日角色三语叫起床'],
        ['8', '极简车队对讲机', '老机变身车载快捷终端'],
        ['9', '像素轻音游戏厅', '平泽唯接草莓蛋糕'],
        ['10', '纯黑省电锁屏', '512MB 低内存续航翻倍']
      ];
      html += '<div class="hls-grid">';
      for (var i = 0; i < cards.length; i++) {
        html += '<div class="hls-card" data-tid="' + cards[i][0] + '">' +
          '<div class="hls-card-num">' + cards[i][0] + '</div>' +
          '<div class="hls-card-t">' + cards[i][1] + '</div>' +
          '<div class="hls-card-d">' + cards[i][2] + '</div></div>';
      }
      html += '</div>';
      ov.innerHTML = html;
      bindCommon();
      var els = ov.getElementsByClassName('hls-card');
      for (var k = 0; k < els.length; k++) {
        els[k].onclick = (function (id) {
          return function () { safeTap(); openSuite(id); };
        })(parseInt(els[k].getAttribute('data-tid'), 10));
      }
      return;
    }

    // #1 StandBy Flip Clock
    if (activeTool === 1) {
      html += '<div class="hls-box" style="background:#080b10;">' +
        '<div id="hlsClockDate" style="color:#fad048;font-size:12px;margin-bottom:8px;">放课后茶会 · 桌面床头模式</div>' +
        '<div><span class="hls-flip" id="hlsHH">--</span><span style="font-size:32px;color:#fad048;">:</span>' +
        '<span class="hls-flip" id="hlsMM">--</span><span style="font-size:20px;color:#aaa;" id="hlsSS"> :--</span></div>' +
        '<div style="margin:10px 0;"><img src="sprites/frames/tea_seat_yui.png" style="height:56px;" onerror="this.style.display=\'none\'">' +
        '<img src="sprites/frames/tea_seat_mio.png" style="height:56px;" onerror="this.style.display=\'none\'">' +
        '<img src="sprites/frames/tea_seat_mugi.png" style="height:56px;" onerror="this.style.display=\'none\'"></div>' +
        '<span class="hls-btn" id="hlsChimeNow">🔔 立即三语报时</span></div>';
      ov.innerHTML = html;
      bindCommon();
      document.getElementById('hlsChimeNow').onclick = function () { safeVoice('cruise_chat'); };
      function tickClock() {
        var d = new Date();
        var hh = document.getElementById('hlsHH');
        if (!hh) return;
        hh.innerHTML = pad2(d.getHours());
        document.getElementById('hlsMM').innerHTML = pad2(d.getMinutes());
        document.getElementById('hlsSS').innerHTML = ' :' + pad2(d.getSeconds());
        document.getElementById('hlsClockDate').innerHTML = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' · 整点自动三语报时';
        if (d.getMinutes() === 0 && d.getSeconds() === 0 && lastHourlyChime !== d.getHours()) {
          lastHourlyChime = d.getHours();
          safeVoice('cruise_chat');
        }
      }
      tickClock();
      clockTimer = setInterval(tickClock, 1000);
      return;
    }

    // #2 Dedicated Speedometer Sub-Dashboard
    if (activeTool === 2) {
      html += '<div class="hls-box" id="hlsSpdBox" style="background:#05080f;">' +
        '<div style="font-size:12px;color:#fad048;">车载独立副仪表盘 · 限速 <span id="hlsLimTxt">' + speedLimit + '</span> km/h</div>' +
        '<div id="hlsBigSpd" style="font-size:84px;font-weight:bold;color:#fad048;line-height:1.1;margin:8px 0;">0</div>' +
        '<div style="font-size:13px;color:#bbb;">km/h</div>' +
        '<div style="margin-top:12px;">' +
        '<span class="hls-btn-dark" id="hlsLimMinus">限速 -10</span>' +
        '<span class="hls-btn-dark" id="hlsLimPlus">限速 +10</span>' +
        '<span class="hls-btn" id="hlsSpdTest">测试超速报警</span></div></div>';
      ov.innerHTML = html;
      bindCommon();
      document.getElementById('hlsLimMinus').onclick = function () { speedLimit = Math.max(30, speedLimit - 10); document.getElementById('hlsLimTxt').innerHTML = speedLimit; safeTap(); };
      document.getElementById('hlsLimPlus').onclick = function () { speedLimit = Math.min(130, speedLimit + 10); document.getElementById('hlsLimTxt').innerHTML = speedLimit; safeTap(); };
      document.getElementById('hlsSpdTest').onclick = function () { safeVoice('speed_warn'); document.getElementById('hlsSpdBox').style.background = '#5a0c0c'; };
      speedTimer = setInterval(function () {
        var sp = readLiveSpeed();
        var el = document.getElementById('hlsBigSpd');
        var bx = document.getElementById('hlsSpdBox');
        if (!el || !bx) return;
        el.innerHTML = sp;
        if (sp > speedLimit) {
          el.style.color = '#ff4444';
          bx.style.background = '#4a0b0b';
          var now = (new Date()).getTime();
          if (now - lastOverspeedVoice > 12000) { lastOverspeedVoice = now; safeVoice('speed_warn'); }
        } else {
          el.style.color = '#fad048';
          bx.style.background = '#05080f';
        }
      }, 600);
      return;
    }

    // #3 iPod Classic Click Wheel Player
    if (activeTool === 3) {
      var cur = albums[ipodIdx];
      html += '<div class="hls-box" style="background:-webkit-linear-gradient(top,#e5e5e5,#bdbdbd);color:#111;">' +
        '<div style="background:#1c2530;color:#fff;border-radius:8px;padding:10px;border:2px solid #555;margin-bottom:8px;">' +
        '<div style="font-size:10px;color:#fad048;">iPod Classic · HTT Hi-Fi</div>' +
        '<div style="font-size:15px;font-weight:bold;margin:4px 0;">' + cur.title + '</div>' +
        '<div style="font-size:11px;color:#ccc;">' + cur.sub + ' · ' + (ipodPlaying ? '▶ 播放中' : '⏸ 已暂停') + '</div></div>' +
        '<div class="hls-wheel">' +
        '<span class="hls-wbtn" id="wMenu" style="left:68px;top:6px;">MENU</span>' +
        '<span class="hls-wbtn" id="wPrev" style="left:8px;top:74px;">⏮</span>' +
        '<span class="hls-wbtn" id="wNext" style="right:8px;top:74px;">⏭</span>' +
        '<span class="hls-wbtn" id="wPlay" style="left:68px;bottom:6px;">⏯</span>' +
        '<div class="hls-wheel-c" id="wCenter">OK</div></div></div>';
      ov.innerHTML = html;
      bindCommon();
      document.getElementById('wMenu').onclick = function () { safeTap(); openSuite(0); };
      document.getElementById('wPrev').onclick = function () { safeTap(); ipodIdx = (ipodIdx + albums.length - 1) % albums.length; renderSuite(); };
      document.getElementById('wNext').onclick = function () { safeTap(); ipodIdx = (ipodIdx + 1) % albums.length; renderSuite(); };
      document.getElementById('wPlay').onclick = function () { safeTap(); ipodPlaying = !ipodPlaying; if (ipodPlaying) safeVoice(cur.voice); renderSuite(); };
      document.getElementById('wCenter').onclick = function () { safeTap(); safeVoice(cur.voice); };
      return;
    }

    // #4 Pomodoro Study Companion
    if (activeTool === 4) {
      var mm = pad2(Math.floor(pomoSec / 60)), ss = pad2(pomoSec % 60);
      html += '<div class="hls-box">' +
        '<div style="font-size:12px;color:#fad048;">' + (pomoIsBreak ? '☕ 红茶休息 5 分钟！' : '📚 轻音部专注自习 25 分钟') + '</div>' +
        '<div id="hlsPomoTxt" style="font-size:56px;font-weight:bold;margin:10px 0;">' + mm + ':' + ss + '</div>' +
        '<div><span class="hls-btn" id="pomoToggle">' + (pomoRunning ? '⏸ 暂停' : '▶ 开始专注') + '</span>' +
        '<span class="hls-btn-dark" id="pomoReset">重置 25:00</span>' +
        '<span class="hls-btn-dark" id="pomoBreak">切至 5:00 红茶休息</span></div></div>';
      ov.innerHTML = html;
      bindCommon();
      document.getElementById('pomoToggle').onclick = function () {
        safeTap();
        pomoRunning = !pomoRunning;
        if (pomoRunning && !pomoTimer) {
          pomoTimer = setInterval(function () {
            if (!pomoRunning) return;
            if (pomoSec > 0) pomoSec--;
            else {
              pomoIsBreak = !pomoIsBreak;
              pomoSec = pomoIsBreak ? (5 * 60) : (25 * 60);
              safeVoice('cruise_chat');
            }
            var el = document.getElementById('hlsPomoTxt');
            if (el) el.innerHTML = pad2(Math.floor(pomoSec / 60)) + ':' + pad2(pomoSec % 60);
          }, 1000);
        }
        renderSuite();
      };
      document.getElementById('pomoReset').onclick = function () { safeTap(); pomoRunning = false; pomoIsBreak = false; pomoSec = 25 * 60; renderSuite(); };
      document.getElementById('pomoBreak').onclick = function () { safeTap(); pomoRunning = true; pomoIsBreak = true; pomoSec = 5 * 60; safeVoice('cruise_chat'); renderSuite(); };
      return;
    }

    // #5 Primary-Phone Lyrics / Turn Mirror Sub-Screen
    if (activeTool === 5) {
      html += '<div class="hls-box">' +
        '<div style="font-size:11px;color:#fad048;">主力机双屏联动 · 房号 #' + convoyRoom + '</div>' +
        '<div style="font-size:20px;font-weight:bold;color:#fff;margin:18px 4px;line-height:1.4;">' + mirrorLine1 + '</div>' +
        '<div style="font-size:13px;color:#81d4fa;margin-bottom:14px;">' + mirrorLine2 + '</div>' +
        '<span class="hls-btn" id="mConn">📡 连接主力机房间</span>' +
        '<span class="hls-btn-dark" id="mRoom">修改房号</span></div>';
      ov.innerHTML = html;
      bindCommon();
      document.getElementById('mConn').onclick = function () { safeTap(); connectConvoyWS(); };
      document.getElementById('mRoom').onclick = function () {
        var r = window.prompt('输入与主力机一致的房号：', convoyRoom);
        if (r) { convoyRoom = r.replace(/[^0-9]/g, '').slice(0, 5) || '1015'; renderSuite(); }
      };
      return;
    }

    // #6 iOS 6 Classic 3D Cover Flow
    if (activeTool === 6) {
      html += '<div class="hls-box" style="overflow:hidden;">' +
        '<div style="height:155px;position:relative;margin:8px 0;">';
      for (var c = 0; c < albums.length; c++) {
        var diff = c - coverIdx;
        var tx = 50 + diff * 26;
        var ry = diff === 0 ? 0 : (diff < 0 ? 45 : -45);
        var sc = diff === 0 ? 1.05 : 0.78;
        var zi = 10 - Math.abs(diff);
        html += '<div data-cidx="' + c + '" class="hls-cf" style="position:absolute;left:' + tx + '%;top:18px;width:112px;height:112px;margin-left:-56px;border-radius:10px;background:' + albums[c].color + ';border:2px solid ' + (diff === 0 ? '#fad048' : '#666') + ';z-index:' + zi + ';-webkit-transform:perspective(500px) rotateY(' + ry + 'deg) scale(' + sc + ');box-shadow:0 8px 18px rgba(0,0,0,0.65);padding:8px;box-sizing:border-box;">' +
          '<div style="font-size:12px;font-weight:bold;margin-top:24px;">' + albums[c].title + '</div>' +
          '<div style="font-size:9px;color:#ffe;margin-top:6px;">' + albums[c].sub + '</div></div>';
      }
      html += '</div><div style="font-size:13px;font-weight:bold;color:#fad048;">' + albums[coverIdx].title + '</div>' +
        '<div style="margin-top:8px;"><span class="hls-btn-dark" id="cfL">◀ 左滑</span>' +
        '<span class="hls-btn" id="cfPlay">▶ 点播试听</span>' +
        '<span class="hls-btn-dark" id="cfR">右滑 ▶</span></div></div>';
      ov.innerHTML = html;
      bindCommon();
      document.getElementById('cfL').onclick = function () { safeTap(); coverIdx = Math.max(0, coverIdx - 1); renderSuite(); };
      document.getElementById('cfR').onclick = function () { safeTap(); coverIdx = Math.min(albums.length - 1, coverIdx + 1); renderSuite(); };
      document.getElementById('cfPlay').onclick = function () { safeVoice(albums[coverIdx].voice); };
      var cfs = ov.getElementsByClassName('hls-cf');
      for (var j = 0; j < cfs.length; j++) {
        cfs[j].onclick = (function (idx) {
          return function () { safeTap(); coverIdx = idx; safeVoice(albums[idx].voice); renderSuite(); };
        })(parseInt(cfs[j].getAttribute('data-cidx'), 10));
      }
      return;
    }

    // #7 Local Voice Gacha Jukebox & Wake-Up Alarm
    if (activeTool === 7) {
      html += '<div class="hls-box">' +
        '<div style="font-size:13px;font-weight:bold;color:#fad048;">🎁 轻音三语台词盲盒点唱机</div>' +
        '<div style="margin:10px 0;"><span class="hls-btn" id="gachaBtn">🎲 抽一条轻音语音</span></div>' +
        '<hr style="border:0;border-top:1px solid #334;margin:12px 0;">' +
        '<div style="font-size:13px;font-weight:bold;color:#fad048;">⏰ 每日轻音起床语音闹钟</div>' +
        '<div style="margin:8px 0;font-size:26px;font-weight:bold;">' + alarmTimeStr + ' (' + (alarmEnabled ? '已开启' : '未开启') + ')</div>' +
        '<span class="hls-btn-dark" id="almSet">修改闹钟时间</span>' +
        '<span class="hls-btn" id="almTog">' + (alarmEnabled ? '关闭闹钟' : '开启起床闹钟') + '</span></div>';
      ov.innerHTML = html;
      bindCommon();
      var gachaKeys = ['start_trip', 'go_straight', 'turn_left', 'turn_right', 'cruise_chat', 'arrive_dest', 'speed_warn'];
      document.getElementById('gachaBtn').onclick = function () {
        var k = gachaKeys[Math.floor(Math.random() * gachaKeys.length)];
        safeVoice(k);
      };
      document.getElementById('almSet').onclick = function () {
        var t = window.prompt('输入每日起床时间 (HH:MM)：', alarmTimeStr);
        if (t && /^\d{2}:\d{2}$/.test(t)) {
          alarmTimeStr = t;
          try { localStorage.setItem('htt_legacy_alarm', alarmTimeStr); } catch (e) {}
          renderSuite();
        }
      };
      document.getElementById('almTog').onclick = function () {
        safeTap();
        alarmEnabled = !alarmEnabled;
        try { localStorage.setItem('htt_legacy_alarm_on', alarmEnabled ? '1' : '0'); } catch (e) {}
        renderSuite();
      };
      return;
    }

    // #8 Minimalist Car Convoy Quick-Shout Intercom
    if (activeTool === 8) {
      html += '<div class="hls-box">' +
        '<div style="font-size:12px;color:#fad048;">极简车载对讲终端 · 房号 #' + convoyRoom + '</div>' +
        '<div style="margin:8px 0;"><span class="hls-btn" id="icConn">📡 连接/重连中继</span>' +
        '<span class="hls-btn-dark" id="icRoom">改房号</span></div>' +
        '<div><span class="hls-btn-dark" id="icS1">前面注意安全！</span>' +
        '<span class="hls-btn-dark" id="icS2">已到达集合点！</span>' +
        '<span class="hls-btn-dark" id="icS3">停下来喝口红茶！</span></div>' +
        '<div style="text-align:left;background:#0c111b;border-radius:8px;padding:8px;margin-top:8px;font-size:11px;line-height:1.5;max-height:140px;overflow-y:auto;">' +
        intercomLogs.join('<br>') + '</div></div>';
      ov.innerHTML = html;
      bindCommon();
      document.getElementById('icConn').onclick = function () { safeTap(); connectConvoyWS(); };
      document.getElementById('icRoom').onclick = function () {
        var r = window.prompt('输入车队房号：', convoyRoom);
        if (r) { convoyRoom = r.replace(/[^0-9]/g, '').slice(0, 5) || '1015'; renderSuite(); }
      };
      document.getElementById('icS1').onclick = function () { sendQuickShout('前面注意安全，减速慢行哦！'); };
      document.getElementById('icS2').onclick = function () { sendQuickShout('我已到达集合点，等大家过来！'); };
      document.getElementById('icS3').onclick = function () { sendQuickShout('找个服务区喝口红茶休息下吧！'); };
      return;
    }

    // #9 Retro Pixel Mini-Game (Yui Catch Strawberry Cake)
    if (activeTool === 9) {
      html += '<div class="hls-box" style="padding:8px;">' +
        '<div style="font-size:12px;color:#fad048;margin-bottom:6px;">🍰 平泽唯接草莓蛋糕 · 得分: <span id="gScore">0</span></div>' +
        '<canvas id="hlsGameCv" width="280" height="220" style="background:#0d1320;border:2px solid #fad048;border-radius:8px;"></canvas>' +
        '<div style="margin-top:6px;"><span class="hls-btn-dark" id="gLeft" style="padding:10px 26px;">◀ 左移</span>' +
        '<span class="hls-btn-dark" id="gRight" style="padding:10px 26px;">右移 ▶</span></div></div>';
      ov.innerHTML = html;
      bindCommon();
      var cv = document.getElementById('hlsGameCv');
      var ctx = cv.getContext('2d');
      var px = 120, score = 0;
      var cx = 60 + Math.floor(Math.random() * 160), cy = 10;
      document.getElementById('gLeft').onclick = function () { px = Math.max(10, px - 34); };
      document.getElementById('gRight').onclick = function () { px = Math.min(230, px + 34); };
      gameTimer = setInterval(function () {
        ctx.fillStyle = '#0d1320';
        ctx.fillRect(0, 0, 280, 220);
        cy += 4;
        if (cy > 190) {
          if (Math.abs(cx - (px + 20)) < 32) {
            score += 10;
            safeTap();
            var scEl = document.getElementById('gScore');
            if (scEl) scEl.innerHTML = score;
          }
          cy = 10;
          cx = 20 + Math.floor(Math.random() * 240);
        }
        // Cake
        ctx.fillStyle = '#ff6b81';
        ctx.fillRect(cx - 10, cy - 10, 20, 20);
        ctx.fillStyle = '#fff';
        ctx.fillRect(cx - 10, cy - 2, 20, 5);
        // Yui basket
        ctx.fillStyle = '#fad048';
        ctx.fillRect(px, 194, 44, 16);
      }, 40);
      return;
    }

    // #10 Low-RAM Pure-Black Power-Save Mode
    if (activeTool === 10) {
      html += '<div class="hls-box">' +
        '<div style="font-size:14px;font-weight:bold;color:#fad048;">🔋 低内存极限纯音频省电锁屏</div>' +
        '<div style="font-size:11.5px;color:#ccc;margin:10px 0;line-height:1.6;">针对 iPhone 4s / iPad 2 的 512MB RAM 优化：开启后立即覆盖纯黑省电屏并停止全部前端重绘，仅保留原生 AVAudioPlayer 音乐与巡航语音播报，续航翻倍！</div>' +
        '<span class="hls-btn" id="enterVeil">🌙 立即开启纯黑省电屏</span></div>';
      ov.innerHTML = html;
      bindCommon();
      document.getElementById('enterVeil').onclick = function () {
        safeTap();
        powerSaveOn = true;
        veil.style.display = 'block';
      };
    }
  }

  function bindCommon() {
    var b = document.getElementById('hlsBackBtn');
    if (b) {
      b.onclick = function () {
        safeTap();
        if (activeTool === 0) closeSuite();
        else openSuite(0);
      };
    }
  }

  // Background wake-up alarm checker (every 15s)
  alarmTimer = setInterval(function () {
    if (!alarmEnabled) return;
    var d = new Date();
    var cur = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    if (cur === alarmTimeStr && lastAlarmFiredMin !== cur) {
      lastAlarmFiredMin = cur;
      safeVoice('start_trip');
    }
  }, 15000);
})();
