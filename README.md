# BrokeDown

An online multiplayer property-trading board game for the browser, with
world countries, leasing, owner auctions, ability cards, ghosts and a fixed match
length.

> Work in progress. Stage 1 (rules engine) and Stage 2 (multiplayer server) are done.
> See [docs/RULES.md](docs/RULES.md) for the complete rules.

## Project layout

| Folder | What it is |
|---|---|
| `shared/` | The game rules engine and network protocol (TypeScript, no dependencies). Used by both the server and the browser. |
| `server/` | Node.js + Socket.IO game server: rooms, lobby, bots, reconnecting, chat, rate limiting. |
| `docs/` | Rules and design notes. |

## Development

Requires Node.js 20 or newer.

```bash
npm install
npm test           # run all tests
npm run typecheck  # type-check everything
npm run dev:server # start the game server with auto-reload (port 3001)
npm run build      # production build
npm start          # run the production server
```

### Server configuration (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3001` | Port to listen on. |
| `CLIENT_DIR` | `client/dist` | Built browser client to serve. |
| `CORS_ORIGINS` | empty | Comma-separated extra origins allowed to connect (development only). |
| `TRUST_PROXY` | off | Set to `1` only when running behind a reverse proxy, so rate limits use the real client IP. |

No secrets are needed to run the server.
