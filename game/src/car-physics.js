// Arcade car physics: a velocity-vector model with a speed-factored
// steering curve, strong lateral grip that handbrake drifting relaxes, and a
// boost on a clean drift exit. Fun beats realism: grip is high, slides are
// deliberate, and a drift you hold cleanly pays you back.
import { STEP, DRAG, ROLL_DRAG, OFFTRACK_DRAG, WALL_BOUNCE, DRIFT_CHARGE_TIME, DRIFT_BOOST, DRIFT_BOOST_TIME } from './config.js';
import { nearestNear } from './tracks.js';

export function createCar(stats, x, y, angle) {
  return {
    stats,
    x,
    y,
    angle,
    vx: 0,
    vy: 0,
    speed: 0, // forward speed along the heading
    lateral: 0, // sideways slide, px/s
    steer: 0, // smoothed steering input, -1..1
    drifting: false,
    driftTime: 0, // seconds held in a clean drift
    driftBoost: 0, // seconds of boost remaining
    offTrack: false,
    scraping: false,
    s: 0, // arc distance along the track centreline (wrapped, 0..length)
    sRaw: 0, // unwrapped arc distance: starts negative on the grid, grows
    // through the start line, so progress stays monotonic across laps
    trackDist: 0, // px from the centreline
    lap: 0,
    checkpoint: 0,
    progress: 0, // lap * length + s, for positions
    finished: false,
    finishTime: 0,
  };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

// One fixed step. input: {throttle 0..1, brake 0..1, steer -1..1, handbrake bool}
// The order matters: the heading rotates FIRST and the stored velocity is
// then decomposed against the NEW heading, so the velocity lags behind the
// nose in a turn — that lag IS the slide. Grip pulls the velocity back
// toward the heading; the handbrake relaxes the grip, so the slide grows
// into a drift instead of being damped away.
export function stepCar(car, input, track, dt) {
  const st = car.stats;
  const speedAbs = Math.abs(car.speed);

  // Steering: authority peaks at mid speed, fades at top speed so the car
  // stays controllable when it is fastest — but never drops to zero: a car
  // nosed into a wall at crawling speed must still be able to turn away
  // from it instead of grinding there forever.
  const steerAuthority = Math.max(0.45, Math.min(1, speedAbs / 140)) * (1 - 0.45 * Math.min(1, speedAbs / st.topSpeed));
  const steerTarget = input.steer * steerAuthority;
  car.steer += (steerTarget - car.steer) * Math.min(1, dt * 11);
  const turnRate = car.steer * 2.9 * (car.speed >= 0 ? 1 : -1) * (1 - 0.35 * Math.min(1, speedAbs / st.topSpeed));
  car.angle = wrapAngle(car.angle + turnRate * dt * (car.drifting ? 1.35 : 1));

  // Decompose the (unrotated) velocity against the new heading.
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  let fwd = car.vx * fx + car.vy * fy;
  let lat = -car.vx * fy + car.vy * fx;

  // Engine: full pull until the last 15% of top speed, then a soft taper —
  // the car must actually reach its top speed, not stall at 60% of it.
  if (input.throttle > 0) {
    const taper = fwd < st.topSpeed * 0.85 ? 1 : Math.max(0, 1 - (fwd - st.topSpeed * 0.85) / (st.topSpeed * 0.15));
    fwd += st.accel * input.throttle * dt * taper;
  }
  if (input.brake > 0) {
    const decel = fwd > 0 ? st.brake : st.reverseAccel;
    fwd -= decel * input.brake * dt * Math.sign(fwd || 1);
    if (fwd < -st.reverseSpeed) fwd = -st.reverseSpeed;
  }
  // Boost from a clean drift exit.
  if (car.driftBoost > 0) {
    car.driftBoost -= dt;
    fwd += DRIFT_BOOST * dt;
  }
  // Drag.
  const drag = DRAG + ROLL_DRAG + (car.offTrack ? OFFTRACK_DRAG : 0);
  fwd -= fwd * drag * dt;

  // Lateral grip: the handbrake relaxes it hard, which IS the drift.
  const wantDrift = input.handbrake && speedAbs > 220;
  const grip = wantDrift ? st.driftGrip : st.grip;
  lat -= lat * Math.min(1, grip * dt);
  const wasDrifting = car.drifting;
  car.drifting = wantDrift && Math.abs(lat) > 60;
  if (car.drifting) {
    car.driftTime += dt;
  } else if (wasDrifting && car.driftTime > 0.45) {
    // Clean exit: the longer the held drift, the stronger the kick.
    const charge = Math.min(1, car.driftTime / DRIFT_CHARGE_TIME);
    car.driftBoost = DRIFT_BOOST_TIME * charge;
    car.driftTime = 0;
  } else {
    car.driftTime = 0;
  }

  // Recompose velocity from the (possibly rotated) heading.
  const nfx = Math.cos(car.angle);
  const nfy = Math.sin(car.angle);
  car.vx = nfx * fwd - nfy * lat;
  car.vy = nfy * fwd + nfx * lat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = fwd;
  car.lateral = lat;

  // Track contact: distance to the centreline decides off-track and walls.
  // Keep an unwrapped arc position so progress stays monotonic across the
  // start line (a wrapped s would read a car just past the line as a lap
  // behind, and a car still on the grid as a lap ahead).
  const prevS = car.s;
  const near = nearestNear(track, car.x, car.y, car.s);
  let deltaS = near.s - prevS;
  if (deltaS > track.length / 2) deltaS -= track.length;
  if (deltaS < -track.length / 2) deltaS += track.length;
  car.sRaw += deltaS;
  car.s = near.s;
  car.trackDist = near.d;
  const half = track.width / 2;
  car.offTrack = near.d > half - 6;
  car.scraping = false;
  if (near.d > half + 34) {
    // Wall: push back onto the asphalt, kill the outward velocity, spark.
    const p = track.pts[near.i];
    const dx = car.x - p[0];
    const dy = car.y - p[1];
    const dl = Math.hypot(dx, dy) || 1;
    const ox = dx / dl;
    const oy = dy / dl;
    car.x = p[0] + ox * (half + 34);
    car.y = p[1] + oy * (half + 34);
    const outward = car.vx * ox + car.vy * oy;
    if (outward > 0) {
      car.vx -= ox * outward * (1 + WALL_BOUNCE);
      car.vy -= oy * outward * (1 + WALL_BOUNCE);
    }
    car.scraping = true;
    car.speed *= 0.985;
  }
  return car;
}

// Slipstream: a small top-speed bonus when tucked directly behind a rival.
export function slipstreamBonus(car, others) {
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  for (const other of others) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const along = dx * fx + dy * fy;
    const across = Math.abs(-dx * fy + dy * fx);
    if (along > 30 && along < 260 && across < 40) return true;
  }
  return false;
}

export { STEP };
