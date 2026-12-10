import type { Card, Color } from '@boteco/shared';

/** Cores das cartas (as mesmas do CSS) e símbolos, compartilhados pela mesa gráfica. */
export const CARD_COLORS: Record<Color, number> = {
  red: 0xd6281f,
  blue: 0x1b5fb5,
  green: 0x2f8f4e,
  yellow: 0xf4b22a,
};

export const KIND_SYMBOL: Record<Card['kind'], string> = {
  number: '',
  skip: '⊘',
  reverse: '⇄',
  draw2: '+2',
  wild: '★',
  wild4: '+4',
};

export const cardSymbol = (card: Card): string =>
  card.kind === 'number' ? String(card.value) : KIND_SYMBOL[card.kind];

export function describeCue(_name: string, cue: { type: string; count?: number; penalty?: boolean }): string | null {
  switch (cue.type) {
    case 'play':
      return `${cue.count} ${cue.count === 1 ? 'carta' : 'cartas'}!`;
    case 'draw':
      return cue.penalty ? `comprou ${cue.count} 😬` : 'comprou 1';
    case 'pass':
      return 'passou a vez';
    case 'uno_called':
      return 'UNO!';
    default:
      return null;
  }
}
