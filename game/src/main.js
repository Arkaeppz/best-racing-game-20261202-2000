// VOLTA GP — boot and the one loop. Input is read every frame, the race
// advances in fixed 1/60 s steps, and the renderer paints what is there.
// Screens: garage (car + track select) → countdown → race → results.
// ?shot=cover|start|drift|garage (with &seed=N) stages that scene instead of
// running the loop, paints it twice and sets window.__shotReady.
import { VIEW_W, VIEW_H, STEP, MAX_FRAME, CAM_BASE_ZOOM, CAM_SPEED_ZOOM, CAM_FOLLOW_RATE, CAM_LOOKAHEAD } from './config.js';
import { buildAllTracks } from './tracks.js';
import { createRace, startCountdown, stepRace, SCREEN_GARAGE, SCREEN_COUNTDOWN, SCREEN_RACE, SCREEN_RESULTS, CARS } from './race-state.js';
import { createEffects, stepEffects, addTrauma } from './effects.js';
import { createAudio, ensureAudio, updateAudio, beep, toggleMute } from './audio.js';
import { createInput, attachMouse, readDrive, consumePressed, endFrame, ACTION_CONFIRM, ACTION_PAUSE, ACTION_MUTE, ACTION_LEFT, ACTION_RIGHT, ACTION_UP, ACTION_DOWN } from './input.js';
import { drawRaceFrame, drawGarage, drawResults } from './render.js';
import { stageShot, autopilot, spawnCarEffects } from './shots.js';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const ctx = canvas.getContext('2d');

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 7;

const tracks = buildAllTracks();
const input = createInput();
attachMouse(input, canvas);
const audio = createAudio();

let race = createRace(tracks, 0, 0, seed);
let effects = createEffects(seed);
let selCar = 0;
let selTrack = 0;
let paused = false;
let lastBeep = -1;

const camera = {
  x: race.player.x,
  y: race.player.y,
  zoom: CAM_BASE_ZOOM,
  rotation: 0,
  view: { x0: 0, y0: 0, x1: 0, y1: 0 },
};

function updateCamera(dt, snap) {
  const player = race.player;
  const tx = player.x + player.vx * CAM_LOOKAHEAD;
  const ty = player.y + player.vy * CAM_LOOKAHEAD;
  const speedRatio = Math.min(1, Math.abs(player.speed) / player.stats.topSpeed);
  const targetZoom = CAM_BASE_ZOOM - CAM_SPEED_ZOOM * speedRatio;
  if (snap) {
    camera.x = tx;
    camera.y = ty;
    camera.zoom = targetZoom;
  } else {
    const t = 1 - Math.exp(-CAM_FOLLOW_RATE * dt);
    camera.x += (tx - camera.x) * t;
    camera.y += (ty - camera.y) * t;
    camera.zoom += (targetZoom - camera.zoom) * Math.min(1, dt * 2);
  }
  // Clamp the view, not the centre, to the world bounds.
  const b = race.track.bounds;
  const halfW = VIEW_W / 2 / camera.zoom;
  const halfH = VIEW_H / 2 / camera.zoom;
  const minCX = b.minX + halfW;
  const maxCX = b.maxX - halfW;
  const minCY = b.minY + halfH;
  const maxCY = b.maxY - halfH;
  camera.x = minCX > maxCX ? (b.minX + b.maxX) / 2 : Math.max(minCX, Math.min(maxCX, camera.x));
  camera.y = minCY > maxCY ? (b.minY + b.maxY) / 2 : Math.max(minCY, Math.min(maxCY, camera.y));
  camera.view = {
    x0: camera.x - halfW - 80,
    y0: camera.y - halfH - 80,
    x1: camera.x + halfW + 80,
    y1: camera.y + halfH + 80,
  };
}

function announce(text) {
  status.textContent = text;
}

function startRace() {
  race = createRace(tracks, selTrack, selCar, seed + Math.floor(performance.now()) % 1000);
  effects = createEffects(seed);
  camera.x = race.player.x;
  camera.y = race.player.y;
  camera.zoom = CAM_BASE_ZOOM;
  startCountdown(race);
  lastBeep = -1;
  announce(`Race started on ${race.track.name}. Lap 1 of 3.`);
}

function drawFrame() {
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  if (race.screen === SCREEN_GARAGE) {
    drawGarage(ctx, tracks, selCar, selTrack, race.time);
  } else if (race.screen === SCREEN_RESULTS) {
    drawRaceFrame(ctx, race, effects, camera);
    drawResults(ctx, race);
  } else {
    drawRaceFrame(ctx, race, effects, camera);
    if (paused) {
      ctx.fillStyle = 'rgba(10,14,20,0.6)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 64px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2);
      ctx.font = '600 20px system-ui, sans-serif';
      ctx.fillText('ESC to resume  ·  ENTER to quit to garage', VIEW_W / 2, VIEW_H / 2 + 44);
    }
  }
}

function stepGame(dt) {
  race.time += 0; // time advances inside stepRace for race screens
  if (race.screen === SCREEN_GARAGE) {
    race.time += dt;
    if (consumePressed(input, ACTION_LEFT)) selCar = (selCar + CARS.length - 1) % CARS.length;
    if (consumePressed(input, ACTION_RIGHT)) selCar = (selCar + 1) % CARS.length;
    if (consumePressed(input, ACTION_UP)) selTrack = (selTrack + tracks.length - 1) % tracks.length;
    if (consumePressed(input, ACTION_DOWN)) selTrack = (selTrack + 1) % tracks.length;
    if (input.mouse.clicked) {
      // Click a car card (3 across) or a track row (right column).
      const mx = input.mouse.clickX;
      const my = input.mouse.clickY;
      const cardW = 268;
      const gapX = 18;
      const ox = 48;
      const oy = 156;
      for (let i = 0; i < CARS.length; i += 1) {
        const cx = ox + (i % 3) * (cardW + gapX);
        const cy = oy + Math.floor(i / 3) * 216 + Math.floor(i / 3) * 16;
        if (mx >= cx && mx <= cx + cardW && my >= cy && my <= cy + 216) selCar = i;
      }
      const tx = 48 + 3 * cardW + 2 * gapX + 24;
      for (let i = 0; i < tracks.length; i += 1) {
        const ty = 196 + i * 122;
        if (mx >= tx && mx <= tx + 330 && my >= ty && my <= ty + 108) selTrack = i;
      }
    }
    if (consumePressed(input, ACTION_CONFIRM)) {
      ensureAudio(audio);
      startRace();
    }
    return;
  }
  if (race.screen === SCREEN_RESULTS) {
    if (consumePressed(input, ACTION_CONFIRM)) {
      race.screen = SCREEN_GARAGE;
      race.time = 0;
    }
    return;
  }
  if (consumePressed(input, ACTION_PAUSE)) {
    paused = !paused;
    if (paused) announce('Paused.');
  }
  if (consumePressed(input, ACTION_MUTE)) {
    ensureAudio(audio);
    const muted = toggleMute(audio);
    announce(muted ? 'Sound off.' : 'Sound on.');
  }
  if (paused) return;
  if (race.screen === SCREEN_COUNTDOWN) {
    const shown = Math.ceil(race.countdown);
    if (shown !== lastBeep && shown >= 1) {
      lastBeep = shown;
      beep(audio, 440, 0.12);
    }
    if (race.countdown <= 0.35 && lastBeep !== 0) {
      lastBeep = 0;
      beep(audio, 880, 0.3);
    }
  }
  const drive = readDrive(input);
  stepRace(race, drive, effects, dt);
  spawnCarEffects(race, effects);
  stepEffects(effects, dt);
  if (race.player.scraping) addTrauma(effects, 0.1);
  updateAudio(audio, race.player.speed, race.player.stats.topSpeed, race.player.drifting, race.screen === SCREEN_RACE);
  updateCamera(dt, false);
  if (race.screen === SCREEN_RACE && race.message === 'FINISH!' && race.messageTime > 2.1) {
    announce(`Finished P${race.position}. Best lap ${race.bestLap ? race.bestLap.toFixed(3) : '—'} seconds.`);
  }
}

// ---- Screenshot mode: stage, paint twice, signal readiness ----
function runShot(name) {
  try {
    const staged = stageShot(name);
    if (staged.kind === 'garage') {
      drawGarage(ctx, staged.tracks, staged.selCar, staged.selTrack, 0);
    } else {
      race = staged.race;
      effects = staged.effects;
      if (staged.camera === 'grid') {
        // Frame the whole grid in the lower half: the camera looks ahead
        // past the pack, so the big countdown numeral sits over the road
        // ahead instead of on top of the cars.
        const p = race.player;
        camera.x = p.x + Math.cos(p.angle) * 430;
        camera.y = p.y + Math.sin(p.angle) * 430;
        camera.zoom = 0.58;
        const b = race.track.bounds;
        const halfW = VIEW_W / 2 / camera.zoom;
        const halfH = VIEW_H / 2 / camera.zoom;
        camera.view = { x0: camera.x - halfW - 80, y0: camera.y - halfH - 80, x1: camera.x + halfW + 80, y1: camera.y + halfH + 80 };
        void b;
      } else {
        updateCamera(0, true);
      }
      drawRaceFrame(ctx, race, effects, camera);
    }
    let painted = 0;
    const paint = () => {
      if (staged.kind === 'garage') {
        drawGarage(ctx, staged.tracks, staged.selCar, staged.selTrack, 0);
      } else {
        drawRaceFrame(ctx, race, effects, camera);
      }
      painted += 1;
      if (painted < 2) requestAnimationFrame(paint);
      else window.__shotReady = true;
    };
    requestAnimationFrame(paint);
  } catch (err) {
    window.__shotError = String(err && err.message ? err.message : err);
    throw err;
  }
}

if (shotName) {
  runShot(shotName);
} else {
  let last = performance.now();
  let accumulator = 0;
  function frame(now) {
    const frameDt = Math.min(MAX_FRAME, (now - last) / 1000);
    last = now;
    accumulator += frameDt;
    let steps = 0;
    while (accumulator >= STEP && steps < 8) {
      stepGame(STEP);
      accumulator -= STEP;
      steps += 1;
    }
    if (steps === 8) accumulator = 0;
    drawFrame();
    endFrame(input);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

export { race, camera };
