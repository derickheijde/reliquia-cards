import { io } from 'socket.io-client';
import { parseAppearance, randomAppearance } from '@boteco/shared';
import type { Socket } from 'socket.io-client';
import type {
  Ack,
  ClientToServerEvents,
  Color,
  Appearance,
  GameId,
  JoinedPayload,
  ServerToClientEvents,
  SessionInfo,
} from '@boteco/shared';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** Conecta na mesma origem da página (em dev, o Vite faz proxy para o servidor). */
export const socket: GameSocket = io({ autoConnect: false });

const ACK_TIMEOUT_MS = 8_000;

const timeoutFailure = {
  ok: false,
  code: 'TIMEOUT',
  message: 'O servidor não respondeu. Verifique sua conexão e tente de novo.',
} as const;

async function request<T extends object>(send: () => Promise<Ack<T>>): Promise<Ack<T>> {
  try {
    return await send();
  } catch {
    return timeoutFailure;
  }
}

const t = () => socket.timeout(ACK_TIMEOUT_MS);

/** Id único por ação, para o servidor ignorar envios repetidos. (randomUUID não existe em http fora de localhost.) */
function newActionId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const api = {
  play: (cardIds: string[], chosenColors?: Color[]) =>
    request(() => t().emitWithAck('game:play', { actionId: newActionId(), cardIds, chosenColors })),
  draw: () => request(() => t().emitWithAck('game:draw', { actionId: newActionId() })),
  pass: () => request(() => t().emitWithAck('game:pass', { actionId: newActionId() })),
  uno: () => request(() => t().emitWithAck('game:uno', { actionId: newActionId() })),
  report: (targetId: string) =>
    request(() => t().emitWithAck('game:report', { actionId: newActionId(), targetId })),
  presPlay: (cardIds: string[]) =>
    request(() => t().emitWithAck('pres:play', { actionId: newActionId(), cardIds })),
  presPass: () => request(() => t().emitWithAck('pres:pass', { actionId: newActionId() })),
  presGive: (cardIds: string[]) =>
    request(() => t().emitWithAck('pres:give', { actionId: newActionId(), cardIds })),
  presNext: () => request(() => t().emitWithAck('pres:next', { actionId: newActionId() })),
  lobby: () => request(() => t().emitWithAck('room:lobby')),
  remove: (playerId: string) => request(() => t().emitWithAck('room:remove', { playerId })),
  create: (nickname: string, gameId: GameId = 'uno', look?: Appearance) =>
    request<JoinedPayload>(() => t().emitWithAck('room:create', { nickname, gameId, look })),
  join: (code: string, nickname: string, look?: Appearance) =>
    request<JoinedPayload>(() => t().emitWithAck('room:join', { code, nickname, look })),
  setLook: (look: Appearance) => request(() => t().emitWithAck('player:look', { look })),
  emote: (emoji: string, toId: string | null) => request(() => t().emitWithAck('table:emote', { emoji, toId })),
  mediaAdd: (url: string) => request(() => t().emitWithAck('media:add', { url })),
  mediaNext: (uid: number) => request(() => t().emitWithAck('media:next', { uid })),
  mediaStop: () => request(() => t().emitWithAck('media:stop')),
  mediaEnded: (uid: number) => {
    socket.emit('media:ended', { uid });
  },
  resume: (token: string) =>
    request<JoinedPayload>(() => t().emitWithAck('room:resume', { token })),
  leave: () => request(() => t().emitWithAck('room:leave')),
  start: () => request(() => t().emitWithAck('room:start')),
};

// ---------------------------------------------------------------- armazenamento local
// A identidade de sessão fica em localStorage: sobrevive a F5 e a fechar/reabrir a aba.
// (Para testar dois jogadores na mesma máquina, use um navegador/janela anônima à parte.)

const SESSION_KEY = 'boteco:session';
const NICK_KEY = 'boteco:nickname';

export function loadSession(): SessionInfo | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<SessionInfo>;
    if (typeof s.token === 'string' && typeof s.playerId === 'string' && typeof s.roomCode === 'string') {
      return { token: s.token, playerId: s.playerId, roomCode: s.roomCode };
    }
  } catch {
    /* armazenamento indisponível ou corrompido */
  }
  return null;
}

export function saveSession(session: SessionInfo): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* sem armazenamento: o jogo funciona, só não reconecta após recarregar */
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignora */
  }
}

export function loadNickname(): string {
  try {
    return localStorage.getItem(NICK_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveNickname(nickname: string): void {
  try {
    localStorage.setItem(NICK_KEY, nickname);
  } catch {
    /* ignora */
  }
}

// O personagem fica guardado no navegador: na próxima sala ele já vem pronto.
const LOOK_KEY = 'boteco:look';

export function loadLook(): Appearance {
  try {
    const raw = localStorage.getItem(LOOK_KEY);
    const parsed = raw ? parseAppearance(JSON.parse(raw)) : null;
    if (parsed) return parsed;
  } catch {
    /* armazenamento indisponível ou corrompido */
  }
  return randomAppearance();
}

export function saveLook(look: Appearance): void {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(look));
  } catch {
    /* ignora */
  }
}
