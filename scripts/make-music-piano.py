#!/usr/bin/env python3
"""배경음악(assets/music.mp3)을 실제 피아노 녹음 샘플로 만듭니다: 에릭 사티 '짐노페디 1번' 앞부분, 약 1분.

곡(1888년 작곡, 사티 1925년 사망)은 공유 저작물입니다.
피아노 소리는 Salamander Grand Piano V3(Alexander Holm, CC BY 3.0)의 야마하 C5 그랜드 피아노 녹음 샘플을 씁니다.
CC BY 3.0은 출처 표시를 조건으로 상업적 이용을 포함해 자유롭게 쓸 수 있는 라이선스입니다.
  https://github.com/sfzinstruments/SalamanderGrandPiano

필요한 것: Python 3, numpy, ffmpeg, 그리고 아래 샘플 파일(Samples/ 폴더의 FLAC).
  python3 scripts/make-music-piano.py /path/to/SalamanderGrandPiano/Samples
쓰는 샘플: D#2 F#2 A3 C4 D#4 F#4 A4 C5 D#5 F#5 A5, 세기 v6 v8 v10.
"""
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RATE = 48000
NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
CENTERS = ['D#2', 'F#2', 'A3', 'C4', 'D#4', 'F#4', 'A4', 'C5', 'D#5', 'F#5', 'A5']
LAYERS = [6, 8, 10]


def midi(name):
    return NAMES.index(name[:-1]) + 12 * (int(name[-1]) + 1)


def load(path):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', str(path), '-f', 'f32le', '-ac', '2', '-ar', str(RATE), '-'],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype='<f4').reshape(-1, 2).astype(np.float64)


class Piano:
    def __init__(self, folder):
        self.samples = {(c, v): load(Path(folder) / f'{c}v{v}.flac') for c in CENTERS for v in LAYERS}

    def note(self, name, layer, length, gain):
        """가장 가까운 녹음 음을 골라 반음 차이만큼 재생 속도를 바꾸고, 페달을 떼는 순간 자연스럽게 줄입니다."""
        target = midi(name)
        center = min(CENTERS, key=lambda c: (abs(midi(c) - target), midi(c)))
        sample = self.samples[(center, layer)]
        ratio = 2 ** ((target - midi(center)) / 12)
        n = min(int((length + 0.6) * RATE), int(len(sample) / ratio) - 1)
        pos = np.arange(n) * ratio
        out = np.stack([np.interp(pos, np.arange(len(sample)), sample[:, ch]) for ch in range(2)], axis=1)
        t = np.arange(n) / RATE
        damper = np.where(t < length, 1.0, np.exp(-(t - length) / 0.12))
        return out * damper[:, None] * gain


def place(track, start, sound):
    i = int(start * RATE)
    end = min(len(track), i + len(sound))
    track[i:end] += sound[:end - i]


def main():
    folder = sys.argv[1] if len(sys.argv) > 1 else '/tmp/salamander/samples'
    piano = Piano(folder)
    rng = np.random.default_rng(3)
    bar = 2.6
    beat = bar / 3
    left = [('G2', ['B3', 'D4', 'F#4']), ('D2', ['A3', 'C#4', 'F#4'])]
    melody = {4: [None, 'F#5', 'A5'], 5: ['G5', 'F#5', 'C#5'], 6: ['B4', 'C#5', 'D5'], 7: ['A4L'], 8: ['F#4H'],
              12: [None, 'F#5', 'A5'], 13: ['G5', 'F#5', 'C#5'], 14: ['B4', 'C#5', 'D5'], 15: ['A4L'], 16: ['C#5L'], 17: ['F#5L'], 18: ['E5H']}
    bars = 22
    total = bars * bar + 7
    track = np.zeros((int(total * RATE), 2))

    def play(name, at, layer, length, gain):
        # 사람이 치는 것처럼 박자와 세기를 아주 조금씩 흔듭니다.
        place(track, at + rng.normal(0, 0.008), piano.note(name, layer, length, gain * rng.uniform(0.92, 1.06)))

    for b in range(bars):
        bass, chord = left[b % 2]
        at = b * bar
        pedal = at + bar + 0.05  # 페달은 마디마다 바꿉니다.
        play(bass, at, 8, pedal - at, 0.6)
        for k, note in enumerate(chord):
            play(note, at + beat + k * 0.012, 6, pedal - at - beat, 0.42)
        for i, note in enumerate(melody.get(b, [])):
            if not note:
                continue
            start = at + i * beat
            length = pedal - start
            if note.endswith('L'):
                note = note[:-1]
            if note.endswith('H'):
                note, length = note[:-1], bar * 3.8
            play(note, start, 8, length, 1.0)
    end = bars * bar
    for note, layer, gain in (('D2', 8, 0.6), ('A3', 6, 0.42), ('C#4', 6, 0.42), ('F#4', 6, 0.42), ('D5', 8, 0.8)):
        play(note, end, layer, 6, gain)

    # 작은 방의 가벼운 울림.
    ir_t = np.arange(int(1.6 * RATE)) / RATE
    size = 1 << int(np.ceil(np.log2(len(track) + len(ir_t))))
    wet = np.zeros_like(track)
    for ch in range(2):
        ir = rng.standard_normal(len(ir_t)) * np.exp(-ir_t * 3.6)
        ir[: int(0.012 * RATE)] = 0
        wet[:, ch] = np.fft.irfft(np.fft.rfft(track[:, ch], size) * np.fft.rfft(ir, size), size)[:len(track)]
    mix = track + wet / np.max(np.abs(wet)) * np.max(np.abs(track)) * 0.16
    fade = np.clip((len(mix) - np.arange(len(mix))) / (2.0 * RATE), 0, 1)
    mix = mix * fade[:, None]
    mix = mix / np.max(np.abs(mix)) * 0.89

    wav_path = Path('/tmp/wedding-music-piano.wav')
    with wave.open(str(wav_path), 'wb') as out:
        out.setnchannels(2)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes((mix * 32767).astype('<i2').tobytes())
    target = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / 'assets' / 'music.mp3'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(wav_path), '-af', 'volume=3dB,alimiter=limit=0.9:level=false', '-ar', '44100', '-b:a', '128k',
                    '-metadata', 'title=Gymnopedie No. 1 (Erik Satie)',
                    '-metadata', 'comment=Piano samples: Salamander Grand Piano V3 by Alexander Holm, CC BY 3.0',
                    str(target)], check=True)
    print(f'{target.name}: {total:.0f}s, {target.stat().st_size / 1024:.0f} KB')


if __name__ == '__main__':
    sys.exit(main())
