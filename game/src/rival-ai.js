// Rival AI: each rival steers toward a look-ahead point on the racing line,
// brakes for the corner ahead, and rubber-bands — faster when it trails the
// player, slower when it leads — so the field stays close for a whole race.
// No static speeds: the band is measured on the live gap to the player.
import { curvatureAt, pointAt, headingAt } from './tracks.js';

const LOOKAHEAD_BASE = 240; // px ahead on the racing line
const RUBBER_MAX = 0.18; // up to +18% target speed when trailing
const RUBBER_MIN = -0.09; // down to -9% when leading
const RUBBER_RANGE = 2000; // px of progress gap for the full band

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export function createRival(car, skill, wobbleSeed) {
  return { car, skill, wobbleSeed, wobblePhase: wobbleSeed * 6.28, stuckTime: 0, reverseTime: 0 };
}

// Drive one rival for a step. playerProgress is the player's lap progress;
// the band pulls the rival toward the player instead of letting it run away.
export function stepRival(rival, track, dt, playerProgress, time) {
  const { car, skill } = rival;
  const speed = Math.abs(car.speed);
  const look = LOOKAHEAD_BASE + speed * 0.55;
  const aheadS = car.s + look;
  const target = pointAt(track.line, track.cum, track.length, aheadS);
  // A little seeded wobble so rivals do not drive in a perfect single file.
  const wob = Math.sin(time * 0.7 + rival.wobblePhase) * 26;
  const h = headingAt(track.line, track.cum, track.length, aheadS);
  const tx = target[0] + -Math.sin(h) * wob;
  const ty = target[1] + Math.cos(h) * wob;

  const want = Math.atan2(ty - car.y, tx - car.x);
  const diff = wrapAngle(want - car.angle);
  let steer = Math.max(-1, Math.min(1, diff * 2.4));

  // Corner speed: slow for the curvature ahead, earlier when it is sharp.
  // The lateral budget (900 px/s^2) sits below the car's real turning limit
  // so the car arrives at the corner able to hold its line, not running wide
  // onto the grass between the track's own folds.
  const curvAhead = Math.abs(curvatureAt(track, car.s + 160 + speed * 0.45));
  const cornerSpeed = Math.min(skill.topSpeed, Math.sqrt(750 / Math.max(0.00045, curvAhead)));
  // Rubber band on the live gap to the player.
  const gap = playerProgress - car.progress;
  const band = Math.max(RUBBER_MIN, Math.min(RUBBER_MAX, (gap / RUBBER_RANGE) * RUBBER_MAX));
  const targetSpeed = Math.min(skill.topSpeed * (1 + band), cornerSpeed * (1 + band * 0.5));

  let throttle = 0;
  let brake = 0;
  if (speed < targetSpeed) throttle = 1;
  else if (speed > targetSpeed + 60) brake = 0.9;
  else throttle = 0.35;

  // Ease off the throttle mid-corner when the nose is pointing wide.
  if (Math.abs(diff) > 0.55 && speed > cornerSpeed * 0.9) throttle = 0.2;

  // Stuck recovery: a car pinned against a wall at crawling speed reverses
  // out instead of grinding there forever.
  if (speed < 80) rival.stuckTime += dt;
  else rival.stuckTime = 0;
  if (rival.stuckTime > 1.2) {
    rival.stuckTime = 0;
    rival.reverseTime = 0.9;
  }
  if (rival.reverseTime > 0) {
    rival.reverseTime -= dt;
    return { throttle: 0, brake: 1, steer: -steer, handbrake: false };
  }

  return { throttle, brake, steer, handbrake: false };
}
