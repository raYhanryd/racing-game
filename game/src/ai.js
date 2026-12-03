// The three rivals: a racing line to follow, braking points planned from the corner ahead, a side
// to pass on, and a field that stays together. A driver reads the same controls the player's keys
// produce (throttle, brake, steer), so the rivals drive the car's own physics and cannot cheat.
// No DOM: the harness runs this under node.

import { AI, PHYSICS } from './config.js';
import { wrapAngle } from './track.js';

const clamp = (value, low, high) => (value < low ? low : value > high ? high : value);

/** One rival's brain. `pace` scales its corner speeds, `bias` shifts its line, `late` its brakes. */
export function createDriver(car, options = {}) {
  return {
    id: car.spec.id,
    pace: options.pace ?? 1,
    bias: options.bias ?? 0,
    brakeUse: options.brakeUse ?? AI.brakeUse,
    /** Which way it steps out when a car is in the way: 1 is left of the line, -1 right. */
    side: options.side ?? 1,
    /** The engine trim the field's elastic pulls it by, so a spread field closes up. */
    trim: 1,
    stuck: 0,
    reverse: 0,
    using: 0,
  };
}

/**
 * The speed the corner at `index` can be taken at, from the tyre's lateral limit and the road's
 * grip there. The crest costs speed twice: less grip to turn with, and less brake to slow with.
 */
export function cornerSpeed(car, track, index) {
  const curvature = Math.abs(track.curvature[index]);
  const grip = track.surface(index, 0).grip;
  if (curvature < 1e-6) return Infinity;
  return Math.sqrt((PHYSICS.gripLat * grip * car.spec.handling) / curvature);
}

/** The fastest the car may still be going `distance` units before a corner that allows `limit`. */
function reachable(limit, distance, decel) {
  if (limit === Infinity) return Infinity;
  return Math.sqrt(limit * limit + 2 * decel * distance);
}

/**
 * The throttle, brake and steer for one step. `cars` is the whole field, so a rival can see who is
 * alongside and leave room; `dt` only tunes how fast the elastic field closes up.
 */
export function driveCar(driver, car, cars, track, dt) {
  const forwardX = Math.cos(car.h);
  const forwardY = Math.sin(car.h);
  const s = car.s;

  // Where to aim: a point down the road, on the racing line, nudged for anyone alongside.
  const look = AI.lookBase + AI.lookSpeed * car.speed;
  let offset = track.pose(s + look).line + driver.bias;
  let nearestAhead = Infinity;
  for (let i = 0; i < cars.length; i += 1) {
    const other = cars[i];
    if (other === car || other === undefined) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const ahead = dx * forwardX + dy * forwardY;
    const alongside = -dx * forwardY + dy * forwardX;
    if (ahead < -20 || ahead > 190 || Math.abs(alongside) > 92) continue;
    const distance = Math.hypot(dx, dy);
    if (distance < nearestAhead) nearestAhead = distance;
    // Step out of the way of the car in front: the side it is not on, and never off the road.
    const room = 92 - Math.abs(alongside);
    offset += (alongside >= 0 ? -AI.passRoom : AI.passRoom) * (room / 92) * (ahead < 70 ? 1 : 0.4);
  }
  const limit = track.halfWidth * 0.82;
  offset = clamp(offset, -limit, limit);

  const target = track.point(s + look, offset);
  const toTarget = Math.atan2(target.y - car.y, target.x - car.x);
  const headingError = wrapAngle(toTarget - car.h);
  // The velocity's own angle lets a sliding car counter-steer instead of ploughing on.
  const slide = car.speed > 40 ? wrapAngle(Math.atan2(car.vy, car.vx) - car.h) : 0;
  const steer = clamp(headingError * AI.steerGain - slide * AI.slideGain, -1, 1);

  // Braking points: walk the road ahead and take the tightest speed still reachable from here.
  let speedTarget = car.spec.top * driver.trim;
  const planStep = 14;
  for (let d = 0; d <= AI.planAhead; d += planStep) {
    const index = track.indexOf(s + d);
    const grip = track.surface(index, 0).grip;
    const decel = PHYSICS.brake * (0.45 + 0.55 * grip) * 0.9;
    const allowed = cornerSpeed(car, track, index) * driver.brakeUse;
    const reach = reachable(allowed, d, decel);
    if (reach < speedTarget) speedTarget = reach;
  }
  speedTarget *= driver.pace * driver.trim;

  let throttle = 0;
  let brake = 0;
  const speed = car.speed;
  if (speed < speedTarget - 8) {
    throttle = clamp(0.42 + (speedTarget - speed) / 55, 0.42, 1);
  } else if (speed > speedTarget + 14) {
    brake = clamp((speed - speedTarget) / 60, 0.25, 1);
  } else {
    throttle = 0.28;
  }

  // Nose to tail: a rival lifts when it is close behind another car rather than driving through it.
  if (nearestAhead < 62 && speed > 120) {
    throttle *= 0.35;
    if (nearestAhead < 42) brake = Math.max(brake, 0.45);
  }

  // The elastic that keeps the field in one picture: a car that has dropped back runs a little
  // harder, a car that is clear of the field a little softer. It is small on purpose.
  let leader = car.progress;
  for (let i = 0; i < cars.length; i += 1) {
    const other = cars[i];
    if (other !== undefined && other.progress > leader) leader = other.progress;
  }
  const goal = 1 + clamp((leader - car.progress) / 2400, 0, 1) * AI.closeUp * 0.09;
  driver.trim += (goal - driver.trim) * clamp(dt * 0.35, 0, 1);

  // Stuck against a wall or a stopped car: back up for a moment, then try again.
  if (speed < 26 && driver.reverse <= 0 && brake === 0 && throttle > 0.3) driver.stuck += dt;
  else driver.stuck = Math.max(0, driver.stuck - dt * 2);
  if (driver.stuck > 1.1) {
    driver.stuck = 0;
    driver.reverse = 0.75;
  }
  if (driver.reverse > 0) {
    driver.reverse -= dt;
    return { throttle: 0, brake: 1, steer: -Math.sign(headingError || 1) };
  }

  return { throttle, brake, steer };
}
