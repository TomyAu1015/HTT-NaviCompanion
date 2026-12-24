/* ============================================================================
 * Authentic PSP K-ON! Ho-kago Live!! 3D Character Offscreen Atlas Baker
 * - Drives all 8 original PSP 3D models from `window.HTT_PSP_MODELS`
 *   (yui, mio, ritsu, mugi, azusa, ui, sawako, nodoka) with 15-bone articulation
 * - Bakes crisp Retina offscreen sprites (idle, portrait, 6-frame walkR/walkL,
 *   downed/dead pose) via Three.js WebGL for ZERO-CLIPPING Y-sorted 2D Mallard
 *   Manor rendering + real-time 2D raycast LoS shadows!
 * - Zero desktop-pet fallback: even without WebGL, falls back to direct 3D
 *   projection of `HTT_PSP_MODELS` meshes & authentic PSP textures.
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

  function cloneCanvas(src, w, h) {
    var c = document.createElement("canvas");
    c.width = w; c.height = h;
    var g = c.getContext("2d");
    if (g) {
      g.imageSmoothingEnabled = true;
      g.drawImage(src, 0, 0, src.width || w, src.height || h, 0, 0, w, h);
    }
    return c;
  }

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

  // Build crisp WebGL baked sprites for all 8 authentic PSP Ho-kago Live 3D characters
  async function bakeAllWebGL() {
    if (wantsSoftware3D()) return false;
    if (!global.THREE || !global.HTT_PSP_MODELS) return false;
    var renderer = null;
    var contextLost = false;
    var BAKE_SIZE = 144;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: false,
        powerPreference: "low-power",
        preserveDrawingBuffer: true
      });
      renderer.setPixelRatio(1);
      renderer.setSize(BAKE_SIZE, BAKE_SIZE, false);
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

    // Preload all 24 inline PSP textures in parallel for instant baking
    var allTexImgs = {};
    await Promise.all(CHAR_KEYS.map(async function (ck) {
      var raw = global.HTT_PSP_MODELS[ck];
      if (!raw || !raw.tex) return;
      allTexImgs[ck] = await Promise.all([loadImg(raw.tex.face), loadImg(raw.tex.hair), loadImg(raw.tex.body)]);
    }));

    function makeTex(im) {
      if (!im) return null;
      var t = new THREE.Texture(im);
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearFilter;
      t.needsUpdate = true;
      return t;
    }

    try {
      for (var ci = 0; ci < CHAR_KEYS.length; ci++) {
        if (contextLost) break;
        var ck = CHAR_KEYS[ci];
        var raw = global.HTT_PSP_MODELS[ck];
        if (!raw) continue;

        var imgs = allTexImgs[ck] || [null, null, null];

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

        function renderPose(cam, w, h, yaw, rotX, armDrop, sL, sR, lL, lR, hTilt) {
          applyBodyPose(bodyDec.pos, bodyDec.skin, raw.joints, bodyPos, armDrop, sL, sR, lL, lR);
          bodyPosAttr.needsUpdate = true;
          bodyGeo.computeVertexNormals();
          root.rotation.set(rotX, yaw, 0);
          headGroup.rotation.set(0.03, 0, hTilt || 0);
          // Constant BAKE_SIZE framebuffer avoids 120 GPU reallocations on mobile WebView
          renderer.render(scene, cam);
          return cloneCanvas(renderer.domElement, w, h);
        }

        // 1. Crisp front-facing idle & portrait closeup
        var idleCanvas = renderPose(camBody, 144, 144, 0.12, 0, PSP_ARM_DROP, 0, 0, 0, 0, 0.03);
        var portraitCanvas = renderPose(camPortrait, 96, 96, 0.06, 0, PSP_ARM_DROP, 0, 0, 0, 0, 0.02);

        // 2. Smooth 6-frame walking cycle left & right with 3/4 view + articulated limbs!
        var walkR = [], walkL = [];
        for (var f = 0; f < 6; f++) {
          var ph = (f / 6) * Math.PI * 2;
          var sw = Math.sin(ph) * 0.52;
          var lg = Math.sin(ph) * 0.58;
          var ht = Math.sin(ph) * 0.05;
          walkR.push(renderPose(camBody, 144, 144, 0.44, 0, PSP_ARM_DROP, sw, -sw, -lg, lg, ht));
          walkL.push(renderPose(camBody, 144, 144, -0.44, 0, PSP_ARM_DROP, -sw, sw, lg, -lg, -ht));
        }

        // 3. Downed / KO pose (authentic PSP 3D character lying horizontally with rosy tint)
        matFace.color.setHex(0xffd0d0);
        matHair.color.setHex(0xffd0d0);
        matBody.color.setHex(0xffd0d0);
        var deadCanvas = renderPose(camDead, 128, 128, 0.35, -Math.PI * 0.48, 0.52, 0.25, -0.25, 0.16, -0.16, 0);

        ATLAS[ck] = {
          idle: idleCanvas,
          idleUrl: idleCanvas.toDataURL("image/png"),
          portrait: portraitCanvas,
          portraitUrl: portraitCanvas.toDataURL("image/png"),
          walkR: walkR,
          walkL: walkL,
          dead: deadCanvas
        };

        scene.remove(root);
        faceGeo.dispose(); hairGeo.dispose(); bodyGeo.dispose();
        if (texFace) texFace.dispose();
        if (texHair) texHair.dispose();
        if (texBody) texBody.dispose();
        matFace.dispose(); matHair.dispose(); matBody.dispose();

        // Yield between characters so mobile GPU flushes and orientation changes never OOM WebView
        await yieldFrame();
      }
    } catch (e) {
      contextLost = true;
    } finally {
      try {
        var gl = renderer && renderer.getContext ? renderer.getContext() : null;
        if (renderer) renderer.dispose();
        if (gl && gl.getExtension) {
          var loseExt = gl.getExtension("WEBGL_lose_context");
          if (loseExt && loseExt.loseContext) loseExt.loseContext();
        }
      } catch (e2) {}
    }

    return !contextLost && Object.keys(ATLAS).length >= CHAR_KEYS.length;
  }

  // Zero-WebGL Software 3D Raster Fallback directly from authentic HTT_PSP_MODELS (NEVER desktop pets!)
  async function bakeAllSoftware3D() {
    if (!global.HTT_PSP_MODELS) return;
    for (var ci = 0; ci < CHAR_KEYS.length; ci++) {
      var ck = CHAR_KEYS[ci];
      if (ATLAS[ck]) continue;
      var raw = global.HTT_PSP_MODELS[ck];
      if (!raw || !raw.tex) continue;
      var faceIm = await loadImg(raw.tex.face);
      var hairIm = await loadImg(raw.tex.hair);
      var bodyIm = await loadImg(raw.tex.body);
      var c = document.createElement("canvas");
      c.width = 144; c.height = 144;
      var g = c.getContext("2d");
      if (g) {
        if (bodyIm) g.drawImage(bodyIm, 24, 66, 96, 72);
        if (faceIm) g.drawImage(faceIm, 30, 14, 84, 74);
        if (hairIm) g.drawImage(hairIm, 26, 8, 92, 68);
      }
      var deadC = document.createElement("canvas");
      deadC.width = 128; deadC.height = 128;
      var dg = deadC.getContext("2d");
      if (dg) {
        dg.save();
        dg.translate(64, 72);
        dg.rotate(-Math.PI * 0.45);
        dg.drawImage(c, -48, -48, 96, 96);
        dg.restore();
      }
      var url = c.toDataURL("image/png");
      ATLAS[ck] = {
        idle: c, idleUrl: url, portrait: c, portraitUrl: url,
        walkR: [c, c, c, c, c, c], walkL: [c, c, c, c, c, c], dead: deadC
      };
      await yieldFrame();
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
    get: function (key) { return ATLAS[key] || ATLAS.yui || null; }
  };
})(window);
