import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { COLORS, canLead, evaluatePlay } from '@boteco/shared';
import type { Card, Color, GameAction } from '@boteco/shared';
import {
  applyAction,
  buildDeck,
  closeUnoWindow,
  contextOf,
  countCards,
  createGame,
  drawCards,
  getPlayerView,
  removePlayer,
  topCard,
} from './index.ts';
import type { GameState } from './index.ts';
import {
  base,
  d2,
  draw,
  expectFail,
  filler,
  ids,
  mk,
  num,
  ok,
  pass,
  play,
  report,
  rev,
  seeded,
  skip,
  table,
  uno,
  w4,
  wild,
} from './testing.ts';

const idsOf = (cards: Card[]) => cards.map((c) => c.id).sort();
const playableOf = (g: GameState, player: string) => [...getPlayerView(g, player)!.playableCardIds].sort();
const handOf = (g: GameState, i: number) => g.players[i]!.hand;

// ======================================================================
describe('cartas numéricas repetidas (8.1)', () => {
  const setup = () => {
    const hand = [num('red', 5), num('blue', 5), num('green', 5), num('red', 6), num('red', 7), ...filler(2)];
    return { g: table(2, { top: num('red', 5), hands: { 0: hand, 1: filler(4) } }), hand };
  };

  it('aceita o mesmo número em cores diferentes; a última carta define a cor ativa', () => {
    const { g, hand } = setup();
    ok(applyAction(g, 'p0', play([hand[0]!.id, hand[1]!.id, hand[2]!.id])));
    assert.equal(g.activeColor, 'green');
    assert.equal(topCard(g).id, hand[2]!.id);
    assert.equal(g.discardPile.length, 4);
    assert.equal(g.currentIndex, 1, 'a combinação é uma única jogada');
  });

  it('a ordem escolhida pelo jogador vale (a primeira só precisa ser válida)', () => {
    const { g, hand } = setup();
    ok(applyAction(g, 'p0', play([hand[1]!.id, hand[2]!.id, hand[0]!.id])));
    assert.equal(g.activeColor, 'red');
  });

  it('recusa sequências numéricas e números diferentes', () => {
    const { g, hand } = setup();
    expectFail(applyAction(g, 'p0', play([hand[0]!.id, hand[3]!.id, hand[4]!.id])), 'INVALID_PLAY');
    expectFail(applyAction(g, 'p0', play([hand[3]!.id, hand[1]!.id])), 'INVALID_PLAY');
    assert.equal(handOf(g, 0).length, 7, 'nada mudou');
  });

  it('a primeira carta precisa ser válida sobre a mesa', () => {
    const g = table(2, {
      top: num('red', 5),
      hands: { 0: [num('blue', 8), num('green', 8), ...filler(3)] },
    });
    const [a, b] = handOf(g, 0) as [Card, Card];
    expectFail(applyAction(g, 'p0', play([a.id, b.id])), 'INVALID_PLAY');
  });

  it('número não combina com carta de ação', () => {
    const g = table(2, { top: num('red', 5), hands: { 0: [num('red', 5), d2('red'), ...filler(3)] } });
    const [a, b] = handOf(g, 0) as [Card, Card];
    expectFail(applyAction(g, 'p0', play([a.id, b.id])), 'INVALID_PLAY');
  });
});

// ======================================================================
describe('+2 repetidos (8.2)', () => {
  it('exemplo da especificação: +2 amarelo, vermelho e azul somam 6', () => {
    const hand = [d2('yellow'), d2('red'), d2('blue'), ...filler(2)];
    const g = table(3, { top: d2('yellow'), hands: { 0: hand } });
    ok(applyAction(g, 'p0', play([hand[0]!.id, hand[1]!.id, hand[2]!.id])));
    assert.equal(g.pending?.total, 6);
    assert.equal(g.pending?.senderId, 'p0');
    assert.equal(g.activeColor, 'blue');
    assert.equal(g.currentIndex, 1);
  });

  it('o primeiro +2 precisa ser válido sobre a mesa', () => {
    const hand = [d2('red'), d2('blue'), ...filler(3)];
    const g = table(3, { top: num('yellow', 5), hands: { 0: hand } });
    expectFail(applyAction(g, 'p0', play([hand[0]!.id, hand[1]!.id])), 'INVALID_PLAY');
  });

  it('não mistura +2 com +4 nem com outras cartas', () => {
    const hand = [d2('yellow'), w4(), num('yellow', 1), ...filler(2)];
    const g = table(3, { top: num('yellow', 5), hands: { 0: hand } });
    expectFail(applyAction(g, 'p0', play([hand[0]!.id, hand[1]!.id], ['red'])), 'INVALID_PLAY');
    expectFail(applyAction(g, 'p0', play([hand[0]!.id, hand[2]!.id])), 'INVALID_PLAY');
  });
});

describe('+4 repetidos (8.3)', () => {
  it('exemplo da especificação: dois +4 (vermelho, verde) somam 8 e a cor ativa é verde', () => {
    const hand = [w4(), w4(), ...filler(3)];
    const g = table(3, { top: num('yellow', 5), hands: { 0: hand } });
    ok(applyAction(g, 'p0', play([hand[0]!.id, hand[1]!.id], ['red', 'green'])));
    assert.equal(g.pending?.total, 8);
    assert.equal(g.activeColor, 'green');
  });

  it('exige uma cor para cada +4 e cores válidas', () => {
    const hand = [w4(), w4(), ...filler(3)];
    const g = table(3, { top: num('yellow', 5), hands: { 0: hand } });
    const both = [hand[0]!.id, hand[1]!.id];
    expectFail(applyAction(g, 'p0', play(both)), 'COLOR_REQUIRED');
    expectFail(applyAction(g, 'p0', play(both, ['red'])), 'COLOR_REQUIRED');
    expectFail(applyAction(g, 'p0', play(both, ['red', 'green', 'blue'])), 'INVALID_COLOR');
    expectFail(applyAction(g, 'p0', play(both, ['red', 'roxo' as Color])), 'INVALID_COLOR');
    assert.equal(g.pending, null);
  });

  it('+4 é jogável sobre qualquer carta, sem a restrição do UNO oficial', () => {
    const hand = [w4(), num('yellow', 1), ...filler(3)];
    const g = table(3, { top: num('yellow', 5), hands: { 0: hand } });
    assert.ok(playableOf(g, 'p0').includes(hand[0]!.id));
    ok(applyAction(g, 'p0', play([hand[0]!.id], ['blue'])));
  });
});

describe('limitações das combinações (8.4)', () => {
  it('recusa vários bloqueios, inversores ou coringas comuns', () => {
    const hand = [skip('yellow'), skip('red'), rev('yellow'), rev('red'), wild(), wild(), ...filler(2)];
    const g = table(3, { top: num('yellow', 5), hands: { 0: hand } });
    expectFail(applyAction(g, 'p0', play([hand[0]!.id, hand[1]!.id])), 'INVALID_PLAY');
    expectFail(applyAction(g, 'p0', play([hand[2]!.id, hand[3]!.id])), 'INVALID_PLAY');
    expectFail(applyAction(g, 'p0', play([hand[4]!.id, hand[5]!.id], ['red', 'red'])), 'INVALID_PLAY');
  });
});

// ======================================================================
describe('coringa comum (9.1)', () => {
  it('não acumula compras e permite outro coringa, um +4 ou a cor escolhida', () => {
    const hand = [wild(), ...filler(3)];
    const g = table(3, { top: num('yellow', 5), hands: { 0: hand, 1: [wild(), w4(), num('red', 9), num('green', 2), ...filler(1)] } });
    ok(applyAction(g, 'p0', play([hand[0]!.id], ['red'])));
    assert.equal(g.pending, null);
    const p1 = handOf(g, 1);
    assert.deepEqual(playableOf(g, 'p1'), idsOf([p1[0]!, p1[1]!, p1[2]!]));
  });
});

// ======================================================================
describe('acumulação de compras (10)', () => {
  const chain = () =>
    table(4, {
      top: num('yellow', 3),
      hands: {
        0: [d2('yellow'), ...filler(3)],
        1: [d2('red'), ...filler(3)],
        2: [w4(), ...filler(3)],
        3: [d2('green'), ...filler(3)],
      },
    });

  it('exemplo da 10.3: +2 amarelo, +2 vermelho, +4 verde, +2 verde = 10 cartas', () => {
    const g = chain();
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.equal(g.pending?.total, 2);
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    assert.equal(g.pending?.total, 4);
    ok(applyAction(g, 'p2', play([handOf(g, 2)[0]!.id], ['green'])));
    assert.equal(g.pending?.total, 8);
    ok(applyAction(g, 'p3', play([handOf(g, 3)[0]!.id])));
    assert.equal(g.pending?.total, 10);
    assert.equal(g.currentIndex, 0);

    // p0 só tem cartas de enchimento: precisa comprar todas
    const v = getPlayerView(g, 'p0')!;
    assert.deepEqual(v.playableCardIds, []);
    assert.ok(v.canDraw);
    ok(applyAction(g, 'p0', draw()));
    assert.equal(handOf(g, 0).length, 3 + 10);
    assert.equal(g.pending, null);
    assert.equal(g.currentIndex, 1, 'perdeu a vez: joga quem vem depois dele');
  });

  it('quem pode responder também pode escolher comprar a pilha (e perde a vez)', () => {
    const g = chain();
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    ok(applyAction(g, 'p1', draw()));
    assert.equal(g.pending, null);
    assert.equal(g.currentIndex, 2);
  });

  it('respostas a um +2 (10.1): outro +2, +4, inversor e bloqueio da mesma cor', () => {
    const hand = [d2('red'), w4(), rev('yellow'), skip('yellow'), rev('red'), skip('red'), wild(), num('yellow', 5), ...filler(1)];
    const g = table(3, { top: num('yellow', 3), hands: { 0: [d2('yellow'), ...filler(3)], 1: hand } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.deepEqual(playableOf(g, 'p1'), idsOf(hand.slice(0, 4)));
  });

  it('respostas a um +4 (10.2): só +2, bloqueio e inversor da cor escolhida', () => {
    const hand = [d2('green'), d2('red'), w4(), wild(), skip('green'), skip('red'), rev('green'), rev('red'), num('green', 5), ...filler(1)];
    const g = table(3, { top: num('yellow', 3), hands: { 0: [w4(), ...filler(3)], 1: hand } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id], ['green'])));
    assert.deepEqual(playableOf(g, 'p1'), idsOf([hand[0]!, hand[4]!, hand[6]!]));
    expectFail(applyAction(g, 'p1', play([hand[1]!.id])), 'INVALID_PLAY'); // +2 de outra cor
    expectFail(applyAction(g, 'p1', play([hand[2]!.id], ['red'])), 'INVALID_PLAY'); // +4 sobre +4
    expectFail(applyAction(g, 'p1', play([hand[3]!.id], ['red'])), 'INVALID_PLAY'); // coringa
  });

  it('depois de um +2 sobre o +4, os seguintes respondem com +2 de qualquer cor', () => {
    const g = table(3, {
      top: num('yellow', 3),
      hands: { 0: [w4(), ...filler(3)], 1: [d2('green'), ...filler(3)], 2: [d2('blue'), ...filler(3)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id], ['green'])));
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    assert.equal(g.pending?.total, 6);
    assert.deepEqual(playableOf(g, 'p2'), idsOf([handOf(g, 2)[0]!]));
    ok(applyAction(g, 'p2', play([handOf(g, 2)[0]!.id])));
    assert.equal(g.pending?.total, 8);
  });

  it('+2 de cor diferente não responde a um +4 (mesmo sendo +2)', () => {
    const g = table(3, {
      top: num('yellow', 3),
      hands: { 0: [w4(), ...filler(3)], 1: [d2('red'), ...filler(3)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id], ['green'])));
    expectFail(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])), 'INVALID_PLAY');
  });

  it('combinação de vários +2 também responde a uma compra', () => {
    const g = table(3, {
      top: num('yellow', 3),
      hands: { 0: [d2('yellow'), ...filler(3)], 1: [d2('red'), d2('blue'), d2('green'), ...filler(2)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    ok(applyAction(g, 'p1', play(handOf(g, 1).slice(0, 3).map((c) => c.id))));
    assert.equal(g.pending?.total, 2 + 6);
  });

  it('sem compra pendente, a carta de compra já paga vale como carta comum (12)', () => {
    const g = table(3, { top: d2('yellow'), hands: { 0: [d2('red'), skip('green'), num('yellow', 3), ...filler(2)] } });
    // +2 vermelho sobre +2 amarelo: mesmo símbolo; bloqueio verde não casa; número amarelo casa pela cor
    assert.deepEqual(playableOf(g, 'p0'), idsOf([handOf(g, 0)[0]!, handOf(g, 0)[2]!]));
  });
});

// ======================================================================
describe('inversor (11)', () => {
  it('em jogada normal, inverte o sentido da mesa', () => {
    const g = table(3, { top: num('yellow', 5), current: 1, hands: { 1: [rev('yellow'), ...filler(3)] } });
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    assert.equal(g.direction, -1);
    assert.equal(g.currentIndex, 0);
  });

  it('com 2 jogadores, inverte o sentido e a vez vai ao outro (leitura literal)', () => {
    const g = table(2, { top: num('yellow', 5), hands: { 0: [rev('yellow'), ...filler(3)] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.equal(g.direction, -1);
    assert.equal(g.currentIndex, 1);
  });

  it('inversor sobre +2 devolve a compra a quem a enviou, sem mudar o sentido da mesa', () => {
    const g = table(4, {
      top: num('yellow', 3),
      hands: { 0: [d2('yellow'), ...filler(3)], 1: [rev('yellow'), ...filler(3)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    const events = ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    assert.ok(events.some((e) => e.type === 'penalty_returned' && e.toPlayerId === 'p0'));
    assert.equal(g.direction, 1, 'o sentido permanece');
    assert.equal(g.currentIndex, 0);
    assert.equal(g.pending?.total, 2, 'a penalidade não é cancelada');
    assert.equal(g.pending?.senderId, 'p1');
  });

  it('inversor de outra cor não responde a um +2', () => {
    const g = table(3, {
      top: num('yellow', 3),
      hands: { 0: [d2('yellow'), ...filler(3)], 1: [rev('red'), ...filler(3)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    expectFail(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])), 'INVALID_PLAY');
  });

  it('sobre +4, o inversor tem que ser da cor escolhida', () => {
    const g = table(3, {
      top: num('yellow', 3),
      hands: { 0: [w4(), ...filler(3)], 1: [rev('red'), rev('blue'), ...filler(2)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id], ['red'])));
    expectFail(applyAction(g, 'p1', play([handOf(g, 1)[1]!.id])), 'INVALID_PLAY');
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    assert.equal(g.currentIndex, 0);
  });

  it('inversores em cadeia (11.3): o resto de quem não responde paga e perde a vez', () => {
    const g = table(4, {
      top: num('yellow', 3),
      hands: {
        0: [d2('yellow'), rev('green'), ...filler(3)],
        1: [rev('yellow'), ...filler(3)],
      },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id]))); // +2 → p1
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id]))); // volta para p0
    // p0 pode usar inversor de QUALQUER cor, mas não +2 nem +4
    assert.deepEqual(playableOf(g, 'p0'), idsOf([handOf(g, 0).find((c) => c.kind === 'reverse')!]));
    ok(applyAction(g, 'p0', play([handOf(g, 0).find((c) => c.kind === 'reverse')!.id]))); // volta para p1
    assert.equal(g.currentIndex, 1);
    assert.equal(g.direction, 1);
    // p1 não tem resposta: compra 2, perde a vez; joga quem vem depois dele
    ok(applyAction(g, 'p1', draw()));
    assert.equal(handOf(g, 1).length, 3 + 2);
    assert.equal(g.pending, null);
    assert.equal(g.currentIndex, 2);
  });

  it('depois de um inversor numa compra, +2/+4/coringa não são respostas válidas', () => {
    const g = table(3, {
      top: num('yellow', 3),
      hands: { 0: [d2('yellow'), d2('red'), w4(), wild(), num('yellow', 4)], 1: [rev('yellow'), ...filler(3)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    assert.deepEqual(playableOf(g, 'p0'), []);
    assert.ok(getPlayerView(g, 'p0')!.canDraw);
  });
});

// ======================================================================
describe('bloqueio (12)', () => {
  it('em jogada normal, o próximo jogador perde a vez', () => {
    const g = table(3, { top: num('yellow', 5), hands: { 0: [skip('yellow'), ...filler(3)] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.equal(g.currentIndex, 2);
  });

  it('com 2 jogadores, quem joga o bloqueio joga de novo', () => {
    const g = table(2, { top: num('yellow', 5), hands: { 0: [skip('yellow'), ...filler(3)] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.equal(g.currentIndex, 0);
  });

  it('bloqueio sobre +2 cancela a compra inteira e ninguém perde a vez', () => {
    const g = table(4, {
      top: num('yellow', 3),
      hands: { 0: [d2('yellow'), ...filler(3)], 1: [skip('yellow'), ...filler(3)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    const events = ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    assert.ok(events.some((e) => e.type === 'penalty_cancelled'));
    assert.equal(g.pending, null);
    assert.equal(g.currentIndex, 2, 'o seguinte joga normalmente, sem perder a vez');
    assert.equal(handOf(g, 1).length, 3);
  });

  it('bloqueio sobre +4 precisa ser da cor escolhida', () => {
    const g = table(3, {
      top: num('yellow', 3),
      hands: { 0: [w4(), ...filler(3)], 1: [skip('red'), skip('green'), ...filler(2)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id], ['green'])));
    expectFail(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])), 'INVALID_PLAY');
    ok(applyAction(g, 'p1', play([handOf(g, 1)[1]!.id])));
    assert.equal(g.pending, null);
    assert.equal(g.currentIndex, 2);
  });

  it('bloqueio sobre inversor usado em compra (12.3) só encerra a pilha', () => {
    const g = table(4, {
      top: num('yellow', 3),
      hands: {
        0: [d2('yellow'), skip('yellow'), skip('red'), ...filler(2)],
        1: [rev('yellow'), ...filler(3)],
      },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id]))); // volta para p0
    const skipRed = handOf(g, 0).find((c) => c.kind === 'skip' && c.color === 'red')!;
    const skipYellow = handOf(g, 0).find((c) => c.kind === 'skip' && c.color === 'yellow')!;
    expectFail(applyAction(g, 'p0', play([skipRed.id])), 'INVALID_PLAY');
    ok(applyAction(g, 'p0', play([skipYellow.id])));
    assert.equal(g.pending, null);
    assert.equal(g.currentIndex, 1, 'o próximo não perde a vez');
    assert.equal(g.direction, 1);
  });

  it('depois de pago, o bloqueio no topo casa com outro bloqueio de qualquer cor', () => {
    const g = table(3, { top: skip('yellow'), hands: { 0: [skip('red'), num('blue', 9), ...filler(2)] } });
    assert.deepEqual(playableOf(g, 'p0'), idsOf([handOf(g, 0)[0]!]));
  });
});

// ======================================================================
const drawCardsForTest = (g: GameState) => {
  drawCards(g, 0, 1, seeded(1), []);
};

describe('botão de UNO e denúncia (13): vale quem aperta primeiro', () => {
  const oneLeft = () =>
    table(3, { top: num('yellow', 5), hands: { 0: [num('yellow', 1), num('yellow', 2)], 1: filler(4) } });

  it('terminar com 1 carta abre a janela e o jogo continua em paralelo', () => {
    const g = oneLeft();
    const events = ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.ok(events.some((e) => e.type === 'uno_window' && e.playerId === 'p0'));
    assert.equal(g.unoWindows.length, 1);
    assert.equal(getPlayerView(g, 'p1')!.frozen, false);
    assert.deepEqual(getPlayerView(g, 'p2')!.unoWindows.map((w) => w.playerId), ['p0']);
  });

  it('com 2 ou mais cartas sobrando não abre janela', () => {
    const g = table(3, { top: num('yellow', 5), hands: { 0: [num('yellow', 1), num('yellow', 2), num('yellow', 3)] } });
    const events = ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.ok(!events.some((e) => e.type === 'uno_window'));
    expectFail(applyAction(g, 'p0', uno()), 'NOTHING_TO_ANNOUNCE');
  });

  it('o dono aperta UNO primeiro: ninguém compra nada e a janela fecha', () => {
    const g = oneLeft();
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    const events = ok(applyAction(g, 'p0', uno()));
    assert.ok(events.some((e) => e.type === 'uno_window_closed'));
    assert.equal(g.unoWindows.length, 0);
    expectFail(applyAction(g, 'p1', report('p0')), 'INVALID_REPORT'); // chegou tarde
    assert.equal(handOf(g, 0).length, 1);
    assert.equal(handOf(g, 1).length, 4);
  });

  it('um oponente denuncia primeiro: QUEM COMPRA 2 É O DONO DA JANELA, nunca o denunciante', () => {
    const g = oneLeft();
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    const before1 = handOf(g, 1).length;
    const before2 = handOf(g, 2).length;
    const events = ok(applyAction(g, 'p2', report('p0')));
    assert.equal(handOf(g, 0).length, 3, 'p0 (1 carta + 2)');
    assert.equal(handOf(g, 2).length, before2, 'o denunciante não compra');
    assert.equal(handOf(g, 1).length, before1);
    assert.ok(events.some((e) => e.type === 'drew' && e.playerId === 'p0' && e.count === 2));
    expectFail(applyAction(g, 'p0', uno()), 'NOTHING_TO_ANNOUNCE'); // o dono perdeu a corrida
    expectFail(applyAction(g, 'p1', report('p0')), 'INVALID_REPORT'); // só uma vez por jogada
    // informação pública para a animação: quem denunciou quem (não muda nenhuma regra)
    assert.deepEqual(g.lastReport, { reporterId: 'p2', targetId: 'p0', seq: 1 });
  });

  it('com 1 carta anterior, p1 (já com 1) denuncia X e X compra; p1 não é afetado', () => {
    const g = table(3, {
      top: num('yellow', 5),
      hands: { 0: [num('yellow', 1), num('yellow', 2)], 1: [num('blue', 7)], 2: [num('yellow', 9), num('yellow', 8)] },
      current: 2,
    });
    ok(applyAction(g, 'p2', play([handOf(g, 2)[0]!.id]))); // p2 fica com 1: janela de p2
    assert.deepEqual(g.unoWindows.map((w) => w.playerId), ['p2']);
    // p1 já tinha 1 carta há muito tempo. Quem paga é p2, nunca p1:
    ok(applyAction(g, 'p1', report('p2')));
    assert.equal(handOf(g, 2).length, 3);
    assert.equal(handOf(g, 1).length, 1);
    // p1 não pode "denunciar a si mesmo" nem apertar UNO sem janela:
    expectFail(applyAction(g, 'p1', report('p1')), 'INVALID_REPORT');
    expectFail(applyAction(g, 'p1', uno()), 'NOTHING_TO_ANNOUNCE');
  });

  it('o dono de uma janela não pode denunciar a si mesmo; denunciar sem janela falha', () => {
    const g = oneLeft();
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    expectFail(applyAction(g, 'p0', report('p0')), 'INVALID_REPORT');
    expectFail(applyAction(g, 'p1', report('p2')), 'INVALID_REPORT'); // p2 não tem janela
    closeUnoWindow(g, g.unoWindows[0]!.id); // passaram os 3 s
    expectFail(applyAction(g, 'p1', report('p0')), 'INVALID_REPORT');
    expectFail(applyAction(g, 'p0', uno()), 'NOTHING_TO_ANNOUNCE');
    assert.equal(handOf(g, 0).length, 1);
  });

  it('quem recebe cartas deixa de poder ser denunciado por aquela jogada', () => {
    const g = table(3, {
      top: num('yellow', 3),
      hands: { 0: [d2('yellow'), num('red', 9)], 1: [rev('yellow'), ...filler(3)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id]))); // sobra 1: janela
    assert.equal(g.unoWindows.length, 1);
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id]))); // devolve a compra a p0
    ok(applyAction(g, 'p0', draw())); // p0 compra 2: agora tem 3 cartas
    assert.equal(g.unoWindows.length, 0);
    expectFail(applyAction(g, 'p2', report('p0')), 'INVALID_REPORT');
  });

  it('jogar de novo substitui a janela anterior do mesmo jogador', () => {
    const g = table(2, {
      top: num('yellow', 5),
      hands: {
        0: [num('yellow', 1), num('yellow', 2), num('yellow', 3)],
        1: [num('yellow', 6), num('yellow', 7), num('yellow', 8), ...filler(1)],
      },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id]))); // sobra 2: sem janela
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));  // sobra 1: abre janela
    assert.equal(g.unoWindows.length, 1);
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id]))); // zerou: a janela antiga sai, abre outra
    assert.equal(g.unoWindows.length, 1);
    assert.equal(handOf(g, 0).length, 0);
  });

  it('quem já disse UNO (apertou primeiro) e joga a última carta não abre nova janela e vence', () => {
    const g = table(3, {
      top: num('yellow', 5),
      hands: { 0: [num('yellow', 1), num('yellow', 2)], 1: [num('yellow', 3), num('yellow', 4), ...filler(1)], 2: filler(4) },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id]))); // sobra 1: janela
    ok(applyAction(g, 'p0', uno())); // apertou primeiro
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    ok(applyAction(g, 'p2', draw()));
    ok(applyAction(g, 'p2', pass()));
    const events = ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id]))); // última carta
    assert.ok(!events.some((e) => e.type === 'uno_window'), 'não deve abrir janela');
    assert.equal(g.phase, 'finished');
    assert.equal(g.winnerId, 'p0');
  });

  it('o UNO dito deixa de valer se o jogador recebe cartas', () => {
    const g = table(3, {
      top: num('yellow', 5),
      hands: { 0: [num('yellow', 1), num('yellow', 2)], 1: [d2('yellow'), ...filler(3)] },
    });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    ok(applyAction(g, 'p0', uno()));
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id]))); // +2 para p2
    ok(applyAction(g, 'p2', draw()));
    g.currentIndex = 0;
    g.players[0]!.hand.push(num('red', 9)); // simula ter recebido carta
    drawCardsForTest(g);
    assert.deepEqual(g.unoDeclared, []);
  });

  it('closeUnoWindow ignora janelas que já não existem', () => {
    const g = oneLeft();
    assert.deepEqual(closeUnoWindow(g, 999), []);
  });
});

// ======================================================================
describe('vitória (14, 15)', () => {
  it('última carta: abre a janela; se o dono aperta UNO primeiro, vence', () => {
    const g = table(3, { top: num('yellow', 5), hands: { 0: [num('yellow', 1)] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.equal(g.phase, 'playing', 'a vitória espera a janela');
    ok(applyAction(g, 'p0', uno()));
    assert.equal(g.phase, 'finished');
    assert.equal(g.winnerId, 'p0');
  });

  it('jogando 2 cartas e zerando a mão: o botão aparece e UNO primeiro vence', () => {
    const g = table(3, { top: num('yellow', 5), hands: { 0: [num('yellow', 4), num('red', 4)] } });
    const events = ok(applyAction(g, 'p0', play(handOf(g, 0).map((c) => c.id))));
    assert.ok(events.some((e) => e.type === 'uno_window' && e.playerId === 'p0'));
    assert.equal(g.lastPlay?.count, 2);
    ok(applyAction(g, 'p0', uno()));
    assert.equal(g.winnerId, 'p0');
  });

  it('última carta sem ninguém agir: jogadas congeladas até a janela fechar, e então vence', () => {
    const g = table(3, { top: num('yellow', 5), hands: { 0: [num('yellow', 1)] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    assert.ok(getPlayerView(g, 'p1')!.frozen);
    expectFail(applyAction(g, 'p1', draw()), 'UNO_WINDOW');
    expectFail(applyAction(g, 'p1', pass()), 'UNO_WINDOW');
    expectFail(applyAction(g, 'p1', play(['qualquer'])), 'UNO_WINDOW');
    const events = closeUnoWindow(g, g.unoWindows[0]!.id);
    assert.ok(events.some((e) => e.type === 'finished'));
    assert.equal(g.winnerId, 'p0');
  });

  it('denúncia válida contra quem ficou sem cartas: ele compra 2, não vence e o jogo segue', () => {
    const g = table(3, { top: num('yellow', 5), hands: { 0: [num('yellow', 1)] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    ok(applyAction(g, 'p1', report('p0')));
    assert.equal(handOf(g, 0).length, 2);
    assert.equal(handOf(g, 1).length, 3, 'o denunciante não compra nada');
    assert.equal(g.phase, 'playing');
    assert.equal(g.winnerId, null);
    assert.equal(g.currentIndex, 1, 'a partida continua normalmente');
    assert.equal(getPlayerView(g, 'p1')!.frozen, false);
  });

  describe('vitória pendente com +2/+4', () => {
    /** p0 joga a última carta (+2). p1 recebe a compra com a mão informada. */
    const lastDraw = (armed: boolean, p1Hand: Card[] = [skip('yellow'), rev('yellow'), ...filler(2)]) => {
      const g = table(4, { top: num('yellow', 3), hands: { 0: [d2('yellow')], 1: p1Hand } });
      ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
      if (armed) ok(applyAction(g, 'p0', uno())); // o dono aperta primeiro: resolve a janela antes da pilha
      return g;
    };

    it('zerar a mão com +2 não vence na hora', () => {
      const g = lastDraw(true);
      assert.equal(g.phase, 'playing');
      assert.deepEqual(g.winnerQueue, ['p0']);
      assert.equal(g.pending?.total, 2);
    });

    it('a compra é paga por outro jogador: a vitória se confirma', () => {
      const g = lastDraw(true, filler(4));
      ok(applyAction(g, 'p1', draw()));
      assert.equal(handOf(g, 1).length, 6);
      assert.equal(g.phase, 'finished');
      assert.equal(g.winnerId, 'p0');
    });

    it('um bloqueio cancela a compra e a vitória se confirma', () => {
      const g = lastDraw(true);
      ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
      assert.equal(g.phase, 'finished');
      assert.equal(g.winnerId, 'p0');
    });

    it('um inversor devolve a compra: quem tentou vencer compra e a partida continua', () => {
      const g = lastDraw(true);
      ok(applyAction(g, 'p1', play([handOf(g, 1)[1]!.id]))); // inversor amarelo
      assert.equal(g.currentIndex, 0);
      assert.equal(g.phase, 'playing');
      const v = getPlayerView(g, 'p0')!;
      assert.deepEqual(v.playableCardIds, []);
      assert.ok(v.canDraw);
      ok(applyAction(g, 'p0', draw()));
      assert.equal(handOf(g, 0).length, 2);
      assert.equal(g.phase, 'playing');
      assert.equal(g.winnerId, null);
      assert.equal(g.pending, null);
      assert.deepEqual(g.winnerQueue, [], 'a vitória caiu');
    });

    it('sem UNO: a denúncia tira a vitória e a compra continua valendo (item 7)', () => {
      const g = lastDraw(false);
      assert.ok(getPlayerView(g, 'p1')!.frozen);
      expectFail(applyAction(g, 'p1', draw()), 'UNO_WINDOW');
      ok(applyAction(g, 'p2', report('p0')));
      assert.equal(handOf(g, 0).length, 2);
      assert.equal(g.phase, 'playing');
      assert.equal(g.pending?.total, 2, 'a compra pendente permanece');
      assert.equal(g.currentIndex, 1);
      assert.equal(getPlayerView(g, 'p1')!.frozen, false);
    });

    it('sem UNO e sem denúncia: a janela fecha, mas a compra ainda precisa ser resolvida', () => {
      const g = lastDraw(false);
      closeUnoWindow(g, g.unoWindows[0]!.id);
      assert.equal(g.phase, 'playing', 'ainda há compra acumulada');
      ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id]))); // bloqueio cancela
      assert.equal(g.phase, 'finished');
      assert.equal(g.winnerId, 'p0');
    });

    it('dois jogadores zeram a mão na mesma pilha: vence o primeiro', () => {
      const g = table(4, { top: num('yellow', 3), hands: { 0: [d2('yellow')], 1: [d2('red')] } });
      ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
      ok(applyAction(g, 'p0', uno()));
      ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
      ok(applyAction(g, 'p1', uno()));
      assert.equal(g.phase, 'playing');
      ok(applyAction(g, 'p2', draw())); // paga 4
      assert.equal(g.phase, 'finished');
      assert.equal(g.winnerId, 'p0');
    });

    it('se o primeiro tiver de comprar, vence o segundo que continua sem cartas', () => {
      const g = table(3, { top: num('yellow', 3), hands: { 0: [d2('yellow')], 1: [rev('yellow')] } });
      ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id]))); // +2 → p1
      ok(applyAction(g, 'p0', uno()));
      ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id]))); // último inversor: a compra volta a p0
      expectFail(applyAction(g, 'p0', draw()), 'UNO_WINDOW'); // primeiro resolve-se o UNO de p1
      ok(applyAction(g, 'p1', uno()));
      assert.equal(g.phase, 'playing', 'p0 ainda precisa resolver a compra');
      ok(applyAction(g, 'p0', draw()));
      assert.equal(handOf(g, 0).length, 2);
      assert.equal(g.phase, 'finished');
      assert.equal(g.winnerId, 'p1');
    });
  });
});

// ======================================================================
describe('baralho esgotado com compra acumulada (16)', () => {
  it('compra maior que as cartas existentes: compra o que houver, nada é criado ou perdido', () => {
    const g = base(3, 5);
    // Um +2 de verdade vira a carta do topo; a antiga volta ao monte (o total não muda).
    const i = g.drawPile.findIndex((c) => c.kind === 'draw2');
    const [dc] = g.drawPile.splice(i, 1);
    g.drawPile.push(g.discardPile.pop()!);
    g.discardPile.push(dc!);
    g.activeColor = dc!.color!;
    g.discardPile.unshift(...g.drawPile.splice(0, 5)); // há cartas no descarte para reembaralhar
    g.pending = { total: 500, senderId: 'p0' };
    g.currentIndex = 1;
    // p1 não pode ter resposta: cartas que respondem vão para o monte
    const ctx = contextOf(g);
    const responders = g.players[1]!.hand.filter((c) => canLead(ctx, c));
    g.players[1]!.hand = g.players[1]!.hand.filter((c) => !canLead(ctx, c));
    g.drawPile.push(...responders);

    const topId = topCard(g).id;
    const total = countCards(g);
    assert.equal(total, g.totalCards);
    const events = ok(applyAction(g, 'p1', draw()));
    assert.ok(events.some((e) => e.type === 'reshuffled'));
    assert.equal(countCards(g), g.totalCards, 'nenhuma carta criada ou perdida');
    assert.equal(g.drawPile.length, 0);
    assert.equal(g.discardPile.length, 1);
    assert.equal(topCard(g).id, topId, 'a carta do topo foi preservada');
    assert.equal(g.pending, null);
    assert.equal(g.phase, 'playing');
    assert.equal(g.currentIndex, 2);
  });
});

// ======================================================================
describe('abandono durante efeitos pendentes', () => {
  it('se o remetente da compra sai, a devolução vai ao jogador anterior da mesa', () => {
    const g = table(4, { top: num('yellow', 3), hands: { 0: [d2('yellow'), ...filler(3)], 1: [rev('yellow'), ...filler(3)] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    removePlayer(g, 'p0'); // agora a mesa é p1, p2, p3
    assert.equal(g.pending?.senderId, 'p3');
    assert.equal(g.players[g.currentIndex]!.id, 'p1');
    ok(applyAction(g, 'p1', play([handOf(g, 0)[0]!.id]))); // inversor devolve a p3 (existente)
    assert.equal(g.players[g.currentIndex]!.id, 'p3');
  });

  it('se quem deve a compra sai, ela passa a quem assume a vez', () => {
    const g = table(4, { top: num('yellow', 3), hands: { 0: [d2('yellow'), ...filler(3)] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    removePlayer(g, 'p1');
    assert.equal(g.players[g.currentIndex]!.id, 'p2');
    assert.equal(g.pending?.total, 2);
  });

  it('quem estava na fila de vitória e sai deixa a fila', () => {
    const g = table(3, { top: num('yellow', 3), hands: { 0: [d2('yellow')] } });
    ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])));
    removePlayer(g, 'p0');
    assert.deepEqual(g.winnerQueue, []);
    assert.equal(g.phase, 'playing');
  });
});

// ======================================================================
describe('partidas simuladas com TODAS as cartas', () => {
  /** Jogador "robô": escolhe jogadas legais ao acaso, inclusive combinações, UNO e denúncias. */
  function step(g: GameState, rng: () => number): void {
    const me = g.players[g.currentIndex]!.id;
    const v = getPlayerView(g, me)!;

    if (v.frozen) {
      for (const w of [...g.unoWindows]) closeUnoWindow(g, w.id); // fim dos 3 s (relógio do servidor)
      return;
    }
    // outros jogadores às vezes denunciam
    if (g.unoWindows.length > 0 && rng() < 0.4) {
      const w = g.unoWindows[Math.floor(rng() * g.unoWindows.length)]!;
      const other = g.players.find((p) => p.id !== w.playerId)!;
      assert.ok(applyAction(g, other.id, report(w.playerId), { rng }).ok);
      return;
    }
    if (g.unoWindows.length > 0 && rng() < 0.3) {
      closeUnoWindow(g, g.unoWindows[0]!.id);
      return; // o estado pode ter mudado (vitória confirmada): reavalia no próximo passo
    }
    if (g.unoWindows.some((w) => w.playerId === me) && rng() < 0.6) {
      assert.ok(applyAction(g, me, uno(), { rng }).ok);
    }

    let action: GameAction;
    const hasPlay = v.playableCardIds.length > 0;
    if (!hasPlay && v.canDraw) {
      action = draw();
    } else if (!hasPlay || (v.canDraw && rng() < 0.15) || (v.canPass && rng() < 0.05)) {
      action = v.canDraw ? draw() : pass();
    } else {
      const hand = g.players[g.currentIndex]!.hand;
      const pickedId = v.playableCardIds[Math.floor(rng() * v.playableCardIds.length)]!;
      const lead = hand.find((c) => c.id === pickedId)!;
      let cards: Card[] = [lead];
      if (rng() < 0.5) {
        const mates = hand.filter(
          (c) => c.id !== lead.id && c.kind === lead.kind && (lead.kind !== 'number' || c.value === lead.value),
        );
        const extra = mates.slice(0, Math.floor(rng() * 3));
        const combo = [lead, ...extra];
        if (evaluatePlay(contextOf(g), combo, combo.map(() => 'red')).ok) cards = combo;
      }
      const colors = cards[0]!.color === null ? cards.map(() => COLORS[Math.floor(rng() * 4)]!) : undefined;
      action = play(cards.map((c) => c.id), colors);
    }
    const r = applyAction(g, me, action, { rng });
    assert.ok(r.ok, `${action.type}: ${r.ok ? '' : r.code + ' — ' + r.message}`);
  }

  function checkInvariants(g: GameState, label: string): void {
    assert.equal(countCards(g), g.totalCards, `${label}: o total de cartas mudou`);
    assert.ok(COLORS.includes(g.activeColor), `${label}: cor ativa inválida`);
    if (g.pending) assert.ok(g.pending.total >= 2, `${label}: compra pendente inválida`);
    if (g.phase === 'finished' && g.winnerId) {
      assert.equal(g.players.find((p) => p.id === g.winnerId)!.hand.length, 0, `${label}: vencedor com cartas`);
      assert.equal(g.pending, null, `${label}: venceu com compra pendente`);
    }
    if (g.phase === 'playing') {
      const v = getPlayerView(g, g.players[g.currentIndex]!.id)!;
      if (!v.frozen) {
        assert.ok(
          v.canDraw || v.canPass || v.playableCardIds.length > 0,
          `${label}: jogador da vez sem nenhuma ação possível (travou)`,
        );
      }
    }
  }

  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} jogadores: jogadas legais nunca falham, cartas se conservam e ninguém trava`, () => {
      let finished = 0;
      let sawPending = 0;
      const seeds = 30;
      for (let seed = 1; seed <= seeds; seed++) {
        const rng = seeded(seed * 977 + n);
        const g = createGame(ids(n), { rng });
        for (let i = 0; i < 6000 && g.phase === 'playing'; i++) {
          if (g.pending) sawPending++;
          step(g, rng);
          checkInvariants(g, `n=${n} seed=${seed} passo=${i}`);
        }
        const all = [...g.drawPile, ...g.discardPile, ...g.players.flatMap((p) => p.hand)];
        assert.equal(new Set(all.map((c) => c.id)).size, all.length, 'ids repetidos');
        if (g.phase === 'finished') finished++;
      }
      assert.ok(sawPending > 0, 'as simulações deveriam passar por compras acumuladas');
      assert.ok(finished >= seeds * 0.6, `só ${finished}/${seeds} partidas terminaram`);
    });
  }
});

// ======================================================================
describe('quem começa e aviso de jogada', () => {
  it('firstPlayerId define quem começa (jogar de novo); id inválido sorteia', () => {
    for (let seed = 1; seed <= 10; seed++) {
      assert.equal(createGame(['p0', 'p1', 'p2', 'p3'], { rng: seeded(seed), firstPlayerId: 'p2' }).currentIndex, 2);
    }
    const g = createGame(['p0', 'p1', 'p2'], { rng: seeded(3), firstPlayerId: 'fantasma' });
    assert.ok(g.currentIndex >= 0 && g.currentIndex < 3);
  });

  it('lastPlay informa quantas cartas foram jogadas e muda a cada jogada', () => {
    const g = table(3, { top: num('yellow', 5), hands: { 0: [num('yellow', 4), num('red', 4), ...filler(2)], 1: [num('red', 6), ...filler(3)] } });
    ok(applyAction(g, 'p0', play(handOf(g, 0).slice(0, 2).map((c) => c.id))));
    assert.deepEqual(getPlayerView(g, 'p1')!.lastPlay, { playerId: 'p0', count: 2, seq: 1 });
    ok(applyAction(g, 'p1', play([handOf(g, 1)[0]!.id])));
    assert.deepEqual(getPlayerView(g, 'p2')!.lastPlay, { playerId: 'p1', count: 1, seq: 2 });
  });

  it('o histórico do descarte vem na ordem em que as cartas foram jogadas', () => {
    const g = table(2, { top: num('yellow', 5), hands: { 0: [num('yellow', 1), ...filler(2)], 1: [num('yellow', 2), ...filler(2)] } });
    const a = handOf(g, 0)[0]!.id, b = handOf(g, 1)[0]!.id;
    ok(applyAction(g, 'p0', play([a])));
    ok(applyAction(g, 'p1', play([b])));
    assert.deepEqual(getPlayerView(g, 'p0')!.discardHistory.slice(-2).map((c) => c.id), [a, b]);
  });
});

describe('baralho (108 cartas por baralho)', () => {
  it('um baralho tem a composição exata pedida, ids únicos; 2–4 jogadores usam 1, 5–6 usam 2', () => {
    const d = buildDeck(1);
    assert.equal(d.length, 108);
    for (const color of COLORS) {
      const c = d.filter((x) => x.color === color);
      assert.equal(c.length, 25);
      assert.equal(c.filter((x) => x.kind === 'number' && x.value === 0).length, 1);
      for (let n = 1; n <= 9; n++) assert.equal(c.filter((x) => x.kind === 'number' && x.value === n).length, 2);
      for (const k of ['draw2', 'reverse', 'skip']) assert.equal(c.filter((x) => x.kind === k).length, 2);
    }
    assert.equal(d.filter((x) => x.kind === 'wild').length, 4);
    assert.equal(d.filter((x) => x.kind === 'wild4').length, 4);
    assert.equal(new Set(d.map((x) => x.id)).size, 108);
    for (const [n, decks] of [[2, 1], [3, 1], [4, 1], [5, 2], [6, 2]] as const) {
      const g = createGame(ids(n), { rng: seeded(n) });
      assert.equal(g.decks, decks);
      assert.equal(g.totalCards, 108 * decks);
    }
  });
});
