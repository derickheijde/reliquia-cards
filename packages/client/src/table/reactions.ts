import type { Card, GameView } from '@boteco/shared';
import type { PoseKind } from '../art/pose.ts';
import type { TableCue } from './cues.ts';

/**
 * O que cada personagem faz (movimento e/ou balão de emoji) a cada mudança na mesa do UNO.
 * Puro e testável: só olha as duas visões e os sinais já calculados.
 */
export interface Reaction {
  playerId: string;
  move?: { kind: PoseKind; ms?: number };
  emoji?: string;
}

const SLY = ['😏', '😈'] as const;

/** Quem joga depois de `id`, no sentido `dir`. */
function after(view: GameView, id: string, dir: 1 | -1): string | null {
  const n = view.players.length;
  const i = view.players.findIndex((p) => p.id === id);
  if (i < 0 || n < 2) return null;
  return view.players[(i + dir + n) % n]!.id;
}

/** `rnd` devolve [0, 1): decide entre reações parecidas (surpreso ou bravo). */
export function reactionsFor(prev: GameView | null, next: GameView, cues: TableCue[], rnd: () => number = Math.random): Reaction[] {
  if (!prev || prev.you !== next.you) return [];
  const out: Reaction[] = [];
  const shock = (): string => (rnd() < 0.5 ? '😮' : '😠');
  const handled = new Set<string>();

  // ---- denúncia de UNO: quem denunciou comemora; quem foi pego perde
  const rep = next.lastReport;
  if (rep && (!prev.lastReport || prev.lastReport.seq !== rep.seq)) {
    const hadZero = (prev.players.find((p) => p.id === rep.targetId)?.handCount ?? 1) === 0;
    out.push({ playerId: rep.reporterId, move: { kind: 'win', ms: 2500 }, emoji: hadZero ? '🎉' : '😎' });
    out.push({ playerId: rep.targetId, move: { kind: 'lose', ms: 2500 }, emoji: '😭' });
    handled.add(rep.targetId);
  }

  for (const cue of cues) {
    if (cue.type === 'play') {
      out.push({ playerId: cue.playerId, move: { kind: 'play' } });
      sacanagem(prev, next, cue.playerId, cue.cards, out, shock, rnd);
    } else if (cue.type === 'draw') {
      if (handled.has(cue.playerId)) continue;
      const paid = cue.penalty && prev.pending !== null && prev.pending.total === cue.count;
      out.push({ playerId: cue.playerId, move: { kind: 'draw' }, emoji: paid ? '😩' : undefined });
    } else if (cue.type === 'uno_called') {
      out.push({ playerId: cue.playerId, move: { kind: 'uno' }, emoji: '🗣️' });
    }
  }
  return out;
}

/** Quem faz "sacanagem" (compra, bloqueio, inversor) e quem é a vítima. */
function sacanagem(
  prev: GameView,
  next: GameView,
  playerId: string,
  cards: Card[],
  out: Reaction[],
  shock: () => string,
  rnd: () => number,
): void {
  const kinds = new Set(cards.map((c) => c.kind));
  const sly = SLY[rnd() < 0.5 ? 0 : 1]!;
  const sender = prev.pending?.senderId ?? null;

  if (kinds.has('draw2') || kinds.has('wild4')) {
    out.push({ playerId, emoji: kinds.has('wild4') ? '😈' : sly });
    const victim = next.pending ? next.currentPlayerId : null;
    if (victim && victim !== playerId) out.push({ playerId: victim, move: { kind: 'hit' }, emoji: shock() });
    return;
  }

  if (kinds.has('skip')) {
    if (prev.pending) {
      // Bloqueio que cancela a compra: aliviado quem se salvou; bravo quem tinha mandado a compra.
      out.push({ playerId, emoji: '😌' });
      if (sender && sender !== playerId) out.push({ playerId: sender, move: { kind: 'hit' }, emoji: '😠' });
    } else {
      out.push({ playerId, emoji: sly });
      const victim = after(prev, playerId, prev.direction);
      if (victim && victim !== playerId) out.push({ playerId: victim, move: { kind: 'hit' }, emoji: shock() });
    }
    return;
  }

  if (kinds.has('reverse')) {
    out.push({ playerId, emoji: sly });
    // Sobre uma compra, a vítima é quem mandou (ela leva de volta); senão, quem ia jogar em seguida.
    const victim = prev.pending ? sender : after(prev, playerId, prev.direction);
    if (victim && victim !== playerId) out.push({ playerId: victim, move: { kind: 'hit' }, emoji: shock() });
  }
}
