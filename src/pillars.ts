import { Billboard, BillboardMode, Entity, Font, GltfContainer, TextShape, Transform, engine } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'
import { playerPos } from './player'
import { TUNE, s } from './state'
import { box, burst, dust, fire, flatDist, glow, hide, modelProp, sound } from './util'

/**
 * The pillars along the road. The whole ones break after PILLAR.hits sword hits and leave a heart
 * on the ground; walking over it gives back one heart (only when you are missing one, so it waits for you).
 * A retry puts the pillars back up.
 */
const PILLAR = { hits: 3, reach: 2.8, pickup: 1.4 }
const PROPS = 'assets/models/props/'
const AT: [number, number][] = [[27, 23], [37, 23], [27, 27], [37, 27], [27, 31], [37, 31]]

type Pillar = { e: Entity; collider: Entity; at: Vector3; whole: boolean; hp: number; heart: Entity; ring: Entity; heartOn: boolean }
const pillars: Pillar[] = []
let crackSfx: Entity
let chipSfx: Entity
let healSfx: Entity
let t = 0

export function buildPillars() {
  AT.forEach(([x, z], i) => {
    const whole = (i + Math.floor(i / 2)) % 2 === 0 // whole and broken, alternating down both sides
    const at = Vector3.create(x, 0, z)
    const p = modelProp(PROPS + (whole ? 'pillar_whole.glb' : 'pillar_broken.glb'), at, Vector3.create(1, 1, 1), (i * 47) % 360, Vector3.create(1, whole ? 4.5 : 3, 1))
    // the heart it leaves: towards the road, so you pick it up on the way
    const side = x < 32 ? 1.3 : -1.3
    const heart = engine.addEntity()
    Transform.create(heart, { position: Vector3.create(x + side, -10, z), scale: Vector3.Zero() })
    TextShape.create(heart, { text: '♥', font: Font.F_SANS_SERIF, fontSize: 9, textColor: Color4.create(1, 0.18, 0.15, 1), outlineWidth: 0.25, outlineColor: Color4.create(0.35, 0, 0, 1) })
    Billboard.create(heart, { billboardMode: BillboardMode.BM_Y })
    const ring = box(undefined, Vector3.create(x + side, -10, z), Vector3.Zero(), Color4.White(), 'cylinder')
    glow(ring, Color4.create(1, 0.2, 0.15, 0.35), 1.4)
    pillars.push({ e: p.e, collider: p.collider, at, whole, hp: whole ? PILLAR.hits : 0, heart, ring, heartOn: false })
  })
  crackSfx = sound('assets/audio/crack.mp3', 1)
  chipSfx = sound('assets/audio/thump.mp3', 0.7)
  healSfx = sound('assets/audio/heal.mp3', 0.9)
}

/** a sword swing that hit nothing on the giant: does it hit a whole pillar? */
export function hitPillar(from: Vector3, facing: number): boolean {
  for (const p of pillars) {
    if (p.hp <= 0) continue
    const dist = flatDist(from, p.at)
    const to = (Math.atan2(p.at.x - from.x, p.at.z - from.z) * 180) / Math.PI
    const off = Math.abs(((((to - facing) % 360) + 540) % 360) - 180)
    if (dist > PILLAR.reach || off > TUNE.arcDeg) continue
    p.hp -= 1
    const chipAt = Vector3.create(p.at.x, 1.4, p.at.z)
    if (p.hp > 0) {
      fire(chipSfx, 1.3 + Math.random() * 0.2)
      burst(chipAt, 5, 3)
      s.quake = Math.max(s.quake, 0.08)
      return true
    }
    // it breaks: the top falls away, the broken model stays, a heart drops out
    fire(crackSfx)
    burst(chipAt, 18, 6)
    dust(p.at, 6)
    s.quake = Math.max(s.quake, 0.35)
    GltfContainer.getMutable(p.e).src = PROPS + 'pillar_broken.glb'
    Transform.getMutable(p.collider).scale = Vector3.create(1, 3, 1)
    Transform.getMutable(p.collider).position = Vector3.create(0, 1.5, 0)
    p.heartOn = true
    return true
  }
  return false
}

export function updatePillars(dt: number) {
  t += dt
  const me = playerPos()
  for (const p of pillars) {
    if (!p.heartOn) continue
    const h = Transform.getMutable(p.heart)
    const k = 1 + 0.1 * Math.sin(t * 5)
    h.position = Vector3.create(h.position.x, 1.1 + 0.2 * Math.sin(t * 2.5), h.position.z)
    h.scale = Vector3.create(k, k, k)
    const r = Transform.getMutable(p.ring)
    r.position = Vector3.create(h.position.x, 0.05, h.position.z)
    const d = 1.6 * k
    r.scale = Vector3.create(d, 0.01, d)
    if (me !== null && s.hearts < TUNE.hearts && s.hearts > 0 && flatDist(me, h.position) < PILLAR.pickup) {
      s.hearts += 1
      p.heartOn = false
      hide(p.heart)
      hide(p.ring)
      fire(healSfx)
      s.banner = '+1 ♥'
      s.bannerT = 1.2
    }
  }
}

/** after a retry: the pillars stand again and any heart left lying is gone */
export function resetPillars() {
  for (const p of pillars) {
    p.heartOn = false
    hide(p.heart)
    hide(p.ring)
    if (!p.whole) continue
    p.hp = PILLAR.hits
    GltfContainer.getMutable(p.e).src = PROPS + 'pillar_whole.glb'
    Transform.getMutable(p.collider).scale = Vector3.create(1, 4.5, 1)
    Transform.getMutable(p.collider).position = Vector3.create(0, 2.25, 0)
  }
}
