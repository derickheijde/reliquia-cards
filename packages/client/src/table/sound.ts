import type { TableCue } from './cues.ts';

/**
 * Sons 100% originais, sintetizados na hora com Web Audio (nenhum arquivo, nenhum direito autoral).
 * Se o navegador não tiver áudio (ou bloquear), tudo vira silêncio sem erro.
 */

export type SoundName = 'card' | 'draw' | 'turn' | 'uno' | 'penalty' | 'win' | 'shuffle' | 'pass';

const MUTE_KEY = 'boteco:muted';

export function loadMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* sem armazenamento: vale só nesta sessão */
  }
}

/** Qual som toca para cada sinal da mesa (null = silêncio). Puro e testável. */
export function soundFor(cue: TableCue): SoundName | null {
  switch (cue.type) {
    case 'play':
      return 'card';
    case 'draw':
      return cue.penalty ? 'penalty' : 'draw';
    case 'pass':
      return 'pass';
    case 'turn':
      return 'turn';
    case 'uno_window':
    case 'uno_called':
      return 'uno';
    case 'reshuffle':
      return 'shuffle';
    case 'finished':
      return 'win';
    default:
      return null;
  }
}

interface Note {
  freq: number;
  at: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
  slideTo?: number;
}

const SCORES: Record<SoundName, Note[]> = {
  card: [{ freq: 220, at: 0, dur: 0.07, type: 'triangle', gain: 0.25, slideTo: 90 }],
  draw: [{ freq: 330, at: 0, dur: 0.09, type: 'sine', gain: 0.2, slideTo: 500 }],
  pass: [{ freq: 260, at: 0, dur: 0.12, type: 'sine', gain: 0.15, slideTo: 200 }],
  turn: [{ freq: 660, at: 0, dur: 0.08, type: 'sine', gain: 0.12 }],
  uno: [
    { freq: 523, at: 0, dur: 0.1, type: 'square', gain: 0.1 },
    { freq: 784, at: 0.1, dur: 0.16, type: 'square', gain: 0.1 },
  ],
  penalty: [
    { freq: 200, at: 0, dur: 0.14, type: 'sawtooth', gain: 0.12, slideTo: 120 },
    { freq: 150, at: 0.14, dur: 0.2, type: 'sawtooth', gain: 0.12, slideTo: 90 },
  ],
  shuffle: Array.from({ length: 6 }, (_, i) => ({
    freq: 300 + i * 40,
    at: i * 0.05,
    dur: 0.05,
    type: 'triangle' as const,
    gain: 0.08,
  })),
  win: [523, 659, 784, 1047].map((freq, i) => ({ freq, at: i * 0.14, dur: 0.22, type: 'triangle' as const, gain: 0.18 })),
};

export class Sound {
  muted = loadMuted();
  private ctx: AudioContext | null = null;

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
    } catch {
      this.ctx = null;
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    saveMuted(muted);
  }

  play(name: SoundName): void {
    if (this.muted) return;
    const ctx = this.context();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') void ctx.resume();
      const t0 = ctx.currentTime;
      for (const n of SCORES[name]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = n.type ?? 'sine';
        osc.frequency.setValueAtTime(n.freq, t0 + n.at);
        if (n.slideTo) osc.frequency.exponentialRampToValueAtTime(n.slideTo, t0 + n.at + n.dur);
        const peak = n.gain ?? 0.15;
        g.gain.setValueAtTime(0.0001, t0 + n.at);
        g.gain.exponentialRampToValueAtTime(peak, t0 + n.at + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + n.at + n.dur);
        osc.connect(g).connect(ctx.destination);
        osc.start(t0 + n.at);
        osc.stop(t0 + n.at + n.dur + 0.02);
      }
    } catch {
      /* áudio indisponível: segue em silêncio */
    }
  }
}
