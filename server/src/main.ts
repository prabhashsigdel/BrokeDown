// Production entry point. Configuration comes from environment variables.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startGameServer } from './server.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 3001);
const clientDir = process.env.CLIENT_DIR ?? path.resolve(here, '../../client/dist');
const corsOrigins = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const server = await startGameServer({
  port,
  clientDir,
  corsOrigins,
  trustProxy: process.env.TRUST_PROXY === '1',
});
console.log(`BrokeDown server listening on port ${port}`);

const shutdown = () => {
  console.log('Shutting down...');
  server.close().finally(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
