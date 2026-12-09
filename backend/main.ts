import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { HOST, PORT, paths } from './config';
import { eventRoutes } from './routes/events';
import { serverRoutes } from './routes/server';
import { manager } from './server';

const app = Fastify({ logger: { level: 'warn' }, disableRequestLogging: true });

await manager.init();
await app.register(serverRoutes, { prefix: '/api' });
await app.register(eventRoutes, { prefix: '/api' });

// The built UI is served by the panel itself. In development it does not
// exist yet: Vite serves the UI and proxies /api here.
if (existsSync(paths.webDist)) {
  await app.register(fastifyStatic, { root: paths.webDist });
}

try {
  await app.listen({ host: HOST, port: PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
console.log(`Панель працює: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);

// The Rust server keeps running on its own; the next panel start attaches to it.
const shutdown = () => {
  manager.dispose();
  process.exit(0);
};
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
