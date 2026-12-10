import { h } from '../dom.ts';
import type { HubCallbacks } from './HubScene.ts';

/**
 * Controla o salão do bar (Phaser). O Phaser só é baixado na primeira vez que o salão aparece
 * e o jogo é destruído ao sair dele. Se não carregar, entra um aviso e a escolha de mesa
 * continua possível pelos botões (que também servem a quem navega pelo teclado/leitor de tela).
 */
export class HubController {
  readonly host: HTMLElement = h('div', { class: 'hub-canvas', 'aria-label': 'Salão do Bar da Li' });
  private handle: { destroy(): void } | null = null;
  private starting = false;
  private failed = false;
  private callbacks: HubCallbacks;

  constructor(callbacks: HubCallbacks) {
    this.callbacks = callbacks;
  }

  get unavailable(): boolean {
    return this.failed;
  }

  mount(parent: HTMLElement): void {
    parent.appendChild(this.host);
  }

  /** Garante que o salão esteja rodando (chamado a cada redesenho enquanto a tela de salão está aberta). */
  start(): void {
    if (this.handle || this.starting || this.failed) return;
    this.starting = true;
    void import('./HubScene.ts')
      .then((mod) => {
        // A pessoa pode ter saído do salão enquanto carregava.
        if (!this.starting || this.handle) return;
        this.handle = mod.createHub(this.host, this.callbacks);
      })
      .catch((e: unknown) => {
        this.failed = true;
        console.error('Salão gráfico indisponível:', e);
        this.host.replaceChildren(
          h('p', { class: 'muted small center' }, 'O desenho do salão não carregou. Escolha uma mesa pelos botões abaixo.'),
        );
      })
      .finally(() => {
        this.starting = false;
      });
  }

  /** Sai do salão: libera o Phaser. */
  stop(): void {
    this.starting = false;
    if (this.handle) {
      this.handle.destroy();
      this.handle = null;
      this.host.replaceChildren();
    }
  }
}
