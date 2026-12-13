# Sillyhead

A live multiplayer version of the card game Shithead ("sillyhead") for 2 to
4 players, played in the browser. One person runs a server; friends join a
room by code from any phone, tablet or computer.

The game is defined by an open protocol, so you can write your own client or
bot: see [docs/PROTOCOL.md](docs/PROTOCOL.md).

> Status: playable. Rules engine, protocol, server and a phone-first
> browser client (installable to the home screen) all work.

## Running a server

### With Docker (easiest)

```sh
git clone https://github.com/kevingormley/sillyhead.git
cd sillyhead
docker compose up -d
```

That builds the image and starts the server on port 8080. Open
`http://<this-machine>:8080`. Settings go under `environment:` in
`compose.yaml` (see the table below).

### With Node

You need [Node.js](https://nodejs.org) 24 or later.

```sh
npm install
npm run build
npm start
```

`npm run build` builds the web client into `dist/client` (do it again after
updating). Then open `http://<your-server>:8080` on any device: the server
serves the game page and the WebSocket endpoint (`/ws`) on the same port.
These environment variables change its behaviour:

| variable | default | meaning |
|---|---|---|
| `PORT` | 8080 | port to listen on |
| `HOST` | 0.0.0.0 | address to listen on |
| `DISCONNECT_GRACE_SECONDS` | 60 | how long a disconnected player's turn waits before it's played for them |
| `AUTO_PLAY_DELAY_MS` | 1000 | pause before an away or departed player's turn is played |
| `EMPTY_ROOM_MINUTES` | 10 | a room nobody is connected to closes after this long |
| `CLIENT_DIR` | `dist/client` | folder of web client files to serve |
| `TRUST_PROXY` | off | set to `1` behind a reverse proxy, so limits use the real client address (from `X-Forwarded-For`) |
| `MAX_CONNECTIONS` | 500 | open connections allowed in total |
| `MAX_CONNECTIONS_PER_IP` | 20 | open connections allowed from one address |
| `MAX_ROOMS` | 200 | rooms allowed at once |
| `MESSAGES_PER_SECOND` | 10 | steady message rate per connection (bursts of 3x allowed) |
| `MAX_FAILED_JOINS` | 10 | wrong room codes or tokens allowed per address per 10 minutes |

For example: `PORT=3000 npm start`.

Turn length and house rules are chosen per room by its host.

### Putting it on the internet

To play with friends elsewhere, the server needs a public address, and to
install the game on a phone's home screen it needs HTTPS. Tailscale Funnel,
Cloudflare Tunnel, Caddy on a VPS and container platforms all work:
[docs/DEPLOY.md](docs/DEPLOY.md) walks through each one, plus the few things
any setup must get right (one instance only, WebSockets, `TRUST_PROXY`).
Over plain HTTP on your own network it plays fine in the browser.

Games live in memory, so restarting or updating the server ends any game in
progress.

## Development

Using an AI coding assistant? Point it at [AGENTS.md](AGENTS.md).

```sh
npm test            # run the tests once
npm run test:watch  # rerun tests on every change
npm run typecheck   # check types
npm run dev         # run the server, restarting on changes
npm run dev:client  # serve the client with instant reloads (port 5173),
                    # passing /ws to the server on 8080: run both
npm run build       # build the client into dist/client
```

- `src/engine/`: the rules, as pure functions: `(state, move) -> new state`.
- `src/protocol/`: message definitions and what each player may see.
- `src/server/`: rooms, timers, WebSockets, and serving the client files.
- `client/`: the browser client (Svelte + Vite). `client/src/*.ts` holds the
  logic (connection, tap-to-select, log), `client/src/components/` the
  screens, `client/public/` the PWA manifest, icons and service worker.

Node runs the server's TypeScript directly, so only the client needs a build.

## Licence

MIT: see [LICENSE](LICENSE).
