"""Generate Veterok's original effects with Python, NumPy and FFmpeg."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
import wave

import numpy as np

RATE = 32000
OUTPUT = Path(__file__).resolve().parents[1] / 'assets' / 'audio'
RNG = np.random.default_rng(20261204)


def time(seconds):
    return np.arange(round(seconds * RATE)) / RATE


def noise(t, low, high):
    freqs = np.fft.rfftfreq(len(t), 1 / RATE)
    band = (freqs / (freqs + low + 1e-8)) ** 2 / (1 + (freqs / high) ** 4)
    signal = np.fft.irfft(np.fft.rfft(RNG.normal(size=len(t))) * band, n=len(t))
    return signal / max(0.001, np.std(signal))


def envelope(t, length, attack=0.05, release=0.15):
    return np.sin(np.minimum(1, t / attack) * np.pi / 2) ** 2 * np.sin(
        np.clip((length - t) / release, 0, 1) * np.pi / 2
    ) ** 2


def wind(seconds, low, high, swell):
    t = time(seconds)
    return noise(t, low, high) * envelope(t, seconds, swell, seconds * 0.6) * (0.7 + 0.3 * np.sin(t * 15) ** 2)


def pop(seconds, low, high, pitch):
    t = time(seconds)
    phase = pitch * (1 - np.exp(-t * 15)) / 15
    signal = 0.5 * noise(t, low, high) * np.exp(-t * 42) + np.sin(2 * np.pi * phase) * np.exp(-t * 25)
    return signal * envelope(t, seconds, 0.012, 0.07)


def note(seconds, pitch, kind='bell'):
    t = time(seconds)
    if kind == 'bell':
        partials = [(1, 1), (2.01, 0.31), (2.76, 0.17), (4.11, 0.05)]
    else:
        partials = [(1, 1), (2, 0.3), (3, 0.11), (4, 0.045)]
    return sum(gain * np.sin(2 * np.pi * pitch * ratio * t) * np.exp(-t * (4 + ratio)) for ratio, gain in partials) * envelope(t, seconds, 0.027, 0.12)


def sequence(seconds, notes, kind='bell'):
    data = np.zeros(len(time(seconds)))
    for start, pitch, length, gain in notes:
        i = round(start * RATE)
        tone = note(length, pitch, kind)
        data[i:i+len(tone)] += gain * tone
    return data


def applause():
    data = np.zeros(len(time(1.7)))
    t = time(0.095)
    for start in sorted(RNG.uniform(0.07, 1.58, 60)):
        i = round(start * RATE)
        data[i:i+len(t)] += noise(t, RNG.uniform(170, 390), 2700) * np.exp(-t * 52) * envelope(t, 0.095, 0.009, 0.03)
    return data * envelope(time(1.7), 1.7, 0.23, 0.34)


sounds = {
    'breath-short': wind(0.42, 240, 1500, 0.075),
    'breath-long': wind(1.42, 200, 1450, 0.25),
    'wind-light': wind(0.76, 100, 1450, 0.14),
    'wind-strong': wind(1.08, 52, 2000, 0.18),
    'bubble': pop(0.23, 340, 2100, 680),
    'balloon': pop(0.31, 120, 3100, 230),
    'magic': sequence(1.27, [(0, 523.25, 0.57, 0.5), (0.13, 659.25, 0.57, 0.62), (0.27, 783.99, 0.64, 0.8), (0.44, 1046.5, 0.8, 0.58)]),
    'bell': note(0.92, 659.25),
    'applause': applause(),
    'fanfare': sequence(1.42, [(0.01, 392, 0.24, 0.7), (0.18, 523.25, 0.24, 0.8), (0.35, 659.25, 0.44, 1), (0.61, 523.25, 0.78, 0.65), (0.61, 783.99, 0.78, 0.7)], 'brass'),
    'victory': sequence(1.78, [(0.01, 523.25, 0.49, 0.75), (0.24, 659.25, 0.49, 0.8), (0.48, 587.33, 0.49, 0.73), (0.72, 783.99, 1, 0.9), (0.72, 523.25, 0.95, 0.48)])
}

OUTPUT.mkdir(parents=True, exist_ok=True)
with TemporaryDirectory() as work:
    for name, sound in sounds.items():
        gain = min(0.28 / np.max(np.abs(sound)), 0.085 / np.sqrt(np.mean(sound ** 2)))
        pcm = np.round(sound * gain * 32767).astype('<i2')
        wav = Path(work) / 'effect.wav'
        with wave.open(str(wav), 'wb') as stream:
            stream.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
            stream.writeframes(pcm.tobytes())
        subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-i', str(wav),
                        '-c:a', 'libmp3lame', '-q:a', '3', str(OUTPUT / f'{name}.mp3')], check=True)
