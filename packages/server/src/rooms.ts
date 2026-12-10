import { randomBytes, randomInt } from 'node:crypto';
import {
  AVATAR_COUNT,
  EMOTE_COOLDOWN_MS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROOM_CODE_ALPHABET,
  REMOVE_AFTER_MS,
  ROOM_CODE_LENGTH,
  deckCountFor,
  isEmote,
  parseAppearance,
  randomAppearance,
  normalizeRoomCode,
  validateNickname,
} from '@boteco/shared';
import type { Appearance, EmotePayload, ErrorCode, GameId, PublicPlayer, RoomStatus, RoomView } from '@boteco/shared';

/**
 * Gerenciador de salas: lógica pura, sem Socket.IO.
 * O servidor de rede apenas traduz eventos para chamadas daqui.
 *
 * Identidade: cada jogador tem um `token` secreto (192 bits). Quem apresenta o token
 * retoma a vaga; ninguém assume a vaga de outro sem ele.
 */

export interface PlayerRecord {
  id: string;
  token: string;
  nickname: string;
  avatar: number;
  look: Appearance;
  lastEmoteAt: number;
  joinedAt: number;
  connected: boolean;
  disconnectedAt: number | null;
  /** Saiu de propósito no meio da partida: a vaga não pode mais ser retomada. */
  abandoned: boolean;
  socketId: string | null;
}

export interface RoomRecord {
  code: string;
  /** Jogo desta sala (definido ao criar). */
  gameId: GameId;
  status: RoomStatus;
  hostId: string;
  players: PlayerRecord[];
  createdAt: number;
  lastActivity: number;
  /** Contador das provocações da sala. */
  emoteSeq: number;
}

export interface Failure {
  ok: false;
  code: ErrorCode;
  message: string;
}
export type Result<T> = { ok: true; value: T } | Failure;

export interface RoomManagerOptions {
  now?: () => number;
  /** Tempo que um jogador desconectado no lobby mantém a vaga. */
  lobbyGraceMs?: number;
  /** Tempo sem ninguém conectado até a sala ser descartada. */
  idleRoomMs?: number;
  maxRooms?: number;
  /** Desconexão (ms) a partir da qual o anfitrião pode remover o jogador da partida. */
  removeAfterMs?: number;
}

const fail = (code: ErrorCode, message: string): Failure => ({ ok: false, code, message });

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>();
  private readonly byToken = new Map<string, { room: RoomRecord; player: PlayerRecord }>();
  private readonly bySocket = new Map<string, string>();
  private readonly now: () => number;
  private readonly lobbyGraceMs: number;
  private readonly idleRoomMs: number;
  private readonly maxRooms: number;
  private readonly removeAfterMs: number;

  constructor(options: RoomManagerOptions = {}) {
    this.now = options.now ?? Date.now;
    this.lobbyGraceMs = options.lobbyGraceMs ?? 30_000;
    this.idleRoomMs = options.idleRoomMs ?? 10 * 60_000;
    this.maxRooms = options.maxRooms ?? 1000;
    this.removeAfterMs = options.removeAfterMs ?? REMOVE_AFTER_MS;
  }

  get size(): number {
    return this.rooms.size;
  }

  get(code: string): RoomRecord | undefined {
    return this.rooms.get(code);
  }

  getByToken(token: string): { room: RoomRecord; player: PlayerRecord } | undefined {
    return this.byToken.get(token);
  }

  // ---------------------------------------------------------------- entrada

  createRoom(
    nicknameRaw: unknown,
    socketId: string,
    gameId: GameId = 'uno',
    look?: unknown,
  ): Result<{ room: RoomRecord; player: PlayerRecord }> {
    const nick = validateNickname(nicknameRaw);
    if (!nick.ok) return fail('INVALID_NICKNAME', nick.message);
    if (this.rooms.size >= this.maxRooms) {
      return fail('SERVER_BUSY', 'O servidor está cheio no momento. Tente novamente em instantes.');
    }

    const t = this.now();
    const room: RoomRecord = {
      code: this.generateCode(),
      gameId,
      status: 'lobby',
      hostId: '',
      players: [],
      createdAt: t,
      lastActivity: t,
      emoteSeq: 0,
    };
    this.rooms.set(room.code, room);
    const player = this.addPlayer(room, nick.value, socketId, look);
    room.hostId = player.id;
    return { ok: true, value: { room, player } };
  }

  joinRoom(
    codeRaw: unknown,
    nicknameRaw: unknown,
    socketId: string,
    look?: unknown,
  ): Result<{ room: RoomRecord; player: PlayerRecord }> {
    const code = normalizeRoomCode(codeRaw);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room) return fail('ROOM_NOT_FOUND', 'Sala não encontrada. Confira o código.');

    if (room.status !== 'lobby') {
      return fail(
        'GAME_IN_PROGRESS',
        'Esta sala já iniciou a partida. Só quem já estava jogando pode voltar.',
      );
    }
    if (room.players.length >= MAX_PLAYERS) {
      return fail('ROOM_FULL', `A sala está cheia (máximo de ${MAX_PLAYERS} jogadores).`);
    }

    const nick = validateNickname(nicknameRaw);
    if (!nick.ok) return fail('INVALID_NICKNAME', nick.message);
    const lowered = nick.value.toLocaleLowerCase('pt-BR');
    if (room.players.some((p) => p.nickname.toLocaleLowerCase('pt-BR') === lowered)) {
      return fail('NICKNAME_TAKEN', 'Já existe alguém com esse apelido na sala.');
    }

    const player = this.addPlayer(room, nick.value, socketId, look);
    return { ok: true, value: { room, player } };
  }

  /** Retoma a sessão de um jogador pelo token (recarregar a página, queda de rede). */
  resume(
    token: unknown,
    socketId: string,
  ): Result<{ room: RoomRecord; player: PlayerRecord; replacedSocketId: string | null }> {
    if (typeof token !== 'string' || token.length === 0 || token.length > 128) {
      return fail('SESSION_INVALID', 'Sessão inválida.');
    }
    const entry = this.byToken.get(token);
    if (!entry) return fail('SESSION_INVALID', 'Sua sessão expirou ou a sala não existe mais.');

    const { room, player } = entry;
    const previous = player.socketId;
    if (previous && previous !== socketId) this.bySocket.delete(previous);

    player.socketId = socketId;
    player.connected = true;
    player.disconnectedAt = null;
    this.bySocket.set(socketId, token);
    room.lastActivity = this.now();

    return {
      ok: true,
      value: { room, player, replacedSocketId: previous && previous !== socketId ? previous : null },
    };
  }

  // ---------------------------------------------------------------- saída

  /**
   * Chamado quando um socket cai. Retorna a sala afetada, ou null se o socket
   * já não representava ninguém (ex.: foi substituído por uma reconexão).
   */
  disconnect(socketId: string): RoomRecord | null {
    const token = this.bySocket.get(socketId);
    if (!token) return null;
    this.bySocket.delete(socketId);

    const entry = this.byToken.get(token);
    if (!entry || entry.player.socketId !== socketId) return null;

    const { room, player } = entry;
    player.connected = false;
    player.socketId = null;
    player.disconnectedAt = this.now();
    room.lastActivity = this.now();
    return room;
  }

  /**
   * Saída voluntária. No lobby a vaga é liberada; durante a partida o jogador é
   * marcado como abandono e não pode mais retomar. Retorna a sala (ou null se foi removida).
   */
  leave(token: unknown): Result<{ room: RoomRecord | null }> {
    const entry = typeof token === 'string' ? this.byToken.get(token) : undefined;
    if (!entry) return fail('NOT_IN_ROOM', 'Você não está em nenhuma sala.');
    const { room, player } = entry;

    if (room.status === 'lobby') {
      this.removePlayer(room, player);
    } else {
      player.abandoned = true;
      player.connected = false;
      this.unindex(player);
    }
    room.lastActivity = this.now();

    const active = room.players.filter((p) => !p.abandoned);
    if (active.length === 0) {
      this.removeRoom(room);
      return { ok: true, value: { room: null } };
    }
    if (room.status === 'playing' && active.length < MIN_PLAYERS) {
      room.status = 'finished';
    }
    if (room.hostId === player.id) this.reassignHost(room);
    return { ok: true, value: { room } };
  }

  // ---------------------------------------------------------------- partida

  start(token: unknown): Result<{ room: RoomRecord }> {
    const entry = typeof token === 'string' ? this.byToken.get(token) : undefined;
    if (!entry) return fail('NOT_IN_ROOM', 'Você não está em nenhuma sala.');
    const { room, player } = entry;

    if (room.hostId !== player.id) {
      return fail('NOT_HOST', 'Só o anfitrião pode iniciar a partida.');
    }
    if (room.status !== 'lobby') return fail('WRONG_STATE', 'A partida já foi iniciada.');
    if (room.players.length < MIN_PLAYERS) {
      return fail('NOT_ENOUGH_PLAYERS', `São necessários pelo menos ${MIN_PLAYERS} jogadores.`);
    }
    if (room.players.length > MAX_PLAYERS) {
      return fail('ROOM_FULL', `O máximo é de ${MAX_PLAYERS} jogadores.`);
    }
    if (room.players.some((p) => !p.connected)) {
      return fail('PLAYER_DISCONNECTED', 'Há jogadores desconectados. Aguarde a volta deles.');
    }

    // O motor de jogo (Etapa 2) será iniciado a partir daqui.
    room.status = 'playing';
    room.lastActivity = this.now();
    return { ok: true, value: { room } };
  }

  /**
   * Item 15: se alguém fica desconectado e trava a partida, o anfitrião pode removê-lo depois de
   * 60 s. A vaga é perdida (o token deixa de valer); a mão volta ao monte pelo motor, no servidor.
   */
  removeDisconnected(token: unknown, targetId: unknown): Result<{ room: RoomRecord; removedId: string }> {
    const entry = typeof token === 'string' ? this.byToken.get(token) : undefined;
    if (!entry) return fail('NOT_IN_ROOM', 'Você não está em nenhuma sala.');
    const { room, player } = entry;

    if (room.hostId !== player.id) return fail('NOT_HOST', 'Só o anfitrião pode remover jogadores.');
    if (room.status !== 'playing') return fail('WRONG_STATE', 'Só é possível remover jogadores durante a partida.');

    const target = typeof targetId === 'string' ? room.players.find((p) => p.id === targetId && !p.abandoned) : undefined;
    if (!target) return fail('NOT_REMOVABLE', 'Jogador não encontrado.');
    if (target.id === player.id) return fail('NOT_REMOVABLE', 'Você não pode remover a si mesmo.');
    if (target.connected || target.disconnectedAt === null) {
      return fail('NOT_REMOVABLE', 'Esse jogador está conectado.');
    }
    const waitMs = this.removeAfterMs - (this.now() - target.disconnectedAt);
    if (waitMs > 0) {
      return fail('NOT_REMOVABLE', `Aguarde mais ${Math.ceil(waitMs / 1000)} s para remover esse jogador.`);
    }

    target.abandoned = true;
    this.unindex(target);
    room.lastActivity = this.now();
    if (room.players.filter((p) => !p.abandoned).length < MIN_PLAYERS) room.status = 'finished';
    return { ok: true, value: { room, removedId: target.id } };
  }

  /** Troca a aparência do personagem (só no lobby, antes da partida). */
  setLook(token: unknown, look: unknown): Result<{ room: RoomRecord }> {
    const entry = typeof token === 'string' ? this.byToken.get(token) : undefined;
    if (!entry) return fail('NOT_IN_ROOM', 'Você não está em nenhuma sala.');
    const parsed = parseAppearance(look);
    if (!parsed) return fail('INVALID_LOOK', 'Aparência inválida.');
    if (entry.room.status !== 'lobby') return fail('WRONG_STATE', 'O personagem só muda antes da partida.');
    entry.player.look = parsed;
    entry.room.lastActivity = this.now();
    return { ok: true, value: { room: entry.room } };
  }

  /** Valida uma provocação em emoji e devolve o que deve ser enviado à sala. */
  emote(token: unknown, emoji: unknown, toId: unknown): Result<{ room: RoomRecord; emote: EmotePayload }> {
    const entry = typeof token === 'string' ? this.byToken.get(token) : undefined;
    if (!entry) return fail('NOT_IN_ROOM', 'Você não está em nenhuma sala.');
    const { room, player } = entry;
    if (!isEmote(emoji)) return fail('INVALID_EMOTE', 'Emoji não permitido.');
    let target: string | null = null;
    if (toId !== undefined && toId !== null) {
      const t = typeof toId === 'string' ? room.players.find((p) => p.id === toId && !p.abandoned) : undefined;
      if (!t || t.id === player.id) return fail('INVALID_EMOTE', 'Alvo inválido.');
      target = t.id;
    }
    const now = this.now();
    if (now - player.lastEmoteAt < EMOTE_COOLDOWN_MS) return fail('RATE_LIMITED', 'Calma! Espere um instante para provocar de novo.');
    player.lastEmoteAt = now;
    room.lastActivity = now;
    room.emoteSeq += 1;
    return { ok: true, value: { room, emote: { fromId: player.id, toId: target, emoji, n: room.emoteSeq } } };
  }

  /** Depois do fim da partida, o anfitrião devolve todos ao lobby para jogar de novo (seção 15). */
  returnToLobby(token: unknown): Result<{ room: RoomRecord }> {
    const entry = typeof token === 'string' ? this.byToken.get(token) : undefined;
    if (!entry) return fail('NOT_IN_ROOM', 'Você não está em nenhuma sala.');
    const { room, player } = entry;

    if (room.hostId !== player.id) {
      return fail('NOT_HOST', 'Só o anfitrião pode voltar para a sala.');
    }
    if (room.status !== 'finished') {
      return fail('WRONG_STATE', 'A partida ainda não terminou.');
    }

    // Quem abandonou durante a partida não volta; os demais mantêm suas vagas.
    room.players = room.players.filter((p) => !p.abandoned);
    room.status = 'lobby';
    room.lastActivity = this.now();
    return { ok: true, value: { room } };
  }

  /** O motor avisou que a partida acabou. */
  markFinished(room: RoomRecord): void {
    if (room.status === 'playing') room.status = 'finished';
    room.lastActivity = this.now();
  }

  // ---------------------------------------------------------------- manutenção

  /** Chamar periodicamente. Retorna os códigos das salas que mudaram e precisam de broadcast. */
  sweep(): string[] {
    const changed: string[] = [];
    const t = this.now();

    for (const room of [...this.rooms.values()]) {
      if (room.status === 'lobby') {
        const expired = room.players.filter(
          (p) => !p.connected && p.disconnectedAt !== null && t - p.disconnectedAt >= this.lobbyGraceMs,
        );
        if (expired.length > 0) {
          const hostLeft = expired.some((p) => p.id === room.hostId);
          for (const p of expired) this.removePlayer(room, p);
          if (room.players.length === 0) {
            this.removeRoom(room);
            continue;
          }
          if (hostLeft) this.reassignHost(room);
          changed.push(room.code);
        }
      }

      const anyoneHere = room.players.some((p) => !p.abandoned && p.connected);
      if (!anyoneHere && t - room.lastActivity > this.idleRoomMs) {
        this.removeRoom(room);
        const i = changed.indexOf(room.code);
        if (i >= 0) changed.splice(i, 1);
      }
    }
    return changed;
  }

  // ---------------------------------------------------------------- visão pública

  view(room: RoomRecord): RoomView {
    const visible = room.players.filter((p) => !p.abandoned);
    const players: PublicPlayer[] = visible.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      avatar: p.avatar,
      look: p.look,
      connected: p.connected,
      offlineMs: p.connected || p.disconnectedAt === null ? null : Math.max(0, this.now() - p.disconnectedAt),
      isHost: p.id === room.hostId,
    }));
    return {
      code: room.code,
      gameId: room.gameId,
      status: room.status,
      hostId: room.hostId,
      players,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      deckCount: deckCountFor(visible.length),
    };
  }

  // ---------------------------------------------------------------- internos

  private generateCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
        code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
  }

  private addPlayer(room: RoomRecord, nickname: string, socketId: string, look?: unknown): PlayerRecord {
    const used = new Set(room.players.map((p) => p.avatar));
    let avatar = randomInt(AVATAR_COUNT);
    for (let i = 0; i < AVATAR_COUNT; i++) {
      if (!used.has(i)) {
        avatar = i;
        break;
      }
    }

    const t = this.now();
    const player: PlayerRecord = {
      id: randomBytes(6).toString('hex'),
      token: randomBytes(24).toString('hex'),
      nickname,
      avatar,
      look: parseAppearance(look) ?? randomAppearance(() => randomInt(1_000_000) / 1_000_000),
      lastEmoteAt: 0,
      joinedAt: t,
      connected: true,
      disconnectedAt: null,
      abandoned: false,
      socketId,
    };
    room.players.push(player);
    room.lastActivity = t;
    this.byToken.set(player.token, { room, player });
    this.bySocket.set(socketId, player.token);
    return player;
  }

  private unindex(player: PlayerRecord): void {
    this.byToken.delete(player.token);
    if (player.socketId) this.bySocket.delete(player.socketId);
    player.socketId = null;
  }

  private removePlayer(room: RoomRecord, player: PlayerRecord): void {
    this.unindex(player);
    room.players = room.players.filter((p) => p !== player);
  }

  private removeRoom(room: RoomRecord): void {
    for (const p of room.players) this.unindex(p);
    this.rooms.delete(room.code);
  }

  /** O posto passa ao jogador mais antigo (preferindo quem está conectado). */
  private reassignHost(room: RoomRecord): void {
    const candidates = room.players
      .filter((p) => !p.abandoned)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    const next = candidates.find((p) => p.connected) ?? candidates[0];
    if (next) room.hostId = next.id;
  }
}
