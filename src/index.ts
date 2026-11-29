import {
  AvatarAnchorPointType,
  AvatarAttach,
  AvatarMask,
  Billboard,
  BillboardMode,
  ColliderLayer,
  Entity,
  GltfContainer,
  InputAction,
  InputModifier,
  MainCamera,
  MeshCollider,
  PointerEventType,
  SkyboxTime,
  TextShape,
  Transform,
  VirtualCamera,
  engine,
  inputSystem
} from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { movePlayerTo, triggerEmote, triggerSceneEmote } from '~system/RestrictedActions'
import { b, bossCentre, buildBoss, damageBoss, duckMusic, freezeBoss, hitTargets, resetBoss, specialAllowed, startFall, updateBoss } from './boss'
import { initPlayer, playerPos, updatePlayer } from './player'
import { ARENA, RETRY_AT, SWORD_AT, TUNE, s } from './state'
import { CLIFFS, RIMS } from './cave'
import { setupUi } from './ui'
import { buildPillars, hitPillar, resetPillars, updatePillars } from './pillars'
import { buildTablet, initServer, isServer, listenRanked, points, sendScore, updateTablet } from './leaderboard'
import { box, burst, fire, flatDist, glow, hide, initFx, modelProp, sound, updateFx } from './util'

/**
 * Sword feel test, part 3 (4x4 parcels).
 * South end: a sword stuck in the ground. Walk up to it and it pulls out (flipbook cut-in).
 * Walk north down the pillar road into the arena: a 7.5 m giant drops in and fights you.
 * You have 5 hearts. Its attacks: stomp (jump the shockwave), sweep (get out or jump),
 * slam (dodge the axe, then hit the arm while the axe is stuck in the ground).
 * Special move: hits and jumped shockwaves fill a gauge; full + F = the sword grows to the
 * giant's size and comes down on it; it falls to its knees and its head is in reach.
 * Numbers to tune are in state.ts (TUNE).
 */
const MODELS = {
  sword: 'assets/models/sword.glb',
  emote: 'assets/models/sword_attack_emote.glb'
}
/** The auth-server SDK's js-runtime types point at a second, newer copy of @dcl/ecs, so the same
 * enum counts as two types. The value is the same number; cast it to what the runtime API expects. */
const UPPER_BODY = AvatarMask.AM_UPPER_BODY as unknown as NonNullable<Parameters<typeof triggerSceneEmote>[0]['mask']>
const BASE_TOP = 0.6 // the top of the stone the sword is stuck in
const SWORD_STUCK_Y = BASE_TOP + 0.67 // the blade is ~1.15 m long; this buries about a third of it in the stone

let sword: Entity
let swordHolder: Entity // rides on the right hand; the sword hangs off it a little smaller so the tip clears the ground
const SWORD_HELD_SCALE = 0.72
let chargeSfx: Entity
let specialSfx: Entity // the special move landing: slash, huge hit, ringing
let sparkT = 0
let cheered = false
let lastTaken = 0 // hits taken, last frame: a new one gets a red number over you
let scoreSent = false // this win's score went to the leaderboard
let deathHeld = false // the giant and the music were stopped for the beat before GAME OVER
let legHits = 0 // hits on its legs so far; the fourth one gets a tip
let wasFull = false // the special gauge, last frame: shout once when it fills
let specialTapped = false // the on-screen SPECIAL button (phones have no F key); used up the same frame
/** the victory camera: circles you once while you hold the pose */
let orbitCam: Entity
let orbiting = false
let posedAgain = false
const ORBIT = { time: 6, radius: 4.2, height: 1.4 }
let pickRing: Entity
let goRing: Entity // after the pull: a gold circle in front of where the giant lands, until it lands
/** where you start: right in front of the sword, looking at it */
const START = { at: Vector3.create(SWORD_AT.x, 0.2, SWORD_AT.z - 4), look: Vector3.create(SWORD_AT.x, 1, SWORD_AT.z) }
let sceneT = 0
let nextPlace = 0.5
let scar: Entity
let swingSfx: Entity
let pullSfx: Entity
const hitSfx: Entity[] = []
let nextHit = 0
const numbers: { e: Entity; t: number }[] = []
// the special move
let bladePivot: Entity
let blade: Entity
const sp = { phase: 'none' as 'none' | 'charge' | 'swing' | 'after', t: 0, yaw: 0 }
let nextNumber = 0

// ------------------------------------------------------------------ build
function build() {
  const floor = box(undefined, Vector3.create(32, -0.05, 32), Vector3.create(64, 0.1, 64), Color4.create(0.25, 0.27, 0.25, 1))
  MeshCollider.setBox(floor)
  // the arena floor, a little darker
  box(undefined, Vector3.create(ARENA.x, 0.01, ARENA.z), Vector3.create(36, 0.005, 36), Color4.create(0.2, 0.19, 0.18, 1), 'cylinder')
  // the road
  box(undefined, Vector3.create(32, 0.008, 25), Vector3.create(6, 0.005, 18), Color4.create(0.3, 0.29, 0.27, 1))

  // the pit: cliffs all round (you can't walk through them) and a rim of rock leaning in overhead,
  // open in the middle where the giant drops in and the light comes down
  for (const c of CLIFFS) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(c.x, 0, c.z), rotation: Quaternion.fromEulerDegrees(0, c.yaw, 0), scale: Vector3.create(c.s, c.s, c.s) })
    GltfContainer.create(e, { src: 'assets/models/props/cliff.glb', visibleMeshesCollisionMask: ColliderLayer.CL_PHYSICS })
  }
  for (const r of RIMS) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(r.x, r.y, r.z), rotation: Quaternion.fromEulerDegrees(r.pitch, r.yaw, 0), scale: Vector3.create(r.s, r.s, r.s) })
    GltfContainer.create(e, { src: 'assets/models/props/cliff_lo.glb', visibleMeshesCollisionMask: ColliderLayer.CL_NONE })
  }

  // the sword, blade down in the ground, leaning a little
  sword = engine.addEntity()
  Transform.create(sword, {
    position: Vector3.create(SWORD_AT.x, SWORD_STUCK_Y, SWORD_AT.z),
    rotation: Quaternion.fromEulerDegrees(6, 90, 180)
  })
  GltfContainer.create(sword, { src: MODELS.sword, visibleMeshesCollisionMask: ColliderLayer.CL_NONE })
  // the stone it is stuck in, with chips knocked off round its foot
  const base = engine.addEntity()
  Transform.create(base, { position: Vector3.create(SWORD_AT.x, 0, SWORD_AT.z), rotation: Quaternion.fromEulerDegrees(0, 20, 0), scale: Vector3.create(2, BASE_TOP + 0.05, 1.7) })
  GltfContainer.create(base, { src: 'assets/models/props/rock_lying.glb' })
  const baseCol = engine.addEntity()
  Transform.create(baseCol, { parent: base, position: Vector3.create(0, 0.45, 0), scale: Vector3.create(0.75, 0.9, 0.75) })
  MeshCollider.setBox(baseCol)
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4
    const r = 1.05 + (i % 3) * 0.2
    const sz = 0.22 + ((i * 5) % 4) * 0.07
    const chip = engine.addEntity()
    Transform.create(chip, {
      position: Vector3.create(SWORD_AT.x + Math.cos(a) * r, sz * 0.3, SWORD_AT.z + Math.sin(a) * r * 0.85),
      rotation: Quaternion.fromEulerDegrees(i * 37, i * 71, i * 19),
      scale: Vector3.create(sz, sz * 0.8, sz)
    })
    GltfContainer.create(chip, { src: 'assets/models/props/rock_chip.glb' })
  }
  pickRing = box(undefined, Vector3.create(SWORD_AT.x, 0.01, SWORD_AT.z), Vector3.create(TUNE.pickRadius * 2, 0.005, TUNE.pickRadius * 2), Color4.White(), 'cylinder')
  glow(pickRing, Color4.create(1, 0.8, 0.3, 0.3), 1.5)
  goRing = box(undefined, Vector3.create(ARENA.x, 0.03, TUNE.walkTriggerZ + 1.5), Vector3.Zero(), Color4.White(), 'cylinder')
  glow(goRing, Color4.create(1, 0.75, 0.1, 0.35), 1.6)
  scar = box(undefined, Vector3.create(SWORD_AT.x, BASE_TOP + 0.01, SWORD_AT.z), Vector3.Zero(), Color4.create(0.08, 0.06, 0.05, 1), 'cylinder')

  // pillars along the road: whole ones and broken ones, alternating (models: assets/models/props, see README)
  // (the whole ones break and leave a heart: src/pillars.ts)
  const PROPS = 'assets/models/props/'
  buildPillars()
  // standing stones round the arena (leaving the south side open as the way in)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const r = 14.5 + (i % 2) // just inside the cliffs
    if (Math.abs(a - Math.PI * 1.5) < 0.45 || ARENA.z + Math.sin(a) * r > 50) continue // the way in, and the north side is cliff
    const h = 2.5 + ((i * 7) % 5)
    const w = 1.6 + (i % 3) * 0.3
    modelProp(PROPS + 'rock_stand.glb', Vector3.create(ARENA.x + Math.cos(a) * r, 0, ARENA.z + Math.sin(a) * r), Vector3.create(w, h, w * 0.8), (i * 73) % 360, Vector3.create(0.75, 0.95, 0.75))
  }
  // fallen rocks that rattle when it lands
  for (const [x, z, sz] of [
    [22, 38, 1],
    [23.2, 38.6, 0.7],
    [44, 47, 1],
    [41, 40, 0.8],
    [20, 47, 1.2],
    [35, 30, 0.6]
  ]) {
    modelProp(PROPS + 'rock_lying.glb', Vector3.create(x, 0, z), Vector3.create(sz * 1.6, sz, sz * 1.3), (x * 31) % 360, Vector3.create(0.8, 0.9, 0.8))
  }

  // floating damage numbers (a small pool)
  for (let i = 0; i < 6; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, -10, 0) })
    Billboard.create(e, { billboardMode: BillboardMode.BM_Y })
    TextShape.create(e, { text: '', fontSize: 6, textColor: Color4.create(1, 0.85, 0.3, 1), outlineWidth: 0.2, outlineColor: Color4.Black() })
    numbers.push({ e, t: 0 })
  }

  swingSfx = sound('assets/audio/swing.mp3', 0.7)
  // blade slice (Kenney, CC0) layered over a synthesised thump; two takes, alternated
  hitSfx.push(sound('assets/audio/hit1.mp3', 1), sound('assets/audio/hit2.mp3', 1))
  pullSfx = sound('assets/audio/pull.mp3', 1)
  chargeSfx = sound('assets/audio/charge.mp3', 0.9)
  specialSfx = sound('assets/audio/special.mp3', 1)
  orbitCam = engine.addEntity()
  Transform.create(orbitCam, { position: Vector3.create(32, 2, 30) })
  VirtualCamera.create(orbitCam, { lookAtEntity: engine.PlayerEntity, defaultTransition: { transitionMode: { $case: 'time', time: 0.8 } } })
  swordHolder = engine.addEntity()
  Transform.create(swordHolder)

  // the giant blade: a pivot at the player's hand, the blade runs along its +z
  bladePivot = engine.addEntity()
  Transform.create(bladePivot, { position: Vector3.create(0, -20, 0) })
  blade = box(bladePivot, Vector3.create(0, 0, TUNE.special.length / 2), Vector3.Zero(), Color4.White())
  glow(blade, Color4.create(1, 0.92, 0.6, 1), 4)
}

// ------------------------------------------------------------------ special move
function startSpecial() {
  const p = playerPos()
  if (p === null) return
  s.gauge = 0
  sp.phase = 'charge'
  sp.t = 0
  const c = bossCentre()
  sp.yaw = (Math.atan2(c.x - p.x, c.z - p.z) * 180) / Math.PI
  freezeBoss(true) // time stops
  s.invuln = 2
  s.quake = Math.max(s.quake, 0.3)
  fire(chargeSfx)
  sparkT = 0
}

function updateSpecial(dt: number) {
  if (sp.phase === 'none') return
  sp.t += dt
  const p = playerPos()
  const L = TUNE.special.length
  const pv = Transform.getMutable(bladePivot)
  if (p !== null) pv.position = Vector3.create(p.x, p.y + 1.2, p.z)
  const bl = Transform.getMutable(blade)
  if (sp.phase === 'charge') {
    // grows straight up out of your hand
    // the blade grows straight up out of your hand, slow then fast, flickering; the ground shakes harder
    const k = Math.min(1, sp.t / TUNE.special.charge)
    const grow = k * k * (3 - 2 * k)
    const flicker = 1 + 0.25 * Math.sin(sp.t * 60) * (1 - k)
    s.charge = k
    // the special cut-in plays over the charge, in letterbox bars
    s.cutinSet = 'special'
    s.bars = 1
    let acc = 0
    s.cutinFrame = TUNE.specialFrameTime.length - 1
    for (let i = 0; i < TUNE.specialFrameTime.length; i++) {
      acc += TUNE.specialFrameTime[i]
      if (sp.t < acc) {
        s.cutinFrame = i
        break
      }
    }
    s.quake = Math.max(s.quake, 0.15 + 0.5 * k)
    pv.rotation = Quaternion.multiply(Quaternion.fromEulerDegrees(0, sp.yaw, 0), Quaternion.fromEulerDegrees(-95, 0, 0))
    bl.scale = Vector3.create(0.5 * flicker, 0.15 * flicker, L * grow)
    bl.position = Vector3.create(0, 0, (L * grow) / 2)
    sparkT -= dt
    if (p !== null && sparkT <= 0) {
      sparkT = 0.12
      burst(Vector3.create(p.x, 0, p.z), 3, 2 + 4 * k)
    }
    if (sp.t >= TUNE.special.charge) {
      sp.phase = 'swing'
      sp.t = 0
      s.charge = 0
      s.cutinFrame = -1
      s.bars = 0
      s.cutinSet = 'pull'
      void triggerSceneEmote({ src: MODELS.emote, loop: false, mask: UPPER_BODY })
      fire(swingSfx, 0.6)
    }
  } else if (sp.phase === 'swing') {
    const k = Math.min(1, sp.t / TUNE.special.swing)
    pv.rotation = Quaternion.multiply(Quaternion.fromEulerDegrees(0, sp.yaw, 0), Quaternion.fromEulerDegrees(-95 + 150 * k * k, 0, 0))
    if (sp.t >= TUNE.special.swing) {
      sp.phase = 'after'
      sp.t = 0
      freezeBoss(false)
      s.quake = 1
      const c = bossCentre()
      burst(Vector3.create(c.x, 0, c.z), 24, 7)
      fire(specialSfx)
      fire(hitSfx[0], 0.7)
      s.specials += 1
      damageBoss(TUNE.special.damage, true)
      showNumber(`${TUNE.special.damage}`, c)
    }
  } else {
    const k = Math.max(0, 1 - sp.t / TUNE.special.after)
    bl.scale = Vector3.create(0.5 * k, 0.15 * k, L)
    if (sp.t >= TUNE.special.after) {
      sp.phase = 'none'
      hide(blade)
    }
  }
}

// ------------------------------------------------------------------ the pull
function startPull() {
  s.flow = 'cutin'
  s.cutinSet = 'pull'
  s.flowT = 0
  hide(pickRing)
  InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
  fire(pullSfx)
  s.quake = Math.max(s.quake, 0.25)
  burst(Vector3.create(SWORD_AT.x, 0, SWORD_AT.z), 10, 2.5)
  Transform.getMutable(scar).scale = Vector3.create(0.5, 0.005, 0.5)
}

function endPull() {
  InputModifier.deleteFrom(engine.PlayerEntity)
  AvatarAttach.createOrReplace(swordHolder, { anchorPointId: AvatarAnchorPointType.AAPT_RIGHT_HAND })
  const t = Transform.getMutable(sword)
  t.parent = swordHolder
  t.position = Vector3.Zero()
  t.rotation = Quaternion.Identity()
  t.scale = Vector3.create(SWORD_HELD_SCALE, SWORD_HELD_SCALE, SWORD_HELD_SCALE)
  s.cutinFrame = -1
  s.bars = 0
  s.sword = 'picking'
  s.timer = 0.15
  s.flow = 'walk'
  s.flowT = 0
}

function cutinTotal() {
  return TUNE.barsIn + TUNE.frameTime.reduce((a, c) => a + c, 0) + TUNE.barsOut
}

function updateCutin() {
  const t = s.flowT
  const k = Math.min(1, t / cutinTotal())
  Transform.getMutable(sword).position = Vector3.create(SWORD_AT.x, SWORD_STUCK_Y + k * 0.6, SWORD_AT.z)
  if (t < TUNE.barsIn) {
    s.bars = t / TUNE.barsIn
    s.cutinFrame = -1
    return
  }
  let acc = TUNE.barsIn
  for (let i = 0; i < TUNE.frameTime.length; i++) {
    acc += TUNE.frameTime[i]
    if (t < acc) {
      s.bars = 1
      s.cutinFrame = i
      return
    }
  }
  if (t < acc + TUNE.barsOut) {
    s.bars = 1 - (t - acc) / TUNE.barsOut
    s.cutinFrame = -1
    return
  }
  endPull()
}

// ------------------------------------------------------------------ victory camera
function startOrbit() {
  orbiting = true
  posedAgain = false
  // hold still and raise the sword; the pose is played twice so it lasts the whole circle
  InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
  void triggerEmote({ predefinedEmote: 'raiseHand' })
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: orbitCam })
  updateOrbit()
}

function updateOrbit() {
  const p = playerPos()
  const t = s.flowT - 0.6
  if (p === null || t > ORBIT.time) {
    stopOrbit()
    return
  }
  if (!posedAgain && t > ORBIT.time / 2) {
    posedAgain = true
    void triggerEmote({ predefinedEmote: 'raiseHand' })
  }
  const k = t / ORBIT.time
  const a = Math.PI * 1.5 + Math.PI * 2 * (k * k * (3 - 2 * k)) // starts in front of you (facing the giant), eases round once
  Transform.getMutable(orbitCam).position = Vector3.create(p.x + Math.cos(a) * ORBIT.radius, p.y + ORBIT.height, p.z + Math.sin(a) * ORBIT.radius)
}

function stopOrbit() {
  if (!orbiting) return
  orbiting = false
  MainCamera.createOrReplace(engine.CameraEntity, {})
  InputModifier.deleteFrom(engine.PlayerEntity)
}

// ------------------------------------------------------------------ retry / again
export function restart() {
  if (!s.canRetry) return
  s.hearts = TUNE.hearts
  s.hp = TUNE.bossHp
  s.gauge = 0
  s.banner = ''
  s.introT = 0
  s.invuln = 1
  s.message = ''
  s.canRetry = false
  s.charge = 0
  cheered = false
  scoreSent = false
  s.rank = -1; s.prev = -1
  if (deathHeld) {
    deathHeld = false
    freezeBoss(false)
    duckMusic(false)
  }
  stopOrbit()
  s.flow = 'falling'
  s.flowT = 0
  resetBoss()
  resetPillars()
  startFall() // it drops in again, like the first time
  InputModifier.deleteFrom(engine.PlayerEntity)
  void movePlayerTo({ newRelativePosition: RETRY_AT, cameraTarget: Vector3.create(ARENA.x, 4, ARENA.z) })
}

// ------------------------------------------------------------------ sword
function swing() {
  s.sword = 'swinging'
  s.timer = TUNE.hitDelay
  s.hitPending = true
  void triggerSceneEmote({ src: MODELS.emote, loop: false, mask: UPPER_BODY })
  fire(swingSfx, 0.9 + Math.random() * 0.2)
}

/** the moment the blade arrives: is a part of the boss in front of you and close enough? */
function impact() {
  const t = Transform.getOrNull(engine.PlayerEntity)
  if (t === null) return
  const fwd = Vector3.rotate(Vector3.Forward(), t.rotation)
  const facing = (Math.atan2(fwd.x, fwd.z) * 180) / Math.PI
  const targets = hitTargets()
  if (targets.length === 0) {
    if (!hitPillar(t.position, facing)) s.last = 'nothing to hit'
    return
  }
  let best: { at: Vector3; mult: number; what: string } | null = null
  let why = ''
  for (const g of targets) {
    const dist = flatDist(t.position, g.at)
    const to = (Math.atan2(g.at.x - t.position.x, g.at.z - t.position.z) * 180) / Math.PI
    const off = Math.abs(((((to - facing) % 360) + 540) % 360) - 180)
    if (dist <= g.reach && off <= TUNE.arcDeg) {
      if (best === null || g.mult > best.mult) best = g
    } else if (why === '') {
      why = dist > g.reach ? `miss: too far (${dist.toFixed(1)}m)` : `miss: not facing it (${off.toFixed(0)}°)`
    }
  }
  if (best === null) {
    if (hitPillar(t.position, facing)) return
    s.misses += 1
    s.last = why
    return
  }
  const leg = best.what === 'leg'
  const dmg = leg ? TUNE.legDamage : TUNE.damage * best.mult
  s.hits += 1
  if (!leg) s.weak += 1
  s.last = best.what
  s.gauge = Math.min(TUNE.gaugeMax, s.gauge + (leg ? TUNE.gaugeLeg : TUNE.gaugeHit))
  if (leg) {
    legHits += 1
    if (legHits === 4) {
      // they're hacking at its shins: tell them once where to hit instead
      s.banner = 'STONE LEGS — WAIT FOR THE AXE'
      s.bannerT = 2.2
    }
  }
  if (best.mult > 1) {
    s.banner = `${best.what.toUpperCase()}  x${best.mult}`
    s.bannerT = 0.7
  }
  damageBoss(dmg)
  fire(hitSfx[nextHit], leg ? 1.35 + Math.random() * 0.1 : 0.95 + Math.random() * 0.1) // legs: a higher, thinner clink
  nextHit = (nextHit + 1) % hitSfx.length
  showNumber(`${dmg}`, best.at)
}

function showNumber(text: string, at: Vector3, color = Color4.create(1, 0.85, 0.3, 1), y = 2.6) {
  const n = numbers[nextNumber]
  nextNumber = (nextNumber + 1) % numbers.length
  n.t = 0.8
  const ts = TextShape.getMutable(n.e)
  ts.text = text
  ts.textColor = color
  Transform.getMutable(n.e).position = Vector3.create(at.x + (Math.random() - 0.5) * 1, y, at.z)
}

/** Pause only in the fight, and not in the middle of the special move (it moves the camera and locks you). */
function togglePause() {
  if (!s.paused && (s.flow !== 'fight' || sp.phase !== 'none')) return
  s.paused = !s.paused
  if (s.paused) InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
  else InputModifier.deleteFrom(engine.PlayerEntity)
  duckMusic(s.paused)
}

// ------------------------------------------------------------------ per frame
function update(dt: number) {
  s.flowT += dt
  sceneT += dt
  updateTablet()
  // pause: the [1] key or the button (the UI calls togglePause). Everything below stops.
  if (inputSystem.isTriggered(InputAction.IA_ACTION_3, PointerEventType.PET_DOWN)) togglePause()
  if (s.paused) return
  const p = playerPos()
  // Put the player at the sword. A move sent from main() is lost if the avatar has not loaded yet,
  // and after a reload you would stay wherever you were, so keep trying for the first few seconds.
  if (s.flow === 'stuck' && p !== null && sceneT > nextPlace && sceneT < 6) {
    nextPlace = sceneT + 1
    if (flatDist(p, START.at) > 3) void movePlayerTo({ newRelativePosition: START.at, cameraTarget: START.look })
  }
  const pressed =
    inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN) ||
    inputSystem.isTriggered(InputAction.IA_POINTER, PointerEventType.PET_DOWN)
  // on the end screens only E starts again: a click there is meant for a button (SHARE ON X, FIGHT AGAIN),
  // and the same click also arrives here as a pointer press
  const retryKey = inputSystem.isTriggered(InputAction.IA_PRIMARY, PointerEventType.PET_DOWN)

  switch (s.flow) {
    case 'stuck': {
      if (p !== null && flatDist(p, SWORD_AT) < TUNE.pickRadius) startPull()
      const r = TUNE.pickRadius * 2 * (1 + 0.04 * Math.sin(s.flowT * 3))
      Transform.getMutable(pickRing).scale = Vector3.create(r, 0.005, r)
      break
    }
    case 'cutin':
      updateCutin()
      break
    case 'walk': {
      const g = Transform.getMutable(goRing)
      const d = 6 * (1 + 0.06 * Math.sin(s.flowT * 4))
      g.scale = Vector3.create(d, 0.01, d)
      if (p !== null && p.z > TUNE.walkTriggerZ) {
        hide(goRing)
        s.flow = 'falling'
        s.flowT = 0
        startFall()
      }
      break
    }
    case 'dead':
      if (!deathHeld) {
        deathHeld = true
        freezeBoss(true) // the screen stops: the giant holds mid-move
        duckMusic(true)
      }
      if (s.flowT > TUNE.deathBeat + 1.5) s.canRetry = true
      if (s.canRetry && retryKey) restart()
      break
    case 'won':
      if (!scoreSent) {
        scoreSent = true
        s.points = points(s.fightT, s.taken, s.weak, s.specials)
        s.rank = -1; s.prev = -1
        sendScore(s.fightT, s.taken, s.weak, s.specials)
      }
      if (!cheered && s.flowT > 0.6) {
        cheered = true
        startOrbit()
      }
      if (orbiting) updateOrbit()
      if (s.flowT > ORBIT.time + 0.6) s.canRetry = true
      if (s.canRetry && retryKey) restart()
      break
    case 'fight':
      s.fightT += dt
      if (s.gauge >= TUNE.gaugeMax && !wasFull) {
        s.banner = 'SPECIAL READY — F / TAP SPECIAL'
        s.bannerT = 2.2
      }
      wasFull = s.gauge >= TUNE.gaugeMax
      if (
        sp.phase === 'none' &&
        s.gauge >= TUNE.gaugeMax &&
        specialAllowed() &&
        (specialTapped || inputSystem.isTriggered(InputAction.IA_SECONDARY, PointerEventType.PET_DOWN))
      ) {
        startSpecial()
      }
      break
  }
  specialTapped = false
  updateSpecial(dt)
  if (s.bannerT > 0) s.bannerT -= dt
  if (s.introT > 0) s.introT -= dt

  // sword: only swings while you hold it and are alive
  const canSwing = (s.flow === 'walk' || s.flow === 'falling' || s.flow === 'fight') && sp.phase === 'none'
  switch (s.sword) {
    case 'picking':
    case 'cooling':
      s.timer -= dt
      if (s.timer <= 0) s.sword = 'ready'
      break
    case 'ready':
      if (pressed && canSwing) swing()
      break
    case 'swinging':
      s.timer -= dt
      if (s.hitPending && s.timer <= 0) {
        s.hitPending = false
        impact()
        s.sword = 'cooling'
        s.timer = Math.max(0, TUNE.cooldown - TUNE.hitDelay)
      }
      break
  }

  updatePlayer(dt)
  updatePillars(dt)
  updateBoss(dt)
  updateFx(dt)
  if (s.taken < lastTaken) lastTaken = s.taken
  if (s.taken > lastTaken) {
    lastTaken = s.taken
    if (p !== null) showNumber('-1 ♥', p, Color4.create(1, 0.15, 0.1, 1), p.y + 1.6)
  }

  for (const n of numbers) {
    if (n.t <= 0) continue
    n.t -= dt
    const q = Transform.getMutable(n.e)
    q.position = Vector3.create(q.position.x, q.position.y + dt * 1.5, q.position.z)
    if (n.t <= 0) TextShape.getMutable(n.e).text = ''
  }
}

export function main() {
  // the scene's server copy only keeps the leaderboard (src/leaderboard.ts); everything else is per player
  if (isServer()) {
    initServer()
    return
  }
  // always mid-afternoon: at night the stone giant is just a dark lump
  SkyboxTime.create(engine.RootEntity, { fixedTime: 15 * 3600 })
  build()
  buildTablet()
  listenRanked((rank, _points, best, prev) => {
    s.rank = rank
    s.best = best
    s.prev = prev
  })
  initFx()
  // start right in front of the sword, looking at it (also after a reload, wherever you were standing)
  void movePlayerTo({ newRelativePosition: START.at, cameraTarget: START.look })
  initPlayer()
  buildBoss()
  engine.addSystem(update)
  setupUi(s, restart, togglePause, () => (specialTapped = true))
  void b
}
