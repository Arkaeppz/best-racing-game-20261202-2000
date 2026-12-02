// Deterministic screenshot states. Each shot plays the real game forward
// from a fixed seed in fixed 1/60 s steps, steered by an autopilot, and picks
// the best frame by a score (drift + pack + speed + corner) — then replays
// from scratch to exactly that step, so the frame is byte-identical on every
// capture. No wall clock, no Math.random, no input: the same seed always
// gives the same frame.
import { STEP, VIEW_W, VIEW_H } from './config.js';
import { buildAllTracks } from './tracks.js';
import { createRace, startCountdown, stepRace, SCREEN_RACE, SCREEN_COUNTDOWN } from './race-state.js';
import { createEffects, stepEffects, spawnSmoke, spawnSparks, addSkid, addTrauma } from './effects.js';
import { stepRival } from './rival-ai.js';
import { curvatureAt } from './tracks.js';

// Autopilot: the rival racing-line controller, plus a handbrake flick when a
// sharp corner is coming up fast — that is what makes the drift shots. The
// rival object is cached on the car so the wobble phase and the stuck
// recovery survive across steps.
export function autopilot(race, car) {
  if (!car._autoRival) {
    car._autoRival = { car, skill: car.stats, wobbleSeed: 0.31, wobblePhase: 1.9, stuckTime: 0, reverseTime: 0 };
  }
  const ctrl = stepRival(car._autoRival, race.track, STEP, car.progress, race.time);
  if (ctrl.brake === 1 && ctrl.throttle === 0) return ctrl; // stuck recovery owns the car
  const curvAhead = Math.abs(curvatureAt(race.track, car.s + 220 + Math.abs(car.speed) * 0.4));
  // Hold the handbrake through the corner once it starts, so the drift
  // reads as one long slide instead of a flicker.
  if (curvAhead > 0.0018 && Math.abs(car.speed) > 300) car._hbHold = true;
  else if (curvAhead < 0.0011 || Math.abs(car.speed) < 260) car._hbHold = false;
  if (car._hbHold) ctrl.handbrake = true;
  return ctrl;
}

// Spawn smoke/skids/sparks from the cars' states after a race step.
export function spawnCarEffects(race, effects) {
  for (const car of race.cars) {
    const rearX = car.x - Math.cos(car.angle) * 16;
    const rearY = car.y - Math.sin(car.angle) * 16;
    if (car.drifting) {
      spawnSmoke(effects, rearX, rearY, car.vx, car.vy, 2);
      const nx = -Math.sin(car.angle);
      const ny = Math.cos(car.angle);
      addSkid(effects, rearX + nx * 9, rearY + ny * 9, rearX + nx * 9 - car.vx * STEP, rearY + ny * 9 - car.vy * STEP);
      addSkid(effects, rearX - nx * 9, rearY - ny * 9, rearX - nx * 9 - car.vx * STEP, rearY - ny * 9 - car.vy * STEP);
    }
    if (car.scraping) {
      spawnSparks(effects, car.x, car.y, -Math.cos(car.angle), -Math.sin(car.angle), 2);
      addTrauma(effects, 0.12);
    }
    if (car.offTrack && Math.abs(car.speed) > 300) {
      spawnSmoke(effects, rearX, rearY, car.vx, car.vy, 1);
    }
  }
}

function rivalsNear(race, range) {
  let n = 0;
  for (const car of race.cars) {
    if (car === race.player) continue;
    if (Math.hypot(car.x - race.player.x, car.y - race.player.y) < range) n += 1;
  }
  return n;
}

// Simulate a race with the autopilot and return the step count of the best
// frame for the given scorer.
function findBestStep(trackIndex, carIndex, seed, maxSeconds, scoreFn) {
  const tracks = buildAllTracks();
  let bestStep = 0;
  let bestScore = -Infinity;
  {
    const race = createRace(tracks, trackIndex, carIndex, seed);
    const effects = createEffects(seed);
    startCountdown(race);
    const totalSteps = Math.floor(maxSeconds / STEP);
    for (let step = 0; step < totalSteps; step += 1) {
      if (race.screen === SCREEN_COUNTDOWN) {
        stepRace(race, { throttle: 0, brake: 0, steer: 0, handbrake: false }, effects, STEP);
      } else if (race.screen === SCREEN_RACE) {
        stepRace(race, autopilot(race, race.player), effects, STEP);
        spawnCarEffects(race, effects);
        stepEffects(effects, STEP);
      } else break;
      if (race.screen === SCREEN_RACE && race.raceTime > 6) {
        const score = scoreFn(race, effects);
        if (score > bestScore) {
          bestScore = score;
          bestStep = step;
        }
      }
    }
  }
  return bestStep;
}

// Replay to a step count and return the live race + effects at that moment.
function replayTo(trackIndex, carIndex, seed, targetStep) {
  const tracks = buildAllTracks();
  const race = createRace(tracks, trackIndex, carIndex, seed);
  const effects = createEffects(seed);
  startCountdown(race);
  for (let step = 0; step <= targetStep; step += 1) {
    if (race.screen === SCREEN_COUNTDOWN) {
      stepRace(race, { throttle: 0, brake: 0, steer: 0, handbrake: false }, effects, STEP);
    } else if (race.screen === SCREEN_RACE) {
      stepRace(race, autopilot(race, race.player), effects, STEP);
      spawnCarEffects(race, effects);
      stepEffects(effects, STEP);
    } else break;
  }
  return { race, effects, tracks };
}

export function stageShot(name) {
  if (name === 'start') {
    const tracks = buildAllTracks();
    const race = createRace(tracks, 0, 0, 7);
    const effects = createEffects(7);
    startCountdown(race);
    // 0.25 s into the countdown: the big "3" is showing, grid is set.
    for (let i = 0; i < 15; i += 1) stepRace(race, { throttle: 0, brake: 0, steer: 0, handbrake: false }, effects, STEP);
    return { kind: 'race', race, effects, tracks, camera: 'grid' };
  }
  if (name === 'drift') {
    const best = findBestStep(2, 5, 11, 60, (race, effects) => {
      const p = race.player;
      const curv = Math.min(0.008, Math.abs(curvatureAt(race.track, p.s)));
      // Weight speed heavily: the shot must read as a FAST drift, not a
      // parking-lot slide. Visible smoke counts: the frame must show the drift.
      return (p.drifting ? 220 : 0) + p.driftTime * 40 + Math.abs(p.speed) / 5 + curv * 9000 + rivalsNear(race, 500) * 15 + Math.min(30, effects.smoke.length);
    });
    const staged = replayTo(2, 5, 11, best);
    return { kind: 'race', ...staged, camera: 'chase' };
  }
  if (name === 'garage') {
    const tracks = buildAllTracks();
    return { kind: 'garage', tracks, selCar: 0, selTrack: 0 };
  }
  // cover (default): mid-race on the Volta Circuit, player in a pack
  // mid-corner with drift smoke.
  const best = findBestStep(0, 0, 7, 60, (race, effects) => {
    const p = race.player;
    const curv = Math.min(0.008, Math.abs(curvatureAt(race.track, p.s)));
    return (p.drifting ? 160 : 0) + rivalsNear(race, 380) * 55 + Math.abs(p.speed) / 14 + curv * 6000 + (p.lap + 1) * 8 + Math.min(40, effects.smoke.length);
  });
  const staged = replayTo(0, 0, 7, best);
  return { kind: 'race', ...staged, camera: 'chase' };
}

export { VIEW_W, VIEW_H, SCREEN_RACE, SCREEN_COUNTDOWN };
