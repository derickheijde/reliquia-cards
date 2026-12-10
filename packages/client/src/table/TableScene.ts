import type { Appearance } from '@boteco/shared';
import Phaser from 'phaser';
import type { Card, EmotePayload, GameView } from '@boteco/shared';
import { COLOR_LABELS, DEFAULT_LOOK } from '@boteco/shared';
import { drawCharacter, poseCtxFor, toLocal } from '../art/character.ts';
import { GraphicsPainter, PhaserPainter } from '../art/phaserPainter.ts';
import { POSE_MS, poseAt, poseForEmote } from '../art/pose.ts';
import type { PoseKind } from '../art/pose.ts';
import type { Reaction } from './reactions.ts';
import { drawTableBackdrop } from '../art/tableArt.ts';
import type { TableCue } from './cues.ts';
import { COMPUTER, TABLE_H, TABLE_W, layoutFor, miniCardCount, seatOf, seatPositions } from './layout.ts';
import type { Seat } from './layout.ts';
import { CARD_COLORS, cardSymbol, describeCue } from './symbols.ts';

export interface TableSeatInfo {
  id: string;
  name: string;
  avatar: string;
  /** Aparência do personagem (usada nas mesas que desenham personagens). */
  look?: Appearance;
  connected: boolean;
}

export interface TableCallbacks {
  onDraw(): void;
  onHistory(): void;
  /** Toque no computador do canto (abre o BarTube). */
  onComputer(): void;
}

export interface TableHandle {
  apply(view: GameView, seatInfo: TableSeatInfo[], cues: TableCue[], reactions?: Reaction[]): void;
  emote(e: EmotePayload): void;
  destroy(): void;
}

const FLIGHT_MS = 340;
const CARD_W = 42;
const CARD_H = 60;
const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

class TableScene extends Phaser.Scene {
  private callbacks: TableCallbacks;
  private view: GameView | null = null;
  private seatInfo: TableSeatInfo[] = [];
  private bg!: Phaser.GameObjects.Container;
  private dyn!: Phaser.GameObjects.Container;
  private chars!: Phaser.GameObjects.Container;
  private figures = new Map<string, Phaser.GameObjects.Graphics>();
  private moves = new Map<string, { kind: PoseKind; since: number; until: number; aim?: { a: number; b: number } }>();
  private clock = 0;
  private lastSeats: Seat[] = [];
  private fx!: Phaser.GameObjects.Container;
  private backdropMode: string | null = null;
  /** Enquanto uma carta voa até o descarte, o topo antigo continua visível. */
  private holdTop: Card | null = null;
  private ready = false;
  private queued: Array<() => void> = [];

  constructor(callbacks: TableCallbacks) {
    super('table');
    this.callbacks = callbacks;
  }

  create(): void {
    this.bg = this.add.container(0, 0);
    this.chars = this.add.container(0, 0);
    this.dyn = this.add.container(0, 0);
    this.fx = this.add.container(0, 0);
    this.ready = true;
    for (const job of this.queued.splice(0)) job();
  }

  /** Executa depois que a cena existe (a chamada pode chegar antes do `create`). */
  run(job: () => void): void {
    if (this.ready) job();
    else this.queued.push(job);
  }

  // ------------------------------------------------------------------ entrada de dados

  apply(view: GameView, seatInfo: TableSeatInfo[], cues: TableCue[], reactions: Reaction[] = []): void {
    this.run(() => {
      const prevTop = this.view?.topCard ?? null;
      const seats = seatPositions(view.players.map((p) => p.id), view.you);
      const names = new Map(seatInfo.map((s) => [s.id, s.name]));
      this.view = view;
      this.seatInfo = seatInfo;

      const played = cues.some((c) => c.type === 'play');
      this.holdTop = played ? prevTop : null;
      this.redraw();
      if (played) {
        this.time.delayedCall(FLIGHT_MS + 220, () => {
          this.holdTop = null;
          this.redraw();
        });
      }
      for (const cue of cues) this.animate(cue, seats, names);
      for (const r of reactions) {
        if (r.move) this.startMove(r.playerId, r.move.kind, r.move.ms);
        if (r.emoji) this.emoteBubble(r.playerId, r.emoji);
      }
    });
  }

  // ------------------------------------------------------------------ personagens

  private startMove(id: string, kind: PoseKind, ms?: number, aim?: { a: number; b: number }): void {
    const dur = ms ?? POSE_MS[kind] ?? 1500;
    this.moves.set(id, { kind, since: this.clock, until: this.clock + dur, aim });
  }

  private syncFigures(seats: Seat[]): void {
    this.lastSeats = seats;
    const ids = new Set(seats.map((s) => s.playerId));
    for (const [id, g] of this.figures) {
      if (!ids.has(id)) {
        g.destroy();
        this.figures.delete(id);
        this.moves.delete(id);
      }
    }
    for (const s of seats) {
      if (!this.figures.has(s.playerId)) {
        const g = this.add.graphics();
        this.chars.add(g);
        this.figures.set(s.playerId, g);
      }
    }
  }

  /** Pose "de fundo": pensando na vez; no fim, o vencedor comemora e os outros lamentam. */
  private baseKind(id: string, view: GameView): PoseKind {
    if (view.phase === 'playing') return view.currentPlayerId === id ? 'think' : 'idle';
    if (view.phase === 'finished' && view.winnerId) return view.winnerId === id ? 'win' : 'lose';
    return 'idle';
  }

  /** Redesenha os personagens a cada quadro (respiração e animações). */
  update(time: number): void {
    this.clock = time;
    const view = this.view;
    if (!view || !this.ready) return;
    const layout = layoutFor(view.players.length);
    const table = { x: (layout.deck.x + layout.discard.x) / 2, y: layout.deck.y };
    for (const seat of this.lastSeats) {
      const g = this.figures.get(seat.playerId);
      const player = view.players.find((p) => p.id === seat.playerId);
      if (!g || !player) continue;
      const info = this.seatInfo.find((i) => i.id === seat.playerId);
      const move = this.moves.get(seat.playerId);
      const live = move && time < move.until ? move : null;
      if (!live && move) this.moves.delete(seat.playerId);
      const kind = live ? live.kind : this.baseKind(seat.playerId, view);
      const since = live ? live.since : 0;
      const dx = seat.hand.x - seat.chair.x;
      const dy = seat.hand.y - seat.chair.y;
      const len = Math.hypot(dx, dy) || 1;
      const ctx = poseCtxFor(seat.chair, seat.hand, table);
      ctx.mug = toLocal(seat.chair, dx / len, dy / len, seat.mug);
      if (live?.aim) ctx.aim = live.aim;
      const pose = poseAt(kind, time - since, time + seat.order * 700, ctx);
      g.clear();
      const painter = new GraphicsPainter(g);
      const hasWindow = view.unoWindows.some((w) => w.playerId === seat.playerId);
      if (hasWindow) painter.circle(seat.chair.x, seat.chair.y, 42, 0xd6281f, 0.42);
      else if (view.phase === 'playing' && view.currentPlayerId === seat.playerId) painter.circle(seat.chair.x, seat.chair.y, 40, 0xffc23d, 0.38);
      else if (seat.isYou) painter.circle(seat.chair.x, seat.chair.y, 38, 0x7be08f, 0.22);
      drawCharacter(painter, info?.look ?? DEFAULT_LOOK, {
        x: seat.chair.x,
        y: seat.chair.y,
        fx: dx / len,
        fy: dy / len,
        pose,
        ctx,
        cards: miniCardCount(player.handCount),
      });
      g.setAlpha(info && !info.connected ? 0.45 : 1);
    }
  }

  // ------------------------------------------------------------------ provocações

  emote(e: EmotePayload): void {
    this.run(() => {
      const fromSeat = this.lastSeats.find((s) => s.playerId === e.fromId);
      const toSeat = e.toId ? this.lastSeats.find((s) => s.playerId === e.toId) : undefined;
      let aim: { a: number; b: number } | undefined;
      if (fromSeat) {
        const fl = Math.hypot(fromSeat.hand.x - fromSeat.chair.x, fromSeat.hand.y - fromSeat.chair.y) || 1;
        const ffx = (fromSeat.hand.x - fromSeat.chair.x) / fl;
        const ffy = (fromSeat.hand.y - fromSeat.chair.y) / fl;
        const goal = toSeat ? toSeat.chair : { x: TABLE_W / 2, y: TABLE_H / 2 };
        aim = toLocal(fromSeat.chair, ffx, ffy, goal);
      }
      this.startMove(e.fromId, poseForEmote(e.emoji), undefined, aim);
      this.emoteBubble(e.fromId, e.emoji);
      if (e.toId && e.toId !== e.fromId) {
        const from = this.lastSeats.find((s) => s.playerId === e.fromId);
        const to = this.lastSeats.find((s) => s.playerId === e.toId);
        if (from && to) {
          const proj = this.add.text(from.chair.x, from.chair.y, e.emoji, { fontFamily: FONT, fontSize: '30px' }).setOrigin(0.5);
          this.fx.add(proj);
          this.tweens.add({
            targets: proj,
            x: to.chair.x,
            y: to.chair.y,
            scale: 1.4,
            duration: 420,
            ease: 'Quad.easeIn',
            onComplete: () => {
              proj.destroy();
              this.startMove(e.toId!, 'hit');
              this.emoteBubble(e.toId!, e.emoji === '😭' || e.emoji === '👏' ? '🙄' : e.n % 2 === 0 ? '😠' : '😮');
            },
          });
        }
      }
    });
  }

  /** Balão de fala com um emoji, atrás do personagem (do lado oposto à mesa). */
  private emoteBubble(playerId: string, emoji: string): void {
    const seat = this.lastSeats.find((s) => s.playerId === playerId);
    if (!seat) return;
    const dx = seat.hand.x - seat.chair.x;
    const dy = seat.hand.y - seat.chair.y;
    const len = Math.hypot(dx, dy) || 1;
    const x = Math.max(34, Math.min(TABLE_W - 34, seat.chair.x - (dx / len) * 52));
    const y = Math.max(34, Math.min(TABLE_H - 34, seat.chair.y - (dy / len) * 52));
    const bg = this.add.graphics();
    bg.fillStyle(0xfff8ea, 1);
    bg.fillRoundedRect(-24, -24, 48, 44, 16);
    bg.fillTriangle(-6, 18, 6, 18, (dx / len) * 6, (dy / len) * 6 + 30);
    bg.lineStyle(2, 0x3a2410, 1);
    bg.strokeRoundedRect(-24, -24, 48, 44, 16);
    const label = this.add.text(0, -2, emoji, { fontFamily: FONT, fontSize: '28px' }).setOrigin(0.5);
    const box = this.add.container(x, y, [bg, label]).setScale(0.2).setAlpha(0);
    this.fx.add(box);
    this.tweens.add({ targets: box, scale: 1, alpha: 1, duration: 200, ease: 'Back.easeOut' });
    this.tweens.add({ targets: box, alpha: 0, y: y - 12, delay: 2000, duration: 400, onComplete: () => box.destroy() });
  }

  // ------------------------------------------------------------------ desenho

  /** Piso, mesa(s) e cadeiras: só são redesenhados quando muda o modo (1 mesa ↔ 2 mesas). */
  private ensureBackdrop(playerCount: number): void {
    const mode = layoutFor(playerCount).mode;
    if (this.backdropMode === mode) return;
    this.backdropMode = mode;
    this.bg.removeAll(true);
    drawTableBackdrop(new PhaserPainter(this, this.bg), playerCount);
  }

  private redraw(): void {
    const view = this.view;
    if (!view) return;
    this.ensureBackdrop(view.players.length);
    this.dyn.removeAll(true);
    const seats = seatPositions(view.players.map((p) => p.id), view.you);

    this.syncFigures(seats);
    for (const s of seats) this.drawSeat(s, view);
    this.drawPiles(view);
    this.drawHud(view);
  }

  private drawSeat(seat: Seat, view: GameView): void {
    const info = this.seatInfo.find((i) => i.id === seat.playerId);
    const player = view.players.find((p) => p.id === seat.playerId);
    if (!player) return;
    const current = view.phase === 'playing' && view.currentPlayerId === seat.playerId;
    const hasWindow = view.unoWindows.some((w) => w.playerId === seat.playerId);
    const offline = info ? !info.connected : false;
    const label = `${shorten(info?.name ?? 'Jogador')}${seat.isYou ? ' (você)' : ''}${offline ? ' · off' : ''}`;
    this.dyn.add(
      this.add
        .text(seat.label.x, seat.label.y, label, {
          fontFamily: FONT,
          fontSize: '15px',
          color: current ? '#ffd37a' : '#ffffff',
          fontStyle: current ? 'bold' : 'normal',
          stroke: '#2a1608',
          strokeThickness: 4,
        })
        .setOrigin(0.5),
    );

    // Segunda linha: quantas cartas (e o aviso de UNO quando resta uma).
    const n = player.handCount;
    const line = `${n} ${n === 1 ? 'carta' : 'cartas'}${n === 1 ? ' · UNO!' : ''}`;
    this.dyn.add(
      this.add
        .text(seat.label.x, seat.label.y + 17, line, {
          fontFamily: FONT, fontSize: '12px', color: hasWindow || n === 1 ? '#ff8a7a' : '#ffd37a', fontStyle: n === 1 ? 'bold' : 'normal', stroke: '#2a1608', strokeThickness: 3,
        })
        .setOrigin(0.5),
    );
  }

  private drawPiles(view: GameView): void {
    const layout = layoutFor(view.players.length);
    const DRAW_PILE = layout.deck;
    const DISCARD_PILE = layout.discard;

    // Monte de compra: cartas empilhadas; clicável quando dá para comprar.
    for (let i = 2; i >= 0; i--) {
      const back = this.cardBack(CARD_W, CARD_H);
      back.setPosition(DRAW_PILE.x - i * 2, DRAW_PILE.y - i * 2);
      this.dyn.add(back);
    }
    this.dyn.add(
      this.add
        .text(DRAW_PILE.x, DRAW_PILE.y + CARD_H / 2 + 14, `${view.drawPileCount}`, {
          fontFamily: FONT, fontSize: '15px', color: '#ffffff', fontStyle: 'bold', stroke: '#2a1608', strokeThickness: 4,
        })
        .setOrigin(0.5),
    );
    const drawZone = this.add.zone(DRAW_PILE.x, DRAW_PILE.y, CARD_W + 10, CARD_H + 10);
    drawZone.setInteractive({ useHandCursor: view.canDraw });
    drawZone.on('pointerup', () => {
      if (this.view?.canDraw) this.callbacks.onDraw();
    });
    this.dyn.add(drawZone);

    // Descarte: carta do topo com um anel na cor ativa; tocar abre o histórico.
    const top = this.holdTop ?? view.topCard;
    const ring = this.add.graphics();
    ring.lineStyle(5, CARD_COLORS[view.activeColor], 1);
    ring.strokeRoundedRect(DISCARD_PILE.x - CARD_W / 2 - 5, DISCARD_PILE.y - CARD_H / 2 - 5, CARD_W + 10, CARD_H + 10, 10);
    this.dyn.add(ring);
    const face = this.cardFace(top, CARD_W, CARD_H);
    face.setPosition(DISCARD_PILE.x, DISCARD_PILE.y);
    this.dyn.add(face);
    this.dyn.add(
      this.add
        .text(DISCARD_PILE.x, DISCARD_PILE.y + CARD_H / 2 + 14, `${view.discardHistory.length} 🔍`, {
          fontFamily: FONT, fontSize: '14px', color: '#ffffff', stroke: '#2a1608', strokeThickness: 4,
        })
        .setOrigin(0.5),
    );
    const discardZone = this.add.zone(DISCARD_PILE.x, DISCARD_PILE.y, CARD_W + 10, CARD_H + 10);
    discardZone.setInteractive({ useHandCursor: true });
    discardZone.on('pointerup', () => this.callbacks.onHistory());
    this.dyn.add(discardZone);
    const pcZone = this.add.zone(COMPUTER.x + COMPUTER.w / 2, COMPUTER.y + COMPUTER.h / 2, COMPUTER.w, COMPUTER.h);
    pcZone.setInteractive({ useHandCursor: true });
    pcZone.on('pointerup', () => this.callbacks.onComputer());
    this.dyn.add(pcZone);

    if (view.pending) {
      const bx = DRAW_PILE.x;
      const by = DRAW_PILE.y - CARD_H / 2 - 22;
      const bg = this.add.graphics();
      bg.fillStyle(0xd6281f, 1);
      bg.fillRoundedRect(bx - 32, by - 14, 64, 28, 14);
      bg.lineStyle(2, 0xffffff, 1);
      bg.strokeRoundedRect(bx - 32, by - 14, 64, 28, 14);
      this.dyn.add(bg);
      this.dyn.add(
        this.add.text(bx, by, `+${view.pending.total}`, { fontFamily: FONT, fontSize: '18px', color: '#ffffff', fontStyle: 'bold' }).setOrigin(0.5),
      );
    }
  }

  /** Sentido, cor ativa e fim de jogo: num cantinho, para não atrapalhar a mesa. */
  private drawHud(view: GameView): void {
    const bg = this.add.graphics();
    bg.fillStyle(0x2a1608, 0.78);
    bg.fillRoundedRect(10, 10, 168, 34, 10);
    bg.fillStyle(CARD_COLORS[view.activeColor], 1);
    bg.fillCircle(30, 27, 9);
    bg.lineStyle(2, 0xffffff, 1);
    bg.strokeCircle(30, 27, 9);
    this.dyn.add(bg);
    this.dyn.add(
      this.add
        .text(48, 27, `${view.direction === 1 ? '↻' : '↺'}  ${COLOR_LABELS[view.activeColor]}`, {
          fontFamily: FONT, fontSize: '16px', color: '#ffd37a', fontStyle: 'bold',
        })
        .setOrigin(0, 0.5),
    );
    if (view.phase === 'finished' && view.winnerId) {
      const winner = this.seatInfo.find((s) => s.id === view.winnerId)?.name ?? 'Alguém';
      const bw = this.add.graphics();
      bw.fillStyle(0x000000, 0.75);
      bw.fillRoundedRect(TABLE_W / 2 - 190, TABLE_H / 2 - 55, 380, 110, 18);
      this.dyn.add(bw);
      this.dyn.add(
        this.add
          .text(TABLE_W / 2, TABLE_H / 2, `🏆 ${shorten(winner, 16)} venceu!`, {
            fontFamily: FONT, fontSize: '30px', color: '#ffd37a', fontStyle: 'bold',
          })
          .setOrigin(0.5),
      );
    }
  }

  // ------------------------------------------------------------------ cartas

  private cardBack(w: number, h: number): Phaser.GameObjects.Container {
    const g = this.add.graphics();
    g.fillStyle(0xf5d9a8, 1);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 6);
    g.fillStyle(0x5a2d0c, 1);
    g.fillRoundedRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6, 5);
    const mark = this.add.text(0, 0, '🍺', { fontFamily: FONT, fontSize: `${Math.round(w * 0.45)}px` }).setOrigin(0.5);
    return this.add.container(0, 0, [g, mark]);
  }

  private cardFace(card: Card, w: number, h: number): Phaser.GameObjects.Container {
    const g = this.add.graphics();
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 6);
    const iw = w - 6;
    const ih = h - 6;
    if (card.color) {
      g.fillStyle(CARD_COLORS[card.color], 1);
      g.fillRoundedRect(-iw / 2, -ih / 2, iw, ih, 5);
    } else {
      const quad: number[] = [0xd6281f, 0x1b5fb5, 0x2f8f4e, 0xf4b22a];
      quad.forEach((c, i) => {
        g.fillStyle(c, 1);
        g.fillRect((i % 2 === 0 ? -iw / 2 : 0), (i < 2 ? -ih / 2 : 0), iw / 2, ih / 2);
      });
    }
    const dark = card.color === 'yellow';
    const text = this.add
      .text(0, 0, cardSymbol(card), {
        fontFamily: FONT,
        fontSize: `${Math.round(w * 0.5)}px`,
        color: dark ? '#2a1a0a' : '#ffffff',
        fontStyle: 'bold',
        stroke: dark ? '#ffffff' : '#000000',
        strokeThickness: 2,
      })
      .setOrigin(0.5);
    return this.add.container(0, 0, [g, text]);
  }

  // ------------------------------------------------------------------ animações

  private animate(cue: TableCue, seats: Seat[], names: Map<string, string>): void {
    switch (cue.type) {
      case 'play': {
        const layout = layoutFor(seats.length);
        const from = seatOf(seats, cue.playerId, layout.deck);
        cue.cards.slice(0, 4).forEach((card, i) => {
          const obj = this.cardFace(card, CARD_W, CARD_H);
          obj.setPosition(from.x, from.y).setScale(0.5).setAlpha(0.2);
          this.fx.add(obj);
          this.tweens.add({
            targets: obj,
            x: layout.discard.x + i * 4,
            y: layout.discard.y - i * 2,
            scale: 1,
            alpha: 1,
            angle: (i % 2 === 0 ? 1 : -1) * 8,
            duration: FLIGHT_MS,
            delay: i * 90,
            ease: 'Cubic.easeOut',
            onComplete: () => obj.destroy(),
          });
        });
        this.balloon(cue.playerId, seats, names, describeCue('', cue) ?? '', 'jogou ');
        break;
      }
      case 'draw': {
        const layout = layoutFor(seats.length);
        const to = seatOf(seats, cue.playerId, layout.deck);
        for (let i = 0; i < Math.min(cue.count, 4); i++) {
          const obj = this.cardBack(CARD_W * 0.6, CARD_H * 0.6);
          obj.setPosition(layout.deck.x, layout.deck.y);
          this.fx.add(obj);
          this.tweens.add({
            targets: obj,
            x: to.x,
            y: to.y,
            alpha: 0.4,
            duration: FLIGHT_MS,
            delay: i * 110,
            ease: 'Cubic.easeInOut',
            onComplete: () => obj.destroy(),
          });
        }
        this.balloon(cue.playerId, seats, names, describeCue('', cue) ?? '');
        break;
      }
      case 'pass':
        this.balloon(cue.playerId, seats, names, describeCue('', cue) ?? '');
        break;
      case 'uno_called':
        this.balloon(cue.playerId, seats, names, 'UNO!', '', true);
        break;
      default:
        break;
    }
  }

  /** Balão de fala que some sozinho. */
  private balloon(playerId: string, seats: Seat[], names: Map<string, string>, message: string, prefix = '', loud = false): void {
    if (!message) return;
    const at = seatOf(seats, playerId, { x: TABLE_W / 2, y: TABLE_H / 2 });
    const who = names.get(playerId) ?? '';
    const text = this.add
      .text(0, 0, `${who ? `${who} ` : ''}${prefix}${message}`, {
        fontFamily: FONT,
        fontSize: loud ? '20px' : '14px',
        color: loud ? '#2a1a0a' : '#2a1a0a',
        fontStyle: 'bold',
      })
      .setOrigin(0.5);
    const w = text.width + 20;
    const h = text.height + 12;
    const bg = this.add.graphics();
    bg.fillStyle(loud ? 0xffc23d : 0xfff8ea, 1);
    bg.fillRoundedRect(-w / 2, -h / 2, w, h, 12);
    // Perto das bordas, o balão fica para dentro da mesa.
    const x = Math.max(w / 2 + 6, Math.min(TABLE_W - w / 2 - 6, at.x));
    const y = at.y > TABLE_H / 2 ? at.y - 46 : at.y + 46;
    const box = this.add.container(x, y, [bg, text]);
    this.fx.add(box);
    this.tweens.add({
      targets: box,
      alpha: 0,
      y: y - 14,
      delay: 1800,
      duration: 500,
      onComplete: () => box.destroy(),
    });
  }
}

/** Cria o jogo Phaser dentro de `host`. Canvas 2D (mais estável ao mover o elemento na página). */
export function createTable(host: HTMLElement, callbacks: TableCallbacks): TableHandle {
  const scene = new TableScene(callbacks);
  const game = new Phaser.Game({
    type: Phaser.CANVAS,
    parent: host,
    width: TABLE_W,
    height: TABLE_H,
    backgroundColor: '#0f2c3a',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_HORIZONTALLY },
    audio: { noAudio: true },
    banner: false,
    scene,
  });
  return {
    apply: (view, seatInfo, cues, reactions) => scene.apply(view, seatInfo, cues, reactions),
    emote: (e) => scene.emote(e),
    destroy: () => game.destroy(true),
  };
}

/** Nomes muito compridos são cortados para caber no desenho. */
function shorten(name: string, max = 12): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}
