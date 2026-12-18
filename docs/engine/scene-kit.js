/*!
 * scene-kit.js — briques procédurales pour les dioramas de dither.js (Three.js r180).
 * Terrain, eau animée, végétation, architecture, petites vies (marche, vol, nage), feu,
 * fumée, particules, nuages. Matériaux standard uniquement (aucun GLSL ici) ; toutes les
 * animations sont des fonctions de t qui bouclent sur la période. Licence MIT.
 */
(function (root) {
  'use strict';
  const D = root.Dither, THREE = root.THREE;
  if (!D) throw new Error('scene-kit.js : charge dither.js avant');
  if (!THREE) throw new Error('scene-kit.js : charge vendor/three.min.js avant');
  const kit = D.kit;
  const TAU = Math.PI * 2;
  const { clamp, lerp, smoothstep, fract, noise2, fbm2, rng, loopNoise, makeLoop } = D;

  /* ------------------------------------------------------ couleurs, matériaux */
  const col = (c) => {
    if (c && c.isColor) return c.clone();
    if (Array.isArray(c)) return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
    return new THREE.Color(c);
  };
  const matCache = new Map();
  /** Matériau Lambert (facettes par défaut), mis en cache par couleur et options. */
  function mat(color, o = {}) {
    const c = col(color == null ? '#ffffff' : color);
    const key = [c.getHexString(), o.flat !== false, !!o.vertexColors, o.emissive ? col(o.emissive).getHexString() : '', o.emissiveIntensity || 1, o.side || 0, o.opacity == null ? 1 : o.opacity, o.map ? o.map.uuid : ''].join('|');
    if (!o.unique && matCache.has(key)) return matCache.get(key);
    const m = new THREE.MeshLambertMaterial({
      color: c, flatShading: o.flat !== false, vertexColors: !!o.vertexColors, side: o.side || THREE.FrontSide,
      map: o.map || null, transparent: o.opacity != null && o.opacity < 1, opacity: o.opacity == null ? 1 : o.opacity,
      depthWrite: !(o.opacity != null && o.opacity < 1),
    });
    if (o.emissive) { m.emissive = col(o.emissive); m.emissiveIntensity = o.emissiveIntensity == null ? 1 : o.emissiveIntensity; }
    if (!o.unique) matCache.set(key, m);
    return m;
  }
  /** Matériau lumineux non éclairé ; k > 1 dépasse le blanc (rendu HDR) pour les flammes et lampes. */
  function glow(color, k = 1.6, o = {}) {
    const m = new THREE.MeshBasicMaterial({ color: col(color).multiplyScalar(k), transparent: o.opacity != null, opacity: o.opacity == null ? 1 : o.opacity, depthWrite: o.opacity == null, side: o.side || THREE.FrontSide, fog: o.fog !== false });
    return m;
  }

  /* --------------------------------------------------------- objets de base */
  function place(obj, o = {}) {
    if (o.pos) obj.position.set(o.pos[0], o.pos[1], o.pos[2]);
    else if (o.x != null || o.y != null || o.z != null) obj.position.set(o.x || 0, o.y || 0, o.z || 0);
    if (o.rx) obj.rotation.x = o.rx;
    if (o.ry) obj.rotation.y = o.ry;
    if (o.rz) obj.rotation.z = o.rz;
    if (o.s != null) { if (typeof o.s === 'number') obj.scale.setScalar(o.s); else obj.scale.set(o.s[0], o.s[1], o.s[2]); }
    return obj;
  }
  function mesh(geo, material, o = {}) {
    const m = new THREE.Mesh(geo, material);
    m.castShadow = o.cast !== false;
    m.receiveShadow = o.receive !== false;
    return place(m, o);
  }
  // Par défaut la base de l'objet est à y = 0 (on pose les choses au sol) ; o.center pour centrer.
  function box(w, h, d, color, o = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (!o.center) g.translate(0, h / 2, 0);
    return mesh(g, o.material || mat(color, o), o);
  }
  function cyl(rTop, rBot, h, color, o = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, o.seg || 8, 1, !!o.open);
    if (!o.center) g.translate(0, h / 2, 0);
    return mesh(g, o.material || mat(color, o), o);
  }
  function cone(r, h, color, o = {}) {
    const g = new THREE.ConeGeometry(r, h, o.seg || 8);
    if (!o.center) g.translate(0, h / 2, 0);
    return mesh(g, o.material || mat(color, o), o);
  }
  function blob(r, color, o = {}) {
    const g = new THREE.IcosahedronGeometry(r, o.detail == null ? 0 : o.detail);
    if (o.jitter) {
      const p = g.attributes.position, R = rng(o.seed || 3);
      const seen = new Map();
      for (let i = 0; i < p.count; i++) {
        const key = p.getX(i).toFixed(3) + ',' + p.getY(i).toFixed(3) + ',' + p.getZ(i).toFixed(3);
        let f = seen.get(key);
        if (f == null) { f = 1 + (R() - 0.5) * o.jitter; seen.set(key, f); }
        p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
      }
      g.computeVertexNormals();
    }
    if (o.squash) g.scale(1, o.squash, 1);
    return mesh(g, o.material || mat(color, o), o);
  }
  function sphere(r, color, o = {}) {
    return mesh(new THREE.SphereGeometry(r, o.seg || 10, o.rings || 8), o.material || mat(color, o), o);
  }
  // Prisme triangulaire (toits à deux pans, frontons) : largeur w, hauteur h, profondeur d.
  function prism(w, h, d, color, o = {}) {
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(0, h); shape.lineTo(-w / 2, 0);
    const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
    g.translate(0, 0, -d / 2);
    return mesh(g, o.material || mat(color, o), o);
  }
  function group(...children) { const g = new THREE.Group(); children.forEach((c) => c && g.add(c)); return g; }
  function shadows(obj, cast = true, receive = true) {
    obj.traverse((m) => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = receive; } });
    return obj;
  }

  /* ---------------------------------------------- textures procédurales (sRGB) */
  function dataTex(w, h, fill, o = {}) {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const c = fill(x, y);
      const i = (y * w + x) * 4;
      data[i] = c[0] * 255; data[i + 1] = c[1] * 255; data[i + 2] = c[2] * 255; data[i + 3] = 255;
    }
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.LinearFilter;
    if (o.repeat) t.repeat.set(o.repeat[0], o.repeat[1]);
    t.needsUpdate = true;
    return t;
  }
  const rgb = (c) => D.parseColor(c);
  const tex = {
    /** Bruit fractal entre 2 ou 3 couleurs (pierre, sable, herbe). */
    noise(o = {}) {
      const S = o.size || 64, cs = (o.colors || ['#777777', '#999999']).map(rgb), sc = o.scale || 6, seed = o.seed || 1;
      return dataTex(S, S, (x, y) => {
        const n = fbm2((x / S) * sc, (y / S) * sc, o.octaves || 3, seed);
        const t = clamp((n - 0.25) / 0.5);
        if (cs.length === 2) return [lerp(cs[0][0], cs[1][0], t), lerp(cs[0][1], cs[1][1], t), lerp(cs[0][2], cs[1][2], t)];
        const k = t < 0.5 ? 0 : 1, u = t < 0.5 ? t * 2 : (t - 0.5) * 2;
        return [lerp(cs[k][0], cs[k + 1][0], u), lerp(cs[k][1], cs[k + 1][1], u), lerp(cs[k][2], cs[k + 1][2], u)];
      }, o);
    },
    /** Briques ou pierres de taille. */
    bricks(o = {}) {
      const S = o.size || 64, bw = o.brick ? o.brick[0] : 16, bh = o.brick ? o.brick[1] : 8;
      const a = rgb(o.colors ? o.colors[0] : '#a0522d'), b = rgb(o.colors ? o.colors[1] : '#8b4513'), m = rgb(o.mortar || '#d8cfc0');
      return dataTex(S, S, (x, y) => {
        const row = Math.floor(y / bh), off = row % 2 ? bw / 2 : 0;
        const bx = Math.floor((x + off) / bw);
        if (y % bh === 0 || (x + off) % bw === 0) return m;
        const t = D.hash2(bx, row, o.seed || 2);
        return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
      }, o);
    },
    /** Planches de bois. */
    planks(o = {}) {
      const S = o.size || 64, pw = o.plank || 8;
      const a = rgb(o.colors ? o.colors[0] : '#8a6a44'), b = rgb(o.colors ? o.colors[1] : '#6b4a33');
      return dataTex(S, S, (x, y) => {
        const p = Math.floor(x / pw);
        if (x % pw === 0) return [a[0] * 0.6, a[1] * 0.6, a[2] * 0.6];
        const t = clamp(D.hash2(p, 7, o.seed || 4) * 0.6 + noise2(x * 0.2, y * 0.05 + p * 9) * 0.4);
        return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
      }, o);
    },
    /** Rayures (auvents, voiles). */
    stripes(o = {}) {
      const S = o.size || 32, n = o.count || 4, cs = (o.colors || ['#c0392b', '#f4efe1']).map(rgb);
      return dataTex(S, S, (x) => cs[Math.floor((x / S) * n * cs.length) % cs.length], o);
    },
  };

  /* ---------------------------------------------------------------- terrain */
  /**
   * Terrain par fonction de hauteur, couleurs par sommet.
   * @param {{size?:number[], seg?:number[], height:(x:number,z:number)=>number,
   *   color?:(x:number,y:number,z:number,slope:number)=>any, colors?:string[], flat?:boolean, x?:number, z?:number}} o
   * Sans `color` : herbe, terre et roche selon la pente (`colors` = [herbe, herbe sombre, terre, roche]).
   */
  function terrain(o) {
    const [W, Dz] = o.size || [80, 80];
    const [nx, nz] = o.seg || [100, 100];
    const g = new THREE.PlaneGeometry(W, Dz, nx, nz);
    g.rotateX(-Math.PI / 2);
    const ox = o.x || 0, oz = o.z || 0;
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + ox, z = p.getZ(i) + oz;
      p.setXYZ(i, x, o.height(x, z), z);
    }
    g.computeVertexNormals();
    const n = g.attributes.normal;
    const cols = new Float32Array(p.count * 3);
    const c = new THREE.Color();
    const pal = o.colors || ['#86ba6e', '#56955a', '#9c8263', '#76604c'];
    const colorAt = o.color || ((x, y, z, slope) => (slope > 0.45 ? pal[3] : slope > 0.28 ? pal[2] : noise2(x * 0.15, z * 0.15, 7) > 0.55 ? pal[1] : pal[0]));
    for (let i = 0; i < p.count; i++) {
      const v = colorAt(p.getX(i), p.getY(i), p.getZ(i), 1 - n.getY(i));
      c.copy(col(v));
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const m = mesh(g, mat('#ffffff', { vertexColors: true, flat: o.flat !== false }), { cast: o.cast !== false, receive: true });
    m.userData.heightAt = o.height;
    return m;
  }
  // Bosse douce (collines, îlots) : 1 au centre, 0 au-delà du rayon.
  function bump(x, z, cx, cz, r, sharp = 2) {
    const d = Math.hypot(x - cx, z - cz) / r;
    return d >= 1 ? 0 : Math.pow(0.5 + 0.5 * Math.cos(Math.PI * d), sharp * 0.5);
  }

  /* ------------------------------------------------------------- eau animée */
  /**
   * Plan d'eau à facettes, houle et écume animées sur le CPU (boucle parfaite).
   * depthAt(x,z) : profondeur (>0 dans l'eau) pour l'écume du rivage.
   */
  function water(o = {}) {
    const [W, Dz] = o.size || [120, 120];
    const [nx, nz] = o.seg || [110, 110];
    const level = o.level || 0;
    const g = new THREE.PlaneGeometry(W, Dz, nx, nz);
    g.rotateX(-Math.PI / 2);
    g.translate(o.x || 0, level, o.z || 0);
    const p = g.attributes.position, n = p.count;
    const base = new Float32Array(n * 2), depth = new Float32Array(n), grain = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = p.getX(i), z = p.getZ(i);
      base[i * 2] = x; base[i * 2 + 1] = z;
      depth[i] = o.depthAt ? o.depthAt(x, z) : 10;
      grain[i] = noise2(x * 0.7, z * 0.7, 11);
    }
    const cols = new Float32Array(n * 3);
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const deep = col(o.deep || '#1c2a4a'), mid = col(o.mid || '#234f7a'), shallow = col(o.shallow || '#4fb3c8'), foam = col(o.foam || '#f4efe1');
    // Embrun : teinte intermédiaire prise dans la palette (jamais un mélange gris bleu/crème).
    const spray = col(o.spray || '#a8e0e0');
    const crestGrain = o.crestGrain == null ? 0.8 : o.crestGrain;
    const waves = o.waves || [{ dir: [0.8, 0.6], amp: 0.12, len: 9, cycles: 4 }, { dir: [-0.5, 0.85], amp: 0.07, len: 4.5, cycles: 7 }];
    waves.forEach((w) => { const L = Math.hypot(w.dir[0], w.dir[1]) || 1; w.dx = w.dir[0] / L; w.dz = w.dir[1] / L; w.k = TAU / w.len; });
    const P = o.period || 12;
    const foamDepth = o.foamDepth == null ? 1.6 : o.foamDepth;
    const swashCycles = o.swashCycles || 3, crest = o.crest == null ? 0.82 : o.crest;
    const tmp = new THREE.Color();
    const material = mat('#ffffff', { vertexColors: true, flat: true });
    const m = mesh(g, material, { cast: false, receive: true });
    function update(t) {
      for (let i = 0; i < n; i++) {
        const x = base[i * 2], z = base[i * 2 + 1];
        let y = level, hsum = 0;
        for (let j = 0; j < waves.length; j++) {
          const w = waves[j];
          const s = Math.sin(TAU * w.cycles * t / P - w.k * (w.dx * x + w.dz * z));
          y += w.amp * s;
          hsum += s;
        }
        const d = depth[i];
        const damp = clamp(d / 1.2);
        p.setY(i, level + (y - level) * damp);
        if (d > 6) tmp.copy(deep); else if (d > 2.5) tmp.copy(mid).lerp(deep, (d - 2.5) / 3.5); else tmp.copy(shallow).lerp(mid, clamp(d / 2.5));
        let f = 0;
        if (d < foamDepth) {
          const sw = 0.5 + 0.5 * Math.sin(TAU * swashCycles * t / P - d * 3.2);
          f = (1 - d / foamDepth) * (0.55 + 0.6 * sw) + (grain[i] - 0.5) * 0.5;
        }
        if (hsum / waves.length > crest && grain[i] > crestGrain) f = Math.max(f, 0.42);
        if (f > 0.55) tmp.copy(foam);
        else if (f > 0.34) tmp.copy(spray);
        cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
      }
      p.needsUpdate = true;
      g.attributes.color.needsUpdate = true;
    }
    update(0);
    return { mesh: m, update, heightAt: (x, z, t) => level + waves.reduce((s, w) => s + w.amp * Math.sin(TAU * w.cycles * t / P - w.k * (w.dx * x + w.dz * z)), 0) };
  }

  /* -------------------------------------------------------------- végétation */
  const tree = {
    olive(o = {}) {
      const R = rng(o.seed || 1), h = o.h || 2.6, g = new THREE.Group();
      const bark = o.trunk || '#6b4a33', leaves = o.colors || ['#9bb05a', '#5c7a3a'];
      const t1 = cyl(0.16, 0.24, h * 0.55, bark, { seg: 6 });
      t1.rotation.z = (R() - 0.5) * 0.4;
      g.add(t1);
      const t2 = cyl(0.1, 0.15, h * 0.45, bark, { seg: 5, y: h * 0.45 });
      t2.rotation.z = (R() - 0.5) * 0.9;
      g.add(t2);
      const n = o.blobs || 6;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU + R() * 0.8, rr = 0.55 + R() * 0.6;
        const b = blob(0.65 + R() * 0.45, leaves[i % leaves.length], { jitter: 0.35, seed: i + 3, squash: 0.75, x: Math.cos(a) * rr, y: h * (0.72 + R() * 0.3), z: Math.sin(a) * rr });
        g.add(b);
      }
      return place(g, o);
    },
    cypress(o = {}) {
      const h = o.h || 6, r = o.r || 0.7, g = new THREE.Group();
      g.add(cyl(0.12, 0.16, 0.6, o.trunk || '#3b2a22', { seg: 5 }));
      const body = blob(1, o.color || '#2e4a2b', { detail: 1, jitter: 0.12, seed: o.seed || 5 });
      body.scale.set(r, h * 0.45, r);
      body.position.y = 0.4 + h * 0.45;
      g.add(body);
      g.add(cone(r * 0.55, h * 0.25, o.color2 || o.color || '#2e4a2b', { y: h * 0.78, seg: 6 }));
      return place(g, o);
    },
    pine(o = {}) {
      const h = o.h || 5, g = new THREE.Group(), tiers = o.tiers || 4, c = o.colors || ['#24543a', '#357046'];
      g.add(cyl(0.12, 0.18, h * 0.3, o.trunk || '#5a3b2e', { seg: 5 }));
      for (let i = 0; i < tiers; i++) {
        const f = i / tiers, r = (o.r || 1.4) * (1 - f * 0.65);
        g.add(cone(r, h * 0.38, c[i % c.length], { y: h * 0.2 + f * h * 0.6, seg: 7 }));
      }
      if (o.snow) g.add(cone((o.r || 1.4) * 0.35, h * 0.18, o.snow, { y: h * 0.86, seg: 7 }));
      return place(g, o);
    },
    round(o = {}) {
      const R = rng(o.seed || 2), h = o.h || 3, g = new THREE.Group(), c = o.colors || ['#5f8a4a', '#97bd6a'];
      g.add(cyl(0.14, 0.22, h * 0.6, o.trunk || '#5b4636', { seg: 6 }));
      const n = o.blobs || 4;
      for (let i = 0; i < n; i++) {
        const a = R() * TAU, rr = i === 0 ? 0 : 0.5 + R() * 0.4;
        g.add(blob((o.r || 1.1) * (0.75 + R() * 0.4), c[i % c.length], { jitter: 0.3, seed: i + 7, x: Math.cos(a) * rr, y: h * (0.75 + R() * 0.25), z: Math.sin(a) * rr }));
      }
      return place(g, o);
    },
    palm(o = {}) {
      const R = rng(o.seed || 4), h = o.h || 5, g = new THREE.Group();
      const lean = (o.lean == null ? 0.25 : o.lean), segs = 6;
      let x = 0, y = 0;
      for (let i = 0; i < segs; i++) {
        const f = i / segs, sh = h / segs;
        const s = cyl(0.13 - f * 0.04, 0.16 - f * 0.04, sh * 1.05, o.trunk || '#8f6f52', { seg: 6, x, y });
        s.rotation.z = -lean * f;
        g.add(s);
        x += Math.sin(lean * f) * sh; y += Math.cos(lean * f) * sh;
      }
      const crown = new THREE.Group();
      crown.position.set(x, y, 0);
      const leaves = o.leaves || 7, c = o.colors || ['#2f7a4a', '#5fb85e'];
      for (let i = 0; i < leaves; i++) {
        const leaf = box(0.35, 0.06, 2.4, c[i % c.length], { center: true });
        leaf.geometry.translate(0, 0, 1.1);
        leaf.rotation.y = (i / leaves) * TAU + R() * 0.3;
        leaf.rotation.x = 0.35 + R() * 0.25;
        crown.add(leaf);
      }
      g.add(crown);
      g.userData.crown = crown;
      return place(g, o);
    },
    dead(o = {}) {
      const R = rng(o.seed || 6), h = o.h || 3, g = new THREE.Group(), c = o.color || '#3b2a22';
      g.add(cyl(0.1, 0.18, h, c, { seg: 5 }));
      for (let i = 0; i < 4; i++) {
        const br = cyl(0.03, 0.07, h * 0.45, c, { seg: 4, y: h * (0.45 + i * 0.12) });
        br.rotation.z = (i % 2 ? 1 : -1) * (0.6 + R() * 0.4);
        br.rotation.y = R() * TAU;
        g.add(br);
      }
      return place(g, o);
    },
  };
  function bush(o = {}) {
    const R = rng(o.seed || 9), g = new THREE.Group(), c = o.colors || ['#5c7a3a', '#9bb05a'];
    const n = o.blobs || 3;
    for (let i = 0; i < n; i++) g.add(blob((o.r || 0.5) * (0.7 + R() * 0.5), c[i % c.length], { jitter: 0.3, seed: i + 11, squash: 0.8, x: (R() - 0.5) * (o.r || 0.5) * 1.6, y: (o.r || 0.5) * 0.5, z: (R() - 0.5) * (o.r || 0.5) * 1.6 }));
    return place(g, o);
  }
  // Petites touffes / fleurs instanciées sur une zone (positions filtrées par `where`).
  function tufts(o = {}) {
    const R = rng(o.seed || 13), count = o.count || 400;
    const geo = o.geometry || new THREE.ConeGeometry(o.r || 0.12, o.h || 0.35, 4);
    if (!o.geometry) geo.translate(0, (o.h || 0.35) / 2, 0);
    const im = new THREE.InstancedMesh(geo, mat('#ffffff', { flat: true }), count);
    im.castShadow = false; im.receiveShadow = true;
    const dummy = new THREE.Object3D(), c = new THREE.Color();
    const colors = (o.colors || ['#5c7a3a', '#9bb05a']).map(col);
    let placed = 0;
    for (let tries = 0; placed < count && tries < count * 20; tries++) {
      const x = (o.x || 0) + (R() - 0.5) * (o.area ? o.area[0] : 40), z = (o.z || 0) + (R() - 0.5) * (o.area ? o.area[1] : 40);
      if (o.where && !o.where(x, z)) continue;
      const y = o.heightAt ? o.heightAt(x, z) : 0;
      dummy.position.set(x, y, z);
      dummy.rotation.set((R() - 0.5) * 0.3, R() * TAU, (R() - 0.5) * 0.3);
      dummy.scale.setScalar(0.6 + R() * 0.8);
      dummy.updateMatrix();
      im.setMatrixAt(placed, dummy.matrix);
      im.setColorAt(placed, c.copy(colors[Math.floor(R() * colors.length)]));
      placed++;
    }
    im.count = placed;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return im;
  }
  // Balancement au vent, bouclé : amplitude en radians, cycles entiers par période.
  function sway(obj, t, L, amp = 0.03, cycles = 2, seed = 0) {
    obj.rotation.z = amp * L.sin(t, cycles, seed * 0.137);
    obj.rotation.x = amp * 0.6 * L.sin(t, cycles + 1, seed * 0.311 + 0.25);
  }

  /* ------------------------------------------------------------ architecture */
  function column(o = {}) {
    const h = o.h || 4, r = o.r || 0.32, c = o.color || '#f4efe1', g = new THREE.Group();
    g.add(box(r * 2.6, 0.18, r * 2.6, c));
    g.add(cyl(r * 0.85, r, h - 0.4, c, { seg: o.seg || 10, y: 0.18 }));
    g.add(box(r * 2.7, 0.22, r * 2.7, c, { y: h - 0.22 }));
    return place(g, o);
  }
  /** Temple à colonnade (stylobate, colonnes, entablement, frontons, toit). */
  function temple(o = {}) {
    const w = o.w || 10, d = o.d || 6.5, nx = o.colsX || 6, nz = o.colsZ || 4, ch = o.colH || 4;
    const marble = o.marble || '#f4efe1', shade = o.marble2 || '#d9c6a0', trim = o.trim || '#c0392b', gold = o.gold || '#e8b04a', roof = o.roof || '#a8875a';
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) g.add(box(w + 2.4 - i * 0.8, 0.35, d + 2.4 - i * 0.8, i % 2 ? shade : marble, { y: i * 0.35 }));
    const base = 1.05;
    g.add(box(w * 0.55, ch * 0.9, d * 0.62, shade, { y: base }));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      if (i > 0 && i < nx - 1 && j > 0 && j < nz - 1) continue;
      const x = -w / 2 + (w * i) / (nx - 1), z = -d / 2 + (d * j) / (nz - 1);
      g.add(column({ h: ch, r: o.colR || 0.32, color: marble, x, y: base, z }));
    }
    const top = base + ch;
    g.add(box(w + 0.9, 0.45, d + 0.9, marble, { y: top }));
    g.add(box(w + 0.9, 0.3, d + 0.9, trim, { y: top + 0.45 }));
    g.add(box(w + 1.2, 0.16, d + 1.2, gold, { y: top + 0.75 }));
    const pd = prism(w + 1.2, 1.5, d + 1.2, marble, { y: top + 0.91 });
    g.add(pd);
    // pans du toit
    const slope = Math.atan2(1.5, (w + 1.2) / 2), len = Math.hypot(1.5, (w + 1.2) / 2) + 0.25;
    for (const s of [-1, 1]) {
      const p = box(len, 0.16, d + 1.6, roof, { center: true });
      p.position.set((s * (w + 1.2)) / 4, top + 0.91 + 0.8, 0);
      p.rotation.z = -s * slope;
      g.add(p);
    }
    // acrotère doré au faîte
    g.add(sphere(0.22, gold, { y: top + 2.55, z: d / 2 + 0.6 }));
    g.add(sphere(0.22, gold, { y: top + 2.55, z: -d / 2 - 0.6 }));
    g.userData.height = top + 2.6;
    return place(g, o);
  }
  /** Maison simple : murs, toit (deux pans, croupe, plat, dôme), porte, fenêtres, cheminée. */
  function house(o = {}) {
    const w = o.w || 3, d = o.d || 3, h = o.h || 2.4, g = new THREE.Group();
    const wall = o.wall || '#f4efe1', roofC = o.roofColor || '#c0392b', dark = o.dark || '#1c2a4a';
    g.add(box(w, h, d, wall, { map: o.wallMap }));
    const roofType = o.roof || 'gable', rh = o.roofH || Math.min(w, d) * 0.45;
    if (roofType === 'gable') {
      const r = prism(w + 0.3, rh, d + 0.3, roofC, { y: h });
      g.add(r);
    } else if (roofType === 'hip') {
      const r = cone(Math.max(w, d) * 0.78, rh, roofC, { y: h, seg: 4 });
      r.rotation.y = Math.PI / 4;
      r.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
      g.add(r);
    } else if (roofType === 'dome') {
      const r = sphere(Math.min(w, d) * 0.45, roofC, { y: h, seg: 12, rings: 8 });
      r.scale.y = 0.8;
      g.add(r);
    } else {
      g.add(box(w + 0.2, 0.15, d + 0.2, roofC, { y: h }));
    }
    if (o.door !== false) g.add(box(0.6, 1.1, 0.06, o.doorColor || dark, { z: d / 2 + 0.02, x: o.doorX || 0, cast: false }));
    const nwin = o.windows == null ? 2 : o.windows;
    const winMat = o.lit ? glow(o.lit, o.litK || 1.4) : mat(o.windowColor || dark);
    for (let i = 0; i < nwin; i++) {
      const x = -w / 2 + (w * (i + 0.5)) / nwin;
      if (Math.abs(x - (o.doorX || 0)) < 0.5 && o.door !== false) continue;
      const win = box(0.45, 0.5, 0.06, null, { material: winMat, x, y: h * 0.55, z: d / 2 + 0.02, cast: false });
      g.add(win);
    }
    if (o.sideWindows) for (const s of [-1, 1]) g.add(box(0.06, 0.5, 0.45, null, { material: winMat, x: s * (w / 2 + 0.02), y: h * 0.55, cast: false }));
    if (o.chimney) g.add(box(0.4, rh + 0.6, 0.4, o.chimneyColor || wall, { x: w * 0.25, y: h + rh * 0.2, z: -d * 0.15 }));
    g.userData.top = h + rh;
    g.userData.chimneyTop = new THREE.Vector3(w * 0.25, h + rh * 0.2 + rh + 0.6, -d * 0.15);
    return place(g, o);
  }
  function bollard(o = {}) {
    const g = new THREE.Group();
    g.add(cyl(0.13, 0.16, o.h || 0.7, o.color || '#c0392b', { seg: 8 }));
    g.add(sphere(0.15, o.cap || '#e8b04a', { y: (o.h || 0.7) + 0.08, seg: 8, rings: 6 }));
    return place(g, o);
  }
  function lantern(o = {}) {
    const g = new THREE.Group(), h = o.h || 1.6;
    g.add(cyl(0.05, 0.05, h, o.pole || '#3b2a22', { seg: 5 }));
    const lamp = box(0.32, 0.42, 0.32, null, { material: glow(o.light || '#ffd98a', o.k || 1.8), y: h, center: false, cast: false });
    g.add(lamp);
    g.add(cone(0.3, 0.2, o.cap || '#3b2a22', { y: h + 0.42, seg: 4 }));
    return place(g, o);
  }
  /** Marches le long d'un chemin, posées sur heightAt ; renvoie un groupe statique. */
  function steps(pathObj, o = {}) {
    const g = new THREE.Group(), n = o.count || 30, w = o.width || 2.6, depth = o.depth || 1.0;
    const cs = o.colors || ['#f4efe1', '#d9c6a0'];
    for (let i = 0; i < n; i++) {
      const u = (o.from || 0) + ((o.to == null ? 1 : o.to) - (o.from || 0)) * (i / (n - 1));
      const a = pathObj.at(u);
      const y = o.heightAt ? o.heightAt(a.p.x, a.p.z) : a.p.y;
      // profondeur le long du chemin (axe x local), largeur en travers (axe z local)
      const s = box(depth, Math.max(0.2, y + 0.25 - (o.floor || 0)), w, cs[i % cs.length], { x: a.p.x, y: o.floor || 0, z: a.p.z });
      s.rotation.y = a.yaw;
      g.add(s);
    }
    return g;
  }
  function fence(pathObj, o = {}) {
    const g = new THREE.Group(), n = o.count || 20, c = o.color || '#6b4a33';
    for (let i = 0; i < n; i++) {
      const a = pathObj.at(i / (n - 1));
      const y = o.heightAt ? o.heightAt(a.p.x, a.p.z) : a.p.y;
      g.add(box(0.12, o.h || 0.8, 0.12, c, { x: a.p.x, y, z: a.p.z }));
      if (i < n - 1) {
        const b = pathObj.at((i + 1) / (n - 1));
        const yb = o.heightAt ? o.heightAt(b.p.x, b.p.z) : b.p.y;
        const len = Math.hypot(b.p.x - a.p.x, b.p.z - a.p.z);
        const rail = box(len, 0.08, 0.06, c, { center: true });
        rail.position.set((a.p.x + b.p.x) / 2, (y + yb) / 2 + (o.h || 0.8) * 0.7, (a.p.z + b.p.z) / 2);
        rail.rotation.y = -Math.atan2(b.p.z - a.p.z, b.p.x - a.p.x);
        g.add(rail);
      }
    }
    return g;
  }
  /** Bateau : coque effilée, mât, voile (latine ou carrée). */
  function boat(o = {}) {
    const len = o.len || 4, wid = o.width || 1.3, g = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(-len / 2, 0.15); shape.quadraticCurveTo(-len / 2 + 0.3, -0.25, 0, -0.35);
    shape.quadraticCurveTo(len / 2 - 0.2, -0.3, len / 2 + 0.25, 0.35); shape.lineTo(-len / 2, 0.35); shape.lineTo(-len / 2, 0.15);
    const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: wid, bevelEnabled: false });
    hullGeo.translate(0, 0.35, -wid / 2);
    g.add(mesh(hullGeo, mat(o.hull || '#6b4a33')));
    g.add(box(len * 0.9, 0.06, wid * 0.9, o.deck || '#a8875a', { y: 0.68, x: -0.1 }));
    g.add(box(len * 0.92, 0.12, 0.06, o.stripe || '#f4efe1', { y: 0.45, z: wid / 2 + 0.01 }));
    if (o.sail !== false) {
      const mh = o.mast || len * 0.9;
      g.add(cyl(0.05, 0.06, mh, o.mastColor || '#3b2a22', { seg: 5, y: 0.7 }));
      const sail = new THREE.Shape();
      if (o.square) { sail.moveTo(-0.9, 0); sail.lineTo(0.9, 0); sail.lineTo(0.8, mh * 0.7); sail.lineTo(-0.8, mh * 0.7); sail.lineTo(-0.9, 0); }
      else { sail.moveTo(0, 0); sail.lineTo(-len * 0.45, 0.1); sail.lineTo(0, mh * 0.85); sail.lineTo(0, 0); }
      const sg = new THREE.ShapeGeometry(sail);
      const s = mesh(sg, mat(o.sailColor || '#f4efe1', { side: THREE.DoubleSide }), { y: 0.95 });
      // Voile bordée en biais (trim, radians) : elle reste lisible quel que soit le cap.
      s.rotation.y = o.square ? Math.PI / 2 : (o.trim == null ? 0.45 : o.trim);
      g.add(s);
      g.userData.sail = s;
    }
    return place(g, o);
  }

  /* ---------------------------------------------------------- petites vies */
  /** Silhouette humaine articulée ; pose(phase, amount) pour la marche. */
  function figure(o = {}) {
    const h = o.h || 1.6, g = new THREE.Group(), body = o.body || '#c0392b', skin = o.skin || '#e0b088', legs = o.legs || '#3b2a22';
    const hip = h * 0.48;
    // regarde vers +x, comme tout ce que `follow` déplace
    const torso = box(h * 0.17, h * 0.32, h * 0.28, body, { y: hip });
    g.add(torso);
    if (o.robe) g.add(cone(h * 0.24, hip + 0.02, body, { seg: 6 }));
    const head = sphere(h * 0.1, skin, { y: hip + h * 0.32 + h * 0.1, seg: 8, rings: 6 });
    g.add(head);
    if (o.hair) g.add(sphere(h * 0.105, o.hair, { y: hip + h * 0.32 + h * 0.13, seg: 8, rings: 6, s: [1, 0.7, 1] }));
    if (o.hat) g.add(cone(h * 0.2, h * 0.12, o.hat, { y: hip + h * 0.32 + h * 0.17, seg: 8 }));
    const limb = (w, len, c, z, y) => {
      const pivot = new THREE.Group();
      pivot.position.set(0, y, z);
      const m = box(w, len, w, c, { center: true });
      m.position.y = -len / 2;
      pivot.add(m);
      g.add(pivot);
      return pivot;
    };
    const lL = limb(h * 0.1, hip, legs, -h * 0.07, hip), lR = limb(h * 0.1, hip, legs, h * 0.07, hip);
    const aL = limb(h * 0.07, h * 0.3, o.arms || body, -h * 0.18, hip + h * 0.3), aR = limb(h * 0.07, h * 0.3, o.arms || body, h * 0.18, hip + h * 0.3);
    if (o.robe) { lL.visible = false; lR.visible = false; }
    if (o.carry) { const c = box(h * 0.2, h * 0.16, h * 0.2, o.carry, { y: hip + h * 0.48 }); g.add(c); }
    const pose = (phase, amount = 1) => {
      const s = Math.sin(phase * TAU) * 0.6 * amount;
      lL.rotation.z = s; lR.rotation.z = -s;
      aL.rotation.z = -s * 0.8; aR.rotation.z = s * 0.8;
      torso.position.y = hip + Math.abs(Math.cos(phase * TAU)) * 0.04 * amount;
    };
    pose(0, 0);
    return { group: place(g, o), pose, parts: { torso, head, lL, lR, aL, aR } };
  }
  /** Quadrupède (chèvre, chien, cheval, cerf, renard) ; pose(phase) anime les pattes. */
  function quadruped(o = {}) {
    const s = o.size || 1, g = new THREE.Group(), c = o.color || '#f4efe1', c2 = o.color2 || c, legC = o.legs || c2;
    const bodyL = (o.long || 1.1) * s, bodyH = 0.45 * s, legH = (o.legH || 0.55) * s;
    const torso = box(bodyL, bodyH, 0.42 * s, c, { y: legH });
    g.add(torso);
    const neck = new THREE.Group();
    neck.position.set(bodyL * 0.45, legH + bodyH * 0.8, 0);
    const head = box(0.38 * s, 0.3 * s, 0.26 * s, c2, { center: true, x: 0.22 * s, y: 0.12 * s });
    neck.add(head);
    if (o.horns) { const h1 = cone(0.05 * s, 0.3 * s, o.horns, { x: 0.12 * s, y: 0.28 * s, z: 0.07 * s, seg: 4 }); h1.rotation.z = 0.5; neck.add(h1); const h2 = h1.clone(); h2.position.z = -0.07 * s; neck.add(h2); }
    if (o.ears) { const e = box(0.08 * s, 0.16 * s, 0.05 * s, o.ears, { x: 0.12 * s, y: 0.3 * s, z: 0.1 * s }); neck.add(e); const e2 = e.clone(); e2.position.z = -0.1 * s; neck.add(e2); }
    if (o.beard) neck.add(box(0.06 * s, 0.14 * s, 0.06 * s, o.beard, { x: 0.34 * s, y: -0.12 * s }));
    g.add(neck);
    const tail = box(0.08 * s, 0.22 * s, 0.08 * s, o.tail || c2, { center: true, x: -bodyL * 0.52, y: legH + bodyH * 0.9 });
    tail.rotation.z = 0.6;
    g.add(tail);
    const legs = [];
    for (const [lx, lz, ph] of [[0.38, 0.14, 0], [0.38, -0.14, 0.5], [-0.38, 0.14, 0.5], [-0.38, -0.14, 0]]) {
      const pivot = new THREE.Group();
      pivot.position.set(lx * bodyL, legH, lz * s);
      const m = box(0.1 * s, legH, 0.1 * s, legC, { center: true });
      m.position.y = -legH / 2;
      pivot.add(m);
      pivot.userData.ph = ph;
      g.add(pivot);
      legs.push(pivot);
    }
    const pose = (phase, amount = 1) => {
      legs.forEach((l) => { l.rotation.z = Math.sin((phase + l.userData.ph) * TAU) * 0.5 * amount; });
      torso.position.y = legH + Math.abs(Math.sin(phase * TAU * 2)) * 0.03 * s * amount;
      neck.rotation.z = Math.sin(phase * TAU * 2) * 0.05 * amount;
      tail.rotation.z = 0.6 + Math.sin(phase * TAU * 3) * 0.3;
    };
    const graze = (k) => { neck.rotation.z = -0.9 * k; };
    pose(0, 0);
    return { group: place(g, o), pose, graze, parts: { torso, neck, legs, tail } };
  }
  /** Oiseau en V ; flap(phase) bat des ailes. */
  function bird(o = {}) {
    const s = o.size || 1, g = new THREE.Group(), c = o.color || '#f4efe1';
    g.add(box(0.5 * s, 0.12 * s, 0.14 * s, c, { center: true, cast: o.cast === true }));
    const wing = (side) => {
      const p = new THREE.Group();
      const w = box(0.28 * s, 0.03 * s, 0.7 * s, o.wing || c, { center: true, cast: o.cast === true });
      w.position.z = side * 0.35 * s;
      p.add(w);
      g.add(p);
      return p;
    };
    const wl = wing(1), wr = wing(-1);
    const flap = (phase) => { const a = Math.sin(phase * TAU) * 0.7; wl.rotation.x = -a; wr.rotation.x = a; };
    flap(0);
    return { group: place(g, o), flap };
  }
  function fish(o = {}) {
    const s = o.size || 1, g = new THREE.Group(), c = o.color || '#ff7b5c';
    const body = blob(0.3 * s, c, { detail: 0 });
    body.scale.set(1.6, 0.8, 0.55);
    g.add(body);
    const tail = new THREE.Group();
    tail.position.x = -0.45 * s;
    const tm = cone(0.18 * s, 0.3 * s, o.fin || c, { center: true, seg: 4 });
    tm.rotation.z = Math.PI / 2;
    tail.add(tm);
    g.add(tail);
    const swim = (phase) => { tail.rotation.y = Math.sin(phase * TAU) * 0.5; body.rotation.y = -Math.sin(phase * TAU) * 0.08; };
    return { group: place(g, o), swim };
  }
  /** Chemin lissé (Catmull-Rom) : at(u) -> { p, tangent, yaw } avec yaw pour un objet qui regarde +x. */
  function path(points, closed = true, o = {}) {
    const pts = points.map((q) => new THREE.Vector3(q[0], q[1] || 0, q[2] != null ? q[2] : q[1]));
    if (points[0].length === 2) pts.forEach((v, i) => v.set(points[i][0], 0, points[i][1]));
    const curve = new THREE.CatmullRomCurve3(pts, closed, o.type || 'centripetal');
    const at = (u) => {
      const uu = closed ? fract(u) : clamp(u);
      const p = curve.getPointAt(uu);
      const tg = curve.getTangentAt(uu);
      return { p, tangent: tg, yaw: Math.atan2(-tg.z, tg.x) };
    };
    return { curve, at, length: curve.getLength(), closed };
  }
  /** Place un objet sur le chemin, orienté (axe +x vers l'avant), posé sur heightAt si fourni. */
  function follow(obj, pathObj, u, heightAt, yOff = 0) {
    const a = pathObj.at(u);
    obj.position.set(a.p.x, (heightAt ? heightAt(a.p.x, a.p.z) : a.p.y) + yOff, a.p.z);
    obj.rotation.y = a.yaw;
    return a;
  }

  /* --------------------------------------------------------------- effets */
  /** Flamme : cônes lumineux qui vacillent + lumière ponctuelle optionnelle. */
  function fire(o = {}) {
    const g = new THREE.Group(), s = o.size || 1, seed = o.seed || 1;
    const layers = [
      { c: o.outer || '#ec5a14', r: 0.32, h: 0.9, k: 1.6 },
      { c: o.mid || '#ff9a2e', r: 0.22, h: 0.7, k: 2.0 },
      { c: o.core || '#fff0a6', r: 0.12, h: 0.45, k: 2.4 },
    ];
    const flames = layers.map((L) => { const m = cone(L.r * s, L.h * s, null, { material: glow(L.c, L.k), seg: 6, cast: false, receive: false }); g.add(m); return m; });
    let light = null;
    if (o.light !== false) {
      light = new THREE.PointLight(col(o.lightColor || '#ff9a2e'), o.intensity || 6, o.distance || 10, 2);
      light.position.y = 0.6 * s;
      g.add(light);
    }
    const update = (t, L) => {
      flames.forEach((m, i) => {
        const n = L.noise(t, seed + i * 3.1, o.cycles || 6);
        m.scale.set(1 + (n - 0.5) * 0.3, 0.75 + n * 0.55, 1 + (0.5 - n) * 0.3);
        m.rotation.y = n * 2;
      });
      if (light) light.intensity = (o.intensity || 6) * (0.75 + 0.5 * L.noise(t, seed + 9, (o.cycles || 6) + 2));
    };
    return { group: place(g, o), update, light };
  }
  /** Fumée en bouffées qui montent et s'estompent ; boucle parfaite (cycles entiers). */
  function smoke(o = {}) {
    const g = new THREE.Group(), n = o.count || 8, P = o.period || 12, cycles = o.cycles || 2;
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const puffs = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, mat(o.color || '#d9d2c8', { opacity: 0.6, unique: true }));
      m.castShadow = false; m.receiveShadow = false;
      g.add(m);
      puffs.push(m);
    }
    const rise = o.rise || 4, drift = o.drift || [1.2, 0], size = o.size || 0.35;
    const update = (t) => {
      puffs.forEach((m, i) => {
        const u = fract(cycles * t / P + i / n);
        m.position.set(drift[0] * u + Math.sin(u * 5 + i) * 0.15, rise * u, drift[1] * u + Math.cos(u * 4 + i) * 0.15);
        m.scale.setScalar(size * (0.5 + u * 1.6));
        m.rotation.set(u * 2 + i, u * 3, 0);
        m.material.opacity = (o.opacity || 0.55) * Math.sin(Math.PI * u);
      });
    };
    update(0);
    return { group: place(g, o), update };
  }
  /**
   * Particules instanciées bouclées : rain, snow, motes, fireflies, petals, leaves, bubbles, embers, sparks.
   * area = [largeur, hauteur, profondeur] centrée sur (x, y0 + h/2, z).
   */
  function particles(o = {}) {
    const kind = o.kind || 'snow', n = o.count || 300, P = o.period || 12, R = rng(o.seed || 21);
    const [aw, ah, ad] = o.area || [40, 20, 40];
    let geo;
    if (kind === 'rain') geo = new THREE.BoxGeometry(0.03, o.len || 0.8, 0.03);
    else if (kind === 'petals' || kind === 'leaves') geo = new THREE.PlaneGeometry(o.size || 0.25, (o.size || 0.25) * 0.7);
    else if (kind === 'bubbles') geo = new THREE.IcosahedronGeometry(o.size || 0.12, 0);
    else geo = new THREE.BoxGeometry(o.size || 0.12, o.size || 0.12, o.size || 0.12);
    const lit = kind === 'fireflies' || kind === 'embers' || kind === 'sparks' || kind === 'motes';
    const colors = (o.colors || [o.color || (kind === 'rain' ? '#a9c1de' : kind === 'embers' || kind === 'sparks' ? '#ff9a2e' : kind === 'fireflies' ? '#f5d76e' : '#ffffff')]);
    const material = lit ? glow('#ffffff', o.k || 1.8) : mat('#ffffff', { side: THREE.DoubleSide, opacity: o.opacity });
    const im = new THREE.InstancedMesh(geo, material, n);
    im.castShadow = false; im.receiveShadow = false;
    im.frustumCulled = false;
    const seeds = [], c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      seeds.push({ x: R(), y: R(), z: R(), p: R(), q: R() });
      im.setColorAt(i, c.copy(col(colors[i % colors.length])));
    }
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    const cyc = o.cycles || (kind === 'rain' ? 12 : kind === 'snow' ? 2 : kind === 'bubbles' ? 3 : 2);
    const x0 = (o.x || 0) - aw / 2, z0 = (o.z || 0) - ad / 2, y0 = o.y0 || 0;
    const dummy = new THREE.Object3D();
    const wind = o.wind || [0, 0];
    const update = (t) => {
      const ph = t / P;
      for (let i = 0; i < n; i++) {
        const s = seeds[i];
        let x = x0 + s.x * aw, y, z = z0 + s.z * ad, rx = 0, ry = 0, rz = 0, sc = 1;
        if (kind === 'rain' || kind === 'snow' || kind === 'petals' || kind === 'leaves') {
          const u = fract(cyc * ph + s.p);
          y = y0 + ah * (1 - u);
          x += wind[0] * u * ah * 0.3; z += wind[1] * u * ah * 0.3;
          if (kind !== 'rain') { x += Math.sin(TAU * (ph * 3 + s.q)) * 0.8; z += Math.cos(TAU * (ph * 2 + s.q)) * 0.6; rx = TAU * (u * 3 + s.q); rz = TAU * (u * 2 + s.p); }
          else { rz = -wind[0] * 0.3; rx = wind[1] * 0.3; }
        } else if (kind === 'bubbles' || kind === 'embers' || kind === 'sparks') {
          const u = fract(cyc * ph + s.p);
          y = y0 + ah * u;
          x += Math.sin(TAU * (u * 2 + s.q)) * 0.3 + wind[0] * u * 3;
          z += wind[1] * u * 3;
          sc = kind === 'bubbles' ? 0.6 + u * 0.8 : Math.max(0.05, 1 - u);
        } else {
          // motes / fireflies : errance bouclée autour d'un point.
          y = y0 + s.y * ah + Math.sin(TAU * (ph * cyc + s.p)) * 0.6;
          x += Math.sin(TAU * (ph + s.q)) * 1.2;
          z += Math.cos(TAU * (ph * 2 + s.p)) * 1.2;
          sc = kind === 'fireflies' ? Math.max(0.05, Math.pow(0.5 + 0.5 * Math.sin(TAU * (ph * (cyc + 3) + s.q)), 3)) : 1;
        }
        dummy.position.set(x, y, z);
        dummy.rotation.set(rx, ry, rz);
        dummy.scale.setScalar(sc);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
    };
    update(0);
    return { object: im, update };
  }
  /** Nuages en amas de boules, qui dérivent et reviennent (enroulement hors champ). */
  function clouds(o = {}) {
    const g = new THREE.Group(), n = o.count || 6, R = rng(o.seed || 31), P = o.period || 12;
    const span = o.span || 120, cyc = o.cycles || 1, items = [];
    for (let i = 0; i < n; i++) {
      const cg = new THREE.Group();
      const puffs = 3 + Math.floor(R() * 4);
      for (let j = 0; j < puffs; j++) cg.add(blob((o.size || 3) * (0.6 + R() * 0.6), (o.colors || ['#ffffff', '#e4ecf5'])[j % 2], { detail: 0, jitter: 0.2, seed: i * 10 + j, x: (j - puffs / 2) * (o.size || 3) * 0.9, y: R() * 0.8, z: (R() - 0.5) * 2, squash: 0.6, cast: o.cast === true, receive: false }));
      cg.userData = { off: R(), y: (o.y || 20) + (R() - 0.5) * (o.yRange || 4), z: (o.z || 0) + (R() - 0.5) * (o.depth || 40) };
      g.add(cg);
      items.push(cg);
    }
    const update = (t) => {
      items.forEach((cg) => {
        const u = fract(cyc * t / P + cg.userData.off);
        cg.position.set((o.x || 0) - span / 2 + u * span, cg.userData.y, cg.userData.z);
      });
    };
    update(0);
    return { group: g, update };
  }
  /** Lumière ponctuelle qui vacille (lanternes, fenêtres). */
  function flicker(light, t, L, base, amount = 0.25, seed = 0, cycles = 5) {
    light.intensity = base * (1 - amount / 2 + amount * L.noise(t, seed, cycles));
  }

  /* ---------------------------------------------- fusion des objets statiques */
  /** Fusionne les maillages statiques d'un groupe par matériau (moins d'appels de dessin). */
  function bake(grp) {
    grp.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(grp.matrixWorld).invert();
    const buckets = new Map();
    grp.traverse((m) => {
      if (!m.isMesh || m.isInstancedMesh || m.userData.dynamic) return;
      const key = m.material.uuid + '|' + m.castShadow + '|' + m.receiveShadow;
      if (!buckets.has(key)) buckets.set(key, { material: m.material, cast: m.castShadow, receive: m.receiveShadow, list: [] });
      buckets.get(key).list.push({ geo: m.geometry, matrix: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld) });
    });
    const out = new THREE.Group();
    out.position.copy(grp.position); out.quaternion.copy(grp.quaternion); out.scale.copy(grp.scale);
    for (const b of buckets.values()) {
      const parts = b.list.map(({ geo, matrix }) => {
        const g = geo.index ? geo.toNonIndexed() : geo.clone();
        g.applyMatrix4(matrix);
        return g;
      });
      const withColor = parts.every((g) => g.attributes.color);
      const withUV = parts.every((g) => g.attributes.uv);
      let total = 0;
      parts.forEach((g) => { total += g.attributes.position.count; });
      const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), cl = withColor ? new Float32Array(total * 3) : null;
      const uv = withUV ? new Float32Array(total * 2) : null;
      let off = 0;
      parts.forEach((g) => {
        pos.set(g.attributes.position.array, off * 3);
        if (g.attributes.normal) nor.set(g.attributes.normal.array, off * 3);
        if (cl) cl.set(g.attributes.color.array, off * 3);
        if (uv) uv.set(g.attributes.uv.array, off * 2);
        off += g.attributes.position.count;
        g.dispose();
      });
      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      if (cl) merged.setAttribute('color', new THREE.BufferAttribute(cl, 3));
      if (uv) merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const m = new THREE.Mesh(merged, b.material);
      m.castShadow = b.cast; m.receiveShadow = b.receive;
      out.add(m);
    }
    return out;
  }

  Object.assign(kit, {
    col, mat, glow, place, mesh, box, cyl, cone, blob, sphere, prism, group, shadows,
    tex, terrain, bump, water, tree, bush, tufts, sway,
    column, temple, house, bollard, lantern, steps, fence, boat,
    figure, quadruped, bird, fish, path, follow,
    fire, smoke, particles, clouds, flicker, bake,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
