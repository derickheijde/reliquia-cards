/** Carregador mínimo da API de player do YouTube (IFrame API), só quando alguém usa o BarTube. */

export interface YTPlayer {
  loadVideoById(arg: { videoId: string; startSeconds?: number }): void;
  loadPlaylist(arg: { list: string; listType: 'playlist'; index?: number }): void;
  playVideo(): void;
  stopVideo(): void;
  nextVideo(): void;
  mute(): void;
  unMute(): void;
  getPlayerState(): number;
  getPlaylist(): string[] | null;
  getPlaylistIndex(): number;
  destroy(): void;
}

export interface YTNamespace {
  Player: new (
    el: HTMLElement,
    opts: {
      width: string;
      height: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady: () => void;
        onStateChange: (e: { data: number }) => void;
        onError: (e: { data: number }) => void;
      };
    },
  ) => YTPlayer;
}

/** Códigos de estado do player. */
export const YT_ENDED = 0;
export const YT_PLAYING = 1;
export const YT_BUFFERING = 3;

let pending: Promise<YTNamespace> | null = null;

export function loadYouTube(): Promise<YTNamespace> {
  const w = window as unknown as { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void };
  if (w.YT?.Player) return Promise.resolve(w.YT);
  if (pending) return pending;
  pending = new Promise<YTNamespace>((resolve, reject) => {
    const prev = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      prev?.();
      if (w.YT?.Player) resolve(w.YT);
      else reject(new Error('API do YouTube indisponível'));
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => {
      pending = null;
      reject(new Error('Não foi possível carregar o YouTube'));
    };
    document.head.appendChild(s);
  });
  return pending;
}
