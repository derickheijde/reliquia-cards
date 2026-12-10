import type { MediaItem, MediaState } from '@boteco/shared';

/** Diferença entre o relógio do servidor e o nosso (ms): servidor ≈ Date.now() + resultado. */
export function clockSkew(state: MediaState, localNow: number): number {
  return state.now - localNow;
}

/** Quantos segundos o item atual já tocou (pelo relógio do servidor). Nunca negativo. */
export function elapsedSeconds(state: MediaState, localNow: number): number {
  const serverNow = localNow + clockSkew(state, localNow);
  return Math.max(0, Math.floor((serverNow - state.startedAt) / 1000));
}

/** Início do vídeo para quem entra no meio: ignora atrasos pequenos de rede. */
export function startOffset(state: MediaState, item: MediaItem, localNow: number): number {
  if (item.kind !== 'video') return 0; // playlists começam do início (sincronia aproximada)
  const s = elapsedSeconds(state, localNow);
  return s > 3 ? s : 0;
}

/** O que o player deve fazer ao receber um estado novo. */
export type PlayerPlan =
  | { type: 'none' }
  | { type: 'stop' }
  | { type: 'load'; item: MediaItem; start: number };

export function planFor(prevUid: number | null, state: MediaState, localNow: number): PlayerPlan {
  const cur = state.queue[0];
  if (!cur) return prevUid === null ? { type: 'none' } : { type: 'stop' };
  if (cur.uid === prevUid) return { type: 'none' };
  return { type: 'load', item: cur, start: startOffset(state, cur, localNow) };
}

/** Miniatura do YouTube para um vídeo (playlists não têm: mostram um ícone). */
export function thumbUrl(item: MediaItem): string | null {
  return item.kind === 'video' ? `https://i.ytimg.com/vi/${item.ref}/mqdefault.jpg` : null;
}
