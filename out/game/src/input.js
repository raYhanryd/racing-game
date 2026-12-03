// Keyboard and mouse. Held keys become one step's worth of throttle, brake and steering; a click
// or a key press is queued once as an action, so a press between two frames is never lost and
// never counted twice. Nothing here is imported by the headless modules.

export const ACTION_START = 1;
export const ACTION_RESTART = 2;
export const ACTION_PAUSE = 4;

const THROTTLE = new Set(['ArrowUp', 'KeyW']);
const BRAKE = new Set(['ArrowDown', 'KeyS', 'Space']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const START = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const RESTART = new Set(['KeyR']);

export function createInput(target) {
  const held = { throttle: false, brake: false, left: false, right: false };
  let actions = 0;

  window.addEventListener('keydown', (event) => {
    if (THROTTLE.has(event.code)) held.throttle = true;
    else if (BRAKE.has(event.code)) held.brake = true;
    else if (LEFT.has(event.code)) held.left = true;
    else if (RIGHT.has(event.code)) held.right = true;
    else if (RESTART.has(event.code)) {
      if (!event.repeat) actions |= ACTION_RESTART;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (START.has(event.code)) {
      if (!event.repeat) actions |= ACTION_START;
    } else return;
    event.preventDefault();
  });

  window.addEventListener('keyup', (event) => {
    if (THROTTLE.has(event.code)) held.throttle = false;
    else if (BRAKE.has(event.code)) held.brake = false;
    else if (LEFT.has(event.code)) held.left = false;
    else if (RIGHT.has(event.code)) held.right = false;
  });

  // A key let go while the window is in the background never sends keyup: drop everything.
  window.addEventListener('blur', () => {
    held.throttle = false;
    held.brake = false;
    held.left = false;
    held.right = false;
  });

  // The mouse starts the race and restarts it; the keyboard drives.
  target.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    actions |= ACTION_START;
  });

  return {
    /** This step's controls: throttle, brake and a steering direction. */
    controls() {
      return {
        throttle: held.throttle ? 1 : 0,
        brake: held.brake ? 1 : 0,
        steer: (held.right ? 1 : 0) - (held.left ? 1 : 0),
      };
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
  };
}
