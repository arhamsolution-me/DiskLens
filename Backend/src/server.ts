import { app } from './app.ts';
import { env } from './config/env.ts';

const server = app.listen(env.port, () => {
  console.info(`DiskLens API listening on port ${env.port}`);
});

server.on('error', (error) => {
  console.error('DiskLens API failed to start:', error);
  process.exitCode = 1;
});
