import { UNO_WINDOW_MS } from '@boteco/shared';

/**
 * Relógio das janelas de denúncia de UNO (3 s). Vive só no servidor: o cliente apenas mostra
 * a contagem regressiva que o servidor informa, então relógios diferentes não geram divergência.
 *
 * `sync` reconcilia os timers com as janelas que existem no estado do jogo: abre o timer das
 * novas e cancela o das que já se resolveram (denúncia, jogada nova, compra ou fim da partida).
 */

export interface UnoClockOptions {
  durationMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

interface Entry {
  deadline: number;
  handle: unknown;
}

export class UnoClock {
  private readonly rooms = new Map<string, Map<number, Entry>>();
  private readonly durationMs: number;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(options: UnoClockOptions = {}) {
    this.durationMs = options.durationMs ?? UNO_WINDOW_MS;
    this.now = options.now ?? Date.now;
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as NodeJS.Timeout));
  }

  /** `windowIds` são as janelas abertas agora; `onExpire` é chamado ao fim do prazo de cada uma. */
  sync(roomCode: string, windowIds: readonly number[], onExpire: (windowId: number) => void): void {
    let entries = this.rooms.get(roomCode);
    if (!entries) {
      entries = new Map();
      this.rooms.set(roomCode, entries);
    }

    const wanted = new Set(windowIds);
    for (const [id, entry] of entries) {
      if (!wanted.has(id)) {
        this.clearTimer(entry.handle);
        entries.delete(id);
      }
    }
    for (const id of wanted) {
      if (entries.has(id)) continue;
      const handle = this.setTimer(() => {
        entries.delete(id);
        onExpire(id);
      }, this.durationMs);
      // Não segura o processo aberto só por causa de um timer de jogo.
      (handle as { unref?: () => void } | null)?.unref?.();
      entries.set(id, { deadline: this.now() + this.durationMs, handle });
    }
    if (entries.size === 0) this.rooms.delete(roomCode);
  }

  /** Milissegundos que faltam para a janela fechar (0 se não existir ou já passou). */
  msLeft(roomCode: string, windowId: number): number {
    const entry = this.rooms.get(roomCode)?.get(windowId);
    return entry ? Math.max(0, entry.deadline - this.now()) : 0;
  }

  clearRoom(roomCode: string): void {
    const entries = this.rooms.get(roomCode);
    if (!entries) return;
    for (const entry of entries.values()) this.clearTimer(entry.handle);
    this.rooms.delete(roomCode);
  }

  clearAll(): void {
    for (const code of [...this.rooms.keys()]) this.clearRoom(code);
  }
}
