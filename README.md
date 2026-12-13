# BrokeDown

An online multiplayer property-trading board game for the browser, with
world countries, leasing, owner auctions, ability cards, ghosts and a fixed match
length. Play with friends through a room code or link, and fill empty seats with bots.

> Work in progress. The rules engine, multiplayer server and browser client are
> playable. See [docs/RULES.md](docs/RULES.md) for the complete rules (the same
> text is shown in the game under "How to play").

## Project layout

| Folder | What it is |
|---|---|
| `shared/` | The game rules engine and network protocol (TypeScript, no dependencies). Used by both the server and the browser. |
| `server/` | Node.js + Socket.IO game server: rooms, lobby, bots, reconnecting, vote-kick, chat, rate limiting. Also serves the built client. |
| `client/` | The browser game: React, Vite, Tailwind. |
| `docs/` | The rulebook. |

## Development

Requires Node.js 20 or newer.

```bash
npm install
npm test            # run all tests
npm run typecheck   # type-check everything
npm run dev:server  # game server with auto-reload (port 3001)
npm run dev:client  # browser client with hot reload (port 5173, talks to the server)
npm run build       # production build of server and client
npm start           # run the production server (serves the client too)
```

### Server configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3001` | Port to listen on. |
| `CLIENT_DIR` | `client/dist` | Built browser client to serve. |
| `CORS_ORIGINS` | empty | Comma-separated extra origins allowed to connect (development only). |
| `TRUST_PROXY` | off | Set to `1` only when running behind a reverse proxy, so rate limits use the real client IP. |

No secrets are needed to run the server.

## Deploying on Render

The app is a single Node process, described in [`render.yaml`](render.yaml).

1. In Render, choose **New > Blueprint** and connect this repository.
2. Render reads `render.yaml`, builds with `npm ci --include=dev && npm run build`,
   starts with `npm start`, and checks `/healthz`.
3. Open the service URL and share room links from there.

Things to know:

- Games are kept in the server's memory. A redeploy, restart or (on the free plan)
  the instance going to sleep after 15 minutes without visitors ends every game in
  progress. A paid instance stays awake.
- Run a single instance. Rooms are not shared between instances.
- WebSockets work on Render out of the box.
