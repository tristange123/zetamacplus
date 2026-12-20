# Socket.IO Architecture (Versus Mode)

Versus mode is a live 1v1 race: two players get the same problem set and the higher score after the timer wins. It is the only part of Zetamac+ that uses websockets. Everything else is ordinary Next.js pages and API routes.

This doc covers how the pieces fit together, the lifecycle of a match, every socket event, and the limits of the current design.

> **Deployment note:** Versus only runs when `NEXT_PUBLIC_ENABLE_VERSUS=true`, which is set by the AWS/Docker build. On Vercel the custom server never runs, so there is no Socket.IO and the versus pages return 404. See "Deploying" in the README.

---

## 1. The big picture

```mermaid
flowchart LR
    subgraph Browser
        Menu["/versusMenu<br/>(create / join)"]
        Game["/game/versus?code=XXXXXX<br/>(match page)"]
        Results["/results/XXXXXX<br/>(results + rematch)"]
    end

    subgraph Node["One Node process: server.ts"]
        HTTP["node:http server"]
        VH["versusHttp.ts<br/>/api/versus/*"]
        NX["Next.js handler<br/>(pages + /api/*)"]
        IO["Socket.IO server<br/>path /socket.io"]
        VS["versusSockets.ts<br/>event handlers"]
        GS[("gameStore.ts<br/>in-memory Map")]
    end

    DB[("Postgres<br/>(sessions + profiles)")]

    Menu -- "POST /api/versus/create" --> HTTP
    Results -- "GET /api/versus/results/:id (polling)" --> HTTP
    Game <-- "websocket" --> IO
    Results <-- "websocket" --> IO

    HTTP --> VH
    HTTP --> NX
    HTTP -. upgrade .-> IO
    IO --> VS
    VH --> GS
    VS --> GS
    VS -- "auth on connect" --> DB
    VH -- "auth per request" --> DB
```

The key design choices:

- **A single process serves everything.** `server.ts` creates one `node:http` server and attaches Next.js and Socket.IO to it, so the app, the API and the websockets all share port 3000.
- **Match state lives in memory.** Live games are stored in a `Map` inside `gameStore.ts`. Postgres is used only to check who you are (Better Auth session + `Profile.username`). Versus results are **not** saved to the database.
- **Socket.IO rooms.** Each match is a Socket.IO room named after its 6-character game code, so `io.to(gameId).emit(...)` reaches both players.

## 2. Files

| File | Role |
| --- | --- |
| `server.ts` | Custom HTTP server. Routes each request to `/health`, Socket.IO, `versusHttp`, or Next.js, and starts the Socket.IO server. |
| `src/lib/versus/versusSockets.ts` | All socket event handlers, the auth middleware, and the disconnect grace timers. |
| `src/lib/versus/gameStore.ts` | The in-memory game store and the rules for state changes (join, finish, forfeit, rematch, cleanup). |
| `src/lib/versus/versusHttp.ts` | Plain-HTTP versus endpoints: `POST /api/versus/create` and `GET /api/versus/results/:id`. |
| `src/lib/versus/nodeSession.ts` | Turns a raw `Cookie` header into `{ userId, username }` using Better Auth. |
| `src/lib/game/generateVersusGame.ts` | Generates game codes and the shared 1,000-problem set. |
| `src/types/versusTypes.ts` | `VersusGame`, `VersusPlayerState` and the results payload types. |
| `src/app/versusMenu/clientSide.tsx` | Menu where you create a game (HTTP) or type in a join code. |
| `src/app/game/versus/clientSide.tsx` | Match page. Opens a socket, plays the timed game, reports the final score. |
| `src/app/results/[gameId]/clientSide.tsx` | Results page. Polls for results over HTTP and opens a socket for rematch votes. |
| `src/lib/features.ts` | The `versusEnabled` flag. |

## 3. Request routing in `server.ts`

Every request goes through one handler, in this order:

1. **`/health`**: returns `OK` right away, for the load balancer health check.
2. **`/socket.io/*`**: the handler returns without responding, because Socket.IO has its own listener on the same server and answers these itself (polling plus the websocket upgrade).
3. **`/api/versus/*`**: handled by `handleVersusHttp`. These are plain Node handlers, *not* Next.js route handlers, so they can use the same in-memory store as the sockets.
4. **Everything else**: goes to Next.js.

Steps 2 and 3 only apply when `versusEnabled` is true. When it's false, the Socket.IO server isn't created at all.

**Why not Next.js API routes for `/api/versus`?** Next.js route handlers can be bundled and run separately from `server.ts`, so a module-level `Map` there wouldn't be guaranteed to be the same object the socket handlers use. Handling these routes in `server.ts` keeps one copy of the game state.

## 4. Authentication

Sockets reuse the normal Better Auth login cookie; there's no separate token.

```ts
// versusSockets.ts
io.use(async (socket, next) => {
    const user = await getVersusUserFromCookie(socket.handshake.headers.cookie);
    if (!user) return next(new Error("Unauthorized"));
    socket.data.userId = user.userId;
    socket.data.username = user.username;
    next();
});
```

- The client connects with `io({ path: "/socket.io", withCredentials: true })`, so the browser sends the session cookie with the handshake.
- `getVersusUserFromCookie` calls `auth.api.getSession` and rejects users whose email isn't verified. It then looks up the player's `Profile.username`.
- After the handshake, every handler trusts `socket.data` for the user's identity. Clients never send their own user ID.
- The HTTP endpoints run the same check on every request.

## 5. Data model (in memory)

```ts
type VersusGame = {
    gameId: string,                 // 6 chars from A–Z/2–9, no 0/O/1/I to avoid typos
    gameMode: "standard" | "rapid" | "sprint" | "hard",
    timeFormat: number,             // seconds, from MAIN_GAME_MODES
    problems: Problem[],            // 1,000 pre-generated problems, shared by both players
    host: VersusPlayerState,
    guest: VersusPlayerState | null,
    status: "waiting" | "playing" | "finished",
    createdAt: number,
};

type VersusPlayerState = {
    userId, username,
    socketId: string | null,        // null while disconnected
    score: number,
    problemSet: Problem[],          // the problems this player actually answered
    finished: boolean,
    wantsRematch: boolean,
};
```

Both players get the **same** problem list, generated on the server, so the race is fair. Each client works through it locally and reports its final score when its timer runs out.

**Cleanup:** a `setInterval` running every 10 minutes deletes games older than 2 hours (`GAME_TTL_MS`). A rematch resets `createdAt`, so an active series of rematches doesn't get deleted.

## 6. Match lifecycle

```mermaid
stateDiagram-v2
    [*] --> waiting: host creates game
    waiting --> [*]: host leaves (game deleted)
    waiting --> playing: guest joins with code
    playing --> playing: one player finishes / forfeits
    playing --> finished: both players finished or forfeited
    finished --> playing: both vote rematch (new problem set)
    finished --> [*]: 2h TTL cleanup
```

### Create and join

```mermaid
sequenceDiagram
    participant H as Host browser
    participant S as Server
    participant G as Guest browser

    H->>S: POST /api/versus/create {gameMode}
    S-->>H: {gameId: "K7Q2MX"} (status: waiting)
    H->>H: navigate to /game/versus?code=K7Q2MX
    H->>S: socket connect (cookie) → emit enterGame {gameId}
    S->>S: host already in game → attachSocket, join room
    S-->>H: game:waiting
    Note over H: shows code, waits for opponent

    G->>S: socket connect → emit enterGame {gameId}
    S->>S: joinGame() → status: playing, join room
    S-->>H: game:start {problems, players, timeFormat}
    S-->>G: game:start {problems, players, timeFormat}
```

The menu creates the game over HTTP with `socketId: null`, then the match page attaches the host's socket through `enterGame`. That means `enterGame` is the single event for joining, rejoining *and* reconnecting. The server looks at whether the user is already in the game, and the game's status, to decide what to send back.

### Playing and finishing

The timer runs **in the browser**. When it hits zero, the match page sends:

```ts
socket.emit("game:finished", { gameId, score, problemSet });
```

The server (`markPlayerFinished`):
- caps `problemSet` at the game's problem count, and caps `score` at the length of that set,
- marks the player as finished,
- sends `game:playerFinished` to the opponent, and
- if both players are done, sets `status: "finished"` and sends `game:bothFinished` to the room. Both browsers then go to `/results/:gameId`.

### Results and rematch

The results page uses **both channels**:
- **HTTP polling:** `GET /api/versus/results/:id` every second until `status === "finished"`. This shows the scores even if the socket is slow to connect.
- **Socket:** it emits `enterGame` again, which reattaches the socket and replies with `game:bothFinished` and the current `game:replayUpdate`. Then:
  - Clicking **Rematch** sends `game:replay`. The server sets `wantsRematch` and broadcasts `game:replayUpdate {readyUserIds}`, so the UI can show who's ready.
  - When **both** have voted, `requestRematch` generates a new problem set, resets both players and sends `game:start`. The results page catches it and navigates back to `/game/versus?code=...`.

## 7. Disconnects, reconnects and forfeits

Page navigation (match page to results page), refreshes and flaky connections all drop the socket for a moment. A 15-second grace period (`RECONNECT_GRACE_MS`) stops these from counting as leaving.

| When the socket disconnects... | What happens |
| --- | --- |
| Game is `waiting` | Nothing. The host can come back with the same code. |
| Game is `playing` and the player hasn't finished | A 15s timer starts. If they haven't reconnected when it fires, `markPlayerForfeit` marks them finished with their current score, and the opponent gets `game:playerFinished` (or `game:bothFinished`). |
| Game is `finished` | A 15s timer starts. If they don't come back, their rematch vote is cleared and the opponent gets `game:opponentLeft`. |

When a player reconnects with `enterGame`, `cancelForfeit` clears their timer, and the server sends whatever matches the current state:

| State on reconnect | Event sent back |
| --- | --- |
| Game is `waiting` | `game:waiting` |
| Player is in a game that's `playing` and hasn't finished | `game:start` (the client resumes) |
| Player has finished, opponent hasn't | `game:waitingForOpponent {score}` |
| Game is `finished` | `game:bothFinished` + `game:replayUpdate` |

Timers are keyed by `gameId:userId` in the `disconnectTimers` map.

Leaving on purpose (`leaveGame`, from the Leave buttons) skips the grace period:
- **Host leaves while waiting:** the game is deleted.
- **Player leaves after finishing:** their rematch vote is cleared and the opponent gets `game:opponentLeft`.
- **Player leaves mid-game:** they forfeit right away.

## 8. Event reference

### Client to server

| Event | Payload | Sent from | Purpose |
| --- | --- | --- | --- |
| `enterGame` | `{ gameId }` | match page, results page (on every `connect`) | Join as guest, or reattach/reconnect as an existing player |
| `game:finished` | `{ gameId, score, problemSet }` | match page, when the timer ends | Submit the final result |
| `game:replay` | `{ gameId }` | results page | Vote for a rematch |
| `leaveGame` | none | match page, results page | Leave / forfeit on purpose |
| `createGame` | `{ gameMode }` | *not used by the UI* | Socket version of `POST /api/versus/create` |
| `results:get` | `{ gameId }` | *not used by the UI* | Socket version of the results endpoint; replies with `results:data` |

### Server to client

| Event | Payload | Sent to | Meaning |
| --- | --- | --- | --- |
| `game:created` | `{ gameId, gameMode, timeFormat }` | creator | Reply to `createGame` |
| `game:waiting` | `{ gameId, gameMode, timeFormat }` | host | Waiting for a guest |
| `game:start` | `{ gameId, gameMode, timeFormat, problems, players }` | room (or one reconnecting player) | Start or resume the match, including rematches |
| `game:playerFinished` | `{ userId, username }` | opponent | The other player finished or forfeited |
| `game:waitingForOpponent` | `{ gameId, score }` | reconnecting player | You're done; waiting on the opponent |
| `game:bothFinished` | `{ gameId, score? }` | room | Match over; go to results |
| `game:replayUpdate` | `{ gameId, readyUserIds }` | room | Who has voted for a rematch |
| `game:opponentLeft` | `{ userId, username }` | opponent | The other player left after the match |
| `results:data` | `VersusResultsPayload` | requester | Reply to `results:get` |
| `versus:error` | `{ message }` | requester | Invalid code, game full, not in game, etc. |

### HTTP endpoints (`versusHttp.ts`)

| Method and path | Response |
| --- | --- |
| `POST /api/versus/create` `{ gameMode }` | `200 { gameId, gameMode, timeFormat }` · `400` invalid mode · `401` not signed in |
| `GET /api/versus/results/:gameId` | `200 VersusResultsPayload` · `400` bad code · `404` game missing or you're not in it · `401` |

## 9. Limitations and things to know

- **One instance only.** Game state is in one process's memory, so running two ECS tasks would split games between them, and a player could connect to the wrong one. Scaling out would need a shared store (e.g. Redis) for `gameStore`, the [Socket.IO Redis adapter](https://socket.io/docs/v4/redis-adapter/) for rooms, and sticky sessions on the load balancer.
- **Deploys and restarts end live games.** Restarting the process wipes the `Map`, which happens on every ECS deploy. Matches in progress are lost and old result links return 404.
- **Results are temporary.** Versus matches don't count toward stats or leaderboards, and results disappear after the 2-hour TTL. Saving them would mean writing a `Test` row per player in `game:finished`.
- **Scores come from the client.** The server only caps the score at the number of submitted problems. It doesn't check the answers or the timing, so a modified client could report a perfect run. Checking each submitted answer against `game.problems` and the solve times against `timeFormat` would close most of this gap.
- **The timer runs in the browser.** Each browser runs its own countdown from `game:start`, so the two players' clocks can be off by about network latency.
- **Not supported on serverless.** Vercel (and similar platforms) can't hold long-lived websocket connections or in-memory state, which is why versus is behind a feature flag. Supporting it there would mean a managed realtime service (Ably, Pusher, Liveblocks) or a separate always-on socket server.
- **Unused handlers.** `createGame` and `results:get` have no callers in the UI. They're harmless, but could be removed or used in place of the HTTP endpoints so there's one way to do each thing.
