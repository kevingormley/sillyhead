// Server settings, read from environment variables so that whoever runs a
// server can change them without touching the code. Per-room settings (turn
// length, house rules) are chosen by the room's host instead.

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface ServerConfig {
  /** PORT: the port to listen on. */
  port: number;
  /** HOST: the address to listen on. 0.0.0.0 means every network interface. */
  host: string;
  /** DISCONNECT_GRACE_SECONDS: how long a disconnected player's turn waits before it's auto-played. */
  disconnectGraceSeconds: number;
  /** AUTO_PLAY_DELAY_MS: pause before an away or departed player's turn is played, so others can follow. */
  autoPlayDelayMs: number;
  /** EMPTY_ROOM_MINUTES: a room with nobody connected is closed after this long. */
  emptyRoomMinutes: number;
  /** CLIENT_DIR: folder holding the built web client (from `npm run build`). */
  clientDir: string;
  /** TRUST_PROXY: 1 when behind a reverse proxy, so the client's address comes from X-Forwarded-For. */
  trustProxy: boolean;
  /** MAX_CONNECTIONS: open WebSockets allowed in total. */
  maxConnections: number;
  /** MAX_CONNECTIONS_PER_IP: open WebSockets allowed from one address (a household shares one). */
  maxConnectionsPerIp: number;
  /** MAX_ROOMS: rooms allowed at once. */
  maxRooms: number;
  /** MESSAGES_PER_SECOND: steady message rate allowed per connection (bursts of 3x are fine). Faster closes it. */
  messagesPerSecond: number;
  /** MAX_FAILED_JOINS: wrong room codes or tokens allowed from one address per 10 minutes. */
  maxFailedJoins: number;
}

export const DEFAULT_CONFIG: ServerConfig = {
  port: 8080,
  host: '0.0.0.0',
  disconnectGraceSeconds: 60,
  autoPlayDelayMs: 1000,
  emptyRoomMinutes: 10,
  clientDir: fileURLToPath(new URL('../../dist/client', import.meta.url)),
  trustProxy: false,
  maxConnections: 500,
  maxConnectionsPerIp: 20,
  maxRooms: 200,
  messagesPerSecond: 10,
  maxFailedJoins: 10,
};

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const num = (name: string, fallback: number, min: number, max: number): number => {
    const raw = env[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`${name} must be a whole number from ${min} to ${max}, got "${raw}"`);
    }
    return value;
  };
  return {
    port: num('PORT', DEFAULT_CONFIG.port, 0, 65535),
    host: env.HOST || DEFAULT_CONFIG.host,
    disconnectGraceSeconds: num('DISCONNECT_GRACE_SECONDS', DEFAULT_CONFIG.disconnectGraceSeconds, 0, 3600),
    autoPlayDelayMs: num('AUTO_PLAY_DELAY_MS', DEFAULT_CONFIG.autoPlayDelayMs, 0, 60000),
    emptyRoomMinutes: num('EMPTY_ROOM_MINUTES', DEFAULT_CONFIG.emptyRoomMinutes, 1, 1440),
    clientDir: env.CLIENT_DIR ? resolve(env.CLIENT_DIR) : DEFAULT_CONFIG.clientDir,
    trustProxy: ['1', 'true', 'yes'].includes((env.TRUST_PROXY ?? '').toLowerCase()),
    maxConnections: num('MAX_CONNECTIONS', DEFAULT_CONFIG.maxConnections, 1, 100000),
    maxConnectionsPerIp: num('MAX_CONNECTIONS_PER_IP', DEFAULT_CONFIG.maxConnectionsPerIp, 1, 100000),
    maxRooms: num('MAX_ROOMS', DEFAULT_CONFIG.maxRooms, 1, 100000),
    messagesPerSecond: num('MESSAGES_PER_SECOND', DEFAULT_CONFIG.messagesPerSecond, 1, 1000),
    maxFailedJoins: num('MAX_FAILED_JOINS', DEFAULT_CONFIG.maxFailedJoins, 1, 100000),
  };
}
