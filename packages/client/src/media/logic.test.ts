import test from 'node:test';
import assert from 'node:assert/strict';
import type { MediaItem, MediaState } from '@boteco/shared';
import { elapsedSeconds, planFor, startOffset, thumbUrl } from './logic.ts';

const item = (uid: number, kind: 'video' | 'playlist' = 'video'): MediaItem => ({ uid, kind, ref: 'abcdefghijk', title: '', addedBy: 'A' });
const st = (queue: MediaItem[], startedAt: number, now: number): MediaState => ({ queue, startedAt, now, seq: 1 });

test('elapsedSeconds usa o relógio do servidor, não o local', () => {
  // servidor 100s à frente do local: não pode afetar o resultado
  const s = st([item(1)], 1_000_000, 1_030_000);
  assert.equal(elapsedSeconds(s, 5), 30);
});

test('startOffset: ignora atraso pequeno e playlists', () => {
  assert.equal(startOffset(st([item(1)], 0, 2000), item(1), 0), 0);
  assert.equal(startOffset(st([item(1)], 0, 45_000), item(1), 0), 45);
  assert.equal(startOffset(st([item(1, 'playlist')], 0, 45_000), item(1, 'playlist'), 0), 0);
});

test('planFor: carrega o novo, não repete o mesmo, para quando esvazia', () => {
  assert.deepEqual(planFor(null, st([], 0, 0), 0), { type: 'none' });
  assert.deepEqual(planFor(1, st([], 0, 0), 0), { type: 'stop' });
  assert.equal(planFor(1, st([item(1)], 0, 0), 0).type, 'none');
  const p = planFor(1, st([item(2), item(3)], 0, 0), 0);
  assert.equal(p.type, 'load');
});

test('thumbUrl só para vídeos', () => {
  assert.match(thumbUrl(item(1))!, /abcdefghijk\/mqdefault\.jpg$/);
  assert.equal(thumbUrl(item(1, 'playlist')), null);
});
