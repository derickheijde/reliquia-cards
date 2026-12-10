import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { EMOTES } from '@boteco/shared';
import { EMOTE_POSE, POSE_MS, poseAt, poseForEmote, restPose } from './pose.ts';
import type { PoseKind } from './pose.ts';

const ctx = { rest: 66, reach: 140, spread: 18 };
const KINDS = Object.keys(POSE_MS) as PoseKind[];

describe('poses dos personagens', () => {
  it('todas as poses, em qualquer instante, têm só números finitos', () => {
    for (const k of KINDS) {
      for (let t = 0; t <= 5000; t += 37) {
        const p = poseAt(k, t, t * 3, ctx);
        const nums = [p.torso, p.headA, p.headB, p.tilt, p.r.a, p.r.b, p.r.s, p.l.a, p.l.b, p.l.s];
        assert.ok(nums.every(Number.isFinite), `${k} @${t}`);
      }
    }
  });

  it('jogar: a mão direita vai até o centro da mesa com a carta e volta; depois disso, repouso', () => {
    const rest = restPose(ctx, 0);
    const start = poseAt('play', 0, 0, ctx);
    assert.ok(Math.abs(start.r.a - rest.r.a) < 0.01);
    let maxA = 0;
    let cardSeen = false;
    let cardAfterDrop = false;
    for (let t = 0; t < 900; t += 10) {
      const p = poseAt('play', t, 0, ctx);
      maxA = Math.max(maxA, p.r.a);
      if (p.card) cardSeen = true;
      if (t > 500 && p.card) cardAfterDrop = true;
    }
    assert.ok(maxA >= ctx.reach - 9, 'chega à mesa');
    assert.ok(cardSeen && !cardAfterDrop, 'a carta fica na mesa depois da jogada');
    const end = poseAt('play', 900, 0, ctx);
    assert.deepEqual(end, restPose(ctx, 0));
  });

  it('vitória levanta as mãos (maiores e mais afastadas); derrota leva as mãos à cabeça', () => {
    const w = poseAt('win', 1000, 0, ctx);
    assert.ok(w.r.s > 1.2 && w.l.s > 1.2 && w.r.b > ctx.spread);
    const l = poseAt('lose', 1000, 0, ctx);
    assert.ok(l.r.a < 10 && l.l.a < 10, 'mãos perto da cabeça');
    assert.ok(l.torso < 0, 'ombros caídos');
  });

  it('comprar: a mão vai ao monte e volta carregando a carta; gritar UNO levanta as mãos', () => {
    let maxA = 0, cardOnReturn = false;
    for (let t = 0; t < 900; t += 10) {
      const p = poseAt('draw', t, 0, ctx);
      maxA = Math.max(maxA, p.r.a);
      if (t > 600 && p.card) cardOnReturn = true;
      if (t < 150) assert.equal(p.card, false);
    }
    assert.ok(maxA >= ctx.reach - 9 && cardOnReturn);
    const u = poseAt('uno', 700, 0, ctx);
    assert.ok(u.r.s > 1.2 && u.l.s > 1.2 && u.r.b > ctx.spread);
    assert.deepEqual(poseAt('draw', 901, 5, ctx), restPose(ctx, 5));
    assert.deepEqual(poseAt('uno', 1401, 5, ctx), restPose(ctx, 5));
  });

  it('pensar leva a mão ao queixo; provocar e ser atingido acabam sozinhos', () => {
    const t = poseAt('think', 1000, 0, ctx);
    assert.ok(t.r.a < 20 && t.tilt > 0.1);
    for (const k of ['taunt', 'hit'] as const) {
      assert.deepEqual(poseAt(k, POSE_MS[k]! + 1, 123, ctx), restPose(ctx, 123));
    }
  });

  it('cada emoji de provocação tem uma animação própria (todas diferentes e que terminam sozinhas)', () => {
    const kinds = EMOTES.map((e) => poseForEmote(e));
    assert.equal(new Set(kinds).size, EMOTES.length, 'nenhuma repetida');
    for (const e of EMOTES) assert.ok(EMOTE_POSE[e], `sem animação para ${e}`);
    for (const k of kinds) {
      assert.ok(POSE_MS[k] !== null);
      assert.deepEqual(poseAt(k, POSE_MS[k]! + 1, 9, ctx), restPose(ctx, 9));
    }
    assert.equal(poseForEmote('💩'), 'taunt');
  });

  it('beber: pega a caneca na mesa, leva à boca, inclina a cabeça e devolve', () => {
    const c = { ...ctx, mug: { a: 50, b: 70 } };
    const at = (ms: number) => poseAt('drink', ms, 0, c);
    assert.equal(at(100).mug, false, 'ainda sem a caneca');
    const grab = at(0.3 * 2600);
    assert.ok(Math.abs(grab.r.a - 50) < 0.5 && Math.abs(grab.r.b - 70) < 0.5 && grab.mug, 'segura a caneca onde ela está');
    const sip = at(0.65 * 2600);
    assert.ok(sip.r.a < 12 && sip.mug, 'caneca na boca');
    assert.ok(sip.headA < restPose(c, 0).headA - 1, 'cabeça para trás');
    assert.equal(at(2500).mug, false, 'devolveu a caneca');
  });

  it('palmas: as mãos se encontram à frente e se afastam; apontar segue a direção do alvo', () => {
    const gaps: number[] = [];
    for (let t = 300; t < 1500; t += 20) {
      const p = poseAt('clap', t, 0, ctx);
      gaps.push(p.r.b - p.l.b);
    }
    assert.ok(Math.min(...gaps) < 10 && Math.max(...gaps) > 20, 'abre e fecha');
    const right = poseAt('point', 800, 0, { ...ctx, aim: { a: 0, b: 1 } });
    const ahead = poseAt('point', 800, 0, { ...ctx, aim: { a: 1, b: 0 } });
    assert.ok(right.r.b > ahead.r.b + 20, 'aponta para a direita');
    assert.ok(ahead.r.a > right.r.a + 20, 'aponta para a frente');
  });
});
