// VOLTA GP — shared tuning constants. One place for every number the
// physics, camera and HUD agree on, so a tweak here moves the whole game.
export const VIEW_W = 1280;
export const VIEW_H = 720;
export const STEP = 1 / 60;
export const MAX_FRAME = 0.25;

// Race shape.
export const LAP_COUNT = 3;
export const FIELD_SIZE = 8;

// Car physics (world units are pixels, speeds px/s).
export const CAR_LENGTH = 46;
export const CAR_WIDTH = 24;
export const STEER_MAX = 0.055; // radians of heading change per step at full lock, scaled by speed
export const DRAG = 0.06; // 1/s, air drag on forward speed
export const ROLL_DRAG = 0.10; // 1/s, rolling resistance
export const OFFTRACK_DRAG = 2.2; // extra drag on grass/runoff
export const WALL_BOUNCE = 0.35; // outward speed kept after a wall hit
export const DRIFT_CHARGE_TIME = 0.9; // seconds of clean drift for a full boost
export const DRIFT_BOOST = 260; // px/s added on a clean drift exit
export const DRIFT_BOOST_TIME = 0.7; // seconds the boost lasts
export const SLIPSTREAM_RANGE = 260; // px behind a rival where drafting helps
export const SLIPSTREAM_BONUS = 55; // px/s top-speed bonus while drafting

// Camera.
export const CAM_BASE_ZOOM = 0.72;
export const CAM_SPEED_ZOOM = 0.11; // zoom pulled back at top speed
export const CAM_FOLLOW_RATE = 5.0; // 1/s exponential follow
export const CAM_LOOKAHEAD = 0.38; // seconds of velocity led ahead

// Palette — one dusk palette feeds track, scenery and HUD.
export const PALETTE = {
  grass: '#2e5d33',
  grassDark: '#274f2c',
  grassLight: '#35703a',
  asphalt: '#3b4048',
  asphaltInner: '#434954',
  edgeLine: '#e8e6da',
  centreLine: '#f2c94c',
  kerbRed: '#d8443c',
  kerbWhite: '#f2ede0',
  runoff: '#8a6f4d',
  wall: '#c9c2b2',
  water: '#2f6f9f',
  waterLight: '#4d90c2',
  sand: '#c9b489',
  gravel: '#9b8262',
  gravelDot: '#7d674a',
  boardNavy: '#17202b',
  concrete: '#787f88',
  smoke: 'rgba(220,220,220,0.55)',
  spark: '#ffd23e',
  hudPanel: 'rgba(12,16,22,0.72)',
  hudText: '#ffffff',
  hudAccent: '#ffd23e',
  hudDim: '#9fb0c3',
};
