import { EMOTES } from '@boteco/shared';
import { h } from '../dom.ts';

export interface EmoteCtx {
  /** Alvo escolhido (null = todos). */
  target: string | null;
  /** Travado logo depois de provocar (tempo mínimo entre provocações). */
  locked: boolean;
  onTarget: (id: string | null) => void;
  onSend: (emoji: string) => void;
}

/** Painel de provocações: escolha o alvo e toque num emoji. Nulo quando não há ninguém para provocar. */
export function emotePanelFor(playerIds: string[], youId: string, nameOf: (id: string) => string, ctx: EmoteCtx): HTMLElement | null {
  const others = playerIds.filter((id) => id !== youId);
  if (others.length === 0) return null;
  const chip = (id: string | null, label: string) =>
    h(
      'button',
      { type: 'button', class: `chip${ctx.target === id ? ' on' : ''}`, role: 'radio', 'aria-checked': String(ctx.target === id), onClick: () => ctx.onTarget(id) },
      label,
    );
  return h(
    'div',
    { class: 'emotes', 'aria-label': 'Provocações' },
    h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Quem provocar' }, chip(null, 'Todos'), ...others.map((id) => chip(id, nameOf(id)))),
    h(
      'div',
      { class: 'emote-row' },
      ...EMOTES.map((e) =>
        h('button', { type: 'button', class: 'emote-btn', disabled: ctx.locked, 'aria-label': `Provocar com ${e}`, onClick: () => ctx.onSend(e) }, e),
      ),
    ),
  );
}
