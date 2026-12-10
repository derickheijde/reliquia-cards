import { GAME_NAME, PRESIDENTE_NAME } from '@boteco/shared';
import type { GameId } from '@boteco/shared';

/** Jogos disponíveis para escolher numa mesa do salão. Para adicionar um jogo novo, basta incluir aqui. */
export interface GameEntry {
  id: GameId;
  name: string;
  icon: string;
  description: string;
}

export const GAMES: readonly GameEntry[] = [
  { id: 'uno', name: GAME_NAME, icon: '🃏', description: '2 a 6 jogadores · cartas, cerveja e rivalidade' },
  { id: 'presidente', name: PRESIDENTE_NAME, icon: '👑', description: '2 a 6 jogadores · cubra a mesa, suba de cargo' },
];

export const DEFAULT_GAME_ID: GameId = 'uno';

export function findGame(id: string): GameEntry | undefined {
  return GAMES.find((g) => g.id === id);
}
