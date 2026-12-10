import type { Painter } from './painter.ts';

/** Peças de cenário em "pixel art" simples: formas chapadas com contorno escuro. */

export type Side = 'top' | 'bottom' | 'left' | 'right';

export const PAL = {
  outline: 0x3a2410,
  floorA: 0xd6aa73,
  floorB: 0xbf8c5a,
  floorDot: 0x9c6c3f,
  yellow: 0xf6c91c,
  yellowLight: 0xffe066,
  yellowDark: 0xd9a400,
  yellowShadow: 0x9a7200,
  red: 0xd2232a,
  glass: 0xf4c25b,
  foam: 0xfff6dc,
  brown: 0x6e3b17,
  brownDark: 0x4a2710,
  green: 0x2f8f4e,
  greenDark: 0x1f6a37,
  white: 0xffffff,
} as const;

/** Gerador pseudo-aleatório determinístico (a arte é sempre igual). */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function drawFloor(p: Painter, x: number, y: number, w: number, h: number, tile = 40, seed = 7): void {
  const rnd = lcg(seed);
  for (let ty = 0; ty < h; ty += tile) {
    for (let tx = 0; tx < w; tx += tile) {
      const odd = (tx / tile + ty / tile) % 2 === 0;
      p.rect(x + tx, y + ty, Math.min(tile, w - tx), Math.min(tile, h - ty), odd ? PAL.floorA : PAL.floorB);
      for (let i = 0; i < 3; i++) {
        const dx = Math.floor(rnd() * (tile / 4)) * 4;
        const dy = Math.floor(rnd() * (tile / 4)) * 4;
        if (tx + dx < w && ty + dy < h) p.rect(x + tx + dx, y + ty + dy, 4, 4, PAL.floorDot, 0.35);
      }
    }
  }
}

/** Mapeia um retângulo do desenho local (cadeira "olhando para baixo") para o lado pedido. */
function mapRect(side: Side, cx: number, cy: number, u: number, v: number, w: number, h: number) {
  switch (side) {
    case 'top':
      return { x: cx + u, y: cy + v, w, h };
    case 'bottom':
      return { x: cx - u - w, y: cy - v - h, w, h };
    case 'left':
      return { x: cx + v, y: cy + u, w: h, h: w };
    case 'right':
      return { x: cx - v - h, y: cy - u - w, w: h, h: w };
  }
}

/**
 * Cadeira de plástico amarela vista de cima. `side` diz de que lado da mesa ela está
 * (o encosto fica longe da mesa). (cx, cy) é o centro; `s` é a escala.
 */
export function drawChair(p: Painter, cx: number, cy: number, side: Side, s = 1): void {
  const R = (u: number, v: number, w: number, h: number, r: number, color: number, alpha?: number) => {
    const m = mapRect(side, cx, cy, u * s, v * s, w * s, h * s);
    p.rrect(m.x, m.y, m.w, m.h, r * s, color, alpha);
  };
  R(-26, -22, 60, 56, 10, 0x000000, 0.25); // sombra
  R(-31, -29, 62, 58, 11, PAL.yellowShadow); // contorno
  R(-30, -12, 10, 40, 5, PAL.yellowDark); // braços
  R(20, -12, 10, 40, 5, PAL.yellowDark);
  R(-22, -10, 44, 36, 7, PAL.yellow); // assento
  R(-18, -6, 36, 6, 3, PAL.yellowLight, 0.7);
  R(-26, -28, 52, 17, 8, PAL.yellow); // encosto
  R(-20, -25, 4, 9, 2, PAL.yellowShadow); // frestas
  R(-6, -25, 4, 9, 2, PAL.yellowShadow);
  R(8, -25, 4, 9, 2, PAL.yellowShadow);
}

/** Mesa de plástico amarela (vista de cima), com borda mais clara. */
export function drawTable(p: Painter, x: number, y: number, w: number, h: number): void {
  p.rrect(x + 6, y + 10, w, h, 12, 0x000000, 0.28);
  p.rrect(x - 3, y - 3, w + 6, h + 6, 14, PAL.yellowShadow);
  p.rrect(x, y, w, h, 12, PAL.yellow);
  p.rrect(x + 6, y + 6, w - 12, h - 12, 8, PAL.yellowLight, 0.35);
  p.rrect(x + 10, y + 10, w - 20, h - 20, 6, PAL.yellow);
  for (const [cx, cy] of [
    [x + 4, y + 4],
    [x + w - 12, y + 4],
    [x + 4, y + h - 12],
    [x + w - 12, y + h - 12],
  ] as const) {
    p.rect(cx, cy, 8, 8, PAL.yellowDark);
  }
}

/** Caneca de chope vista de cima: aro de vidro, cerveja dourada, colarinho de espuma e alça. */
export function drawMug(p: Painter, cx: number, cy: number, s = 1): void {
  const r = 11 * s;
  p.circle(cx + 3 * s, cy + 4 * s, r + 1 * s, 0x000000, 0.25); // sombra
  p.rrect(cx + r - 2 * s, cy - 5 * s, 9 * s, 10 * s, 4 * s, PAL.outline); // alça
  p.rrect(cx + r + 1 * s, cy - 2.5 * s, 4 * s, 5 * s, 2 * s, 0xf3e6c4);
  p.circle(cx, cy, r + 1.5 * s, PAL.outline); // contorno
  p.circle(cx, cy, r, 0xf3e6c4); // vidro
  p.circle(cx, cy, r - 2.5 * s, PAL.glass); // cerveja
  p.circle(cx, cy, r - 5 * s, PAL.foam); // espuma
  p.circle(cx - 2 * s, cy - 2 * s, 1.6 * s, 0xffffff, 0.9);
}

/** Garrafa litrão de pé, vista de cima: corpo redondo de vidro, ombro, gargalo e tampinha vermelha. */
export function drawBottle(p: Painter, cx: number, cy: number, s = 1): void {
  const r = 13 * s;
  p.circle(cx + 4 * s, cy + 5 * s, r + 1 * s, 0x000000, 0.28); // sombra
  p.circle(cx, cy, r + 1.5 * s, PAL.outline); // contorno
  p.circle(cx, cy, r, 0x8a4b1c); // vidro marrom
  p.circle(cx, cy, r - 3 * s, 0x6f3a14); // ombro da garrafa
  p.circle(cx, cy, r - 4.5 * s, PAL.yellow, 0.9); // anel do rótulo, entrevisto
  p.circle(cx, cy, 6.5 * s, PAL.outline); // gargalo
  p.circle(cx, cy, 5.2 * s, PAL.red); // tampinha
  p.circle(cx, cy, 3 * s, 0xb01c22);
  p.circle(cx - 1.6 * s, cy - 1.8 * s, 1.3 * s, 0xffffff, 0.8); // brilho
  p.circle(cx - 7 * s, cy - 7 * s, 1.8 * s, 0xffe29a, 0.7); // reflexo no vidro
}

/** Pilha de cartas fechadas (azul-escuro) desenhada direto no cenário. */
export function drawCardBackFlat(p: Painter, x: number, y: number, w: number, h: number): void {
  p.rrect(x, y, w, h, 3, PAL.white);
  p.rrect(x + 2, y + 2, w - 4, h - 4, 2, 0x233a8f);
  p.rect(x + 5, y + 5, w - 10, h - 10, 0x2f4cb3, 0.7);
}

/**
 * Logotipo da mesa: referência bem-humorada a uma cerveja conhecida, mas com marca própria:
 * seta circular vermelha (sentido horário) com uma bolha de cerveja no centro.
 * (cx, cy) é SEMPRE o centro do círculo; `r` é o raio do aro e `thick` a espessura máxima.
 * Com `label`, escreve "SKÅL" ("saúde", em sueco) logo abaixo, sem mexer no centro do símbolo.
 */
export function drawLogo(
  p: Painter,
  cx: number,
  cy: number,
  r = 24,
  thick = 8,
  label?: { dy: number; size: number },
): void {
  const k = r / 24;
  const a0 = (-40 * Math.PI) / 180; // começa à direita, um pouco acima
  const a1 = (250 * Math.PI) / 180; // dá a volta quase completa, no sentido horário
  const steps = 40;
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const pt: [number, number] = [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    if (prev) p.line(prev[0], prev[1], pt[0], pt[1], thick * (0.55 + (0.45 * i) / steps), PAL.red);
    prev = pt;
  }
  // ponta da seta, na direção da tangente (sentido horário)
  const tx = -Math.sin(a1);
  const ty = Math.cos(a1);
  const ex = cx + r * Math.cos(a1);
  const ey = cy + r * Math.sin(a1);
  const nx = Math.cos(a1);
  const ny = Math.sin(a1);
  const hw = thick * 1.6;
  p.poly(
    [
      [ex + tx * thick * 1.8, ey + ty * thick * 1.8],
      [ex + nx * hw, ey + ny * hw],
      [ex - nx * hw, ey - ny * hw],
    ],
    PAL.red,
  );
  p.circle(cx, cy, 6 * k, PAL.glass); // bolha de cerveja no centro
  p.circle(cx, cy - 2 * k, 3 * k, PAL.foam);
  if (label) p.text('SKÅL', cx, cy + label.dy, { size: label.size, color: '#d2232a', bold: true, italic: true });
}

/** Vaso de planta visto de cima: vaso redondo e folhas em estrela. */
export function drawPlant(p: Painter, cx: number, cy: number, s = 1): void {
  p.circle(cx + 4 * s, cy + 5 * s, 24 * s, 0x000000, 0.25);
  p.circle(cx, cy, 22 * s, 0x7a3a15);
  p.circle(cx, cy, 19 * s, 0x9a4f22);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n + 0.3;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const px = -sa;
    const py = ca;
    const len = (i % 2 ? 30 : 38) * s;
    p.poly(
      [
        [cx, cy],
        [cx + ca * len * 0.5 + px * 8 * s, cy + sa * len * 0.5 + py * 8 * s],
        [cx + ca * len, cy + sa * len],
        [cx + ca * len * 0.5 - px * 8 * s, cy + sa * len * 0.5 - py * 8 * s],
      ],
      i % 2 ? PAL.green : PAL.greenDark,
    );
    p.line(cx, cy, cx + ca * len * 0.9, cy + sa * len * 0.9, 1.5 * s, PAL.greenDark);
  }
  p.circle(cx, cy, 4 * s, PAL.greenDark);
}

/** Banqueta redonda vista de cima. */
export function drawStool(p: Painter, cx: number, cy: number, r = 15): void {
  p.circle(cx + 3, cy + 4, r + 1, 0x000000, 0.28);
  p.circle(cx, cy, r + 2, PAL.brownDark);
  p.circle(cx, cy, r, 0x8a4a22);
  p.circle(cx, cy, r - 4, 0xa85d2c);
  p.circle(cx - 3, cy - 3, 3, 0xc98450, 0.8);
}

/**
 * Computador antigo visto de cima (monitor de tubo, teclado e mouse), de frente para baixo.
 * (x, y) é o canto superior esquerdo; `w` é a largura (a altura é cerca de 64% disso).
 */
export function drawOldComputer(p: Painter, x: number, y: number, w = 100, glow = false): void {
  const s = w / 100;
  const X = (v: number) => x + v * s;
  const Y = (v: number) => y + v * s;
  const O = PAL.outline;
  // luz da tela caindo no tampo
  if (glow) p.ellipse(X(48), Y(48), 96 * s, 36 * s, 0x7fe9ff, 0.28);
  p.rect(X(8), Y(6), 90 * s, 62 * s, 0x000000, 0.22); // sombra
  // parte de trás do tubo
  p.rrect(X(20), Y(0), 60 * s, 24 * s, 6 * s, O);
  p.rrect(X(22), Y(2), 56 * s, 21 * s, 5 * s, 0xcdc2a2);
  for (let i = 0; i < 5; i++) p.rect(X(30 + i * 9), Y(6), 5 * s, 2 * s, 0x9a8f72); // grelhas
  p.rect(X(24), Y(4), 52 * s, 2 * s, 0xe9e0c6, 0.7);
  // moldura frontal do monitor
  p.rrect(X(6), Y(16), 88 * s, 28 * s, 4 * s, O);
  p.rrect(X(8), Y(18), 84 * s, 24 * s, 3 * s, 0xe6dcc0);
  p.rect(X(10), Y(19), 80 * s, 3 * s, 0xf6efdb); // luz no topo
  p.rect(X(10), Y(38), 80 * s, 3 * s, 0xbfb394); // sombra na frente
  p.rect(X(14), Y(40), 72 * s, 2 * s, glow ? 0x7fe9ff : 0x6f7f86); // a borda da tela, brilhando
  p.circle(X(84), Y(36), 1.6 * s, glow ? 0x59f08a : 0x7a7a6a); // luzinha de ligado
  // teclado
  p.rrect(X(12), Y(48), 64 * s, 16 * s, 3 * s, O);
  p.rrect(X(14), Y(50), 60 * s, 12 * s, 2 * s, 0xd8cdb0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 11; c++) p.rect(X(16 + c * 5.2), Y(52 + r * 3.6), 3.6 * s, 2.4 * s, r === 2 && c > 2 && c < 8 ? 0xf1ead6 : 0xa89d80);
  }
  // mouse e fio
  p.line(X(86), Y(48), X(86), Y(44), 1.2 * s, O);
  p.rrect(X(81), Y(49), 10 * s, 14 * s, 4 * s, O);
  p.rrect(X(82.5), Y(50.5), 7 * s, 11 * s, 3 * s, 0xd8cdb0);
  p.line(X(86), Y(51), X(86), Y(56), 1 * s, O);
}

/** Pedaço de balcão de madeira (canto da mesa de jogo) com o computador em cima. */
export function drawCounterWithComputer(p: Painter, x: number, y: number, w: number, h: number, glow = false): void {
  p.rect(x + 3, y + 4, w, h, 0x000000, 0.25);
  p.rect(x, y, w, h, 0x4a2710);
  p.rect(x + 3, y + 3, w - 6, h - 6, 0x8a4a22);
  p.rect(x + 3, y + 3, w - 6, 5, 0xa85d2c);
  for (let i = x + 36; i < x + w - 10; i += 38) p.rect(i, y + 9, 1, h - 16, 0x6e3b17, 0.6);
  drawOldComputer(p, x + (w - 104) / 2, y + (h - 66) / 2 + 2, 104, glow);
}
