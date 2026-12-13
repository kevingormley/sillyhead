// The WebSocket connection to the game server, kept alive across drops.
//
// Phones lose connections all the time: a locked screen, a tunnel, switching
// from Wi-Fi to mobile data. So when the socket closes we open a new one,
// waiting a little longer after each failure (0.5s, 1s, 2s ... up to 10s) so
// a server that's down isn't hammered. When the page comes back into view we
// try again straight away. The app resumes its seat with the saved token
// each time the connection becomes ready.

import { PROTOCOL, type ClientMessage, type ServerMessage } from './protocol.ts';

export type Status =
  /** Opening a socket, or waiting to try again. */
  | 'connecting'
  /** Connected, and the server speaks our protocol version. */
  | 'ready'
  /** The server speaks a different protocol version. We stop trying. */
  | 'incompatible';

/** The parts of a browser WebSocket we use, so tests can pass a fake. */
export interface SocketLike {
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface ConnectionOptions {
  url: string;
  onStatus(status: Status): void;
  /** Every server message except hello. */
  onMessage(message: ServerMessage): void;
  createSocket?: (url: string) => SocketLike;
  /** Swappable for tests. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const DELAYS_MS = [500, 1000, 2000, 4000, 8000, 10000];

export class Connection {
  private socket: SocketLike | null = null;
  private status: Status = 'connecting';
  private failures = 0;
  private retry: unknown = null;
  private stopped = false;
  private nextId = 1;
  private readonly opts: Required<ConnectionOptions>;

  constructor(options: ConnectionOptions) {
    this.opts = {
      createSocket: (url) => new WebSocket(url) as unknown as SocketLike,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      ...options,
    };
  }

  get ready(): boolean {
    return this.status === 'ready';
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.cancelRetry();
    this.socket?.close();
    this.socket = null;
  }

  /** Reconnect now if we're waiting to retry (e.g. the page came back into view). */
  wake(): void {
    if (this.stopped || this.status === 'incompatible' || this.socket) return;
    this.cancelRetry();
    this.open();
  }

  /**
   * Send a message. Returns its request id, which comes back as `replyTo`
   * if the server refuses it, or null if we're not connected.
   */
  send(message: ClientMessage): string | null {
    if (!this.socket || this.status !== 'ready') return null;
    const id = `r${this.nextId++}`;
    this.socket.send(JSON.stringify({ ...message, id }));
    return id;
  }

  private open(): void {
    this.setStatus('connecting');
    const socket = this.opts.createSocket(this.opts.url);
    this.socket = socket;

    socket.onmessage = (ev) => {
      if (this.socket !== socket || typeof ev.data !== 'string') return;
      let message: ServerMessage;
      try {
        message = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (message.type === 'hello') {
        if (message.protocol !== PROTOCOL) {
          this.stopped = true;
          this.setStatus('incompatible');
          socket.close();
          return;
        }
        this.failures = 0;
        this.setStatus('ready');
        return;
      }
      this.opts.onMessage(message);
    };

    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.stopped) return;
      this.setStatus('connecting');
      const delay = DELAYS_MS[Math.min(this.failures, DELAYS_MS.length - 1)]!;
      this.failures++;
      this.retry = this.opts.setTimer(() => {
        this.retry = null;
        this.open();
      }, delay);
    };

    // An error is always followed by a close, which does the retrying.
    socket.onerror = () => {};
  }

  private cancelRetry(): void {
    if (this.retry !== null) this.opts.clearTimer(this.retry);
    this.retry = null;
  }

  private setStatus(status: Status): void {
    if (status === this.status) return;
    this.status = status;
    this.opts.onStatus(status);
  }
}

/** The /ws address on the server this page came from (wss: on https:). */
export function socketUrl(location: { protocol: string; host: string }): string {
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`;
}
