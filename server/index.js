// Entry point: starts the HTTP server (the app itself lives in app.js, so
// tests can import it without binding a port or starting background jobs).
import { app } from './app.js';
import { env } from './env.js';
import { startDriveAutoSync } from './lib/driveAutoSync.js';

app.listen(env.port, () => {
  console.log(`[krause-gallery] Server läuft auf http://localhost:${env.port}`);
});

startDriveAutoSync();
