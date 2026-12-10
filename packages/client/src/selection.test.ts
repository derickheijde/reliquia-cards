import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { Card, CardKind, Color, GameView } from '@boteco/shared';
import {
  emptySelection,
  moveCard,
  previewSelection,
  pruneSelection,
  setCardColor,
  toggleCard,
} from './selection.ts';

let n = 0;
const mk = (kind: CardKind, color: Color | null, value: number | null = null): Card => ({
  id: `c${++n}`,
  kind,
  color,
  value,
});
const num = (color: Color, value: number) => mk('number', color, value);

function view(over: Partial<GameView> & { hand: Card[] }): GameView {
  return {
    you: 'me',
    phase: 'playing',
    players: [
      { id: 'me', handCount: over.hand.length },
      { id: 'other', handCount: 5 },
    ],
    currentPlayerId: 'me',
    direction: 1,
    topCard: num('red', 5),
    activeColor: 'red',
    drawPileCount: 50,
    discardCount: 1,
    playableCardIds: [],
    canDraw: false,
    canPass: false,
    hasDrawn: false,
    discardHistory: [],
    lastPlay: null, lastReport: null,
    pending: null,
    unoWindows: [],
    frozen: false,
    winnerId: null,
    turn: 1,
    ...over,
  };
}

const select = (...ids: string[]) => ids.reduce((s, id) => toggleCard(s, id), emptySelection());

describe('seleção de cartas', () => {
  it('seleciona, desmarca e mantém a ordem escolhida', () => {
    let s = emptySelection();
    s = toggleCard(s, 'a');
    s = toggleCard(s, 'b');
    s = toggleCard(s, 'c');
    assert.deepEqual(s.ids, ['a', 'b', 'c']);
    s = toggleCard(s, 'b');
    assert.deepEqual(s.ids, ['a', 'c']);
  });

  it('reordena para a esquerda e para a direita, sem passar das pontas', () => {
    let s = select('a', 'b', 'c');
    s = moveCard(s, 'c', -1);
    assert.deepEqual(s.ids, ['a', 'c', 'b']);
    s = moveCard(s, 'a', -1);
    assert.deepEqual(s.ids, ['a', 'c', 'b'], 'já está na ponta');
    s = moveCard(s, 'b', 1);
    assert.deepEqual(s.ids, ['a', 'c', 'b']);
    s = moveCard(s, 'a', 1);
    assert.deepEqual(s.ids, ['c', 'a', 'b']);
  });

  it('desmarcar um coringa descarta a cor escolhida para ele', () => {
    const w = mk('wild', null);
    let s = setCardColor(select(w.id), w.id, 'green');
    assert.equal(s.colors[w.id], 'green');
    s = toggleCard(s, w.id);
    assert.deepEqual(s.colors, {});
  });
});

describe('validação antes de confirmar', () => {
  it('sem seleção: nada a mostrar e botão desabilitado', () => {
    const p = previewSelection(view({ hand: [num('red', 1)] }), emptySelection());
    assert.equal(p.canConfirm, false);
    assert.equal(p.message, null);
  });

  it('carta válida habilita o botão', () => {
    const c = num('red', 1);
    const p = previewSelection(view({ hand: [c] }), select(c.id));
    assert.ok(p.canConfirm);
    assert.equal(p.message, null);
  });

  it('carta inválida mantém o botão desabilitado e explica o motivo', () => {
    const c = num('blue', 7);
    const p = previewSelection(view({ hand: [c] }), select(c.id));
    assert.equal(p.canConfirm, false);
    assert.match(p.message!, /vermelha|mesmo número/);
  });

  it('combinação numérica de cores diferentes é válida; sequência não', () => {
    const hand = [num('red', 5), num('blue', 5), num('green', 5), num('red', 6)];
    const v = view({ hand });
    assert.ok(previewSelection(v, select(hand[0]!.id, hand[1]!.id, hand[2]!.id)).canConfirm);
    const seq = previewSelection(v, select(hand[0]!.id, hand[3]!.id));
    assert.equal(seq.canConfirm, false);
    assert.match(seq.message!, /mesmo número/);
  });

  it('coringa pede cor e só habilita depois de escolhida', () => {
    const w = mk('wild', null);
    const v = view({ hand: [w] });
    let s = select(w.id);
    let p = previewSelection(v, s);
    assert.equal(p.canConfirm, false);
    assert.deepEqual(p.missingColorIds, [w.id]);
    assert.match(p.message!, /cor/);
    s = setCardColor(s, w.id, 'blue');
    p = previewSelection(v, s);
    assert.ok(p.canConfirm);
    assert.deepEqual(p.colors, ['blue']);
  });

  it('dois +4 pedem uma cor para cada um; vale a ordem escolhida', () => {
    const a = mk('wild4', null);
    const b = mk('wild4', null);
    const v = view({ hand: [a, b] });
    let s = setCardColor(select(a.id, b.id), a.id, 'red');
    let p = previewSelection(v, s);
    assert.equal(p.canConfirm, false);
    assert.deepEqual(p.missingColorIds, [b.id]);
    s = setCardColor(s, b.id, 'green');
    p = previewSelection(v, s);
    assert.ok(p.canConfirm);
    assert.deepEqual(p.colors, ['red', 'green']);
    // reordenar troca a ordem das cores (a última cor escolhida vira a ativa)
    p = previewSelection(v, moveCard(s, a.id, 1));
    assert.deepEqual(p.colors, ['green', 'red']);
  });

  it('não mistura +2 e +4, e o motivo aparece em português', () => {
    const d = mk('draw2', 'red');
    const w = mk('wild4', null);
    const p = previewSelection(view({ hand: [d, w] }), setCardColor(select(d.id, w.id), w.id, 'red'));
    assert.equal(p.canConfirm, false);
    assert.match(p.message!, /misturar/);
  });

  it('com compra pendente só as respostas permitidas são válidas', () => {
    const top = mk('draw2', 'yellow');
    const ok = mk('draw2', 'blue');
    const wrong = num('yellow', 3);
    const v = view({
      hand: [ok, wrong],
      topCard: top,
      activeColor: 'yellow',
      pending: { total: 2, senderId: 'other' },
    });
    assert.ok(previewSelection(v, select(ok.id)).canConfirm);
    const bad = previewSelection(v, select(wrong.id));
    assert.equal(bad.canConfirm, false);
    assert.match(bad.message!, /\+2/);
  });

  it('fora da vez ou com a mesa congelada, nunca habilita', () => {
    const c = num('red', 1);
    assert.equal(previewSelection(view({ hand: [c], currentPlayerId: 'other' }), select(c.id)).canConfirm, false);
    const frozen = previewSelection(view({ hand: [c], frozen: true }), select(c.id));
    assert.equal(frozen.canConfirm, false);
    assert.match(frozen.message!, /UNO/);
  });

  it('depois de comprar, qualquer jogada válida (inclusive várias cartas) continua permitida', () => {
    const drawn = num('red', 9);
    const other = num('red', 2);
    const twin = num('blue', 9);
    const v = view({ hand: [drawn, other, twin], hasDrawn: true });
    assert.ok(previewSelection(v, select(drawn.id)).canConfirm);
    assert.ok(previewSelection(v, select(other.id)).canConfirm);
    assert.ok(previewSelection(v, select(drawn.id, twin.id)).canConfirm, 'combinação com a carta comprada');
  });
});

describe('limpeza da seleção quando o estado muda', () => {
  it('remove cartas que saíram da mão e as cores delas', () => {
    const w = mk('wild', null);
    const c = num('red', 1);
    const s = setCardColor(select(c.id, w.id), w.id, 'red');
    const pruned = pruneSelection(s, view({ hand: [w] }));
    assert.deepEqual(pruned.ids, [w.id]);
    assert.equal(pruned.colors[w.id], 'red');
  });

  it('limpa tudo quando deixou de ser a sua vez ou a mesa congelou', () => {
    const c = num('red', 1);
    assert.deepEqual(pruneSelection(select(c.id), view({ hand: [c], currentPlayerId: 'other' })).ids, []);
    assert.deepEqual(pruneSelection(select(c.id), view({ hand: [c], frozen: true })).ids, []);
  });

  it('mantém a seleção quando nada mudou', () => {
    const c = num('red', 1);
    const s = select(c.id);
    assert.equal(pruneSelection(s, view({ hand: [c] })), s);
  });
});
