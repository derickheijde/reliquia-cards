import type { Painter } from './painter.ts';
import { PAL, drawBottle, drawChair, drawCounterWithComputer, drawFloor, drawLogo, drawMug, drawTable } from './props.ts';
import { COMPUTER, TABLE_H, TABLE_W, layoutFor, usedSlots } from '../table/layout.ts';

/** Fundo da mesa de jogo: piso xadrez, mesa(s) amarela(s), cadeiras, copos, garrafa e logotipo. */
export function drawTableBackdrop(p: Painter, playerCount: number): void {
  const layout = layoutFor(playerCount);
  drawFloor(p, 0, 0, TABLE_W, TABLE_H, 40, 11);
  // vinheta suave nas bordas
  p.rect(0, 0, TABLE_W, 6, 0x000000, 0.25);
  p.rect(0, TABLE_H - 6, TABLE_W, 6, 0x000000, 0.25);

  for (const slot of layout.slots) drawChair(p, slot.chair.x, slot.chair.y, slot.side, 1.25);
  for (const t of layout.tables) drawTable(p, t.x, t.y, t.w, t.h);
  for (const l of layout.logos) drawLogo(p, l.x, l.y, layout.logoR, layout.logoThick);
  for (const b of layout.bottles) drawBottle(p, b.x, b.y);
  for (const s of usedSlots(playerCount)) drawMug(p, s.mug.x, s.mug.y); // um copo por jogador sentado

  drawCounterWithComputer(p, COMPUTER.x, COMPUTER.y, COMPUTER.w, COMPUTER.h);

  p.text('BAR DA LI', 16, TABLE_H - 18, { size: 14, color: '#6e3b17', bold: true, align: 'left' });
  void PAL;
}
