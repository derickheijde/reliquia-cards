import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { Card, GameView } from '@boteco/shared';
import { diffViews } from './cues.ts';

let n = 0;
const num = (color: Card['color'], value: number): Card => ({ id: `c${++n}`, kind: 'number', color, value });

function view(over: Partial<GameView> = {}): GameView {
  const top = num('red', 5);
  return {
    you: 'a', phase: 'playing',
    players: [{ id: 'a', handCount: 5 }, { id: 'b', handCount: 5 }, { id: 'c', handCount: 5 }],
    currentPlayerId: 'a', direction: 1, topCard: top, activeColor: 'red',
    drawPileCount: 50, discardCount: 1, hand: [], playableCardIds: [], canDraw: false, canPass: false,
    hasDrawn: false, discardHistory: [top], lastPlay: null, lastReport: null, pending: null, unoWindows: [], frozen: false,
    winnerId: null, turn: 1, ...over,
  };
}

describe('sinais da mesa (diff de visões)', () => {
  it('primeira visão: start', () => {
    assert.deepEqual(diffViews(null, view()), [{ type: 'start' }]);
  });

  it('jogada de várias cartas: informa quantas e quais', () => {
    const c1 = num('red', 7), c2 = num('blue', 7);
    const prev = view();
    const next = view({
      players: [{ id: 'a', handCount: 3 }, { id: 'b', handCount: 5 }, { id: 'c', handCount: 5 }],
      lastPlay: { playerId: 'a', count: 2, seq: 1 }, discardHistory: [prev.topCard, c1, c2], discardCount: 3,
      topCard: c2, currentPlayerId: 'b', turn: 2,
    });
    const cues = diffViews(prev, next);
    const play = cues.find((c) => c.type === 'play');
    assert.ok(play && play.type === 'play');
    assert.equal(play.count, 2);
    assert.deepEqual(play.cards.map((c) => c.id), [c1.id, c2.id]);
    assert.ok(cues.some((c) => c.type === 'turn' && c.playerId === 'b'));
  });

  it('compra voluntária e penalidade são distinguidas', () => {
    const prev = view();
    const one = diffViews(prev, view({ players: [{ id: 'a', handCount: 6 }, { id: 'b', handCount: 5 }, { id: 'c', handCount: 5 }], drawPileCount: 49 }));
    assert.deepEqual(one.find((c) => c.type === 'draw'), { type: 'draw', playerId: 'a', count: 1, penalty: false });
    const two = diffViews(prev, view({ players: [{ id: 'a', handCount: 5 }, { id: 'b', handCount: 7 }, { id: 'c', handCount: 5 }], drawPileCount: 48 }));
    assert.deepEqual(two.find((c) => c.type === 'draw'), { type: 'draw', playerId: 'b', count: 2, penalty: true });
  });

  it('passar a vez sem comprar gera "pass"', () => {
    const cues = diffViews(view(), view({ currentPlayerId: 'b', turn: 2 }));
    assert.ok(cues.some((c) => c.type === 'pass' && c.playerId === 'a'));
  });

  it('janela de UNO: abriu, foi aceita (UNO) ou expirou', () => {
    const base = view();
    const open = view({ unoWindows: [{ playerId: 'b', msLeft: 3000 }] });
    assert.ok(diffViews(base, open).some((c) => c.type === 'uno_window' && c.playerId === 'b'));
    assert.ok(diffViews(open, base).some((c) => c.type === 'uno_called' && c.playerId === 'b'));
    const nearEnd = view({ unoWindows: [{ playerId: 'b', msLeft: 100 }] });
    assert.ok(!diffViews(nearEnd, base).some((c) => c.type === 'uno_called'), 'expirou por prazo');
    const penalized = view({ players: [{ id: 'a', handCount: 5 }, { id: 'b', handCount: 7 }, { id: 'c', handCount: 5 }], drawPileCount: 48 });
    assert.ok(!diffViews(open, penalized).some((c) => c.type === 'uno_called'), 'denunciado: não é UNO');
  });

  it('sentido, embaralhamento e fim de jogo', () => {
    const prev = view();
    assert.ok(diffViews(prev, view({ direction: -1 })).some((c) => c.type === 'direction'));
    assert.ok(diffViews(view({ drawPileCount: 0, discardCount: 40 }), view({ drawPileCount: 38, discardCount: 1 })).some((c) => c.type === 'reshuffle'));
    assert.ok(diffViews(prev, view({ phase: 'finished', winnerId: 'b' })).some((c) => c.type === 'finished' && c.winnerId === 'b'));
  });
});
