// The circuit: the centreline, its width, the surface under a car, the checkpoint gates and the
// start line. It builds once from the segment table in config.js and answers questions about a
// distance along the lap (s), so nothing here touches the DOM and the headless harness can import
// it. A lap runs from the start line (s = 0) forwards, always in the same direction.

import { TRACK } from './config.js';

const DEG = Math.PI / 180;

/** The centreline is kept at this spacing, in world units: fine enough for a 150-unit hairpin. */
const SAMPLE_STEP = 4;

/** Curvature is read this many samples ahead when the racing line is laid in. */
const LINE_LOOKAHEAD = 30;
/** How far to the inside a corner of full curvature pulls the racing line, in world units. */
const LINE_GAIN = 9200;

const clamp = (value, low, high) => (value < low ? low : value > high ? high : value);

function wrapAngle(a) {
  let angle = a;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

/**
 * Walk the segment chain and return the samples, one every SAMPLE_STEP world units, the last at
 * s = length sitting exactly on the first: the chain must close, and buildTrack throws if it does
 * not, which is what keeps a typo in config.js from shipping a broken lap.
 */
function walkSegments() {
  const segments = TRACK.segments;
  const samples = [];
  let x = TRACK.start.x;
  let y = TRACK.start.y;
  let heading = TRACK.start.heading * DEG;
  let s = 0;

  const push = (curv, seg, frac) => {
    samples.push({ x, y, h: heading, s, curv, seg, frac });
  };

  push(0, 'start', 0);
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (segment.kind === 'straight') {
      const steps = Math.max(1, Math.round(segment.length / SAMPLE_STEP));
      const step = segment.length / steps;
      for (let i = 1; i <= steps; i += 1) {
        x += Math.cos(heading) * step;
        y += Math.sin(heading) * step;
        s += step;
        push(0, segment.id, i / steps);
      }
    } else {
      const turn = segment.turn * DEG;
      const arcLength = Math.abs(turn) * segment.radius;
      const steps = Math.max(2, Math.round(arcLength / SAMPLE_STEP));
      const dTheta = turn / steps;
      const chord = 2 * segment.radius * Math.sin(Math.abs(dTheta) / 2);
      const curv = Math.sign(turn) / segment.radius;
      for (let i = 1; i <= steps; i += 1) {
        const mid = heading + dTheta / 2;
        x += Math.cos(mid) * chord;
        y += Math.sin(mid) * chord;
        heading += dTheta;
        s += chord;
        push(curv, segment.id, i / steps);
      }
    }
  }
  return { samples, s };
}

export function buildTrack() {
  const walked = walkSegments();
  const samples = walked.samples;
  const length = walked.s;
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (Math.hypot(last.x - first.x, last.y - first.y) > 0.5 || Math.abs(wrapAngle(last.h - first.h)) > 0.001) {
    throw new Error(`track: the segment chain does not close (${(last.x - first.x).toFixed(1)}, ${(last.y - first.y).toFixed(1)})`);
  }

  const count = samples.length;
  const ds = length / count;

  // Curvature, averaged over a short window so a sample's value is the corner it is in, not a spike.
  const smooth = new Float64Array(count);
  const window = 3;
  for (let i = 0; i < count; i += 1) {
    let sum = 0;
    for (let j = -window; j <= window; j += 1) sum += samples[(i + j + count) % count].curv;
    smooth[i] = sum / (window * 2 + 1);
  }

  // The racing line: the inside of the next corner, softened into a smooth offset along the
  // road's normal. Cars steer at this line; it is why the rivals look like drivers.
  const line = new Float64Array(count);
  const reach = Math.round(140 / ds);
  for (let i = 0; i < count; i += 1) {
    let peak = 0;
    for (let j = 0; j < reach; j += 1) {
      const k = smooth[(i + j) % count];
      if (Math.abs(k) > Math.abs(peak)) peak = k;
    }
    line[i] = clamp(peak * LINE_GAIN, -1, 1);
  }
  for (let pass = 0; pass < 24; pass += 1) {
    const copy = line.slice();
    for (let i = 0; i < count; i += 1) {
      line[i] = (copy[(i - 1 + count) % count] + copy[i] * 2 + copy[(i + 1) % count]) / 4;
    }
  }

  // A sample's grip and kind of surface. Zones are named by segment, so a length changed in
  // config.js cannot slide the crest off the hump.
  const zone = new Array(count).fill(null);
  for (let z = 0; z < TRACK.zones.length; z += 1) {
    const entry = TRACK.zones[z];
    for (let i = 0; i < count; i += 1) {
      if (samples[i].seg === entry.segment && samples[i].frac >= entry.from && samples[i].frac <= entry.to) zone[i] = entry.surface;
    }
  }

  const maxOffset = TRACK.roadHalfWidth * 0.7;
  const checkpointSpan = Math.round(count / TRACK.checkpoints);
  const checkpoints = [];
  for (let i = 0; i < TRACK.checkpoints; i += 1) checkpoints.push(i * checkpointSpan);

  const api = {
    length,
    count,
    ds,
    halfWidth: TRACK.roadHalfWidth,
    kerbWidth: TRACK.kerbWidth,
    samples,
    line,
    /** Smooth curvature per sample, 1/radius, signed: negative is a left-hander. */
    curvature: smooth,
    checkpoints,

    /** The lap fraction, 0..1, of a distance along the lap. */
    frac(s) {
      return (((s % length) + length) % length) / length;
    },

    /** The sample index nearest a distance along the lap, wrapped into the lap. */
    indexOf(s) {
      const wrapped = ((s % length) + length) % length;
      return Math.min(count - 1, Math.floor(wrapped / ds));
    },

    /** Interpolated pose at a distance along the lap, and the racing line's offset there. */
    pose(s) {
      const wrapped = ((s % length) + length) % length;
      const exact = wrapped / ds;
      const i = Math.floor(exact) % count;
      const j = (i + 1) % count;
      const t = exact - Math.floor(exact);
      const a = samples[i];
      const b = samples[j];
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        h: a.h + wrapAngle(b.h - a.h) * t,
        line: (line[i] + (line[j] - line[i]) * t) * maxOffset,
      };
    },

    /** A point on the road at distance s, `lateral` units to the left of the centreline. */
    point(s, lateral = 0) {
      const pose = api.pose(s);
      return {
        x: pose.x - Math.sin(pose.h) * lateral,
        y: pose.y + Math.cos(pose.h) * lateral,
        h: pose.h,
      };
    },

    /** The sample index closest to a world point, searching a window around `hint` (or the lap). */
    nearest(x, y, hint = -1) {
      let best = -1;
      let bestDistance = Infinity;
      if (hint >= 0) {
        const span = 26;
        for (let j = -span; j <= span; j += 1) {
          const i = (hint + j + count) % count;
          const dx = samples[i].x - x;
          const dy = samples[i].y - y;
          const d = dx * dx + dy * dy;
          if (d < bestDistance) {
            bestDistance = d;
            best = i;
          }
        }
      } else {
        for (let i = 0; i < count; i += 1) {
          const dx = samples[i].x - x;
          const dy = samples[i].y - y;
          const d = dx * dx + dy * dy;
          if (d < bestDistance) {
            bestDistance = d;
            best = i;
          }
        }
      }
      return best;
    },

    /** How far a world point lies to the left of the centreline at a sample, in world units. */
    lateral(index, x, y) {
      const sample = samples[index];
      return -(x - sample.x) * Math.sin(sample.h) + (y - sample.y) * Math.cos(sample.h);
    },

    /** The surface a car sits on: its grip and what to call it. */
    surface(index, lateral) {
      const distance = Math.abs(lateral);
      const zoneKind = zone[index];
      if (distance > TRACK.roadHalfWidth + TRACK.kerbWidth) {
        return { grip: TRACK.surfaceGrip.runoff * (zoneKind === 'crest' ? 0.85 : 1), kind: 'runoff' };
      }
      if (distance > TRACK.roadHalfWidth) return { grip: TRACK.surfaceGrip.kerb, kind: 'kerb' };
      return {
        grip: TRACK.surfaceGrip[zoneKind ?? 'road'],
        kind: zoneKind ?? 'road',
      };
    },

    /** The starting grid, pole first, each slot a pose on the road. */
    grid(slots) {
      const out = [];
      for (let i = 0; i < slots; i += 1) {
        const row = Math.floor(i / 2);
        const side = i % 2 === 0 ? -1 : 1;
        const back = TRACK.grid.firstRow + row * TRACK.grid.rowGap;
        out.push(api.point(-back, side * TRACK.grid.column));
      }
      return out;
    },

    /** The first and last sample of a named segment, as distances along the lap. */
    segmentRange(id) {
      let from = -1;
      let to = -1;
      for (let i = 0; i < count; i += 1) {
        if (samples[i].seg !== id) continue;
        if (from === -1) from = samples[i].s;
        to = samples[i].s;
      }
      return { from, to };
    },

    /** The bounds of the road, kerbs included, padded: the camera fits this. */
    bounds() {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      const pad = TRACK.roadHalfWidth + TRACK.kerbWidth + 26;
      for (let i = 0; i < count; i += 1) {
        const sample = samples[i];
        if (sample.x < minX) minX = sample.x;
        if (sample.x > maxX) maxX = sample.x;
        if (sample.y < minY) minY = sample.y;
        if (sample.y > maxY) maxY = sample.y;
      }
      return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
    },
  };
  return api;
}

export { wrapAngle };
