import {
  AVATAR_COUNT,
  EMOTE_COOLDOWN_MS,
  COLORS,
  COLOR_LABELS,
  GAME_NAME,
  HUB_NAME,
  NICKNAME_MAX_LENGTH,
  PRESIDENTE_NAME,
  REMOVE_AFTER_MS,
  ROOM_CODE_LENGTH,
  isWildKind,
  normalizeRoomCode,
} from '@boteco/shared';
import type { Appearance, Card, Color, GameId, GameView, JoinedPayload, PresView, RoomView, SessionInfo } from '@boteco/shared';
import { h } from './dom.ts';
import {
  api,
  clearSession,
  loadLook,
  loadNickname,
  saveLook,
  loadSession,
  saveNickname,
  saveSession,
  socket,
} from './net.ts';
import {
  emptySelection,
  isMyTurn,
  moveCard,
  previewSelection,
  pruneSelection,
  setCardColor,
  toggleCard,
} from './selection.ts';
import type { SelectionPreview, SelectionState } from './selection.ts';
import { GAMES } from './hub/games.ts';
import { HubController } from './hub/index.ts';
import { PresTableController } from './presidente/index.ts';
import { pruneIds } from './presidente/cards.ts';
import { presScreen } from './presidente/screen.ts';
import { TableController } from './table/index.ts';
import type { TableSeatInfo } from './table/index.ts';
import { characterEditor, characterThumb } from './character/editor.ts';
import { emotePanelFor } from './character/emotePanel.ts';
import type { EmoteCtx } from './character/emotePanel.ts';
import { BarTube } from './media/bartube.ts';
import './style.css';

const AVATARS = ['🍺', '🍻', '🧉', '⚽', '🎲', '🥃', '🍢', '🍤', '🎸', '🕺', '🐓', '🐶'];
if (AVATARS.length !== AVATAR_COUNT) throw new Error('AVATARS deve ter AVATAR_COUNT itens');

// ---------------------------------------------------------------- estado

const state = {
  ready: false, // primeira tentativa de conexão/retomada concluída
  connected: false,
  busy: false,
  session: null as SessionInfo | null,
  room: null as RoomView | null,
  game: null as GameView | null,
  /** Visão do Presidente (quando a sala joga o Presidente) e as cartas escolhidas na mão. */
  pres: null as PresView | null,
  presSelection: [] as string[],
  /** Jogo escolhido na lista da mesa (null no link de convite: o jogo vem da sala). */
  gameId: null as GameId | null,
  /** Cartas escolhidas para a jogada, na ordem, e as cores dos coringas. */
  selection: emptySelection() as SelectionState,
  /** Fim (Date.now) de cada janela de denúncia de UNO, por jogador; o servidor manda o tempo restante. */
  deadlines: {} as Record<string, number>,
  /** Quando (Date.now) cada jogador desconectado caiu; serve para liberar o botão "Remover" aos 60 s. */
  offlineSince: {} as Record<string, number>,
  nickname: loadNickname(),
  /** Aparência do seu personagem (guardada no navegador). */
  look: loadLook(),
  /** Provocações: quem é o alvo escolhido (null = todos) e até quando o botão fica travado. */
  emoteTarget: null as string | null,
  emoteLockUntil: 0,
  code: '',
  error: null as string | null,
  notice: null as string | null,
  copied: false,
  /** Lista com todas as cartas já jogadas (aberta ao tocar no descarte). */
  showHistory: false,
  /** Tela inicial: o salão do bar ('hub') ou a entrada do jogo escolhido ('game'). Link de convite vai direto ao jogo. */
  screen: 'hub' as 'hub' | 'game',
  /** Mesa do salão em que a pessoa tocou (abre a lista de jogos). */
  pickTable: null as number | null,
};

/** Código vindo do link de convite (?sala=ABCDE). */
const inviteCode = normalizeRoomCode(new URLSearchParams(location.search).get('sala'));
if (inviteCode) {
  state.code = inviteCode;
  state.screen = 'game';
}

const root = document.getElementById('app')!;

/** Salão do bar (Phaser): tocar numa mesa abre a escolha de jogo. */
const hub = new HubController({
  onTable: (id) => {
    state.pickTable = id;
    render();
  },
});

/** Mesa gráfica (Phaser): criada uma vez; tocar no monte compra, tocar no descarte abre o histórico. */
const table = new TableController({
  onDraw: () => {
    if (state.game?.canDraw && !state.busy) void gameAction(() => api.draw(), false);
  },
  onHistory: () => {
    state.showHistory = true;
    render();
  },
  onComputer: () => bartube.open(),
});

/** Mesa gráfica do Presidente (Phaser): criada uma vez, como a do UNO. */
const presTable = new PresTableController({ onComputer: () => bartube.open() });

/** BarTube: vídeo compartilhado da sala (janelas ficam fora da tela redesenhada). */
const bartube = new BarTube();
const mediaApi = {
  add: (url: string) => api.mediaAdd(url),
  next: (uid: number) => api.mediaNext(uid),
  stop: () => api.mediaStop(),
  ended: (uid: number) => api.mediaEnded(uid),
};

const GAME_TITLES: Record<GameId, { name: string; tagline: string }> = {
  uno: { name: GAME_NAME, tagline: 'Cartas, cerveja gelada e a velha rivalidade da mesa.' },
  presidente: { name: PRESIDENTE_NAME, tagline: 'Cubra a mesa, suba de cargo e brinde no fim.' },
};

function gameBrand(id: GameId): HTMLElement {
  const g = GAME_TITLES[id];
  return brand(g.name, g.tagline);
}

function setError(message: string | null): void {
  state.error = message;
  state.notice = null;
}

function inviteLink(code: string): string {
  return `${location.origin}/?sala=${code}`;
}

function syncOffline(room: RoomView): void {
  const now = Date.now();
  state.offlineSince = {};
  for (const p of room.players) if (p.offlineMs !== null) state.offlineSince[p.id] = now - p.offlineMs;
}

function setUrlForRoom(code: string | null): void {
  history.replaceState(null, '', code ? `/?sala=${code}` : '/');
}

// ---------------------------------------------------------------- ações

function enterRoom(payload: JoinedPayload): void {
  state.session = payload.session;
  state.room = payload.room;
  syncOffline(payload.room);
  state.error = null;
  state.notice = null;
  saveSession(payload.session);
  saveNickname(state.nickname);
  setUrlForRoom(payload.room.code);
  bartube.attach(mediaApi);
}

function leaveToHome(notice: string | null): void {
  bartube.detach();
  clearSession();
  state.session = null;
  state.room = null;
  state.game = null;
  state.pres = null;
  state.presSelection = [];
  state.gameId = null;
  table.reset();
  presTable.reset();
  state.selection = emptySelection();
  state.deadlines = {};
  state.code = '';
  state.screen = 'hub';
  state.pickTable = null;
  state.notice = notice;
  state.copied = false;
  setUrlForRoom(null);
}

async function createRoom(): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  setError(null);
  render();
  const res = await api.create(state.nickname, state.gameId ?? 'uno', state.look);
  state.busy = false;
  if (res.ok) enterRoom(res);
  else setError(res.message);
  render();
}

async function joinRoom(): Promise<void> {
  if (state.busy) return;
  const code = normalizeRoomCode(state.code);
  if (!code) {
    setError(`Digite o código da sala (${ROOM_CODE_LENGTH} caracteres).`);
    render();
    return;
  }
  state.busy = true;
  setError(null);
  render();
  const res = await api.join(code, state.nickname, state.look);
  state.busy = false;
  if (res.ok) enterRoom(res);
  else setError(res.message);
  render();
}

async function leaveRoom(): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  render();
  await api.leave(); // mesmo que falhe, voltamos ao início; o servidor limpa por tempo
  state.busy = false;
  leaveToHome(null);
  render();
}

async function startGame(): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  setError(null);
  render();
  const res = await api.start();
  state.busy = false;
  if (!res.ok) setError(res.message);
  render();
}

/** Envia uma ação de jogo. O servidor decide; se recusar, mostramos o motivo. */
async function gameAction(
  send: () => ReturnType<typeof api.draw>,
  clearSelectionOnSuccess = true,
): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  setError(null);
  render();
  const res = await send();
  state.busy = false;
  // DUPLICATE_ACTION = o servidor já tinha processado: não é erro para o jogador.
  if (!res.ok && res.code !== 'DUPLICATE_ACTION') setError(res.message);
  if (res.ok && clearSelectionOnSuccess) state.selection = emptySelection();
  render();
}

/** Envia uma ação do Presidente. O servidor decide; se recusar, mostramos o motivo. */
async function presAction(send: () => ReturnType<typeof api.presPass>, clearSelectionOnSuccess = true): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  setError(null);
  render();
  const res = await send();
  state.busy = false;
  if (!res.ok && res.code !== 'DUPLICATE_ACTION') setError(res.message);
  if (res.ok && clearSelectionOnSuccess) state.presSelection = [];
  render();
}

function togglePresCard(id: string): void {
  state.presSelection = state.presSelection.includes(id)
    ? state.presSelection.filter((x) => x !== id)
    : [...state.presSelection, id];
  setError(null);
  render();
}

/** UNO e denúncia são urgentes (prazo de 3 s): não esperam outra ação em andamento. */
async function fastAction(send: () => ReturnType<typeof api.draw>): Promise<void> {
  const res = await send();
  if (!res.ok && res.code !== 'DUPLICATE_ACTION') setError(res.message);
  else if (res.ok) setError(null);
  render();
}

function toggleSelect(card: Card): void {
  state.selection = toggleCard(state.selection, card.id);
  setError(null);
  render();
}

async function confirmPlay(): Promise<void> {
  if (!state.game) return;
  const preview = previewSelection(state.game, state.selection);
  if (!preview.canConfirm) return;
  await gameAction(() =>
    api.play(
      preview.cards.map((c) => c.id),
      preview.colors.length > 0 ? preview.colors : undefined,
    ),
  );
}

async function removeOffline(playerId: string): Promise<void> {
  await gameAction(() => api.remove(playerId), false);
}

/** Texto e estado do botão "Remover": só habilita depois de 60 s com o jogador desconectado. */
function syncRemoveButton(el: HTMLButtonElement): void {
  const left = Number(el.dataset.enableAt) - Date.now();
  el.disabled = left > 0;
  el.textContent = left > 0 ? `Remover (${Math.ceil(left / 1000)}s)` : 'Remover';
}

async function backToLobby(): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  setError(null);
  render();
  const res = await api.lobby();
  state.busy = false;
  if (!res.ok) setError(res.message);
  render();
}

async function copyInvite(): Promise<void> {
  if (!state.room) return;
  const link = inviteLink(state.room.code);
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: GAME_TITLES[state.room.gameId].name, text: 'Bora jogar uma partida?', url: link });
      return;
    }
    await navigator.clipboard.writeText(link);
    state.copied = true;
    render();
    setTimeout(() => {
      state.copied = false;
      render();
    }, 2000);
  } catch {
    window.prompt('Copie o link de convite:', link);
  }
}

// ---------------------------------------------------------------- telas

function brand(title: string = GAME_NAME, tagline = 'Cartas, cerveja gelada e a velha rivalidade da mesa.'): HTMLElement {
  return h(
    'header',
    { class: 'brand' },
    h('div', { class: 'brand-mug', 'aria-hidden': 'true' }, '🍺'),
    h('h1', {}, title),
    h('p', { class: 'tagline' }, tagline),
  );
}

/** Tela inicial: o salão do bar. Tocar numa mesa abre a lista de jogos. */
function hubScreen(): HTMLElement {
  const wrap = h('div', { class: 'hub-wrap' });
  hub.mount(wrap);
  hub.start();
  const pick = (id: number) => () => {
    state.pickTable = id;
    render();
  };
  return h(
    'main',
    { class: 'screen hub-screen' },
    brand(HUB_NAME, 'Escolha uma mesa e sente para jogar.'),
    banner(),
    wrap,
    // Botões das mesas: sempre presentes para teclado/leitor de tela (visíveis só se o desenho não carregar).
    h(
      'nav',
      { class: hub.unavailable ? 'table-buttons' : 'sr-only', 'aria-label': 'Mesas do salão' },
      ...[1, 2, 3, 4, 5].map((id) => h('button', { type: 'button', class: 'secondary', onClick: pick(id) }, `Mesa ${id}`)),
    ),
    state.pickTable !== null && gamePicker(state.pickTable),
  );
}

/** Lista de jogos da mesa escolhida. Cada jogo aparece com seu ícone. */
function gamePicker(tableId: number): HTMLElement {
  const close = () => {
    state.pickTable = null;
    render();
  };
  return h(
    'div',
    { class: 'modal-back', onClick: close },
    h(
      'div',
      { class: 'modal', role: 'dialog', 'aria-label': `Mesa ${tableId}: escolha o jogo`, onClick: (e: Event) => e.stopPropagation() },
      h('h3', {}, `Mesa ${tableId}`),
      h('p', { class: 'muted small' }, 'Qual jogo vai rolar?'),
      h(
        'ul',
        { class: 'game-list' },
        ...GAMES.map((g) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                type: 'button',
                class: 'game-option',
                onClick: () => {
                  state.pickTable = null;
                  state.gameId = g.id;
                  state.screen = 'game';
                  render();
                },
              },
              h('span', { class: 'game-icon', 'aria-hidden': 'true' }, g.icon),
              h('span', { class: 'game-text' }, h('strong', {}, g.name), h('small', {}, g.description)),
            ),
          ),
        ),
      ),
      h('button', { type: 'button', class: 'secondary', onClick: close }, 'Voltar ao salão'),
    ),
  );
}

function banner(): HTMLElement | null {
  if (state.error) return h('div', { class: 'msg error', role: 'alert' }, state.error);
  if (state.notice) return h('div', { class: 'msg info', role: 'status' }, state.notice);
  return null;
}

function homeScreen(): HTMLElement {
  const nick = h('input', {
    id: 'nick',
    type: 'text',
    value: state.nickname,
    maxlength: NICKNAME_MAX_LENGTH * 2,
    placeholder: 'Ex.: Zé da Esquina',
    autocomplete: 'nickname',
    autocapitalize: 'words',
    onInput: (e: Event) => {
      state.nickname = (e.target as HTMLInputElement).value;
    },
  });
  const code = h('input', {
    id: 'code',
    type: 'text',
    value: state.code,
    maxlength: 12,
    placeholder: 'ABCDE',
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: false,
    class: 'code-input',
    onInput: (e: Event) => {
      state.code = (e.target as HTMLInputElement).value;
    },
  });

  const submitJoin = (e: Event) => {
    e.preventDefault();
    void joinRoom();
  };

  const hasInvite = Boolean(inviteCode);

  return h(
    'main',
    { class: 'screen' },
    state.gameId ? gameBrand(state.gameId) : hasInvite ? brand(HUB_NAME, 'Você foi convidado para uma mesa do bar.') : brand(),
    h(
      'section',
      { class: 'card' },
      banner(),
      hasInvite &&
        h('p', { class: 'invite-hint' }, `Você foi convidado para a sala `, h('strong', {}, inviteCode!), '.'),
      h('label', { for: 'nick' }, 'Seu apelido'),
      nick,
      h(
        'form',
        { class: 'join-form', onSubmit: submitJoin },
        h('label', { for: 'code' }, 'Código da sala'),
        h(
          'div',
          { class: 'row' },
          code,
          h(
            'button',
            { type: 'submit', class: hasInvite ? 'primary' : 'secondary', disabled: state.busy },
            'Entrar',
          ),
        ),
      ),
      h('div', { class: 'divider' }, h('span', {}, 'ou')),
      h(
        'button',
        {
          type: 'button',
          class: hasInvite ? 'secondary wide' : 'primary wide',
          disabled: state.busy,
          onClick: () => void createRoom(),
        },
        'Criar sala',
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'link-btn',
          onClick: () => {
            state.screen = 'hub';
            state.error = null;
            render();
          },
        },
        '← Voltar ao salão do bar',
      ),
    ),
  );
}

function playerRow(_room: RoomView, p: RoomView['players'][number], isMe: boolean): HTMLElement {
  return h(
    'li',
    { class: `player${p.connected ? '' : ' offline'}` },
    h('span', { class: 'avatar thumb-wrap', 'aria-hidden': 'true' }, characterThumb(isMe ? state.look : p.look)),
    h('span', { class: 'name' }, p.nickname, isMe && h('em', {}, ' (você)')),
    p.isHost && h('span', { class: 'badge host' }, 'Anfitrião'),
    !p.connected && h('span', { class: 'badge off' }, 'Reconectando…'),
  );
}

/** Muda o personagem: guarda no navegador e avisa a sala (só vale antes da partida). */
function changeLook(next: Appearance): void {
  state.look = next;
  saveLook(next);
  render();
  void api.setLook(next);
}

function roomScreen(room: RoomView): HTMLElement {
  const me = state.session?.playerId;
  const amHost = room.hostId === me;
  const count = room.players.length;

  if (room.status !== 'lobby' && room.gameId === 'presidente' && state.pres) return presGameScreen(room, state.pres);
  if (room.status !== 'lobby' && room.gameId === 'uno' && state.game) return gameScreen(room, state.game);

  if (room.status !== 'lobby') {
    return h(
      'main',
      { class: 'screen' },
      gameBrand(room.gameId),
      h(
        'section',
        { class: 'card' },
        banner(),
        h(
          'h2',
          {},
          room.status === 'playing' ? 'Partida em andamento' : 'Partida encerrada',
        ),
        h('p', { class: 'muted' }, room.status === 'playing' ? 'Carregando a mesa…' : 'Os jogadores continuam na sala.'),
        h('ul', { class: 'players' }, ...room.players.map((p) => playerRow(room, p, p.id === me))),
        room.status === 'finished' &&
          amHost &&
          h('button', { type: 'button', class: 'primary wide', disabled: state.busy, onClick: () => void backToLobby() }, 'Jogar novamente'),
        h('button', { type: 'button', class: 'secondary wide', disabled: state.busy, onClick: () => void leaveRoom() }, 'Sair da sala'),
      ),
    );
  }

  let startHint: string | null = null;
  if (count < room.minPlayers) startHint = `Aguardando mais ${room.minPlayers - count} jogador(es)…`;
  else if (room.players.some((p) => !p.connected)) startHint = 'Há jogadores reconectando…';

  const canStart = amHost && startHint === null && !state.busy;

  return h(
    'main',
    { class: 'screen' },
    gameBrand(room.gameId),
    h(
      'section',
      { class: 'card' },
      banner(),
      h('p', { class: 'label' }, 'Código da sala'),
      h('div', { class: 'room-code', 'aria-label': `Código da sala ${room.code.split('').join(' ')}` }, room.code),
      h(
        'button',
        { type: 'button', class: 'secondary wide', onClick: () => void copyInvite() },
        state.copied ? '✔ Link copiado!' : 'Copiar link de convite',
      ),
      h(
        'h2',
        {},
        `Jogadores `,
        h('span', { class: 'count' }, `${count}/${room.maxPlayers}`),
      ),
      h('ul', { class: 'players' }, ...room.players.map((p) => playerRow(room, p, p.id === me))),
      h('h2', {}, 'Seu personagem'),
      characterEditor(state.look, changeLook),
      h(
        'p',
        { class: 'muted small' },
        room.gameId === 'presidente'
          ? `Esta partida usará ${room.deckCount === 1 ? '1 baralho completo' : '2 baralhos completos'}, com os coringas.`
          : `Esta partida usará ${room.deckCount === 1 ? '1 baralho' : '2 baralhos'}.`,
      ),
      amHost
        ? h(
            'div',
            { class: 'actions' },
            h(
              'button',
              { type: 'button', class: 'primary wide', disabled: !canStart, onClick: () => void startGame() },
              'Iniciar partida',
            ),
            startHint && h('p', { class: 'muted small center' }, startHint),
          )
        : h('p', { class: 'muted center' }, 'Aguardando o anfitrião iniciar a partida…'),
      h(
        'button',
        { type: 'button', class: 'link', disabled: state.busy, onClick: () => void leaveRoom() },
        'Sair da sala',
      ),
    ),
  );
}

// ---------------------------------------------------------------- mesa de teste (provisória)
// Interface funcional só para exercitar as regras entre navegadores. A mesa do boteco
// (Phaser, animações, ambientação) é a Etapa 4.

const KIND_SYMBOL: Record<Card['kind'], string> = {
  number: '',
  skip: '⊘',
  reverse: '⇄',
  draw2: '+2',
  wild: '★',
  wild4: '+4',
};

function cardText(card: Card): string {
  return card.kind === 'number' ? String(card.value) : KIND_SYMBOL[card.kind];
}

function cardDescription(card: Card): string {
  const names: Record<Card['kind'], string> = {
    number: `número ${card.value}`,
    skip: 'bloqueio',
    reverse: 'inversor',
    draw2: '+2',
    wild: 'coringa',
    wild4: 'coringa +4',
  };
  return card.color ? `${names[card.kind]} ${COLOR_LABELS[card.color]}` : names[card.kind];
}

function cardFace(card: Card, extraClass = ''): HTMLElement {
  return h(
    'span',
    {
      class: `card-face c-${card.color ?? 'wild'} ${extraClass}`,
      role: 'img',
      'aria-label': cardDescription(card),
    },
    cardText(card),
  );
}

function sortedHand(hand: Card[]): Card[] {
  const rank = (c: Card) => (c.color ? COLORS.indexOf(c.color) : COLORS.length);
  return [...hand].sort(
    (a, b) => rank(a) - rank(b) || a.kind.localeCompare(b.kind) || (a.value ?? 0) - (b.value ?? 0),
  );
}

function secondsLeft(deadline: number): string {
  return `${(Math.max(0, deadline - Date.now()) / 1000).toFixed(1)}s`;
}

function colorButtons(onPick: (color: Color) => void, chosen?: Color, small = false): HTMLElement {
  return h(
    'div',
    { class: 'color-row' },
    ...COLORS.map((color: Color) =>
      h(
        'button',
        {
          type: 'button',
          class: `color-btn c-${color}${small ? ' small' : ''}${chosen === color ? ' chosen' : ''}`,
          'aria-pressed': String(chosen === color),
          onClick: () => onPick(color),
        },
        COLOR_LABELS[color],
      ),
    ),
  );
}

function selectionPanel(preview: SelectionPreview): HTMLElement | null {
  if (preview.cards.length === 0) return null;
  const last = preview.cards.length - 1;
  const mini = (label: string, text: string, disabled: boolean, onClick: () => void) =>
    h('button', { type: 'button', class: 'mini', disabled, 'aria-label': label, onClick }, text);

  return h(
    'div',
    { class: 'preview' },
    h('p', { class: 'label' }, `Sua jogada: ${preview.cards.length} carta${preview.cards.length > 1 ? 's' : ''}, nesta ordem`),
    h(
      'div',
      { class: 'preview-cards' },
      ...preview.cards.map((card, i) =>
        h(
          'div',
          { class: 'preview-item' },
          h('span', { class: 'order' }, String(i + 1)),
          cardFace(card),
          h(
            'div',
            { class: 'preview-ctl' },
            mini(`Mover ${cardDescription(card)} para trás`, '◀', i === 0, () => {
              state.selection = moveCard(state.selection, card.id, -1);
              render();
            }),
            mini(`Mover ${cardDescription(card)} para frente`, '▶', i === last, () => {
              state.selection = moveCard(state.selection, card.id, 1);
              render();
            }),
            mini(`Tirar ${cardDescription(card)} da jogada`, '✕', false, () => toggleSelect(card)),
          ),
          isWildKind(card.kind) &&
            colorButtons(
              (color) => {
                state.selection = setCardColor(state.selection, card.id, color);
                render();
              },
              state.selection.colors[card.id],
              true,
            ),
        ),
      ),
    ),
    preview.message && h('p', { class: 'reason', role: 'status' }, preview.message),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        {
          type: 'button',
          class: 'primary',
          disabled: !preview.canConfirm || state.busy,
          onClick: () => void confirmPlay(),
        },
        'Confirmar jogada',
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'secondary',
          onClick: () => {
            state.selection = emptySelection();
            render();
          },
        },
        'Cancelar',
      ),
    ),
  );
}

function resultsPanel(room: RoomView, game: GameView, nameOf: (id: string) => string): HTMLElement {
  const amHost = room.hostId === game.you;
  const ranking = [...game.players].sort((a, b) =>
    a.id === game.winnerId ? -1 : b.id === game.winnerId ? 1 : a.handCount - b.handCount,
  );
  return h(
    'div',
    { class: 'results' },
    h('h3', {}, game.winnerId ? `🏆 ${game.winnerId === game.you ? 'Você venceu!' : `${nameOf(game.winnerId)} venceu!`}` : 'Partida encerrada'),
    !game.winnerId && h('p', { class: 'muted small' }, 'Não restaram jogadores suficientes para continuar.'),
    h(
      'ol',
      { class: 'ranking' },
      ...ranking.map((p) =>
        h(
          'li',
          { class: p.id === game.winnerId ? 'winner' : '' },
          h('span', { class: 'name' }, nameOf(p.id), p.id === game.you && h('em', {}, ' (você)')),
          h('span', { class: 'badge' }, p.id === game.winnerId ? 'venceu' : `${p.handCount} carta(s)`),
        ),
      ),
    ),
    amHost
      ? h(
          'button',
          { type: 'button', class: 'primary wide', disabled: state.busy, onClick: () => void backToLobby() },
          'Jogar novamente',
        )
      : h('p', { class: 'muted center' }, 'Aguardando o anfitrião levar todos de volta para a sala…'),
  );
}

/** Botão "Remover" (só o anfitrião vê, só para quem está desconectado). */
function removable(room: RoomView, youId: string, playerId: string): HTMLElement | null {
  const offline = room.players.some((x) => x.id === playerId && !x.connected);
  if (!offline || room.hostId !== youId || playerId === youId) return null;
  const enableAt = (state.offlineSince[playerId] ?? Date.now()) + REMOVE_AFTER_MS;
  const btn = h('button', {
    type: 'button',
    class: 'mini remove',
    'data-enable-at': String(enableAt),
    onClick: () => void removeOffline(playerId),
  });
  syncRemoveButton(btn);
  return btn;
}

function gameScreen(room: RoomView, game: GameView): HTMLElement {
  const nameOf = (id: string) => room.players.find((p) => p.id === id)?.nickname ?? 'Jogador';
  const playing = game.phase === 'playing';
  const myTurn = isMyTurn(game);
  const preview = previewSelection(game, state.selection);
  const canSelect = myTurn && !game.frozen && !state.busy;

  let status: string;
  if (!playing) status = 'Fim de jogo';
  else if (game.frozen) status = 'Aguardando a denúncia de UNO…';
  else status = myTurn ? 'Sua vez!' : `Vez de ${nameOf(game.currentPlayerId)}`;

  let hint: string | null = null;
  if (myTurn && !game.frozen) {
    if (game.pending) {
      hint = 'Responda com uma carta permitida ou compre toda a pilha (e perca a vez).';
    } else if (game.hasDrawn) {
      hint = 'Você já comprou neste turno: jogue (uma ou mais cartas) ou passe a vez.';
    } else if (state.selection.ids.length === 0) {
      hint = 'Jogue, compre uma carta (uma vez por turno) ou passe a vez.';
    }
  }

  const seats: TableSeatInfo[] = room.players.map((p) => ({
      id: p.id,
      name: p.nickname,
      avatar: AVATARS[p.avatar % AVATARS.length] ?? '🙂',
      look: p.look,
      connected: p.connected,
    }));
  const tableWrap = h('div', { class: 'table-wrap' });
  table.mount(tableWrap);
  table.update(game, seats);

  // Jogadores desconectados: o anfitrião pode removê-los depois de 60 s.
  const offlineRows = playing
    ? game.players
        .map((p) => ({ id: p.id, btn: removable(room, game.you, p.id) }))
        .filter((r): r is { id: string; btn: HTMLElement } => r.btn !== null)
        .map((r) => h('p', { class: 'offline-row' }, `${nameOf(r.id)} está desconectado. `, r.btn))
    : [];

  const myWindow = game.unoWindows.find((w) => w.playerId === game.you);
  const reportable = playing ? game.unoWindows.filter((w) => w.playerId !== game.you) : [];

  return h(
    'main',
    { class: 'screen' },
    brand(),
    h(
      'section',
      { class: 'card' },
      h(
        'div',
        { class: 'table-bar' },
        h('span', { class: 'badge' }, `Sala ${room.code}`),
        h(
          'button',
          {
            type: 'button',
            class: 'mini sound-toggle',
            'aria-pressed': String(table.sound.muted),
            onClick: () => {
              table.sound.setMuted(!table.sound.muted);
              render();
            },
          },
          table.sound.muted ? '🔇 Som desligado' : '🔊 Som ligado',
        ),
      ),
      banner(),
      h('h2', { class: `status${myTurn && !game.frozen ? ' mine' : ''}` }, status),

      playing &&
        game.pending &&
        h(
          'div',
          { class: 'alert pending', role: 'status' },
          `Compra acumulada: ${game.pending.total} cartas. `,
          myTurn
            ? 'Responda com uma carta permitida ou compre tudo.'
            : `Quem está na vez precisa responder ou comprar.`,
        ),
      playing &&
        game.frozen &&
        h(
          'div',
          { class: 'alert frozen', role: 'status' },
          'Jogadas suspensas: alguém ficou sem cartas e pode ser denunciado por falta de UNO.',
        ),
      playing &&
        game.lastPlay &&
        h(
          'p',
          { class: 'last-play', role: 'status' },
          `${game.lastPlay.playerId === game.you ? 'Você' : nameOf(game.lastPlay.playerId)} jogou ${game.lastPlay.count} ${game.lastPlay.count === 1 ? 'carta' : 'cartas'}.`,
        ),

      // O botão UNO (só do dono) e os de denúncia (dos outros) só existem enquanto a janela está aberta.
      playing &&
        myWindow &&
        h(
          'button',
          { type: 'button', class: 'uno-btn', onClick: () => void fastAction(() => api.uno()) },
          'UNO! (',
          h('span', { class: 'countdown', 'data-deadline': String(state.deadlines[game.you] ?? 0) }, secondsLeft(state.deadlines[game.you] ?? 0)),
          ')',
        ),
      ...reportable.map((w) =>
        h(
          'button',
          {
            type: 'button',
            class: 'report-btn',
            onClick: () => void fastAction(() => api.report(w.playerId)),
          },
          `🚨 Denunciar ${nameOf(w.playerId)}: sem UNO! (`,
          h('span', { class: 'countdown', 'data-deadline': String(state.deadlines[w.playerId] ?? 0) }, secondsLeft(state.deadlines[w.playerId] ?? 0)),
          ')',
        ),
      ),

      tableWrap,
      playing && emotePanelFor(game.players.map((p) => p.id), game.you, nameOf, emoteCtx()),
      ...offlineRows,

      !playing && resultsPanel(room, game, nameOf),

      (playing || game.hand.length > 0) && h('p', { class: 'label' }, `Sua mão (${game.hand.length})`),
      h(
        'div',
        { class: 'hand' },
        ...sortedHand(game.hand).map((card) => {
          const index = state.selection.ids.indexOf(card.id);
          const selected = index >= 0;
          const playable = canSelect && game.playableCardIds.includes(card.id);
          return h(
            'button',
            {
              type: 'button',
              class: `card-btn${playable ? ' playable' : ''}${selected ? ' selected' : ''}`,
              disabled: !canSelect,
              'aria-pressed': String(selected),
              'aria-label': `${cardDescription(card)}${selected ? `, selecionada, posição ${index + 1}` : ''}`,
              onClick: () => toggleSelect(card),
            },
            cardFace(card),
            selected && h('span', { class: 'sel-order' }, String(index + 1)),
          );
        }),
      ),

      selectionPanel(preview),
      hint && h('p', { class: 'muted small center' }, hint),

      playing &&
        h(
          'div',
          { class: 'row actions-row' },
          h(
            'button',
            {
              type: 'button',
              class: 'secondary',
              disabled: !game.canDraw || state.busy,
              onClick: () => void gameAction(() => api.draw(), false),
            },
            game.pending && game.canDraw ? `Comprar ${game.pending.total} cartas` : 'Comprar carta',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'secondary',
              disabled: !game.canPass || state.busy,
              onClick: () => void gameAction(() => api.pass(), false),
            },
            'Passar a vez',
          ),
        ),
      state.showHistory && historyModal(game),
      h(
        'button',
        { type: 'button', class: 'link', disabled: state.busy, onClick: () => void leaveRoom() },
        'Sair da sala',
      ),
    ),
  );
}

/** Tela do Presidente: monta a mesa gráfica e entrega o resto para presidente/screen.ts. */
function presGameScreen(room: RoomView, view: PresView): HTMLElement {
  const seats: TableSeatInfo[] = room.players.map((p) => ({
    id: p.id,
    name: p.nickname,
    avatar: AVATARS[p.avatar % AVATARS.length] ?? '🙂',
    look: p.look,
    connected: p.connected,
  }));
  const tableWrap = h('div', { class: 'table-wrap' });
  presTable.mount(tableWrap);
  presTable.update(view, seats);

  return presScreen({
    room,
    view,
    avatars: AVATARS,
    selection: state.presSelection,
    busy: state.busy,
    brand: gameBrand('presidente'),
    banner: banner(),
    tableWrap,
    tableUnavailable: presTable.unavailable,
    soundMuted: presTable.sound.muted,
    removable: (id) => removable(room, view.you, id),
    onToggleSound: () => {
      presTable.sound.setMuted(!presTable.sound.muted);
      render();
    },
    onToggleCard: togglePresCard,
    onClear: () => {
      state.presSelection = [];
      render();
    },
    onPlay: () => void presAction(() => api.presPlay(state.presSelection)),
    onPass: () => void presAction(() => api.presPass()),
    onGive: () => void presAction(() => api.presGive(state.presSelection)),
    onNext: () => void presAction(() => api.presNext(), false),
    onLobby: () => void backToLobby(),
    onLeave: () => void leaveRoom(),
    emote: emoteCtx(),
  });
}

/** Estado e ações do painel de provocações (UNO e Presidente). */
function emoteCtx(): EmoteCtx {
  return {
    target: state.emoteTarget,
    locked: Date.now() < state.emoteLockUntil,
    onTarget: (id) => {
      state.emoteTarget = id;
      render();
    },
    onSend: (emoji) => void sendEmote(emoji),
  };
}

/** Provocação em emoji: o servidor repassa à sala; aqui só travamos o botão por um instante. */
async function sendEmote(emoji: string): Promise<void> {
  if (Date.now() < state.emoteLockUntil) return;
  state.emoteLockUntil = Date.now() + EMOTE_COOLDOWN_MS;
  setTimeout(render, EMOTE_COOLDOWN_MS + 50);
  render();
  const res = await api.emote(emoji, state.emoteTarget);
  if (!res.ok) {
    state.emoteLockUntil = 0;
    setError(res.message);
    render();
  }
}

function historyModal(game: GameView): HTMLElement {
  const close = () => {
    state.showHistory = false;
    render();
  };
  return h(
    'div',
    { class: 'modal-back', onClick: close },
    h(
      'div',
      { class: 'modal', role: 'dialog', 'aria-label': 'Cartas jogadas', onClick: (e: Event) => e.stopPropagation() },
      h('h3', {}, `Cartas jogadas (${game.discardHistory.length})`),
      h('p', { class: 'muted small' }, 'Da mais antiga para a mais recente. Se o monte acabar, o descarte é reembaralhado e a lista recomeça.'),
      h(
        'ol',
        { class: 'history' },
        ...game.discardHistory.map((c) => h('li', {}, cardFace(c))),
      ),
      h('button', { type: 'button', onClick: close }, 'Fechar'),
    ),
  );
}

function loadingScreen(): HTMLElement {
  return h('main', { class: 'screen' }, brand(HUB_NAME, 'Abrindo as portas…'), h('p', { class: 'center muted' }, 'Conectando ao bar…'));
}

function render(): void {
  const active = document.activeElement as HTMLElement | null;
  const focusId = active?.id ?? null;
  const selStart = (active as HTMLInputElement | null)?.selectionStart ?? null;

  const connBanner =
    state.ready && !state.connected
      ? h('div', { class: 'conn-banner', role: 'status' }, 'Sem conexão. Tentando reconectar…')
      : null;

  const inHub = state.ready && !state.room && state.screen === 'hub';
  if (!inHub) hub.stop();

  const screen = !state.ready
    ? loadingScreen()
    : state.room
      ? roomScreen(state.room)
      : inHub
        ? hubScreen()
        : homeScreen();

  root.replaceChildren(...[connBanner, screen].filter((n): n is HTMLElement => n !== null));

  if (focusId) {
    const again = document.getElementById(focusId) as HTMLInputElement | null;
    if (again) {
      again.focus();
      if (selStart !== null && again.setSelectionRange) {
        try {
          again.setSelectionRange(selStart, selStart);
        } catch {
          /* tipos sem seleção */
        }
      }
    }
  }
}

// ---------------------------------------------------------------- conexão

async function tryResume(): Promise<void> {
  const saved = loadSession();
  if (!saved) return;
  // Se o link de convite é de OUTRA sala, não retomamos a antiga automaticamente.
  if (inviteCode && inviteCode !== saved.roomCode) return;

  const res = await api.resume(saved.token);
  if (res.ok) {
    enterRoom(res);
  } else if (res.code === 'SESSION_INVALID' || res.code === 'ROOM_NOT_FOUND') {
    leaveToHome('Sua sessão anterior expirou. Entre em uma sala novamente.');
    if (inviteCode) {
      state.code = inviteCode;
      setUrlForRoom(inviteCode);
    }
  }
  // Erros transitórios (timeout, limite): mantemos a sessão salva para a próxima tentativa.
}

socket.on('connect', () => {
  state.connected = true;
  void (async () => {
    // Em toda (re)conexão, reapresenta o token para retomar mão e posição.
    if (state.session || !state.ready) await tryResume();
    state.ready = true;
    render();
  })();
});

socket.on('disconnect', (reason) => {
  state.connected = false;
  // "io server disconnect" = o servidor nos derrubou (ex.: sessão assumida em outra aba).
  if (reason === 'io server disconnect') return;
  render();
});

socket.on('room:update', (room) => {
  if (state.session && room.code === state.session.roomCode) {
    state.room = room;
    syncOffline(room);
    if (room.status === 'lobby') {
      // Voltou ao lobby (jogar novamente): descarta a mesa da partida anterior.
      state.game = null;
      state.pres = null;
      state.presSelection = [];
      table.reset();
      presTable.reset();
      state.selection = emptySelection();
      state.deadlines = {};
    }
    render();
  }
});

socket.on('game:state', (view) => {
  if (!state.session) return;
  state.game = view;
  state.selection = pruneSelection(state.selection, view);
  const now = Date.now();
  state.deadlines = {};
  for (const w of view.unoWindows) state.deadlines[w.playerId] = now + w.msLeft;
  render();
});

socket.on('pres:state', (view) => {
  if (!state.session) return;
  state.pres = view;
  state.presSelection = pruneIds(state.presSelection, view.hand);
  // Uma troca ou rodada nova começa do zero: sem cartas escolhidas sobrando.
  if (view.phase !== 'playing' && view.phase !== 'exchange') state.presSelection = [];
  render();
});

socket.on('media:state', (s) => bartube.onState(s));

socket.on('table:emote', (e) => {
  if (!state.session) return;
  if (state.room?.gameId === 'presidente') presTable.emote(e);
  else table.emote(e);
});

socket.on('session:replaced', () => {
  // Não apagamos o token salvo: ele agora pertence à outra aba.
  bartube.detach();
  state.session = null;
  state.room = null;
  state.game = null;
  state.pres = null;
  state.presSelection = [];
  table.reset();
  presTable.reset();
  state.selection = emptySelection();
  state.notice = 'Esta sessão foi aberta em outra aba ou dispositivo.';
  state.ready = true;
  render();
});

socket.on('connect_error', () => {
  state.connected = false;
  state.ready = true;
  render();
});

// Contagem regressiva das janelas de UNO: atualiza só o texto, sem redesenhar (não perde cliques).
setInterval(() => {
  for (const el of document.querySelectorAll<HTMLElement>('.countdown')) {
    el.textContent = secondsLeft(Number(el.dataset.deadline));
  }
  for (const el of document.querySelectorAll<HTMLButtonElement>('button[data-enable-at]')) syncRemoveButton(el);
}, 200);

render();
socket.connect();
