import { Vector3 } from '@dcl/sdk/math'

/** Every number worth tuning lives here. */
export const TUNE = {
  // sword
  pickRadius: 1.7, // metres from the stuck sword (horizontal) that pulls it (the stone it is in is ~2 m across)
  arcDeg: 100, // half-angle in front of the avatar that a swing covers (was 75: too narrow to feel fair)
  deathBeat: 1.2, // last heart gone: everything holds this long before GAME OVER comes up
  hitDelay: 0.2, // seconds from press to impact (the emote is 0.67 s long)
  cooldown: 0.55,
  damage: 10,
  legDamage: 2, // its legs are stone: a hit there only chips it. The real damage is the axe arm and the standing foot (x fistBonus) and the head
  fistBonus: 3, // damage multiplier for hitting the arm while its axe is stuck in the ground
  bodyReach: 5.5, // player centre -> boss centre, horizontal (you are hitting its legs)
  fistReach: 3.8,
  // player
  hearts: 6,
  invuln: 1.8, // seconds of safety after being hit
  knockback: 3,
  // pull cut-in (seconds)
  barsIn: 0.25,
  frameTime: [0.45, 0.3, 0.3, 0.25, 0.3, 0.3, 0.45], // grip, cracks, stones fly, light, burst, it comes up, free
  specialFrameTime: [0.25, 0.2, 0.2, 0.2, 0.15, 0.15, 0.15, 0.15, 0.2], // glow, rays, blaze, huge, tilts, swing x3, white
  barsOut: 0.25,
  // entrance
  walkTriggerZ: 33, // the boss falls once you walk this far north
  dropHeight: 34,
  gravity: 40,
  // boss
  bossHp: 960, // three bars of 320 (540 was cleared in 52 s; 240 with soft legs in under a minute)
  barHp: 320,
  idleMin: 0.7,
  idleMax: 1.3,
  walkSpeed: 2.4,
  closeRange: 6.5, // nearer than this: stomp or sweep
  farRange: 9.5, // further than this: it walks to you
  stageSpeed: [1, 0.9, 0.8], // wind-up and rest times are multiplied by this per bar lost
  comboChance: [0.15, 0.3, 0.45], // last bar: chance it goes straight into another attack
  stagger: { time: 2.2, depth: 1.6 }, // a bar breaks: it drops to one knee
  stomp: { tele: 1.0, strike: 0.12, recover: 1.6, crushR: 2.6, waveSpeed: 12, waveMax: 14, waveBand: 0.5, // waveMax: it dies out here, so you can also outrun it (hard to time a jump on a phone)
    clearHeight: 0.2 }, // recover: the other foot is the weak spot this long. clearHeight: metres up that counts as jumping it
  sweep: { tele: 0.9, strike: 0.5, recover: 1.6, radius: 6.2 }, // the axe rests on the ground after: hit the arm
  // hold: the last part of the wind-up, the axe held at the very top, trembling, before it drops (was 1.1 s with no hold: it looked light)
  slam: { tele: 1.4, hold: 0.45, strike: 0.2, recover: 2.0, radius: 2.3 },
  // special move
  gaugeMax: 100,
  gaugeHit: 10, // per sword hit on the axe arm or head
  gaugeLeg: 2, // per chip off a leg
  gaugeJump: 30, // per shockwave jumped
  special: { charge: 1.65, // = the special cut-in's frames added up
    swing: 0.25, after: 0.4, damage: 30, kneelTime: 5, depth: 3, headMult: 4, headReach: 5, length: 9 }
}

export const SWORD_AT = Vector3.create(32, 0, 19) // inside the cliffs (src/cave.ts); you spawn at z 14
export const ARENA = Vector3.create(32, 0, 46)
export const RETRY_AT = Vector3.create(32, 0.2, 31)

export type Flow = 'stuck' | 'cutin' | 'walk' | 'falling' | 'fight' | 'dead' | 'won'
export type SwordState = 'none' | 'picking' | 'ready' | 'swinging' | 'cooling'

export const s = {
  flow: 'stuck' as Flow,
  flowT: 0,
  sword: 'none' as SwordState,
  timer: 0,
  hitPending: false,
  hp: TUNE.bossHp,
  hearts: TUNE.hearts,
  invuln: 0,
  hurtFlash: 0,
  paused: false,
  // cut-in, read by the UI
  cutinFrame: -1,
  cutinSet: 'pull', // which frames the cut-in shows: 'pull' or 'special'
  bars: 0,
  quake: 0, // 0..1, how hard the props shake
  gauge: 0, // special move, 0..TUNE.gaugeMax
  banner: '', // big line in the middle of the screen
  bannerT: 0,
  introT: 0, // seconds since landing that the boss's name is shown big
  charge: 0, // 0..1 while the special move charges (gold glow on screen)
  fightT: 0, // seconds since the boss landed, for the victory screen
  taken: 0, // hits you took this fight
  weak: 0, // sword hits on a weak spot (arm, foot, head) this fight
  specials: 0, // special moves that landed this fight
  points: 0, // leaderboard points of this win (src/leaderboard.ts, higher is better)
  rank: -1, // where the leaderboard put this win: -1 waiting/offline, 0 below the top 10
  best: 0, // your best score on the board
  prev: -1, // your best before this win (-1 = this is your first)
  message: '',
  canRetry: false,
  // debug line on the HUD
  hits: 0,
  misses: 0,
  last: ''
}
