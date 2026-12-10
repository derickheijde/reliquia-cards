/**
 * Presidente — Regras do Bar: tipos e regras puras compartilhadas entre motor, servidor e cliente.
 * Somente sintaxe "apagável" (sem enums): o Node executa este arquivo direto.
 */

export const PRESIDENTE_NAME = 'Presidente — Regras do Bar';

/** Cartas na mão de cada jogador no começo de cada partida. */
export const PRES_HAND_SIZE = 11;
/** O jogo termina quando alguém chega a esta pontuação. */
export const PRES_TARGET_POINTS = 11;

/** Do mais fraco ao mais forte (o 2 é o mais forte). Os naipes não contam. */
export const PRES_RANKS = ['3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A', '2'] as const;
export type PRank = (typeof PRES_RANKS)[number];

export const PRES_SUITS = ['clubs', 'diamonds', 'hearts', 'spades'] as const;
export type PSuit = (typeof PRES_SUITS)[number];

export const SUIT_SYMBOL: Record<PSuit, string> = {
  clubs: '♣',
  diamonds: '♦',
  hearts: '♥',
  spades: '♠',
};
export const SUIT_LABEL: Record<PSuit, string> = {
  clubs: 'paus',
  diamonds: 'ouros',
  hearts: 'copas',
  spades: 'espadas',
};

/** Carta do Presidente. Coringa: `rank` e `suit` são null. */
export interface PCard {
  /** Único em toda a partida, mesmo com dois baralhos. Ex.: "p2-hearts-10", "p1-joker-a". */
  id: string;
  rank: PRank | null;
  suit: PSuit | null;
}

export const isJoker = (c: PCard): boolean => c.rank === null;

export function rankStrength(rank: PRank): number {
  return PRES_RANKS.indexOf(rank);
}

/** Cargo conquistado ao fim de uma partida. */
export type PTitle = 'presidente' | 'vice-presidente' | 'povo' | 'vice-cu' | 'cu';

export const TITLE_LABELS: Record<PTitle, string> = {
  presidente: 'Presidente',
  'vice-presidente': 'Vice-presidente',
  povo: 'Povo',
  'vice-cu': 'Vice-cu',
  cu: 'Cu',
};

/** Cargos por ordem de chegada, para N jogadores. */
export function titlesFor(playerCount: number): PTitle[] {
  switch (playerCount) {
    case 0:
    case 1:
      return playerCount === 1 ? ['presidente'] : [];
    case 2:
      return ['presidente', 'cu'];
    case 3:
      return ['presidente', 'povo', 'cu'];
    default: {
      const middle = Math.max(0, playerCount - 4);
      return ['presidente', 'vice-presidente', ...Array<PTitle>(middle).fill('povo'), 'vice-cu', 'cu'];
    }
  }
}

/** Pontos de cada cargo: presidente 2; vice-presidente 1 (só existe com 4 ou mais jogadores). */
export function pointsForTitle(title: PTitle): number {
  if (title === 'presidente') return 2;
  if (title === 'vice-presidente') return 1;
  return 0;
}

// ------------------------------------------------------------------ conjuntos de cartas

/** Valor e quantidade de um conjunto válido (cartas reais de mesmo valor + coringas). */
export interface PresSet {
  rank: PRank;
  count: number;
}

/**
 * Um conjunto é válido quando tem ao menos uma carta real e todas as cartas reais têm o mesmo
 * valor; coringas completam o conjunto e assumem esse valor. Coringa sozinho (ou só coringas) não vale.
 */
export function classifySet(cards: readonly PCard[]): PresSet | null {
  if (cards.length === 0) return null;
  let rank: PRank | null = null;
  for (const c of cards) {
    if (c.rank === null) continue;
    if (rank === null) rank = c.rank;
    else if (rank !== c.rank) return null;
  }
  return rank === null ? null : { rank, count: cards.length };
}

/** `set` cobre `top`? Mesma quantidade e valor ESTRITAMENTE maior. Mesa vazia: qualquer conjunto válido. */
export function beats(set: PresSet, top: PresSet | null): boolean {
  if (top === null) return true;
  return set.count === top.count && rankStrength(set.rank) > rankStrength(top.rank);
}

/** Dá para cobrir `top` com esta mão? (Mesa vazia: dá se houver ao menos uma carta real.) */
export function canBeatWithHand(hand: readonly PCard[], top: PresSet | null): boolean {
  const real = new Map<PRank, number>();
  let jokers = 0;
  for (const c of hand) {
    if (c.rank === null) jokers++;
    else real.set(c.rank, (real.get(c.rank) ?? 0) + 1);
  }
  if (top === null) return real.size > 0;
  for (const [rank, n] of real) {
    if (rankStrength(rank) > rankStrength(top.rank) && n + jokers >= top.count) return true;
  }
  return false;
}

/** Só coringas na mão: não dá para jogar nada (coringa não joga sozinho). */
export function isBlockedHand(hand: readonly PCard[]): boolean {
  return hand.length > 0 && hand.every(isJoker);
}

/** Texto curto de um conjunto: "3 × 7", "1 × Q". */
export function describeSet(set: PresSet): string {
  return `${set.count === 1 ? 'uma carta' : `${set.count} cartas`} de ${set.rank}`;
}

// ------------------------------------------------------------------ visão e ações

export type PresPhase = 'exchange' | 'playing' | 'handOver' | 'gameOver';

export interface PresPlay {
  playerId: string;
  /** Cartas jogadas (públicas). Coringas ficam como estão. */
  cards: PCard[];
  rank: PRank;
  count: number;
}

export interface PresPlayerView {
  id: string;
  handCount: number;
  /** Cargo da última partida concluída (null antes da primeira). */
  title: PTitle | null;
  points: number;
  /** Já passou (ou não conseguiu cobrir) nesta rodada. */
  passed: boolean;
  /** Posição em que esvaziou a mão nesta partida (1 = primeiro), ou null se ainda tem cartas. */
  place: number | null;
}

export type PresEventType = 'deal' | 'exchange' | 'play' | 'pass' | 'autopass' | 'trick' | 'out' | 'hand' | 'game';

export interface PresEvent {
  seq: number;
  type: PresEventType;
  playerId?: string;
  count?: number;
  rank?: PRank;
}

/**
 * A troca tem duas etapas, nesta ordem:
 * 1. `give`: Cu (2 cartas) e Vice-cu (1 carta) entregam as suas cartas MAIS FORTES (coringas não contam);
 * 2. `return`: Presidente (2) e Vice-presidente (1) devolvem cartas quaisquer, à livre escolha.
 */
export type PresExchangeStage = 'give' | 'return';

export interface PresExchangeView {
  stage: PresExchangeStage;
  /** Você precisa entregar `count` cartas agora (`strongest`: só valem as mais fortes). */
  youGive: { toId: string; count: number; strongest: boolean } | null;
  /** Cartas que você já entregou nesta troca (vazio enquanto não entregou). */
  gave: PCard[];
  /** Cartas que você recebeu nesta troca. */
  received: PCard[];
  /** Jogadores que ainda precisam entregar/devolver nesta etapa. */
  waitingFor: string[];
}

export interface PresView {
  you: string;
  phase: PresPhase;
  dealNo: number;
  target: number;
  /** Na ordem da mesa (sentido horário). */
  players: PresPlayerView[];
  turnId: string | null;
  /** Quem abriu a rodada atual. */
  leaderId: string | null;
  /** Jogadas da rodada atual; a última é a que precisa ser coberta. */
  table: PresPlay[];
  hand: PCard[];
  canPlay: boolean;
  canPass: boolean;
  exchange: PresExchangeView | null;
  finishOrder: string[];
  winnerId: string | null;
  stockCount: number;
  log: PresEvent[];
  seq: number;
}

export type PresAction =
  | { type: 'play'; actionId: string; cardIds: string[] }
  | { type: 'pass'; actionId: string }
  | { type: 'give'; actionId: string; cardIds: string[] }
  | { type: 'next'; actionId: string };

// ------------------------------------------------------------------ troca de cartas

/** Forças (em ordem decrescente) das `count` cartas reais mais fortes da mão. Coringas não contam. */
export function strongestStrengths(hand: readonly PCard[], count: number): number[] {
  return hand
    .filter((c): c is PCard & { rank: PRank } => c.rank !== null)
    .map((c) => rankStrength(c.rank))
    .sort((a, b) => b - a)
    .slice(0, count);
}

/**
 * `cards` (da `hand`) são de fato as `count` cartas mais fortes? Vale qualquer escolha entre cartas
 * de mesmo valor (o naipe não importa). Coringas nunca valem aqui: não contam como cartas fortes.
 */
export function isStrongestGive(hand: readonly PCard[], cards: readonly PCard[], count: number): boolean {
  if (cards.length !== count || cards.some((c) => c.rank === null)) return false;
  const want = strongestStrengths(hand, count);
  if (want.length !== count) return false;
  const got = cards.map((c) => rankStrength(c.rank!)).sort((a, b) => b - a);
  return got.every((v, i) => v === want[i]);
}
