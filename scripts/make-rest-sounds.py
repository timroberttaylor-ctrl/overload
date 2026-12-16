"""Generate the rest-timer sounds (original, synthesised; no third-party audio).

  rest-tick.wav  the two count-in beeps ("beep, beep"): 660 Hz with a strong octave (phone speakers
                 are weak below ~1 kHz, so the octave carries it), 150 ms, at about 60% level
  rest-done.wav  the go signal ("BEEP"): a fifth higher (990 Hz), longer, at full level, with a soft
                 octave overtone so it carries over gym music without being shrill

The go beep is about 5 dB louder than the count-in (A-weighted): clearly the loudest of the three
without being a jump-scare. Lifters asked for "three beeps, the third slightly louder for GO".

Run: python scripts/make-rest-sounds.py   (needs numpy)
"""
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / 'assets' / 'sounds'


def tone(freqs, dur, peak, attack=0.004, release=0.06):
    t = np.arange(int(SR * dur)) / SR
    sig = sum(a * np.sin(2 * np.pi * f * t) for f, a in freqs)
    sig = sig / np.max(np.abs(sig))
    env = np.ones_like(t)
    a, r = int(SR * attack), int(SR * release)
    env[:a] = np.linspace(0, 1, a)
    env[-r:] = np.linspace(1, 0, r) ** 2
    return sig * env * peak


def save(name, sig):
    data = (np.clip(sig, -1, 1) * 32767).astype('<i2')
    with wave.open(str(OUT / name), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())


save('rest-tick.wav', tone([(660, 1.0), (1320, 0.45)], 0.15, 0.6, release=0.05))
save('rest-done.wav', tone([(990, 1.0), (1980, 0.18), (495, 0.15)], 0.65, 1.0, release=0.18))
print('wrote', OUT / 'rest-tick.wav', OUT / 'rest-done.wav')
