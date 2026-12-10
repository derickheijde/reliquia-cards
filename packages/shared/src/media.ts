/**
 * "BarTube": fila de vídeos compartilhada da sala. Tipos e leitura de links (puro).
 * Sintaxe "apagável" (sem enums): o Node executa este arquivo direto.
 */

export type MediaKind = 'video' | 'playlist';

/** Referência a algo do YouTube: um vídeo ou uma playlist inteira. */
export interface MediaRef {
  kind: MediaKind;
  /** ID do vídeo (11 caracteres) ou da playlist. */
  ref: string;
}

export interface MediaItem extends MediaRef {
  /** Número único e crescente dentro da sala (identifica este item na fila). */
  uid: number;
  /** Título (pode chegar depois da inclusão; até lá, vazio). */
  title: string;
  /** Quem colocou na fila. */
  addedBy: string;
}

/** Estado público e único da sala: o primeiro da fila é o que está tocando. */
export interface MediaState {
  queue: MediaItem[];
  /** Hora do servidor (ms) em que o primeiro item começou. */
  startedAt: number;
  /** Hora do servidor (ms) quando este estado foi enviado (para corrigir o relógio de cada um). */
  now: number;
  /** Muda a cada alteração. */
  seq: number;
}

export const MEDIA_QUEUE_MAX = 25;
export const MEDIA_LINK_MAX = 300;
/** Tempo mínimo entre duas ações de fila do mesmo jogador. */
export const MEDIA_COOLDOWN_MS = 700;

const HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const LIST_ID = /^[A-Za-z0-9_-]{13,64}$/;

/**
 * Lê um link do YouTube. Vídeo (watch, youtu.be, shorts, embed, live) ou playlist (`/playlist?list=`).
 * Um link de vídeo que também traz `list=` vale como vídeo único (como nos bots de música).
 * Devolve null para qualquer outra coisa.
 */
export function parseMediaLink(raw: unknown): MediaRef | null {
  if (typeof raw !== 'string') return null;
  let text = raw.trim();
  if (text.length === 0 || text.length > MEDIA_LINK_MAX || /\s/.test(text)) return null;
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;

  const parts = url.pathname.split('/').filter(Boolean);
  const video = (id: string | null | undefined): MediaRef | null => (id && VIDEO_ID.test(id) ? { kind: 'video', ref: id } : null);

  if (host.endsWith('youtu.be')) return video(parts[0]);
  const first = parts[0];
  if (first === 'watch') {
    const v = video(url.searchParams.get('v'));
    if (v) return v;
    const list = url.searchParams.get('list');
    return list && LIST_ID.test(list) ? { kind: 'playlist', ref: list } : null;
  }
  if (first === 'playlist') {
    const list = url.searchParams.get('list');
    return list && LIST_ID.test(list) ? { kind: 'playlist', ref: list } : null;
  }
  if (first === 'shorts' || first === 'embed' || first === 'live' || first === 'v') return video(parts[1]);
  return null;
}

/** Texto curto para listas: o título, ou algo genérico enquanto ele não chega. */
export function mediaLabel(item: MediaItem): string {
  if (item.title) return item.title;
  return item.kind === 'playlist' ? 'Playlist' : `Vídeo ${item.ref.slice(0, 4)}…`;
}
