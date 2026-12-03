// World renderer: grass, asphalt, kerbs, start line, brake markers, trees,
// tyre stacks, skid marks, smoke, sparks, the six car silhouettes and the
// speed streaks. Everything is drawn from the live race state — the
// screenshots are the game, not a mock-up.
//
// The static world (ground, road, and the whole trackside scenery system)
// is baked once per track into an offscreen canvas at 0.75 scale; a frame
// is then one drawImage plus the dynamic layer (skids, smoke, sparks,
// cars). The bake is seeded end to end, so frames stay byte-identical.
import { VIEW_W, VIEW_H, PALETTE, CAR_LENGTH, CAR_WIDTH } from './config.js';
import { CARS } from './race-state.js';
import { pointAt, headingAt } from './tracks.js';
import { getScenery, makeNoise2D } from './scenery.js';
import { drawHUD } from './hud.js';

// Car silhouettes, drawn pointing +x. Six bodies, six different shapes.
const BODIES = {
  wedge: [[23, 0], [15, -10], [-14, -12], [-21, -8], [-21, 8], [-14, 12], [15, 10]],
  coupe: [[20, -6], [22, 0], [20, 6], [12, 11], [-14, 12], [-20, 8], [-20, -8], [-14, -12], [12, -11]],
  round: [[18, -4], [20, 0], [18, 4], [10, 11], [-12, 12], [-20, 6], [-20, -6], [-12, -12], [10, -11]],
  boxy: [[22, -10], [22, 10], [-20, 11], [-22, 9], [-22, -9], [-20, -11]],
  long: [[28, -5], [30, 0], [28, 5], [16, 10], [-18, 11], [-24, 7], [-24, -7], [-18, -11], [16, -10]],
  kart: [[18, -8], [18, 8], [-16, 9], [-18, 7], [-18, -7], [-16, -9]],
};

export function drawCarShape(ctx, stats, scale = 1) {
  const body = BODIES[stats.body] || BODIES.coupe;
  const w = stats.body === 'kart' ? 0.82 : 1;
  ctx.save();
  ctx.scale(scale * w, scale);
  // Wheels.
  ctx.fillStyle = '#15181c';
  const wl = CAR_LENGTH * 0.32;
  const ww = 7;
  ctx.fillRect(wl - 4, -CAR_WIDTH / 2 - 2, 12, ww);
  ctx.fillRect(wl - 4, CAR_WIDTH / 2 - 5, 12, ww);
  ctx.fillRect(-wl - 8, -CAR_WIDTH / 2 - 2, 12, ww);
  ctx.fillRect(-wl - 8, CAR_WIDTH / 2 - 5, 12, ww);
  // Body.
  ctx.beginPath();
  body.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = stats.color;
  ctx.fill();
  ctx.strokeStyle = stats.dark;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Windshield + roof.
  ctx.fillStyle = 'rgba(18,24,32,0.85)';
  ctx.beginPath();
  ctx.moveTo(6, -8);
  ctx.lineTo(12, 0);
  ctx.lineTo(6, 8);
  ctx.lineTo(-4, 7);
  ctx.lineTo(-4, -7);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = stats.dark;
  ctx.fillRect(-14, -7, 8, 14);
  // Spoiler.
  ctx.fillStyle = stats.dark;
  ctx.fillRect(-CAR_LENGTH / 2 - 1, -13, 4, 26);
  // Headlights.
  ctx.fillStyle = '#fff6c8';
  ctx.fillRect(CAR_LENGTH / 2 - 4, -9, 3, 4);
  ctx.fillRect(CAR_LENGTH / 2 - 4, 5, 3, 4);
  ctx.restore();
}

export function drawCar(ctx, car, isPlayer) {
  ctx.save();
  ctx.translate(car.x, car.y);
  // Soft shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(2, 4, CAR_LENGTH * 0.55, CAR_WIDTH * 0.55, car.angle, 0, Math.PI * 2);
  ctx.fill();
  ctx.rotate(car.angle);
  drawCarShape(ctx, car.stats, 1);
  ctx.restore();
  if (isPlayer) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, CAR_LENGTH * 0.62, CAR_WIDTH * 0.72, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  // Drift boost flame.
  if (car.driftBoost > 0) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(88,201,78,0.85)';
    ctx.beginPath();
    ctx.moveTo(-CAR_LENGTH / 2 - 2, -6);
    ctx.lineTo(-CAR_LENGTH / 2 - 16, 0);
    ctx.lineTo(-CAR_LENGTH / 2 - 2, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function trackPath(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
}

function offsetPoints(pts, offset) {
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const a = pts[(i - 1 + n) % n];
    const b = pts[(i + 1) % n];
    const hx = b[0] - a[0];
    const hy = b[1] - a[1];
    const hl = Math.hypot(hx, hy) || 1;
    out.push([pts[i][0] + (-hy / hl) * offset, pts[i][1] + (hx / hl) * offset]);
  }
  return out;
}

function strokePolyline(ctx, pts, width, color, dash = null) {
  ctx.save();
  if (dash) ctx.setLineDash(dash);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawStartLine(ctx, track) {
  const p = pointAt(track.pts, track.cum, track.length, 0);
  const h = headingAt(track.pts, track.cum, track.length, 0);
  const half = track.width / 2;
  // Local frame after rotate(h): +X is the direction of travel, +Y runs
  // across the track. A start/finish band is long ACROSS the road — kerb to
  // kerb, perpendicular to travel — and thin along it: 8 checkers span the
  // full track width on the across axis, 2 rows run along the travel axis.
  const cols = 8; // checkers across the track
  const rows = 2; // checker rows along the direction of travel
  const cellAcross = (half * 2) / cols;
  const cellAlong = 15;
  ctx.save();
  ctx.translate(p[0], p[1]);
  ctx.rotate(h);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f2f2f2' : '#141414';
      ctx.fillRect(-cellAlong + r * cellAlong, -half + c * cellAcross, cellAlong, cellAcross);
    }
  }
  ctx.restore();
}

function drawBrakeMarkers(ctx, track) {
  for (const m of track.markers) {
    const p = pointAt(track.pts, track.cum, track.length, m);
    const h = headingAt(track.pts, track.cum, track.length, m);
    const nx = -Math.sin(h);
    const ny = Math.cos(h);
    // Outside of the corner.
    const i = track.cum.findIndex((c) => c >= m);
    const side = track.curv[Math.max(0, i - 1)] >= 0 ? 1 : -1;
    const bx = p[0] + nx * side * (track.width / 2 + 42);
    const by = p[1] + ny * side * (track.width / 2 + 42);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(h + Math.PI / 2);
    ctx.fillStyle = '#f2c94c';
    ctx.fillRect(-26, -16, 52, 32);
    ctx.strokeStyle = '#141414';
    ctx.lineWidth = 3;
    ctx.strokeRect(-26, -16, 52, 32);
    ctx.fillStyle = '#141414';
    ctx.font = '800 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('« «', 0, 1);
    ctx.restore();
  }
  ctx.textBaseline = 'alphabetic';
}

function drawKerbs(ctx, track) {
  const half = track.width / 2;
  const outer = offsetPoints(track.pts, half + 8);
  const n = track.pts.length;
  for (let i = 0; i < n; i += 1) {
    if (Math.abs(track.curv[i]) < 0.0016) continue;
    const j = (i + 1) % n;
    ctx.strokeStyle = Math.floor(i / 3) % 2 === 0 ? PALETTE.kerbRed : PALETTE.kerbWhite;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(outer[i][0], outer[i][1]);
    ctx.lineTo(outer[j][0], outer[j][1]);
    ctx.stroke();
  }
}

// ---- Static layer bake ----

// One radial-gradient blob sprite, pre-rendered once and drawn under
// every tree, stand and building — soft shadows without shadowBlur.
let shadowSprite = null;
function blobShadow(c, x, y, rx, ry) {
  if (!shadowSprite) {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 128;
    const g = cv.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    shadowSprite = cv;
  }
  c.drawImage(shadowSprite, x - rx, y - ry, rx * 2, ry * 2);
}

// A seamless fBm tint tile (the lattice wraps at 8 cells): light and dark
// mottling from the same noise family that placed the scenery, so the
// ground reads as one continuous terrain instead of a flat fill.
function makeTintTile(track) {
  const S = 256;
  const period = 8;
  const noise = makeNoise2D((track.id.length * 31337 + 7) ^ 0x51ab, period);
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const c = cv.getContext('2d');
  const img = c.createImageData(S, S);
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const v = noise((x / S) * period, (y / S) * period);
      const d = (v - 0.5) * 2;
      const idx = (y * S + x) * 4;
      img.data[idx] = d >= 0 ? 255 : 0;
      img.data[idx + 1] = d >= 0 ? 255 : 0;
      img.data[idx + 2] = d >= 0 ? 240 : 10;
      img.data[idx + 3] = Math.abs(d) * 34;
    }
  }
  c.putImageData(img, 0, 0);
  return cv;
}

function applyTint(c, track) {
  const b = track.bounds;
  const pat = c.createPattern(makeTintTile(track), 'repeat');
  if (!pat) return;
  c.fillStyle = pat;
  c.fillRect(
    b.minX - STATIC_PAD, b.minY - STATIC_PAD,
    b.maxX - b.minX + STATIC_PAD * 2, b.maxY - b.minY + STATIC_PAD * 2,
  );
}

function pathFromPoints(c, pts) {
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
}

// Ray-cast point-in-polygon, used on the coastal track to keep trees and
// bushes on the island (their placement only knows the road, not the sea).
function pointInPolygon(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Mow stripes: alternating bands anchored to the world (rotated about the
// bounds centre, which never moves), clipped by the caller to the land.
function drawStripes(c, track, scenery) {
  const b = track.bounds;
  c.save();
  c.translate((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
  c.rotate(scenery.stripeAngle);
  const D = 5600;
  const w = scenery.stripeWidth;
  for (let x = -D, k = 0; x < D; x += w, k += 1) {
    c.fillStyle = k % 2 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.09)';
    c.fillRect(x, -D, w, D * 2);
  }
  c.restore();
}

function drawTrap(c, t) {
  c.fillStyle = PALETTE.gravel;
  for (const b of t.blobs) {
    c.beginPath();
    c.arc(t.x + b.dx, t.y + b.dy, b.r, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = PALETTE.gravelDot;
  for (const d of t.dots) {
    c.beginPath();
    c.arc(t.x + d.dx, t.y + d.dy, d.r, 0, Math.PI * 2);
    c.fill();
  }
}

function drawStack(c, s) {
  blobShadow(c, s.x, s.y + 5, 27, 15);
  const [main, alt] = s.scheme;
  const rings = [[0, 0, 15, main], [-5, -11, 12.5, alt], [4, -21, 10, main]];
  for (const [dx, dy, r, col] of rings) {
    c.fillStyle = col;
    c.beginPath();
    c.arc(s.x + dx, s.y + dy, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.beginPath();
    c.arc(s.x + dx, s.y + dy, r * 0.45, 0, Math.PI * 2);
    c.fill();
  }
}

const BOARD_STYLES = [
  { bg: '#17202b', fg: '#ffffff', edge: '#ffd23e' },
  { bg: '#ffd23e', fg: '#17202b', edge: '#17202b' },
  { bg: '#f2ede0', fg: '#c22f27', edge: '#17202b' },
];

function drawBoard(c, board) {
  const st = BOARD_STYLES[board.style];
  c.save();
  c.translate(board.x, board.y);
  c.rotate(board.h);
  if (Math.cos(board.h) < 0) c.rotate(Math.PI);
  blobShadow(c, 6, 16, 112, 15);
  c.fillStyle = '#3a3f45';
  c.fillRect(-84, 8, 8, 22);
  c.fillRect(76, 8, 8, 22);
  c.fillStyle = st.bg;
  c.fillRect(-105, -24, 210, 48);
  c.strokeStyle = st.edge;
  c.lineWidth = 3;
  c.strokeRect(-105, -24, 210, 48);
  c.fillStyle = st.fg;
  c.font = '800 29px system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(board.word, 0, 1);
  c.restore();
  c.textBaseline = 'alphabetic';
}

function drawBrakeBoard(c, bb) {
  c.save();
  c.translate(bb.x, bb.y);
  c.rotate(bb.h + Math.PI / 2);
  c.fillStyle = '#f2ede0';
  c.fillRect(-27, -18, 54, 36);
  c.strokeStyle = '#c22f27';
  c.lineWidth = 4;
  c.strokeRect(-27, -18, 54, 36);
  c.fillStyle = '#17202b';
  c.font = '800 24px system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(bb.text, 0, 1);
  c.restore();
  c.textBaseline = 'alphabetic';
}

function drawCone(c, cone) {
  c.fillStyle = '#e86a2e';
  c.beginPath();
  c.moveTo(cone.x, cone.y - 10);
  c.lineTo(cone.x + 8, cone.y + 7);
  c.lineTo(cone.x - 8, cone.y + 7);
  c.closePath();
  c.fill();
  c.fillStyle = '#f2ede0';
  c.fillRect(cone.x - 5.5, cone.y - 1, 11, 3.5);
}

function drawPost(c, post) {
  c.save();
  c.translate(post.x, post.y);
  c.rotate(post.h);
  c.fillStyle = '#e8e6da';
  c.fillRect(-3, -8, 6, 16);
  c.fillStyle = '#d8443c';
  c.fillRect(-3, -8, 6, 6);
  c.restore();
}

function drawGantry(c, g) {
  c.save();
  c.translate(g.x, g.y);
  c.rotate(g.h);
  // Posts on both kerbs.
  c.fillStyle = '#2b3442';
  c.fillRect(-7, -g.half - 12, 14, 24);
  c.fillRect(-7, g.half - 12, 14, 24);
  // Banner across the road, ahead of the start band (never over it).
  c.fillStyle = PALETTE.boardNavy;
  c.fillRect(-17, -g.half - 12, 34, (g.half + 12) * 2);
  c.strokeStyle = PALETTE.hudAccent;
  c.lineWidth = 3;
  c.strokeRect(-17, -g.half - 12, 34, (g.half + 12) * 2);
  c.rotate(Math.PI / 2);
  if (Math.cos(g.h) < 0) c.rotate(Math.PI);
  c.fillStyle = '#ffffff';
  c.font = '800 25px system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(g.text, 0, 0, g.half * 2 - 16);
  c.restore();
  c.textBaseline = 'alphabetic';
}

function drawStand(c, stand) {
  c.save();
  c.translate(stand.x, stand.y);
  c.rotate(stand.h);
  blobShadow(c, 10, 12, stand.w / 2, stand.d / 2);
  // Concrete base + tiered bench block.
  c.fillStyle = PALETTE.concrete;
  c.fillRect(-stand.w / 2, -stand.d / 2, stand.w, stand.d);
  c.fillStyle = '#98a0a8';
  c.fillRect(-stand.w / 2 + 8, -stand.d / 2 + 8, stand.w - 16, stand.d - 16);
  // The crowd: clothing-palette dots on the bench rows (~20% empty seats
  // were left at generation time).
  for (const d of stand.dots) {
    c.fillStyle = d.color;
    c.beginPath();
    c.arc(d.dx, d.dy, 3.4, 0, Math.PI * 2);
    c.fill();
  }
  // Roof over the back rows, accent stripe on its front edge.
  const yRoof = stand.side > 0 ? stand.d / 2 - 30 : -stand.d / 2;
  c.fillStyle = '#2b3442';
  c.fillRect(-stand.w / 2 - 6, yRoof, stand.w + 12, 30);
  c.fillStyle = PALETTE.hudAccent;
  c.fillRect(-stand.w / 2 - 6, stand.side > 0 ? yRoof : yRoof + 24, stand.w + 12, 6);
  // Fence line along the front.
  const front = -stand.side * (stand.d / 2);
  c.strokeStyle = 'rgba(255,255,255,0.65)';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(-stand.w / 2, front);
  c.lineTo(stand.w / 2, front);
  c.stroke();
  c.restore();
}

function drawPits(c, pits) {
  // Pit wall between the building and the road.
  c.strokeStyle = 'rgba(242,237,224,0.8)';
  c.lineWidth = 5;
  c.beginPath();
  c.moveTo(pits.wall.x1, pits.wall.y1);
  c.lineTo(pits.wall.x2, pits.wall.y2);
  c.stroke();
  // Parked cars in front of the garages.
  for (const car of pits.cars) {
    c.save();
    c.translate(car.x, car.y);
    c.rotate(car.h);
    drawCarShape(c, CARS[car.carIndex], 0.92);
    c.restore();
  }
  // The building itself.
  c.save();
  c.translate(pits.x, pits.y);
  c.rotate(pits.h);
  if (Math.cos(pits.h) < 0) c.rotate(Math.PI);
  blobShadow(c, 8, 10, 165, 48);
  c.fillStyle = '#46505e';
  c.fillRect(-160, -44, 320, 88);
  c.fillStyle = '#2b3442';
  c.fillRect(-160, -44, 320, 26);
  c.fillStyle = '#ffffff';
  c.font = '800 30px system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('PITS', 0, -30);
  c.fillStyle = '#59636f';
  for (let i = 0; i < 4; i += 1) c.fillRect(-148 + i * 76, -8, 62, 44);
  c.restore();
  c.textBaseline = 'alphabetic';
}

function drawBoat(c, boat) {
  c.save();
  c.translate(boat.x, boat.y);
  c.rotate(boat.h);
  c.fillStyle = '#7a4a26';
  c.beginPath();
  c.ellipse(0, 0, 17, 8, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = boat.sail;
  c.beginPath();
  c.moveTo(0, -20);
  c.lineTo(0, 0);
  c.lineTo(13, 0);
  c.closePath();
  c.fill();
  c.restore();
}

function drawDock(c, dock) {
  c.save();
  c.translate(dock.x, dock.y);
  c.rotate(dock.h);
  // Planks running from well inside the beach out to open water, so the
  // dock never floats detached from the shore.
  const y0 = dock.side > 0 ? -160 : -125;
  c.fillStyle = '#8a6844';
  c.fillRect(-16, y0, 32, 285);
  c.strokeStyle = 'rgba(0,0,0,0.25)';
  c.lineWidth = 2;
  for (let i = 1; i < 14; i += 1) {
    c.beginPath();
    c.moveTo(-16, y0 + i * 20);
    c.lineTo(16, y0 + i * 20);
    c.stroke();
  }
  c.restore();
}

// Paint the whole static world — ground, road and every piece of
// trackside scenery — into the bake canvas, in world coordinates.
function bakeStatic(c, track, scenery) {
  const theme = scenery.theme;
  const b = track.bounds;
  // The ground rect is padded past the track bounds: the camera can see
  // up to ~680 px beyond them at the widest zoom, and unpainted world
  // would show as black frame edges.
  const gx = b.minX - STATIC_PAD;
  const gy = b.minY - STATIC_PAD;
  const bw = b.maxX - b.minX + STATIC_PAD * 2;
  const bh = b.maxY - b.minY + STATIC_PAD * 2;
  // ---- Ground (per theme) ----
  if (theme.water) {
    // Coastal: open sea, then the island — sand rim, grass interior.
    c.fillStyle = PALETTE.water;
    c.fillRect(gx, gy, bw, bh);
    applyTint(c, track);
    for (const boat of scenery.boats) drawBoat(c, boat);
    pathFromPoints(c, scenery.island.outer);
    c.fillStyle = PALETTE.sand;
    c.fill();
    pathFromPoints(c, scenery.island.inner);
    c.fillStyle = theme.ground;
    c.fill();
    c.save();
    pathFromPoints(c, scenery.island.inner);
    c.clip();
    applyTint(c, track);
    drawStripes(c, track, scenery);
    c.restore();
  } else {
    c.fillStyle = theme.ground;
    c.fillRect(gx, gy, bw, bh);
    applyTint(c, track);
    c.save();
    c.beginPath();
    c.rect(gx, gy, bw, bh);
    c.clip();
    drawStripes(c, track, scenery);
    c.restore();
  }
  // ---- Terrain patches (clipped to the island on the coastal track, so
  // a patch can soften the grass but never float in the sea) ----
  if (theme.water) {
    c.save();
    pathFromPoints(c, scenery.island.inner);
    c.clip();
  }
  for (const p of scenery.patches) {
    c.save();
    c.translate(p.x, p.y);
    c.rotate(p.rot);
    c.fillStyle = p.dark ? theme.patchDark : theme.patchLight;
    c.globalAlpha = 0.55;
    c.beginPath();
    c.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  c.globalAlpha = 1;
  if (theme.water) c.restore();
  // ---- Lagoon + dock (coastal) ----
  if (scenery.lake) {
    const L = scenery.lake;
    c.fillStyle = PALETTE.sand;
    c.beginPath();
    c.ellipse(L.x, L.y, L.rx + 16, L.ry + 16, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = PALETTE.water;
    c.beginPath();
    c.ellipse(L.x, L.y, L.rx, L.ry, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = PALETTE.waterLight;
    c.beginPath();
    c.ellipse(L.x - L.rx * 0.18, L.y - L.ry * 0.18, L.rx * 0.62, L.ry * 0.62, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.lineWidth = 3;
    for (const s of L.sparkles) {
      c.beginPath();
      c.moveTo(L.x + s.dx - s.len / 2, L.y + s.dy);
      c.lineTo(L.x + s.dx + s.len / 2, L.y + s.dy);
      c.stroke();
    }
  }
  if (scenery.dock) drawDock(c, scenery.dock);
  // ---- Road: runoff ring, asphalt, inner tone ----
  trackPath(c, track.pts);
  c.strokeStyle = PALETTE.runoff;
  c.lineWidth = track.width + 34;
  c.lineJoin = 'round';
  c.stroke();
  trackPath(c, track.pts);
  c.strokeStyle = PALETTE.asphalt;
  c.lineWidth = track.width;
  c.stroke();
  trackPath(c, track.pts);
  c.strokeStyle = PALETTE.asphaltInner;
  c.lineWidth = track.width - 22;
  c.stroke();
  // Painted circuit name on the asphalt of a quiet straight.
  if (scenery.paint) {
    c.save();
    c.translate(scenery.paint.x, scenery.paint.y);
    c.rotate(scenery.paint.h);
    if (Math.cos(scenery.paint.h) < 0) c.rotate(Math.PI);
    c.fillStyle = 'rgba(255,255,255,0.10)';
    c.font = '900 96px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(scenery.paint.text, 0, 0);
    c.restore();
    c.textBaseline = 'alphabetic';
  }
  // ---- Corner furniture: traps, kerbs, lines, markers ----
  for (const t of scenery.traps) drawTrap(c, t);
  drawKerbs(c, track);
  strokePolyline(c, offsetPoints(track.pts, track.width / 2 - 7), 3, PALETTE.edgeLine);
  strokePolyline(c, offsetPoints(track.pts, -track.width / 2 + 7), 3, PALETTE.edgeLine);
  strokePolyline(c, track.pts, 3, PALETTE.centreLine, [26, 34]);
  drawStartLine(c, track);
  if (scenery.gantry) drawGantry(c, scenery.gantry);
  drawBrakeMarkers(c, track);
  for (const bb of scenery.brakeBoards) drawBrakeBoard(c, bb);
  for (const cone of scenery.cones) drawCone(c, cone);
  for (const post of scenery.posts) drawPost(c, post);
  // Tyre stacks: v1's dark rings at the brake markers, v2's coloured
  // stacks on the apex outsides.
  for (const t of track.tyres) {
    c.fillStyle = '#22262b';
    c.beginPath();
    c.arc(t.x, t.y, 13, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#5a6068';
    c.lineWidth = 3;
    c.stroke();
  }
  for (const s of scenery.stacks) drawStack(c, s);
  // ---- Vegetation: bushes, then trees with blob shadows ----
  const inLake = (x, y) => {
    if (!scenery.lake) return false;
    const L = scenery.lake;
    const dx = (x - L.x) / (L.rx + 30);
    const dy = (y - L.y) / (L.ry + 30);
    return dx * dx + dy * dy < 1;
  };
  const onLand = (x, y) => (!theme.water || pointInPolygon(scenery.island.inner, x, y)) && !inLake(x, y);
  for (const bush of scenery.bushes) {
    if (!onLand(bush.x, bush.y)) continue;
    c.fillStyle = bush.top ? theme.treeB : theme.bush;
    c.beginPath();
    c.arc(bush.x, bush.y, bush.r, 0, Math.PI * 2);
    c.fill();
  }
  for (const t of track.trees) {
    if (!onLand(t.x, t.y)) continue;
    blobShadow(c, t.x + 5, t.y + 7, t.r * 1.05, t.r * 0.8);
    c.fillStyle = t.shade > 0.5 ? theme.treeA : theme.treeB;
    c.beginPath();
    c.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.beginPath();
    c.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.55, 0, Math.PI * 2);
    c.fill();
  }
  // ---- Structures last, so they sit in front of the vegetation ----
  for (const board of scenery.boards) drawBoard(c, board);
  if (scenery.stand) drawStand(c, scenery.stand);
  if (scenery.pits) drawPits(c, scenery.pits);
}

const STATIC_SCALE = 0.68;
const STATIC_PAD = 560;
const staticCache = new WeakMap();

function getStaticLayer(track) {
  let layer = staticCache.get(track);
  if (layer) return layer;
  const scenery = getScenery(track);
  const b = track.bounds;
  const w = b.maxX - b.minX + STATIC_PAD * 2;
  const h = b.maxY - b.minY + STATIC_PAD * 2;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * STATIC_SCALE);
  canvas.height = Math.ceil(h * STATIC_SCALE);
  const c = canvas.getContext('2d');
  c.setTransform(
    STATIC_SCALE, 0, 0, STATIC_SCALE,
    -(b.minX - STATIC_PAD) * STATIC_SCALE, -(b.minY - STATIC_PAD) * STATIC_SCALE,
  );
  bakeStatic(c, track, scenery);
  layer = { canvas, x: b.minX - STATIC_PAD, y: b.minY - STATIC_PAD, w, h };
  staticCache.set(track, layer);
  return layer;
}

export function drawWorld(ctx, race, effects, camera) {
  // The whole static world arrives as one baked image; only the dynamic
  // layer (skids, smoke, sparks, cars) is drawn per frame.
  const layer = getStaticLayer(race.track);
  ctx.save();
  // Safety net: paint the theme ground over the whole view first, so no
  // camera position can ever show unpainted world at the frame edges.
  const theme = getScenery(race.track).theme;
  const view = camera.view;
  ctx.fillStyle = theme.water ? PALETTE.water : theme.ground;
  ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
  ctx.drawImage(layer.canvas, layer.x, layer.y, layer.w, layer.h);
  // Skid marks.
  ctx.strokeStyle = 'rgba(20,20,22,0.5)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  for (const s of effects.skids) {
    ctx.globalAlpha = s.alpha;
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.lineTo(s.x2, s.y2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Smoke.
  for (const p of effects.smoke) {
    ctx.fillStyle = PALETTE.smoke;
    ctx.globalAlpha = Math.max(0, (p.life / p.maxLife) * 0.6);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Sparks.
  ctx.strokeStyle = PALETTE.spark;
  ctx.lineWidth = 2.5;
  for (const p of effects.sparks) {
    ctx.globalAlpha = Math.min(1, p.life * 4);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Cars: rivals first, player on top.
  const sorted = [...race.cars].sort((a, b) => (a === race.player ? 1 : 0) - (b === race.player ? 1 : 0));
  for (const car of sorted) drawCar(ctx, car, car === race.player);
  ctx.restore();
}

export function drawSpeedStreaks(ctx, race, camera) {
  const player = race.player;
  const ratio = Math.abs(player.speed) / player.stats.topSpeed;
  if (ratio < 0.62 || race.screen !== 'race') return;
  const strength = (ratio - 0.62) / 0.38;
  const dir = Math.atan2(player.vy, player.vx) - camera.rotation;
  ctx.save();
  ctx.strokeStyle = `rgba(255,255,255,${0.10 + 0.16 * strength})`;
  ctx.lineWidth = 2;
  const cx = VIEW_W / 2;
  const cy = VIEW_H / 2;
  for (let i = 0; i < 16; i += 1) {
    const a = dir + (i / 16) * Math.PI * 2;
    const r0 = 330 + (i % 3) * 40;
    const len = 40 + strength * 90 + (i % 4) * 18;
    const x0 = cx + Math.cos(a) * r0;
    const y0 = cy + Math.sin(a) * r0;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + Math.cos(a) * len, y0 + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawRaceFrame(ctx, race, effects, camera) {
  ctx.save();
  ctx.translate(VIEW_W / 2, VIEW_H / 2);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);
  drawWorld(ctx, race, effects, camera);
  ctx.restore();
  drawSpeedStreaks(ctx, race, camera);
  drawHUD(ctx, race);
}

// ---- Garage (car select) ----

function statBar(ctx, x, y, w, label, value, max) {
  ctx.fillStyle = PALETTE.hudDim;
  ctx.font = '700 13px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y + 11);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(x + 74, y, w - 74, 10);
  ctx.fillStyle = PALETTE.hudAccent;
  ctx.fillRect(x + 74, y, (w - 74) * Math.min(1, value / max), 10);
}

export function drawGarage(ctx, tracks, selCar, selTrack, time) {
  ctx.fillStyle = '#10151d';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);

  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.hudAccent;
  ctx.font = '800 64px system-ui, sans-serif';
  ctx.fillText('VOLTA GP', 48, 92);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 21px system-ui, sans-serif';
  ctx.fillText('Top-down drift racing  ·  3 circuits  ·  8 cars  ·  3 laps', 50, 126);

  // Car cards: 2 rows x 3.
  const cardW = 268;
  const cardH = 216;
  const gapX = 18;
  const gapY = 16;
  const ox = 48;
  const oy = 156;
  CARS.forEach((car, i) => {
    const cx = ox + (i % 3) * (cardW + gapX);
    const cy = oy + Math.floor(i / 3) * (cardH + gapY);
    const selected = i === selCar;
    ctx.fillStyle = selected ? 'rgba(242,201,76,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.roundRect(cx, cy, cardW, cardH, 12);
    ctx.fill();
    ctx.strokeStyle = selected ? PALETTE.hudAccent : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = selected ? 3 : 1.5;
    ctx.stroke();
    // Car silhouette, big.
    ctx.save();
    ctx.translate(cx + cardW / 2, cy + 56);
    ctx.rotate(-0.12);
    drawCarShape(ctx, car, 1.7);
    ctx.restore();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 21px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(car.name, cx + cardW / 2, cy + 108);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(car.blurb, cx + cardW / 2, cy + 130);
    statBar(ctx, cx + 18, cy + 140, cardW - 36, 'SPEED', car.topSpeed, 660);
    statBar(ctx, cx + 18, cy + 158, cardW - 36, 'ACCEL', car.accel, 560);
    statBar(ctx, cx + 18, cy + 176, cardW - 36, 'GRIP', car.grip, 10.5);
    if (selected) {
      ctx.fillStyle = PALETTE.hudAccent;
      ctx.font = '800 15px system-ui, sans-serif';
      ctx.fillText('SELECTED  ✓', cx + cardW / 2, cy + 204);
    }
  });

  // Track list on the right.
  const tx = 48 + 3 * cardW + 2 * gapX + 24;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText('CHOOSE YOUR CIRCUIT', tx, 176);
  tracks.forEach((track, i) => {
    const ty = 196 + i * 122;
    const selected = i === selTrack;
    ctx.fillStyle = selected ? 'rgba(242,201,76,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.roundRect(tx, ty, 330, 108, 12);
    ctx.fill();
    ctx.strokeStyle = selected ? PALETTE.hudAccent : 'rgba(255,255,255,0.18)';
    ctx.lineWidth = selected ? 3 : 1.5;
    ctx.stroke();
    // Mini track shape.
    const b = track.bounds;
    const sc = Math.min(96 / (b.maxX - b.minX), 78 / (b.maxY - b.minY));
    const mx0 = tx + 14 + (96 - (b.maxX - b.minX) * sc) / 2;
    const my0 = ty + 14 + (78 - (b.maxY - b.minY) * sc) / 2;
    ctx.strokeStyle = '#e8e6da';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    track.pts.forEach((p, k) => {
      const mx = mx0 + (p[0] - b.minX) * sc;
      const my = my0 + (p[1] - b.minY) * sc;
      if (k === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 19px system-ui, sans-serif';
    ctx.fillText(track.name, tx + 126, ty + 40);
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText(track.tag, tx + 126, ty + 64);
    ctx.fillText(`${(track.length / 1000).toFixed(1)} km loop`, tx + 126, ty + 86);
    if (selected) {
      ctx.fillStyle = PALETTE.hudAccent;
      ctx.font = '800 26px system-ui, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('✓', tx + 314, ty + 34);
      ctx.textAlign = 'left';
    }
  });

  // Footer.
  ctx.textAlign = 'center';
  ctx.fillStyle = Math.floor(time * 2) % 2 === 0 ? PALETTE.hudAccent : '#ffffff';
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText('PRESS ENTER TO RACE  —  ARROWS pick car & track', VIEW_W / 2, 668);
  ctx.fillStyle = PALETTE.hudDim;
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText('ARROWS / WASD drive  ·  SPACE handbrake drift  ·  drift cleanly to earn a boost  ·  M mute', VIEW_W / 2, 694);
}

// ---- Results ----

export function drawResults(ctx, race) {
  ctx.fillStyle = 'rgba(10,14,20,0.82)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.hudAccent;
  ctx.font = '800 56px system-ui, sans-serif';
  ctx.fillText('RACE RESULTS', VIEW_W / 2, 96);
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText(`${race.track.name}  ·  Best lap ${race.bestLap ? race.bestLap.toFixed(3) + 's' : '—'}`, VIEW_W / 2, 132);
  const x0 = VIEW_W / 2 - 330;
  const rowH = 52;
  const y0 = 168;
  race.results.forEach((row, i) => {
    const y = y0 + i * rowH;
    ctx.fillStyle = row.isPlayer ? 'rgba(242,201,76,0.18)' : 'rgba(255,255,255,0.05)';
    ctx.beginPath();
    ctx.roundRect(x0, y, 660, 44, 8);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = row.pos <= 3 ? PALETTE.hudAccent : '#ffffff';
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillText(`P${row.pos}`, x0 + 18, y + 31);
    ctx.fillStyle = row.color;
    ctx.beginPath();
    ctx.arc(x0 + 92, y + 22, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText(row.name + (row.isPlayer ? '  (YOU)' : ''), x0 + 112, y + 30);
    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.hudDim;
    ctx.font = '700 20px system-ui, sans-serif';
    const timeText = row.time > 0 ? row.time.toFixed(3) + 's' : '—';
    const gapText = row.pos === 1 ? '' : row.gap >= 0 ? `+${row.gap.toFixed(3)}s` : 'DNF';
    ctx.fillText(`${timeText}  ${gapText}`, x0 + 642, y + 30);
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.hudAccent;
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText('PRESS ENTER TO RACE AGAIN', VIEW_W / 2, y0 + 8 * rowH + 24);
}
