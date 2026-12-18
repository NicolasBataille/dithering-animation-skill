// Rendu logiciel d'aperçu (sans WebGL) des dioramas de dither.js.
// Approximation volontairement simple : z-buffer, Lambert à facettes (hémisphère, ambiante,
// directionnelles, ponctuelles), ombre du soleil par carte de profondeur, brouillard,
// matériaux de base, instanciation, couleurs par sommet, textures au plus proche voisin.
// Il sert à regarder une scène quand aucun navigateur n'est disponible (bac à sable, CI) ;
// la référence reste la capture WebGL de scripts/capture.mjs.

const INV_PI = 1 / Math.PI;
const s2l = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const l2s = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Attributs interpolés par sommet (prémultipliés par 1/w) :
// 0-2 albédo, 3-5 éclairement indirect, 6-8 éclairement direct (ombrable), 9-11 position monde,
// 12 profondeur de vue, 13-14 uv.
const NA = 15;
const STRIDE = 4 + NA; // sx, sy, z, iw, attributs

function collectLights(THREE, scene) {
  const out = { ambient: [0, 0, 0], hemis: [], dirs: [], points: [] };
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  scene.traverseVisible((o) => {
    if (!o.isLight) return;
    const c = o.color, k = o.intensity;
    if (o.isAmbientLight) { out.ambient[0] += c.r * k; out.ambient[1] += c.g * k; out.ambient[2] += c.b * k; }
    else if (o.isHemisphereLight) {
      v.setFromMatrixPosition(o.matrixWorld).normalize();
      out.hemis.push({ dir: [v.x, v.y, v.z], sky: [c.r * k, c.g * k, c.b * k], ground: [o.groundColor.r * k, o.groundColor.g * k, o.groundColor.b * k] });
    } else if (o.isDirectionalLight) {
      v.setFromMatrixPosition(o.matrixWorld); w.setFromMatrixPosition(o.target.matrixWorld);
      v.sub(w).normalize();
      out.dirs.push({ dir: [v.x, v.y, v.z], color: [c.r * k, c.g * k, c.b * k], light: o });
    } else if (o.isPointLight || o.isSpotLight) {
      v.setFromMatrixPosition(o.matrixWorld);
      out.points.push({ pos: [v.x, v.y, v.z], color: [c.r * k, c.g * k, c.b * k], distance: o.distance, decay: o.decay });
    }
  });
  return out;
}

function materialOf(mesh, group) {
  const m = mesh.material;
  if (Array.isArray(m)) return group && m[group.materialIndex] ? m[group.materialIndex] : m[0];
  return m;
}

// Texture de données (sRGB, RGBA 8 bits) convertie en linéaire une fois pour toutes.
const texCache = new WeakMap();
function texSampler(THREE, t) {
  if (!t || !t.image || !t.image.data) return null;
  let s = texCache.get(t);
  if (s && s.version === t.version) return s;
  const { width, height, data } = t.image;
  const srgb = t.colorSpace === THREE.SRGBColorSpace;
  const lin = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    for (let c = 0; c < 3; c++) { const x = data[i * 4 + c] / 255; lin[i * 3 + c] = srgb ? s2l(x) : x; }
  }
  t.updateMatrix();
  s = { version: t.version, w: width, h: height, lin, m: t.matrix.elements.slice() };
  texCache.set(t, s);
  return s;
}

function sampleTex(s, u, v, out) {
  const m = s.m;
  const uu = m[0] * u + m[3] * v + m[6], vv = m[1] * u + m[4] * v + m[7];
  let x = Math.floor((uu - Math.floor(uu)) * s.w), y = Math.floor((vv - Math.floor(vv)) * s.h);
  if (x >= s.w) x = s.w - 1; if (y >= s.h) y = s.h - 1;
  const i = (y * s.w + x) * 3;
  out[0] = s.lin[i]; out[1] = s.lin[i + 1]; out[2] = s.lin[i + 2];
}

/** Carte d'ombre de la lumière directionnelle (profondeur NDC ramenée à [0, 1]). */
function buildShadowMap(THREE, dl, casters, size) {
  const sc = dl.light.shadow.camera;
  const cam = new THREE.OrthographicCamera(sc.left, sc.right, sc.top, sc.bottom, sc.near, sc.far);
  cam.position.setFromMatrixPosition(dl.light.matrixWorld);
  cam.lookAt(new THREE.Vector3().setFromMatrixPosition(dl.light.target.matrixWorld));
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const depth = new Float32Array(size * size).fill(Infinity);
  const e = vp.elements, M = new THREE.Matrix4(), IM = new THREE.Matrix4();
  for (const mesh of casters) {
    const g = mesh.geometry, pos = g.attributes.position;
    if (!pos) continue;
    const mat = materialOf(mesh);
    const cullFront = mat.side === THREE.FrontSide, cullBack = mat.side === THREE.BackSide;
    const n = mesh.isInstancedMesh ? mesh.count : 1;
    for (let inst = 0; inst < n; inst++) {
      if (mesh.isInstancedMesh) { mesh.getMatrixAt(inst, IM); M.multiplyMatrices(mesh.matrixWorld, IM); } else M.copy(mesh.matrixWorld);
      const flip = M.determinant() < 0;
      const me = new THREE.Matrix4().multiplyMatrices(vp, M).elements;
      const cnt = pos.count, P = new Float32Array(cnt * 3);
      for (let i = 0; i < cnt; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        P[i * 3] = (me[0] * x + me[4] * y + me[8] * z + me[12] + 1) * 0.5 * size;
        P[i * 3 + 1] = (1 - (me[1] * x + me[5] * y + me[9] * z + me[13] + 1) * 0.5) * size;
        P[i * 3 + 2] = (me[2] * x + me[6] * y + me[10] * z + me[14]) * 0.5 + 0.5;
      }
      const idx = g.index ? g.index.array : null;
      const tri = idx ? idx.length / 3 : cnt / 3;
      for (let t = 0; t < tri; t++) {
        const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
        const ax = P[a * 3], ay = P[a * 3 + 1], bx = P[b * 3], by = P[b * 3 + 1], cx = P[c * 3], cy = P[c * 3 + 1];
        let area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (area === 0) continue;
        // écran y vers le bas : aire < 0 = sens trigonométrique = face avant
        const front = flip ? area > 0 : area < 0;
        if ((front && cullFront) || (!front && cullBack)) continue;
        rasterDepth(depth, size, ax, ay, P[a * 3 + 2], bx, by, P[b * 3 + 2], cx, cy, P[c * 3 + 2], area);
      }
    }
  }
  return { vp: e.slice(), depth, size, bias: dl.light.shadow.bias || 0, normalBias: dl.light.shadow.normalBias || 0 };
}

function rasterDepth(buf, size, ax, ay, az, bx, by, bz, cx, cy, cz, area) {
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)));
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
  const inv = 1 / area;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * inv;
      const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * inv;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * az + w1 * bz + w2 * cz;
      const i = y * size + x;
      if (z < buf[i]) buf[i] = z;
    }
  }
}

function shadowAt(sm, wx, wy, wz, nx, ny, nz) {
  const e = sm.vp, b = sm.normalBias;
  const x = wx + nx * b, y = wy + ny * b, z = wz + nz * b;
  const u = (e[0] * x + e[4] * y + e[8] * z + e[12] + 1) * 0.5 * sm.size;
  const v = (1 - (e[1] * x + e[5] * y + e[9] * z + e[13] + 1) * 0.5) * sm.size;
  const d = (e[2] * x + e[6] * y + e[10] * z + e[14]) * 0.5 + 0.5 + sm.bias;
  if (u < 0 || v < 0 || u >= sm.size || v >= sm.size || d > 1) return 1;
  let lit = 0;
  const cx = Math.floor(u), cy = Math.floor(v);
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
    const X = Math.min(sm.size - 1, Math.max(0, cx + ox)), Y = Math.min(sm.size - 1, Math.max(0, cy + oy));
    if (d <= sm.depth[Y * sm.size + X] + 1e-4) lit++;
  }
  return lit / 9;
}

function irradiance(L, nx, ny, nz, px, py, pz, out, skipDir) {
  let r = L.ambient[0], g = L.ambient[1], b = L.ambient[2];
  for (const h of L.hemis) {
    const w = 0.5 * (nx * h.dir[0] + ny * h.dir[1] + nz * h.dir[2]) + 0.5;
    r += h.ground[0] + (h.sky[0] - h.ground[0]) * w;
    g += h.ground[1] + (h.sky[1] - h.ground[1]) * w;
    b += h.ground[2] + (h.sky[2] - h.ground[2]) * w;
  }
  for (const p of L.points) {
    let dx = p.pos[0] - px, dy = p.pos[1] - py, dz = p.pos[2] - pz;
    const dist = Math.hypot(dx, dy, dz) || 1e-6;
    dx /= dist; dy /= dist; dz /= dist;
    const nl = nx * dx + ny * dy + nz * dz;
    if (nl <= 0) continue;
    let f = 1 / Math.max(Math.pow(dist, p.decay), 0.01);
    if (p.distance > 0) { const q = clamp01(1 - Math.pow(dist / p.distance, 4)); f *= q * q; }
    r += p.color[0] * f * nl; g += p.color[1] * f * nl; b += p.color[2] * f * nl;
  }
  let dr = 0, dg = 0, db = 0;
  L.dirs.forEach((d, i) => {
    const nl = nx * d.dir[0] + ny * d.dir[1] + nz * d.dir[2];
    if (nl <= 0) return;
    if (i === skipDir) { dr += d.color[0] * nl; dg += d.color[1] * nl; db += d.color[2] * nl; }
    else { r += d.color[0] * nl; g += d.color[1] * nl; b += d.color[2] * nl; }
  });
  out[0] = r; out[1] = g; out[2] = b; out[3] = dr; out[4] = dg; out[5] = db;
}

/**
 * Rend la scène dans un tampon linéaire HDR (RVB flottant, ligne 0 en haut).
 * @param {any} THREE
 * @param {any} scene
 * @param {any} camera
 * @param {number} W
 * @param {number} H
 * @param {{ss?: number, shadowSize?: number}} [o] ss : suréchantillonnage (anticrénelage)
 * @returns {{w: number, h: number, rgb: Float32Array}}
 */
export function softRender(THREE, scene, camera, W, H, o = {}) {
  const ss = o.ss || 1, w = W * ss, h = H * ss;
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  const view = camera.matrixWorldInverse.elements;
  const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const color = new Float32Array(w * h * 3), zbuf = new Float32Array(w * h).fill(Infinity);
  const bg = scene.background && scene.background.isColor ? scene.background : null;
  if (bg) for (let i = 0; i < w * h; i++) { color[i * 3] = bg.r; color[i * 3 + 1] = bg.g; color[i * 3 + 2] = bg.b; }
  const L = collectLights(THREE, scene);
  const meshes = [];
  scene.traverseVisible((m) => { if (m.isMesh && m.geometry && m.geometry.attributes.position) meshes.push(m); });
  let shadowIdx = -1, sm = null;
  if (o.shadows !== false) {
    shadowIdx = L.dirs.findIndex((d) => d.light.castShadow);
    if (shadowIdx >= 0) sm = buildShadowMap(THREE, L.dirs[shadowIdx], meshes.filter((m) => m.castShadow && materialOf(m).visible !== false), o.shadowSize || 1024);
  }
  const fog = scene.fog || null;
  const items = meshes.map((m) => {
    const mat = materialOf(m);
    const transparent = !!mat.transparent;
    const c = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld);
    return { m, mat, transparent, order: m.renderOrder || 0, dist: c.distanceTo(camPos) };
  }).filter((it) => it.mat && it.mat.visible !== false);
  const opaque = items.filter((i) => !i.transparent).sort((a, b) => a.order - b.order || a.dist - b.dist);
  const trans = items.filter((i) => i.transparent).sort((a, b) => a.order - b.order || b.dist - a.dist);
  const camDir = new THREE.Vector3();
  camera.getWorldDirection(camDir);
  const ctx = { THREE, w, h, color, zbuf, vp, view, camPos, camDir, ortho: !!camera.isOrthographicCamera, L, sm, shadowIdx, fog };
  for (const it of opaque.concat(trans)) drawMesh(ctx, it.m, it.mat);
  if (ss === 1) return { w, h, rgb: color };
  const out = new Float32Array(W * H * 3), k = 1 / (ss * ss);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const i = ((y * ss + sy) * w + x * ss + sx) * 3;
      r += color[i]; g += color[i + 1]; b += color[i + 2];
    }
    const o2 = (y * W + x) * 3;
    out[o2] = r * k; out[o2 + 1] = g * k; out[o2 + 2] = b * k;
  }
  return { w: W, h: H, rgb: out };
}

function drawMesh(ctx, mesh, mat) {
  const { THREE } = ctx;
  const g = mesh.geometry, pos = g.attributes.position, nor = g.attributes.normal, uvA = g.attributes.uv, colA = g.attributes.color;
  const basic = !!mat.isMeshBasicMaterial;
  const lit = !basic && (mat.isMeshLambertMaterial || mat.isMeshStandardMaterial || mat.isMeshPhongMaterial || mat.isMeshPhysicalMaterial || mat.isMeshToonMaterial);
  const flat = !!mat.flatShading;
  const useVC = !!mat.vertexColors && !!colA;
  const tex = mat.map ? texSampler(THREE, mat.map) : null;
  const base = mat.color ? [mat.color.r, mat.color.g, mat.color.b] : [1, 1, 1];
  const em = lit && mat.emissive ? [mat.emissive.r * (mat.emissiveIntensity == null ? 1 : mat.emissiveIntensity), mat.emissive.g * (mat.emissiveIntensity == null ? 1 : mat.emissiveIntensity), mat.emissive.b * (mat.emissiveIntensity == null ? 1 : mat.emissiveIntensity)] : [0, 0, 0];
  const side = mat.side;
  const alpha = mat.transparent ? (mat.opacity == null ? 1 : mat.opacity) : 1;
  if (alpha <= 0.002) return;
  // Mélange additif (aurores, halos) : la couleur s'ajoute au fond, comme gl.blendFunc(SRC_ALPHA, ONE).
  const add = mat.transparent && mat.blending === THREE.AdditiveBlending;
  const fogOn = ctx.fog && mat.fog !== false;
  const recv = mesh.receiveShadow && ctx.sm;
  const n = mesh.isInstancedMesh ? mesh.count : 1;
  const IM = new THREE.Matrix4(), M = new THREE.Matrix4(), NM = new THREE.Matrix3(), ic = new THREE.Color();
  const cnt = pos.count;
  const W = new Float32Array(cnt * 3), C = new Float32Array(cnt * 4), N = new Float32Array(cnt * 3);
  const irr = new Float32Array(6);
  const idx = g.index ? g.index.array : null;
  const start = g.drawRange.start, end = Math.min(idx ? idx.length : cnt, start + (Number.isFinite(g.drawRange.count) ? g.drawRange.count : Infinity));
  const tri = [new Float64Array(STRIDE), new Float64Array(STRIDE), new Float64Array(STRIDE)];
  const clip = [new Float64Array(4 + NA), new Float64Array(4 + NA), new Float64Array(4 + NA)];
  for (let inst = 0; inst < n; inst++) {
    if (mesh.isInstancedMesh) { mesh.getMatrixAt(inst, IM); M.multiplyMatrices(mesh.matrixWorld, IM); } else M.copy(mesh.matrixWorld);
    let tint = [1, 1, 1];
    if (mesh.isInstancedMesh && mesh.instanceColor) { mesh.getColorAt(inst, ic); tint = [ic.r, ic.g, ic.b]; }
    const me = M.elements, vp = ctx.vp, ve = ctx.view;
    for (let i = 0; i < cnt; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const wx = me[0] * x + me[4] * y + me[8] * z + me[12], wy = me[1] * x + me[5] * y + me[9] * z + me[13], wz = me[2] * x + me[6] * y + me[10] * z + me[14];
      W[i * 3] = wx; W[i * 3 + 1] = wy; W[i * 3 + 2] = wz;
      C[i * 4] = vp[0] * wx + vp[4] * wy + vp[8] * wz + vp[12];
      C[i * 4 + 1] = vp[1] * wx + vp[5] * wy + vp[9] * wz + vp[13];
      C[i * 4 + 2] = vp[2] * wx + vp[6] * wy + vp[10] * wz + vp[14];
      C[i * 4 + 3] = vp[3] * wx + vp[7] * wy + vp[11] * wz + vp[15];
    }
    if (lit && !flat && nor) {
      NM.getNormalMatrix(M);
      const q = NM.elements;
      for (let i = 0; i < cnt; i++) {
        const x = nor.getX(i), y = nor.getY(i), z = nor.getZ(i);
        let a = q[0] * x + q[3] * y + q[6] * z, b = q[1] * x + q[4] * y + q[7] * z, c = q[2] * x + q[5] * y + q[8] * z;
        const l = Math.hypot(a, b, c) || 1;
        N[i * 3] = a / l; N[i * 3 + 1] = b / l; N[i * 3 + 2] = c / l;
      }
    }
    const flip = M.determinant() < 0;
    const groups = Array.isArray(mesh.material) && g.groups.length ? g.groups : null;
    for (let s = start; s + 2 < end; s += 3) {
      if (groups) {
        const gr = groups.find((q) => s >= q.start && s < q.start + q.count);
        if (!gr || materialOf(mesh, gr) !== mat) continue;
      }
      const vi = idx ? [idx[s], idx[s + 1], idx[s + 2]] : [s, s + 1, s + 2];
      // normale géométrique (monde)
      const a = vi[0] * 3, b = vi[1] * 3, c = vi[2] * 3;
      const e1x = W[b] - W[a], e1y = W[b + 1] - W[a + 1], e1z = W[b + 2] - W[a + 2];
      const e2x = W[c] - W[a], e2y = W[c + 1] - W[a + 1], e2z = W[c + 2] - W[a + 2];
      let fx = e1y * e2z - e1z * e2y, fy = e1z * e2x - e1x * e2z, fz = e1x * e2y - e1y * e2x;
      const fl = Math.hypot(fx, fy, fz);
      if (fl < 1e-12) continue;
      fx /= fl; fy /= fl; fz /= fl;
      if (flip) { fx = -fx; fy = -fy; fz = -fz; }
      const mx = (W[a] + W[b] + W[c]) / 3, my = (W[a + 1] + W[b + 1] + W[c + 1]) / 3, mz = (W[a + 2] + W[b + 2] + W[c + 2]) / 3;
      const facing = ctx.ortho
        ? -(fx * ctx.camDir.x + fy * ctx.camDir.y + fz * ctx.camDir.z) >= 0
        : fx * (ctx.camPos.x - mx) + fy * (ctx.camPos.y - my) + fz * (ctx.camPos.z - mz) >= 0;
      if (side === THREE.FrontSide && !facing) continue;
      if (side === THREE.BackSide && facing) continue;
      // facettes : normale tournée vers la caméra (comme dFdx/dFdy dans three)
      if (!facing) { fx = -fx; fy = -fy; fz = -fz; }
      if (lit && flat) irradiance(ctx.L, fx, fy, fz, mx, my, mz, irr, ctx.shadowIdx);
      for (let k = 0; k < 3; k++) {
        const v = vi[k], d = clip[k];
        d[0] = C[v * 4]; d[1] = C[v * 4 + 1]; d[2] = C[v * 4 + 2]; d[3] = C[v * 4 + 3];
        let r = base[0] * tint[0], gg = base[1] * tint[1], bb = base[2] * tint[2];
        if (useVC) { r *= colA.getX(v); gg *= colA.getY(v); bb *= colA.getZ(v); }
        d[4] = r; d[5] = gg; d[6] = bb;
        if (!lit) { d[7] = Math.PI; d[8] = Math.PI; d[9] = Math.PI; d[10] = 0; d[11] = 0; d[12] = 0; }
        else if (flat || !nor) {
          if (!flat) irradiance(ctx.L, fx, fy, fz, mx, my, mz, irr, ctx.shadowIdx);
          d[7] = irr[0]; d[8] = irr[1]; d[9] = irr[2]; d[10] = irr[3]; d[11] = irr[4]; d[12] = irr[5];
        } else {
          let nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2];
          if (side === THREE.DoubleSide && !facing) { nx = -nx; ny = -ny; nz = -nz; }
          irradiance(ctx.L, nx, ny, nz, W[v * 3], W[v * 3 + 1], W[v * 3 + 2], irr, ctx.shadowIdx);
          d[7] = irr[0]; d[8] = irr[1]; d[9] = irr[2]; d[10] = irr[3]; d[11] = irr[4]; d[12] = irr[5];
        }
        d[13] = W[v * 3]; d[14] = W[v * 3 + 1]; d[15] = W[v * 3 + 2];
        const ve2 = ctx.view;
        d[16] = -(ve2[2] * W[v * 3] + ve2[6] * W[v * 3 + 1] + ve2[10] * W[v * 3 + 2] + ve2[14]);
        d[17] = uvA ? uvA.getX(v) : 0; d[18] = uvA ? uvA.getY(v) : 0;
      }
      const shade = { em, tex, fogOn, recv, alpha, add, fn: [fx, fy, fz], depthWrite: mat.depthWrite !== false && !mat.transparent, depthTest: mat.depthTest !== false };
      clipAndRaster(ctx, clip, shade, tri);
    }
  }
}

// Découpe contre le plan proche (z + w >= 0) puis rastérise en éventail.
function clipAndRaster(ctx, v, shade, tri) {
  const d = [v[0][2] + v[0][3], v[1][2] + v[1][3], v[2][2] + v[2][3]];
  if (d[0] >= 0 && d[1] >= 0 && d[2] >= 0) { project(ctx, v[0], tri[0]); project(ctx, v[1], tri[1]); project(ctx, v[2], tri[2]); raster(ctx, tri[0], tri[1], tri[2], shade); return; }
  if (d[0] < 0 && d[1] < 0 && d[2] < 0) return;
  const poly = [];
  for (let i = 0; i < 3; i++) {
    const a = v[i], b = v[(i + 1) % 3], da = d[i], db = d[(i + 1) % 3];
    if (da >= 0) poly.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db), q = new Float64Array(a.length);
      for (let k = 0; k < a.length; k++) q[k] = a[k] + (b[k] - a[k]) * t;
      poly.push(q);
    }
  }
  const P = poly.map((p) => { const o = new Float64Array(STRIDE); project(ctx, p, o); return o; });
  for (let i = 1; i + 1 < P.length; i++) raster(ctx, P[0], P[i], P[i + 1], shade);
}

function project(ctx, c, o) {
  const iw = 1 / Math.max(c[3], 1e-6);
  o[0] = (c[0] * iw * 0.5 + 0.5) * ctx.w;
  o[1] = (1 - (c[1] * iw * 0.5 + 0.5)) * ctx.h;
  o[2] = c[2] * iw;
  o[3] = iw;
  for (let k = 0; k < NA; k++) o[4 + k] = c[4 + k] * iw;
}

const TMP = new Float64Array(3);
function raster(ctx, A, B, C, s) {
  const { w, h, color, zbuf } = ctx;
  const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
  if (Math.abs(area) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
  const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
  if (x1 < x0 || y1 < y0) return;
  const inv = 1 / area;
  const fog = s.fogOn ? ctx.fog : null;
  const fogC = fog ? [fog.color.r, fog.color.g, fog.color.b] : null;
  const exp2 = fog && fog.isFogExp2;
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5;
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) * inv;
      const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) * inv;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const z = w0 * A[2] + w1 * B[2] + w2 * C[2];
      if (z > 1) continue;
      const pi = y * w + x;
      if (s.depthTest && z >= zbuf[pi]) continue;
      const iw = w0 * A[3] + w1 * B[3] + w2 * C[3];
      const q = 1 / iw;
      const at = (k) => (w0 * A[4 + k] + w1 * B[4 + k] + w2 * C[4 + k]) * q;
      let ar = at(0), ag = at(1), ab = at(2);
      if (s.tex) { sampleTex(s.tex, at(13), at(14), TMP); ar *= TMP[0]; ag *= TMP[1]; ab *= TMP[2]; }
      let sh = 1;
      if (s.recv) sh = shadowAt(ctx.sm, at(9), at(10), at(11), s.fn[0], s.fn[1], s.fn[2]);
      let r = ar * (at(3) + at(6) * sh) * INV_PI + s.em[0];
      let g = ag * (at(4) + at(7) * sh) * INV_PI + s.em[1];
      let b = ab * (at(5) + at(8) * sh) * INV_PI + s.em[2];
      if (fog) {
        const dpt = at(12);
        const f = exp2 ? 1 - Math.exp(-fog.density * fog.density * dpt * dpt) : smooth(fog.near, fog.far, dpt);
        r += (fogC[0] - r) * f; g += (fogC[1] - g) * f; b += (fogC[2] - b) * f;
      }
      const o = pi * 3;
      if (s.add) {
        color[o] += r * s.alpha; color[o + 1] += g * s.alpha; color[o + 2] += b * s.alpha;
      } else if (s.alpha < 1) {
        color[o] += (r - color[o]) * s.alpha; color[o + 1] += (g - color[o + 1]) * s.alpha; color[o + 2] += (b - color[o + 2]) * s.alpha;
      } else { color[o] = r; color[o + 1] = g; color[o + 2] = b; }
      if (s.depthWrite) zbuf[pi] = z;
    }
  }
}
function smooth(a, b, x) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

/** Flou de bascule (tilt-shift) identique au shader : disque d'or à 28 points, bande nette. */
export function tiltShift(src, w, h, o = {}) {
  const focus = o.focus == null ? 0.5 : o.focus, band = o.band == null ? 0.14 : o.band, fall = o.falloff == null ? 0.24 : o.falloff, blur = o.blurSrc == null ? 4.5 : o.blurSrc;
  const out = new Float32Array(src.length);
  const sample = (x, y, acc) => {
    x = Math.min(w - 1, Math.max(0, x - 0.5)); y = Math.min(h - 1, Math.max(0, y - 0.5));
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const x2 = Math.min(w - 1, xi + 1), y2 = Math.min(h - 1, yi + 1);
    for (let c = 0; c < 3; c++) {
      const a = src[(yi * w + xi) * 3 + c], b = src[(yi * w + x2) * 3 + c], d = src[(y2 * w + xi) * 3 + c], e = src[(y2 * w + x2) * 3 + c];
      acc[c] += (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
    }
  };
  const acc = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    const dist = Math.abs((y + 0.5) / h - focus);
    const r = blur * smooth(band, band + fall, dist);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      if (r <= 0.35) { out[i] = src[i]; out[i + 1] = src[i + 1]; out[i + 2] = src[i + 2]; continue; }
      acc[0] = src[i]; acc[1] = src[i + 1]; acc[2] = src[i + 2];
      for (let k = 1; k <= 28; k++) {
        const rr = Math.sqrt(k / 28) * r, a = k * 2.3999632;
        sample(x + 0.5 + Math.cos(a) * rr, y + 0.5 + Math.sin(a) * rr, acc);
      }
      out[i] = acc[0] / 29; out[i + 1] = acc[1] / 29; out[i + 2] = acc[2] / 29;
    }
  }
  return out;
}

/** Étalonnage du shader (exposition, compression douce, contraste, saturation) -> sRGB [0, 1]. */
export function gradeToSrgb(lin, o = {}) {
  const ex = o.exposure == null ? 1 : o.exposure, con = o.contrast == null ? 1 : o.contrast, sat = o.saturation == null ? 1 : o.saturation;
  const soft = o.softClip !== false;
  const out = new Float32Array(lin.length);
  const sc = (x) => (x < 0.8 ? x : 0.8 + 0.2 * (1 - Math.exp(-(x - 0.8) / 0.2)));
  for (let i = 0; i < lin.length; i += 3) {
    let r = Math.max(0, lin[i]) * ex, g = Math.max(0, lin[i + 1]) * ex, b = Math.max(0, lin[i + 2]) * ex;
    if (!Number.isFinite(r + g + b)) { r = g = b = 0; }
    if (soft) { r = sc(r); g = sc(g); b = sc(b); }
    r = (l2s(clamp01(r)) - 0.5) * con + 0.5; g = (l2s(clamp01(g)) - 0.5) * con + 0.5; b = (l2s(clamp01(b)) - 0.5) * con + 0.5;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    out[i] = clamp01(l + (r - l) * sat); out[i + 1] = clamp01(l + (g - l) * sat); out[i + 2] = clamp01(l + (b - l) * sat);
  }
  return out;
}
