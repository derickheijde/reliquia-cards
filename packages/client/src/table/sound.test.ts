import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { soundFor } from './sound.ts';

describe('mapa de sons', () => {
  it('cada sinal toca o som certo', () => {
    assert.equal(soundFor({ type: 'play', playerId: 'a', count: 1, cards: [] }), 'card');
    assert.equal(soundFor({ type: 'draw', playerId: 'a', count: 1, penalty: false }), 'draw');
    assert.equal(soundFor({ type: 'draw', playerId: 'a', count: 2, penalty: true }), 'penalty');
    assert.equal(soundFor({ type: 'uno_window', playerId: 'a' }), 'uno');
    assert.equal(soundFor({ type: 'finished', winnerId: 'a' }), 'win');
    assert.equal(soundFor({ type: 'start' }), null);
    assert.equal(soundFor({ type: 'direction', direction: 1 }), null);
  });
});
