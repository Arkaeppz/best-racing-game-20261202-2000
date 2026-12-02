// Effects: tyre smoke, wall sparks, skid marks on the asphalt and the
// trauma-based camera shake. All visual, all driven by the fixed-step clock
// so a staged shot replays exactly. Shake moves the camera offset only —
// never the cars.
import { createRandom, randomRange } from './random.js';

export function createEffects(seed) {
  return {
    rng: createRandom(seed ^ 0x5f3759df),
    smoke: [], // {x, y, vx, vy, life, maxLife, size}
    sparks: [], // {x, y, vx, vy, life}
    skids: [], // {x1, y1, x2, y2, alpha}
    trauma: 0,
    shakeT: 0,
  };
}

export function addTrauma(effects, amount) {
  effects.trauma = Math.min(1, effects.trauma + amount);
}

export function spawnSmoke(effects, x, y, vx, vy, count) {
  for (let i = 0; i < count; i += 1) {
    if (effects.smoke.length > 220) return;
    effects.smoke.push({
      x: x + randomRange(effects.rng, -8, 8),
      y: y + randomRange(effects.rng, -8, 8),
      vx: vx * 0.25 + randomRange(effects.rng, -24, 24),
      vy: vy * 0.25 + randomRange(effects.rng, -24, 24),
      life: randomRange(effects.rng, 0.5, 0.9),
      maxLife: 0.9,
      size: randomRange(effects.rng, 9, 16),
    });
  }
}

export function spawnSparks(effects, x, y, nx, ny, count) {
  for (let i = 0; i < count; i += 1) {
    if (effects.sparks.length > 160) return;
    const speed = randomRange(effects.rng, 120, 320);
    const spread = randomRange(effects.rng, -0.9, 0.9);
    const dx = nx * Math.cos(spread) - ny * Math.sin(spread);
    const dy = nx * Math.sin(spread) + ny * Math.cos(spread);
    effects.sparks.push({ x, y, vx: dx * speed, vy: dy * speed, life: randomRange(effects.rng, 0.15, 0.4) });
  }
}

export function addSkid(effects, x1, y1, x2, y2) {
  if (effects.skids.length > 900) effects.skids.splice(0, 40);
  effects.skids.push({ x1, y1, x2, y2, alpha: 0.55 });
}

export function stepEffects(effects, dt) {
  for (let i = effects.smoke.length - 1; i >= 0; i -= 1) {
    const p = effects.smoke[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.size += 26 * dt;
    if (p.life <= 0) effects.smoke.splice(i, 1);
  }
  for (let i = effects.sparks.length - 1; i >= 0; i -= 1) {
    const p = effects.sparks[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
    if (p.life <= 0) effects.sparks.splice(i, 1);
  }
  for (let i = effects.skids.length - 1; i >= 0; i -= 1) {
    const s = effects.skids[i];
    s.alpha -= dt * 0.012;
    if (s.alpha <= 0.04) effects.skids.splice(i, 1);
  }
  // Trauma decays in real time so shake never freezes off-centre.
  effects.trauma = Math.max(0, effects.trauma - 1.4 * dt);
  effects.shakeT += dt * 31;
}

// Camera shake offset for this frame (trauma squared, summed sines).
export function shakeOffset(effects) {
  const s = effects.trauma * effects.trauma;
  if (s <= 0.001) return { x: 0, y: 0 };
  return {
    x: 13 * s * Math.sin(effects.shakeT * 1.7),
    y: 9 * s * Math.sin(effects.shakeT * 2.3),
  };
}
