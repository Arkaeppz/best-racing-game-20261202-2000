// World renderer: grass, asphalt, kerbs, start line, brake markers, trees,
// tyre stacks, skid marks, smoke, sparks, the six car silhouettes and the
// speed streaks. Everything is drawn from the live race state — the
// screenshots are the game, not a mock-up.
import { VIEW_W, VIEW_H, PALETTE, CAR_LENGTH, CAR_WIDTH } from './config.js';
import { CARS } from './race-state.js';
import { pointAt, headingAt } from './tracks.js';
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

export function drawWorld(ctx, race, effects, camera) {
  const { track } = race;
  const view = camera.view;
  ctx.save();
  // Grass over the whole visible world rect (the camera shows a moving
  // window of the world, not a fixed 1280x720 slice of it).
  ctx.fillStyle = PALETTE.grass;
  ctx.fillRect(view.x0, view.y0, view.x1 - view.x0, view.y1 - view.y0);
  // Runoff ring + asphalt.
  trackPath(ctx, track.pts);
  ctx.strokeStyle = PALETTE.runoff;
  ctx.lineWidth = track.width + 34;
  ctx.lineJoin = 'round';
  ctx.stroke();
  trackPath(ctx, track.pts);
  ctx.strokeStyle = PALETTE.asphalt;
  ctx.lineWidth = track.width;
  ctx.stroke();
  trackPath(ctx, track.pts);
  ctx.strokeStyle = PALETTE.asphaltInner;
  ctx.lineWidth = track.width - 22;
  ctx.stroke();
  // Kerbs on the sharp corners.
  drawKerbs(ctx, track);
  // Edge lines and centre dashes.
  strokePolyline(ctx, offsetPoints(track.pts, track.width / 2 - 7), 3, PALETTE.edgeLine);
  strokePolyline(ctx, offsetPoints(track.pts, -track.width / 2 + 7), 3, PALETTE.edgeLine);
  strokePolyline(ctx, track.pts, 3, PALETTE.centreLine, [26, 34]);
  drawStartLine(ctx, track);
  drawBrakeMarkers(ctx, track);
  // Tyre stacks at the hairpins.
  for (const t of track.tyres) {
    if (t.x < view.x0 - 40 || t.x > view.x1 + 40 || t.y < view.y0 - 40 || t.y > view.y1 + 40) continue;
    ctx.fillStyle = '#22262b';
    ctx.beginPath();
    ctx.arc(t.x, t.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#5a6068';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  // Trees.
  for (const t of track.trees) {
    if (t.x < view.x0 - 60 || t.x > view.x1 + 60 || t.y < view.y0 - 60 || t.y > view.y1 + 60) continue;
    ctx.fillStyle = t.shade > 0.5 ? '#1f4d24' : '#2a6130';
    ctx.beginPath();
    ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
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
