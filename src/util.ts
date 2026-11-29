import { AudioSource, ColliderLayer, Entity, GltfContainer, Material, MaterialTransparencyMode, MeshCollider, MeshRenderer, Transform, engine } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { s } from './state'

export const DIRT = Color4.create(0.4, 0.3, 0.2, 1)
export const STONE = Color4.create(0.36, 0.34, 0.33, 1)

export function box(parent: Entity | undefined, pos: Vector3, scale: Vector3, color: Color4, shape: 'box' | 'sphere' | 'cylinder' = 'box') {
  const e = engine.addEntity()
  Transform.create(e, { position: pos, scale, parent })
  if (shape === 'box') MeshRenderer.setBox(e)
  else if (shape === 'sphere') MeshRenderer.setSphere(e)
  else MeshRenderer.setCylinder(e)
  Material.setPbrMaterial(e, { albedoColor: color, roughness: 0.9, metallic: 0 })
  return e
}

export function glow(e: Entity, color: Color4, intensity: number) {
  Material.setPbrMaterial(e, {
    albedoColor: color,
    emissiveColor: Color3.create(color.r, color.g, color.b),
    emissiveIntensity: intensity,
    transparencyMode: color.a < 1 ? MaterialTransparencyMode.MTM_ALPHA_BLEND : MaterialTransparencyMode.MTM_OPAQUE
  })
}

export function hide(e: Entity) {
  Transform.getMutable(e).scale = Vector3.Zero()
}

/** Stretch a box between two world points (its local z runs from a to b). */
export function segment(e: Entity, a: Vector3, b: Vector3, w: number, d: number) {
  const dir = Vector3.subtract(b, a)
  const len = Math.max(0.01, Vector3.length(dir))
  const fwd = Vector3.scale(dir, 1 / len)
  const up = Math.abs(fwd.y) > 0.95 ? Vector3.Forward() : Vector3.Up()
  const t = Transform.getMutable(e)
  t.position = Vector3.lerp(a, b, 0.5)
  t.rotation = Quaternion.lookRotation(fwd, up)
  t.scale = Vector3.create(w, d, len)
}

export function sound(src: string, volume: number, loop = false) {
  const e = engine.addEntity()
  // parented to the player. global: the same loudness wherever the camera is (a 3D sound at the avatar got
  // quieter or dropped out as the third-person camera pulled back)
  Transform.create(e, { position: Vector3.create(0, 1, 0), parent: engine.PlayerEntity })
  AudioSource.create(e, { audioClipUrl: src, playing: false, loop, volume, global: true, pitch: 1 })
  return e
}

/**
 * Play from the start. createOrReplace always sends the component again: setting the same values through
 * getMutable (a sound fired twice at the same pitch) did not restart it, so a sound played only some of the time.
 * This is what AudioSource.playSound does in the SDK.
 */
export function fire(e: Entity, pitch = 1) {
  const a = AudioSource.get(e)
  AudioSource.createOrReplace(e, { ...a, pitch, currentTime: 0, playing: true })
}

export function stop(e: Entity) {
  AudioSource.getMutable(e).playing = false
}

export function flatDist(a: Vector3, b: Vector3) {
  const dx = a.x - b.x
  const dz = a.z - b.z
  return Math.sqrt(dx * dx + dz * dz)
}

// ------------------------------------------------------------------ effects: shaking props, flying dirt, dust ring
const props: { e: Entity; base: Vector3; phase: number; yaw: number }[] = []
const debris: { e: Entity; v: Vector3; t: number; spin: Vector3; rot: Vector3 }[] = []
let nextDebris = 0
let dustRing: Entity
let dustT = 0
let dustMax = 0
let time = 0

export function prop(pos: Vector3, size: Vector3, color: Color4) {
  const base = Vector3.create(pos.x, size.y / 2, pos.z)
  const e = box(undefined, base, size, color)
  MeshCollider.setBox(e)
  props.push({ e, base, phase: Math.random() * 10, yaw: 0 })
}

/**
 * A prop from a model whose origin is its bottom centre (assets/models/props/*.glb), so it
 * shakes with the others. `scale` is applied to the model as it is; an invisible box
 * (`collider`, in the model's own units, bottom at 0) stops you walking through it.
 */
export function modelProp(src: string, pos: Vector3, scale: Vector3, yaw: number, collider: Vector3) {
  const base = Vector3.create(pos.x, 0, pos.z)
  const e = engine.addEntity()
  Transform.create(e, { position: base, scale, rotation: Quaternion.fromEulerDegrees(0, yaw, 0) })
  GltfContainer.create(e, { src })
  const c = engine.addEntity()
  Transform.create(c, { parent: e, position: Vector3.create(0, collider.y / 2, 0), scale: collider })
  MeshCollider.setBox(c)
  props.push({ e, base, phase: Math.random() * 10, yaw })
  return { e, collider: c }
}

export function initFx() {
  // flying debris: little chips of the same rock (assets/models/props/rock_chip.glb, ~110 faces)
  for (let i = 0; i < 32; i++) {
    const e = engine.addEntity()
    Transform.create(e, { position: Vector3.create(0, -5, 0), scale: Vector3.Zero() })
    GltfContainer.create(e, { src: 'assets/models/props/rock_chip.glb', visibleMeshesCollisionMask: ColliderLayer.CL_NONE, invisibleMeshesCollisionMask: ColliderLayer.CL_NONE })
    debris.push({ e, v: Vector3.Zero(), t: 0, spin: Vector3.Zero(), rot: Vector3.Zero() })
  }
  dustRing = box(undefined, Vector3.create(0, 0.08, 0), Vector3.Zero(), DIRT, 'cylinder')
}

export function burst(at: Vector3, count: number, speed: number) {
  for (let i = 0; i < count; i++) {
    const d = debris[nextDebris]
    nextDebris = (nextDebris + 1) % debris.length
    const a = Math.random() * Math.PI * 2
    const out = speed * (0.4 + Math.random() * 0.6)
    d.v = Vector3.create(Math.cos(a) * out, speed * (0.8 + Math.random() * 0.8), Math.sin(a) * out)
    d.t = 1.6
    d.spin = Vector3.create((Math.random() - 0.5) * 900, (Math.random() - 0.5) * 900, (Math.random() - 0.5) * 900)
    d.rot = Vector3.create(Math.random() * 360, Math.random() * 360, Math.random() * 360)
    const sz = 0.12 + Math.random() * 0.28
    const t = Transform.getMutable(d.e)
    t.position = Vector3.create(at.x + Math.cos(a) * 0.5, at.y + 0.15, at.z + Math.sin(a) * 0.5)
    t.scale = Vector3.create(sz, sz, sz)
  }
}

export function dust(at: Vector3, maxRadius: number) {
  Transform.getMutable(dustRing).position = Vector3.create(at.x, 0.08, at.z)
  dustT = 0.9
  dustMax = maxRadius
}

export function updateFx(dt: number) {
  time += dt
  s.quake *= Math.exp(-dt * 2.2)
  if (s.quake < 0.002) s.quake = 0
  for (const p of props) {
    const a = s.quake
    const t = Transform.getMutable(p.e)
    const k = time * 38 + p.phase
    t.position = Vector3.create(p.base.x + Math.sin(k) * 0.08 * a, p.base.y + Math.abs(Math.sin(k * 1.3)) * 0.12 * a, p.base.z + Math.cos(k * 0.9) * 0.08 * a)
    t.rotation = Quaternion.fromEulerDegrees(Math.sin(k * 1.1) * 4 * a, p.yaw, Math.cos(k) * 4 * a)
  }
  if (dustT > 0) {
    dustT -= dt
    const k = 1 - Math.max(0, dustT) / 0.9
    const r = 2 + k * dustMax
    Transform.getMutable(dustRing).scale = Vector3.create(r, 0.2 * (1 - k), r)
    Material.setPbrMaterial(dustRing, {
      albedoColor: Color4.create(DIRT.r, DIRT.g, DIRT.b, 0.6 * (1 - k)),
      transparencyMode: MaterialTransparencyMode.MTM_ALPHA_BLEND
    })
    if (dustT <= 0) hide(dustRing)
  }
  for (const d of debris) {
    if (d.t <= 0) continue
    d.t -= dt
    d.v = Vector3.create(d.v.x, d.v.y - 14 * dt, d.v.z)
    const t = Transform.getMutable(d.e)
    let y = t.position.y + d.v.y * dt
    if (y < 0.05) {
      y = 0.05
      d.v = Vector3.create(d.v.x * 0.5, -d.v.y * 0.3, d.v.z * 0.5)
    }
    t.position = Vector3.create(t.position.x + d.v.x * dt, y, t.position.z + d.v.z * dt)
    const air = y > 0.06 ? 1 : 0.15 // tumbles in the air, barely once it lands
    d.rot = Vector3.create(d.rot.x + d.spin.x * dt * air, d.rot.y + d.spin.y * dt * air, d.rot.z + d.spin.z * dt * air)
    t.rotation = Quaternion.fromEulerDegrees(d.rot.x, d.rot.y, d.rot.z)
    if (d.t <= 0) t.scale = Vector3.Zero()
  }
}
