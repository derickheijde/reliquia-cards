import test from "node:test";
import assert from "node:assert/strict";
import { renderToString } from "react-dom/server";
import { Table } from "../client/src/Mesa";
import CardView from "../client/src/CardView";
import { applyAction, newGame, type Action, type Game } from "../client/src/game";
import { CATEGORIES, type Card } from "../client/src/cards";

const defs: Record<string, Card> = {
  u: { id: "u", category: "unit", name: "Guerreiro de Nome Muito Muito Comprido Mesmo", serial: "1", effect: "Linha 1\nLinha 2", attack: 3, health: 4, attackArrows: ["N", "E"], placeArrows: ["S"], range: "ranged", subtypes: ["Humano"] },
  r: { id: "r", category: "relic", name: "Espada", serial: "2", effect: "x" },
  f: { id: "f", category: "field", name: "Floresta", serial: "3", effect: "x", arrows: { up: true, down: true } },
  p: { id: "p", category: "protagonist", name: "Heroi", serial: "4", effect: "x", attack: 1, health: 5, attackArrows: [], placeArrows: [] },
  a: { id: "a", category: "ability", name: "Raio", serial: "5", effect: "x" },
} as Record<string, Card>;
const noop = () => {};
const run = (g: Game, a: Action) => { const r = applyAction(g, a); assert.equal(r.error, undefined); return r.g; };
const render = (g: Game, seat?: 0 | 1) => renderToString(<Table game={g} setGame={noop} onExit={noop} fixedSeat={seat} names={["Ana", "Bia"]} notice="aviso" />);

test("CardView renderiza todas as categorias e nome longo", () => {
  for (const c of CATEGORIES) assert.match(renderToString(<CardView card={{ ...defs.u, category: c, name: "Um Nome Gigantesco Para Testar o Ajuste" }} />), /Um Nome Gigantesco/);
  assert.match(renderToString(<CardView card={defs.f} />), /Campo/);
});

test("Mesa renderiza em todas as fases, nas duas visões, com pilha, combate e danos", () => {
  let g = newGame([{ u: 8, r: 8, f: 8, p: 1, a: 8 }, { u: 8, r: 8, f: 8, p: 1, a: 8 }], defs);
  g.free = true;
  const take = (seat: 0 | 1, id: string) => { const p = g.players[seat]; const uid = p.deck.find((x) => g.inst[x] === id) ?? p.hand.find((x) => g.inst[x] === id)!; p.deck = p.deck.filter((x) => x !== uid); if (!p.hand.includes(uid)) p.hand.push(uid); return uid; };
  const a = take(0, "u"), b = take(1, "u"), rel = take(0, "r"), fld = take(1, "f");
  g = run(g, { t: "place", uid: a, col: 2, row: 1, facing: "N", how: "normal" });
  g = run(g, { t: "place", uid: b, col: 2, row: 0, facing: "S", how: "normal" });
  g = run(g, { t: "attach", relic: rel, unit: a });
  g = run(g, { t: "field", uid: fld, flipped: true });
  g = run(g, { t: "markerAdd", uid: a, kind: "veneno" });
  g = run(g, { t: "markerAdd", uid: a, kind: "bonus" });
  g = run(g, { t: "markerAdd", uid: a, kind: "custom", name: "Chama" });
  g.free = false;
  g = run(g, { t: "declare", seat: 0, kind: "effect", text: "Efeito de teste" });
  for (const phase of ["draw", "standby", "main1A", "main1B", "battleStart", "battleDamage", "battleResolve", "main2A", "main2B", "end"] as const) {
    g.phase = phase;
    for (const seat of [undefined, 0, 1] as const) {
      const html = render(g, seat);
      assert.match(html, /Pilha/); assert.match(html, /Marcador de Veneno/); assert.match(html, /Chama/); assert.match(html, /Efeito de teste/); assert.match(html, /aviso/);
      if (phase.startsWith("battle")) assert.match(html, /Combate/);
    }
  }
  g = run(g, { t: "revealHand", seat: 0 });
  assert.match(render(g, 1).replace(/<!-- -->/g, ""), /revelou a mão/);
  g.phase = "battleDamage"; g.stack = []; g = run(g, { t: "calcDamage" });
  assert.match(render(g, 0), /Danos calculados/);
  g.units[0].hp = 0;
  assert.match(render(g, 1), /Destruir Unidades com 0 de saúde/);
  g.players[1].life = 0; g.exhausted = [0];
  assert.match(render(g, 0), /condição de derrota/);
});

test("CardView usa a moldura do tipo, a estrela colorida e o ícone de especialidade", () => {
  const html = renderToString(<CardView card={{ ...defs.u, attackArrows: ["N", "E"], placeArrows: ["S"], range: "ranged" }} />);
  assert.match(html, /\/cards\/frame-unit\.webp/);
  assert.match(html, /\/cards\/icon-ranged\.png/);
  assert.equal((html.match(/<polygon/g) ?? []).length, 3 + 1); // 2 setas de ataque + 1 de posicionamento + a placa da estrela
  assert.match(renderToString(<CardView card={{ ...defs.u, range: "melee" }} />), /icon-melee/);
  const ab = renderToString(<CardView card={defs.a} />);
  assert.match(ab, /frame-ability/); assert.ok(!/icon-(melee|ranged)/.test(ab) && !/star-atk/.test(ab)); // Habilidade não tem ataque, saúde nem setas
  assert.match(renderToString(<CardView card={{ ...defs.p, serial: "000-10" }} />), /000_10/); // número de série como no layout
  assert.match(renderToString(<CardView card={defs.u} />), /<i>\(?|Linha 1/);
});

test("fichas: marca FICHA na carta, lista de fichas aguardando e Relíquia vinculada visível", () => {
  assert.match(renderToString(<CardView card={defs.u} token />), /FICHA/);
  assert.ok(!/FICHA/.test(renderToString(<CardView card={defs.u} />)));
  let g = newGame([{ u: 8, r: 8, f: 8, p: 1, a: 8 }, { u: 8, r: 8, f: 8, p: 1, a: 8 }], defs);
  g.free = true;
  const uid = g.players[0].deck.find((x) => g.inst[x] === "u")!;
  g.players[0].deck = g.players[0].deck.filter((x) => x !== uid); g.players[0].hand.push(uid);
  g = run(g, { t: "place", uid, col: 2, row: 4, facing: "N", how: "normal" });
  const tk = "t" + g.nextId;
  g = run(g, { t: "token", seat: 0, def: defs.r });
  assert.match(render(g, 0), /Fichas aguardando um lugar/);
  g = run(g, { t: "attach", relic: tk, unit: uid });
  assert.ok(!/Fichas aguardando/.test(render(g, 0)));
  const tu = "t" + g.nextId;
  g = run(g, { t: "token", seat: 0, def: defs.u });
  g = run(g, { t: "placeToken", uid: tu, col: 4, row: 2, facing: "N" });
  assert.match(render(g, 0), /utk/); // Unidade-ficha leva a etiqueta FICHA no tabuleiro
});

test("pilha visual: cartas na corrente, marca NA PILHA na mão e botão RESOLVER", () => {
  let g = newGame([{ u: 8, r: 8, f: 8, p: 1, a: 8 }, { u: 8, r: 8, f: 8, p: 1, a: 8 }], defs);
  g.phase = "main1A";
  const ab = g.players[0].deck.find((x) => g.inst[x] === "a")!;
  g.players[0].deck = g.players[0].deck.filter((x) => x !== ab); g.players[0].hand.push(ab);
  g = run(g, { t: "declare", seat: 0, kind: "ability", text: "Ativar Habilidade: Raio", card: ab });
  const html = render(g, 0);
  assert.match(html, /NA PILHA/); assert.match(html, /class="link top/); assert.match(html, /Ativar Habilidade: Raio/);
  assert.ok(!/RESOLVER/.test(html));
  g = run(g, { t: "pass", seat: 1 }); g = run(g, { t: "pass", seat: 0 });
  assert.match(render(g, 0), /RESOLVER/);
});

test("mesa em tela cheia: fases com botão Avançar, pilhas de deck/cemitério/exílio, mão embaixo", () => {
  const g = newGame([{ u: 8, r: 8, f: 8, p: 1, a: 8 }, { u: 8, r: 8, f: 8, p: 1, a: 8 }], defs);
  const html = render(g, 0).replace(/<!-- -->/g, ""); // o React separa textos com comentários
  for (const t of ["Avançar ▸", "Cemitério", "Exílio", "Deck", "Revelar mão", "Mão de Ana (5)", "Registro", "Modo livre"]) assert.ok(html.includes(t), t);
  assert.ok(!/Revelar topo|Olhar topo|Embaralhar/.test(html)); // as ações do deck ficam no menu ao clicar no deck
  assert.equal((html.match(/class="pbox /g) ?? []).length, 2); // uma caixa por jogador
});

test("zonas ao redor do tabuleiro e alvo na pilha", () => {
  let g = newGame([{ u: 8, r: 8, f: 8, p: 1, a: 8 }, { u: 8, r: 8, f: 8, p: 1, a: 8 }], defs);
  g.phase = "main1A";
  const un = g.players[0].deck.find((x) => g.inst[x] === "u")!;
  g.players[0].deck = g.players[0].deck.filter((x) => x !== un); g.players[0].hand.push(un);
  g.free = true; g = run(g, { t: "place", uid: un, col: 2, row: 4, facing: "N", how: "normal" }); g.free = false;
  const html = render(g, 0).replace(/<!-- -->/g, "");
  for (const z of ["Cemitério J1", "Exílio J1", "Deck J1", "Cemitério J2", "Exílio J2", "Deck J2", "Campo J1", "Campo J2"]) assert.ok(html.includes(z), z);
  g = run(g, { t: "declare", seat: 0, kind: "ability", text: "Ativar Habilidade com alvo", src: un, target: "p:1" });
  const h2 = render(g, 1).replace(/<!-- -->/g, ""); // o jogador 2 vê o mesmo arranjo e o alvo
  assert.ok(h2.includes("alvo: Bia") && h2.includes("targeted") && h2.includes("Cemitério J1"));
});
