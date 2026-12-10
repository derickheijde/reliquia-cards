import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { Card, GameView } from '@boteco/shared';
import { diffViews } from './cues.ts';
import { reactionsFor } from './reactions.ts';

let n = 0;
const card = (kind: Card['kind'], color: Card['color'] = 'red', value?: number): Card => ({ id: `c${++n}`, kind, color, ...(value !== undefined ? { value } : {}) }) as Card;

function view(over: Partial<GameView> = {}): GameView {
  const top = card('number', 'red', 5);
  return {
    you: 'a', phase: 'playing',
    players: [{ id: 'a', handCount: 5 }, { id: 'b', handCount: 5 }, { id: 'c', handCount: 5 }],
    currentPlayerId: 'a', direction: 1, topCard: top, activeColor: 'red',
    drawPileCount: 50, discardCount: 1, hand: [], playableCardIds: [], canDraw: false, canPass: false,
    hasDrawn: false, discardHistory: [top], lastPlay: null, lastReport: null, pending: null, unoWindows: [], frozen: false,
    winnerId: null, turn: 1, ...over,
  };
}

/** Jogada de `who` com `played`; `extra` ajusta a visão seguinte. */
function playStep(prev: GameView, who: string, played: Card[], extra: Partial<GameView>): GameView {
  const players = prev.players.map((p) => (p.id === who ? { ...p, handCount: p.handCount - played.length } : p));
  return view({
    ...prev, players, discardHistory: [...prev.discardHistory, ...played], discardCount: prev.discardCount + played.length,
    topCard: played[played.length - 1]!, lastPlay: { playerId: who, count: played.length, seq: (prev.lastPlay?.seq ?? 0) + 1 },
    turn: prev.turn + 1, ...extra,
  });
}
const run = (prev: GameView, next: GameView) => reactionsFor(prev, next, diffViews(prev, next), () => 0.1);
const of = (rs: ReturnType<typeof run>, id: string) => rs.filter((r) => r.playerId === id);

describe('reações dos personagens no UNO', () => {
  it('sem visão anterior ou jogada: nada acontece', () => {
    assert.deepEqual(reactionsFor(null, view(), [], () => 0), []);
    assert.deepEqual(run(view(), view({ turn: 2 })), []);
  });

  it('jogar uma carta comum: só a animação de jogar, sem balão', () => {
    const prev = view();
    const next = playStep(prev, 'a', [card('number', 'red', 7)], { currentPlayerId: 'b' });
    const rs = run(prev, next);
    assert.deepEqual(rs, [{ playerId: 'a', move: { kind: 'play' } }]);
  });

  it('+2: quem jogou faz cara de sacana e quem vai comprar reage (surpreso ou bravo)', () => {
    const prev = view();
    const next = playStep(prev, 'a', [card('draw2')], { currentPlayerId: 'b', pending: { total: 2, senderId: 'a' } });
    const rs = run(prev, next);
    assert.ok(of(rs, 'a').some((r) => r.emoji === '😏'));
    const victim = of(rs, 'b');
    assert.equal(victim.length, 1);
    assert.equal(victim[0]!.move?.kind, 'hit');
    assert.ok(['😮', '😠'].includes(victim[0]!.emoji!));
  });

  it('+4 é 😈; bloqueio comum faz o próximo perder a vez e reagir', () => {
    const prev = view();
    const w4 = playStep(prev, 'a', [card('wild4', 'wild' as Card['color'])], { currentPlayerId: 'b', pending: { total: 4, senderId: 'a' } });
    assert.ok(of(run(prev, w4), 'a').some((r) => r.emoji === '😈'));
    const skip = playStep(prev, 'a', [card('skip')], { currentPlayerId: 'c' });
    const rs = run(prev, skip);
    assert.ok(of(rs, 'a').some((r) => r.emoji === '😏'));
    assert.equal(of(rs, 'b')[0]!.move?.kind, 'hit', 'quem seria o próximo é a vítima');
    assert.equal(of(rs, 'c').length, 0);
  });

  it('bloqueio que cancela a compra: aliviado ao salvar-se, bravo quem mandou a compra', () => {
    const prev = view({ currentPlayerId: 'b', pending: { total: 2, senderId: 'a' } });
    const next = playStep(prev, 'b', [card('skip')], { currentPlayerId: 'c', pending: null });
    const rs = run(prev, next);
    assert.ok(of(rs, 'b').some((r) => r.emoji === '😌'));
    assert.ok(of(rs, 'a').some((r) => r.emoji === '😠' && r.move?.kind === 'hit'));
  });

  it('inversor: normal (vítima = quem ia jogar) e sobre compra (vítima = quem mandou)', () => {
    const prev = view();
    const rev = playStep(prev, 'a', [card('reverse')], { direction: -1, currentPlayerId: 'c' });
    assert.equal(of(run(prev, rev), 'b')[0]!.move?.kind, 'hit');
    const pend = view({ currentPlayerId: 'b', pending: { total: 2, senderId: 'c' } });
    const back = playStep(pend, 'b', [card('reverse')], { currentPlayerId: 'c', pending: { total: 2, senderId: 'b' } });
    const rs = run(pend, back);
    assert.ok(of(rs, 'b').some((r) => r.emoji === '😏'));
    assert.equal(of(rs, 'c')[0]!.move?.kind, 'hit');
  });

  it('comprar: animação de comprar; pagar uma pilha ainda mostra 😩', () => {
    const prev = view();
    const one = view({ players: [{ id: 'a', handCount: 6 }, { id: 'b', handCount: 5 }, { id: 'c', handCount: 5 }], drawPileCount: 49, hasDrawn: true });
    assert.deepEqual(run(prev, one), [{ playerId: 'a', move: { kind: 'draw' }, emoji: undefined }]);
    const pend = view({ currentPlayerId: 'a', pending: { total: 2, senderId: 'c' } });
    const paid = view({ players: [{ id: 'a', handCount: 7 }, { id: 'b', handCount: 5 }, { id: 'c', handCount: 5 }], drawPileCount: 48, currentPlayerId: 'b', turn: 2 });
    assert.equal(of(run(pend, paid), 'a')[0]!.emoji, '😩');
  });

  it('denúncia de UNO: denunciante comemora, denunciado perde (🎉 se cancelou a vitória)', () => {
    const prev = view({ unoWindows: [{ playerId: 'b', msLeft: 2000 }], players: [{ id: 'a', handCount: 5 }, { id: 'b', handCount: 1 }, { id: 'c', handCount: 5 }] });
    const next = view({
      unoWindows: [], players: [{ id: 'a', handCount: 5 }, { id: 'b', handCount: 3 }, { id: 'c', handCount: 5 }],
      lastReport: { reporterId: 'c', targetId: 'b', seq: 1 },
    });
    const rs = run(prev, next);
    assert.deepEqual(of(rs, 'c'), [{ playerId: 'c', move: { kind: 'win', ms: 2500 }, emoji: '😎' }]);
    assert.deepEqual(of(rs, 'b'), [{ playerId: 'b', move: { kind: 'lose', ms: 2500 }, emoji: '😭' }], 'a compra da multa não vira 2ª reação');
    const zero = view({ unoWindows: [{ playerId: 'b', msLeft: 2000 }], players: [{ id: 'a', handCount: 5 }, { id: 'b', handCount: 0 }, { id: 'c', handCount: 5 }] });
    assert.equal(of(run(zero, next), 'c')[0]!.emoji, '🎉');
    // a mesma denúncia não é reanunciada
    assert.deepEqual(run(next, view({ ...next, turn: 5 })), []);
  });

  it('apertar UNO a tempo: grita UNO', () => {
    const prev = view({ unoWindows: [{ playerId: 'b', msLeft: 2000 }] });
    const next = view({ unoWindows: [] });
    assert.deepEqual(run(prev, next), [{ playerId: 'b', move: { kind: 'uno' }, emoji: '🗣️' }]);
  });
});
