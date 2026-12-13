// The app's state, in one place. Svelte's $state makes these fields
// "reactive": any component that reads one redraws when it changes. The
// server sends complete snapshots, so most handlers just replace a field.
//
// The file name ends in .svelte.ts so Svelte compiles the $state runes.

import { Connection, socketUrl, type Status } from './connection.ts';
import { describe } from './log.ts';
import type { ClientMessage, PlayerView, PublicRoomSummary, RoomInfo, RoomSettings, ServerMessage } from './protocol.ts';
import { cleanCode, codeFromPath, load, save } from './session.ts';

const LOG_LINES = 50;

class App {
  status = $state<Status>('connecting');
  /** Your player id in the current room. */
  you = $state<string | null>(null);
  room = $state.raw<RoomInfo | null>(null);
  game = $state.raw<PlayerView | null>(null);
  /** performance.now() time when the current turn timer runs out. */
  deadline = $state<number | null>(null);
  log = $state<string[]>([]);
  publicRooms = $state.raw<PublicRoomSummary[]>([]);
  /** A message for the user, shown briefly. */
  notice = $state<string | null>(null);
  nickname = $state('');
  /** Room code from a shared link, offered on the home screen. */
  linkCode = $state<string | null>(null);
  /** True while waiting for a resume answer, so the home screen doesn't flash. */
  resuming = $state(false);
  /** True while a create or join request is on its way. */
  busy = $state(false);
  /** After a game: show the lobby (players, settings) instead of the results. */
  showLobby = $state(false);

  private token: string | null = null;
  private conn: Connection;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    const saved = load(localStorage);
    this.nickname = saved.nickname;
    this.token = saved.token;
    this.resuming = saved.token !== null;
    this.linkCode = codeFromPath(location.pathname);
    // A link to a different room than the saved one: join that one instead.
    if (this.linkCode && saved.code && this.linkCode !== saved.code) {
      this.token = null;
      this.resuming = false;
    }

    this.conn = new Connection({
      url: socketUrl(location),
      onStatus: (status) => this.onStatus(status),
      onMessage: (message) => this.onMessage(message),
    });
    this.conn.start();

    // Coming back to the tab (or the network coming back) is the most common
    // moment for a phone's connection to have died. Retry at once.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.conn.wake();
    });
    addEventListener('online', () => this.conn.wake());
  }

  nameOf = (id: string): string => {
    if (id === this.you) return 'You';
    return this.room?.players.find((p) => p.id === id)?.nickname ?? '?';
  };

  isHost(): boolean {
    return this.room !== null && this.room.host === this.you;
  }

  // ---- actions --------------------------------------------------------------

  send(message: ClientMessage): boolean {
    const id = this.conn.send(message);
    if (id === null) this.say('Not connected. Trying again…');
    return id !== null;
  }

  createRoom(isPublic: boolean): void {
    if (!this.rememberNickname()) return;
    this.busy = this.send({ type: 'createRoom', nickname: this.nickname.trim(), public: isPublic });
  }

  joinRoom(input: string): void {
    const code = cleanCode(input);
    if (!code) return this.say('Room codes are 4 letters');
    if (!this.rememberNickname()) return;
    this.busy = this.send({ type: 'joinRoom', code, nickname: this.nickname.trim() });
  }

  listRooms(): void {
    this.send({ type: 'listRooms' });
  }

  updateSettings(settings: Partial<RoomSettings>): void {
    this.send({ type: 'updateSettings', settings });
  }

  startGame(): void {
    this.send({ type: 'startGame' });
  }

  leave(): void {
    // If we're offline the server will still drop us once the room empties;
    // locally, forget the room either way.
    if (!this.send({ type: 'leave' })) this.forgetRoom();
  }

  say(text: string): void {
    this.notice = text;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (this.notice = null), 4000);
  }

  // ---- incoming -------------------------------------------------------------

  private onStatus(status: Status): void {
    this.status = status;
    this.busy = false;
    if (status !== 'ready') return;
    if (this.token) {
      this.resuming = true;
      this.conn.send({ type: 'resume', token: this.token });
    } else if (!this.room) {
      this.listRooms();
    }
  }

  private onMessage(message: ServerMessage): void {
    switch (message.type) {
      case 'joined':
        this.busy = false;
        this.resuming = false;
        this.token = message.token;
        this.you = message.you;
        this.setRoom(message.room);
        this.linkCode = null;
        this.persist();
        history.replaceState(null, '', `/room/${message.room.code}`);
        break;

      case 'room':
        this.setRoom(message.room);
        break;

      case 'state': {
        const before = this.game;
        this.game = message.game;
        this.deadline = message.turnMsLeft === null ? null : performance.now() + message.turnMsLeft;
        const lines = message.events.map((e) => describe(e, this.nameOf)).filter((l): l is string => l !== null);
        if (lines.length) this.log = [...this.log, ...lines].slice(-LOG_LINES);
        if (message.game.turn === this.you && before?.turn !== this.you) yourTurn();
        break;
      }

      case 'rooms':
        this.publicRooms = message.rooms;
        break;

      case 'left':
        this.forgetRoom();
        break;

      case 'error':
        this.busy = false;
        if (message.code === 'badToken') {
          // The room closed or we'd left it. Back to the home screen.
          this.forgetRoom();
          this.say('That game has ended');
          this.listRooms();
        } else {
          this.say(message.message);
        }
        break;
    }
  }

  private setRoom(room: RoomInfo): void {
    if (this.room?.status !== 'playing' && room.status === 'playing') {
      this.log = [];
      this.showLobby = false;
    }
    this.room = room;
    if (room.status === 'lobby') {
      this.game = null;
      this.deadline = null;
    }
  }

  private forgetRoom(): void {
    this.token = null;
    this.you = null;
    this.room = null;
    this.game = null;
    this.deadline = null;
    this.log = [];
    this.resuming = false;
    this.persist();
    history.replaceState(null, '', '/');
  }

  private rememberNickname(): boolean {
    const nickname = this.nickname.trim();
    if (nickname.length < 1 || nickname.length > 20) {
      this.say('Pick a nickname (up to 20 characters)');
      return false;
    }
    this.persist();
    return true;
  }

  private persist(): void {
    save(localStorage, { nickname: this.nickname.trim(), token: this.token, code: this.room?.code ?? null });
  }
}

/** A nudge when your turn starts: a buzz on phones that support it. */
function yourTurn(): void {
  navigator.vibrate?.(150);
}

export const app = new App();
