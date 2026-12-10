import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { COLORS } from '@boteco/shared';
import type { Card, CardKind, Color, GameAction } from '@boteco/shared';
import {
  CARDS_PER_DECK,
  applyAction,
  buildDeck,
  buildDecks,
  closeUnoWindow,
  countCards,
  createGame,
  getPlayerView,
  removePlayer,
  topCard,
} from './index.ts';
import type { GameState, Rng } from './index.ts';

// ---------------------------------------------------------------- utilidades

/** Gerador determinístico (mulberry32) para testes reproduzíveis. */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

let seq = 0;
const mk = (kind: CardKind, color: Color | null, value: number | null = null): Card => ({
  id: `t${++seq}`,
  kind,
  color,
  value,
});
const num = (color: Color, value: number) => mk('number', color, value);
const d2 = (color: Color) => mk('draw2', color);
const handOf = (g: GameState, i: number) => g.players[i]!.hand;

/** Monta uma situação específica de jogo, a partir de uma partida real. */
function rig(
  state: GameState,
  o: {
    hands?: Card[][];
    top?: Card;
    discardBelow?: Card[];
    activeColor?: Color;
    current?: number;
    drawPile?: Card[];
  },
): GameState {
  o.hands?.forEach((hand, i) => (state.players[i]!.hand = hand));
  if (o.top) {
    state.discardPile = [...(o.discardBelow ?? []), o.top];
    state.activeColor = o.activeColor ?? o.top.color ?? state.activeColor;
  } else if (o.activeColor) {
    state.activeColor = o.activeColor;
  }
  if (o.current !== undefined) state.currentIndex = o.current;
  if (o.drawPile) state.drawPile = o.drawPile;
  state.hasDrawn = false;
  return state;
}

let actionSeq = 0;
const play = (cardIds: string[], chosenColor?: Color): GameAction => ({
  type: 'play',
  actionId: `a${++actionSeq}`,
  cardIds,
  ...(chosenColor ? { chosenColors: [chosenColor] } : {}),
});
const uno = (): GameAction => ({ type: 'uno', actionId: `a${++actionSeq}` });
const draw = (): GameAction => ({ type: 'draw', actionId: `a${++actionSeq}` });
const pass = (): GameAction => ({ type: 'pass', actionId: `a${++actionSeq}` });

function expectFail(r: ReturnType<typeof applyAction>, code: string) {
  assert.ok(!r.ok, 'deveria ter falhado');
  assert.equal(r.code, code, r.ok ? '' : r.message);
}

const base = (n = 3, seed = 1) => createGame(ids(n), { rng: seeded(seed) });

// ---------------------------------------------------------------- baralho

describe('baralho', () => {
  it('tem 108 cartas com a composição correta', () => {
    const deck = buildDeck(1);
    assert.equal(deck.length, CARDS_PER_DECK);

    for (const color of COLORS) {
      const cs = deck.filter((c) => c.color === color);
      assert.equal(cs.length, 25, color);
      assert.equal(cs.filter((c) => c.kind === 'number').length, 19);
      assert.equal(cs.filter((c) => c.kind === 'number' && c.value === 0).length, 1);
      for (let n = 1; n <= 9; n++) {
        assert.equal(cs.filter((c) => c.kind === 'number' && c.value === n).length, 2, `${color} ${n}`);
      }
      for (const kind of ['skip', 'reverse', 'draw2'] as const) {
        assert.equal(cs.filter((c) => c.kind === kind).length, 2, `${color} ${kind}`);
      }
    }
    assert.equal(deck.filter((c) => c.kind === 'wild').length, 4);
    assert.equal(deck.filter((c) => c.kind === 'wild4').length, 4);
    assert.ok(deck.filter((c) => c.color === null).every((c) => c.kind === 'wild' || c.kind === 'wild4'));
  });

  it('todos os ids são únicos, inclusive com dois baralhos', () => {
    for (const count of [1, 2] as const) {
      const cards = buildDecks(count);
      assert.equal(cards.length, 108 * count);
      assert.equal(new Set(cards.map((c) => c.id)).size, cards.length);
    }
  });
});

// ---------------------------------------------------------------- preparação

describe('preparação da partida', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} jogadores: 7 cartas cada, baralhos corretos, carta inicial numérica`, () => {
      for (let seed = 1; seed <= 30; seed++) {
        const g = createGame(ids(n), { rng: seeded(seed) });
        assert.equal(g.decks, n >= 5 ? 2 : 1);
        assert.equal(g.totalCards, 108 * g.decks);
        assert.ok(g.players.every((p) => p.hand.length === 7));
        assert.equal(g.discardPile.length, 1);
        assert.equal(topCard(g).kind, 'number');
        assert.equal(g.activeColor, topCard(g).color);
        assert.equal(g.direction, 1);
        assert.ok(g.currentIndex >= 0 && g.currentIndex < n);
        assert.equal(countCards(g), g.totalCards);
        const all = [...g.drawPile, ...g.discardPile, ...g.players.flatMap((p) => p.hand)];
        assert.equal(new Set(all.map((c) => c.id)).size, all.length, 'ids repetidos');
      }
    });
  }

  it('o primeiro jogador varia entre partidas', () => {
    const firsts = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) firsts.add(base(4, seed).currentIndex);
    assert.equal(firsts.size, 4);
  });

  it('recusa quantidade de jogadores fora de 2–6 e ids repetidos', () => {
    assert.throws(() => createGame(ids(1)));
    assert.throws(() => createGame(ids(7)));
    assert.throws(() => createGame(['a', 'a']));
  });
});

// ---------------------------------------------------------------- jogadas

describe('jogar cartas', () => {
  it('aceita carta da mesma cor, avança a vez e atualiza a mesa', () => {
    const g = rig(base(3), {
      top: num('red', 5),
      current: 0,
      hands: [[num('red', 2), num('blue', 9)], [num('green', 1)], [num('green', 2)]],
    });
    const card = g.players[0]!.hand[0]!;
    const r = applyAction(g, 'p0', play([card.id]));
    assert.ok(r.ok);
    assert.equal(topCard(g).id, card.id);
    assert.equal(g.activeColor, 'red');
    assert.equal(g.currentIndex, 1);
    assert.equal(g.players[0]!.hand.length, 1);
  });

  it('aceita o mesmo número com cor diferente e muda a cor ativa', () => {
    const g = rig(base(3), {
      top: num('red', 5),
      current: 0,
      hands: [[num('blue', 5), num('blue', 9)], [num('green', 1)], [num('green', 2)]],
    });
    assert.ok(applyAction(g, 'p0', play([g.players[0]!.hand[0]!.id])).ok);
    assert.equal(g.activeColor, 'blue');
  });

  it('rejeita carta que não casa em cor nem em número, sem alterar o estado', () => {
    const g = rig(base(3), {
      top: num('red', 5),
      current: 0,
      hands: [[num('blue', 7), num('red', 1)], [num('green', 1)], [num('green', 2)]],
    });
    const snapshot = JSON.stringify(g);
    expectFail(applyAction(g, 'p0', play([g.players[0]!.hand[0]!.id])), 'INVALID_PLAY');
    assert.equal(JSON.stringify(g), snapshot);
  });

  it('rejeita jogada fora da vez, carta de outro jogador e carta inexistente', () => {
    const g = rig(base(3), {
      top: num('red', 5),
      current: 0,
      hands: [[num('red', 1)], [num('red', 2)], [num('red', 3)]],
    });
    expectFail(applyAction(g, 'p1', play([g.players[1]!.hand[0]!.id])), 'NOT_YOUR_TURN');
    expectFail(applyAction(g, 'p0', play([g.players[1]!.hand[0]!.id])), 'CARD_NOT_IN_HAND');
    expectFail(applyAction(g, 'p0', play(['nao-existe'])), 'CARD_NOT_IN_HAND');
    expectFail(applyAction(g, 'fantasma', play(['x'])), 'INVALID_INPUT');
  });

  it('rejeita payloads malformados', () => {
    const g = base(2);
    const me = g.players[g.currentIndex]!.id;
    for (const bad of [
      { type: 'play', actionId: 'x', cardIds: [] },
      { type: 'play', actionId: 'x', cardIds: 'abc' },
      { type: 'play', actionId: 'x', cardIds: [1, 2] },
      { type: 'play', actionId: '', cardIds: ['a'] },
      { type: 'play', actionId: 'y'.repeat(65), cardIds: ['a'] },
      { type: 'explodir', actionId: 'x' },
      null,
    ]) {
      const r = applyAction(g, me, bad as unknown as GameAction);
      assert.ok(!r.ok);
    }
  });
});

describe('coringa comum', () => {
  const setup = () =>
    rig(base(3), {
      top: num('red', 5),
      current: 0,
      hands: [[mk('wild', null), num('green', 3)], [num('blue', 1)], [num('blue', 2)]],
    });

  it('joga sobre qualquer carta e passa a valer a cor escolhida', () => {
    const g = setup();
    const w = g.players[0]!.hand[0]!;
    assert.ok(applyAction(g, 'p0', play([w.id], 'blue')).ok);
    assert.equal(g.activeColor, 'blue');
    assert.equal(topCard(g).kind, 'wild');
    assert.equal(g.currentIndex, 1);
  });

  it('exige cor válida', () => {
    const g = setup();
    const w = g.players[0]!.hand[0]!;
    expectFail(applyAction(g, 'p0', play([w.id])), 'COLOR_REQUIRED');
    expectFail(applyAction(g, 'p0', play([w.id], 'roxo' as Color)), 'INVALID_COLOR');
    assert.equal(g.players[0]!.hand.length, 2);
  });

  it('depois do coringa só vale a cor escolhida (número não casa com o coringa)', () => {
    const g = setup();
    applyAction(g, 'p0', play([g.players[0]!.hand[0]!.id], 'blue'));
    // p1 tem azul 1 (cor ativa) → jogável
    assert.deepEqual(getPlayerView(g, 'p1')!.playableCardIds.length, 1);
    // um 5 de outra cor NÃO casa: o coringa não tem número
    g.players[1]!.hand = [num('green', 5)];
    assert.deepEqual(getPlayerView(g, 'p1')!.playableCardIds, []);
  });
});

// ---------------------------------------------------------------- compra e passe

describe('compra e passe', () => {
  it('pode comprar mesmo tendo carta jogável (uma vez por turno) e continua na vez', () => {
    const g = rig(base(2), {
      top: num('red', 5),
      current: 0,
      hands: [[num('red', 1), num('blue', 3)], [num('blue', 1)]],
      drawPile: [num('green', 9)],
    });
    assert.ok(applyAction(g, 'p0', draw()).ok);
    assert.equal(g.players[0]!.hand.length, 3);
    assert.equal(g.currentIndex, 0, 'a vez continua com quem comprou');
    assert.ok(g.hasDrawn);
    const v = getPlayerView(g, 'p0')!;
    assert.ok(v.hasDrawn && !v.canDraw && v.canPass);
    expectFail(applyAction(g, 'p0', draw()), 'CANNOT_DRAW'); // só uma compra por turno
  });

  it('comprou carta não jogável: continua na vez e pode jogar outra carta da mão', () => {
    const g = rig(base(2), {
      top: num('red', 5),
      current: 0,
      hands: [[num('red', 1)], [num('blue', 2)]],
      drawPile: [num('green', 9)],
    });
    assert.ok(applyAction(g, 'p0', draw()).ok);
    assert.equal(g.currentIndex, 0);
    assert.ok(applyAction(g, 'p0', play([handOf(g, 0)[0]!.id])).ok);
    assert.equal(g.currentIndex, 1);
    assert.equal(g.hasDrawn, false, 'o novo turno libera a compra');
  });

  it('depois de comprar, pode jogar várias cartas de uma vez', () => {
    const g = rig(base(2), {
      top: num('red', 5),
      current: 0,
      hands: [[num('blue', 1), num('yellow', 4)], [num('blue', 2), num('blue', 3)]],
      drawPile: [num('red', 4)],
    });
    assert.ok(applyAction(g, 'p0', draw()).ok); // compra o vermelho 4
    const fours = handOf(g, 0).filter((c) => c.value === 4).sort((a, b) => (a.color === 'red' ? -1 : 1) - (b.color === 'red' ? -1 : 1)).map((c) => c.id);
    assert.equal(fours.length, 2);
    const r = applyAction(g, 'p0', play(fours));
    assert.ok(r.ok, r.ok ? '' : r.message);
    assert.equal(handOf(g, 0).length, 1);
  });

  it('pode passar a vez com ou sem carta jogável, comprando ou não', () => {
    const g = rig(base(2), {
      top: num('red', 5),
      current: 0,
      hands: [[num('red', 1)], [num('blue', 2)]],
      drawPile: [num('red', 9)],
    });
    assert.ok(applyAction(g, 'p0', pass()).ok); // tem carta jogável e passa sem comprar
    assert.equal(g.currentIndex, 1);
    assert.equal(g.players[0]!.hand.length, 1);

    const g2 = rig(base(2), { top: num('red', 5), current: 0, hands: [[num('blue', 1)], [num('blue', 2)]], drawPile: [num('red', 9)] });
    applyAction(g2, 'p0', draw());
    assert.ok(applyAction(g2, 'p0', pass()).ok);
    assert.equal(g2.currentIndex, 1);
    assert.equal(g2.players[0]!.hand.length, 2);
  });

  it('compra obrigatória (pilha de +2): compra tudo e passa a vez, mesmo tendo resposta', () => {
    const g = rig(base(3), {
      top: d2('red'),
      current: 1,
      hands: [[num('blue', 1)], [d2('blue'), num('blue', 2)], [num('blue', 3)]],
    });
    g.pending = { total: 2, senderId: 'p0' };
    expectFail(applyAction(g, 'p1', pass()), 'CANNOT_PASS');
    assert.ok(applyAction(g, 'p1', draw()).ok);
    assert.equal(g.pending, null);
    assert.equal(g.currentIndex, 2, 'quem pagou a compra perde a vez');
    assert.equal(g.players[1]!.hand.length, 4);
  });
});

// ---------------------------------------------------------------- baralho esgotado

describe('baralho esgotado', () => {
  it('reembaralha o descarte preservando o topo e sem tocar nas mãos', () => {
    const g = base(3, 7);
    const before = countCards(g);
    const hands = g.players.map((p) => p.hand.map((c) => c.id));
    // Esvazia o monte movendo tudo para o descarte, deixando o topo atual por último.
    const top = g.discardPile.pop()!;
    g.discardPile.push(...g.drawPile, top);
    g.drawPile = [];
    rig(g, { current: 0 });
    g.players[0]!.hand = [num('blue', 1), ...g.players[0]!.hand.slice(1)]; // sem jogada garantida? ajusta abaixo
    const topBefore = topCard(g);
    g.players[0]!.hand = g.players[0]!.hand.filter((c) => c.kind !== 'wild' && c.kind !== 'wild4' && c.color !== g.activeColor && c.value !== topBefore.value);

    const r = applyAction(g, 'p0', draw());
    assert.ok(r.ok);
    assert.ok(r.ok && r.events.some((e) => e.type === 'reshuffled'));
    assert.equal(g.discardPile.length, 1);
    assert.equal(topCard(g).id, topBefore.id, 'a carta do topo foi preservada');
    assert.equal(g.players[1]!.hand.map((c) => c.id).join(), hands[1]!.join());
    assert.ok(countCards(g) <= before);
  });

  it('sem cartas suficientes: compra o que existir e a partida continua', () => {
    const g = rig(base(2), {
      top: num('red', 5),
      current: 0,
      hands: [[num('blue', 1)], [num('blue', 2)]],
      drawPile: [],
    });
    const total = countCards(g); // só o topo no descarte
    const r = applyAction(g, 'p0', draw());
    assert.ok(r.ok);
    assert.equal(g.players[0]!.hand.length, 1, 'nada foi criado');
    assert.equal(countCards(g), total);
    assert.equal(g.currentIndex, 0, 'continua na vez e pode passar');
    assert.equal(g.phase, 'playing');
  });
});

// ---------------------------------------------------------------- fim e repetição

describe('fim da partida e ações repetidas', () => {
  it('quem joga a última carta vence e a partida encerra', () => {
    const g = rig(base(3), {
      top: num('red', 5),
      current: 0,
      hands: [[num('red', 9)], [num('blue', 1)], [num('blue', 2)]],
    });
    const r = applyAction(g, 'p0', play([g.players[0]!.hand[0]!.id]));
    assert.ok(r.ok && r.events.some((e) => e.type === 'uno_window'));
    assert.equal(g.phase, 'playing', 'a vitória espera a janela de UNO');
    const r2 = applyAction(g, 'p0', uno()); // o dono aperta primeiro: vence normalmente
    assert.ok(r2.ok && r2.events.some((e) => e.type === 'finished'));
    assert.equal(g.phase, 'finished');
    assert.equal(g.winnerId, 'p0');
    expectFail(applyAction(g, 'p1', draw()), 'GAME_NOT_ACTIVE');
  });

  it('a mesma ação (mesmo actionId) não é processada duas vezes', () => {
    const g = rig(base(3), {
      top: num('red', 5),
      current: 0,
      hands: [[num('red', 1), num('red', 2)], [num('red', 3)], [num('red', 4)]],
    });
    const a = play([g.players[0]!.hand[0]!.id]);
    assert.ok(applyAction(g, 'p0', a).ok);
    g.currentIndex = 0; // até com a vez de volta, o id repetido é barrado
    expectFail(applyAction(g, 'p0', a), 'DUPLICATE_ACTION');
    assert.equal(g.players[0]!.hand.length, 1);
  });

  it('ação rejeitada não consome o actionId', () => {
    const g = rig(base(2), {
      top: num('red', 5),
      current: 0,
      hands: [[num('blue', 1), num('red', 2)], [num('blue', 2)]],
    });
    const bad = play([g.players[0]!.hand[0]!.id]);
    expectFail(applyAction(g, 'p0', bad), 'INVALID_PLAY');
    const good: GameAction = { type: 'play', actionId: bad.actionId, cardIds: [g.players[0]!.hand[1]!.id] };
    assert.ok(applyAction(g, 'p0', good).ok);
  });
});

// ---------------------------------------------------------------- abandono

describe('removePlayer', () => {
  it('devolve a mão ao monte sem perder cartas', () => {
    const g = base(4, 3);
    const total = countCards(g);
    removePlayer(g, 'p2', { rng: seeded(1) });
    assert.equal(g.players.length, 3);
    assert.equal(countCards(g), total);
    const all = [...g.drawPile, ...g.discardPile, ...g.players.flatMap((p) => p.hand)];
    assert.equal(new Set(all.map((c) => c.id)).size, all.length);
  });

  it('ajusta a vez ao remover quem estava na frente da vez atual', () => {
    const g = rig(base(4), { current: 2 });
    removePlayer(g, 'p0');
    assert.equal(g.players[g.currentIndex]!.id, 'p2');
  });

  it('remover o jogador da vez passa para o próximo no sentido atual', () => {
    const g1 = rig(base(4), { current: 1 });
    removePlayer(g1, 'p1');
    assert.equal(g1.players[g1.currentIndex]!.id, 'p2');

    const g2 = rig(base(4), { current: 1 });
    g2.direction = -1;
    removePlayer(g2, 'p1');
    assert.equal(g2.players[g2.currentIndex]!.id, 'p0');

    const g3 = rig(base(4), { current: 3 });
    removePlayer(g3, 'p3');
    assert.equal(g3.players[g3.currentIndex]!.id, 'p0');
  });

  it('termina a partida sem vencedor quando sobra um só jogador', () => {
    const g = base(2);
    removePlayer(g, 'p1');
    assert.equal(g.phase, 'finished');
    assert.equal(g.winnerId, null);
  });

  it('ignora jogador desconhecido', () => {
    const g = base(3);
    assert.deepEqual(removePlayer(g, 'fantasma'), []);
    assert.equal(g.players.length, 3);
  });
});

// ---------------------------------------------------------------- privacidade

describe('visão do jogador', () => {
  it('não vaza mãos alheias nem o conteúdo do monte', () => {
    for (const n of [2, 4, 6]) {
      const g = base(n, 5);
      const me = g.players[0]!.id;
      const json = JSON.stringify(getPlayerView(g, me));
      const secret = [...g.drawPile, ...g.players.slice(1).flatMap((p) => p.hand)];
      for (const c of secret) assert.ok(!json.includes(`"${c.id}"`), `vazou ${c.id}`);
    }
  });

  it('mostra só contagens dos outros e a própria mão completa', () => {
    const g = base(3, 9);
    const v = getPlayerView(g, 'p1')!;
    assert.equal(v.hand.length, 7);
    assert.deepEqual(v.players.map((p) => p.handCount), [7, 7, 7]);
    assert.equal(v.drawPileCount, g.drawPile.length);
    assert.equal(getPlayerView(g, 'fantasma'), null);
  });

  it('só quem está na vez recebe jogadas/compra permitidas', () => {
    const g = rig(base(3), { current: 1 });
    assert.deepEqual(getPlayerView(g, 'p0')!.playableCardIds, []);
    assert.equal(getPlayerView(g, 'p0')!.canDraw, false);
    assert.equal(getPlayerView(g, 'p0')!.currentPlayerId, 'p1');
  });
});

// ---------------------------------------------------------------- simulação

describe('simulação de partidas aleatórias', () => {
  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} jogadores: nenhuma jogada legal falha e nenhuma carta é criada ou perdida`, () => {
      for (let seed = 1; seed <= 25; seed++) {
        const rng = seeded(seed * 101 + n);
        const g = createGame(ids(n), { rng });
        let steps = 0;
        while (g.phase === 'playing' && steps++ < 3000) {
          const me = g.players[g.currentIndex]!.id;
          const v = getPlayerView(g, me)!;
          if (v.frozen) {
            for (const w of [...g.unoWindows]) closeUnoWindow(g, w.id); // fim dos 3 s
            continue;
          }
          if (rng() < 0.7) applyAction(g, me, uno(), { rng }); // só vale se houver janela aberta

          const hasPlay = v.playableCardIds.length > 0;
          let action: GameAction;
          if (hasPlay && !(v.canDraw && rng() < 0.15) && !(v.canPass && rng() < 0.05)) {
            const id = v.playableCardIds[Math.floor(rng() * v.playableCardIds.length)]!;
            action = play([id], COLORS[Math.floor(rng() * 4)]);
          } else if (v.canDraw) action = draw();
          else action = pass();
          const r = applyAction(g, me, action, { rng });
          assert.ok(r.ok, `seed ${seed}: ${r.ok ? '' : r.code + ' ' + r.message}`);
          assert.equal(countCards(g), g.totalCards, `seed ${seed}: total de cartas mudou`);
          assert.ok(g.activeColor && COLORS.includes(g.activeColor));
        }
        const all = [...g.drawPile, ...g.discardPile, ...g.players.flatMap((p) => p.hand)];
        assert.equal(new Set(all.map((c) => c.id)).size, all.length, 'ids repetidos no fim');
        if (g.phase === 'finished') {
          assert.equal(g.players.find((p) => p.id === g.winnerId)!.hand.length, 0);
        }
      }
    });
  }

  it('sem cartas especiais no baralho, todas as partidas terminam com um vencedor', () => {
    // Na Etapa 2 as cartas de ação não são jogáveis: quem segura uma nunca zera a mão.
    // Por isso este teste retira essas cartas, para exercitar o caminho da vitória.
    for (const n of [2, 4, 6]) {
      for (let seed = 1; seed <= 15; seed++) {
        const rng = seeded(seed * 7 + n);
        const g = createGame(ids(n), { rng });
        const playable = (c: Card) => c.kind === 'number' || c.kind === 'wild';
        g.drawPile = g.drawPile.filter(playable);
        for (const p of g.players) {
          p.hand = p.hand.filter(playable);
          while (p.hand.length < 7) p.hand.push(g.drawPile.pop()!);
        }
        g.totalCards = countCards(g);

        for (let i = 0; i < 5000 && g.phase === 'playing'; i++) {
          const me = g.players[g.currentIndex]!.id;
          const v = getPlayerView(g, me)!;
          if (v.frozen) {
            for (const w of [...g.unoWindows]) closeUnoWindow(g, w.id);
            continue;
          }
          const a: GameAction =
            v.playableCardIds.length > 0 ? play([v.playableCardIds[0]!], 'red') : v.canDraw ? draw() : pass();
          const r = applyAction(g, me, a, { rng });
          assert.ok(r.ok);
          assert.equal(countCards(g), g.totalCards);
        }
        assert.equal(g.phase, 'finished', `${n} jogadores, seed ${seed}`);
        assert.ok(g.winnerId);
        assert.equal(g.players.find((p) => p.id === g.winnerId)!.hand.length, 0);
      }
    }
  });

});
