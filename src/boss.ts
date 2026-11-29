import { AudioSource, ColliderLayer, Entity, GltfContainer, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, Transform, engine } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { airHeight, grounded, hurt, playerPos } from './player'
import { ARENA, TUNE, s } from './state'
import { box, burst, dust, fire, flatDist, glow, hide, segment, sound, stop } from './util'

/**
 * The 7.5 m stone giant with the axe (assets/models/giant/*.glb, cut from one generated model).
 * The torso, head and shoulder plates are one model on the body entity; each arm and leg is
 * two pieces bent at the elbow/knee by a two-joint solve every frame, so an attack is still
 * just "move the hand/foot point". The upper arms are hidden under the shoulder plates and
 * drawn as stone boxes.
 * The right "fist" point is the AXE HEAD: the forearm model carries the axe.
 * All limb points are in the boss's local space: +z is its front, y=0 its feet.
 *
 * Attacks, each with a wind-up (tele) you can read:
 *   stomp: lifts a foot, slams it; a shockwave ring spreads — jump it (fills the special gauge)
 *   sweep: crouches and swings the axe round once, low — get out or jump;
 *          the axe rests on the ground after — hit the arm that holds it
 *   slam : raises the axe overhead, leans in and chops your spot; the axe stays in the ground a moment
 *          and the arm hangs low, stretched down to it — hit the arm
 * After a stomp its weight is on the other foot: that foot is the weak spot until it recovers.
 * Health is three bars. Each bar lost: it drops to one knee (an opening), then gets faster.
 * The special move knocks it to both knees and brings its head down to sword height.
 */
type BState = 'hidden' | 'falling' | 'idle' | 'walk' | 'stomp' | 'sweep' | 'slam' | 'kneel' | 'down'
type Phase = 'tele' | 'strike' | 'recover'

const SKIN = Color4.create(0.3, 0.28, 0.3, 1)
const WHITE = Color4.create(1, 1, 1, 1)
const V = Vector3.create
// joints measured on the model (boss local; its right side is +x)
const SHO_R = V(1.2, 5.3, 0)
const SHO_L = V(-1.2, 5.3, 0)
const ELB_R = V(1.64, 4.75, 0.26)
const ELB_L = V(-1.69, 4.75, -0.28)
const AXE_R = V(2.24, 1.29, 0.46) // centre of the axe head
const FOOT_MARK = { side: 0.6, ahead: 1.6, up: 0.9 } // the foot's arrow: metres out (its left), ahead, up
const WRIST = 0.5 // the wrist, as a fraction of the way from the elbow to the axe head
const FIST_L = V(-1.98, 2.95, 0.08)
const HIP_R = V(0.93, 3.3, 0.13)
const HIP_L = V(-1.1, 3.3, 0.16)
const KNEE_R = V(0.95, 2.1, 0.13)
const KNEE_L = V(-1.0, 2.1, 0.05)
const FOOT_R = V(1.15, 0, 0.3)
const FOOT_L = V(-1.25, 0, 0.27)
const HEAD = V(0, 6.6, -0.13)
const MODEL = 'assets/models/giant/'
const REST = {
  fistL: FIST_L,
  fistR: AXE_R,
  footL: FOOT_L,
  footR: FOOT_R
}

export const b = {
  pos: V(ARENA.x, TUNE.dropHeight, ARENA.z),
  vel: 0,
  yaw: 180,
  spin: 0,
  pitch: 0,
  squash: 0,
  state: 'hidden' as BState,
  phase: 'tele' as Phase,
  t: 0,
  wait: 0,
  last: '' as BState,
  fistL: Vector3.clone(REST.fistL),
  fistR: Vector3.clone(REST.fistR),
  footL: Vector3.clone(REST.footL),
  footR: Vector3.clone(REST.footR),
  target: V(0, 0, 6),
  hitDone: false,
  walkPhase: 0,
  flash: 0,
  frozen: false, // the special move stops time
  lean: 0, // extra forward tilt in degrees (the chop)
  crouch: 0, // extra drop in metres (the chop and the sweep)
  axeAt: V(0, -20, 0), // where the axe head really is (world), after the arm solve
  wristAt: V(0, -20, 0), // the wrist of the axe arm (world): the weak spot while the axe is down
  // bars and kneeling
  broken: 0, // bars lost so far
  stage: 0, // how fast it fights (= bars lost, applied when it gets back up)
  kneel: 0, // 0..1 how far down it is
  kneelDepth: 0,
  kneelTime: 0,
  kneelDeep: false,
  // shockwave
  waveOn: false,
  waveAt: V(0, 0, 0),
  waveR: 0,
  waveHit: false
}

let body: Entity
const parts: Entity[] = [] // primitive pieces that flash white when hit (the upper arms)
let collider: Entity

/** one arm or leg: root joint, middle joint, end point (rest pose, boss local) and its two pieces */
type Limb = {
  root: Vector3
  mid: Vector3
  end: Vector3
  l1: number
  l2: number
  pole: Vector3 // which way the middle joint bends (boss local)
  d1: Vector3 // rest direction of each piece
  d2: Vector3
  upper: Entity
  upperIsBox: boolean
  lower: Entity
  midW: Vector3 // where the middle joint was put last frame (world)
}
const limbs: Record<'armR' | 'armL' | 'legR' | 'legL', Limb> = {} as any

function model(src: string) {
  const e = engine.addEntity()
  Transform.create(e, { position: V(0, -20, 0) })
  GltfContainer.create(e, { src: MODEL + src })
  return e
}

function makeLimb(root: Vector3, mid: Vector3, end: Vector3, upper: Entity, upperIsBox: boolean, lower: Entity): Limb {
  const u = Vector3.normalize(Vector3.subtract(end, root))
  const rm = Vector3.subtract(mid, root)
  const off = Vector3.subtract(rm, Vector3.scale(u, Vector3.dot(rm, u)))
  return {
    root,
    mid,
    end,
    l1: Vector3.length(rm),
    l2: Vector3.distance(end, mid),
    pole: Vector3.length(off) > 0.01 ? Vector3.normalize(off) : V(0, 0, -1),
    d1: Vector3.normalize(rm),
    d2: Vector3.normalize(Vector3.subtract(end, mid)),
    upper,
    upperIsBox,
    lower,
    midW: V(0, -20, 0)
  }
}
let shadow: Entity
let warn: Entity
// weak-spot marker over whatever takes extra damage right now (the axe arm, the head)
let marker: Entity // pivot: a downward arrow hangs off it
let markerRing: Entity
let markerT = 0
let winSfx: Entity
let collapseSfx: Entity // the giant tipping over: grinding, the boom as it lands, the rumble after
let fallStarted = false
let winIn = 0 // the victory gong waits this long after the landing, so the crash is heard on its own
/** the first time each attack comes, say what to do about it */
const taught: Record<string, boolean> = {}
/** seconds of each beat of its death */
const DOWN = { hold: 0.7, knees: 1.6, fall: 1.6 }
const WIN_GONG_DELAY = 1.2 // seconds after the landing
const SLAM_HIT_STOP = 0.14 // seconds
const MUSIC = { full: 0.3, ducked: 0.08 } // was 0.5: it buried the sound effects
const TIPS: Record<string, string> = {
  stomp: 'JUMP THE SHOCKWAVE [SPACE] — OR RUN FAR!',
  sweep: 'GET CLEAR — OR JUMP IT!',
  slam: 'DODGE THE AXE!',
  arm: 'HIT ITS ARM!  x3',
  foot: 'HIT THE FOOT IT STANDS ON!  x3',
  rocks: 'ROCKS FALLING — WATCH THE RED!',
  head: 'ITS HEAD IS DOWN — STRIKE IT!  x4'
}
const wave: Entity[] = []
let impactSfx: Entity // its landing, a rock landing, a knee hitting the ground
let attackSfx: Entity // the axe or the foot striking the ground (its own entity: two sounds on one cut each other off)
let axeSfx: Entity // the air moving as the axe or the foot comes through
let zunSfx: Entity // the body hitting the ground at the very end
let whooshed = false // this attack's whoosh has been played
let slamFrom = V(1.3, 9.4, -0.8) // where the axe was when the chop started down
let hitStop = 0 // seconds the giant stays dead still after the axe hits the ground (weight)
let slamSfx: Entity // the chop landing: the heavy ZUN, a little higher than the end's
let bgm: Entity
let fell = false
let musicOn = false
/** Last bar only: every stomp shakes a rock loose from the rim of the pit, over where you stand. */
type Rock = { e: Entity; ring: Entity; at: Vector3; y: number; v: number; t: number; spin: number; state: 'off' | 'wait' | 'fall' | 'down' }
const rocks: Rock[] = []
const ROCKS = { pool: 6, perDrop: 1, warn: 1.5, stagger: 0.45, from: 26, gravity: 40, hitR: 1.7, scale: 1.4, ringR: 1.8, stay: 1.2 }

// ------------------------------------------------------------------ build
export function buildBoss() {
  body = engine.addEntity()
  Transform.create(body, { position: V(ARENA.x, -50, ARENA.z) }) // out of sight until it falls
  const torso = engine.addEntity()
  Transform.create(torso, { parent: body })
  GltfContainer.create(torso, { src: MODEL + 'body.glb' })
  const upperArm = () => {
    const e = box(undefined, V(0, -20, 0), Vector3.Zero(), SKIN)
    parts.push(e)
    return e
  }
  limbs.armR = makeLimb(SHO_R, ELB_R, AXE_R, upperArm(), true, model('foreR.glb'))
  limbs.armL = makeLimb(SHO_L, ELB_L, FIST_L, upperArm(), true, model('foreL.glb'))
  limbs.legR = makeLimb(HIP_R, KNEE_R, FOOT_R, model('thighR.glb'), false, model('shinR.glb'))
  limbs.legL = makeLimb(HIP_L, KNEE_L, FOOT_L, model('thighL.glb'), false, model('shinL.glb'))

  collider = engine.addEntity()
  Transform.create(collider, { position: V(0, -20, 0), scale: V(3.2, 7, 3.2) })
  MeshCollider.setCylinder(collider)

  shadow = box(undefined, V(ARENA.x, 0.03, ARENA.z), Vector3.Zero(), Color4.Black(), 'cylinder')
  Material.setPbrMaterial(shadow, { albedoColor: Color4.create(0, 0, 0, 0.55), transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND })

  warn = box(undefined, V(0, 0.04, 0), Vector3.Zero(), WHITE, 'cylinder')
  marker = engine.addEntity()
  Transform.create(marker, { position: V(0, -20, 0), scale: Vector3.Zero() })
  const GOLD = Color4.create(1, 0.62, 0.08, 1)
  const head = box(marker, V(0, 0, 0), V(0.9, 0.9, 0.9), WHITE, 'cylinder') // point down
  MeshRenderer.setCylinder(head, 0, 0.5)
  glow(head, GOLD, 1.6)
  const shaft = box(marker, V(0, 0.8, 0), V(0.32, 0.8, 0.32), WHITE, 'cylinder')
  glow(shaft, GOLD, 1.6)
  markerRing = box(undefined, V(0, -20, 0), Vector3.Zero(), WHITE, 'cylinder')
  glow(markerRing, Color4.create(1, 0.62, 0.08, 0.35), 1.2)
  for (let i = 0; i < 48; i++) {
    // thin dust, like smoke rolling along the ground; a faint warm glow so it still reads in shade
    const e = box(undefined, V(0, -20, 0), Vector3.Zero(), WHITE, 'sphere')
    Material.setPbrMaterial(e, {
      albedoColor: Color4.create(0.72, 0.62, 0.5, 0.28),
      emissiveColor: Color3.create(0.9, 0.55, 0.3),
      emissiveIntensity: 0.25,
      roughness: 1,
      metallic: 0,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
    })
    wave.push(e)
  }

  impactSfx = sound('assets/audio/boss_land.mp3', 0.9)
  bgm = sound('assets/audio/bgm_fall.mp3', MUSIC.full, true) // "Before the Great Fall" (Gemini), looped: see README
  winSfx = sound('assets/audio/win.mp3', 1)
  collapseSfx = sound('assets/audio/collapse.mp3', 1)
  attackSfx = sound('assets/audio/boss_land.mp3', 0.9)
  axeSfx = sound('assets/audio/axe.mp3', 1)
  zunSfx = sound('assets/audio/zun.mp3', 1)
  slamSfx = sound('assets/audio/zun.mp3', 0.85)

  for (let i = 0; i < ROCKS.pool; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: V(0, -30, 0), scale: Vector3.Zero() })
    GltfContainer.create(e, {
      src: 'assets/models/props/rock_lying.glb',
      visibleMeshesCollisionMask: ColliderLayer.CL_NONE,
      invisibleMeshesCollisionMask: ColliderLayer.CL_NONE
    })
    const ring = box(undefined, V(0, -20, 0), Vector3.Zero(), WHITE, 'cylinder')
    Material.setPbrMaterial(ring, {
      albedoColor: Color4.create(1, 0.1, 0.05, 0.35),
      emissiveColor: Color3.create(1, 0.1, 0.05),
      emissiveIntensity: 1.2,
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
    })
    rocks.push({ e, ring, at: V(0, 0, 0), y: 0, v: 0, t: 0, spin: 0, state: 'off' })
  }
}

function hideRocks() {
  for (const r of rocks) {
    r.state = 'off'
    hide(r.e)
    hide(r.ring)
  }
}

/** one rock right at the player, the rest scattered round the pit, away from the giant */
function dropRocks(p: Vector3 | null) {
  teach('rocks')
  let n = 0
  for (const r of rocks) {
    if (r.state !== 'off' || n >= ROCKS.perDrop) continue
    let at: Vector3
    if (n === 0 && p !== null) {
      const a = Math.random() * Math.PI * 2
      const d = Math.random() * 1.5
      at = V(p.x + Math.cos(a) * d, 0, p.z + Math.sin(a) * d)
    } else {
      at = V(16 + Math.random() * 32, 0, 22 + Math.random() * 28)
      for (let k = 0; k < 6 && flatDist(at, b.pos) < 4.5; k++) at = V(16 + Math.random() * 32, 0, 22 + Math.random() * 28)
    }
    r.at = at
    r.t = -n * ROCKS.stagger
    r.y = ROCKS.from
    r.v = 0
    r.spin = Math.random() * 360
    r.state = 'wait'
    n++
  }
}

function updateRocks(dt: number, p: Vector3 | null) {
  for (const r of rocks) {
    if (r.state === 'off') continue
    r.t += dt
    if (r.state === 'wait') {
      if (r.t < 0) continue
      const k = Math.min(1, r.t / ROCKS.warn)
      const pulse = 1 + 0.08 * Math.sin(r.t * 20)
      const d = ROCKS.ringR * 2 * (0.4 + 0.6 * k) * pulse
      const rt = Transform.getMutable(r.ring)
      rt.position = V(r.at.x, 0.05, r.at.z)
      rt.scale = V(d, 0.01, d)
      if (r.t >= ROCKS.warn) ((r.state = 'fall'), (r.t = 0))
    } else if (r.state === 'fall') {
      r.v += ROCKS.gravity * dt
      r.y -= r.v * dt
      r.spin += dt * 240
      if (r.y <= 0) {
        r.y = 0
        r.state = 'down'
        r.t = 0
        hide(r.ring)
        s.quake = Math.max(s.quake, 0.4)
        fire(impactSfx, 1.3 + Math.random() * 0.2)
        burst(r.at, 10, 5)
        dust(r.at, 5)
        if (p !== null && flatDist(p, r.at) < ROCKS.hitR && p.y < 3) hurt(r.at)
      }
      const t = Transform.getMutable(r.e)
      t.position = V(r.at.x, r.y, r.at.z)
      t.rotation = Quaternion.fromEulerDegrees(r.spin * 0.7, r.spin, 0)
      t.scale = V(ROCKS.scale, ROCKS.scale, ROCKS.scale)
    } else {
      // settles, then sinks into the floor
      if (r.t > ROCKS.stay) {
        r.y -= dt * 1.5
        Transform.getMutable(r.e).position = V(r.at.x, r.y, r.at.z)
        if (r.y < -1.6) ((r.state = 'off'), hide(r.e))
      }
    }
  }
}

// ------------------------------------------------------------------ space
function rot() {
  const lean = 18 * b.kneel + b.lean // leans toward you as it goes down / chops
  return Quaternion.multiply(Quaternion.fromEulerDegrees(0, b.yaw + b.spin, 0), Quaternion.fromEulerDegrees(b.pitch + lean, 0, 0))
}

function drop() {
  return b.kneelDepth * b.kneel + b.crouch
}

/** the inverse of toWorld: a world point as a boss-local limb target */
function fromWorld(w: Vector3) {
  const d = Vector3.subtract(w, V(b.pos.x, b.pos.y - drop(), b.pos.z))
  const r = rot()
  const l = Vector3.rotate(d, Quaternion.create(-r.x, -r.y, -r.z, r.w))
  const sq = b.squash
  return V(l.x / (1 + sq * 0.4), l.y / (1 - sq), l.z / (1 + sq * 0.4))
}

/** the rotation that turns direction a into direction b (both unit) */
function arc(a: Vector3, c: Vector3) {
  const d = Vector3.dot(a, c)
  if (d < -0.9999) {
    const ax = Vector3.normalize(Vector3.cross(a, Math.abs(a.x) < 0.9 ? V(1, 0, 0) : V(0, 1, 0)))
    return Quaternion.create(ax.x, ax.y, ax.z, 0)
  }
  const x = Vector3.cross(a, c)
  return Quaternion.normalize(Quaternion.create(x.x, x.y, x.z, 1 + d))
}

/** bend a limb so its end reaches `target` (world), and place its two pieces */
function pose(l: Limb, rootW: Vector3, target: Vector3, r: Quaternion) {
  const D = Vector3.subtract(target, rootW)
  const len = Math.max(0.001, Vector3.length(D))
  const u = Vector3.scale(D, 1 / len)
  const d = Math.min(l.l1 + l.l2 - 0.001, Math.max(Math.abs(l.l1 - l.l2) + 0.01, len))
  const a = (l.l1 * l.l1 - l.l2 * l.l2 + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, l.l1 * l.l1 - a * a))
  let p = Vector3.rotate(l.pole, r)
  p = Vector3.subtract(p, Vector3.scale(u, Vector3.dot(p, u)))
  const pl = Vector3.length(p)
  p = pl > 0.001 ? Vector3.scale(p, 1 / pl) : Vector3.normalize(Vector3.cross(u, V(1, 0, 0)))
  const midW = Vector3.add(rootW, Vector3.add(Vector3.scale(u, a), Vector3.scale(p, h)))
  const endW = Vector3.add(rootW, Vector3.scale(u, d))
  l.midW = midW
  if (l.upperIsBox) segment(l.upper, rootW, midW, 0.75, 0.75)
  else {
    const t = Transform.getMutable(l.upper)
    t.position = rootW
    t.rotation = Quaternion.multiply(arc(Vector3.rotate(l.d1, r), Vector3.normalize(Vector3.subtract(midW, rootW))), r)
    t.scale = V(1, 1, 1)
  }
  const t = Transform.getMutable(l.lower)
  t.position = midW
  t.rotation = Quaternion.multiply(arc(Vector3.rotate(l.d2, r), Vector3.normalize(Vector3.subtract(endW, midW))), r)
  t.scale = V(1, 1, 1)
  return endW
}

function toWorld(local: Vector3) {
  const sq = b.squash
  const l = V(local.x * (1 + sq * 0.4), local.y * (1 - sq), local.z * (1 + sq * 0.4))
  return Vector3.add(V(b.pos.x, b.pos.y - drop(), b.pos.z), Vector3.rotate(l, rot()))
}

/** a boss-local point turned only by its facing (no lean, no kneel): for spots on the ground */
function flatWorld(local: Vector3) {
  return Vector3.add(V(b.pos.x, 0, b.pos.z), Vector3.rotate(local, Quaternion.fromEulerDegrees(0, b.yaw + b.spin, 0)))
}

/** feet stay on the ground even when the body sinks */
function footWorld(local: Vector3) {
  const w = toWorld(local)
  return V(w.x, Math.max(0, w.y + drop()), w.z)
}

function approach(v: Vector3.MutableVector3, to: Vector3, k: number, dt: number) {
  const a = Math.min(1, dt * k)
  v.x += (to.x - v.x) * a
  v.y += (to.y - v.y) * a
  v.z += (to.z - v.z) * a
}

function turnToward(p: Vector3, rate: number, dt: number) {
  const want = (Math.atan2(p.x - b.pos.x, p.z - b.pos.z) * 180) / Math.PI
  const diff = ((((want - b.yaw) % 360) + 540) % 360) - 180
  b.yaw += diff * Math.min(1, dt * rate)
}

function showWarn(at: Vector3, r: number) {
  const pulse = 0.25 + 0.15 * Math.sin(b.t * 18)
  const t = Transform.getMutable(warn)
  t.position = V(at.x, 0.04, at.z)
  t.scale = V(r * 2, 0.01, r * 2)
  Material.setPbrMaterial(warn, {
    albedoColor: Color4.create(1, 0.1, 0.05, pulse),
    emissiveColor: Color3.create(1, 0.1, 0.05),
    emissiveIntensity: 1.2,
    transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
  })
}

function impactAt(at: Vector3, quake: number) {
  s.quake = Math.max(s.quake, quake)
  fire(attackSfx, 1.1 + Math.random() * 0.15)
  burst(at, 14, 5)
}

function banner(text: string, time = 1.8) {
  s.banner = text
  s.bannerT = time
}

// ------------------------------------------------------------------ public
export function startFall() {
  b.state = 'falling'
  b.pos = V(ARENA.x, TUNE.dropHeight, ARENA.z)
  b.vel = 0
}

export function resetBoss() {
  b.state = 'idle'
  b.wait = 2
  b.pos = V(ARENA.x, 0, ARENA.z)
  b.pitch = 0
  b.spin = 0
  b.yaw = 180
  b.kneel = 0
  b.lean = 0
  b.crouch = 0
  b.broken = 0
  b.stage = 0
  b.frozen = false
  b.fistL = Vector3.clone(REST.fistL)
  b.fistR = Vector3.clone(REST.fistR)
  b.footL = Vector3.clone(REST.footL)
  b.footR = Vector3.clone(REST.footR)
  b.waveOn = false
  fell = false
  fallStarted = false
  winIn = 0
  hitStop = 0
  hide(warn)
  for (const e of wave) hide(e)
  hideRocks()
}

/** quieter music while the game is paused */
export function duckMusic(on: boolean) {
  AudioSource.getMutable(bgm).volume = on ? MUSIC.ducked : MUSIC.full
}

export function freezeBoss(on: boolean) {
  b.frozen = on
}

/** can the special move be used on it right now? */
export function specialAllowed() {
  return b.state !== 'hidden' && b.state !== 'falling' && b.state !== 'down' && !(b.state === 'kneel' && b.kneelDeep)
}

export function bossCentre() {
  return V(b.pos.x, 3, b.pos.z)
}

/** what a swing can hit right now */
export function hitTargets(): { at: Vector3; reach: number; mult: number; what: string }[] {
  if (b.state === 'hidden' || b.state === 'falling' || b.state === 'down') return []
  const out = [{ at: b.pos as Vector3, reach: TUNE.bodyReach, mult: 1, what: 'leg' }]
  if ((b.state === 'slam' || b.state === 'sweep') && b.phase === 'recover') {
    // the axe resting in the ground pins the arm down, stretched and still: strike the wrist
    if (b.axeAt.y < 2.2) out.push({ at: b.wristAt, reach: TUNE.fistReach, mult: TUNE.fistBonus, what: 'arm' })
  }
  if (b.state === 'stomp' && b.phase === 'recover') {
    // all its weight is on the other foot while the stomping one comes back
    out.push({ at: footWorld(b.footL), reach: TUNE.fistReach, mult: TUNE.fistBonus, what: 'foot' })
  }
  if (b.state === 'kneel' && b.kneelDeep && b.kneel > 0.7) {
    out.push({ at: toWorld(HEAD), reach: TUNE.special.headReach, mult: TUNE.special.headMult, what: 'head' })
  }
  return out
}

function startKneel(deep: boolean) {
  b.state = 'kneel'
  b.t = 0
  b.kneelDeep = deep
  b.kneelDepth = deep ? TUNE.special.depth : TUNE.stagger.depth
  b.kneelTime = deep ? TUNE.special.kneelTime : TUNE.stagger.time
  b.spin = 0
  hide(warn)
  s.quake = Math.max(s.quake, 0.6)
  fire(impactSfx, 0.9)
  burst(b.pos, 16, 4)
  banner(deep ? 'STRIKE THE HEAD!' : 'IT STAGGERS!')
}

export function damageBoss(n: number, special = false) {
  s.hp = Math.max(0, s.hp - n)
  b.flash = 0.09
  b.squash = Math.max(b.squash, 0.03)
  if (s.hp <= 0) {
    b.state = 'down'
    b.t = 0
    b.hitDone = false
    b.waveOn = false
    b.frozen = false
    hide(warn)
    for (const e of wave) hide(e)
    hideRocks()
    stop(bgm)
    musicOn = false
    b.flash = 0.35 // the last hit burns white a little longer
    s.quake = 1
    banner('GARAN FALLS', 1.2)
    return
  }
  const broken = Math.floor((TUNE.bossHp - s.hp) / TUNE.barHp)
  const newBar = broken > b.broken
  if (newBar) b.broken = broken
  if (special) startKneel(true)
  else if (newBar && b.state !== 'kneel') startKneel(false)
}

// ------------------------------------------------------------------ brain
function pick(dist: number): BState {
  if (dist > TUNE.farRange) return 'walk'
  const r = Math.random()
  let next: BState
  if (dist < TUNE.closeRange) next = r < 0.45 ? 'stomp' : r < 0.8 ? 'sweep' : 'slam'
  else next = r < 0.7 ? 'slam' : 'stomp'
  if (next === b.last && Math.random() < 0.6) next = next === 'slam' ? 'stomp' : 'slam'
  return next
}

function begin(state: BState) {
  b.state = state
  b.phase = 'tele'
  b.t = 0
  b.hitDone = false
  whooshed = false
  b.target = V(1.4, 0.7, 6)
  if (state !== 'walk') b.last = state
  teach(state)
}

function teach(what: string) {
  if (!TIPS[what] || taught[what]) return
  taught[what] = true
  banner(TIPS[what], 2.2)
}

function speed() {
  return TUNE.stageSpeed[Math.min(b.stage, TUNE.stageSpeed.length - 1)]
}

function phaseTime(): number {
  const cfg = b.state === 'stomp' ? TUNE.stomp : b.state === 'sweep' ? TUNE.sweep : TUNE.slam
  return b.phase === 'tele' ? cfg.tele * speed() : cfg[b.phase]
}

function rest() {
  b.state = 'idle'
  const combo = TUNE.comboChance[Math.min(b.stage, TUNE.comboChance.length - 1)]
  b.wait = Math.random() < combo ? 0.25 : (TUNE.idleMin + Math.random() * (TUNE.idleMax - TUNE.idleMin)) * speed()
}

/** the whoosh starts `lead` seconds before the wind-up ends, so it peaks as the blow lands */
function whoosh(lead: number, pitch: number) {
  if (whooshed || b.phase !== 'tele' || b.t < phaseTime() - lead) return
  whooshed = true
  fire(axeSfx, pitch + Math.random() * 0.08)
}

function nextPhase() {
  b.t = 0
  if (b.phase === 'tele') b.phase = 'strike'
  else if (b.phase === 'strike') b.phase = 'recover'
  else rest()
}

export function updateBoss(dt: number) {
  if (hitStop > 0) hitStop -= dt
  else if (!b.frozen) {
    think(dt)
    updateRocks(dt, playerPos())
  }
  render(dt)
}

function think(dt: number) {
  const p = playerPos()
  b.t += dt
  const fighting = s.flow === 'fight'
  if (b.state !== 'kneel' && b.state !== 'down') b.kneel += (0 - b.kneel) * Math.min(1, dt * 4)
  // the chop leans in and down; the sweep crouches; everything else stands up again
  let leanTo = 0
  let crouchTo = 0
  let leanRate = 4
  if (b.state === 'slam') {
    if (b.phase === 'tele') ((leanTo = b.t > phaseTime() - TUNE.slam.hold * speed() ? -13 : -6), (leanRate = 3)) // rears back, then further at the top
    else if (b.phase === 'strike') ((leanTo = 26), (crouchTo = 1.1), (leanRate = 14))
    else if (b.t < TUNE.slam.recover - 0.5) ((leanTo = 26), (crouchTo = 1.1))
  } else if (b.state === 'sweep') {
    if (b.phase === 'strike') ((crouchTo = 1.3), (leanTo = 8), (leanRate = 10))
    else if (b.phase === 'tele') ((crouchTo = 0.6), (leanTo = -4))
    else if (b.t < TUNE.sweep.recover - 0.5) ((crouchTo = 1.3), (leanTo = 12))
  } else if (b.state === 'down') {
    leanTo = b.t > DOWN.hold ? 12 : b.lean // holds, then the head bows
    leanRate = 2
  }
  b.lean += (leanTo - b.lean) * Math.min(1, dt * leanRate)
  b.crouch += (crouchTo - b.crouch) * Math.min(1, dt * leanRate)

  switch (b.state) {
    case 'hidden':
      break
    case 'falling': {
      b.vel += TUNE.gravity * dt
      b.pos.y -= b.vel * dt
      s.quake = Math.max(s.quake, 0.1)
      const k = 1 - Math.max(0, b.pos.y) / TUNE.dropHeight
      const r = 1 + k * 6
      Transform.getMutable(shadow).scale = V(r, 0.005, r)
      if (b.pos.y <= 0) {
        b.pos.y = 0
        b.squash = 0.25
        s.quake = 1
        fire(impactSfx, 0.8)
        fire(bgm)
        musicOn = true
        s.fightT = 0 // the clock on the victory screen starts now
        s.taken = 0
        s.weak = 0
        s.specials = 0
        burst(b.pos, 32, 8)
        dust(b.pos, 24)
        hide(shadow)
        b.state = 'idle'
        b.wait = 1.8 // let them take it in
        s.flow = 'fight'
        s.flowT = 0
        s.introT = 7
      }
      break
    }
    case 'idle':
      approach(b.fistL, REST.fistL, 6, dt)
      approach(b.fistR, REST.fistR, 6, dt)
      approach(b.footL, REST.footL, 8, dt)
      approach(b.footR, REST.footR, 8, dt)
      if (p !== null && fighting) {
        turnToward(p, 2, dt)
        b.wait -= dt
        if (b.wait <= 0) begin(pick(flatDist(p, b.pos)))
      }
      break
    case 'walk': {
      if (p === null || !fighting) {
        b.state = 'idle'
        break
      }
      turnToward(p, 2.5, dt)
      const d = flatDist(p, b.pos)
      const before = Math.sin(b.walkPhase)
      b.walkPhase += dt * 3.2
      const sw = Math.sin(b.walkPhase)
      if (Math.sign(before) !== Math.sign(sw)) s.quake = Math.max(s.quake, 0.12) // footfall
      b.footL = V(REST.footL.x, Math.max(0, Math.cos(b.walkPhase)) * 0.7, sw * 1.3)
      b.footR = V(REST.footR.x, Math.max(0, -Math.cos(b.walkPhase)) * 0.7, -sw * 1.3)
      b.fistL = V(REST.fistL.x, REST.fistL.y, -sw * 1.2)
      b.fistR = V(REST.fistR.x, REST.fistR.y, sw * 1.2)
      const fwd = Vector3.rotate(Vector3.Forward(), Quaternion.fromEulerDegrees(0, b.yaw, 0))
      b.pos.x += fwd.x * TUNE.walkSpeed * dt
      b.pos.z += fwd.z * TUNE.walkSpeed * dt
      if (d < TUNE.closeRange + 1 || b.t > 5) begin(pick(Math.min(d, TUNE.farRange)))
      break
    }
    case 'stomp': {
      const spot = V(FOOT_R.x, 0, 2.4)
      if (b.phase === 'tele') {
        if (p !== null) turnToward(p, 1.5, dt)
        approach(b.footR, V(FOOT_R.x, 3.2, 1.9), 7, dt)
        showWarn(toWorld(spot), TUNE.stomp.crushR)
        whoosh(0.3, 0.75)
      } else if (b.phase === 'strike') {
        approach(b.footR, spot, 30, dt)
      } else {
        approach(b.footR, REST.footR, 4, dt)
      }
      if (b.t >= phaseTime()) {
        if (b.phase === 'strike') {
          b.footR = Vector3.clone(spot)
          const at = toWorld(spot)
          impactAt(at, 0.7)
          dust(at, 10)
          if (b.stage >= 2 && fighting) dropRocks(p)
          hide(warn)
          // a jump clears the foot too: the tip says jump, so near the giant the jump has to work as well
          if (p !== null && flatDist(p, at) < TUNE.stomp.crushR && airHeight() < TUNE.stomp.clearHeight) hurt(at)
          b.waveOn = true
          b.waveAt = V(at.x, 0, at.z)
          b.waveR = 1
          b.waveHit = false
        }
        nextPhase()
      }
      break
    }
    case 'sweep': {
      if (b.phase === 'tele') {
        if (p !== null) turnToward(p, 1.5, dt)
        approach(b.fistR, V(4.2, 2.2, -3.4), 6, dt)
        showWarn(b.pos, TUNE.sweep.radius)
        whoosh(0.1, 1.0)
      } else if (b.phase === 'strike') {
        const k = b.t / TUNE.sweep.strike
        b.spin = -360 * (k * k * (3 - 2 * k))
        approach(b.fistR, V(5.6, 0.9, 0.6), 25, dt)
        if (!b.hitDone && p !== null && flatDist(p, b.pos) < TUNE.sweep.radius && grounded()) {
          b.hitDone = true
          hurt(b.pos)
        }
      } else if (b.t < TUNE.sweep.recover - 0.5) {
        // overbalanced: the fist rests on the ground — an opening
        approach(b.fistR, V(5.2, 0.7, 1.5), 8, dt)
      } else {
        approach(b.fistR, REST.fistR, 5, dt)
      }
      if (b.t >= phaseTime()) {
        if (b.phase === 'strike') {
          b.spin = 0
          hide(warn)
          s.quake = Math.max(s.quake, 0.3)
        }
        nextPhase()
      }
      break
    }
    case 'slam': {
      // the axe chop: overhead, then the axe head comes down on a ground point (world)
      const ground = flatWorld(V(b.target.x, 0.6, b.target.z))
      const overhead = V(1.3, 9.4, -0.8)
      const top = V(1.1, 10.4, -2.0) // higher and further back: the hold
      if (b.phase === 'tele') {
        const hold = TUNE.slam.hold * speed()
        if (b.t < phaseTime() - hold) {
          if (p !== null) {
            turnToward(p, 2, dt)
            b.target = V(SHO_R.x, 0.6, Math.max(3.5, Math.min(5.2, flatDist(p, b.pos))))
          }
          approach(b.fistR, overhead, 3.5, dt) // heavy: it comes up slowly
        } else {
          // aim locked; the axe creeps up the last bit and shakes with the strain
          approach(b.fistR, top, 3, dt)
          const shake = 0.06 * Math.sin(b.t * 55)
          b.fistR = V(b.fistR.x + shake, b.fistR.y, b.fistR.z)
          s.quake = Math.max(s.quake, 0.06)
        }
        slamFrom = Vector3.clone(b.fistR)
        showWarn(flatWorld(V(b.target.x, 0, b.target.z)), TUNE.slam.radius)
        whoosh(0.35, 0.85)
      } else if (b.phase === 'strike') {
        const k = Math.min(1, b.t / TUNE.slam.strike)
        b.fistR = Vector3.lerp(slamFrom, fromWorld(ground), k * k * k) // slow off the top, then all at once
      } else if (b.t > TUNE.slam.recover - 0.5) {
        approach(b.fistR, REST.fistR, 6, dt)
      } else {
        b.fistR = fromWorld(ground) // the axe stays in the ground
      }
      if (b.t >= phaseTime()) {
        if (b.phase === 'strike') {
          b.fistR = fromWorld(ground)
          const at = V(ground.x, 0, ground.z)
          impactAt(at, 1)
          fire(attackSfx, 0.8) // lower than the other blows (impactAt's pitch sounded light)
          fire(slamSfx, 1.15)
          b.squash = 0.12 // the whole body sags into the blow
          hitStop = SLAM_HIT_STOP
          dust(at, 14)
          burst(at, 22, 7)
          hide(warn)
          if (p !== null && flatDist(p, at) < TUNE.slam.radius) hurt(at)
        }
        nextPhase()
      }
      break
    }
    case 'kneel': {
      const rising = b.t > b.kneelTime - 0.6
      b.kneel += ((rising ? 0 : 1) - b.kneel) * Math.min(1, dt * (rising ? 4 : 7))
      // hands on the ground in front of it
      const handY = 0.7 + b.kneelDepth * b.kneel
      approach(b.fistL, V(-2.4, handY, 3), 8, dt)
      approach(b.fistR, V(2.4, handY + 1, 3), 8, dt) // the axe head rests on the ground, not in it
      approach(b.footL, REST.footL, 8, dt)
      approach(b.footR, REST.footR, 8, dt)
      if (b.t >= b.kneelTime) {
        if (b.broken > b.stage) {
          b.stage = b.broken
          banner(b.stage === 1 ? 'IT GETS FASTER' : 'IT IS FURIOUS')
        }
        b.state = 'idle'
        b.wait = 0.6
      }
      break
    }
    case 'down': {
      // the death, in three beats: the last hit holds it, it sinks to its knees, it falls on its face
      b.spin = 0
      b.kneelDepth = 2.2
      const handY = 0.7 + b.kneelDepth * b.kneel
      if (b.t < DOWN.hold) {
        // hit-stop: everything holds, only the stone trembles
        b.squash = 0.04 * Math.sin(b.t * 70)
        s.quake = Math.max(s.quake, 0.35)
      } else if (b.t < DOWN.hold + DOWN.knees) {
        b.kneel += (1 - b.kneel) * Math.min(1, dt * 2.2)
        approach(b.fistL, V(-2.3, handY - 0.2, 0.8), 3, dt) // arms hang
        approach(b.fistR, V(2.8, handY + 0.6, 1.8), 3, dt) // the axe slips to the ground
        if (!b.hitDone && b.kneel > 0.85) {
          b.hitDone = true // knees hit the ground
          s.quake = Math.max(s.quake, 0.7)
          fire(impactSfx, 0.75)
          dust(b.pos, 12)
        }
      } else {
        const k = Math.min(1, (b.t - DOWN.hold - DOWN.knees) / DOWN.fall)
        if (!fallStarted) {
          fallStarted = true
          fire(collapseSfx) // its crash is DOWN.fall seconds in, right as the body lands (synth.py collapse2)
          console.log('[SFX] collapse')
        }
        b.pitch = 68 * k * k // slow to start, then it goes all at once
        approach(b.fistL, V(-2.6, handY, 3), 2, dt)
        approach(b.fistR, V(3, handY + 0.6, 3.4), 2, dt)
        if (!fell && k >= 1) {
          fell = true
          s.quake = 1
          fire(zunSfx) // ZUN: the end has to feel heavy
          winIn = WIN_GONG_DELAY
          const at = flatWorld(V(0, 0, 5))
          burst(at, 32, 9)
          dust(at, 24)
          s.flow = 'won'
          s.flowT = 0
          s.message = 'GAME CLEAR' // painted in the picture; kept for logs
          s.canRetry = false
        }
      }
      if (winIn > 0) {
        winIn -= dt
        if (winIn <= 0) fire(winSfx)
      }
      if (fell && b.pos.y > -4) {
        // the stone sinks back into the earth it came from
        b.pos.y -= dt * 0.7
        s.quake = Math.max(s.quake, 0.15)
        if (Math.random() < dt * 4) burst(flatWorld(V((Math.random() - 0.5) * 4, 0, 1 + Math.random() * 5)), 4, 3)
      }
      break
    }
  }

  // shockwave from a stomp: a ring you have to jump
  if (b.waveOn) {
    b.waveR += TUNE.stomp.waveSpeed * dt
    if (b.waveR > TUNE.stomp.waveMax) {
      b.waveOn = false
      for (const e of wave) hide(e)
    } else {
      const n = wave.length
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2
        const t = Transform.getMutable(wave[i])
        // stretched spheres laid along the ring, overlapping so it reads as one rolling wall
        const fade = 1 - b.waveR / TUNE.stomp.waveMax
        t.position = V(b.waveAt.x + Math.cos(a) * b.waveR, 0.25, b.waveAt.z + Math.sin(a) * b.waveR)
        t.rotation = Quaternion.fromEulerDegrees(0, (-a * 180) / Math.PI, 0)
        // puffy and soft: wide, low, swelling and thinning out as it spreads
        const puff = 1 + 0.25 * Math.sin(b.waveR * 2.3 + i * 1.7)
        t.scale = V(0.9 * puff, (0.9 * (0.4 + 0.6 * fade) + 0.2 * Math.sin(b.waveR * 3 + i)) * puff, ((Math.PI * 2 * b.waveR) / n) * 1.9)
      }
      if (!b.waveHit && p !== null && Math.abs(flatDist(p, b.waveAt) - b.waveR) < TUNE.stomp.waveBand) {
        b.waveHit = true
        if (airHeight() < TUNE.stomp.clearHeight) hurt(b.waveAt)
        else if (s.flow === 'fight') {
          s.gauge = Math.min(TUNE.gaugeMax, s.gauge + TUNE.gaugeJump) // cleared it in the air
          banner('NICE JUMP', 0.9)
        }
      }
    }
  }
}

function render(dt: number) {
  if (b.state === 'hidden') return
  b.squash *= Math.exp(-dt * 7)
  const breathe = b.state === 'idle' ? 0.01 * Math.sin(b.t * 2) : 0
  const bt = Transform.getMutable(body)
  bt.position = V(b.pos.x, b.pos.y - drop(), b.pos.z)
  bt.rotation = rot()
  bt.scale = V(1 + b.squash * 0.4, 1 - b.squash + breathe, 1 + b.squash * 0.4)

  const r = rot()
  pose(limbs.legL, toWorld(HIP_L), footWorld(b.footL), r)
  pose(limbs.legR, toWorld(HIP_R), footWorld(b.footR), r)
  pose(limbs.armL, toWorld(SHO_L), toWorld(b.fistL), r)
  b.axeAt = pose(limbs.armR, toWorld(SHO_R), toWorld(b.fistR), r)
  b.wristAt = Vector3.lerp(limbs.armR.midW, b.axeAt, WRIST)
  Transform.getMutable(collider).position = V(b.pos.x, b.pos.y + 3.5, b.pos.z)
  showMarker(dt)
  if (b.state === 'down') hide(collider)
  else Transform.getMutable(collider).scale = V(3.2, 7, 3.2)

  if (b.flash > 0) {
    b.flash -= dt
    const lit = b.flash > 0
    for (const e of parts) {
      Material.setPbrMaterial(e, {
        albedoColor: lit ? WHITE : SKIN,
        emissiveColor: Color3.create(1, 1, 1),
        emissiveIntensity: lit ? 2.5 : 0,
        roughness: 0.9,
        metallic: 0
      })
    }
  }
}

/** the weak-spot marker: an arrow bobbing over the axe arm while the axe is stuck (and over the head when it is down), a ring under it */
function showMarker(dt: number) {
  const spot = hitTargets().find((h) => h.what !== 'leg')
  if (!spot) {
    hide(marker)
    hide(markerRing)
    markerT = 0
    return
  }
  teach(spot.what)
  markerT += dt
  const pop = Math.min(1, markerT / 0.15) // grows in so it catches the eye
  const k = pop * (1 + 0.12 * Math.sin(markerT * 10))
  // over the arm and the head the arrow hangs above the spot; the foot has the leg above it,
  // so its arrow stands out in front, off to the side, pointing down at the toes
  const over = spot.what === 'foot' ? footWorld(V(b.footL.x - FOOT_MARK.side, 0, b.footL.z + FOOT_MARK.ahead)) : spot.at
  const lift = spot.what === 'head' ? 2.2 : spot.what === 'foot' ? FOOT_MARK.up : 1.4
  const t = Transform.getMutable(marker)
  t.position = V(over.x, over.y + lift + 0.25 * Math.abs(Math.sin(markerT * 5)), over.z)
  t.rotation = Quaternion.fromEulerDegrees(0, markerT * 120, 0)
  t.scale = V(k, k, k)
  const r = (spot.what === 'head' ? 3 : 2.2) * (0.9 + 0.1 * Math.sin(markerT * 8))
  const ring = Transform.getMutable(markerRing)
  ring.position = V(spot.at.x, 0.05, spot.at.z)
  ring.scale = V(r * pop, 0.01, r * pop)
}
