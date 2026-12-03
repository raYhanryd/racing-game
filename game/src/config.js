// Every tuning number in one place, and nothing that runs: the frame the game is drawn in, the
// circuit's segments, the four cars, the tyre model's constants and the colours. config.js is
// imported by the headless modules (track, car, ai, race), so it must stay free of the DOM.

/** The logical frame, in CSS pixels. The canvas is exactly this size; the HUD lives inside it. */
export const FIELD = { width: 1280, height: 800 };

/** One physics step, in seconds: 60 a second whatever the display's frame rate. */
export const STEP = 1 / 60;

/**
 * Sea Wall: one closed lap laid out as a chain of straights and arcs, starting on the sea-wall
 * straight heading east. Each arc turns by `turn` degrees, negative being a left-hander on the
 * screen (the y axis points down). The chain closes exactly: the last segment ends on the start
 * pose, which track.js asserts while it builds the centreline.
 */
export const TRACK = {
  name: 'Sea Wall',
  start: { x: 1150, y: 1300, heading: 0 },
  /** Half the asphalt's width, in world units. The kerbs sit outside it. */
  roadHalfWidth: 92,
  kerbWidth: 13,
  laps: 3,
  /** Gates a car must pass, in order, before a lap at the line counts. */
  checkpoints: 24,
  segments: [
    { id: 'sea-wall', kind: 'straight', length: 760 },
    { id: 'east-bend', kind: 'arc', radius: 400, turn: -90 },
    { id: 'north-run', kind: 'straight', length: 400 },
    { id: 'north-hairpin', kind: 'arc', radius: 190, turn: -180 },
    { id: 'link', kind: 'straight', length: 180 },
    { id: 'cliff-entry', kind: 'arc', radius: 220, turn: 90 },
    { id: 'cliff-straight', kind: 'straight', length: 1200 },
    { id: 'west-hairpin', kind: 'arc', radius: 200, turn: -180 },
    { id: 'pits', kind: 'straight', length: 640 },
  ],
  /**
   * Surface zones, as a fraction of the named segment's length. The crest is the blind one at the
   * end of the cliff straight: the road humps, grip falls and a late brake there runs you wide
   * into the hairpin. The tunnel is a shade slick from the sea air.
   */
  zones: [
    { segment: 'cliff-straight', from: 0.04, to: 0.34, surface: 'tunnel' },
    { segment: 'cliff-straight', from: 0.63, to: 0.94, surface: 'crest' },
  ],
  surfaceGrip: { road: 1, crest: 0.6, tunnel: 0.93, kerb: 0.86, runoff: 0.42 },
  /** The grid: two staggered columns behind the line, the player's car on the pole. */
  grid: { firstRow: 150, rowGap: 122, column: 64 },
};

/** The four cars. `top` is the top speed in world units a second, `power` scales the engine. */
export const CARS = [
  {
    id: 'wasp',
    name: 'Sea Wasp',
    shape: 'arrow',
    length: 68,
    width: 34,
    top: 830,
    power: 1,
    handling: 1,
    body: '#27d8c4',
    accent: '#0b3c46',
    trim: '#eafffb',
  },
  {
    id: 'gull',
    name: 'Gull',
    shape: 'boxy',
    length: 66,
    width: 36,
    top: 812,
    power: 1.04,
    handling: 0.98,
    body: '#e6ecf2',
    accent: '#b8352c',
    trim: '#2a3340',
  },
  {
    id: 'kestrel',
    name: 'Kestrel',
    shape: 'long',
    length: 74,
    width: 32,
    top: 838,
    power: 0.98,
    handling: 1.02,
    body: '#f0a02e',
    accent: '#3b2410',
    trim: '#fff3dd',
  },
  {
    id: 'bream',
    name: 'Bream',
    shape: 'wide',
    length: 64,
    width: 40,
    top: 806,
    power: 1.06,
    handling: 1.04,
    body: '#8d7ce4',
    accent: '#241c46',
    trim: '#f2edff',
  },
];

/** The tyre and engine model: shared by the player's car and the rivals, so a rival can be beaten. */
export const PHYSICS = {
  /** Distance between the axles: steers the yaw rate at a given lock. */
  wheelbase: 48,
  steerMax: 0.62,
  steerMin: 0.085,
  /** How fast the front wheels reach the lock asked for, in locks a second. */
  steerRate: 5.2,
  /** Pull of the engine at a standstill, world units a second squared, before the car's own power scale. */
  engine: 690,
  /** Lateral acceleration a tyre holds before it starts to slide, world units a second squared. */
  gripLat: 790,
  brake: 1180,
  reverse: 240,
  /** Rolling resistance, as a fraction of speed a second, and a constant drag besides. */
  roll: 0.26,
  drag: 14,
  /** Off the asphalt the engine pulls and the tyres grip less; the car also drags. */
  runoff: { engine: 0.55, grip: 0.42, roll: 2.4 },
  /** Sideways speed above which the tyre leaves marks, world units a second. */
  slipMark: 52,
  /** Braking into a corner loosens the rear: the grip lost to a locked tyre. */
  brakeLoose: 0.28,
  /** Cars are pushed apart when their bodies overlap; this is the smallest gap kept. */
  contact: 26,
};

/** The rivals' brains: how far they look, how hard they brake, how much they lean on each other. */
export const AI = {
  /** Seconds of travel added to the look-ahead point's distance: speed times this, plus `lookBase`. */
  lookBase: 54,
  lookSpeed: 0.52,
  /** Steering gain from heading error to lock, and the reverse lock used to catch a slide. */
  steerGain: 1.9,
  slideGain: 0.9,
  /** How far ahead, in world units, a braking point is planned from. */
  planAhead: 620,
  /** Fraction of the car's braking ability a rival is willing to use. */
  brakeUse: 0.9,
  /** How much of the road's half width the racing line uses, and how sharply it turns in. */
  lineWidth: 0.72,
  /** Lateral room a rival wants beside another car before it commits to a pass. */
  passRoom: 44,
  /** How strongly the field is held together: seconds of gap turned into engine trim. */
  closeUp: 0.5,
  /** Rivals aim for a lap time a hair off the ideal, so the field stays in one picture. */
  paceSpread: 0.035,
};

/** Where the camera sits: the whole circuit, fitted inside the frame above the HUD, plus the sea. */
export const CAMERA = { marginX: 46, marginTop: 100, marginBottom: 100, sea: 170 };

export const PALETTE = {
  backdrop: '#070d12',
  seaDeep: '#08283b',
  sea: '#0c3a52',
  seaLight: '#155670',
  foam: '#a8d8e4',
  land: '#2b3d37',
  landDark: '#22322d',
  sand: '#5b523f',
  rock: '#3b3833',
  stone: '#6c6a60',
  asphalt: '#474d57',
  asphaltDark: '#3a4049',
  asphaltLight: '#525963',
  kerbRed: '#c8452f',
  kerbWhite: '#e7e2d6',
  paint: '#e9eef2',
  crest: '#5a616b',
  tunnel: '#0a0f14',
  tunnelLight: '#1b2530',
  panel: 'rgba(8, 16, 22, 0.82)',
  panelEdge: 'rgba(120, 200, 220, 0.28)',
  text: '#eef6f8',
  muted: '#8fa6b0',
  accent: '#2fd6c4',
  warm: '#f0a02e',
  danger: '#e5534b',
  good: '#7ee08a',
  chequer: '#f2f4f6',
};

/** One font stack: no font file is loaded, the system's own is used. */
export const FONT = 'ui-monospace, "SF Mono", "Cascadia Mono", "Roboto Mono", Menlo, monospace';
export const FONT_UI = 'system-ui, -apple-system, "Segoe UI", sans-serif';
