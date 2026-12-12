# BrokeDown

An online multiplayer property-trading board game for the browser, with
world countries, leasing, owner auctions, ability cards, ghosts and a fixed match
length.

> Work in progress. Stage 1 (the rules engine) is done. See [docs/RULES.md](docs/RULES.md)
> for the complete rules.

## Project layout

| Folder | What it is |
|---|---|
| `shared/` | The game rules engine (TypeScript, no dependencies). Used by both the server and the browser. |
| `docs/` | Rules and design notes. |

## Development

Requires Node.js 20 or newer.

```bash
npm install
npm test          # run all tests
npm run typecheck # type-check everything
```
