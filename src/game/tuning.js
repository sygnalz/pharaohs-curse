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

// Combo timing shared by every weapon. Per-weapon numbers (damage, reach,
// arc, speed) live in WEAPONS below; the arrays here are the khopesh's and
// are kept for reference / older code. Damage scale (round 4): khopesh = 40.
export const COMBO = {
  damage: [40, 40, 60],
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
  // the light follows the flame bar all the way down, then the torch goes out
  rangeFull: 10,
  rangeEmpty: 2.8,     // just before the last drop of oil
  intensityFull: 3.2,
  intensityEmpty: 0.35,
  outTime: 0.6,        // seconds for the flame to die once the oil is gone
  relightTime: 0.25,
  // with the torch out, only a faint cold glow lets you make out your own shape
  darkColor: [0.3, 0.36, 0.55],
  darkIntensity: 0.3,
  darkRange: 3.2,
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
  mummy: { hp: 160, speed: 1.8, radius: 0.45, damage: 1, wakeRange: 3.2, attackRange: 1.45, windup: 0.45, lungeSpeed: 6, lungeTime: 0.22, cooldown: 1.4, score: 100 },
  bat: { hp: 40, speed: 7, radius: 0.3, damage: 0.5, orbit: 3.4, swoopEvery: [1.2, 2.4], retreat: 0.8, score: 50 },
  scarab: { hp: 40, speed: 4.6, radius: 0.2, damage: 0.5, nibbleCooldown: 1.3, perSpawn: 1, score: 20 },
  cobra: { hp: 70, speed: 2.6, radius: 0.32, damage: 0.5, strikeRange: 1.7, reach: 0.7, windup: 0.5, lungeSpeed: 7, lungeTime: 0.18, cooldown: 1.3,
    spitRange: 6, spitWindup: 0.55, spitCooldown: 3.2, spitSpeed: 7, spitSlow: 1.5, score: 70 },
  // guardian statues: wake when you come within wakeRange, take wakeTime to crack free
  dog: { hp: 110, speed: 4.4, radius: 0.4, damage: 1, wakeRange: 2.8, wakeTime: 1.4, pounceRange: 2.6, windup: 0.42, lungeSpeed: 9, lungeTime: 0.28, reach: 0.6, cooldown: 1.5, recover: 0.45, score: 120 },
  cat: { hp: 55, speed: 5.2, radius: 0.28, damage: 0.5, wakeRange: 2.6, wakeTime: 1.1, pounceRange: 2.0, windup: 0.22, lungeSpeed: 8, lungeTime: 0.2, reach: 0.45, cooldown: 1.0, recover: 0.3, score: 90 },
  spirit: { hp: 140, speed: 3.2, radius: 0.4, near: 4, far: 7, cooldown: [2.2, 3.4], score: 150 },
  // one creature unique to each floor (game/enemies/floorbeasts.js)
  scorpion: { hp: 90, speed: 3.0, radius: 0.45, damage: 1, range: 1.9, reach: 1.55, windup: 0.55, stingTime: 0.25, recover: 0.5, cooldown: 1.4, slow: 1.5, score: 120 }, // floor 1
  priest: { hp: 80, speed: 2.4, radius: 0.35, damage: 0.5, near: 4, far: 6.5, flee: 2.5, throwRange: 8, windup: 0.5, flight: 0.9, burst: 1.1, cooldown: [2.2, 3.2], slow: 2, score: 110 }, // floor 2
  locusts: { hp: 60, speed: 2.3, radius: 0.7, damage: 0.5, biteEvery: 1, wakeRange: 5, score: 60 }, // floor 3
  croc: { hp: 150, speed: 1.8, radius: 0.5, damage: 1.5, turn: 2.2, range: 3.0, reach: 1.9, windup: 0.55, lungeSpeed: 10, lungeTime: 0.32, recover: 0.9, cooldown: 1.6, score: 180 }, // floor 4
  bennu: { hp: 70, speed: 6, radius: 0.4, damage: 1, orbit: 4, wakeRange: 7, windup: 0.45, diveSpeed: 9.5, diveTime: 0.85, dropEvery: 0.11, fireDelay: 0.55, fireRadius: 0.6, fireDamage: 0.5, retreat: 1, diveEvery: [2.2, 3.6], score: 130 }, // floor 5
  ushabti: { hp: 260, speed: 1.3, radius: 0.45, damage: 1.5, armor: 0.5, range: 2.2, windup: 0.75, slamOffset: 1.1, slamRadius: 1.6, recover: 0.8, cooldown: 1.8, score: 250 }, // floor 6
  anubis: { hp: 220, speed: 2.7, radius: 0.42, damage: 1.5, range: 2.6, reach: 2.4, windup: 0.5, thrustTime: 0.3, recover: 0.6, cooldown: 1.3,
    stepMin: 3, stepMax: 10, sinkTime: 0.45, riseTime: 0.45, stepEvery: [5, 8], score: 240 }, // floor 7
};

export const SPIRIT_ATTACK = {
  fire: { bolts: 3, spread: 0.28, speed: 8.5, damage: 1 },
  water: { speed: 5, maxRadius: 7.5, thickness: 0.45, damage: 1 },
  sand: { speed: 7, damage: 0.5, slow: 2, windup: 0.45 },
  storm: { delay: 0.7, radius: 1.2, damage: 1, chain: 2, chainGap: 0.25 },
};

export const BOSS = {
  hp: 2240,               // 20% below the old 2800
  radius: 0.95,
  speed: [1.7, 2.1, 2.7],
  summonEvery: 10,
  slamTelegraph: 0.8,
  slamRange: 2.4,
  shockSpeed: 7,
  shockMax: 7,
  orbs: [6, 12, 18],
  orbSpeed: 5,
  orbTelegraph: 0.65,
  cooldownScale: [0.9, 0.75, 0.55],
  // curse rain (phase 2+): bolts called down on and around the player
  rain: { count: 3, telegraph: 0.9, radius: 1.3, spread: 2.6 },
  shockGap: 0.35,          // delay between a slam's shockwaves (Khufu sends two)
  repeatCdStep: 0.04,      // each later pyramid's Pharaoh attacks 4% more often (down to 70%)
  wakeTime: 2.2,
  deathTime: 3.6,
  score: 5000,
};

export const TRAP = {
  plateDelay: 0.35,
  plateRearm: 2,
  arrowSpeed: 16,
  arrowDamage: 1,
  arrowEnemyDamage: 80,
  spikesEnemyDamage: 40,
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

// ---------------------------------------------------------------------------
// Round 4: weapons, gold, the shop, and repeat pyramids.

// Arrays are indexed by combo step (3-hit combo). `model` is the player model
// drawn while it's equipped. Damage scale: enemy HP was rescaled to match
// (a mummy takes about four khopesh hits, as before).
export const WEAPONS = {
  khopesh: {
    name: 'Khopesh', price: 0, model: 'player',
    desc: 'Balanced bronze sickle-sword. Your trusty starter.',
    damage: [40, 40, 60], range: [2.15, 2.15, 2.5], arc: [2.5, 2.5, 3.1],
    duration: [0.3, 0.3, 0.42], hitAt: [0.35, 0.35, 0.45], knockback: [5, 5, 10], lunge: [3, 3, 4.5],
  },
  knuckles: {
    name: 'Brass Knuckles', price: 3000, model: 'player_knuckles',
    desc: 'Slower, slightly shorter reach, hits harder. 55 damage.',
    damage: [55, 55, 70], range: [1.85, 1.85, 2.05], arc: [2.2, 2.2, 2.6],
    duration: [0.39, 0.39, 0.55], hitAt: [0.4, 0.4, 0.5], knockback: [6, 6, 12], lunge: [2.5, 2.5, 4],
  },
  daggers: {
    name: 'Twin Daggers', price: 5000, model: 'player_daggers',
    desc: 'Very short reach, much faster strikes. 15 damage.',
    damage: [15, 15, 20], range: [1.45, 1.45, 1.6], arc: [2.3, 2.3, 2.8],
    duration: [0.14, 0.14, 0.2], hitAt: [0.35, 0.35, 0.45], knockback: [2, 2, 4], lunge: [2, 2, 3],
  },
  hatchet: {
    name: 'Hatchet', price: 8000, model: 'player_hatchet',
    desc: 'Swing it (35) or throw it with right-click / R (45). It flies back to you.',
    damage: [35, 35, 45], range: [2.05, 2.05, 2.35], arc: [2.4, 2.4, 2.9],
    duration: [0.33, 0.33, 0.46], hitAt: [0.35, 0.35, 0.45], knockback: [5, 5, 10], lunge: [3, 3, 4.5],
    // thrown: flies out, pierces, comes back like a boomerang
    throw: { damage: 45, speed: 15, range: 9, returnSpeed: 17, radius: 0.55, knockback: 6, maxTime: 4 },
  },
};
// Dev only: never in the shop, equipped from the dev panel.
WEAPONS.staff = {
  name: "Pharaoh's Staff", price: 0, model: 'player_staff', dev: true,
  desc: 'Dev only. 500 damage per hit. Right-click / R: a golden ritual circle fires a beam of light that slays everything inside.',
  damage: [500, 500, 500], range: [2.4, 2.4, 2.7], arc: [2.6, 2.6, 3.2],
  duration: [0.32, 0.32, 0.44], hitAt: [0.35, 0.35, 0.45], knockback: [8, 8, 14], lunge: [3, 3, 4.5],
  // ritual: circle forms (form s), beam burns (beam s) killing all within radius, then fades
  ritual: { radius: 3.2, form: 0.8, beam: 2.6, fade: 0.5, cooldown: 0.8 },
};
export const WEAPON_ORDER = ['khopesh', 'knuckles', 'daggers', 'hatchet'];
export const DEV_WEAPONS = ['staff'];

// Gold: a full winning run is worth roughly 2,500 (before the pyramid bonus).
// The Great Sphinx, guardian of floor 4's stairs (game/sphinx.js).
export const SPHINX = {
  hp: 1500,
  radius: 1.05,
  speed: [2.0, 2.6],          // phase 1, phase 2 (below half health)
  wakeTime: 2.4,
  cooldown: [1.7, 1.15],
  swipe: { range: 3.0, windup: 0.6, radius: 1.5 },
  pounce: { windup: 0.75, air: 0.55, radius: 1.7, maxDist: 7, ring: 4.5 },
  breath: { windup: 0.75, count: [5, 7], spread: 0.2, speed: 7, slow: 1.2 },
  deathTime: 2.8,
  score: 2500,
};

export const GOLD = {
  // (a run holds ~100 treasure piles and ~4,000 gold if you take everything;
  //  a typical winning run collects about 2,500)
  treasure: [15, 30],                // per treasure pile
  kill: { mummy: 8, bat: 3, scarab: 2, spirit: 12, cobra: 5, dog: 9, cat: 7, scorpion: 7, priest: 10, locusts: 4, croc: 14, bennu: 10, ushabti: 20, anubis: 18 },
  floorClear: 30,                    // × the floor number
  boss: 400,
  sphinx: 120,
};

// Shop prices (one-run items are used up by the next run).
export const SHOP = {
  blessing: 800,
  maxBlessings: 3,                   // pre-run blessings per run
  jar: 300,
  oil: 400,
  oilBonus: 0.5,                     // lamp oil: +50% torch capacity
  map: 500,
  rebirth: 2000,
  rebirthHeal: 0.5,                  // Ankh of Rebirth revives at this fraction of max HP
};

// Each extra pyramid compounds these on top of the previous one.
export const PYRAMID = { hp: 1.35, damage: 1.2, gold: 1.5 };
