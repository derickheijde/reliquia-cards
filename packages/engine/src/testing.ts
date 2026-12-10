import { strict as assert } from 'node:assert';
import type { Card, CardKind, Color, GameAction } from '@boteco/shared';
import { applyAction, createGame } from './index.ts';
import type { GameEvent, GameState, Rng } from './index.ts';

/** Utilidades compartilhadas pelos testes do motor. */

/** Gerador determinístico (mulberry32) para testes reproduzíveis. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

let seq = 0;
export const mk = (kind: CardKind, color: Color | null, value: number | null = null): Card => ({
  id: `x${++seq}`,
  kind,
  color,
  value,
});
export const num = (color: Color, value: number) => mk('number', color, value);
export const skip = (color: Color) => mk('skip', color);
export const rev = (color: Color) => mk('reverse', color);
export const d2 = (color: Color) => mk('draw2', color);
export const w4 = () => mk('wild4', null);
export const wild = () => mk('wild', null);

/** Cartas azuis baixas que não fazem nada: enchem a mão sem criar jogadas (cor ativa ≠ azul). */
export const filler = (n = 3): Card[] => Array.from({ length: n }, (_, i) => num('blue', i + 1));

let actionSeq = 0;
export const play = (cardIds: string[], colors?: Color[]): GameAction => ({
  type: 'play',
  actionId: `t${++actionSeq}`,
  cardIds,
  ...(colors ? { chosenColors: colors } : {}),
});
export const draw = (): GameAction => ({ type: 'draw', actionId: `t${++actionSeq}` });
export const pass = (): GameAction => ({ type: 'pass', actionId: `t${++actionSeq}` });
export const uno = (): GameAction => ({ type: 'uno', actionId: `t${++actionSeq}` });
export const report = (targetId: string): GameAction => ({
  type: 'report',
  actionId: `t${++actionSeq}`,
  targetId,
});

export const base = (n = 3, seed = 1): GameState => createGame(ids(n), { rng: seeded(seed) });

/** Monta uma situação específica a partir de uma partida real. */
export function table(
  n: number,
  o: {
    /** Mãos por índice; quem não for citado recebe 3 cartas de enchimento. */
    hands?: Record<number, Card[]>;
    top?: Card;
    activeColor?: Color;
    current?: number;
    seed?: number;
  } = {},
): GameState {
  const g = base(n, o.seed ?? 1);
  for (let i = 0; i < n; i++) g.players[i]!.hand = o.hands?.[i] ?? filler(3);
  const top = o.top ?? num('yellow', 5);
  g.discardPile = [top];
  g.activeColor = o.activeColor ?? top.color ?? 'yellow';
  g.currentIndex = o.current ?? 0;
  g.hasDrawn = false;
  g.pending = null;
  g.unoWindows = [];
  g.unoDeclared = [];
  g.winnerQueue = [];
  return g;
}

export function ok(r: ReturnType<typeof applyAction>): GameEvent[] {
  assert.ok(r.ok, r.ok ? '' : `${r.code}: ${r.message}`);
  return r.events;
}

export function expectFail(r: ReturnType<typeof applyAction>, code: string): void {
  assert.ok(!r.ok, 'deveria ter falhado');
  assert.equal(r.code, code, r.ok ? '' : r.message);
}
