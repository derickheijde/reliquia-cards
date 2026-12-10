import type { Appearance } from '@boteco/shared';
import type { Painter } from './painter.ts';
import type { Pose, PoseCtx } from './pose.ts';
import { restPose } from './pose.ts';

/** Paletas (a ordem é a mesma das opções do editor; as quantidades vêm de LOOK_COUNTS). */
export const SKIN_COLORS = [0xfde0c8, 0xf1c27d, 0xd9a066, 0xb9794a, 0x8a5530, 0x5b3a24] as const;
export const HAIR_COLORS = [0x1f1a17, 0x4a2c17, 0x7a4a24, 0xe0b85a, 0xb5481f, 0xb9b9b9, 0x3b6fd6, 0xe86aa8] as const;
export const OUTFIT_COLORS = [0xd1443a, 0xf08a24, 0xe9c53a, 0x3f9b57, 0x2aa6a0, 0x3b6fd6, 0x8a4fc4, 0x3a3a40] as const;

export const SKIN_NAMES = ['Clara', 'Bege', 'Morena clara', 'Morena', 'Escura', 'Bem escura'];
export const HAIR_COLOR_NAMES = ['Preto', 'Castanho escuro', 'Castanho', 'Loiro', 'Ruivo', 'Grisalho', 'Azul', 'Rosa'];
export const OUTFIT_COLOR_NAMES = ['Vermelho', 'Laranja', 'Amarelo', 'Verde', 'Turquesa', 'Azul', 'Roxo', 'Preto'];
export const HAIR_STYLE_NAMES = ['Curto', 'Médio', 'Longo', 'Rabo de cavalo', 'Coque', 'Volumoso'];
export const OUTFIT_STYLE_NAMES = ['Camiseta', 'Manga longa', 'Jaqueta', 'Regata', 'Moletom'];

const shade = (c: number, f: number): number => {
  const r = Math.max(0, Math.min(255, Math.round(((c >> 16) & 255) * f)));
  const g = Math.max(0, Math.min(255, Math.round(((c >> 8) & 255) * f)));
  const b = Math.max(0, Math.min(255, Math.round((c & 255) * f)));
  return (r << 16) | (g << 8) | b;
};

export interface DrawOpts {
  /** Centro da cadeira (onde o personagem senta). */
  x: number;
  y: number;
  /** Direção "para frente" (rumo à mesa), vetor unitário. */
  fx: number;
  fy: number;
  pose: Pose;
  ctx: PoseCtx;
  /** Quantas cartas fechadas ele segura na mesa (0 a 7). */
  cards: number;
  /** Cartas jogadas ou cartas na mão aparecem na distância ctx.rest. */
  scale?: number;
}

/** Ponto do mundo → coordenadas locais do personagem (a: frente, b: direita), relativas à cadeira. */
export function toLocal(chair: { x: number; y: number }, fx: number, fy: number, pt: { x: number; y: number }): { a: number; b: number } {
  const dx = pt.x - chair.x;
  const dy = pt.y - chair.y;
  return { a: dx * fx + dy * fy, b: dx * -fy + dy * fx };
}

/** Calcula o contexto de pose (distâncias) a partir do desenho geométrico da cadeira e da mão. */
export function poseCtxFor(chair: { x: number; y: number }, hand: { x: number; y: number }, table: { x: number; y: number }): PoseCtx {
  return {
    rest: Math.hypot(hand.x - chair.x, hand.y - chair.y),
    reach: Math.hypot(table.x - chair.x, table.y - chair.y),
    spread: 20,
  };
}

/**
 * Desenha o personagem visto de cima, sentado, de frente para a mesa, com as cartas nas mãos.
 * Só usa as operações do Painter, então roda no Phaser, num <canvas> e nos testes.
 */
export function drawCharacter(p: Painter, look: Appearance, o: DrawOpts): void {
  const { x, y, fx, fy, pose } = o;
  const sc = o.scale ?? 1;
  const vx = -fy;
  const vy = fx;
  /** Coordenada local (a: frente, b: direita) para o mundo. */
  const W = (a: number, b: number): [number, number] => [x + (fx * a + vx * b) * sc, y + (fy * a + vy * b) * sc];
  const poly = (pts: Array<[number, number]>, color: number, alpha = 1) => p.poly(pts.map(([a, b]) => W(a, b)), color, alpha);
  const ell = (a0: number, b0: number, ra: number, rb: number, color: number, alpha = 1, rot = 0) => {
    const pts: Array<[number, number]> = [];
    for (let k = 0; k < 22; k++) {
      const t = (k / 22) * Math.PI * 2;
      const ea = Math.cos(t) * ra;
      const eb = Math.sin(t) * rb;
      pts.push([a0 + ea * Math.cos(rot) - eb * Math.sin(rot), b0 + ea * Math.sin(rot) + eb * Math.cos(rot)]);
    }
    poly(pts, color, alpha);
  };
  const dot = (a: number, b: number, r: number, color: number, alpha = 1) => {
    const [px, py] = W(a, b);
    p.circle(px, py, r * sc, color, alpha);
  };
  const seg = (a1: number, b1: number, a2: number, b2: number, w: number, color: number) => {
    const [x1, y1] = W(a1, b1);
    const [x2, y2] = W(a2, b2);
    p.line(x1, y1, x2, y2, w * sc, color);
  };

  const skin = SKIN_COLORS[look.skin % SKIN_COLORS.length]!;
  const hair = HAIR_COLORS[look.hairColor % HAIR_COLORS.length]!;
  const cloth = OUTFIT_COLORS[look.outfitColor % OUTFIT_COLORS.length]!;
  const female = look.body === 'f';
  const style = look.outfitStyle;
  const sleeveless = style === 3;
  const longSleeve = style === 1 || style === 2 || style === 4;
  const halfW = (female ? 20 : 24) - (sleeveless ? 3 : 0);
  const t = pose.torso;

  // sombra sob a cadeira
  ell(-1, 0, 27, 29, 0x000000, 0.22);

  // capuz do moletom (atrás do pescoço)
  if (style === 4) ell(t - 8, 0, 8, 10, shade(cloth, 0.8));
  // cabelo longo cai atrás, por cima do tronco
  const hairBack = (): void => {
    if (look.hairStyle === 2) ell(pose.headA - 9, pose.headB, 15, female ? 14 : 13, hair);
    if (look.hairStyle === 1) ell(pose.headA - 6, pose.headB, 11, 13, hair);
  };

  // ---- tronco
  ell(t, 0, 14, halfW, cloth);
  ell(t + 1, 0, 10, halfW - 6, shade(cloth, 1.12), 0.55);
  if (sleeveless) {
    ell(t, -halfW + 1, 5, 5, skin);
    ell(t, halfW - 1, 5, 5, skin);
  }

  // ---- molde feminino: busto à frente do tronco
  if (female) {
    for (const s of [-1, 1]) {
      ell(t + 11, s * 6.5, 6.2, 5.6, shade(cloth, 0.82), 0.9);
      ell(t + 11.5, s * 6.5, 5.2, 4.6, shade(cloth, 1.1));
    }
  }

  // ---- braços (ombro → cotovelo → mão)
  const arm = (side: 1 | -1, h: { a: number; b: number; s: number }): void => {
    const sa = t;
    const sb = side * (halfW - 3);
    const ea = (sa + h.a) / 2 - 5;
    const eb = (sb + h.b) / 2 + side * 7;
    const upper = sleeveless ? skin : cloth;
    const fore = longSleeve ? cloth : skin;
    seg(sa, sb, ea, eb, 10, upper);
    seg(ea, eb, h.a, h.b, 8, fore);
  };
  arm(-1, pose.l);
  arm(1, pose.r);

  // ---- jaqueta: zíper e gola
  if (style === 2) {
    seg(t - 6, 0, t + 8, 0, 1.6, shade(cloth, 0.6));
    poly([[t + 7, -5], [t + 11, 0], [t + 7, 5], [t + 3, 0]], shade(cloth, 1.25), 0.9);
  }

  // ---- cartas fechadas na mão (leque)
  const n = Math.max(0, Math.min(7, o.cards));
  for (let i = 0; i < n; i++) {
    const b = (i - (n - 1) / 2) * 9;
    const a = o.ctx.rest;
    const ang = (i - (n - 1) / 2) * 0.07;
    const card = (hw: number, hh: number, color: number, alpha = 1) => {
      const pts: Array<[number, number]> = [[-hh, -hw], [-hh, hw], [hh, hw], [hh, -hw]].map(([ca, cb]) => [
        a + ca! * Math.cos(ang) - cb! * Math.sin(ang),
        b + ca! * Math.sin(ang) + cb! * Math.cos(ang),
      ]);
      poly(pts, color, alpha);
    };
    card(13.5, 19.5, 0x3a2410);
    card(12.5, 18.5, 0xf5d9a8);
    card(10, 16, 0x5a2d0c);
    dot(a, b, 4, 0xe0a030);
  }

  // ---- mãos (por cima das cartas)
  const hand = (h: { a: number; b: number; s: number }): void => {
    ell(h.a, h.b, 5.4 * h.s, 5 * h.s, shade(skin, 0.82), 0.5);
    dot(h.a, h.b, 4.6 * h.s, skin);
  };
  hand(pose.l);
  // carta que está sendo jogada (na mão direita)
  if (pose.card) {
    const ca = pose.r.a + 8;
    poly([[ca - 12, pose.r.b - 8.5], [ca - 12, pose.r.b + 8.5], [ca + 12, pose.r.b + 8.5], [ca + 12, pose.r.b - 8.5]], 0x3a2410);
    poly([[ca - 11, pose.r.b - 7.5], [ca - 11, pose.r.b + 7.5], [ca + 11, pose.r.b + 7.5], [ca + 11, pose.r.b - 7.5]], 0xfffaf0);
  }
  if (pose.mug) {
    const [ma, mb] = [pose.r.a + 3, pose.r.b + 2];
    ell(ma, mb + 7, 3, 2, 0xf5f1e6, 1); // alça
    dot(ma, mb, 7.5, 0xf5f1e6);
    dot(ma, mb, 6, 0xe8a317);
    dot(ma - 1, mb - 1.5, 2.2, 0xfffbe8, 0.9);
    dot(ma + 1.5, mb + 1.5, 1.6, 0xfffbe8, 0.8);
  }
  hand(pose.r);

  // ---- cabeça (gira em torno do próprio centro)
  const ha = pose.headA;
  const hb = pose.headB;
  const rot = pose.tilt;
  const H = (a: number, b: number): [number, number] => [ha + a * Math.cos(rot) - b * Math.sin(rot), hb + a * Math.sin(rot) + b * Math.cos(rot)];
  const hd = (a: number, b: number, r: number, color: number, alpha = 1) => {
    const [pa, pb] = H(a, b);
    dot(pa, pb, r, color, alpha);
  };
  const he = (a: number, b: number, ra: number, rb: number, color: number, alpha = 1) => {
    const [pa, pb] = H(a, b);
    ell(pa, pb, ra, rb, color, alpha, rot);
  };

  hairBack();
  const headR = female ? 10.3 : 11.2;
  hd(-1, -headR + 0.5, 2.6, skin); // orelhas
  hd(-1, headR - 0.5, 2.6, skin);
  hd(0, 0, headR, skin);
  hd(headR - 1.2, 0, 1.6, shade(skin, 0.85), 0.8); // nariz

  // topo do cabelo (deixa só a testa à mostra, na frente)
  switch (look.hairStyle) {
    case 0:
      hd(-2.8, 0, headR + 0.3, hair);
      break;
    case 1:
      hd(-2.8, 0, headR + 0.6, hair);
      hd(-3, -headR + 1, 5, hair);
      hd(-3, headR - 1, 5, hair);
      break;
    case 2:
      hd(-2.5, 0, headR + 0.8, hair);
      break;
    case 3:
      he(-13, 0, 5, 3.4, hair); // rabo para trás
      he(-19, 0, 5, 3, hair);
      hd(-2.8, 0, headR + 0.3, hair);
      hd(-10, 0, 2, shade(cloth, 1.1));
      break;
    case 4:
      hd(-2.8, 0, headR + 0.3, hair);
      hd(-3.5, 0, 6.2, shade(hair, 1.15));
      hd(-3.5, 0, 3.4, shade(hair, 0.85));
      break;
    default:
      hd(-3.5, 0, headR + 4.2, hair);
      break;
  }
  hd(-4, -3, 3, shade(hair, 1.35), 0.35); // brilho
}

/** Desenha só o personagem, sentado de frente para cima (usado no editor e nas listas). */
export function drawPreview(p: Painter, look: Appearance, cx: number, cy: number, scale: number, clock = 0, cards = 5): void {
  const ctx: PoseCtx = { rest: 60, reach: 120, spread: 20 };
  drawCharacter(p, look, { x: cx, y: cy, fx: 0, fy: -1, pose: restPose(ctx, clock), ctx, cards, scale });
}
