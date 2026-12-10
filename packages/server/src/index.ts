import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { Server } from 'socket.io';
import { isGameId } from '@boteco/shared';
import type { Socket } from 'socket.io';
import type {
  Ack,
  ClientToServerEvents,
  ErrorCode,
  Color,
  GameAction,
  GameId,
  JoinedPayload,
  MediaState,
  PresAction,
  ServerToClientEvents,
} from '@boteco/shared';
import {
  applyAction,
  applyPresAction,
  closeUnoWindow,
  createGame,
  createPresidente,
  getPlayerView,
  getPresView,
  removePlayer,
  removePresPlayer,
} from '@boteco/engine';
import type { GameState, PresState } from '@boteco/engine';
import { RoomManager } from './rooms.ts';
import type { PlayerRecord, Result, RoomRecord } from './rooms.ts';
import { MediaManager, youtubeTitle } from './media.ts';
import { UnoClock } from './unoClock.ts';

type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const PORT = Number(process.env.PORT ?? 3001);
const CLIENT_DIST = resolve(process.env.CLIENT_DIST ?? join(import.meta.dirname, '../../client/dist'));
const CORS_ORIGIN = process.env.CORS_ORIGIN; // vazio = mesma origem (recomendado)

const rooms = new RoomManager({
  removeAfterMs: Number(process.env.DISCONNECT_REMOVE_MS) || undefined,
});
/** Uma partida (estado autoritativo) por sala em andamento. Só existe no servidor. */
const games = new Map<string, GameState>();
/** Partidas do Presidente (uma por sala cujo jogo é o Presidente). */
const presGames = new Map<string, PresState>();
/** Fila do BarTube de cada sala (só na memória). */
const media = new MediaManager({ fetchTitle: youtubeTitle });
/** Vencedor da última partida de cada sala: ele começa a próxima ("jogar de novo"). */
const lastWinners = new Map<string, string>();
/** Relógio das janelas de UNO (3 s): só o servidor mede o tempo. */
const unoClock = new UnoClock();

// ------------------------------------------------------------------ HTTP estático

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://localhost');

  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('ok');
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }

  // Impede "../" e caminhos fora da pasta do cliente.
  let file = normalize(join(CLIENT_DIST, pathname));
  if (file !== CLIENT_DIST && !file.startsWith(CLIENT_DIST + sep)) {
    res.writeHead(403);
    res.end();
    return;
  }

  try {
    let info = await stat(file);
    if (info.isDirectory()) {
      file = join(file, 'index.html');
      info = await stat(file);
    }
  } catch {
    // Rotas do app (ex.: /?sala=ABCDE) caem no index.html; arquivos com extensão ausentes dão 404.
    if (extname(pathname) !== '') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Não encontrado');
      return;
    }
    file = join(CLIENT_DIST, 'index.html');
  }

  try {
    const body = await readFile(file);
    const isHashedAsset = pathname.startsWith('/assets/');
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Cache-Control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Cliente ainda não foi compilado. Rode "npm run build".');
  }
}

const httpServer = createServer((req, res) => {
  serveStatic(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});

// ------------------------------------------------------------------ Socket.IO

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  maxHttpBufferSize: 10_000, // nenhum payload legítimo chega perto disso
  pingInterval: 10_000,
  pingTimeout: 10_000,
  cors: CORS_ORIGIN ? { origin: CORS_ORIGIN.split(',') } : undefined,
});

const channel = (code: string) => `room:${code}`;

media.onChange = (code, state) => {
  io.to(channel(code)).emit('media:state', state);
};

function broadcast(room: RoomRecord): void {
  io.to(channel(room.code)).emit('room:update', rooms.view(room));
}

/** Envia a um jogador a SUA visão da partida (nunca a de outro). */
function sendGameTo(socketId: string | null, room: RoomRecord, game: GameState, playerId: string): void {
  if (!socketId) return;
  const view = getPlayerView(game, playerId, {
    unoMsLeft: (windowId) => unoClock.msLeft(room.code, windowId),
  });
  if (view) io.to(socketId).emit('game:state', view);
}

function sendGameToAll(room: RoomRecord): void {
  const game = games.get(room.code);
  if (!game) return;
  for (const p of room.players) {
    if (!p.abandoned) sendGameTo(p.socketId, room, game, p.id);
  }
}

/**
 * Chamar depois de QUALQUER mudança no estado da partida: reconcilia o relógio das janelas de
 * UNO, registra o fim da partida e envia a cada jogador a sua visão atualizada.
 */
function settle(room: RoomRecord): void {
  const game = games.get(room.code);
  if (!game) return;

  const wasPlaying = room.status === 'playing';
  if (game.phase === 'finished') {
    rooms.markFinished(room);
    unoClock.clearRoom(room.code);
    if (game.winnerId) lastWinners.set(room.code, game.winnerId);
  } else {
    unoClock.sync(
      room.code,
      game.unoWindows.map((w) => w.id),
      (windowId) => {
        const live = games.get(room.code);
        const liveRoom = rooms.get(room.code);
        if (!live || !liveRoom) return;
        closeUnoWindow(live, windowId); // fim do prazo de 3 s
        settle(liveRoom);
      },
    );
  }
  if (wasPlaying && room.status !== 'playing') broadcast(room);
  sendGameToAll(room);
}

/** Envia a um jogador a SUA visão do Presidente (nunca a de outro). */
function sendPresTo(socketId: string | null, game: PresState, playerId: string): void {
  if (!socketId) return;
  const view = getPresView(game, playerId);
  if (view) io.to(socketId).emit('pres:state', view);
}

function sendPresToAll(room: RoomRecord): void {
  const game = presGames.get(room.code);
  if (!game) return;
  for (const p of room.players) {
    if (!p.abandoned) sendPresTo(p.socketId, game, p.id);
  }
}

/** Depois de QUALQUER mudança no Presidente: registra o fim do jogo e envia as visões. */
function settlePres(room: RoomRecord): void {
  const game = presGames.get(room.code);
  if (!game) return;
  const wasPlaying = room.status === 'playing';
  if (game.phase === 'gameOver') {
    rooms.markFinished(room);
    if (game.winnerId) lastWinners.set(room.code, game.winnerId);
  }
  if (wasPlaying && room.status !== 'playing') broadcast(room);
  sendPresToAll(room);
}

/** Reconcilia a partida da sala, seja qual for o jogo. */
function settleRoom(room: RoomRecord): void {
  if (room.gameId === 'presidente') settlePres(room);
  else settle(room);
}

function dropGame(code: string, forgetWinner = true): void {
  if (forgetWinner) media.clear(code); // sala encerrada: some a fila
  games.delete(code);
  presGames.delete(code);
  if (forgetWinner) lastWinners.delete(code);
  unoClock.clearRoom(code);
}

function failure(code: ErrorCode, message: string): Extract<Ack, { ok: false }> {
  return { ok: false, code, message };
}

function reply<T extends object>(ack: unknown, res: Ack<T>): void {
  if (typeof ack === 'function') (ack as (r: Ack<T>) => void)(res);
}

/** Limite simples por socket: 30 eventos a cada 10 s. */
function makeLimiter(max = Number(process.env.RATE_LIMIT_MAX) || 30, windowMs = 10_000) {
  let windowStart = Date.now();
  let count = 0;
  return () => {
    const t = Date.now();
    if (t - windowStart > windowMs) {
      windowStart = t;
      count = 0;
    }
    return ++count <= max;
  };
}

function tokenOf(socket: GameSocket): string | null {
  const t = socket.data.token as unknown;
  return typeof t === 'string' ? t : null;
}

function bind(socket: GameSocket, room: RoomRecord, player: PlayerRecord): JoinedPayload {
  socket.data.token = player.token;
  void socket.join(channel(room.code));
  socket.emit('media:state', media.state(room.code)); // quem entra já recebe o que está tocando
  return {
    session: { token: player.token, playerId: player.id, roomCode: room.code },
    room: rooms.view(room),
  };
}

function unbind(socket: GameSocket, code: string): void {
  socket.data.token = null;
  void socket.leave(channel(code));
}

io.on('connection', (socket: GameSocket) => {
  const allowed = makeLimiter();
  socket.data.token = null;

  /** Executa o handler só se o socket não estourou o limite. */
  const guard =
    <A extends unknown[]>(handler: (...args: A) => void) =>
    (...args: A): void => {
      const ack = args[args.length - 1];
      if (!allowed()) {
        reply(ack, failure('RATE_LIMITED', 'Muitas ações em pouco tempo. Calma aí!'));
        return;
      }
      try {
        handler(...args);
      } catch (err) {
        console.error('[erro no handler]', err);
        reply(ack, failure('INVALID_INPUT', 'Não foi possível processar a ação.'));
      }
    };

  const respondJoined = (ack: unknown, result: Result<{ room: RoomRecord; player: PlayerRecord }>) => {
    if (!result.ok) return reply(ack, failure(result.code, result.message));
    const { room, player } = result.value;
    const payload = bind(socket, room, player);
    reply(ack, { ok: true, ...payload });
    broadcast(room);
  };

  socket.on(
    'room:create',
    guard((payload: { nickname: string; gameId?: GameId; look?: unknown }, ack: unknown) => {
      if (tokenOf(socket)) return reply(ack, failure('ALREADY_IN_ROOM', 'Você já está em uma sala.'));
      const gameId: GameId = isGameId(payload?.gameId) ? payload.gameId : 'uno';
      respondJoined(ack, rooms.createRoom(payload?.nickname, socket.id, gameId, payload?.look));
    }),
  );

  socket.on(
    'room:join',
    guard((payload: { code: string; nickname: string; look?: unknown }, ack: unknown) => {
      if (tokenOf(socket)) return reply(ack, failure('ALREADY_IN_ROOM', 'Você já está em uma sala.'));
      respondJoined(ack, rooms.joinRoom(payload?.code, payload?.nickname, socket.id, payload?.look));
    }),
  );

  socket.on(
    'player:look',
    guard((payload: { look: unknown }, ack: unknown) => {
      const token = tokenOf(socket);
      if (!token) return reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));
      const res = rooms.setLook(token, payload?.look);
      if (!res.ok) return reply(ack, failure(res.code, res.message));
      reply(ack, { ok: true });
      broadcast(res.value.room);
    }),
  );

  socket.on(
    'table:emote',
    guard((payload: { emoji: unknown; toId?: unknown }, ack: unknown) => {
      const token = tokenOf(socket);
      if (!token) return reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));
      const res = rooms.emote(token, payload?.emoji, payload?.toId);
      if (!res.ok) return reply(ack, failure(res.code, res.message));
      reply(ack, { ok: true });
      io.to(channel(res.value.room.code)).emit('table:emote', res.value.emote);
    }),
  );

  /** BarTube: todo jogador da sala pode colocar links na fila, pular ou parar. */
  const mediaEntry = (ack: unknown) => {
    const token = tokenOf(socket);
    const entry = token ? rooms.getByToken(token) : undefined;
    if (!entry) {
      reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));
      return null;
    }
    return entry;
  };
  const mediaReply = (ack: unknown, code: string, res: Result<MediaState>) => {
    if (!res.ok) return reply(ack, failure(res.code, res.message));
    reply(ack, { ok: true });
    io.to(channel(code)).emit('media:state', res.value);
  };

  socket.on(
    'media:add',
    guard((payload: { url: unknown }, ack: unknown) => {
      const entry = mediaEntry(ack);
      if (!entry) return;
      const code = entry.room.code;
      mediaReply(ack, code, media.add(code, entry.player.id, entry.player.nickname, payload?.url));
    }),
  );

  socket.on(
    'media:next',
    guard((payload: { uid?: unknown }, ack: unknown) => {
      const entry = mediaEntry(ack);
      if (!entry) return;
      const code = entry.room.code;
      const uid = typeof payload?.uid === 'number' ? payload.uid : undefined;
      mediaReply(ack, code, media.next(code, entry.player.id, uid));
    }),
  );

  socket.on(
    'media:stop',
    guard((ack: unknown) => {
      const entry = mediaEntry(ack);
      if (!entry) return;
      const code = entry.room.code;
      mediaReply(ack, code, media.stop(code, entry.player.id));
    }),
  );

  socket.on(
    'media:ended',
    guard((payload: { uid?: unknown }, ack?: unknown) => {
      const token = tokenOf(socket);
      const entry = token ? rooms.getByToken(token) : undefined;
      if (!entry) return;
      const res = media.ended(entry.room.code, payload?.uid);
      if (res.changed) io.to(channel(entry.room.code)).emit('media:state', res.state);
      reply(ack, { ok: true });
    }),
  );

  socket.on(
    'room:resume',
    guard((payload: { token: string }, ack: unknown) => {
      const res = rooms.resume(payload?.token, socket.id);
      if (!res.ok) return reply(ack, failure(res.code, res.message));

      const { room, player, replacedSocketId } = res.value;
      if (replacedSocketId) {
        // Outra aba/dispositivo estava com esta sessão: avisa e derruba.
        const old = io.sockets.sockets.get(replacedSocketId);
        if (old) {
          old.data.token = null;
          old.emit('session:replaced');
          old.disconnect(true);
        }
      }
      const joined = bind(socket, room, player);
      reply(ack, { ok: true, ...joined });
      broadcast(room);
      // Quem volta no meio da partida recebe de novo a sua mão e o estado da mesa.
      const game = games.get(room.code);
      if (game) sendGameTo(socket.id, room, game, player.id);
      const pres = presGames.get(room.code);
      if (pres) sendPresTo(socket.id, pres, player.id);
    }),
  );

  socket.on(
    'room:leave',
    guard((ack: unknown) => {
      const token = tokenOf(socket);
      if (!token) return reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));
      const entry = rooms.getByToken(token);
      const code = entry?.room.code;
      const playerId = entry?.player.id;

      const res = rooms.leave(token);
      if (!res.ok) return reply(ack, failure(res.code, res.message));
      if (code) unbind(socket, code);
      reply(ack, { ok: true });

      const room = res.value.room;
      if (!room) {
        if (code) dropGame(code);
        return;
      }
      // Abandono no meio da partida: a mão volta ao monte e a vez é ajustada pelo motor.
      const game = games.get(room.code);
      if (game && playerId) removePlayer(game, playerId);
      const pres = presGames.get(room.code);
      if (pres && playerId) removePresPlayer(pres, playerId);
      broadcast(room);
      settleRoom(room);
    }),
  );

  socket.on(
    'room:start',
    guard((ack: unknown) => {
      const token = tokenOf(socket);
      if (!token) return reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));
      const res = rooms.start(token);
      if (!res.ok) return reply(ack, failure(res.code, res.message));

      // A ordem dos jogadores na sala é a ordem dos assentos na mesa.
      const room = res.value.room;
      const seated = room.players.filter((p) => !p.abandoned).map((p) => p.id);
      const firstPlayerId = lastWinners.get(room.code) ?? null;
      if (room.gameId === 'presidente') {
        presGames.set(room.code, createPresidente(seated, { firstPlayerId }));
      } else {
        games.set(room.code, createGame(seated, { firstPlayerId }));
      }
      reply(ack, { ok: true });
      broadcast(room);
      settleRoom(room);
    }),
  );

  socket.on(
    'room:lobby',
    guard((ack: unknown) => {
      const token = tokenOf(socket);
      if (!token) return reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));
      const res = rooms.returnToLobby(token);
      if (!res.ok) return reply(ack, failure(res.code, res.message));
      dropGame(res.value.room.code, false); // o vencedor continua guardado: ele começa a próxima
      reply(ack, { ok: true });
      broadcast(res.value.room);
    }),
  );

  socket.on(
    'room:remove',
    guard((payload: { playerId: string }, ack: unknown) => {
      const token = tokenOf(socket);
      if (!token) return reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));
      const res = rooms.removeDisconnected(token, payload?.playerId);
      if (!res.ok) return reply(ack, failure(res.code, res.message));

      // A mão do removido volta ao monte e a vez é ajustada pelo motor.
      const { room, removedId } = res.value;
      const game = games.get(room.code);
      if (game) removePlayer(game, removedId);
      const pres = presGames.get(room.code);
      if (pres) removePresPlayer(pres, removedId);
      reply(ack, { ok: true });
      broadcast(room);
      settleRoom(room);
    }),
  );

  /** Aplica uma ação de jogo. O servidor valida tudo; o cliente só pede. */
  const runGame = (ack: unknown, action: GameAction): void => {
    const token = tokenOf(socket);
    const entry = token ? rooms.getByToken(token) : undefined;
    if (!entry) return reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));

    const { room, player } = entry;
    const game = games.get(room.code);
    if (!game || room.status !== 'playing') {
      return reply(ack, failure('WRONG_STATE', 'Não há partida em andamento.'));
    }

    const res = applyAction(game, player.id, action);
    if (!res.ok) return reply(ack, failure(res.code, res.message));

    reply(ack, { ok: true });
    settle(room);
  };

  socket.on(
    'game:play',
    guard((payload: { actionId: string; cardIds: string[]; chosenColors?: Color[] }, ack: unknown) => {
      runGame(ack, {
        type: 'play',
        actionId: payload?.actionId,
        cardIds: payload?.cardIds,
        chosenColors: payload?.chosenColors,
      });
    }),
  );

  socket.on(
    'game:draw',
    guard((payload: { actionId: string }, ack: unknown) => {
      runGame(ack, { type: 'draw', actionId: payload?.actionId });
    }),
  );

  socket.on(
    'game:pass',
    guard((payload: { actionId: string }, ack: unknown) => {
      runGame(ack, { type: 'pass', actionId: payload?.actionId });
    }),
  );

  socket.on(
    'game:uno',
    guard((payload: { actionId: string }, ack: unknown) => {
      runGame(ack, { type: 'uno', actionId: payload?.actionId });
    }),
  );

  socket.on(
    'game:report',
    guard((payload: { actionId: string; targetId: string }, ack: unknown) => {
      runGame(ack, { type: 'report', actionId: payload?.actionId, targetId: payload?.targetId });
    }),
  );

  /** Aplica uma ação do Presidente. O servidor valida tudo; o cliente só pede. */
  const runPres = (ack: unknown, action: PresAction): void => {
    const token = tokenOf(socket);
    const entry = token ? rooms.getByToken(token) : undefined;
    if (!entry) return reply(ack, failure('NOT_IN_ROOM', 'Você não está em nenhuma sala.'));

    const { room, player } = entry;
    const game = presGames.get(room.code);
    if (!game || room.gameId !== 'presidente' || room.status !== 'playing') {
      return reply(ack, failure('WRONG_STATE', 'Não há partida em andamento.'));
    }
    // Só o anfitrião começa a próxima partida (como o "Jogar novamente").
    if (action.type === 'next' && room.hostId !== player.id) {
      return reply(ack, failure('NOT_HOST', 'Só o anfitrião começa a próxima partida.'));
    }

    const res = applyPresAction(game, player.id, action);
    if (!res.ok) return reply(ack, failure(res.code, res.message));

    reply(ack, { ok: true });
    settlePres(room);
  };

  socket.on(
    'pres:play',
    guard((payload: { actionId: string; cardIds: string[] }, ack: unknown) => {
      runPres(ack, { type: 'play', actionId: payload?.actionId, cardIds: payload?.cardIds });
    }),
  );

  socket.on(
    'pres:pass',
    guard((payload: { actionId: string }, ack: unknown) => {
      runPres(ack, { type: 'pass', actionId: payload?.actionId });
    }),
  );

  socket.on(
    'pres:give',
    guard((payload: { actionId: string; cardIds: string[] }, ack: unknown) => {
      runPres(ack, { type: 'give', actionId: payload?.actionId, cardIds: payload?.cardIds });
    }),
  );

  socket.on(
    'pres:next',
    guard((payload: { actionId: string }, ack: unknown) => {
      runPres(ack, { type: 'next', actionId: payload?.actionId });
    }),
  );

  socket.on('disconnect', () => {
    const room = rooms.disconnect(socket.id);
    if (room) broadcast(room);
  });
});

// Libera vagas expiradas e descarta salas abandonadas.
const sweeper = setInterval(() => {
  for (const code of rooms.sweep()) {
    const room = rooms.get(code);
    if (room) broadcast(room);
  }
  // Partidas de salas que deixaram de existir.
  for (const code of [...games.keys(), ...presGames.keys()]) {
    if (!rooms.get(code)) dropGame(code);
  }
  for (const code of lastWinners.keys()) {
    if (!rooms.get(code)) lastWinners.delete(code);
  }
}, 5_000);
sweeper.unref();

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Bar da Li (UNO e Presidente) no ar: http://localhost:${PORT} (cliente em ${CLIENT_DIST})`);
});

function shutdown(): void {
  console.log('Encerrando…');
  clearInterval(sweeper);
  unoClock.clearAll();
  void io.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
