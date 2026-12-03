// Drawing only: the race in, pixels out. Everything below is the game's own canvas code, no
// library: the coast, the circuit, the cars, the skid marks, the gantry and its lights, and the
// HUD panel that holds the lap, the position, the speed and the minimap. The camera fits the
// whole circuit inside the frame every frame, so the race always reads at a glance.

import { CAMERA, FONT_UI, PALETTE } from './config.js';
import { createRandom } from './random.js';
import { gapAhead } from './race.js';

const WIDTH = 1280;
const HEIGHT = 800;

/** The coast, in world units: the sea wall's outer edge sits on this line. */
const COAST_Y = 1406;

const clamp = (value, low, high) => (value < low ? low : value > high ? high : value);

/** Cars are drawn a shade larger than the physics makes them, so they read at this camera. */
const CAR_SCALE = 1.3;

/** Seconds to "12.34" or "1:02.34". */
export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.floor(rest);
  const hundredths = Math.floor((rest - whole) * 100);
  const tail = `${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
  return minutes > 0 ? `${minutes}:${tail}` : tail;
}

/** The frame's speed readout, in the units a dashboard would use. */
export function speedKmh(speed) {
  return Math.round(speed * 0.33);
}

function fitCamera(bounds) {
  const areaX = CAMERA.marginX;
  const areaY = CAMERA.marginTop;
  const areaW = WIDTH - CAMERA.marginX * 2;
  const areaH = HEIGHT - CAMERA.marginTop - CAMERA.marginBottom;
  const minY = bounds.minY;
  const maxY = bounds.maxY + CAMERA.sea;
  const width = bounds.maxX - bounds.minX;
  const height = maxY - minY;
  const scale = Math.min(areaW / width, areaH / height);
  return {
    scale,
    x: areaX + (areaW - width * scale) / 2 - bounds.minX * scale,
    y: areaY + (areaH - height * scale) / 2 - minY * scale,
  };
}

/** The road as paths: its outline, its centreline, and any contiguous stretch of it. */
function buildRoadPaths(track) {
  const outline = new Path2D();
  const centre = new Path2D();
  const half = track.halfWidth;
  const nx = (sample) => -Math.sin(sample.h);
  const ny = (sample) => Math.cos(sample.h);

  const first = track.samples[0];
  outline.moveTo(first.x + nx(first) * half, first.y + ny(first) * half);
  centre.moveTo(first.x, first.y);
  for (let i = 1; i < track.count; i += 1) {
    const sample = track.samples[i];
    outline.lineTo(sample.x + nx(sample) * half, sample.y + ny(sample) * half);
    centre.lineTo(sample.x, sample.y);
  }
  for (let i = track.count - 1; i >= 0; i -= 1) {
    const sample = track.samples[i];
    outline.lineTo(sample.x - nx(sample) * half, sample.y - ny(sample) * half);
  }
  outline.closePath();
  centre.closePath();
  return { outline, centre, nx, ny };
}

/** The stretch of road between two sample indices, as a closed polygon: the tunnel, the crest. */
function sectionPolygon(track, paths, from, to) {
  const polygon = new Path2D();
  const half = track.halfWidth;
  const start = track.samples[from];
  polygon.moveTo(start.x + paths.nx(start) * half, start.y + paths.ny(start) * half);
  for (let i = from + 1; i <= to; i += 1) {
    const sample = track.samples[i];
    polygon.lineTo(sample.x + paths.nx(sample) * half, sample.y + paths.ny(sample) * half);
  }
  for (let i = to; i >= from; i -= 1) {
    const sample = track.samples[i];
    polygon.lineTo(sample.x - paths.nx(sample) * half, sample.y - paths.ny(sample) * half);
  }
  polygon.closePath();
  return polygon;
}

/** Scenery that never changes: the scrub on the headland, the rocks, the buoys. */
function buildScenery(track) {
  const random = createRandom(20261202);
  const rocks = [];
  const buoys = [];
  const scrub = [];
  const splash = [];
  const bounds = track.bounds();
  for (let i = 0; i < 110; i += 1) {
    scrub.push({
      x: bounds.minX + random() * (bounds.maxX - bounds.minX),
      y: bounds.minY + random() * (COAST_Y - bounds.minY - 200),
      r: 8 + random() * 26,
      a: 0.05 + random() * 0.1,
    });
  }
  for (let i = 0; i < 24; i += 1) {
    rocks.push({
      x: bounds.minX - 40 + random() * 120,
      y: bounds.minY + random() * (COAST_Y - bounds.minY) * 0.8,
      r: 9 + random() * 20,
      a: random() * Math.PI,
    });
  }
  for (let i = 0; i < 14; i += 1) {
    buoys.push({ x: bounds.minX + random() * (bounds.maxX - bounds.minX), y: COAST_Y + 60 + random() * 150 });
  }
  for (let i = 0; i < 40; i += 1) {
    splash.push({ x: bounds.minX + random() * (bounds.maxX - bounds.minX), y: COAST_Y + 6 + random() * 90, w: 14 + random() * 40 });
  }
  // Three clusters of roofs on the headland: a town, and something to give the circuit its scale.
  const town = [];
  const centres = [
    { x: bounds.minX + (bounds.maxX - bounds.minX) * 0.24, y: bounds.minY + 150 },
    { x: bounds.minX + (bounds.maxX - bounds.minX) * 0.52, y: bounds.minY + 120 },
    { x: bounds.minX + (bounds.maxX - bounds.minX) * 0.78, y: bounds.minY + 180 },
  ];
  for (const centre of centres) {
    for (let gx = -3; gx <= 3; gx += 1) {
      for (let gy = -2; gy <= 2; gy += 1) {
        if (random() > 0.78) continue;
        const px = centre.x + gx * 62 + (random() - 0.5) * 8;
        const py = centre.y + gy * 52 + (random() - 0.5) * 8;
        let clear = true;
        for (let i = 0; i < track.count; i += 6) {
          const sample = track.samples[i];
          if (Math.hypot(sample.x - px, sample.y - py) < 250) { clear = false; break; }
        }
        if (!clear || py > COAST_Y - 150) continue;
        town.push({ x: px, y: py, w: 26 + random() * 22, h: 20 + random() * 16, tall: random() > 0.7 });
      }
    }
  }
  return { rocks, buoys, scrub, splash, town };
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  let cache = null;

  function ensure(race) {
    if (cache && cache.track === race.track) return cache;
    const track = race.track;
    const bounds = track.bounds();
    const paths = buildRoadPaths(track);
    const tunnel = [];
    const crest = [];
    for (let i = 0; i < track.count; i += 1) {
      const kind = track.surface(i, 0).kind;
      if (kind === 'tunnel') tunnel.push(i);
      if (kind === 'crest') crest.push(i);
    }
    cache = {
      track,
      bounds,
      camera: fitCamera(bounds),
      paths,
      scenery: buildScenery(track),
      tunnel: tunnel.length
        ? { from: tunnel[0], to: tunnel[tunnel.length - 1], polygon: sectionPolygon(track, paths, tunnel[0], tunnel[tunnel.length - 1]) }
        : null,
      crest: crest.length
        ? { from: crest[0], to: crest[crest.length - 1], polygon: sectionPolygon(track, paths, crest[0], crest[crest.length - 1]) }
        : null,
    };
    return cache;
  }

  function text(value, x, y, size, color, align = 'left', weight = '600') {
    context.font = `${weight} ${size}px ${FONT_UI}`;
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = 'alphabetic';
    context.fillText(value, x, y);
  }

  function panel(x, y, width, height, alpha = 0.82) {
    const r = 10;
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
    context.fillStyle = `rgba(7, 15, 21, ${alpha})`;
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 1.5;
    context.stroke();
  }

  // ---- the ground ----

  function coastY(x) {
    return COAST_Y + Math.sin(x * 0.011) * 7 + Math.sin(x * 0.0041 + 1.4) * 10;
  }

  function drawGround() {
    const bounds = cache.bounds;
    const left = bounds.minX - 500;
    const right = bounds.maxX + 500;
    const top = bounds.minY - 500;
    const bottom = bounds.maxY + CAMERA.sea + 200;

    // The water, all the way to the horizon and under everything else.
    context.fillStyle = PALETTE.seaDeep;
    context.fillRect(left, top, right - left, bottom - top);
    const gradient = context.createLinearGradient(0, COAST_Y, 0, COAST_Y + 420);
    gradient.addColorStop(0, PALETTE.seaLight);
    gradient.addColorStop(1, PALETTE.sea);
    context.fillStyle = gradient;
    context.fillRect(left, COAST_Y - 40, right - left, bottom - COAST_Y + 40);

    // The waves, banded so the water reads as water even at a glance.
    for (let row = 0; row < 7; row += 1) {
      context.beginPath();
      const y = COAST_Y + 26 + row * 46;
      for (let x = left; x <= right; x += 34) {
        const wobble = Math.sin(x * 0.012 + row * 1.9) * 7;
        if (x === left) context.moveTo(x, y + wobble);
        else context.lineTo(x, y + wobble);
      }
      context.strokeStyle = row < 2 ? 'rgba(196, 232, 240, 0.3)' : 'rgba(168, 216, 228, 0.14)';
      context.lineWidth = row < 2 ? 2.5 : 2;
      context.stroke();
    }
    for (const splash of cache.scenery.splash) {
      context.beginPath();
      context.ellipse(splash.x, splash.y, splash.w, 3, 0, 0, Math.PI * 2);
      context.fillStyle = 'rgba(214, 240, 246, 0.22)';
      context.fill();
    }

    // The headland.
    context.beginPath();
    context.moveTo(left, top);
    context.lineTo(right, top);
    context.lineTo(right, coastY(right));
    for (let x = right; x >= left; x -= 32) context.lineTo(x, coastY(x));
    context.closePath();
    context.fillStyle = PALETTE.land;
    context.fill();

    // Contour lines across the headland, so the land is country and not a field of colour.
    context.strokeStyle = 'rgba(150, 190, 175, 0.10)';
    context.lineWidth = 2;
    for (let line = 1; line <= 5; line += 1) {
      context.beginPath();
      for (let x = left; x <= right; x += 40) {
        const y = COAST_Y - 110 - line * 96 + Math.sin(x * 0.006 + line * 1.7) * 22 + Math.sin(x * 0.0021) * 40;
        if (x === left) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
    }
    // The cliff: a darker shelf of rock where the land falls away above the circuit.
    context.beginPath();
    for (let x = left; x <= right; x += 36) {
      const y = bounds.minY + 40 + Math.sin(x * 0.0045 + 0.6) * 26;
      if (x === left) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = 'rgba(12, 20, 20, 0.45)';
    context.lineWidth = 70;
    context.stroke();

    for (const blob of cache.scenery.scrub) {
      context.beginPath();
      context.arc(blob.x, blob.y, blob.r, 0, Math.PI * 2);
      context.fillStyle = `rgba(12, 26, 22, ${blob.a})`;
      context.fill();
    }
    for (const rock of cache.scenery.rocks) {
      context.save();
      context.translate(rock.x, rock.y);
      context.rotate(rock.a);
      context.beginPath();
      context.moveTo(-rock.r, 0);
      context.lineTo(-rock.r * 0.3, -rock.r * 0.75);
      context.lineTo(rock.r * 0.7, -rock.r * 0.4);
      context.lineTo(rock.r, rock.r * 0.5);
      context.lineTo(0, rock.r * 0.8);
      context.closePath();
      context.fillStyle = PALETTE.rock;
      context.fill();
      context.restore();
    }

    // The town: small roofs on the headland, so the land has a scale of its own.
    for (const block of cache.scenery.town) {
      context.fillStyle = 'rgba(8, 14, 16, 0.35)';
      context.fillRect(block.x + 3, block.y + 4, block.w, block.h);
      context.fillStyle = block.tall ? '#4a585a' : '#3f4d4c';
      context.fillRect(block.x, block.y, block.w, block.h);
      context.fillStyle = 'rgba(190, 210, 200, 0.12)';
      context.fillRect(block.x, block.y, block.w, Math.max(3, block.h * 0.28));
      context.strokeStyle = 'rgba(150, 178, 170, 0.2)';
      context.lineWidth = 1.5;
      context.strokeRect(block.x, block.y, block.w, block.h);
    }

    // The sea wall: a stone parapet along the coast, a beach of shingle below it.
    context.beginPath();
    for (let x = left; x <= right; x += 32) {
      const y = coastY(x);
      if (x === left) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = PALETTE.stone;
    context.lineWidth = 15;
    context.stroke();
    context.beginPath();
    for (let x = left; x <= right; x += 32) {
      const y = coastY(x) + 16;
      if (x === left) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = PALETTE.sand;
    context.lineWidth = 12;
    context.stroke();

    getBuoys();
  }

  function getBuoys() {
    for (const buoy of cache.scenery.buoys) {
      context.beginPath();
      context.arc(buoy.x, buoy.y, 4, 0, Math.PI * 2);
      context.fillStyle = 'rgba(240, 160, 46, 0.9)';
      context.fill();
    }
  }

  function drawRoad() {
    const track = cache.track;
    const paths = cache.paths;

    context.lineJoin = 'round';
    context.beginPath();
    context.strokeStyle = PALETTE.kerbWhite;
    context.lineWidth = track.kerbWidth * 2;
    context.stroke(paths.outline);
    context.setLineDash([26, 26]);
    context.strokeStyle = PALETTE.kerbRed;
    context.stroke(paths.outline);
    context.setLineDash([]);

    context.fillStyle = PALETTE.asphalt;
    context.fill(paths.outline);

    // Rubber laid down on the racing line: the road has a life of its own before the cars arrive.
    context.beginPath();
    for (let i = 0; i < track.count; i += 3) {
      const sample = track.samples[i];
      const offset = track.line[i] * track.halfWidth * 0.5;
      const x = sample.x - Math.sin(sample.h) * offset;
      const y = sample.y + Math.cos(sample.h) * offset;
      if (i === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = 'rgba(18, 20, 24, 0.18)';
    context.lineWidth = 34;
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.stroke();

    context.setLineDash([24, 36]);
    context.strokeStyle = 'rgba(233, 238, 242, 0.32)';
    context.lineWidth = 3;
    context.stroke(paths.centre);
    context.setLineDash([]);
    context.lineCap = 'butt';
  }

  /** The blind crest: a paler hump in the road with chevrons painted over it and a warning board. */
  function drawCrest() {
    const crest = cache.crest;
    if (!crest) return;
    const track = cache.track;

    context.fillStyle = 'rgba(158, 164, 174, 0.24)';
    context.fill(crest.polygon);
    // Rumble bars across the hump, so the ridge reads from above.
    for (let i = crest.from + 4; i < crest.to; i += 9) {
      const sample = track.samples[i];
      const nx = -Math.sin(sample.h);
      const ny = Math.cos(sample.h);
      context.beginPath();
      context.moveTo(sample.x + nx * track.halfWidth, sample.y + ny * track.halfWidth);
      context.lineTo(sample.x - nx * track.halfWidth, sample.y - ny * track.halfWidth);
      context.strokeStyle = 'rgba(226, 212, 178, 0.16)';
      context.lineWidth = 9;
      context.stroke();
    }

    // The hump's own shadow, thrown down one side, and its ridge line.
    context.beginPath();
    for (let i = crest.from + 2; i <= crest.to; i += 3) {
      const sample = track.samples[i];
      const y = sample.y + Math.cos(sample.h) * track.halfWidth * 0.55;
      const x = sample.x - Math.sin(sample.h) * track.halfWidth * 0.55;
      if (i === crest.from + 2) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = 'rgba(90, 97, 107, 0.65)';
    context.lineWidth = 26;
    context.lineCap = 'round';
    context.stroke();
    context.lineCap = 'butt';

    context.strokeStyle = 'rgba(250, 226, 150, 0.55)';
    context.lineWidth = 7;
    for (let i = crest.from + 8; i < crest.to - 6; i += 18) {
      const sample = track.samples[i];
      const nx = -Math.sin(sample.h);
      const ny = Math.cos(sample.h);
      for (const side of [-1, 1]) {
        context.beginPath();
        context.moveTo(sample.x + nx * side * 22 - Math.cos(sample.h) * 18, sample.y + ny * side * 22 - Math.sin(sample.h) * 18);
        context.lineTo(sample.x + nx * side * 22 + Math.cos(sample.h) * 12, sample.y + ny * side * 22 + Math.sin(sample.h) * 12);
        context.stroke();
      }
    }

    const entry = track.samples[crest.from];
    context.save();
    context.translate(entry.x - Math.sin(entry.h) * (track.halfWidth + 26), entry.y + Math.cos(entry.h) * (track.halfWidth + 26));
    context.rotate(entry.h);
    context.fillStyle = 'rgba(16, 22, 26, 0.92)';
    context.fillRect(-52, -20, 104, 40);
    context.fillStyle = PALETTE.warm;
    context.fillRect(-52, -20, 8, 40);
    context.fillStyle = PALETTE.text;
    context.font = `700 22px ${FONT_UI}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('CREST', 4, 1);
    context.restore();
  }

  /** The tunnel: a dark lid over the road, lit in pools, with a stone portal at each end. */
  function drawTunnel() {
    const tunnel = cache.tunnel;
    if (!tunnel) return;
    const track = cache.track;
    const from = track.samples[tunnel.from];
    const to = track.samples[tunnel.to];

    context.fillStyle = 'rgba(11, 18, 24, 0.88)';
    context.fill(tunnel.polygon);
    context.strokeStyle = 'rgba(90, 104, 116, 0.5)';
    context.lineWidth = 3;
    context.stroke(tunnel.polygon);

    // Pools of light under the lamps.
    for (let i = tunnel.from + 4; i < tunnel.to; i += 13) {
      const sample = track.samples[i];
      context.save();
      context.translate(sample.x, sample.y);
      context.rotate(sample.h);
      context.beginPath();
      context.ellipse(0, 0, 15, track.halfWidth * 0.7, 0, 0, Math.PI * 2);
      context.fillStyle = 'rgba(150, 190, 205, 0.12)';
      context.fill();
      context.restore();
    }

    // A dashed centre line, kept through the dark.
    context.beginPath();
    for (let i = tunnel.from; i <= tunnel.to; i += 2) {
      const sample = track.samples[i];
      if (i === tunnel.from) context.moveTo(sample.x, sample.y);
      else context.lineTo(sample.x, sample.y);
    }
    context.setLineDash([16, 26]);
    context.strokeStyle = 'rgba(220, 226, 232, 0.28)';
    context.lineWidth = 3;
    context.stroke();
    context.setLineDash([]);

    // Portals: a stone lintel across the road, and the tunnel's side walls.
    for (let index = 0; index < 2; index += 1) {
      const end = index === 0 ? from : to;
      const out = index === 0 ? -1 : 1;
      context.save();
      context.translate(end.x, end.y);
      context.rotate(end.h);
      context.fillStyle = PALETTE.stone;
      context.fillRect(-9, -track.halfWidth - 16, 18, track.halfWidth * 2 + 32);
      context.fillStyle = 'rgba(240, 160, 46, 0.85)';
      context.fillRect(-4, -track.halfWidth - 16, 8, 22);
      context.fillRect(-4, track.halfWidth - 6, 8, 22);
      context.restore();
      // A wash of daylight just outside the mouth.
      context.save();
      context.translate(end.x + Math.cos(end.h) * 70 * out, end.y + Math.sin(end.h) * 70 * out);
      context.rotate(end.h);
      context.beginPath();
      context.ellipse(0, 0, 60, track.halfWidth * 0.9, 0, 0, Math.PI * 2);
      context.fillStyle = 'rgba(228, 236, 240, 0.08)';
      context.fill();
      context.restore();
    }
  }

  /** The start and finish: chequers on the road, and the gantry over it with its five lamps. */
  function drawStartLine(race) {
    const track = cache.track;
    const pose = track.pose(0);
    const half = track.halfWidth;

    context.save();
    context.translate(pose.x, pose.y);
    context.rotate(pose.h);
    const cell = 18;
    for (let column = -1; column < 1; column += 1) {
      for (let row = -Math.ceil(half / cell); row <= Math.ceil(half / cell); row += 1) {
        const y = row * cell;
        if (Math.abs(y) > half - cell * 0.4) continue;
        context.fillStyle = (row + column) % 2 === 0 ? PALETTE.chequer : 'rgba(18, 22, 26, 0.92)';
        context.fillRect(column * cell, y, cell, cell);
      }
    }
    context.restore();

    // The gantry, seen from above: a beam across the road on two posts.
    const nx = -Math.sin(pose.h);
    const ny = Math.cos(pose.h);
    const reach = half + 26;
    const left = { x: pose.x + nx * reach, y: pose.y + ny * reach };
    const right = { x: pose.x - nx * reach, y: pose.y - ny * reach };

    for (const post of [left, right]) {
      context.beginPath();
      context.arc(post.x, post.y, 11, 0, Math.PI * 2);
      context.fillStyle = '#12191f';
      context.fill();
    }

    context.save();
    context.translate(pose.x, pose.y);
    context.rotate(pose.h);
    // Beam.
    context.fillStyle = '#10171d';
    context.fillRect(-34, -reach, 68, reach * 2);
    // Chequered edge strips on the beam.
    const size = (reach * 2) / 12;
    for (let i = 0; i < 12; i += 1) {
      for (const edge of [-34, 34 - size]) {
        context.fillStyle = i % 2 === 0 ? PALETTE.chequer : '#12191f';
        context.fillRect(edge, -reach + i * size, size, size);
      }
    }
    // Five lamps strung along the beam, lit one at a time up to the green.
    for (let i = 0; i < 5; i += 1) {
      const along = -reach + size * (i + 1.5) * 1.72;
      const green = race.phase !== 'lights';
      const lit = i < race.lights;
      context.beginPath();
      context.arc(0, along, 15, 0, Math.PI * 2);
      context.fillStyle = green ? '#3ee08a' : lit ? '#ff3b30' : '#252b30';
      context.fill();
      context.beginPath();
      context.arc(0, along, 24, 0, Math.PI * 2);
      context.fillStyle = green ? 'rgba(62, 224, 138, 0.16)' : lit ? 'rgba(255, 59, 48, 0.22)' : 'rgba(0, 0, 0, 0)';
      context.fill();
    }
    context.restore();
  }

  // ---- the cars ----

  function drawSkids(race) {
    const skids = race.skids;
    if (skids.length === 0) return;
    const fade = 11;
    const now = race.time;
    for (let i = 0; i < skids.length; i += 1) {
      const mark = skids[i];
      const age = now - mark.time;
      if (age > fade) continue;
      const alpha = mark.strength * (1 - age / fade) * 0.55;
      if (alpha <= 0.01) continue;
      context.save();
      context.translate(mark.x, mark.y);
      context.rotate(mark.h);
      context.fillStyle = `rgba(10, 10, 12, ${alpha})`;
      context.fillRect(-8, -mark.width * 0.72, 16, mark.width * 0.42);
      context.fillRect(-8, mark.width * 0.3, 16, mark.width * 0.42);
      context.restore();
    }
  }

  /** One car from above: the shape comes from the spec, the livery from its colours. */
  function drawCar(car, race) {
    const spec = car.spec;
    const length = spec.length * CAR_SCALE;
    const width = spec.width * CAR_SCALE;
    context.save();
    context.translate(car.x, car.y);
    context.rotate(car.h);

    context.fillStyle = 'rgba(5, 9, 12, 0.4)';
    context.beginPath();
    context.ellipse(-3, 5, length * 0.5, width * 0.55, 0, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = '#12161a';
    const wheel = length * 0.17;
    for (const [wx, wy] of [
      [length * 0.28, width * 0.44],
      [length * 0.28, -width * 0.44],
      [-length * 0.3, width * 0.46],
      [-length * 0.3, -width * 0.46],
    ]) {
      context.fillRect(wx - wheel / 2, wy - 4, wheel, 8);
    }

    context.beginPath();
    if (spec.shape === 'arrow') {
      context.moveTo(length * 0.54, 0);
      context.lineTo(length * 0.1, width * 0.46);
      context.lineTo(-length * 0.34, width * 0.44);
      context.lineTo(-length * 0.46, width * 0.24);
      context.lineTo(-length * 0.46, -width * 0.24);
      context.lineTo(-length * 0.34, -width * 0.44);
      context.lineTo(length * 0.1, -width * 0.46);
    } else if (spec.shape === 'boxy') {
      context.moveTo(length * 0.46, width * 0.16);
      context.lineTo(length * 0.5, width * 0.4);
      context.lineTo(length * 0.34, width * 0.48);
      context.lineTo(-length * 0.42, width * 0.48);
      context.lineTo(-length * 0.48, width * 0.3);
      context.lineTo(-length * 0.48, -width * 0.3);
      context.lineTo(-length * 0.42, -width * 0.48);
      context.lineTo(length * 0.34, -width * 0.48);
      context.lineTo(length * 0.5, -width * 0.4);
      context.lineTo(length * 0.46, -width * 0.16);
    } else if (spec.shape === 'long') {
      context.moveTo(length * 0.56, 0);
      context.lineTo(length * 0.28, width * 0.34);
      context.lineTo(-length * 0.18, width * 0.42);
      context.lineTo(-length * 0.46, width * 0.34);
      context.lineTo(-length * 0.5, 0);
      context.lineTo(-length * 0.46, -width * 0.34);
      context.lineTo(-length * 0.18, -width * 0.42);
      context.lineTo(length * 0.28, -width * 0.34);
    } else {
      context.moveTo(length * 0.44, 0);
      context.lineTo(length * 0.22, width * 0.5);
      context.lineTo(-length * 0.36, width * 0.5);
      context.lineTo(-length * 0.5, width * 0.22);
      context.lineTo(-length * 0.5, -width * 0.22);
      context.lineTo(-length * 0.36, -width * 0.5);
      context.lineTo(length * 0.22, -width * 0.5);
    }
    context.closePath();
    context.fillStyle = spec.body;
    context.fill();

    context.fillStyle = spec.trim;
    context.fillRect(-length * 0.3, -3, length * 0.34, 6);
    context.fillStyle = spec.accent;
    context.fillRect(-length * 0.46, -width * 0.5, length * 0.09, width);
    context.fillRect(length * 0.12, width * 0.4, length * 0.22, 4);
    context.fillRect(length * 0.12, -width * 0.4 - 4, length * 0.22, 4);

    context.beginPath();
    context.ellipse(-length * 0.02, 0, length * 0.15, width * 0.3, 0, 0, Math.PI * 2);
    context.fillStyle = 'rgba(12, 20, 26, 0.85)';
    context.fill();
    context.beginPath();
    context.ellipse(-length * 0.02, 0, length * 0.09, width * 0.19, 0, 0, Math.PI * 2);
    context.fillStyle = 'rgba(96, 158, 178, 0.4)';
    context.fill();

    context.fillStyle = spec.accent;
    context.fillRect(-length * 0.5, -width * 0.52, 5, width * 1.04);

    if (car.control.brake > 0.2) {
      context.fillStyle = 'rgba(255, 74, 62, 0.95)';
      context.fillRect(-length * 0.47, -width * 0.42, 6, 6);
      context.fillRect(-length * 0.47, width * 0.42 - 6, 6, 6);
    }
    if (car.contact > 0) {
      context.beginPath();
      context.arc(length * 0.3, 0, 12 * car.contact + 4, 0, Math.PI * 2);
      context.fillStyle = `rgba(255, 220, 160, ${0.5 * car.contact})`;
      context.fill();
    }
    context.restore();

    // A streak behind a fast car: speed you can see without sound.
    if (car.speed > 380) {
      const strength = clamp((car.speed - 380) / 420, 0, 1);
      context.strokeStyle = `rgba(196, 236, 245, ${0.1 + strength * 0.24})`;
      context.lineWidth = 2;
      for (const side of [-1, 1]) {
        context.beginPath();
        context.moveTo(
          car.x - Math.cos(car.h) * length * 0.55 - Math.sin(car.h) * width * 0.4 * side,
          car.y - Math.sin(car.h) * length * 0.55 + Math.cos(car.h) * width * 0.4 * side,
        );
        context.lineTo(
          car.x - Math.cos(car.h) * (length * 1.7 + strength * 70) - Math.sin(car.h) * width * 0.4 * side,
          car.y - Math.sin(car.h) * (length * 1.7 + strength * 70) + Math.cos(car.h) * width * 0.4 * side,
        );
        context.stroke();
      }
    }

    if (car === race.cars[0]) {
      context.beginPath();
      context.moveTo(car.x, car.y - width * 1.25);
      context.lineTo(car.x + 8, car.y - width * 1.25 - 13);
      context.lineTo(car.x - 8, car.y - width * 1.25 - 13);
      context.closePath();
      context.fillStyle = PALETTE.accent;
      context.fill();
    }
  }

  // ---- the HUD ----

  function drawHud(race, view) {
    const player = race.cars[0];
    const lap = Math.min(race.laps, player.lap);
    const speed = speedKmh(player.speed);

    panel(24, 18, 292, 92);
    text('LAP', 44, 44, 14, PALETTE.muted, 'left', '700');
    text(`${lap}`, 44, 92, 46, PALETTE.text, 'left', '800');
    text(`/${race.laps}`, 82, 92, 24, PALETTE.muted, 'left');
    text(`P${player.place}`, 156, 92, 40, player.place === 1 ? PALETTE.good : PALETTE.text, 'left', '800');
    text(`/${race.cars.length}`, 224, 92, 22, PALETTE.muted, 'left');
    text(formatTime(player.lapTimes.length ? player.lapTimes[player.lapTimes.length - 1] : race.time - player.lapStart), 292, 46, 19, PALETTE.accent, 'right');
    text('LAP TIME', 292, 70, 11, PALETTE.muted, 'right', '700');

    if (race.phase === 'lights' || (view.shot === 'start')) {
      panel(540, 18, 200, 66);
      text('GRID', 652, 34, 11, PALETTE.muted, 'center', '700');
      for (let i = 0; i < 5; i += 1) {
        const lit = i < race.lights;
        context.beginPath();
        context.arc(576 + i * 22, 58, 8, 0, Math.PI * 2);
        context.fillStyle = lit ? '#ff3b30' : '#252b30';
        context.fill();
      }
    }

    panel(WIDTH - 296, 18, 272, 92);
    text(`${speed}`, WIDTH - 76, 88, 56, PALETTE.text, 'right', '800');
    text('KM/H', WIDTH - 70, 60, 13, PALETTE.muted, 'left', '700');
    const speedFraction = clamp(speed / 260, 0, 1);
    context.fillStyle = 'rgba(255,255,255,0.09)';
    context.fillRect(WIDTH - 274, 32, 152, 6);
    context.fillStyle = speedFraction > 0.82 ? PALETTE.warm : PALETTE.accent;
    context.fillRect(WIDTH - 274, 32, 152 * speedFraction, 6);

    panel(24, HEIGHT - 108, 292, 86);
    const gap = gapAhead(race, player);
    text('GAP', 44, HEIGHT - 82, 13, PALETTE.muted, 'left', '700');
    text(gap === null ? 'CLEAR' : `+${Math.max(0, gap).toFixed(1)}s`, 44, HEIGHT - 54, 26, gap === null ? PALETTE.good : PALETTE.text, 'left', '700');
    text('TYRES', 172, HEIGHT - 82, 13, PALETTE.muted, 'left', '700');
    const slide = clamp(player.slip / 240, 0, 1);
    context.fillStyle = 'rgba(255,255,255,0.09)';
    context.fillRect(172, HEIGHT - 70, 122, 8);
    context.fillStyle = slide > 0.4 ? PALETTE.danger : slide > 0.18 ? PALETTE.warm : PALETTE.good;
    context.fillRect(172, HEIGHT - 70, 122 * slide, 8);
    const state =
      player.surface.kind === 'runoff' ? 'OFF ROAD' : player.surface.kind === 'crest' ? 'CREST · LOW GRIP' : player.surface.kind === 'tunnel' ? 'TUNNEL' : 'ON THE ROAD';
    text(state, 44, HEIGHT - 32, 13, player.surface.kind === 'runoff' ? PALETTE.danger : PALETTE.warm, 'left', '700');

    drawMinimap(race, WIDTH - 264, HEIGHT - 176, 240, 154);

    const order = race.cars.slice().sort((a, b) => a.place - b.place);
    const leader = order[0];
    panel(WIDTH / 2 - 214, HEIGHT - 96, 428, 74);
    order.forEach((car, i) => {
      const x = WIDTH / 2 - 194 + i * 104;
      context.fillStyle = car.spec.body;
      context.fillRect(x, HEIGHT - 56, 10, 10);
      text(`${car.place} ${car.spec.name.split(' ')[1]}`, x + 16, HEIGHT - 46, 14, car === player ? PALETTE.text : PALETTE.muted, 'left', '700');
      const behind = (leader.progress - car.progress) / 520;
      text(car.finished ? formatTime(car.finishTime) : car === leader ? 'LEADER' : `+${behind.toFixed(1)}s`, x + 16, HEIGHT - 30, 11, PALETTE.muted, 'left', '500');
    });
  }

  function drawMinimap(race, x, y, width, height) {
    const track = cache.track;
    const bounds = cache.bounds;
    const inner = { x: x + 12, y: y + 12, w: width - 24, h: height - 34 };
    const scale = Math.min(inner.w / (bounds.maxX - bounds.minX), inner.h / (bounds.maxY - bounds.minY));
    const ox = inner.x + (inner.w - (bounds.maxX - bounds.minX) * scale) / 2 - bounds.minX * scale;
    const oy = inner.y + (inner.h - (bounds.maxY - bounds.minY) * scale) / 2 - bounds.minY * scale;

    panel(x, y, width, height, 0.78);

    context.beginPath();
    for (let i = 0; i < track.count; i += 4) {
      const sample = track.samples[i];
      const px = sample.x * scale + ox;
      const py = sample.y * scale + oy;
      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.strokeStyle = 'rgba(150, 208, 226, 0.55)';
    context.lineWidth = 4;
    context.lineJoin = 'round';
    context.stroke();

    const start = track.pose(0);
    context.beginPath();
    context.moveTo(start.x * scale + ox - Math.sin(start.h) * 7, start.y * scale + oy + Math.cos(start.h) * 7);
    context.lineTo(start.x * scale + ox + Math.sin(start.h) * 7, start.y * scale + oy - Math.cos(start.h) * 7);
    context.strokeStyle = PALETTE.chequer;
    context.lineWidth = 2.5;
    context.stroke();

    for (const car of race.cars) {
      const px = car.x * scale + ox;
      const py = car.y * scale + oy;
      context.beginPath();
      context.arc(px, py, car === race.cars[0] ? 4.5 : 3.2, 0, Math.PI * 2);
      context.fillStyle = car.spec.body;
      context.fill();
      if (car === race.cars[0]) {
        context.strokeStyle = '#ffffff';
        context.lineWidth = 1.5;
        context.stroke();
      }
    }
    text('SEA WALL CIRCUIT', x + 14, y + height - 12, 11, PALETTE.muted, 'left', '700');
  }

  function drawOverlay(race, view) {
    if (view.screen === 'title') {
      panel(WIDTH / 2 - 250, 246, 500, 274, 0.92);
      text('RACE THE SEA WALL', WIDTH / 2, 308, 38, PALETTE.text, 'center', '800');
      text('Three laps. Three rivals. One coast road.', WIDTH / 2, 344, 17, PALETTE.muted, 'center', '500');
      text('Arrow keys or WASD to drive', WIDTH / 2, 400, 18, PALETTE.text, 'center');
      text('Space to brake  ·  R to restart', WIDTH / 2, 428, 18, PALETTE.text, 'center');
      const pulse = Math.sin((view.clock ?? 0) * 3) * 0.5 + 0.5;
      text('CLICK TO START', WIDTH / 2, 490, 20, pulse > 0.5 ? PALETTE.accent : PALETTE.good, 'center', '800');
      return;
    }
    if (view.screen === 'finished') {
      const player = race.cars[0];
      const left = 330;
      const top = 96;
      const wide = 520;
      const tall = 158;
      panel(left, top, wide, tall, 0.9);
      for (let i = 0; i < 22; i += 1) {
        for (let row = 0; row < 2; row += 1) {
          context.fillStyle = (i + row) % 2 === 0 ? PALETTE.chequer : '#12191f';
          context.fillRect(left + i * 24, top + tall - 24 + row * 12, 24, 12);
        }
      }
      text(`P${player.place}`, left + 96, top + 86, 62, player.place === 1 ? PALETTE.good : PALETTE.text, 'center', '800');
      text(player.place === 1 ? 'CHEQUERED FLAG' : 'CHEQUERED FLAG', left + 96, top + 108, 12, PALETTE.muted, 'center', '700');
      text(player.place === 1 ? 'YOU WIN THE SEA WALL' : 'RACE OVER', left + 190, top + 44, 20, PALETTE.text, 'left', '800');
      text(`TOTAL ${formatTime(player.finishTime)}`, left + 190, top + 74, 15, PALETTE.muted, 'left');
      text(`BEST LAP ${formatTime(player.bestLap)}`, left + 190, top + 96, 15, PALETTE.muted, 'left');
      text('CLICK TO RACE AGAIN', left + 190, top + 120, 13, PALETTE.accent, 'left', '800');
    }
  }

  function draw(race, view) {
    ensure(race);
    const camera = cache.camera;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    context.save();
    context.setTransform(camera.scale, 0, 0, camera.scale, camera.x, camera.y);
    drawGround();
    drawRoad();
    drawCrest();
    drawTunnel();
    drawSkids(race);
    drawStartLine(race);
    const order = race.cars.slice().sort((a, b) => a.place - b.place);
    for (let i = order.length - 1; i >= 0; i -= 1) drawCar(order[i], race);
    context.restore();
    context.setTransform(1, 0, 0, 1, 0, 0);
    drawHud(race, view);
    drawOverlay(race, view);
  }

  return { draw };
}

export { WIDTH as FRAME_WIDTH, HEIGHT as FRAME_HEIGHT };
