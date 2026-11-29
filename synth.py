"""Placeholder sword sounds, synthesised so nothing has to be downloaded.
Run: python3 -I synth.py  ->  assets/audio/*.wav, then convert to mp3 with ffmpeg"""
import math, random, struct, wave, os

RATE = 44100
random.seed(7)

def write(path, samples):
    peak = max(1e-9, max(abs(s) for s in samples))
    with wave.open(path, 'w') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE)
        w.writeframes(b''.join(struct.pack('<h', int(32000 * s / peak)) for s in samples))

def whoosh(dur=0.28):
    out, lp, n = [], 0.0, int(RATE * dur)
    for i in range(n):
        t = i / n
        # band of noise whose brightness rises then falls: the blade passing your ear
        a = 0.02 + 0.5 * math.sin(math.pi * t) ** 2
        lp += a * (random.uniform(-1, 1) - lp)
        env = math.sin(math.pi * t) ** 1.5
        out.append(lp * env)
    return out

def hit(dur=0.7):
    """Heavy impact: a sub-bass drop, a saturated body, a dull crunch, a short tail."""
    out, lp1, lp2, n = [], 0.0, 0.0, int(RATE * dur)
    phase_sub = phase_body = 0.0
    for i in range(n):
        t = i / RATE
        # sub: 70 Hz falling to 32 Hz, long decay. This is the weight.
        f_sub = 38 * math.exp(-t * 5) + 32
        phase_sub += 2 * math.pi * f_sub / RATE
        sub = math.sin(phase_sub) * math.exp(-t * 6)
        # body: 180 -> 60 Hz, driven into soft clipping so it punches
        f_body = 120 * math.exp(-t * 18) + 60
        phase_body += 2 * math.pi * f_body / RATE
        body = math.tanh(2.5 * math.sin(phase_body)) * math.exp(-t * 16)
        # crunch: dark noise (low-passed), very short
        lp1 += 0.25 * (random.uniform(-1, 1) - lp1)
        crunch = lp1 * math.exp(-t * 35)
        # tail: even darker rumble for the room
        lp2 += 0.03 * (random.uniform(-1, 1) - lp2)
        tail = lp2 * math.exp(-t * 5) * 3
        out.append(math.tanh(1.4 * (sub * 1.1 + body * 0.8 + crunch * 1.2 + tail * 0.5)))
    return out

def charge(dur=1.45):
    """The special move charging: a rising hum with a noise swell, cut off right as the blade comes down."""
    out, lp, n, ph1, ph2 = [], 0.0, int(RATE * dur), 0.0, 0.0
    for i in range(n):
        t = i / n
        f = 70 + 330 * t ** 2  # pitch climbs, faster at the end
        ph1 += 2 * math.pi * f / RATE
        ph2 += 2 * math.pi * f * 1.5 / RATE
        tone = math.tanh(2 * math.sin(ph1)) * 0.6 + math.sin(ph2) * 0.3
        lp += (0.02 + 0.4 * t) * (random.uniform(-1, 1) - lp)
        env = t ** 1.5
        out.append((tone * 0.7 + lp * 1.2) * env * (1 - max(0, (t - 0.97) / 0.03)))
    return out

def win(dur=4.0):
    """Victory: one deep stone gong, then an open fifth that swells and rings out (no melody, no game jingle)."""
    out, n = [], int(RATE * dur)
    gong = [(55, 1.0), (82.5, 0.6), (131, 0.35), (197, 0.2), (293, 0.12)]
    chord = [110, 165, 220, 330, 440]
    for i in range(n):
        t = i / RATE
        g = sum(a * math.sin(2 * math.pi * f * t * (1 + 0.002 * k)) * math.exp(-t * (0.9 + 0.5 * k)) for k, (f, a) in enumerate(gong))
        swell = min(1, t / 1.2) * math.exp(-max(0, t - 1.2) * 0.9)
        c = sum(math.sin(2 * math.pi * f * t + 0.3 * math.sin(2 * math.pi * 4.5 * t)) for f in chord) / len(chord)
        out.append(math.tanh(1.2 * (g * 0.9 + c * swell * 0.5)))
    return out

def crackles(n, rate_per_s, dur, rng, bright=0.5):
    """Sparse stone chips knocking: short decaying clicks scattered in time."""
    out = [0.0] * n
    count = int(rate_per_s * dur)
    for _ in range(count):
        start = int(rng.random() * n)
        amp = rng.uniform(0.2, 1.0)
        lp = 0.0
        for j in range(int(RATE * 0.03)):
            if start + j >= n:
                break
            lp += bright * (rng.uniform(-1, 1) - lp)
            out[start + j] += lp * amp * math.exp(-j / (RATE * 0.006))
    return out

def collapse(dur=5.0, fall=1.6):
    """The giant falls: stone grinding for `fall` seconds, a huge boom as it lands, then a long rumble."""
    rng = random.Random(11)
    n = int(RATE * dur)
    chips = crackles(n, 40, dur, rng, 0.45)
    boom = hit(2.0)
    out, lp, lp2, ph = [], 0.0, 0.0, 0.0
    for i in range(n):
        t = i / RATE
        # grinding: dark noise that swells as it tips over, then dies off under the rumble
        lp += 0.05 * (rng.uniform(-1, 1) - lp)
        grind = lp * 4 * (min(1, t / fall) ** 2 if t < fall else math.exp(-(t - fall) * 2.5))
        # rumble: very low noise plus a 30 Hz hum, long after the landing
        lp2 += 0.012 * (rng.uniform(-1, 1) - lp2)
        ph += 2 * math.pi * 30 / RATE
        swell = min(1, t / fall) if t < fall else math.exp(-(t - fall) * 0.7)
        rumble = (lp2 * 9 + 0.35 * math.sin(ph)) * swell
        b = 0.0
        k = i - int(RATE * fall)
        if 0 <= k < len(boom):
            b = boom[k] * 1.6
        chip = chips[i] * (0.5 if t < fall else 1.0 * math.exp(-(t - fall) * 0.8))
        out.append(math.tanh(1.3 * (grind * 0.7 + rumble * 0.8 + b + chip * 0.6)))
    return out

def band(rng, lo, hi):
    """Noise between lo and hi Hz (two one-pole low-passes, one taken from the other). A generator."""
    a_hi = 1 - math.exp(-2 * math.pi * hi / RATE)
    a_lo = 1 - math.exp(-2 * math.pi * lo / RATE)
    l1 = l2 = 0.0
    while True:
        x = rng.uniform(-1, 1)
        l1 += a_hi * (x - l1)
        l2 += a_lo * (x - l2)
        yield l1 - l2

def collapse2(dur=5.0, fall=1.6):
    """The giant falls, made to be heard on laptop and phone speakers (the first one was almost all bass):
    a loud crack as it tips, stone grinding in the 300-2000 Hz band that rises with a rough, uneven judder,
    a crash of rubble at `fall` seconds as it lands (on top of a boom), then pieces rattling down."""
    rng = random.Random(31)
    n = int(RATE * dur)
    grind_n, crash_n, crack_n = band(rng, 300, 2000), band(rng, 600, 5000), band(rng, 1500, 7000)
    early = crackles(n, 25, dur, rng, 0.7)
    late = crackles(n, 160, dur, rng, 0.75)
    boom = hit(1.6)
    out, rough, rtarget, ph = [], 0.5, 0.5, 0.0
    for i in range(n):
        t = i / RATE
        # the judder: the grind's loudness wanders, re-aimed every ~40 ms, like stone catching and slipping
        if i % int(RATE * 0.04) == 0:
            rtarget = rng.uniform(0.25, 1.0)
        rough += 0.002 * (rtarget - rough)
        g = next(grind_n)
        grind = g * rough * (0.35 + 0.65 * (t / fall) ** 1.5 if t < fall else math.exp(-(t - fall) * 6))
        c = next(crack_n)
        snap = c * math.exp(-t * 25) * 1.6  # the crack as it starts to go
        k = t - fall
        cr = next(crash_n)
        crash = cr * (math.exp(-k * 4.5) * 0.8 if k >= 0 else 0.0)
        bi = i - int(RATE * fall)
        b = boom[bi] * 0.8 if 0 <= bi < len(boom) else 0.0
        chips = early[i] * (t / fall if t < fall else 0.0) + (late[i] * math.exp(-k * 1.2) if k >= 0 else 0.0)
        # a 90 Hz groan under the grind: low, but still something a small speaker can hint at
        ph += 2 * math.pi * (90 - 25 * min(1, t / fall)) / RATE
        groan = math.tanh(2 * math.sin(ph)) * (0.25 * min(1, t / fall) if t < fall else 0.25 * math.exp(-k * 3))
        out.append(math.tanh(1.5 * (grind * 2.2 + snap + crash + b + chips * 1.4 + groan)))
    return out

def zun(dur=2.6):
    """The giant's body hits the ground: one heavy ZUN. A 48 Hz drop driven hard into clipping, so it grows
    harmonics a laptop or phone speaker can play (the pure bass of the first try didn't come through),
    a 110 Hz body under it, a dark thud of noise, and a long low tail."""
    rng = random.Random(41)
    out, ph_s, ph_b, lp, lp2, n = [], 0.0, 0.0, 0.0, 0.0, int(RATE * dur)
    knock = band(rng, 150, 800)
    for i in range(n):
        t = i / RATE
        ph_s += 2 * math.pi * (48 + 40 * math.exp(-t * 9)) / RATE
        sub = math.tanh(4.0 * math.sin(ph_s)) * math.exp(-t * 2.2)
        ph_b += 2 * math.pi * (110 + 90 * math.exp(-t * 14)) / RATE
        body = math.tanh(4.0 * math.sin(ph_b)) * math.exp(-t * 4)
        lp += 0.08 * (rng.uniform(-1, 1) - lp)
        thud = lp * 5 * math.exp(-t * 18) + next(knock) * 3.5 * math.exp(-t * 10)  # knock: what small speakers hear
        lp2 += 0.01 * (rng.uniform(-1, 1) - lp2)
        tail = lp2 * 14 * math.exp(-t * 1.6) * min(1, t / 0.05)
        out.append(math.tanh(1.6 * (sub * 0.9 + body * 1.1 + thud + tail * 0.6)))
    return out

def axe(dur=0.75):
    """The giant's axe coming through the air: a big, slow, low whoosh, darker and longer than the sword's."""
    rng = random.Random(53)
    out, lp, lp2, n = [], 0.0, 0.0, int(RATE * dur)
    for i in range(n):
        t = i / n
        x = rng.uniform(-1, 1)
        bright = 0.015 + 0.16 * math.sin(math.pi * t) ** 3
        lp += bright * (x - lp)
        lp2 += 0.01 * (x - lp2)
        env = math.sin(math.pi * min(1, t * 1.15)) ** 2
        out.append(((lp - lp2) * 2.5 + lp2 * 3) * env)
    return out

def special(dur=2.4):
    """The special move landing: a bright rising slash, a huge saturated hit, then a ringing metal shimmer."""
    rng = random.Random(67)
    n = int(RATE * dur)
    slash_n = band(rng, 1500, 9000)
    boom = zun(2.4)
    hits = hit(0.9)
    out = []
    ring = [(880, 1.0), (1320, 0.6), (1760, 0.45), (2637, 0.3)]
    for i in range(n):
        t = i / RATE
        sl = next(slash_n)
        slash = sl * (min(1, t / 0.03) * math.exp(-t * 9)) * 1.8
        r = sum(a * math.sin(2 * math.pi * f * t * (1 + 0.004 * k)) for k, (f, a) in enumerate(ring)) / 2.3
        r *= math.exp(-t * 1.8) * min(1, t / 0.02) * (0.6 + 0.4 * math.sin(2 * math.pi * 6 * t))
        v = slash + boom[i] * 0.9 + (hits[i] * 0.8 if i < len(hits) else 0.0) + r * 0.55
        out.append(math.tanh(1.3 * v))
    return out

def pull2(dur=3.0, free=1.6):
    """Pulling the sword out of the rock, without the bell-like ring of the first one (it sounded like a chime):
    the stone creaks under the grip, cracks and grinds, then at `free` seconds the blade tears loose
    (a hiss of steel on stone, made of noise, not a tone) with a heavy thump and a burst of rubble."""
    rng = random.Random(77)
    n = int(RATE * dur)
    creak_n, grind_n, steel_n = band(rng, 120, 600), band(rng, 250, 1800), band(rng, 2500, 9000)
    chips = crackles(n, 45, dur, rng, 0.7)
    thump = hit(1.2)
    out, rough, target = [], 0.5, 0.5
    cracks = [0.65, 0.95, 1.25]
    for i in range(n):
        t = i / RATE
        if i % int(RATE * 0.05) == 0:
            target = rng.uniform(0.2, 1.0)
        rough += 0.003 * (target - rough)
        c = next(creak_n)
        creak = c * rough * 2.0 * (min(1, t / 0.4) if t < free else math.exp(-(t - free) * 8))
        g = next(grind_n)
        grind = g * rough * 2.2 * ((max(0.0, t - 0.6) / (free - 0.6)) ** 1.3 if 0.6 < t < free else (math.exp(-(t - free) * 10) if t >= free else 0.0))
        snap = 0.0
        for c0 in cracks:
            if t >= c0:
                snap += rng.uniform(-1, 1) * 0.9 * math.exp(-(t - c0) * 45)
        k = t - free
        st = next(steel_n)
        steel = st * (min(1, k / 0.02) * math.exp(-k * 7) * 1.6 if k >= 0 else 0.0)
        bi = i - int(RATE * free)
        th = thump[bi] * 1.0 if 0 <= bi < len(thump) else 0.0
        ch = chips[i] * (0.4 * t / free if t < free else 1.3 * math.exp(-k * 1.5))
        out.append(math.tanh(1.4 * (creak + grind + snap * 0.5 + steel + th + ch)))
    return out

def crack(dur=1.3):
    """A stone pillar breaking: a sharp crack, a thump, then pieces tumbling."""
    rng = random.Random(23)
    n = int(RATE * dur)
    chips = crackles(n, 30, dur, rng, 0.6)
    thump = hit(0.7)
    out, lp = [], 0.0
    for i in range(n):
        t = i / RATE
        lp += 0.7 * (rng.uniform(-1, 1) - lp)
        snap = lp * math.exp(-t * 60)
        th = thump[i] * 0.8 if i < len(thump) else 0.0
        out.append(math.tanh(1.4 * (snap * 1.3 + th + chips[i] * math.exp(-t * 2) * 0.8)))
    return out

def heal(dur=1.1):
    """Picking up a heart: three rising bell tones, a soft shimmer over them."""
    out, n = [], int(RATE * dur)
    notes = [(0.0, 523.25), (0.09, 659.25), (0.18, 783.99), (0.27, 1046.5)]
    for i in range(n):
        t = i / RATE
        v = 0.0
        for start, f in notes:
            if t >= start:
                u = t - start
                v += (math.sin(2 * math.pi * f * u) + 0.3 * math.sin(2 * math.pi * f * 2 * u)) * math.exp(-u * 4)
        v += 0.15 * math.sin(2 * math.pi * 2093 * t) * math.sin(math.pi * min(1, t / dur)) * (0.5 + 0.5 * math.sin(2 * math.pi * 9 * t))
        out.append(math.tanh(v * 0.6))
    return out

os.makedirs('assets/audio', exist_ok=True)
write('assets/audio/charge.wav', charge())
write('assets/audio/win.wav', win())
write('assets/audio/swing.wav', whoosh())
write('assets/audio/thump.wav', hit())  # layered under the blade in hit1/hit2.mp3 (see README)
write('assets/audio/collapse.wav', collapse2())  # the giant falls (DOWN.fall in src/boss.ts = the crash). collapse() was the first, all-bass try
write('assets/audio/crack.wav', crack())  # a pillar breaks
write('assets/audio/heal.wav', heal())  # a heart picked up
write('assets/audio/pull.wav', pull2())  # pulling the sword (replaces make_placeholders.py's scrape + ring)
write('assets/audio/zun.wav', zun())  # the giant's body hitting the ground at the end
write('assets/audio/axe.wav', axe())  # the giant's axe or foot coming down / sweeping
write('assets/audio/special.wav', special())  # the special move landing
print('ok')  # then: ffmpeg -i X.wav -b:a 128k X.mp3 for swing, thump, charge, win, collapse, crack, heal, zun, axe, special
