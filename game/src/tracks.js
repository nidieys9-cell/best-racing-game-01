// Track definitions, Catmull-Rom loop builder and track queries.
// Control points are authored on a ~3500x2100 grid and scaled x3 at build
// time. Each track samples to 720 points with tangent, normal, cumulative
// distance and curvature per sample. Pure module: no DOM.
import { clamp, makeRng } from './rng.js';

export const SCALE = 3;
export const SAMPLES = 720;
// 1 km/h = 2.55 world units per second.
export const KMH_TO_UNITS = 2.55;

export const TRACKS = [
  {
    id: 'harbour', grow: 1.22, name: 'Harbour Loop', sub: 'Coastal',
    weather: 'CLEAR', time: 'DAY', grip: 1.0, halfWidth: 58,
    ground: '#5d8a4a', groundAlt: '#557f43', asphalt: '#3c3f45', edge: '#e8e8e8',
    par: 92, seed: 101,
    desc: 'Fast flowing coastal loop with a harbour kink and a late chicane.',
    points: [
      [300, 700], [700, 380], [1300, 300], [1900, 320], [2450, 280],
      [2980, 430], [3300, 720], [3240, 1120], [2920, 1260], [3060, 1620],
      [2580, 1860], [1900, 1740], [1480, 1910], [900, 1800], [450, 1500], [250, 1100],
    ],
    scenery: ['palm', 'rock', 'stand', 'tent', 'tyre', 'buoy'],
  },
  {
    id: 'dunes', grow: 1.18, name: 'Ember Dunes', sub: 'Desert',
    weather: 'CLEAR', time: 'DUSK', grip: 0.94, halfWidth: 56,
    ground: '#c98f4e', groundAlt: '#bd8346', asphalt: '#43403a', edge: '#f2e2b8',
    par: 96, seed: 202,
    desc: 'Desert dusk circuit with a tight hairpin and long sandy sweepers.',
    points: [
      [350, 900], [700, 450], [1300, 350], [2000, 300], [2600, 380],
      [3150, 600], [3300, 1000], [3000, 1400], [3150, 1750], [2600, 1900],
      [1950, 1700], [1600, 1350], [1100, 1600], [600, 1850], [300, 1500], [220, 1150],
    ],
    scenery: ['cactus', 'rock', 'tent', 'tyre', 'dune'],
  },
  {
    id: 'pinewood', grow: 1.2, name: 'Pinewood Ring', sub: 'Forest',
    weather: 'CLEAR', time: 'DAY', grip: 0.97, halfWidth: 54,
    ground: '#3f6b35', groundAlt: '#38612f', asphalt: '#3a3d42', edge: '#e8e8e8',
    par: 100, seed: 303,
    desc: 'Twisty forest ring: constant S-curves, nowhere to rest.',
    points: [
      [400, 800], [800, 420], [1400, 520], [1850, 360], [2400, 440],
      [2900, 380], [3250, 720], [3000, 1060], [3300, 1360], [2950, 1680],
      [2300, 1560], [1950, 1780], [1350, 1680], [950, 1800], [500, 1580], [280, 1200],
    ],
    scenery: ['pine', 'pine', 'rock', 'stand', 'tyre'],
  },
  {
    id: 'neon', grow: 1.15, name: 'Neon Bay Circuit', sub: 'City',
    weather: 'RAIN', time: 'NIGHT', grip: 0.88, halfWidth: 56,
    ground: '#23262e', groundAlt: '#202329', asphalt: '#2e3138', edge: '#ffd94d',
    par: 104, seed: 404,
    desc: 'Night street circuit in the rain: 90-degree corners, walls close.',
    points: [
      [350, 500], [1200, 420], [2000, 480], [2800, 420], [3250, 650],
      [3200, 1150], [2800, 1250], [2900, 1750], [2200, 1850], [1600, 1700],
      [1100, 1900], [500, 1750], [380, 1250], [700, 1050], [420, 900],
    ],
    scenery: ['building', 'billboard', 'lamp', 'tyre', 'stand'],
  },
  {
    id: 'alpine', grow: 1.24, name: 'Alpine Pass', sub: 'Mountain',
    weather: 'FOG', time: 'DUSK', grip: 0.92, halfWidth: 55,
    ground: '#6d7a68', groundAlt: '#64725f', asphalt: '#3f4247', edge: '#e8e8e8',
    par: 108, seed: 505,
    desc: 'Mountain pass: two hairpins, a long climb and fog in the valley.',
    points: [
      [300, 1000], [650, 500], [1300, 350], [2000, 300], [2650, 350],
      [3200, 600], [3150, 1050], [2750, 1150], [2950, 1500], [2500, 1850],
      [1800, 1750], [1400, 1500], [900, 1750], [450, 1550], [250, 1250],
    ],
    scenery: ['pine', 'rock', 'rock', 'stand', 'tent', 'tyre'],
  },
  {
    id: 'frostbite', grow: 1.31, name: 'Frostbite Oval', sub: 'Snow',
    weather: 'SNOW', time: 'DAY', grip: 0.82, halfWidth: 60,
    ground: '#dfe9ef', groundAlt: '#d3dfe8', asphalt: '#4a4e55', edge: '#ffffff',
    par: 88, seed: 606,
    desc: 'Icy speed oval: long flat-out arcs, grip is a rumour.',
    points: [
      [400, 650], [1000, 380], [1800, 320], [2600, 380], [3150, 650],
      [3300, 1050], [2920, 1180], [3180, 1520], [2680, 1780], [2150, 1520],
      [1800, 1880], [1000, 1820], [450, 1550], [280, 1100],
    ],
    scenery: ['pine', 'rock', 'stand', 'tent', 'tyre'],
  },
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build a sampled closed loop from a track definition.
export function buildTrack(def) {
  const cx = 1750, cy = 1050, grow = def.grow ?? 1.2;
  const pts = def.points.map(([x, y]) => [(cx + (x - cx) * grow) * SCALE, (cy + (y - cy) * grow) * SCALE]);
  const n = pts.length;
  const perSeg = Math.max(1, Math.round(SAMPLES / n));
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let k = 0; k < perSeg; k++) {
      raw.push(catmullRom(p0, p1, p2, p3, k / perSeg));
    }
  }
  // Resample to exactly SAMPLES evenly spaced points by arc length.
  const cum0 = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cum0.push(cum0[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum0[raw.length];
  const step = total / SAMPLES;
  const xs = new Float64Array(SAMPLES), ys = new Float64Array(SAMPLES);
  let j = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const d = i * step;
    while (j < raw.length - 1 && cum0[j + 1] < d) j++;
    const a = raw[j], b = raw[(j + 1) % raw.length];
    const segLen = cum0[j + 1] - cum0[j] || 1;
    const t = clamp((d - cum0[j]) / segLen, 0, 1);
    xs[i] = a[0] + (b[0] - a[0]) * t;
    ys[i] = a[1] + (b[1] - a[1]) * t;
  }
  const tx = new Float64Array(SAMPLES), ty = new Float64Array(SAMPLES);
  const nx = new Float64Array(SAMPLES), ny = new Float64Array(SAMPLES);
  const cum = new Float64Array(SAMPLES + 1);
  const curv = new Float64Array(SAMPLES);
  for (let i = 0; i < SAMPLES; i++) {
    const a = i, b = (i + 1) % SAMPLES;
    const dx = xs[b] - xs[a], dy = ys[b] - ys[a];
    const len = Math.hypot(dx, dy) || 1;
    cum[i + 1] = cum[i] + len;
    tx[i] = dx / len; ty[i] = dy / len;
    nx[i] = -ty[i]; ny[i] = tx[i];
  }
  const length = cum[SAMPLES];
  // Curvature as the angle change over +/-3 samples (radians): the AI's
  // corner-speed formula (235 - curvature*620) is written for this scale.
  for (let i = 0; i < SAMPLES; i++) {
    const i0 = (i - 3 + SAMPLES) % SAMPLES, i1 = (i + 3) % SAMPLES;
    let dAng = Math.atan2(ty[i1], tx[i1]) - Math.atan2(ty[i0], tx[i0]);
    while (dAng > Math.PI) dAng -= Math.PI * 2;
    while (dAng < -Math.PI) dAng += Math.PI * 2;
    curv[i] = Math.abs(dAng);
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < SAMPLES; i++) {
    minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]);
    minY = Math.min(minY, ys[i]); maxY = Math.max(maxY, ys[i]);
  }
  return {
    def, xs, ys, tx, ty, nx, ny, cum, curv, length,
    bounds: { minX, minY, maxX, maxY },
    scenery: makeScenery(def, xs, ys, tx, ty, nx, ny, cum, curv, length),
  };
}

// Point on the centreline at arc distance d (wraps).
export function pointAt(track, d) {
  const len = track.length;
  let dist = ((d % len) + len) % len;
  // Binary search on cum.
  let lo = 0, hi = SAMPLES;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track.cum[mid + 1] <= dist) lo = mid + 1;
    else hi = mid;
  }
  const i = lo % SAMPLES;
  const i2 = (i + 1) % SAMPLES;
  const seg = track.cum[i + 1] - track.cum[i] || 1;
  const t = clamp((dist - track.cum[i]) / seg, 0, 1);
  return {
    x: track.xs[i] + (track.xs[i2] - track.xs[i]) * t,
    y: track.ys[i] + (track.ys[i2] - track.ys[i]) * t,
    tx: track.tx[i], ty: track.ty[i], nx: track.nx[i], ny: track.ny[i],
    index: i, curv: track.curv[i],
  };
}

// Nearest sample index to (x, y); hint is the previous index (local search).
export function nearestIndex(track, x, y, hint) {
  const check = (i) => {
    const dx = track.xs[i] - x, dy = track.ys[i] - y;
    return dx * dx + dy * dy;
  };
  let best = -1, bestD = Infinity;
  if (hint != null && hint >= 0 && hint < SAMPLES) {
    for (let k = -48; k <= 48; k++) {
      const i = ((hint + k) % SAMPLES + SAMPLES) % SAMPLES;
      const d = check(i);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (bestD < 260 * 260) return best;
  }
  for (let i = 0; i < SAMPLES; i++) {
    const d = check(i);
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}

// Signed lateral offset of (x, y) from the centreline at sample i.
export function lateralAt(track, i, x, y) {
  return (x - track.xs[i]) * track.nx[i] + (y - track.ys[i]) * track.ny[i];
}

// Deterministic scenery placed off the racing line.
function makeScenery(def, xs, ys, tx, ty, nx, ny, cum, curv, length) {
  const rng = makeRng(def.seed * 7919 + 13);
  const items = [];
  const kinds = def.scenery;
  const count = 150;
  for (let k = 0; k < count; k++) {
    const d = rng.range(0, length);
    const idx = Math.floor((d / length) * SAMPLES) % SAMPLES;
    const side = rng.chance(0.5) ? 1 : -1;
    const off = side * rng.range(def.halfWidth + 90, def.halfWidth + 700);
    const x = xs[idx] + nx[idx] * off + tx[idx] * rng.range(-160, 160);
    const y = ys[idx] + ny[idx] * off + ty[idx] * rng.range(-160, 160);
    const kind = rng.pick(kinds);
    const s = kind === 'pine' ? rng.range(26, 60)
      : kind === 'building' ? rng.range(90, 190)
      : kind === 'billboard' ? rng.range(70, 110)
      : kind === 'rock' ? rng.range(14, 42)
      : kind === 'stand' ? rng.range(90, 150)
      : kind === 'tent' ? rng.range(40, 70)
      : kind === 'lamp' ? 26
      : kind === 'cactus' ? rng.range(20, 40)
      : kind === 'dune' ? rng.range(120, 260)
      : kind === 'palm' ? rng.range(30, 55)
      : kind === 'buoy' ? rng.range(16, 26)
      : rng.range(16, 40);
    items.push({ kind, x, y, s, rot: rng.range(0, Math.PI * 2), shade: rng.range(0.75, 1.1) });
  }
  // A few tyre stacks hugging the outside of the sharpest corners.
  for (let i = 0; i < SAMPLES; i += 6) {
    if (curv[i] > 0.35) {
      const side = 1;
      const off = def.halfWidth + 26;
      items.push({
        kind: 'tyre', x: xs[i] + nx[i] * off * side, y: ys[i] + ny[i] * off * side,
        s: 18, rot: 0, shade: 1,
      });
    }
  }
  return items;
}
export function curvatureAt(track, d) {
  return pointAt(track, d).curv;
}
