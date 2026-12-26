/* ============================================================================
 * HTT-NaviCompanion iOS 6-9 Legacy Card Room Engine (Strict ES5 Only!)
 * 1:1 Parity with iOS 15+ (KOnNaviCompanion):
 *  - Doudizhu (3P): 1/2/3 pt bidding, 15-rank tracker, full hand evaluator,
 *    smart hints & sequential AI, fanned opponent card backs, top-header cards
 *  - Guangdong Hongzhong Mahjong (4P): 136 tiles, real Laizi Hu/Ting validator,
 *    4-wind compass, Pong/Kong claim window, 4/6 Horse settlement, tile backs
 *  - Rummikub (2-4P): 106 tiles w/ 2 Azusa Jokers, royal-blue felt, 2-row
 *    wooden rack, 789/777 sort, 30pt icebreak, append-to-meld, smart AI
 *  - Coins everywhere (AI defaults 1000 coins; AI never settles w/ humans)
 *  - Mid-game quit/escape forfeit coin settlement when >1 real human plays
 *  - Host mid-match reset button REMOVED completely
 *  - Cross-platform WS & P2P message callbacks + double-settlement guards
 * ============================================================================ */
(function (W) {
  'use strict';

  var AI_DEFAULT_COINS = 1000;
  var SUIT_FILE = { '\u2660': 'spade', '\u2665': 'heart', '\u2663': 'club', '\u2666': 'diamond' };
  var MJ_HONORS = ['', '\u4e1c', '\u5357', '\u897f', '\u5317', '\u53d1', '\u767d'];

  // Shared Room State
  W.sysP2PSupported = false;
  W.sysIOSVersion = '6.0';
  W.crGame = 0; // 0=DDZ, 1=MJ, 2=RMK
  W.crConnMode = 'p2p';
  W.crCharIdx = 0;
  W.crOpts = { rounds: 3, curRound: 1, base: 1, cap: 32, timer: 25, tracker: true, ai: 'std', rmkPlayers: 4 };
  W.crSyncedAnte = 0;
  try {
    var savedAnte = parseInt(localStorage.getItem('htt_qq_ante'), 10);
    if (savedAnte === 1 || savedAnte === 3 || savedAnte === 5) W.crOpts.base = savedAnte;
    var savedCapRaw = localStorage.getItem('htt_cr_cap');
    if (savedCapRaw !== null && savedCapRaw !== '') {
      var savedCap = parseInt(savedCapRaw, 10);
      if (savedCap === 0 || savedCap === 8 || savedCap === 16 || savedCap === 32 || savedCap === 64) {
        W.crOpts.cap = savedCap;
      }
    }
  } catch (eOpt) {}
  W.crRoomActive = false;
  W.crIsHost = true;
  W.crMyReady = false;
  W.crPeers = []; // [{ name, charId, coins, ready }]
  W.crWS = null;
  W.crWsPingTimer = null;
  W.crWsRetryTimer = null;
  W.crWsRetryCount = 0;
  W.crManualDisconnect = false;
  W.crSavedRoomCode = '';
  W.crLastPongAt = 0;
  W.crTurnTimer = null;
  W.crTurnSec = 25;
  W.crLocalCoins = AI_DEFAULT_COINS;
  try {
    var savedCoins = parseInt(localStorage.getItem('htt_cr_local_coins'), 10);
    if (!isNaN(savedCoins) && savedCoins >= 0) W.crLocalCoins = savedCoins;
  } catch (e) {}

  var crPendingLeaveAction = null;
  var crAutoStartTimer = null;
  var crForegroundCheckTimer = null;
  var crDisconnectGraceTimer = null;
  var crMatchSession = { totals: {}, wins: {}, roundsPlayed: 0, finalSettled: false, seatMeta: {} };
  var crLastFinalArgs = null;

  // Helpers
  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function getLang() { return W.CUR_LANG || 'zhHans'; }
  function t3(hans, hant, en) {
    var l = getLang();
    if (l === 'zhHant') return hant;
    if (l === 'en') return en;
    return hans;
  }
  function coinUnit() { return t3('\u91d1\u5e01', '\u91d1\u5e63', 'Coins'); }
  function isQQBound() { return !!(W.qqState && W.qqState.uid && W.qqState.token); }
  function getMyCoins() {
    if (isQQBound()) return Math.max(0, parseInt(W.qqState.coins, 10) || 0);
    return Math.max(0, parseInt(W.crLocalCoins, 10) || 0);
  }
  function applyMyCoinDelta(delta) {
    if (!delta) return;
    if (isQQBound()) {
      W.qqState.coins = Math.max(0, (parseInt(W.qqState.coins, 10) || 0) + delta);
      if (typeof W.persistQQBindingState === 'function') W.persistQQBindingState();
    } else {
      W.crLocalCoins = Math.max(0, (parseInt(W.crLocalCoins, 10) || 0) + delta);
      try { localStorage.setItem('htt_cr_local_coins', String(W.crLocalCoins)); } catch (e) {}
    }
    if (typeof W.updateQQCoinUI === 'function') W.updateQQCoinUI();
    updateTableHeaderCoins();
  }
  function notifyNativeGameRoomState(active) {
    if (typeof W.callNative === 'function') {
      W.callNative('gameroomstate?active=' + (active ? '1' : '0'));
    }
  }
  function normalizeAnte(val) {
    var n = parseInt(val, 10);
    if (n === 1 || n === 3 || n === 5) return n;
    return 1;
  }
  function normalizeCap(val) {
    var n = parseInt(val, 10);
    if (n === 0 || n === 8 || n === 16 || n === 32 || n === 64) return n;
    return 32;
  }
  function getStake() {
    if (W.crSyncedAnte > 0) return W.crSyncedAnte;
    var a = (W.crOpts && W.crOpts.base > 0) ? W.crOpts.base : ((W.qqState && W.qqState.ante > 0) ? W.qqState.ante : 1);
    return Math.max(1, parseInt(a, 10) || 1);
  }
  function getCapMultiplier() {
    if (!W.crOpts || typeof W.crOpts.cap !== 'number') return 32;
    var c = parseInt(W.crOpts.cap, 10);
    if (isNaN(c) || c < 0) return 32;
    return c; // 0 = unlimited (不封顶)
  }
  function applyCapMultiplier(mult) {
    var m = Math.max(1, parseInt(mult, 10) || 1);
    var cap = getCapMultiplier();
    return (cap > 0) ? Math.min(m, cap) : m;
  }
  function formatCapText(cap) {
    var c = (typeof cap === 'number') ? cap : getCapMultiplier();
    if (c === 0) return t3('\u4e0d\u5c01\u9876', '\u4e0d\u5c01\u9802', 'Unlimited');
    return c + t3('\u500d', '\u500d', 'x');
  }
  function formatAnteCompact(ante) {
    var a = (typeof ante === 'number' && ante > 0) ? ante : getStake();
    return t3('\u5e95\u6ce8' + a + '\u5e01', '\u5e95\u6ce8' + a + '\u5e63', 'Ante ' + a);
  }
  function formatRuleSummaryText() {
    var ante = getStake();
    var cap = getCapMultiplier();
    if (W.crGame === 2) {
      return t3(
        '\u5f53\u524d\u623f\u89c4\uff1a\u5e95\u6ce8 ' + ante + ' ' + coinUnit() + ' \u00b7 ' + (W.crOpts.rmkPlayers || 4) + '\u4eba\u5c40',
        '\u7576\u524d\u623f\u898f\uff1a\u5e95\u6ce8 ' + ante + ' ' + coinUnit() + ' \u00b7 ' + (W.crOpts.rmkPlayers || 4) + '\u4eba\u5c40',
        'Rules: Ante ' + ante + ' ' + coinUnit() + ' \u00b7 ' + (W.crOpts.rmkPlayers || 4) + 'P'
      );
    }
    return t3(
      '\u5f53\u524d\u623f\u89c4\uff1a\u5e95\u6ce8 ' + ante + ' ' + coinUnit() + ' \u00b7 \u500d\u6570\u5c01\u9876 ' + formatCapText(cap),
      '\u7576\u524d\u623f\u898f\uff1a\u5e95\u6ce8 ' + ante + ' ' + coinUnit() + ' \u00b7 \u500d\u6578\u5c01\u9802 ' + formatCapText(cap),
      'Rules: Ante ' + ante + ' ' + coinUnit() + ' \u00b7 Cap ' + formatCapText(cap)
    );
  }
  function syncCRRuleUI() {
    var ante = getStake();
    var cap = getCapMultiplier();
    var anteVals = [1, 3, 5];
    var i, el;
    for (i = 0; i < anteVals.length; i++) {
      el = byId('crBase_' + anteVals[i]);
      if (el) el.className = 'opt-pill' + (anteVals[i] === ante ? ' sel-gold' : '');
      el = byId('ante_' + anteVals[i]);
      if (el) el.className = 'opt-pill' + (anteVals[i] === ante ? ' sel-gold' : '');
    }
    var capVals = [8, 16, 32, 64, 0];
    for (i = 0; i < capVals.length; i++) {
      el = byId('crCap_' + capVals[i]);
      if (el) {
        el.className = 'opt-pill' + (capVals[i] === cap ? ' sel-purple' : '');
        if (capVals[i] === 0) el.innerHTML = formatCapText(0);
      }
    }
    var capRow = byId('crCapRow');
    if (capRow) capRow.style.display = (W.crGame === 2) ? 'none' : 'block';
    var sumEl = byId('crRuleSummary');
    if (sumEl) sumEl.innerHTML = formatRuleSummaryText();
  }
  function broadcastRoomRules() {
    if (!W.crIsHost || (!W.crRoomActive && W.crPeers.length === 0)) return;
    var ante = getStake();
    var cap = getCapMultiplier();
    sendCRPacket({
      kind: 'syncRules',
      roomCode: wireRoomCodeForGame(W.crGame),
      game: W.crGame,
      senderPeerName: getMyNick(),
      senderCharId: myCharId(),
      totalRounds: W.crOpts.rounds,
      currentRound: W.crOpts.curRound,
      ante: ante,
      coinAnte: ante,
      maxMultiplier: cap,
      capMultiplier: cap,
      turnTimeLimit: W.crOpts.timer,
      allowCardCounter: !!W.crOpts.tracker,
      aiDifficulty: W.crOpts.ai
    });
  }
  function applySyncedRoomRules(obj) {
    if (!obj || typeof obj !== 'object') return false;
    var changed = false;
    var rawAnte = null;
    if (typeof obj.coinAnte === 'number' && obj.coinAnte > 0) rawAnte = obj.coinAnte;
    else if (typeof obj.ante === 'number' && obj.ante > 0) rawAnte = obj.ante;
    if (rawAnte !== null) {
      var aVal = parseInt(rawAnte, 10);
      if (!isNaN(aVal) && aVal > 0) {
        W.crSyncedAnte = aVal;
        W.crOpts.base = aVal;
        if (W.qqState) W.qqState.ante = aVal;
        changed = true;
      }
    }
    var rawCap = null;
    if (typeof obj.capMultiplier === 'number') rawCap = obj.capMultiplier;
    else if (typeof obj.maxMultiplier === 'number') rawCap = obj.maxMultiplier;
    else if (typeof obj.cap === 'number') rawCap = obj.cap;
    if (rawCap !== null && !isNaN(rawCap) && rawCap >= 0) {
      W.crOpts.cap = parseInt(rawCap, 10);
      changed = true;
    }
    if (typeof obj.totalRounds === 'number' && obj.totalRounds >= 0) {
      W.crOpts.rounds = parseInt(obj.totalRounds, 10);
      changed = true;
    }
    if (typeof obj.turnTimeLimit === 'number' && obj.turnTimeLimit >= 0) {
      W.crOpts.timer = parseInt(obj.turnTimeLimit, 10);
      changed = true;
    }
    if (typeof obj.allowCardCounter === 'boolean') {
      W.crOpts.tracker = obj.allowCardCounter;
      changed = true;
    }
    if (typeof obj.aiDifficulty === 'string' && obj.aiDifficulty) {
      W.crOpts.ai = obj.aiDifficulty;
      changed = true;
    }
    if (changed) {
      syncCRRuleUI();
      if (isCardTableVisible()) {
        if (W.crGame === 0) ddzRender();
        else if (W.crGame === 1) mjRender();
        else rmkRender();
      }
    }
    return changed;
  }
  W.syncCRRuleUI = syncCRRuleUI;
  W.broadcastCRRoomRules = broadcastRoomRules;
  function getMyNick() {
    var el = byId('crNick');
    var v = el ? String(el.value || '').replace(/^\s+|\s+$/g, '') : '';
    return v || t3('\u8f7b\u97f3\u8f66\u53cb', '\u8f15\u97f3\u8eca\u53cb', 'HTT Player');
  }
  function myCharKey() { return (W.CHAR_ORDER && W.CHAR_ORDER[W.crCharIdx]) ? W.CHAR_ORDER[W.crCharIdx] : 'yui'; }
  function myCharId() { return (W.crCharIdx || 0) + 1; }
  function charKeyFromId(cid) {
    var idx = ((parseInt(cid, 10) || 1) - 1);
    if (idx < 0 || idx > 4) idx = 0;
    return W.CHAR_ORDER ? W.CHAR_ORDER[idx] : 'yui';
  }
  function charLabel(ck) {
    if (W.CHARS && W.CHARS[ck] && typeof W.tr === 'function') return W.tr(W.CHARS[ck].nameKey);
    return ck;
  }
  function safeGameVoice(key, charId) {
    if (typeof W.playGameVoice === 'function') W.playGameVoice(key, charId || myCharId());
  }
  function safeCharVoice(ck) {
    if (typeof W.playVoiceForKey === 'function') W.playVoiceForKey(ck || myCharKey());
  }
  function shuffleArr(arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }
  function seatCoinText(seat, compact) {
    var c = seat.isAI ? AI_DEFAULT_COINS : (seat.isMe ? getMyCoins() : (typeof seat.coins === 'number' ? seat.coins : AI_DEFAULT_COINS));
    if (compact) return '\ud83e\ude99' + c + (seat.isAI ? '' : '');
    return '\ud83e\ude99 ' + c + ' ' + coinUnit();
  }
  function deltaCoinText(d) {
    if (d > 0) return '+' + d + ' ' + coinUnit();
    if (d < 0) return d + ' ' + coinUnit();
    return '0 ' + coinUnit();
  }
  function countRealHumans(seats) {
    var n = 0;
    for (var i = 0; i < seats.length; i++) {
      if (!seats[i].isAI && !seats[i].wasAI) n++;
    }
    return n;
  }
  function updateTableHeaderCoins() {
    var el = byId('crTableCoinBadge');
    if (el) el.innerHTML = '\ud83e\ude99 ' + getMyCoins() + ' ' + coinUnit();
  }
  function roomCodeVal() {
    var el = byId('crRoomCode');
    return el ? String(el.value || '').replace(/\s+/g, '') : '';
  }
  function wireRoomCodeForGame(g) {
    var code = roomCodeVal();
    if (!code) return '';
    if (g === 1) return 'MJ_' + code;
    if (g === 2) return 'RMK_' + code;
    return code;
  }
  function sendCRPacket(pkt) {
    var txt;
    try { txt = JSON.stringify(pkt); } catch (e) { return; }
    if (W.crWS && W.crWS.readyState === 1) {
      try { W.crWS.send(txt); } catch (e2) {}
    }
    if (W.crConnMode === 'p2p' && W.crPeers.length > 0 && typeof W.callNative === 'function') {
      W.callNative('p2psend?payload=' + encodeURIComponent(txt));
    }
  }

  // ==================== ROOM LOBBY & NETWORKING ====================
  W.openCardRoom = function () {
    if (typeof W.openModal === 'function') W.openModal('modalCardRoom');
    syncCRRuleUI();
    W.renderCRSeats();
    if (typeof W.updateQQCoinUI === 'function') W.updateQQCoinUI();
    updateTableHeaderCoins();
  };

  function isCardTableVisible() {
    var tv = byId('crTableView');
    return !!(tv && tv.style.display !== 'none');
  }
  function getActiveGameObj() {
    if (W.crGame === 0) return ddz;
    if (W.crGame === 1) return mj;
    return rmk;
  }
  function isMatchActiveNow() {
    if (!isCardTableVisible()) return false;
    var g = getActiveGameObj();
    if (!g) return false;
    return (g.phase === 'bid' || g.phase === 'play' || g.phase === 'claim');
  }
  function isMultiHumanActiveMatch() {
    if (!isMatchActiveNow()) return false;
    var g = getActiveGameObj();
    return !!(g && !g.settled && g.multiHumanMatch && countRealHumans(g.seats) > 1);
  }

  function clearAllGameTimers() {
    if (W.crTurnTimer) { clearInterval(W.crTurnTimer); W.crTurnTimer = null; }
    ddz.turnToken++;
    mj.turnToken++;
    rmk.turnToken++;
  }

  function hideSettlementModal() {
    var m = byId('crSettleMask');
    if (m) m.style.display = 'none';
  }
  function hideForfeitModal() {
    var m = byId('crForfeitMask');
    if (m) m.style.display = 'none';
    crPendingLeaveAction = null;
  }

  function requestGuardedExit(actionFn) {
    if (isMultiHumanActiveMatch()) {
      crPendingLeaveAction = actionFn;
      var m = byId('crForfeitMask');
      var txt = byId('crForfeitDesc');
      var g = getActiveGameObj();
      var ante = getStake();
      var effMult = (W.crGame === 0 || W.crGame === 1) ? applyCapMultiplier((g && g.multiplier) ? g.multiplier : 1) : 1;
      var unitStake = ante * effMult;
      var capTxt = formatCapText(getCapMultiplier());
      if (txt) {
        txt.innerHTML = t3(
          '\u5f53\u524d\u4e3a\u771f\u4eba\u8054\u673a\u724c\u5c40\uff0c\u4e2d\u9014\u9000\u51fa\u5c06\u76f4\u63a5\u5224\u8d1f\u5e76\u6309\u5e95\u6ce8\u00d7\u500d\u6570\u6263\u9664\u91d1\u5e01\uff08\u5e95\u6ce8 ' + ante + ' ' + coinUnit() + ' \u00b7 x' + effMult + ' \u00b7 \u5c01\u9876 ' + capTxt + ' \u00b7 \u5355\u500d ' + unitStake + ' ' + coinUnit() + '\uff0cAI \u4e0d\u53c2\u4e0e\u7ed3\u7b97\uff09\u3002\u786e\u5b9a\u8981\u5f3a\u9000\u5417\uff1f',
          '\u7576\u524d\u70ba\u771f\u4eba\u806f\u6a5f\u724c\u5c40\uff0c\u4e2d\u9014\u9000\u51fa\u5c07\u76f4\u63a5\u5224\u8ca0\u4e26\u6309\u5e95\u6ce8\u00d7\u500d\u6578\u6263\u9664\u91d1\u5e63\uff08\u5e95\u6ce8 ' + ante + ' ' + coinUnit() + ' \u00b7 x' + effMult + ' \u00b7 \u5c01\u9802 ' + capTxt + ' \u00b7 \u55ae\u500d ' + unitStake + ' ' + coinUnit() + '\uff0cAI \u4e0d\u53c3\u8207\u7d50\u7b97\uff09\u3002\u78ba\u5b9a\u8981\u5f37\u9000\u55ce\uff1f',
          'Leaving a multi-human match mid-game forfeits your stake (Ante ' + ante + ' \u00d7 x' + effMult + ', Cap ' + capTxt + ', Unit ' + unitStake + ' coins; AI never settles). Quit anyway?'
        );
      }
      if (m) { m.style.display = 'block'; return; }
    }
    actionFn();
  }

  W.crCancelForfeit = function () {
    hideForfeitModal();
  };
  W.crConfirmForfeit = function () {
    var fn = crPendingLeaveAction;
    hideForfeitModal();
    executeLocalForfeitSettlement(false);
    if (typeof fn === 'function') fn();
  };

  function executeLocalForfeitSettlement(isUnload) {
    if (!isMultiHumanActiveMatch()) return;
    var g = getActiveGameObj();
    if (!g || g.settled) return;
    g.settled = true;

    var ante = getStake();
    var cap = getCapMultiplier();
    var effMult = (W.crGame === 0 || W.crGame === 1) ? applyCapMultiplier(g.multiplier || 1) : 1;
    var stake = ante * effMult;
    var mySeatIdx = g.mySeatIndex || 0;
    var otherHumans = [];
    for (var i = 0; i < g.seats.length; i++) {
      g.seats[i].lastRoundCoinDelta = 0;
      if (g.seats[i].isAI) {
        g.seats[i].coins = AI_DEFAULT_COINS;
        g.seats[i].sessionCoinDelta = 0;
      } else if (i !== mySeatIdx) {
        otherHumans.push(i);
      }
    }
    if (otherHumans.length === 0) return;

    var penalty = stake * otherHumans.length;
    if (W.crGame === 0 && g.seats[mySeatIdx] && g.seats[mySeatIdx].isLandlord && otherHumans.length === 2) {
      penalty = stake * 2;
    }
    g.seats[mySeatIdx].lastRoundCoinDelta = -penalty;
    g.seats[mySeatIdx].sessionCoinDelta = (g.seats[mySeatIdx].sessionCoinDelta || 0) - penalty;
    applyMyCoinDelta(-penalty);

    var baseShare = Math.floor(penalty / otherHumans.length);
    var rem = penalty % otherHumans.length;
    var deltas = {};
    deltas[g.seats[mySeatIdx].peerName] = -penalty;
    for (var j = 0; j < otherHumans.length; j++) {
      var idx = otherHumans[j];
      var gain = baseShare + (j < rem ? 1 : 0);
      g.seats[idx].lastRoundCoinDelta = gain;
      g.seats[idx].sessionCoinDelta = (g.seats[idx].sessionCoinDelta || 0) + gain;
      g.seats[idx].coins = Math.max(0, (g.seats[idx].coins || AI_DEFAULT_COINS) + gain);
      deltas[g.seats[idx].peerName] = gain;
    }

    sendCRPacket({
      kind: 'forfeitLeave',
      roomCode: wireRoomCodeForGame(W.crGame),
      game: W.crGame,
      senderPeerName: getMyNick(),
      senderCharId: myCharId(),
      ante: ante,
      coinAnte: ante,
      maxMultiplier: cap,
      capMultiplier: cap,
      multiplier: effMult,
      stake: stake,
      penalty: penalty,
      deltas: deltas
    });

    if (isQQBound() && typeof W.callNative === 'function' && !isUnload) {
      setTimeout(function () { W.callNative('qqcoinsrefresh'); }, 1200);
    }
  }

  function handleRemoteForfeit(peerName, pkt) {
    if (!isMatchActiveNow()) return;
    var g = getActiveGameObj();
    if (!g || g.settled || !g.multiHumanMatch) return;
    var qIdx = -1;
    for (var i = 0; i < g.seats.length; i++) {
      if (!g.seats[i].isAI && g.seats[i].peerName === peerName) { qIdx = i; break; }
    }
    if (qIdx < 0) return;
    var remHumans = [];
    for (var k = 0; k < g.seats.length; k++) {
      g.seats[k].lastRoundCoinDelta = 0;
      if (g.seats[k].isAI) {
        g.seats[k].coins = AI_DEFAULT_COINS;
        g.seats[k].sessionCoinDelta = 0;
      } else if (k !== qIdx) {
        remHumans.push(k);
      }
    }
    if (remHumans.length === 0) return;

    g.settled = true;
    clearAllGameTimers();
    g.phase = 'over';

    var ante = getStake();
    var effMult = (W.crGame === 0 || W.crGame === 1) ? applyCapMultiplier((pkt && pkt.multiplier > 0) ? pkt.multiplier : (g.multiplier || 1)) : 1;
    var stake = (pkt && pkt.stake > 0) ? pkt.stake : (ante * effMult);
    var penalty = (pkt && pkt.penalty > 0) ? pkt.penalty : (stake * remHumans.length);
    g.seats[qIdx].lastRoundCoinDelta = -penalty;
    g.seats[qIdx].coins = Math.max(0, (g.seats[qIdx].coins || AI_DEFAULT_COINS) - penalty);

    var baseShare = Math.floor(penalty / remHumans.length);
    var rem = penalty % remHumans.length;
    for (var j = 0; j < remHumans.length; j++) {
      var idx = remHumans[j];
      var gain = baseShare + (j < rem ? 1 : 0);
      g.seats[idx].lastRoundCoinDelta = gain;
      g.seats[idx].sessionCoinDelta = (g.seats[idx].sessionCoinDelta || 0) + gain;
      if (g.seats[idx].isMe) applyMyCoinDelta(gain);
      else g.seats[idx].coins = Math.max(0, (g.seats[idx].coins || AI_DEFAULT_COINS) + gain);
    }

    var headline = t3(
      '\u26a0\ufe0f [' + peerName + '] \u4e2d\u9014\u5f3a\u9000\uff0c\u5df2\u5224\u8d1f\u5e76\u5f3a\u5236\u7ed3\u7b97\u91d1\u5e01\uff01',
      '\u26a0\ufe0f [' + peerName + '] \u4e2d\u9014\u5f37\u9000\uff0c\u5df2\u5224\u8ca0\u4e26\u5f37\u5236\u7d50\u7b97\u91d1\u5e63\uff01',
      '[' + peerName + '] quit mid-game! Forfeit coins settled.'
    );
    if (W.crGame === 0) { ddz.status = headline; ddzRender(); }
    else if (W.crGame === 1) { mj.status = headline; mjRender(); }
    else { rmk.status = headline; rmkRender(); }
    showSettlementModal(t3('\u5bf9\u624b\u5f3a\u9000\u7ed3\u7b97', '\u5c0d\u624b\u5f37\u9000\u7d50\u7b97', 'Forfeit Settlement'), headline, g.seats, true, null, { isForfeit: true });
    if (isQQBound() && typeof W.callNative === 'function') {
      setTimeout(function () { W.callNative('qqcoinsrefresh'); }, 1200);
    }
  }

  // NOTE: NEVER trigger forfeit or disconnect on visibilitychange, pagehide, blur, or beforeunload!
  // Forfeit ONLY happens when the user explicitly clicks Exit Room and confirms in crForfeitMask.

  W.closeCardRoom = function () {
    requestGuardedExit(function () {
      clearAllGameTimers();
      hideSettlementModal();
      W.stopCRNet();
      notifyNativeGameRoomState(false);
      if (typeof W.callNative === 'function') W.callNative('orientation?mode=portrait');
      byId('crTableView').style.display = 'none';
      byId('crLobbyView').style.display = 'block';
      ddz.phase = 'lobby';
      mj.phase = 'lobby';
      rmk.phase = 'lobby';
      var m = byId('modalCardRoom');
      if (m) m.className = 'modal-mask';
      if (typeof W.closeModal === 'function') W.closeModal('modalCardRoom');
    });
  };

  W.backToCRLobby = function () {
    requestGuardedExit(function () {
      clearAllGameTimers();
      hideSettlementModal();
      if (typeof W.callNative === 'function') W.callNative('orientation?mode=portrait');
      byId('modalCardRoom').className = 'modal-mask open';
      byId('crTableView').style.display = 'none';
      byId('crLobbyView').style.display = 'block';
      ddz.phase = 'lobby';
      mj.phase = 'lobby';
      rmk.phase = 'lobby';
      W.crOpts.curRound = 1;
      crMatchSession.finalSettled = false;
      resetAllReadyStates(true);
      notifyNativeGameRoomState(W.crRoomActive || (!!W.crSavedRoomCode && !W.crManualDisconnect));
      W.renderCRSeats();
    });
  };

  W.switchCRGame = function (idx) {
    if (idx === W.crGame && !isCardTableVisible()) return;
    var doSwitch = function () {
      clearAllGameTimers();
      hideSettlementModal();
      W.crGame = idx;
      for (var i = 0; i < 4; i++) {
        var tb = byId('crtab_' + i);
        if (tb) tb.className = 'cr-tab' + (i === idx ? ' active' : '');
      }
      var rmkRow = byId('crRmkCountRow');
      if (rmkRow) rmkRow.style.display = (idx === 2) ? 'block' : 'none';
      syncCRRuleUI();
      resetAllReadyStates(true);
      W.renderCRSeats();
      if (isCardTableVisible()) {
        W.startSelectedCardGame();
      }
    };
    if (isCardTableVisible()) requestGuardedExit(doSwitch);
    else doSwitch();
  };

  W.setConnMode = function (mode) {
    if (mode === 'p2p' && !W.sysP2PSupported) {
      var b = byId('crBanner');
      if (b) b.innerHTML = t3(
        '\u5f53\u524d\u8bbe\u5907\u4e3a iOS ' + W.sysIOSVersion + '\uff0c\u539f\u751f\u4e0d\u652f\u6301 P2P\uff0c\u5df2\u81ea\u52a8\u5207\u6362\u4e3a\u3010\u5728\u7ebf\u670d\u52a1\u5668\u8054\u673a\u3011\uff01',
        '\u7576\u524d\u8a2d\u5099\u70ba iOS ' + W.sysIOSVersion + '\uff0c\u539f\u751f\u4e0d\u652f\u6301 P2P\uff0c\u5df2\u81ea\u52d5\u5207\u63db\u70ba\u3010\u5728\u7dda\u4f3a\u670d\u5668\u806f\u6a5f\u3011\uff01',
        'iOS ' + W.sysIOSVersion + ' has no P2P; switched to Online Server.'
      );
      mode = 'online';
    }
    W.crConnMode = mode;
    byId('btnModeP2P').className = 'act-btn' + (mode === 'p2p' ? '' : ' gray');
    byId('btnModeOnline').className = 'act-btn' + (mode === 'online' ? '' : ' gray');
    byId('crWsRow').style.display = (mode === 'online') ? 'block' : 'none';
  };

  W.selectCRChar = function (idx) {
    W.crCharIdx = idx;
    for (var i = 0; i < 5; i++) {
      var el = byId('crc_' + i);
      if (el) el.className = 'cr-char-cell' + (i === idx ? ' active' : '');
    }
    W.renderCRSeats();
  };

  W.pickCROpt = function (el, key, val, cls) {
    if (key === 'base') {
      val = normalizeAnte(val);
      W.crOpts.base = val;
      W.crSyncedAnte = 0;
      if (W.qqState) W.qqState.ante = val;
      try { localStorage.setItem('htt_qq_ante', String(val)); } catch (eA) {}
      if (typeof W.callNative === 'function') W.callNative('qqsaveante?ante=' + val);
    } else if (key === 'cap') {
      val = normalizeCap(val);
      W.crOpts.cap = val;
      try { localStorage.setItem('htt_cr_cap', String(val)); } catch (eC) {}
    } else {
      W.crOpts[key] = val;
    }
    var siblings = el.parentNode.getElementsByTagName('span');
    for (var i = 0; i < siblings.length; i++) {
      if (siblings[i].className.indexOf('opt-pill') >= 0 && siblings[i].id !== 'crTrackerBtn') {
        siblings[i].className = 'opt-pill';
      }
    }
    el.className = 'opt-pill ' + cls;
    syncCRRuleUI();
    broadcastRoomRules();
    if (key === 'rmkPlayers') W.renderCRSeats();
  };

  W.toggleCRTracker = function () {
    W.crOpts.tracker = !W.crOpts.tracker;
    var b = byId('crTrackerBtn');
    if (b) {
      b.className = 'opt-pill' + (W.crOpts.tracker ? ' sel-green' : '');
      b.innerHTML = W.crOpts.tracker ? t3('\u2713 \u8bb0\u724c\u5668', '\u2713 \u8a18\u724c\u5668', '\u2713 Counter') : t3('\u8bb0\u724c\u5668: \u5173', '\u8a18\u724c\u5668: \u95dc', 'Counter: Off');
    }
    broadcastRoomRules();
  };

  function buildLobbySeatModels(need) {
    var nick = getMyNick();
    var myKey = myCharKey();
    var aiPool = [];
    for (var c = 0; c < W.CHAR_ORDER.length; c++) {
      if (W.CHAR_ORDER[c] !== myKey) aiPool.push(W.CHAR_ORDER[c]);
    }
    var list = [];
    for (var i = 0; i < need; i++) {
      var isMe = (i === 0);
      var peer = (!isMe && W.crPeers[i - 1]) ? W.crPeers[i - 1] : null;
      if (isMe) {
        list.push({
          id: i, isMe: true, isAI: false, wasAI: false,
          ready: !!W.crMyReady,
          charKey: myKey, charId: myCharId(),
          name: nick, peerName: nick,
          coins: getMyCoins(), sessionCoinDelta: 0, lastRoundCoinDelta: 0
        });
      } else if (peer) {
        var pck = charKeyFromId(peer.charId);
        list.push({
          id: i, isMe: false, isAI: false, wasAI: false,
          ready: !!peer.ready,
          charKey: pck, charId: peer.charId || 2,
          name: peer.name, peerName: peer.name,
          coins: (typeof peer.coins === 'number') ? peer.coins : AI_DEFAULT_COINS,
          sessionCoinDelta: 0, lastRoundCoinDelta: 0
        });
      } else {
        var ack = aiPool[(i - 1) % aiPool.length];
        list.push({
          id: i, isMe: false, isAI: true, wasAI: true,
          ready: true, // AI seats always default to Ready
          charKey: ack, charId: (W.CHARS && W.CHARS[ack]) ? W.CHARS[ack].id : ((i % 5) + 1),
          name: charLabel(ack) + ' (AI)', peerName: 'AI_' + i,
          coins: AI_DEFAULT_COINS, sessionCoinDelta: 0, lastRoundCoinDelta: 0
        });
      }
    }
    return list;
  }

  function updateReadyButtonUI(seats) {
    var btn = byId('crReadyBtn');
    var sum = byId('crReadySummary');
    if (btn) {
      if (W.crMyReady) {
        btn.className = 'act-btn gold';
        btn.innerHTML = t3('\u2715 \u53d6\u6d88\u51c6\u5907', '\u2715 \u53d6\u6d88\u6e96\u5099', 'Cancel Ready');
      } else {
        btn.className = 'act-btn green';
        btn.innerHTML = t3('\u2713 \u51c6\u5907', '\u2713 \u6e96\u5099', 'Ready');
      }
    }
    if (sum && seats) {
      var readyCnt = 0;
      for (var i = 0; i < seats.length; i++) if (seats[i].ready) readyCnt++;
      if (readyCnt === seats.length) {
        sum.innerHTML = t3(
          '\u2705 \u5168\u5458\u5df2\u51c6\u5907 (' + readyCnt + '/' + seats.length + ')\uff0c\u5373\u5c06\u81ea\u52a8\u5f00\u5c40...',
          '\u2705 \u5168\u54e1\u5df2\u6e96\u5099 (' + readyCnt + '/' + seats.length + ')\uff0c\u5373\u5c07\u81ea\u52d5\u958b\u5c40...',
          'All Ready (' + readyCnt + '/' + seats.length + ') - Starting...'
        );
      } else {
        sum.innerHTML = t3(
          '\u5df2\u51c6\u5907 ' + readyCnt + '/' + seats.length + '\uff08\u5168\u5458\u51c6\u5907\u540e\u81ea\u52a8\u5f00\u5c40 \u00b7 AI \u5df2\u81ea\u52a8\u51c6\u5907\uff09',
          '\u5df2\u6e96\u5099 ' + readyCnt + '/' + seats.length + '\uff08\u5168\u54e1\u6e96\u5099\u5f8c\u81ea\u52d5\u958b\u5c40 \u00b7 AI \u5df2\u81ea\u52d5\u6e96\u5099\uff09',
          'Ready ' + readyCnt + '/' + seats.length + ' (Auto-starts when all Ready; AI auto-ready)'
        );
      }
    }
  }

  function resetAllReadyStates(broadcast) {
    if (crAutoStartTimer) { clearTimeout(crAutoStartTimer); crAutoStartTimer = null; }
    W.crMyReady = false;
    for (var i = 0; i < W.crPeers.length; i++) {
      W.crPeers[i].ready = false;
    }
    if (broadcast) {
      sendCRPacket({
        kind: 'playerReady',
        roomCode: wireRoomCodeForGame(W.crGame),
        game: W.crGame,
        senderPeerName: getMyNick(),
        senderCharId: myCharId(),
        senderQQCoins: getMyCoins(),
        ready: false
      });
    }
  }

  function checkAllSeatsReadyAndAutoStart() {
    if (isCardTableVisible()) return;
    var need = (W.crGame === 0) ? 3 : (W.crGame === 1 ? 4 : (W.crOpts.rmkPlayers || 4));
    var seats = buildLobbySeatModels(need);
    updateReadyButtonUI(seats);
    var allReady = true;
    for (var i = 0; i < seats.length; i++) {
      if (!seats[i].ready) { allReady = false; break; }
    }
    if (!allReady) {
      if (crAutoStartTimer) { clearTimeout(crAutoStartTimer); crAutoStartTimer = null; }
      return;
    }
    if (crAutoStartTimer) clearTimeout(crAutoStartTimer);
    if (W.crPeers.length === 0 || W.crIsHost) {
      crAutoStartTimer = setTimeout(function () {
        crAutoStartTimer = null;
        if (isCardTableVisible()) return;
        var checkSeats = buildLobbySeatModels(need);
        for (var j = 0; j < checkSeats.length; j++) {
          if (!checkSeats[j].ready) return;
        }
        W.startSelectedCardGame();
      }, 550);
    }
  }

  W.toggleCRReady = function () {
    if (isCardTableVisible()) return;
    W.crMyReady = !W.crMyReady;
    sendCRPacket({
      kind: 'playerReady',
      roomCode: wireRoomCodeForGame(W.crGame),
      game: W.crGame,
      senderPeerName: getMyNick(),
      senderCharId: myCharId(),
      senderQQCoins: getMyCoins(),
      ready: W.crMyReady
    });
    W.renderCRSeats();
    checkAllSeatsReadyAndAutoStart();
  };

  W.renderCRSeats = function () {
    var box = byId('crSeats');
    if (!box) return;
    var need = (W.crGame === 0) ? 3 : (W.crGame === 1 ? 4 : (W.crOpts.rmkPlayers || 4));
    var list = buildLobbySeatModels(need);
    var html = '<table class="seat-table"><tr>';
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var sub = s.isMe ? (W.crIsHost ? t3('\ud83d\udc51 1\u53f7\u623f\u4e3b', '\ud83d\udc51 1\u865f\u623f\u4e3b', 'Host') : t3('\ud83d\udcf1 \u6211', '\ud83d\udcf1 \u6211', 'Me'))
        : (!s.isAI ? t3('\ud83d\udcf1 \u771f\u4eba\u5df2\u5165\u5ea7', '\ud83d\udcf1 \u771f\u4eba\u5df2\u5165\u5ea7', 'Human')
          : t3('\ud83e\udd16 \u8f7b\u97f3AI\u8865\u4f4d', '\ud83e\udd16 \u8f15\u97f3AI\u88dc\u4f4d', 'HTT AI'));
      var rBadge = s.ready
        ? ('<div class="cr-ready-badge ready">\u2713 ' + t3('\u5df2\u51c6\u5907', '\u5df2\u6e96\u5099', 'Ready') + '</div>')
        : ('<div class="cr-ready-badge wait">' + t3('\u7b49\u5f85\u51c6\u5907', '\u7b49\u5f85\u6e96\u5099', 'Waiting') + '</div>');
      html += '<td class="seat-card' + (s.isMe ? ' host' : (!s.isAI ? ' human-peer' : '')) + '">';
      html += '<img class="cr-avatar-sm" src="sprites/' + s.charKey + '.png">';
      html += '<div style="font-weight:bold;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + esc(s.name) + '</div>';
      html += '<div style="color:' + (s.isAI ? '#fad048' : '#6df2a3') + ';font-size:9px;margin-top:2px;">' + sub + '</div>';
      html += '<div style="color:#ffe49c;font-size:9px;font-weight:bold;margin-top:1px;">' + seatCoinText(s, false) + '</div>';
      html += rBadge;
      html += '</td>';
    }
    html += '</tr></table>';
    box.innerHTML = html;
    updateReadyButtonUI(list);
  };

  function closeWsSocketOnly() {
    if (W.crWsPingTimer) { clearInterval(W.crWsPingTimer); W.crWsPingTimer = null; }
    if (W.crWsRetryTimer) { clearTimeout(W.crWsRetryTimer); W.crWsRetryTimer = null; }
    if (crForegroundCheckTimer) { clearTimeout(crForegroundCheckTimer); crForegroundCheckTimer = null; }
    if (crDisconnectGraceTimer) { clearTimeout(crDisconnectGraceTimer); crDisconnectGraceTimer = null; }
    if (W.crWS) {
      var old = W.crWS;
      W.crWS = null;
      try { old.close(); } catch (e) {}
    }
    W.crRoomActive = false;
  }

  W.stopCRNet = function () {
    W.crManualDisconnect = true;
    if (crAutoStartTimer) { clearTimeout(crAutoStartTimer); crAutoStartTimer = null; }
    if (W.crWsPingTimer) { clearInterval(W.crWsPingTimer); W.crWsPingTimer = null; }
    if (W.crWsRetryTimer) { clearTimeout(W.crWsRetryTimer); W.crWsRetryTimer = null; }
    if (crForegroundCheckTimer) { clearTimeout(crForegroundCheckTimer); crForegroundCheckTimer = null; }
    if (crDisconnectGraceTimer) { clearTimeout(crDisconnectGraceTimer); crDisconnectGraceTimer = null; }
    var code = wireRoomCodeForGame(W.crGame);
    if (code && (W.crRoomActive || W.crPeers.length > 0)) {
      sendCRPacket({ kind: 'leaveRoom', roomCode: code, senderPeerName: getMyNick(), senderCharId: myCharId() });
    }
    if (typeof W.callNative === 'function') W.callNative('p2pstop');
    if (W.crWS) {
      var old = W.crWS;
      W.crWS = null;
      try { old.close(); } catch (e) {}
    }
    W.crRoomActive = false;
    W.crSavedRoomCode = '';
    W.crSyncedAnte = 0;
    W.crWsRetryCount = 0;
    W.crMyReady = false;
    W.crPeers = [];
    syncCRRuleUI();
    notifyNativeGameRoomState(false);
  };

  W.crHasActiveRoom = function () {
    return !!(isCardTableVisible() || W.crRoomActive || (W.crSavedRoomCode && !W.crManualDisconnect));
  };

  W.crOnAppForeground = function () {
    if (W.crConnMode !== 'online' || !W.crSavedRoomCode || W.crManualDisconnect) return;
    W.crWsRetryCount = 0;
    if (W.crWsRetryTimer) { clearTimeout(W.crWsRetryTimer); W.crWsRetryTimer = null; }
    if (!W.crWS || W.crWS.readyState !== 1) {
      connectCRRoom(W.crIsHost ? 'host' : 'join', W.crSavedRoomCode, true);
      return;
    }
    var fgStart = Date.now();
    try {
      sendCRPacket({ kind: 'convoy_ping', t: fgStart, roomCode: wireRoomCodeForGame(W.crGame) });
      sendCRPacket({
        kind: 'joinRequest',
        roomCode: wireRoomCodeForGame(W.crGame),
        senderPeerName: getMyNick(),
        senderCharId: myCharId(),
        qqToken: (W.qqState && W.qqState.token) ? W.qqState.token : null,
        senderQQCoins: getMyCoins(),
        ready: !!W.crMyReady,
        reconnect: true
      });
      if (!W.crIsHost) {
        sendCRPacket({ kind: 'legacySyncRequest', game: W.crGame, roomCode: wireRoomCodeForGame(W.crGame), senderPeerName: getMyNick() });
      }
    } catch (e) {
      connectCRRoom(W.crIsHost ? 'host' : 'join', W.crSavedRoomCode, true);
      return;
    }
    if (crForegroundCheckTimer) clearTimeout(crForegroundCheckTimer);
    crForegroundCheckTimer = setTimeout(function () {
      crForegroundCheckTimer = null;
      if (W.crManualDisconnect || !W.crSavedRoomCode) return;
      if (W.crLastPongAt < fgStart || !W.crWS || W.crWS.readyState !== 1) {
        connectCRRoom(W.crIsHost ? 'host' : 'join', W.crSavedRoomCode, true);
      }
    }, 3000);
  };

  W.crCreateRoom = function () {
    var code = roomCodeVal();
    if (!code) { byId('crBanner').innerHTML = t3('\u8bf7\u5148\u586b\u5199\u623f\u53f7\uff08\u4f8b\u5982 8888\uff09\uff01', '\u8acb\u5148\u586b\u5beb\u623f\u865f\uff08\u4f8b\u5982 8888\uff09\uff01', 'Please enter a room code!'); return; }
    W.crIsHost = true;
    connectCRRoom('host', code, false);
  };
  W.crJoinRoom = function () {
    var code = roomCodeVal();
    if (!code) { byId('crBanner').innerHTML = t3('\u8bf7\u5148\u586b\u5199\u623f\u53f7\uff08\u4f8b\u5982 8888\uff09\uff01', '\u8acb\u5148\u586b\u5beb\u623f\u865f\uff08\u4f8b\u5982 8888\uff09\uff01', 'Please enter a room code!'); return; }
    W.crIsHost = false;
    connectCRRoom('join', code, false);
  };

  function addOrUpdatePeer(name, charId, coins, ready) {
    if (!name || name === getMyNick()) return;
    for (var i = 0; i < W.crPeers.length; i++) {
      if (W.crPeers[i].name === name) {
        if (charId) W.crPeers[i].charId = charId;
        if (typeof coins === 'number') W.crPeers[i].coins = coins;
        if (typeof ready === 'boolean') W.crPeers[i].ready = ready;
        return;
      }
    }
    var maxPeers = (W.crGame === 0) ? 2 : 3;
    if (W.crPeers.length < maxPeers) {
      W.crPeers.push({
        name: name,
        charId: charId || ((W.crPeers.length + 1) % 5) + 1,
        coins: (typeof coins === 'number') ? coins : AI_DEFAULT_COINS,
        ready: !!ready
      });
    }
  }
  function removePeerByName(name) {
    for (var i = W.crPeers.length - 1; i >= 0; i--) {
      if (W.crPeers[i].name === name) W.crPeers.splice(i, 1);
    }
  }

  function handleIncomingCRPacket(msg) {
    if (!msg || typeof msg !== 'object') return;
    W.crLastPongAt = Date.now();
    var kind = msg.kind || msg.type || '';
    var sender = msg.senderPeerName || msg.senderName || msg.name || '';
    if (sender && sender === getMyNick() && kind !== 'roomAck' && kind !== 'roomRoster') return;

    if (kind === 'convoy_pong') return;
    if (kind === 'forfeitLeave') {
      removePeerByName(sender);
      handleRemoteForfeit(sender, msg);
      W.renderCRSeats();
      return;
    }
    if (kind === 'leaveRoom') {
      removePeerByName(sender);
      if (isMatchActiveNow()) {
        handleRemoteForfeit(sender, msg);
      } else {
        W.renderCRSeats();
        checkAllSeatsReadyAndAutoStart();
        var b = byId('crBanner');
        if (b) b.innerHTML = '\u2139\ufe0f \u73a9\u5bb6 [' + esc(sender) + '] \u5df2\u79bb\u5f00\u623f\u95f4';
      }
      return;
    }
    if (kind === 'playerReady' || kind === 'readyState' || kind === 'toggleReady') {
      var rFlag = !!(msg.ready || msg.isReady);
      addOrUpdatePeer(sender, msg.senderCharId || 2, typeof msg.senderQQCoins === 'number' ? msg.senderQQCoins : undefined, rFlag);
      W.renderCRSeats();
      checkAllSeatsReadyAndAutoStart();
      return;
    }
    if (kind === 'returnToLobby' && !W.crIsHost) {
      clearAllGameTimers();
      hideSettlementModal();
      if (typeof W.callNative === 'function') W.callNative('orientation?mode=portrait');
      byId('modalCardRoom').className = 'modal-mask open';
      byId('crTableView').style.display = 'none';
      byId('crLobbyView').style.display = 'block';
      ddz.phase = 'lobby';
      mj.phase = 'lobby';
      rmk.phase = 'lobby';
      W.crOpts.curRound = 1;
      crMatchSession.finalSettled = false;
      resetAllReadyStates(false);
      W.renderCRSeats();
      return;
    }
    if (kind === 'legacySyncRequest' && W.crIsHost) {
      var hostAnte = getStake();
      var hostCap = getCapMultiplier();
      sendCRPacket({
        kind: 'roomRoster',
        roomCode: wireRoomCodeForGame(W.crGame),
        senderPeerName: getMyNick(),
        senderCharId: myCharId(),
        senderQQCoins: getMyCoins(),
        ante: hostAnte,
        coinAnte: hostAnte,
        maxMultiplier: hostCap,
        capMultiplier: hostCap,
        totalRounds: W.crOpts.rounds,
        turnTimeLimit: W.crOpts.timer,
        roomPeers: [{ name: getMyNick(), charId: myCharId(), coins: getMyCoins(), ready: !!W.crMyReady }].concat(W.crPeers)
      });
      if (isCardTableVisible()) broadcastStateSync(W.crGame);
      return;
    }
    if (kind === 'syncRules' || kind === 'fullState') {
      if (!W.crIsHost) {
        applySyncedRoomRules(msg);
        W.renderCRSeats();
      }
      if (kind === 'syncRules') return;
    }
    if (kind === 'joinRequest') {
      var peerReady = (typeof msg.ready === 'boolean') ? msg.ready : undefined;
      addOrUpdatePeer(sender, msg.senderCharId || 2, typeof msg.senderQQCoins === 'number' ? msg.senderQQCoins : AI_DEFAULT_COINS, peerReady);
      W.renderCRSeats();
      if (W.crIsHost) {
        var joinAnte = getStake();
        var joinCap = getCapMultiplier();
        sendCRPacket({
          kind: 'roomRoster',
          roomCode: wireRoomCodeForGame(W.crGame),
          senderPeerName: getMyNick(),
          senderCharId: myCharId(),
          senderQQCoins: getMyCoins(),
          ante: joinAnte,
          coinAnte: joinAnte,
          maxMultiplier: joinCap,
          capMultiplier: joinCap,
          totalRounds: W.crOpts.rounds,
          turnTimeLimit: W.crOpts.timer,
          roomPeers: [{ name: getMyNick(), charId: myCharId(), coins: getMyCoins(), ready: !!W.crMyReady }].concat(W.crPeers)
        });
        if (isCardTableVisible()) broadcastStateSync(W.crGame);
      }
      if (!msg.reconnect) {
        var b2 = byId('crBanner');
        if (b2) b2.innerHTML = '\ud83c\udf89 \u73a9\u5bb6 [' + esc(sender) + '] \u5df2\u52a0\u5165\u623f\u95f4\uff08\u5f53\u524d ' + (W.crPeers.length + 1) + ' \u540d\u771f\u4eba\uff09';
      }
      checkAllSeatsReadyAndAutoStart();
      return;
    }
    if (kind === 'roomRoster' && msg.roomPeers && msg.roomPeers.length) {
      var prevReadyMap = {};
      for (var pr = 0; pr < W.crPeers.length; pr++) prevReadyMap[W.crPeers[pr].name] = !!W.crPeers[pr].ready;
      W.crPeers = [];
      for (var r = 0; r < msg.roomPeers.length; r++) {
        var rp = msg.roomPeers[r];
        if (rp && rp.name && rp.name !== getMyNick()) {
          var rVal = (typeof rp.ready === 'boolean') ? rp.ready : !!prevReadyMap[rp.name];
          addOrUpdatePeer(rp.name, rp.charId, rp.coins, rVal);
        }
      }
      applySyncedRoomRules(msg);
      W.renderCRSeats();
      checkAllSeatsReadyAndAutoStart();
      return;
    }
    if (kind === 'roomAck' && msg.roster && msg.roster.length) {
      for (var a = 0; a < msg.roster.length; a++) {
        var m = msg.roster[a];
        var nm = m.nick || m.peerId;
        if (nm && nm !== getMyNick()) addOrUpdatePeer(nm, 2, AI_DEFAULT_COINS);
      }
      W.renderCRSeats();
      return;
    }
    if (kind === 'coinSettlement' && msg.deltas && isMatchActiveNow()) {
      applySyncedRoomRules(msg);
      var g = getActiveGameObj();
      if (g && !g.settled) {
        g.settled = true;
        var myD = msg.deltas[getMyNick()];
        if (typeof myD === 'number' && myD !== 0) applyMyCoinDelta(myD);
      }
      return;
    }
    if (kind === 'legacyStateSync' && msg.state && !W.crIsHost) {
      applySyncedRoomRules(msg);
      applyRemoteStateSync(msg.game, msg.state);
      return;
    }
    if (kind === 'legacyAction' && W.crIsHost && isMatchActiveNow()) {
      applyRemotePeerAction(msg.game, sender, msg.action, msg.payload);
      return;
    }
  }

  function broadcastStateSync(gameIdx) {
    if (!W.crIsHost || W.crPeers.length === 0) return;
    var ante = getStake();
    var cap = getCapMultiplier();
    var st = null;
    if (gameIdx === 0) {
      st = {
        phase: ddz.phase, seats: ddz.seats, hole: ddz.hole,
        currentTurn: ddz.currentTurn, highestBid: ddz.highestBid,
        highestBidder: ddz.highestBidder, bidsCount: ddz.bidsCount,
        multiplier: ddz.multiplier, rawMultiplier: ddz.rawMultiplier,
        landlordPlays: ddz.landlordPlays, peasantPlays: ddz.peasantPlays,
        isSpring: ddz.isSpring, isAntiSpring: ddz.isAntiSpring,
        lastValid: ddz.lastValid,
        lastPlaySeat: ddz.lastPlaySeat, winnerSeat: ddz.winnerSeat,
        status: ddz.status, settled: ddz.settled, multiHumanMatch: ddz.multiHumanMatch,
        ante: ante, coinAnte: ante, maxMultiplier: cap, capMultiplier: cap,
        curRound: W.crOpts.curRound, rounds: W.crOpts.rounds, matchSession: crMatchSession
      };
    } else if (gameIdx === 1) {
      st = {
        phase: mj.phase, seats: mj.seats, wallLen: mj.wall.length,
        currentTurn: mj.currentTurn, drawnTileId: mj.drawnTileId,
        pendingClaim: mj.pendingClaim, winnerSeat: mj.winnerSeat,
        winReason: mj.winReason, horseTiles: mj.horseTiles,
        hitHorseIds: mj.hitHorseIds, status: mj.status,
        multiplier: mj.multiplier, rawMultiplier: mj.rawMultiplier,
        settled: mj.settled, multiHumanMatch: mj.multiHumanMatch,
        ante: ante, coinAnte: ante, maxMultiplier: cap, capMultiplier: cap,
        curRound: W.crOpts.curRound, rounds: W.crOpts.rounds, matchSession: crMatchSession
      };
    } else if (gameIdx === 2) {
      st = {
        phase: rmk.phase, seats: rmk.seats, deckLen: rmk.deck.length,
        melds: rmk.melds, currentTurn: rmk.currentTurn, status: rmk.status,
        settled: rmk.settled, multiHumanMatch: rmk.multiHumanMatch,
        ante: ante, coinAnte: ante,
        curRound: W.crOpts.curRound, rounds: W.crOpts.rounds, matchSession: crMatchSession
      };
    }
    if (st) {
      sendCRPacket({
        kind: 'legacyStateSync',
        game: gameIdx,
        roomCode: wireRoomCodeForGame(gameIdx),
        senderPeerName: getMyNick(),
        ante: ante,
        coinAnte: ante,
        maxMultiplier: cap,
        capMultiplier: cap,
        state: st
      });
    }
  }

  function applyRemoteStateSync(gameIdx, st) {
    if (!st || !st.seats) return;
    W.crGame = gameIdx;
    applySyncedRoomRules(st);
    if (typeof st.curRound === 'number' && st.curRound > 0) W.crOpts.curRound = st.curRound;
    if (typeof st.rounds === 'number' && st.rounds >= 0) W.crOpts.rounds = st.rounds;
    if (st.matchSession && typeof st.matchSession === 'object') {
      crMatchSession = st.matchSession;
    }
    if (!isCardTableVisible()) {
      if (typeof W.callNative === 'function') W.callNative('orientation?mode=landscape');
      notifyNativeGameRoomState(true);
      var modal = byId('modalCardRoom');
      if (modal) modal.className = 'modal-mask open cr-landscape' + (gameIdx === 2 ? ' cr-rmk-theme' : '');
      if (byId('crLobbyView')) byId('crLobbyView').style.display = 'none';
      if (byId('crTableView')) byId('crTableView').style.display = 'block';
      if (byId('gameDDZ')) byId('gameDDZ').style.display = (gameIdx === 0) ? 'block' : 'none';
      if (byId('gameMJ')) byId('gameMJ').style.display = (gameIdx === 1) ? 'block' : 'none';
      if (byId('gameRMK')) byId('gameRMK').style.display = (gameIdx === 2) ? 'block' : 'none';
      updateTableHeaderCoins();
    }
    var myName = getMyNick();
    var myIdx = 0;
    for (var i = 0; i < st.seats.length; i++) {
      st.seats[i].isMe = (!st.seats[i].isAI && st.seats[i].peerName === myName);
      if (st.seats[i].isMe) myIdx = i;
    }
    if (gameIdx === 0) {
      ddz.phase = st.phase; ddz.seats = st.seats; ddz.mySeatIndex = myIdx;
      ddz.hole = st.hole || []; ddz.currentTurn = st.currentTurn;
      ddz.highestBid = st.highestBid || 0; ddz.highestBidder = st.highestBidder;
      ddz.bidsCount = st.bidsCount || 0; ddz.multiplier = st.multiplier || 1;
      ddz.rawMultiplier = st.rawMultiplier || ddz.multiplier;
      ddz.landlordPlays = st.landlordPlays || 0; ddz.peasantPlays = st.peasantPlays || 0;
      ddz.isSpring = !!st.isSpring; ddz.isAntiSpring = !!st.isAntiSpring;
      ddz.lastValid = st.lastValid || null; ddz.lastPlaySeat = st.lastPlaySeat;
      ddz.winnerSeat = st.winnerSeat; ddz.status = st.status || '';
      ddz.settled = !!st.settled; ddz.multiHumanMatch = !!st.multiHumanMatch;
      ddzRender();
      if (st.phase === 'over' && crMatchSession.finalSettled) {
        showFinalMatchSettlementModal(t3('\u6597\u5730\u4e3b\u7ec8\u5c40', '\u9b25\u5730\u4e3b\u7d42\u5c40', 'Doudizhu Final'), ddz.status, ddz.seats, ddz.multiHumanMatch, null);
      }
    } else if (gameIdx === 1) {
      mj.phase = st.phase; mj.seats = st.seats; mj.mySeatIndex = myIdx;
      mj.wall = new Array(st.wallLen || 0);
      mj.currentTurn = st.currentTurn; mj.drawnTileId = st.drawnTileId || null;
      mj.pendingClaim = st.pendingClaim || null; mj.winnerSeat = st.winnerSeat;
      mj.winReason = st.winReason || ''; mj.horseTiles = st.horseTiles || [];
      mj.hitHorseIds = st.hitHorseIds || {}; mj.status = st.status || '';
      mj.multiplier = st.multiplier || 1; mj.rawMultiplier = st.rawMultiplier || mj.multiplier;
      mj.settled = !!st.settled; mj.multiHumanMatch = !!st.multiHumanMatch;
      mjRender();
      if (st.phase === 'over' && crMatchSession.finalSettled) {
        showFinalMatchSettlementModal(t3('\u5e7f\u4e1c\u9ebb\u5c06\u7ec8\u5c40', '\u5ee3\u6771\u9ebb\u96c0\u7d42\u5c40', 'Mahjong Final'), mj.status, mj.seats, mj.multiHumanMatch, null);
      }
    } else if (gameIdx === 2) {
      rmk.phase = st.phase; rmk.seats = st.seats; rmk.mySeatIndex = myIdx;
      rmk.deck = new Array(st.deckLen || 0);
      rmk.melds = st.melds || []; rmk.currentTurn = st.currentTurn;
      rmk.status = st.status || ''; rmk.settled = !!st.settled;
      rmk.multiHumanMatch = !!st.multiHumanMatch;
      rmkRender();
      if (st.phase === 'over' && crMatchSession.finalSettled) {
        showFinalMatchSettlementModal(t3('\u62c9\u5bc6\u7ec8\u5c40', '\u62c9\u5bc6\u7d42\u5c40', 'Rummikub Final'), rmk.status, rmk.seats, rmk.multiHumanMatch, null);
      }
    }
  }

  function applyRemotePeerAction(gameIdx, peerName, action, payload) {
    var g = gameIdx === 0 ? ddz : (gameIdx === 1 ? mj : rmk);
    var sIdx = -1;
    for (var i = 0; i < g.seats.length; i++) {
      if (!g.seats[i].isAI && g.seats[i].peerName === peerName) { sIdx = i; break; }
    }
    if (sIdx < 0) return;
    if (gameIdx === 0) {
      if (action === 'bid') ddzExecuteBid(sIdx, payload.score || 0);
      else if (action === 'pass') ddzExecutePass(sIdx);
      else if (action === 'play' && payload.cardIds) {
        var chosen = [];
        for (var c = 0; c < ddz.seats[sIdx].hand.length; c++) {
          if (payload.cardIds.indexOf(ddz.seats[sIdx].hand[c].id) >= 0) chosen.push(ddz.seats[sIdx].hand[c]);
        }
        var cls = ddzClassify(chosen);
        var target = (ddz.lastPlaySeat === sIdx || ddz.lastPlaySeat === -1) ? null : ddz.lastValid;
        if (cls && ddzCanBeat(cls, target)) ddzExecutePlay(sIdx, chosen, cls);
      }
    } else if (gameIdx === 1) {
      if (action === 'discard' && payload.tileId) mjExecuteDiscard(sIdx, payload.tileId);
      else if (action === 'claim' && payload.act) mjHandleClaimResponse(sIdx, payload.act);
      else if (action === 'hu' && mj.currentTurn === sIdx && mjCanWin(mj.seats[sIdx].hand, mj.seats[sIdx].melds.length, null)) mjExecuteWin(sIdx);
    } else if (gameIdx === 2) {
      if (action === 'draw') rmkExecuteDrawAndNext(sIdx);
    }
  }

  function connectCRRoom(role, code, isReconnect) {
    if (isReconnect) {
      closeWsSocketOnly();
    } else {
      W.stopCRNet();
      W.crWsRetryCount = 0;
    }
    W.crManualDisconnect = false;
    W.crSavedRoomCode = code;
    var nick = getMyNick();
    if (W.crConnMode === 'p2p') {
      var svc = (W.crGame === 0) ? 'htt-ddz-v1' : (W.crGame === 1 ? 'htt-mj-v1' : 'htt-rmk-v1');
      notifyNativeGameRoomState(true);
      if (typeof W.callNative === 'function') {
        W.callNative('p2pstart?payload=' + encodeURIComponent(JSON.stringify({ mode: role, service: svc, nick: nick, room: code })));
      }
      byId('crBanner').innerHTML = (role === 'host' ? '\u5df2\u521b\u5efa\u9762\u5bf9\u9762\u623f\u95f4 [' : '\u6b63\u5728\u626b\u63cf\u52a0\u5165\u9762\u5bf9\u9762\u623f\u95f4 [') + esc(code) + ']...';
      return;
    }

    var wsUrl = (byId('crWsUrl').value || 'wss://<VPS_DOMAIN>/ddz').replace(/^\s+|\s+$/g, '');
    if (wsUrl.indexOf('<VPS_DOMAIN>') >= 0) {
      byId('crBanner').innerHTML = '\u5f53\u524d\u672a\u914d\u7f6e\u5728\u7ebf\u8054\u673a\u57df\u540d\uff0c\u53ef\u76f4\u63a5\u70b9\u51fb\u4e0b\u65b9\u3010\u51c6\u5907\u3011\u4e0e AI \u5bf9\u5c40\uff0c\u6216\u586b\u5199\u670d\u52a1\u5668\u5730\u5740\u266a';
      return;
    }
    if (wsUrl.indexOf('://') < 0) wsUrl = 'wss://' + wsUrl + '/ddz';
    byId('crWsUrl').value = wsUrl;
    if (typeof W.saveCRWsUrl === 'function') W.saveCRWsUrl();
    if (typeof W.persistQQBindingState === 'function') W.persistQQBindingState();
    var isLan = (wsUrl.indexOf('://192.168.') >= 0 || wsUrl.indexOf('://10.') >= 0 || wsUrl.indexOf('://172.') >= 0);
    if (!isLan && !isQQBound()) {
      byId('crBanner').innerHTML = '\u8fdc\u7a0b\u5728\u7ebf\u670d\u52a1\u5668\u8054\u673a\u9700\u5148\u70b9\u51fb\u53f3\u4e0a\u89d2\u3010\u7ed1\u5b9aQQ\u3011\uff01\u672a\u7ed1\u5b9a\u53ef\u76f4\u63a5\u70b9\u51fb\u3010\u51c6\u5907\u3011\u8fdb\u5165 AI \u7ec3\u4e60\u5c40\u3002';
      return;
    }
    notifyNativeGameRoomState(true);
    try {
      var ws = new WebSocket(wsUrl);
      W.crWS = ws;
      ws.onopen = function () {
        if (W.crWS !== ws) return;
        W.crRoomActive = true;
        W.crWsRetryCount = 0;
        W.crLastPongAt = Date.now();
        if (crDisconnectGraceTimer) { clearTimeout(crDisconnectGraceTimer); crDisconnectGraceTimer = null; }
        sendCRPacket({
          kind: 'joinRequest',
          roomCode: wireRoomCodeForGame(W.crGame),
          senderPeerName: nick,
          senderCharId: myCharId(),
          qqToken: (W.qqState && W.qqState.token) ? W.qqState.token : null,
          senderQQCoins: getMyCoins(),
          ready: !!W.crMyReady,
          reconnect: !!isReconnect
        });
        if ((isReconnect || isCardTableVisible()) && !W.crIsHost) {
          sendCRPacket({ kind: 'legacySyncRequest', game: W.crGame, roomCode: wireRoomCodeForGame(W.crGame), senderPeerName: nick });
        }
        if (W.crWsPingTimer) clearInterval(W.crWsPingTimer);
        W.crWsPingTimer = setInterval(function () {
          if (W.crWS && W.crWS.readyState === 1) {
            sendCRPacket({ kind: 'convoy_ping', t: Date.now(), roomCode: wireRoomCodeForGame(W.crGame) });
          }
        }, 20000);
        if (!isReconnect) {
          byId('crBanner').innerHTML = '\u2705 \u5df2\u8fde\u63a5\u5728\u7ebf\u623f\u95f4 [' + esc(code) + '] \u00b7 \u70b9\u51fb\u4e0b\u65b9\u3010\u51c6\u5907\u3011\uff0c\u5168\u5458\u51c6\u5907\u540e\u81ea\u52a8\u5f00\u5c40\uff01';
        }
      };
      ws.onmessage = function (ev) {
        if (W.crWS !== ws) return;
        try {
          var obj = JSON.parse(ev.data);
          handleIncomingCRPacket(obj);
        } catch (e) {}
      };
      ws.onclose = function () {
        if (W.crWS !== ws) return;
        W.crRoomActive = false;
        if (W.crWsPingTimer) { clearInterval(W.crWsPingTimer); W.crWsPingTimer = null; }
        // Silent reconnect with exponential backoff + 4.5s grace window before surfacing disconnect notice!
        if (!W.crManualDisconnect && W.crConnMode === 'online' && W.crSavedRoomCode) {
          if (!crDisconnectGraceTimer) {
            crDisconnectGraceTimer = setTimeout(function () {
              crDisconnectGraceTimer = null;
              if (!W.crRoomActive && !W.crManualDisconnect && W.crSavedRoomCode && !isCardTableVisible()) {
                var b = byId('crBanner');
                if (b) b.innerHTML = '\u7f51\u7edc\u6ce2\u52a8\uff0c\u6b63\u5728\u81ea\u52a8\u91cd\u8fde\u623f\u95f4 [' + esc(W.crSavedRoomCode) + ']...';
              }
            }, 4500);
          }
          if (W.crWsRetryCount < 30) {
            W.crWsRetryCount++;
            var delay = Math.min(15000, Math.round(1100 * Math.pow(1.45, Math.min(W.crWsRetryCount - 1, 6))));
            if (W.crWsRetryTimer) clearTimeout(W.crWsRetryTimer);
            W.crWsRetryTimer = setTimeout(function () {
              W.crWsRetryTimer = null;
              if (!W.crManualDisconnect && W.crConnMode === 'online' && W.crSavedRoomCode) {
                connectCRRoom(W.crIsHost ? 'host' : 'join', W.crSavedRoomCode, true);
              }
            }, delay);
          }
        }
      };
      ws.onerror = function () {
        if (W.crWS !== ws) return;
        W.crRoomActive = false;
        // Do NOT immediately flash disconnect banner on brief background switch; let onclose grace timer handle it!
        if (!isReconnect && !W.crSavedRoomCode) {
          byId('crBanner').innerHTML = '\u5728\u7ebf\u670d\u52a1\u5668\u8fde\u63a5\u5931\u8d25\uff0c\u53ef\u76f4\u63a5\u70b9\u51fb\u3010\u51c6\u5907\u3011\u4e0e\u8f7b\u97f3 AI \u7545\u73a9\uff01';
        }
      };
    } catch (e) {
      if (!isReconnect) {
        byId('crBanner').innerHTML = '\u5f53\u524d\u7cfb\u7edf WebSocket \u53d7\u9650\uff0c\u53ef\u76f4\u63a5\u70b9\u51fb\u3010\u51c6\u5907\u3011\u4e0e\u8f7b\u97f3 AI \u5bf9\u5c40\uff01';
      }
    }
  }

  W.onP2PEvent = function (ev, info) {
    if (ev === 'connected') {
      addOrUpdatePeer(info, 2, AI_DEFAULT_COINS, false);
      W.crRoomActive = true;
      W.renderCRSeats();
      byId('crBanner').innerHTML = '\u2705 \u9762\u5bf9\u9762\u8054\u673a\u5df2\u52a0\u5165\u73a9\u5bb6\uff1a' + esc(info);
      sendCRPacket({
        kind: 'joinRequest',
        roomCode: wireRoomCodeForGame(W.crGame),
        senderPeerName: getMyNick(),
        senderCharId: myCharId(),
        senderQQCoins: getMyCoins(),
        ready: !!W.crMyReady
      });
    } else if (ev === 'disconnected') {
      removePeerByName(info);
      if (isMatchActiveNow()) {
        handleRemoteForfeit(info, null);
      } else {
        W.renderCRSeats();
        byId('crBanner').innerHTML = '\u2139\ufe0f \u9762\u5bf9\u9762\u73a9\u5bb6\u5df2\u65ad\u5f00\uff1a' + esc(info);
      }
    } else {
      byId('crBanner').innerHTML = 'P2P \u72b6\u6001\uff1a' + esc(ev) + ' (' + esc(info) + ')';
    }
  };
  W.onP2PMessage = function (raw) {
    try {
      var obj = JSON.parse(raw);
      handleIncomingCRPacket(obj);
    } catch (e) {}
  };

  // ==================== SHARED TURN TIMER & SETTLEMENT MODAL ====================
  function startTurnTimer(limitSec, onTimeout) {
    if (W.crTurnTimer) { clearInterval(W.crTurnTimer); W.crTurnTimer = null; }
    var lim = (typeof limitSec === 'number') ? limitSec : (W.crOpts.timer || 0);
    if (!lim || lim <= 0) {
      W.crTurnSec = 0;
      updateTurnTimerDisplays();
      return;
    }
    W.crTurnSec = lim;
    updateTurnTimerDisplays();
    W.crTurnTimer = setInterval(function () {
      if (W.crTurnSec > 0) W.crTurnSec--;
      updateTurnTimerDisplays();
      if (W.crTurnSec <= 0) {
        clearInterval(W.crTurnTimer);
        W.crTurnTimer = null;
        if (typeof onTimeout === 'function') onTimeout();
      }
    }, 1000);
  }

  function updateTurnTimerDisplays() {
    var s = W.crTurnSec;
    var urgent = (W.crOpts.timer > 0 && s > 0 && s <= 5);
    var ddzT = byId('ddzTimerPill');
    if (ddzT) {
      ddzT.innerHTML = W.crOpts.timer > 0 ? ('\u23f1' + s + 's') : '\u23f1\u221e';
      ddzT.style.color = urgent ? '#ff6b6b' : '#fad048';
    }
    var mjT = byId('mjTimerPill');
    if (mjT) {
      mjT.innerHTML = W.crOpts.timer > 0 ? ('\u23f1' + s + 's') : '\u23f1\u221e';
      mjT.style.color = urgent ? '#ff6b6b' : '#6df2a3';
    }
    var mjC = byId('mjCompassSec');
    if (mjC) {
      mjC.innerHTML = W.crOpts.timer > 0 ? String(s) : '\u221e';
      mjC.style.color = urgent ? '#ff6b6b' : '#67e8f9';
    }
    var rmkC = byId('rmkTurnClock');
    if (rmkC) {
      rmkC.innerHTML = String(s > 0 ? s : '\u221e');
      rmkC.style.color = (s > 0 && s <= 10) ? '#ff6b6b' : '#ffffff';
    }
  }

  function resetMatchSession() {
    crMatchSession = { totals: {}, wins: {}, roundsPlayed: 0, finalSettled: false, seatMeta: {} };
    crLastFinalArgs = null;
  }
  function isCurrentRoundFinal() {
    return !!(W.crOpts.rounds > 0 && W.crOpts.curRound >= W.crOpts.rounds);
  }
  function recordRoundIntoSession(seats, winnerSeatIndices) {
    var winMap = {};
    var i;
    if (winnerSeatIndices) {
      for (i = 0; i < winnerSeatIndices.length; i++) winMap[winnerSeatIndices[i]] = true;
    }
    crMatchSession.roundsPlayed++;
    for (i = 0; i < seats.length; i++) {
      var s = seats[i];
      var key = s.peerName || ('seat_' + i);
      if (typeof crMatchSession.totals[key] !== 'number') crMatchSession.totals[key] = 0;
      if (typeof crMatchSession.wins[key] !== 'number') crMatchSession.wins[key] = 0;
      if (!s.isAI) {
        crMatchSession.totals[key] += (s.lastRoundCoinDelta || 0);
      } else {
        crMatchSession.totals[key] = 0;
      }
      if (winMap[i]) crMatchSession.wins[key]++;
      s.sessionCoinDelta = crMatchSession.totals[key];
      crMatchSession.seatMeta[key] = {
        name: s.name,
        charKey: s.charKey,
        isAI: !!s.isAI,
        isMe: !!s.isMe,
        coins: s.isAI ? AI_DEFAULT_COINS : (s.isMe ? getMyCoins() : (typeof s.coins === 'number' ? s.coins : AI_DEFAULT_COINS))
      };
    }
  }

  function configureSettleButtons(primaryText, primaryAction, primaryClass, secondaryText, secondaryAction) {
    var pBtn = byId('crSettlePrimaryBtn');
    var sBtn = byId('crSettleSecondaryBtn');
    if (pBtn) {
      pBtn.innerHTML = primaryText;
      pBtn.className = 'act-btn ' + (primaryClass || 'red');
      pBtn.onclick = function () { if (typeof W.playTap === 'function') W.playTap(); primaryAction(); };
    }
    if (sBtn) {
      sBtn.innerHTML = secondaryText;
      sBtn.className = 'act-btn gray';
      sBtn.onclick = function () { if (typeof W.playTap === 'function') W.playTap(); secondaryAction(); };
    }
  }

  function showSettlementModal(title, subtitle, seats, isMultiHuman, extraHtml, opts) {
    var mask = byId('crSettleMask');
    if (!mask) return;
    var isForfeit = !!(opts && opts.isForfeit);
    var roundTag = (!isForfeit && W.crOpts.rounds > 0)
      ? t3('\u7b2c ' + W.crOpts.curRound + '/' + W.crOpts.rounds + ' \u5c40 \u00b7 ', '\u7b2c ' + W.crOpts.curRound + '/' + W.crOpts.rounds + ' \u5c40 \u00b7 ', 'R' + W.crOpts.curRound + '/' + W.crOpts.rounds + ' \u00b7 ')
      : '';
    byId('crSettleTitle').innerHTML = roundTag + title;
    byId('crSettleSub').innerHTML = subtitle;
    var extra = byId('crSettleExtra');
    if (extra) {
      extra.innerHTML = extraHtml || '';
      extra.style.display = extraHtml ? 'block' : 'none';
    }
    var modeNote = isMultiHuman
      ? t3('\ud83c\udfc6 \u771f\u4eba\u91d1\u5e01\u7ed3\u7b97\uff08AI \u4fdd\u6301 1000 \u91d1\u5e01\u4e14\u4e0d\u53c2\u4e0e\u7ed3\u7b97\uff09', '\ud83c\udfc6 \u771f\u4eba\u91d1\u5e63\u7d50\u7b97\uff08AI \u4fdd\u6301 1000 \u91d1\u5e63\u4e14\u4e0d\u53c3\u8207\u7d50\u7b97\uff09', 'Real-Human Coin Settlement (AI stays 1000 & excluded)')
      : t3('\ud83e\udd16 \u5355\u4eba\u7ec3\u4e60\u5c40 \u00b7 \u91d1\u5e01\u4e0d\u6263\u4e0d\u52a0', '\ud83e\udd16 \u55ae\u4eba\u7df4\u7fd2\u5c40 \u00b7 \u91d1\u5e63\u4e0d\u6263\u4e0d\u52a0', 'Practice Match - Coins Unchanged');
    var ante = getStake();
    var cap = getCapMultiplier();
    var ruleLine = '';
    if (W.crGame === 0 || W.crGame === 1) {
      var curMult = (opts && typeof opts.multiplier === 'number') ? opts.multiplier : (W.crGame === 0 ? ddz.multiplier : mj.multiplier);
      var effM = applyCapMultiplier(curMult || 1);
      var unitC = ante * effM;
      ruleLine = '<div class="cr-settle-note" style="background:rgba(16,185,129,0.14);border-color:rgba(74,222,128,0.42);color:#bbf7d0;">' +
        t3(
          '\u5e95\u6ce8 ' + ante + ' ' + coinUnit() + ' \u00b7 \u500d\u6570 x' + effM + ' \u00b7 \u5c01\u9876 ' + formatCapText(cap) + ' \u00b7 \u5355\u500d ' + unitC + ' ' + coinUnit(),
          '\u5e95\u6ce8 ' + ante + ' ' + coinUnit() + ' \u00b7 \u500d\u6578 x' + effM + ' \u00b7 \u5c01\u9802 ' + formatCapText(cap) + ' \u00b7 \u55ae\u500d ' + unitC + ' ' + coinUnit(),
          'Ante ' + ante + ' ' + coinUnit() + ' \u00b7 Mult x' + effM + ' \u00b7 Cap ' + formatCapText(cap) + ' \u00b7 Unit ' + unitC
        ) + '</div>';
    }
    var rows = '<div class="cr-settle-note">' + modeNote + '</div>' + ruleLine;
    for (var i = 0; i < seats.length; i++) {
      var s = seats[i];
      var d = s.lastRoundCoinDelta || 0;
      var dCls = s.isAI ? 'ai' : (d > 0 ? 'pos' : (d < 0 ? 'neg' : 'zero'));
      var dLbl = s.isAI
        ? (isMultiHuman ? t3('AI \u4e0d\u7ed3\u7b97', 'AI \u4e0d\u7d50\u7b97', 'AI Exempt') : ('0 ' + coinUnit()))
        : deltaCoinText(d);
      var tag = '';
      if (W.crGame === 0) tag = s.isLandlord ? ' [\u5730\u4e3b]' : ' [\u519c\u6c11]';
      else if (W.crGame === 2) tag = ' (' + t3('\u4f59' + (s.hand ? s.hand.length : 0) + '\u5f20', '\u9918' + (s.hand ? s.hand.length : 0) + '\u5f35', (s.hand ? s.hand.length : 0) + ' left') + ')';
      rows += '<div class="cr-settle-row' + (s.isMe ? ' me' : '') + '">';
      rows += '<table style="width:100%;border-collapse:collapse;"><tr>';
      rows += '<td style="width:26px;"><img class="cr-settle-ava" src="sprites/' + s.charKey + '.png"></td>';
      rows += '<td style="text-align:left;padding-left:5px;"><div style="font-size:11px;font-weight:bold;color:#fff;">' + esc(s.name) + tag + '</div>';
      rows += '<div style="font-size:9.5px;color:#ffe49c;">' + seatCoinText(s, false) + '</div></td>';
      rows += '<td style="text-align:right;white-space:nowrap;"><span class="cr-delta ' + dCls + '">' + dLbl + '</span></td>';
      rows += '</tr></table></div>';
    }
    byId('crSettleRows').innerHTML = rows;
    if (isForfeit) {
      configureSettleButtons(
        t3('\u518d\u6765\u4e00\u5c40 (\u56de\u5230\u51c6\u5907)', '\u518d\u4f86\u4e00\u5c40 (\u56de\u5230\u6e96\u5099)', 'Play Again (Ready Lobby)'),
        W.crReturnToReadyFromFinal,
        'green',
        t3('\u9000\u51fa\u623f\u95f4', '\u9000\u51fa\u623f\u9593', 'Exit Room'),
        W.crExitRoomFromSettle
      );
    } else {
      var nextLabel = W.crOpts.rounds > 0
        ? t3('\u25b6 \u4e0b\u4e00\u5c40 (\u7b2c' + (W.crOpts.curRound + 1) + '/' + W.crOpts.rounds + '\u5c40)', '\u25b6 \u4e0b\u4e00\u5c40 (\u7b2c' + (W.crOpts.curRound + 1) + '/' + W.crOpts.rounds + '\u5c40)', 'Next Round (' + (W.crOpts.curRound + 1) + '/' + W.crOpts.rounds + ')')
        : t3('\u25b6 \u518d\u6765\u4e00\u5c40', '\u25b6 \u518d\u4f86\u4e00\u5c40', 'Next Round');
      configureSettleButtons(
        nextLabel,
        W.crPlayAgainFromSettle,
        'red',
        t3('\u9000\u51fa\u623f\u95f4', '\u9000\u51fa\u623f\u9593', 'Exit Room'),
        W.crExitRoomFromSettle
      );
    }
    mask.style.display = 'block';
  }

  function showFinalMatchSettlementModal(roundTitle, roundSub, seats, isMultiHuman, extraHtml) {
    var mask = byId('crSettleMask');
    if (!mask) return;
    crMatchSession.finalSettled = true;
    crLastFinalArgs = { roundTitle: roundTitle, roundSub: roundSub, seats: seats, isMultiHuman: isMultiHuman, extraHtml: extraHtml };
    var totalR = W.crOpts.rounds || crMatchSession.roundsPlayed || 3;

    // Build ranked final scoreboard (real-human coin summary excluding AI; AI stays 1000 default coins)
    var ranked = [];
    for (var i = 0; i < seats.length; i++) {
      var s = seats[i];
      var key = s.peerName || ('seat_' + i);
      var totDelta = s.isAI ? 0 : (typeof crMatchSession.totals[key] === 'number' ? crMatchSession.totals[key] : (s.sessionCoinDelta || 0));
      var wCnt = typeof crMatchSession.wins[key] === 'number' ? crMatchSession.wins[key] : 0;
      ranked.push({
        seat: s,
        totalDelta: totDelta,
        wins: wCnt,
        sortCoins: s.isAI ? 0 : totDelta
      });
    }
    ranked.sort(function (a, b) {
      if (b.sortCoins !== a.sortCoins) return b.sortCoins - a.sortCoins;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (a.seat.isAI !== b.seat.isAI) return a.seat.isAI ? 1 : -1;
      return a.seat.id - b.seat.id;
    });

    var champ = ranked.length > 0 ? ranked[0].seat.name : '';
    byId('crSettleTitle').innerHTML = t3(
      '\ud83c\udfc6 ' + totalR + '\u5c40\u603b\u7ed3\u7b97 \u00b7 \u7ec8\u5c40\u699c\u5355',
      '\ud83c\udfc6 ' + totalR + '\u5c40\u7e3d\u7d50\u7b97 \u00b7 \u7d42\u5c40\u699c\u55ae',
      totalR + '-Round Final Match Settlement'
    );
    byId('crSettleSub').innerHTML = esc(roundTitle) + ' \u00b7 ' + esc(roundSub) +
      (champ ? ('<br><b style="color:#fde047;">' + t3('\u672c\u573a\u51a0\u519b\uff1a', '\u672c\u5834\u51a0\u8ecd\uff1a', 'Match Champion: ') + esc(champ) + '</b>') : '');

    var extra = byId('crSettleExtra');
    if (extra) {
      extra.innerHTML = extraHtml || '';
      extra.style.display = extraHtml ? 'block' : 'none';
    }

    var modeNote = isMultiHuman
      ? t3('\ud83c\udfc6 ' + totalR + '\u5c40\u771f\u4eba\u91d1\u5e01\u603b\u7ed3\u7b97\uff08AI \u4fdd\u6301 1000 \u9ed8\u8ba4\u91d1\u5e01\u4e14\u4e0d\u53c2\u4e0e\u7ed3\u7b97\uff09', '\ud83c\udfc6 ' + totalR + '\u5c40\u771f\u4eba\u91d1\u5e63\u7e3d\u7d50\u7b97\uff08AI \u4fdd\u6301 1000 \u9810\u8a2d\u91d1\u5e63\u4e14\u4e0d\u53c3\u8207\u7d50\u7b97\uff09', totalR + '-Round Real-Human Coin Summary (AI stays 1000 & excluded)')
      : t3('\ud83e\udd16 ' + totalR + '\u5c40\u7ec3\u4e60\u8d5b\u5df2\u5b8c\u7ed3 \u00b7 \u91d1\u5e01\u4e0d\u6263\u4e0d\u52a0\uff08AI \u4fdd\u6301 1000 \u91d1\u5e01\uff09', '\ud83e\udd16 ' + totalR + '\u5c40\u7df4\u7fd2\u8cfd\u5df2\u5b8c\u7d50 \u00b7 \u91d1\u5e63\u4e0d\u6263\u4e0d\u52a0\uff08AI \u4fdd\u6301 1000 \u91d1\u5e63\uff09', totalR + '-Round Practice Complete (AI stays 1000 coins)');
    var finalRuleNote = (W.crGame === 0 || W.crGame === 1)
      ? ('<div class="cr-settle-note" style="background:rgba(16,185,129,0.14);border-color:rgba(74,222,128,0.42);color:#bbf7d0;">' + formatRuleSummaryText() + '</div>')
      : '';
    var rows = '<div class="cr-settle-note">' + modeNote + '</div>' + finalRuleNote;
    for (var r = 0; r < ranked.length; r++) {
      var item = ranked[r];
      var s2 = item.seat;
      var rkCls = r === 0 ? 'cr-rank-1' : (r === 1 ? 'cr-rank-2' : (r === 2 ? 'cr-rank-3' : 'cr-rank-n'));
      var rkTxt = r === 0 ? '\ud83e\udd47 1' : (r === 1 ? '\ud83e\udd48 2' : (r === 2 ? '\ud83e\udd49 3' : String(r + 1)));
      var td = item.totalDelta;
      var dCls = s2.isAI ? 'ai' : (td > 0 ? 'pos' : (td < 0 ? 'neg' : 'zero'));
      var dLbl = s2.isAI
        ? (isMultiHuman ? t3('AI \u4e0d\u7ed3\u7b97', 'AI \u4e0d\u7d50\u7b97', 'AI Exempt') : ('0 ' + coinUnit()))
        : (t3('\u7d2f\u8ba1 ', '\u7d2f\u8a08 ', 'Total ') + deltaCoinText(td));
      rows += '<div class="cr-settle-row' + (s2.isMe ? ' me' : '') + '">';
      rows += '<table style="width:100%;border-collapse:collapse;"><tr>';
      rows += '<td style="width:32px;text-align:center;"><span class="cr-rank-badge ' + rkCls + '">' + rkTxt + '</span></td>';
      rows += '<td style="width:26px;"><img class="cr-settle-ava" src="sprites/' + s2.charKey + '.png"></td>';
      rows += '<td style="text-align:left;padding-left:5px;"><div style="font-size:11px;font-weight:bold;color:#fff;">' + esc(s2.name) + ' <span style="font-size:9px;color:#86efac;">(' + t3('\u80dc' + item.wins + '\u5c40', '\u52dd' + item.wins + '\u5c40', item.wins + 'W') + ')</span></div>';
      rows += '<div style="font-size:9.5px;color:#ffe49c;">' + seatCoinText(s2, false) + '</div></td>';
      rows += '<td style="text-align:right;white-space:nowrap;"><span class="cr-delta ' + dCls + '">' + dLbl + '</span></td>';
      rows += '</tr></table></div>';
    }
    byId('crSettleRows').innerHTML = rows;

    // STOP on Final Match Settlement modal — NEVER wrap back to round 1 automatically!
    configureSettleButtons(
      t3('\u518d\u6765\u4e00\u5c40 (\u56de\u5230\u51c6\u5907)', '\u518d\u4f86\u4e00\u5c40 (\u56de\u5230\u6e96\u5099)', 'Play Again (Ready Lobby)'),
      W.crReturnToReadyFromFinal,
      'green',
      t3('\u9000\u51fa\u623f\u95f4', '\u9000\u51fa\u623f\u9593', 'Exit Room'),
      W.crExitRoomFromSettle
    );
    mask.style.display = 'block';
  }

  W.crReopenFinalSettle = function () {
    if (crLastFinalArgs) {
      showFinalMatchSettlementModal(
        crLastFinalArgs.roundTitle,
        crLastFinalArgs.roundSub,
        crLastFinalArgs.seats,
        crLastFinalArgs.isMultiHuman,
        crLastFinalArgs.extraHtml
      );
    } else {
      W.crReturnToReadyFromFinal();
    }
  };

  W.crReturnToReadyFromFinal = function () {
    clearAllGameTimers();
    hideSettlementModal();
    if (typeof W.callNative === 'function') W.callNative('orientation?mode=portrait');
    byId('modalCardRoom').className = 'modal-mask open';
    byId('crTableView').style.display = 'none';
    byId('crLobbyView').style.display = 'block';
    ddz.phase = 'lobby';
    mj.phase = 'lobby';
    rmk.phase = 'lobby';
    W.crOpts.curRound = 1;
    resetMatchSession();
    resetAllReadyStates(true);
    if (W.crIsHost && W.crPeers.length > 0) {
      sendCRPacket({ kind: 'returnToLobby', roomCode: wireRoomCodeForGame(W.crGame), senderPeerName: getMyNick() });
    }
    notifyNativeGameRoomState(W.crRoomActive || (!!W.crSavedRoomCode && !W.crManualDisconnect));
    W.renderCRSeats();
  };

  W.crExitRoomFromSettle = function () {
    clearAllGameTimers();
    hideSettlementModal();
    W.stopCRNet();
    if (typeof W.callNative === 'function') W.callNative('orientation?mode=portrait');
    byId('modalCardRoom').className = 'modal-mask open';
    byId('crTableView').style.display = 'none';
    byId('crLobbyView').style.display = 'block';
    ddz.phase = 'lobby';
    mj.phase = 'lobby';
    rmk.phase = 'lobby';
    W.crOpts.curRound = 1;
    resetMatchSession();
    W.renderCRSeats();
  };

  W.crPlayAgainFromSettle = function () {
    // NEVER wrap back to round 1 when final round (e.g., 3/3) has completed!
    if (crMatchSession.finalSettled || isCurrentRoundFinal()) {
      W.crReturnToReadyFromFinal();
      return;
    }
    hideSettlementModal();
    W.crOpts.curRound++;
    if (W.crGame === 0) ddzStart();
    else if (W.crGame === 1) mjStart();
    else rmkStart();
  };

  W.startSelectedCardGame = function () {
    if (crAutoStartTimer) { clearTimeout(crAutoStartTimer); crAutoStartTimer = null; }
    clearAllGameTimers();
    hideSettlementModal();
    W.crOpts.curRound = 1;
    resetMatchSession();
    notifyNativeGameRoomState(true);
    if (typeof W.callNative === 'function') W.callNative('orientation?mode=landscape');
    var modal = byId('modalCardRoom');
    modal.className = 'modal-mask open cr-landscape' + (W.crGame === 2 ? ' cr-rmk-theme' : '');
    byId('crLobbyView').style.display = 'none';
    byId('crTableView').style.display = 'block';
    byId('gameDDZ').style.display = (W.crGame === 0) ? 'block' : 'none';
    byId('gameMJ').style.display = (W.crGame === 1) ? 'block' : 'none';
    byId('gameRMK').style.display = (W.crGame === 2) ? 'block' : 'none';
    var titleEl = byId('crTableGameTitle');
    if (titleEl) {
      titleEl.innerHTML = W.crGame === 0
        ? t3('\u653e\u8bfe\u540e\u8336\u4f1a \u00b7 \u6597\u5730\u4e3b', '\u653e\u8ab2\u5f8c\u8336\u6703 \u00b7 \u9b25\u5730\u4e3b', 'HTT \u00b7 Doudizhu')
        : (W.crGame === 1
          ? t3('\u653e\u8bfe\u540e\u8336\u4f1a \u00b7 \u5e7f\u4e1c\u7ea2\u4e2d\u9ebb\u5c06', '\u653e\u8ab2\u5f8c\u8336\u6703 \u00b7 \u5ee3\u6771\u7d05\u4e2d\u9ebb\u96c0', 'HTT \u00b7 Hongzhong Mahjong')
          : t3('\u653e\u8bfe\u540e\u8336\u4f1a \u00b7 \u62c9\u5bc6\u6570\u5b57\u724c', '\u653e\u8ab2\u5f8c\u8336\u6703 \u00b7 \u62c9\u5bc6\u6578\u5b57\u724c', 'HTT \u00b7 Rummikub'));
    }
    updateTableHeaderCoins();
    if (W.crGame === 0) ddzStart();
    else if (W.crGame === 1) mjStart();
    else rmkStart();
  };

  W.toggleGameRule = function () {
    var b = byId('crRuleBox');
    if (!b) return;
    if (b.style.display === 'block') { b.style.display = 'none'; return; }
    var rulePrefix = '<b style="color:#fad048;">' + esc(formatRuleSummaryText()) + '</b><br>';
    b.innerHTML = rulePrefix + ((W.crGame === 0)
      ? t3('\u6597\u5730\u4e3b\u89c4\u5219\uff1a54\u5f20\u8f7b\u97f3\u6251\u514b\uff0c\u53eb\u5206(1/2/3\u5206)\u5b9a\u5730\u4e3b\uff0c\u70b8\u5f39/\u738b\u70b8/\u6625\u5929\u500d\u6570\u7ffb\u500d\uff0c\u6309\u300c\u5e95\u6ce8\u00d7\u500d\u6570\u300d\u7ed3\u7b97\u771f\u4eba\u91d1\u5e01\uff08\u5c01\u9876\u4e3a\u4e0d\u5c01\u9876\u65f6\u65e0\u4e0a\u9650\uff09\u3002AI \u9ed8\u8ba4 1000 \u91d1\u5e01\u4e14\u4e0d\u53c2\u4e0e\u7ed3\u7b97\u3002', '\u9b25\u5730\u4e3b\u898f\u5247\uff1a54\u5f35\u8f15\u97f3\u64b2\u514b\uff0c\u53eb\u5206(1/2/3\u5206)\u5b9a\u5730\u4e3b\uff0c\u70b8\u5f48/\u738b\u70b8/\u6625\u5929\u7ffb\u500d\uff0c\u6309\u300c\u5e95\u6ce8\u00d7\u500d\u6578\u300d\u7d50\u7b97\u771f\u4eba\u91d1\u5e63\u3002AI \u9810\u8a2d 1000 \u91d1\u5e63\u4e14\u4e0d\u53c3\u8207\u7d50\u7b97\u3002', 'Doudizhu: 54 K-ON cards, 1-3 pt bidding, bombs/rocket/spring double mult. Humans settle Ante \u00d7 Mult (uncapped when Unlimited). AI stays 1000 coins & excluded.')
      : (W.crGame === 1
        ? t3('\u5e7f\u4e1c\u7ea2\u4e2d\u9ebb\u5c06\uff1a\u4e07/\u6761/\u7b52/\u5b57\u724c + 4\u5f20\u7ea2\u4e2d(\u4e07\u80fd\u8d56\u5b50)\uff0c\u4e0d\u80fd\u5403\u3001\u53ef\u78b0\u6760\u3001\u53ea\u80fd\u81ea\u6478\u80e1\uff0c\u6709\u7ea2\u4e2d\u64784\u9a6c/\u65e0\u7ea2\u4e2d\u64786\u9a6c(1/5/9/\u7ea2\u4e2d\u4e2d\u9a6c)\uff0c\u6309\u300c\u5e95\u6ce8\u00d7\u500d\u6570\u300d\u7ed3\u7b97\u771f\u4eba\u91d1\u5e01\u3002AI \u9ed8\u8ba4 1000 \u91d1\u5e01\u4e14\u4e0d\u53c2\u4e0e\u7ed3\u7b97\u3002', '\u5ee3\u6771\u7d05\u4e2d\u9ebb\u96c0\uff1a\u7d05\u4e2d\u70ba\u842c\u80fd\u8cf4\u5b50\uff0c\u4e0d\u80fd\u4e0a\u3001\u53ef\u78b0\u69d3\u3001\u81ea\u6478\u7cca\u3001\u6709\u7d05\u4e2d4\u99ac/\u7121\u7d05\u4e2d6\u99ac\uff0c\u6309\u300c\u5e95\u6ce8\u00d7\u500d\u6578\u300d\u7d50\u7b97\u771f\u4eba\u91d1\u5e63\u3002AI \u9810\u8a2d 1000 \u91d1\u5e63\u4e14\u4e0d\u53c3\u8207\u7d50\u7b97\u3002', 'Hongzhong Mahjong: Red Dragon is wild, Pong/Kong allowed, Self-draw win + 4/6 Horse draw. Humans settle Ante \u00d7 Mult (uncapped when Unlimited). AI stays 1000 coins & excluded.')
        : t3('\u62c9\u5bc6\u6570\u5b57\u724c\uff1a106\u5f20\u8f7b\u97f3\u724c(4\u82721~13\u00d72 + 2\u6893\u55b5\u767e\u642d)\uff0c\u9996\u6b21\u7834\u51b0\u9700\u226530\u70b9\uff1b\u7834\u51b0\u540e\u53ef\u9009\u724c\u70b9\u51fb\u684c\u9762\u724c\u7ec4\u76f4\u63a5\u63a5\u724c\uff0c\u5148\u6e05\u7a7a\u624b\u724c\u83b7\u80dc\u3002', '\u62c9\u5bc6\u6578\u5b57\u724c\uff1a106\u5f35\u8f15\u97f3\u724c(4\u82721~13\u00d72 + 2\u767e\u642d)\uff0c\u9996\u6b21\u7834\u51b0\u9700\u226530\u9ede\uff1b\u7834\u51b0\u5f8c\u53ef\u9078\u724c\u9ede\u64ca\u684c\u9762\u724c\u7d44\u63a5\u724c\u3002', 'Rummikub: 106 K-ON tiles w/ 2 Jokers. 30pt icebreak; after icebreak tap a table meld to append selected tiles.')));
    b.style.display = 'block';
  };

  W.tileFallback = function (img) {
    if (!img || !img.parentNode) return;
    img.style.display = 'none';
    var next = img.nextSibling;
    if (next && next.style) next.style.display = 'block';
  };

  // ============================================================================
  // 1. DOUDIZHU ENGINE (1:1 iOS 15+ Rules, Bidding, Hints, Tracker, UI)
  // ============================================================================
  var ddz = {
    phase: 'lobby', // lobby | bid | play | over
    seats: [],
    mySeatIndex: 0,
    hole: [],
    sel: [], // card ids
    currentTurn: 0,
    highestBid: 0,
    highestBidder: -1,
    bidsCount: 0,
    multiplier: 1,
    rawMultiplier: 1,
    landlordPlays: 0,
    peasantPlays: 0,
    isSpring: false,
    isAntiSpring: false,
    lastValid: null,
    lastPlaySeat: -1,
    winnerSeat: -1,
    hintIdx: 0,
    showTracker: true,
    status: '',
    settled: false,
    multiHumanMatch: false,
    turnToken: 0
  };

  function ddzBuildDeck() {
    var suits = ['\u2660', '\u2665', '\u2663', '\u2666'];
    var ranks = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
    var deck = [];
    for (var r = 0; r < ranks.length; r++) {
      for (var s = 0; s < 4; s++) {
        var rk = r + 3;
        deck.push({
          id: suits[s] + '_' + rk,
          r: rk,
          label: ranks[r],
          suit: suits[s],
          img: 'cards/' + SUIT_FILE[suits[s]] + '_' + rk + '.jpg',
          red: (s === 1 || s === 3)
        });
      }
    }
    deck.push({ id: 'joker_16', r: 16, label: '\u5c0f\u738b', suit: '', img: 'cards/joker_16.jpg', red: false });
    deck.push({ id: 'joker_17', r: 17, label: '\u5927\u738b', suit: '', img: 'cards/joker_17.jpg', red: true });
    return shuffleArr(deck);
  }

  function ddzSortHand(cards) {
    return cards.sort(function (a, b) {
      if (b.r !== a.r) return b.r - a.r;
      return a.id < b.id ? -1 : 1;
    });
  }

  function ddzCatLabel(t) {
    var map = {
      single: t3('\u5355\u5f20', '\u55ae\u5f35', 'Single'),
      pair: t3('\u5bf9\u5b50', '\u5c0d\u5b50', 'Pair'),
      triple: t3('\u4e09\u5f20', '\u4e09\u5f35', 'Triple'),
      t1: t3('\u4e09\u5e26\u4e00', '\u4e09\u5e36\u4e00', '3+1'),
      t2: t3('\u4e09\u5e26\u4e8c', '\u4e09\u5e36\u4e8c', '3+2'),
      straight: t3('\u987a\u5b50', '\u9806\u5b50', 'Straight'),
      pairseq: t3('\u8fde\u5bf9', '\u9023\u5c0d', 'Pairs'),
      airplane: t3('\u98de\u673a', '\u98db\u6a5f', 'Plane'),
      four2: t3('\u56db\u5e26\u4e8c', '\u56db\u5e36\u4e8c', '4+2'),
      bomb: t3('\ud83d\udca5 \u70b8\u5f39!', '\ud83d\udca5 \u70b8\u5f48!', 'BOMB!'),
      rocket: t3('\ud83d\ude80 \u738b\u70b8!!', '\ud83d\ude80 \u738b\u70b8!!', 'ROCKET!')
    };
    return map[t] || '';
  }

  function ddzClassify(cards) {
    var n = cards ? cards.length : 0;
    if (n === 0) return null;
    var s = cards.slice().sort(function (a, b) { return a.r - b.r; });
    var counts = {};
    var i;
    for (i = 0; i < n; i++) counts[s[i].r] = (counts[s[i].r] || 0) + 1;
    var ranks = [];
    for (var rk in counts) if (counts.hasOwnProperty(rk)) ranks.push(parseInt(rk, 10));
    ranks.sort(function (a, b) { return a - b; });

    if (n === 1) return { t: 'single', v: s[0].r, n: 1 };
    if (n === 2 && s[0].r === 16 && s[1].r === 17) return { t: 'rocket', v: 99, n: 2 };
    if (n === 2 && ranks.length === 1) return { t: 'pair', v: ranks[0], n: 2 };
    if (n === 3 && ranks.length === 1) return { t: 'triple', v: ranks[0], n: 3 };
    if (n === 4 && ranks.length === 1) return { t: 'bomb', v: ranks[0], n: 4 };
    if (n === 4 && ranks.length === 2 && (counts[ranks[0]] === 3 || counts[ranks[1]] === 3)) {
      return { t: 't1', v: counts[ranks[0]] === 3 ? ranks[0] : ranks[1], n: 4 };
    }
    if (n === 5 && ranks.length === 2 && (counts[ranks[0]] === 3 || counts[ranks[1]] === 3)) {
      return { t: 't2', v: counts[ranks[0]] === 3 ? ranks[0] : ranks[1], n: 5 };
    }
    // Four with two singles (6) or two pairs (8)
    var quadRank = -1;
    for (i = 0; i < ranks.length; i++) if (counts[ranks[i]] === 4) { quadRank = ranks[i]; break; }
    if (quadRank > 0 && n === 6) return { t: 'four2', v: quadRank, n: 6 };
    if (quadRank > 0 && n === 8 && ranks.length === 3) {
      var pairCnt = 0;
      for (i = 0; i < ranks.length; i++) if (counts[ranks[i]] === 2) pairCnt++;
      if (pairCnt === 2) return { t: 'four2', v: quadRank, n: 8 };
    }
    // Straight >= 5
    if (n >= 5 && ranks.length === n && ranks[n - 1] <= 14 && (ranks[n - 1] - ranks[0] === n - 1)) {
      return { t: 'straight', v: ranks[n - 1], n: n };
    }
    // Consecutive pairs >= 3 pairs
    if (n >= 6 && (n % 2 === 0) && ranks.length === n / 2 && ranks[ranks.length - 1] <= 14) {
      var okP = true;
      for (i = 0; i < ranks.length; i++) {
        if (counts[ranks[i]] !== 2) okP = false;
        if (i > 0 && ranks[i] !== ranks[i - 1] + 1) okP = false;
      }
      if (okP) return { t: 'pairseq', v: ranks[ranks.length - 1], n: n };
    }
    // Airplane (2+ consecutive triples with or without wings)
    var triRanks = [];
    for (i = 0; i < ranks.length; i++) if (counts[ranks[i]] >= 3 && ranks[i] <= 14) triRanks.push(ranks[i]);
    if (triRanks.length >= 2) {
      var maxC = 1, curC = 1, bestHi = triRanks[triRanks.length - 1];
      for (i = 1; i < triRanks.length; i++) {
        if (triRanks[i] === triRanks[i - 1] + 1) {
          curC++;
          if (curC >= maxC) { maxC = curC; bestHi = triRanks[i]; }
        } else {
          curC = 1;
        }
      }
      if (maxC >= 2) {
        var wingPairs = 0;
        for (i = 0; i < ranks.length; i++) if (counts[ranks[i]] === 2) wingPairs++;
        if (n === maxC * 3 || n === maxC * 4 || (n === maxC * 5 && wingPairs >= maxC)) {
          return { t: 'airplane', v: bestHi, n: n };
        }
      }
    }
    return null;
  }

  function ddzCanBeat(next, prev) {
    if (!next) return false;
    if (!prev) return true;
    if (next.t === 'rocket') return true;
    if (prev.t === 'rocket') return false;
    if (next.t === 'bomb' && prev.t !== 'bomb') return true;
    if (next.t !== 'bomb' && prev.t === 'bomb') return false;
    return (next.t === prev.t && next.n === prev.n && next.v > prev.v);
  }

  function ddzFindHints(hand, target) {
    var asc = hand.slice().sort(function (a, b) { return a.r - b.r; });
    if (asc.length === 0) return [];
    var byR = {};
    var unique = [];
    var i, r, arr;
    for (i = 0; i < asc.length; i++) {
      r = asc[i].r;
      if (!byR[r]) { byR[r] = []; unique.push(r); }
      byR[r].push(asc[i]);
    }
    var hints = [];
    if (!target) {
      // Free lead: suggest smallest straight/pairseq/triple+1/pair/single
      for (i = 0; i < unique.length; i++) {
        r = unique[i]; arr = byR[r];
        if (arr.length === 1) hints.push([arr[0]]);
        else if (arr.length === 2) hints.push(arr.slice(0, 2));
        else if (arr.length === 3) {
          var kicked = false;
          for (var k = 0; k < unique.length; k++) {
            if (unique[k] !== r && byR[unique[k]].length === 1) {
              hints.push(arr.slice(0, 3).concat([byR[unique[k]][0]]));
              kicked = true; break;
            }
          }
          if (!kicked) hints.push(arr.slice(0, 3));
        }
      }
      if (hints.length === 0) hints.push([asc[0]]);
      return hints;
    }
    if (target.t === 'rocket') return [];

    if (target.t === 'single') {
      for (i = 0; i < unique.length; i++) if (unique[i] > target.v) hints.push([byR[unique[i]][0]]);
    } else if (target.t === 'pair') {
      for (i = 0; i < unique.length; i++) if (unique[i] > target.v && byR[unique[i]].length >= 2) hints.push(byR[unique[i]].slice(0, 2));
    } else if (target.t === 'triple') {
      for (i = 0; i < unique.length; i++) if (unique[i] > target.v && byR[unique[i]].length >= 3) hints.push(byR[unique[i]].slice(0, 3));
    } else if (target.t === 't1') {
      for (i = 0; i < unique.length; i++) {
        r = unique[i];
        if (r > target.v && byR[r].length >= 3) {
          for (var k1 = 0; k1 < unique.length; k1++) {
            if (unique[k1] !== r) { hints.push(byR[r].slice(0, 3).concat([byR[unique[k1]][0]])); break; }
          }
        }
      }
    } else if (target.t === 't2') {
      for (i = 0; i < unique.length; i++) {
        r = unique[i];
        if (r > target.v && byR[r].length >= 3) {
          for (var k2 = 0; k2 < unique.length; k2++) {
            if (unique[k2] !== r && byR[unique[k2]].length >= 2) {
              hints.push(byR[r].slice(0, 3).concat(byR[unique[k2]].slice(0, 2))); break;
            }
          }
        }
      }
    } else if (target.t === 'straight') {
      var len = target.n;
      var valids = [];
      for (i = 0; i < unique.length; i++) if (unique[i] <= 14) valids.push(unique[i]);
      for (i = 0; i <= valids.length - len; i++) {
        if (valids[i + len - 1] - valids[i] === len - 1 && valids[i + len - 1] > target.v) {
          var st = [];
          for (var j = 0; j < len; j++) st.push(byR[valids[i + j]][0]);
          hints.push(st);
        }
      }
    } else if (target.t === 'pairseq') {
      var pLen = target.n / 2;
      var pVals = [];
      for (i = 0; i < unique.length; i++) if (unique[i] <= 14 && byR[unique[i]].length >= 2) pVals.push(unique[i]);
      for (i = 0; i <= pVals.length - pLen; i++) {
        if (pVals[i + pLen - 1] - pVals[i] === pLen - 1 && pVals[i + pLen - 1] > target.v) {
          var ps = [];
          for (var j2 = 0; j2 < pLen; j2++) ps = ps.concat(byR[pVals[i + j2]].slice(0, 2));
          hints.push(ps);
        }
      }
    }
    // Bombs
    for (i = 0; i < unique.length; i++) {
      r = unique[i];
      if (byR[r].length === 4 && (target.t !== 'bomb' || r > target.v)) {
        hints.push(byR[r].slice(0, 4));
      }
    }
    // Rocket
    if (byR[16] && byR[17]) hints.push([byR[17][0], byR[16][0]]);
    return hints;
  }

  function ddzStart() {
    clearAllGameTimers();
    hideSettlementModal();
    ddz.turnToken++;
    ddz.seats = buildLobbySeatModels(3);
    ddz.mySeatIndex = 0;
    ddz.multiHumanMatch = countRealHumans(ddz.seats) > 1;
    ddz.settled = false;
    ddz.showTracker = !!W.crOpts.tracker;

    var deck = ddzBuildDeck();
    for (var i = 0; i < 3; i++) {
      ddz.seats[i].hand = ddzSortHand(deck.slice(i * 17, (i + 1) * 17));
      ddz.seats[i].isLandlord = false;
      ddz.seats[i].lastPlayed = [];
      ddz.seats[i].lastAction = '';
    }
    ddz.hole = ddzSortHand(deck.slice(51, 54));
    ddz.sel = [];
    ddz.phase = 'bid';
    ddz.currentTurn = Math.floor(Math.random() * 3);
    ddz.highestBid = 0;
    ddz.highestBidder = -1;
    ddz.bidsCount = 0;
    ddz.multiplier = 1;
    ddz.rawMultiplier = 1;
    ddz.landlordPlays = 0;
    ddz.peasantPlays = 0;
    ddz.isSpring = false;
    ddz.isAntiSpring = false;
    ddz.lastValid = null;
    ddz.lastPlaySeat = -1;
    ddz.winnerSeat = -1;
    ddz.hintIdx = 0;
    ddz.status = t3(
      '\u53d1\u724c\u5b8c\u6210\uff01\u8f6e\u5230 [' + ddz.seats[ddz.currentTurn].name + '] \u53eb\u5730\u4e3b',
      '\u767c\u724c\u5b8c\u6210\uff01\u8f2a\u5230 [' + ddz.seats[ddz.currentTurn].name + '] \u53eb\u5730\u4e3b',
      'Cards dealt! ' + ddz.seats[ddz.currentTurn].name + ' to bid'
    );
    ddzRender();
    ddzStartTurnFlow();
  }
  W.ddzStart = ddzStart;

  function ddzStartTurnFlow() {
    if (ddz.phase !== 'bid' && ddz.phase !== 'play') return;
    broadcastStateSync(0);
    var tok = ddz.turnToken;
    var actor = ddz.currentTurn;
    var isRemoteHuman = ddz.seats[actor] && !ddz.seats[actor].isAI && actor !== ddz.mySeatIndex;
    var lim = (W.crOpts.timer > 0) ? W.crOpts.timer : (isRemoteHuman ? 30 : 0);
    startTurnTimer(lim, function () {
      if (ddz.turnToken !== tok) return;
      if (ddz.phase === 'bid') {
        ddzExecuteBid(actor, 0);
      } else if (ddz.phase === 'play') {
        if (ddz.lastPlaySeat === actor || ddz.lastPlaySeat === -1) {
          var h = ddz.seats[actor].hand;
          if (h.length > 0) {
            var smallest = h[h.length - 1];
            ddzExecutePlay(actor, [smallest], ddzClassify([smallest]));
          }
        } else {
          ddzExecutePass(actor);
        }
      }
    });
    if (ddz.seats[actor] && ddz.seats[actor].isAI) {
      setTimeout(function () {
        if (ddz.turnToken !== tok || ddz.currentTurn !== actor) return;
        ddzRunAIStep(actor);
      }, 620);
    }
  }

  function ddzRunAIStep(actor) {
    var seat = ddz.seats[actor];
    if (!seat || !seat.isAI) return;
    if (ddz.phase === 'bid') {
      var strength = 0;
      for (var i = 0; i < seat.hand.length; i++) {
        if (seat.hand[i].r >= 16) strength += 3;
        else if (seat.hand[i].r === 15) strength += 2;
        else if (seat.hand[i].r === 14) strength += 1;
      }
      var bid = 0;
      if (strength >= 8 && ddz.highestBid < 3) bid = 3;
      else if (strength >= 5 && ddz.highestBid < 2) bid = 2;
      else if (strength >= 3 && ddz.highestBid < 1) bid = 1;
      ddzExecuteBid(actor, bid);
      return;
    }
    if (ddz.phase === 'play') {
      var target = (ddz.lastPlaySeat === actor || ddz.lastPlaySeat === -1) ? null : ddz.lastValid;
      var hints = ddzFindHints(seat.hand, target);
      if (hints.length > 0) {
        // Master AI avoids burning bomb/rocket unnecessarily on small single if another option exists
        var pick = hints[0];
        if (target && W.crOpts.ai === 'pro' && seat.hand.length > 5) {
          var c0 = ddzClassify(pick);
          if ((c0.t === 'bomb' || c0.t === 'rocket') && target.t === 'single' && target.v < 14) {
            ddzExecutePass(actor);
            return;
          }
        }
        ddzExecutePlay(actor, pick, ddzClassify(pick));
      } else {
        ddzExecutePass(actor);
      }
    }
  }

  function ddzExecuteBid(actor, score) {
    if (ddz.phase !== 'bid' || ddz.currentTurn !== actor) return;
    ddz.turnToken++;
    ddz.seats[actor].lastAction = score === 0 ? t3('\u4e0d\u53eb', '\u4e0d\u53eb', 'Pass') : t3('\u53eb ' + score + ' \u5206', '\u53eb ' + score + ' \u5206', 'Bid ' + score);
    if (score > ddz.highestBid) {
      ddz.highestBid = score;
      ddz.highestBidder = actor;
      ddz.rawMultiplier = Math.max(1, score);
      ddz.multiplier = applyCapMultiplier(ddz.rawMultiplier);
    }
    ddz.bidsCount++;
    if (score === 3 || ddz.bidsCount >= 3) {
      var lIdx = ddz.highestBidder >= 0 ? ddz.highestBidder : 0;
      for (var i = 0; i < 3; i++) {
        ddz.seats[i].isLandlord = (i === lIdx);
        ddz.seats[i].lastAction = (i === lIdx) ? '\ud83c\udfa9 \u5730\u4e3b' : '\ud83c\udf3e \u519c\u6c11';
        ddz.seats[i].lastPlayed = [];
      }
      ddz.seats[lIdx].hand = ddzSortHand(ddz.seats[lIdx].hand.concat(ddz.hole));
      ddz.phase = 'play';
      ddz.currentTurn = lIdx;
      ddz.lastValid = null;
      ddz.lastPlaySeat = lIdx;
      ddz.status = '\ud83c\udfa9 [' + ddz.seats[lIdx].name + '] ' + t3('\u6210\u4e3a\u5730\u4e3b\uff01\u83b7\u5f97\u4e09\u5f20\u5e95\u724c\u5e76\u4f18\u5148\u51fa\u724c', '\u6210\u70ba\u5730\u4e3b\uff01\u7372\u5f97\u4e09\u5f35\u5e95\u724c\u4e26\u512a\u5148\u51fa\u724c', 'is Landlord! Plays first.');
      ddzRender();
      ddzStartTurnFlow();
    } else {
      ddz.currentTurn = (ddz.currentTurn + 1) % 3;
      ddz.status = t3('\u8f6e\u5230 [' + ddz.seats[ddz.currentTurn].name + '] \u53eb\u5206 (\u5f53\u524d\u6700\u9ad8: ' + ddz.highestBid + '\u5206)', '\u8f2a\u5230 [' + ddz.seats[ddz.currentTurn].name + '] \u53eb\u5206', ddz.seats[ddz.currentTurn].name + ' to bid');
      ddzRender();
      ddzStartTurnFlow();
    }
  }

  function ddzExecutePlay(actor, cards, cls) {
    if (ddz.phase !== 'play' || ddz.currentTurn !== actor || !cls) return;
    ddz.turnToken++;
    var idMap = {};
    var i;
    for (i = 0; i < cards.length; i++) idMap[cards[i].id] = true;
    var rem = [];
    var h = ddz.seats[actor].hand;
    for (i = 0; i < h.length; i++) if (!idMap[h[i].id]) rem.push(h[i]);
    ddz.seats[actor].hand = rem;
    ddz.seats[actor].lastPlayed = ddzSortHand(cards.slice());
    ddz.seats[actor].lastAction = ddzCatLabel(cls.t);
    if (ddz.seats[actor].isLandlord) ddz.landlordPlays++;
    else ddz.peasantPlays++;

    if (cls.t === 'bomb' || cls.t === 'rocket') {
      ddz.rawMultiplier = Math.max(1, ddz.rawMultiplier || ddz.multiplier || 1) * 2;
      ddz.multiplier = applyCapMultiplier(ddz.rawMultiplier);
      safeGameVoice('ddz_bomb', ddz.seats[actor].charId);
    } else if (actor === ddz.mySeatIndex) {
      safeCharVoice(ddz.seats[actor].charKey);
    }

    ddz.lastValid = cls;
    ddz.lastPlaySeat = actor;
    ddz.hintIdx = 0;
    if (actor === ddz.mySeatIndex) ddz.sel = [];

    if (ddz.seats[actor].hand.length === 0) {
      ddzFinishRound(actor);
      return;
    }

    ddz.currentTurn = (actor + 1) % 3;
    // Clear next player's stale played pile so the table stays clean
    ddz.seats[ddz.currentTurn].lastPlayed = [];
    ddz.seats[ddz.currentTurn].lastAction = '';
    ddz.status = '[' + ddz.seats[actor].name + '] \u6253\u51fa ' + ddzCatLabel(cls.t) + '\uff0c\u8f6e\u5230 [' + ddz.seats[ddz.currentTurn].name + ']';
    ddzRender();
    ddzStartTurnFlow();
  }

  function ddzExecutePass(actor) {
    if (ddz.phase !== 'play' || ddz.currentTurn !== actor) return;
    if (ddz.lastPlaySeat === actor || ddz.lastPlaySeat === -1) return;
    ddz.turnToken++;
    ddz.seats[actor].lastPlayed = [];
    ddz.seats[actor].lastAction = t3('\u4e0d\u51fa', '\u4e0d\u51fa', 'Pass');
    if (actor === ddz.mySeatIndex) ddz.sel = [];

    ddz.currentTurn = (actor + 1) % 3;
    if (ddz.currentTurn === ddz.lastPlaySeat) {
      ddz.lastValid = null;
      for (var i = 0; i < 3; i++) {
        ddz.seats[i].lastPlayed = [];
        ddz.seats[i].lastAction = ddz.seats[i].isLandlord ? '\ud83c\udfa9 \u5730\u4e3b' : '\ud83c\udf3e \u519c\u6c11';
      }
    }
    ddz.status = '[' + ddz.seats[actor].name + '] \u4e0d\u51fa\uff0c\u8f6e\u5230 [' + ddz.seats[ddz.currentTurn].name + ']';
    ddzRender();
    ddzStartTurnFlow();
  }

  function ddzFinishRound(winnerIdx) {
    if (ddz.settled) return;
    ddz.settled = true;
    clearAllGameTimers();
    ddz.phase = 'over';
    ddz.winnerSeat = winnerIdx;

    var landlordWon = !!ddz.seats[winnerIdx].isLandlord;
    if (landlordWon && ddz.peasantPlays === 0) {
      ddz.isSpring = true;
      ddz.rawMultiplier = Math.max(1, ddz.rawMultiplier || ddz.multiplier || 1) * 2;
    } else if (!landlordWon && ddz.landlordPlays <= 1) {
      ddz.isAntiSpring = true;
      ddz.rawMultiplier = Math.max(1, ddz.rawMultiplier || ddz.multiplier || 1) * 2;
    }
    var cap = getCapMultiplier();
    var rawMult = Math.max(1, ddz.rawMultiplier || ddz.multiplier || 1);
    var effMult = applyCapMultiplier(rawMult);
    var wasCapped = (cap > 0 && rawMult > cap);
    ddz.multiplier = effMult;

    var ante = getStake();
    var unitStake = ante * effMult;
    var i;
    for (i = 0; i < 3; i++) {
      ddz.seats[i].lastRoundCoinDelta = 0;
      if (ddz.seats[i].isAI) {
        ddz.seats[i].coins = AI_DEFAULT_COINS;
        ddz.seats[i].sessionCoinDelta = 0;
      }
    }

    if (ddz.multiHumanMatch) {
      // Strictly exclude AI from coin settlement! Only real humans transfer coins at Ante * Multiplier.
      var winHumans = [], loseHumans = [];
      for (i = 0; i < 3; i++) {
        if (ddz.seats[i].isAI) continue;
        if (ddz.seats[i].isLandlord === landlordWon) winHumans.push(i);
        else loseHumans.push(i);
      }
      if (winHumans.length > 0 && loseHumans.length > 0) {
        if (loseHumans.length === 1 && winHumans.length === 2) {
          ddz.seats[loseHumans[0]].lastRoundCoinDelta = -(unitStake * 2);
          ddz.seats[winHumans[0]].lastRoundCoinDelta = unitStake;
          ddz.seats[winHumans[1]].lastRoundCoinDelta = unitStake;
        } else if (winHumans.length === 1 && loseHumans.length === 2) {
          ddz.seats[winHumans[0]].lastRoundCoinDelta = unitStake * 2;
          ddz.seats[loseHumans[0]].lastRoundCoinDelta = -unitStake;
          ddz.seats[loseHumans[1]].lastRoundCoinDelta = -unitStake;
        } else {
          ddz.seats[winHumans[0]].lastRoundCoinDelta = unitStake;
          ddz.seats[loseHumans[0]].lastRoundCoinDelta = -unitStake;
        }
        var deltas = {};
        for (i = 0; i < 3; i++) {
          if (ddz.seats[i].isAI) continue;
          var d = ddz.seats[i].lastRoundCoinDelta || 0;
          ddz.seats[i].sessionCoinDelta = (ddz.seats[i].sessionCoinDelta || 0) + d;
          deltas[ddz.seats[i].peerName] = d;
          if (ddz.seats[i].isMe) applyMyCoinDelta(d);
          else ddz.seats[i].coins = Math.max(0, (ddz.seats[i].coins || AI_DEFAULT_COINS) + d);
        }
        sendCRPacket({
          kind: 'coinSettlement',
          roomCode: wireRoomCodeForGame(0),
          ante: ante,
          coinAnte: ante,
          maxMultiplier: cap,
          capMultiplier: cap,
          multiplier: effMult,
          deltas: deltas
        });
        if (isQQBound() && typeof W.callNative === 'function') {
          setTimeout(function () { W.callNative('qqcoinsrefresh'); }, 1500);
        }
      }
    }

    var ddzWinners = [];
    for (i = 0; i < 3; i++) {
      if (ddz.seats[i].isLandlord === landlordWon) ddzWinners.push(i);
    }
    recordRoundIntoSession(ddz.seats, ddzWinners);

    var myWon = (ddz.seats[ddz.mySeatIndex].isLandlord === landlordWon);
    safeGameVoice(myWon ? 'ddz_win' : 'ddz_lose', myCharId());
    var title = landlordWon ? t3('\ud83c\udfa9 \u5730\u4e3b\u83b7\u80dc\uff01', '\ud83c\udfa9 \u5730\u4e3b\u7372\u52dd\uff01', 'Landlord Wins!') : t3('\ud83c\udf3e \u519c\u6c11\u8054\u624b\u83b7\u80dc\uff01', '\ud83c\udf3e \u8fb2\u6c11\u806f\u624b\u7372\u52dd\uff01', 'Peasants Win!');
    var springTag = ddz.isSpring ? t3(' \u00b7 \u6625\u5929x2', ' \u00b7 \u6625\u5929x2', ' \u00b7 Spring x2') : (ddz.isAntiSpring ? t3(' \u00b7 \u53cd\u6625x2', ' \u00b7 \u53cd\u6625x2', ' \u00b7 Anti-Spring x2') : '');
    var capNote = wasCapped ? t3('(\u5df2\u5c01\u9876)', '(\u5df2\u5c01\u9802)', '(Capped)') : (cap === 0 ? t3('(\u4e0d\u5c01\u9876)', '(\u4e0d\u5c01\u9802)', '(Unlimited)') : '');
    var sub = '[' + ddz.seats[winnerIdx].name + '] ' + t3('\u7387\u5148\u51fa\u5b8c\u624b\u724c' + springTag + ' \u00b7 \u5e95\u6ce8' + ante + '\u5e01 \u00b7 \u500d\u6570 x' + effMult + capNote, '\u7387\u5148\u51fa\u5b8c\u624b\u724c' + springTag + ' \u00b7 \u5e95\u6ce8' + ante + '\u5e63 \u00b7 \u500d\u6578 x' + effMult + capNote, 'cleared hand' + springTag + ' \u00b7 Ante ' + ante + ' \u00b7 x' + effMult + ' ' + capNote);
    ddz.status = title + ' ' + sub;
    if (isCurrentRoundFinal()) {
      crMatchSession.finalSettled = true;
      ddzRender();
      broadcastStateSync(0);
      showFinalMatchSettlementModal(title, sub, ddz.seats, ddz.multiHumanMatch, null);
    } else {
      ddzRender();
      broadcastStateSync(0);
      showSettlementModal(title, sub, ddz.seats, ddz.multiHumanMatch, null, { multiplier: effMult });
    }
  }

  // DDZ UI Handlers
  W.ddzBidScore = function (score) {
    if (ddz.phase !== 'bid' || ddz.currentTurn !== ddz.mySeatIndex) return;
    if (score > 0 && score <= ddz.highestBid) return;
    if (!W.crIsHost && ddz.multiHumanMatch) {
      sendCRPacket({ kind: 'legacyAction', game: 0, roomCode: wireRoomCodeForGame(0), senderPeerName: getMyNick(), action: 'bid', payload: { score: score } });
      return;
    }
    ddzExecuteBid(ddz.mySeatIndex, score);
  };
  W.ddzToggleTracker = function () {
    ddz.showTracker = !ddz.showTracker;
    ddzRender();
  };
  W.ddzToggle = function (cardId) {
    if (ddz.phase !== 'play' && ddz.phase !== 'bid') return;
    var p = ddz.sel.indexOf(cardId);
    if (p >= 0) ddz.sel.splice(p, 1);
    else ddz.sel.push(cardId);
    ddzRender();
  };
  W.ddzClearSel = function () {
    ddz.sel = [];
    ddzRender();
  };
  W.ddzHint = function () {
    if (ddz.phase !== 'play' || ddz.currentTurn !== ddz.mySeatIndex) return;
    var target = (ddz.lastPlaySeat === ddz.mySeatIndex || ddz.lastPlaySeat === -1) ? null : ddz.lastValid;
    var hints = ddzFindHints(ddz.seats[ddz.mySeatIndex].hand, target);
    if (hints.length === 0) {
      ddz.status = t3('\ud83d\udca1 \u6ca1\u6709\u5927\u8fc7\u4e0a\u5bb6\u7684\u724c\uff0c\u8bf7\u70b9\u51fb\u300c\u4e0d\u51fa\u300d', '\ud83d\udca1 \u6c92\u6709\u5927\u904e\u4e0a\u5bb6\u7684\u724c\uff0c\u8acb\u9ede\u64ca\u300c\u4e0d\u51fa\u300d', 'No playable beat; please Pass.');
      ddzRender();
      return;
    }
    var chosen = hints[ddz.hintIdx % hints.length];
    ddz.hintIdx++;
    ddz.sel = [];
    for (var i = 0; i < chosen.length; i++) ddz.sel.push(chosen[i].id);
    ddzRender();
  };
  W.ddzPlaySelected = function () {
    if (ddz.phase !== 'play' || ddz.currentTurn !== ddz.mySeatIndex) return;
    var myHand = ddz.seats[ddz.mySeatIndex].hand;
    var chosen = [];
    for (var i = 0; i < myHand.length; i++) {
      if (ddz.sel.indexOf(myHand[i].id) >= 0) chosen.push(myHand[i]);
    }
    if (chosen.length === 0) {
      ddz.status = t3('\u26a0\ufe0f \u8bf7\u5148\u70b9\u9009\u8981\u51fa\u7684\u6251\u514b\u724c\uff01', '\u26a0\ufe0f \u8acb\u5148\u9ede\u9078\u8981\u51fa\u7684\u64b2\u514b\u724c\uff01', 'Select cards to play!');
      ddzRender(); return;
    }
    var cls = ddzClassify(chosen);
    var target = (ddz.lastPlaySeat === ddz.mySeatIndex || ddz.lastPlaySeat === -1) ? null : ddz.lastValid;
    if (!cls || !ddzCanBeat(cls, target)) {
      ddz.status = t3('\u26a0\ufe0f \u724c\u578b\u4e0d\u5408\u6cd5\u6216\u538b\u4e0d\u8fc7\u4e0a\u5bb6\uff01', '\u26a0\ufe0f \u724c\u578b\u4e0d\u5408\u6cd5\u6216\u58d3\u4e0d\u904e\u4e0a\u5bb6\uff01', 'Invalid combo or cannot beat!');
      ddzRender(); return;
    }
    if (!W.crIsHost && ddz.multiHumanMatch) {
      var ids = [];
      for (var ci = 0; ci < chosen.length; ci++) ids.push(chosen[ci].id);
      sendCRPacket({ kind: 'legacyAction', game: 0, roomCode: wireRoomCodeForGame(0), senderPeerName: getMyNick(), action: 'play', payload: { cardIds: ids } });
      return;
    }
    ddzExecutePlay(ddz.mySeatIndex, chosen, cls);
  };
  W.ddzPass = function () {
    if (ddz.phase !== 'play' || ddz.currentTurn !== ddz.mySeatIndex) return;
    if (ddz.lastPlaySeat === ddz.mySeatIndex || ddz.lastPlaySeat === -1) {
      ddz.status = t3('\u26a0\ufe0f \u5f53\u524d\u7531\u4f60\u81ea\u7531\u9886\u51fa\uff0c\u4e0d\u80fd\u9009\u62e9\u300c\u4e0d\u51fa\u300d\uff01', '\u26a0\ufe0f \u7576\u524d\u7531\u4f60\u81ea\u7531\u9818\u51fa\uff0c\u4e0d\u80fd\u9078\u64c7\u300c\u4e0d\u51fa\u300d\uff01', 'You lead this trick; cannot pass!');
      ddzRender(); return;
    }
    if (!W.crIsHost && ddz.multiHumanMatch) {
      sendCRPacket({ kind: 'legacyAction', game: 0, roomCode: wireRoomCodeForGame(0), senderPeerName: getMyNick(), action: 'pass', payload: {} });
      return;
    }
    ddzExecutePass(ddz.mySeatIndex);
  };

  function ddzCardInnerHtml(card, clsExtra, w, h, small) {
    var col = card.red ? '#d61c2c' : '#18181b';
    var rkTxt = (card.r >= 16) ? card.label : (card.label + card.suit);
    var hdrH = small ? 11 : 14;
    var fSize = small ? (card.r >= 16 ? 7 : 8) : (card.r >= 16 ? 8 : 10);
    return '<div class="ddz-hdr" style="height:' + hdrH + 'px;line-height:' + hdrH + 'px;font-size:' + fSize + 'px;color:' + col + ';">' + rkTxt + '</div>' +
      '<div class="ddz-art" style="height:' + (h - hdrH) + 'px;"><img src="' + card.img + '" onerror="tileFallback(this)"><span class="ddz-fb" style="display:none;color:' + col + ';">' + rkTxt + '</span></div>';
  }

  function ddzPlayedFanHtml(cards, actionTxt, label) {
    if (cards && cards.length > 0) {
      var cw = 32, ch = 46;
      var step = cards.length > 1 ? Math.min(17, Math.max(11, Math.floor(110 / (cards.length - 1)))) : 0;
      var totW = cw + (cards.length - 1) * step;
      var out = '<div style="position:relative;display:inline-block;width:' + totW + 'px;height:' + ch + 'px;text-align:left;">';
      for (var i = 0; i < cards.length; i++) {
        out += '<div class="ddz-played-card" style="left:' + (i * step) + 'px;z-index:' + (i + 1) + ';width:' + cw + 'px;height:' + ch + 'px;">' +
          ddzCardInnerHtml(cards[i], '', cw, ch, true) + '</div>';
      }
      out += '</div>';
      return out;
    }
    if (actionTxt) {
      return '<span class="ddz-act-tag">' + esc(label ? (label + ': ' + actionTxt) : actionTxt) + '</span>';
    }
    return '';
  }

  function ddzOppPanelHtml(seat, isTurn) {
    var cnt = seat.hand.length;
    var stackN = cnt > 0 ? Math.min(6, Math.max(1, Math.ceil(cnt / 3))) : 0;
    var backW = 14, backH = 20, step = 4;
    var stackW = stackN > 0 ? (backW + (stackN - 1) * step) : 0;
    var stackHtml = '';
    if (stackN > 0) {
      stackHtml = '<span style="position:relative;display:inline-block;vertical-align:middle;width:' + stackW + 'px;height:' + backH + 'px;margin-right:4px;">';
      for (var k = 0; k < stackN; k++) {
        stackHtml += '<img src="cards/back.jpg" style="position:absolute;left:' + (k * step) + 'px;top:0;width:' + backW + 'px;height:' + backH + 'px;border-radius:2px;border:1px solid #fad048;display:block;">';
      }
      stackHtml += '</span>';
    }
    var hat = (ddz.phase !== 'bid') ? (seat.isLandlord ? '\ud83c\udfa9' : '\ud83c\udf3e') : '';
    var cntCls = cnt <= 2 ? 'ddz-cnt-pill warn' : 'ddz-cnt-pill';
    var h = '<div class="ddz-opp-box' + (isTurn ? ' turn' : '') + '">';
    h += '<table style="width:100%;border-collapse:collapse;"><tr>';
    h += '<td style="width:28px;vertical-align:middle;text-align:center;"><img class="cr-avatar-sm" src="sprites/' + seat.charKey + '.png" style="height:28px;width:auto;max-width:26px;"></td>';
    h += '<td style="text-align:left;padding-left:3px;vertical-align:middle;overflow:hidden;">';
    h += '<div style="font-size:10px;font-weight:bold;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + hat + ' ' + esc(seat.name) + '</div>';
    h += '<div style="font-size:8.5px;color:#ffe49c;white-space:nowrap;">' + seatCoinText(seat, false) + '</div>';
    h += '</td></tr></table>';
    h += '<div style="margin-top:3px;white-space:nowrap;text-align:center;">' + stackHtml + '<span class="' + cntCls + '">' + t3('\u4f59' + cnt + '\u5f20', '\u9918' + cnt + '\u5f35', cnt + ' left') + '</span></div>';
    if (seat.lastAction) {
      h += '<div style="margin-top:2px;text-align:center;"><span class="ddz-act-pill">' + esc(seat.lastAction) + '</span></div>';
    }
    h += '</div>';
    return h;
  }

  function ddzRender() {
    if (!ddz.seats || ddz.seats.length < 3) return;
    var leftIdx = (ddz.mySeatIndex + 2) % 3;
    var rightIdx = (ddz.mySeatIndex + 1) % 3;
    var me = ddz.seats[ddz.mySeatIndex];
    var lSeat = ddz.seats[leftIdx];
    var rSeat = ddz.seats[rightIdx];

    byId('ddzBanner').innerHTML = '\u2728 ' + esc(ddz.status);
    // Hole cards
    var holeHtml = '<span style="font-size:9.5px;color:#ffe49c;margin-right:3px;vertical-align:middle;">' + t3('\u5e95\u724c:', '\u5e95\u724c:', 'Hole:') + '</span>';
    for (var hi = 0; hi < ddz.hole.length; hi++) {
      if (ddz.phase === 'bid') {
        holeHtml += '<span class="ddz-hole-card"><img src="cards/back.jpg" style="width:100%;height:100%;display:block;"></span>';
      } else {
        holeHtml += '<span class="ddz-hole-card">' + ddzCardInnerHtml(ddz.hole[hi], '', 24, 34, true) + '</span>';
      }
    }
    byId('ddzHoleRow').innerHTML = holeHtml;
    var ddzAnteEl = byId('ddzAntePill');
    if (ddzAnteEl) ddzAnteEl.innerHTML = formatAnteCompact(getStake());
    byId('ddzMultPill').innerHTML = 'x' + ddz.multiplier + '/' + formatCapText(getCapMultiplier());
    byId('ddzRoundPill').innerHTML = t3('\u7b2c' + W.crOpts.curRound + '/' + (W.crOpts.rounds || '\u221e') + '\u5c40', '\u7b2c' + W.crOpts.curRound + '/' + (W.crOpts.rounds || '\u221e') + '\u5c40', 'R' + W.crOpts.curRound);
    var trBtn = byId('ddzTrackerToggle');
    if (trBtn) {
      trBtn.style.display = W.crOpts.tracker ? 'inline-block' : 'none';
      trBtn.className = 'ddz-pill-btn' + (ddz.showTracker ? ' on' : '');
    }

    // 15-rank Card Counter Strip (1:1 iOS 15+)
    var trBar = byId('ddzTrackerBar');
    if (trBar) {
      if (W.crOpts.tracker && ddz.showTracker) {
        var rks = [17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3];
        var lbls = ['\u5927\u738b', '\u5c0f\u738b', '2', 'A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3'];
        var remCnt = {};
        var oppCards = lSeat.hand.concat(rSeat.hand);
        if (ddz.phase === 'bid') oppCards = oppCards.concat(ddz.hole);
        for (var oc = 0; oc < oppCards.length; oc++) remCnt[oppCards[oc].r] = (remCnt[oppCards[oc].r] || 0) + 1;
        var th = '<table class="ddz-trk-tbl"><tr>';
        for (var ti = 0; ti < rks.length; ti++) {
          var rc = remCnt[rks[ti]] || 0;
          var numCol = rc === 0 ? '#5b7265' : (rc === 4 ? '#fb923c' : '#fdf6e3');
          th += '<td><div class="ddz-trk-rk" style="color:' + (ti <= 2 ? '#fad048' : '#fff') + ';">' + lbls[ti] + '</div><div class="ddz-trk-n" style="color:' + numCol + ';">' + rc + '</div></td>';
        }
        th += '</tr></table>';
        trBar.innerHTML = th;
        trBar.style.display = 'block';
      } else {
        trBar.style.display = 'none';
      }
    }

    // Left & Right opponent panels
    byId('ddzLeftSeat').innerHTML = ddzOppPanelHtml(lSeat, ddz.currentTurn === leftIdx && ddz.phase !== 'over');
    byId('ddzRightSeat').innerHTML = ddzOppPanelHtml(rSeat, ddz.currentTurn === rightIdx && ddz.phase !== 'over');

    // Center played piles (Left | Me | Right)
    byId('ddzLeftPlayed').innerHTML = ddzPlayedFanHtml(lSeat.lastPlayed, lSeat.lastAction, '\u4e0a\u5bb6');
    byId('ddzRightPlayed').innerHTML = ddzPlayedFanHtml(rSeat.lastPlayed, rSeat.lastAction, '\u4e0b\u5bb6');
    byId('ddzMyPlayed').innerHTML = ddzPlayedFanHtml(me.lastPlayed, ddz.phase === 'bid' ? t3('\u6b63\u5728\u53eb\u5730\u4e3b\u9636\u6bb5...', '\u6b63\u5728\u53eb\u5730\u4e3b\u968e\u6bb5...', 'Bidding...') : me.lastAction, ddz.phase === 'bid' ? '' : '\u6211\u65b9');

    // Bottom my info badge
    var roleBadge = (ddz.phase !== 'bid')
      ? ('<span class="ddz-role-tag ' + (me.isLandlord ? 'll' : 'fm') + '">' + (me.isLandlord ? '\ud83c\udfa9\u5730\u4e3b' : '\ud83c\udf3e\u519c\u6c11') + '</span>')
      : '';
    byId('ddzMyBadge').innerHTML =
      '<table style="border-collapse:collapse;"><tr>' +
      '<td><img src="sprites/' + me.charKey + '.png" style="height:26px;width:auto;max-width:24px;display:block;margin-right:5px;"></td>' +
      '<td style="text-align:left;"><div style="font-size:10px;font-weight:bold;color:#fff;white-space:nowrap;">' + esc(me.name) + ' ' + roleBadge + '</div>' +
      '<div style="font-size:9px;color:#fad048;white-space:nowrap;">' + t3('\u624b\u724c:' + me.hand.length, '\u624b\u724c:' + me.hand.length, 'Cards:' + me.hand.length) + ' \u00b7 ' + seatCoinText(me, false) + '</div></td>' +
      '</tr></table>';
    byId('ddzMyBadge').className = 'ddz-my-badge' + (ddz.currentTurn === ddz.mySeatIndex && ddz.phase !== 'over' ? ' turn' : '');

    // Action controls (Bid vs Play vs Waiting vs Over) — NO RESET BUTTON!
    var actBox = byId('ddzActionBar');
    if (ddz.phase === 'bid') {
      if (ddz.currentTurn === ddz.mySeatIndex) {
        var bh = '<span class="ddz-abtn gray" onclick="playTap();ddzBidScore(0)">' + t3('\u4e0d\u53eb', '\u4e0d\u53eb', 'Pass') + '</span>';
        for (var bs = 1; bs <= 3; bs++) {
          var canB = bs > ddz.highestBid;
          bh += '<span class="ddz-abtn ' + (canB ? 'red' : 'dis') + '" onclick="' + (canB ? ('playTap();ddzBidScore(' + bs + ')') : '') + '">' + bs + '\u5206</span>';
        }
        actBox.innerHTML = bh;
      } else {
        actBox.innerHTML = '<span style="font-size:10.5px;color:#fad048;font-weight:bold;">' + t3('\u7b49\u5f85 [' + ddz.seats[ddz.currentTurn].name + '] \u53eb\u5206...', '\u7b49\u5f85\u53eb\u5206...', 'Waiting for bid...') + '</span>';
      }
    } else if (ddz.phase === 'play') {
      if (ddz.currentTurn === ddz.mySeatIndex) {
        var canPass = (ddz.lastPlaySeat !== ddz.mySeatIndex && ddz.lastPlaySeat !== -1);
        var ph = '';
        if (canPass) ph += '<span class="ddz-abtn gray" onclick="playTap();ddzPass()">' + t3('\u4e0d\u51fa', '\u4e0d\u51fa', 'Pass') + '</span>';
        ph += '<span class="ddz-abtn dark" onclick="playTap();ddzClearSel()">' + t3('\u91cd\u9009', '\u91cd\u9078', 'Clear') + '</span>';
        ph += '<span class="ddz-abtn blue" onclick="playTap();ddzHint()">' + t3('\u63d0\u793a', '\u63d0\u793a', 'Hint') + '</span>';
        ph += '<span class="ddz-abtn green big" onclick="playTap();ddzPlaySelected()">' + t3('\u51fa\u724c', '\u51fa\u724c', 'Play') + '</span>';
        actBox.innerHTML = ph;
      } else {
        actBox.innerHTML = '<span style="font-size:10.5px;color:#fad048;font-weight:bold;">' + t3('\u7b49\u5f85 [' + ddz.seats[ddz.currentTurn].name + '] \u51fa\u724c...', '\u7b49\u5f85\u51fa\u724c...', 'Waiting...') + '</span>';
      }
    } else {
      if (crMatchSession.finalSettled || isCurrentRoundFinal()) {
        actBox.innerHTML = '<span class="ddz-abtn red big" onclick="playTap();crReopenFinalSettle()">\ud83c\udfc6 ' + t3('\u67e5\u770b\u603b\u7ed3\u7b97', '\u67e5\u770b\u7e3d\u7d50\u7b97', 'Final Summary') + '</span>';
      } else {
        actBox.innerHTML = '<span class="ddz-abtn red big" onclick="playTap();crPlayAgainFromSettle()">\u25b6 ' + t3('\u4e0b\u4e00\u5c40', '\u4e0b\u4e00\u5c40', 'Next Round') + '</span>';
      }
    }

    // Dynamic Zero-Crowding Fitted Hand Fan (1:1 iOS 15+ fittedCardRowView)
    var handEl = byId('ddzHand');
    var myH = me.hand;
    var availW = Math.max(300, (handEl.offsetWidth || W.innerWidth || 460) - 16);
    var cardW = availW < 490 ? 40 : 46;
    var cardH = availW < 490 ? 58 : 66;
    var n = myH.length;
    var step = n > 1 ? Math.min(cardW - 6, Math.max(19, Math.floor((availW - cardW) / (n - 1)))) : 0;
    var totW = n > 0 ? (cardW + (n - 1) * step) : cardW;
    var hh = '<div style="position:relative;display:inline-block;width:' + totW + 'px;height:' + (cardH + 14) + 'px;text-align:left;">';
    for (var ci = 0; ci < n; ci++) {
      var c = myH[ci];
      var isSel = ddz.sel.indexOf(c.id) >= 0;
      hh += '<div class="ddz-hand-card' + (isSel ? ' sel' : '') + '" style="left:' + (ci * step) + 'px;z-index:' + (ci + 1) + ';width:' + cardW + 'px;height:' + cardH + 'px;" onclick="playTap();ddzToggle(\'' + c.id + '\')">' +
        ddzCardInnerHtml(c, '', cardW, cardH, false) + '</div>';
    }
    hh += '</div>';
    handEl.innerHTML = hh;
    updateTurnTimerDisplays();
  }

  // ============================================================================
  // 2. GUANGDONG HONGZHONG MAHJONG ENGINE (1:1 iOS 15+ Laizi Hu, Compass, Horses)
  // ============================================================================
  var mj = {
    phase: 'lobby', // lobby | play | claim | over
    seats: [],
    mySeatIndex: 0,
    wall: [],
    currentTurn: 0,
    drawnTileId: null,
    selectedTileId: null,
    pendingClaim: null,
    winnerSeat: -1,
    winReason: '',
    horseTiles: [],
    hitHorseIds: {},
    multiplier: 1,
    rawMultiplier: 1,
    status: '',
    settled: false,
    multiHumanMatch: false,
    turnToken: 0,
    showTing: false
  };

  function mjSortOrder(suit) {
    if (suit === 'Z') return 0;
    if (suit === 'W') return 1;
    if (suit === 'T') return 2;
    if (suit === 'D') return 3;
    return 4;
  }
  function mjTypeKey(t) {
    if (t.suit === 'W') return t.rank - 1;
    if (t.suit === 'T') return 9 + (t.rank - 1);
    if (t.suit === 'D') return 18 + (t.rank - 1);
    if (t.suit === 'H') return 27 + (t.rank - 1);
    return 33;
  }
  function mjFullName(t) {
    if (t.suit === 'Z') return '\u7ea2\u4e2d';
    if (t.suit === 'H') return MJ_HONORS[t.rank] || '\u5b57';
    var u = t.suit === 'W' ? '\u4e07' : (t.suit === 'T' ? '\u6761' : '\u7b52');
    return t.rank + u;
  }
  function mjImgSrc(t) {
    if (t.suit === 'Z') return 'cards/mj_Z_0_0.jpg';
    return 'cards/mj_' + t.suit + '_' + t.rank + '_0.jpg';
  }
  function mjSortHand(tiles) {
    return tiles.sort(function (a, b) {
      var sa = mjSortOrder(a.suit), sb = mjSortOrder(b.suit);
      if (sa !== sb) return sa - sb;
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.id < b.id ? -1 : 1;
    });
  }
  function mjBuildDeck() {
    var d = [];
    var suits = ['W', 'T', 'D'];
    var s, r, c;
    for (s = 0; s < 3; s++) {
      for (r = 1; r <= 9; r++) {
        for (c = 0; c < 4; c++) d.push({ id: suits[s] + '_' + r + '_' + c, suit: suits[s], rank: r, isLaizi: false });
      }
    }
    for (r = 1; r <= 6; r++) {
      for (c = 0; c < 4; c++) d.push({ id: 'H_' + r + '_' + c, suit: 'H', rank: r, isLaizi: false });
    }
    for (c = 0; c < 4; c++) d.push({ id: 'Z_0_' + c, suit: 'Z', rank: 0, isLaizi: true });
    return shuffleArr(d);
  }

  // Exact 1:1 port of KOnMahjongEngine.swift MahjongEvaluator.canWin
  function mjCanFormMelds(counts, laizi) {
    var firstIdx = -1;
    for (var i = 0; i < 33; i++) { if (counts[i] > 0) { firstIdx = i; break; } }
    if (firstIdx < 0) return (laizi % 3 === 0);
    var c = counts[firstIdx];
    if (c >= 3) {
      counts[firstIdx] -= 3;
      if (mjCanFormMelds(counts, laizi)) { counts[firstIdx] += 3; return true; }
      counts[firstIdx] += 3;
    }
    if (c >= 2 && laizi >= 1) {
      counts[firstIdx] -= 2;
      if (mjCanFormMelds(counts, laizi - 1)) { counts[firstIdx] += 2; return true; }
      counts[firstIdx] += 2;
    }
    if (c >= 1 && laizi >= 2) {
      counts[firstIdx] -= 1;
      if (mjCanFormMelds(counts, laizi - 2)) { counts[firstIdx] += 1; return true; }
      counts[firstIdx] += 1;
    }
    if (firstIdx < 27) {
      var suitBase = Math.floor(firstIdx / 9) * 9;
      for (var st = firstIdx - 2; st <= firstIdx; st++) {
        if (st >= suitBase && st + 2 <= suitBase + 8) {
          var need = 0, used = [];
          for (var k = st; k <= st + 2; k++) {
            if (counts[k] > 0) { counts[k]--; used.push(k); }
            else need++;
          }
          var ok = (laizi >= need) && mjCanFormMelds(counts, laizi - need);
          for (var u = 0; u < used.length; u++) counts[used[u]]++;
          if (ok) return true;
        }
      }
    }
    return false;
  }

  function mjCanWin(hand, meldsCount, extraTile) {
    var all = extraTile ? hand.concat([extraTile]) : hand;
    if (all.length !== 14 - meldsCount * 3) return false;
    var counts = [];
    var i;
    for (i = 0; i < 33; i++) counts[i] = 0;
    var laizi = 0;
    for (i = 0; i < all.length; i++) {
      if (all[i].isLaizi) laizi++;
      else {
        var tk = mjTypeKey(all[i]);
        if (tk >= 0 && tk < 33) counts[tk]++;
      }
    }
    if (laizi >= 4) return true;
    // 7 pairs with Laizi
    if (meldsCount === 0 && all.length === 14) {
      var singles = 0;
      for (i = 0; i < 33; i++) if (counts[i] % 2 === 1) singles++;
      if (laizi >= singles && ((laizi - singles) % 2 === 0)) return true;
    }
    // 2 Laizi as pair
    if (laizi >= 2 && mjCanFormMelds(counts, laizi - 2)) return true;
    // 1 tile + 1 Laizi as pair
    if (laizi >= 1) {
      for (i = 0; i < 33; i++) {
        if (counts[i] >= 1) {
          counts[i]--;
          if (mjCanFormMelds(counts, laizi - 1)) { counts[i]++; return true; }
          counts[i]++;
        }
      }
    }
    // Natural pair
    for (i = 0; i < 33; i++) {
      if (counts[i] >= 2) {
        counts[i] -= 2;
        if (mjCanFormMelds(counts, laizi)) { counts[i] += 2; return true; }
        counts[i] += 2;
      }
    }
    return false;
  }

  function mjReadyTiles(hand, meldsCount) {
    if (hand.length !== 13 - meldsCount * 3) return [];
    var out = [], suits = ['W', 'T', 'D'], s, r, cand;
    for (s = 0; s < 3; s++) {
      for (r = 1; r <= 9; r++) {
        cand = { id: 't_' + suits[s] + '_' + r, suit: suits[s], rank: r, isLaizi: false };
        if (mjCanWin(hand, meldsCount, cand)) out.push(cand);
      }
    }
    for (r = 1; r <= 6; r++) {
      cand = { id: 't_H_' + r, suit: 'H', rank: r, isLaizi: false };
      if (mjCanWin(hand, meldsCount, cand)) out.push(cand);
    }
    var z = { id: 't_Z_0', suit: 'Z', rank: 0, isLaizi: true };
    if (mjCanWin(hand, meldsCount, z)) out.push(z);
    return out;
  }

  function mjBestAIDiscard(hand) {
    var counts = {};
    var i, best = null, worstScore = 999;
    for (i = 0; i < hand.length; i++) {
      if (hand[i].isLaizi) continue;
      var k = hand[i].suit + '_' + hand[i].rank;
      counts[k] = (counts[k] || 0) + 1;
    }
    for (i = 0; i < hand.length; i++) {
      var t = hand[i];
      if (t.isLaizi) continue;
      var sc = (counts[t.suit + '_' + t.rank] || 0) * 3;
      if (t.suit !== 'H') {
        if (counts[t.suit + '_' + (t.rank - 1)]) sc += 2;
        if (counts[t.suit + '_' + (t.rank + 1)]) sc += 2;
        if (counts[t.suit + '_' + (t.rank - 2)]) sc += 1;
        if (counts[t.suit + '_' + (t.rank + 2)]) sc += 1;
      } else {
        sc -= 1;
      }
      if (sc < worstScore) { worstScore = sc; best = t; }
    }
    return best || hand[hand.length - 1];
  }

  function mjSelfKongOptions(seatIdx) {
    var s = mj.seats[seatIdx];
    if (!s || mj.phase !== 'play' || mj.currentTurn !== seatIdx) return [];
    var grouped = {}, res = [], i, k;
    for (i = 0; i < s.hand.length; i++) {
      if (s.hand[i].isLaizi) continue;
      k = s.hand[i].suit + '_' + s.hand[i].rank;
      if (!grouped[k]) grouped[k] = [];
      grouped[k].push(s.hand[i]);
    }
    for (k in grouped) if (grouped.hasOwnProperty(k) && grouped[k].length === 4) res.push({ kind: 'concealed', tile: grouped[k][0] });
    for (i = 0; i < s.melds.length; i++) {
      if (s.melds[i].kind === 'pong') {
        var mk = s.melds[i].tile.suit + '_' + s.melds[i].tile.rank;
        if (grouped[mk] && grouped[mk].length >= 1) res.push({ kind: 'add', tile: grouped[mk][0], meldIdx: i });
      }
    }
    return res;
  }

  function mjStart() {
    clearAllGameTimers();
    hideSettlementModal();
    mj.turnToken++;
    mj.seats = buildLobbySeatModels(4);
    mj.mySeatIndex = 0;
    mj.multiHumanMatch = countRealHumans(mj.seats) > 1;
    mj.settled = false;
    mj.showTing = false;

    var deck = mjBuildDeck();
    var dealerIdx = (W.crOpts.curRound - 1) % 4;
    for (var i = 0; i < 4; i++) {
      mj.seats[i].melds = [];
      mj.seats[i].discards = [];
      mj.seats[i].isDealer = (i === dealerIdx);
      mj.seats[i].lastAction = '';
      var base13 = mjSortHand(deck.splice(0, 13));
      if (i === dealerIdx) {
        var d14 = deck.shift();
        mj.seats[i].hand = base13.concat([d14]);
        mj.drawnTileId = d14.id;
      } else {
        mj.seats[i].hand = base13;
      }
    }
    mj.wall = deck;
    mj.selectedTileId = null;
    mj.pendingClaim = null;
    mj.winnerSeat = -1;
    mj.winReason = '';
    mj.horseTiles = [];
    mj.hitHorseIds = {};
    mj.multiplier = 1;
    mj.rawMultiplier = 1;
    mj.phase = 'play';
    mj.currentTurn = dealerIdx;
    mj.status = '\ud83c\udc04 \u7b2c ' + W.crOpts.curRound + ' \u5c40\u5f00\u59cb\uff01[' + mj.seats[dealerIdx].name + '] \u5750\u5e84\u5148\u51fa\u724c\uff08\u7ea2\u4e2d=\u8d56\u5b50\uff09';
    mjRender();
    mjStartTurnFlow();
  }
  W.mjStart = mjStart;

  function mjStartTurnFlow() {
    if (mj.phase !== 'play' && mj.phase !== 'claim') return;
    broadcastStateSync(1);
    var tok = mj.turnToken;
    var lim = (mj.phase === 'claim') ? Math.min(12, W.crOpts.timer || 12) : (W.crOpts.timer || 20);
    startTurnTimer(lim, function () {
      if (mj.turnToken !== tok) return;
      if (mj.phase === 'claim') mjResolveClaimAllPass();
      else if (mj.phase === 'play') {
        var act = mj.currentTurn;
        var disc = mjBestAIDiscard(mj.seats[act].hand);
        if (disc) mjExecuteDiscard(act, disc.id);
      }
    });
    if (mj.phase === 'play' && mj.seats[mj.currentTurn].isAI) {
      var actIdx = mj.currentTurn;
      setTimeout(function () {
        if (mj.turnToken !== tok || mj.phase !== 'play' || mj.currentTurn !== actIdx) return;
        if (mj.drawnTileId && mjCanWin(mj.seats[actIdx].hand, mj.seats[actIdx].melds.length, null)) {
          mjExecuteWin(actIdx);
          return;
        }
        var kongs = mjSelfKongOptions(actIdx);
        if (kongs.length > 0) {
          mjExecuteSelfKong(actIdx, kongs[0]);
          return;
        }
        var dTile = mjBestAIDiscard(mj.seats[actIdx].hand);
        if (dTile) mjExecuteDiscard(actIdx, dTile.id);
      }, 650);
    } else if (mj.phase === 'claim' && mj.pendingClaim) {
      // If my seat is NOT eligible to claim, let AI resolve quickly
      var cl = mj.pendingClaim;
      var myWait = (cl.pongSeats.indexOf(mj.mySeatIndex) >= 0 || cl.kongSeats.indexOf(mj.mySeatIndex) >= 0) && cl.passed.indexOf(mj.mySeatIndex) < 0;
      if (!myWait) {
        setTimeout(function () {
          if (mj.turnToken !== tok || mj.phase !== 'claim' || !mj.pendingClaim) return;
          mjResolveAIClaims();
        }, 550);
      }
    }
  }

  function mjResolveAIClaims() {
    var cl = mj.pendingClaim;
    if (!cl) return;
    var i, sIdx;
    for (i = 0; i < cl.kongSeats.length; i++) {
      sIdx = cl.kongSeats[i];
      if (mj.seats[sIdx].isAI && cl.passed.indexOf(sIdx) < 0) {
        mjHandleClaimResponse(sIdx, 'kong'); return;
      }
    }
    for (i = 0; i < cl.pongSeats.length; i++) {
      sIdx = cl.pongSeats[i];
      if (mj.seats[sIdx].isAI && cl.passed.indexOf(sIdx) < 0) {
        if (W.crOpts.ai === 'casual' && Math.random() < 0.35) {
          cl.passed.push(sIdx);
        } else {
          mjHandleClaimResponse(sIdx, 'pong'); return;
        }
      }
    }
    mjResolveClaimAllPass();
  }

  function mjExecuteDiscard(actor, tileId) {
    if (mj.phase !== 'play' || mj.currentTurn !== actor) return;
    var s = mj.seats[actor];
    var idx = -1;
    for (var i = 0; i < s.hand.length; i++) if (s.hand[i].id === tileId) { idx = i; break; }
    if (idx < 0) return;
    mj.turnToken++;
    var tile = s.hand.splice(idx, 1)[0];
    s.hand = mjSortHand(s.hand);
    s.discards.push(tile);
    s.lastAction = '\u6253\u51fa ' + mjFullName(tile);
    mj.drawnTileId = null;
    if (actor === mj.mySeatIndex) mj.selectedTileId = null;

    // Check Pong / Exposed Kong claims (NO Chow; Red Dragon cannot be claimed)
    var kongSeats = [], pongSeats = [];
    if (!tile.isLaizi) {
      for (var off = 1; off <= 3; off++) {
        var si = (actor + off) % 4;
        var same = 0;
        for (var j = 0; j < mj.seats[si].hand.length; j++) {
          var ht = mj.seats[si].hand[j];
          if (ht.suit === tile.suit && ht.rank === tile.rank) same++;
        }
        if (same >= 3) kongSeats.push(si);
        if (same >= 2) pongSeats.push(si);
      }
    }
    if (kongSeats.length > 0 || pongSeats.length > 0) {
      mj.pendingClaim = { discarder: actor, tile: tile, kongSeats: kongSeats, pongSeats: pongSeats, passed: [] };
      mj.phase = 'claim';
      mj.status = '\u26a1 [' + s.name + '] \u6253\u51fa ' + mjFullName(tile) + '\uff01\u7b49\u5f85\u54cd\u5e94 \u78b0/\u6760';
      mjRender();
      mjStartTurnFlow();
    } else {
      mjDrawForSeat((actor + 1) % 4, null);
    }
  }

  function mjHandleClaimResponse(seatIdx, action) {
    var cl = mj.pendingClaim;
    if (mj.phase !== 'claim' || !cl) return;
    if (action === 'kong' && cl.kongSeats.indexOf(seatIdx) >= 0) {
      mj.turnToken++;
      mj.seats[cl.discarder].discards.pop();
      var rem = [];
      for (var i = 0; i < mj.seats[seatIdx].hand.length; i++) {
        var t = mj.seats[seatIdx].hand[i];
        if (!(t.suit === cl.tile.suit && t.rank === cl.tile.rank)) rem.push(t);
      }
      mj.seats[seatIdx].hand = rem;
      mj.seats[seatIdx].melds.push({ kind: 'exposedKong', tile: cl.tile });
      mj.seats[seatIdx].lastAction = '\u660e\u6760 ' + mjFullName(cl.tile);
      mj.pendingClaim = null;
      mj.phase = 'play';
      safeGameVoice('mj_gang', mj.seats[seatIdx].charId);
      mjDrawForSeat(seatIdx, '\ud83d\udd25 [' + mj.seats[seatIdx].name + '] \u660e\u6760 ' + mjFullName(cl.tile) + ' \u8865\u724c');
      return;
    }
    if (action === 'pong' && cl.pongSeats.indexOf(seatIdx) >= 0) {
      mj.turnToken++;
      mj.seats[cl.discarder].discards.pop();
      var removed = 0, rem2 = [];
      for (var j = 0; j < mj.seats[seatIdx].hand.length; j++) {
        var t2 = mj.seats[seatIdx].hand[j];
        if (removed < 2 && t2.suit === cl.tile.suit && t2.rank === cl.tile.rank) { removed++; }
        else rem2.push(t2);
      }
      mj.seats[seatIdx].hand = rem2;
      mj.seats[seatIdx].melds.push({ kind: 'pong', tile: cl.tile });
      mj.seats[seatIdx].lastAction = '\u78b0 ' + mjFullName(cl.tile);
      mj.pendingClaim = null;
      mj.drawnTileId = null;
      mj.phase = 'play';
      mj.currentTurn = seatIdx;
      mj.status = '\ud83d\udca5 [' + mj.seats[seatIdx].name + '] \u78b0\u4e86 ' + mjFullName(cl.tile) + '\uff01\u8bf7\u51fa\u724c';
      safeGameVoice('mj_peng', mj.seats[seatIdx].charId);
      mjRender();
      mjStartTurnFlow();
      return;
    }
    if (action === 'pass') {
      if (cl.passed.indexOf(seatIdx) < 0) cl.passed.push(seatIdx);
      mjResolveAIClaims();
    }
  }

  function mjResolveClaimAllPass() {
    var cl = mj.pendingClaim;
    if (!cl) return;
    mj.turnToken++;
    mj.pendingClaim = null;
    mjDrawForSeat((cl.discarder + 1) % 4, null);
  }

  function mjExecuteSelfKong(actor, opt) {
    if (mj.phase !== 'play' || mj.currentTurn !== actor || !opt) return;
    mj.turnToken++;
    var s = mj.seats[actor];
    if (opt.kind === 'concealed') {
      var rem = [];
      for (var i = 0; i < s.hand.length; i++) {
        if (!(s.hand[i].suit === opt.tile.suit && s.hand[i].rank === opt.tile.rank)) rem.push(s.hand[i]);
      }
      s.hand = rem;
      s.melds.push({ kind: 'concealedKong', tile: opt.tile });
      s.lastAction = '\u6697\u6760 ' + mjFullName(opt.tile);
    } else {
      for (var j = 0; j < s.hand.length; j++) {
        if (s.hand[j].suit === opt.tile.suit && s.hand[j].rank === opt.tile.rank) { s.hand.splice(j, 1); break; }
      }
      s.melds[opt.meldIdx].kind = 'exposedKong';
      s.lastAction = '\u8865\u6760 ' + mjFullName(opt.tile);
    }
    safeGameVoice('mj_gang', s.charId);
    mjDrawForSeat(actor, '\ud83c\udf89 [' + s.name + '] \u6760\u724c\u5e76\u8865\u6478\u4e00\u5f20');
  }

  function mjDrawForSeat(seatIdx, prefix) {
    if (mj.wall.length === 0) {
      mjFinishDraw();
      return;
    }
    var drawn = mj.wall.shift();
    mj.seats[seatIdx].hand.push(drawn);
    mj.drawnTileId = drawn.id;
    mj.phase = 'play';
    mj.currentTurn = seatIdx;
    mj.status = prefix || ('\ud83c\udc04 \u8f6e\u5230 [' + mj.seats[seatIdx].name + '] \u51fa\u724c\uff08\u4f59 ' + mj.wall.length + ' \u5f20\uff09');
    mjRender();
    mjStartTurnFlow();
  }

  function mjFinishDraw() {
    if (mj.settled) return;
    mj.settled = true;
    clearAllGameTimers();
    mj.phase = 'over';
    mj.winnerSeat = -1;
    mj.winReason = t3('\u8352\u5e84\u6d41\u5c40\uff08\u724c\u5899\u5df2\u6478\u5b8c\uff09', '\u8352\u838a\u6d41\u5c40', 'Wall Empty - Draw');
    for (var i = 0; i < 4; i++) mj.seats[i].lastRoundCoinDelta = 0;
    recordRoundIntoSession(mj.seats, []);
    mj.status = '\ud83c\udf0a ' + mj.winReason;
    if (isCurrentRoundFinal()) {
      crMatchSession.finalSettled = true;
      mjRender();
      broadcastStateSync(1);
      showFinalMatchSettlementModal('\ud83c\udf0a ' + t3('\u6d41\u5c40', '\u6d41\u5c40', 'Draw Game'), mj.winReason, mj.seats, mj.multiHumanMatch, null);
    } else {
      mjRender();
      broadcastStateSync(1);
      showSettlementModal('\ud83c\udf0a ' + t3('\u6d41\u5c40', '\u6d41\u5c40', 'Draw Game'), mj.winReason, mj.seats, mj.multiHumanMatch, null);
    }
  }

  function mjExecuteWin(winnerIdx) {
    if (mj.settled) return;
    mj.settled = true;
    clearAllGameTimers();
    var wSeat = mj.seats[winnerIdx];
    var laiziCnt = 0, i;
    for (i = 0; i < wSeat.hand.length; i++) if (wSeat.hand[i].isLaizi) laiziCnt++;
    var hasRed = laiziCnt > 0;
    var targetHorses = hasRed ? 4 : 6;
    var hCnt = Math.min(targetHorses, mj.wall.length);
    mj.horseTiles = [];
    mj.hitHorseIds = {};
    var hits = 0;
    for (i = 0; i < hCnt; i++) {
      var ht = mj.wall.shift();
      mj.horseTiles.push(ht);
      var isHit = ht.isLaizi || ((ht.suit === 'W' || ht.suit === 'T' || ht.suit === 'D') && (ht.rank === 1 || ht.rank === 5 || ht.rank === 9));
      if (isHit) { hits++; mj.hitHorseIds[ht.id] = true; }
    }
    var kongCnt = 0;
    for (i = 0; i < wSeat.melds.length; i++) {
      if (wSeat.melds[i].kind === 'exposedKong' || wSeat.melds[i].kind === 'concealedKong') kongCnt++;
    }
    var rawMult = (2 + hits) * (laiziCnt >= 4 ? 2 : (hasRed ? 1 : 2)) * Math.pow(2, kongCnt);
    var cap = getCapMultiplier();
    var mult = applyCapMultiplier(rawMult);
    var wasCapped = (cap > 0 && rawMult > cap);
    mj.rawMultiplier = rawMult;
    mj.multiplier = mult;

    var ante = getStake();
    var unitStake = ante * mult;
    for (i = 0; i < 4; i++) {
      mj.seats[i].lastRoundCoinDelta = 0;
      if (mj.seats[i].isAI) {
        mj.seats[i].coins = AI_DEFAULT_COINS;
        mj.seats[i].sessionCoinDelta = 0;
      }
    }

    if (mj.multiHumanMatch && !wSeat.isAI) {
      // Only real humans settle coins at Ante * Effective Multiplier; AI stays 1000 & excluded!
      var otherHumans = [];
      for (i = 0; i < 4; i++) if (!mj.seats[i].isAI && i !== winnerIdx) otherHumans.push(i);
      if (otherHumans.length > 0) {
        var gain = unitStake * otherHumans.length;
        wSeat.lastRoundCoinDelta = gain;
        wSeat.sessionCoinDelta = (wSeat.sessionCoinDelta || 0) + gain;
        var deltas = {};
        deltas[wSeat.peerName] = gain;
        if (wSeat.isMe) applyMyCoinDelta(gain);
        else wSeat.coins = Math.max(0, (wSeat.coins || AI_DEFAULT_COINS) + gain);
        for (var j = 0; j < otherHumans.length; j++) {
          var oi = otherHumans[j];
          mj.seats[oi].lastRoundCoinDelta = -unitStake;
          mj.seats[oi].sessionCoinDelta = (mj.seats[oi].sessionCoinDelta || 0) - unitStake;
          deltas[mj.seats[oi].peerName] = -unitStake;
          if (mj.seats[oi].isMe) applyMyCoinDelta(-unitStake);
          else mj.seats[oi].coins = Math.max(0, (mj.seats[oi].coins || AI_DEFAULT_COINS) - unitStake);
        }
        sendCRPacket({
          kind: 'coinSettlement',
          roomCode: wireRoomCodeForGame(1),
          ante: ante,
          coinAnte: ante,
          maxMultiplier: cap,
          capMultiplier: cap,
          multiplier: mult,
          deltas: deltas
        });
        if (isQQBound() && typeof W.callNative === 'function') {
          setTimeout(function () { W.callNative('qqcoinsrefresh'); }, 1500);
        }
      }
    }

    recordRoundIntoSession(mj.seats, [winnerIdx]);

    mj.pendingClaim = null;
    mj.winnerSeat = winnerIdx;
    mj.phase = 'over';
    var kongTxt = kongCnt > 0 ? t3(' \u00b7 \u6760\u00d7' + Math.pow(2, kongCnt), ' \u00b7 \u69d3\u00d7' + Math.pow(2, kongCnt), ' \u00b7 Kong x' + Math.pow(2, kongCnt)) : '';
    var capNote = wasCapped ? t3('\u00b7\u5df2\u5c01\u9876', '\u00b7\u5df2\u5c01\u9802', '\u00b7Capped') : (cap === 0 ? t3('\u00b7\u4e0d\u5c01\u9876', '\u00b7\u4e0d\u5c01\u9802', '\u00b7Unlimited') : '');
    mj.winReason = (laiziCnt >= 4 ? '\u56db\u7ea2\u4e2d\u81ea\u6478' : '\u81ea\u6478\u80e1\u724c') + ' (x' + mult + capNote + ') \u00b7 ' + formatAnteCompact(ante) + kongTxt + ' \u00b7 ' + (hasRed ? '\u6709\u7ea2\u4e2d4\u9a6c' : '\u65e0\u7ea2\u4e2d6\u9a6c') + ' \u4e2d' + hits + '\u9a6c';
    wSeat.lastAction = '\ud83c\udf89 \u81ea\u6478\u80e1!';
    mj.status = '\ud83c\udf89 [' + wSeat.name + '] ' + mj.winReason;
    safeGameVoice('mj_hu', wSeat.charId);

    // Build Horse Tiles + Winning Hand Extra HTML
    var extra = '<div style="margin-bottom:5px;text-align:center;">';
    for (i = 0; i < wSeat.melds.length; i++) {
      var m = wSeat.melds[i];
      var cnt = m.kind === 'pong' ? 3 : 4;
      extra += '<span style="display:inline-block;margin-right:3px;padding:1px;background:rgba(0,0,0,0.35);border-radius:3px;">';
      for (var mc = 0; mc < cnt; mc++) extra += '<img src="' + mjImgSrc(m.tile) + '" style="width:16px;height:22px;vertical-align:middle;">';
      extra += '</span>';
    }
    for (i = 0; i < wSeat.hand.length; i++) {
      extra += '<img src="' + mjImgSrc(wSeat.hand[i]) + '" style="width:17px;height:24px;margin:0 1px;vertical-align:middle;border-radius:2px;' + (wSeat.hand[i].isLaizi ? 'border:1px solid #fad048;' : '') + '">';
    }
    extra += '</div>';
    if (mj.horseTiles.length > 0) {
      extra += '<div style="background:rgba(0,0,0,0.38);border:1px solid rgba(250,208,72,0.5);border-radius:7px;padding:4px 6px;text-align:center;">';
      extra += '<div style="font-size:10px;font-weight:bold;color:#fad048;margin-bottom:3px;">\ud83d\udc0e ' + (hasRed ? '\u6709\u7ea2\u4e2d\u64784\u9a6c' : '\u65e0\u7ea2\u4e2d\u64786\u9a6c') + ' \u00b7 \u4e2d ' + hits + '/' + mj.horseTiles.length + ' \u9a6c</div>';
      for (i = 0; i < mj.horseTiles.length; i++) {
        var hTile = mj.horseTiles[i];
        var hit = !!mj.hitHorseIds[hTile.id];
        extra += '<span style="display:inline-block;margin:0 3px;text-align:center;">' +
          '<img src="' + mjImgSrc(hTile) + '" style="width:22px;height:31px;border-radius:3px;display:block;margin:0 auto;border:' + (hit ? '2px solid #facc15' : '1px solid rgba(255,255,255,0.25)') + ';">' +
          '<span style="font-size:8px;font-weight:bold;color:' + (hit ? '#facc15' : '#94a3b8') + ';">' + (hit ? '\u4e2d\u9a6c' : mjFullName(hTile)) + '</span></span>';
      }
      extra += '</div>';
    }
    if (isCurrentRoundFinal()) {
      crMatchSession.finalSettled = true;
      mjRender();
      broadcastStateSync(1);
      showFinalMatchSettlementModal('\ud83c\udf89 ' + t3('\u80e1\u724c\u5927\u5409\uff01', '\u7cca\u724c\u5927\u5409\uff01', 'Mahjong Win!'), '[' + wSeat.name + '] ' + mj.winReason, mj.seats, mj.multiHumanMatch, extra);
    } else {
      mjRender();
      broadcastStateSync(1);
      showSettlementModal('\ud83c\udf89 ' + t3('\u80e1\u724c\u5927\u5409\uff01', '\u7cca\u724c\u5927\u5409\uff01', 'Mahjong Win!'), '[' + wSeat.name + '] ' + mj.winReason, mj.seats, mj.multiHumanMatch, extra, { multiplier: mult });
    }
  }

  // Mahjong UI handlers
  W.mjTapTile = function (tileId) {
    if (mj.phase !== 'play' || mj.currentTurn !== mj.mySeatIndex) return;
    if (mj.selectedTileId === tileId) {
      mjExecuteDiscard(mj.mySeatIndex, tileId);
    } else {
      mj.selectedTileId = tileId;
      mjRender();
    }
  };
  W.mjDiscardSelected = function () {
    if (mj.phase !== 'play' || mj.currentTurn !== mj.mySeatIndex || !mj.selectedTileId) return;
    mjExecuteDiscard(mj.mySeatIndex, mj.selectedTileId);
  };
  W.mjClaimAct = function (act) {
    if (mj.phase !== 'claim') return;
    mjHandleClaimResponse(mj.mySeatIndex, act);
  };
  W.mjSelfHu = function () {
    if (mj.phase !== 'play' || mj.currentTurn !== mj.mySeatIndex || !mj.drawnTileId) return;
    var me = mj.seats[mj.mySeatIndex];
    if (mjCanWin(me.hand, me.melds.length, null)) {
      mjExecuteWin(mj.mySeatIndex);
    } else {
      mj.status = t3('\u5f53\u524d\u724c\u578b\u5c1a\u672a\u80e1\u724c\uff0c\u8bf7\u7ee7\u7eed\u6478\u6253\uff01', '\u7576\u524d\u724c\u578b\u5c1a\u672a\u7cca\u724c\uff01', 'Hand is not winning yet!');
      mjRender();
    }
  };
  W.mjSelfKong = function () {
    var opts = mjSelfKongOptions(mj.mySeatIndex);
    if (opts.length > 0) mjExecuteSelfKong(mj.mySeatIndex, opts[0]);
  };
  W.mjToggleTing = function () {
    mj.showTing = !mj.showTing;
    mjRender();
  };

  function mjBackRowHtml(count, vertical) {
    var n = Math.min(vertical ? 8 : 13, Math.max(0, count));
    var h = '';
    for (var i = 0; i < n; i++) {
      h += vertical ? '<div class="mj-back-v"></div>' : '<span class="mj-back-h"></span>';
    }
    return h;
  }
  function mjRiverHtml(arr, maxShow) {
    if (!arr || arr.length === 0) return '';
    var sub = arr.slice(-(maxShow || 12));
    var h = '';
    for (var i = 0; i < sub.length; i++) {
      var isLast = (i === sub.length - 1);
      h += '<img src="' + mjImgSrc(sub[i]) + '" class="mj-riv-t' + (isLast ? ' latest' : '') + '">';
    }
    return h;
  }
  function mjMeldsHtml(melds, small) {
    if (!melds || melds.length === 0) return '';
    var w = small ? 14 : 20, ht = small ? 20 : 28;
    var out = '';
    for (var m = 0; m < melds.length; m++) {
      var cnt = melds[m].kind === 'pong' ? 3 : 4;
      out += '<span class="mj-meld-grp">';
      for (var k = 0; k < cnt; k++) {
        if (melds[m].kind === 'concealedKong' && k !== 2) {
          out += '<span class="mj-back-h" style="width:' + w + 'px;height:' + ht + 'px;"></span>';
        } else {
          out += '<img src="' + mjImgSrc(melds[m].tile) + '" style="width:' + w + 'px;height:' + ht + 'px;vertical-align:bottom;border-radius:2px;">';
        }
      }
      out += '</span>';
    }
    return out;
  }
  function mjSeatBadgeHtml(seat, isTurn) {
    return '<div class="mj-seat-badge' + (isTurn ? ' turn' : '') + '">' +
      '<table style="border-collapse:collapse;"><tr>' +
      '<td><img src="sprites/' + seat.charKey + '.png" style="height:24px;width:auto;max-width:22px;display:block;margin-right:3px;"></td>' +
      '<td style="text-align:left;"><div style="font-size:9px;font-weight:bold;color:#fff;white-space:nowrap;max-width:68px;overflow:hidden;text-overflow:ellipsis;">' + esc(seat.name) + (seat.isDealer ? ' <span class="mj-dlr">\u5e84</span>' : '') + '</div>' +
      '<div style="font-size:8px;color:#fad048;white-space:nowrap;">' + seatCoinText(seat, true) + ' \u00b7 ' + seat.hand.length + '\u5f20</div></td>' +
      '</tr></table></div>';
  }

  function mjRender() {
    if (!mj.seats || mj.seats.length < 4) return;
    var oppIdx = (mj.mySeatIndex + 2) % 4;
    var leftIdx = (mj.mySeatIndex + 3) % 4;
    var rightIdx = (mj.mySeatIndex + 1) % 4;
    var me = mj.seats[mj.mySeatIndex];
    var opp = mj.seats[oppIdx];
    var lSeat = mj.seats[leftIdx];
    var rSeat = mj.seats[rightIdx];

    byId('mjBanner').innerHTML = '\ud83c\udc04 ' + esc(mj.status);

    // Top row: Opposite seat badge + standing green tile backs + Wall & Ante/Cap badges
    var mjCapLbl = formatCapText(getCapMultiplier());
    var mjAnteCapTxt = formatAnteCompact(getStake()) + ' \u00b7 ' + (getCapMultiplier() === 0 ? mjCapLbl : (t3('\u5c01\u9876', '\u5c01\u9802', 'Cap ') + mjCapLbl));
    byId('mjTopRow').innerHTML =
      '<table style="width:100%;border-collapse:collapse;"><tr>' +
      '<td style="vertical-align:middle;white-space:nowrap;">' + mjSeatBadgeHtml(opp, mj.currentTurn === oppIdx && mj.phase !== 'over') + '</td>' +
      '<td style="vertical-align:middle;text-align:center;white-space:nowrap;">' +
      '<span class="mj-back-tray">' + mjBackRowHtml(opp.hand.length, false) + '</span></td>' +
      '<td style="vertical-align:middle;text-align:right;white-space:nowrap;">' +
      '<div><span class="mj-wall-pill">\u4f59 ' + mj.wall.length + ' \u5f20 \u00b7 \u7b2c' + W.crOpts.curRound + '/' + (W.crOpts.rounds || '\u221e') + '\u5c40 \u00b7 <span id="mjTimerPill">\u23f1' + W.crTurnSec + 's</span></span></div>' +
      '<div style="margin-top:2px;"><span class="ddz-pill" id="mjAnteCapPill" style="margin-left:0;">' + esc(mjAnteCapTxt) + '</span></div></td>' +
      '</tr></table>';

    byId('mjOppRiver').innerHTML = mjMeldsHtml(opp.melds, true) + mjRiverHtml(opp.discards, 14);
    byId('mjLeftSeat').innerHTML =
      '<table style="width:100%;border-collapse:collapse;"><tr>' +
      '<td style="width:18px;vertical-align:middle;">' + mjBackRowHtml(lSeat.hand.length, true) + '</td>' +
      '<td style="vertical-align:top;padding-left:3px;">' + mjSeatBadgeHtml(lSeat, mj.currentTurn === leftIdx && mj.phase !== 'over') +
      '<div style="margin-top:2px;">' + mjMeldsHtml(lSeat.melds, true) + '</div>' +
      '<div class="mj-side-riv">' + mjRiverHtml(lSeat.discards, 10) + '</div></td>' +
      '</tr></table>';

    byId('mjRightSeat').innerHTML =
      '<table style="width:100%;border-collapse:collapse;"><tr>' +
      '<td style="vertical-align:top;padding-right:3px;text-align:right;">' + mjSeatBadgeHtml(rSeat, mj.currentTurn === rightIdx && mj.phase !== 'over') +
      '<div style="margin-top:2px;">' + mjMeldsHtml(rSeat.melds, true) + '</div>' +
      '<div class="mj-side-riv" style="text-align:right;">' + mjRiverHtml(rSeat.discards, 10) + '</div></td>' +
      '<td style="width:18px;vertical-align:middle;">' + mjBackRowHtml(rSeat.hand.length, true) + '</td>' +
      '</tr></table>';

    // Center 4-Wind Compass OR Pending Claim Tile
    var tingList = mjReadyTiles(me.hand, me.melds.length);
    var hub = byId('mjCenterHub');
    if (mj.phase === 'claim' && mj.pendingClaim) {
      hub.innerHTML = '<div style="font-size:9.5px;font-weight:bold;color:#fad048;margin-bottom:2px;">\u26a1 \u54cd\u5e94\u724c</div>' +
        '<img src="' + mjImgSrc(mj.pendingClaim.tile) + '" style="width:28px;height:39px;border-radius:4px;border:2px solid #fad048;">';
    } else {
      var nAct = (mj.currentTurn === oppIdx && mj.phase !== 'over') ? ' act' : '';
      var wAct = (mj.currentTurn === leftIdx && mj.phase !== 'over') ? ' act' : '';
      var eAct = (mj.currentTurn === rightIdx && mj.phase !== 'over') ? ' act' : '';
      var sAct = (mj.currentTurn === mj.mySeatIndex && mj.phase !== 'over') ? ' act' : '';
      var ch = '<div class="mj-compass">';
      ch += '<div class="mj-w' + nAct + '">\u5317</div>';
      ch += '<div><span class="mj-w' + wAct + '">\u897f</span><span class="mj-c-sec" id="mjCompassSec">' + (W.crOpts.timer > 0 ? W.crTurnSec : '\u221e') + '</span><span class="mj-w' + eAct + '">\u4e1c</span></div>';
      ch += '<div class="mj-w' + sAct + '">\u5357</div></div>';
      if (tingList.length > 0) {
        ch += '<div style="margin-top:2px;"><span class="mj-ting-pill" onclick="playTap();mjToggleTing()">\ud83d\udca1 \u542c\u724c(' + tingList.length + ')</span></div>';
      }
      if (mj.showTing && tingList.length > 0) {
        ch += '<div class="mj-ting-pop">';
        for (var ti = 0; ti < Math.min(8, tingList.length); ti++) {
          ch += '<img src="' + mjImgSrc(tingList[ti]) + '" style="width:16px;height:22px;margin:1px;border-radius:2px;">';
        }
        ch += '</div>';
      }
      hub.innerHTML = ch;
    }

    byId('mjMyRiver').innerHTML = mjRiverHtml(me.discards, 16);

    // My bottom bar + dynamic action buttons (NO RESET BUTTON!)
    byId('mjMyBadge').innerHTML =
      '<img src="sprites/' + me.charKey + '.png" style="height:22px;width:auto;vertical-align:middle;margin-right:4px;">' +
      '<span style="font-size:10px;font-weight:bold;color:#fff;vertical-align:middle;">' + esc(me.name) + (me.isDealer ? ' <span class="mj-dlr">\u5e84</span>' : '') + ' \u00b7 ' + seatCoinText(me, false) + '</span>';

    var ab = byId('mjActionBar');
    var actHtml = '';
    if (mj.phase === 'claim' && mj.pendingClaim) {
      var cl = mj.pendingClaim;
      var canKong = cl.kongSeats.indexOf(mj.mySeatIndex) >= 0 && cl.passed.indexOf(mj.mySeatIndex) < 0;
      var canPong = cl.pongSeats.indexOf(mj.mySeatIndex) >= 0 && cl.passed.indexOf(mj.mySeatIndex) < 0;
      if (canKong) actHtml += '<span class="ddz-abtn red" onclick="playTap();mjClaimAct(\'kong\')">\u6760</span>';
      if (canPong) actHtml += '<span class="ddz-abtn blue" onclick="playTap();mjClaimAct(\'pong\')">\u78b0</span>';
      if (canKong || canPong) actHtml += '<span class="ddz-abtn gray" onclick="playTap();mjClaimAct(\'pass\')">\u8fc7</span>';
    } else if (mj.phase === 'play' && mj.currentTurn === mj.mySeatIndex) {
      var canHu = !!(mj.drawnTileId && mjCanWin(me.hand, me.melds.length, null));
      var sKongs = mjSelfKongOptions(mj.mySeatIndex);
      if (canHu) actHtml += '<span class="ddz-abtn red" onclick="playTap();mjSelfHu()">\ud83c\udf89 \u81ea\u6478\u80e1</span>';
      if (sKongs.length > 0) actHtml += '<span class="ddz-abtn blue" onclick="playTap();mjSelfKong()">\u6760</span>';
      if (mj.selectedTileId) actHtml += '<span class="ddz-abtn green" onclick="playTap();mjDiscardSelected()">\u6253\u51fa</span>';
      else actHtml += '<span style="font-size:9.5px;color:#6df2a3;font-weight:bold;">\ud83d\udc49 \u70b9\u724c\u9009\u4e2d/\u518d\u70b9\u6253\u51fa</span>';
    } else if (mj.phase === 'over') {
      if (crMatchSession.finalSettled || isCurrentRoundFinal()) {
        actHtml += '<span class="ddz-abtn red" onclick="playTap();crReopenFinalSettle()">\ud83c\udfc6 ' + t3('\u67e5\u770b\u603b\u7ed3\u7b97', '\u67e5\u770b\u7e3d\u7d50\u7b97', 'Final Summary') + '</span>';
      } else {
        actHtml += '<span class="ddz-abtn red" onclick="playTap();crPlayAgainFromSettle()">\u25b6 ' + t3('\u4e0b\u4e00\u5c40', '\u4e0b\u4e00\u5c40', 'Next Round') + '</span>';
      }
    } else {
      actHtml += '<span style="font-size:9.5px;color:#fad048;">\u7b49\u5f85\u5bf9\u624b...</span>';
    }
    ab.innerHTML = actHtml;

    // My Melds + Hand Tiles (Zero Crowding — computed dynamically to fit 100% in 1 row!)
    var handBox = byId('mjHand');
    var availW = Math.max(300, (handBox.offsetWidth || W.innerWidth || 460) - 12);
    var meldW = me.melds.length * 68;
    var slots = Math.max(1, me.hand.length) + 0.6;
    var tileW = Math.min(34, Math.max(22, Math.floor((availW - meldW - 16) / slots) - 2));
    var tileH = Math.round(tileW * 1.38);

    var hh = mjMeldsHtml(me.melds, false);
    for (var i = 0; i < me.hand.length; i++) {
      var t = me.hand[i];
      var isSel = (mj.selectedTileId === t.id);
      var isDrawn = (mj.drawnTileId === t.id && i === me.hand.length - 1 && me.hand.length > 1);
      hh += '<span class="mj-tile' + (isSel ? ' sel' : '') + (isDrawn ? ' drawn' : '') + (t.isLaizi ? ' hz' : '') + '" style="width:' + tileW + 'px;height:' + tileH + 'px;" onclick="playTap();mjTapTile(\'' + t.id + '\')">' +
        '<img src="' + mjImgSrc(t) + '" onerror="tileFallback(this)">' +
        '<span class="mj-fb" style="display:none;line-height:' + tileH + 'px;">' + mjFullName(t) + '</span>' +
        (t.isLaizi ? '<span class="mj-laizi-tag">\u8d56</span>' : '') +
        '</span>';
    }
    handBox.innerHTML = hh;
    updateTurnTimerDisplays();
  }

  // ============================================================================
  // 3. RUMMIKUB ENGINE (1:1 iOS 15+ Royal-Blue Felt, Wooden Rack, Jokers, Smart AI)
  // ============================================================================
  var rmk = {
    phase: 'lobby', // lobby | play | over
    seats: [],
    mySeatIndex: 0,
    deck: [],
    melds: [], // [{ id, tiles: [...] }]
    turnSnapMelds: null,
    turnSnapHand: null,
    turnPlayedCount: 0,
    turnPlayedPoints: 0,
    sel: [], // tile ids
    currentTurn: 0,
    sortByColor: true, // true=789, false=777
    status: '',
    settled: false,
    multiHumanMatch: false,
    turnToken: 0,
    nextMeldId: 1
  };

  function rmkImgSrc(t) {
    if (t.isJoker) return 'cards/rmk_joker.png';
    return 'cards/rmk_' + t.c + '_' + t.n + '.png';
  }
  function rmkBuildDeck() {
    var d = [], dup, c, n;
    for (dup = 0; dup < 2; dup++) {
      for (c = 1; c <= 4; c++) {
        for (n = 1; n <= 13; n++) {
          d.push({ id: 'r_' + c + '_' + n + '_' + dup, c: c, n: n, isJoker: false });
        }
      }
    }
    d.push({ id: 'r_joker_0', c: 0, n: 0, isJoker: true });
    d.push({ id: 'r_joker_1', c: 0, n: 0, isJoker: true });
    return shuffleArr(d);
  }
  function rmkSortTiles(arr, byColor) {
    return arr.sort(function (a, b) {
      if (a.isJoker !== b.isJoker) return a.isJoker ? 1 : -1;
      if (byColor) {
        if (a.c !== b.c) return a.c - b.c;
        return a.n - b.n;
      } else {
        if (a.n !== b.n) return a.n - b.n;
        return a.c - b.c;
      }
    });
  }
  function rmkCloneMelds(melds) {
    var out = [];
    for (var i = 0; i < melds.length; i++) out.push({ id: melds[i].id, tiles: melds[i].tiles.slice() });
    return out;
  }

  // Exact Rummikub meld validator (Group: 3-4 distinct colors same num; Run: >=3 same color consecutive 1..13)
  function rmkEvalMeld(tiles) {
    if (!tiles || tiles.length < 3) return null;
    var normals = [], jokers = 0, i;
    for (i = 0; i < tiles.length; i++) {
      if (tiles[i].isJoker) jokers++;
      else normals.push(tiles[i]);
    }
    if (normals.length === 0) return { kind: 'group', points: 30 * tiles.length, sorted: tiles.slice() };

    // 1. Check Group (same number, all distinct colors, total <= 4)
    if (tiles.length <= 4) {
      var num0 = normals[0].n, seenCol = {}, okGrp = true;
      for (i = 0; i < normals.length; i++) {
        if (normals[i].n !== num0 || seenCol[normals[i].c]) { okGrp = false; break; }
        seenCol[normals[i].c] = true;
      }
      if (okGrp) {
        return { kind: 'group', points: num0 * tiles.length, sorted: rmkSortTiles(tiles.slice(), true) };
      }
    }

    // 2. Check Run (same color, strictly distinct numbers, gaps fillable by jokers, within 1..13)
    var col0 = normals[0].c, okRun = true;
    var nums = [];
    for (i = 0; i < normals.length; i++) {
      if (normals[i].c !== col0) { okRun = false; break; }
      nums.push(normals[i].n);
    }
    if (okRun) {
      nums.sort(function (a, b) { return a - b; });
      for (i = 1; i < nums.length; i++) if (nums[i] === nums[i - 1]) { okRun = false; break; }
    }
    if (okRun && tiles.length <= 13) {
      var minN = nums[0], maxN = nums[nums.length - 1];
      var span = maxN - minN + 1;
      var gaps = span - nums.length;
      if (gaps <= jokers) {
        var extraJ = jokers - gaps;
        var startN = minN;
        var endN = maxN;
        while (extraJ > 0 && endN < 13) { endN++; extraJ--; }
        while (extraJ > 0 && startN > 1) { startN--; extraJ--; }
        if (extraJ === 0 && (endN - startN + 1) === tiles.length) {
          var pts = ((startN + endN) * tiles.length) / 2;
          // Order tiles cleanly with jokers placed in gaps
          var byNum = {};
          for (i = 0; i < normals.length; i++) byNum[normals[i].n] = normals[i];
          var jPool = [];
          for (i = 0; i < tiles.length; i++) if (tiles[i].isJoker) jPool.push(tiles[i]);
          var ordered = [];
          for (var cur = startN; cur <= endN; cur++) {
            ordered.push(byNum[cur] ? byNum[cur] : jPool.shift());
          }
          return { kind: 'run', points: pts, sorted: ordered };
        }
      }
    }
    return null;
  }

  function rmkHandPoints(hand) {
    var sum = 0;
    for (var i = 0; i < hand.length; i++) sum += hand[i].isJoker ? 30 : hand[i].n;
    return sum;
  }

  function rmkFindBestAIMeld(hand, brokenIce) {
    // Search runs by color and groups by number
    var cands = [], byCol = {}, byNum = {}, jokers = [], i, c, n;
    for (i = 0; i < hand.length; i++) {
      var t = hand[i];
      if (t.isJoker) { jokers.push(t); continue; }
      if (!byCol[t.c]) byCol[t.c] = {};
      if (!byCol[t.c][t.n]) byCol[t.c][t.n] = t;
      if (!byNum[t.n]) byNum[t.n] = {};
      if (!byNum[t.n][t.c]) byNum[t.n][t.c] = t;
    }
    // Groups
    for (n = 1; n <= 13; n++) {
      if (!byNum[n]) continue;
      var grp = [];
      for (c = 1; c <= 4; c++) if (byNum[n][c]) grp.push(byNum[n][c]);
      if (grp.length >= 3) {
        var evG = rmkEvalMeld(grp);
        if (evG) cands.push({ tiles: grp, pts: evG.points });
      } else if (grp.length === 2 && jokers.length >= 1) {
        var grpJ = grp.concat([jokers[0]]);
        var evGJ = rmkEvalMeld(grpJ);
        if (evGJ) cands.push({ tiles: grpJ, pts: evGJ.points });
      }
    }
    // Runs
    for (c = 1; c <= 4; c++) {
      if (!byCol[c]) continue;
      var run = [];
      for (n = 1; n <= 13; n++) {
        if (byCol[c][n]) {
          run.push(byCol[c][n]);
        } else {
          if (run.length >= 3) {
            var evR = rmkEvalMeld(run);
            if (evR) cands.push({ tiles: run.slice(), pts: evR.points });
          }
          run = [];
        }
      }
      if (run.length >= 3) {
        var evR2 = rmkEvalMeld(run);
        if (evR2) cands.push({ tiles: run.slice(), pts: evR2.points });
      }
    }
    cands.sort(function (a, b) { return b.pts - a.pts; });
    if (cands.length === 0) return null;
    if (brokenIce) return [cands[0]];

    // Try to combine non-overlapping melds to reach >= 30 pts for icebreak
    var picked = [], usedIds = {}, totPts = 0;
    for (i = 0; i < cands.length; i++) {
      var ok = true;
      for (var k = 0; k < cands[i].tiles.length; k++) if (usedIds[cands[i].tiles[k].id]) { ok = false; break; }
      if (!ok) continue;
      picked.push(cands[i]);
      totPts += cands[i].pts;
      for (var k2 = 0; k2 < cands[i].tiles.length; k2++) usedIds[cands[i].tiles[k2].id] = true;
      if (totPts >= 30) return picked;
    }
    return null;
  }

  function rmkStart() {
    clearAllGameTimers();
    hideSettlementModal();
    rmk.turnToken++;
    var cnt = W.crOpts.rmkPlayers || 4;
    rmk.seats = buildLobbySeatModels(cnt);
    rmk.mySeatIndex = 0;
    rmk.multiHumanMatch = countRealHumans(rmk.seats) > 1;
    rmk.settled = false;

    rmk.deck = rmkBuildDeck();
    for (var i = 0; i < rmk.seats.length; i++) {
      rmk.seats[i].hand = rmkSortTiles(rmk.deck.splice(0, 14), rmk.sortByColor);
      rmk.seats[i].brokenIce = false;
    }
    rmk.melds = [];
    rmk.sel = [];
    rmk.currentTurn = 0;
    rmk.turnSnapMelds = rmkCloneMelds(rmk.melds);
    rmk.turnSnapHand = rmk.seats[0].hand.slice();
    rmk.turnPlayedCount = 0;
    rmk.turnPlayedPoints = 0;
    rmk.phase = 'play';
    rmk.status = t3('\u62c9\u5bc6\u5f00\u5c40\uff01\u8f6e\u5230\u4f60\u51fa\u724c\uff08\u9996\u6b21\u7834\u51b0\u9700 \u226530 \u70b9\uff09', '\u62c9\u5bc6\u958b\u5c40\uff01\u9996\u6b21\u7834\u51b0\u9700 \u226530 \u9ede', 'Rummikub started! 30pt icebreak.');
    rmkRender();
    rmkStartTurnFlow();
  }
  W.rmkStart = rmkStart;

  function rmkStartTurnFlow() {
    if (rmk.phase !== 'play') return;
    broadcastStateSync(2);
    var tok = rmk.turnToken;
    var actor = rmk.currentTurn;
    if (actor === rmk.mySeatIndex) {
      rmk.turnSnapMelds = rmkCloneMelds(rmk.melds);
      rmk.turnSnapHand = rmk.seats[actor].hand.slice();
      rmk.turnPlayedCount = 0;
      rmk.turnPlayedPoints = 0;
      rmk.sel = [];
    }
    startTurnTimer(60, function () {
      if (rmk.turnToken !== tok) return;
      if (actor === rmk.mySeatIndex) {
        if (rmk.turnPlayedCount > 0) rmkUndoTurnInternal();
        rmkExecuteDrawAndNext(actor);
      } else {
        rmkExecuteDrawAndNext(actor);
      }
    });
    if (rmk.seats[actor].isAI) {
      setTimeout(function () {
        if (rmk.turnToken !== tok || rmk.phase !== 'play' || rmk.currentTurn !== actor) return;
        rmkRunAITurn(actor);
      }, 720);
    }
  }

  function rmkRunAITurn(actor) {
    var seat = rmk.seats[actor];
    var played = false;
    var bestList = rmkFindBestAIMeld(seat.hand, seat.brokenIce);
    if (bestList && bestList.length > 0) {
      var usedIds = {};
      for (var b = 0; b < bestList.length; b++) {
        var ev = rmkEvalMeld(bestList[b].tiles);
        if (!ev) continue;
        rmk.melds.push({ id: 'm_' + (rmk.nextMeldId++), tiles: ev.sorted });
        for (var k = 0; k < bestList[b].tiles.length; k++) usedIds[bestList[b].tiles[k].id] = true;
      }
      var rem = [];
      for (var i = 0; i < seat.hand.length; i++) if (!usedIds[seat.hand[i].id]) rem.push(seat.hand[i]);
      seat.hand = rem;
      seat.brokenIce = true;
      played = true;
      rmk.status = '[' + seat.name + '] ' + t3('\u6253\u51fa\u4e86\u65b0\u724c\u7ec4\uff01', '\u6253\u51fa\u4e86\u65b0\u724c\u7d44\uff01', 'played a meld!');
    } else if (seat.brokenIce && rmk.melds.length > 0) {
      // Try appending 1 tile to an existing table meld
      for (var ti = 0; ti < seat.hand.length && !played; ti++) {
        for (var mi = 0; mi < rmk.melds.length; mi++) {
          var comb = rmk.melds[mi].tiles.concat([seat.hand[ti]]);
          var evA = rmkEvalMeld(comb);
          if (evA) {
            rmk.melds[mi].tiles = evA.sorted;
            seat.hand.splice(ti, 1);
            played = true;
            rmk.status = '[' + seat.name + '] ' + t3('\u5411\u684c\u9762\u63a5\u4e86 1 \u5f20\u724c\uff01', '\u5411\u684c\u9762\u63a5\u4e86 1 \u5f35\u724c\uff01', 'extended a meld!');
            break;
          }
        }
      }
    }
    if (seat.hand.length === 0) {
      rmkFinishRound(actor);
      return;
    }
    if (!played) {
      rmkExecuteDrawAndNext(actor);
    } else {
      rmk.turnToken++;
      rmk.currentTurn = (actor + 1) % rmk.seats.length;
      rmkRender();
      rmkStartTurnFlow();
    }
  }

  function rmkExecuteDrawAndNext(actor) {
    rmk.turnToken++;
    if (rmk.deck.length > 0) {
      var t = rmk.deck.shift();
      rmk.seats[actor].hand.push(t);
      rmkSortTiles(rmk.seats[actor].hand, rmk.sortByColor);
      rmk.status = '[' + rmk.seats[actor].name + '] ' + t3('\u6478\u4e86 1 \u5f20\u724c', '\u6478\u4e86 1 \u5f35\u724c', 'drew a tile');
    } else {
      // Deck empty -> lowest remaining hand sum wins
      var bestIdx = 0, bestSum = 99999;
      for (var i = 0; i < rmk.seats.length; i++) {
        var sm = rmkHandPoints(rmk.seats[i].hand);
        if (sm < bestSum) { bestSum = sm; bestIdx = i; }
      }
      rmkFinishRound(bestIdx);
      return;
    }
    rmk.currentTurn = (actor + 1) % rmk.seats.length;
    rmkRender();
    rmkStartTurnFlow();
  }

  function rmkUndoTurnInternal() {
    if (!rmk.turnSnapMelds || !rmk.turnSnapHand) return;
    rmk.melds = rmkCloneMelds(rmk.turnSnapMelds);
    rmk.seats[rmk.mySeatIndex].hand = rmkSortTiles(rmk.turnSnapHand.slice(), rmk.sortByColor);
    rmk.turnPlayedCount = 0;
    rmk.turnPlayedPoints = 0;
    rmk.sel = [];
  }

  function rmkFinishRound(winnerIdx) {
    if (rmk.settled) return;
    rmk.settled = true;
    clearAllGameTimers();
    rmk.phase = 'over';
    var wSeat = rmk.seats[winnerIdx];
    var stake = getStake();
    var i;
    for (i = 0; i < rmk.seats.length; i++) rmk.seats[i].lastRoundCoinDelta = 0;

    if (rmk.multiHumanMatch && !wSeat.isAI) {
      var otherHumans = [];
      for (i = 0; i < rmk.seats.length; i++) if (!rmk.seats[i].isAI && i !== winnerIdx) otherHumans.push(i);
      if (otherHumans.length > 0) {
        var gain = stake * otherHumans.length;
        wSeat.lastRoundCoinDelta = gain;
        wSeat.sessionCoinDelta = (wSeat.sessionCoinDelta || 0) + gain;
        var deltas = {};
        deltas[wSeat.peerName] = gain;
        if (wSeat.isMe) applyMyCoinDelta(gain);
        else wSeat.coins = Math.max(0, (wSeat.coins || AI_DEFAULT_COINS) + gain);
        for (var j = 0; j < otherHumans.length; j++) {
          var oi = otherHumans[j];
          rmk.seats[oi].lastRoundCoinDelta = -stake;
          rmk.seats[oi].sessionCoinDelta = (rmk.seats[oi].sessionCoinDelta || 0) - stake;
          deltas[rmk.seats[oi].peerName] = -stake;
          if (rmk.seats[oi].isMe) applyMyCoinDelta(-stake);
          else rmk.seats[oi].coins = Math.max(0, (rmk.seats[oi].coins || AI_DEFAULT_COINS) - stake);
        }
        sendCRPacket({ kind: 'coinSettlement', roomCode: wireRoomCodeForGame(2), deltas: deltas });
        if (isQQBound() && typeof W.callNative === 'function') {
          setTimeout(function () { W.callNative('qqcoinsrefresh'); }, 1500);
        }
      }
    }

    recordRoundIntoSession(rmk.seats, [winnerIdx]);

    safeGameVoice(winnerIdx === rmk.mySeatIndex ? 'ddz_win' : 'ddz_lose', myCharId());
    var sub = '[' + wSeat.name + '] ' + t3('\u6210\u529f\u83b7\u80dc\uff01', '\u6210\u529f\u7372\u52dd\uff01', 'wins the round!');
    rmk.status = '\ud83c\udfc6 ' + sub;
    if (isCurrentRoundFinal()) {
      crMatchSession.finalSettled = true;
      rmkRender();
      broadcastStateSync(2);
      showFinalMatchSettlementModal('\ud83c\udfc6 ' + t3('\u62c9\u5bc6\u7ed3\u7b97', '\u62c9\u5bc6\u7d50\u7b97', 'Rummikub Round Over'), sub, rmk.seats, rmk.multiHumanMatch, null);
    } else {
      rmkRender();
      broadcastStateSync(2);
      showSettlementModal('\ud83c\udfc6 ' + t3('\u62c9\u5bc6\u7ed3\u7b97', '\u62c9\u5bc6\u7d50\u7b97', 'Rummikub Round Over'), sub, rmk.seats, rmk.multiHumanMatch, null);
    }
  }

  // Rummikub UI Handlers
  W.rmkToggle = function (tid) {
    if (rmk.phase !== 'play') return;
    var p = rmk.sel.indexOf(tid);
    if (p >= 0) rmk.sel.splice(p, 1);
    else rmk.sel.push(tid);
    rmkRender();
  };
  W.rmkSort = function (byColor) {
    rmk.sortByColor = !!byColor;
    if (rmk.seats[rmk.mySeatIndex]) {
      rmkSortTiles(rmk.seats[rmk.mySeatIndex].hand, rmk.sortByColor);
    }
    rmkRender();
  };
  W.rmkMeld = function () {
    if (rmk.phase !== 'play' || rmk.currentTurn !== rmk.mySeatIndex) return;
    var me = rmk.seats[rmk.mySeatIndex];
    var chosen = [];
    for (var i = 0; i < me.hand.length; i++) if (rmk.sel.indexOf(me.hand[i].id) >= 0) chosen.push(me.hand[i]);
    if (chosen.length < 3) {
      rmk.status = t3('\u26a0\ufe0f \u65b0\u51fa\u724c\u7ec4\u81f3\u5c11\u9700\u8981 3 \u5f20\u724c\uff08\u7834\u51b0\u540e\u53ef\u76f4\u63a5\u70b9\u684c\u9762\u724c\u7ec4\u63a5\u724c\uff09', '\u26a0\ufe0f \u65b0\u51fa\u724c\u7d44\u81f3\u5c11\u9700\u8981 3 \u5f35\u724c', 'Select at least 3 tiles for a new meld!');
      rmkRender(); return;
    }
    var ev = rmkEvalMeld(chosen);
    if (!ev) {
      rmk.status = t3('\u26a0\ufe0f \u5fc5\u987b\u4e3a\u540c\u8272\u987a\u5b50\u6216\u5f02\u8272\u523b\u5b50\uff08\u4e0d\u53ef\u91cd\u590d\u8272\uff09\uff01', '\u26a0\ufe0f \u5fc5\u9808\u70ba\u540c\u8272\u9806\u5b50\u6216\u7570\u8272\u523b\u5b50\uff01', 'Must be a valid Run or distinct-color Group!');
      rmkRender(); return;
    }
    rmk.melds.push({ id: 'm_' + (rmk.nextMeldId++), tiles: ev.sorted });
    var idMap = {};
    for (var j = 0; j < chosen.length; j++) idMap[chosen[j].id] = true;
    var rem = [];
    for (var k = 0; k < me.hand.length; k++) if (!idMap[me.hand[k].id]) rem.push(me.hand[k]);
    me.hand = rem;
    rmk.sel = [];
    rmk.turnPlayedCount += chosen.length;
    rmk.turnPlayedPoints += ev.points;
    rmk.status = t3('\u5df2\u653e\u4e0b ' + ev.points + ' \u70b9\uff08\u672c\u56de\u5408\u7d2f\u8ba1 ' + rmk.turnPlayedPoints + ' \u70b9\uff09\uff0c\u53ef\u7ee7\u7eed\u51fa\u724c\u6216\u70b9 \u2713 \u5b8c\u6210', '\u5df2\u653e\u4e0b ' + ev.points + ' \u9ede\uff0c\u53ef\u7e7c\u7e8c\u6216\u9ede \u2713', 'Placed ' + ev.points + ' pts. Tap \u2713 to end turn.');
    rmkRender();
  };
  W.rmkTapMeld = function (meldId) {
    if (rmk.phase !== 'play' || rmk.currentTurn !== rmk.mySeatIndex || rmk.sel.length === 0) return;
    var me = rmk.seats[rmk.mySeatIndex];
    if (!me.brokenIce) {
      rmk.status = t3('\u26a0\ufe0f \u672a\u7834\u51b0\u524d\u4e0d\u80fd\u63a5\u684c\u9762\u724c\u7ec4\uff0c\u8bf7\u5148\u4ece\u624b\u724c\u51fa\u226530\u70b9\u7834\u51b0\uff01', '\u26a0\ufe0f \u672a\u7834\u51b0\u524d\u4e0d\u80fd\u63a5\u724c\uff01', 'Break ice (30 pts from rack) before extending table melds!');
      rmkRender(); return;
    }
    var mIdx = -1;
    for (var i = 0; i < rmk.melds.length; i++) if (rmk.melds[i].id === meldId) { mIdx = i; break; }
    if (mIdx < 0) return;
    var chosen = [];
    for (var j = 0; j < me.hand.length; j++) if (rmk.sel.indexOf(me.hand[j].id) >= 0) chosen.push(me.hand[j]);
    var comb = rmk.melds[mIdx].tiles.concat(chosen);
    var ev = rmkEvalMeld(comb);
    if (!ev) {
      rmk.status = t3('\u26a0\ufe0f \u9009\u4e2d\u724c\u65e0\u6cd5\u63a5\u5165\u8be5\u724c\u7ec4\uff01', '\u26a0\ufe0f \u7121\u6cd5\u63a5\u5165\u8a72\u724c\u7d44\uff01', 'Cannot append selected tiles to that meld!');
      rmkRender(); return;
    }
    rmk.melds[mIdx].tiles = ev.sorted;
    var idMap = {};
    for (var k = 0; k < chosen.length; k++) idMap[chosen[k].id] = true;
    var rem = [];
    for (var h = 0; h < me.hand.length; h++) if (!idMap[me.hand[h].id]) rem.push(me.hand[h]);
    me.hand = rem;
    rmk.sel = [];
    rmk.turnPlayedCount += chosen.length;
    rmk.status = t3('\u63a5\u724c\u6210\u529f\uff01\u70b9 \u2713 \u5b8c\u6210\u56de\u5408', '\u63a5\u724c\u6210\u529f\uff01\u9ede \u2713 \u5b8c\u6210', 'Extended meld! Tap \u2713 to finish turn.');
    rmkRender();
  };
  W.rmkUndo = function () {
    if (rmk.phase !== 'play' || rmk.currentTurn !== rmk.mySeatIndex) return;
    rmkUndoTurnInternal();
    rmk.status = t3('\u5df2\u64a4\u56de\u672c\u56de\u5408\u64cd\u4f5c', '\u5df2\u64a4\u56de\u672c\u56de\u5408\u64cd\u4f5c', 'Turn changes undone.');
    rmkRender();
  };
  W.rmkCommit = function () {
    if (rmk.phase !== 'play' || rmk.currentTurn !== rmk.mySeatIndex) return;
    var me = rmk.seats[rmk.mySeatIndex];
    if (rmk.turnPlayedCount <= 0) {
      W.rmkDraw();
      return;
    }
    if (!me.brokenIce) {
      if (rmk.turnPlayedPoints < 30) {
        rmk.status = t3('\u26a0\ufe0f \u9996\u6b21\u7834\u51b0\u9700 \u226530 \u70b9\uff08\u5f53\u524d ' + rmk.turnPlayedPoints + ' \u70b9\uff09\uff0c\u8bf7\u7ee7\u7eed\u51fa\u724c\u6216\u64a4\u56de\uff01', '\u26a0\ufe0f \u9996\u6b21\u7834\u51b0\u9700 \u226530 \u9ede\uff01', 'Need 30+ pts to break ice (have ' + rmk.turnPlayedPoints + ')!');
        rmkRender(); return;
      }
      me.brokenIce = true;
      safeGameVoice('rmk_ice_break', myCharId());
    }
    if (me.hand.length === 0) {
      rmkFinishRound(rmk.mySeatIndex);
      return;
    }
    rmk.turnToken++;
    rmk.currentTurn = (rmk.currentTurn + 1) % rmk.seats.length;
    rmk.status = t3('\u51fa\u724c\u5b8c\u6210\uff0c\u8f6e\u5230 [' + rmk.seats[rmk.currentTurn].name + ']', '\u51fa\u724c\u5b8c\u6210\uff0c\u8f2a\u5230\u4e0b\u5bb6', 'Turn committed!');
    rmkRender();
    rmkStartTurnFlow();
  };
  W.rmkDraw = function () {
    if (rmk.phase !== 'play' || rmk.currentTurn !== rmk.mySeatIndex) return;
    if (rmk.turnPlayedCount > 0) rmkUndoTurnInternal();
    rmkExecuteDrawAndNext(rmk.mySeatIndex);
  };

  function rmkRender() {
    if (!rmk.seats || rmk.seats.length === 0) return;
    var myTurn = (rmk.phase === 'play' && rmk.currentTurn === rmk.mySeatIndex);
    var me = rmk.seats[rmk.mySeatIndex];

    // Left vertical player column (opponents first, me at bottom)
    var ordered = [];
    for (var i = 0; i < rmk.seats.length; i++) if (i !== rmk.mySeatIndex) ordered.push(rmk.seats[i]);
    ordered.push(me);

    var sHtml = '';
    for (var p = 0; p < ordered.length; p++) {
      var s = ordered[p];
      var isT = (rmk.phase === 'play' && rmk.currentTurn === s.id);
      sHtml += '<div class="rmk-seat-item' + (isT ? ' turn' : '') + '">';
      sHtml += '<div class="rmk-ava-wrap"><img src="sprites/' + s.charKey + '.png" class="rmk-ava-img">' +
        '<span class="rmk-ice ' + (s.brokenIce ? 'ok' : '') + '">' + (s.brokenIce ? '\u2605' : '\u2744') + '</span>' +
        (isT ? '<span class="rmk-turn-clk" id="rmkTurnClock">' + W.crTurnSec + '</span>' : '') + '</div>';
      sHtml += '<div class="rmk-seat-nm">' + esc(s.name) + '</div>';
      sHtml += '<div class="rmk-seat-meta"><img src="cards/rmk_back.png" style="width:9px;height:12px;vertical-align:-2px;margin-right:2px;">' + s.hand.length + ' \u00b7 ' + seatCoinText(s, true) + '</div>';
      sHtml += '</div>';
    }
    byId('rmkLeftSeats').innerHTML = sHtml;

    byId('rmkStatus').innerHTML = t3('\u7b2c' + W.crOpts.curRound + '/' + (W.crOpts.rounds || '\u221e') + '\u5c40 \u00b7 ', '\u7b2c' + W.crOpts.curRound + '/' + (W.crOpts.rounds || '\u221e') + '\u5c40 \u00b7 ', 'R' + W.crOpts.curRound + '/' + (W.crOpts.rounds || '\u221e') + ' \u00b7 ') + esc(rmk.status);

    // Public Table Melds
    var pHtml = '';
    for (var g = 0; g < rmk.melds.length; g++) {
      var m = rmk.melds[g];
      pHtml += '<span class="rmk-meld-box' + (myTurn && rmk.sel.length > 0 && me.brokenIce ? ' target' : '') + '" onclick="playTap();rmkTapMeld(\'' + m.id + '\')">';
      for (var k = 0; k < m.tiles.length; k++) {
        pHtml += '<img src="' + rmkImgSrc(m.tiles[k]) + '" class="rmk-pool-tile">';
      }
      pHtml += '</span>';
    }
    byId('rmkPool').innerHTML = pHtml || '<div class="rmk-watermark">K-ON! Rummikub<div style="font-size:9.5px;margin-top:2px;color:#93c5fd;">' + t3('\u9996\u6b21\u7834\u51b0 \u226530 \u70b9 \u00b7 \u724c\u6c60\u4f59 ' + rmk.deck.length + ' \u5f20', '\u9996\u6b21\u7834\u51b0 \u226530 \u9ede \u00b7 \u4f59 ' + rmk.deck.length + ' \u5f35', '30pt icebreak \u00b7 Pool: ' + rmk.deck.length) + '</div></div>';

    // 2-Row Wooden Rack (Zero crowding!)
    var myH = me.hand;
    var half = Math.max(7, Math.ceil(myH.length / 2));
    var row1 = myH.slice(0, half);
    var row2 = myH.slice(half);
    var rackEl = byId('rmkHand');
    var availW = Math.max(240, (rackEl.offsetWidth || (W.innerWidth - 135) || 320) - 14);
    var tw = Math.min(34, Math.max(22, Math.floor(availW / Math.max(7, row1.length)) - 3));
    var th = Math.round(tw * 1.36);

    function renderRackRow(arr) {
      var out = '<div class="rmk-shelf">';
      for (var ri = 0; ri < arr.length; ri++) {
        var t = arr[ri];
        var sel = rmk.sel.indexOf(t.id) >= 0;
        out += '<span class="rmk-tile' + (sel ? ' sel' : '') + '" style="width:' + tw + 'px;height:' + th + 'px;" onclick="playTap();rmkToggle(\'' + t.id + '\')">' +
          '<img src="' + rmkImgSrc(t) + '" onerror="tileFallback(this)">' +
          '<span class="rmk-fb" style="display:none;line-height:' + th + 'px;">' + (t.isJoker ? 'J' : t.n) + '</span></span>';
      }
      out += '</div>';
      return out;
    }
    rackEl.innerHTML = renderRackRow(row1) + renderRackRow(row2);

    // Right Control Column (789 / 777 + Meld / Undo / Commit / Draw — NO RESET BUTTON!)
    var ctrl = byId('rmkRightCtrls');
    var ch = '<div class="rmk-sort-grp">' +
      '<div class="rmk-sort-btn' + (rmk.sortByColor ? ' on' : '') + '" onclick="playTap();rmkSort(true)">789</div>' +
      '<div class="rmk-sort-btn' + (!rmk.sortByColor ? ' on' : '') + '" onclick="playTap();rmkSort(false)">777</div></div>';
    if (myTurn) {
      if (rmk.sel.length >= 3) {
        ch += '<div class="rmk-act-btn gold" onclick="playTap();rmkMeld()">\u51fa\u724c\u7ec4</div>';
      }
      if (rmk.turnPlayedCount > 0) {
        ch += '<div class="rmk-act-btn red" onclick="playTap();rmkUndo()">\u21ba \u64a4\u56de</div>';
        ch += '<div class="rmk-act-btn green" onclick="playTap();rmkCommit()">\u2713 \u5b8c\u6210</div>';
      } else {
        ch += '<div class="rmk-act-btn draw" onclick="playTap();rmkDraw()"><div style="font-size:18px;line-height:1;">+</div><div style="font-size:9px;margin-top:2px;">\u4f59' + rmk.deck.length + '</div></div>';
      }
    } else if (rmk.phase === 'over') {
      if (crMatchSession.finalSettled || isCurrentRoundFinal()) {
        ch += '<div class="rmk-act-btn red" onclick="playTap();crReopenFinalSettle()">' + t3('\u603b\u7ed3\u7b97', '\u7e3d\u7d50\u7b97', 'Final') + '</div>';
      } else {
        ch += '<div class="rmk-act-btn red" onclick="playTap();crPlayAgainFromSettle()">' + t3('\u4e0b\u4e00\u5c40', '\u4e0b\u4e00\u5c40', 'Next') + '</div>';
      }
    } else {
      ch += '<div class="rmk-act-btn dis"><div style="font-size:14px;">+</div><div style="font-size:9px;">\u4f59' + rmk.deck.length + '</div></div>';
    }
    ctrl.innerHTML = ch;
    updateTurnTimerDisplays();
  }

  W.updateTableHeaderCoins = updateTableHeaderCoins;
  W.crResizeRender = function () {
    if (!isCardTableVisible()) return;
    if (W.crGame === 0) ddzRender();
    else if (W.crGame === 1) mjRender();
    else rmkRender();
  };
  var crResizeTid = null;
  W.addEventListener('resize', function () {
    if (crResizeTid) clearTimeout(crResizeTid);
    crResizeTid = setTimeout(W.crResizeRender, 80);
  }, false);

  // Callback from Deduction iframe to sync coins back into parent Card Room
  W.onDeductionCoinDelta = function (delta) {
    if (typeof delta === 'number' && delta !== 0) {
      applyMyCoinDelta(delta);
    }
  };
  W.getParentCoinState = function () {
    return {
      bound: isQQBound(),
      uid: (W.qqState && W.qqState.uid) ? W.qqState.uid : '',
      coins: getMyCoins(),
      ante: getStake(),
      cap: getCapMultiplier()
    };
  };

  syncCRRuleUI();

})(window);
