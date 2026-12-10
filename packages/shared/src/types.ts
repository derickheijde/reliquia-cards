/**
 * Tipos e constantes compartilhados entre servidor e cliente.
 * Somente sintaxe "apagável" (sem enums): o Node executa este arquivo direto.
 */

/** Nome do jogo (aparece nas telas do jogo). */
export const GAME_NAME = 'UNO — Regras do Bar';
/** Nome do lugar: o salão do bar, de onde se escolhe o jogo (futuro hub de jogos). */
export const HUB_NAME = 'Bar da Li';

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

export const ROOM_CODE_LENGTH = 5;
/** Sem I, O, 0 e 1 para evitar confusão ao ditar o código. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Prazo, medido pelo servidor, para denunciar a falta de UNO (seção 13). */
export const UNO_WINDOW_MS = 3000;

/** Tempo de desconexão a partir do qual o anfitrião pode remover um jogador da partida (item 15). */
export const REMOVE_AFTER_MS = 60_000;

export const NICKNAME_MAX_LENGTH = 16;
export const AVATAR_COUNT = 12;

/** Jogos que o Bar da Li oferece. */
export type GameId = 'uno' | 'presidente';
export const GAME_IDS: readonly GameId[] = ['uno', 'presidente'];
export const isGameId = (v: unknown): v is GameId => typeof v === 'string' && (GAME_IDS as readonly string[]).includes(v);

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export type ErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_NICKNAME'
  | 'NICKNAME_TAKEN'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'GAME_IN_PROGRESS'
  | 'SESSION_INVALID'
  | 'ALREADY_IN_ROOM'
  | 'NOT_IN_ROOM'
  | 'NOT_HOST'
  | 'NOT_ENOUGH_PLAYERS'
  | 'PLAYER_DISCONNECTED'
  | 'WRONG_STATE'
  | 'RATE_LIMITED'
  | 'SERVER_BUSY'
  | 'TIMEOUT'
  // jogo
  | 'GAME_NOT_ACTIVE'
  | 'NOT_YOUR_TURN'
  | 'CARD_NOT_IN_HAND'
  | 'INVALID_PLAY'
  | 'CANNOT_DRAW'
  | 'CANNOT_PASS'
  | 'COLOR_REQUIRED'
  | 'INVALID_COLOR'
  | 'NOT_IMPLEMENTED'
  | 'DUPLICATE_ACTION'
  | 'INVALID_REPORT'
  | 'NOTHING_TO_ANNOUNCE'
  | 'UNO_WINDOW'
  | 'NOT_REMOVABLE'
  | 'INVALID_LOOK'
  | 'INVALID_EMOTE'
  | 'INVALID_LINK'
  | 'QUEUE_FULL';

/** Dados públicos de um jogador. Nunca inclui o token de sessão. */
export interface PublicPlayer {
  id: string;
  nickname: string;
  avatar: number;
  /** Aparência do personagem (corpo, pele, cabelo e roupa). */
  look: Appearance;
  connected: boolean;
  /** Há quanto tempo (ms) está desconectado; null se está conectado. */
  offlineMs: number | null;
  isHost: boolean;
}

/** Visão pública da sala, enviada a todos os participantes. */
export interface RoomView {
  code: string;
  /** Qual jogo esta sala joga (definido na criação). */
  gameId: GameId;
  status: RoomStatus;
  hostId: string;
  players: PublicPlayer[];
  minPlayers: number;
  maxPlayers: number;
  /** Quantidade de baralhos que a partida usaria com os jogadores atuais. */
  deckCount: 1 | 2;
}

/** Identidade de sessão do jogador. O token é secreto e fica só no navegador dele. */
export interface SessionInfo {
  token: string;
  playerId: string;
  roomCode: string;
}

export interface JoinedPayload {
  session: SessionInfo;
  room: RoomView;
}

export type Ack<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; code: ErrorCode; message: string };

import type { Color, GameView } from './game.ts';
import type { PresView } from './presidente.ts';
import type { Appearance, EmotePayload } from './character.ts';
import type { MediaState } from './media.ts';

export interface ClientToServerEvents {
  'game:play': (
    payload: { actionId: string; cardIds: string[]; chosenColors?: Color[] },
    ack: (res: Ack) => void,
  ) => void;
  'game:draw': (payload: { actionId: string }, ack: (res: Ack) => void) => void;
  'game:pass': (payload: { actionId: string }, ack: (res: Ack) => void) => void;
  'game:uno': (payload: { actionId: string }, ack: (res: Ack) => void) => void;
  'game:report': (payload: { actionId: string; targetId: string }, ack: (res: Ack) => void) => void;
  'pres:play': (payload: { actionId: string; cardIds: string[] }, ack: (res: Ack) => void) => void;
  'pres:pass': (payload: { actionId: string }, ack: (res: Ack) => void) => void;
  /** O Presidente/Vice-presidente devolve cartas de sua escolha na troca. */
  'pres:give': (payload: { actionId: string; cardIds: string[] }, ack: (res: Ack) => void) => void;
  /** O anfitrião começa a próxima partida (depois do resultado). */
  'pres:next': (payload: { actionId: string }, ack: (res: Ack) => void) => void;
  'room:create': (
    payload: { nickname: string; gameId?: GameId; look?: Appearance },
    ack: (res: Ack<JoinedPayload>) => void,
  ) => void;
  'room:join': (
    payload: { code: string; nickname: string; look?: Appearance },
    ack: (res: Ack<JoinedPayload>) => void,
  ) => void;
  /** Troca a aparência do seu personagem (só fora de uma partida em andamento). */
  'player:look': (payload: { look: Appearance }, ack: (res: Ack) => void) => void;
  /** Provocação em emoji (para alguém ou para todos). */
  'table:emote': (payload: { emoji: string; toId?: string | null }, ack: (res: Ack) => void) => void;
  /** BarTube: coloca um link (vídeo ou playlist do YouTube) no fim da fila da sala. */
  'media:add': (payload: { url: string }, ack: (res: Ack) => void) => void;
  /** Pula para o próximo da fila. `uid` evita pular duas vezes quando dois jogadores clicam juntos. */
  'media:next': (payload: { uid?: number }, ack: (res: Ack) => void) => void;
  /** Para tudo e zera a fila. */
  'media:stop': (ack: (res: Ack) => void) => void;
  /** O player de alguém terminou (ou não conseguiu tocar) o item `uid`: avança a fila. */
  'media:ended': (payload: { uid: number }, ack?: (res: Ack) => void) => void;
  'room:resume': (payload: { token: string }, ack: (res: Ack<JoinedPayload>) => void) => void;
  'room:leave': (ack: (res: Ack) => void) => void;
  'room:start': (ack: (res: Ack) => void) => void;
  /** Depois do fim da partida, o anfitrião volta todos para o lobby (jogar novamente). */
  'room:lobby': (ack: (res: Ack) => void) => void;
  /** O anfitrião remove da partida um jogador desconectado há mais de 60 s. */
  'room:remove': (payload: { playerId: string }, ack: (res: Ack) => void) => void;
}

export interface ServerToClientEvents {
  'room:update': (room: RoomView) => void;
  /** Visão privada da partida: cada jogador recebe a sua. */
  'game:state': (view: GameView) => void;
  /** Visão privada do Presidente: cada jogador recebe a sua. */
  'pres:state': (view: PresView) => void;
  /** Estado da fila do BarTube (enviado a quem entra e a cada mudança). */
  'media:state': (state: MediaState) => void;
  /** Alguém fez uma provocação em emoji. */
  'table:emote': (e: EmotePayload) => void;
  /** Outra aba/dispositivo assumiu esta mesma sessão. */
  'session:replaced': () => void;
}
