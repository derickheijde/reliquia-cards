import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { DEFAULT_LOOK, EMOTES, LOOK_COUNTS, isEmote, parseAppearance, randomAppearance } from './character.ts';

describe('aparência do personagem', () => {
  it('aceita a aparência padrão e rejeita lixo', () => {
    assert.deepEqual(parseAppearance(DEFAULT_LOOK), DEFAULT_LOOK);
    for (const bad of [null, 1, 'x', {}, { ...DEFAULT_LOOK, body: 'x' }, { ...DEFAULT_LOOK, skin: -1 }, { ...DEFAULT_LOOK, skin: LOOK_COUNTS.skin }, { ...DEFAULT_LOOK, hairColor: 1.5 }, { ...DEFAULT_LOOK, outfitStyle: '1' }]) {
      assert.equal(parseAppearance(bad), null);
    }
  });
  it('descarta campos extras (nada de lixo passando pela rede)', () => {
    const r = parseAppearance({ ...DEFAULT_LOOK, hack: '<script>' });
    assert.ok(r && !('hack' in r));
  });
  it('o sorteio sempre gera aparências válidas, em todo o intervalo', () => {
    for (const v of [0, 0.5, 0.999999]) assert.ok(parseAppearance(randomAppearance(() => v)));
    for (let i = 0; i < 200; i++) assert.ok(parseAppearance(randomAppearance()));
  });
  it('emojis permitidos', () => {
    for (const e of EMOTES) assert.equal(isEmote(e), true);
    assert.equal(isEmote('💩'), false);
    assert.equal(isEmote(5), false);
  });
});
