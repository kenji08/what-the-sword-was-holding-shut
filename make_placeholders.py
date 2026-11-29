"""Placeholder art and sound for the pull-the-sword cut-in and the boss entrance.
Everything here is meant to be replaced. Keep the file names and the real art drops in.

Run: python3 -I make_placeholders.py
  -> assets/cutin/pull_01..04.png  (1024x512, the cut-in frames)
  -> assets/cutin/gameover.png     (1024x512, the GAME OVER picture)
  -> assets/audio/*.wav            (convert to mp3 with ffmpeg, see README)
"""
import math, os, random, struct, wave, zlib

random.seed(11)
RATE = 44100

# ------------------------------------------------------------------ PNG
W, H = 1024, 512

def png(path, px):
    raw = b''.join(b'\x00' + bytes(px[y * W * 3:(y + 1) * W * 3]) for y in range(H))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n')
        f.write(chunk(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 2, 0, 0, 0)))
        f.write(chunk(b'IDAT', zlib.compress(raw, 6)))
        f.write(chunk(b'IEND', b''))

class Canvas:
    def __init__(self, bg):
        self.px = bytearray(bg * (W * H))
    def rect(self, x0, y0, x1, y1, c):
        x0, x1 = max(0, int(x0)), min(W, int(x1))
        y0, y1 = max(0, int(y0)), min(H, int(y1))
        for y in range(y0, y1):
            row = y * W * 3
            self.px[row + x0 * 3: row + x1 * 3] = bytes(c) * (x1 - x0)
    def line(self, x0, y0, x1, y1, w, c):
        n = int(max(abs(x1 - x0), abs(y1 - y0))) + 1
        for i in range(n):
            t = i / max(1, n - 1)
            x, y = x0 + (x1 - x0) * t, y0 + (y1 - y0) * t
            self.rect(x - w / 2, y - w / 2, x + w / 2, y + w / 2, c)
    def star(self, cx, cy, r, c):
        self.line(cx - r, cy, cx + r, cy, 6, c)
        self.line(cx, cy - r, cx, cy + r, 6, c)
        self.line(cx - r * 0.5, cy - r * 0.5, cx + r * 0.5, cy + r * 0.5, 4, c)
        self.line(cx - r * 0.5, cy + r * 0.5, cx + r * 0.5, cy - r * 0.5, 4, c)
    def digit(self, d, x, y, s, c):
        # 3x5 bitmap digits, so the frame number is readable without a font
        font = {1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001'}[d]
        for i, b in enumerate(font):
            if b == '1':
                self.rect(x + (i % 3) * s, y + (i // 3) * s, x + (i % 3 + 1) * s, y + (i // 3 + 1) * s, c)

GROUND = (70, 52, 36)
STEEL = (200, 205, 215)
HILT = (120, 70, 30)
HAND = (230, 180, 140)
GOLD = (255, 220, 120)

def frame(n):
    c = Canvas((18, 16, 22))
    gy = 330  # ground line
    c.rect(0, gy, W, H, GROUND)
    lift = [0, 30, 100, 150][n - 1]  # how far the blade has come out
    cx = 512
    # blade (only the part above ground is visible)
    top = gy - 60 - lift
    c.rect(cx - 14, top, cx + 14, gy, STEEL)
    # guard + grip + pommel
    c.rect(cx - 70, top - 22, cx + 70, top, GOLD)
    c.rect(cx - 12, top - 110, cx + 12, top - 22, HILT)
    c.rect(cx - 20, top - 128, cx + 20, top - 110, GOLD)
    # the hand on the grip
    c.rect(cx - 34, top - 95, cx + 34, top - 40, HAND)
    if n >= 2:  # the ground cracks and spits stones
        for a in (-60, -25, 20, 55, 160, 200):
            r = math.radians(a)
            c.line(cx, gy + 4, cx + math.cos(r) * 230, gy + 4 + abs(math.sin(r)) * 120, 5, (25, 18, 12))
        for _ in range(14 if n == 2 else 24):
            x = cx + random.uniform(-260, 260)
            y = gy - random.uniform(10, 140 if n == 2 else 240)
            s = random.uniform(6, 16)
            c.rect(x, y, x + s, y + s, (110, 85, 60))
    if n == 4:  # the glint at the tip
        c.star(cx + 18, top + 90, 70, (255, 255, 255))
    c.digit(n, 40, 40, 18, (255, 255, 255))
    return c

def defeat():
    """GAME OVER picture: the sword knocked flat in the dirt, a huge fist coming down on it."""
    c = Canvas((40, 8, 8))
    gy = 380
    c.rect(0, gy, W, H, (60, 30, 24))
    # the sword lying on the ground, snapped
    c.rect(300, gy - 18, 520, gy - 4, STEEL)
    c.line(540, gy - 10, 700, gy - 2, 12, STEEL)
    c.rect(250, gy - 34, 270, gy + 12, GOLD)
    c.rect(200, gy - 20, 250, gy - 4, HILT)
    # the giant fist filling the top of the frame
    c.rect(330, 0, 760, 190, (75, 70, 78))
    for k in range(4):
        c.rect(345 + k * 102, 170, 435 + k * 102, 235, (90, 84, 92))
    # its shadow and cracks
    c.rect(300, gy - 2, 800, gy + 6, (20, 10, 8))
    for a in (-20, 10, 160, 195):
        r = math.radians(a)
        c.line(512, gy + 4, 512 + math.cos(r) * 300, gy + 4 + abs(math.sin(r)) * 110, 5, (25, 12, 8))
    return c

# ------------------------------------------------------------------ audio
def write(path, samples):
    peak = max(1e-9, max(abs(s) for s in samples))
    with wave.open(path, 'w') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(b''.join(struct.pack('<h', int(30000 * s / peak)) for s in samples))

def scrape(dur=1.7):
    """Earth and stone grinding as the blade comes up (ズズッ)."""
    out, lp, n = [], 0.0, int(RATE * dur)
    for i in range(n):
        t = i / n
        grit = random.uniform(-1, 1) * (1 if random.random() < 0.08 else 0.25)
        lp += (0.05 + 0.25 * t) * (grit - lp)  # gets brighter as it comes loose
        out.append(lp * math.sin(math.pi * min(1, t * 1.3)) ** 0.7)
    return out

def ring(dur=1.4):
    """The blade comes free: a bright metallic ring (キィン)."""
    parts = [(1870, 1.0, 3.0), (2960, 0.6, 4.0), (4410, 0.35, 6.0), (6120, 0.2, 9.0)]
    out = []
    for i in range(int(RATE * dur)):
        t = i / RATE
        v = sum(a * math.sin(2 * math.pi * f * t) * math.exp(-t * d) for f, a, d in parts)
        v *= min(1, t * 400)  # tiny attack so it does not click
        out.append(v)
    return out

def landing(dur=2.2):
    """Something three metres tall hits the ground: sub drop, crack, long rumble."""
    out, lp1, lp2, ph = [], 0.0, 0.0, 0.0
    for i in range(int(RATE * dur)):
        t = i / RATE
        f = 55 * math.exp(-t * 3) + 24
        ph += 2 * math.pi * f / RATE
        sub = math.tanh(3 * math.sin(ph)) * math.exp(-t * 2.2)
        lp1 += 0.35 * (random.uniform(-1, 1) - lp1)
        crack = lp1 * math.exp(-t * 18)
        lp2 += 0.012 * (random.uniform(-1, 1) - lp2)
        rumble = lp2 * math.exp(-t * 1.6) * 8
        out.append(math.tanh(1.3 * (sub + crack * 1.4 + rumble)))
    return out

def bgm(bpm=150, bars=8):
    """A loopable boss loop: driving kick and snare, an E-minor bass ostinato, a stab on top.
    Exactly `bars` bars long so it loops without a gap."""
    beat = 60 / bpm
    n = int(RATE * beat * 4 * bars)
    out = [0.0] * n
    def add(start, samples):
        s = int(start * RATE)
        for i, v in enumerate(samples):
            if s + i < n:
                out[s + i] += v
    kick = [math.sin(2 * math.pi * (50 + 90 * math.exp(-i / RATE * 30)) * i / RATE) * math.exp(-i / RATE * 9) for i in range(int(RATE * 0.35))]
    snare = []
    lp = 0.0
    for i in range(int(RATE * 0.22)):
        lp += 0.6 * (random.uniform(-1, 1) - lp)
        snare.append((lp * 0.8 + 0.4 * math.sin(2 * math.pi * 190 * i / RATE)) * math.exp(-i / RATE * 16))
    hat = [random.uniform(-1, 1) * math.exp(-i / RATE * 60) * 0.25 for i in range(int(RATE * 0.05))]
    def tone(freq, dur, amp, bright):
        res = []
        for i in range(int(RATE * dur)):
            t = i / RATE
            saw = sum(math.sin(2 * math.pi * freq * k * t) / k for k in range(1, bright))
            res.append(math.tanh(1.6 * saw) * amp * math.exp(-t * 3) * min(1, t * 200))
        return res
    E, G, A, B, D = 41.2, 49.0, 55.0, 61.7, 73.4
    riff = [E, E, G, E, A, E, G, B]  # eighth notes, one bar per pass, root moves every 2 bars
    shift = [1, 1, 1.0595 ** 3, 1.0595 ** 3, 1.0595 ** 5, 1.0595 ** 5, 1.0595 ** -2, 1]
    for bar in range(bars):
        t0 = bar * beat * 4
        for b in range(4):
            add(t0 + b * beat, kick)
            if b in (1, 3):
                add(t0 + b * beat, snare)
            add(t0 + b * beat + beat / 2, hat)
        if bar % 2 == 1:
            add(t0 + 3.5 * beat, kick)
        for k, f in enumerate(riff):
            add(t0 + k * beat / 2, tone(f * shift[bar], beat / 2 * 0.95, 0.5, 8))
        if bar % 2 == 0:  # a dark stab on the one
            for f in (E * 4, G * 4, B * 4):
                add(t0, tone(f * shift[bar], beat * 1.5, 0.12, 5))
    return [math.tanh(1.2 * v) for v in out]

if __name__ == '__main__':
    os.makedirs('assets/cutin', exist_ok=True)
    for i in range(1, 5):
        png(f'assets/cutin/pull_0{i}.png', frame(i).px)
    png('assets/cutin/gameover.png', defeat().px)
    os.makedirs('assets/audio', exist_ok=True)
    write('assets/audio/pull_scrape.wav', scrape())
    write('assets/audio/pull_ring.wav', ring())
    write('assets/audio/boss_land.wav', landing())
    write('assets/audio/bgm_boss.wav', bgm())
    print('ok')
