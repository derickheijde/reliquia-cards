/**
 * Poses dos personagens (puro, sem Phaser): dado o tipo de animação e o tempo, devolve onde ficam
 * a cabeça e as mãos. Coordenadas locais do personagem, em pixels:
 *   a = para frente (em direção à mesa), b = para a direita do personagem; origem = centro da cadeira.
 */

export type PoseKind =
  | 'idle'
  | 'think'
  | 'play'
  | 'win'
  | 'lose'
  | 'taunt'
  | 'hit'
  | 'draw'
  | 'uno'
  // uma animação para cada provocação em emoji
  | 'smug'
  | 'laugh'
  | 'rage'
  | 'clap'
  | 'cry'
  | 'pump'
  | 'drink'
  | 'point';

/** Provocação em emoji → animação do personagem. */
export const EMOTE_POSE: Record<string, PoseKind> = {
  '😏': 'smug',
  '🤣': 'laugh',
  '😡': 'rage',
  '👏': 'clap',
  '😭': 'cry',
  '🔥': 'pump',
  '🍺': 'drink',
  '👉': 'point',
};
export const poseForEmote = (emoji: string): PoseKind => EMOTE_POSE[emoji] ?? 'taunt';

export interface HandPose {
  a: number;
  b: number;
  /** Escala da mão (mão levantada fica maior, vista de cima). */
  s: number;
}

export interface Pose {
  /** Deslocamento do tronco para frente (negativo = recua). */
  torso: number;
  headA: number;
  headB: number;
  /** Inclinação da cabeça, em radianos. */
  tilt: number;
  r: HandPose;
  l: HandPose;
  /** Carta na mão direita (durante a jogada). */
  card: boolean;
  /** Caneca de cerveja na mão direita (ao beber). */
  mug: boolean;
}

export interface PoseCtx {
  /** Distância da cadeira até as cartas na mão. */
  rest: number;
  /** Distância da cadeira até o centro da mesa (onde a carta cai). */
  reach: number;
  /** Afastamento lateral das mãos em repouso. */
  spread: number;
  /** Onde está a caneca da pessoa (coordenadas locais). */
  mug?: { a: number; b: number };
  /** Direção (local) para onde apontar. */
  aim?: { a: number; b: number };
}

/** Duração (ms) das animações que acabam sozinhas; as demais ficam até o jogo trocar a pose. */
export const POSE_MS: Record<PoseKind, number | null> = {
  idle: null,
  think: null,
  play: 900,
  win: null,
  lose: null,
  taunt: 1200,
  hit: 1000,
  draw: 900,
  uno: 1400,
  smug: 1800,
  laugh: 1800,
  rage: 1600,
  clap: 1800,
  cry: 2000,
  pump: 1600,
  drink: 2600,
  point: 1600,
};

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const ease = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export function restPose(ctx: PoseCtx, clock = 0): Pose {
  const breath = Math.sin(clock / 650) * 0.7;
  const wob = Math.sin(clock / 900) * 0.6;
  return {
    torso: breath,
    headA: breath * 0.5,
    headB: 0,
    tilt: Math.sin(clock / 2300) * 0.06,
    r: { a: ctx.rest - 12 + wob, b: ctx.spread, s: 1 },
    l: { a: ctx.rest - 12 - wob, b: -ctx.spread, s: 1 },
    card: false,
    mug: false,
  };
}

/** Pose no instante `elapsed` (ms desde que a animação começou). `clock` é o relógio geral (respiração). */
export function poseAt(kind: PoseKind, elapsed: number, clock: number, ctx: PoseCtx): Pose {
  const base = restPose(ctx, clock);
  const dur = POSE_MS[kind];
  if (dur !== null && elapsed >= dur) return base;
  const e = Math.max(0, elapsed);

  switch (kind) {
    case 'idle':
      return base;

    case 'think': {
      const k = ease(e / 250);
      base.r = { a: mix(base.r.a, 11, k), b: mix(base.r.b, 9, k), s: mix(1, 1.15, k) };
      base.tilt = 0.18 * k + Math.sin(clock / 500) * 0.03 * k;
      base.headB = 1.5 * k;
      return base;
    }

    case 'play': {
      const p = e / (dur as number);
      const out = p < 0.35 ? ease(p / 0.35) : p < 0.5 ? 1 : 1 - ease((p - 0.5) / 0.5);
      const target = ctx.reach - 8;
      base.r = { a: mix(ctx.rest - 12, target, out), b: mix(ctx.spread, 0, out), s: mix(1, 1.1, out) };
      base.torso += 3 * out;
      base.headA += 2 * out;
      base.card = p < 0.45;
      return base;
    }

    case 'draw': {
      // A mão vai até o monte, pega uma carta e volta com ela.
      const p = e / (dur as number);
      const out = p < 0.35 ? ease(p / 0.35) : p < 0.45 ? 1 : 1 - ease((p - 0.45) / 0.55);
      base.r = { a: mix(ctx.rest - 12, ctx.reach - 8, out), b: mix(ctx.spread, 0, out), s: mix(1, 1.1, out) };
      base.torso += 3 * out;
      base.headA += 2 * out;
      base.card = p > 0.4 && p < 0.95;
      return base;
    }

    case 'uno': {
      // Grita "UNO!": mãos para o alto e um pulinho.
      const k = Math.sin(Math.PI * clamp01(e / (dur as number)));
      const hop = Math.abs(Math.sin(e / 110)) * 3 * k;
      base.r = { a: base.r.a + (14 + hop) * k, b: ctx.spread + 14 * k, s: mix(1, 1.35, k) };
      base.l = { a: base.l.a + (14 + hop) * k, b: -(ctx.spread + 14 * k), s: mix(1, 1.35, k) };
      base.torso += hop;
      return base;
    }

    case 'smug': {
      // Recosta, inclina a cabeça e alisa o queixo com ar de superioridade.
      const k = Math.sin(Math.PI * clamp01(e / (dur as number)));
      base.tilt = -0.26 * k;
      base.torso += -2 * k;
      base.headB = 2 * k;
      base.r = { a: mix(base.r.a, 11, k), b: mix(base.r.b, 8, k) + Math.sin(e / 140) * 1.2 * k, s: mix(1, 1.15, k) };
      return base;
    }

    case 'laugh': {
      // Gargalhada: o corpo todo balança e as mãos seguram a barriga.
      const k = Math.sin(Math.PI * clamp01(e / (dur as number)));
      const shake = Math.sin(e / 45);
      base.torso += shake * 1.3 * k;
      base.headA += -2 * k + shake * 0.8 * k;
      base.tilt = Math.sin(e / 60) * 0.14 * k;
      base.r = { a: mix(base.r.a, 3, k), b: mix(base.r.b, 11, k), s: mix(1, 1.1, k) };
      base.l = { a: mix(base.l.a, 3, k), b: mix(base.l.b, -11, k), s: mix(1, 1.1, k) };
      return base;
    }

    case 'rage': {
      // Socos na mesa, um depois do outro.
      const k = Math.sin(Math.PI * clamp01(e / (dur as number)));
      const hitR = Math.abs(Math.sin(e / 120));
      const hitL = Math.abs(Math.cos(e / 120));
      base.r = { a: mix(base.r.a, ctx.rest + 16, hitR * k), b: ctx.spread, s: mix(1, 1.25, k) };
      base.l = { a: mix(base.l.a, ctx.rest + 16, hitL * k), b: -ctx.spread, s: mix(1, 1.25, k) };
      base.torso += 2 * Math.max(hitR, hitL) * k;
      base.tilt = Math.sin(e / 40) * 0.08 * k;
      return base;
    }

    case 'clap': {
      // Palmas: as duas mãos se encontram à frente, várias vezes.
      const k = Math.sin(Math.PI * clamp01(e / (dur as number)));
      const open = (Math.sin(e / 85) + 1) / 2;
      const gap = 2 + open * 13;
      base.r = { a: mix(base.r.a, 24, k), b: mix(base.r.b, gap, k), s: mix(1, 1.2, k) };
      base.l = { a: mix(base.l.a, 24, k), b: mix(base.l.b, -gap, k), s: mix(1, 1.2, k) };
      base.torso += 1.2 * open * k;
      return base;
    }

    case 'cry': {
      // Mãos no rosto e ombros tremendo.
      const k = ease(Math.min(1, e / 300)) * (1 - ease((e - ((dur as number) - 300)) / 300));
      base.r = { a: mix(base.r.a, 9, k), b: mix(base.r.b, 8, k), s: mix(1, 1.1, k) };
      base.l = { a: mix(base.l.a, 9, k), b: mix(base.l.b, -8, k), s: mix(1, 1.1, k) };
      base.torso += Math.sin(e / 70) * 1.1 * k;
      base.headA += -1 * k;
      base.tilt = Math.sin(e / 130) * 0.08 * k;
      return base;
    }

    case 'pump': {
      // Punhos para o alto, alternando (fogo!).
      const k = Math.sin(Math.PI * clamp01(e / (dur as number)));
      const up = Math.sin(e / 100);
      base.r = { a: base.r.a + (14 + up * 8) * k, b: ctx.spread + 10 * k, s: mix(1, 1.35, k) };
      base.l = { a: base.l.a + (14 - up * 8) * k, b: -(ctx.spread + 10 * k), s: mix(1, 1.35, k) };
      base.torso += Math.abs(up) * 1.5 * k;
      return base;
    }

    case 'drink': {
      // Pega a caneca, bebe um gole (cabeça para trás) e devolve à mesa.
      const p = e / (dur as number);
      const mug = ctx.mug ?? { a: ctx.rest * 0.9, b: 40 };
      const rest = { a: ctx.rest - 12, b: ctx.spread };
      const mouth = { a: 9, b: 3 };
      let hand: { a: number; b: number };
      if (p < 0.25) hand = { a: mix(rest.a, mug.a, ease(p / 0.25)), b: mix(rest.b, mug.b, ease(p / 0.25)) };
      else if (p < 0.4) hand = mug;
      else if (p < 0.6) hand = { a: mix(mug.a, mouth.a, ease((p - 0.4) / 0.2)), b: mix(mug.b, mouth.b, ease((p - 0.4) / 0.2)) };
      else if (p < 0.75) hand = mouth;
      else if (p < 0.9) hand = { a: mix(mouth.a, mug.a, ease((p - 0.75) / 0.15)), b: mix(mouth.b, mug.b, ease((p - 0.75) / 0.15)) };
      else hand = { a: mix(mug.a, rest.a, ease((p - 0.9) / 0.1)), b: mix(mug.b, rest.b, ease((p - 0.9) / 0.1)) };
      const sip = p >= 0.55 && p < 0.78 ? Math.sin(((p - 0.55) / 0.23) * Math.PI) : 0;
      base.r = { a: hand.a, b: hand.b, s: 1 + 0.2 * sip };
      base.headA += -3 * sip;
      base.torso += -1.5 * sip;
      base.tilt = -0.12 * sip;
      base.mug = p > 0.22 && p < 0.92;
      return base;
    }

    case 'point': {
      // Aponta o braço direito para quem está sendo provocado.
      const k = Math.sin(Math.PI * clamp01(e / (dur as number)));
      const aim = ctx.aim ?? { a: 1, b: 0 };
      const len = Math.hypot(aim.a, aim.b) || 1;
      const reach = 46 * Math.min(1, k * 1.6) + Math.sin(e / 70) * 2 * k;
      base.r = { a: (aim.a / len) * reach, b: 14 + (aim.b / len) * reach, s: mix(1, 1.15, k) };
      base.torso += 1.5 * k;
      base.tilt = (aim.b / len) * 0.12 * k;
      return base;
    }

    case 'win': {
      const k = ease(e / 200);
      const wave = Math.sin(e / 120) * 5;
      base.r = { a: mix(base.r.a, 20 + Math.sin(e / 150) * 4, k), b: mix(base.r.b, ctx.spread + 16 + wave, k), s: mix(1, 1.35, k) };
      base.l = { a: mix(base.l.a, 20 - Math.sin(e / 150) * 4, k), b: mix(base.l.b, -(ctx.spread + 16) + wave, k), s: mix(1, 1.35, k) };
      base.torso += Math.sin(e / 150) * 1.5 * k;
      base.tilt = Math.sin(e / 200) * 0.1 * k;
      return base;
    }

    case 'lose': {
      const k = ease(e / 300);
      base.r = { a: mix(base.r.a, 6, k), b: mix(base.r.b, 12, k), s: mix(1, 1.1, k) };
      base.l = { a: mix(base.l.a, 6, k), b: mix(base.l.b, -12, k), s: mix(1, 1.1, k) };
      base.torso += -3 * k + Math.sin(e / 90) * 0.6 * k;
      base.headA += -3 * k;
      return base;
    }

    case 'taunt': {
      const k = Math.sin(Math.PI * clamp01(e / (dur as number)));
      base.r = { a: base.r.a + (10 + Math.sin(e / 90) * 8) * k, b: ctx.spread, s: mix(1, 1.2, k) };
      base.l = { a: base.l.a + (10 - Math.sin(e / 90) * 8) * k, b: -ctx.spread, s: mix(1, 1.2, k) };
      base.torso += Math.sin(e / 90) * 1 * k;
      return base;
    }

    case 'hit': {
      const decay = Math.exp(-e / 260);
      base.torso += -5 * decay;
      base.headA += -3 * decay;
      base.tilt = Math.sin(e / 55) * 0.22 * Math.exp(-e / 500);
      base.r = { ...base.r, b: base.r.b + 6 * decay, s: 1 + 0.25 * decay };
      base.l = { ...base.l, b: base.l.b - 6 * decay, s: 1 + 0.25 * decay };
      return base;
    }
  }
}
