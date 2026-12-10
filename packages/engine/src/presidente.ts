import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  PRES_HAND_SIZE,
  PRES_RANKS,
  PRES_SUITS,
  PRES_TARGET_POINTS,
  beats,
  canBeatWithHand,
  classifySet,
  deckCountFor,
  isBlockedHand,
  isJoker,
  isStrongestGive,
  pointsForTitle,
  rankStrength,
  strongestStrengths,
  titlesFor,
} from '@boteco/shared';
import type {
  ErrorCode,
  PCard,
  PTitle,
  PresAction,
  PresEvent,
  PresExchangeStage,
  PresPhase,
  PresPlay,
  PresSet,
  PresView,
} from '@boteco/shared';
import { secureRng, shuffle } from './cards.ts';
import type { Rng } from './cards.ts';

/**
 * Motor do Presidente — Regras do Bar: regras puras, sem rede e sem relógio.
 *
 * - `applyPresAction` valida TUDO antes de alterar o estado; uma ação rejeitada não muda nada.
 * - O estado é alterado no lugar (uma instância por sala; Node processa uma ação por vez).
 * - Ninguém passa sozinho: quem não consegue (ou não quer) cobrir precisa passar, e todos podem blefar.
 */

const MAX_REMEMBERED_ACTIONS = 200;
const MAX_LOG = 14;

/** Uma troca de cartas entre duas posições: quem está embaixo entrega as mais fortes. */
export interface PresExchange {
  /** Cu / Vice-cu: entrega as `count` cartas mais fortes. */
  poorId: string;
  /** Presidente / Vice-presidente: recebe e devolve `count` cartas quaisquer. */
  richId: string;
  count: number;
  /** O que o `poorId` entregou (as mais fortes); null enquanto não escolheu. */
  given: PCard[] | null;
  /** O que o `richId` devolveu (livre escolha); null enquanto não escolheu. */
  returned: PCard[] | null;
}

export interface PresState {
  decks: 1 | 2;
  /** Na ordem da mesa; o índice crescente segue o sentido horário. */
  playerIds: string[];
  hands: Record<string, PCard[]>;
  /** Cartas que sobraram na distribuição: ficam viradas e nunca entram no jogo. */
  stock: PCard[];
  phase: PresPhase;
  dealNo: number;
  /** Quem abriu a rodada (vaza) atual. */
  leaderId: string | null;
  turnId: string | null;
  /** Jogadas da rodada atual; a última é a que precisa ser coberta. */
  plays: PresPlay[];
  /** Quem já saiu desta rodada (passou ou não conseguiu cobrir). */
  passed: string[];
  /** Ordem em que os jogadores esvaziaram a mão nesta partida (completada ao fim dela). */
  finishOrder: string[];
  /** Cargos da última partida concluída. */
  titles: Record<string, PTitle>;
  points: Record<string, number>;
  exchanges: PresExchange[];
  /** Etapa da troca em andamento (só vale na fase 'exchange'). */
  exchangeStage: PresExchangeStage;
  winnerId: string | null;
  seq: number;
  log: PresEvent[];
  seenActionIds: string[];
}

export interface PresOptions {
  rng?: Rng;
  /** Quem abre a primeira partida (ex.: o vencedor do jogo anterior). Sem isso, sorteio. */
  firstPlayerId?: string | null;
}

export type PresResult = { ok: true } | { ok: false; code: ErrorCode; message: string };
const ok: PresResult = { ok: true };
const err = (code: ErrorCode, message: string): PresResult => ({ ok: false, code, message });

// ------------------------------------------------------------------ baralho

/** Um baralho completo: 52 cartas + 2 coringas, com ids únicos prefixados pelo número do baralho. */
export function buildPresDeck(deckIndex: number): PCard[] {
  const d = `p${deckIndex}`;
  const cards: PCard[] = [];
  for (const suit of PRES_SUITS) {
    for (const rank of PRES_RANKS) cards.push({ id: `${d}-${suit}-${rank}`, rank, suit });
  }
  cards.push({ id: `${d}-joker-a`, rank: null, suit: null });
  cards.push({ id: `${d}-joker-b`, rank: null, suit: null });
  return cards;
}

export function buildPresDecks(count: 1 | 2): PCard[] {
  const all: PCard[] = [];
  for (let i = 1; i <= count; i++) all.push(...buildPresDeck(i));
  return all;
}

// ------------------------------------------------------------------ criação

export function createPresidente(playerIds: readonly string[], options: PresOptions = {}): PresState {
  const rng = options.rng ?? secureRng;
  if (playerIds.length < MIN_PLAYERS || playerIds.length > MAX_PLAYERS) {
    throw new Error(`O Presidente precisa de ${MIN_PLAYERS} a ${MAX_PLAYERS} jogadores.`);
  }
  if (new Set(playerIds).size !== playerIds.length) throw new Error('Ids de jogador repetidos.');

  const state: PresState = {
    decks: deckCountFor(playerIds.length),
    playerIds: [...playerIds],
    hands: {},
    stock: [],
    phase: 'playing',
    dealNo: 0,
    leaderId: null,
    turnId: null,
    plays: [],
    passed: [],
    finishOrder: [],
    titles: {},
    points: Object.fromEntries(playerIds.map((id) => [id, 0])),
    exchanges: [],
    exchangeStage: 'give',
    winnerId: null,
    seq: 0,
    log: [],
    seenActionIds: [],
  };
  const first =
    options.firstPlayerId && playerIds.includes(options.firstPlayerId)
      ? options.firstPlayerId
      : playerIds[Math.floor(rng() * playerIds.length)]!;
  deal(state, rng);
  beginTrick(state, first);
  return state;
}

/** Embaralha e distribui 11 cartas a cada jogador, uma a uma. O resto fica virado, fora do jogo. */
function deal(state: PresState, rng: Rng): void {
  const deck = shuffle(buildPresDecks(state.decks), rng);
  state.hands = Object.fromEntries(state.playerIds.map((id) => [id, [] as PCard[]]));
  for (let round = 0; round < PRES_HAND_SIZE; round++) {
    for (const id of state.playerIds) state.hands[id]!.push(deck.pop()!);
  }
  state.stock = deck;
  state.plays = [];
  state.passed = [];
  state.finishOrder = [];
  state.exchanges = [];
  state.winnerId = null;
  state.dealNo++;
  log(state, { type: 'deal' });
}

function log(state: PresState, e: Omit<PresEvent, 'seq'>): void {
  state.seq++;
  state.log.push({ seq: state.seq, ...e });
  if (state.log.length > MAX_LOG) state.log.shift();
}

// ------------------------------------------------------------------ consultas

const handOf = (state: PresState, id: string): PCard[] => state.hands[id] ?? [];

export function topSet(state: PresState): PresSet | null {
  const last = state.plays[state.plays.length - 1];
  return last ? { rank: last.rank, count: last.count } : null;
}

function holderId(state: PresState): string | null {
  return state.plays[state.plays.length - 1]?.playerId ?? null;
}

/** Jogadores que ainda têm cartas na mão. */
function withCards(state: PresState): string[] {
  return state.playerIds.filter((id) => handOf(state, id).length > 0);
}

/** A partida acaba quando sobra no máximo um jogador com cartas, ou só restam mãos de coringas. */
function handIsOver(state: PresState): boolean {
  const active = withCards(state);
  return active.length <= 1 || active.every((id) => isBlockedHand(handOf(state, id)));
}

/** Próximo jogador (sentido horário) depois de `fromId`, entre os que satisfazem `ok`. */
function nextAfter(state: PresState, fromId: string, accept: (id: string) => boolean): string | null {
  const n = state.playerIds.length;
  const start = state.playerIds.indexOf(fromId);
  for (let k = 1; k <= n; k++) {
    const id = state.playerIds[(start + k) % n]!;
    if (accept(id)) return id;
  }
  return null;
}

const canLead = (state: PresState, id: string): boolean => canBeatWithHand(handOf(state, id), null);

// ------------------------------------------------------------------ fluxo da rodada

/** Começa uma rodada nova com `leaderId` abrindo (ou, se ele não puder, o próximo que puder). */
function beginTrick(state: PresState, leaderId: string): void {
  state.phase = 'playing';
  state.plays = [];
  state.passed = [];
  const leader = (canLead(state, leaderId) ? leaderId : nextAfter(state, leaderId, (id) => canLead(state, id))) ?? leaderId;
  state.leaderId = leader;
  state.turnId = leader;
}

function endTrick(state: PresState, winnerId: string): void {
  log(state, { type: 'trick', playerId: winnerId });
  beginTrick(state, winnerId);
}

/**
 * Depois de uma jogada ou passe de `fromId`: a vez vai para o próximo jogador (sentido horário) que
 * ainda não saiu da rodada. NINGUÉM passa automaticamente: mesmo sem carta para cobrir, o jogador
 * precisa clicar em "Passar" (assim ninguém descobre se ele tinha ou não uma jogada, e dá para blefar).
 * Quando todos os outros já passaram, quem fez a última jogada ganha a rodada.
 */
function advance(state: PresState, fromId: string): void {
  const holder = holderId(state);
  if (!holder) return;
  const n = state.playerIds.length;
  const start = state.playerIds.indexOf(fromId);
  for (let k = 1; k <= n; k++) {
    const id = state.playerIds[(start + k) % n]!;
    if (id === holder || state.passed.includes(id) || handOf(state, id).length === 0) continue;
    state.turnId = id;
    return;
  }
  endTrick(state, holder);
}

function afterAction(state: PresState, actorId: string): void {
  if (handIsOver(state)) {
    endHand(state);
    return;
  }
  // O 2 (ou um conjunto de 2, com coringas) é o mais forte do jogo: ninguém cobre, então a rodada
  // termina na hora e quem o jogou abre a próxima. Nos outros valores, todos ainda precisam passar.
  const last = state.plays[state.plays.length - 1];
  if (last && last.rank === '2') {
    endTrick(state, last.playerId);
    return;
  }
  advance(state, actorId);
}

// ------------------------------------------------------------------ fim da partida

function endHand(state: PresState): void {
  const rest = state.playerIds
    .map((id, seat) => ({ id, seat, n: handOf(state, id).length }))
    .filter((p) => !state.finishOrder.includes(p.id))
    .sort((a, b) => a.n - b.n || a.seat - b.seat)
    .map((p) => p.id);
  const order = [...state.finishOrder, ...rest];
  state.finishOrder = order;

  const titles = titlesFor(order.length);
  state.titles = {};
  order.forEach((id, i) => {
    const title = titles[i]!;
    state.titles[id] = title;
    state.points[id] = (state.points[id] ?? 0) + pointsForTitle(title);
  });

  state.plays = [];
  state.passed = [];
  state.turnId = null;
  state.leaderId = null;
  log(state, { type: 'hand' });

  // Fim de jogo: 11 pontos ou mais. O maior placar vence (empate: quem chegou melhor nesta partida).
  const reached = state.playerIds.filter((id) => (state.points[id] ?? 0) >= PRES_TARGET_POINTS);
  if (reached.length > 0) {
    reached.sort((a, b) => (state.points[b]! - state.points[a]!) || order.indexOf(a) - order.indexOf(b));
    state.winnerId = reached[0]!;
    state.phase = 'gameOver';
    log(state, { type: 'game', playerId: state.winnerId });
  } else {
    state.phase = 'handOver';
  }
}

// ------------------------------------------------------------------ ações

function takeCards(hand: PCard[], ids: readonly string[]): PCard[] | null {
  if (!Array.isArray(ids) || ids.length === 0 || new Set(ids).size !== ids.length) return null;
  const picked: PCard[] = [];
  for (const id of ids) {
    if (typeof id !== 'string') return null;
    const card = hand.find((c) => c.id === id);
    if (!card) return null;
    picked.push(card);
  }
  return picked;
}

function removeFromHand(hand: PCard[], cards: readonly PCard[]): void {
  const gone = new Set(cards.map((c) => c.id));
  for (let i = hand.length - 1; i >= 0; i--) if (gone.has(hand[i]!.id)) hand.splice(i, 1);
}

function doPlay(state: PresState, playerId: string, cardIds: readonly string[]): PresResult {
  if (state.turnId !== playerId) return err('NOT_YOUR_TURN', 'Não é a sua vez.');
  const hand = handOf(state, playerId);
  const cards = takeCards(hand, cardIds);
  if (!cards) return err('CARD_NOT_IN_HAND', 'Essas cartas não estão na sua mão.');

  const set = classifySet(cards);
  if (!set) {
    return err(
      'INVALID_PLAY',
      cards.every(isJoker)
        ? 'Coringa não joga sozinho: combine com outras cartas.'
        : 'Jogue cartas do mesmo valor (coringas completam o conjunto).',
    );
  }
  const top = topSet(state);
  if (top && set.count !== top.count) {
    return err('INVALID_PLAY', `Jogue ${top.count === 1 ? 'uma carta' : `${top.count} cartas`}, como a da mesa.`);
  }
  if (!beats(set, top)) {
    return err('INVALID_PLAY', 'A jogada precisa ter valor MAIOR que o da mesa (igual não cobre).');
  }

  removeFromHand(hand, cards);
  state.plays.push({ playerId, cards: [...cards], rank: set.rank, count: set.count });
  log(state, { type: 'play', playerId, count: set.count, rank: set.rank });
  if (hand.length === 0) {
    state.finishOrder.push(playerId);
    log(state, { type: 'out', playerId });
  }
  afterAction(state, playerId);
  return ok;
}

function doPass(state: PresState, playerId: string): PresResult {
  if (state.turnId !== playerId) return err('NOT_YOUR_TURN', 'Não é a sua vez.');
  if (state.plays.length === 0) return err('CANNOT_PASS', 'Quem abre a rodada precisa jogar.');
  state.passed.push(playerId);
  log(state, { type: 'pass', playerId });
  advance(state, playerId);
  return ok;
}

/**
 * Entrega de cartas na troca. Etapa 1 (`give`): Cu/Vice-cu entregam as cartas MAIS FORTES (o jogo só
 * aceita se forem de fato as mais fortes; coringas não contam). Etapa 2 (`return`): Presidente e
 * Vice-presidente devolvem cartas quaisquer.
 */
function doGive(state: PresState, playerId: string, cardIds: readonly string[]): PresResult {
  const stage = state.exchangeStage;
  const entry =
    stage === 'give'
      ? state.exchanges.find((e) => e.poorId === playerId && e.given === null)
      : state.exchanges.find((e) => e.richId === playerId && e.returned === null);
  if (!entry) {
    return err('WRONG_STATE', stage === 'give' ? 'Você não precisa entregar cartas agora.' : 'Você não precisa devolver cartas agora.');
  }
  const hand = handOf(state, playerId);
  const cards = takeCards(hand, cardIds);
  if (!cards) return err('CARD_NOT_IN_HAND', 'Essas cartas não estão na sua mão.');
  const verb = stage === 'give' ? 'Entregue' : 'Devolva';
  if (cards.length !== entry.count) {
    return err('INVALID_PLAY', `${verb} exatamente ${entry.count} ${entry.count === 1 ? 'carta' : 'cartas'}.`);
  }

  if (stage === 'give') {
    if (!isStrongestGive(hand, cards, entry.count)) {
      return err(
        'INVALID_PLAY',
        `Entregue ${entry.count === 1 ? 'a sua carta mais forte' : `as suas ${entry.count} cartas mais fortes`} (coringas não contam).`,
      );
    }
    removeFromHand(hand, cards);
    handOf(state, entry.richId).push(...cards);
    entry.given = [...cards];
    if (state.exchanges.every((e) => e.given !== null)) {
      state.exchangeStage = 'return';
      log(state, { type: 'exchange' });
    }
    return ok;
  }

  removeFromHand(hand, cards);
  handOf(state, entry.poorId).push(...cards);
  entry.returned = [...cards];
  if (state.exchanges.every((e) => e.returned !== null)) {
    log(state, { type: 'exchange' });
    // O Presidente é sempre o primeiro da lista de trocas e abre a partida.
    beginTrick(state, state.exchanges[0]?.richId ?? state.playerIds[0]!);
  }
  return ok;
}

/** As `count` cartas REAIS mais fortes da mão (coringas não contam). Serve para conferir e para testes. */
export function strongestCards(hand: readonly PCard[], count: number): PCard[] {
  const want = strongestStrengths(hand, count);
  const left = [...want];
  const picked: PCard[] = [];
  for (const c of [...hand].filter((x) => x.rank !== null).sort((a, b) => a.id.localeCompare(b.id))) {
    const i = left.indexOf(rankStrength(c.rank!));
    if (i >= 0) {
      picked.push(c);
      left.splice(i, 1);
    }
  }
  return picked;
}

function doNext(state: PresState, rng: Rng): PresResult {
  const order = state.finishOrder;
  const n = order.length;
  deal(state, rng);
  state.finishOrder = [];

  // Trocas: o último entrega as 2 mais fortes ao primeiro; com 4+, penúltimo e segundo trocam 1.
  const pairs: Array<{ poor: string; rich: string; count: number }> = [];
  if (n >= 2) pairs.push({ poor: order[n - 1]!, rich: order[0]!, count: 2 });
  if (n >= 4) pairs.push({ poor: order[n - 2]!, rich: order[1]!, count: 1 });
  for (const pair of pairs) {
    state.exchanges.push({ poorId: pair.poor, richId: pair.rich, count: pair.count, given: null, returned: null });
  }
  state.exchangeStage = 'give';
  log(state, { type: 'exchange' });
  state.phase = 'exchange';
  state.turnId = null;
  state.leaderId = null;
  return ok;
}

export function applyPresAction(
  state: PresState,
  playerId: string,
  action: PresAction,
  options: { rng?: Rng } = {},
): PresResult {
  const rng = options.rng ?? secureRng;
  if (
    !action ||
    typeof action.actionId !== 'string' ||
    action.actionId.length === 0 ||
    action.actionId.length > 64
  ) {
    return err('INVALID_INPUT', 'Ação inválida.');
  }
  if (state.phase === 'gameOver') return err('GAME_NOT_ACTIVE', 'O jogo terminou.');
  if (state.seenActionIds.includes(action.actionId)) {
    return err('DUPLICATE_ACTION', 'Esta ação já foi processada.');
  }
  if (!state.playerIds.includes(playerId)) return err('INVALID_INPUT', 'Você não está nesta partida.');

  let result: PresResult;
  switch (action.type) {
    case 'play':
      if (state.phase !== 'playing') return err('WRONG_STATE', 'Ainda não dá para jogar cartas.');
      result = doPlay(state, playerId, action.cardIds);
      break;
    case 'pass':
      if (state.phase !== 'playing') return err('WRONG_STATE', 'Ainda não dá para passar.');
      result = doPass(state, playerId);
      break;
    case 'give':
      if (state.phase !== 'exchange') return err('WRONG_STATE', 'Não há troca de cartas agora.');
      result = doGive(state, playerId, action.cardIds);
      break;
    case 'next':
      if (state.phase !== 'handOver') return err('WRONG_STATE', 'A partida ainda não terminou.');
      result = doNext(state, rng);
      break;
    default:
      return err('INVALID_INPUT', 'Ação desconhecida.');
  }

  if (result.ok) {
    state.seenActionIds.push(action.actionId);
    if (state.seenActionIds.length > MAX_REMEMBERED_ACTIONS) state.seenActionIds.shift();
  }
  return result;
}

// ------------------------------------------------------------------ saída de jogador

/**
 * Tira um jogador (saiu ou foi removido). As cartas dele saem do jogo. A rodada em andamento
 * recomeça com o próximo jogador; com menos de 2 jogadores o jogo termina.
 */
export function removePresPlayer(state: PresState, playerId: string): void {
  const seat = state.playerIds.indexOf(playerId);
  if (seat < 0) return;
  const wasHolderOrTurn = state.turnId === playerId || holderId(state) === playerId;

  state.playerIds.splice(seat, 1);
  delete state.hands[playerId];
  state.finishOrder = state.finishOrder.filter((id) => id !== playerId);
  state.passed = state.passed.filter((id) => id !== playerId);
  state.plays = state.plays.filter((p) => p.playerId !== playerId);
  delete state.titles[playerId];
  state.exchanges = state.exchanges.filter((e) => e.poorId !== playerId && e.richId !== playerId);
  if (state.phase === 'gameOver') return;
  if (state.playerIds.length < MIN_PLAYERS) {
    state.winnerId = state.playerIds[0] ?? null;
    state.phase = 'gameOver';
    state.turnId = null;
    state.leaderId = null;
    return;
  }

  if (state.phase === 'exchange') {
    // A troca em andamento é cancelada: cada um segue com as cartas que tem.
    state.exchanges = [];
    beginTrick(state, state.playerIds[0]!);
    return;
  }

  if (state.phase !== 'playing') return;
  if (handIsOver(state)) {
    endHand(state);
    return;
  }
  if (wasHolderOrTurn) {
    // A jogada a cobrir ou a vez eram dele: a rodada recomeça com quem ocupa o assento seguinte.
    beginTrick(state, state.playerIds[seat % state.playerIds.length]!);
  }
}

// ------------------------------------------------------------------ visão

/** O que UM jogador pode saber: dados públicos + a própria mão. Nunca as mãos dos outros. */
export function getPresView(state: PresState, playerId: string): PresView | null {
  if (!state.playerIds.includes(playerId)) return null;
  const myTurn = state.phase === 'playing' && state.turnId === playerId;
  let exchange: PresView['exchange'] = null;
  if (state.phase === 'exchange') {
    const stage = state.exchangeStage;
    const waitingFor =
      stage === 'give'
        ? state.exchanges.filter((e) => e.given === null).map((e) => e.poorId)
        : state.exchanges.filter((e) => e.returned === null).map((e) => e.richId);
    const mineToGive =
      stage === 'give'
        ? state.exchanges.find((e) => e.poorId === playerId && e.given === null)
        : state.exchanges.find((e) => e.richId === playerId && e.returned === null);
    const gave: PCard[] = [];
    const received: PCard[] = [];
    for (const e of state.exchanges) {
      if (e.poorId === playerId) {
        gave.push(...(e.given ?? []));
        received.push(...(e.returned ?? []));
      }
      if (e.richId === playerId) {
        received.push(...(e.given ?? []));
        gave.push(...(e.returned ?? []));
      }
    }
    exchange = {
      stage,
      youGive: mineToGive
        ? {
            toId: stage === 'give' ? mineToGive.richId : mineToGive.poorId,
            count: mineToGive.count,
            strongest: stage === 'give',
          }
        : null,
      gave,
      received,
      waitingFor,
    };
  }

  return {
    you: playerId,
    phase: state.phase,
    dealNo: state.dealNo,
    target: PRES_TARGET_POINTS,
    players: state.playerIds.map((id) => ({
      id,
      handCount: handOf(state, id).length,
      title: state.titles[id] ?? null,
      points: state.points[id] ?? 0,
      passed: state.passed.includes(id),
      place: state.finishOrder.includes(id) ? state.finishOrder.indexOf(id) + 1 : null,
    })),
    turnId: state.turnId,
    leaderId: state.leaderId,
    table: state.plays.map((p) => ({ ...p, cards: [...p.cards] })),
    hand: [...handOf(state, playerId)],
    canPlay: myTurn,
    canPass: myTurn && state.plays.length > 0,
    exchange,
    finishOrder: [...state.finishOrder],
    winnerId: state.winnerId,
    stockCount: state.stock.length,
    log: state.log.map((e) => ({ ...e })),
    seq: state.seq,
  };
}
