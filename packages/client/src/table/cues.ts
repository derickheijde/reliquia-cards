import type { Card, GameView } from '@boteco/shared';

/**
 * Compara duas visões consecutivas e diz O QUE aconteceu (para animação e som).
 * Puro e testável: não depende de Phaser nem do navegador.
 */
export type TableCue =
  | { type: 'start' }
  | { type: 'play'; playerId: string; count: number; cards: Card[] }
  | { type: 'draw'; playerId: string; count: number; penalty: boolean }
  | { type: 'pass'; playerId: string }
  | { type: 'turn'; playerId: string }
  | { type: 'direction'; direction: 1 | -1 }
  | { type: 'uno_window'; playerId: string }
  | { type: 'uno_called'; playerId: string }
  | { type: 'reshuffle' }
  | { type: 'finished'; winnerId: string | null };

/** Abaixo disto, uma janela que sumiu foi por prazo, não por alguém apertar UNO. */
const EXPIRY_MARGIN_MS = 400;

export function diffViews(prev: GameView | null, next: GameView): TableCue[] {
  if (!prev || prev.you !== next.you) return [{ type: 'start' }];
  const cues: TableCue[] = [];

  const played = next.lastPlay && (!prev.lastPlay || next.lastPlay.seq !== prev.lastPlay.seq);
  if (played && next.lastPlay) {
    const { playerId, count } = next.lastPlay;
    const cards = next.discardHistory.slice(-count);
    cues.push({ type: 'play', playerId, count, cards });
  }

  if (next.drawPileCount > prev.drawPileCount && next.discardCount < prev.discardCount) {
    cues.push({ type: 'reshuffle' });
  }

  for (const p of next.players) {
    const before = prev.players.find((x) => x.id === p.id)?.handCount;
    if (before === undefined) continue;
    const gained = p.handCount - before;
    if (gained > 0) {
      // Ganhou cartas sem ter jogado: compra (1 = voluntária; 2+ = penalidade ou pilha).
      cues.push({ type: 'draw', playerId: p.id, count: gained, penalty: gained > 1 });
    }
  }

  if (
    !played &&
    next.turn !== prev.turn &&
    next.currentPlayerId !== prev.currentPlayerId &&
    !cues.some((c) => c.type === 'draw' && c.count === 1) &&
    next.drawPileCount === prev.drawPileCount
  ) {
    cues.push({ type: 'pass', playerId: prev.currentPlayerId });
  }

  if (next.direction !== prev.direction) cues.push({ type: 'direction', direction: next.direction });

  for (const w of next.unoWindows) {
    if (!prev.unoWindows.some((x) => x.playerId === w.playerId)) {
      cues.push({ type: 'uno_window', playerId: w.playerId });
    }
  }
  for (const w of prev.unoWindows) {
    const still = next.unoWindows.some((x) => x.playerId === w.playerId);
    const gained =
      (next.players.find((p) => p.id === w.playerId)?.handCount ?? 0) >
      (prev.players.find((p) => p.id === w.playerId)?.handCount ?? 0);
    const replaced = next.lastPlay?.playerId === w.playerId && played;
    if (!still && !gained && !replaced && w.msLeft > EXPIRY_MARGIN_MS) {
      cues.push({ type: 'uno_called', playerId: w.playerId });
    }
  }

  if (next.currentPlayerId !== prev.currentPlayerId && next.phase === 'playing') {
    cues.push({ type: 'turn', playerId: next.currentPlayerId });
  }
  if (next.phase === 'finished' && prev.phase !== 'finished') {
    cues.push({ type: 'finished', winnerId: next.winnerId });
  }
  return cues;
}
