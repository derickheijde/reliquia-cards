import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { RoomManager } from './rooms.ts';
import type { RoomRecord, PlayerRecord } from './rooms.ts';

function makeClock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

let socketSeq = 0;
const sid = () => `sock-${++socketSeq}`;

function unwrap<T>(r: { ok: true; value: T } | { ok: false; code: string; message: string }): T {
  assert.ok(r.ok, r.ok ? '' : `${r.code}: ${r.message}`);
  return r.value;
}

function setup(n: number, rm = new RoomManager()) {
  const first = unwrap(rm.createRoom('Host', sid()));
  const players: PlayerRecord[] = [first.player];
  for (let i = 1; i < n; i++) {
    players.push(unwrap(rm.joinRoom(first.room.code, `Jogador${i}`, sid())).player);
  }
  return { rm, room: first.room as RoomRecord, players };
}

describe('criação e entrada', () => {
  it('cria sala com código válido e o criador como anfitrião', () => {
    const rm = new RoomManager();
    const { room, player } = unwrap(rm.createRoom('  Zé   do  Boteco ', sid()));
    assert.match(room.code, /^[A-HJ-NP-Z2-9]{5}$/);
    assert.equal(room.status, 'lobby');
    assert.equal(room.hostId, player.id);
    assert.equal(player.nickname, 'Zé do Boteco');
  });

  it('aceita código em minúsculas, com espaços e hífen', () => {
    const { rm, room } = setup(1);
    const messy = ` ${room.code.slice(0, 2).toLowerCase()}-${room.code.slice(2).toLowerCase()} `;
    unwrap(rm.joinRoom(messy, 'Ana', sid()));
    assert.equal(room.players.length, 2);
  });

  it('rejeita apelidos inválidos', () => {
    const rm = new RoomManager();
    for (const bad of ['', '   ', 'a'.repeat(17), 'oi\u0000', 'zero​width', 123, null]) {
      const r = rm.createRoom(bad, sid());
      assert.ok(!r.ok && r.code === 'INVALID_NICKNAME', `deveria rejeitar ${JSON.stringify(bad)}`);
    }
    assert.equal(rm.size, 0);
  });

  it('rejeita apelido repetido (sem diferenciar maiúsculas)', () => {
    const { rm, room } = setup(1);
    const r = rm.joinRoom(room.code, 'hOsT', sid());
    assert.ok(!r.ok && r.code === 'NICKNAME_TAKEN');
  });

  it('sala inexistente ou código malformado', () => {
    const rm = new RoomManager();
    for (const code of ['ZZZZZ', 'abc', '', null, 42]) {
      const r = rm.joinRoom(code, 'Ana', sid());
      assert.ok(!r.ok && r.code === 'ROOM_NOT_FOUND');
    }
  });

  it('limita a sala a 6 jogadores', () => {
    const { rm, room } = setup(6);
    const r = rm.joinRoom(room.code, 'Setimo', sid());
    assert.ok(!r.ok && r.code === 'ROOM_FULL');
    assert.equal(room.players.length, 6);
  });

  it('respeita o limite de salas do servidor', () => {
    const rm = new RoomManager({ maxRooms: 2 });
    unwrap(rm.createRoom('A', sid()));
    unwrap(rm.createRoom('B', sid()));
    const r = rm.createRoom('C', sid());
    assert.ok(!r.ok && r.code === 'SERVER_BUSY');
  });

  it('avatares são distintos dentro da sala', () => {
    const { room } = setup(6);
    assert.equal(new Set(room.players.map((p) => p.avatar)).size, 6);
  });
});

describe('início da partida', () => {
  it('não inicia com menos de 2 jogadores', () => {
    const { rm, players } = setup(1);
    const r = rm.start(players[0]!.token);
    assert.ok(!r.ok && r.code === 'NOT_ENOUGH_PLAYERS');
  });

  it('só o anfitrião inicia', () => {
    const { rm, players } = setup(3);
    const r = rm.start(players[1]!.token);
    assert.ok(!r.ok && r.code === 'NOT_HOST');
  });

  it('não inicia com jogador desconectado', () => {
    const { rm, players } = setup(3);
    rm.disconnect(players[2]!.socketId!);
    const r = rm.start(players[0]!.token);
    assert.ok(!r.ok && r.code === 'PLAYER_DISCONNECTED');
  });

  it('inicia com 2 a 6 jogadores e não permite iniciar duas vezes', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const { rm, room, players } = setup(n);
      unwrap(rm.start(players[0]!.token));
      assert.equal(room.status, 'playing');
      const again = rm.start(players[0]!.token);
      assert.ok(!again.ok && again.code === 'WRONG_STATE');
    }
  });

  it('não aceita novos jogadores depois de iniciada', () => {
    const { rm, room, players } = setup(2);
    unwrap(rm.start(players[0]!.token));
    const r = rm.joinRoom(room.code, 'Tardio', sid());
    assert.ok(!r.ok && r.code === 'GAME_IN_PROGRESS');
  });

  it('quantidade de baralhos: 1 para 2–4, 2 para 5–6', () => {
    for (const [n, decks] of [[2, 1], [3, 1], [4, 1], [5, 2], [6, 2]] as const) {
      const { rm, room } = setup(n);
      assert.equal(rm.view(room).deckCount, decks, `${n} jogadores`);
    }
  });
});

describe('remover jogador desconectado (item 15)', () => {
  const started = (n = 3) => {
    const clock = makeClock();
    const rm = new RoomManager({ now: clock.now, removeAfterMs: 60_000 });
    const made = setup(n, rm);
    unwrap(rm.start(made.players[0]!.token));
    return { clock, ...made };
  };

  it('só depois de 60 s desconectado, e só o anfitrião', () => {
    const { clock, rm, room, players } = started();
    const target = players[2]!;
    rm.disconnect(target.socketId!);

    let r = rm.removeDisconnected(players[0]!.token, target.id);
    assert.ok(!r.ok && r.code === 'NOT_REMOVABLE', 'cedo demais');
    clock.advance(59_000);
    r = rm.removeDisconnected(players[0]!.token, target.id);
    assert.ok(!r.ok && r.code === 'NOT_REMOVABLE');

    clock.advance(1_000);
    r = rm.removeDisconnected(players[1]!.token, target.id);
    assert.ok(!r.ok && r.code === 'NOT_HOST');

    const ok = unwrap(rm.removeDisconnected(players[0]!.token, target.id));
    assert.equal(ok.removedId, target.id);
    assert.equal(rm.view(room).players.length, 2);
    assert.equal(room.status, 'playing');
  });

  it('o removido perde a vaga: o token deixa de valer', () => {
    const { clock, rm, players } = started();
    rm.disconnect(players[2]!.socketId!);
    clock.advance(60_000);
    unwrap(rm.removeDisconnected(players[0]!.token, players[2]!.id));
    const r = rm.resume(players[2]!.token, sid());
    assert.ok(!r.ok && r.code === 'SESSION_INVALID');
  });

  it('não remove quem está conectado, a si mesmo, desconhecidos nem fora da partida', () => {
    const { clock, rm, room, players } = started();
    for (const target of [players[1]!.id, players[0]!.id, 'fantasma', 42]) {
      const r = rm.removeDisconnected(players[0]!.token, target);
      assert.ok(!r.ok && r.code === 'NOT_REMOVABLE', String(target));
    }
    rm.markFinished(room);
    rm.disconnect(players[2]!.socketId!);
    clock.advance(60_000);
    const r = rm.removeDisconnected(players[0]!.token, players[2]!.id);
    assert.ok(!r.ok && r.code === 'WRONG_STATE');
  });

  it('com 2 jogadores, remover o outro encerra a partida', () => {
    const { clock, rm, room, players } = started(2);
    rm.disconnect(players[1]!.socketId!);
    clock.advance(60_000);
    unwrap(rm.removeDisconnected(players[0]!.token, players[1]!.id));
    assert.equal(room.status, 'finished');
  });

  it('a visão pública informa há quanto tempo o jogador está offline', () => {
    const { clock, rm, room, players } = started();
    assert.equal(rm.view(room).players.every((p) => p.offlineMs === null), true);
    rm.disconnect(players[1]!.socketId!);
    clock.advance(12_000);
    const v = rm.view(room).players.find((p) => p.id === players[1]!.id)!;
    assert.equal(v.offlineMs, 12_000);
  });
});

describe('jogar novamente (volta ao lobby)', () => {
  it('só o anfitrião volta ao lobby, e só depois do fim da partida', () => {
    const { rm, room, players } = setup(3);
    let r = rm.returnToLobby(players[0]!.token);
    assert.ok(!r.ok && r.code === 'WRONG_STATE', 'ainda no lobby');

    unwrap(rm.start(players[0]!.token));
    r = rm.returnToLobby(players[0]!.token);
    assert.ok(!r.ok && r.code === 'WRONG_STATE', 'partida em andamento');

    rm.markFinished(room);
    r = rm.returnToLobby(players[1]!.token);
    assert.ok(!r.ok && r.code === 'NOT_HOST');

    unwrap(rm.returnToLobby(players[0]!.token));
    assert.equal(room.status, 'lobby');
    assert.equal(rm.view(room).players.length, 3);
  });

  it('quem abandonou a partida não volta; os outros mantêm as vagas e podem iniciar de novo', () => {
    const { rm, room, players } = setup(3);
    unwrap(rm.start(players[0]!.token));
    unwrap(rm.leave(players[2]!.token));
    rm.markFinished(room);
    unwrap(rm.returnToLobby(players[0]!.token));

    assert.equal(room.players.length, 2);
    assert.ok(!room.players.some((p) => p.id === players[2]!.id));
    unwrap(rm.start(players[0]!.token));
    assert.equal(room.status, 'playing');
  });

  it('o token de quem ficou continua valendo', () => {
    const { rm, room, players } = setup(2);
    unwrap(rm.start(players[0]!.token));
    rm.markFinished(room);
    unwrap(rm.returnToLobby(players[0]!.token));
    rm.disconnect(players[1]!.socketId!);
    assert.equal(unwrap(rm.resume(players[1]!.token, sid())).player.id, players[1]!.id);
  });
});

describe('anfitrião', () => {
  it('passa ao jogador mais antigo quando o anfitrião sai do lobby', () => {
    const clock = makeClock();
    const rm = new RoomManager({ now: clock.now });
    const a = unwrap(rm.createRoom('A', sid()));
    clock.advance(10);
    const b = unwrap(rm.joinRoom(a.room.code, 'B', sid()));
    clock.advance(10);
    const c = unwrap(rm.joinRoom(a.room.code, 'C', sid()));

    unwrap(rm.leave(a.player.token));
    assert.equal(a.room.hostId, b.player.id);
    unwrap(rm.leave(b.player.token));
    assert.equal(a.room.hostId, c.player.id);
  });

  it('sala é removida quando o último jogador sai', () => {
    const { rm, room, players } = setup(1);
    const r = unwrap(rm.leave(players[0]!.token));
    assert.equal(r.room, null);
    assert.equal(rm.get(room.code), undefined);
    assert.equal(rm.getByToken(players[0]!.token), undefined);
  });
});

describe('sessão e reconexão', () => {
  it('reconexão preserva identidade, posição e anfitrião', () => {
    const { rm, room, players } = setup(3);
    const host = players[0]!;
    const before = room.players.map((p) => p.id);

    rm.disconnect(host.socketId!);
    assert.equal(host.connected, false);

    const res = unwrap(rm.resume(host.token, sid()));
    assert.equal(res.player.id, host.id);
    assert.equal(res.replacedSocketId, null);
    assert.equal(host.connected, true);
    assert.equal(room.hostId, host.id);
    assert.deepEqual(room.players.map((p) => p.id), before);
  });

  it('token inexistente ou malformado não assume ninguém', () => {
    const { rm } = setup(2);
    for (const bad of ['', 'x'.repeat(200), 'a'.repeat(48), null, undefined, 7, {}]) {
      const r = rm.resume(bad, sid());
      assert.ok(!r.ok && r.code === 'SESSION_INVALID');
    }
  });

  it('o id público do jogador NÃO funciona como token', () => {
    const { rm, players } = setup(2);
    const r = rm.resume(players[0]!.id, sid());
    assert.ok(!r.ok && r.code === 'SESSION_INVALID');
  });

  it('nova aba substitui a anterior e o disconnect antigo é ignorado', () => {
    const { rm, players } = setup(2);
    const p = players[1]!;
    const oldSocket = p.socketId!;
    const newSocket = sid();

    const res = unwrap(rm.resume(p.token, newSocket));
    assert.equal(res.replacedSocketId, oldSocket);

    assert.equal(rm.disconnect(oldSocket), null);
    assert.equal(p.connected, true);
    assert.equal(p.socketId, newSocket);
  });

  it('desconexão durante a partida mantém a vaga indefinidamente', () => {
    const clock = makeClock();
    const rm = new RoomManager({ now: clock.now, lobbyGraceMs: 30_000, idleRoomMs: 10 * 60_000 });
    const { room, players } = setup(3, rm);
    unwrap(rm.start(players[0]!.token));

    rm.disconnect(players[2]!.socketId!);
    clock.advance(5 * 60_000);
    assert.deepEqual(rm.sweep(), []);
    assert.equal(room.players.length, 3);

    unwrap(rm.resume(players[2]!.token, sid()));
    assert.equal(players[2]!.connected, true);
  });

  it('abandono voluntário na partida invalida o token', () => {
    const { rm, room, players } = setup(3);
    unwrap(rm.start(players[0]!.token));
    unwrap(rm.leave(players[2]!.token));

    const r = rm.resume(players[2]!.token, sid());
    assert.ok(!r.ok && r.code === 'SESSION_INVALID');
    assert.equal(room.status, 'playing');
    assert.equal(rm.view(room).players.length, 2);
  });

  it('partida termina quando sobra menos de 2 jogadores ativos', () => {
    const { rm, room, players } = setup(2);
    unwrap(rm.start(players[0]!.token));
    unwrap(rm.leave(players[1]!.token));
    assert.equal(room.status, 'finished');
  });
});

describe('manutenção (sweep)', () => {
  it('lobby: libera a vaga após a tolerância e transfere o posto', () => {
    const clock = makeClock();
    const rm = new RoomManager({ now: clock.now, lobbyGraceMs: 30_000 });
    const { room, players } = setup(3, rm);
    const [host, second] = players as [PlayerRecord, PlayerRecord, PlayerRecord];

    rm.disconnect(host.socketId!);
    clock.advance(29_000);
    assert.deepEqual(rm.sweep(), []);

    clock.advance(1_000);
    assert.deepEqual(rm.sweep(), [room.code]);
    assert.equal(room.players.length, 2);
    assert.equal(room.hostId, second.id);
    assert.equal(rm.resume(host.token, sid()).ok, false);
  });

  it('lobby: reconectar dentro da tolerância mantém a vaga', () => {
    const clock = makeClock();
    const rm = new RoomManager({ now: clock.now, lobbyGraceMs: 30_000 });
    const { room, players } = setup(2, rm);

    rm.disconnect(players[1]!.socketId!);
    clock.advance(20_000);
    unwrap(rm.resume(players[1]!.token, sid()));
    clock.advance(60_000);
    assert.deepEqual(rm.sweep(), []);
    assert.equal(room.players.length, 2);
  });

  it('descarta salas sem ninguém conectado por muito tempo', () => {
    const clock = makeClock();
    const rm = new RoomManager({ now: clock.now, idleRoomMs: 10 * 60_000 });
    const { room, players } = setup(2, rm);
    unwrap(rm.start(players[0]!.token));
    for (const p of players) rm.disconnect(p.socketId!);

    clock.advance(10 * 60_000 - 1);
    rm.sweep();
    assert.ok(rm.get(room.code));

    clock.advance(2);
    rm.sweep();
    assert.equal(rm.get(room.code), undefined);
    assert.equal(rm.getByToken(players[0]!.token), undefined);
  });
});

describe('visão pública', () => {
  it('nunca expõe tokens nem ids de socket', () => {
    const { rm, room, players } = setup(4);
    const json = JSON.stringify(rm.view(room));
    for (const p of players) {
      assert.ok(!json.includes(p.token), 'token vazou');
      assert.ok(!json.includes(p.socketId!), 'socketId vazou');
    }
    assert.ok(!/token/i.test(json));
  });

  it('reflete conexão e anfitrião', () => {
    const { rm, room, players } = setup(2);
    rm.disconnect(players[1]!.socketId!);
    const v = rm.view(room);
    assert.equal(v.players.find((p) => p.id === players[1]!.id)!.connected, false);
    assert.equal(v.players.filter((p) => p.isHost).length, 1);
    assert.equal(v.hostId, players[0]!.id);
  });
});

describe('jogo da sala', () => {
  it('a sala nasce com o jogo escolhido (UNO por padrão) e a visão informa qual é', () => {
    const rm = new RoomManager();
    const uno = unwrap(rm.createRoom('A', 's-uno'));
    assert.equal(rm.view(uno.room).gameId, 'uno');
    const pres = unwrap(rm.createRoom('B', 's-pres', 'presidente'));
    assert.equal(rm.view(pres.room).gameId, 'presidente');
    assert.equal(rm.view(pres.room).deckCount, 1);
  });
});

describe('personagem e provocações', () => {
  const look = { body: 'm', skin: 1, hairStyle: 2, hairColor: 3, outfitStyle: 4, outfitColor: 5 } as const;

  it('guarda a aparência enviada ao criar/entrar; sem aparência, sorteia uma válida', () => {
    const rm = new RoomManager();
    const a = unwrap(rm.createRoom('Ana', sid(), 'uno', look));
    assert.deepEqual(a.player.look, look);
    const b = unwrap(rm.joinRoom(a.room.code, 'Bia', sid()));
    assert.ok(b.player.look.skin >= 0);
    const c = unwrap(rm.joinRoom(a.room.code, 'Cai', sid(), { body: 'z' }));
    assert.ok(c.player.look.body === 'f' || c.player.look.body === 'm', 'inválida vira sorteio');
    assert.deepEqual(rm.view(a.room).players[0]!.look, look);
  });

  it('muda a aparência só no lobby e só se for válida', () => {
    const { rm, room, players } = setup(2);
    unwrap(rm.setLook(players[0]!.token, look));
    assert.deepEqual(players[0]!.look, look);
    assert.equal(rm.setLook(players[0]!.token, { ...look, skin: 99 }).ok, false);
    assert.equal(rm.setLook('nope', look).ok, false);
    unwrap(rm.start(players[0]!.token));
    assert.equal(room.status, 'playing');
    assert.equal(rm.setLook(players[0]!.token, look).ok, false);
  });

  it('provocação: valida emoji e alvo, e aplica o tempo mínimo entre elas', () => {
    const clock = makeClock();
    const { rm, players } = setup(3, new RoomManager({ now: clock.now }));
    const [a, b] = players;
    const ok = unwrap(rm.emote(a!.token, '😏', b!.id));
    assert.deepEqual([ok.emote.fromId, ok.emote.toId, ok.emote.emoji, ok.emote.n], [a!.id, b!.id, '😏', 1]);
    assert.equal(rm.emote(a!.token, '🤣', null).ok, false, 'rápido demais');
    clock.advance(2000);
    assert.equal(unwrap(rm.emote(a!.token, '🤣', null)).emote.toId, null);
    clock.advance(2000);
    assert.equal(rm.emote(a!.token, '💩', null).ok, false, 'emoji fora da lista');
    assert.equal(rm.emote(a!.token, '😏', 'fantasma').ok, false, 'alvo inexistente');
    assert.equal(rm.emote(a!.token, '😏', a!.id).ok, false, 'não provoca a si mesmo');
    assert.equal(rm.emote('x', '😏', null).ok, false);
    // o limite é por jogador
    assert.equal(rm.emote(b!.token, '🔥', a!.id).ok, true);
  });
});
