import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { UnoClock } from './unoClock.ts';

/** Relógio e timers falsos: o tempo só anda quando o teste manda. */
function fake() {
  let t = 1000;
  let nextHandle = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock = new UnoClock({
    durationMs: 3000,
    now: () => t,
    setTimer: (fn, ms) => {
      const h = nextHandle++;
      timers.set(h, { at: t + ms, fn });
      return h;
    },
    clearTimer: (h) => void timers.delete(h as number),
  });
  const advance = (ms: number) => {
    t += ms;
    for (const [h, timer] of [...timers]) {
      if (timer.at <= t) {
        timers.delete(h);
        timer.fn();
      }
    }
  };
  return { clock, advance, timers };
}

describe('relógio da janela de UNO', () => {
  it('dispara ao fim dos 3 s, e não antes', () => {
    const { clock, advance } = fake();
    const expired: number[] = [];
    clock.sync('ABCDE', [7], (id) => expired.push(id));
    advance(2999);
    assert.deepEqual(expired, []);
    advance(1);
    assert.deepEqual(expired, [7]);
  });

  it('informa o tempo restante', () => {
    const { clock, advance } = fake();
    clock.sync('ABCDE', [7], () => {});
    assert.equal(clock.msLeft('ABCDE', 7), 3000);
    advance(1200);
    assert.equal(clock.msLeft('ABCDE', 7), 1800);
    assert.equal(clock.msLeft('ABCDE', 99), 0);
    assert.equal(clock.msLeft('OUTRA', 7), 0);
  });

  it('sincronizar de novo não reinicia nem duplica o timer', () => {
    const { clock, advance, timers } = fake();
    const expired: number[] = [];
    clock.sync('ABCDE', [7], (id) => expired.push(id));
    advance(1000);
    clock.sync('ABCDE', [7], (id) => expired.push(id));
    assert.equal(timers.size, 1);
    assert.equal(clock.msLeft('ABCDE', 7), 2000, 'o prazo original continua valendo');
    advance(2000);
    assert.deepEqual(expired, [7]);
  });

  it('janela resolvida (denúncia, jogada nova…) cancela o timer', () => {
    const { clock, advance, timers } = fake();
    const expired: number[] = [];
    clock.sync('ABCDE', [7, 8], (id) => expired.push(id));
    clock.sync('ABCDE', [8], (id) => expired.push(id));
    assert.equal(timers.size, 1);
    advance(3000);
    assert.deepEqual(expired, [8]);
  });

  it('janelas de salas diferentes são independentes', () => {
    const { clock, advance } = fake();
    const expired: string[] = [];
    clock.sync('AAAAA', [1], (id) => expired.push(`A${id}`));
    advance(1000);
    clock.sync('BBBBB', [1], (id) => expired.push(`B${id}`));
    advance(2000);
    assert.deepEqual(expired, ['A1']);
    advance(1000);
    assert.deepEqual(expired, ['A1', 'B1']);
  });

  it('clearRoom cancela tudo da sala', () => {
    const { clock, advance, timers } = fake();
    const expired: number[] = [];
    clock.sync('ABCDE', [1, 2], (id) => expired.push(id));
    clock.clearRoom('ABCDE');
    assert.equal(timers.size, 0);
    advance(5000);
    assert.deepEqual(expired, []);
    assert.equal(clock.msLeft('ABCDE', 1), 0);
  });
});
