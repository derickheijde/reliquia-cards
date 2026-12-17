import test from "node:test";
import assert from "node:assert/strict";
import { applyAction, computeAttacks, joinGame, newGame, priorityOf, splitGame, type Action, type Game, type Seat } from "../client/src/game";
import { validateDeck } from "../client/src/deckStore";
import { matchCard, type Card } from "../client/src/cards";

const C = (o: Partial<Card> & Pick<Card, "id" | "category" | "name">): Card => ({ serial: o.id, effect: "x", ...o }) as Card;
const defs: Record<string, Card> = Object.fromEntries([
  C({ id: "uni-1", category: "unit", name: "Guerreiro", attack: 3, health: 4, attackArrows: ["N"], placeArrows: ["E"], range: "melee" }),
  C({ id: "uni-2", category: "unit", name: "Arqueiro", attack: 2, health: 3, attackArrows: ["N"], placeArrows: [], range: "ranged" }),
  C({ id: "pro-1", category: "protagonist", name: "Heroi", attack: 1, health: 5, attackArrows: [], placeArrows: [] }),
  C({ id: "hab-1", category: "ability", name: "Raio" }),
  C({ id: "rel-1", category: "relic", name: "Espada" }),
  C({ id: "cam-1", category: "field", name: "Floresta", arrows: { up: true, down: false } }),
].map((c) => [c.id, c]));
const deck = { "uni-1": 6, "uni-2": 6, "pro-1": 1, "hab-1": 6, "rel-1": 6, "cam-1": 6 };

const fresh = (): Game => { const g = newGame([deck, deck], defs); g.phase = "main1A"; return g; };
function give(g: Game, seat: Seat, cid: string): string {
  const p = g.players[seat];
  const inDeck = p.deck.find((u) => g.inst[u] === cid);
  if (inDeck) { p.deck = p.deck.filter((u) => u !== inDeck); p.hand.push(inDeck); return inDeck; }
  return p.hand.find((u) => g.inst[u] === cid)!;
}
const run = (g: Game, a: Action): Game => { const r = applyAction(g, a); assert.equal(r.error, undefined, `${a.t}: ${r.error}`); return r.g; };
const bad = (g: Game, a: Action, re: RegExp) => { const r = applyAction(g, a); assert.match(r.error ?? "(sem erro)", re); };
function put(g: Game, seat: Seat, cid: string, col: number, row: number, facing: "N" | "S" = seat === 0 ? "N" : "S"): { g: Game; uid: string } {
  const uid = give(g, seat, cid);
  const free = g.free; g.free = true;
  const r = applyAction(g, { t: "place", uid, col, row, facing, how: "normal" });
  assert.equal(r.error, undefined);
  r.g.free = free;
  return { g: r.g, uid };
}
const advance = (g: Game, seat: Seat): Game => {
  g = run(g, { t: "declare", seat, kind: "phase", text: "avançar", action: { t: "advance" } });
  g = run(g, { t: "pass", seat: priorityOf(g) });
  g = run(g, { t: "pass", seat: priorityOf(g) });
  return run(g, { t: "resolveTop" });
};

test("deck: 49, 50, 51 cartas e limite de cópias", () => {
  const info = (id: string) => ({ name: id, category: "unit" });
  const mk = (n: number) => { const d: Record<string, number> = {}; let left = n, i = 0; while (left > 0) { const q = Math.min(3, left); d[`c${i++}`] = q; left -= q; } return d; };
  assert.match(validateDeck("D", mk(49), info).join(), /Falta 1 carta/);
  assert.deepEqual(validateDeck("D", mk(50), info), []);
  assert.match(validateDeck("D", mk(51), info).join(), /1 carta a mais/);
  assert.match(validateDeck("D", { ...mk(46), x: 4 }, info).join(), /máximo é 3/);
  assert.match(validateDeck("", mk(50), info).join(), /nome/);
});
test("deck: sem limite de cópias e Protagonista 1 por nome", () => {
  const info = (id: string) => (id === "u" ? { name: "U", category: "unit", unlimited: true } : id.startsWith("p") ? { name: "Heroi", category: "protagonist" } : { name: id, category: "unit" });
  assert.deepEqual(validateDeck("D", { u: 50 }, info), []);
  assert.match(validateDeck("D", { u: 48, p1: 1, p2: 1 }, info).join(), /1 carta de cada nome/);
  assert.match(validateDeck("D", { u: 48, p1: 2 }, info).join(), /1 carta de cada nome/);
});
test("busca por nome, subtipo e acento", () => {
  const c = C({ id: "a", category: "unit", name: "Eli, Leitora Assídua", subtypes: ["Escritora"] });
  assert.ok(matchCard(c, "leitora") && matchCard(c, "assidua") && matchCard(c, "escritora eli") && !matchCard(c, "xyz"));
});
test("início: 5 cartas na mão, 20 de vida, deck restante", () => {
  const g = newGame([deck, deck], defs);
  for (const s of [0, 1] as const) { assert.equal(g.players[s].hand.length, 5); assert.equal(g.players[s].life, 20); assert.equal(g.players[s].deck.length, 31 - 5); }
});
test("posicionamento: só linha de trás, 1 normal por turno, por efeito só nas setas azuis", () => {
  let g = fresh();
  const a = give(g, 0, "uni-1"), b = give(g, 0, "uni-1"), c = give(g, 0, "uni-1");
  bad(g, { t: "place", uid: a, col: 2, row: 3, facing: "N", how: "normal" }, /linha de trás/);
  g = run(g, { t: "place", uid: a, col: 2, row: 4, facing: "N", how: "normal" });
  bad(g, { t: "place", uid: b, col: 3, row: 4, facing: "N", how: "normal" }, /já fez/);
  g = run(g, { t: "place", uid: b, col: 3, row: 4, facing: "N", how: "effect" }); // seta azul E do Guerreiro em (2,4)
  bad(g, { t: "place", uid: c, col: 5, row: 4, facing: "N", how: "effect" }, /setas azuis/);
  bad(g, { t: "place", uid: c, col: 2, row: 4, facing: "N", how: "effect" }, /casa livre/);
});
test("movimento e rotação: limites por turno", () => {
  let { g, uid } = put(fresh(), 0, "uni-1", 2, 4);
  bad(g, { t: "moveUnit", uid, col: 2, row: 3 }, /entraram neste turno/);
  g = run(g, { t: "nextTurn" });
  bad(g, { t: "moveUnit", uid, col: 2, row: 2 }, /1 casa/);
  g = run(g, { t: "moveUnit", uid, col: 3, row: 3 }); // diagonal
  bad(g, { t: "moveUnit", uid, col: 3, row: 2 }, /já se moveu/);
  g = run(g, { t: "rotate", uid, facing: "E" });
  bad(g, { t: "rotate", uid, facing: "W" }, /já rotacionou/);
  g.free = true; g = run(g, { t: "rotate", uid, facing: "W" });
});
test("indicadores: começam iguais aos impressos, mudam sem alterar a carta", () => {
  let { g, uid } = put(fresh(), 0, "uni-1", 2, 4);
  assert.deepEqual([g.units[0].atk, g.units[0].hp], [3, 4]);
  g = run(g, { t: "stat", uid, stat: "hp", delta: -2 });
  g = run(g, { t: "stat", uid, stat: "atk", delta: -9 });
  assert.deepEqual([g.units[0].atk, g.units[0].hp], [0, 2]);
  assert.equal(g.defs["uni-1"].health, 4);
  assert.equal(g.units[0].hp > 0, true); // não destrói sozinho
});
test("pilha: prioridade, passes, resolução e bloqueio durante a resolução", () => {
  let g = fresh();
  const uid = give(g, 0, "uni-1");
  const place = { t: "place", uid, col: 0, row: 4, facing: "N", how: "normal" } as const;
  bad(g, { t: "declare", seat: 1, kind: "place", text: "x", action: place }, /prioridade/);
  g = run(g, { t: "declare", seat: 0, kind: "place", text: "Posicionar", action: place });
  assert.equal(g.stack.length, 1); assert.equal(g.units.length, 0); assert.equal(priorityOf(g), 1);
  bad(g, { t: "pass", seat: 0 }, /prioridade/);
  g = run(g, { t: "pass", seat: 1 }); assert.equal(priorityOf(g), 0);
  g = run(g, { t: "pass", seat: 0 }); assert.equal(g.resolving, true);
  bad(g, { t: "declare", seat: 0, kind: "effect", text: "x" }, /resolvendo/);
  g = run(g, { t: "resolveTop" });
  assert.equal(g.units.length, 1); assert.equal(g.stack.length, 0); assert.equal(g.resolving, false); assert.equal(priorityOf(g), 0);
});
test("pilha LIFO: resposta resolve antes", () => {
  let g = fresh();
  g = run(g, { t: "declare", seat: 0, kind: "effect", text: "primeiro" });
  g = run(g, { t: "declare", seat: 1, kind: "effect", text: "resposta" });
  g = run(g, { t: "pass", seat: 0 }); g = run(g, { t: "pass", seat: 1 });
  g = run(g, { t: "resolveTop" });
  assert.equal(g.stack[0].text, "primeiro"); assert.equal(g.resolving, true);
  g = run(g, { t: "resolveTop" });
  assert.equal(g.stack.length, 0);
});
test("fases passam pela pilha e prioridade alterna entre turnos", () => {
  let g = newGame([deck, deck], defs); // turno 1: jogador 0 é o do turno
  assert.equal(g.phase, "draw");
  bad(g, { t: "declare", seat: 0, kind: "phase", text: "x", action: { t: "advance" } }, /os dois jogadores precisam comprar/);
  g = run(g, { t: "drawStep", seat: 0 });
  bad(g, { t: "drawStep", seat: 0 }, /já comprou/);
  bad(g, { t: "declare", seat: 0, kind: "phase", text: "x", action: { t: "advance" } }, /os dois jogadores precisam comprar/);
  g = run(g, { t: "drawStep", seat: 1 });
  assert.deepEqual([g.players[0].hand.length, g.players[1].hand.length], [6, 6]); // os dois compraram
  g = advance(g, 0); assert.equal(g.phase, "standby");
  bad(g, { t: "drawStep", seat: 0 }, /Etapa de compra/);
});
test("fases: 1B e 2B começam com o oponente; fim do turno troca o jogador", () => {
  let g = newGame([deck, deck], defs);
  g.phase = "main1B"; assert.equal(priorityOf(g), 1);
  g.phase = "main2B"; assert.equal(priorityOf(g), 1);
  g.phase = "main1A"; assert.equal(priorityOf(g), 0);
  g.phase = "end";
  g = run(g, { t: "declare", seat: 0, kind: "phase", text: "fim", action: { t: "advance" } });
  bad(g, { t: "declare", seat: 1, kind: "phase", text: "de novo", action: { t: "advance" } }, /pilha vazia/);
  g = run(g, { t: "pass", seat: 1 }); g = run(g, { t: "pass", seat: 0 }); g = run(g, { t: "resolveTop" });
  assert.deepEqual([g.turn, g.active, g.phase, priorityOf(g)], [2, 1, "draw", 1]); // prioridade alterna a cada turno
  g.phase = "main1B"; assert.equal(priorityOf(g), 0);
});
test("restrições de fase: Unidade só nas Principais; Habilidade não na Concretização", () => {
  const g = newGame([deck, deck], defs);
  const uid = give(g, 0, "uni-1");
  bad(g, { t: "declare", seat: 0, kind: "place", text: "x", action: { t: "place", uid, col: 0, row: 4, facing: "N", how: "normal" } }, /Fases Principais/);
  g.phase = "battleResolve"; bad(g, { t: "declare", seat: 0, kind: "ability", text: "x" }, /Habilidades/);
  g.phase = "battleDamage"; run(g, { t: "declare", seat: 0, kind: "ability", text: "x" });
});
test("esgotamento: comprar sem cartas registra a derrota, sem encerrar", () => {
  let g = fresh(); g.players[1].deck = [];
  g = run(g, { t: "draw", seat: 1 });
  assert.deepEqual(g.exhausted, [1]);
});
test("Campo: um por jogador; Relíquia: vincular, revelar e ir ao cemitério com a Unidade", () => {
  let g = fresh();
  const f1 = give(g, 0, "cam-1"), f2 = give(g, 0, "cam-1");
  g = run(g, { t: "field", uid: f1, flipped: true });
  bad(g, { t: "field", uid: f2, flipped: false }, /Remova o Campo/);
  const { g: g2, uid } = put(g, 0, "uni-1", 2, 4); g = g2;
  const rel = give(g, 0, "rel-1");
  g = run(g, { t: "attach", relic: rel, unit: uid });
  assert.equal(g.units[0].relics.length, 1);
  g = run(g, { t: "detach", relic: rel });
  assert.ok(g.revealed.includes(rel) && g.players[0].hand.includes(rel));
  g = run(g, { t: "attach", relic: rel, unit: uid });
  assert.ok(!g.revealed.includes(rel));
  g = run(g, { t: "move", uid, to: "grave" });
  assert.ok(g.players[0].grave.includes(uid) && g.players[0].grave.includes(rel) && g.units.length === 0);
});
test("combate: ataques simultâneos, dano só em oponentes, destruição manual", () => {
  let g = fresh();
  g = put(g, 0, "uni-1", 2, 3).g;
  const e = put(g, 1, "uni-1", 2, 2); g = e.g;
  const ally = put(g, 0, "uni-1", 0, 3); g = ally.g; // seta N para (0,2): vazio
  assert.equal(computeAttacks(g).length, 2); // a Unidade aliada aponta para casa vazia: sem ataque
  g.phase = "battleResolve"; bad(g, { t: "calcDamage" }, /Etapa de dano/);
  g.phase = "battleDamage"; g = run(g, { t: "calcDamage" });
  g.phase = "battleResolve"; g = run(g, { t: "applyDamage" });
  assert.deepEqual(g.units.slice(0, 2).map((u) => u.hp), [1, 1]); // recebem 3 de dano simultâneo cada
  assert.equal(g.units.length, 3);
  g = run(g, { t: "stat", uid: e.uid, stat: "hp", delta: -1 });
  g = run(g, { t: "destroyZero" });
  assert.ok(g.players[1].grave.includes(e.uid) && g.units.length === 2);
});
test("combate: zona imaginária e escolha de alvo à distância", () => {
  let g = fresh();
  g = put(g, 0, "uni-1", 2, 0).g; // linha de trás do oponente, seta N
  let at = computeAttacks(g);
  assert.deepEqual(at[0].cands, ["p:1"]);
  const archer = put(g, 0, "uni-2", 4, 1); g = archer.g;
  g = put(g, 1, "uni-1", 4, 0).g;
  at = computeAttacks(g).filter((a) => a.uid === archer.uid);
  assert.equal(at[0].cands.length, 2); // unidade inimiga e jogador, à escolha
  g = run(g, { t: "choose", key: at[0].key, pick: "p:1" });
  g.phase = "battleDamage"; g = run(g, { t: "calcDamage" });
  assert.equal(g.combat.pending!.player[1], 3 + 2);
  g.phase = "battleResolve"; g = run(g, { t: "applyDamage" });
  assert.equal(g.players[1].life, 15);
});
test("sincronização: split/join e estado antigo sem campos novos", () => {
  const g = fresh();
  const { init, dyn } = splitGame(g);
  assert.deepEqual(joinGame(init, dyn), g);
  const old = { ...dyn } as Record<string, unknown>; delete old.phase; delete old.stack; delete old.combat;
  const j = joinGame(init, old as never);
  assert.equal(j.phase, "draw"); assert.deepEqual(j.stack, []);
});

test("marcadores: adicionar, aumentar, diminuir, +X/+X, personalizado, somem em zero", () => {
  let { g, uid } = put(fresh(), 0, "uni-1", 2, 4);
  for (const kind of ["veneno", "bravura", "arquivo", "rascunho", "pagina"] as const) g = run(g, { t: "markerAdd", uid, kind });
  assert.equal(g.units[0].markers!.length, 5);
  g = run(g, { t: "markerAdd", uid, kind: "veneno" }); // 2º marcador de Veneno
  g = run(g, { t: "markerAdj", uid, key: "veneno", field: "n", delta: 3 });
  assert.equal(g.units[0].markers!.find((m) => m.key === "veneno")!.n, 5);
  g = run(g, { t: "markerAdj", uid, key: "veneno", field: "n", delta: -2 });
  assert.equal(g.units[0].markers!.find((m) => m.key === "veneno")!.n, 3);
  g = run(g, { t: "markerAdd", uid, kind: "bonus" });
  g = run(g, { t: "markerAdj", uid, key: "bonus", field: "atk", delta: 2 });
  g = run(g, { t: "markerAdj", uid, key: "bonus", field: "hp", delta: -1 });
  const b = g.units[0].markers!.find((m) => m.key === "bonus")!;
  assert.deepEqual([b.atk, b.hp], [3, 0]);
  bad(g, { t: "markerAdj", uid, key: "bonus", field: "n", delta: 1 }, /inválido/);
  bad(g, { t: "markerAdd", uid, kind: "custom", name: "  " }, /nome/);
  g = run(g, { t: "markerAdd", uid, kind: "custom", name: "Chama Azul" });
  g = run(g, { t: "markerAdd", uid, kind: "custom", name: "chama azul" }); // mesmo nome: soma
  assert.equal(g.units[0].markers!.find((m) => m.kind === "custom")!.n, 2);
  g = run(g, { t: "markerAdj", uid, key: "custom:chama azul", field: "n", delta: -5 });
  assert.ok(!g.units[0].markers!.some((m) => m.kind === "custom")); // zerou: sumiu
  assert.deepEqual([g.units[0].atk, g.units[0].hp], [3, 4]); // marcadores não mudam os indicadores sozinhos
  g = run(g, { t: "move", uid, to: "hand" });
  assert.equal(g.units.length, 0);
});

test("olhar e revelar: topo, carta da mão e mão", () => {
  let g = fresh();
  const top = g.players[0].deck[0];
  g = run(g, { t: "peekTop", seat: 0 });
  assert.equal(g.reveal, undefined); // olhar não mostra nada ao oponente
  g = run(g, { t: "revealTop", seat: 0 });
  assert.deepEqual([g.reveal!.what, g.reveal!.uids], ["top", [top]]);
  g = run(g, { t: "revealCard", uid: g.players[1].hand[0] });
  assert.deepEqual([g.reveal!.what, g.reveal!.seat], ["card", 1]);
  g = run(g, { t: "revealHand", seat: 0 });
  assert.equal(g.reveal!.uids.length, 5);
  bad(g, { t: "revealCard", uid: g.players[0].deck[0] }, /mão/);
  g.players[0].deck = [];
  bad(g, { t: "peekTop", seat: 0 }, /vazio/); bad(g, { t: "revealTop", seat: 0 }, /vazio/);
  g.players[0].hand = []; bad(g, { t: "revealHand", seat: 0 }, /vazia/);
});

test("fichas: criar, posicionar em qualquer casa e sumir ao sair do campo", () => {
  let g = fresh();
  const graves = [g.players[0].grave.length, g.players[1].grave.length];
  const uid = "t" + g.nextId;
  g = run(g, { t: "token", seat: 0, def: defs["uni-1"] });
  assert.deepEqual(g.staged, [uid]);
  bad(g, { t: "token", seat: 0, def: defs["hab-1"] }, /Habilidade/);
  bad(g, { t: "placeToken", uid, col: 0, row: 9, facing: "N" }, /casa livre/);
  g = run(g, { t: "placeToken", uid, col: 3, row: 2, facing: "N" }); // linha neutra: sem a restrição da linha de trás
  assert.equal(g.units[0].uid, uid); assert.equal(g.units[0].enteredTurn, g.turn); assert.equal(g.staged.length, 0);
  assert.deepEqual([g.units[0].atk, g.units[0].hp], [3, 4]);
  bad(g, { t: "moveUnit", uid, col: 3, row: 1 }, /entraram neste turno/); // funciona como Unidade
  g = run(g, { t: "move", uid, to: "hand" }); // ficha nunca volta à mão
  assert.equal(g.units.length, 0);
  assert.ok(!g.players[0].hand.includes(uid) && !g.players[0].deck.includes(uid));
  assert.deepEqual([g.players[0].grave.length, g.players[1].grave.length], graves);
  assert.equal(locateNone(g, uid), true);
});
const locateNone = (g: Game, uid: string) => !g.units.some((u) => u.uid === uid) && !g.staged.includes(uid) && ![0, 1].some((s) => ["hand", "deck", "grave", "exile"].some((z) => (g.players[s as Seat] as never as Record<string, string[]>)[z].includes(uid)));
test("fichas: Relíquia vincula, desvincula e some; ficha destruída não vai ao cemitério", () => {
  let { g, uid: unit } = put(fresh(), 0, "uni-1", 2, 4);
  const relTok = "t" + g.nextId;
  g = run(g, { t: "token", seat: 0, def: defs["rel-1"] });
  g = run(g, { t: "attach", relic: relTok, unit }); // direto da lista de fichas
  assert.deepEqual(g.units[0].relics, [relTok]);
  g = run(g, { t: "detach", relic: relTok });
  assert.ok(locateNone(g, relTok) && g.units[0].relics.length === 0 && !g.revealed.includes(relTok));
  const rel2 = "t" + g.nextId;
  g = run(g, { t: "token", seat: 0, def: defs["rel-1"] });
  g = run(g, { t: "attach", relic: rel2, unit });
  const normalRel = give(g, 0, "rel-1");
  g = run(g, { t: "attach", relic: normalRel, unit });
  g = run(g, { t: "move", uid: unit, to: "grave" });
  assert.ok(g.players[0].grave.includes(unit) && g.players[0].grave.includes(normalRel)); // a Relíquia comum vai ao cemitério
  assert.ok(!g.players[0].grave.includes(rel2) && locateNone(g, rel2)); // a ficha desaparece
  // Unidade-ficha com 0 de saúde
  const tk = "t" + g.nextId;
  g = run(g, { t: "token", seat: 1, def: defs["pro-1"] });
  g = run(g, { t: "placeToken", uid: tk, col: 0, row: 0, facing: "S" });
  g = run(g, { t: "stat", uid: tk, stat: "hp", delta: -9 });
  g = run(g, { t: "destroyZero" });
  assert.ok(locateNone(g, tk) && !g.players[1].grave.includes(tk));
});
test("fichas: Campo, descartar, e carta que não estava nos decks", () => {
  let g = fresh();
  const f = "t" + g.nextId;
  g = run(g, { t: "token", seat: 1, def: defs["cam-1"] });
  g = run(g, { t: "field", uid: f, flipped: true });
  assert.equal(g.players[1].field!.uid, f);
  g = run(g, { t: "move", uid: f, to: "exile" });
  assert.ok(g.players[1].field === null && locateNone(g, f) && !g.players[1].exile.includes(f));
  const d = "t" + g.nextId;
  g = run(g, { t: "token", seat: 0, def: defs["rel-1"] });
  g = run(g, { t: "discardToken", uid: d });
  assert.equal(g.staged.length, 0);
  const novo = { ...defs["rel-1"], id: "rel-99", name: "Relíquia Nova" };
  const n = "t" + g.nextId;
  g = run(g, { t: "token", seat: 0, def: novo });
  assert.equal(g.xdefs["rel-99"].name, "Relíquia Nova");
  const { init, dyn } = splitGame(g); // as fichas viajam no estado que muda; a parte fixa não as conhece
  assert.ok(!init.defs["rel-99"] && !(n in init.inst));
  assert.deepEqual(joinGame(init, dyn), g);
  assert.equal(joinGame(init, dyn).defs["rel-99"].name, "Relíquia Nova");
});

test("Habilidade da mão: fica marcada na pilha e, ao resolver, vai direto ao cemitério", () => {
  let g = fresh();
  const ab = give(g, 0, "hab-1");
  const decl = (seat: Seat, card: string): Action => ({ t: "declare", seat, kind: "ability", text: "Ativar Habilidade: Raio", card });
  bad(g, decl(1, ab), /prioridade|na sua mão/); // do oponente: sem prioridade
  bad(g, { t: "declare", seat: 0, kind: "ability", text: "x", card: g.players[0].deck[0] }, /sua mão/); // fora da mão
  bad(g, { t: "declare", seat: 0, kind: "ability", text: "x", card: give(g, 0, "uni-1") }, /não é uma Habilidade/);
  g = run(g, decl(0, ab));
  assert.equal(g.stack[0].card, ab); assert.ok(g.players[0].hand.includes(ab)); // continua na mão, marcada
  g = run(g, { t: "pass", seat: 1 }); g = run(g, { t: "pass", seat: 0 });
  g = run(g, { t: "resolveTop" });
  assert.ok(g.players[0].grave.includes(ab) && !g.players[0].hand.includes(ab));
});
test("corrente: Chamado, Fogo, Chamado, Escudo resolvem de trás para frente e vão ao cemitério", () => {
  let g = fresh();
  const [c1, c2] = [give(g, 0, "hab-1"), give(g, 0, "hab-1")];
  const fogo = give(g, 1, "hab-1");
  const escudo = give(g, 1, "hab-1");
  const d = (seat: Seat, card: string, text: string): Action => ({ t: "declare", seat, kind: "ability", text, card });
  g = run(g, d(0, c1, "Chamado"));        // J1 ativa; prioridade passa ao J2
  g = run(g, d(1, fogo, "FOGO!!!"));      // J2 responde; volta ao J1
  g = run(g, d(0, c2, "Chamado 2"));
  g = run(g, d(1, escudo, "Escudo"));
  assert.deepEqual(g.stack.map((i) => i.text), ["Chamado", "FOGO!!!", "Chamado 2", "Escudo"]);
  g = run(g, { t: "pass", seat: 0 }); g = run(g, { t: "pass", seat: 1 });
  const ordem: string[] = [];
  while (g.resolving) { ordem.push(g.stack[g.stack.length - 1].text); g = run(g, { t: "resolveTop" }); }
  assert.deepEqual(ordem, ["Escudo", "Chamado 2", "FOGO!!!", "Chamado"]);
  assert.equal(g.players[0].grave.length, 2); assert.equal(g.players[1].grave.length, 2);
  assert.equal(g.stack.length, 0); assert.equal(g.resolving, false);
});

test("Habilidade de Unidade (mão ou campo) e com alvo: vai para a pilha, valida o alvo e a carta não sai do lugar", () => {
  let { g, uid } = put(fresh(), 0, "uni-1", 2, 4);
  const enemy = put(g, 1, "uni-1", 2, 0); g = enemy.g;
  const fld = give(g, 1, "cam-1"); g = run(g, { t: "field", uid: fld, flipped: false });
  const d = (extra: Partial<Extract<Action, { t: "declare" }>>): Action => ({ t: "declare", seat: 0, kind: "ability", text: "Ativar Habilidade: Guerreiro", ...extra });
  g = run(g, d({ src: uid }));                                  // sem alvo, Unidade no campo
  assert.equal(g.stack[0].src, uid);
  g = run(g, { t: "pass", seat: 1 }); g = run(g, { t: "pass", seat: 0 }); g = run(g, { t: "resolveTop" });
  assert.ok(g.units.some((u) => u.uid === uid) && g.players[0].grave.length === 0); // a Unidade continua no campo
  for (const bad_t of ["u:nao-existe", "f:0", "p:2", "xyz"]) bad(g, d({ src: uid, target: bad_t }), /Alvo inválido/);
  for (const ok_t of [`u:${enemy.uid}`, "f:1", "p:1", "p:0"]) { const r = run(g, d({ src: uid, target: ok_t })); assert.equal(r.stack[0].target, ok_t); }
  bad(g, d({ src: enemy.uid }), /sua mão ou no seu campo/);       // Unidade do oponente
  const hab = give(g, 0, "hab-1");
  bad(g, d({ src: hab }), /Só Unidades/);                          // Habilidade da mão usa "card", não "src"
  const hand = give(g, 0, "uni-1");
  const h = run(g, d({ src: hand }));                              // Unidade na mão
  assert.ok(h.players[0].hand.includes(hand) && h.stack[0].src === hand);
  // Habilidade da mão com alvo: ao resolver vai ao cemitério
  const t = run(g, d({ card: hab, target: `u:${enemy.uid}` }));
  const r2 = run(run(run(t, { t: "pass", seat: 1 }), { t: "pass", seat: 0 }), { t: "resolveTop" });
  assert.ok(r2.players[0].grave.includes(hab) && !r2.players[0].hand.includes(hab));
});
