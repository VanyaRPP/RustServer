import type { FastifyInstance, FastifyReply } from 'fastify';
import { manager, PanelError } from '../server';

async function act(reply: FastifyReply, action: () => Promise<void>) {
  try {
    await action();
    return { ok: true };
  } catch (err) {
    if (err instanceof PanelError) return reply.code(409).send({ message: err.message });
    throw err;
  }
}

export async function serverRoutes(app: FastifyInstance) {
  app.get('/status', async () => manager.getStatus());

  app.post('/server/update', (_req, reply) => act(reply, () => manager.update()));
  app.post('/server/start', (_req, reply) => act(reply, () => manager.start()));
  app.post('/server/stop', (_req, reply) => act(reply, () => manager.stop()));
  app.post('/server/restart', (_req, reply) => act(reply, () => manager.restart()));

  app.post<{ Body: { command: string } }>(
    '/console/command',
    {
      schema: {
        body: {
          type: 'object',
          required: ['command'],
          properties: { command: { type: 'string', minLength: 1, maxLength: 1000 } },
        },
      },
    },
    (req, reply) => act(reply, () => manager.command(req.body.command)),
  );
}
