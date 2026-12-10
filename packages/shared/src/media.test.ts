import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { mediaLabel, parseMediaLink } from './media.ts';

const V = 'dQw4w9WgXcQ';
const L = 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf';

describe('links do YouTube', () => {
  it('reconhece vídeos em todos os formatos comuns', () => {
    for (const u of [
      `https://www.youtube.com/watch?v=${V}`,
      `youtube.com/watch?v=${V}&t=42s`,
      `https://youtu.be/${V}?si=abc`,
      `https://m.youtube.com/watch?v=${V}`,
      `https://music.youtube.com/watch?v=${V}&list=${L}`,
      `https://www.youtube.com/shorts/${V}`,
      `https://www.youtube.com/embed/${V}`,
      `https://www.youtube.com/live/${V}`,
      `  https://youtu.be/${V}  `,
    ]) {
      assert.deepEqual(parseMediaLink(u), { kind: 'video', ref: V }, u);
    }
  });

  it('reconhece playlists; vídeo dentro de playlist vale como vídeo único', () => {
    assert.deepEqual(parseMediaLink(`https://www.youtube.com/playlist?list=${L}`), { kind: 'playlist', ref: L });
    assert.deepEqual(parseMediaLink(`https://www.youtube.com/watch?list=${L}`), { kind: 'playlist', ref: L });
    assert.deepEqual(parseMediaLink(`https://www.youtube.com/watch?v=${V}&list=${L}`), { kind: 'video', ref: V });
  });

  it('recusa o que não é YouTube, links malformados e entradas estranhas', () => {
    for (const bad of [
      '',
      'oi',
      'https://vimeo.com/123456',
      `https://youtube.com.evil.com/watch?v=${V}`,
      `https://evil.com/watch?v=${V}`,
      `javascript:alert(1)`,
      `https://www.youtube.com/watch?v=curto`,
      `https://www.youtube.com/watch?v=${V}extra`,
      `https://www.youtube.com/playlist?list=abc`,
      `https://www.youtube.com/`,
      `https://www.youtube.com/watch?v=${V} outro`,
      'x'.repeat(400),
      null,
      42,
      {},
    ]) {
      assert.equal(parseMediaLink(bad), null, String(bad));
    }
  });

  it('rótulo: título quando existe, genérico antes disso', () => {
    const base = { uid: 1, addedBy: 'a' };
    assert.equal(mediaLabel({ ...base, kind: 'video', ref: V, title: 'Música' }), 'Música');
    assert.match(mediaLabel({ ...base, kind: 'video', ref: V, title: '' }), /Vídeo dQw4/);
    assert.equal(mediaLabel({ ...base, kind: 'playlist', ref: L, title: '' }), 'Playlist');
  });
});
