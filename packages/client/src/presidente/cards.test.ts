import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { PCard, PRank, PSuit, PresView } from '@boteco/shared';
import { describeEvent, previewPlay, pruneIds, sortPresHand } from './cards.ts';

let n = 0;
const c = (rank: PRank, suit: PSuit = 'spades'): PCard => ({ id: `c${++n}`, rank, suit });
const J = (): PCard => ({ id: `j${++n}`, rank: null, suit: null });

const view = (table: PresView['table'] = []): PresView =>
  ({ table, hand: [], players: [], log: [], phase: 'playing' }) as unknown as PresView;

describe('Presidente (cliente): cartas e prévia da jogada', () => {
  it('ordena do 3 ao 2, coringas por último', () => {
    const sorted = sortPresHand([c('2'), J(), c('3'), c('K'), c('10')]);
    assert.deepEqual(sorted.map((x) => x.rank), ['3', '10', 'K', '2', null]);
  });

  it('abre a mesa com qualquer conjunto válido, mas coringa sozinho não', () => {
    assert.equal(previewPlay(view(), [c('5')]).canConfirm, true);
    assert.equal(previewPlay(view(), [c('5'), J()]).canConfirm, true);
    const alone = previewPlay(view(), [J()]);
    assert.equal(alone.canConfirm, false);
    assert.match(alone.message!, /Coringa/);
    assert.equal(previewPlay(view(), [c('5'), c('6')]).canConfirm, false);
    assert.equal(previewPlay(view(), []).message, null);
  });

  it('só cobre com a mesma quantidade e valor MAIOR (igual não cobre)', () => {
    const table = [{ playerId: 'x', cards: [c('9'), c('9', 'hearts')], rank: '9' as PRank, count: 2 }];
    assert.equal(previewPlay(view(table), [c('10'), c('10', 'hearts')]).canConfirm, true);
    assert.equal(previewPlay(view(table), [c('9', 'clubs'), c('9', 'diamonds')]).canConfirm, false);
    assert.equal(previewPlay(view(table), [c('K')]).canConfirm, false);
    assert.equal(previewPlay(view(table), [c('K'), J()]).canConfirm, true);
  });

  it('descarta da seleção cartas que saíram da mão', () => {
    const a = c('3');
    const b = c('4');
    assert.deepEqual(pruneIds([a.id, b.id, 'zzz'], [a]), [a.id]);
  });

  it('descreve os lances em português', () => {
    const name = (id: string) => (id === 'a' ? 'Ana' : 'Bia');
    assert.equal(describeEvent({ seq: 1, type: 'play', playerId: 'a', count: 2, rank: '7' }, name), 'Ana jogou 2 cartas de 7.');
    assert.equal(describeEvent({ seq: 2, type: 'play', playerId: 'b', count: 1, rank: 'K' }, name), 'Bia jogou uma carta de K.');
    assert.match(describeEvent({ seq: 3, type: 'autopass', playerId: 'a' }, name)!, /não conseguiu cobrir/);
    assert.match(describeEvent({ seq: 4, type: 'trick', playerId: 'b' }, name)!, /levou a rodada/);
  });
});
