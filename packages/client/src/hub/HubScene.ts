import Phaser from 'phaser';
import { PhaserPainter } from '../art/phaserPainter.ts';
import { SALON_H, SALON_TABLES, SALON_W, drawSalon } from '../art/salon.ts';

export interface HubCallbacks {
  onTable(tableId: number): void;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

class HubScene extends Phaser.Scene {
  private callbacks: HubCallbacks;

  constructor(callbacks: HubCallbacks) {
    super('hub');
    this.callbacks = callbacks;
  }

  create(): void {
    const bg = this.add.container(0, 0);
    drawSalon(new PhaserPainter(this, bg));

    for (const t of SALON_TABLES) {
      // Brilho ao passar o dedo/mouse em cima da mesa
      const glow = this.add.graphics();
      glow.fillStyle(0xffffff, 0.16);
      glow.fillRoundedRect(t.x, t.y, t.w, t.h, 16);
      glow.lineStyle(4, 0xffd37a, 1);
      glow.strokeRoundedRect(t.x, t.y, t.w, t.h, 16);
      glow.setVisible(false);

      const cx = t.x + t.w / 2;
      const cy = t.y + t.h / 2;
      const plate = this.add.graphics();
      plate.fillStyle(0x2a1608, 0.9);
      plate.fillRoundedRect(cx - 30, cy + 26, 60, 20, 8);
      this.add.text(cx, cy + 36, t.label, { fontFamily: FONT, fontSize: '13px', color: '#ffd37a', fontStyle: 'bold' }).setOrigin(0.5);

      const zone = this.add.zone(cx, cy, t.w, t.h);
      zone.setInteractive({ useHandCursor: true });
      zone.on('pointerover', () => glow.setVisible(true));
      zone.on('pointerout', () => glow.setVisible(false));
      zone.on('pointerup', () => this.callbacks.onTable(t.id));
    }
  }
}

/** Cria o salão (Phaser) dentro de `host`. */
export function createHub(host: HTMLElement, callbacks: HubCallbacks): { destroy(): void } {
  const game = new Phaser.Game({
    type: Phaser.CANVAS,
    parent: host,
    width: SALON_W,
    height: SALON_H,
    backgroundColor: '#4a2710',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_HORIZONTALLY },
    audio: { noAudio: true },
    banner: false,
    scene: new HubScene(callbacks),
  });
  return { destroy: () => game.destroy(true) };
}
