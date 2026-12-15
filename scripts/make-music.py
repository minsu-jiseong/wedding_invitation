#!/usr/bin/env python3
"""배경음악(assets/music.mp3)을 직접 만듭니다: 에릭 사티 '짐노페디 1번' 앞부분을 부드러운 피아노 소리로 연주한 약 1분짜리 곡.

곡(1888년 작곡, 사티 1925년 사망)은 저작권이 끝난 공유 저작물이고, 연주 소리는 이 스크립트가 숫자로 만들어 내므로
다른 사람의 녹음을 쓰지 않습니다. 그래서 공개 사이트에 올려도 저작권 문제가 없습니다.
필요한 것: Python 3, numpy, ffmpeg.
  python3 scripts/make-music.py
"""
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RATE = 32000
NOTE = {n: i for i, n in enumerate(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'])}


def freq(name):
    pitch, octave = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((NOTE[pitch] + 12 * (octave + 1) - 69) / 12)


def piano(f, length, velocity):
    """배음을 겹치고 높은 배음일수록 빨리 사라지게 한 부드러운 피아노 소리."""
    t = np.arange(int(length * RATE)) / RATE
    tone = np.zeros_like(t)
    for k in range(1, 9):
        fk = k * f * np.sqrt(1 + 0.00035 * k * k)
        if fk > RATE / 2.2:
            break
        decay = 0.55 + 0.45 * k + f / 900
        tone += np.sin(2 * np.pi * fk * t + k * 0.7) * np.exp(-decay * t) / k ** 1.6
    attack = np.minimum(1, t / 0.006)
    release = np.clip((length - t) / 0.25, 0, 1)
    return tone * attack * release * velocity


def place(track, start, sound):
    i = int(start * RATE)
    end = min(len(track), i + len(sound))
    track[i:end] += sound[:end - i]


def main():
    # 3/4박자, 느리게. 왼손은 첫 박에 낮은 음, 둘째 박에 화음(G장조 7화음과 D장조 7화음을 번갈아)을 칩니다.
    bar = 2.6
    beat = bar / 3
    left = [('G2', ['B3', 'D4', 'F#4']), ('D2', ['A3', 'C#4', 'F#4'])]
    # 오른손 선율: 마디 번호 → 박마다 음(None은 쉼, L은 한 마디, H는 길게 끄는 음)
    melody = {4: [None, 'F#5', 'A5'], 5: ['G5', 'F#5', 'C#5'], 6: ['B4', 'C#5', 'D5'], 7: ['A4L'], 8: ['F#4H'],
              12: [None, 'F#5', 'A5'], 13: ['G5', 'F#5', 'C#5'], 14: ['B4', 'C#5', 'D5'], 15: ['A4L'], 16: ['C#5L'], 17: ['F#5L'], 18: ['E5H']}
    bars = 22
    total = bars * bar + 6
    track = np.zeros(int(total * RATE))
    for b in range(bars):
        bass, chord = left[b % 2]
        at = b * bar
        place(track, at, piano(freq(bass), bar * 1.1, 0.34))
        for note in chord:
            place(track, at + beat, piano(freq(note), bar - beat + 0.3, 0.13))
        for i, note in enumerate(melody.get(b, [])):
            if not note:
                continue
            length = beat * 1.2
            if note.endswith('L'):
                note, length = note[:-1], bar
            if note.endswith('H'):
                note, length = note[:-1], bar * 3.8
            place(track, at + i * beat, piano(freq(note), length, 0.3))
    # 마지막 D장조 화음을 길게 울리고 끝냅니다.
    end = bars * bar
    for note, velocity in (('D2', 0.34), ('A3', 0.14), ('C#4', 0.14), ('F#4', 0.14), ('D5', 0.2)):
        place(track, end, piano(freq(note), 5, velocity))

    # 작은 홀의 울림(잔향): 소음이 천천히 줄어드는 응답과 겹칩니다.
    rng = np.random.default_rng(7)
    ir_t = np.arange(int(2.2 * RATE)) / RATE
    ir = rng.standard_normal(len(ir_t)) * np.exp(-ir_t * 2.8)
    ir[0] = 0
    size = 1 << int(np.ceil(np.log2(len(track) + len(ir))))
    wet = np.fft.irfft(np.fft.rfft(track, size) * np.fft.rfft(ir, size), size)[:len(track)]
    mix = track + wet / np.max(np.abs(wet)) * np.max(np.abs(track)) * 0.3
    fade = np.clip((len(mix) - np.arange(len(mix))) / (1.5 * RATE), 0, 1)
    mix = mix * fade
    mix = mix / np.max(np.abs(mix)) * 0.85

    wav_path = Path('/tmp/wedding-music.wav')
    with wave.open(str(wav_path), 'wb') as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        out.writeframes((mix * 32767).astype('<i2').tobytes())
    target = ROOT / 'assets' / 'music.mp3'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(wav_path), '-ac', '1', '-b:a', '96k', '-metadata',
                    'title=Gymnopedie No. 1 (Erik Satie)', '-metadata', 'comment=Synthesized by scripts/make-music.py', str(target)], check=True)
    print(f'{target.name}: {total:.0f}s, {target.stat().st_size / 1024:.0f} KB')


if __name__ == '__main__':
    sys.exit(main())
