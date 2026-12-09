import { existsSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import type { PanelStatus } from '../../shared/api';
import { PANEL_VERSION, paths } from '../config';

export async function statusRoutes(app: FastifyInstance) {
  app.get('/status', async (): Promise<PanelStatus> => ({
    panel: { version: PANEL_VERSION, node: process.version },
    // Process control is not implemented yet, so the server is never reported as running.
    server: { installed: existsSync(paths.rustExe), running: false },
  }));
}
