import { Color4 } from '@dcl/sdk/math'
import ReactEcs, { Button, Label, ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { TUNE } from './state'
import { openExternalUrl } from '~system/RestrictedActions'
import { getExplorerInformation } from '~system/Runtime'
import { boardLines, clock1, pts } from './leaderboard'
import { HURT_FLASH } from './player'

/**
 * HUD. The boss's health sits at the top, yours (hearts + special gauge) at the bottom
 * centre — the left edge is the mobile joystick and chat, the bottom right is the client's.
 */

/** Cut-in frames (1024x512), picked from the videos in design/ (see README). Times per frame are in TUNE. */
const CUTIN_FRAMES = [1, 2, 3, 4, 5, 6, 7].map((i) => `assets/cutin/pull_0${i}.jpg`)
const SPECIAL_FRAMES = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => `assets/cutin/special_0${i}.jpg`)
/** IM FELL English SC (OFL, third_party/im-fell-english-sc): names, banners and tips. Falls back to serif. */
const TITLE_FONT = 'assets/fonts/im-fell-english-sc.ttf'
const BOSS_NAME = 'GARAN' // the name carved by the sword (2026-11-29)
/** The GAME OVER picture (1024x512). Replace the PNG to swap in the real art. */
const DEFEAT_PIC = 'assets/cutin/gameover.png'
/** The GAME CLEAR picture (1024x512, words painted in), shown once the victory camera has gone round. */
const WIN_PIC = 'assets/cutin/gameclear.png'
const PRELOAD = [...CUTIN_FRAMES, ...SPECIAL_FRAMES, DEFEAT_PIC, WIN_PIC]

type HudState = {
  flow: string
  cutinFrame: number
  cutinSet: string
  bars: number
  hearts: number
  hp: number
  gauge: number
  hurtFlash: number
  paused: boolean
  banner: string
  bannerT: number
  introT: number
  message: string
  canRetry: boolean
  charge: number
  fightT: number
  taken: number
  points: number
  weak: number
  specials: number
  rank: number
  best: number
  prev: number
  flowT: number
}
let s: HudState
let onRetry: () => void = () => {}
let onPause: () => void = () => {}
let onSpecial: () => void = () => {}
/** on a phone: the UI is drawn on a wider virtual screen (so it comes out smaller), the keyboard hints are hidden and the SPECIAL button is bigger */
let mobile = false
/** the virtual screen on phones. The SDK's own phone default is 1600x720, which made this UI (laid out for 1920x1080) far too big; a 16:9 size would be replaced by that default, so this one is 20:9 */
const MOBILE_SCREEN = { virtualWidth: 2400, virtualHeight: 1080 }

/** which buttons the pointer is over (for the hover look) */
const hover: Record<string, boolean> = {}

/**
 * A button that looks pressable: rounded, a gold rim, a dark shadow under it, and it lifts and
 * brightens when the pointer is over it. Sizes may be px (on the 1920x1080 virtual screen) or vh.
 */
const Btn = (props: { id: string; label: string; onPress: () => void; w: number | `${number}vh`; h: number | `${number}vh`; font: number | `${number}vh`; top?: number | `${number}vh` }) => {
  const on = hover[props.id] === true
  return (
    <UiEntity uiTransform={{ width: props.w, height: props.h, margin: { top: props.top ?? 0 } }}>
      <UiEntity
        uiTransform={{ positionType: 'absolute', position: { top: 6, left: 0 }, width: '100%', height: '100%', borderRadius: 16 }}
        uiBackground={{ color: Color4.create(0, 0, 0, 0.6) }}
      />
      <Button
        value={props.label}
        fontSize={props.font}
        font="serif"
        fontSrc={TITLE_FONT}
        color={Color4.White()}
        uiTransform={{
          positionType: 'absolute',
          position: { top: on ? -2 : 0, left: 0 },
          width: '100%',
          height: '100%',
          borderRadius: 16,
          borderWidth: 3,
          borderColor: on ? Color4.create(1, 0.88, 0.5, 1) : Color4.create(0.85, 0.6, 0.25, 1)
        }}
        uiBackground={{ color: on ? Color4.create(0.75, 0.26, 0.1, 1) : Color4.create(0.55, 0.17, 0.07, 0.96) }}
        onMouseDown={() => props.onPress()}
        onMouseEnter={() => (hover[props.id] = true)}
        onMouseLeave={() => (hover[props.id] = false)}
      />
    </UiEntity>
  )
}

const RED = Color4.create(1, 0.25, 0.2, 1)
const GOLD = Color4.create(1, 0.8, 0.35, 1)
const SHADE = Color4.create(0, 0, 0, 0.5)

function hint() {
  if (s.flow === 'stuck') return 'Walk up to the sword   —   the champions\' names are on the great stone, far left'
  if (s.flow === 'walk') return 'E / CLICK  swing   —   head north into the arena'
  return ''
}

/**
 * The cut-ins (sword pull, special move): a framed panel in the middle of the screen, like a comic panel,
 * with the game still visible around it. The frames are 2:1 and sized in vh so they keep that shape on any screen.
 * s.bars (0..1, eased in and out by index.ts) dims the scene a little behind the panel.
 */
const Cutin = () => (
  <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', justifyContent: 'center', alignItems: 'center' }}>
    {s.bars > 0 && (
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }} uiBackground={{ color: Color4.create(0, 0, 0, 0.3 * s.bars) }} />
    )}
    {s.cutinFrame >= 0 && (
      <UiEntity uiTransform={{ width: '107vh', height: '55.5vh', margin: { top: '2vh' } }}>
        {/* shadow, then the gold rim, then the picture */}
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '1.2vh', left: '1.2vh' }, width: '100%', height: '100%', borderRadius: 6 }} uiBackground={{ color: Color4.create(0, 0, 0, 0.55) }} />
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', padding: '1.5vh', borderRadius: 6 }}
          uiBackground={{ color: Color4.create(0.85, 0.62, 0.25, 1) }}
        >
          <UiEntity
            uiTransform={{ width: '104vh', height: '52vh' }}
            uiBackground={{ textureMode: 'stretch', texture: { src: (s.cutinSet === 'special' ? SPECIAL_FRAMES : CUTIN_FRAMES)[s.cutinFrame] } }}
          />
        </UiEntity>
      </UiEntity>
    )}
  </UiEntity>
)

/** All frames drawn tiny and fully transparent from the start, so they are loaded before the cut-in. */
const Preload = () => (
  <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 0, left: 0 }, width: 10, height: 2, flexDirection: 'row' }}>
    {PRELOAD.map((src) => (
      <UiEntity key={src} uiTransform={{ width: 2, height: 2 }} uiBackground={{ textureMode: 'stretch', texture: { src }, color: Color4.create(1, 1, 1, 0) }} />
    ))}
  </UiEntity>
)

/** top: the boss's name and its three health bars */
const BossBar = () => {
  const bars = TUNE.bossHp / TUNE.barHp
  const W = 320
  const cells = []
  for (let i = 0; i < bars; i++) {
    // bar 0 is the last one to go (left), bar 2 the first (right)
    const inBar = Math.max(0, Math.min(TUNE.barHp, s.hp - i * TUNE.barHp)) / TUNE.barHp
    cells.push(
      <UiEntity
        key={`bar${i}`}
        uiTransform={{ width: W + 8, height: 42, margin: { left: 5, right: 5 }, padding: 4, borderRadius: 6 }}
        uiBackground={{ color: Color4.create(0.55, 0.45, 0.3, 1) }}
      >
        <UiEntity uiTransform={{ width: W, height: 34 }} uiBackground={{ color: Color4.create(0.1, 0.08, 0.08, 1) }}>
          <UiEntity uiTransform={{ width: Math.max(1, Math.round(inBar * W)), height: 34 }} uiBackground={{ color: Color4.create(0.85, 0.15, 0.1, 1) }} />
        </UiEntity>
      </UiEntity>
    )
  }
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 12, left: '50%' }, margin: { left: -540 }, width: 1080, height: 124, flexDirection: 'column', alignItems: 'center', padding: { top: 6 }, borderRadius: 12 }}
      uiBackground={{ color: SHADE }}
    >
      <Label value={BOSS_NAME} fontSize={46} color={GOLD} font="serif" fontSrc={TITLE_FONT} uiTransform={{ width: 1080, height: 60 }} />
      <UiEntity uiTransform={{ width: 1080, height: 48, flexDirection: 'row', justifyContent: 'center' }}>{cells}</UiEntity>
    </UiEntity>
  )
}

/** the boss's name, big, for the first seconds after it lands */
const NameReveal = () => (
  <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '30%', left: 0 }, width: '100%', height: 170, justifyContent: 'center' }}>
    <Label value={BOSS_NAME} fontSize={140} color={GOLD} font="serif" fontSrc={TITLE_FONT} uiTransform={{ width: 1600, height: 170 }} />
  </UiEntity>
)

/** the keys, always on during the fight, just above your hearts */
const Controls = () => (
  <UiEntity
    uiTransform={{ positionType: 'absolute', position: { bottom: 222, left: '50%' }, margin: { left: -500 }, width: 1000, height: 50, justifyContent: 'center', alignItems: 'center', borderRadius: 10 }}
    uiBackground={{ color: SHADE }}
  >
    <Label value="E / CLICK  swing      SPACE  jump      F  special      1  pause" fontSize={30} color={Color4.White()} uiTransform={{ width: 1000, height: 50 }} />
  </UiEntity>
)

/** bottom centre: your hearts and the special gauge */
const PlayerBar = () => {
  const hearts: string[] = []
  for (let i = 0; i < TUNE.hearts; i++) hearts.push(i < s.hearts ? '♥' : '♡')
  const k = s.gauge / TUNE.gaugeMax
  const ready = k >= 1
  const W = 560
  // after a hit the bar shakes and the hearts flash white
  const hk = Math.max(0, s.hurtFlash / HURT_FLASH)
  const shake = Math.round(Math.sin(s.hurtFlash * 70) * 14 * hk)
  const heartColor = hk > 0.8 ? Color4.White() : RED
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { bottom: 24, left: '50%' }, margin: { left: -330 + shake }, width: 660, height: ready && mobile ? 242 : 186, flexDirection: 'column', alignItems: 'center', padding: { top: 8 }, borderRadius: 14 }}
      uiBackground={{ color: SHADE }}
    >
      <Label value={hearts.join(' ')} fontSize={74} color={heartColor} uiTransform={{ width: 660, height: 84 }} />
      <UiEntity uiTransform={{ width: W + 8, height: 38, padding: 4, borderRadius: 8 }} uiBackground={{ color: Color4.create(0.55, 0.45, 0.3, 1) }}>
        <UiEntity uiTransform={{ width: W, height: 30 }} uiBackground={{ color: Color4.create(0.12, 0.12, 0.15, 1) }}>
          <UiEntity
            uiTransform={{ width: Math.max(1, Math.round(k * W)), height: 30 }}
            uiBackground={{ color: ready ? Color4.create(1, 0.92, 0.5, 1) : Color4.create(0.4, 0.7, 1, 1) }}
          />
        </UiEntity>
      </UiEntity>
      {ready ? (
        // a button too, since phones have no F key: tap it (or press F)
        <UiEntity uiTransform={{ width: 660, height: mobile ? 96 : 48, justifyContent: 'center', alignItems: 'center', margin: { top: mobile ? 8 : 2 } }}>
          <Btn id="special" label={mobile ? 'SPECIAL' : 'SPECIAL  [F]'} onPress={onSpecial} w={mobile ? 440 : 360} h={mobile ? 88 : 46} font={mobile ? 44 : 30} />
        </UiEntity>
      ) : (
        <Label value="SPECIAL" fontSize={26} color={Color4.create(1, 1, 1, 0.7)} uiTransform={{ width: 660, height: 48 }} />
      )}
    </UiEntity>
  )
}

/** where the share button sends people (the jam World) */
const PLAY_URL = 'https://decentraland.org/jump/?realm=rgl4.dcl.eth'

/** opens a post on X with this win in it; Decentraland asks the player before it leaves the game */
function share() {
  const text = `I felled GARAN in ${clock1(s.fightT)} — ${pts(s.points)} points.\nWhat the Sword Was Holding Shut, a boss fight in Decentraland\n#DCLGameOver2026`
  const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(PLAY_URL)}`
  void openExternalUrl({ url })
}

/** this win beat your best on the board (or is your first) — known once the server answers */
function newBest() {
  return s.rank >= 0 && s.points > s.prev
}

/** under the score: how it went against your best, and where you stand */
function standing() {
  if (s.rank < 0) return ''
  const place = s.rank > 0 ? `#${s.rank} ON THE CHAMPIONS' STONE` : 'NOT IN THE TOP 10 YET'
  if (!newBest()) return `YOUR BEST ${pts(s.best)}   ·   ${place}`
  if (s.prev >= 0) return `+${pts(s.points - s.prev)} OVER YOUR LAST BEST   ·   ${place}`
  return place
}

/** a hit: the whole screen flashes red for a moment */
const Hurt = () => {
  const k = Math.max(0, s.hurtFlash / HURT_FLASH)
  return (
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}
      uiBackground={{ color: Color4.create(1, 0, 0, 0.4 * k * k) }}
    />
  )
}

/** top right in the fight: the pause button; when paused, the whole screen dims */
const Pause = () => (
  <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}>
    {s.paused && (
      <UiEntity
        uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}
        uiBackground={{ color: Color4.create(0, 0, 0, 0.65) }}
      >
        <Label value="PAUSED" fontSize="14vh" color={GOLD} font="serif" fontSrc={TITLE_FONT} uiTransform={{ width: '100%', height: '18vh' }} />
        <Btn id="resume" label="RESUME  [1]" onPress={onPause} w="40vh" h="9vh" font="4.4vh" top="3vh" />
      </UiEntity>
    )}
    {!s.paused && (
      <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 24, right: 28 }, width: 240, height: 80 }}>
        <Btn id="pause" label="II  PAUSE" onPress={onPause} w={240} h={74} font={32} />
      </UiEntity>
    )}
  </UiEntity>
)

/** the win screen's right side: the same top 10 as the stone */
const Board = () => {
  const lines = boardLines()
  return (
    <UiEntity
      uiTransform={{ width: '66vh', height: '84vh', flexDirection: 'column', alignItems: 'center', padding: { top: '2vh' }, margin: { left: '3vh' }, borderRadius: 18 }}
      uiBackground={{ color: Color4.create(0, 0, 0, 0.55) }}
    >
      <Label value="THEY FELLED GARAN" fontSize="4.6vh" color={GOLD} font="serif" fontSrc={TITLE_FONT} uiTransform={{ width: '66vh', height: '7vh' }} />
      <Label
        value={lines.length > 0 ? lines.join('\n') : 'The stone is bare.\nBe the first.'}
        fontSize="3vh"
        font="monospace"
        color={Color4.White()}
        textAlign="top-center"
        uiTransform={{ width: '66vh', height: '71vh' }}
      />
    </UiEntity>
  )
}

/** the end screens cover everything, the avatar too */
const Shade = () => (
  <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }} uiBackground={{ color: Color4.create(0, 0, 0, 0.78) }} />
)

const Hud = () => {
  const fightUi = s.flow === 'fight' || s.flow === 'dead' || s.flow === 'won'
  const h = hint()
  return (
    <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute' }}>
      <Preload />
      {s.hurtFlash > 0 && <Hurt />}
      {s.charge > 0 && (
        <UiEntity
          uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }}
          uiBackground={{ color: Color4.create(1, 0.8, 0.3, 0.05 + 0.3 * s.charge) }}
        />
      )}
      {fightUi && <BossBar />}
      {s.flow === 'fight' && s.introT > 4 && <NameReveal />}
      {s.flow === 'fight' && !mobile && <Controls />}
      {s.flow === 'fight' && <PlayerBar />}
      {s.flow === 'fight' && <Pause />}

      {h !== '' && s.flow !== 'cutin' && (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: fightUi ? 148 : 24, left: '50%' }, margin: { left: -700 }, width: 1400, height: 64, justifyContent: 'center', alignItems: 'center', borderRadius: 12 }} uiBackground={{ color: SHADE }}>
          <Label value={h} fontSize={36} color={Color4.White()} font="serif" fontSrc={TITLE_FONT} uiTransform={{ width: 1400, height: 64 }} />
        </UiEntity>
      )}

      {s.bannerT > 0 && s.flow === 'fight' && (
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '26%', left: 0 }, width: '100%', height: 110, justifyContent: 'center' }}>
          <Label value={s.banner} fontSize={76} color={GOLD} font="serif" fontSrc={TITLE_FONT} uiTransform={{ width: 1800, height: 110 }} />
        </UiEntity>
      )}

      {s.flow === 'dead' && s.flowT > TUNE.deathBeat && <Shade />}
      {s.flow === 'dead' && s.flowT > TUNE.deathBeat && (
        // the picture carries the words (GAME OVER is painted in); the retry button sits right under it
        // pinned to the middle of the screen, the same with or without the button under it
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '50%', left: '50%' }, margin: { top: '-44vh', left: '-70vh' }, width: '140vh', height: '88vh', flexDirection: 'column', alignItems: 'center' }}>
          <UiEntity uiTransform={{ width: '140vh', height: '70vh' }} uiBackground={{ textureMode: 'stretch', texture: { src: DEFEAT_PIC } }} />
          {s.canRetry && <Btn id="retry" label="RETRY  [E]" onPress={onRetry} w="42vh" h="9vh" font="4.4vh" top="3vh" />}
        </UiEntity>
      )}
      {s.flow === 'won' && s.canRetry && <Shade />}
      {s.flow === 'won' && s.canRetry && (
        // after the camera has circled you: the picture (GAME CLEAR is painted in), NEW BEST, the score, the top 10, again
        <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%', flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
          <UiEntity uiTransform={{ width: '110vh', height: '86vh', flexDirection: 'column', alignItems: 'center' }}>
            <UiEntity uiTransform={{ width: '110vh', height: '55vh' }} uiBackground={{ textureMode: 'stretch', texture: { src: WIN_PIC } }} />
            <Label
              value={newBest() ? 'NEW BEST!' : ''}
              fontSize={`${(5.6 + 0.5 * Math.sin(Date.now() / 160)).toFixed(2)}vh` as `${number}vh`}
              color={Color4.create(1, 0.93, 0.55, 1)}
              font="serif"
              fontSrc={TITLE_FONT}
              uiTransform={{ width: '110vh', height: '7vh' }}
            />
            <Label value={`SCORE ${pts(s.points)}`} fontSize="7vh" color={GOLD} font="serif" fontSrc={TITLE_FONT} uiTransform={{ width: '110vh', height: '9vh' }} />
            <Label
              value={standing()}
              fontSize="3.4vh"
              color={Color4.White()}
              font="serif"
              fontSrc={TITLE_FONT}
              uiTransform={{ width: '110vh', height: '5vh' }}
            />
            <UiEntity uiTransform={{ width: '110vh', height: '10vh', flexDirection: 'row', justifyContent: 'center', alignItems: 'center' }}>
              <Btn id="again" label="FIGHT AGAIN  [E]" onPress={onRetry} w="46vh" h="8vh" font="4vh" top="1vh" />
              <UiEntity uiTransform={{ width: '3vh', height: '1vh' }} />
              <Btn id="share" label="SHARE ON X" onPress={share} w="36vh" h="8vh" font="4vh" top="1vh" />
            </UiEntity>
          </UiEntity>
          <Board />
        </UiEntity>
      )}
      <Cutin />
    </UiEntity>
  )
}

export function setupUi(state: HudState, retry: () => void, pause: () => void, special: () => void) {
  s = state
  onRetry = retry
  onPause = pause
  onSpecial = special
  ReactEcsRenderer.setUiRenderer(Hud)
  // phones: redraw on the wider virtual screen once the explorer says it is one
  getExplorerInformation({})
    .then((info) => {
      if (info.platform !== 'mobile') return
      mobile = true
      ReactEcsRenderer.setUiRenderer(Hud, MOBILE_SCREEN)
    })
    .catch(() => {})
}
