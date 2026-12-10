import Phaser from 'phaser';
import type { Painter, TextStyle } from './painter.ts';

/**
 * Pincel que desenha no Phaser. Cada texto vira um objeto próprio; depois dele abre-se um novo
 * Graphics, para a ordem de sobreposição seguir exatamente a ordem das chamadas.
 */
export class PhaserPainter implements Painter {
  private scene: Phaser.Scene;
  private target: Phaser.GameObjects.Container;
  private g: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene, target: Phaser.GameObjects.Container) {
    this.scene = scene;
    this.target = target;
    this.g = this.newGraphics();
  }

  private newGraphics(): Phaser.GameObjects.Graphics {
    const g = this.scene.add.graphics();
    this.target.add(g);
    return g;
  }

  rect(x: number, y: number, w: number, h: number, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.fillRect(x, y, w, h);
  }
  rrect(x: number, y: number, w: number, h: number, r: number, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.fillRoundedRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
  }
  circle(x: number, y: number, r: number, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.fillCircle(x, y, r);
  }
  ellipse(x: number, y: number, w: number, h: number, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.fillEllipse(x, y, w, h);
  }
  poly(points: ReadonlyArray<readonly [number, number]>, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.beginPath();
    points.forEach(([px, py], i) => (i === 0 ? this.g.moveTo(px, py) : this.g.lineTo(px, py)));
    this.g.closePath();
    this.g.fillPath();
  }
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha = 1): void {
    this.g.lineStyle(width, color, alpha);
    this.g.lineBetween(x1, y1, x2, y2);
  }
  text(s: string, x: number, y: number, st: TextStyle): void {
    const t = this.scene.add
      .text(x, y, s, {
        fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
        fontSize: `${st.size}px`,
        color: st.color,
        fontStyle: `${st.italic ? 'italic ' : ''}${st.bold ? 'bold' : ''}`.trim() || 'normal',
        stroke: st.stroke,
        strokeThickness: st.stroke ? 3 : 0,
      })
      .setOrigin(st.align === 'left' ? 0 : st.align === 'right' ? 1 : 0.5, 0.5);
    this.target.add(t);
    this.g = this.newGraphics();
  }
}

/**
 * Pincel que desenha num único Graphics (limpe com `g.clear()` a cada quadro). Serve para
 * personagens animados: sem textos, só formas, e sem criar objetos novos a cada quadro.
 */
export class GraphicsPainter implements Painter {
  private g: Phaser.GameObjects.Graphics;
  constructor(g: Phaser.GameObjects.Graphics) {
    this.g = g;
  }
  rect(x: number, y: number, w: number, h: number, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.fillRect(x, y, w, h);
  }
  rrect(x: number, y: number, w: number, h: number, r: number, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.fillRoundedRect(x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)));
  }
  circle(x: number, y: number, r: number, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.fillCircle(x, y, r);
  }
  ellipse(x: number, y: number, w: number, h: number, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.fillEllipse(x, y, w, h);
  }
  poly(points: ReadonlyArray<readonly [number, number]>, color: number, alpha = 1): void {
    this.g.fillStyle(color, alpha);
    this.g.beginPath();
    points.forEach(([px, py], i) => (i === 0 ? this.g.moveTo(px, py) : this.g.lineTo(px, py)));
    this.g.closePath();
    this.g.fillPath();
  }
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha = 1): void {
    this.g.lineStyle(width, color, alpha);
    this.g.lineBetween(x1, y1, x2, y2);
  }
  text(): void {
    /* personagens não têm texto */
  }
}
