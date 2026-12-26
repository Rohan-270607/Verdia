// Verdia crops. Every leaf, ear, flower, pod and fruit is cut out of a real photo (see CREDITS.md) and set on a true 3D plant.
import * as THREE from './vendor/three.module.min.js';
import { PHOTO } from './photos.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
let seed = 7;
export const reseed = s => (seed = s);
export const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const rr = (a, b) => a + (b - a) * rnd();
const pick = a => a[(rnd() * a.length) | 0];
const any = () => V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize();
const UP = V3(0, 1, 0);

// part: 0 leaf, 1 stem, 2 ear, flower, pod or fruit, 3 bark
// way: 0 fixed in space, 1 turns round its own line to face you (ears), 2 always faces you (small round things), 3 solid fruit
function plantGeo(name, build) {
  const S = PHOTO[name].s,
    pos = [],
    side = [],
    nor = [],
    info = [],
    uvs = [],
    idx = [];
  let leafEnd = 0,
    H = 1;
  const put = (p, s, n, t, r, part, way, a, b, c, d) => {
    pos.push(p.x, p.y, p.z);
    side.push(s.x, s.y, s.z);
    nor.push(n.x, n.y, n.z);
    info.push(t, r, part, way);
    uvs.push(a, b, c, d);
  };
  const high = p => clamp(p.y / H, 0.03, 1);
  // ribbon along pts, w: half width (number or list), sd: direction across. fold: how far both halves rise towards the edge
  const strip = (pts, w, sd, { slot, part = 0, r = rnd(), t, fold = 0, u = [0, 1], v = [0, 1], bow = 0.45 }) => {
    const q = S[slot],
      b = pos.length / 3,
      n = pts.length,
      k = fold ? 4 : 2;
    pts.forEach((p, i) => {
      const dir = V3().subVectors(pts[Math.min(i + 1, n - 1)], pts[Math.max(i - 1, 0)]),
        s = sd.isVector3 ? sd : sd[i],
        nn = V3().crossVectors(s, dir).normalize(),
        f = i / (n - 1),
        x = lerp(q[0], q[2], lerp(u[0], u[1], f)),
        hw = typeof w === 'number' ? w : w[i],
        tt = t === undefined ? high(p) : typeof t === 'number' ? t : t[i];
      if (nn.y < 0) nn.negate();
      const y = e => lerp(q[1], q[3], lerp(v[0], v[1], 0.5 + 0.5 * e));
      if (!fold)
        for (const e of [-1, 1])
          put(
            p,
            V3()
              .copy(s)
              .multiplyScalar(hw * e),
            V3()
              .copy(nn)
              .addScaledVector(s, bow * e)
              .normalize(),
            tt,
            r,
            part,
            0,
            x,
            y(e),
            e,
            f,
          );
      else {
        const c = Math.cos(fold),
          g = Math.sin(fold);
        for (const [e, o] of [
          [-1, 1],
          [-1, 0],
          [1, 0],
          [1, 1],
        ])
          put(
            p,
            V3()
              .addScaledVector(s, hw * e * o * c)
              .addScaledVector(nn, hw * o * g),
            V3()
              .addScaledVector(nn, c)
              .addScaledVector(s, -e * g + e * o * 0.18)
              .normalize(),
            tt,
            r,
            part,
            0,
            x,
            y(e * o),
            e * o,
            f,
          );
      }
      if (i) {
        const a = b + (i - 1) * k,
          c = a + k;
        for (const o of fold ? [0, 2] : [0]) idx.push(a + o, a + o + 1, c + o, a + o + 1, c + o + 1, c + o);
      }
    });
  };
  // one leaf: from p, heading a, rising e, length L, bending down by bend. Its width comes from the photo
  const leaf = (p, a, e, L, bend, seg, { slot, wide = 1, roll = 0, ...o }) => {
    const q = S[slot],
      pv = q[4],
      at = PHOTO[name].asp[slot],
      full = L / (1 - pv),
      pts = [],
      sds = [],
      ca = Math.cos(a),
      sa = Math.sin(a);
    let c = V3(p.x - ca * Math.cos(e) * full * pv, p.y - Math.sin(e) * full * pv, p.z - sa * Math.cos(e) * full * pv);
    const flat = V3(-sa, 0, ca);
    for (let i = 0; i <= seg; i++) {
      const g = e - (bend * Math.max(0, i / seg - pv)) / (1 - pv),
        up = V3(-ca * Math.sin(g), Math.cos(g), -sa * Math.sin(g));
      if (i) c = V3(c.x + (ca * Math.cos(g) * full) / seg, c.y + (Math.sin(g) * full) / seg, c.z + (sa * Math.cos(g) * full) / seg);
      pts.push(c);
      sds.push(V3().addScaledVector(flat, Math.cos(roll)).addScaledVector(up, Math.sin(roll)));
    }
    strip(pts, (full * at * wide) / 2, sds, { slot, ...o });
  };
  // long thing that always shows its photo side: ears, panicles, tassels, bunches
  const ear = (pts, hw, { slot, part = 2, r = rnd(), t, u = [0, 1] }) => {
    const q = S[slot],
      b = pos.length / 3;
    pts.forEach((p, i) => {
      const dir = V3()
          .subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)])
          .normalize(),
        f = i / (pts.length - 1);
      for (const e of [-1, 1])
        put(
          p,
          V3()
            .copy(dir)
            .multiplyScalar(hw * e),
          dir,
          t ?? high(p),
          r,
          part,
          1,
          lerp(q[0], q[2], lerp(u[0], u[1], f)),
          e < 0 ? q[1] : q[3],
          e,
          f,
        );
      if (i) {
        const a = b + i * 2;
        idx.push(a - 2, a - 1, a, a - 1, a + 1, a);
      }
    });
  };
  // small thing that always faces you: bolls, flowers, berries. The photo's left side points up
  const face = (c, w, h, { slot, part = 2, r = rnd(), t, turn = 0 }) => {
    const q = S[slot],
      b = pos.length / 3,
      co = Math.cos(turn),
      si = Math.sin(turn);
    for (const [x, y, u, v] of [
      [-1, 1, 0, 0],
      [1, 1, 0, 1],
      [1, -1, 1, 1],
      [-1, -1, 1, 0],
    ])
      put(
        c,
        V3(x * w * co - y * h * si, x * w * si + y * h * co, 0),
        V3(x, y, 0),
        t ?? high(c),
        r,
        part,
        2,
        lerp(q[0], q[2], u),
        lerp(q[1], q[3], v),
        x,
        y,
      );
    idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  };
  // round fruit with the photo wrapped on the side you see
  const ball = (c, r0, { slot, part = 2, long = 1, axis = UP, n = 10, m = 7, t }) => {
    const q = S[slot],
      b = pos.length / 3,
      y = axis.clone().normalize(),
      x = V3()
        .crossVectors(y, Math.abs(y.x) < 0.8 ? V3(1, 0, 0) : V3(0, 0, 1))
        .normalize(),
      z = V3().crossVectors(x, y),
      r = rnd();
    for (let j = 0; j <= m; j++)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU,
          e = (j / m - 0.5) * Math.PI,
          d = V3()
            .addScaledVector(x, Math.cos(a) * Math.cos(e))
            .addScaledVector(z, Math.sin(a) * Math.cos(e)),
          o = d
            .clone()
            .multiplyScalar(r0)
            .addScaledVector(y, Math.sin(e) * r0 * long);
        put(
          c,
          o,
          d.addScaledVector(y, Math.sin(e) / long).normalize(),
          t ?? high(c),
          r,
          part,
          3,
          (q[0] + q[2]) / 2,
          (q[1] + q[3]) / 2,
          (q[2] - q[0]) / 2,
          (q[3] - q[1]) / 2,
        );
      }
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) {
        const p = b + j * n + i,
          u = b + j * n + ((i + 1) % n);
        idx.push(p, u, p + n, u, u + n, p + n);
      }
  };
  // trunk, branch or thick stem with bark wrapped round it. rep: metres of trunk per photo
  const tube = (pts, rad, { slot = 'bark', part = 3, n = 7, rep = 0.5, r = 0.5 }) => {
    const q = S[slot],
      b = pos.length / 3,
      fold = v => 1 - Math.abs((((v % 2) + 2) % 2) - 1);
    let l = 0;
    pts.forEach((p, j) => {
      if (j) l += p.distanceTo(pts[j - 1]);
      const ax = V3()
          .subVectors(pts[Math.min(j + 1, pts.length - 1)], pts[Math.max(j - 1, 0)])
          .normalize(),
        x = V3()
          .crossVectors(ax, Math.abs(ax.y) > 0.9 ? V3(1, 0, 0) : UP)
          .normalize(),
        z = V3().crossVectors(x, ax);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU,
          d = V3().addScaledVector(x, Math.cos(a)).addScaledVector(z, Math.sin(a));
        put(p, d.clone().multiplyScalar(rad[j]), d, high(p), r, part, 0, lerp(q[0], q[2], fold(l / rep)), lerp(q[1], q[3], fold((i / n) * 2)), 0, 0);
      }
    });
    for (let j = 0; j < pts.length - 1; j++)
      for (let i = 0; i < n; i++) {
        const p = b + j * n + i,
          u = b + j * n + ((i + 1) % n);
        idx.push(p, u, p + n, u, u + n, p + n);
      }
  };
  // stem or stalk between two or more points
  const stalk = (pts, w, o = {}) => {
    const d = V3().subVectors(pts[pts.length - 1], pts[0]),
      a = Math.atan2(d.z, d.x);
    strip(pts, w, V3(-Math.sin(a), 0, Math.cos(a)), { slot: 'stem', part: 1, bow: 0.9, ...o });
  };
  build({
    strip,
    leaf,
    ear,
    face,
    ball,
    tube,
    stalk,
    tall: h => (H = h),
    heads: () => (leafEnd = idx.length),
  });
  const g = new THREE.InstancedBufferGeometry();
  for (const [n, a, s] of [
    ['position', pos, 3],
    ['aSide', side, 3],
    ['normal', nor, 3],
    ['aInfo', info, 4],
    ['aUv', uvs, 4],
  ])
    g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
  g.setIndex(idx);
  g.userData = { leafEnd: leafEnd || idx.length, all: idx.length, tall: H };
  return g;
}
for (const n in PHOTO) {
  // height of each photo piece compared with its length
  const p = PHOTO[n];
  p.asp = {};
  for (const k in p.s) p.asp[k] = ((p.s[k][3] - p.s[k][1]) * p.size[1]) / ((p.s[k][2] - p.s[k][0]) * p.size[0]);
}

// a stem growing from (x, z), leaning by lean towards a
const culm = (x, z, a, h, lean, seg, curl = 1.7) =>
  Array.from({ length: seg + 1 }, (_, i) => {
    const t = i / seg,
      o = lean * h * Math.pow(t, curl);
    return V3(x + Math.cos(a) * o, h * t, z + Math.sin(a) * o);
  });
const along = pts => new THREE.CatmullRomCurve3(pts);
// an ear or panicle from p, starting at angle e from the ground and bending over by bend
const arch = (p, a, e, L, bend, seg, curl = 1) => {
  const out = [p.clone()];
  for (let i = 1; i <= seg; i++) {
    const g = e - bend * Math.pow(i / seg, curl),
      o = out[i - 1];
    out.push(V3(o.x + (Math.cos(a) * Math.cos(g) * L) / seg, o.y + (Math.sin(g) * L) / seg, o.z + (Math.sin(a) * Math.cos(g) * L) / seg));
  }
  return out;
};

// ---- one builder for each crop ----
const cereal =
  ({ n, h, half, ears, L, earL, awn = 0, awnN = 0, nod = 0.35 }) =>
  b => {
    b.tall(h * 1.12);
    const tops = [];
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * half * 2 + rr(-0.012, 0.012),
        z = rr(-half, half),
        a = rnd() * TAU,
        H = h * rr(0.86, 1.06),
        c = culm(x, z, a, H, rr(0.02, 0.13), 2),
        l = along(c);
      b.stalk(c, 0.0019);
      for (const [f, k, e, bend] of [
        [0.16, 0.95, 1.1, 1.5],
        [0.4, 1.08, 1.15, 1.45],
        [0.64, 1, 1.2, 1.2],
        [0.84, 0.75, 1.3, 0.7],
      ])
        if (rnd() < 0.92)
          b.leaf(l.getPoint(f), rnd() * TAU, e + rr(-0.25, 0.15), L * k * rr(0.8, 1.2), bend * rr(0.5, 1.5), 4, {
            slot: f < 0.3 && rnd() < 0.55 ? 'dry' : pick(['a', 'b']),
            roll: rr(-0.5, 0.5),
          });
      tops.push([c[2], a]);
    }
    b.heads();
    for (const [p, a] of tops) {
      const len = earL * rr(0.86, 1.14),
        s = pick(ears),
        pts = arch(p, a, 1.45 - rr(0, 0.25), len, nod * rr(0.4, 1.6), 3);
      b.ear(pts, 0.5 * len * 0.24, { slot: s, t: 0.97 });
      const l = along(pts),
        d0 = V3().subVectors(pts[3], pts[2]).normalize();
      for (let k = 0; k < awnN; k++) {
        const q = l.getPoint(rr(0.15, 0.98)),
          d = d0.clone().multiplyScalar(2.4).add(any()).normalize();
        b.strip([q, q.clone().addScaledVector(d, awn * rr(0.75, 1.1))], [0.0007, 0.0003], V3().crossVectors(d, any()).normalize(), {
          slot: s,
          part: 2,
          t: 0.99,
          bow: 0,
          u: [0.3, 0.6],
          v: [0.47, 0.53],
        });
      }
    }
  };
const CROP = {
  rice: b => {
    b.tall(1.05);
    const heads = [];
    for (let i = 0; i < 8; i++) {
      const a = rnd() * TAU,
        R = 0.05 * Math.sqrt(rnd()),
        H = rr(0.68, 0.84),
        c = culm(Math.cos(a) * R, Math.sin(a) * R, a + rr(-0.6, 0.6), H, rr(0.04, 0.24), 3),
        l = along(c);
      b.stalk(c, 0.0021);
      for (const [f, L, e, bend] of [
        [0.12, 0.42, 1.15, 1.3],
        [0.34, 0.5, 1.22, 1.05],
        [0.58, 0.48, 1.28, 0.8],
        [0.84, 0.4, 1.4, 0.4],
        [0.98, 0.3, 1.45, 0.25],
      ])
        b.leaf(l.getPoint(f), a + rr(-1.9, 1.9), e + rr(-0.2, 0.14), L * rr(0.82, 1.2), bend * rr(0.45, 1.5), 5, {
          slot: f < 0.2 && rnd() < 0.35 ? 'dry' : pick(['a', 'b', 'a', 'b', 'c']),
          roll: rr(-0.6, 0.6),
          wide: 0.82,
        });
      heads.push([c[3], a + rr(-0.5, 0.5)]);
    }
    b.heads();
    for (const [p, a] of heads) {
      if (rnd() < 0.3) continue;
      const s = pick(['p1', 'p2', 'p2', 'p3', 'p4']),
        L = rr(0.2, 0.26);
      b.ear(arch(p, a, 1.42, L, rr(2.5, 3), 8, 0.62), 0.5 * L * { p1: 0.19, p2: 0.165, p3: 0.2, p4: 0.135 }[s], { slot: s, t: 0.93 });
    }
  },
  wheat: cereal({ n: 8, h: 0.86, half: 0.1, ears: ['e1'], L: 0.24, earL: 0.105, awn: 0.055, awnN: 5, nod: 0.45 }),
  barley: cereal({ n: 8, h: 0.8, half: 0.1, ears: ['e1', 'e2', 'e3'], L: 0.23, earL: 0.09, awn: 0.135, awnN: 11, nod: 1.1 }),
  maize: b => {
    b.tall(1.82);
    const c = culm(0, 0, rnd() * TAU, 1.56, 0.03, 4),
      l = along(c),
      turn = rnd() * TAU;
    b.tube(c, [0.0145, 0.0135, 0.012, 0.0095, 0.006], { slot: 'stem', part: 1, n: 6, rep: 0.35 });
    for (let k = 0; k < 13; k++) {
      const f = lerp(0.07, 0.96, k / 12),
        L = rr(0.66, 0.86) * (1.08 - 0.55 * Math.abs(f - 0.55) * 1.5);
      b.leaf(l.getPoint(f), turn + (k % 2) * Math.PI + rr(-0.45, 0.45), rr(0.95, 1.2), L, rr(1.55, 2.5), 7, {
        slot: k < 2 ? 'dry' : pick(['a', 'a', 'a', 'b']),
        wide: k < 2 ? 1.6 : 1.12,
        fold: 0.32,
        roll: rr(-0.25, 0.25),
      });
    }
    b.heads();
    const top = c[4];
    for (let i = 0; i < 11; i++) {
      const L = rr(0.17, 0.26);
      b.ear(arch(V3(top.x, top.y + rr(-0.02, 0.09), top.z), i * 2.4, i ? rr(0.75, 1.25) : 1.5, L, rr(0.2, 1), 3), 0.0085, {
        slot: pick(['t1', 't2']),
        t: 1,
      });
    }
    for (const f of [0.42, 0.53]) {
      const p = l.getPoint(f),
        a = turn + (f > 0.5 ? Math.PI : 0) + 0.3,
        q = arch(V3(p.x + Math.cos(a) * 0.012, p.y, p.z + Math.sin(a) * 0.012), a, 1.22, 0.21, 0.12, 2);
      b.ear(q, 0.029, { slot: 'husk', t: 0.6 });
      for (let j = 0; j < 6; j++) b.stalk(arch(q[2], a + rr(-1, 1), rr(0.3, 1.2), 0.07, 1.6, 2), 0.0012, { part: 2, t: 0.6 });
    }
  },
  mustard: b => {
    b.tall(1.35);
    const a = rnd() * TAU,
      c = culm(0, 0, a, rr(1.05, 1.22), rr(0.02, 0.1), 3),
      l = along(c),
      tips = [[c[3], 1]];
    b.stalk(c, [0.0052, 0.0045, 0.0034, 0.0022]);
    for (let i = 0; i < 6; i++)
      b.leaf(l.getPoint(rr(0.05, 0.3)), i * 2.4 + rr(-0.4, 0.4), rr(0.35, 0.95), rr(0.19, 0.3), rr(0.8, 1.7), 3, { slot: 'a', fold: 0.2, wide: 0.9 });
    for (let k = 0; k < 9; k++) {
      const f = lerp(0.32, 0.93, k / 8),
        p = l.getPoint(f),
        h = k * 2.4 + a,
        L = lerp(0.44, 0.15, k / 8) * rr(0.8, 1.15),
        q = arch(p, h, 0.65, L, -0.62, 3),
        m = along(q);
      b.stalk(q, [0.0028, 0.0024, 0.0019, 0.0014]);
      if (k < 7) b.leaf(p, h + rr(-0.5, 0.5), rr(0.1, 0.7), rr(0.08, 0.15), 1, 2, { slot: 'b', wide: 0.62 });
      tips.push([q[3], 0.85]);
      if (L > 0.22) {
        const s = arch(m.getPoint(0.55), h + rr(-1.4, 1.4), 0.9, L * 0.5, -0.4, 2);
        b.stalk(s, 0.0014);
        tips.push([s[2], 0.75]);
      }
    }
    b.heads();
    for (const [p, k] of tips) {
      const w = 0.029 * k * rr(0.8, 1.3),
        s = rnd() < 0.62 ? 'f2' : 'f1';
      b.face(p.clone().add(V3(0, w * 0.45, 0)), w, w, { slot: s, t: 1, turn: rr(-0.35, 0.35) + (s === 'f2' ? Math.PI : Math.PI) });
      for (let j = 0; j < 2; j++)
        b.face(p.clone().add(V3(rr(-0.02, 0.02), -0.022 - j * 0.028, rr(-0.02, 0.02))), w * 0.5, w * 0.5, { slot: 'f2', t: 1, turn: rnd() * TAU });
      for (let j = 0; j < 5; j++) {
        const q = V3(p.x, p.y - 0.09 - j * 0.017, p.z);
        b.stalk(arch(q, rnd() * TAU, 0.5, 0.042, -0.4, 1), 0.0011, { part: 1, t: 0.95 });
      }
    }
  },
  cotton: b => {
    b.tall(1.02);
    const c = culm(0, 0, rnd() * TAU, 0.92, 0.05, 3),
      l = along(c),
      ends = [];
    b.stalk(c, [0.0085, 0.0075, 0.006, 0.0035]);
    const put = (p, a, s) => {
      const L = rr(0.045, 0.09),
        q = arch(p, a, rr(0.1, 0.7), L, 0.2, 1);
      b.stalk(q, 0.0014);
      b.leaf(q[1], a + rr(-0.4, 0.4), rr(-0.35, 0.3), s * rr(0.075, 0.115), rr(0.4, 0.9), 2, {
        slot: pick(['a', 'b', 'c']),
        fold: rr(0.05, 0.3),
        roll: rr(-0.4, 0.4),
      });
    };
    for (let k = 0; k < 14; k++) {
      const f = lerp(0.13, 1, k / 13),
        a = k * 2.4 + rr(-0.3, 0.3),
        L = 0.4 * (1.13 - f) + 0.07,
        q = arch(l.getPoint(f), a, rr(0.25, 0.6), L, rr(-0.2, 0.3), 3),
        m = along(q);
      b.stalk(q, [0.0038, 0.0032, 0.0025, 0.0016]);
      const n = Math.round(lerp(6, 3, f));
      for (let j = 0; j < n; j++) put(m.getPoint(lerp(0.25, 1, j / (n - 1))), a + (j % 2 ? 1 : -1) * rr(0.3, 1.5), f > 0.85 ? 0.75 : 1);
      ends.push([q[3], f], [m.getPoint(rr(0.45, 0.75)), f]);
    }
    b.heads();
    for (const [p, f] of ends)
      if (rnd() < 0.74) {
        const s = rr(0.03, 0.041);
        b.face(p.clone().add(V3(rr(-0.02, 0.02), 0.012, rr(-0.02, 0.02))), s, s, { slot: 'boll', t: 0.62 + 0.38 * f, turn: rnd() * TAU });
      }
  },
  tea: b => {
    b.tall(0.92);
    for (let i = 0; i < 9; i++) {
      const a = i * 0.7 + rr(-0.2, 0.2),
        R = rr(0.25, 0.5);
      b.tube(
        [
          V3(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05),
          V3(Math.cos(a) * R * 0.6, 0.3, Math.sin(a) * R * 0.6),
          V3(Math.cos(a) * R, 0.6, Math.sin(a) * R),
        ],
        [0.014, 0.01, 0.005],
        { n: 4 },
      );
    }
    for (let i = 0; i < 620; i++) {
      const top = i < 430,
        a = rnd() * TAU,
        u = Math.sqrt(rnd()),
        y = top ? 0.74 - 0.13 * u ** 4 + rr(-0.1, 0.03) : rr(0.16, 0.64),
        R = top ? 0.6 * u : 0.6 * (0.86 + 0.14 * rnd());
      b.leaf(
        V3(Math.cos(a) * R, y, Math.sin(a) * R * 1.05),
        a + rr(-1.5, 1.5),
        top ? rr(-0.1, 0.9) : rr(-0.5, 0.5),
        rr(0.07, 0.105),
        rr(0.2, 0.8),
        1,
        { slot: pick(['a', 'b', 'b', 'c']), wide: 0.8, roll: rr(-0.7, 0.7) },
      );
    }
    for (let i = 0; i < 130; i++) {
      // young shoots, two leaves and a bud
      const a = rnd() * TAU,
        u = Math.sqrt(rnd()) * 0.58,
        p = V3(Math.cos(a) * u, 0.74 - 0.13 * (u / 0.6) ** 4, Math.sin(a) * u),
        h = rnd() * TAU;
      b.stalk([p, V3(p.x, p.y + 0.055, p.z)], 0.0013, { t: 1 });
      for (let j = 0; j < 3; j++)
        b.leaf(V3(p.x, p.y + 0.03 + j * 0.012, p.z), h + j * 2.2, 0.75 + j * 0.3, 0.052 - j * 0.009, 0.3, 1, { slot: 'c', wide: 0.62, t: 1.3 });
    }
  },
  jute: b => {
    b.tall(1.72);
    for (let i = 0; i < 4; i++) {
      const c = culm(rr(-0.09, 0.09), rr(-0.09, 0.09), rnd() * TAU, rr(1.45, 1.68), rr(0.01, 0.06), 4),
        l = along(c);
      b.stalk(c, [0.0062, 0.0056, 0.0048, 0.0038, 0.002]);
      for (let k = 0; k < 19; k++) {
        const f = lerp(0.26, 1, k / 18),
          a = k * 2.4 + i,
          q = arch(l.getPoint(f), a, 0.55, 0.045, 0.3, 1);
        b.stalk(q, 0.0011);
        b.leaf(q[1], a, rr(-0.1, 0.55), rr(0.1, 0.15) * (f > 0.9 ? 0.65 : 1), rr(0.7, 1.4), 3, {
          slot: pick(['a', 'a', 'b', 'c']),
          fold: 0.18,
          roll: rr(-0.4, 0.4),
        });
      }
    }
  },
  banana: b => {
    const H = 3.05;
    b.tall(H);
    const pts = [0, 0.45, 0.9, 1.35, 1.75].map(y => V3(Math.sin(y * 1.3) * 0.05, y, Math.sin(y * 2.1) * 0.02));
    b.tube(pts, [0.135, 0.12, 0.105, 0.085, 0.05], { slot: 'sheath', part: 3, n: 10, rep: 0.62 });
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + rr(-0.25, 0.25),
        old = i > 7,
        e = old ? rr(0.05, 0.35) : lerp(1.42, 0.72, i / 7),
        q = arch(pts[4], a, Math.min(1.45, e + 0.25), 0.36, 0.25, 2);
      b.stalk(q, [0.028, 0.02, 0.015], { fold: 0.7 });
      b.leaf(q[2], a, e, rr(1.35, 1.75), rr(0.9, 1.75) + (old ? 0.6 : 0), 9, {
        slot: pick(['a', 'b']),
        fold: rr(-0.6, 0.1),
        wide: 0.88,
        roll: rr(-0.35, 0.35),
        ...(old ? { r: 0.02 } : {}),
      });
    }
    b.heads();
    b.stalk(arch(pts[4], 0.3, 1.2, 0.5, 3.4, 5), 0.024, { part: 2, t: 0.6 });
    b.ear([V3(0.3, 0.72, 0.08), V3(0.29, 1.1, 0.08), V3(0.26, 1.62, 0.07)], 0.27, { slot: 'bunch', t: 0.6 });
  },
  papaya: b => {
    const H = 2.85;
    b.tall(H);
    const pts = [0, 0.55, 1.1, 1.65, 2.12].map(y => V3(Math.sin(y * 1.3) * 0.05, y, Math.sin(y * 0.8) * 0.04)),
      top = pts[4];
    b.tube(pts, [0.095, 0.085, 0.075, 0.066, 0.045], { n: 9, rep: 0.4 });
    for (let i = 0; i < 22; i++) {
      const a = i * 2.4 + rr(-0.15, 0.15),
        e = lerp(1.32, -0.3, Math.pow(i / 21, 0.8)),
        L = rr(0.48, 0.66) * (i < 4 ? 0.7 : 1),
        q = arch(V3(top.x, top.y - 0.012 * i, top.z), a, e + 0.15, L, 0.32, 3);
      b.stalk(q, [0.0095, 0.008, 0.007, 0.006]);
      b.leaf(q[3], a + rr(-0.2, 0.2), rr(-0.35, 0.25) + e * 0.2, rr(0.3, 0.37) * (i < 4 ? 0.7 : 1), rr(0.5, 1), 3, {
        slot: 'a',
        fold: rr(0.1, 0.35),
        roll: rr(-0.3, 0.3),
      });
    }
    b.heads();
    for (let i = 0; i < 15; i++) {
      const a = i * 2.4,
        y = top.y - 0.13 - i * 0.034,
        r = rr(0.052, 0.066);
      b.ball(V3(top.x + Math.cos(a) * 0.118, y, top.z + Math.sin(a) * 0.118), r, { slot: 'fruit', long: 1.45, t: 0.74 });
    }
  },
  grapes: b => {
    b.tall(2);
    const pts = [0, 0.4, 0.8, 1.15].map(y => V3(Math.sin(y * 6) * 0.03, y, Math.cos(y * 5) * 0.02));
    b.tube(pts, [0.034, 0.028, 0.026, 0.022], { n: 6 });
    b.tube([V3(0, 0, 0.55), V3(0, 1, 0.55), V3(0, 1.98, 0.55)], [0.032, 0.03, 0.029], { n: 5, r: 0.9 });
    for (const s of [-1, 1]) b.tube([V3(0, 1.12, 0), V3(0.02, 1.2, s * 0.3), V3(0, 1.22, s * 0.62)], [0.018, 0.013, 0.008], { n: 5 });
    for (let i = 0; i < 24; i++) {
      const z = rr(-0.6, 0.6),
        q = arch(V3(rr(-0.03, 0.03), 1.2, z), rnd() * TAU, 1.35, rr(0.55, 0.85), rr(0.1, 1), 4),
        l = along(q);
      b.stalk(q, 0.0028);
      for (let k = 0; k < 13; k++) {
        const a = rnd() * TAU,
          p = arch(l.getPoint(rr(0, 1)), a, rr(-0.4, 0.8), rr(0.06, 0.11), 0.3, 1);
        b.stalk(p, 0.0011);
        b.leaf(p[1], a + rr(-0.5, 0.5), rr(-0.9, 0.2), rr(0.062, 0.095), rr(0.3, 0.9), 2, {
          slot: pick(['a', 'b', 'c', 'd']),
          fold: rr(0, 0.25),
          roll: rr(-0.5, 0.5),
        });
      }
    }
    b.heads();
    for (let i = 0; i < 14; i++) {
      const c = V3((i % 2 ? 1 : -1) * rr(0.05, 0.2), rr(1.02, 1.2), rr(-0.56, 0.56)),
        L = rr(0.14, 0.2);
      b.stalk([V3(c.x * 0.5, c.y + 0.07, c.z), c], 0.002, { part: 1, t: 0.5 });
      for (let j = 0; j < 46; j++) {
        const u = j / 45,
          w = 0.043 * Math.pow(1 - u, 0.6) + 0.006,
          a = j * 2.4,
          s = rr(0.0088, 0.0108);
        b.face(V3(c.x + Math.cos(a) * w, c.y - u * L, c.z + Math.sin(a) * w), s, s, { slot: 'ripe', t: 0.5, turn: rr(-0.5, 0.5) });
      }
    }
  },
};
// low bushy pulses. H height, W spread, L leaf length; tri: three leaflets, otherwise one photo of the whole leaf
const pulse = o => b => {
  b.tall(o.H);
  const pods = [];
  for (let i = 0; i < o.stems; i++) {
    const a = i * 2.4 + rr(-0.4, 0.4),
      c = culm(0, 0, a, o.H * rr(0.72, 1), (o.W * rr(0.35, 1.05)) / o.H, 4, 1.2),
      l = along(c);
    b.stalk(
      c,
      [0.0034, 0.003, 0.0026, 0.0021, 0.0014].map(w => w * (o.stem || 1)),
    );
    for (let k = 0; k < o.n; k++) {
      const f = lerp(0.14, 1, k / (o.n - 1)),
        h = k * 2.4 + a,
        q = arch(l.getPoint(f), h, rr(0.5, 1), o.L * o.stalk * rr(0.7, 1.2), 0.5, 1),
        s = rr(0.82, 1.14) * (f > 0.92 ? 0.7 : 1);
      b.stalk(q, 0.0011);
      if (o.tri)
        for (const [j, e] of [
          [0, 0.25],
          [-1, 0.05],
          [1, 0.05],
        ])
          b.leaf(q[1], h + j * 1.25 + rr(-0.15, 0.15), e + rr(-0.3, 0.35), o.L * s * (j ? 0.88 : 1), rr(0.4, 1), 2, {
            slot: pick(o.slots),
            wide: o.wide || 1,
            fold: rr(0.05, 0.3),
            roll: j * 0.25 + rr(-0.2, 0.2),
          });
      else
        b.leaf(q[1], h + rr(-0.3, 0.3), rr(-0.1, 0.6), o.L * s, rr(0.4, 1.1), 2, {
          slot: pick(o.slots),
          wide: o.wide || 1,
          fold: rr(0, 0.2),
          roll: rr(-0.35, 0.35),
        });
      if (f > 0.25 && k % (o.podEvery || 2) === 0) pods.push([l.getPoint(f), h, f]);
    }
  }
  b.heads();
  for (const [p, h, f] of pods)
    for (let j = 0; j < o.pods; j++) {
      const L = o.pod * rr(0.8, 1.15);
      b.ear(arch(p, h + j * 1.1 + 0.6, o.up ?? -0.3, L, rr(-0.3, 0.4), 2), L * o.podw, { slot: pick(o.pslots || ['pod']), t: 0.45 + f * 0.5 });
    }
  if (o.flower)
    for (const [p, h] of pods.filter((_, i) => i % 2))
      for (let j = 0; j < 3; j++) {
        const s = rr(0.009, 0.013);
        b.face(p.clone().add(V3(Math.cos(h) * 0.03 + rr(-0.03, 0.03), 0.05 + j * 0.022, Math.sin(h) * 0.03 + rr(-0.03, 0.03))), s, s * 1.2, {
          slot: pick(o.flower),
          t: 1,
          turn: rnd() * TAU,
        });
      }
};
CROP.chickpea = pulse({
  H: 0.46,
  W: 0.24,
  stems: 6,
  n: 10,
  L: 0.068,
  stalk: 0.25,
  slots: ['a', 'a', 'b'],
  pods: 1,
  pod: 0.026,
  podw: 0.31,
  stem: 0.9,
});
CROP.lentil = pulse({ H: 0.4, W: 0.2, stems: 7, n: 11, L: 0.062, stalk: 0.25, slots: ['a'], pods: 1, pod: 0.017, podw: 0.31, stem: 0.6 });
CROP.mungbean = pulse({
  H: 0.56,
  W: 0.24,
  stems: 5,
  n: 7,
  L: 0.092,
  stalk: 0.9,
  tri: true,
  slots: ['a', 'b', 'c'],
  pods: 3,
  pod: 0.085,
  podw: 0.05,
  up: 0.45,
  stem: 1.2,
});
CROP.blackgram = pulse({
  H: 0.46,
  W: 0.27,
  stems: 5,
  n: 7,
  L: 0.086,
  stalk: 0.8,
  tri: true,
  slots: ['a', 'b', 'c'],
  pods: 3,
  pod: 0.055,
  podw: 0.07,
  up: 0.75,
  stem: 1.1,
});
CROP.mothbeans = pulse({
  H: 0.27,
  W: 0.36,
  stems: 7,
  n: 7,
  L: 0.066,
  stalk: 0.7,
  tri: true,
  slots: ['a', 'b'],
  wide: 0.8,
  pods: 2,
  pod: 0.045,
  podw: 0.06,
  stem: 0.8,
});
CROP.kidneybeans = pulse({
  H: 0.52,
  W: 0.24,
  stems: 5,
  n: 7,
  L: 0.105,
  stalk: 0.9,
  tri: true,
  slots: ['a', 'b', 'c'],
  pods: 2,
  pod: 0.12,
  podw: 0.085,
  up: -0.9,
  stem: 1.2,
});
CROP.pigeonpeas = pulse({
  H: 1.45,
  W: 0.46,
  stems: 6,
  n: 17,
  L: 0.1,
  stalk: 0.3,
  slots: ['a'],
  wide: 0.95,
  pods: 2,
  pod: 0.062,
  podw: 0.14,
  pslots: ['pg', 'ps'],
  up: 0.6,
  flower: ['fy', 'fy', 'fr'],
  stem: 1.9,
});
// creeping melons
const melon = (r, long, count, L) => b => {
  b.tall(0.24);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + rr(-0.3, 0.3),
      q = [V3(0, 0.02, 0)];
    for (let k = 1; k < 7; k++) {
      const h = a + Math.sin(k * 0.9 + i) * 0.5;
      q.push(V3(q[k - 1].x + Math.cos(h) * 0.125, 0.018 + 0.012 * rnd(), q[k - 1].z + Math.sin(h) * 0.125));
    }
    b.stalk(q, 0.0032);
    q.forEach((p, k) => {
      for (let j = 0; j < 3; j++) {
        const h = rnd() * TAU,
          up = arch(p, h, 1.15, rr(0.07, 0.17), 0.3, 1);
        b.stalk(up, 0.0021);
        b.leaf(up[1], h + rr(-0.6, 0.6), rr(-0.25, 0.3), L * rr(0.75, 1.15) * (k > 5 ? 0.6 : 1), rr(0.2, 0.7), 2, {
          slot: pick(['a', 'b', 'c']),
          fold: rr(0.05, 0.3),
          roll: rr(-0.35, 0.35),
        });
      }
    });
  }
  b.heads();
  for (let i = 0; i < count; i++) {
    const a = i * 2.6 + rnd(),
      d = rr(0.3, 0.55);
    b.ball(V3(Math.cos(a) * d, r * 0.82, Math.sin(a) * d), r * rr(0.88, 1.1), {
      slot: 'fruit',
      long,
      axis: V3(Math.cos(a * 3), 0.12, Math.sin(a * 3)),
      n: 16,
      m: 11,
      t: 0.9,
    });
  }
};
CROP.watermelon = melon(0.125, 1.28, 2, 0.115);
CROP.muskmelon = melon(0.082, 1.04, 3, 0.115);
// fruit trees and shrubs. H height, R crown radius, base where leaves start. Twigs end in a tuft of leaves, as on a real branch
const fruitTree = o => b => {
  b.tall(o.H);
  const mid = (o.base + o.H) / 2,
    half = (o.H - o.base) / 2,
    pts = [0, 0.35, 0.7, 1].map(t => V3(Math.sin(t * 5) * 0.05 * o.R, t * (o.base + 0.35 * half), Math.cos(t * 4) * 0.04 * o.R));
  b.tube(
    pts,
    [1.35, 1.02, 0.9, 0.72].map(k => k * o.trunk),
    { n: 9, rep: o.trunk * 6 },
  );
  const limbs = [];
  for (let i = 0; i < 8; i++) {
    const a = i * 2.4 + rr(-0.3, 0.3),
      e = rr(0.35, 1.2),
      s0 = pts[2 + (i % 2)],
      far = V3(Math.cos(a) * Math.cos(e) * o.R * 0.82, mid + half * 0.8 * Math.sin(e) - half * 0.12, Math.sin(a) * Math.cos(e) * o.R * 0.82),
      m = s0
        .clone()
        .lerp(far, 0.5)
        .add(V3(rr(-0.1, 0.1) * o.R, -0.05 * o.R, rr(-0.1, 0.1) * o.R));
    b.tube(
      [s0, m, far],
      [0.55, 0.36, 0.14].map(k => k * o.trunk),
      { n: 6, rep: o.trunk * 5 },
    );
    limbs.push(along([s0, m, far]));
  }
  const fruits = [];
  for (let i = 0; i < o.twigs; i++) {
    // ends of twigs sit on a lumpy crown
    const y = 1 - (2 * (i + 0.5)) / o.twigs,
      a = i * 2.39996 + rr(-0.2, 0.2),
      q = Math.sqrt(1 - y * y),
      lump = 0.8 + 0.3 * Math.sin(a * 2.3 + y * 5 + o.H) * Math.sin(y * 6 + a) + rr(-0.12, 0.08),
      inner = i % 4 === 0 ? rr(0.45, 0.8) : 1,
      d = V3(Math.cos(a) * q, y, Math.sin(a) * q),
      tip = V3(d.x * o.R * lump * inner, mid + d.y * half * lump * inner, d.z * o.R * lump * inner);
    if (tip.y < o.base * 0.8) continue;
    const back = tip
      .clone()
      .multiplyScalar(0.78)
      .add(V3(0, mid * 0.22 - 0.04, 0));
    b.stalk([back, tip], [0.0042, 0.0026]);
    const h0 = Math.atan2(d.z, d.x);
    for (let k = 0; k < o.tuft; k++) {
      const f = k / o.tuft,
        p = back.clone().lerp(tip, o.pair ? 0.15 + 0.85 * f : 0.55 + 0.45 * f),
        h = o.pair ? h0 + (k % 2 ? 1.25 : -1.25) + rr(-0.25, 0.25) : h0 + k * 2.4 + rr(-0.3, 0.3);
      b.leaf(p, h, o.droop + rr(-0.45, 0.55) + d.y * 0.25, o.L * rr(0.72, 1.18), rr(0.3, 1), o.seg || 2, {
        slot: pick(o.slots),
        wide: o.wide || 1,
        fold: o.fold ? rr(0.08, 0.3) : 0,
        roll: rr(-0.6, 0.6),
        t: clamp((0.35 + 0.65 * inner) * (0.55 + 0.45 * (tip.y / o.H)), 0.05, 1),
      });
    }
    if (inner === 1 && d.y < 0.75 && rnd() < o.fruit) fruits.push([tip, d]);
  }
  b.heads();
  for (const [p, d] of fruits) {
    const c = V3(p.x + d.x * 0.04, p.y - o.r * 1.5 - (o.hang || 0), p.z + d.z * 0.04);
    if (o.hang) b.stalk([p, V3(c.x, c.y + o.r, c.z)], 0.0022, { part: 1 });
    if (o.cluster)
      for (let j = 0; j < o.cluster; j++) {
        const s = o.r * rr(0.85, 1.12);
        b.face(p.clone().add(V3(rr(-1, 1), rr(-1, 0.4), rr(-1, 1)).multiplyScalar(o.r * 2.1)), s, s, { slot: 'ripe', t: 0.8, turn: rnd() * TAU });
      }
    else
      for (let j = 0; j < (o.many || 1); j++)
        b.ball(j ? c.clone().add(V3(rr(-1.6, 1.6) * o.r, rr(-1, 0.5) * o.r, rr(-1.6, 1.6) * o.r)) : c, o.r * rr(0.9, 1.1), {
          slot: pick(o.fslots || ['ripe']),
          long: o.long || 1,
          t: 0.85,
          n: 9,
          m: 6,
          axis: o.flip ? V3(0, -1, 0) : UP,
        });
  }
};
CROP.mango = fruitTree({
  H: 3.8,
  R: 1.85,
  base: 0.85,
  trunk: 0.12,
  twigs: 640,
  tuft: 12,
  L: 0.225,
  droop: -0.3,
  slots: ['a', 'b', 'c', 'd'],
  seg: 2,
  fruit: 0.1,
  r: 0.05,
  long: 1.3,
  hang: 0.13,
  many: 2,
  fslots: ['green', 'green', 'ripe'],
});
CROP.apple = fruitTree({
  H: 3,
  R: 1.3,
  base: 0.72,
  trunk: 0.075,
  twigs: 640,
  tuft: 9,
  L: 0.098,
  droop: 0.15,
  slots: ['a', 'a', 'b', 'c'],
  seg: 1,
  fruit: 0.13,
  r: 0.039,
  fslots: ['ripe', 'ripe2'],
});
CROP.orange = fruitTree({
  H: 2.85,
  R: 1.32,
  base: 0.4,
  trunk: 0.075,
  twigs: 680,
  tuft: 10,
  L: 0.092,
  droop: 0.2,
  slots: ['a', 'b', 'c'],
  wide: 0.82,
  seg: 1,
  fruit: 0.13,
  r: 0.04,
});
CROP.pomegranate = fruitTree({
  H: 2.25,
  R: 1.08,
  base: 0.3,
  trunk: 0.045,
  twigs: 900,
  tuft: 11,
  L: 0.078,
  droop: 0.3,
  slots: ['a', 'b', 'c', 'd'],
  seg: 1,
  fruit: 0.075,
  r: 0.047,
  flip: true,
});
CROP.coffee = fruitTree({
  H: 1.7,
  R: 0.72,
  base: 0.12,
  trunk: 0.028,
  twigs: 105,
  tuft: 8,
  pair: true,
  L: 0.135,
  droop: 0.1,
  slots: ['a', 'b'],
  seg: 2,
  fold: true,
  fruit: 0.85,
  r: 0.0085,
  cluster: 13,
});

export const buildPlant = (name, variant = 0) => {
  reseed(91 + variant * 577);
  return plantGeo(name, CROP[name]);
};
export const hasPhotos = name => name in CROP && name in PHOTO;

// rows: distance between rows and between plants, in metres
export const ROWS = {
  rice: [0.23, 0.21],
  wheat: [0.2, 0.19],
  barley: [0.2, 0.19],
  mustard: [0.36, 0.26],
  cotton: [0.82, 0.55],
  maize: [0.62, 0.27],
  tea: [1.32, 0.78],
  chickpea: [0.34, 0.24],
  lentil: [0.3, 0.2],
  mungbean: [0.36, 0.25],
  blackgram: [0.36, 0.26],
  mothbeans: [0.44, 0.34],
  kidneybeans: [0.4, 0.26],
  pigeonpeas: [0.78, 0.46],
  jute: [0.32, 0.26],
  watermelon: [1.25, 0.95],
  muskmelon: [1.2, 0.9],
  mango: [4.9, 4.6],
  apple: [3.9, 3.6],
  orange: [3.8, 3.5],
  pomegranate: [3.1, 2.8],
  coffee: [1.75, 1.5],
  banana: [2.5, 2.2],
  papaya: [2.5, 2.3],
  grapes: [2.6, 1.15],
};
export const TREES = {
  mango: [2.0, 3.7, 0.75],
  apple: [1.6, 3, 0.65],
  orange: [1.6, 2.85, 0.7],
  pomegranate: [1.35, 2.25, 0.7],
  coffee: [1.0, 1.7, 0.5],
  banana: [1.5, 3.05, 0.5],
  papaya: [1.3, 2.85, 0.45],
  grapes: [0.95, 2, 0.5],
}; // clear, tall, how close you can walk
// pictures of the finished plants, used further away: width and height in metres; then distance between them, or 0 for one per plant
export const CARDS = {
  rice: [1.15, 1.2, 0.52, 0.46],
  wheat: [1.05, 1.08, 0.48, 0.44],
  barley: [1.05, 1.08, 0.48, 0.44],
  mustard: [1.2, 1.42, 0.55, 0.5],
  maize: [1.7, 1.95, 0.62, 0.86],
  jute: [1.2, 1.85, 0.55, 0.52],
  chickpea: [1.0, 0.54, 0.44, 0.36],
  lentil: [1.0, 0.47, 0.42, 0.34],
  mungbean: [1.1, 0.68, 0.46, 0.4],
  blackgram: [1.1, 0.58, 0.46, 0.4],
  mothbeans: [1.1, 0.36, 0.5, 0.42],
  kidneybeans: [1.1, 0.64, 0.48, 0.4],
  pigeonpeas: [1.5, 1.68, 0.78, 0.7],
  cotton: [1.25, 1.2, 0, 0],
  tea: [1.55, 0.95, 0, 0],
  watermelon: [1.9, 0.42, 0, 0],
  muskmelon: [1.9, 0.38, 0, 0],
  mango: [4.3, 4, 0, 0],
  apple: [3.3, 3.25, 0, 0],
  orange: [3.3, 3.05, 0, 0],
  pomegranate: [2.8, 2.5, 0, 0],
  coffee: [1.95, 1.9, 0, 0],
  banana: [4.2, 3.5, 0, 0],
  papaya: [2.8, 3.3, 0, 0],
  grapes: [1.5, 2.15, 0, 0],
};
// leaf young, leaf grown, leaf ripe, head unripe, head ripe, head appears from-to, ripens, stem and bark colours
export const LOOK = {
  rice: [[0.13, 0.21, 0.03], [0.075, 0.14, 0.022], [0.33, 0.27, 0.045], [0.24, 0.3, 0.07], [0.62, 0.42, 0.13], 0.56, 0.8, 1],
  wheat: [[0.11, 0.19, 0.03], [0.07, 0.135, 0.025], [0.46, 0.31, 0.1], [0.16, 0.24, 0.06], [0.58, 0.38, 0.15], 0.5, 0.66, 1],
  barley: [[0.12, 0.2, 0.04], [0.085, 0.15, 0.032], [0.48, 0.34, 0.12], [0.18, 0.27, 0.07], [0.62, 0.44, 0.17], 0.46, 0.62, 1],
  mustard: [[0.1, 0.19, 0.03], [0.065, 0.135, 0.026], [0.2, 0.19, 0.05], [0.66, 0.44, 0.008], [0.62, 0.4, 0.008], 0.3, 0.46, 0.4],
  cotton: [[0.09, 0.18, 0.03], [0.068, 0.138, 0.028], [0.125, 0.15, 0.035], [0.1, 0.15, 0.05], [0.7, 0.68, 0.64], 0.55, 0.74, 0.8],
  maize: [[0.1, 0.19, 0.028], [0.058, 0.128, 0.022], [0.4, 0.29, 0.1], [0.2, 0.27, 0.07], [0.52, 0.38, 0.16], 0.5, 0.66, 1],
  tea: [[0.1, 0.18, 0.03], [0.05, 0.11, 0.02], [0.05, 0.1, 0.02], [0, 0, 0], [0, 0, 0], 2, 3, 0],
  chickpea: [[0.13, 0.2, 0.06], [0.088, 0.15, 0.045], [0.38, 0.28, 0.1], [0.2, 0.3, 0.07], [0.5, 0.36, 0.14], 0.5, 0.66, 1],
  lentil: [[0.13, 0.21, 0.06], [0.085, 0.155, 0.042], [0.38, 0.29, 0.11], [0.2, 0.28, 0.08], [0.48, 0.34, 0.14], 0.5, 0.66, 1],
  mungbean: [[0.11, 0.2, 0.032], [0.066, 0.138, 0.024], [0.3, 0.25, 0.06], [0.13, 0.24, 0.04], [0.05, 0.038, 0.02], 0.5, 0.66, 0.8],
  blackgram: [[0.1, 0.19, 0.032], [0.06, 0.125, 0.024], [0.28, 0.23, 0.06], [0.13, 0.22, 0.05], [0.045, 0.034, 0.02], 0.5, 0.66, 0.8],
  mothbeans: [[0.12, 0.19, 0.045], [0.08, 0.138, 0.034], [0.33, 0.27, 0.1], [0.17, 0.23, 0.07], [0.4, 0.27, 0.12], 0.5, 0.66, 0.9],
  kidneybeans: [[0.11, 0.2, 0.034], [0.066, 0.142, 0.024], [0.26, 0.25, 0.06], [0.16, 0.27, 0.05], [0.44, 0.2, 0.1], 0.5, 0.66, 0.9],
  pigeonpeas: [[0.1, 0.18, 0.035], [0.058, 0.115, 0.026], [0.2, 0.17, 0.05], [0.45, 0.3, 0.04], [0.42, 0.24, 0.06], 0.42, 0.58, 0.6],
  jute: [[0.11, 0.2, 0.033], [0.07, 0.142, 0.026], [0.16, 0.18, 0.04], [0, 0, 0], [0, 0, 0], 2, 3, 0.5],
  watermelon: [[0.11, 0.18, 0.06], [0.072, 0.13, 0.044], [0.17, 0.17, 0.05], [0.12, 0.2, 0.06], [0.16, 0.2, 0.07], 0.4, 0.72, 0.4],
  muskmelon: [[0.11, 0.19, 0.045], [0.068, 0.135, 0.032], [0.18, 0.18, 0.05], [0.24, 0.32, 0.1], [0.6, 0.42, 0.18], 0.4, 0.72, 0.4],
  mango: [[0.16, 0.13, 0.04], [0.04, 0.085, 0.02], [0.04, 0.08, 0.018], [0.13, 0.22, 0.05], [0.48, 0.3, 0.045], 0.48, 0.72, 0],
  apple: [[0.1, 0.18, 0.034], [0.058, 0.112, 0.026], [0.066, 0.105, 0.024], [0.22, 0.32, 0.06], [0.44, 0.075, 0.045], 0.46, 0.7, 0],
  orange: [[0.08, 0.15, 0.024], [0.038, 0.09, 0.016], [0.038, 0.088, 0.015], [0.1, 0.2, 0.03], [0.72, 0.25, 0.015], 0.46, 0.7, 0],
  pomegranate: [[0.15, 0.17, 0.035], [0.062, 0.118, 0.022], [0.085, 0.115, 0.022], [0.35, 0.3, 0.1], [0.36, 0.05, 0.04], 0.46, 0.7, 0],
  coffee: [[0.07, 0.14, 0.022], [0.034, 0.085, 0.016], [0.034, 0.082, 0.015], [0.08, 0.18, 0.03], [0.5, 0.05, 0.03], 0.46, 0.62, 0],
  banana: [[0.12, 0.21, 0.03], [0.07, 0.145, 0.022], [0.09, 0.15, 0.026], [0.17, 0.26, 0.06], [0.36, 0.38, 0.09], 0.5, 0.74, 0],
  papaya: [[0.11, 0.19, 0.04], [0.064, 0.128, 0.028], [0.08, 0.12, 0.028], [0.12, 0.2, 0.05], [0.62, 0.38, 0.07], 0.46, 0.74, 0],
  grapes: [[0.12, 0.21, 0.034], [0.068, 0.138, 0.028], [0.12, 0.14, 0.03], [0.3, 0.38, 0.1], [0.07, 0.035, 0.085], 0.46, 0.7, 0],
  coconut: [[0.085, 0.14, 0.028], [0.06, 0.105, 0.022], [0.07, 0.1, 0.025], [0, 0, 0], [0, 0, 0], 2, 3, 0],
};
export const STEM = {
  cotton: [0.13, 0.085, 0.05],
  jute: [0.15, 0.13, 0.05],
  pigeonpeas: [0.14, 0.11, 0.05],
  apple: [0.1, 0.075, 0.05],
  pomegranate: [0.13, 0.08, 0.05],
  grapes: [0.12, 0.1, 0.045],
  coffee: [0.12, 0.09, 0.05],
  maize: [0.11, 0.17, 0.045],
  banana: [0.17, 0.22, 0.06],
  papaya: [0.2, 0.22, 0.07],
};
export const BARK = {
  mango: [0.2, 0.165, 0.13],
  apple: [0.15, 0.125, 0.105],
  orange: [0.2, 0.175, 0.14],
  pomegranate: [0.26, 0.21, 0.16],
  coffee: [0.2, 0.17, 0.13],
  grapes: [0.2, 0.155, 0.12],
  papaya: [0.24, 0.22, 0.17],
  tea: [0.12, 0.1, 0.075],
  banana: [0.3, 0.27, 0.11],
};
