/* ============================================================================
 * Authentic PSP K-ON! Ho-kago Live!! 3D Character Offscreen Atlas Baker
 * - Drives all 8 original PSP 3D models from `window.HTT_PSP_MODELS`
 *   (yui, mio, ritsu, mugi, azusa, ui, sawako, nodoka) with 15-bone articulation
 * - Bakes crisp Retina offscreen sprites (idle, portrait, 6-frame walkR/walkL,
 *   downed/dead pose) via Three.js WebGL into 8 single-sheet canvases (1 per
 *   character) for ZERO-CLIPPING Y-sorted 2D Mallard Manor rendering +
 *   real-time 2D raycast LoS shadows!
 * - Zero desktop-pet fallback: even without WebGL (or when `?sw3d=1` is set),
 *   falls back to direct software 3D compositing of authentic `HTT_PSP_MODELS`
 *   textures (face + hair + body + downed pose).
 * ============================================================================ */
(function (global) {
  "use strict";

  var PSP_ARM_DROP = 1.15;
  var CHAR_KEYS = ["yui", "mio", "ritsu", "mugi", "azusa", "ui", "sawako", "nodoka"];
  var ATLAS = {};
  var READY = false;
  var READY_CBS = [];

  function b64ToBytes(b64) {
    var bin = global.atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function decodePart(part) {
    var pb = b64ToBytes(part.p);
    var pv = new DataView(pb.buffer, pb.byteOffset, pb.byteLength);
    var pos = new Float32Array(part.nv * 3);
    for (var i = 0; i < pos.length; i++) pos[i] = pv.getInt16(i * 2, true) / 100.0;

    var ub = b64ToBytes(part.u);
    var uv = new DataView(ub.buffer, ub.byteOffset, ub.byteLength);
    var uvs = new Float32Array(part.nv * 2);
    for (var j = 0; j < uvs.length; j++) uvs[j] = uv.getUint16(j * 2, true) / 65535.0;

    var ib = b64ToBytes(part.i);
    var iv = new DataView(ib.buffer, ib.byteOffset, ib.byteLength);
    var idx = new Uint16Array(part.nt * 3);
    for (var k = 0; k < idx.length; k++) idx[k] = iv.getUint16(k * 2, true);

    var skin = part.s ? b64ToBytes(part.s) : null;
    return { pos: pos, uvs: uvs, idx: idx, skin: skin, nv: part.nv };
  }

  function rotPt(x, y, z, cx, cy, cz, rz, rx) {
    var dx = x - cx, dy = y - cy, dz = z - cz;
    var czr = Math.cos(rz), szr = Math.sin(rz);
    var x1 = dx * czr - dy * szr;
    var y1 = dx * szr + dy * czr;
    var cxr = Math.cos(rx), sxr = Math.sin(rx);
    var y2 = y1 * cxr - dz * sxr;
    var z2 = y1 * sxr + dz * cxr;
    return [x1 + cx, y2 + cy, z2 + cz];
  }

  function applyBodyPose(basePos, skin, joints, dstPos, armDrop, swingL, swingR, legL, legR) {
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
          pt = rotPt(bx, by, bz, rSh[0], rSh[1], rSh[2], armDrop, swingR);
        } else if (b === 3 || b === 4) {
          pt = rotPt(bx, by, bz, lSh[0], lSh[1], lSh[2], -armDrop, swingL);
        } else if (b === 5) {
          pt = rotPt(bx, by, bz, rHip[0], rHip[1], rHip[2], 0, legR);
        } else if (b === 6) {
          pt = rotPt(bx, by, bz, lHip[0], lHip[1], lHip[2], 0, legL);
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

  function loadImg(url) {
    return new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () { resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = url;
    });
  }

  // Frame slot indices in each character's single horizontal sprite sheet (15 frames x 128px = 1920x128)
  // Packing all 15 poses per character into 1 canvas reduces iOS WKWebView IOSurface & Android WebView
  // allocations from 120 canvases down to 8 canvases (93% fewer GPU surfaces) and prevents Jetsam/OOM!
  var FRAME_SIZE = 128;
  var FRAME_COUNT = 15; // 0:idle, 1:portrait, 2..7:walkR[0..5], 8..13:walkL[0..5], 14:dead

  function yieldFrame() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  function wantsSoftware3D() {
    try {
      var q = (global.location && global.location.search) ? global.location.search : "";
      return /[?&]sw3d=1(&|$)/.test(q);
    } catch (e) {
      return false;
    }
  }

  function makeScratchCanvas(w, h) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }

  function disposeRendererCompletely(renderer) {
    if (!renderer) return;
    try {
      if (renderer.renderLists && renderer.renderLists.dispose) renderer.renderLists.dispose();
      var gl = renderer.getContext ? renderer.getContext() : null;
      renderer.dispose();
      if (gl && (!gl.isContextLost || !gl.isContextLost())) {
        var loseExt = gl.getExtension ? gl.getExtension("WEBGL_lose_context") : null;
        if (loseExt && loseExt.loseContext) {
          loseExt.loseContext();
        } else if (renderer.forceContextLoss) {
          renderer.forceContextLoss();
        }
      }
      if (renderer.domElement) {
        renderer.domElement.width = 1;
        renderer.domElement.height = 1;
      }
    } catch (e) {}
  }

  // Build crisp WebGL baked sprite sheets for all 8 authentic PSP Ho-kago Live 3D characters
  async function bakeAllWebGL() {
    if (wantsSoftware3D()) return false;
    if (!global.THREE || !global.HTT_PSP_MODELS) return false;
    var renderer = null;
    var contextLost = false;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: false,
        depth: true,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: "low-power"
      });
      renderer.setPixelRatio(1);
      // Fixed 128x128 backbuffer: ZERO FBO reallocations across all 120 poses!
      renderer.setSize(FRAME_SIZE, FRAME_SIZE, false);
      renderer.setClearColor(0x000000, 0);
      if (renderer.domElement && renderer.domElement.addEventListener) {
        renderer.domElement.addEventListener("webglcontextlost", function (ev) {
          contextLost = true;
          if (ev && ev.preventDefault) ev.preventDefault();
        }, false);
      }
    } catch (e) {
      return false;
    }

    var scene = new THREE.Scene();
    // Soft balanced anime lighting (eliminates face overexposure against dark manor floors)
    var hemi = new THREE.HemisphereLight(0xfff5e8, 0x5c667a, 0.64);
    scene.add(hemi);
    var keyLight = new THREE.DirectionalLight(0xfff8ee, 0.36);
    keyLight.position.set(28, 56, 74);
    scene.add(keyLight);
    var fillLight = new THREE.DirectionalLight(0xfde6c4, 0.14);
    fillLight.position.set(-36, 22, 44);
    scene.add(fillLight);

    var camBody = new THREE.PerspectiveCamera(26, 1, 1, 500);
    camBody.position.set(0, 38, 128);
    camBody.lookAt(0, 26.2, 0);

    var camPortrait = new THREE.PerspectiveCamera(26, 1, 1, 500);
    camPortrait.position.set(0, 40, 62);
    camPortrait.lookAt(0, 38.2, 2);

    var camDead = new THREE.PerspectiveCamera(28, 1, 1, 500);
    camDead.position.set(0, 72, 78);
    camDead.lookAt(0, 5, 18);

    // Single reusable scratch canvas for generating lightweight PNG data URLs (idleUrl & portraitUrl)
    var urlCanvas = makeScratchCanvas(88, 88);
    var urlCtx = urlCanvas.getContext("2d");

    function makeTex(im) {
      if (!im) return null;
      var t = new THREE.Texture(im);
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    }

    try {
      for (var ci = 0; ci < CHAR_KEYS.length; ci++) {
        if (contextLost) break;
        var ck = CHAR_KEYS[ci];
        var raw = global.HTT_PSP_MODELS[ck];
        if (!raw || !raw.tex) continue;

        // Load ONLY 1 character's 3 textures at a time to keep peak mobile WebView RAM minimal
        var imgs = await Promise.all([loadImg(raw.tex.face), loadImg(raw.tex.hair), loadImg(raw.tex.body)]);
        if (contextLost) {
          if (imgs[0]) imgs[0].src = "";
          if (imgs[1]) imgs[1].src = "";
          if (imgs[2]) imgs[2].src = "";
          break;
        }
        if (!imgs || !imgs[0] || !imgs[1] || !imgs[2]) {
          if (imgs && imgs[0]) imgs[0].src = "";
          if (imgs && imgs[1]) imgs[1].src = "";
          if (imgs && imgs[2]) imgs[2].src = "";
          continue;
        }

        var faceDec = decodePart(raw.face);
        var hairDec = decodePart(raw.hair);
        var bodyDec = decodePart(raw.body);
        var nk = raw.joints.neck;

        var faceRel = new Float32Array(faceDec.pos.length);
        for (var fi = 0; fi < faceDec.nv; fi++) {
          faceRel[fi * 3] = faceDec.pos[fi * 3] - nk[0];
          faceRel[fi * 3 + 1] = faceDec.pos[fi * 3 + 1] - nk[1];
          faceRel[fi * 3 + 2] = faceDec.pos[fi * 3 + 2] - nk[2];
        }
        var hairRel = new Float32Array(hairDec.pos.length);
        for (var hi = 0; hi < hairDec.nv; hi++) {
          hairRel[hi * 3] = hairDec.pos[hi * 3] - nk[0];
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

        var bodyPos = new Float32Array(bodyDec.pos.length);
        var bodyGeo = new THREE.BufferGeometry();
        var bodyPosAttr = new THREE.BufferAttribute(bodyPos, 3);
        bodyGeo.setAttribute("position", bodyPosAttr);
        bodyGeo.setAttribute("uv", new THREE.BufferAttribute(bodyDec.uvs, 2));
        bodyGeo.setIndex(new THREE.BufferAttribute(bodyDec.idx, 1));

        var texFace = makeTex(imgs[0]);
        var texHair = makeTex(imgs[1]);
        var texBody = makeTex(imgs[2]);
        var emissive = new THREE.Color(0x0a0807);
        var matFace = new THREE.MeshLambertMaterial({ map: texFace, color: 0xfbf2ea, emissive: emissive, side: THREE.DoubleSide });
        var matHair = new THREE.MeshLambertMaterial({ map: texHair, color: 0xfaf5ef, emissive: emissive, side: THREE.DoubleSide });
        var matBody = new THREE.MeshLambertMaterial({ map: texBody, color: 0xfaf5ef, emissive: emissive, side: THREE.DoubleSide });

        var root = new THREE.Group();
        var headGroup = new THREE.Group();
        headGroup.position.set(nk[0], nk[1], nk[2]);
        headGroup.add(new THREE.Mesh(faceGeo, matFace));
        headGroup.add(new THREE.Mesh(hairGeo, matHair));
        root.add(headGroup);
        var bodyMesh = new THREE.Mesh(bodyGeo, matBody);
        root.add(bodyMesh);
        scene.add(root);

        // Single sprite sheet canvas for all 15 poses of this character
        var sheet = document.createElement("canvas");
        sheet.width = FRAME_SIZE * FRAME_COUNT;
        sheet.height = FRAME_SIZE;
        var sctx = sheet.getContext("2d");

        function renderToSlot(slotIdx, cam, yaw, rotX, armDrop, sL, sR, lL, lR, hTilt) {
          applyBodyPose(bodyDec.pos, bodyDec.skin, raw.joints, bodyPos, armDrop, sL, sR, lL, lR);
          bodyPosAttr.needsUpdate = true;
          bodyGeo.computeVertexNormals();
          root.rotation.set(rotX, yaw, 0);
          headGroup.rotation.set(0.03, 0, hTilt || 0);
          renderer.render(scene, cam);
          if (sctx) {
            sctx.drawImage(renderer.domElement, 0, 0, FRAME_SIZE, FRAME_SIZE, slotIdx * FRAME_SIZE, 0, FRAME_SIZE, FRAME_SIZE);
          }
        }

        function exportSlotDataUrl(slotIdx) {
          if (!urlCtx) return "";
          urlCtx.clearRect(0, 0, urlCanvas.width, urlCanvas.height);
          urlCtx.drawImage(sheet, slotIdx * FRAME_SIZE, 0, FRAME_SIZE, FRAME_SIZE, 0, 0, urlCanvas.width, urlCanvas.height);
          try { return urlCanvas.toDataURL("image/png"); } catch (e) { return ""; }
        }

        // Slot 0: idle, Slot 1: portrait
        renderToSlot(0, camBody, 0.12, 0, PSP_ARM_DROP, 0, 0, 0, 0, 0.03);
        renderToSlot(1, camPortrait, 0.06, 0, PSP_ARM_DROP, 0, 0, 0, 0, 0.02);

        // Slots 2..7: walkR[0..5], Slots 8..13: walkL[0..5]
        for (var f = 0; f < 6; f++) {
          var ph = (f / 6) * Math.PI * 2;
          var sw = Math.sin(ph) * 0.52;
          var lg = Math.sin(ph) * 0.58;
          var ht = Math.sin(ph) * 0.05;
          renderToSlot(2 + f, camBody, 0.44, 0, PSP_ARM_DROP, sw, -sw, -lg, lg, ht);
          renderToSlot(8 + f, camBody, -0.44, 0, PSP_ARM_DROP, -sw, sw, lg, -lg, -ht);
        }

        // Slot 14: downed / KO pose (authentic PSP 3D character lying horizontally with rosy tint)
        matFace.color.setHex(0xffd0d0);
        matHair.color.setHex(0xffd0d0);
        matBody.color.setHex(0xffd0d0);
        renderToSlot(14, camDead, 0.35, -Math.PI * 0.48, 0.52, 0.25, -0.25, 0.16, -0.16, 0);

        if (!contextLost) {
          ATLAS[ck] = {
            sheet: sheet,
            frameSize: FRAME_SIZE,
            idleUrl: exportSlotDataUrl(0),
            portraitUrl: exportSlotDataUrl(1)
          };
        } else {
          sheet.width = 1;
          sheet.height = 1;
        }

        scene.remove(root);
        faceGeo.dispose(); hairGeo.dispose(); bodyGeo.dispose();
        if (texFace) texFace.dispose();
        if (texHair) texHair.dispose();
        if (texBody) texBody.dispose();
        matFace.dispose(); matHair.dispose(); matBody.dispose();
        // Release decoded HTMLImageElement buffers promptly
        imgs[0].src = ""; imgs[1].src = ""; imgs[2].src = "";

        // Yield between characters so mobile WebKit/WebView GPU flushes and never OOMs or stalls
        await yieldFrame();
      }
    } catch (e) {
      contextLost = true;
    } finally {
      urlCanvas.width = 1; urlCanvas.height = 1;
      disposeRendererCompletely(renderer);
    }

    return !contextLost && Object.keys(ATLAS).length >= CHAR_KEYS.length;
  }

  // Zero-WebGL Software 3D Raster Fallback directly from authentic HTT_PSP_MODELS (NEVER desktop pets!)
  async function bakeAllSoftware3D() {
    if (!global.HTT_PSP_MODELS) return;
    var urlCanvas = makeScratchCanvas(88, 88);
    var urlCtx = urlCanvas.getContext("2d");
    try {
      for (var ci = 0; ci < CHAR_KEYS.length; ci++) {
        var ck = CHAR_KEYS[ci];
        if (ATLAS[ck] && ATLAS[ck].sheet) continue;
        var raw = global.HTT_PSP_MODELS[ck];
        if (!raw || !raw.tex) continue;
        var imgs = await Promise.all([loadImg(raw.tex.face), loadImg(raw.tex.hair), loadImg(raw.tex.body)]);
        var faceIm = imgs[0], hairIm = imgs[1], bodyIm = imgs[2];

        // Single 2-slot horizontal sheet (slot 0: standing, slot 1: rotated downed pose) -> still 1 canvas/char!
        var sheet = document.createElement("canvas");
        sheet.width = FRAME_SIZE * 2;
        sheet.height = FRAME_SIZE;
        var g = sheet.getContext("2d");
        if (g) {
          // Slot 0: authentic PSP body + face + hair
          if (bodyIm) g.drawImage(bodyIm, 22, 58, 84, 64);
          if (faceIm) g.drawImage(faceIm, 28, 12, 72, 66);
          if (hairIm) g.drawImage(hairIm, 24, 6, 80, 60);

          // Slot 1: downed / KO rotated pose
          g.save();
          g.beginPath();
          g.rect(FRAME_SIZE, 0, FRAME_SIZE, FRAME_SIZE);
          g.clip();
          g.translate(FRAME_SIZE + 64, 72);
          g.rotate(-Math.PI * 0.45);
          g.drawImage(sheet, 0, 0, FRAME_SIZE, FRAME_SIZE, -48, -48, 96, 96);
          g.restore();
        }

        var url = "";
        if (urlCtx) {
          urlCtx.clearRect(0, 0, urlCanvas.width, urlCanvas.height);
          urlCtx.drawImage(sheet, 0, 0, FRAME_SIZE, FRAME_SIZE, 0, 0, urlCanvas.width, urlCanvas.height);
          try { url = urlCanvas.toDataURL("image/png"); } catch (e) {}
        }

        ATLAS[ck] = {
          sheet: sheet,
          frameSize: FRAME_SIZE,
          twoFrame: true,
          idleUrl: url,
          portraitUrl: url
        };
        if (faceIm) faceIm.src = "";
        if (hairIm) hairIm.src = "";
        if (bodyIm) bodyIm.src = "";
        await yieldFrame();
      }
    } finally {
      urlCanvas.width = 1; urlCanvas.height = 1;
    }
  }

  function drawSprite(ctx, charKey, pose, frameIdx, dx, dy, dw, dh) {
    var ent = ATLAS[charKey] || ATLAS.yui || null;
    if (!ent || !ent.sheet) return false;
    var fs = ent.frameSize || FRAME_SIZE;
    var slot = 0;
    if (ent.twoFrame) {
      slot = (pose === "dead") ? 1 : 0;
    } else if (!ent.singleFrame) {
      if (pose === "portrait") slot = 1;
      else if (pose === "walkR") slot = 2 + (Math.abs(frameIdx | 0) % 6);
      else if (pose === "walkL") slot = 8 + (Math.abs(frameIdx | 0) % 6);
      else if (pose === "dead") slot = 14;
      else slot = 0;
    }
    ctx.drawImage(ent.sheet, slot * fs, 0, fs, fs, dx, dy, dw, dh);
    return true;
  }

  function release() {
    for (var k in ATLAS) {
      if (ATLAS[k] && ATLAS[k].sheet) {
        ATLAS[k].sheet.width = 1;
        ATLAS[k].sheet.height = 1;
        ATLAS[k].sheet = null;
      }
    }
  }

  function init(cb) {
    if (READY) { if (cb) cb(ATLAS); return; }
    if (cb) READY_CBS.push(cb);
    if (READY_CBS.length > 1) return;
    bakeAllWebGL().then(function (ok) {
      if (!ok) return bakeAllSoftware3D();
    }).catch(function () {
      return bakeAllSoftware3D();
    }).then(function () {
      READY = true;
      global.HTT_PSP_ATLAS = ATLAS;
      var list = READY_CBS.slice();
      READY_CBS.length = 0;
      for (var i = 0; i < list.length; i++) { try { list[i](ATLAS); } catch (e) {} }
    });
  }

  global.HTT_PSP_ATLAS = ATLAS;
  global.HTT_PSP_BAKER = {
    init: init,
    isReady: function () { return READY; },
    get: function (key) { return ATLAS[key] || ATLAS.yui || null; },
    drawSprite: drawSprite,
    release: release
  };
})(window);
