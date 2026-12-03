// Boot and the one loop. The circuit is built once, the race runs in fixed 1/60 s steps (several
// in a slow frame, none in a fast one), and the renderer paints whatever is there. The game moves
// between three screens: the title, the race, and the flag.
//
// ?seed=N fixes the field's trim and the scenery. ?shot=race|start|drift|finish stages that
// screenshot instead of running the loop: the real race is played forward under the autopilot,
// then the frame is frozen and window.__shotReady is set once it has been painted.

import { STEP } from './config.js';
import { LIGHTS_AT, createRace, stepRace } from './race.js';
import { buildTrack } from './track.js';
import { createInput, ACTION_RESTART, ACTION_START } from './input.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 1;

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');
const track = buildTrack();
const renderer = createRenderer(canvas);
const view = { screen: 'title', shot: null, seed, clock: 0 };

function newRace() {
  return createRace(track, { seed });
}

function announce(message) {
  statusLine.textContent = message;
}

// ---- the screenshot path: stage it, paint it twice, freeze ----
if (shotName) {
  const race = newRace();
  const staged = stageShot(shotName, race, { seed });
  view.screen = staged.screen;
  view.shot = staged.shot;
  let painted = 0;
  function paint() {
    renderer.draw(race, view);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
} else {
  runGame();
}

function runGame() {
  const input = createInput(canvas);
  let race = newRace();
  // The title screen stands on the grid with every lamp lit.
  race.time = LIGHTS_AT[LIGHTS_AT.length - 1];
  race.lights = LIGHTS_AT.length;
  let screen = 'title';
  let accumulator = 0;
  let last = performance.now();

  function startRace() {
    race = newRace();
    accumulator = 0;
    screen = 'racing';
    announce('Race started. Three laps.');
  }

  function handleActions() {
    const actions = input.takeActions();
    if (screen === 'title') {
      if (actions & ACTION_START) startRace();
      return;
    }
    if (screen === 'finished' && (actions & (ACTION_START | ACTION_RESTART))) startRace();
    else if (actions & ACTION_RESTART) startRace();
  }

  function stepOnce() {
    // The player's keys drive the first car; the rivals drive themselves.
    const controls = race.cars.map(() => null);
    controls[0] = input.controls();
    stepRace(race, controls, STEP);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    view.clock = now / 1000;
    handleActions();

    if (screen === 'racing') {
      while (accumulator >= STEP) {
        stepOnce();
        accumulator -= STEP;
        if (race.phase === 'over') {
          screen = 'finished';
          accumulator = 0;
          announce(`Finished. Position ${race.cars[0].place}.`);
          break;
        }
      }
    } else {
      accumulator = 0;
    }

    view.screen = screen;
    renderer.draw(race, view);
  }

  announce('Race the Sea Wall. Click to start.');
  requestAnimationFrame(frame);
}
