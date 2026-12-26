// Trees, palms, farmhouse and power line round the fields. Fronds, branches and bark are cut from real photos (see CREDITS.md).
import * as THREE from './vendor/three.module.min.js';
import { TREE, TREE_SIZE } from './scene.js';
import { TAU, V3, clamp, lerp, reseed, rnd, rr } from './plants.js';

const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const UP = V3(0, 1, 0);

export function makeScenery({ X0, Z0, YARD, XS, ZS, CAM, lineX, lineZ, groundY, fromStart, h2, noise }) {
  let parts;
  const bin = p =>
    parts[(((Math.atan2(p.z - Z0, p.x - X0) / TAU + 1) * 12) % 12) | 0] ??
    (parts[(((Math.atan2(p.z - Z0, p.x - X0) / TAU + 1) * 12) % 12) | 0] = { P: [], N: [], K: [], S: [], U: [] });
  const vert = (o, p, n, c, s, u, v) => {
    o.P.push(p.x, p.y, p.z);
    o.N.push(n.x, n.y, n.z);
    o.K.push(c[0], c[1], c[2]);
    o.S.push(s);
    o.U.push(u, v);
  };
  const tone = (slot, c, k = 1) => [(c[0] * k) / TREE[slot][4], (c[1] * k) / TREE[slot][5], (c[2] * k) / TREE[slot][6]];
  // four corners a-b-c-d, photo corners ua..; n: one normal or four, s: how much each corner moves in the wind
  const quad = (o, p, n, c, s, uv) => {
    for (const i of [0, 1, 2, 0, 2, 3]) vert(o, p[i], n[i] || n, c[i]?.length ? c[i] : c, s[i] ?? s, uv[i][0], uv[i][1]);
  };
  // a photographed branch: its cut end at p, growing along dir, flat side turned by side
  const card = (o, p, dir, side, len, wid, n, c, slot, sway) => {
    const q = TREE[slot],
      a = side.clone().multiplyScalar(wid / 2),
      t = p.clone().addScaledVector(dir, len),
      f = rnd() < 0.5;
    quad(
      o,
      [p.clone().sub(a), p.clone().add(a), t.clone().add(a), t.clone().sub(a)],
      n,
      c,
      [0.02, 0.02, sway, sway],
      [
        [f ? q[0] : q[2], q[3]],
        [f ? q[2] : q[0], q[3]],
        [f ? q[2] : q[0], q[1]],
        [f ? q[0] : q[2], q[1]],
      ],
    );
  };
  const across = d => {
    const r = V3(rr(-1, 1), rr(-1, 1), rr(-1, 1));
    return r.cross(d).normalize();
  };
  // bark round a line of points
  const wood = (pts, rad, col, slot = 'bark', n = 7, rep = 0.7) => {
    const q = TREE[slot],
      o = bin(pts[0]),
      c = tone(slot, col),
      fold = v => 1 - Math.abs((((v % 2) + 2) % 2) - 1);
    let l = 0;
    const ring = pts.map((p, j) => {
      if (j) l += p.distanceTo(pts[j - 1]);
      const ax = V3()
          .subVectors(pts[Math.min(j + 1, pts.length - 1)], pts[Math.max(j - 1, 0)])
          .normalize(),
        x = V3()
          .crossVectors(ax, Math.abs(ax.y) > 0.9 ? V3(1, 0, 0) : UP)
          .normalize(),
        z = V3().crossVectors(x, ax);
      return Array.from({ length: n + 1 }, (_, i) => {
        const a = (i / n) * TAU,
          d = V3().addScaledVector(x, Math.cos(a)).addScaledVector(z, Math.sin(a));
        return [p.clone().addScaledVector(d, rad[j]), d, lerp(q[0], q[2], fold(l / rep)), lerp(q[1], q[3], fold((i / n) * 2))];
      });
    });
    for (let j = 1; j < ring.length; j++)
      for (let i = 0; i < n; i++) {
        const v = [ring[j - 1][i], ring[j - 1][i + 1], ring[j][i + 1], ring[j][i]];
        quad(
          o,
          v.map(e => e[0]),
          v.map(e => e[1]),
          c,
          0,
          v.map(e => [e[2], e[3]]),
        );
      }
  };
  const trunk = (x, y, z, h, w, col = [0.15, 0.12, 0.09], slot = 'bark') =>
    wood([V3(x, y - 0.1, z), V3(x + w * 0.3, y + h * 0.5, z), V3(x, y + h, z)], [w * 1.25, w, w * 0.7], col, slot);

  const palm = (x, z, H) => {
    const y0 = groundY(x, z) - 0.1,
      la = rnd() * TAU,
      lean = rr(0.05, 0.2) * H,
      seg = 9,
      pts = [];
    for (let i = 0; i <= seg; i++) {
      const t = i / seg,
        o = lean * Math.pow(t, 1.6);
      pts.push(V3(x + Math.cos(la) * o, y0 + H * t, z + Math.sin(la) * o));
    }
    wood(
      pts,
      pts.map((_, i) => 0.18 - (0.07 * i) / seg + 0.15 * Math.exp((-i / seg) * 20)),
      [0.2, 0.168, 0.13],
      'palmbark',
      8,
      1.1,
    );
    const top = pts[seg],
      nf = 27;
    for (let f = 0; f < nf; f++) {
      const q = f / nf,
        a = f * 2.399 + rr(-0.15, 0.15),
        old = q > 0.92,
        el = lerp(1.32, -0.45, Math.pow(q, 0.82)) + rr(-0.1, 0.1),
        L = rr(3.7, 4.7) * (q < 0.12 ? 0.68 : 1),
        slot = rnd() < 0.5 ? 'frond_a' : 'frond_b',
        T = TREE[slot],
        m = 7,
        flat = V3(-Math.sin(a), 0, Math.cos(a)),
        rib = [top.clone()],
        g = i => el - Math.pow(i / m, 1.7) * rr(1.05, 1.3);
      for (let i = 1; i <= m; i++) {
        const e = g(i),
          p = rib[i - 1];
        rib.push(V3(p.x + (Math.cos(a) * Math.cos(e) * L) / m, p.y + (Math.sin(e) * L) / m, p.z + (Math.sin(a) * Math.cos(e) * L) / m));
      }
      const o = bin(top),
        k = rr(0.8, 1.15),
        c = tone(slot, old ? [0.17, 0.13, 0.065] : [0.078, 0.135, 0.028], k * (old ? 1.1 : 1)),
        half = L * 0.219,
        wing = (i, s) => {
          const t = i / m,
            dr = 0.32 + 0.75 * t + 0.25 * Math.max(0, Math.cos(el)),
            up = V3()
              .subVectors(rib[Math.min(i + 1, m)], rib[Math.max(i - 1, 0)])
              .normalize()
              .cross(flat)
              .normalize();
          if (up.y < 0) up.negate();
          return [
            rib[i]
              .clone()
              .addScaledVector(flat, s * half * Math.cos(dr))
              .add(V3(0, -half * Math.sin(dr), 0)),
            up
              .multiplyScalar(Math.cos(dr))
              .addScaledVector(flat, s * Math.sin(dr))
              .normalize(),
          ];
        };
      for (const s of [-1, 1]) {
        let w0 = wing(0, s);
        for (let i = 0; i < m; i++) {
          const w1 = wing(i + 1, s),
            u0 = lerp(T[0], T[2], i / m),
            u1 = lerp(T[0], T[2], (i + 1) / m),
            vm = (T[1] + T[3]) / 2,
            ve = s < 0 ? T[1] : T[3],
            b0 = (0.2 * i) / m,
            b1 = (0.2 * (i + 1)) / m;
          quad(
            o,
            [rib[i], rib[i + 1], w1[0], w0[0]],
            [w0[1], w1[1], w1[1], w0[1]],
            c,
            [b0, b1, b1 + 0.07, b0 + 0.07],
            [
              [u0, vm],
              [u1, vm],
              [u1, ve],
              [u0, ve],
            ],
          );
          w0 = w1;
        }
      }
    }
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + la,
        d = V3(Math.cos(a), 0, Math.sin(a)),
        s = V3(-d.z, 0, d.x);
      card(
        bin(top),
        V3(top.x + d.x * 0.3, top.y - 0.95, top.z + d.z * 0.3),
        UP,
        s,
        0.85,
        0.62,
        d,
        tone('nuts', i % 2 ? [0.3, 0.2, 0.06] : [0.17, 0.19, 0.05]),
        'nuts',
        0.02,
      );
    }
  };
  // one lump of a crown, filled with photographed branches growing outwards
  const lump = (cx, cy, cz, rx, ry, n, size, slot, col, up = 0.35, mid = V3(cx, cy, cz)) => {
    const o = bin(V3(cx, 0, cz)),
      asp = ((TREE[slot][2] - TREE[slot][0]) * TREE_SIZE[0]) / ((TREE[slot][3] - TREE[slot][1]) * TREE_SIZE[1]);
    for (let i = 0; i < n; i++) {
      const y = 1 - (1.72 * (i + 0.5)) / n,
        a = i * 2.39996 + cx,
        q = Math.sqrt(Math.max(0, 1 - y * y)),
        d = V3(Math.cos(a) * q, y, Math.sin(a) * q),
        L = size * rr(0.75, 1.25),
        k = rr(0.62, 1) - (0.45 * L) / Math.max(rx, 0.5),
        p = V3(cx + d.x * rx * k, cy + d.y * ry * k, cz + d.z * rx * k),
        dir = V3(d.x + rr(-0.5, 0.5), d.y * 0.7 + up + rr(-0.45, 0.45), d.z + rr(-0.5, 0.5)).normalize(),
        n2 = V3()
          .subVectors(p, mid)
          .normalize()
          .multiplyScalar(0.75)
          .add(V3(d.x * 0.45, d.y * 0.45 + 0.3, d.z * 0.45))
          .normalize(),
        sh = (0.38 + 0.62 * smooth(-0.8, 0.75, d.y)) * rr(0.72, 1.22);
      card(o, p, dir, across(dir), L, L * asp, n2, tone(slot, col, sh), slot, 0.05);
    }
  };
  const greens = () => [0.066 * rr(0.8, 1.3), 0.125 * rr(0.85, 1.15), 0.026];
  const tree = (x, z, s, n = 60, kind) => {
    const y = groundY(x, z),
      col = greens(),
      slot = kind || (h2(x, z) < 0.62 ? 'ash' : 'aspen'),
      top = V3(x + rr(-0.2, 0.2) * s, y + 2.1 * s, z + rr(-0.2, 0.2) * s),
      mid = V3(x, y + 2.9 * s, z);
    wood([V3(x, y - 0.1, z), V3(x + rr(-0.1, 0.1), y + 1.1 * s, z), top], [0.21 * s, 0.155 * s, 0.13 * s], [0.13, 0.105, 0.08], 'bark', 8, 1);
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4 + x,
        R = (k ? rr(0.8, 1.65) : 0.1) * s,
        c = V3(x + Math.cos(a) * R, y + rr(2.5, 3.9) * s * (k ? 1 : 1.12), z + Math.sin(a) * R);
      wood(
        [
          top,
          top
            .clone()
            .lerp(c, 0.55)
            .add(V3(0, -0.12 * s, 0)),
          c,
        ],
        [0.085 * s, 0.05 * s, 0.018 * s],
        [0.13, 0.105, 0.08],
        'bark',
        5,
        0.8,
      );
      lump(c.x, c.y, c.z, rr(1.0, 1.5) * s, rr(0.75, 1.15) * s, n, 0.95 * Math.sqrt(s), slot, col, 0.3, mid);
    }
  };
  const poplar = (x, z, h) => {
    const y = groundY(x, z),
      col = [0.07 * rr(0.85, 1.2), 0.13 * rr(0.9, 1.1), 0.028],
      o = bin(V3(x, 0, z));
    wood([V3(x, y - 0.1, z), V3(x, y + h * 0.45, z), V3(x, y + h * 0.9, z)], [0.15, 0.1, 0.03], [0.2, 0.18, 0.15], 'bark', 6, 1);
    for (let i = 0; i < 190; i++) {
      const f = Math.pow((i + 0.5) / 190, 0.9),
        a = i * 2.39996,
        R = h * 0.075 * Math.sin(Math.PI * (0.16 + f * 0.78)) * rr(0.2, 1),
        d = V3(Math.cos(a), 0, Math.sin(a)),
        L = rr(0.85, 1.35),
        p = V3(x + d.x * R, y + h * lerp(0.1, 0.93, f), z + d.z * R),
        dir = V3(d.x * 0.45 + rr(-0.15, 0.15), 1, d.z * 0.45 + rr(-0.15, 0.15)).normalize();
      card(
        o,
        p,
        dir,
        across(dir),
        L,
        L * 0.56,
        V3(d.x, 0.35, d.z).normalize(),
        tone('aspen', col, rr(0.62, 1.2) * (0.55 + 0.45 * (R / (h * 0.075)))),
        'aspen',
        0.05,
      );
    }
  };
  const conifer = (x, z, h, n) => {
    const y = groundY(x, z),
      o = bin(V3(x, 0, z)),
      t = rr(0.8, 1.15),
      green = k => tone('pine', [0.036, 0.07, 0.028], t * k);
    if (n < 60) {
      // far away: a few big branches, one above the other
      for (let k = 0; k < 6; k++)
        for (const a of [0.4, 1.97]) {
          const w = h * 0.5 * (1 - k * 0.15);
          card(
            o,
            V3(x, y + h * (0.02 + k * 0.15), z),
            UP,
            V3(Math.cos(a + k), 0, Math.sin(a + k)),
            h * 0.34,
            w,
            V3(Math.sin(a), 0.7, Math.cos(a)).normalize(),
            green(rr(0.6, 1.1) * (0.6 + 0.08 * k)),
            'pine',
            0.02,
          );
        }
      return;
    }
    wood([V3(x, y - 0.1, z), V3(x, y + h * 0.45, z), V3(x, y + h * 0.97, z)], [0.016 * h, 0.01 * h, 0.001 * h], [0.11, 0.08, 0.06], 'pinebark', 7, 1);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n,
        a = i * 2.39996 + x,
        lay = clamp(Math.floor(f * 24) / 24 + rr(-0.008, 0.008), 0, 0.985),
        R = (h * 0.21 * Math.pow(1 - lay, 0.8) + 0.3) * rr(0.8, 1.15),
        d = V3(Math.cos(a), 0, Math.sin(a)),
        p = V3(x, y + h * (0.1 + 0.86 * lay), z),
        dir = V3(d.x, lerp(-0.25, 0.75, lay * lay) + rr(-0.1, 0.1), d.z).normalize(),
        side = V3(-d.z, 0, d.x)
          .multiplyScalar(i % 3 ? 1 : 0.35)
          .add(V3(0, i % 3 ? rr(-0.3, 0.3) : 1, 0))
          .normalize();
      card(o, p, dir, side, R, R * 0.95, V3(d.x * 0.6, 0.75, d.z * 0.6).normalize(), green(rr(0.7, 1.25)), 'pine', 0.03);
    }
    for (const s of [V3(1, 0, 0), V3(0, 0, 1)]) card(o, V3(x, y + h * 0.84, z), UP, s, h * 0.17, h * 0.11, V3(0, 0.6, 0.8), green(1), 'pine', 0.02);
  };
  const acacia = (x, z, s) => {
    const y = groundY(x, z),
      col = [0.115 * rr(0.85, 1.15), 0.14, 0.042],
      top = V3(x + rr(-0.3, 0.3) * s, y + 1.6 * s, z);
    wood([V3(x, y - 0.1, z), V3(x + rr(-0.15, 0.15), y + 0.8 * s, z), top], [0.15 * s, 0.11 * s, 0.09 * s], [0.14, 0.105, 0.075], 'bark', 7, 0.8);
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4 + z,
        R = (k ? rr(0.9, 2.1) : 0) * s,
        c = V3(x + Math.cos(a) * R, y + rr(2.5, 3.15) * s, z + Math.sin(a) * R);
      wood([top, top.clone().lerp(c, 0.6), c], [0.06 * s, 0.04 * s, 0.012 * s], [0.14, 0.105, 0.075], 'bark', 5, 0.7);
      lump(c.x, c.y, c.z, rr(0.95, 1.45) * s, rr(0.42, 0.62) * s, 46, 0.78 * Math.sqrt(s), 'ash', col, 0.35, V3(x, y + 1.9 * s, z));
    }
  };
  const SPOT = [
    [-13.4, -31, 11.5],
    [-16.6, -33.5, 9.2],
    [-17.5, -49, 12.5],
    [-29, -50, 11],
    [-31.5, -53, 13],
    [27, -50, 12],
    [30, -51.5, 9.8],
    [41, -72, 13],
    [44, -74, 11],
    [12.5, -98, 12],
    [16, -99, 13.5],
    [-4, -99, 11],
    [-48, -72, 13],
    [58, -98, 13],
    [-26, -99, 13],
    [-22.5, -98, 11],
  ];
  // more trees at plot corners to the sides and behind
  const REST = [];
  XS.forEach((_, i) =>
    ZS.forEach((_, j) => {
      const z = lineZ(j, XS[i]),
        x = lineX(i, z),
        d = fromStart(x, z),
        a = Math.abs(Math.atan2(x - X0, Z0 - z)),
        k = h2(i * 5.3, j * 9.1);
      if (d < 26 || d > 108 || a < 0.72 || i === CAM) return;
      if (k > 0.6) {
        SPOT.push([x, z, 9 + k * 4.5]);
        if (k > 0.8) SPOT.push([x + 2.6, z + 0.4, 8 + k * 4]);
      } else if (k < 0.13) REST.push([x, z]);
    }),
  );
  // plain painted surfaces
  const W4 = () => {
    const q = TREE.white,
      u = (q[0] + q[2]) / 2,
      v = (q[1] + q[3]) / 2;
    return [
      [u, v],
      [u, v],
      [u, v],
      [u, v],
    ];
  };
  const quad4 = (a, b, c, d, col, n = V3().crossVectors(b.clone().sub(a), d.clone().sub(a)).normalize()) =>
    quad(bin(a), [a, b, c, d], n, tone('white', col), 0, W4());
  // small farmhouse with a tiled roof, two straw stacks and a power line
  const farm = () => {
    const [cx, cz] = YARD,
      y = groundY(cx, cz) - 0.02,
      an = -0.62,
      ca = Math.cos(an),
      sa = Math.sin(an),
      W = (u, h, v) => V3(cx + u * ca - v * sa, y + h, cz + u * sa + v * ca),
      hw = 3.7,
      hd = 2.3,
      eave = 2.45,
      ridge = 4.1;
    const wall = (f, n, c0) => {
      for (let i = 0; i < 14; i++)
        for (let j = 0; j < 7; j++) {
          const u0 = i / 14,
            u1 = (i + 1) / 14,
            v0 = j / 7,
            v1 = (j + 1) / 7,
            k = (0.7 + 0.3 * smooth(0, 0.35, v0)) * rr(0.9, 1.04) * (0.86 + 0.24 * noise(u0 * 5 + c0, v0 * 4));
          quad4(f(u0, v0), f(u1, v0), f(u1, v1), f(u0, v1), [0.62 * k, 0.55 * k, 0.43 * k], n);
        }
    };
    const dir = (u, v) => V3(u * ca - v * sa, 0, u * sa + v * ca);
    wall((u, v) => W(lerp(-hw, hw, u), v * eave, -hd), dir(0, -1), 1);
    wall((u, v) => W(lerp(-hw, hw, u), v * eave, hd), dir(0, 1), 9);
    for (const s of [-1, 1]) {
      wall((u, v) => W(s * hw, v * eave, lerp(-hd, hd, u)), dir(s, 0), 20 + s);
      const p = W(s * hw, ridge - 0.12, 0);
      quad4(W(s * hw, eave, -hd), W(s * hw, eave, hd), p, p.clone(), [0.55, 0.48, 0.37], dir(s, 0));
    }
    const pane = (u, h, w, t, col, sd = -1) => {
      const q = sd * (hd + 0.03);
      quad4(W(u - w, h, q), W(u + w, h, q), W(u + w, h + t, q), W(u - w, h + t, q), col, dir(0, sd));
    };
    pane(-0.3, 0, 0.52, 2.0, [0.075, 0.13, 0.15]);
    for (const u of [-2.3, 1.9]) {
      pane(u, 1.0, 0.52, 0.95, [0.3, 0.25, 0.19]);
      pane(u, 1.06, 0.44, 0.83, [0.018, 0.02, 0.022], -1.012);
    }
    for (const s of [-1, 1])
      for (let i = 0; i < 34; i++)
        for (let j = 0; j < 13; j++) {
          const u0 = lerp(-hw - 0.45, hw + 0.45, i / 34),
            u1 = lerp(-hw - 0.45, hw + 0.45, (i + 1) / 34),
            over = hd + (s < 0 ? 1.5 : 0.55),
            f = t => [lerp(ridge, ridge - (((ridge - eave + 0.12) * over) / hd) * 0.82, t), s * over * t],
            [h0, d0] = f(j / 13),
            [h1, d1] = f((j + 1.12) / 13),
            k = rr(0.62, 1.2) * (0.75 + 0.5 * noise(i * 0.4, j * 0.5 + s)),
            um = (u0 + u1) / 2,
            c = [0.34 * k, 0.115 * k, 0.055 * k],
            n1 = dir(-0.45, s * 0.55)
              .setY(0.8)
              .normalize(),
            n2 = dir(0.45, s * 0.55)
              .setY(0.8)
              .normalize();
          quad4(W(u0, h0 + 0.02, d0), W(um, h0 + 0.075, d0), W(um, h1 + 0.11, d1), W(u0, h1 + 0.055, d1), c, n1);
          quad4(W(um, h0 + 0.075, d0), W(u1, h0 + 0.02, d0), W(u1, h1 + 0.055, d1), W(um, h1 + 0.11, d1), c, n2);
        }
    for (const s of [-1, 1]) {
      const over = hd + (s < 0 ? 1.5 : 0.55),
        h1 = ridge - (((ridge - eave + 0.12) * over) / hd) * 0.82,
        e = hw + 0.4;
      quad4(
        W(-e, ridge - 0.02, 0),
        W(e, ridge - 0.02, 0),
        W(e, h1 - 0.02, s * over),
        W(-e, h1 - 0.02, s * over),
        [0.12, 0.05, 0.03],
        dir(0, s * 0.5)
          .setY(0.8)
          .normalize(),
      );
    }
    for (const u of [-3.6, -1.25, 1.25, 3.6]) {
      const p = W(u, 0, -hd - 1.25);
      trunk(p.x, p.y, p.z, 2.2, 0.06);
    }
    for (const [u, v, R, H] of [
      [-1.5, 5.6, 1.5, 2.3],
      [2.4, 6.0, 1.15, 1.7],
    ]) {
      // straw stacks, thatched with short straws
      const p = W(u, 0, v),
        o = bin(p);
      for (let k = 0; k < 900; k++) {
        const t = rnd(),
          a = rnd() * TAU,
          w = R * Math.pow(1 - t, 0.55),
          d = V3(Math.cos(a), 0.25, Math.sin(a)).normalize(),
          c = V3(p.x + Math.cos(a) * w, p.y + H * t + 0.05, p.z + Math.sin(a) * w),
          dn = V3(d.x * 0.35 + rr(-0.2, 0.2), -1, d.z * 0.35 + rr(-0.2, 0.2)).normalize(),
          s = across(dn).multiplyScalar(0.035),
          e = c.clone().addScaledVector(dn, rr(0.2, 0.42)),
          k2 = rr(0.55, 1.15);
        quad(
          o,
          [c.clone().sub(s), c.clone().add(s), e.clone().add(s), e.clone().sub(s)],
          d,
          tone('white', [0.5 * k2, 0.37 * k2, 0.16 * k2]),
          0,
          W4(),
        );
      }
    }
    const post = [-1, 0, 1, 2, 3]
      .map(k => {
        const z = Z0 + 12 + k * 26;
        return [lineX(5, z) + 0.25, z];
      })
      .filter(p => fromStart(...p) < 118 && Math.abs(Math.atan2(p[0] - X0, Z0 - p[1])) > 0.8);
    post.forEach(([x, z], i) => {
      const g = groundY(x, z),
        H = 7.6;
      trunk(x, g, z, H, 0.1);
      quad4(
        V3(x - 0.75, g + H - 0.5, z),
        V3(x + 0.75, g + H - 0.5, z),
        V3(x + 0.75, g + H - 0.4, z),
        V3(x - 0.75, g + H - 0.4, z),
        [0.16, 0.15, 0.14],
        V3(0, 0, -1),
      );
      const q = post[i + 1];
      if (!q) return;
      const g2 = groundY(...q);
      for (const o of [-0.7, 0, 0.7])
        for (let k = 0; k < 14; k++) {
          const f = t => V3(lerp(x, q[0], t) + o, lerp(g, g2, t) + H - 0.38 - 3.4 * t * (1 - t) * 0.55, lerp(z, q[1], t)),
            a = f(k / 14),
            b = f((k + 1) / 14),
            w = V3(0, 0.011, 0);
          quad4(a, b, b.clone().add(w), a.clone().add(w), [0.03, 0.03, 0.03], V3(1, 0, 0));
        }
    });
  };
  const few = () => {
    for (const [x, z] of REST) tree(x, z, rr(1.1, 1.6), 48);
    tree(YARD[0] + 5.8, YARD[1] + 3.5, 1.35, 70, 'ash');
    tree(24.5, -72, 1.35, 60);
    tree(-44, -73, 1.5, 60);
    tree(6, -98.5, 1.2, 44);
  };
  // trees all the way round, past the last fields
  const line = (n, f) => {
    n = Math.round(n * 2.6);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rr(-0.006, 0.006),
        d = rr(124, 152);
      f(X0 + Math.cos(a) * d, Z0 + Math.sin(a) * d);
    }
  };
  const BUILD = {
    // single trees, for the pictures used on the map
    'one:palm': () => palm(0, 0, 7.5),
    'one:ash': () => tree(0, 0, 1.45, 64, 'ash'),
    'one:poplar': () => poplar(0, 0, 9),
    'one:conifer': () => conifer(0, 0, 10, 220),
    'one:acacia': () => acacia(0, 0, 1.3),
    palms: () => {
      for (const p of SPOT) palm(...p);
      few();
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU + rr(-0.1, 0.1),
          d = rr(121, 130);
        palm(X0 + Math.cos(a) * d, Z0 + Math.sin(a) * d, rr(9, 13));
      }
    },
    poplars: () => {
      for (const [x, z, h] of SPOT) if (z > -90 && h2(x, z) > 0.3) poplar(x, z, h * 0.92);
      for (let i = 0; i < 15; i++) {
        const z = 30 + i * 2.6;
        poplar(lineX(4, z), z, rr(9, 12));
      }
      few();
      for (let i = 0; i < 13; i++) poplar(20 + i * 2.6, -98.5 + rr(-0.3, 0.3), rr(9, 12));
      for (let i = 0; i < 7; i++) poplar(-52 + i * 2.8, -99, rr(9, 12));
      tree(6, -98.5, 1.6, 50);
      tree(-9, -73, 1.3, 50);
    },
    broad: () => {
      few();
      for (const [x, z, s] of [
        [-17, -32, 1.05],
        [29, -50, 1.5],
        [-31, -51, 1.4],
        [44, -73, 1.7],
        [-22, -98, 1.7],
        [15, -99, 1.5],
      ])
        tree(x, z, s, 62);
      palm(12.5, -98, 11);
    },
    acacia: () => {
      for (const [x, z, h] of SPOT) if (rnd() < 0.8) acacia(x, z, h * 0.115);
      acacia(YARD[0] + 5.8, YARD[1] + 3.5, 1.35);
    },
    lush: () => {
      few();
      SPOT.forEach(([x, z, h], i) => (i % 3 ? tree(x, z, h * 0.13, 56) : palm(x, z, h * 1.05)));
    },
    conifers: () => {
      for (const [x, z, h] of SPOT) {
        conifer(x, z, h * 1.15, fromStart(x, z) < 60 ? 250 : 160);
        if (z < -40) conifer(x + rr(2, 3.5), z - 2, h * 0.85, 150);
      }
    },
    farm,
    'far:broad': () =>
      line(95, (x, z) => {
        const s = rr(0.7, 1.6),
          t = [0.052 * rr(0.8, 1.3), 0.095 * rr(0.85, 1.2), 0.025],
          k0 = rnd() < 0.7 ? 'ash' : 'aspen';
        for (let k = 0; k < 3; k++)
          lump(x + rr(-2.5, 2.5), rr(1.6, 3.6) * s, z, rr(1.9, 3) * s, rr(1.4, 2.3) * s, 34, 2.2 * Math.sqrt(s), k0, t, 0.3);
        lump(x, 0.75, z, 2.9, 1.1, 26, 1.7, 'ash', [0.045, 0.075, 0.02], 0.2); // undergrowth, so that no sky shows between the trunks
      }),
    'far:pines': () => line(230, (x, z) => conifer(x, z, rr(8, 15), 26)),
    'far:scrub': () =>
      line(80, (x, z) => {
        const s = rr(0.35, 0.8);
        lump(x, 1.1 * s, z, rr(1.6, 3) * s, rr(0.8, 1.4) * s, 38, 1.3 * Math.sqrt(s), 'ash', [0.1, 0.11, 0.045], 0.3);
      }),
    grove: () => {
      for (const [x, z, h] of [
        [4.4, -8, 9.5],
        [8.6, -13, 10.5],
        [3.2, -19, 11],
        [-7.5, -11, 10],
        [-11.5, -19, 11.5],
        [9.5, -24, 10],
        [15, -21, 11],
        [2.6, -31, 12],
        [-7.2, -27, 11],
        [17, -34, 12],
        [8.5, -39, 11],
        [-12, -39, 12],
        [22, -29, 10.5],
        [-21, -26, 11.5],
        [25, -42, 12],
        [1.5, -46, 12],
        [-24, -42, 12],
        [13, -52, 12],
        [-9, -56, 12],
        [33, -38, 11.5],
        [21, -58, 13],
        [-37, -40, 12],
        [-14.5, 2, 11],
        [-17, 10, 12],
        [-9, 16.5, 10.5],
        [-1, 19, 11.5],
        [7.5, 17.5, 10],
        [12, 7, 11],
        [16.5, -3, 11.5],
        [-22, 21, 12],
        [-12, 29, 11],
        [-3, 33, 12],
        [8, 30, 11],
        [-28, 3, 12],
        [27, 6, 12],
        [-26, -12, 11.5],
        [16, 42, 12],
        [-8, 46, 12],
        [-36, 16, 12],
        [38, 16, 12],
      ])
        palm(x, z, h);
    },
  };
  // one mesh for each twelfth of the view, so that only what is in sight is drawn
  return name => {
    reseed(40 + name.length * 13);
    parts = [];
    BUILD[name]();
    const out = parts.filter(Boolean).map(p => {
      const g = new THREE.BufferGeometry();
      for (const [n, k, q] of [
        ['position', 'P', 3],
        ['normal', 'N', 3],
        ['aCol', 'K', 3],
        ['aSw', 'S', 1],
        ['aUv', 'U', 2],
      ])
        g.setAttribute(n, new THREE.Float32BufferAttribute(p[k], q));
      g.computeBoundingSphere();
      g.boundingSphere.radius += 1;
      return g;
    });
    parts = null;
    return out;
  };
}
