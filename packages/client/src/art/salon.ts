import type { Painter } from './painter.ts';
import { PAL, drawBottle, drawChair, drawFloor, drawLogo, drawMug, drawOldComputer, drawPlant, drawStool, drawTable, lcg } from './props.ts';

/** Salão do bar: tela inicial. Desenho original, inspirado num boteco brasileiro. */
export const SALON_W = 800;
export const SALON_H = 640;

export interface SalonTable {
  id: number;
  label: string;
  /** Área clicável (mesa + cadeiras). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Mesa em si. */
  table: { x: number; y: number; w: number; h: number };
}

const T = 72; // lado da mesa
const mk = (id: number, cx: number, cy: number): SalonTable => ({
  id,
  label: `Mesa ${id}`,
  x: cx - 70,
  y: cy - 70,
  w: 140,
  h: 140,
  table: { x: cx - T / 2, y: cy - T / 2, w: T, h: T },
});

export const SALON_TABLES: SalonTable[] = [
  mk(1, 190, 300),
  mk(2, 610, 300),
  mk(3, 400, 400),
  mk(4, 190, 520),
  mk(5, 610, 520),
];

const WALL = 20; // espessura da parede de cima (vista de cima)
const SIDE = 16;

/** Arco de porta (quarto de círculo tracejado) visto de cima. */
function doorArc(p: Painter, hx: number, hy: number, r: number, a0: number, a1: number): void {
  const n = 10;
  for (let i = 0; i < n; i += 2) {
    const ta = a0 + ((a1 - a0) * i) / n;
    const tb = a0 + ((a1 - a0) * (i + 1)) / n;
    p.line(hx + r * Math.cos(ta), hy + r * Math.sin(ta), hx + r * Math.cos(tb), hy + r * Math.sin(tb), 2, 0x4a2710, 0.7);
  }
}

/** Tudo é visto DE CIMA (planta do bar): paredes são faixas grossas, móveis mostram só o tampo. */
export function drawSalon(p: Painter): void {
  // ---- piso
  drawFloor(p, 0, 0, SALON_W, SALON_H, 40, 5);

  // ---- paredes (topo das paredes visto de cima) com sombra para dentro do salão
  const wall = (x: number, y: number, w: number, h: number) => {
    p.rect(x, y, w, h, 0x4a2710);
    p.rect(x + 3, y + 3, w - 6, h - 6, 0xb3261e);
    p.rect(x + 3, y + 3, w - 6, 3, 0xd2433a);
  };
  wall(0, 0, SALON_W, WALL);
  wall(0, 0, SIDE, SALON_H);
  wall(SALON_W - SIDE, 0, SIDE, SALON_H);
  wall(0, SALON_H - 14, 346, 14); // parede de baixo, com a entrada no meio
  wall(454, SALON_H - 14, SALON_W - 454, 14);
  p.rect(SIDE, WALL, SALON_W - 2 * SIDE, 6, 0x000000, 0.2);
  p.rect(SIDE, WALL, 6, SALON_H - WALL - 14, 0x000000, 0.2);

  // ---- banheiro (canto de cima à esquerda): azulejo azul e branco com rejunte
  for (let ty = 0; ty < 5; ty++) {
    for (let tx = 0; tx < 8; tx++) {
      p.rect(SIDE + tx * 20, WALL + ty * 26, 20, 26, (tx + ty) % 2 ? 0xdff0f7 : 0xb9dbe9);
    }
  }
  for (let x = SIDE; x < 176; x += 20) p.rect(x, WALL, 1, 130, 0x7fa9bd, 0.45);
  for (let y = WALL; y < 150; y += 26) p.rect(SIDE, y, 160, 1, 0x7fa9bd, 0.45);
  wall(176, WALL, 12, 142); // parede da direita do banheiro
  wall(SIDE, 148, 104, 14); // parede de baixo, à esquerda da porta
  wall(164, 148, 24, 14); // parede de baixo, à direita da porta
  p.rect(SIDE, WALL, 160, 6, 0x000000, 0.18);

  // tapetinho de banho em frente ao vaso
  p.rrect(48, 92, 48, 26, 6, 0x000000, 0.2);
  p.rrect(46, 90, 48, 26, 6, 0x1f6a9a);
  p.rrect(50, 94, 40, 18, 4, 0x3f93c4);

  // vaso sanitário (de cima): caixa acoplada, tampa/assento e água
  p.rrect(54, 30, 44, 20, 5, 0x000000, 0.25);
  p.rrect(50, 24, 44, 20, 5, PAL.outline);
  p.rrect(52, 26, 40, 16, 4, 0xfdfcf6);
  p.rect(54, 28, 36, 3, 0xffffff);
  p.circle(72, 34, 3.5, 0xbdb9aa); // botão da descarga
  p.circle(72, 34, 2, 0xe8e4d6);
  p.ellipse(76, 68, 42, 46, 0x000000, 0.22);
  p.ellipse(72, 63, 42, 46, PAL.outline);
  p.ellipse(72, 63, 38, 42, 0xfdfcf6); // louça
  p.ellipse(72, 65, 28, 32, 0xcfcbbd); // assento
  p.ellipse(72, 66, 20, 24, 0x9cc7e6); // água
  p.ellipse(70, 62, 8, 10, 0xd8edf8, 0.8);
  // rolo de papel higiênico no suporte
  p.circle(116, 44, 10, PAL.outline);
  p.circle(116, 44, 8, 0xffffff);
  p.circle(116, 44, 3, 0xb89a6a);
  p.rect(116, 44, 10, 3, 0xeeeeee);

  // pia com gabinete e torneira
  p.rrect(135, 36, 38, 44, 5, 0x000000, 0.22);
  p.rrect(131, 30, 38, 44, 5, PAL.outline);
  p.rrect(133, 32, 34, 40, 4, 0xa85d2c); // gabinete
  p.rrect(136, 36, 28, 28, 7, 0xfdfcf6); // cuba
  p.rrect(139, 39, 22, 22, 6, 0xdceaf0);
  p.circle(150, 52, 2.5, 0x6d8aa6); // ralo
  p.rect(147, 34, 6, 5, 0xc9ced3); // torneira
  p.circle(150, 36, 3, 0xe8eef4);

  // lixeirinha
  p.circle(34, 130, 9, 0x000000, 0.25);
  p.circle(32, 128, 9, PAL.outline);
  p.circle(32, 128, 7, 0x6d7782);
  p.circle(32, 128, 4, 0x3f464e);

  // porta (aberta para o salão): folha de madeira com maçaneta + arco de giro
  p.line(164, 155, 164, 194, 9, PAL.outline);
  p.line(164, 155, 164, 194, 6, 0x8a4a22);
  p.line(162, 158, 162, 191, 1.5, 0xa85d2c);
  p.circle(164, 190, 2.5, 0xe6c05a);
  p.circle(164, 155, 3, 0xe6c05a);
  doorArc(p, 164, 155, 40, Math.PI / 2, Math.PI);

  // ---- cavalete de cardápio no chão (quadro de giz visto de cima)
  p.rrect(223, 51, 110, 72, 5, 0x000000, 0.25);
  p.rrect(218, 46, 110, 72, 5, 0x4a2710);
  p.rect(224, 52, 98, 60, 0x25342f);
  p.text('CERVEJA GELADA', 273, 68, { size: 11, color: '#f1efe4', bold: true });
  p.rect(236, 78, 74, 2, 0xf1efe4, 0.6);
  p.text('PETISCO É', 273, 92, { size: 10, color: '#f1efe4' });
  p.text('SEMPRE UMA BOA!', 273, 105, { size: 10, color: '#f1efe4' });

  // ---- balcão: prateleira ao fundo, geladeira e o tampo do balcão
  p.rect(352, WALL, 210, 30, 0x4a2710);
  p.rect(356, WALL + 3, 202, 24, 0x2a1a0e);
  const rnd = lcg(31);
  const bottleColors = [0x2e7d32, 0x8a4b1c, 0xc62828, 0xe6c05a, 0x1b5e20, 0xa1662f, 0xd9a400];
  for (let x = 364; x < 552; x += 16) {
    const c = bottleColors[Math.floor(rnd() * bottleColors.length)]!;
    p.circle(x + 6, WALL + 15, 7, 0x000000, 0.3); // sombra
    p.circle(x + 5, WALL + 14, 6, c);
    p.circle(x + 5, WALL + 14, 2.5, 0xf3e6c4, 0.85);
  }
  // geladeira horizontal (tampo de vidro com puxadores)
  p.rect(574, WALL, 76, 48, 0x3a4c64);
  p.rect(579, WALL + 5, 66, 38, 0xaedcf2);
  p.rect(610, WALL + 5, 3, 38, 0x6d8aa6);
  p.rrect(594, WALL + 22, 12, 4, 2, 0xe8eef4);
  p.rrect(618, WALL + 22, 12, 4, 2, 0xe8eef4);
  p.rect(582, WALL + 8, 26, 6, 0xffffff, 0.35);
  // tampo do balcão
  p.rect(338, 72, 312, 40, 0x4a2710);
  p.rect(342, 76, 304, 32, 0x8a4a22);
  p.rect(342, 76, 304, 5, 0xa85d2c);
  for (let x = 372; x < 640; x += 60) p.rect(x, 82, 1, 22, 0x6e3b17, 0.6);
  // coisinhas em cima do balcão
  p.rect(362, 88, 22, 14, 0xe8e2d4); // guardanapos
  p.rect(366, 91, 14, 8, 0xffffff);
  p.circle(408, 94, 8, 0x3a3a3a); // porta-canudos
  p.circle(408, 94, 5, 0x1c1c1c);
  p.line(406, 92, 404, 88, 2, 0xffffff);
  p.line(410, 92, 413, 88, 2, 0xffffff);
  drawOldComputer(p, 432, 78, 66); // o computador do BarTube (aqui só enfeita)
  drawMug(p, 520, 94, 0.9);
  drawMug(p, 560, 94, 0.9);
  drawBottle(p, 610, 94, 0.7);
  // banquetas
  for (const cx of [388, 470, 552]) drawStool(p, cx, 134, 15);

  // ---- lixeira (de cima), plantas, caixote de garrafas
  p.circle(754, 174, 21, 0x000000, 0.25);
  p.circle(752, 170, 20, 0x2c2c2c);
  p.circle(752, 170, 16, 0x7d1a14);
  p.circle(752, 170, 11, 0x4a0f0b);
  drawPlant(p, 46, 215, 0.75);
  drawPlant(p, 760, 600, 0.7);
  p.rect(30, 552, 76, 56, 0x4a2710);
  p.rect(34, 556, 68, 48, 0x7a3f1d);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      p.circle(48 + i * 17, 568 + j * 16, 6, PAL.greenDark);
      p.circle(48 + i * 17, 568 + j * 16, 3, 0xf3e6c4, 0.8);
    }
  }

  // ---- mesas (com cadeiras)
  for (const t of SALON_TABLES) {
    const cx = t.table.x + t.table.w / 2;
    const cy = t.table.y + t.table.h / 2;
    drawChair(p, cx, cy - 56, 'top', 0.62);
    drawChair(p, cx, cy + 56, 'bottom', 0.62);
    drawChair(p, cx - 56, cy, 'left', 0.62);
    drawChair(p, cx + 56, cy, 'right', 0.62);
    drawTable(p, t.table.x, t.table.y, t.table.w, t.table.h);
    drawLogo(p, cx, cy, 16, 5.5); // símbolo exatamente no centro da mesa
    drawBottle(p, cx - 15, cy - 25, 0.5);
    drawMug(p, cx + 20, cy + 22, 0.55);
  }

  // ---- tapete da porta
  p.rect(354, 590, 92, 36, 0x5a0f0f);
  p.rect(358, 594, 84, 28, 0x9c1c1c);
  p.rect(364, 600, 72, 16, 0x7d1a14);
  p.text('BEM-VINDO', 400, 608, { size: 11, color: '#f3d9a0', bold: true });
}
