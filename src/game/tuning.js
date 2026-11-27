// Every gameplay number worth tweaking lives here, so balancing the game
// never means hunting through AI code. Units: world units (1 tile = 2),
// seconds, hit points (the player has 6 = three ankhs of two halves).

export const TILE = 2;
export const FLOORS = 7;

export const PLAYER = {
  speed: 5.5,          // top run speed (u/s)
  accel: 38,           // how fast we reach top speed (u/s²)
  decel: 30,           // how fast we stop when the stick is released
  turnRate: 18,        // facing damping (1/s)
  radius: 0.4,
  maxHp: 6,
  hurtInvuln: 0.85,    // seconds of mercy after taking a hit
  hurtKnock: 7,        // knockback speed when hit
  maxJars: 3,
  healAmount: 2,
  attackMoveScale: 0.3, // you can shuffle a little while swinging
  slowScale: 0.5,      // speed multiplier while slowed by a sand spirit
  stepInterval: 0.32,
};

// Three-hit khopesh combo. Arrays are indexed by combo step.
export const COMBO = {
  damage: [1, 1, 2],
  range: [2.15, 2.15, 2.5],        // reach from the player's centre (round 3: was 1.75/2.1)
  arc: [2.5, 2.5, 3.1],            // full swing arc in radians (round 3: was 2.0/2.6)
  pad: 0.25,                       // extra forgiveness added to every enemy's hit radius
  duration: [0.3, 0.3, 0.42],      // total swing time
  hitAt: [0.35, 0.35, 0.45],       // fraction of the swing where the blade connects
  knockback: [5, 5, 10],
  lunge: [3, 3, 4.5],              // forward step speed at swing start
  window: 0.38,                    // time after a swing to chain the next one
  autoAimRange: 3.6,               // snap toward an enemy in roughly this range
  autoAimArc: 1.2,                 // ...and within this half-angle of facing
  hitStop: 0.05,                   // freeze frames on a connecting hit
  noise: 4.5,                      // swings wake enemies this close
};

export const DASH = { time: 0.18, speed: 16, cooldown: 0.8, extraInvuln: 0.06 };

export const TORCH = {
  maxOil: 100,
  burn: 1.0,           // oil per second
  nearBurn: 0.25,      // burn rate multiplier near a brazier (before refill kicks in)
  refillRate: 35,      // oil per second while standing by a brazier
  refillRange: 3.4,    // distance to a brazier light that counts as "near"
  rangeFull: 10,
  rangeEmpty: 4,
  intensityFull: 3.2,
  intensityEmpty: 1.2,
  emberRange: 2.8,     // at 0 oil the torch is just a glowing ember
  emberIntensity: 0.5,
  lowFrac: 0.2,        // warning threshold
  darkInterval: 2.6,   // seconds between "the dark" damage ticks at 0 oil
  darkDamage: 0.5,
  handHeight: 1.6,
};

export const CAMERA = {
  yaw: Math.PI / 4,
  pitch: 0.82,
  height: 8.5,
  bossHeight: 10.5,
  follow: 6,           // damping rate (1/s)
  lead: 0.22,          // seconds of velocity look-ahead
  maxLead: 1.6,
  shakeDecay: 2.2,
};

// range: notice distance (needs line of sight). Once hunting, an enemy that
// can't see you for loseTime seconds (or is farther than loseRange) gives up
// and wanders back to where it started.
export const WAKE = { range: 6, losInterval: 0.25, repath: 0.35, loseTime: 3.5, loseRange: 15, scarabRange: 4.5 };

export const ENEMY = {
  mummy: { hp: 5, speed: 1.8, radius: 0.45, damage: 1, wakeRange: 3.2, attackRange: 1.45, windup: 0.45, lungeSpeed: 6, lungeTime: 0.22, cooldown: 1.4, score: 100 },
  bat: { hp: 1, speed: 7, radius: 0.3, damage: 0.5, orbit: 3.4, swoopEvery: [1.2, 2.4], retreat: 0.8, score: 50 },
  scarab: { hp: 1, speed: 4.6, radius: 0.2, damage: 0.5, nibbleCooldown: 1.3, perSpawn: 1, score: 20 },
  spirit: { hp: 4, speed: 3.2, radius: 0.4, near: 4, far: 7, cooldown: [2.2, 3.4], score: 150 },
};

export const SPIRIT_ATTACK = {
  fire: { bolts: 3, spread: 0.28, speed: 8.5, damage: 1 },
  water: { speed: 5, maxRadius: 7.5, thickness: 0.45, damage: 1 },
  sand: { speed: 7, damage: 0.5, slow: 2, windup: 0.45 },
  storm: { delay: 0.7, radius: 1.2, damage: 1, chain: 2, chainGap: 0.25 },
};

export const BOSS = {
  hp: 60,
  radius: 0.95,
  speed: [1.5, 1.9, 2.5],
  summonEvery: 12,
  slamTelegraph: 0.8,
  slamRange: 2.4,
  shockSpeed: 7,
  shockMax: 7,
  orbs: [0, 12, 16],
  orbSpeed: 5,
  orbTelegraph: 0.65,
  cooldownScale: [1, 0.85, 0.65],
  wakeTime: 2.2,
  deathTime: 3.6,
  score: 5000,
};

export const TRAP = {
  plateDelay: 0.35,
  plateRearm: 2,
  arrowSpeed: 16,
  arrowDamage: 1,
  arrowEnemyDamage: 2,
  spikesDown: 1.6,     // seconds fully retracted
  spikesWarn: 0.4,     // tips poke out before they shoot up
  spikesUp: 1.2,
  spikesDamage: 1,
};

export const PICKUP = { radius: 0.95, oil: 40, treasure: [50, 150] };

export const SCORE = { floorClear: 500, timeBonusSeconds: 240, timeBonusRate: 3 };

export const STATES = { introTime: 2.5, deathSlowmo: 1.6, deathTimeScale: 0.3 };

// Round 2: the scarier mummy. Wake = a ~1 s screeching jolt before it hunts;
// while chasing it limps unevenly and now and then lurches forward fast.
export const MUMMY = {
  wakeTime: 1.0,          // sleepers bursting from a sarcophagus
  standWakeTime: 0.7,     // standing mummies noticing the player
  riseFrac: 0.7,          // part of the wake spent climbing out of the coffin
  hittableAt: 0.4,        // sleepers can be hit after this fraction of the wake
  wakeShake: 0.18,
  eyeHeight: 1.55,        // head height of the eye light
  eyeColor: [0.5, 1.0, 0.7],
  eyeIntensity: 0.6,      // steady eerie glow while awake
  eyeRange: 2.5,
  flareColor: [1.6, 3.0, 2.2], // green-white flash as the eyes ignite
  flareIntensity: 3.6,
  flareRange: 4.5,
  limpRate: 3.6,          // gait cycles (rad/s); speed surges on the good leg
  limpBase: 0.55,         // speed multiplier while dragging the bad leg
  limpSurge: 1.3,         // extra multiplier at the peak of the stride
  lurchEvery: [3, 6],     // seconds between lurch attempts
  lurchMin: 3, lurchMax: 7, // only lurch from this distance band
  lurchTime: 0.6,
  lurchSpeed: 2.4,        // × the base mummy speed
  groanEvery: [7, 13],
  groanRange: 12,
};

// Round 2: breakable clay pots that drop small hearts.
export const POT = {
  radius: 0.32,           // collision circle (matches size('pot'))
  dashRadius: 0.55,       // dashing within this of a pot smashes it
  heartHeal: 1,
  heartLife: 30,          // seconds before an ignored heart fades
  heartBlink: 3,          // blinks during the last seconds
  heartRadius: 0.8,       // touch distance
  heartHop: 4.2,          // upward pop speed when it drops out of the pot
  heartGravity: 14,
};

// Round 3: sprint (hold Shift). Stamina drains while sprinting and refills
// after a short pause; once it runs dry you can't sprint again until it has
// refilled to `restart`.
export const SPRINT = {
  mult: 1.6,             // speed multiplier while sprinting
  max: 100,
  drain: 30,             // stamina per second while sprinting (~3.3 s from full)
  regen: 24,             // per second once recovering
  regenDelay: 0.7,       // pause after sprinting before stamina refills
  restart: 30,           // needed to sprint again after running dry
};

// Round 3: floor rewards.
export const REWARDS = { floorHeal: 3 };

// Round 3: Blessings. Permanent for the run; each can stack up to `max`.
export const BLESSINGS = {
  swift: { name: 'Blessing of Swiftness', desc: 'You move faster', color: [0.45, 1.6, 2.6], max: 3, speed: 0.15 },
  fury: { name: 'Blessing of Fury', desc: 'You strike faster', color: [2.8, 0.7, 0.35], max: 3, attackSpeed: 0.22 },
  vigor: { name: 'Blessing of Vigor', desc: 'An extra heart', color: [2.6, 0.5, 0.6], max: 3, hp: 1 },
  endurance: { name: 'Blessing of Endurance', desc: 'More stamina', color: [0.6, 2.4, 0.9], max: 3, stamina: 0.4, regen: 0.3 },
  might: { name: 'Blessing of Might', desc: 'Your blade hits harder', color: [2.6, 1.9, 0.5], max: 3, damage: 0.35 },
  flame: { name: 'Blessing of the Eternal Flame', desc: 'Your torch burns slower', color: [2.8, 1.3, 0.25], max: 2, burn: 0.35 },
};
export const BLESSING_PICKUP = { perFloor: [1, 2], radius: 1.0 };

// Round 3: moving walls in corridors. Each one cycles down → (warn) → up.
// A wall never rises while anything stands on its cell; it waits.
export const MOVING_WALL = {
  perFloor: [3, 6],      // scaled down on the smaller upper floors
  down: [4, 7],          // seconds open
  up: [2.5, 4],          // seconds blocking
  warn: 0.8,             // rumble + dust before it rises
  moveTime: 0.45,        // rise / sink duration
  minStartDist: 7,       // tiles from the start cell
};
