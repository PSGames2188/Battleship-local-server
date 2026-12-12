// Starts the Battleship server. See server/app.js for what it serves.
import { createAppServer } from './server/app.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const server = createAppServer();
server.listen(PORT, HOST, () => {
  console.log(`Battleship is running at http://localhost:${PORT}`);
});

// Let Docker stop the container quickly (open game streams would otherwise hold it).
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => process.exit(0));
}
