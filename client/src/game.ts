import { isUnitLike, type Card, type Dir } from "./cards";

export type Seat = 0 | 1;
export type Dest = "hand" | "deckTop" | "deckBottom" | "grave" | "exile";
export const COLS = 6;
export const ROWS = 5;
export const START_HAND = 5;
export const START_LIFE = 20;
export const DIR_LIST: Dir[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export const DEST_LABEL: Record<Dest, string> = { hand: "Mão", deckTop: "Topo do deck", deckBottom: "Fundo do deck", grave: "Cemitério", exile: "Exílio" };
const DELTA: Record<Dir, [number, number]> = { N: [0, -1], NE: [1, -1], E: [1, 0], SE: [1, 1], S: [0, 1], SW: [-1, 1], W: [-1, 0], NW: [-1, -1] };

// Tabuleiro 6x5. Linha 0 é a de trás do Jogador 2 e linha 4 a de trás do Jogador 1; a linha 2 é neutra.
export const backRow = (s: Seat) => (s === 0 ? ROWS - 1 : 0);
export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
export const turnDir = (d: Dir, facing: Dir): Dir => DIR_LIST[(DIR_LIST.indexOf(d) + DIR_LIST.indexOf(facing)) % 8];
export const opposite = (d: Dir): Dir => turnDir(d, "S");
const inBounds = (c: number, r: number) => c >= 0 && c < COLS && r >= 0 && r < ROWS;

export type Phase = "draw" | "standby" | "main1A" | "main1B" | "battleStart" | "battleDamage" | "battleResolve" | "main2A" | "main2B" | "end";
export const PHASES: Phase[] = ["draw", "standby", "main1A", "main1B", "battleStart", "battleDamage", "battleResolve", "main2A", "main2B", "end"];
export const PHASE_LABEL: Record<Phase, string> = {
  draw: "Etapa de compra", standby: "Etapa de espera", main1A: "Fase Principal 1A", main1B: "Fase Principal 1B",
  battleStart: "Início da batalha", battleDamage: "Etapa de dano", battleResolve: "Concretização do dano",
  main2A: "Fase Principal 2A", main2B: "Fase Principal 2B", end: "Final do turno",
};
export type StackKind = "place" | "moveUnit" | "rotate" | "field" | "attach" | "ability" | "effect" | "phase";
export interface StackItem { id: number; owner: Seat; kind: StackKind; text: string; action?: Action; card?: string; src?: string; target?: string } // card: Habilidade usada da mão (vai ao cemitério); src: carta que ativa a Habilidade (Unidade); target: alvo (u:<uid>, f:<assento>, p:<assento>)
export interface Combat { choices: Record<string, string>; pending: { unit: Record<string, number>; player: [number, number] } | null }
const MAIN: Phase[] = ["main1A", "main1B", "main2A", "main2B"];
const ABILITY_OK: Phase[] = [...MAIN, "standby", "battleStart", "battleDamage", "end"];
/** Fases B começam com o oponente; as demais, com o jogador do turno. */
export const initialPriority = (p: Phase, active: Seat): Seat => (p === "main1B" || p === "main2B" ? other(active) : active);

export type MarkerKind = "veneno" | "bravura" | "arquivo" | "rascunho" | "pagina" | "bonus" | "custom";
export const MARKER_NAME: Record<Exclude<MarkerKind, "custom">, string> = {
  veneno: "Marcador de Veneno", bravura: "Marcador de Bravura", arquivo: "Marcador de Arquivo",
  rascunho: "Marcador de Rascunho", pagina: "Marcador de Página", bonus: "Marcador +X/+X",
};
/** n: quantidade; atk/hp: usados só pelo marcador +X/+X. Os marcadores são contadores: não alteram o ataque/saúde sozinhos. */
export interface Marker { key: string; kind: MarkerKind; name: string; n: number; atk: number; hp: number }

export interface Unit {
  uid: string; owner: Seat; col: number; row: number; facing: Dir;
  atk: number; hp: number; // valores atuais, independentes dos impressos
  enteredTurn: number; movedTurn: number; rotatedTurn: number;
  relics: string[];
  markers?: Marker[];
}
export interface PlayerState {
  life: number; deck: string[]; hand: string[]; grave: string[]; exile: string[];
  field: { uid: string; flipped: boolean } | null;
  placedTurn: number; // turno do último posicionamento normal
}
export interface Game {
  defs: Record<string, Card>; // dados das cartas congelados no início da partida
  inst: Record<string, string>; // uid da cópia -> id da carta
  owner: Record<string, Seat>;
  players: [PlayerState, PlayerState];
  units: Unit[];
  turn: number; active: Seat;
  revealed: string[]; free: boolean; log: string[];
  phase: Phase; priority: Seat; stack: StackItem[]; passes: number; resolving: boolean; nextId: number;
  exhausted: Seat[]; // jogadores que tentaram comprar sem cartas
  combat: Combat;
  reveal?: { id: number; seat: Seat; what: "top" | "card" | "hand"; uids: string[] }; // última revelação, visível aos dois
  tokens: Record<string, { cardId: string; owner: Seat }>; // fichas: cópias que desaparecem ao sair do campo
  xdefs: Record<string, Card>; // dados de cartas de fichas que não estavam nos decks
  staged: string[]; // fichas criadas que ainda não têm lugar no campo
  drawn: [number, number]; // turno em que cada jogador comprou na Etapa de compra
}
export const priorityOf = (g: Game): Seat => (g.stack.length ? g.priority : initialPriority(g.phase, g.active));
export type Loc = { z: "hand" | "deck" | "grave" | "exile" | "field" | "staged"; seat: Seat } | { z: "unit" | "relic"; unit: Unit };
export type Action =
  | { t: "draw"; seat: Seat }
  | { t: "shuffle"; seat: Seat }
  | { t: "move"; uid: string; to: Dest }
  | { t: "place"; uid: string; col: number; row: number; facing: Dir; how: "normal" | "effect" }
  | { t: "moveUnit"; uid: string; col: number; row: number }
  | { t: "rotate"; uid: string; facing: Dir }
  | { t: "stat"; uid: string; stat: "atk" | "hp"; delta: number }
  | { t: "life"; seat: Seat; delta: number }
  | { t: "field"; uid: string; flipped: boolean }
  | { t: "attach"; relic: string; unit: string }
  | { t: "detach"; relic: string }
  | { t: "nextTurn" }
  | { t: "free"; on: boolean }
  | { t: "token"; seat: Seat; def: Card }
  | { t: "placeToken"; uid: string; col: number; row: number; facing: Dir }
  | { t: "discardToken"; uid: string }
  | { t: "drawStep"; seat: Seat }
  | { t: "peekTop"; seat: Seat }
  | { t: "revealTop"; seat: Seat }
  | { t: "revealCard"; uid: string }
  | { t: "revealHand"; seat: Seat }
  | { t: "markerAdd"; uid: string; kind: MarkerKind; name?: string }
  | { t: "markerAdj"; uid: string; key: string; field: "n" | "atk" | "hp"; delta: number }
  | { t: "declare"; seat: Seat; kind: StackKind; text: string; action?: Action; trigger?: boolean; card?: string; src?: string; target?: string }
  | { t: "pass"; seat: Seat }
  | { t: "resolveTop" }
  | { t: "advance" }
  | { t: "choose"; key: string; pick: string }
  | { t: "calcDamage" }
  | { t: "applyDamage" }
  | { t: "destroyZero" };
export interface Result { g: Game; error?: string }

function rnd(n: number) {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % n;
}
export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function newGame(decks: [Record<string, number>, Record<string, number>], defs: Record<string, Card>): Game {
  const inst: Record<string, string> = {}, owner: Record<string, Seat> = {};
  let n = 0;
  const players = ([0, 1] as Seat[]).map((seat) => {
    const uids: string[] = [];
    for (const [cid, q] of Object.entries(decks[seat])) for (let i = 0; i < q; i++) { const uid = `c${n++}`; inst[uid] = cid; owner[uid] = seat; uids.push(uid); }
    shuffle(uids);
    const hand = uids.splice(0, START_HAND);
    return { life: START_LIFE, deck: uids, hand, grave: [], exile: [], field: null, placedTurn: -1 } as PlayerState;
  }) as [PlayerState, PlayerState];
  return { defs, inst, owner, players, units: [], turn: 1, active: 0, revealed: [], free: false, phase: "draw", priority: 0, stack: [], passes: 0, resolving: false, nextId: 1, exhausted: [], combat: { choices: {}, pending: null }, tokens: {}, xdefs: {}, staged: [], drawn: [-1, -1], log: ["Partida iniciada. Cada jogador comprou 5 cartas."] };
}

/** Parte fixa (cartas congeladas) e parte que muda a cada ação; só a segunda trafega a cada jogada. */
export type Init = Pick<Game, "defs" | "inst" | "owner">;
export type Dyn = Omit<Game, keyof Init>;
function without<T>(o: Record<string, T>, skip: Record<string, unknown>): Record<string, T> {
  return Object.fromEntries(Object.entries(o).filter(([k]) => !(k in skip)));
}
export const splitGame = (g: Game): { init: Init; dyn: Dyn } => {
  const { defs, inst, owner, ...dyn } = g;
  // fichas e cartas de fichas vão no estado que muda (dyn); a parte fixa só tem o que existia no início
  return { init: { defs: without(defs, g.xdefs ?? {}), inst: without(inst, g.tokens ?? {}), owner: without(owner, g.tokens ?? {}) }, dyn };
};
const DEF = { phase: "draw", priority: 0, stack: [], passes: 0, resolving: false, nextId: 1, exhausted: [], combat: { choices: {}, pending: null }, tokens: {}, xdefs: {}, staged: [], drawn: [-1, -1] };
export const joinGame = (init: Init, dyn: Dyn): Game => {
  const d = { ...DEF, ...dyn } as Dyn;
  const inst = { ...init.inst }, owner = { ...init.owner };
  for (const [uid, t] of Object.entries(d.tokens)) { inst[uid] = t.cardId; owner[uid] = t.owner; }
  return { ...d, defs: { ...init.defs, ...d.xdefs }, inst, owner } as Game;
};

export const unitAt = (g: Game, c: number, r: number) => g.units.find((u) => u.col === c && u.row === r);
export const defOf = (g: Game, uid: string) => g.defs[g.inst[uid]];

export function locate(g: Game, uid: string): Loc | null {
  for (const s of [0, 1] as Seat[]) {
    const p = g.players[s];
    for (const z of ["hand", "deck", "grave", "exile"] as const) if (p[z].includes(uid)) return { z, seat: s };
    if (p.field?.uid === uid) return { z: "field", seat: s };
  }
  if (g.staged?.includes(uid)) return { z: "staged", seat: g.owner[uid] };
  for (const u of g.units) {
    if (u.uid === uid) return { z: "unit", unit: u };
    if (u.relics.includes(uid)) return { z: "relic", unit: u };
  }
  return null;
}

function removeUid(g: Game, uid: string, loc: Loc) {
  if (loc.z === "staged") g.staged = g.staged.filter((x) => x !== uid);
  else if (loc.z === "unit") g.units = g.units.filter((u) => u.uid !== uid);
  else if (loc.z === "relic") { const u = g.units.find((x) => x.uid === loc.unit.uid); if (u) u.relics = u.relics.filter((r) => r !== uid); }
  else if (loc.z === "field") g.players[loc.seat].field = null;
  else {
    const seat = (loc as { seat: Seat }).seat;
    const z = loc.z as "hand" | "deck" | "grave" | "exile";
    g.players[seat][z] = g.players[seat][z].filter((x) => x !== uid);
  }
}

/** Casas livres apontadas pelas setas azuis das Unidades do jogador (já giradas pela orientação). */
export function placeTargets(g: Game, seat: Seat): [number, number][] {
  const out: [number, number][] = [];
  for (const u of g.units) {
    if (u.owner !== seat) continue;
    for (const a of defOf(g, u.uid)?.placeArrows ?? []) {
      const [dc, dr] = DELTA[turnDir(a, u.facing)];
      const c = u.col + dc, r = u.row + dr;
      if (inBounds(c, r) && !unitAt(g, c, r)) out.push([c, r]);
    }
  }
  return out;
}

export interface Attack { key: string; uid: string; dir: Dir; cands: string[] } // alvos: "u:<uid>" ou "p:<assento>"

/** Ataques de todas as Unidades: setas vermelhas giradas pela orientação, alcance 1 (corpo a corpo) ou 2 (à distância). */
export function computeAttacks(g: Game): Attack[] {
  const out: Attack[] = [];
  for (const u of g.units) {
    const d = defOf(g, u.uid);
    const range = d?.range === "ranged" ? 2 : 1;
    for (const a of d?.attackArrows ?? []) {
      const dir = turnDir(a, u.facing);
      const [dc, dr] = DELTA[dir];
      const cands: string[] = [];
      for (let k = 1; k <= range; k++) {
        const c = u.col + dc * k, r = u.row + dr * k;
        if (inBounds(c, r)) {
          const t = unitAt(g, c, r);
          if (t && t.owner !== u.owner) cands.push(`u:${t.uid}`);
        } else if (c >= 0 && c < COLS) {
          // zona imaginária logo depois da linha de trás de cada jogador
          if (r === -1 && u.owner !== 1) cands.push("p:1");
          else if (r === ROWS && u.owner !== 0) cands.push("p:0");
        }
      }
      if (cands.length) out.push({ key: `${u.uid}:${dir}`, uid: u.uid, dir, cands });
    }
  }
  return out;
}

function calcDamage(g: Game): NonNullable<Combat["pending"]> {
  const unit: Record<string, number> = {};
  const player: [number, number] = [0, 0];
  for (const at of computeAttacks(g)) {
    const u = g.units.find((x) => x.uid === at.uid);
    const chosen = g.combat.choices[at.key];
    const pick = at.cands.includes(chosen) ? chosen : at.cands[0];
    if (!u || u.atk <= 0) continue;
    if (pick.startsWith("u:")) unit[pick.slice(2)] = (unit[pick.slice(2)] ?? 0) + u.atk;
    else player[Number(pick.slice(2))] += u.atk;
  }
  return { unit, player };
}

/** Carta ligada a um item da pilha (para mostrá-la na corrente). */
export function stackCardUid(it: StackItem): string | undefined {
  if (it.card) return it.card;
  if (it.src) return it.src;
  const a = it.action;
  if (!a) return undefined;
  if (a.t === "place" || a.t === "moveUnit" || a.t === "rotate" || a.t === "field") return a.uid;
  if (a.t === "attach") return a.relic;
  return undefined;
}

function newTurn(g: Game) {
  g.turn += 1;
  g.active = other(g.active);
  g.phase = "draw"; g.stack = []; g.passes = 0; g.resolving = false;
  g.combat = { choices: {}, pending: null };
}

export function applyAction(prev: Game, a: Action): Result {
  const g = structuredClone(prev);
  const fail = (error: string): Result => ({ g: prev, error });
  const nm = (uid: string) => defOf(g, uid)?.name ?? "Carta";
  const who = (s: Seat) => `Jogador ${s + 1}`;
  const isToken = (uid: string) => !!g.tokens?.[uid];
  const toGrave = (uid: string) => { if (!isToken(uid)) g.players[g.owner[uid]].grave.push(uid); }; // ficha não vai ao cemitério
  const log = (t: string) => { g.log.unshift(`T${g.turn}: ${t}`); g.log.length = Math.min(g.log.length, 60); };

  switch (a.t) {
    case "draw": {
      const uid = g.players[a.seat].deck.shift();
      if (!uid) {
        if (!g.exhausted.includes(a.seat)) g.exhausted.push(a.seat);
        log(`${who(a.seat)} precisava comprar e não tem cartas: derrota por esgotamento.`);
        return { g };
      }
      g.players[a.seat].hand.push(uid);
      log(`${who(a.seat)} comprou uma carta.`);
      return { g };
    }
    case "shuffle":
      shuffle(g.players[a.seat].deck);
      log(`${who(a.seat)} embaralhou o deck.`);
      return { g };
    case "move": {
      const loc = locate(g, a.uid);
      if (!loc) return fail("Carta não encontrada.");
      if (loc.z === "unit")
        for (const rid of loc.unit.relics) { toGrave(rid); log(`${nm(rid)} ${isToken(rid) ? "desapareceu" : "foi para o cemitério"} junto com ${nm(a.uid)}.`); }
      removeUid(g, a.uid, loc);
      if (isToken(a.uid)) { g.revealed = g.revealed.filter((x) => x !== a.uid); log(`A ficha ${nm(a.uid)} saiu do campo e desapareceu.`); return { g }; }
      const p = g.players[g.owner[a.uid]];
      if (a.to === "hand") p.hand.push(a.uid);
      else if (a.to === "deckTop") p.deck.unshift(a.uid);
      else if (a.to === "deckBottom") p.deck.push(a.uid);
      else p[a.to].push(a.uid);
      g.revealed = g.revealed.filter((x) => x !== a.uid);
      log(`${nm(a.uid)} foi para: ${DEST_LABEL[a.to]}.`);
      return { g };
    }
    case "place": {
      const loc = locate(g, a.uid);
      if (!loc || loc.z !== "hand") return fail("A carta precisa estar na mão.");
      if (!isUnitLike(defOf(g, a.uid))) return fail("Só Unidades e Protagonistas vão ao tabuleiro.");
      const seat = g.owner[a.uid], p = g.players[seat];
      if (!inBounds(a.col, a.row) || unitAt(g, a.col, a.row)) return fail("Escolha uma casa livre do tabuleiro.");
      if (!g.free) {
        if (a.how === "normal") {
          if (a.row !== backRow(seat)) return fail("O posicionamento normal só pode ser feito na sua linha de trás.");
          if (p.placedTurn === g.turn) return fail("Você já fez o posicionamento normal neste turno.");
          p.placedTurn = g.turn;
        } else if (!placeTargets(g, seat).some(([c, r]) => c === a.col && r === a.row))
          return fail("Posicionamento por efeito só vale para casas apontadas pelas setas azuis das suas Unidades.");
      }
      removeUid(g, a.uid, loc);
      g.revealed = g.revealed.filter((x) => x !== a.uid);
      const d = defOf(g, a.uid);
      g.units.push({ uid: a.uid, owner: seat, col: a.col, row: a.row, facing: a.facing, atk: d.attack ?? 0, hp: d.health ?? 0, enteredTurn: g.turn, movedTurn: -1, rotatedTurn: -1, relics: [], markers: [] });
      log(`${nm(a.uid)} entrou no campo (${who(seat)}).`);
      return { g };
    }
    case "moveUnit": {
      const u = g.units.find((x) => x.uid === a.uid);
      if (!u) return fail("Unidade não encontrada.");
      if (!inBounds(a.col, a.row) || unitAt(g, a.col, a.row)) return fail("Escolha uma casa livre do tabuleiro.");
      if (!g.free) {
        if (u.enteredTurn === g.turn) return fail("Unidades que entraram neste turno não podem se mover.");
        if (u.movedTurn === g.turn) return fail("Esta Unidade já se moveu neste turno.");
        if (Math.max(Math.abs(a.col - u.col), Math.abs(a.row - u.row)) !== 1) return fail("A Unidade só pode se mover 1 casa, em qualquer das 8 direções.");
        u.movedTurn = g.turn;
      }
      u.col = a.col; u.row = a.row;
      log(`${nm(u.uid)} se moveu.`);
      return { g };
    }
    case "rotate": {
      const u = g.units.find((x) => x.uid === a.uid);
      if (!u) return fail("Unidade não encontrada.");
      if (u.facing === a.facing) return fail("A Unidade já está virada para essa direção.");
      if (!g.free) {
        if (u.rotatedTurn === g.turn) return fail("Esta Unidade já rotacionou neste turno.");
        u.rotatedTurn = g.turn;
      }
      u.facing = a.facing;
      log(`${nm(u.uid)} rotacionou.`);
      return { g };
    }
    case "stat": {
      const u = g.units.find((x) => x.uid === a.uid);
      if (!u) return fail("Unidade não encontrada.");
      u[a.stat] = Math.max(0, u[a.stat] + a.delta);
      return { g };
    }
    case "life":
      g.players[a.seat].life = Math.max(0, g.players[a.seat].life + a.delta);
      log(`${who(a.seat)}: vida ${a.delta > 0 ? "+" : ""}${a.delta} (agora ${g.players[a.seat].life}).`);
      return { g };
    case "field": {
      const loc = locate(g, a.uid);
      if (!loc || (loc.z !== "hand" && loc.z !== "staged")) return fail("A carta precisa estar na mão (ou ser uma ficha aguardando).");
      if (defOf(g, a.uid)?.category !== "field") return fail("Esta carta não é um Campo.");
      const seat = g.owner[a.uid];
      if (g.players[seat].field) return fail("Remova o Campo atual antes de colocar outro.");
      removeUid(g, a.uid, loc);
      g.players[seat].field = { uid: a.uid, flipped: a.flipped };
      g.revealed = g.revealed.filter((x) => x !== a.uid);
      log(`${nm(a.uid)} foi colocado como Campo (${who(seat)}).`);
      return { g };
    }
    case "attach": {
      const loc = locate(g, a.relic), u = g.units.find((x) => x.uid === a.unit);
      if (!loc || (loc.z !== "hand" && loc.z !== "staged")) return fail("A Relíquia precisa estar na mão (ou ser uma ficha aguardando).");
      if (defOf(g, a.relic)?.category !== "relic") return fail("Esta carta não é uma Relíquia.");
      if (!u) return fail("Escolha uma Unidade no campo.");
      removeUid(g, a.relic, loc);
      u.relics.push(a.relic);
      g.revealed = g.revealed.filter((x) => x !== a.relic);
      log(`${nm(a.relic)} foi vinculada a ${nm(u.uid)}.`);
      return { g };
    }
    case "detach": {
      const loc = locate(g, a.relic);
      if (!loc || loc.z !== "relic") return fail("Relíquia não vinculada.");
      removeUid(g, a.relic, loc);
      if (isToken(a.relic)) { log(`A ficha ${nm(a.relic)} foi desvinculada e desapareceu.`); return { g }; }
      g.players[g.owner[a.relic]].hand.push(a.relic);
      g.revealed.push(a.relic); // volta à mão revelada ao oponente
      log(`${nm(a.relic)} foi desvinculada e voltou à mão (revelada).`);
      return { g };
    }
    case "nextTurn":
      newTurn(g);
      log(`Começou o turno ${g.turn} (vez do ${who(g.active)}).`);
      return { g };
    case "declare": {
      if (g.free && a.action) return applyAction(prev, a.action); // modo livre: age direto, sem pilha
      if (g.resolving) return fail("A pilha está resolvendo: nada pode ser ativado até o fim da resolução.");
      if (a.kind === "phase" && g.stack.length) return fail("O avanço de fase só pode ser proposto com a pilha vazia.");
      const holder = priorityOf(g);
      if (!g.free) {
        if (!a.trigger && a.seat !== holder) return fail(`Agora quem tem a prioridade é o Jogador ${holder + 1}.`);
        if (a.kind === "ability" ? !ABILITY_OK.includes(g.phase) : a.kind !== "effect" && a.kind !== "phase" && !MAIN.includes(g.phase))
          return fail(a.kind === "ability" ? "Habilidades não podem ser ativadas nesta etapa." : "Esta ação só pode ser feita nas Fases Principais.");
      }
      if (a.card) {
        const loc = locate(g, a.card);
        if (a.kind !== "ability" || !loc || loc.z !== "hand" || g.owner[a.card] !== a.seat) return fail("A Habilidade precisa estar na sua mão.");
        if (defOf(g, a.card)?.category !== "ability") return fail("Esta carta não é uma Habilidade.");
        if (g.stack.some((i) => i.card === a.card)) return fail("Esta Habilidade já está na pilha.");
      }
      if (a.src) {
        const loc = locate(g, a.src);
        const owner = loc?.z === "unit" ? loc.unit.owner : loc?.z === "hand" ? loc.seat : null;
        if (a.kind !== "ability" || !loc || owner !== a.seat || (loc.z !== "unit" && loc.z !== "hand")) return fail("A Unidade precisa estar na sua mão ou no seu campo para ativar a Habilidade.");
        if (!isUnitLike(defOf(g, a.src))) return fail("Só Unidades e Protagonistas ativam Habilidade por aqui.");
      }
      if (a.target !== undefined) {
        const [k, v] = a.target.split(":");
        const ok = (k === "u" && g.units.some((u) => u.uid === v)) || (k === "f" && (v === "0" || v === "1") && !!g.players[Number(v) as Seat].field) || (k === "p" && (v === "0" || v === "1"));
        if (!ok) return fail("Alvo inválido: escolha uma Unidade em campo, um Campo ou um jogador.");
      }
      if (a.action) { const r = applyAction(prev, a.action); if (r.error) return fail(r.error); }
      g.stack.push({ id: g.nextId++, owner: a.seat, kind: a.kind, text: a.text, action: a.action, card: a.card, src: a.src, target: a.target });
      g.priority = a.trigger ? holder : other(a.seat);
      g.passes = 0;
      log(`${who(a.seat)} ${a.trigger ? "desencadeou" : "ativou"}: ${a.text}`);
      return { g };
    }
    case "pass": {
      if (g.resolving || !g.stack.length) return fail("Não há pilha para passar a prioridade.");
      if (!g.free && a.seat !== g.priority) return fail(`Agora quem tem a prioridade é o Jogador ${g.priority + 1}.`);
      g.passes += 1;
      log(`${who(a.seat)} passou a prioridade.`);
      if (g.passes >= 2) { g.resolving = true; log("A pilha começou a resolver (de trás para frente)."); }
      else g.priority = other(g.priority);
      return { g };
    }
    case "resolveTop": {
      if (!g.resolving) return fail("A pilha ainda não está resolvendo: os dois jogadores precisam passar a prioridade em sequência.");
      const it = g.stack.pop()!;
      if (it.action) {
        const r = applyAction(g, it.action);
        if (r.error) log(`Não foi possível aplicar "${it.text}": ${r.error}`);
        else { Object.assign(g, r.g); log(`Resolvido: ${it.text}`); }
      } else log(`Resolvido: ${it.text}`);
      if (it.card) { // Habilidade usada da mão: depois de resolver, vai direto para o cemitério
        const loc = locate(g, it.card);
        if (loc && loc.z === "hand") { removeUid(g, it.card, loc); g.players[g.owner[it.card]].grave.push(it.card); log(`${nm(it.card)} foi para o cemitério.`); }
      }
      if (!g.stack.length) { g.resolving = false; g.passes = 0; log("Pilha resolvida; a prioridade reiniciou."); }
      return { g };
    }
    case "advance": {
      if (!g.free && g.phase === "draw" && ((g.drawn?.[0] ?? -1) !== g.turn || (g.drawn?.[1] ?? -1) !== g.turn)) return fail("Na Etapa de compra os dois jogadores precisam comprar uma carta.");
      if (!g.free && g.phase === "battleResolve" && g.combat.pending) return fail("Há danos calculados que ainda não foram aplicados. Aplique-os antes de sair desta etapa.");
      const i = PHASES.indexOf(g.phase);
      if (i === PHASES.length - 1) { newTurn(g); log(`Começou o turno ${g.turn} (vez do Jogador ${g.active + 1}).`); }
      else { g.phase = PHASES[i + 1]; g.passes = 0; log(`Fase: ${PHASE_LABEL[g.phase]}.`); }
      return { g };
    }
    case "choose":
      g.combat.choices[a.key] = a.pick;
      g.combat.pending = null; // alvo mudou: recalcule os danos
      return { g };
    case "calcDamage":
      if (!g.free && g.phase !== "battleDamage") return fail("Os danos são calculados na Etapa de dano.");
      g.combat.pending = calcDamage(g);
      log("Danos calculados.");
      return { g };
    case "applyDamage": {
      if (!g.free && g.phase !== "battleResolve") return fail("Os danos são concretizados na Concretização do dano.");
      const p = g.combat.pending;
      if (!p) return fail("Calcule os danos antes (Etapa de dano).");
      for (const u of g.units) if (p.unit[u.uid]) u.hp = Math.max(0, u.hp - p.unit[u.uid]);
      for (const s of [0, 1] as Seat[]) g.players[s].life = Math.max(0, g.players[s].life - p.player[s]);
      g.combat.pending = null;
      log("Danos concretizados. Unidades com 0 de saúde podem ser destruídas.");
      return { g };
    }
    case "destroyZero": {
      const dead = g.units.filter((u) => u.hp <= 0);
      if (!dead.length) return fail("Nenhuma Unidade está com 0 de saúde.");
      for (const u of dead) {
        for (const rid of u.relics) toGrave(rid);
        toGrave(u.uid);
      }
      g.units = g.units.filter((u) => u.hp > 0);
      log(`Destruídas: ${dead.map((u) => nm(u.uid)).join(", ")}.`);
      return { g };
    }
    case "token": {
      const def = a.def;
      if (!def || typeof def.id !== "string" || !def.category) return fail("Escolha uma carta para copiar.");
      if (def.category === "ability") return fail("Não existe ficha de Habilidade.");
      const uid = `t${g.nextId++}`;
      if (!g.defs[def.id]) { g.defs[def.id] = def; g.xdefs[def.id] = def; }
      g.inst[uid] = def.id; g.owner[uid] = a.seat; g.tokens[uid] = { cardId: def.id, owner: a.seat };
      g.staged.push(uid);
      log(`${who(a.seat)} criou uma ficha de ${def.name}.`);
      return { g };
    }
    case "placeToken": {
      const loc = locate(g, a.uid);
      if (!loc || loc.z !== "staged") return fail("Esta ficha não está aguardando um lugar.");
      const d = defOf(g, a.uid);
      if (!isUnitLike(d)) return fail("Só fichas de Unidade ou Protagonista vão ao tabuleiro.");
      if (!inBounds(a.col, a.row) || unitAt(g, a.col, a.row)) return fail("Escolha uma casa livre do tabuleiro.");
      removeUid(g, a.uid, loc);
      g.units.push({ uid: a.uid, owner: g.owner[a.uid], col: a.col, row: a.row, facing: a.facing, atk: d.attack ?? 0, hp: d.health ?? 0, enteredTurn: g.turn, movedTurn: -1, rotatedTurn: -1, relics: [], markers: [] });
      log(`A ficha ${nm(a.uid)} entrou no campo.`);
      return { g };
    }
    case "discardToken": {
      const loc = locate(g, a.uid);
      if (!loc || loc.z !== "staged") return fail("Esta ficha não está aguardando.");
      removeUid(g, a.uid, loc);
      log(`A ficha ${nm(a.uid)} foi descartada.`);
      return { g };
    }
    case "drawStep": {
      if (!g.free && g.phase !== "draw") return fail("A compra obrigatória acontece na Etapa de compra.");
      if (!g.free && g.drawn[a.seat] === g.turn) return fail("Este jogador já comprou nesta Etapa de compra.");
      const r = applyAction(g, { t: "draw", seat: a.seat });
      Object.assign(g, r.g);
      g.drawn = [...g.drawn] as [number, number];
      g.drawn[a.seat] = g.turn;
      return { g };
    }
    case "peekTop": // só registra no histórico que olhou; a carta não é mostrada ao oponente
      if (!g.players[a.seat].deck.length) return fail("O deck está vazio.");
      log(`${who(a.seat)} olhou a carta do topo do próprio deck.`);
      return { g };
    case "revealTop": {
      const top = g.players[a.seat].deck[0];
      if (!top) return fail("O deck está vazio.");
      g.reveal = { id: g.nextId++, seat: a.seat, what: "top", uids: [top] };
      log(`${who(a.seat)} revelou a carta do topo do deck: ${nm(top)}.`);
      return { g };
    }
    case "revealCard": {
      const loc = locate(g, a.uid);
      if (!loc || loc.z !== "hand") return fail("A carta precisa estar na mão.");
      g.reveal = { id: g.nextId++, seat: loc.seat, what: "card", uids: [a.uid] };
      log(`${who(loc.seat)} revelou uma carta da mão: ${nm(a.uid)}.`);
      return { g };
    }
    case "revealHand": {
      const hand = g.players[a.seat].hand;
      if (!hand.length) return fail("A mão está vazia.");
      g.reveal = { id: g.nextId++, seat: a.seat, what: "hand", uids: [...hand] };
      log(`${who(a.seat)} revelou a mão (${hand.length} carta${hand.length > 1 ? "s" : ""}).`);
      return { g };
    }
    case "markerAdd": {
      const u = g.units.find((x) => x.uid === a.uid);
      if (!u) return fail("Unidade não encontrada.");
      const name = (a.name ?? "").trim().slice(0, 20);
      if (a.kind === "custom" && !name) return fail("Dê um nome ao marcador personalizado.");
      const key = a.kind === "custom" ? `custom:${name.toLowerCase()}` : a.kind;
      if (!u.markers) u.markers = [];
      const m = u.markers.find((x) => x.key === key);
      if (m) {
        if (a.kind === "bonus") { m.atk = Math.min(99, m.atk + 1); m.hp = Math.min(99, m.hp + 1); }
        else m.n = Math.min(99, m.n + 1);
      } else {
        if (u.markers.length >= 12) return fail("Limite de 12 tipos de marcador por Unidade.");
        const bonus = a.kind === "bonus";
        u.markers.push({ key, kind: a.kind, name: a.kind === "custom" ? name : "", n: bonus ? 0 : 1, atk: bonus ? 1 : 0, hp: bonus ? 1 : 0 });
      }
      log(`${nm(u.uid)} recebeu: ${a.kind === "custom" ? name : MARKER_NAME[a.kind]}.`);
      return { g };
    }
    case "markerAdj": {
      const u = g.units.find((x) => x.uid === a.uid);
      const list = u?.markers ?? [];
      const m = list.find((x) => x.key === a.key);
      if (!u || !m) return fail("Marcador não encontrado.");
      if ((m.kind === "bonus") !== (a.field !== "n")) return fail("Campo inválido para este marcador.");
      m[a.field] = Math.max(0, Math.min(99, m[a.field] + a.delta));
      const empty = m.kind === "bonus" ? m.atk === 0 && m.hp === 0 : m.n === 0;
      if (empty) u.markers = list.filter((x) => x !== m); // chegou a zero: o marcador some
      return { g };
    }
    case "free":
      g.free = a.on;
      log(a.on ? "Modo livre ligado: as restrições de movimento estão suspensas." : "Modo livre desligado.");
      return { g };
  }
}
