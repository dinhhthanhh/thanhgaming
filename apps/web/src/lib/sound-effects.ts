'use client';

const MUTE_STORAGE_KEY = 'tg_sound_muted';
let audioCtx: AudioContext | null = null;
const muteListeners = new Set<() => void>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (isSoundMuted()) return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function playTone(params: {
  readonly freq: number;
  readonly endFreq?: number;
  readonly duration: number;
  readonly type?: OscillatorType;
  readonly gain?: number;
  readonly delay?: number;
}): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const startAt = ctx.currentTime + (params.delay ?? 0);
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();
    osc.type = params.type ?? 'triangle';
    osc.frequency.setValueAtTime(params.freq, startAt);
    if (params.endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, params.endFreq),
        startAt + params.duration,
      );
    }
    const peak = params.gain ?? 0.08;
    vol.gain.setValueAtTime(0.0001, startAt);
    vol.gain.exponentialRampToValueAtTime(peak, startAt + 0.015);
    vol.gain.exponentialRampToValueAtTime(0.0001, startAt + params.duration);
    osc.connect(vol);
    vol.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + params.duration + 0.02);
  } catch {
    // Ignore autoplay or restricted audio contexts
  }
}

export function isSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
  for (const listener of muteListeners) {
    listener();
  }
}

export function subscribeSoundMute(listener: () => void): () => void {
  muteListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === MUTE_STORAGE_KEY) {
      listener();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    muteListeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function playMoveSound(): void {
  playTone({ freq: 520, endFreq: 380, duration: 0.08, type: 'sine', gain: 0.06 });
}

export function playCardSound(): void {
  playTone({ freq: 720, endFreq: 260, duration: 0.06, type: 'triangle', gain: 0.05 });
}

export function playDiceSound(): void {
  playTone({ freq: 340, endFreq: 520, duration: 0.05, type: 'square', gain: 0.03 });
  playTone({ freq: 480, endFreq: 680, duration: 0.05, type: 'square', gain: 0.03, delay: 0.06 });
  playTone({ freq: 620, endFreq: 420, duration: 0.08, type: 'triangle', gain: 0.05, delay: 0.12 });
}

export function playComboSound(streak = 1): void {
  const base = Math.min(880, 440 + Math.max(0, streak - 1) * 70);
  playTone({ freq: base, duration: 0.09, type: 'triangle', gain: 0.07 });
  playTone({ freq: base * 1.25, duration: 0.14, type: 'sine', gain: 0.07, delay: 0.07 });
}

export function playTickSound(): void {
  playTone({ freq: 880, duration: 0.04, type: 'sine', gain: 0.04 });
}

export function playBoomSound(): void {
  playTone({ freq: 150, endFreq: 36, duration: 0.42, type: 'sawtooth', gain: 0.11 });
  playTone({ freq: 90, endFreq: 28, duration: 0.35, type: 'square', gain: 0.08, delay: 0.04 });
}

export function playReactionSound(): void {
  playTone({ freq: 580, endFreq: 760, duration: 0.09, type: 'sine', gain: 0.045 });
}

export function playWinFanfare(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, idx) => {
    playTone({
      freq: n,
      duration: idx === 3 ? 0.4 : 0.15,
      type: 'triangle',
      gain: 0.075,
      delay: idx * 0.1,
    });
  });
}
