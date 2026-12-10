/**
 * Pincel mínimo e independente do Phaser. A arte do cenário (piso, mesas, cadeiras, salão)
 * é escrita só com estas operações; assim ela roda no Phaser (jogo), num <canvas> comum (prévia)
 * e num gravador (testes).
 */
export interface TextStyle {
  size: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  stroke?: string;
}

export interface Painter {
  rect(x: number, y: number, w: number, h: number, color: number, alpha?: number): void;
  rrect(x: number, y: number, w: number, h: number, r: number, color: number, alpha?: number): void;
  circle(x: number, y: number, r: number, color: number, alpha?: number): void;
  ellipse(x: number, y: number, w: number, h: number, color: number, alpha?: number): void;
  poly(points: ReadonlyArray<readonly [number, number]>, color: number, alpha?: number): void;
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha?: number): void;
  text(s: string, x: number, y: number, style: TextStyle): void;
}

export const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Pincel sobre um <canvas> 2D comum (usado na prévia e nos testes visuais). */
export class CanvasPainter implements Painter {
  private ctx: CanvasRenderingContext2D;
  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }
  private set(color: number, alpha = 1): void {
    this.ctx.globalAlpha = alpha;
    this.ctx.fillStyle = hex(color);
  }
  rect(x: number, y: number, w: number, h: number, color: number, alpha?: number): void {
    this.set(color, alpha);
    this.ctx.fillRect(x, y, w, h);
  }
  rrect(x: number, y: number, w: number, h: number, r: number, color: number, alpha?: number): void {
    this.set(color, alpha);
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, w, h, rr);
    this.ctx.fill();
  }
  circle(x: number, y: number, r: number, color: number, alpha?: number): void {
    this.set(color, alpha);
    this.ctx.beginPath();
    this.ctx.arc(x, y, r, 0, Math.PI * 2);
    this.ctx.fill();
  }
  ellipse(x: number, y: number, w: number, h: number, color: number, alpha?: number): void {
    this.set(color, alpha);
    this.ctx.beginPath();
    this.ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2);
    this.ctx.fill();
  }
  poly(points: ReadonlyArray<readonly [number, number]>, color: number, alpha?: number): void {
    this.set(color, alpha);
    this.ctx.beginPath();
    points.forEach(([px, py], i) => (i === 0 ? this.ctx.moveTo(px, py) : this.ctx.lineTo(px, py)));
    this.ctx.closePath();
    this.ctx.fill();
  }
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha = 1): void {
    this.ctx.globalAlpha = alpha;
    this.ctx.strokeStyle = hex(color);
    this.ctx.lineWidth = width;
    this.ctx.lineCap = 'round';
    this.ctx.beginPath();
    this.ctx.moveTo(x1, y1);
    this.ctx.lineTo(x2, y2);
    this.ctx.stroke();
  }
  text(s: string, x: number, y: number, st: TextStyle): void {
    this.ctx.globalAlpha = 1;
    this.ctx.font = `${st.italic ? 'italic ' : ''}${st.bold ? 'bold ' : ''}${st.size}px system-ui, sans-serif`;
    this.ctx.textAlign = st.align ?? 'center';
    this.ctx.textBaseline = 'middle';
    if (st.stroke) {
      this.ctx.strokeStyle = st.stroke;
      this.ctx.lineWidth = 3;
      this.ctx.strokeText(s, x, y);
    }
    this.ctx.fillStyle = st.color;
    this.ctx.fillText(s, x, y);
  }
}

/** Pincel que só anota o que foi desenhado (testes). */
export class RecordingPainter implements Painter {
  calls: Array<{ op: string; args: unknown[] }> = [];
  private rec(op: string, ...args: unknown[]): void {
    this.calls.push({ op, args });
  }
  rect(...a: [number, number, number, number, number, number?]): void { this.rec('rect', ...a); }
  rrect(...a: [number, number, number, number, number, number, number?]): void { this.rec('rrect', ...a); }
  circle(...a: [number, number, number, number, number?]): void { this.rec('circle', ...a); }
  ellipse(...a: [number, number, number, number, number, number?]): void { this.rec('ellipse', ...a); }
  poly(...a: [ReadonlyArray<readonly [number, number]>, number, number?]): void { this.rec('poly', ...a); }
  line(...a: [number, number, number, number, number, number, number?]): void { this.rec('line', ...a); }
  text(...a: [string, number, number, TextStyle]): void { this.rec('text', ...a); }
}
