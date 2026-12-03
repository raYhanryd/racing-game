// A race: four cars, three laps, the lights, the positions, the lap times and the finish. It owns
// the clock and the field's order, and it is the only place that decides what a lap is worth. The
// rivals' brains are passed in, so the same race runs under a player's keys or under the
// autopilot the screenshots use. No DOM.

import { CARS, STEP, TRACK } from './config.js';
import { createCar, separateCars, stepCar } from './car.js';
import { createDriver, driveCar } from './ai.js';
import { createRandom } from './random.js';

/** When each of the five start lamps lights, in seconds from the grid forming. */
export const LIGHTS_AT = [0.7, 1.3, 1.9, 2.5, 3.1];
/** When they all go out and the race is on. */
export const GREEN_AT = 3.8;

const SKID_LIMIT = 1400;

/** The three rivals' characters: how hard they lean on the car, their line, and their side. */
const PROFILES = [
  { pace: 1, bias: 0, side: -1 },
  { pace: 0.995, bias: -10, side: 1 },
  { pace: 1.002, bias: 12, side: -1 },
  { pace: 0.988, bias: 4, side: 1 },
];
const SKID_STEP = 1;

/** The field on the grid: the player's car on the pole, three rivals behind. */
export function createRace(track, options = {}) {
  const random = createRandom(options.seed ?? 1);
  const cars = CARS.map((spec, index) => {
    const pose = track.point(-(TRACK.grid.firstRow + Math.floor(index / 2) * TRACK.grid.rowGap), index % 2 === 0 ? -TRACK.grid.column : TRACK.grid.column);
    const car = createCar(spec, pose);
    car.index = track.nearest(car.x, car.y, -1);
    car.s = track.samples[car.index].s;
    car.lap = 1;
    car.pending = true;
    car.cp = 0;
    car.progress = car.s - track.length;
    car.place = index + 1;
    car.lapStart = 0;
    car.bestLap = 0;
    return car;
  });
  return {
    track,
    cars,
    drivers: cars.map((car, index) => {
      const profile = { ...PROFILES[index % PROFILES.length], ...options.drivers?.[index] };
      // The seed trims each car a hair either way: a different seed is a different race, but
      // the same seed is always the same race, down to the last centimetre.
      return createDriver(car, {
        ...profile,
        pace: profile.pace + (random() - 0.5) * 0.008,
        bias: profile.bias + (random() - 0.5) * 5,
      });
    }),
    laps: TRACK.laps,
    /** 'lights' while the grid waits, then 'racing', then 'over' once the player is home. */
    phase: 'lights',
    time: 0,
    lights: 0,
    step: 0,
    skids: [],
    skidSeed: 0,
    /** Race-control notes the renderer reads: a lap, a pass, the flag. */
    events: [],
    finishers: [],
    contacts: 0,
  };
}

/** The lamps lit at a time on the grid: none before the first, all five until the green. */
export function litLamps(time) {
  let lit = 0;
  for (let i = 0; i < LIGHTS_AT.length; i += 1) if (time >= LIGHTS_AT[i]) lit += 1;
  return lit;
}

function noteEvent(race, kind, car, extra) {
  race.events.push({ kind, car: car ? car.spec.id : null, time: race.time, ...extra });
  if (race.events.length > 24) race.events.shift();
}

/** A mark on the road, from the rear tyres of a car that is sliding. */
function laySkid(race, car) {
  if (car.speed < 50) return;
  const cos = Math.cos(car.h);
  const sin = Math.sin(car.h);
  const half = car.spec.length * 0.24;
  race.skids.push({
    x: car.x - cos * half,
    y: car.y - sin * half,
    h: car.h,
    width: car.spec.width * 0.62,
    strength: Math.min(1, car.slip / 190 + 0.25),
    time: race.time,
  });
  if (race.skids.length > SKID_LIMIT) race.skids.splice(0, race.skids.length - SKID_LIMIT);

}

/** Move one car and settle what the move did to its lap: the checkpoints, the line, the clock. */
function advanceCar(race, car, control, dt) {
  const track = race.track;
  const index = track.nearest(car.x, car.y, car.index);
  const lateral = track.lateral(index, car.x, car.y);
  const surface = track.surface(index, lateral);
  car.index = index;
  car.lateral = lateral;

  const before = car.s;
  stepCar(car, dt, control, surface);
  if (car.marking && surface.kind !== 'runoff' && race.step % SKID_STEP === 0) laySkid(race, car);

  const nowIndex = track.nearest(car.x, car.y, car.index);
  car.index = nowIndex;
  const s = track.samples[nowIndex].s;
  car.s = s;

  // Checkpoints: pass them in order, or the lap at the line does not count.
  if (car.cp < track.checkpoints.length) {
    const gate = track.checkpoints[car.cp];
    let reach = gate - nowIndex;
    if (reach < -track.count / 2) reach += track.count;
    if (reach <= 2 && reach >= -track.count / 2) car.cp += 1;
  }

  // Crossing the line: a jump backwards in s larger than half a lap is a full lap forward.
  const lapJump = before - s > track.length / 2;
  if (lapJump) {
    if (car.pending) {
      car.pending = false;
      car.lap = 1;
      car.cp = 0;
      car.lapStart = race.time;
      noteEvent(race, 'green', car);
    } else if (car.cp >= track.checkpoints.length) {
      const lapTime = race.time - car.lapStart;
      car.lapTimes.push(lapTime);
      if (car.bestLap === 0 || lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapStart = race.time;
      car.cp = 0;
      if (car.lap >= race.laps) {
        car.finished = true;
        car.finishTime = race.time;
        race.finishers.push(car);
        car.place = race.finishers.length;
        noteEvent(race, 'finish', car, { place: car.place });
      } else {
        car.lap += 1;
        noteEvent(race, 'lap', car, { lap: car.lap });
      }
    }
  }

  car.progress = car.pending ? car.s - track.length : (car.lap - 1) * track.length + car.s;
}

/** Positions on the road: a finished car by the order it finished in, everyone else by distance. */
export function placeField(race) {
  const order = race.cars.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  for (let i = 0; i < order.length; i += 1) order[i].place = i + 1;
  return order;
}

/** The gap, in seconds, from `car` back to the car ahead of it on the road. */
export function gapAhead(race, car) {
  const order = placeField(race);
  const place = order.indexOf(car);
  if (place <= 0) return null;
  const ahead = order[place - 1];
  const speed = Math.max(120, car.speed);
  return (ahead.progress - car.progress) / speed;
}

/**
 * One fixed step of the whole race: the lights, then every car under its control, then the
 * contacts, then the order. `controls` is optional: with none the fields' own drivers drive.
 */
export function stepRace(race, controls, dt = STEP) {
  if (race.phase === 'lights') {
    race.time += dt;
    race.lights = litLamps(race.time);
    if (race.time >= GREEN_AT) {
      race.phase = 'racing';
      race.time = 0;
      race.lights = 0;
      for (const car of race.cars) car.lapStart = 0;
      noteEvent(race, 'start');
    }
    return;
  }
  race.step += 1;
  race.time += dt;
  const field = race.cars;
  for (let i = 0; i < field.length; i += 1) {
    const car = field[i];
    const control = controls?.[i] ?? driveCar(race.drivers[i], car, field, race.track, dt);
    advanceCar(race, car, control, dt);
  }

  for (let i = 0; i < field.length; i += 1) {
    for (let j = i + 1; j < field.length; j += 1) {
      if (separateCars(field[i], field[j]) > 0) {
        field[i].contact = 0.6;
        field[j].contact = 0.6;
        race.contacts += 1;
      }
    }
  }

  placeField(race);
  const player = field[0];
  if (player.finished) race.phase = 'over';
}

/** Drive the whole field with the autopilot for `seconds`: what the screenshots and the harness run. */
export function driveRace(race, seconds, dt = STEP) {
  const steps = Math.round(seconds / dt);
  const controls = race.cars.map(() => null);
  for (let i = 0; i < steps; i += 1) {
    for (let c = 0; c < race.cars.length; c += 1) {
      controls[c] = driveCar(race.drivers[c], race.cars[c], race.cars, race.track, dt);
    }
    stepRace(race, controls, dt);
  }
  return race;
}

/** The whole race to the flag under the autopilot, for tuning: returns the classified field. */
export function simulate(race, maxSeconds = 240, dt = STEP) {
  const steps = Math.round(maxSeconds / dt);
  const controls = race.cars.map(() => null);
  for (let i = 0; i < steps; i += 1) {
    for (let c = 0; c < race.cars.length; c += 1) {
      controls[c] = driveCar(race.drivers[c], race.cars[c], race.cars, race.track, dt);
    }
    stepRace(race, controls, dt);
    if (race.cars.every((car) => car.finished)) break;
  }
  return placeField(race);
}
