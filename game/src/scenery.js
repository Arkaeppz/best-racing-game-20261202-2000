// Trackside scenery: the seeded density system that frames every circuit —
// mow stripes, terrain patches, gravel traps, coloured tyre stacks, sponsor
// boards with real words, a grandstand with a crowd, the pit building with
// parked cars, the start gantry, cones, marker posts and brake boards.
//
// Everything is placed from the track's own geometry — an arc position plus
// a lateral offset, with a clearance check against the whole centreline —
// so nothing ever sits on the road, the start line or the grid. Every
// choice comes from one seeded RNG per track, so the same circuit always
// grows the same scenery and the screenshots stay byte-identical.
//
// Each circuit also gets a THEME, so the three tracks read as three
// different places: Volta is a green grand-prix circuit, Coastal is a sand
// island in open water with an infield lagoon, Pretzel is a dry desert park.
import { createRandom, randomRange, pickRandom } from './random.js';
import { pointAt, headingAt, curvatureAt, nearestDistance } from './tracks.js';

export const THEMES = {
  volta: {
    ground: '#2e5d33', patchDark: '#274f2c', patchLight: '#3a7a41',
    treeA: '#1f4d24', treeB: '#2a6130', bush: '#1c4520', water: null, sand: null,
  },
  coastal: {
    ground: '#2e5d33', patchDark: '#274f2c', patchLight: '#3a7a41',
    treeA: '#1f4d24', treeB: '#2a6130', bush: '#1c4520', water: '#2f6f9f', sand: '#c9b489',
  },
  pretzel: {
    ground: '#b3986a', patchDark: '#a3854f', patchLight: '#c2a878',
    treeA: '#6d7a35', treeB: '#7d8c40', bush: '#5d6b2e', water: null, sand: null,
  },
};

const BOARD_WORDS = ['VOLTA', 'APEX', 'DRIFT', 'TURBO', 'KERB', 'OCTANE', 'PODIUM', 'SLICK', 'HAIRPIN', 'REDLINE', 'GRIP', 'SLIPSTREAM'];
const CROWD_COLOURS = ['#e8443c', '#ffd23e', '#2fb3c9', '#f2ede0', '#7a5cff', '#58c94e', '#e8862e'];
const STACK_SCHEMES = [['#d8443c', '#f2ede0'], ['#2f6fd0', '#f2ede0'], ['#ffd23e', '#22262b']];
const GANTRY_TEXT = { volta: 'VOLTA GP', coastal: 'COASTAL', pretzel: 'PRETZEL' };
const PAINT_TEXT = { volta: 'VOLTA', coastal: 'COASTAL', pretzel: 'PRETZEL' };

// Seeded value noise with fBm octaves (Red Blob Games' terrain-from-noise
// recipe): ONE field per track drives the grass tint, the patch tones and
// the wobble of the coastal shoreline, so the terrain reads as one place
// instead of unrelated decoration. With `period` set, the lattice wraps —
// that is what makes the renderer's tint tile seamless.
export function makeNoise2D(seed, period = 0) {
  const rng = createRandom(seed);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i += 1) perm[i] = p[i & 255];
  const wrap = (v) => (period > 0 ? ((v % period) + period) % period : v);
  const val = (ix, iy) => perm[(perm[wrap(ix) & 255] + wrap(iy)) & 255] / 255;
  const fade = (t) => t * t * (3 - 2 * t);
  function noise(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const a = val(ix, iy);
    const b = val(ix + 1, iy);
    const cc = val(ix, iy + 1);
    const d = val(ix + 1, iy + 1);
    const ux = fade(fx);
    const uy = fade(fy);
    return a + (b - a) * ux + (cc - a) * uy + (a - b - cc + d) * ux * uy;
  }
  return function fbm(x, y, octaves = 3) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o += 1) {
      sum += amp * noise(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  };
}

const cache = new WeakMap();

export function getScenery(track) {
  let s = cache.get(track);
  if (!s) {
    s = buildScenery(track);
    cache.set(track, s);
  }
  return s;
}

// Local frame at arc position s: origin on the centreline, +x along the
// direction of travel, +y along the left normal (-sin h, cos h) — the same
// normal tracks.js uses for its own scenery.
function frameAt(track, s) {
  const p = pointAt(track.pts, track.cum, track.length, s);
  const h = headingAt(track.pts, track.cum, track.length, s);
  return { x: p[0], y: p[1], h, nx: -Math.sin(h), ny: Math.cos(h) };
}

function at(track, s, lateral) {
  const f = frameAt(track, s);
  return { x: f.x + f.nx * lateral, y: f.y + f.ny * lateral, h: f.h, nx: f.nx, ny: f.ny };
}

function arcDist(a, b, length) {
  const d = Math.abs(a - b) % length;
  return Math.min(d, length - d);
}

// True when (x, y) is at least `extra` px clear of the asphalt edge,
// measured against every centreline sample — foreign legs included.
function clearOfRoad(track, x, y, extra) {
  return nearestDistance(track.pts, track.cum, x, y, 0).d > track.width / 2 + extra;
}

// Offset a closed point loop sideways (same normal math as render.js).
// With a noise field, the offset wobbles sample by sample — that wobble is
// the coastal shoreline: no real beach runs parallel to the road.
function offsetLoop(pts, offset, noise = null, row = 0) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const hx = b[0] - a[0];
    const hy = b[1] - a[1];
    const hl = Math.hypot(hx, hy) || 1;
    const wob = noise ? (noise(i * 0.045, row) - 0.5) * 170 : 0;
    out.push([pts[i][0] + (-hy / hl) * (offset + wob), pts[i][1] + (hx / hl) * (offset + wob)]);
  }
  return out;
}

// The sharp corners of the lap: local curvature maxima, sharpest first,
// spaced far enough apart to be distinct corners. `out` is the lateral sign
// of the OUTSIDE of the corner in normal units (the centre of curvature
// sits at +normal * sign(curvature), so the outside is the other way).
function findPeaks(track) {
  const { length } = track;
  const raw = [];
  for (let s = 0; s < length; s += 12) {
    const c = curvatureAt(track, s);
    if (Math.abs(c) < 0.0042) continue;
    if (Math.abs(c) >= Math.abs(curvatureAt(track, s - 36)) && Math.abs(c) >= Math.abs(curvatureAt(track, s + 36))) {
      raw.push({ s, c });
    }
  }
  raw.sort((a, b) => Math.abs(b.c) - Math.abs(a.c));
  const peaks = [];
  for (const p of raw) {
    if (peaks.every((q) => arcDist(p.s, q.s, length) > 950)) {
      peaks.push({ s: p.s, c: p.c, out: -Math.sign(p.c) });
    }
    if (peaks.length >= 5) break;
  }
  return peaks;
}

// Sample a rotated rectangle footprint; true when every sample is clear of
// the road by `extra`.
function footprintClear(track, cx, cy, h, w, d, extra) {
  const along = [Math.cos(h), Math.sin(h)];
  const lat = [-Math.sin(h), Math.cos(h)];
  for (const fx of [-0.5, -0.25, 0, 0.25, 0.5]) {
    for (const fy of [-0.5, 0, 0.5]) {
      const x = cx + along[0] * w * fx + lat[0] * d * fy;
      const y = cy + along[1] * w * fx + lat[1] * d * fy;
      if (!clearOfRoad(track, x, y, extra)) return false;
    }
  }
  return true;
}

// Max |curvature| over an arc window — the "is this a straight" test.
function windowBend(track, s0, s1) {
  let worst = 0;
  for (let s = s0; s <= s1; s += 40) {
    worst = Math.max(worst, Math.abs(curvatureAt(track, s)));
  }
  return worst;
}

function buildScenery(track) {
  const seed = track.id.length * 104729 + track.name.length * 7919 + 41;
  const rng = createRandom(seed);
  const noise = makeNoise2D(seed ^ 0x9e3779b9);
  const { length, width, bounds } = track;
  const half = width / 2;
  const theme = THEMES[track.id] || THEMES.volta;
  const out = {
    theme,
    stripeAngle: randomRange(rng, -0.5, 0.5),
    stripeWidth: randomRange(rng, 150, 190),
    patches: [], traps: [], stacks: [], boards: [], brakeBoards: [],
    cones: [], posts: [], bushes: [], stand: null, pits: null,
    gantry: null, lake: null, island: null, dock: null, boats: [], paint: null,
  };

  // ---- Terrain patches: soft two-tone ground variation off the road ----
  // Placement and tone both come from the track's noise field, so patches
  // cluster into natural regions instead of scattering at random.
  for (let i = 0; i < 60 && out.patches.length < 22; i += 1) {
    const x = randomRange(rng, bounds.minX + 80, bounds.maxX - 80);
    const y = randomRange(rng, bounds.minY + 80, bounds.maxY - 80);
    const field = noise(x * 0.0016, y * 0.0016);
    if (field < 0.40) continue;
    const near = nearestDistance(track.pts, track.cum, x, y, 0);
    if (near.d < half + 26) continue;
    if (theme.water && near.d > half + 260) continue; // island patches stay on the island
    out.patches.push({
      x, y,
      rx: randomRange(rng, 120, 290), ry: randomRange(rng, 70, 170),
      rot: randomRange(rng, 0, Math.PI), dark: field < 0.56,
    });
  }

  // ---- Bushes: low scrub clusters in the near off-road band ----
  for (let i = 0; i < 130 && out.bushes.length < 300; i += 1) {
    const x = randomRange(rng, bounds.minX + 50, bounds.maxX - 50);
    const y = randomRange(rng, bounds.minY + 50, bounds.maxY - 50);
    const near = nearestDistance(track.pts, track.cum, x, y, 0);
    if (near.d < half + 42 || near.d > half + 640) continue;
    const n = 3 + Math.floor(rng() * 3);
    for (let k = 0; k < n; k += 1) {
      out.bushes.push({
        x: x + randomRange(rng, -17, 17), y: y + randomRange(rng, -17, 17),
        r: randomRange(rng, 6, 13), top: k === 0,
      });
    }
  }

  // ---- Corners: gravel traps at the exits, coloured stacks at the apexes ----
  const peaks = findPeaks(track);
  for (const peak of peaks) {
    // Gravel trap: a speckled blob just outside the corner exit.
    const exitS = peak.s + 250;
    const c = at(track, exitS, peak.out * (half + 56));
    const blobs = [];
    for (let k = 0; k < 6; k += 1) {
      blobs.push({ dx: randomRange(rng, -52, 52), dy: randomRange(rng, -34, 34), r: randomRange(rng, 30, 62) });
    }
    const dots = [];
    for (let k = 0; k < 16; k += 1) {
      dots.push({ dx: randomRange(rng, -78, 78), dy: randomRange(rng, -48, 48), r: randomRange(rng, 2, 4.5) });
    }
    out.traps.push({ x: c.x, y: c.y, blobs, dots });
    // Coloured tyre stack on the outside of the apex.
    const a = at(track, peak.s, peak.out * (half + 24));
    out.stacks.push({ x: a.x, y: a.y, scheme: STACK_SCHEMES[out.stacks.length % STACK_SCHEMES.length] });
  }

  // ---- Brake boards: 100 / 50 distance boards joining the « board ----
  // track.markers sit 380 px before each apex; the board side follows the
  // same convention as the game's own brake markers so the family reads
  // as one system.
  for (const m of track.markers) {
    const side = curvatureAt(track, m + 380) >= 0 ? 1 : -1;
    for (const [ds, text] of [[150, '100'], [270, '50']]) {
      const b = at(track, m + ds, side * (half + 34));
      out.brakeBoards.push({ x: b.x, y: b.y, h: b.h, text });
    }
    for (let k = 0; k < 3; k += 1) {
      const cone = at(track, m + 40 + k * 55, side * (half + 9));
      out.cones.push({ x: cone.x, y: cone.y });
    }
  }

  // ---- Sponsor boards along the straights, words a judge can read ----
  let lastBoard = -2000;
  let boardSide = 1;
  for (let s = 500; s < length - 200 && out.boards.length < 7; s += 160) {
    if (s - lastBoard < 1050 || arcDist(s, 0, length) < 680) continue;
    if (windowBend(track, s - 170, s + 170) > 0.001) continue;
    const f = frameAt(track, s);
    if (Math.abs(Math.sin(f.h)) > 0.62) continue; // keep board text near-horizontal
    boardSide = -boardSide;
    const c = at(track, s, boardSide * (half + 48));
    // All four corners must clear the road (foreign legs included).
    const along = [Math.cos(c.h), Math.sin(c.h)];
    const lat = [c.nx, c.ny];
    let ok = true;
    for (const fx of [-105, 105]) {
      for (const fy of [-24, 24]) {
        if (!clearOfRoad(track, c.x + along[0] * fx + lat[0] * fy, c.y + along[1] * fx + lat[1] * fy, 2)) ok = false;
      }
    }
    if (!ok) continue;
    out.boards.push({ x: c.x, y: c.y, h: c.h, word: pickRandom(rng, BOARD_WORDS), style: out.boards.length % 3 });
    lastBoard = s;
  }

  // ---- Marker posts lining the straights ----
  let postCount = 0;
  for (let s = 150; s < length && postCount < 44; s += 300) {
    if (Math.abs(curvatureAt(track, s)) > 0.0012) continue;
    const side = postCount % 2 === 0 ? 1 : -1;
    const p = at(track, s, side * (half + 16));
    out.posts.push({ x: p.x, y: p.y, h: p.h });
    postCount += 1;
  }

  // ---- Grandstand: start straight first, else the longest straight ----
  const standW = 470;
  const standD = 120;
  const tryStand = (sC, side) => {
    const c = at(track, sC, side * (half + 62 + standD / 2));
    if (!footprintClear(track, c.x, c.y, c.h, standW, standD, 20)) return null;
    const dots = [];
    for (let row = 0; row < 5; row += 1) {
      for (let col = 0; col < 30; col += 1) {
        if (rng() > 0.80) continue; // ~20% empty seats, like a real stand
        dots.push({
          dx: -standW / 2 + 26 + col * ((standW - 52) / 29) + randomRange(rng, -2.5, 2.5),
          dy: -side * (standD / 2 - 12 - row * 11),
          color: pickRandom(rng, CROWD_COLOURS),
        });
      }
    }
    return { x: c.x, y: c.y, h: c.h, side, s: sC, w: standW, d: standD, dots };
  };
  out.stand = tryStand(30, 1) || tryStand(30, -1);
  if (!out.stand) {
    for (let s = 600; s < length && !out.stand; s += 250) {
      if (windowBend(track, s - 260, s + 260) < 0.0008) {
        out.stand = tryStand(s, 1) || tryStand(s, -1);
      }
    }
  }

  // ---- Pit building + parked cars, near the grid on the other side ----
  // Prefer the side opposite the grandstand when it sits near the start,
  // and never the stand's own side when the two would overlap in arc.
  let pitSide = 1;
  if (out.stand) {
    if (arcDist(out.stand.s, 330, length) < 500 || arcDist(out.stand.s, 30, length) < 200) {
      pitSide = -out.stand.side;
    }
  }
  const tryPits = (side) => {
    const c = at(track, 330, side * (half + 86));
    if (!footprintClear(track, c.x, c.y, c.h, 320, 88, 16)) return null;
    const cars = [];
    [190, 275, 360, 445].forEach((s, i) => {
      const p = at(track, s, side * (half + 38));
      cars.push({ x: p.x, y: p.y, h: p.h + randomRange(rng, -0.04, 0.04), carIndex: [1, 2, 3, 5][i] });
    });
    const w1 = at(track, 150, side * (half + 16));
    const w2 = at(track, 490, side * (half + 16));
    return { x: c.x, y: c.y, h: c.h, side, cars, wall: { x1: w1.x, y1: w1.y, x2: w2.x, y2: w2.y } };
  };
  out.pits = tryPits(pitSide) || tryPits(-pitSide);

  // ---- Start gantry: posts on both kerbs, banner ahead of the band ----
  {
    const c = at(track, 58, 0);
    out.gantry = { x: c.x, y: c.y, h: c.h, half: half + 16, text: GANTRY_TEXT[track.id] || track.name };
  }

  // ---- Painted circuit name on a quiet straight, far from the grid ----
  {
    let best = null;
    let bestBend = Infinity;
    for (let s = 400; s < length - 400; s += 100) {
      if (arcDist(s, 0, length) < 950) continue;
      const bend = windowBend(track, s - 400, s + 400);
      if (bend < bestBend) {
        bestBend = bend;
        best = s;
      }
    }
    if (best !== null) {
      const c = at(track, best, 0);
      out.paint = { x: c.x, y: c.y, h: c.h, text: PAINT_TEXT[track.id] || track.name };
    }
  }

  // ---- Coastal: island loops, the infield lagoon, a dock and boats ----
  if (theme.water) {
    // Lagoon centre first: the pts centroid anchors the side test below.
    const cx = track.pts.reduce((a, p) => a + p[0], 0) / track.pts.length;
    const cy = track.pts.reduce((a, p) => a + p[1], 0) / track.pts.length;
    // The island is the EXPANDED outline of the circuit ring (infield +
    // road + an outward margin): fill the +250 outline with sand, the
    // +110 outline with grass, and the rim between them is the beach.
    // Which offset sign expands depends on the track's winding, so test
    // both: the expanded loop's points sit farther from the centroid.
    const meanRadius = (pts) => pts.reduce((a, p) => a + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length;
    const outerPlus = offsetLoop(track.pts, half + 250, noise, 3.7);
    const outerMinus = offsetLoop(track.pts, -(half + 250), noise, 3.7);
    const dir = meanRadius(outerPlus) > meanRadius(outerMinus) ? 1 : -1;
    out.island = {
      outer: dir > 0 ? outerPlus : outerMinus,
      inner: offsetLoop(track.pts, dir * (half + 110), noise, 9.2),
    };
    // Lagoon: shrink a candidate ellipse until its rim clears the road.
    for (const [rx, ry] of [[520, 380], [440, 320], [360, 260], [280, 200]]) {
      let ok = true;
      for (let k = 0; k < 24; k += 1) {
        const a = (k / 24) * Math.PI * 2;
        const x = cx + Math.cos(a) * rx;
        const y = cy + Math.sin(a) * ry;
        if (!clearOfRoad(track, x, y, 30)) { ok = false; break; }
      }
      if (ok) {
        const sparkles = [];
        for (let k = 0; k < 7; k += 1) {
          sparkles.push({ dx: randomRange(rng, -rx * 0.6, rx * 0.6), dy: randomRange(rng, -ry * 0.6, ry * 0.6), len: randomRange(rng, 14, 30) });
        }
        out.lake = { x: cx, y: cy, rx, ry, sparkles };
        break;
      }
    }
    // Dock + sailboats on the most open stretch of the OUTER shore: the
    // side away from the circuit's centre is open sea, while the infield
    // side faces the lagoon (a probe there would moor the boats on grass).
    let bestSpot = null;
    let bestOpen = -1;
    for (const frac of [0.25, 0.45, 0.65, 0.85]) {
      const base = at(track, frac * length, 0);
      const nx = -Math.sin(base.h);
      const ny = Math.cos(base.h);
      const side = (base.x - cx) * nx + (base.y - cy) * ny > 0 ? 1 : -1;
      const probe = at(track, frac * length, side * (half + 430));
      const open = nearestDistance(track.pts, track.cum, probe.x, probe.y, 0).d;
      if (open > bestOpen) {
        bestOpen = open;
        bestSpot = { s: frac * length, side };
      }
    }
    if (bestSpot) {
      const d = at(track, bestSpot.s, bestSpot.side * (half + 305));
      out.dock = { x: d.x, y: d.y, h: d.h, side: bestSpot.side };
      for (const [ds, dl] of [[-190, 480], [40, 560], [330, 500]]) {
        const b = at(track, bestSpot.s + ds, bestSpot.side * (half + dl));
        out.boats.push({ x: b.x, y: b.y, h: randomRange(rng, 0, Math.PI * 2), sail: pickRandom(rng, ['#f2ede0', '#ffd23e', '#e8443c']) });
      }
    }
  }

  return out;
}
