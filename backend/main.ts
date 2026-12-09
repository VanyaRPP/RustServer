import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { HOST, PORT, paths } from './config';
import { statusRoutes } from './routes/status';

const app = Fastify({ logger: true });

await app.register(statusRoutes, { prefix: '/api' });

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
