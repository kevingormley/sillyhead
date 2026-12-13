// The network layer: an HTTP server with a WebSocket endpoint at /ws,
// connecting each socket to the RoomManager.

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_MESSAGE_BYTES, type ServerMessage } from '../protocol/messages.ts';
import type { ServerConfig } from './config.ts';
import { clientAddress, TokenBucket } from './limits.ts';
import { RoomManager, type Connection } from './rooms.ts';
import { staticHandler } from './static.ts';

/** How often to check that each socket is still alive. */
const HEARTBEAT_MS = 30_000;

export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

export function startServer(config: ServerConfig): Promise<RunningServer> {
  const rooms = new RoomManager(config);

  const serveFile = staticHandler(config.clientDir);
  const http = createServer((req, res) => {
    serveFile(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: MAX_MESSAGE_BYTES });
  const alive = new WeakMap<WebSocket, boolean>();

  const perIp = new Map<string, number>();

  wss.on('connection', (socket, req) => {
    const ip = clientAddress(req.socket.remoteAddress, req.headers['x-forwarded-for'], config.trustProxy);
    const send = (message: ServerMessage) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
    };

    // Too many connections, in total or from one address: say why and hang
    // up. 1013 is the WebSocket code for "try again later".
    const fromIp = perIp.get(ip) ?? 0;
    if (wss.clients.size > config.maxConnections || fromIp >= config.maxConnectionsPerIp) {
      send({ type: 'error', code: 'rateLimited', message: 'The server is busy. Try again later.' });
      socket.close(1013, 'busy');
      return;
    }
    perIp.set(ip, fromIp + 1);

    const conn: Connection = { send, ip };
    const bucket = new TokenBucket(config.messagesPerSecond, config.messagesPerSecond * 3);
    alive.set(socket, true);
    socket.on('pong', () => alive.set(socket, true));
    socket.on('message', (data, isBinary) => {
      if (!bucket.take()) {
        // Flooding: hang up. 1008 means "policy violation". A real client
        // never gets near the limit; it reconnects and resumes if it does.
        send({ type: 'error', code: 'rateLimited', message: 'Too many messages. Slow down.' });
        socket.close(1008, 'rate limit');
        return;
      }
      rooms.handle(conn, isBinary ? '' : data.toString());
    });
    socket.on('close', () => {
      const n = (perIp.get(ip) ?? 1) - 1;
      if (n > 0) perIp.set(ip, n);
      else perIp.delete(ip);
      rooms.disconnect(conn);
    });
    socket.on('error', () => socket.terminate());
    rooms.connect(conn);
  });

  // Phones often vanish without closing the connection (lost signal, locked
  // screen). Ping every socket regularly and drop the ones that don't answer,
  // so their player shows as disconnected and the grace period starts.
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.get(socket)) {
        socket.terminate();
        continue;
      }
      alive.set(socket, false);
      socket.ping();
    }
  }, HEARTBEAT_MS);

  return new Promise((resolve) => {
    http.listen(config.port, config.host, () => {
      resolve({
        port: (http.address() as AddressInfo).port,
        close: () =>
          new Promise((done) => {
            clearInterval(heartbeat);
            rooms.shutdown();
            for (const socket of wss.clients) socket.terminate();
            wss.close();
            http.close(() => done());
          }),
      });
    });
  });
}
