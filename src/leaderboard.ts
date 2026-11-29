import { ColliderLayer, Entity, Font, GltfContainer, MeshCollider, Schemas, TextShape, Transform, engine } from '@dcl/sdk/ecs'
import { Color4, Quaternion, Vector3 } from '@dcl/sdk/math'
import { isServer, registerMessages, syncEntity } from '@dcl/sdk/network'
import { AUTH_SERVER_PEER_ID } from '@dcl/sdk/network/message-bus-sync'
import { getPlayer } from '@dcl/sdk/src/players'
import { Storage } from '@dcl/sdk/server'

/**
 * The leaderboard on the champions' stone, the black slab against the west cliff.
 * Points (higher is better) = BOARD.base, minus perSecond for each second of clear time (giant lands -> giant falls)
 * and perHitTaken for each hit you took, plus perWeak for each sword hit on a weak spot and perSpecial for each
 * special move that landed. Never below 0. The server works the points out itself from the four counts.
 * Each wallet keeps only its best score. The top SIZE are shown.
 *
 * The scene's authoritative server (Decentraland hosts it, @dcl/sdk auth-server) holds the board:
 * a player who wins sends their four counts, the server works out the points and ranks them, saves the board to Storage
 * and syncs it to everyone as one JSON string. The client can't be checked for honesty, so the
 * server only throws out counts that can't happen and repeat sends.
 */
export const BOARD = {
  size: 10,
  base: 10000,
  perSecond: -20,
  perHitTaken: -300,
  perWeak: 100,
  perSpecial: 500,
  minTime: 15, // a clear faster than this is not possible
  maxHits: 5, // six hearts: a sixth hit is GAME OVER
  maxWeak: 80, // the giant's 960 HP is 32 weak hits at x3; with room to spare
  maxSpecials: 20,
  nameLength: 14,
  cooldown: 20 // seconds between two scores from one wallet
}
const STORAGE_KEY = 'board2' // 'board' held the old time-based scores
const SYNC_ID = 1 // the board entity's id on every client (must be under 8001)

export type Entry = { address: string; name: string; time: number; hits: number; weak: number; specials: number; points: number }

export const Board = engine.defineComponent('swordtest:Board', { json: Schemas.String })

export const room = registerMessages({
  // client -> server: I won
  score: Schemas.Map({ time: Schemas.Number, hits: Schemas.Int, weak: Schemas.Int, specials: Schemas.Int, name: Schemas.String }),
  // server -> that client: where it put you (0 = not in the top SIZE), and your best before this one (-1 = first win)
  ranked: Schemas.Map({ rank: Schemas.Int, points: Schemas.Number, best: Schemas.Number, prev: Schemas.Number })
})

export function points(time: number, hits: number, weak: number, specials: number) {
  const p = BOARD.base + BOARD.perSecond * time + BOARD.perHitTaken * hits + BOARD.perWeak * weak + BOARD.perSpecial * specials
  return Math.max(0, Math.round(p))
}

/** 10600 -> "10,600" */
export function pts(n: number) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 83.4 -> "1:23.4" */
export function clock1(t: number) {
  const m = Math.floor(t / 60)
  const sec = t - m * 60
  return `${m}:${sec < 10 ? '0' : ''}${sec.toFixed(1)}`
}

// ================================================================== server
const best = new Map<string, Entry>()
const lastSent = new Map<string, number>()
let boardEntity: Entity

/** Sync and the message handler go up first; the saved board is read back afterwards. */
export function initServer() {
  console.log('[SERVER] leaderboard starting')
  boardEntity = engine.addEntity()
  Board.create(boardEntity, { json: '[]' })
  syncEntity(boardEntity, [Board.componentId], SYNC_ID)
  Board.validateBeforeChange((v) => v.senderAddress === AUTH_SERVER_PEER_ID)

  room.onMessage('score', (data, context) => {
    if (!context) return
    const address = context.from.toLowerCase()
    const now = Date.now()
    if (now - (lastSent.get(address) ?? 0) < BOARD.cooldown * 1000) return
    lastSent.set(address, now)
    const time = Math.round(data.time * 10) / 10
    const hits = Math.round(data.hits)
    const weak = Math.round(data.weak)
    const specials = Math.round(data.specials)
    const ok =
      time >= BOARD.minTime && time < 3600 &&
      hits >= 0 && hits <= BOARD.maxHits &&
      weak >= 0 && weak <= BOARD.maxWeak &&
      specials >= 0 && specials <= BOARD.maxSpecials
    if (!ok) {
      console.log('[SERVER] score thrown out', address, time, hits, weak, specials)
      return
    }
    const name = cleanName(data.name) || short(address)
    const entry: Entry = { address, name, time, hits, weak, specials, points: points(time, hits, weak, specials) }
    const old = best.get(address)
    const prev = old ? old.points : -1
    if (!old || entry.points > old.points) best.set(address, entry)
    else if (old.name !== name) old.name = name
    publish()
    void save()
    const top = ranking()
    const rank = top.findIndex((e) => e.address === address) + 1
    void room.send('ranked', { rank: rank <= BOARD.size ? rank : 0, points: entry.points, best: best.get(address)!.points, prev }, { to: [context.from] })
  })

  void restore()
}

function ranking(): Entry[] {
  return [...best.values()].sort((a, b) => b.points - a.points || a.time - b.time)
}

function publish() {
  const board = Board.getMutableOrNull(boardEntity)
  if (!board) return
  board.json = JSON.stringify(ranking().slice(0, BOARD.size).map(({ address, ...rest }) => ({ address: short(address), ...rest })))
}

async function save() {
  try {
    // keep more than are shown, so someone pushed off the top 10 can come back with their old best
    const ok = await Storage.set(STORAGE_KEY, JSON.stringify(ranking().slice(0, 200)))
    if (!ok) console.log('[SERVER] board save failed')
  } catch (e) {
    console.log('[SERVER] board save error', e)
  }
}

/** The key does not exist the first time: make it, or the read never answers. */
async function restore() {
  try {
    const raw = await Storage.get<string>(STORAGE_KEY)
    if (raw === null || raw === undefined || raw === '') {
      const ok = await Storage.set(STORAGE_KEY, '[]')
      console.log('[SERVER] no board saved yet, made an empty one:', ok)
      return
    }
    const list = JSON.parse(raw)
    if (!Array.isArray(list)) return
    for (const e of list as Entry[]) {
      if (!e || typeof e.address !== 'string' || typeof e.points !== 'number') continue
      const now = best.get(e.address)
      if (!now || e.points > now.points) best.set(e.address, e)
    }
    publish()
    console.log('[SERVER] board restored,', best.size, 'players')
  } catch (e) {
    console.log('[SERVER] board read error', e)
  }
}

function cleanName(raw: string) {
  const s = (raw || '').replace(/[\r\n\t]/g, ' ').trim()
  return s.length > BOARD.nameLength ? s.slice(0, BOARD.nameLength) : s
}

function short(address: string) {
  return address.length > 10 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address
}

// ================================================================== client
/**
 * The champions' stone: a huge slab leaning back against the west cliff, beyond the sword on the left,
 * so you see it from the start and over the giant's shoulder in the fight. Its face looks toward the road.
 */
const TABLET = {
  // the west cliff (src/cave.ts, x 6.5, scale ~2.3) reaches out to about x 12.6 at most, so the base stands
  // just clear of it and the top, leaning back, rests in it
  at: Vector3.create(14, 0, 36),
  yaw: -52.1, // face turned to the road at about (32, 22)
  lean: 12, // degrees back, onto the cliff
  size: Vector3.create(11, 16, 2.6) // slab_black.glb is a 1 m box, bottom centre origin
}
let title: Entity
let list: Entity
let shown = ''
let lines: string[] = []

/** the board as text lines, for the win screen */
export function boardLines() {
  return lines
}

export function buildTablet() {
  const tilt = Quaternion.multiply(Quaternion.fromEulerDegrees(0, TABLET.yaw, 0), Quaternion.fromEulerDegrees(TABLET.lean, 0, 0))
  const stone = engine.addEntity()
  Transform.create(stone, { position: TABLET.at, rotation: tilt, scale: TABLET.size })
  GltfContainer.create(stone, {
    src: 'assets/models/props/slab_black.glb', // rock_stand.glb with its colour multiplied down to near black
    visibleMeshesCollisionMask: ColliderLayer.CL_NONE,
    invisibleMeshesCollisionMask: ColliderLayer.CL_NONE
  })
  const block = engine.addEntity() // you bump into it rather than walk through (size relative to the scaled stone)
  Transform.create(block, { parent: stone, position: Vector3.create(0, 0.475, 0), scale: Vector3.create(0.85, 0.95, 0.8) })
  MeshCollider.setBox(block)

  // the words lie on the slab's face, leaning with it. TextShape reads from its -z side; the face is 1 m out.
  const face = engine.addEntity()
  Transform.create(face, { position: TABLET.at, rotation: tilt })
  // measured on the model: its face (-z) is 0.4-0.44 of its depth out, a little off centre sideways
  const front = -(TABLET.size.z * 0.5) - 0.05
  title = engine.addEntity()
  // the boulder narrows towards the top, so the title goes on two lines, well below the top
  Transform.create(title, { parent: face, position: Vector3.create(TABLET.size.x * 0.035, TABLET.size.y * 0.7, front) })
  TextShape.create(title, {
    text: 'THEY FELLED\nGARAN',
    font: Font.F_SERIF,
    fontSize: 7,
    textColor: Color4.create(1, 0.78, 0.3, 1),
    outlineWidth: 0.2,
    outlineColor: Color4.create(0.1, 0.06, 0.02, 1)
  })
  list = engine.addEntity()
  Transform.create(list, { parent: face, position: Vector3.create(-TABLET.size.x * 0.06, TABLET.size.y * 0.38, front) })
  TextShape.create(list, {
    text: '',
    font: Font.F_MONOSPACE,
    fontSize: 4.2,
    textColor: Color4.create(0.97, 0.92, 0.82, 1),
    outlineWidth: 0.16,
    outlineColor: Color4.create(0.05, 0.04, 0.03, 1),
    lineSpacing: 0.2
  })
  setList('The stone is bare.\nBe the first.')
}

function setList(text: string) {
  if (text === shown) return
  shown = text
  TextShape.getMutable(list).text = text
}

/** every frame on the client: redraw the tablet when the synced board changes */
export function updateTablet() {
  for (const [, board] of engine.getEntitiesWith(Board)) {
    let entries: Entry[] = []
    try {
      entries = JSON.parse(board.json)
    } catch (e) {
      return
    }
    if (entries.length === 0) {
      lines = []
      setList('The stone is bare.\nBe the first.')
      return
    }
    lines = entries.map((e, i) => {
      const r = `${i + 1}`.padStart(2)
      const n = e.name.slice(0, BOARD.nameLength).padEnd(BOARD.nameLength)
      return `${r}  ${n} ${pts(e.points).padStart(7)}`
    })
    setList(lines.join('\n'))
    return
  }
}

let onRanked: ((rank: number, points: number, best: number, prev: number) => void) | null = null

/** the win screen asks where you landed */
export function listenRanked(cb: (rank: number, points: number, best: number, prev: number) => void) {
  onRanked = cb
}

room.onMessage('ranked', (data) => {
  if (onRanked) onRanked(data.rank, data.points, data.best, data.prev)
})

export function sendScore(time: number, hits: number, weak: number, specials: number) {
  const name = getPlayer()?.name ?? ''
  void room.send('score', { time, hits, weak, specials, name })
}

export { isServer }
