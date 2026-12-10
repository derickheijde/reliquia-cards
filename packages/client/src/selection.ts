import { evaluatePlay, isWildKind } from '@boteco/shared';
import type { Card, Color, GameView, PlayContext, PlayEvaluation } from '@boteco/shared';

/**
 * Lógica pura da seleção de cartas (sem DOM): o que o jogador montou, em que ordem, que cores
 * escolheu para os coringas, e se a combinação é válida. Usa as MESMAS regras que o servidor
 * (`evaluatePlay`), só para mostrar o motivo antes de confirmar. Quem decide de verdade é o servidor.
 */

export interface SelectionState {
  /** Ids das cartas selecionadas, na ordem escolhida pelo jogador. */
  ids: string[];
  /** Cor escolhida para cada coringa/+4 selecionado. */
  colors: Record<string, Color>;
}

export const emptySelection = (): SelectionState => ({ ids: [], colors: {} });

export interface SelectionPreview {
  cards: Card[];
  /** Coringas/+4 selecionados que ainda não têm cor. */
  missingColorIds: string[];
  /** Cores na ordem das cartas (só quando todas foram escolhidas). */
  colors: Color[];
  canConfirm: boolean;
  /** Motivo de a jogada não poder ser confirmada (ou null). */
  message: string | null;
}

export function contextFromView(view: GameView): PlayContext {
  return {
    top: view.topCard,
    activeColor: view.activeColor,
    pending: view.pending !== null,
  };
}

export const isMyTurn = (view: GameView): boolean =>
  view.phase === 'playing' && view.currentPlayerId === view.you;

export function previewSelection(view: GameView, sel: SelectionState): SelectionPreview {
  const cards = sel.ids
    .map((id) => view.hand.find((c) => c.id === id))
    .filter((c): c is Card => c !== undefined);

  const wilds = cards.filter((c) => isWildKind(c.kind));
  const missingColorIds = wilds.filter((c) => sel.colors[c.id] === undefined).map((c) => c.id);
  const colors = wilds.flatMap((c) => (sel.colors[c.id] ? [sel.colors[c.id]!] : []));

  const base = { cards, missingColorIds, colors };
  if (cards.length === 0) return { ...base, canConfirm: false, message: null };

  if (view.phase !== 'playing') return { ...base, canConfirm: false, message: 'A partida terminou.' };
  if (!isMyTurn(view)) return { ...base, canConfirm: false, message: 'Aguarde a sua vez.' };
  if (view.frozen) {
    return { ...base, canConfirm: false, message: 'Aguarde: a denúncia de UNO está em andamento.' };
  }

  const evaluation: PlayEvaluation = evaluatePlay(contextFromView(view), cards, colors);
  if (evaluation.ok) return { ...base, canConfirm: true, message: null };
  if (evaluation.code === 'COLOR_REQUIRED') {
    return {
      ...base,
      canConfirm: false,
      message: cards.length > 1 ? 'Escolha a cor de cada carta coringa.' : 'Escolha uma cor para o coringa.',
    };
  }
  return { ...base, canConfirm: false, message: evaluation.message };
}

/** Seleciona (no fim da fila) ou desmarca uma carta. */
export function toggleCard(sel: SelectionState, cardId: string): SelectionState {
  if (sel.ids.includes(cardId)) {
    const { [cardId]: _removed, ...colors } = sel.colors;
    return { ids: sel.ids.filter((id) => id !== cardId), colors };
  }
  return { ids: [...sel.ids, cardId], colors: sel.colors };
}

/** Move uma carta selecionada uma posição para a esquerda (-1) ou direita (+1). */
export function moveCard(sel: SelectionState, cardId: string, delta: -1 | 1): SelectionState {
  const from = sel.ids.indexOf(cardId);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= sel.ids.length) return sel;
  const ids = [...sel.ids];
  [ids[from], ids[to]] = [ids[to]!, ids[from]!];
  return { ids, colors: sel.colors };
}

export function setCardColor(sel: SelectionState, cardId: string, color: Color): SelectionState {
  if (!sel.ids.includes(cardId)) return sel;
  return { ids: sel.ids, colors: { ...sel.colors, [cardId]: color } };
}

/** Descarta o que já não existe na mão (jogada feita, cartas compradas…). */
export function pruneSelection(sel: SelectionState, view: GameView): SelectionState {
  if (!isMyTurn(view) || view.frozen) return emptySelection();
  const inHand = new Set(view.hand.map((c) => c.id));
  const ids = sel.ids.filter((id) => inHand.has(id));
  if (ids.length === sel.ids.length) return sel;
  const colors: Record<string, Color> = {};
  for (const id of ids) if (sel.colors[id]) colors[id] = sel.colors[id]!;
  return { ids, colors };
}
