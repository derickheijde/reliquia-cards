import { randomInt } from 'node:crypto';
import { COLORS } from '@boteco/shared';
import type { Card } from '@boteco/shared';

/** Gerador de números em [0, 1). Injetável para testes determinísticos. */
export type Rng = () => number;

export const secureRng: Rng = () => randomInt(0, 2 ** 32) / 2 ** 32;

export const CARDS_PER_DECK = 108;

/** Embaralha (Fisher–Yates) e devolve uma NOVA lista; a original não é alterada. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** Um baralho completo de 108 cartas, com ids únicos prefixados pelo número do baralho. */
export function buildDeck(deckIndex: number): Card[] {
  const d = `d${deckIndex}`;
  const cards: Card[] = [];

  for (const color of COLORS) {
    cards.push({ id: `${d}-${color}-0-a`, kind: 'number', color, value: 0 });
    for (let n = 1; n <= 9; n++) {
      for (const copy of ['a', 'b']) {
        cards.push({ id: `${d}-${color}-${n}-${copy}`, kind: 'number', color, value: n });
      }
    }
    for (const kind of ['skip', 'reverse', 'draw2'] as const) {
      for (const copy of ['a', 'b']) {
        cards.push({ id: `${d}-${color}-${kind}-${copy}`, kind, color, value: null });
      }
    }
  }
  for (const kind of ['wild', 'wild4'] as const) {
    for (const copy of ['a', 'b', 'c', 'd']) {
      cards.push({ id: `${d}-${kind}-${copy}`, kind, color: null, value: null });
    }
  }
  return cards;
}

export function buildDecks(count: 1 | 2): Card[] {
  const all: Card[] = [];
  for (let i = 1; i <= count; i++) all.push(...buildDeck(i));
  return all;
}
