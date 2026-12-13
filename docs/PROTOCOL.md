# Sillyhead protocol, version 1

This describes everything a client needs to play on a Sillyhead server:
how to connect, every message, what each player is allowed to see, and how
reconnecting works. You should be able to write a client or a bot in any
language from this page alone. A summary of the game rules is at the end,
under [Rules](#rules).

The TypeScript definitions in `src/protocol/messages.ts` and
`src/protocol/view.ts` are the source of truth. If this page and the code
disagree, the code wins and this page has a bug.

## Connecting

Open a WebSocket to `/ws` on the server, e.g. `wss://cards.example.com/ws`.
Every message in both directions is one JSON object in one text frame, with
a `type` field. Messages over 4 KB are refused.

The server speaks first:

```json
{ "type": "hello", "protocol": 1 }
```

If `protocol` isn't a version your client understands, tell the user and
disconnect.

## Cards and players

- A card is a string: rank then suit. Ranks are `2`–`10`, `J`, `Q`, `K`, `A`;
  suits are `C`, `D`, `H`, `S`. So `"10H"`, `"QS"`, `"AD"`.
- Ace is high. 2 and 10 are special (see [Rules](#rules)).
- Each player in a room has a short `id` chosen by the server. Messages refer
  to players by id; the room info maps ids to nicknames.

## Requests and errors

Any client message may include an `id` string (up to 64 characters). If the
message causes an error, the error carries the same value in `replyTo`, so
you can match them up. Successful messages don't get a direct reply; you see
the effect in the next `room` or `state` message.

```json
{ "type": "error", "code": "illegalMove", "message": "That doesn't beat the top card", "replyTo": "r12" }
```

`message` is written for people and can be shown as-is. `code` is one of:

| code | meaning |
|---|---|
| `badMessage` | not JSON, unknown type, or a field is invalid |
| `notInRoom` | a room or game message before joining a room |
| `alreadyInRoom` | `createRoom` or `joinRoom` while already in one |
| `roomNotFound` | no room with that code |
| `roomFull` | the room has 4 players |
| `gameInProgress` | the room's game has started; wait for the rematch |
| `nicknameTaken` | someone in the room already has that nickname |
| `badToken` | `resume` with an unknown or expired token |
| `notHost` | only the host can do that |
| `notEnoughPlayers` | `startGame` with fewer than 2 players |
| `illegalMove` | the rules don't allow that move right now |
| `rateLimited` | too many messages, connections, rooms or wrong room codes; see [Limits](#limits) |

Unknown fields in client messages are ignored, so a newer client can talk to
an older server.

## Rooms

### Creating and joining

```json
{ "type": "createRoom", "nickname": "Kev", "public": false,
  "settings": { "turnSeconds": 45, "rules": { "timeoutPenalty": "autoPlay" } } }
```

```json
{ "type": "joinRoom", "code": "QXBT", "nickname": "Sam" }
```

- `nickname`: 1–20 characters after trimming spaces; unique within the room.
- `public`: public rooms appear in `listRooms` until they're full or start.
- `settings` is optional, and so is every field in it. See
  [Settings](#settings) for the defaults.
- Room codes are 4 letters from `ABCDEFGHJKMNPQRSTUVWXYZ` (no I, L or O).
  Codes are case-insensitive.

Both are answered with:

```json
{ "type": "joined", "token": "6f1c…", "you": "u3k9", "room": { …RoomInfo… } }
```

**Keep the `token`.** It is the only proof of who you are. Store it (for
example in `localStorage`) and use it to [resume](#reconnecting) after a
dropped connection. Don't show it to other players.

### Room info

Sent as `{ "type": "room", "room": RoomInfo }` whenever anything about the
room changes (players join, leave, disconnect or go away, settings change,
a game starts or ends).

```json
{
  "code": "QXBT",
  "public": false,
  "host": "u3k9",
  "status": "lobby",
  "settings": { "turnSeconds": 45, "rules": { "timeoutPenalty": "autoPlay" } },
  "players": [
    { "id": "u3k9", "nickname": "Kev", "connected": true, "away": false, "left": false },
    { "id": "p8d2", "nickname": "Sam", "connected": true, "away": false, "left": false }
  ]
}
```

- `status`: `lobby` (waiting to start), `playing`, or `finished` (waiting for
  a rematch).
- `players` is in seat order. Play passes down the list and wraps around.
- `away`: see [Timers](#timers-strikes-and-away).
- `left`: the player left during the game. Their seat is played
  automatically until the game ends, then removed.

### Public rooms

```json
{ "type": "listRooms" }
```
```json
{ "type": "rooms", "rooms": [ { "code": "MZRT", "hostNickname": "Jo", "playerCount": 2 } ] }
```

Only public rooms in the lobby with space are listed.

### Settings

The host can change settings while the room is in the lobby or finished:

```json
{ "type": "updateSettings", "settings": { "turnSeconds": 30 } }
```

| setting | default | allowed |
|---|---|---|
| `turnSeconds` | 60 | 10–300 |
| `rules.timeoutPenalty` | `"autoPlay"` | `"autoPlay"`, `"strikes"` |

More house rules will appear under `rules` over time. Clients should show
the ones they know and leave the rest alone.

### Starting, rematches and leaving

```json
{ "type": "startGame" }
```

Host only, with 2–4 players. It deals a new game, also when the status is
`finished` (a rematch, with everyone now in the room, in seat order). Nobody
can join a room while its game is being played, but anyone can join one
that is `finished`, and is dealt in at the next deal. You only receive
`state` messages for games you're playing in, so someone who joined after
the last game sees the room but no game until the next deal.

```json
{ "type": "leave" }
```

Answered with `{ "type": "left" }`. In the lobby you are simply removed. In a
game your seat stays: the server plays your turns automatically until your
cards are gone, so the finishing order still means something for everyone
else. If the host leaves, the next player in seat order becomes host. An
empty room is closed.

## Playing

### Game state

Whenever the game changes, each player gets their own view of it:

```json
{ "type": "state", "game": { …PlayerView… }, "events": [ … ], "turnMsLeft": 41250 }
```

- `game` is a complete snapshot of what you can see. You never need to
  combine it with earlier messages: just draw the latest one.
- `events` describes what just happened, in order, so you can animate it or
  write a game log. It's empty when the snapshot is sent for another reason
  (game start, resume).
- `turnMsLeft` is how long the current player has left, in milliseconds,
  measured when the message was sent. It's relative, so it doesn't matter
  whether the device clocks agree. `null` when no timer is running.

### PlayerView

```json
{
  "you": "u3k9",
  "phase": "playing",
  "rules": { "timeoutPenalty": "autoPlay" },
  "startRank": "3",
  "turn": "u3k9",
  "sevenActive": false,
  "pile": ["4D", "7S", "8S"],
  "deckCount": 14,
  "burnedCount": 9,
  "hand": ["4C", "9C", "QH"],
  "seats": [
    { "id": "u3k9", "handCount": 3, "faceUp": ["KD"], "faceDownCount": 3,
      "strikes": 0, "canSwap": false, "out": false },
    { "id": "p8d2", "handCount": 5, "faceUp": ["8D", "8H"], "faceDownCount": 3,
      "strikes": 1, "canSwap": false, "out": false }
  ],
  "finishOrder": [],
  "hints": { "canSwap": false, "playable": ["9C", "QH"], "canPickUp": false, "canFlip": false }
}
```

| field | meaning |
|---|---|
| `phase` | `quickdraw`, `playing` or `finished` |
| `startRank` | the rank that wins the quickdraw, usually `"3"` |
| `turn` | whose turn it is; `null` in the quickdraw and when finished |
| `sevenActive` | the current player must play 7 or lower (or a 2 or 10) |
| `pile` | the discard pile, bottom to top. All of it is public |
| `hand` | your hand. Nobody else's hand is ever sent, only counts |
| `seats` | everyone including you, in seat order |
| `seats[].faceUp` | face-up table cards are public |
| `seats[].canSwap` | that player can still swap hand and face-up cards |
| `seats[].out` | that player has no cards left. The sillyhead is never out: they're last in `finishOrder` but still hold cards |
| `finishOrder` | player ids in the order they went out; once the game is finished, the last one is the sillyhead |

**Hints** say what you can do right now, so a client doesn't have to know
the rules to offer the right buttons:

- `canSwap`: you may send `swap`.
- `playable`: card ids you could send in `play` (your hand cards, or your
  face-up cards once your hand is empty). You may send several together if
  they share a rank. In the quickdraw, these are your start-rank cards.
- `canPickUp`: you have no legal play and must send `pickup`.
- `canFlip`: you're on your face-down cards and must send `flip`.

### Moves

You don't say who you are in a move; the server knows from the connection.

**Swap** a hand card with one of your face-up cards. Allowed from the deal
until your own first turn (even after the quickdraw is won):

```json
{ "type": "swap", "handCard": "9C", "faceUpCard": "KD" }
```

**Play** one or more cards of the same rank:

```json
{ "type": "play", "cards": ["9C", "9D"] }
```

In the quickdraw, start-rank cards may come from hand and face-up together.
If any came from face-up, you must also say which hand cards move up to
fill your face-up row back to 3 (as many as your remaining hand allows):

```json
{ "type": "play", "cards": ["3H", "3S"], "refill": ["9C"] }
```

**Flip** one of your face-down cards, by position (0, 1 or 2 from the left
of the face-down cards you have left):

```json
{ "type": "flip", "index": 0 }
```

**Pick up** the pile, when you can't play:

```json
{ "type": "pickup" }
```

A refused move gets an `illegalMove` error saying why, and nothing changes.

### Events

Events only mention cards that every player can now see, so everyone gets
the same list. `player` is a player id.

| event | meaning |
|---|---|
| `{ "type": "swapped", "player", "handCard", "faceUpCard" }` | `handCard` is now face up, `faceUpCard` went into the hand |
| `{ "type": "played", "player", "cards", "from" }` | `from`: `hand`, `faceUp`, `faceDown` or `handAndFaceUp` (quickdraw only) |
| `{ "type": "refilled", "player", "cards" }` | quickdraw: these hand cards moved to face-up |
| `{ "type": "burned", "player", "reason" }` | the pile was burned: `ten` or `fourOfAKind`. The same player goes again unless they just went out |
| `{ "type": "flipFailed", "player", "card" }` | a flipped face-down card couldn't be played; it joins their hand, with the pile |
| `{ "type": "pickedUp", "player", "count" }` | took the pile (`count` cards) into their hand |
| `{ "type": "drew", "player", "count" }` | drew cards from the deck |
| `{ "type": "skipped", "player" }` | a pickup was due but the pile was empty |
| `{ "type": "timedOut", "player", "strikes" }` | their turn timer ran out; what follows is the penalty |
| `{ "type": "autoPlayed", "player" }` | the server played for them (disconnected, away or left); what follows is the move |
| `{ "type": "wentOut", "player", "place" }` | no cards left; `place` starts at 1 |
| `{ "type": "gameOver", "finishOrder" }` | one player is left holding cards: the last id is the sillyhead |

Example: Sam flips a 4 onto a Jack.

```json
[ { "type": "flipFailed", "player": "p8d2", "card": "4C" },
  { "type": "pickedUp", "player": "p8d2", "count": 6 } ]
```

## Timers, strikes and away

- Each turn has a timer of `turnSeconds`. The quickdraw has one too: if
  nobody has played the start rank in that time, the server plays it for the
  first player in seat order who holds it (no strike).
- When it runs out, the player gets a strike and the timeout penalty applies.
  With the default `autoPlay` rule, the server plays for them: all copies of
  their lowest legal rank (2s and 10s count as highest), or a pickup, or a
  flip of their first face-down card. With the `strikes` rule: strike 1
  draws one card, strike 2 or later picks up the pile, and a player with no
  legal play always picks up the pile.
- Strikes reset when the player plays, flips or picks up themselves.
- After 3 timeouts in a row a player is marked `away`. Their turns are then
  played straight away, without waiting for the timer, until they send a
  move themselves.

## Limits

A server open to the internet protects itself. The server operator sets
the numbers; these are the defaults.

- **Messages:** about 10 a second per connection, with bursts of up to 30.
  Going faster gets a `rateLimited` error and the connection is closed
  (WebSocket close code 1008). Reconnect and resume as usual.
- **Connections:** if the server or your address has too many open
  (default 500 in total, 20 per address), you get a `rateLimited` error and
  the connection is closed with code 1013 ("try again later").
- **Rooms:** `createRoom` fails with `rateLimited` when the server has too
  many rooms (default 200).
- **Wrong codes:** after 10 failed `joinRoom` (no such room) or `resume`
  (bad token) requests from one address in 10 minutes, further `joinRoom`
  and `resume` requests from it get `rateLimited` until the oldest failures
  are more than 10 minutes old.

A normal client never gets near these.

## Reconnecting

If the connection drops, open a new one and send your token:

```json
{ "type": "resume", "token": "6f1c…" }
```

You get `joined` with your room, then a fresh `state` if a game is on.
While you're disconnected your seat is kept and shown as
`"connected": false`. Your turns aren't timed out while you're gone: once
you've been away for the grace period (60 seconds by default, set by the
server operator), the server plays them for you, without strikes, until
you're back. If you come back during your own turn you get at least 10
seconds to move.

A token stops working once you leave the room or the room closes. A room
closes when nobody has been connected to it for 10 minutes (also set by the
operator).

## Rules

The house rules the server enforces, briefly. With the hints above, a client
doesn't need to implement any of this, but players will want to know it.

- One 52-card deck, 2–4 players. Each gets 3 face-down, 3 face-up and 3 hand
  cards.
- **Quickdraw:** as soon as cards are dealt, the first player to play a 3
  (from hand or face-up) takes the first turn. If nobody has a 3, it's 4s,
  then 5s, and so on. Players may swap hand and face-up cards until their
  own first turn.
- **Turns:** play one or more cards of the same rank that match or beat the
  top of the pile, then draw back up to 3 while the deck lasts. If you can
  play, you must; if you can't, pick up the pile, which ends your turn.
- Play from your hand first, then your face-up cards once the hand and deck
  are empty, then your face-down cards one at a time, blind. A face-down card
  that can't be played goes into your hand along with the pile.
- **2** can go on anything, and anything can go on it.
- **10** can go on anything and burns the pile.
- **7**: the next player must play 7 or lower (2s and 10s still work). A 7 on
  a 7 passes it on.
- **Four of a kind** on top of the pile burns it, whoever played them.
- Burning the pile gives you another turn.
- Run out of cards and you're out. The last player holding cards is the
  sillyhead.
