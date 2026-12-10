import { MEDIA_COOLDOWN_MS, MEDIA_QUEUE_MAX, parseMediaLink } from '@boteco/shared';
import type { ErrorCode, MediaItem, MediaState } from '@boteco/shared';

type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; message: string };
const fail = (code: ErrorCode, message: string): { ok: false; code: ErrorCode; message: string } => ({ ok: false, code, message });

interface RoomMedia {
  queue: MediaItem[];
  startedAt: number;
  seq: number;
  nextUid: number;
  /** Última ação de fila de cada jogador (limite de velocidade). */
  last: Map<string, number>;
}

export interface MediaOptions {
  now?: () => number;
  /** Busca o título de um link (pode demorar ou falhar: o jogo não depende disso). */
  fetchTitle?: (item: MediaItem) => Promise<string | null>;
}

/**
 * Fila de vídeos de cada sala. Mora só na memória do servidor e é única: o primeiro da fila é o que
 * está tocando e cada cliente toca o mesmo item no mesmo ponto (calculado pela hora do servidor).
 */
export class MediaManager {
  private rooms = new Map<string, RoomMedia>();
  private now: () => number;
  private fetchTitle: (item: MediaItem) => Promise<string | null>;
  /** Chamado quando o estado muda depois (ex.: o título chegou). */
  onChange: ((code: string, state: MediaState) => void) | null = null;

  constructor(opts: MediaOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.fetchTitle = opts.fetchTitle ?? (async () => null);
  }

  private room(code: string): RoomMedia {
    let r = this.rooms.get(code);
    if (!r) {
      r = { queue: [], startedAt: 0, seq: 0, nextUid: 1, last: new Map() };
      this.rooms.set(code, r);
    }
    return r;
  }

  state(code: string): MediaState {
    const r = this.rooms.get(code);
    return { queue: r ? r.queue.map((i) => ({ ...i })) : [], startedAt: r?.startedAt ?? 0, now: this.now(), seq: r?.seq ?? 0 };
  }

  private touch(r: RoomMedia): void {
    r.seq += 1;
    if (r.queue.length > 0 && r.startedAt === 0) r.startedAt = this.now();
  }

  private throttled(r: RoomMedia, playerId: string): boolean {
    const t = this.now();
    const last = r.last.get(playerId) ?? -Infinity;
    if (t - last < MEDIA_COOLDOWN_MS) return true;
    r.last.set(playerId, t);
    return false;
  }

  /** Coloca no fim da fila (e começa a tocar se não havia nada). */
  add(code: string, playerId: string, nickname: string, url: unknown): Result<MediaState> {
    const ref = parseMediaLink(url);
    if (!ref) return fail('INVALID_LINK', 'Não entendi esse link. Cole um vídeo ou uma playlist do YouTube.');
    const r = this.room(code);
    if (this.throttled(r, playerId)) return fail('RATE_LIMITED', 'Calma! Espere um instante para mexer na fila de novo.');
    if (r.queue.length >= MEDIA_QUEUE_MAX) return fail('QUEUE_FULL', `A fila está cheia (${MEDIA_QUEUE_MAX}).`);
    const item: MediaItem = { uid: r.nextUid++, kind: ref.kind, ref: ref.ref, title: '', addedBy: nickname };
    const wasEmpty = r.queue.length === 0;
    r.queue.push(item);
    if (wasEmpty) r.startedAt = 0;
    this.touch(r);
    void this.fillTitle(code, item.uid);
    return { ok: true, value: this.state(code) };
  }

  /** Pula o item que está tocando. Com `uid`, só pula se ainda for ele (dois cliques juntos pulam uma vez). */
  next(code: string, playerId: string, uid?: number): Result<MediaState> {
    const r = this.room(code);
    if (r.queue.length === 0) return { ok: true, value: this.state(code) };
    if (uid !== undefined && r.queue[0]!.uid !== uid) return { ok: true, value: this.state(code) };
    if (this.throttled(r, playerId)) return fail('RATE_LIMITED', 'Calma! Espere um instante para mexer na fila de novo.');
    this.advance(r);
    return { ok: true, value: this.state(code) };
  }

  /** Para tudo e zera a fila. */
  stop(code: string, playerId: string): Result<MediaState> {
    const r = this.room(code);
    if (r.queue.length === 0) return { ok: true, value: this.state(code) };
    if (this.throttled(r, playerId)) return fail('RATE_LIMITED', 'Calma! Espere um instante para mexer na fila de novo.');
    r.queue = [];
    r.startedAt = 0;
    this.touch(r);
    return { ok: true, value: this.state(code) };
  }

  /** Um player terminou (ou falhou em tocar) o item `uid`. Vale uma vez só, não importa quantos avisem. */
  ended(code: string, uid: unknown): { changed: boolean; state: MediaState } {
    const r = this.rooms.get(code);
    if (!r || typeof uid !== 'number' || r.queue[0]?.uid !== uid) return { changed: false, state: this.state(code) };
    this.advance(r);
    return { changed: true, state: this.state(code) };
  }

  private advance(r: RoomMedia): void {
    r.queue.shift();
    r.startedAt = 0;
    this.touch(r);
  }

  clear(code: string): void {
    this.rooms.delete(code);
  }

  private async fillTitle(code: string, uid: number): Promise<void> {
    const item = this.rooms.get(code)?.queue.find((i) => i.uid === uid);
    if (!item) return;
    let title: string | null = null;
    try {
      title = await this.fetchTitle({ ...item });
    } catch {
      title = null;
    }
    const r = this.rooms.get(code);
    const live = r?.queue.find((i) => i.uid === uid);
    if (!r || !live || !title) return;
    live.title = title.slice(0, 120);
    r.seq += 1;
    this.onChange?.(code, this.state(code));
  }
}

/** Título pelo oEmbed público do YouTube (sem chave de API). Falha em silêncio. */
export async function youtubeTitle(item: MediaItem): Promise<string | null> {
  const target = item.kind === 'playlist' ? `https://www.youtube.com/playlist?list=${item.ref}` : `https://www.youtube.com/watch?v=${item.ref}`;
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(target)}`, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) return null;
  const data = (await res.json()) as { title?: unknown };
  return typeof data.title === 'string' ? data.title : null;
}
