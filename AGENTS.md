# Notes for AI coding assistants

Read this before changing or deploying this project. Humans are welcome too.

## What this is

A live multiplayer card game (Shithead, called Sillyhead here) for 2 to 4
players. One Node.js process serves a Svelte web client and a WebSocket
endpoint at `/ws`. No database, no accounts: games live in memory.

- Deploying: read [docs/DEPLOY.md](docs/DEPLOY.md) first. Its checklist
  (one instance only, WebSockets, root path, `TRUST_PROXY`) rules out most
  setups that look like they should work but don't.
- Protocol: [docs/PROTOCOL.md](docs/PROTOCOL.md) describes every message.
  `src/protocol/messages.ts` and `src/protocol/view.ts` are the source of
  truth; keep the doc in step when you change them.

## Commands

Node 24 or later. The server's TypeScript runs directly in Node (type
stripping), so there's no server build step.

```sh
npm ci
npm test            # Vitest, all tests
npm run typecheck   # tsc for server and client, plus svelte-check
npm run build       # builds the client into dist/client
npm start           # server on :8080, serving dist/client
npm run dev         # server, restarting on changes
npm run dev:client  # Vite dev server on :5173, proxying /ws to :8080
```

Run `npm run typecheck && npm test` before calling a change done.

## Layout

- `src/engine/`: the game rules as pure functions,
  `applyMove(state, move)` returns the new state and events, or an error.
  No timers, no I/O, and no randomness except the `rng` passed to
  `createGame` (tests pass a seeded one). House rules that groups might change
  live in `GameRules` (`rules.ts`) and are read from the state, never
  hard-coded.
- `src/protocol/`: Zod schemas for client messages, and `view.ts`, which
  builds what one player is allowed to see.
- `src/server/`: `rooms.ts` (`RoomManager`: rooms, turn timers, reconnects,
  with no socket code), `server.ts` (HTTP + WebSocket), `static.ts` (serves
  the client), `limits.ts` (rate and connection limits), `config.ts`
  (environment variables).
- `client/`: Svelte 5 + Vite. Logic lives in plain `.ts` files under
  `client/src/` so Vitest can test it; components are in
  `client/src/components/`. The client imports protocol types from `src/`
  (type-only).
- `test/`: server and engine tests. `RoomManager` tests use fake
  connections and fake timers.

## Rules to keep

- **The server never sends hidden cards.** Each player gets only their own
  view from `view.ts`: other players' hands and everyone's face-down cards
  stay on the server. Any new field in a view must respect this.
- **The engine stays pure.** Timers, networking and randomness belong in the
  server. That's what makes the engine easy to test.
- **Clients don't need to know the rules.** Each view includes hints
  (playable cards, whether a pickup, flip or swap is allowed). If you add a
  move, add its hint too.
- **Validate every client message** with its Zod schema before it reaches
  the room logic. Treat everything from a client as untrusted.
- **New server settings** go in `config.ts` as environment variables with a
  default, and in the README's table.
- **Protocol changes** that break existing clients need the `protocol`
  number in the server's `hello` message bumped.
- Imports use `.ts` extensions (Node requires them when running TypeScript
  directly).

## Things that surprise people

- Restarting the server ends every game in progress.
- Running two copies behind a load balancer splits players into two separate
  worlds. Keep it to one instance.
- One player per browser: the session token is in `localStorage`, so two
  tabs of the same browser share one seat. Use a private window or a second
  browser to test with several players on one machine.
- A page that's already open keeps running the old client after a deploy,
  until it's reloaded. The service worker fetches the page network-first,
  so one reload is enough.
