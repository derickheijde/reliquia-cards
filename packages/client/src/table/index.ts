import type { EmotePayload, GameView } from '@boteco/shared';
import { h } from '../dom.ts';
import { diffViews } from './cues.ts';
import { Sound, soundFor } from './sound.ts';
import { reactionsFor } from './reactions.ts';
import type { TableCallbacks, TableHandle, TableSeatInfo } from './TableScene.ts';

export type { TableSeatInfo } from './TableScene.ts';

/**
 * Ponte entre a tela (HTML) e a mesa gráfica (Phaser).
 *
 * - O elemento da mesa é criado UMA vez e só é movido de lugar a cada redesenho da página,
 *   então o jogo Phaser não é recriado (e as animações não se perdem).
 * - O Phaser só é baixado quando a primeira partida começa (o lobby continua leve).
 * - Se o Phaser falhar ao carregar, a partida segue jogável pelos botões e pela mão em HTML.
 */
export class TableController {
  readonly host: HTMLElement = h('div', { class: 'table-canvas', 'aria-label': 'Mesa do boteco' });
  readonly sound = new Sound();
  private handle: TableHandle | null = null;
  private loading = false;
  private failed = false;
  private lastView: GameView | null = null;
  private latest: { view: GameView; seats: TableSeatInfo[] } | null = null;
  private seatsKey = '';
  private callbacks: TableCallbacks;

  constructor(callbacks: TableCallbacks) {
    this.callbacks = callbacks;
  }

  /** Coloca a mesa dentro de `parent` (chamado a cada redesenho da página). */
  mount(parent: HTMLElement): void {
    parent.appendChild(this.host);
  }

  /** Recebe a visão mais recente. Só reage quando ela realmente mudou. */
  update(view: GameView, seats: TableSeatInfo[]): void {
    const key = JSON.stringify(seats);
    if (this.lastView === view) {
      // Mesmo estado de jogo, mas alguém conectou/desconectou: só redesenha, sem som.
      if (key !== this.seatsKey && this.handle) this.handle.apply(view, seats, []);
      this.seatsKey = key;
      return;
    }
    this.seatsKey = key;
    const cues = diffViews(this.lastView, view);
    const reactions = reactionsFor(this.lastView, view, cues);
    this.lastView = view;
    this.latest = { view, seats };

    for (const cue of cues) {
      const name = soundFor(cue);
      if (name) this.sound.play(name);
    }

    if (this.handle) {
      this.handle.apply(view, seats, cues, reactions);
    } else if (!this.loading && !this.failed) {
      void this.load();
    }
  }

  /** Provocação em emoji vinda da sala. */
  emote(e: EmotePayload): void {
    this.handle?.emote(e);
  }

  /** Quando a partida acaba e a pessoa sai, libera o Phaser e zera o histórico de sinais. */
  reset(): void {
    this.lastView = null;
    this.latest = null;
  }

  private async load(): Promise<void> {
    this.loading = true;
    try {
      const mod = await import('./TableScene.ts');
      this.handle = mod.createTable(this.host, this.callbacks);
      if (this.latest) this.handle.apply(this.latest.view, this.latest.seats, [{ type: 'start' }]);
    } catch (e) {
      this.failed = true;
      console.error('Mesa gráfica indisponível:', e);
      this.host.replaceChildren(
        h('p', { class: 'muted small center' }, 'A mesa gráfica não carregou, mas dá para jogar normalmente pelos botões abaixo.'),
      );
    } finally {
      this.loading = false;
    }
  }
}
