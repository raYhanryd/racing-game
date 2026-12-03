// The four staged screenshots behind ?shot=race|start|drift|finish. Each one builds a fresh race
// and plays the real rules forward under the autopilot until the frame it wants arrives, then
// hands the race back frozen: main.js stops stepping and paints it twice. The staging never
// draws anything itself and never invents a pose, so a frame is a frame the game could have
// reached with a player at the wheel.

import { STEP } from './config.js';
import { LIGHTS_AT, stepRace } from './race.js';
import { driveCar } from './ai.js';

export const SHOT_NAMES = ['race', 'start', 'drift', 'finish'];

/** One step of the whole field under the rivals' own brains. */
function advance(race) {
  const controls = race.cars.map((car, index) => driveCar(race.drivers[index], car, race.cars, race.track, STEP));
  stepRace(race, controls, STEP);
}

/** Where a car is on the circuit: the segment it is on and how far along that segment. */
function place(car, track) {
  const sample = track.samples[car.index];
  return { segment: sample.seg, frac: sample.frac, s: sample.s };
}

/**
 * Stage `name` on `race` and return the view the renderer needs. The autopilot is left running
 * only until the condition is met; after this returns nothing moves again.
 */
export function stageShot(name, race, options = {}) {
  const track = race.track;
  const player = race.cars[0];

  if (name === 'start') {
    // The grid waiting on the fifth lamp: four cars staggered, every light red.
    while (race.phase === 'lights' && race.lights < LIGHTS_AT.length) advance(race);
    return { screen: 'racing', shot: 'start', seed: options.seed ?? 1, clock: 0 };
  }

  if (name === 'drift') {
    // Brakes later than anyone should: the rear steps out at the north hairpin, and the player is
    // running in the pack rather than clear of it, so the HUD has a gap to report.
    race.drivers[0].pace = 0.945;
    race.drivers[0].brakeUse = 1.24;
    for (let i = 0; i < 5400; i += 1) {
      advance(race);
      const here = place(player, track);
      // Sliding, in the hairpin, with the pack up the road: the HUD has a gap to report.
      let clear = true;
      for (const other of race.cars) {
        if (other !== player && Math.hypot(other.x - player.x, other.y - player.y) < 210) clear = false;
      }
      if (here.segment === 'north-hairpin' && player.slip > 110 && player.marking && clear) break;
    }
    return { screen: 'racing', shot: 'drift', seed: options.seed ?? 1, clock: 0 };
  }

  if (name === 'finish') {
    // A last lap with the bit between its teeth, then the frame a third of a second after the
    // flag: the gantry overhead, the final position on the panel, the car just over the line.
    race.drivers[0].pace = 1.045;
    race.drivers[0].brakeUse = 1;
    for (let i = 0; i < 6000; i += 1) {
      advance(race);
      if (player.finished) break;
    }
    for (let i = 0; i < Math.round(0.34 / STEP); i += 1) advance(race);
    return { screen: 'finished', shot: 'finish', seed: options.seed ?? 1, clock: 0 };
  }

  // race (and any unknown name): lap 2 of 3, broadside in the east sweeper, whole circuit in frame.
  for (let i = 0; i < 6000; i += 1) {
    advance(race);
    const here = place(player, track);
    if (player.lap === 2 && here.segment === 'east-bend' && here.frac > 0.4 && here.frac < 0.62 && player.speed > 380) break;
  }
  return { screen: 'racing', shot: 'race', seed: options.seed ?? 1, clock: 0 };
}
