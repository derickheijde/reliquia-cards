import { mediaLabel } from '@boteco/shared';
import type { Ack, MediaItem, MediaState } from '@boteco/shared';
import { h } from '../dom.ts';
import { planFor, thumbUrl } from './logic.ts';
import { YT_BUFFERING, YT_ENDED, YT_PLAYING, loadYouTube } from './youtube.ts';
import type { YTPlayer } from './youtube.ts';

export interface MediaApi {
  add(url: string): Promise<Ack>;
  next(uid: number): Promise<Ack>;
  stop(): Promise<Ack>;
  ended(uid: number): void;
}

type WinState = 'closed' | 'open' | 'min';

/**
 * BarTube: computador compartilhado da sala. Duas janelas ficam fora da área que a tela redesenha
 * (anexadas ao <body>), para o vídeo nunca ser recriado quando o jogo atualiza:
 *  - a janela do "computador" (versão pixelada: colar link, fila, próximo, parar);
 *  - o player flutuante (canto da tela, arrastável, com tela cheia e mudo local).
 */
export class BarTube {
  private api: MediaApi | null = null;
  private state: MediaState | null = null;
  private winState: WinState = 'closed';
  private active = false;
  private early: MediaState | null = null;

  private player: YTPlayer | null = null;
  private playerReady = false;
  private playerLoading = false;
  private currentUid: number | null = null;
  private currentItem: MediaItem | null = null;
  private muted = false;
  private reportedUid: number | null = null;
  private blockTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingLoad: { item: MediaItem; start: number } | null = null;

  // janela do computador
  private readonly input = h('input', {
    type: 'text', class: 'bt-input', placeholder: 'Cole aqui o link do vídeo ou da playlist', maxLength: 300,
    autocomplete: 'off', spellcheck: false, 'aria-label': 'Link do YouTube',
  });
  private readonly msg = h('p', { class: 'bt-msg', role: 'status' });
  private readonly list = h('div', { class: 'bt-list' });
  private readonly now = h('div', { class: 'bt-now' });
  private readonly win: HTMLElement;
  private readonly chip: HTMLButtonElement;

  // player flutuante
  private readonly ytHost = h('div', { class: 'bt-yt' });
  private readonly video = h('div', { class: 'bt-video' }, this.ytHost);
  private readonly unblock = h('button', { type: 'button', class: 'bt-unblock', hidden: true, onClick: () => this.player?.playVideo() }, '▶ Toque para ouvir');
  private readonly pTitle = h('span', { class: 'bt-ptitle' });
  private readonly muteBtn = h('button', { type: 'button', class: 'bt-pbtn', title: 'Silenciar só para mim', onClick: () => this.toggleMute() }, '🔊');
  private readonly sizeBtn = h('button', { type: 'button', class: 'bt-pbtn', title: 'Diminuir/aumentar', onClick: () => this.toggleSize() }, '▫');
  private readonly pwin: HTMLElement;
  private small = false;

  constructor() {
    const closeBtn = h('button', { type: 'button', class: 'bt-xbtn', title: 'Minimizar', 'aria-label': 'Minimizar', onClick: () => this.setWin('min') }, '–');
    const form = h(
      'form',
      { class: 'bt-form', onSubmit: (e: Event) => { e.preventDefault(); void this.submit(); } },
      this.input,
      h('button', { type: 'submit', class: 'bt-go' }, '＋ Fila'),
    );
    const controls = h(
      'div',
      { class: 'bt-controls' },
      h('button', { type: 'button', class: 'bt-btn', onClick: () => void this.skip() }, '⏭ Próximo'),
      h('button', { type: 'button', class: 'bt-btn bt-danger', onClick: () => void this.stopAll() }, '⏹ Parar tudo'),
    );
    this.win = h(
      'section',
      { class: 'bt-win', hidden: true, 'aria-label': 'BarTube' },
      h('header', { class: 'bt-head' }, h('span', { class: 'bt-logo' }, h('i', {}), 'BarTube'), closeBtn),
      h('div', { class: 'bt-body' }, form, this.msg, this.now, controls, h('h3', { class: 'bt-sub' }, 'Fila'), this.list),
    );
    this.chip = h('button', { type: 'button', class: 'bt-chip', hidden: true, onClick: () => this.setWin('open') }, '💻 BarTube');

    const fsBtn = h('button', { type: 'button', class: 'bt-pbtn', title: 'Tela cheia', onClick: () => this.fullscreen() }, '⛶');
    const head = h('header', { class: 'bt-phead' }, this.pTitle, this.muteBtn, this.sizeBtn, fsBtn);
    this.pwin = h('aside', { class: 'bt-pwin', hidden: true, 'aria-label': 'Vídeo do BarTube' }, head, this.video, this.unblock);
    this.enableDrag(head);

    document.body.append(this.win, this.chip, this.pwin);
  }

  /** Liga o BarTube a uma sala. */
  attach(api: MediaApi): void {
    this.api = api;
    this.active = true;
    // O estado pode chegar antes de entrarmos oficialmente na sala: aplica o que já veio.
    const early = this.early;
    this.early = null;
    if (early) this.onState(early);
    else this.refresh();
  }

  /** Sai da sala: some tudo e para o vídeo. */
  detach(): void {
    this.active = false;
    this.early = null;
    this.api = null;
    this.state = null;
    this.winState = 'closed';
    this.msg.textContent = '';
    this.input.value = '';
    this.stopPlayer();
    this.refresh();
  }

  open(): void {
    if (!this.active) return;
    this.setWin('open');
    this.input.focus();
  }

  onState(s: MediaState): void {
    if (!this.active) {
      this.early = s;
      return;
    }
    if (this.state && s.seq < this.state.seq) return;
    this.state = s;
    const plan = planFor(this.currentUid, s, Date.now());
    if (plan.type === 'stop') this.stopPlayer();
    else if (plan.type === 'load') this.startItem(plan.item, plan.start);
    this.refresh();
  }

  // ---------- ações ----------
  private async submit(): Promise<void> {
    const url = this.input.value.trim();
    if (!url || !this.api) return;
    this.msg.className = 'bt-msg';
    this.msg.textContent = 'Adicionando…';
    const res = await this.api.add(url);
    if (res.ok) {
      this.input.value = '';
      this.msg.textContent = 'Na fila!';
    } else {
      this.msg.className = 'bt-msg bt-err';
      this.msg.textContent = res.message;
    }
  }

  private async skip(): Promise<void> {
    const cur = this.state?.queue[0];
    if (!cur || !this.api) return;
    const res = await this.api.next(cur.uid);
    if (!res.ok) this.say(res.message, true);
  }

  private async stopAll(): Promise<void> {
    if (!this.api || !this.state?.queue.length) return;
    const res = await this.api.stop();
    if (!res.ok) this.say(res.message, true);
  }

  private say(text: string, err: boolean): void {
    this.msg.className = err ? 'bt-msg bt-err' : 'bt-msg';
    this.msg.textContent = text;
  }

  private setWin(w: WinState): void {
    this.winState = w;
    this.refresh();
  }

  // ---------- desenho das janelas ----------
  private refresh(): void {
    const q = this.state?.queue ?? [];
    this.win.hidden = !this.active || this.winState !== 'open';
    this.chip.hidden = !this.active || this.winState !== 'min';
    this.chip.textContent = q.length ? `💻 BarTube · ${q.length}` : '💻 BarTube';
    this.pwin.hidden = !this.active || q.length === 0;
    this.pTitle.textContent = q[0] ? mediaLabel(q[0]) : '';

    this.now.replaceChildren();
    if (q[0]) {
      this.now.append(
        thumb(q[0], 'bt-thumb big'),
        h('div', { class: 'bt-nowtxt' }, h('b', {}, '▶ Tocando agora'), h('span', {}, mediaLabel(q[0])), h('small', {}, `por ${q[0].addedBy}`)),
      );
    } else {
      this.now.append(h('p', { class: 'bt-empty' }, 'Nada tocando. Cole um link acima!'));
    }
    this.list.replaceChildren(
      ...q.slice(1).map((it, i) =>
        h('div', { class: 'bt-item' }, thumb(it, 'bt-thumb'), h('span', { class: 'bt-n' }, String(i + 1)), h('span', { class: 'bt-t' }, mediaLabel(it)), h('small', {}, it.addedBy)),
      ),
    );
    if (q.length <= 1) this.list.append(h('p', { class: 'bt-empty' }, 'A fila está vazia.'));
  }

  // ---------- player ----------
  private startItem(item: MediaItem, start: number): void {
    this.currentUid = item.uid;
    this.currentItem = item;
    this.reportedUid = null;
    this.unblock.hidden = true;
    this.pendingLoad = { item, start };
    if (this.playerReady && this.player) this.applyLoad();
    else void this.ensurePlayer();
  }

  private applyLoad(): void {
    const p = this.player;
    const pl = this.pendingLoad;
    if (!p || !pl) return;
    this.pendingLoad = null;
    if (pl.item.kind === 'video') p.loadVideoById({ videoId: pl.item.ref, startSeconds: pl.start });
    else p.loadPlaylist({ list: pl.item.ref, listType: 'playlist', index: 0 });
    if (this.muted) p.mute();
    this.armBlockedCheck(pl.item.uid);
  }

  private armBlockedCheck(uid: number): void {
    if (this.blockTimer) clearTimeout(this.blockTimer);
    this.blockTimer = setTimeout(() => {
      const st = this.player?.getPlayerState();
      if (this.currentUid === uid && st !== YT_PLAYING && st !== YT_BUFFERING) this.unblock.hidden = false;
    }, 3000);
  }

  private async ensurePlayer(): Promise<void> {
    if (this.player || this.playerLoading) return;
    this.playerLoading = true;
    try {
      const YT = await loadYouTube();
      const el = h('div');
      this.ytHost.replaceChildren(el);
      this.player = new YT.Player(el, {
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady: () => {
            this.playerReady = true;
            if (this.pendingLoad) this.applyLoad();
          },
          onStateChange: (e) => {
            if (e.data === YT_PLAYING) this.unblock.hidden = true;
            if (e.data === YT_ENDED) this.reportEnd(false);
          },
          onError: () => this.reportEnd(true),
        },
      });
    } catch {
      this.say('Não consegui carregar o player do YouTube. Tente de novo mais tarde.', true);
    } finally {
      this.playerLoading = false;
    }
  }

  /** Terminou (ou deu erro): avisa o servidor, que só avança uma vez por item. */
  private reportEnd(error: boolean): void {
    const it = this.currentItem;
    const p = this.player;
    if (!it || !this.api || this.reportedUid === it.uid) return;
    if (it.kind === 'playlist' && p) {
      const list = p.getPlaylist();
      const last = !list || p.getPlaylistIndex() >= list.length - 1;
      if (!last) {
        if (error) p.nextVideo(); // vídeo bloqueado dentro da playlist: pula só ele
        return;
      }
    }
    this.reportedUid = it.uid;
    this.api.ended(it.uid);
  }

  private stopPlayer(): void {
    this.currentUid = null;
    this.currentItem = null;
    this.pendingLoad = null;
    this.unblock.hidden = true;
    if (this.blockTimer) clearTimeout(this.blockTimer);
    try {
      this.player?.stopVideo();
    } catch {
      /* player ainda não pronto */
    }
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }

  private toggleMute(): void {
    this.muted = !this.muted;
    if (this.muted) this.player?.mute();
    else this.player?.unMute();
    this.muteBtn.textContent = this.muted ? '🔇' : '🔊';
  }

  private toggleSize(): void {
    this.small = !this.small;
    this.pwin.classList.toggle('small', this.small);
  }

  private fullscreen(): void {
    const el = this.video as HTMLElement & { webkitRequestFullscreen?: () => void };
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else if (el.requestFullscreen) void el.requestFullscreen().catch(() => {});
    else el.webkitRequestFullscreen?.();
  }

  /** Arrastar o player pelo cabeçalho (mouse e toque), sem sair da tela. */
  private enableDrag(handle: HTMLElement): void {
    handle.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      const r = this.pwin.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      handle.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent): void => {
        const x = Math.min(Math.max(0, ev.clientX - dx), window.innerWidth - 60);
        const y = Math.min(Math.max(0, ev.clientY - dy), window.innerHeight - 30);
        this.pwin.style.left = `${x}px`;
        this.pwin.style.top = `${y}px`;
        this.pwin.style.right = 'auto';
      };
      const up = (): void => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  }
}

/** Miniatura "pixelada": a imagem do YouTube é reduzida a 32×18 e ampliada sem suavização. */
function thumb(item: MediaItem, cls: string): HTMLCanvasElement {
  const c = h('canvas', { class: cls, width: 32, height: 18 });
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.fillStyle = '#1c2a3a';
  ctx.fillRect(0, 0, 32, 18);
  const url = thumbUrl(item);
  if (url) {
    const img = new Image();
    img.onload = () => ctx.drawImage(img, 0, 0, 32, 18);
    img.src = url;
  } else {
    ctx.fillStyle = '#7fb4ff';
    for (let i = 0; i < 4; i++) ctx.fillRect(6, 3 + i * 4, i === 0 ? 20 : 14, 2);
  }
  return c;
}
