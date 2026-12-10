import { PRES_RANKS, SUIT_LABEL, SUIT_SYMBOL, beats, classifySet, rankStrength } from '@boteco/shared';
import type { PCard, PresEvent, PresView } from '@boteco/shared';

/** Texto curto da carta: "7♠", "Q♥"; coringa: "🃏". */
export function pcardLabel(c: PCard): string {
  return c.rank === null ? '🃏' : `${c.rank}${SUIT_SYMBOL[c.suit!]}`;
}

export function pcardDescription(c: PCard): string {
  return c.rank === null ? 'coringa' : `${c.rank} de ${SUIT_LABEL[c.suit!]}`;
}

export const isRedCard = (c: PCard): boolean => c.suit === 'hearts' || c.suit === 'diamonds';

/** Mão em ordem: do 3 ao 2 (fraca → forte); coringas por último. */
export function sortPresHand(hand: readonly PCard[]): PCard[] {
  const key = (c: PCard) => (c.rank === null ? 99 : rankStrength(c.rank));
  return [...hand].sort((a, b) => key(a) - key(b) || String(a.suit).localeCompare(String(b.suit)) || a.id.localeCompare(b.id));
}

export interface PlayPreview {
  canConfirm: boolean;
  /** Por que a seleção não pode ser jogada (null quando está ok ou vazia). */
  message: string | null;
}

/** Confere a seleção do jogador contra a mesa (o servidor confere de novo, é ele quem decide). */
export function previewPlay(view: PresView, selected: readonly PCard[]): PlayPreview {
  if (selected.length === 0) return { canConfirm: false, message: null };
  const set = classifySet(selected);
  if (!set) {
    return {
      canConfirm: false,
      message: selected.every((c) => c.rank === null)
        ? 'Coringa não joga sozinho: combine com outras cartas.'
        : 'Escolha cartas do mesmo valor (coringas completam o conjunto).',
    };
  }
  const last = view.table[view.table.length - 1];
  const top = last ? { rank: last.rank, count: last.count } : null;
  if (top && set.count !== top.count) {
    return { canConfirm: false, message: `Jogue ${top.count === 1 ? 'uma carta' : `${top.count} cartas`}, como a da mesa.` };
  }
  if (!beats(set, top)) {
    return { canConfirm: false, message: 'Precisa ser de valor MAIOR que o da mesa (igual não cobre).' };
  }
  return { canConfirm: true, message: null };
}

/** Remove da seleção cartas que não estão mais na mão. */
export function pruneIds(ids: readonly string[], hand: readonly PCard[]): string[] {
  const have = new Set(hand.map((c) => c.id));
  return ids.filter((id) => have.has(id));
}

const countText = (n: number) => (n === 1 ? 'uma carta' : `${n} cartas`);

/** Frase de um lance do jogo. Nulo para eventos sem frase. */
export function describeEvent(ev: PresEvent, nameOf: (id: string) => string): string | null {
  const who = ev.playerId ? nameOf(ev.playerId) : '';
  switch (ev.type) {
    case 'play':
      return `${who} jogou ${countText(ev.count ?? 1)} de ${ev.rank}.`;
    case 'pass':
      return `${who} passou.`;
    case 'autopass':
      return `${who} não conseguiu cobrir e saiu da rodada.`;
    case 'trick':
      return `${who} levou a rodada e abre a próxima.`;
    case 'out':
      return `${who} ficou sem cartas!`;
    case 'hand':
      return 'Fim da partida.';
    case 'exchange':
      return 'Troca de cartas.';
    case 'deal':
      return 'Cartas distribuídas.';
    case 'game':
      return ev.playerId ? `${who} venceu o jogo!` : null;
    default:
      return null;
  }
}

export const RANK_ORDER = PRES_RANKS;
