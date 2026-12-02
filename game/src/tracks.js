// Track definitions and geometry. A track is a closed Catmull-Rom loop
// through control points, resampled by arc length so every query — the point
// at distance s, the nearest point to a car, the curvature ahead — is cheap
// and exact. Checkpoints are evenly spaced along the loop; a lap only counts
// when every checkpoint is passed in order, so shortcuts never count.
import { createRandom, randomRange } from './random.js';

const SAMPLE_STEP = 8; // px between resampled centreline points
const CHECKPOINT_SPACING = 520; // px between ordered lap checkpoints

// Control points (world px). Volta is a lightning-bolt zigzag; Coastal is a
// flowing loop; Pretzel folds back on itself with two hairpins.
const TRACK_DEFS = [
  {
    id: 'volta',
    name: 'VOLTA CIRCUIT',
    tag: 'The Lightning Bolt',
    width: 230,
    points: [
      [560, 260], [1700, 260], [1300, 1040], [2400, 1040], [1800, 1820],
      [2800, 1820], [2300, 2600], [3100, 2600], [2500, 3380], [1000, 3380],
      [1200, 2600], [600, 2600], [1000, 1820], [480, 1820], [900, 1040], [520, 1040],
    ],
  },
  {
    id: 'coastal',
    name: 'COASTAL LOOP',
    tag: 'Flowing seaside sweepers',
    width: 240,
    points: [
      [700, 700], [1500, 420], [2400, 480], [3050, 950], [2950, 1750],
      [2300, 2250], [1400, 2350], [650, 1950], [420, 1250],
    ],
  },
  {
    id: 'pretzel',
    name: 'PRETZEL PARK',
    tag: 'Tight hairpins — brake early',
    width: 210,
    points: [
      [500, 500], [2600, 500], [3000, 1000], [2800, 1500], [2200, 1400],
      [1900, 1900], [1300, 1900], [1000, 1400], [600, 1500], [400, 1000],
    ],
  },
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

// Resample a closed control-point loop into evenly spaced points.
function resampleLoop(points, step) {
  const n = points.length;
  const dense = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    const segLen = dist(p1, p2);
    const count = Math.max(4, Math.round(segLen / 6));
    for (let k = 0; k < count; k += 1) dense.push(catmullRom(p0, p1, p2, p3, k / count));
  }
  const out = [dense[0]];
  let acc = 0;
  for (let i = 1; i <= dense.length; i += 1) {
    const p = dense[i % dense.length];
    acc += dist(out[out.length - 1], p);
    if (acc >= step) {
      out.push(p);
      acc = 0;
    }
  }
  return out;
}

// Cumulative arc length at each sample, plus the total at [count].
function cumulative(pts) {
  const cum = new Float64Array(pts.length + 1);
  for (let i = 1; i <= pts.length; i += 1) cum[i] = cum[i - 1] + dist(pts[i - 1], pts[i % pts.length]);
  return cum;
}

// Curvature at each sample: heading change per px, signed, measured
// between the incoming segment and the segment two samples ahead. This is
// the measure the AI, kerbs and brake markers consume.
function computeCurvature(pts) {
  const count = pts.length;
  const curv = new Float64Array(count);
  for (let i = 0; i < count; i += 1) {
    const before = pts[(i - 1 + count) % count];
    const ahead = pts[(i + 2) % count];
    const hIn = Math.atan2(pts[i][1] - before[1], pts[i][0] - before[0]);
    const hOut = Math.atan2(ahead[1] - pts[i][1], ahead[0] - pts[i][0]);
    let d = hOut - hIn;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    curv[i] = d / Math.max(1, dist(before, pts[(i + 1) % count]));
  }
  return curv;
}

// Distance 0 carries the start line and the whole 8-car grid: the last
// grid row sits ~305 px behind the line and the checkered band is 30 px
// deep. If that window falls on a bend, the straight band lands slanted
// against the curving road and the grid fans around the corner — so the
// loop is rotated to put distance 0 inside the straightest window that
// can hold line + grid. Returns the sample index that becomes index 0.
function chooseStartIndex(pts, cum, curv) {
  const count = pts.length;
  const length = cum[count];
  const BACK = 430; // grid (305 px) plus a breathing margin behind the line
  const AHEAD = 170; // the band itself and the first metres of the race
  let best = 0;
  let bestMax = Infinity;
  let bestSum = Infinity;
  for (let i = 0; i < count; i += 1) {
    let max = 0;
    let sum = 0;
    // Samples are 8–14 px apart, so ±80 indices always cover the window;
    // the arc-offset test below does the precise clipping.
    for (let k = -80; k <= 30; k += 1) {
      const j = (i + k + count) % count;
      let rel = cum[j] - cum[i];
      if (rel > length / 2) rel -= length;
      if (rel < -length / 2) rel += length;
      if (rel < -BACK || rel > AHEAD) continue;
      const c = Math.abs(curv[j]);
      if (c > max) max = c;
      sum += c;
    }
    if (max < bestMax - 1e-9 || (Math.abs(max - bestMax) <= 1e-9 && sum < bestSum)) {
      best = i;
      bestMax = max;
      bestSum = sum;
    }
  }
  return best;
}

export function buildTrack(def) {
  const sampled = resampleLoop(def.points, SAMPLE_STEP);
  const rawCurv = computeCurvature(sampled);
  // Rotate the loop so distance 0 sits on the straightest stretch (see
  // chooseStartIndex), then rebuild every arc-length table from the
  // rotated points so checkpoints, markers, grid and minimap all follow
  // the new anchor. The loop's shape is untouched — only its origin moves.
  const anchor = chooseStartIndex(sampled, cumulative(sampled), rawCurv);
  const pts = sampled.slice(anchor).concat(sampled.slice(0, anchor));
  const count = pts.length;
  const curv = new Float64Array(count);
  for (let i = 0; i < count; i += 1) curv[i] = rawCurv[(anchor + i) % count];
  const cum = cumulative(pts);
  const length = cum[count];

  // Racing line: shift toward the inside of corners, more on sharper ones.
  const line = pts.map((p, i) => {
    const ahead = pts[(i + 1) % count];
    const behind = pts[(i - 1 + count) % count];
    const hx = ahead[0] - behind[0];
    const hy = ahead[1] - behind[1];
    const hl = Math.hypot(hx, hy) || 1;
    const nx = -hy / hl;
    const ny = hx / hl;
    const shift = Math.max(-55, Math.min(55, -curv[i] * 26000));
    return [p[0] + nx * shift, p[1] + ny * shift];
  });

  // Ordered checkpoints, evenly spaced.
  const checkpointCount = Math.max(8, Math.floor(length / CHECKPOINT_SPACING));
  const checkpoints = [];
  for (let i = 0; i < checkpointCount; i += 1) checkpoints.push((i / checkpointCount) * length);

  // Brake markers: the three sharpest corners, 380 px before each apex.
  const peaks = [];
  for (let i = 0; i < count; i += 1) {
    const c = Math.abs(curv[i]);
    if (c > 0.0016) peaks.push({ i, c });
  }
  peaks.sort((a, b) => b.c - a.c);
  const markers = [];
  for (const peak of peaks) {
    const s = cum[peak.i];
    if (markers.every((m) => Math.abs(((m - s + length * 1.5) % length) - length / 2) > 700)) {
      markers.push((s - 380 + length) % length);
    }
    if (markers.length >= 3) break;
  }

  // World bounds for camera clamping and scenery scatter.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p[0]);
    minY = Math.min(minY, p[1]);
    maxX = Math.max(maxX, p[0]);
    maxY = Math.max(maxY, p[1]);
  }
  const pad = 420;
  const bounds = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };

  // Scenery: seeded trees and tyre stacks placed outside the asphalt.
  const rng = createRandom(def.name.length * 7919 + 13);
  const trees = [];
  const tyres = [];
  for (let i = 0; i < 260; i += 1) {
    const x = randomRange(rng, bounds.minX + 60, bounds.maxX - 60);
    const y = randomRange(rng, bounds.minY + 60, bounds.maxY - 60);
    const near = nearestDistance(pts, cum, x, y, 0);
    if (near.d > def.width / 2 + 90 && near.d < 900) {
      trees.push({ x, y, r: randomRange(rng, 16, 30), shade: rng() });
    }
  }
  for (const m of markers) {
    const p = pointAt(pts, cum, length, m + 420);
    const q = pointAt(pts, cum, length, m + 430);
    const hx = q[0] - p[0];
    const hy = q[1] - p[1];
    const hl = Math.hypot(hx, hy) || 1;
    const side = curv[indexAt(pts, cum, length, m + 420)] >= 0 ? 1 : -1;
    const nx = (-hy / hl) * side;
    const ny = (hx / hl) * side;
    for (let k = 0; k < 3; k += 1) {
      tyres.push({ x: p[0] + nx * (def.width / 2 + 34 + k * 4), y: p[1] + ny * (def.width / 2 + 34 + k * 4) });
    }
  }

  const track = {
    ...def,
    pts,
    cum,
    length,
    curv,
    line,
    checkpoints,
    checkpointCount,
    markers,
    bounds,
    trees,
    tyres,
  };
  return track;
}

function indexAt(pts, cum, length, s) {
  const wrapped = ((s % length) + length) % length;
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= wrapped) lo = mid + 1;
    else hi = mid;
  }
  return Math.max(0, lo - 1) % pts.length;
}

// Point on the centreline at arc distance s (wraps).
export function pointAt(pts, cum, length, s) {
  const wrapped = ((s % length) + length) % length;
  const i = indexAt(pts, cum, length, wrapped);
  const j = (i + 1) % pts.length;
  const segLen = cum[i + 1] - cum[i] || 1;
  const t = (wrapped - cum[i]) / segLen;
  return [pts[i][0] + (pts[j][0] - pts[i][0]) * t, pts[i][1] + (pts[j][1] - pts[i][1]) * t];
}

export function headingAt(pts, cum, length, s) {
  const a = pointAt(pts, cum, length, s - 6);
  const b = pointAt(pts, cum, length, s + 6);
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

export function curvatureAt(track, s) {
  // Clamp: the resampled spline can carry a kink at a control-point join
  // whose curvature spikes to a 30 px radius — a phantom corner the AI
  // would brake for and the shot scorer would chase. Real corners top out
  // near 0.012 (an ~85 px radius hairpin).
  return Math.min(0.012, track.curv[indexAt(track.pts, track.cum, track.length, s)]);
}

// Full scan (used once per car to seed the hint, and when a car is far off).
export function nearestDistance(pts, cum, x, y, hintS) {
  let best = Infinity;
  let bestI = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const dx = pts[i][0] - x;
    const dy = pts[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      bestI = i;
    }
  }
  void hintS;
  return { d: Math.sqrt(best), s: cum[bestI], i: bestI };
}

// Fast local search around the car's last known arc position. The window is
// deliberately narrow (±28 samples, ~224 px along the track): on a folding
// track like the Volta bolt the neighbouring leg can sit 230 px away in
// space, and a wide window would snap the car onto the wrong leg mid-corner
// and wedge it against the wall between them. A car moves ~11 px a step, so
// the narrow window always contains its true position; only a car thrown far
// off the track falls back to a full scan.
export function nearestNear(track, x, y, hintS) {
  const { pts, cum, length } = track;
  const count = pts.length;
  let centre = indexAt(pts, cum, length, hintS);
  let best = Infinity;
  let bestI = centre;
  const window = 28;
  for (let k = -window; k <= window; k += 1) {
    const i = (centre + k + count) % count;
    const dx = pts[i][0] - x;
    const dy = pts[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < best) {
      best = d;
      bestI = i;
    }
  }
  if (best > 420 * 420) return nearestDistance(pts, cum, x, y, hintS);
  return { d: Math.sqrt(best), s: cum[bestI], i: bestI };
}

export function buildAllTracks() {
  return TRACK_DEFS.map(buildTrack);
}

export function gridSlot(track, index) {
  const row = Math.floor(index / 2);
  const col = index % 2;
  const s = -46 - row * 78;
  const lateral = col === 0 ? -58 : 58;
  const p = pointAt(track.pts, track.cum, track.length, s);
  const h = headingAt(track.pts, track.cum, track.length, s);
  const nx = -Math.sin(h);
  const ny = Math.cos(h);
  return { x: p[0] + nx * lateral, y: p[1] + ny * lateral, angle: h, s };
}
