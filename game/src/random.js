// Deterministic seeded RNG (mulberry32). Every random choice in the game —
// rival wobble, smoke drift, scenery scatter — comes from one of these, so a
// seeded race replays byte-identically. Math.random is never used.
export function createRandom(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomRange(rng, min, max) {
  return min + rng() * (max - min);
}

export function randomInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

export function pickRandom(rng, list) {
  return list[Math.floor(rng() * list.length)];
}
