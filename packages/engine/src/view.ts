import type { GameView } from '@boteco/shared';
import { currentPlayer, isFrozen, playableCards, topCard } from './game.ts';
import type { GameState } from './game.ts';

export interface ViewOptions {
  /** Tempo restante (ms) de uma janela de UNO. O relógio é do servidor; o motor não tem. */
  unoMsLeft?: (windowId: number) => number;
}

/**
 * Visão de UM jogador: dados públicos + a própria mão.
 * Não inclui as mãos dos outros nem o conteúdo/ordem do monte de compra.
 */
export function getPlayerView(
  state: GameState,
  playerId: string,
  options: ViewOptions = {},
): GameView | null {
  const index = state.players.findIndex((p) => p.id === playerId);
  if (index < 0) return null;
  const me = state.players[index]!;

  const frozen = isFrozen(state);
  const myTurn = state.phase === 'playing' && index === state.currentIndex;
  const playable = myTurn ? playableCards(state, index).map((c) => c.id) : [];

  return {
    you: me.id,
    phase: state.phase,
    players: state.players.map((p) => ({ id: p.id, handCount: p.hand.length })),
    currentPlayerId: currentPlayer(state).id,
    direction: state.direction,
    topCard: topCard(state),
    activeColor: state.activeColor,
    drawPileCount: state.drawPile.length,
    discardCount: state.discardPile.length,
    hand: [...me.hand],
    playableCardIds: playable,
    canDraw: myTurn && !frozen && !state.hasDrawn,
    canPass: myTurn && !frozen && state.pending === null,
    hasDrawn: myTurn && state.hasDrawn,
    discardHistory: [...state.discardPile],
    lastPlay: state.lastPlay ? { ...state.lastPlay } : null,
    lastReport: state.lastReport ? { ...state.lastReport } : null,
    pending: state.pending ? { total: state.pending.total, senderId: state.pending.senderId } : null,
    unoWindows: state.unoWindows.map((w) => ({
      playerId: w.playerId,
      msLeft: options.unoMsLeft?.(w.id) ?? 0,
    })),
    frozen,
    winnerId: state.winnerId,
    turn: state.turn,
  };
}
