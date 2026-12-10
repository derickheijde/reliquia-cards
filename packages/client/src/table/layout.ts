/**
 * Geometria da mesa (pura, sem Phaser).
 *  - 2 a 4 jogadores: UMA mesa quadrada com até 4 cadeiras (baixo, esquerda, cima, direita).
 *  - 5 e 6 jogadores: DUAS mesas juntas com 6 cadeiras (2 em cima, 2 embaixo, 1 em cada ponta).
 * Você sempre senta embaixo (no modo duplo, embaixo à esquerda) e os demais seguem o sentido horário.
 */

export const TABLE_W = 800;
export const TABLE_H = 520;

/** Canto do balcão com o computador (BarTube): desenho e área clicável. */
export const COMPUTER = { x: 8, y: 10, w: 132, h: 84 } as const;

export interface Point {
  x: number;
  y: number;
}
export interface Rect extends Point {
  w: number;
  h: number;
}
export type Side = 'top' | 'bottom' | 'left' | 'right';

/** Uma cadeira: onde ela está, de que lado da mesa, e onde ficam a mão fechada e o nome. */
export interface Slot {
  chair: Point;
  side: Side;
  /** Onde as cartas fechadas do jogador ficam em cima da mesa. */
  hand: Point;
  /** Onde o nome aparece. */
  label: Point;
  /** Centro do copo do jogador (à direita da mão dele, visto da cadeira). */
  mug: Point;
}

export interface TableLayout {
  mode: 'single' | 'double';
  tables: Rect[];
  /** Todas as cadeiras, em ordem horária a partir da sua. */
  slots: Slot[];
  deck: Point;
  discard: Point;
  /** Centro de cada logotipo: SEMPRE o centro da respectiva mesa. */
  logos: Point[];
  logoR: number;
  logoThick: number;
  /** Centro de cada garrafa litrão (uma por mesa). */
  bottles: Point[];
}

const SINGLE: TableLayout = {
  mode: 'single',
  tables: [{ x: 285, y: 140, w: 230, h: 230 }],
  slots: [
    { chair: { x: 400, y: 402 }, side: 'bottom', hand: { x: 400, y: 336 }, label: { x: 400, y: 466 }, mug: { x: 478, y: 338 } },
    { chair: { x: 258, y: 255 }, side: 'left', hand: { x: 310, y: 255 }, label: { x: 236, y: 304 }, mug: { x: 303, y: 336 } },
    { chair: { x: 400, y: 108 }, side: 'top', hand: { x: 400, y: 176 }, label: { x: 400, y: 58 }, mug: { x: 326, y: 172 } },
    { chair: { x: 542, y: 255 }, side: 'right', hand: { x: 490, y: 255 }, label: { x: 564, y: 304 }, mug: { x: 496, y: 194 } },
  ],
  deck: { x: 372, y: 255 },
  discard: { x: 428, y: 255 },
  logos: [{ x: 400, y: 255 }],
  logoR: 62,
  logoThick: 10,
  bottles: [{ x: 470, y: 160 }],
};

const DOUBLE: TableLayout = {
  mode: 'double',
  tables: [
    { x: 170, y: 140, w: 230, h: 230 },
    { x: 400, y: 140, w: 230, h: 230 },
  ],
  slots: [
    { chair: { x: 285, y: 402 }, side: 'bottom', hand: { x: 285, y: 336 }, label: { x: 285, y: 466 }, mug: { x: 363, y: 338 } },
    { chair: { x: 118, y: 255 }, side: 'left', hand: { x: 206, y: 255 }, label: { x: 118, y: 304 }, mug: { x: 210, y: 336 } },
    { chair: { x: 285, y: 108 }, side: 'top', hand: { x: 285, y: 176 }, label: { x: 285, y: 58 }, mug: { x: 207, y: 172 } },
    { chair: { x: 515, y: 108 }, side: 'top', hand: { x: 515, y: 176 }, label: { x: 515, y: 58 }, mug: { x: 437, y: 172 } },
    { chair: { x: 682, y: 255 }, side: 'right', hand: { x: 594, y: 255 }, label: { x: 682, y: 304 }, mug: { x: 598, y: 194 } },
    { chair: { x: 515, y: 402 }, side: 'bottom', hand: { x: 515, y: 336 }, label: { x: 515, y: 466 }, mug: { x: 593, y: 338 } },
  ],
  deck: { x: 372, y: 255 },
  discard: { x: 428, y: 255 },
  logos: [{ x: 285, y: 255 }, { x: 515, y: 255 }],
  logoR: 44,
  logoThick: 11,
  bottles: [{ x: 372, y: 160 }, { x: 574, y: 160 }],
};

/** Quais cadeiras (índices em `slots`, a partir da sua) ficam ocupadas com N jogadores. */
const USED: Record<number, number[]> = {
  2: [0, 2], // frente a frente
  3: [0, 1, 3], // você embaixo e os outros dois nas pontas
  4: [0, 1, 2, 3],
  5: [0, 1, 2, 3, 4], // a última cadeira (embaixo à direita) fica vazia
  6: [0, 1, 2, 3, 4, 5],
};

/** Cadeiras ocupadas com N jogadores (para desenhar só os copos de quem está sentado). */
export function usedSlots(playerCount: number): Slot[] {
  const layout = layoutFor(playerCount);
  return USED[Math.max(2, Math.min(6, playerCount))]!.map((i) => layout.slots[i]!);
}

export function layoutFor(playerCount: number): TableLayout {
  return playerCount <= 4 ? SINGLE : DOUBLE;
}

export interface Seat extends Slot {
  playerId: string;
  /** 0 = você; 1, 2… seguem o sentido horário da mesa. */
  order: number;
  isYou: boolean;
}

export function seatPositions(playerIds: readonly string[], youId: string): Seat[] {
  const n = playerIds.length;
  const layout = layoutFor(n);
  const used = USED[Math.max(2, Math.min(6, n))]!;
  const me = Math.max(0, playerIds.indexOf(youId));
  return playerIds.map((playerId, i) => {
    const order = (i - me + n) % n;
    const slot = layout.slots[used[order]!]!;
    return { ...slot, playerId, order, isYou: order === 0 };
  });
}

/** Quantas miniaturas de carta fechada mostrar para uma mão (o número exato vem num selo). */
export function miniCardCount(handCount: number): number {
  return Math.max(0, Math.min(handCount, 7));
}

/** Deslocamento da i-ésima miniatura num leque de `count` cartas. */
export function fanOffset(i: number, count: number, spacing = 12): number {
  return (i - (count - 1) / 2) * spacing;
}

/** Ponto de onde uma carta jogada por `playerId` parte (as cartas dele em cima da mesa). */
export function seatOf(seats: readonly Seat[], playerId: string, fallback: Point): Point {
  const s = seats.find((x) => x.playerId === playerId);
  return s ? { ...s.hand } : { ...fallback };
}
