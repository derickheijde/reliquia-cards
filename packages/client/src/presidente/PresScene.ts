import Phaser from 'phaser';
import { TITLE_LABELS } from '@boteco/shared';
import type { EmotePayload, PCard, PresEvent, PresPlay, PresView } from '@boteco/shared';
import { DEFAULT_LOOK } from '@boteco/shared';
import { drawCharacter, poseCtxFor, toLocal } from '../art/character.ts';
import { GraphicsPainter, PhaserPainter } from '../art/phaserPainter.ts';
import { POSE_MS, poseAt, poseForEmote } from '../art/pose.ts';
import type { PoseKind } from '../art/pose.ts';
import { drawTableBackdrop } from '../art/tableArt.ts';
import { COMPUTER, TABLE_H, TABLE_W, layoutFor, miniCardCount, seatOf, seatPositions } from '../table/layout.ts';
import type { Seat } from '../table/layout.ts';
import type { TableSeatInfo } from '../table/TableScene.ts';
import { isRedCard, pcardLabel } from './cards.ts';

export interface PresTableHandle {
  apply(view: PresView, seatInfo: TableSeatInfo[], events: PresEvent[]): void;
  emote(e: EmotePayload): void;
  destroy(): void;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const CARD_W = 40;
const CARD_H = 56;

class PresScene extends Phaser.Scene {
  private view: PresView | null = null;
  private seatInfo: TableSeatInfo[] = [];
  private bg!: Phaser.GameObjects.Container;
  private dyn!: Phaser.GameObjects.Container;
  private fx!: Phaser.GameObjects.Container;
  private chars!: Phaser.GameObjects.Container;
  /** Um Graphics por jogador, redesenhado a cada quadro (respiração, jogadas, comemoração). */
  private figures = new Map<string, Phaser.GameObjects.Graphics>();
  /** Animações passageiras (jogar, provocar, levar provocação, comemorar). */
  private moves = new Map<string, { kind: PoseKind; since: number; until: number; aim?: { a: number; b: number } }>();
  private clock = 0;
  private lastSeats: Seat[] = [];
  private topPlay: Phaser.GameObjects.Container | null = null;
  private backdropMode: string | null = null;
  private ready = false;
  private queued: Array<() => void> = [];

  private onComputer: () => void;

  constructor(onComputer: () => void = () => {}) {
    super('presidente');
    this.onComputer = onComputer;
  }

  create(): void {
    this.bg = this.add.container(0, 0);
    this.chars = this.add.container(0, 0);
    this.dyn = this.add.container(0, 0);
    this.fx = this.add.container(0, 0);
    const pc = this.add.zone(COMPUTER.x + COMPUTER.w / 2, COMPUTER.y + COMPUTER.h / 2, COMPUTER.w, COMPUTER.h);
    pc.setInteractive({ useHandCursor: true });
    pc.on('pointerup', () => this.onComputer());
    this.ready = true;
    for (const job of this.queued.splice(0)) job();
  }

  run(job: () => void): void {
    if (this.ready) job();
    else this.queued.push(job);
  }

  apply(view: PresView, seatInfo: TableSeatInfo[], events: PresEvent[]): void {
    this.run(() => {
      this.view = view;
      this.seatInfo = seatInfo;
      const seats = seatPositions(view.players.map((p) => p.id), view.you);
      const names = new Map(seatInfo.map((s) => [s.id, s.name]));
      this.redraw();
      const played = events.some((e) => e.type === 'play');
      if (played && this.topPlay) {
        const t = this.topPlay;
        t.setScale(0.6).setAlpha(0.3);
        this.tweens.add({ targets: t, scale: 1, alpha: 1, duration: 260, ease: 'Back.easeOut' });
      }
      for (const e of events) {
        this.balloon(e, seats, names);
        this.react(e);
      }
    });
  }

  // ------------------------------------------------------------------ personagens

  private startMove(id: string, kind: PoseKind, ms?: number, aim?: { a: number; b: number }): void {
    const dur = ms ?? POSE_MS[kind] ?? 1500;
    this.moves.set(id, { kind, since: this.clock, until: this.clock + dur, aim });
  }

  /** Lances do jogo viram animações: jogar, comemorar ao sair, 2 (jogada forte). */
  private react(e: PresEvent): void {
    if (!e.playerId) return;
    if (e.type === 'play') {
      this.startMove(e.playerId, 'play');
      if (e.rank === '2') this.emoteBubble(e.playerId, '😎');
    } else if (e.type === 'out' && this.view?.finishOrder[0] === e.playerId) {
      this.startMove(e.playerId, 'win', 3500);
      this.emoteBubble(e.playerId, '🎉');
    }
  }

  /** Pose "de fundo" de quem não está numa animação passageira. */
  private baseKind(id: string, view: PresView): PoseKind {
    const p = view.players.find((x) => x.id === id);
    if (view.phase === 'playing') return view.turnId === id ? 'think' : 'idle';
    if (view.phase === 'handOver' || view.phase === 'gameOver') {
      if (view.phase === 'gameOver' && view.winnerId) return view.winnerId === id ? 'win' : p?.title === 'cu' ? 'lose' : 'idle';
      if (p?.title === 'presidente') return 'win';
      if (p?.title === 'cu') return 'lose';
    }
    return 'idle';
  }

  /** Redesenha todos os personagens (chamado pelo Phaser a cada quadro). */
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
      if (view.phase === 'playing' && view.turnId === seat.playerId) painter.circle(seat.chair.x, seat.chair.y, 40, 0xffc23d, 0.38);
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
      g.setAlpha(info && !info.connected ? 0.45 : player.place !== null || player.handCount === 0 ? 0.7 : 1);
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
    this.topPlay = null;
    const seats = seatPositions(view.players.map((p) => p.id), view.you);
    this.lastSeats = seats;
    this.syncFigures(seats);
    for (const s of seats) this.drawSeat(s, view);
    this.drawPlays(view);
    this.drawHud(view);
  }

  private syncFigures(seats: Seat[]): void {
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

  private drawSeat(seat: Seat, view: PresView): void {
    const info = this.seatInfo.find((i) => i.id === seat.playerId);
    const player = view.players.find((p) => p.id === seat.playerId);
    if (!player) return;
    const current = view.phase === 'playing' && view.turnId === seat.playerId;
    const offline = info ? !info.connected : false;
    const name = `${shorten(info?.name ?? 'Jogador')}${seat.isYou ? ' (você)' : ''}${offline ? ' · off' : ''}`;
    this.dyn.add(
      this.add
        .text(seat.label.x, seat.label.y, name, {
          fontFamily: FONT,
          fontSize: '15px',
          color: current ? '#ffd37a' : '#ffffff',
          fontStyle: current ? 'bold' : 'normal',
          stroke: '#2a1608',
          strokeThickness: 4,
        })
        .setOrigin(0.5),
    );
    // Segunda linha: situação na rodada e cargo da partida anterior.
    const tags: string[] = [`${player.handCount} ${player.handCount === 1 ? 'carta' : 'cartas'}`];
    if (player.place !== null) tags.push(`${player.place}º a sair`);
    else if (player.passed) tags.push('fora da rodada');
    if (player.title) tags.push(TITLE_LABELS[player.title]);
    if (tags.length > 0) {
      this.dyn.add(
        this.add
          .text(seat.label.x, seat.label.y + 17, tags.join(' · '), {
            fontFamily: FONT, fontSize: '12px', color: player.passed ? '#c9b9a0' : '#ffd37a', stroke: '#2a1608', strokeThickness: 3,
          })
          .setOrigin(0.5),
      );
    }

  }

  /** Jogadas da rodada: a mais recente em cima, no centro; as anteriores logo atrás, em tom mais claro. */
  private drawPlays(view: PresView): void {
    const layout = layoutFor(view.players.length);
    const cx = (layout.deck.x + layout.discard.x) / 2;
    const cy = layout.deck.y;
    const plays = view.table.slice(-3);
    plays.forEach((play, idx) => {
      const k = plays.length - 1 - idx; // 0 = a mais recente
      const row = this.playRow(play, k === 0 ? 1 : 0.72);
      row.setPosition(cx - k * 9, cy - k * 11);
      this.dyn.add(row);
      if (k === 0) this.topPlay = row;
    });
    if (plays.length === 0 && view.phase === 'playing') {
      this.dyn.add(
        this.add
          .text(cx, cy, 'Mesa livre', {
            fontFamily: FONT, fontSize: '16px', color: '#6e3b17', fontStyle: 'bold',
          })
          .setOrigin(0.5)
          .setAlpha(0.8),
      );
    }
  }

  private playRow(play: PresPlay, alpha: number): Phaser.GameObjects.Container {
    const n = play.cards.length;
    const step = n <= 1 ? 0 : Math.min(26, 160 / (n - 1));
    const row = this.add.container(0, 0);
    play.cards.forEach((card, i) => {
      const face = this.cardFace(card, play.rank);
      face.setPosition((i - (n - 1) / 2) * step, 0);
      row.add(face);
    });
    row.setAlpha(alpha);
    return row;
  }

  private drawHud(view: PresView): void {
    const bg = this.add.graphics();
    bg.fillStyle(0x2a1608, 0.78);
    bg.fillRoundedRect(10, 10, 190, 34, 10);
    this.dyn.add(bg);
    this.dyn.add(
      this.add
        .text(22, 27, `Partida ${view.dealNo} · até ${view.target} pts`, {
          fontFamily: FONT, fontSize: '15px', color: '#ffd37a', fontStyle: 'bold',
        })
        .setOrigin(0, 0.5),
    );
    if (view.phase === 'exchange') this.banner('Troca de cartas', 0.75);
    if (view.phase === 'gameOver' && view.winnerId) {
      const winner = this.seatInfo.find((s) => s.id === view.winnerId)?.name ?? 'Alguém';
      this.banner(`🏆 ${shorten(winner, 16)} venceu!`, 0.85);
    }
  }

  private banner(text: string, alpha: number): void {
    const bw = this.add.graphics();
    bw.fillStyle(0x000000, alpha);
    bw.fillRoundedRect(TABLE_W / 2 - 190, TABLE_H / 2 - 40, 380, 80, 18);
    this.dyn.add(bw);
    this.dyn.add(
      this.add.text(TABLE_W / 2, TABLE_H / 2, text, { fontFamily: FONT, fontSize: '28px', color: '#ffd37a', fontStyle: 'bold' }).setOrigin(0.5),
    );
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

  /** Carta de baralho comum. Coringa jogado mostra o valor que ele assumiu. */
  private cardFace(card: PCard, assumed: string): Phaser.GameObjects.Container {
    const g = this.add.graphics();
    g.fillStyle(0x3a2410, 0.35);
    g.fillRoundedRect(-CARD_W / 2 + 2, -CARD_H / 2 + 3, CARD_W, CARD_H, 6);
    g.fillStyle(0xfffaf0, 1);
    g.fillRoundedRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 6);
    g.lineStyle(2, 0x3a2410, 1);
    g.strokeRoundedRect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H, 6);
    const joker = card.rank === null;
    const color = joker ? '#7a2fa0' : isRedCard(card) ? '#c4271c' : '#1d1a17';
    const parts: Phaser.GameObjects.GameObject[] = [g];
    if (joker) {
      parts.push(this.add.text(0, -6, '🃏', { fontFamily: FONT, fontSize: '24px' }).setOrigin(0.5));
      parts.push(
        this.add.text(0, 17, `= ${assumed}`, { fontFamily: FONT, fontSize: '12px', color, fontStyle: 'bold' }).setOrigin(0.5),
      );
    } else {
      parts.push(this.add.text(0, -8, card.rank!, { fontFamily: FONT, fontSize: '22px', color, fontStyle: 'bold' }).setOrigin(0.5));
      parts.push(this.add.text(0, 15, pcardLabel(card).slice(card.rank!.length), { fontFamily: FONT, fontSize: '18px', color }).setOrigin(0.5));
    }
    return this.add.container(0, 0, parts);
  }

  // ------------------------------------------------------------------ balões

  private balloon(e: PresEvent, seats: Seat[], names: Map<string, string>): void {
    if (!e.playerId || !['play', 'pass', 'autopass', 'out'].includes(e.type)) return;
    const message =
      e.type === 'play'
        ? `jogou ${e.count === 1 ? 'uma carta' : `${e.count} cartas`} de ${e.rank}`
        : e.type === 'pass'
          ? 'passou'
          : e.type === 'autopass'
            ? 'não cobriu'
            : 'ficou sem cartas!';
    const at = seatOf(seats, e.playerId, { x: TABLE_W / 2, y: TABLE_H / 2 });
    const who = names.get(e.playerId) ?? '';
    const text = this.add
      .text(0, 0, `${who ? `${shorten(who)} ` : ''}${message}`, { fontFamily: FONT, fontSize: '14px', color: '#2a1a0a', fontStyle: 'bold' })
      .setOrigin(0.5);
    const w = text.width + 20;
    const h = text.height + 12;
    const bg = this.add.graphics();
    bg.fillStyle(e.type === 'out' ? 0xffc23d : 0xfff8ea, 1);
    bg.fillRoundedRect(-w / 2, -h / 2, w, h, 12);
    const x = Math.max(w / 2 + 6, Math.min(TABLE_W - w / 2 - 6, at.x));
    const y = at.y > TABLE_H / 2 ? at.y - 46 : at.y + 46;
    const box = this.add.container(x, y, [bg, text]);
    this.fx.add(box);
    this.tweens.add({ targets: box, alpha: 0, y: y - 14, delay: 1800, duration: 500, onComplete: () => box.destroy() });
  }
}

/** Cria o jogo Phaser da mesa do Presidente dentro de `host`. */
export function createPresTable(host: HTMLElement, onComputer: () => void = () => {}): PresTableHandle {
  const scene = new PresScene(onComputer);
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
    apply: (view, seatInfo, events) => scene.apply(view, seatInfo, events),
    emote: (e) => scene.emote(e),
    destroy: () => game.destroy(true),
  };
}

function shorten(name: string, max = 12): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

