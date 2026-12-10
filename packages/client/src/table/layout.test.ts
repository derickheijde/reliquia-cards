import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { RecordingPainter } from '../art/painter.ts';
import { drawTableBackdrop } from '../art/tableArt.ts';
import { TABLE_H, TABLE_W, fanOffset, layoutFor, miniCardCount, seatOf, seatPositions, usedSlots } from './layout.ts';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

describe('mesas e cadeiras', () => {
  it('2 a 4 jogadores usam uma mesa; 5 e 6 usam duas mesas juntas', () => {
    for (const n of [2, 3, 4]) assert.equal(layoutFor(n).tables.length, 1);
    for (const n of [5, 6]) assert.equal(layoutFor(n).tables.length, 2);
    assert.equal(layoutFor(4).slots.length, 4);
    assert.equal(layoutFor(6).slots.length, 6);
    const [a, b] = layoutFor(6).tables;
    assert.equal(a!.x + a!.w, b!.x, 'as duas mesas se encostam');
  });

  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} jogadores: sem cadeira repetida, tudo dentro da tela, você embaixo`, () => {
      for (let me = 0; me < n; me++) {
        const seats = seatPositions(ids(n), `p${me}`);
        const you = seats.find((s) => s.isYou)!;
        assert.equal(you.playerId, `p${me}`);
        assert.equal(you.side, 'bottom');
        assert.equal(new Set(seats.map((s) => `${s.chair.x},${s.chair.y}`)).size, n, 'cadeira repetida');
        for (const s of seats) {
          for (const pt of [s.chair, s.hand, s.label]) {
            assert.ok(pt.x >= 0 && pt.x <= TABLE_W && pt.y >= 0 && pt.y <= TABLE_H, `fora da tela: ${pt.x},${pt.y}`);
          }
        }
      }
    });
  }

  it('2 jogadores ficam frente a frente; 3 ficam embaixo e nas duas pontas', () => {
    const two = seatPositions(['a', 'b'], 'a');
    assert.equal(two[0]!.side, 'bottom');
    assert.equal(two[1]!.side, 'top');
    const three = seatPositions(ids(3), 'p0');
    assert.deepEqual(three.map((s) => s.side), ['bottom', 'left', 'right']);
  });

  it('a ordem de jogo segue o sentido horário: baixo → esquerda → cima → direita', () => {
    assert.deepEqual(seatPositions(ids(4), 'p0').map((s) => s.side), ['bottom', 'left', 'top', 'right']);
    // vendo de outro jogador, a rotação acompanha
    const fromP2 = seatPositions(ids(4), 'p2');
    assert.equal(fromP2[2]!.side, 'bottom');
    assert.equal(fromP2[3]!.side, 'left');
    assert.equal(fromP2[0]!.side, 'top');
  });

  it('com 6 jogadores você fica embaixo à esquerda e o horário vai: esquerda, 2 em cima, direita, embaixo à direita', () => {
    const s = seatPositions(ids(6), 'p0');
    assert.deepEqual(s.map((x) => x.side), ['bottom', 'left', 'top', 'top', 'right', 'bottom']);
    assert.ok(s[0]!.chair.x < 400 && s[5]!.chair.x > 400, 'você à esquerda, o último à direita');
    assert.ok(s[2]!.chair.x < s[3]!.chair.x);
  });

  it('com 5 jogadores a cadeira embaixo à direita fica vazia', () => {
    const s = seatPositions(ids(5), 'p0');
    assert.ok(!s.some((x) => x.side === 'bottom' && x.chair.x > 400));
  });

  it('cartas e nomes de jogadores diferentes nunca ocupam o mesmo ponto', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const seats = seatPositions(ids(n), 'p0');
      for (let a = 0; a < n; a++) {
        for (let b = a + 1; b < n; b++) {
          assert.ok(Math.hypot(seats[a]!.hand.x - seats[b]!.hand.x, seats[a]!.hand.y - seats[b]!.hand.y) > 90);
          assert.ok(Math.hypot(seats[a]!.label.x - seats[b]!.label.x, seats[a]!.label.y - seats[b]!.label.y) > 60);
        }
      }
    }
  });

  it('monte e descarte ficam no meio da mesa, sem cobrir as cartas dos jogadores', () => {
    for (const n of [2, 4, 5, 6]) {
      const l = layoutFor(n);
      for (const s of seatPositions(ids(n), 'p0').filter((x) => !x.isYou)) {
        assert.ok(Math.hypot(s.hand.x - l.deck.x, s.hand.y - l.deck.y) > 60);
        assert.ok(Math.hypot(s.hand.x - l.discard.x, s.hand.y - l.discard.y) > 60);
      }
    }
  });

  it('seatOf cai no ponto reserva quando o jogador não existe', () => {
    assert.deepEqual(seatOf([], 'x', { x: 1, y: 2 }), { x: 1, y: 2 });
  });

  it('miniaturas e leque', () => {
    assert.equal(miniCardCount(0), 0);
    assert.equal(miniCardCount(3), 3);
    assert.equal(miniCardCount(40), 7);
    assert.equal(fanOffset(0, 3, 10), -10);
    assert.equal(fanOffset(1, 3, 10), 0);
    assert.equal(fanOffset(2, 3, 10), 10);
  });
});

describe('arte da mesa', () => {
  it('desenha o fundo da mesa sem usar o nome da marca real', () => {
    for (const n of [2, 4, 6]) {
      const p = new RecordingPainter();
      drawTableBackdrop(p, n);
      const texts = p.calls.filter((c) => c.op === 'text').map((c) => String(c.args[0]).toUpperCase());
      assert.ok(!texts.includes('SKOL'), 'não usa o nome da marca real');
      assert.ok(p.calls.length > 100);
    }
  });

  it('o logotipo fica exatamente no centro de cada mesa', () => {
    for (const n of [2, 4, 6]) {
      const L = layoutFor(n);
      assert.equal(L.logos.length, L.tables.length);
      L.tables.forEach((t, i) => {
        assert.equal(L.logos[i]!.x, t.x + t.w / 2);
        assert.equal(L.logos[i]!.y, t.y + t.h / 2);
      });
    }
  });

  it('uma garrafa por mesa e um copo só para cada jogador sentado', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const L = layoutFor(n);
      assert.equal(L.bottles.length, L.tables.length);
      assert.equal(usedSlots(n).length, n);
      L.bottles.forEach((b, i) => {
        const t = L.tables[i]!;
        assert.ok(b.x > t.x && b.x < t.x + t.w && b.y > t.y && b.y < t.y + t.h, 'garrafa em cima da mesa');
      });
      for (const s of usedSlots(n)) {
        assert.ok(L.tables.some((t) => s.mug.x > t.x && s.mug.x < t.x + t.w && s.mug.y > t.y && s.mug.y < t.y + t.h), 'copo em cima da mesa');
      }
      const p = new RecordingPainter();
      drawTableBackdrop(p, n);
      // a espuma (círculo creme) aparece uma vez por copo e uma por logotipo (a bolha)
      const foam = p.calls.filter((c) => c.op === 'circle' && c.args[3] === 0xfff6dc).length;
      assert.equal(foam, n + L.logos.length, 'um copo por jogador sentado');
    }
  });
});
