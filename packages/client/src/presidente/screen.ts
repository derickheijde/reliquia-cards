import { emotePanelFor } from '../character/emotePanel.ts';
import { TITLE_LABELS, classifySet, describeSet, isStrongestGive, pointsForTitle } from '@boteco/shared';
import type { PCard, PresView, RoomView } from '@boteco/shared';
import { h } from '../dom.ts';
import { describeEvent, isRedCard, pcardDescription, previewPlay, sortPresHand } from './cards.ts';

/** Tudo que a tela do Presidente precisa do restante do app (estado e ações). */
export interface PresScreenCtx {
  room: RoomView;
  view: PresView;
  avatars: string[];
  /** Ids das cartas escolhidas (jogada ou devolução da troca). */
  selection: string[];
  busy: boolean;
  brand: HTMLElement;
  banner: HTMLElement | null;
  tableWrap: HTMLElement;
  tableUnavailable: boolean;
  soundMuted: boolean;
  removable: (playerId: string) => HTMLElement | null;
  onToggleSound: () => void;
  onToggleCard: (id: string) => void;
  onClear: () => void;
  onPlay: () => void;
  onPass: () => void;
  onGive: () => void;
  onNext: () => void;
  onLobby: () => void;
  onLeave: () => void;
  /** Provocações em emoji: alvo escolhido (null = todos). */
  emote: { target: string | null; locked: boolean; onTarget: (id: string | null) => void; onSend: (emoji: string) => void };
}

/** Carta de baralho em HTML (a mão e as listas). */
export function pcardFace(card: PCard, extra = ''): HTMLElement {
  const joker = card.rank === null;
  const suit = joker ? '' : { clubs: '♣', diamonds: '♦', hearts: '♥', spades: '♠' }[card.suit!];
  return h(
    'span',
    {
      class: `pcard ${joker ? 'joker' : isRedCard(card) ? 'red' : 'black'} ${extra}`.trim(),
      role: 'img',
      'aria-label': pcardDescription(card),
    },
    joker ? '🃏' : card.rank!,
    !joker && h('small', {}, suit),
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function presScreen(ctx: PresScreenCtx): HTMLElement {
  const { room, view } = ctx;
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.nickname ?? 'Jogador';
  const amHost = room.hostId === view.you;
  const playing = view.phase === 'playing';
  const exchanging = view.phase === 'exchange';
  const myTurn = playing && view.turnId === view.you;
  const over = view.phase === 'handOver' || view.phase === 'gameOver';

  const hand = sortPresHand(view.hand);
  const selected = hand.filter((c) => ctx.selection.includes(c.id));
  const mustGive = exchanging ? view.exchange?.youGive ?? null : null;
  const preview = previewPlay(view, selected);

  // ---- status e dica
  let status: string;
  let hint: string | null = null;
  if (playing) {
    status = myTurn ? 'Sua vez!' : `Vez de ${nameOf(view.turnId ?? '')}`;
    if (myTurn) {
      const top = view.table[view.table.length - 1];
      hint = top
        ? `Cubra ${describeSet({ rank: top.rank, count: top.count })} com ${top.count === 1 ? 'uma carta' : `${top.count} cartas`} de valor MAIOR, ou passe (e fique fora da rodada).`
        : 'Você abre a rodada: jogue uma carta ou um conjunto de cartas de mesmo valor (coringa completa).';
    }
  } else if (exchanging) {
    const ex = view.exchange;
    const waiting = ex ? ex.waitingFor.map(nameOf).join(' e ') : '';
    if (mustGive && mustGive.strongest) {
      status = 'Troca de cartas: entregue suas melhores cartas';
      hint = `Escolha ${plural(mustGive.count, 'carta', 'cartas')} MAIS ${mustGive.count === 1 ? 'forte' : 'fortes'} da sua mão para ${nameOf(mustGive.toId)} (coringas não contam). O OK só libera se forem mesmo as mais fortes.`;
    } else if (mustGive) {
      status = 'Troca de cartas: sua vez de devolver';
      hint = `Você recebeu cartas de ${nameOf(mustGive.toId)}. Escolha ${plural(mustGive.count, 'carta', 'cartas')} quaisquer para devolver.`;
    } else {
      status = 'Troca de cartas';
      if (ex?.stage === 'give') {
        hint = ex.gave.length > 0 ? `Você entregou suas cartas. Aguardando ${waiting} entregar…` : `Aguardando ${waiting} entregar as melhores cartas…`;
      } else if (ex) {
        hint = ex.gave.length > 0 ? `Aguardando ${waiting} devolver cartas…` : waiting ? `Aguardando ${waiting} devolver cartas…` : null;
      }
    }
  } else {
    status = view.phase === 'gameOver' ? 'Fim de jogo' : 'Fim da partida';
  }

  // ---- último lance (e quem ficou de fora)
  const recent = view.log
    .filter((e) => ['play', 'pass', 'autopass', 'trick', 'out'].includes(e.type))
    .slice(-3)
    .map((e) => describeEvent(e, nameOf))
    .filter((s): s is string => s !== null);

  // ---- placar
  const scores = h(
    'ul',
    { class: 'scores', 'aria-label': 'Placar' },
    ...view.players.map((p) => {
      const info = room.players.find((x) => x.id === p.id);
      const state =
        p.place !== null
          ? `${p.place}º a sair`
          : p.id === view.turnId && playing
            ? 'na vez'
            : p.passed && playing
              ? 'fora da rodada'
              : '';
      return h(
        'li',
        { class: `score${p.id === view.turnId && playing ? ' turn' : ''}` },
        h('span', { class: 'avatar', 'aria-hidden': 'true' }, ctx.avatars[(info?.avatar ?? 0) % ctx.avatars.length]),
        h('span', { class: 'name' }, nameOf(p.id), p.id === view.you && h('em', {}, ' (você)')),
        p.title && h('span', { class: 'badge' }, TITLE_LABELS[p.title]),
        h('span', { class: 'pts' }, `${p.points} pts`),
        h('span', { class: 'cards-left muted small' }, plural(p.handCount, 'carta', 'cartas')),
        state && h('span', { class: 'muted small' }, state),
      );
    }),
  );

  // ---- resultado da partida / do jogo
  const order = view.finishOrder.length > 0 ? view.finishOrder : view.players.map((p) => p.id);
  const results = over
    ? h(
        'div',
        { class: 'results' },
        h(
          'h3',
          {},
          view.phase === 'gameOver'
            ? view.winnerId
              ? `🏆 ${view.winnerId === view.you ? 'Você venceu o jogo!' : `${nameOf(view.winnerId)} venceu o jogo!`}`
              : 'Jogo encerrado'
            : `Fim da partida ${view.dealNo}`,
        ),
        h(
          'ol',
          { class: 'ranking' },
          ...order.map((id) => {
            const p = view.players.find((x) => x.id === id);
            if (!p) return null;
            const gain = p.title ? pointsForTitle(p.title) : 0;
            return h(
              'li',
              { class: id === view.winnerId ? 'winner' : '' },
              h('span', { class: 'name' }, nameOf(id), id === view.you && h('em', {}, ' (você)')),
              p.title && h('span', { class: 'badge' }, TITLE_LABELS[p.title]),
              h('span', { class: 'muted small' }, ` ${gain > 0 ? `+${gain} · ` : ''}${p.points} pts`),
            );
          }),
        ),
        view.phase === 'handOver' &&
          h('p', { class: 'muted small' }, 'Na próxima partida: primeiro o Cu entrega suas 2 melhores cartas ao Presidente (com 4 ou mais jogadores, o Vice-cu entrega 1 ao Vice-presidente); depois eles devolvem as cartas que quiserem.'),
        view.phase === 'handOver'
          ? amHost
            ? h('button', { type: 'button', class: 'primary wide', disabled: ctx.busy, onClick: ctx.onNext }, 'Próxima partida')
            : h('p', { class: 'muted center' }, 'Aguardando o anfitrião começar a próxima partida…')
          : amHost
            ? h('button', { type: 'button', class: 'primary wide', disabled: ctx.busy, onClick: ctx.onLobby }, 'Jogar novamente')
            : h('p', { class: 'muted center' }, 'Aguardando o anfitrião levar todos de volta para a sala…'),
      )
    : null;

  // ---- troca: cartas entregues e recebidas (cada um vê o que deu e o que recebeu)
  const gaveCards = exchanging && view.exchange ? view.exchange.gave : [];
  const receivedCards = exchanging && view.exchange ? view.exchange.received : [];
  const received =
    gaveCards.length > 0 || receivedCards.length > 0
      ? h(
          'div',
          { class: 'received' },
          gaveCards.length > 0 && h('p', { class: 'label' }, 'Cartas que você entregou'),
          gaveCards.length > 0 && h('div', { class: 'hand gave' }, ...sortPresHand(gaveCards).map((c) => pcardFace(c))),
          receivedCards.length > 0 && h('p', { class: 'label' }, 'Cartas que você recebeu na troca'),
          receivedCards.length > 0 && h('div', { class: 'hand' }, ...sortPresHand(receivedCards).map((c) => pcardFace(c))),
        )
      : null;

  // ---- mão
  const canPick = (playing && myTurn && !ctx.busy) || (mustGive !== null && !ctx.busy);
  const handButtons = hand.map((card) => {
    const index = ctx.selection.indexOf(card.id);
    const sel = index >= 0;
    return h(
      'button',
      {
        type: 'button',
        class: `card-btn${sel ? ' selected' : ''}`,
        disabled: !canPick,
        'aria-pressed': String(sel),
        'aria-label': `${pcardDescription(card)}${sel ? ', selecionada' : ''}`,
        onClick: () => ctx.onToggleCard(card.id),
      },
      pcardFace(card),
      sel && h('span', { class: 'sel-order' }, String(index + 1)),
    );
  });

  // ---- controles
  let controls: HTMLElement | null = null;
  if (playing) {
    const set = classifySet(selected);
    controls = h(
      'div',
      { class: 'preview' },
      selected.length > 0 &&
        h('p', { class: 'label' }, set ? `Sua jogada: ${describeSet(set)}${selected.some((c) => c.rank === null) ? ' (com coringa)' : ''}` : 'Sua jogada'),
      preview.message && h('p', { class: 'reason', role: 'status' }, preview.message),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', class: 'primary', disabled: !myTurn || !preview.canConfirm || ctx.busy, onClick: ctx.onPlay },
          'Jogar',
        ),
        h(
          'button',
          { type: 'button', class: 'secondary', disabled: !view.canPass || ctx.busy, onClick: ctx.onPass },
          'Passar',
        ),
        selected.length > 0 && h('button', { type: 'button', class: 'secondary', onClick: ctx.onClear }, 'Limpar'),
      ),
    );
  } else if (mustGive) {
    const strongest = mustGive.strongest;
    const rightCount = selected.length === mustGive.count;
    const ok = strongest ? isStrongestGive(hand, selected, mustGive.count) : rightCount;
    let reason: string | null = null;
    if (strongest && rightCount && !ok) {
      reason = selected.some((c) => c.rank === null)
        ? 'Coringa não conta: entregue as cartas mais fortes da sua mão.'
        : 'Essas não são as cartas mais fortes da sua mão. Escolha as mais fortes.';
    }
    controls = h(
      'div',
      { class: 'preview' },
      h('p', { class: 'label' }, `${strongest ? 'Entregar' : 'Devolver'} a ${nameOf(mustGive.toId)}: ${selected.length}/${mustGive.count}`),
      reason && h('p', { class: 'reason', role: 'status' }, reason),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', class: 'primary', disabled: !ok || ctx.busy, onClick: ctx.onGive },
          strongest ? 'OK' : 'Devolver cartas',
        ),
        selected.length > 0 && h('button', { type: 'button', class: 'secondary', onClick: ctx.onClear }, 'Limpar'),
      ),
    );
  }

  const emotePanel = emotePanelFor(view.players.map((p) => p.id), view.you, nameOf, ctx.emote);

  const offlineRows = view.players
    .map((p) => ({ id: p.id, btn: ctx.removable(p.id) }))
    .filter((r): r is { id: string; btn: HTMLElement } => r.btn !== null)
    .map((r) => h('p', { class: 'offline-row' }, `${nameOf(r.id)} está desconectado. `, r.btn));

  return h(
    'main',
    { class: 'screen' },
    ctx.brand,
    h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'table-bar' },
        h('span', { class: 'badge' }, `Sala ${room.code}`),
        h(
          'button',
          { type: 'button', class: 'mini sound-toggle', 'aria-pressed': String(ctx.soundMuted), onClick: ctx.onToggleSound },
          ctx.soundMuted ? '🔇 Som desligado' : '🔊 Som ligado',
        ),
      ),
      ctx.banner,
      h('h2', { class: `status${myTurn ? ' mine' : ''}` }, status),
      ctx.tableWrap,
      ...offlineRows,
      !over && emotePanel,
      recent.length > 0 && h('div', { class: 'last-play', role: 'status' }, ...recent.map((t) => h('div', {}, t))),
      hint && h('p', { class: 'muted small center' }, hint),
      received,
      results,
      !over && h('p', { class: 'label' }, `Sua mão (${view.hand.length})`),
      !over && h('div', { class: 'hand' }, ...handButtons),
      controls,
      h('p', { class: 'label' }, 'Placar'),
      scores,
      h('button', { type: 'button', class: 'link', disabled: ctx.busy, onClick: ctx.onLeave }, 'Sair da sala'),
    ),
  );
}
