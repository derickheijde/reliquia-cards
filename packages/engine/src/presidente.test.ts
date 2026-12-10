import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
  PRES_HAND_SIZE,
  beats,
  canBeatWithHand,
  classifySet,
  isBlockedHand,
  titlesFor,
} from '@boteco/shared';
import type { PCard, PRank, PSuit, PresAction } from '@boteco/shared';
import {
  applyPresAction,
  buildPresDeck,
  buildPresDecks,
  createPresidente,
  getPresView,
  removePresPlayer,
  strongestCards,
} from './presidente.ts';
import type { PresState } from './presidente.ts';

// ------------------------------------------------------------------ ajudantes

let uid = 0;
const c = (rank: PRank, suit: PSuit = 'spades'): PCard => ({ id: `t${++uid}-${suit}-${rank}`, rank, suit });
const J = (): PCard => ({ id: `t${++uid}-joker`, rank: null, suit: null });
const seqRng = () => {
  let s = 12345;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
};
let act = 0;
const aid = () => `a${++act}`;
const play = (s: PresState, who: string, cards: PCard[]) =>
  applyPresAction(s, who, { type: 'play', actionId: aid(), cardIds: cards.map((x) => x.id) });
const pass = (s: PresState, who: string) => applyPresAction(s, who, { type: 'pass', actionId: aid() });

/** Estado com mãos escolhidas a dedo; `first` abre a rodada. */
function setup(hands: Record<string, PCard[]>, first?: string): PresState {
  const ids = Object.keys(hands);
  const s = createPresidente(ids, { rng: seqRng(), firstPlayerId: first ?? ids[0] });
  for (const id of ids) s.hands[id] = hands[id]!;
  s.stock = [];
  return s;
}

/** Todos os que ainda estão na rodada passam, um a um (ninguém passa sozinho: cada um clica). */
function passAll(s: PresState): void {
  for (let i = 0; i < 20 && s.phase === 'playing' && s.plays.length > 0; i++) {
    assert.equal(pass(s, s.turnId!).ok, true);
  }
}

const total = (s: PresState) =>
  s.playerIds.reduce((n, id) => n + s.hands[id]!.length, 0) + s.stock.length + s.plays.reduce((n, p) => n + p.cards.length, 0);

// ------------------------------------------------------------------ baralho e distribuição

describe('Presidente: baralho e distribuição', () => {
  it('um baralho tem 52 cartas + 2 coringas, ids únicos', () => {
    const d = buildPresDeck(1);
    assert.equal(d.length, 54);
    assert.equal(d.filter((x) => x.rank === null).length, 2);
    assert.equal(new Set(d.map((x) => x.id)).size, 54);
    for (const rank of ['3', '10', 'J', 'A', '2'] as const) assert.equal(d.filter((x) => x.rank === rank).length, 4);
  });

  it('dois baralhos: 108 cartas, 4 coringas, ids únicos', () => {
    const d = buildPresDecks(2);
    assert.equal(d.length, 108);
    assert.equal(d.filter((x) => x.rank === null).length, 4);
    assert.equal(new Set(d.map((x) => x.id)).size, 108);
  });

  it('11 cartas para cada um; 1 baralho para 2–4 jogadores e 2 para 5–6; o resto fica no monte', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      const s = createPresidente(ids, { rng: seqRng() });
      assert.equal(s.decks, n >= 5 ? 2 : 1);
      for (const id of ids) assert.equal(s.hands[id]!.length, PRES_HAND_SIZE);
      const deckSize = n >= 5 ? 108 : 54;
      assert.equal(s.stock.length, deckSize - n * PRES_HAND_SIZE);
      const all = [...ids.flatMap((id) => s.hands[id]!), ...s.stock];
      assert.equal(new Set(all.map((x) => x.id)).size, deckSize);
    }
  });

  it('o primeiro jogador é o pedido (vencedor anterior) ou sorteado entre os jogadores', () => {
    const s = createPresidente(['a', 'b', 'c'], { firstPlayerId: 'c', rng: seqRng() });
    assert.equal(s.turnId, 'c');
    const r = createPresidente(['a', 'b', 'c'], { rng: () => 0.5 });
    assert.ok(['a', 'b', 'c'].includes(r.turnId!));
  });

  it('exige de 2 a 6 jogadores sem repetidos', () => {
    assert.throws(() => createPresidente(['a']));
    assert.throws(() => createPresidente(['a', 'a']));
    assert.throws(() => createPresidente(['a', 'b', 'c', 'd', 'e', 'f', 'g']));
  });
});

// ------------------------------------------------------------------ regras de conjunto

describe('Presidente: conjuntos e coringas', () => {
  it('conjunto = cartas reais de mesmo valor + coringas; coringa sozinho não vale', () => {
    assert.deepEqual(classifySet([c('7')]), { rank: '7', count: 1 });
    assert.deepEqual(classifySet([c('7'), c('7', 'hearts')]), { rank: '7', count: 2 });
    assert.deepEqual(classifySet([c('7'), J()]), { rank: '7', count: 2 });
    assert.deepEqual(classifySet([c('K'), J(), J()]), { rank: 'K', count: 3 });
    assert.equal(classifySet([J()]), null);
    assert.equal(classifySet([J(), J()]), null);
    assert.equal(classifySet([c('7'), c('8')]), null);
    assert.equal(classifySet([c('7'), c('8'), J()]), null);
    assert.equal(classifySet([]), null);
  });

  it('só vale valor MAIOR, com a mesma quantidade (igual não cobre)', () => {
    const top = { rank: '9' as PRank, count: 2 };
    assert.equal(beats({ rank: '10', count: 2 }, top), true);
    assert.equal(beats({ rank: '2', count: 2 }, top), true);
    assert.equal(beats({ rank: '9', count: 2 }, top), false);
    assert.equal(beats({ rank: '8', count: 2 }, top), false);
    assert.equal(beats({ rank: 'A', count: 3 }, top), false);
    assert.equal(beats({ rank: '3', count: 1 }, null), true);
  });

  it('ordem de força: 3 é o mais fraco e o 2 o mais forte', () => {
    const order: PRank[] = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];
    for (let i = 1; i < order.length; i++) {
      assert.equal(beats({ rank: order[i]!, count: 1 }, { rank: order[i - 1]!, count: 1 }), true);
      assert.equal(beats({ rank: order[i - 1]!, count: 1 }, { rank: order[i]!, count: 1 }), false);
    }
  });

  it('canBeatWithHand considera coringas como complemento, nunca sozinhos', () => {
    assert.equal(canBeatWithHand([c('K'), J()], { rank: 'Q', count: 2 }), true); // K + coringa = par de K
    assert.equal(canBeatWithHand([c('K'), J()], { rank: 'K', count: 2 }), false); // igual não cobre
    assert.equal(canBeatWithHand([c('5'), c('5', 'hearts')], { rank: '4', count: 3 }), false);
    assert.equal(canBeatWithHand([c('5'), c('5', 'hearts'), J()], { rank: '4', count: 3 }), true);
    assert.equal(canBeatWithHand([J(), J()], null), false);
    assert.equal(canBeatWithHand([J(), J()], { rank: '3', count: 1 }), false);
    assert.equal(isBlockedHand([J(), J()]), true);
    assert.equal(isBlockedHand([J(), c('3')]), false);
  });

  it('cargos por número de jogadores', () => {
    assert.deepEqual(titlesFor(2), ['presidente', 'cu']);
    assert.deepEqual(titlesFor(3), ['presidente', 'povo', 'cu']);
    assert.deepEqual(titlesFor(4), ['presidente', 'vice-presidente', 'vice-cu', 'cu']);
    assert.deepEqual(titlesFor(5), ['presidente', 'vice-presidente', 'povo', 'vice-cu', 'cu']);
    assert.deepEqual(titlesFor(6), ['presidente', 'vice-presidente', 'povo', 'povo', 'vice-cu', 'cu']);
  });
});

// ------------------------------------------------------------------ jogadas

describe('Presidente: jogadas e rodadas', () => {
  it('quem abre joga o que quiser (carta ou conjunto), mas não pode passar', () => {
    const s = setup({ a: [c('5'), c('5', 'hearts'), c('9')], b: [c('6'), c('6', 'hearts')], c: [c('3')] });
    assert.equal(pass(s, 'a').ok, false);
    assert.equal(getPresView(s, 'a')!.canPass, false);
    const r = play(s, 'a', [s.hands.a![0]!, s.hands.a![1]!]);
    assert.equal(r.ok, true);
    assert.equal(s.plays[0]!.count, 2);
  });

  it('só joga na sua vez, com cartas que tem', () => {
    const s = setup({ a: [c('5'), c('9')], b: [c('6'), c('7')], c: [c('3'), c('4')] });
    const before = JSON.stringify(s);
    assert.equal(play(s, 'b', [s.hands.b![0]!]).ok, false);
    assert.equal(applyPresAction(s, 'a', { type: 'play', actionId: aid(), cardIds: ['inexistente'] }).ok, false);
    assert.equal(applyPresAction(s, 'a', { type: 'play', actionId: aid(), cardIds: [] }).ok, false);
    const dup = s.hands.a![0]!.id;
    assert.equal(applyPresAction(s, 'a', { type: 'play', actionId: aid(), cardIds: [dup, dup] }).ok, false);
    assert.equal(JSON.stringify(s), before, 'recusas não mudam o estado');
  });

  it('o próximo precisa de valor MAIOR e da mesma quantidade; igual é recusado', () => {
    const s = setup({
      a: [c('9'), c('A')],
      b: [c('9', 'hearts'), c('10'), c('Q'), c('Q', 'hearts')],
      c: [c('3'), c('4')],
    });
    assert.equal(play(s, 'a', [s.hands.a![0]!]).ok, true);
    assert.equal(s.turnId, 'b');
    const equal = play(s, 'b', [s.hands.b![0]!]);
    assert.equal(equal.ok, false);
    const two = play(s, 'b', [s.hands.b![2]!, s.hands.b![3]!]);
    assert.equal(two.ok, false, 'quantidade diferente');
    assert.equal(play(s, 'b', [s.hands.b![1]!]).ok, true);
    assert.equal(s.plays.length, 2);
  });

  it('ninguém passa sozinho: mesmo sem carta para cobrir, cada um precisa clicar em Passar', () => {
    const s = setup({
      a: [c('K'), c('3')],
      b: [c('4'), c('5')], // não cobre K
      c: [c('6'), c('7')], // não cobre K
    });
    assert.equal(play(s, 'a', [s.hands.a![0]!]).ok, true);
    // a vez vai para b mesmo ele não tendo como cobrir: ninguém descobre isso sem ele passar
    assert.equal(s.turnId, 'b');
    assert.equal(getPresView(s, 'b')!.canPass, true);
    assert.equal(s.log.some((e) => e.type === 'autopass'), false);
    assert.equal(pass(s, 'b').ok, true);
    assert.equal(s.turnId, 'c');
    assert.equal(pass(s, 'c').ok, true);
    // todos passaram: a ganha a rodada e abre a próxima
    assert.equal(s.plays.length, 0);
    assert.equal(s.turnId, 'a');
    assert.deepEqual(s.passed, []);
    assert.ok(s.log.some((e) => e.type === 'trick' && e.playerId === 'a'));
  });

  it('dá para blefar: passar com carta que cobriria é igual a passar sem ela (mesma vez, mesmo registro)', () => {
    const s1 = setup({ a: [c('5'), c('3')], b: [c('9'), c('J')], c: [c('4'), c('6')] });
    const s2 = setup({ a: [c('5'), c('3')], b: [c('3', 'hearts'), c('4', 'hearts')], c: [c('4'), c('6')] });
    for (const s of [s1, s2]) {
      play(s, 'a', [s.hands.a![0]!]);
      assert.equal(s.turnId, 'b');
      assert.equal(pass(s, 'b').ok, true);
    }
    assert.deepEqual(s1.log.map((e) => e.type), s2.log.map((e) => e.type));
    assert.equal(s1.turnId, s2.turnId);
  });

  it('quem passa fica fora até a próxima rodada', () => {
    const s = setup({
      a: [c('5'), c('3')],
      b: [c('9'), c('J')],
      c: [c('Q'), c('K')],
    });
    play(s, 'a', [s.hands.a![0]!]);
    assert.equal(s.turnId, 'b');
    assert.equal(pass(s, 'b').ok, true); // podia cobrir, mas não quis
    assert.deepEqual(s.passed, ['b']);
    assert.equal(s.turnId, 'c');
    play(s, 'c', [s.hands.c![0]!]); // Q
    // a (só tem 3) ainda precisa passar; b já está fora
    assert.equal(s.turnId, 'a');
    assert.equal(pass(s, 'a').ok, true);
    assert.equal(s.plays.length, 0); // c ganhou a rodada
    assert.equal(s.turnId, 'c');
    assert.deepEqual(s.passed, []); // b volta na próxima rodada
  });

  it('a vez volta a quem ainda não passou, se o valor subir', () => {
    const s = setup({
      a: [c('5'), c('K')],
      b: [c('6'), c('7')],
      c: [c('8'), c('9')],
    });
    play(s, 'a', [s.hands.a![0]!]); // 5
    play(s, 'b', [s.hands.b![0]!]); // 6
    assert.equal(s.turnId, 'c');
    play(s, 'c', [s.hands.c![0]!]); // 8
    // a pode cobrir com K e ainda não passou: volta para ele
    assert.equal(s.turnId, 'a');
    assert.equal(play(s, 'a', [s.hands.a![0]!]).ok, true);
  });

  it('jogar o 2 (o mais forte) encerra a rodada na hora; quem jogou abre a próxima', () => {
    const s = setup({ a: [c('2'), c('3')], b: [c('A'), c('4')], c: [c('K'), c('5')] });
    play(s, 'a', [s.hands.a![0]!]);
    assert.equal(s.plays.length, 0, 'mesa limpa');
    assert.equal(s.turnId, 'a');
    assert.equal(s.leaderId, 'a');
    assert.deepEqual(s.passed, []);
    assert.ok(s.log.some((e) => e.type === 'trick' && e.playerId === 'a'));
  });

  it('um conjunto de 2 (inclusive com coringa) também encerra a rodada na hora', () => {
    const s = setup({
      a: [c('2'), c('2', 'hearts'), c('3')],
      b: [c('A'), c('4')],
      c: [c('K'), c('5'), c('2', 'clubs'), J()],
    });
    play(s, 'a', [s.hands.a![0]!, s.hands.a![1]!]); // par de 2
    assert.equal(s.plays.length, 0);
    assert.equal(s.turnId, 'a');
    play(s, 'a', [s.hands.a![0]!]); // o 3 que sobrou (abre a rodada)
    assert.equal(s.phase, 'playing');
    pass(s, s.turnId!);
    const s2 = setup({ a: [c('9'), c('3')], b: [c('2'), J(), c('4')], c: [c('K'), c('5')] });
    play(s2, 'a', [s2.hands.a![0]!]); // 9
    assert.equal(s2.turnId, 'b');
    play(s2, 'b', [s2.hands.b![0]!]); // 2 sozinho
    assert.equal(s2.plays.length, 0);
    assert.equal(s2.turnId, 'b');
    const joker = s2.hands.b!.find((x) => x.rank === null)!;
    const four = s2.hands.b!.find((x) => x.rank === '4')!;
    assert.equal(play(s2, 'b', [joker, four]).ok, true); // coringa + 4 = par de 4 (abre)
    assert.equal(s2.plays[0]!.rank, '4');
  });

  it('só o 2 encerra na hora: o A ainda deixa os outros passarem ou cobrirem com o 2', () => {
    const s = setup({ a: [c('A'), c('3')], b: [c('2'), c('4')], c: [c('K'), c('5')] });
    play(s, 'a', [s.hands.a![0]!]);
    assert.equal(s.plays.length, 1);
    assert.equal(s.turnId, 'b');
    play(s, 'b', [s.hands.b![0]!]); // 2 cobre o A e encerra
    assert.equal(s.plays.length, 0);
    assert.equal(s.turnId, 'b');
  });

  it('coringa completa o conjunto e assume o valor das cartas reais', () => {
    const s = setup({ a: [c('7'), J(), c('4')], b: [c('8'), c('8', 'hearts'), c('3')], c: [c('3', 'hearts')] });
    assert.equal(play(s, 'a', [s.hands.a![1]!]).ok, false, 'coringa sozinho');
    assert.equal(play(s, 'a', [s.hands.a![0]!, s.hands.a![1]!]).ok, true); // par de 7
    assert.equal(s.plays[0]!.rank, '7');
    assert.equal(s.plays[0]!.count, 2);
    assert.equal(s.turnId, 'b');
    assert.equal(play(s, 'b', [s.hands.b![0]!, s.hands.b![1]!]).ok, true); // par de 8 cobre
  });

  it('conjuntos grandes (quina, sena…) com coringas', () => {
    const s = setup({
      a: [c('6'), c('6', 'hearts'), c('6', 'clubs'), J(), J(), c('3')],
      b: [c('7'), c('7', 'hearts'), c('7', 'clubs'), c('7', 'diamonds'), J(), c('4')],
      c: [c('3', 'hearts')],
    });
    const six = s.hands.a!.slice(0, 5); // 3 seis + 2 coringas = quina
    assert.equal(play(s, 'a', six).ok, true);
    assert.equal(s.plays[0]!.count, 5);
    assert.equal(play(s, 'b', s.hands.b!.slice(0, 5)).ok, true); // quadra de 7 + coringa cobre
  });

  it('ações repetidas (mesmo actionId) são ignoradas', () => {
    const s = setup({ a: [c('5'), c('9')], b: [c('6'), c('7')] });
    const card = s.hands.a![0]!;
    const act1: PresAction = { type: 'play', actionId: 'repetida', cardIds: [card.id] };
    assert.equal(applyPresAction(s, 'a', act1).ok, true);
    const again = applyPresAction(s, 'a', act1);
    assert.equal(again.ok, false);
    if (!again.ok) assert.equal(again.code, 'DUPLICATE_ACTION');
  });

  it('conserva as cartas durante o jogo', () => {
    const s = createPresidente(['a', 'b', 'c', 'd'], { rng: seqRng() });
    const start = total(s);
    let played = 0; // cartas jogadas saem de cena: contamos separadamente
    for (let i = 0; i < 400 && s.phase === 'playing'; i++) {
      const me = s.turnId!;
      const hand = s.hands[me]!;
      const top = s.plays[s.plays.length - 1];
      const want = top ? top.count : 1;
      const rank = hand.find((x) => x.rank !== null && (!top || canBeatWithHand(hand, { rank: top.rank, count: want })))?.rank;
      let done = false;
      if (rank) {
        const reals = hand.filter((x) => x.rank === rank);
        const jokers = hand.filter((x) => x.rank === null);
        const pick = [...reals, ...jokers].slice(0, want);
        if (pick.length === want && play(s, me, pick).ok) {
          done = true;
          played += want;
        }
      }
      if (!done) assert.equal(pass(s, me).ok, true);
      // as jogadas da rodada em andamento ainda estão em `plays` (já contadas por `total`)
      const onTable = s.plays.reduce((n, p) => n + p.cards.length, 0);
      assert.equal(total(s) - onTable + played, start);
    }
  });
});

// ------------------------------------------------------------------ fim da partida, cargos, pontos

/** Joga uma partida "roteirizada": cada jogador tem cartas crescentes e termina na ordem desejada. */
function finishHand(ids: string[], order: string[]): PresState {
  // Cada um tem 1 carta; vence quem tiver a maior carta... aqui controlamos a ordem de término.
  const strong: PRank[] = ['2', 'A', 'K', 'Q', 'J', '10'];
  const hands: Record<string, PCard[]> = {};
  order.forEach((id, i) => (hands[id] = [c(strong[i]!)]));
  // reordena as chaves na ordem da mesa
  const ordered: Record<string, PCard[]> = {};
  for (const id of ids) ordered[id] = hands[id]!;
  const s = setup(ordered, order[0]);
  return s;
}

describe('Presidente: cargos e pontos', () => {
  it('com 4 jogadores: presidente 2 pts, vice 1 pt, cargos na ordem de chegada', () => {
    const ids = ['a', 'b', 'c', 'd'];
    const s = finishHand(ids, ['c', 'a', 'd', 'b']);
    // c joga o 2 e termina primeiro; os outros passam; abre quem vem depois de c na mesa (d)
    assert.equal(play(s, 'c', s.hands.c!).ok, true);
    assert.equal(s.finishOrder[0], 'c');
    passAll(s);
    assert.equal(s.turnId, 'd');
    assert.equal(play(s, 'd', s.hands.d!).ok, true);
    passAll(s);
    assert.equal(s.turnId, 'a');
    assert.equal(play(s, 'a', s.hands.a!).ok, true);
    assert.equal(s.phase, 'handOver'); // b é o último com cartas
    assert.deepEqual(s.finishOrder, ['c', 'd', 'a', 'b']);
    assert.equal(s.titles.c, 'presidente');
    assert.equal(s.titles.d, 'vice-presidente');
    assert.equal(s.titles.a, 'vice-cu');
    assert.equal(s.titles.b, 'cu');
    assert.equal(s.points.c, 2);
    assert.equal(s.points.d, 1);
    assert.equal(s.points.a, 0);
    assert.equal(s.points.b, 0);
  });

  it('com 2 e 3 jogadores só o presidente pontua (2 pts)', () => {
    const two = setup({ a: [c('2')], b: [c('3'), c('4')] });
    play(two, 'a', two.hands.a!);
    assert.equal(two.phase, 'handOver');
    assert.equal(two.titles.a, 'presidente');
    assert.equal(two.titles.b, 'cu');
    assert.equal(two.points.a, 2);
    assert.equal(two.points.b, 0);

    const three = setup({ a: [c('2')], b: [c('3')], c: [c('4'), c('5')] });
    play(three, 'a', three.hands.a!);
    assert.equal(three.phase, 'playing'); // b e c ainda têm cartas
    passAll(three);
    play(three, three.turnId!, [three.hands[three.turnId!]![0]!]);
    assert.equal(three.phase, 'handOver');
    assert.deepEqual([three.titles.a, three.titles.b, three.titles.c].sort(), ['cu', 'povo', 'presidente'].sort());
    assert.equal(three.points.a, 2);
    assert.equal(Object.values(three.points).reduce((n, v) => n + v, 0), 2);
  });

  it('o jogo termina com 11 pontos ou mais; vence o maior placar', () => {
    const s = setup({ a: [c('2')], b: [c('3'), c('4')] });
    s.points.a = 10;
    play(s, 'a', s.hands.a!);
    assert.equal(s.phase, 'gameOver');
    assert.equal(s.winnerId, 'a');
    assert.equal(s.points.a, 12);
    const later = applyPresAction(s, 'b', { type: 'next', actionId: aid() });
    assert.equal(later.ok, false);
  });

  it('abaixo de 11 a partida pede a próxima (nova distribuição)', () => {
    const s = setup({ a: [c('2')], b: [c('3'), c('4')] });
    play(s, 'a', s.hands.a!);
    assert.equal(s.phase, 'handOver');
    assert.equal(applyPresAction(s, 'a', { type: 'play', actionId: aid(), cardIds: [] }).ok, false);
  });

  it('mão só de coringas não joga: a partida acaba e essa pessoa fica por último', () => {
    const s = setup({ a: [c('2')], b: [J(), J()], c: [c('4'), c('5')] });
    play(s, 'a', s.hands.a!);
    // a terminou; sobram b (só coringas) e c (cartas reais) → c continua até acabar ou ficar só com coringa
    assert.equal(s.phase, 'playing');
    passAll(s); // b (só coringas) também precisa passar
    assert.equal(s.turnId, 'c');
    play(s, 'c', [s.hands.c![0]!]);
    passAll(s);
    play(s, 'c', [s.hands.c![0]!]);
    assert.equal(s.phase, 'handOver');
    assert.equal(s.titles.a, 'presidente');
    assert.equal(s.titles.c, 'povo');
    assert.equal(s.titles.b, 'cu');
  });
});

// ------------------------------------------------------------------ troca de cartas

describe('Presidente: troca entre partidas', () => {
  const strengthOf = (x: PCard) => ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'].indexOf(x.rank!);

  /** 4 jogadores no fim de uma partida: b presidente, d vice, a vice-cu, c cu. Já começa a troca. */
  function startExchange(): PresState {
    const s = createPresidente(['a', 'b', 'c', 'd'], { rng: seqRng(), firstPlayerId: 'a' });
    s.phase = 'handOver';
    s.finishOrder = ['b', 'd', 'a', 'c'];
    s.titles = { b: 'presidente', d: 'vice-presidente', a: 'vice-cu', c: 'cu' };
    assert.equal(applyPresAction(s, 'b', { type: 'next', actionId: aid() }, { rng: seqRng() }).ok, true);
    return s;
  }
  const give = (s: PresState, who: string, cards: PCard[]) =>
    applyPresAction(s, who, { type: 'give', actionId: aid(), cardIds: cards.map((x) => x.id) });

  it('começa pela entrega: ninguém recebe nada antes de Cu e Vice-cu escolherem', () => {
    const s = startExchange();
    assert.equal(s.phase, 'exchange');
    assert.equal(s.exchangeStage, 'give');
    assert.equal(s.dealNo, 2);
    for (const id of ['a', 'b', 'c', 'd']) assert.equal(s.hands[id]!.length, PRES_HAND_SIZE, 'ainda 11 para cada');
    const cu = s.exchanges.find((e) => e.poorId === 'c')!;
    const viceCu = s.exchanges.find((e) => e.poorId === 'a')!;
    assert.deepEqual([cu.richId, cu.count, cu.given], ['b', 2, null]);
    assert.deepEqual([viceCu.richId, viceCu.count, viceCu.given], ['d', 1, null]);
    // quem entrega vê o que deve fazer; o Presidente só espera
    assert.deepEqual(getPresView(s, 'c')!.exchange!.youGive, { toId: 'b', count: 2, strongest: true });
    assert.deepEqual(getPresView(s, 'a')!.exchange!.youGive, { toId: 'd', count: 1, strongest: true });
    assert.equal(getPresView(s, 'b')!.exchange!.youGive, null);
    assert.deepEqual(getPresView(s, 'b')!.exchange!.waitingFor.sort(), ['a', 'c']);
    // ninguém joga antes de a troca terminar
    assert.equal(play(s, 'b', [s.hands.b![0]!]).ok, false);
  });

  it('o jogo só aceita a entrega se forem as cartas MAIS FORTES (coringas não contam)', () => {
    const s = startExchange();
    s.hands.c = [c('3'), c('4'), c('5'), c('K'), c('A'), c('A', 'hearts'), c('2'), J(), J(), c('9'), c('J')];
    const hand = s.hands.c;
    const by = (rank: string) => hand.filter((x) => x.rank === rank);
    // erradas: uma fraca no lugar, coringa no lugar, quantidade errada
    assert.equal(give(s, 'c', [by('A')[0]!, by('3')[0]!]).ok, false);
    assert.equal(give(s, 'c', [by('2')[0]!, hand.find((x) => x.rank === null)!]).ok, false, 'coringa não conta');
    assert.equal(give(s, 'c', [by('2')[0]!]).ok, false, 'quantidade errada');
    assert.equal(give(s, 'c', [by('2')[0]!, by('K')[0]!]).ok, false, 'o segundo mais forte é A');
    assert.equal(s.hands.c.length, 11, 'recusas não mexem na mão');
    // certas: o 2 e um dos dois Ás (qualquer naipe)
    assert.equal(give(s, 'c', [by('2')[0]!, by('A')[1]!]).ok, true);
    assert.equal(s.hands.c.length, 9);
    assert.equal(give(s, 'c', [by('A')[0]!, by('K')[0]!]).ok, false, 'já entregou');
  });

  it('empate de valor: qualquer carta do mesmo valor serve (naipe não conta)', () => {
    const s = startExchange();
    s.hands.a = [c('3'), c('K'), c('K', 'hearts'), c('K', 'clubs'), c('5'), c('6'), c('7'), c('8'), c('9'), c('10'), c('J')];
    for (const k of s.hands.a.filter((x) => x.rank === 'K')) {
      const t = structuredClone(s);
      assert.equal(give(t, 'a', [k]).ok, true);
    }
    assert.equal(give(s, 'a', [s.hands.a![0]!]).ok, false, 'o 3 não é o mais forte');
  });

  it('só depois que Cu e Vice-cu entregam o Presidente e o Vice recebem e devolvem (livre escolha)', () => {
    const s = startExchange();
    const cuGive = strongestCards(s.hands.c!, 2);
    const vcGive = strongestCards(s.hands.a!, 1);
    // o Presidente ainda não pode devolver nada
    assert.equal(give(s, 'b', s.hands.b!.slice(0, 2)).ok, false);
    assert.equal(give(s, 'c', cuGive).ok, true);
    assert.equal(s.exchangeStage, 'give', 'falta o Vice-cu');
    assert.equal(give(s, 'b', s.hands.b!.slice(0, 2)).ok, false, 'ainda na etapa de entrega');
    assert.equal(give(s, 'a', vcGive).ok, true);
    assert.equal(s.exchangeStage, 'return');

    // quem entregou vê o que deu; quem recebeu vê o que recebeu
    const cuView = getPresView(s, 'c')!.exchange!;
    assert.deepEqual(cuView.gave.map((x) => x.id).sort(), cuGive.map((x) => x.id).sort());
    assert.equal(cuView.youGive, null);
    const presView = getPresView(s, 'b')!.exchange!;
    assert.deepEqual(presView.received.map((x) => x.id).sort(), cuGive.map((x) => x.id).sort());
    assert.deepEqual(presView.youGive, { toId: 'c', count: 2, strongest: false });
    assert.equal(s.hands.b!.length, PRES_HAND_SIZE + 2);
    assert.equal(s.hands.c!.length, PRES_HAND_SIZE - 2);

    // devolução: exatamente 2 (Presidente) e 1 (Vice), cartas quaisquer, inclusive as recebidas
    assert.equal(give(s, 'b', s.hands.b!.slice(0, 1)).ok, false, 'quantidade errada');
    assert.equal(give(s, 'c', s.hands.c!.slice(0, 2)).ok, false, 'quem entregou não devolve');
    assert.equal(give(s, 'b', cuGive).ok, true, 'pode devolver as mesmas que recebeu');
    assert.equal(s.phase, 'exchange');
    assert.equal(give(s, 'b', s.hands.b!.slice(0, 2)).ok, false, 'já devolveu');
    assert.equal(give(s, 'd', s.hands.d!.slice(0, 1)).ok, true);
    assert.equal(s.phase, 'playing');
    assert.equal(s.turnId, 'b', 'o Presidente abre a partida');
    for (const id of ['a', 'b', 'c', 'd']) assert.equal(s.hands[id]!.length, PRES_HAND_SIZE);
    const all = ['a', 'b', 'c', 'd'].flatMap((id) => s.hands[id]!).concat(s.stock);
    assert.equal(new Set(all.map((x) => x.id)).size, 54);
    assert.ok(strengthOf(c('2')) > 0);
  });

  it('coringas não contam como cartas fortes: o Cu não entrega coringa', () => {
    const hand = [c('3'), c('2'), J(), c('A'), c('K'), J()];
    assert.ok(strongestCards(hand, 3).every((x) => x.rank !== null));
    assert.deepEqual(new Set(strongestCards(hand, 2).map((x) => x.rank)), new Set(['2', 'A']));
    assert.deepEqual(new Set(strongestCards([c('3'), c('A'), c('K')], 2).map((x) => x.rank)), new Set(['A', 'K']));
  });

  it('com 2 e 3 jogadores só troca Cu ↔ Presidente (2 cartas)', () => {
    for (const n of [2, 3]) {
      const ids = ['a', 'b', 'c'].slice(0, n);
      const s = createPresidente(ids, { rng: seqRng(), firstPlayerId: 'a' });
      s.phase = 'handOver';
      s.finishOrder = [...ids];
      applyPresAction(s, 'a', { type: 'next', actionId: aid() }, { rng: seqRng() });
      assert.equal(s.exchanges.length, 1);
      assert.equal(s.exchanges[0]!.count, 2);
      assert.equal(s.exchanges[0]!.richId, 'a');
      assert.equal(s.exchanges[0]!.poorId, ids[n - 1]);
    }
  });
});

// ------------------------------------------------------------------ visão e saída

describe('Presidente: visão privada e saída de jogadores', () => {
  it('a visão nunca traz mãos de outros jogadores nem o monte', () => {
    const s = createPresidente(['a', 'b', 'c'], { rng: seqRng() });
    const view = getPresView(s, 'a')!;
    const mine = new Set(view.hand.map((x) => x.id));
    const text = JSON.stringify(view);
    for (const id of ['b', 'c']) {
      for (const card of s.hands[id]!) assert.equal(text.includes(card.id), false, 'carta de outro jogador vazou');
    }
    for (const card of s.stock) assert.equal(text.includes(card.id), false, 'monte vazou');
    assert.equal(mine.size, PRES_HAND_SIZE);
    assert.deepEqual(
      view.players.map((p) => p.handCount),
      [11, 11, 11],
    );
    assert.equal(getPresView(s, 'x'), null);
  });

  it('canPlay/canPass só valem na sua vez; quem abre não passa', () => {
    const s = setup({ a: [c('5'), c('9')], b: [c('6'), c('J')], c: [c('7'), c('K')] });
    assert.equal(getPresView(s, 'a')!.canPlay, true);
    assert.equal(getPresView(s, 'a')!.canPass, false);
    assert.equal(getPresView(s, 'b')!.canPlay, false);
    play(s, 'a', [s.hands.a![0]!]);
    assert.equal(getPresView(s, 'b')!.canPlay, true);
    assert.equal(getPresView(s, 'b')!.canPass, true);
  });

  it('quem sai no meio da rodada: a rodada recomeça e o jogo segue', () => {
    const s = setup({ a: [c('5'), c('9')], b: [c('6'), c('J')], c: [c('7'), c('K')] });
    play(s, 'a', [s.hands.a![0]!]);
    removePresPlayer(s, 'b'); // era a vez dele
    assert.deepEqual(s.playerIds, ['a', 'c']);
    assert.ok(s.turnId === 'a' || s.turnId === 'c');
    assert.equal(s.plays.length, 0);
    assert.equal(s.phase, 'playing');
  });

  it('com menos de 2 jogadores o jogo termina', () => {
    const s = setup({ a: [c('5')], b: [c('6')] });
    removePresPlayer(s, 'b');
    assert.equal(s.phase, 'gameOver');
    assert.equal(s.winnerId, 'a');
  });
});

// ------------------------------------------------------------------ simulação de jogos inteiros

describe('Presidente: simulação de jogos completos (sem travar)', () => {
  it('jogadores aleatórios terminam o jogo com 2 a 6 pessoas, conservando as cartas', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      for (let game = 0; game < 25; game++) {
        const ids = Array.from({ length: n }, (_, i) => `p${i}`);
        const rng = (() => {
          let x = n * 1000 + game + 1;
          return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
        })();
        const s = createPresidente(ids, { rng });
        const deckSize = n >= 5 ? 108 : 54;
        let steps = 0;
        while (s.phase !== 'gameOver') {
          assert.ok(++steps < 20000, `travou (n=${n}, jogo ${game}, fase ${s.phase})`);
          if (s.phase === 'handOver') {
            assert.equal(applyPresAction(s, ids[0]!, { type: 'next', actionId: aid() }, { rng }).ok, true);
            continue;
          }
          if (s.phase === 'exchange') {
            const stage = s.exchangeStage;
            const pending = s.exchanges.filter((e) => (stage === 'give' ? e.given === null : e.returned === null));
            for (const e of pending) {
              const who = stage === 'give' ? e.poorId : e.richId;
              const cards = stage === 'give' ? strongestCards(s.hands[who]!, e.count) : s.hands[who]!.slice(0, e.count);
              const r = applyPresAction(s, who, { type: 'give', actionId: aid(), cardIds: cards.map((x) => x.id) });
              assert.equal(r.ok, true);
            }
            continue;
          }
          const me = s.turnId!;
          assert.ok(me && s.playerIds.includes(me), 'sempre há alguém na vez');
          assert.ok(s.hands[me]!.length > 0, 'quem está na vez tem cartas');
          const top = s.plays[s.plays.length - 1];
          const hand = s.hands[me]!;
          // às vezes passa de propósito, mesmo podendo cobrir
          const wantPass = top && rng() < 0.25;
          let ok = false;
          if (!wantPass) {
            const want = top ? top.count : 1 + Math.floor(rng() * 3);
            const ranks = [...new Set(hand.filter((x) => x.rank !== null).map((x) => x.rank!))];
            for (const rank of ranks.sort(() => rng() - 0.5)) {
              const reals = hand.filter((x) => x.rank === rank);
              const jokers = hand.filter((x) => x.rank === null);
              const size = top ? want : Math.min(want, reals.length + jokers.length);
              const pick = [...reals, ...jokers].slice(0, size);
              if (pick.length === size && play(s, me, pick).ok) {
                ok = true;
                break;
              }
            }
          }
          if (!ok) {
            const r = pass(s, me);
            if (!r.ok) {
              // quem abre não pode passar: joga a menor carta real que tiver
              const lone = hand.find((x) => x.rank !== null)!;
              assert.equal(play(s, me, [lone]).ok, true);
            }
          }
        }
        assert.ok(s.winnerId);
        assert.ok(s.points[s.winnerId!]! >= 11);
        const all = [...ids.flatMap((id) => s.hands[id]!), ...s.stock];
        assert.ok(all.length <= deckSize);
        assert.equal(new Set(all.map((x) => x.id)).size, all.length, 'sem cartas duplicadas');
      }
    }
  });
});
