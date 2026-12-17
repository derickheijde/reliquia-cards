import { Fragment, useMemo, useState, type ReactNode } from "react";
import CardView, { Compass } from "./CardView";
import CardModal from "./CardModal";
import { MarkerIcon, MARKER_META, PRESET, markerLabel } from "./markers";
import { useCatalog } from "./useCatalog";
import { deckTotal, loadDecks } from "./deckStore";
import { CAT, DIR_ANGLE, isUnitLike, matchCard, sortCards, type Card, type Dir } from "./cards";
import { COLS, ROWS, DEST_LABEL, DIR_LIST, PHASES, PHASE_LABEL, applyAction, computeAttacks, defOf, stackCardUid, locate, newGame, opposite, other, priorityOf, unitAt, type Action, type Dest, type StackKind, type Game, type Seat, type Unit } from "./game";

const ARROW: Record<Dir, string> = { N: "↑", NE: "↗", E: "→", SE: "↘", S: "↓", SW: "↙", W: "←", NW: "↖" };
const WHERE = { hand: "na mão", deck: "no deck", grave: "no cemitério", exile: "no exílio", field: "no espaço de Campo", unit: "no tabuleiro", relic: "vinculada a uma Unidade", staged: "ficha aguardando um lugar" } as const;
const DESTS: Dest[] = ["hand", "grave", "exile", "deckTop", "deckBottom"];
type Act = (a: Action) => boolean;
type Mode = { t: "place"; uid: string; how: "normal" | "effect" } | { t: "move"; uid: string } | { t: "attach"; uid: string } | { t: "placeToken"; uid: string } | { t: "target"; text: string; seat: Seat; card?: string; src?: string } | null;

function Facing({ value, onPick, flip }: { value: Dir; onPick: (d: Dir) => void; flip: boolean }) {
  const grid: (Dir | null)[] = ["NW", "N", "NE", "W", null, "E", "SW", "S", "SE"];
  const abs = (d: Dir) => (flip ? opposite(d) : d); // a visão do Jogador 2 é girada 180°
  return (
    <div className="dgrid">
      {grid.map((d, i) => d ? (
        <button type="button" key={d} className={value === abs(d) ? "on blue" : ""} aria-pressed={value === abs(d)} aria-label={d} onClick={() => onPick(abs(d))}>{ARROW[d]}</button>
      ) : <span key={i} />)}
    </div>
  );
}

function Step({ label, value, onChange }: { label: string; value: number; onChange: (d: number) => void }) {
  return (
    <div className="step"><span>{label}</span>
      <button className="qb" aria-label={`Diminuir ${label}`} onClick={() => onChange(-1)}>−</button>
      <b>{value}</b>
      <button className="qb" aria-label={`Aumentar ${label}`} onClick={() => onChange(1)}>+</button>
    </div>
  );
}

function MoveTo({ uid, exclude, act, after }: { uid: string; exclude?: Dest; act: Act; after?: () => void }) {
  return (
    <div className="moveto"><p className="hint">Mover para:</p>
      <div className="row">
        {DESTS.filter((d) => d !== exclude).map((d) => (
          <button key={d} className="who" onClick={() => { if (act({ t: "move", uid, to: d })) after?.(); }}>{DEST_LABEL[d]}</button>
        ))}
      </div>
    </div>
  );
}

function ZoneModal({ game, seat, z, act, onClose, onZoom }: { game: Game; seat: Seat; z: "deck" | "grave" | "exile"; act: Act; onClose: () => void; onZoom: (c: Card) => void }) {
  const [q, setQ] = useState("");
  const uids = game.players[seat][z];
  const items = uids.map((uid) => ({ uid, c: defOf(game, uid) })).filter((x) => x.c && matchCard(x.c, q));
  if (z === "deck") items.sort((a, b) => a.c.name.localeCompare(b.c.name, "pt-BR"));
  else items.reverse();
  const title = z === "deck" ? "Deck" : z === "grave" ? "Cemitério" : "Exílio";
  return (
    <div className="overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="zmodal" onClick={(e) => e.stopPropagation()}>
        <div className="adm-top"><h2>{title} do Jogador {seat + 1} ({uids.length})</h2><button className="who" onClick={onClose}>Fechar</button></div>
        {z === "deck" && <p className="hint">A ordem do deck não é mostrada. Lembre-se de embaralhar depois de buscar.</p>}
        <div className="tools">
          <input type="search" placeholder="Buscar por nome ou subtipo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
          {z === "deck" && <button className="who" onClick={() => act({ t: "shuffle", seat })}>Embaralhar</button>}
        </div>
        {items.length === 0 && <p className="hint">Nenhuma carta.</p>}
        <div className="grid tiles">
          {items.map(({ uid, c }) => (
            <div key={uid} className="tile">
              <CardView card={c} />
              <div className="qty">
                <button className="who" onClick={() => onZoom(c)}>Ampliar</button>
                {DESTS.filter((d) => !(z === "grave" && d === "grave") && !(z === "exile" && d === "exile")).map((d) => (
                  <button key={d} className="who" onClick={() => act({ t: "move", uid, to: d })}>{DEST_LABEL[d]}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

type Tools = { peek: () => void; revealTop: () => void; revealHand: () => void; token: () => void };

/** Zona ao lado do tabuleiro (deck, cemitério, exílio): mostra a carta do topo e a quantidade. */
function ZoneSlot({ label, count, top, tokenTop, back, onClick, menu }: { label: string; count: number; top?: Card; tokenTop?: boolean; back?: boolean; onClick?: () => void; menu?: ReactNode }) {
  return (
    <div className="zwrap">
      <button className="zslot" onClick={onClick} disabled={!onClick} title={`${label}: ${count} carta${count === 1 ? "" : "s"}${onClick ? ". Clique para abrir." : ""}`}>
        <span className="zs-card">
          {back ? <img src="/cards/back.webp" alt="" /> : top ? <CardView card={top} token={tokenTop} /> : <span className="zs-empty" />}
          <span className="zp-n">{count}</span>
        </span>
        <span className="zs-l">{label}</span>
      </button>
      {menu}
    </div>
  );
}

function SeatBox({ game, seat, mine, act, name, targeting, targeted, onTarget }: { game: Game; seat: Seat; mine: boolean; act: Act; name: string; targeting: boolean; targeted: boolean; onTarget: () => void }) {
  const p = game.players[seat];
  const revealed = p.hand.filter((u) => game.revealed.includes(u));
  return (
    <div className={`pbox s${seat} ${targeted ? "targeted" : ""}`}>
      <div className="pb-head">
        <strong>{name}</strong>
        {targeting && <button className="adv" title="Escolher este jogador como alvo" onClick={onTarget}>Alvo</button>}
        <span className="life">
          {[-5, -1].map((d) => <button key={d} className="qb" aria-label={`Vida ${d}`} onClick={() => act({ t: "life", seat, delta: d })}>{d}</button>)}
          <b title="Vida">{p.life}</b>
          {[1, 5].map((d) => <button key={d} className="qb" aria-label={`Vida +${d}`} onClick={() => act({ t: "life", seat, delta: d })}>+{d}</button>)}
        </span>
      </div>
      {!mine && (
        <div className="hand-mirror" title={`Mão: ${p.hand.length} cartas`} aria-label={`Mão de ${name}: ${p.hand.length} cartas`}>
          {p.hand.length === 0 ? <span className="zp-l">Mão vazia</span> : p.hand.map((uid) => <img key={uid} src="/cards/back.webp" alt="" />)}
        </div>
      )}
      {!mine && revealed.length > 0 && (
        <div className="pb-rev"><span className="zp-l">Reveladas:</span>{revealed.map((uid) => <span key={uid} className="rv-mini"><CardView card={defOf(game, uid)} /></span>)}</div>
      )}
    </div>
  );
}

function TokenModal({ cards, onPick, onClose }: { cards: Card[]; onPick: (c: Card) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const list = sortCards(cards.filter((c) => c.category !== "ability" && matchCard(c, q)), "serial-asc");
  return (
    <div className="overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="Criar ficha">
      <div className="zmodal" onClick={(e) => e.stopPropagation()}>
        <div className="adm-top"><h2>Criar ficha</h2><button className="who" onClick={onClose}>Fechar</button></div>
        <p className="hint">A ficha é uma cópia da carta escolhida, com a marca FICHA. Ela não vai para a mão, o cemitério nem o exílio: simplesmente desaparece ao sair do campo.</p>
        <div className="tools"><input type="search" placeholder="Buscar por nome ou subtipo" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar carta" /></div>
        {list.length === 0 && <p className="hint">Nenhuma carta encontrada (a biblioteca precisa estar carregada).</p>}
        <div className="grid tiles">
          {list.map((c) => (
            <div key={c.id} className="tile">
              <CardView card={c} token />
              <button className="btn" onClick={() => onPick(c)}>Criar esta ficha</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function UnitTile({ game, u, flip }: { game: Game; u: Unit; flip: boolean }) {
  const d = defOf(game, u.uid);
  const rot = DIR_ANGLE[u.facing] + (flip ? 180 : 0);
  return (
    <div className={`unit s${u.owner} ${u.enteredTurn === game.turn ? "sick" : ""} ${u.hp <= 0 ? "dead" : ""}`} title={`${d.name}${u.enteredTurn === game.turn ? " (entrou neste turno)" : ""}`}>
      {d.imageUrl && <img src={d.imageUrl} alt={d.name} />}
      <div className="ucmp" style={{ transform: `rotate(${rot}deg)` }}><Compass attack={d.attackArrows} place={d.placeArrows} size={60} /></div>
      <span className="uface" style={{ transform: `rotate(${rot}deg)` }}>▲</span>
      <span className="uatk">{u.atk}</span>
      <span className="uhp">{u.hp}</span>
      {u.relics.length > 0 && <span className="urel">◆{u.relics.length}</span>}
      {game.tokens?.[u.uid] && <span className="utk">FICHA</span>}
      {(u.markers ?? []).length > 0 && (
        <div className="umk">
          {(u.markers ?? []).slice(0, 3).map((m) => (
            <span key={m.key} className="umc" style={{ color: MARKER_META[m.kind].color }} title={markerLabel(m)}>
              <MarkerIcon kind={m.kind} size={12} />{m.kind === "bonus" ? `+${m.atk}/+${m.hp}` : m.n}
            </span>
          ))}
          {(u.markers ?? []).length > 3 && <span className="umc">+{(u.markers ?? []).length - 3}</span>}
        </div>
      )}
    </div>
  );
}

export function Table({ game, setGame, onExit, fixedSeat, names, notice }: { game: Game; setGame: (g: Game) => void; onExit: () => void; fixedSeat?: Seat; names?: [string, string]; notice?: string | null }) {
  const [view, setView] = useState<Seat>(fixedSeat ?? 0);
  const [sel, setSel] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>(null);
  const [pf, setPf] = useState<Dir>("N");
  const [msg, setMsg] = useState<string | null>(null);
  const [zone, setZone] = useState<{ seat: Seat; z: "deck" | "grave" | "exile" } | null>(null);
  const [zoom, setZoom] = useState<Card | null>(null);
  const [fx, setFx] = useState("");
  const [trig, setTrig] = useState(false);
  const [mkName, setMkName] = useState("");
  const { catalog } = useCatalog();
  const [tokenOpen, setTokenOpen] = useState(false);
  const [deckMenu, setDeckMenu] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [logSeen, setLogSeen] = useState("");
  const [peek, setPeek] = useState<string | null>(null);
  const [seenReveal, setSeenReveal] = useState(0);
  const flip = view === 1;
  const opp = other(view);
  const label = (s: Seat) => names?.[s] || `Jogador ${s + 1}`;

  const act: Act = (a) => {
    const r = applyAction(game, a);
    if (r.error) { setMsg(r.error); return false; }
    setGame(r.g); setMsg(null);
    return true;
  };

  const valid = useMemo(() => {
    const s = new Set<string>();
    if (!mode) return s;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      let ok = false;
      if (mode.t === "attach" || mode.t === "target") ok = !!unitAt(game, c, r);
      else {
        const a: Action = mode.t === "place" ? { t: "place", uid: mode.uid, col: c, row: r, facing: pf, how: mode.how } : mode.t === "placeToken" ? { t: "placeToken", uid: mode.uid, col: c, row: r, facing: pf } : { t: "moveUnit", uid: mode.uid, col: c, row: r };
        ok = !applyAction(game, a).error;
      }
      if (ok) s.add(`${c},${r}`);
    }
    return s;
  }, [game, mode, pf]);

  const decl = (kind: StackKind, text: string, seat: Seat, action?: Action, trigger?: boolean, card?: string, extra?: { src?: string; target?: string }) => {
    if (fixedSeat !== undefined && seat !== fixedSeat) { setMsg("Você só pode agir com as suas próprias cartas."); return false; }
    return act({ t: "declare", seat, kind, text, action, trigger, card, ...extra });
  };

  const tgLabel = (t: string) => {
    const [k, v] = t.split(":");
    return k === "u" ? `${defOf(game, v)?.name ?? "Unidade"} (${label(game.owner[v])})` : k === "f" ? `Campo de ${label(Number(v) as Seat)}` : label(Number(v) as Seat);
  };
  const finishTarget = (t: string) => {
    if (mode?.t !== "target") return;
    const ok = decl("ability", `${mode.text} → ${tgLabel(t)}`, mode.seat, undefined, false, mode.card, { src: mode.src, target: t });
    if (ok) { setMode(null); if (mode.card) setSel(null); }
  };

  const clickCell = (c: number, r: number) => {
    const u = unitAt(game, c, r);
    if (mode?.t === "target") { if (u) finishTarget(`u:${u.uid}`); else setMsg("Escolha uma Unidade ou Protagonista no tabuleiro, um Campo ou um jogador."); return; }
    if (mode?.t === "placeToken" && !u) { if (act({ t: "placeToken", uid: mode.uid, col: c, row: r, facing: pf })) { setMode(null); setSel(null); } return; }
    if (mode?.t === "place" && !u) { if (decl("place", `Posicionar ${defOf(game, mode.uid).name}`, game.owner[mode.uid], { t: "place", uid: mode.uid, col: c, row: r, facing: pf, how: mode.how })) { setMode(null); setSel(null); } return; }
    if (mode?.t === "move" && !u) { if (decl("moveUnit", `Mover ${defOf(game, mode.uid).name}`, game.owner[mode.uid], { t: "moveUnit", uid: mode.uid, col: c, row: r })) setMode(null); return; }
    if (mode?.t === "attach" && u) {
      const ok = game.tokens?.[mode.uid] ? act({ t: "attach", relic: mode.uid, unit: u.uid }) // ficha: efeito já resolvido, vincula direto
        : decl("attach", `Vincular ${defOf(game, mode.uid).name} a ${defOf(game, u.uid).name}`, game.owner[mode.uid], { t: "attach", relic: mode.uid, unit: u.uid });
      if (ok) { setMode(null); setSel(null); }
      return;
    }
    setMode(null);
    setSel(u ? u.uid : null);
  };

  const rows = flip ? [4, 3, 2, 1, 0] : [0, 1, 2, 3, 4];
  const cols = flip ? [5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5];
  const open = (seat: Seat, z: "deck" | "grave" | "exile") => setZone({ seat, z });

  const unread = logOpen ? 0 : (() => { const i = game.log.indexOf(logSeen); return i < 0 ? game.log.length : i; })();
  const targets = new Set(game.stack.map((i) => i.target).filter((x): x is string => !!x)); // alvos de itens que estão na pilha
  const fieldSlot = (seat: Seat) => {
    const f = game.players[seat].field;
    const c = f ? defOf(game, f.uid) : undefined;
    return (
      <div className={`ext ${targets.has(`f:${seat}`) ? "targeted" : ""}`}>
        {f && c ? (
          <button className={`fieldbtn ${sel === f.uid ? "sel" : ""}`} title={c.name} onClick={() => { if (mode?.t === "target") { finishTarget(`f:${seat}`); return; } setSel(f.uid); setMode(null); }}>
            <div style={{ transform: f.flipped ? "rotate(180deg)" : undefined }}><CardView card={c} token={!!game.tokens?.[f.uid]} /></div>
          </button>
        ) : <span>Campo J{seat + 1}</span>}
      </div>
    );
  };

  const topOf = (uids: string[]) => (uids.length ? defOf(game, uids[uids.length - 1]) : undefined);
  const zoneSlot = (seat: Seat, z: "grave" | "exile") => {
    const uids = game.players[seat][z];
    return <ZoneSlot label={`${z === "grave" ? "Cemitério" : "Exílio"} J${seat + 1}`} count={uids.length} top={topOf(uids)} tokenTop={!!game.tokens?.[uids[uids.length - 1]]} onClick={() => open(seat, z)} />;
  };
  const goDeck = (f: () => void) => () => { setDeckMenu(false); f(); };
  const deckSlot = (seat: Seat) => seat !== view ? (
    <ZoneSlot back label={`Deck J${seat + 1}`} count={game.players[seat].deck.length} />
  ) : (
    <ZoneSlot back label={`Deck J${seat + 1}`} count={game.players[seat].deck.length} onClick={() => setDeckMenu((v) => !v)} menu={deckMenu && (
      <>
        <div className="backdrop" onClick={() => setDeckMenu(false)} />
        <div className="menu" role="menu" aria-label="Opções do deck">
          <button role="menuitem" onClick={goDeck(() => act({ t: "draw", seat }))}>Comprar</button>
          <button role="menuitem" onClick={goDeck(() => act({ t: "shuffle", seat }))}>Embaralhar</button>
          <button role="menuitem" onClick={goDeck(() => open(seat, "deck"))}>Buscar no deck</button>
          <button role="menuitem" onClick={goDeck(() => tools.peek())}>Olhar a carta do topo</button>
          <button role="menuitem" onClick={goDeck(() => tools.revealTop())}>Revelar a carta do topo</button>
        </div>
      </>
    )} />
  );
  // Zonas ao redor do tabuleiro, sempre do ponto de vista de quem está jogando (o oponente fica no alto)
  const edge = (ri: number, side: "L" | "R") => {
    if (side === "L") return ri === 0 ? zoneSlot(opp, "grave") : ri === 1 ? zoneSlot(opp, "exile") : ri === 2 ? fieldSlot(view) : ri === 4 ? deckSlot(view) : <div />;
    return ri === 0 ? deckSlot(opp) : ri === 2 ? fieldSlot(opp) : ri === 3 ? zoneSlot(view, "exile") : ri === 4 ? zoneSlot(view, "grave") : <div />;
  };
  const abilityBtns = (uid: string, seat: Seat, d: Card, isAbilityCard: boolean) => (
    <div className="row">
      <button className="btn" onClick={() => decl("ability", `Ativar Habilidade: ${d.name}`, seat, undefined, false, isAbilityCard ? uid : undefined, isAbilityCard ? undefined : { src: uid }) && isAbilityCard && setSel(null)}>Ativar Habilidade</button>
      <button className="who" onClick={() => { setMode({ t: "target", text: `Ativar Habilidade: ${d.name}`, seat, card: isAbilityCard ? uid : undefined, src: isAbilityCard ? undefined : uid }); setMsg(null); }}>Ativar Habilidade com alvo</button>
    </div>
  );

  const selLoc = sel ? locate(game, sel) : null;
  const selDef = sel ? defOf(game, sel) : undefined;
  const oppRevealed = game.players[opp].hand.filter((u) => game.revealed.includes(u));

  const prio = priorityOf(game);
  const rv = game.reveal;
  const onStack = new Set(game.stack.map(stackCardUid).filter((x): x is string => !!x)); // cartas da mão que estão na pilha
  const tools = {
    peek: () => {
      const top = game.players[view].deck[0];
      if (!top) { setMsg("O deck está vazio."); return; }
      if (act({ t: "peekTop", seat: view })) setPeek(top);
    },
    revealTop: () => { act({ t: "revealTop", seat: view }); },
    revealHand: () => { act({ t: "revealHand", seat: view }); },
    token: () => setTokenOpen(true),
  };
  const nextLabel = game.phase === "end" ? "próximo turno" : PHASE_LABEL[PHASES[PHASES.indexOf(game.phase) + 1]];
  const top = game.stack[game.stack.length - 1];
  const mySeat: Seat = fixedSeat ?? prio;
  const lost = ([0, 1] as Seat[]).filter((s) => game.players[s].life <= 0 || game.exhausted.includes(s));
  const outcome = lost.length === 2 ? "Os dois jogadores estão em condição de derrota. Se foi ao mesmo tempo, a partida empata."
    : lost.length === 1 ? `${label(lost[0])} está em condição de derrota (${game.players[lost[0]].life <= 0 ? "vida em 0" : "tentou comprar sem cartas"}).` : null;

  const stackUI = (
    <div className="stackp">
      <div className="stackhead"><b>Pilha</b><span className="hint">Prioridade: {label(prio)}{game.resolving ? " · resolvendo" : ""}</span></div>
      {game.phase === "battleDamage" && <p className="hint tiny">Etapa de dano: só Habilidades que causam dano e Habilidades desencadeadas.</p>}
      <div className="chain-v" aria-label="Corrente da pilha">
        {game.stack.length === 0 && <p className="hint tiny">Vazia: só quem tem a prioridade pode agir.</p>}
        {[...game.stack].map((it, i) => ({ it, i })).reverse().map(({ it, i }) => {
          const cu = stackCardUid(it);
          const c = cu ? defOf(game, cu) : undefined;
          const isTop = i === game.stack.length - 1;
          return (
            <div key={it.id} className={`link ${isTop ? "top" : ""} linkv ${isTop && game.resolving ? "now" : ""}`}>
              <span className="lk-n">{i + 1}</span>
              {c ? <button className="lk-card" onClick={() => setZoom(c)} aria-label={`Ampliar ${c.name}`}><CardView card={c} token={!!game.tokens?.[cu!]} /></button> : <span className="lk-nocard" />}
              <span className="lk-info"><b>{label(it.owner)}</b><span>{it.text}</span>{it.target && <em className="tg">alvo: {tgLabel(it.target)}</em>}{isTop && game.stack.length > 1 && <em>resolve primeiro</em>}</span>
            </div>
          );
        })}
      </div>
      {game.resolving ? (
        <div className="stack-actions">
          <button className="btn big" onClick={() => act({ t: "resolveTop" })}>RESOLVER</button>
          <span className="hint tiny">Em efeitos de texto, aplique o resultado com as ferramentas antes. Habilidades vão ao cemitério ao resolver.</span>
        </div>
      ) : (
        <div className="stack-actions">
          {game.stack.length > 0 && <button className="btn" disabled={fixedSeat !== undefined && fixedSeat !== prio} onClick={() => act({ t: "pass", seat: prio })}>Passar prioridade</button>}
          <div className="fx-row">
            <input value={fx} onChange={(e) => setFx(e.target.value)} placeholder="Efeito ou Habilidade (texto)" aria-label="Texto do efeito" onKeyDown={(e) => { if (e.key === "Enter" && fx.trim() && decl("effect", fx.trim(), mySeat, undefined, trig)) setFx(""); }} />
            <button className="who mini" title="Adicionar à pilha" onClick={() => { if (fx.trim() && decl("effect", fx.trim(), mySeat, undefined, trig)) setFx(""); }}>+</button>
            <label className="chk mini" title="Efeito desencadeado: não passa a prioridade; quem tem a prioridade ordena primeiro"><input type="checkbox" checked={trig} onChange={(e) => setTrig(e.target.checked)} />⚡</label>
          </div>
        </div>
      )}
    </div>
  );

  const inBattle = game.phase === "battleStart" || game.phase === "battleDamage" || game.phase === "battleResolve";
  const attacks = inBattle ? computeAttacks(game) : [];
  const tLabel = (t: string) => t.startsWith("u:") ? `${defOf(game, t.slice(2)).name} (${label(game.owner[t.slice(2)])})` : `${label(Number(t.slice(2)) as Seat)} (direto)`;
  const zeroHp = game.units.filter((u) => u.hp <= 0).length;
  const pend = game.combat.pending;
  const combatUI = (inBattle || zeroHp > 0) && (
    <div className="panel">
      <h3 className="hl3">Combate</h3>
      {inBattle && (attacks.length === 0 ? <p className="hint">Nenhuma seta de ataque aponta para um alvo.</p> : (
        <ul className="atks">
          {attacks.map((at) => {
            const cur = at.cands.includes(game.combat.choices[at.key]) ? game.combat.choices[at.key] : at.cands[0];
            const u = game.units.find((x) => x.uid === at.uid)!;
            return (
              <li key={at.key}>
                <b>{defOf(game, at.uid).name}</b> {ARROW[flip ? opposite(at.dir) : at.dir]} ({u.atk}) →{" "}
                {at.cands.length > 1
                  ? <select value={cur} onChange={(e) => act({ t: "choose", key: at.key, pick: e.target.value })}>{at.cands.map((c) => <option key={c} value={c}>{tLabel(c)}</option>)}</select>
                  : tLabel(cur)}
              </li>
            );
          })}
        </ul>
      ))}
      {inBattle && <div className="row"><button className="btn" onClick={() => act({ t: "calcDamage" })}>Calcular danos</button><button className="btn" onClick={() => act({ t: "applyDamage" })}>Aplicar danos</button></div>}
      {pend && <p className="hint">Danos calculados: {[...Object.entries(pend.unit).map(([id, n]) => `${defOf(game, id).name} −${n}`), ...pend.player.map((n, s) => (n ? `${label(s as Seat)} −${n}` : ""))].filter(Boolean).join(", ") || "nenhum"}.</p>}
      {zeroHp > 0 && <button className="who" onClick={() => act({ t: "destroyZero" })}>Destruir Unidades com 0 de saúde ({zeroHp})</button>}
    </div>
  );

  return (
    <section className="mesa">
      <header className="mtop">
        <div className="phasebar" aria-label="Fases do turno">
          {PHASES.map((p) => <span key={p} className={`ph ${p === game.phase ? "on" : ""}`}>{PHASE_LABEL[p]}</span>)}
          <button className="adv" title={`Avançar para: ${nextLabel}`} onClick={() => decl("phase", `Avançar: ${nextLabel}`, mySeat, { t: "advance" })}>Avançar ▸</button>
        </div>
        <div className="mtop-r">
          <span className="turn">Turno <b>{game.turn}</b> · vez de {label(game.active)}</span>
          {game.phase === "draw" && ([0, 1] as Seat[]).map((s) => {
            if ((game.drawn ?? [-1, -1])[s] === game.turn) return <span key={s} className="hint">{label(s)} já comprou</span>;
            if (fixedSeat !== undefined && s !== fixedSeat) return <span key={s} className="hint">Aguardando {label(s)} comprar</span>;
            return <button key={s} className="who mini" onClick={() => act({ t: "drawStep", seat: s })}>Comprar: {label(s)}</button>;
          })}
          {outcome && <span className="derrota" role="alert">{outcome}</span>}
          {game.free && <button className="who mini" onClick={() => act({ t: "nextTurn" })}>Próximo turno</button>}
          {rv && rv.id === seenReveal && <button className="who mini" onClick={() => setSeenReveal(0)}>Última revelação</button>}
          <button className="who mini" onClick={tools.token} title="Criar uma cópia de uma carta, com a marca FICHA">+ Ficha</button>
          <label className="chk mini" title="Ignora os limites de movimento e posicionamento e a pilha"><input type="checkbox" checked={game.free} onChange={(e) => act({ t: "free", on: e.target.checked })} /> Modo livre</label>
          {fixedSeat === undefined && <button className="who mini" onClick={() => { setView(opp); setSel(null); setMode(null); }}>Ver como Jogador {opp + 1}</button>}
          <button className="who mini" onClick={() => { if (window.confirm(fixedSeat === undefined ? "Sair da mesa? A partida de teste será perdida." : "Sair da sala? Você não poderá voltar a esta partida.")) onExit(); }}>Sair</button>
        </div>
      </header>

      <div className="mleft">
        <SeatBox game={game} seat={opp} mine={false} act={act} name={label(opp)} targeting={mode?.t === "target"} targeted={targets.has(`p:${opp}`)} onTarget={() => finishTarget(`p:${opp}`)} />
        {stackUI}
        <SeatBox game={game} seat={view} mine act={act} name={label(view)} targeting={mode?.t === "target"} targeted={targets.has(`p:${view}`)} onTarget={() => finishTarget(`p:${view}`)} />
      </div>

      <div className="mcenter">
        <div className="toasts">
          {notice && <p className="toast warn">{notice}</p>}
          {msg && <p className="toast err" role="alert">{msg} <button className="x" aria-label="Fechar aviso" onClick={() => setMsg(null)}>×</button></p>}
          {mode && (
            <p className="toast info">
              {mode.t === "target" ? "Escolha o alvo: uma Unidade no tabuleiro, um Campo ou um jogador (botão Escolher como alvo)." : mode.t === "attach" ? "Escolha a Unidade que receberá a Relíquia." : mode.t === "move" ? "Escolha uma casa destacada para mover." : "Escolha uma casa destacada para posicionar."}{" "}
              <button className="who mini" onClick={() => setMode(null)}>Cancelar</button>
            </p>
          )}
        </div>
        <div className="board">
          {rows.map((r, ri) => (
            <Fragment key={r}>
              {edge(ri, "L")}
              {cols.map((c) => {
                const u = unitAt(game, c, r);
                const k = `${c},${r}`;
                const zn = r <= 1 ? "z1" : r >= 3 ? "z0" : "zn";
                return (
                  <button key={k} className={`cell ${zn} ${valid.has(k) ? "hl" : ""} ${u && sel === u.uid ? "sel" : ""} ${u && onStack.has(u.uid) ? "srcing" : ""} ${u && targets.has(`u:${u.uid}`) ? "targeted" : ""}`} onClick={() => clickCell(c, r)} aria-label={u ? defOf(game, u.uid).name : `Casa ${c + 1},${r + 1}`}>
                    {u && <UnitTile game={game} u={u} flip={flip} />}
                  </button>
                );
              })}
              {edge(ri, "R")}
            </Fragment>
          ))}
        </div>
      </div>

      <aside className="side">
        <div className="sbox cardbox">
          {sel && selLoc && selDef ? (
            <div className="cardrow">
              <div className="selcard"><CardView card={selDef} token={!!game.tokens?.[sel]} /></div>
              <div className="cardtext">
                <p className="hint">{CAT[selDef.category].label}, {WHERE[selLoc.z]}</p>
                {selDef.effect && <p className="fxfull">{selDef.effect}</p>}
              </div>
            </div>
          ) : <p className="hint">Clique em uma carta da mão ou do tabuleiro para ver a carta e o efeito aqui.</p>}
        </div>
        <div className="sbox actbox">
          {sel && selLoc && selDef ? (
            <div className="selbox">

            {selLoc.z === "unit" && (() => {
              const u = selLoc.unit;
              return (
                <>
                  <Step label="Ataque" value={u.atk} onChange={(delta) => act({ t: "stat", uid: u.uid, stat: "atk", delta })} />
                  <Step label="Saúde" value={u.hp} onChange={(delta) => act({ t: "stat", uid: u.uid, stat: "hp", delta })} />
                  <p className="hint">Impressos na carta: {selDef.attack ?? 0} / {selDef.health ?? 0}</p>
                  <p className="hint">Orientação{!game.free && u.rotatedTurn === game.turn ? " (já rotacionou neste turno)" : ""}:</p>
                  <Facing value={u.facing} flip={flip} onPick={(f) => decl("rotate", `Rotacionar ${selDef.name}`, u.owner, { t: "rotate", uid: u.uid, facing: f })} />
                  <button className="btn" onClick={() => setMode({ t: "move", uid: u.uid })}>Mover</button>
                  {abilityBtns(u.uid, u.owner, selDef, false)}
                  {u.enteredTurn === game.turn && <p className="hint">Entrou neste turno: não pode se mover.</p>}
                  <div className="mkbox">
                    <p className="hint">Marcadores:</p>
                    {(u.markers ?? []).length === 0 && <p className="hint">Nenhum.</p>}
                    {(u.markers ?? []).map((m) => (
                      <div key={m.key} className="mkrow">
                        <span className="mkname" style={{ color: MARKER_META[m.kind].color }}><MarkerIcon kind={m.kind} size={18} /> {markerLabel(m)}</span>
                        {m.kind === "bonus" ? (
                          <>
                            <Step label="Ataque (+X)" value={m.atk} onChange={(d) => act({ t: "markerAdj", uid: u.uid, key: m.key, field: "atk", delta: d })} />
                            <Step label="Saúde (+X)" value={m.hp} onChange={(d) => act({ t: "markerAdj", uid: u.uid, key: m.key, field: "hp", delta: d })} />
                          </>
                        ) : <Step label="Quantidade" value={m.n} onChange={(d) => act({ t: "markerAdj", uid: u.uid, key: m.key, field: "n", delta: d })} />}
                      </div>
                    ))}
                    <p className="hint">Adicionar marcador:</p>
                    <div className="mkadd">
                      {PRESET.map((k) => (
                        <button key={k} className="mkbtn" onClick={() => act({ t: "markerAdd", uid: u.uid, kind: k })}>
                          <span style={{ color: MARKER_META[k].color }}><MarkerIcon kind={k} size={22} /></span>{MARKER_META[k].short}
                        </button>
                      ))}
                    </div>
                    <div className="row">
                      <input value={mkName} maxLength={20} placeholder="Marcador personalizado: nome" aria-label="Nome do marcador personalizado" onChange={(e) => setMkName(e.target.value)} />
                      <button className="who" onClick={() => { if (act({ t: "markerAdd", uid: u.uid, kind: "custom", name: mkName })) setMkName(""); }}>Adicionar</button>
                    </div>
                  </div>
                  {u.relics.length > 0 && (
                    <>
                      <p className="hint">Relíquias vinculadas (use Ver carta para reler o efeito):</p>
                      <ul className="rl">
                        {u.relics.map((rid) => (
                          <li key={rid}>{defOf(game, rid).name}{game.tokens?.[rid] ? " (ficha)" : ""} <button className="who" onClick={() => setSel(rid)}>Ver carta</button> <button className="who" onClick={() => act({ t: "detach", relic: rid })}>Desvincular</button></li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              );
            })()}

            {selLoc.z === "relic" && (
              <div className="row">
                <button className="btn" onClick={() => act({ t: "detach", relic: sel })}>{game.tokens?.[sel] ? "Desvincular (a ficha desaparece)" : "Desvincular (volta à mão)"}</button>
                <button className="who" onClick={() => setSel(selLoc.unit.uid)}>Ver a Unidade</button>
              </div>
            )}

            {selLoc.z === "staged" && (
              <>
                {isUnitLike(selDef) && (
                  <>
                    <p className="hint">Orientação inicial:</p>
                    <Facing value={pf} flip={flip} onPick={setPf} />
                    <button className="btn" onClick={() => { setMode({ t: "placeToken", uid: sel }); setMsg(null); }}>Posicionar a ficha (qualquer casa livre)</button>
                  </>
                )}
                {selDef.category === "field" && (
                  <div className="row">
                    <button className="btn" onClick={() => act({ t: "field", uid: sel, flipped: false }) && setSel(null)}>Colocar no Campo</button>
                    <button className="who" onClick={() => act({ t: "field", uid: sel, flipped: true }) && setSel(null)}>Colocar girado (180°)</button>
                  </div>
                )}
                {selDef.category === "relic" && <button className="btn" onClick={() => { setMode({ t: "attach", uid: sel }); setMsg(null); }}>Vincular a uma Unidade ou Protagonista</button>}
                <button className="who" onClick={() => act({ t: "discardToken", uid: sel }) && setSel(null)}>Descartar a ficha</button>
              </>
            )}

            {selLoc.z === "hand" && (
              <>
                {isUnitLike(selDef) && (
                  <>
                    <p className="hint">Orientação inicial:</p>
                    <Facing value={pf} flip={flip} onPick={setPf} />
                    <div className="row">
                      <button className="btn" onClick={() => { setMode({ t: "place", uid: sel, how: "normal" }); setMsg(null); }}>Posicionar</button>
                      <button className="who" onClick={() => { setMode({ t: "place", uid: sel, how: "effect" }); setMsg(null); }}>Posicionar por efeito</button>
                    </div>
                    {abilityBtns(sel, game.owner[sel], selDef, false)}
                  </>
                )}
                {selDef.category === "field" && (
                  <div className="row">
                    <button className="btn" onClick={() => decl("field", `Colocar ${selDef.name} como Campo`, game.owner[sel], { t: "field", uid: sel, flipped: false }) && setSel(null)}>Colocar no Campo</button>
                    <button className="who" onClick={() => decl("field", `Colocar ${selDef.name} como Campo (girado)`, game.owner[sel], { t: "field", uid: sel, flipped: true }) && setSel(null)}>Colocar girado (180°)</button>
                  </div>
                )}
                {selDef.category === "relic" && <button className="btn" onClick={() => { setMode({ t: "attach", uid: sel }); setMsg(null); }}>Vincular a uma Unidade</button>}
                {selDef.category === "ability" && abilityBtns(sel, game.owner[sel], selDef, true)}
                <button className="who" onClick={() => act({ t: "revealCard", uid: sel })}>Revelar esta carta aos dois jogadores</button>
              </>
            )}

            {(selLoc.z === "unit" || selLoc.z === "field" || selLoc.z === "hand" || selLoc.z === "relic") && (
              game.tokens?.[sel]
                ? <button className="who" onClick={() => act({ t: "move", uid: sel, to: "grave" }) && setSel(null)}>Remover a ficha (ela desaparece)</button>
                : <MoveTo uid={sel} exclude={selLoc.z === "hand" ? "hand" : undefined} act={act} after={() => setSel(null)} />
            )}
            </div>
          ) : <p className="hint">As ações da carta selecionada aparecem aqui.</p>}
          {combatUI}
        </div>
      </aside>

      <div className={`logdock ${logOpen ? "open" : ""}`}>
        <button className="ld-head" aria-expanded={logOpen} onClick={() => { setLogOpen((v) => !v); setLogSeen(game.log[0] ?? ""); }}>
          <b>Registro</b>
          {!logOpen && unread > 0 && <span className="ld-n">{unread > 99 ? "99+" : unread}</span>}
          <span className="ld-x">{logOpen ? "–" : "▴"}</span>
        </button>
        {logOpen && <ol className="log ld-body">{game.log.map((l, i) => <li key={i}>{l}</li>)}</ol>}
      </div>

      <div className="mhand">
        <div className="mh-main">
          <div className="mh-head">
            <span>Mão de {label(view)} ({game.players[view].hand.length})</span>
            <button className="linklike" onClick={tools.revealHand} title="Mostra a sua mão inteira aos dois jogadores">Revelar mão</button>
          </div>
          <div className="hand">
            {game.players[view].hand.length === 0 && <p className="hint">Mão vazia.</p>}
            {game.players[view].hand.map((uid) => (
              <button key={uid} className={`handcard ${sel === uid ? "sel" : ""} ${onStack.has(uid) ? "onstack" : ""}`} onClick={() => { setSel(uid); setMode(null); setPf(view === 0 ? "N" : "S"); }}>
                <CardView card={defOf(game, uid)} />
                {game.revealed.includes(uid) && <span className="rev">revelada</span>}
                {onStack.has(uid) && <span className="stk">NA PILHA</span>}
              </button>
            ))}
          </div>
        </div>
        {(game.staged ?? []).length > 0 && (
          <div className="mh-tokens">
            <div className="mh-head"><span>Fichas aguardando um lugar</span></div>
            <div className="hand">
              {(game.staged ?? []).map((uid) => (
                <button key={uid} className={`handcard ${sel === uid ? "sel" : ""}`} onClick={() => { setSel(uid); setMode(null); setPf(game.owner[uid] === 0 ? "N" : "S"); }}>
                  <CardView card={defOf(game, uid)} token />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {tokenOpen && (
        <TokenModal
          cards={catalog?.cards ?? []}
          onClose={() => setTokenOpen(false)}
          onPick={(c) => {
            const uid = `t${game.nextId}`;
            if (act({ t: "token", seat: view, def: structuredClone(c) })) {
              setTokenOpen(false); setSel(uid); setPf(view === 0 ? "N" : "S");
              if (isUnitLike(c)) setMode({ t: "placeToken", uid });
            }
          }}
        />
      )}
      {peek && (
        <div className="overlay" onClick={() => setPeek(null)} role="dialog" aria-modal="true" aria-label="Carta do topo">
          <div className="big" onClick={(e) => e.stopPropagation()}>
            <p className="hint">Carta do topo do seu deck. Só você está vendo.</p>
            <CardView card={defOf(game, peek)} />
            <button className="btn" onClick={() => setPeek(null)}>Fechar</button>
          </div>
        </div>
      )}
      {rv && rv.id !== seenReveal && (
        <div className="overlay" onClick={() => setSeenReveal(rv.id)} role="dialog" aria-modal="true" aria-label="Revelação">
          <div className="zmodal" onClick={(e) => e.stopPropagation()}>
            <div className="adm-top">
              <h2>{label(rv.seat)} revelou {rv.what === "top" ? "a carta do topo do deck" : rv.what === "card" ? "uma carta da mão" : "a mão"}</h2>
              <button className="btn" onClick={() => setSeenReveal(rv.id)}>Fechar</button>
            </div>
            <div className="grid tiles">{rv.uids.map((uid) => <div key={uid} className="tile"><CardView card={defOf(game, uid)} /></div>)}</div>
          </div>
        </div>
      )}
      {zone && <ZoneModal game={game} seat={zone.seat} z={zone.z} act={act} onClose={() => setZone(null)} onZoom={setZoom} />}
      {zoom && <CardModal card={zoom} onClose={() => setZoom(null)} />}
    </section>
  );
}

function Setup({ onStart }: { onStart: (g: Game) => void }) {
  const { catalog, error } = useCatalog();
  const cards = useMemo(() => catalog?.cards ?? [], [catalog]);
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const options = useMemo(() => {
    const test: Record<string, number> = {};
    for (const c of cards) test[c.id] = c.category === "protagonist" ? 1 : 3;
    const list = [{ key: "teste", label: `Teste: biblioteca inteira (${deckTotal(test)} cartas)`, cards: test }];
    for (const d of loadDecks()) if (Object.keys(d.cards).every((id) => byId.has(id))) list.push({ key: d.id, label: `${d.name} (${deckTotal(d.cards)} cartas)`, cards: d.cards });
    return list;
  }, [cards, byId]);
  const [k0, setK0] = useState("teste");
  const [k1, setK1] = useState("teste");

  const start = () => {
    const a = options.find((o) => o.key === k0) ?? options[0];
    const b = options.find((o) => o.key === k1) ?? options[0];
    const defs: Record<string, Card> = {};
    for (const id of [...Object.keys(a.cards), ...Object.keys(b.cards)]) defs[id] = structuredClone(byId.get(id)!);
    onStart(newGame([a.cards, b.cards], defs));
  };
  return (
    <section className="stub">
      <h1>Mesa de testes</h1>
      <p className="lead">Controle os dois jogadores neste navegador. O multiplayer chega na Etapa 6.</p>
      {error && <p className="error">{error}</p>}
      {!catalog && !error && <p className="hint">Carregando a biblioteca…</p>}
      <div className="form">
        {([["Deck do Jogador 1", k0, setK0], ["Deck do Jogador 2", k1, setK1]] as const).map(([label, val, set]) => (
          <label key={label}>{label}
            <select value={val} onChange={(e) => set(e.target.value)}>{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select>
          </label>
        ))}
        <p className="hint">Só aparecem decks cujas cartas ainda existem na biblioteca. Os dados das cartas ficam congelados durante a partida.</p>
        <button className="btn" disabled={cards.length === 0} onClick={start}>Iniciar mesa</button>
      </div>
    </section>
  );
}

export default function Mesa() {
  const [game, setGame] = useState<Game | null>(null);
  return game ? <Table game={game} setGame={setGame} onExit={() => setGame(null)} /> : <Setup onStart={setGame} />;
}
