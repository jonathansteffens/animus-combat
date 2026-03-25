// ═══════════════════════════════════════
//  CONFIG
// ═══════════════════════════════════════

// ── Class Definitions ──
// Skill keywords:
//   isDefault — fires automatically if nothing queued (must be free)
//   charge X  — X pulses winding up before skill fires
//   stasis    — ATB frozen while active; native Regen disabled
//   toggle    — can be activated / deactivated at any time (instant action)
//   degen     — { stat, amount } — lose amount per Pulse (resolved at amount/10 per Tick)
//   spRegen   — amount of Max-SP% restored per Pulse (resolved at amount/10 per Tick)
//   instant   — effect triggers immediately without interrupting ATB
//   barrier   — absorbs N hits of damage (each point negates one hit entirely)
//   timeLock  — pauses active cooldowns on the target
//   magic     — uses MAG vs MDEF for damage
//   mpRestore — restore N resource after dealing damage
//   costAllResource — spend all current resource; mpSpent passed to damage calc
//   selfBarrier — grants N barrier to self (instant)
//   selfTimeLock — applies timeLock to self when toggle activates

const VANGUARD_SKILLS = {
  smash:  { name: 'Smash',  icon: '⚔️',  sp: 0, isDefault: true,
            desc: '100% ATT — standard strike' },
  sunder: { name: 'Sunder', icon: '🪓',  sp: 2, charge: 1, atkMult: 3.0,
            desc: 'Charge 1 — 300% ATT' },
  brace:  { name: 'Brace',  icon: '🛡️', sp: 5, instant: true, duration: 1, cooldown: 1,
            desc: 'Instant — +5 DEF, −50% ATT for 1 Pulse. Cooldown 1.' },
  shockwave: { name: 'Shockwave', icon: '💥', sp: 4, atkMult: 1.5, scope: 'row',
               desc: 'Row — 150% ATT ground slam' },
};

const ARCANIST_SKILLS = {
  cantrip:      { name: 'Cantrip',       icon: '🔮', sp: 0, isDefault: true, magic: true, atkMult: 1.0,
                  mpRestore: 1, desc: '100% MAG — restores 1 MP' },
  temporalWarp: { name: 'Temporal Warp', icon: '⏳', sp: 5, instant: true, scope: 'all',
                  debuff: { key: 'slowed', data: { pulses: 2, value: 5, label: 'Slow', good: false } },
                  desc: 'Instant — Slow all enemies 50% for 2 Pulses' },
  focus:        { name: 'Focus',         icon: '🧘', sp: 0, toggle: true, stasis: true, spRegen: 20,
                  selfTimeLock: true, desc: 'Toggle — Stasis, 20% MP Regen, Time-Lock' },
  arcaneWard:   { name: 'Arcane Ward',   icon: '🛡️', sp: 5, instant: true, cooldown: 3,
                  selfBarrier: 1, desc: 'Instant — Barrier 1. Cooldown 3.' },
  manaBomb:     { name: 'Mana Bomb',     icon: '💣', costAllResource: true, magic: true, cooldown: 3,
                  scope: 'all', atkMult: 1.0, desc: 'ALL MP — 100% MAG AoE, +5% per MP spent. Cooldown 3.' },
};

const CLASS_DEFS = {
  vanguard: {
    name: 'Vanguard', resource: 'SP',
    base:   { maxHP: 20, maxSP: 10, atk: 2, mag: 0, def: 0, mdef: 0, spd: 5, hpRegen: 5, spRegen: 10 },
    growth: { maxHP: 10, maxSP: 5,  atk: 1, mag: 0, def: 0.5, mdef: 0.2, spd: 0.2, hpRegen: 0, spRegen: 0 },
    skills: VANGUARD_SKILLS,
    skillOrder: ['smash', 'sunder', 'brace', 'shockwave'],
  },
  arcanist: {
    name: 'Arcanist', resource: 'MP',
    base:   { maxHP: 12, maxSP: 20, atk: 0, mag: 3, def: 0, mdef: 1, spd: 4, hpRegen: 2, spRegen: 0 },
    growth: { maxHP: 6,  maxSP: 10, atk: 0, mag: 1, def: 0.1, mdef: 0.5, spd: 0.2, hpRegen: 0, spRegen: 0 },
    skills: ARCANIST_SKILLS,
    skillOrder: ['cantrip', 'temporalWarp', 'focus', 'arcaneWard', 'manaBomb'],
  },
};

// Active player config — populated from selected class
let P_BASE = { ...CLASS_DEFS.vanguard.base };
let P_GROWTH = { ...CLASS_DEFS.vanguard.growth };
const P_DEF = { ...P_BASE };
const E_DEF = { maxHP: 5, atk: 1, mag: 0, def: 1, mdef: 0, spd: 5 };

const P = { ...P_DEF };
const E = { ...E_DEF };

// Active skill config — populated from selected class
let SKILLS = { ...VANGUARD_SKILLS };
let SKILL_ORDER = [...CLASS_DEFS.vanguard.skillOrder];

// XP required to reach level L: floor(25 * L^2.2)
function xpRequired(level) { return Math.floor(25 * Math.pow(level, 2.2)); }

// Compute player stats from level
function applyPlayerLevel(level) {
  for (const key of Object.keys(P_BASE)) {
    P[key] = P_BASE[key] + P_GROWTH[key] * (level - 1);
  }
}

// Switch active class — updates stats, skills, and UI
function applyClass(classKey) {
  const cls = CLASS_DEFS[classKey];
  if (!cls) return;
  playerProg.class = classKey;
  // Copy base/growth
  P_BASE = { ...cls.base };
  P_GROWTH = { ...cls.growth };
  // Copy skills
  SKILLS = {};
  for (const [k, v] of Object.entries(cls.skills)) SKILLS[k] = { ...v };
  SKILL_ORDER = [...cls.skillOrder];
  // Re-apply augments for Vanguard (if any)
  if (classKey === 'vanguard') {
    for (const augId of Object.keys(playerProg.augments)) {
      const aug = AUGMENTS[augId];
      if (aug && aug.apply) aug.apply();
    }
  }
}

// Persistent player progression (survives between fights)
let playerProg = { level: 1, xp: 0, pp: 0, augments: {}, subclass: null, subclassPending: false, class: 'vanguard' };

// ── Enemy Move Definitions (data-driven) ──
// Move properties: name, icon, label, atkMult, hitCount, hitMult,
//   debuff, toggle, stasis, degen, statMod, summon, charge, ranged, splash, scope
const RAT_MOVES = {
  scratch: { name: 'Scratch', icon: '⚔️', label: 'Attack', atkMult: 1.0 },
  screech: { name: 'Screech', icon: '💀', label: 'Debuff',
             debuff: { key: 'defDown', data: { pulses: 2, value: 2, label: 'DEF −2', good: false } } },
  flurry:  { name: 'Flurry',  icon: '⚡', label: 'Flurry', hitCount: 5, hitMult: 0.5 },
};
const SHIELD_RAT_MOVES = {
  bash:    { name: 'Bash',    icon: '🛡️', label: 'Attack', atkMult: 1.0 },
  phalanx: { name: 'Phalanx', icon: '🛡️', label: 'Defend', instant: true,
             applySolid: true },
};
const RAT_MAGE_MOVES = {
  manaBolt:   { name: 'Strike',      icon: '🔮', label: 'Magic',  atkMult: 1.0, magic: true },
  cinder:     { name: 'Cinder',      icon: '🔥', label: 'Splash', atkMult: 1.5, magic: true, charge: 1, splash: true },
  meditation: { name: 'Meditation',  icon: '🧘', label: 'Channel',
                toggle: true, stasis: true },
  arcaneWard: { name: 'Arcane Ward', icon: '🛡️', label: 'Ward', instant: true,
                applyBarrier: 1 },
};
const CAGED_RAT_MOVES = {
  rage: { name: 'Rage', icon: '💢', label: 'Rage', instant: true,
          statMod: { key: 'atkUp', data: { pulses: 999, value: 1, label: 'ATK +1', good: true } } },
};
const ANGRY_RAT_MOVES = {
  berserk: { name: 'Berserk', icon: '⚔️', label: 'Attack', atkMult: 1.0 },
};
const RATIFICER_MOVES = {
  spannerThrow: { name: 'Strike',        icon: '🔮', label: 'Magic', atkMult: 1.0, magic: true },
  deployCannon: { name: 'Deploy Cannon', icon: '⚙️', label: 'Summon', charge: 1,
                  summon: { typeKey: 'ratCannon' } },
  overclock:    { name: 'Overclock',     icon: '⚡', label: 'Buff', instant: true },
};
const RAT_CANNON_MOVES = {
  siegeShot: { name: 'Siege Shot', icon: '💥', label: 'Siege', atkMult: 5.0, ranged: true, charge: 3 },
};

// ── Move-selection AI per enemy type ──
// Fixed sequence: Scratch → Scratch → Screech → Flurry → repeat
const RAT_SEQUENCE = ['scratch', 'scratch', 'screech', 'flurry'];
function pickNextRatMove(e) {
  e._seqIdx = ((e._seqIdx || 0) + 1) % RAT_SEQUENCE.length;
  return RAT_SEQUENCE[e._seqIdx];
}
function pickShieldRatMove(e) {
  // GDD: Turn 1 Phalanx (if in C1). Then loops Strike [Melee].
  // Phalanx is Instant — used once, grants Solid+Immobile permanently.
  if (e.rank === 0 && !e._phalanxUsed) {
    return 'phalanx';
  }
  return 'bash';
}
// Phase-based: Meditation ON 2 Pulses → OFF, queue Cinder → Mana Bolt loop
function pickRatMageMove(e) {
  if (e.chargingMove) return e.chargingMove;
  e._phase = e._phase || 'building';
  e._meditatePulses = e._meditatePulses || 0;

  if (e._phase === 'building') {
    e._meditatePulses++;
    if (e._meditatePulses >= 2) {
      // Done meditating — switch to striking
      e._phase = 'striking';
      e._meditatePulses = 0;
      // Deactivate meditation toggle
      if (e.toggleSkill === 'meditation') {
        e.toggleSkill = null;
      }
      return 'cinder';
    }
    return 'meditation';
  }
  if (e._phase === 'striking') {
    e._phase = 'cleanup';
    return 'cinder';
  }
  // Cleanup: cast Arcane Ward once for survivability, then Mana Bolt
  if (!e._wardUsed) {
    e._wardUsed = true;
    return 'arcaneWard';
  }
  return 'manaBolt';
}
function pickCagedRatMove(e) {
  return 'rage'; // always loops Rage
}
function pickAngryRatMove(e) {
  return 'berserk'; // always uses Berserk
}
// GDD: Every 3 Pulses, if empty slot in C1/C2, Deploy Cannon.
//      Immediately after summon, Overclock the new unit.
//      Spanner Throw as default fallback.
function pickRatificerMove(e) {
  if (e.chargingMove) return e.chargingMove;
  // After a summon, queue Overclock
  if (e._pendingOverclock) return 'overclock';
  e._actionCount = (e._actionCount || 0) + 1;
  if (e._actionCount % 3 === 0) {
    // Check for empty slot in C1 (rank 0) or C2 (rank 1)
    const hasSlot = gs && (function() {
      for (let r = 0; r <= 1; r++)
        for (let f = 0; f < GRID_FILES; f++)
          if (!gs.enemies[r][f]) return true;
      return false;
    })();
    if (hasSlot) return 'deployCannon';
  }
  return 'spannerThrow';
}

// ── Enemy Type Registry ──
const ENEMY_TYPES = {
  rat:       { name: 'Big Rat',          base: { maxHP: 5,  atk: 1, mag: 0, def: 1, mdef: 0, spd: 5 }, moves: RAT_MOVES,       firstMove: 'scratch',      xp: 1,  pickMove: pickNextRatMove },
  shieldRat: { name: 'Shield Rat',       base: { maxHP: 15, atk: 1, mag: 0, def: 2, mdef: 1, spd: 4 }, moves: SHIELD_RAT_MOVES,firstMove: 'bash',         xp: 3,  pickMove: pickShieldRatMove },
  ratMage:   { name: 'Rat Mage',         base: { maxHP: 8,  atk: 0, mag: 3, def: 0, mdef: 2, spd: 5 }, moves: RAT_MAGE_MOVES,  firstMove: 'meditation',   xp: 3,  pickMove: pickRatMageMove },
  cagedRat:  { name: 'Caged Rat',        base: { maxHP: 10, atk: 1, mag: 0, def: 2, mdef: 2, spd: 2 }, moves: CAGED_RAT_MOVES, firstMove: 'rage',         xp: 2,  pickMove: pickCagedRatMove, stationary: true, isObject: true },
  angryRat:  { name: 'Angry Rat',        base: { maxHP: 12, atk: 1, mag: 0, def: 0, mdef: 0, spd: 8 }, moves: ANGRY_RAT_MOVES, firstMove: 'berserk',      xp: 2,  pickMove: pickAngryRatMove },
  palisade:  { name: 'Palisade Barrier', base: { maxHP: 10, atk: 0, mag: 0, def: 0, mdef: 0, spd: 0 }, moves: {},              firstMove: null,           xp: 0,  pickMove: () => null, stationary: true, isObject: true },
  ratificer: { name: 'Ratificer',        base: { maxHP: 50, atk: 2, mag: 4, def: 2, mdef: 2, spd: 6 }, moves: RATIFICER_MOVES, firstMove: 'spannerThrow', xp: 10, pickMove: pickRatificerMove, isBoss: true },
  ratCannon: { name: 'Rat Cannon',       base: { maxHP: 10, atk: 8, mag: 0, def: 0, mdef: 0, spd: 3 }, moves: RAT_CANNON_MOVES,firstMove: 'siegeShot',    xp: 3,  pickMove: () => 'siegeShot', stationary: true },
};

// ── Perk Point Augments ──
const AUGMENTS = {
  bloodPact:    { name: 'Blood Pact',     cost: 1,
    desc: 'Sunder: Cost changes from 2 SP to 5 HP.',
    apply() { SKILLS.sunder.sp = 0; SKILLS.sunder.hpCost = 5; buildSkillGrid(); } },
  titansWeight: { name: "Titan's Weight", cost: 2,
    desc: 'Sunder: Charge increases to 2. Damage increases to 600% ATT.',
    apply() { SKILLS.sunder.charge = 2; SKILLS.sunder.atkMult = 6.0;
              SKILLS.sunder.desc = 'Charge 2 — 600% ATT'; buildSkillGrid(); } },
  shockwave:    { name: 'Shockwave',      cost: 2,
    desc: 'Smash: Scope changes from Single to Row.',
    apply() { SKILLS.smash.scope = 'row'; } },
  shieldBreaker:{ name: 'Shield Breaker', cost: 3,
    desc: 'Sunder: Adds Piercing. Target gets DEF −5 for 2 Pulses.',
    apply() { SKILLS.sunder.piercing = true;
              SKILLS.sunder.debuff = { key: 'defDown', data: { pulses: 2, value: 5, label: 'DEF −5', good: false } }; } },
};

// ── Subclass Stubs ──
const SUBCLASSES = {
  juggernaut: { name: 'Juggernaut', desc: 'Unstoppable heavy armor specialization.' },
  berserker:  { name: 'Berserker',  desc: 'Aggressive melee specialization.' },
};

// Enemy level scaling for dev panel (legacy)
function applyEnemyLevel(level) {
  for (const key of Object.keys(E_DEF)) E[key] = E_DEF[key] * level;
}

// Grid dimensions: gs.enemies[rank][file]
// ── GDD Notation Mapping (R#C#) ──
//   Code "rank" → GDD Column (C): 0 = C1 (Front), 1 = C2 (Mid), 2 = C3 (Back)
//   Code "file" → GDD Row (R):    0 = R1 (Top),   1 = R2 (Centre), 2 = R3 (Bottom)
//   So gs.enemies[0][1] = R2C1 (Centre Front)
const GRID_RANKS = 3, GRID_FILES = 3;

// ── Room 1 Wave Table — Tutorial: The Rat Den ──
// Format: [typeKey, rank (C depth), file (R position)]
// GDD notation: R#C# where R=Row(horizontal), C=Column(depth)
const ROOM_1_WAVES = [
  null,                                                                                      // index 0 unused
  [['rat', 0, 1]],                                                                           // Wave  1: R2C1 — The Basics (Pulse & Strike)
  [['rat', 0, 0], ['rat', 0, 2]],                                                            // Wave  2: R1C1, R3C1 — Multi-Targeting (Speed & Priority)
  [['shieldRat', 0, 1], ['rat', 1, 1]],                                                      // Wave  3: R2C1, R2C2 — Front-Line Defense (Obstruction)
  [['ratMage', 2, 1]],                                                                       // Wave  4: R2C3 — Bypassing the Line (Ranged & Magic)
  [['rat', 0, 0], ['rat', 0, 2]],                                                            // Wave  5: R1C1, R3C1 — The Toll of Time (Debuffs)
  [['ratCannon', 1, 1]],                                                                     // Wave  6: R2C2 — Telegraphs (Charge & Interrupt)
  [['palisade', 0, 1], ['ratMage', 1, 1]],                                                   // Wave  7: R2C1, R2C2 — The Wall (Solid & Target Blocking)
  [['shieldRat', 0, 1], ['rat', 1, 1]],                                                      // Wave  8: R2C1, R2C2 — Tactical Pushing (Shield Bash)
  [['cagedRat', 1, 1]],                                                                      // Wave  9: R2C2 — Environmental Triggers (Caged Rat)
  [['palisade', 0, 0], ['palisade', 0, 2], ['ratificer', 2, 1]],                             // Wave 10: R1C1, R3C1, R2C3 — The Mini-Boss (Synthesis)
];

// ═══════════════════════════════════════
//  STATE
// ═══════════════════════════════════════
let gs, animId, lastTs, speedMult = 1, paused = false;

const MAX_ROUNDS = 10;

function makeEnemy(typeKey, level = 1) {
  const key  = typeKey || 'rat';
  const type = ENEMY_TYPES[key] || ENEMY_TYPES.rat;
  const stats = {};
  for (const k of Object.keys(type.base)) stats[k] = type.base[k] * level;
  return {
    typeKey: key, level, stats,
    hp: stats.maxHP, atb: 0, barrier: 0,
    nextMove: type.firstMove, lastMove: null, statuses: {},
    xpReward: type.xp || 1, tickAccum: 0, stunRemaining: 0,
    toggleSkill: null, chargingMove: null, chargeRemaining: 0,
    _actionCount: 0
  };
}

function buildWaveGrid(waveNum, level) {
  const g = Array.from({ length: GRID_RANKS }, () => Array(GRID_FILES).fill(null));
  const wave = ROOM_1_WAVES[waveNum];
  if (wave) {
    for (const [typeKey, rank, file] of wave) {
      const enemy = makeEnemy(typeKey, level);
      enemy.rank = rank;
      enemy.file = file;
      // Let AI pick the real first move now that rank/file are known
      const etype = ENEMY_TYPES[typeKey];
      if (etype && etype.pickMove) {
        const aiMove = etype.pickMove(enemy);
        if (aiMove) enemy.nextMove = aiMove;
      }
      g[rank][file] = enemy;
    }
  }
  return g;
}

function makeEnemyGrid() {
  return buildWaveGrid(1, 1);
}

function initState() {
  gs = {
    running: false,
    round: 1,
    player: { hp: P.maxHP, sp: P.maxSP, atb: 0, barrier: 0, statuses: {},
              chargingSkill: null,   // skill key being charged (Charge keyword)
              chargeRemaining: 0,    // pulses left before charge fires
              stasisPulses: 0,       // stasis pulses remaining (Stasis keyword)
              stasisTotal: 0,        // initial stasis pulse count (for bar %)
              stasisTimer: 0,        // progress through current stasis pulse (0→1)
              stasisSkill: null,     // skill key that triggered current stasis
              toggleSkill: null,     // currently active toggle skill
              tickAccum: 0,          // tick accumulator (fires every 0.1)
              stunRemaining: 0,      // stun pulses remaining
              braceTimer: 0,         // Brace independent timer (0→1)
              bracePhase: null,      // 'active' | 'cooldown' | null
              skillCooldowns: {} },  // per-skill cooldown counters (pulses remaining)
    enemies: makeEnemyGrid(),
    target: { rank: 0, file: 1 },   // currently targeted cell
    queued: null,
    retreatArmed: false,
  };
  buildRoundPips();
}

// ═══════════════════════════════════════
//  HELPERS
// ═══════════════════════════════════════
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function r1(v) { return Math.round(v * 10) / 10; }

// Damage formula: raw = atk * mult. DEF reduces proportionally.
// DEF is highly effective vs small hits (diminishing returns on heavy strikes).
function dmg(atk, def, mult = 1) {
  const raw = atk * mult;
  const reduced = raw * (raw / (raw + def));
  return reduced;
}

// Returns the enemy object at the current target cell, or null.
function getTarget() {
  if (!gs.target) return null;
  return gs.enemies[gs.target.rank][gs.target.file] || null;
}

// Select the front-most, top-most living enemy.
// Prefers non-obstructed targets (melee-accessible).
function autoSelectTarget() {
  // First pass: non-obstructed enemies (front to back, top to bottom)
  for (let rank = 0; rank < GRID_RANKS; rank++) {
    for (let file = 0; file < GRID_FILES; file++) {
      if (gs.enemies[rank][file] && !isObstructed(rank, file)) {
        gs.target = { rank, file };
        return;
      }
    }
  }
  // Fallback: any living enemy (needed for ranged skills / all dead in front)
  for (let rank = 0; rank < GRID_RANKS; rank++) {
    for (let file = 0; file < GRID_FILES; file++) {
      if (gs.enemies[rank][file]) {
        gs.target = { rank, file };
        return;
      }
    }
  }
  gs.target = null; // no enemies left
}

function anyEnemyAlive() {
  return gs.enemies.some(col => col.some(e => e !== null));
}

function playerAtk() {
  let a = P.atk;
  if (gs.player.statuses.braced) a *= 0.5;
  return a;
}

function playerMag() {
  return P.mag;
}

function playerDef() {
  let d = P.def;
  if (gs.player.statuses.braced)  d += 5;
  if (gs.player.statuses.defDown) d = Math.max(0, d - gs.player.statuses.defDown.value);
  return d;
}

function playerMdef() {
  let d = P.mdef;
  if (gs.player.statuses.mdefDown) d = Math.max(0, d - gs.player.statuses.mdefDown.value);
  return d;
}

function enemyAtk(e) {
  let a = e.stats.atk;
  if (e.statuses.atkUp)       a += e.statuses.atkUp.value;
  if (e.statuses.overclocked) a += e.statuses.overclocked.value;
  return a;
}

function enemyMag(e) {
  let m = e.stats.mag || 0;
  if (e.statuses.magUp) m += e.statuses.magUp.value;
  return m;
}

function enemyDef(e) {
  let d = e.stats.def;
  if (e.statuses.defUp) d += e.statuses.defUp.value;
  return d;
}

function enemyMdef(e) {
  return e.stats.mdef || 0;
}

function setStatus(target, key, data) {
  // Objects are immune to all status effects (except self-applied ones like Rage ATK buff)
  if (target.typeKey) {
    const type = ENEMY_TYPES[target.typeKey];
    if (type && type.isObject && !data.good) return; // block debuffs on Objects
  }
  target.statuses[key] = data;
}
function hasStatus(target, key) { return !!target.statuses[key]; }
function clearStatus(target, key) { delete target.statuses[key]; }

// Obstruction: an enemy is obstructed if any living enemy in a lower rank
// Any enemy at a lower rank (closer to the player) in the same file obstructs.
// Obstructed targets take 50% melee damage. Ranged/Piercing/Magic bypass the penalty.
// Stationary objects block targeting entirely (even magic).
// Solid blocks targeting for physical attacks (magic bypasses Solid).
function isObstructed(rank, file, opts) {
  const isMagicAtk = opts && opts.magic;
  for (let r = 0; r < rank; r++) {
    const blocker = gs.enemies[r][file];
    if (!blocker) continue;
    // Any living enemy in front causes obstruction (50% damage penalty)
    return true;
  }
  return false;
}

// Hard-blocked: stationary/Solid enemies prevent targeting entirely
function isHardBlocked(rank, file, opts) {
  const isMagicAtk = opts && opts.magic;
  for (let r = 0; r < rank; r++) {
    const blocker = gs.enemies[r][file];
    if (!blocker) continue;
    const type = ENEMY_TYPES[blocker.typeKey];
    // Stationary objects (Palisade, Caged Rat) always block — even magic
    if (type && type.stationary) return true;
    // Solid flag (e.g. Shield Rat after Phalanx) — magic bypasses Solid
    if (!isMagicAtk && blocker._solid) return true;
  }
  return false;
}

// Check if a cell is blocked by a Solid unit (for splash propagation)
function isSolidBlocked(fromRank, fromFile, toRank, toFile) {
  // Splash cannot propagate through a Solid enemy
  const e = gs.enemies[toRank]?.[toFile];
  if (e && e._solid) return true;
  // If moving along same file, check blockers between
  if (fromFile === toFile) {
    const minR = Math.min(fromRank, toRank);
    const maxR = Math.max(fromRank, toRank);
    for (let r = minR; r <= maxR; r++) {
      const blocker = gs.enemies[r]?.[toFile];
      if (blocker && blocker._solid && r !== fromRank) return true;
    }
  }
  return false;
}

// Tick enemy status durations (called once per enemy Pulse).
function tickEnemyStatuses(e) {
  for (const k of Object.keys(e.statuses)) {
    const s = e.statuses[k];
    if (s.pulses !== undefined && s.pulses < 900) {
      s.pulses--;
      if (s.pulses <= 0) clearStatus(e, k);
    }
  }
}

function tickPlayerStatuses() {
  for (const k of Object.keys(gs.player.statuses)) {
    const s = gs.player.statuses[k];
    if (s.pulses !== undefined && s.pulses < 900) {
      s.pulses--;
      if (s.pulses <= 0) clearStatus(gs.player, k);
    }
  }
  // Tick skill cooldowns (Time-Lock freezes cooldowns)
  if (!hasTimeLock(gs.player)) {
    for (const id of Object.keys(gs.player.skillCooldowns)) {
      if (gs.player.skillCooldowns[id] > 0) {
        gs.player.skillCooldowns[id]--;
      }
    }
  }
}

// ═══════════════════════════════════════
//  KEYWORD HELPERS
// ═══════════════════════════════════════

// Barrier — absorbs incoming hits. Each point of Barrier negates one hit entirely.
// When Barrier > 0, the next hit deals 0 damage and removes 1 Barrier.
function applyBarrier(target, amount) {
  target.barrier = (target.barrier || 0) + amount;
}
// Returns true if the hit was absorbed by barrier (caller should skip damage).
function checkBarrier(target) {
  if (target.barrier && target.barrier > 0) {
    target.barrier--;
    return true; // absorbed
  }
  return false;
}

// Time-Lock — pauses all active cooldowns on the target.
// For player: freezes bracePhase cooldown timer.
// For enemies: freezes charge timers.
function hasTimeLock(target) {
  return !!target.statuses.timeLock;
}

// Charge X — actor spends X pulses winding up before the skill fires.
function beginCharge(actor, skillId) {
  actor.chargingSkill  = skillId;
  actor.chargeRemaining = SKILLS[skillId].charge;
  log(`Vanguard charges up ${SKILLS[skillId].name}…`, 'pl');
}

// Stasis — actor's ATB bar is frozen; native Regen disabled.
// For toggle skills stasis persists until toggled off (pulses = Infinity).
function applyStasis(actor, skillId) {
  actor.stasisPulses = Infinity;  // toggle controls duration
  actor.stasisTotal  = 1;
  actor.stasisTimer  = 0;
  actor.stasisSkill  = skillId || null;
}

function endStasis(actor) {
  actor.stasisPulses = 0;
  actor.stasisTotal  = 0;
  actor.stasisTimer  = 0;
  actor.stasisSkill  = null;
}

// Toggle — activate or deactivate a toggle skill (instant action).
function activateToggle(actor, skillId) {
  actor.toggleSkill = skillId;
  const sk = SKILLS[skillId];
  if (sk.stasis) applyStasis(actor, skillId);
  log(`Vanguard activates ${sk.name}.`, 'pl');
}

function deactivateToggle(actor) {
  const sk = actor.toggleSkill ? SKILLS[actor.toggleSkill] : null;
  if (sk) log(`Vanguard deactivates ${sk.name}.`, 'pl');
  // Clear stasis and any toggle-granted statuses
  if (sk && sk.stasis) endStasis(actor);
  clearStatus(actor, 'shielded');
  actor.toggleSkill = null;
}

// Stun X — ATB pauses for X pulses. Recovered at 0.1 per Tick.
// Objects are immune to Stun.
function applyStun(target, pulses) {
  if (target.typeKey) {
    const type = ENEMY_TYPES[target.typeKey];
    if (type && type.isObject) return; // Objects immune
  }
  target.stunRemaining = (target.stunRemaining || 0) + pulses;
}

// Tick — resolves continuous effects (Regen, Degen, Stun recovery).
// Called once per 0.1 ATB-time worth of real time.
function resolvePlayerTick() {
  const p = gs.player;

  // Stun recovery: 0.1 pulses per tick
  if (p.stunRemaining > 0) {
    p.stunRemaining = Math.max(0, p.stunRemaining - 0.1);
  }

  // Native Regen (disabled during Stasis)
  if (p.stasisPulses <= 0) {
    // HP Regen: hpRegen is % of maxHP per Pulse → /10 per Tick
    if (P.hpRegen > 0) {
      p.hp = Math.min(P.maxHP, p.hp + (P.maxHP * P.hpRegen / 100 / 10));
    }
    // SP Regen: spRegen is % of maxSP per Pulse → /10 per Tick
    if (P.spRegen > 0) {
      p.sp = Math.min(P.maxSP, p.sp + (P.maxSP * P.spRegen / 100 / 10));
    }
  }

  // Toggle-skill Regen (e.g. Focus grants MP regen during stasis)
  if (p.toggleSkill) {
    const tsk = SKILLS[p.toggleSkill];
    if (tsk && tsk.spRegen) {
      p.sp = Math.min(P.maxSP, p.sp + (P.maxSP * tsk.spRegen / 100 / 10));
    }
  }

}

function resolveEnemyTick(e) {
  // Stun recovery: 0.1 pulses per tick
  if (e.stunRemaining > 0) {
    e.stunRemaining = Math.max(0, e.stunRemaining - 0.1);
  }

  // Toggle-skill Degen (HP drain, etc.)
  if (e.toggleSkill) {
    const move = getEnemyMove(e, e.toggleSkill);
    if (move && move.degen) {
      const loss = move.degen.amount / 10;
      if (move.degen.stat === 'hp') {
        e.hp = Math.max(0, e.hp - loss);
        // Auto-deactivate if HP would kill (let checkEnd handle death)
      }
    }
  }
}

// ═══════════════════════════════════════
//  ACTIONS
// ═══════════════════════════════════════
function getDefaultSkill() {
  for (const id of SKILL_ORDER) {
    if (SKILLS[id] && SKILLS[id].isDefault) return id;
  }
  return SKILL_ORDER[0]; // fallback
}

function doPlayer() {
  const p = gs.player;
  const defaultId = getDefaultSkill();

  // ── Select skill ──
  let skillId = gs.queued || defaultId;
  gs.queued = null;

  const sk = SKILLS[skillId];

  // HP cost check (Blood Pact augment)
  if (sk.hpCost && p.hp <= sk.hpCost) {
    log(`Not enough HP — using ${SKILLS[defaultId].name}.`, 'sys');
    skillId = defaultId;
  }
  // SP/MP check — fall back to default
  else if (sk.sp && p.sp < sk.sp) {
    const cls = CLASS_DEFS[playerProg.class] || CLASS_DEFS.vanguard;
    log(`Not enough ${cls.resource} — using ${SKILLS[defaultId].name}.`, 'sys');
    skillId = defaultId;
  }
  // costAllResource needs at least 1 resource
  else if (sk.costAllResource && p.sp < 1) {
    const cls = CLASS_DEFS[playerProg.class] || CLASS_DEFS.vanguard;
    log(`Not enough ${cls.resource} — using ${SKILLS[defaultId].name}.`, 'sys');
    skillId = defaultId;
  }
  // Cooldown check
  else if (sk.cooldown && p.skillCooldowns[skillId] > 0) {
    log(`${sk.name} on cooldown — using ${SKILLS[defaultId].name}.`, 'sys');
    skillId = defaultId;
  }

  const finalSk = SKILLS[skillId];
  if (finalSk.hpCost) {
    p.hp -= finalSk.hpCost;
  }
  // Mana Bomb: spend all resource
  if (finalSk.costAllResource) {
    p._mpSpent = p.sp;
    p.sp = 0;
  } else {
    p.sp -= finalSk.sp || 0;
  }
  // Set cooldown
  if (finalSk.cooldown) {
    p.skillCooldowns[skillId] = finalSk.cooldown;
  }
  executePlayerSkill(skillId);
}

// ── Scope / Splash helpers ──
function resolveTargets(scope, rank, file) {
  const results = [];
  scope = scope || 'single';
  if (scope === 'single') {
    const e = gs.enemies[rank][file];
    if (e) results.push({ rank, file, enemy: e });
  } else if (scope === 'row') {
    // Same file (visual row) across all ranks
    for (let r = 0; r < GRID_RANKS; r++) {
      const e = gs.enemies[r][file];
      if (e) results.push({ rank: r, file, enemy: e });
    }
  } else if (scope === 'all') {
    for (let r = 0; r < GRID_RANKS; r++) {
      for (let f = 0; f < GRID_FILES; f++) {
        const e = gs.enemies[r][f];
        if (e) results.push({ rank: r, file: f, enemy: e });
      }
    }
  }
  return results;
}

function getAdjacentCells(rank, file) {
  const adj = [];
  if (rank > 0) adj.push({ rank: rank - 1, file });
  if (rank < GRID_RANKS - 1) adj.push({ rank: rank + 1, file });
  if (file > 0) adj.push({ rank, file: file - 1 });
  if (file < GRID_FILES - 1) adj.push({ rank, file: file + 1 });
  return adj;
}

function executePlayerSkill(skillId) {
  const p = gs.player;
  const sk = SKILLS[skillId];
  const cls = CLASS_DEFS[playerProg.class] || CLASS_DEFS.vanguard;
  const pName = cls.name;

  // Instant buffs handled in skill click handler, not here
  if (sk.instant) return;

  // Damage skills — resolve targets via scope
  const t = gs.target;
  if (!t) return;
  const scope = sk.scope || 'single';
  const isRanged  = sk.ranged   || false;
  const isPiercing = sk.piercing || false;
  const isMagicSkill = sk.magic || false;
  const targets = resolveTargets(scope, t.rank, t.file);
  if (targets.length === 0) return;

  // Mana Bomb: scale damage by MP spent
  let baseMult = sk.atkMult || 1.0;
  if (sk.costAllResource && p._mpSpent) {
    baseMult *= Math.pow(1.05, p._mpSpent);
    p._mpSpent = 0;
  }

  let totalDmg = 0;

  for (const tgt of targets) {
    // Obstruction: melee attacks on obstructed targets deal 50% damage
    // Ranged, Piercing, or Magic attacks ignore obstruction penalty
    // Magic also bypasses Solid for targeting (but not stationary objects)
    let mult = baseMult;
    const obstructed = isObstructed(tgt.rank, tgt.file, { magic: isMagicSkill });

    // Barrier absorbs entire hits
    if (checkBarrier(tgt.enemy)) {
      log(`Barrier absorbs the hit on ${ENEMY_TYPES[tgt.enemy.typeKey].name}!`, 'sys');
      flashCell(tgt.rank, tgt.file);
      continue;
    }

    let d = isMagicSkill
      ? dmg(playerMag(), enemyMdef(tgt.enemy), mult)
      : dmg(playerAtk(), enemyDef(tgt.enemy), mult);
    // Obstruction: halve final damage for melee attacks on covered targets
    if (!isRanged && !isPiercing && !isMagicSkill && obstructed) {
      d *= 0.5;
    }
    tgt.enemy.hp = clamp(tgt.enemy.hp - d, 0, tgt.enemy.stats.maxHP);
    totalDmg += d;
    flashCell(tgt.rank, tgt.file);
    hitSpriteAt(tgt.rank, tgt.file);

    if (obstructed && !isRanged && !isMagicSkill) {
      log(`(obstructed — ${isPiercing ? 'piercing!' : '50% reduction'})`, 'sys');
    }

    // Splash: 50% damage to adjacent occupied cells
    // Solid enemies block splash propagation
    if (sk.splash) {
      const adj = getAdjacentCells(tgt.rank, tgt.file);
      for (const a of adj) {
        const ae = gs.enemies[a.rank][a.file];
        if (ae && !isSolidBlocked(tgt.rank, tgt.file, a.rank, a.file)) {
          const sd = d * 0.5;
          ae.hp = clamp(ae.hp - sd, 0, ae.stats.maxHP);
          flashCell(a.rank, a.file);
        }
      }
    }

    // Apply debuff alongside damage if skill specifies one
    if (sk.debuff) {
      setStatus(tgt.enemy, sk.debuff.key, { ...sk.debuff.data });
    }
  }

  // mpRestore: restore resource after dealing damage (e.g. Cantrip)
  if (sk.mpRestore && totalDmg > 0) {
    p.sp = Math.min(p.sp + sk.mpRestore, P.maxSP);
  }

  if (targets.length === 1) {
    log(`${pName} uses ${sk.name} for ${r1(totalDmg)} damage.`, 'pl');
  } else {
    log(`${pName} uses ${sk.name} — hits ${targets.length} targets for ${r1(totalDmg)} total damage!`, 'pl');
  }
}

// ── Summon helper ──
function spawnEnemyOfType(typeKey, level, prefRank, prefFile) {
  // Try preferred cell, then any empty cell
  const candidates = [[prefRank, prefFile]];
  for (let r = 0; r < GRID_RANKS; r++) {
    for (let f = 0; f < GRID_FILES; f++) {
      if (r !== prefRank || f !== prefFile) candidates.push([r, f]);
    }
  }
  for (const [r, f] of candidates) {
    if (r >= 0 && r < GRID_RANKS && f >= 0 && f < GRID_FILES && !gs.enemies[r][f]) {
      gs.enemies[r][f] = makeEnemy(typeKey, level);
      buildGrid();
      log(`A ${ENEMY_TYPES[typeKey].name} appears!`, 'sys');
      return true;
    }
  }
  return false; // no empty cell
}

// Get move data for an enemy — uses per-instance overrides if present
function getEnemyMove(e, moveId) {
  if (e._moves && e._moves[moveId]) return e._moves[moveId];
  const type = ENEMY_TYPES[e.typeKey] || ENEMY_TYPES.rat;
  return type.moves[moveId];
}

function doEnemyAction(e, rank, file) {
  const type = ENEMY_TYPES[e.typeKey] || ENEMY_TYPES.rat;
  const moveId = e.nextMove;
  if (!moveId) return; // stationary — should never get here
  const move = getEnemyMove(e, moveId);
  if (!move) return;

  const eName = type.name;
  e.lastMove = moveId;

  // ── Charge start ──
  if (move.charge && !e.chargingMove) {
    e.chargingMove = moveId;
    e.chargeRemaining = move.charge;
    log(`${eName} begins charging ${move.name}…`, 'en');
    e.nextMove = type.pickMove(e);
    return;
  }

  // ── Toggle handling ──
  if (move.toggle) {
    if (e.toggleSkill === moveId) {
      // Already active — AI decided to keep it, do nothing extra
    } else {
      // Activate toggle
      e.toggleSkill = moveId;
      log(`${eName} activates ${move.name}.`, 'en');
      if (move.statMod) {
        setStatus(e, move.statMod.key, { ...move.statMod.data });
      }
    }
    e.nextMove = type.pickMove(e);
    tickEnemyStatuses(e);
    tickPlayerStatuses();
    return;
  }

  // ── Instant: Apply Solid (e.g. Shield Rat Phalanx) ──
  if (move.applySolid) {
    e._solid = true;
    e._phalanxUsed = true;
    log(`${eName} activates ${move.name} — becomes Solid!`, 'en');
    e.nextMove = type.pickMove(e);
    tickEnemyStatuses(e);
    tickPlayerStatuses();
    return;
  }

  // ── Instant: Apply Barrier (e.g. Arcane Ward) ──
  if (move.applyBarrier) {
    applyBarrier(e, move.applyBarrier);
    log(`${eName} uses ${move.name} — gains Barrier ${e.barrier}!`, 'en');
    e.nextMove = type.pickMove(e);
    tickEnemyStatuses(e);
    tickPlayerStatuses();
    return;
  }

  // ── Instant: Apply Time-Lock to targets ──
  if (move.timeLock) {
    // Time-Lock debuffs targets' cooldowns
    if (move.scope === 'all') {
      // Apply to player
      setStatus(gs.player, 'timeLock', { pulses: move.timeLock.pulses, label: 'Time-Lock', good: false });
      log(`${eName} uses ${move.name} — cooldowns frozen!`, 'en');
    }
    e.nextMove = type.pickMove(e);
    tickEnemyStatuses(e);
    tickPlayerStatuses();
    return;
  }

  // ── Summon ──
  if (move.summon) {
    // Prefer C1/C2 (rank 0/1) for Ratificer cannon deployment
    const prefRank = rank <= 1 ? rank : 0;
    spawnEnemyOfType(move.summon.typeKey, e.level, prefRank, file);
    log(`${eName} uses ${move.name}!`, 'en');
    e.chargingMove = null;
    // Flag for Overclock follow-up
    e._pendingOverclock = true;
    e.nextMove = type.pickMove(e);
    tickEnemyStatuses(e);
    tickPlayerStatuses();
    return;
  }

  // ── Overclock (Ratificer instant buff — Buff MAG 2, Duration 3) ──
  if (moveId === 'overclock') {
    e._pendingOverclock = false;
    // Find a ratCannon on the grid and buff it
    let buffed = false;
    outer: for (let r = 0; r < GRID_RANKS; r++) {
      for (let f = 0; f < GRID_FILES; f++) {
        const target = gs.enemies[r][f];
        if (target && target.typeKey === 'ratCannon') {
          setStatus(target, 'magUp', { pulses: 3, value: 2, label: 'MAG +2', good: true });
          log(`${eName} uses ${move.name} on ${ENEMY_TYPES.ratCannon.name}!`, 'en');
          buffed = true;
          break outer;
        }
      }
    }
    if (!buffed) {
      // No cannon — buff self
      setStatus(e, 'magUp', { pulses: 3, value: 2, label: 'MAG +2', good: true });
      log(`${eName} uses ${move.name}!`, 'en');
    }
    e.nextMove = type.pickMove(e);
    tickEnemyStatuses(e);
    tickPlayerStatuses();
    return;
  }

  // ── Self-buff moves (e.g. Caged Rat Rage) ──
  if (move.statMod && !move.toggle && !move.atkMult && !move.debuff) {
    // Stack: increment the existing value instead of replacing
    if (e.statuses[move.statMod.key]) {
      e.statuses[move.statMod.key].value += move.statMod.data.value;
      e.statuses[move.statMod.key].label = `ATK +${e.statuses[move.statMod.key].value}`;
    } else {
      setStatus(e, move.statMod.key, { ...move.statMod.data });
    }
    log(`${eName} uses ${move.name}!`, 'en');
    e.nextMove = type.pickMove(e);
    tickEnemyStatuses(e);
    tickPlayerStatuses();
    return;
  }

  // ── Debuff-only moves ──
  if (move.debuff && !move.atkMult) {
    setStatus(gs.player, move.debuff.key, { ...move.debuff.data });
    log(`${eName} uses ${move.name}!`, 'en');
    flash('player-panel');
    e.chargingMove = null;
    e.nextMove = type.pickMove(e);
    tickEnemyStatuses(e);
    tickPlayerStatuses();
    return;
  }

  // ── Damage moves ──
  const mult = move.atkMult || 1.0;
  const hits = move.hitCount || 1;
  const perHitMult = move.hitMult || 1.0;
  const isMagic = move.magic || false;
  // Magic: uses MAG vs MDEF, ignores Obstruction
  // Ranged: uses ATK vs DEF, ignores Obstruction
  // Melee: uses ATK vs DEF, subject to Obstruction
  const isRanged = move.ranged || false;
  const attackObstructed = !isRanged && !isMagic && isObstructed(rank, file);
  let totalDmg = 0;

  let barrierAbsorbed = 0;
  for (let i = 0; i < hits; i++) {
    // Barrier absorbs entire hits
    if (checkBarrier(gs.player)) {
      barrierAbsorbed++;
      continue;
    }
    let d = isMagic
      ? dmg(enemyMag(e), playerMdef(), mult * perHitMult)
      : dmg(enemyAtk(e), playerDef(), mult * perHitMult);
    if (attackObstructed) d *= 0.5;
    totalDmg += d;
    gs.player.hp = clamp(gs.player.hp - d, 0, P.maxHP);
  }

  if (barrierAbsorbed > 0 && totalDmg === 0) {
    log(`${eName} uses ${move.name} — Barrier absorbs the hit!`, 'en');
  } else if (barrierAbsorbed > 0) {
    log(`${eName} uses ${move.name} — Barrier absorbs ${barrierAbsorbed} hit(s), ${r1(totalDmg)} damage!`, 'en');
  } else if (hits > 1) {
    log(`${eName} uses ${move.name} — ${hits} hits, ${r1(totalDmg)} total damage!`, 'en');
  } else {
    log(`${eName} uses ${move.name} — ${r1(totalDmg)} damage${attackObstructed ? ' (obstructed)' : ''}.`, 'en');
  }
  flash('player-panel'); hitSprite('player');

  // Apply debuff alongside damage if present
  if (move.debuff) {
    setStatus(gs.player, move.debuff.key, { ...move.debuff.data });
  }

  // Splash on enemy attacks: currently single-player target, so no adjacent
  // targets to splash. Infrastructure ready for multi-party support.

  e.chargingMove = null;
  e.nextMove = type.pickMove(e);
  tickEnemyStatuses(e);
  tickPlayerStatuses();
}

// ═══════════════════════════════════════
//  GAME LOOP
// ═══════════════════════════════════════
function getPlayerRate() {
  return P.spd / (P.spd * 5000);  // normalized: 1/5000
}

function getEnemyRate(e) {
  let spd = e.stats.spd;
  // Speed mod from toggle (e.g. Angry Rat Red Mist +2 SPD)
  if (e.toggleSkill) {
    const move = getEnemyMove(e, e.toggleSkill);
    if (move && move.spdMod) spd += move.spdMod;
  }
  // Overclock SPD buff
  if (e.statuses.spdUp) spd += e.statuses.spdUp.value;
  // Slow: value N reduces speed by N*10%  (Slow 5 = 50% reduction)
  if (e.statuses.slowed) {
    spd *= Math.max(0, 1 - e.statuses.slowed.value * 0.1);
  }
  return Math.max(0, spd) / (P.spd * 5000);
}

function loop(ts) {
  if (!gs.running) return;
  const dt = Math.min(ts - lastTs, 80) * speedMult;
  lastTs = ts;

  const pRate = getPlayerRate();

  // ── Player Ticks (time-based, always advance even during Stasis/Stun) ──
  const p = gs.player;
  p.tickAccum += pRate * dt;
  while (p.tickAccum >= 0.1) {
    p.tickAccum -= 0.1;
    resolvePlayerTick();
    if (checkEnd()) return;
  }

  // ── Brace independent timer (advances at player ATB rate, even during stun) ──
  // Time-Lock: freezes cooldown phase (active phase still ticks normally)
  if (p.bracePhase) {
    const timeLocked = hasTimeLock(p) && p.bracePhase === 'cooldown';
    if (!timeLocked) {
      p.braceTimer += pRate * dt;
      if (p.braceTimer >= 1) {
        if (p.bracePhase === 'active') {
          // Duration expired → transition to cooldown
          clearStatus(p, 'braced');
          p.bracePhase = 'cooldown';
          p.braceTimer = 0;
        } else {
          // Cooldown expired → ready again
          p.bracePhase = null;
          p.braceTimer = 0;
        }
      }
    }
  }

  // ── Player ATB ──
  if (p.stunRemaining > 0) {
    // Stun: ATB paused entirely (recovery handled in tick)
  } else if (p.stasisPulses > 0) {
    // Stasis: ATB frozen (toggle controls when it ends)
  } else {
    p.atb += pRate * dt;
    if (p.atb >= 1) {
      p.atb = 0;
      // Tick player statuses (Duration-based buffs/debuffs)
      tickPlayerStatuses();
      if (p.chargingSkill) {
        if (p.chargeRemaining > 0) {
          p.chargeRemaining--;
        } else {
          const skillId = p.chargingSkill;
          p.chargingSkill = null;
          executePlayerSkill(skillId);
          if (checkEnd()) return;
        }
      } else {
        doPlayer();
        if (checkEnd()) return;
      }
    }
  }

  // ── Enemy ATBs ──
  for (let rank = 0; rank < GRID_RANKS; rank++) {
    for (let file = 0; file < GRID_FILES; file++) {
      const e = gs.enemies[rank][file];
      if (!e) continue;

      // Stationary enemies with no moves (e.g. Palisade) — skip ATB entirely
      const type = ENEMY_TYPES[e.typeKey];
      if (type && type.stationary && !e.nextMove) continue;

      const eRate = getEnemyRate(e);

      // Enemy ticks (time-based, always advance)
      e.tickAccum += eRate * dt;
      while (e.tickAccum >= 0.1) {
        e.tickAccum -= 0.1;
        resolveEnemyTick(e);
        if (checkEnd()) return;
      }

      // Enemy ATB (paused if stunned or in toggle-stasis)
      if (e.stunRemaining > 0) continue;
      if (e.toggleSkill) {
        const tMove = getEnemyMove(e, e.toggleSkill);
        if (tMove && tMove.stasis) continue; // stasis from toggle freezes ATB
      }

      e.atb += eRate * dt;
      if (e.atb >= 1) {
        e.atb = 0;

        // Enemy charge handling
        // Time-Lock: freezes charge countdown
        if (e.chargingMove) {
          if (!hasTimeLock(e)) {
            e.chargeRemaining--;
          }
          if (e.chargeRemaining <= 0) {
            // Fire the charged move
            const cMove = e.chargingMove;
            e.nextMove = cMove;
            doEnemyAction(e, rank, file);
          }
          // else still charging — wait for next pulse
        } else {
          doEnemyAction(e, rank, file);
        }
        if (checkEnd()) return;
      }
    }
  }

  render();
  animId = requestAnimationFrame(loop);
}

function awardXP(amount) {
  playerProg.xp += amount;
  let levelledUp = false;
  while (playerProg.xp >= xpRequired(playerProg.level + 1)) {
    playerProg.level++;
    applyPlayerLevel(playerProg.level);
    log(`Level up! You are now level ${playerProg.level}.`, 'sys');
    // Perk point every 2 levels
    if (playerProg.level % 2 === 0) {
      playerProg.pp++;
      log(`+1 Perk Point! (${playerProg.pp} available)`, 'sys');
    }
    // Subclass selection at level 20
    if (playerProg.level === 20) {
      playerProg.subclassPending = true;
    }
    // Restore HP/SP to new max on level up
    gs.player.hp = P.maxHP;
    gs.player.sp = P.maxSP;
    levelledUp = true;
  }
  if (levelledUp) render();
}

function checkEnd() {
  // Remove any dead enemies from the grid
  let anyDied = false;
  let xpGained = 0;
  for (let rank = 0; rank < GRID_RANKS; rank++) {
    for (let file = 0; file < GRID_FILES; file++) {
      const dead = gs.enemies[rank][file];
      if (dead && dead.hp <= 0) {
        xpGained += (dead.xpReward || 1);

        // Caged Rat → Angry Rat transformation
        if (dead.typeKey === 'cagedRat') {
          const inheritedAtk = enemyAtk(dead); // includes stacked ATK buffs
          const angry = makeEnemy('angryRat', dead.level);
          angry.stats.atk = inheritedAtk;
          gs.enemies[rank][file] = angry;
          log('The cage breaks — an Angry Rat emerges!', 'sys');
          buildGrid();
        } else {
          gs.enemies[rank][file] = null;
          clearCell(rank, file);
        }
        anyDied = true;
      }
    }
  }
  if (anyDied) autoSelectTarget();
  if (xpGained > 0) {
    log(`+${xpGained} XP`, 'sys');
    awardXP(xpGained);
  }

  if (!anyEnemyAlive()) {
    if (gs.retreatArmed) {
      gs.running = false;
      render();
      showOverlay('RETREATED', `Retreated after wave ${gs.round}.`, 'RETURN TO MAP');
      return true;
    }
    if (gs.round >= MAX_ROUNDS) {
      gs.running = false;
      render();
      showOverlay('VICTORY', `All ${MAX_ROUNDS} waves defeated.`, 'RETURN TO MAP');
      return true;
    }
    gs.round++;
    spawnEnemy();
    render();
    return false;
  }

  if (gs.player.hp <= 0) {
    gs.running = false;
    render();
    showOverlay('DEFEATED', 'You have fallen.\nYour Anima carries forward…', 'RETURN TO MAP');
    return true;
  }
  return false;
}

function spawnEnemy() {
  const waveNum = gs.round;
  const wave = ROOM_1_WAVES[waveNum];
  if (wave) {
    // Clear grid and populate from wave table
    gs.enemies = buildWaveGrid(waveNum, playerProg.level);
  } else {
    // Fallback: single rat if wave not defined
    const candidates = [[1,1],[0,1],[2,1],[1,0],[1,2],[0,0],[2,0],[0,2],[2,2]];
    for (const [r, f] of candidates) {
      if (!gs.enemies[r][f]) {
        gs.enemies[r][f] = makeEnemy('rat', playerProg.level);
        break;
      }
    }
  }
  autoSelectTarget();
  buildGrid();
  log(`— Round ${gs.round} — A new foe appears! —`, 'sys');
}

// ═══════════════════════════════════════
//  GRID DOM
// ═══════════════════════════════════════
function buildGrid() {
  const container = document.getElementById('enemy-grid');
  container.innerHTML = '';

  // CSS grid is row-major: iterate file (row) outer, rank (column) inner
  for (let file = 0; file < GRID_FILES; file++) {
    for (let rank = 0; rank < GRID_RANKS; rank++) {
      const cell = document.createElement('div');
      cell.className = 'grid-cell';
      cell.id = `cell-${rank}-${file}`;

      const e = gs.enemies[rank][file];
      if (e) {
        cell.classList.add('occupied');
        if (gs.target && gs.target.rank === rank && gs.target.file === file) {
          cell.classList.add('targeted');
        }
        populateCell(cell, rank, file);
        // let/for gives each iteration its own rank/file binding — closure is safe
        cell.addEventListener('click', () => {
          if (!gs.running || !gs.enemies[rank][file]) return;
          // Obstruction: can't directly target obstructed enemies with melee single-target
          const defaultSk = SKILLS[getDefaultSkill()] || {};
          const sk = gs.queued ? SKILLS[gs.queued] : defaultSk;
          const canBypass = sk.ranged || sk.magic || sk.scope === 'row' || sk.scope === 'all';
          if (!canBypass && isHardBlocked(rank, file, { magic: sk.magic })) {
            return; // blocked — melee single-target can't reach past Solid/stationary
          }
          gs.target = { rank, file };
          renderGrid();
        });
      }
      container.appendChild(cell);
    }
  }
}

function populateCell(cell, rank, file) {
  const e = gs.enemies[rank][file];
  if (!e) return;
  const type = ENEMY_TYPES[e.typeKey] || ENEMY_TYPES.rat;
  const moves = type.moves || {};
  const mv = e.nextMove ? moves[e.nextMove] : null;

  // Pick SVG template by enemy type (fallback to rat)
  const tplId = 'tpl-' + (e.typeKey || 'rat');
  const tpl = document.getElementById(tplId) || document.getElementById('tpl-rat');
  const svgClone = tpl.content.firstElementChild.cloneNode(true);

  cell.innerHTML =
    `<div class="cell-content">` +
      `<div class="cell-atb-v">` +
        `<div class="cell-atb-fill" id="catb-${rank}-${file}" style="height:0%"></div>` +
      `</div>` +
      `<div class="cell-sprite-col">` +
        `<div class="cell-intent">` +
          `<span class="ci-icon"  id="cicon-${rank}-${file}">${mv ? mv.icon  : '?'}</span>` +
          `<span class="ci-label" id="clabel-${rank}-${file}">${mv ? mv.label : '—'}</span>` +
        `</div>` +
        `<div class="sprite-wrap enemy" id="csprite-${rank}-${file}"></div>` +
        `<div class="cell-hp-track">` +
          `<div class="cell-hp-fill" id="chp-${rank}-${file}" style="width:100%"></div>` +
        `</div>` +
      `</div>` +
    `</div>`;

  cell.querySelector('.sprite-wrap.enemy').appendChild(svgClone);
}

function clearCell(rank, file) {
  const cell = document.getElementById(`cell-${rank}-${file}`);
  if (!cell) return;
  cell.innerHTML = '';
  cell.className = 'grid-cell';
}

function renderGrid() {
  for (let rank = 0; rank < GRID_RANKS; rank++) {
    for (let file = 0; file < GRID_FILES; file++) {
      const e    = gs.enemies[rank][file];
      const cell = document.getElementById(`cell-${rank}-${file}`);
      if (!cell || !e) continue;

      // ATB bar
      const atbFill = document.getElementById(`catb-${rank}-${file}`);
      if (atbFill) {
        const eType = ENEMY_TYPES[e.typeKey];
        if (eType && eType.stationary) {
          atbFill.style.height = '0%';
          atbFill.className = 'cell-atb-fill';
        } else if (e.stunRemaining > 0) {
          atbFill.style.height = clamp(Math.round(e.atb * 100), 0, 100) + '%';
          atbFill.className = 'cell-atb-fill stun';
        } else if (e.chargingMove) {
          atbFill.style.height = clamp(Math.round(e.atb * 100), 0, 100) + '%';
          atbFill.className = 'cell-atb-fill charging';
        } else {
          atbFill.style.height = clamp(Math.round(e.atb * 100), 0, 100) + '%';
          atbFill.className = 'cell-atb-fill' + (e.atb >= 0.85 ? ' ready' : '');
        }
      }

      // HP bar
      const hpFill = document.getElementById(`chp-${rank}-${file}`);
      if (hpFill) hpFill.style.width = clamp(e.hp / e.stats.maxHP * 100, 0, 100) + '%';

      // Intent
      const type  = ENEMY_TYPES[e.typeKey] || ENEMY_TYPES.rat;
      const moves = type.moves || {};
      const icon  = document.getElementById(`cicon-${rank}-${file}`);
      const label = document.getElementById(`clabel-${rank}-${file}`);
      if (e.chargingMove) {
        const cmv = moves[e.chargingMove];
        if (icon)  icon.textContent  = cmv ? cmv.icon : '⏳';
        if (label) label.textContent = cmv ? cmv.name + ' (' + e.chargeRemaining + ')' : 'Charging';
      } else if (e.toggleSkill) {
        const tmv = moves[e.toggleSkill];
        if (icon)  icon.textContent  = tmv ? tmv.icon : '🔄';
        if (label) label.textContent = tmv ? tmv.name : 'Active';
      } else if (type.stationary) {
        // Show rage stacks if present (Caged Rat), otherwise default barrier label
        const atkBuff = e.statuses.atkUp;
        if (atkBuff) {
          if (icon)  icon.textContent  = '💢';
          if (label) label.textContent = `ATK +${atkBuff.value}`;
        } else {
          if (icon)  icon.textContent  = '🧱';
          if (label) label.textContent = 'Barrier';
        }
      } else {
        const mv = e.nextMove ? moves[e.nextMove] : null;
        if (icon)  icon.textContent  = mv ? mv.icon  : '?';
        if (label) label.textContent = mv ? mv.label : '—';
      }

      // Targeted highlight
      cell.classList.toggle('targeted',
        !!(gs.target && gs.target.rank === rank && gs.target.file === file));

      // Obstruction visual
      cell.classList.toggle('obstructed', isObstructed(rank, file));

      // Slow visual — add/remove slowed indicator
      cell.classList.toggle('slowed', !!e.statuses.slowed);
    }
  }
}

// ═══════════════════════════════════════
//  RENDER
// ═══════════════════════════════════════
function render() {
  const p = gs.player;

  // Player HP bar
  setBarH('player-hp-bar', p.hp / P.maxHP * 100);
  setText('player-hp-val', `${r1(p.hp)} / ${P.maxHP}`);

  // Player SP bar
  setBarH('player-sp-bar', p.sp / P.maxSP * 100);
  setText('player-sp-val', `${r1(p.sp)} / ${P.maxSP}`);

  // Player ATB bar (vertical)
  if (p.stunRemaining > 0) {
    setBarV('player-atb-bar', Math.round(p.atb * 100));
    document.getElementById('player-atb-bar').className = 'atb-v-fill stun';
  } else if (p.stasisPulses > 0) {
    setBarV('player-atb-bar', Math.round(p.atb * 100));
    document.getElementById('player-atb-bar').className = 'atb-v-fill stasis';
  } else {
    setBarV('player-atb-bar', Math.round(p.atb * 100));
    document.getElementById('player-atb-bar').className =
      'atb-v-fill' + (p.atb >= 0.85 ? ' ready' : '');
  }

  // Auto-retarget if current selection became obstructed or dead
  if (gs.target) {
    const tgtEnemy = gs.enemies[gs.target.rank]?.[gs.target.file];
    if (!tgtEnemy) {
      autoSelectTarget();
    } else {
      // Don't retarget if queued skill can bypass obstruction
      const qSk = gs.queued ? SKILLS[gs.queued] : null;
      const qBypass = qSk && (qSk.ranged || qSk.magic || qSk.scope === 'row' || qSk.scope === 'all');
      if (!qBypass && isHardBlocked(gs.target.rank, gs.target.file)) {
        autoSelectTarget();
      }
    }
  }

  // Enemy grid
  renderGrid();

  // Statuses
  renderStatuses('player-statuses', p.statuses, p);

  // Round counter
  updateRoundDisplay();

  // Skills
  renderSkills();

  // Stat panels
  renderStatPanels();
}

function renderStatPanels() {
  const p = gs.player;
  const cls = CLASS_DEFS[playerProg.class] || CLASS_DEFS.vanguard;

  // Dynamic class name and resource label
  setText('sp-p-title', cls.name);
  setText('sp-p-res-lbl', cls.resource);
  setText('resource-label', cls.resource);

  // Update resource bar color class
  const spBar = document.getElementById('player-sp-bar');
  if (spBar) {
    spBar.className = 'bar-fill ' + (cls.resource === 'MP' ? 'mp' : 'sp');
  }

  // Player stats
  const effAtk  = playerAtk();
  const effMag  = playerMag();
  const effDef  = playerDef();
  const effMdef = playerMdef();
  setText('sp-p-hp',   `${r1(p.hp)} / ${P.maxHP}`);
  setText('sp-p-sp',   `${r1(p.sp)} / ${P.maxSP}`);
  setText('sp-p-atk',  `${r1(effAtk)}`);
  setText('sp-p-mag',  `${r1(effMag)}`);
  setText('sp-p-def',  `${r1(effDef)}`);
  setText('sp-p-mdef', `${r1(effMdef)}`);
  setText('sp-p-spd',  `${r1(P.spd)}`);

  // Highlight modified player stats
  const pAtkEl  = document.getElementById('sp-p-atk');
  const pDefEl  = document.getElementById('sp-p-def');
  const pMdefEl = document.getElementById('sp-p-mdef');
  if (pAtkEl) {
    pAtkEl.className = 'sp-val' + (effAtk < P.atk ? ' reduced' : effAtk > P.atk ? ' boosted' : '');
  }
  if (pDefEl) {
    pDefEl.className = 'sp-val' + (effDef > P.def ? ' boosted' : effDef < P.def ? ' reduced' : '');
  }
  if (pMdefEl) {
    pMdefEl.className = 'sp-val' + (effMdef > P.mdef ? ' boosted' : effMdef < P.mdef ? ' reduced' : '');
  }

  // Enemy stats — show currently selected target
  const tgt = gs.target ? gs.enemies[gs.target.rank]?.[gs.target.file] : null;
  const nameEl = document.getElementById('sp-e-name');
  if (!tgt) {
    if (nameEl) nameEl.textContent = 'No Target';
    setText('sp-e-hp',   '—');
    setText('sp-e-atk',  '—');
    setText('sp-e-mag',  '—');
    setText('sp-e-def',  '—');
    setText('sp-e-mdef', '—');
    setText('sp-e-spd',  '—');
    const sEl = document.getElementById('sp-e-statuses');
    if (sEl) sEl.innerHTML = '';
    ['sp-e-atk', 'sp-e-mag', 'sp-e-def', 'sp-e-mdef', 'sp-e-spd'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.className = 'sp-val';
    });
    return;
  }

  const type = ENEMY_TYPES[tgt.typeKey] || ENEMY_TYPES.rat;
  if (nameEl) nameEl.textContent = type.name;

  const eAtk  = enemyAtk(tgt);
  const eMag  = enemyMag(tgt);
  const eDef  = enemyDef(tgt);
  const eMdef = enemyMdef(tgt);
  const eSpd  = tgt.stats.spd;
  const baseAtk  = tgt.stats.atk;
  const baseMag  = tgt.stats.mag || 0;
  const baseDef  = tgt.stats.def;

  setText('sp-e-hp',   `${r1(tgt.hp)} / ${tgt.stats.maxHP}`);
  setText('sp-e-atk',  `${r1(eAtk)}`);
  setText('sp-e-mag',  `${r1(eMag)}`);
  setText('sp-e-def',  `${r1(eDef)}`);
  setText('sp-e-mdef', `${r1(eMdef)}`);
  setText('sp-e-spd',  `${eSpd}`);

  // Highlight modified enemy stats
  const eAtkEl = document.getElementById('sp-e-atk');
  const eMagEl = document.getElementById('sp-e-mag');
  const eDefEl = document.getElementById('sp-e-def');
  if (eAtkEl) {
    eAtkEl.className = 'sp-val' + (eAtk > baseAtk ? ' boosted' : eAtk < baseAtk ? ' reduced' : '');
  }
  if (eMagEl) {
    eMagEl.className = 'sp-val' + (eMag > baseMag ? ' boosted' : eMag < baseMag ? ' reduced' : '');
  }
  if (eDefEl) {
    eDefEl.className = 'sp-val' + (eDef > baseDef ? ' boosted' : eDef < baseDef ? ' reduced' : '');
  }

  // Enemy statuses (including Barrier and Solid badges)
  const sEl = document.getElementById('sp-e-statuses');
  if (sEl) {
    sEl.innerHTML = '';
    // Barrier badge
    if (tgt.barrier > 0) {
      const bb = document.createElement('div');
      bb.className = 'sbadge good';
      bb.textContent = `Barrier ${tgt.barrier}`;
      sEl.appendChild(bb);
    }
    // Solid badge
    if (tgt._solid) {
      const sb = document.createElement('div');
      sb.className = 'sbadge good';
      sb.textContent = 'Solid';
      sEl.appendChild(sb);
    }
    for (const [k, v] of Object.entries(tgt.statuses)) {
      const b = document.createElement('div');
      b.className = 'sbadge ' + (v.good ? 'good' : 'bad');
      b.textContent = v.label + (v.pulses < 900 ? ` (${v.pulses})` : '');
      sEl.appendChild(b);
    }
  }
}

function renderStatuses(id, statuses, entity) {
  const el = document.getElementById(id);
  el.innerHTML = '';
  // Barrier badge for player
  if (entity && entity.barrier > 0) {
    const bb = document.createElement('div');
    bb.className = 'sbadge good';
    bb.textContent = `Barrier ${entity.barrier}`;
    el.appendChild(bb);
  }
  for (const [k, v] of Object.entries(statuses)) {
    const b = document.createElement('div');
    b.className = 'sbadge ' + (v.good ? 'good' : 'bad');
    b.textContent = v.label + (v.pulses < 900 ? ` (${v.pulses})` : '');
    el.appendChild(b);
  }
}

function renderSkills() {
  const p = gs.player;
  const cls = CLASS_DEFS[playerProg.class] || CLASS_DEFS.vanguard;
  const resName = cls.resource;

  SKILL_ORDER.forEach(id => {
    const btn = document.getElementById('sk-' + id);
    if (!btn) return;
    btn.disabled = !gs.running;
    btn.classList.toggle('queued', gs.queued === id);
    btn.classList.toggle('toggled', p.toggleSkill === id);
    const sk = SKILLS[id];

    // Determine if skill is unusable
    let insuffCost = false;
    if (sk.costAllResource) {
      insuffCost = p.sp < 1;
    } else if (sk.hpCost) {
      insuffCost = p.hp <= sk.hpCost;
    } else if (sk.sp) {
      insuffCost = p.sp < sk.sp;
    }
    const onCooldown = sk.cooldown && p.skillCooldowns[id] > 0;
    btn.style.opacity = (insuffCost || onCooldown) && !sk.toggle ? '0.35' : '';

    const costEl = btn.querySelector('.s-cost');

    // Brace-specific sweep overlay
    if (id === 'brace') {
      if (p.bracePhase === 'active') {
        btn.classList.add('brace-active');
        btn.classList.remove('brace-cd');
        btn.style.setProperty('--sweep-pct', ((1 - p.braceTimer) * 100) + '%');
        if (costEl) { costEl.textContent = 'Active'; costEl.className = 's-cost brace-active'; }
      } else if (p.bracePhase === 'cooldown') {
        btn.classList.add('brace-cd');
        btn.classList.remove('brace-active');
        btn.style.setProperty('--sweep-pct', ((1 - p.braceTimer) * 100) + '%');
        if (costEl) { costEl.textContent = 'Cooldown'; costEl.className = 's-cost brace-cd'; }
      } else {
        btn.classList.remove('brace-active', 'brace-cd');
        btn.style.removeProperty('--sweep-pct');
        if (costEl) { costEl.textContent = `${sk.sp} ${resName}`; costEl.className = 's-cost'; }
      }
    }
    // Generic cooldown display
    else if (onCooldown) {
      btn.classList.add('brace-cd');
      if (costEl) { costEl.textContent = `CD ${p.skillCooldowns[id]}`; costEl.className = 's-cost brace-cd'; }
    } else if (sk.toggle && p.toggleSkill === id) {
      if (costEl) { costEl.textContent = 'Active'; costEl.className = 's-cost brace-active'; }
    } else {
      btn.classList.remove('brace-cd', 'brace-active');
      // Restore normal cost label
      if (costEl) {
        if (sk.costAllResource) {
          costEl.textContent = `ALL ${resName}`; costEl.className = 's-cost all-cost';
        } else if (!sk.sp || sk.sp === 0) {
          costEl.textContent = 'Free'; costEl.className = 's-cost free';
        } else {
          costEl.textContent = `${sk.sp} ${resName}`; costEl.className = 's-cost';
        }
      }
    }
  });

  const qd = document.getElementById('queued-display');
  if (gs.queued) {
    qd.classList.add('visible');
    setText('queued-name', SKILLS[gs.queued].icon + ' ' + SKILLS[gs.queued].name);
  } else {
    qd.classList.remove('visible');
  }

  // Player intent bubble — show stun, braced, charge, toggle, or queued/default
  const defaultId = getDefaultSkill();
  if (p.stunRemaining > 0) {
    setText('player-intent-icon',  '💫');
    setText('player-intent-label', `Stunned (${r1(p.stunRemaining)})`);
  } else if (p.toggleSkill) {
    const tsk = SKILLS[p.toggleSkill];
    setText('player-intent-icon',  tsk.icon);
    setText('player-intent-label', tsk.name);
  } else if (p.chargingSkill) {
    const chSkill = SKILLS[p.chargingSkill];
    setText('player-intent-icon',  chSkill.icon);
    if (p.chargeRemaining > 0) {
      setText('player-intent-label', chSkill.name + ' - Charging (' + p.chargeRemaining + ')');
    } else {
      setText('player-intent-label', chSkill.name);
    }
  } else {
    const qsk = gs.queued ? SKILLS[gs.queued] : SKILLS[defaultId];
    setText('player-intent-icon',  qsk.icon);
    setText('player-intent-label', qsk.name);
  }
}

function buildRoundPips() {
  const container = document.getElementById('round-pips');
  container.innerHTML = '';
  for (let i = 1; i <= MAX_ROUNDS; i++) {
    const pip = document.createElement('div');
    pip.className = 'round-pip';
    pip.id = `pip-${i}`;
    container.appendChild(pip);
  }
}

function updateRoundDisplay() {
  setText('round-num', gs.round);
  setText('round-max', MAX_ROUNDS);
  for (let i = 1; i <= MAX_ROUNDS; i++) {
    const pip = document.getElementById(`pip-${i}`);
    if (!pip) continue;
    pip.className = 'round-pip' + (i < gs.round ? ' done' : i === gs.round ? ' current' : '');
  }
}

function setBarH(id, pct) { document.getElementById(id).style.width  = clamp(pct, 0, 100) + '%'; }
function setBarV(id, pct) { document.getElementById(id).style.height = clamp(pct, 0, 100) + '%'; }
function setText(id, t)   { document.getElementById(id).textContent = t; }

function flash(panelId) {
  const el = document.getElementById(panelId);
  el.classList.remove('flash-dmg');
  void el.offsetWidth;
  el.classList.add('flash-dmg');
  setTimeout(() => el.classList.remove('flash-dmg'), 120);
}

function flashCell(rank, file) {
  const el = document.getElementById(`cell-${rank}-${file}`);
  if (!el) return;
  el.classList.remove('flash-dmg');
  void el.offsetWidth;
  el.classList.add('flash-dmg');
  setTimeout(() => el.classList.remove('flash-dmg'), 120);
}

function hitSprite(who) {
  const el = document.getElementById('sprite-' + who);
  el.classList.remove('hit');
  void el.offsetWidth;
  el.classList.add('hit');
  setTimeout(() => el.classList.remove('hit'), 380);
}

function hitSpriteAt(rank, file) {
  const el = document.getElementById(`csprite-${rank}-${file}`);
  if (!el) return;
  el.classList.remove('hit');
  void el.offsetWidth;
  el.classList.add('hit');
  setTimeout(() => el.classList.remove('hit'), 380);
}

function log(text, cls = '') {
  const el = document.getElementById('combat-log');
  const d  = document.createElement('div');
  d.className = 'log-entry ' + cls;
  d.textContent = text;
  el.appendChild(d);
  el.scrollTop = el.scrollHeight;
}

// ═══════════════════════════════════════
//  SKILLS UI
// ═══════════════════════════════════════
function buildSkillGrid() {
  const grid = document.getElementById('skills-grid');
  grid.innerHTML = '';
  const cls = CLASS_DEFS[playerProg.class] || CLASS_DEFS.vanguard;
  const resName = cls.resource;

  SKILL_ORDER.forEach(id => {
    const sk = SKILLS[id];
    const btn = document.createElement('button');
    btn.className = 'skill-btn';
    btn.id = 'sk-' + id;
    btn.disabled = true;
    btn.title = sk.desc;
    let costLabel, costClass;
    if (sk.costAllResource) {
      costLabel = `ALL ${resName}`; costClass = 'all-cost';
    } else if (sk.hpCost) {
      costLabel = `${sk.hpCost} HP`; costClass = 'hp-cost';
    } else if (sk.degen) {
      const statName = sk.degen.stat.toUpperCase();
      costLabel = `Degen ${sk.degen.amount} ${statName}`; costClass = 'degen-cost';
    } else if (sk.spRegen) {
      costLabel = `Regen ${sk.spRegen}% Max ${resName}`; costClass = 'regen-cost';
    } else if (!sk.sp || sk.sp === 0) {
      costLabel = 'Free'; costClass = 'free';
    } else {
      costLabel = `${sk.sp} ${resName}`; costClass = '';
    }
    btn.innerHTML = `
      <span class="s-icon">${sk.icon}</span>
      <span class="s-name">${sk.name}</span>
      <span class="s-cost ${costClass}">${costLabel}</span>
    `;
    btn.addEventListener('click', () => {
      if (!gs.running) return;
      const p = gs.player;
      const skl = SKILLS[id];
      const pName = cls.name;

      // Toggle skills (Focus)
      if (skl.toggle) {
        if (p.toggleSkill === id) {
          // Deactivate toggle
          p.toggleSkill = null;
          p.stasisPulses = 0;
          clearStatus(p, 'timeLock');
          log(`${pName} deactivates ${skl.name}.`, 'pl');
        } else {
          // Activate toggle
          p.toggleSkill = id;
          if (skl.stasis) {
            p.stasisPulses = 999; p.stasisTotal = 999;
            p.stasisTimer = 0; p.stasisSkill = id;
          }
          if (skl.selfTimeLock) {
            setStatus(p, 'timeLock', { pulses: 999, label: 'Time-Lock', good: true });
          }
          log(`${pName} activates ${skl.name}.`, 'pl');
        }
        renderSkills();
        return;
      }

      // Instant skills: trigger immediately without interrupting ATB
      if (skl.instant) {
        // Cooldown check
        if (skl.cooldown && p.skillCooldowns[id] > 0) {
          log(`${skl.name} on cooldown (${p.skillCooldowns[id]} pulses).`, 'sys');
          return;
        }
        // Brace-specific check
        if (id === 'brace') {
          if (p.bracePhase) { log('Brace is ' + (p.bracePhase === 'active' ? 'active.' : 'on cooldown.'), 'sys'); return; }
          if (p.sp < skl.sp) { log(`Not enough ${resName}.`, 'sys'); return; }
          p.sp -= skl.sp;
          p.bracePhase = 'active';
          p.braceTimer = 0;
          setStatus(p, 'braced', { pulses: 999, label: 'Braced', good: true });
          log(`${pName} uses ${skl.name} — +5 DEF, −50% ATT for ${skl.duration} Pulse.`, 'pl');
          renderSkills();
          return;
        }

        // Generic instant — resource cost check
        if (skl.sp && p.sp < skl.sp) { log(`Not enough ${resName}.`, 'sys'); return; }
        if (skl.sp) p.sp -= skl.sp;

        // selfBarrier (Arcane Ward)
        if (skl.selfBarrier) {
          applyBarrier(p, skl.selfBarrier);
          log(`${pName} uses ${skl.name} — gains Barrier ${p.barrier}!`, 'pl');
        }

        // Debuff all enemies (Temporal Warp)
        if (skl.debuff && skl.scope === 'all') {
          for (let r = 0; r < GRID_RANKS; r++) {
            for (let f = 0; f < GRID_FILES; f++) {
              const e = gs.enemies[r][f];
              if (e) setStatus(e, skl.debuff.key, { ...skl.debuff.data });
            }
          }
          log(`${pName} uses ${skl.name} — all enemies slowed!`, 'pl');
        }

        // Set cooldown
        if (skl.cooldown) {
          p.skillCooldowns[id] = skl.cooldown;
        }

        renderSkills();
        return;
      }

      // Charge skills begin charging immediately
      if (skl.charge) {
        if (p.chargingSkill) return;
        if (skl.hpCost) {
          if (p.hp <= skl.hpCost) { log('Not enough HP.', 'sys'); return; }
          p.hp -= skl.hpCost;
        } else if (skl.sp && p.sp < skl.sp) {
          log(`Not enough ${resName}.`, 'sys'); return;
        } else {
          p.sp -= skl.sp || 0;
        }
        beginCharge(p, id);
        renderSkills();
        return;
      }

      // Regular skills: queue for next pulse
      gs.queued = id;
      renderSkills();
    });
    grid.appendChild(btn);
  });
}

// ═══════════════════════════════════════
//  OVERLAY
// ═══════════════════════════════════════
function showOverlay(title, sub, btnText) {
  setText('ov-title', title);
  document.getElementById('ov-sub').textContent = sub;
  setText('ov-btn', btnText);
  document.getElementById('overlay').classList.remove('hidden');
}

// ═══════════════════════════════════════
//  START / RESTART
// ═══════════════════════════════════════
// ── View management ──
function hideAllViews() {
  document.getElementById('dungeon-map').classList.add('hidden');
  document.getElementById('custom-battle').classList.add('hidden');
  document.getElementById('arena').classList.add('hidden');
  document.getElementById('overlay').classList.add('hidden');
  const scOv = document.getElementById('subclass-overlay');
  if (scOv) scOv.classList.add('hidden');
}

function renderMapInfo() {
  const nextXP = xpRequired(playerProg.level + 1);
  const prevXP = playerProg.level <= 1 ? 0 : xpRequired(playerProg.level);
  const gained = playerProg.xp - prevXP;
  const needed = nextXP - prevXP;
  const pct = needed > 0 ? Math.min(100, (gained / needed) * 100) : 100;
  setText('map-level', `Level ${playerProg.level}`);
  document.getElementById('map-xp-fill').style.width = pct + '%';
  setText('map-xp-val', `${playerProg.xp} / ${nextXP} XP`);

  // PP display
  const ppEl = document.getElementById('map-pp');
  if (ppEl) ppEl.textContent = `${playerProg.pp} PP`;

  // Subclass display
  const scEl = document.getElementById('map-subclass');
  if (scEl) {
    if (playerProg.subclass) {
      scEl.textContent = SUBCLASSES[playerProg.subclass].name;
    } else {
      scEl.textContent = '';
    }
  }

  // Build perk grid
  buildPerkGrid();
}

function buildPerkGrid() {
  const grid = document.getElementById('perk-grid');
  if (!grid) return;
  grid.innerHTML = '';
  for (const [key, aug] of Object.entries(AUGMENTS)) {
    const owned = !!playerProg.augments[key];
    const btn = document.createElement('button');
    btn.className = 'perk-btn' + (owned ? ' owned' : '');
    btn.disabled = owned || playerProg.pp < aug.cost;
    btn.title = aug.desc;
    btn.innerHTML = `<span class="perk-name">${aug.name}</span><span class="perk-cost">${owned ? '✓' : aug.cost + ' PP'}</span>`;
    btn.addEventListener('click', () => {
      if (playerProg.pp < aug.cost || playerProg.augments[key]) return;
      playerProg.pp -= aug.cost;
      playerProg.augments[key] = true;
      aug.apply();
      renderMapInfo();
    });
    grid.appendChild(btn);
  }
}

function showDungeonMap() {
  if (animId) cancelAnimationFrame(animId);
  hideAllViews();

  // Subclass selection at level 20
  if (playerProg.subclassPending && !playerProg.subclass) {
    showSubclassSelection();
    return;
  }

  document.getElementById('dungeon-map').classList.remove('hidden');
  renderMapInfo();
}

function showSubclassSelection() {
  const ov = document.getElementById('subclass-overlay');
  if (!ov) return showDungeonMapDirect(); // fallback if no overlay in HTML
  ov.classList.remove('hidden');
  const grid = document.getElementById('subclass-grid');
  grid.innerHTML = '';
  for (const [key, sc] of Object.entries(SUBCLASSES)) {
    const btn = document.createElement('button');
    btn.className = 'subclass-btn';
    btn.innerHTML = `<span class="sc-name">${sc.name}</span><span class="sc-desc">${sc.desc}</span>`;
    btn.addEventListener('click', () => {
      playerProg.subclass = key;
      playerProg.subclassPending = false;
      ov.classList.add('hidden');
      showDungeonMapDirect();
    });
    grid.appendChild(btn);
  }
}

function showDungeonMapDirect() {
  hideAllViews();
  document.getElementById('dungeon-map').classList.remove('hidden');
  renderMapInfo();
}

function showCustomBattle() {
  hideAllViews();
  document.getElementById('custom-battle').classList.remove('hidden');
  buildSetupGrid();
  buildPlayerStatOverrides();
  buildEnemyStatOverrides();
}

function enterRoom() {
  hideAllViews();
  document.getElementById('arena').classList.remove('hidden');
  startFight();
}

// ═══════════════════════════════════════
//  CUSTOM BATTLE SETUP
// ═══════════════════════════════════════
// GDD notation: R#C# — Row (horizontal) × Column (depth)
//   Code "rank" → GDD Column (C): 0=C1 (Front), 1=C2 (Mid), 2=C3 (Back)
//   Code "file" → GDD Row (R):    0=R1 (Top),   1=R2 (Centre), 2=R3 (Bottom)

function buildSetupGrid() {
  const grid = document.getElementById('setup-grid');
  grid.innerHTML = '';
  // CSS grid is row-major: iterate file (row) outer, rank (column) inner
  for (let file = 0; file < GRID_FILES; file++) {
    for (let rank = 0; rank < GRID_RANKS; rank++) {
      const cell = document.createElement('div');
      cell.className = 'setup-cell';

      const label = document.createElement('div');
      label.className = 'setup-cell-label';
      label.textContent = `R${file + 1}C${rank + 1}`;

      const sel = document.createElement('select');
      sel.id = `setup-${rank}-${file}`;
      // Empty option
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.textContent = '— Empty —';
      sel.appendChild(emptyOpt);
      // Enemy type options
      for (const [key, type] of Object.entries(ENEMY_TYPES)) {
        const opt = document.createElement('option');
        opt.value = key;
        opt.textContent = type.name;
        sel.appendChild(opt);
      }

      sel.addEventListener('change', () => {
        if (!document.getElementById('enemy-stat-overrides').classList.contains('hidden'))
          buildEnemyStatOverrides();
      });

      cell.appendChild(label);
      cell.appendChild(sel);
      grid.appendChild(cell);
    }
  }
}

// ── Stat Override UI ──
const STAT_KEYS = ['maxHP', 'maxSP', 'atk', 'mag', 'def', 'mdef', 'spd'];
const STAT_LABELS = { maxHP: 'HP', maxSP: 'SP/MP', atk: 'ATK', mag: 'MAG', def: 'DEF', mdef: 'MDEF', spd: 'SPD' };

function buildPlayerStatOverrides() {
  const container = document.getElementById('player-stat-overrides');
  container.innerHTML = '';
  const classKey = document.getElementById('cb-class')?.value || 'vanguard';
  const cls = CLASS_DEFS[classKey];
  const pLvl = Math.max(1, parseInt(document.getElementById('cb-player-level')?.value, 10) || 1);
  for (const key of STAT_KEYS) {
    const baseVal = Math.round((cls.base[key] + cls.growth[key] * (pLvl - 1)) * 10) / 10;
    const field = document.createElement('div');
    field.className = 'stat-override-field';
    field.innerHTML =
      `<label>${STAT_LABELS[key]}</label>` +
      `<input type="number" id="cb-p-${key}" placeholder="${baseVal}" min="0" step="any">`;
    container.appendChild(field);
  }
}

function buildEnemyStatOverrides() {
  const container = document.getElementById('enemy-stat-overrides');
  container.innerHTML = '';
  // Collect unique enemy types placed on the grid
  const placed = new Set();
  for (let r = 0; r < GRID_RANKS; r++) {
    for (let f = 0; f < GRID_FILES; f++) {
      const sel = document.getElementById(`setup-${r}-${f}`);
      if (sel && sel.value) placed.add(sel.value);
    }
  }
  if (placed.size === 0) {
    container.innerHTML = '<div style="color:#504060;font-size:0.65rem;">Place enemies first</div>';
    return;
  }
  const eLvl = Math.max(1, parseInt(document.getElementById('cb-enemy-level')?.value, 10) || 1);
  for (const typeKey of placed) {
    const type = ENEMY_TYPES[typeKey];
    if (!type) continue;
    const group = document.createElement('div');
    group.className = 'stat-override-group';
    const title = document.createElement('div');
    title.className = 'stat-override-group-title';
    title.textContent = type.name;
    group.appendChild(title);
    const row = document.createElement('div');
    row.className = 'stat-overrides';
    row.style.padding = '0';
    for (const key of STAT_KEYS) {
      if (type.base[key] === undefined) continue;
      const baseVal = Math.round(type.base[key] * eLvl * 10) / 10;
      const field = document.createElement('div');
      field.className = 'stat-override-field';
      field.innerHTML =
        `<label>${STAT_LABELS[key]}</label>` +
        `<input type="number" id="cb-e-${typeKey}-${key}" placeholder="${baseVal}" min="0" step="any">`;
      row.appendChild(field);
    }
    group.appendChild(row);

    // Moves section
    if (type.moves && Object.keys(type.moves).length > 0) {
      const movesTitle = document.createElement('div');
      movesTitle.style.cssText = 'font-size:0.55rem;letter-spacing:1px;text-transform:uppercase;color:#706060;margin-top:8px;margin-bottom:4px;';
      movesTitle.textContent = 'Moves';
      group.appendChild(movesTitle);

      for (const [moveId, move] of Object.entries(type.moves)) {
        const moveRow = document.createElement('div');
        moveRow.className = 'stat-overrides';
        moveRow.style.padding = '0';
        moveRow.style.marginBottom = '4px';

        // Move name label
        const nameLabel = document.createElement('div');
        nameLabel.style.cssText = 'font-size:0.6rem;color:#a090c0;min-width:70px;display:flex;align-items:center;';
        nameLabel.textContent = move.name;
        moveRow.appendChild(nameLabel);

        // Editable numeric move properties
        const MOVE_PROPS = [
          ['atkMult', 'ATK×'],
          ['hitCount', 'HITS'],
          ['hitMult', 'HIT×'],
          ['charge', 'CHRG'],
          ['applyBarrier', 'BARR'],
        ];
        // Debuff value
        const hasDebuff = move.debuff && move.debuff.data;
        // StatMod value
        const hasStatMod = move.statMod && move.statMod.data;

        for (const [prop, label] of MOVE_PROPS) {
          if (move[prop] === undefined) continue;
          const field = document.createElement('div');
          field.className = 'stat-override-field';
          field.innerHTML =
            `<label>${label}</label>` +
            `<input type="number" id="cb-em-${typeKey}-${moveId}-${prop}" placeholder="${move[prop]}" min="0" step="any">`;
          moveRow.appendChild(field);
        }

        if (hasDebuff) {
          const field = document.createElement('div');
          field.className = 'stat-override-field';
          field.innerHTML =
            `<label>D.VAL</label>` +
            `<input type="number" id="cb-em-${typeKey}-${moveId}-debuffVal" placeholder="${move.debuff.data.value}" min="0" step="any">`;
          moveRow.appendChild(field);
          const field2 = document.createElement('div');
          field2.className = 'stat-override-field';
          field2.innerHTML =
            `<label>D.DUR</label>` +
            `<input type="number" id="cb-em-${typeKey}-${moveId}-debuffDur" placeholder="${move.debuff.data.pulses}" min="0" step="1">`;
          moveRow.appendChild(field2);
        }

        if (hasStatMod) {
          const field = document.createElement('div');
          field.className = 'stat-override-field';
          field.innerHTML =
            `<label>B.VAL</label>` +
            `<input type="number" id="cb-em-${typeKey}-${moveId}-statVal" placeholder="${move.statMod.data.value}" min="0" step="any">`;
          moveRow.appendChild(field);
        }

        group.appendChild(moveRow);
      }
    }

    container.appendChild(group);
  }
}

function getEnemyMoveOverrides(typeKey) {
  const type = ENEMY_TYPES[typeKey];
  if (!type || !type.moves) return {};
  const overrides = {};
  for (const [moveId, move] of Object.entries(type.moves)) {
    const mo = {};
    for (const prop of ['atkMult', 'hitCount', 'hitMult', 'charge', 'applyBarrier']) {
      const el = document.getElementById(`cb-em-${typeKey}-${moveId}-${prop}`);
      if (el && el.value !== '') mo[prop] = parseFloat(el.value);
    }
    const debuffValEl = document.getElementById(`cb-em-${typeKey}-${moveId}-debuffVal`);
    const debuffDurEl = document.getElementById(`cb-em-${typeKey}-${moveId}-debuffDur`);
    if (debuffValEl && debuffValEl.value !== '') {
      mo.debuffVal = parseFloat(debuffValEl.value);
    }
    if (debuffDurEl && debuffDurEl.value !== '') {
      mo.debuffDur = parseInt(debuffDurEl.value, 10);
    }
    const statValEl = document.getElementById(`cb-em-${typeKey}-${moveId}-statVal`);
    if (statValEl && statValEl.value !== '') {
      mo.statVal = parseFloat(statValEl.value);
    }
    if (Object.keys(mo).length > 0) overrides[moveId] = mo;
  }
  return overrides;
}

function getPlayerStatOverrides() {
  const overrides = {};
  for (const key of STAT_KEYS) {
    const el = document.getElementById(`cb-p-${key}`);
    if (el && el.value !== '') overrides[key] = parseFloat(el.value);
  }
  return overrides;
}

function getEnemyStatOverrides(typeKey) {
  const overrides = {};
  for (const key of STAT_KEYS) {
    const el = document.getElementById(`cb-e-${typeKey}-${key}`);
    if (el && el.value !== '') overrides[key] = parseFloat(el.value);
  }
  return overrides;
}

function startCustomFight() {
  // Apply selected class
  const classKey = document.getElementById('cb-class')?.value || 'vanguard';
  applyClass(classKey);

  // Apply player level scaling
  const pLvl = Math.max(1, parseInt(document.getElementById('cb-player-level').value, 10) || 1);
  applyPlayerLevel(pLvl);

  // Apply player stat overrides (directly to computed stats)
  const pOverrides = getPlayerStatOverrides();
  for (const [k, v] of Object.entries(pOverrides)) {
    P[k] = v;
  }

  // Enemy level
  const eLvl = Math.max(1, parseInt(document.getElementById('cb-enemy-level').value, 10) || 1);

  // Build custom enemy grid from setup dropdowns
  const customGrid = Array.from({ length: GRID_RANKS }, () => Array(GRID_FILES).fill(null));
  let hasEnemy = false;
  for (let rank = 0; rank < GRID_RANKS; rank++) {
    for (let file = 0; file < GRID_FILES; file++) {
      const sel = document.getElementById(`setup-${rank}-${file}`);
      if (sel && sel.value) {
        const enemy = makeEnemy(sel.value, eLvl);
        // Apply enemy stat overrides
        const eOverrides = getEnemyStatOverrides(sel.value);
        for (const [k, v] of Object.entries(eOverrides)) {
          enemy.stats[k] = v;
          if (k === 'maxHP') enemy.hp = v;
        }
        // Apply move overrides — clone moves so originals aren't mutated
        const mOverrides = getEnemyMoveOverrides(sel.value);
        if (Object.keys(mOverrides).length > 0) {
          const etype = ENEMY_TYPES[sel.value];
          enemy._moves = {};
          for (const [mid, mv] of Object.entries(etype.moves)) {
            enemy._moves[mid] = { ...mv };
            if (mOverrides[mid]) {
              const mo = mOverrides[mid];
              for (const prop of ['atkMult', 'hitCount', 'hitMult', 'charge', 'applyBarrier']) {
                if (mo[prop] !== undefined) enemy._moves[mid][prop] = mo[prop];
              }
              if (mo.debuffVal !== undefined && enemy._moves[mid].debuff) {
                enemy._moves[mid].debuff = { ...enemy._moves[mid].debuff, data: { ...enemy._moves[mid].debuff.data, value: mo.debuffVal } };
              }
              if (mo.debuffDur !== undefined && enemy._moves[mid].debuff) {
                enemy._moves[mid].debuff = { ...enemy._moves[mid].debuff, data: { ...enemy._moves[mid].debuff.data, pulses: mo.debuffDur } };
              }
              if (mo.statVal !== undefined && enemy._moves[mid].statMod) {
                enemy._moves[mid].statMod = { ...enemy._moves[mid].statMod, data: { ...enemy._moves[mid].statMod.data, value: mo.statVal } };
              }
            }
          }
        }
        enemy.rank = rank;
        enemy.file = file;
        // Let AI pick the real first move now that rank/file are known
        const etype = ENEMY_TYPES[sel.value];
        if (etype && etype.pickMove) {
          const aiMove = etype.pickMove(enemy);
          if (aiMove) enemy.nextMove = aiMove;
        }
        customGrid[rank][file] = enemy;
        hasEnemy = true;
      }
    }
  }
  if (!hasEnemy) {
    const enemy = makeEnemy('rat', eLvl);
    enemy.rank = 1; enemy.file = 1;
    customGrid[1][1] = enemy;
  }

  // Enter combat with custom grid
  hideAllViews();
  document.getElementById('arena').classList.remove('hidden');

  if (animId) cancelAnimationFrame(animId);
  paused = false;
  const pb = document.getElementById('pause-btn');
  pb.textContent = '⏸';
  pb.classList.remove('active');
  initState();
  gs.enemies = customGrid; // override with custom grid
  // Auto-select first enemy as target
  autoSelectTarget();
  buildGrid();
  buildSkillGrid();
  gs.running = true;

  document.getElementById('retreat-toggle').classList.remove('active');
  document.getElementById('combat-log').innerHTML = '';
  log('— Custom battle begins! —', 'sys');

  render();
  lastTs = performance.now();
  animId = requestAnimationFrame(loop);
}

function startFight() {
  if (animId) cancelAnimationFrame(animId);
  paused = false;
  const pb = document.getElementById('pause-btn');
  pb.textContent = '⏸';
  pb.classList.remove('active');
  document.getElementById('overlay').classList.add('hidden');

  // Apply class and player level stats
  applyClass(playerProg.class || 'vanguard');
  applyPlayerLevel(playerProg.level);

  initState();
  autoSelectTarget();
  buildGrid();
  buildSkillGrid();
  gs.running = true;

  // Reset retreat toggle
  document.getElementById('retreat-toggle').classList.remove('active');

  const cls = CLASS_DEFS[playerProg.class] || CLASS_DEFS.vanguard;
  document.getElementById('combat-log').innerHTML = '';
  log(`— Level ${playerProg.level} ${cls.name} enters battle! —`, 'sys');
  const defSkill = SKILLS[getDefaultSkill()];
  log(`${defSkill.name} is your default. Queue skills or use instants for defense.`, 'sys');

  render();
  lastTs = performance.now();
  animId = requestAnimationFrame(loop);
}

function togglePause() {
  if (!gs.running) return;
  paused = !paused;
  const btn = document.getElementById('pause-btn');
  btn.textContent = paused ? '▶' : '⏸';
  btn.classList.toggle('active', paused);
  if (!paused) {
    lastTs = performance.now();
    animId = requestAnimationFrame(loop);
  } else {
    cancelAnimationFrame(animId);
  }
}

function setSpeed(n) {
  speedMult = n;
  document.querySelectorAll('.speed-btn[data-speed]').forEach(b => {
    b.classList.toggle('active', parseFloat(b.dataset.speed) === n);
  });
}

// ═══════════════════════════════════════
//  DEV PANEL
// ═══════════════════════════════════════
const DEV_MAP = [
  ['d-p-maxHP', P, 'maxHP'], ['d-p-maxSP', P, 'maxSP'], ['d-p-atk', P, 'atk'],
  ['d-p-def',   P, 'def'],   ['d-p-spd',   P, 'spd'],
  ['d-e-maxHP', E, 'maxHP'], ['d-e-atk', E, 'atk'],
  ['d-e-def',   E, 'def'],   ['d-e-spd', E, 'spd'],
];

function syncDevInputs() {
  DEV_MAP.forEach(([id, obj, key]) => {
    document.getElementById(id).value = obj[key];
  });
}

function bindDevInputs() {
  DEV_MAP.forEach(([id, obj, key]) => {
    document.getElementById(id).addEventListener('input', e => {
      const v = parseInt(e.target.value, 10);
      if (!isNaN(v) && v >= 1) obj[key] = v;
    });
  });
}

function toggleDev() {
  const panel = document.getElementById('dev-panel');
  const btn   = document.getElementById('dev-toggle');
  const open  = panel.classList.toggle('open');
  btn.classList.toggle('active', open);
  if (open) syncDevInputs();
}

function resetDevStats() {
  Object.assign(P, P_DEF);
  Object.assign(E, E_DEF);
  syncDevInputs();
}

// ═══════════════════════════════════════
//  INIT
// ═══════════════════════════════════════
buildSkillGrid();
bindDevInputs();
initState();
buildGrid();
render();
renderMapInfo();

// Overlay button → return to dungeon map
document.getElementById('ov-btn').addEventListener('click', showDungeonMap);

// Room node → enter combat
document.getElementById('room-1').addEventListener('click', enterRoom);

// Retreat toggle
document.getElementById('retreat-toggle').addEventListener('click', () => {
  if (!gs.running) return;
  gs.retreatArmed = !gs.retreatArmed;
  document.getElementById('retreat-toggle').classList.toggle('active', gs.retreatArmed);
});

// Exit fight — immediately return to dungeon map
document.getElementById('exit-fight-btn').addEventListener('click', () => {
  gs.running = false;
  if (animId) cancelAnimationFrame(animId);
  animId = null;
  showDungeonMap();
});

// Custom battle
document.getElementById('custom-battle-btn').addEventListener('click', showCustomBattle);
document.getElementById('setup-back').addEventListener('click', showDungeonMap);
document.getElementById('setup-start').addEventListener('click', startCustomFight);

// Toggle stat override panels
document.getElementById('toggle-player-stats').addEventListener('click', function() {
  const panel = document.getElementById('player-stat-overrides');
  const open = panel.classList.toggle('hidden');
  this.textContent = open ? 'Player Stats ▸' : 'Player Stats ▾';
  if (!open) buildPlayerStatOverrides();
});
document.getElementById('toggle-enemy-stats').addEventListener('click', function() {
  const panel = document.getElementById('enemy-stat-overrides');
  const open = panel.classList.toggle('hidden');
  this.textContent = open ? 'Enemy Stats ▸' : 'Enemy Stats ▾';
  if (!open) buildEnemyStatOverrides();
});

// Refresh placeholders when class/level/enemy selection changes
document.getElementById('cb-class').addEventListener('change', buildPlayerStatOverrides);
document.getElementById('cb-player-level').addEventListener('input', buildPlayerStatOverrides);
document.getElementById('cb-enemy-level').addEventListener('input', () => {
  if (!document.getElementById('enemy-stat-overrides').classList.contains('hidden'))
    buildEnemyStatOverrides();
});
