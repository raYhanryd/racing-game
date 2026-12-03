// The car: throttle, brake, steering, grip, slip. One tyre model shared by the player and the
// rivals, stepped at a fixed dt. The velocity lives in world space and the body yaws on top of
// it, so a slide is what the numbers do, not an animation: the tyres can only pull the velocity
// round at gripLat, and whatever is left over is the car going sideways. No DOM here.

import { PHYSICS } from './config.js';

const clamp = (value, low, high) => (value < low ? low : value > high ? high : value);

/** A car on the grid, from a car table entry and a starting pose. */
export function createCar(spec, pose) {
  return {
    spec,
    x: pose.x,
    y: pose.y,
    h: pose.h,
    vx: 0,
    vy: 0,
    steer: 0,
    speed: 0,
    slip: 0,
    index: -1,
    lateral: 0,
    surface: { grip: 1, kind: 'road' },
    control: { throttle: 0, brake: 0, steer: 0 },
    /** True on the step the rear tyres were leaving marks. */
    marking: false,
    /** Seconds since the car last scraped another car, for the spark and the panel. */
    contact: 0,
    /** Set by race.js: lap, place, and the distance travelled along the racing line. */
    progress: 0,
    lap: 1,
    place: 1,
    finished: false,
    finishTime: 0,
    lapTimes: [],
  };
}

/**
 * Advance one car by dt under `control` ({ throttle, brake, steer } each 0..1, -1..1) on the
 * surface it is on. Returns nothing; the car is mutated in place.
 */
export function stepCar(car, dt, control, surface) {
  const spec = car.spec;
  const grip = surface.grip;
  const offRoad = surface.kind === 'runoff';

  car.control.throttle = control.throttle;
  car.control.brake = control.brake;
  car.control.steer = control.steer;
  car.surface = surface;

  let cos = Math.cos(car.h);
  let sin = Math.sin(car.h);
  let forward = car.vx * cos + car.vy * sin;
  let sideways = -car.vx * sin + car.vy * cos;

  // Steering: the lock the tyres can hold shrinks with speed (a fast car cannot be cranked to
  // full lock) and with grip (gravel turns less than asphalt). The wheel reaches it at a rate.
  const speed = Math.abs(forward);
  const lock = clamp((PHYSICS.gripLat * grip * PHYSICS.wheelbase * 1.15) / (speed * speed + 260), PHYSICS.steerMin, PHYSICS.steerMax);
  const wanted = control.steer * lock;
  const turnRate = PHYSICS.steerRate * lock * dt;
  car.steer += clamp(wanted - car.steer, -turnRate, turnRate);

  // Yaw: the bicycle model. It turns the body; the velocity keeps going where it was, which is
  // where the slip comes from below.
  const yaw = (forward / PHYSICS.wheelbase) * Math.tan(car.steer);
  car.h += yaw * dt;

  cos = Math.cos(car.h);
  sin = Math.sin(car.h);
  forward = car.vx * cos + car.vy * sin;
  sideways = -car.vx * sin + car.vy * cos;

  // Engine and brakes. The engine's pull falls away as the car nears its top speed, so a long
  // straight ends in a plateau rather than a wall.
  const top = spec.top * (offRoad ? PHYSICS.runoff.engine : 1);
  const ratio = clamp(forward / top, 0, 1);
  let accel = 0;
  if (control.throttle > 0 && forward > -30) {
    accel += PHYSICS.engine * spec.power * control.throttle * (1 - ratio * ratio) * (0.55 + 0.45 * grip);
  }
  if (control.brake > 0) {
    if (forward > 8) accel -= PHYSICS.brake * control.brake * (0.45 + 0.55 * grip);
    else accel -= PHYSICS.reverse * control.brake;
  }
  const roll = PHYSICS.roll * (offRoad ? PHYSICS.runoff.roll : 1);
  accel -= forward * roll + Math.sign(forward) * PHYSICS.drag;
  forward += accel * dt;
  if (forward < -130) forward = -130;

  // The tyres pull the sideways velocity back to zero, but only so hard: that limit is the whole
  // handling model. Braking leans on the front tyres and loosens the rear, which is how a late
  // brake at a hairpin becomes a slide.
  const latMax =
    PHYSICS.gripLat *
    grip *
    spec.handling *
    (1 - PHYSICS.brakeLoose * control.brake) *
    (offRoad ? PHYSICS.runoff.grip : 1);
  const pull = latMax * dt;
  if (sideways > pull) sideways -= pull;
  else if (sideways < -pull) sideways += pull;
  else sideways = 0;

  car.vx = forward * cos - sideways * sin;
  car.vy = forward * sin + sideways * cos;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  car.speed = Math.hypot(car.vx, car.vy);
  car.slip = Math.abs(sideways);
  car.marking = car.slip > PHYSICS.slipMark && car.speed > 60;
  if (car.contact > 0) car.contact -= dt;
}

/** Push two touching cars apart and take a little speed off both: the scrape. */
export function separateCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const smallest = PHYSICS.contact + (a.spec.width + b.spec.width) / 4;
  if (distance >= smallest || distance < 0.001) return 0;
  const nx = dx / distance;
  const ny = dy / distance;
  const overlap = (smallest - distance) / 2;
  a.x -= nx * overlap;
  a.y -= ny * overlap;
  b.x += nx * overlap;
  b.y += ny * overlap;
  const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (closing < 0) {
    const kick = -closing * 0.45;
    a.vx -= nx * kick;
    a.vy -= ny * kick;
    b.vx += nx * kick;
    b.vy += ny * kick;
  }
  return smallest - distance;
}
