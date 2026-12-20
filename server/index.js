// Entry point: starts the HTTP server (the app itself lives in app.js, so
// tests can import it without binding a port or starting background jobs).
import { app } from './app.js';
import { env } from './env.js';
import { startDriveAutoSync } from './lib/driveAutoSync.js';

const server = app.listen(env.port, () => {
  console.log(`[krause-gallery] Server läuft auf http://localhost:${env.port}`);
});
// Node aborts any request still running after 5 minutes by default, which
// would cut off a large video upload on a normal home connection. Header
// timeouts stay in place.
server.requestTimeout = 0;

startDriveAutoSync();
