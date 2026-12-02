// Keyboard and mouse input. Arrows/WASD drive, Space or Shift is the
// handbrake, Enter confirms, Esc pauses, M mutes. Keys are tracked as a set
// so the fixed-step loop reads the same state every step.
export const ACTION_CONFIRM = 'confirm';
export const ACTION_PAUSE = 'pause';
export const ACTION_MUTE = 'mute';
export const ACTION_LEFT = 'left';
export const ACTION_RIGHT = 'right';
export const ACTION_UP = 'up';
export const ACTION_DOWN = 'down';

const KEY_ACTIONS = {
  ArrowUp: ACTION_UP,
  KeyW: ACTION_UP,
  ArrowDown: ACTION_DOWN,
  KeyS: ACTION_DOWN,
  ArrowLeft: ACTION_LEFT,
  KeyA: ACTION_LEFT,
  ArrowRight: ACTION_RIGHT,
  KeyD: ACTION_RIGHT,
  Enter: ACTION_CONFIRM,
  Space: 'handbrake',
  ShiftLeft: 'handbrake',
  ShiftRight: 'handbrake',
  Escape: ACTION_PAUSE,
  KeyM: ACTION_MUTE,
  KeyP: ACTION_PAUSE,
};

export function createInput() {
  const input = {
    held: new Set(),
    pressed: new Set(),
    mouse: { x: 0, y: 0, clicked: false, clickX: 0, clickY: 0 },
    handbrake: false,
  };
  function onKeyDown(event) {
    const action = KEY_ACTIONS[event.code];
    if (!action) return;
    if (action === 'handbrake') input.handbrake = true;
    if (!event.repeat) input.pressed.add(action);
    input.held.add(action);
    event.preventDefault();
  }
  function onKeyUp(event) {
    const action = KEY_ACTIONS[event.code];
    if (!action) return;
    if (action === 'handbrake') input.handbrake = false;
    input.held.delete(action);
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => {
    input.held.clear();
    input.handbrake = false;
  });
  return input;
}

export function attachMouse(input, canvas) {
  canvas.addEventListener('mousemove', (event) => {
    const rect = canvas.getBoundingClientRect();
    input.mouse.x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    input.mouse.y = ((event.clientY - rect.top) / rect.height) * canvas.height;
  });
  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    input.mouse.clickX = ((event.clientX - rect.left) / rect.width) * canvas.width;
    input.mouse.clickY = ((event.clientY - rect.top) / rect.height) * canvas.height;
    input.mouse.clicked = true;
  });
}

// Read the current driving controls from the held keys.
export function readDrive(input) {
  const steer = (input.held.has(ACTION_LEFT) ? -1 : 0) + (input.held.has(ACTION_RIGHT) ? 1 : 0);
  return {
    throttle: input.held.has(ACTION_UP) ? 1 : 0,
    brake: input.held.has(ACTION_DOWN) ? 1 : 0,
    steer,
    handbrake: input.handbrake,
  };
}

export function consumePressed(input, action) {
  if (input.pressed.has(action)) {
    input.pressed.delete(action);
    return true;
  }
  return false;
}

export function endFrame(input) {
  input.pressed.clear();
  input.mouse.clicked = false;
}
