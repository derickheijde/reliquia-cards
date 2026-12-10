/**
 * Teste de integração REAL: sobe o servidor como processo separado e joga com
 * clientes Socket.IO de verdade (2 a 6 jogadores), incluindo reconexão.
 * Precisa de `npm install` (socket.io e socket.io-client).
 */
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import type { Ack, Color, GameView, JoinedPayload, PresView, RoomView } from '@boteco/shared';

const COLORS: Color[] = ['red', 'blue', 'green', 'yellow'];
let server: ChildProcess;
let url = '';

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, () => {
      const port = (s.address() as { port: number }).port;
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

before(async () => {
  const port = await freePort();
  url = `http://localhost:${port}`;
  server = spawn(process.execPath, ['src/index.ts'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, PORT: String(port), RATE_LIMIT_MAX: '100000' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${url}/healthz`)).ok) return;
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('servidor não subiu');
});

after(() => {
  server?.kill();
});

class Client {
  socket: Socket;
  view: GameView | null = null;
  pres: PresView | null = null;
  room: RoomView | null = null;
  session: JoinedPayload['session'] | null = null;
  rawMessages: string[] = [];
  private n = 0;

  constructor() {
    this.socket = io(url, { transports: ['websocket'], forceNew: true });
    this.socket.on('game:state', (v: GameView) => {
      this.view = v;
      this.rawMessages.push(JSON.stringify(v));
    });
    this.socket.on('pres:state', (v: PresView) => {
      this.pres = v;
      this.rawMessages.push(JSON.stringify(v));
    });
    this.socket.on('room:update', (r: RoomView) => {
      this.room = r;
      this.rawMessages.push(JSON.stringify(r));
    });
  }

  async ready(): Promise<void> {
    if (this.socket.connected) return;
    await new Promise<void>((resolve) => this.socket.once('connect', () => resolve()));
  }

  call<T extends object = object>(event: string, payload?: object): Promise<Ack<T>> {
    return new Promise((resolve) => {
      const ack = (r: Ack<T>) => resolve(r);
      if (payload === undefined) this.socket.emit(event, ack);
      else this.socket.emit(event, payload, ack);
    });
  }

  actionId = () => `t${Math.random().toString(36).slice(2)}${++this.n}`;
  close(): void {
    this.socket.close();
  }
}

async function setup(n: number, gameId?: 'uno' | 'presidente'): Promise<Client[]> {
  const cs = Array.from({ length: n }, () => new Client());
  await Promise.all(cs.map((c) => c.ready()));
  const created: Ack<JoinedPayload> = await cs[0]!.call<JoinedPayload>('room:create', { nickname: 'P0', gameId });
  assert.ok(created.ok);
  cs[0]!.session = created.session;
  for (let i = 1; i < n; i++) {
    const r: Ack<JoinedPayload> = await cs[i]!.call<JoinedPayload>('room:join', { code: created.session.roomCode, nickname: `P${i}` });
    assert.ok(r.ok, JSON.stringify(r));
    cs[i]!.session = r.session;
  }
  return cs;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Joga até o fim com bots que só usam jogadas que o servidor informa como possíveis. */
async function playToEnd(cs: Client[], onTick?: (turnCount: number) => Promise<void>): Promise<GameView> {
  for (let step = 0; step < 6000; step++) {
    const views = cs.map((c) => c.view).filter((v): v is GameView => v !== null);
    const any = views[0];
    if (!any) {
      await sleep(20);
      continue;
    }
    if (any.phase === 'finished') return any;
    await onTick?.(step);

    // Janelas de UNO: o dono aperta (às vezes) e, se a mesa está congelada, sempre.
    for (const c of cs) {
      const v = c.view;
      if (v && v.unoWindows.some((w) => w.playerId === v.you) && (v.frozen || Math.random() < 0.6)) {
        await c.call('game:uno', { actionId: c.actionId() });
      }
    }
    const current = cs.find((c) => c.view && c.view.currentPlayerId === c.view.you);
    const v = current?.view;
    if (!current || !v || v.frozen) {
      await sleep(15);
      continue;
    }
    let res: Ack;
    if (v.playableCardIds.length > 0 && !(v.canDraw && Math.random() < 0.1)) {
      const id = v.playableCardIds[Math.floor(Math.random() * v.playableCardIds.length)]!;
      const card = v.hand.find((x) => x.id === id)!;
      res = await current.call('game:play', {
        actionId: current.actionId(),
        cardIds: [id],
        ...(card.color === null ? { chosenColors: [COLORS[Math.floor(Math.random() * 4)]] } : {}),
      });
    } else if (v.canDraw) {
      res = await current.call('game:draw', { actionId: current.actionId() });
    } else {
      res = await current.call('game:pass', { actionId: current.actionId() });
    }
    assert.ok(res.ok, `ação recusada: ${JSON.stringify(res)}`);
    await sleep(5);
  }
  throw new Error('a partida não terminou no limite de passos');
}

describe('partidas reais por Socket.IO', { timeout: 300_000 }, () => {
  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} jogadores: partida completa, sem vazar cartas dos outros`, async () => {
      const cs = await setup(n);
      try {
        assert.ok((await cs[0]!.call('room:start')).ok);
        await sleep(100);
        const end = await playToEnd(cs);
        assert.equal(end.phase, 'finished');
        assert.ok(end.winnerId);

        // Nenhuma mensagem pode conter o token de outro jogador, nem o conteúdo do monte.
        for (const c of cs) {
          for (const other of cs) {
            if (other === c || !other.session) continue;
            assert.ok(!c.rawMessages.some((m) => m.includes(other.session!.token)), 'vazou token');
          }
          for (const m of c.rawMessages) {
            const v = JSON.parse(m) as Partial<GameView>;
            if (v.hand) {
              assert.ok(!('drawPile' in v) && !('hands' in v), 'vazou monte ou mãos');
              assert.ok(v.players?.every((p) => !('hand' in p) && !('cards' in p)), 'vazou mão de outro jogador');
            }
          }
        }
        // Conservação: mãos + monte + descarte = total do baralho
        const decks = n <= 4 ? 1 : 2;
        const v = cs[0]!.view!;
        const total = v.players.reduce((s, p) => s + p.handCount, 0) + v.drawPileCount + v.discardCount;
        assert.equal(total, 108 * decks);
      } finally {
        cs.forEach((c) => c.close());
      }
    });
  }

  it('reconexão no meio da partida: mesma mão, mesma sala, jogo continua', async () => {
    const cs = await setup(3);
    try {
      assert.ok((await cs[0]!.call('room:start')).ok);
      await sleep(100);
      // Joga um pouco
      let steps = 0;
      await playToEnd(cs, async () => {
        steps++;
        if (steps > 12) throw new Error('STOP');
      }).catch((e: Error) => {
        if (e.message !== 'STOP') throw e;
      });
      const victim = cs[1]!;
      const before = victim.view!;
      const token = victim.session!.token;
      victim.close();
      await sleep(300);

      const back = new Client();
      await back.ready();
      const r: Ack<JoinedPayload> = await back.call<JoinedPayload>('room:resume', { token });
      assert.ok(r.ok, JSON.stringify(r));
      await sleep(300);
      assert.ok(back.view, 'recebeu o estado do jogo ao reconectar');
      assert.equal(back.view!.you, before.you);
      assert.equal(back.view!.hand.length, before.hand.length, 'mesma mão (ninguém jogou por ele)');
      cs[1] = back;
      back.session = r.session;
      const end = await playToEnd(cs);
      assert.equal(end.phase, 'finished');
    } finally {
      cs.forEach((c) => c.close());
    }
  });

  it('token inválido não reconecta; jogar fora da vez é recusado', async () => {
    const cs = await setup(2);
    try {
      const bad = new Client();
      await bad.ready();
      const r = await bad.call('room:resume', { token: 'x'.repeat(40) });
      assert.equal(r.ok, false);
      bad.close();
      assert.ok((await cs[0]!.call('room:start')).ok);
      await sleep(100);
      const notMe = cs.find((c) => c.view && c.view.currentPlayerId !== c.view.you)!;
      const res = await notMe.call('game:draw', { actionId: notMe.actionId() });
      assert.equal(res.ok, false);
    } finally {
      cs.forEach((c) => c.close());
    }
  });
});

describe('Presidente — Regras do Bar (Socket.IO real)', () => {
  const RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'];

  async function playPresToEnd(cs: Client[]): Promise<PresView> {
    /** Última visão em que cada bot agiu: evita agir duas vezes sobre a mesma (atrasada) visão. */
    const lastActed = new Map<Client, number>();
    for (let step = 0; step < 30000; step++) {
      const v0 = cs[0]!.pres;
      if (!v0) {
        await sleep(20);
        continue;
      }
      if (v0.phase === 'gameOver') return v0;
      if (v0.phase === 'handOver') {
        await cs[0]!.call('pres:next', { actionId: cs[0]!.actionId() });
        await sleep(5);
        continue;
      }
      if (v0.phase === 'exchange') {
        for (const c of cs) {
          const v = c.pres;
          if (v?.exchange?.youGive) {
            await c.call('pres:give', { actionId: c.actionId(), cardIds: (v.exchange.youGive.strongest ? [...v.hand.filter((x) => x.rank)].sort((a, b) => RANKS.indexOf(b.rank!) - RANKS.indexOf(a.rank!)).slice(0, v.exchange.youGive.count) : v.hand.slice(0, v.exchange.youGive.count)).map((x) => x.id) });
          }
        }
        await sleep(5);
        continue;
      }
      const cur = cs.find((c) => c.pres && c.pres.turnId === c.pres.you && c.pres.seq !== lastActed.get(c));
      const v = cur?.pres;
      if (cur && v) lastActed.set(cur, v.seq);
      if (!cur || !v) {
        await sleep(10);
        continue;
      }
      const top = v.table[v.table.length - 1];
      const want = top ? top.count : 1;
      let done = false;
      const ranks = [...new Set(v.hand.filter((x) => x.rank).map((x) => x.rank!))].sort((a, b) => RANKS.indexOf(a) - RANKS.indexOf(b));
      for (const rank of ranks) {
        if (top && RANKS.indexOf(rank) <= RANKS.indexOf(top.rank)) continue;
        const pick = [...v.hand.filter((x) => x.rank === rank), ...v.hand.filter((x) => !x.rank)].slice(0, want);
        if (pick.length < want) continue;
        const r = await cur.call('pres:play', { actionId: cur.actionId(), cardIds: pick.map((x) => x.id) });
        if (r.ok) {
          done = true;
          break;
        }
      }
      if (!done) {
        const seqBefore = v.seq;
        const res = await cur.call('pres:pass', { actionId: cur.actionId() });
        if (!res.ok) {
          // A recusa pode vir de uma visão atrasada (o servidor já andou); só é erro se nada mudou.
          await sleep(30);
          const now = cur.pres;
          const moved = !now || now.seq !== seqBefore || now.turnId !== now.you;
          assert.ok(moved, `passar foi recusado sem a mesa ter mudado: ${JSON.stringify(res)}`);
        }
      }
      await sleep(2);
    }
    throw new Error('o Presidente não terminou');
  }

  for (const n of [2, 4, 6]) {
    it(`${n} jogadores: partida inteira, sem vazar cartas`, async () => {
      const cs = await setup(n, 'presidente');
      try {
        assert.equal(cs[0]!.room?.gameId, 'presidente');
        assert.ok((await cs[0]!.call('room:start')).ok);
        await sleep(150);
        for (const c of cs) assert.equal(c.pres?.hand.length, 11);
        // No começo, nada do que um jogador recebeu contém cartas da mão de outro.
        cs.forEach((a, i) => {
          const text = a.rawMessages.join('\n');
          cs.forEach((b, j) => {
            if (i !== j) for (const card of b.pres!.hand) assert.equal(text.includes(card.id), false, 'carta de outro vazou');
          });
        });
        const end = await playPresToEnd(cs);
        assert.equal(end.phase, 'gameOver');
        assert.ok(end.winnerId);
      } finally {
        cs.forEach((c) => c.close());
      }
    });
  }
});
