import type { EmotePayload, PresEvent, PresView } from '@boteco/shared';
import { h } from '../dom.ts';
import { Sound } from '../table/sound.ts';
import type { SoundName } from '../table/sound.ts';
import type { TableSeatInfo } from '../table/TableScene.ts';
import type { PresTableHandle } from './PresScene.ts';

export type { TableSeatInfo } from '../table/TableScene.ts';

/** Som de cada lance (null = silêncio). Puro e testável. */
export function soundForEvent(e: PresEvent): SoundName | null {
  switch (e.type) {
    case 'play':
      return 'card';
    case 'pass':
    case 'autopass':
      return 'pass';
    case 'trick':
      return 'turn';
    case 'out':
      return 'uno';
    case 'game':
    case 'hand':
      return 'win';
    case 'deal':
    case 'exchange':
      return 'shuffle';
    default:
      return null;
  }
}

/** Lances novos desde a visão anterior (a primeira visão não gera sinais). */
export function newEvents(prev: PresView | null, view: PresView): PresEvent[] {
  if (!prev) return [];
  return view.log.filter((e) => e.seq > prev.seq);
}

/**
 * Ponte entre a tela (HTML) e a mesa gráfica do Presidente (Phaser): criada uma vez, o Phaser só
 * é baixado na primeira partida e, se falhar, o jogo segue jogável pela tela em HTML.
 */
export class PresTableController {
  readonly host: HTMLElement = h('div', { class: 'table-canvas', 'aria-label': 'Mesa do Presidente' });
  readonly sound = new Sound();
  private handle: PresTableHandle | null = null;
  private loading = false;
  private failed = false;
  private lastView: PresView | null = null;
  private latest: { view: PresView; seats: TableSeatInfo[] } | null = null;
  private seatsKey = '';
  private callbacks: { onComputer(): void };

  constructor(callbacks: { onComputer(): void }) {
    this.callbacks = callbacks;
  }

  get unavailable(): boolean {
    return this.failed;
  }

  mount(parent: HTMLElement): void {
    parent.appendChild(this.host);
  }

  update(view: PresView, seats: TableSeatInfo[]): void {
    const key = JSON.stringify(seats);
    if (this.lastView === view) {
      if (key !== this.seatsKey && this.handle) this.handle.apply(view, seats, []);
      this.seatsKey = key;
      return;
    }
    this.seatsKey = key;
    const events = newEvents(this.lastView, view);
    const myTurnNow = view.turnId === view.you && this.lastView?.turnId !== view.you;
    this.lastView = view;
    this.latest = { view, seats };

    for (const e of events) {
      const name = soundForEvent(e);
      if (name) this.sound.play(name);
    }
    if (myTurnNow && view.phase === 'playing') this.sound.play('turn');

    if (this.handle) this.handle.apply(view, seats, events);
    else if (!this.loading && !this.failed) void this.load();
  }

  /** Provocação em emoji vinda da sala (ignorada se a mesa gráfica não carregou). */
  emote(e: EmotePayload): void {
    this.handle?.emote(e);
  }

  reset(): void {
    this.lastView = null;
    this.latest = null;
  }

  private async load(): Promise<void> {
    this.loading = true;
    try {
      const mod = await import('./PresScene.ts');
      this.handle = mod.createPresTable(this.host, this.callbacks.onComputer);
      if (this.latest) this.handle.apply(this.latest.view, this.latest.seats, []);
    } catch (e) {
      this.failed = true;
      console.error('Mesa gráfica indisponível:', e);
      this.host.replaceChildren(
        h('p', { class: 'muted small center' }, 'A mesa gráfica não carregou, mas dá para jogar normalmente pela tela abaixo.'),
      );
    } finally {
      this.loading = false;
    }
  }
}
