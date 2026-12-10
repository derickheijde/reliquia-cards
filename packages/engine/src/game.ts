import { MAX_PLAYERS, MIN_PLAYERS, canLead, deckCountFor, evaluatePlay } from '@boteco/shared';
import type {
  Card,
  Color,
  ErrorCode,
  GameAction,
  GamePhase,
  PlayContext,
} from '@boteco/shared';
import { buildDecks, secureRng, shuffle } from './cards.ts';
import type { Rng } from './cards.ts';

/**
 * Motor do jogo: regras puras, sem rede e sem relógio.
 *
 * - `applyAction` valida TUDO antes de alterar o estado; uma ação rejeitada não muda nada.
 * - O estado é alterado no lugar (o servidor mantém uma única instância por sala, e Node
 *   processa cada ação por inteiro antes da próxima, então não há corrida).
 * - O monte de compra e o descarte têm o TOPO no fim do array.
 * - O motor não tem relógio: a janela de denúncia de UNO (3 s) é medida pelo servidor, que
 *   chama `closeUnoWindow` ao fim do prazo.
 */

export const HAND_SIZE = 7;
export const UNO_PENALTY = 2;
const MAX_REMEMBERED_ACTIONS = 200;

export interface GamePlayer {
  id: string;
  hand: Card[];
}

/** Compra acumulada (+2/+4). Quem responde é sempre o jogador da vez. */
export interface PendingDraw {
  total: number;
  /** Quem enviou a penalidade por último; é para ele que um inversor a devolve. */
  senderId: string;
}

/** Janela de 3 s em que os outros podem denunciar a falta de UNO. */
export interface UnoWindow {
  id: number;
  playerId: string;
}

export interface GameState {
  decks: 1 | 2;
  /** Na ordem da mesa; o índice crescente segue o sentido horário. */
  players: GamePlayer[];
  drawPile: Card[];
  discardPile: Card[];
  activeColor: Color;
  direction: 1 | -1;
  currentIndex: number;
  /** O jogador da vez já comprou neste turno (só uma compra voluntária por turno). */
  hasDrawn: boolean;
  pending: PendingDraw | null;
  /** Última jogada de cartas, para o aviso "Fulano jogou N cartas". */
  lastPlay: { playerId: string; count: number; seq: number } | null;
  unoWindows: UnoWindow[];
  /** Última denúncia bem-sucedida (informação pública, usada só nas animações). */
  lastReport: { reporterId: string; targetId: string; seq: number } | null;
  /** Quem apertou UNO primeiro e ainda está com 1 carta: ao jogar a última, não abre nova janela. */
  unoDeclared: string[];
  nextWindowId: number;
  /** Quem ficou sem cartas, em ordem; a vitória só é confirmada quando tudo se resolve. */
  winnerQueue: string[];
  phase: GamePhase;
  winnerId: string | null;
  turn: number;
  /** Total de cartas em jogo; nunca muda (verificado nos testes). */
  totalCards: number;
  /** ids das últimas ações aceitas, para rejeitar repetições. */
  seenActionIds: string[];
}

export interface GameOptions {
  rng?: Rng;
  /** Quem começa (ex.: o vencedor da partida anterior). Sem isso (ou id inválido), sorteia. */
  firstPlayerId?: string | null;
}

/** Eventos públicos (seguros para todos os jogadores) para animações, sons e o servidor. */
export type GameEvent =
  | { type: 'played'; playerId: string; cards: Card[]; chosenColor: Color | null }
  | { type: 'drew'; playerId: string; count: number }
  | { type: 'passed'; playerId: string }
  | { type: 'reshuffled' }
  | { type: 'turn'; playerId: string }
  | { type: 'direction'; direction: 1 | -1 }
  | { type: 'penalty_returned'; toPlayerId: string; total: number }
  | { type: 'penalty_cancelled' }
  | { type: 'uno_called'; playerId: string }
  | { type: 'uno_window'; windowId: number; playerId: string }
  | { type: 'uno_window_closed'; windowId: number }
  | { type: 'uno_penalty'; playerId: string; reporterId: string }
  | { type: 'finished'; winnerId: string | null }
  | { type: 'player_removed'; playerId: string };

export type ActionResult =
  | { ok: true; events: GameEvent[] }
  | { ok: false; code: ErrorCode; message: string };

const err = (code: ErrorCode, message: string): ActionResult => ({ ok: false, code, message });

// ------------------------------------------------------------------ criação

export function createGame(playerIds: readonly string[], options: GameOptions = {}): GameState {
  const rng = options.rng ?? secureRng;
  const n = playerIds.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS) {
    throw new RangeError(`A partida precisa de ${MIN_PLAYERS} a ${MAX_PLAYERS} jogadores.`);
  }
  if (new Set(playerIds).size !== n) throw new Error('Ids de jogador duplicados.');

  const decks = deckCountFor(n);
  let pile = shuffle(buildDecks(decks), rng);
  const totalCards = pile.length;

  const players: GamePlayer[] = playerIds.map((id) => ({ id, hand: [] }));
  for (let round = 0; round < HAND_SIZE; round++) {
    for (const p of players) p.hand.push(pile.pop()!);
  }

  // A primeira carta da mesa precisa ser numérica; se sair outra, volta ao monte e reembaralha.
  let first: Card | undefined;
  for (let tries = 0; tries < 1000 && !first; tries++) {
    const candidate = pile.pop()!;
    if (candidate.kind === 'number') {
      first = candidate;
    } else {
      pile.push(candidate);
      pile = shuffle(pile, rng);
    }
  }
  if (!first || first.color === null) throw new Error('Não foi possível escolher a carta inicial.');

  const wanted = options.firstPlayerId ? players.findIndex((p) => p.id === options.firstPlayerId) : -1;
  const startIndex = wanted >= 0 ? wanted : Math.floor(rng() * n);

  return {
    decks,
    players,
    drawPile: pile,
    discardPile: [first],
    activeColor: first.color,
    direction: 1,
    currentIndex: startIndex,
    hasDrawn: false,
    pending: null,
    lastPlay: null,
    unoWindows: [],
    lastReport: null,
    unoDeclared: [],
    nextWindowId: 1,
    winnerQueue: [],
    phase: 'playing',
    winnerId: null,
    turn: 1,
    totalCards,
    seenActionIds: [],
  };
}

// ------------------------------------------------------------------ consultas

export function topCard(state: GameState): Card {
  return state.discardPile[state.discardPile.length - 1]!;
}

export function currentPlayer(state: GameState): GamePlayer {
  return state.players[state.currentIndex]!;
}

export function contextOf(state: GameState): PlayContext {
  return {
    top: topCard(state),
    activeColor: state.activeColor,
    pending: state.pending !== null,
  };
}

/** Cartas que podem abrir uma jogada do jogador (a vez dele) agora. */
export function playableCards(state: GameState, playerIndex: number): Card[] {
  const ctx = contextOf(state);
  return state.players[playerIndex]!.hand.filter((c) => canLead(ctx, c));
}

/** Há jogadas suspensas? (um jogador sem cartas ainda pode ser denunciado por falta de UNO) */
export function isFrozen(state: GameState): boolean {
  return state.unoWindows.some(
    (w) => (state.players.find((p) => p.id === w.playerId)?.hand.length ?? 1) === 0,
  );
}

/** Soma de todas as cartas do jogo (mãos + monte + descarte). Deve ser sempre `totalCards`. */
export function countCards(state: GameState): number {
  return (
    state.players.reduce((sum, p) => sum + p.hand.length, 0) +
    state.drawPile.length +
    state.discardPile.length
  );
}

// ------------------------------------------------------------------ ações

export function applyAction(
  state: GameState,
  playerId: string,
  action: GameAction,
  options: GameOptions = {},
): ActionResult {
  const rng = options.rng ?? secureRng;

  if (state.phase !== 'playing') return err('GAME_NOT_ACTIVE', 'A partida não está em andamento.');
  if (
    !action ||
    typeof action.actionId !== 'string' ||
    action.actionId.length === 0 ||
    action.actionId.length > 64
  ) {
    return err('INVALID_INPUT', 'Ação inválida.');
  }
  if (state.seenActionIds.includes(action.actionId)) {
    return err('DUPLICATE_ACTION', 'Esta ação já foi processada.');
  }

  const index = state.players.findIndex((p) => p.id === playerId);
  if (index < 0) return err('INVALID_INPUT', 'Você não está nesta partida.');

  let result: ActionResult;
  switch (action.type) {
    case 'uno':
      result = doUno(state, playerId);
      break;
    case 'report':
      result = doReport(state, playerId, action.targetId, rng);
      break;
    case 'play':
    case 'draw':
    case 'pass': {
      if (index !== state.currentIndex) return err('NOT_YOUR_TURN', 'Não é a sua vez.');
      if (isFrozen(state)) {
        return err('UNO_WINDOW', 'Aguarde: a denúncia de UNO está em andamento.');
      }
      if (action.type === 'play') {
        result = doPlay(state, index, action.cardIds, action.chosenColors);
      } else if (action.type === 'draw') {
        result = doDraw(state, index, rng);
      } else {
        result = doPass(state, index);
      }
      break;
    }
    default:
      return err('INVALID_INPUT', 'Ação desconhecida.');
  }

  if (result.ok) {
    confirmWin(state, result.events);
    state.seenActionIds.push(action.actionId);
    if (state.seenActionIds.length > MAX_REMEMBERED_ACTIONS) state.seenActionIds.shift();
  }
  return result;
}

/** O servidor chama ao fim dos 3 s. Janela já encerrada (ou inexistente) é ignorada. */
export function closeUnoWindow(state: GameState, windowId: number): GameEvent[] {
  if (state.phase !== 'playing') return [];
  if (!state.unoWindows.some((w) => w.id === windowId)) return [];
  state.unoWindows = state.unoWindows.filter((w) => w.id !== windowId);
  const events: GameEvent[] = [{ type: 'uno_window_closed', windowId }];
  confirmWin(state, events);
  return events;
}

/**
 * UNO: só existe enquanto há uma janela aberta para o próprio jogador (ele ficou com 1 ou 0 cartas).
 * Quem aperta primeiro decide: se for o dono, a janela fecha e ninguém compra nada.
 */
function doUno(state: GameState, playerId: string): ActionResult {
  const win = state.unoWindows.find((w) => w.playerId === playerId);
  if (!win) return err('NOTHING_TO_ANNOUNCE', 'Não há UNO a anunciar agora.');
  state.unoWindows = state.unoWindows.filter((w) => w.id !== win.id);
  if (!state.unoDeclared.includes(playerId)) state.unoDeclared.push(playerId);
  return {
    ok: true,
    events: [
      { type: 'uno_called', playerId },
      { type: 'uno_window_closed', windowId: win.id },
    ],
  };
}

function doReport(state: GameState, reporterId: string, targetId: unknown, rng: Rng): ActionResult {
  if (typeof targetId !== 'string') return err('INVALID_INPUT', 'Denúncia inválida.');
  if (targetId === reporterId) {
    return err('INVALID_REPORT', 'Você não pode denunciar a si mesmo.');
  }
  const targetIndex = state.players.findIndex((p) => p.id === targetId);
  if (targetIndex < 0 || !state.unoWindows.some((w) => w.playerId === targetId)) {
    return err('INVALID_REPORT', 'Não há o que denunciar: o prazo de 3 segundos pode ter acabado.');
  }

  // Quem paga é SEMPRE o dono da janela (quem ficou com 1 ou 0 cartas), nunca quem denuncia.
  const events: GameEvent[] = [{ type: 'uno_penalty', playerId: targetId, reporterId }];
  state.unoWindows = state.unoWindows.filter((w) => w.playerId !== targetId);
  state.lastReport = { reporterId, targetId, seq: (state.lastReport?.seq ?? 0) + 1 };
  const drawn = drawCards(state, targetIndex, UNO_PENALTY, rng, events);
  events.push({ type: 'drew', playerId: targetId, count: drawn.length });
  return { ok: true, events };
}

function doPlay(
  state: GameState,
  index: number,
  cardIds: unknown,
  chosenColors: unknown,
): ActionResult {
  if (
    !Array.isArray(cardIds) ||
    cardIds.length === 0 ||
    cardIds.length > 16 ||
    !cardIds.every((id) => typeof id === 'string')
  ) {
    return err('INVALID_INPUT', 'Selecione uma carta.');
  }
  if (chosenColors !== undefined && !Array.isArray(chosenColors)) {
    return err('INVALID_INPUT', 'Cores inválidas.');
  }
  if (new Set(cardIds).size !== cardIds.length) {
    return err('INVALID_PLAY', 'A mesma carta foi selecionada mais de uma vez.');
  }

  const player = state.players[index]!;
  const cards: Card[] = [];
  for (const id of cardIds as string[]) {
    const card = player.hand.find((c) => c.id === id);
    if (!card) return err('CARD_NOT_IN_HAND', 'Essa carta não está na sua mão.');
    cards.push(card);
  }

  const evaluation = evaluatePlay(contextOf(state), cards, (chosenColors as unknown[] | undefined) ?? []);
  if (!evaluation.ok) return err(evaluation.code, evaluation.message);
  const { effect } = evaluation;

  // --- tudo validado: a partir daqui o estado muda ---
  const events: GameEvent[] = [];
  const wasPending = state.pending;
  const alreadyDeclared = state.unoDeclared.includes(player.id); // disse UNO antes e ainda tem 1 carta
  state.unoDeclared = state.unoDeclared.filter((id) => id !== player.id);

  player.hand = player.hand.filter((c) => !cardIds.includes(c.id));
  state.discardPile.push(...cards);
  state.activeColor = effect.newColor;
  state.hasDrawn = false;
  state.unoWindows = state.unoWindows.filter((w) => w.playerId !== player.id); // jogada anterior superada
  state.lastPlay = { playerId: player.id, count: cards.length, seq: (state.lastPlay?.seq ?? 0) + 1 };
  events.push({
    type: 'played',
    playerId: player.id,
    cards,
    chosenColor: cards[0]!.color === null ? effect.newColor : null,
  });

  if (wasPending) {
    switch (effect.kind) {
      case 'skip': // o bloqueio cancela a compra; o jogador seguinte joga normalmente
        state.pending = null;
        events.push({ type: 'penalty_cancelled' });
        moveTurn(state, 1, events);
        break;
      case 'reverse': {
        // A compra volta a quem a enviou; o sentido da mesa NÃO muda.
        const target = wasPending.senderId;
        state.pending = { total: wasPending.total, senderId: player.id };
        state.currentIndex = state.players.findIndex((p) => p.id === target);
        state.turn += 1;
        events.push({ type: 'penalty_returned', toPlayerId: target, total: wasPending.total });
        events.push({ type: 'turn', playerId: target });
        break;
      }
      default: // +2 ou +4: soma e passa adiante
        state.pending = { total: wasPending.total + effect.penalty, senderId: player.id };
        moveTurn(state, 1, events);
    }
  } else {
    switch (effect.kind) {
      case 'skip':
        moveTurn(state, 2, events); // o próximo perde a vez
        break;
      case 'reverse':
        state.direction = state.direction === 1 ? -1 : 1;
        events.push({ type: 'direction', direction: state.direction });
        moveTurn(state, 1, events);
        break;
      case 'draw2':
      case 'wild4':
        state.pending = { total: effect.penalty, senderId: player.id };
        moveTurn(state, 1, events);
        break;
      default: // número ou coringa comum
        moveTurn(state, 1, events);
    }
  }

  // Terminou a jogada com 0 ou 1 carta → janela de UNO: quem apertar primeiro decide.
  if (player.hand.length <= 1 && !alreadyDeclared) {
    const windowId = state.nextWindowId++;
    state.unoWindows.push({ id: windowId, playerId: player.id });
    events.push({ type: 'uno_window', windowId, playerId: player.id });
  }
  if (player.hand.length === 0) state.winnerQueue.push(player.id);

  return { ok: true, events };
}

function doDraw(state: GameState, index: number, rng: Rng): ActionResult {
  const player = state.players[index]!;
  if (state.hasDrawn) return err('CANNOT_DRAW', 'Você já comprou neste turno.');

  const events: GameEvent[] = [];

  if (state.pending) {
    // Compra obrigatória (pode ser escolhida mesmo tendo uma resposta): paga tudo e perde a vez.
    const total = state.pending.total;
    state.pending = null;
    const drawn = drawCards(state, index, total, rng, events);
    events.push({ type: 'drew', playerId: player.id, count: drawn.length });
    moveTurn(state, 1, events);
    return { ok: true, events };
  }

  // Compra voluntária: uma carta, uma vez por turno, tendo ou não carta jogável.
  // O jogador continua na vez: pode jogar (qualquer jogada válida, inclusive várias cartas) ou passar.
  const drawn = drawCards(state, index, 1, rng, events);
  events.push({ type: 'drew', playerId: player.id, count: drawn.length });
  state.hasDrawn = true;
  return { ok: true, events };
}

function doPass(state: GameState, index: number): ActionResult {
  if (state.pending) {
    return err('CANNOT_PASS', 'Há uma compra acumulada: responda com uma carta ou compre.');
  }
  const events: GameEvent[] = [{ type: 'passed', playerId: state.players[index]!.id }];
  moveTurn(state, 1, events);
  return { ok: true, events };
}

// ------------------------------------------------------------------ mecânica

export function nextIndex(state: GameState, from: number, steps = 1): number {
  const n = state.players.length;
  return (((from + state.direction * steps) % n) + n) % n;
}

/** Avança a vez `steps` posições no sentido atual. */
function moveTurn(state: GameState, steps: number, events: GameEvent[]): void {
  state.currentIndex = nextIndex(state, state.currentIndex, steps);
  state.hasDrawn = false;
  state.turn += 1;
  events.push({ type: 'turn', playerId: currentPlayer(state).id });
}

/**
 * Vitória pendente (seção 14). Quem zera a mão entra na fila e só vence quando:
 * continua com zero cartas, não há denúncia de UNO aberta contra ele e não há compra acumulada.
 */
function confirmWin(state: GameState, events: GameEvent[]): void {
  if (state.phase !== 'playing') return;
  while (state.winnerQueue.length > 0) {
    const id = state.winnerQueue[0]!;
    const player = state.players.find((p) => p.id === id);
    if (!player || player.hand.length > 0) {
      state.winnerQueue.shift(); // comprou cartas (compra ou denúncia): a vitória caiu
      continue;
    }
    if (state.pending !== null || state.unoWindows.some((w) => w.playerId === id)) return;
    state.phase = 'finished';
    state.winnerId = id;
    state.hasDrawn = false;
    events.push({ type: 'finished', winnerId: id });
    return;
  }
}

/**
 * Compra até `count` cartas para o jogador. Se o monte acabar, reembaralha o descarte
 * (preservando a carta do topo). Se ainda assim faltarem cartas, devolve só o que existe:
 * nenhuma carta é criada (regra 13). Quem recebe cartas deixa de ser denunciável por UNO.
 */
export function drawCards(
  state: GameState,
  playerIndex: number,
  count: number,
  rng: Rng,
  events: GameEvent[],
): Card[] {
  const player = state.players[playerIndex]!;
  const drawn: Card[] = [];
  for (let i = 0; i < count; i++) {
    if (state.drawPile.length === 0 && reshuffleDiscard(state, rng)) {
      events.push({ type: 'reshuffled' });
    }
    const card = state.drawPile.pop();
    if (!card) break;
    player.hand.push(card);
    drawn.push(card);
  }
  if (drawn.length > 0) {
    state.unoDeclared = state.unoDeclared.filter((id) => id !== player.id);
    state.unoWindows = state.unoWindows.filter((w) => w.playerId !== player.id);
  }
  return drawn;
}

/** Reembaralha o descarte (menos o topo) como novo monte. Nunca toca nas mãos. */
function reshuffleDiscard(state: GameState, rng: Rng): boolean {
  if (state.discardPile.length <= 1) return false;
  const top = state.discardPile.pop()!;
  state.drawPile = shuffle(state.discardPile, rng);
  state.discardPile = [top];
  return true;
}

/**
 * Tira um jogador da partida (abandono). A mão volta ao monte, que é reembaralhado:
 * nenhuma carta se perde. Se sobrar menos de 2 jogadores, a partida termina sem vencedor.
 */
export function removePlayer(
  state: GameState,
  playerId: string,
  options: GameOptions = {},
): GameEvent[] {
  const rng = options.rng ?? secureRng;
  const removed = state.players.findIndex((p) => p.id === playerId);
  if (removed < 0 || state.phase !== 'playing') return [];

  const events: GameEvent[] = [{ type: 'player_removed', playerId }];
  const wasCurrent = removed === state.currentIndex;
  const nBefore = state.players.length;

  // Se ele era o remetente da compra acumulada, a devolução passa a ir ao jogador anterior da mesa.
  if (state.pending?.senderId === playerId) {
    const prev = (((removed - state.direction) % nBefore) + nBefore) % nBefore;
    state.pending.senderId = state.players[prev]!.id;
  }

  state.drawPile = shuffle([...state.drawPile, ...state.players[removed]!.hand], rng);
  state.players.splice(removed, 1);
  state.unoWindows = state.unoWindows.filter((w) => w.playerId !== playerId);
  state.unoDeclared = state.unoDeclared.filter((id) => id !== playerId);
  state.winnerQueue = state.winnerQueue.filter((id) => id !== playerId);

  if (state.players.length < MIN_PLAYERS) {
    state.phase = 'finished';
    state.winnerId = null;
    state.hasDrawn = false;
    state.pending = null;
    state.currentIndex = 0;
    events.push({ type: 'finished', winnerId: null });
    return events;
  }

  const n = state.players.length;
  if (wasCurrent) {
    // Quem vem depois do removido, no sentido atual da mesa, assume a vez.
    state.currentIndex = state.direction === 1 ? removed % n : (removed - 1 + n) % n;
    state.hasDrawn = false;
    state.turn += 1;
    events.push({ type: 'turn', playerId: currentPlayer(state).id });
  } else if (removed < state.currentIndex) {
    state.currentIndex -= 1;
  }
  confirmWin(state, events);
  return events;
}
