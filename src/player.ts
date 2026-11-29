import { Entity, InputModifier, Transform, engine } from '@dcl/sdk/ecs'
import { Vector3 } from '@dcl/sdk/math'
import { movePlayerTo } from '~system/RestrictedActions'
import { TUNE, s } from './state'
import { fire, sound } from './util'

/**
 * The player's side of the fight: hearts, being hit, knockback, dying.
 * "Grounded" is guessed from the avatar's height: we remember the lowest
 * recent height and call anything well above it a jump.
 */
let groundY = 1e9
let hurtSfx: Entity

export function initPlayer() {
  hurtSfx = sound('assets/audio/thump.mp3', 1)
}

export function playerPos(): Vector3 | null {
  const t = Transform.getOrNull(engine.PlayerEntity)
  return t === null ? null : t.position
}

export function trackGround(dt: number) {
  const p = playerPos()
  if (p === null) return
  if (p.y < groundY) groundY = p.y
  else groundY += (p.y - groundY) * Math.min(1, dt * 0.4)
}

export function grounded() {
  return airHeight() < 0.35
}

/** metres above the ground the player is (0 when standing) */
export function airHeight() {
  const p = playerPos()
  return p === null ? 0 : Math.max(0, p.y - groundY)
}

/** seconds the red flash and the hearts' shake last after a hit */
export const HURT_FLASH = 0.8

export function hurt(from: Vector3) {
  if (s.invuln > 0 || s.flow !== 'fight') return
  const p = playerPos()
  if (p === null) return
  s.hearts -= 1
  s.taken += 1
  s.invuln = TUNE.invuln
  s.hurtFlash = HURT_FLASH
  s.quake = Math.max(s.quake, 0.3)
  fire(hurtSfx, 0.75)
  // shove the player away from whatever hit them
  let dx = p.x - from.x
  let dz = p.z - from.z
  const len = Math.sqrt(dx * dx + dz * dz) || 1
  dx /= len
  dz /= len
  const to = Vector3.create(clamp(p.x + dx * TUNE.knockback, 1, 63), p.y, clamp(p.z + dz * TUNE.knockback, 1, 63))
  if (s.hearts <= 0) {
    // the last hit: no shove, the moment holds (index.ts freezes the giant; GAME OVER comes after TUNE.deathBeat)
    s.quake = Math.max(s.quake, 0.6)
    s.flow = 'dead'
    s.flowT = 0
    s.message = 'GAME OVER'
    s.canRetry = false
    InputModifier.createOrReplace(engine.PlayerEntity, { mode: InputModifier.Mode.Standard({ disableAll: true }) })
    return
  }
  void movePlayerTo({ newRelativePosition: to })
}

export function updatePlayer(dt: number) {
  trackGround(dt)
  if (s.invuln > 0) s.invuln -= dt
  if (s.hurtFlash > 0) s.hurtFlash -= dt
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
}
