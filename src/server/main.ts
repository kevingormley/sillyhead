// Entry point: `npm start` (or `node src/server/main.ts`).

import { loadConfig } from './config.ts';
import { startServer } from './server.ts';

const config = loadConfig();
const server = await startServer(config);
console.log(`Sillyhead server listening on ${config.host}:${server.port} (WebSocket at /ws)`);

const stop = async () => {
  console.log('Shutting down');
  await server.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
