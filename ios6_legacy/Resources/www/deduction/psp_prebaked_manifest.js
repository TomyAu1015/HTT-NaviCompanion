/* ============================================================================
 * Pre-Baked PSP K-ON! Ho-kago Live!! 3D Character Atlas Manifest (iOS 6-9 ES5)
 * - Zero WebGL, Zero Three.js, Zero Desktop-Pet Fallback!
 * - Single 2048x1024 PNG Sprite Atlas (SGX543MP2 safe) + Standalone Avatar PNGs
 * ============================================================================ */
(function (global) {
  "use strict";

  var CELL = 128;
  var CHAR_KEYS = ["yui","mio","ritsu","mugi","azusa","ui","sawako","nodoka"];
  var ATLAS_SRC = "psp_prebaked_atlas.png";
  var ATLAS = {};
  var READY = false;
  var LOADING = false;
  var READY_CBS = [];
  var atlasImg = null;

  function buildManifestEntries() {
    for (var r = 0; r < CHAR_KEYS.length; r++) {
      var ck = CHAR_KEYS[r];
      var y = r * CELL;
      var walkR = [];
      var walkL = [];
      for (var f = 0; f < 6; f++) {
        walkR.push({ x: (1 + f) * CELL, y: y, w: CELL, h: CELL });
        walkL.push({ x: (7 + f) * CELL, y: y, w: CELL, h: CELL });
      }
      ATLAS[ck] = {
        key: ck,
        idle: { x: 0, y: y, w: CELL, h: CELL },
        walkR: walkR,
        walkL: walkL,
        dead: { x: 13 * CELL, y: y, w: CELL, h: CELL },
        ghost: { x: 14 * CELL, y: y, w: CELL, h: CELL },
        portrait: { x: 15 * CELL, y: y, w: CELL, h: CELL },
        idleUrl: "avatars/" + ck + "_idle.png",
        portraitUrl: "avatars/" + ck + "_portrait.png"
      };
    }
  }
  buildManifestEntries();

  function fireReady() {
    READY = true;
    global.HTT_PSP_ATLAS = ATLAS;
    var list = READY_CBS.slice();
    READY_CBS.length = 0;
    for (var i = 0; i < list.length; i++) {
      try { list[i](ATLAS); } catch (e) {}
    }
  }

  function init(cb) {
    if (READY) { if (cb) cb(ATLAS); return; }
    if (cb) READY_CBS.push(cb);
    if (LOADING) return;
    LOADING = true;
    atlasImg = new Image();
    atlasImg.onload = function () { fireReady(); };
    atlasImg.onerror = function () { fireReady(); };
    atlasImg.src = ATLAS_SRC;
    if (atlasImg.complete && atlasImg.naturalWidth > 0) {
      fireReady();
    }
  }

  function drawFrame(ctx, charKey, pose, frameIdx, dx, dy, dw, dh) {
    if (!atlasImg || !atlasImg.complete || !atlasImg.naturalWidth) return false;
    var ent = ATLAS[charKey] || ATLAS.yui;
    if (!ent) return false;
    var rect = ent.idle;
    if (pose === "walkR") rect = ent.walkR[(frameIdx || 0) % 6];
    else if (pose === "walkL") rect = ent.walkL[(frameIdx || 0) % 6];
    else if (pose === "dead") rect = ent.dead;
    else if (pose === "ghost") rect = ent.ghost;
    else if (pose === "portrait") rect = ent.portrait;
    ctx.drawImage(atlasImg, rect.x, rect.y, rect.w, rect.h, dx, dy, dw, dh);
    return true;
  }

  global.HTT_PSP_ATLAS = ATLAS;
  global.HTT_PSP_BAKER = {
    init: init,
    isReady: function () { return READY; },
    getImage: function () { return atlasImg; },
    get: function (key) { return ATLAS[key] || ATLAS.yui || null; },
    drawFrame: drawFrame
  };
})(window);
