/**
 * Tipos do jogo compartilhados entre motor, servidor e cliente.
 * Somente sintaxe "apagável" (sem enums): o Node executa este arquivo direto.
 */

export const COLORS = ['red', 'blue', 'green', 'yellow'] as const;
export type Color = (typeof COLORS)[number];

/** Nome da cor, no feminino ("cor vermelha"). */
export const COLOR_LABELS: Record<Color, string> = {
  red: 'vermelha',
  blue: 'azul',
  green: 'verde',
  yellow: 'amarela',
};

export type CardKind = 'number' | 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';

export interface Card {
  /** Único em toda a partida, mesmo com dois baralhos. Ex.: "d2-red-5-b". */
  id: string;
  kind: CardKind;
  /** null para coringas. */
  color: Color | null;
  /** Só para cartas numéricas (0–9). */
  value: number | null;
}

export type GamePhase = 'playing' | 'finished';

export interface GamePlayerView {
  id: string;
  handCount: number;
}

/**
 * O que UM jogador pode saber da partida: dados públicos + a própria mão.
 * Nunca contém cartas de adversários nem o conteúdo (ou ordem) do monte de compra.
 */
export interface GameView {
  you: string;
  phase: GamePhase;
  /** Na ordem da mesa (sentido horário). */
  players: GamePlayerView[];
  currentPlayerId: string;
  /** 1 = horário, -1 = anti-horário. */
  direction: 1 | -1;
  topCard: Card;
  activeColor: Color;
  drawPileCount: number;
  discardCount: number;
  hand: Card[];
  /** Cartas que podem abrir uma jogada agora (já considerando a compra pendente). */
  playableCardIds: string[];
  /** Pode comprar: uma vez por turno (ou pagar a compra acumulada), tendo ou não carta jogável. */
  canDraw: boolean;
  /** Pode passar a vez (nunca com compra acumulada: ali é preciso responder ou pagar). */
  canPass: boolean;
  /** Você já comprou neste turno (continua podendo jogar ou passar). */
  hasDrawn: boolean;
  /** Todas as cartas jogadas, da mais antiga para a mais recente (a última é o topo). */
  discardHistory: Card[];
  /** Última jogada de cartas (para o aviso "Fulano jogou N cartas"). `seq` muda a cada jogada. */
  lastPlay: { playerId: string; count: number; seq: number } | null;
  /** Compra acumulada: quem está na vez deve responder ou comprar `total` cartas. */
  pending: { total: number; senderId: string } | null;
  /** Última denúncia de UNO bem-sucedida (só para animação: quem denunciou e quem pagou). `seq` muda a cada denúncia. */
  lastReport: { reporterId: string; targetId: string; seq: number } | null;
  /** Janelas de UNO abertas: o dono aperta UNO ou qualquer outro denuncia; vale quem apertar primeiro. */
  unoWindows: { playerId: string; msLeft: number }[];
  /** Jogadas suspensas até a denúncia de UNO de um jogador sem cartas ser resolvida. */
  frozen: boolean;
  winnerId: string | null;
  turn: number;
}

export type GameAction =
  | { type: 'play'; actionId: string; cardIds: string[]; chosenColors?: Color[] }
  | { type: 'draw'; actionId: string }
  | { type: 'pass'; actionId: string }
  | { type: 'uno'; actionId: string }
  | { type: 'report'; actionId: string; targetId: string };
