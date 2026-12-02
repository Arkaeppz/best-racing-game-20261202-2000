// Race state: the screens (garage → countdown → race → results), ordered
// checkpoint lap counting, live positions, lap times and the finish table.
// A lap counts only on a full ordered pass of every checkpoint — no shortcut
// ever banks a lap.
import { LAP_COUNT } from './config.js';
import { createCar, stepCar, slipstreamBonus } from './car-physics.js';
import { createRival, stepRival } from './rival-ai.js';
import { gridSlot, pointAt } from './tracks.js';
import { createRandom } from './random.js';

export const SCREEN_GARAGE = 'garage';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_RACE = 'race';
export const SCREEN_RESULTS = 'results';

export const CARS = [
  { id: 'spark', name: 'VOLT SPARK', color: '#ffd23e', dark: '#c79a12', topSpeed: 640, accel: 430, grip: 7.5, driftGrip: 1.6, brake: 620, reverseAccel: 260, reverseSpeed: 170, body: 'wedge', blurb: 'Top speed king, loose tail' },
  { id: 'ember', name: 'EMBER GT', color: '#e8443c', dark: '#a52a24', topSpeed: 610, accel: 470, grip: 8.6, driftGrip: 1.9, brake: 660, reverseAccel: 280, reverseSpeed: 180, body: 'coupe', blurb: 'The balanced all-rounder' },
  { id: 'tide', name: 'TIDE RUNNER', color: '#2fb3c9', dark: '#1d7d8f', topSpeed: 585, accel: 460, grip: 10.5, driftGrip: 2.4, brake: 700, reverseAccel: 280, reverseSpeed: 180, body: 'round', blurb: 'Grips like it is on rails' },
  { id: 'mule', name: 'STONE MULE', color: '#e8862e', dark: '#a85c14', topSpeed: 560, accel: 560, grip: 9.2, driftGrip: 2.0, brake: 680, reverseAccel: 300, reverseSpeed: 190, body: 'boxy', blurb: 'Muscle off the line' },
  { id: 'hawk', name: 'NIGHT HAWK', color: '#7a5cff', dark: '#4c34a8', topSpeed: 655, accel: 390, grip: 8.0, driftGrip: 1.7, brake: 600, reverseAccel: 250, reverseSpeed: 160, body: 'long', blurb: 'Long nose, long straights' },
  { id: 'pocket', name: 'POCKET ROCKET', color: '#58c94e', dark: '#35852c', topSpeed: 600, accel: 520, grip: 9.0, driftGrip: 1.4, brake: 720, reverseAccel: 300, reverseSpeed: 190, body: 'kart', blurb: 'Tiny, twitchy, drifts forever' },
];

const RIVAL_SKILLS = [0.97, 0.95, 0.93, 0.91, 0.89, 0.87, 0.85];

export function createRace(tracks, trackIndex, carIndex, seed) {
  const track = tracks[trackIndex];
  const rng = createRandom(seed);
  const cars = [];
  const playerStats = CARS[carIndex];
  // Player starts last on the grid (P8) — overtaking is the game.
  const order = [];
  for (let i = 0; i < 7; i += 1) order.push(CARS[(carIndex + 1 + i) % CARS.length]);
  order.push(playerStats);
  for (let i = 0; i < 8; i += 1) {
    const slot = gridSlot(track, i);
    const stats = order[i];
    const car = createCar(stats, slot.x, slot.y, slot.angle);
    car.s = slot.s;
    car.sRaw = slot.s;
    cars.push(car);
  }
  const rivals = [];
  for (let i = 0; i < 7; i += 1) {
    const skillScale = RIVAL_SKILLS[i];
    const base = cars[i].stats;
    rivals.push(createRival(cars[i], {
      topSpeed: base.topSpeed * skillScale,
      accel: base.accel * skillScale,
      grip: base.grip,
      driftGrip: base.driftGrip,
      brake: base.brake,
      reverseAccel: base.reverseAccel,
      reverseSpeed: base.reverseSpeed,
    }, rng()));
  }
  return {
    tracks,
    trackIndex,
    track,
    carIndex,
    seed,
    cars,
    player: cars[7],
    rivals,
    screen: SCREEN_GARAGE,
    countdown: 0,
    countdownShown: 3,
    time: 0,
    raceTime: 0,
    lapStartTime: 0,
    lapTimes: [],
    bestLap: 0,
    position: 8,
    message: '',
    messageTime: 0,
    finished: false,
    results: [],
    flash: 0,
  };
}

export function startCountdown(race) {
  race.screen = SCREEN_COUNTDOWN;
  race.countdown = 3.0;
  race.countdownShown = 3;
  race.time = 0;
  race.raceTime = 0;
  race.lapStartTime = 0;
  race.lapTimes = [];
  race.bestLap = 0;
  race.message = '';
  race.finished = false;
  race.results = [];
}

function showMessage(race, text, seconds) {
  race.message = text;
  race.messageTime = seconds;
}

// Advance one fixed step. input is the player's control state.
export function stepRace(race, input, effects, dt) {
  race.time += dt;
  if (race.messageTime > 0) race.messageTime -= dt;
  if (race.screen === SCREEN_COUNTDOWN) {
    race.countdown -= dt;
    const shown = Math.ceil(race.countdown);
    if (shown !== race.countdownShown) {
      race.countdownShown = shown;
      if (shown <= 0) {
        race.screen = SCREEN_RACE;
        race.lapStartTime = 0;
        showMessage(race, 'GO!', 0.9);
      }
    }
    return;
  }
  if (race.screen !== SCREEN_RACE) return;
  race.raceTime += dt;

  // Player (drafting bonus applies after the physics step).
  const player = race.player;
  const draft = slipstreamBonus(player, race.cars);
  stepCar(player, input, race.track, dt);
  if (draft) player.speed = Math.min(player.speed + 18 * dt, player.stats.topSpeed + 55);

  // Rivals.
  for (const rival of race.rivals) {
    const ctrl = stepRival(rival, race.track, dt, player.progress, race.time);
    stepCar(rival.car, ctrl, race.track, dt);
  }

  // Progress, checkpoints, laps, positions.
  const { track } = race;
  for (const car of race.cars) {
    // Ordered checkpoints, tested on the UNWRAPPED arc distance: a checkpoint
    // is passed the moment the car crosses its position, even when a
    // corner-cutting jump carries it past the window in a single step. A lap
    // counts only on a full ordered pass — no shortcut ever banks a lap.
    while (car.checkpoint < track.checkpointCount) {
      const cpPos = car.lap * track.length + track.checkpoints[car.checkpoint];
      if (car.sRaw < cpPos) break;
      car.checkpoint += 1;
      if (car.checkpoint >= track.checkpointCount) {
        car.checkpoint = 0;
        car.lap += 1;
        if (car === player) {
          const lapTime = race.raceTime - race.lapStartTime;
          race.lapTimes.push(lapTime);
          if (!race.bestLap || lapTime < race.bestLap) race.bestLap = lapTime;
          race.lapStartTime = race.raceTime;
          if (car.lap < LAP_COUNT) showMessage(race, car.lap === LAP_COUNT - 1 ? 'FINAL LAP' : `LAP ${car.lap + 1}`, 1.4);
        }
      }
    }
    car.progress = car.lap * track.length + car.sRaw;
  }
  const order = [...race.cars].sort((a, b) => b.progress - a.progress);
  race.position = order.indexOf(player) + 1;

  // Finish: the player crosses the line after lap 3.
  if (player.lap >= LAP_COUNT && !race.finished) {
    player.finished = true;
    player.finishTime = race.raceTime;
    race.finished = true;
    showMessage(race, 'FINISH!', 2.2);
  }
  // Rivals keep racing to the line so the table fills in.
  for (const car of race.cars) {
    if (car !== player && car.lap >= LAP_COUNT && !car.finished) {
      car.finished = true;
      car.finishTime = race.raceTime + (car.progress < player.progress ? 0.4 : -0.4);
    }
  }
  const allDone = race.cars.every((c) => c.finished || c.lap >= LAP_COUNT);
  // The table fills in as rivals cross the line; give them 25 s after the
  // player before the results go up, so a close field shows times, not DNFs.
  if (race.finished && (allDone || race.raceTime - player.finishTime > 25)) {
    race.screen = SCREEN_RESULTS;
    const sorted = [...race.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    race.results = sorted.map((car, i) => ({
      pos: i + 1,
      name: car.stats.name,
      color: car.stats.color,
      isPlayer: car === player,
      time: car.finished ? car.finishTime : 0,
      gap: car === sorted[0] ? 0 : (car.finished ? car.finishTime - sorted[0].finishTime : -1),
    }));
  }
}

export function formatTime(seconds) {
  if (!seconds || seconds <= 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export function lapDisplay(race) {
  return Math.min(race.player.lap + 1, LAP_COUNT);
}
