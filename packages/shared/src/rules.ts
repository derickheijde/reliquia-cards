import { COLORS, COLOR_LABELS } from './game.ts';
import type { Card, Color } from './game.ts';
import type { ErrorCode } from './types.ts';

/**
 * Regras de jogada puras: sem estado, sem rede, sem Node.
 * O servidor é a autoridade (o motor usa isto); o navegador usa as MESMAS funções
 * apenas para mostrar ao jogador, antes de confirmar, se a combinação é válida e por quê.
 */

export interface PlayContext {
  /** Carta no topo do descarte. */
  top: Card;
  activeColor: Color;
  /** Existe uma compra acumulada a ser respondida? */
  pending: boolean;
}

export type PlayEffectKind = 'number' | 'skip' | 'reverse' | 'draw2' | 'wild' | 'wild4';

export interface PlayEffect {
  kind: PlayEffectKind;
  /** Quantidade de cartas jogadas. */
  count: number;
  /** Cor ativa depois da jogada. */
  newColor: Color;
  /** Cartas somadas à compra acumulada (+2 → 2 cada, +4 → 4 cada). */
  penalty: number;
}

export type PlayEvaluation =
  | { ok: true; effect: PlayEffect }
  | { ok: false; code: ErrorCode; message: string };

const bad = (code: ErrorCode, message: string): PlayEvaluation => ({ ok: false, code, message });

export const isWildKind = (kind: Card['kind']): boolean => kind === 'wild' || kind === 'wild4';

/**
 * A carta pode ser a PRIMEIRA (ou única) de uma jogada agora?
 *
 * Sem compra pendente: mesma cor, mesmo número, mesmo símbolo (bloqueio, inversor e +2)
 * ou coringa. Com compra pendente, só as respostas das seções 10 a 12.
 */
export function canLead(ctx: PlayContext, card: Card): boolean {
  const { top, activeColor } = ctx;

  if (!ctx.pending) {
    switch (card.kind) {
      case 'wild':
      case 'wild4':
        return true;
      case 'number':
        return card.color === activeColor || (top.kind === 'number' && top.value === card.value);
      default: // skip, reverse, draw2
        return card.color === activeColor || top.kind === card.kind;
    }
  }

  switch (top.kind) {
    case 'draw2': // resposta a um +2
      if (card.kind === 'draw2' || card.kind === 'wild4') return true;
      if (card.kind === 'skip' || card.kind === 'reverse') return card.color === activeColor;
      return false;
    case 'wild4': // resposta a um +4: tudo na cor escolhida; nada de +4 sobre +4
      if (card.kind === 'draw2' || card.kind === 'skip' || card.kind === 'reverse') {
        return card.color === activeColor;
      }
      return false;
    case 'reverse': // compra que já foi revertida
      if (card.kind === 'reverse') return true;
      if (card.kind === 'skip') return card.color === activeColor;
      return false;
    default:
      return false;
  }
}

function leadFailureMessage(ctx: PlayContext, card: Card): string {
  const cor = COLOR_LABELS[ctx.activeColor];
  if (!ctx.pending) {
    return card.kind === 'number'
      ? `A carta precisa ser da cor ${cor} ou ter o mesmo número da carta da mesa.`
      : `A carta precisa ser da cor ${cor} ou do mesmo tipo da carta da mesa.`;
  }
  switch (ctx.top.kind) {
    case 'draw2':
      return `Para responder a um +2 use outro +2, um +4, ou um bloqueio ou inversor da cor ${cor}.`;
    case 'wild4':
      return `Para responder a um +4 use um +2, um bloqueio ou um inversor da cor escolhida (${cor}).`;
    default:
      return `Depois de um inversor só vale outro inversor ou um bloqueio da cor ${cor}.`;
  }
}

/**
 * Valida uma jogada completa (uma ou várias cartas, na ordem escolhida) e devolve o efeito.
 * `colors` traz uma cor para cada coringa/+4 jogado, na mesma ordem das cartas.
 */
export function evaluatePlay(
  ctx: PlayContext,
  cards: readonly Card[],
  colors: readonly unknown[] = [],
): PlayEvaluation {
  if (cards.length === 0) return bad('INVALID_INPUT', 'Selecione ao menos uma carta.');
  const first = cards[0]!;

  if (!canLead(ctx, first)) return bad('INVALID_PLAY', leadFailureMessage(ctx, first));

  if (cards.length > 1) {
    if (first.kind === 'number') {
      if (!cards.every((c) => c.kind === 'number' && c.value === first.value)) {
        return bad('INVALID_PLAY', 'Só é possível jogar várias cartas do mesmo número.');
      }
    } else if (first.kind === 'draw2' || first.kind === 'wild4') {
      if (!cards.every((c) => c.kind === first.kind)) {
        return bad('INVALID_PLAY', 'Não é permitido misturar +2 e +4 na mesma jogada.');
      }
    } else {
      const nome =
        first.kind === 'skip' ? 'bloqueios' : first.kind === 'reverse' ? 'inversores' : 'coringas comuns';
      return bad('INVALID_PLAY', `Não é permitido jogar vários ${nome} na mesma jogada.`);
    }
  }

  let newColor: Color;
  if (isWildKind(first.kind)) {
    const label = first.kind === 'wild4' ? 'cada +4' : 'o coringa';
    if (colors.length < cards.length) return bad('COLOR_REQUIRED', `Escolha a cor de ${label}.`);
    if (colors.length > cards.length || !colors.every((c) => (COLORS as readonly unknown[]).includes(c))) {
      return bad('INVALID_COLOR', 'Cor inválida.');
    }
    newColor = colors[colors.length - 1] as Color; // vale a última cor escolhida
  } else {
    newColor = cards[cards.length - 1]!.color!; // a última carta fica no topo
  }

  const penalty = first.kind === 'draw2' ? 2 * cards.length : first.kind === 'wild4' ? 4 * cards.length : 0;
  return { ok: true, effect: { kind: first.kind, count: cards.length, newColor, penalty } };
}
